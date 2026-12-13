package com.horus.opencode;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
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
    }
}
