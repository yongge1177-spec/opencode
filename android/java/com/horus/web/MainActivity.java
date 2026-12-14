package com.horus.web;

import android.Manifest;
import android.app.Activity;
import android.app.DownloadManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.MimeTypeMap;
import android.webkit.PermissionRequest;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

public class MainActivity extends Activity {
    private static final int FILE_CHOOSER = 1001;
    // Halaman bawaan APK dilayani lewat alamat https palsu supaya ES module & fetch tetap jalan
    private static final String LOCAL = "https://app.local/";
    private static final String CHANNEL = "downloads";

    private final Handler main = new Handler(Looper.getMainLooper());
    private WebView web;
    private WebChromeClient chrome;
    private FrameLayout root;
    private View fullscreenView;
    private WebChromeClient.CustomViewCallback fullscreenCallback;
    private ValueCallback<Uri[]> fileCallback;
    private String startUrl = LOCAL + "index.html";

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        try (BufferedReader r = new BufferedReader(new InputStreamReader(getAssets().open("start-url.txt")))) {
            startUrl = r.readLine().trim();
        } catch (IOException ignored) {
            // tidak ada file: pakai halaman bawaan
        }
        requestNeededPermissions();

        root = new FrameLayout(this);
        web = new WebView(this);
        root.addView(web);
        setContentView(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setSupportMultipleWindows(false);

        web.addJavascriptInterface(new Bridge(), "HorusAndroid");
        web.setDownloadListener((url, ua, disposition, mime, length) ->
                startDownload(url, URLUtil.guessFileName(url, disposition, mime)));
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri target = request.getUrl();
                String home = Uri.parse(startUrl).getHost();
                if (home != null && home.equals(target.getHost())) return false;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, target));
                } catch (Exception e) {
                    toast("Tidak bisa membuka tautan");
                }
                return true;
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                String url = request.getUrl().toString();
                if (!url.startsWith(LOCAL)) return null;
                String path = request.getUrl().getPath().substring(1);
                if (path.isEmpty() || path.endsWith("/")) path += "index.html";
                try {
                    InputStream in = getAssets().open("www/" + path);
                    return new WebResourceResponse(mimeOf(path), "utf-8", in);
                } catch (IOException e) {
                    return null;
                }
            }
        });
        chrome = new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                android.util.Log.i("HorusIzin", "IZIN web " + request.getOrigin() + " " + Arrays.toString(request.getResources()));
                if (isOwnPage(request.getOrigin())) request.grant(request.getResources());
                else request.deny();
            }

            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                callback.invoke(origin, isOwnPage(Uri.parse(origin)), false);
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                startActivityForResult(Intent.createChooser(intent, "Pilih file"), FILE_CHOOSER);
                return true;
            }

            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                fullscreenView = view;
                fullscreenCallback = callback;
                root.addView(view, new ViewGroup.LayoutParams(-1, -1));
                getWindow().getDecorView().setSystemUiVisibility(
                        View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                                | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
            }

            @Override
            public void onHideCustomView() {
                if (fullscreenView == null) return;
                root.removeView(fullscreenView);
                fullscreenView = null;
                getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_VISIBLE);
                fullscreenCallback.onCustomViewHidden();
            }
        };
        web.setWebChromeClient(chrome);

        if (state == null || web.restoreState(state) == null) web.loadUrl(startUrl);
    }

    // Semua izin ditanyakan sekaligus saat app dibuka; yang ditolak tidak membuat app berhenti
    private void requestNeededPermissions() {
        List<String> wanted = new ArrayList<>(Arrays.asList(
                Manifest.permission.CAMERA,
                Manifest.permission.RECORD_AUDIO,
                Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.ACCESS_COARSE_LOCATION));
        if (Build.VERSION.SDK_INT >= 33) {
            wanted.add(Manifest.permission.POST_NOTIFICATIONS);
            wanted.add(Manifest.permission.READ_MEDIA_IMAGES);
            wanted.add(Manifest.permission.READ_MEDIA_VIDEO);
            wanted.add(Manifest.permission.READ_MEDIA_AUDIO);
        } else {
            wanted.add(Manifest.permission.READ_EXTERNAL_STORAGE);
            if (Build.VERSION.SDK_INT < 29) wanted.add(Manifest.permission.WRITE_EXTERNAL_STORAGE);
        }
        List<String> missing = new ArrayList<>();
        for (String permission : wanted) {
            if (checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED) missing.add(permission);
        }
        if (!missing.isEmpty()) requestPermissions(missing.toArray(new String[0]), 1);
    }

    // Kamera, mikrofon, dan lokasi hanya diberikan ke halaman milik app ini
    private boolean isOwnPage(Uri origin) {
        String home = Uri.parse(startUrl).getHost();
        return home != null && home.equals(origin.getHost());
    }

    private static String mimeOf(String name) {
        String ext = name.substring(name.lastIndexOf('.') + 1).toLowerCase();
        if (ext.equals("js") || ext.equals("mjs")) return "text/javascript";
        if (ext.equals("apk")) return "application/vnd.android.package-archive";
        String mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
        return mime != null ? mime : "application/octet-stream";
    }

    private static String safeName(String name) {
        String clean = name == null ? "" : name.replaceAll("[\\\\/:*?\"<>|\\x00-\\x1f]", "_").replaceAll("^\\.+", "");
        return clean.isEmpty() ? "horus-download" : clean;
    }

    private void toast(String text) {
        main.post(() -> Toast.makeText(this, text, Toast.LENGTH_SHORT).show());
    }

    // File biasa (http/https): DownloadManager Android yang menampilkan notifikasi progresnya
    private void startDownload(String url, String rawName) {
        if (!url.startsWith("http://") && !url.startsWith("https://")) return;
        String name = safeName(rawName);
        try {
            DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
            String cookie = CookieManager.getInstance().getCookie(url);
            if (cookie != null) request.addRequestHeader("Cookie", cookie);
            request.setTitle(name);
            request.setDescription("Sedang mendownload");
            request.setMimeType(mimeOf(name));
            request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
            DownloadManager manager = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
            long id = manager.enqueue(request);
            toast("Sedang mendownload " + name);
            watchDownload(manager, id, name);
        } catch (Exception e) {
            toast("Gagal mendownload: " + e.getMessage());
        }
    }

    private void watchDownload(DownloadManager manager, long id, String name) {
        main.postDelayed(() -> {
            int status = DownloadManager.STATUS_FAILED;
            try (Cursor c = manager.query(new DownloadManager.Query().setFilterById(id))) {
                if (c != null && c.moveToFirst()) {
                    status = c.getInt(c.getColumnIndex(DownloadManager.COLUMN_STATUS));
                }
            }
            if (status == DownloadManager.STATUS_SUCCESSFUL) toast("Selesai: " + name + " ada di folder Download");
            else if (status == DownloadManager.STATUS_FAILED) toast("Gagal mendownload " + name);
            else watchDownload(manager, id, name);
        }, 800);
    }

    // File yang dibuat di dalam halaman (blob:) dikirim web sebagai base64
    private void saveBytes(String rawName, byte[] data) {
        String name = safeName(rawName);
        try {
            Uri saved = null;
            if (Build.VERSION.SDK_INT >= 29) {
                ContentValues values = new ContentValues();
                values.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                values.put(MediaStore.MediaColumns.MIME_TYPE, mimeOf(name));
                saved = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                try (OutputStream out = getContentResolver().openOutputStream(saved)) {
                    out.write(data);
                }
            } else {
                File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                dir.mkdirs();
                try (OutputStream out = new FileOutputStream(new File(dir, name))) {
                    out.write(data);
                }
            }
            toast("Selesai: " + name + " ada di folder Download");
            notifyDone(name, saved);
        } catch (Exception e) {
            toast("Gagal menyimpan " + name);
        }
    }

    private void notifyDone(String name, Uri file) {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) {
            nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Unduhan", NotificationManager.IMPORTANCE_DEFAULT));
            b = new Notification.Builder(this, CHANNEL);
        } else {
            b = new Notification.Builder(this);
        }
        Intent open = new Intent(DownloadManager.ACTION_VIEW_DOWNLOADS);
        b.setSmallIcon(android.R.drawable.stat_sys_download_done)
                .setContentTitle(name)
                .setContentText("Selesai")
                .setAutoCancel(true)
                .setContentIntent(PendingIntent.getActivity(this, 0, open, 0x04000000));
        nm.notify(name.hashCode(), b.build());
    }

    private class Bridge {
        @JavascriptInterface
        public void download(String url, String name) {
            main.post(() -> startDownload(url, name));
        }

        @JavascriptInterface
        public void saveBase64(String name, String base64) {
            toast("Sedang mendownload " + safeName(name));
            saveBytes(name, Base64.decode(base64, Base64.DEFAULT));
        }
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code != FILE_CHOOSER || fileCallback == null) return;
        Uri[] uris = WebChromeClient.FileChooserParams.parseResult(result, data);
        if (data != null && data.getClipData() != null) {
            uris = new Uri[data.getClipData().getItemCount()];
            for (int i = 0; i < uris.length; i++) uris[i] = data.getClipData().getItemAt(i).getUri();
        }
        fileCallback.onReceiveValue(uris);
        fileCallback = null;
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        web.saveState(out);
        super.onSaveInstanceState(out);
    }

    // Tombol kembali di halaman pertama hanya menyembunyikan app, tidak menutupnya
    @Override
    public void onBackPressed() {
        if (fullscreenView != null) chrome.onHideCustomView();
        else if (web.canGoBack()) web.goBack();
        else moveTaskToBack(true);
    }
}
