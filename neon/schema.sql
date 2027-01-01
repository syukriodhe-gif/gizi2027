-- ============================================================================
-- SISPERMBG — Skema Database Lengkap untuk Neon PostgreSQL
-- Proyek Neon: https://console.neon.tech/app/projects/wild-fire-71554066/branches
--
-- Cara pakai:
--   1. Buka Neon Console -> pilih branch (main / production) -> SQL Editor
--   2. Tempel seluruh isi file ini -> klik Run
--   ATAU cukup klik tombol "Setup Tabel Otomatis (Neon)" di panel Setup Database
--   setelah DATABASE_URL diatur di Secrets server / Vercel.
--
-- Skrip bersifat IDEMPOTEN (aman dijalankan berulang kali).
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Helper auto-update kolom updated_at
CREATE OR REPLACE FUNCTION touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- ============================================================================
-- 0A. USERS (Tabel Induk Akun Pengguna — Referensi Foreign Key Seluruh Modul)
-- ============================================================================
CREATE TABLE IF NOT EXISTS users (
  id text PRIMARY KEY,
  email text NOT NULL DEFAULT '',
  display_name text NOT NULL DEFAULT '',
  role text NOT NULL DEFAULT 'USER' CHECK (role IN ('USER', 'ADMIN')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_users_email ON users (email);

-- Baris placeholder agar data lama tanpa user_id tetap memenuhi Foreign Key
INSERT INTO users (id, email, display_name, role)
VALUES ('legacy_user', '', 'Legacy User', 'USER')
ON CONFLICT (id) DO NOTHING;

-- ============================================================================
-- 0B. WORKSPACE PARTITIONS (Sinkronisasi otomatis seluruh panel aplikasi)
-- ============================================================================
CREATE TABLE IF NOT EXISTS workspace_partitions (
  user_id text NOT NULL,
  partition_id text NOT NULL,
  panel text NOT NULL CHECK (
    panel IN ('sppg', 'penerima', 'menu', 'foodcost', 'ikss', 'sop', 'nota', 'gizi', 'arsip')
  ),
  kind text NOT NULL DEFAULT 'panel_base' CHECK (
    kind IN ('panel_base', 'panel_date', 'panel_item', 'chunk')
  ),
  date_key text,
  data text NOT NULL CHECK (octet_length(data) <= 950000),
  tx_id text,
  tx_revision integer NOT NULL DEFAULT 0,
  writer_id text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, partition_id)
);

CREATE INDEX IF NOT EXISTS idx_ws_partitions_user_panel ON workspace_partitions (user_id, panel);
CREATE INDEX IF NOT EXISTS idx_ws_partitions_user_date ON workspace_partitions (user_id, date_key);

-- ============================================================================
-- 1. PROFIL SPPG
-- ============================================================================
CREATE TABLE IF NOT EXISTS sppg_profiles (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  id_sppg text NOT NULL DEFAULT '',
  nama_lembaga text NOT NULL,
  alamat text NOT NULL DEFAULT '',
  kab_kota text NOT NULL DEFAULT '',
  provinsi text NOT NULL DEFAULT '',
  no_hp_sppi text NOT NULL DEFAULT '',
  nama_kepala text NOT NULL DEFAULT '',
  nama_ahli_gizi text NOT NULL DEFAULT '',
  nama_yayasan text NOT NULL DEFAULT '',
  ketua_yayasan text NOT NULL DEFAULT '',
  nama_akuntan text NOT NULL DEFAULT '',
  nama_chef text NOT NULL DEFAULT '',
  nama_asisten_lapangan text NOT NULL DEFAULT '',
  tahun_anggaran text NOT NULL DEFAULT '',
  awal_periode_berikutnya text NOT NULL DEFAULT '',
  periode_dates jsonb NOT NULL DEFAULT '[]'::jsonb,
  kop_line1 text NOT NULL DEFAULT 'BADAN GIZI NASIONAL',
  kop_line2 text NOT NULL DEFAULT 'SATUAN PELAYANAN PEMENUHAN GIZI',
  kop_left_logo text NOT NULL DEFAULT '',
  kop_right_logo text NOT NULL DEFAULT '',
  ttd_images jsonb NOT NULL DEFAULT '{}'::jsonb,
  paper_size text NOT NULL DEFAULT 'A4' CHECK (paper_size IN ('A4', 'F4')),
  onboarding_completed boolean NOT NULL DEFAULT false,
  is_locked boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sppg_profiles_user_id ON sppg_profiles (user_id);

ALTER TABLE sppg_profiles ADD COLUMN IF NOT EXISTS kop_left_logo text NOT NULL DEFAULT '';
ALTER TABLE sppg_profiles ADD COLUMN IF NOT EXISTS kop_right_logo text NOT NULL DEFAULT '';
ALTER TABLE sppg_profiles ADD COLUMN IF NOT EXISTS ttd_images jsonb NOT NULL DEFAULT '{}'::jsonb;

-- ============================================================================
-- 1B. USER MEDIA ASSETS (Logo KOP, TTD Digital, Foto Dokumentasi IKSS)
--     Terisolasi per user_id, terkait profil SPPG & tanggal input (YYYY-MM-DD)
-- ============================================================================
CREATE TABLE IF NOT EXISTS user_media_assets (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  sppg_profile_id text,
  panel text NOT NULL CHECK (panel IN ('sppg', 'ikss')),
  asset_key text NOT NULL,
  asset_type text NOT NULL CHECK (asset_type IN ('logo_left', 'logo_right', 'ttd_signature', 'ikss_photo')),
  group_key text NOT NULL DEFAULT '',
  hari_ke integer,
  tanggal date,
  image_data text NOT NULL,
  mime_type text NOT NULL DEFAULT 'image/jpeg',
  byte_size integer NOT NULL DEFAULT 0,
  caption text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, panel, asset_key)
);

CREATE INDEX IF NOT EXISTS idx_user_media_assets_user_panel_date
  ON user_media_assets (user_id, panel, tanggal, hari_ke);

-- ============================================================================
-- 2. RUJUKAN JUKNIS BGN NO. 401.1/2025 (12 Kelompok Baku)
-- ============================================================================
CREATE TABLE IF NOT EXISTS rujukan_juknis_2025 (
  no integer PRIMARY KEY,
  kode_sasaran text NOT NULL UNIQUE,
  kelompok text NOT NULL,
  distribusi text NOT NULL DEFAULT 'Siang',
  rujukan_akg text NOT NULL DEFAULT '30-35%',
  energi_min numeric(8,2) NOT NULL DEFAULT 0,
  energi_max numeric(8,2) NOT NULL DEFAULT 0,
  protein_min numeric(8,2) NOT NULL DEFAULT 0,
  protein_max numeric(8,2) NOT NULL DEFAULT 0,
  lemak_min numeric(8,2) NOT NULL DEFAULT 0,
  lemak_max numeric(8,2) NOT NULL DEFAULT 0,
  kh_min numeric(8,2) NOT NULL DEFAULT 0,
  kh_max numeric(8,2) NOT NULL DEFAULT 0,
  serat_min numeric(8,2),
  serat_max numeric(8,2),
  sumber_regulasi text NOT NULL DEFAULT 'Juknis BGN No. 401.1/2025',
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 3. PENERIMA MANFAAT (Update Data PM)
-- ============================================================================
CREATE TABLE IF NOT EXISTS penerima_manfaat (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  id_sppg text NOT NULL DEFAULT '',
  hari_ke integer NOT NULL DEFAULT 1 CHECK (hari_ke >= 1),
  tanggal date,
  nama_unit text NOT NULL,
  alamat_desa text NOT NULL DEFAULT '',
  tipe_unit text NOT NULL CHECK (tipe_unit IN ('sekolah', 'tiga_b', 'tenaga', 'sampel')),
  kategori text NOT NULL CHECK (
    kategori IN (
      'tk_paud_lb', 'sd_mi_slb', 'smp_mts_smplb', 'sma_smk_ma',
      'pendidik', 'tenaga_kependidikan', 'posyandu_3b', 'sampel'
    )
  ),
  balita_target_id text DEFAULT '',
  porsi_besar integer NOT NULL DEFAULT 0 CHECK (porsi_besar >= 0),
  porsi_kecil integer NOT NULL DEFAULT 0 CHECK (porsi_kecil >= 0),
  bumil integer NOT NULL DEFAULT 0 CHECK (bumil >= 0),
  busui integer NOT NULL DEFAULT 0 CHECK (busui >= 0),
  balita integer NOT NULL DEFAULT 0 CHECK (balita >= 0),
  mp_asi integer NOT NULL DEFAULT 0 CHECK (mp_asi >= 0),
  alergi_besar integer NOT NULL DEFAULT 0 CHECK (alergi_besar >= 0),
  alergi_kecil integer NOT NULL DEFAULT 0 CHECK (alergi_kecil >= 0),
  sampel_besar integer NOT NULL DEFAULT 0 CHECK (sampel_besar >= 0),
  sampel_kecil integer NOT NULL DEFAULT 0 CHECK (sampel_kecil >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_penerima_manfaat_user_date ON penerima_manfaat (user_id, tanggal, hari_ke);

-- ============================================================================
-- 4. MASTER MENU
-- ============================================================================
CREATE TABLE IF NOT EXISTS master_menu (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  plan_id text NOT NULL DEFAULT 'default',
  plan_title text NOT NULL DEFAULT 'Menu Utama',
  diet_type text NOT NULL DEFAULT 'Standar' CHECK (diet_type IN ('Standar', 'Alergi', 'Kering', 'MP-ASI')),
  sasaran_ids text NOT NULL DEFAULT '',
  hari_ke integer NOT NULL DEFAULT 1 CHECK (hari_ke >= 1),
  tanggal date,
  nama_menu text NOT NULL,
  karbohidrat text NOT NULL DEFAULT '',
  lauk_hewani text NOT NULL DEFAULT '',
  lauk_nabati text NOT NULL DEFAULT '',
  sayur text NOT NULL DEFAULT '',
  buah text NOT NULL DEFAULT '',
  susu text DEFAULT '',
  durasi_tipe text NOT NULL DEFAULT '1_minggu',
  hari_kerja_per_minggu integer NOT NULL DEFAULT 5 CHECK (hari_kerja_per_minggu IN (5, 6, 7)),
  last_sent_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_master_menu_user_date ON master_menu (user_id, tanggal, hari_ke);

-- ============================================================================
-- 5. SANDBOX GIZI (Koleksi Menu & Standar Resep)
-- ============================================================================
CREATE TABLE IF NOT EXISTS sandbox_gizi (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  tipe_entri text NOT NULL DEFAULT 'koleksi_menu' CHECK (tipe_entri IN ('koleksi_menu', 'standar_resep')),
  kategori_resep text DEFAULT '',
  nama_menu_resep text NOT NULL,
  jenis_menu text NOT NULL DEFAULT 'Basah',
  rujukan_akg_type text NOT NULL DEFAULT 'sd_besar',
  sasaran_ids text NOT NULL DEFAULT '',
  tkpi_id text NOT NULL DEFAULT '',
  nama_bahan text NOT NULL,
  berat_bb numeric(10,2) NOT NULL DEFAULT 0,
  satuan_po text NOT NULL DEFAULT 'KG',
  harga_satuan numeric(12,2) NOT NULL DEFAULT 0,
  bdd numeric(6,2) NOT NULL DEFAULT 100,
  energi_kkal numeric(10,2) NOT NULL DEFAULT 0,
  protein_g numeric(10,2) NOT NULL DEFAULT 0,
  lemak_g numeric(10,2) NOT NULL DEFAULT 0,
  kh_g numeric(10,2) NOT NULL DEFAULT 0,
  serat_g numeric(10,2) NOT NULL DEFAULT 0,
  est_harga_porsi numeric(12,2) NOT NULL DEFAULT 0,
  catatan text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sandbox_gizi_user_menu ON sandbox_gizi (user_id, tipe_entri, nama_menu_resep);

-- ============================================================================
-- 6. NILAI GIZI DAN FOOD COST
-- ============================================================================
CREATE TABLE IF NOT EXISTS nilai_gizi_food_cost (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  hari_ke integer NOT NULL DEFAULT 1 CHECK (hari_ke >= 1),
  tanggal date,
  jenis_menu text NOT NULL DEFAULT 'Basah' CHECK (
    jenis_menu IN ('Basah', 'Alergi', 'Kering', 'MP-ASI', '3B-Basah', '3B-Alergi', '3B-Kering')
  ),
  kategori_label text NOT NULL DEFAULT 'Porsi Besar',
  porsi_tipe text NOT NULL DEFAULT 'besar' CHECK (porsi_tipe IN ('besar', 'kecil')),
  nama_menu text NOT NULL DEFAULT '',
  tkpi_id text NOT NULL DEFAULT '',
  nama_bahan text NOT NULL,
  berat_bb numeric(10,2) NOT NULL DEFAULT 0,
  satuan_po text NOT NULL DEFAULT 'KG',
  harga_satuan numeric(12,2) NOT NULL DEFAULT 0,
  formula text NOT NULL DEFAULT 'kg' CHECK (formula IN ('kg', 'potong', 'ekor', 'buah', 'butir')),
  bdd numeric(6,2) NOT NULL DEFAULT 100,
  bk_gram numeric(10,2) NOT NULL DEFAULT 0,
  jumlah_manfaat integer NOT NULL DEFAULT 0,
  buffer_pct numeric(6,2) NOT NULL DEFAULT 2.5,
  bumbu_pct numeric(6,2) NOT NULL DEFAULT 10,
  energi_kkal numeric(10,2) NOT NULL DEFAULT 0,
  protein_g numeric(10,2) NOT NULL DEFAULT 0,
  lemak_g numeric(10,2) NOT NULL DEFAULT 0,
  kh_g numeric(10,2) NOT NULL DEFAULT 0,
  serat_g numeric(10,2) NOT NULL DEFAULT 0,
  total_kebutuhan_kg numeric(12,3) NOT NULL DEFAULT 0,
  total_harga numeric(14,2) NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_food_cost_user_date ON nilai_gizi_food_cost (user_id, tanggal, hari_ke);

-- ============================================================================
-- 7. PO BAHAN BAKU (Nota Pesanan Logistik)
-- ============================================================================
CREATE TABLE IF NOT EXISTS po_bahan (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  nomor_po text NOT NULL,
  tanggal_po date NOT NULL,
  nama_sheet text NOT NULL DEFAULT 'Nota Pesanan Harian',
  nama_pemasok text NOT NULL DEFAULT '',
  kontak_pemasok text NOT NULL DEFAULT '',
  kategori_bahan text NOT NULL DEFAULT 'Bahan Utama',
  nama_bahan text NOT NULL,
  jumlah numeric(12,3) NOT NULL DEFAULT 0,
  satuan text NOT NULL DEFAULT 'KG',
  harga_satuan numeric(12,2) NOT NULL DEFAULT 0,
  total_harga numeric(14,2) NOT NULL DEFAULT 0,
  status_po text NOT NULL DEFAULT 'draft' CHECK (status_po IN ('draft', 'dikirim', 'diterima', 'selesai', 'batal')),
  keterangan text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_po_bahan_user_date ON po_bahan (user_id, tanggal_po);

-- ============================================================================
-- 8. MENU IKSS / IKK
-- ============================================================================
CREATE TABLE IF NOT EXISTS menu_ikss (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  group_key text NOT NULL DEFAULT 'sd_besar',
  judul_lembar text NOT NULL DEFAULT 'IKSS Porsi Besar',
  hari_ke integer NOT NULL DEFAULT 1 CHECK (hari_ke >= 1),
  tanggal date,
  periode_label text NOT NULL DEFAULT '',
  nama_menu text NOT NULL DEFAULT '',
  jumlah_manfaat integer NOT NULL DEFAULT 0,
  energi_kkal numeric(10,2) NOT NULL DEFAULT 0,
  protein_g numeric(10,2) NOT NULL DEFAULT 0,
  lemak_g numeric(10,2) NOT NULL DEFAULT 0,
  kh_g numeric(10,2) NOT NULL DEFAULT 0,
  serat_g numeric(10,2) NOT NULL DEFAULT 0,
  posted boolean NOT NULL DEFAULT false,
  posted_at timestamptz,
  caption text NOT NULL DEFAULT '',
  photo_url text DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_menu_ikss_user_date ON menu_ikss (user_id, tanggal, hari_ke);

-- ============================================================================
-- 9. FORM SOP (7 Sub-Formulir)
-- ============================================================================
CREATE TABLE IF NOT EXISTS form_sop (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  sub_tab text NOT NULL CHECK (
    sub_tab IN (
      'organoleptik', 'pemorsian', 'sampel', 'penyimpanan',
      'suhu_masak', 'pendinginan', 'suhu_ompreng'
    )
  ),
  tanggal date,
  hari_ke integer NOT NULL DEFAULT 1 CHECK (hari_ke >= 1),
  kelompok_sasaran text NOT NULL DEFAULT '',
  nama_hidangan_menu text NOT NULL DEFAULT '',
  parameter_utama text NOT NULL DEFAULT '',
  nilai_uji text NOT NULL DEFAULT '',
  status_hasil text NOT NULL DEFAULT 'OK',
  petugas text NOT NULL DEFAULT '',
  catatan text NOT NULL DEFAULT '',
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_form_sop_user_subtab ON form_sop (user_id, sub_tab, tanggal);

-- ============================================================================
-- 10. ARSIP DOKUMEN
-- ============================================================================
CREATE TABLE IF NOT EXISTS arsip_dokumen (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  source text NOT NULL CHECK (source IN ('ikss', 'sop')),
  sub_type text NOT NULL DEFAULT '',
  title text NOT NULL,
  periode_label text NOT NULL DEFAULT '',
  sasaran_summary text NOT NULL DEFAULT '',
  is_auto_archive boolean NOT NULL DEFAULT false,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_arsip_dokumen_user ON arsip_dokumen (user_id, source, created_at DESC);

-- ============================================================================
-- 11. KOMENTAR & CATATAN PENGGUNA
-- ============================================================================
CREATE TABLE IF NOT EXISTS comments (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  comment text NOT NULL CHECK (char_length(comment) BETWEEN 1 AND 1000),
  author_name text DEFAULT '',
  author_email text DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  created_at_ms bigint NOT NULL DEFAULT (extract(epoch from now()) * 1000)::bigint
);

-- Migrasi aman bila tabel `comments` versi lama (tanpa user_id) sudah ada sebelumnya
ALTER TABLE comments
  ADD COLUMN IF NOT EXISTS id text,
  ADD COLUMN IF NOT EXISTS user_id text NOT NULL DEFAULT 'legacy_user',
  ADD COLUMN IF NOT EXISTS comment text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS author_name text DEFAULT '',
  ADD COLUMN IF NOT EXISTS author_email text DEFAULT '',
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS created_at_ms bigint NOT NULL DEFAULT (extract(epoch from now()) * 1000)::bigint;

UPDATE comments
SET id = 'cmt_legacy_' || substr(md5(random()::text || clock_timestamp()::text), 1, 12)
WHERE id IS NULL OR id = '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_comments_id_unique ON comments (id);
CREATE INDEX IF NOT EXISTS idx_comments_user_created ON comments (user_id, created_at_ms DESC);

-- ============================================================================
-- MIGRASI IDEMPOTEN: Kolom user_id, Indeks & Foreign Key Lintas Seluruh Tabel
-- ============================================================================
DO $$
DECLARE
  tbl text;
  fk_name text;
  idx_name text;
  user_tables text[] := ARRAY[
    'workspace_partitions',
    'sppg_profiles',
    'penerima_manfaat',
    'master_menu',
    'sandbox_gizi',
    'nilai_gizi_food_cost',
    'po_bahan',
    'menu_ikss',
    'form_sop',
    'arsip_dokumen',
    'user_media_assets',
    'comments'
  ];
  sppg_child_tables text[] := ARRAY[
    'penerima_manfaat',
    'master_menu',
    'nilai_gizi_food_cost',
    'po_bahan',
    'menu_ikss',
    'form_sop',
    'user_media_assets'
  ];
BEGIN
  FOREACH tbl IN ARRAY user_tables LOOP
    -- 1) Pastikan kolom user_id ada & tidak null
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS user_id text', tbl);
    EXECUTE format('UPDATE %I SET user_id = ''legacy_user'' WHERE user_id IS NULL OR user_id = ''''', tbl);
    EXECUTE format('ALTER TABLE %I ALTER COLUMN user_id SET DEFAULT ''legacy_user''', tbl);
    EXECUTE format('ALTER TABLE %I ALTER COLUMN user_id SET NOT NULL', tbl);

    -- 2) Pastikan setiap user_id lama terdaftar di tabel users sebelum pasang FK
    EXECUTE format(
      'INSERT INTO users (id) SELECT DISTINCT user_id FROM %I WHERE user_id IS NOT NULL AND user_id <> '''' ON CONFLICT (id) DO NOTHING',
      tbl
    );

    -- 3) Buat indeks user_id bila belum ada
    idx_name := 'idx_' || tbl || '_user_fk';
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I (user_id)', idx_name, tbl);

    -- 4) Pasang Foreign Key user_id -> users(id) ON DELETE CASCADE
    fk_name := 'fk_' || tbl || '_user';
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = fk_name) THEN
      EXECUTE format(
        'ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE',
        tbl, fk_name
      );
    END IF;
  END LOOP;

  -- Relasi opsional sppg_profile_id -> sppg_profiles(id) ON DELETE SET NULL
  FOREACH tbl IN ARRAY sppg_child_tables LOOP
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS sppg_profile_id text', tbl);
    idx_name := 'idx_' || tbl || '_sppg_profile_fk';
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I (sppg_profile_id)', idx_name, tbl);

    fk_name := 'fk_' || tbl || '_sppg_profile';
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = fk_name) THEN
      EXECUTE format(
        'ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (sppg_profile_id) REFERENCES sppg_profiles(id) ON DELETE SET NULL',
        tbl, fk_name
      );
    END IF;
  END LOOP;
END $$;

-- ============================================================================
-- SEED RESMI: 12 Kelompok Sasaran Juknis BGN No. 401.1/2025
-- ============================================================================
INSERT INTO rujukan_juknis_2025 (
  no, kode_sasaran, kelompok, distribusi, rujukan_akg,
  energi_min, energi_max, protein_min, protein_max,
  lemak_min, lemak_max, kh_min, kh_max, sumber_regulasi
) VALUES
  (1,  'tk_paud_lb',          'Siswa TK/PAUD/LB',             'Pagi',  '20-25%', 280, 350,  5.0,  6.3, 10.0, 12.5,  44.0,  55.0, 'Juknis BGN No. 401.1/2025'),
  (2,  'sd_kecil',            'Siswa SD/MI/SLB Kelas 1-3',    'Pagi',  '20-25%', 330, 413,  8.0, 10.0, 11.0, 13.8,  50.0,  62.5, 'Juknis BGN No. 401.1/2025'),
  (3,  'sd_besar',            'Siswa SD/MI/SLB Kelas 4-6',    'Siang', '30-35%', 585, 683, 15.8, 18.4, 19.5, 22.8,  87.0, 101.5, 'Juknis BGN No. 401.1/2025'),
  (4,  'smp',                 'Siswa SMP/MTS/SMPLB',          'Siang', '30-35%', 668, 779, 20.3, 23.6, 22.5, 26.3,  97.7, 113.8, 'Juknis BGN No. 401.1/2025'),
  (5,  'sma',                 'Siswa SMA/SMK/MK/MASMALB',     'Siang', '30-35%', 713, 831, 21.0, 24.5, 22.5, 26.3, 105.0, 122.5, 'Juknis BGN No. 401.1/2025'),
  (6,  'pendidik',            'Pendidik',                     'Siang', '30-35%', 713, 831, 21.0, 24.5, 22.5, 26.3, 105.0, 122.5, 'Juknis BGN No. 401.1/2025'),
  (7,  'tenaga_kependidikan', 'Tenaga Pendidikan',            'Siang', '30-35%', 713, 831, 21.0, 24.5, 22.5, 26.3, 105.0, 122.5, 'Juknis BGN No. 401.1/2025'),
  (8,  'anak_balita',         'Anak Balita',                  'Siang', '30-35%', 405, 473,  6.0,  7.0, 13.5, 15.8,  64.5,  75.3, 'Juknis BGN No. 401.1/2025'),
  (9,  'anak_balita_13_59',   'Anak Balita Usia 13-59 Bulan', 'Siang', '20-25%', 270, 338,  4.0,  5.0,  9.0, 11.3,  43.0,  53.8, 'Juknis BGN No. 401.1/2025'),
  (10, 'balita_6_11',         'Balita 6-11 Bulan',            'Siang', '30-35%', 240, 280,  4.5,  5.2, 10.5, 12.2,  31.5,  36.7, 'Juknis BGN No. 401.1/2025'),
  (11, 'ibu_hamil',           'Ibu Hamil',                    'Siang', '30-35%', 753, 879, 22.1, 25.8, 20.2, 23.6, 118.5, 138.3, 'Juknis BGN No. 401.1/2025'),
  (12, 'ibu_menyusui',        'Ibu Menyusui',                 'Siang', '30-35%', 782, 912, 26.3, 30.6, 20.2, 23.5, 123.0, 143.5, 'Juknis BGN No. 401.1/2025')
ON CONFLICT (no) DO UPDATE SET
  kelompok = EXCLUDED.kelompok,
  distribusi = EXCLUDED.distribusi,
  rujukan_akg = EXCLUDED.rujukan_akg,
  energi_min = EXCLUDED.energi_min,
  energi_max = EXCLUDED.energi_max,
  protein_min = EXCLUDED.protein_min,
  protein_max = EXCLUDED.protein_max,
  lemak_min = EXCLUDED.lemak_min,
  lemak_max = EXCLUDED.lemak_max,
  kh_min = EXCLUDED.kh_min,
  kh_max = EXCLUDED.kh_max,
  sumber_regulasi = EXCLUDED.sumber_regulasi,
  updated_at = now();
