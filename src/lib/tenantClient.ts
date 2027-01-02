/**
 * Client-side multi-tenant helper + offline idempotent retry queue.
 *
 * Security & cross-device principles:
 * - NEVER reads VITE_TENANT_ID / NEXT_PUBLIC_TENANT_ID.
 * - NEVER treats localStorage as the authoritative tenant source; the active
 *   tenant is always resolved from GET /api/tenant/context using the verified
 *   Firebase Bearer ID token.
 * - Only unsent offline operational log mutations are queued locally with a
 *   unique idempotency_key so retries on weak mobile signal never duplicate rows.
 */

export type TenantRole = "owner" | "admin" | "supervisor" | "member" | "viewer";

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

export interface TenantInfo {
  id: string;
  slug: string;
  name: string;
  idSppg: string;
  role: TenantRole;
  createdAt: string;
}

export interface TenantContextResponse {
  ok: boolean;
  neonConfigured: boolean;
  userId?: string;
  email?: string;
  activeTenant: TenantInfo | null;
  tenants: TenantInfo[];
  autoCreated?: boolean;
  error?: string;
}

export interface QueuedOperationalMutation {
  idempotencyKey: string;
  tenantId: string;
  module: string;
  logDate?: string | null;
  payload: Record<string, any>;
  queuedAtMs: number;
}

const OFFLINE_QUEUE_KEY = "sisper_offline_ops_queue_v1";
const MAX_OFFLINE_QUEUE_ITEMS = 80;

const readQueue = (): QueuedOperationalMutation[] => {
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const writeQueue = (items: QueuedOperationalMutation[]): void => {
  try {
    localStorage.setItem(
      OFFLINE_QUEUE_KEY,
      JSON.stringify(items.slice(-MAX_OFFLINE_QUEUE_ITEMS))
    );
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("sisper:ops-queue-changed", { detail: { count: items.length } }));
    }
  } catch {}
};

const generateIdempotencyKey = (): string => {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return `op_${crypto.randomUUID()}`;
    }
  } catch {}
  return `op_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
};

export async function fetchTenantContext(
  idToken: string,
  hints?: { namaSPPG?: string; idSPPG?: string; displayName?: string }
): Promise<TenantContextResponse> {
  const qs = new URLSearchParams();
  if (hints?.namaSPPG) qs.set("namaSPPG", hints.namaSPPG);
  if (hints?.idSPPG) qs.set("idSPPG", hints.idSPPG);
  if (hints?.displayName) qs.set("displayName", hints.displayName);
  const query = qs.toString();

  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 12000);
  try {
    const res = await fetch(`/api/tenant/context${query ? `?${query}` : ""}`, {
      method: "GET",
      headers: { Authorization: `Bearer ${idToken}` },
      cache: "no-store",
      signal: ac.signal,
    });
    const ct = res.headers.get("content-type") || "";
    if (!ct.includes("application/json")) {
      return { ok: false, neonConfigured: false, activeTenant: null, tenants: [] };
    }
    const json = (await res.json().catch(() => null)) as TenantContextResponse | null;
    if (!res.ok || !json) {
      return {
        ok: false,
        neonConfigured: Boolean(json?.neonConfigured),
        activeTenant: null,
        tenants: [],
        error: json?.error || "Gagal memuat konteks tenant.",
      };
    }
    return json;
  } catch {
    return {
      ok: false,
      neonConfigured: false,
      activeTenant: null,
      tenants: [],
      error: "Koneksi ke server tenant tertunda.",
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function selectTenantOnServer(
  idToken: string,
  tenantId: string
): Promise<{ ok: boolean; activeTenant?: TenantInfo; error?: string }> {
  try {
    const res = await fetch("/api/tenant/select", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${idToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ tenantId }),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.ok) {
      return { ok: false, error: json?.error || "Gagal berpindah tenant." };
    }
    return { ok: true, activeTenant: json.activeTenant };
  } catch {
    return { ok: false, error: "Gagal terhubung ke server." };
  }
}

export async function createTenantOnServer(
  idToken: string,
  payload: { name: string; idSppg?: string }
): Promise<{ ok: boolean; tenant?: TenantInfo; error?: string }> {
  try {
    const res = await fetch("/api/tenant/create", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${idToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.ok) {
      return { ok: false, error: json?.error || "Gagal menambahkan unit SPPG baru." };
    }
    return { ok: true, tenant: json.tenant };
  } catch {
    return { ok: false, error: "Gagal terhubung ke server." };
  }
}

export async function saveOperationalRecordIdempotent(
  idToken: string,
  input: {
    tenantId: string;
    module: string;
    logDate?: string | null;
    payload: Record<string, any>;
    idempotencyKey?: string;
  }
): Promise<{ ok: boolean; queued?: boolean; error?: string }> {
  const idempotencyKey = input.idempotencyKey || generateIdempotencyKey();
  const isOffline = typeof navigator !== "undefined" && navigator.onLine === false;

  if (isOffline) {
    const q = readQueue().filter((item) => item.idempotencyKey !== idempotencyKey);
    q.push({
      idempotencyKey,
      tenantId: input.tenantId,
      module: input.module,
      logDate: input.logDate || null,
      payload: input.payload,
      queuedAtMs: Date.now(),
    });
    writeQueue(q);
    return { ok: true, queued: true };
  }

  try {
    const res = await fetch("/api/v1/records", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${idToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        tenantId: input.tenantId,
        module: input.module,
        logDate: input.logDate || null,
        idempotencyKey,
        payload: input.payload,
      }),
    });
    if (res.ok) return { ok: true };
    if (res.status >= 500) {
      const q = readQueue().filter((item) => item.idempotencyKey !== idempotencyKey);
      q.push({
        idempotencyKey,
        tenantId: input.tenantId,
        module: input.module,
        logDate: input.logDate || null,
        payload: input.payload,
        queuedAtMs: Date.now(),
      });
      writeQueue(q);
      return { ok: true, queued: true };
    }
    const json = await res.json().catch(() => null);
    return { ok: false, error: json?.error || "Gagal menyimpan log operasional." };
  } catch {
    const q = readQueue().filter((item) => item.idempotencyKey !== idempotencyKey);
    q.push({
      idempotencyKey,
      tenantId: input.tenantId,
      module: input.module,
      logDate: input.logDate || null,
      payload: input.payload,
      queuedAtMs: Date.now(),
    });
    writeQueue(q);
    return { ok: true, queued: true };
  }
}

export async function flushOfflineOperationalQueue(
  idToken: string
): Promise<{ flushed: number; remaining: number }> {
  const queue = readQueue();
  if (queue.length === 0) return { flushed: 0, remaining: 0 };
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return { flushed: 0, remaining: queue.length };
  }

  const remaining: QueuedOperationalMutation[] = [];
  let flushed = 0;

  for (const item of queue) {
    try {
      const res = await fetch("/api/v1/records", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${idToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          tenantId: item.tenantId,
          module: item.module,
          logDate: item.logDate || null,
          idempotencyKey: item.idempotencyKey,
          payload: item.payload,
        }),
      });
      if (res.ok || res.status === 400 || res.status === 403) {
        if (res.ok) flushed += 1;
      } else {
        remaining.push(item);
      }
    } catch {
      remaining.push(item);
    }
  }

  writeQueue(remaining);
  return { flushed, remaining: remaining.length };
}

export async function fetchTenantRecordsRls(
  idToken: string,
  params: { tenantId?: string; module?: string; logDate?: string; limit?: number } = {}
): Promise<{ ok: boolean; records: OperationalLogRecord[]; error?: string }> {
  const qs = new URLSearchParams();
  if (params.tenantId) qs.set("tenantId", params.tenantId);
  if (params.module) qs.set("module", params.module);
  if (params.logDate) qs.set("logDate", params.logDate);
  if (params.limit) qs.set("limit", String(params.limit));
  const query = qs.toString();

  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 12000);
  try {
    const res = await fetch(`/api/v1/records${query ? `?${query}` : ""}`, {
      method: "GET",
      headers: { Authorization: `Bearer ${idToken}` },
      cache: "no-store",
      signal: ac.signal,
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.ok) {
      return {
        ok: false,
        records: [],
        error: json?.error || "Gagal membaca log operasional dari Neon PostgreSQL.",
      };
    }
    return {
      ok: true,
      records: Array.isArray(json.records) ? (json.records as OperationalLogRecord[]) : [],
    };
  } catch {
    return {
      ok: false,
      records: [],
      error: "Koneksi ke server log operasional tertunda.",
    };
  } finally {
    clearTimeout(timer);
  }
}

export const getPendingOfflineQueueCount = (): number => readQueue().length;
export const getPendingOfflineQueueItems = (): QueuedOperationalMutation[] => readQueue();
