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
    static final String DEFAULT_SERVER = "https://horus-1.ai.studio";
    private static final int MAX_STEPS = 80;

    static volatile PhoneAgentService instance;

    private final Handler main = new Handler(Looper.getMainLooper());
    private final List<AccessibilityNodeInfo> nodes = new ArrayList<>();
    private final List<String> memory = new ArrayList<>();
    private final BlockingQueue<String> replies = new ArrayBlockingQueue<>(1);
    private AgentOverlay overlay;
    private volatile int run; // naik tiap mulai/berhenti; loop lama berhenti sendiri
    private volatile boolean working;
    private volatile boolean waitingReply;
    private volatile String otp; // kode OTP hanya disimpan di HP, tidak pernah dikirim ke server
    private boolean otpApproved;
    private String lastScreen = "";

    private static volatile boolean appInForeground;
    private WebFloat webFloat;

    static void setAppInForeground(boolean foreground) {
        appInForeground = foreground;
        PhoneAgentService svc = instance;
        if (svc != null && svc.overlay != null) {
            svc.main.post(() -> {
                svc.overlay.setHidden(foreground);
                if (svc.webFloat != null) svc.webFloat.setHidden(foreground);
            });
        }
    }

    @Override
    public void onServiceConnected() {
        instance = this;
        overlay = new AgentOverlay(this);
        // Ikon melayang di luar app = widget Horus terbaru (dimuat dari server), bukan ikon native lama.
        webFloat = new WebFloat(this, (android.view.WindowManager) getSystemService(WINDOW_SERVICE), getResources().getDisplayMetrics().density);
        webFloat.show();
        if (appInForeground) {
            overlay.setHidden(true);
            webFloat.setHidden(true);
        }
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {}

    @Override
    public void onInterrupt() {}

    @Override
    public boolean onUnbind(Intent intent) {
        stopTask();
        if (overlay != null) overlay.destroy();
        if (webFloat != null) webFloat.destroy();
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

    String geminiKey() {
        return prefs().getString("gemini_key", "");
    }

    void setGeminiKey(String key) {
        prefs().edit().putString("gemini_key", key == null ? "" : key.trim()).apply();
    }

    /** Hanya 4 huruf terakhir yang ditampilkan. */
    String maskedKey() {
        String k = geminiKey();
        return k.length() < 8 ? "" : "••••" + k.substring(k.length() - 4);
    }

    interface KeyCheckCallback {
        void done(boolean ok, String message);
    }

    void checkKey(KeyCheckCallback callback) {
        String key = geminiKey();
        new Thread(() -> {
            boolean ok = false;
            String message = "Tidak bisa menghubungi server";
            try {
                HttpURLConnection c = (HttpURLConnection) new URL(server() + "/api/phone/check-key").openConnection();
                c.setConnectTimeout(10000);
                c.setReadTimeout(25000);
                c.setRequestMethod("POST");
                c.setRequestProperty("x-gemini-key", key);
                c.setFixedLengthStreamingMode(0);
                c.setDoOutput(true);
                c.getOutputStream().close();
                int status = c.getResponseCode();
                InputStream in = status < 400 ? c.getInputStream() : c.getErrorStream();
                ByteArrayOutputStream buffer = new ByteArrayOutputStream();
                if (in != null) {
                    byte[] chunk = new byte[2048];
                    int n;
                    while ((n = in.read(chunk)) > 0) buffer.write(chunk, 0, n);
                    in.close();
                }
                c.disconnect();
                if (status == 404) {
                    message = "Server belum punya kode terbaru (404)";
                } else {
                    JSONObject json = new JSONObject(buffer.toString("UTF-8"));
                    ok = json.optBoolean("ok");
                    message = json.optString("message", message);
                }
            } catch (Exception ignored) {
            }
            boolean finalOk = ok;
            String finalMessage = message;
            main.post(() -> callback.done(finalOk, finalMessage));
        }).start();
    }

    String model() {
        return prefs().getString("model", "auto");
    }

    void setModel(String id) {
        prefs().edit().putString("model", id).apply();
    }

    String modelLabel() {
        switch (model()) {
            case "gemini-flash": return "Gemini Flash";
            case "gemini-pro": return "Gemini Pro";
            case "opencode-free": return "Model gratis";
            default: return "Otomatis";
        }
    }

    interface ModelsCallback {
        void done(JSONArray options);
    }

    /** Ambil daftar model dari server (yang belum aktif ditandai). */
    void fetchModels(ModelsCallback callback) {
        new Thread(() -> {
            JSONArray list = null;
            try {
                HttpURLConnection c = (HttpURLConnection) new URL(server() + "/api/phone/models").openConnection();
                c.setConnectTimeout(8000);
                c.setReadTimeout(8000);
                if (!geminiKey().isEmpty()) c.setRequestProperty("x-gemini-key", geminiKey());
                if (c.getResponseCode() == 200) {
                    ByteArrayOutputStream buffer = new ByteArrayOutputStream();
                    InputStream in = c.getInputStream();
                    byte[] chunk = new byte[4096];
                    int n;
                    while ((n = in.read(chunk)) > 0) buffer.write(chunk, 0, n);
                    in.close();
                    list = new JSONArray(buffer.toString("UTF-8"));
                }
                c.disconnect();
            } catch (Exception ignored) {
            }
            JSONArray result = list;
            if (result != null) main.post(() -> callback.done(result));
        }).start();
    }

    String server() {
        return prefs().getString("server", DEFAULT_SERVER);
    }

    void setServer(String url) {
        prefs().edit().putString("server", url.replaceAll("/+$", "")).apply();
        if (webFloat != null) main.post(webFloat::reload);
    }

    boolean isWorking() {
        return working;
    }

    private static final String[] DONE_LINES = {"Beres, sudah kukerjain.", "Sip, udah selesai ya.", "Oke, udah beres nih.", "Done, udah kuurus."};

    static String pick(String[] lines) {
        return lines[(int) (Math.random() * lines.length)];
    }

    boolean isWaitingReply() {
        return waitingReply;
    }

    /** Hanya untuk uji di emulator. */
    void debugVoice(String what) {
        if (overlay != null) overlay.debugVoice(what);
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
        otp = null;
        replies.offer("\u0000");
        pendingConfirm.offer(Boolean.FALSE);
        uiWorking(false, "");
    }

    void startTask(String task) {
        final int mine = ++run;
        working = true;
        // perintah dari pemilik = izin untuk bergerak; tombol Gerak hanya rem darurat
        setControlEnabled(true);
        otp = null;
        otpApproved = false;
        replies.clear();
        uiWorking(true, "Membaca layar…");
        new Thread(() -> loop(task, mine), "horus-agent").start();
    }

    // ---------- loop utama ----------
    private void loop(String task, int mine) {
        List<String> history = new ArrayList<>(memory);
        String finalText = null;
        try {
            sleep(700); // tunggu panel chat tertutup
            int failures = 0;
            String prevScreen = null;
            int sameScreen = 0;
            String prevName = "";
            for (int step = 1; step <= MAX_STEPS && mine == run; step++) {
                String screen = readScreen();
                lastScreen = screen;
                // Hemat: layar tidak berubah berkali-kali (selain menunggu) = macet, berhenti saja.
                if (screen.equals(prevScreen) && !prevName.equals("wait")) sameScreen++; else sameScreen = 0;
                prevScreen = screen;
                if (sameScreen >= 4) {
                    finalText = "Layar tidak berubah setelah beberapa langkah, jadi aku berhenti dulu. Coba perintah yang lebih jelas atau kirim \"lanjut\".";
                    break;
                }
                JSONObject body = new JSONObject();
                body.put("task", task);
                body.put("screen", screen);
                body.put("control", isControlEnabled());
                body.put("step", step);
                body.put("otpReady", otp != null);
                body.put("model", model());
                if (step == 1) body.put("apps", new JSONArray(installedApps()));
                body.put("history", new JSONArray(history.subList(Math.max(0, history.size() - 25), history.size())));

                JSONObject action;
                try {
                    action = post(server() + "/api/phone/step", body, "");
                    failures = 0;
                } catch (Exception e) {
                    if (++failures >= 4) throw e;
                    step(mine, "Koneksi tersendat, mencoba lagi…", "");
                    finishStep(mine, false);
                    sleep(2500);
                    continue;
                }
                if (mine != run) return;

                String name = action.optString("action");
                String note = action.optString("say");
                JSONArray serverSteps = action.optJSONArray("server_steps");
                if (serverSteps != null) {
                    for (int i = 0; i < serverSteps.length(); i++) {
                        JSONObject st = serverSteps.getJSONObject(i);
                        step(mine, st.optString("title"), st.optString("detail"));
                        finishStep(mine, true);
                        history.add("Server: " + st.optString("detail") + " → " + st.optString("result"));
                    }
                }

                String emotion = action.optString("emotion");
                if (!emotion.isEmpty()) {
                    lastEmotion = emotion;
                    ui(j("type", "emotion", "emotion", emotion));
                }
                if (name.equals("done")) {
                    finalText = action.optString("summary", note.isEmpty() ? pick(DONE_LINES) : note);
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
                step(mine, note.isEmpty() ? autoLabel(name, action) : note, detailOf(action));
                String result = perform(action, mine);
                if (mine != run) return;
                finishStep(mine, result.startsWith("ok"));
                prevName = name;
                history.add("Langkah " + step + ": " + name + " " + action.optString("target", action.optString("app", action.optString("url", action.optString("text")))) + " → " + result);
                sleep(name.equals("open_app") || name.equals("open_url") ? 2500 : 1100);
                if (step == MAX_STEPS) finalText = "Sudah " + MAX_STEPS + " langkah, aku berhenti dulu. Kirim \"lanjut\" kalau mau diteruskan.";
            }
        } catch (Exception e) {
            finalText = "Gagal: " + e.getMessage() + "\nServer: " + server();
        }
        if (mine != run || finalText == null) return;
        working = false;
        otp = null;
        memory.add("Tugas sebelumnya: " + task + " | Hasil: " + finalText);
        while (memory.size() > 6) memory.remove(0);
        String text = finalText;
        uiWorking(false, "");
        ui(j("type", "message", "text", text, "emotion", lastEmotion));
    }

    private void step(int mine, String title, String detail) {
        if (mine != run) return;
        uiWorking(true, title);
        ui(j("type", "step", "title", title, "detail", detail));
    }

    private void finishStep(int mine, boolean ok) {
        if (mine == run) ui(j("type", "stepdone", "ok", ok));
    }

    // ---------- kabar ke widget Horus (WebView) ----------
    private volatile String lastEmotion = "happy";
    final BlockingQueue<Boolean> pendingConfirm = new ArrayBlockingQueue<>(1);

    static JSONObject j(Object... kv) {
        JSONObject o = new JSONObject();
        try {
            for (int i = 0; i + 1 < kv.length; i += 2) o.put(String.valueOf(kv[i]), kv[i + 1]);
        } catch (Exception ignored) {
            // kunci selalu string
        }
        return o;
    }

    private void ui(JSONObject event) {
        main.post(() -> {
            if (webFloat != null) webFloat.dispatch(event.toString());
        });
    }

    private void uiWorking(boolean on, String title) {
        ui(j("type", "working", "on", on, "title", title == null ? "" : title));
    }

    private String labelOf(int id) {
        synchronized (nodes) {
            if (id >= 1 && id <= nodes.size()) {
                AccessibilityNodeInfo n = nodes.get(id - 1);
                CharSequence t = n.getText() != null && n.getText().length() > 0 ? n.getText() : n.getContentDescription();
                if (t != null && t.length() > 0 && !n.isPassword()) return clip(t.toString());
            }
        }
        return "elemen " + id;
    }

    private String autoLabel(String name, JSONObject action) {
        switch (name) {
            case "open_app": return "Membuka " + action.optString("app");
            case "open_url": return "Membuka halaman web";
            case "tap": return "Menekan \"" + labelOf(action.optInt("id")) + "\"";
            case "long_press": return "Menahan \"" + labelOf(action.optInt("id")) + "\"";
            case "type": return "Mengetik di \"" + labelOf(action.optInt("id")) + "\"";
            case "scroll": return "Menggulir layar";
            case "back": return "Kembali";
            case "home": return "Ke layar utama";
            case "recents": return "Membuka app terakhir";
            case "notifications": return "Membuka notifikasi";
            case "wait": return "Menunggu layar";
            case "get_otp": return "Mengambil kode OTP dari email";
            case "type_otp": return "Mengisi kode OTP";
            default: return "Bekerja…";
        }
    }

    /** Rincian teknis untuk dibuka di baris langkah. Teks yang diketik dan kode OTP tidak ditampilkan penuh. */
    private String detailOf(JSONObject action) {
        StringBuilder d = new StringBuilder(action.optString("action"));
        if (action.has("id")) d.append(" #").append(action.optInt("id"));
        if (action.has("app")) d.append(" ").append(action.optString("app"));
        if (action.has("url")) d.append(" ").append(clip(action.optString("url")));
        if (action.has("direction")) d.append(" ").append(action.optString("direction"));
        if (action.has("text")) d.append(" \"").append(clip(action.optString("text"))).append('"');
        if (action.has("site")) d.append(" untuk ").append(action.optString("site"));
        return d.toString();
        }

    private String waitReply(int mine, String question) throws InterruptedException {
        replies.clear();
        waitingReply = true;
        ui(j("type", "ask", "question", question, "emotion", lastEmotion));
        String answer = replies.poll(10, TimeUnit.MINUTES);
        waitingReply = false;
        if (answer == null || answer.equals("\u0000") || mine != run) {
            if (mine == run) stopTask();
            return null;
        }
        uiWorking(true, "Melanjutkan…");
        sleep(700);
        return answer;
    }

    private boolean confirm(int mine, String what) throws InterruptedException {
        pendingConfirm.clear();
        ui(j("type", "confirm", "what", what));
        for (int i = 0; i < 600 && mine == run; i++) {
            Boolean yes = pendingConfirm.poll(500, TimeUnit.MILLISECONDS);
            if (yes != null) {
                ui(j("type", "confirm", "what", ""));
                sleep(500);
                return yes;
            }
        }
        ui(j("type", "confirm", "what", ""));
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
        return SafetyRules.isBlockedApp(pkg, appLabel(pkg)) || SafetyRules.isEmailApp(pkg);
    }

    private String readScreen() {
        synchronized (nodes) {
            nodes.clear();
            AccessibilityNodeInfo root = appRoot();
            if (root == null) return "(layar tidak terbaca)";
            String pkg = String.valueOf(root.getPackageName());
            if (blockedNow(root)) {
                return "APP: " + appLabel(pkg) + "\n(App ini berisi data sensitif. Isinya tidak dibaca dan tidak boleh disentuh. Gunakan home/back/open_app. Kode OTP dari email diambil lewat get_otp.)";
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
            case "get_otp":
                return getOtp(action, mine);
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
        if (name.equals("type_otp")) {
            String code = otp;
            if (code == null) return "belum ada kode, panggil get_otp dulu";
            if (node.isPassword()) return "ditolak: kolom kata sandi";
            overlay.showTouch(box.centerX(), box.centerY());
            node.performAction(AccessibilityNodeInfo.ACTION_FOCUS);
            Bundle otpArgs = new Bundle();
            otpArgs.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, code);
            boolean typed = node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, otpArgs);
            if (typed) otp = null;
            return typed ? "ok" : "gagal mengisi kode, tap kolomnya dulu";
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

    // ---------- OTP dari email, dibaca di HP saja ----------
    private void collectTexts(AccessibilityNodeInfo node, List<String> out, int depth) {
        if (node == null || depth > 40 || out.size() > 300) return;
        if (node.isVisibleToUser()) {
            String t = node.getText() != null ? node.getText().toString() : "";
            String c = node.getContentDescription() != null ? node.getContentDescription().toString() : "";
            if (!t.isEmpty()) out.add(t);
            if (!c.isEmpty() && !c.equals(t)) out.add(c);
        }
        for (int i = 0; i < node.getChildCount(); i++) collectTexts(node.getChild(i), out, depth + 1);
    }

    private AccessibilityNodeInfo firstCodeMailRow(AccessibilityNodeInfo node, int depth) {
        if (node == null || depth > 40) return null;
        String t = node.getText() != null ? node.getText().toString() : "";
        String c = node.getContentDescription() != null ? node.getContentDescription().toString() : "";
        if (node.isVisibleToUser() && node.isClickable() && OtpScanner.looksLikeCodeMail(t + " " + c)) return node;
        for (int i = 0; i < node.getChildCount(); i++) {
            AccessibilityNodeInfo found = firstCodeMailRow(node.getChild(i), depth + 1);
            if (found != null) return found;
        }
        return null;
    }

    private String getOtp(JSONObject action, int mine) throws InterruptedException {
        String site = action.optString("site", "").trim();
        if (SafetyRules.isFinancialContext(site + " " + lastScreen)) {
            return "ditolak: untuk bank atau pembayaran, kode harus kamu isi sendiri";
        }
        if (!otpApproved) {
            String who = site.isEmpty() ? "situs ini" : "\"" + site + "\"";
            if (!confirm(mine, "Horus mau login ke " + who + " dan mengambil kode OTP dari Gmail di HP ini.\n\n"
                    + "Kode dibaca di HP saja. Isi email tidak dikirim ke server atau AI.\n\nLanjutkan?")) {
                return "DITOLAK pemilik HP, jangan ulangi";
            }
            otpApproved = true;
        }
        AccessibilityNodeInfo before = appRoot();
        String backPackage = before != null && before.getPackageName() != null ? before.getPackageName().toString() : null;
        Intent mail = getPackageManager().getLaunchIntentForPackage("com.google.android.gm");
        if (mail == null) return "app Gmail tidak ada di HP ini";
        startActivity(mail.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        sleep(3000);

        String code = null;
        for (int attempt = 0; attempt < 5 && code == null && mine == run; attempt++) {
            List<String> texts = new ArrayList<>();
            collectTexts(appRoot(), texts, 0);
            code = OtpScanner.find(texts, site);
            if (code == null) {
                // kode kadang tidak muncul di daftar: buka email pertama yang mirip kode lalu baca isinya
                AccessibilityNodeInfo row = firstCodeMailRow(appRoot(), 0);
                if (row != null && row.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
                    sleep(2200);
                    List<String> body = new ArrayList<>();
                    collectTexts(appRoot(), body, 0);
                    String joined = String.join(" ", body);
                    code = OtpScanner.extract(joined);
                    performGlobalAction(GLOBAL_ACTION_BACK);
                    sleep(900);
                }
            }
            if (code == null) {
                // tunggu email baru: tarik daftar ke bawah untuk menyegarkan
                int w = getResources().getDisplayMetrics().widthPixels;
                int h = getResources().getDisplayMetrics().heightPixels;
                swipe(w / 2f, h * 0.3f, w / 2f, h * 0.7f, 400);
                sleep(3500);
            }
        }

        // kembali ke app semula (browser)
        if (backPackage != null && !SafetyRules.isEmailApp(backPackage)) {
            Intent back = getPackageManager().getLaunchIntentForPackage(backPackage);
            if (back != null) startActivity(back.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } else {
            performGlobalAction(GLOBAL_ACTION_BACK);
        }
        sleep(1800);
        if (code == null) return "tidak ada email kode OTP baru. Minta kirim ulang kode lalu coba lagi";
        otp = code;
        return "ok: kode " + code.length() + " digit tersimpan di HP, pakai type_otp";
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

    void openBrowserHome() {
        openUrl("https://www.google.com");
    }

    private String openUrl(String url) {
        if (url == null) return "alamat kosong";
        String u = url.trim();
        String lower = u.toLowerCase();
        boolean allowed = lower.startsWith("https://")
                || lower.startsWith("http://")
                || lower.startsWith("tel:")
                || lower.startsWith("sms:")
                || lower.startsWith("mailto:");
        if (!allowed) return "skema alamat tidak didukung";
        try {
            String action = lower.startsWith("tel:") ? Intent.ACTION_DIAL : Intent.ACTION_VIEW;
            startActivity(new Intent(action, Uri.parse(u)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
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
        if (webFloat != null) webFloat.setHidden(true);
        main.postDelayed(() -> takeScreenshot(Display.DEFAULT_DISPLAY, getMainExecutor(), new TakeScreenshotCallback() {
            @Override
            public void onSuccess(ScreenshotResult result) {
                if (!appInForeground) {
                    overlay.setHidden(false);
                    if (webFloat != null) webFloat.setHidden(false);
                }
                Bitmap hardware = Bitmap.wrapHardwareBuffer(result.getHardwareBuffer(), result.getColorSpace());
                boolean saved = hardware != null && savePicture(hardware.copy(Bitmap.Config.ARGB_8888, false));
                result.getHardwareBuffer().close();
                overlay.flash(saved ? "Screenshot tersimpan di Galeri" : "Screenshot gagal disimpan");
            }

            @Override
            public void onFailure(int errorCode) {
                if (!appInForeground) {
                    overlay.setHidden(false);
                    if (webFloat != null) webFloat.setHidden(false);
                }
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
    private static JSONObject post(String address, JSONObject body, String key) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(address).openConnection();
        if (key != null && !key.isEmpty()) connection.setRequestProperty("x-gemini-key", key);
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
