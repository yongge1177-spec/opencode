package com.horus.opencode;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.os.Message;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import androidx.core.content.ContextCompat;

/**
 * Ikon melayang Horus di atas aplikasi lain (lewat izin Aksesibilitas). Isinya widget yang sama persis dengan
 * yang di dalam app: sebuah WebView memuat halaman /?horus_overlay=1 dari server. Jendelanya mengikuti ukuran
 * widget (ikon kecil, atau panel obrolan saat dibuka) supaya aplikasi di bawahnya tetap bisa disentuh.
 */
final class WebFloat {
    private static int savedX = Integer.MIN_VALUE;
    private static int savedY = Integer.MIN_VALUE;

    private final PhoneAgentService service;
    private final WindowManager windows;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final float dp;

    private FrameLayout root;
    private WebView web;
    private WindowManager.LayoutParams lp;
    private boolean open;
    private boolean hidden;
    private int panelH;
    private String loadedServer = "";

    WebFloat(PhoneAgentService service, WindowManager windows, float dp) {
        this.service = service;
        this.windows = windows;
        this.dp = dp;
    }

    private int px(float v) {
        return Math.round(v * dp);
    }

    private int screenW() {
        return service.getResources().getDisplayMetrics().widthPixels;
    }

    private int screenH() {
        return service.getResources().getDisplayMetrics().heightPixels;
    }

    void show() {
        if (root != null) return;
        web = new WebView(service);
        web.setBackgroundColor(Color.TRANSPARENT);
        WebSettings st = web.getSettings();
        st.setJavaScriptEnabled(true);
        st.setDomStorageEnabled(true);
        st.setMediaPlaybackRequiresUserGesture(false);
        st.setJavaScriptCanOpenWindowsAutomatically(true);
        st.setSupportMultipleWindows(true);
        web.addJavascriptInterface(new Bridge(), "HorusOverlay");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, android.webkit.WebResourceRequest request) {
                String url = request.getUrl().toString();
                if (url.startsWith(service.server())) return false;
                openExternal(url);
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                main.post(() -> {
                    if (ContextCompat.checkSelfPermission(service, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                        request.grant(request.getResources());
                    } else {
                        request.deny();
                        VoicePermissionActivity.ask(service, granted -> { });
                    }
                });
            }

            @Override
            public boolean onCreateWindow(WebView view, boolean dialog, boolean userGesture, Message resultMsg) {
                WebView tmp = new WebView(service);
                tmp.setWebViewClient(new WebViewClient() {
                    @Override
                    public boolean shouldOverrideUrlLoading(WebView v, android.webkit.WebResourceRequest request) {
                        openExternal(request.getUrl().toString());
                        return true;
                    }
                });
                ((WebView.WebViewTransport) resultMsg.obj).setWebView(tmp);
                resultMsg.sendToTarget();
                return true;
            }
        });

        final int slop = ViewConfiguration.get(service).getScaledTouchSlop();
        root = new FrameLayout(service) {
            private float downX, downY;
            private int startX, startY;
            private boolean dragging;

            // Geser ikon dihitung di native dari posisi jari di layar, supaya mulus dan tidak ikut jadi ketukan.
            @Override
            public boolean onInterceptTouchEvent(MotionEvent e) {
                if (open) return false;
                switch (e.getActionMasked()) {
                    case MotionEvent.ACTION_DOWN:
                        downX = e.getRawX();
                        downY = e.getRawY();
                        startX = lp.x;
                        startY = lp.y;
                        dragging = false;
                        break;
                    case MotionEvent.ACTION_MOVE:
                        if (!dragging && Math.hypot(e.getRawX() - downX, e.getRawY() - downY) > slop) {
                            dragging = true;
                            return true;
                        }
                        break;
                    default:
                        break;
                }
                return dragging;
            }

            @Override
            public boolean onTouchEvent(MotionEvent e) {
                if (!dragging) return false;
                switch (e.getActionMasked()) {
                    case MotionEvent.ACTION_MOVE:
                        lp.x = (int) Math.max(-px(40), Math.min(screenW() - px(104) + px(40), startX + (e.getRawX() - downX)));
                        lp.y = (int) Math.max(0, Math.min(screenH() - px(76), startY + (e.getRawY() - downY)));
                        try {
                            windows.updateViewLayout(root, lp);
                        } catch (Exception ignored) {
                            // belum terpasang
                        }
                        break;
                    case MotionEvent.ACTION_UP:
                    case MotionEvent.ACTION_CANCEL:
                        dragging = false;
                        snapAndSave();
                        break;
                    default:
                        break;
                }
                return true;
            }
        };
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        lp = new WindowManager.LayoutParams(px(104), px(76), WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS, PixelFormat.TRANSLUCENT);
        lp.gravity = Gravity.TOP | Gravity.START;
        lp.x = savedX != Integer.MIN_VALUE ? savedX : screenW() - px(104) + px(6);
        lp.y = savedY != Integer.MIN_VALUE ? savedY : (int) (screenH() * 0.3f);
        windows.addView(root, lp);
        root.setVisibility(hidden ? View.INVISIBLE : View.VISIBLE);
        reload();
    }

    /** Muat ulang halaman (alamat server bisa berubah). */
    void reload() {
        if (web == null) return;
        String base = service.server();
        loadedServer = base;
        web.loadUrl(base + "/?horus_overlay=1");
    }

    /** Kirim kabar dari agent HP ke widget (window.__horusPhone). */
    void dispatch(String json) {
        if (web == null) return;
        web.evaluateJavascript("window.__horusPhone&&window.__horusPhone(JSON.parse(" + org.json.JSONObject.quote(json) + "))", null);
    }

    void setHidden(boolean value) {
        hidden = value;
        if (root != null) root.setVisibility(value ? View.INVISIBLE : View.VISIBLE);
    }

    void destroy() {
        if (root != null) {
            try {
                windows.removeView(root);
            } catch (Exception ignored) {
                // sudah terlepas
            }
        }
        if (web != null) {
            web.destroy();
        }
        root = null;
        web = null;
    }

    private void openExternal(String url) {
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            service.startActivity(intent);
        } catch (Exception ignored) {
            // tidak ada aplikasi pembuka
        }
    }

    private void snapAndSave() {
        boolean right = lp.x + px(52) > screenW() / 2;
        lp.x = right ? screenW() - px(104) + px(6) : -px(6);
        savedX = lp.x;
        savedY = lp.y;
        apply();
    }

    private void apply() {
        if (root == null) return;
        if (open) {
            lp.width = screenW();
            lp.height = panelH > 0 ? panelH + px(16) : px(520);
            lp.gravity = Gravity.BOTTOM | Gravity.START;
            lp.x = 0;
            lp.y = 0;
            lp.flags = WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS; // bisa fokus: papan ketik muncul
            lp.softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE;
        } else {
            lp.width = px(104);
            lp.height = px(76);
            lp.gravity = Gravity.TOP | Gravity.START;
            lp.x = savedX != Integer.MIN_VALUE ? savedX : screenW() - px(104) + px(6);
            lp.y = savedY != Integer.MIN_VALUE ? savedY : (int) (screenH() * 0.3f);
            lp.flags = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS;
        }
        try {
            windows.updateViewLayout(root, lp);
        } catch (Exception ignored) {
            // belum terpasang
        }
    }

    /** Jembatan JavaScript: widget memberi tahu ukuran dan gerakannya. */
    private final class Bridge {
        @JavascriptInterface
        public void setOpen(boolean value) {
            main.post(() -> {
                open = value;
                apply();
            });
        }

        /** Perintah dari widget: jalankan di HP (atau jawab pertanyaan agent). */
        @JavascriptInterface
        public void startTask(String text) {
            if (text == null || text.trim().isEmpty()) return;
            main.post(() -> service.submit(text.trim()));
        }

        @JavascriptInterface
        public void stopTask() {
            main.post(service::stopTask);
        }

        /** Rem darurat: Gerak OFF = agent berhenti menyentuh layar. */
        @JavascriptInterface
        public void setControl(boolean on) {
            service.setControlEnabled(on);
        }

        @JavascriptInterface
        public void answerConfirm(boolean yes) {
            service.pendingConfirm.offer(yes);
        }

        @JavascriptInterface
        public void panelHeight(int cssPx) {
            main.post(() -> {
                panelH = px(cssPx);
                if (open) apply();
            });
        }
    }
}
