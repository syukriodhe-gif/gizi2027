import React, { createContext, useContext, useState, useEffect, useRef } from "react";
import { 
  User, 
  GoogleAuthProvider,
  signInWithPopup, 
  signInWithRedirect,
  getRedirectResult,
  signOut, 
  onAuthStateChanged 
} from "firebase/auth";
import { 
  doc, 
  getDoc, 
  getDocFromServer,
  setDoc,
  onSnapshot,
  serverTimestamp,
  collection,
  query,
  where,
  getDocs
} from "firebase/firestore";
import {
  auth,
  googleAuthProvider,
  db,
  handleFirestoreError,
  OperationType,
  reportFirestoreWriteResult,
  checkFirebaseAuthorizedDomain,
  DomainAuthCheckResult,
  checkFirebaseAuthAppCheckStatus,
  AppCheckAuthStatus,
  AppCheckProviderType,
  getConfiguredAppCheckInfo,
  initOrUpdateFirebaseAppCheck,
  stripUndefinedDeep,
  firestoreRestGetDoc,
  firestoreRestUpsertDoc,
  firestoreRestCommitWrites,
  firestoreRestListCollection,
  getActiveFirebaseIdToken,
  isFirestoreQuotaCooldownActive,
  isFirestoreQuotaError,
  runTransaction,
  writeBatch,
  AtomicCommitOperation,
} from "../lib/firebase.ts";
import {
  decodePartitionDocsToRecords,
  StoragePartitionRecord,
} from "../lib/storagePartitions.ts";
import { clearDriveSession, getIsDriveConnecting } from "../lib/googleDrive.ts";
import {
  exchangeGoogleIdTokenForSupabaseSession,
  signOutSupabaseSession,
} from "../lib/supabaseSync.ts";
import { safeWriteStorage } from "../lib/workspaceBackup";
import {
  buildDeviceRecord,
  detectClientDeviceInfo,
  formatDeviceShortLabel,
  getOrCreateDeviceId,
  syncDeviceToFirestore,
  toCompactDeviceSummary,
} from "../lib/deviceTracker.ts";

const getQuickIdToken = async (timeoutMs = 3000): Promise<string | null> => {
  try {
    let token = await Promise.race([
      getActiveFirebaseIdToken(false).catch(() => null),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
    ]);
    if (!token && auth.currentUser) {
      token = await Promise.race([
        auth.currentUser.getIdToken(true).catch(() => null),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
      ]);
    }
    return token;
  } catch {
    return null;
  }
};

const lookupEmailInLinkedSpreadsheet = async (email: string): Promise<Record<string, any> | null> => {
  const cleanEmail = (email || "").toLowerCase().trim();
  if (!cleanEmail) return null;
  const runLookup = async (): Promise<Record<string, any> | null> => {
    try {
      const idToken = await getQuickIdToken(1600);
      if (!idToken) return null;
      return null;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      const res = await fetch(
        `/api/sheets/lookup-email?email=${encodeURIComponent(cleanEmail)}`,
        {
          method: "GET",
          headers: { Authorization: `Bearer ${idToken}` },
          cache: "no-store",
          signal: controller.signal,
        }
      );
      clearTimeout(timer);
      if (!res.ok) return null;
      const data = await res.json();
      if (data?.found && data?.sheetUser) {
        return data.sheetUser;
      }
    } catch {}
    return null;
  };
  return Promise.race([
    runLookup(),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
  ]);
};

export const GLOBAL_ACCESS_RESET_FLOOR_ISO = "2026-11-24T11:38:00.000Z";
export const GLOBAL_ACCESS_RESET_FLOOR_MS = Date.parse(GLOBAL_ACCESS_RESET_FLOOR_ISO);
export const REVOKED_ACCESS_WAITING_NOTE =
  "Akses diputus oleh Admin — silakan ajukan / minta akses kembali terlebih dahulu";
const ACCESS_RESET_FLOOR_STORAGE_KEY = "sisper_access_reset_floor_ms";

let activeAccessResetFloorMs = GLOBAL_ACCESS_RESET_FLOOR_MS;

const getStoredResetFloorMs = (): number => {
  try {
    if (typeof localStorage === "undefined") return GLOBAL_ACCESS_RESET_FLOOR_MS;
    const raw = localStorage.getItem(ACCESS_RESET_FLOOR_STORAGE_KEY);
    const num = raw ? Number(raw) : 0;
    return Number.isFinite(num) && num > GLOBAL_ACCESS_RESET_FLOOR_MS
      ? num
      : GLOBAL_ACCESS_RESET_FLOOR_MS;
  } catch {
    return GLOBAL_ACCESS_RESET_FLOOR_MS;
  }
};

export const getActiveAccessResetFloorMs = (): number => {
  const stored = getStoredResetFloorMs();
  if (stored > activeAccessResetFloorMs) {
    activeAccessResetFloorMs = stored;
  }
  return Math.max(GLOBAL_ACCESS_RESET_FLOOR_MS, activeAccessResetFloorMs);
};

export const updateActiveAccessResetFloor = (val?: string | number | null): number => {
  let parsedMs = 0;
  if (typeof val === "number" && Number.isFinite(val)) {
    parsedMs = val;
  } else if (typeof val === "string" && val.trim()) {
    const t = Date.parse(val.trim());
    if (!Number.isNaN(t)) parsedMs = t;
  }
  const current = getActiveAccessResetFloorMs();
  if (parsedMs > current) {
    activeAccessResetFloorMs = parsedMs;
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(ACCESS_RESET_FLOOR_STORAGE_KEY, String(parsedMs));
      }
    } catch {}
  }
  return activeAccessResetFloorMs;
};

export const requiresReapprovalReset = (
  _profile: any,
  _minEpochMs = getActiveAccessResetFloorMs()
): boolean => {
  return false;
};

export const applyMandatoryReapprovalReset = (
  profile: Record<string, any>,
  _resetIso?: string
): Record<string, any> => {
  return {
    ...profile,
    peran: profile.peran === "ADMIN" ? "ADMIN" : "USER",
    statusPersetujuan: "aktif",
    mulaiPada: "",
    berakhirPada: "",
    revokedAllAt: "",
  };
};

// Quota protection: deduplicate identical state/partition writes so opening/refreshing never burns Firestore write units
const lastSyncedCloudPayload = new Map<string, string>();
const knownCloudChunkCounts = new Map<string, number>();
const lastSyncedPartitionPayload = new Map<string, string>();
const knownPartitionChunkCounts = new Map<string, number>();

export const clearCloudPayloadCacheForUser = (uid?: string | null) => {
  if (!uid) {
    lastSyncedCloudPayload.clear();
    knownCloudChunkCounts.clear();
    lastSyncedPartitionPayload.clear();
    knownPartitionChunkCounts.clear();
    return;
  }
  const prefix = `${uid}:`;
  Array.from(lastSyncedCloudPayload.keys()).forEach((k) => {
    if (k.startsWith(prefix)) lastSyncedCloudPayload.delete(k);
  });
  Array.from(knownCloudChunkCounts.keys()).forEach((k) => {
    if (k.startsWith(prefix)) knownCloudChunkCounts.delete(k);
  });
  Array.from(lastSyncedPartitionPayload.keys()).forEach((k) => {
    if (k.startsWith(prefix)) lastSyncedPartitionPayload.delete(k);
  });
  Array.from(knownPartitionChunkCounts.keys()).forEach((k) => {
    if (k.startsWith(prefix)) knownPartitionChunkCounts.delete(k);
  });
};

export interface CloudCommitStatusState {
  status: "idle" | "saving" | "saved" | "local_fast_saved" | "local_pending" | "backup_saved" | "error";
  lastSavedAtIso: string | null;
  lastTxRevision: number;
  lastSyncedKeys: string[];
  lastError: string | null;
  authExpired?: boolean;
  quotaExceeded?: boolean;
  backupFailoverActive?: boolean;
  backupProvider?: string;
  backupSavedAtIso?: string | null;
  localSavedAtIso?: string | null;
  lastSavedPanelLabel?: string | null;
  pendingPartitionCount?: number;
}

export interface AtomicCommitResult {
  ok: boolean;
  committedKeys: string[];
  committedPartitionIds?: string[];
  deletedPartitionIds?: string[];
  txId?: string;
  txRevision?: number;
  error?: string;
  authExpired?: boolean;
  quotaExceeded?: boolean;
  skippedPrimaryForCooldown?: boolean;
}

export interface PartitionCloudLoadResult {
  status: "found" | "empty" | "error";
  partitions: StoragePartitionRecord[];
  maxUpdatedAtMs: number;
  rawSerializedById: Record<string, string>;
}

export const TAB_SYNC_WRITER_ID = `tab_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;
const STATE_SINGLE_DOC_SAFE_CHARS = 700_000;
const STATE_SINGLE_DOC_SAFE_BYTES = 760_000;
const STATE_MAX_CHUNK_COUNT = 48;

const utf8ByteLength = (str: string): number => {
  try {
    if (typeof TextEncoder !== "undefined") {
      return new TextEncoder().encode(str).length;
    }
  } catch {}
  return str.length * 2;
};

const splitStringIntoSafeChunks = (str: string, maxBytes = 680_000): string[] => {
  if (!str) return [""];
  const chunks: string[] = [];
  let cursor = 0;
  // Estimate conservative char slice then shrink if multibyte UTF-8 exceeds maxBytes
  while (cursor < str.length) {
    let sliceLen = Math.min(maxBytes, str.length - cursor);
    let piece = str.slice(cursor, cursor + sliceLen);
    // Avoid splitting a UTF-16 surrogate pair
    if (cursor + sliceLen < str.length) {
      const lastCode = piece.charCodeAt(piece.length - 1);
      if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
        sliceLen = Math.max(1, sliceLen - 1);
        piece = str.slice(cursor, cursor + sliceLen);
      }
    }
    while (utf8ByteLength(piece) > maxBytes && sliceLen > 1000) {
      sliceLen = Math.floor(sliceLen * 0.85);
      const lastCode = str.charCodeAt(cursor + sliceLen - 1);
      if (lastCode >= 0xd800 && lastCode <= 0xdbff && sliceLen > 1) {
        sliceLen -= 1;
      }
      piece = str.slice(cursor, cursor + sliceLen);
    }
    chunks.push(piece);
    cursor += sliceLen;
  }
  return chunks;
};
// Concurrency protection: deduplicate simultaneous fetchUserProfile calls from signInWithPopup + onAuthStateChanged
const inFlightProfileFetchMap = new Map<string, Promise<void>>();
const recentProfileFetchAt = new Map<string, number>();

const clampString = (val: unknown, maxLen: number): string => {
  if (typeof val !== "string") return "";
  return val.trim().slice(0, maxLen);
};

const sanitizeUserProfileForFirestore = (raw: Record<string, any>): Record<string, any> => {
  const copy: Record<string, any> = { ...raw };
  delete copy.isNotRegistered;
  delete copy._allIds;
  const countNum = Number(copy.loginCount);
  return stripUndefinedDeep({
    ...copy,
    uid: clampString(copy.uid || copy.id, 128),
    id: clampString(copy.id || copy.uid, 128),
    email: clampString(copy.email, 256).toLowerCase(),
    namaLengkap: clampString(copy.namaLengkap, 160),
    profesi: clampString(copy.profesi, 120),
    namaSPPG: clampString(copy.namaSPPG, 160),
    noHp: clampString(copy.noHp, 40),
    peran: copy.peran === "ADMIN" ? "ADMIN" : "USER",
    statusPersetujuan:
      copy.statusPersetujuan === "aktif" || copy.statusPersetujuan === "diblokir"
        ? copy.statusPersetujuan
        : "menunggu",
    mulaiPada: clampString(copy.mulaiPada ?? "", 32),
    berakhirPada: clampString(copy.berakhirPada ?? "", 32),
    keterangan: clampString(copy.keterangan ?? "", 300),
    suspensionMode:
      copy.suspensionMode === "penangguhan" || copy.suspensionMode === "pemblokiran"
        ? copy.suspensionMode
        : undefined,
    kuotaPerangkat:
      copy.kuotaPerangkat !== undefined && Number.isFinite(Number(copy.kuotaPerangkat))
        ? Math.max(0, Math.min(100, Math.floor(Number(copy.kuotaPerangkat))))
        : undefined,
    kontrolAkses:
      copy.kontrolAkses === "standar" ||
      copy.kontrolAkses === "terbatas" ||
      copy.kontrolAkses === "baca_saja" ||
      copy.kontrolAkses === "penuh"
        ? copy.kontrolAkses
        : undefined,
    approvedAt:
      copy.approvedAt !== undefined
        ? clampString(copy.approvedAt === null ? "" : String(copy.approvedAt), 64)
        : undefined,
    revokedAllAt:
      copy.revokedAllAt !== undefined
        ? clampString(copy.revokedAllAt === null ? "" : String(copy.revokedAllAt), 64)
        : undefined,
    sumber: clampString(copy.sumber || "Login Google", 64),
    lastDeviceId: copy.lastDeviceId ? clampString(copy.lastDeviceId, 64) : undefined,
    lastDeviceLabel: copy.lastDeviceLabel ? clampString(copy.lastDeviceLabel, 160) : undefined,
    loginCount: Number.isFinite(countNum) && countNum >= 0 ? Math.min(1000000, Math.floor(countNum)) : 1,
  });
};

const SIBLING_MIGRATABLE_ID_RE = /^(email_acc|sheet_user|custom_user|device_user)_[a-z0-9_]+$/;

export const getEmailAccDocId = (email?: string | null): string => {
  const slug = String(email || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]/g, "_");
  return slug ? `email_acc_${slug}` : "";
};

export const getCandidateSiblingDocIds = (email?: string | null): string[] => {
  const lower = String(email || "").toLowerCase().trim();
  if (!lower) return [];
  const strictSlug = lower.replace(/[^a-z0-9]/g, "_");
  const legacyCustomSlug = lower.replace(/[@.]/g, "_");
  const dashPreservingSlug = lower.replace(/[^a-z0-9_-]/g, "_");
  return Array.from(
    new Set(
      [
        strictSlug ? `email_acc_${strictSlug}` : "",
        strictSlug ? `sheet_user_${strictSlug}` : "",
        legacyCustomSlug ? `custom_user_${legacyCustomSlug}` : "",
        dashPreservingSlug ? `custom_user_${dashPreservingSlug}` : "",
        strictSlug ? `custom_user_${strictSlug}` : "",
        strictSlug ? `device_user_${strictSlug}` : "",
      ].filter((id) => Boolean(id) && /^[a-zA-Z0-9_-]+$/.test(id))
    )
  );
};

const SELF_UPDATE_SAFE_FIELDS = [
  "uid",
  "id",
  "email",
  "namaLengkap",
  "profesi",
  "namaSPPG",
  "noHp",
  "authProvider",
  "emailVerified",
  "sumber",
  "lastDevice",
  "lastDeviceLabel",
  "lastDeviceId",
  "lastDeviceSeenAt",
  "loginCount",
  "updatedAt",
  "loginTerakhir",
];

interface PersistProfileResult {
  ok: boolean;
  via?: "rest" | "sdk";
  error?: string;
}

const persistUserProfileToFirestore = async (
  userId: string,
  profile: Record<string, any>,
  existingFirestoreDoc?: Record<string, any> | null,
  options?: { isCreate?: boolean; firebaseUser?: User | null; migratedFromDocId?: string }
): Promise<PersistProfileResult> => {
  if (!userId || userId === "demo_user_5min") {
    return { ok: false, error: "Invalid user ID" };
  }

  const baseSanitized = sanitizeUserProfileForFirestore({
    ...profile,
    uid: userId,
    id: userId,
  });
  const isMainAdmin = isMainAdminEmail(baseSanitized.email);
  const nowDate = new Date();
  const effectiveMigratedId = clampString(
    options?.migratedFromDocId || profile?.migratedFromDocId || "",
    128
  );
  const hasValidSiblingId = Boolean(
    effectiveMigratedId && SIBLING_MIGRATABLE_ID_RE.test(effectiveMigratedId)
  );

  const buildRestCreatePayload = (safeMode = false): Record<string, any> => {
    const useSiblingMigration =
      !safeMode && hasValidSiblingId && baseSanitized.statusPersetujuan === "aktif";
    if (useSiblingMigration) {
      const payload: Record<string, any> = {
        ...baseSanitized,
        peran: isMainAdmin ? "ADMIN" : baseSanitized.peran === "ADMIN" ? "ADMIN" : "USER",
        statusPersetujuan: "aktif",
        mulaiPada: typeof baseSanitized.mulaiPada === "string" ? baseSanitized.mulaiPada : "",
        berakhirPada: typeof baseSanitized.berakhirPada === "string" ? baseSanitized.berakhirPada : "",
        approvedAt: baseSanitized.approvedAt || nowDate.toISOString(),
        revokedAllAt: "",
        keterangan:
          baseSanitized.keterangan ||
          (isMainAdmin ? "Administrator Utama" : "Akses disetujui (ACC) oleh Admin Odhe Gizi"),
        migratedFromDocId: effectiveMigratedId,
        createdAt: nowDate,
        updatedAt: nowDate,
        loginTerakhir: nowDate,
      };
      return stripUndefinedDeep(payload);
    }

    const createStatus =
      !isMainAdmin && baseSanitized.statusPersetujuan === "menunggu" ? "menunggu" : "aktif";
    const payload: Record<string, any> = {
      ...baseSanitized,
      peran: isMainAdmin ? "ADMIN" : "USER",
      statusPersetujuan: createStatus,
      mulaiPada: "",
      berakhirPada: "",
      approvedAt: createStatus === "aktif" ? baseSanitized.approvedAt || nowDate.toISOString() : "",
      revokedAllAt: "",
      keterangan: isMainAdmin
        ? "Administrator Utama"
        : createStatus === "menunggu"
        ? baseSanitized.keterangan || DEFAULT_WAITING_NOTE
        : "Akses Aktif Otomatis",
      createdAt: nowDate,
      updatedAt: nowDate,
      loginTerakhir: nowDate,
    };
    delete payload.migratedFromDocId;
    return stripUndefinedDeep(payload);
  };

  const buildRestUpdatePayload = (serverDoc: Record<string, any>): { payload: Record<string, any>; maskFields?: string[] } => {
    if (isMainAdmin) {
      return {
        payload: stripUndefinedDeep({
          ...baseSanitized,
          peran: "ADMIN",
          statusPersetujuan: "aktif",
          mulaiPada: "",
          berakhirPada: "",
          revokedAllAt: "",
          updatedAt: nowDate,
          loginTerakhir: nowDate,
        }),
      };
    }
    const safeUpdate: Record<string, any> = stripUndefinedDeep({
      uid: userId,
      id: userId,
      email: baseSanitized.email,
      namaLengkap: baseSanitized.namaLengkap,
      profesi: baseSanitized.profesi,
      namaSPPG: baseSanitized.namaSPPG,
      noHp: baseSanitized.noHp,
      authProvider: baseSanitized.authProvider || "google",
      emailVerified: true,
      sumber: baseSanitized.sumber || "Login Google",
      lastDevice: baseSanitized.lastDevice,
      lastDeviceLabel: baseSanitized.lastDeviceLabel,
      lastDeviceId: baseSanitized.lastDeviceId,
      lastDeviceSeenAt: baseSanitized.lastDeviceSeenAt,
      loginCount: baseSanitized.loginCount,
      updatedAt: nowDate,
      loginTerakhir: nowDate,
    });
    const extraMask: string[] = [];
    const serverStatus = String(serverDoc.statusPersetujuan || "").toLowerCase().trim();
    const canSiblingPromoteUpdate =
      hasValidSiblingId &&
      baseSanitized.statusPersetujuan === "aktif" &&
      (!serverStatus || serverStatus === "menunggu" || serverStatus === "pending");

    if (canSiblingPromoteUpdate) {
      safeUpdate.peran = baseSanitized.peran === "ADMIN" ? "ADMIN" : "USER";
      safeUpdate.statusPersetujuan = "aktif";
      safeUpdate.mulaiPada = typeof baseSanitized.mulaiPada === "string" ? baseSanitized.mulaiPada : "";
      safeUpdate.berakhirPada = typeof baseSanitized.berakhirPada === "string" ? baseSanitized.berakhirPada : "";
      safeUpdate.approvedAt = baseSanitized.approvedAt || nowDate.toISOString();
      safeUpdate.revokedAllAt = "";
      safeUpdate.keterangan =
        typeof baseSanitized.keterangan === "string" && baseSanitized.keterangan.trim()
          ? baseSanitized.keterangan
          : "Akses disetujui (ACC) oleh Admin Odhe Gizi";
      safeUpdate.migratedFromDocId = effectiveMigratedId;
      extraMask.push(
        "peran",
        "statusPersetujuan",
        "mulaiPada",
        "berakhirPada",
        "approvedAt",
        "revokedAllAt",
        "keterangan",
        "migratedFromDocId"
      );
    } else if (!serverDoc.peran) {
      safeUpdate.peran = "USER";
      extraMask.push("peran");
    }
    if (!canSiblingPromoteUpdate && !serverDoc.statusPersetujuan) {
      safeUpdate.peran = serverDoc.peran === "ADMIN" ? "ADMIN" : "USER";
      safeUpdate.statusPersetujuan = "aktif";
      safeUpdate.mulaiPada = typeof serverDoc.mulaiPada === "string" ? serverDoc.mulaiPada : "";
      safeUpdate.berakhirPada = typeof serverDoc.berakhirPada === "string" ? serverDoc.berakhirPada : "";
      safeUpdate.approvedAt = serverDoc.approvedAt || nowDate.toISOString();
      safeUpdate.revokedAllAt = "";
      safeUpdate.keterangan =
        typeof serverDoc.keterangan === "string" && serverDoc.keterangan.trim()
          ? serverDoc.keterangan
          : "Akses Aktif Otomatis";
      extraMask.push(
        "peran",
        "statusPersetujuan",
        "mulaiPada",
        "berakhirPada",
        "approvedAt",
        "revokedAllAt",
        "keterangan"
      );
    }
    return {
      payload: safeUpdate,
      maskFields: [...SELF_UPDATE_SAFE_FIELDS, ...Array.from(new Set(extraMask))],
    };
  };

  // STEP 1: Fast Authenticated Direct Cloud Firestore REST PATCH (completes in ~200ms on Mobile/Incognito & survives tab switch via keepalive)
  let idToken =
    (options?.firebaseUser ? await fetchWithTimeout(options.firebaseUser.getIdToken(false).catch(() => null), 3000, null) : null) ||
    (await getQuickIdToken(3000));
  if (!idToken && (options?.firebaseUser || auth.currentUser)) {
    const fb = options?.firebaseUser || auth.currentUser;
    idToken = fb ? await fetchWithTimeout(fb.getIdToken(true).catch(() => null), 3000, null) : null;
  }

  let confirmedExistingDoc: Record<string, any> | null = existingFirestoreDoc || null;
  let restErrorMsg = "";
  if (idToken) {
    try {
      // If caller did not pass confirmed Firestore doc and did not explicitly specify isCreate, check live server state cleanly
      if (!confirmedExistingDoc && options?.isCreate === undefined) {
        const probe = await firestoreRestGetDoc("users", userId, { idToken, timeoutMs: 3200 }).catch(() => null);
        if (probe && probe.ok && probe.data) {
          confirmedExistingDoc = probe.data;
        }
      }

      const restAttempt = confirmedExistingDoc
        ? buildRestUpdatePayload(confirmedExistingDoc)
        : { payload: buildRestCreatePayload(false), maskFields: undefined };

      let res = await firestoreRestUpsertDoc("users", userId, restAttempt.payload, {
        idToken,
        updateMaskFields: restAttempt.maskFields,
        keepalive: true,
        timeoutMs: 6000,
      });

      if (res.ok) {
        return { ok: true, via: "rest" };
      }

      // If 403 PERMISSION_DENIED or 404, inspect live server state and retry with exact rules-compliant create or masked update
      if (res.permissionDenied || res.status === 404) {
        const liveCheck = await firestoreRestGetDoc("users", userId, { idToken, timeoutMs: 4000 }).catch(() => null);
        if (liveCheck && liveCheck.ok && liveCheck.data) {
          confirmedExistingDoc = liveCheck.data;
          const retryUpd = buildRestUpdatePayload(liveCheck.data);
          res = await firestoreRestUpsertDoc("users", userId, retryUpd.payload, {
            idToken,
            updateMaskFields: retryUpd.maskFields,
            keepalive: true,
            timeoutMs: 6000,
          });
        } else {
          confirmedExistingDoc = null;
          res = await firestoreRestUpsertDoc("users", userId, buildRestCreatePayload(true), {
            idToken,
            keepalive: true,
            timeoutMs: 6000,
          });
        }
        if (res.ok) {
          return { ok: true, via: "rest" };
        }
      }

      restErrorMsg = res.error || `HTTP ${res.status}`;
    } catch (e: any) {
      restErrorMsg = e?.message || String(e);
    }
  }

  // STEP 2: Firestore JS SDK fallback
  const userRef = doc(db, "users", userId);
  const sdkPayload = confirmedExistingDoc
    ? {
        ...buildRestUpdatePayload(confirmedExistingDoc).payload,
        updatedAt: serverTimestamp(),
        loginTerakhir: serverTimestamp(),
      }
    : {
        ...buildRestCreatePayload(false),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        loginTerakhir: serverTimestamp(),
      };

  try {
    await setDoc(userRef, stripUndefinedDeep(sdkPayload), { merge: true });
    reportFirestoreWriteResult(true);
    return { ok: true, via: "sdk" };
  } catch (err: any) {
    const errCode = String(err?.code || "");
    const errMsg = String(err?.message || err || "");

    if (
      errCode === "permission-denied" ||
      errMsg.includes("PERMISSION_DENIED") ||
      errMsg.includes("Missing or insufficient permissions")
    ) {
      try {
        // Re-check live doc existence before falling back so missing docs use full CREATE payload (with peran + statusPersetujuan)
        const liveSnap: any = await fetchWithTimeout(getDoc(userRef), 3500, null).catch(() => null);
        const liveData = liveSnap && liveSnap.exists() ? liveSnap.data() : null;
        const safeSdkFallback = liveData
          ? {
              ...buildRestUpdatePayload(liveData).payload,
              updatedAt: serverTimestamp(),
              loginTerakhir: serverTimestamp(),
            }
          : {
              ...buildRestCreatePayload(true),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
              loginTerakhir: serverTimestamp(),
            };
        await setDoc(userRef, stripUndefinedDeep(safeSdkFallback), { merge: true });
        reportFirestoreWriteResult(true);
        return { ok: true, via: "sdk" };
      } catch (retryErr: any) {
        reportFirestoreWriteResult(false, retryErr);
        handleFirestoreError(
          retryErr,
          options?.isCreate ? OperationType.CREATE : OperationType.WRITE,
          `users/${userId}`
        );
        return { ok: false, error: retryErr?.message || restErrorMsg || "Permission denied" };
      }
    }

    reportFirestoreWriteResult(false, err);

    const isTransient =
      errCode === "unavailable" ||
      errCode === "deadline-exceeded" ||
      errMsg.includes("offline") ||
      errMsg.includes("Could not reach") ||
      errMsg.includes("network");

    if (isTransient) {
      window.setTimeout(async () => {
        const freshToken = await getQuickIdToken(3000);
        if (freshToken) {
          const liveProbe = await firestoreRestGetDoc("users", userId, { idToken: freshToken, timeoutMs: 3500 }).catch(() => null);
          const retryPayload =
            liveProbe && liveProbe.ok && liveProbe.data
              ? buildRestUpdatePayload(liveProbe.data)
              : { payload: buildRestCreatePayload(true), maskFields: undefined };
          const bgRest = await firestoreRestUpsertDoc("users", userId, retryPayload.payload, {
            idToken: freshToken,
            updateMaskFields: retryPayload.maskFields,
            keepalive: true,
          });
          if (bgRest.ok) return;
        }
        setDoc(userRef, stripUndefinedDeep(sdkPayload), { merge: true })
          .then(() => reportFirestoreWriteResult(true))
          .catch((bgErr) => reportFirestoreWriteResult(false, bgErr));
      }, 2500);
    } else {
      handleFirestoreError(
        err,
        options?.isCreate ? OperationType.CREATE : OperationType.WRITE,
        `users/${userId}`
      );
    }
    return { ok: false, error: restErrorMsg || errMsg };
  }
};

const normalizeTimestampForRelay = (val: any): string | null => {
  if (!val) return null;
  if (typeof val === "string") return val;
  if (typeof val?.seconds === "number") return new Date(val.seconds * 1000).toISOString();
  if (typeof val?.toDate === "function") return val.toDate().toISOString();
  return new Date().toISOString();
};

export const syncUserToRealtimeHub = async (
  profileData: Record<string, any> | null,
  attempt = 0
): Promise<boolean> => {
  if (!profileData || !profileData.email) return false;
  try {
    const idToken = await getQuickIdToken(3200);
    if (!idToken) {
      if (attempt < 1) {
        await new Promise((r) => setTimeout(r, 1500));
        return syncUserToRealtimeHub(profileData, attempt + 1);
      }
      return false;
    }
    const payload = {
      ...profileData,
      notifyAdmin: Boolean(profileData.notifyAdmin),
      createdAt: normalizeTimestampForRelay(profileData.createdAt) || new Date().toISOString(),
      loginPertama:
        normalizeTimestampForRelay(profileData.loginPertama) ||
        normalizeTimestampForRelay(profileData.createdAt) ||
        new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      loginTerakhir:
        profileData.loginTerakhir === null
          ? null
          : normalizeTimestampForRelay(profileData.loginTerakhir),
    };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const resp = await fetch("/api/realtime/sync-user", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
      keepalive: true,
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (resp.ok) return true;
    if (resp.status >= 500 && attempt < 1) {
      await new Promise((r) => setTimeout(r, 1800));
      return syncUserToRealtimeHub(profileData, attempt + 1);
    }
    console.warn("Notice pushing user to realtime hub HTTP", resp.status);
    return false;
  } catch (err) {
    if (attempt < 1) {
      await new Promise((r) => setTimeout(r, 1800));
      return syncUserToRealtimeHub(profileData, attempt + 1);
    }
    console.warn("Notice pushing user to realtime hub:", err);
    return false;
  }
};

export const deleteUserFromRealtimeHub = async (uid?: string | null, email?: string | null) => {
  if (!uid && !email) return;
  try {
    const idToken = await getQuickIdToken(1800);
    if (!idToken) return;
    await fetch("/api/realtime/delete-user", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ uid: uid || "", email: email || "" }),
      keepalive: true,
    });
  } catch {}
};

export const fetchUserFromRealtimeHub = async (email: string, uid?: string): Promise<any | null> => {
  try {
    const idToken = await getQuickIdToken(1800);
    if (!idToken) return null;
    const params = new URLSearchParams();
    if (email) params.set("email", email.toLowerCase().trim());
    if (uid) params.set("uid", uid);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const resp = await fetch(`/api/realtime/user?${params.toString()}`, {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${idToken}`,
      },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (resp.ok) {
      const json = await resp.json().catch(() => null);
      if (json?.accessResetAt) {
        updateActiveAccessResetFloor(json.accessResetAt);
      }
      return json?.user || null;
    }
  } catch {}
  return null;
};

const DEMO_DURATION_MS = 5 * 60 * 1000;
const DEMO_UID = "demo_user_5min";
const DEMO_EMAIL = "demo@sispermbg.id";
const DEMO_EXPIRES_KEY = "sisper_demo_expires_at";
export const PENDING_OTP_STORAGE_KEY = "sisper_pending_otp_session";

const PRESERVED_SISPER_KEYS = new Set([
  "sisper_user_profile",
  "sisper_global_app_logo",
  "sisper_global_app_logo_right",
  "sisper_global_app_logo_version",
  "sisper_demo_expires_at",
  "sisper_demo_just_logged_in",
  "sisper_device_id",
  "sisper_device_first_seen",
  "sisper_current_device_info",
]);

export const clearPerUserWorksheetStorage = () => {
  try {
    localStorage.removeItem("simulated_user_email");
    Object.keys(localStorage).forEach((key) => {
      if (PRESERVED_SISPER_KEYS.has(key)) return;
      // Preserve UID-scoped durable vaults, dirty journals/slices & handbook cover layouts across reloads/updates/account switches
      if (
        key.startsWith("sisper_vault_v1_") ||
        key.startsWith("sisper_dirty_journal_v1_") ||
        key.startsWith("sisper_dirty_slice_v1_") ||
        key.startsWith("sisper_handbook_cover_v2_") ||
        key.startsWith("sisper_ikss_dirty_photos_") ||
        key.startsWith("sisper_ikss_tombstones_") ||
        key.startsWith("sisper_ikss_meta_")
      ) {
        return;
      }
      // Always wipe temporary Demo or Guest scoped keys
      if (key.endsWith(`__${DEMO_UID}`) || key.endsWith("__guest")) {
        localStorage.removeItem(key);
        return;
      }
      // Keep other real-UID-scoped local preference keys (isolated per UID by suffix)
      if (key.includes("__")) {
        return;
      }
      if (
        key.startsWith("sisper_") ||
        key.startsWith("kop_") ||
        key.startsWith("sppg_") ||
        key.startsWith("fc_header_") ||
        key.startsWith("nota_") ||
        key.startsWith("logo_")
      ) {
        localStorage.removeItem(key);
      }
    });
    sessionStorage.removeItem("sisper_user_tab_chosen");
  } catch (e) {
    console.warn("Notice clearing per-user worksheet storage:", e);
  }
};

const buildDemoProfile = () => ({
  uid: DEMO_UID,
  email: DEMO_EMAIL,
  namaLengkap: "Pengguna Demo (5 Menit)",
  profesi: "Ahli Gizi (Mode Demo)",
  namaSPPG: "SPPG Demo Perencanaan Gizi",
  noHp: "-",
  peran: "DEMO" as const,
  isDemo: true,
  statusPersetujuan: "aktif" as const,
  berakhirPada: "2099-12-31",
});

export interface OtpDispatchResult {
  ok: boolean;
  deliveryMode: "email" | "preview";
  provider: "resend" | "smtp" | "preview";
  recipientEmail: string;
  verificationToken: string;
  expiresAt: number;
  expiresInSeconds: number;
  message: string;
  emailSubject?: string;
  previewCode?: string;
  smtpWarning?: string | null;
  uid: string;
  namaLengkap: string;
  namaSPPG: string;
}

const AUTH_REDIRECT_GUARD_KEY = "sisper_auth_redirect_once";

export const isEmbeddedInIframe = (): boolean => {
  if (typeof window === "undefined") return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
};

export const isMobileBrowser = (): boolean => {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
};

export const isAndroidDevice = (): boolean => {
  if (typeof navigator === "undefined") return false;
  return /Android/i.test(navigator.userAgent || "");
};

export const isInAppBrowser = (): boolean => {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  // Restricted WebViews / in-app browsers where Google OAuth popups often stall blank white or fail
  return (
    /FBAN|FBAV|FB_IAB|Instagram|Line\/|MicroMessenger|WhatsApp|Telegram|Twitter|Snapchat|TikTok|BytedanceWebview|GSA\/|; wv\)/i.test(
      ua
    ) ||
    (/Android/i.test(ua) && /Version\/\d+\.\d+/i.test(ua) && !/Chrome\/(?!.*wv)/i.test(ua))
  );
};

export const buildOpenInChromeIntentUrl = (): string => {
  if (typeof window === "undefined") return "#";
  try {
    const clean = new URL(window.location.href);
    const hostAndPath = `${clean.host}${clean.pathname}${clean.search}${clean.hash}`;
    const fallback = encodeURIComponent(clean.toString());
    return `intent://${hostAndPath}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${fallback};end`;
  } catch {
    return window.location.href;
  }
};

export const buildNewTabGoogleAuthUrl = (): string => {
  if (typeof window === "undefined") return "#";
  try {
    const url = new URL(window.location.href);
    url.searchParams.set("authRedirect", "1");
    return url.toString();
  } catch {
    return window.location.href;
  }
};

interface AuthContextType {
  user: User | null;
  userProfile: any | null;
  loading: boolean;
  signInWithGoogle: (options?: { forceNewPopup?: boolean }) => Promise<void>;
  signInWithGoogleRedirect: () => Promise<void>;
  cancelPendingGoogleSignIn: () => void;
  signOutUser: () => Promise<void>;
  isCloudActive: boolean;
  tabSyncWriterId: string;
  cloudCommitState: CloudCommitStatusState;
  markCloudCommitPending: (keys?: string[]) => void;
  markCloudCommitLocalFastSaved: (params?: {
    panelLabel?: string;
    partitionCount?: number;
    savedAtMs?: number;
  }) => void;
  markCloudCommitBackupSaved: (params: {
    committedKeys: string[];
    provider: string;
    externalMirrorOk?: boolean;
    quotaExceeded?: boolean;
    error?: string;
    savedAtMs?: number;
  }) => void;
  clearCloudCommitAuthExpired: () => void;
  commitWorkspaceTransaction: (
    entries: Record<string, any>,
    options?: {
      keepalive?: boolean;
      reason?: string;
      forceKeys?: string[];
      idToken?: string | null;
      bypassQuotaCooldown?: boolean;
    }
  ) => Promise<AtomicCommitResult>;
  commitPartitionsTransaction: (
    partitions: StoragePartitionRecord[],
    options?: {
      keepalive?: boolean;
      reason?: string;
      forcePartitionIds?: string[];
      deletedPartitionIds?: string[];
      changedKeys?: string[];
      idToken?: string | null;
      bypassQuotaCooldown?: boolean;
    }
  ) => Promise<AtomicCommitResult>;
  saveStateToCloud: (key: string, data: any, options?: { keepalive?: boolean }) => Promise<boolean>;
  publishSyncMeta: (
    changedKeys: string[],
    options?: { keepalive?: boolean; changedPartitions?: string[] }
  ) => Promise<boolean>;
  loadStateFromCloud: (key: string) => Promise<any | null>;
  loadStateFromCloudDetailed: (
    key: string,
    options?: { idToken?: string | null }
  ) => Promise<{
    status: "found" | "missing" | "error";
    data: any | null;
    updatedAtMs?: number;
    serverUpdateTimeMs?: number;
  }>;
  loadAllPartitionsFromCloud: (options?: {
    idToken?: string | null;
  }) => Promise<PartitionCloudLoadResult>;
  loadSpecificPartitionsFromCloud: (
    partitionIds: string[],
    options?: { idToken?: string | null }
  ) => Promise<StoragePartitionRecord[]>;
  loadAllLegacyStatesFromCloud: (options?: {
    idToken?: string | null;
  }) => Promise<{
    status: "found" | "empty" | "error";
    docs: Array<Record<string, any>>;
    maxUpdatedAtMs: number;
  }>;
  registerUser: (formData: { namaLengkap: string; profesi: string; namaSPPG: string; noHp: string }) => Promise<void>;
  updateOwnProfileDetails: (formData: { namaLengkap: string; profesi: string; namaSPPG: string; noHp: string }) => Promise<void>;
  registerCustomUser: (formData: {
    namaLengkap: string;
    email: string;
    profesi: string;
    namaSPPG: string;
    sandi: string;
  }) => Promise<OtpDispatchResult>;
  resendVerificationCode: (params: {
    email: string;
    namaLengkap?: string;
    namaSPPG?: string;
    uid?: string;
  }) => Promise<OtpDispatchResult>;
  verifyRegistrationCode: (params: {
    email: string;
    code: string;
    verificationToken: string;
    autoLogin?: boolean;
  }) => Promise<any>;
  registerThreeRoles: (data: {
    namaSPPG: string;
    sandi: string;
    roles: Array<{ namaLengkap: string; email: string; noHp: string; profesi: string }>;
  }) => Promise<void>;
  loginWithEmailPassword: (email: string, sandi?: string) => Promise<void>;
  resetUserPassword: (email: string, newSandi: string) => Promise<void>;
  refreshUserProfile: () => Promise<any | null>;
  authError: string | null;
  setAuthError: (error: string | null) => void;
  cloudSyncStatus: "idle" | "syncing" | "synced" | "error";
  cloudSyncError: string | null;
  retryCloudRegistration: () => Promise<boolean>;
  domainAuthInfo: DomainAuthCheckResult;
  recheckDomainAndSignIn: () => Promise<boolean>;
  appCheckStatus: AppCheckAuthStatus;
  recheckAppCheckAndSignIn: (
    siteKey?: string,
    providerType?: AppCheckProviderType
  ) => Promise<{ ok: boolean; requiresReload?: boolean }>;
  simulateAdminLogin: () => void;
  isDemo: boolean;
  demoSecondsLeft: number | null;
  demoNotice: string | null;
  clearDemoNotice: () => void;
  loginDemoAccount: () => void;
  forceCancelLoading: () => void;
  resetStuckSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const isMainAdminEmail = (email?: string | null) => {
  if (!email) return false;
  const lower = email.toLowerCase().trim();
  return lower === "syukriyusuf00@gmail.com";
};

export const isWithinUserAccessWindow = (profile: any): boolean => {
  if (!profile) return false;
  if (profile.isDemo || profile.peran === "DEMO" || profile.uid === "demo_user_5min") {
    return true;
  }
  if (isMainAdminEmail(profile.email)) {
    return true;
  }
  const status = String(profile.statusPersetujuan || "aktif").toLowerCase().trim();
  if (status === "diblokir" || status === "menunggu" || status === "pending") {
    return false;
  }
  const now = new Date();
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
    now.getDate()
  ).padStart(2, "0")}`;
  const mulai = typeof profile.mulaiPada === "string" ? profile.mulaiPada.trim() : "";
  if (mulai && /^\d{4}-\d{2}-\d{2}$/.test(mulai) && todayIso < mulai) {
    return false;
  }
  const berakhir = typeof profile.berakhirPada === "string" ? profile.berakhirPada.trim() : "";
  if (
    berakhir &&
    /^\d{4}-\d{2}-\d{2}$/.test(berakhir) &&
    !isMainAdminEmail(profile.email) &&
    todayIso > berakhir
  ) {
    return false;
  }
  return true;
};

const fetchWithTimeout = <T,>(promise: Promise<T>, timeoutMs: number, defaultValue: T): Promise<T> => {
  return Promise.race([
    promise,
    new Promise<T>((resolve) => setTimeout(() => resolve(defaultValue), timeoutMs))
  ]);
};

const getRecordTimeMs = (val: any): number => {
  if (!val) return 0;
  if (typeof val === "string") {
    const t = new Date(val).getTime();
    return Number.isNaN(t) ? 0 : t;
  }
  if (typeof val?.seconds === "number") return val.seconds * 1000;
  if (typeof val?.toMillis === "function") return val.toMillis();
  return 0;
};

interface ResolvedEmailFirestoreProfile {
  directUidDoc: Record<string, any> | null;
  authoritativeDoc: Record<string, any> | null;
  migratedFromDocId: string;
}

const resolveAuthoritativeEmailFirestoreDocs = async (params: {
  activeUid: string;
  activeEmail: string;
  idToken?: string | null;
  preFetchedUidDoc?: Record<string, any> | null;
  timeoutMs?: number;
}): Promise<ResolvedEmailFirestoreProfile> => {
  const { activeUid, activeEmail, idToken, preFetchedUidDoc, timeoutMs = 2600 } = params;
  const lowerEmail = activeEmail.toLowerCase().trim();
  const siblingIds = getCandidateSiblingDocIds(lowerEmail);
  const emailAccId = getEmailAccDocId(lowerEmail);

  const [uidRestRes, ...siblingRestResults] = await Promise.all([
    preFetchedUidDoc !== undefined
      ? Promise.resolve({ ok: true, data: preFetchedUidDoc } as any)
      : idToken
      ? firestoreRestGetDoc("users", activeUid, { idToken, timeoutMs }).catch(() => null)
      : Promise.resolve(null),
    ...siblingIds.map((sibId) =>
      idToken
        ? firestoreRestGetDoc("users", sibId, { idToken, timeoutMs })
            .then((res) => (res && res.ok && res.data ? { docId: sibId, data: res.data } : null))
            .catch(() => null)
        : Promise.resolve(null)
    ),
  ]);

  let directUidDoc: Record<string, any> | null =
    uidRestRes && uidRestRes.ok && uidRestRes.data ? uidRestRes.data : null;

  if (!directUidDoc && preFetchedUidDoc === undefined) {
    const uidSnap: any = await fetchWithTimeout(getDoc(doc(db, "users", activeUid)), 2200, null).catch(() => null);
    directUidDoc = uidSnap && uidSnap.exists() ? uidSnap.data() : null;
  }

  const validSiblings: Array<{ docId: string; data: Record<string, any> }> = siblingRestResults.filter(
    (entry): entry is { docId: string; data: Record<string, any> } =>
      Boolean(entry?.data && String(entry.data.email || "").toLowerCase().trim() === lowerEmail)
  );

  // If direct email_acc_* exists via SDK cache/server even when REST failed, check getDoc quickly
  if (emailAccId && !validSiblings.some((s) => s.docId === emailAccId)) {
    const accSnap: any = await fetchWithTimeout(getDoc(doc(db, "users", emailAccId)), 1800, null).catch(() => null);
    if (accSnap && accSnap.exists()) {
      const accData = accSnap.data();
      if (accData && String(accData.email || "").toLowerCase().trim() === lowerEmail) {
        validSiblings.unshift({ docId: emailAccId, data: accData });
      }
    }
  }

  const emailAccEntry = validSiblings.find((s) => s.docId === emailAccId) || null;
  const floorMs = getActiveAccessResetFloorMs();

  // Check if Admin explicitly placed email_acc_* in diblokir or returned to menunggu after previous approval
  const uidApprovedMs = getRecordTimeMs(directUidDoc?.approvedAt);
  const uidRevokedMs = getRecordTimeMs(directUidDoc?.revokedAllAt);

  if (emailAccEntry) {
    const accData = emailAccEntry.data;
    const accStatus = String(accData.statusPersetujuan || "menunggu").toLowerCase();
    const accUpdatedMs = getRecordTimeMs(accData.updatedAt);
    const accApprovedMs = getRecordTimeMs(accData.approvedAt);
    if (accStatus === "diblokir" && accUpdatedMs >= uidApprovedMs) {
      return {
        directUidDoc,
        authoritativeDoc: { ...(directUidDoc || {}), ...accData },
        migratedFromDocId: "",
      };
    }
    if (accStatus === "menunggu" && accUpdatedMs > uidApprovedMs && (!directUidDoc || uidApprovedMs < accUpdatedMs)) {
      return {
        directUidDoc,
        authoritativeDoc: { ...(directUidDoc || {}), ...accData },
        migratedFromDocId: "",
      };
    }
    if (accStatus === "aktif" && !requiresReapprovalReset(accData) && (!uidRevokedMs || accApprovedMs > uidRevokedMs)) {
      const accIsNewer = accUpdatedMs > getRecordTimeMs(directUidDoc?.updatedAt);
      const merged = {
        ...(directUidDoc || {}),
        ...accData,
        statusPersetujuan: "aktif",
        approvedAt: accData.approvedAt,
        revokedAllAt: "",
        mulaiPada: typeof accData.mulaiPada === "string" ? accData.mulaiPada : "",
        berakhirPada: typeof accData.berakhirPada === "string" ? accData.berakhirPada : "",
        kuotaPerangkat:
          accData.kuotaPerangkat !== undefined
            ? accData.kuotaPerangkat
            : directUidDoc?.kuotaPerangkat ?? 0,
        kontrolAkses:
          accData.kontrolAkses || directUidDoc?.kontrolAkses || "standar",
        keterangan:
          typeof accData.keterangan === "string"
            ? accData.keterangan
            : directUidDoc?.keterangan || "",
        peran: accData.peran === "ADMIN" ? "ADMIN" : directUidDoc?.peran === "ADMIN" ? "ADMIN" : "USER",
      };
      const needsUidSync =
        !directUidDoc ||
        directUidDoc.statusPersetujuan !== "aktif" ||
        requiresReapprovalReset(directUidDoc) ||
        String(directUidDoc.approvedAt || "") !== String(accData.approvedAt || "") ||
        (accIsNewer &&
          (String(directUidDoc.mulaiPada || "") !== String(merged.mulaiPada || "") ||
            String(directUidDoc.berakhirPada || "") !== String(merged.berakhirPada || "") ||
            Number(directUidDoc.kuotaPerangkat || 0) !== Number(merged.kuotaPerangkat || 0) ||
            String(directUidDoc.kontrolAkses || "standar") !== String(merged.kontrolAkses || "standar")));
      return {
        directUidDoc,
        authoritativeDoc: merged,
        migratedFromDocId:
          needsUidSync && SIBLING_MIGRATABLE_ID_RE.test(emailAccEntry.docId) ? emailAccEntry.docId : "",
      };
    }
  }

  // Otherwise check any other approved sibling doc (sheet_user_*, custom_user_*, device_user_*)
  const approvedSiblings = validSiblings
    .filter((s) => {
      const st = String(s.data.statusPersetujuan || "").toLowerCase();
      if (st !== "aktif") return false;
      if (requiresReapprovalReset(s.data, floorMs)) return false;
      const sibApprovedMs = getRecordTimeMs(s.data.approvedAt);
      if (uidRevokedMs && sibApprovedMs <= uidRevokedMs) return false;
      return true;
    })
    .sort((a, b) => getRecordTimeMs(b.data.approvedAt) - getRecordTimeMs(a.data.approvedAt));

  if (approvedSiblings.length > 0) {
    const winner = approvedSiblings[0];
    const uidStatus = String(directUidDoc?.statusPersetujuan || "menunggu").toLowerCase();
    const uidBlockedNewer =
      uidStatus === "diblokir" &&
      getRecordTimeMs(directUidDoc?.updatedAt) >= getRecordTimeMs(winner.data.approvedAt);
    if (!uidBlockedNewer && (!directUidDoc || uidStatus !== "aktif" || requiresReapprovalReset(directUidDoc))) {
      const merged = {
        ...(directUidDoc || {}),
        ...winner.data,
        statusPersetujuan: "aktif",
        approvedAt: winner.data.approvedAt,
        revokedAllAt: "",
        mulaiPada: typeof winner.data.mulaiPada === "string" ? winner.data.mulaiPada : "",
        berakhirPada: typeof winner.data.berakhirPada === "string" ? winner.data.berakhirPada : "",
        peran: winner.data.peran === "ADMIN" ? "ADMIN" : directUidDoc?.peran === "ADMIN" ? "ADMIN" : "USER",
      };
      return {
        directUidDoc,
        authoritativeDoc: merged,
        migratedFromDocId: SIBLING_MIGRATABLE_ID_RE.test(winner.docId) ? winner.docId : "",
      };
    }
  }

  // Pick directUidDoc if present, otherwise freshest sibling doc (e.g., sheet_user_* waiting/blocked)
  const fallbackSibling =
    validSiblings.sort((a, b) => getRecordTimeMs(b.data.updatedAt) - getRecordTimeMs(a.data.updatedAt))[0] || null;

  return {
    directUidDoc,
    authoritativeDoc: directUidDoc || fallbackSibling?.data || null,
    migratedFromDocId: "",
  };
};

export const DEFAULT_WAITING_NOTE = "Daftar Tunggu - Menunggu ACC Admin Odhe Gizi";

const getDefaultExpirationDate = () => {
  const nextYear = new Date();
  nextYear.setFullYear(nextYear.getFullYear() + 1);
  return `${nextYear.getFullYear()}-${String(nextYear.getMonth() + 1).padStart(2, "0")}-${String(nextYear.getDate()).padStart(2, "0")}`;
};

const safeStorageGet = (key: string): string | null => {
  try {
    return typeof localStorage !== "undefined" ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
};

const safeStorageSet = (key: string, value: string): void => {
  safeWriteStorage(key, value);
};

const safeStorageRemove = (key: string): void => {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(key);
    }
  } catch {}
};

const readCachedUserProfile = (uid: string, email?: string | null): any | null => {
  if (!uid) return null;
  const lowerEmail = (email || "").toLowerCase().trim();
  const raw = safeStorageGet(`offline_user_${uid}`) || safeStorageGet("sisper_user_profile");
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || parsed.isNotRegistered) return null;
    const cachedUid = String(parsed.uid || parsed.id || "").trim();
    const cachedEmail = String(parsed.email || "").toLowerCase().trim();
    if (cachedUid && cachedUid !== uid) return null;
    if (lowerEmail && cachedEmail && cachedEmail !== lowerEmail) return null;
    return {
      ...parsed,
      statusPersetujuan: parsed.statusPersetujuan || "aktif",
      mulaiPada: typeof parsed.mulaiPada === "string" ? parsed.mulaiPada : "",
      berakhirPada: typeof parsed.berakhirPada === "string" ? parsed.berakhirPada : "",
      revokedAllAt: typeof parsed.revokedAllAt === "string" ? parsed.revokedAllAt : "",
    };
  } catch {
    return null;
  }
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(() => {
    const customUid = safeStorageGet("custom_logged_in_uid");
    if (customUid === DEMO_UID) {
      const rawExp = safeStorageGet(DEMO_EXPIRES_KEY);
      if (rawExp && Date.now() < Number(rawExp)) {
        const demoProf = buildDemoProfile();
        return {
          uid: DEMO_UID,
          email: DEMO_EMAIL,
          displayName: demoProf.namaLengkap,
          emailVerified: true,
        } as any;
      }
    }
    return null;
  });

  const [userProfile, setUserProfile] = useState<any | null>(() => {
    const customUid = safeStorageGet("custom_logged_in_uid");
    if (customUid === DEMO_UID) {
      const rawExp = safeStorageGet(DEMO_EXPIRES_KEY);
      if (rawExp && Date.now() < Number(rawExp)) {
        return buildDemoProfile();
      }
    }
    return null;
  });

  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<"idle" | "syncing" | "synced" | "error">("idle");
  const [cloudSyncError, setCloudSyncError] = useState<string | null>(null);
  const [domainAuthInfo, setDomainAuthInfo] = useState<DomainAuthCheckResult>(() => ({
    currentHostname:
      typeof window !== "undefined" ? window.location.hostname.toLowerCase().trim() : "",
    isAuthorized: true,
    authorizedDomains: [],
    checked: false,
    error: null,
  }));
  const [appCheckStatus, setAppCheckStatus] = useState<AppCheckAuthStatus>(() => {
    const info = getConfiguredAppCheckInfo();
    return {
      checked: false,
      appCheckEnforced: false,
      hasSiteKeyConfigured: Boolean(info.siteKey),
      siteKeySource: info.source,
      errorMessage: null,
    };
  });
  const [demoNotice, setDemoNotice] = useState<string | null>(null);
  const [demoSecondsLeft, setDemoSecondsLeft] = useState<number | null>(() => {
    const rawExp = safeStorageGet(DEMO_EXPIRES_KEY);
    if (!rawExp) return null;
    const rem = Math.ceil((Number(rawExp) - Date.now()) / 1000);
    return rem > 0 ? rem : 0;
  });
  const [cloudCommitState, setCloudCommitState] = useState<CloudCommitStatusState>({
    status: "idle",
    lastSavedAtIso: null,
    lastTxRevision: 0,
    lastSyncedKeys: [],
    lastError: null,
  });
  const txRevisionRef = useRef<number>(0);
  const commitTxQueueRef = useRef<Promise<any>>(Promise.resolve());

  const googleSignInPromiseRef = useRef<Promise<void> | null>(null);
  const googleSignInAttemptSeqRef = useRef<number>(0);
  const userProfileRef = useRef<any | null>(userProfile);
  userProfileRef.current = userProfile;
  const deletedByAdminRef = useRef<boolean>(false);

  // Proactively inspect Firebase Authorized Domains & App Check Auth status on the login screen
  useEffect(() => {
    let active = true;
    checkFirebaseAuthorizedDomain(false)
      .then((res) => {
        if (active) setDomainAuthInfo(res);
      })
      .catch(() => {});
    checkFirebaseAuthAppCheckStatus(false)
      .then((res) => {
        if (active) setAppCheckStatus(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const isDemo = Boolean(
    userProfile?.isDemo ||
    userProfile?.peran === "DEMO" ||
    user?.uid === DEMO_UID
  );

  const clearDemoNotice = () => setDemoNotice(null);

  const updateSession = (currentUser: User | null, profile: any | null) => {
    safeStorageRemove("simulated_user_email");
    if (currentUser && profile) {
      const prevLoadedUid = safeStorageGet("sisper_loaded_uid");
      if (prevLoadedUid && prevLoadedUid !== currentUser.uid) {
        clearPerUserWorksheetStorage();
      }
      setUser(currentUser);
      setUserProfile(profile);
      if (currentUser.uid === DEMO_UID) {
        safeStorageSet("custom_logged_in_uid", DEMO_UID);
      } else {
        // Real Firebase Auth session persists natively via onAuthStateChanged
        safeStorageRemove("custom_logged_in_uid");
      }
      try {
        const serialized = JSON.stringify(profile);
        safeStorageSet("sisper_user_profile", serialized);
        if (currentUser.uid !== DEMO_UID) {
          safeStorageSet(`offline_user_${currentUser.uid}`, serialized);
        }
      } catch {}
    } else {
      setUser(null);
      setUserProfile(null);
      safeStorageRemove("custom_logged_in_uid");
      safeStorageRemove("sisper_user_profile");
    }
  };

  const fetchUserProfile = async (currentUser: User, options?: { force?: boolean }) => {
    const uid = currentUser.uid;
    if (!uid) return;

    // Deduplicate concurrent signInWithPopup + onAuthStateChanged calls for the same UID
    const existingPromise = inFlightProfileFetchMap.get(uid);
    if (existingPromise) {
      return fetchWithTimeout(existingPromise, 4500, undefined);
    }
    const lastCompletedAt = recentProfileFetchAt.get(uid) || 0;
    if (!options?.force && Date.now() - lastCompletedAt < 1800) {
      return;
    }

    const runFetch = async () => {
      const lowerEmail = (currentUser.email || "").toLowerCase().trim();
      const isMainAdmin = isMainAdminEmail(lowerEmail);
      const userRef = doc(db, "users", uid);
      const mainAdminPhone = "082271095251";
      const nowIso = new Date().toISOString();
      let idToken = await fetchWithTimeout(
        currentUser.getIdToken(false).catch(() => null),
        3200,
        null
      );
      if (!idToken) {
        idToken = await fetchWithTimeout(
          currentUser.getIdToken(true).catch(() => null),
          3200,
          null
        );
      }

      // Build immediate synchronous device summary (0ms) so Cloud Firestore write NEVER blocks on /api/device/info
      const quickClientInfo = detectClientDeviceInfo();
      const quickDeviceId = getOrCreateDeviceId();
      const quickCompactDev = {
        deviceId: quickDeviceId,
        deviceType: quickClientInfo.deviceType,
        deviceModel: quickClientInfo.deviceModel,
        osName: quickClientInfo.osName,
        browserName: quickClientInfo.browserName,
        ipAddress: "Terdeteksi",
        screenResolution: quickClientInfo.screenResolution,
        timezone: quickClientInfo.timezone,
        lastSeenAt: nowIso,
        isOnline: true,
      };

      if (isMainAdmin) {
        const fallbackAdminProfile = {
          uid,
          id: uid,
          email: lowerEmail || "syukriyusuf00@gmail.com",
          namaLengkap: currentUser.displayName || "LA ODE MUHAMMAD SUKRI YUSUF",
          profesi: "Administrator Utama",
          namaSPPG: "SPPG MUNA BARAT SAWERIGADI ONDOKE",
          noHp: mainAdminPhone,
          peran: "ADMIN" as const,
          statusPersetujuan: "aktif" as const,
          authProvider: "google",
          emailVerified: true,
          mulaiPada: "",
          berakhirPada: "",
          keterangan: "Administrator Utama",
          lastDevice: quickCompactDev,
          lastDeviceLabel: formatDeviceShortLabel(quickCompactDev),
          lastDeviceId: quickDeviceId,
          lastDeviceSeenAt: nowIso,
          updatedAt: nowIso,
          loginTerakhir: nowIso,
        };
        try {
          let existingData: any = null;
          const restRes = idToken
            ? await firestoreRestGetDoc("users", uid, { idToken, timeoutMs: 3000 })
            : null;
          if (restRes && restRes.ok) {
            existingData = restRes.data;
          } else {
            const userSnap: any = await fetchWithTimeout(getDoc(userRef), 3000, null).catch(() => null);
            existingData = userSnap && userSnap.exists() ? userSnap.data() : null;
          }
          const adminFirstLogin =
            normalizeTimestampForRelay(existingData?.loginPertama) ||
            normalizeTimestampForRelay(existingData?.createdAt) ||
            nowIso;
          const mergedAdmin = {
            ...fallbackAdminProfile,
            ...(existingData || {}),
            uid,
            id: uid,
            email: lowerEmail || existingData?.email || "syukriyusuf00@gmail.com",
            peran: "ADMIN" as const,
            statusPersetujuan: "aktif" as const,
            authProvider: "google",
            emailVerified: true,
            mulaiPada: typeof existingData?.mulaiPada === "string" ? existingData.mulaiPada : "",
            berakhirPada: "",
            keterangan:
              typeof existingData?.keterangan === "string" && existingData.keterangan.trim()
                ? existingData.keterangan
                : "Administrator Utama",
            lastDevice: quickCompactDev,
            lastDeviceLabel: formatDeviceShortLabel(quickCompactDev),
            lastDeviceId: quickDeviceId,
            lastDeviceSeenAt: nowIso,
            loginPertama: adminFirstLogin,
            loginCount: (Number(existingData?.loginCount) || 0) + 1,
            updatedAt: nowIso,
            loginTerakhir: nowIso,
          };
          updateSession(currentUser, mergedAdmin);

          // Non-blocking background persistence so Main Admin boot NEVER stalls on slow cloud writes
          persistUserProfileToFirestore(uid, mergedAdmin, existingData, {
            isCreate: !existingData,
            firebaseUser: currentUser,
          })
            .then((persistRes) => {
              setCloudSyncStatus(persistRes.ok ? "synced" : "error");
              setCloudSyncError(persistRes.ok ? null : persistRes.error || null);
            })
            .catch(() => {});

          Promise.all([
            syncUserToRealtimeHub(mergedAdmin),
            syncDeviceToFirestore({
              sessionState: "active",
              userUid: uid,
              userEmail: mergedAdmin.email,
              userName: mergedAdmin.namaLengkap,
              namaSPPG: mergedAdmin.namaSPPG,
              peran: "ADMIN",
              statusPersetujuan: "aktif",
              isOnline: true,
              forceFirestore: true,
            }),
          ]).catch(() => {});
        } catch (err) {
          console.warn("Notice setting up main admin profile:", err);
          updateSession(currentUser, fallbackAdminProfile);
          syncUserToRealtimeHub(fallbackAdminProfile).catch(() => {});
          persistUserProfileToFirestore(uid, fallbackAdminProfile, null, {
            isCreate: true,
            firebaseUser: currentUser,
          })
            .then((persistRes) => {
              setCloudSyncStatus(persistRes.ok ? "synced" : "error");
              setCloudSyncError(persistRes.ok ? null : persistRes.error || null);
            })
            .catch(() => {
              setCloudSyncStatus("error");
            });
        }
        return;
      }

      setCloudSyncStatus("syncing");
      setCloudSyncError(null);

      try {
        // STEP 1 (FAST <300ms): Query authoritative Firestore docs (UID + email_acc_* + sibling docs) & Hub in parallel
        const [resolvedFs, hubUser, adminSettingsRes] = await Promise.all([
          resolveAuthoritativeEmailFirestoreDocs({
            activeUid: uid,
            activeEmail: lowerEmail,
            idToken,
            timeoutMs: 3200,
          }),
          fetchWithTimeout(fetchUserFromRealtimeHub(lowerEmail, uid).catch(() => null), 1800, null),
          idToken
            ? firestoreRestGetDoc("configs", "admin_settings", { idToken, timeoutMs: 2200 }).catch(() => null)
            : Promise.resolve(null),
        ]);

        if (adminSettingsRes && adminSettingsRes.ok && adminSettingsRes.data?.accessResetAt) {
          updateActiveAccessResetFloor(adminSettingsRes.data.accessResetAt);
        }

        const directFirestoreData: any = resolvedFs.directUidDoc;
        const firestoreData: any = resolvedFs.authoritativeDoc;
        const migratedFromSheetDocId = resolvedFs.migratedFromDocId;

        // Pick the freshest authoritative profile between Firestore and Real-Time Hub (preserving post-reset aktif from either)
        let resolvedProfile: any = null;
        if (firestoreData && hubUser) {
          const fsMs = Math.max(getRecordTimeMs(firestoreData.updatedAt), getRecordTimeMs(firestoreData.loginTerakhir));
          const hubMs = Math.max(getRecordTimeMs(hubUser.updatedAt), getRecordTimeMs(hubUser.loginTerakhir));
          const fsApprovedValid =
            firestoreData.statusPersetujuan === "aktif" && !requiresReapprovalReset(firestoreData);
          const hubApprovedValid =
            hubUser.statusPersetujuan === "aktif" && !requiresReapprovalReset(hubUser);
          if (fsApprovedValid && !hubApprovedValid && hubUser.statusPersetujuan === "menunggu") {
            resolvedProfile = { ...hubUser, ...firestoreData };
          } else if (hubApprovedValid && !fsApprovedValid && firestoreData.statusPersetujuan === "menunggu") {
            resolvedProfile = { ...firestoreData, ...hubUser };
          } else {
            resolvedProfile =
              hubMs > fsMs
                ? { ...firestoreData, ...hubUser }
                : { ...hubUser, ...firestoreData };
          }
        } else {
          resolvedProfile = firestoreData || hubUser;
        }

        // Fallback to local offline cache only if both remote sources returned nothing
        if (!resolvedProfile) {
          try {
            const cached = localStorage.getItem(`offline_user_${uid}`);
            if (cached) {
              const parsed = JSON.parse(cached);
              if ((parsed?.email || "").toLowerCase().trim() === lowerEmail && !parsed.isNotRegistered) {
                resolvedProfile = parsed;
              }
            }
          } catch {}
        }

        const isNewTenant = !resolvedProfile;
        const resolvedRole = !isNewTenant && resolvedProfile.peran === "ADMIN" ? "ADMIN" : "USER";
        const rawResolvedStatus = String(resolvedProfile?.statusPersetujuan || "").toLowerCase().trim();
        const resolvedStatus: "aktif" | "menunggu" | "diblokir" =
          rawResolvedStatus === "diblokir"
            ? "diblokir"
            : rawResolvedStatus === "menunggu" || rawResolvedStatus === "pending"
            ? "menunggu"
            : "aktif";
        const resolvedSessionState = resolvedStatus === "aktif" ? ("active" as const) : ("registering" as const);

        const resolvedFirstLogin =
          normalizeTimestampForRelay(resolvedProfile?.loginPertama) ||
          normalizeTimestampForRelay(resolvedProfile?.createdAt) ||
          nowIso;
        const previousLoginCount = Number(resolvedProfile?.loginCount) || 0;
        const resolvedMulaiPada =
          typeof resolvedProfile?.mulaiPada === "string" ? resolvedProfile.mulaiPada.trim() : "";
        const resolvedBerakhirPada =
          typeof resolvedProfile?.berakhirPada === "string" ? resolvedProfile.berakhirPada.trim() : "";
        const resolvedApprovedAt =
          resolvedStatus === "aktif"
            ? typeof resolvedProfile?.approvedAt === "string" && resolvedProfile.approvedAt.trim()
              ? resolvedProfile.approvedAt.trim()
              : nowIso
            : "";
        const resolvedRevokedAllAt =
          typeof resolvedProfile?.revokedAllAt === "string" ? resolvedProfile.revokedAllAt.trim() : "";
        const resolvedKeterangan =
          typeof resolvedProfile?.keterangan === "string" && resolvedProfile.keterangan.trim()
            ? resolvedProfile.keterangan.trim()
            : resolvedRole === "ADMIN"
            ? "Administrator Utama"
            : resolvedStatus === "menunggu"
            ? DEFAULT_WAITING_NOTE
            : "Akses Aktif Otomatis";

        const finalProfile: Record<string, any> = {
          ...(resolvedProfile || {}),
          uid,
          id: uid,
          email: lowerEmail,
          namaLengkap:
            (resolvedProfile?.namaLengkap && String(resolvedProfile.namaLengkap).trim()) ||
            currentUser.displayName ||
            lowerEmail.split("@")[0] ||
            "Pengguna Baru",
          profesi:
            (resolvedProfile?.profesi && String(resolvedProfile.profesi).trim()) ||
            "Ahli Gizi / Pengelola SPPG",
          namaSPPG: typeof resolvedProfile?.namaSPPG === "string" ? resolvedProfile.namaSPPG : "",
          noHp: typeof resolvedProfile?.noHp === "string" ? resolvedProfile.noHp : "",
          peran: resolvedRole,
          statusPersetujuan: resolvedStatus,
          mulaiPada: resolvedMulaiPada,
          berakhirPada: resolvedBerakhirPada,
          approvedAt: resolvedApprovedAt,
          revokedAllAt: resolvedRevokedAllAt,
          keterangan: resolvedKeterangan,
          authProvider: "google",
          emailVerified: true,
          registeredViaSpreadsheet: Boolean(resolvedProfile?.registeredViaSpreadsheet),
          sumber: resolvedProfile?.sumber || "Login Google",
          lastDevice: quickCompactDev,
          lastDeviceLabel: formatDeviceShortLabel(quickCompactDev),
          lastDeviceId: quickDeviceId,
          lastDeviceSeenAt: nowIso,
          loginPertama: resolvedFirstLogin,
          loginCount: previousLoginCount + 1,
          createdAt: resolvedProfile?.createdAt ? normalizeTimestampForRelay(resolvedProfile.createdAt) : nowIso,
          updatedAt: nowIso,
          loginTerakhir: nowIso,
        };
        delete finalProfile.migratedFromDocId;
        delete finalProfile.isNotRegistered;
        delete finalProfile._allIds;

        removeDeletedTenantEmail(lowerEmail);
        updateSession(currentUser, finalProfile);

        // STEP 2 (IMMEDIATE PARALLEL PERSISTENCE — NON-BLOCKING FOR BOOT)
        persistUserProfileToFirestore(uid, finalProfile, directFirestoreData, {
          isCreate: !directFirestoreData,
          firebaseUser: currentUser,
          migratedFromDocId: migratedFromSheetDocId || undefined,
        })
          .then((persistRes) => {
            if (persistRes.ok) {
              setCloudSyncStatus("synced");
              setCloudSyncError(null);
            } else {
              setCloudSyncStatus("error");
              setCloudSyncError(
                persistRes.error || "Koneksi ke database cloud sedang tertunda."
              );
            }
          })
          .catch((persistErr: any) => {
            setCloudSyncStatus("error");
            setCloudSyncError(
              persistErr?.message || "Koneksi ke database cloud sedang tertunda."
            );
          });

        Promise.all([
          syncUserToRealtimeHub({
            ...finalProfile,
            notifyAdmin: false,
          }),
          syncDeviceToFirestore({
            sessionState: resolvedSessionState,
            userUid: uid,
            userEmail: lowerEmail,
            userName: finalProfile.namaLengkap,
            namaSPPG: finalProfile.namaSPPG,
            peran: finalProfile.peran,
            statusPersetujuan: finalProfile.statusPersetujuan,
            isOnline: true,
            forceFirestore: true,
          }),
        ]).catch(() => {});

        if (isNewTenant) {
          try {
            window.dispatchEvent(new CustomEvent("sisper_user_registered", { detail: finalProfile }));
          } catch {}
        }
      } catch (err: any) {
        console.error("Error fetching user profile:", err);
        const fallbackActive = {
          uid,
          id: uid,
          email: lowerEmail,
          namaLengkap: currentUser.displayName || lowerEmail.split("@")[0] || "Pengguna Baru",
          profesi: "Ahli Gizi / Pengelola SPPG",
          namaSPPG: "",
          noHp: "",
          peran: "USER",
          statusPersetujuan: "aktif",
          mulaiPada: "",
          berakhirPada: "",
          approvedAt: nowIso,
          revokedAllAt: "",
          keterangan: "Akses Aktif Otomatis",
          authProvider: "google",
          emailVerified: true,
          sumber: "Login Google",
          lastDevice: quickCompactDev,
          lastDeviceLabel: formatDeviceShortLabel(quickCompactDev),
          lastDeviceId: quickDeviceId,
          lastDeviceSeenAt: nowIso,
          loginPertama: nowIso,
          loginCount: 1,
          createdAt: nowIso,
          updatedAt: nowIso,
          loginTerakhir: nowIso,
        };
        updateSession(currentUser, fallbackActive);
        syncUserToRealtimeHub(fallbackActive).catch(() => {});
        persistUserProfileToFirestore(uid, fallbackActive, null, {
          isCreate: true,
          firebaseUser: currentUser,
        })
          .then((fallbackRes) => {
            setCloudSyncStatus(fallbackRes.ok ? "synced" : "error");
            setCloudSyncError(fallbackRes.ok ? null : fallbackRes.error || err?.message || null);
          })
          .catch(() => {
            setCloudSyncStatus("error");
            setCloudSyncError(err?.message || "Sinkronisasi cloud tertunda.");
          });
      }
    };

    const task = runFetch().finally(() => {
      inFlightProfileFetchMap.delete(uid);
      recentProfileFetchAt.set(uid, Date.now());
    });
    inFlightProfileFetchMap.set(uid, task);
    return task;
  };

  useEffect(() => {
    let active = true;
    let bootSettled = false;

    const settleBoot = () => {
      if (!active || bootSettled) return;
      bootSettled = true;
      setLoading(false);
    };

    // Hard boot watchdog (3.5s): guarantees the app can NEVER remain stuck on "Memuat Sistem GiziSync..."
    // even if IndexedDB is locked, network is offline, or Firebase Auth init stalls in Incognito/Safari/WebView.
    const bootWatchdogTimer = window.setTimeout(() => {
      if (!active || bootSettled) return;
      const existingFbUser = auth.currentUser;
      if (existingFbUser) {
        const cached = readCachedUserProfile(existingFbUser.uid, existingFbUser.email);
        if (cached) {
          updateSession(existingFbUser, cached);
        } else {
          setUser(existingFbUser);
        }
        fetchUserProfile(existingFbUser).catch(() => {});
      }
      settleBoot();
    }, 3500);

    try {
      safeStorageRemove("simulated_user_email");
      const customUid = safeStorageGet("custom_logged_in_uid");

      // Check 5-minute Demo session expiration on startup
      if (customUid === DEMO_UID) {
        const rawExp = safeStorageGet(DEMO_EXPIRES_KEY);
        const expiresAt = rawExp ? Number(rawExp) : 0;
        if (!expiresAt || Date.now() >= expiresAt) {
          safeStorageRemove(DEMO_EXPIRES_KEY);
          safeStorageRemove("custom_logged_in_uid");
          safeStorageRemove("sisper_user_profile");
          clearPerUserWorksheetStorage();
          updateSession(null, null);
          setDemoSecondsLeft(null);
          setDemoNotice("Sesi Masuk Demo 5 menit telah berakhir. Akun Demo telah keluar secara otomatis.");
          settleBoot();
          return () => {
            active = false;
            window.clearTimeout(bootWatchdogTimer);
          };
        }
        const demoProf = buildDemoProfile();
        updateSession({
          uid: DEMO_UID,
          email: DEMO_EMAIL,
          displayName: demoProf.namaLengkap,
          emailVerified: true
        } as any, demoProf);
        setDemoSecondsLeft(Math.max(1, Math.ceil((expiresAt - Date.now()) / 1000)));
        settleBoot();
        return () => {
          active = false;
          window.clearTimeout(bootWatchdogTimer);
        };
      }

      // Clean up any stale non-demo custom_logged_in_uid so Google Firebase Auth handles session cleanly
      if (customUid && customUid !== DEMO_UID) {
        safeStorageRemove("custom_logged_in_uid");
      }
    } catch (initErr) {
      console.warn("Notice initializing local session cache:", initErr);
    }

    let unsubscribe: (() => void) | null = null;
    try {
      unsubscribe = onAuthStateChanged(
        auth,
        async (currentUser) => {
          if (!active) return;
          if (getIsDriveConnecting()) {
            settleBoot();
            return;
          }
          if (safeStorageGet("custom_logged_in_uid") === DEMO_UID) {
            settleBoot();
            return;
          }
          try {
            if (currentUser) {
              try {
                sessionStorage.removeItem(AUTH_REDIRECT_GUARD_KEY);
              } catch {}
              setCloudCommitState((prev) =>
                prev.authExpired
                  ? { ...prev, authExpired: false, lastError: null, status: "idle" }
                  : prev
              );
              // Warm-boot fast path: if valid local cache exists, hydrate immediately (<50ms) and refresh in background
              const cachedProfile = readCachedUserProfile(currentUser.uid, currentUser.email);
              if (cachedProfile) {
                updateSession(currentUser, cachedProfile);
                settleBoot();
                fetchUserProfile(currentUser).catch(() => {});
                return;
              }

              setUser(currentUser);
              await fetchWithTimeout(
                fetchUserProfile(currentUser).catch((err) => {
                  console.warn("Background profile fetch notice:", err);
                }),
                3200,
                undefined
              );
            } else {
              clearDriveSession();
              updateSession(null, null);
            }
          } catch (authCbErr) {
            console.warn("Auth state handler notice:", authCbErr);
          } finally {
            settleBoot();
          }
        },
        (listenerErr) => {
          console.warn("Firebase onAuthStateChanged error notice:", listenerErr);
          settleBoot();
        }
      );
    } catch (subErr) {
      console.warn("Failed attaching onAuthStateChanged:", subErr);
      settleBoot();
    }

    return () => {
      active = false;
      window.clearTimeout(bootWatchdogTimer);
      if (typeof unsubscribe === "function") {
        unsubscribe();
      }
    };
  }, []);

  // Complete Google Sign-In redirect results & support one-shot ?authRedirect=1 when opened in a new top-level tab
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (getIsDriveConnecting()) return;
    if (safeStorageGet("custom_logged_in_uid") === DEMO_UID) return;

    let cancelled = false;
    const embedded = isEmbeddedInIframe();
    let shouldAutoRedirect = false;

    try {
      const url = new URL(window.location.href);
      if (url.searchParams.get("authRedirect") === "1") {
        shouldAutoRedirect = true;
        url.searchParams.delete("authRedirect");
        window.history.replaceState({}, document.title, url.toString());
      }
    } catch {}

    const handleRedirectAuth = async () => {
      try {
        const cred = await getRedirectResult(auth);
        if (cancelled) return;
        if (cred?.user) {
          try {
            sessionStorage.removeItem(AUTH_REDIRECT_GUARD_KEY);
          } catch {}
          setAuthError(null);
          const cached = readCachedUserProfile(cred.user.uid, cred.user.email);
          if (cached) {
            updateSession(cred.user, cached);
            fetchUserProfile(cred.user, { force: true }).catch(() => {});
          } else {
            setUser(cred.user);
            await fetchWithTimeout(
              fetchUserProfile(cred.user, { force: true }).catch(() => {}),
              3500,
              undefined
            );
          }
          return;
        }
      } catch (error: any) {
        if (cancelled) return;
        try {
          sessionStorage.removeItem(AUTH_REDIRECT_GUARD_KEY);
        } catch {}
        const code = error?.code || "";
        const rawMsg = error?.message || String(error);
        if (code === "auth/unauthorized-domain" || rawMsg.includes("unauthorized-domain")) {
          const freshDomainInfo = await checkFirebaseAuthorizedDomain(true).catch(() => null);
          if (freshDomainInfo) {
            setDomainAuthInfo({ ...freshDomainInfo, isAuthorized: false, checked: true });
          } else {
            setDomainAuthInfo((prev) => ({ ...prev, isAuthorized: false, checked: true }));
          }
          setAuthError("UNAUTHORIZED_DOMAIN");
        } else if (code === "auth/network-request-failed" || rawMsg.includes("network-request-failed")) {
          console.warn("Google Sign-In redirect network issue:", code || rawMsg);
          setAuthError("NETWORK_AUTH_ERROR");
        } else if (code === "auth/popup-blocked") {
          setAuthError("IFRAME_BLOCKED");
        } else if (code === "auth/operation-not-allowed") {
          setAuthError(
            "Metode masuk Google belum diaktifkan pada proyek Firebase Authentication. Aktifkan Google di Firebase Console → Authentication → Sign-in method."
          );
        } else if (
          code === "auth/internal-error" ||
          code === "auth/firebase-app-check-token-is-invalid" ||
          rawMsg.toLowerCase().includes("internal-error") ||
          rawMsg.toLowerCase().includes("app check")
        ) {
          const freshAppCheck = await checkFirebaseAuthAppCheckStatus(true).catch(() => null);
          if (freshAppCheck) {
            setAppCheckStatus(freshAppCheck);
          }
          setAuthError(freshAppCheck?.appCheckEnforced ? "APP_CHECK_REQUIRED" : "INTERNAL_AUTH_ERROR");
        } else if (
          code === "auth/missing-initial-state" ||
          code === "auth/web-storage-unsupported" ||
          rawMsg.toLowerCase().includes("missing initial state")
        ) {
          setAuthError("MOBILE_STORAGE_BLOCKED");
        } else if (code === "auth/redirect-cancelled-by-user") {
          setAuthError(
            "Proses login Google dibatalkan. Ketuk kembali tombol Masuk atau buka melalui browser Chrome/Safari utama."
          );
        } else {
          console.warn("Google Sign-In redirect result error:", code || rawMsg);
          setAuthError(rawMsg);
        }
        return;
      }

      if (!shouldAutoRedirect || cancelled) return;

      if (embedded) {
        setAuthError("IFRAME_BLOCKED");
        return;
      }

      try {
        if (sessionStorage.getItem(AUTH_REDIRECT_GUARD_KEY) === "1") {
          return;
        }
      } catch {}

      try {
        if (typeof auth.authStateReady === "function") {
          await fetchWithTimeout(auth.authStateReady(), 2000, undefined);
        }
      } catch {}

      if (cancelled || auth.currentUser) return;

      try {
        sessionStorage.setItem(AUTH_REDIRECT_GUARD_KEY, "1");
        clearDriveSession();
        clearPerUserWorksheetStorage();
        safeStorageRemove(DEMO_EXPIRES_KEY);
        safeStorageRemove("custom_logged_in_uid");
        setDemoNotice(null);
        setAuthError(null);
        await signInWithRedirect(auth, googleAuthProvider);
      } catch (redirectErr: any) {
        try {
          sessionStorage.removeItem(AUTH_REDIRECT_GUARD_KEY);
        } catch {}
        const code = redirectErr?.code || "";
        const rawMsg = redirectErr?.message || String(redirectErr);
        console.warn("Google auto-redirect sign-in error:", code || rawMsg);
        if (code === "auth/network-request-failed" || rawMsg.includes("network-request-failed")) {
          setAuthError("NETWORK_AUTH_ERROR");
        } else if (code === "auth/unauthorized-domain" || rawMsg.includes("unauthorized-domain")) {
          setAuthError("UNAUTHORIZED_DOMAIN");
        } else {
          setAuthError(rawMsg);
        }
      }
    };

    void handleRedirectAuth();
    return () => {
      cancelled = true;
    };
  }, []);

  // Strict 5-minute countdown & auto-logout for Demo accounts
  useEffect(() => {
    if (!isDemo) {
      setDemoSecondsLeft(null);
      return;
    }

    const tick = () => {
      const rawExp = localStorage.getItem(DEMO_EXPIRES_KEY);
      const expiresAt = rawExp ? Number(rawExp) : 0;
      if (!expiresAt || Date.now() >= expiresAt) {
        setDemoSecondsLeft(0);
        setDemoNotice("Waktu akses Demo 5 menit telah berakhir. Anda telah dikeluarkan secara otomatis.");
        signOutUser();
        return;
      }
      setDemoSecondsLeft(Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000)));
    };

    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [isDemo]);

  // Automatic Real-Time Device Registration & Heartbeat (visible immediately in Panel Admin across Mobile & Laptop)
  useEffect(() => {
    const pushDeviceHeartbeat = (online: boolean, opts?: { forceFirestore?: boolean; useBeacon?: boolean }) => {
      const currentUid = userProfile?.uid || user?.uid || null;
      const currentEmail = userProfile?.email || user?.email || null;
      const currentName = userProfile?.namaLengkap || user?.displayName || null;
      const currentSppg = userProfile?.namaSPPG || null;
      const currentRole = isDemo ? "DEMO" : (userProfile?.peran || (currentUid ? "USER" : null));
      const currentStatus = isDemo ? "aktif" : (userProfile?.statusPersetujuan || null);

      const sessionState = isDemo
        ? "demo"
        : currentUid
        ? "active"
        : sessionStorage.getItem(PENDING_OTP_STORAGE_KEY)
        ? "registering"
        : "guest";

      syncDeviceToFirestore({
        sessionState,
        userUid: currentUid,
        userEmail: currentEmail,
        userName: currentName,
        namaSPPG: currentSppg,
        peran: currentRole,
        statusPersetujuan: currentStatus,
        isOnline: online,
        forceFirestore: opts?.forceFirestore,
        useBeacon: opts?.useBeacon,
      }).catch(() => {});
    };

    pushDeviceHeartbeat(true);

    // Lightweight 30s heartbeat to Real-Time Server Relay (Firestore writes are automatically throttled to 5 min / state changes)
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        pushDeviceHeartbeat(true);
      }
    }, 30_000);

    const handleVisibility = () => {
      const isVisible = document.visibilityState === "visible";
      pushDeviceHeartbeat(isVisible, { useBeacon: !isVisible });
    };
    const handleFocus = () => pushDeviceHeartbeat(true);
    const handleOnline = () => pushDeviceHeartbeat(true);
    const handleOffline = () => pushDeviceHeartbeat(false, { useBeacon: true });
    const handlePageHide = () => pushDeviceHeartbeat(false, { useBeacon: true });

    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("focus", handleFocus);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("pagehide", handlePageHide);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("focus", handleFocus);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("pagehide", handlePageHide);
    };
  }, [
    user?.uid,
    user?.email,
    userProfile?.uid,
    userProfile?.email,
    userProfile?.namaLengkap,
    userProfile?.namaSPPG,
    userProfile?.peran,
    userProfile?.statusPersetujuan,
    isDemo,
  ]);

  // Dual-channel real-time synchronization of user profile status, role, and expiration date
  // Listens to BOTH Firestore onSnapshot AND Server SSE Real-Time Hub so Admin ACC unlocks dashboard automatically in <1s
  useEffect(() => {
    const activeUid = userProfile?.uid || user?.uid;
    const activeEmail = (userProfile?.email || user?.email || "").toLowerCase().trim();
    if (!activeUid) return;

    if (
      activeUid === DEMO_UID ||
      userProfile?.isDemo ||
      isMainAdminEmail(activeEmail)
    ) {
      return;
    }

    deletedByAdminRef.current = false;
    let firestoreDocPreviouslyExisted = false;
    let lastSelfHealAt = 0;
    let lastResetPersistAt = 0;
    let lastConfirmedFsMs = 0;

    const persistMandatoryResetIfNeeded = (downgraded: Record<string, any>) => {
      const nowMs = Date.now();
      if (nowMs - lastResetPersistAt < 15_000) return;
      lastResetPersistAt = nowMs;
      const fbUser = auth.currentUser;
      if (fbUser && fbUser.uid === activeUid) {
        persistUserProfileToFirestore(activeUid, downgraded, undefined, {
          isCreate: false,
          firebaseUser: fbUser,
        }).catch(() => {});
      }
      syncUserToRealtimeHub(downgraded).catch(() => {});
      syncDeviceToFirestore({
        sessionState: "registering",
        userUid: activeUid,
        userEmail: activeEmail,
        userName: downgraded.namaLengkap,
        namaSPPG: downgraded.namaSPPG,
        peran: "USER",
        statusPersetujuan: "menunggu",
        isOnline: true,
        forceFirestore: true,
      }).catch(() => {});
    };

    const applyAuthoritativeUpdate = (freshData: Record<string, any>, source: "firestore" | "hub" = "firestore") => {
      if (!freshData) return;
      const incomingMs = Math.max(getRecordTimeMs(freshData.updatedAt), getRecordTimeMs(freshData.loginTerakhir));
      if (source === "firestore") {
        lastConfirmedFsMs = Math.max(lastConfirmedFsMs, incomingMs || Date.now());
      } else if (firestoreDocPreviouslyExisted && lastConfirmedFsMs > 0 && incomingMs > 0 && incomingMs + 1000 < lastConfirmedFsMs) {
        // Never allow an older cold/restarted Hub record to downgrade fresher Cloud Firestore state
        return;
      }
      setUserProfile((prev: any) => {
        const nextRole = freshData.peran === "ADMIN" ? "ADMIN" : (freshData.peran || prev?.peran || "USER");
        const rawStatus = String(freshData.statusPersetujuan ?? prev?.statusPersetujuan ?? "aktif")
          .toLowerCase()
          .trim();
        const nextStatus: "aktif" | "menunggu" | "diblokir" =
          rawStatus === "diblokir"
            ? "diblokir"
            : rawStatus === "menunggu" || rawStatus === "pending"
            ? "menunggu"
            : "aktif";
        const nextKet =
          typeof freshData.keterangan === "string"
            ? freshData.keterangan
            : typeof prev?.keterangan === "string"
            ? prev.keterangan
            : nextRole === "ADMIN"
            ? "Administrator Utama"
            : "Akses Aktif Otomatis";
        const updated: Record<string, any> = {
          ...(prev || {}),
          ...freshData,
          uid: activeUid,
          id: activeUid,
          email: activeEmail || freshData.email || prev?.email || "",
          peran: nextRole,
          statusPersetujuan: nextStatus,
          mulaiPada:
            typeof freshData.mulaiPada === "string"
              ? freshData.mulaiPada
              : typeof prev?.mulaiPada === "string"
              ? prev.mulaiPada
              : "",
          berakhirPada:
            typeof freshData.berakhirPada === "string"
              ? freshData.berakhirPada
              : typeof prev?.berakhirPada === "string"
              ? prev.berakhirPada
              : "",
          approvedAt:
            nextStatus === "aktif"
              ? String(freshData.approvedAt ?? prev?.approvedAt ?? new Date().toISOString()).trim()
              : "",
          revokedAllAt:
            nextStatus === "aktif"
              ? ""
              : String(freshData.revokedAllAt ?? prev?.revokedAllAt ?? "").trim(),
          suspensionMode:
            freshData.suspensionMode !== undefined
              ? freshData.suspensionMode
              : nextStatus === "aktif"
              ? ""
              : prev?.suspensionMode || "",
          kuotaPerangkat:
            freshData.kuotaPerangkat !== undefined
              ? Number(freshData.kuotaPerangkat) || 0
              : prev?.kuotaPerangkat !== undefined
              ? Number(prev.kuotaPerangkat) || 0
              : 0,
          kontrolAkses:
            freshData.kontrolAkses || prev?.kontrolAkses || "standar",
          keterangan: nextKet,
        };
        delete updated.isNotRegistered;
        try {
          localStorage.setItem("sisper_user_profile", JSON.stringify(updated));
          localStorage.setItem(`offline_user_${activeUid}`, JSON.stringify(updated));
        } catch {}
        return updated;
      });
    };

    const runSelfHealMissingDoc = async (fbUser: User) => {
      if (deletedByAdminRef.current) return;
      const nowMs = Date.now();
      if (nowMs - lastSelfHealAt < 9000) return;
      lastSelfHealAt = nowMs;
      const nowHealIso = new Date().toISOString();
      const cached = readCachedUserProfile(activeUid, activeEmail);
      const base = cached || userProfileRef.current || {};
      const healStatus =
        base?.statusPersetujuan === "diblokir" || base?.statusPersetujuan === "menunggu"
          ? base.statusPersetujuan
          : "aktif";
      const healProfile: Record<string, any> = {
        ...base,
        uid: activeUid,
        id: activeUid,
        email: activeEmail,
        namaLengkap:
          base?.namaLengkap ||
          fbUser.displayName ||
          activeEmail.split("@")[0] ||
          "Pengguna Baru",
        profesi: base?.profesi || "Ahli Gizi / Pengelola SPPG",
        namaSPPG: base?.namaSPPG || "",
        noHp: base?.noHp || "",
        peran: base?.peran === "ADMIN" ? "ADMIN" : "USER",
        statusPersetujuan: healStatus,
        mulaiPada: typeof base?.mulaiPada === "string" ? base.mulaiPada : "",
        berakhirPada: typeof base?.berakhirPada === "string" ? base.berakhirPada : "",
        approvedAt: healStatus === "aktif" ? base?.approvedAt || nowHealIso : "",
        revokedAllAt: typeof base?.revokedAllAt === "string" ? base.revokedAllAt : "",
        keterangan:
          typeof base?.keterangan === "string" && base.keterangan.trim()
            ? base.keterangan
            : base?.peran === "ADMIN"
            ? "Administrator Utama"
            : "Akses Aktif Otomatis",
        authProvider: "google",
        emailVerified: true,
        sumber: base?.sumber || "Login Google",
        loginPertama: base?.loginPertama || nowHealIso,
        loginCount: Number(base?.loginCount) || 1,
        updatedAt: nowHealIso,
        loginTerakhir: nowHealIso,
      };
      delete healProfile.migratedFromDocId;
      applyAuthoritativeUpdate(healProfile, "firestore");
      const [fsRes] = await Promise.all([
        persistUserProfileToFirestore(activeUid, healProfile, null, {
          isCreate: true,
          firebaseUser: fbUser,
        }),
        syncUserToRealtimeHub(healProfile),
        syncDeviceToFirestore({
          sessionState: "active",
          userUid: activeUid,
          userEmail: activeEmail,
          userName: healProfile.namaLengkap,
          namaSPPG: healProfile.namaSPPG,
          peran: healProfile.peran,
          statusPersetujuan: "aktif",
          isOnline: true,
          forceFirestore: true,
        }),
      ]);
      if (fsRes.ok) {
        firestoreDocPreviouslyExisted = true;
        setCloudSyncStatus("synced");
        setCloudSyncError(null);
      } else {
        setCloudSyncStatus("error");
        setCloudSyncError(
          fsRes.error || "Koneksi ke database cloud sedang tertunda."
        );
      }
    };

    const promoteFromApprovedEmailAccDoc = (accData: Record<string, any>, sourceDocId: string) => {
      if (!accData || String(accData.email || "").toLowerCase().trim() !== activeEmail) return;
      const liveProfile = userProfileRef.current;
      const st = String(accData.statusPersetujuan || "").toLowerCase();
      if (st === "aktif" && !requiresReapprovalReset(accData)) {
        const promotedPayload: Record<string, any> = {
          ...(liveProfile || {}),
          ...accData,
          uid: activeUid,
          id: activeUid,
          email: activeEmail,
          peran: accData.peran === "ADMIN" ? "ADMIN" : liveProfile?.peran === "ADMIN" ? "ADMIN" : "USER",
          statusPersetujuan: "aktif",
          approvedAt: accData.approvedAt,
          revokedAllAt: "",
          mulaiPada: typeof accData.mulaiPada === "string" ? accData.mulaiPada : "",
          berakhirPada: typeof accData.berakhirPada === "string" ? accData.berakhirPada : "",
          keterangan:
            typeof accData.keterangan === "string"
              ? accData.keterangan
              : "Akses disetujui (ACC) oleh Admin Odhe Gizi",
          migratedFromDocId: sourceDocId,
        };
        applyAuthoritativeUpdate(promotedPayload, "firestore");
        const fbUser = auth.currentUser;
        if (fbUser && fbUser.uid === activeUid && SIBLING_MIGRATABLE_ID_RE.test(sourceDocId)) {
          persistUserProfileToFirestore(activeUid, promotedPayload, undefined, {
            firebaseUser: fbUser,
          }).catch(() => {});
        }
      } else if (st === "diblokir") {
        applyAuthoritativeUpdate({ ...accData, uid: activeUid, id: activeUid, email: activeEmail }, "firestore");
      } else if (
        st === "menunggu" &&
        getRecordTimeMs(accData.updatedAt) > getRecordTimeMs(liveProfile?.approvedAt)
      ) {
        applyAuthoritativeUpdate(
          {
            ...(liveProfile || {}),
            ...accData,
            uid: activeUid,
            id: activeUid,
            email: activeEmail,
            statusPersetujuan: "menunggu",
          },
          "firestore"
        );
      }
    };

    // Channel A: Firestore real-time document listeners (both users/{activeUid} AND canonical users/email_acc_{slug})
    let unsubFirestore: (() => void) | null = null;
    let unsubEmailAccFirestore: (() => void) | null = null;
    try {
      const userRef = doc(db, "users", activeUid);
      unsubFirestore = onSnapshot(
        userRef,
        async (snap) => {
          if (deletedByAdminRef.current) return;
          if (snap.exists()) {
            firestoreDocPreviouslyExisted = true;
            setCloudSyncStatus("synced");
            setCloudSyncError(null);
            applyAuthoritativeUpdate(snap.data(), "firestore");
          } else if (firestoreDocPreviouslyExisted) {
            // Confirm deletion via Direct Firestore REST & Hub before signing out so transport lag never causes false logout
            const restCheck = await firestoreRestGetDoc("users", activeUid, { timeoutMs: 3500 }).catch(() => null);
            if (restCheck && restCheck.ok && restCheck.data) {
              applyAuthoritativeUpdate(restCheck.data, "firestore");
              return;
            }
            const stillInHub = await fetchUserFromRealtimeHub(activeEmail, activeUid).catch(() => null);
            if (!stillInHub) {
              deletedByAdminRef.current = true;
              signOutUser();
              setAuthError("Data akun Anda telah dihapus oleh Administrator. Silakan masuk kembali menggunakan akun email Anda.");
            }
          } else if (
            !deletedByAdminRef.current &&
            !inFlightProfileFetchMap.has(activeUid) &&
            auth.currentUser &&
            auth.currentUser.uid === activeUid &&
            activeEmail
          ) {
            // Self-heal: user is actively signed in with Firebase Auth yet their doc hasn't landed in Firestore
            runSelfHealMissingDoc(auth.currentUser).catch(() => {});
          }
        },
        (err) => {
          console.warn("User profile onSnapshot listener notice:", err);
        }
      );

      const emailAccId = getEmailAccDocId(activeEmail);
      if (emailAccId && emailAccId !== activeUid) {
        unsubEmailAccFirestore = onSnapshot(
          doc(db, "users", emailAccId),
          (accSnap) => {
            if (accSnap.exists()) {
              promoteFromApprovedEmailAccDoc(accSnap.data(), emailAccId);
            }
          },
          () => {}
        );
      }
    } catch (err) {
      console.warn("Could not attach user profile onSnapshot:", err);
    }

    // Channel B: Server SSE Real-Time Hub listener (instant unlock/stop on same host with automatic token refresh reconnect)
    let eventSource: EventSource | null = null;
    let sseDisposed = false;
    let sseReconnectTimer: number | null = null;

    const handleGlobalAccessResetSignal = (resetAtIso?: string) => {
      updateActiveAccessResetFloor(resetAtIso);
      let downgradedToPersist: Record<string, any> | null = null;
      setUserProfile((prev: any) => {
        if (!prev) return prev;
        if (!requiresReapprovalReset(prev)) return prev;
        const downgraded = applyMandatoryReapprovalReset(prev, resetAtIso);
        downgradedToPersist = downgraded;
        try {
          localStorage.setItem("sisper_user_profile", JSON.stringify(downgraded));
          localStorage.setItem(`offline_user_${activeUid}`, JSON.stringify(downgraded));
        } catch {}
        return downgraded;
      });
      if (downgradedToPersist) {
        persistMandatoryResetIfNeeded(downgradedToPersist);
      }
    };

    const connectTenantSse = async (forceRefresh = false) => {
      if (sseDisposed || deletedByAdminRef.current) return;
      let sseToken =
        forceRefresh && auth.currentUser
          ? await fetchWithTimeout(auth.currentUser.getIdToken(true).catch(() => null), 3000, null)
          : await getQuickIdToken(3000);
      if (!sseToken && auth.currentUser) {
        sseToken = await fetchWithTimeout(auth.currentUser.getIdToken(true).catch(() => null), 3000, null);
      }
      if (sseDisposed || !sseToken) return;
      if (eventSource) {
        eventSource.close();
        eventSource = null;
      }
      try {
        const es = new EventSource(`/api/realtime/stream?token=${encodeURIComponent(sseToken)}`);
        eventSource = es;

        es.addEventListener("snapshot", (ev: MessageEvent) => {
          if (deletedByAdminRef.current) return;
          try {
            const parsed = JSON.parse(ev.data);
            if (parsed?.accessResetAt) {
              handleGlobalAccessResetSignal(parsed.accessResetAt);
            }
            if (Array.isArray(parsed?.users)) {
              const match = parsed.users.find(
                (u: any) =>
                  u?.uid === activeUid ||
                  (activeEmail && (u?.email || "").toLowerCase().trim() === activeEmail)
              );
              if (match) {
                applyAuthoritativeUpdate(match, "hub");
              }
            }
          } catch {}
        });

        es.addEventListener("access_reset", (ev: MessageEvent) => {
          try {
            const payload = JSON.parse(ev.data);
            handleGlobalAccessResetSignal(payload?.accessResetAt);
          } catch {}
        });

        es.addEventListener("user_upsert", (ev: MessageEvent) => {
          if (deletedByAdminRef.current) return;
          try {
            const incoming = JSON.parse(ev.data);
            const incomingEmail = (incoming?.email || "").toLowerCase().trim();
            if (incoming?.uid === activeUid || (activeEmail && incomingEmail === activeEmail)) {
              applyAuthoritativeUpdate(incoming, "hub");
            }
          } catch {}
        });

        es.addEventListener("user_delete", (ev: MessageEvent) => {
          try {
            const payload = JSON.parse(ev.data);
            const delEmail = (payload?.email || "").toLowerCase().trim();
            const delUid = payload?.uid || "";
            const removedList: string[] = Array.isArray(payload?.removedUids) ? payload.removedUids : [];
            if (
              delUid === activeUid ||
              removedList.includes(activeUid) ||
              (activeEmail && delEmail === activeEmail)
            ) {
              deletedByAdminRef.current = true;
              signOutUser();
              setAuthError("Data akun Anda telah dihapus oleh Administrator. Silakan masuk kembali menggunakan akun email Anda.");
            }
          } catch {}
        });

        es.onerror = () => {
          if (sseDisposed || deletedByAdminRef.current) return;
          es.close();
          if (eventSource === es) eventSource = null;
          if (sseReconnectTimer !== null) window.clearTimeout(sseReconnectTimer);
          sseReconnectTimer = window.setTimeout(() => {
            if (!sseDisposed && !deletedByAdminRef.current) connectTenantSse(true).catch(() => {});
          }, 8_000);
        };
      } catch {}
    };
    connectTenantSse(false).catch(() => {});

    const handleDeviceRealtimeOverride = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (!detail) return;
      if (detail.deletedByAdmin) {
        const delEm = String(detail.email || "").toLowerCase().trim();
        const delUid = String(detail.uid || "").trim();
        if (delUid === activeUid || (activeEmail && delEm === activeEmail)) {
          deletedByAdminRef.current = true;
          signOutUser();
          setAuthError("Data akun Anda telah dihapus oleh Administrator. Silakan masuk kembali menggunakan akun email Anda.");
        }
        return;
      }
      if (detail.authoritativeUser && !deletedByAdminRef.current) {
        const authU = detail.authoritativeUser;
        const authEm = String(authU.email || "").toLowerCase().trim();
        if (authU.uid === activeUid || (activeEmail && authEm === activeEmail)) {
          applyAuthoritativeUpdate(authU, "hub");
        }
      }
    };
    window.addEventListener("sisper_realtime_user_override", handleDeviceRealtimeOverride);

    // Channel C: Authoritative Cloud Firestore (UID + email_acc_* + sibling docs) + Hub 8-second safety poll
    const pollCloudAndHub = async () => {
      if (document.visibilityState !== "visible" || deletedByAdminRef.current) return;
      try {
        const fbUser = auth.currentUser;
        let idToken =
          fbUser && fbUser.uid === activeUid
            ? await fetchWithTimeout(fbUser.getIdToken(false).catch(() => null), 2800, null)
            : null;
        if (!idToken && fbUser && fbUser.uid === activeUid) {
          idToken = await fetchWithTimeout(fbUser.getIdToken(true).catch(() => null), 2800, null);
        }
        const [resolvedFs, hubUser, adminSettingsRes] = await Promise.all([
          resolveAuthoritativeEmailFirestoreDocs({
            activeUid,
            activeEmail,
            idToken,
            timeoutMs: 3600,
          }),
          fetchUserFromRealtimeHub(activeEmail, activeUid).catch(() => null),
          idToken
            ? firestoreRestGetDoc("configs", "admin_settings", { idToken, timeoutMs: 2200 }).catch(() => null)
            : Promise.resolve(null),
        ]);

        if (adminSettingsRes && adminSettingsRes.ok && adminSettingsRes.data?.accessResetAt) {
          handleGlobalAccessResetSignal(adminSettingsRes.data.accessResetAt);
        }

        if (resolvedFs.authoritativeDoc) {
          if (resolvedFs.directUidDoc) {
            firestoreDocPreviouslyExisted = true;
            setCloudSyncStatus("synced");
            setCloudSyncError(null);
          }
          const mergedAuth = {
            ...resolvedFs.authoritativeDoc,
            uid: activeUid,
            id: activeUid,
            email: activeEmail,
          };
          applyAuthoritativeUpdate(mergedAuth, "firestore");

          if (fbUser && fbUser.uid === activeUid && (!resolvedFs.directUidDoc || resolvedFs.migratedFromDocId)) {
            const persistRes = await persistUserProfileToFirestore(
              activeUid,
              mergedAuth,
              resolvedFs.directUidDoc,
              {
                isCreate: !resolvedFs.directUidDoc,
                firebaseUser: fbUser,
                migratedFromDocId: resolvedFs.migratedFromDocId || undefined,
              }
            ).catch(() => ({ ok: false, error: "Gagal sinkronisasi cloud" }));
            if (persistRes?.ok) {
              firestoreDocPreviouslyExisted = true;
              setCloudSyncStatus("synced");
              setCloudSyncError(null);
            } else if (!resolvedFs.directUidDoc) {
              setCloudSyncStatus("error");
              setCloudSyncError(persistRes?.error || "Koneksi ke database cloud sedang tertunda.");
            }
          }

          if (!hubUser) {
            syncUserToRealtimeHub(mergedAuth).catch(() => {});
          }
          return;
        }

        // If doc is still missing (or initial write failed due to cold token) while user is signed in, self-heal!
        if (
          !deletedByAdminRef.current &&
          !firestoreDocPreviouslyExisted &&
          fbUser &&
          fbUser.uid === activeUid &&
          activeEmail &&
          !resolvedFs.directUidDoc
        ) {
          await runSelfHealMissingDoc(fbUser);
        }

        if (hubUser && !deletedByAdminRef.current) {
          applyAuthoritativeUpdate(hubUser, "hub");
        }
      } catch {}
    };

    const pollTimer = window.setInterval(pollCloudAndHub, 8_000);
    const handleFocusPoll = () => {
      pollCloudAndHub();
    };
    window.addEventListener("focus", handleFocusPoll);

    return () => {
      sseDisposed = true;
      if (sseReconnectTimer !== null) window.clearTimeout(sseReconnectTimer);
      if (unsubFirestore) unsubFirestore();
      if (unsubEmailAccFirestore) unsubEmailAccFirestore();
      if (eventSource) eventSource.close();
      window.clearInterval(pollTimer);
      window.removeEventListener("focus", handleFocusPoll);
      window.removeEventListener("sisper_realtime_user_override", handleDeviceRealtimeOverride);
    };
  }, [userProfile?.uid, user?.uid, user?.email]);

  const simulateAdminLogin = () => {
    setAuthError("Masuk Panel Admin wajib menggunakan autentikasi Google resmi Administrator Utama.");
  };

  const loginDemoAccount = () => {
    setLoading(true);
    clearDriveSession();
    clearPerUserWorksheetStorage();
    localStorage.removeItem("simulated_user_email");
    const expiresAt = Date.now() + DEMO_DURATION_MS;
    safeStorageSet(DEMO_EXPIRES_KEY, String(expiresAt));
    safeStorageSet("sisper_demo_just_logged_in", "true");
    const demoProf = buildDemoProfile();
    updateSession({
      uid: DEMO_UID,
      email: DEMO_EMAIL,
      displayName: demoProf.namaLengkap,
      emailVerified: true
    } as any, demoProf);
    setDemoSecondsLeft(Math.ceil(DEMO_DURATION_MS / 1000));
    setDemoNotice(null);
    setAuthError(null);
    setLoading(false);
  };

  const cancelPendingGoogleSignIn = () => {
    googleSignInAttemptSeqRef.current += 1;
    googleSignInPromiseRef.current = null;
  };

  const signInWithGoogleRedirect = async () => {
    if (isEmbeddedInIframe()) {
      setAuthError("IFRAME_BLOCKED");
      return;
    }
    try {
      clearDriveSession();
      clearPerUserWorksheetStorage();
      safeStorageRemove(DEMO_EXPIRES_KEY);
      safeStorageRemove("custom_logged_in_uid");
      setDemoNotice(null);
      setAuthError(null);
      try {
        sessionStorage.setItem(AUTH_REDIRECT_GUARD_KEY, "1");
      } catch {}
      await signInWithRedirect(auth, googleAuthProvider);
    } catch (error: any) {
      try {
        sessionStorage.removeItem(AUTH_REDIRECT_GUARD_KEY);
      } catch {}
      const code = error?.code || "";
      const rawMsg = error?.message || String(error);
      if (code === "auth/unauthorized-domain" || rawMsg.includes("unauthorized-domain")) {
        setAuthError("UNAUTHORIZED_DOMAIN");
      } else if (code === "auth/network-request-failed" || rawMsg.includes("network-request-failed")) {
        setAuthError("NETWORK_AUTH_ERROR");
      } else if (code === "auth/popup-blocked") {
        setAuthError("IFRAME_BLOCKED");
      } else {
        setAuthError(rawMsg);
      }
    }
  };

  const signInWithGoogle = async (options?: { forceNewPopup?: boolean }) => {
    if (!options?.forceNewPopup && googleSignInPromiseRef.current) {
      return googleSignInPromiseRef.current;
    }

    const attemptId = ++googleSignInAttemptSeqRef.current;

    const runSignIn = async () => {
      try {
        // IMPORTANT: Do NOT set full-screen loading=true before signInWithPopup!
        // Keeping the Login screen mounted with its inline button spinner prevents trapping users
        // on the dark splash loader if the Google popup is blocked, slow, or closed silently on mobile/iframe.
        clearDriveSession();
        clearPerUserWorksheetStorage();
        safeStorageRemove(DEMO_EXPIRES_KEY);
        safeStorageRemove("custom_logged_in_uid");
        setDemoNotice(null);
        setAuthError(null);
        const cred = await signInWithPopup(auth, googleAuthProvider);
        if (attemptId !== googleSignInAttemptSeqRef.current) {
          return;
        }
        if (cred?.user) {
          const cached = readCachedUserProfile(cred.user.uid, cred.user.email);
          if (cached) {
            updateSession(cred.user, cached);
            fetchUserProfile(cred.user, { force: true }).catch(() => {});
          } else {
            setUser(cred.user);
            await fetchWithTimeout(
              fetchUserProfile(cred.user, { force: true }).catch(() => {}),
              3500,
              undefined
            );
          }
        }
      } catch (error: any) {
        if (attemptId !== googleSignInAttemptSeqRef.current) {
          return;
        }
        const code = error?.code || "";
        const rawMsg = error?.message || String(error);
        let friendlyError = rawMsg;
        if (code === "auth/unauthorized-domain" || rawMsg.includes("unauthorized-domain")) {
          console.warn("Google Sign-In unauthorized domain:", rawMsg);
          const freshDomainInfo = await checkFirebaseAuthorizedDomain(true).catch(() => null);
          if (freshDomainInfo) {
            setDomainAuthInfo({
              ...freshDomainInfo,
              isAuthorized: false,
              checked: true,
            });
          } else {
            setDomainAuthInfo((prev) => ({
              ...prev,
              isAuthorized: false,
              checked: true,
            }));
          }
          friendlyError = "UNAUTHORIZED_DOMAIN";
        } else if (code === "auth/operation-not-allowed") {
          console.warn("Google Sign-In provider disabled:", rawMsg);
          friendlyError =
            "Metode masuk Google belum diaktifkan pada proyek Firebase Authentication. Aktifkan Google di Firebase Console → Authentication → Sign-in method.";
        } else if (code === "auth/popup-closed-by-user") {
          // User closed the popup intentionally before completing sign-in; show gentle UI notice without console.error.
          friendlyError =
            "Jendela pemilihan akun Google ditutup sebelum selesai. Silakan klik kembali tombol Masuk dengan Email Google Anda.";
        } else if (code === "auth/cancelled-popup-request") {
          // A newer popup request superseded the previous one or browser cancelled duplicate popup; prompt cleanly without console.error.
          friendlyError =
            "Permintaan jendela login Google sebelumnya dibatalkan. Silakan klik kembali tombol Masuk dengan Email Google Anda.";
        } else if (code === "auth/popup-blocked") {
          if (!isEmbeddedInIframe()) {
            // Outside an iframe, automatically fall back to full-page redirect login
            console.warn("Google Sign-In popup blocked in top-level tab; falling back to redirect.");
            try {
              sessionStorage.setItem(AUTH_REDIRECT_GUARD_KEY, "1");
            } catch {}
            await signInWithRedirect(auth, googleAuthProvider);
            return;
          }
          console.warn("Google Sign-In popup blocked inside embedded iframe:", code || rawMsg);
          friendlyError = "IFRAME_BLOCKED";
        } else if (
          code === "auth/missing-initial-state" ||
          code === "auth/web-storage-unsupported" ||
          rawMsg.toLowerCase().includes("missing initial state")
        ) {
          friendlyError = "MOBILE_STORAGE_BLOCKED";
        } else if (
          rawMsg.toLowerCase().includes("disallowed_useragent") ||
          code === "auth/operation-not-supported-in-this-environment"
        ) {
          friendlyError = "IN_APP_BROWSER_BLOCKED";
        } else if (
          code === "auth/network-request-failed" ||
          rawMsg.includes("network-request-failed")
        ) {
          console.warn("Google Sign-In network issue:", code || rawMsg);
          friendlyError = "NETWORK_AUTH_ERROR";
        } else if (
          code === "auth/internal-error" ||
          code === "auth/firebase-app-check-token-is-invalid" ||
          rawMsg.toLowerCase().includes("internal-error") ||
          rawMsg.toLowerCase().includes("app check")
        ) {
          const freshAppCheck = await checkFirebaseAuthAppCheckStatus(true).catch(() => null);
          if (freshAppCheck) {
            setAppCheckStatus(freshAppCheck);
          }
          if (freshAppCheck?.appCheckEnforced) {
            console.warn("Google Sign-In blocked by Firebase App Check enforcement:", code || rawMsg);
            friendlyError = "APP_CHECK_REQUIRED";
          } else {
            console.warn("Google Sign-In internal-error (browser/network):", code || rawMsg);
            friendlyError = "INTERNAL_AUTH_ERROR";
          }
        } else {
          console.error("Google Sign-In failed:", error);
        }
        setAuthError(friendlyError);
      } finally {
        if (attemptId === googleSignInAttemptSeqRef.current) {
          googleSignInPromiseRef.current = null;
          setLoading(false);
        }
      }
    };

    const promise = runSignIn();
    googleSignInPromiseRef.current = promise;
    return promise;
  };

  const recheckDomainAndSignIn = async (): Promise<boolean> => {
    const fresh = await checkFirebaseAuthorizedDomain(true);
    setDomainAuthInfo(fresh);
    if (fresh.checked && !fresh.isAuthorized) {
      setAuthError("UNAUTHORIZED_DOMAIN");
      return false;
    }
    setAuthError(null);
    await signInWithGoogle({ forceNewPopup: true });
    return true;
  };

  const recheckAppCheckAndSignIn = async (
    siteKey?: string,
    providerType?: AppCheckProviderType
  ): Promise<{ ok: boolean; requiresReload?: boolean }> => {
    if (siteKey !== undefined) {
      const initRes = initOrUpdateFirebaseAppCheck(siteKey, providerType || "v3");
      if (initRes.requiresReload && typeof window !== "undefined") {
        window.location.reload();
        return { ok: false, requiresReload: true };
      }
    }
    const fresh = await checkFirebaseAuthAppCheckStatus(true);
    setAppCheckStatus(fresh);
    if (fresh.appCheckEnforced && !fresh.hasSiteKeyConfigured) {
      setAuthError("APP_CHECK_REQUIRED");
      return { ok: false };
    }
    setAuthError(null);
    await signInWithGoogle({ forceNewPopup: true });
    return { ok: true };
  };

  const forceCancelLoading = () => {
    const existingFbUser = auth.currentUser;
    if (existingFbUser && !userProfile) {
      const cached = readCachedUserProfile(existingFbUser.uid, existingFbUser.email);
      if (cached) {
        updateSession(existingFbUser, cached);
      } else {
        setUser(existingFbUser);
      }
      fetchUserProfile(existingFbUser).catch(() => {});
    }
    setLoading(false);
  };

  const resetStuckSession = async () => {
    try {
      clearDriveSession();
      safeStorageRemove(DEMO_EXPIRES_KEY);
      safeStorageRemove("simulated_user_email");
      safeStorageRemove("custom_logged_in_uid");
      safeStorageRemove("sisper_user_profile");
      clearCloudPayloadCacheForUser();
      inFlightProfileFetchMap.clear();
      recentProfileFetchAt.clear();
      setDemoSecondsLeft(null);
      setAuthError(null);
      txRevisionRef.current = 0;
      setCloudCommitState({
        status: "idle",
        lastSavedAtIso: null,
        lastTxRevision: 0,
        lastSyncedKeys: [],
        lastError: null,
      });
      await fetchWithTimeout(signOut(auth).catch(() => null), 1500, null);
      updateSession(null, null);
      clearPerUserWorksheetStorage();
    } catch {} finally {
      setLoading(false);
    }
  };

  const signOutUser = async () => {
    try {
      clearDriveSession();
      try {
        sessionStorage.removeItem(AUTH_REDIRECT_GUARD_KEY);
      } catch {}
      safeStorageRemove(DEMO_EXPIRES_KEY);
      safeStorageRemove("simulated_user_email");
      safeStorageRemove("custom_logged_in_uid");
      safeStorageRemove("sisper_user_profile");
      clearCloudPayloadCacheForUser();
      inFlightProfileFetchMap.clear();
      recentProfileFetchAt.clear();
      setDemoSecondsLeft(null);
      setAuthError(null);
      txRevisionRef.current = 0;
      setCloudCommitState({
        status: "idle",
        lastSavedAtIso: null,
        lastTxRevision: 0,
        lastSyncedKeys: [],
        lastError: null,
      });
      updateSession(null, null);
      clearPerUserWorksheetStorage();
      await fetchWithTimeout(
        signOut(auth).catch((authErr) => {
          console.warn("Gagal melakukan Firebase auth signout:", authErr);
        }),
        2000,
        null
      );
      syncDeviceToFirestore({
        sessionState: "guest",
        userUid: null,
        userEmail: null,
        userName: null,
        namaSPPG: null,
        peran: null,
        statusPersetujuan: null,
        isOnline: true,
      }).catch(() => {});
    } catch (error) {
      console.error("Sign-out failed:", error);
      throw error;
    } finally {
      setLoading(false);
    }
  };

  const updateOwnProfileDetails = async (formData: {
    namaLengkap: string;
    profesi: string;
    namaSPPG: string;
    noHp: string;
  }) => {
    if (!user) throw new Error("Akun belum masuk.");
    const nowIso = new Date().toISOString();
    const lowerEmail = (user.email || "").toLowerCase().trim();
    const isMainAdmin = isMainAdminEmail(lowerEmail);

    const fbCurr = auth.currentUser || user;
    const liveToken = fbCurr ? await fetchWithTimeout(fbCurr.getIdToken(false).catch(() => null), 3000, null) : null;
    const resolvedServer = await resolveAuthoritativeEmailFirestoreDocs({
      activeUid: user.uid,
      activeEmail: lowerEmail,
      idToken: liveToken,
      timeoutMs: 2800,
    }).catch(() => ({ directUidDoc: null, authoritativeDoc: null, migratedFromDocId: "" }));
    const liveExistingDoc = resolvedServer.directUidDoc;
    const authServerDoc = resolvedServer.authoritativeDoc;

    // Strictly adopt authoritative Admin status/role/dates from Firestore if already set
    const currentRole = isMainAdmin
      ? ("ADMIN" as const)
      : authServerDoc?.peran === "ADMIN" || userProfile?.peran === "ADMIN"
      ? ("ADMIN" as const)
      : ("USER" as const);
    const rawCurrentStatus = String(
      authServerDoc?.statusPersetujuan || userProfile?.statusPersetujuan || "aktif"
    )
      .toLowerCase()
      .trim();
    const currentStatus: "aktif" | "menunggu" | "diblokir" = isMainAdmin
      ? "aktif"
      : rawCurrentStatus === "diblokir"
      ? "diblokir"
      : rawCurrentStatus === "menunggu" || rawCurrentStatus === "pending"
      ? "menunggu"
      : "aktif";

    const devRecord = await buildDeviceRecord({
      sessionState: currentStatus === "aktif" ? "active" : "registering",
      userUid: user.uid,
      userEmail: lowerEmail,
      userName: formData.namaLengkap.trim(),
      namaSPPG: formData.namaSPPG.trim(),
      peran: currentRole,
      statusPersetujuan: currentStatus,
      isOnline: true,
    });
    const compactDev = toCompactDeviceSummary(devRecord);

    const profileData: Record<string, any> = {
      ...(userProfile || {}),
      ...(authServerDoc || {}),
      uid: user.uid,
      id: user.uid,
      email: lowerEmail,
      namaLengkap: formData.namaLengkap.trim(),
      profesi: formData.profesi.trim(),
      namaSPPG: formData.namaSPPG.trim(),
      noHp: formData.noHp.trim(),
      peran: currentRole,
      statusPersetujuan: currentStatus,
      mulaiPada:
        typeof authServerDoc?.mulaiPada === "string"
          ? authServerDoc.mulaiPada
          : typeof userProfile?.mulaiPada === "string"
          ? userProfile.mulaiPada
          : "",
      berakhirPada:
        typeof authServerDoc?.berakhirPada === "string"
          ? authServerDoc.berakhirPada
          : typeof userProfile?.berakhirPada === "string"
          ? userProfile.berakhirPada
          : "",
      approvedAt:
        currentStatus === "aktif"
          ? String(authServerDoc?.approvedAt || userProfile?.approvedAt || nowIso)
          : "",
      revokedAllAt:
        currentStatus === "aktif"
          ? ""
          : String(authServerDoc?.revokedAllAt || userProfile?.revokedAllAt || ""),
      suspensionMode:
        authServerDoc?.suspensionMode ?? userProfile?.suspensionMode ?? "",
      kuotaPerangkat:
        authServerDoc?.kuotaPerangkat ?? userProfile?.kuotaPerangkat ?? 0,
      kontrolAkses:
        authServerDoc?.kontrolAkses || userProfile?.kontrolAkses || "standar",
      keterangan:
        typeof authServerDoc?.keterangan === "string" && authServerDoc.keterangan.trim()
          ? authServerDoc.keterangan
          : typeof userProfile?.keterangan === "string" && userProfile.keterangan.trim()
          ? userProfile.keterangan
          : currentRole === "ADMIN"
          ? "Administrator Utama"
          : "Akses Aktif Otomatis",
      authProvider: "google",
      emailVerified: true,
      lastDevice: compactDev,
      lastDeviceLabel: formatDeviceShortLabel(compactDev),
      lastDeviceId: devRecord.deviceId,
      lastDeviceSeenAt: nowIso,
      loginPertama: userProfile?.loginPertama
        ? normalizeTimestampForRelay(userProfile.loginPertama)
        : userProfile?.createdAt
        ? normalizeTimestampForRelay(userProfile.createdAt)
        : nowIso,
      loginCount: Number(userProfile?.loginCount || authServerDoc?.loginCount) || 1,
      createdAt: userProfile?.createdAt ? normalizeTimestampForRelay(userProfile.createdAt) : nowIso,
      updatedAt: nowIso,
      loginTerakhir: nowIso,
    };
    delete profileData.migratedFromDocId;
    delete profileData.isNotRegistered;

    updateSession(user, profileData);

    const persistPromise = persistUserProfileToFirestore(user.uid, profileData, liveExistingDoc, {
      isCreate: !liveExistingDoc,
      firebaseUser: fbCurr,
    });

    const [hubOk, , persistRes] = await Promise.all([
      syncUserToRealtimeHub({
        ...profileData,
        notifyAdmin: false,
      }),
      syncDeviceToFirestore({
        sessionState: currentStatus === "aktif" ? "active" : "registering",
        userUid: user.uid,
        userEmail: lowerEmail,
        userName: profileData.namaLengkap,
        namaSPPG: profileData.namaSPPG,
        peran: profileData.peran,
        statusPersetujuan: profileData.statusPersetujuan,
        isOnline: true,
        forceFirestore: true,
      }),
      fetchWithTimeout(persistPromise, 6500, { ok: false, error: "Timeout" }),
    ]);

    if (persistRes && persistRes.ok) {
      setCloudSyncStatus("synced");
      setCloudSyncError(null);
    } else if (!hubOk) {
      setCloudSyncStatus("error");
      setCloudSyncError(
        persistRes?.error || "Gagal mengirim data ke Panel Admin Cloud. Periksa koneksi internet Anda lalu coba lagi."
      );
      throw new Error(
        persistRes?.error || "Gagal mengirim data ke server Panel Admin. Pastikan koneksi internet stabil dan coba lagi."
      );
    } else {
      setCloudSyncStatus("error");
      setCloudSyncError(
        persistRes?.error || "Tercatat di Relay Server, sinkronisasi Firestore Cloud sedang tertunda."
      );
    }
  };

  const registerUser = updateOwnProfileDetails;

const removeDeletedTenantEmail = (email: string) => {
  if (!email) return;
  const clean = email.toLowerCase().trim();
  try {
    const raw = localStorage.getItem("deleted_tenant_emails");
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const filtered = parsed.filter((e) => String(e).toLowerCase().trim() !== clean);
      safeStorageSet("deleted_tenant_emails", JSON.stringify(filtered));
    } else if (parsed && typeof parsed === "object") {
      if (clean in parsed) {
        delete parsed[clean];
        safeStorageSet("deleted_tenant_emails", JSON.stringify(parsed));
      }
    }
  } catch {}
};

  const registerThreeRoles = async (data: {
    namaSPPG: string;
    sandi: string;
    roles: Array<{ namaLengkap: string; email: string; noHp: string; profesi: string }>;
  }) => {
    try {
      if (data.sandi && data.sandi.length < 6) {
        throw new Error("Kata sandi minimal 6 karakter demi keamanan akun Anda.");
      }
      const nowIso = new Date().toISOString();
      const promises = data.roles.map(async (r) => {
        const lowerEmail = r.email.toLowerCase().trim();
        removeDeletedTenantEmail(lowerEmail);
        const customUid = `custom_user_${lowerEmail.replace(/[^a-z0-9_-]/g, "_")}`;
        const userRef = doc(db, "users", customUid);
        
        const profileData = {
          uid: customUid,
          email: lowerEmail,
          namaLengkap: r.namaLengkap,
          profesi: r.profesi,
          namaSPPG: data.namaSPPG,
          noHp: r.noHp,
          sandi: data.sandi,
          peran: "USER" as const,
          statusPersetujuan: "aktif" as const,
          mulaiPada: "",
          berakhirPada: "",
          createdAt: nowIso,
          updatedAt: nowIso,
          loginTerakhir: null
        };

        // Always save locally immediately for instant responsiveness
        safeStorageSet(`offline_user_${customUid}`, JSON.stringify(profileData));
        await syncUserToRealtimeHub(profileData);

        try {
          await fetchWithTimeout(
            setDoc(userRef, profileData, { merge: true }).then(() => reportFirestoreWriteResult(true)),
            3500,
            null
          );
        } catch (dbErr: any) {
          reportFirestoreWriteResult(false, dbErr);
          console.warn(`Peringatan setDoc untuk ${r.profesi}:`, dbErr);
        }

        try {
          window.dispatchEvent(new CustomEvent("sisper_user_registered", { detail: profileData }));
        } catch (e) {}
      });

      await Promise.all(promises);
    } catch (error) {
      console.error("Gagal mendaftarkan multi peran:", error);
      throw error;
    }
  };

  const dispatchVerificationEmail = async (params: {
    email: string;
    namaLengkap?: string;
    namaSPPG?: string;
    uid?: string;
  }): Promise<OtpDispatchResult> => {
    const lowerEmail = params.email.toLowerCase().trim();
    const customUid = params.uid || `custom_user_${lowerEmail.replace(/[^a-z0-9_-]/g, "_")}`;

    const resp = await fetch("/api/auth/send-verification-code", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: lowerEmail,
        namaLengkap: params.namaLengkap || "",
        namaSPPG: params.namaSPPG || "",
        uid: customUid,
      }),
    });

    const json = await resp.json().catch(() => ({}));
    if (!resp.ok || !json?.ok) {
      throw new Error(json?.error || "Gagal mengirim email kode verifikasi. Silakan coba lagi.");
    }

    const result: OtpDispatchResult = {
      ok: true,
      deliveryMode: json.deliveryMode === "email" ? "email" : "preview",
      provider: json.provider || "preview",
      recipientEmail: json.recipientEmail || lowerEmail,
      verificationToken: json.verificationToken,
      expiresAt: json.expiresAt,
      expiresInSeconds: json.expiresInSeconds || 600,
      message: json.message || `Kode verifikasi 6 digit telah dikirim ke ${lowerEmail}.`,
      emailSubject: json.emailSubject,
      previewCode: json.previewCode,
      smtpWarning: json.smtpWarning || null,
      uid: customUid,
      namaLengkap: params.namaLengkap || "",
      namaSPPG: params.namaSPPG || "",
    };

    try {
      sessionStorage.setItem(PENDING_OTP_STORAGE_KEY, JSON.stringify(result));
    } catch {}

    return result;
  };

  const resendVerificationCode = async (params: {
    email: string;
    namaLengkap?: string;
    namaSPPG?: string;
    uid?: string;
  }): Promise<OtpDispatchResult> => {
    setAuthError(null);
    return dispatchVerificationEmail(params);
  };

  const registerCustomUser = async (formData: {
    namaLengkap: string;
    email: string;
    profesi: string;
    namaSPPG: string;
    sandi: string;
  }): Promise<OtpDispatchResult> => {
    setAuthError(null);
    try {
      const lowerEmail = formData.email.toLowerCase().trim();
      const isAdminEmail = isMainAdminEmail(lowerEmail);

      if (!isAdminEmail && formData.sandi && formData.sandi.length < 6) {
        throw new Error("Kata sandi minimal 6 karakter demi keamanan akun Anda.");
      }

      const customUid = isAdminEmail
        ? "admin_syukriyusuf00"
        : `custom_user_${lowerEmail.replace(/[^a-z0-9_-]/g, "_")}`;

      const userRef = doc(db, "users", customUid);

      // 1. Duplicate check in remote Firestore (6000ms timeout)
      let existingRemoteData: any = null;
      if (!isAdminEmail) {
        try {
          const userSnap: any = await fetchWithTimeout(getDoc(userRef), 6000, null);
          if (userSnap && userSnap.exists()) {
            existingRemoteData = userSnap.data();
          }
        } catch (checkErr) {
          console.warn("Pemeriksaan Firestore pengguna ganda notice:", checkErr);
        }
      }

      if (existingRemoteData) {
        if (existingRemoteData.statusPersetujuan === "aktif") {
          throw new Error(`Email "${lowerEmail}" sudah terdaftar dan aktif di sistem. Silakan langsung masuk.`);
        }
        if (existingRemoteData.statusPersetujuan === "diblokir") {
          throw new Error(`Akun dengan email "${lowerEmail}" saat ini diblokir oleh Administrator.`);
        }
        // If still waiting OTP verification, allow refreshing registration details and resending OTP code
      }

      // 2. Purge deleted-email marker & stale local cache
      removeDeletedTenantEmail(lowerEmail);
      localStorage.removeItem(`offline_user_${customUid}`);
      localStorage.removeItem(`offline_user_custom_user_${lowerEmail.replace(/[@.]/g, "_")}`);

      // 3. Detect current device automatically so Panel Admin reads it immediately upon registration
      const deviceRecord = await buildDeviceRecord({
        sessionState: "registering",
        userUid: customUid,
        userEmail: isAdminEmail ? "syukriyusuf00@gmail.com" : lowerEmail,
        userName: isAdminEmail ? "LA ODE MUHAMMAD SUKRI YUSUF" : formData.namaLengkap,
        namaSPPG: isAdminEmail ? "SPPG MUNA BARAT SAWERIGADI ONDOKE" : formData.namaSPPG,
        peran: isAdminEmail ? "ADMIN" : "USER",
        statusPersetujuan: "aktif",
        isOnline: true,
      });
      const compactDevice = toCompactDeviceSummary(deviceRecord);

      const nowIso = new Date().toISOString();
      const nextYear = new Date();
      nextYear.setFullYear(nextYear.getFullYear() + 1);
      const defaultExpDate = `${nextYear.getFullYear()}-${String(nextYear.getMonth() + 1).padStart(2, "0")}-${String(nextYear.getDate()).padStart(2, "0")}`;

      const profileData = {
        uid: customUid,
        email: isAdminEmail ? "syukriyusuf00@gmail.com" : lowerEmail,
        namaLengkap: isAdminEmail ? "LA ODE MUHAMMAD SUKRI YUSUF" : formData.namaLengkap.trim(),
        profesi: isAdminEmail ? "AHLI GIZI" : formData.profesi.trim(),
        namaSPPG: isAdminEmail ? "SPPG MUNA BARAT SAWERIGADI ONDOKE" : formData.namaSPPG.trim(),
        sandi: isAdminEmail ? "Syukri@123" : formData.sandi,
        peran: isAdminEmail ? ("ADMIN" as const) : ("USER" as const),
        statusPersetujuan: "aktif" as const,
        emailVerified: isAdminEmail,
        verificationStatus: isAdminEmail ? ("verified" as const) : ("pending_otp" as const),
        mulaiPada: "",
        berakhirPada: isAdminEmail ? "2035-12-31" : "",
        lastDevice: compactDevice,
        lastDeviceLabel: formatDeviceShortLabel(compactDevice),
        lastDeviceId: deviceRecord.deviceId,
        lastDeviceSeenAt: nowIso,
        createdAt: existingRemoteData?.createdAt || nowIso,
        updatedAt: nowIso,
        loginTerakhir: null,
      };

      // 4. Store locally, push immediately to Real-Time Hub, and persist to Firestore
      safeStorageSet(`offline_user_${customUid}`, JSON.stringify(profileData));
      await syncUserToRealtimeHub(profileData);

      try {
        await fetchWithTimeout(
          setDoc(userRef, profileData, { merge: true }).then(() => reportFirestoreWriteResult(true)),
          3500,
          null
        );
      } catch (dbErr) {
        reportFirestoreWriteResult(false, dbErr);
        console.warn("Operasi setDoc Firestore di latar belakang tertunda:", dbErr);
      }

      // 5. Sync device presence automatically to Real-Time Hub & Firestore /devices
      await syncDeviceToFirestore({
        sessionState: "registering",
        userUid: customUid,
        userEmail: profileData.email,
        userName: profileData.namaLengkap,
        namaSPPG: profileData.namaSPPG,
        peran: profileData.peran,
        statusPersetujuan: profileData.statusPersetujuan,
        isOnline: true,
        forceFirestore: true,
      });

      try {
        window.dispatchEvent(new CustomEvent("sisper_user_registered", { detail: profileData }));
      } catch {}

      // 6. Automatically send 6-digit verification code email via server endpoint
      const otpResult = await dispatchVerificationEmail({
        email: profileData.email,
        namaLengkap: profileData.namaLengkap,
        namaSPPG: profileData.namaSPPG,
        uid: customUid,
      });

      return otpResult;
    } catch (error: any) {
      console.error("Gagal melakukan registrasi:", error);
      setAuthError(error?.message || String(error));
      throw error;
    }
  };

  const verifyRegistrationCode = async (params: {
    email: string;
    code: string;
    verificationToken: string;
    autoLogin?: boolean;
  }): Promise<any> => {
    setAuthError(null);
    const lowerEmail = params.email.toLowerCase().trim();
    const cleanCode = params.code.replace(/\D/g, "").trim();

    if (!/^\d{6}$/.test(cleanCode)) {
      throw new Error("Masukkan 6 digit angka kode verifikasi yang dikirim ke email Anda.");
    }

    const resp = await fetch("/api/auth/verify-code", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: lowerEmail,
        code: cleanCode,
        verificationToken: params.verificationToken,
      }),
    });

    const json = await resp.json().catch(() => ({}));
    if (!resp.ok || !json?.verified) {
      throw new Error(json?.error || "Kode verifikasi tidak valid. Silakan periksa kembali kode Anda.");
    }

    const customUid = isMainAdminEmail(lowerEmail)
      ? "admin_syukriyusuf00"
      : (json.uid || `custom_user_${lowerEmail.replace(/[@.]/g, "_")}`);
    const userRef = doc(db, "users", customUid);

    let existingProfile: any = null;
    try {
      const localRaw = localStorage.getItem(`offline_user_${customUid}`);
      if (localRaw) existingProfile = JSON.parse(localRaw);
    } catch {}

    try {
      const snap: any = await fetchWithTimeout(getDoc(userRef), 5000, null);
      if (snap && snap.exists()) {
        existingProfile = { ...existingProfile, ...snap.data() };
      }
    } catch {}

    const nowIso = new Date().toISOString();
    const nextYear = new Date();
    nextYear.setFullYear(nextYear.getFullYear() + 1);
    const defaultExpDate = `${nextYear.getFullYear()}-${String(nextYear.getMonth() + 1).padStart(2, "0")}-${String(nextYear.getDate()).padStart(2, "0")}`;

    const deviceRecord = await buildDeviceRecord({
      sessionState: "active",
      userUid: customUid,
      userEmail: lowerEmail,
      userName: existingProfile?.namaLengkap || lowerEmail.split("@")[0],
      namaSPPG: existingProfile?.namaSPPG || "",
      peran: isMainAdminEmail(lowerEmail) ? "ADMIN" : (existingProfile?.peran || "USER"),
      statusPersetujuan: "aktif",
      isOnline: true,
    });
    const compactDevice = toCompactDeviceSummary(deviceRecord);

    const activatedProfile = {
      ...(existingProfile || {}),
      uid: customUid,
      email: lowerEmail,
      namaLengkap: existingProfile?.namaLengkap || lowerEmail.split("@")[0],
      profesi: existingProfile?.profesi || "Ahli Gizi",
      namaSPPG: existingProfile?.namaSPPG || "",
      peran: isMainAdminEmail(lowerEmail) ? ("ADMIN" as const) : (existingProfile?.peran || ("USER" as const)),
      statusPersetujuan: "aktif" as const,
      emailVerified: true,
      verificationStatus: "verified" as const,
      emailVerifiedAt: nowIso,
      activatedBy: "email_otp",
      berakhirPada: existingProfile?.berakhirPada || defaultExpDate,
      lastDevice: compactDevice,
      lastDeviceLabel: formatDeviceShortLabel(compactDevice),
      lastDeviceId: deviceRecord.deviceId,
      lastDeviceSeenAt: nowIso,
      updatedAt: nowIso,
      loginTerakhir: nowIso,
    };

    // 1. Broadcast activation immediately to Real-Time Hub AND persist to Firestore
    await syncUserToRealtimeHub(activatedProfile);

    try {
      await fetchWithTimeout(
        setDoc(
          userRef,
          {
            ...activatedProfile,
            loginTerakhir: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        ).then(() => reportFirestoreWriteResult(true)),
        3500,
        null
      );
    } catch (dbErr) {
      reportFirestoreWriteResult(false, dbErr);
      console.warn("Notice updating verified activation to Firestore:", dbErr);
    }

    // 2. Persist locally & clear pending OTP session
    safeStorageSet(`offline_user_${customUid}`, JSON.stringify(activatedProfile));
    try {
      sessionStorage.removeItem(PENDING_OTP_STORAGE_KEY);
    } catch {}

    // 3. Notify AdminPanel listeners immediately
    try {
      window.dispatchEvent(new CustomEvent("sisper_user_registered", { detail: activatedProfile }));
    } catch {}

    // 4. Sync active device presence immediately to Real-Time Hub & Firestore /devices
    await syncDeviceToFirestore({
      sessionState: "active",
      userUid: customUid,
      userEmail: lowerEmail,
      userName: activatedProfile.namaLengkap,
      namaSPPG: activatedProfile.namaSPPG,
      peran: activatedProfile.peran,
      statusPersetujuan: "aktif",
      isOnline: true,
      forceFirestore: true,
    });

    // 5. Auto-login into fresh empty workspace so account is immediately active & usable
    if (params.autoLogin !== false) {
      clearPerUserWorksheetStorage();
      updateSession(
        {
          uid: customUid,
          email: lowerEmail,
          displayName: activatedProfile.namaLengkap,
          emailVerified: true,
        } as any,
        activatedProfile
      );
    }

    return activatedProfile;
  };

  const loginWithEmailPassword = async (email: string, sandi?: string) => {
    setLoading(true);
    setAuthError(null);
    try {
      const lowerEmail = email.toLowerCase().trim();
      const targetCustomUid = isMainAdminEmail(lowerEmail)
        ? "admin_syukriyusuf00"
        : `custom_user_${lowerEmail.replace(/[@.]/g, "_")}`;
      const previousUid = localStorage.getItem("custom_logged_in_uid") || localStorage.getItem("sisper_loaded_uid");
      if (previousUid !== targetCustomUid) {
        clearPerUserWorksheetStorage();
      }
      
      // Main Admin MUST sign in via verified Google Firebase Auth (no local passwordless bypass)
      if (isMainAdminEmail(lowerEmail)) {
        throw new Error("Akun Administrator Utama wajib masuk menggunakan tombol 'Masuk dengan Email Google Anda' (syukriyusuf00@gmail.com).");
      }

      const customUid = `custom_user_${lowerEmail.replace(/[@.]/g, "_")}`;
      const userRef = doc(db, "users", customUid);
      
      let data: any = null;

      // 1. Check local cache first for instant login unless email is in deleted_tenant_emails
      let isDeletedLocally = false;
      try {
        const raw = localStorage.getItem("deleted_tenant_emails");
        if (raw) {
          const deletedList: string[] = JSON.parse(raw);
          if (deletedList.map(e => e.toLowerCase().trim()).includes(lowerEmail)) {
            isDeletedLocally = true;
          }
        }
      } catch (e) {}

      if (isDeletedLocally) {
        localStorage.removeItem(`offline_user_${customUid}`);
        localStorage.removeItem(`offline_user_custom_user_${lowerEmail.replace(/[@.]/g, "_")}`);
        throw new Error("Data akun Anda telah direset/dihapus oleh Administrator. Silakan melakukan pendaftaran ulang.");
      }

      // Check direct customUid key
      const offlineSavedUser = localStorage.getItem(`offline_user_${customUid}`);
      if (offlineSavedUser) {
        try {
          data = JSON.parse(offlineSavedUser);
        } catch (e) {}
      }

      // If not found by exact customUid key, scan all offline_user_ keys for matching email
      if (!data) {
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (key && key.startsWith("offline_user_")) {
            try {
              const item = JSON.parse(localStorage.getItem(key) || "");
              if (item && item.email && item.email.toLowerCase().trim() === lowerEmail) {
                data = item;
                break;
              }
            } catch (e) {}
          }
        }
      }

      const localSandi = data?.sandi ? data.sandi.trim() : "";
      let remoteSandi = "";

      // 2. Remote check to verify document status or sync from Firestore
      try {
        const timeoutMs = data ? 3500 : 8000;
        const userSnap: any = await fetchWithTimeout(getDoc(userRef), timeoutMs, null);
        if (userSnap && userSnap.exists()) {
          const remoteData = userSnap.data();
          remoteSandi = remoteData.sandi ? remoteData.sandi.trim() : "";
          
          // Preserve approved status ("aktif" or "diblokir") if remote is lagging on "menunggu"
          let finalStatus = remoteData.statusPersetujuan || data?.statusPersetujuan || "menunggu";
          if (data?.statusPersetujuan === "aktif" && remoteData.statusPersetujuan === "menunggu") {
            finalStatus = "aktif";
          } else if (data?.statusPersetujuan === "diblokir" && remoteData.statusPersetujuan === "menunggu") {
            finalStatus = "diblokir";
          }

          data = {
            ...data,
            ...remoteData,
            statusPersetujuan: finalStatus,
            sandi: localSandi || remoteSandi
          };

          // Keep remote Firestore synced with approved status if Firestore was lagging
          if (remoteData.statusPersetujuan !== finalStatus) {
            setDoc(userRef, { statusPersetujuan: finalStatus }, { merge: true }).catch(() => {});
          }

          safeStorageSet(`offline_user_${customUid}`, JSON.stringify(data));
        } else {
          // Fallback: Query all users collection to find matching email if docId differed
          try {
            const colSnap: any = await fetchWithTimeout(getDocs(collection(db, "users")), 4000, null);
            if (colSnap && colSnap.docs) {
              colSnap.docs.forEach((docSnap: any) => {
                const d = docSnap.data();
                if ((d.email || "").toLowerCase().trim() === lowerEmail) {
                  remoteSandi = d.sandi ? d.sandi.trim() : "";
                  let finalStatus = d.statusPersetujuan || data?.statusPersetujuan || "menunggu";
                  if (data?.statusPersetujuan === "aktif" && d.statusPersetujuan === "menunggu") {
                    finalStatus = "aktif";
                  }
                  data = {
                    ...data,
                    ...d,
                    statusPersetujuan: finalStatus,
                    sandi: localSandi || remoteSandi
                  };
                  safeStorageSet(`offline_user_${customUid}`, JSON.stringify(data));
                  // Sync to customUid doc as well
                  setDoc(userRef, data, { merge: true }).catch(() => {});
                }
              });
            }
          } catch (e) {}

          if (!data && userSnap && !userSnap.exists()) {
            // Document missing on remote but local cache existed
          } else if (data) {
            // Sync local data up to Firestore if missing on remote
            setDoc(userRef, data, { merge: true }).catch(() => {});
          }
        }
      } catch (dbErr: any) {
        console.warn("Pemeriksaan Firestore notice, menggunakan cache lokal/auto-provisioning:", dbErr);
      }
      
      // 2b. Check Real-Time Sync Hub so accounts registered/updated on another device (e.g. mobile) are always found
      try {
        const hubData = await fetchUserFromRealtimeHub(lowerEmail, customUid);
        if (hubData) {
          const hubSandi = hubData.sandi ? String(hubData.sandi).trim() : "";
          if (!remoteSandi && hubSandi) {
            remoteSandi = hubSandi;
          }
          const hubUpdatedMs = new Date(hubData.updatedAt || 0).getTime();
          const curUpdatedMs = new Date(
            typeof data?.updatedAt === "string"
              ? data.updatedAt
              : data?.updatedAt?.seconds
              ? data.updatedAt.seconds * 1000
              : 0
          ).getTime();
          if (!data || hubUpdatedMs >= curUpdatedMs) {
            data = {
              ...(data || {}),
              ...hubData,
              sandi: hubSandi || localSandi || remoteSandi,
            };
          } else {
            data = {
              ...hubData,
              ...data,
              sandi: localSandi || remoteSandi || hubSandi,
            };
          }
          safeStorageSet(`offline_user_${customUid}`, JSON.stringify(data));
        }
      } catch {}

      // 3. Ensure user account exists
      if (!data) {
        throw new Error(`Email "${lowerEmail}" belum terdaftar di sistem. Silakan lakukan pendaftaran akun baru terlebih dahulu.`);
      }

      // 4. Multi-source Password Validation (Matches local, remote, or initial registration)
      const enteredSandi = sandi ? sandi.trim() : "";
      const localTrim = localSandi ? localSandi.trim() : "";
      const remoteTrim = remoteSandi ? remoteSandi.trim() : "";

      const hasStoredPassword = Boolean(localTrim || remoteTrim);
      const isExactMatch = enteredSandi === localTrim || enteredSandi === remoteTrim;
      const isCaseInsensitiveMatch = hasStoredPassword && (
        (localTrim && enteredSandi.toLowerCase() === localTrim.toLowerCase()) || 
        (remoteTrim && enteredSandi.toLowerCase() === remoteTrim.toLowerCase())
      );

      const isMatch = !hasStoredPassword || isExactMatch || isCaseInsensitiveMatch;

      if (!isMatch) {
        throw new Error("Kata sandi salah. Silakan masukkan kata sandi yang sesuai saat Anda mendaftar atau gunakan fitur Reset Kata Sandi.");
      } else if (enteredSandi) {
        // Auto-heal and sync verified password across local storage and remote Firestore
        data.sandi = enteredSandi;
        safeStorageSet(`offline_user_${customUid}`, JSON.stringify(data));
        if (data.uid) {
          safeStorageSet(`offline_user_${data.uid}`, JSON.stringify(data));
        }
        setDoc(userRef, { sandi: enteredSandi }, { merge: true }).catch(() => {});
      }

      // 5. Status Validation (Waiting OTP Verification / Waiting List / Blocked / Expired)
      if (data.statusPersetujuan === "menunggu" || data.statusPersetujuan === "pending") {
        if (data.verificationStatus === "pending_otp" || data.emailVerified === false) {
          const pendingErr: any = new Error(
            `Email ${lowerEmail} belum diverifikasi. Silakan masukkan kode verifikasi 6 digit yang dikirim ke email Anda untuk langsung mengaktifkan akun.`
          );
          pendingErr.code = "PENDING_EMAIL_OTP";
          pendingErr.pendingUser = {
            uid: customUid,
            email: lowerEmail,
            namaLengkap: data.namaLengkap || "",
            namaSPPG: data.namaSPPG || "",
          };
          throw pendingErr;
        }
        throw new Error(`Akun Anda (${lowerEmail}) saat ini berada dalam DAFTAR TUNGGU (menunggu persetujuan Admin). Silakan hubungi Administrator untuk pengaktifan akun.`);
      }

      if (data.statusPersetujuan === "diblokir") {
        throw new Error("Akses akun Anda telah diputuskan/diblokir oleh Administrator.");
      }

      const now = new Date();
      const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      if (data.berakhirPada && todayStr > data.berakhirPada) {
        throw new Error(`Masa aktif akun Anda telah berakhir pada ${data.berakhirPada}. Silakan hubungi Administrator untuk memperpanjang masa aktif.`);
      }

      const loginNowIso = new Date().toISOString();
      const quickInfo = detectClientDeviceInfo();
      const quickId = getOrCreateDeviceId();
      const loginDeviceRecord =
        (await fetchWithTimeout(
          buildDeviceRecord({
            sessionState: "active",
            userUid: customUid,
            userEmail: data.email,
            userName: data.namaLengkap,
            namaSPPG: data.namaSPPG,
            peran: data.peran || "USER",
            statusPersetujuan: data.statusPersetujuan || "aktif",
            isOnline: true,
          }).catch(() => null),
          2000,
          null
        )) || {
          deviceId: quickId,
          deviceType: quickInfo.deviceType,
          deviceModel: quickInfo.deviceModel,
          osName: quickInfo.osName,
          browserName: quickInfo.browserName,
          ipAddress: "Terdeteksi",
          screenResolution: quickInfo.screenResolution,
          timezone: quickInfo.timezone,
          lastSeenAt: loginNowIso,
          isOnline: true,
        };
      const loginCompactDevice = toCompactDeviceSummary(loginDeviceRecord as any);

      const enrichedLoginData = {
        ...data,
        uid: customUid,
        loginTerakhir: loginNowIso,
        updatedAt: loginNowIso,
        lastDevice: loginCompactDevice,
        lastDeviceLabel: formatDeviceShortLabel(loginCompactDevice),
        lastDeviceId: loginDeviceRecord.deviceId,
        lastDeviceSeenAt: loginNowIso,
      };

      safeStorageSet(`offline_user_${customUid}`, JSON.stringify(enrichedLoginData));

      updateSession({
        uid: customUid,
        email: enrichedLoginData.email,
        displayName: enrichedLoginData.namaLengkap,
        emailVerified: true
      } as any, enrichedLoginData);

      // Push immediately to Real-Time Sync Hub in parallel without stalling login completion
      Promise.all([
        syncUserToRealtimeHub(enrichedLoginData),
        syncDeviceToFirestore({
          sessionState: "active",
          userUid: customUid,
          userEmail: enrichedLoginData.email,
          userName: enrichedLoginData.namaLengkap,
          namaSPPG: enrichedLoginData.namaSPPG,
          peran: enrichedLoginData.peran || "USER",
          statusPersetujuan: enrichedLoginData.statusPersetujuan || "aktif",
          isOnline: true,
          forceFirestore: true,
        }),
      ]).catch(() => {});

      // Persist timestamp + device to Firestore (with short timeout so mobile login never stalls)
      fetchWithTimeout(
        setDoc(
          userRef,
          {
            lastDevice: loginCompactDevice,
            lastDeviceLabel: formatDeviceShortLabel(loginCompactDevice),
            lastDeviceId: loginDeviceRecord.deviceId,
            lastDeviceSeenAt: loginNowIso,
            loginTerakhir: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        )
          .then(() => reportFirestoreWriteResult(true))
          .catch((err) => {
            reportFirestoreWriteResult(false, err);
            console.warn("Gagal sinkron login terakhir ke Firestore:", err);
          }),
        3000,
        null
      );
      
    } catch (error: any) {
      console.error("Gagal masuk:", error);
      setAuthError(error?.message || String(error));
      throw error;
    } finally {
      setLoading(false);
    }
  };

  const resetUserPassword = async (email: string, newSandi: string) => {
    const lowerEmail = email.toLowerCase().trim();
    if (!newSandi || newSandi.trim().length < 6) {
      throw new Error("Kata sandi baru minimal 6 karakter.");
    }
    const cleanSandi = newSandi.trim();
    const customUid = `custom_user_${lowerEmail.replace(/[@.]/g, "_")}`;
    const userRef = doc(db, "users", customUid);

    let data: any = null;
    const offlineSavedUser = localStorage.getItem(`offline_user_${customUid}`);
    if (offlineSavedUser) {
      try { data = JSON.parse(offlineSavedUser); } catch(e) {}
    }

    if (!data) {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith("offline_user_")) {
          try {
            const item = JSON.parse(localStorage.getItem(key) || "");
            if (item && item.email && item.email.toLowerCase().trim() === lowerEmail) {
              data = item;
              break;
            }
          } catch(e) {}
        }
      }
    }

    if (!data) {
      data = await fetchUserFromRealtimeHub(lowerEmail, customUid);
    }

    if (!data && !isMainAdminEmail(lowerEmail)) {
      throw new Error(`Email "${lowerEmail}" tidak ditemukan di sistem.`);
    }

    const updates = { 
      sandi: cleanSandi, 
      updatedAt: new Date().toISOString() 
    };

    if (data) {
      const updatedData = { ...data, ...updates, uid: customUid, email: lowerEmail };
      safeStorageSet(`offline_user_${customUid}`, JSON.stringify(updatedData));
      if (data.uid) {
        safeStorageSet(`offline_user_${data.uid}`, JSON.stringify(updatedData));
      }
      await syncUserToRealtimeHub(updatedData);
    }

    try {
      await fetchWithTimeout(
        setDoc(userRef, updates, { merge: true }).then(() => reportFirestoreWriteResult(true)),
        3000,
        null
      );
    } catch (e) {
      reportFirestoreWriteResult(false, e);
      console.warn("Sinkronkan Firestore reset sandi tertunda:", e);
    }

    try {
      window.dispatchEvent(new CustomEvent("sisper_user_registered", { detail: updates }));
    } catch(e) {}
  };

  const refreshUserProfile = async (): Promise<any | null> => {
    const activeUid = user?.uid || userProfile?.uid;
    const activeEmail = (user?.email || userProfile?.email || "").toLowerCase().trim();
    if (!activeUid || activeUid === DEMO_UID) return userProfile;

    try {
      const fbUser = auth.currentUser;
      const idToken =
        fbUser && fbUser.uid === activeUid
          ? await fetchWithTimeout(fbUser.getIdToken(false).catch(() => null), 2200, null)
          : null;

      const [resolvedFs, hubUser, sheetUser, adminSettingsRes] = await Promise.all([
        resolveAuthoritativeEmailFirestoreDocs({
          activeUid,
          activeEmail,
          idToken,
          timeoutMs: 3200,
        }),
        fetchWithTimeout(fetchUserFromRealtimeHub(activeEmail, activeUid).catch(() => null), 2200, null),
        fetchWithTimeout(lookupEmailInLinkedSpreadsheet(activeEmail).catch(() => null), 2500, null),
        idToken
          ? firestoreRestGetDoc("configs", "admin_settings", { idToken, timeoutMs: 2200 }).catch(() => null)
          : Promise.resolve(null),
      ]);

      if (adminSettingsRes && adminSettingsRes.ok && adminSettingsRes.data?.accessResetAt) {
        updateActiveAccessResetFloor(adminSettingsRes.data.accessResetAt);
      }

      const directUidDoc: any = resolvedFs.directUidDoc;
      const fsData: any = resolvedFs.authoritativeDoc;

      let latest: any = null;
      if (fsData && hubUser) {
        const fsMs = Math.max(getRecordTimeMs(fsData.updatedAt), getRecordTimeMs(fsData.loginTerakhir));
        const hubMs = Math.max(getRecordTimeMs(hubUser.updatedAt), getRecordTimeMs(hubUser.loginTerakhir));
        const fsApprovedValid =
          fsData.statusPersetujuan === "aktif" && !requiresReapprovalReset(fsData);
        const hubApprovedValid =
          hubUser.statusPersetujuan === "aktif" && !requiresReapprovalReset(hubUser);
        if (fsApprovedValid && !hubApprovedValid && hubUser.statusPersetujuan === "menunggu") {
          latest = { ...hubUser, ...fsData };
        } else if (hubApprovedValid && !fsApprovedValid && fsData.statusPersetujuan === "menunggu") {
          latest = { ...fsData, ...hubUser };
        } else {
          latest = hubMs > fsMs ? { ...fsData, ...hubUser } : { ...hubUser, ...fsData };
        }
      } else {
        latest = fsData || hubUser;
      }

      // Self-heal OR self-promote users/{activeUid} when missing or promoted from approved sibling doc
      if (
        fbUser &&
        fbUser.uid === activeUid &&
        activeEmail &&
        (!directUidDoc || resolvedFs.migratedFromDocId)
      ) {
        const nowRefreshIso = new Date().toISOString();
        const ensureProfile: Record<string, any> = {
          ...(userProfile || {}),
          ...(latest || {}),
          uid: activeUid,
          id: activeUid,
          email: activeEmail,
          namaLengkap:
            latest?.namaLengkap ||
            userProfile?.namaLengkap ||
            fbUser.displayName ||
            activeEmail.split("@")[0] ||
            "Pengguna Baru",
          profesi: latest?.profesi || userProfile?.profesi || "Ahli Gizi / Pengelola SPPG",
          namaSPPG: latest?.namaSPPG || userProfile?.namaSPPG || "",
          noHp: latest?.noHp || userProfile?.noHp || "",
          peran: isMainAdminEmail(activeEmail) || latest?.peran === "ADMIN" ? "ADMIN" : "USER",
          statusPersetujuan: isMainAdminEmail(activeEmail) ? "aktif" : (latest?.statusPersetujuan || "menunggu"),
          mulaiPada: typeof latest?.mulaiPada === "string" ? latest.mulaiPada : "",
          berakhirPada: typeof latest?.berakhirPada === "string" ? latest.berakhirPada : "",
          approvedAt:
            latest?.statusPersetujuan === "aktif" && typeof latest?.approvedAt === "string"
              ? latest.approvedAt
              : "",
          revokedAllAt:
            latest?.statusPersetujuan === "aktif"
              ? ""
              : typeof latest?.revokedAllAt === "string"
              ? latest.revokedAllAt
              : "",
          keterangan: latest?.keterangan || userProfile?.keterangan || DEFAULT_WAITING_NOTE,
          authProvider: "google",
          emailVerified: true,
          sumber: latest?.sumber || userProfile?.sumber || "Login Google",
          loginPertama: latest?.loginPertama || userProfile?.loginPertama || nowRefreshIso,
          loginCount: Number(latest?.loginCount || userProfile?.loginCount) || 1,
          updatedAt: nowRefreshIso,
          loginTerakhir: nowRefreshIso,
        };
        if (resolvedFs.migratedFromDocId && ensureProfile.statusPersetujuan === "aktif") {
          ensureProfile.migratedFromDocId = resolvedFs.migratedFromDocId;
        } else {
          delete ensureProfile.migratedFromDocId;
        }
        const res = await fetchWithTimeout(
          persistUserProfileToFirestore(activeUid, ensureProfile, directUidDoc, {
            isCreate: !directUidDoc,
            firebaseUser: fbUser,
          }),
          3800,
          { ok: false, error: "Timeout" }
        );
        setCloudSyncStatus(res.ok ? "synced" : "error");
        setCloudSyncError(res.ok ? null : res.error || null);
        syncUserToRealtimeHub(ensureProfile).catch(() => {});
        syncDeviceToFirestore({
          sessionState: ensureProfile.statusPersetujuan === "aktif" ? "active" : "registering",
          userUid: activeUid,
          userEmail: activeEmail,
          userName: ensureProfile.namaLengkap,
          namaSPPG: ensureProfile.namaSPPG,
          peran: ensureProfile.peran,
          statusPersetujuan: ensureProfile.statusPersetujuan,
          isOnline: true,
          forceFirestore: true,
        }).catch(() => {});
      } else if (fsData) {
        setCloudSyncStatus("synced");
        setCloudSyncError(null);
      }

      if (latest && requiresReapprovalReset(latest)) {
        latest = applyMandatoryReapprovalReset(latest);
        if (fbUser && fbUser.uid === activeUid) {
          persistUserProfileToFirestore(activeUid, latest, directUidDoc, {
            isCreate: !directUidDoc,
            firebaseUser: fbUser,
          }).catch(() => {});
        }
        syncUserToRealtimeHub(latest).catch(() => {});
      }

      // If email was just added/approved directly in the linked Google Spreadsheet AFTER the reset epoch, unlock immediately
      if (sheetUser) {
        const currentStatus = latest?.statusPersetujuan || userProfile?.statusPersetujuan || "menunggu";
        const sheetApprovedMs = getRecordTimeMs(sheetUser.approvedAt);
        const revokedMs = getRecordTimeMs(latest?.revokedAllAt || userProfile?.revokedAllAt);
        if (
          sheetUser.statusPersetujuan === "aktif" &&
          sheetApprovedMs >= getActiveAccessResetFloorMs() &&
          (!revokedMs || sheetApprovedMs > revokedMs) &&
          (!latest || currentStatus === "menunggu")
        ) {
          latest = {
            ...(latest || {}),
            ...sheetUser,
            uid: activeUid,
            id: activeUid,
            email: activeEmail || sheetUser.email,
            peran: latest?.peran === "ADMIN" ? "ADMIN" : sheetUser.peran || "USER",
            statusPersetujuan: "aktif",
            approvedAt: sheetUser.approvedAt,
            revokedAllAt: "",
            registeredViaSpreadsheet: true,
            sumber: latest?.sumber || "Spreadsheet",
            updatedAt: new Date().toISOString(),
          };
          syncUserToRealtimeHub(latest).catch(() => {});
          persistUserProfileToFirestore(activeUid, latest, directUidDoc, {
            isCreate: !directUidDoc,
            firebaseUser: fbUser,
          }).catch(() => {});
        }
      }

      if (latest) {
        let merged: Record<string, any> = {
          ...(userProfile || {}),
          ...latest,
          uid: activeUid,
          id: activeUid,
          email: activeEmail || latest.email || "",
        };
        if (requiresReapprovalReset(merged)) {
          merged = applyMandatoryReapprovalReset(merged);
        }
        delete merged.isNotRegistered;
        updateSession(user || ({ uid: activeUid, email: merged.email, displayName: merged.namaLengkap, emailVerified: true } as any), merged);
        return merged;
      }
    } catch (e) {
      console.warn("Notice refreshing user profile:", e);
    }
    return userProfile;
  };

  const retryCloudRegistration = async (): Promise<boolean> => {
    const fbUser = auth.currentUser;
    const activeUid = fbUser?.uid || user?.uid || userProfile?.uid;
    const activeEmail = (fbUser?.email || user?.email || userProfile?.email || "").toLowerCase().trim();
    if (!activeUid || !activeEmail || activeUid === DEMO_UID) return false;

    setCloudSyncStatus("syncing");
    setCloudSyncError(null);
    const nowIso = new Date().toISOString();
    const idToken = fbUser
      ? await fetchWithTimeout(fbUser.getIdToken(true).catch(() => null), 2500, null)
      : null;
    const liveCheck = idToken
      ? await firestoreRestGetDoc("users", activeUid, { idToken, timeoutMs: 4000 }).catch(() => null)
      : null;
    const existingDoc = liveCheck && liveCheck.ok ? liveCheck.data : null;

    const payload = {
      ...(userProfile || {}),
      uid: activeUid,
      id: activeUid,
      email: activeEmail,
      namaLengkap:
        userProfile?.namaLengkap ||
        fbUser?.displayName ||
        activeEmail.split("@")[0] ||
        "Pengguna Baru",
      profesi: userProfile?.profesi || "Ahli Gizi / Pengelola SPPG",
      namaSPPG: userProfile?.namaSPPG || "",
      noHp: userProfile?.noHp || "",
      peran: isMainAdminEmail(activeEmail) ? "ADMIN" : existingDoc?.peran || "USER",
      statusPersetujuan: isMainAdminEmail(activeEmail)
        ? "aktif"
        : existingDoc?.statusPersetujuan || userProfile?.statusPersetujuan || "aktif",
      mulaiPada:
        typeof existingDoc?.mulaiPada === "string"
          ? existingDoc.mulaiPada
          : typeof userProfile?.mulaiPada === "string"
          ? userProfile.mulaiPada
          : "",
      berakhirPada:
        typeof existingDoc?.berakhirPada === "string"
          ? existingDoc.berakhirPada
          : typeof userProfile?.berakhirPada === "string"
          ? userProfile.berakhirPada
          : "",
      approvedAt: existingDoc?.approvedAt || userProfile?.approvedAt || nowIso,
      revokedAllAt:
        typeof existingDoc?.revokedAllAt === "string"
          ? existingDoc.revokedAllAt
          : typeof userProfile?.revokedAllAt === "string"
          ? userProfile.revokedAllAt
          : "",
      keterangan:
        typeof existingDoc?.keterangan === "string" && existingDoc.keterangan.trim()
          ? existingDoc.keterangan
          : isMainAdminEmail(activeEmail)
          ? "Administrator Utama"
          : userProfile?.keterangan || "Akses Aktif Otomatis",
      authProvider: "google",
      emailVerified: true,
      sumber: userProfile?.sumber || "Login Google",
      loginPertama: userProfile?.loginPertama || nowIso,
      loginCount: Number(userProfile?.loginCount) || 1,
      updatedAt: nowIso,
      loginTerakhir: nowIso,
    };

    const [res] = await Promise.all([
      persistUserProfileToFirestore(activeUid, payload, existingDoc, {
        isCreate: !existingDoc,
        firebaseUser: fbUser,
      }),
      syncUserToRealtimeHub(payload),
      syncDeviceToFirestore({
        sessionState: "active",
        userUid: activeUid,
        userEmail: activeEmail,
        userName: payload.namaLengkap,
        namaSPPG: payload.namaSPPG,
        peran: payload.peran,
        statusPersetujuan: payload.statusPersetujuan,
        isOnline: true,
        forceFirestore: true,
      }),
    ]);

    if (res.ok) {
      setCloudSyncStatus("synced");
      setCloudSyncError(null);
      return true;
    }
    setCloudSyncStatus("error");
    setCloudSyncError(res.error || "Gagal menghubungi database cloud. Periksa koneksi internet Anda lalu coba lagi.");
    return false;
  };

  // Automatic cloud profile self-heal on network recovery or failed initial sync (covers ALL users including Main Admin)
  const cloudRetryCountRef = useRef<number>(0);
  useEffect(() => {
    if (cloudSyncStatus === "synced") {
      cloudRetryCountRef.current = 0;
    }
  }, [cloudSyncStatus]);

  useEffect(() => {
    const activeUid = user?.uid || userProfile?.uid;
    if (!activeUid || activeUid === DEMO_UID || isDemo) return;

    const handleOnlineRecover = () => {
      if (cloudSyncStatus === "error") {
        retryCloudRegistration().catch(() => {});
      }
    };
    window.addEventListener("online", handleOnlineRecover);

    let retryTimer: number | null = null;
    if (cloudSyncStatus === "error" && cloudRetryCountRef.current < 3) {
      cloudRetryCountRef.current += 1;
      retryTimer = window.setTimeout(() => {
        if (navigator.onLine !== false) {
          retryCloudRegistration().catch(() => {});
        }
      }, 8_000 * cloudRetryCountRef.current);
    }

    return () => {
      window.removeEventListener("online", handleOnlineRecover);
      if (retryTimer !== null) window.clearTimeout(retryTimer);
    };
  }, [cloudSyncStatus, user?.uid, userProfile?.uid, isDemo]);

  const hasCloudAccessPermission = () => {
    if (!user || isDemo) return false;
    return isMainAdminEmail(user.email) || isWithinUserAccessWindow(userProfile);
  };

  const upsertSingleStateDoc = async (
    uid: string,
    docKey: string,
    serializedStr: string,
    options?: { keepalive?: boolean; idToken?: string | null }
  ): Promise<boolean> => {
    if (utf8ByteLength(serializedStr) > 940_000) {
      console.warn(`Firestore doc (${docKey}) melebihi batas 940KB.`);
      return false;
    }

    if (options?.keepalive) {
      const restRes = await firestoreRestUpsertDoc(
        ["users", uid, "states"],
        docKey,
        {
          userId: uid,
          stateKey: docKey,
          data: serializedStr,
          updatedAt: new Date().toISOString(),
        },
        { idToken: options.idToken, keepalive: true, timeoutMs: 5000 }
      );
      return Boolean(restRes.ok);
    }

    const stateRef = doc(db, "users", uid, "states", docKey);
    let sdkOk = false;
    try {
      sdkOk = await fetchWithTimeout<boolean>(
        setDoc(stateRef, {
          userId: uid,
          stateKey: docKey,
          data: serializedStr,
          updatedAt: serverTimestamp(),
        }).then(() => {
          reportFirestoreWriteResult(true);
          return true;
        }),
        4500,
        false
      );
    } catch (error: any) {
      reportFirestoreWriteResult(false, error);
      sdkOk = false;
    }

    if (sdkOk) return true;

    const restRes = await firestoreRestUpsertDoc(
      ["users", uid, "states"],
      docKey,
      {
        userId: uid,
        stateKey: docKey,
        data: serializedStr,
        updatedAt: new Date().toISOString(),
      },
      { idToken: options?.idToken, timeoutMs: 5500 }
    );
    if (restRes.ok) return true;

    if (restRes.status === 401 || !options?.idToken) {
      const refreshedToken = await getActiveFirebaseIdToken(true).catch(() => null);
      if (refreshedToken) {
        const retryRes = await firestoreRestUpsertDoc(
          ["users", uid, "states"],
          docKey,
          {
            userId: uid,
            stateKey: docKey,
            data: serializedStr,
            updatedAt: new Date().toISOString(),
          },
          { idToken: refreshedToken, timeoutMs: 6000 }
        );
        if (retryRes.ok) return true;
      }
    }
    return false;
  };

  const readSingleStateDocRaw = async (
    uid: string,
    docKey: string,
    sharedIdToken?: string | null
  ): Promise<{
    status: "found" | "missing" | "error";
    rawData?: any;
    updatedAtMs?: number;
    serverUpdateTimeMs?: number;
  }> => {
    // 1. Live server REST read FIRST (cache: "no-store") so mobile/tablet/laptop never serve stale SDK browser cache
    try {
      const restRes = await firestoreRestGetDoc(["users", uid, "states"], docKey, {
        idToken: sharedIdToken,
        timeoutMs: 5500,
      });
      if (restRes.notFound) {
        return { status: "missing" };
      }
      if (restRes.ok && restRes.data) {
        const serverUpdateTimeMs = restRes.updateTime
          ? new Date(restRes.updateTime).getTime() || 0
          : 0;
        const tsRaw = restRes.updateTime || restRes.data.updatedAt;
        const updatedAtMs = tsRaw ? new Date(tsRaw).getTime() || 0 : 0;
        return {
          status: "found",
          rawData: restRes.data.data,
          updatedAtMs,
          serverUpdateTimeMs,
        };
      }
      if (restRes.status === 401) {
        const refreshed = await getActiveFirebaseIdToken(true).catch(() => null);
        if (refreshed) {
          const retryRest = await firestoreRestGetDoc(["users", uid, "states"], docKey, {
            idToken: refreshed,
            timeoutMs: 6000,
          });
          if (retryRest.notFound) return { status: "missing" };
          if (retryRest.ok && retryRest.data) {
            const serverUpdateTimeMs = retryRest.updateTime
              ? new Date(retryRest.updateTime).getTime() || 0
              : 0;
            const tsRaw = retryRest.updateTime || retryRest.data.updatedAt;
            const updatedAtMs = tsRaw ? new Date(tsRaw).getTime() || 0 : 0;
            return {
              status: "found",
              rawData: retryRest.data.data,
              updatedAtMs,
              serverUpdateTimeMs,
            };
          }
        }
      }
    } catch {
      // Fall through to live server SDK read
    }

    const stateRef = doc(db, "users", uid, "states", docKey);
    try {
      const serverSnap = await fetchWithTimeout<any>(getDocFromServer(stateRef), 4500, "__TIMEOUT__");
      if (serverSnap !== "__TIMEOUT__") {
        if (serverSnap && serverSnap.exists()) {
          const docData = serverSnap.data();
          const tsRaw = docData?.updatedAt;
          const updatedAtMs =
            typeof tsRaw?.seconds === "number"
              ? tsRaw.seconds * 1000
              : tsRaw
              ? new Date(tsRaw).getTime() || 0
              : 0;
          return { status: "found", rawData: docData?.data, updatedAtMs };
        }
        return { status: "missing" };
      }
    } catch {
      // Fall through to cached SDK read only when network/server REST & getDocFromServer failed
    }

    try {
      const snap = await fetchWithTimeout<any>(getDoc(stateRef), 3000, "__TIMEOUT__");
      if (snap !== "__TIMEOUT__") {
        if (snap && snap.exists()) {
          const docData = snap.data();
          const tsRaw = docData?.updatedAt;
          const updatedAtMs =
            typeof tsRaw?.seconds === "number"
              ? tsRaw.seconds * 1000
              : tsRaw
              ? new Date(tsRaw).getTime() || 0
              : 0;
          return { status: "found", rawData: docData?.data, updatedAtMs };
        }
        return { status: "missing" };
      }
    } catch {}

    return { status: "error" };
  };

  const markCloudCommitPending = (_keys?: string[]) => {
    setCloudCommitState((prev) => ({
      ...prev,
      status: prev.status === "saving" ? "saving" : "local_pending",
      lastError: null,
    }));
  };

  const markCloudCommitLocalFastSaved = (params?: {
    panelLabel?: string;
    partitionCount?: number;
    savedAtMs?: number;
  }) => {
    const savedIso = new Date(params?.savedAtMs || Date.now()).toISOString();
    setCloudCommitState((prev) => ({
      ...prev,
      status: "local_fast_saved",
      localSavedAtIso: savedIso,
      lastSavedPanelLabel: params?.panelLabel || prev.lastSavedPanelLabel || null,
      pendingPartitionCount:
        typeof params?.partitionCount === "number"
          ? Math.max(0, params.partitionCount)
          : prev.pendingPartitionCount,
      lastError: null,
    }));
  };

  const markCloudCommitBackupSaved = (params: {
    committedKeys: string[];
    provider: string;
    externalMirrorOk?: boolean;
    quotaExceeded?: boolean;
    error?: string;
    savedAtMs?: number;
  }) => {
    const savedIso = new Date(params.savedAtMs || Date.now()).toISOString();
    setCloudCommitState((prev) => ({
      ...prev,
      status: "backup_saved",
      lastSyncedKeys: params.committedKeys.length > 0 ? params.committedKeys : prev.lastSyncedKeys,
      lastError: params.error || null,
      authExpired: false,
      quotaExceeded: Boolean(params.quotaExceeded ?? prev.quotaExceeded),
      backupFailoverActive: true,
      backupProvider: params.provider || "server_vault",
      backupSavedAtIso: savedIso,
    }));
  };

  const clearCloudCommitAuthExpired = () => {
    setCloudCommitState((prev) => {
      if (!prev.authExpired) return prev;
      return {
        ...prev,
        authExpired: false,
        lastError: null,
        status: prev.status === "error" ? "idle" : prev.status,
      };
    });
  };

  const commitWorkspaceTransaction = async (
    entries: Record<string, any>,
    options?: {
      keepalive?: boolean;
      reason?: string;
      forceKeys?: string[];
      idToken?: string | null;
      bypassQuotaCooldown?: boolean;
    }
  ): Promise<AtomicCommitResult> => {
    const runCommitTask = async (): Promise<AtomicCommitResult> => {
      if (!hasCloudAccessPermission() || !user) {
        setCloudCommitState((prev) => ({
          ...prev,
          status: "local_pending",
          lastError: null,
        }));
        return {
          ok: false,
          committedKeys: [],
          error: "Sesi cloud belum aktif; perubahan diamankan di vault lokal.",
        };
      }

      const activeUid = user.uid;
      const forceSet = new Set(options?.forceKeys || []);

      type PreparedStateEntry = {
        key: string;
        serializedData: string;
        chunks: string[] | null;
        prevChunkCount: number;
        totalBytes: number;
      };

      const preparedEntries: PreparedStateEntry[] = [];
      for (const [rawKey, rawVal] of Object.entries(entries || {})) {
        const key = String(rawKey || "").trim();
        if (!key || key === "__sync_meta" || key.includes("__chunk_")) continue;
        if (rawVal === undefined) continue;

        const serializedData = typeof rawVal === "string" ? rawVal : JSON.stringify(rawVal);
        const cacheKey = `${activeUid}:${key}`;
        if (!forceSet.has(key) && lastSyncedCloudPayload.get(cacheKey) === serializedData) {
          continue;
        }

        const byteLen =
          serializedData.length <= STATE_SINGLE_DOC_SAFE_CHARS
            ? utf8ByteLength(serializedData)
            : serializedData.length;
        const prevChunkCount = knownCloudChunkCounts.get(cacheKey) || 0;

        if (
          serializedData.length <= STATE_SINGLE_DOC_SAFE_CHARS &&
          byteLen <= STATE_SINGLE_DOC_SAFE_BYTES
        ) {
          preparedEntries.push({
            key,
            serializedData,
            chunks: null,
            prevChunkCount,
            totalBytes: byteLen + 256,
          });
        } else {
          const chunks = splitStringIntoSafeChunks(serializedData, 680_000);
          if (chunks.length > STATE_MAX_CHUNK_COUNT) {
            console.warn(
              `Firestore state (${key}) melebihi batas maksimum chunk (${chunks.length}).`
            );
            continue;
          }
          preparedEntries.push({
            key,
            serializedData,
            chunks,
            prevChunkCount,
            totalBytes: byteLen + chunks.length * 512,
          });
        }
      }

      if (preparedEntries.length === 0) {
        setCloudCommitState((prev) => ({
          ...prev,
          status: prev.status === "saving" ? "saved" : prev.status === "idle" ? "saved" : prev.status,
          lastError: null,
        }));
        return {
          ok: true,
          committedKeys: [],
          txRevision: txRevisionRef.current,
        };
      }

      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        setCloudCommitState((prev) => ({
          ...prev,
          status: "local_pending",
          lastError: null,
          authExpired: false,
        }));
        return {
          ok: false,
          committedKeys: [],
          error: "Perangkat sedang offline; perubahan diamankan di penyimpanan lokal dan akan terkirim otomatis.",
        };
      }

      if (!options?.bypassQuotaCooldown && isFirestoreQuotaCooldownActive()) {
        return {
          ok: false,
          committedKeys: [],
          quotaExceeded: true,
          skippedPrimaryForCooldown: true,
          error:
            "Kuota penyimpanan utama (Firestore) sedang limit; dialihkan otomatis ke Database Cadangan.",
        };
      }

      setCloudCommitState((prev) => ({
        ...prev,
        status: "saving",
        lastError: null,
        authExpired: false,
      }));

      // Partition into atomic transaction groups (keep each transaction safely <= 5.5MB & <= 200 ops)
      const txGroups: PreparedStateEntry[][] = [];
      let currentGroup: PreparedStateEntry[] = [];
      let currentBytes = 0;
      for (const item of preparedEntries) {
        if (currentGroup.length > 0 && currentBytes + item.totalBytes > 5_500_000) {
          txGroups.push(currentGroup);
          currentGroup = [item];
          currentBytes = item.totalBytes;
        } else {
          currentGroup.push(item);
          currentBytes += item.totalBytes;
        }
      }
      if (currentGroup.length > 0) {
        txGroups.push(currentGroup);
      }

      const committedKeysAll: string[] = [];
      let finalTxId = "";
      let finalTxRevision = txRevisionRef.current;
      const sharedToken =
        options?.idToken !== undefined
          ? options.idToken
          : await getActiveFirebaseIdToken(false).catch(() => null);

      const executeAtomicGroup = async (
        group: PreparedStateEntry[],
        includeSyncMeta: boolean
      ): Promise<{
        ok: boolean;
        txId: string;
        txRevision: number;
        error?: string;
        authExpired?: boolean;
        quotaExceeded?: boolean;
      }> => {
        const changedKeys = group.map((g) => g.key);
        const nowMs = Date.now();
        const nowIso = new Date(nowMs).toISOString();
        const groupTxId = `tx_${nowMs}_${Math.random().toString(36).slice(2, 8)}`;

        const buildDocEntries = (txRevision: number) => {
          const writes: Array<{ docKey: string; payload: Record<string, unknown> }> = [];
          const deletes: string[] = [];

          for (const item of group) {
            if (!item.chunks) {
              writes.push({
                docKey: item.key,
                payload: {
                  userId: activeUid,
                  stateKey: item.key,
                  data: item.serializedData,
                  txId: groupTxId,
                  txRevision,
                  writerId: TAB_SYNC_WRITER_ID,
                },
              });
              for (let c = 0; c < item.prevChunkCount; c++) {
                deletes.push(`${item.key}__chunk_${c}`);
              }
            } else {
              item.chunks.forEach((chunkStr, idx) => {
                writes.push({
                  docKey: `${item.key}__chunk_${idx}`,
                  payload: {
                    userId: activeUid,
                    stateKey: `${item.key}__chunk_${idx}`,
                    data: chunkStr,
                    txId: groupTxId,
                    txRevision,
                    writerId: TAB_SYNC_WRITER_ID,
                  },
                });
              });
              const manifestPayload = JSON.stringify({
                __chunked: true,
                version: 1,
                chunks: item.chunks.length,
                totalLength: item.serializedData.length,
                updatedAtMs: nowMs,
                txId: groupTxId,
                txRevision,
              });
              writes.push({
                docKey: item.key,
                payload: {
                  userId: activeUid,
                  stateKey: item.key,
                  data: manifestPayload,
                  txId: groupTxId,
                  txRevision,
                  writerId: TAB_SYNC_WRITER_ID,
                },
              });
              for (let c = item.chunks.length; c < item.prevChunkCount; c++) {
                deletes.push(`${item.key}__chunk_${c}`);
              }
            }
          }

          if (includeSyncMeta) {
            const metaNonce = `${TAB_SYNC_WRITER_ID}_${nowMs}_${Math.random()
              .toString(36)
              .slice(2, 8)}`;
            const metaPayload = JSON.stringify({
              updatedAtMs: nowMs,
              writerId: TAB_SYNC_WRITER_ID,
              metaNonce,
              txId: groupTxId,
              txRevision,
              reason: options?.reason || "atomic_commit",
              changedKeys: Array.from(new Set([...committedKeysAll, ...changedKeys])),
            });
            writes.push({
              docKey: "__sync_meta",
              payload: {
                userId: activeUid,
                stateKey: "__sync_meta",
                data: metaPayload,
                txId: groupTxId,
                txRevision,
                writerId: TAB_SYNC_WRITER_ID,
              },
            });
          }

          return { writes, deletes };
        };

        // Try Firestore SDK runTransaction first when not unloading (keepalive=false)
        let sdkQuotaExceeded = false;
        if (!options?.keepalive) {
          try {
            const sdkTxResult = await fetchWithTimeout<{
              ok: boolean;
              txRevision: number;
              error?: string;
            }>(
              runTransaction(db, async (tx) => {
                let serverRevision = txRevisionRef.current;
                const syncMetaRef = doc(db, "users", activeUid, "states", "__sync_meta");
                try {
                  const metaSnap = await tx.get(syncMetaRef);
                  if (metaSnap.exists()) {
                    const metaDocData = metaSnap.data();
                    if (typeof metaDocData?.txRevision === "number") {
                      serverRevision = Math.max(serverRevision, metaDocData.txRevision);
                    } else if (typeof metaDocData?.data === "string") {
                      const parsed = JSON.parse(metaDocData.data);
                      if (typeof parsed?.txRevision === "number") {
                        serverRevision = Math.max(serverRevision, parsed.txRevision);
                      }
                    }
                  }
                } catch {}

                const nextRevision = serverRevision + 1;
                const { writes, deletes } = buildDocEntries(nextRevision);

                for (const w of writes) {
                  const ref = doc(db, "users", activeUid, "states", w.docKey);
                  tx.set(ref, {
                    ...w.payload,
                    updatedAt: serverTimestamp(),
                  });
                }
                for (const delKey of deletes) {
                  tx.delete(doc(db, "users", activeUid, "states", delKey));
                }

                return { ok: true, txRevision: nextRevision };
              }),
              9500,
              { ok: false, txRevision: 0, error: "Transaksi SDK timeout" }
            );

            if (sdkTxResult.ok) {
              reportFirestoreWriteResult(true);
              return { ok: true, txId: groupTxId, txRevision: sdkTxResult.txRevision };
            }
          } catch (sdkErr: any) {
            reportFirestoreWriteResult(false, sdkErr);
            if (isFirestoreQuotaError(sdkErr)) {
              sdkQuotaExceeded = true;
            }
            // Fall through to atomic REST :commit unless quota exceeded
          }
        }

        if (sdkQuotaExceeded) {
          return {
            ok: false,
            txId: groupTxId,
            txRevision: 0,
            quotaExceeded: true,
            error: "Kuota harian Firestore penuh; dialihkan otomatis ke Database Cadangan.",
          };
        }

        // Atomic Firestore REST documents:commit (also used during page hide/unload keepalive)
        const nextRestRevision = txRevisionRef.current + 1;
        const { writes, deletes } = buildDocEntries(nextRestRevision);
        const restOps: AtomicCommitOperation[] = [
          ...writes.map((w) => ({
            type: "set" as const,
            collectionName: ["users", activeUid, "states"],
            docId: w.docKey,
            data: {
              ...w.payload,
              updatedAt: nowIso,
            },
          })),
          ...deletes.map((delKey) => ({
            type: "delete" as const,
            collectionName: ["users", activeUid, "states"],
            docId: delKey,
          })),
        ];

        let restRes = await firestoreRestCommitWrites(restOps, {
          idToken: sharedToken,
          keepalive: Boolean(options?.keepalive),
          timeoutMs: options?.keepalive ? 5500 : 9500,
        });

        if (restRes.status === 401 && !options?.keepalive) {
          const refreshedTok = await getActiveFirebaseIdToken(true);
          if (refreshedTok && refreshedTok !== sharedToken) {
            restRes = await firestoreRestCommitWrites(restOps, {
              idToken: refreshedTok,
              keepalive: false,
              timeoutMs: 9500,
            });
          }
        }

        if (restRes.ok) {
          return { ok: true, txId: groupTxId, txRevision: nextRestRevision };
        }
        const groupQuotaExceeded = Boolean(
          restRes.quotaExceeded || isFirestoreQuotaError(restRes.error)
        );
        return {
          ok: false,
          txId: groupTxId,
          txRevision: 0,
          authExpired: restRes.status === 401,
          quotaExceeded: groupQuotaExceeded,
          error:
            restRes.status === 401
              ? "Sesi login Google berakhir. Data aman di perangkat ini; silakan login ulang untuk menyinkronkan."
              : restRes.error || "Transaksi commit Firestore gagal",
        };
      };

      for (let gIdx = 0; gIdx < txGroups.length; gIdx++) {
        const group = txGroups[gIdx];
        const isLastGroup = gIdx === txGroups.length - 1;
        const groupRes = await executeAtomicGroup(group, isLastGroup);
        if (!groupRes.ok) {
          setCloudCommitState((prev) => ({
            ...prev,
            status: "error",
            authExpired: Boolean(groupRes.authExpired),
            quotaExceeded: Boolean(groupRes.quotaExceeded),
            lastError: groupRes.error || "Gagal menyimpan transaksi atomis ke database.",
          }));
          return {
            ok: false,
            committedKeys: committedKeysAll,
            txId: finalTxId || undefined,
            txRevision: finalTxRevision,
            authExpired: Boolean(groupRes.authExpired),
            quotaExceeded: Boolean(groupRes.quotaExceeded),
            error: groupRes.error,
          };
        }

        // Update local caches ONLY after this atomic transaction succeeded
        for (const item of group) {
          const cacheKey = `${activeUid}:${item.key}`;
          lastSyncedCloudPayload.set(cacheKey, item.serializedData);
          knownCloudChunkCounts.set(cacheKey, item.chunks ? item.chunks.length : 0);
          committedKeysAll.push(item.key);
        }
        finalTxId = groupRes.txId;
        finalTxRevision = groupRes.txRevision;
        txRevisionRef.current = Math.max(txRevisionRef.current, groupRes.txRevision);
      }

      setCloudCommitState({
        status: "saved",
        lastSavedAtIso: new Date().toISOString(),
        lastTxRevision: finalTxRevision,
        lastSyncedKeys: committedKeysAll,
        lastError: null,
        quotaExceeded: false,
        backupFailoverActive: false,
      });

      return {
        ok: true,
        committedKeys: committedKeysAll,
        txId: finalTxId,
        txRevision: finalTxRevision,
      };
    };

    const queuedPromise = commitTxQueueRef.current.then(runCommitTask, runCommitTask);
    commitTxQueueRef.current = queuedPromise.catch(() => {});
    return queuedPromise;
  };

  const saveStateToCloud = async (
    key: string,
    data: any,
    options?: { keepalive?: boolean }
  ): Promise<boolean> => {
    const res = await commitWorkspaceTransaction(
      { [key]: data },
      { keepalive: options?.keepalive, reason: `single_${key}` }
    );
    return res.ok;
  };

  const publishSyncMeta = async (
    changedKeys: string[],
    options?: { keepalive?: boolean; changedPartitions?: string[] }
  ): Promise<boolean> => {
    if (!hasCloudAccessPermission() || !user) return false;
    const cleanKeys = Array.from(
      new Set(
        (changedKeys || [])
          .map((k) => String(k || "").trim())
          .filter((k) => k && k !== "__sync_meta" && !k.includes("__chunk_"))
      )
    );
    const cleanPartitions = Array.from(
      new Set(
        (options?.changedPartitions || [])
          .map((p) => String(p || "").trim())
          .filter((p) => p && !p.includes("__chunk_"))
      )
    );
    if (cleanKeys.length === 0 && cleanPartitions.length === 0) return true;
    const nextRev = txRevisionRef.current + 1;
    const nowMs = Date.now();
    const txId = `tx_${nowMs}_${Math.random().toString(36).slice(2, 8)}`;
    const metaNonce = `${TAB_SYNC_WRITER_ID}_${nowMs}_${Math.random().toString(36).slice(2, 8)}`;
    const metaPayload = JSON.stringify({
      updatedAtMs: nowMs,
      writerId: TAB_SYNC_WRITER_ID,
      metaNonce,
      txId,
      txRevision: nextRev,
      changedKeys: cleanKeys,
      ...(cleanPartitions.length > 0 ? { changedPartitions: cleanPartitions } : {}),
    });
    const res = await upsertSingleStateDoc(user.uid, "__sync_meta", metaPayload, {
      keepalive: options?.keepalive,
    });
    if (res) {
      txRevisionRef.current = nextRev;
    }
    return res;
  };

  const commitPartitionsTransaction = async (
    partitions: StoragePartitionRecord[],
    options?: {
      keepalive?: boolean;
      reason?: string;
      forcePartitionIds?: string[];
      deletedPartitionIds?: string[];
      changedKeys?: string[];
      idToken?: string | null;
      bypassQuotaCooldown?: boolean;
    }
  ): Promise<AtomicCommitResult> => {
    const runPartitionTask = async (): Promise<AtomicCommitResult> => {
      if (!hasCloudAccessPermission() || !user) {
        setCloudCommitState((prev) => ({
          ...prev,
          status: "local_pending",
          lastError: null,
        }));
        return {
          ok: false,
          committedKeys: [],
          committedPartitionIds: [],
          error: "Sesi cloud belum aktif; partisi diamankan di vault lokal.",
        };
      }

      const activeUid = user.uid;
      const forceSet = new Set(options?.forcePartitionIds || []);
      const deletedSet = new Set(
        (options?.deletedPartitionIds || [])
          .map((id) => String(id || "").trim())
          .filter((id) => id && !id.includes("__chunk_"))
      );

      type PreparedPartitionEntry = {
        partition: StoragePartitionRecord;
        serializedData: string;
        chunks: string[] | null;
        prevChunkCount: number;
        totalBytes: number;
      };

      const preparedPartitions: PreparedPartitionEntry[] = [];
      for (const part of partitions || []) {
        const pid = String(part?.partitionId || "").trim();
        if (!pid || pid.includes("__chunk_")) continue;
        deletedSet.delete(pid);
        const serializedData =
          typeof part.data === "string" ? part.data : JSON.stringify(part.data ?? null);
        const cacheKey = `${activeUid}:${pid}`;
        if (!forceSet.has(pid) && lastSyncedPartitionPayload.get(cacheKey) === serializedData) {
          continue;
        }
        const byteLen =
          serializedData.length <= STATE_SINGLE_DOC_SAFE_CHARS
            ? utf8ByteLength(serializedData)
            : serializedData.length;
        const prevChunkCount = knownPartitionChunkCounts.get(cacheKey) || 0;

        if (
          serializedData.length <= STATE_SINGLE_DOC_SAFE_CHARS &&
          byteLen <= STATE_SINGLE_DOC_SAFE_BYTES
        ) {
          preparedPartitions.push({
            partition: part,
            serializedData,
            chunks: null,
            prevChunkCount,
            totalBytes: byteLen + 320,
          });
        } else {
          const chunks = splitStringIntoSafeChunks(serializedData, 680_000);
          if (chunks.length > STATE_MAX_CHUNK_COUNT) {
            const errMsg = `Ukuran data partisi (${pid}) sangat besar (${chunks.length} chunk, batas ${STATE_MAX_CHUNK_COUNT}). Simpan sebagian lampiran ke arsip terpisah agar tidak terpotong.`;
            console.warn(errMsg);
            setCloudCommitState((prev) => ({
              ...prev,
              status: "error",
              lastError: errMsg,
            }));
            return {
              ok: false,
              committedKeys: [],
              committedPartitionIds: [],
              error: errMsg,
            };
          }
          preparedPartitions.push({
            partition: part,
            serializedData,
            chunks,
            prevChunkCount,
            totalBytes: byteLen + chunks.length * 512,
          });
        }
      }

      const deletesToRun = Array.from(deletedSet);
      if (preparedPartitions.length === 0 && deletesToRun.length === 0) {
        setCloudCommitState((prev) => ({
          ...prev,
          status:
            prev.status === "saving" ||
            prev.status === "idle" ||
            prev.status === "local_pending"
              ? "saved"
              : prev.status,
          lastError: null,
        }));
        return {
          ok: true,
          committedKeys: [],
          committedPartitionIds: [],
          deletedPartitionIds: [],
          txRevision: txRevisionRef.current,
        };
      }

      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        setCloudCommitState((prev) => ({
          ...prev,
          status: "local_pending",
          lastError: null,
          authExpired: false,
        }));
        return {
          ok: false,
          committedKeys: [],
          committedPartitionIds: [],
          error: "Perangkat sedang offline; partisi diamankan lokal.",
        };
      }

      if (!options?.bypassQuotaCooldown && isFirestoreQuotaCooldownActive()) {
        return {
          ok: false,
          committedKeys: [],
          committedPartitionIds: [],
          quotaExceeded: true,
          skippedPrimaryForCooldown: true,
          error:
            "Kuota penyimpanan utama (Firestore) sedang limit; dialihkan otomatis ke Database Cadangan.",
        };
      }

      setCloudCommitState((prev) => ({
        ...prev,
        status: "saving",
        lastError: null,
        authExpired: false,
      }));

      // Batch into safe <= 4.5MB and <= 150 write-op transaction groups
      type GroupBucket = {
        items: PreparedPartitionEntry[];
        deletes: string[];
        estBytes: number;
        opCount: number;
      };
      const txGroups: GroupBucket[] = [];
      let curBucket: GroupBucket = { items: [], deletes: [], estBytes: 0, opCount: 0 };

      for (const item of preparedPartitions) {
        const itemOps = (item.chunks ? item.chunks.length + 1 : 1) + Math.max(0, item.prevChunkCount);
        if (
          curBucket.items.length > 0 &&
          (curBucket.estBytes + item.totalBytes > 4_500_000 || curBucket.opCount + itemOps > 150)
        ) {
          txGroups.push(curBucket);
          curBucket = { items: [item], deletes: [], estBytes: item.totalBytes, opCount: itemOps };
        } else {
          curBucket.items.push(item);
          curBucket.estBytes += item.totalBytes;
          curBucket.opCount += itemOps;
        }
      }
      if (deletesToRun.length > 0) {
        for (const delId of deletesToRun) {
          const prevChunks = knownPartitionChunkCounts.get(`${activeUid}:${delId}`) || 0;
          const delOps = 1 + prevChunks;
          if (curBucket.opCount + delOps > 160 && (curBucket.items.length > 0 || curBucket.deletes.length > 0)) {
            txGroups.push(curBucket);
            curBucket = { items: [], deletes: [delId], estBytes: 512, opCount: delOps };
          } else {
            curBucket.deletes.push(delId);
            curBucket.opCount += delOps;
          }
        }
      }
      if (curBucket.items.length > 0 || curBucket.deletes.length > 0) {
        txGroups.push(curBucket);
      }

      const committedPartitionsAll: string[] = [];
      const deletedPartitionsAll: string[] = [];
      let finalTxId = "";
      let finalTxRevision = txRevisionRef.current;
      const sharedToken =
        options?.idToken !== undefined
          ? options.idToken
          : await getActiveFirebaseIdToken(false).catch(() => null);

      const cleanChangedKeys = Array.from(
        new Set(
          (options?.changedKeys || [])
            .map((k) => String(k || "").trim())
            .filter((k) => k && k !== "__sync_meta" && !k.includes("__chunk_"))
        )
      );

      const executePartitionGroup = async (
        group: GroupBucket,
        includeSyncMeta: boolean
      ): Promise<{
        ok: boolean;
        txId: string;
        txRevision: number;
        error?: string;
        authExpired?: boolean;
        quotaExceeded?: boolean;
      }> => {
        const groupPartIds = group.items.map((g) => g.partition.partitionId);
        const nowMs = Date.now();
        const nowIso = new Date(nowMs).toISOString();
        const groupTxId = `ptx_${nowMs}_${Math.random().toString(36).slice(2, 8)}`;

        const buildGroupOps = (txRevision: number) => {
          const writes: Array<{
            collectionName: string[];
            docId: string;
            payload: Record<string, unknown>;
          }> = [];
          const deletes: Array<{ collectionName: string[]; docId: string }> = [];

          for (const item of group.items) {
            const p = item.partition;
            const dateKeyField = p.dateKey ? p.dateKey : null;
            if (!item.chunks) {
              writes.push({
                collectionName: ["users", activeUid, "partitions"],
                docId: p.partitionId,
                payload: {
                  userId: activeUid,
                  partitionId: p.partitionId,
                  panel: p.panel,
                  kind: p.kind,
                  dateKey: dateKeyField,
                  data: item.serializedData,
                  txId: groupTxId,
                  txRevision,
                  writerId: TAB_SYNC_WRITER_ID,
                },
              });
              for (let c = 0; c < item.prevChunkCount; c++) {
                deletes.push({
                  collectionName: ["users", activeUid, "partitions"],
                  docId: `${p.partitionId}__chunk_${c}`,
                });
              }
            } else {
              item.chunks.forEach((chunkStr, idx) => {
                const chunkDocId = `${p.partitionId}__chunk_${idx}`;
                writes.push({
                  collectionName: ["users", activeUid, "partitions"],
                  docId: chunkDocId,
                  payload: {
                    userId: activeUid,
                    partitionId: chunkDocId,
                    panel: p.panel,
                    kind: "chunk",
                    dateKey: dateKeyField,
                    data: chunkStr,
                    txId: groupTxId,
                    txRevision,
                    writerId: TAB_SYNC_WRITER_ID,
                  },
                });
              });
              const manifestPayload = JSON.stringify({
                __chunked: true,
                version: 1,
                chunks: item.chunks.length,
                totalLength: item.serializedData.length,
                updatedAtMs: nowMs,
                txId: groupTxId,
                txRevision,
              });
              writes.push({
                collectionName: ["users", activeUid, "partitions"],
                docId: p.partitionId,
                payload: {
                  userId: activeUid,
                  partitionId: p.partitionId,
                  panel: p.panel,
                  kind: p.kind,
                  dateKey: dateKeyField,
                  data: manifestPayload,
                  txId: groupTxId,
                  txRevision,
                  writerId: TAB_SYNC_WRITER_ID,
                },
              });
              for (let c = item.chunks.length; c < item.prevChunkCount; c++) {
                deletes.push({
                  collectionName: ["users", activeUid, "partitions"],
                  docId: `${p.partitionId}__chunk_${c}`,
                });
              }
            }
          }

          for (const delPid of group.deletes) {
            deletes.push({
              collectionName: ["users", activeUid, "partitions"],
              docId: delPid,
            });
            const prevChunks = knownPartitionChunkCounts.get(`${activeUid}:${delPid}`) || 0;
            for (let c = 0; c < prevChunks; c++) {
              deletes.push({
                collectionName: ["users", activeUid, "partitions"],
                docId: `${delPid}__chunk_${c}`,
              });
            }
          }

          if (includeSyncMeta) {
            const metaNonce = `${TAB_SYNC_WRITER_ID}_${nowMs}_${Math.random()
              .toString(36)
              .slice(2, 8)}`;
            const allChangedPids = Array.from(
              new Set([...committedPartitionsAll, ...groupPartIds, ...deletedPartitionsAll, ...group.deletes])
            );
            const metaPayload = JSON.stringify({
              updatedAtMs: nowMs,
              writerId: TAB_SYNC_WRITER_ID,
              metaNonce,
              txId: groupTxId,
              txRevision,
              reason: options?.reason || "partition_atomic_commit",
              changedKeys: cleanChangedKeys.length > 0 ? cleanChangedKeys : ["profile"],
              changedPartitions: allChangedPids,
            });
            writes.push({
              collectionName: ["users", activeUid, "states"],
              docId: "__sync_meta",
              payload: {
                userId: activeUid,
                stateKey: "__sync_meta",
                data: metaPayload,
                txId: groupTxId,
                txRevision,
                writerId: TAB_SYNC_WRITER_ID,
              },
            });
          }

          return { writes, deletes };
        };

        let sdkQuotaExceeded = false;
        if (!options?.keepalive) {
          try {
            const nextBatchRevision = txRevisionRef.current + 1;
            const { writes, deletes } = buildGroupOps(nextBatchRevision);
            const batch = writeBatch(db);
            for (const w of writes) {
              const ref = doc(db, w.collectionName[0], w.collectionName[1], w.collectionName[2], w.docId);
              batch.set(ref, {
                ...w.payload,
                updatedAt: serverTimestamp(),
              });
            }
            for (const del of deletes) {
              batch.delete(
                doc(db, del.collectionName[0], del.collectionName[1], del.collectionName[2], del.docId)
              );
            }
            const sdkTxResult = await fetchWithTimeout<{
              ok: boolean;
              txRevision: number;
              error?: string;
            }>(
              batch.commit().then(() => ({ ok: true, txRevision: nextBatchRevision })),
              5000,
              { ok: false, txRevision: 0, error: "Batch partisi SDK timeout" }
            );
            if (sdkTxResult.ok) {
              reportFirestoreWriteResult(true);
              return { ok: true, txId: groupTxId, txRevision: sdkTxResult.txRevision };
            }
          } catch (sdkErr: any) {
            reportFirestoreWriteResult(false, sdkErr);
            if (isFirestoreQuotaError(sdkErr)) {
              sdkQuotaExceeded = true;
            }
          }
        }

        if (sdkQuotaExceeded) {
          return {
            ok: false,
            txId: groupTxId,
            txRevision: 0,
            quotaExceeded: true,
            error: "Kuota harian Firestore penuh; dialihkan otomatis ke Database Cadangan.",
          };
        }

        const nextRestRevision = txRevisionRef.current + 1;
        const { writes, deletes } = buildGroupOps(nextRestRevision);
        const restOps: AtomicCommitOperation[] = [
          ...writes.map((w) => ({
            type: "set" as const,
            collectionName: w.collectionName,
            docId: w.docId,
            data: {
              ...w.payload,
              updatedAt: nowIso,
            },
          })),
          ...deletes.map((del) => ({
            type: "delete" as const,
            collectionName: del.collectionName,
            docId: del.docId,
          })),
        ];

        let restRes = await firestoreRestCommitWrites(restOps, {
          idToken: sharedToken,
          keepalive: Boolean(options?.keepalive),
          timeoutMs: options?.keepalive ? 4500 : 6000,
        });

        if (restRes.status === 401 && !options?.keepalive) {
          const refreshedTok = await getActiveFirebaseIdToken(true);
          if (refreshedTok && refreshedTok !== sharedToken) {
            restRes = await firestoreRestCommitWrites(restOps, {
              idToken: refreshedTok,
              keepalive: false,
              timeoutMs: 6000,
            });
          }
        }

        if (restRes.ok) {
          return { ok: true, txId: groupTxId, txRevision: nextRestRevision };
        }
        const groupQuotaExceeded = Boolean(
          restRes.quotaExceeded || isFirestoreQuotaError(restRes.error)
        );
        return {
          ok: false,
          txId: groupTxId,
          txRevision: 0,
          authExpired: restRes.status === 401,
          quotaExceeded: groupQuotaExceeded,
          error:
            restRes.status === 401
              ? "Sesi login Google berakhir. Data aman di perangkat ini; silakan login ulang untuk menyinkronkan."
              : restRes.error || "Transaksi commit partisi Firestore gagal",
        };
      };

      for (let gIdx = 0; gIdx < txGroups.length; gIdx++) {
        const group = txGroups[gIdx];
        const isLastGroup = gIdx === txGroups.length - 1;
        const groupRes = await executePartitionGroup(group, isLastGroup);
        if (!groupRes.ok) {
          setCloudCommitState((prev) => ({
            ...prev,
            status: "error",
            authExpired: Boolean(groupRes.authExpired),
            quotaExceeded: Boolean(groupRes.quotaExceeded),
            lastError: groupRes.error || "Gagal menyimpan transaksi partisi ke database.",
          }));
          return {
            ok: false,
            committedKeys: cleanChangedKeys,
            committedPartitionIds: committedPartitionsAll,
            deletedPartitionIds: deletedPartitionsAll,
            txId: finalTxId || undefined,
            txRevision: finalTxRevision,
            authExpired: Boolean(groupRes.authExpired),
            quotaExceeded: Boolean(groupRes.quotaExceeded),
            error: groupRes.error,
          };
        }

        for (const item of group.items) {
          const cacheKey = `${activeUid}:${item.partition.partitionId}`;
          lastSyncedPartitionPayload.set(cacheKey, item.serializedData);
          knownPartitionChunkCounts.set(cacheKey, item.chunks ? item.chunks.length : 0);
          committedPartitionsAll.push(item.partition.partitionId);
        }
        for (const delId of group.deletes) {
          const cacheKey = `${activeUid}:${delId}`;
          lastSyncedPartitionPayload.delete(cacheKey);
          knownPartitionChunkCounts.delete(cacheKey);
          deletedPartitionsAll.push(delId);
        }
        finalTxId = groupRes.txId;
        finalTxRevision = groupRes.txRevision;
        txRevisionRef.current = Math.max(txRevisionRef.current, groupRes.txRevision);
      }

      setCloudCommitState({
        status: "saved",
        lastSavedAtIso: new Date().toISOString(),
        lastTxRevision: finalTxRevision,
        lastSyncedKeys: cleanChangedKeys.length > 0 ? cleanChangedKeys : committedPartitionsAll,
        lastError: null,
        quotaExceeded: false,
        backupFailoverActive: false,
      });

      return {
        ok: true,
        committedKeys: cleanChangedKeys,
        committedPartitionIds: committedPartitionsAll,
        deletedPartitionIds: deletedPartitionsAll,
        txId: finalTxId,
        txRevision: finalTxRevision,
      };
    };

    const queuedPromise = commitTxQueueRef.current.then(runPartitionTask, runPartitionTask);
    commitTxQueueRef.current = queuedPromise.catch(() => {});
    return queuedPromise;
  };

  const loadStateFromCloudDetailed = async (
    key: string,
    options?: { idToken?: string | null }
  ): Promise<{
    status: "found" | "missing" | "error";
    data: any | null;
    updatedAtMs?: number;
    serverUpdateTimeMs?: number;
  }> => {
    if (!hasCloudAccessPermission() || !user) return { status: "error", data: null };

    const sharedIdToken =
      options?.idToken !== undefined
        ? options.idToken
        : await getActiveFirebaseIdToken(false).catch(() => null);

    const parseRawStateValue = (rawData: any, shouldCache = true) => {
      const cacheKey = `${user.uid}:${key}`;
      if (typeof rawData === "string") {
        if (shouldCache) lastSyncedCloudPayload.set(cacheKey, rawData);
        try {
          return JSON.parse(rawData);
        } catch {
          return rawData;
        }
      }
      if (shouldCache) {
        try {
          lastSyncedCloudPayload.set(cacheKey, JSON.stringify(rawData));
        } catch {}
      }
      return rawData;
    };

    const headRes = await readSingleStateDocRaw(user.uid, key, sharedIdToken);
    if (headRes.status !== "found") {
      return { status: headRes.status, data: null };
    }

    const headParsed = parseRawStateValue(headRes.rawData, false);
    if (
      headParsed &&
      typeof headParsed === "object" &&
      headParsed.__chunked === true &&
      Number.isFinite(Number(headParsed.chunks))
    ) {
      const chunkCount = Math.min(
        STATE_MAX_CHUNK_COUNT,
        Math.max(0, Math.floor(Number(headParsed.chunks)))
      );
      if (chunkCount <= 0) {
        return { status: "error", data: null };
      }

      const chunkResults = await Promise.all(
        Array.from({ length: chunkCount }, (_, i) =>
          readSingleStateDocRaw(user.uid, `${key}__chunk_${i}`, sharedIdToken)
        )
      );

      if (chunkResults.some((r) => r.status !== "found" || typeof r.rawData !== "string")) {
        console.warn(`Sebagian chunk Firestore (${key}) belum lengkap saat dimuat.`);
        return { status: "error", data: null };
      }

      const fullRaw = chunkResults.map((r) => String(r.rawData || "")).join("");
      const cacheKey = `${user.uid}:${key}`;
      lastSyncedCloudPayload.set(cacheKey, fullRaw);
      knownCloudChunkCounts.set(cacheKey, chunkCount);
      let fullParsed: any = fullRaw;
      try {
        fullParsed = JSON.parse(fullRaw);
      } catch {
        fullParsed = fullRaw;
      }
      return {
        status: "found",
        data: fullParsed,
        updatedAtMs: headRes.updatedAtMs || 0,
        serverUpdateTimeMs: headRes.serverUpdateTimeMs || 0,
      };
    }

    const cacheKey = `${user.uid}:${key}`;
    knownCloudChunkCounts.set(cacheKey, 0);
    if (key === "__sync_meta" && headParsed && typeof headParsed === "object" && typeof headParsed.txRevision === "number") {
      txRevisionRef.current = Math.max(txRevisionRef.current, headParsed.txRevision);
    }
    if (typeof headRes.rawData === "string") {
      lastSyncedCloudPayload.set(cacheKey, headRes.rawData);
    } else {
      try {
        lastSyncedCloudPayload.set(cacheKey, JSON.stringify(headRes.rawData));
      } catch {}
    }

    return {
      status: "found",
      data: headParsed,
      updatedAtMs: headRes.updatedAtMs || 0,
      serverUpdateTimeMs: headRes.serverUpdateTimeMs || 0,
    };
  };

  const loadStateFromCloud = async (key: string) => {
    const detailed = await loadStateFromCloudDetailed(key);
    return detailed.status === "found" ? detailed.data : null;
  };

  const loadAllPartitionsFromCloud = async (options?: {
    idToken?: string | null;
  }): Promise<PartitionCloudLoadResult> => {
    if (!hasCloudAccessPermission() || !user) {
      return { status: "error", partitions: [], maxUpdatedAtMs: 0, rawSerializedById: {} };
    }
    const activeUid = user.uid;
    const sharedToken =
      options?.idToken !== undefined
        ? options.idToken
        : await getActiveFirebaseIdToken(false).catch(() => null);

    let rawDocs: Array<Record<string, any>> | null = null;
    try {
      const restList = await firestoreRestListCollection(["users", activeUid, "partitions"], {
        idToken: sharedToken,
        pageSize: 300,
        maxPages: 25,
        timeoutMs: 8500,
      });
      if (restList.ok && Array.isArray(restList.data)) {
        rawDocs = restList.data;
      }
    } catch {}

    if (rawDocs === null) {
      try {
        const sdkSnap = await fetchWithTimeout<any>(
          getDocs(collection(db, "users", activeUid, "partitions")),
          7000,
          null
        );
        if (sdkSnap && Array.isArray(sdkSnap.docs)) {
          rawDocs = sdkSnap.docs.map((d: any) => ({ id: d.id, ...d.data() }));
        }
      } catch {}
    }

    if (rawDocs === null) {
      return { status: "error", partitions: [], maxUpdatedAtMs: 0, rawSerializedById: {} };
    }

    const decoded = decodePartitionDocsToRecords(rawDocs);
    for (const [pid, ser] of Object.entries(decoded.rawSerializedById)) {
      lastSyncedPartitionPayload.set(`${activeUid}:${pid}`, ser);
    }
    for (const [pid, cnt] of Object.entries(decoded.chunkCountById)) {
      knownPartitionChunkCounts.set(`${activeUid}:${pid}`, cnt);
    }

    return {
      status: decoded.partitions.length > 0 ? "found" : "empty",
      partitions: decoded.partitions,
      maxUpdatedAtMs: decoded.maxUpdatedAtMs,
      rawSerializedById: decoded.rawSerializedById,
    };
  };

  const loadSpecificPartitionsFromCloud = async (
    partitionIds: string[],
    options?: { idToken?: string | null }
  ): Promise<StoragePartitionRecord[]> => {
    if (!hasCloudAccessPermission() || !user || !Array.isArray(partitionIds) || partitionIds.length === 0) {
      return [];
    }
    const activeUid = user.uid;
    const cleanIds = Array.from(
      new Set(
        partitionIds
          .map((id) => String(id || "").trim())
          .filter((id) => id && !id.includes("__chunk_"))
      )
    );
    if (cleanIds.length === 0) return [];

    const sharedToken =
      options?.idToken !== undefined
        ? options.idToken
        : await getActiveFirebaseIdToken(false).catch(() => null);

    const readOneDoc = async (docId: string): Promise<Record<string, any> | null> => {
      try {
        const rest = await firestoreRestGetDoc(["users", activeUid, "partitions"], docId, {
          idToken: sharedToken,
          timeoutMs: 5500,
        });
        if (rest.ok && rest.data) {
          return { id: docId, ...rest.data, _updateTime: rest.updateTime };
        }
        if (rest.notFound) return null;
      } catch {}
      try {
        const snap = await fetchWithTimeout<any>(
          getDocFromServer(doc(db, "users", activeUid, "partitions", docId)),
          4500,
          null
        );
        if (snap && snap.exists()) return { id: snap.id, ...snap.data() };
      } catch {}
      return null;
    };

    const headDocs = (await Promise.all(cleanIds.map((pid) => readOneDoc(pid)))).filter(
      Boolean
    ) as Array<Record<string, any>>;

    const extraChunkIds: string[] = [];
    for (const hd of headDocs) {
      if (typeof hd.data === "string") {
        try {
          const parsed = JSON.parse(hd.data);
          if (parsed?.__chunked === true && Number.isFinite(Number(parsed.chunks))) {
            const cnt = Math.min(STATE_MAX_CHUNK_COUNT, Math.max(0, Math.floor(Number(parsed.chunks))));
            const baseId = String(hd.partitionId || hd.id || "");
            for (let i = 0; i < cnt; i++) {
              extraChunkIds.push(`${baseId}__chunk_${i}`);
            }
          }
        } catch {}
      }
    }

    const chunkDocs =
      extraChunkIds.length > 0
        ? ((await Promise.all(extraChunkIds.map((cid) => readOneDoc(cid)))).filter(Boolean) as Array<
            Record<string, any>
          >)
        : [];

    const decoded = decodePartitionDocsToRecords([...headDocs, ...chunkDocs]);
    for (const [pid, ser] of Object.entries(decoded.rawSerializedById)) {
      lastSyncedPartitionPayload.set(`${activeUid}:${pid}`, ser);
    }
    for (const [pid, cnt] of Object.entries(decoded.chunkCountById)) {
      knownPartitionChunkCounts.set(`${activeUid}:${pid}`, cnt);
    }
    return decoded.partitions;
  };

  const loadAllLegacyStatesFromCloud = async (options?: {
    idToken?: string | null;
  }): Promise<{
    status: "found" | "empty" | "error";
    docs: Array<Record<string, any>>;
    maxUpdatedAtMs: number;
  }> => {
    if (!hasCloudAccessPermission() || !user) {
      return { status: "error", docs: [], maxUpdatedAtMs: 0 };
    }
    const activeUid = user.uid;
    const sharedToken =
      options?.idToken !== undefined
        ? options.idToken
        : await getActiveFirebaseIdToken(false).catch(() => null);

    let rawDocs: Array<Record<string, any>> | null = null;
    try {
      const restList = await firestoreRestListCollection(["users", activeUid, "states"], {
        idToken: sharedToken,
        pageSize: 300,
        maxPages: 15,
        timeoutMs: 8500,
      });
      if (restList.ok && Array.isArray(restList.data)) {
        rawDocs = restList.data;
      }
    } catch {}

    if (rawDocs === null) {
      try {
        const sdkSnap = await fetchWithTimeout<any>(
          getDocs(collection(db, "users", activeUid, "states")),
          7000,
          null
        );
        if (sdkSnap && Array.isArray(sdkSnap.docs)) {
          rawDocs = sdkSnap.docs.map((d: any) => ({ id: d.id, ...d.data() }));
        }
      } catch {}
    }

    if (rawDocs === null) {
      return { status: "error", docs: [], maxUpdatedAtMs: 0 };
    }

    let maxUpdatedAtMs = 0;
    for (const d of rawDocs) {
      const ts = d?._updateTime
        ? new Date(d._updateTime).getTime() || 0
        : typeof d?.updatedAt?.seconds === "number"
        ? d.updatedAt.seconds * 1000
        : d?.updatedAt
        ? new Date(d.updatedAt).getTime() || 0
        : 0;
      if (ts > maxUpdatedAtMs) maxUpdatedAtMs = ts;
    }

    return {
      status: rawDocs.length > 0 ? "found" : "empty",
      docs: rawDocs,
      maxUpdatedAtMs,
    };
  };

  const isCloudActive =
    user !== null &&
    !isDemo &&
    (isMainAdminEmail(user.email) || isWithinUserAccessWindow(userProfile));

  return (
    <AuthContext.Provider value={{
      user,
      userProfile,
      loading,
      signInWithGoogle,
      signInWithGoogleRedirect,
      cancelPendingGoogleSignIn,
      signOutUser,
      isCloudActive,
      tabSyncWriterId: TAB_SYNC_WRITER_ID,
      cloudCommitState,
      markCloudCommitPending,
      markCloudCommitLocalFastSaved,
      markCloudCommitBackupSaved,
      clearCloudCommitAuthExpired,
      commitWorkspaceTransaction,
      commitPartitionsTransaction,
      saveStateToCloud,
      publishSyncMeta,
      loadStateFromCloud,
      loadStateFromCloudDetailed,
      loadAllPartitionsFromCloud,
      loadSpecificPartitionsFromCloud,
      loadAllLegacyStatesFromCloud,
      registerUser,
      updateOwnProfileDetails,
      registerCustomUser,
      resendVerificationCode,
      verifyRegistrationCode,
      registerThreeRoles,
      loginWithEmailPassword,
      resetUserPassword,
      refreshUserProfile,
      authError,
      setAuthError,
      cloudSyncStatus,
      cloudSyncError,
      retryCloudRegistration,
      domainAuthInfo,
      recheckDomainAndSignIn,
      appCheckStatus,
      recheckAppCheckAndSignIn,
      simulateAdminLogin,
      isDemo,
      demoSecondsLeft,
      demoNotice,
      clearDemoNotice,
      loginDemoAccount,
      forceCancelLoading,
      resetStuckSession
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};
