package com.horus.opencode;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.BitmapDrawable;
import android.graphics.drawable.Drawable;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.Settings;
import android.text.TextUtils;
import android.util.Base64;
import android.webkit.MimeTypeMap;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;

@CapacitorPlugin(name = "HorusNative")
public class HorusNativePlugin extends Plugin {
    private static final int NOTIFICATION_PERMISSION_REQUEST = 2409;
    private static final int STORAGE_PERMISSION_REQUEST = 2410;
    private static final String CHANNEL_ID = "horus-background";
    private static final int NOTIFICATION_ID = 240913;
    private static final long MAX_UPLOAD_BYTES = 180L * 1024L * 1024L;
    private static final Pattern SAFE_PACKAGE_PATTERN = Pattern.compile("^[a-zA-Z0-9._-]+$");
    private static final ExecutorService IO_EXECUTOR = Executors.newFixedThreadPool(3);

    public static boolean isAccessibilityEnabled(Context context) {
        if (context == null) return false;
        try {
            String expected = context.getPackageName() + "/" + PhoneAgentService.class.getName();
            String enabled = Settings.Secure.getString(
                    context.getContentResolver(),
                    Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES);
            if (TextUtils.isEmpty(enabled)) return false;
            return enabled.contains(expected) || enabled.contains(context.getPackageName() + "/.PhoneAgentService");
        } catch (Exception ignored) {
            return false;
        }
    }

    private boolean hasFullStoragePermission(Context ctx) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            return Environment.isExternalStorageManager();
        }
        return ContextCompat.checkSelfPermission(ctx, Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED;
    }

    private File resolveSafeStorageTarget(String rawInput) throws IOException {
        File root = Environment.getExternalStorageDirectory();
        if (root == null) {
            throw new IOException("Penyimpanan internal HP tidak tersedia");
        }
        String rootCanonical = root.getCanonicalPath();
        if (rawInput == null || rawInput.trim().isEmpty() || ".".equals(rawInput.trim()) || "/".equals(rawInput.trim())) {
            return new File(rootCanonical);
        }
        String trimmed = rawInput.trim();
        File candidate;
        if (trimmed.startsWith("/")) {
            candidate = new File(trimmed);
        } else {
            String rel = trimmed.replaceFirst("^/+", "");
            candidate = new File(root, rel);
        }
        String canonical = candidate.getCanonicalPath();
        if (!canonical.equals(rootCanonical) && !canonical.startsWith(rootCanonical + File.separator)) {
            throw new SecurityException("Akses path di luar penyimpanan internal ditolak");
        }
        return new File(canonical);
    }

    private String toRelativeStoragePath(File target) {
        try {
            String rootCanonical = Environment.getExternalStorageDirectory().getCanonicalPath();
            String targetCanonical = target.getCanonicalPath();
            if (targetCanonical.equals(rootCanonical)) return "";
            if (targetCanonical.startsWith(rootCanonical + File.separator)) {
                return targetCanonical.substring(rootCanonical.length() + 1).replace(File.separatorChar, '/');
            }
            return target.getName();
        } catch (Exception e) {
            return target.getName();
        }
    }

    private String guessMimeType(String filename) {
        if (filename == null) return "application/octet-stream";
        String lower = filename.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".apk")) return "application/vnd.android.package-archive";
        int dot = lower.lastIndexOf('.');
        if (dot >= 0 && dot < lower.length() - 1) {
            String ext = lower.substring(dot + 1);
            String detected = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
            if (detected != null && !detected.isEmpty()) return detected;
        }
        return "application/octet-stream";
    }

    private String drawableToBase64Png(Drawable drawable, int sizePx) {
        if (drawable == null) return "";
        try {
            Bitmap bmp;
            if (drawable instanceof BitmapDrawable && ((BitmapDrawable) drawable).getBitmap() != null) {
                Bitmap src = ((BitmapDrawable) drawable).getBitmap();
                bmp = Bitmap.createScaledBitmap(src, sizePx, sizePx, true);
            } else {
                bmp = Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.ARGB_8888);
                Canvas canvas = new Canvas(bmp);
                drawable.setBounds(0, 0, canvas.getWidth(), canvas.getHeight());
                drawable.draw(canvas);
            }
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            bmp.compress(Bitmap.CompressFormat.PNG, 90, out);
            return "data:image/png;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
        } catch (Exception ignored) {
            return "";
        }
    }

    private byte[] drawableToPngBytes(Drawable drawable, int sizePx) {
        if (drawable == null) return null;
        try {
            Bitmap bmp;
            if (drawable instanceof BitmapDrawable && ((BitmapDrawable) drawable).getBitmap() != null) {
                Bitmap src = ((BitmapDrawable) drawable).getBitmap();
                bmp = Bitmap.createScaledBitmap(src, sizePx, sizePx, true);
            } else {
                bmp = Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.ARGB_8888);
                Canvas canvas = new Canvas(bmp);
                drawable.setBounds(0, 0, canvas.getWidth(), canvas.getHeight());
                drawable.draw(canvas);
            }
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            bmp.compress(Bitmap.CompressFormat.PNG, 95, out);
            return out.toByteArray();
        } catch (Exception ignored) {
            return null;
        }
    }

    private JSObject streamToWorkspaceEndpoint(
            InputStream input,
            long contentLength,
            String serverUrl,
            String sessionDir,
            String folder,
            String fileName,
            String mimeType) throws Exception {
        String cleanServer = serverUrl.trim().replaceAll("/+$", "");
        if (!(cleanServer.startsWith("https://") || cleanServer.startsWith("http://"))) {
            throw new IllegalArgumentException("URL server tidak valid");
        }
        String safeFolder = folder == null ? "phone-files" : folder.replaceAll("[^a-zA-Z0-9_-]", "");
        if (safeFolder.isEmpty()) safeFolder = "phone-files";
        String safeName = fileName == null ? "file.bin" : new File(fileName).getName().replaceAll("[^a-zA-Z0-9._-]", "_");
        if (safeName.isEmpty() || ".".equals(safeName) || "..".equals(safeName)) safeName = "file.bin";

        String endpoint = cleanServer + "/api/workspace/upload-stream"
                + "?dir=" + URLEncoder.encode(sessionDir, "UTF-8")
                + "&folder=" + URLEncoder.encode(safeFolder, "UTF-8")
                + "&name=" + URLEncoder.encode(safeName, "UTF-8")
                + "&mime=" + URLEncoder.encode(mimeType != null ? mimeType : "application/octet-stream", "UTF-8");

        HttpURLConnection conn = (HttpURLConnection) new URL(endpoint).openConnection();
        conn.setRequestMethod("POST");
        conn.setDoOutput(true);
        conn.setConnectTimeout(15000);
        conn.setReadTimeout(90000);
        conn.setRequestProperty("Content-Type", "application/octet-stream");
        if (contentLength > 0) {
            conn.setFixedLengthStreamingMode(contentLength);
        } else {
            conn.setChunkedStreamingMode(65536);
        }

        byte[] buffer = new byte[65536];
        try (OutputStream os = conn.getOutputStream()) {
            int read;
            while ((read = input.read(buffer)) != -1) {
                os.write(buffer, 0, read);
            }
            os.flush();
        }

        int status = conn.getResponseCode();
        InputStream respStream = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
        StringBuilder sb = new StringBuilder();
        if (respStream != null) {
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(respStream, StandardCharsets.UTF_8))) {
                String line;
                while ((line = reader.readLine()) != null) {
                    sb.append(line);
                }
            }
        }
        if (status >= 400) {
            throw new IOException("Upload ke workspace gagal (HTTP " + status + "): " + sb.toString());
        }
        JSObject parsed = new JSObject(sb.toString());
        if (parsed.has("uploaded")) {
            return parsed.getJSObject("uploaded");
        }
        return parsed;
    }

    @PluginMethod
    public void getAgentStatus(PluginCall call) {
        Context ctx = getContext();
        PhoneAgentService svc = PhoneAgentService.instance;
        JSObject result = new JSObject();
        result.put("enabled", isAccessibilityEnabled(ctx));
        result.put("connected", svc != null);
        result.put("working", svc != null && svc.isWorking());
        result.put("controlEnabled", svc != null && svc.isControlEnabled());
        result.put("thinkingEnabled", svc != null && svc.isThinkingEnabled());
        result.put("server", svc != null ? svc.server() : PhoneAgentService.DEFAULT_SERVER);
        result.put("overlayMode", "accessibility-only");
        result.put("storageGranted", hasFullStoragePermission(ctx));
        call.resolve(result);
    }

    @PluginMethod
    public void getStoragePermissionStatus(PluginCall call) {
        Context ctx = getContext();
        File root = Environment.getExternalStorageDirectory();
        JSObject result = new JSObject();
        result.put("granted", hasFullStoragePermission(ctx));
        result.put("sdkInt", Build.VERSION.SDK_INT);
        result.put("needsAllFilesAccess", Build.VERSION.SDK_INT >= Build.VERSION_CODES.R);
        result.put("rootPath", root != null ? root.getAbsolutePath() : "/storage/emulated/0");
        call.resolve(result);
    }

    @PluginMethod
    public void requestStoragePermission(PluginCall call) {
        Context ctx = getContext();
        if (hasFullStoragePermission(ctx)) {
            JSObject res = new JSObject();
            res.put("granted", true);
            res.put("openedSettings", false);
            call.resolve(res);
            return;
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                Intent intent;
                try {
                    intent = new Intent(
                            Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
                            Uri.parse("package:" + ctx.getPackageName()));
                } catch (Exception ignored) {
                    intent = new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION);
                }
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(intent);
                JSObject res = new JSObject();
                res.put("granted", false);
                res.put("openedSettings", true);
                call.resolve(res);
                return;
            }
            if (getActivity() != null) {
                getActivity().requestPermissions(
                        new String[]{Manifest.permission.READ_EXTERNAL_STORAGE, Manifest.permission.WRITE_EXTERNAL_STORAGE},
                        STORAGE_PERMISSION_REQUEST);
            }
            JSObject res = new JSObject();
            res.put("granted", hasFullStoragePermission(ctx));
            res.put("openedSettings", false);
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Gagal meminta izin akses file HP", e);
        }
    }

    @PluginMethod
    public void listDeviceFiles(PluginCall call) {
        String dirArg = call.getString("dir", "");
        String queryArg = call.getString("query", "");
        int limitArg = Math.max(1, Math.min(300, call.getInt("limit", 120)));
        boolean recursiveArg = Boolean.TRUE.equals(call.getBoolean("recursive", false));

        IO_EXECUTOR.execute(() -> {
            try {
                Context ctx = getContext();
                boolean granted = hasFullStoragePermission(ctx);
                File target = resolveSafeStorageTarget(dirArg);
                if (!target.exists() || !target.isDirectory()) {
                    call.reject("Folder tidak ditemukan di penyimpanan HP: " + dirArg);
                    return;
                }

                String query = queryArg == null ? "" : queryArg.trim().toLowerCase(Locale.ROOT);
                boolean doSearch = !query.isEmpty() || recursiveArg;
                List<File> collected = new ArrayList<>();

                if (!doSearch) {
                    File[] children = target.listFiles();
                    if (children != null) {
                        collected.addAll(Arrays.asList(children));
                    }
                } else {
                    collectMatchingFiles(target, query, collected, 0, 3, Math.max(limitArg * 2, 240));
                }

                Collections.sort(collected, new Comparator<File>() {
                    @Override
                    public int compare(File a, File b) {
                        if (a.isDirectory() != b.isDirectory()) {
                            return a.isDirectory() ? -1 : 1;
                        }
                        return a.getName().compareToIgnoreCase(b.getName());
                    }
                });

                JSArray items = new JSArray();
                int count = 0;
                for (File f : collected) {
                    if (count >= limitArg) break;
                    JSObject row = new JSObject();
                    row.put("name", f.getName());
                    row.put("path", f.getAbsolutePath());
                    row.put("relativePath", toRelativeStoragePath(f));
                    row.put("isDirectory", f.isDirectory());
                    row.put("size", f.isDirectory() ? 0L : f.length());
                    row.put("modifiedAt", f.lastModified());
                    row.put("mimeType", f.isDirectory() ? "inode/directory" : guessMimeType(f.getName()));
                    items.put(row);
                    count++;
                }

                JSObject result = new JSObject();
                result.put("permissionGranted", granted);
                result.put("rootPath", Environment.getExternalStorageDirectory().getAbsolutePath());
                result.put("currentDir", target.getAbsolutePath());
                result.put("relativeDir", toRelativeStoragePath(target));
                result.put("totalFound", collected.size());
                result.put("returned", count);
                result.put("items", items);
                call.resolve(result);
            } catch (Exception e) {
                call.reject("Gagal membaca daftar file HP: " + e.getMessage(), e);
            }
        });
    }

    private void collectMatchingFiles(File dir, String query, List<File> out, int depth, int maxDepth, int maxCollect) {
        if (out.size() >= maxCollect || depth > maxDepth) return;
        File[] children = dir.listFiles();
        if (children == null) return;
        for (File child : children) {
            if (out.size() >= maxCollect) break;
            String name = child.getName();
            if ("Android".equals(name) && depth == 0 && !query.contains("android")) {
                // Tetap boleh masuk kalau user mencari Android, tapi skip default scan berat Android/data
                continue;
            }
            if (query.isEmpty() || name.toLowerCase(Locale.ROOT).contains(query)) {
                out.add(child);
            }
            if (child.isDirectory() && depth < maxDepth) {
                collectMatchingFiles(child, query, out, depth + 1, maxDepth, maxCollect);
            }
        }
    }

    @PluginMethod
    public void readDeviceFileText(PluginCall call) {
        String pathArg = call.getString("path", "");
        int maxBytes = Math.max(1024, Math.min(524288, call.getInt("maxBytes", 262144)));
        if (pathArg == null || pathArg.trim().isEmpty()) {
            call.reject("Path file wajib diisi");
            return;
        }
        IO_EXECUTOR.execute(() -> {
            try {
                File target = resolveSafeStorageTarget(pathArg);
                if (!target.exists() || !target.isFile()) {
                    call.reject("File tidak ditemukan: " + pathArg);
                    return;
                }
                long totalSize = target.length();
                int toRead = (int) Math.min(totalSize, maxBytes);
                byte[] bytes = new byte[toRead];
                int offset = 0;
                try (FileInputStream fis = new FileInputStream(target)) {
                    while (offset < toRead) {
                        int n = fis.read(bytes, offset, toRead - offset);
                        if (n <= 0) break;
                        offset += n;
                    }
                }
                boolean isBinary = false;
                for (int i = 0; i < Math.min(offset, 4096); i++) {
                    if (bytes[i] == 0) {
                        isBinary = true;
                        break;
                    }
                }
                JSObject result = new JSObject();
                result.put("name", target.getName());
                result.put("path", target.getAbsolutePath());
                result.put("relativePath", toRelativeStoragePath(target));
                result.put("size", totalSize);
                result.put("truncated", totalSize > offset);
                result.put("isBinary", isBinary);
                result.put("mimeType", guessMimeType(target.getName()));
                result.put("content", isBinary ? "" : new String(bytes, 0, offset, StandardCharsets.UTF_8));
                call.resolve(result);
            } catch (Exception e) {
                call.reject("Gagal membaca file HP: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void uploadDeviceFile(PluginCall call) {
        String pathArg = call.getString("path", "");
        String serverUrl = call.getString("serverUrl", "");
        String sessionDir = call.getString("sessionDir", "");
        String folder = call.getString("folder", "phone-files");
        String overrideName = call.getString("fileName", "");

        if (pathArg == null || pathArg.trim().isEmpty() || serverUrl == null || sessionDir == null || sessionDir.trim().isEmpty()) {
            call.reject("Parameter path, serverUrl, dan sessionDir wajib diisi");
            return;
        }

        IO_EXECUTOR.execute(() -> {
            try {
                File target = resolveSafeStorageTarget(pathArg);
                if (!target.exists() || !target.isFile()) {
                    call.reject("File tidak ditemukan di HP: " + pathArg);
                    return;
                }
                long len = target.length();
                if (len > MAX_UPLOAD_BYTES) {
                    call.reject("Ukuran file melebihi batas 180 MB untuk transfer ke workspace");
                    return;
                }
                String sendName = (overrideName != null && !overrideName.trim().isEmpty())
                        ? overrideName.trim()
                        : target.getName();
                String mime = guessMimeType(sendName);
                try (FileInputStream fis = new FileInputStream(target)) {
                    JSObject uploaded = streamToWorkspaceEndpoint(fis, len, serverUrl, sessionDir, folder, sendName, mime);
                    JSObject result = new JSObject();
                    result.put("ok", true);
                    result.put("phonePath", target.getAbsolutePath());
                    result.put("relativePhonePath", toRelativeStoragePath(target));
                    result.put("uploaded", uploaded);
                    call.resolve(result);
                }
            } catch (Exception e) {
                call.reject("Gagal mengirim file HP ke workspace: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void listInstalledApks(PluginCall call) {
        String queryArg = call.getString("query", "");
        boolean includeSystem = Boolean.TRUE.equals(call.getBoolean("includeSystem", false));
        boolean includeIcons = Boolean.TRUE.equals(call.getBoolean("includeIcons", true));
        int limit = Math.max(1, Math.min(400, call.getInt("limit", 200)));

        IO_EXECUTOR.execute(() -> {
            try {
                Context ctx = getContext();
                PackageManager pm = ctx.getPackageManager();
                List<ApplicationInfo> apps = pm.getInstalledApplications(PackageManager.GET_META_DATA);
                String q = queryArg == null ? "" : queryArg.trim().toLowerCase(Locale.ROOT);
                String selfPkg = ctx.getPackageName();

                List<JSObject> rows = new ArrayList<>();
                for (ApplicationInfo ai : apps) {
                    boolean isSystem = (ai.flags & ApplicationInfo.FLAG_SYSTEM) != 0
                            && (ai.flags & ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) == 0;
                    if (isSystem && !includeSystem) continue;
                    if (ai.sourceDir == null || ai.sourceDir.isEmpty()) continue;

                    String label;
                    try {
                        CharSequence cs = ai.loadLabel(pm);
                        label = cs != null ? cs.toString().trim() : ai.packageName;
                    } catch (Exception ignored) {
                        label = ai.packageName;
                    }
                    if (label.isEmpty()) label = ai.packageName;

                    if (!q.isEmpty()) {
                        String lLow = label.toLowerCase(Locale.ROOT);
                        String pLow = ai.packageName.toLowerCase(Locale.ROOT);
                        if (!lLow.contains(q) && !pLow.contains(q)) continue;
                    }

                    File apkFile = new File(ai.sourceDir);
                    long sizeBytes = apkFile.exists() ? apkFile.length() : 0L;
                    String versionName = "";
                    long versionCode = 0L;
                    try {
                        PackageInfo pi = pm.getPackageInfo(ai.packageName, 0);
                        versionName = pi.versionName != null ? pi.versionName : "";
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                            versionCode = pi.getLongVersionCode();
                        } else {
                            versionCode = pi.versionCode;
                        }
                    } catch (Exception ignored) {
                    }

                    JSObject item = new JSObject();
                    item.put("packageName", ai.packageName);
                    item.put("name", label);
                    item.put("versionName", versionName);
                    item.put("versionCode", versionCode);
                    item.put("isSystem", isSystem);
                    item.put("isSelf", selfPkg.equals(ai.packageName));
                    item.put("sourceDir", ai.sourceDir);
                    item.put("splitCount", ai.splitSourceDirs != null ? ai.splitSourceDirs.length : 0);
                    item.put("sizeBytes", sizeBytes);
                    if (includeIcons) {
                        try {
                            item.put("icon", drawableToBase64Png(ai.loadIcon(pm), 48));
                        } catch (Exception ignored) {
                            item.put("icon", "");
                        }
                    }
                    rows.add(item);
                }

                Collections.sort(rows, new Comparator<JSObject>() {
                    @Override
                    public int compare(JSObject a, JSObject b) {
                        boolean aSys = a.optBoolean("isSystem", false);
                        boolean bSys = b.optBoolean("isSystem", false);
                        if (aSys != bSys) return aSys ? 1 : -1;
                        String na = a.optString("name", "");
                        String nb = b.optString("name", "");
                        return na.compareToIgnoreCase(nb);
                    }
                });

                JSArray out = new JSArray();
                int count = Math.min(limit, rows.size());
                for (int i = 0; i < count; i++) {
                    out.put(rows.get(i));
                }

                JSObject result = new JSObject();
                result.put("total", rows.size());
                result.put("returned", count);
                result.put("apks", out);
                call.resolve(result);
            } catch (Exception e) {
                call.reject("Gagal mengambil daftar APK di HP: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void uploadInstalledApk(PluginCall call) {
        String packageName = call.getString("packageName", "");
        String serverUrl = call.getString("serverUrl", "");
        String sessionDir = call.getString("sessionDir", "");

        if (packageName == null || !SAFE_PACKAGE_PATTERN.matcher(packageName.trim()).matches()) {
            call.reject("Nama paket APK tidak valid");
            return;
        }
        if (serverUrl == null || sessionDir == null || sessionDir.trim().isEmpty()) {
            call.reject("serverUrl dan sessionDir wajib diisi");
            return;
        }

        final String cleanPkg = packageName.trim();
        IO_EXECUTOR.execute(() -> {
            try {
                Context ctx = getContext();
                PackageManager pm = ctx.getPackageManager();
                ApplicationInfo ai = pm.getApplicationInfo(cleanPkg, PackageManager.GET_META_DATA);
                if (ai.sourceDir == null || ai.sourceDir.isEmpty()) {
                    call.reject("File sumber APK tidak ditemukan untuk " + cleanPkg);
                    return;
                }
                File apkFile = new File(ai.sourceDir);
                if (!apkFile.exists() || !apkFile.canRead()) {
                    call.reject("File APK tidak dapat dibaca oleh sistem Android: " + cleanPkg);
                    return;
                }
                long len = apkFile.length();
                if (len > MAX_UPLOAD_BYTES) {
                    call.reject("Ukuran base APK terlalu besar (" + (len / (1024 * 1024)) + " MB, maks 180 MB)");
                    return;
                }

                CharSequence cs = ai.loadLabel(pm);
                String appName = cs != null && cs.length() > 0 ? cs.toString().trim() : cleanPkg;
                String versionName = "";
                try {
                    PackageInfo pi = pm.getPackageInfo(cleanPkg, 0);
                    versionName = pi.versionName != null ? pi.versionName : "";
                } catch (Exception ignored) {
                }

                JSObject uploadedApk;
                try (FileInputStream fis = new FileInputStream(apkFile)) {
                    uploadedApk = streamToWorkspaceEndpoint(
                            fis,
                            len,
                            serverUrl,
                            sessionDir,
                            "phone-apks",
                            cleanPkg + ".apk",
                            "application/vnd.android.package-archive");
                }

                JSObject uploadedIcon = null;
                try {
                    byte[] iconPng = drawableToPngBytes(ai.loadIcon(pm), 192);
                    if (iconPng != null && iconPng.length > 0) {
                        try (ByteArrayInputStream bis = new ByteArrayInputStream(iconPng)) {
                            uploadedIcon = streamToWorkspaceEndpoint(
                                    bis,
                                    iconPng.length,
                                    serverUrl,
                                    sessionDir,
                                    "phone-apks",
                                    cleanPkg + "-icon.png",
                                    "image/png");
                        }
                    }
                } catch (Exception ignored) {
                }

                JSArray uploadedSplits = new JSArray();
                int splitCount = ai.splitSourceDirs != null ? ai.splitSourceDirs.length : 0;
                if (ai.splitSourceDirs != null) {
                    int uploadedSplitTotal = 0;
                    for (String splitPath : ai.splitSourceDirs) {
                        if (uploadedSplitTotal >= 3) break;
                        if (splitPath == null) continue;
                        File sf = new File(splitPath);
                        if (!sf.exists() || !sf.canRead() || sf.length() > 50L * 1024L * 1024L) continue;
                        try (FileInputStream sfis = new FileInputStream(sf)) {
                            String splitName = cleanPkg + "-" + sf.getName();
                            JSObject upSplit = streamToWorkspaceEndpoint(
                                    sfis,
                                    sf.length(),
                                    serverUrl,
                                    sessionDir,
                                    "phone-apks",
                                    splitName,
                                    "application/vnd.android.package-archive");
                            uploadedSplits.put(upSplit);
                            uploadedSplitTotal++;
                        } catch (Exception ignored) {
                        }
                    }
                }

                JSObject result = new JSObject();
                result.put("ok", true);
                result.put("packageName", cleanPkg);
                result.put("appName", appName);
                result.put("versionName", versionName);
                result.put("sizeBytes", len);
                result.put("splitCount", splitCount);
                result.put("uploadedApk", uploadedApk);
                if (uploadedIcon != null) result.put("uploadedIcon", uploadedIcon);
                result.put("uploadedSplits", uploadedSplits);
                call.resolve(result);
            } catch (Exception e) {
                call.reject("Gagal mengekspor APK dari HP: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void inspectInstalledAppUi(PluginCall call) {
        String packageName = call.getString("packageName", "");
        String serverUrl = call.getString("serverUrl", "");
        String sessionDir = call.getString("sessionDir", "");
        if (serverUrl == null || sessionDir == null || sessionDir.trim().isEmpty()) {
            call.reject("serverUrl dan sessionDir wajib diisi");
            return;
        }
        PhoneAgentService svc = PhoneAgentService.instance;
        if (svc == null) {
            call.reject("Aktifkan Layanan Aksesibilitas Horus di Pengaturan Android untuk mengambil screenshot langsung layar app.");
            return;
        }

        final String cleanPkg = packageName == null ? "" : packageName.trim();
        IO_EXECUTOR.execute(() -> {
            try {
                PhoneAgentService.UiInspectionResult snap = svc.inspectAppUiSync(cleanPkg);
                JSObject uploaded = null;
                if (snap.pngBytes != null && snap.pngBytes.length > 0) {
                    String safeStem = (cleanPkg.isEmpty() ? snap.activePackage : cleanPkg)
                            .replaceAll("[^a-zA-Z0-9._-]", "_");
                    if (safeStem.isEmpty()) safeStem = "app";
                    try (ByteArrayInputStream bis = new ByteArrayInputStream(snap.pngBytes)) {
                        uploaded = streamToWorkspaceEndpoint(
                                bis,
                                snap.pngBytes.length,
                                serverUrl,
                                sessionDir,
                                "phone-apks",
                                safeStem + "-screen-" + System.currentTimeMillis() + ".png",
                                "image/png");
                    }
                }
                JSObject res = new JSObject();
                res.put("ok", uploaded != null || (snap.uiTree != null && !snap.uiTree.isEmpty()));
                res.put("packageName", cleanPkg);
                res.put("activePackage", snap.activePackage != null ? snap.activePackage : "");
                res.put("screenWidth", snap.width);
                res.put("screenHeight", snap.height);
                res.put("uiTree", snap.uiTree != null ? snap.uiTree : "");
                if (uploaded != null) res.put("uploadedScreenshot", uploaded);
                if (snap.error != null) res.put("warning", snap.error);
                call.resolve(res);
            } catch (Exception e) {
                call.reject("Gagal mengambil tampilan layar app: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void openAccessibilitySettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Tidak bisa membuka Pengaturan Aksesibilitas", e);
        }
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        try {
            Intent intent = new Intent(
                    Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.parse("package:" + getContext().getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Tidak bisa membuka Info Aplikasi", e);
        }
    }

    @PluginMethod
    public void setAgentServer(PluginCall call) {
        String url = call.getString("url", "");
        if (url == null || !(url.startsWith("https://") || url.startsWith("http://"))) {
            call.reject("Alamat server harus diawali https:// atau http://");
            return;
        }
        String clean = url.trim().replaceAll("/+$", "");
        getContext().getSharedPreferences(PhoneAgentService.PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putString("server", clean)
                .apply();
        call.resolve();
    }

    @PluginMethod
    public void openAgentChat(PluginCall call) {
        PhoneAgentService svc = PhoneAgentService.instance;
        if (svc == null) {
            call.reject("Horus Agent belum aktif di Aksesibilitas");
            return;
        }
        svc.openChatOverlay();
        call.resolve();
    }

    @PluginMethod
    public void openAgentVoice(PluginCall call) {
        PhoneAgentService svc = PhoneAgentService.instance;
        if (svc == null) {
            call.reject("Horus Agent belum aktif di Aksesibilitas");
            return;
        }
        svc.openVoiceOverlay();
        call.resolve();
    }

    @PluginMethod
    public void saveFile(PluginCall call) {
        String filename = call.getString("filename");
        String data = call.getString("data");
        String mimeType = call.getString("mimeType", "application/octet-stream");
        if (filename == null || filename.trim().isEmpty() || data == null) {
            call.reject("Nama file atau data download kosong");
            return;
        }
        try {
            byte[] bytes = Base64.decode(data, Base64.DEFAULT);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, filename);
                values.put(MediaStore.Downloads.MIME_TYPE, mimeType);
                values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                values.put(MediaStore.Downloads.IS_PENDING, 1);
                Uri uri = getContext().getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (uri == null) throw new IllegalStateException("MediaStore menolak file");
                try (OutputStream output = getContext().getContentResolver().openOutputStream(uri)) {
                    if (output == null) throw new IllegalStateException("Tidak bisa membuka file Download");
                    output.write(bytes);
                }
                values.clear();
                values.put(MediaStore.Downloads.IS_PENDING, 0);
                getContext().getContentResolver().update(uri, values, null, null);
                JSObject result = new JSObject();
                result.put("uri", uri.toString());
                call.resolve(result);
            } else {
                File directory = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                if (!directory.exists() && !directory.mkdirs()) throw new IllegalStateException("Tidak bisa membuat folder Download");
                File target = new File(directory, filename);
                try (FileOutputStream output = new FileOutputStream(target)) {
                    output.write(bytes);
                }
                JSObject result = new JSObject();
                result.put("path", target.getAbsolutePath());
                call.resolve(result);
            }
        } catch (Exception error) {
            call.reject("Gagal menyimpan ke folder Download", error);
        }
    }

    /** Buka tautan https di browser HP (dipakai untuk login Google, karena WebView ditolak Google). */
    @PluginMethod
    public void openExternal(PluginCall call) {
        String url = call.getString("url");
        if (url == null || !url.startsWith("https://")) {
            call.reject("Alamat harus https");
            return;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getActivity().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage() == null ? "Browser tidak bisa dibuka" : e.getMessage());
        }
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(getContext(), Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            getActivity().requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, NOTIFICATION_PERMISSION_REQUEST);
        }
        call.resolve();
    }

    public static void showBackgroundNotification(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return;
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "Horus standby", NotificationManager.IMPORTANCE_LOW);
            channel.setDescription("Status Horus saat aplikasi berada di latar belakang");
            manager.createNotificationChannel(channel);
        }
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(com.horus.opencode.R.drawable.ic_stat_horus_cat)
            .setContentTitle("Horus lagi standby 😼")
            .setContentText("Aku tetap siap dipanggil. Tinggal balik ke app kalau mau lanjut ngoding!")
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setOngoing(true)
            .setAutoCancel(false)
            .setCategory(NotificationCompat.CATEGORY_SERVICE);
        manager.notify(NOTIFICATION_ID, builder.build());
    }

    public static void clearBackgroundNotification(Context context) {
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        manager.cancel(NOTIFICATION_ID);
    }
}
