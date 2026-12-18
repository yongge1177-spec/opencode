#!/usr/bin/env bash
# Uji tampilan mode suara di emulator (Pixel 5: 1080x2340)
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
adb shell input tap 975 868; sleep 2; shot 0-menu
send "--es voice open"; sleep 4; shot 1-buka
for s in listening thinking speaking; do send "--es voice $s"; sleep 2; shot "2-$s"; done
send "--es voice talk"
for i in 1 2 3 4 5 6; do sleep 0.4; shot "3-bicara-$i"; done
for e in happy excited surprised sad curious focused wink love; do send "--es voice $e"; sleep 1.5; shot "4-$e"; done
send "--es voice idle"; sleep 1; shot 5-diam
adb logcat -d -s AndroidRuntime:E HorusTest:I > out/crash.txt
true
