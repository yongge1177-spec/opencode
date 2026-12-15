# Model Lokal Qwen3 4B

Aplikasi menampilkan model **Qwen3 4B Local** pada daftar model.

File bobot tidak dimasukkan ke APK karena ukurannya sekitar 2,33 GiB. Gunakan file berikut sebagai model terpisah:

- `Qwen3-4B-Q4_K_M.gguf`
- Format: GGUF Q4_K_M
- Sumber: https://huggingface.co/Qwen/Qwen3-4B-GGUF
- SHA-256: `7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5`

Runtime Wllama/llama.cpp WebAssembly sudah dibundel ke APK. Saat pertama memilih Qwen3 Local dan mengirim pesan, aplikasi akan meminta kamu memilih file `.gguf` dari penyimpanan HP. Setelah model selesai dimuat, chat berjalan lokal tanpa API cloud. Context awal dibatasi 4.096 token agar lebih aman untuk RAM HP.
