package com.horus.opencode;

import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;

import com.getcapacitor.BridgeActivity;

import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static boolean askedAgent;

    private void syncServerFromBridge() {
        try {
            if (getBridge() != null && getBridge().getServerUrl() != null) {
                PhoneAgentService.syncAutoServer(this, getBridge().getServerUrl());
            }
        } catch (Exception ignored) {
        }
    }

    // Tawarkan aktivasi ikon melayang native (murni lewat Aksesibilitas, tanpa izin "Tampil di atas aplikasi lain")
    private void offerAgent() {
        SharedPreferences prefs = getSharedPreferences(PhoneAgentService.PREFS_NAME, MODE_PRIVATE);
        if (askedAgent
                || PhoneAgentService.instance != null
                || HorusNativePlugin.isAccessibilityEnabled(this)
                || prefs.getBoolean("noAsk", false)) {
            return;
        }
        askedAgent = true;
        new AlertDialog.Builder(this)
                .setTitle("Aktifkan Horus melayang native?")
                .setMessage("Ikon Horus sekarang tampil murni lewat Aksesibilitas — tanpa izin \"Tampil di atas aplikasi lain\".\n\n"
                        + "Horus bisa membaca layar, mengetuk, mengetik, menggeser, screenshot, dan kontrol suara saat kamu suruh.\n\n"
                        + "Buka Aksesibilitas > Horus Agent > nyalakan.\n\n"
                        + "Kalau tombolnya abu-abu (Android 13+): tekan \"Info app\", ketuk titik tiga, lalu \"Izinkan setelan terbatas\".")
                .setPositiveButton("Aksesibilitas", (d, w) -> startActivity(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)))
                .setNeutralButton("Info app", (d, w) -> startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))))
                .setNegativeButton("Jangan tanya lagi", (d, w) -> prefs.edit().putBoolean("noAsk", true).apply())
                .show();
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(HorusNativePlugin.class);
        super.onCreate(savedInstanceState);
        syncServerFromBridge();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        handleGoogleToken(intent);
    }

    /** Token login Google dari browser (horus-auth://callback) diteruskan ke halaman app. */
    private void handleGoogleToken(Intent intent) {
        Uri data = intent == null ? null : intent.getData();
        if (data == null || !"horus-auth".equals(data.getScheme())) return;
        String idToken = data.getQueryParameter("id_token");
        if (idToken == null || idToken.isEmpty() || getBridge() == null) return;
        String accessToken = data.getQueryParameter("access_token");
        String js = "window.dispatchEvent(new CustomEvent('horus-google-token',{detail:{idToken:"
                + JSONObject.quote(idToken) + ",accessToken:" + JSONObject.quote(accessToken == null ? "" : accessToken) + "}}));";
        getBridge().getWebView().post(() -> getBridge().getWebView().evaluateJavascript(js, null));
    }

    @Override
    public void onPause() {
        super.onPause();
        PhoneAgentService.setAppInForeground(false);
        HorusNativePlugin.showBackgroundNotification(this);
    }

    @Override
    public void onResume() {
        super.onResume();
        PhoneAgentService.setAppInForeground(true);
        HorusNativePlugin.clearBackgroundNotification(this);
        syncServerFromBridge();
        offerAgent();
    }
}
