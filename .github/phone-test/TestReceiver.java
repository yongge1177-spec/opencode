package com.horus.opencode;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.Log;

/** Hanya disalin ke APK uji di CI, tidak pernah ada di APK biasa. */
public class TestReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        PhoneAgentService service = PhoneAgentService.instance;
        Log.i("HorusTest", "service=" + (service != null));
        if (service == null) return;
        String server = intent.getStringExtra("server");
        String task = intent.getStringExtra("task");
        String voice = intent.getStringExtra("voice");
        if (server != null) service.setServer(server);
        if (task != null) service.startTask(task);
        if (voice != null) service.debugVoice(voice);
    }
}
