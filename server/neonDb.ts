/**
 * Server-side Neon PostgreSQL helper for SISPERMBG.
 *
 * Capabilities:
 * - Reads DATABASE_URL exclusively from server-side process.env (never VITE_*, never hardcoded).
 * - Automatic idempotent schema bootstrap (ensureNeonSchemaReady) on first read/write.
 * - Upserts workspace_partitions AND automatically projects structured data into all
 *   relational module tables (sppg_profiles, penerima_manfaat, master_menu, sandbox_gizi,
 *   nilai_gizi_food_cost, po_bahan, menu_ikss, form_sop, arsip_dokumen).
 * - Uses strictly parameterized SQL queries via @neondatabase/serverless.
 * - Never logs connection strings or credentials.
 */

import crypto from "crypto";
import { neon } from "@neondatabase/serverless";

export const NEON_PROJECT_ID = "morning-sea-40284138";
export const NEON_BRANCHES_URL = `https://console.neon.tech/app/projects/${NEON_PROJECT_ID}/branches`;

const ALLOWED_PANELS = new Set([
  "sppg",
  "penerima",
  "menu",
  "foodcost",
  "ikss",
  "sop",
  "nota",
  "gizi",
  "arsip",
]);

const ALLOWED_KINDS = new Set([
  "panel_base",
  "panel_date",
  "panel_item",
  "chunk",
]);

const USER_DATA_TABLES = [
  "workspace_partitions",
  "sppg_profiles",
  "penerima_manfaat",
  "master_menu",
  "sandbox_gizi",
  "nilai_gizi_food_cost",
  "po_bahan",
  "menu_ikss",
  "form_sop",
  "arsip_dokumen",
  "user_media_assets",
  "comments",
] as const;

const ALL_SCHEMA_TABLES = [
  "users",
  ...USER_DATA_TABLES,
  "rujukan_juknis_2025",
] as const;

const ALLOWED_PM_UNIT = new Set(["sekolah", "tiga_b", "tenaga", "sampel"]);
const ALLOWED_PM_KAT = new Set([
  "tk_paud_lb",
  "sd_mi_slb",
  "smp_mts_smplb",
  "sma_smk_ma",
  "pendidik",
  "tenaga_kependidikan",
  "posyandu_3b",
  "sampel",
]);
const ALLOWED_DIET_TYPES = new Set(["Standar", "Alergi", "Kering", "MP-ASI"]);
const ALLOWED_FC_TYPES = new Set([
  "Basah",
  "Alergi",
  "Kering",
  "MP-ASI",
  "3B-Basah",
  "3B-Alergi",
  "3B-Kering",
]);
const ALLOWED_FC_FORMULAS = new Set(["kg", "potong", "ekor", "buah", "butir"]);
const ALLOWED_SOP_SUBTABS = new Set([
  "organoleptik",
  "pemorsian",
  "sampel",
  "penyimpanan",
  "suhu_masak",
  "pendinginan",
  "suhu_ompreng",
]);

const SAFE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MAX_PARTITION_BYTES = 950_000;
const MAX_COMMENT_LENGTH = 1000;
const MAX_RELATIONAL_ROWS_PER_SYNC = 450;

// In-memory auto-bootstrap & mirror telemetry state
let schemaReadyForUrl = "";
let schemaBootstrapInFlight: Promise<boolean> | null = null;
let lastNeonMirrorAtIso = "";
let lastNeonMirrorOk: boolean | null = null;
let lastNeonMirrorError = "";
let lastNeonMirrorCount = 0;

// In-memory caches to avoid redundant per-save SELECT/INSERT roundtrips to Neon
const ensuredNeonUsersCache = new Map<string, string>();
const userSppgProfileCache = new Map<string, { id: string; idSppg: string }>();

async function batchUpsertRows(
  sql: ReturnType<typeof getSqlClient>,
  opts: {
    table: string;
    columns: string[];
    casts?: Record<number, string>;
    conflictTarget: string;
    updateColumns: string[];
    rows: Array<{ key: string; values: unknown[] }>;
    maxRowsPerBatch?: number;
    maxBytesPerBatch?: number;
  }
): Promise<number> {
  if (opts.rows.length === 0) return 0;
  // Deduplicate by primary key (keep last) so Postgres ON CONFLICT never hits a row twice in one batch
  const deduped = new Map<string, unknown[]>();
  for (const r of opts.rows) {
    deduped.set(r.key, r.values);
  }
  const uniqueRows = Array.from(deduped.values());
  const maxRows = opts.maxRowsPerBatch ?? 40;
  const maxBytes = opts.maxBytesPerBatch ?? 2_000_000;
  const colCount = opts.columns.length;
  const colList = opts.columns.join(", ");
  const updateList = [
    ...opts.updateColumns.map((c) => `${c} = EXCLUDED.${c}`),
    "updated_at = now()",
  ].join(", ");

  const batches: unknown[][][] = [];
  let curBatch: unknown[][] = [];
  let curBytes = 0;

  for (const rowVals of uniqueRows) {
    let rowBytes = 64;
    for (let i = 0; i < rowVals.length; i++) {
      const v = rowVals[i];
      if (typeof v === "string") rowBytes += v.length;
      else rowBytes += 16;
    }
    if (curBatch.length > 0 && (curBatch.length >= maxRows || curBytes + rowBytes > maxBytes)) {
      batches.push(curBatch);
      curBatch = [];
      curBytes = 0;
    }
    curBatch.push(rowVals);
    curBytes += rowBytes;
  }
  if (curBatch.length > 0) batches.push(curBatch);

  for (const batch of batches) {
    const params: unknown[] = [];
    const valueGroups: string[] = [];
    let pIdx = 1;
    for (const rowVals of batch) {
      const placeholders: string[] = [];
      for (let c = 0; c < colCount; c++) {
        const cast = opts.casts?.[c] || "";
        placeholders.push(`$${pIdx}${cast}`);
        params.push(rowVals[c]);
        pIdx += 1;
      }
      placeholders.push("now()");
      valueGroups.push(`(${placeholders.join(",")})`);
    }
    const stmt = `INSERT INTO ${opts.table} (${colList}, updated_at) VALUES ${valueGroups.join(",")} ON CONFLICT (${opts.conflictTarget}) DO UPDATE SET ${updateList}`;
    await withNeonRetry(() => sql.query(stmt, params));
  }

  return uniqueRows.length;
}

const NEON_ENV_CANDIDATES = [
  "DATABASE_URL",
  "POSTGRES_URL",
  "NEON_DATABASE_URL",
  "DATABASE_URL_UNPOOLED",
  "POSTGRES_URL_NON_POOLING",
] as const;

export interface NeonConnectionInfo {
  configured: boolean;
  validFormat: boolean;
  sourceEnv: string | null;
  host: string | null;
  isPooled: boolean;
  hasSslMode: boolean;
  diagnosticCode:
    | "ok"
    | "missing_env"
    | "https_console_url"
    | "placeholder_value"
    | "invalid_format";
  diagnosticMessage: string | null;
}

function cleanRawConnectionString(raw: string): string {
  return String(raw || "")
    .trim()
    .replace(/^psql\s+/i, "")
    .replace(/^['"]|['"]$/g, "")
    .trim();
}

export function inspectNeonConnection(): NeonConnectionInfo & {
  normalizedUrl: string | null;
} {
  for (const envName of NEON_ENV_CANDIDATES) {
    const raw = cleanRawConnectionString(process.env[envName] || "");
    if (!raw) continue;

    if (/^https?:\/\//i.test(raw)) {
      return {
        configured: true,
        validFormat: false,
        sourceEnv: envName,
        host: null,
        isPooled: false,
        hasSslMode: false,
        normalizedUrl: null,
        diagnosticCode: "https_console_url",
        diagnosticMessage: `Variabel ${envName} berisi URL web (http/https). Salin string koneksi PostgreSQL berawalan postgresql:// dari tombol Connect di Neon Console.`,
      };
    }

    if (/(USER:PASSWORD|YOUR_PASSWORD|YOUR_HOST|<password>|\[password\]|\[your-password\]|ISI_DISINI|REPLACE_ME)/i.test(raw)) {
      return {
        configured: true,
        validFormat: false,
        sourceEnv: envName,
        host: null,
        isPooled: false,
        hasSslMode: false,
        normalizedUrl: null,
        diagnosticCode: "placeholder_value",
        diagnosticMessage: `Variabel ${envName} masih berisi placeholder. Ganti dengan connection string asli dari Neon Console (tombol Connect).`,
      };
    }

    // If user pasted host credentials without postgresql:// scheme, normalize carefully
    const candidate =
      !/^postgres(ql)?:\/\//i.test(raw) && raw.includes("@") && raw.includes(".neon.tech")
        ? `postgresql://${raw}`
        : raw;

    try {
      const parsed = new URL(candidate);
      if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
        return {
          configured: true,
          validFormat: false,
          sourceEnv: envName,
          host: null,
          isPooled: false,
          hasSslMode: false,
          normalizedUrl: null,
          diagnosticCode: "invalid_format",
          diagnosticMessage: `Format ${envName} tidak valid. Gunakan awalan postgresql:// atau postgres://.`,
        };
      }
      if (!parsed.hostname || !parsed.username) {
        return {
          configured: true,
          validFormat: false,
          sourceEnv: envName,
          host: parsed.hostname || null,
          isPooled: false,
          hasSslMode: false,
          normalizedUrl: null,
          diagnosticCode: "invalid_format",
          diagnosticMessage: `Format ${envName} tidak lengkap (nama host atau user PostgreSQL kosong).`,
        };
      }

      const isNeonHost = parsed.hostname.endsWith(".neon.tech");
      let hasSslMode = parsed.searchParams.has("sslmode");
      if (isNeonHost && !hasSslMode) {
        parsed.searchParams.set("sslmode", "require");
        hasSslMode = true;
      }

      return {
        configured: true,
        validFormat: true,
        sourceEnv: envName,
        host: parsed.hostname,
        isPooled: parsed.hostname.includes("-pooler"),
        hasSslMode,
        normalizedUrl: parsed.toString(),
        diagnosticCode: "ok",
        diagnosticMessage: null,
      };
    } catch {
      return {
        configured: true,
        validFormat: false,
        sourceEnv: envName,
        host: null,
        isPooled: false,
        hasSslMode: false,
        normalizedUrl: null,
        diagnosticCode: "invalid_format",
        diagnosticMessage: `Format ${envName} tidak dapat diparse sebagai URL PostgreSQL. Pastikan tidak ada spasi atau tanda kutip berlebih.`,
      };
    }
  }

  return {
    configured: false,
    validFormat: false,
    sourceEnv: null,
    host: null,
    isPooled: false,
    hasSslMode: false,
    normalizedUrl: null,
    diagnosticCode: "missing_env",
    diagnosticMessage:
      "DATABASE_URL belum dipasang di Environment Variables server (Settings → Secrets di AI Studio atau Environment Variables di Vercel).",
  };
}

function isTransientNeonError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err || "")).toLowerCase();
  return (
    msg.includes("fetch failed") ||
    msg.includes("etimedout") ||
    msg.includes("econnreset") ||
    msg.includes("enotfound") ||
    msg.includes("57p01") ||
    msg.includes("terminating connection") ||
    msg.includes("compute is starting") ||
    msg.includes("429") ||
    msg.includes("503") ||
    msg.includes("502") ||
    msg.includes("timeout")
  );
}

async function withNeonRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt >= maxRetries || !isTransientNeonError(err)) {
        throw err;
      }
      const delayMs = attempt === 0 ? 350 : 900;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastErr;
}

// Per-user FIFO write queue to avoid overlapping sync writes & contention
const neonUserSyncQueues = new Map<string, Promise<unknown>>();
function enqueueUserNeonTask<T>(userId: string, task: () => Promise<T>): Promise<T> {
  const prev = neonUserSyncQueues.get(userId) || Promise.resolve();
  const next = prev.catch(() => {}).then(task);
  neonUserSyncQueues.set(userId, next);
  next.finally(() => {
    if (neonUserSyncQueues.get(userId) === next) {
      neonUserSyncQueues.delete(userId);
    }
  });
  return next;
}

export function getNeonMirrorTelemetry(): {
  configured: boolean;
  autoSchemaReady: boolean;
  lastMirrorAtIso: string | null;
  lastMirrorOk: boolean | null;
  lastMirrorError: string | null;
  lastMirrorCount: number;
  connectionInfo: NeonConnectionInfo;
} {
  const { normalizedUrl, ...connectionInfo } = inspectNeonConnection();
  return {
    configured: Boolean(normalizedUrl),
    autoSchemaReady: Boolean(normalizedUrl && schemaReadyForUrl === normalizedUrl),
    lastMirrorAtIso: lastNeonMirrorAtIso || null,
    lastMirrorOk: lastNeonMirrorOk,
    lastMirrorError: lastNeonMirrorError || null,
    lastMirrorCount: lastNeonMirrorCount,
    connectionInfo,
  };
}

export function getNeonDatabaseUrl(): string | null {
  return inspectNeonConnection().normalizedUrl;
}

export function isNeonConfigured(): boolean {
  return Boolean(inspectNeonConnection().normalizedUrl);
}

function getSqlClient() {
  const info = inspectNeonConnection();
  if (!info.normalizedUrl) {
    throw new Error(
      info.diagnosticMessage || "DATABASE_URL belum diatur di Secrets server."
    );
  }
  return neon(info.normalizedUrl);
}

function recordNeonMirrorSuccess(count: number): void {
  lastNeonMirrorAtIso = new Date().toISOString();
  lastNeonMirrorOk = true;
  lastNeonMirrorError = "";
  lastNeonMirrorCount = count;
}

function recordNeonMirrorFailure(msg: string): void {
  lastNeonMirrorAtIso = new Date().toISOString();
  lastNeonMirrorOk = false;
  lastNeonMirrorError = String(msg || "Gagal sinkron ke Neon.").slice(0, 220);
}

function makeSafeId(prefix: string, rawParts: Array<string | number | undefined | null>): string {
  const base = rawParts
    .map((p) => String(p ?? "").replace(/[^a-zA-Z0-9_-]/g, "_"))
    .filter(Boolean)
    .join("_");
  const joined = `${prefix}_${base}`;
  if (joined.length <= 120 && SAFE_ID_PATTERN.test(joined)) return joined;
  const hash = crypto.createHash("sha1").update(joined).digest("hex").slice(0, 16);
  const head = prefix.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 24);
  const tail = base.slice(0, 72);
  return `${head}_${tail}_${hash}`.slice(0, 120);
}

function clampStr(val: unknown, maxLen: number, fallback = ""): string {
  if (val === undefined || val === null) return fallback;
  return String(val).slice(0, maxLen);
}

function toSafeNum(val: unknown, fallback = 0, min = 0, max = 99_999_999): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function toSafeInt(val: unknown, fallback = 0, min = 0, max = 10_000_000): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

function toIsoDateOrNull(val: unknown): string | null {
  const s = String(val ?? "").trim().slice(0, 10);
  return ISO_DATE_PATTERN.test(s) ? s : null;
}

function safeParseObject(raw: unknown): Record<string, any> | null {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return raw as Record<string, any>;
  }
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, any>;
      }
    } catch {
      return null;
    }
  }
  return null;
}

const SCHEMA_STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS users (
    id text PRIMARY KEY,
    email text NOT NULL DEFAULT '',
    display_name text NOT NULL DEFAULT '',
    nama_sppg text NOT NULL DEFAULT '',
    role text NOT NULL DEFAULT 'USER' CHECK (role IN ('USER','ADMIN')),
    approval_status text NOT NULL DEFAULT 'menunggu',
    note text NOT NULL DEFAULT '',
    last_login_at timestamptz,
    approved_at timestamptz,
    approved_by text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS nama_sppg text NOT NULL DEFAULT ''`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS approval_status text NOT NULL DEFAULT 'menunggu'`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS note text NOT NULL DEFAULT ''`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at timestamptz`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS approved_at timestamptz`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS approved_by text`,
  `CREATE INDEX IF NOT EXISTS idx_users_email ON users (email)`,
  `CREATE INDEX IF NOT EXISTS idx_users_approval_status ON users (approval_status)`,
  `INSERT INTO users (id, email, display_name, role, approval_status)
   VALUES ('legacy_user', '', 'Legacy User', 'USER', 'aktif')
   ON CONFLICT (id) DO NOTHING`,
  `CREATE TABLE IF NOT EXISTS workspace_partitions (
    user_id text NOT NULL,
    partition_id text NOT NULL,
    panel text NOT NULL CHECK (panel IN ('sppg','penerima','menu','foodcost','ikss','sop','nota','gizi','arsip')),
    kind text NOT NULL DEFAULT 'panel_base' CHECK (kind IN ('panel_base','panel_date','panel_item','chunk')),
    date_key text,
    data text NOT NULL CHECK (octet_length(data) <= 950000),
    tx_id text,
    tx_revision integer NOT NULL DEFAULT 0,
    writer_id text,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, partition_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_ws_partitions_user_panel ON workspace_partitions (user_id, panel)`,
  `CREATE TABLE IF NOT EXISTS sppg_profiles (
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
    paper_size text NOT NULL DEFAULT 'A4' CHECK (paper_size IN ('A4','F4')),
    onboarding_completed boolean NOT NULL DEFAULT false,
    is_locked boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `ALTER TABLE sppg_profiles ADD COLUMN IF NOT EXISTS kop_left_logo text NOT NULL DEFAULT ''`,
  `ALTER TABLE sppg_profiles ADD COLUMN IF NOT EXISTS kop_right_logo text NOT NULL DEFAULT ''`,
  `ALTER TABLE sppg_profiles ADD COLUMN IF NOT EXISTS ttd_images jsonb NOT NULL DEFAULT '{}'::jsonb`,
  `CREATE INDEX IF NOT EXISTS idx_sppg_profiles_user_id ON sppg_profiles (user_id)`,
  `CREATE TABLE IF NOT EXISTS user_media_assets (
    id text PRIMARY KEY,
    user_id text NOT NULL,
    sppg_profile_id text,
    panel text NOT NULL CHECK (panel IN ('sppg','ikss')),
    asset_key text NOT NULL,
    asset_type text NOT NULL CHECK (asset_type IN ('logo_left','logo_right','ttd_signature','ikss_photo')),
    group_key text NOT NULL DEFAULT '',
    hari_ke integer,
    tanggal date,
    image_data text NOT NULL,
    mime_type text NOT NULL DEFAULT 'image/jpeg',
    byte_size integer NOT NULL DEFAULT 0,
    caption text NOT NULL DEFAULT '',
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, panel, asset_key)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_user_media_assets_user_panel_date ON user_media_assets (user_id, panel, tanggal, hari_ke)`,
  `CREATE TABLE IF NOT EXISTS rujukan_juknis_2025 (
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
  )`,
  `CREATE TABLE IF NOT EXISTS penerima_manfaat (
    id text PRIMARY KEY,
    user_id text NOT NULL,
    id_sppg text NOT NULL DEFAULT '',
    hari_ke integer NOT NULL DEFAULT 1 CHECK (hari_ke >= 1),
    tanggal date,
    nama_unit text NOT NULL,
    alamat_desa text NOT NULL DEFAULT '',
    tipe_unit text NOT NULL CHECK (tipe_unit IN ('sekolah','tiga_b','tenaga','sampel')),
    kategori text NOT NULL CHECK (kategori IN ('tk_paud_lb','sd_mi_slb','smp_mts_smplb','sma_smk_ma','pendidik','tenaga_kependidikan','posyandu_3b','sampel')),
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
  )`,
  `CREATE TABLE IF NOT EXISTS master_menu (
    id text PRIMARY KEY,
    user_id text NOT NULL,
    plan_id text NOT NULL DEFAULT 'default',
    plan_title text NOT NULL DEFAULT 'Menu Utama',
    diet_type text NOT NULL DEFAULT 'Standar' CHECK (diet_type IN ('Standar','Alergi','Kering','MP-ASI')),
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
    hari_kerja_per_minggu integer NOT NULL DEFAULT 5 CHECK (hari_kerja_per_minggu IN (5,6,7)),
    last_sent_at timestamptz,
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS sandbox_gizi (
    id text PRIMARY KEY,
    user_id text NOT NULL,
    tipe_entri text NOT NULL DEFAULT 'koleksi_menu' CHECK (tipe_entri IN ('koleksi_menu','standar_resep')),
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
  )`,
  `CREATE TABLE IF NOT EXISTS nilai_gizi_food_cost (
    id text PRIMARY KEY,
    user_id text NOT NULL,
    hari_ke integer NOT NULL DEFAULT 1 CHECK (hari_ke >= 1),
    tanggal date,
    jenis_menu text NOT NULL DEFAULT 'Basah' CHECK (jenis_menu IN ('Basah','Alergi','Kering','MP-ASI','3B-Basah','3B-Alergi','3B-Kering')),
    kategori_label text NOT NULL DEFAULT 'Porsi Besar',
    porsi_tipe text NOT NULL DEFAULT 'besar' CHECK (porsi_tipe IN ('besar','kecil')),
    nama_menu text NOT NULL DEFAULT '',
    tkpi_id text NOT NULL DEFAULT '',
    nama_bahan text NOT NULL,
    berat_bb numeric(10,2) NOT NULL DEFAULT 0,
    satuan_po text NOT NULL DEFAULT 'KG',
    harga_satuan numeric(12,2) NOT NULL DEFAULT 0,
    formula text NOT NULL DEFAULT 'kg' CHECK (formula IN ('kg','potong','ekor','buah','butir')),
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
  )`,
  `CREATE TABLE IF NOT EXISTS po_bahan (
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
    status_po text NOT NULL DEFAULT 'draft' CHECK (status_po IN ('draft','dikirim','diterima','selesai','batal')),
    keterangan text NOT NULL DEFAULT '',
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS menu_ikss (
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
  )`,
  `CREATE TABLE IF NOT EXISTS form_sop (
    id text PRIMARY KEY,
    user_id text NOT NULL,
    sub_tab text NOT NULL CHECK (sub_tab IN ('organoleptik','pemorsian','sampel','penyimpanan','suhu_masak','pendinginan','suhu_ompreng')),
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
  )`,
  `CREATE TABLE IF NOT EXISTS arsip_dokumen (
    id text PRIMARY KEY,
    user_id text NOT NULL,
    source text NOT NULL CHECK (source IN ('ikss','sop')),
    sub_type text NOT NULL DEFAULT '',
    title text NOT NULL,
    periode_label text NOT NULL DEFAULT '',
    sasaran_summary text NOT NULL DEFAULT '',
    is_auto_archive boolean NOT NULL DEFAULT false,
    payload jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS comments (
    id text PRIMARY KEY,
    user_id text NOT NULL,
    comment text NOT NULL CHECK (char_length(comment) BETWEEN 1 AND 1000),
    author_name text DEFAULT '',
    author_email text DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    created_at_ms bigint NOT NULL DEFAULT (extract(epoch from now()) * 1000)::bigint
  )`,
  `ALTER TABLE comments
    ADD COLUMN IF NOT EXISTS id text,
    ADD COLUMN IF NOT EXISTS user_id text NOT NULL DEFAULT 'legacy_user',
    ADD COLUMN IF NOT EXISTS comment text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS author_name text DEFAULT '',
    ADD COLUMN IF NOT EXISTS author_email text DEFAULT '',
    ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS created_at_ms bigint NOT NULL DEFAULT (extract(epoch from now()) * 1000)::bigint`,
  `UPDATE comments
    SET id = 'cmt_legacy_' || substr(md5(random()::text || clock_timestamp()::text), 1, 12)
    WHERE id IS NULL OR id = ''`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_comments_id_unique ON comments (id)`,
  `CREATE INDEX IF NOT EXISTS idx_comments_user_created ON comments (user_id, created_at_ms DESC)`,
  `DO $$
  DECLARE
    tbl text;
    fk_name text;
    idx_name text;
    user_tables text[] := ARRAY[
      'workspace_partitions', 'sppg_profiles', 'penerima_manfaat', 'master_menu',
      'sandbox_gizi', 'nilai_gizi_food_cost', 'po_bahan', 'menu_ikss',
      'form_sop', 'arsip_dokumen', 'user_media_assets', 'comments'
    ];
    sppg_child_tables text[] := ARRAY[
      'penerima_manfaat', 'master_menu', 'nilai_gizi_food_cost',
      'po_bahan', 'menu_ikss', 'form_sop', 'user_media_assets'
    ];
  BEGIN
    FOREACH tbl IN ARRAY user_tables LOOP
      EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS user_id text', tbl);
      EXECUTE format('UPDATE %I SET user_id = ''legacy_user'' WHERE user_id IS NULL OR user_id = ''''', tbl);
      EXECUTE format('ALTER TABLE %I ALTER COLUMN user_id SET DEFAULT ''legacy_user''', tbl);
      EXECUTE format('ALTER TABLE %I ALTER COLUMN user_id SET NOT NULL', tbl);
      EXECUTE format(
        'INSERT INTO users (id) SELECT DISTINCT user_id FROM %I WHERE user_id IS NOT NULL AND user_id <> '''' ON CONFLICT (id) DO NOTHING',
        tbl
      );
      idx_name := 'idx_' || tbl || '_user_fk';
      EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I (user_id)', idx_name, tbl);
      fk_name := 'fk_' || tbl || '_user';
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = fk_name) THEN
        EXECUTE format(
          'ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE',
          tbl, fk_name
        );
      END IF;
    END LOOP;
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
  END $$`,
  `INSERT INTO rujukan_juknis_2025 (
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
  ON CONFLICT (no) DO NOTHING`,
];

export async function setupNeonSchema(force = false): Promise<{
  ok: boolean;
  tablesCount: number;
  error?: string;
}> {
  const url = getNeonDatabaseUrl();
  if (!url) {
    return {
      ok: false,
      tablesCount: 0,
      error: "DATABASE_URL belum diatur di Secrets server / Environment Variables.",
    };
  }
  if (!force && schemaReadyForUrl === url) {
    return { ok: true, tablesCount: ALL_SCHEMA_TABLES.length };
  }
  try {
    const sql = getSqlClient();
    for (const stmt of SCHEMA_STATEMENTS) {
      await sql.query(stmt);
    }
    schemaReadyForUrl = url;
    return { ok: true, tablesCount: ALL_SCHEMA_TABLES.length };
  } catch (err) {
    console.error("[Neon] Setup schema failed:", err instanceof Error ? err.message : String(err));
    return {
      ok: false,
      tablesCount: 0,
      error: "Gagal membuat tabel di Neon PostgreSQL. Periksa hak akses dan DATABASE_URL.",
    };
  }
}

/**
 * Automatic idempotent schema bootstrap. Runs once per process per DATABASE_URL
 * with concurrency coalescing so simultaneous saves never run DDL twice.
 */
export async function ensureNeonSchemaReady(): Promise<boolean> {
  const url = getNeonDatabaseUrl();
  if (!url) return false;
  if (schemaReadyForUrl === url) return true;
  if (schemaBootstrapInFlight) {
    return schemaBootstrapInFlight;
  }
  schemaBootstrapInFlight = (async () => {
    try {
      const sql = getSqlClient();
      const rows = (await withNeonRetry(() =>
        sql.query(
          `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`
        )
      )) as Array<{ table_name: string }>;
      const existing = new Set(rows.map((r) => String(r.table_name)));
      const allPresent = ALL_SCHEMA_TABLES.every((t) => existing.has(t));
      if (allPresent) {
        // Still verify FK/column migration once in case legacy tables exist
        const [fkCheck, colCheck, mediaColCheck] = await Promise.all([
          withNeonRetry(() =>
            sql.query(
              `SELECT conname FROM pg_constraint WHERE conname = 'fk_comments_user'`
            )
          ) as Promise<Array<{ conname: string }>>,
          withNeonRetry(() =>
            sql.query(
              `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'approval_status'`
            )
          ) as Promise<Array<{ column_name: string }>>,
          withNeonRetry(() =>
            sql.query(
              `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sppg_profiles' AND column_name = 'ttd_images'`
            )
          ) as Promise<Array<{ column_name: string }>>,
        ]);
        if (fkCheck.length > 0 && colCheck.length > 0 && mediaColCheck.length > 0) {
          schemaReadyForUrl = url;
          return true;
        }
      }
      const res = await setupNeonSchema(true);
      return res.ok;
    } catch (err) {
      console.error(
        "[Neon] Auto schema check failed:",
        err instanceof Error ? err.message : String(err)
      );
      return false;
    } finally {
      schemaBootstrapInFlight = null;
    }
  })();
  return schemaBootstrapInFlight;
}

export async function getNeonStatus(userId?: string): Promise<{
  ok: boolean;
  configured: boolean;
  autoSchemaReady: boolean;
  projectId: string;
  branchesUrl: string;
  tablesPresent: string[];
  missingTables: string[];
  tableRowCounts: Record<string, number>;
  connectionInfo: NeonConnectionInfo;
  lastMirrorAtIso: string | null;
  lastMirrorOk: boolean | null;
  lastMirrorError: string | null;
  lastMirrorCount: number;
  error?: string;
}> {
  const telemetry = getNeonMirrorTelemetry();
  if (!telemetry.configured) {
    return {
      ok: true,
      configured: false,
      autoSchemaReady: false,
      projectId: NEON_PROJECT_ID,
      branchesUrl: NEON_BRANCHES_URL,
      tablesPresent: [],
      missingTables: [...ALL_SCHEMA_TABLES],
      tableRowCounts: {},
      connectionInfo: telemetry.connectionInfo,
      lastMirrorAtIso: telemetry.lastMirrorAtIso,
      lastMirrorOk: telemetry.lastMirrorOk,
      lastMirrorError: telemetry.lastMirrorError,
      lastMirrorCount: telemetry.lastMirrorCount,
      error: telemetry.connectionInfo.diagnosticMessage || undefined,
    };
  }
  try {
    await withNeonRetry(() => ensureNeonSchemaReady());
    const sql = getSqlClient();
    const rows = (await withNeonRetry(() =>
      sql.query(
        `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`
      )
    )) as Array<{ table_name: string }>;
    const existingSet = new Set(rows.map((r) => String(r.table_name)));
    const tablesPresent = ALL_SCHEMA_TABLES.filter((t) => existingSet.has(t));
    const missingTables = ALL_SCHEMA_TABLES.filter((t) => !existingSet.has(t));

    const tableRowCounts: Record<string, number> = {};
    const validUid = userId && SAFE_ID_PATTERN.test(userId) ? userId : "";
    for (const tbl of tablesPresent) {
      try {
        if (tbl === "rujukan_juknis_2025") {
          const cntRows = (await sql.query(
            `SELECT COUNT(*)::int AS cnt FROM rujukan_juknis_2025`
          )) as Array<{ cnt: number }>;
          tableRowCounts[tbl] = Number(cntRows[0]?.cnt || 0);
        } else if (tbl === "users") {
          const cntRows = validUid
            ? ((await sql.query(`SELECT COUNT(*)::int AS cnt FROM users WHERE id = $1`, [
                validUid,
              ])) as Array<{ cnt: number }>)
            : ((await sql.query(`SELECT COUNT(*)::int AS cnt FROM users`)) as Array<{
                cnt: number;
              }>);
          tableRowCounts[tbl] = Number(cntRows[0]?.cnt || 0);
        } else if (validUid) {
          const cntRows = (await sql.query(
            `SELECT COUNT(*)::int AS cnt FROM ${tbl} WHERE user_id = $1`,
            [validUid]
          )) as Array<{ cnt: number }>;
          tableRowCounts[tbl] = Number(cntRows[0]?.cnt || 0);
        }
      } catch {
        // Ignore individual count failure gracefully
      }
    }

    const updatedTel = getNeonMirrorTelemetry();
    return {
      ok: true,
      configured: true,
      autoSchemaReady: updatedTel.autoSchemaReady,
      projectId: NEON_PROJECT_ID,
      branchesUrl: NEON_BRANCHES_URL,
      tablesPresent,
      missingTables,
      tableRowCounts,
      connectionInfo: updatedTel.connectionInfo,
      lastMirrorAtIso: updatedTel.lastMirrorAtIso,
      lastMirrorOk: updatedTel.lastMirrorOk,
      lastMirrorError: updatedTel.lastMirrorError,
      lastMirrorCount: updatedTel.lastMirrorCount,
    };
  } catch (err) {
    console.error("[Neon] Status check failed:", err instanceof Error ? err.message : String(err));
    const updatedTel = getNeonMirrorTelemetry();
    return {
      ok: false,
      configured: true,
      autoSchemaReady: updatedTel.autoSchemaReady,
      projectId: NEON_PROJECT_ID,
      branchesUrl: NEON_BRANCHES_URL,
      tablesPresent: [],
      missingTables: [...ALL_SCHEMA_TABLES],
      tableRowCounts: {},
      connectionInfo: updatedTel.connectionInfo,
      lastMirrorAtIso: updatedTel.lastMirrorAtIso,
      lastMirrorOk: updatedTel.lastMirrorOk,
      lastMirrorError: updatedTel.lastMirrorError,
      lastMirrorCount: updatedTel.lastMirrorCount,
      error: "Gagal terhubung ke database Neon. Periksa DATABASE_URL dan pastikan branch sedang aktif.",
    };
  }
}

export interface NeonPartitionInput {
  partitionId: string;
  panel: string;
  kind?: string;
  dateKey?: string | null;
  data: unknown;
  txId?: string | null;
  txRevision?: number;
  writerId?: string | null;
}

export async function ensureNeonUser(params: {
  userId: string;
  email?: string;
  displayName?: string;
  role?: "USER" | "ADMIN";
  force?: boolean;
}): Promise<void> {
  if (!isNeonConfigured() || !SAFE_ID_PATTERN.test(params.userId)) return;
  const safeEmail = String(params.email || "").slice(0, 256);
  const safeName = String(params.displayName || "").slice(0, 160);
  const safeRole = params.role === "ADMIN" ? "ADMIN" : "USER";
  const url = getNeonDatabaseUrl() || "";
  const fingerprint = `${url}|${safeEmail}|${safeName}|${safeRole}`;
  if (!params.force && ensuredNeonUsersCache.get(params.userId) === fingerprint) {
    return;
  }
  const sql = getSqlClient();
  await withNeonRetry(() =>
    sql.query(
      `INSERT INTO users (id, email, display_name, role, created_at, updated_at)
       VALUES ($1, $2, $3, $4, now(), now())
       ON CONFLICT (id) DO UPDATE SET
         email = CASE WHEN EXCLUDED.email <> '' THEN EXCLUDED.email ELSE users.email END,
         display_name = CASE WHEN EXCLUDED.display_name <> '' THEN EXCLUDED.display_name ELSE users.display_name END,
         role = EXCLUDED.role,
         updated_at = now()`,
      [params.userId, safeEmail, safeName, safeRole]
    )
  );
  ensuredNeonUsersCache.set(params.userId, fingerprint);
}

const TTD_IMAGE_FIELDS = [
  "ttdImageKepala",
  "ttdImageAhliGizi",
  "ttdImageAkuntan",
  "ttdImageYayasan",
  "ttdImageChef",
  "ttdImageAsistenLapangan",
] as const;

const SAFE_IMAGE_DATA_URL_RE = /^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i;
const SAFE_IMAGE_HTTPS_RE = /^https:\/\/[^\s"'<>]+$/i;
const MAX_MEDIA_DATA_CHARS = 1_500_000;

function sanitizeImageAssetPayload(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_MEDIA_DATA_CHARS) return "";
  if (SAFE_IMAGE_DATA_URL_RE.test(trimmed)) return trimmed.replace(/\s+/g, "");
  if (SAFE_IMAGE_HTTPS_RE.test(trimmed)) return trimmed;
  return "";
}

function detectImageMimeType(raw: string): string {
  const m = raw.match(/^data:(image\/[a-z0-9.+-]+);base64,/i);
  if (m && m[1]) return m[1].toLowerCase() === "image/jpg" ? "image/jpeg" : m[1].toLowerCase();
  if (/\.png(\?|$)/i.test(raw)) return "image/png";
  if (/\.webp(\?|$)/i.test(raw)) return "image/webp";
  return "image/jpeg";
}

function parseIkssPhotoKeyMeta(
  rawKey: string,
  plannedDates?: string[],
  explicitDateMap?: Record<string, string>
): { groupKey: string; hariKe: number | null; tanggal: string | null } {
  const k = String(rawKey || "").trim();
  let groupKey = k;
  let hariKe: number | null = null;
  let tanggal: string | null = null;

  const explicitDate = explicitDateMap?.[k];
  if (explicitDate && ISO_DATE_PATTERN.test(explicitDate.trim())) {
    tanggal = explicitDate.trim();
  }

  const dateMarkerIdx = k.indexOf("__date_");
  if (dateMarkerIdx >= 0) {
    groupKey = k.slice(0, dateMarkerIdx) || "sd_besar";
    const dateMatch = k.slice(dateMarkerIdx + 7).match(/^(\d{4}-\d{2}-\d{2})/);
    if (dateMatch && ISO_DATE_PATTERN.test(dateMatch[1])) {
      tanggal = tanggal || dateMatch[1];
    }
  } else {
    const dayMarkerIdx = k.indexOf("__day_");
    if (dayMarkerIdx >= 0) {
      groupKey = k.slice(0, dayMarkerIdx) || "sd_besar";
      const dayMatch = k.slice(dayMarkerIdx + 6).match(/^(\d+)/);
      if (dayMatch) {
        hariKe = Math.max(1, toSafeInt(dayMatch[1], 1, 1, 366));
        if (!tanggal && Array.isArray(plannedDates) && plannedDates[hariKe - 1]) {
          tanggal = toIsoDateOrNull(plannedDates[hariKe - 1]);
        }
      }
    }
  }

  if (!tanggal) {
    const anyIso = k.match(/(\d{4}-\d{2}-\d{2})/);
    if (anyIso && ISO_DATE_PATTERN.test(anyIso[1])) {
      tanggal = anyIso[1];
    }
  }

  if (!hariKe && tanggal && Array.isArray(plannedDates)) {
    const foundIdx = plannedDates.findIndex((d) => String(d || "").trim() === tanggal);
    if (foundIdx >= 0) hariKe = foundIdx + 1;
  }

  return {
    groupKey: clampStr(groupKey || "sd_besar", 100, "sd_besar"),
    hariKe,
    tanggal,
  };
}

/**
 * Projects structured partition payloads into the dedicated relational Neon tables
 * so users immediately see readable rows in Neon Console -> Tables (not just raw JSON blobs).
 * Best-effort per table: failures on optional projection never roll back workspace_partitions.
 */
async function projectPartitionsToRelationalTables(
  sql: ReturnType<typeof getSqlClient>,
  userId: string,
  partitions: NeonPartitionInput[],
  fallbackNamaSppg?: string
): Promise<{ projectedRows: number; sppgProfileId: string | null }> {
  let projectedRows = 0;
  const cachedSppg = userSppgProfileCache.get(userId);
  let sppgProfileId: string | null = cachedSppg?.id || null;
  let idSppgGlobal = cachedSppg?.idSppg || "";
  const url = getNeonDatabaseUrl() || "";
  const hasSppgPartition = partitions.some(
    (p) => p.panel === "sppg" && p.partitionId === "panel_sppg"
  );

  // Only query existing sppg_profiles if not cached and not being upserted right now
  if (!sppgProfileId && !hasSppgPartition) {
    try {
      const existingSppg = (await sql.query(
        `SELECT id, id_sppg FROM sppg_profiles WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 1`,
        [userId]
      )) as Array<{ id: string; id_sppg: string }>;
      if (existingSppg[0]?.id) {
        sppgProfileId = existingSppg[0].id;
        idSppgGlobal = existingSppg[0].id_sppg || "";
        userSppgProfileCache.set(userId, { id: sppgProfileId, idSppg: idSppgGlobal });
      }
    } catch {
      // Table may not exist yet or transient error; continue safely
    }
  }

  // Pass 1: Ensure SPPG profile (+ uploaded logos & TTD images) is upserted first so FK reference exists for child tables
  const mediaUpsertRows: Array<{ key: string; values: unknown[] }> = [];
  const mediaDeleteKeys: Array<{ panel: "sppg" | "ikss"; assetKey: string }> = [];
  let activePlannedDates: string[] = [];

  for (const part of partitions) {
    if (part.panel !== "sppg" || part.partitionId !== "panel_sppg") continue;
    const obj = safeParseObject(part.data);
    if (!obj) continue;
    const profile = (obj.profile && typeof obj.profile === "object" ? obj.profile : {}) as Record<
      string,
      any
    >;
    const namaLembaga =
      clampStr(profile.namaLembaga || fallbackNamaSppg || "SPPG", 240, "SPPG").trim() || "SPPG";
    const rowId = makeSafeId("sppg", [userId]);
    const idSppg = clampStr(profile.idSPPG || "", 120);
    const paperSize = obj.paperSize === "F4" ? "F4" : "A4";
    const rawDates = Array.isArray(profile.periodeDates) ? profile.periodeDates.slice(0, 62) : [];
    activePlannedDates = rawDates.map((d: unknown) => toIsoDateOrNull(d) || "").filter(Boolean);
    const sppgDateRef = activePlannedDates[0] || null;
    const periodeDatesJson = JSON.stringify(rawDates);

    const ttdCfg =
      profile.ttdConfig && typeof profile.ttdConfig === "object"
        ? (profile.ttdConfig as Record<string, any>)
        : {};
    const ttdImagesObj: Record<string, string> = {};
    for (const field of TTD_IMAGE_FIELDS) {
      const cleanedImg = sanitizeImageAssetPayload(ttdCfg[field]);
      if (cleanedImg) {
        ttdImagesObj[field] = cleanedImg;
        mediaUpsertRows.push({
          key: `${userId}:sppg:${field}`,
          values: [
            makeSafeId("med", [userId, "sppg", field]),
            userId,
            rowId,
            "sppg",
            field,
            "ttd_signature",
            "profil_sppg",
            null,
            sppgDateRef,
            cleanedImg,
            detectImageMimeType(cleanedImg),
            Buffer.byteLength(cleanedImg, "utf8"),
            `TTD ${field.replace(/^ttdImage/, "")}`,
          ],
        });
      } else if (field in ttdCfg) {
        mediaDeleteKeys.push({ panel: "sppg", assetKey: field });
      }
    }
    const ttdImagesJson = JSON.stringify(ttdImagesObj);

    try {
      await withNeonRetry(() =>
        sql.query(
          `INSERT INTO sppg_profiles (
            id, user_id, id_sppg, nama_lembaga, alamat, kab_kota, provinsi, no_hp_sppi,
            nama_kepala, nama_ahli_gizi, nama_yayasan, ketua_yayasan, nama_akuntan,
            nama_chef, nama_asisten_lapangan, tahun_anggaran, awal_periode_berikutnya,
            periode_dates, kop_line1, kop_line2, ttd_images, paper_size, onboarding_completed, is_locked, updated_at
          ) VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8,
            $9, $10, $11, $12, $13,
            $14, $15, $16, $17,
            $18::jsonb, $19, $20, $21::jsonb, $22, $23, $24, now()
          )
          ON CONFLICT (id) DO UPDATE SET
            id_sppg = EXCLUDED.id_sppg,
            nama_lembaga = EXCLUDED.nama_lembaga,
            alamat = EXCLUDED.alamat,
            kab_kota = EXCLUDED.kab_kota,
            provinsi = EXCLUDED.provinsi,
            no_hp_sppi = EXCLUDED.no_hp_sppi,
            nama_kepala = EXCLUDED.nama_kepala,
            nama_ahli_gizi = EXCLUDED.nama_ahli_gizi,
            nama_yayasan = EXCLUDED.nama_yayasan,
            ketua_yayasan = EXCLUDED.ketua_yayasan,
            nama_akuntan = EXCLUDED.nama_akuntan,
            nama_chef = EXCLUDED.nama_chef,
            nama_asisten_lapangan = EXCLUDED.nama_asisten_lapangan,
            tahun_anggaran = EXCLUDED.tahun_anggaran,
            awal_periode_berikutnya = EXCLUDED.awal_periode_berikutnya,
            periode_dates = EXCLUDED.periode_dates,
            kop_line1 = EXCLUDED.kop_line1,
            kop_line2 = EXCLUDED.kop_line2,
            ttd_images = EXCLUDED.ttd_images,
            paper_size = EXCLUDED.paper_size,
            onboarding_completed = EXCLUDED.onboarding_completed,
            is_locked = EXCLUDED.is_locked,
            updated_at = now()`,
          [
            rowId,
            userId,
            idSppg,
            namaLembaga,
            clampStr(profile.alamat, 500),
            clampStr(profile.kabKota, 160),
            clampStr(profile.provinsi, 160),
            clampStr(profile.noHpSPPI, 64),
            clampStr(profile.namaKepala, 200),
            clampStr(profile.namaAhliGizi, 200),
            clampStr(profile.namaYayasan, 200),
            clampStr(profile.ketuaYayasan, 200),
            clampStr(profile.namaAkuntan, 200),
            clampStr(profile.namaChef, 200),
            clampStr(profile.namaAsistenLapangan, 200),
            clampStr(profile.tahunAnggaran, 32),
            clampStr(profile.awalPeriodeBerikutnya, 32),
            periodeDatesJson,
            clampStr(obj.kopLine1, 200, "BADAN GIZI NASIONAL"),
            clampStr(obj.kopLine2, 200, "SATUAN PELAYANAN PEMENUHAN GIZI"),
            ttdImagesJson,
            paperSize,
            Boolean(profile.onboardingCompleted),
            Boolean(profile.isLocked),
          ]
        )
      );
      sppgProfileId = rowId;
      idSppgGlobal = idSppg;
      if (url) {
        userSppgProfileCache.set(userId, { id: rowId, idSppg });
      }
      projectedRows += 1;
    } catch (err) {
      console.warn(
        "[Neon] Project sppg_profiles warning:",
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  // Pass 1b: Project uploaded KOP logos (panel_sppg_logos) into sppg_profiles AND user_media_assets
  for (const part of partitions) {
    if (part.panel !== "sppg" || part.partitionId !== "panel_sppg_logos") continue;
    const obj = safeParseObject(part.data);
    if (!obj) continue;
    const hasLeft = "kopLeftLogo" in obj;
    const hasRight = "kopRightLogo" in obj;
    const leftLogo = hasLeft ? sanitizeImageAssetPayload(obj.kopLeftLogo) : "";
    const rightLogo = hasRight ? sanitizeImageAssetPayload(obj.kopRightLogo) : "";
    const rowId = sppgProfileId || makeSafeId("sppg", [userId]);
    const sppgDateRef = activePlannedDates[0] || null;

    if (hasLeft) {
      if (leftLogo) {
        mediaUpsertRows.push({
          key: `${userId}:sppg:kopLeftLogo`,
          values: [
            makeSafeId("med", [userId, "sppg", "kopLeftLogo"]),
            userId,
            sppgProfileId,
            "sppg",
            "kopLeftLogo",
            "logo_left",
            "profil_sppg",
            null,
            sppgDateRef,
            leftLogo,
            detectImageMimeType(leftLogo),
            Buffer.byteLength(leftLogo, "utf8"),
            "Logo Kiri KOP Surat SPPG",
          ],
        });
      } else {
        mediaDeleteKeys.push({ panel: "sppg", assetKey: "kopLeftLogo" });
      }
    }

    if (hasRight) {
      if (rightLogo) {
        mediaUpsertRows.push({
          key: `${userId}:sppg:kopRightLogo`,
          values: [
            makeSafeId("med", [userId, "sppg", "kopRightLogo"]),
            userId,
            sppgProfileId,
            "sppg",
            "kopRightLogo",
            "logo_right",
            "profil_sppg",
            null,
            sppgDateRef,
            rightLogo,
            detectImageMimeType(rightLogo),
            Buffer.byteLength(rightLogo, "utf8"),
            "Logo Kanan KOP Surat SPPG",
          ],
        });
      } else {
        mediaDeleteKeys.push({ panel: "sppg", assetKey: "kopRightLogo" });
      }
    }

    try {
      await withNeonRetry(() =>
        sql.query(
          `INSERT INTO sppg_profiles (id, user_id, nama_lembaga, kop_left_logo, kop_right_logo, updated_at)
           VALUES ($1, $2, $3, $4, $5, now())
           ON CONFLICT (id) DO UPDATE SET
             kop_left_logo = CASE WHEN $6 THEN EXCLUDED.kop_left_logo ELSE sppg_profiles.kop_left_logo END,
             kop_right_logo = CASE WHEN $7 THEN EXCLUDED.kop_right_logo ELSE sppg_profiles.kop_right_logo END,
             updated_at = now()`,
          [
            rowId,
            userId,
            clampStr(fallbackNamaSppg || "SPPG", 240, "SPPG") || "SPPG",
            leftLogo,
            rightLogo,
            hasLeft,
            hasRight,
          ]
        )
      );
      if (!sppgProfileId) {
        sppgProfileId = rowId;
        if (url) userSppgProfileCache.set(userId, { id: rowId, idSppg: idSppgGlobal });
      }
      projectedRows += 1;
    } catch (err) {
      console.warn(
        "[Neon] Project sppg_profiles logos warning:",
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  // Pass 2: Collect all relational rows in memory, then flush each table in batched multi-row SQL queries in parallel
  const pmSekolahRows: Array<{ key: string; values: unknown[] }> = [];
  const pmTigabRows: Array<{ key: string; values: unknown[] }> = [];
  const pmDateRows: Array<{ key: string; values: unknown[] }> = [];
  const menuRows: Array<{ key: string; values: unknown[] }> = [];
  const giziRows: Array<{ key: string; values: unknown[] }> = [];
  const fcRows: Array<{ key: string; values: unknown[] }> = [];
  const poRows: Array<{ key: string; values: unknown[] }> = [];
  const ikssRows: Array<{ key: string; values: unknown[] }> = [];
  const sopRows: Array<{ key: string; values: unknown[] }> = [];
  const arsipRows: Array<{ key: string; values: unknown[] }> = [];
  let queuedCount = projectedRows;

  for (const part of partitions) {
    if (queuedCount >= MAX_RELATIONAL_ROWS_PER_SYNC) break;
    const obj = safeParseObject(part.data);
    if (!obj) continue;

    // --- PENERIMA MANFAAT ---
    if (part.panel === "penerima") {
      if (part.partitionId === "panel_penerima_base") {
        const sekolahList = Array.isArray(obj.sekolah) ? obj.sekolah : [];
        for (const s of sekolahList) {
          if (queuedCount >= MAX_RELATIONAL_ROWS_PER_SYNC) break;
          if (!s || typeof s !== "object") continue;
          const id = makeSafeId("pm_skl", [userId, s.id || s.namaSekolah]);
          pmSekolahRows.push({
            key: id,
            values: [
              id,
              userId,
              sppgProfileId,
              idSppgGlobal,
              1,
              clampStr(s.namaSekolah || "Sekolah", 240, "Sekolah"),
              clampStr(s.alamatDesa, 300),
              "sekolah",
              "sd_mi_slb",
              toSafeInt(s.porsiBesar),
              toSafeInt(s.porsiKecil),
              toSafeInt(s.alergi),
            ],
          });
          queuedCount += 1;
        }
        const tigabList = Array.isArray(obj.tigab) ? obj.tigab : [];
        for (const t of tigabList) {
          if (queuedCount >= MAX_RELATIONAL_ROWS_PER_SYNC) break;
          if (!t || typeof t !== "object") continue;
          const id = makeSafeId("pm_3b", [userId, t.id || t.namaDesa]);
          const namaDesa = clampStr(t.namaDesa || "Posyandu 3B", 240, "Posyandu 3B");
          pmTigabRows.push({
            key: id,
            values: [
              id,
              userId,
              sppgProfileId,
              idSppgGlobal,
              1,
              namaDesa,
              namaDesa,
              "tiga_b",
              "posyandu_3b",
              toSafeInt(t.bumil),
              toSafeInt(t.busui),
              toSafeInt(t.balita),
              toSafeInt(t.mpAsi),
              toSafeInt(t.alergi),
            ],
          });
          queuedCount += 1;
        }
      } else if (part.kind === "panel_date") {
        const dayObj = (obj.activeDay || obj.poolDay) as Record<string, any> | undefined;
        const uraian = dayObj && Array.isArray(dayObj.uraian) ? dayObj.uraian : [];
        const tanggal = toIsoDateOrNull(part.dateKey || dayObj?.tanggal);
        const hariKe = Math.max(1, toSafeInt(dayObj?.hariKe, 1, 1, 366));
        for (const u of uraian) {
          if (queuedCount >= MAX_RELATIONAL_ROWS_PER_SYNC) break;
          if (!u || typeof u !== "object") continue;
          const tipeUnit = ALLOWED_PM_UNIT.has(String(u.tipeUnit)) ? String(u.tipeUnit) : "sekolah";
          const kategori = ALLOWED_PM_KAT.has(String(u.kategori)) ? String(u.kategori) : "sd_mi_slb";
          const id = makeSafeId("pm_d", [userId, tanggal || `h${hariKe}`, u.id || u.nama]);
          pmDateRows.push({
            key: id,
            values: [
              id,
              userId,
              sppgProfileId,
              idSppgGlobal,
              hariKe,
              tanggal,
              clampStr(u.nama || "Unit Sasaran", 240, "Unit Sasaran"),
              tipeUnit,
              kategori,
              clampStr(u.balitaTargetId, 64),
              toSafeInt(u.porsiBesar),
              toSafeInt(u.porsiKecil),
              toSafeInt(u.bumil),
              toSafeInt(u.busui),
              toSafeInt(u.alergiBesar),
              toSafeInt(u.alergiKecil),
              toSafeInt(u.sampelBesar),
              toSafeInt(u.sampelKecil),
            ],
          });
          queuedCount += 1;
        }
      }
    }

    // --- MASTER MENU ---
    if (part.panel === "menu" && part.kind === "panel_date") {
      const byPlanId = (obj.byPlanId && typeof obj.byPlanId === "object" ? obj.byPlanId : {}) as Record<
        string,
        any
      >;
      const tanggal = toIsoDateOrNull(part.dateKey);
      for (const [planId, entry] of Object.entries(byPlanId)) {
        if (queuedCount >= MAX_RELATIONAL_ROWS_PER_SYNC) break;
        if (!entry || typeof entry !== "object") continue;
        const dayData = (entry.dayByDate || entry.dayAtIndex?.day) as Record<string, any> | undefined;
        if (!dayData || typeof dayData !== "object") continue;
        const hariKe = Math.max(
          1,
          toSafeInt(entry.dayAtIndex?.idx !== undefined ? Number(entry.dayAtIndex.idx) + 1 : dayData.hariKe, 1, 1, 366)
        );
        const namaMenu = clampStr(dayData.namaMenu || "", 260).trim();
        const hasContent =
          namaMenu ||
          dayData.karbohidrat ||
          dayData.laukHewani ||
          dayData.laukNabati ||
          dayData.sayur ||
          dayData.buah ||
          dayData.susu;
        if (!hasContent) continue;
        const dietType = ALLOWED_DIET_TYPES.has(String(dayData.dietType))
          ? String(dayData.dietType)
          : "Standar";
        const sasaranIds = Array.isArray(entry.sasaranIds) ? entry.sasaranIds.join(",") : "";
        const id = makeSafeId("mn", [userId, planId, tanggal || `h${hariKe}`]);
        menuRows.push({
          key: id,
          values: [
            id,
            userId,
            sppgProfileId,
            clampStr(planId, 80, "default"),
            clampStr(dayData.planTitle || planId, 160, "Menu Utama"),
            dietType,
            clampStr(sasaranIds, 400),
            hariKe,
            tanggal,
            namaMenu || "(Tanpa Judul Menu)",
            clampStr(dayData.karbohidrat, 240),
            clampStr(dayData.laukHewani, 240),
            clampStr(dayData.laukNabati, 240),
            clampStr(dayData.sayur, 240),
            clampStr(dayData.buah || dayData.buahSusu, 240),
            clampStr(dayData.susu, 240),
          ],
        });
        queuedCount += 1;
      }
    }

    // --- SANDBOX GIZI ---
    if (part.panel === "gizi" && part.partitionId === "panel_gizi_base") {
      const items = Array.isArray(obj.cekGiziItems) ? obj.cekGiziItems : [];
      for (const item of items) {
        if (queuedCount >= MAX_RELATIONAL_ROWS_PER_SYNC) break;
        if (!item || typeof item !== "object") continue;
        const id = makeSafeId("gz", [userId, item.id || item.namaMenu || item.tkpiId]);
        giziRows.push({
          key: id,
          values: [
            id,
            userId,
            "koleksi_menu",
            clampStr(item.namaMenu || "Menu Sandbox", 240, "Menu Sandbox"),
            clampStr(item.tkpiId, 120),
            clampStr(item.namaBahan || item.namaMenu || "Bahan", 240, "Bahan"),
            toSafeNum(item.berat ?? item.beratBB, 0, 0, 100_000),
            toSafeNum(item.hargaSatuan, 0, 0, 99_999_999),
            toSafeNum(item.bdd, 100, 0, 100),
            clampStr(item.urt || item.catatan, 240),
          ],
        });
        queuedCount += 1;
      }
    }

    // --- NILAI GIZI & FOOD COST ---
    if (part.panel === "foodcost" && part.kind === "panel_date") {
      const days = Array.isArray(obj.activeDays)
        ? obj.activeDays
        : Array.isArray(obj.poolDays)
        ? obj.poolDays
        : [];
      const tanggal = toIsoDateOrNull(part.dateKey);
      for (const fc of days) {
        if (queuedCount >= MAX_RELATIONAL_ROWS_PER_SYNC) break;
        if (!fc || typeof fc !== "object") continue;
        const jenisMenu = ALLOWED_FC_TYPES.has(String(fc.jenisMenu)) ? String(fc.jenisMenu) : "Basah";
        const hariKe = Math.max(1, toSafeInt(fc.hariKe, 1, 1, 366));
        const groups: Array<{ porsi: "besar" | "kecil"; label: string; arr: any[] }> = [
          {
            porsi: "besar",
            label: "Porsi Besar",
            arr: Array.isArray(fc.porsiBesarBahan) ? fc.porsiBesarBahan : [],
          },
          {
            porsi: "kecil",
            label: "Porsi Kecil",
            arr: Array.isArray(fc.porsiKecilBahan) ? fc.porsiKecilBahan : [],
          },
        ];
        for (const g of groups) {
          for (const b of g.arr) {
            if (queuedCount >= MAX_RELATIONAL_ROWS_PER_SYNC) break;
            if (!b || typeof b !== "object") continue;
            const namaBahan = clampStr(b.namaBahan || b.nama || "", 240).trim();
            if (!namaBahan && !b.tkpiId) continue;
            const formula = ALLOWED_FC_FORMULAS.has(String(b.formula)) ? String(b.formula) : "kg";
            const id = makeSafeId("fc", [
              userId,
              tanggal || `h${hariKe}`,
              jenisMenu,
              g.porsi,
              b.id || b.tkpiId || namaBahan,
            ]);
            fcRows.push({
              key: id,
              values: [
                id,
                userId,
                sppgProfileId,
                hariKe,
                tanggal,
                jenisMenu,
                g.label,
                g.porsi,
                clampStr(fc.namaMenu, 240),
                clampStr(b.tkpiId, 120),
                namaBahan || "Bahan",
                toSafeNum(b.beratBB ?? b.berat ?? b.gram, 0, 0, 100_000),
                clampStr(b.satuan || "KG", 32, "KG"),
                toSafeNum(b.hargaSatuan, 0, 0, 99_999_999),
                formula,
                toSafeNum(b.bdd, 100, 0, 100),
                toSafeNum(fc.bufferPct, 2.5, 0, 100),
                toSafeNum(fc.bumbuPct, 10, 0, 100),
              ],
            });
            queuedCount += 1;
          }
        }
      }
    }

    // --- PO BAHAN & NOTA LOGISTIK ---
    if (part.panel === "nota") {
      const mapObj = (obj.savedItemsByKey || obj.unmappedSavedItemsByKey || {}) as Record<string, any[]>;
      const tanggalPo = toIsoDateOrNull(part.dateKey) || new Date().toISOString().slice(0, 10);
      for (const [sheetKey, rows] of Object.entries(mapObj)) {
        if (!Array.isArray(rows)) continue;
        for (let idx = 0; idx < rows.length; idx++) {
          if (queuedCount >= MAX_RELATIONAL_ROWS_PER_SYNC) break;
          const r = rows[idx];
          if (!r || typeof r !== "object") continue;
          const namaBahan = clampStr(r.namaBahan || r.nama || r.uraian || "", 240).trim();
          if (!namaBahan) continue;
          const jumlah = toSafeNum(r.jumlah ?? r.qty ?? r.kebutuhan, 0, 0, 1_000_000);
          const hargaSatuan = toSafeNum(r.hargaSatuan ?? r.harga, 0, 0, 99_999_999);
          const totalHarga = toSafeNum(r.totalHarga ?? jumlah * hargaSatuan, 0, 0, 999_999_999);
          const id = makeSafeId("po", [userId, sheetKey, r.id || idx]);
          poRows.push({
            key: id,
            values: [
              id,
              userId,
              sppgProfileId,
              clampStr(r.nomorPo || `PO-${tanggalPo}`, 80),
              tanggalPo,
              clampStr(sheetKey, 160, "Nota Pesanan Harian"),
              clampStr(r.namaPemasok || r.supplier, 200),
              clampStr(r.kontakPemasok || r.kontak, 80),
              clampStr(r.kategori || "Bahan Utama", 120, "Bahan Utama"),
              namaBahan,
              jumlah,
              clampStr(r.satuan || "KG", 32, "KG"),
              hargaSatuan,
              totalHarga,
              "draft",
              clampStr(r.keterangan || r.catatan, 300),
            ],
          });
          queuedCount += 1;
        }
      }
    }

    // --- MENU IKSS (including uploaded photo URLs/base64 per date) ---
    if (part.panel === "ikss" && (part.kind === "panel_date" || part.partitionId === "panel_ikss_base")) {
      const overrides = ((part.kind === "panel_date" ? obj.dayOverrides : obj.unmappedDayOverrides) || {}) as Record<string, any>;
      const posts = ((part.kind === "panel_date" ? obj.dailyPosts : obj.unmappedDailyPosts) || {}) as Record<string, any>;
      const photos = ((part.kind === "panel_date" ? obj.photos : obj.unmappedPhotos) || {}) as Record<string, any>;
      const keys = Array.from(
        new Set([...Object.keys(overrides), ...Object.keys(posts), ...Object.keys(photos)])
      );
      const tanggalDefault = part.kind === "panel_date" ? toIsoDateOrNull(part.dateKey) : null;
      for (const k of keys) {
        if (queuedCount >= MAX_RELATIONAL_ROWS_PER_SYNC) break;
        const ov = overrides[k] || {};
        const po = posts[k] || {};
        const parsedKey = parseIkssPhotoKeyMeta(k, activePlannedDates);
        const hariKe = Math.max(1, toSafeInt(parsedKey.hariKe ?? ov.hariKe, 1, 1, 366));
        const tanggal = toIsoDateOrNull(ov.tanggal) || tanggalDefault || parsedKey.tanggal;
        const cleanedPhoto = sanitizeImageAssetPayload(photos[k] ?? po.photoUrl ?? ov.photoUrl);
        const caption = clampStr(po.caption || po.customMenuName || ov.namaMenu, 500);
        const id = makeSafeId("ikss", [userId, k]);
        const postedAt = po.postedAt && !Number.isNaN(Date.parse(po.postedAt)) ? po.postedAt : null;

        if (cleanedPhoto) {
          mediaUpsertRows.push({
            key: `${userId}:ikss:${k}`,
            values: [
              makeSafeId("med", [userId, "ikss", k]),
              userId,
              sppgProfileId,
              "ikss",
              clampStr(k, 160),
              "ikss_photo",
              parsedKey.groupKey,
              hariKe,
              tanggal,
              cleanedPhoto,
              detectImageMimeType(cleanedPhoto),
              Buffer.byteLength(cleanedPhoto, "utf8"),
              caption,
            ],
          });
        } else if (k in photos) {
          mediaDeleteKeys.push({ panel: "ikss", assetKey: clampStr(k, 160) });
        }

        ikssRows.push({
          key: id,
          values: [
            id,
            userId,
            sppgProfileId,
            parsedKey.groupKey,
            hariKe,
            tanggal,
            clampStr(po.customMenuName || ov.namaMenu, 260),
            toSafeInt(ov.jumlahManfaat),
            toSafeNum(ov.energi, 0, 0, 20_000),
            toSafeNum(ov.protein, 0, 0, 2_000),
            toSafeNum(ov.lemak, 0, 0, 2_000),
            toSafeNum(ov.kh, 0, 0, 5_000),
            toSafeNum(ov.serat, 0, 0, 1_000),
            Boolean(po.posted),
            postedAt,
            caption,
            cleanedPhoto,
          ],
        });
        queuedCount += 1;
      }
    }

    // --- FORM SOP ---
    if (part.panel === "sop" && part.kind === "panel_date") {
      const mapKeyToSubTab: Array<[string, string]> = [
        ["organoleptikByDate", "organoleptik"],
        ["pemorsianByDate", "pemorsian"],
        ["sampelByDate", "sampel"],
        ["penyimpananByDate", "penyimpanan"],
        ["suhuMasakByDate", "suhu_masak"],
        ["pendinginanByDate", "pendinginan"],
        ["suhuOmprengByDate", "suhu_ompreng"],
      ];
      const tanggal = toIsoDateOrNull(part.dateKey);
      for (const [mapKey, subTab] of mapKeyToSubTab) {
        if (!ALLOWED_SOP_SUBTABS.has(subTab)) continue;
        const entries = obj[mapKey];
        if (!entries || typeof entries !== "object") continue;
        for (const [entryKey, val] of Object.entries(entries)) {
          if (queuedCount >= MAX_RELATIONAL_ROWS_PER_SYNC) break;
          if (!val || typeof val !== "object") continue;
          const rec = val as Record<string, any>;
          const id = makeSafeId("sop", [userId, subTab, entryKey]);
          sopRows.push({
            key: id,
            values: [
              id,
              userId,
              sppgProfileId,
              subTab,
              tanggal,
              clampStr(rec.kelompokSasaranLabel, 200),
              clampStr(rec.namaMakanan || rec.namaHidangan || rec.siklusMenu, 260),
              clampStr(rec.kesimpulan || rec.kondisi || "OK", 60, "OK"),
              clampStr(rec.namaPemeriksa || rec.namaPetugas || rec.petugas, 180),
              JSON.stringify(rec).slice(0, 60_000),
            ],
          });
          queuedCount += 1;
        }
      }
    }

    // --- ARSIP DOKUMEN ---
    if (part.panel === "arsip" && part.kind === "panel_item" && part.partitionId.startsWith("arsip_d_")) {
      const source = obj.source === "sop" ? "sop" : "ikss";
      const id = makeSafeId("ars", [userId, obj.id || part.partitionId]);
      arsipRows.push({
        key: id,
        values: [
          id,
          userId,
          source,
          clampStr(obj.subType, 80),
          clampStr(obj.title || "Arsip Dokumen", 260, "Arsip Dokumen"),
          clampStr(obj.periodeLabel, 120),
          clampStr(obj.sasaranSummary, 300),
          Boolean(obj.isAutoArchive),
          JSON.stringify(obj).slice(0, 120_000),
        ],
      });
      queuedCount += 1;
    }
  }

  const flushTasks: Array<{ label: string; run: () => Promise<number> }> = [];
  if (pmSekolahRows.length > 0) {
    flushTasks.push({
      label: "penerima_sekolah",
      run: () =>
        batchUpsertRows(sql, {
          table: "penerima_manfaat",
          columns: [
            "id",
            "user_id",
            "sppg_profile_id",
            "id_sppg",
            "hari_ke",
            "nama_unit",
            "alamat_desa",
            "tipe_unit",
            "kategori",
            "porsi_besar",
            "porsi_kecil",
            "alergi_besar",
          ],
          conflictTarget: "id",
          updateColumns: [
            "sppg_profile_id",
            "id_sppg",
            "nama_unit",
            "alamat_desa",
            "porsi_besar",
            "porsi_kecil",
            "alergi_besar",
          ],
          rows: pmSekolahRows,
        }),
    });
  }
  if (pmTigabRows.length > 0) {
    flushTasks.push({
      label: "penerima_3b",
      run: () =>
        batchUpsertRows(sql, {
          table: "penerima_manfaat",
          columns: [
            "id",
            "user_id",
            "sppg_profile_id",
            "id_sppg",
            "hari_ke",
            "nama_unit",
            "alamat_desa",
            "tipe_unit",
            "kategori",
            "bumil",
            "busui",
            "balita",
            "mp_asi",
            "alergi_kecil",
          ],
          conflictTarget: "id",
          updateColumns: [
            "sppg_profile_id",
            "id_sppg",
            "nama_unit",
            "bumil",
            "busui",
            "balita",
            "mp_asi",
            "alergi_kecil",
          ],
          rows: pmTigabRows,
        }),
    });
  }
  if (pmDateRows.length > 0) {
    flushTasks.push({
      label: "penerima_date",
      run: () =>
        batchUpsertRows(sql, {
          table: "penerima_manfaat",
          columns: [
            "id",
            "user_id",
            "sppg_profile_id",
            "id_sppg",
            "hari_ke",
            "tanggal",
            "nama_unit",
            "tipe_unit",
            "kategori",
            "balita_target_id",
            "porsi_besar",
            "porsi_kecil",
            "bumil",
            "busui",
            "alergi_besar",
            "alergi_kecil",
            "sampel_besar",
            "sampel_kecil",
          ],
          conflictTarget: "id",
          updateColumns: [
            "sppg_profile_id",
            "hari_ke",
            "tanggal",
            "nama_unit",
            "tipe_unit",
            "kategori",
            "balita_target_id",
            "porsi_besar",
            "porsi_kecil",
            "bumil",
            "busui",
            "alergi_besar",
            "alergi_kecil",
            "sampel_besar",
            "sampel_kecil",
          ],
          rows: pmDateRows,
        }),
    });
  }
  if (menuRows.length > 0) {
    flushTasks.push({
      label: "master_menu",
      run: () =>
        batchUpsertRows(sql, {
          table: "master_menu",
          columns: [
            "id",
            "user_id",
            "sppg_profile_id",
            "plan_id",
            "plan_title",
            "diet_type",
            "sasaran_ids",
            "hari_ke",
            "tanggal",
            "nama_menu",
            "karbohidrat",
            "lauk_hewani",
            "lauk_nabati",
            "sayur",
            "buah",
            "susu",
          ],
          conflictTarget: "id",
          updateColumns: [
            "sppg_profile_id",
            "plan_title",
            "diet_type",
            "sasaran_ids",
            "hari_ke",
            "tanggal",
            "nama_menu",
            "karbohidrat",
            "lauk_hewani",
            "lauk_nabati",
            "sayur",
            "buah",
            "susu",
          ],
          rows: menuRows,
        }),
    });
  }
  if (giziRows.length > 0) {
    flushTasks.push({
      label: "sandbox_gizi",
      run: () =>
        batchUpsertRows(sql, {
          table: "sandbox_gizi",
          columns: [
            "id",
            "user_id",
            "tipe_entri",
            "nama_menu_resep",
            "tkpi_id",
            "nama_bahan",
            "berat_bb",
            "harga_satuan",
            "bdd",
            "catatan",
          ],
          conflictTarget: "id",
          updateColumns: [
            "nama_menu_resep",
            "tkpi_id",
            "nama_bahan",
            "berat_bb",
            "harga_satuan",
            "bdd",
            "catatan",
          ],
          rows: giziRows,
        }),
    });
  }
  if (fcRows.length > 0) {
    flushTasks.push({
      label: "nilai_gizi_food_cost",
      run: () =>
        batchUpsertRows(sql, {
          table: "nilai_gizi_food_cost",
          columns: [
            "id",
            "user_id",
            "sppg_profile_id",
            "hari_ke",
            "tanggal",
            "jenis_menu",
            "kategori_label",
            "porsi_tipe",
            "nama_menu",
            "tkpi_id",
            "nama_bahan",
            "berat_bb",
            "satuan_po",
            "harga_satuan",
            "formula",
            "bdd",
            "buffer_pct",
            "bumbu_pct",
          ],
          conflictTarget: "id",
          updateColumns: [
            "sppg_profile_id",
            "hari_ke",
            "tanggal",
            "nama_menu",
            "tkpi_id",
            "nama_bahan",
            "berat_bb",
            "satuan_po",
            "harga_satuan",
            "formula",
            "bdd",
            "buffer_pct",
            "bumbu_pct",
          ],
          rows: fcRows,
        }),
    });
  }
  if (poRows.length > 0) {
    flushTasks.push({
      label: "po_bahan",
      run: () =>
        batchUpsertRows(sql, {
          table: "po_bahan",
          columns: [
            "id",
            "user_id",
            "sppg_profile_id",
            "nomor_po",
            "tanggal_po",
            "nama_sheet",
            "nama_pemasok",
            "kontak_pemasok",
            "kategori_bahan",
            "nama_bahan",
            "jumlah",
            "satuan",
            "harga_satuan",
            "total_harga",
            "status_po",
            "keterangan",
          ],
          conflictTarget: "id",
          updateColumns: [
            "sppg_profile_id",
            "tanggal_po",
            "nama_pemasok",
            "nama_bahan",
            "jumlah",
            "satuan",
            "harga_satuan",
            "total_harga",
            "keterangan",
          ],
          rows: poRows,
        }),
    });
  }
  if (ikssRows.length > 0) {
    flushTasks.push({
      label: "menu_ikss",
      run: () =>
        batchUpsertRows(sql, {
          table: "menu_ikss",
          columns: [
            "id",
            "user_id",
            "sppg_profile_id",
            "group_key",
            "hari_ke",
            "tanggal",
            "nama_menu",
            "jumlah_manfaat",
            "energi_kkal",
            "protein_g",
            "lemak_g",
            "kh_g",
            "serat_g",
            "posted",
            "posted_at",
            "caption",
            "photo_url",
          ],
          conflictTarget: "id",
          updateColumns: [
            "sppg_profile_id",
            "tanggal",
            "nama_menu",
            "jumlah_manfaat",
            "energi_kkal",
            "protein_g",
            "lemak_g",
            "kh_g",
            "serat_g",
            "posted",
            "posted_at",
            "caption",
            "photo_url",
          ],
          rows: ikssRows,
          maxRowsPerBatch: 15,
        }),
    });
  }
  if (mediaUpsertRows.length > 0) {
    flushTasks.push({
      label: "user_media_assets",
      run: () =>
        batchUpsertRows(sql, {
          table: "user_media_assets",
          columns: [
            "id",
            "user_id",
            "sppg_profile_id",
            "panel",
            "asset_key",
            "asset_type",
            "group_key",
            "hari_ke",
            "tanggal",
            "image_data",
            "mime_type",
            "byte_size",
            "caption",
          ],
          conflictTarget: "user_id, panel, asset_key",
          updateColumns: [
            "sppg_profile_id",
            "asset_type",
            "group_key",
            "hari_ke",
            "tanggal",
            "image_data",
            "mime_type",
            "byte_size",
            "caption",
          ],
          rows: mediaUpsertRows,
          maxRowsPerBatch: 10,
          maxBytesPerBatch: 1_500_000,
        }),
    });
  }
  if (mediaDeleteKeys.length > 0) {
    for (const delItem of mediaDeleteKeys) {
      flushTasks.push({
        label: `del_media_${delItem.panel}`,
        run: async () => {
          await withNeonRetry(() =>
            sql.query(
              `DELETE FROM user_media_assets WHERE user_id = $1 AND panel = $2 AND asset_key = $3`,
              [userId, delItem.panel, delItem.assetKey]
            )
          );
          return 0;
        },
      });
    }
  }
  if (sopRows.length > 0) {
    flushTasks.push({
      label: "form_sop",
      run: () =>
        batchUpsertRows(sql, {
          table: "form_sop",
          columns: [
            "id",
            "user_id",
            "sppg_profile_id",
            "sub_tab",
            "tanggal",
            "kelompok_sasaran",
            "nama_hidangan_menu",
            "status_hasil",
            "petugas",
            "payload",
          ],
          casts: { 9: "::jsonb" },
          conflictTarget: "id",
          updateColumns: [
            "sppg_profile_id",
            "tanggal",
            "kelompok_sasaran",
            "nama_hidangan_menu",
            "status_hasil",
            "petugas",
            "payload",
          ],
          rows: sopRows,
          maxRowsPerBatch: 20,
        }),
    });
  }
  if (arsipRows.length > 0) {
    flushTasks.push({
      label: "arsip_dokumen",
      run: () =>
        batchUpsertRows(sql, {
          table: "arsip_dokumen",
          columns: [
            "id",
            "user_id",
            "source",
            "sub_type",
            "title",
            "periode_label",
            "sasaran_summary",
            "is_auto_archive",
            "payload",
          ],
          casts: { 8: "::jsonb" },
          conflictTarget: "id",
          updateColumns: [
            "source",
            "sub_type",
            "title",
            "periode_label",
            "sasaran_summary",
            "is_auto_archive",
            "payload",
          ],
          rows: arsipRows,
          maxRowsPerBatch: 15,
        }),
    });
  }

  if (flushTasks.length > 0) {
    const settled = await Promise.allSettled(flushTasks.map((t) => t.run()));
    settled.forEach((res, idx) => {
      if (res.status === "fulfilled") {
        projectedRows += res.value;
      } else {
        console.warn(
          `[Neon] Project ${flushTasks[idx].label} warning:`,
          res.reason instanceof Error ? res.reason.message : String(res.reason)
        );
      }
    });
  }

  return { projectedRows, sppgProfileId };
}

export async function deletePartitionsFromNeon(
  userId: string,
  deletedPartitionIds: string[]
): Promise<{ ok: boolean; deletedCount: number }> {
  if (!isNeonConfigured() || !SAFE_ID_PATTERN.test(userId)) {
    return { ok: false, deletedCount: 0 };
  }
  const cleanIds = Array.from(
    new Set(
      (deletedPartitionIds || [])
        .map((id) => String(id || "").trim())
        .filter((id) => SAFE_ID_PATTERN.test(id))
    )
  ).slice(0, 100);
  if (cleanIds.length === 0) return { ok: true, deletedCount: 0 };

  try {
    await ensureNeonSchemaReady();
    const sql = getSqlClient();
    await withNeonRetry(() =>
      sql.query(
        `DELETE FROM workspace_partitions WHERE user_id = $1 AND partition_id = ANY($2::text[])`,
        [userId, cleanIds]
      )
    );
    return { ok: true, deletedCount: cleanIds.length };
  } catch (err) {
    console.warn(
      "[Neon] Delete partitions warning:",
      err instanceof Error ? err.message : String(err)
    );
    return { ok: false, deletedCount: 0 };
  }
}

export async function syncPartitionsToNeon(
  userId: string,
  partitions: NeonPartitionInput[],
  userMeta?: {
    email?: string;
    displayName?: string;
    namaSPPG?: string;
    role?: "USER" | "ADMIN";
    deletedPartitionIds?: string[];
  }
): Promise<{
  ok: boolean;
  syncedCount: number;
  projectedRows: number;
  error?: string;
}> {
  if (!isNeonConfigured()) {
    const conn = inspectNeonConnection();
    return {
      ok: false,
      syncedCount: 0,
      projectedRows: 0,
      error: conn.diagnosticMessage || "DATABASE_URL belum diatur di server.",
    };
  }
  if (!SAFE_ID_PATTERN.test(userId)) {
    return {
      ok: false,
      syncedCount: 0,
      projectedRows: 0,
      error: "Identitas pengguna tidak valid.",
    };
  }

  return enqueueUserNeonTask(userId, async () => {
    let syncedCount = 0;
    let projectedRows = 0;

    try {
      const schemaOk = await withNeonRetry(() => ensureNeonSchemaReady());
      if (!schemaOk) {
        const msg = "Gagal menyiapkan tabel otomatis di Neon. Periksa DATABASE_URL dan pastikan branch sedang aktif.";
        recordNeonMirrorFailure(msg);
        return { ok: false, syncedCount: 0, projectedRows: 0, error: msg };
      }

      const sql = getSqlClient();
      await ensureNeonUser({
        userId,
        email: userMeta?.email,
        displayName: userMeta?.displayName,
        role: userMeta?.role,
      });

      const partitionRowsToUpsert: Array<{ key: string; values: unknown[] }> = [];
      for (const item of partitions) {
        const partitionId = String(item.partitionId || "").trim();
        const panel = String(item.panel || "").trim();
        const kind = ALLOWED_KINDS.has(String(item.kind || ""))
          ? String(item.kind)
          : "panel_base";
        const dataStr =
          typeof item.data === "string" ? item.data : JSON.stringify(item.data ?? {});
        if (!SAFE_ID_PATTERN.test(partitionId)) continue;
        if (!ALLOWED_PANELS.has(panel)) continue;
        if (Buffer.byteLength(dataStr, "utf8") > MAX_PARTITION_BYTES) continue;

        partitionRowsToUpsert.push({
          key: `${userId}:${partitionId}`,
          values: [
            userId,
            partitionId,
            panel,
            kind,
            item.dateKey ? String(item.dateKey).slice(0, 16) : null,
            dataStr,
            item.txId ? String(item.txId).slice(0, 64) : null,
            Number.isFinite(item.txRevision)
              ? Math.max(0, Math.floor(Number(item.txRevision)))
              : 0,
            item.writerId ? String(item.writerId).slice(0, 64) : null,
          ],
        });
      }

      if (partitionRowsToUpsert.length > 0) {
        syncedCount = await batchUpsertRows(sql, {
          table: "workspace_partitions",
          columns: [
            "user_id",
            "partition_id",
            "panel",
            "kind",
            "date_key",
            "data",
            "tx_id",
            "tx_revision",
            "writer_id",
          ],
          conflictTarget: "user_id, partition_id",
          updateColumns: ["panel", "kind", "date_key", "data", "tx_id", "tx_revision", "writer_id"],
          rows: partitionRowsToUpsert,
          maxRowsPerBatch: 15,
          maxBytesPerBatch: 1_800_000,
        });
      }

      if (userMeta?.deletedPartitionIds?.length) {
        await deletePartitionsFromNeon(userId, userMeta.deletedPartitionIds);
      }

      // Automatically project structured data into the dedicated Neon module tables (batched & parallel)
      const projRes = await projectPartitionsToRelationalTables(
        sql,
        userId,
        partitions,
        userMeta?.namaSPPG
      );
      projectedRows = projRes.projectedRows;

      recordNeonMirrorSuccess(syncedCount);
      return { ok: true, syncedCount, projectedRows };
    } catch (err) {
      const errMsg =
        err instanceof Error ? err.message : "Gagal menyimpan partisi ke Neon.";
      if (errMsg.includes("23503") || errMsg.toLowerCase().includes("foreign key")) {
        ensuredNeonUsersCache.delete(userId);
        userSppgProfileCache.delete(userId);
      }
      console.error("[Neon] Sync partitions failed:", errMsg);
      const safeErr =
        "Gagal menyimpan partisi ke Neon. Pastikan DATABASE_URL valid dan branch aktif.";
      recordNeonMirrorFailure(safeErr);
      return {
        ok: false,
        syncedCount,
        projectedRows,
        error: safeErr,
      };
    }
  });
}

export async function loadWorkspaceFromNeon(userId: string): Promise<{
  ok: boolean;
  partitions: Array<{
    partitionId: string;
    userId: string;
    ownerEmail: string;
    panel: string;
    kind: string;
    dateKey: string | null;
    data: string;
    updatedAt: string;
  }>;
  error?: string;
}> {
  if (!isNeonConfigured()) {
    const conn = inspectNeonConnection();
    return {
      ok: false,
      partitions: [],
      error: conn.diagnosticMessage || "DATABASE_URL belum diatur di server.",
    };
  }
  if (!SAFE_ID_PATTERN.test(userId)) {
    return { ok: false, partitions: [], error: "Identitas pengguna tidak valid." };
  }
  try {
    await withNeonRetry(() => ensureNeonSchemaReady());
    const sql = getSqlClient();
    const rows = (await withNeonRetry(() =>
      sql.query(
        `SELECT wp.partition_id, wp.user_id, COALESCE(u.email, '') AS owner_email,
                wp.panel, wp.kind, wp.date_key, wp.data, wp.updated_at
         FROM workspace_partitions wp
         LEFT JOIN users u ON u.id = wp.user_id
         WHERE wp.user_id = $1
         ORDER BY wp.updated_at DESC`,
        [userId]
      )
    )) as Array<{
      partition_id: string;
      user_id: string;
      owner_email: string;
      panel: string;
      kind: string;
      date_key: string | null;
      data: string;
      updated_at: string;
    }>;

    const partitions = rows.map((r) => ({
      partitionId: r.partition_id,
      userId: r.user_id,
      ownerEmail: r.owner_email || "",
      panel: r.panel,
      kind: r.kind,
      dateKey: r.date_key,
      data: r.data,
      updatedAt: String(r.updated_at),
    }));

    const hasSppgBase = partitions.some((p) => p.partitionId === "panel_sppg");
    const hasSppgLogos = partitions.some((p) => p.partitionId === "panel_sppg_logos");

    if (!hasSppgBase || !hasSppgLogos) {
      try {
        const sppgRows = (await withNeonRetry(() =>
          sql.query(
            `SELECT sp.user_id, COALESCE(u.email, '') AS owner_email,
                    sp.id_sppg, sp.nama_lembaga, sp.alamat, sp.kab_kota, sp.provinsi,
                    sp.no_hp_sppi, sp.nama_kepala, sp.nama_ahli_gizi, sp.nama_yayasan,
                    sp.ketua_yayasan, sp.nama_akuntan, sp.nama_chef, sp.nama_asisten_lapangan,
                    sp.tahun_anggaran, sp.awal_periode_berikutnya, sp.periode_dates,
                    sp.kop_line1, sp.kop_line2, sp.kop_left_logo, sp.kop_right_logo,
                    sp.ttd_images, sp.paper_size, sp.onboarding_completed, sp.is_locked,
                    sp.updated_at
             FROM sppg_profiles sp
             LEFT JOIN users u ON u.id = sp.user_id
             WHERE sp.user_id = $1
             ORDER BY sp.updated_at DESC
             LIMIT 1`,
            [userId]
          )
        )) as Array<Record<string, any>>;

        const sp = sppgRows[0];
        if (sp) {
          const updatedAtStr = String(sp.updated_at || new Date().toISOString());
          if (!hasSppgBase) {
            const parsedDates = Array.isArray(sp.periode_dates)
              ? sp.periode_dates
              : typeof sp.periode_dates === "string"
                ? (() => {
                    try {
                      const p = JSON.parse(sp.periode_dates);
                      return Array.isArray(p) ? p : [];
                    } catch {
                      return [];
                    }
                  })()
                : [];
            const parsedTtd =
              sp.ttd_images && typeof sp.ttd_images === "object"
                ? sp.ttd_images
                : typeof sp.ttd_images === "string"
                  ? (() => {
                      try {
                        const p = JSON.parse(sp.ttd_images);
                        return p && typeof p === "object" ? p : {};
                      } catch {
                        return {};
                      }
                    })()
                  : {};
            const hasRealIdentity = Boolean(
              String(sp.id_sppg || "").trim() ||
                String(sp.nama_lembaga || "").trim() ||
                String(sp.alamat || "").trim() ||
                String(sp.nama_kepala || "").trim() ||
                String(sp.nama_ahli_gizi || "").trim()
            );
            if (hasRealIdentity) {
              partitions.push({
                partitionId: "panel_sppg",
                userId: sp.user_id,
                ownerEmail: sp.owner_email || "",
                panel: "sppg",
                kind: "panel_base",
                dateKey: null,
                data: JSON.stringify({
                  profile: {
                    idSPPG: String(sp.id_sppg || ""),
                    namaLembaga: String(sp.nama_lembaga || ""),
                    alamat: String(sp.alamat || ""),
                    kabKota: String(sp.kab_kota || ""),
                    provinsi: String(sp.provinsi || ""),
                    noHpSPPI: String(sp.no_hp_sppi || ""),
                    namaKepala: String(sp.nama_kepala || ""),
                    namaAhliGizi: String(sp.nama_ahli_gizi || ""),
                    namaYayasan: String(sp.nama_yayasan || ""),
                    ketuaYayasan: String(sp.ketua_yayasan || ""),
                    namaAkuntan: String(sp.nama_akuntan || ""),
                    namaChef: String(sp.nama_chef || ""),
                    namaAsistenLapangan: String(sp.nama_asisten_lapangan || ""),
                    tahunAnggaran: String(sp.tahun_anggaran || ""),
                    awalPeriodeBerikutnya: String(sp.awal_periode_berikutnya || ""),
                    periodeDates: parsedDates,
                    onboardingCompleted: Boolean(sp.onboarding_completed),
                    isLocked: Boolean(sp.is_locked),
                    ttdConfig: parsedTtd,
                  },
                  kopLine1: String(sp.kop_line1 || "BADAN GIZI NASIONAL"),
                  kopLine2: String(sp.kop_line2 || "SATUAN PELAYANAN PEMENUHAN GIZI"),
                  paperSize: sp.paper_size === "F4" ? "F4" : "A4",
                }),
                updatedAt: updatedAtStr,
              });
            }
          }
          if (!hasSppgLogos) {
            const leftLogo = String(sp.kop_left_logo || "").trim();
            const rightLogo = String(sp.kop_right_logo || "").trim();
            if (leftLogo || rightLogo) {
              partitions.push({
                partitionId: "panel_sppg_logos",
                userId: sp.user_id,
                ownerEmail: sp.owner_email || "",
                panel: "sppg",
                kind: "panel_base",
                dateKey: null,
                data: JSON.stringify({
                  kopLeftLogo: leftLogo,
                  kopRightLogo: rightLogo,
                }),
                updatedAt: updatedAtStr,
              });
            }
          }
        }
      } catch (fbErr) {
        console.warn(
          "[Neon] sppg_profiles fallback warning:",
          fbErr instanceof Error ? fbErr.message : String(fbErr)
        );
      }
    }

    return {
      ok: true,
      partitions,
    };
  } catch (err) {
    console.error("[Neon] Load workspace failed:", err instanceof Error ? err.message : String(err));
    return {
      ok: false,
      partitions: [],
      error: "Gagal memuat data dari Neon PostgreSQL.",
    };
  }
}

export async function resetNeonUserData(params: {
  userId: string;
  resetAllUsers: boolean;
}): Promise<{ ok: boolean; clearedTables: number; error?: string }> {
  if (!isNeonConfigured()) {
    return { ok: false, clearedTables: 0, error: "DATABASE_URL belum diatur di server." };
  }
  try {
    const sql = getSqlClient();
    const existingRows = (await sql.query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`
    )) as Array<{ table_name: string }>;
    const existingSet = new Set(existingRows.map((r) => String(r.table_name)));

    let clearedTables = 0;
    for (const table of USER_DATA_TABLES) {
      if (!existingSet.has(table)) continue;
      if (params.resetAllUsers) {
        await sql.query(`TRUNCATE TABLE ${table} CASCADE`);
      } else {
        await sql.query(`DELETE FROM ${table} WHERE user_id = $1`, [params.userId]);
      }
      clearedTables += 1;
    }
    if (params.resetAllUsers) {
      userSppgProfileCache.clear();
    } else {
      userSppgProfileCache.delete(params.userId);
    }
    return { ok: true, clearedTables };
  } catch (err) {
    console.error("[Neon] Reset user data failed:", err instanceof Error ? err.message : String(err));
    return {
      ok: false,
      clearedTables: 0,
      error: "Gagal mereset data pengguna di Neon PostgreSQL.",
    };
  }
}

export async function listNeonComments(userId: string): Promise<{
  ok: boolean;
  comments: Array<{
    id: string;
    userId: string;
    comment: string;
    authorName: string;
    authorEmail: string;
    createdAt: string;
    createdAtMs: number;
  }>;
  error?: string;
}> {
  if (!isNeonConfigured()) {
    const conn = inspectNeonConnection();
    return {
      ok: false,
      comments: [],
      error: conn.diagnosticMessage || "DATABASE_URL belum diatur di server.",
    };
  }
  if (!SAFE_ID_PATTERN.test(userId)) {
    return { ok: false, comments: [], error: "Identitas pengguna tidak valid." };
  }
  try {
    await withNeonRetry(() => ensureNeonSchemaReady());
    const sql = getSqlClient();
    const rows = (await withNeonRetry(() =>
      sql.query(
        `SELECT c.id, c.user_id, c.comment,
                COALESCE(NULLIF(c.author_name, ''), u.display_name, '') AS author_name,
                COALESCE(NULLIF(c.author_email, ''), u.email, '') AS author_email,
                c.created_at, c.created_at_ms
         FROM comments c
         INNER JOIN users u ON u.id = c.user_id
         WHERE c.user_id = $1
         ORDER BY c.created_at_ms DESC
         LIMIT 50`,
        [userId]
      )
    )) as Array<{
      id: string;
      user_id: string;
      comment: string;
      author_name: string;
      author_email: string;
      created_at: string;
      created_at_ms: string | number;
    }>;
    return {
      ok: true,
      comments: rows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        comment: r.comment,
        authorName: r.author_name,
        authorEmail: r.author_email,
        createdAt: String(r.created_at),
        createdAtMs: Number(r.created_at_ms || 0),
      })),
    };
  } catch (err) {
    console.error("[Neon] List comments failed:", err instanceof Error ? err.message : String(err));
    return { ok: false, comments: [], error: "Gagal memuat komentar dari Neon PostgreSQL." };
  }
}

export async function insertNeonComment(params: {
  id?: string;
  userId: string;
  comment: string;
  authorName?: string;
  authorEmail?: string;
  role?: "USER" | "ADMIN";
  createdAtMs?: number;
}): Promise<{ ok: boolean; id?: string; error?: string }> {
  if (!isNeonConfigured()) {
    const conn = inspectNeonConnection();
    return {
      ok: false,
      error: conn.diagnosticMessage || "DATABASE_URL belum diatur di server.",
    };
  }
  if (!SAFE_ID_PATTERN.test(params.userId)) {
    return { ok: false, error: "Identitas pengguna tidak valid." };
  }
  const cleanComment = String(params.comment || "").trim();
  if (!cleanComment || cleanComment.length > MAX_COMMENT_LENGTH) {
    return { ok: false, error: `Komentar harus 1–${MAX_COMMENT_LENGTH} karakter.` };
  }
  const safeId =
    params.id && SAFE_ID_PATTERN.test(params.id)
      ? params.id
      : `cmt_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const createdMs = Number.isFinite(params.createdAtMs)
    ? Math.max(0, Math.floor(Number(params.createdAtMs)))
    : Date.now();
  try {
    await withNeonRetry(() => ensureNeonSchemaReady());
    await ensureNeonUser({
      userId: params.userId,
      email: params.authorEmail,
      displayName: params.authorName,
      role: params.role,
    });
    const sql = getSqlClient();
    await withNeonRetry(() =>
      sql.query(
        `INSERT INTO comments (id, user_id, comment, author_name, author_email, created_at, created_at_ms)
         VALUES ($1, $2, $3, $4, $5, now(), $6)
         ON CONFLICT (id) DO UPDATE SET
           comment = EXCLUDED.comment,
           author_name = EXCLUDED.author_name,
           author_email = EXCLUDED.author_email`,
        [
          safeId,
          params.userId,
          cleanComment,
          String(params.authorName || "").slice(0, 160),
          String(params.authorEmail || "").slice(0, 256),
          createdMs,
        ]
      )
    );
    return { ok: true, id: safeId };
  } catch (err) {
    console.error("[Neon] Insert comment failed:", err instanceof Error ? err.message : String(err));
    return { ok: false, error: "Gagal menyimpan komentar ke Neon PostgreSQL." };
  }
}

export async function deleteNeonComment(params: {
  userId: string;
  commentId: string;
}): Promise<{ ok: boolean; error?: string }> {
  if (!isNeonConfigured()) {
    const conn = inspectNeonConnection();
    return {
      ok: false,
      error: conn.diagnosticMessage || "DATABASE_URL belum diatur di server.",
    };
  }
  if (!SAFE_ID_PATTERN.test(params.userId) || !SAFE_ID_PATTERN.test(params.commentId)) {
    return { ok: false, error: "ID komentar atau pengguna tidak valid." };
  }
  try {
    await withNeonRetry(() => ensureNeonSchemaReady());
    const sql = getSqlClient();
    await withNeonRetry(() =>
      sql.query(
        `DELETE FROM comments WHERE id = $1 AND user_id = $2`,
        [params.commentId, params.userId]
      )
    );
    return { ok: true };
  } catch (err) {
    console.error("[Neon] Delete comment failed:", err instanceof Error ? err.message : String(err));
    return { ok: false, error: "Gagal menghapus komentar dari Neon PostgreSQL." };
  }
}

export interface NeonRegisteredUser {
  id: string;
  email: string;
  displayName: string;
  namaSppg: string;
  role: "USER" | "ADMIN";
  approvalStatus: "menunggu" | "aktif" | "diblokir";
  note: string;
  partitionCount: number;
  lastLoginAt: string | null;
  lastSavedAt: string | null;
  approvedAt: string | null;
  approvedBy: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

const normalizeNeonApproval = (raw: unknown): "menunggu" | "aktif" | "diblokir" => {
  const s = String(raw || "").trim().toLowerCase();
  if (s === "aktif" || s === "approved" || s === "active") return "aktif";
  if (s === "diblokir" || s === "blocked" || s === "suspended" || s === "ditangguhkan") return "diblokir";
  return "menunggu";
};

const mapNeonUserRow = (r: Record<string, any>): NeonRegisteredUser => ({
  id: String(r.id || ""),
  email: String(r.email || ""),
  displayName: String(r.display_name || ""),
  namaSppg: String(r.nama_sppg || ""),
  role: String(r.role || "").toUpperCase() === "ADMIN" ? "ADMIN" : "USER",
  approvalStatus: normalizeNeonApproval(r.approval_status),
  note: String(r.note || ""),
  partitionCount: Number(r.partition_count || 0),
  lastLoginAt: r.last_login_at ? String(r.last_login_at) : null,
  lastSavedAt: r.last_saved_at ? String(r.last_saved_at) : null,
  approvedAt: r.approved_at ? String(r.approved_at) : null,
  approvedBy: r.approved_by ? String(r.approved_by) : null,
  createdAt: r.created_at ? String(r.created_at) : null,
  updatedAt: r.updated_at ? String(r.updated_at) : null,
});

export async function registerNeonUserLogin(params: {
  userId: string;
  email: string;
  displayName?: string;
  namaSppg?: string;
  isMainAdmin?: boolean;
}): Promise<{
  ok: boolean;
  configured: boolean;
  user?: NeonRegisteredUser;
  error?: string;
}> {
  if (!isNeonConfigured()) {
    const conn = inspectNeonConnection();
    return {
      ok: false,
      configured: false,
      error: conn.diagnosticMessage || "DATABASE_URL belum diatur di server.",
    };
  }
  const safeId = String(params.userId || "").trim();
  const safeEmail = String(params.email || "").trim().toLowerCase().slice(0, 256);
  if (!SAFE_ID_PATTERN.test(safeId) || !safeEmail) {
    return { ok: false, configured: true, error: "Identitas pengguna tidak valid." };
  }
  const safeName = String(params.displayName || "").trim().slice(0, 160);
  const safeSppg = String(params.namaSppg || "").trim().slice(0, 180);
  const isMain = Boolean(params.isMainAdmin);
  const initialRole = isMain ? "ADMIN" : "USER";
  const initialApproval = isMain ? "aktif" : "menunggu";
  const initialNote = isMain ? "Administrator Utama" : "Menunggu konfirmasi Admin";

  try {
    const ready = await ensureNeonSchemaReady();
    if (!ready) {
      return {
        ok: false,
        configured: true,
        error: "Skema tabel Neon PostgreSQL belum siap.",
      };
    }
    const sql = getSqlClient();
    const rows = (await withNeonRetry(() =>
      sql.query(
        `INSERT INTO users (id, email, display_name, nama_sppg, role, approval_status, note, last_login_at, approved_at, approved_by, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, now(), CASE WHEN $6 = 'aktif' THEN now() ELSE NULL END, CASE WHEN $6 = 'aktif' THEN 'system_main_admin' ELSE NULL END, now(), now())
         ON CONFLICT (id) DO UPDATE SET
           email = CASE WHEN EXCLUDED.email <> '' THEN EXCLUDED.email ELSE users.email END,
           display_name = CASE WHEN EXCLUDED.display_name <> '' THEN EXCLUDED.display_name ELSE users.display_name END,
           nama_sppg = CASE WHEN EXCLUDED.nama_sppg <> '' THEN EXCLUDED.nama_sppg ELSE users.nama_sppg END,
           role = CASE WHEN $8 THEN 'ADMIN' ELSE users.role END,
           approval_status = CASE WHEN $8 THEN 'aktif' ELSE users.approval_status END,
           approved_at = CASE WHEN $8 AND users.approved_at IS NULL THEN now() ELSE users.approved_at END,
           last_login_at = now(),
           updated_at = now()
         RETURNING id, email, display_name, nama_sppg, role, approval_status, note, last_login_at, approved_at, approved_by, created_at, updated_at`,
        [safeId, safeEmail, safeName, safeSppg, initialRole, initialApproval, initialNote, isMain]
      )
    )) as Array<Record<string, any>>;

    const mapped = rows[0] ? mapNeonUserRow(rows[0]) : undefined;
    if (mapped) {
      const url = getNeonDatabaseUrl() || "";
      ensuredNeonUsersCache.set(safeId, `${url}|${mapped.email}|${mapped.displayName}|${mapped.role}`);
    }
    return { ok: true, configured: true, user: mapped };
  } catch (err) {
    console.error("[Neon] Register user failed:", err instanceof Error ? err.message : String(err));
    return {
      ok: false,
      configured: true,
      error: "Gagal mendaftarkan pengguna ke database Neon Console.",
    };
  }
}

export async function listNeonUsers(): Promise<{
  ok: boolean;
  configured: boolean;
  users: NeonRegisteredUser[];
  error?: string;
}> {
  if (!isNeonConfigured()) {
    const conn = inspectNeonConnection();
    return {
      ok: false,
      configured: false,
      users: [],
      error: conn.diagnosticMessage || "DATABASE_URL belum diatur di server.",
    };
  }
  try {
    const ready = await ensureNeonSchemaReady();
    if (!ready) {
      return {
        ok: false,
        configured: true,
        users: [],
        error: "Skema tabel Neon PostgreSQL belum siap.",
      };
    }
    const sql = getSqlClient();
    const rows = (await withNeonRetry(() =>
      sql.query(
        `SELECT
           u.id,
           u.email,
           u.display_name,
           u.nama_sppg,
           u.role,
           u.approval_status,
           u.note,
           u.last_login_at,
           u.approved_at,
           u.approved_by,
           u.created_at,
           u.updated_at,
           COALESCE(p.cnt, 0) AS partition_count,
           p.last_saved_at
         FROM users u
         LEFT JOIN (
           SELECT user_id, COUNT(*)::int AS cnt, MAX(updated_at) AS last_saved_at
           FROM workspace_partitions
           GROUP BY user_id
         ) p ON p.user_id = u.id
         WHERE u.id <> 'legacy_user'
         ORDER BY
           CASE u.approval_status WHEN 'menunggu' THEN 0 WHEN 'aktif' THEN 1 ELSE 2 END ASC,
           COALESCE(u.last_login_at, u.updated_at, u.created_at) DESC
         LIMIT 500`
      )
    )) as Array<Record<string, any>>;

    return {
      ok: true,
      configured: true,
      users: rows.map(mapNeonUserRow),
    };
  } catch (err) {
    console.error("[Neon] List users failed:", err instanceof Error ? err.message : String(err));
    return {
      ok: false,
      configured: true,
      users: [],
      error: "Gagal membaca daftar pengguna dari Neon Console.",
    };
  }
}

export async function updateNeonUserAccess(params: {
  userId?: string;
  email?: string;
  approvalStatus?: "menunggu" | "aktif" | "diblokir";
  role?: "USER" | "ADMIN";
  note?: string;
  approvedBy?: string;
}): Promise<{
  ok: boolean;
  configured: boolean;
  user?: NeonRegisteredUser;
  error?: string;
}> {
  if (!isNeonConfigured()) {
    const conn = inspectNeonConnection();
    return {
      ok: false,
      configured: false,
      error: conn.diagnosticMessage || "DATABASE_URL belum diatur di server.",
    };
  }
  const safeId = params.userId ? String(params.userId).trim() : "";
  const safeEmail = params.email ? String(params.email).trim().toLowerCase().slice(0, 256) : "";
  if ((!safeId || !SAFE_ID_PATTERN.test(safeId)) && !safeEmail) {
    return { ok: false, configured: true, error: "ID atau email pengguna diperlukan." };
  }
  const nextStatus = params.approvalStatus ? normalizeNeonApproval(params.approvalStatus) : null;
  const nextRole =
    params.role === "ADMIN" ? "ADMIN" : params.role === "USER" ? "USER" : null;
  const nextNote =
    typeof params.note === "string" ? params.note.trim().slice(0, 300) : null;
  const actorEmail = String(params.approvedBy || "").trim().slice(0, 200);

  try {
    const ready = await ensureNeonSchemaReady();
    if (!ready) {
      return {
        ok: false,
        configured: true,
        error: "Skema tabel Neon PostgreSQL belum siap.",
      };
    }
    const sql = getSqlClient();
    const targetCondition = safeId && SAFE_ID_PATTERN.test(safeId) ? `id = $1` : `lower(email) = $1`;
    const targetVal = safeId && SAFE_ID_PATTERN.test(safeId) ? safeId : safeEmail;

    const existing = (await withNeonRetry(() =>
      sql.query(`SELECT id FROM users WHERE ${targetCondition} LIMIT 1`, [targetVal])
    )) as Array<{ id: string }>;

    if (existing.length === 0 && safeEmail) {
      const insertId =
        safeId && SAFE_ID_PATTERN.test(safeId)
          ? safeId
          : `email_${crypto.createHash("sha256").update(safeEmail).digest("hex").slice(0, 20)}`;
      const inserted = (await withNeonRetry(() =>
        sql.query(
          `INSERT INTO users (id, email, display_name, role, approval_status, note, approved_at, approved_by, created_at, updated_at)
           VALUES ($1, $2, '', $3, $4, $5, CASE WHEN $4 = 'aktif' THEN now() ELSE NULL END, CASE WHEN $4 = 'aktif' THEN $6 ELSE NULL END, now(), now())
           ON CONFLICT (id) DO UPDATE SET
             email = EXCLUDED.email,
             role = COALESCE($3, users.role),
             approval_status = COALESCE($4, users.approval_status),
             note = COALESCE($5, users.note),
             approved_at = CASE WHEN $4 = 'aktif' THEN now() ELSE users.approved_at END,
             approved_by = CASE WHEN $4 = 'aktif' THEN $6 ELSE users.approved_by END,
             updated_at = now()
           RETURNING id, email, display_name, nama_sppg, role, approval_status, note, last_login_at, approved_at, approved_by, created_at, updated_at`,
          [insertId, safeEmail, nextRole || "USER", nextStatus || "menunggu", nextNote || "", actorEmail]
        )
      )) as Array<Record<string, any>>;
      ensuredNeonUsersCache.delete(insertId);
      return { ok: true, configured: true, user: inserted[0] ? mapNeonUserRow(inserted[0]) : undefined };
    }

    const updated = (await withNeonRetry(() =>
      sql.query(
        `UPDATE users
         SET
           approval_status = COALESCE($2, approval_status),
           role = COALESCE($3, role),
           note = COALESCE($4, note),
           approved_at = CASE WHEN $2 = 'aktif' THEN now() WHEN $2 IN ('menunggu','diblokir') THEN NULL ELSE approved_at END,
           approved_by = CASE WHEN $2 = 'aktif' THEN $5 WHEN $2 IN ('menunggu','diblokir') THEN NULL ELSE approved_by END,
           updated_at = now()
         WHERE ${targetCondition}
         RETURNING id, email, display_name, nama_sppg, role, approval_status, note, last_login_at, approved_at, approved_by, created_at, updated_at`,
        [targetVal, nextStatus, nextRole, nextNote, actorEmail]
      )
    )) as Array<Record<string, any>>;

    if (updated[0]?.id) ensuredNeonUsersCache.delete(String(updated[0].id));
    return {
      ok: updated.length > 0,
      configured: true,
      user: updated[0] ? mapNeonUserRow(updated[0]) : undefined,
      ...(updated.length === 0 ? { error: "Pengguna tidak ditemukan di Neon Console." } : {}),
    };
  } catch (err) {
    console.error("[Neon] Update user access failed:", err instanceof Error ? err.message : String(err));
    return {
      ok: false,
      configured: true,
      error: "Gagal memperbarui status akses pengguna di Neon Console.",
    };
  }
}

export async function syncUserIkssMediaToNeon(params: {
  userId: string;
  email?: string;
  displayName?: string;
  role?: "USER" | "ADMIN";
  photos: Record<string, string>;
  tombstones?: Record<string, number>;
  photoUpdatedAt?: Record<string, number>;
  photoDates?: Record<string, string>;
  plannedDates?: string[];
}): Promise<{ ok: boolean; savedCount: number; deletedCount: number; error?: string }> {
  if (!isNeonConfigured()) {
    return {
      ok: false,
      savedCount: 0,
      deletedCount: 0,
      error: "DATABASE_URL belum diatur di server.",
    };
  }
  const userId = String(params.userId || "").trim();
  if (!SAFE_ID_PATTERN.test(userId)) {
    return { ok: false, savedCount: 0, deletedCount: 0, error: "Identitas pengguna tidak valid." };
  }

  return enqueueUserNeonTask(userId, async () => {
    try {
      const ready = await ensureNeonSchemaReady();
      if (!ready) {
        return { ok: false, savedCount: 0, deletedCount: 0, error: "Skema Neon belum siap." };
      }

      const sql = getSqlClient();
      await ensureNeonUser({
        userId,
        email: params.email,
        displayName: params.displayName,
        role: params.role,
      });

      let sppgProfileId: string | null = userSppgProfileCache.get(userId)?.id || null;
      if (!sppgProfileId) {
        try {
          const sppgRows = (await sql.query(
            `SELECT id FROM sppg_profiles WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 1`,
            [userId]
          )) as Array<{ id: string }>;
          if (sppgRows[0]?.id) {
            sppgProfileId = sppgRows[0].id;
            userSppgProfileCache.set(userId, { id: sppgProfileId, idSppg: "" });
          }
        } catch {
          // Safe fallback if no profile yet
        }
      }

      const plannedDates = Array.isArray(params.plannedDates)
        ? params.plannedDates.map((d) => toIsoDateOrNull(d) || "").filter(Boolean)
        : [];
      const tombstones = params.tombstones || {};
      const photoUpdatedAt = params.photoUpdatedAt || {};

      const mediaRows: Array<{ key: string; values: unknown[] }> = [];
      const ikssPhotoRows: Array<{ key: string; values: unknown[] }> = [];

      for (const [rawKey, rawVal] of Object.entries(params.photos || {})) {
        const assetKey = clampStr(rawKey, 160).trim();
        if (!assetKey || !/^[a-zA-Z0-9_.:-]{1,160}$/.test(assetKey)) continue;
        const cleanedImg = sanitizeImageAssetPayload(rawVal);
        if (!cleanedImg) continue;

        const delTs = Number(tombstones[assetKey]) || 0;
        const updTs = Number(photoUpdatedAt[assetKey]) || 0;
        if (delTs > updTs) continue;

        const meta = parseIkssPhotoKeyMeta(assetKey, plannedDates, params.photoDates);
        const hariKe = meta.hariKe ?? 1;

        mediaRows.push({
          key: `${userId}:ikss:${assetKey}`,
          values: [
            makeSafeId("med", [userId, "ikss", assetKey]),
            userId,
            sppgProfileId,
            "ikss",
            assetKey,
            "ikss_photo",
            meta.groupKey,
            hariKe,
            meta.tanggal,
            cleanedImg,
            detectImageMimeType(cleanedImg),
            Buffer.byteLength(cleanedImg, "utf8"),
            `Foto IKSS ${meta.tanggal || `Hari ${hariKe}`}`,
          ],
        });

        const ikssId = makeSafeId("ikss", [userId, assetKey]);
        ikssPhotoRows.push({
          key: ikssId,
          values: [
            ikssId,
            userId,
            sppgProfileId,
            meta.groupKey,
            hariKe,
            meta.tanggal,
            cleanedImg,
          ],
        });
      }

      let savedCount = 0;
      if (mediaRows.length > 0) {
        savedCount = await batchUpsertRows(sql, {
          table: "user_media_assets",
          columns: [
            "id",
            "user_id",
            "sppg_profile_id",
            "panel",
            "asset_key",
            "asset_type",
            "group_key",
            "hari_ke",
            "tanggal",
            "image_data",
            "mime_type",
            "byte_size",
            "caption",
          ],
          conflictTarget: "user_id, panel, asset_key",
          updateColumns: [
            "sppg_profile_id",
            "asset_type",
            "group_key",
            "hari_ke",
            "tanggal",
            "image_data",
            "mime_type",
            "byte_size",
            "caption",
          ],
          rows: mediaRows,
          maxRowsPerBatch: 10,
          maxBytesPerBatch: 1_500_000,
        });
      }

      if (ikssPhotoRows.length > 0) {
        await batchUpsertRows(sql, {
          table: "menu_ikss",
          columns: [
            "id",
            "user_id",
            "sppg_profile_id",
            "group_key",
            "hari_ke",
            "tanggal",
            "photo_url",
          ],
          conflictTarget: "id",
          updateColumns: [
            "sppg_profile_id",
            "group_key",
            "hari_ke",
            "tanggal",
            "photo_url",
          ],
          rows: ikssPhotoRows,
          maxRowsPerBatch: 15,
          maxBytesPerBatch: 1_500_000,
        });
      }

      let deletedCount = 0;
      for (const [rawKey, rawDelTs] of Object.entries(tombstones)) {
        const assetKey = clampStr(rawKey, 160).trim();
        const delTs = Number(rawDelTs) || 0;
        const updTs = Number(photoUpdatedAt[assetKey]) || 0;
        if (!assetKey || delTs <= updTs) continue;
        await withNeonRetry(() =>
          sql.query(
            `DELETE FROM user_media_assets WHERE user_id = $1 AND panel = 'ikss' AND asset_key = $2`,
            [userId, assetKey]
          )
        );
        const ikssId = makeSafeId("ikss", [userId, assetKey]);
        await withNeonRetry(() =>
          sql.query(
            `UPDATE menu_ikss SET photo_url = '', updated_at = now() WHERE id = $1 AND user_id = $2`,
            [ikssId, userId]
          )
        );
        deletedCount += 1;
      }

      return { ok: true, savedCount, deletedCount };
    } catch (err) {
      console.error(
        "[Neon] Sync IKSS media failed:",
        err instanceof Error ? err.message : String(err)
      );
      return {
        ok: false,
        savedCount: 0,
        deletedCount: 0,
        error: "Gagal menyimpan foto IKSS ke Neon PostgreSQL.",
      };
    }
  });
}

export async function loadUserIkssMediaFromNeon(userId: string): Promise<{
  ok: boolean;
  photos: Record<string, string>;
  photoUpdatedAt: Record<string, number>;
}> {
  if (!isNeonConfigured() || !SAFE_ID_PATTERN.test(userId)) {
    return { ok: false, photos: {}, photoUpdatedAt: {} };
  }
  try {
    const ready = await ensureNeonSchemaReady();
    if (!ready) return { ok: false, photos: {}, photoUpdatedAt: {} };
    const sql = getSqlClient();
    const rows = (await withNeonRetry(() =>
      sql.query(
        `SELECT asset_key, image_data, updated_at
         FROM user_media_assets
         WHERE user_id = $1 AND panel = 'ikss'
         ORDER BY updated_at ASC`,
        [userId]
      )
    )) as Array<{ asset_key: string; image_data: string; updated_at: string }>;

    const photos: Record<string, string> = {};
    const photoUpdatedAt: Record<string, number> = {};
    for (const r of rows) {
      const cleaned = sanitizeImageAssetPayload(r.image_data);
      if (!r.asset_key || !cleaned) continue;
      photos[r.asset_key] = cleaned;
      const ms = Date.parse(String(r.updated_at || ""));
      photoUpdatedAt[r.asset_key] = Number.isFinite(ms) ? ms : Date.now();
    }
    return { ok: true, photos, photoUpdatedAt };
  } catch (err) {
    console.warn(
      "[Neon] Load IKSS media warning:",
      err instanceof Error ? err.message : String(err)
    );
    return { ok: false, photos: {}, photoUpdatedAt: {} };
  }
}


