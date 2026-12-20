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
import android.view.View;
import android.view.WindowManager;
import android.view.animation.OvershootInterpolator;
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

    private LinearLayout card;
    private WindowManager.LayoutParams cardParams;
    private VoiceFace face;
    private TextView caption;
    private TextView hint;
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
        return card != null;
    }

    void open() {
        if (card != null) return;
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
        card = new LinearLayout(service);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setGravity(Gravity.CENTER_HORIZONTAL);
        card.setPadding(px(18), px(10), px(18), px(14));
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(0xFFFFFFFF);
        bg.setCornerRadius(px(30));
        bg.setStroke(px(1), 0x1A000000);
        card.setBackground(bg);
        card.setElevation(px(16));

        LinearLayout head = new LinearLayout(service);
        head.setGravity(Gravity.CENTER_VERTICAL);
        TextView title = label("Horus · Suara", 13, 0xFF6B7280);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        head.addView(title, new LinearLayout.LayoutParams(0, -2, 1));
        TextView close = label("✕", 18, 0xFF6B7280);
        close.setPadding(px(14), px(6), px(4), px(6));
        close.setContentDescription("Tutup suara");
        close.setOnClickListener(v -> close());
        head.addView(close);
        card.addView(head, new LinearLayout.LayoutParams(-1, -2));

        face = new VoiceFace(service);
        face.setOnClickListener(v -> onFaceTap());
        face.setContentDescription("Wajah asisten. Ketuk untuk bicara");
        card.addView(face, new LinearLayout.LayoutParams(px(250), px(130)));

        caption = label("", 15, 0xFF111827);
        caption.setGravity(Gravity.CENTER);
        caption.setMinLines(2);
        caption.setMaxLines(4);
        caption.setEllipsize(android.text.TextUtils.TruncateAt.END);
        card.addView(caption, new LinearLayout.LayoutParams(-1, -2));

        hint = label("Ketuk wajahku untuk bicara atau menyela", 11, 0xFF9CA3AF);
        hint.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams hp = new LinearLayout.LayoutParams(-1, -2);
        hp.topMargin = px(6);
        card.addView(hint, hp);

        int sw = service.getResources().getDisplayMetrics().widthPixels;
        cardParams = new WindowManager.LayoutParams(
                Math.min(sw - px(24), px(420)), WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE, PixelFormat.TRANSLUCENT);
        cardParams.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
        cardParams.y = px(20);
        try {
            windows.addView(card, cardParams);
        } catch (Exception ignored) {
            return;
        }
        card.setTranslationY(px(90));
        card.setAlpha(0f);
        card.animate().translationY(0).alpha(1f).setDuration(320).setInterpolator(new OvershootInterpolator(1.1f)).start();
    }

    // ---------- keadaan ----------
    void setState(int s) {
        state = s;
        if (card == null) return;
        face.setState(s);
        boolean thinking = s == VoiceFace.THINKING;
        // saat agent bekerja: kartu mengecil dan sentuhan menembus supaya tidak menghalangi layar
        hint.setVisibility(thinking ? View.GONE : View.VISIBLE);
        LinearLayout.LayoutParams fp = (LinearLayout.LayoutParams) face.getLayoutParams();
        int want = px(thinking ? 84 : 130);
        if (fp.height != want) {
            fp.height = want;
            face.setLayoutParams(fp);
        }
        int flags = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | (thinking ? WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE : 0);
        if (cardParams != null && cardParams.flags != flags) {
            cardParams.flags = flags;
            try {
                if (card.isAttachedToWindow()) windows.updateViewLayout(card, cardParams);
            } catch (Exception ignored) {
            }
        }
    }

    private void setCaption(String value) {
        if (caption != null) caption.setText(value);
    }

    /** Label langkah agent ("Membuka WhatsApp") ditampilkan selama menunggu. */
    void step(String label) {
        if (card != null && state == VoiceFace.THINKING && label != null && !label.isEmpty()) setCaption(label);
    }

    /** Agent selesai tanpa jawaban lisan (misalnya dihentikan). */
    void workDone() {
        if (card != null && state == VoiceFace.THINKING) {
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
        if (card == null) return;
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
                        if (my == gen && card != null) listen();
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
            if (card != null && state == VoiceFace.THINKING) setCaption(PhoneAgentService.pick(new String[] {"Hmm, bentar ya…", "Oke, kucek dulu…", "Sebentar, kupikirin…"}));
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
                        if (card != null && isCurrent(id)) setState(VoiceFace.SPEAKING);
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
            if (card != null && isCurrent(id)) {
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
        if (s.matches("(?s).*(buy|sell|stop loss|take profit|uptrend|downtrend|support|resistance|btc|xau|forex|saham).*")) return VoiceFace.TRADING;
        if (s.matches("(?s).*(maaf|gagal|tidak bisa|belum bisa|error|sayang sekali).*")) return VoiceFace.SAD;
        if (s.matches("(?s).*(wah|hebat|keren|luar biasa|mantap|asyik).*")) return VoiceFace.EXCITED;
        if (s.matches("(?s).*(sudah|selesai|berhasil|beres|oke|siap).*")) return VoiceFace.HAPPY;
        if (s.trim().endsWith("?")) return VoiceFace.CURIOUS;
        if (s.contains("!")) return VoiceFace.EXCITED;
        return VoiceFace.NEUTRAL;
    }

    /** Dipanggil agent: ucapkan jawaban/pertanyaan, lalu otomatis mendengar lagi. */
    void say(String text) {
        if (card == null) return;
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
                if (my == gen && card != null) listen();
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
                if (my == gen && card != null) listen();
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
            try {
                tts.speak(chunks.get(i), i == 0 ? TextToSpeech.QUEUE_FLUSH : TextToSpeech.QUEUE_ADD, new Bundle(), id);
            } catch (Exception ignored) {
                finished(id);
            }
        }
    }

    void close() {
        if (card == null) return;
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
        final View c = card;
        card = null;
        face = null;
        caption = null;
        hint = null;
        c.animate().alpha(0f).translationY(px(60)).setDuration(180).withEndAction(() -> {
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
        if (card == null) return;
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
