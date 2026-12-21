package com.horus.opencode;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.Settings;
import android.text.TextUtils;
import android.util.Base64;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

@CapacitorPlugin(name = "HorusNative")
public class HorusNativePlugin extends Plugin {
    private static final int NOTIFICATION_PERMISSION_REQUEST = 2409;
    private static final String CHANNEL_ID = "horus-background";
    private static final int NOTIFICATION_ID = 240913;

    public static boolean isAccessibilityEnabled(Context context) {
        if (context == null) return false;
        try {
            String expected = context.getPackageName() + "/" + PhoneAgentService.class.getName();
            String enabled = Settings.Secure.getString(
                    context.getContentResolver(),
                    Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES);
            if (TextUtils.isEmpty(enabled)) return false;
            return enabled.contains(expected) || enabled.contains(context.getPackageName() + "/.PhoneAgentService");
        } catch (Exception ignored) {
            return false;
        }
    }

    @PluginMethod
    public void getAgentStatus(PluginCall call) {
        Context ctx = getContext();
        PhoneAgentService svc = PhoneAgentService.instance;
        JSObject result = new JSObject();
        result.put("enabled", isAccessibilityEnabled(ctx));
        result.put("connected", svc != null);
        result.put("working", svc != null && svc.isWorking());
        result.put("controlEnabled", svc != null && svc.isControlEnabled());
        result.put("thinkingEnabled", svc != null && svc.isThinkingEnabled());
        result.put("server", svc != null ? svc.server() : PhoneAgentService.DEFAULT_SERVER);
        result.put("overlayMode", "accessibility-only");
        call.resolve(result);
    }

    @PluginMethod
    public void openAccessibilitySettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Tidak bisa membuka Pengaturan Aksesibilitas", e);
        }
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        try {
            Intent intent = new Intent(
                    Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.parse("package:" + getContext().getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Tidak bisa membuka Info Aplikasi", e);
        }
    }

    @PluginMethod
    public void setAgentServer(PluginCall call) {
        String url = call.getString("url", "");
        if (url == null || !(url.startsWith("https://") || url.startsWith("http://"))) {
            call.reject("Alamat server harus diawali https:// atau http://");
            return;
        }
        String clean = url.trim().replaceAll("/+$", "");
        getContext().getSharedPreferences(PhoneAgentService.PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putString("server", clean)
                .apply();
        call.resolve();
    }

    @PluginMethod
    public void openAgentChat(PluginCall call) {
        PhoneAgentService svc = PhoneAgentService.instance;
        if (svc == null) {
            call.reject("Horus Agent belum aktif di Aksesibilitas");
            return;
        }
        svc.openChatOverlay();
        call.resolve();
    }

    @PluginMethod
    public void openAgentVoice(PluginCall call) {
        PhoneAgentService svc = PhoneAgentService.instance;
        if (svc == null) {
            call.reject("Horus Agent belum aktif di Aksesibilitas");
            return;
        }
        svc.openVoiceOverlay();
        call.resolve();
    }

    @PluginMethod
    public void saveFile(PluginCall call) {
        String filename = call.getString("filename");
        String data = call.getString("data");
        String mimeType = call.getString("mimeType", "application/octet-stream");
        if (filename == null || filename.trim().isEmpty() || data == null) {
            call.reject("Nama file atau data download kosong");
            return;
        }
        try {
            byte[] bytes = Base64.decode(data, Base64.DEFAULT);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, filename);
                values.put(MediaStore.Downloads.MIME_TYPE, mimeType);
                values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                values.put(MediaStore.Downloads.IS_PENDING, 1);
                Uri uri = getContext().getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (uri == null) throw new IllegalStateException("MediaStore menolak file");
                try (OutputStream output = getContext().getContentResolver().openOutputStream(uri)) {
                    if (output == null) throw new IllegalStateException("Tidak bisa membuka file Download");
                    output.write(bytes);
                }
                values.clear();
                values.put(MediaStore.Downloads.IS_PENDING, 0);
                getContext().getContentResolver().update(uri, values, null, null);
                JSObject result = new JSObject();
                result.put("uri", uri.toString());
                call.resolve(result);
            } else {
                File directory = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                if (!directory.exists() && !directory.mkdirs()) throw new IllegalStateException("Tidak bisa membuat folder Download");
                File target = new File(directory, filename);
                try (FileOutputStream output = new FileOutputStream(target)) {
                    output.write(bytes);
                }
                JSObject result = new JSObject();
                result.put("path", target.getAbsolutePath());
                call.resolve(result);
            }
        } catch (Exception error) {
            call.reject("Gagal menyimpan ke folder Download", error);
        }
    }

    /** Buka tautan https di browser HP (dipakai untuk login Google, karena WebView ditolak Google). */
    @PluginMethod
    public void openExternal(PluginCall call) {
        String url = call.getString("url");
        if (url == null || !url.startsWith("https://")) {
            call.reject("Alamat harus https");
            return;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getActivity().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage() == null ? "Browser tidak bisa dibuka" : e.getMessage());
        }
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(getContext(), Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            getActivity().requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, NOTIFICATION_PERMISSION_REQUEST);
        }
        call.resolve();
    }

    public static void showBackgroundNotification(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return;
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "Horus standby", NotificationManager.IMPORTANCE_LOW);
            channel.setDescription("Status Horus saat aplikasi berada di latar belakang");
            manager.createNotificationChannel(channel);
        }
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(com.horus.opencode.R.drawable.ic_stat_horus_cat)
            .setContentTitle("Horus lagi standby 😼")
            .setContentText("Aku tetap siap dipanggil. Tinggal balik ke app kalau mau lanjut ngoding!")
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setOngoing(true)
            .setAutoCancel(false)
            .setCategory(NotificationCompat.CATEGORY_SERVICE);
        manager.notify(NOTIFICATION_ID, builder.build());
    }

    public static void clearBackgroundNotification(Context context) {
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        manager.cancel(NOTIFICATION_ID);
    }
}
