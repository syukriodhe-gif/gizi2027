import { createClient, SupabaseClient, Session, User as SupabaseAuthUser } from "@supabase/supabase-js";

const getClientEnv = (): Record<string, string | undefined> =>
  (import.meta as unknown as { env?: Record<string, string | undefined> }).env || {};

const DEFAULT_SUPABASE_URL = "https://zxrstgpiwkqsajkxdgun.supabase.co";
const DEFAULT_SUPABASE_PROJECT_REF = "zxrstgpiwkqsajkxdgun";

export const normalizeSupabaseUrl = (rawUrl?: string): string => {
  const cleaned = String(rawUrl || "").trim();
  if (!cleaned) return DEFAULT_SUPABASE_URL;
  // Normalize common domain typos (e.g. .supabes.co -> .supabase.co) and strip trailing REST/Auth paths
  const candidate = cleaned
    .replace(/\.supabes\.co(\/|$)/i, ".supabase.co$1")
    .replace(/\.supabse\.co(\/|$)/i, ".supabase.co$1")
    .replace(/\/rest\/v1\/?$/i, "")
    .replace(/\/auth\/v1\/?$/i, "")
    .replace(/\/+$/, "");
  try {
    const parsed = new URL(candidate);
    if (
      parsed.protocol === "https:" &&
      (parsed.hostname.endsWith(".supabase.co") ||
        parsed.hostname.endsWith(".supabase.in"))
    ) {
      return parsed.origin;
    }
  } catch {
    // Fall back to default URL when env value is malformed (e.g. accidentally pasted API key)
  }
  console.warn(
    "[Supabase] VITE_SUPABASE_URL tidak valid (bukan URL https://*.supabase.co). Menggunakan URL proyek default."
  );
  return DEFAULT_SUPABASE_URL;
};

const env = getClientEnv();

export const SUPABASE_URL = normalizeSupabaseUrl(
  env.VITE_SUPABASE_URL || env.SUPABASE_URL || DEFAULT_SUPABASE_URL
);

const rawClientKey = String(
  env.VITE_SUPABASE_ANON_KEY ||
    env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    env.SUPABASE_ANON_KEY ||
    ""
).trim();

const isUnsafeSecretKey = /^sb_secret_/i.test(rawClientKey);
if (isUnsafeSecretKey) {
  console.warn(
    "[Supabase] Kunci rahasia (sb_secret_*) terdeteksi di variabel client VITE_. Gunakan hanya di server (SUPABASE_SERVICE_ROLE_KEY)."
  );
}

export const SUPABASE_ANON_KEY =
  rawClientKey && !isUnsafeSecretKey ? rawClientKey : "";

export const IS_SUPABASE_CLIENT_KEY_CONFIGURED = Boolean(SUPABASE_ANON_KEY);

export const SUPABASE_PROJECT_REF = (() => {
  try {
    const host = new URL(SUPABASE_URL).hostname;
    return host.split(".")[0] || DEFAULT_SUPABASE_PROJECT_REF;
  } catch {
    return DEFAULT_SUPABASE_PROJECT_REF;
  }
})();

export const SUPABASE_DASHBOARD_AUTH_URL = `https://supabase.com/dashboard/project/${encodeURIComponent(
  SUPABASE_PROJECT_REF
)}/auth/url-configuration`;

export const SUPABASE_DASHBOARD_PROVIDERS_URL = `https://supabase.com/dashboard/project/${encodeURIComponent(
  SUPABASE_PROJECT_REF
)}/auth/providers`;

export const SUPABASE_CALLBACK_URL = `${SUPABASE_URL}/auth/v1/callback`;

export const supabase: SupabaseClient = createClient(
  SUPABASE_URL,
  SUPABASE_ANON_KEY || "missing-publishable-key",
  {
  auth: {
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: true,
    flowType: "pkce",
  },
  realtime: {
    params: {
      eventsPerSecond: 10,
    },
  },
});

// Normalized auth user interface compatible across App.tsx, AdminPanel.tsx, ArsipTab.tsx, AuthContext.tsx
export interface AppAuthUser {
  uid: string;
  id: string;
  email: string | null;
  displayName: string | null;
  emailVerified: boolean;
  photoURL?: string | null;
  getIdToken?: (forceRefresh?: boolean) => Promise<string | null>;
}

export function normalizeSupabaseUser(raw: SupabaseAuthUser | null | undefined): AppAuthUser | null {
  if (!raw || !raw.id) return null;
  const meta = (raw.user_metadata || {}) as Record<string, any>;
  const fullName =
    meta.full_name ||
    meta.name ||
    meta.display_name ||
    (raw.email ? raw.email.split("@")[0] : null);
  const avatar = meta.avatar_url || meta.picture || null;
  const emailVerified = Boolean(
    raw.email_confirmed_at || raw.confirmed_at || meta.email_verified
  );

  return {
    uid: raw.id,
    id: raw.id,
    email: raw.email || null,
    displayName: typeof fullName === "string" ? fullName : null,
    emailVerified,
    photoURL: typeof avatar === "string" ? avatar : null,
    getIdToken: async (forceRefresh = false) => getActiveAccessToken(forceRefresh),
  };
}

// Strict in-memory token cache for synchronous unload / beacon usage (never persisted separately)
let cachedSession: Session | null = null;
let cachedAccessToken: string | null = null;
let cachedAccessTokenUid: string | null = null;
let cachedAccessTokenAtMs = 0;

// In-memory Google OAuth provider token when granted by Supabase Auth
let inMemoryProviderToken: string | null = null;

export function setInMemoryProviderToken(token: string | null): void {
  inMemoryProviderToken = token || null;
}

export function getInMemoryProviderToken(): string | null {
  return inMemoryProviderToken;
}

export function syncCachedSession(session: Session | null): void {
  cachedSession = session;
  if (session?.access_token && session.user?.id) {
    cachedAccessToken = session.access_token;
    cachedAccessTokenUid = session.user.id;
    cachedAccessTokenAtMs = Date.now();
    if (session.provider_token) {
      inMemoryProviderToken = session.provider_token;
    }
  } else {
    cachedAccessToken = null;
    cachedAccessTokenUid = null;
    cachedAccessTokenAtMs = 0;
  }
}

export function getCachedActiveAccessTokenSync(): string | null {
  try {
    if (!cachedAccessToken) return null;
    if (Date.now() - cachedAccessTokenAtMs > 55 * 60 * 1000) return null;
    return cachedAccessToken;
  } catch {
    return null;
  }
}

export async function getActiveAccessToken(forceRefresh = false): Promise<string | null> {
  try {
    if (forceRefresh) {
      const { data, error } = await supabase.auth.refreshSession();
      if (!error && data?.session?.access_token) {
        syncCachedSession(data.session);
        return data.session.access_token;
      }
    }

    const { data, error } = await supabase.auth.getSession();
    if (!error && data?.session) {
      syncCachedSession(data.session);
      const expiresAtMs = (data.session.expires_at || 0) * 1000;
      if (expiresAtMs > 0 && expiresAtMs - Date.now() < 60_000) {
        const refreshed = await supabase.auth.refreshSession().catch(() => null);
        if (refreshed?.data?.session?.access_token) {
          syncCachedSession(refreshed.data.session);
          return refreshed.data.session.access_token;
        }
      }
      return data.session.access_token;
    }
  } catch {}
  return getCachedActiveAccessTokenSync();
}

export function getCachedAuthUserSync(): AppAuthUser | null {
  return normalizeSupabaseUser(cachedSession?.user || null);
}

// ============================================================================
// Cloud Health Monitoring
// ============================================================================
export interface CloudHealthState {
  status: "checking" | "connected" | "quota_exceeded" | "offline" | "error";
  readOk: boolean;
  writeQuotaExceeded: boolean;
  lastCheckedAt: string | null;
  lastError: string | null;
  projectId: string;
  databaseId: string;
}

const cloudHealth: CloudHealthState = {
  status: "checking",
  readOk: false,
  writeQuotaExceeded: false,
  lastCheckedAt: null,
  lastError: null,
  projectId: SUPABASE_PROJECT_REF,
  databaseId: "postgresql",
};

const healthListeners = new Set<(state: CloudHealthState) => void>();

const emitHealthUpdate = () => {
  const snapshot = { ...cloudHealth };
  healthListeners.forEach((cb) => {
    try {
      cb(snapshot);
    } catch {}
  });
};

export const getCloudHealth = (): CloudHealthState => ({ ...cloudHealth });

export const subscribeCloudHealth = (
  listener: (state: CloudHealthState) => void
): (() => void) => {
  healthListeners.add(listener);
  listener({ ...cloudHealth });
  return () => {
    healthListeners.delete(listener);
  };
};

export const reportCloudWriteResult = (ok: boolean, error?: unknown) => {
  cloudHealth.lastCheckedAt = new Date().toISOString();
  if (ok) {
    cloudHealth.readOk = true;
    cloudHealth.writeQuotaExceeded = false;
    cloudHealth.status = "connected";
    cloudHealth.lastError = null;
  } else if (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    const lower = errMsg.toLowerCase();
    if (lower.includes("quota") || lower.includes("rate limit") || lower.includes("429")) {
      cloudHealth.writeQuotaExceeded = true;
      cloudHealth.status = "quota_exceeded";
      cloudHealth.lastError = errMsg;
    } else if (lower.includes("failed to fetch") || lower.includes("network") || lower.includes("offline")) {
      cloudHealth.status = "offline";
      cloudHealth.lastError = errMsg;
    } else {
      cloudHealth.status = "error";
      cloudHealth.lastError = errMsg;
    }
  }
  emitHealthUpdate();
};

export async function testSupabaseConnection(): Promise<CloudHealthState> {
  try {
    const { error } = await supabase.from("global_settings").select("id").limit(1);
    if (error) {
      reportCloudWriteResult(false, error.message);
    } else {
      reportCloudWriteResult(true);
    }
  } catch (err) {
    reportCloudWriteResult(false, err);
  }
  return getCloudHealth();
}

// Recursively strip undefined properties so payloads remain clean
export function stripUndefinedDeep<T>(value: T): T {
  if (value === null || value === undefined || typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) {
    return value;
  }
  const cleaned: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (v !== undefined) {
      cleaned[k] = stripUndefinedDeep(v);
    }
  }
  return cleaned as T;
}

// ============================================================================
// Snake_case <-> CamelCase Row Mappers for `users` & `devices`
// ============================================================================

const toIsoOrNull = (val: unknown): string | null => {
  if (!val) return null;
  if (typeof val === "string") return val.trim() || null;
  if (val instanceof Date) return Number.isNaN(val.getTime()) ? null : val.toISOString();
  if (typeof (val as any)?.seconds === "number") {
    return new Date((val as any).seconds * 1000).toISOString();
  }
  if (typeof (val as any)?.toDate === "function") {
    try {
      return (val as any).toDate().toISOString();
    } catch {
      return null;
    }
  }
  return null;
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function mapUserRowToApp(row: Record<string, any> | null | undefined): Record<string, any> | null {
  if (!row || typeof row !== "object") return null;
  const extra = row.extra && typeof row.extra === "object" ? { ...row.extra } : {};
  delete extra.sandi;
  const id = String(row.id || row.uid || "").trim();
  const uid = String(row.uid || row.id || "").trim();
  return {
    ...extra,
    id,
    uid,
    authUid: row.auth_uid || undefined,
    email: String(row.email || "").toLowerCase().trim(),
    namaLengkap: row.nama_lengkap ?? "",
    profesi: row.profesi ?? "",
    namaSPPG: row.nama_sppg ?? "",
    noHp: row.no_hp ?? "",
    peran: row.peran === "ADMIN" ? "ADMIN" : "USER",
    statusPersetujuan:
      row.status_persetujuan === "diblokir" || row.status_persetujuan === "menunggu"
        ? row.status_persetujuan
        : "aktif",
    mulaiPada: row.mulai_pada ?? "",
    berakhirPada: row.berakhir_pada ?? "",
    approvedAt: row.approved_at ?? "",
    revokedAllAt: row.revoked_all_at ?? "",
    keterangan: row.keterangan ?? "",
    suspensionMode: row.suspension_mode ?? "",
    kuotaPerangkat: Number(row.kuota_perangkat ?? 0) || 0,
    kontrolAkses: row.kontrol_akses || "standar",
    authProvider: row.auth_provider || "google",
    emailVerified: row.email_verified !== false,
    verificationStatus: row.verification_status ?? "",
    registeredViaSpreadsheet: Boolean(row.registered_via_spreadsheet),
    sumber: row.sumber || "Login Google",
    migratedFromDocId: row.migrated_from_doc_id || "",
    lastDevice: row.last_device ?? undefined,
    lastDeviceLabel: row.last_device_label ?? undefined,
    lastDeviceId: row.last_device_id ?? undefined,
    lastDeviceSeenAt: row.last_device_seen_at ?? undefined,
    loginPertama: row.login_pertama ?? null,
    loginTerakhir: row.login_terakhir ?? null,
    loginCount: Number(row.login_count ?? 1) || 1,
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  };
}

export function mapUserAppToRow(
  userId: string,
  profile: Record<string, any>,
  options?: { authUid?: string | null }
): Record<string, any> {
  const cleanId = String(userId || profile.id || profile.uid || "").trim();
  const explicitAuthUid = options?.authUid || profile.authUid || (UUID_REGEX.test(cleanId) ? cleanId : null);

  const knownExtra: Record<string, any> = {};
  const knownKeys = new Set([
    "id",
    "uid",
    "authUid",
    "auth_uid",
    "email",
    "namaLengkap",
    "profesi",
    "namaSPPG",
    "noHp",
    "peran",
    "statusPersetujuan",
    "mulaiPada",
    "berakhirPada",
    "approvedAt",
    "revokedAllAt",
    "keterangan",
    "suspensionMode",
    "kuotaPerangkat",
    "kontrolAkses",
    "authProvider",
    "emailVerified",
    "verificationStatus",
    "registeredViaSpreadsheet",
    "sumber",
    "migratedFromDocId",
    "lastDevice",
    "lastDeviceLabel",
    "lastDeviceId",
    "lastDeviceSeenAt",
    "loginPertama",
    "loginTerakhir",
    "loginCount",
    "createdAt",
    "updatedAt",
    "sandi",
    "isNotRegistered",
    "_allIds",
    "notifyAdmin",
    "isDemo",
  ]);
  for (const [k, v] of Object.entries(profile)) {
    if (!knownKeys.has(k) && v !== undefined) {
      knownExtra[k] = v;
    }
  }

  return stripUndefinedDeep({
    id: cleanId,
    uid: cleanId,
    auth_uid: explicitAuthUid && UUID_REGEX.test(explicitAuthUid) ? explicitAuthUid : null,
    email: String(profile.email || "").toLowerCase().trim(),
    nama_lengkap: String(profile.namaLengkap || "").slice(0, 160),
    profesi: String(profile.profesi || "").slice(0, 120),
    nama_sppg: String(profile.namaSPPG || "").slice(0, 160),
    no_hp: String(profile.noHp || "").slice(0, 40),
    peran: profile.peran === "ADMIN" ? "ADMIN" : "USER",
    status_persetujuan:
      profile.statusPersetujuan === "diblokir"
        ? "diblokir"
        : profile.statusPersetujuan === "menunggu" || profile.statusPersetujuan === "pending"
        ? "menunggu"
        : "aktif",
    mulai_pada: typeof profile.mulaiPada === "string" ? profile.mulaiPada.slice(0, 32) : "",
    berakhir_pada: typeof profile.berakhirPada === "string" ? profile.berakhirPada.slice(0, 32) : "",
    approved_at: typeof profile.approvedAt === "string" ? profile.approvedAt.slice(0, 64) : "",
    revoked_all_at: typeof profile.revokedAllAt === "string" ? profile.revokedAllAt.slice(0, 64) : "",
    keterangan: typeof profile.keterangan === "string" ? profile.keterangan.slice(0, 300) : "",
    suspension_mode:
      profile.suspensionMode === "penangguhan" || profile.suspensionMode === "pemblokiran"
        ? profile.suspensionMode
        : "",
    kuota_perangkat: Number.isFinite(Number(profile.kuotaPerangkat))
      ? Math.max(0, Math.min(100, Math.floor(Number(profile.kuotaPerangkat))))
      : 0,
    kontrol_akses:
      profile.kontrolAkses === "terbatas" ||
      profile.kontrolAkses === "baca_saja" ||
      profile.kontrolAkses === "penuh"
        ? profile.kontrolAkses
        : "standar",
    auth_provider: String(profile.authProvider || "google").slice(0, 32),
    email_verified: profile.emailVerified !== false,
    verification_status: String(profile.verificationStatus || "").slice(0, 32),
    registered_via_spreadsheet: Boolean(profile.registeredViaSpreadsheet),
    sumber: String(profile.sumber || "Login Google").slice(0, 64),
    migrated_from_doc_id: String(profile.migratedFromDocId || "").slice(0, 128),
    last_device: profile.lastDevice ?? null,
    last_device_label: profile.lastDeviceLabel ? String(profile.lastDeviceLabel).slice(0, 160) : null,
    last_device_id: profile.lastDeviceId ? String(profile.lastDeviceId).slice(0, 64) : null,
    last_device_seen_at: profile.lastDeviceSeenAt ? String(profile.lastDeviceSeenAt).slice(0, 64) : null,
    login_pertama: toIsoOrNull(profile.loginPertama),
    login_terakhir: toIsoOrNull(profile.loginTerakhir),
    login_count: Number.isFinite(Number(profile.loginCount))
      ? Math.max(0, Math.min(1_000_000, Math.floor(Number(profile.loginCount))))
      : 1,
    updated_at: new Date().toISOString(),
    extra: knownExtra,
  });
}

export function mapDeviceRowToApp(row: Record<string, any> | null | undefined): Record<string, any> | null {
  if (!row || typeof row !== "object") return null;
  return {
    id: row.device_id,
    deviceId: row.device_id,
    deviceType: row.device_type || "Desktop / Laptop",
    deviceModel: row.device_model || "",
    osName: row.os_name || "",
    browserName: row.browser_name || "",
    screenResolution: row.screen_resolution || "",
    viewportSize: row.viewport_size || "",
    language: row.language || "",
    timezone: row.timezone || "",
    ipAddress: row.ip_address || "",
    userAgent: row.user_agent || "",
    sessionState: row.session_state || "guest",
    userUid: row.user_uid || null,
    userEmail: row.user_email || null,
    userName: row.user_name || null,
    namaSPPG: row.nama_sppg || null,
    peran: row.peran || null,
    statusPersetujuan: row.status_persetujuan || null,
    isOnline: Boolean(row.is_online),
    firstSeenAt: row.first_seen_at || "",
    lastSeenAt: row.last_seen_at || "",
    updatedAt: row.updated_at || null,
  };
}

export function mapDeviceAppToRow(record: Record<string, any>): Record<string, any> {
  return stripUndefinedDeep({
    device_id: String(record.deviceId || "").slice(0, 64),
    device_type: record.deviceType || "Desktop / Laptop",
    device_model: record.deviceModel ? String(record.deviceModel).slice(0, 100) : null,
    os_name: String(record.osName || "Tidak Diketahui").slice(0, 80),
    browser_name: String(record.browserName || "Browser Web").slice(0, 80),
    screen_resolution: record.screenResolution ? String(record.screenResolution).slice(0, 40) : null,
    viewport_size: record.viewportSize ? String(record.viewportSize).slice(0, 40) : null,
    language: record.language ? String(record.language).slice(0, 32) : null,
    timezone: record.timezone ? String(record.timezone).slice(0, 80) : null,
    ip_address: record.ipAddress ? String(record.ipAddress).slice(0, 64) : null,
    user_agent: record.userAgent ? String(record.userAgent).slice(0, 320) : null,
    session_state: record.sessionState || "guest",
    user_uid: record.userUid ? String(record.userUid).slice(0, 128) : null,
    user_email: record.userEmail ? String(record.userEmail).toLowerCase().slice(0, 256) : null,
    user_name: record.userName ? String(record.userName).slice(0, 160) : null,
    nama_sppg: record.namaSPPG ? String(record.namaSPPG).slice(0, 160) : null,
    peran: record.peran ? String(record.peran).slice(0, 32) : null,
    status_persetujuan: record.statusPersetujuan ? String(record.statusPersetujuan).slice(0, 32) : null,
    is_online: Boolean(record.isOnline),
    first_seen_at: record.firstSeenAt ? String(record.firstSeenAt).slice(0, 64) : null,
    last_seen_at: String(record.lastSeenAt || new Date().toISOString()).slice(0, 64),
    updated_at: new Date().toISOString(),
  });
}

// ============================================================================
// Direct Keepalive REST Upsert for Unload / Pagehide (Mobile Tab-Switch Safe)
// ============================================================================

export async function sendKeepaliveStateUpserts(
  rows: Array<{
    user_id: string;
    state_key: string;
    data: string;
    tx_id?: string | null;
    tx_revision?: number;
    writer_id?: string | null;
  }>,
  options?: { accessToken?: string | null; timeoutMs?: number }
): Promise<{ ok: boolean; status: number; authExpired?: boolean; error?: string }> {
  if (!Array.isArray(rows) || rows.length === 0) {
    return { ok: true, status: 200 };
  }
  if (typeof fetch === "undefined") {
    return { ok: false, status: 0, error: "Fetch unavailable" };
  }

  const token =
    options?.accessToken !== undefined ? options.accessToken : getCachedActiveAccessTokenSync();
  if (!token) {
    return { ok: false, status: 401, authExpired: true, error: "Token sesi tidak tersedia" };
  }

  const nowIso = new Date().toISOString();
  const bodyRows = rows.map((r) => ({
    user_id: r.user_id,
    state_key: r.state_key,
    data: r.data,
    tx_id: r.tx_id || null,
    tx_revision: Number(r.tx_revision) || 0,
    writer_id: r.writer_id || null,
    updated_at: nowIso,
  }));

  const postBatch = async (batch: typeof bodyRows, useKeepalive: boolean) => {
    const bodyStr = JSON.stringify(batch);
    const allowKeepalive = Boolean(useKeepalive && bodyStr.length < 58_000);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options?.timeoutMs ?? 4500);
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/user_states?on_conflict=user_id,state_key`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${token}`,
          Prefer: "resolution=merge-duplicates,return=minimal",
        },
        body: bodyStr,
        keepalive: allowKeepalive,
        cache: "no-store",
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        reportCloudWriteResult(true);
        return { ok: true, status: res.status };
      }
      const errJson = await res.json().catch(() => null);
      const errMsg = errJson?.message || `HTTP ${res.status}`;
      reportCloudWriteResult(false, errMsg);
      return {
        ok: false,
        status: res.status,
        authExpired: res.status === 401,
        error: errMsg,
      };
    } catch (err: any) {
      clearTimeout(timer);
      const msg = err?.message || String(err);
      reportCloudWriteResult(false, msg);
      return { ok: false, status: 0, error: msg };
    }
  };

  // Split into <48KB keepalive batches so browsers never drop unload requests
  const batches: Array<typeof bodyRows> = [];
  let cur: typeof bodyRows = [];
  let curSize = 4;
  for (const r of bodyRows) {
    const itemSize = JSON.stringify(r).length + 2;
    if (cur.length > 0 && curSize + itemSize > 48_000) {
      batches.push(cur);
      cur = [r];
      curSize = 4 + itemSize;
    } else {
      cur.push(r);
      curSize += itemSize;
    }
  }
  if (cur.length > 0) batches.push(cur);

  const results = await Promise.all(batches.map((b) => postBatch(b, true)));
  const firstFail = results.find((r) => !r.ok);
  return firstFail || { ok: true, status: 200 };
}

let serverBackupEndpointUnavailable = false;

export const isServerBackupEndpointUnavailable = (): boolean => serverBackupEndpointUnavailable;

export function sendServerBackupBeaconOrKeepalive(
  url: string,
  payloadObj: Record<string, any>,
  accessToken?: string | null,
  options?: { keepalive?: boolean }
): Promise<boolean> {
  if (typeof window === "undefined" || serverBackupEndpointUnavailable) {
    return Promise.resolve(false);
  }
  try {
    const keepalive = Boolean(options?.keepalive);
    const fullBody = JSON.stringify({
      ...payloadObj,
      ...(keepalive && accessToken ? { idToken: accessToken } : {}),
    });

    if (
      keepalive &&
      fullBody.length < 60_000 &&
      typeof navigator !== "undefined" &&
      typeof navigator.sendBeacon === "function"
    ) {
      try {
        const queued = navigator.sendBeacon(url, new Blob([fullBody], { type: "text/plain" }));
        if (queued) return Promise.resolve(true);
      } catch {}
    }

    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    return fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(payloadObj),
      keepalive: Boolean(keepalive && fullBody.length < 60_000),
      signal: controller.signal,
    })
      .then((r) => {
        clearTimeout(timer);
        const ct = (r.headers.get("content-type") || "").toLowerCase();
        if (r.status === 404 || r.status === 405 || !ct.includes("application/json")) {
          serverBackupEndpointUnavailable = true;
          return false;
        }
        return r.ok;
      })
      .catch(() => {
        clearTimeout(timer);
        return false;
      });
  } catch {
    return Promise.resolve(false);
  }
}
