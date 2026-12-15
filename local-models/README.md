# Model Lokal Qwen3 4B

Aplikasi menampilkan model **Qwen3 4B Local** pada daftar model.

File bobot tidak dimasukkan ke APK karena ukurannya sekitar 2,33 GiB. Gunakan file berikut sebagai model terpisah:

- `Qwen3-4B-Q4_K_M.gguf`
- Format: GGUF Q4_K_M
- Sumber: https://huggingface.co/Qwen/Qwen3-4B-GGUF
- SHA-256: `7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5`

Catatan: entri daftar model sudah ditambahkan ke `src/lib/opencode.ts`. Agar chat lokal benar-benar berjalan di Android, APK masih memerlukan runtime inferensi GGUF Android yang kompatibel (misalnya llama.cpp/Wllama) dan mekanisme memilih file model dari penyimpanan perangkat.
