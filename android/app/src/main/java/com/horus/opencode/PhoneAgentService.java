package com.horus.opencode;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Path;
import android.graphics.Rect;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.media.AudioManager;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.AlarmClock;
import android.provider.CalendarContract;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.view.Display;
import android.view.KeyEvent;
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
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

/**
 * Agent Horus native berbasis AccessibilityService (tanpa izin SYSTEM_ALERT_WINDOW).
 * Menampilkan ikon melayang lewat TYPE_ACCESSIBILITY_OVERLAY, membaca isi layar,
 * mengambil screenshot (API 30+), dan menjalankan gestur/ketikan dengan aturan pengaman lokal.
 */
public class PhoneAgentService extends AccessibilityService {
    static final String DEFAULT_SERVER = "https://horus-1.ai.studio";
    static final String PREFS_NAME = "horus-agent";
    private static final int MAX_STEPS = 60;
    private static final int MAX_GAME_STEPS = 160;
    private static final int MAX_NODES = 65;
    private static final int MAX_SCREEN_CHARS = 1800;
    private static final int MAX_DEPTH = 24;
    private static final int MAX_VISITED = 320;
    private static final Pattern GAME_TASK_PATTERN = Pattern.compile(
            "(?i)\\b(game|main|mainkan|play|ml|mlbb|mobile\\s*legends|pubg|ff|free\\s*fire|roblox|genshin|clash|chess|catur|puzzle|candy|block|tetris|2048|sudoku|uno|ludo|brawl|minecraft|subway|racing|balap|menang|ulti|skill|push|level|stage|boss|score|skor|combo|match|kartu|arcade|rpg|moba)\\b");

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
    private volatile String activePackage = "";

    private static volatile boolean appInForeground;

    static void setAppInForeground(boolean foreground) {
        appInForeground = foreground;
        PhoneAgentService svc = instance;
        if (svc != null && svc.overlay != null) {
            // Keep the native Dynamic Island persistently visible on the main screen too once Accessibility is enabled
            svc.main.post(() -> svc.overlay.setHidden(false));
        }
    }

    @Override
    public void onServiceConnected() {
        instance = this;
        if (overlay != null) overlay.destroy();
        overlay = new AgentOverlay(this);
        overlay.showBubble();
        overlay.setHidden(false);
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        if (event == null) return;
        if (event.getEventType() == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED && event.getPackageName() != null) {
            String pkg = event.getPackageName().toString();
            if (!pkg.equals(getPackageName()) && !pkg.equals("com.android.systemui")) {
                activePackage = pkg;
            }
        }
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        if (overlay != null) {
            main.post(() -> overlay.onScreenChanged());
        }
    }

    @Override
    public void onInterrupt() {}

    @Override
    public boolean onUnbind(Intent intent) {
        stopTask();
        if (overlay != null) {
            overlay.destroy();
            overlay = null;
        }
        synchronized (nodes) {
            nodes.clear();
        }
        instance = null;
        return super.onUnbind(intent);
    }

    @Override
    public void onDestroy() {
        stopTask();
        if (overlay != null) {
            overlay.destroy();
            overlay = null;
        }
        instance = null;
        super.onDestroy();
    }

    private SharedPreferences prefs() {
        return getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    String clientId() {
        String id = prefs().getString("client_id", "");
        if (id.isEmpty()) {
            id = "apk-" + UUID.randomUUID().toString();
            prefs().edit().putString("client_id", id).apply();
        }
        return id;
    }

    int getBubbleX(int fallback) {
        return prefs().getInt("bubble_x", fallback);
    }

    int getBubbleY(int fallback) {
        return prefs().getInt("bubble_y", fallback);
    }

    void saveBubblePosition(int x, int y) {
        prefs().edit().putInt("bubble_x", x).putInt("bubble_y", y).apply();
    }

    boolean isControlEnabled() {
        return prefs().getBoolean("control", true);
    }

    void setControlEnabled(boolean on) {
        prefs().edit().putBoolean("control", on).apply();
    }

    boolean isThinkingEnabled() {
        return prefs().getBoolean("thinking", false);
    }

    void setThinkingEnabled(boolean on) {
        prefs().edit().putBoolean("thinking", on).apply();
    }

    String geminiKey() {
        return prefs().getString("gemini_key", "");
    }

    void setGeminiKey(String key) {
        prefs().edit().putString("gemini_key", key == null ? "" : key.trim()).apply();
    }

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
                c.setRequestProperty("x-horus-client", clientId());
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
        String m = model();
        if ("smart".equals(m) || "gemini-pro".equals(m)) return "Seimbang";
        return "Hemat & Cepat";
    }

    interface ModelsCallback {
        void done(JSONArray options);
    }

    void fetchModels(ModelsCallback callback) {
        new Thread(() -> {
            JSONArray list = null;
            try {
                HttpURLConnection c = (HttpURLConnection) new URL(server() + "/api/phone/models").openConnection();
                c.setConnectTimeout(8000);
                c.setReadTimeout(8000);
                c.setRequestProperty("x-horus-client", clientId());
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
        String custom = prefs().getString("server", "");
        if (custom != null && !custom.trim().isEmpty()) return custom.trim().replaceAll("/+$", "");
        String synced = prefs().getString("server_auto", "");
        if (synced != null && !synced.trim().isEmpty()) return synced.trim().replaceAll("/+$", "");
        return DEFAULT_SERVER;
    }

    void setServer(String url) {
        String clean = url == null ? "" : url.trim().replaceAll("/+$", "");
        prefs().edit().putString("server", clean).apply();
    }

    static void syncAutoServer(Context context, String url) {
        if (context == null || url == null) return;
        String clean = url.trim().replaceAll("/+$", "");
        if (!(clean.startsWith("https://") || clean.startsWith("http://"))) return;
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putString("server_auto", clean)
                .apply();
    }

    boolean isWorking() {
        return working;
    }

    private static final String[] DONE_LINES = {
            "Beres, sudah kukerjain.",
            "Sip, udah selesai ya.",
            "Oke, udah beres nih.",
            "Done, udah kuurus."
    };

    static String pick(String[] lines) {
        return lines[(int) (Math.random() * lines.length)];
    }

    boolean isWaitingReply() {
        return waitingReply;
    }

    void openChatOverlay() {
        if (overlay != null) main.post(() -> overlay.openChat());
    }

    void openVoiceOverlay() {
        if (overlay != null) main.post(() -> overlay.openVoice());
    }

    void openMainApp() {
        try {
            Intent launch = new Intent(this, MainActivity.class);
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
            startActivity(launch);
        } catch (Exception e) {
            if (overlay != null) overlay.flash("Tidak bisa membuka Horus");
        }
    }

    void runGlobalQuickAction(int action) {
        boolean ok = performGlobalAction(action);
        if (!ok && overlay != null) overlay.flash("Aksi gagal dijalankan");
    }

    /** 1-tap baca & ringkas layar saat ini tanpa harus mengetik. */
    void readScreenSummary() {
        if (working) {
            openChatOverlay();
            return;
        }
        String prompt = "Baca dan ringkas isi layar HP saat ini secara singkat, jelas, dan langsung ke inti dalam bahasa Indonesia. Jangan menyentuh atau menekan apa pun.";
        if (overlay != null) {
            overlay.addMessage(true, "Baca layar ini");
        }
        startTask(prompt, false);
    }

    /** Hanya untuk uji di emulator. */
    void debugVoice(String what) {
        if (overlay != null) overlay.debugVoice(what);
    }

    /** Dipanggil dari kolom chat atau mode suara: perintah baru, atau jawaban pertanyaan agent. */
    void submit(String text) {
        if (waitingReply) {
            replies.offer(text);
        } else if (!working) {
            startTask(text, true);
        }
    }

    void stopTask() {
        run++;
        working = false;
        waitingReply = false;
        otp = null;
        replies.offer("\u0000");
        if (overlay != null) {
            overlay.setWorking(false, "");
            overlay.endSteps();
        }
    }

    /** 1-tap langsung mainkan game yang sedang terbuka di layar seperti pro player. */
    void playCurrentGame() {
        if (working) {
            openChatOverlay();
            return;
        }
        String prompt = "Mainkan game yang sedang terbuka di layar sampai menang atau skor maksimal. Baca layar visual tiap langkah, eksekusi combo atau gerakan terbaik, dan lewati popup start/retry.";
        if (overlay != null) {
            overlay.addMessage(true, "Mainkan game ini");
        }
        startTask(prompt, true, true);
    }

    void startTask(String task) {
        startTask(task, true, false);
    }

    void startTask(String task, boolean allowControl) {
        startTask(task, allowControl, false);
    }

    void startTask(String task, boolean allowControl, boolean forceGameMode) {
        final int mine = ++run;
        working = true;
        if (allowControl) {
            // perintah dari pemilik = izin bergerak; tombol Gerak berfungsi sebagai rem darurat
            setControlEnabled(true);
        }
        final boolean taskControl = allowControl && isControlEnabled();
        final boolean initialGameMode = forceGameMode || (task != null && GAME_TASK_PATTERN.matcher(task).find());
        otp = null;
        otpApproved = false;
        replies.clear();
        if (overlay != null) {
            overlay.setWorking(true, initialGameMode ? "Membaca arena game…" : taskControl ? "Membaca layar…" : "Menganalisis layar…");
        }
        new Thread(() -> loop(task, mine, taskControl, initialGameMode), "horus-agent").start();
    }

    // ---------- loop utama ----------
    private void loop(String task, int mine, boolean allowControl, boolean initialGameMode) {
        List<String> history = new ArrayList<>(memory);
        String finalText = null;
        try {
            sleep(380); // tunggu panel chat tertutup supaya layar aplikasi asli terbaca
            int failures = 0;
            String prevScreen = null;
            int sameScreen = 0;
            String prevName = "";
            boolean gameMode = initialGameMode;
            int maxSteps = gameMode ? MAX_GAME_STEPS : MAX_STEPS;
            for (int step = 1; step <= maxSteps && mine == run; step++) {
                String screen = readScreen();
                if ("(layar tidak terbaca)".equals(screen) && !gameMode) {
                    sleep(280);
                    screen = readScreen();
                }
                lastScreen = screen;
                boolean controlNow = allowControl && isControlEnabled();
                int nodeCount;
                synchronized (nodes) {
                    nodeCount = nodes.size();
                }
                boolean canvasLike = "(layar tidak terbaca)".equals(screen)
                        || nodeCount <= 3
                        || screen.contains("SurfaceView")
                        || screen.contains("TextureView")
                        || screen.contains("GLSurfaceView")
                        || screen.contains("UnityPlayer");
                if (!gameMode && (initialGameMode || (controlNow && canvasLike && step >= 1 && !blockedNow(appRoot())))) {
                    if (initialGameMode || "(layar tidak terbaca)".equals(screen) || screen.contains("SurfaceView") || screen.contains("UnityPlayer")) {
                        gameMode = true;
                        maxSteps = MAX_GAME_STEPS;
                    }
                }

                String frameBase64 = null;
                long frameHash = 0L;
                if ((gameMode || canvasLike) && Build.VERSION.SDK_INT >= 30 && !blockedNow(appRoot())) {
                    FrameSnapshot snap = captureGameFrame();
                    if (snap != null) {
                        frameBase64 = snap.base64;
                        frameHash = snap.hash;
                    }
                }

                if ("(layar tidak terbaca)".equals(screen) && frameBase64 == null && !controlNow) {
                    finalText = "Layar belum bisa dibaca sekarang. Coba pastikan aplikasi sudah terbuka penuh lalu ulangi ya.";
                    break;
                }

                // Hemat & cegah macet: kalau di game, bandingkan hash visual frame (bukan node UI yang statis)
                String signature = gameMode && frameHash != 0L
                        ? (activePackage + "|f:" + frameHash)
                        : (activePackage + "|" + screen);
                if (signature.equals(prevScreen) && !prevName.equals("wait")) sameScreen++;
                else sameScreen = 0;
                prevScreen = signature;
                int staleLimit = gameMode ? 10 : 4;
                if (sameScreen >= staleLimit) {
                    finalText = gameMode
                            ? "Layar game tampak berhenti bergerak. Ketuk Main Game lagi kalau sudah siap lanjut."
                            : "Layar tidak berubah setelah beberapa langkah, jadi aku berhenti dulu. Coba perintah yang lebih jelas atau kirim \"lanjut\".";
                    break;
                }

                if (overlay != null && mine == run) {
                    String thinkingLabel = gameMode ? "Menganalisis arena…" : controlNow ? "Berpikir…" : "Meringkas layar…";
                    main.post(() -> {
                        if (mine == run && overlay != null) overlay.setWorking(true, thinkingLabel);
                    });
                }

                boolean thinkingNow = isThinkingEnabled();
                JSONObject body = new JSONObject();
                body.put("task", task);
                body.put("screen", screen);
                body.put("control", controlNow);
                body.put("thinking", thinkingNow);
                body.put("gameMode", gameMode);
                body.put("step", step);
                body.put("otpReady", otp != null);
                body.put("model", thinkingNow ? "smart" : model());
                if (frameBase64 != null) {
                    body.put("frame", frameBase64);
                    body.put("frameMime", "image/jpeg");
                }
                if (step == 1 && controlNow) body.put("apps", new JSONArray(installedApps(task, thinkingNow ? 60 : 35)));
                int maxHist = thinkingNow ? 10 : 5;
                body.put("history", new JSONArray(history.subList(Math.max(0, history.size() - maxHist), history.size())));

                JSONObject action;
                try {
                    action = post(server() + "/api/phone/step", body, "", clientId());
                    failures = 0;
                } catch (Exception e) {
                    String msg = e.getMessage() == null ? "" : e.getMessage();
                    // Jangan retry kalau limit kuota (429) atau error 400
                    if (msg.contains("429") || msg.contains("Limit pemakaian") || msg.contains("400")) {
                        throw e;
                    }
                    if (++failures >= 2) throw e;
                    step(mine, "Koneksi lambat, mencoba ulang…", msg);
                    finishStep(mine, false);
                    sleep(900);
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
                if (!emotion.isEmpty() && overlay != null) main.post(() -> overlay.voiceEmotion(emotion));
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
                if (!controlNow) {
                    finalText = !note.isEmpty() ? note : "Mode baca layar selesai. Aktifkan sakelar Gerak kalau mau aku mengontrol layar.";
                    break;
                }
                step(mine, note.isEmpty() ? autoLabel(name, action) : note, detailOf(action));
                String result = perform(action, mine);
                if (mine != run) return;
                finishStep(mine, result.startsWith("ok"));
                prevName = name;
                history.add("L" + step + ": " + detailOf(action) + " → " + result);
                long defaultWait = name.equals("open_app") || name.equals("open_url") ? 1900L
                        : name.equals("wait") ? 150L
                        : gameMode ? 200L : 850L;
                long waitMs = action.has("waitMs")
                        ? Math.max(60L, Math.min(3000L, action.optLong("waitMs", defaultWait)))
                        : defaultWait;
                sleep(waitMs);
                if (step == maxSteps) {
                    finalText = "Sudah " + maxSteps + " langkah, aku berhenti dulu. Kirim \"lanjut\" kalau mau main terus.";
                }
            }
        } catch (Exception e) {
            finalText = "Gagal: " + (e.getMessage() == null ? "tidak bisa terhubung" : e.getMessage()) + "\nServer: " + server();
        }
        if (mine != run || finalText == null) return;
        working = false;
        otp = null;
        memory.add("Tugas sebelumnya: " + task + " | Hasil: " + finalText);
        while (memory.size() > 6) memory.remove(0);
        String text = finalText;
        main.post(() -> {
            if (overlay == null) return;
            overlay.setWorking(false, "");
            overlay.endSteps();
            overlay.addMessage(false, text);
            if (overlay.voiceActive()) overlay.voiceSay(text);
            else overlay.openChat();
        });
    }

    private void step(int mine, String title, String detail) {
        main.post(() -> {
            if (mine != run || overlay == null) return;
            overlay.setWorking(true, title);
            overlay.addStep(title, detail);
        });
    }

    private void finishStep(int mine, boolean ok) {
        main.post(() -> {
            if (mine == run && overlay != null) overlay.finishStep(ok);
        });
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
            case "tap_xy": return "Mengetuk layar (" + action.optInt("x") + ", " + action.optInt("y") + ")";
            case "hold_xy": return "Menahan tombol game";
            case "swipe_xy": return "Menggeser kontrol game";
            case "combo": return "Eksekusi combo game";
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
            case "pinch_zoom": return "Zoom " + action.optString("mode", "in");
            case "double_tap_xy": return "Ketuk dua kali";
            case "long_press_xy": return "Tahan layar";
            case "drag_drop": return "Seret dan lepas";
            case "multi_swipe": return "Geser beruntun";
            case "clear_text": return "Menghapus teks";
            case "copy_text": return "Menyalin teks";
            case "paste_text": return "Menempel teks";
            case "get_clipboard": return "Membaca clipboard";
            case "set_clipboard": return "Mengisi clipboard";
            case "press_enter": return "Menekan Enter";
            case "volume_control": return "Mengatur volume";
            case "media_control": return "Mengontrol media";
            case "flashlight": return "Mengatur senter";
            case "open_settings": return "Membuka pengaturan";
            case "quick_settings": return "Membuka panel cepat";
            case "split_screen": return "Mode layar belah";
            case "lock_screen": return "Mengunci layar";
            case "take_screenshot": return "Mengambil screenshot";
            case "device_info": return "Membaca info perangkat";
            case "read_notifications": return "Membaca notifikasi";
            case "dismiss_notifications": return "Membersihkan notifikasi";
            case "set_alarm": return "Memasang alarm";
            case "set_timer": return "Memasang timer";
            case "send_sms_draft": return "Menyiapkan draf SMS";
            case "dial_number": return "Membuka papan telepon";
            case "share_text": return "Membagikan teks";
            case "open_maps": return "Membuka Maps";
            case "open_calendar_event": return "Menyiapkan jadwal kalender";
            case "open_email_draft": return "Menyiapkan draf email";
            case "find_and_tap": return "Mencari & mengetuk";
            case "battery_status": return "Cek status baterai";
            case "brightness_settings": return "Pengaturan kecerahan";
            case "close_app_switcher": return "Membuka daftar app";
            default: return "Bekerja…";
        }
    }

    private String detailOf(JSONObject action) {
        StringBuilder d = new StringBuilder(action.optString("action"));
        if (action.has("id")) d.append(" #").append(action.optInt("id"));
        if (action.has("x") && action.has("y")) d.append(" (").append(action.optInt("x")).append(",").append(action.optInt("y")).append(")");
        if (action.has("x1") && action.has("y1")) d.append(" (").append(action.optInt("x1")).append(",").append(action.optInt("y1")).append("->").append(action.optInt("x2")).append(",").append(action.optInt("y2")).append(")");
        if (action.has("steps")) {
            JSONArray arr = action.optJSONArray("steps");
            if (arr != null) d.append(" x").append(arr.length());
        }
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
        main.post(() -> {
            if (overlay == null) return;
            overlay.addMessage(false, question);
            if (overlay.voiceActive()) overlay.voiceSay(question);
            else overlay.openChat();
        });
        String answer = replies.poll(10, TimeUnit.MINUTES);
        waitingReply = false;
        if (answer == null || answer.equals("\u0000") || mine != run) {
            if (mine == run) stopTask();
            return null;
        }
        if (overlay != null) main.post(overlay::closePanel);
        sleep(500);
        return answer;
    }

    private boolean confirm(int mine, String what) throws InterruptedException {
        BlockingQueue<Boolean> answer = new ArrayBlockingQueue<>(1);
        main.post(() -> {
            if (overlay != null) overlay.askConfirm(what, answer::offer);
            else answer.offer(false);
        });
        for (int i = 0; i < 600 && mine == run; i++) {
            Boolean yes = answer.poll(500, TimeUnit.MILLISECONDS);
            if (yes != null) {
                sleep(350);
                return yes;
            }
        }
        if (overlay != null) main.post(overlay::dismissConfirm);
        return false;
    }

    // ---------- membaca layar ----------
    private AccessibilityNodeInfo appRoot() {
        List<AccessibilityWindowInfo> windows = getWindows();
        AccessibilityNodeInfo fallback = null;
        if (windows != null) {
            for (AccessibilityWindowInfo window : windows) {
                if (window.getType() != AccessibilityWindowInfo.TYPE_APPLICATION) continue;
                AccessibilityNodeInfo root = window.getRoot();
                if (root == null) continue;
                String pkg = root.getPackageName() == null ? "" : root.getPackageName().toString();
                if (pkg.equals(getPackageName())) {
                    fallback = root;
                    continue;
                }
                if (window.isActive() || window.isFocused()) return root;
                if (fallback == null) fallback = root;
            }
        }
        if (fallback != null) return fallback;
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
            activePackage = pkg;
            if (blockedNow(root)) {
                return "APP: " + appLabel(pkg) + "\n(App ini berisi data sensitif. Isinya tidak dibaca dan tidak boleh disentuh. Gunakan home/back/open_app. Kode OTP dari email diambil lewat get_otp.)";
            }
            StringBuilder out = new StringBuilder("APP: " + appLabel(pkg) + " (" + pkg + ")\n");
            int[] visited = {0};
            String[] lastLine = {""};
            collect(root, out, 0, visited, lastLine);
            return out.length() > MAX_SCREEN_CHARS ? out.substring(0, MAX_SCREEN_CHARS) : out.toString();
        }
    }

    private void collect(AccessibilityNodeInfo node, StringBuilder out, int depth, int[] visited, String[] lastLine) {
        if (node == null || depth > MAX_DEPTH || visited[0] >= MAX_VISITED || nodes.size() >= MAX_NODES || out.length() >= MAX_SCREEN_CHARS) return;
        visited[0]++;
        try {
            if (node.isVisibleToUser()) {
                String text = node.isPassword()
                        ? "(kata sandi disembunyikan)"
                        : node.getText() != null ? node.getText().toString() : "";
                String desc = node.getContentDescription() != null ? node.getContentDescription().toString() : "";
                String hint = "";
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && text.isEmpty() && node.isEditable()) {
                    CharSequence h = node.getHintText();
                    if (h != null) hint = h.toString();
                }
                String stateDesc = "";
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && node.getStateDescription() != null) {
                    stateDesc = node.getStateDescription().toString();
                }
                boolean interactive = node.isClickable() || node.isEditable() || node.isScrollable() || node.isCheckable() || node.isLongClickable();
                boolean hasLabel = !text.isEmpty() || !desc.isEmpty() || !hint.isEmpty();
                if (interactive || hasLabel) {
                    String clippedText = clip(text);
                    String clippedDesc = clip(desc);
                    String dedupeKey = !interactive ? (clippedText + "|" + clippedDesc) : "";
                    if (interactive || !dedupeKey.equals(lastLine[0])) {
                        if (!interactive) lastLine[0] = dedupeKey;
                        nodes.add(node);
                        String kind = String.valueOf(node.getClassName());
                        int dot = kind.lastIndexOf('.');
                        out.append('[').append(nodes.size()).append("] ").append(dot >= 0 ? kind.substring(dot + 1) : kind);
                        if (!clippedText.isEmpty()) out.append(" \"").append(clippedText).append('"');
                        if (!hint.isEmpty()) out.append(" hint=\"").append(clip(hint)).append('"');
                        if (!clippedDesc.isEmpty() && !clippedDesc.equals(clippedText)) out.append(" ket=\"").append(clippedDesc).append('"');
                        if (!stateDesc.isEmpty()) out.append(" st=\"").append(clip(stateDesc)).append('"');
                        if (interactive) {
                            String id = node.getViewIdResourceName();
                            if (id != null) {
                                int slash = id.indexOf('/');
                                out.append(" id=").append(slash >= 0 ? id.substring(slash + 1) : id);
                            }
                        }
                        if (node.isClickable()) out.append(" klik");
                        if (node.isLongClickable()) out.append(" tahan");
                        if (node.isEditable()) out.append(" isian");
                        if (node.isScrollable()) out.append(" gulir");
                        if (node.isChecked()) out.append(" tercentang");
                        if (node.isSelected()) out.append(" terpilih");
                        if (node.isFocused()) out.append(" fokus");
                        if (!node.isEnabled()) out.append(" nonaktif");
                        out.append('\n');
                    }
                }
            }
            int count = node.getChildCount();
            for (int i = 0; i < count && visited[0] < MAX_VISITED && nodes.size() < MAX_NODES && out.length() < MAX_SCREEN_CHARS; i++) {
                collect(node.getChild(i), out, depth + 1, visited, lastLine);
            }
        } catch (Exception ignored) {
            // node bisa berubah/stale saat layar bergeser cepat
        }
    }

    private static String clip(String text) {
        String one = text.replace('\n', ' ').trim();
        return one.length() > 48 ? one.substring(0, 48) + "…" : one;
    }

    private List<String> installedApps(String task, int maxApps) {
        List<String> matched = new ArrayList<>();
        List<String> others = new ArrayList<>();
        String lowTask = task == null ? "" : task.toLowerCase(Locale.ROOT);
        Intent launcher = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
        for (ResolveInfo info : getPackageManager().queryIntentActivities(launcher, 0)) {
            String label = info.loadLabel(getPackageManager()).toString();
            if (SafetyRules.isBlockedApp(info.activityInfo.packageName, label)) continue;
            if (!lowTask.isEmpty() && lowTask.contains(label.toLowerCase(Locale.ROOT))) {
                matched.add(label);
            } else {
                others.add(label);
            }
        }
        List<String> out = new ArrayList<>(matched);
        for (String name : others) {
            if (out.size() >= maxApps) break;
            out.add(name);
        }
        return out;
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
            case "wait": {
                long ms = Math.max(400L, Math.min(5000L, action.optLong("ms", 1800L)));
                sleep(ms);
                return "ok";
            }
            case "open_app":
                return openApp(action.optString("app"));
            case "open_url":
                return openUrl(action.optString("url"));
            case "get_otp":
                return getOtp(action, mine);
            case "quick_settings":
                return performGlobalAction(GLOBAL_ACTION_QUICK_SETTINGS) ? "ok" : "gagal";
            case "split_screen":
                return performGlobalAction(GLOBAL_ACTION_TOGGLE_SPLIT_SCREEN) ? "ok" : "tidak didukung";
            case "lock_screen":
                return Build.VERSION.SDK_INT >= 28 && performGlobalAction(GLOBAL_ACTION_LOCK_SCREEN) ? "ok" : "butuh Android 9+";
            case "take_screenshot":
                captureScreen();
                return "ok: screenshot diambil";
            case "volume_control":
                return performVolumeControl(action.optString("mode", "up"));
            case "media_control":
                return performMediaControl(action.optString("command", "play_pause"));
            case "flashlight":
                return performFlashlight(action.optBoolean("enabled", true));
            case "open_settings":
                return performOpenSettings(action.optString("section", "main"));
            case "brightness_settings":
                return performOpenSettings("display");
            case "battery_status":
                return getBatteryStatus();
            case "device_info":
                return getDeviceInfo();
            case "set_alarm":
                return performSetAlarm(action.optInt("hour", 7), action.optInt("minute", 0), action.optString("label", "Jarvis Alarm"));
            case "set_timer":
                return performSetTimer(action.optInt("seconds", 60), action.optString("label", "Jarvis Timer"));
            case "send_sms_draft":
                return performSmsDraft(action.optString("phone", ""), action.optString("text", ""));
            case "dial_number":
                return performDialNumber(action.optString("phone", ""));
            case "share_text":
                return performShareText(action.optString("text", ""));
            case "open_maps":
                return performOpenMaps(action.optString("query", ""));
            case "open_calendar_event":
                return performOpenCalendarEvent(action.optString("title", ""), action.optString("location", ""));
            case "open_email_draft":
                return performOpenEmailDraft(action.optString("to", ""), action.optString("subject", ""), action.optString("body", ""));
            case "get_clipboard":
                return getClipboardText();
            case "set_clipboard":
                return setClipboardText(action.optString("text", ""));
            case "read_notifications":
                performGlobalAction(GLOBAL_ACTION_NOTIFICATIONS);
                sleep(650L);
                return "ok: " + readScreen().replace('\n', ' ');
            case "dismiss_notifications":
                return Build.VERSION.SDK_INT >= 31 && performGlobalAction(GLOBAL_ACTION_DISMISS_NOTIFICATION_SHADE)
                        ? "ok"
                        : (performGlobalAction(GLOBAL_ACTION_BACK) ? "ok" : "gagal");
            case "close_app_switcher":
                return performGlobalAction(GLOBAL_ACTION_RECENTS) ? "ok: pilih app untuk ditutup" : "gagal";
            default:
                break;
        }
        if (blockedNow(appRoot())) return "ditolak: app sensitif";
        if (name.equals("scroll")) return scroll(action.optString("direction", "down"));
        if (name.equals("tap_xy")) return performTapXy(action, mine);
        if (name.equals("double_tap_xy")) return performDoubleTapXy(action, mine);
        if (name.equals("long_press_xy")) return performLongPressXy(action, mine);
        if (name.equals("hold_xy")) return performHoldXy(action, mine);
        if (name.equals("swipe_xy")) return performSwipeXy(action, mine);
        if (name.equals("drag_drop")) return performDragDrop(action, mine);
        if (name.equals("multi_swipe")) return performMultiSwipe(action, mine);
        if (name.equals("pinch_zoom")) return performPinchZoom(action, mine);
        if (name.equals("find_and_tap")) return performFindAndTap(action.optString("query", ""), mine);
        if (name.equals("combo")) return performCombo(action, mine);
        if (name.equals("clear_text")) return performClearText(action.optInt("id", 0));
        if (name.equals("copy_text")) return performCopyText(action.optInt("id", 0));
        if (name.equals("paste_text")) return performPasteText(action.optInt("id", 0));
        if (name.equals("press_enter")) return performPressEnter(action.optInt("id", 0));

        AccessibilityNodeInfo node;
        synchronized (nodes) {
            int id = action.optInt("id", 0);
            node = id >= 1 && id <= nodes.size() ? nodes.get(id - 1) : null;
        }
        if (node == null || !node.refresh()) return "nomor elemen tidak ada, baca layar lagi";
        Rect box = new Rect();
        node.getBoundsInScreen(box);
        String label = clip(String.valueOf(
                node.getText() != null ? node.getText()
                        : node.getContentDescription() != null ? node.getContentDescription() : "tombol ini"));

        if (name.equals("tap") || name.equals("long_press")) {
            AccessibilityNodeInfo target = node;
            int wanted = name.equals("tap") ? AccessibilityNodeInfo.ACTION_CLICK : AccessibilityNodeInfo.ACTION_LONG_CLICK;
            while (target != null && !(name.equals("tap") ? target.isClickable() : target.isLongClickable())) {
                target = target.getParent();
            }
            boolean risky = SafetyRules.isRisky(node) || (target != null && SafetyRules.isRisky(target));
            if (risky && !confirm(mine, "Horus mau menekan \"" + label + "\" di "
                    + appLabel(String.valueOf(node.getPackageName())) + ".\n\n" + typedText() + "Lanjutkan?")) {
                return "DITOLAK pemilik HP, jangan ulangi";
            }
            if (mine != run) return "dihentikan";
            if (overlay != null) overlay.showTouch(box.centerX(), box.centerY());
            sleep(280);
            if (target != null && target.performAction(wanted)) return "ok";
            return swipe(box.centerX(), box.centerY(), box.centerX(), box.centerY(), name.equals("tap") ? 65 : 700)
                    ? "ok" : "gagal";
        }
        if (name.equals("type_otp")) {
            String code = otp;
            if (code == null) return "belum ada kode, panggil get_otp dulu";
            if (node.isPassword()) return "ditolak: kolom kata sandi";
            if (overlay != null) overlay.showTouch(box.centerX(), box.centerY());
            node.performAction(AccessibilityNodeInfo.ACTION_FOCUS);
            Bundle otpArgs = new Bundle();
            otpArgs.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, code);
            boolean typed = node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, otpArgs);
            if (typed) otp = null;
            return typed ? "ok" : "gagal mengisi kode, tap kolomnya dulu";
        }
        if (name.equals("type")) {
            if (node.isPassword()) return "ditolak: kolom kata sandi harus diisi pemilik HP sendiri";
            String value = action.optString("text");
            if (overlay != null) overlay.showTouch(box.centerX(), box.centerY());
            node.performAction(AccessibilityNodeInfo.ACTION_CLICK);
            node.performAction(AccessibilityNodeInfo.ACTION_FOCUS);
            sleep(150);
            Bundle args = new Bundle();
            args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, value);
            boolean ok = node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args);
            if (!ok) {
                // Fallback untuk input Compose/WebView yang mengabaikan ACTION_SET_TEXT
                ok = pasteTextSafely(node, value);
            }
            if (!ok) return "gagal mengetik, coba tap kolomnya dulu";
            if (action.optBoolean("submit") && Build.VERSION.SDK_INT >= 30) {
                String pkg = String.valueOf(node.getPackageName());
                if (pkg.matches("(?i).*(whatsapp|telegram|messag|mms|sms|instagram|discord|line).*")
                        && !confirm(mine, "Horus mau mengirim:\n\n\"" + value + "\"\n\nLanjutkan?")) {
                    return "DITOLAK pemilik HP";
                }
                sleep(250);
                node.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.getId());
            }
            return "ok";
        }
        return "aksi tidak dikenal";
    }

    private boolean pasteTextSafely(AccessibilityNodeInfo node, String value) {
        if (node == null || node.isPassword() || value == null) return false;
        final boolean[] ok = {false};
        CountDownLatch latch = new CountDownLatch(1);
        main.post(() -> {
            try {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm == null) return;
                ClipData previous = cm.getPrimaryClip();
                cm.setPrimaryClip(ClipData.newPlainText("horus-input", value));
                boolean pasted = node.performAction(AccessibilityNodeInfo.ACTION_PASTE);
                ok[0] = pasted;
                if (previous != null) {
                    main.postDelayed(() -> {
                        try {
                            cm.setPrimaryClip(previous);
                        } catch (Exception ignored) {
                        }
                    }, 900);
                }
            } catch (Exception ignored) {
            } finally {
                latch.countDown();
            }
        });
        try {
            latch.await(2000, TimeUnit.MILLISECONDS);
        } catch (InterruptedException ignored) {
        }
        return ok[0];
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
                int w = getResources().getDisplayMetrics().widthPixels;
                int h = getResources().getDisplayMetrics().heightPixels;
                swipe(w / 2f, h * 0.3f, w / 2f, h * 0.7f, 400);
                sleep(3500);
            }
        }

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
        String want = wanted == null ? "" : wanted.toLowerCase(Locale.ROOT).trim();
        ResolveInfo exact = null;
        ResolveInfo starts = null;
        ResolveInfo contains = null;
        for (ResolveInfo info : pm.queryIntentActivities(launcher, 0)) {
            String label = info.loadLabel(pm).toString().toLowerCase(Locale.ROOT);
            String pkg = info.activityInfo.packageName.toLowerCase(Locale.ROOT);
            if (label.equals(want) || pkg.equals(want)) {
                exact = info;
                break;
            }
            if (starts == null && !want.isEmpty() && label.startsWith(want)) starts = info;
            if (contains == null && !want.isEmpty() && (label.contains(want) || pkg.contains(want))) contains = info;
        }
        ResolveInfo best = exact != null ? exact : (starts != null ? starts : contains);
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
        String lower = u.toLowerCase(Locale.ROOT);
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

    private AccessibilityNodeInfo findScrollable(AccessibilityNodeInfo node, int depth) {
        if (node == null || depth > 25) return null;
        if (node.isVisibleToUser() && node.isScrollable()) return node;
        for (int i = 0; i < node.getChildCount(); i++) {
            AccessibilityNodeInfo found = findScrollable(node.getChild(i), depth + 1);
            if (found != null) return found;
        }
        return null;
    }

    private String scroll(String direction) {
        int w = getResources().getDisplayMetrics().widthPixels;
        int h = getResources().getDisplayMetrics().heightPixels;
        boolean ok;
        if (direction.equals("up")) ok = swipe(w / 2f, h * 0.3f, w / 2f, h * 0.75f, 340);
        else if (direction.equals("left")) ok = swipe(w * 0.85f, h / 2f, w * 0.15f, h / 2f, 300);
        else if (direction.equals("right")) ok = swipe(w * 0.15f, h / 2f, w * 0.85f, h / 2f, 300);
        else ok = swipe(w / 2f, h * 0.75f, w / 2f, h * 0.3f, 340);
        if (!ok && (direction.equals("down") || direction.equals("up"))) {
            AccessibilityNodeInfo scroller = findScrollable(appRoot(), 0);
            if (scroller != null) {
                ok = scroller.performAction(direction.equals("up")
                        ? AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD
                        : AccessibilityNodeInfo.ACTION_SCROLL_FORWARD);
            }
        }
        return ok ? "ok" : "gagal";
    }

    private float normX(double x) {
        int w = Math.max(100, getResources().getDisplayMetrics().widthPixels);
        double clamped = Math.max(5.0, Math.min(995.0, x));
        return (float) (clamped * w / 1000.0);
    }

    private float normY(double y) {
        int h = Math.max(100, getResources().getDisplayMetrics().heightPixels);
        double clamped = Math.max(5.0, Math.min(995.0, y));
        return (float) (clamped * h / 1000.0);
    }

    private String performTapXy(JSONObject action, int mine) throws InterruptedException {
        float px = normX(action.optDouble("x", 500));
        float py = normY(action.optDouble("y", 500));
        int times = Math.max(1, Math.min(5, action.optInt("times", 1)));
        boolean ok = false;
        for (int i = 0; i < times && mine == run; i++) {
            ok = swipe(px, py, px, py, 55L);
            if (i + 1 < times) sleep(65L);
        }
        return ok ? "ok" : "gagal";
    }

    private String performHoldXy(JSONObject action, int mine) {
        if (mine != run) return "dihentikan";
        float px = normX(action.optDouble("x", 500));
        float py = normY(action.optDouble("y", 500));
        long ms = Math.max(120L, Math.min(2500L, action.optLong("ms", 500L)));
        return swipe(px, py, px, py, ms) ? "ok" : "gagal";
    }

    private String performSwipeXy(JSONObject action, int mine) {
        if (mine != run) return "dihentikan";
        float x1 = normX(action.optDouble("x1", 500));
        float y1 = normY(action.optDouble("y1", 500));
        float x2 = normX(action.optDouble("x2", 500));
        float y2 = normY(action.optDouble("y2", 500));
        long ms = Math.max(80L, Math.min(1800L, action.optLong("ms", 200L)));
        return swipe(x1, y1, x2, y2, ms) ? "ok" : "gagal";
    }

    private String performCombo(JSONObject action, int mine) throws InterruptedException {
        JSONArray steps = action.optJSONArray("steps");
        if (steps == null || steps.length() == 0) return "combo kosong";
        int limit = Math.min(5, steps.length());
        boolean parallel = action.optBoolean("parallel", false);
        if (parallel && Build.VERSION.SDK_INT >= 26) {
            GestureDescription.Builder builder = new GestureDescription.Builder();
            int added = 0;
            long maxDur = 0L;
            long staggerMs = 0L;
            for (int i = 0; i < limit; i++) {
                JSONObject st = steps.optJSONObject(i);
                if (st == null) continue;
                String sName = st.optString("action");
                Path path = new Path();
                long dur = 120L;
                if ("swipe_xy".equals(sName)) {
                    float x1 = normX(st.optDouble("x1", 500));
                    float y1 = normY(st.optDouble("y1", 500));
                    float x2 = normX(st.optDouble("x2", 500));
                    float y2 = normY(st.optDouble("y2", 500));
                    dur = Math.max(80L, Math.min(1800L, st.optLong("ms", 450L)));
                    path.moveTo(x1, y1);
                    path.lineTo(x2, y2);
                    if (overlay != null) overlay.showTouch((int) x1, (int) y1);
                } else if ("hold_xy".equals(sName)) {
                    float px = normX(st.optDouble("x", 500));
                    float py = normY(st.optDouble("y", 500));
                    dur = Math.max(120L, Math.min(2000L, st.optLong("ms", 500L)));
                    path.moveTo(px, py);
                    if (overlay != null) overlay.showTouch((int) px, (int) py);
                } else if ("tap_xy".equals(sName)) {
                    float px = normX(st.optDouble("x", 500));
                    float py = normY(st.optDouble("y", 500));
                    dur = 55L;
                    path.moveTo(px, py);
                    if (overlay != null) overlay.showTouch((int) px, (int) py);
                } else {
                    continue;
                }
                long startAt = "tap_xy".equals(sName) ? staggerMs : 0L;
                if ("tap_xy".equals(sName)) staggerMs += 110L;
                builder.addStroke(new GestureDescription.StrokeDescription(path, startAt, dur));
                maxDur = Math.max(maxDur, startAt + dur);
                added++;
            }
            if (added > 0) {
                CountDownLatch done = new CountDownLatch(1);
                final boolean[] ok = {false};
                boolean sent = dispatchGesture(builder.build(), new GestureResultCallback() {
                    @Override
                    public void onCompleted(GestureDescription d) {
                        ok[0] = true;
                        done.countDown();
                    }

                    @Override
                    public void onCancelled(GestureDescription d) {
                        done.countDown();
                    }
                }, main);
                if (!sent) return "gagal";
                done.await(maxDur + 1500L, TimeUnit.MILLISECONDS);
                return ok[0] ? "ok" : "gagal";
            }
        }

        int okCount = 0;
        for (int i = 0; i < limit && mine == run; i++) {
            JSONObject st = steps.optJSONObject(i);
            if (st == null) continue;
            String sName = st.optString("action");
            String res;
            if ("tap_xy".equals(sName)) res = performTapXy(st, mine);
            else if ("hold_xy".equals(sName)) res = performHoldXy(st, mine);
            else if ("swipe_xy".equals(sName)) res = performSwipeXy(st, mine);
            else if ("scroll".equals(sName)) res = scroll(st.optString("direction", "down"));
            else if ("wait".equals(sName)) {
                sleep(Math.max(50L, Math.min(2000L, st.optLong("ms", 180L))));
                res = "ok";
            } else {
                res = perform(st, mine);
            }
            if (res.startsWith("ok")) okCount++;
            if (i + 1 < limit) sleep(70L);
        }
        return okCount > 0 ? "ok (" + okCount + "/" + limit + ")" : "gagal";
    }

    private static final class FrameSnapshot {
        final String base64;
        final long hash;

        FrameSnapshot(String base64, long hash) {
            this.base64 = base64;
            this.hash = hash;
        }
    }

    private FrameSnapshot captureGameFrame() {
        if (Build.VERSION.SDK_INT < 30) return null;
        CountDownLatch latch = new CountDownLatch(1);
        final FrameSnapshot[] out = {null};
        main.post(() -> {
            try {
                takeScreenshot(Display.DEFAULT_DISPLAY, getMainExecutor(), new TakeScreenshotCallback() {
                    @Override
                    public void onSuccess(ScreenshotResult result) {
                        try {
                            Bitmap hardware = Bitmap.wrapHardwareBuffer(result.getHardwareBuffer(), result.getColorSpace());
                            Bitmap soft = hardware == null ? null : hardware.copy(Bitmap.Config.ARGB_8888, false);
                            if (soft != null) {
                                int w = soft.getWidth();
                                int h = soft.getHeight();
                                int maxDim = Math.max(w, h);
                                float scale = maxDim > 512 ? 512f / maxDim : 1f;
                                int tw = Math.max(64, Math.round(w * scale));
                                int th = Math.max(64, Math.round(h * scale));
                                Bitmap scaled = Bitmap.createScaledBitmap(soft, tw, th, true);
                                soft.recycle();

                                long hash = 1469598103934665603L;
                                for (int gy = 1; gy <= 5; gy++) {
                                    for (int gx = 1; gx <= 5; gx++) {
                                        int px = Math.min(tw - 1, (tw * gx) / 6);
                                        int py = Math.min(th - 1, (th * gy) / 6);
                                        hash ^= scaled.getPixel(px, py);
                                        hash *= 1099511628211L;
                                    }
                                }

                                ByteArrayOutputStream baos = new ByteArrayOutputStream();
                                scaled.compress(Bitmap.CompressFormat.JPEG, 62, baos);
                                scaled.recycle();
                                String b64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
                                out[0] = new FrameSnapshot(b64, hash);
                            }
                        } catch (Exception ignored) {
                        } finally {
                            try {
                                result.getHardwareBuffer().close();
                            } catch (Exception ignored) {
                            }
                            latch.countDown();
                        }
                    }

                    @Override
                    public void onFailure(int errorCode) {
                        latch.countDown();
                    }
                });
            } catch (Exception ignored) {
                latch.countDown();
            }
        });
        try {
            latch.await(1800L, TimeUnit.MILLISECONDS);
        } catch (InterruptedException ignored) {
        }
        return out[0];
    }

    private boolean swipe(float x1, float y1, float x2, float y2, long ms) {
        if (overlay != null) {
            if (Math.hypot(x2 - x1, y2 - y1) > 25f) {
                overlay.animateCursorSwipe((int) x1, (int) y1, (int) x2, (int) y2, ms, "Geser");
            } else {
                overlay.moveCursor((int) x1, (int) y1, ms >= 350L ? "Tahan" : "Ketuk");
            }
        }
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

    // ---------- 34+ Jarvis Extended No-Root Capabilities ----------

    private String performDoubleTapXy(JSONObject action, int mine) throws InterruptedException {
        if (mine != run) return "dihentikan";
        float px = normX(action.optDouble("x", 500));
        float py = normY(action.optDouble("y", 500));
        if (overlay != null) overlay.moveCursor((int) px, (int) py, "Ketuk 2x");
        boolean ok = swipe(px, py, px, py, 50L);
        sleep(95L);
        if (mine == run) ok = swipe(px, py, px, py, 50L) || ok;
        return ok ? "ok" : "gagal";
    }

    private String performLongPressXy(JSONObject action, int mine) {
        if (mine != run) return "dihentikan";
        float px = normX(action.optDouble("x", 500));
        float py = normY(action.optDouble("y", 500));
        long ms = Math.max(550L, Math.min(2500L, action.optLong("ms", 850L)));
        if (overlay != null) overlay.moveCursor((int) px, (int) py, "Tahan");
        return swipe(px, py, px, py, ms) ? "ok" : "gagal";
    }

    private String performDragDrop(JSONObject action, int mine) {
        if (mine != run) return "dihentikan";
        float x1 = normX(action.optDouble("x1", 500));
        float y1 = normY(action.optDouble("y1", 500));
        float x2 = normX(action.optDouble("x2", 500));
        float y2 = normY(action.optDouble("y2", 300));
        long ms = Math.max(400L, Math.min(2000L, action.optLong("ms", 750L)));
        if (overlay != null) overlay.animateCursorSwipe((int) x1, (int) y1, (int) x2, (int) y2, ms, "Seret");
        return swipe(x1, y1, x2, y2, ms) ? "ok" : "gagal";
    }

    private String performMultiSwipe(JSONObject action, int mine) throws InterruptedException {
        String dir = action.optString("direction", "down");
        int count = Math.max(1, Math.min(5, action.optInt("count", 2)));
        int okCount = 0;
        for (int i = 0; i < count && mine == run; i++) {
            if ("ok".equals(scroll(dir))) okCount++;
            if (i + 1 < count) sleep(260L);
        }
        return okCount > 0 ? "ok (" + okCount + "/" + count + ")" : "gagal";
    }

    private String performPinchZoom(JSONObject action, int mine) {
        if (mine != run) return "dihentikan";
        if (Build.VERSION.SDK_INT < 24) return "butuh Android 7+";
        boolean zoomIn = !"out".equalsIgnoreCase(action.optString("mode", "in"));
        float cx = normX(action.optDouble("x", 500));
        float cy = normY(action.optDouble("y", 500));
        float offset = Math.min(cx, cy) * 0.45f;
        if (offset < 80f) offset = 140f;
        Path p1 = new Path();
        Path p2 = new Path();
        if (zoomIn) {
            p1.moveTo(cx - 40f, cy);
            p1.lineTo(cx - offset, cy);
            p2.moveTo(cx + 40f, cy);
            p2.lineTo(cx + offset, cy);
        } else {
            p1.moveTo(cx - offset, cy);
            p1.lineTo(cx - 40f, cy);
            p2.moveTo(cx + offset, cy);
            p2.lineTo(cx + 40f, cy);
        }
        if (overlay != null) overlay.moveCursor((int) cx, (int) cy, zoomIn ? "Zoom +" : "Zoom -");
        CountDownLatch done = new CountDownLatch(1);
        final boolean[] ok = {false};
        boolean sent = dispatchGesture(
                new GestureDescription.Builder()
                        .addStroke(new GestureDescription.StrokeDescription(p1, 0, 320L))
                        .addStroke(new GestureDescription.StrokeDescription(p2, 0, 320L))
                        .build(),
                new GestureResultCallback() {
                    @Override public void onCompleted(GestureDescription d) { ok[0] = true; done.countDown(); }
                    @Override public void onCancelled(GestureDescription d) { done.countDown(); }
                }, main);
        if (!sent) return "gagal";
        try { done.await(1800L, TimeUnit.MILLISECONDS); } catch (InterruptedException ignored) {}
        return ok[0] ? "ok" : "gagal";
    }

    private String performFindAndTap(String query, int mine) throws InterruptedException {
        if (query == null || query.trim().isEmpty()) return "teks pencarian kosong";
        String q = query.trim().toLowerCase(Locale.ROOT);
        AccessibilityNodeInfo match = null;
        synchronized (nodes) {
            for (AccessibilityNodeInfo n : nodes) {
                if (!n.refresh()) continue;
                String t = n.getText() != null ? n.getText().toString().toLowerCase(Locale.ROOT) : "";
                String d = n.getContentDescription() != null ? n.getContentDescription().toString().toLowerCase(Locale.ROOT) : "";
                if (t.contains(q) || d.contains(q)) {
                    match = n;
                    break;
                }
            }
        }
        if (match == null) return "elemen \"" + query + "\" tidak ditemukan";
        if (SafetyRules.isRisky(match) && !confirm(mine, "Jarvis mau menekan \"" + query + "\".\n\nLanjutkan?")) {
            return "DITOLAK pemilik HP";
        }
        Rect box = new Rect();
        match.getBoundsInScreen(box);
        if (overlay != null) overlay.moveCursor(box.centerX(), box.centerY(), "Ketuk");
        sleep(220L);
        AccessibilityNodeInfo cur = match;
        while (cur != null && !cur.isClickable()) cur = cur.getParent();
        if (cur != null && cur.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return "ok";
        return swipe(box.centerX(), box.centerY(), box.centerX(), box.centerY(), 60L) ? "ok" : "gagal";
    }

    private AccessibilityNodeInfo nodeById(int id) {
        synchronized (nodes) {
            if (id >= 1 && id <= nodes.size()) {
                AccessibilityNodeInfo n = nodes.get(id - 1);
                if (n != null && n.refresh()) return n;
            }
        }
        return null;
    }

    private String performClearText(int id) {
        AccessibilityNodeInfo node = id > 0 ? nodeById(id) : null;
        if (node == null) return "kolom tidak ditemukan";
        if (node.isPassword()) return "ditolak: kolom sandi";
        Bundle args = new Bundle();
        args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, "");
        return node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args) ? "ok" : "gagal";
    }

    private String performCopyText(int id) {
        AccessibilityNodeInfo node = id > 0 ? nodeById(id) : null;
        if (node == null || node.isPassword()) return "tidak bisa menyalin";
        CharSequence t = node.getText() != null ? node.getText() : node.getContentDescription();
        if (t == null || t.length() == 0) return "teks kosong";
        return setClipboardText(t.toString());
    }

    private String performPasteText(int id) {
        AccessibilityNodeInfo node = id > 0 ? nodeById(id) : null;
        if (node == null) {
            AccessibilityNodeInfo root = appRoot();
            if (root != null) node = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
        }
        if (node == null || node.isPassword()) return "tidak ada kolom tujuan";
        return node.performAction(AccessibilityNodeInfo.ACTION_PASTE) ? "ok" : "gagal";
    }

    private String performPressEnter(int id) {
        if (Build.VERSION.SDK_INT < 30) return "butuh Android 11+";
        AccessibilityNodeInfo node = id > 0 ? nodeById(id) : null;
        if (node == null) {
            AccessibilityNodeInfo root = appRoot();
            if (root != null) node = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
        }
        if (node == null) return "kolom tidak ditemukan";
        return node.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.getId()) ? "ok" : "gagal";
    }

    private String getClipboardText() {
        final String[] out = {""};
        CountDownLatch latch = new CountDownLatch(1);
        main.post(() -> {
            try {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm != null && cm.hasPrimaryClip() && cm.getPrimaryClip().getItemCount() > 0) {
                    CharSequence c = cm.getPrimaryClip().getItemAt(0).coerceToText(this);
                    if (c != null) out[0] = clip(c.toString());
                }
            } catch (Exception ignored) {
            } finally {
                latch.countDown();
            }
        });
        try { latch.await(1500L, TimeUnit.MILLISECONDS); } catch (InterruptedException ignored) {}
        return out[0].isEmpty() ? "clipboard kosong" : "ok: " + out[0];
    }

    private String setClipboardText(String value) {
        if (value == null || value.isEmpty()) return "teks kosong";
        main.post(() -> {
            try {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm != null) cm.setPrimaryClip(ClipData.newPlainText("jarvis", value));
            } catch (Exception ignored) {}
        });
        return "ok";
    }

    private String performVolumeControl(String mode) {
        try {
            AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return "gagal";
            String m = mode.toLowerCase(Locale.ROOT);
            if ("mute".equals(m)) {
                am.setStreamVolume(AudioManager.STREAM_MUSIC, 0, AudioManager.FLAG_SHOW_UI);
            } else if ("max".equals(m)) {
                am.setStreamVolume(AudioManager.STREAM_MUSIC, am.getStreamMaxVolume(AudioManager.STREAM_MUSIC), AudioManager.FLAG_SHOW_UI);
            } else if ("down".equals(m)) {
                am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_LOWER, AudioManager.FLAG_SHOW_UI);
            } else {
                am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_RAISE, AudioManager.FLAG_SHOW_UI);
            }
            return "ok";
        } catch (Exception e) {
            return "gagal: " + e.getMessage();
        }
    }

    private String performMediaControl(String cmd) {
        try {
            AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return "gagal";
            int code = KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE;
            if ("next".equalsIgnoreCase(cmd)) code = KeyEvent.KEYCODE_MEDIA_NEXT;
            else if ("previous".equalsIgnoreCase(cmd) || "prev".equalsIgnoreCase(cmd)) code = KeyEvent.KEYCODE_MEDIA_PREVIOUS;
            else if ("stop".equalsIgnoreCase(cmd)) code = KeyEvent.KEYCODE_MEDIA_STOP;
            long now = SystemClock.uptimeMillis();
            am.dispatchMediaKeyEvent(new KeyEvent(now, now, KeyEvent.ACTION_DOWN, code, 0));
            am.dispatchMediaKeyEvent(new KeyEvent(now, now, KeyEvent.ACTION_UP, code, 0));
            return "ok";
        } catch (Exception e) {
            return "gagal";
        }
    }

    private String performFlashlight(boolean enabled) {
        if (Build.VERSION.SDK_INT < 23) return "butuh Android 6+";
        try {
            CameraManager cm = (CameraManager) getSystemService(Context.CAMERA_SERVICE);
            if (cm == null) return "gagal";
            for (String id : cm.getCameraIdList()) {
                Boolean hasFlash = cm.getCameraCharacteristics(id).get(CameraCharacteristics.FLASH_INFO_AVAILABLE);
                if (Boolean.TRUE.equals(hasFlash)) {
                    cm.setTorchMode(id, enabled);
                    return enabled ? "ok: senter nyala" : "ok: senter mati";
                }
            }
            return "senter tidak tersedia";
        } catch (Exception e) {
            return "gagal: " + e.getMessage();
        }
    }

    private String performOpenSettings(String section) {
        String action = Settings.ACTION_SETTINGS;
        switch (section.toLowerCase(Locale.ROOT)) {
            case "wifi": action = Settings.ACTION_WIFI_SETTINGS; break;
            case "bluetooth": action = Settings.ACTION_BLUETOOTH_SETTINGS; break;
            case "display": case "brightness": action = Settings.ACTION_DISPLAY_SETTINGS; break;
            case "sound": case "audio": action = Settings.ACTION_SOUND_SETTINGS; break;
            case "apps": action = Settings.ACTION_APPLICATION_SETTINGS; break;
            case "battery": action = Settings.ACTION_BATTERY_SAVER_SETTINGS; break;
            case "location": action = Settings.ACTION_LOCATION_SOURCE_SETTINGS; break;
        }
        try {
            startActivity(new Intent(action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            return "ok";
        } catch (Exception e) {
            return "gagal membuka pengaturan";
        }
    }

    private String getBatteryStatus() {
        Intent bat = registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        if (bat == null) return "tidak terbaca";
        int level = bat.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
        int scale = bat.getIntExtra(BatteryManager.EXTRA_SCALE, 100);
        int status = bat.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
        boolean charging = status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL;
        int pct = scale > 0 ? Math.round(level * 100f / scale) : level;
        return "ok: baterai " + pct + "%" + (charging ? " (mengisi)" : "");
    }

    private String getDeviceInfo() {
        return "ok: " + Build.MANUFACTURER + " " + Build.MODEL + ", Android " + Build.VERSION.RELEASE + " (API " + Build.VERSION.SDK_INT + "), " + getBatteryStatus().replace("ok: ", "");
    }

    private String performSetAlarm(int hour, int minute, String label) {
        try {
            Intent i = new Intent(AlarmClock.ACTION_SET_ALARM)
                    .putExtra(AlarmClock.EXTRA_HOUR, Math.max(0, Math.min(23, hour)))
                    .putExtra(AlarmClock.EXTRA_MINUTES, Math.max(0, Math.min(59, minute)))
                    .putExtra(AlarmClock.EXTRA_MESSAGE, label)
                    .putExtra(AlarmClock.EXTRA_SKIP_UI, true)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(i);
            return "ok: alarm " + String.format(Locale.ROOT, "%02d:%02d", hour, minute);
        } catch (Exception e) {
            return "gagal pasang alarm";
        }
    }

    private String performSetTimer(int seconds, String label) {
        try {
            Intent i = new Intent(AlarmClock.ACTION_SET_TIMER)
                    .putExtra(AlarmClock.EXTRA_LENGTH, Math.max(1, Math.min(86400, seconds)))
                    .putExtra(AlarmClock.EXTRA_MESSAGE, label)
                    .putExtra(AlarmClock.EXTRA_SKIP_UI, true)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(i);
            return "ok: timer " + seconds + " detik";
        } catch (Exception e) {
            return "gagal pasang timer";
        }
    }

    private String performSmsDraft(String phone, String text) {
        try {
            String clean = phone.replaceAll("[^0-9+]", "");
            Intent i = new Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + clean))
                    .putExtra("sms_body", text)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(i);
            return "ok: draf SMS siap";
        } catch (Exception e) {
            return "gagal membuka SMS";
        }
    }

    private String performDialNumber(String phone) {
        try {
            String clean = phone.replaceAll("[^0-9+*#]", "");
            Intent i = new Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + clean))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(i);
            return "ok: papan telepon terbuka";
        } catch (Exception e) {
            return "gagal membuka telepon";
        }
    }

    private String performShareText(String text) {
        if (text == null || text.trim().isEmpty()) return "teks kosong";
        try {
            Intent i = new Intent(Intent.ACTION_SEND)
                    .setType("text/plain")
                    .putExtra(Intent.EXTRA_TEXT, text);
            Intent chooser = Intent.createChooser(i, "Bagikan via Jarvis").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(chooser);
            return "ok";
        } catch (Exception e) {
            return "gagal membagikan";
        }
    }

    private String performOpenMaps(String query) {
        try {
            Uri uri = Uri.parse("geo:0,0?q=" + Uri.encode(query == null ? "" : query));
            startActivity(new Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            return "ok";
        } catch (Exception e) {
            return "gagal membuka Maps";
        }
    }

    private String performOpenCalendarEvent(String title, String location) {
        try {
            Intent i = new Intent(Intent.ACTION_INSERT, CalendarContract.Events.CONTENT_URI)
                    .putExtra(CalendarContract.Events.TITLE, title)
                    .putExtra(CalendarContract.Events.EVENT_LOCATION, location)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(i);
            return "ok: formulir jadwal terbuka";
        } catch (Exception e) {
            return "gagal membuka kalender";
        }
    }

    private String performOpenEmailDraft(String to, String subject, String body) {
        try {
            Intent i = new Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:" + Uri.encode(to == null ? "" : to)))
                    .putExtra(Intent.EXTRA_SUBJECT, subject)
                    .putExtra(Intent.EXTRA_TEXT, body)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(i);
            return "ok: draf email siap";
        } catch (Exception e) {
            return "gagal membuka email";
        }
    }

    // ---------- screenshot ----------
    void captureScreen() {
        if (Build.VERSION.SDK_INT < 30) {
            Toast.makeText(this, "Screenshot butuh Android 11 ke atas", Toast.LENGTH_LONG).show();
            return;
        }
        if (overlay != null) overlay.setHidden(true);
        main.postDelayed(() -> takeScreenshot(Display.DEFAULT_DISPLAY, getMainExecutor(), new TakeScreenshotCallback() {
            @Override
            public void onSuccess(ScreenshotResult result) {
                if (overlay != null) overlay.setHidden(false);
                boolean saved = false;
                try {
                    Bitmap hardware = Bitmap.wrapHardwareBuffer(result.getHardwareBuffer(), result.getColorSpace());
                    Bitmap soft = hardware == null ? null : hardware.copy(Bitmap.Config.ARGB_8888, false);
                    if (soft != null) {
                        saved = savePicture(soft);
                        soft.recycle();
                    }
                } catch (Exception ignored) {
                } finally {
                    try {
                        result.getHardwareBuffer().close();
                    } catch (Exception ignored) {
                    }
                }
                if (overlay != null) {
                    overlay.flash(saved ? "Screenshot tersimpan di Galeri" : "Screenshot gagal disimpan");
                }
            }

            @Override
            public void onFailure(int errorCode) {
                if (overlay != null) overlay.setHidden(false);
                if (overlay != null) overlay.flash("Screenshot gagal (kode " + errorCode + ")");
            }
        }), 300);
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

    static final class UiInspectionResult {
        final byte[] pngBytes;
        final int width;
        final int height;
        final String activePackage;
        final String uiTree;
        final String error;

        UiInspectionResult(byte[] pngBytes, int width, int height, String activePackage, String uiTree, String error) {
            this.pngBytes = pngBytes;
            this.width = width;
            this.height = height;
            this.activePackage = activePackage;
            this.uiTree = uiTree;
            this.error = error;
        }
    }

    private void collectUiBoundsTree(AccessibilityNodeInfo node, StringBuilder out, int depth, int[] count) {
        if (node == null || depth > 24 || count[0] >= 110 || out.length() >= 7500) return;
        try {
            if (node.isVisibleToUser()) {
                Rect r = new Rect();
                node.getBoundsInScreen(r);
                String text = node.isPassword() ? "(password)" : (node.getText() != null ? node.getText().toString().replace('\n', ' ').trim() : "");
                String desc = node.getContentDescription() != null ? node.getContentDescription().toString().replace('\n', ' ').trim() : "";
                String id = node.getViewIdResourceName();
                String shortId = id != null ? (id.indexOf('/') >= 0 ? id.substring(id.indexOf('/') + 1) : id) : "";
                String cls = String.valueOf(node.getClassName());
                int dot = cls.lastIndexOf('.');
                String shortCls = dot >= 0 ? cls.substring(dot + 1) : cls;
                boolean interesting = !text.isEmpty() || !desc.isEmpty() || !shortId.isEmpty() || node.isClickable() || node.isScrollable() || node.isEditable();
                if (interesting && r.width() > 0 && r.height() > 0) {
                    count[0]++;
                    out.append("  ".repeat(Math.min(depth, 6)))
                            .append(shortCls)
                            .append(" [").append(r.left).append(',').append(r.top).append(' ').append(r.width()).append('x').append(r.height()).append(']');
                    if (!shortId.isEmpty()) out.append(" id=").append(shortId);
                    if (!text.isEmpty()) out.append(" text=\"").append(text.length() > 64 ? text.substring(0, 64) + "…" : text).append('"');
                    if (!desc.isEmpty() && !desc.equals(text)) out.append(" desc=\"").append(desc.length() > 64 ? desc.substring(0, 64) + "…" : desc).append('"');
                    if (node.isClickable()) out.append(" [click]");
                    if (node.isScrollable()) out.append(" [scroll]");
                    out.append('\n');
                }
            }
            int childCount = node.getChildCount();
            for (int i = 0; i < childCount && count[0] < 110 && out.length() < 7500; i++) {
                collectUiBoundsTree(node.getChild(i), out, depth + 1, count);
            }
        } catch (Exception ignored) {
        }
    }

    UiInspectionResult inspectAppUiSync(String targetPackage) {
        try {
            if (targetPackage != null && !targetPackage.trim().isEmpty()) {
                String cleanPkg = targetPackage.trim();
                AccessibilityNodeInfo curRoot = appRoot();
                String curPkg = curRoot != null && curRoot.getPackageName() != null ? curRoot.getPackageName().toString() : "";
                if (!cleanPkg.equals(curPkg)) {
                    Intent launch = getPackageManager().getLaunchIntentForPackage(cleanPkg);
                    if (launch != null) {
                        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                        startActivity(launch);
                        sleep(1800L);
                    }
                }
            }
        } catch (Exception ignored) {
        }

        AccessibilityNodeInfo root = appRoot();
        String pkg = root != null && root.getPackageName() != null ? root.getPackageName().toString() : activePackage;
        if (root != null && blockedNow(root)) {
            return new UiInspectionResult(null, 0, 0, pkg, "", "Aplikasi sensitif dilindungi dan tidak dapat diambil screenshot otomatis.");
        }

        StringBuilder tree = new StringBuilder();
        if (root != null) {
            Rect screenBounds = new Rect();
            root.getBoundsInScreen(screenBounds);
            tree.append("ACTIVE_APP: ").append(appLabel(pkg)).append(" (").append(pkg).append(") ")
                .append(screenBounds.width()).append("x").append(screenBounds.height()).append('\n');
            collectUiBoundsTree(root, tree, 0, new int[]{0});
        }

        if (Build.VERSION.SDK_INT < 30) {
            return new UiInspectionResult(null, 0, 0, pkg, tree.toString(), "Screenshot butuh Android 11+");
        }

        CountDownLatch latch = new CountDownLatch(1);
        final byte[][] outBytes = {null};
        final int[] outDims = {0, 0};
        final String[] outErr = {null};
        // Native Dynamic Island stays visible in foreground too; always restore after screenshot.

        main.post(() -> {
            if (overlay != null) overlay.setHidden(true);
            main.postDelayed(() -> {
                try {
                    takeScreenshot(Display.DEFAULT_DISPLAY, getMainExecutor(), new TakeScreenshotCallback() {
                        @Override
                        public void onSuccess(ScreenshotResult result) {
                            try {
                                Bitmap hardware = Bitmap.wrapHardwareBuffer(result.getHardwareBuffer(), result.getColorSpace());
                                Bitmap soft = hardware == null ? null : hardware.copy(Bitmap.Config.ARGB_8888, false);
                                if (soft != null) {
                                    int w = soft.getWidth();
                                    int h = soft.getHeight();
                                    int maxDim = Math.max(w, h);
                                    float scale = maxDim > 1080 ? 1080f / maxDim : 1f;
                                    int tw = Math.max(120, Math.round(w * scale));
                                    int th = Math.max(120, Math.round(h * scale));
                                    Bitmap scaled = Bitmap.createScaledBitmap(soft, tw, th, true);
                                    soft.recycle();
                                    ByteArrayOutputStream baos = new ByteArrayOutputStream();
                                    scaled.compress(Bitmap.CompressFormat.PNG, 92, baos);
                                    scaled.recycle();
                                    outBytes[0] = baos.toByteArray();
                                    outDims[0] = tw;
                                    outDims[1] = th;
                                }
                            } catch (Exception e) {
                                outErr[0] = e.getMessage();
                            } finally {
                                try {
                                    result.getHardwareBuffer().close();
                                } catch (Exception ignored) {
                                }
                                if (overlay != null) overlay.setHidden(false);
                                latch.countDown();
                            }
                        }

                        @Override
                        public void onFailure(int errorCode) {
                            outErr[0] = "Screenshot gagal (kode " + errorCode + ")";
                            if (overlay != null) overlay.setHidden(false);
                            latch.countDown();
                        }
                    });
                } catch (Exception e) {
                    outErr[0] = e.getMessage();
                    if (overlay != null) overlay.setHidden(false);
                    latch.countDown();
                }
            }, 120L);
        });

        try {
            latch.await(4500L, TimeUnit.MILLISECONDS);
        } catch (InterruptedException ignored) {
        }

        return new UiInspectionResult(outBytes[0], outDims[0], outDims[1], pkg, tree.toString(), outErr[0]);
    }

    // ---------- jaringan ----------
    private static JSONObject post(String address, JSONObject body, String key, String clientId) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(address).openConnection();
        if (key != null && !key.isEmpty()) connection.setRequestProperty("x-gemini-key", key);
        if (clientId != null && !clientId.isEmpty()) connection.setRequestProperty("x-horus-client", clientId);
        connection.setConnectTimeout(10000);
        connection.setReadTimeout(35000);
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
        if (status == 429) {
            try {
                JSONObject err = new JSONObject(text);
                throw new Exception("429: " + err.optString("error", "Limit pemakaian tercapai"));
            } catch (Exception inner) {
                if (inner.getMessage() != null && inner.getMessage().startsWith("429:")) throw inner;
                throw new Exception("429: Limit pemakaian tercapai");
            }
        }
        if (status >= 400) throw new Exception("Server menjawab " + status + ": " + clip(text));
        return new JSONObject(text);
    }

    private static void sleep(long ms) throws InterruptedException {
        Thread.sleep(ms);
    }
}
