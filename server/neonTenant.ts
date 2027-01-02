/**
 * Multi-Tenant Neon PostgreSQL + Row-Level Security (RLS) helper.
 *
 * Security & architecture guarantees:
 * - Reads DATABASE_URL exclusively from server-side process.env.
 * - Normalizes emails with LOWER(TRIM(email)) to prevent duplicate accounts across devices.
 * - Every tenant-scoped read/write verifies membership in tenant_members on the server
 *   and executes inside a single atomic transaction setting local app.current_tenant_id
 *   via parameterized set_config(..., true) so pooled connections never leak tenant context.
 * - Supports idempotency_key on operational_logs for duplicate-free offline mobile retries.
 */

import crypto from "node:crypto";
import { neon } from "@neondatabase/serverless";
import { isNeonConfigured } from "./neonDb.ts";

export type TenantRole = "owner" | "admin" | "supervisor" | "member" | "viewer";

export interface TenantInfo {
  id: string;
  slug: string;
  name: string;
  idSppg: string;
  role: TenantRole;
  createdAt: string;
}

export interface TenantContextResult {
  ok: boolean;
  neonConfigured: boolean;
  userId: string;
  email: string;
  activeTenant: TenantInfo | null;
  tenants: TenantInfo[];
  autoCreated?: boolean;
  error?: string;
}

export interface OperationalLogRecord {
  id: string;
  tenantId: string;
  createdBy: string;
  module: string;
  logDate: string | null;
  idempotencyKey: string | null;
  payload: Record<string, any>;
  createdAt: string;
  updatedAt: string;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE_USER_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const SAFE_MODULE_PATTERN = /^[a-zA-Z0-9_-]{1,48}$/;
const SAFE_IDEMPOTENCY_PATTERN = /^[a-zA-Z0-9_.:-]{4,128}$/;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const WRITE_ROLES = new Set<TenantRole>(["owner", "admin", "supervisor", "member"]);

let tenantSchemaReadyForUrl = "";
let tenantSchemaInFlight: Promise<boolean> | null = null;

const getNeonUrl = (): string => {
  const raw =
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.NEON_DATABASE_URL ||
    "";
  return raw.trim();
};

const getSql = () => {
  const url = getNeonUrl();
  if (!url) {
    throw new Error("DATABASE_URL belum diatur di server.");
  }
  return neon(url);
};

const normalizeEmail = (raw?: string): string => String(raw || "").trim().toLowerCase();

const clampText = (raw: unknown, maxLen: number): string =>
  String(raw ?? "").trim().slice(0, maxLen);

const slugifyTenant = (rawName: string, fallbackSeed: string): string => {
  const base = rawName
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36);
  const seed = crypto
    .createHash("sha256")
    .update(fallbackSeed)
    .digest("hex")
    .slice(0, 10);
  return base ? `${base}-${seed}` : `sppg-${seed}`;
};

const TENANT_SCHEMA_STATEMENTS: string[] = [
  `CREATE EXTENSION IF NOT EXISTS pgcrypto`,
  `CREATE TABLE IF NOT EXISTS tenants (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    slug text UNIQUE NOT NULL,
    name text NOT NULL,
    id_sppg text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_tenants_slug ON tenants (slug)`,
  `CREATE TABLE IF NOT EXISTS users (
    id text PRIMARY KEY,
    email text NOT NULL DEFAULT '',
    display_name text NOT NULL DEFAULT '',
    role text NOT NULL DEFAULT 'USER' CHECK (role IN ('USER', 'ADMIN')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at timestamptz`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS last_active_tenant_id uuid REFERENCES tenants(id) ON DELETE SET NULL`,
  `CREATE INDEX IF NOT EXISTS idx_users_email_lower ON users (LOWER(TRIM(email)))`,
  `CREATE INDEX IF NOT EXISTS idx_users_last_active_tenant ON users (last_active_tenant_id)`,
  `CREATE TABLE IF NOT EXISTS tenant_members (
    tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role text NOT NULL CHECK (role IN ('owner', 'admin', 'supervisor', 'member', 'viewer')),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, user_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_tenant_members_user_id ON tenant_members (user_id)`,
  `CREATE TABLE IF NOT EXISTS operational_logs (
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
  )`,
  `CREATE INDEX IF NOT EXISTS idx_operational_logs_tenant ON operational_logs (tenant_id)`,
  `CREATE INDEX IF NOT EXISTS idx_operational_logs_tenant_module_date ON operational_logs (tenant_id, module, log_date DESC, updated_at DESC)`,
  `ALTER TABLE operational_logs ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE operational_logs FORCE ROW LEVEL SECURITY`,
  `DROP POLICY IF EXISTS tenant_isolation_policy ON operational_logs`,
  `CREATE POLICY tenant_isolation_policy ON operational_logs
     USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
     WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)`,
];

export async function ensureTenantSchemaReady(): Promise<boolean> {
  if (!isNeonConfigured()) return false;
  const url = getNeonUrl();
  if (tenantSchemaReadyForUrl === url) return true;
  if (tenantSchemaInFlight) return tenantSchemaInFlight;

  tenantSchemaInFlight = (async () => {
    try {
      const sql = getSql();
      for (const stmt of TENANT_SCHEMA_STATEMENTS) {
        await sql.query(stmt);
      }
      tenantSchemaReadyForUrl = url;
      return true;
    } catch (err) {
      console.error(
        "[NeonTenant] Schema bootstrap warning:",
        err instanceof Error ? err.message : String(err)
      );
      return false;
    } finally {
      tenantSchemaInFlight = null;
    }
  })();

  return tenantSchemaInFlight;
}

const VALID_TENANT_ROLES = new Set<string>(["owner", "admin", "supervisor", "member", "viewer"]);

const mapTenantRow = (r: Record<string, any>): TenantInfo => ({
  id: String(r.id),
  slug: String(r.slug || ""),
  name: String(r.name || "SPPG"),
  idSppg: String(r.id_sppg || ""),
  role: (VALID_TENANT_ROLES.has(String(r.role))
    ? String(r.role)
    : "member") as TenantRole,
  createdAt: String(r.created_at || new Date().toISOString()),
});

export async function getTenantMemberRole(
  userId: string,
  tenantId: string
): Promise<TenantRole | null> {
  if (!isNeonConfigured() || !SAFE_USER_ID_PATTERN.test(userId) || !UUID_PATTERN.test(tenantId)) {
    return null;
  }
  const sql = getSql();
  const rows = (await sql.query(
    `SELECT role FROM tenant_members WHERE user_id = $1 AND tenant_id = $2 LIMIT 1`,
    [userId, tenantId]
  )) as Array<{ role: string }>;
  const raw = rows[0]?.role;
  if (!raw) return null;
  return (VALID_TENANT_ROLES.has(raw) ? raw : null) as TenantRole | null;
}

async function ensureUserRow(params: {
  userId: string;
  email: string;
  displayName?: string;
  isAdmin?: boolean;
}): Promise<{ lastActiveTenantId: string | null }> {
  const sql = getSql();
  const cleanEmail = normalizeEmail(params.email);
  const cleanName = clampText(params.displayName, 160);
  const roleVal = params.isAdmin ? "ADMIN" : "USER";

  const rows = (await sql.query(
    `INSERT INTO users (id, email, display_name, role, last_login_at, updated_at)
     VALUES ($1, $2, $3, $4, now(), now())
     ON CONFLICT (id) DO UPDATE SET
       email = CASE WHEN EXCLUDED.email <> '' THEN EXCLUDED.email ELSE users.email END,
       display_name = CASE WHEN EXCLUDED.display_name <> '' THEN EXCLUDED.display_name ELSE users.display_name END,
       role = CASE WHEN EXCLUDED.role = 'ADMIN' THEN 'ADMIN' ELSE users.role END,
       last_login_at = now(),
       updated_at = now()
     RETURNING last_active_tenant_id`,
    [params.userId, cleanEmail, cleanName, roleVal]
  )) as Array<{ last_active_tenant_id: string | null }>;

  return {
    lastActiveTenantId: rows[0]?.last_active_tenant_id ? String(rows[0].last_active_tenant_id) : null,
  };
}

export async function resolveTenantContextForUser(params: {
  userId: string;
  email: string;
  displayName?: string;
  namaSPPG?: string;
  idSPPG?: string;
  isAdmin?: boolean;
  preferredTenantId?: string | null;
}): Promise<TenantContextResult> {
  const cleanEmail = normalizeEmail(params.email);
  if (!isNeonConfigured()) {
    return {
      ok: false,
      neonConfigured: false,
      userId: params.userId,
      email: cleanEmail,
      activeTenant: null,
      tenants: [],
      error: "DATABASE_URL belum diatur di server.",
    };
  }
  if (!SAFE_USER_ID_PATTERN.test(params.userId)) {
    return {
      ok: false,
      neonConfigured: true,
      userId: params.userId,
      email: cleanEmail,
      activeTenant: null,
      tenants: [],
      error: "Identitas pengguna tidak valid.",
    };
  }

  try {
    const ready = await ensureTenantSchemaReady();
    if (!ready) {
      return {
        ok: false,
        neonConfigured: true,
        userId: params.userId,
        email: cleanEmail,
        activeTenant: null,
        tenants: [],
        error: "Gagal menyiapkan tabel multi-tenant di Neon.",
      };
    }

    const sql = getSql();
    const userState = await ensureUserRow({
      userId: params.userId,
      email: cleanEmail,
      displayName: params.displayName,
      isAdmin: params.isAdmin,
    });

    // Fetch SPPG name hint if caller didn't pass one
    let sppgNameHint = clampText(params.namaSPPG, 160);
    let sppgIdHint = clampText(params.idSPPG, 64);
    if (!sppgNameHint) {
      try {
        const sppgRows = (await sql.query(
          `SELECT nama_lembaga, id_sppg FROM sppg_profiles WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 1`,
          [params.userId]
        )) as Array<{ nama_lembaga: string; id_sppg: string }>;
        if (sppgRows[0]) {
          sppgNameHint = clampText(sppgRows[0].nama_lembaga, 160);
          sppgIdHint = sppgIdHint || clampText(sppgRows[0].id_sppg, 64);
        }
      } catch {
        // sppg_profiles may not exist yet on fresh DB
      }
    }

    let memberRows = (await sql.query(
      `SELECT t.id, t.slug, t.name, t.id_sppg, tm.role, t.created_at
       FROM tenant_members tm
       INNER JOIN tenants t ON t.id = tm.tenant_id
       WHERE tm.user_id = $1
       ORDER BY t.created_at ASC`,
      [params.userId]
    )) as Array<Record<string, any>>;

    let autoCreated = false;
    if (memberRows.length === 0) {
      const emailPrefix = cleanEmail.split("@")[0] || "sppg";
      const defaultName = sppgNameHint || `SPPG ${emailPrefix.toUpperCase().slice(0, 24)}`;
      const slug = slugifyTenant(sppgNameHint || emailPrefix, params.userId);
      const inserted = (await sql.query(
        `INSERT INTO tenants (slug, name, id_sppg)
         VALUES ($1, $2, $3)
         ON CONFLICT (slug) DO NOTHING
         RETURNING id, slug, name, id_sppg, created_at`,
        [slug, defaultName, sppgIdHint]
      )) as Array<Record<string, any>>;
      let tRow = inserted[0];
      if (!tRow?.id) {
        // Re-read only if this user already belongs to that tenant (prevents cross-user conflict takeover)
        const existingMemberRows = (await sql.query(
          `SELECT t.id, t.slug, t.name, t.id_sppg, t.created_at
           FROM tenants t
           INNER JOIN tenant_members tm ON tm.tenant_id = t.id
           WHERE t.slug = $1 AND tm.user_id = $2
           LIMIT 1`,
          [slug, params.userId]
        )) as Array<Record<string, any>>;
        tRow = existingMemberRows[0];
      }
      if (tRow?.id) {
        await sql.query(
          `INSERT INTO tenant_members (tenant_id, user_id, role)
           VALUES ($1, $2, 'owner')
           ON CONFLICT (tenant_id, user_id) DO NOTHING`,
          [tRow.id, params.userId]
        );
        await sql.query(
          `UPDATE users SET last_active_tenant_id = $1, updated_at = now() WHERE id = $2`,
          [tRow.id, params.userId]
        );
        memberRows = [{ ...tRow, role: "owner" }];
        autoCreated = inserted.length > 0;
      }
    }

    const tenants = memberRows.map(mapTenantRow);
    let activeTenant: TenantInfo | null = null;

    if (params.preferredTenantId && UUID_PATTERN.test(params.preferredTenantId)) {
      activeTenant = tenants.find((t) => t.id === params.preferredTenantId) || null;
    }
    if (!activeTenant && userState.lastActiveTenantId) {
      activeTenant = tenants.find((t) => t.id === userState.lastActiveTenantId) || null;
    }
    if (!activeTenant && tenants.length > 0) {
      activeTenant = tenants[0];
      await sql.query(
        `UPDATE users SET last_active_tenant_id = $1, updated_at = now() WHERE id = $2`,
        [activeTenant.id, params.userId]
      );
    }

    // Keep personal tenant display name synced with SPPG profile if still generic
    if (
      activeTenant &&
      sppgNameHint &&
      tenants.length === 1 &&
      activeTenant.name !== sppgNameHint &&
      activeTenant.name.startsWith("SPPG ")
    ) {
      try {
        await sql.query(
          `UPDATE tenants SET name = $1, id_sppg = CASE WHEN $2 <> '' THEN $2 ELSE id_sppg END, updated_at = now() WHERE id = $3`,
          [sppgNameHint, sppgIdHint, activeTenant.id]
        );
        activeTenant = {
          ...activeTenant,
          name: sppgNameHint,
          idSppg: sppgIdHint || activeTenant.idSppg,
        };
        tenants[0] = activeTenant;
      } catch {}
    }

    return {
      ok: true,
      neonConfigured: true,
      userId: params.userId,
      email: cleanEmail,
      activeTenant,
      tenants,
      autoCreated,
    };
  } catch (err) {
    console.error(
      "[NeonTenant] resolveTenantContext failed:",
      err instanceof Error ? err.message : String(err)
    );
    return {
      ok: false,
      neonConfigured: true,
      userId: params.userId,
      email: cleanEmail,
      activeTenant: null,
      tenants: [],
      error: "Gagal memuat konteks tenant dari Neon PostgreSQL.",
    };
  }
}

export async function selectActiveTenantForUser(params: {
  userId: string;
  tenantId: string;
}): Promise<{ ok: boolean; statusCode: number; activeTenant?: TenantInfo; error?: string }> {
  if (!isNeonConfigured()) {
    return { ok: false, statusCode: 503, error: "DATABASE_URL belum diatur di server." };
  }
  if (!SAFE_USER_ID_PATTERN.test(params.userId) || !UUID_PATTERN.test(params.tenantId)) {
    return { ok: false, statusCode: 400, error: "ID tenant atau pengguna tidak valid." };
  }
  await ensureTenantSchemaReady();
  const sql = getSql();
  const rows = (await sql.query(
    `SELECT t.id, t.slug, t.name, t.id_sppg, tm.role, t.created_at
     FROM tenant_members tm
     INNER JOIN tenants t ON t.id = tm.tenant_id
     WHERE tm.user_id = $1 AND tm.tenant_id = $2
     LIMIT 1`,
    [params.userId, params.tenantId]
  )) as Array<Record<string, any>>;

  if (!rows[0]) {
    return { ok: false, statusCode: 403, error: "Anda tidak memiliki akses ke tenant tersebut." };
  }

  await sql.query(
    `UPDATE users SET last_active_tenant_id = $1, updated_at = now() WHERE id = $2`,
    [params.tenantId, params.userId]
  );

  return { ok: true, statusCode: 200, activeTenant: mapTenantRow(rows[0]) };
}

export async function createTenantForUser(params: {
  userId: string;
  email: string;
  displayName?: string;
  name: string;
  idSppg?: string;
  isAdmin?: boolean;
}): Promise<{ ok: boolean; statusCode: number; tenant?: TenantInfo; error?: string }> {
  if (!isNeonConfigured()) {
    return { ok: false, statusCode: 503, error: "DATABASE_URL belum diatur di server." };
  }
  const cleanName = clampText(params.name, 120);
  if (cleanName.length < 2) {
    return { ok: false, statusCode: 400, error: "Nama unit/SPPG minimal 2 karakter." };
  }
  if (!SAFE_USER_ID_PATTERN.test(params.userId)) {
    return { ok: false, statusCode: 400, error: "Identitas pengguna tidak valid." };
  }

  await ensureTenantSchemaReady();
  await ensureUserRow({
    userId: params.userId,
    email: normalizeEmail(params.email),
    displayName: params.displayName,
    isAdmin: params.isAdmin,
  });

  const sql = getSql();
  const uniqueSeed = `${params.userId.slice(0, 4)}${Date.now().toString(36).slice(-4)}`;
  const slug = slugifyTenant(cleanName, uniqueSeed);
  const idSppg = clampText(params.idSppg, 64);

  const inserted = (await sql.query(
    `INSERT INTO tenants (slug, name, id_sppg)
     VALUES ($1, $2, $3)
     RETURNING id, slug, name, id_sppg, created_at`,
    [slug, cleanName, idSppg]
  )) as Array<Record<string, any>>;

  const created = inserted[0];
  if (!created?.id) {
    return { ok: false, statusCode: 500, error: "Gagal membuat tenant baru." };
  }

  await sql.query(
    `INSERT INTO tenant_members (tenant_id, user_id, role)
     VALUES ($1, $2, 'owner')`,
    [created.id, params.userId]
  );

  await sql.query(
    `UPDATE users SET last_active_tenant_id = $1, updated_at = now() WHERE id = $2`,
    [created.id, params.userId]
  );

  return {
    ok: true,
    statusCode: 201,
    tenant: mapTenantRow({ ...created, role: "owner" }),
  };
}

/**
 * Lists operational_logs under strict PostgreSQL RLS inside a single transaction.
 * Calling set_config('app.current_tenant_id', $1, true) with is_local=true guarantees
 * zero tenant leakage across pooled Neon connections.
 */
export async function listTenantRecordsRls(params: {
  userId: string;
  tenantId: string;
  module?: string;
  logDate?: string;
  limit?: number;
}): Promise<{
  ok: boolean;
  statusCode: number;
  records: OperationalLogRecord[];
  error?: string;
}> {
  if (!isNeonConfigured()) {
    return { ok: false, statusCode: 503, records: [], error: "DATABASE_URL belum diatur." };
  }
  if (!UUID_PATTERN.test(params.tenantId) || !SAFE_USER_ID_PATTERN.test(params.userId)) {
    return { ok: false, statusCode: 400, records: [], error: "Parameter tenant tidak valid." };
  }

  await ensureTenantSchemaReady();
  const role = await getTenantMemberRole(params.userId, params.tenantId);
  if (!role) {
    return {
      ok: false,
      statusCode: 403,
      records: [],
      error: "Akses ditolak: Anda bukan anggota tenant ini.",
    };
  }

  const safeLimit = Math.min(200, Math.max(1, Math.floor(Number(params.limit) || 50)));
  const cleanModule =
    params.module && SAFE_MODULE_PATTERN.test(params.module) ? params.module : null;
  const cleanDate =
    params.logDate && ISO_DATE_PATTERN.test(params.logDate) ? params.logDate : null;

  const sql = getSql();
  const results = await sql.transaction([
    sql.query(`SELECT set_config('app.current_tenant_id', $1, true)`, [params.tenantId]),
    sql.query(
      `SELECT id, tenant_id, created_by, module, log_date, idempotency_key, payload, created_at, updated_at
       FROM operational_logs
       WHERE ($1::text IS NULL OR module = $1)
         AND ($2::date IS NULL OR log_date = $2::date)
       ORDER BY updated_at DESC
       LIMIT $3`,
      [cleanModule, cleanDate, safeLimit]
    ),
  ]);

  const rows = (results[1] || []) as Array<Record<string, any>>;
  return {
    ok: true,
    statusCode: 200,
    records: rows.map((r) => ({
      id: String(r.id),
      tenantId: String(r.tenant_id),
      createdBy: String(r.created_by),
      module: String(r.module || "general"),
      logDate: r.log_date ? String(r.log_date).slice(0, 10) : null,
      idempotencyKey: r.idempotency_key ? String(r.idempotency_key) : null,
      payload: r.payload && typeof r.payload === "object" ? r.payload : {},
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    })),
  };
}

/**
 * Upserts an operational log record inside a single RLS-scoped transaction with idempotency_key support.
 */
export async function upsertTenantRecordRls(params: {
  userId: string;
  tenantId: string;
  module: string;
  logDate?: string | null;
  idempotencyKey?: string | null;
  payload: Record<string, any>;
}): Promise<{
  ok: boolean;
  statusCode: number;
  record?: OperationalLogRecord;
  error?: string;
}> {
  if (!isNeonConfigured()) {
    return { ok: false, statusCode: 503, error: "DATABASE_URL belum diatur." };
  }
  if (!UUID_PATTERN.test(params.tenantId) || !SAFE_USER_ID_PATTERN.test(params.userId)) {
    return { ok: false, statusCode: 400, error: "Parameter tenant tidak valid." };
  }
  const cleanModule = SAFE_MODULE_PATTERN.test(params.module) ? params.module : "general";
  const cleanDate =
    params.logDate && ISO_DATE_PATTERN.test(params.logDate) ? params.logDate : null;
  const cleanIdem =
    params.idempotencyKey && SAFE_IDEMPOTENCY_PATTERN.test(params.idempotencyKey)
      ? params.idempotencyKey
      : null;

  let payloadStr = "{}";
  try {
    payloadStr = JSON.stringify(params.payload ?? {});
    if (Buffer.byteLength(payloadStr, "utf8") > 250_000) {
      return { ok: false, statusCode: 413, error: "Ukuran payload melebihi batas 250 KB." };
    }
  } catch {
    return { ok: false, statusCode: 400, error: "Payload JSON tidak valid." };
  }

  await ensureTenantSchemaReady();
  const role = await getTenantMemberRole(params.userId, params.tenantId);
  if (!role) {
    return { ok: false, statusCode: 403, error: "Akses ditolak: Anda bukan anggota tenant ini." };
  }
  if (!WRITE_ROLES.has(role)) {
    return {
      ok: false,
      statusCode: 403,
      error: "Peran 'viewer' hanya memiliki akses baca pada tenant ini.",
    };
  }

  const sql = getSql();
  const results = await sql.transaction([
    sql.query(`SELECT set_config('app.current_tenant_id', $1, true)`, [params.tenantId]),
    cleanIdem
      ? sql.query(
          `INSERT INTO operational_logs (tenant_id, created_by, module, log_date, idempotency_key, payload, updated_at)
           VALUES ($1, $2, $3, $4::date, $5, $6::jsonb, now())
           ON CONFLICT (tenant_id, idempotency_key) DO UPDATE SET
             module = EXCLUDED.module,
             log_date = EXCLUDED.log_date,
             payload = EXCLUDED.payload,
             updated_at = now()
           RETURNING id, tenant_id, created_by, module, log_date, idempotency_key, payload, created_at, updated_at`,
          [params.tenantId, params.userId, cleanModule, cleanDate, cleanIdem, payloadStr]
        )
      : sql.query(
          `INSERT INTO operational_logs (tenant_id, created_by, module, log_date, payload, updated_at)
           VALUES ($1, $2, $3, $4::date, $5::jsonb, now())
           RETURNING id, tenant_id, created_by, module, log_date, idempotency_key, payload, created_at, updated_at`,
          [params.tenantId, params.userId, cleanModule, cleanDate, payloadStr]
        ),
  ]);

  const rows = (results[1] || []) as Array<Record<string, any>>;
  const r = rows[0];
  if (!r) {
    return { ok: false, statusCode: 500, error: "Gagal menyimpan log operasional." };
  }
  return {
    ok: true,
    statusCode: 200,
    record: {
      id: String(r.id),
      tenantId: String(r.tenant_id),
      createdBy: String(r.created_by),
      module: String(r.module || cleanModule),
      logDate: r.log_date ? String(r.log_date).slice(0, 10) : null,
      idempotencyKey: r.idempotency_key ? String(r.idempotency_key) : null,
      payload: r.payload && typeof r.payload === "object" ? r.payload : {},
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    },
  };
}
