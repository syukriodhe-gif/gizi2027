# PANDUAN LENGKAP INTEGRASI & DEPLOY DATABASE NEON POSTGRESQL — SISPERMBG

Panduan langkah demi langkah untuk menghubungkan seluruh panel aplikasi **SISPERMBG** ke proyek **Neon PostgreSQL** Anda:
- **Project ID:** `morning-sea-40284138`
- **Halaman Branches:** https://console.neon.tech/app/projects/morning-sea-40284138/branches

---

## Ringkasan Arsitektur & Keamanan

- **Semua akses Neon dilakukan lewat server (`server/neonDb.ts` + rute `/api/neon/*` di `server.ts`)** — bukan langsung dari browser!
- **`DATABASE_URL` hanya disimpan di server (`process.env.DATABASE_URL`)** — **JANGAN pernah** memberi awalan `VITE_` dan **JANGAN pernah** menulis connection string di dalam kode frontend atau `.env.example`.
- Seluruh kueri menggunakan **parameterized SQL** melalui paket resmi `@neondatabase/serverless`.
- Setiap endpoint `/api/neon/*` memverifikasi token login pengguna (`Authorization: Bearer <idToken>`). Operasi **Setup Tabel Otomatis** dan **Reset seluruh pengguna** dibatasi khusus **Admin**.

---

## Tahap 1 — Ambil Connection String (`DATABASE_URL`) dari Neon Console

1. Buka: https://console.neon.tech/app/projects/morning-sea-40284138/branches
2. Pilih branch utama yang akan digunakan (umumnya **`main`** atau **`production`**).
3. Klik tombol **Connect** di kanan atas halaman branch tersebut.
4. Pada dialog *Connect to your database*:
   - **Database:** `neondb` (atau nama database yang aktif)
   - **Role:** `neondb_owner` (harus punya hak `CREATE TABLE` untuk setup otomatis)
   - **Connection string:** aktifkan **Pooled connection** (direkomendasikan untuk serverless/Cloud Run/Vercel)
5. Salin string koneksi lengkapnya yang berformat:
   ```text
   postgresql://USER:PASSWORD@HOST-pooler.REGION.aws.neon.tech/neondb?sslmode=require
   ```
   > Simpan baik-baik dan **jangan dibagikan** ke publik atau screenshot.

---

## Tahap 2 — Simpan `DATABASE_URL` di Server (AI Studio / Lokal / Vercel)

### Opsi A — Deploy di Google AI Studio
1. Buka aplikasi ini di **Google AI Studio**.
2. Masuk ke **Settings → Secrets** (atau panel Environment Variables / Secrets server).
3. Tambahkan variabel baru:
   - **Name:** `DATABASE_URL`
   - **Value:** tempel connection string dari Tahap 1
4. **Penting:** jangan tambahkan `VITE_` di depan namanya.
5. Simpan, lalu restart dev server (`restart_dev_server`) atau klik publish/redeploy.

### Opsi B — Jalankan di Komputer Lokal
1. Buat atau buka file `.env` di root proyek (jangan commit `.env` ke Git!).
2. Tambahkan baris:
   ```env
   DATABASE_URL=postgresql://USER:PASSWORD@HOST-pooler.REGION.aws.neon.tech/neondb?sslmode=require
   ```
3. Jalankan:
   ```bash
   npm install
   npm run dev
   ```

### Opsi C — Deploy di Vercel (untuk `e-mbg-sispermbg.vercel.app`)
1. Buka **Vercel Dashboard → Proyek `e-mbg-sispermbg` → Settings → Environment Variables**.
2. Tambahkan:
   - **Key:** `DATABASE_URL`
   - **Value:** connection string Neon Anda
   - **Environment:** centang **Production**, **Preview**, dan **Development**.
3. Lakukan **Redeploy** dari tab **Deployments**.
   > Catatan: di Vercel serverless, pastikan rute backend `/api/neon/*` dijalankan oleh Node/Serverless Function (atau gunakan hosting full-stack Node seperti Cloud Run / Render / Railway yang menjalankan `npm run start` = `node server.ts`).

---

## Tahap 3 — Buat Seluruh 12 Tabel Panel Secara Otomatis

Anda punya **2 cara** (keduanya idempoten / aman dijalankan berulang):

### Cara 1 — Otomatis 1 Klik dari Dalam Aplikasi (Disarankan)
1. Login ke **SISPERMBG** menggunakan akun **Admin**.
2. Buka tab **Setup Database**.
3. Pada kartu **Neon PostgreSQL · Proyek morning-sea-40284138**:
   - Pastikan badge status berubah dari `Menunggu DATABASE_URL` menjadi `Perlu Setup Tabel` (atau `Siap & Lengkap`).
   - Klik tombol **Setup Tabel Otomatis (12 Tabel)**.
4. Tunggu beberapa detik hingga muncul notifikasi sukses: *"Setup tabel otomatis selesai (12 tabel termasuk 12 rujukan Juknis 2025)."*

### Cara 2 — Manual Lewat Neon SQL Editor
1. Buka https://console.neon.tech/app/projects/morning-sea-40284138/branches → pilih branch → **SQL Editor**.
2. Unduh / salin seluruh isi file **`/neon/schema.sql`**.
3. Tempel di SQL Editor → klik **Run**.

### Daftar 12 Tabel yang Dibuat
| No | Nama Tabel | Panel Aplikasi |
|---:|---|---|
| 1 | `workspace_partitions` | Sinkronisasi partisi otomatis seluruh panel |
| 2 | `sppg_profiles` | Profil SPPG (identitas, KOP, kertas A4/F4) |
| 3 | `rujukan_juknis_2025` | 12 Kelompok Baku **Juknis BGN No. 401.1/2025** *(otomatis terisi)* |
| 4 | `penerima_manfaat` | Update Data PM (Sekolah, 3B, Tenaga, Sampel) |
| 5 | `master_menu` | Master Menu (jadwal, multi-paket, diet) |
| 6 | `sandbox_gizi` | Sandbox Gizi (Koleksi Menu & Standar Resep) |
| 7 | `nilai_gizi_food_cost` | Nilai Gizi & Food Cost (BB, BDD, BK, Buffer, Bumbu) |
| 8 | `po_bahan` | PO Bahan Baku / Nota Pesanan Logistik |
| 9 | `menu_ikss` | Menu IKSS / IKK (rekap gizi & foto harian) |
| 10 | `form_sop` | 7 Sub-Form SOP (`organoleptik` s.d. `suhu_ompreng`) |
| 11 | `arsip_dokumen` | Arsip Dokumen otomatis & manual |
| 12 | `comments` | Komentar & catatan pengguna |

---

## Tahap 4 — Reset Seluruh Data Pengguna (Mulai Bersih dari Nol)

### Cara 1 — Dari Dalam Aplikasi (Aman + Konfirmasi In-App)
1. Buka tab **Setup Database** → kartu **Neon PostgreSQL**.
2. Klik **Reset Data Pengguna**.
3. Pada modal konfirmasi:
   - **Pengguna biasa:** hanya mengosongkan data milik akun sendiri di Neon & `localStorage` perangkat ini.
   - **Admin:** centang opsi **Reset seluruh akun pengguna di Neon** jika ingin mengosongkan seluruh baris di 11 tabel operasional.
4. Klik **Ya, Reset Sekarang**, lalu muat ulang halaman (`F5`).
   > Tabel referensi resmi **`rujukan_juknis_2025`** (12 baris) **TIDAK ikut terhapus**.

### Cara 2 — Lewat Neon SQL Editor
1. Buka file **`/neon/reset_user_data.sql`**.
2. Tempel di **Neon SQL Editor** → klik **Run**.

---

## Tahap 5 — Strategi Branching & Backup di Neon

Keunggulan proyek **Neon** (`morning-sea-40284138`) adalah fitur **Branching**:
1. Gunakan branch **`main`** khusus untuk **Produksi** (data live SPPG).
2. Sebelum perubahan besar / reset massal, klik **Create Branch** di https://console.neon.tech/app/projects/morning-sea-40284138/branches (mis. beri nama `backup-2026-12-29` atau `staging`).
3. Jika terjadi kesalahan input massal, Anda bisa **Restore / Point-in-Time Recovery** dari branch cadangan dalam hitungan detik.

---

## Tahap 6 — Uji Coba & Verifikasi Endpoint

Setelah `DATABASE_URL` aktif dan server berjalan, verifikasi:
1. Buka tab **Setup Database** → tekan **Cek Status** di kartu Neon → pastikan tampil **`12 dari 12 tabel panel siap di Neon`** dengan badge **`Siap & Lengkap`**.
2. Buka **Neon Console → Tables** → pastikan 12 tabel tampil dan `rujukan_juknis_2025` memiliki **12 baris**.
3. Kirim 1 komentar dari tab **Komentar** (atau simpan 1 perubahan di **Profil SPPG**) → cek apakah data tercatat aman tanpa error.

---

## Troubleshooting Cepat

| Masalah | Penyebab Umum | Solusi |
|---|---|---|
| Status tetap `Menunggu DATABASE_URL` | Variabel belum diisi atau server belum restart | Tambahkan `DATABASE_URL` di Secrets/Env (tanpa `VITE_`), lalu restart/redeploy server. |
| `Gagal terhubung ke database Neon` | Typo password / lupa `?sslmode=require` / branch sedang dibatasi | Salin ulang **Pooled connection string** langsung dari tombol **Connect** di branch Neon. |
| `Hanya Admin yang dapat menjalankan setup tabel` | Login bukan dengan email Admin terdaftar | Gunakan akun Admin utama atau jalankan `/neon/schema.sql` manual di SQL Editor Neon. |
| Error `relation "..." does not exist` | Setup tabel belum pernah dijalankan | Tekan tombol **Setup Tabel Otomatis (12 Tabel)** di **Setup Database**. |
| Error saat deploy di Vercel (`404 /api/neon/...`) | Vite static build saja tanpa Node server | Pastikan deploy full-stack (`npm run start` = `node server.ts` di Cloud Run/Render/Railway) atau konversikan rute `/api/neon/*` menjadi Vercel Serverless Functions (`api/neon/*.ts`). |
