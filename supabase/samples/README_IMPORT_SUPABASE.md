# Panduan Import Skema & Data Sampel CSV Sispermbg ke Supabase

## 1. Jalankan Skema SQL
1. Buka **Supabase Dashboard** → **SQL Editor** → **New Query**.
2. Salin seluruh isi file `supabase/sispermbg_modules_schema.sql`.
3. Klik **Run** hingga selesai tanpa error.

*(Skrip ini aman dijalankan berdampingan dengan `supabase/schema.sql` dan bersifat idempoten.)*

## 2. Urutan Import Berkas CSV
Di **Supabase Dashboard** → **Table Editor**, pilih masing-masing tabel lalu klik **Insert** → **Import data from CSV**:

1. `01_profil_sppg.csv` → tabel **`sppg_profiles`**
2. `02_rujukan_juknis_2025.csv` → tabel **`rujukan_juknis_2025`** *(12 kelompok sasaran resmi Juknis BGN No. 401.1/2025)*
3. `03_penerima_manfaat.csv` → tabel **`penerima_manfaat`**
4. `04_master_menu.csv` → tabel **`master_menu`**
5. `05_sandbox_gizi.csv` → tabel **`sandbox_gizi`**
6. `06_nilai_gizi_food_cost.csv` → tabel **`nilai_gizi_food_cost`**
7. `07_po_bahan.csv` → tabel **`po_bahan`**
8. `08_menu_ikss.csv` → tabel **`menu_ikss`**
9. `09_form_sop.csv` → tabel **`form_sop`** *(mencakup 7 sub-formulir SOP)*

## 3. Catatan Penting
- Nilai `user_id` sampel menggunakan `demo-uid-001` agar langsung mudah diuji. Untuk produksi, ganti `user_id` dengan UID pengguna dari **Authentication → Users**.
- Seluruh kebijakan **RLS** sudah aktif: tabel `rujukan_juknis_2025` dapat dibaca publik (`anon`/`authenticated`), sedangkan 8 tabel operasional lainnya terisolasi per `user_id` (dan dapat diakses admin aktif).
- Berkas CSV memakai format UTF-8, pemisah koma (`,`), titik desimal (`.`), dan tanggal ISO (`YYYY-MM-DD`).
