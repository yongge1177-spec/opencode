package com.horus.opencode;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Shader;
import android.view.View;

import java.util.ArrayDeque;
import java.util.Locale;
import java.util.Random;

/**
 * Wajah asisten suara: pil biru-ungu dengan mata dan mulut yang hidup.
 * Keadaan: diam (mengantuk), mendengar (mulut mengikuti volume), berpikir (mata menoleh), bicara (mulut mengikuti kata).
 * Ekspresi (senang, semangat, kaget, sedih, penasaran, fokus, kedip, cinta) menimpa mata dan mulut sebentar.
 */
final class VoiceFace extends View {
    static final int IDLE = 0, LISTENING = 1, THINKING = 2, SPEAKING = 3;
    static final int NEUTRAL = 0, HAPPY = 1, EXCITED = 2, SURPRISED = 3, SAD = 4, CURIOUS = 5, FOCUSED = 6, WINK = 7, LOVE = 8;

    private static final int BLUE = 0xFF2F7BF6;
    private static final int VIOLET = 0xFF7C3AED;
    private static final int INK = 0xFF111827;
    private static final int PINK = 0xFFEC4899;

    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path path = new Path();
    private final RectF outer = new RectF();
    private final RectF inner = new RectF();
    private final RectF tmp = new RectF();
    private final Random rnd = new Random();
    private final long t0 = System.currentTimeMillis();
    private final ArrayDeque<float[]> visemes = new ArrayDeque<>(); // {bukaan, lebar, durasi ms}

    private Shader shader;
    private int state = IDLE;
    private int expr = NEUTRAL;
    private long exprUntil;
    private float pop;
    private float level, shownLevel;
    private float lookX, lookY, open = 0.45f, mouthM, mouthSm = 0.2f, mouthW = 1f, bob, tilt, phase;
    private float eyeBoost = 1f, cheek;
    private float[] vis;
    private long visEnd, lastVisAt;
    private long last, blinkStart = -1, nextBlink = 1500, nextGlance = 2500;
    private float glanceX, glanceY;

    VoiceFace(Context context) {
        super(context);
    }

    void setState(int next) {
        state = next;
        invalidate();
    }

    /** Volume suara 0..1 (dari mikrofon). */
    void setLevel(float value) {
        level = Math.max(level, Math.max(0f, Math.min(1f, value)));
    }

    static int emotionOf(String name) {
        if (name == null) return NEUTRAL;
        switch (name.toLowerCase(Locale.ROOT).trim()) {
            case "happy": return HAPPY;
            case "excited": return EXCITED;
            case "surprised": return SURPRISED;
            case "sad": return SAD;
            case "curious": case "confused": return CURIOUS;
            case "focused": case "thinking": return FOCUSED;
            case "wink": return WINK;
            case "love": return LOVE;
            default: return NEUTRAL;
        }
    }

    /** Pasang ekspresi selama ms milidetik (0 = sampai diganti). */
    void express(int emotion, long ms) {
        if (emotion != expr) pop = 1f;
        expr = emotion;
        exprUntil = emotion == NEUTRAL || ms <= 0 ? 0 : System.currentTimeMillis() + ms;
        invalidate();
    }

    /** Gerakan mulut untuk satu kata: deretan vokal menjadi bentuk mulut berurutan. */
    void speakWord(String word, float rate) {
        if (word == null) return;
        float dur = 92f / Math.max(0.6f, rate);
        String w = word.toLowerCase(Locale.ROOT);
        for (int i = 0; i < w.length() && visemes.size() < 40; i++) {
            char ch = w.charAt(i);
            switch (ch) {
                case 'a': visemes.add(new float[] {0.95f, 1.1f, dur}); break;
                case 'e': visemes.add(new float[] {0.6f, 1.3f, dur}); break;
                case 'i': visemes.add(new float[] {0.38f, 1.4f, dur * 0.9f}); break;
                case 'o': visemes.add(new float[] {0.8f, 0.7f, dur}); break;
                case 'u': visemes.add(new float[] {0.5f, 0.6f, dur}); break;
                case 'b': case 'm': case 'p': visemes.add(new float[] {0.02f, 1f, dur * 0.6f}); break;
                default: break;
            }
        }
        lastVisAt = System.currentTimeMillis();
    }

    @Override
    protected void onSizeChanged(int w, int h, int ow, int oh) {
        float fw = w * 0.92f;
        float fh = Math.min(h * 0.86f, fw * 0.5f);
        outer.set((w - fw) / 2f, (h - fh) / 2f, (w + fw) / 2f, (h + fh) / 2f);
        float pad = fh * 0.09f;
        inner.set(outer.left + pad, outer.top + pad, outer.right - pad, outer.bottom - pad);
        shader = new LinearGradient(outer.left, outer.top, outer.right, outer.bottom, BLUE, VIOLET, Shader.TileMode.CLAMP);
    }

    @Override
    protected void onDraw(Canvas c) {
        if (shader == null || getWidth() <= 0) return;
        long abs = System.currentTimeMillis();
        long now = abs - t0;
        float dt = last == 0 ? 0.016f : Math.min(0.05f, (now - last) / 1000f);
        last = now;
        float t = now / 1000f;
        float h = getHeight();
        float fh = outer.height();
        float fw = outer.width();
        float cx = outer.centerX();
        float cy = outer.centerY();
        if (expr != NEUTRAL && exprUntil > 0 && abs > exprUntil) expr = NEUTRAL;

        // ---- target dasar menurut keadaan ----
        float tLookX = 0, tLookY = 0, tOpen = 1f, tM = 0f, tSm = 0.2f, tW = 1f, tBob = 0f, tTilt = 0f, tBoost = 1f, tCheek = 0f;
        switch (state) {
            case LISTENING:
                tLookY = -0.04f;
                tOpen = 1.12f;
                tM = 0.16f + 0.7f * shownLevel;
                tSm = 0.04f;
                tW = 0.5f + 0.3f * shownLevel;
                tCheek = 0.5f;
                break;
            case THINKING:
                tLookX = (float) Math.sin(t * 2.0) * 0.1f;
                tLookY = -0.03f;
                tOpen = 0.95f;
                tSm = 0.015f;
                tW = 0.6f;
                tBob = (float) Math.sin(t * 2.0) * 0.012f;
                tTilt = (float) Math.sin(t * 1.4) * 2.5f;
                break;
            case SPEAKING:
                if (vis == null || abs >= visEnd) {
                    vis = visemes.poll();
                    if (vis != null) visEnd = abs + (long) vis[2];
                }
                if (vis != null && abs < visEnd) {
                    tM = vis[0] * 0.95f;
                    tW = vis[1];
                } else if (abs - lastVisAt > 380) { // tidak ada data kata: gerak alami
                    phase += dt * (10f + 4f * (float) Math.sin(t * 1.3));
                    float a = Math.abs((float) Math.sin(phase));
                    float b = 0.55f + 0.45f * Math.abs((float) Math.sin(phase * 0.43f + 1f));
                    tM = 0.08f + 0.92f * a * b;
                    tW = 0.8f + 0.25f * b;
                } else {
                    tM = 0.06f; // jeda antar kata
                }
                tSm = 0.14f;
                tBob = (float) Math.sin(t * 4.6) * 0.014f;
                tTilt = (float) Math.sin(t * 2.3) * 2f;
                tCheek = 0.5f;
                break;
            default:
                tOpen = 0.42f;
                tBob = (float) Math.sin(t * 1.2) * 0.01f;
        }

        // lirikan acak supaya tidak kaku
        if (now >= nextGlance) {
            nextGlance = now + 1800 + rnd.nextInt(2600);
            glanceX = (rnd.nextFloat() - 0.5f) * 0.12f;
            glanceY = (rnd.nextFloat() - 0.5f) * 0.05f;
        }
        if (state != THINKING) {
            tLookX += glanceX;
            tLookY += glanceY;
        }

        // ---- ekspresi menimpa ----
        int eyeMode = 0; // 0 oval, 1 busur (senang), 2 hati
        boolean winkRight = false;
        float tilt2 = 0f; // kemiringan mata (sedih)
        float rightScale = 1f;
        switch (expr) {
            case HAPPY:
                eyeMode = 1;
                tSm = 0.28f;
                if (state != SPEAKING) { tM = 0.38f; tW = 1.15f; }
                tCheek = 1f;
                break;
            case EXCITED:
                tOpen = 1.25f;
                tBoost = 1.15f;
                tSm = 0.3f;
                if (state != SPEAKING) { tM = 0.55f; tW = 1.25f; }
                tBob = (float) Math.sin(t * 8f) * 0.03f;
                tCheek = 1f;
                break;
            case SURPRISED:
                tOpen = 1.4f;
                tBoost = 1.2f;
                tSm = 0f;
                if (state != SPEAKING) { tM = 0.6f; tW = 0.5f; }
                tLookY = -0.02f;
                break;
            case SAD:
                tOpen = 0.8f;
                tilt2 = 14f;
                tSm = -0.14f;
                if (state != SPEAKING) { tM = 0f; tW = 0.8f; }
                tLookY = 0.04f;
                tBob = (float) Math.sin(t * 1.5) * 0.01f;
                tTilt = -3f;
                break;
            case CURIOUS:
                rightScale = 1.28f;
                tTilt = 7f + (float) Math.sin(t * 1.6) * 2f;
                tSm = 0.05f;
                if (state != SPEAKING) { tM = 0.05f; tW = 0.6f; }
                tLookX = 0.07f;
                tLookY = -0.04f;
                break;
            case FOCUSED:
                tOpen = 0.62f;
                tSm = 0.02f;
                if (state != SPEAKING) { tM = 0f; tW = 0.6f; }
                tLookY = -0.02f;
                break;
            case WINK:
                winkRight = true;
                tSm = 0.28f;
                if (state != SPEAKING) { tM = 0.22f; tW = 1.1f; }
                tTilt = -4f;
                tCheek = 1f;
                break;
            case LOVE:
                eyeMode = 2;
                tSm = 0.3f;
                if (state != SPEAKING) { tM = 0.3f; tW = 1.1f; }
                tCheek = 1.4f;
                tBob = (float) Math.sin(t * 5f) * 0.02f;
                break;
            default:
                break;
        }

        float k = 1f - (float) Math.exp(-dt * 12f);
        lookX += (tLookX - lookX) * k;
        lookY += (tLookY - lookY) * k;
        open += (tOpen - open) * k;
        mouthM += (tM - mouthM) * (1f - (float) Math.exp(-dt * 24f));
        mouthSm += (tSm - mouthSm) * k;
        mouthW += (tW - mouthW) * (1f - (float) Math.exp(-dt * 16f));
        bob += (tBob - bob) * k;
        tilt += (tTilt - tilt) * k;
        eyeBoost += (tBoost - eyeBoost) * k;
        cheek += (tCheek - cheek) * k;
        shownLevel += (level - shownLevel) * (1f - (float) Math.exp(-dt * 18f));
        level = Math.max(0f, level - dt * 1.6f);
        pop = Math.max(0f, pop - dt * 3.2f);

        // cincin suara saat mendengar
        if (state == LISTENING) {
            paint.setShader(null);
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeWidth(fh * 0.035f);
            for (int i = 0; i < 2; i++) {
                float p = (t * 0.8f + i * 0.5f) % 1f;
                float grow = fh * (0.05f + 0.32f * p) + fh * 0.18f * shownLevel;
                paint.setColor(BLUE);
                paint.setAlpha((int) (255 * (1f - p) * (0.25f + 0.5f * shownLevel)));
                tmp.set(outer);
                tmp.inset(-grow, -grow);
                c.drawRoundRect(tmp, fh / 2f + grow, fh / 2f + grow, paint);
            }
            paint.setAlpha(255);
        }

        c.save();
        c.translate(0, bob * h);
        float sc = 1f + 0.07f * (float) Math.sin(pop * Math.PI);
        c.scale(sc, sc, cx, cy);
        c.rotate(tilt, cx, cy);

        // badan
        paint.setStyle(Paint.Style.FILL);
        paint.setShader(shader);
        c.drawRoundRect(outer, fh / 2f, fh / 2f, paint);
        paint.setShader(null);
        paint.setColor(0xFFFFFFFF);
        c.drawRoundRect(inner, inner.height() / 2f, inner.height() / 2f, paint);

        // mata (berkedip sesekali)
        float blink = 1f;
        if (blinkStart >= 0) {
            float p = (now - blinkStart) / 150f;
            if (p >= 1f) blinkStart = -1; else blink = 1f - 0.9f * (float) Math.sin(p * Math.PI);
        } else if (now >= nextBlink) {
            blinkStart = now;
            nextBlink = now + 2200 + rnd.nextInt(2600);
        }
        float ex = fw * 0.17f;
        float eyeW = fh * 0.15f * eyeBoost;
        float eyeH = Math.max(fh * 0.035f, fh * 0.24f * open * blink * eyeBoost);
        float ey = cy - fh * 0.06f + lookY * fh;
        for (int side = -1; side <= 1; side += 2) {
            float x = cx + side * ex + lookX * fw * 0.5f;
            float sx = side == 1 ? rightScale : 1f;
            boolean arc = eyeMode == 1 || (winkRight && side == 1);
            if (eyeMode == 2) {
                drawHeart(c, x, ey, eyeW * 1.35f);
            } else if (arc) {
                paint.setColor(INK);
                paint.setStyle(Paint.Style.STROKE);
                paint.setStrokeWidth(fh * 0.05f);
                paint.setStrokeCap(Paint.Cap.ROUND);
                tmp.set(x - eyeW * 0.75f, ey - eyeW * 0.3f, x + eyeW * 0.75f, ey + eyeW * 1.0f);
                c.drawArc(tmp, 200f, 140f, false, paint);
                paint.setStyle(Paint.Style.FILL);
            } else {
                c.save();
                if (tilt2 != 0f) c.rotate(side * tilt2, x, ey);
                paint.setColor(INK);
                tmp.set(x - eyeW * sx / 2f, ey - eyeH * sx / 2f, x + eyeW * sx / 2f, ey + eyeH * sx / 2f);
                c.drawOval(tmp, paint);
                if (eyeH > fh * 0.12f) {
                    paint.setColor(0xFFFFFFFF);
                    float hr = eyeW * (expr == EXCITED ? 0.26f : 0.18f);
                    c.drawCircle(x - eyeW * 0.18f, ey - eyeH * 0.22f, hr, paint);
                    if (expr == EXCITED || expr == SURPRISED) c.drawCircle(x + eyeW * 0.2f, ey + eyeH * 0.2f, hr * 0.5f, paint);
                }
                c.restore();
            }
        }

        // pipi
        if (cheek > 0.05f) {
            paint.setColor(0x33F472B6);
            paint.setAlpha((int) Math.min(120, 80 * cheek));
            for (int side = -1; side <= 1; side += 2) {
                c.drawCircle(cx + side * ex * 1.95f, cy + fh * 0.13f, fh * 0.07f * (0.8f + 0.3f * cheek), paint);
            }
            paint.setAlpha(255);
        }

        // mulut: bibir atas melengkung (senyum/cemberut), bibir bawah turun sesuai bukaan
        float y0 = cy + fh * 0.15f;
        float hw = fh * 0.13f * mouthW;
        float cu = fh * mouthSm * 2f;
        float depth = cu * 0.5f + fh * 0.17f * mouthM; // kedalaman bibir bawah
        float cl = depth / 0.75f;
        path.reset();
        path.moveTo(cx - hw, y0);
        path.quadTo(cx, y0 + cu, cx + hw, y0);
        path.cubicTo(cx + hw * 0.92f, y0 + cl, cx - hw * 0.92f, y0 + cl, cx - hw, y0); // mangkuk, bukan huruf V
        path.close();
        paint.setColor(INK);
        paint.setStyle(Paint.Style.FILL_AND_STROKE);
        paint.setStrokeWidth(fh * 0.045f);
        paint.setStrokeJoin(Paint.Join.ROUND);
        paint.setStrokeCap(Paint.Cap.ROUND);
        c.drawPath(path, paint);
        paint.setStyle(Paint.Style.FILL);
        if (mouthM > 0.4f && mouthSm >= 0f) { // lidah di mulut yang terbuka lebar, dipotong agar tetap di dalam mulut
            c.save();
            c.clipPath(path);
            paint.setColor(0xFFF87171);
            tmp.set(cx - hw * 0.5f, y0 + depth * 0.72f, cx + hw * 0.5f, y0 + depth * 1.35f);
            c.drawOval(tmp, paint);
            c.restore();
        }
        c.restore();

        postInvalidateOnAnimation();
    }

    private void drawHeart(Canvas c, float x, float y, float s) {
        paint.setColor(PINK);
        paint.setStyle(Paint.Style.FILL);
        c.drawCircle(x - s * 0.25f, y - s * 0.12f, s * 0.3f, paint);
        c.drawCircle(x + s * 0.25f, y - s * 0.12f, s * 0.3f, paint);
        path.reset();
        path.moveTo(x - s * 0.53f, y - s * 0.02f);
        path.lineTo(x, y + s * 0.6f);
        path.lineTo(x + s * 0.53f, y - s * 0.02f);
        path.close();
        c.drawPath(path, paint);
    }
}
