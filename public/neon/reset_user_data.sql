-- ============================================================================
-- SISPERMBG — Reset Seluruh Data Operasional Pengguna di Neon PostgreSQL
-- Proyek Neon: https://console.neon.tech/app/projects/morning-sea-40284138/branches
--
-- PERINGATAN:
--   Skrip ini MENGOSONGKAN seluruh data operasional pengguna di database Neon
--   (Profil SPPG, PM, Master Menu, Sandbox Gizi, Food Cost, PO Bahan, Menu IKSS,
--   Form SOP, Arsip Dokumen, Komentar, dan Partisi Workspace).
--   Tabel referensi resmi `rujukan_juknis_2025` (12 kelompok BGN) TETAP AMAN.
-- ============================================================================

BEGIN;

TRUNCATE TABLE
  workspace_partitions,
  penerima_manfaat,
  master_menu,
  sandbox_gizi,
  nilai_gizi_food_cost,
  po_bahan,
  menu_ikss,
  form_sop,
  arsip_dokumen,
  comments,
  sppg_profiles
CASCADE;

COMMIT;

-- Untuk mereset SATU akun pengguna saja (ganti <USER_UID>):
-- DELETE FROM workspace_partitions WHERE user_id = '<USER_UID>';
-- DELETE FROM sppg_profiles WHERE user_id = '<USER_UID>';
-- DELETE FROM penerima_manfaat WHERE user_id = '<USER_UID>';
-- DELETE FROM master_menu WHERE user_id = '<USER_UID>';
-- DELETE FROM sandbox_gizi WHERE user_id = '<USER_UID>';
-- DELETE FROM nilai_gizi_food_cost WHERE user_id = '<USER_UID>';
-- DELETE FROM po_bahan WHERE user_id = '<USER_UID>';
-- DELETE FROM menu_ikss WHERE user_id = '<USER_UID>';
-- DELETE FROM form_sop WHERE user_id = '<USER_UID>';
-- DELETE FROM arsip_dokumen WHERE user_id = '<USER_UID>';
-- DELETE FROM comments WHERE user_id = '<USER_UID>';
