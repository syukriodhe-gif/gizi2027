-- ============================================================================
-- SISPERMBG — Migrasi Multi-Tenant Shared Schema + Row-Level Security (RLS)
-- Database: Neon PostgreSQL (IDEMPOTEN — aman dijalankan berulang kali)
--
-- Prinsip:
--   1. Satu database Neon, semua tenant berbagi skema dengan kolom tenant_id.
--   2. Identitas terpusat di Auth / Backend menggunakan LOWER(TRIM(email)).
--   3. Row-Level Security (RLS) aktif + FORCE di tabel operasional.
--   4. Setiap query/mutasi wajib dijalankan dalam 1 transaksi:
--        BEGIN;
--        SELECT set_config('app.current_tenant_id', '<tenant_uuid>', true);
--        ... QUERY / INSERT / UPDATE / DELETE ...
--        COMMIT;
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Tabel Tenant (unit / SPPG / organisasi)
CREATE TABLE IF NOT EXISTS tenants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text UNIQUE NOT NULL,
  name text NOT NULL,
  id_sppg text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tenants_slug ON tenants (slug);

-- 2. Pastikan tabel users mendukung last_active_tenant_id & indeks email ter-normalisasi
CREATE TABLE IF NOT EXISTS users (
  id text PRIMARY KEY,
  email text NOT NULL DEFAULT '',
  display_name text NOT NULL DEFAULT '',
  role text NOT NULL DEFAULT 'USER' CHECK (role IN ('USER', 'ADMIN')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS last_active_tenant_id uuid REFERENCES tenants(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_users_email_lower ON users (LOWER(TRIM(email)));
CREATE INDEX IF NOT EXISTS idx_users_last_active_tenant ON users (last_active_tenant_id);

-- 3. Pemetaan Keanggotaan User <-> Tenant (1 email bisa punya 1 atau lebih tenant)
CREATE TABLE IF NOT EXISTS tenant_members (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('owner', 'admin', 'supervisor', 'member', 'viewer')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_tenant_members_user_id ON tenant_members (user_id);

-- 4. Tabel Log Operasional Multi-Tenant (menu, HACCP, suhu, stok, PM, foodcost, dll.)
--    Dilengkapi idempotency_key agar antrean offline HP tidak menggandakan data.
CREATE TABLE IF NOT EXISTS operational_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  created_by text NOT NULL REFERENCES users(id),
  module text NOT NULL DEFAULT 'general',
  log_date date,
  idempotency_key text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_operational_logs_tenant_idempotency UNIQUE (tenant_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_operational_logs_tenant ON operational_logs (tenant_id);
CREATE INDEX IF NOT EXISTS idx_operational_logs_tenant_module_date
  ON operational_logs (tenant_id, module, log_date DESC, updated_at DESC);

-- 5. Row-Level Security (RLS) pada operational_logs
ALTER TABLE operational_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE operational_logs FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_policy ON operational_logs;
CREATE POLICY tenant_isolation_policy ON operational_logs
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- 6. Trigger updated_at otomatis (aman jika fungsi touch_updated_at sudah ada)
CREATE OR REPLACE FUNCTION touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_tenants_updated_at ON tenants;
CREATE TRIGGER trg_tenants_updated_at
  BEFORE UPDATE ON tenants
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

DROP TRIGGER IF EXISTS trg_operational_logs_updated_at ON operational_logs;
CREATE TRIGGER trg_operational_logs_updated_at
  BEFORE UPDATE ON operational_logs
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
