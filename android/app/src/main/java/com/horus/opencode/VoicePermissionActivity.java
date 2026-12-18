package com.horus.opencode;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Bundle;

import java.util.function.Consumer;

/** Activity transparan yang hanya meminta izin mikrofon, lalu menutup diri. */
public class VoicePermissionActivity extends Activity {
    private static Consumer<Boolean> callback;

    static void ask(Context context, Consumer<Boolean> result) {
        callback = result;
        Intent intent = new Intent(context, VoicePermissionActivity.class);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_ANIMATION);
        context.startActivity(intent);
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            done(true);
        } else {
            requestPermissions(new String[] {Manifest.permission.RECORD_AUDIO}, 7);
        }
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        done(results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED);
    }

    private void done(boolean granted) {
        Consumer<Boolean> cb = callback;
        callback = null;
        finish();
        overridePendingTransition(0, 0);
        if (cb != null) cb.accept(granted);
    }
}
