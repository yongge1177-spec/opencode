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
sleep 15
adb logcat -c
timeout 30 adb shell am start -n $PKG/com.horus.web.MainActivity
sleep 8
adb emu geo fix 106.8 -6.2
sleep 40
timeout 30 adb exec-out screencap -p > out/jalan.png
adb logcat -d > out/semua.log
grep -E 'IZIN|ANR in|com.horus.izin' out/semua.log | tail -40
grep -E 'IZIN|ANR in' out/semua.log | grep -o -E '(IZIN|ANR in)[^"]*' > out/hasil.txt; grep -iE 'chromium|cr_|camera|audio' out/semua.log | grep -iE 'error|fail|denied|timeout' | head -40 > out/media.txt; rm out/semua.log
adb logcat -d -s AndroidRuntime:E > out/crash.txt
cat out/izin.txt out/hasil.txt out/crash.txt
grep -q "kamera OK" out/hasil.txt
