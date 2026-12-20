package com.horus.opencode;

import android.accessibilityservice.AccessibilityService;
import android.animation.ObjectAnimator;
import android.animation.ValueAnimator;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.RectF;
import android.graphics.SweepGradient;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.WindowManager;
import android.view.animation.LinearInterpolator;
import android.view.animation.OvershootInterpolator;
import android.view.inputmethod.InputMethodManager;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;
import android.widget.Toast;

import java.util.ArrayList;
import java.util.List;
import java.util.function.Consumer;

/**
 * Semua tampilan melayang native Horus (murni TYPE_ACCESSIBILITY_OVERLAY, tanpa izin SYSTEM_ALERT_WINDOW):
 * ikon hidup yang bisa digeser & disimpan posisinya, menu aksi cepat terklamp ke layar,
 * panel chat dengan aksi cepat kontrol HP, salin pesan, pengaturan server, status bar, dan titik sentuhan.
 */
final class AgentOverlay {
    private static final int CORAL = 0xFFF94D3B;
    private static final int INK = 0xFF111827;
    private static final int SOFT_BG = 0xFFF1F3F6;
    private static final int MUTED = 0xFF6B7280;
    private static final int PASSIVE =
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS;

    private final PhoneAgentService service;
    private final WindowManager windows;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final float dp;
    // {Integer jenis (0 pemilik, 1 Horus, 2 langkah), String teks, String rincian, Integer status (0 jalan, 1 selesai, 2 gagal), Boolean terbuka}
    private final List<Object[]> messages = new ArrayList<>();

    private FrameLayout bubble;
    private Ring ring;
    private VoiceFace miniFace;
    private ObjectAnimator breathe;
    private WindowManager.LayoutParams bubbleAt;
    private final List<View> menuItems = new ArrayList<>();
    private View scrim;
    private Runnable autoCollapse;
    private Runnable longPressTrigger;
    private VoiceMode voice;
    private View panel;
    private LinearLayout chatList;
    private ScrollView chatScroll;
    private View confirmBox;
    private Consumer<Boolean> confirmAnswer;
    private LinearLayout status;
    private TextView statusText;
    private boolean working;
    private boolean hidden;

    AgentOverlay(PhoneAgentService service) {
        this.service = service;
        this.windows = (WindowManager) service.getSystemService(Context.WINDOW_SERVICE);
        this.dp = service.getResources().getDisplayMetrics().density;
    }

    private int px(float value) {
        return Math.round(value * dp);
    }

    private int screenW() {
        return service.getResources().getDisplayMetrics().widthPixels;
    }

    private int screenH() {
        return service.getResources().getDisplayMetrics().heightPixels;
    }

    private int statusBarInset() {
        int resId = service.getResources().getIdentifier("status_bar_height", "dimen", "android");
        return resId > 0 ? service.getResources().getDimensionPixelSize(resId) : px(28);
    }

    private int navBarInset() {
        int resId = service.getResources().getIdentifier("navigation_bar_height", "dimen", "android");
        return resId > 0 ? service.getResources().getDimensionPixelSize(resId) : px(24);
    }

    private int clampBubbleX(int x) {
        int min = px(4);
        int max = Math.max(min, screenW() - px(98));
        return Math.max(min, Math.min(max, x));
    }

    private int clampBubbleY(int y) {
        int min = statusBarInset() + px(8);
        int max = Math.max(min, screenH() - navBarInset() - px(72));
        return Math.max(min, Math.min(max, y));
    }

    private WindowManager.LayoutParams params(int width, int height, int flags) {
        WindowManager.LayoutParams p = new WindowManager.LayoutParams(
                width, height, WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY, flags, PixelFormat.TRANSLUCENT);
        p.gravity = Gravity.TOP | Gravity.START;
        return p;
    }

    private boolean safeAdd(View v, WindowManager.LayoutParams p) {
        if (v == null || windows == null) return false;
        try {
            if (v.isAttachedToWindow()) {
                windows.updateViewLayout(v, p);
            } else {
                windows.addView(v, p);
            }
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    private void safeUpdate(View v, WindowManager.LayoutParams p) {
        if (v == null || windows == null) return;
        try {
            if (v.isAttachedToWindow()) windows.updateViewLayout(v, p);
        } catch (Exception ignored) {
        }
    }

    private void safeRemove(View v) {
        if (v == null || windows == null) return;
        try {
            windows.removeViewImmediate(v);
        } catch (Exception ignored) {
            try {
                windows.removeView(v);
            } catch (Exception alsoIgnored) {
            }
        }
    }

    private GradientDrawable shape(int color, float radius) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(color);
        d.setCornerRadius(px(radius));
        return d;
    }

    private TextView text(String value, float size, int color) {
        TextView v = new TextView(service);
        v.setText(value);
        v.setTextSize(size);
        v.setTextColor(color);
        return v;
    }

    private TextView pill(String label, int background, int color, Runnable onClick) {
        TextView v = text(label, 13.5f, color);
        v.setTypeface(Typeface.DEFAULT_BOLD);
        v.setGravity(Gravity.CENTER);
        v.setPadding(px(14), px(8), px(14), px(8));
        v.setBackground(shape(background, 999));
        v.setOnClickListener(x -> {
            x.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);
            onClick.run();
        });
        return v;
    }

    private TextView chip(String label, Runnable onClick) {
        TextView v = text(label, 12, INK);
        v.setTypeface(Typeface.DEFAULT_BOLD);
        v.setPadding(px(12), px(6), px(12), px(6));
        GradientDrawable bg = shape(SOFT_BG, 999);
        bg.setStroke(px(1), 0x12000000);
        v.setBackground(bg);
        v.setOnClickListener(x -> {
            x.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);
            onClick.run();
        });
        return v;
    }

    private static void pop(View v) {
        v.setScaleX(0.75f);
        v.setScaleY(0.75f);
        v.setAlpha(0f);
        v.animate().scaleX(1f).scaleY(1f).alpha(1f).setDuration(240).setInterpolator(new OvershootInterpolator(1.3f)).start();
    }

    private void copyToClipboard(String content) {
        try {
            ClipboardManager cm = (ClipboardManager) service.getSystemService(Context.CLIPBOARD_SERVICE);
            if (cm != null) {
                cm.setPrimaryClip(ClipData.newPlainText("horus-chat", content));
                flash("Disalin");
            }
        } catch (Exception ignored) {
        }
    }

    // ---------- ikon melayang ----------
    private final class Ring extends View {
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final RectF box = new RectF();

        Ring(Context context) {
            super(context);
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeWidth(px(3.5f));
        }

        @Override
        protected void onDraw(Canvas canvas) {
            float inset = px(2.5f);
            box.set(inset, inset, getWidth() - inset, getHeight() - inset);
            paint.setShader(new SweepGradient(box.centerX(), box.centerY(),
                    new int[] {0x00F94D3B, CORAL, 0xFFFFB4A8, 0x00F94D3B}, null));
            canvas.drawArc(box, 0, 360, false, paint);
        }
    }

    void showBubble() {
        if (bubble != null) {
            onScreenChanged();
            return;
        }
        bubble = new FrameLayout(service);
        ring = new Ring(service);
        ring.setVisibility(View.INVISIBLE);
        bubble.addView(ring, new FrameLayout.LayoutParams(px(94), px(62)));

        miniFace = new VoiceFace(service);
        miniFace.setState(VoiceFace.IDLE);
        miniFace.express(VoiceFace.HAPPY, 0);
        FrameLayout.LayoutParams middle = new FrameLayout.LayoutParams(px(92), px(58), Gravity.CENTER);
        bubble.addView(miniFace, middle);
        bubble.setContentDescription("Horus. Ketuk untuk menu, tahan untuk bicara, geser untuk pindah");

        bubbleAt = params(px(94), px(62), PASSIVE);
        int defaultX = screenW() - px(100);
        int defaultY = screenH() / 3;
        bubbleAt.x = clampBubbleX(service.getBubbleX(defaultX));
        bubbleAt.y = clampBubbleY(service.getBubbleY(defaultY));

        bubble.setOnTouchListener(new View.OnTouchListener() {
            private float downX, downY;
            private int startX, startY;
            private boolean moved;
            private boolean longPressed;

            @Override
            public boolean onTouch(View v, MotionEvent e) {
                int action = e.getAction();
                if (action == MotionEvent.ACTION_DOWN) {
                    downX = e.getRawX();
                    downY = e.getRawY();
                    startX = bubbleAt.x;
                    startY = bubbleAt.y;
                    moved = false;
                    longPressed = false;
                    v.animate().scaleX(0.92f).scaleY(0.92f).setDuration(80).start();
                    if (longPressTrigger != null) main.removeCallbacks(longPressTrigger);
                    longPressTrigger = () -> {
                        if (!moved && bubble != null && !hidden) {
                            longPressed = true;
                            bubble.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);
                            openVoice();
                        }
                    };
                    main.postDelayed(longPressTrigger, 480);
                } else if (action == MotionEvent.ACTION_MOVE) {
                    float dx = e.getRawX() - downX;
                    float dy = e.getRawY() - downY;
                    if (Math.abs(dx) + Math.abs(dy) > ViewConfiguration.get(service).getScaledTouchSlop()) {
                        moved = true;
                        if (longPressTrigger != null) {
                            main.removeCallbacks(longPressTrigger);
                            longPressTrigger = null;
                        }
                    }
                    if (moved) {
                        closeMenu();
                        bubbleAt.x = clampBubbleX(startX + Math.round(dx));
                        bubbleAt.y = clampBubbleY(startY + Math.round(dy));
                        safeUpdate(bubble, bubbleAt);
                    }
                } else if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) {
                    if (longPressTrigger != null) {
                        main.removeCallbacks(longPressTrigger);
                        longPressTrigger = null;
                    }
                    v.animate().scaleX(1f).scaleY(1f).setDuration(120).start();
                    if (moved) {
                        snapToEdge();
                    } else if (action == MotionEvent.ACTION_UP && !longPressed) {
                        v.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);
                        onTap();
                    }
                }
                return true;
            }
        });
        safeAdd(bubble, bubbleAt);
        pop(miniFace);
    }

    void onScreenChanged() {
        if (bubble == null || bubbleAt == null) return;
        closeMenu();
        bubbleAt.x = clampBubbleX(bubbleAt.x);
        bubbleAt.y = clampBubbleY(bubbleAt.y);
        snapToEdge();
    }

    private boolean onLeft() {
        return bubbleAt.x + px(47) < screenW() / 2;
    }

    private void snapToEdge() {
        int targetX = onLeft() ? px(6) : Math.max(px(6), screenW() - px(100));
        bubbleAt.y = clampBubbleY(bubbleAt.y);
        service.saveBubblePosition(targetX, bubbleAt.y);
        slideTo(targetX, 300);
    }

    private void slideTo(int target, long ms) {
        ValueAnimator slide = ValueAnimator.ofInt(bubbleAt.x, target);
        slide.setInterpolator(new OvershootInterpolator(1.15f));
        slide.setDuration(ms);
        slide.addUpdateListener(a -> {
            if (bubble == null) return;
            bubbleAt.x = (int) a.getAnimatedValue();
            safeUpdate(bubble, bubbleAt);
        });
        slide.start();
    }

    private void onTap() {
        if (panel != null) closePanel();
        else if (!menuItems.isEmpty()) closeMenu();
        else if (working) openChat();
        else openMenu();
    }

    private View menuPill(int iconRes, String label, int accent, Runnable onClick) {
        LinearLayout row = new LinearLayout(service);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(px(7), px(7), px(18), px(7));
        row.setBackground(shape(Color.WHITE, 999));
        row.setElevation(px(12));
        row.setContentDescription(label);
        ImageView icon = new ImageView(service);
        icon.setImageResource(iconRes);
        icon.setPadding(px(10), px(10), px(10), px(10));
        icon.setBackground(shape(accent, 999));
        row.addView(icon, new LinearLayout.LayoutParams(px(40), px(40)));
        TextView name = text(label, 14, INK);
        name.setTypeface(Typeface.DEFAULT_BOLD);
        LinearLayout.LayoutParams at = new LinearLayout.LayoutParams(-2, -2);
        at.leftMargin = px(10);
        row.addView(name, at);
        row.setOnClickListener(v -> {
            v.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);
            onClick.run();
        });
        return row;
    }

    private void openMenu() {
        if (bubble == null || hidden) return;
        closeMenu();
        boolean left = onLeft();
        int topSafe = statusBarInset() + px(12);
        int bottomSafe = screenH() - navBarInset() - px(12);
        int step = px(54) + px(8);
        View[] items = {
                menuPill(R.drawable.ic_chat, "Buka App", 0xFF334155, () -> {
                    closeMenu();
                    service.openMainApp();
                }),
                menuPill(R.drawable.ic_camera, "Screenshot", INK, () -> {
                    closeMenu();
                    service.captureScreen();
                }),
                menuPill(R.drawable.ic_mic, "Bicara", CORAL, () -> {
                    closeMenu();
                    openVoice();
                }),
                menuPill(R.drawable.ic_model, "Baca Layar", 0xFF0EA5E9, () -> {
                    closeMenu();
                    service.readScreenSummary();
                }),
                menuPill(R.drawable.ic_chat, "Chat ke Horus", CORAL, () -> {
                    closeMenu();
                    openChat();
                })
        };

        int needed = items.length * step + px(12);
        boolean above = (bubbleAt.y - topSafe) >= needed || (bottomSafe - (bubbleAt.y + px(62))) < needed;

        scrim = new View(service);
        scrim.setBackgroundColor(0x66000000);
        scrim.setAlpha(0f);
        scrim.setOnClickListener(v -> closeMenu());
        WindowManager.LayoutParams sp = params(
                WindowManager.LayoutParams.MATCH_PARENT,
                WindowManager.LayoutParams.MATCH_PARENT,
                PASSIVE | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN);
        sp.x = 0;
        sp.y = 0;
        safeAdd(scrim, sp);
        scrim.animate().alpha(1f).setDuration(200).start();

        int maxXMargin = px(10);
        for (int i = 0; i < items.length; i++) {
            View item = items[i];
            item.measure(View.MeasureSpec.UNSPECIFIED, View.MeasureSpec.UNSPECIFIED);
            int w = item.getMeasuredWidth();
            int h = Math.max(px(54), item.getMeasuredHeight());
            WindowManager.LayoutParams p = params(WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT, PASSIVE);
            int rawX = left ? bubbleAt.x : (bubbleAt.x + px(94) - w);
            p.x = Math.max(maxXMargin, Math.min(screenW() - w - maxXMargin, rawX));
            int rawY = above
                    ? bubbleAt.y - px(10) - h - i * step
                    : bubbleAt.y + px(66) + i * step;
            p.y = Math.max(topSafe, Math.min(bottomSafe - h, rawY));
            safeAdd(item, p);
            menuItems.add(item);
            item.setPivotX(left ? 0 : w);
            item.setPivotY(above ? h : 0);
            item.setTranslationY(above ? px(28) : -px(28));
            item.setScaleX(0.65f);
            item.setScaleY(0.65f);
            item.setAlpha(0f);
            item.animate().translationY(0).scaleX(1f).scaleY(1f).alpha(1f)
                    .setStartDelay(45L * i).setDuration(280).setInterpolator(new OvershootInterpolator(1.35f)).start();
        }
        // Pastikan bubble tetap di atas scrim dan menu
        safeRemove(bubble);
        safeAdd(bubble, bubbleAt);
        bubble.animate().rotation(10f).setDuration(180).start();
        autoCollapse = this::closeMenu;
        main.postDelayed(autoCollapse, 8500);
    }

    private void closeMenu() {
        if (autoCollapse != null) {
            main.removeCallbacks(autoCollapse);
            autoCollapse = null;
        }
        for (View v : menuItems) {
            safeRemove(v);
        }
        menuItems.clear();
        if (scrim != null) {
            safeRemove(scrim);
            scrim = null;
        }
        if (bubble != null) bubble.animate().rotation(0f).setDuration(160).start();
    }

    // ---------- panel chat ----------
    void openChat() {
        closeMenu();
        if (panel != null || confirmBox != null) {
            refreshMessages();
            return;
        }
        LinearLayout box = new LinearLayout(service);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(px(14), px(12), px(14), px(12));
        GradientDrawable white = shape(Color.WHITE, 26);
        white.setStroke(px(1), 0x1A000000);
        box.setBackground(white);
        box.setElevation(px(14));

        // Header: Horus + Gerak + Close (tetap lega di layar HP kecil)
        LinearLayout head = new LinearLayout(service);
        head.setGravity(Gravity.CENTER_VERTICAL);
        TextView title = text("Horus", 17, INK);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        head.addView(title, new LinearLayout.LayoutParams(0, -2, 1));

        Switch control = new Switch(service);
        control.setText("Gerak ");
        control.setTextSize(12.5f);
        control.setTextColor(INK);
        control.setChecked(service.isControlEnabled());
        control.setOnCheckedChangeListener((v, on) -> {
            service.setControlEnabled(on);
            flash(on ? "Kendali layar ON" : "Kendali layar OFF: Horus cuma membaca");
        });
        head.addView(control);

        TextView close = text("✕", 19, MUTED);
        close.setPadding(px(12), px(4), px(2), px(4));
        close.setContentDescription("Tutup");
        close.setOnClickListener(v -> closePanel());
        head.addView(close);
        box.addView(head);

        // Quick Native Action Bar (Aksesibilitas murni)
        HorizontalScrollView quickScroll = new HorizontalScrollView(service);
        quickScroll.setHorizontalScrollBarEnabled(false);
        LinearLayout quickRow = new LinearLayout(service);
        quickRow.setOrientation(LinearLayout.HORIZONTAL);
        quickRow.setPadding(0, px(8), 0, px(4));
        Runnable[] actions = {
                () -> {
                    closePanel();
                    service.readScreenSummary();
                },
                () -> {
                    closePanel();
                    openVoice();
                },
                () -> {
                    closePanel();
                    service.captureScreen();
                },
                () -> {
                    closePanel();
                    service.runGlobalQuickAction(AccessibilityService.GLOBAL_ACTION_BACK);
                },
                () -> {
                    closePanel();
                    service.runGlobalQuickAction(AccessibilityService.GLOBAL_ACTION_HOME);
                },
                () -> {
                    closePanel();
                    service.runGlobalQuickAction(AccessibilityService.GLOBAL_ACTION_RECENTS);
                },
                () -> {
                    closePanel();
                    service.openMainApp();
                },
                this::askModel,
                this::askServer,
                () -> {
                    messages.clear();
                    refreshMessages();
                    flash("Riwayat chat dibersihkan");
                }
        };
        String[] labels = {"Baca layar", "Bicara", "Screenshot", "Kembali", "Home", "App lain", "Buka app", "Model: " + service.modelLabel(), "Server", "Hapus chat"};
        for (int i = 0; i < labels.length; i++) {
            TextView c = chip(labels[i], actions[i]);
            LinearLayout.LayoutParams cp = new LinearLayout.LayoutParams(-2, -2);
            if (i > 0) cp.leftMargin = px(6);
            quickRow.addView(c, cp);
        }
        quickScroll.addView(quickRow);
        box.addView(quickScroll);

        chatScroll = new ScrollView(service);
        chatList = new LinearLayout(service);
        chatList.setOrientation(LinearLayout.VERTICAL);
        chatList.setPadding(0, px(6), 0, px(8));
        chatScroll.addView(chatList);
        int listH = Math.min(px(230), Math.max(px(150), screenH() / 3));
        box.addView(chatScroll, new LinearLayout.LayoutParams(-1, listH));

        if (working) {
            box.addView(pill("■  Berhenti", 0xFFFEE2E2, 0xFFB91C1C, () -> {
                service.stopTask();
                addMessage(false, "Berhenti.");
                closePanel();
                openChat();
            }));
        }

        LinearLayout row = new LinearLayout(service);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(0, px(8), 0, 0);
        EditText input = new EditText(service);
        input.setHint("Suruh Horus apa? (contoh: baca layar ini)");
        input.setTextColor(INK);
        input.setHintTextColor(0xFF9CA3AF);
        input.setTextSize(14.5f);
        input.setMaxLines(3);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        input.setContentDescription("Perintah untuk Horus");
        input.setBackground(shape(SOFT_BG, 22));
        input.setPadding(px(15), px(10), px(15), px(10));
        row.addView(input, new LinearLayout.LayoutParams(0, -2, 1));
        TextView send = pill("➤", INK, Color.WHITE, () -> {
            String value = input.getText().toString().trim();
            if (value.isEmpty()) return;
            input.setText("");
            addMessage(true, value);
            closePanel();
            service.submit(value);
        });
        send.setContentDescription("Jalankan");
        LinearLayout.LayoutParams sendAt = new LinearLayout.LayoutParams(-2, -2);
        sendAt.leftMargin = px(8);
        row.addView(send, sendAt);
        box.addView(row);

        WindowManager.LayoutParams p = params(
                Math.min(screenW() - px(20), px(460)),
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL);
        p.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
        p.y = px(12);
        p.softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE;
        panel = box;
        safeAdd(panel, p);
        pop(box);
        status(false);
        refreshMessages();

        input.postDelayed(() -> {
            if (panel == null) return;
            input.requestFocus();
            try {
                InputMethodManager imm = (InputMethodManager) service.getSystemService(Context.INPUT_METHOD_SERVICE);
                if (imm != null) imm.showSoftInput(input, InputMethodManager.SHOW_IMPLICIT);
            } catch (Exception ignored) {
            }
        }, 160);
    }

    void closePanel() {
        if (panel != null) {
            safeRemove(panel);
            panel = null;
        }
        chatList = null;
        chatScroll = null;
        status(working && !hidden);
    }

    private void askModel() {
        closePanel();
        final String[] ids = {"auto", "smart"};
        final String[] titles = {
                "Hemat & Cepat (Rekomendasi)\nGemini 3.5 Flash-Lite — cepat baca layar",
                "Seimbang (Gemini Helium)\nLebih pintar untuk tugas & analisis rumit"
        };
        int checked = "smart".equals(service.model()) || "gemini-pro".equals(service.model()) ? 1 : 0;
        try {
            AlertDialog dialog = new AlertDialog.Builder(service, android.R.style.Theme_DeviceDefault_Light_Dialog_Alert)
                    .setTitle("Model AI Agent")
                    .setSingleChoiceItems(titles, checked, (d, which) -> {
                        service.setModel(ids[which]);
                        flash("Model: " + service.modelLabel());
                        d.dismiss();
                        openChat();
                    })
                    .setNegativeButton("Tutup", (d, w) -> openChat())
                    .create();
            if (dialog.getWindow() != null) {
                dialog.getWindow().setType(WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY);
            }
            dialog.show();
        } catch (Exception e) {
            flash("Tidak bisa membuka pilihan model");
        }
    }

    private void askServer() {
        closePanel();
        LinearLayout wrap = new LinearLayout(service);
        wrap.setOrientation(LinearLayout.VERTICAL);
        wrap.setPadding(px(18), px(8), px(18), px(4));

        EditText input = new EditText(service);
        input.setText(service.server());
        input.setSingleLine(true);
        wrap.addView(input);

        LinearLayout presets = new LinearLayout(service);
        presets.setOrientation(LinearLayout.HORIZONTAL);
        presets.setPadding(0, px(8), 0, 0);
        presets.addView(chip("horus-1.ai.studio", () -> input.setText(PhoneAgentService.DEFAULT_SERVER)));
        TextView local = chip("localhost:3000", () -> input.setText("http://localhost:3000"));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-2, -2);
        lp.leftMargin = px(8);
        presets.addView(local, lp);
        wrap.addView(presets);

        try {
            AlertDialog dialog = new AlertDialog.Builder(service, android.R.style.Theme_DeviceDefault_Light_Dialog_Alert)
                    .setTitle("Alamat server Horus")
                    .setMessage("Saat ini memakai Aksesibilitas murni (tanpa izin tampil di atas aplikasi lain).")
                    .setView(wrap)
                    .setNegativeButton("Batal", (d, w) -> openChat())
                    .setPositiveButton("Simpan", (d, w) -> {
                        String url = input.getText().toString().trim();
                        if (url.startsWith("https://") || url.startsWith("http://")) {
                            service.setServer(url);
                            flash("Server disimpan");
                        } else {
                            flash("Alamat harus diawali https:// atau http://");
                        }
                        openChat();
                    })
                    .create();
            if (dialog.getWindow() != null) {
                dialog.getWindow().setType(WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY);
            }
            dialog.show();
        } catch (Exception e) {
            flash("Tidak bisa membuka dialog server");
        }
    }

    void addMessage(boolean fromOwner, String value) {
        messages.add(new Object[] {fromOwner ? 0 : 1, value, "", 0, Boolean.FALSE});
        while (messages.size() > 80) messages.remove(0);
        refreshMessages();
    }

    void addStep(String title, String detail) {
        markRunning(1);
        messages.add(new Object[] {2, title, detail == null ? "" : detail, 0, Boolean.FALSE});
        while (messages.size() > 80) messages.remove(0);
        refreshMessages();
    }

    void finishStep(boolean ok) {
        markRunning(ok ? 1 : 2);
        refreshMessages();
    }

    void endSteps() {
        markRunning(1);
        refreshMessages();
    }

    private void markRunning(int state) {
        for (int i = messages.size() - 1; i >= 0; i--) {
            Object[] m = messages.get(i);
            if ((Integer) m[0] == 2 && (Integer) m[3] == 0) {
                m[3] = state;
                return;
            }
        }
    }

    private View stepRow(Object[] m) {
        int state = (Integer) m[3];
        String detail = (String) m[2];
        boolean open = (Boolean) m[4];
        LinearLayout box = new LinearLayout(service);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(px(12), px(8), px(12), px(8));
        box.setBackground(shape(SOFT_BG, 16));
        LinearLayout head = new LinearLayout(service);
        head.setGravity(Gravity.CENTER_VERTICAL);
        TextView mark = text(state == 0 ? "●" : state == 1 ? "✓" : "✕", 13,
                state == 0 ? CORAL : state == 1 ? 0xFF16A34A : 0xFFDC2626);
        mark.setTypeface(Typeface.DEFAULT_BOLD);
        head.addView(mark);
        TextView title = text((String) m[1], 13, INK);
        title.setMaxWidth(Math.min(screenW() - px(120), px(340)));
        LinearLayout.LayoutParams titleAt = new LinearLayout.LayoutParams(-2, -2);
        titleAt.leftMargin = px(8);
        head.addView(title, titleAt);
        if (state == 0) {
            ObjectAnimator shimmer = ObjectAnimator.ofFloat(title, "alpha", 1f, 0.45f);
            shimmer.setDuration(650);
            shimmer.setRepeatCount(ValueAnimator.INFINITE);
            shimmer.setRepeatMode(ValueAnimator.REVERSE);
            shimmer.start();
            ObjectAnimator blink = ObjectAnimator.ofFloat(mark, "alpha", 1f, 0.3f);
            blink.setDuration(650);
            blink.setRepeatCount(ValueAnimator.INFINITE);
            blink.setRepeatMode(ValueAnimator.REVERSE);
            blink.start();
        }
        if (!detail.isEmpty()) {
            TextView chevron = text(open ? "⌃" : "⌄", 14, 0xFF9CA3AF);
            LinearLayout.LayoutParams chevronAt = new LinearLayout.LayoutParams(-2, -2);
            chevronAt.leftMargin = px(8);
            head.addView(chevron, chevronAt);
        }
        box.addView(head);
        if (open && !detail.isEmpty()) {
            TextView more = text(detail, 12, MUTED);
            more.setPadding(px(20), px(4), 0, 0);
            box.addView(more);
        }
        if (!detail.isEmpty()) {
            box.setOnClickListener(v -> {
                m[4] = !(Boolean) m[4];
                refreshMessages();
            });
        }
        return box;
    }

    private void refreshMessages() {
        if (chatList == null) return;
        chatList.removeAllViews();
        if (messages.isEmpty()) {
            TextView empty = text("Ketuk \"Baca layar\" untuk meringkas layar ini, atau tulis perintah langsung. Tahan pesan untuk menyalin.", 12.5f, MUTED);
            empty.setGravity(Gravity.CENTER);
            empty.setPadding(px(16), px(28), px(16), px(20));
            chatList.addView(empty);
            return;
        }
        for (Object[] m : messages) {
            int kind = (Integer) m[0];
            LinearLayout.LayoutParams at = new LinearLayout.LayoutParams(-2, -2);
            at.topMargin = px(6);
            if (kind == 2) {
                chatList.addView(stepRow(m), at);
                continue;
            }
            boolean own = kind == 0;
            String body = (String) m[1];
            TextView v = text(body, 14, own ? Color.WHITE : INK);
            v.setBackground(shape(own ? CORAL : SOFT_BG, 18));
            v.setPadding(px(13), px(8), px(13), px(8));
            v.setMaxWidth(Math.min(screenW() - px(90), px(360)));
            v.setOnLongClickListener(view -> {
                copyToClipboard(body);
                return true;
            });
            at.gravity = own ? Gravity.END : Gravity.START;
            chatList.addView(v, at);
        }
        if (chatScroll != null) {
            chatScroll.post(() -> {
                if (chatScroll != null) chatScroll.fullScroll(View.FOCUS_DOWN);
            });
        }
    }

    // ---------- mode suara ----------
    void openVoice() {
        closeMenu();
        closePanel();
        if (voice == null) {
            voice = new VoiceMode(service, windows, dp, this::flash, text -> {
                addMessage(true, text);
                service.submit(text);
            }, () -> voice = null);
        }
        voice.open();
    }

    void voiceEmotion(String name) {
        if (voice != null) voice.emotion(name);
    }

    boolean voiceActive() {
        return voice != null && voice.isOpen();
    }

    void voiceSay(String text) {
        if (voice != null) voice.say(text);
    }

    void debugVoice(String what) {
        if (what.equals("open")) openVoice();
        else if (what.startsWith("level")) {
            if (voice != null) voice.debugLevel(0.8f);
        } else if (voice != null) {
            voice.debug(what);
        }
    }

    void setWorking(boolean on, String label) {
        working = on;
        if (bubble == null) return;
        if (miniFace != null) miniFace.setState(on ? VoiceFace.THINKING : VoiceFace.IDLE);
        if (voice != null) {
            if (on) voice.step(label);
            else voice.workDone();
        }
        ring.setVisibility(on ? View.VISIBLE : View.INVISIBLE);
        ring.animate().cancel();
        if (on) {
            ObjectAnimator spin = (ObjectAnimator) ring.getTag();
            if (spin == null) {
                spin = ObjectAnimator.ofFloat(ring, "rotation", 0f, 360f);
                spin.setDuration(900);
                spin.setInterpolator(new LinearInterpolator());
                spin.setRepeatCount(ValueAnimator.INFINITE);
                ring.setTag(spin);
            }
            if (!spin.isStarted()) spin.start();
        } else if (ring.getTag() != null) {
            ((ObjectAnimator) ring.getTag()).cancel();
        }
        bubble.setKeepScreenOn(on);
        status(on && !hidden && panel == null && confirmBox == null);
        if (on && statusText != null && label != null && !label.isEmpty()) statusText.setText(label);
    }

    private void status(boolean show) {
        if (!show) {
            if (status != null) {
                safeRemove(status);
                status = null;
                statusText = null;
            }
            return;
        }
        if (status != null) return;
        status = new LinearLayout(service);
        status.setGravity(Gravity.CENTER_VERTICAL);
        status.setPadding(px(16), px(8), px(8), px(8));
        status.setBackground(shape(0xF2111827, 999));
        status.setOnClickListener(v -> openChat());
        statusText = text("Sedang bekerja", 13, Color.WHITE);
        statusText.setMaxLines(2);
        statusText.setMaxWidth(Math.min(screenW() - px(120), px(250)));
        status.addView(statusText);
        TextView stop = pill("■", 0xFFEF4444, Color.WHITE, () -> {
            service.stopTask();
            addMessage(false, "Berhenti.");
        });
        stop.setContentDescription("Berhenti");
        LinearLayout.LayoutParams at = new LinearLayout.LayoutParams(-2, -2);
        at.leftMargin = px(10);
        status.addView(stop, at);
        WindowManager.LayoutParams p = params(WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT, PASSIVE);
        p.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
        p.y = statusBarInset() + px(10);
        safeAdd(status, p);
        pop(status);
        ObjectAnimator shimmer = ObjectAnimator.ofFloat(statusText, "alpha", 1f, 0.55f);
        shimmer.setDuration(700);
        shimmer.setRepeatCount(ValueAnimator.INFINITE);
        shimmer.setRepeatMode(ValueAnimator.REVERSE);
        shimmer.start();
    }

    // ---------- persetujuan ----------
    void askConfirm(String what, Consumer<Boolean> answer) {
        closeMenu();
        closePanel();
        status(false);
        dismissConfirm();
        confirmAnswer = answer;
        LinearLayout box = new LinearLayout(service);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(px(18), px(16), px(18), px(14));
        box.setBackground(shape(Color.WHITE, 24));
        box.setElevation(px(14));
        box.addView(text(what, 15, INK));
        LinearLayout row = new LinearLayout(service);
        row.setGravity(Gravity.END);
        row.setPadding(0, px(14), 0, 0);
        row.addView(pill("Jangan", SOFT_BG, INK, () -> finishConfirm(false)));
        LinearLayout.LayoutParams at = new LinearLayout.LayoutParams(-2, -2);
        at.leftMargin = px(10);
        row.addView(pill("Ya, lanjut", CORAL, Color.WHITE, () -> finishConfirm(true)), at);
        box.addView(row);
        WindowManager.LayoutParams p = params(
                Math.min(screenW() - px(40), px(400)),
                WindowManager.LayoutParams.WRAP_CONTENT,
                PASSIVE);
        p.gravity = Gravity.CENTER;
        confirmBox = box;
        safeAdd(box, p);
        pop(box);
    }

    private void finishConfirm(boolean yes) {
        Consumer<Boolean> answer = confirmAnswer;
        dismissConfirm();
        status(working && !hidden);
        if (answer != null) answer.accept(yes);
    }

    void dismissConfirm() {
        if (confirmBox != null) {
            safeRemove(confirmBox);
            confirmBox = null;
        }
        confirmAnswer = null;
    }

    // ---------- lain-lain ----------
    void showTouch(int x, int y) {
        main.post(() -> {
            View dot = new View(service);
            GradientDrawable circle = shape(0x55F94D3B, 999);
            circle.setStroke(px(2), CORAL);
            dot.setBackground(circle);
            int size = px(44);
            WindowManager.LayoutParams p = params(
                    size, size,
                    PASSIVE | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN);
            p.x = x - size / 2;
            p.y = y - size / 2;
            if (!safeAdd(dot, p)) return;
            dot.setScaleX(0.3f);
            dot.setScaleY(0.3f);
            dot.animate().scaleX(1.3f).scaleY(1.3f).alpha(0f).setDuration(520)
                    .withEndAction(() -> safeRemove(dot)).start();
        });
    }

    void setHidden(boolean hide) {
        hidden = hide;
        if (bubble != null) bubble.setVisibility(hide ? View.INVISIBLE : View.VISIBLE);
        if (hide) {
            closeMenu();
            closePanel();
            status(false);
        } else {
            status(working && panel == null && confirmBox == null);
        }
    }

    void flash(String message) {
        main.post(() -> Toast.makeText(service, message, Toast.LENGTH_SHORT).show());
    }

    void destroy() {
        if (longPressTrigger != null) {
            main.removeCallbacks(longPressTrigger);
            longPressTrigger = null;
        }
        setWorking(false, "");
        if (voice != null) voice.close();
        closeMenu();
        closePanel();
        dismissConfirm();
        if (breathe != null) breathe.cancel();
        if (bubble != null) {
            safeRemove(bubble);
            bubble = null;
        }
    }
}
