package com.horus.opencode;

import java.util.Arrays;

public class OtpTest {
    static int failed = 0;

    static void eq(String name, String want, String got) {
        boolean ok = want == null ? got == null : want.equals(got);
        System.out.println((ok ? "OK    " : "GAGAL ") + name + " -> " + got);
        if (!ok) failed++;
    }

    public static void main(String[] args) {
        eq("indonesia", "482913", OtpScanner.find(Arrays.asList("Tokopedia, Kode verifikasi: 482913. Jangan bagikan, 10.45"), ""));
        eq("google", "123456", OtpScanner.find(Arrays.asList("Google, Your Google verification code is G-123456, 10.40"), ""));
        eq("english", "908172", OtpScanner.find(Arrays.asList("Shopee, Your OTP is 908172 and expires in 5 minutes, 10.41"), ""));
        eq("spasi", "552310", OtpScanner.find(Arrays.asList("Grab, Verification code: 552 310, 10.41"), ""));
        eq("bukan kode", null, OtpScanner.find(Arrays.asList("Toko, Pesanan 12345678 sudah dikirim, 10.30", "Promo diskon 50%, 09.10"), ""));
        eq("email lama", null, OtpScanner.find(Arrays.asList("Bank X, Kode OTP 777888, 3 jam lalu", "Marketplace, kode verifikasi 111222, 12 Des"), ""));
        eq("kemarin", null, OtpScanner.find(Arrays.asList("Situs, kode masuk 445566, kemarin"), ""));
        eq("situs dipilih", "222222", OtpScanner.find(Arrays.asList("Netflix, Kode verifikasi 111111, 10.45", "Tokopedia, Kode verifikasi 222222, 10.44"), "tokopedia"));
        eq("terbaru dulu", "111111", OtpScanner.find(Arrays.asList("Netflix, Kode verifikasi 111111, 10.45", "Tokopedia, Kode verifikasi 222222, 10.44"), "dana"));
        eq("tahun bukan kode", null, OtpScanner.find(Arrays.asList("Kode promo tahun 2024 berlaku, 10.00"), ""));
        System.out.println(failed == 0 ? "SEMUA LOLOS" : failed + " GAGAL");
        System.exit(failed == 0 ? 0 : 1);
    }
}
