#!/usr/bin/env bash
set -u
PKG=com.horus.opencode
shot() { adb exec-out screencap -p > "out/$1.png"; }
adb install -g out/uji.apk
adb shell settings put secure enabled_accessibility_services $PKG/$PKG.PhoneAgentService
adb shell settings put secure accessibility_enabled 1
sleep 8
adb shell input keyevent KEYCODE_HOME
sleep 3
adb shell "am broadcast -n $PKG/.TestReceiver --es server http://10.0.2.2:3000"
shot 1-ikon
adb shell input tap 972 948; sleep 2; shot 2-menu
adb shell input tap 810 1310; sleep 4; shot 3-model
adb shell input swipe 540 1900 540 900 300; sleep 2; shot 4-bawah
adb shell input tap 972 948; sleep 2; shot 5-menu-lagi
adb logcat -d -s AndroidRuntime:E > out/crash.txt
true
