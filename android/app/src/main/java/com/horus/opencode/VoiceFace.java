package com.horus.opencode;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.view.View;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Random;

/**
 * Karakter asisten Horus: makhluk oranye yang lentur (squash and stretch), punya antena, tangan, kaki, alis,
 * mata, mulut dan pipi. Semua gerak memakai pegas supaya halus dan memantul seperti hidup.
 * Keadaan (diam, mendengar, berpikir, bicara) dan ekspresi (senang, semangat, kaget, sedih, penasaran, fokus,
 * kedip, cinta) mengatur pose, tangan, alis, mata, mulut, dan partikel (hati, bintang, z, tanda tanya).
 */
final class VoiceFace extends View {
    static final int IDLE = 0, LISTENING = 1, THINKING = 2, SPEAKING = 3;
    static final int NEUTRAL = 0, HAPPY = 1, EXCITED = 2, SURPRISED = 3, SAD = 4, CURIOUS = 5, FOCUSED = 6, WINK = 7, LOVE = 8;

    private static final int INK = 0xFF2B1608;
    private static final int ORANGE_DARK = 0xFFE05A00;
    private static final int ORANGE_ARM = 0xFFF2760A;
    private static final int PINK = 0xFFFF5C8A;

    /** Pegas: x = posisi, v = kecepatan, ditarik ke target. */
    private static final class Spring {
        float x, v, target;
        final float k, d;

        Spring(float k, float d) {
            this.k = k;
            this.d = d;
        }

        void step(float dt) {
            int n = 3;
            float h = dt / n;
            for (int i = 0; i < n; i++) {
                v += (k * (target - x) - d * v) * h;
                x += v * h;
            }
        }
    }

    private static final class Particle {
        int kind; // 0 hati, 1 bintang, 2 z, 3 ?, 4 !, 5 keringat
        float x, y, vx, vy, life, max, size;
    }

    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path path = new Path();
    private final Path body = new Path();
    private final RectF tmp = new RectF();
    private final Random rnd = new Random();
    private final long t0 = System.currentTimeMillis();
    private final ArrayDeque<float[]> visemes = new ArrayDeque<>(); // {bukaan, lebar, durasi ms}
    private final List<Particle> particles = new ArrayList<>();
    private final float[] bx = new float[14];
    private final float[] by = new float[14];

    private final Spring hop = new Spring(170f, 9f);     // + = turun, satuan S
    private final Spring tilt = new Spring(90f, 9f);     // derajat
    private final Spring armL = new Spring(130f, 8f);    // derajat dari lurus ke bawah
    private final Spring armR = new Spring(130f, 8f);
    private final Spring ant = new Spring(70f, 3.2f);    // ujung antena, derajat
    private final Spring jelly = new Spring(120f, 4f);   // getaran badan
    private final Spring lookX = new Spring(70f, 11f);
    private final Spring lookY = new Spring(70f, 11f);

    private Shader bodyShader;
    private int state = IDLE;
    private int prevState = IDLE;
    private int expr = NEUTRAL;
    private long exprUntil;
    private boolean grabbed;
    private float level, shownLevel;
    private float open = 0.45f, mouthM, mouthSm = 0.2f, mouthW = 1f, eyeBoost = 1f, cheek, grabLift;
    private float browLiftL, browLiftR, browAngL, browAngR;
    private float[] vis;
    private long visEnd, lastVisAt, idleSince;
    private long last, blinkStart = -1, nextBlink = 1500, nextGlance = 2500, nextHop = 4000, nextZ, nextSpark;
    private float glanceX, glanceY, phase, beatSide = 1f;

    VoiceFace(Context context) {
        super(context);
        paint.setTypeface(Typeface.DEFAULT_BOLD);
    }

    void setState(int next) {
        if (next == IDLE && state != IDLE) idleSince = System.currentTimeMillis();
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
        if (emotion != expr) {
            hop.v -= emotion == NEUTRAL ? 0.4f : 1.1f;
            jelly.v += 7f;
            if (emotion == SURPRISED) spawn(4, 0.62f, 0.2f);
            if (emotion == CURIOUS) spawn(3, 0.66f, 0.2f);
        }
        expr = emotion;
        exprUntil = emotion == NEUTRAL || ms <= 0 ? 0 : System.currentTimeMillis() + ms;
        invalidate();
    }

    /** Dipegang dan digeser pemilik. */
    void setGrabbed(boolean on) {
        if (grabbed && !on) {
            hop.v -= 1.5f;
            jelly.v += 9f;
        }
        grabbed = on;
        invalidate();
    }

    /** Disentuh: melompat kecil. */
    void poke() {
        hop.v -= 1.3f;
        jelly.v += 8f;
        armL.v += 260f;
        armR.v += 260f;
        spawn(1, 0.5f, 0.3f);
        invalidate();
    }

    /** Gerakan mulut dan gestur tangan untuk satu kata. */
    void speakWord(String word, float rate) {
        if (word == null) return;
        float dur = 92f / Math.max(0.6f, rate);
        String w = word.toLowerCase(Locale.ROOT);
        for (int i = 0; i < w.length() && visemes.size() < 40; i++) {
            switch (w.charAt(i)) {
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
        // gestur: tangan bergantian, kepala mengangguk, lompat kecil di kata panjang
        beatSide = -beatSide;
        (beatSide > 0 ? armR : armL).v += 330f;
        tilt.v += beatSide * 26f;
        if (w.length() >= 4) hop.v -= 0.55f;
    }

    private void spawn(int kind, float x, float y) {
        if (particles.size() > 14) return;
        Particle p = new Particle();
        p.kind = kind;
        p.x = x;
        p.y = y;
        p.vx = (rnd.nextFloat() - 0.5f) * 0.1f;
        p.vy = kind == 5 ? 0.03f : -0.1f - rnd.nextFloat() * 0.06f;
        p.max = p.life = kind == 4 || kind == 3 ? 1.3f : 1.6f;
        p.size = 0.05f + rnd.nextFloat() * 0.03f;
        particles.add(p);
    }

    @Override
    protected void onSizeChanged(int w, int h, int ow, int oh) {
        float s = Math.min(w, h);
        float cy = 0.59f * s;
        float ry = 0.27f * s;
        bodyShader = new LinearGradient(0, cy - ry, 0, cy + ry, new int[] {0xFFFFC95A, 0xFFFF9A2E, 0xFFFF6A13}, new float[] {0f, 0.5f, 1f}, Shader.TileMode.CLAMP);
    }

    @Override
    protected void onDraw(Canvas c) {
        if (bodyShader == null || getWidth() <= 0) return;
        long abs = System.currentTimeMillis();
        long now = abs - t0;
        float dt = last == 0 ? 0.016f : Math.min(0.033f, (now - last) / 1000f);
        last = now;
        float t = now / 1000f;
        float s = Math.min(getWidth(), getHeight());
        float cx = getWidth() / 2f;
        float ground = 0.9f * s;
        float rx = 0.30f * s;
        float ry = 0.27f * s;
        float cy = 0.59f * s;
        float F = 0.6f * s; // ukuran acuan wajah
        if (expr != NEUTRAL && exprUntil > 0 && abs > exprUntil) expr = NEUTRAL;

        // ================= target gerak =================
        float tOpen = 1f, tM = 0f, tSm = 0.2f, tW = 1f, tBoost = 1f, tCheek = 0f;
        float tLookX = 0, tLookY = 0, tTilt = 0;
        float aL = 10f + 4f * (float) Math.sin(t * 1.7f), aR = 10f + 4f * (float) Math.sin(t * 1.7f + 1.5f);
        float bLiftL = 0, bLiftR = 0, bAngL = 0, bAngR = 0;
        switch (state) {
            case LISTENING:
                tLookY = -0.3f;
                tOpen = 1.12f;
                tM = 0.16f + 0.7f * shownLevel;
                tSm = 0.04f;
                tW = 0.5f + 0.3f * shownLevel;
                tTilt = 5f + 3f * (float) Math.sin(t * 1.5);
                tCheek = 0.5f;
                aL = aR = 28f + 18f * shownLevel;
                bLiftL = bLiftR = -0.02f;
                break;
            case THINKING:
                tLookX = (float) Math.sin(t * 1.8) * 0.9f;
                tLookY = -0.35f;
                tOpen = 0.95f;
                tSm = 0.015f;
                tW = 0.6f;
                tTilt = (float) Math.sin(t * 1.6) * 7f;
                aR = 148f + 4f * (float) Math.sin(t * 3f); // tangan ke dagu
                bAngL = 12f;
                bAngR = -12f;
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
                    if (abs > nextHop - 3200 && rnd.nextInt(60) == 0) {
                        beatSide = -beatSide;
                        (beatSide > 0 ? armR : armL).v += 300f;
                    }
                } else {
                    tM = 0.06f; // jeda antar kata
                }
                tSm = 0.14f;
                tTilt = (float) Math.sin(t * 2.3) * 3f;
                tCheek = 0.5f;
                aL += 14f;
                aR += 14f;
                break;
            default:
                tOpen = 0.45f;
                tTilt = (float) Math.sin(t * 1.1) * 2.5f;
                aL = aR = 6f;
                bLiftL = bLiftR = 0.012f;
                if (abs - idleSince > 3500 && abs > nextZ) { // mengantuk: z melayang
                    nextZ = abs + 1700;
                    spawn(2, 0.68f, 0.3f);
                }
        }

        // lirikan acak
        if (now >= nextGlance) {
            nextGlance = now + 1500 + rnd.nextInt(2600);
            glanceX = (rnd.nextFloat() - 0.5f) * 1.2f;
            glanceY = (rnd.nextFloat() - 0.5f) * 0.5f;
        }
        if (state != THINKING) {
            tLookX += glanceX;
            tLookY += glanceY;
        }
        // lompat kecil sesekali saat diam supaya tidak membeku
        if (state == IDLE && abs > nextHop) {
            nextHop = abs + 4500 + rnd.nextInt(4000);
            if (abs - idleSince < 3500) hop.v -= 0.6f;
        }

        // ================= ekspresi =================
        int eyeMode = 0; // 0 oval, 1 busur senang, 2 hati
        boolean winkRight = false;
        float tilt2 = 0f, rightScale = 1f, bodyDroop = 0f;
        switch (expr) {
            case HAPPY:
                eyeMode = 1;
                tSm = 0.28f;
                if (state != SPEAKING) { tM = 0.38f; tW = 1.15f; }
                tCheek = 1f;
                aR = 128f + 26f * (float) Math.sin(t * 9f); // melambai
                bLiftL = bLiftR = -0.035f;
                break;
            case EXCITED:
                tOpen = 1.25f;
                tBoost = 1.15f;
                tSm = 0.3f;
                if (state != SPEAKING) { tM = 0.55f; tW = 1.25f; }
                tCheek = 1f;
                aL = 140f + 16f * (float) Math.sin(t * 10f);
                aR = 140f + 16f * (float) Math.sin(t * 10f + 1.6f);
                bLiftL = bLiftR = -0.055f;
                if (abs > nextSpark) {
                    nextSpark = abs + 320;
                    hop.v -= 1.1f;
                    spawn(1, 0.3f + rnd.nextFloat() * 0.4f, 0.28f);
                }
                break;
            case SURPRISED:
                tOpen = 1.4f;
                tBoost = 1.2f;
                tSm = 0f;
                if (state != SPEAKING) { tM = 0.6f; tW = 0.5f; }
                aL = aR = 105f;
                bLiftL = bLiftR = -0.075f;
                break;
            case SAD:
                tOpen = 0.8f;
                tilt2 = 14f;
                tSm = -0.14f;
                if (state != SPEAKING) { tM = 0f; tW = 0.8f; }
                tLookY = 0.5f;
                tTilt = -6f;
                aL = aR = 2f;
                bLiftL = bLiftR = -0.01f;
                bAngL = -16f;
                bAngR = 16f;
                bodyDroop = 0.05f;
                break;
            case CURIOUS:
                rightScale = 1.28f;
                tTilt = 8f + 2f * (float) Math.sin(t * 1.6);
                tSm = 0.05f;
                if (state != SPEAKING) { tM = 0.05f; tW = 0.6f; }
                tLookX = 0.8f;
                tLookY = -0.4f;
                aR = 122f + 6f * (float) Math.sin(t * 4f);
                bLiftL = 0.01f;
                bLiftR = -0.06f;
                bAngL = 6f;
                bAngR = -8f;
                break;
            case FOCUSED:
                tOpen = 0.62f;
                tSm = 0.02f;
                if (state != SPEAKING) { tM = 0f; tW = 0.6f; }
                tLookY = -0.2f;
                bLiftL = bLiftR = 0.01f;
                bAngL = 14f;
                bAngR = -14f;
                break;
            case WINK:
                winkRight = true;
                tSm = 0.28f;
                if (state != SPEAKING) { tM = 0.22f; tW = 1.1f; }
                tTilt = -5f;
                tCheek = 1f;
                aR = 132f;
                bLiftR = -0.04f;
                break;
            case LOVE:
                eyeMode = 2;
                tSm = 0.3f;
                if (state != SPEAKING) { tM = 0.3f; tW = 1.1f; }
                tCheek = 1.4f;
                aL = aR = 118f + 8f * (float) Math.sin(t * 5f);
                bLiftL = bLiftR = -0.03f;
                if (abs > nextSpark) {
                    nextSpark = abs + 380;
                    spawn(0, 0.3f + rnd.nextFloat() * 0.4f, 0.3f);
                }
                break;
            default:
                break;
        }
        if (grabbed) { // diangkat: kaget, tangan naik, kaki menggantung
            tOpen = 1.3f;
            tBoost = 1.1f;
            tM = 0.5f;
            tW = 0.6f;
            tSm = 0f;
            aL = aR = 150f + 10f * (float) Math.sin(t * 8f);
            tTilt = 10f * (float) Math.sin(t * 5f);
            bLiftL = bLiftR = -0.06f;
        }
        if (state == THINKING && prevState != THINKING) spawn(5, 0.66f, 0.3f);
        prevState = state;

        // ================= fisika =================
        lookX.target = tLookX;
        lookY.target = tLookY;
        tilt.target = tTilt;
        armL.target = aL;
        armR.target = aR;
        float prevTilt = tilt.x;
        hop.step(dt);
        tilt.step(dt);
        armL.step(dt);
        armR.step(dt);
        lookX.step(dt);
        lookY.step(dt);
        jelly.target = 0;
        jelly.step(dt);
        ant.v += (-tilt.v * 3f - hop.v * 90f) * dt;
        ant.step(dt);
        float k = 1f - (float) Math.exp(-dt * 12f);
        open += (tOpen - open) * k;
        mouthM += (tM - mouthM) * (1f - (float) Math.exp(-dt * 24f));
        mouthSm += (tSm - mouthSm) * k;
        mouthW += (tW - mouthW) * (1f - (float) Math.exp(-dt * 16f));
        eyeBoost += (tBoost - eyeBoost) * k;
        cheek += (tCheek - cheek) * k;
        browLiftL += (bLiftL - browLiftL) * k;
        browLiftR += (bLiftR - browLiftR) * k;
        browAngL += (bAngL - browAngL) * k;
        browAngR += (bAngR - browAngR) * k;
        grabLift += ((grabbed ? 0.07f : 0f) - grabLift) * k;
        shownLevel += (level - shownLevel) * (1f - (float) Math.exp(-dt * 18f));
        level = Math.max(0f, level - dt * 1.6f);
        if (Math.abs(tilt.x - prevTilt) > 40f) tilt.x = prevTilt; // jaga-jaga

        // ================= gambar =================
        float up = Math.max(0f, -hop.x) + grabLift;        // tinggi dari tanah
        float down = Math.max(0f, hop.x);                  // menekuk saat mendarat
        float breathe = (float) Math.sin(t * 2.2) * 0.012f + shownLevel * 0.05f;
        float sx = 1f + down * 2.6f - up * 0.9f + breathe;
        float sy = 1f - down * 2.8f + up * 1.2f - breathe - bodyDroop;
        sx = Math.max(0.78f, Math.min(1.25f, sx));
        sy = Math.max(0.78f, Math.min(1.25f, sy));

        // bayangan di tanah
        paint.setShader(null);
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(0x33000000);
        float shw = rx * (0.85f - up * 2.2f) * sx;
        tmp.set(cx - shw, ground - 0.012f * s, cx + shw, ground + 0.022f * s);
        c.drawOval(tmp, paint);

        // cincin suara saat mendengar
        if (state == LISTENING) {
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeWidth(0.015f * s);
            for (int i = 0; i < 2; i++) {
                float p = (t * 0.8f + i * 0.5f) % 1f;
                float grow = s * (0.03f + 0.12f * p) + s * 0.05f * shownLevel;
                paint.setColor(0xFFFF9A2E);
                paint.setAlpha((int) (255 * (1f - p) * (0.3f + 0.5f * shownLevel)));
                tmp.set(cx - rx - grow, cy - ry - grow, cx + rx + grow, cy + ry + grow);
                c.drawOval(tmp, paint);
            }
            paint.setAlpha(255);
            paint.setStyle(Paint.Style.FILL);
        }

        c.save();
        c.translate(0, -up * s);
        c.scale(sx, sy, cx, ground);
        c.rotate(tilt.x, cx, ground);

        // antena (di belakang badan)
        float baseY = cy - ry + 0.02f * s;
        float antLen = 0.17f * s;
        double aRad = Math.toRadians(ant.x + tilt.x * 0.3f);
        float tipX = cx + (float) Math.sin(aRad) * antLen;
        float tipY = baseY - (float) Math.cos(aRad) * antLen;
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(0.026f * s);
        paint.setStrokeCap(Paint.Cap.ROUND);
        paint.setColor(ORANGE_DARK);
        path.reset();
        path.moveTo(cx, baseY);
        path.quadTo(cx + (tipX - cx) * 0.2f - 0.02f * s, (baseY + tipY) / 2f, tipX, tipY);
        c.drawPath(path, paint);
        paint.setStyle(Paint.Style.FILL);
        float glow = state == THINKING || state == LISTENING ? 0.5f + 0.5f * (float) Math.sin(t * 6f) : 0.25f;
        paint.setColor(0xFFFFE08A);
        c.drawCircle(tipX, tipY, 0.045f * s * (1f + 0.25f * glow), paint);
        paint.setColor(0x66FFFFFF);
        c.drawCircle(tipX - 0.012f * s, tipY - 0.012f * s, 0.014f * s, paint);

        // kaki
        paint.setColor(ORANGE_DARK);
        for (int side = -1; side <= 1; side += 2) {
            tmp.set(cx + side * 0.13f * s - 0.055f * s, cy + ry - 0.02f * s, cx + side * 0.13f * s + 0.055f * s, cy + ry + 0.045f * s + (grabbed ? 0.03f * s : 0f));
            c.drawOval(tmp, paint);
        }

        // tangan (di depan badan, dari bahu)
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(0.075f * s);
        paint.setColor(ORANGE_ARM);
        float shoulderY = cy + ry * 0.12f;
        for (int side = -1; side <= 1; side += 2) {
            float ang = (float) Math.toRadians(Math.max(-20f, Math.min(175f, (side < 0 ? armL.x : armR.x))));
            float sxp = cx + side * rx * 0.9f;
            float hx = sxp + side * (float) Math.sin(ang) * 0.17f * s;
            float hy = shoulderY + (float) Math.cos(ang) * 0.17f * s;
            c.drawLine(sxp, shoulderY, hx, hy, paint);
        }
        paint.setStyle(Paint.Style.FILL);

        // badan: gumpalan lentur
        float jel = Math.min(1.5f, Math.abs(jelly.x) * 0.25f + Math.abs(jelly.v) * 0.02f);
        int n = bx.length;
        for (int i = 0; i < n; i++) {
            double a = Math.PI * 2 * i / n - Math.PI / 2;
            float r = 1f + 0.018f * (float) Math.sin(3 * a + t * 2.1) + 0.012f * (float) Math.sin(5 * a - t * 1.3)
                    + jel * 0.05f * (float) Math.sin(4 * a + t * 14f);
            bx[i] = cx + (float) Math.cos(a) * rx * r;
            by[i] = cy + (float) Math.sin(a) * ry * r;
        }
        body.reset();
        body.moveTo((bx[n - 1] + bx[0]) / 2f, (by[n - 1] + by[0]) / 2f);
        for (int i = 0; i < n; i++) {
            int j = (i + 1) % n;
            body.quadTo(bx[i], by[i], (bx[i] + bx[j]) / 2f, (by[i] + by[j]) / 2f);
        }
        body.close();
        paint.setShader(bodyShader);
        c.drawPath(body, paint);
        paint.setShader(null);
        paint.setColor(0x33FFFFFF); // kilau
        tmp.set(cx - rx * 0.62f, cy - ry * 0.78f, cx - rx * 0.05f, cy - ry * 0.38f);
        c.drawOval(tmp, paint);

        // wajah: bergeser sedikit mengikuti arah lihat (efek 3D)
        float offX = lookX.x * 0.035f * s;
        float offY = lookY.x * 0.02f * s;
        float fx = cx + offX;
        float ey = cy - 0.045f * s + offY;
        float ex = 0.115f * s;

        // alis
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(0.022f * s);
        paint.setStrokeCap(Paint.Cap.ROUND);
        paint.setColor(INK);
        for (int side = -1; side <= 1; side += 2) {
            float lift = side < 0 ? browLiftL : browLiftR;
            float ang = side < 0 ? browAngL : browAngR;
            float bx0 = fx + side * ex;
            float by0 = ey - 0.115f * s + lift * s;
            c.save();
            c.rotate(ang, bx0, by0);
            c.drawLine(bx0 - 0.04f * s, by0, bx0 + 0.04f * s, by0, paint);
            c.restore();
        }
        paint.setStyle(Paint.Style.FILL);

        // mata (berkedip sesekali)
        float blink = 1f;
        if (blinkStart >= 0) {
            float p = (now - blinkStart) / 150f;
            if (p >= 1f) blinkStart = -1; else blink = 1f - 0.9f * (float) Math.sin(p * Math.PI);
        } else if (now >= nextBlink) {
            blinkStart = now;
            nextBlink = now + 2000 + rnd.nextInt(2800);
        }
        float eyeW = F * 0.15f * eyeBoost;
        float eyeH = Math.max(F * 0.035f, F * 0.24f * open * blink * eyeBoost);
        for (int side = -1; side <= 1; side += 2) {
            float x = fx + side * ex + lookX.x * 0.012f * s;
            float sc = side == 1 ? rightScale : 1f;
            boolean arc = eyeMode == 1 || (winkRight && side == 1);
            if (eyeMode == 2) {
                drawHeart(c, x, ey, eyeW * 1.35f);
            } else if (arc) {
                paint.setColor(INK);
                paint.setStyle(Paint.Style.STROKE);
                paint.setStrokeWidth(F * 0.05f);
                paint.setStrokeCap(Paint.Cap.ROUND);
                tmp.set(x - eyeW * 0.75f, ey - eyeW * 0.3f, x + eyeW * 0.75f, ey + eyeW * 1.0f);
                c.drawArc(tmp, 200f, 140f, false, paint);
                paint.setStyle(Paint.Style.FILL);
            } else {
                c.save();
                if (tilt2 != 0f) c.rotate(side * tilt2, x, ey);
                paint.setColor(INK);
                tmp.set(x - eyeW * sc / 2f, ey - eyeH * sc / 2f, x + eyeW * sc / 2f, ey + eyeH * sc / 2f);
                c.drawOval(tmp, paint);
                if (eyeH > F * 0.12f) {
                    paint.setColor(0xFFFFFFFF);
                    float hr = eyeW * (expr == EXCITED ? 0.26f : 0.2f);
                    c.drawCircle(x - eyeW * 0.18f, ey - eyeH * 0.22f, hr, paint);
                    if (expr == EXCITED || expr == SURPRISED || grabbed) c.drawCircle(x + eyeW * 0.2f, ey + eyeH * 0.2f, hr * 0.5f, paint);
                }
                c.restore();
            }
        }

        // pipi
        if (cheek > 0.05f) {
            paint.setColor(0xFFFF6B6B);
            paint.setAlpha((int) Math.min(130, 85 * cheek));
            for (int side = -1; side <= 1; side += 2) {
                c.drawCircle(fx + side * ex * 1.75f, cy + 0.07f * s, 0.045f * s * (0.8f + 0.3f * cheek), paint);
            }
            paint.setAlpha(255);
        }

        // mulut: bibir atas melengkung, bibir bawah mangkuk sesuai bukaan
        float y0 = cy + 0.095f * s + offY * 0.5f;
        float hw = F * 0.13f * mouthW;
        float cu = F * mouthSm * 2f;
        float depth = cu * 0.5f + F * 0.17f * mouthM * (0.55f + 0.45f * Math.min(1f, mouthW));
        float cl = depth / 0.75f;
        path.reset();
        path.moveTo(fx - hw, y0);
        path.quadTo(fx, y0 + cu, fx + hw, y0);
        path.cubicTo(fx + hw * 0.92f, y0 + cl, fx - hw * 0.92f, y0 + cl, fx - hw, y0);
        path.close();
        paint.setColor(0xFF3A1208);
        paint.setStyle(Paint.Style.FILL_AND_STROKE);
        paint.setStrokeWidth(F * 0.04f);
        paint.setStrokeJoin(Paint.Join.ROUND);
        paint.setStrokeCap(Paint.Cap.ROUND);
        c.drawPath(path, paint);
        paint.setStyle(Paint.Style.FILL);
        if (mouthM > 0.4f && mouthSm >= 0f) { // lidah di dalam mulut
            c.save();
            c.clipPath(path);
            paint.setColor(0xFFFF7A7A);
            tmp.set(fx - hw * 0.5f, y0 + depth * 0.72f, fx + hw * 0.5f, y0 + depth * 1.35f);
            c.drawOval(tmp, paint);
            c.restore();
        }
        c.restore();

        // partikel (tidak ikut membungkuk)
        drawParticles(c, dt, s);
        postInvalidateOnAnimation();
    }

    private void drawParticles(Canvas c, float dt, float s) {
        for (int i = particles.size() - 1; i >= 0; i--) {
            Particle p = particles.get(i);
            p.life -= dt;
            if (p.life <= 0) {
                particles.remove(i);
                continue;
            }
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            float a = Math.min(1f, p.life / (p.max * 0.4f));
            float px = p.x * s, py = p.y * s, r = p.size * s;
            switch (p.kind) {
                case 0:
                    paint.setAlpha((int) (255 * a));
                    drawHeart(c, px, py, r * 2.2f);
                    paint.setAlpha(255);
                    break;
                case 1:
                    paint.setColor(0xFFFFD84A);
                    paint.setAlpha((int) (255 * a));
                    path.reset();
                    path.moveTo(px, py - r * 1.6f);
                    path.quadTo(px, py, px + r * 1.6f, py);
                    path.quadTo(px, py, px, py + r * 1.6f);
                    path.quadTo(px, py, px - r * 1.6f, py);
                    path.quadTo(px, py, px, py - r * 1.6f);
                    path.close();
                    paint.setStyle(Paint.Style.FILL);
                    c.drawPath(path, paint);
                    paint.setAlpha(255);
                    break;
                case 5:
                    paint.setColor(0xFF7CC4FF);
                    paint.setAlpha((int) (255 * a));
                    path.reset();
                    path.moveTo(px, py - r * 1.4f);
                    path.quadTo(px + r * 1.1f, py + r * 0.3f, px, py + r * 1.1f);
                    path.quadTo(px - r * 1.1f, py + r * 0.3f, px, py - r * 1.4f);
                    c.drawPath(path, paint);
                    paint.setAlpha(255);
                    break;
                default: {
                    String txt = p.kind == 2 ? "z" : p.kind == 3 ? "?" : "!";
                    paint.setTextAlign(Paint.Align.CENTER);
                    paint.setTextSize(r * (p.kind == 2 ? 3.2f : 4.2f));
                    paint.setStyle(Paint.Style.STROKE);
                    paint.setStrokeWidth(r * 0.6f);
                    paint.setColor(INK);
                    paint.setAlpha((int) (255 * a));
                    c.drawText(txt, px, py, paint);
                    paint.setStyle(Paint.Style.FILL);
                    paint.setColor(0xFFFFFFFF);
                    paint.setAlpha((int) (255 * a));
                    c.drawText(txt, px, py, paint);
                    paint.setAlpha(255);
                }
            }
        }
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
