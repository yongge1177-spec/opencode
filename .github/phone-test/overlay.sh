#!/usr/bin/env bash
# Uji ikon aksesibilitas (widget web di atas aplikasi lain). Pixel 5: 1080x2340, 440dpi (2.75 px/dp)
set -u
PKG=com.horus.opencode
mkdir -p out
shot() { adb exec-out screencap -p > "out/$1.png"; }
send() { adb shell "am broadcast -n $PKG/.TestReceiver $1" >> out/log.txt 2>&1; }

adb install -g out/uji.apk
adb shell settings put secure enabled_accessibility_services $PKG/$PKG.PhoneAgentService
adb shell settings put secure accessibility_enabled 1
sleep 8
adb shell input keyevent KEYCODE_HOME
sleep 3
send "--es server http://10.0.2.2:3000"
sleep 14; shot 1-ikon
adb shell input swipe 953 798 400 1200 700; sleep 2; shot 2-geser
adb shell input tap 127 1200; sleep 5; shot 3-panel
adb shell input tap 400 1900; sleep 2; shot 4-ketik
adb logcat -d -s AndroidRuntime:E HorusTest:I chromium:E > out/crash.txt
adb shell dumpsys window | grep -iE "horus|accessibility" | head -20 > out/jendela.txt
true
