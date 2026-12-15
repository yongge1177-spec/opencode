#!/usr/bin/env bash
# Uji agent HP di emulator (Pixel 5: 1080x2340, 440dpi) dengan server Horus lokal
set -u
PKG=com.horus.opencode
shot() { adb exec-out screencap -p > "out/$1.png"; }
send() { adb shell "am broadcast -n $PKG/.TestReceiver $1"; }

adb install -g out/uji.apk
adb shell settings put secure enabled_accessibility_services $PKG/$PKG.PhoneAgentService
adb shell settings put secure accessibility_enabled 1
sleep 8
adb shell input keyevent KEYCODE_HOME
sleep 3
send "--es server http://10.0.2.2:3000"
shot 1-ikon; sleep 4; shot 1b-ikon
adb shell input tap 1040 868; sleep 2; shot 2-menu
adb shell input tap 778 1022; sleep 5; shot 3-screenshot
adb shell "ls /sdcard/Pictures/Horus/" > out/galeri.txt 2>&1
adb shell input tap 1040 868; sleep 2
adb shell input tap 778 714; sleep 3; shot 4-chat
adb shell input keyevent KEYCODE_BACK; sleep 1
adb shell am force-stop com.android.messaging
send "--es task 'Buka aplikasi Messaging, mulai pesan baru ke nomor 5556, kirim pesan: besok sekolah'"
for i in $(seq -w 1 24); do sleep 10; shot "kerja-$i"; done
adb shell dumpsys accessibility | grep -iE "horus|crashed" | head -20 > out/akses.txt
adb logcat -d -s AndroidRuntime:E HorusTest:I > out/crash.txt
true
