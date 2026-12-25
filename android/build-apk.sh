#!/usr/bin/env bash
# Rakit APK WebView tanpa Gradle: build-apk.sh <keluaran.apk> <paket> <nama> <url|folder-web> <keystore> [ikon.png]
set -euo pipefail
OUT=$(realpath -m "$1"); PKG=$2; LABEL=$3; SRC=$4; KEY=$(realpath -m "$5"); ICON=${6:-}
HERE=$(cd "$(dirname "$0")" && pwd)
JAR=${ANDROID_JAR:-/usr/share/android-framework-res/framework-res.apk}
[[ $PKG =~ ^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$ ]] || { echo "Nama paket tidak valid" >&2; exit 1; }
LABEL=$(printf '%s' "$LABEL" | tr -d '<>&"\\@?' | cut -c1-40)
[ -n "$LABEL" ] || LABEL=App
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/assets"
if [[ $SRC =~ ^https:// ]]; then
  printf '%s\n' "$SRC" > "$TMP/assets/start-url.txt"
else
  [ -f "$SRC/index.html" ] || { echo "index.html tidak ada di folder" >&2; exit 1; }
  mkdir "$TMP/assets/www"
  # Lewati file tersembunyi, APK lama, exports, phone-files, dan folder berat
  cp -R "$SRC/." "$TMP/assets/www/"
  find "$TMP/assets/www" -mindepth 1 \( -name '.*' -o -name '*.apk' -o -name node_modules -o -name exports -o -name 'phone-files' \) -prune -exec rm -rf {} +
fi
cat > "$TMP/AndroidManifest.xml" <<XML
<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="$PKG"
    android:versionCode="1" android:versionName="1.0">
    <uses-sdk android:minSdkVersion="23" android:targetSdkVersion="34" />
    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="28" />
    <uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />
    <uses-permission android:name="android.permission.READ_MEDIA_IMAGES" />
    <uses-permission android:name="android.permission.READ_MEDIA_VIDEO" />
    <uses-permission android:name="android.permission.READ_MEDIA_AUDIO" />
    <uses-permission android:name="android.permission.CAMERA" />
    <uses-permission android:name="android.permission.RECORD_AUDIO" />
    <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />
    <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />
    <uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />
    <uses-permission android:name="android.permission.VIBRATE" />
    <!-- tetap bisa dipasang di HP tanpa kamera/GPS -->
    <uses-feature android:name="android.hardware.camera" android:required="false" />
    <uses-feature android:name="android.hardware.microphone" android:required="false" />
    <uses-feature android:name="android.hardware.location.gps" android:required="false" />
    <application android:label="$LABEL" android:icon="@drawable/ic_launcher"
        android:theme="@android:style/Theme.DeviceDefault.Light.NoActionBar">
        <activity android:name="com.horus.web.MainActivity" android:exported="true"
            android:configChanges="orientation|screenSize|keyboardHidden|uiMode|smallestScreenSize|screenLayout"
            android:windowSoftInputMode="adjustResize">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>
XML
cp -R "$HERE/res" "$TMP/res"
[ -z "$ICON" ] || cp "$ICON" "$TMP/res/drawable-xxxhdpi/ic_launcher.png"
aapt package -f -M "$TMP/AndroidManifest.xml" -S "$TMP/res" -A "$TMP/assets" -I "$JAR" -F "$TMP/raw.apk"
cp "$HERE/classes.dex" "$TMP/classes.dex"
(cd "$TMP" && aapt add raw.apk classes.dex >/dev/null)
zipalign -f 4 "$TMP/raw.apk" "$TMP/aligned.apk"
[ -f "$KEY" ] || keytool -genkeypair -keystore "$KEY" -storepass horusapk -keypass horusapk -alias horus \
  -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Horus" >/dev/null 2>&1
mkdir -p "$(dirname "$OUT")"
apksigner sign --ks "$KEY" --ks-pass pass:horusapk --key-pass pass:horusapk --out "$OUT" "$TMP/aligned.apk"
rm -f "$OUT.idsig"
