#!/usr/bin/env bash
set -u
PKG=com.horus.opencode
shot() { adb exec-out screencap -p > "out/$1.png"; }
adb install -g out/uji.apk
adb shell am start -n $PKG/.MainActivity
sleep 15
shot 1-awal
adb logcat -c
adb shell am start -a android.intent.action.VIEW -d "horus-auth://callback?id_token=eyJabc.def.ghi&access_token=ya29.xyz" $PKG
sleep 6
shot 2-setelah-tautan
adb logcat -d | grep -iE "horus-google-token|Console|Uncaught|FATAL" | head -20 > out/log.txt
adb shell dumpsys activity activities | grep -E "mResumedActivity|topResumedActivity" > out/aktif.txt
adb logcat -d -s AndroidRuntime:E > out/crash.txt
true
