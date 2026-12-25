package com.horus.opencode;

import android.Manifest;
import android.animation.ValueAnimator;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.view.animation.DecelerateInterpolator;
import android.view.animation.LinearInterpolator;
import android.view.animation.OvershootInterpolator;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.core.content.ContextCompat;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.util.ArrayList;
import java.util.Locale;
import java.util.function.Consumer;

/**
 * Dynamic Island native murni:
 * - Muncul langsung di atas-tengah semua layar (termasuk layar utama Horus) begitu Aksesibilitas aktif
 * - Animasi drop-in & stretch ala iPhone Dynamic Island saat pertama kali muncul
 * - Tanpa teks label dan tanpa kolom chat popup saat diketuk — langsung aktifkan voice mode
 * - Suara manusia natural (gemini-3.8-flash-tts 24kHz WAV dari server) lewat MediaPlayer native
 * - Kursor AI kustom (jarvis_cursor.png) + ripple cyan di setiap aksi layar
 */
final class AgentOverlay {
    static final int STATE_IDLE = 0;
    static final int STATE_LISTENING = 1;
    static final int STATE_THINKING = 2;
    static final int STATE_SPEAKING = 3;

    private final PhoneAgentService service;
    private final WindowManager windows;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final float dp;

    // Native Dynamic Island capsule (pure lens dot + animated 9-bar waveform)
    private LinearLayout island;
    private WindowManager.LayoutParams islandParams;
    private View lensDot;
    private WaveformView islandWave;

    // Confirmation dialog (kept solely for risky taps / safety rules)
    private LinearLayout confirmCard;
    private WindowManager.LayoutParams confirmParams;

    // Custom AI Cursor overlay (tip-aligned)
    private FrameLayout cursorLayer;
    private WindowManager.LayoutParams cursorParams;
    private ImageView cursorImg;
    private View cursorRipple;
    private TextView cursorTag;
    private final Runnable hideCursorTask = this::fadeOutCursor;

    // Direct Voice + Natural Human MediaPlayer
    private SpeechRecognizer recognizer;
    private MediaPlayer mediaPlayer;
    private int voiceGen;
    private boolean voiceModeActive;
    private int state = STATE_IDLE;
    private boolean hidden;
    private boolean working;

    AgentOverlay(PhoneAgentService service) {
        this.service = service;
        this.windows = (WindowManager) service.getSystemService(Context.WINDOW_SERVICE);
        this.dp = service.getResources().getDisplayMetrics().density;
    }

    private int px(float v) {
        return Math.round(v * dp);
    }

    private GradientDrawable roundBg(int color, float radiusDp, int strokeColor, float strokeDp) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(color);
        d.setCornerRadius(px(radiusDp));
        if (strokeDp > 0) d.setStroke(px(strokeDp), strokeColor);
        return d;
    }

    private int statusBarTop() {
        int resId = service.getResources().getIdentifier("status_bar_height", "dimen", "android");
        if (resId > 0) return Math.max(px(6), service.getResources().getDimensionPixelSize(resId) / 2);
        return px(8);
    }

    // ---------- public API called by PhoneAgentService ----------

    void showBubble() {
        if (island != null) return;
        buildIsland();
        buildCursorLayer();
        setState(STATE_IDLE);
    }

    void setHidden(boolean hide) {
        this.hidden = hide;
        int vis = hide ? View.GONE : View.VISIBLE;
        if (island != null) island.setVisibility(vis);
        if (hide && cursorLayer != null) cursorLayer.setVisibility(View.GONE);
    }

    void onScreenChanged() {
        if (island != null && islandParams != null && island.isAttachedToWindow()) {
            islandParams.y = statusBarTop();
            try {
                windows.updateViewLayout(island, islandParams);
            } catch (Exception ignored) {
            }
        }
    }

    /** Tidak membuka kolom chat — langsung mulai mode suara. */
    void openChat() {
        openVoice();
    }

    void openVoice() {
        if (hidden) return;
        voiceModeActive = true;
        if (state == STATE_LISTENING || state == STATE_SPEAKING) {
            voiceGen++;
            stopListening();
            stopAudio();
            setState(STATE_IDLE);
            return;
        }
        if (working) {
            service.stopTask();
            voiceGen++;
            stopAudio();
            setState(STATE_IDLE);
            return;
        }
        if (ContextCompat.checkSelfPermission(service, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            flash("Izinkan mikrofon dulu");
            VoicePermissionActivity.ask(service, granted -> main.post(() -> {
                if (granted) startListening();
                else flash("Izin mikrofon belum aktif.");
            }));
            return;
        }
        startListening();
    }

    void closePanel() {
        // Tidak ada kolom chat yang perlu ditutup.
    }

    boolean voiceActive() {
        return true; // selalu mode voice-first tanpa popup chat
    }

    void voiceEmotion(String emotion) {
        if (lensDot == null || emotion == null) return;
        int color = 0xFF22D3EE;
        if (emotion.contains("happy") || emotion.contains("excited")) color = 0xFF34D399;
        else if (emotion.contains("sad") || emotion.contains("error")) color = 0xFFFB7185;
        else if (emotion.contains("trading")) color = 0xFFFBBF24;
        else if (emotion.contains("focused")) color = 0xFF38BDF8;
        lensDot.setBackground(roundBg(color, 10, 0, 0));
    }

    void voiceSay(String text) {
        if (text == null || text.trim().isEmpty()) return;
        voiceModeActive = true;
        speakHuman(text.trim());
    }

    void setWorking(boolean busy, String label) {
        this.working = busy;
        if (busy) setState(STATE_THINKING);
        else if (state == STATE_THINKING) setState(STATE_IDLE);
    }

    void addMessage(boolean fromUser, String text) {
        if (!fromUser && !working && text != null && !text.trim().isEmpty()) {
            speakHuman(text.trim());
        }
    }

    void addStep(String title, String detail) {
        // Step dieksekusi langsung dengan kursor AI visual di layar — tanpa popup teks.
    }

    void finishStep(boolean ok) {
        // Sinyal halus via warna lensa saat langkah selesai/gagal
        if (lensDot != null) {
            lensDot.setBackground(roundBg(ok ? 0xFF34D399 : 0xFFFB7185, 10, 0, 0));
        }
    }

    void endSteps() {
        if (!working && state == STATE_THINKING) {
            setState(STATE_IDLE);
        }
    }

    void flash(String text) {
        if (text == null || text.trim().isEmpty()) return;
        main.post(() -> Toast.makeText(service, text, Toast.LENGTH_SHORT).show());
    }

    void askConfirm(String what, Consumer<Boolean> answer) {
        dismissConfirm();
        LinearLayout card = new LinearLayout(service);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setPadding(px(18), px(16), px(18), px(14));
        card.setBackground(roundBg(0xF50A0A0D, 24, 0x33FFFFFF, 1));
        card.setElevation(px(18));

        TextView head = new TextView(service);
        head.setText("Konfirmasi");
        head.setTextSize(14f);
        head.setTypeface(Typeface.DEFAULT_BOLD);
        head.setTextColor(0xFFFFFFFF);
        card.addView(head);

        TextView body = new TextView(service);
        body.setText(what);
        body.setTextSize(13f);
        body.setTextColor(0xFFD4D4D8);
        LinearLayout.LayoutParams bp = new LinearLayout.LayoutParams(-1, -2);
        bp.topMargin = px(8);
        card.addView(body, bp);

        LinearLayout row = new LinearLayout(service);
        row.setGravity(Gravity.END);
        LinearLayout.LayoutParams rp = new LinearLayout.LayoutParams(-1, -2);
        rp.topMargin = px(14);

        TextView no = new TextView(service);
        no.setText("Batal");
        no.setTextSize(13f);
        no.setTextColor(0xFFD4D4D8);
        no.setPadding(px(16), px(10), px(16), px(10));
        no.setBackground(roundBg(0x1FFFFFFF, 14, 0, 0));
        no.setOnClickListener(v -> {
            dismissConfirm();
            answer.accept(false);
        });
        row.addView(no);

        TextView yes = new TextView(service);
        yes.setText("Lanjutkan");
        yes.setTextSize(13f);
        yes.setTypeface(Typeface.DEFAULT_BOLD);
        yes.setTextColor(0xFF0A0A0D);
        yes.setPadding(px(18), px(10), px(18), px(10));
        yes.setBackground(roundBg(0xFF22D3EE, 14, 0, 0));
        LinearLayout.LayoutParams yp = new LinearLayout.LayoutParams(-2, -2);
        yp.leftMargin = px(8);
        yes.setOnClickListener(v -> {
            dismissConfirm();
            answer.accept(true);
        });
        row.addView(yes, yp);
        card.addView(row, rp);

        int sw = service.getResources().getDisplayMetrics().widthPixels;
        confirmParams = new WindowManager.LayoutParams(
                Math.min(sw - px(32), px(380)),
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
                PixelFormat.TRANSLUCENT);
        confirmParams.gravity = Gravity.CENTER;
        confirmCard = card;
        try {
            windows.addView(card, confirmParams);
        } catch (Exception ignored) {
        }
    }

    void dismissConfirm() {
        if (confirmCard == null) return;
        View old = confirmCard;
        confirmCard = null;
        confirmParams = null;
        try {
            windows.removeView(old);
        } catch (Exception ignored) {
        }
    }

    /** Kursor AI kustom (tip-aligned) + ripple cyan di titik ketukan. */
    void showTouch(int x, int y) {
        moveCursor(x, y, "Ketuk");
    }

    void moveCursor(int x, int y, String actionLabel) {
        main.post(() -> {
            if (hidden || cursorLayer == null || cursorImg == null) return;
            main.removeCallbacks(hideCursorTask);
            cursorLayer.setVisibility(View.VISIBLE);
            cursorLayer.setAlpha(1f);

            float size = px(40);
            float tipX = x - size * 0.11f;
            float tipY = y - size * 0.095f;

            cursorImg.animate().cancel();
            cursorImg.animate()
                    .x(tipX)
                    .y(tipY)
                    .setDuration(190L)
                    .setInterpolator(new DecelerateInterpolator())
                    .start();

            if (cursorRipple != null) {
                float rSize = px(38);
                cursorRipple.setX(x - rSize / 2f);
                cursorRipple.setY(y - rSize / 2f);
                cursorRipple.setScaleX(0.35f);
                cursorRipple.setScaleY(0.35f);
                cursorRipple.setAlpha(0.95f);
                cursorRipple.animate()
                        .scaleX(1.65f)
                        .scaleY(1.65f)
                        .alpha(0f)
                        .setDuration(420L)
                        .start();
            }

            if (cursorTag != null) {
                if (actionLabel != null && !actionLabel.isEmpty()) {
                    cursorTag.setText(actionLabel);
                    cursorTag.setVisibility(View.VISIBLE);
                    cursorTag.animate().cancel();
                    cursorTag.animate().x(x + px(18)).y(y + px(18)).setDuration(190L).start();
                } else {
                    cursorTag.setVisibility(View.GONE);
                }
            }
            main.postDelayed(hideCursorTask, 1600L);
        });
    }

    void animateCursorSwipe(int x1, int y1, int x2, int y2, long durationMs, String label) {
        main.post(() -> {
            if (hidden || cursorLayer == null || cursorImg == null) return;
            main.removeCallbacks(hideCursorTask);
            cursorLayer.setVisibility(View.VISIBLE);
            cursorLayer.setAlpha(1f);

            float size = px(40);
            float ox = size * 0.11f;
            float oy = size * 0.095f;
            cursorImg.setX(x1 - ox);
            cursorImg.setY(y1 - oy);
            cursorImg.animate()
                    .x(x2 - ox)
                    .y(y2 - oy)
                    .setDuration(Math.max(120L, Math.min(1200L, durationMs)))
                    .setInterpolator(new DecelerateInterpolator())
                    .start();

            if (cursorTag != null && label != null && !label.isEmpty()) {
                cursorTag.setText(label);
                cursorTag.setVisibility(View.VISIBLE);
                cursorTag.setX(x1 + px(16));
                cursorTag.setY(y1 + px(16));
                cursorTag.animate().x(x2 + px(16)).y(y2 + px(16))
                        .setDuration(Math.max(120L, Math.min(1200L, durationMs))).start();
            }
            main.postDelayed(hideCursorTask, Math.max(1600L, durationMs + 1000L));
        });
    }

    private void fadeOutCursor() {
        if (cursorLayer == null) return;
        cursorLayer.animate().alpha(0f).setDuration(260L).withEndAction(() -> {
            if (cursorLayer != null) cursorLayer.setVisibility(View.GONE);
        }).start();
    }

    void debugVoice(String what) {
        if ("speaking".equals(what) || "talk".equals(what)) setState(STATE_SPEAKING);
        else if ("listening".equals(what)) setState(STATE_LISTENING);
        else if ("thinking".equals(what)) setState(STATE_THINKING);
        else setState(STATE_IDLE);
    }

    void destroy() {
        voiceGen++;
        stopListening();
        stopAudio();
        dismissConfirm();
        if (island != null) {
            try {
                windows.removeView(island);
            } catch (Exception ignored) {
            }
            island = null;
        }
        if (cursorLayer != null) {
            try {
                windows.removeView(cursorLayer);
            } catch (Exception ignored) {
            }
            cursorLayer = null;
        }
    }

    // ---------- build pure Dynamic Island waveform bar ----------

    private void buildIsland() {
        island = new LinearLayout(service);
        island.setOrientation(LinearLayout.HORIZONTAL);
        island.setGravity(Gravity.CENTER_VERTICAL);
        island.setPadding(px(14), px(8), px(14), px(8));
        island.setBackground(roundBg(0xFF0A0A0D, 24, 0x2EFFFFFF, 1));
        island.setElevation(px(18));

        // Subtle iPhone camera lens dot
        FrameLayout lensRing = new FrameLayout(service);
        lensRing.setBackground(roundBg(0xFF16181F, 10, 0x22FFFFFF, 1));
        lensDot = new View(service);
        lensDot.setBackground(roundBg(0xFF22D3EE, 8, 0, 0));
        lensRing.addView(lensDot, new FrameLayout.LayoutParams(px(6), px(6), Gravity.CENTER));
        LinearLayout.LayoutParams lr = new LinearLayout.LayoutParams(px(14), px(14));
        lr.rightMargin = px(10);
        island.addView(lensRing, lr);

        // Live animated 9-bar waveform (NO text label, pure Dynamic Island)
        islandWave = new WaveformView(service, 9);
        island.addView(islandWave, new LinearLayout.LayoutParams(px(66), px(20)));

        // Direct tap = instant voice toggle (NO chat popup!)
        island.setOnClickListener(v -> {
            v.animate().scaleX(0.92f).scaleY(0.92f).setDuration(80L)
                    .withEndAction(() -> v.animate().scaleX(state == STATE_LISTENING || state == STATE_SPEAKING ? 1.12f : 1f)
                            .scaleY(1f).setDuration(180L).setInterpolator(new OvershootInterpolator(1.4f)).start())
                    .start();
            openVoice();
        });

        island.setOnLongClickListener(v -> {
            service.stopTask();
            voiceGen++;
            stopListening();
            stopAudio();
            setState(STATE_IDLE);
            return true;
        });

        islandParams = new WindowManager.LayoutParams(
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                        | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                        | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
                PixelFormat.TRANSLUCENT);
        islandParams.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
        islandParams.y = statusBarTop();

        try {
            windows.addView(island, islandParams);
            // Smooth Apple-style drop-down & horizontal capsule expansion entrance animation
            island.setTranslationY(-px(48));
            island.setScaleX(0.28f);
            island.setScaleY(0.45f);
            island.setAlpha(0f);
            island.animate()
                    .translationY(0f)
                    .scaleX(1f)
                    .scaleY(1f)
                    .alpha(1f)
                    .setDuration(480L)
                    .setInterpolator(new OvershootInterpolator(1.35f))
                    .start();
        } catch (Exception ignored) {
        }
    }

    private void buildCursorLayer() {
        cursorLayer = new FrameLayout(service);
        cursorLayer.setVisibility(View.GONE);

        cursorRipple = new View(service);
        cursorRipple.setBackground(roundBg(0x3322D3EE, 40, 0xCC22D3EE, 2));
        cursorRipple.setAlpha(0f);
        cursorLayer.addView(cursorRipple, new FrameLayout.LayoutParams(px(38), px(38)));

        cursorImg = new ImageView(service);
        cursorImg.setImageResource(R.drawable.jarvis_cursor);
        cursorImg.setScaleType(ImageView.ScaleType.FIT_CENTER);
        cursorLayer.addView(cursorImg, new FrameLayout.LayoutParams(px(40), px(40)));

        cursorTag = new TextView(service);
        cursorTag.setTextSize(10.5f);
        cursorTag.setTypeface(Typeface.DEFAULT_BOLD);
        cursorTag.setTextColor(0xFFCFFAFE);
        cursorTag.setPadding(px(8), px(3), px(8), px(3));
        cursorTag.setBackground(roundBg(0xE60A0A0D, 12, 0x5522D3EE, 1));
        cursorTag.setVisibility(View.GONE);
        cursorLayer.addView(cursorTag, new FrameLayout.LayoutParams(-2, -2));

        cursorParams = new WindowManager.LayoutParams(
                WindowManager.LayoutParams.MATCH_PARENT,
                WindowManager.LayoutParams.MATCH_PARENT,
                WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
                        | WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                        | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT);
        cursorParams.gravity = Gravity.TOP | Gravity.START;
        try {
            windows.addView(cursorLayer, cursorParams);
        } catch (Exception ignored) {
        }
    }

    private void setState(int s) {
        this.state = s;
        main.post(() -> {
            if (islandWave != null) islandWave.setState(s);
            if (lensDot != null) {
                int dotColor = s == STATE_LISTENING ? 0xFF34D399
                        : s == STATE_THINKING ? 0xFFFBBF24
                        : s == STATE_SPEAKING ? 0xFF67E8F9
                        : 0xFF22D3EE;
                lensDot.setBackground(roundBg(dotColor, 10, 0, 0));
            }
            if (island != null) {
                int stroke = s == STATE_LISTENING ? 0x8834D399
                        : s == STATE_THINKING ? 0x77FBBF24
                        : s == STATE_SPEAKING ? 0x8867E8F9
                        : 0x2EFFFFFF;
                island.setBackground(roundBg(0xFF0A0A0D, 24, stroke, 1));
                float targetScaleX = (s == STATE_LISTENING || s == STATE_SPEAKING) ? 1.12f : 1f;
                island.animate()
                        .scaleX(targetScaleX)
                        .setDuration(240L)
                        .setInterpolator(new OvershootInterpolator(1.2f))
                        .start();
            }
        });
    }

    // ---------- Direct Listening (Android SpeechRecognizer) ----------

    private void stopListening() {
        if (recognizer != null) {
            try {
                recognizer.cancel();
                recognizer.destroy();
            } catch (Exception ignored) {
            }
            recognizer = null;
        }
    }

    private void startListening() {
        stopListening();
        stopAudio();
        if (!SpeechRecognizer.isRecognitionAvailable(service)) {
            flash("Pengenal suara tidak tersedia");
            return;
        }
        final int myGen = ++voiceGen;
        setState(STATE_LISTENING);
        recognizer = SpeechRecognizer.createSpeechRecognizer(service);
        recognizer.setRecognitionListener(new RecognitionListener() {
            @Override public void onReadyForSpeech(Bundle params) {}
            @Override public void onBeginningOfSpeech() {}
            @Override public void onBufferReceived(byte[] buffer) {}
            @Override public void onEndOfSpeech() {}
            @Override public void onEvent(int type, Bundle params) {}

            @Override
            public void onRmsChanged(float rms) {
                if (myGen != voiceGen) return;
                float norm = Math.max(0f, Math.min(1f, (rms + 2f) / 10f));
                if (islandWave != null) islandWave.setAmplitude(norm);
            }

            @Override public void onPartialResults(Bundle partial) {}

            @Override
            public void onResults(Bundle results) {
                if (myGen != voiceGen) return;
                ArrayList<String> list = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                String heard = list == null || list.isEmpty() ? "" : list.get(0).trim();
                stopListening();
                if (heard.isEmpty()) {
                    setState(STATE_IDLE);
                    return;
                }
                String low = heard.toLowerCase(Locale.ROOT);
                if (low.matches(".*\\b(berhenti|stop|batal|batalkan)\\b.*")) {
                    service.stopTask();
                    setState(STATE_IDLE);
                    speakHuman("Oke, kuhentikan ya.");
                    return;
                }
                setState(STATE_THINKING);
                service.submit(heard);
            }

            @Override
            public void onError(int error) {
                if (myGen != voiceGen) return;
                stopListening();
                setState(STATE_IDLE);
            }
        });
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "id-ID");
        intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        intent.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, service.getPackageName());
        try {
            recognizer.startListening(intent);
        } catch (Exception e) {
            setState(STATE_IDLE);
        }
    }

    // ---------- Natural Human Voice via native MediaPlayer (gemini-3.8-flash-tts WAV — NO robotic Google TTS) ----------

    private void stopAudio() {
        if (mediaPlayer != null) {
            try {
                if (mediaPlayer.isPlaying()) mediaPlayer.stop();
                mediaPlayer.release();
            } catch (Exception ignored) {
            }
            mediaPlayer = null;
        }
    }

    private void speakHuman(String text) {
        final int myGen = ++voiceGen;
        stopAudio();
        stopListening();
        setState(STATE_SPEAKING);

        new Thread(() -> {
            File tmp = null;
            try {
                String clean = text.replaceAll("(?s)```.*?```", " ")
                        .replaceAll("https?://\\S+", " tautan ")
                        .replaceAll("[*_#>`~|]+", " ")
                        .trim();
                if (clean.length() > 380) clean = clean.substring(0, 380);
                String url = service.server() + "/api/float/tts.mp3?voice=Puck&text="
                        + URLEncoder.encode(clean, "UTF-8");
                HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
                conn.setConnectTimeout(10000);
                conn.setReadTimeout(20000);
                int code = conn.getResponseCode();
                if (code != 200) throw new Exception("HTTP " + code);
                String ctype = conn.getContentType();
                String ext = (ctype != null && ctype.toLowerCase(Locale.ROOT).contains("wav")) ? ".wav" : ".mp3";
                tmp = File.createTempFile("jarvis_human_", ext, service.getCacheDir());
                try (InputStream in = conn.getInputStream(); FileOutputStream out = new FileOutputStream(tmp)) {
                    byte[] buf = new byte[8192];
                    int n;
                    while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                }
                conn.disconnect();
                if (myGen != voiceGen) {
                    if (tmp.exists()) tmp.delete();
                    return;
                }
                final File audioFile = tmp;
                main.post(() -> playAudioFile(audioFile, myGen));
            } catch (Exception e) {
                if (tmp != null && tmp.exists()) tmp.delete();
                main.post(() -> {
                    if (myGen == voiceGen) setState(STATE_IDLE);
                });
            }
        }, "jarvis-human-tts").start();
    }

    private void playAudioFile(File file, int myGen) {
        if (myGen != voiceGen) {
            file.delete();
            return;
        }
        try {
            mediaPlayer = new MediaPlayer();
            if (Build.VERSION.SDK_INT >= 21) {
                mediaPlayer.setAudioAttributes(new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ASSISTANT)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build());
            }
            mediaPlayer.setDataSource(file.getAbsolutePath());
            mediaPlayer.setOnCompletionListener(mp -> {
                mp.release();
                if (mediaPlayer == mp) mediaPlayer = null;
                file.delete();
                if (myGen == voiceGen) setState(STATE_IDLE);
            });
            mediaPlayer.setOnErrorListener((mp, what, extra) -> {
                mp.release();
                if (mediaPlayer == mp) mediaPlayer = null;
                file.delete();
                if (myGen == voiceGen) setState(STATE_IDLE);
                return true;
            });
            mediaPlayer.prepare();
            mediaPlayer.start();
            setState(STATE_SPEAKING);
        } catch (Exception e) {
            file.delete();
            setState(STATE_IDLE);
        }
    }

    // ---------- Animated Voice Waveform View ----------

    static final class WaveformView extends View {
        private final int count;
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final RectF bar = new RectF();
        private int mode = STATE_IDLE;
        private float amplitude = 0.2f;
        private float phase = 0f;
        private final ValueAnimator ticker;

        WaveformView(Context ctx, int barCount) {
            super(ctx);
            this.count = Math.max(5, barCount);
            paint.setColor(0xFF22D3EE);
            ticker = ValueAnimator.ofFloat(0f, (float) (Math.PI * 2));
            ticker.setDuration(1400L);
            ticker.setRepeatCount(ValueAnimator.INFINITE);
            ticker.setInterpolator(new LinearInterpolator());
            ticker.addUpdateListener(a -> {
                phase = (float) a.getAnimatedValue() * (mode == STATE_SPEAKING ? 2.8f : mode == STATE_LISTENING ? 2.1f : 1.0f);
                if (mode == STATE_SPEAKING) {
                    amplitude = 0.48f + 0.44f * Math.abs((float) Math.sin(phase * 0.9f));
                } else if (mode == STATE_IDLE) {
                    amplitude = 0.19f;
                }
                invalidate();
            });
        }

        void setState(int s) {
            this.mode = s;
            if (s == STATE_LISTENING) paint.setColor(0xFF34D399);
            else if (s == STATE_THINKING) paint.setColor(0xFFFBBF24);
            else if (s == STATE_SPEAKING) paint.setColor(0xFF67E8F9);
            else paint.setColor(0xCC22D3EE);
            invalidate();
        }

        void setAmplitude(float a) {
            this.amplitude = Math.max(0.08f, Math.min(1f, a));
            invalidate();
        }

        @Override
        protected void onAttachedToWindow() {
            super.onAttachedToWindow();
            if (!ticker.isStarted()) ticker.start();
        }

        @Override
        protected void onDetachedFromWindow() {
            ticker.cancel();
            super.onDetachedFromWindow();
        }

        @Override
        protected void onDraw(Canvas canvas) {
            int w = getWidth();
            int h = getHeight();
            if (w <= 0 || h <= 0) return;
            float gap = Math.max(2.5f, w / (count * 2.2f));
            float barW = Math.max(2.4f, (w - gap * (count - 1)) / count);
            float center = (count - 1) / 2f;
            for (int i = 0; i < count; i++) {
                float dist = Math.abs(i - center) / Math.max(1f, center);
                float env = 1f - dist * 0.48f;
                float osc = mode == STATE_THINKING
                        ? 0.35f + 0.65f * (0.5f + 0.5f * (float) Math.sin(phase * 2f - i * 0.65f))
                        : 0.35f + 0.65f * Math.abs((float) Math.sin(phase + i * 0.72f));
                float frac = Math.max(0.18f, Math.min(1f, (mode == STATE_IDLE ? 0.22f + osc * 0.24f : osc * amplitude + 0.16f) * env));
                float bh = h * frac;
                float left = i * (barW + gap);
                float top = (h - bh) / 2f;
                bar.set(left, top, left + barW, top + bh);
                canvas.drawRoundRect(bar, barW / 2f, barW / 2f, paint);
            }
        }
    }
}
