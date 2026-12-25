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
import android.speech.tts.TextToSpeech;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.view.animation.DecelerateInterpolator;
import android.view.animation.LinearInterpolator;
import android.view.animation.OvershootInterpolator;
import android.view.inputmethod.EditorInfo;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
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
 * Dynamic Island Jarvis top bar (mirip kamera/notch iPhone):
 * - Selalu aktif di atas-tengah layar tanpa maskot atau tombol Game/Suara terpisah
 * - Gelombang suara animasi real-time saat Jarvis bicara, mendengar, atau berpikir
 * - Suara neural MP3 langsung dari server (/api/float/tts.mp3) lewat MediaPlayer native agar 100% bunyi di APK
 * - Kursor AI kustom (jarvis_cursor.png) yang meluncur + ripple cyan di setiap ketukan/geseran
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

    // Dynamic Island top bar
    private LinearLayout island;
    private WindowManager.LayoutParams islandParams;
    private View lensDot;
    private WaveformView islandWave;
    private TextView islandLabel;
    private TextView islandActionBtn;

    // Expanded Jarvis panel directly under the island
    private LinearLayout panel;
    private WindowManager.LayoutParams panelParams;
    private WaveformView panelWave;
    private TextView panelSub;
    private TextView thinkChip;
    private TextView controlChip;
    private LinearLayout msgBox;
    private ScrollView msgScroll;
    private EditText input;
    private TextView micBtn;
    private TextView sendBtn;

    // Confirmation dialog
    private LinearLayout confirmCard;
    private WindowManager.LayoutParams confirmParams;

    // Custom AI Jarvis Cursor overlay (tip-aligned)
    private FrameLayout cursorLayer;
    private WindowManager.LayoutParams cursorParams;
    private ImageView cursorImg;
    private View cursorRipple;
    private TextView cursorTag;
    private final Runnable hideCursorTask = this::fadeOutCursor;

    // Voice & Neural MP3 MediaPlayer
    private SpeechRecognizer recognizer;
    private MediaPlayer mediaPlayer;
    private TextToSpeech fallbackTts;
    private boolean fallbackTtsReady;
    private int voiceGen;
    private boolean voiceModeActive;
    private int state = STATE_IDLE;
    private boolean hidden;
    private boolean working;
    private String lastLabel = "JARVIS";

    // Step indicator inside messages
    private TextView currentStepView;
    private String currentStepTitle = "";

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
        if (resId > 0) return Math.max(px(4), service.getResources().getDimensionPixelSize(resId) / 2);
        return px(6);
    }

    // ---------- public API called by PhoneAgentService ----------

    void showBubble() {
        if (island != null) return;
        buildIsland();
        buildCursorLayer();
        setState(STATE_IDLE, "JARVIS");
    }

    void setHidden(boolean hide) {
        this.hidden = hide;
        int vis = hide ? View.GONE : View.VISIBLE;
        if (island != null) island.setVisibility(vis);
        if (hide) {
            closePanel();
            if (cursorLayer != null) cursorLayer.setVisibility(View.GONE);
        }
    }

    void onScreenChanged() {
        if (island != null && islandParams != null && island.isAttachedToWindow()) {
            islandParams.y = statusBarTop();
            try {
                windows.updateViewLayout(island, islandParams);
            } catch (Exception ignored) {
            }
        }
        if (panel != null && panelParams != null && panel.isAttachedToWindow()) {
            int sw = service.getResources().getDisplayMetrics().widthPixels;
            panelParams.width = Math.min(sw - px(24), px(400));
            panelParams.y = statusBarTop() + px(48);
            try {
                windows.updateViewLayout(panel, panelParams);
            } catch (Exception ignored) {
            }
        }
    }

    void openChat() {
        if (hidden) return;
        if (panel != null) {
            panel.setVisibility(View.VISIBLE);
            return;
        }
        buildPanel();
    }

    void openVoice() {
        if (hidden) return;
        voiceModeActive = true;
        if (ContextCompat.checkSelfPermission(service, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            flash("Izinkan mikrofon dulu untuk bicara dengan Jarvis");
            VoicePermissionActivity.ask(service, granted -> main.post(() -> {
                if (granted) startListening();
                else flash("Izin mikrofon belum aktif.");
            }));
            return;
        }
        startListening();
    }

    void closePanel() {
        if (panel == null) return;
        final View p = panel;
        panel = null;
        panelParams = null;
        panelWave = null;
        panelSub = null;
        thinkChip = null;
        controlChip = null;
        msgBox = null;
        msgScroll = null;
        input = null;
        micBtn = null;
        sendBtn = null;
        currentStepView = null;
        p.animate().alpha(0f).translationY(-px(12)).setDuration(150).withEndAction(() -> {
            try {
                windows.removeView(p);
            } catch (Exception ignored) {
            }
        }).start();
    }

    boolean voiceActive() {
        return voiceModeActive || state == STATE_LISTENING || state == STATE_SPEAKING;
    }

    void voiceEmotion(String emotion) {
        // Reflected softly on the Dynamic Island lens dot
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
        speakNeural(text.trim());
    }

    void setWorking(boolean busy, String label) {
        this.working = busy;
        if (busy) {
            setState(STATE_THINKING, label == null || label.isEmpty() ? "Bekerja…" : shortText(label, 22));
            if (islandActionBtn != null) {
                islandActionBtn.setText("■");
                islandActionBtn.setTextColor(0xFFFFFFFF);
            }
        } else {
            if (state == STATE_THINKING) setState(STATE_IDLE, "JARVIS");
            if (islandActionBtn != null) {
                islandActionBtn.setText("●");
                islandActionBtn.setTextColor(0xFF22D3EE);
            }
        }
    }

    void addMessage(boolean fromUser, String text) {
        if (text == null || text.trim().isEmpty()) return;
        if (!fromUser && working && panel == null) {
            // Update island label gently when working silently
            setLabel(shortText(text, 24));
        }
        if (msgBox != null) {
            TextView bubble = new TextView(service);
            bubble.setText(text.trim());
            bubble.setTextSize(13f);
            bubble.setLineSpacing(px(2), 1.05f);
            bubble.setTextColor(fromUser ? 0xFFECFEFF : 0xFFF4F4F5);
            bubble.setPadding(px(12), px(8), px(12), px(8));
            bubble.setBackground(fromUser
                    ? roundBg(0x3322D3EE, 16, 0x4422D3EE, 1)
                    : roundBg(0x18FFFFFF, 16, 0, 0));
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-2, -2);
            lp.gravity = fromUser ? Gravity.END : Gravity.START;
            lp.topMargin = px(6);
            msgBox.addView(bubble, lp);
            scrollBottom();
        }
        if (!fromUser && !working && voiceModeActive) {
            speakNeural(text.trim());
        }
    }

    void addStep(String title, String detail) {
        currentStepTitle = title == null || title.isEmpty() ? (detail == null ? "Aksi" : detail) : title;
        setLabel(shortText(currentStepTitle, 22));
        if (msgBox != null) {
            TextView tv = new TextView(service);
            tv.setText("• " + currentStepTitle);
            tv.setTextSize(11.5f);
            tv.setTextColor(0xFFA1A1AA);
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2);
            lp.topMargin = px(3);
            msgBox.addView(tv, lp);
            currentStepView = tv;
            scrollBottom();
        }
    }

    void finishStep(boolean ok) {
        if (currentStepView != null) {
            currentStepView.setText((ok ? "✓ " : "✕ ") + currentStepTitle);
            currentStepView.setTextColor(ok ? 0xFF6EE7B7 : 0xFFFDA4AF);
            currentStepView = null;
        }
    }

    void endSteps() {
        currentStepView = null;
        if (!working && state == STATE_THINKING) {
            setState(STATE_IDLE, "JARVIS");
        }
    }

    void flash(String text) {
        if (text == null || text.trim().isEmpty()) return;
        main.post(() -> {
            setLabel(shortText(text, 26));
            main.postDelayed(() -> {
                if (!working && state == STATE_IDLE) setLabel("JARVIS");
            }, 2200L);
            if (island == null) {
                Toast.makeText(service, text, Toast.LENGTH_SHORT).show();
            }
        });
    }

    void askConfirm(String what, Consumer<Boolean> answer) {
        dismissConfirm();
        LinearLayout card = new LinearLayout(service);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setPadding(px(18), px(16), px(18), px(14));
        card.setBackground(roundBg(0xF50A0A0D, 24, 0x33FFFFFF, 1));
        card.setElevation(px(18));

        TextView head = new TextView(service);
        head.setText("Konfirmasi Jarvis");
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

    /** Tampilkan kursor AI kustom (tip-aligned) + ripple cyan di titik ketukan. */
    void showTouch(int x, int y) {
        moveCursor(x, y, "Ketuk");
    }

    void moveCursor(int x, int y, String actionLabel) {
        main.post(() -> {
            if (hidden || cursorLayer == null || cursorImg == null) return;
            main.removeCallbacks(hideCursorTask);
            cursorLayer.setVisibility(View.VISIBLE);
            cursorLayer.setAlpha(1f);

            // Pointer tip offset inside 40dp jarvis_cursor.png (hotspot ~11%, 9.5%)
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
                cursorTag.animate().x(x2 + px(16)).y(y2 + px(16)).setDuration(Math.max(120L, Math.min(1200L, durationMs))).start();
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
        if ("speaking".equals(what) || "talk".equals(what)) setState(STATE_SPEAKING, "Jarvis bicara");
        else if ("listening".equals(what)) setState(STATE_LISTENING, "Mendengarkan…");
        else if ("thinking".equals(what)) setState(STATE_THINKING, "Berpikir…");
        else setState(STATE_IDLE, "JARVIS");
    }

    void destroy() {
        voiceGen++;
        stopListening();
        stopAudio();
        if (fallbackTts != null) {
            try {
                fallbackTts.stop();
                fallbackTts.shutdown();
            } catch (Exception ignored) {
            }
            fallbackTts = null;
        }
        dismissConfirm();
        closePanel();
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

    // ---------- build Dynamic Island top bar ----------

    private void buildIsland() {
        island = new LinearLayout(service);
        island.setOrientation(LinearLayout.HORIZONTAL);
        island.setGravity(Gravity.CENTER_VERTICAL);
        island.setPadding(px(12), px(6), px(8), px(6));
        island.setBackground(roundBg(0xFF0A0A0D, 24, 0x2EFFFFFF, 1));
        island.setElevation(px(16));

        // Subtle iPhone front-camera lens dot
        FrameLayout lensRing = new FrameLayout(service);
        lensRing.setBackground(roundBg(0xFF16181F, 10, 0x22FFFFFF, 1));
        lensDot = new View(service);
        lensDot.setBackground(roundBg(0xFF22D3EE, 8, 0, 0));
        FrameLayout.LayoutParams dpDot = new FrameLayout.LayoutParams(px(6), px(6), Gravity.CENTER);
        lensRing.addView(lensDot, dpDot);
        LinearLayout.LayoutParams lr = new LinearLayout.LayoutParams(px(14), px(14));
        lr.rightMargin = px(8);
        island.addView(lensRing, lr);

        // Live animated waveform inside the island
        islandWave = new WaveformView(service, 9);
        LinearLayout.LayoutParams wp = new LinearLayout.LayoutParams(px(56), px(20));
        wp.rightMargin = px(4);
        island.addView(islandWave, wp);

        // Status label hidden when idle so the island stays purely waveform-only
        islandLabel = new TextView(service);
        islandLabel.setText("");
        islandLabel.setTextSize(11.5f);
        islandLabel.setTypeface(Typeface.DEFAULT_BOLD);
        islandLabel.setLetterSpacing(0.03f);
        islandLabel.setTextColor(0xFFF4F4F5);
        islandLabel.setSingleLine(true);
        islandLabel.setEllipsize(TextUtils.TruncateAt.END);
        islandLabel.setMaxWidth(px(140));
        islandLabel.setVisibility(View.GONE);
        LinearLayout.LayoutParams lpLabel = new LinearLayout.LayoutParams(-2, -2);
        lpLabel.leftMargin = px(4);
        island.addView(islandLabel, lpLabel);

        // Compact right action button (voice / stop)
        islandActionBtn = new TextView(service);
        islandActionBtn.setText("●");
        islandActionBtn.setTextSize(12f);
        islandActionBtn.setTextColor(0xFF22D3EE);
        islandActionBtn.setGravity(Gravity.CENTER);
        islandActionBtn.setBackground(roundBg(0x14FFFFFF, 14, 0, 0));
        LinearLayout.LayoutParams ab = new LinearLayout.LayoutParams(px(26), px(26));
        ab.leftMargin = px(8);
        islandActionBtn.setOnClickListener(v -> {
            if (working) {
                service.stopTask();
                flash("Dihentikan");
            } else if (state == STATE_SPEAKING || state == STATE_LISTENING) {
                voiceGen++;
                stopListening();
                stopAudio();
                setState(STATE_IDLE, "JARVIS");
            } else {
                openVoice();
            }
        });
        island.addView(islandActionBtn, ab);

        island.setOnClickListener(v -> {
            if (panel != null) closePanel();
            else openChat();
        });
        island.setOnLongClickListener(v -> {
            openVoice();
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
            island.setScaleX(0.85f);
            island.setScaleY(0.85f);
            island.setAlpha(0f);
            island.animate().scaleX(1f).scaleY(1f).alpha(1f)
                    .setDuration(280L)
                    .setInterpolator(new OvershootInterpolator(1.2f))
                    .start();
        } catch (Exception ignored) {
        }
    }

    private void buildPanel() {
        panel = new LinearLayout(service);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setPadding(px(14), px(12), px(14), px(12));
        panel.setBackground(roundBg(0xF20A0A0D, 26, 0x29FFFFFF, 1));
        panel.setElevation(px(20));

        // Header row
        LinearLayout head = new LinearLayout(service);
        head.setGravity(Gravity.CENTER_VERTICAL);
        panelWave = new WaveformView(service, 10);
        panelWave.setState(state);
        LinearLayout.LayoutParams pwp = new LinearLayout.LayoutParams(px(46), px(22));
        pwp.rightMargin = px(10);
        head.addView(panelWave, pwp);

        LinearLayout titleCol = new LinearLayout(service);
        titleCol.setOrientation(LinearLayout.VERTICAL);
        TextView title = new TextView(service);
        title.setText("Jarvis");
        title.setTextSize(14f);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setTextColor(0xFFFFFFFF);
        titleCol.addView(title);
        panelSub = new TextView(service);
        panelSub.setText("Auto-rotasi · Hemat 20x · Suara Neural");
        panelSub.setTextSize(10.5f);
        panelSub.setTextColor(0xFFA1A1AA);
        titleCol.addView(panelSub);
        head.addView(titleCol, new LinearLayout.LayoutParams(0, -2, 1f));

        TextView close = new TextView(service);
        close.setText("✕");
        close.setTextSize(16f);
        close.setTextColor(0xFFA1A1AA);
        close.setPadding(px(12), px(6), px(6), px(6));
        close.setOnClickListener(v -> closePanel());
        head.addView(close);
        panel.addView(head, new LinearLayout.LayoutParams(-1, -2));

        // Minimal mode switches (Think & Gerak only — zero Game/Voice CTA bloat)
        LinearLayout toggles = new LinearLayout(service);
        toggles.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout.LayoutParams tp = new LinearLayout.LayoutParams(-1, -2);
        tp.topMargin = px(10);

        thinkChip = makeChip("Think", service.isThinkingEnabled(), () -> {
            boolean next = !service.isThinkingEnabled();
            service.setThinkingEnabled(next);
            styleChip(thinkChip, next, 0xFFFBBF24);
        });
        styleChip(thinkChip, service.isThinkingEnabled(), 0xFFFBBF24);
        toggles.addView(thinkChip);

        controlChip = makeChip("Gerak", service.isControlEnabled(), () -> {
            boolean next = !service.isControlEnabled();
            service.setControlEnabled(next);
            styleChip(controlChip, next, 0xFF22D3EE);
        });
        styleChip(controlChip, service.isControlEnabled(), 0xFF22D3EE);
        LinearLayout.LayoutParams cp = new LinearLayout.LayoutParams(-2, -2);
        cp.leftMargin = px(6);
        toggles.addView(controlChip, cp);

        View spacer = new View(service);
        toggles.addView(spacer, new LinearLayout.LayoutParams(0, 1, 1f));

        TextView openApp = new TextView(service);
        openApp.setText("Buka Horus");
        openApp.setTextSize(11f);
        openApp.setTextColor(0xFFA1A1AA);
        openApp.setPadding(px(8), px(6), px(4), px(6));
        openApp.setOnClickListener(v -> {
            closePanel();
            service.openMainApp();
        });
        toggles.addView(openApp);
        panel.addView(toggles, tp);

        // Messages scroll area
        msgScroll = new ScrollView(service);
        msgBox = new LinearLayout(service);
        msgBox.setOrientation(LinearLayout.VERTICAL);
        msgScroll.addView(msgBox, new FrameLayout.LayoutParams(-1, -2));
        LinearLayout.LayoutParams sp = new LinearLayout.LayoutParams(-1, px(170));
        sp.topMargin = px(8);
        panel.addView(msgScroll, sp);

        // Input row
        LinearLayout bar = new LinearLayout(service);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout.LayoutParams bp = new LinearLayout.LayoutParams(-1, -2);
        bp.topMargin = px(10);

        micBtn = new TextView(service);
        micBtn.setText("🎙");
        micBtn.setTextSize(14f);
        micBtn.setGravity(Gravity.CENTER);
        micBtn.setBackground(roundBg(0x1FFFFFFF, 20, 0, 0));
        micBtn.setOnClickListener(v -> openVoice());
        bar.addView(micBtn, new LinearLayout.LayoutParams(px(40), px(40)));

        input = new EditText(service);
        input.setHint("Perintahkan Jarvis…");
        input.setHintTextColor(0xFF71717A);
        input.setTextColor(0xFFFFFFFF);
        input.setTextSize(13f);
        input.setSingleLine(true);
        input.setImeOptions(EditorInfo.IME_ACTION_SEND);
        input.setPadding(px(14), px(8), px(14), px(8));
        input.setBackground(roundBg(0x14FFFFFF, 20, 0x1FFFFFFF, 1));
        input.setOnEditorActionListener((v, actionId, ev) -> {
            if (actionId == EditorInfo.IME_ACTION_SEND || (ev != null && ev.getKeyCode() == KeyEvent.KEYCODE_ENTER)) {
                submitInput();
                return true;
            }
            return false;
        });
        LinearLayout.LayoutParams ip = new LinearLayout.LayoutParams(0, px(40), 1f);
        ip.leftMargin = px(8);
        ip.rightMargin = px(8);
        bar.addView(input, ip);

        sendBtn = new TextView(service);
        sendBtn.setText("↑");
        sendBtn.setTextSize(16f);
        sendBtn.setTypeface(Typeface.DEFAULT_BOLD);
        sendBtn.setGravity(Gravity.CENTER);
        sendBtn.setTextColor(0xFF0A0A0D);
        sendBtn.setBackground(roundBg(0xFF22D3EE, 20, 0, 0));
        sendBtn.setOnClickListener(v -> submitInput());
        bar.addView(sendBtn, new LinearLayout.LayoutParams(px(40), px(40)));

        panel.addView(bar, bp);

        int sw = service.getResources().getDisplayMetrics().widthPixels;
        panelParams = new WindowManager.LayoutParams(
                Math.min(sw - px(24), px(400)),
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
                PixelFormat.TRANSLUCENT);
        panelParams.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
        panelParams.y = statusBarTop() + px(48);
        panelParams.softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE;

        try {
            windows.addView(panel, panelParams);
            panel.setAlpha(0f);
            panel.setTranslationY(-px(12));
            panel.animate().alpha(1f).translationY(0f).setDuration(220L).start();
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

    private TextView makeChip(String text, boolean active, Runnable onClick) {
        TextView tv = new TextView(service);
        tv.setText(text);
        tv.setTextSize(11.5f);
        tv.setTypeface(Typeface.DEFAULT_BOLD);
        tv.setPadding(px(12), px(6), px(12), px(6));
        tv.setOnClickListener(v -> onClick.run());
        return tv;
    }

    private void styleChip(TextView tv, boolean active, int accent) {
        if (tv == null) return;
        int tint = (accent & 0x00FFFFFF) | 0x2E000000;
        int rim = (accent & 0x00FFFFFF) | 0x77000000;
        tv.setTextColor(active ? accent : 0xFFA1A1AA);
        tv.setBackground(roundBg(active ? tint : 0x12FFFFFF, 16, active ? rim : 0x14FFFFFF, 1));
    }

    private void submitInput() {
        if (input == null) return;
        String text = input.getText().toString().trim();
        if (text.isEmpty()) return;
        input.setText("");
        addMessage(true, text);
        closePanel();
        service.submit(text);
    }

    private void setState(int s, String label) {
        this.state = s;
        main.post(() -> {
            if (islandWave != null) islandWave.setState(s);
            if (panelWave != null) panelWave.setState(s);
            if (label != null) setLabel(label);
            if (lensDot != null) {
                int dotColor = s == STATE_LISTENING ? 0xFF34D399
                        : s == STATE_THINKING ? 0xFFFBBF24
                        : s == STATE_SPEAKING ? 0xFF67E8F9
                        : 0xFF22D3EE;
                lensDot.setBackground(roundBg(dotColor, 10, 0, 0));
            }
            if (islandActionBtn != null) {
                if (s == STATE_SPEAKING || s == STATE_THINKING || working) {
                    islandActionBtn.setText("■");
                    islandActionBtn.setTextColor(0xFFFFFFFF);
                } else {
                    islandActionBtn.setText("●");
                    islandActionBtn.setTextColor(s == STATE_LISTENING ? 0xFF34D399 : 0xFF22D3EE);
                }
            }
        });
    }

    private void setLabel(String text) {
        String clean = text == null ? "" : text.trim();
        boolean hide = clean.isEmpty() || "JARVIS".equalsIgnoreCase(clean) || "Jarvis bicara".equalsIgnoreCase(clean)
                || "Mendengarkan…".equals(clean) || "Berpikir…".equals(clean) || "Bekerja…".equals(clean);
        lastLabel = hide ? "" : clean;
        if (islandLabel != null) {
            islandLabel.setText(lastLabel);
            islandLabel.setVisibility(hide ? View.GONE : View.VISIBLE);
        }
    }

    private void scrollBottom() {
        if (msgScroll != null) msgScroll.post(() -> msgScroll.fullScroll(View.FOCUS_DOWN));
    }

    private static String shortText(String s, int max) {
        String clean = s.replace('\n', ' ').trim();
        return clean.length() > max ? clean.substring(0, max - 1) + "…" : clean;
    }

    // ---------- listening (Android SpeechRecognizer) ----------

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
        setState(STATE_LISTENING, "Mendengarkan…");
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
                float norm = Math.max(0f, Math.min(1f, (rms + 2f) / 11f));
                if (islandWave != null) islandWave.setAmplitude(norm);
                if (panelWave != null) panelWave.setAmplitude(norm);
            }

            @Override
            public void onPartialResults(Bundle partial) {
                if (myGen != voiceGen) return;
                ArrayList<String> list = partial.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                if (list != null && !list.isEmpty()) setLabel(shortText(list.get(0), 22));
            }

            @Override
            public void onResults(Bundle results) {
                if (myGen != voiceGen) return;
                ArrayList<String> list = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                String heard = list == null || list.isEmpty() ? "" : list.get(0).trim();
                stopListening();
                if (heard.isEmpty()) {
                    setState(STATE_IDLE, "JARVIS");
                    return;
                }
                String low = heard.toLowerCase(Locale.ROOT);
                if (low.matches(".*\\b(berhenti|stop|batal|batalkan)\\b.*")) {
                    service.stopTask();
                    setState(STATE_IDLE, "JARVIS");
                    speakNeural("Oke, kuhentikan.");
                    return;
                }
                addMessage(true, heard);
                setState(STATE_THINKING, shortText(heard, 20));
                service.submit(heard);
            }

            @Override
            public void onError(int error) {
                if (myGen != voiceGen) return;
                stopListening();
                setState(STATE_IDLE, "JARVIS");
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
            setState(STATE_IDLE, "JARVIS");
        }
    }

    // ---------- Neural MP3 TTS via native MediaPlayer (guaranteed good voice inside APK) ----------

    private void stopAudio() {
        if (mediaPlayer != null) {
            try {
                if (mediaPlayer.isPlaying()) mediaPlayer.stop();
                mediaPlayer.release();
            } catch (Exception ignored) {
            }
            mediaPlayer = null;
        }
        if (fallbackTts != null) {
            try {
                fallbackTts.stop();
            } catch (Exception ignored) {
            }
        }
    }

    private void speakNeural(String text) {
        final int myGen = ++voiceGen;
        stopAudio();
        stopListening();
        setState(STATE_SPEAKING, "Jarvis bicara");

        new Thread(() -> {
            File tmp = null;
            try {
                String clean = text.replaceAll("(?s)```.*?```", " ")
                        .replaceAll("https?://\\S+", " tautan ")
                        .replaceAll("[*_#>`~|]+", " ")
                        .trim();
                if (clean.length() > 360) clean = clean.substring(0, 360);
                String url = service.server() + "/api/float/tts.mp3?voice=id-ID-ArdiNeural&text="
                        + URLEncoder.encode(clean, "UTF-8");
                HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
                conn.setConnectTimeout(8000);
                conn.setReadTimeout(12000);
                if (conn.getResponseCode() != 200) throw new Exception("HTTP " + conn.getResponseCode());
                tmp = File.createTempFile("jarvis_tts_", ".mp3", service.getCacheDir());
                try (InputStream in = conn.getInputStream(); FileOutputStream out = new FileOutputStream(tmp)) {
                    byte[] buf = new byte[4096];
                    int n;
                    while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                }
                conn.disconnect();
                if (myGen != voiceGen) {
                    if (tmp.exists()) tmp.delete();
                    return;
                }
                final File mp3File = tmp;
                main.post(() -> playMp3File(mp3File, myGen));
            } catch (Exception e) {
                if (tmp != null && tmp.exists()) tmp.delete();
                main.post(() -> {
                    if (myGen == voiceGen) speakLocalFallback(text, myGen);
                });
            }
        }, "jarvis-tts").start();
    }

    private void playMp3File(File mp3, int myGen) {
        if (myGen != voiceGen) {
            mp3.delete();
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
            mediaPlayer.setDataSource(mp3.getAbsolutePath());
            mediaPlayer.setOnCompletionListener(mp -> {
                mp.release();
                if (mediaPlayer == mp) mediaPlayer = null;
                mp3.delete();
                if (myGen == voiceGen) setState(STATE_IDLE, "JARVIS");
            });
            mediaPlayer.setOnErrorListener((mp, what, extra) -> {
                mp.release();
                if (mediaPlayer == mp) mediaPlayer = null;
                mp3.delete();
                if (myGen == voiceGen) setState(STATE_IDLE, "JARVIS");
                return true;
            });
            mediaPlayer.prepare();
            mediaPlayer.start();
            setState(STATE_SPEAKING, "Jarvis bicara");
        } catch (Exception e) {
            mp3.delete();
            setState(STATE_IDLE, "JARVIS");
        }
    }

    private void speakLocalFallback(String text, int myGen) {
        if (fallbackTts == null) {
            fallbackTts = new TextToSpeech(service, status -> {
                fallbackTtsReady = status == TextToSpeech.SUCCESS;
                if (fallbackTtsReady && myGen == voiceGen) {
                    fallbackTts.setLanguage(new Locale("id", "ID"));
                    fallbackTts.setSpeechRate(1.03f);
                    fallbackTts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "jarvis_" + myGen);
                }
            });
        } else if (fallbackTtsReady) {
            fallbackTts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "jarvis_" + myGen);
        } else {
            setState(STATE_IDLE, "JARVIS");
        }
        main.postDelayed(() -> {
            if (myGen == voiceGen && state == STATE_SPEAKING && (mediaPlayer == null || !mediaPlayer.isPlaying())) {
                setState(STATE_IDLE, "JARVIS");
            }
        }, 3200L);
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
                    amplitude = 0.45f + 0.45f * Math.abs((float) Math.sin(phase * 0.9f));
                } else if (mode == STATE_IDLE) {
                    amplitude = 0.18f;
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
            float gap = Math.max(2f, w / (count * 2.2f));
            float barW = Math.max(2f, (w - gap * (count - 1)) / count);
            float center = (count - 1) / 2f;
            for (int i = 0; i < count; i++) {
                float dist = Math.abs(i - center) / Math.max(1f, center);
                float env = 1f - dist * 0.5f;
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
