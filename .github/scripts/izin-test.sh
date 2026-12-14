#!/usr/bin/env bash
# Pertama tanpa izin (harus muncul dialog), lalu semua izin diberikan dan dicoba dari halaman
set -u
PKG=com.horus.izin
adb install out/Izin.apk
adb shell am start -W -n $PKG/com.horus.web.MainActivity
sleep 12
adb exec-out screencap -p > out/dialog.png
adb shell dumpsys package $PKG | grep -E "android.permission" | sort -u > out/izin.txt
adb uninstall $PKG
adb install -g out/Izin.apk
adb logcat -c
adb shell am start -W -n $PKG/com.horus.web.MainActivity
sleep 8
adb emu geo fix 106.8 -6.2
sleep 17
adb logcat -d | grep -o 'IZIN [^"]*' > out/hasil.txt
adb logcat -d -s AndroidRuntime:E > out/crash.txt
cat out/izin.txt out/hasil.txt out/crash.txt
grep -q "media OK" out/hasil.txt
