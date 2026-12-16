package com.horus.opencode;

import android.animation.ObjectAnimator;
import android.animation.ValueAnimator;
import android.app.AlertDialog;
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
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.WindowManager;
import android.view.animation.LinearInterpolator;
import android.view.animation.OvershootInterpolator;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.function.Consumer;

/** Semua tampilan melayang: ikon Horus, menu, panel chat, status, dan titik sentuhan. */
final class AgentOverlay {
    private static final int BLUE = 0xFF2F7BF6;
    private static final int INK = 0xFF111827;

    private final PhoneAgentService service;
    private final WindowManager windows;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final float dp;
    // {Integer jenis (0 pemilik, 1 Horus, 2 langkah), String teks, String rincian, Integer status (0 jalan, 1 selesai, 2 gagal), Boolean terbuka}
    private final List<Object[]> messages = new ArrayList<>();

    private FrameLayout bubble;
    private Ring ring;
    private ObjectAnimator breathe;
    private WindowManager.LayoutParams bubbleAt;
    private final List<View> menuItems = new ArrayList<>();
    private View scrim;
    private View modelPanel;
    private Runnable autoCollapse;
    private View panel;
    private LinearLayout chatList;
    private ScrollView chatScroll;
    private View confirmBox;
    private Consumer<Boolean> confirmAnswer;
    private LinearLayout status;
    private TextView statusText;
    private boolean working;

    AgentOverlay(PhoneAgentService service) {
        this.service = service;
        this.windows = (WindowManager) service.getSystemService(Context.WINDOW_SERVICE);
        this.dp = service.getResources().getDisplayMetrics().density;
    }

    private int px(float value) {
        return Math.round(value * dp);
    }

    private WindowManager.LayoutParams params(int width, int height, int flags) {
        WindowManager.LayoutParams p = new WindowManager.LayoutParams(
                width, height, WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY, flags, PixelFormat.TRANSLUCENT);
        p.gravity = Gravity.TOP | Gravity.START;
        return p;
    }

    private static final int PASSIVE = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS;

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
        TextView v = text(label, 14, color);
        v.setTypeface(Typeface.DEFAULT_BOLD);
        v.setGravity(Gravity.CENTER);
        v.setPadding(px(16), px(10), px(16), px(10));
        v.setBackground(shape(background, 999));
        v.setOnClickListener(x -> onClick.run());
        return v;
    }

    private static void pop(View v) {
        v.setScaleX(0.7f);
        v.setScaleY(0.7f);
        v.setAlpha(0f);
        v.animate().scaleX(1f).scaleY(1f).alpha(1f).setDuration(260).setInterpolator(new OvershootInterpolator(1.4f)).start();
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
                    new int[] {0x002F7BF6, BLUE, 0xFF9CC4FF, 0x002F7BF6}, null));
            canvas.drawArc(box, 0, 360, false, paint);
        }
    }

    void showBubble() {
        bubble = new FrameLayout(service);
        ring = new Ring(service);
        ring.setVisibility(View.INVISIBLE);
        bubble.addView(ring, new FrameLayout.LayoutParams(px(64), px(64)));

        ImageView icon = new ImageView(service);
        icon.setImageResource(R.drawable.horus_mascot_vector);
        icon.setPadding(px(9), px(9), px(9), px(9));
        GradientDrawable white = shape(Color.WHITE, 999);
        white.setStroke(px(1), 0x22000000);
        icon.setBackground(white);
        icon.setElevation(px(8));
        FrameLayout.LayoutParams middle = new FrameLayout.LayoutParams(px(52), px(52), Gravity.CENTER);
        bubble.addView(icon, middle);
        bubble.setContentDescription("Horus");

        bubbleAt = params(px(64), px(64), PASSIVE);
        bubbleAt.x = service.getResources().getDisplayMetrics().widthPixels - px(70);
        bubbleAt.y = service.getResources().getDisplayMetrics().heightPixels / 3;

        bubble.setOnTouchListener(new View.OnTouchListener() {
            private float downX, downY;
            private int startX, startY;
            private boolean moved;

            @Override
            public boolean onTouch(View v, MotionEvent e) {
                if (e.getAction() == MotionEvent.ACTION_DOWN) {
                    downX = e.getRawX();
                    downY = e.getRawY();
                    startX = bubbleAt.x;
                    startY = bubbleAt.y;
                    moved = false;
                    v.animate().scaleX(0.9f).scaleY(0.9f).setDuration(80).start();
                } else if (e.getAction() == MotionEvent.ACTION_MOVE) {
                    float dx = e.getRawX() - downX, dy = e.getRawY() - downY;
                    if (Math.abs(dx) + Math.abs(dy) > ViewConfiguration.get(service).getScaledTouchSlop()) moved = true;
                    if (moved) {
                        closeMenu();
                        bubbleAt.x = startX + Math.round(dx);
                        bubbleAt.y = startY + Math.round(dy);
                        windows.updateViewLayout(bubble, bubbleAt);
                    }
                } else if (e.getAction() == MotionEvent.ACTION_UP || e.getAction() == MotionEvent.ACTION_CANCEL) {
                    v.animate().scaleX(1f).scaleY(1f).setDuration(120).start();
                    if (moved) snapToEdge();
                    else if (e.getAction() == MotionEvent.ACTION_UP) onTap();
                }
                return true;
            }
        });
        windows.addView(bubble, bubbleAt);
        pop(icon);
        main.postDelayed(() -> {
            if (bubble == null) return;
            android.animation.PropertyValuesHolder sx = android.animation.PropertyValuesHolder.ofFloat("scaleX", 1f, 1.08f);
            android.animation.PropertyValuesHolder sy = android.animation.PropertyValuesHolder.ofFloat("scaleY", 1f, 1.08f);
            ObjectAnimator pulse = ObjectAnimator.ofPropertyValuesHolder(icon, sx, sy);
            pulse.setDuration(1100);
            pulse.setRepeatCount(ValueAnimator.INFINITE);
            pulse.setRepeatMode(ValueAnimator.REVERSE);
            pulse.start();
        }, 500);
        breathe = ObjectAnimator.ofFloat(icon, "translationY", 0f, -px(3));
        breathe.setDuration(1600);
        breathe.setRepeatCount(ValueAnimator.INFINITE);
        breathe.setRepeatMode(ValueAnimator.REVERSE);
        breathe.start();
    }

    private boolean onLeft() {
        return bubbleAt.x + px(32) < service.getResources().getDisplayMetrics().widthPixels / 2;
    }

    /** Menempel di tepi layar, bulat penuh dan tetap kelihatan. */
    private void snapToEdge() {
        int width = service.getResources().getDisplayMetrics().widthPixels;
        slideTo(onLeft() ? px(6) : width - px(70), 320);
    }

    private void slideTo(int target, long ms) {
        ValueAnimator slide = ValueAnimator.ofInt(bubbleAt.x, target);
        slide.setInterpolator(new OvershootInterpolator(1.2f));
        slide.setDuration(ms);
        slide.addUpdateListener(a -> {
            if (bubble == null) return;
            bubbleAt.x = (int) a.getAnimatedValue();
            windows.updateViewLayout(bubble, bubbleAt);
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
        row.setPadding(px(8), px(8), px(22), px(8));
        row.setBackground(shape(Color.WHITE, 999));
        row.setElevation(px(14));
        row.setContentDescription(label);
        ImageView icon = new ImageView(service);
        icon.setImageResource(iconRes);
        icon.setPadding(px(11), px(11), px(11), px(11));
        icon.setBackground(shape(accent, 999));
        row.addView(icon, new LinearLayout.LayoutParams(px(46), px(46)));
        TextView name = text(label, 15, INK);
        name.setTypeface(Typeface.DEFAULT_BOLD);
        LinearLayout.LayoutParams at = new LinearLayout.LayoutParams(-2, -2);
        at.leftMargin = px(12);
        row.addView(name, at);
        row.setOnClickListener(v -> onClick.run());
        return row;
    }

    private void openMenu() {
        boolean left = onLeft();
        boolean above = bubbleAt.y > px(260);

        // latar gelap halus; tap di mana saja untuk menutup
        scrim = new View(service);
        scrim.setBackgroundColor(0x66000000);
        scrim.setAlpha(0f);
        scrim.setOnClickListener(v -> closeMenu());
        WindowManager.LayoutParams sp = params(
                WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT,
                PASSIVE | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN);
        sp.x = 0;
        sp.y = 0;
        windows.addView(scrim, sp);
        scrim.animate().alpha(1f).setDuration(220).start();

        View chat = menuPill(R.drawable.ic_chat, "Chat ke Horus", BLUE, () -> {
            closeMenu();
            openChat();
        });
        View shot = menuPill(R.drawable.ic_camera, "Screenshot", INK, () -> {
            closeMenu();
            service.captureScreen();
        });
        View model = menuPill(R.drawable.ic_model, "Model · " + service.modelLabel(), 0xFF7C3AED, () -> {
            closeMenu();
            openModelPicker();
        });
        View[] items = {shot, model, chat}; // dari yang terdekat ke ikon
        int step = px(58) + px(10);
        for (int i = 0; i < items.length; i++) {
            View item = items[i];
            item.measure(View.MeasureSpec.UNSPECIFIED, View.MeasureSpec.UNSPECIFIED);
            int w = item.getMeasuredWidth();
            WindowManager.LayoutParams p = params(WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT, PASSIVE);
            p.x = left ? bubbleAt.x : bubbleAt.x + px(64) - w;
            p.y = above ? bubbleAt.y - px(12) - px(58) - i * step : bubbleAt.y + px(64) + px(12) + i * step;
            windows.addView(item, p);
            menuItems.add(item);
            item.setPivotX(left ? 0 : w);
            item.setPivotY(above ? px(58) : 0);
            item.setTranslationY(above ? px(36) : -px(36));
            item.setScaleX(0.6f);
            item.setScaleY(0.6f);
            item.setAlpha(0f);
            item.animate().translationY(0).scaleX(1f).scaleY(1f).alpha(1f)
                    .setStartDelay(70L * i).setDuration(340).setInterpolator(new OvershootInterpolator(1.6f)).start();
        }
        // ikon tetap di paling atas, sedikit memutar sebagai tanda aktif
        windows.removeView(bubble);
        windows.addView(bubble, bubbleAt);
        bubble.animate().rotation(12f).setDuration(220).start();
        autoCollapse = this::closeMenu;
        main.postDelayed(autoCollapse, 8000);
    }

    private JSONArray lastModelOptions;
    private boolean localArmed;

    /** Baris "Model di HP": unduh sekali (±547 MB), lalu jalan tanpa kunci dan tanpa internet. */
    private void localRow(LinearLayout list) {
        boolean ready = LocalModel.ready(service);
        boolean selected = "local".equals(service.model());
        String note;
        if (LocalModel.downloading) note = "Mengunduh " + LocalModel.percent + "%…";
        else if (ready) note = "Jalan di HP, tanpa kunci. Kecil, sering salah";
        else if (!LocalModel.error.isEmpty()) note = "Gagal: " + LocalModel.error;
        else note = "Qwen 0.5B · belum diunduh (±547 MB, pakai WiFi). Ketuk 2x";
        LinearLayout row = new LinearLayout(service);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(px(10), px(10), px(10), px(10));
        row.setBackground(shape(selected ? 0xFFEAF2FF : 0xFFF7F8FA, 16));
        row.setAlpha(ready || LocalModel.downloading ? 1f : 0.8f);
        row.addView(text(selected ? "◉" : "○", 18, selected ? BLUE : 0xFF9CA3AF));
        LinearLayout words = new LinearLayout(service);
        words.setOrientation(LinearLayout.VERTICAL);
        TextView name = text("Model di HP", 15, INK);
        name.setTypeface(Typeface.DEFAULT_BOLD);
        words.addView(name);
        words.addView(text(note, 12, 0xFF6B7280));
        LinearLayout.LayoutParams wordsAt = new LinearLayout.LayoutParams(0, -2, 1f);
        wordsAt.leftMargin = px(12);
        row.addView(words, wordsAt);
        row.setOnClickListener(v -> {
            if (LocalModel.downloading) {
                Toast.makeText(service, "Masih mengunduh " + LocalModel.percent + "%", Toast.LENGTH_SHORT).show();
                return;
            }
            if (ready) {
                service.setModel("local");
                Toast.makeText(service, "Model: Model di HP", Toast.LENGTH_SHORT).show();
                closeModelPicker();
                return;
            }
            if (!localArmed) {
                localArmed = true;
                Toast.makeText(service, "Ketuk lagi untuk mulai mengunduh ±547 MB (disarankan WiFi)", Toast.LENGTH_LONG).show();
                return;
            }
            localArmed = false;
            LocalModel.download(service, () -> list.post(() -> {
                if (modelPanel != null && lastModelOptions != null) modelRows(list, lastModelOptions);
            }));
            Toast.makeText(service, "Mulai mengunduh…", Toast.LENGTH_SHORT).show();
            modelRows(list, lastModelOptions);
        });
        row.setOnLongClickListener(v -> {
            if (!ready) return false;
            LocalModel.delete(service);
            if ("local".equals(service.model())) service.setModel("auto");
            Toast.makeText(service, "Model di HP dihapus", Toast.LENGTH_SHORT).show();
            if (lastModelOptions != null) modelRows(list, lastModelOptions);
            return true;
        });
        LinearLayout.LayoutParams at = new LinearLayout.LayoutParams(-1, -2);
        at.topMargin = px(8);
        list.addView(row, at);
    }

    private void modelRows(LinearLayout list, JSONArray options) {
        lastModelOptions = options;
        list.removeAllViews();
        String current = service.model();
        for (int i = 0; i < options.length(); i++) {
            JSONObject o = options.optJSONObject(i);
            if (o == null) continue;
            String id = o.optString("id");
            boolean enabled = o.optBoolean("enabled", true);
            boolean selected = id.equals(current);
            LinearLayout row = new LinearLayout(service);
            row.setGravity(Gravity.CENTER_VERTICAL);
            row.setPadding(px(10), px(10), px(10), px(10));
            row.setBackground(shape(selected ? 0xFFEAF2FF : 0xFFF7F8FA, 16));
            row.setAlpha(enabled ? 1f : 0.5f);
            TextView mark = text(selected ? "◉" : "○", 18, selected ? BLUE : 0xFF9CA3AF);
            row.addView(mark);
            LinearLayout words = new LinearLayout(service);
            words.setOrientation(LinearLayout.VERTICAL);
            TextView name = text(o.optString("label"), 15, INK);
            name.setTypeface(Typeface.DEFAULT_BOLD);
            words.addView(name);
            words.addView(text(o.optString("note"), 12, 0xFF6B7280));
            LinearLayout.LayoutParams wordsAt = new LinearLayout.LayoutParams(0, -2, 1f);
            wordsAt.leftMargin = px(12);
            row.addView(words, wordsAt);
            row.setOnClickListener(v -> {
                if (!enabled) {
                    Toast.makeText(service, o.optString("note"), Toast.LENGTH_LONG).show();
                    return;
                }
                service.setModel(id);
                Toast.makeText(service, "Model: " + service.modelLabel(), Toast.LENGTH_SHORT).show();
                closeModelPicker();
            });
            LinearLayout.LayoutParams at = new LinearLayout.LayoutParams(-1, -2);
            at.topMargin = px(8);
            list.addView(row, at);
        }
        localRow(list);
    }

    void openModelPicker() {
        closeModelPicker();
        LinearLayout card = new LinearLayout(service);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setPadding(px(16), px(14), px(16), px(16));
        GradientDrawable white = shape(Color.WHITE, 26);
        white.setStroke(px(1), 0x1A000000);
        card.setBackground(white);
        card.setElevation(px(16));

        LinearLayout head = new LinearLayout(service);
        head.setGravity(Gravity.CENTER_VERTICAL);
        TextView title = text("Pilih model AI", 17, INK);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        head.addView(title, new LinearLayout.LayoutParams(0, -2, 1f));
        TextView close = text("✕", 18, 0xFF6B7280);
        close.setPadding(px(10), px(4), px(4), px(4));
        close.setContentDescription("Tutup");
        close.setOnClickListener(v -> closeModelPicker());
        head.addView(close);
        card.addView(head);

        LinearLayout list = new LinearLayout(service);
        list.setOrientation(LinearLayout.VERTICAL);
        card.addView(list, new LinearLayout.LayoutParams(-1, -2));

        JSONArray fallback = new JSONArray();
        try {
            fallback.put(new JSONObject().put("id", "auto").put("label", "Otomatis").put("note", "Gemini kalau aktif, cadangan model gratis"));
            fallback.put(new JSONObject().put("id", "gemini-flash").put("label", "Gemini Flash").put("note", "Cepat dan hemat"));
            fallback.put(new JSONObject().put("id", "gemini-pro").put("label", "Gemini Pro").put("note", "Lebih pintar, lebih lambat"));
            fallback.put(new JSONObject().put("id", "opencode-free").put("label", "Model gratis").put("note", "Gratis, sering kena batas"));
        } catch (Exception ignored) {
        }
        modelRows(list, fallback);
        service.fetchModels(options -> {
            if (modelPanel != null) modelRows(list, options);
        });

        // kunci Gemini diisi di sini, disimpan di HP ini saja
        LinearLayout keyRow = new LinearLayout(service);
        keyRow.setGravity(Gravity.CENTER_VERTICAL);
        keyRow.setPadding(px(12), px(10), px(12), px(10));
        keyRow.setBackground(shape(0xFFF3EEFF, 16));
        LinearLayout keyWords = new LinearLayout(service);
        keyWords.setOrientation(LinearLayout.VERTICAL);
        TextView keyTitle = text("Kunci API Gemini", 14, INK);
        keyTitle.setTypeface(Typeface.DEFAULT_BOLD);
        keyWords.addView(keyTitle);
        String saved = service.maskedKey();
        keyWords.addView(text(saved.isEmpty() ? "Belum diisi · tap untuk mengisi" : "Tersimpan " + saved + " · tap untuk mengganti", 12, 0xFF6B7280));
        keyRow.addView(keyWords, new LinearLayout.LayoutParams(0, -2, 1f));
        TextView keyIcon = text("🔑", 18, INK);
        keyRow.addView(keyIcon);
        keyRow.setOnClickListener(v -> {
            closeModelPicker();
            askGeminiKey();
        });
        LinearLayout.LayoutParams keyAt = new LinearLayout.LayoutParams(-1, -2);
        keyAt.topMargin = px(12);
        card.addView(keyRow, keyAt);

        int width = service.getResources().getDisplayMetrics().widthPixels;
        WindowManager.LayoutParams p = params(width - px(32), WindowManager.LayoutParams.WRAP_CONTENT, PASSIVE);
        p.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
        p.y = px(28);
        modelPanel = card;
        windows.addView(card, p);
        card.setTranslationY(px(60));
        card.setAlpha(0f);
        card.animate().translationY(0).alpha(1f).setDuration(260).setInterpolator(new OvershootInterpolator(1.1f)).start();
    }

    private void askGeminiKey() {
        EditText input = new EditText(service);
        input.setHint("Tempel kunci di sini");
        input.setSingleLine(true);
        input.setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD);
        LinearLayout box = new LinearLayout(service);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(px(20), px(8), px(20), 0);
        TextView help = text("Buat kunci gratis di aistudio.google.com/apikey lalu tempel di sini. Kunci disimpan di HP ini dan dikirim ke server Horus lewat HTTPS hanya saat Horus bekerja. Isi layar yang dikirim ke Gemini bisa dipakai Google untuk meningkatkan produknya di jalur gratis.", 12, 0xFF6B7280);
        box.addView(help);
        box.addView(input, new LinearLayout.LayoutParams(-1, -2));
        AlertDialog.Builder builder = new AlertDialog.Builder(service, android.R.style.Theme_DeviceDefault_Light_Dialog_Alert)
                .setTitle("Kunci API Gemini")
                .setView(box)
                .setNegativeButton("Batal", null)
                .setPositiveButton("Simpan & tes", (d, w) -> {
                    String key = input.getText().toString().trim();
                    if (key.isEmpty()) {
                        flash("Kunci kosong");
                        return;
                    }
                    service.setGeminiKey(key);
                    flash("Menguji kunci…");
                    service.checkKey((ok, message) -> {
                        if (!ok) service.setGeminiKey("");
                        flash(ok ? "✓ " + message : "✕ " + message);
                        openModelPicker();
                    });
                });
        if (!service.geminiKey().isEmpty()) {
            builder.setNeutralButton("Hapus kunci", (d, w) -> {
                service.setGeminiKey("");
                flash("Kunci dihapus");
                openModelPicker();
            });
        }
        AlertDialog dialog = builder.create();
        dialog.getWindow().setType(WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY);
        dialog.show();
    }

    void closeModelPicker() {
        if (modelPanel != null) {
            try {
                windows.removeView(modelPanel);
            } catch (Exception ignored) {
            }
            modelPanel = null;
        }
    }

    private void closeMenu() {
        if (autoCollapse != null) main.removeCallbacks(autoCollapse);
        for (View v : menuItems) {
            try {
                windows.removeView(v);
            } catch (Exception ignored) {
            }
        }
        menuItems.clear();
        if (scrim != null) {
            try {
                windows.removeView(scrim);
            } catch (Exception ignored) {
            }
            scrim = null;
        }
        if (bubble != null) bubble.animate().rotation(0f).setDuration(180).start();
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

        LinearLayout head = new LinearLayout(service);
        head.setGravity(Gravity.CENTER_VERTICAL);
        TextView title = text("Horus", 17, INK);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        head.addView(title, new LinearLayout.LayoutParams(0, -2, 1));
        Switch control = new Switch(service);
        control.setText("Gerak ");
        control.setTextColor(INK);
        control.setChecked(service.isControlEnabled());
        control.setOnCheckedChangeListener((v, on) -> {
            service.setControlEnabled(on);
            flash(on ? "Kendali layar ON" : "Kendali layar OFF: Horus cuma membaca");
        });
        head.addView(control);
        TextView gear = text("  ⚙  ", 19, 0xFF6B7280);
        gear.setContentDescription("Alamat server");
        gear.setOnClickListener(v -> askServer());
        head.addView(gear);
        TextView close = text("✕", 19, 0xFF6B7280);
        close.setPadding(px(6), px(4), px(4), px(4));
        close.setContentDescription("Tutup");
        close.setOnClickListener(v -> closePanel());
        head.addView(close);
        box.addView(head);

        chatScroll = new ScrollView(service);
        chatList = new LinearLayout(service);
        chatList.setOrientation(LinearLayout.VERTICAL);
        chatList.setPadding(0, px(8), 0, px(8));
        chatScroll.addView(chatList);
        box.addView(chatScroll, new LinearLayout.LayoutParams(-1, px(230)));

        if (working) box.addView(pill("■  Berhenti", 0xFFFEE2E2, 0xFFB91C1C, () -> {
            service.stopTask();
            addMessage(false, "Berhenti.");
            closePanel();
            openChat();
        }));

        LinearLayout row = new LinearLayout(service);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(0, px(8), 0, 0);
        EditText input = new EditText(service);
        input.setHint("Suruh Horus apa?");
        input.setTextColor(INK);
        input.setHintTextColor(0xFF9CA3AF);
        input.setTextSize(15);
        input.setMaxLines(3);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        input.setContentDescription("Perintah untuk Horus");
        input.setBackground(shape(0xFFF1F3F6, 22));
        input.setPadding(px(16), px(10), px(16), px(10));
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
                service.getResources().getDisplayMetrics().widthPixels - px(20),
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL);
        p.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
        p.y = px(12);
        p.softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE;
        panel = box;
        windows.addView(panel, p);
        pop(box);
        status(false);
        refreshMessages();
    }

    void closePanel() {
        if (panel != null) windows.removeView(panel);
        panel = null;
        chatList = null;
        status(working);
    }

    private void askServer() {
        closePanel();
        EditText input = new EditText(service);
        input.setText(service.server());
        AlertDialog dialog = new AlertDialog.Builder(service, android.R.style.Theme_DeviceDefault_Light_Dialog_Alert)
                .setTitle("Alamat server Horus")
                .setView(input)
                .setNegativeButton("Batal", null)
                .setPositiveButton("Simpan", (d, w) -> {
                    String url = input.getText().toString().trim();
                    if (url.startsWith("https://") || url.startsWith("http://")) service.setServer(url);
                    else flash("Alamat harus diawali https://");
                })
                .create();
        dialog.getWindow().setType(WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY);
        dialog.show();
    }

    void addMessage(boolean fromOwner, String value) {
        messages.add(new Object[] {fromOwner ? 0 : 1, value, "", 0, Boolean.FALSE});
        while (messages.size() > 80) messages.remove(0);
        refreshMessages();
    }

    /** Baris langkah seperti di app utama: judul singkat, bisa dibuka untuk rincian. */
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
        box.setBackground(shape(0xFFF1F3F6, 16));
        LinearLayout head = new LinearLayout(service);
        head.setGravity(Gravity.CENTER_VERTICAL);
        TextView mark = text(state == 0 ? "●" : state == 1 ? "✓" : "✕", 13,
                state == 0 ? BLUE : state == 1 ? 0xFF16A34A : 0xFFDC2626);
        mark.setTypeface(Typeface.DEFAULT_BOLD);
        head.addView(mark);
        TextView title = text((String) m[1], 13, INK);
        title.setMaxWidth(service.getResources().getDisplayMetrics().widthPixels - px(120));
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
            TextView more = text(detail, 12, 0xFF6B7280);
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
        for (Object[] m : messages) {
            int kind = (Integer) m[0];
            LinearLayout.LayoutParams at = new LinearLayout.LayoutParams(-2, -2);
            at.topMargin = px(6);
            if (kind == 2) {
                chatList.addView(stepRow(m), at);
                continue;
            }
            boolean own = kind == 0;
            TextView v = text((String) m[1], 14, own ? Color.WHITE : INK);
            v.setBackground(shape(own ? BLUE : 0xFFF1F3F6, 18));
            v.setPadding(px(13), px(8), px(13), px(8));
            v.setMaxWidth(service.getResources().getDisplayMetrics().widthPixels - px(90));
            at.gravity = own ? Gravity.END : Gravity.START;
            chatList.addView(v, at);
        }
        chatScroll.post(() -> {
            if (chatScroll != null) chatScroll.fullScroll(View.FOCUS_DOWN);
        });
    }

    // ---------- status saat bekerja ----------
    void setWorking(boolean on, String label) {
        working = on;
        if (bubble == null) return;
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
        // layar tetap menyala selama agent bekerja
        bubble.setKeepScreenOn(on);
        status(on && panel == null && confirmBox == null);
        if (on && statusText != null && !label.isEmpty()) statusText.setText(label);
    }

    private void status(boolean show) {
        if (!show) {
            if (status != null) windows.removeView(status);
            status = null;
            statusText = null;
            return;
        }
        if (status != null) return;
        status = new LinearLayout(service);
        status.setGravity(Gravity.CENTER_VERTICAL);
        status.setPadding(px(16), px(8), px(8), px(8));
        status.setBackground(shape(0xF2111827, 999));
        statusText = text("Sedang bekerja", 13, Color.WHITE);
        statusText.setMaxLines(2);
        statusText.setMaxWidth(px(230));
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
        p.y = px(36);
        windows.addView(status, p);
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
        row.addView(pill("Jangan", 0xFFF1F3F6, INK, () -> finishConfirm(false)));
        LinearLayout.LayoutParams at = new LinearLayout.LayoutParams(-2, -2);
        at.leftMargin = px(10);
        row.addView(pill("Ya, lanjut", BLUE, Color.WHITE, () -> finishConfirm(true)), at);
        box.addView(row);
        WindowManager.LayoutParams p = params(
                service.getResources().getDisplayMetrics().widthPixels - px(40), WindowManager.LayoutParams.WRAP_CONTENT, PASSIVE);
        p.gravity = Gravity.CENTER;
        confirmBox = box;
        windows.addView(box, p);
        pop(box);
    }

    private void finishConfirm(boolean yes) {
        Consumer<Boolean> answer = confirmAnswer;
        dismissConfirm();
        status(working);
        if (answer != null) answer.accept(yes);
    }

    void dismissConfirm() {
        if (confirmBox != null) windows.removeView(confirmBox);
        confirmBox = null;
        confirmAnswer = null;
    }

    // ---------- lain-lain ----------
    /** Lingkaran biru di tempat yang disentuh agent. */
    void showTouch(int x, int y) {
        main.post(() -> {
            View dot = new View(service);
            GradientDrawable circle = shape(0x552F7BF6, 999);
            circle.setStroke(px(2), BLUE);
            dot.setBackground(circle);
            int size = px(44);
            WindowManager.LayoutParams p = params(size, size, PASSIVE | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN);
            p.x = x - size / 2;
            p.y = y - size / 2;
            windows.addView(dot, p);
            dot.setScaleX(0.3f);
            dot.setScaleY(0.3f);
            dot.animate().scaleX(1.25f).scaleY(1.25f).alpha(0f).setDuration(550).withEndAction(() -> windows.removeView(dot)).start();
        });
    }

    void setHidden(boolean hidden) {
        if (bubble != null) bubble.setVisibility(hidden ? View.INVISIBLE : View.VISIBLE);
        if (hidden) {
            closeMenu();
            closePanel();
            status(false);
        } else {
            status(working);
        }
    }

    void flash(String message) {
        Toast.makeText(service, message, Toast.LENGTH_SHORT).show();
    }

    void destroy() {
        setWorking(false, "");
        closeMenu();
        closeModelPicker();
        closePanel();
        dismissConfirm();
        if (breathe != null) breathe.cancel();
        if (bubble != null) windows.removeView(bubble);
        bubble = null;
    }
}
