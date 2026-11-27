# STORE GAMERS — Vercel + Supabase

Full source dari versi FIX FAVICON. Frontend tema komik, register/login username dan Gmail, profil/banner, kategori/stok, link bio, room, grup privat, reset link GB, admin grup, transfer owner, private/admin chat, push dan branding dinamis tetap memakai API sebelumnya. Backend sekarang menggunakan PostgreSQL Supabase lewat RPC REST server-only; tidak memerlukan driver MongoDB atau server yang hidup terus-menerus. Data memakai tabel JSONB dengan indeks unik dan operasi mutasi atomik. Tidak menggunakan Supabase Auth; autentikasi aplikasi yang sudah ada tetap dipakai, dengan password member di-hash scrypt dan sesi cookie HttpOnly terikat domain.

## 1. Siapkan database

1. Buat project di Supabase (disarankan project khusus store, region dekat pengguna).
2. Buka SQL Editor, New query. Salin seluruh `supabase/schema.sql`, lalu Run. SQL ini membuat tabel, indeks, RPC, RLS, dan izin server. Bisa dijalankan ulang tanpa menghapus data. Jangan mengaktifkan policy publik untuk tabel ini.
3. Opsional: jalankan `supabase/check.sql` untuk memeriksa filter, projection, transfer owner, dan read/write. Tes ini menggunakan rollback.
4. Di Project Settings → API Keys ambil Project URL dan Secret Key (`sb_secret_...`). Legacy `service_role` key juga didukung. Jangan gunakan publishable/anon key; jangan memasukkan secret ke frontend atau repo GitHub.

## 2. Deploy ke Vercel

Ekstrak ZIP ke root repository (pastikan `vercel.json`, `package.json`, `api/` dan `public/` di root yang sama). Upload ke repo GitHub, lalu Import Project di Vercel.

- Framework Preset: Other (konfigurasi `vercel.json` sudah disediakan).
- Node.js: 22.x.
- Build command: `npm run build`; Output directory: `dist` (otomatis dari konfigurasi).
- Environment Variables (Production):

```env
SUPABASE_URL=https://YOUR_PROJECT.supabase.co
SUPABASE_SECRET_KEY=YOUR_SERVER_SECRET_KEY
ADMIN_USERNAME=armufa
ADMIN_PASSWORD=YOUR_PRIVATE_STRONG_PASSWORD
```

`SUPABASE_SERVICE_ROLE_KEY` dapat digunakan sebagai pengganti `SUPABASE_SECRET_KEY`, bukan bersama-sama. `ADMIN_USERNAME` opsional (default armufa). Password admin wajib di Vercel agar stabil antar instance dan tidak bergantung pada file runtime; disarankan panjang dan unik. Jangan unggah nilai asli `.env`. Preview dengan konfigurasi admin berbeda sebaiknya menggunakan project Supabase terpisah. Tekan Deploy; setelah perubahan env, Redeploy. Tidak perlu PORT di Vercel.

## 3. Jalankan lokal / Pterodactyl

Node 22.x, salin `.env.example` menjadi `.env`, isi variabel di atas (tambahkan `PORT` jika perlu), kemudian `npm ci` dan `npm start`. HTTPS diperlukan untuk Web Push, termasuk untuk domain custom.

## 4. Catatan migrasi

Ini database BARU. Data dari MongoDB lama tidak otomatis dipindahkan, karena dump/akses database lama tidak disertakan. Jangan hapus database lama. Data member, chat, stok, profil, kategori, media sosial, setting lama, dan kunci push lama perlu migrasi terpisah jika ingin dipertahankan. Login ulang diperlukan saat pertama memakai Supabase. Akun admin tetap dikonfigurasi di env; sesi admin disimpan di database. Jika secret atau password admin berubah, sesi admin lama tidak lagi sah.

Vercel memiliki batas payload default 4.5 MB, termasuk overhead base64. Untuk mencegah 413, versi ini membatasi lampiran chat/foto stok menjadi 3 MiB, foto profil 1 MiB, banner 2 MiB, foto grup/kategori 2 MiB, logo/favicon 1 MiB. Upload profil gabungan tetap di bawah batas. File disimpan sebagai JSONB di database (bukan Supabase Storage); untuk skala besar, pindahkan file ke Storage dengan kontrol akses dan upload langsung. Chat masih polling; tidak bergantung pada WebSocket. Push serverless ditunggu sebelum respons, sehingga pengiriman ke grup besar dapat memperlambat request atau terkena batas durasi; untuk skala produksi besar perlu antrean tahan lama. Favicon/logo disajikan secara dinamis dari database.

## 5. Verifikasi & troubleshooting

- `npm test`: pengujian fitur lama berbasis mock, plus pengujian adapter Supabase menggunakan mock HTTP. `npm run build`: build statis. `supabase/check.sql`: tes PostgreSQL aktual setelah schema dipasang.
- `503 Supabase belum siap`: cek apakah SQL sudah Run, URL benar, secret server benar, project aktif, Data API aktif, dan Redeploy. Lihat Function Logs. Jangan membagikan secret dalam screenshot.
- `PGRST202`: schema/RPC belum tersedia pada cache REST; jalankan schema.sql, lalu coba ulang.
- `42501`/401/403: periksa server secret dan grant RPC. Jangan membuka tabel ke anon.
- Notifikasi: gunakan HTTPS + browser kompatibel, izinkan notifikasi situs. Jika kunci push berbeda setelah migrasi, browser harus subscribe ulang.
- Login: pastikan domain yang sama, cookie tidak dihapus, ADMIN_PASSWORD stabil. Sesi member dan admin tetap di Supabase.

Belum dilakukan deploy Vercel atau pengujian terhadap Supabase aktif dalam lingkungan pembuatan ZIP ini. Tidak ada jaminan bebas error pada konfigurasi produksi yang belum diuji. Semua kunci server tetap di backend; schema membatasi akses RPC hanya ke service_role. 

## Update: pemulihan akun Gmail & kelola member

- Panel Admin → SMTP Email: masukkan Gmail pengirim, nama pengirim, dan App Password Google 16 karakter (spasi boleh). Aktifkan 2-Step Verification pada akun Google, buat App Password di https://myaccount.google.com/apppasswords jika tersedia. Jangan gunakan password Google biasa. Simpan lalu tekan **Kirim email tes**.
- SMTP memakai `smtp.gmail.com:465`, TLS dengan validasi sertifikat. App Password terenkripsi AES-256-GCM dalam record `settings/smtp-config` dan tidak pernah dikirim melalui API publik. Jika `SUPABASE_SECRET_KEY` diganti, masukkan ulang App Password agar terenkripsi dengan kunci baru. Vercel mendukung SMTP keluar selain port 25, namun pengiriman dapat gagal karena pembatasan Google/jaringan. Tes email langsung setelah deploy.
- Member: Masuk → Lupa password → Gmail terdaftar → kode OTP 6 angka → password baru (minimal 8 karakter) → login ulang. Kode berlaku 5 menit, sekali pakai, disimpan sebagai HMAC, dan percobaan dibatasi via RPC. Respons pengiriman sama untuk Gmail terdaftar/tidak terdaftar; kegagalan pengiriman dicatat tanpa data sensitif. Email HTML bergaya komik; Gmail tidak mendukung tombol clipboard JavaScript dalam email, sehingga kode bisa dipilih/disalin dengan tekan lama. Tombol Salin/Tempel tersedia pada halaman verifikasi.
- Pemulihan via Gmail hanya untuk member. Password admin tetap dikelola lewat ADMIN_PASSWORD di Vercel; admin tidak disimpan dalam tabel users.
- Panel Admin → Kelola user: cari username/Gmail, paginasi, ban, unban, hapus dengan konfirmasi. Ban membatalkan sesi dan push; unban memerlukan login lagi. Hapus menghapus kredensial, profil, stok, sesi dan perangkat push, mengeluarkan dari grup lain serta menutup grup/room miliknya dan DM. Pesan historis dipertahankan, termasuk arsip percakapan. Jika proses penghapusan terputus, ulangi aksi Hapus pada akun berstatus Penghapusan tertunda.
- Database memakai tabel/RPC yang sama, tanpa tabel baru. Jika schema yang diperbaiki sebelumnya sudah berhasil dipasang, tidak perlu menjalankan SQL lagi. Untuk instalasi baru, jalankan `supabase/schema.sql` di SQL Editor; sintaks IF CASE telah diperbaiki. Jangan menghapus database lama.
- Tidak ada ENV tambahan. Gunakan Environment Variables Vercel untuk secret dan admin password, jangan commit .env; .env.example hanya template. Di Vercel aplikasi membaca ENV platform saja, bukan .env repo. Jika rahasia pernah dipublikasikan, rotasi kredensial.
- Uji otomatis: `npm test`; build: `npm run build`. SMTP dan database asli belum diuji langsung; simulasi transport/database dipakai pada tes fitur baru.
