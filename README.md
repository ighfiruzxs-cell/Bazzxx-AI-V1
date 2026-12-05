# BAZZXX AI

Website AI interaktif bertema luar angkasa-pixel. Frontend HTML + CSS + JavaScript murni, backend **Node.js tanpa dependensi** (tidak perlu `npm install`)..j

API key ditanam di `server.js` (konstanta `OPENROUTER_API_KEY`) dan **hanya dipakai di backend** — tidak pernah dikirim ke browser.
Kamu juga bisa menimpanya tanpa mengubah kode: `OPENROUTER_API_KEY=sk-or-... node server.js
## Fitur

- **Login** "Selamat datang <username>" (berubah langsung saat mengetik) → **loading pixel interaktif** (ketuk bintang untuk mempercepat) → halaman chat.
- **Chat AI streaming** dengan 3 model: Nano 1.0, Aqua 2.4 (menampilkan proses berpikir), Extreme 4.7 (bisa melihat gambar).
- **Tombol "+"**: Buat Gambar, Buat Cerita (genre & panjang), Deep Searching (rencana → cari → baca → laporan bersumber), Canvas, dan Lampirkan Gambar.
- **Canvas**: kode (editor + pratinjau + jalankan JS), naskah, mind map interaktif, tabel, checklist, kuis; riwayat versi, salin, unduh, layar penuh.
- **Pengaturan**: Tema (Fantasy, Void, Sky), Model AI, Musik (YouTube + 2 slider), gaya jawaban, efek, suara, ekspor/hapus riwayat.
- **Kuota** di pojok atas: "No limit" atau "Limited: N" yang berkurang 1 tiap kirim dan reset otomatis tengah malam WIB.
- Riwayat chat tersimpan per akun, dikte suara, bacakan jawaban, tempel/seret gambar, pintasan keyboard.

## Pengaturan lewat environment variable

| Variabel | Fungsi | Bawaan |
|---|---|---|
| `PORT` / `HOST` | Port dan alamat server | `3000` / `0.0.0.0` |
| `DAILY_LIMIT` | Pesan per hari per akun (`0` = No limit) | `15` |
| `OPENROUTER_API_KEY` | Menimpa key bawaan | — |
| `MODEL_NANO` / `MODEL_AQUA` / `MODEL_EXTREME` | Ganti slug model OpenRouter (pisahkan dengan koma untuk cadangan) | lihat `server.js` |
| `IMAGE_PROVIDERS` | Urutan penyedia gambar | `pollinations,openrouter,art` |
| `ALLOW_REGISTER` / `MAX_USERS` | `ALLOW_REGISTER=0` menutup pendaftaran; batas jumlah akun | buka / 500 |
| `DATA_DIR` | Lokasi data (akun, chat, gambar) | `./data` |
| `TRUST_PROXY` | Percaya header proxy (`1` bila di balik Nginx) | mati |

## Catatan penting

- **Flint 1.1**: di OpenRouter yang tersedia saat ini hanya `recursive/flint-v1.0:free`. Backend mencoba v1.1 dulu lalu otomatis turun ke v1.0. Mesin yang benar-benar dipakai tampil di bagian bawah setiap jawaban AI.
- **Model gratis** kadang antre/dibatasi. Backend mencoba model cadangan dan mengembalikan kuota bila gagal sebelum ada jawaban.
- **Gambar**: Pollinations gratis dibatasi (1 gambar/±45 detik per IP). Bila penuh, backend mencoba OpenRouter, lalu terakhir membuat seni generatif — dan jawabannya diberi label jujur bahwa itu bukan hasil model gambar.
- **Musik** diputar langsung dari YouTube (butuh internet). Lagu yang tidak boleh disematkan akan dilewati otomatis.
- **Langit asli (tema Sky)**: letakkan foto langit bernama `sky.jpg` di `public/img/` dan akan dipakai sebagai latar.

## Struktur

```
bazzxx/
├─ server.js          ← backend inti (API key di sini)
├─ lib/               ← store, upstream (OpenRouter), prompts, search, images
├─ public/
│  ├─ index.html
│  ├─ css/            ← base, themes, app, components
│  └─ js/             ← util, markdown, api, bg, loader, music, canvas, canvas-views, mindmap, chat, app
├─ data/              ← dibuat otomatis (akun, chat, gambar)
├─ start.bat / start.sh
└─ package.json
```
