-- ============================================================================
-- SISPERMBG — Skema Relasional 9 Modul untuk Supabase PostgreSQL
-- Jalankan file ini di Supabase Dashboard -> SQL Editor -> New Query -> Run
--
-- Kompatibel dengan /supabase/schema.sql (menggunakan fungsi helper
-- public.is_active_admin_user() & public.touch_updated_at()).
-- Jika dijalankan terpisah tanpa /supabase/schema.sql, helper dasar dibuat
-- otomatis agar skrip tetap idempoten & bebas error.
-- ============================================================================

create extension if not exists pgcrypto;

-- Helper aman jika schema.sql utama belum dijalankan
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Helper cek admin aman (tidak menimpa jika sudah ada di schema.sql)
do $$
begin
  if not exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'is_active_admin_user'
  ) then
    execute $fn$
      create function public.is_active_admin_user()
      returns boolean
      language sql
      stable
      security definer
      set search_path = public
      as $body$
        select auth.uid() is not null
          and lower(coalesce(auth.jwt() ->> 'email', '')) in (
            'syukriyusuf82@gmail.com',
            'sukriyusuf82@gmail.com',
            'syukriyusuf00@gmail.com'
          );
      $body$;
    $fn$;
  end if;
end $$;

-- ============================================================================
-- 1. PROFIL SPPG
-- ============================================================================
create table if not exists public.sppg_profiles (
  id text primary key,
  user_id text not null,
  id_sppg text not null default '',
  nama_lembaga text not null,
  alamat text not null default '',
  kab_kota text not null default '',
  provinsi text not null default '',
  no_hp_sppi text not null default '',
  nama_kepala text not null default '',
  nama_ahli_gizi text not null default '',
  nama_yayasan text not null default '',
  ketua_yayasan text not null default '',
  nama_akuntan text not null default '',
  nama_chef text not null default '',
  nama_asisten_lapangan text not null default '',
  tahun_anggaran text not null default '',
  awal_periode_berikutnya text not null default '',
  periode_dates jsonb not null default '[]'::jsonb,
  kop_line1 text not null default 'BADAN GIZI NASIONAL',
  kop_line2 text not null default 'SATUAN PELAYANAN PEMENUHAN GIZI',
  paper_size text not null default 'A4' check (paper_size in ('A4', 'F4')),
  onboarding_completed boolean not null default false,
  is_locked boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_sppg_profiles_user_id on public.sppg_profiles (user_id);
create index if not exists idx_sppg_profiles_id_sppg on public.sppg_profiles (id_sppg);

-- ============================================================================
-- 2. RUJUKAN JUKNIS 2025 (Standar Baku BGN No. 401.1/2025)
-- ============================================================================
create table if not exists public.rujukan_juknis_2025 (
  no integer primary key,
  kode_sasaran text not null unique,
  kelompok text not null,
  distribusi text not null default 'Siang',
  rujukan_akg text not null default '30-35%',
  energi_min numeric(8,2) not null default 0,
  energi_max numeric(8,2) not null default 0,
  protein_min numeric(8,2) not null default 0,
  protein_max numeric(8,2) not null default 0,
  lemak_min numeric(8,2) not null default 0,
  lemak_max numeric(8,2) not null default 0,
  kh_min numeric(8,2) not null default 0,
  kh_max numeric(8,2) not null default 0,
  serat_min numeric(8,2),
  serat_max numeric(8,2),
  sumber_regulasi text not null default 'Juknis BGN No. 401.1/2025',
  updated_at timestamptz not null default now()
);

-- ============================================================================
-- 3. PENERIMA MANFAAT
-- ============================================================================
create table if not exists public.penerima_manfaat (
  id text primary key,
  user_id text not null,
  id_sppg text not null default '',
  hari_ke integer not null default 1 check (hari_ke >= 1),
  tanggal date,
  nama_unit text not null,
  alamat_desa text not null default '',
  tipe_unit text not null check (tipe_unit in ('sekolah', 'tiga_b', 'tenaga', 'sampel')),
  kategori text not null check (
    kategori in (
      'tk_paud_lb',
      'sd_mi_slb',
      'smp_mts_smplb',
      'sma_smk_ma',
      'pendidik',
      'tenaga_kependidikan',
      'posyandu_3b',
      'sampel'
    )
  ),
  balita_target_id text default '',
  porsi_besar integer not null default 0 check (porsi_besar >= 0),
  porsi_kecil integer not null default 0 check (porsi_kecil >= 0),
  bumil integer not null default 0 check (bumil >= 0),
  busui integer not null default 0 check (busui >= 0),
  balita integer not null default 0 check (balita >= 0),
  mp_asi integer not null default 0 check (mp_asi >= 0),
  alergi_besar integer not null default 0 check (alergi_besar >= 0),
  alergi_kecil integer not null default 0 check (alergi_kecil >= 0),
  sampel_besar integer not null default 0 check (sampel_besar >= 0),
  sampel_kecil integer not null default 0 check (sampel_kecil >= 0),
  updated_at timestamptz not null default now()
);

create index if not exists idx_penerima_manfaat_user_date on public.penerima_manfaat (user_id, tanggal, hari_ke);
create index if not exists idx_penerima_manfaat_kategori on public.penerima_manfaat (kategori);

-- ============================================================================
-- 4. MASTER MENU
-- ============================================================================
create table if not exists public.master_menu (
  id text primary key,
  user_id text not null,
  plan_id text not null default 'default',
  plan_title text not null default 'Menu Utama',
  diet_type text not null default 'Standar' check (diet_type in ('Standar', 'Alergi', 'Kering', 'MP-ASI')),
  sasaran_ids text not null default '',
  hari_ke integer not null default 1 check (hari_ke >= 1),
  tanggal date,
  nama_menu text not null,
  karbohidrat text not null default '',
  lauk_hewani text not null default '',
  lauk_nabati text not null default '',
  sayur text not null default '',
  buah text not null default '',
  susu text default '',
  durasi_tipe text not null default '1_minggu',
  hari_kerja_per_minggu integer not null default 5 check (hari_kerja_per_minggu in (5, 6, 7)),
  last_sent_at timestamptz,
  updated_at timestamptz not null default now()
);

create index if not exists idx_master_menu_user_date on public.master_menu (user_id, tanggal, hari_ke);
create index if not exists idx_master_menu_plan on public.master_menu (user_id, plan_id);

-- ============================================================================
-- 5. SANDBOX GIZI (Koleksi Menu & Standar Resep)
-- ============================================================================
create table if not exists public.sandbox_gizi (
  id text primary key,
  user_id text not null,
  tipe_entri text not null default 'koleksi_menu' check (tipe_entri in ('koleksi_menu', 'standar_resep')),
  kategori_resep text default '',
  nama_menu_resep text not null,
  jenis_menu text not null default 'Basah',
  rujukan_akg_type text not null default 'sd_besar',
  sasaran_ids text not null default '',
  tkpi_id text not null default '',
  nama_bahan text not null,
  berat_bb numeric(10,2) not null default 0,
  satuan_po text not null default 'KG',
  harga_satuan numeric(12,2) not null default 0,
  bdd numeric(6,2) not null default 100,
  energi_kkal numeric(10,2) not null default 0,
  protein_g numeric(10,2) not null default 0,
  lemak_g numeric(10,2) not null default 0,
  kh_g numeric(10,2) not null default 0,
  serat_g numeric(10,2) not null default 0,
  est_harga_porsi numeric(12,2) not null default 0,
  catatan text not null default '',
  updated_at timestamptz not null default now()
);

create index if not exists idx_sandbox_gizi_user_menu on public.sandbox_gizi (user_id, tipe_entri, nama_menu_resep);

-- ============================================================================
-- 6. NILAI GIZI DAN FOOD COST
-- ============================================================================
create table if not exists public.nilai_gizi_food_cost (
  id text primary key,
  user_id text not null,
  hari_ke integer not null default 1 check (hari_ke >= 1),
  tanggal date,
  jenis_menu text not null default 'Basah' check (
    jenis_menu in ('Basah', 'Alergi', 'Kering', 'MP-ASI', '3B-Basah', '3B-Alergi', '3B-Kering')
  ),
  kategori_label text not null default 'Porsi Besar',
  porsi_tipe text not null default 'besar' check (porsi_tipe in ('besar', 'kecil')),
  nama_menu text not null default '',
  tkpi_id text not null default '',
  nama_bahan text not null,
  berat_bb numeric(10,2) not null default 0,
  satuan_po text not null default 'KG',
  harga_satuan numeric(12,2) not null default 0,
  formula text not null default 'kg' check (formula in ('kg', 'potong', 'ekor', 'buah', 'butir')),
  bdd numeric(6,2) not null default 100,
  bk_gram numeric(10,2) not null default 0,
  jumlah_manfaat integer not null default 0,
  buffer_pct numeric(6,2) not null default 2.5,
  bumbu_pct numeric(6,2) not null default 10,
  energi_kkal numeric(10,2) not null default 0,
  protein_g numeric(10,2) not null default 0,
  lemak_g numeric(10,2) not null default 0,
  kh_g numeric(10,2) not null default 0,
  serat_g numeric(10,2) not null default 0,
  total_kebutuhan_kg numeric(12,3) not null default 0,
  total_harga numeric(14,2) not null default 0,
  updated_at timestamptz not null default now()
);

create index if not exists idx_food_cost_user_date on public.nilai_gizi_food_cost (user_id, tanggal, hari_ke);
create index if not exists idx_food_cost_jenis on public.nilai_gizi_food_cost (user_id, jenis_menu, porsi_tipe);

-- ============================================================================
-- 7. PO BAHAN (Nota Pesanan Logistik)
-- ============================================================================
create table if not exists public.po_bahan (
  id text primary key,
  user_id text not null,
  nomor_po text not null,
  tanggal_po date not null,
  nama_sheet text not null default 'Nota Pesanan Harian',
  nama_pemasok text not null default '',
  kontak_pemasok text not null default '',
  kategori_bahan text not null default 'Bahan Utama',
  nama_bahan text not null,
  jumlah numeric(12,3) not null default 0,
  satuan text not null default 'KG',
  harga_satuan numeric(12,2) not null default 0,
  total_harga numeric(14,2) not null default 0,
  status_po text not null default 'draft' check (status_po in ('draft', 'dikirim', 'diterima', 'selesai', 'batal')),
  keterangan text not null default '',
  updated_at timestamptz not null default now()
);

create index if not exists idx_po_bahan_user_date on public.po_bahan (user_id, tanggal_po);
create index if not exists idx_po_bahan_nomor on public.po_bahan (user_id, nomor_po);

-- ============================================================================
-- 8. MENU IKSS (Rekap Nilai Gizi & Dokumentasi Foto Menu)
-- ============================================================================
create table if not exists public.menu_ikss (
  id text primary key,
  user_id text not null,
  group_key text not null default 'sd_besar',
  judul_lembar text not null default 'IKSS Porsi Besar',
  hari_ke integer not null default 1 check (hari_ke >= 1),
  tanggal date,
  periode_label text not null default '',
  nama_menu text not null default '',
  jumlah_manfaat integer not null default 0,
  energi_kkal numeric(10,2) not null default 0,
  protein_g numeric(10,2) not null default 0,
  lemak_g numeric(10,2) not null default 0,
  kh_g numeric(10,2) not null default 0,
  serat_g numeric(10,2) not null default 0,
  posted boolean not null default false,
  posted_at timestamptz,
  caption text not null default '',
  photo_url text default '',
  updated_at timestamptz not null default now()
);

create index if not exists idx_menu_ikss_user_date on public.menu_ikss (user_id, tanggal, hari_ke);
create index if not exists idx_menu_ikss_group on public.menu_ikss (user_id, group_key);

-- ============================================================================
-- 9. FORM SOP (7 Sub-Formulir Operasional SPPG)
-- ============================================================================
create table if not exists public.form_sop (
  id text primary key,
  user_id text not null,
  sub_tab text not null check (
    sub_tab in (
      'organoleptik',
      'pemorsian',
      'sampel',
      'penyimpanan',
      'suhu_masak',
      'pendinginan',
      'suhu_ompreng'
    )
  ),
  tanggal date,
  hari_ke integer not null default 1 check (hari_ke >= 1),
  kelompok_sasaran text not null default '',
  nama_hidangan_menu text not null default '',
  parameter_utama text not null default '',
  nilai_pengukuran text not null default '',
  status_hasil text not null default 'aman' check (status_hasil in ('aman', 'ok', 'nok', 'tidak_aman', 'belum')),
  waktu_uji text not null default '',
  zona_waktu text not null default 'WIB' check (zona_waktu in ('WIB', 'WITA', 'WIT')),
  nama_pemeriksa text not null default '',
  jabatan_pemeriksa text not null default '',
  keterangan text not null default '',
  detail_json jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create index if not exists idx_form_sop_user_subtab_date on public.form_sop (user_id, sub_tab, tanggal);

-- ============================================================================
-- Trigger otomatis updated_at untuk semua tabel
-- ============================================================================
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'sppg_profiles',
    'rujukan_juknis_2025',
    'penerima_manfaat',
    'master_menu',
    'sandbox_gizi',
    'nilai_gizi_food_cost',
    'po_bahan',
    'menu_ikss',
    'form_sop'
  ] loop
    execute format('drop trigger if exists trg_%I_touch on public.%I;', tbl, tbl);
    execute format(
      'create trigger trg_%I_touch before insert or update on public.%I for each row execute function public.touch_updated_at();',
      tbl, tbl
    );
  end loop;
end $$;

-- ============================================================================
-- Row Level Security (RLS)
-- ============================================================================
alter table public.sppg_profiles enable row level security;
alter table public.rujukan_juknis_2025 enable row level security;
alter table public.penerima_manfaat enable row level security;
alter table public.master_menu enable row level security;
alter table public.sandbox_gizi enable row level security;
alter table public.nilai_gizi_food_cost enable row level security;
alter table public.po_bahan enable row level security;
alter table public.menu_ikss enable row level security;
alter table public.form_sop enable row level security;

-- Rujukan Juknis 2025: baca publik, tulis khusus admin
drop policy if exists "rujukan_juknis_select_public" on public.rujukan_juknis_2025;
create policy "rujukan_juknis_select_public"
on public.rujukan_juknis_2025 for select
to anon, authenticated
using (true);

drop policy if exists "rujukan_juknis_write_admin" on public.rujukan_juknis_2025;
create policy "rujukan_juknis_write_admin"
on public.rujukan_juknis_2025 for all
to authenticated
using (public.is_active_admin_user())
with check (public.is_active_admin_user());

-- Kebijakan isolasi per pengguna (user_id) untuk 8 tabel operasional
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'sppg_profiles',
    'penerima_manfaat',
    'master_menu',
    'sandbox_gizi',
    'nilai_gizi_food_cost',
    'po_bahan',
    'menu_ikss',
    'form_sop'
  ] loop
    execute format('drop policy if exists %I on public.%I;', tbl || '_select_own_or_admin', tbl);
    execute format(
      'create policy %I on public.%I for select to authenticated using (user_id = auth.uid()::text or public.is_active_admin_user());',
      tbl || '_select_own_or_admin', tbl
    );

    execute format('drop policy if exists %I on public.%I;', tbl || '_insert_own_or_admin', tbl);
    execute format(
      'create policy %I on public.%I for insert to authenticated with check (user_id = auth.uid()::text or public.is_active_admin_user());',
      tbl || '_insert_own_or_admin', tbl
    );

    execute format('drop policy if exists %I on public.%I;', tbl || '_update_own_or_admin', tbl);
    execute format(
      'create policy %I on public.%I for update to authenticated using (user_id = auth.uid()::text or public.is_active_admin_user()) with check (user_id = auth.uid()::text or public.is_active_admin_user());',
      tbl || '_update_own_or_admin', tbl
    );

    execute format('drop policy if exists %I on public.%I;', tbl || '_delete_own_or_admin', tbl);
    execute format(
      'create policy %I on public.%I for delete to authenticated using (user_id = auth.uid()::text or public.is_active_admin_user());',
      tbl || '_delete_own_or_admin', tbl
    );
  end loop;
end $$;
