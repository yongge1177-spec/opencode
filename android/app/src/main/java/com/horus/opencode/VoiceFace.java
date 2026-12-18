package com.horus.opencode;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Shader;
import android.view.View;

import java.util.Random;

/**
 * Wajah asisten suara: pil biru-ungu dengan mata dan mulut yang hidup.
 * Diam = mengantuk, mendengar = mata melebar dan mulut mengikuti volume suara,
 * berpikir = mata menoleh kiri-kanan, bicara = mulut membuka-menutup dan kepala bergoyang.
 */
final class VoiceFace extends View {
    static final int IDLE = 0, LISTENING = 1, THINKING = 2, SPEAKING = 3;

    private static final int BLUE = 0xFF2F7BF6;
    private static final int VIOLET = 0xFF7C3AED;
    private static final int INK = 0xFF111827;

    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path mouth = new Path();
    private final RectF outer = new RectF();
    private final RectF inner = new RectF();
    private final RectF tmp = new RectF();
    private final Random rnd = new Random();
    private final long t0 = System.currentTimeMillis();

    private Shader shader;
    private int state = IDLE;
    private float level, shownLevel;
    private float lookX, lookY, open = 0.45f, mouthM, mouthSm = 0.2f, mouthW = 1f, bob, phase;
    private long last, blinkStart = -1, nextBlink = 1500;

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
        long now = System.currentTimeMillis() - t0;
        float dt = last == 0 ? 0.016f : Math.min(0.05f, (now - last) / 1000f);
        last = now;
        float t = now / 1000f;
        float h = getHeight();
        float fh = outer.height();
        float fw = outer.width();
        float cx = outer.centerX();
        float cy = outer.centerY();

        // target tiap keadaan
        float tLookX = 0, tLookY = 0, tOpen = 1f, tM = 0f, tSm = 0.2f, tW = 1f, tBob = 0f;
        switch (state) {
            case LISTENING:
                tLookY = -0.04f;
                tOpen = 1.12f;
                tM = 0.16f + 0.7f * shownLevel;
                tSm = 0.04f;
                tW = 0.5f + 0.3f * shownLevel;
                break;
            case THINKING:
                tLookX = (float) Math.sin(t * 2.0) * 0.1f;
                tLookY = -0.03f;
                tOpen = 0.95f;
                tSm = 0.015f;
                tW = 0.6f;
                tBob = (float) Math.sin(t * 2.0) * 0.012f;
                break;
            case SPEAKING:
                phase += dt * (10f + 4f * (float) Math.sin(t * 1.3));
                float a = Math.abs((float) Math.sin(phase));
                float b = 0.55f + 0.45f * Math.abs((float) Math.sin(phase * 0.43f + 1f));
                tM = 0.08f + 0.92f * a * b;
                tSm = 0.14f;
                tW = 0.8f + 0.25f * b;
                tBob = (float) Math.sin(t * 4.6) * 0.014f;
                break;
            default:
                tOpen = 0.42f;
                tBob = (float) Math.sin(t * 1.2) * 0.01f;
        }
        float k = 1f - (float) Math.exp(-dt * 12f);
        lookX += (tLookX - lookX) * k;
        lookY += (tLookY - lookY) * k;
        open += (tOpen - open) * k;
        mouthM += (tM - mouthM) * (1f - (float) Math.exp(-dt * 22f));
        mouthSm += (tSm - mouthSm) * k;
        mouthW += (tW - mouthW) * k;
        bob += (tBob - bob) * k;
        shownLevel += (level - shownLevel) * (1f - (float) Math.exp(-dt * 18f));
        level = Math.max(0f, level - dt * 1.6f);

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
        float eyeW = fh * 0.15f;
        float eyeH = Math.max(fh * 0.035f, fh * 0.24f * open * blink);
        float ey = cy - fh * 0.06f + lookY * fh;
        for (int side = -1; side <= 1; side += 2) {
            float x = cx + side * ex + lookX * fw * 0.5f;
            paint.setColor(INK);
            tmp.set(x - eyeW / 2f, ey - eyeH / 2f, x + eyeW / 2f, ey + eyeH / 2f);
            c.drawOval(tmp, paint);
            if (eyeH > fh * 0.12f) {
                paint.setColor(0xFFFFFFFF);
                c.drawCircle(x - eyeW * 0.18f, ey - eyeH * 0.22f, eyeW * 0.18f, paint);
            }
        }

        // pipi
        if (state == SPEAKING || state == LISTENING) {
            paint.setColor(0x33F472B6);
            for (int side = -1; side <= 1; side += 2) {
                c.drawCircle(cx + side * ex * 1.95f, cy + fh * 0.13f, fh * 0.07f, paint);
            }
        }

        // mulut: bibir atas melengkung (senyum), bibir bawah turun sesuai bukaan
        float y0 = cy + fh * 0.15f;
        float hw = fh * 0.13f * mouthW;
        float cu = fh * mouthSm * 2f;
        float cl = cu + fh * 0.34f * mouthM;
        mouth.reset();
        mouth.moveTo(cx - hw, y0);
        mouth.quadTo(cx, y0 + cu, cx + hw, y0);
        mouth.quadTo(cx, y0 + cl, cx - hw, y0);
        mouth.close();
        paint.setColor(INK);
        paint.setStyle(Paint.Style.FILL_AND_STROKE);
        paint.setStrokeWidth(fh * 0.045f);
        paint.setStrokeJoin(Paint.Join.ROUND);
        paint.setStrokeCap(Paint.Cap.ROUND);
        c.drawPath(mouth, paint);
        paint.setStyle(Paint.Style.FILL);
        c.restore();

        postInvalidateOnAnimation();
    }
}
