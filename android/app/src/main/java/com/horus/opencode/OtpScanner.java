package com.horus.opencode;

import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Mencari kode OTP di teks email. Murni Java supaya bisa diuji tanpa Android. Kode tidak pernah dikirim ke server. */
final class OtpScanner {
    private static final Pattern KEYWORD = Pattern.compile(
            "(?i)(kode|code|otp|verifikasi|verification|verify|passcode|one-time|sekali pakai|konfirmasi|token|masuk|login|sign in)");
    // email lama: "3 jam lalu", "kemarin", atau tanggal di ujung baris
    private static final Pattern OLD = Pattern.compile(
            "(?i)(\\d+\\s*(jam|hari|hr|minggu|hour|day|week)s?\\s*(lalu|ago)|kemarin|yesterday|"
                    + "\\b\\d{1,2}\\s+(jan|feb|mar|apr|mei|may|jun|jul|agu|aug|sep|okt|oct|nov|des|dec)[a-z]*\\.?\\s*$)");
    private static final Pattern GOOGLE = Pattern.compile("\\bG-(\\d{6})\\b");
    private static final Pattern NEAR = Pattern.compile(
            "(?i)(?:kode|code|otp|passcode|token|verifikasi|verification)[^0-9]{0,40}((?:\\d[ -]?){4,8})");
    private static final Pattern SIX = Pattern.compile("(?<![\\d.,])(\\d{6})(?![\\d.,])");

    private OtpScanner() {}

    /** Item pertama (terbaru) yang berisi kode; item yang menyebut nama situs diutamakan. */
    static String find(List<String> items, String siteHint) {
        String hint = siteHint == null ? "" : siteHint.toLowerCase().trim();
        String first = null;
        for (String raw : items) {
            if (raw == null) continue;
            String item = raw.replace('\n', ' ').trim();
            if (!KEYWORD.matcher(item).find() || OLD.matcher(item).find()) continue;
            String code = extract(item);
            if (code == null) continue;
            if (!hint.isEmpty() && item.toLowerCase().contains(hint)) return code;
            if (first == null) first = code;
        }
        return first;
    }

    static boolean looksLikeCodeMail(String raw) {
        if (raw == null) return false;
        String item = raw.replace('\n', ' ');
        return KEYWORD.matcher(item).find() && !OLD.matcher(item).find();
    }

    static String extract(String text) {
        Matcher g = GOOGLE.matcher(text);
        if (g.find()) return g.group(1);
        Matcher n = NEAR.matcher(text);
        while (n.find()) {
            String digits = n.group(1).replaceAll("[^0-9]", "");
            if (digits.length() == 4 && digits.compareTo("1990") >= 0 && digits.compareTo("2099") <= 0) continue; // tahun, bukan kode
            if (digits.length() >= 4 && digits.length() <= 8) return digits;
        }
        Matcher s = SIX.matcher(text);
        return s.find() ? s.group(1) : null;
    }
}
