package com.horus.opencode;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.WindowManager;
import android.view.animation.OvershootInterpolator;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.core.content.ContextCompat;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.function.Consumer;

/**
 * Mode suara untuk ikon melayang: dengar (SpeechRecognizer) -> kerjakan lewat agent -> jawab dengan suara (TextToSpeech),
 * lalu mendengar lagi seperti ngobrol. Tampilannya wajah asisten yang hidup (VoiceFace).
 */
final class VoiceMode {
    private final PhoneAgentService service;
    private final WindowManager windows;
    private final float dp;
    private final Consumer<String> flash;
    private final Consumer<String> send;
    private final Runnable onClosed;
    private final Handler main = new Handler(Looper.getMainLooper());

    private static int savedX = Integer.MIN_VALUE;
    private static int savedY = Integer.MIN_VALUE;

    private FrameLayout box;            // karakter yang melayang dan bisa digeser
    private WindowManager.LayoutParams boxParams;
    private VoiceFace face;
    private TextView bubble;            // gelembung ucapan di atas/bawah karakter
    private WindowManager.LayoutParams bubbleParams;
    private boolean bubbleShown;
    private int size;
    private SpeechRecognizer recognizer;
    private TextToSpeech tts;
    private boolean ttsReady;
    private boolean langOk;
    private boolean noVoiceWarned;
    private String pendingSay;
    private String pendingEmotion = "";
    private final java.util.Map<String, String> chunkText = new java.util.HashMap<>();
    private int gen; // naik tiap mulai bicara/mendengar; callback lama diabaikan
    private int silent;
    private int state = VoiceFace.IDLE;

    VoiceMode(PhoneAgentService service, WindowManager windows, float dp, Consumer<String> flash, Consumer<String> send, Runnable onClosed) {
        this.service = service;
        this.windows = windows;
        this.dp = dp;
        this.flash = flash;
        this.send = send;
        this.onClosed = onClosed;
    }

    private int px(float v) {
        return Math.round(v * dp);
    }

    boolean isOpen() {
        return box != null;
    }

    void open() {
        if (box != null) return;
        if (ContextCompat.checkSelfPermission(service, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            flash.accept("Izinkan mikrofon dulu");
            VoicePermissionActivity.ask(service, granted -> main.post(() -> {
                if (granted) open();
                else flash.accept("Izin mikrofon ditolak. Aktifkan di Pengaturan > Aplikasi > Horus > Izin.");
            }));
            return;
        }
        build();
        initTts();
        listen();
    }

    private TextView label(String value, float size, int color) {
        TextView v = new TextView(service);
        v.setText(value);
        v.setTextSize(size);
        v.setTextColor(color);
        return v;
    }

    private void build() {
        size = px(190);
        box = new FrameLayout(service);
        face = new VoiceFace(service);
        box.addView(face, new FrameLayout.LayoutParams(size, size));

        TextView close = label("✕", 13, 0xFFFFFFFF);
        close.setGravity(Gravity.CENTER);
        GradientDrawable cbg = new GradientDrawable();
        cbg.setColor(0x66000000);
        cbg.setShape(GradientDrawable.OVAL);
        close.setBackground(cbg);
        close.setContentDescription("Tutup suara");
        close.setOnClickListener(v -> close());
        FrameLayout.LayoutParams cp = new FrameLayout.LayoutParams(px(26), px(26), Gravity.TOP | Gravity.END);
        cp.topMargin = px(14);
        cp.rightMargin = px(14);
        box.addView(close, cp);

        int sw = service.getResources().getDisplayMetrics().widthPixels;
        int sh = service.getResources().getDisplayMetrics().heightPixels;
        boxParams = new WindowManager.LayoutParams(size, size, WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS, PixelFormat.TRANSLUCENT);
        boxParams.gravity = Gravity.TOP | Gravity.START;
        boxParams.x = savedX != Integer.MIN_VALUE ? savedX : sw - size + px(10);
        boxParams.y = savedY != Integer.MIN_VALUE ? savedY : (int) (sh * 0.5f);

        final int slop = ViewConfiguration.get(service).getScaledTouchSlop();
        face.setOnTouchListener(new View.OnTouchListener() {
            private float downX, downY;
            private int startX, startY;
            private boolean moved;

            @Override
            public boolean onTouch(View v, MotionEvent e) {
                switch (e.getActionMasked()) {
                    case MotionEvent.ACTION_DOWN:
                        downX = e.getRawX();
                        downY = e.getRawY();
                        startX = boxParams.x;
                        startY = boxParams.y;
                        moved = false;
                        return true;
                    case MotionEvent.ACTION_MOVE: {
                        float dx = e.getRawX() - downX;
                        float dy = e.getRawY() - downY;
                        if (!moved && Math.hypot(dx, dy) > slop) {
                            moved = true;
                            if (face != null) face.setGrabbed(true);
                        }
                        if (moved && box != null) {
                            boxParams.x = (int) Math.max(-px(50), Math.min(sw - size + px(50), startX + dx));
                            boxParams.y = (int) Math.max(-px(20), Math.min(sh - size + px(30), startY + dy));
                            windows.updateViewLayout(box, boxParams);
                            positionBubble();
                        }
                        return true;
                    }
                    case MotionEvent.ACTION_UP:
                    case MotionEvent.ACTION_CANCEL:
                        if (moved) {
                            if (face != null) face.setGrabbed(false);
                            savedX = boxParams.x;
                            savedY = boxParams.y;
                        } else if (e.getActionMasked() == MotionEvent.ACTION_UP) {
                            if (face != null) face.poke();
                            onFaceTap();
                        }
                        return true;
                    default:
                        return true;
                }
            }
        });

        windows.addView(box, boxParams);
        box.setScaleX(0.2f);
        box.setScaleY(0.2f);
        box.setAlpha(0f);
        box.animate().scaleX(1f).scaleY(1f).alpha(1f).setDuration(420).setInterpolator(new OvershootInterpolator(1.8f)).start();
    }

    // ---------- keadaan ----------
    void setState(int s) {
        state = s;
        if (box == null) return;
        face.setState(s);
        // saat agent bekerja sentuhan menembus karakter supaya tidak menghalangi layar
        int flags = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS
                | (s == VoiceFace.THINKING ? WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE : 0);
        if (boxParams.flags != flags) {
            boxParams.flags = flags;
            windows.updateViewLayout(box, boxParams);
        }
    }

    /** Gelembung ucapan: di atas karakter kalau karakter di bawah layar, selain itu di bawahnya. */
    private void setCaption(String value) {
        if (box == null) return;
        if (value == null || value.trim().isEmpty()) {
            hideBubble();
            return;
        }
        if (bubble == null) {
            bubble = label("", 14, 0xFF2B1608);
            bubble.setMaxWidth(px(250));
            bubble.setPadding(px(14), px(9), px(14), px(9));
            GradientDrawable bg = new GradientDrawable();
            bg.setColor(0xFFFFFFFF);
            bg.setCornerRadius(px(18));
            bg.setStroke(px(1), 0x22000000);
            bubble.setBackground(bg);
            bubble.setElevation(px(8));
            bubbleParams = new WindowManager.LayoutParams(WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT,
                    WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
                    PixelFormat.TRANSLUCENT);
            bubbleParams.gravity = Gravity.TOP | Gravity.START;
        }
        bubble.setText(value);
        if (!bubbleShown) {
            windows.addView(bubble, bubbleParams);
            bubbleShown = true;
            bubble.setAlpha(0f);
            bubble.animate().alpha(1f).setDuration(160).start();
        }
        positionBubble();
    }

    private void positionBubble() {
        if (!bubbleShown || bubble == null || box == null) return;
        int sw = service.getResources().getDisplayMetrics().widthPixels;
        int sh = service.getResources().getDisplayMetrics().heightPixels;
        bubble.measure(View.MeasureSpec.makeMeasureSpec(px(250) + px(28), View.MeasureSpec.AT_MOST), View.MeasureSpec.UNSPECIFIED);
        int bw = bubble.getMeasuredWidth();
        int bh = bubble.getMeasuredHeight();
        bubbleParams.x = Math.max(px(8), Math.min(sw - bw - px(8), boxParams.x + size / 2 - bw / 2));
        boolean above = boxParams.y > sh * 0.45f;
        bubbleParams.y = above ? boxParams.y + (int) (size * 0.1f) - bh - px(2) : boxParams.y + (int) (size * 0.93f);
        try {
            windows.updateViewLayout(bubble, bubbleParams);
        } catch (Exception ignored) {
            // belum terpasang
        }
    }

    private void hideBubble() {
        if (bubbleShown && bubble != null) {
            try {
                windows.removeView(bubble);
            } catch (Exception ignored) {
                // sudah terlepas
            }
        }
        bubbleShown = false;
    }

    /** Label langkah agent ("Membuka WhatsApp") ditampilkan selama menunggu. */
    void step(String label) {
        if (box != null && state == VoiceFace.THINKING && label != null && !label.isEmpty()) setCaption(label);
    }

    /** Agent selesai tanpa jawaban lisan (misalnya dihentikan). */
    void workDone() {
        if (box != null && state == VoiceFace.THINKING) {
            face.express(VoiceFace.NEUTRAL, 0);
            setState(VoiceFace.IDLE);
            setCaption("Ketuk aku kalau mau bicara lagi");
        }
    }

    private void onFaceTap() {
        switch (state) {
            case VoiceFace.SPEAKING:
                gen++;
                if (tts != null) tts.stop();
                silent = 0;
                listen();
                break;
            case VoiceFace.LISTENING:
                gen++;
                stopListening();
                setState(VoiceFace.IDLE);
                setCaption("Ketuk aku kalau mau bicara");
                break;
            case VoiceFace.IDLE:
                silent = 0;
                listen();
                break;
            default:
                break;
        }
    }

    // ---------- mendengar ----------
    private void stopListening() {
        if (recognizer != null) {
            try {
                recognizer.cancel();
                recognizer.destroy();
            } catch (Exception ignored) {
                // sudah mati
            }
            recognizer = null;
        }
    }

    private void listen() {
        if (box == null) return;
        stopListening();
        if (!SpeechRecognizer.isRecognitionAvailable(service)) {
            setState(VoiceFace.IDLE);
            setCaption("Pengenal suara tidak tersedia di HP ini. Pastikan aplikasi Google terpasang dan aktif.");
            return;
        }
        final int my = ++gen;
        setState(VoiceFace.LISTENING);
        setCaption(PhoneAgentService.pick(new String[] {"Aku dengerin…", "Iya, kenapa?", "Ngomong aja, aku dengerin."}));
        recognizer = SpeechRecognizer.createSpeechRecognizer(service);
        recognizer.setRecognitionListener(new RecognitionListener() {
            @Override public void onReadyForSpeech(Bundle params) { }
            @Override public void onBeginningOfSpeech() { }
            @Override public void onBufferReceived(byte[] buffer) { }
            @Override public void onEndOfSpeech() { }
            @Override public void onEvent(int type, Bundle params) { }

            @Override
            public void onRmsChanged(float rms) {
                if (my == gen && face != null) face.setLevel((rms + 2f) / 12f);
            }

            @Override
            public void onPartialResults(Bundle partial) {
                if (my != gen) return;
                ArrayList<String> list = partial.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                if (list != null && !list.isEmpty() && !list.get(0).isEmpty()) setCaption("“" + list.get(0) + "”");
            }

            @Override
            public void onResults(Bundle results) {
                if (my != gen) return;
                ArrayList<String> list = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                String text = list == null || list.isEmpty() ? "" : list.get(0).trim();
                if (text.isEmpty()) noSpeech(my);
                else heard(text);
            }

            @Override
            public void onError(int error) {
                if (my != gen) return;
                if (error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) {
                    noSpeech(my);
                } else if (error == SpeechRecognizer.ERROR_RECOGNIZER_BUSY && silent < 2) {
                    silent++;
                    main.postDelayed(() -> {
                        if (my == gen && box != null) listen();
                    }, 600);
                } else if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) {
                    setState(VoiceFace.IDLE);
                    setCaption("Izin mikrofon belum diberikan. Aktifkan di Pengaturan > Aplikasi > Horus > Izin.");
                } else if (error != SpeechRecognizer.ERROR_CLIENT) {
                    setState(VoiceFace.IDLE);
                    setCaption("Pengenal suara gagal (kode " + error + "). Ketuk aku untuk coba lagi.");
                }
            }
        });
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "id-ID");
        intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1500L);
        intent.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, service.getPackageName());
        try {
            recognizer.startListening(intent);
        } catch (Exception e) {
            setState(VoiceFace.IDLE);
            setCaption("Tidak bisa mulai mendengar: " + e.getMessage());
        }
    }

    private void noSpeech(int my) {
        if (++silent < 2) {
            listen();
        } else {
            silent = 0;
            setState(VoiceFace.IDLE);
            setCaption("Ketuk aku kalau mau bicara lagi");
        }
    }

    private void heard(String text) {
        silent = 0;
        setCaption("“" + text + "”");
        String low = text.toLowerCase(Locale.ROOT);
        if (low.matches(".*\\b(berhenti|stop|batalkan|batal)\\b.*")) {
            if (service.isWorking()) service.stopTask();
            say(PhoneAgentService.pick(new String[] {"Oke, aku berhenti.", "Siap, kuhentikan.", "Oke, stop dulu ya."}));
            return;
        }
        if (service.isWorking() && !service.isWaitingReply()) {
            say(PhoneAgentService.pick(new String[] {"Sebentar ya, aku masih ngerjain yang tadi.", "Tunggu dulu ya, belum kelar nih.", "Bentar, yang tadi masih jalan."}));
            return;
        }
        setState(VoiceFace.THINKING);
        face.express(VoiceFace.FOCUSED, 0);
        main.postDelayed(() -> {
            if (box != null && state == VoiceFace.THINKING) setCaption(PhoneAgentService.pick(new String[] {"Hmm, bentar ya…", "Oke, kucek dulu…", "Sebentar, kupikirin…"}));
        }, 700);
        send.accept(text);
    }

    // ---------- bicara ----------
    private void initTts() {
        if (tts != null) return;
        tts = new TextToSpeech(service, status -> main.post(() -> {
            if (tts == null) return;
            if (status != TextToSpeech.SUCCESS) {
                ttsReady = false;
                flash.accept("Suara bawaan HP tidak bisa dipakai");
                return;
            }
            int r = tts.setLanguage(new Locale("id", "ID"));
            langOk = r != TextToSpeech.LANG_MISSING_DATA && r != TextToSpeech.LANG_NOT_SUPPORTED;
            tts.setSpeechRate(1.04f);
            tts.setPitch(1.06f);
            pickVoice();
            tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override
                public void onStart(String id) {
                    main.post(() -> {
                        if (box != null && isCurrent(id)) setState(VoiceFace.SPEAKING);
                    });
                }

                @Override
                public void onRangeStart(String id, int start, int end, int frame) {
                    String text = chunkText.get(id);
                    if (text == null || start < 0 || end > text.length() || start >= end) return;
                    String word = text.substring(start, end);
                    main.post(() -> {
                        if (face != null && isCurrent(id)) face.speakWord(word, 1.04f);
                    });
                }

                @Override
                public void onDone(String id) {
                    finished(id);
                }

                @Override
                public void onError(String id) {
                    finished(id);
                }
            });
            ttsReady = true;
            if (pendingSay != null) {
                String p = pendingSay;
                pendingSay = null;
                say(p);
            }
        }));
    }

    /** Pilih suara Indonesia yang terbaik dan tidak butuh internet, kalau ada. */
    private void pickVoice() {
        try {
            Voice best = null;
            for (Voice v : tts.getVoices()) {
                String lang = v.getLocale().getLanguage();
                if (!(lang.equals("in") || lang.equals("id"))) continue;
                if (v.isNetworkConnectionRequired()) continue;
                if (best == null || v.getQuality() > best.getQuality()) best = v;
            }
            if (best != null) tts.setVoice(best);
        } catch (Exception ignored) {
            // pakai suara bawaan
        }
    }

    private boolean isCurrent(String id) {
        return id != null && id.startsWith("v" + gen + "_");
    }

    private void finished(String id) {
        if (id == null || !id.endsWith("_L")) return;
        main.post(() -> {
            if (box != null && isCurrent(id)) {
                silent = 0;
                listen();
            }
        });
    }

    private static String forSpeech(String raw) {
        String s = raw == null ? "" : raw;
        s = s.replaceAll("(?s)```.*?```", " ");
        s = s.replaceAll("https?://\\S+", " tautan ");
        s = s.replaceAll("[*_#>`~|]+", " ");
        s = s.replaceAll("[^\\p{L}\\p{N}\\p{P}\\s]", " ");
        return s.replaceAll("\\s+", " ").trim();
    }

    /** Ekspresi dari agent ("happy", "sad", ...) untuk jawaban berikutnya atau langsung. */
    void emotion(String name) {
        if (name == null || name.isEmpty()) return;
        pendingEmotion = name;
        if (face != null) face.express(VoiceFace.emotionOf(name), 2800);
    }

    /** Tebak ekspresi dari isi kalimat kalau agent tidak menyebutnya. */
    private static int inferEmotion(String text) {
        String s = text == null ? "" : text.toLowerCase(Locale.ROOT);
        if (s.matches("(?s).*(maaf|gagal|tidak bisa|belum bisa|error|sayang sekali).*")) return VoiceFace.SAD;
        if (s.matches("(?s).*(wah|hebat|keren|luar biasa|mantap|asyik).*")) return VoiceFace.EXCITED;
        if (s.matches("(?s).*(sudah|selesai|berhasil|beres|oke|siap).*")) return VoiceFace.HAPPY;
        if (s.trim().endsWith("?")) return VoiceFace.CURIOUS;
        if (s.contains("!")) return VoiceFace.EXCITED;
        return VoiceFace.NEUTRAL;
    }

    /** Dipanggil agent: ucapkan jawaban/pertanyaan, lalu otomatis mendengar lagi. */
    void say(String text) {
        if (box == null) return;
        final int my = ++gen;
        stopListening();
        setState(VoiceFace.SPEAKING);
        int emo = pendingEmotion.isEmpty() ? inferEmotion(text) : VoiceFace.emotionOf(pendingEmotion);
        pendingEmotion = "";
        face.express(emo, 3500);
        chunkText.clear();
        String shown = text == null ? "" : text.trim();
        setCaption(shown.length() > 220 ? shown.substring(0, 220) + "…" : shown);
        String clean = forSpeech(text);
        if (clean.isEmpty()) {
            main.postDelayed(() -> {
                if (my == gen && box != null) listen();
            }, 800);
            return;
        }
        if (!ttsReady) {
            pendingSay = text;
            return;
        }
        if (!langOk) {
            if (!noVoiceWarned) {
                noVoiceWarned = true;
                flash.accept("Suara Indonesia belum terpasang. Cek Pengaturan > Teks-ke-ucapan.");
            }
            main.postDelayed(() -> {
                if (my == gen && box != null) listen();
            }, 2500);
            return;
        }
        if (clean.length() > 900) {
            int cut = clean.lastIndexOf('.', 900);
            clean = clean.substring(0, cut > 300 ? cut + 1 : 900);
        }
        List<String> chunks = new ArrayList<>();
        StringBuilder cur = new StringBuilder();
        for (String sentence : clean.split("(?<=[.!?])\\s+")) {
            if (cur.length() > 0 && cur.length() + sentence.length() > 350) {
                chunks.add(cur.toString());
                cur.setLength(0);
            }
            if (cur.length() > 0) cur.append(' ');
            cur.append(sentence);
        }
        if (cur.length() > 0) chunks.add(cur.toString());
        for (int i = 0; i < chunks.size(); i++) {
            String id = "v" + my + "_" + i + (i == chunks.size() - 1 ? "_L" : "");
            chunkText.put(id, chunks.get(i));
            tts.speak(chunks.get(i), i == 0 ? TextToSpeech.QUEUE_FLUSH : TextToSpeech.QUEUE_ADD, new Bundle(), id);
        }
    }

    void close() {
        if (box == null) return;
        gen++;
        stopListening();
        if (tts != null) {
            try {
                tts.stop();
                tts.shutdown();
            } catch (Exception ignored) {
                // sudah mati
            }
            tts = null;
        }
        ttsReady = false;
        pendingSay = null;
        hideBubble();
        final View c = box;
        box = null;
        face = null;
        c.animate().alpha(0f).scaleX(0.2f).scaleY(0.2f).setDuration(220).withEndAction(() -> {
            try {
                windows.removeView(c);
            } catch (Exception ignored) {
                // sudah terlepas
            }
        }).start();
        onClosed.run();
    }

    /** Hanya untuk uji di emulator. */
    void debug(String what) {
        if (box == null) return;
        switch (what) {
            case "happy": case "excited": case "surprised": case "sad": case "curious": case "focused": case "wink": case "love":
                face.express(VoiceFace.emotionOf(what), 0); break;
            case "talk":
                setState(VoiceFace.SPEAKING);
                setCaption("Selamat pagi, ada yang bisa kubantu?");
                String[] words = {"selamat", "pagi", "ada", "yang", "bisa", "kubantu"};
                for (int i = 0; i < words.length; i++) {
                    final String w = words[i];
                    main.postDelayed(() -> {
                        if (face != null) face.speakWord(w, 1f);
                    }, 380L * i);
                }
                break;
            case "listening": setState(VoiceFace.LISTENING); setCaption("“buka whatsapp lalu kirim pesan ke zando”"); break;
            case "thinking": setState(VoiceFace.THINKING); setCaption("Membuka WhatsApp"); break;
            case "speaking": setState(VoiceFace.SPEAKING); setCaption("Sudah kukirim, besok sekolah ya."); break;
            default: setState(VoiceFace.IDLE); setCaption("Ketuk aku kalau mau bicara lagi"); break;
        }
    }

    void debugLevel(float v) {
        if (face != null) face.setLevel(v);
    }
}
