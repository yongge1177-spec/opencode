package com.horus.opencode;

import android.view.accessibility.AccessibilityNodeInfo;

import java.util.regex.Pattern;

/** Aturan pengaman ditegakkan di HP, bukan di server, jadi tidak bisa dilewati oleh jawaban model. */
final class SafetyRules {
    // App uang, kata sandi, dan pengaturan sistem: layarnya tidak dibaca dan tidak disentuh
    private static final Pattern BLOCKED = Pattern.compile(
            "(?i)(bank|bca|brimo|\\.bri\\b|bni|mandiri|livin|id\\.dana|ovo\\.|gopay|shopeepay|jenius|\\.jago|seabank|paypal|wallet|"
                    + "authenticator|bitwarden|lastpass|onepassword|1password|keepass|com\\.android\\.settings|packageinstaller|permissioncontroller)");

    // Tombol yang akibatnya tidak bisa ditarik lagi: harus disetujui pemilik HP
    private static final Pattern RISKY = Pattern.compile(
            "(?i)(\\bsend\\b|kirim|bayar|\\bpay\\b|\\bbeli\\b|\\bbuy\\b|checkout|check out|pesan sekarang|buat pesanan|place order|delete|hapus|"
                    + "transfer|\\bpost\\b|posting|publish|\\bcall\\b|panggil|telepon|uninstall|copot|\\breset\\b|"
                    + "\\bsell\\b|\\bjual\\b|\\bshort\\b|\\blong\\b|submit order|confirm order|konfirmasi order|kirim order|"
                    + "market order|limit order|close position|tutup posisi|close all|tutup semua)");

    // App email: isinya tidak dikirim ke server. Kode OTP diambil lewat get_otp, yang membaca di HP saja.
    private static final Pattern EMAIL = Pattern.compile(
            "(?i)(com\\.google\\.android\\.gm|outlook|yahoo\\.mobile\\.client\\.android\\.mail|android\\.email|protonmail)");

    // OTP untuk uang tidak boleh diisi otomatis
    private static final Pattern FINANCIAL = Pattern.compile(
            "(?i)(\\bbank\\b|\\bbca\\b|\\bbri\\b|\\bbni\\b|mandiri|klikbca|livin|brimo|paypal|\\bdana\\b|\\bovo\\b|gopay|shopeepay|linkaja|"
                    + "dompet|wallet|pembayaran|payment|transfer|kartu kredit|credit card|checkout|invoice)");

    static boolean isEmailApp(String packageName) {
        return packageName != null && EMAIL.matcher(packageName).find();
    }

    static boolean isFinancialContext(String text) {
        return text != null && FINANCIAL.matcher(text).find();
    }

    static boolean isBlockedApp(String packageName, String label) {
        return (packageName != null && BLOCKED.matcher(packageName).find())
                || (label != null && label.matches("(?i).*(bank|wallet|dompet|authenticator).*"));
    }

    static boolean isRisky(AccessibilityNodeInfo node) {
        return node != null && RISKY.matcher(describe(node, 0)).find();
    }

    private static String describe(AccessibilityNodeInfo node, int depth) {
        StringBuilder out = new StringBuilder();
        if (node.getText() != null && !node.isEditable()) out.append(node.getText()).append(' ');
        if (node.getContentDescription() != null) out.append(node.getContentDescription()).append(' ');
        String id = node.getViewIdResourceName();
        if (id != null) out.append(id.substring(id.indexOf('/') + 1).replace('_', ' ')).append(' ');
        if (depth < 3) {
            for (int i = 0; i < node.getChildCount() && out.length() < 300; i++) {
                AccessibilityNodeInfo child = node.getChild(i);
                if (child != null) out.append(describe(child, depth + 1));
            }
        }
        return out.toString();
    }
}
