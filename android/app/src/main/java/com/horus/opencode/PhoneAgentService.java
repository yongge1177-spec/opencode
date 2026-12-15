package com.horus.opencode;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.Path;
import android.graphics.Rect;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.view.Display;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityWindowInfo;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/**
 * Agent Horus yang membaca layar dan menggerakkan HP.
 * Tugas hanya bisa dimulai dari ikon melayang di HP ini; server cuma menjawab "langkah berikutnya".
 */
public class PhoneAgentService extends AccessibilityService {
    static final String DEFAULT_SERVER = "https://opencode-production-57ac3353.up.railway.app";
    private static final int MAX_STEPS = 150;

    static volatile PhoneAgentService instance;

    private final Handler main = new Handler(Looper.getMainLooper());
    private final List<AccessibilityNodeInfo> nodes = new ArrayList<>();
    private final List<String> memory = new ArrayList<>();
    private final BlockingQueue<String> replies = new ArrayBlockingQueue<>(1);
    private AgentOverlay overlay;
    private volatile int run; // naik tiap mulai/berhenti; loop lama berhenti sendiri
    private volatile boolean working;
    private volatile boolean waitingReply;

    @Override
    public void onServiceConnected() {
        instance = this;
        overlay = new AgentOverlay(this);
        overlay.showBubble();
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {}

    @Override
    public void onInterrupt() {}

    @Override
    public boolean onUnbind(Intent intent) {
        stopTask();
        if (overlay != null) overlay.destroy();
        instance = null;
        return super.onUnbind(intent);
    }

    private SharedPreferences prefs() {
        return getSharedPreferences("horus-agent", Context.MODE_PRIVATE);
    }

    boolean isControlEnabled() {
        return prefs().getBoolean("control", true);
    }

    void setControlEnabled(boolean on) {
        prefs().edit().putBoolean("control", on).apply();
    }

    String server() {
        return prefs().getString("server", DEFAULT_SERVER);
    }

    void setServer(String url) {
        prefs().edit().putString("server", url.replaceAll("/+$", "")).apply();
    }

    boolean isWorking() {
        return working;
    }

    /** Dipanggil dari kolom chat: perintah baru, atau jawaban untuk pertanyaan agent. */
    void submit(String text) {
        if (waitingReply) {
            replies.offer(text);
        } else if (!working) {
            startTask(text);
        }
    }

    void stopTask() {
        run++;
        working = false;
        waitingReply = false;
        replies.offer("\u0000");
        if (overlay != null) overlay.setWorking(false, "");
    }

    void startTask(String task) {
        final int mine = ++run;
        working = true;
        replies.clear();
        overlay.setWorking(true, "Membaca layar…");
        new Thread(() -> loop(task, mine), "horus-agent").start();
    }

    // ---------- loop utama ----------
    private void loop(String task, int mine) {
        List<String> history = new ArrayList<>(memory);
        String finalText = null;
        try {
            sleep(700); // tunggu panel chat tertutup
            int failures = 0;
            for (int step = 1; step <= MAX_STEPS && mine == run; step++) {
                String screen = readScreen();
                JSONObject body = new JSONObject();
                body.put("task", task);
                body.put("screen", screen);
                body.put("control", isControlEnabled());
                body.put("step", step);
                if (step == 1) body.put("apps", new JSONArray(installedApps()));
                body.put("history", new JSONArray(history.subList(Math.max(0, history.size() - 25), history.size())));

                JSONObject action;
                try {
                    action = post(server() + "/api/phone/step", body);
                    failures = 0;
                } catch (Exception e) {
                    if (++failures >= 4) throw e;
                    say(mine, "Koneksi tersendat, coba lagi…");
                    sleep(2500);
                    continue;
                }
                if (mine != run) return;

                String name = action.optString("action");
                String note = action.optString("say");
                if (!note.isEmpty()) say(mine, note);

                if (name.equals("done")) {
                    finalText = action.optString("summary", note.isEmpty() ? "Selesai." : note);
                    break;
                }
                if (name.equals("ask")) {
                    String answer = waitReply(mine, action.optString("question", note));
                    if (answer == null) return;
                    history.add("Horus bertanya: " + action.optString("question") + " | Pemilik menjawab: " + answer);
                    continue;
                }
                if (!isControlEnabled()) {
                    finalText = note.isEmpty() ? "Kendali layar sedang OFF, jadi aku tidak menyentuh apa pun." : note;
                    break;
                }
                String result = perform(action, mine);
                if (mine != run) return;
                history.add("Langkah " + step + ": " + name + " " + action.optString("target", action.optString("app", action.optString("url", action.optString("text")))) + " → " + result);
                sleep(name.equals("open_app") || name.equals("open_url") ? 2500 : 1100);
                if (step == MAX_STEPS) finalText = "Sudah " + MAX_STEPS + " langkah, aku berhenti dulu. Kirim \"lanjut\" kalau mau diteruskan.";
            }
        } catch (Exception e) {
            finalText = "Gagal: " + e.getMessage() + "\nServer: " + server();
        }
        if (mine != run || finalText == null) return;
        working = false;
        memory.add("Tugas sebelumnya: " + task + " | Hasil: " + finalText);
        while (memory.size() > 6) memory.remove(0);
        String text = finalText;
        main.post(() -> {
            overlay.setWorking(false, "");
            overlay.addMessage(false, text);
            overlay.openChat();
        });
    }

    private void say(int mine, String text) {
        main.post(() -> {
            if (mine != run) return;
            overlay.setWorking(true, text);
            overlay.addMessage(false, text);
        });
    }

    private String waitReply(int mine, String question) throws InterruptedException {
        replies.clear();
        waitingReply = true;
        main.post(() -> {
            overlay.addMessage(false, question);
            overlay.openChat();
        });
        String answer = replies.poll(10, TimeUnit.MINUTES);
        waitingReply = false;
        if (answer == null || answer.equals("\u0000") || mine != run) {
            if (mine == run) stopTask();
            return null;
        }
        main.post(overlay::closePanel);
        sleep(700);
        return answer;
    }

    private boolean confirm(int mine, String what) throws InterruptedException {
        BlockingQueue<Boolean> answer = new ArrayBlockingQueue<>(1);
        main.post(() -> overlay.askConfirm(what, answer::offer));
        for (int i = 0; i < 600 && mine == run; i++) {
            Boolean yes = answer.poll(500, TimeUnit.MILLISECONDS);
            if (yes != null) {
                sleep(500);
                return yes;
            }
        }
        main.post(overlay::dismissConfirm);
        return false;
    }

    // ---------- membaca layar ----------
    private AccessibilityNodeInfo appRoot() {
        for (AccessibilityWindowInfo window : getWindows()) {
            if (window.getType() != AccessibilityWindowInfo.TYPE_APPLICATION) continue;
            AccessibilityNodeInfo root = window.getRoot();
            if (root != null) return root;
        }
        return getRootInActiveWindow();
    }

    private String appLabel(String packageName) {
        try {
            PackageManager pm = getPackageManager();
            return pm.getApplicationLabel(pm.getApplicationInfo(packageName, 0)).toString();
        } catch (Exception e) {
            return packageName;
        }
    }

    private boolean blockedNow(AccessibilityNodeInfo root) {
        if (root == null || root.getPackageName() == null) return false;
        String pkg = root.getPackageName().toString();
        return SafetyRules.isBlockedApp(pkg, appLabel(pkg));
    }

    private String readScreen() {
        synchronized (nodes) {
            nodes.clear();
            AccessibilityNodeInfo root = appRoot();
            if (root == null) return "(layar tidak terbaca)";
            String pkg = String.valueOf(root.getPackageName());
            if (blockedNow(root)) {
                return "APP: " + appLabel(pkg) + "\n(App ini berisi data sensitif. Isinya tidak dibaca dan tidak boleh disentuh. Gunakan home/back/open_app.)";
            }
            StringBuilder out = new StringBuilder("APP: " + appLabel(pkg) + " (" + pkg + ")\n");
            collect(root, out, 0);
            return out.length() > 9000 ? out.substring(0, 9000) : out.toString();
        }
    }

    private void collect(AccessibilityNodeInfo node, StringBuilder out, int depth) {
        if (node == null || depth > 40 || nodes.size() >= 150) return;
        if (node.isVisibleToUser()) {
            String text = node.isPassword() ? "(kata sandi disembunyikan)" : node.getText() != null ? node.getText().toString() : "";
            String desc = node.getContentDescription() != null ? node.getContentDescription().toString() : "";
            boolean usable = node.isClickable() || node.isEditable() || node.isScrollable() || node.isCheckable();
            if (usable || !text.isEmpty() || !desc.isEmpty()) {
                nodes.add(node);
                String kind = String.valueOf(node.getClassName());
                out.append('[').append(nodes.size()).append("] ").append(kind.substring(kind.lastIndexOf('.') + 1));
                if (!text.isEmpty()) out.append(" \"").append(clip(text)).append('"');
                if (!desc.isEmpty() && !desc.equals(text)) out.append(" ket=\"").append(clip(desc)).append('"');
                String id = node.getViewIdResourceName();
                if (id != null) out.append(" id=").append(id.substring(id.indexOf('/') + 1));
                if (node.isClickable()) out.append(" klik");
                if (node.isEditable()) out.append(" isian");
                if (node.isScrollable()) out.append(" gulir");
                if (node.isChecked()) out.append(" tercentang");
                out.append('\n');
            }
        }
        for (int i = 0; i < node.getChildCount(); i++) collect(node.getChild(i), out, depth + 1);
    }

    private static String clip(String text) {
        String one = text.replace('\n', ' ');
        return one.length() > 90 ? one.substring(0, 90) + "…" : one;
    }

    private List<String> installedApps() {
        List<String> names = new ArrayList<>();
        Intent launcher = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
        for (ResolveInfo info : getPackageManager().queryIntentActivities(launcher, 0)) {
            String label = info.loadLabel(getPackageManager()).toString();
            if (!SafetyRules.isBlockedApp(info.activityInfo.packageName, label)) names.add(label);
        }
        return names;
    }

    // ---------- menjalankan aksi ----------
    private String perform(JSONObject action, int mine) throws InterruptedException {
        String name = action.optString("action");
        switch (name) {
            case "home":
                return performGlobalAction(GLOBAL_ACTION_HOME) ? "ok" : "gagal";
            case "back":
                return performGlobalAction(GLOBAL_ACTION_BACK) ? "ok" : "gagal";
            case "recents":
                return performGlobalAction(GLOBAL_ACTION_RECENTS) ? "ok" : "gagal";
            case "notifications":
                return performGlobalAction(GLOBAL_ACTION_NOTIFICATIONS) ? "ok" : "gagal";
            case "wait":
                sleep(2000);
                return "ok";
            case "open_app":
                return openApp(action.optString("app"));
            case "open_url":
                return openUrl(action.optString("url"));
            default:
                break;
        }
        if (blockedNow(appRoot())) return "ditolak: app sensitif";
        if (name.equals("scroll")) return scroll(action.optString("direction", "down"));

        AccessibilityNodeInfo node;
        synchronized (nodes) {
            int id = action.optInt("id", 0);
            node = id >= 1 && id <= nodes.size() ? nodes.get(id - 1) : null;
        }
        if (node == null || !node.refresh()) return "nomor elemen tidak ada, baca layar lagi";
        Rect box = new Rect();
        node.getBoundsInScreen(box);
        String label = clip(String.valueOf(node.getText() != null ? node.getText() : node.getContentDescription() != null ? node.getContentDescription() : "tombol ini"));

        if (name.equals("tap") || name.equals("long_press")) {
            if (SafetyRules.isRisky(node) && !confirm(mine, "Horus mau menekan \"" + label + "\" di " + appLabel(String.valueOf(node.getPackageName())) + ".\n\n" + typedText() + "Lanjutkan?")) {
                return "DITOLAK pemilik HP, jangan ulangi";
            }
            if (mine != run) return "dihentikan";
            overlay.showTouch(box.centerX(), box.centerY());
            sleep(350);
            AccessibilityNodeInfo target = node;
            int wanted = name.equals("tap") ? AccessibilityNodeInfo.ACTION_CLICK : AccessibilityNodeInfo.ACTION_LONG_CLICK;
            while (target != null && !(name.equals("tap") ? target.isClickable() : target.isLongClickable())) target = target.getParent();
            if (target != null && target.performAction(wanted)) return "ok";
            return swipe(box.centerX(), box.centerY(), box.centerX(), box.centerY(), name.equals("tap") ? 60 : 700) ? "ok" : "gagal";
        }
        if (name.equals("type")) {
            if (node.isPassword()) return "ditolak: kolom kata sandi harus diisi pemilik HP sendiri";
            overlay.showTouch(box.centerX(), box.centerY());
            node.performAction(AccessibilityNodeInfo.ACTION_FOCUS);
            Bundle args = new Bundle();
            args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, action.optString("text"));
            if (!node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)) return "gagal mengetik, coba tap kolomnya dulu";
            if (action.optBoolean("submit") && Build.VERSION.SDK_INT >= 30) {
                // tombol enter di app chat bisa berarti kirim
                String pkg = String.valueOf(node.getPackageName());
                if (pkg.matches("(?i).*(whatsapp|telegram|messag|mms|sms|instagram|discord|line).*")
                        && !confirm(mine, "Horus mau mengirim:\n\n\"" + action.optString("text") + "\"\n\nLanjutkan?")) {
                    return "DITOLAK pemilik HP";
                }
                sleep(300);
                node.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.getId());
            }
            return "ok";
        }
        return "aksi tidak dikenal";
    }

    /** Isi kolom teks yang sedang tampil, supaya pemilik tahu apa yang akan dikirim. */
    private String typedText() {
        synchronized (nodes) {
            for (AccessibilityNodeInfo n : nodes) {
                if (n.isEditable() && n.refresh() && !n.isPassword() && n.getText() != null && n.getText().length() > 0) {
                    return "Isi: \"" + clip(n.getText().toString()) + "\"\n\n";
                }
            }
        }
        return "";
    }

    private String openApp(String wanted) {
        PackageManager pm = getPackageManager();
        Intent launcher = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
        String want = wanted.toLowerCase().trim();
        ResolveInfo best = null;
        for (ResolveInfo info : pm.queryIntentActivities(launcher, 0)) {
            String label = info.loadLabel(pm).toString().toLowerCase();
            if (label.equals(want)) {
                best = info;
                break;
            }
            if (best == null && !want.isEmpty() && label.contains(want)) best = info;
        }
        if (best == null) return "app tidak ditemukan";
        String pkg = best.activityInfo.packageName;
        if (SafetyRules.isBlockedApp(pkg, best.loadLabel(pm).toString())) return "ditolak: app sensitif";
        Intent open = pm.getLaunchIntentForPackage(pkg);
        if (open == null) return "app tidak bisa dibuka";
        startActivity(open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        return "ok";
    }

    private String openUrl(String url) {
        if (!url.startsWith("https://") && !url.startsWith("http://")) return "hanya alamat http/https";
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            return "ok";
        } catch (Exception e) {
            return "tidak ada app untuk membuka alamat itu";
        }
    }

    private String scroll(String direction) {
        int w = getResources().getDisplayMetrics().widthPixels;
        int h = getResources().getDisplayMetrics().heightPixels;
        boolean ok;
        if (direction.equals("up")) ok = swipe(w / 2, h * 0.3f, w / 2, h * 0.75f, 350);
        else if (direction.equals("left")) ok = swipe(w * 0.85f, h / 2, w * 0.15f, h / 2, 300);
        else if (direction.equals("right")) ok = swipe(w * 0.15f, h / 2, w * 0.85f, h / 2, 300);
        else ok = swipe(w / 2, h * 0.75f, w / 2, h * 0.3f, 350);
        return ok ? "ok" : "gagal";
    }

    private boolean swipe(float x1, float y1, float x2, float y2, long ms) {
        overlay.showTouch((int) x1, (int) y1);
        Path path = new Path();
        path.moveTo(x1, y1);
        path.lineTo(x2, y2);
        CountDownLatch done = new CountDownLatch(1);
        final boolean[] ok = {false};
        boolean sent = dispatchGesture(
                new GestureDescription.Builder().addStroke(new GestureDescription.StrokeDescription(path, 0, ms)).build(),
                new GestureResultCallback() {
                    @Override
                    public void onCompleted(GestureDescription d) {
                        ok[0] = true;
                        done.countDown();
                    }

                    @Override
                    public void onCancelled(GestureDescription d) {
                        done.countDown();
                    }
                },
                main);
        if (!sent) return false;
        try {
            done.await(ms + 2000, TimeUnit.MILLISECONDS);
        } catch (InterruptedException e) {
            return false;
        }
        return ok[0];
    }

    // ---------- screenshot ----------
    void captureScreen() {
        if (Build.VERSION.SDK_INT < 30) {
            Toast.makeText(this, "Screenshot butuh Android 11 ke atas", Toast.LENGTH_LONG).show();
            return;
        }
        overlay.setHidden(true);
        main.postDelayed(() -> takeScreenshot(Display.DEFAULT_DISPLAY, getMainExecutor(), new TakeScreenshotCallback() {
            @Override
            public void onSuccess(ScreenshotResult result) {
                overlay.setHidden(false);
                Bitmap hardware = Bitmap.wrapHardwareBuffer(result.getHardwareBuffer(), result.getColorSpace());
                boolean saved = hardware != null && savePicture(hardware.copy(Bitmap.Config.ARGB_8888, false));
                result.getHardwareBuffer().close();
                overlay.flash(saved ? "Screenshot tersimpan di Galeri" : "Screenshot gagal disimpan");
            }

            @Override
            public void onFailure(int errorCode) {
                overlay.setHidden(false);
                overlay.flash("Screenshot gagal (kode " + errorCode + ")");
            }
        }), 350);
    }

    private boolean savePicture(Bitmap bitmap) {
        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.DISPLAY_NAME, "Horus_" + System.currentTimeMillis() + ".png");
        values.put(MediaStore.MediaColumns.MIME_TYPE, "image/png");
        values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Horus");
        Uri uri = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
        if (uri == null) return false;
        try (OutputStream out = getContentResolver().openOutputStream(uri)) {
            return out != null && bitmap.compress(Bitmap.CompressFormat.PNG, 100, out);
        } catch (Exception e) {
            return false;
        }
    }

    // ---------- jaringan ----------
    private static JSONObject post(String address, JSONObject body) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(address).openConnection();
        connection.setConnectTimeout(20000);
        connection.setReadTimeout(120000);
        connection.setRequestMethod("POST");
        connection.setRequestProperty("Content-Type", "application/json");
        connection.setDoOutput(true);
        try (OutputStream out = connection.getOutputStream()) {
            out.write(body.toString().getBytes(StandardCharsets.UTF_8));
        }
        int status = connection.getResponseCode();
        InputStream in = status < 400 ? connection.getInputStream() : connection.getErrorStream();
        ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        if (in != null) {
            byte[] chunk = new byte[4096];
            int n;
            while ((n = in.read(chunk)) > 0) buffer.write(chunk, 0, n);
            in.close();
        }
        connection.disconnect();
        String text = buffer.toString("UTF-8");
        if (status == 404) throw new Exception("Server belum punya kode terbaru (404)");
        if (status >= 400) throw new Exception("Server menjawab " + status + ": " + clip(text));
        return new JSONObject(text);
    }

    private static void sleep(long ms) throws InterruptedException {
        Thread.sleep(ms);
    }
}
