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
 * Wajah asisten suara hidup: pil merah-koral asimetris dengan 3 titik animasi di atas,
 * mata oval tebal, pipi, alis ekspresif, lirikan paralaks, kedipan ganda, dan sinkronisasi bibir kata.
 */
final class VoiceFace extends View {
    static final int IDLE = 0, LISTENING = 1, THINKING = 2, SPEAKING = 3;
    static final int NEUTRAL = 0, HAPPY = 1, EXCITED = 2, SURPRISED = 3, SAD = 4, CURIOUS = 5, FOCUSED = 6, WINK = 7, LOVE = 8, TRADING = 9;

    private static final int CORAL = 0xFFF94D3B;
    private static final int CORAL_DEEP = 0xFFE53D2C;
    private static final int INK = 0xFF0B0B0D;
    private static final int PINK = 0xFFF43F5E;
    private static final int TRADE_GREEN = 0xFF10B981;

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
    private float lookX, lookY, open = 1f, mouthM = 0.24f, mouthSm = 0.28f, mouthW = 1f, bob, tilt, phase;
    private float eyeBoost = 1f, cheek, faceShift, browLift, browTilt;
    private float[] vis;
    private long visEnd, lastVisAt;
    private long last, blinkStart = -1, nextBlink = 1500, nextGlance = 2200;
    private boolean doubleBlinkPending;
    private float glanceX, glanceY;
    private boolean idleLife;
    private long nextMoodAt = 2400;
    private int moodStep;
    private float dragTilt, dragTiltTarget, dragLookX, dragLookY;
    private float squash; // jelly squash/stretch pulse (+1 = stretch vertical, -1 = squash horizontal)
    private float sparkBurst; // 0..1 burst timer for tiny floating sparkles/hearts
    private int sparkColor = 0xFFFFE066;
    private boolean sparkHearts;
    private float breathGlow;
    private final float[][] sparks = new float[6][5]; // {xOff, yOff, vx, vy, phase}

    private static final int[] IDLE_MOODS = {
            NEUTRAL, HAPPY, NEUTRAL, CURIOUS, WINK, NEUTRAL, EXCITED, HAPPY, NEUTRAL, LOVE
    };

    VoiceFace(Context context) {
        super(context);
    }

    void setIdleLife(boolean enabled) {
        idleLife = enabled;
        if (enabled) {
            expr = NEUTRAL;
            exprUntil = 0;
            nextMoodAt = (System.currentTimeMillis() - t0) + 1800 + rnd.nextInt(1400);
        }
        invalidate();
    }

    void setDragMotion(float vx, float vy) {
        dragTiltTarget = Math.max(-18f, Math.min(18f, vx * 0.52f));
        dragLookX = Math.max(-0.26f, Math.min(0.26f, vx * 0.012f));
        dragLookY = Math.max(-0.18f, Math.min(0.18f, vy * 0.009f));
        invalidate();
    }

    void clearDragMotion() {
        dragTiltTarget = 0f;
        dragLookX = 0f;
        dragLookY = 0f;
    }

    void poke(int emotion) {
        pop = 1f;
        squash = 0.9f;
        express(emotion, 1900);
        triggerSparks(emotion == LOVE);
    }

    void landBounce(boolean onLeftEdge) {
        squash = -0.85f;
        pop = 0.7f;
        dragTilt = onLeftEdge ? -11f : 11f;
        dragTiltTarget = 0f;
        invalidate();
    }

    private void triggerSparks(boolean hearts) {
        sparkBurst = 1f;
        sparkHearts = hearts;
        sparkColor = hearts ? PINK : (expr == TRADING ? TRADE_GREEN : 0xFFFFD166);
        for (int i = 0; i < sparks.length; i++) {
            float angle = (float) (-Math.PI * 0.15 - (Math.PI * 0.7) * (i / (float) (sparks.length - 1))
                    + (rnd.nextFloat() - 0.5f) * 0.25f);
            float speed = 0.45f + rnd.nextFloat() * 0.45f;
            sparks[i][0] = (float) Math.cos(angle) * 0.2f;
            sparks[i][1] = (float) Math.sin(angle) * 0.15f;
            sparks[i][2] = (float) Math.cos(angle) * speed;
            sparks[i][3] = (float) Math.sin(angle) * speed - 0.25f;
            sparks[i][4] = rnd.nextFloat() * 6.28f;
        }
    }

    void setState(int next) {
        state = next;
        invalidate();
    }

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
            case "trading": return TRADING;
            default: return NEUTRAL;
        }
    }

    void express(int emotion, long ms) {
        if (emotion != expr) {
            pop = 1f;
            if (emotion == EXCITED || emotion == LOVE || emotion == WINK || emotion == HAPPY) {
                triggerSparks(emotion == LOVE);
            }
        }
        expr = emotion;
        exprUntil = emotion == NEUTRAL || ms <= 0 ? 0 : System.currentTimeMillis() + ms;
        invalidate();
    }

    void speakWord(String word, float rate) {
        if (word == null) return;
        float dur = 88f / Math.max(0.65f, rate);
        String w = word.toLowerCase(Locale.ROOT);
        for (int i = 0; i < w.length() && visemes.size() < 48; i++) {
            char ch = w.charAt(i);
            switch (ch) {
                case 'a': visemes.add(new float[] {0.96f, 1.12f, dur}); break;
                case 'e': visemes.add(new float[] {0.62f, 1.28f, dur}); break;
                case 'i': visemes.add(new float[] {0.36f, 1.36f, dur * 0.85f}); break;
                case 'o': visemes.add(new float[] {0.82f, 0.68f, dur}); break;
                case 'u': visemes.add(new float[] {0.52f, 0.58f, dur}); break;
                case 'b': case 'm': case 'p': visemes.add(new float[] {0.03f, 0.94f, dur * 0.62f}); break;
                case 'f': case 'v': visemes.add(new float[] {0.14f, 1.05f, dur * 0.55f}); break;
                default: break;
            }
        }
        lastVisAt = System.currentTimeMillis();
    }

    @Override
    protected void onSizeChanged(int w, int h, int ow, int oh) {
        float dotSpace = h * 0.2f;
        float fw = w * 0.84f;
        float fh = Math.min((h - dotSpace) * 0.8f, fw * 0.52f);
        float top = dotSpace + ((h - dotSpace) - fh) / 2f;
        outer.set((w - fw) / 2f, top, (w + fw) / 2f, top + fh);
        shader = new LinearGradient(outer.left, outer.top, outer.right, outer.bottom, CORAL, CORAL_DEEP, Shader.TileMode.CLAMP);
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

        // Siklus ekspresi hidup otomatis di ikon melayang saat diam
        if (idleLife && state == IDLE && now >= nextMoodAt && Math.abs(dragTiltTarget) < 1f) {
            int nextMood = IDLE_MOODS[moodStep % IDLE_MOODS.length];
            moodStep++;
            long hold = nextMood == NEUTRAL ? 2600 + rnd.nextInt(1800) : 1650 + rnd.nextInt(1100);
            nextMoodAt = now + hold;
            if (nextMood != expr) {
                expr = nextMood;
                exprUntil = 0;
                pop = nextMood == EXCITED || nextMood == LOVE ? 1f : 0.72f;
                squash = nextMood == EXCITED ? 0.65f : 0.3f;
                if (nextMood == EXCITED || nextMood == LOVE || nextMood == WINK) {
                    triggerSparks(nextMood == LOVE);
                }
            }
        }

        float tLookX = dragLookX, tLookY = dragLookY, tOpen = 1f, tM = 0.26f, tSm = 0.28f, tW = 1f;
        float tBob = (float) (Math.sin(t * 2.55) * 0.042 + Math.sin(t * 1.1) * 0.014);
        float tTilt = (float) Math.sin(t * 1.55) * 2.6f + dragTiltTarget;
        float tBoost = 1f, tCheek = 0.18f, tShift = dragLookX * 0.3f, tBrowLift = 0f, tBrowTilt = 0f;
        breathGlow = 0.5f + 0.5f * (float) Math.sin(t * 2.6);

        switch (state) {
            case LISTENING:
                tLookY = -0.04f;
                tOpen = 1.12f;
                tM = 0.18f + 0.74f * shownLevel;
                tSm = 0.1f;
                tW = 0.62f + 0.34f * shownLevel;
                tCheek = 0.48f;
                tBrowLift = 0.12f;
                tBob = (float) Math.sin(t * 3.4) * 0.02f - shownLevel * 0.025f;
                break;
            case THINKING:
                tLookX = (float) Math.sin(t * 2.5) * 0.14f;
                tLookY = -0.05f;
                tOpen = 0.92f;
                tM = 0.06f;
                tSm = 0.02f;
                tW = 0.64f;
                tBob = (float) Math.sin(t * 2.8) * 0.022f;
                tTilt = (float) Math.sin(t * 1.7) * 3.5f;
                tShift = (float) Math.sin(t * 2.5) * 0.035f;
                tBrowLift = 0.06f;
                tBrowTilt = -0.08f;
                break;
            case SPEAKING:
                if (vis == null || abs >= visEnd) {
                    vis = visemes.poll();
                    if (vis != null) visEnd = abs + (long) vis[2];
                }
                if (vis != null && abs < visEnd) {
                    tM = vis[0] * 0.98f;
                    tW = vis[1];
                } else if (abs - lastVisAt > 320) {
                    phase += dt * (11.5f + 3.8f * (float) Math.sin(t * 1.9));
                    float a = Math.abs((float) Math.sin(phase));
                    float b = 0.45f + 0.55f * Math.abs((float) Math.sin(phase * 0.41f + 0.7f));
                    tM = 0.1f + 0.88f * a * b;
                    tW = 0.78f + 0.34f * b;
                } else {
                    tM = 0.07f;
                    tW = 0.86f;
                }
                tSm = 0.22f;
                tBob = (float) Math.sin(t * 6.2) * 0.022f;
                tTilt = (float) Math.sin(t * 2.8) * 2.4f;
                tCheek = 0.4f;
                tShift = (float) Math.sin(t * 2.2) * 0.015f;
                break;
            default:
                break;
        }

        if (now >= nextGlance) {
            nextGlance = now + (idleLife ? 1100 + rnd.nextInt(1500) : 1600 + rnd.nextInt(2600));
            glanceX = (rnd.nextFloat() - 0.5f) * (idleLife ? 0.24f : 0.12f);
            glanceY = (rnd.nextFloat() - 0.5f) * (idleLife ? 0.14f : 0.06f);
        }
        if (state != THINKING) {
            tLookX += glanceX;
            tLookY += glanceY;
            tShift += glanceX * 0.28f;
        }

        int eyeMode = 0; // 0 oval, 1 arc, 2 heart
        boolean winkRight = false;
        float eyeTiltDeg = 0f;
        float rightScale = 1f;

        switch (expr) {
            case HAPPY:
                eyeMode = 1;
                tSm = 0.34f;
                if (state != SPEAKING) { tM = 0.46f; tW = 1.18f; }
                tCheek = 0.85f;
                tBob = (float) Math.sin(t * 4.2) * 0.026f;
                break;
            case EXCITED:
                tOpen = 1.18f;
                tBoost = 1.16f;
                tSm = 0.36f;
                if (state != SPEAKING) { tM = 0.66f; tW = 1.24f; }
                tBob = -Math.abs((float) Math.sin(t * 7.2)) * 0.05f;
                tTilt = (float) Math.sin(t * 5.2) * 3f;
                tCheek = 0.92f;
                tBrowLift = 0.2f;
                break;
            case SURPRISED:
                tOpen = 1.26f;
                tBoost = 1.18f;
                tSm = 0f;
                if (state != SPEAKING) { tM = 0.68f; tW = 0.52f; }
                tLookY = -0.03f;
                tBrowLift = 0.28f;
                break;
            case SAD:
                tOpen = 0.78f;
                eyeTiltDeg = 16f;
                tSm = -0.18f;
                if (state != SPEAKING) { tM = 0.08f; tW = 0.84f; }
                tLookY = 0.06f;
                tTilt = -3.8f;
                tCheek = 0f;
                tBrowTilt = 0.22f;
                tBrowLift = 0.05f;
                break;
            case CURIOUS:
                rightScale = 1.22f;
                tTilt = 7.5f + (float) Math.sin(t * 2f) * 1.8f;
                tSm = 0.08f;
                if (state != SPEAKING) { tM = 0.14f; tW = 0.66f; }
                tLookX = 0.08f;
                tLookY = -0.04f;
                tBrowLift = 0.14f;
                break;
            case FOCUSED:
                tOpen = 0.74f;
                tSm = 0.06f;
                if (state != SPEAKING) { tM = 0.06f; tW = 0.72f; }
                tBrowTilt = -0.14f;
                break;
            case WINK:
                winkRight = true;
                tSm = 0.34f;
                if (state != SPEAKING) { tM = 0.34f; tW = 1.12f; }
                tTilt = -4.5f;
                tCheek = 0.9f;
                break;
            case LOVE:
                eyeMode = 2;
                tSm = 0.34f;
                if (state != SPEAKING) { tM = 0.38f; tW = 1.12f; }
                tCheek = 1.15f;
                tBob = (float) Math.sin(t * 5.2) * 0.03f;
                break;
            case TRADING:
                tOpen = 0.82f;
                tLookX = (float) Math.sin(t * (state == THINKING ? 3.8 : 1.9)) * 0.12f;
                tSm = 0.18f;
                if (state != SPEAKING) { tM = 0.2f; tW = 0.92f; }
                tBrowTilt = -0.12f;
                tCheek = 0.12f;
                break;
            default:
                break;
        }

        float k = 1f - (float) Math.exp(-dt * 12f);
        lookX += (tLookX - lookX) * k;
        lookY += (tLookY - lookY) * k;
        open += (tOpen - open) * k;
        mouthM += (tM - mouthM) * (1f - (float) Math.exp(-dt * 26f));
        mouthSm += (tSm - mouthSm) * k;
        mouthW += (tW - mouthW) * (1f - (float) Math.exp(-dt * 18f));
        bob += (tBob - bob) * k;
        tilt += (tTilt - tilt) * k;
        eyeBoost += (tBoost - eyeBoost) * k;
        cheek += (tCheek - cheek) * k;
        faceShift += (tShift - faceShift) * k;
        browLift += (tBrowLift - browLift) * k;
        browTilt += (tBrowTilt - browTilt) * k;
        dragTilt += (dragTiltTarget - dragTilt) * (1f - (float) Math.exp(-dt * 14f));
        dragTiltTarget *= (float) Math.exp(-dt * 4.5f);
        squash *= (float) Math.exp(-dt * 6.5f);
        shownLevel += (level - shownLevel) * (1f - (float) Math.exp(-dt * 20f));
        level = Math.max(0f, level - dt * 1.8f);
        pop = Math.max(0f, pop - dt * 3.1f);
        if (sparkBurst > 0f) sparkBurst = Math.max(0f, sparkBurst - dt * 1.15f);

        // 3 titik antena koral animasi di atas kepala (selalu hidup & berirama)
        float dotY = Math.max(fh * 0.11f, outer.top - fh * 0.22f) + bob * h * 0.65f;
        float dotR = Math.max(3.6f, fh * 0.056f);
        float gap = dotR * 3.1f;
        paint.setShader(null);
        paint.setStyle(Paint.Style.FILL);
        for (int i = 0; i < 3; i++) {
            float dx = cx + (i - 1) * gap;
            float wave = (float) Math.sin(t * 3.8f - i * 0.9f) * 0.5f + 0.5f;
            float alpha = 0.45f + 0.55f * wave;
            float scale = 0.88f + 0.28f * wave;
            float hop = (wave - 0.5f) * dotR * 1.45f;
            if (state == THINKING || state == LISTENING) {
                wave = (float) Math.sin(t * 7.8f - i * 1.05f) * 0.5f + 0.5f;
                alpha = 0.25f + 0.75f * wave;
                scale = 0.84f + 0.42f * wave;
                hop = (scale - 1f) * dotR * 1.7f;
            } else if (state == SPEAKING) {
                wave = Math.abs((float) Math.sin(t * 10.5f + i * 1.1f));
                alpha = 0.4f + 0.6f * wave;
                scale = 0.88f + 0.32f * wave;
                hop = wave * dotR * 1.2f;
            }
            paint.setColor(expr == TRADING && i == 0 ? TRADE_GREEN : CORAL);
            paint.setAlpha((int) (255 * alpha));
            c.drawCircle(dx, dotY - hop, dotR * scale, paint);
        }
        paint.setAlpha(255);

        // partikel sparkle / hati kecil saat ganti ekspresi atau diketuk
        if (sparkBurst > 0.02f) {
            float progress = 1f - sparkBurst;
            for (int i = 0; i < sparks.length; i++) {
                float sx = cx + sparks[i][0] * fw + sparks[i][2] * fw * progress * 0.48f;
                float sy = cy + sparks[i][1] * fh + sparks[i][3] * fh * progress * 0.72f - fh * 0.15f;
                float sr = Math.max(2.5f, fh * 0.085f * (float) Math.sin(progress * Math.PI));
                paint.setColor(sparkColor);
                paint.setAlpha((int) (240 * (1f - progress * progress)));
                if (sparkHearts) {
                    drawHeart(c, sx, sy, sr * 1.2f);
                } else {
                    c.save();
                    c.translate(sx, sy);
                    c.rotate(progress * 110f + sparks[i][4] * 30f);
                    path.reset();
                    path.moveTo(0, -sr);
                    path.lineTo(sr * 0.28f, -sr * 0.28f);
                    path.lineTo(sr, 0);
                    path.lineTo(sr * 0.28f, sr * 0.28f);
                    path.lineTo(0, sr);
                    path.lineTo(-sr * 0.28f, sr * 0.28f);
                    path.lineTo(-sr, 0);
                    path.lineTo(-sr * 0.28f, -sr * 0.28f);
                    path.close();
                    c.drawPath(path, paint);
                    c.restore();
                }
            }
            paint.setAlpha(255);
        }

        // cincin suara koral saat mendengar
        if (state == LISTENING) {
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeWidth(fh * 0.032f);
            for (int i = 0; i < 2; i++) {
                float p = (t * 0.9f + i * 0.5f) % 1f;
                float grow = fh * (0.04f + 0.26f * p) + fh * 0.14f * shownLevel;
                paint.setColor(CORAL);
                paint.setAlpha((int) (255 * (1f - p) * (0.28f + 0.45f * shownLevel)));
                tmp.set(outer);
                tmp.inset(-grow, -grow);
                c.drawRoundRect(tmp, fh / 2f + grow, fh / 2f + grow, paint);
            }
            paint.setAlpha(255);
        }

        // aura napas lembut di belakang ikon melayang
        if (idleLife && state == IDLE) {
            paint.setStyle(Paint.Style.FILL);
            float halo = fh * (0.04f + 0.055f * breathGlow);
            paint.setColor(expr == TRADING ? TRADE_GREEN : CORAL);
            paint.setAlpha((int) (26 + 30 * breathGlow));
            tmp.set(outer);
            tmp.offset(0, bob * h);
            tmp.inset(-halo, -halo);
            c.drawRoundRect(tmp, fh / 2f + halo, fh / 2f + halo, paint);
            paint.setAlpha(255);
        }

        c.save();
        c.translate(0, bob * h);
        float popWave = (float) Math.sin(pop * Math.PI);
        float breath = idleLife ? (float) Math.sin(t * 2.55) * 0.028f : 0f;
        float jelly = (float) Math.sin(t * 18f) * squash * 0.085f;
        float scX = 1f + 0.065f * popWave - breath * 0.65f - jelly + (state == SPEAKING ? mouthM * 0.02f : 0f);
        float scY = 1f + 0.08f * popWave + breath + jelly - (state == SPEAKING ? mouthM * 0.016f : 0f);
        c.scale(scX, scY, cx, cy);
        c.rotate(tilt + dragTilt * 0.45f, cx, cy);

        // badan kapsul merah-koral + kilap halus
        paint.setStyle(Paint.Style.FILL);
        paint.setShader(shader);
        c.drawRoundRect(outer, fh / 2f, fh / 2f, paint);
        paint.setShader(null);
        paint.setColor(0x38FFFFFF);
        tmp.set(outer.left + fh * 0.14f, outer.top + fh * 0.08f, outer.right - fh * 0.22f, outer.top + fh * 0.24f);
        c.drawRoundRect(tmp, fh * 0.08f, fh * 0.08f, paint);

        // wajah putih asimetris (pinggiran koral kiri lebih tebal seperti referensi)
        float borderRight = fh * 0.088f;
        float borderY = fh * 0.088f;
        float borderLeft = fh * 0.34f;
        float shiftPx = faceShift * fw;
        inner.set(
                outer.left + borderLeft + shiftPx,
                outer.top + borderY,
                outer.right - borderRight + shiftPx * 0.55f,
                outer.bottom - borderY);
        paint.setColor(0xFFFFFFFF);
        c.drawRoundRect(inner, inner.height() / 2f, inner.height() / 2f, paint);

        float fcx = inner.centerX();
        float fcy = inner.centerY();
        float inW = inner.width();

        // pipi
        if (cheek > 0.06f) {
            paint.setColor(0xFFFF7686);
            paint.setAlpha((int) Math.min(115, 92 * cheek));
            for (int side = -1; side <= 1; side += 2) {
                float px = fcx + side * inW * 0.34f + lookX * fw * 0.14f;
                float py = fcy + fh * 0.12f + lookY * fh * 0.15f;
                tmp.set(px - fh * 0.11f, py - fh * 0.06f, px + fh * 0.11f, py + fh * 0.06f);
                c.drawOval(tmp, paint);
            }
            paint.setAlpha(255);
        }

        // mata berkedip alami + kedip ganda
        float blink = 1f;
        if (blinkStart >= 0) {
            float p = (now - blinkStart) / 145f;
            if (p >= 1f) {
                blinkStart = -1;
                if (doubleBlinkPending) {
                    doubleBlinkPending = false;
                    nextBlink = now + 110;
                }
            } else {
                blink = 1f - 0.93f * (float) Math.sin(p * Math.PI);
            }
        } else if (now >= nextBlink) {
            blinkStart = now;
            doubleBlinkPending = rnd.nextFloat() < 0.22f;
            nextBlink = now + 2100 + rnd.nextInt(2900);
        }

        float eyeOffsetX = inW * 0.245f;
        float eyeBaseW = fh * 0.185f * eyeBoost;
        float eyeBaseH = Math.max(fh * 0.042f, fh * 0.29f * open * blink * eyeBoost);
        float eyeBaseY = fcy - fh * 0.02f + lookY * fh * 0.42f;

        for (int side = -1; side <= 1; side += 2) {
            float ex = fcx + side * eyeOffsetX + lookX * inW * 0.3f;
            float sc = side == 1 ? rightScale : 1f;
            boolean arc = eyeMode == 1 || (winkRight && side == 1);

            if (Math.abs(browLift) > 0.04f || Math.abs(browTilt) > 0.05f) {
                c.save();
                c.translate(ex, eyeBaseY - eyeBaseH * sc * 0.62f - browLift * fh * 0.14f);
                c.rotate(side * browTilt * 52f);
                paint.setColor(INK);
                paint.setStyle(Paint.Style.STROKE);
                paint.setStrokeWidth(Math.max(3f, fh * 0.042f));
                paint.setStrokeCap(Paint.Cap.ROUND);
                c.drawLine(-eyeBaseW * 0.48f, 0, eyeBaseW * 0.48f, 0, paint);
                paint.setStyle(Paint.Style.FILL);
                c.restore();
            }

            if (eyeMode == 2) {
                drawHeart(c, ex, eyeBaseY, eyeBaseW * 1.25f);
            } else if (arc) {
                paint.setColor(INK);
                paint.setStyle(Paint.Style.STROKE);
                paint.setStrokeWidth(Math.max(4f, fh * 0.068f));
                paint.setStrokeCap(Paint.Cap.ROUND);
                float r = eyeBaseW * 0.56f;
                tmp.set(ex - r, eyeBaseY + eyeBaseW * 0.28f - r, ex + r, eyeBaseY + eyeBaseW * 0.28f + r);
                c.drawArc(tmp, 205f, 130f, false, paint);
                paint.setStyle(Paint.Style.FILL);
            } else {
                c.save();
                c.translate(ex, eyeBaseY);
                if (eyeTiltDeg != 0f) c.rotate(side * eyeTiltDeg);
                paint.setColor(INK);
                float ew = eyeBaseW * sc;
                float eh = eyeBaseH * sc;
                tmp.set(-ew / 2f, -eh / 2f, ew / 2f, eh / 2f);
                c.drawRoundRect(tmp, Math.min(ew, eh) / 2f, Math.min(ew, eh) / 2f, paint);
                if (eh > fh * 0.1f) {
                    paint.setColor(0xFFFFFFFF);
                    float hr = ew * (expr == EXCITED || expr == SURPRISED ? 0.22f : 0.16f);
                    c.drawCircle(-ew * 0.17f + lookX * ew * 0.2f, -eh * 0.2f + lookY * eh * 0.15f, hr, paint);
                    if (expr == EXCITED || expr == SURPRISED || idleLife) {
                        c.drawCircle(ew * 0.16f, eh * 0.19f, hr * 0.48f, paint);
                    }
                }
                c.restore();
            }
        }

        // mulut mangkuk koral-ekspresif + lidah
        float mx = fcx + lookX * inW * 0.24f;
        float my = fcy + fh * 0.085f + lookY * fh * 0.18f;
        float hw = fh * 0.125f * mouthW;
        float cu = fh * mouthSm * 0.28f;
        float depth = Math.max(fh * 0.02f, fh * 0.2f * mouthM + (mouthSm > 0 ? fh * 0.06f * mouthSm : 0));

        if (mouthSm < -0.05f && mouthM < 0.2f) {
            path.reset();
            path.moveTo(mx - hw * 0.85f, my + fh * 0.06f);
            path.quadTo(mx, my - fh * 0.08f, mx + hw * 0.85f, my + fh * 0.06f);
            paint.setColor(INK);
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeWidth(Math.max(4f, fh * 0.058f));
            paint.setStrokeCap(Paint.Cap.ROUND);
            c.drawPath(path, paint);
            paint.setStyle(Paint.Style.FILL);
        } else {
            path.reset();
            path.moveTo(mx - hw, my);
            path.quadTo(mx, my + cu, mx + hw, my);
            path.cubicTo(mx + hw * 0.86f, my + depth * 1.25f, mx - hw * 0.86f, my + depth * 1.25f, mx - hw, my);
            path.close();
            paint.setColor(INK);
            paint.setStyle(Paint.Style.FILL_AND_STROKE);
            paint.setStrokeWidth(fh * 0.032f);
            paint.setStrokeJoin(Paint.Join.ROUND);
            paint.setStrokeCap(Paint.Cap.ROUND);
            c.drawPath(path, paint);
            paint.setStyle(Paint.Style.FILL);
            if (mouthM > 0.36f && mouthSm >= 0f) {
                c.save();
                c.clipPath(path);
                paint.setColor(0xFFFF6B6B);
                tmp.set(mx - hw * 0.56f, my + depth * 0.44f, mx + hw * 0.56f, my + depth * 1.4f);
                c.drawOval(tmp, paint);
                c.restore();
            }
        }

        if (expr == TRADING) {
            paint.setColor(TRADE_GREEN);
            paint.setAlpha((int) (255 * (0.65f + 0.35f * (float) Math.sin(t * 5.2f))));
            c.drawCircle(inner.right - fh * 0.16f, inner.top + fh * 0.16f, Math.max(4f, fh * 0.042f), paint);
            paint.setAlpha(255);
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
