package com.horus.opencode;

import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static boolean askedAgent;

    // Tampilan app tidak diubah; cukup sekali ditawarkan untuk menyalakan ikon melayang
    private void offerAgent() {
        SharedPreferences prefs = getSharedPreferences("horus-agent", MODE_PRIVATE);
        if (askedAgent || PhoneAgentService.instance != null || prefs.getBoolean("noAsk", false)) return;
        askedAgent = true;
        new AlertDialog.Builder(this)
                .setTitle("Aktifkan Horus melayang?")
                .setMessage("Horus bisa membaca layar dan menggerakkan HP saat kamu suruh.\n\n"
                        + "Buka Aksesibilitas > Horus Agent > nyalakan.\n\n"
                        + "Kalau tombolnya abu-abu: tekan \"Info app\", ketuk titik tiga, lalu \"Izinkan setelan terbatas\".")
                .setPositiveButton("Aksesibilitas", (d, w) -> startActivity(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)))
                .setNeutralButton("Info app", (d, w) -> startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))))
                .setNegativeButton("Jangan tanya lagi", (d, w) -> prefs.edit().putBoolean("noAsk", true).apply())
                .show();
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(HorusNativePlugin.class);
        super.onCreate(savedInstanceState);
    }

    @Override
    public void onPause() {
        super.onPause();
        HorusNativePlugin.showBackgroundNotification(this);
    }

    @Override
    public void onResume() {
        super.onResume();
        HorusNativePlugin.clearBackgroundNotification(this);
        offerAgent();
    }
}
