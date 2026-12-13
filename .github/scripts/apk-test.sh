#!/usr/bin/env bash
# Pasang APK di emulator, buka, lalu coba simpan file & klik tautan download lewat DevTools WebView
set -u
PKG=com.horus.opencode
adb install -g out/Horus.apk
adb shell am start -W -n $PKG/.MainActivity
sleep 45
adb exec-out screencap -p > out/buka.png
PID=$(adb shell pidof $PKG | tr -d '\r')
adb forward tcp:9222 localabstract:webview_devtools_remote_$PID
node .github/scripts/apk-download.mjs > out/js.txt 2>&1
sleep 12
adb exec-out screencap -p > out/unduh.png
adb shell ls /sdcard/Download/ > out/download.txt
adb shell input keyevent KEYCODE_HOME
sleep 3
adb shell dumpsys notification --noredact | grep -E "android.title|android.text" > out/notif.txt
adb logcat -d -s AndroidRuntime:E > out/crash.txt
true
