/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { RealtimeChannel, Session } from "@supabase/supabase-js";
import type { StoragePartitionRecord } from "./storagePartitions";
import {
  getActiveAccessToken,
  reportCloudWriteResult,
  supabase,
  SUPABASE_ANON_KEY,
  SUPABASE_PROJECT_REF,
  SUPABASE_URL,
  syncCachedSession,
} from "./supabase";

export type SupabaseSyncPhase =
  | "idle"
  | "needs_auth"
  | "syncing"
  | "synced"
  | "offline"
  | "error";

export interface SupabaseSyncState {
  phase: SupabaseSyncPhase;
  projectRef: string;
  userId: string | null;
  email: string | null;
  lastSyncedAtIso: string | null;
  syncedPartitionCount: number;
  pendingPartitionCount: number;
  lastError: string | null;
  realtimeConnected: boolean;
  serverFailoverConfigured?: boolean;
  serverFailoverLastOk?: boolean | null;
  serverFailoverLastAtIso?: string | null;
  serverFailoverLastError?: string | null;
  lastOAuthCallbackError?: boolean;
  lastOAuthErrorCode?: string | null;
}

export interface SupabaseSyncResult {
  ok: boolean;
  needsAuth?: boolean;
  offline?: boolean;
  syncedCount: number;
  deletedCount: number;
  txRevision?: number;
  error?: string;
}

// Keep every row safely under Postgres check (octet_length(data) <= 950000)
const SUPABASE_SAFE_SINGLE_CHARS = 640_000;
const SUPABASE_SAFE_SINGLE_BYTES = 680_000;
const SUPABASE_MAX_CHUNK_COUNT = 48;
const SUPABASE_MAX_BATCH_BYTES = 3_500_000;
const SUPABASE_MAX_BATCH_OPS = 80;
const PARTITION_KEY_PREFIX = "part__";
const CHUNK_SUFFIX = "__chunk_";

const syncState: SupabaseSyncState = {
  phase: "idle",
  projectRef: SUPABASE_PROJECT_REF,
  userId: null,
  email: null,
  lastSyncedAtIso: null,
  syncedPartitionCount: 0,
  pendingPartitionCount: 0,
  lastError: null,
  realtimeConnected: false,
  serverFailoverConfigured: false,
  serverFailoverLastOk: null,
  serverFailoverLastAtIso: null,
  serverFailoverLastError: null,
  lastOAuthCallbackError: false,
  lastOAuthErrorCode: null,
};

const listeners = new Set<(state: SupabaseSyncState) => void>();
const syncedBaselineByUserPart = new Map<string, string>();
const knownChunkCountByUserPart = new Map<string, number>();

let activeSession: Session | null = null;
let authListenerInitialized = false;
let realtimeChannel: RealtimeChannel | null = null;
let realtimeUserId: string | null = null;
let syncQueue: Promise<unknown> = Promise.resolve();
// Held strictly in JS memory (never written to localStorage) for automatic Supabase signInWithIdToken
let inMemoryGoogleIdToken: string | null = null;
let inFlightIdTokenExchange: Promise<{ ok: boolean; error?: string }> | null = null;
let lastAutoExchangeFailAtMs = 0;

const emitSyncState = () => {
  const snapshot: SupabaseSyncState = { ...syncState };
  listeners.forEach((cb) => {
    try {
      cb(snapshot);
    } catch {}
  });
};

export type SupabaseErrorContext =
  | "auth"
  | "otp"
  | "oauth"
  | "sync"
  | "load"
  | "realtime";

const extractSupabaseErrorInfo = (
  error: unknown
): { message: string; code: string; status: number } => {
  if (!error) return { message: "", code: "", status: 0 };
  if (typeof error === "string") return { message: error, code: "", status: 0 };
  const errObj = error as {
    message?: unknown;
    error_description?: unknown;
    details?: unknown;
    hint?: unknown;
    code?: unknown;
    status?: unknown;
    statusCode?: unknown;
  };
  const message = [
    errObj.message,
    errObj.error_description,
    errObj.details,
    errObj.hint,
  ]
    .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    .join(" ");
  const code = typeof errObj.code === "string" ? errObj.code.trim() : "";
  const status = Number(errObj.status ?? errObj.statusCode ?? 0) || 0;
  return {
    message: message || String(error),
    code,
    status,
  };
};

const isNetworkOrOfflineError = (error: unknown): boolean => {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return true;
  }
  const { message, status } = extractSupabaseErrorInfo(error);
  if (status === 0 && !message) return false;
  const lower = message.toLowerCase();
  return (
    lower.includes("failed to fetch") ||
    lower.includes("networkerror") ||
    lower.includes("network request failed") ||
    lower.includes("load failed") ||
    lower.includes("fetch failed") ||
    lower.includes("offline") ||
    lower.includes("econnrefused") ||
    lower.includes("enotfound") ||
    lower.includes("aborterror") ||
    lower.includes("aborted") ||
    lower.includes("timed out") ||
    lower.includes("timeout")
  );
};

const isAuthExpiredError = (error: unknown): boolean => {
  const { message, code, status } = extractSupabaseErrorInfo(error);
  const lower = message.toLowerCase();
  const lowerCode = code.toLowerCase();
  return (
    status === 401 ||
    lowerCode === "pgrst301" ||
    lowerCode === "pgrst303" ||
    lowerCode === "session_not_found" ||
    lowerCode === "refresh_token_not_found" ||
    lower.includes("jwt expired") ||
    lower.includes("invalid jwt") ||
    lower.includes("token is expired") ||
    lower.includes("refresh token not found") ||
    lower.includes("invalid refresh token") ||
    lower.includes("session not found") ||
    lower.includes("not authenticated")
  );
};

export function formatSupabaseErrorMessage(
  error: unknown,
  context: SupabaseErrorContext = "sync"
): string {
  const { message, code, status } = extractSupabaseErrorInfo(error);
  const lower = message.toLowerCase();
  const lowerCode = code.toLowerCase();

  if (isNetworkOrOfflineError(error)) {
    if (context === "load") {
      return "Tidak ada koneksi internet untuk memuat data dari Supabase. Menampilkan data lokal perangkat.";
    }
    if (context === "otp" || context === "oauth" || context === "auth") {
      return "Koneksi internet terputus atau timeout saat menghubungi Supabase Auth. Periksa jaringan lalu coba lagi.";
    }
    return "Perangkat sedang offline atau koneksi ke Supabase timeout. Perubahan disimpan lokal dan menunggu koneksi.";
  }

  if (
    status === 429 ||
    lowerCode === "over_email_send_rate_limit" ||
    lowerCode === "over_request_rate_limit" ||
    lower.includes("rate limit") ||
    lower.includes("too many requests") ||
    lower.includes("for security purposes")
  ) {
    return context === "otp"
      ? "Terlalu banyak permintaan kode OTP. Tunggu sekitar 60 detik lalu coba kirim ulang."
      : "Batas kecepatan permintaan Supabase tercapai sementara. Tunggu beberapa saat lalu coba lagi.";
  }

  if (
    lower.includes("provider is not enabled") ||
    lower.includes("unsupported provider") ||
    lower.includes("provider disabled")
  ) {
    return "Provider Google belum aktif di dashboard Supabase (Authentication → Providers → Google). Anda tetap dapat masuk lewat Kode Email (OTP) atau gunakan Failover Server.";
  }

  if (
    lower.includes("unable to exchange external code") ||
    lower.includes("invalid_client") ||
    lower.includes("redirect_uri_mismatch")
  ) {
    return `Login Google sudah kembali ke aplikasi, tetapi Supabase gagal menukar kode otorisasi Google (Unable to exchange external code). Pastikan: (1) Client ID & Client Secret di Supabase → Authentication → Providers → Google sama persis dengan Google Cloud Console tanpa spasi/terpotong (buat Client Secret baru bila perlu), dan (2) Authorized redirect URIs di Google Cloud Console memuat persis: ${SUPABASE_URL}/auth/v1/callback. Sementara itu Anda bisa masuk lewat Email (Kirim Tautan / Kode).`;
  }

  if (context === "oauth" && (lower.includes("access_denied") || lower.includes("cancelled"))) {
    return "Login Google dibatalkan atau ditolak oleh layar izin Google. Pastikan akun email terdaftar di Test users (bila OAuth Consent Screen masih mode Testing) lalu coba lagi.";
  }

  if (
    context === "otp" ||
    context === "auth" ||
    lower.includes("otp_expired") ||
    lower.includes("token has expired") ||
    lower.includes("invalid login credentials") ||
    lower.includes("expired or is invalid") ||
    lower.includes("invalid token")
  ) {
    if (
      lower.includes("otp_expired") ||
      lower.includes("token has expired") ||
      lower.includes("expired or is invalid") ||
      lower.includes("invalid token") ||
      lower.includes("invalid login credentials")
    ) {
      return "Kode atau tautan sudah tidak berlaku/kedaluwarsa. Klik langsung tautan terbaru di email Anda atau tekan Kirim Ulang.";
    }
    if (lower.includes("email not confirmed")) {
      return "Email belum dikonfirmasi. Buka tautan konfirmasi di kotak masuk atau spam email Anda.";
    }
  }

  if (isAuthExpiredError(error)) {
    return "Sesi Supabase telah berakhir. Hubungkan kembali sesi di menu Setup Database.";
  }

  if (
    lowerCode === "42501" ||
    status === 403 ||
    lower.includes("permission denied") ||
    lower.includes("row-level security") ||
    lower.includes("violates row-level security")
  ) {
    return "Izin akses tabel Supabase ditolak (RLS/policy). Pastikan sesi Supabase aktif atau gunakan Failover Server.";
  }

  if (
    lowerCode === "pgrst205" ||
    lowerCode === "pgrst202" ||
    lowerCode === "42p01" ||
    lowerCode === "42883" ||
    lower.includes("could not find the function") ||
    lower.includes("could not find the table") ||
    (lower.includes("does not exist") &&
      (lower.includes("relation") || lower.includes("function")))
  ) {
    return "Skema tabel atau fungsi Supabase belum lengkap. Pastikan migrasi supabase/schema.sql sudah dijalankan pada project MBG PROJEK.";
  }

  if (
    status === 413 ||
    lower.includes("payload too large") ||
    lower.includes("octet_length") ||
    lower.includes("check constraint") ||
    lower.includes("950000")
  ) {
    return "Ukuran salah satu partisi data melebihi batas baris Supabase. Kompres foto/lampiran atau jalankan Optimasi Kuota.";
  }

  if (context === "otp") return "Gagal memproses kode OTP Supabase. Periksa alamat email lalu coba lagi.";
  if (context === "oauth") return "Gagal memulai login Google Supabase. Coba kembali atau masuk lewat Kode Email (OTP).";
  if (context === "auth") return "Gagal menghubungkan sesi Supabase. Coba masuk kembali melalui Setup Database.";
  if (context === "load") return "Gagal memuat data terbaru dari Supabase. Data lokal perangkat tetap digunakan.";
  if (context === "realtime") return "Koneksi realtime Supabase terputus sementara.";
  return "Sinkronisasi Supabase tertunda sementara. Data tetap aman di perangkat dan akan dicoba ulang.";
}

const utf8ByteLength = (str: string): number => {
  try {
    if (typeof TextEncoder !== "undefined") {
      return new TextEncoder().encode(str).length;
    }
  } catch {}
  return str.length * 2;
};

const splitStringIntoSafeUtf8Chunks = (
  str: string,
  maxBytes = SUPABASE_SAFE_SINGLE_BYTES
): string[] => {
  if (!str) return [""];
  const chunks: string[] = [];
  let start = 0;
  while (start < str.length) {
    let end = Math.min(str.length, start + SUPABASE_SAFE_SINGLE_CHARS);
    // Avoid splitting surrogate pairs
    if (end < str.length) {
      const code = str.charCodeAt(end - 1);
      if (code >= 0xd800 && code <= 0xdbff) end -= 1;
    }
    let slice = str.slice(start, end);
    while (slice.length > 1 && utf8ByteLength(slice) > maxBytes) {
      end = Math.max(start + 1, start + Math.floor((end - start) * 0.8));
      const code = str.charCodeAt(end - 1);
      if (code >= 0xd800 && code <= 0xdbff) end -= 1;
      slice = str.slice(start, end);
    }
    chunks.push(slice);
    start = end;
  }
  return chunks;
};

const makePartitionStateKey = (partitionId: string): string =>
  `${PARTITION_KEY_PREFIX}${String(partitionId || "").trim()}`;

const captureSupabaseOAuthCallbackErrorFromUrl = () => {
  if (typeof window === "undefined") return;
  try {
    const url = new URL(window.location.href);
    const searchParams = url.searchParams;
    const rawHash = url.hash.startsWith("#") ? url.hash.slice(1) : url.hash;
    const hashParams = new URLSearchParams(rawHash);

    const err =
      searchParams.get("error") || hashParams.get("error") || "";
    const errCode =
      searchParams.get("error_code") || hashParams.get("error_code") || "";
    const errDesc =
      searchParams.get("error_description") ||
      hashParams.get("error_description") ||
      "";

    if (!err && !errCode && !errDesc) return;

    const combined = [err, errCode, errDesc.replace(/\+/g, " ")]
      .filter(Boolean)
      .join(" ");

    syncState.lastError = formatSupabaseErrorMessage(
      { message: combined, code: errCode || err },
      "oauth"
    );
    syncState.lastOAuthCallbackError = true;
    syncState.lastOAuthErrorCode = (errCode || err || "oauth_error").trim();
    if (!syncState.userId) {
      syncState.phase = "needs_auth";
    }

    // Remove stale OAuth error parameters from the address bar while preserving unrelated params
    let modified = false;
    ["error", "error_code", "error_description"].forEach((key) => {
      if (searchParams.has(key)) {
        searchParams.delete(key);
        modified = true;
      }
      if (hashParams.has(key)) {
        hashParams.delete(key);
        modified = true;
      }
    });
    if (modified && window.history?.replaceState) {
      const nextSearch = searchParams.toString();
      const nextHash = hashParams.toString();
      const cleanUrl = `${url.pathname}${nextSearch ? `?${nextSearch}` : ""}${
        nextHash ? `#${nextHash}` : ""
      }`;
      window.history.replaceState(window.history.state, "", cleanUrl);
    }
  } catch {}
};

export function clearSupabaseOAuthCallbackError(): void {
  if (
    !syncState.lastOAuthCallbackError &&
    !syncState.lastOAuthErrorCode
  ) {
    return;
  }
  syncState.lastOAuthCallbackError = false;
  syncState.lastOAuthErrorCode = null;
  syncState.lastError = null;
  emitSyncState();
}

const ensureAuthListener = () => {
  if (authListenerInitialized || typeof window === "undefined") return;
  authListenerInitialized = true;
  captureSupabaseOAuthCallbackErrorFromUrl();
  try {
    supabase.auth.onAuthStateChange((_event, session) => {
      activeSession = session || null;
      syncCachedSession(session || null);
      if (session?.user?.id) {
        syncState.userId = session.user.id;
        syncState.email = session.user.email || null;
        syncState.lastOAuthCallbackError = false;
        syncState.lastOAuthErrorCode = null;
        if (syncState.phase === "needs_auth" || syncState.phase === "idle") {
          syncState.phase = "idle";
          syncState.lastError = null;
        }
      } else {
        const prevUid = syncState.userId;
        if (prevUid) {
          const prefix = `${prevUid}:`;
          Array.from(syncedBaselineByUserPart.keys()).forEach((k) => {
            if (k.startsWith(prefix)) syncedBaselineByUserPart.delete(k);
          });
          Array.from(knownChunkCountByUserPart.keys()).forEach((k) => {
            if (k.startsWith(prefix)) knownChunkCountByUserPart.delete(k);
          });
        }
        syncState.userId = null;
        syncState.email = null;
        syncState.realtimeConnected = false;
        syncState.phase = "needs_auth";
        stopSupabaseRealtimeSync();
      }
      emitSyncState();
    });
  } catch {}
};

export function getSupabaseSyncState(): SupabaseSyncState {
  ensureAuthListener();
  return { ...syncState };
}

export function subscribeSupabaseSyncState(
  listener: (state: SupabaseSyncState) => void
): () => void {
  ensureAuthListener();
  listeners.add(listener);
  listener({ ...syncState });
  return () => {
    listeners.delete(listener);
  };
}

export function getCachedSupabaseUserIdSync(): string | null {
  ensureAuthListener();
  return activeSession?.user?.id || syncState.userId || null;
}

let inFlightSupabaseRefresh: Promise<Session | null> | null = null;
const SUPABASE_REFRESH_BUFFER_MS = 5 * 60 * 1000;

export async function ensureFreshSupabaseSession(
  forceRefresh = false
): Promise<Session | null> {
  ensureAuthListener();
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return activeSession;
  }
  if (forceRefresh && inFlightSupabaseRefresh) {
    return inFlightSupabaseRefresh;
  }
  const run = async (): Promise<Session | null> => {
    try {
      const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
      if (sessionErr) {
        if (isNetworkOrOfflineError(sessionErr)) {
          return activeSession;
        }
      }
      const existing = sessionData?.session || activeSession;
      if (!existing?.user?.id) {
        return null;
      }
      const expiresAtMs = (existing.expires_at || 0) * 1000;
      const shouldRefresh =
        forceRefresh ||
        (expiresAtMs > 0 && expiresAtMs - Date.now() < SUPABASE_REFRESH_BUFFER_MS);
      if (!shouldRefresh) {
        activeSession = existing;
        syncCachedSession(existing);
        return existing;
      }
      if (!existing.refresh_token && !sessionData?.session?.refresh_token) {
        activeSession = existing;
        syncCachedSession(existing);
        return existing;
      }
      const { data: refreshed, error: refreshErr } = await supabase.auth.refreshSession();
      if (!refreshErr && refreshed?.session?.user?.id) {
        activeSession = refreshed.session;
        syncCachedSession(refreshed.session);
        syncState.userId = refreshed.session.user.id;
        syncState.email = refreshed.session.user.email || null;
        if (syncState.phase === "needs_auth" || syncState.phase === "offline") {
          syncState.phase = "idle";
          syncState.lastError = null;
        }
        emitSyncState();
        return refreshed.session;
      }
      if (refreshErr && isNetworkOrOfflineError(refreshErr)) {
        return existing;
      }
      // Keep non-expired existing session intact if refresh failed transiently
      if (expiresAtMs > Date.now() + 15_000) {
        return existing;
      }
      return null;
    } catch (err) {
      if (isNetworkOrOfflineError(err)) {
        return activeSession;
      }
      return activeSession;
    }
  };
  const promise = run().finally(() => {
    if (inFlightSupabaseRefresh === promise) {
      inFlightSupabaseRefresh = null;
    }
  });
  if (forceRefresh) {
    inFlightSupabaseRefresh = promise;
  }
  return promise;
}

export async function getActiveSupabaseSession(): Promise<Session | null> {
  ensureAuthListener();
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    if (syncState.phase !== "offline") {
      syncState.phase = "offline";
      syncState.lastError = formatSupabaseErrorMessage("offline", "auth");
      emitSyncState();
    }
    return activeSession;
  }
  try {
    const freshSession = await ensureFreshSupabaseSession(false);
    if (freshSession?.user?.id) {
      activeSession = freshSession;
      syncCachedSession(freshSession);
      syncState.userId = freshSession.user.id;
      syncState.email = freshSession.user.email || null;
      if (syncState.phase === "needs_auth" || syncState.phase === "offline") {
        syncState.phase = "idle";
        syncState.lastError = null;
      }
      emitSyncState();
      return freshSession;
    }
    await getActiveAccessToken(false).catch(() => null);
    const { data, error } = await supabase.auth.getSession();
    if (error) {
      if (isNetworkOrOfflineError(error)) {
        syncState.phase = "offline";
        syncState.lastError = formatSupabaseErrorMessage(error, "auth");
        emitSyncState();
        return activeSession;
      }
      activeSession = null;
      syncCachedSession(null);
      syncState.userId = null;
      syncState.email = null;
      syncState.phase = syncState.serverFailoverConfigured ? "idle" : "needs_auth";
      if (!syncState.lastOAuthCallbackError) {
        syncState.lastError = syncState.serverFailoverConfigured
          ? null
          : formatSupabaseErrorMessage(error, "auth");
      }
      emitSyncState();
      return null;
    }
    if (data?.session?.user?.id) {
      activeSession = data.session;
      syncCachedSession(data.session);
      syncState.userId = data.session.user.id;
      syncState.email = data.session.user.email || null;
      syncState.lastOAuthCallbackError = false;
      syncState.lastOAuthErrorCode = null;
      if (syncState.phase === "needs_auth" || syncState.phase === "offline") {
        syncState.phase = "idle";
        syncState.lastError = null;
      }
      emitSyncState();
      return data.session;
    }
  } catch (err) {
    if (isNetworkOrOfflineError(err)) {
      syncState.phase = "offline";
      syncState.lastError = formatSupabaseErrorMessage(err, "auth");
      emitSyncState();
      return activeSession;
    }
  }
  activeSession = null;
  syncState.userId = null;
  syncState.email = null;
  if (syncState.phase === "idle" && !syncState.serverFailoverConfigured) {
    syncState.phase = "needs_auth";
    emitSyncState();
  }
  return null;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function sendSupabaseEmailOtp(
  rawEmail: string
): Promise<{ ok: boolean; message?: string; error?: string }> {
  const email = String(rawEmail || "").trim().toLowerCase();
  if (!email || !EMAIL_PATTERN.test(email)) {
    return { ok: false, error: "Masukkan alamat email yang valid (contoh: nama@email.com)." };
  }
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return { ok: false, error: formatSupabaseErrorMessage("offline", "otp") };
  }
  try {
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: {
        shouldCreateUser: true,
        emailRedirectTo:
          typeof window !== "undefined" ? window.location.origin : undefined,
      },
    });
    if (error) {
      return { ok: false, error: formatSupabaseErrorMessage(error, "otp") };
    }
    return {
      ok: true,
      message:
        "Email login telah dikirim. Cukup klik tautan di email untuk terhubung otomatis (tidak wajib kode), atau masukkan/tempel kode OTP jika email menampilkan kode.",
    };
  } catch (err) {
    return { ok: false, error: formatSupabaseErrorMessage(err, "otp") };
  }
}

const applyVerifiedSupabaseSession = (session: Session, fallbackEmail?: string) => {
  activeSession = session;
  syncCachedSession(session);
  syncState.userId = session.user.id;
  syncState.email = session.user.email || fallbackEmail || null;
  syncState.phase = "idle";
  syncState.lastError = null;
  emitSyncState();
};

export async function verifySupabaseEmailOtp(
  rawEmail: string,
  rawToken: string
): Promise<{ ok: boolean; error?: string }> {
  const email = String(rawEmail || "").trim().toLowerCase();
  const input = String(rawToken || "").trim();
  if (!input) {
    return {
      ok: false,
      error:
        "Klik langsung tautan login di email Anda (tidak wajib isi kode), atau masukkan/tempel kode OTP dari email.",
    };
  }
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return { ok: false, error: formatSupabaseErrorMessage("offline", "otp") };
  }

  try {
    // 1. Detect if the user pasted a full Magic Link / confirmation URL
    if (/^https?:\/\//i.test(input) || input.includes("token_hash=") || input.includes("access_token=")) {
      let urlObj: URL | null = null;
      try {
        urlObj = new URL(input);
      } catch {
        try {
          urlObj = new URL(input.startsWith("?") || input.startsWith("#") ? `https://local.app/${input}` : `https://local.app/?${input}`);
        } catch {
          urlObj = null;
        }
      }
      if (urlObj) {
        const hashParams = new URLSearchParams(urlObj.hash.replace(/^#/, ""));
        const accessToken = hashParams.get("access_token") || urlObj.searchParams.get("access_token");
        const refreshToken = hashParams.get("refresh_token") || urlObj.searchParams.get("refresh_token");
        if (accessToken && refreshToken) {
          const { data, error } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
          if (!error && data?.session?.user?.id) {
            applyVerifiedSupabaseSession(data.session, email);
            return { ok: true };
          }
        }
        const pkceCode = urlObj.searchParams.get("code") || hashParams.get("code");
        if (pkceCode) {
          const { data, error } = await supabase.auth.exchangeCodeForSession(pkceCode);
          if (!error && data?.session?.user?.id) {
            applyVerifiedSupabaseSession(data.session, email);
            return { ok: true };
          }
        }
        const tokenHash = urlObj.searchParams.get("token_hash") || hashParams.get("token_hash");
        const rawType = (urlObj.searchParams.get("type") || hashParams.get("type") || "magiclink").toLowerCase();
        if (tokenHash) {
          const candidateTypes: Array<"magiclink" | "email" | "signup"> =
            rawType === "email" || rawType === "signup" || rawType === "magiclink"
              ? [rawType, "email", "magiclink", "signup"].filter(
                  (v, idx, arr) => arr.indexOf(v) === idx
                ) as Array<"magiclink" | "email" | "signup">
              : ["magiclink", "email", "signup"];
          for (const t of candidateTypes) {
            const { data, error } = await supabase.auth.verifyOtp({
              token_hash: tokenHash,
              type: t,
            });
            if (!error && data?.session?.user?.id) {
              applyVerifiedSupabaseSession(data.session, email);
              return { ok: true };
            }
          }
        }
        const urlToken = urlObj.searchParams.get("token") || hashParams.get("token");
        if (urlToken && email && EMAIL_PATTERN.test(email)) {
          for (const t of ["email", "magiclink", "signup"] as const) {
            const { data, error } = await supabase.auth.verifyOtp({
              email,
              token: urlToken,
              type: t,
            });
            if (!error && data?.session?.user?.id) {
              applyVerifiedSupabaseSession(data.session, email);
              return { ok: true };
            }
          }
        }
        return {
          ok: false,
          error:
            "Tautan tidak dapat diverifikasi di sini. Cukup klik langsung tautan login dari kotak masuk email Anda atau tekan Kirim Ulang.",
        };
      }
    }

    // 2. Standard OTP code verification (email -> magiclink -> signup fallback)
    if (!email || !EMAIL_PATTERN.test(email)) {
      return { ok: false, error: "Alamat email tidak valid." };
    }
    const cleanToken = input.replace(/\s+/g, "");
    if (cleanToken.length < 4) {
      return {
        ok: false,
        error:
          "Masukkan kode OTP lengkap dari email, atau klik langsung tautan login di email Anda.",
      };
    }

    let lastError: unknown = null;
    for (const otpType of ["email", "magiclink", "signup"] as const) {
      const { data, error } = await supabase.auth.verifyOtp({
        email,
        token: cleanToken,
        type: otpType,
      });
      if (!error && data?.session?.user?.id) {
        applyVerifiedSupabaseSession(data.session, email);
        return { ok: true };
      }
      lastError = error || lastError;
    }

    return {
      ok: false,
      error: lastError
        ? formatSupabaseErrorMessage(lastError, "otp")
        : "Kode tidak valid atau kedaluwarsa. Klik langsung tautan login di email atau tekan Kirim Ulang.",
    };
  } catch (err) {
    return { ok: false, error: formatSupabaseErrorMessage(err, "otp") };
  }
}

export async function signInSupabaseWithGoogle(): Promise<{
  ok: boolean;
  providerDisabled?: boolean;
  error?: string;
}> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return { ok: false, error: formatSupabaseErrorMessage("offline", "oauth") };
  }
  try {
    // Pre-flight check so users are never redirected to a raw 400 JSON page when Google provider is disabled
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 4000);
    try {
      const settingsRes = await fetch(`${SUPABASE_URL}/auth/v1/settings`, {
        method: "GET",
        headers: { apikey: SUPABASE_ANON_KEY, Accept: "application/json" },
        cache: "no-store",
        signal: controller.signal,
      });
      if (settingsRes.ok) {
        const settingsJson = await settingsRes.json().catch(() => null);
        if (settingsJson?.external && settingsJson.external.google === false) {
          return {
            ok: false,
            providerDisabled: true,
            error:
              "Provider Google belum diaktifkan di dashboard Supabase (Authentication → Providers → Google). Aktifkan Google terlebih dahulu dengan Client ID & Client Secret, atau gunakan tombol Kirim Tautan / Kode lewat email.",
          };
        }
      }
    } catch {
      // Fall through to normal OAuth flow if settings check times out
    } finally {
      window.clearTimeout(timer);
    }

    const redirectTo =
      typeof window !== "undefined" ? window.location.origin : undefined;
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo,
      },
    });
    if (error) {
      return {
        ok: false,
        providerDisabled:
          String(error.message || "").toLowerCase().includes("provider is not enabled") ||
          String(error.message || "").toLowerCase().includes("unsupported provider"),
        error: formatSupabaseErrorMessage(error, "oauth"),
      };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: formatSupabaseErrorMessage(err, "oauth") };
  }
}

export function setServerSupabaseFailoverStatus(params: {
  configured?: boolean;
  lastOk?: boolean | null;
  lastAtIso?: string | null;
  lastError?: string | null;
}): void {
  let changed = false;
  if (params.configured !== undefined && syncState.serverFailoverConfigured !== params.configured) {
    syncState.serverFailoverConfigured = params.configured;
    changed = true;
  }
  if (params.lastOk !== undefined && syncState.serverFailoverLastOk !== params.lastOk) {
    syncState.serverFailoverLastOk = params.lastOk;
    changed = true;
  }
  if (params.lastAtIso !== undefined && syncState.serverFailoverLastAtIso !== params.lastAtIso) {
    syncState.serverFailoverLastAtIso = params.lastAtIso || null;
    changed = true;
  }
  if (params.lastError !== undefined && syncState.serverFailoverLastError !== params.lastError) {
    syncState.serverFailoverLastError = params.lastError || null;
    changed = true;
  }
  if (params.configured === true && !syncState.userId && syncState.phase === "needs_auth" && params.lastOk !== false) {
    syncState.phase = "idle";
    syncState.lastError = null;
    changed = true;
  }
  if (changed) emitSyncState();
}

export async function exchangeGoogleIdTokenForSupabaseSession(
  googleIdToken?: string | null,
  options?: { force?: boolean }
): Promise<{ ok: boolean; error?: string }> {
  ensureAuthListener();
  if (typeof googleIdToken === "string" && googleIdToken.trim()) {
    inMemoryGoogleIdToken = googleIdToken.trim();
  }
  const tokenToUse = inMemoryGoogleIdToken;
  if (!tokenToUse) {
    return { ok: false, error: "Token ID Google belum tersedia di sesi ini." };
  }
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    const msg = formatSupabaseErrorMessage("offline", "auth");
    syncState.phase = "offline";
    syncState.lastError = msg;
    emitSyncState();
    return { ok: false, error: msg };
  }
  if (!options?.force && Date.now() - lastAutoExchangeFailAtMs < 60_000) {
    return {
      ok: false,
      error: syncState.lastError || "Menunggu konfigurasi Google Provider di Supabase.",
    };
  }
  if (inFlightIdTokenExchange) return inFlightIdTokenExchange;

  inFlightIdTokenExchange = (async () => {
    try {
      const { data, error } = await supabase.auth.signInWithIdToken({
        provider: "google",
        token: tokenToUse,
      });
      if (error || !data?.session?.user?.id) {
        const offlineErr = error ? isNetworkOrOfflineError(error) : false;
        if (!offlineErr) {
          lastAutoExchangeFailAtMs = Date.now();
        }
        const msg = error
          ? formatSupabaseErrorMessage(error, "oauth")
          : "Login otomatis Google ke Supabase belum aktif. Aktifkan Google Provider di Supabase (Authentication → Providers) atau gunakan SUPABASE_SERVICE_ROLE_KEY di Secrets server.";
        if (offlineErr) {
          syncState.phase = "offline";
          syncState.lastError = msg;
        } else if (!syncState.serverFailoverConfigured) {
          syncState.lastError = msg;
          if (!syncState.userId) syncState.phase = "needs_auth";
        } else {
          syncState.lastError = null;
        }
        emitSyncState();
        return { ok: false, error: msg };
      }
      lastAutoExchangeFailAtMs = 0;
      activeSession = data.session;
      syncCachedSession(data.session);
      syncState.userId = data.session.user.id;
      syncState.email = data.session.user.email || null;
      syncState.phase = "idle";
      syncState.lastError = null;
      emitSyncState();
      return { ok: true };
    } catch (err) {
      const offlineErr = isNetworkOrOfflineError(err);
      if (!offlineErr) {
        lastAutoExchangeFailAtMs = Date.now();
      }
      const msg = formatSupabaseErrorMessage(err, "oauth");
      if (offlineErr) {
        syncState.phase = "offline";
      }
      if (!syncState.serverFailoverConfigured || offlineErr) {
        syncState.lastError = msg;
      }
      emitSyncState();
      return { ok: false, error: msg };
    } finally {
      inFlightIdTokenExchange = null;
    }
  })();

  return inFlightIdTokenExchange;
}

export async function signOutSupabaseSession(): Promise<void> {
  inMemoryGoogleIdToken = null;
  lastAutoExchangeFailAtMs = 0;
  try {
    stopSupabaseRealtimeSync();
    await supabase.auth.signOut();
  } catch {}
  activeSession = null;
  syncCachedSession(null);
  syncState.userId = null;
  syncState.email = null;
  syncState.realtimeConnected = false;
  syncState.phase = "needs_auth";
  syncState.lastError = null;
  emitSyncState();
}

export async function syncPartitionsToSupabase(
  partitions: StoragePartitionRecord[],
  options?: {
    deletedPartitionIds?: string[];
    writerId?: string;
    forceAll?: boolean;
  }
): Promise<SupabaseSyncResult> {
  const runTask = async (): Promise<SupabaseSyncResult> => {
    const validParts = (partitions || []).filter(
      (p) => p && typeof p.partitionId === "string" && p.partitionId.trim().length > 0
    );
    const deleteIds = Array.from(
      new Set(
        (options?.deletedPartitionIds || [])
          .map((id) => String(id || "").trim())
          .filter((id) => id && !id.includes(CHUNK_SUFFIX))
      )
    );

    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      syncState.phase = "offline";
      syncState.pendingPartitionCount = Math.max(
        syncState.pendingPartitionCount,
        validParts.length + deleteIds.length
      );
      syncState.lastError = "Perangkat sedang offline; perubahan menunggu koneksi untuk disinkronkan ke Supabase.";
      emitSyncState();
      return {
        ok: false,
        offline: true,
        syncedCount: 0,
        deletedCount: 0,
        error: syncState.lastError,
      };
    }

    let session = await getActiveSupabaseSession();
    if (!session?.user?.id && inMemoryGoogleIdToken) {
      const exchanged = await exchangeGoogleIdTokenForSupabaseSession(inMemoryGoogleIdToken);
      if (exchanged.ok) {
        session = await getActiveSupabaseSession();
      }
    }
    const sbUid = session?.user?.id;
    if (!sbUid) {
      syncState.phase = syncState.serverFailoverConfigured ? "idle" : "needs_auth";
      syncState.pendingPartitionCount = syncState.serverFailoverConfigured
        ? 0
        : Math.max(syncState.pendingPartitionCount, validParts.length + deleteIds.length);
      if (syncState.serverFailoverConfigured) {
        syncState.lastError = null;
      } else if (!syncState.lastOAuthCallbackError) {
        syncState.lastError =
          "Sesi Supabase belum aktif. Data aman di perangkat; aktifkan failover server atau hubungkan sesi Supabase untuk sinkronisasi otomatis.";
      }
      emitSyncState();
      return {
        ok: false,
        needsAuth: true,
        syncedCount: 0,
        deletedCount: 0,
        error: syncState.lastError || undefined,
      };
    }

    const forceAll = Boolean(options?.forceAll);
    const writerId = String(options?.writerId || "web_client").slice(0, 64);

    type PreparedOp = {
      partitionId: string;
      stateKey: string;
      serializedData: string;
      upserts: Array<{
        state_key: string;
        data: string;
        tx_id: string;
        writer_id: string;
      }>;
      deletes: string[];
      chunkCount: number;
      estBytes: number;
    };

    const preparedOps: PreparedOp[] = [];
    const nowMs = Date.now();
    const txId = `sb_${nowMs}_${Math.random().toString(36).slice(2, 8)}`;

    for (const part of validParts) {
      const pid = part.partitionId.trim();
      const cacheKey = `${sbUid}:${pid}`;
      const stateKey = makePartitionStateKey(pid);
      let envelopeStr = "";
      try {
        envelopeStr = JSON.stringify({
          partitionId: pid,
          panel: part.panel,
          kind: part.kind,
          dateKey: part.dateKey || null,
          relativePath: part.relativePath,
          data: part.data ?? null,
        });
      } catch {
        continue;
      }

      if (!forceAll && syncedBaselineByUserPart.get(cacheKey) === envelopeStr) {
        continue;
      }

      const prevChunkCount = knownChunkCountByUserPart.get(cacheKey) || 0;
      const byteLen =
        envelopeStr.length <= SUPABASE_SAFE_SINGLE_CHARS
          ? utf8ByteLength(envelopeStr)
          : envelopeStr.length + 1;

      if (
        envelopeStr.length <= SUPABASE_SAFE_SINGLE_CHARS &&
        byteLen <= SUPABASE_SAFE_SINGLE_BYTES
      ) {
        const staleDeletes = Array.from(
          { length: prevChunkCount },
          (_, idx) => `${stateKey}${CHUNK_SUFFIX}${idx}`
        );
        preparedOps.push({
          partitionId: pid,
          stateKey,
          serializedData: envelopeStr,
          upserts: [
            {
              state_key: stateKey,
              data: envelopeStr,
              tx_id: txId,
              writer_id: writerId,
            },
          ],
          deletes: staleDeletes,
          chunkCount: 0,
          estBytes: byteLen + 256,
        });
      } else {
        const chunks = splitStringIntoSafeUtf8Chunks(envelopeStr, SUPABASE_SAFE_SINGLE_BYTES);
        if (chunks.length > SUPABASE_MAX_CHUNK_COUNT) {
          const errMsg = `Partisi (${pid}) terlalu besar untuk Supabase (${chunks.length} chunk, batas ${SUPABASE_MAX_CHUNK_COUNT}).`;
          syncState.phase = "error";
          syncState.lastError = errMsg;
          emitSyncState();
          return {
            ok: false,
            syncedCount: 0,
            deletedCount: 0,
            error: errMsg,
          };
        }

        const upserts = chunks.map((chunkStr, idx) => ({
          state_key: `${stateKey}${CHUNK_SUFFIX}${idx}`,
          data: chunkStr,
          tx_id: txId,
          writer_id: writerId,
        }));
        const manifestStr = JSON.stringify({
          __chunked: true,
          version: 1,
          chunks: chunks.length,
          totalLength: envelopeStr.length,
          updatedAtMs: nowMs,
          txId,
        });
        upserts.push({
          state_key: stateKey,
          data: manifestStr,
          tx_id: txId,
          writer_id: writerId,
        });
        const staleDeletes: string[] = [];
        for (let c = chunks.length; c < prevChunkCount; c++) {
          staleDeletes.push(`${stateKey}${CHUNK_SUFFIX}${c}`);
        }
        preparedOps.push({
          partitionId: pid,
          stateKey,
          serializedData: envelopeStr,
          upserts,
          deletes: staleDeletes,
          chunkCount: chunks.length,
          estBytes: byteLen + chunks.length * 512,
        });
      }
    }

    const explicitDeletes: string[] = [];
    for (const delPid of deleteIds) {
      const stateKey = makePartitionStateKey(delPid);
      explicitDeletes.push(stateKey);
      const prevChunks = knownChunkCountByUserPart.get(`${sbUid}:${delPid}`) || 0;
      for (let c = 0; c < prevChunks; c++) {
        explicitDeletes.push(`${stateKey}${CHUNK_SUFFIX}${c}`);
      }
    }

    if (preparedOps.length === 0 && explicitDeletes.length === 0) {
      syncState.phase = "synced";
      syncState.pendingPartitionCount = 0;
      syncState.lastError = null;
      emitSyncState();
      return {
        ok: true,
        syncedCount: 0,
        deletedCount: 0,
      };
    }

    syncState.phase = "syncing";
    syncState.pendingPartitionCount = preparedOps.length + deleteIds.length;
    syncState.lastError = null;
    emitSyncState();

    // Group into safe atomic RPC batches
    type RpcBatch = {
      ops: PreparedOp[];
      upserts: PreparedOp["upserts"];
      deletes: string[];
      estBytes: number;
    };
    const batches: RpcBatch[] = [];
    let current: RpcBatch = { ops: [], upserts: [], deletes: [], estBytes: 0 };

    for (const op of preparedOps) {
      const nextCount = current.upserts.length + current.deletes.length + op.upserts.length + op.deletes.length;
      if (
        current.ops.length > 0 &&
        (current.estBytes + op.estBytes > SUPABASE_MAX_BATCH_BYTES ||
          nextCount > SUPABASE_MAX_BATCH_OPS)
      ) {
        batches.push(current);
        current = { ops: [], upserts: [], deletes: [], estBytes: 0 };
      }
      current.ops.push(op);
      current.upserts.push(...op.upserts);
      current.deletes.push(...op.deletes);
      current.estBytes += op.estBytes;
    }

    if (explicitDeletes.length > 0) {
      current.deletes.push(...explicitDeletes);
    }
    if (current.upserts.length > 0 || current.deletes.length > 0) {
      batches.push(current);
    }

    let syncedCount = 0;
    let lastRevision: number | undefined;

    for (let i = 0; i < batches.length; i++) {
      const batch = batches[i];
      const isLast = i === batches.length - 1;
      if (isLast && batch.ops.length > 0) {
        const metaStr = JSON.stringify({
          updatedAtMs: Date.now(),
          writerId,
          txId,
          changedPartitions: batch.ops.map((o) => o.partitionId),
        });
        batch.upserts.push({
          state_key: "__sync_meta",
          data: metaStr,
          tx_id: txId,
          writer_id: writerId,
        });
      }

      try {
        let { data: rpcData, error: rpcError } = await supabase.rpc(
          "commit_workspace_transaction",
          {
            p_user_id: sbUid,
            p_upserts: batch.upserts,
            p_deletes: batch.deletes,
          }
        );

        if (rpcError && !isNetworkOrOfflineError(rpcError) && isAuthExpiredError(rpcError)) {
          const refreshedSession = await ensureFreshSupabaseSession(true);
          if (refreshedSession?.user?.id) {
            const retryRes = await supabase.rpc("commit_workspace_transaction", {
              p_user_id: refreshedSession.user.id,
              p_upserts: batch.upserts,
              p_deletes: batch.deletes,
            });
            rpcData = retryRes.data;
            rpcError = retryRes.error;
          }
        }

        if (rpcError) {
          const offlineErr = isNetworkOrOfflineError(rpcError);
          const authErr = !offlineErr && isAuthExpiredError(rpcError);
          const msg = formatSupabaseErrorMessage(rpcError, "sync");
          reportCloudWriteResult(false, msg);
          syncState.phase = offlineErr ? "offline" : authErr ? "needs_auth" : "error";
          syncState.pendingPartitionCount = Math.max(
            0,
            preparedOps.length - syncedCount + deleteIds.length
          );
          syncState.lastError = msg;
          emitSyncState();
          return {
            ok: false,
            offline: offlineErr,
            needsAuth: authErr,
            syncedCount,
            deletedCount: 0,
            error: msg,
          };
        }

        if (rpcData && typeof (rpcData as any).tx_revision === "number") {
          lastRevision = Number((rpcData as any).tx_revision);
        }

        for (const op of batch.ops) {
          const cacheKey = `${sbUid}:${op.partitionId}`;
          syncedBaselineByUserPart.set(cacheKey, op.serializedData);
          knownChunkCountByUserPart.set(cacheKey, op.chunkCount);
          syncedCount += 1;
        }
        reportCloudWriteResult(true);
      } catch (err) {
        const offlineErr = isNetworkOrOfflineError(err);
        const authErr = !offlineErr && isAuthExpiredError(err);
        const msg = formatSupabaseErrorMessage(err, "sync");
        reportCloudWriteResult(false, msg);
        syncState.phase = offlineErr ? "offline" : authErr ? "needs_auth" : "error";
        syncState.pendingPartitionCount = Math.max(
          0,
          preparedOps.length - syncedCount + deleteIds.length
        );
        syncState.lastError = msg;
        emitSyncState();
        return {
          ok: false,
          offline: offlineErr,
          needsAuth: authErr,
          syncedCount,
          deletedCount: 0,
          error: msg,
        };
      }
    }

    for (const delPid of deleteIds) {
      const cacheKey = `${sbUid}:${delPid}`;
      syncedBaselineByUserPart.delete(cacheKey);
      knownChunkCountByUserPart.delete(cacheKey);
    }

    syncState.phase = "synced";
    syncState.lastSyncedAtIso = new Date().toISOString();
    syncState.pendingPartitionCount = 0;
    syncState.syncedPartitionCount = Array.from(syncedBaselineByUserPart.keys()).filter((k) =>
      k.startsWith(`${sbUid}:`)
    ).length;
    syncState.lastError = null;
    emitSyncState();

    return {
      ok: true,
      syncedCount,
      deletedCount: deleteIds.length,
      txRevision: lastRevision,
    };
  };

  const next = syncQueue.then(runTask, runTask);
  syncQueue = next.catch(() => {});
  return next as Promise<SupabaseSyncResult>;
}

export async function pullPartitionsFromSupabase(): Promise<{
  ok: boolean;
  needsAuth?: boolean;
  offline?: boolean;
  skippedCorruptCount?: number;
  partitions: StoragePartitionRecord[];
  error?: string;
}> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    const msg = formatSupabaseErrorMessage("offline", "load");
    syncState.phase = "offline";
    syncState.lastError = msg;
    emitSyncState();
    return {
      ok: false,
      offline: true,
      partitions: [],
      error: msg,
    };
  }

  const session = await getActiveSupabaseSession();
  const sbUid = session?.user?.id;
  if (!sbUid) {
    return {
      ok: false,
      needsAuth: true,
      partitions: [],
      error: syncState.serverFailoverConfigured
        ? undefined
        : "Sesi Supabase belum aktif.",
    };
  }

  try {
    const { data: rows, error } = await supabase
      .from("user_states")
      .select("state_key,data,updated_at")
      .eq("user_id", sbUid)
      .like("state_key", `${PARTITION_KEY_PREFIX}%`);

    if (error || !Array.isArray(rows)) {
      const offlineErr = error ? isNetworkOrOfflineError(error) : false;
      const authErr = !offlineErr && error ? isAuthExpiredError(error) : false;
      const msg = formatSupabaseErrorMessage(error || "empty", "load");
      syncState.phase = offlineErr ? "offline" : authErr ? "needs_auth" : "error";
      syncState.lastError = msg;
      emitSyncState();
      return {
        ok: false,
        offline: offlineErr,
        needsAuth: authErr,
        partitions: [],
        error: msg,
      };
    }

    const rowMap = new Map<string, string>();
    for (const row of rows) {
      if (typeof row?.state_key === "string" && typeof row?.data === "string") {
        rowMap.set(row.state_key, row.data);
      }
    }

    const partitions: StoragePartitionRecord[] = [];
    let skippedCorruptCount = 0;
    for (const [stateKey, rawData] of rowMap.entries()) {
      if (stateKey.includes(CHUNK_SUFFIX)) continue;
      let fullJson = rawData;
      try {
        const maybeManifest = JSON.parse(rawData);
        if (
          maybeManifest &&
          typeof maybeManifest === "object" &&
          maybeManifest.__chunked === true &&
          Number.isFinite(Number(maybeManifest.chunks))
        ) {
          const cnt = Math.min(
            SUPABASE_MAX_CHUNK_COUNT,
            Math.max(0, Math.floor(Number(maybeManifest.chunks)))
          );
          const parts: string[] = [];
          let missing = false;
          for (let i = 0; i < cnt; i++) {
            const chunkVal = rowMap.get(`${stateKey}${CHUNK_SUFFIX}${i}`);
            if (typeof chunkVal !== "string") {
              missing = true;
              break;
            }
            parts.push(chunkVal);
          }
          if (missing) {
            skippedCorruptCount += 1;
            continue;
          }
          fullJson = parts.join("");
          const pid = stateKey.slice(PARTITION_KEY_PREFIX.length);
          knownChunkCountByUserPart.set(`${sbUid}:${pid}`, cnt);
        }
        const parsed = JSON.parse(fullJson);
        if (parsed && typeof parsed === "object" && typeof parsed.partitionId === "string") {
          partitions.push({
            partitionId: parsed.partitionId,
            panel: parsed.panel,
            kind: parsed.kind,
            dateKey: parsed.dateKey || undefined,
            relativePath: parsed.relativePath || "",
            data: parsed.data,
          });
          syncedBaselineByUserPart.set(`${sbUid}:${parsed.partitionId}`, fullJson);
        }
      } catch {
        skippedCorruptCount += 1;
      }
    }

    syncState.syncedPartitionCount = partitions.length;
    syncState.lastError =
      skippedCorruptCount > 0
        ? `${skippedCorruptCount} partisi cadangan Supabase tidak lengkap dan dilewati.`
        : null;
    if (
      partitions.length > 0 &&
      (syncState.phase === "idle" ||
        syncState.phase === "error" ||
        syncState.phase === "offline")
    ) {
      syncState.phase = "synced";
      if (!syncState.lastSyncedAtIso) {
        syncState.lastSyncedAtIso = new Date().toISOString();
      }
    }
    emitSyncState();
    return { ok: true, partitions, skippedCorruptCount };
  } catch (err) {
    const offlineErr = isNetworkOrOfflineError(err);
    const authErr = !offlineErr && isAuthExpiredError(err);
    const msg = formatSupabaseErrorMessage(err, "load");
    syncState.phase = offlineErr ? "offline" : authErr ? "needs_auth" : "error";
    syncState.lastError = msg;
    emitSyncState();
    return {
      ok: false,
      offline: offlineErr,
      needsAuth: authErr,
      partitions: [],
      error: msg,
    };
  }
}

export function startSupabaseRealtimeSync(
  ownWriterId: string,
  onRemoteUpdate: (meta: { changedPartitions?: string[]; updatedAtMs?: number }) => void
): () => void {
  ensureAuthListener();
  const uid = getCachedSupabaseUserIdSync();
  if (!uid) {
    return () => {};
  }
  if (realtimeChannel && realtimeUserId === uid) {
    return () => stopSupabaseRealtimeSync();
  }
  stopSupabaseRealtimeSync();

  try {
    realtimeUserId = uid;
    const channel = supabase
      .channel(`user_states_sync_${uid}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "user_states",
          filter: `user_id=eq.${uid}`,
        },
        (payload) => {
          const nextRow = (payload as any)?.new;
          if (!nextRow || nextRow.state_key !== "__sync_meta") return;
          if (nextRow.writer_id && nextRow.writer_id === ownWriterId) return;
          try {
            const parsed =
              typeof nextRow.data === "string" ? JSON.parse(nextRow.data) : nextRow.data;
            onRemoteUpdate({
              changedPartitions: Array.isArray(parsed?.changedPartitions)
                ? parsed.changedPartitions
                : undefined,
              updatedAtMs: Number(parsed?.updatedAtMs) || Date.now(),
            });
          } catch {
            onRemoteUpdate({ updatedAtMs: Date.now() });
          }
        }
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          syncState.realtimeConnected = true;
          emitSyncState();
        } else if (
          status === "CHANNEL_ERROR" ||
          status === "TIMED_OUT" ||
          status === "CLOSED"
        ) {
          if (syncState.realtimeConnected) {
            syncState.realtimeConnected = false;
            emitSyncState();
          }
        }
      });
    realtimeChannel = channel;
  } catch {
    syncState.realtimeConnected = false;
    emitSyncState();
  }

  return () => stopSupabaseRealtimeSync();
}

export function stopSupabaseRealtimeSync(): void {
  if (realtimeChannel) {
    try {
      void supabase.removeChannel(realtimeChannel);
    } catch {}
    realtimeChannel = null;
  }
  realtimeUserId = null;
  if (syncState.realtimeConnected) {
    syncState.realtimeConnected = false;
    emitSyncState();
  }
}
