import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { onAuthStateChanged, User } from "firebase/auth";
import {
  collection,
  onSnapshot,
  getDocsFromServer,
  doc,
  setDoc,
  deleteDoc,
  serverTimestamp,
} from "firebase/firestore";
import {
  auth,
  db,
  firestoreRestDeleteDoc,
  firestoreRestGetDoc,
  firestoreRestListCollection,
  firestoreRestUpsertDoc,
  firestoreRestCommitWrites,
  getActiveFirebaseIdToken,
  reportFirestoreWriteResult,
  stripUndefinedDeep,
  AtomicCommitOperation,
} from "../lib/firebase.ts";
import { NOTIF_MESSAGES } from "../lib/notifications.ts";
import {
  decodePartitionDocsToRecords,
  extractWorkspacePartitions,
  reassembleWorkspaceFromPartitions,
} from "../lib/storagePartitions.ts";
import {
  DEFAULT_WAITING_NOTE,
  GLOBAL_ACCESS_RESET_FLOOR_MS,
  REVOKED_ACCESS_WAITING_NOTE,
  getActiveAccessResetFloorMs,
  getEmailAccDocId,
  isMainAdminEmail,
  isWithinUserAccessWindow,
  syncUserToRealtimeHub,
  deleteUserFromRealtimeHub,
  updateActiveAccessResetFloor,
  useAuth,
} from "../context/AuthContext.tsx";
import AdminNeonUsersView from "./AdminNeonUsersView";
import {
  Search,
  Download,
  UserCheck,
  Ban,
  Play,
  Pause,
  Shield,
  Trash2,
  RotateCcw,
  RefreshCw,
  Save,
  X,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Smartphone,
  Tablet,
  Monitor,
  Camera,
  ChevronDown,
  ChevronUp,
  ArrowLeft,
  Database,
  Upload,
  ShieldCheck,
  BellRing,
  Clock,
  History,
  FileSpreadsheet,
  Sliders,
  Lock,
  UserPlus,
  MoreHorizontal,
} from "lucide-react";
import { DeviceRecord, formatDeviceShortLabel } from "../lib/deviceTracker.ts";
import { downloadUsersCsv } from "../lib/googleSheetsSync.ts";
import { DEFAULT_SIGNATURE_CONFIG, SPPGProfile } from "../types.ts";
import {
  AllUsersBackupEntry,
  AllUsersBackupEnvelope,
  compactDocArchivesForCloud,
  compactSavedPeriodsForCloud,
  decodeStateRecordMapToWorkspace,
  downloadJsonBackupFile,
  hasMeaningfulWorkspaceData,
  nonDestructiveMergeWorkspaces,
  parseBackupJsonFile,
  SingleUserBackupEnvelope,
  USER_CLOUD_STATE_KEYS,
  UserWorkspaceSnapshot,
  WORKSPACE_SCHEMA_VERSION,
} from "../lib/workspaceBackup.ts";
import SpreadsheetUserSyncCard from "./SpreadsheetUserSyncCard.tsx";
import BackupDatabaseSetupModal from "./BackupDatabaseSetupModal.tsx";

const ADMIN_EMPTY_PROFILE_FALLBACK: SPPGProfile = {
  idSPPG: "",
  namaLembaga: "",
  alamat: "",
  kabKota: "",
  provinsi: "",
  noHpSPPI: "",
  namaKepala: "",
  namaAhliGizi: "",
  namaYayasan: "",
  ketuaYayasan: "",
  namaAkuntan: "",
  namaChef: "",
  namaAsistenLapangan: "",
  tahunAnggaran: "2026",
  periodeDates: [],
  awalPeriodeBerikutnya: "",
  ttdConfig: DEFAULT_SIGNATURE_CONFIG,
};

interface AdminAccessRequestNotification {
  id: string;
  uid: string;
  email: string;
  namaLengkap: string;
  profesi: string;
  namaSPPG: string;
  noHp: string;
  kind: "new_registration" | "access_requested" | "identity_update";
  timestamp: string;
}

const isDeviceCurrentlyOnline = (d: DeviceRecord): boolean => {
  if (!d || d.isOnline === false) return false;
  const lastMs = d.lastSeenAt ? new Date(d.lastSeenAt).getTime() : 0;
  if (!lastMs || Number.isNaN(lastMs)) return Boolean(d.isOnline);
  return Date.now() - lastMs <= 2 * 60 * 1000;
};

const deleteDeviceFromRealtimeHub = async (deviceId: string): Promise<void> => {
  try {
    const idToken = await getActiveFirebaseIdToken(false).catch(() => null);
    if (!idToken) return;
    await fetch("/api/realtime/delete-device", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ deviceId }),
    });
  } catch {}
};

interface AdminPanelProps {
  onClose: () => void;
  globalLogoUrl?: string | null;
  onUploadGlobalLogo?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onResetGlobalLogo?: () => void;
  adminEmail?: string;
  initialOpenBackupSetup?: boolean;
  onConsumedOpenBackupSetup?: () => void;
  onBackupDbConfigChanged?: () => void;
  onRetryPrimarySync?: () => Promise<void> | void;
  onSyncAllToNeon?: () => Promise<{
    ok: boolean;
    syncedCount?: number;
    projectedRows?: number;
    neonOk?: boolean;
    error?: string;
  }>;
}

type StatusFilter =
  | "semua"
  | "menunggu"
  | "aktif"
  | "belum_batas_waktu"
  | "kedaluwarsa"
  | "diblokir";
type AdminPanelView = "users" | "neon_users" | "audit_logs";

type AuditCategory =
  | "acc"
  | "penangguhan"
  | "pemblokiran"
  | "perpanjangan"
  | "kuota_kontrol"
  | "pendaftaran"
  | "aksi_massal"
  | "reset_data"
  | "penghapusan";

type AuditCategoryFilter = "semua" | AuditCategory;

interface AuditChangeDetail {
  field: string;
  before: string;
  after: string;
}

interface AuditLogEntry {
  id: string;
  timestamp: string;
  timestampMs: number;
  category: AuditCategory;
  actionLabel: string;
  actorUid: string;
  actorName: string;
  actorEmail: string;
  actorRole: string;
  targetUid: string;
  targetEmail: string;
  targetName: string;
  targetSppg: string;
  summary: string;
  changes: AuditChangeDetail[];
}

const AUDIT_CATEGORY_META: Record<
  AuditCategory,
  { label: string; badgeClass: string }
> = {
  acc: {
    label: "ACC",
    badgeClass: "bg-emerald-100 text-emerald-800 border-emerald-200",
  },
  penangguhan: {
    label: "Penangguhan",
    badgeClass: "bg-amber-100 text-amber-800 border-amber-200",
  },
  pemblokiran: {
    label: "Pemblokiran",
    badgeClass: "bg-rose-100 text-rose-800 border-rose-200",
  },
  perpanjangan: {
    label: "Perpanjangan",
    badgeClass: "bg-sky-100 text-sky-800 border-sky-200",
  },
  kuota_kontrol: {
    label: "Kuota & Kontrol",
    badgeClass: "bg-indigo-100 text-indigo-800 border-indigo-200",
  },
  pendaftaran: {
    label: "Pendaftaran Baru",
    badgeClass: "bg-teal-100 text-teal-800 border-teal-200",
  },
  aksi_massal: {
    label: "Aksi Massal",
    badgeClass: "bg-purple-100 text-purple-800 border-purple-200",
  },
  reset_data: {
    label: "Reset Data",
    badgeClass: "bg-orange-100 text-orange-800 border-orange-200",
  },
  penghapusan: {
    label: "Penghapusan",
    badgeClass: "bg-red-100 text-red-900 border-red-200",
  },
};

const EMPTY_AUDIT_COUNTS: Record<string, number> = {
  semua: 0,
  acc: 0,
  penangguhan: 0,
  pemblokiran: 0,
  perpanjangan: 0,
  kuota_kontrol: 0,
  pendaftaran: 0,
  aksi_massal: 0,
  reset_data: 0,
  penghapusan: 0,
};

const computeAuditCounts = (logs: AuditLogEntry[]): Record<string, number> => {
  const counts: Record<string, number> = { ...EMPTY_AUDIT_COUNTS, semua: logs.length };
  logs.forEach((item) => {
    if (item?.category && item.category in counts) {
      counts[item.category] += 1;
    }
  });
  return counts;
};

interface UserDraft {
  mulaiPada: string;
  berakhirPada: string;
  keterangan: string;
  kuotaPerangkat: number;
  kontrolAkses: "standar" | "terbatas" | "baca_saja" | "penuh";
}

const fetchWithTimeout = <T,>(promise: Promise<T>, timeoutMs: number, defaultValue: T): Promise<T> => {
  return Promise.race([
    promise,
    new Promise<T>((resolve) => setTimeout(() => resolve(defaultValue), timeoutMs)),
  ]);
};

const DELETED_EMAIL_TTL_MS = 10 * 60 * 1000; // 10 menit — mencegah cache lokal menyembunyikan email yang login ulang

const getDeletedTenantEmailMap = (): Record<string, number> => {
  try {
    const raw = localStorage.getItem("deleted_tenant_emails");
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    const now = Date.now();
    // Migrate legacy permanent string[] format by expiring it so re-logging emails are never permanently hidden
    if (Array.isArray(parsed)) {
      localStorage.removeItem("deleted_tenant_emails");
      return {};
    }
    if (parsed && typeof parsed === "object") {
      const cleaned: Record<string, number> = {};
      let mutated = false;
      for (const [k, v] of Object.entries(parsed)) {
        const em = String(k).toLowerCase().trim();
        const ts = Number(v);
        if (em && Number.isFinite(ts) && now - ts < DELETED_EMAIL_TTL_MS) {
          cleaned[em] = ts;
        } else {
          mutated = true;
        }
      }
      if (mutated) {
        localStorage.setItem("deleted_tenant_emails", JSON.stringify(cleaned));
      }
      return cleaned;
    }
  } catch {}
  return {};
};

export const getDeletedTenantEmails = (): Set<string> => {
  return new Set(Object.keys(getDeletedTenantEmailMap()));
};

export const addDeletedTenantEmail = (email: string) => {
  if (!email) return;
  const map = getDeletedTenantEmailMap();
  map[email.toLowerCase().trim()] = Date.now();
  try {
    localStorage.setItem("deleted_tenant_emails", JSON.stringify(map));
  } catch {}
};

export const removeDeletedTenantEmail = (email: string) => {
  if (!email) return;
  const clean = email.toLowerCase().trim();
  const map = getDeletedTenantEmailMap();
  if (clean in map) {
    delete map[clean];
    try {
      localStorage.setItem("deleted_tenant_emails", JSON.stringify(map));
    } catch {}
  }
};

const getTodayIsoLocal = (): string => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
    now.getDate()
  ).padStart(2, "0")}`;
};

const addDurationToDateIso = (
  baseIso: string | undefined,
  delta: { days?: number; months?: number; years?: number }
): string => {
  const todayIso = getTodayIsoLocal();
  const baseStr = baseIso && /^\d{4}-\d{2}-\d{2}$/.test(baseIso) && baseIso >= todayIso ? baseIso : todayIso;
  const [y, m, d] = baseStr.split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  if (delta.days) dt.setDate(dt.getDate() + delta.days);
  if (delta.months) dt.setMonth(dt.getMonth() + delta.months);
  if (delta.years) dt.setFullYear(dt.getFullYear() + delta.years);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(
    dt.getDate()
  ).padStart(2, "0")}`;
};

const getTimestampMs = (ts: any): number => {
  if (!ts) return 0;
  try {
    if (typeof ts?.seconds === "number") return ts.seconds * 1000;
    if (typeof ts?.toDate === "function") return ts.toDate().getTime();
    const d = new Date(ts);
    return Number.isNaN(d.getTime()) ? 0 : d.getTime();
  } catch {
    return 0;
  }
};

const formatDateTimeId = (ts: any): string => {
  const ms = getTimestampMs(ts);
  if (!ms) return "—";
  try {
    const dt = new Date(ms);
    const datePart = dt.toLocaleDateString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
    const timePart = dt
      .toLocaleTimeString("id-ID", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      })
      .replace(":", ".");
    return `${datePart}, ${timePart}`;
  } catch {
    return "—";
  }
};

const getEffectiveCategory = (
  u: any,
  todayIso: string
): "menunggu" | "aktif" | "kedaluwarsa" | "diblokir" => {
  if (isMainAdminEmail(u?.email)) {
    return String(u?.statusPersetujuan || "aktif").toLowerCase() === "diblokir"
      ? "diblokir"
      : "aktif";
  }
  const rawStatus = String(u?.statusPersetujuan || "menunggu").toLowerCase();
  if (rawStatus === "diblokir") return "diblokir";
  if (rawStatus === "menunggu" || rawStatus === "pending") return "menunggu";
  const berakhir = typeof u?.berakhirPada === "string" ? u.berakhirPada.trim() : "";
  if (berakhir && /^\d{4}-\d{2}-\d{2}$/.test(berakhir) && todayIso > berakhir) {
    return "kedaluwarsa";
  }
  return "aktif";
};

const isScheduledInFuture = (u: any, todayIso: string): boolean => {
  if (isMainAdminEmail(u?.email)) return false;
  if (String(u?.statusPersetujuan || "").toLowerCase() !== "aktif") return false;
  const mulai = typeof u?.mulaiPada === "string" ? u.mulaiPada.trim() : "";
  return Boolean(mulai && /^\d{4}-\d{2}-\d{2}$/.test(mulai) && todayIso < mulai);
};

const hasNoTimeLimit = (u: any): boolean => {
  if (!u || isMainAdminEmail(u?.email)) return false;
  const berakhir = typeof u?.berakhirPada === "string" ? u.berakhirPada.trim() : "";
  return !berakhir || !/^\d{4}-\d{2}-\d{2}$/.test(berakhir);
};

const getRemainingDaysToIso = (targetIso: string, todayIso: string): number | null => {
  if (!targetIso || !/^\d{4}-\d{2}-\d{2}$/.test(targetIso)) return null;
  const [ty, tm, td] = targetIso.split("-").map(Number);
  const [ny, nm, nd] = todayIso.split("-").map(Number);
  const targetMs = Date.UTC(ty, (tm || 1) - 1, td || 1);
  const todayMs = Date.UTC(ny, (nm || 1) - 1, nd || 1);
  return Math.round((targetMs - todayMs) / (24 * 60 * 60 * 1000));
};

interface ParsedAuthAccountInput {
  email: string;
  uid?: string;
  namaLengkap?: string;
}

interface ParsedAuthInputSummary {
  accounts: ParsedAuthAccountInput[];
  truncatedLineCount: number;
  truncatedSamples: string[];
}

const VALID_COMPLETE_EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const COMPLETE_FIREBASE_UID_RE = /^[a-zA-Z0-9]{20,40}$/;

const parseFirebaseAuthUsersInput = (rawText: string): ParsedAuthInputSummary => {
  const byEmail = new Map<string, ParsedAuthAccountInput>();
  const truncatedSamples: string[] = [];
  let truncatedLineCount = 0;

  const trimmed = String(rawText || "").trim();
  if (!trimmed) {
    return { accounts: [], truncatedLineCount: 0, truncatedSamples: [] };
  }

  // 1. Support JSON export from Firebase CLI (`firebase auth:export --format=json`) or raw JSON array
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const parsedJson = JSON.parse(trimmed);
      const list = Array.isArray(parsedJson)
        ? parsedJson
        : Array.isArray(parsedJson?.users)
        ? parsedJson.users
        : [];
      if (list.length > 0) {
        list.forEach((item: any) => {
          const em = String(item?.email || "").toLowerCase().trim();
          if (!em || !em.includes("@") || em.includes("...")) return;
          const uidCandidate = String(item?.localId || item?.uid || "").trim();
          const safeUid =
            uidCandidate &&
            !uidCandidate.endsWith("...") &&
            !uidCandidate.endsWith("…") &&
            /^[a-zA-Z0-9_-]{3,128}$/.test(uidCandidate)
              ? uidCandidate
              : undefined;
          const namaLengkap =
            typeof item?.displayName === "string" && item.displayName.trim()
              ? item.displayName.trim().slice(0, 160)
              : undefined;
          if (!byEmail.has(em)) {
            byEmail.set(em, { email: em, uid: safeUid, namaLengkap });
          }
        });
        if (byEmail.size > 0) {
          return {
            accounts: Array.from(byEmail.values()),
            truncatedLineCount: 0,
            truncatedSamples: [],
          };
        }
      }
    } catch {
      // Fall through to line-by-line text/CSV/table parser
    }
  }

  // 2. Line-by-line parser: handles plain email lists, CSV, TSV, and copy-paste from Firebase Authentication Console
  const lines = trimmed.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    // Detect truncated email fragments copied from narrow table views (e.g. "sppglengkongmumbul..." or "retmaanasyahwati28@...")
    const emailMatches = line.match(VALID_COMPLETE_EMAIL_RE) || [];
    const validEmailsOnLine = emailMatches
      .map((m) => m.toLowerCase().trim())
      .filter((em) => !em.includes("..") && !em.endsWith("."));

    if (validEmailsOnLine.length === 0) {
      if (line.includes("@") || line.includes("...") || line.includes("…")) {
        // Ignore pure UID-only truncated line if previous/current line is part of a table header
        const looksLikeTruncatedEmail =
          /[a-zA-Z0-9._%+-]+@?(?:\.{3}|…)/.test(line) &&
          !COMPLETE_FIREBASE_UID_RE.test(line.replace(/(\.{3}|…)$/, ""));
        if (looksLikeTruncatedEmail) {
          truncatedLineCount++;
          if (truncatedSamples.length < 4) {
            truncatedSamples.push(line.slice(0, 60));
          }
        }
      }
      continue;
    }

    // Look for a complete, untruncated Firebase UID token on the same line (or adjacent line in multi-line Console paste)
    const contextText = [line, lines[i + 1] || ""].join(" ");
    const tokens = contextText.split(/[\s,;\t|"']+/);
    const completeUidToken = tokens.find((tok) => {
      if (!tok || tok.includes("@") || tok.includes("...") || tok.includes("…")) return false;
      if (!COMPLETE_FIREBASE_UID_RE.test(tok)) return false;
      // Avoid accidental purely numeric timestamps/phone numbers unless mixed alphanumeric Firebase UID
      return /[a-zA-Z]/.test(tok) && /[0-9]/.test(tok);
    });

    validEmailsOnLine.forEach((em) => {
      if (em === "demo@sispermbg.id") return;
      const existing = byEmail.get(em);
      if (!existing) {
        byEmail.set(em, {
          email: em,
          uid: validEmailsOnLine.length === 1 ? completeUidToken : undefined,
        });
      } else if (!existing.uid && validEmailsOnLine.length === 1 && completeUidToken) {
        existing.uid = completeUidToken;
      }
    });
  }

  return {
    accounts: Array.from(byEmail.values()),
    truncatedLineCount,
    truncatedSamples,
  };
};

const readLocalCachedUsers = (): any[] => {
  const localUsers: any[] = [];
  const deletedEmails = getDeletedTenantEmails();
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith("offline_user_")) {
        const val = localStorage.getItem(k);
        if (val) {
          const parsed = JSON.parse(val);
          if (parsed && parsed.email) {
            const em = parsed.email.toLowerCase().trim();
            if (!deletedEmails.has(em) && em !== "demo@sispermbg.id") {
              localUsers.push({
                id: parsed.uid || k.replace("offline_user_", ""),
                ...parsed,
              });
            }
          }
        }
      }
    }
  } catch {}
  return localUsers;
};

const synthesizeUsersFromDevices = (
  devicesList: DeviceRecord[],
  minResetFloorMs = getActiveAccessResetFloorMs()
): any[] => {
  const byEmail = new Map<string, any>();
  devicesList.forEach((d) => {
    const em = String(d?.userEmail || "").toLowerCase().trim();
    if (!em || em === "demo@sispermbg.id" || !em.includes("@")) return;
    const seenMs = getTimestampMs(d.lastSeenAt);
    const prev = byEmail.get(em);
    if (prev && getTimestampMs(prev.loginTerakhir) >= seenMs) return;

    const isProtectedMain = isMainAdminEmail(em);
    const isPreResetHeartbeat = !isProtectedMain && (!seenMs || seenMs < minResetFloorMs);
    const resolvedStatus = isProtectedMain
      ? "aktif"
      : d.statusPersetujuan === "diblokir"
      ? "diblokir"
      : isPreResetHeartbeat
      ? "menunggu"
      : d.statusPersetujuan === "aktif"
      ? "aktif"
      : "menunggu";
    const resolvedPeran = isProtectedMain
      ? "ADMIN"
      : resolvedStatus === "aktif" && d.peran === "ADMIN"
      ? "ADMIN"
      : "USER";

    const uid =
      (d.userUid && d.userUid !== "demo_user_5min" ? d.userUid : "") ||
      `device_user_${em.replace(/[^a-z0-9]/g, "_")}`;
    byEmail.set(em, {
      id: uid,
      uid,
      email: em,
      namaLengkap: d.userName || em.split("@")[0] || "Pengguna Baru",
      profesi: "Ahli Gizi / Pengelola SPPG",
      namaSPPG: d.namaSPPG || "",
      noHp: "",
      peran: resolvedPeran,
      statusPersetujuan: resolvedStatus,
      mulaiPada: "",
      berakhirPada: "",
      approvedAt:
        resolvedStatus === "aktif" && !isPreResetHeartbeat && seenMs
          ? new Date(seenMs).toISOString()
          : "",
      revokedAllAt: isPreResetHeartbeat && resolvedStatus === "menunggu" ? new Date(minResetFloorMs).toISOString() : "",
      keterangan:
        resolvedStatus === "aktif"
          ? ""
          : isPreResetHeartbeat
          ? REVOKED_ACCESS_WAITING_NOTE
          : DEFAULT_WAITING_NOTE,
      loginPertama: d.firstSeenAt || d.lastSeenAt || new Date().toISOString(),
      loginTerakhir: d.lastSeenAt || new Date().toISOString(),
      updatedAt: d.lastSeenAt || new Date().toISOString(),
      createdAt: d.firstSeenAt || d.lastSeenAt || new Date().toISOString(),
      loginCount: 1,
      sumber: "Login Google",
      lastDeviceId: d.deviceId,
      lastDeviceLabel: formatDeviceShortLabel(d),
      _fromDeviceFallback: true,
    });
  });
  return Array.from(byEmail.values());
};

interface MergeUserSources {
  authoritative?: any[]; // Cloud Firestore users & Real-Time Hub users — NEVER hidden by local deleted_tenant_emails
  deviceFallback?: any[]; // Synthesized from devices — filtered by deleted_tenant_emails unless newer
  localCached?: any[]; // Local browser cache — filtered by deleted_tenant_emails
  pendingDeleted?: Map<string, number>; // Short-lived in-flight deletes (prevents 1-2s snapshot flicker)
}

const extractRecordEmail = (raw: any): string => {
  if (!raw || typeof raw !== "object") return "";
  const candidates = [raw.email, raw.userEmail, raw.profile?.email, raw.user?.email];
  for (const c of candidates) {
    if (typeof c === "string") {
      const clean = c.toLowerCase().trim();
      if (clean && clean.includes("@")) return clean;
    }
  }
  return "";
};

const mergeDeduplicatedUsers = (sources: MergeUserSources): any[] => {
  const deletedMap = getDeletedTenantEmailMap();
  const byEmail = new Map<string, any>();
  const now = Date.now();

  const isPlaceholderId = (id: string) =>
    id.startsWith("email_acc_") ||
    id.startsWith("custom_user_") ||
    id.startsWith("sheet_user_") ||
    id.startsWith("device_user_") ||
    id.startsWith("admin_");

  const taggedItems: Array<{ raw: any; isAuthoritative: boolean }> = [
    ...(sources.authoritative || []).map((raw) => ({ raw, isAuthoritative: true })),
    ...(sources.deviceFallback || []).map((raw) => ({ raw, isAuthoritative: false })),
    ...(sources.localCached || []).map((raw) => ({ raw, isAuthoritative: false })),
  ];

  const floorMs = getActiveAccessResetFloorMs();

  taggedItems.forEach(({ raw, isAuthoritative }) => {
    const em = extractRecordEmail(raw);
    if (!em || em === "demo@sispermbg.id") return;

    // Suppress only while an explicit Admin DELETE is currently propagating (< 6 seconds)
    const pendingDeleteTs = sources.pendingDeleted?.get(em);
    if (pendingDeleteTs && now - pendingDeleteTs < 6000) {
      return;
    }

    if (isAuthoritative) {
      // Authoritative live record from Cloud Firestore or Hub must NEVER be hidden by stale localStorage cache
      if (deletedMap[em]) {
        removeDeletedTenantEmail(em);
        delete deletedMap[em];
      }
    } else {
      const deletedAtMs = deletedMap[em];
      if (deletedAtMs) {
        const recordActivityMs = Math.max(
          getTimestampMs(raw.loginTerakhir),
          getTimestampMs(raw.updatedAt),
          getTimestampMs(raw.createdAt)
        );
        // If this user logged in AGAIN after Admin deleted them, automatically un-hide them!
        if (recordActivityMs > deletedAtMs + 1500) {
          removeDeletedTenantEmail(em);
          delete deletedMap[em];
        } else {
          return;
        }
      }
    }

    const uid = String(raw.uid || raw.id || `user_${em.replace(/[^a-z0-9]/g, "_")}`);
    const normalized = {
      ...raw,
      id: uid,
      uid,
      email: em,
    };

    const existing = byEmail.get(em);
    if (!existing) {
      byEmail.set(em, {
        ...normalized,
        _allIds: [uid],
      });
      return;
    }

    // Real user records always take precedence over synthesized device fallback records
    if (existing._fromDeviceFallback && !normalized._fromDeviceFallback) {
      const combinedIds = Array.from(new Set([...(existing._allIds || [existing.id]), uid]));
      byEmail.set(em, {
        ...normalized,
        _allIds: combinedIds,
      });
      return;
    }
    if (!existing._fromDeviceFallback && normalized._fromDeviceFallback) {
      if (uid && !isPlaceholderId(uid)) {
        existing._allIds = Array.from(new Set([...(existing._allIds || [existing.id]), uid]));
        if (isPlaceholderId(existing.id)) {
          existing.id = uid;
          existing.uid = uid;
        }
      }
      return;
    }

    const allIds = Array.from(new Set([...(existing._allIds || [existing.id]), uid]));
    const existingMs = Math.max(getTimestampMs(existing.updatedAt), getTimestampMs(existing.loginTerakhir));
    const incomingMs = Math.max(getTimestampMs(normalized.updatedAt), getTimestampMs(normalized.loginTerakhir));

    const preferredId =
      !isPlaceholderId(uid) && isPlaceholderId(existing.id)
        ? uid
        : !isPlaceholderId(existing.id) && isPlaceholderId(uid)
        ? existing.id
        : incomingMs >= existingMs
        ? uid
        : existing.id;

    // Choose authoritative access record: canonical email_acc_* (Admin-only) or valid post-reset Admin approval beats stale menunggu duplicate docs
    const existingStatus = String(existing.statusPersetujuan || "menunggu").toLowerCase();
    const incomingStatus = String(normalized.statusPersetujuan || "menunggu").toLowerCase();
    const existingApprovedMs = getTimestampMs(existing.approvedAt);
    const incomingApprovedMs = getTimestampMs(normalized.approvedAt);
    const existingValidAktif = existingStatus === "aktif" && existingApprovedMs >= floorMs;
    const incomingValidAktif = incomingStatus === "aktif" && incomingApprovedMs >= floorMs;
    const existingIsEmailAcc = String(existing.id || "").startsWith("email_acc_");
    const incomingIsEmailAcc = String(uid || "").startsWith("email_acc_");

    let pickIncomingAccess = incomingMs >= existingMs;
    if (incomingIsEmailAcc && !existingIsEmailAcc) {
      if (incomingStatus === "diblokir" && incomingMs >= existingApprovedMs) pickIncomingAccess = true;
      else if (incomingValidAktif) pickIncomingAccess = true;
      else if (incomingStatus === "menunggu" && incomingMs > existingApprovedMs) pickIncomingAccess = true;
    } else if (existingIsEmailAcc && !incomingIsEmailAcc) {
      if (existingStatus === "diblokir" && existingMs >= incomingApprovedMs) pickIncomingAccess = false;
      else if (existingValidAktif) pickIncomingAccess = false;
      else if (existingStatus === "menunggu" && existingMs > incomingApprovedMs) pickIncomingAccess = false;
    } else if (incomingValidAktif && !existingValidAktif) {
      const blockedMoreRecently =
        existingStatus === "diblokir" && existingMs >= incomingApprovedMs;
      const revokedMoreRecently =
        getTimestampMs(existing.revokedAllAt) >= incomingApprovedMs;
      if (!blockedMoreRecently && !revokedMoreRecently) pickIncomingAccess = true;
    } else if (existingValidAktif && !incomingValidAktif) {
      const blockedMoreRecently =
        incomingStatus === "diblokir" && incomingMs >= existingApprovedMs;
      const revokedMoreRecently =
        getTimestampMs(normalized.revokedAllAt) >= existingApprovedMs;
      if (!blockedMoreRecently && !revokedMoreRecently) pickIncomingAccess = false;
    }

    const base = incomingMs >= existingMs ? { ...existing, ...normalized } : { ...normalized, ...existing };
    const accessOwner = pickIncomingAccess ? normalized : existing;
    const firstMsExisting = getTimestampMs(existing.loginPertama || existing.createdAt);
    const firstMsIncoming = getTimestampMs(normalized.loginPertama || normalized.createdAt);
    const earliestFirst =
      firstMsExisting > 0 && (firstMsIncoming === 0 || firstMsExisting <= firstMsIncoming)
        ? existing.loginPertama || existing.createdAt
        : normalized.loginPertama || normalized.createdAt;

    byEmail.set(em, {
      ...base,
      id: preferredId,
      uid: preferredId,
      email: em,
      peran: accessOwner.peran === "ADMIN" ? "ADMIN" : "USER",
      statusPersetujuan: accessOwner.statusPersetujuan || "menunggu",
      approvedAt: accessOwner.approvedAt ?? "",
      revokedAllAt: accessOwner.revokedAllAt ?? "",
      loginPertama: earliestFirst || base.createdAt,
      loginCount: Math.max(Number(existing.loginCount) || 1, Number(normalized.loginCount) || 1),
      mulaiPada: accessOwner.mulaiPada !== undefined ? String(accessOwner.mulaiPada ?? "") : "",
      berakhirPada: accessOwner.berakhirPada !== undefined ? String(accessOwner.berakhirPada ?? "") : "",
      keterangan: accessOwner.keterangan !== undefined ? String(accessOwner.keterangan ?? "") : "",
      _allIds: allIds,
    });
  });

  const todayIso = getTodayIsoLocal();
  const priorityWeight = (u: any): number => {
    const cat = getEffectiveCategory(u, todayIso);
    if (cat === "menunggu") return 0;
    if (cat === "kedaluwarsa") return 1;
    if (cat === "diblokir") return 2;
    return 3;
  };

  return Array.from(byEmail.values()).sort((a, b) => {
    const diff = priorityWeight(a) - priorityWeight(b);
    if (diff !== 0) return diff;
    const tA = Math.max(getTimestampMs(a.loginTerakhir), getTimestampMs(a.updatedAt), getTimestampMs(a.createdAt));
    const tB = Math.max(getTimestampMs(b.loginTerakhir), getTimestampMs(b.updatedAt), getTimestampMs(b.createdAt));
    return tB - tA;
  });
};

export default function AdminPanel({
  onClose,
  globalLogoUrl,
  onUploadGlobalLogo,
  onResetGlobalLogo,
  adminEmail,
  initialOpenBackupSetup,
  onConsumedOpenBackupSetup,
  onBackupDbConfigChanged,
  onRetryPrimarySync,
  onSyncAllToNeon,
}: AdminPanelProps) {
  const { user: authUser, userProfile: authUserProfile } = useAuth();
  const [firebaseAuthUser, setFirebaseAuthUser] = useState<User | null>(() => auth.currentUser);
  const firestoreUsersRef = useRef<any[]>([]);
  const hubUsersRef = useRef<any[]>([]);
  const firestoreDevicesRef = useRef<DeviceRecord[]>([]);
  const hubDevicesRef = useRef<DeviceRecord[]>([]);
  const pendingDeletedEmailsRef = useRef<Map<string, number>>(new Map());
  const inFlightCloudFetchRef = useRef<Promise<{ ok: boolean; count: number }> | null>(null);

  const displayAdminEmail = adminEmail?.trim() || authUser?.email || "Admin";
  const activeVerifiedEmail = firebaseAuthUser?.email || authUser?.email || adminEmail || "";
  const isMainAdminSession = Boolean(
    (firebaseAuthUser?.uid && isMainAdminEmail(firebaseAuthUser.email)) ||
      (authUser?.uid && authUser.uid !== "demo_user_5min" && isMainAdminEmail(activeVerifiedEmail))
  );
  const isPromotedAdminSession = Boolean(
    (firebaseAuthUser?.uid || (authUser?.uid && authUser.uid !== "demo_user_5min")) &&
      authUserProfile?.peran === "ADMIN" &&
      isWithinUserAccessWindow(authUserProfile)
  );
  const isAuthorizedAdminSession = isMainAdminSession || isPromotedAdminSession;

  const [users, setUsers] = useState<any[]>(() =>
    mergeDeduplicatedUsers({ localCached: readLocalCachedUsers() })
  );
  const [devices, setDevices] = useState<DeviceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [firestoreSyncError, setFirestoreSyncError] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("semua");
  const [highlightedEmail, setHighlightedEmail] = useState<string | null>(null);

  const [drafts, setDrafts] = useState<Record<string, UserDraft>>({});
  const [savingEmail, setSavingEmail] = useState<string | null>(null);
  const [recentlySavedEmail, setRecentlySavedEmail] = useState<string | null>(null);
  const [confirmSaveSopUser, setConfirmSaveSopUser] = useState<any | null>(null);
  const [toast, setToast] = useState<{ type: "success" | "error" | "info"; text: string } | null>(null);
  const [liveNotifications, setLiveNotifications] = useState<AdminAccessRequestNotification[]>([]);
  const dismissedNotifKeysRef = useRef<Set<string>>(new Set());
  const seenWaitingSigsRef = useRef<Map<string, string>>(new Map());
  const firestoreListenerPrimedRef = useRef<boolean>(false);

  // Modals, tabs, audit logs & compact drawers
  const [panelView, setPanelView] = useState<AdminPanelView>("users");
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [auditTotal, setAuditTotal] = useState<number>(0);
  const [auditCategoryCounts, setAuditCategoryCounts] = useState<Record<string, number>>(
    () => ({ ...EMPTY_AUDIT_COUNTS })
  );
  const [auditCategoryFilter, setAuditCategoryFilter] = useState<AuditCategoryFilter>("semua");
  const [auditSearchInput, setAuditSearchInput] = useState("");
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);

  const [deleteTargetUser, setDeleteTargetUser] = useState<any | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [resetTargetUser, setResetTargetUser] = useState<any | null>(null);
  const [isResettingData, setIsResettingData] = useState(false);
  const [isLogoModalOpen, setIsLogoModalOpen] = useState(false);
  const [showDevicesDrawer, setShowDevicesDrawer] = useState(false);
  const [deviceTypeFilter, setDeviceTypeFilter] = useState<"semua" | "Mobile" | "Tablet" | "Desktop / Laptop">("semua");
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [openActionMenuEmail, setOpenActionMenuEmail] = useState<string | null>(null);
  const [expandedDevicesEmails, setExpandedDevicesEmails] = useState<Record<string, boolean>>({});
  const [expandedAdvancedEmails, setExpandedAdvancedEmails] = useState<Record<string, boolean>>({});
  useEffect(() => {
    if (!headerMenuOpen && !openActionMenuEmail) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setHeaderMenuOpen(false);
        setOpenActionMenuEmail(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [headerMenuOpen, openActionMenuEmail]);
  const [revokeAllConfirmOpen, setRevokeAllConfirmOpen] = useState(false);
  const [isRevokingAll, setIsRevokingAll] = useState(false);
  const [hasLoadedFirestoreUsers, setHasLoadedFirestoreUsers] = useState(false);
  const autoMigrationCheckedRef = useRef(false);
  const autoMigrationRunningRef = useRef(false);

  // Manual / Bulk Firebase Authentication Account Import Modal state
  const [isAddAuthModalOpen, setIsAddAuthModalOpen] = useState(false);
  const [addAuthRawText, setAddAuthRawText] = useState("");
  const [addAuthInitialStatus, setAddAuthInitialStatus] = useState<"menunggu" | "aktif" | "diblokir">("menunggu");
  const [addAuthMulaiPada, setAddAuthMulaiPada] = useState("");
  const [addAuthBerakhirPada, setAddAuthBerakhirPada] = useState("");
  const [addAuthOverwriteExisting, setAddAuthOverwriteExisting] = useState(false);
  const [isImportingAuthUsers, setIsImportingAuthUsers] = useState(false);
  const addAuthFileInputRef = useRef<HTMLInputElement | null>(null);

  // Full-database & per-user JSON Backup / Restore state
  const adminBackupInputRef = useRef<HTMLInputElement | null>(null);
  const [backupProgress, setBackupProgress] = useState<string | null>(null);
  const [backingUpEmail, setBackingUpEmail] = useState<string | null>(null);
  const [isRestoringBackup, setIsRestoringBackup] = useState(false);
  const [pendingAdminRestore, setPendingAdminRestore] = useState<{
    fileName: string;
    kind: "all_users" | "single_user";
    entries: AllUsersBackupEntry[];
  } | null>(null);
  const [restoreTargetUid, setRestoreTargetUid] = useState<string>("auto");
  const [isBackupDbModalOpen, setIsBackupDbModalOpen] = useState(false);

  useEffect(() => {
    if (initialOpenBackupSetup) {
      setPanelView("neon_users");
      onConsumedOpenBackupSetup?.();
    }
  }, [initialOpenBackupSetup, onConsumedOpenBackupSetup]);

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Track the live Firebase Auth instance directly (independent of local simulated sessions)
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setFirebaseAuthUser(u);
    });
    return () => unsub();
  }, []);

  const showToast = useCallback((type: "success" | "error" | "info", text: string) => {
    setToast({ type, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const pushLiveNotification = useCallback((notif: AdminAccessRequestNotification) => {
    const email = String(notif?.email || "").toLowerCase().trim();
    if (!email || isMainAdminEmail(email)) return;
    const dismissKey = `${email}__${notif.timestamp || ""}`;
    if (dismissedNotifKeysRef.current.has(dismissKey)) return;

    setLiveNotifications((prev) => {
      const filtered = prev.filter((item) => item.email !== email);
      return [{ ...notif, email }, ...filtered].slice(0, 15);
    });
  }, []);

  const resolveLiveNotification = useCallback((uid?: string, email?: string) => {
    const cleanEmail = String(email || "").toLowerCase().trim();
    const cleanUid = String(uid || "").trim();
    if (!cleanEmail && !cleanUid) return;
    setLiveNotifications((prev) =>
      prev.filter(
        (item) =>
          !(
            (cleanEmail && item.email === cleanEmail) ||
            (cleanUid && item.uid === cleanUid)
          )
      )
    );
  }, []);

  const dismissLiveNotification = useCallback((notif: AdminAccessRequestNotification) => {
    dismissedNotifKeysRef.current.add(`${notif.email}__${notif.timestamp || ""}`);
    setLiveNotifications((prev) => prev.filter((item) => item.email !== notif.email));
  }, []);

  const dismissAllLiveNotifications = useCallback(() => {
    setLiveNotifications((prev) => {
      prev.forEach((n) => dismissedNotifKeysRef.current.add(`${n.email}__${n.timestamp || ""}`));
      return [];
    });
  }, []);

  const recomputeUsers = useCallback(() => {
    const deviceFallbackUsers = synthesizeUsersFromDevices([
      ...firestoreDevicesRef.current,
      ...hubDevicesRef.current,
    ]);
    const merged = mergeDeduplicatedUsers({
      authoritative: [...firestoreUsersRef.current, ...hubUsersRef.current],
      deviceFallback: deviceFallbackUsers,
      localCached: readLocalCachedUsers(),
      pendingDeleted: pendingDeletedEmailsRef.current,
    });
    setUsers(merged);
  }, []);

  const recomputeDevices = useCallback(() => {
    const byId = new Map<string, DeviceRecord>();
    [...firestoreDevicesRef.current, ...hubDevicesRef.current].forEach((d) => {
      if (!d?.deviceId) return;
      const prev = byId.get(d.deviceId);
      if (!prev || getTimestampMs(d.lastSeenAt) >= getTimestampMs(prev.lastSeenAt)) {
        byId.set(d.deviceId, d);
      }
    });
    const sorted = Array.from(byId.values()).sort(
      (a, b) => getTimestampMs(b.lastSeenAt) - getTimestampMs(a.lastSeenAt)
    );
    setDevices(sorted);
    // Also reconcile any signed-in email reported via device heartbeat into the user list
    recomputeUsers();
  }, [recomputeUsers]);

  // Authoritative Cloud Firestore fetch via Direct Authenticated REST API v1 (+ getDocsFromServer fallback)
  // Bypasses stalled WebChannels / stale IndexedDB caches so mobile & Incognito logins appear immediately!
  const fetchFirestoreAuthoritative = useCallback(
    async (fbUser: User | null, forceTokenRefresh = false): Promise<{ ok: boolean; count: number }> => {
      if (!fbUser) {
        return { ok: false, count: firestoreUsersRef.current.length };
      }
      if (inFlightCloudFetchRef.current) {
        if (!forceTokenRefresh) {
          return inFlightCloudFetchRef.current;
        }
        await inFlightCloudFetchRef.current.catch(() => null);
      }

      const run = (async (): Promise<{ ok: boolean; count: number }> => {
        let idToken = await fbUser.getIdToken(forceTokenRefresh).catch(() => null);
        if (!idToken) {
          idToken = await fbUser.getIdToken(true).catch(() => null);
        }

        let [usersRes, devicesRes] = await Promise.all([
          firestoreRestListCollection("users", { idToken, timeoutMs: 6500 }),
          firestoreRestListCollection("devices", { idToken, timeoutMs: 6500 }),
        ]);

        // If 403 occurred due to stale token, force-refresh ID token and retry once
        if (!usersRes.ok && usersRes.permissionDenied && !forceTokenRefresh) {
          const freshToken = await fbUser.getIdToken(true).catch(() => null);
          if (freshToken) {
            [usersRes, devicesRes] = await Promise.all([
              firestoreRestListCollection("users", { idToken: freshToken, timeoutMs: 6500 }),
              firestoreRestListCollection("devices", { idToken: freshToken, timeoutMs: 6500 }),
            ]);
          }
        } else if (!usersRes.ok && !usersRes.permissionDenied && !usersRes.quotaExceeded) {
          // Transient network/cold-start hiccup: retry once cleanly after short backoff
          await new Promise((r) => setTimeout(r, 600));
          [usersRes, devicesRes] = await Promise.all([
            firestoreRestListCollection("users", { idToken, timeoutMs: 7500 }),
            firestoreRestListCollection("devices", { idToken, timeoutMs: 7500 }),
          ]);
        }

        let gotUsers = false;
        if (usersRes.ok && Array.isArray(usersRes.data)) {
          gotUsers = true;
          setFirestoreSyncError(null);
          firestoreUsersRef.current = usersRes.data
            .map((d) => {
              const em = extractRecordEmail(d);
              if (!em) return null;
              return {
                ...d,
                email: em,
                id: d.id,
                uid: d.uid || d.id,
              };
            })
            .filter(Boolean);
        } else if (usersRes.permissionDenied) {
          setFirestoreSyncError(
            "Akses baca database cloud ditolak untuk akun ini. Pastikan Anda masuk Panel Admin menggunakan email Admin aktif (bukan sesi lokal/demo) lalu klik Muat Ulang Cloud."
          );
        } else if (usersRes.quotaExceeded) {
          setFirestoreSyncError(
            "Kuota harian Firestore (Free Tier) sedang penuh sementara. Klik Muat Ulang Cloud lagi nanti atau tinjau kuota Firebase Console."
          );
        } else {
          // Fallback to Firestore SDK server fetch when direct REST encounters transient network hiccup
          try {
            const sdkUsersSnap = await fetchWithTimeout(
              getDocsFromServer(collection(db, "users")),
              5500,
              null
            );
            if (sdkUsersSnap) {
              gotUsers = true;
              setFirestoreSyncError(null);
              const list: any[] = [];
              sdkUsersSnap.forEach((docSnap) => {
                const data = docSnap.data();
                const em = extractRecordEmail(data);
                if (data && em) {
                  list.push({ id: docSnap.id, uid: data.uid || docSnap.id, ...data, email: em });
                }
              });
              firestoreUsersRef.current = list;
            } else {
              const hasActiveData =
                firestoreUsersRef.current.length > 0 || hubUsersRef.current.length > 0;
              if (!hasActiveData) {
                setFirestoreSyncError(
                  "Database Cloud Firestore belum merespons. Klik Muat Ulang Cloud untuk menyegarkan daftar email pengguna."
                );
              }
            }
          } catch (err: any) {
            const errCode = String(err?.code || "");
            const hasActiveData =
              firestoreUsersRef.current.length > 0 || hubUsersRef.current.length > 0;
            if (
              hasActiveData ||
              errCode === "unavailable" ||
              String(err?.message || "").includes("unavailable")
            ) {
              // Transient transport unavailability recovers automatically via 15s poll / Hub stream
              setFirestoreSyncError(null);
            } else {
              setFirestoreSyncError(
                `Sinkronisasi Cloud Firestore sementara terganggu (${errCode || err?.message || "offline"}). Klik Muat Ulang Cloud untuk mencoba lagi.`
              );
            }
          }
        }

        if (devicesRes.ok && Array.isArray(devicesRes.data)) {
          firestoreDevicesRef.current = devicesRes.data.filter(
            (d): d is DeviceRecord => Boolean(d && d.deviceId)
          );
        } else if (!devicesRes.permissionDenied && !devicesRes.quotaExceeded) {
          try {
            const sdkDevicesSnap = await fetchWithTimeout(
              getDocsFromServer(collection(db, "devices")),
              4500,
              null
            );
            if (sdkDevicesSnap) {
              const list: DeviceRecord[] = [];
              sdkDevicesSnap.forEach((docSnap) => {
                const data = docSnap.data() as DeviceRecord;
                if (data && data.deviceId) list.push(data);
              });
              firestoreDevicesRef.current = list;
            }
          } catch {}
        }

        recomputeDevices();
        recomputeUsers();
        if (gotUsers) {
          setHasLoadedFirestoreUsers(true);
        }
        return { ok: gotUsers, count: firestoreUsersRef.current.length };
      })();

      inFlightCloudFetchRef.current = run;
      try {
        return await run;
      } finally {
        if (inFlightCloudFetchRef.current === run) {
          inFlightCloudFetchRef.current = null;
        }
      }
    },
    [recomputeDevices, recomputeUsers]
  );

  const fetchHubSnapshot = useCallback(
    async (fbUser: User | null, forceTokenRefresh = false): Promise<boolean> => {
      if (!fbUser) return false;
      try {
        let idToken = await fbUser.getIdToken(forceTokenRefresh).catch(() => null);
        if (!idToken) idToken = await fbUser.getIdToken(true).catch(() => null);
        if (!idToken) return false;
        let res = await fetch("/api/realtime/snapshot", {
          headers: { Authorization: `Bearer ${idToken}` },
          cache: "no-store",
        });
        if (res.status === 401 || res.status === 403) {
          const fresh = await fbUser.getIdToken(true).catch(() => null);
          if (fresh) {
            res = await fetch("/api/realtime/snapshot", {
              headers: { Authorization: `Bearer ${fresh}` },
              cache: "no-store",
            });
          }
        }
        if (!res.ok) return false;
        const snap = await res.json().catch(() => null);
        if (!snap) return false;
        if (Array.isArray(snap.users)) {
          hubUsersRef.current = snap.users;
        }
        if (Array.isArray(snap.devices)) {
          hubDevicesRef.current = snap.devices;
        }
        if (Array.isArray(snap.accessRequests)) {
          snap.accessRequests.forEach((reqItem: AdminAccessRequestNotification) => {
            if (reqItem?.email) pushLiveNotification(reqItem);
          });
        }
        if (Array.isArray(snap.auditLogs)) {
          const incomingAudit = snap.auditLogs as AuditLogEntry[];
          setAuditLogs(incomingAudit);
          setAuditTotal(incomingAudit.length);
          setAuditCategoryCounts(computeAuditCounts(incomingAudit));
          setAuditError(null);
        }
        if (snap.accessResetAt) {
          updateActiveAccessResetFloor(snap.accessResetAt);
        }
        recomputeDevices();
        recomputeUsers();
        return true;
      } catch {
        return false;
      }
    },
    [recomputeDevices, recomputeUsers, pushLiveNotification]
  );

  const fetchAuditLogs = useCallback(
    async (opts?: { silent?: boolean; forceTokenRefresh?: boolean }) => {
      const fbUser = firebaseAuthUser || auth.currentUser;
      if (!fbUser || !isAuthorizedAdminSession) return;
      if (!opts?.silent) setAuditLoading(true);
      try {
        let idToken = await fbUser.getIdToken(Boolean(opts?.forceTokenRefresh)).catch(() => null);
        if (!idToken) idToken = await fbUser.getIdToken(true).catch(() => null);
        if (!idToken) {
          setAuditError("Sesi autentikasi Admin tidak valid untuk memuat log audit.");
          return;
        }
        let res = await fetch("/api/admin/audit-logs?limit=500", {
          headers: { Authorization: `Bearer ${idToken}` },
          cache: "no-store",
        });
        if (res.status === 401 || res.status === 403) {
          const fresh = await fbUser.getIdToken(true).catch(() => null);
          if (fresh) {
            res = await fetch("/api/admin/audit-logs?limit=500", {
              headers: { Authorization: `Bearer ${fresh}` },
              cache: "no-store",
            });
          }
        }
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.ok) {
          setAuditError(
            json?.error || "Gagal memuat riwayat log aktivitas dari server Admin."
          );
          return;
        }
        const logs: AuditLogEntry[] = Array.isArray(json.logs) ? json.logs : [];
        setAuditLogs(logs);
        setAuditTotal(Number(json.total ?? logs.length));
        setAuditCategoryCounts(
          json.categoryCounts && typeof json.categoryCounts === "object"
            ? { ...EMPTY_AUDIT_COUNTS, ...json.categoryCounts }
            : computeAuditCounts(logs)
        );
        setAuditError(null);
      } catch (err: any) {
        setAuditError(err?.message || "Koneksi ke server log audit gagal.");
      } finally {
        if (!opts?.silent) setAuditLoading(false);
      }
    },
    [firebaseAuthUser, isAuthorizedAdminSession]
  );

  useEffect(() => {
    if (panelView === "audit_logs" && isAuthorizedAdminSession) {
      fetchAuditLogs({ silent: auditLogs.length > 0 });
    }
  }, [panelView, isAuthorizedAdminSession, fetchAuditLogs, auditLogs.length]);

  // Manual / on-demand refresh across BOTH Cloud Firestore (REST + SDK) and Real-Time Hub
  const handleManualRefresh = useCallback(
    async (silent = false) => {
      if (!silent) setIsRefreshing(true);
      try {
        const activeFbUser = firebaseAuthUser || auth.currentUser;
        await Promise.all([
          activeFbUser ? fetchHubSnapshot(activeFbUser, !silent) : Promise.resolve(false),
          activeFbUser ? fetchFirestoreAuthoritative(activeFbUser, !silent) : Promise.resolve(null),
        ]);
        recomputeDevices();
        recomputeUsers();
        if (!silent) {
          const totalCount = mergeDeduplicatedUsers({
            authoritative: [...firestoreUsersRef.current, ...hubUsersRef.current],
            deviceFallback: synthesizeUsersFromDevices([
              ...firestoreDevicesRef.current,
              ...hubDevicesRef.current,
            ]),
            localCached: readLocalCachedUsers(),
            pendingDeleted: pendingDeletedEmailsRef.current,
          }).length;
          showToast(
            "success",
            `Daftar pengguna berhasil disegarkan dari Cloud (${totalCount} akun terdeteksi).`
          );
        }
      } finally {
        if (!silent) setIsRefreshing(false);
        setLoading(false);
      }
    },
    [firebaseAuthUser, fetchHubSnapshot, fetchFirestoreAuthoritative, recomputeDevices, recomputeUsers, showToast]
  );

  // Triple-Channel Real-Time Sync:
  // 1. Direct Cloud Firestore REST authoritative fetch (on mount, window focus, tab return, and 15s poll)
  // 2. Cloud Firestore SDK onSnapshot real-time push listeners
  // 3. Express SSE Real-Time Hub + Snapshot polling (for same-origin & pending user registrations)
  useEffect(() => {
    let mounted = true;
    let sse: EventSource | null = null;
    let sseReconnectTimer: number | null = null;

    const activeFbForHub = firebaseAuthUser || auth.currentUser;
    const connectSseStream = async (fbUser: User, forceRefresh = false) => {
      if (!mounted) return;
      try {
        const idToken = await fbUser.getIdToken(forceRefresh).catch(() => null);
        if (!mounted || !idToken) return;
        if (sse) {
          try {
            sse.close();
          } catch {}
          sse = null;
        }
        sse = new EventSource(`/api/realtime/stream?token=${encodeURIComponent(idToken)}`);
        sse.addEventListener("snapshot", (ev: MessageEvent) => {
          if (!mounted) return;
          try {
            const data = JSON.parse(ev.data);
            if (data?.accessResetAt) {
              updateActiveAccessResetFloor(data.accessResetAt);
            }
            if (Array.isArray(data?.users)) {
              hubUsersRef.current = data.users;
              recomputeUsers();
            }
            if (Array.isArray(data?.devices)) {
              hubDevicesRef.current = data.devices;
              recomputeDevices();
            }
            if (Array.isArray(data?.accessRequests)) {
              data.accessRequests.forEach((reqItem: AdminAccessRequestNotification) => {
                if (reqItem?.email) pushLiveNotification(reqItem);
              });
            }
            if (Array.isArray(data?.auditLogs)) {
              const incomingAudit = data.auditLogs as AuditLogEntry[];
              setAuditLogs(incomingAudit);
              setAuditTotal(incomingAudit.length);
              setAuditCategoryCounts(computeAuditCounts(incomingAudit));
              setAuditError(null);
            }
            setLoading(false);
          } catch {}
        });
        sse.addEventListener("audit_log_added", (ev: MessageEvent) => {
          if (!mounted) return;
          try {
            const entry = JSON.parse(ev.data) as AuditLogEntry;
            if (!entry?.id) return;
            setAuditLogs((prev) => {
              if (prev.some((item) => item.id === entry.id)) return prev;
              const next = [entry, ...prev].slice(0, 500);
              setAuditTotal((t) => Math.max(next.length, t + 1));
              setAuditCategoryCounts(computeAuditCounts(next));
              return next;
            });
          } catch {}
        });
        sse.addEventListener("admin_access_request", (ev: MessageEvent) => {
          if (!mounted) return;
          try {
            const reqItem = JSON.parse(ev.data) as AdminAccessRequestNotification;
            if (!reqItem?.email) return;
            pushLiveNotification(reqItem);
            showToast(
              "info",
              `Pengajuan akses baru: ${reqItem.namaLengkap || reqItem.email} (${reqItem.email}). Siap ACC 1 Klik.`
            );
          } catch {}
        });
        sse.addEventListener("admin_access_request_resolved", (ev: MessageEvent) => {
          if (!mounted) return;
          try {
            const payload = JSON.parse(ev.data);
            resolveLiveNotification(payload?.uid, payload?.email);
          } catch {}
        });
        sse.addEventListener("access_reset", (ev: MessageEvent) => {
          if (!mounted) return;
          try {
            const payload = JSON.parse(ev.data);
            if (payload?.accessResetAt) {
              updateActiveAccessResetFloor(payload.accessResetAt);
            }
            const activeFb = firebaseAuthUser || auth.currentUser;
            if (activeFb) {
              fetchHubSnapshot(activeFb, false);
              fetchFirestoreAuthoritative(activeFb, false);
            }
          } catch {}
        });
        sse.addEventListener("user_upsert", (ev: MessageEvent) => {
          if (!mounted) return;
          try {
            const incoming = JSON.parse(ev.data);
            if (!incoming?.email) return;
            const em = String(incoming.email).toLowerCase().trim();
            removeDeletedTenantEmail(em);
            pendingDeletedEmailsRef.current.delete(em);
            const next = hubUsersRef.current.filter(
              (u) => String(u.email || "").toLowerCase().trim() !== em && u.uid !== incoming.uid
            );
            next.unshift(incoming);
            hubUsersRef.current = next;
            if (incoming.statusPersetujuan && incoming.statusPersetujuan !== "menunggu") {
              resolveLiveNotification(incoming.uid || incoming.id, em);
            }
            recomputeUsers();
          } catch {}
        });
        sse.addEventListener("user_delete", (ev: MessageEvent) => {
          if (!mounted) return;
          try {
            const payload = JSON.parse(ev.data);
            const delEmail = String(payload?.email || "").toLowerCase().trim();
            const delUid = String(payload?.uid || "");
            hubUsersRef.current = hubUsersRef.current.filter(
              (u) =>
                !(
                  (delUid && (u.uid === delUid || u.id === delUid)) ||
                  (delEmail && String(u.email || "").toLowerCase().trim() === delEmail)
                )
            );
            resolveLiveNotification(delUid, delEmail);
            recomputeUsers();
          } catch {}
        });
        sse.addEventListener("device_upsert", (ev: MessageEvent) => {
          if (!mounted) return;
          try {
            const incoming = JSON.parse(ev.data);
            if (!incoming?.deviceId) return;
            hubDevicesRef.current = [
              incoming,
              ...hubDevicesRef.current.filter((d) => d.deviceId !== incoming.deviceId),
            ];
            recomputeDevices();
          } catch {}
        });
        sse.addEventListener("device_delete", (ev: MessageEvent) => {
          if (!mounted) return;
          try {
            const payload = JSON.parse(ev.data);
            if (payload?.deviceId) {
              hubDevicesRef.current = hubDevicesRef.current.filter(
                (d) => d.deviceId !== payload.deviceId
              );
              recomputeDevices();
            }
          } catch {}
        });
        sse.onerror = () => {
          if (!mounted) return;
          if (sse) {
            try {
              sse.close();
            } catch {}
            sse = null;
          }
          if (sseReconnectTimer !== null) window.clearTimeout(sseReconnectTimer);
          sseReconnectTimer = window.setTimeout(() => {
            if (mounted) connectSseStream(fbUser, true);
          }, 10_000);
        };
      } catch {}
    };

    // Channel 1: Authenticated Express Real-Time Snapshot + SSE Stream (any verified active Admin)
    if (activeFbForHub && isAuthorizedAdminSession) {
      fetchHubSnapshot(activeFbForHub, false).finally(() => {
        if (mounted) setLoading(false);
      });
      connectSseStream(activeFbForHub, false);
    } else if (!firebaseAuthUser) {
      setLoading(false);
    }

    // Channel 2 & 3: Cloud Firestore Authoritative REST Fetch + SDK onSnapshot + Focus/Interval Safety Net
    let unsubUsers: (() => void) | null = null;
    let unsubDevices: (() => void) | null = null;
    let pollTimer: number | null = null;
    let handleWindowFocus: (() => void) | null = null;
    let handleVisibilityChange: (() => void) | null = null;

    if (activeFbForHub?.uid && isAuthorizedAdminSession) {
      // Immediate authoritative fetch on mount so Admin never waits on WebChannel negotiation
      fetchFirestoreAuthoritative(activeFbForHub, false).finally(() => {
        if (mounted) setLoading(false);
      });

      // Live real-time push listeners via Firestore SDK
      try {
        unsubUsers = onSnapshot(
          collection(db, "users"),
          (snapshot) => {
            if (!mounted) return;
            setFirestoreSyncError(null);
            const list: any[] = [];
            const wasPrimed = firestoreListenerPrimedRef.current;
            snapshot.forEach((docSnap) => {
              const data = docSnap.data();
              const em = extractRecordEmail(data);
              if (data && em) {
                const rec: Record<string, any> = {
                  id: docSnap.id,
                  uid: data.uid || docSnap.id,
                  ...data,
                  email: em,
                };
                list.push(rec);

                if (isMainAdminEmail(em)) return;
                const st = String(data.statusPersetujuan || "menunggu").toLowerCase();
                if (st === "menunggu") {
                  const sig = `${st}|${data.namaLengkap || ""}|${data.namaSPPG || ""}|${data.profesi || ""}|${data.noHp || ""}`;
                  const prevSig = seenWaitingSigsRef.current.get(em);
                  seenWaitingSigsRef.current.set(em, sig);
                  if (wasPrimed && prevSig !== sig) {
                    pushLiveNotification({
                      id: `${em}_${Date.now()}`,
                      uid: String(rec.uid || rec.id),
                      email: em,
                      namaLengkap: String(rec.namaLengkap || em.split("@")[0] || "Pengguna Baru"),
                      profesi: String(rec.profesi || "Ahli Gizi"),
                      namaSPPG: String(rec.namaSPPG || "-"),
                      noHp: String(rec.noHp || "-"),
                      kind: prevSig ? "identity_update" : "new_registration",
                      timestamp:
                        typeof rec.updatedAt === "string" ? rec.updatedAt : new Date().toISOString(),
                    });
                  }
                } else {
                  seenWaitingSigsRef.current.delete(em);
                  resolveLiveNotification(String(rec.uid || rec.id), em);
                }
              }
            });
            firestoreListenerPrimedRef.current = true;
            firestoreUsersRef.current = list;
            recomputeUsers();
            setHasLoadedFirestoreUsers(true);
            setLoading(false);
          },
          (err) => {
            console.warn("Firestore users listener notice:", err);
            // Fall back smoothly to authoritative REST fetch when SDK stream hits hiccup
            if (mounted) {
              fetchFirestoreAuthoritative(activeFbForHub, false).finally(() => {
                if (mounted) setLoading(false);
              });
            }
          }
        );
      } catch {
        if (mounted) setLoading(false);
      }

      try {
        unsubDevices = onSnapshot(
          collection(db, "devices"),
          (snapshot) => {
            if (!mounted) return;
            const list: DeviceRecord[] = [];
            snapshot.forEach((docSnap) => {
              const data = docSnap.data() as DeviceRecord;
              if (data && data.deviceId) list.push(data);
            });
            firestoreDevicesRef.current = list;
            recomputeDevices();
          },
          (err) => {
            console.warn("Firestore devices listener notice:", err);
          }
        );
      } catch {}

      // Refresh immediately when Admin returns to laptop/tab after testing on HP or Incognito
      handleWindowFocus = () => {
        if (mounted) {
          fetchHubSnapshot(activeFbForHub, false);
          fetchFirestoreAuthoritative(activeFbForHub, false);
        }
      };
      handleVisibilityChange = () => {
        if (mounted && document.visibilityState === "visible") {
          fetchHubSnapshot(activeFbForHub, false);
          fetchFirestoreAuthoritative(activeFbForHub, false);
        }
      };
      window.addEventListener("focus", handleWindowFocus);
      document.addEventListener("visibilitychange", handleVisibilityChange);

      // Gentle 15-second visible background poll across BOTH Firestore & Hub
      pollTimer = window.setInterval(() => {
        if (mounted && document.visibilityState === "visible") {
          fetchHubSnapshot(activeFbForHub, false);
          fetchFirestoreAuthoritative(activeFbForHub, false);
        }
      }, 15_000);
    } else if (authUser?.uid) {
      setLoading(false);
    }

    return () => {
      mounted = false;
      if (sseReconnectTimer !== null) window.clearTimeout(sseReconnectTimer);
      if (sse) sse.close();
      if (unsubUsers) unsubUsers();
      if (unsubDevices) unsubDevices();
      if (pollTimer !== null) window.clearInterval(pollTimer);
      if (handleWindowFocus) window.removeEventListener("focus", handleWindowFocus);
      if (handleVisibilityChange) document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [firebaseAuthUser, authUser?.uid, isAuthorizedAdminSession, fetchHubSnapshot, fetchFirestoreAuthoritative, recomputeUsers, recomputeDevices, pushLiveNotification, resolveLiveNotification, showToast]);

  const todayIso = getTodayIsoLocal();

  // Compute summary stats
  const stats = useMemo(() => {
    let menunggu = 0;
    let aktif = 0;
    let kedaluwarsa = 0;
    let diblokir = 0;
    let belumBatasWaktu = 0;
    let aktifBelumBatasWaktu = 0;
    users.forEach((u) => {
      const cat = getEffectiveCategory(u, todayIso);
      if (cat === "menunggu") menunggu++;
      else if (cat === "aktif") aktif++;
      else if (cat === "kedaluwarsa") kedaluwarsa++;
      else if (cat === "diblokir") diblokir++;
      if (hasNoTimeLimit(u)) {
        belumBatasWaktu++;
        if (cat === "aktif") {
          aktifBelumBatasWaktu++;
        }
      }
    });
    return {
      total: users.length,
      menunggu,
      aktif,
      kedaluwarsa,
      diblokir,
      belumBatasWaktu,
      aktifBelumBatasWaktu,
    };
  }, [users, todayIso]);

  // Get draft values for a user (falling back to persisted user fields)
  const getUserDraft = useCallback(
    (u: any): UserDraft => {
      const key = String(u.email || "").toLowerCase().trim();
      if (drafts[key]) return drafts[key];
      const defaultNote =
        getEffectiveCategory(u, todayIso) === "menunggu" && !u.keterangan
          ? DEFAULT_WAITING_NOTE
          : String(u.keterangan ?? "");
      const rawKuota = Number(u.kuotaPerangkat);
      const safeKuota = Number.isFinite(rawKuota) && rawKuota >= 0 ? Math.min(100, Math.floor(rawKuota)) : 0;
      const rawKontrol = String(u.kontrolAkses || "standar").toLowerCase();
      const safeKontrol: UserDraft["kontrolAkses"] =
        rawKontrol === "terbatas" || rawKontrol === "baca_saja" || rawKontrol === "penuh"
          ? (rawKontrol as UserDraft["kontrolAkses"])
          : "standar";
      return {
        mulaiPada: typeof u.mulaiPada === "string" ? u.mulaiPada.trim() : "",
        berakhirPada: typeof u.berakhirPada === "string" ? u.berakhirPada.trim() : "",
        keterangan: defaultNote,
        kuotaPerangkat: safeKuota,
        kontrolAkses: safeKontrol,
      };
    },
    [drafts, todayIso]
  );

  const isDraftDirty = useCallback(
    (u: any): boolean => {
      const key = String(u.email || "").toLowerCase().trim();
      const d = drafts[key];
      if (!d) return false;
      const origMulai = typeof u.mulaiPada === "string" ? u.mulaiPada.trim() : "";
      const origBerakhir = typeof u.berakhirPada === "string" ? u.berakhirPada.trim() : "";
      const origKet =
        getEffectiveCategory(u, todayIso) === "menunggu" && !u.keterangan
          ? DEFAULT_WAITING_NOTE
          : String(u.keterangan ?? "");
      const origKuota = Number.isFinite(Number(u.kuotaPerangkat))
        ? Math.max(0, Math.min(100, Math.floor(Number(u.kuotaPerangkat))))
        : 0;
      const origKontrol =
        u.kontrolAkses === "terbatas" || u.kontrolAkses === "baca_saja" || u.kontrolAkses === "penuh"
          ? u.kontrolAkses
          : "standar";
      return (
        d.mulaiPada !== origMulai ||
        d.berakhirPada !== origBerakhir ||
        d.keterangan !== origKet ||
        d.kuotaPerangkat !== origKuota ||
        d.kontrolAkses !== origKontrol
      );
    },
    [drafts, todayIso]
  );

  const updateUserDraft = (u: any, patch: Partial<UserDraft>) => {
    const key = String(u.email || "").toLowerCase().trim();
    const current = getUserDraft(u);
    setDrafts((prev) => ({
      ...prev,
      [key]: {
        ...current,
        ...patch,
      },
    }));
  };

  // Core persistence helper: saves user access changes simultaneously to Local, Real-Time Hub (+ auto Webhook), and Firestore
  const persistUserAccessUpdate = async (
    targetUser: any,
    updates: {
      statusPersetujuan?: "aktif" | "menunggu" | "diblokir";
      peran?: "USER" | "ADMIN";
      mulaiPada?: string;
      berakhirPada?: string;
      keterangan?: string;
      suspensionMode?: "penangguhan" | "pemblokiran" | "";
      kuotaPerangkat?: number;
      kontrolAkses?: "standar" | "terbatas" | "baca_saja" | "penuh";
    },
    successMessage: string
  ) => {
    const email = String(targetUser.email || "").toLowerCase().trim();
    if (!email) return;

    setSavingEmail(email);
    const nowIso = new Date().toISOString();
    const emailAccDocId = getEmailAccDocId(email);
    const deviceLinkedUids = [...firestoreDevicesRef.current, ...hubDevicesRef.current]
      .filter((d) => String(d?.userEmail || "").toLowerCase().trim() === email && d.userUid)
      .map((d) => String(d.userUid).trim());
    const fsMatchedUids = firestoreUsersRef.current
      .filter((item) => String(item?.email || "").toLowerCase().trim() === email)
      .map((item) => String(item.uid || item.id || "").trim());
    const docIds: string[] = Array.from(
      new Set(
        [
          targetUser.uid || targetUser.id,
          ...(targetUser._allIds || []),
          ...fsMatchedUids,
          ...deviceLinkedUids,
          emailAccDocId,
        ].filter(Boolean)
      )
    );

    const nextMulai =
      updates.mulaiPada !== undefined
        ? updates.mulaiPada.trim()
        : typeof targetUser.mulaiPada === "string"
        ? targetUser.mulaiPada.trim()
        : "";
    const nextBerakhir =
      updates.berakhirPada !== undefined
        ? updates.berakhirPada.trim()
        : typeof targetUser.berakhirPada === "string"
        ? targetUser.berakhirPada.trim()
        : "";
    const nextStatus = updates.statusPersetujuan || targetUser.statusPersetujuan || "menunggu";
    const nextPeran =
      updates.peran && isMainAdminSession
        ? updates.peran
        : targetUser.peran === "ADMIN"
        ? "ADMIN"
        : "USER";
    const nextKeterangan =
      updates.keterangan !== undefined
        ? updates.keterangan.trim()
        : typeof targetUser.keterangan === "string"
        ? targetUser.keterangan.trim()
        : "";

    const effectivePeran = isMainAdminEmail(email) ? "ADMIN" : nextPeran;
    const effectiveStatus = isMainAdminEmail(email) ? "aktif" : nextStatus;
    const nextSuspensionMode =
      effectiveStatus === "aktif"
        ? ""
        : updates.suspensionMode !== undefined
        ? updates.suspensionMode
        : effectiveStatus === "diblokir"
        ? targetUser.suspensionMode || "pemblokiran"
        : "";
    const nextKuotaPerangkat =
      updates.kuotaPerangkat !== undefined
        ? Math.max(0, Math.min(100, Math.floor(Number(updates.kuotaPerangkat) || 0)))
        : Math.max(0, Math.min(100, Math.floor(Number(targetUser.kuotaPerangkat) || 0)));
    const nextKontrolAkses =
      updates.kontrolAkses !== undefined
        ? updates.kontrolAkses
        : targetUser.kontrolAkses === "terbatas" ||
          targetUser.kontrolAkses === "baca_saja" ||
          targetUser.kontrolAkses === "penuh"
        ? targetUser.kontrolAkses
        : "standar";

    const floorMs = getActiveAccessResetFloorMs();
    const safeApprovedIso = new Date(Math.max(Date.now(), floorMs + 5000)).toISOString();
    const prevApprovedMs = getTimestampMs(targetUser.approvedAt);
    const nextApprovedAt =
      effectiveStatus === "aktif"
        ? updates.statusPersetujuan === undefined && prevApprovedMs >= floorMs
          ? String(targetUser.approvedAt)
          : safeApprovedIso
        : "";
    const nextRevokedAllAt =
      effectiveStatus === "aktif" || effectiveStatus === "diblokir"
        ? ""
        : typeof targetUser.revokedAllAt === "string"
        ? targetUser.revokedAllAt
        : "";

    const updatedRecord: Record<string, any> = {
      ...targetUser,
      uid: targetUser.uid || targetUser.id,
      id: targetUser.uid || targetUser.id,
      email,
      peran: effectivePeran,
      statusPersetujuan: effectiveStatus,
      suspensionMode: nextSuspensionMode,
      kuotaPerangkat: nextKuotaPerangkat,
      kontrolAkses: nextKontrolAkses,
      mulaiPada: nextMulai,
      berakhirPada: nextBerakhir,
      approvedAt: nextApprovedAt,
      revokedAllAt: nextRevokedAllAt,
      keterangan: nextKeterangan,
      updatedAt: nowIso,
    };
    delete updatedRecord._allIds;
    delete updatedRecord._fromDeviceFallback;
    removeDeletedTenantEmail(email);

    try {
      // Optimistically update local refs & state so UI feels instantaneous
      const applyToList = (list: any[]) => {
        const filtered = list.filter(
          (item) => String(item.email || "").toLowerCase().trim() !== email
        );
        return [updatedRecord, ...filtered];
      };
      hubUsersRef.current = applyToList(hubUsersRef.current);
      firestoreUsersRef.current = applyToList(firestoreUsersRef.current);
      const patchMatchingDevices = (devList: DeviceRecord[]): DeviceRecord[] =>
        devList.map((d) => {
          const dEmail = String(d?.userEmail || "").toLowerCase().trim();
          const dUid = String(d?.userUid || "").trim();
          if (dEmail === email || (dUid && docIds.includes(dUid))) {
            return {
              ...d,
              userEmail: email,
              peran: effectivePeran,
              statusPersetujuan: effectiveStatus,
            };
          }
          return d;
        });
      const updatedMatchingDevices = Array.from(
        new Map(
          [...hubDevicesRef.current, ...firestoreDevicesRef.current]
            .filter((d) => {
              const dEmail = String(d?.userEmail || "").toLowerCase().trim();
              const dUid = String(d?.userUid || "").trim();
              return d?.deviceId && (dEmail === email || (dUid && docIds.includes(dUid)));
            })
            .map((d) => [d.deviceId, { ...d, userEmail: email, peran: effectivePeran, statusPersetujuan: effectiveStatus }])
        ).values()
      );
      hubDevicesRef.current = patchMatchingDevices(hubDevicesRef.current);
      firestoreDevicesRef.current = patchMatchingDevices(firestoreDevicesRef.current);
      try {
        localStorage.setItem(`offline_user_${updatedRecord.uid}`, JSON.stringify(updatedRecord));
      } catch {}
      recomputeDevices();

      // Clear draft so UI reflects authoritative saved state cleanly
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[email];
        return next;
      });

      // Push to Express Real-Time Hub (+ optional Apps Script Webhook) AND Cloud Firestore (Direct REST + SDK fallback)
      const activeFbUser = firebaseAuthUser || auth.currentUser;
      let idToken = activeFbUser ? await activeFbUser.getIdToken(false).catch(() => null) : null;
      let anyCloudWriteFailed = false;
      let lastCloudErr: string | null = null;

      await Promise.all([
        syncUserToRealtimeHub(updatedRecord),
        idToken
          ? fetch("/api/admin/neon-users/access", {
              method: "POST",
              headers: {
                Authorization: `Bearer ${idToken}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                userId: updatedRecord.uid,
                email,
                approvalStatus:
                  effectiveStatus === "aktif"
                    ? "aktif"
                    : effectiveStatus === "diblokir"
                      ? "diblokir"
                      : "menunggu",
                role: effectivePeran === "ADMIN" ? "ADMIN" : "USER",
                note: nextKeterangan,
              }),
            }).catch(() => null)
          : Promise.resolve(null),
        ...docIds.map(async (docId) => {
          const cleanPayload = stripUndefinedDeep({
            ...updatedRecord,
            uid: docId,
            id: docId,
            updatedAt: nowIso,
          });
          // Primary fast path: Direct Authenticated Cloud Firestore REST PATCH (keepalive)
          if (idToken) {
            let restRes = await firestoreRestUpsertDoc("users", docId, cleanPayload, {
              idToken,
              keepalive: true,
              timeoutMs: 5500,
            });
            if (!restRes.ok && restRes.permissionDenied && activeFbUser) {
              const freshToken = await activeFbUser.getIdToken(true).catch(() => null);
              if (freshToken) {
                idToken = freshToken;
                restRes = await firestoreRestUpsertDoc("users", docId, cleanPayload, {
                  idToken: freshToken,
                  keepalive: true,
                  timeoutMs: 5500,
                });
              }
            }
            if (restRes.ok) return;
            lastCloudErr = restRes.error || null;
          }
          // Fallback path: Firestore SDK setDoc
          const sdkOk = await fetchWithTimeout(
            setDoc(
              doc(db, "users", docId),
              stripUndefinedDeep({
                ...cleanPayload,
                updatedAt: serverTimestamp(),
              }),
              { merge: true }
            )
              .then(() => {
                reportFirestoreWriteResult(true);
                return true;
              })
              .catch((err) => {
                reportFirestoreWriteResult(false, err);
                lastCloudErr = err?.message || String(err);
                return false;
              }),
            5000,
            false
          );
          if (!sdkOk) anyCloudWriteFailed = true;
        }),
        ...updatedMatchingDevices.map(async (dev) => {
          if (!dev?.deviceId || !dev.deviceType || !dev.sessionState) return;
          const devPayload = stripUndefinedDeep({
            deviceId: dev.deviceId,
            deviceType: dev.deviceType,
            deviceModel: String(dev.deviceModel || dev.deviceType).slice(0, 100),
            osName: String(dev.osName || "Tidak Diketahui").slice(0, 80),
            browserName: String(dev.browserName || "Browser Web").slice(0, 80),
            screenResolution: String(dev.screenResolution || "-").slice(0, 40),
            viewportSize: String(dev.viewportSize || "-").slice(0, 40),
            language: String(dev.language || "id-ID").slice(0, 32),
            timezone: String(dev.timezone || "Asia/Jakarta").slice(0, 80),
            ipAddress: String(dev.ipAddress || "Terdeteksi").slice(0, 64),
            userAgent: String(dev.userAgent || "").slice(0, 320),
            sessionState: dev.sessionState,
            userUid: dev.userUid ? String(dev.userUid).slice(0, 128) : null,
            userEmail: email,
            userName: dev.userName ? String(dev.userName).slice(0, 160) : null,
            namaSPPG: dev.namaSPPG ? String(dev.namaSPPG).slice(0, 160) : null,
            peran: effectivePeran,
            statusPersetujuan: effectiveStatus,
            isOnline: Boolean(dev.isOnline),
            firstSeenAt: String(dev.firstSeenAt || nowIso).slice(0, 64),
            lastSeenAt: String(dev.lastSeenAt || nowIso).slice(0, 64),
            updatedAt: nowIso,
          });
          if (idToken) {
            await firestoreRestUpsertDoc("devices", dev.deviceId, devPayload, {
              idToken,
              keepalive: true,
              timeoutMs: 4000,
            }).catch(() => null);
          }
        }),
      ]);

      setRecentlySavedEmail(email);
      window.setTimeout(() => {
        setRecentlySavedEmail((prev) => (prev === email ? null : prev));
      }, 2400);
      if (anyCloudWriteFailed && activeFbUser) {
        showToast("error", NOTIF_MESSAGES.GENERAL_SAVE_ERROR);
      } else {
        if (effectiveStatus !== "menunggu") {
          resolveLiveNotification(updatedRecord.uid || updatedRecord.id, email);
        }
        showToast("success", successMessage);
      }
    } catch {
      showToast("error", NOTIF_MESSAGES.GENERAL_SAVE_ERROR);
    } finally {
      setSavingEmail(null);
    }
  };

  // Quick ACC action for pending users
  const handleAccUser = (u: any) => {
    const draft = getUserDraft(u);
    let nextBerakhir = draft.berakhirPada;
    if (nextBerakhir && todayIso > nextBerakhir) {
      nextBerakhir = "";
    }
    const cleanKet = draft.keterangan.trim();
    const isReplaceableWaiting =
      !cleanKet ||
      cleanKet === DEFAULT_WAITING_NOTE ||
      cleanKet === REVOKED_ACCESS_WAITING_NOTE ||
      cleanKet.toLowerCase().includes("akses diputus oleh admin");
    const nextKet = isReplaceableWaiting
      ? "Akses disetujui (ACC) oleh Admin Odhe Gizi"
      : draft.keterangan;

    persistUserAccessUpdate(
      u,
      {
        statusPersetujuan: "aktif",
        suspensionMode: "",
        mulaiPada: draft.mulaiPada,
        berakhirPada: nextBerakhir,
        keterangan: nextKet,
        kuotaPerangkat: draft.kuotaPerangkat,
        kontrolAkses: draft.kontrolAkses,
      },
      `Pengguna ${u.email} berhasil di-ACC dan langsung aktif.`
    );
  };

  // Resume dashboard access (from stopped / diblokir or expired / kedaluwarsa state)
  const handleResumeUser = (u: any) => {
    const draft = getUserDraft(u);
    let nextBerakhir = draft.berakhirPada;
    if (nextBerakhir && todayIso > nextBerakhir) {
      nextBerakhir = "";
    }
    const replaceableNotes = new Set([
      "",
      DEFAULT_WAITING_NOTE,
      REVOKED_ACCESS_WAITING_NOTE,
      "Akses diblokir oleh Admin Odhe Gizi",
      "Masa akses dashboard dihentikan sementara oleh Admin Odhe Gizi",
    ]);
    const cleanKet = draft.keterangan.trim();
    const nextKet =
      replaceableNotes.has(cleanKet) || cleanKet.toLowerCase().includes("akses diputus oleh admin")
        ? "Masa akses dashboard dilanjutkan (aktif) oleh Admin Odhe Gizi"
        : draft.keterangan;

    persistUserAccessUpdate(
      u,
      {
        statusPersetujuan: "aktif",
        suspensionMode: "",
        mulaiPada: draft.mulaiPada,
        berakhirPada: nextBerakhir,
        keterangan: nextKet,
        kuotaPerangkat: draft.kuotaPerangkat,
        kontrolAkses: draft.kontrolAkses,
      },
      `Masa akses dashboard ${u.email} berhasil dilanjutkan (aktif kembali).`
    );
  };

  // Return user to Daftar Tunggu
  const handleReturnToWaiting = (u: any) => {
    const draft = getUserDraft(u);
    const nextKet =
      !draft.keterangan.trim() ||
      draft.keterangan === "Akses disetujui (ACC) oleh Admin Odhe Gizi" ||
      draft.keterangan === "Masa akses dashboard dilanjutkan (aktif) oleh Admin Odhe Gizi" ||
      draft.keterangan === "Masa akses dashboard dihentikan sementara oleh Admin Odhe Gizi" ||
      draft.keterangan === "Akses diblokir oleh Admin Odhe Gizi"
        ? DEFAULT_WAITING_NOTE
        : draft.keterangan;

    persistUserAccessUpdate(
      u,
      {
        statusPersetujuan: "menunggu",
        suspensionMode: "",
        mulaiPada: draft.mulaiPada,
        berakhirPada: draft.berakhirPada,
        keterangan: nextKet,
        kuotaPerangkat: draft.kuotaPerangkat,
        kontrolAkses: draft.kontrolAkses,
      },
      `${u.email} dikembalikan ke Daftar Tunggu.`
    );
  };

  // Suspend user dashboard access temporarily (preserves all workspace data safely)
  const handleSuspendUser = (u: any) => {
    const draft = getUserDraft(u);
    const replaceableNotes = new Set([
      "",
      DEFAULT_WAITING_NOTE,
      REVOKED_ACCESS_WAITING_NOTE,
      "Akses disetujui (ACC) oleh Admin Odhe Gizi",
      "Akses Aktif Otomatis",
      "Masa akses dashboard dilanjutkan (aktif) oleh Admin Odhe Gizi",
    ]);
    const cleanKet = draft.keterangan.trim();
    const nextKet =
      replaceableNotes.has(cleanKet) || cleanKet.toLowerCase().includes("akses diputus oleh admin")
        ? "Masa akses dashboard dihentikan sementara oleh Admin Odhe Gizi"
        : draft.keterangan;

    persistUserAccessUpdate(
      u,
      {
        statusPersetujuan: "diblokir",
        suspensionMode: "penangguhan",
        mulaiPada: draft.mulaiPada,
        berakhirPada: draft.berakhirPada,
        keterangan: nextKet,
        kuotaPerangkat: draft.kuotaPerangkat,
        kontrolAkses: draft.kontrolAkses,
      },
      `Akses ${u.email} ditangguhkan sementara. Data tersimpan tetap aman.`
    );
  };

  // Permanently block user account access
  const handleBlockUser = (u: any) => {
    const draft = getUserDraft(u);
    const replaceableNotes = new Set([
      "",
      DEFAULT_WAITING_NOTE,
      REVOKED_ACCESS_WAITING_NOTE,
      "Akses disetujui (ACC) oleh Admin Odhe Gizi",
      "Akses Aktif Otomatis",
      "Masa akses dashboard dilanjutkan (aktif) oleh Admin Odhe Gizi",
      "Masa akses dashboard dihentikan sementara oleh Admin Odhe Gizi",
    ]);
    const cleanKet = draft.keterangan.trim();
    const nextKet =
      replaceableNotes.has(cleanKet) || cleanKet.toLowerCase().includes("akses diputus oleh admin")
        ? "Akses diblokir oleh Admin Odhe Gizi"
        : draft.keterangan;

    persistUserAccessUpdate(
      u,
      {
        statusPersetujuan: "diblokir",
        suspensionMode: "pemblokiran",
        mulaiPada: draft.mulaiPada,
        berakhirPada: draft.berakhirPada,
        keterangan: nextKet,
        kuotaPerangkat: draft.kuotaPerangkat,
        kontrolAkses: draft.kontrolAkses,
      },
      `Akun ${u.email} berhasil diblokir.`
    );
  };

  // Toggle secondary Admin role (Main Admin only)
  const handleToggleAdminRole = (u: any) => {
    if (!isMainAdminSession || isMainAdminEmail(u?.email)) return;
    const isCurrentlyAdmin = u?.peran === "ADMIN";
    const nextPeran: "USER" | "ADMIN" = isCurrentlyAdmin ? "USER" : "ADMIN";
    const draft = getUserDraft(u);
    const nextStatus =
      !isCurrentlyAdmin && getEffectiveCategory(u, todayIso) === "menunggu"
        ? "aktif"
        : u.statusPersetujuan || "aktif";
    const cleanKet = draft.keterangan.trim();
    const nextKet =
      !isCurrentlyAdmin &&
      (cleanKet === DEFAULT_WAITING_NOTE ||
        cleanKet === REVOKED_ACCESS_WAITING_NOTE ||
        cleanKet.toLowerCase().includes("akses diputus oleh admin") ||
        !cleanKet)
        ? "Hak akses Admin Panel & Dashboard diaktifkan oleh Admin Utama"
        : draft.keterangan;

    persistUserAccessUpdate(
      u,
      {
        peran: nextPeran,
        statusPersetujuan: nextStatus,
        mulaiPada: draft.mulaiPada,
        berakhirPada: draft.berakhirPada,
        keterangan: nextKet,
      },
      isCurrentlyAdmin
        ? `Hak akses Admin untuk ${u.email} dicabut (kembali ke Pengguna Standar).`
        : `${u.email} diberi hak akses Panel Admin (tetap mengikuti masa aktif).`
    );
  };

  // Global disconnect-all non-Main-Admin accounts back to Daftar Tunggu without touching user workspace data
  const executeRevokeAllActiveUsers = useCallback(
    async (opts?: { autoMigration?: boolean }): Promise<{ ok: boolean; count: number }> => {
      if (!isMainAdminSession) return { ok: false, count: 0 };
      const activeFbUser = firebaseAuthUser || auth.currentUser;
      if (!activeFbUser) return { ok: false, count: 0 };
      if (autoMigrationRunningRef.current && opts?.autoMigration) {
        return { ok: false, count: 0 };
      }

      if (opts?.autoMigration) {
        autoMigrationRunningRef.current = true;
      } else {
        setIsRevokingAll(true);
      }

      try {
        let idToken = await activeFbUser.getIdToken(false).catch(() => null);
        if (!idToken) idToken = await activeFbUser.getIdToken(true).catch(() => null);
        if (!idToken) return { ok: false, count: 0 };

        const settingsRes = await firestoreRestGetDoc("configs", "admin_settings", {
          idToken,
          timeoutMs: 4500,
        });

        if (settingsRes.ok && settingsRes.data?.accessResetAt) {
          updateActiveAccessResetFloor(settingsRes.data.accessResetAt);
        }

        if (opts?.autoMigration && settingsRes.ok && settingsRes.data?.resetAllActiveUsers20261124At) {
          autoMigrationCheckedRef.current = true;
          return { ok: true, count: 0 };
        }

        const resetIso = new Date(
          Math.max(Date.now(), GLOBAL_ACCESS_RESET_FLOOR_MS + 1000, getActiveAccessResetFloorMs() + 1000)
        ).toISOString();
        updateActiveAccessResetFloor(resetIso);

        // Collect every known non-Main-Admin, non-diblokir user across Cloud Firestore & Real-Time Hub
        const combinedPool = mergeDeduplicatedUsers({
          authoritative: [...firestoreUsersRef.current, ...hubUsersRef.current],
        });

        const targets = combinedPool.filter((u) => {
          const em = String(u?.email || "").toLowerCase().trim();
          if (!em || isMainAdminEmail(em)) return false;
          const st = String(u?.statusPersetujuan || "menunggu").toLowerCase();
          if (st === "diblokir") return false;
          if (opts?.autoMigration) {
            const approvedMs = getTimestampMs(u?.approvedAt);
            if (approvedMs >= GLOBAL_ACCESS_RESET_FLOOR_MS && st === "aktif") {
              return false;
            }
            return st !== "menunggu" || u?.peran === "ADMIN" || Boolean(u?.approvedAt);
          }
          return st !== "menunggu" || u?.peran === "ADMIN";
        });

        // 1. Stamp Real-Time Hub & SSE broadcast first so online sessions disconnect immediately
        await fetch("/api/realtime/revoke-all-users", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            autoMigration: Boolean(opts?.autoMigration),
            accessResetAt: resetIso,
          }),
        }).catch(() => null);

        // 2. Persist global accessResetAt epoch marker in Cloud Firestore configs/admin_settings
        const existingFirstReset = settingsRes.ok ? settingsRes.data?.resetAllActiveUsers20261124At : "";
        const configPayload = {
          accessResetAt: resetIso,
          resetAllActiveUsers20261124At: existingFirstReset || resetIso,
          updatedAt: resetIso,
          updatedBy: displayAdminEmail,
        };
        const cfgRest = await firestoreRestUpsertDoc("configs", "admin_settings", configPayload, {
          idToken,
          timeoutMs: 5500,
        });
        if (!cfgRest.ok) {
          await fetchWithTimeout(
            setDoc(
              doc(db, "configs", "admin_settings"),
              { ...configPayload, updatedAt: serverTimestamp() },
              { merge: true }
            ).catch(() => null),
            4000,
            null
          );
        }

        // 3. Batch-update all target /users/{docId} records in chunks of 6
        const docTasks: Array<{ docId: string; payload: Record<string, any> }> = [];
        const updatedUserByEmail = new Map<string, Record<string, any>>();

        targets.forEach((u) => {
          const email = String(u.email || "").toLowerCase().trim();
          const primaryId = String(u.uid || u.id || "");
          const emailAccDocId = getEmailAccDocId(email);
          const docIds: string[] = Array.from(
            new Set([primaryId, ...(u._allIds || []), emailAccDocId].filter(Boolean))
          );

          const cleanBase: Record<string, any> = {
            ...u,
            uid: primaryId,
            id: primaryId,
            email,
            peran: "USER",
            statusPersetujuan: "menunggu",
            mulaiPada: "",
            berakhirPada: "",
            approvedAt: "",
            revokedAllAt: resetIso,
            keterangan: REVOKED_ACCESS_WAITING_NOTE,
            updatedAt: resetIso,
          };
          delete cleanBase._allIds;
          delete cleanBase._fromDeviceFallback;
          updatedUserByEmail.set(email, cleanBase);

          docIds.forEach((docId) => {
            try {
              localStorage.removeItem(`offline_user_${docId}`);
            } catch {}
            if (
              docId.startsWith("device_user_") ||
              docId.startsWith("custom_user_")
            ) {
              return;
            }
            docTasks.push({
              docId,
              payload: stripUndefinedDeep({
                ...cleanBase,
                uid: docId,
                id: docId,
              }),
            });
          });
        });

        for (let i = 0; i < docTasks.length; i += 6) {
          const chunk = docTasks.slice(i, i + 6);
          await Promise.all(
            chunk.map(async ({ docId, payload }) => {
              const restRes = await firestoreRestUpsertDoc("users", docId, payload, {
                idToken: idToken!,
                timeoutMs: 6000,
              });
              if (restRes.ok) return;
              await fetchWithTimeout(
                setDoc(
                  doc(db, "users", docId),
                  stripUndefinedDeep({ ...payload, updatedAt: serverTimestamp() }),
                  { merge: true }
                ).catch(() => null),
                4500,
                null
              );
            })
          );
        }

        // 4. Reflect immediately in local in-memory lists
        const patchList = (list: any[]) =>
          list.map((item) => {
            const em = String(item?.email || "").toLowerCase().trim();
            const patched = updatedUserByEmail.get(em);
            if (!patched) return item;
            return {
              ...item,
              peran: "USER",
              statusPersetujuan: "menunggu",
              mulaiPada: "",
              berakhirPada: "",
              approvedAt: "",
              revokedAllAt: resetIso,
              keterangan: REVOKED_ACCESS_WAITING_NOTE,
              updatedAt: resetIso,
            };
          });

        const patchDevices = (list: DeviceRecord[]) =>
          list.map((d) => {
            const em = String(d?.userEmail || "").toLowerCase().trim();
            if (!em || isMainAdminEmail(em) || d.statusPersetujuan === "diblokir") return d;
            if (!updatedUserByEmail.has(em) && opts?.autoMigration) return d;
            return {
              ...d,
              peran: "USER",
              statusPersetujuan: "menunggu",
            };
          });

        firestoreUsersRef.current = patchList(firestoreUsersRef.current);
        hubUsersRef.current = patchList(hubUsersRef.current);
        firestoreDevicesRef.current = patchDevices(firestoreDevicesRef.current);
        hubDevicesRef.current = patchDevices(hubDevicesRef.current);
        setDrafts({});
        recomputeDevices();
        recomputeUsers();
        autoMigrationCheckedRef.current = true;

        if (targets.length > 0 || !opts?.autoMigration) {
          showToast(
            "success",
            `${targets.length} akun pengguna aktif telah diputus dan dikembalikan ke Daftar Tunggu untuk meminta akses kembali. Semua data tersimpan tetap aman.`
          );
        }
        return { ok: true, count: targets.length };
      } catch (err: any) {
        if (!opts?.autoMigration) {
          showToast("error", err?.message || "Gagal memutuskan akses semua pengguna.");
        }
        return { ok: false, count: 0 };
      } finally {
        if (opts?.autoMigration) {
          autoMigrationRunningRef.current = false;
        } else {
          setIsRevokingAll(false);
          setRevokeAllConfirmOpen(false);
        }
      }
    },
    [
      isMainAdminSession,
      firebaseAuthUser,
      displayAdminEmail,
      recomputeDevices,
      recomputeUsers,
      showToast,
    ]
  );

  // One-time automatic migration when Main Admin opens Panel Admin so all prior active accounts require re-approval
  useEffect(() => {
    if (!isMainAdminSession || !hasLoadedFirestoreUsers || autoMigrationCheckedRef.current) return;
    const activeFbUser = firebaseAuthUser || auth.currentUser;
    if (!activeFbUser) return;
    autoMigrationCheckedRef.current = true;
    executeRevokeAllActiveUsers({ autoMigration: true });
  }, [isMainAdminSession, hasLoadedFirestoreUsers, firebaseAuthUser, executeRevokeAllActiveUsers]);

  // Self-heal missing Cloud Firestore user docs (from Hub/Devices/Spreadsheet/Backups) & sync sibling docs when Admin opens Panel Admin
  const reconciledEmailsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!isAuthorizedAdminSession || !hasLoadedFirestoreUsers) return;
    const activeFbUser = firebaseAuthUser || auth.currentUser;
    if (!activeFbUser) return;

    const floorMs = getActiveAccessResetFloorMs();
    const deletedMap = getDeletedTenantEmailMap();
    const docsByEmail = new Map<string, any[]>();
    firestoreUsersRef.current.forEach((d) => {
      const em = extractRecordEmail(d);
      if (!em || isMainAdminEmail(em)) return;
      const arr = docsByEmail.get(em) || [];
      arr.push(d);
      docsByEmail.set(em, arr);
    });

    const syncTasks: Array<{ email: string; docId: string; payload: Record<string, any> }> = [];
    const checkedEmails = new Set<string>();

    users.forEach((u) => {
      const em = extractRecordEmail(u);
      if (!em || isMainAdminEmail(em) || reconciledEmailsRef.current.has(em)) return;
      if (pendingDeletedEmailsRef.current.has(em)) return;

      const rawDocs = docsByEmail.get(em) || [];
      const emailAccId = getEmailAccDocId(em);
      if (!emailAccId) return;

      const st = String(u.statusPersetujuan || "menunggu").toLowerCase();
      const normalizedStatus: "aktif" | "menunggu" | "diblokir" =
        st === "diblokir" ? "diblokir" : st === "menunggu" || st === "pending" ? "menunggu" : "aktif";
      const approvedMs = getTimestampMs(u.approvedAt);
      const isValidAktif = normalizedStatus === "aktif" && approvedMs >= floorMs;

      // 1. Backfill ANY discovered user email (Hub, Device, Spreadsheet, Backup) that has 0 docs in Cloud Firestore
      if (rawDocs.length === 0) {
        const deletedAtMs = deletedMap[em];
        const actMs = Math.max(
          getTimestampMs(u.loginTerakhir),
          getTimestampMs(u.updatedAt),
          getTimestampMs(u.createdAt)
        );
        if (deletedAtMs && actMs <= deletedAtMs + 1500) {
          reconciledEmailsRef.current.add(em);
          return;
        }

        const rawUid = String(u.uid || u.id || "").trim();
        const isUsableDocId =
          rawUid &&
          !rawUid.startsWith("device_user_") &&
          !rawUid.startsWith("user_") &&
          !rawUid.startsWith("backup_user_") &&
          /^[a-zA-Z0-9_-]{3,128}$/.test(rawUid);
        const targetDocId = isUsableDocId ? rawUid : emailAccId;
        const nowSyncIso = new Date().toISOString();
        const cleanPayload: Record<string, any> = {
          ...u,
          uid: targetDocId,
          id: targetDocId,
          email: em,
          namaLengkap: String(u.namaLengkap || em.split("@")[0] || "Pengguna Baru").slice(0, 160),
          profesi: String(u.profesi || "Ahli Gizi / Pengelola SPPG").slice(0, 120),
          namaSPPG: String(u.namaSPPG || "").slice(0, 160),
          noHp: String(u.noHp || "").slice(0, 40),
          peran: u.peran === "ADMIN" ? "ADMIN" : "USER",
          statusPersetujuan: normalizedStatus,
          mulaiPada: typeof u.mulaiPada === "string" ? u.mulaiPada : "",
          berakhirPada: typeof u.berakhirPada === "string" ? u.berakhirPada : "",
          approvedAt:
            normalizedStatus === "aktif" ? String(u.approvedAt || nowSyncIso) : "",
          revokedAllAt: typeof u.revokedAllAt === "string" ? u.revokedAllAt : "",
          keterangan: typeof u.keterangan === "string" ? u.keterangan : "",
          sumber: String(u.sumber || "Login Google"),
          authProvider: u.authProvider || "google",
          emailVerified: true,
          loginPertama: u.loginPertama || u.createdAt || nowSyncIso,
          createdAt: u.createdAt || u.loginPertama || nowSyncIso,
          updatedAt: nowSyncIso,
        };
        delete cleanPayload._allIds;
        delete cleanPayload._fromDeviceFallback;
        delete cleanPayload.isNotRegistered;
        delete cleanPayload.sandi;

        checkedEmails.add(em);
        syncTasks.push({
          email: em,
          docId: targetDocId,
          payload: stripUndefinedDeep(cleanPayload),
        });
        return;
      }

      // 2. Existing sibling & email_acc_* reconciliation for already-approved/blocked accounts
      if (!isValidAktif && normalizedStatus !== "diblokir") {
        reconciledEmailsRef.current.add(em);
        return;
      }

      const deviceLinkedUids = [...firestoreDevicesRef.current, ...hubDevicesRef.current]
        .filter((d) => String(d?.userEmail || "").toLowerCase().trim() === em && d.userUid)
        .map((d) => String(d.userUid).trim());
      const allTargetIds = Array.from(
        new Set([...(u._allIds || []), ...rawDocs.map((d) => String(d.id || d.uid || "")), ...deviceLinkedUids, emailAccId].filter(Boolean))
      );

      const emailAccDoc = rawDocs.find((d) => String(d.id || d.uid) === emailAccId);
      const needsSyncIds = allTargetIds.filter((docId) => {
        const match = rawDocs.find((d) => String(d.id || d.uid) === docId);
        if (docId === emailAccId && !emailAccDoc) return true;
        if (!match) return false;
        const mStatus = String(match.statusPersetujuan || "menunggu").toLowerCase();
        if (mStatus !== normalizedStatus) return true;
        if (isValidAktif && String(match.approvedAt || "") !== String(u.approvedAt || "")) return true;
        if (String(match.berakhirPada || "") !== String(u.berakhirPada || "")) return true;
        if (String(match.mulaiPada || "") !== String(u.mulaiPada || "")) return true;
        return false;
      });

      if (needsSyncIds.length === 0) {
        reconciledEmailsRef.current.add(em);
        return;
      }

      checkedEmails.add(em);
      const nowSyncIso = new Date().toISOString();
      const baseClean: Record<string, any> = {
        ...u,
        email: em,
        peran: u.peran === "ADMIN" ? "ADMIN" : "USER",
        statusPersetujuan: normalizedStatus,
        mulaiPada: typeof u.mulaiPada === "string" ? u.mulaiPada : "",
        berakhirPada: typeof u.berakhirPada === "string" ? u.berakhirPada : "",
        approvedAt: isValidAktif ? String(u.approvedAt || "") : "",
        revokedAllAt: "",
        keterangan: typeof u.keterangan === "string" ? u.keterangan : "",
        updatedAt: nowSyncIso,
      };
      delete baseClean._allIds;
      delete baseClean._fromDeviceFallback;
      delete baseClean.isNotRegistered;
      delete baseClean.sandi;

      needsSyncIds.forEach((docId) => {
        syncTasks.push({
          email: em,
          docId,
          payload: stripUndefinedDeep({
            ...baseClean,
            uid: docId,
            id: docId,
          }),
        });
      });
    });

    if (syncTasks.length === 0) return;

    (async () => {
      const idToken = await activeFbUser.getIdToken(false).catch(() => null);
      if (!idToken) return;
      const persistedDocs: Record<string, any>[] = [];
      const succeededEmails = new Set<string>();
      const failedEmails = new Set<string>();

      for (let i = 0; i < syncTasks.length; i += 6) {
        const chunk = syncTasks.slice(i, i + 6);
        await Promise.all(
          chunk.map(async ({ email, docId, payload }) => {
            const res = await firestoreRestUpsertDoc("users", docId, payload, {
              idToken,
              timeoutMs: 5000,
            }).catch(() => ({ ok: false }));
            if (res && res.ok) {
              succeededEmails.add(email);
              persistedDocs.push(payload);
            } else {
              failedEmails.add(email);
            }
          })
        );
      }

      checkedEmails.forEach((em) => {
        if (!failedEmails.has(em) && succeededEmails.has(em)) {
          reconciledEmailsRef.current.add(em);
        }
      });

      if (persistedDocs.length > 0) {
        const existingIds = new Set(
          firestoreUsersRef.current.map((d) => String(d.id || d.uid || ""))
        );
        const additions = persistedDocs.filter((p) => !existingIds.has(String(p.id)));
        if (additions.length > 0) {
          firestoreUsersRef.current = [...additions, ...firestoreUsersRef.current];
          recomputeUsers();
        }
      }
    })();
  }, [isAuthorizedAdminSession, hasLoadedFirestoreUsers, users, firebaseAuthUser, recomputeUsers]);

  // Save draft changes (dates + keterangan + kuota & kontrol)
  const handleSaveDraft = (u: any) => {
    setConfirmSaveSopUser(u);
  };

  const executeConfirmedSaveDraft = () => {
    const u = confirmSaveSopUser;
    setConfirmSaveSopUser(null);
    if (!u) return;
    const draft = getUserDraft(u);
    persistUserAccessUpdate(
      u,
      {
        mulaiPada: draft.mulaiPada,
        berakhirPada: draft.berakhirPada,
        keterangan: draft.keterangan,
        kuotaPerangkat: draft.kuotaPerangkat,
        kontrolAkses: draft.kontrolAkses,
      },
      NOTIF_MESSAGES.SOP_SAVE_SUCCESS
    );
  };

  // Apply quick duration preset (+7 Hr, +30 Hr, +3 Bln, +1 Thn) or Tanpa Batas
  // Extends directly from active berakhirPada (when >= today) or from mulaiPada/today, and auto-resumes expired accounts
  const handleApplyExpirationPreset = (
    u: any,
    preset: "unlimited" | "7d" | "30d" | "3m" | "1y"
  ) => {
    const draft = getUserDraft(u);
    const currentEnd = typeof draft.berakhirPada === "string" ? draft.berakhirPada.trim() : "";
    const currentStart = typeof draft.mulaiPada === "string" ? draft.mulaiPada.trim() : "";
    const extendBase =
      currentEnd && /^\d{4}-\d{2}-\d{2}$/.test(currentEnd) && currentEnd >= todayIso
        ? currentEnd
        : currentStart && /^\d{4}-\d{2}-\d{2}$/.test(currentStart) && currentStart >= todayIso
        ? currentStart
        : todayIso;

    const nextBerakhir =
      preset === "unlimited"
        ? ""
        : preset === "7d"
        ? addDurationToDateIso(extendBase, { days: 7 })
        : preset === "30d"
        ? addDurationToDateIso(extendBase, { days: 30 })
        : preset === "3m"
        ? addDurationToDateIso(extendBase, { months: 3 })
        : addDurationToDateIso(extendBase, { years: 1 });

    updateUserDraft(u, { berakhirPada: nextBerakhir });

    const effectiveCat = getEffectiveCategory(u, todayIso);
    if (effectiveCat === "aktif" || effectiveCat === "kedaluwarsa") {
      const label =
        preset === "unlimited"
          ? "Tanpa Batas"
          : `diperpanjang hingga ${nextBerakhir}`;
      const shouldReactivate = effectiveCat === "kedaluwarsa";
      persistUserAccessUpdate(
        u,
        {
          ...(shouldReactivate ? { statusPersetujuan: "aktif", suspensionMode: "" } : {}),
          mulaiPada: draft.mulaiPada,
          berakhirPada: nextBerakhir,
          keterangan:
            shouldReactivate &&
            (!draft.keterangan.trim() || draft.keterangan.toLowerCase().includes("habis") || draft.keterangan.toLowerCase().includes("kedaluwarsa"))
              ? `Masa akses diperpanjang hingga ${nextBerakhir} oleh Admin`
              : draft.keterangan,
          kuotaPerangkat: draft.kuotaPerangkat,
          kontrolAkses: draft.kontrolAkses,
        },
        shouldReactivate
          ? `Masa aktif ${u.email} diperpanjang (${label}) & diaktifkan kembali secara real-time.`
          : `Masa aktif ${u.email} ${label} secara real-time.`
      );
    }
  };

  // Reset user workspace data safely (keeps account access intact and logs server audit)
  const handleConfirmResetUserData = async () => {
    if (!resetTargetUser) return;
    const target = resetTargetUser;
    const targetEmail = String(target.email || "").toLowerCase().trim();
    const targetUid = String(target.uid || target.id || "").trim();
    setIsResettingData(true);
    try {
      const activeFbUser = firebaseAuthUser || auth.currentUser;
      const idToken = activeFbUser ? await activeFbUser.getIdToken(false).catch(() => null) : null;
      const isSynthetic =
        !targetUid ||
        targetUid.startsWith("device_user_") ||
        targetUid.startsWith("sheet_user_") ||
        targetUid.startsWith("custom_user_") ||
        targetUid.startsWith("email_acc_");

      if (idToken && !isSynthetic) {
        for (let i = 0; i < USER_CLOUD_STATE_KEYS.length; i += 6) {
          const chunk = USER_CLOUD_STATE_KEYS.slice(i, i + 6);
          await Promise.all(
            chunk.map(async (key) => {
              const delRest = await firestoreRestDeleteDoc(["users", targetUid, "states"], key, {
                idToken,
                timeoutMs: 4000,
              }).catch(() => ({ ok: false }));
              if (!delRest?.ok) {
                await fetchWithTimeout(
                  deleteDoc(doc(db, "users", targetUid, "states", key)).catch(() => null),
                  2500,
                  null
                );
              }
            })
          );
        }
      }

      if (idToken) {
        if (targetUid && !isSynthetic) {
          await fetch("/api/backup/user", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({
              uid: targetUid,
              email: targetEmail,
              namaLengkap: target.namaLengkap || "",
              namaSPPG: target.namaSPPG || "",
              updatedAtMs: Date.now(),
              workspace: {},
              auditAction: "reset",
            }),
          }).catch(() => null);
        } else {
          await fetch("/api/admin/audit-logs/record", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({
              category: "reset_data",
              actionLabel: "Reset Data Workspace Pengguna",
              targetUid: targetUid || targetEmail,
              targetEmail,
              targetName: target.namaLengkap || targetEmail,
              targetSppg: target.namaSPPG || "-",
              summary: `Admin mereset data lembar kerja milik ${targetEmail}.`,
              changes: [
                {
                  field: "Operasi Reset",
                  before: "Data Cloud Sebelumnya",
                  after: "Direset ke Standar Kosong",
                },
              ],
            }),
          }).catch(() => null);
        }
      }

      setResetTargetUser(null);
      showToast("success", `Data lembar kerja ${targetEmail} berhasil direset dan dicatat di Log Audit.`);
    } catch (err: any) {
      showToast("error", err?.message || `Gagal mereset data ${targetEmail}.`);
    } finally {
      setIsResettingData(false);
    }
  };

  // Delete user record permanently (confirmed via custom modal — no window.confirm)
  const handleConfirmDeleteUser = async () => {
    if (!deleteTargetUser) return;
    const target = deleteTargetUser;
    const email = String(target.email || "").toLowerCase().trim();
    const docIds: string[] = Array.from(
      new Set(
        [target.uid || target.id, ...(target._allIds || []), getEmailAccDocId(email)].filter(Boolean)
      )
    );

    setIsDeleting(true);
    try {
      const deleteTs = Date.now();
      pendingDeletedEmailsRef.current.set(email, deleteTs);
      addDeletedTenantEmail(email);

      // Identify all device logs tied to this email so synthesizeUsersFromDevices never resurrects the deleted user
      const matchingDeviceIds = Array.from(
        new Set(
          [...firestoreDevicesRef.current, ...hubDevicesRef.current]
            .filter((d) => String(d?.userEmail || "").toLowerCase().trim() === email)
            .map((d) => d.deviceId)
            .filter(Boolean)
        )
      );

      hubUsersRef.current = hubUsersRef.current.filter(
        (u) => String(u.email || "").toLowerCase().trim() !== email
      );
      firestoreUsersRef.current = firestoreUsersRef.current.filter(
        (u) => String(u.email || "").toLowerCase().trim() !== email
      );
      if (matchingDeviceIds.length > 0) {
        const delDevSet = new Set(matchingDeviceIds);
        hubDevicesRef.current = hubDevicesRef.current.filter((d) => !delDevSet.has(d.deviceId));
        firestoreDevicesRef.current = firestoreDevicesRef.current.filter(
          (d) => !delDevSet.has(d.deviceId)
        );
      }
      docIds.forEach((id) => {
        try {
          localStorage.removeItem(`offline_user_${id}`);
        } catch {}
      });
      recomputeDevices();
      recomputeUsers();

      const activeFbUser = firebaseAuthUser || auth.currentUser;
      const idToken = activeFbUser ? await activeFbUser.getIdToken(false).catch(() => null) : null;

      await Promise.all([
        deleteUserFromRealtimeHub(target.uid || target.id, email),
        ...docIds.map(async (id) => {
          if (idToken) {
            const restDel = await firestoreRestDeleteDoc("users", id, { idToken, timeoutMs: 4500 });
            if (restDel.ok) return;
          }
          await fetchWithTimeout(
            deleteDoc(doc(db, "users", id))
              .then(() => reportFirestoreWriteResult(true))
              .catch((err) => reportFirestoreWriteResult(false, err)),
            3500,
            null
          );
        }),
        ...matchingDeviceIds.map(async (devId) => {
          await deleteDeviceFromRealtimeHub(devId);
          if (idToken) {
            const restDevDel = await firestoreRestDeleteDoc("devices", devId, {
              idToken,
              timeoutMs: 4000,
            });
            if (restDevDel.ok) return;
          }
          await fetchWithTimeout(deleteDoc(doc(db, "devices", devId)).catch(() => null), 3000, null);
        }),
      ]);

      setDeleteTargetUser(null);
      showToast("success", `Catatan pengguna ${email} berhasil dihapus dari Panel Admin.`);
    } catch (err: any) {
      showToast("error", err?.message || `Gagal menghapus catatan ${email}.`);
    } finally {
      setIsDeleting(false);
    }
  };

  // Handle "Cari Email untuk ACC" button / form submission
  const handleSearchSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const q = searchInput.trim();
    setAppliedSearch(q);

    if (!q) {
      setHighlightedEmail(null);
      searchInputRef.current?.focus();
      return;
    }

    const lower = q.toLowerCase();
    const matched = users.find(
      (u) =>
        String(u.email || "").toLowerCase().includes(lower) ||
        String(u.namaLengkap || "").toLowerCase().includes(lower) ||
        String(u.namaSPPG || "").toLowerCase().includes(lower)
    );

    if (matched) {
      const cat = getEffectiveCategory(matched, todayIso);
      if (statusFilter !== "semua" && statusFilter !== cat) {
        setStatusFilter("semua");
      }
      setHighlightedEmail(String(matched.email).toLowerCase());
      window.setTimeout(() => setHighlightedEmail(null), 3200);
    } else {
      setStatusFilter("semua");
      showToast("info", `Email atau nama "${q}" belum terdeteksi di database pengguna.`);
    }
  };

  // Merge imported users from Google Sheets directly into view
  const handleUsersImportedFromSheet = useCallback(
    (importedUsers: any[]) => {
      if (!importedUsers.length) return;
      importedUsers.forEach((u) => {
        if (u.email) {
          const clean = String(u.email).toLowerCase().trim();
          removeDeletedTenantEmail(clean);
          pendingDeletedEmailsRef.current.delete(clean);
        }
      });
      hubUsersRef.current = mergeDeduplicatedUsers({
        authoritative: [...importedUsers, ...hubUsersRef.current],
      });
      recomputeUsers();
    },
    [recomputeUsers]
  );

  // Live parsed preview for Firebase Authentication account import modal
  const parsedAddAuthSummary = useMemo(
    () => parseFirebaseAuthUsersInput(addAuthRawText),
    [addAuthRawText]
  );

  const existingUsersByEmailMap = useMemo(() => {
    const map = new Map<string, any>();
    users.forEach((u) => {
      const em = extractRecordEmail(u);
      if (em) map.set(em, u);
    });
    return map;
  }, [users]);

  const handleSelectAddAuthFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      setAddAuthRawText((prev) => (prev.trim() ? `${prev.trim()}\n${text}` : text));
    } catch {
      showToast("error", "Gagal membaca berkas daftar email / ekspor Firebase Auth.");
    }
  };

  const handleOpenAddAuthModal = (prefillEmail?: string) => {
    if (prefillEmail && prefillEmail.includes("@")) {
      setAddAuthRawText(prefillEmail.trim().toLowerCase());
    }
    setIsAddAuthModalOpen(true);
  };

  const handleImportAuthUsers = async () => {
    if (!isAuthorizedAdminSession || isImportingAuthUsers) return;
    const activeFbUser = firebaseAuthUser || auth.currentUser;
    const idToken = activeFbUser ? await activeFbUser.getIdToken(false).catch(() => null) : null;
    if (!idToken) {
      showToast(
        "error",
        "Sinkronisasi akun membutuhkan sesi Google Admin yang terhubung ke Cloud."
      );
      return;
    }

    const targets = parsedAddAuthSummary.accounts.filter((acc) => {
      if (isMainAdminEmail(acc.email)) return false;
      const existing = existingUsersByEmailMap.get(acc.email);
      if (existing && !addAuthOverwriteExisting) return false;
      return true;
    });

    if (targets.length === 0) {
      showToast(
        "info",
        parsedAddAuthSummary.accounts.length > 0
          ? "Semua email yang terdeteksi sudah ada di Panel Admin. Centang opsi perbarui jika ingin mengubah status/batas waktunya."
          : "Tempelkan minimal 1 email lengkap yang valid terlebih dahulu."
      );
      return;
    }

    setIsImportingAuthUsers(true);
    try {
      const nowIso = new Date().toISOString();
      const floorMs = getActiveAccessResetFloorMs();
      const safeApprovedIso = new Date(Math.max(Date.now(), floorMs + 5000)).toISOString();
      const cleanMulai = /^\d{4}-\d{2}-\d{2}$/.test(addAuthMulaiPada.trim())
        ? addAuthMulaiPada.trim()
        : "";
      const cleanBerakhir = /^\d{4}-\d{2}-\d{2}$/.test(addAuthBerakhirPada.trim())
        ? addAuthBerakhirPada.trim()
        : "";
      const defaultKet =
        addAuthInitialStatus === "aktif"
          ? "Akses disetujui (ACC) oleh Admin Odhe Gizi"
          : addAuthInitialStatus === "diblokir"
          ? "Akses diblokir oleh Admin Odhe Gizi"
          : DEFAULT_WAITING_NOTE;

      const docTasks: Array<{ docId: string; payload: Record<string, any> }> = [];
      const hubSyncList: Record<string, any>[] = [];

      targets.forEach((acc) => {
        const em = acc.email.toLowerCase().trim();
        const existing = existingUsersByEmailMap.get(em);
        const emailAccId = getEmailAccDocId(em);
        if (!emailAccId) return;

        removeDeletedTenantEmail(em);
        pendingDeletedEmailsRef.current.delete(em);

        const existingUid = String(existing?.uid || existing?.id || "").trim();
        const validExistingUid =
          existingUid &&
          !existingUid.startsWith("device_user_") &&
          !existingUid.startsWith("sheet_user_") &&
          !existingUid.startsWith("custom_user_") &&
          /^[a-zA-Z0-9_-]{3,128}$/.test(existingUid)
            ? existingUid
            : "";
        const validParsedUid =
          acc.uid && /^[a-zA-Z0-9_-]{3,128}$/.test(acc.uid) ? acc.uid : "";
        const primaryUid = validParsedUid || validExistingUid || emailAccId;

        const baseRecord: Record<string, any> = {
          ...(existing || {}),
          uid: primaryUid,
          id: primaryUid,
          email: em,
          namaLengkap: String(
            existing?.namaLengkap || acc.namaLengkap || em.split("@")[0] || "Pengguna Baru"
          ).slice(0, 160),
          profesi: String(existing?.profesi || "Ahli Gizi / Pengelola SPPG").slice(0, 120),
          namaSPPG: String(existing?.namaSPPG || "").slice(0, 160),
          noHp: String(existing?.noHp || "").slice(0, 40),
          peran: existing?.peran === "ADMIN" ? "ADMIN" : "USER",
          statusPersetujuan: addAuthInitialStatus,
          suspensionMode: addAuthInitialStatus === "diblokir" ? "pemblokiran" : "",
          kuotaPerangkat: Math.max(0, Math.min(100, Math.floor(Number(existing?.kuotaPerangkat) || 0))),
          kontrolAkses:
            existing?.kontrolAkses === "terbatas" ||
            existing?.kontrolAkses === "baca_saja" ||
            existing?.kontrolAkses === "penuh"
              ? existing.kontrolAkses
              : "standar",
          mulaiPada: cleanMulai,
          berakhirPada: cleanBerakhir,
          approvedAt: addAuthInitialStatus === "aktif" ? safeApprovedIso : "",
          revokedAllAt: "",
          keterangan:
            existing?.keterangan && addAuthOverwriteExisting === false
              ? existing.keterangan
              : defaultKet,
          sumber: existing?.sumber || "Firebase Authentication",
          authProvider: "google",
          emailVerified: true,
          loginPertama: existing?.loginPertama || existing?.createdAt || nowIso,
          loginTerakhir: existing?.loginTerakhir || nowIso,
          loginCount: Math.max(1, Number(existing?.loginCount) || 1),
          createdAt: existing?.createdAt || nowIso,
          updatedAt: nowIso,
        };
        delete baseRecord._allIds;
        delete baseRecord._fromDeviceFallback;
        delete baseRecord.isNotRegistered;
        delete baseRecord.sandi;

        hubSyncList.push(baseRecord);

        const targetDocIds = Array.from(
          new Set([emailAccId, ...(existing?._allIds || []), validExistingUid, validParsedUid].filter(Boolean))
        ).filter((id) => !String(id).startsWith("device_user_"));

        targetDocIds.forEach((docId) => {
          docTasks.push({
            docId,
            payload: stripUndefinedDeep({
              ...baseRecord,
              uid: docId,
              id: docId,
            }),
          });
        });
      });

      let savedDocsCount = 0;
      for (let i = 0; i < docTasks.length; i += 6) {
        const chunk = docTasks.slice(i, i + 6);
        await Promise.all(
          chunk.map(async ({ docId, payload }) => {
            const restRes = await firestoreRestUpsertDoc("users", docId, payload, {
              idToken,
              timeoutMs: 6000,
            }).catch(() => ({ ok: false }));
            if (restRes && restRes.ok) {
              savedDocsCount++;
              return;
            }
            const sdkOk = await fetchWithTimeout(
              setDoc(
                doc(db, "users", docId),
                stripUndefinedDeep({ ...payload, updatedAt: serverTimestamp() }),
                { merge: true }
              )
                .then(() => {
                  reportFirestoreWriteResult(true);
                  return true;
                })
                .catch(() => false),
              4500,
              false
            );
            if (sdkOk) savedDocsCount++;
          })
        );
      }

      await Promise.allSettled(hubSyncList.map((rec) => syncUserToRealtimeHub(rec)));

      firestoreUsersRef.current = mergeDeduplicatedUsers({
        authoritative: [...hubSyncList, ...firestoreUsersRef.current],
      });
      hubUsersRef.current = mergeDeduplicatedUsers({
        authoritative: [...hubSyncList, ...hubUsersRef.current],
      });
      recomputeUsers();

      await fetch("/api/admin/audit-logs/record", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          category: targets.length > 1 ? "aksi_massal" : "pendaftaran",
          actionLabel:
            targets.length > 1
              ? "Impor Akun Firebase Auth ke Panel Admin"
              : "Tambah Akun Firebase Auth ke Panel Admin",
          targetUid: hubSyncList[0]?.uid || targets[0].email,
          targetEmail:
            targets.length === 1
              ? targets[0].email
              : `${targets.length} akun (${targets
                  .slice(0, 3)
                  .map((t) => t.email)
                  .join(", ")}${targets.length > 3 ? ", ..." : ""})`,
          targetName:
            targets.length === 1
              ? hubSyncList[0]?.namaLengkap || targets[0].email
              : `${targets.length} Pengguna`,
          targetSppg: "-",
          summary: `Admin menambahkan/menyelaraskan ${targets.length} akun Firebase Authentication ke Panel Admin dengan status awal "${addAuthInitialStatus}"${
            cleanBerakhir ? ` (berakhir ${cleanBerakhir})` : ""
          }.`,
          changes: [
            { field: "Jumlah Akun", before: "0 / Belum Tercatat", after: `${targets.length} akun` },
            { field: "Status Awal", before: "—", after: addAuthInitialStatus.toUpperCase() },
            ...(cleanBerakhir
              ? [{ field: "Batas Berakhir", before: "—", after: cleanBerakhir }]
              : []),
          ],
        }),
      }).catch(() => null);

      setIsAddAuthModalOpen(false);
      setAddAuthRawText("");
      setStatusFilter("semua");
      if (targets.length === 1) {
        setHighlightedEmail(targets[0].email);
        window.setTimeout(() => setHighlightedEmail(null), 4000);
      }

      if (savedDocsCount === 0) {
        showToast(
          "error",
          "Akun ditambahkan ke Hub lokal, namun penyimpanan ke Cloud Firestore gagal. Klik Segarkan lalu coba lagi."
        );
      } else {
        showToast(
          "success",
          `${targets.length} akun berhasil masuk ke Panel Admin & Cloud Firestore dan langsung berada di bawah kontrol Admin.`
        );
      }
    } catch (err: any) {
      showToast("error", err?.message || "Gagal menambahkan akun ke Panel Admin.");
    } finally {
      setIsImportingAuthUsers(false);
    }
  };

  // Group all detected devices (Mobile, Tablet, Desktop / Laptop) per email + UID in real time
  const devicesByEmailMap = useMemo(() => {
    const emailByUid = new Map<string, string>();
    users.forEach((u) => {
      const em = String(u.email || "").toLowerCase().trim();
      if (!em) return;
      [u.uid, u.id, ...(u._allIds || [])].forEach((id) => {
        if (id && typeof id === "string") emailByUid.set(id.trim(), em);
      });
    });

    const grouped = new Map<string, DeviceRecord[]>();
    devices.forEach((d) => {
      const directEm = String(d?.userEmail || "").toLowerCase().trim();
      const matchedEm = directEm || (d?.userUid ? emailByUid.get(String(d.userUid).trim()) || "" : "");
      if (!matchedEm) return;
      const arr = grouped.get(matchedEm) || [];
      arr.push(d);
      grouped.set(matchedEm, arr);
    });
    return grouped;
  }, [devices, users]);

  // Filtered user list (live filter on typing + applied search, including device type/model matching)
  const effectiveQuery = (searchInput || appliedSearch).trim().toLowerCase();
  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      const cat = getEffectiveCategory(u, todayIso);
      if (statusFilter === "belum_batas_waktu") {
        if (!hasNoTimeLimit(u)) return false;
      } else if (statusFilter !== "semua" && cat !== statusFilter) {
        return false;
      }
      if (!effectiveQuery) return true;
      const emailKey = String(u.email || "").toLowerCase().trim();
      const linkedDevs = devicesByEmailMap.get(emailKey) || [];
      const devMatch = linkedDevs.some(
        (d) =>
          String(d.deviceType || "").toLowerCase().includes(effectiveQuery) ||
          String(d.deviceModel || "").toLowerCase().includes(effectiveQuery) ||
          String(d.osName || "").toLowerCase().includes(effectiveQuery) ||
          String(d.browserName || "").toLowerCase().includes(effectiveQuery)
      );
      return (
        devMatch ||
        emailKey.includes(effectiveQuery) ||
        String(u.namaLengkap || "").toLowerCase().includes(effectiveQuery) ||
        String(u.namaSPPG || "").toLowerCase().includes(effectiveQuery) ||
        String(u.profesi || "").toLowerCase().includes(effectiveQuery)
      );
    });
  }, [users, statusFilter, effectiveQuery, todayIso, devicesByEmailMap]);

  const onlineDevicesCount = useMemo(
    () => devices.filter((d) => isDeviceCurrentlyOnline(d)).length,
    [devices]
  );

  const deviceBreakdown = useMemo(() => {
    let mobile = 0;
    let tablet = 0;
    let laptop = 0;
    devices.forEach((d) => {
      if (d.deviceType === "Mobile") mobile++;
      else if (d.deviceType === "Tablet") tablet++;
      else laptop++;
    });
    return { mobile, tablet, laptop };
  }, [devices]);

  const filteredDevicesList = useMemo(() => {
    if (deviceTypeFilter === "semua") return devices;
    return devices.filter((d) => d.deviceType === deviceTypeFilter);
  }, [devices, deviceTypeFilter]);

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearchInput.trim().toLowerCase();
    return auditLogs.filter((item) => {
      if (auditCategoryFilter !== "semua" && item.category !== auditCategoryFilter) {
        return false;
      }
      if (!q) return true;
      const hay = [
        item.actionLabel,
        item.actorName,
        item.actorEmail,
        item.targetEmail,
        item.targetName,
        item.targetSppg,
        item.summary,
        ...(item.changes || []).map((c) => `${c.field} ${c.before} ${c.after}`),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [auditLogs, auditCategoryFilter, auditSearchInput]);

  const handleExportAuditCsv = () => {
    const escapeCsv = (val: unknown) => {
      const s = String(val ?? "").replace(/"/g, '""');
      return `"${s}"`;
    };
    const headers = [
      "Waktu Perubahan",
      "Kategori",
      "Aksi",
      "Admin Pelaksana",
      "Email Admin",
      "Peran Admin",
      "Target Email",
      "Target Nama",
      "Target SPPG",
      "Ringkasan",
      "Rincian Perubahan",
    ];
    const rows = filteredAuditLogs.map((log) => {
      const catLabel = AUDIT_CATEGORY_META[log.category]?.label || log.category;
      const diffText = (log.changes || [])
        .map((c) => `${c.field}: ${c.before} -> ${c.after}`)
        .join(" | ");
      return [
        log.timestamp,
        catLabel,
        log.actionLabel,
        log.actorName,
        log.actorEmail,
        log.actorRole,
        log.targetEmail,
        log.targetName,
        log.targetSppg,
        log.summary,
        diffText,
      ]
        .map(escapeCsv)
        .join(",");
    });
    const csvContent = "\uFEFF" + [headers.map(escapeCsv).join(","), ...rows].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `SISPERMBG_Log_Aktivitas_ACC_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleDeleteDevice = async (deviceId: string) => {
    hubDevicesRef.current = hubDevicesRef.current.filter((d) => d.deviceId !== deviceId);
    firestoreDevicesRef.current = firestoreDevicesRef.current.filter((d) => d.deviceId !== deviceId);
    recomputeDevices();
    const activeFbUser = firebaseAuthUser || auth.currentUser;
    const idToken = activeFbUser ? await activeFbUser.getIdToken(false).catch(() => null) : null;
    await Promise.all([
      deleteDeviceFromRealtimeHub(deviceId),
      idToken
        ? firestoreRestDeleteDoc("devices", deviceId, { idToken, timeoutMs: 4000 }).then((r) => {
            if (!r.ok) {
              return fetchWithTimeout(deleteDoc(doc(db, "devices", deviceId)).catch(() => null), 2500, null);
            }
          })
        : fetchWithTimeout(deleteDoc(doc(db, "devices", deviceId)).catch(() => null), 2500, null),
    ]);
  };

  const fetchUserWorkspaceFromCloudAndRelay = useCallback(
    async (
      targetUser: { uid: string; email: string },
      idToken: string | null,
      serverBackupByKey: Map<string, any>
    ): Promise<{ workspace: UserWorkspaceSnapshot; stateKeysFound: string[] }> => {
      const uid = String(targetUser.uid || "").trim();
      const email = String(targetUser.email || "").toLowerCase().trim();
      let stateDocs: any[] = [];
      let partitionDocs: any[] = [];

      if (
        idToken &&
        uid &&
        !uid.startsWith("device_user_") &&
        !uid.startsWith("sheet_user_") &&
        !uid.startsWith("custom_user_")
      ) {
        const [restPartitions, restStates] = await Promise.all([
          firestoreRestListCollection(["users", uid, "partitions"], {
            idToken,
            timeoutMs: 7000,
          }),
          firestoreRestListCollection(["users", uid, "states"], {
            idToken,
            timeoutMs: 6500,
          }),
        ]);

        if (restPartitions.ok && Array.isArray(restPartitions.data)) {
          partitionDocs = restPartitions.data;
        } else {
          try {
            const sdkPartSnap = await fetchWithTimeout(
              getDocsFromServer(collection(db, "users", uid, "partitions")),
              4500,
              null
            );
            if (sdkPartSnap) {
              const list: any[] = [];
              sdkPartSnap.forEach((docSnap) => {
                list.push({ id: docSnap.id, ...docSnap.data() });
              });
              partitionDocs = list;
            }
          } catch {}
        }

        if (restStates.ok && Array.isArray(restStates.data)) {
          stateDocs = restStates.data;
        } else {
          try {
            const sdkSnap = await fetchWithTimeout(
              getDocsFromServer(collection(db, "users", uid, "states")),
              4500,
              null
            );
            if (sdkSnap) {
              const list: any[] = [];
              sdkSnap.forEach((docSnap) => {
                list.push({ id: docSnap.id, ...docSnap.data() });
              });
              stateDocs = list;
            }
          } catch {}
        }
      }

      const decodedParts = decodePartitionDocsToRecords(partitionDocs);
      const partWorkspace =
        decodedParts.partitions.length > 0
          ? reassembleWorkspaceFromPartitions(decodedParts.partitions, {
              uid,
              email,
              updatedAtMs: decodedParts.maxUpdatedAtMs,
            })
          : null;

      const decoded = decodeStateRecordMapToWorkspace(stateDocs);
      let workspace: UserWorkspaceSnapshot = partWorkspace
        ? nonDestructiveMergeWorkspaces(
            { ...partWorkspace, uid, email },
            { ...decoded.workspace, uid, email },
            ADMIN_EMPTY_PROFILE_FALLBACK,
            { authoritativeCurrent: decodedParts.maxUpdatedAtMs >= (decoded.workspace.updatedAtMs || 0) }
          )
        : {
            ...decoded.workspace,
            uid,
            email,
          };

      const relayEntry = serverBackupByKey.get(uid) || serverBackupByKey.get(email);
      if (relayEntry?.workspace && typeof relayEntry.workspace === "object") {
        const relayTs = Number(relayEntry.updatedAtMs || relayEntry.workspace?.updatedAtMs || 0);
        const cloudTs = Number(workspace.updatedAtMs || 0);
        if (!hasMeaningfulWorkspaceData(workspace)) {
          workspace = {
            ...relayEntry.workspace,
            uid,
            email,
          };
        } else if (relayTs > cloudTs) {
          workspace = nonDestructiveMergeWorkspaces(
            { ...relayEntry.workspace, uid, email },
            workspace,
            ADMIN_EMPTY_PROFILE_FALLBACK
          );
        } else {
          workspace = nonDestructiveMergeWorkspaces(
            workspace,
            relayEntry.workspace,
            ADMIN_EMPTY_PROFILE_FALLBACK
          );
        }
      }

      const foundPartitionIds = decodedParts.partitions.map((p) => p.partitionId);
      return {
        workspace,
        stateKeysFound: Array.from(new Set([...foundPartitionIds, ...decoded.stateKeysFound])),
      };
    },
    []
  );

  const handleBackupAllUsers = async () => {
    if (backupProgress) return;
    setBackupProgress("Menyiapkan autentikasi & cadangan server...");
    try {
      const activeFbUser = firebaseAuthUser || auth.currentUser;
      const idToken = activeFbUser ? await activeFbUser.getIdToken(false).catch(() => null) : null;

      // 1. Fetch authenticated server relay backups for all users
      const serverBackupByKey = new Map<string, any>();
      const serverExtras: any[] = [];
      if (idToken) {
        try {
          const resp = await fetch("/api/backup/all", {
            headers: { Authorization: `Bearer ${idToken}` },
            cache: "no-store",
          });
          if (resp.ok) {
            const json = await resp.json();
            if (Array.isArray(json?.backups)) {
              json.backups.forEach((b: any) => {
                if (b?.uid) serverBackupByKey.set(String(b.uid), b);
                if (b?.email) serverBackupByKey.set(String(b.email).toLowerCase().trim(), b);
                serverExtras.push(b);
              });
            }
          }
        } catch {}
      }

      // 2. Build unified user list (registered users + any backup-only entries)
      const byEmail = new Map<string, any>();
      users.forEach((u) => {
        const em = String(u.email || "").toLowerCase().trim();
        if (em) byEmail.set(em, u);
      });
      serverExtras.forEach((b) => {
        const em = String(b?.email || "").toLowerCase().trim();
        if (em && !byEmail.has(em)) {
          byEmail.set(em, {
            uid: b.uid,
            id: b.uid,
            email: em,
            namaLengkap: b.namaLengkap || "",
            namaSPPG: b.namaSPPG || "",
            peran: "USER",
            statusPersetujuan: "aktif",
          });
        }
      });

      const targetUsers = Array.from(byEmail.values());
      const entries: AllUsersBackupEntry[] = [];
      for (let i = 0; i < targetUsers.length; i++) {
        const u = targetUsers[i];
        const uid = String(u.uid || u.id || "");
        const email = String(u.email || "").toLowerCase().trim();
        setBackupProgress(`Mencadangkan ${i + 1}/${targetUsers.length}: ${email || uid}...`);
        const { workspace, stateKeysFound } = await fetchUserWorkspaceFromCloudAndRelay(
          { uid, email },
          idToken,
          serverBackupByKey
        );
        const cleanMeta = { ...u };
        delete cleanMeta._allIds;
        delete cleanMeta._fromDeviceFallback;
        entries.push({
          uid,
          email,
          namaLengkap: u.namaLengkap || "",
          namaSPPG: workspace?.profile?.namaLembaga || u.namaSPPG || "",
          profesi: u.profesi || "",
          peran: u.peran || "USER",
          statusPersetujuan: u.statusPersetujuan || "menunggu",
          userMeta: cleanMeta,
          workspace,
          stateKeysFound,
        });
      }

      const usersWithData = entries.filter((e) => hasMeaningfulWorkspaceData(e.workspace)).length;
      const envelope: AllUsersBackupEnvelope = {
        format: "sispermbg_all_users_backup_v1",
        schemaVersion: WORKSPACE_SCHEMA_VERSION,
        exportedAt: new Date().toISOString(),
        exportedBy: adminEmail || firebaseAuthUser?.email || "Admin",
        totalUsers: entries.length,
        usersWithData,
        users: entries,
      };
      const todayStr = new Date().toISOString().slice(0, 10);
      downloadJsonBackupFile(envelope, `SISPERMBG_Backup_Semua_Pengguna_${todayStr}.json`);
      showToast(
        "success",
        `Backup semua pengguna selesai (${entries.length} akun, ${usersWithData} memiliki lembar kerja aktif).`
      );
    } catch (err: any) {
      showToast("error", err?.message || "Gagal membuat backup semua pengguna.");
    } finally {
      setBackupProgress(null);
    }
  };

  const handleBackupSingleUser = async (u: any) => {
    const email = String(u.email || "").toLowerCase().trim();
    const uid = String(u.uid || u.id || "");
    if (!uid && !email) return;
    setBackingUpEmail(email);
    try {
      const activeFbUser = firebaseAuthUser || auth.currentUser;
      const idToken = activeFbUser ? await activeFbUser.getIdToken(false).catch(() => null) : null;
      const serverBackupByKey = new Map<string, any>();
      if (idToken) {
        try {
          const resp = await fetch(`/api/backup/user?uid=${encodeURIComponent(uid)}`, {
            headers: { Authorization: `Bearer ${idToken}` },
            cache: "no-store",
          });
          if (resp.ok) {
            const json = await resp.json();
            if (json?.backup) {
              serverBackupByKey.set(uid, json.backup);
              if (email) serverBackupByKey.set(email, json.backup);
            }
          }
        } catch {}
      }

      const { workspace } = await fetchUserWorkspaceFromCloudAndRelay(
        { uid, email },
        idToken,
        serverBackupByKey
      );
      const envelope: SingleUserBackupEnvelope = {
        format: "sispermbg_user_backup_v1",
        schemaVersion: WORKSPACE_SCHEMA_VERSION,
        exportedAt: new Date().toISOString(),
        exportedBy: adminEmail || firebaseAuthUser?.email || "Admin",
        user: {
          uid,
          email,
          namaLengkap: u.namaLengkap || "",
          namaSPPG: workspace?.profile?.namaLembaga || u.namaSPPG || "",
          profesi: u.profesi || "",
          peran: u.peran || "USER",
          statusPersetujuan: u.statusPersetujuan || "menunggu",
        },
        workspace,
      };
      const slug = (email || uid).replace(/[^a-z0-9._-]/gi, "_").slice(0, 42);
      const todayStr = new Date().toISOString().slice(0, 10);
      downloadJsonBackupFile(envelope, `SISPERMBG_Backup_${slug}_${todayStr}.json`);
      showToast("success", `Backup penuh untuk ${email || uid} berhasil diunduh.`);
    } catch (err: any) {
      showToast("error", err?.message || `Gagal mengunduh backup untuk ${email}.`);
    } finally {
      setBackingUpEmail(null);
    }
  };

  const handleSelectAdminBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseBackupJsonFile(text);
      if (!("envelope" in parsed)) {
        showToast("error", parsed.error);
        return;
      }
      if (parsed.kind === "all_users") {
        setRestoreTargetUid("auto");
        setPendingAdminRestore({
          fileName: file.name,
          kind: "all_users",
          entries: parsed.envelope.users,
        });
      } else {
        const env = parsed.envelope;
        const matched = users.find(
          (u) =>
            (env.user?.uid && (u.uid === env.user.uid || u.id === env.user.uid)) ||
            (env.user?.email &&
              String(u.email || "").toLowerCase() === String(env.user.email).toLowerCase())
        );
        setRestoreTargetUid(matched ? String(matched.uid || matched.id) : env.user?.uid || "auto");
        setPendingAdminRestore({
          fileName: file.name,
          kind: "single_user",
          entries: [
            {
              uid: env.user?.uid || "local",
              email: env.user?.email || "",
              namaLengkap: env.user?.namaLengkap || "",
              namaSPPG: env.user?.namaSPPG || "",
              profesi: env.user?.profesi || "",
              peran: env.user?.peran || "USER",
              statusPersetujuan: env.user?.statusPersetujuan || "aktif",
              userMeta: env.user || {},
              workspace: env.workspace,
              stateKeysFound: Object.keys(env.workspace || {}),
            },
          ],
        });
      }
    } catch (err: any) {
      showToast("error", err?.message || "Gagal membaca file backup JSON.");
    }
  };

  const handleExecuteAdminRestore = async (mode: "merge" | "replace") => {
    if (!pendingAdminRestore || isRestoringBackup) return;
    const activeFbUser = firebaseAuthUser || auth.currentUser;
    const idToken = activeFbUser ? await activeFbUser.getIdToken(false).catch(() => null) : null;
    if (!idToken) {
      showToast(
        "error",
        "Pemulihan ke Cloud membutuhkan sesi Admin Google yang terhubung (Firebase Auth)."
      );
      return;
    }

    setIsRestoringBackup(true);
    try {
      const serverBackupByKey = new Map<string, any>();
      let restoredCount = 0;

      for (let i = 0; i < pendingAdminRestore.entries.length; i++) {
        const entry = pendingAdminRestore.entries[i];
        let targetUid = entry.uid;
        let targetEmail = String(entry.email || "").toLowerCase().trim();

        if (pendingAdminRestore.kind === "single_user" && restoreTargetUid && restoreTargetUid !== "auto") {
          const picked = users.find((u) => (u.uid || u.id) === restoreTargetUid);
          if (picked) {
            targetUid = String(picked.uid || picked.id);
            targetEmail = String(picked.email || targetEmail).toLowerCase().trim();
          }
        } else {
          const matchedUser = users.find(
            (u) =>
              (targetUid && (u.uid === targetUid || u.id === targetUid)) ||
              (targetEmail && String(u.email || "").toLowerCase() === targetEmail)
          );
          if (matchedUser) {
            targetUid = String(matchedUser.uid || matchedUser.id);
            targetEmail = String(matchedUser.email || targetEmail).toLowerCase().trim();
          }
        }

        if (
          !targetUid ||
          targetUid === "local" ||
          targetUid.startsWith("device_user_") ||
          targetUid.startsWith("sheet_user_")
        ) {
          continue;
        }

        setBackupProgress(
          `Memulihkan ${i + 1}/${pendingAdminRestore.entries.length}: ${targetEmail || targetUid}...`
        );

        let finalWorkspace: UserWorkspaceSnapshot = {
          ...entry.workspace,
          uid: targetUid,
          email: targetEmail,
          updatedAtMs: Date.now(),
          updatedAtIso: new Date().toISOString(),
        };

        if (mode === "merge") {
          const existing = await fetchUserWorkspaceFromCloudAndRelay(
            { uid: targetUid, email: targetEmail },
            idToken,
            serverBackupByKey
          );
          if (hasMeaningfulWorkspaceData(existing.workspace)) {
            finalWorkspace = nonDestructiveMergeWorkspaces(
              existing.workspace,
              finalWorkspace,
              ADMIN_EMPTY_PROFILE_FALLBACK
            );
          }
        }

        // Write partitioned docs (< 900KB per partition) + server vault backup
        const writePromises: Promise<any>[] = [];
        const nowMs = Date.now();
        const nowIso = new Date(nowMs).toISOString();
        const partitions = extractWorkspacePartitions(finalWorkspace);
        const partOps: AtomicCommitOperation[] = [];
        const restoredPartIds: string[] = [];

        for (const p of partitions) {
          const serialized = JSON.stringify(p.data ?? null);
          if (serialized.length >= 900_000) continue;
          restoredPartIds.push(p.partitionId);
          partOps.push({
            type: "set",
            collectionName: ["users", targetUid, "partitions"],
            docId: p.partitionId,
            data: {
              userId: targetUid,
              partitionId: p.partitionId,
              panel: p.panel,
              kind: p.kind,
              dateKey: p.dateKey || null,
              data: serialized,
              txId: `admin_restore_${nowMs}`,
              txRevision: nowMs,
              writerId: "admin_restore",
              updatedAt: nowIso,
            },
          });
        }

        for (let b = 0; b < partOps.length; b += 80) {
          const batch = partOps.slice(b, b + 80);
          writePromises.push(
            firestoreRestCommitWrites(batch, { idToken, timeoutMs: 10000 })
          );
        }

        // Also update __sync_meta so active user sessions pull restored partitions automatically
        if (restoredPartIds.length > 0) {
          writePromises.push(
            firestoreRestUpsertDoc(
              ["users", targetUid, "states"],
              "__sync_meta",
              {
                userId: targetUid,
                stateKey: "__sync_meta",
                data: JSON.stringify({
                  updatedAtMs: nowMs,
                  writerId: "admin_restore",
                  metaNonce: `admin_restore_${nowMs}`,
                  txId: `admin_restore_${nowMs}`,
                  txRevision: nowMs,
                  reason: "admin_restore",
                  changedKeys: ["profile", "harianPmByDate", "foodCostByDate", "menu", "ikssData", "sopData", "notaData"],
                  changedPartitions: restoredPartIds,
                }),
                updatedAt: nowIso,
              },
              { idToken, timeoutMs: 8000 }
            )
          );
        }

        writePromises.push(
          fetch("/api/backup/user", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({
              uid: targetUid,
              email: targetEmail,
              namaLengkap: entry.namaLengkap || "",
              namaSPPG: finalWorkspace?.profile?.namaLembaga || entry.namaSPPG || "",
              updatedAtMs: finalWorkspace.updatedAtMs,
              workspace: finalWorkspace,
              auditAction: "restore",
              restoreMode: mode,
            }),
          }).catch(() => null)
        );

        await Promise.allSettled(writePromises);
        restoredCount++;
      }

      setPendingAdminRestore(null);
      showToast(
        "success",
        `Pemulihan selesai (${restoredCount} akun dipulihkan dengan mode ${
          mode === "merge" ? "Gabung Aman" : "Timpa Cloud"
        }).`
      );
    } catch (err: any) {
      showToast("error", err?.message || "Gagal memulihkan data backup ke Cloud.");
    } finally {
      setIsRestoringBackup(false);
      setBackupProgress(null);
    }
  };

  if (!isAuthorizedAdminSession) {
    return (
      <div className="min-h-full bg-[#F8FAFC] -m-6 p-6 flex items-center justify-center">
        <div className="max-w-md w-full bg-white border border-rose-200 rounded-2xl p-6 text-center space-y-4 shadow-sm">
          <div className="w-12 h-12 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-extrabold text-slate-900">Akses Panel Admin Ditolak</h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Panel Admin hanya dapat diakses oleh <span className="font-bold">Administrator Utama</span> atau akun berstatus Admin aktif yang terautentikasi melalui Google.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold cursor-pointer transition"
          >
            <ArrowLeft className="w-4 h-4" />
            Kembali ke Dashboard
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-full bg-[#F8FAFC] -m-6 p-4 sm:p-6 lg:p-8">
      {(headerMenuOpen || openActionMenuEmail) && (
        <div
          className="fixed inset-0 z-30"
          onClick={() => {
            setHeaderMenuOpen(false);
            setOpenActionMenuEmail(null);
          }}
        />
      )}

      <div className="max-w-[1320px] mx-auto space-y-5">
        {/* TOP HEADER */}
        <header className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-1">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-slate-900 transition cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Kembali ke Dashboard</span>
              </button>
              <span className="text-slate-300">·</span>
              <span className="truncate">{displayAdminEmail}</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              Panel Admin
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 max-w-2xl">
              Kelola persetujuan akun, masa aktif login, perangkat terhubung, dan cadangan data secara real-time.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0 relative">
            <input
              ref={adminBackupInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleSelectAdminBackupFile}
              className="hidden"
            />

            <button
              type="button"
              disabled={isRefreshing || Boolean(backupProgress)}
              onClick={() => handleManualRefresh(false)}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-slate-500 ${isRefreshing ? "animate-spin" : ""}`} />
              <span>{isRefreshing ? "Menyegarkan..." : "Segarkan"}</span>
            </button>

            <button
              type="button"
              disabled={Boolean(backupProgress) || isImportingAuthUsers}
              onClick={() => handleOpenAddAuthModal()}
              title="Masukkan atau sinkronkan daftar email pengguna dari Firebase Console Authentication"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition cursor-pointer disabled:opacity-60"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Tambah Akun</span>
            </button>

            <div className="relative">
              <button
                type="button"
                aria-expanded={headerMenuOpen}
                aria-haspopup="menu"
                onClick={() => {
                  setOpenActionMenuEmail(null);
                  setHeaderMenuOpen((prev) => !prev);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition cursor-pointer"
              >
                <span>Lainnya</span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              </button>

              {headerMenuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 mt-1.5 w-60 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5 z-40"
                >
                  <button
                    type="button"
                    role="menuitem"
                    disabled={Boolean(backupProgress)}
                    onClick={() => {
                      setHeaderMenuOpen(false);
                      handleBackupAllUsers();
                    }}
                    className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer disabled:opacity-50"
                  >
                    {backupProgress ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-500 shrink-0" />
                    ) : (
                      <Database className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    )}
                    <span>Backup Semua (.JSON)</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    disabled={Boolean(backupProgress) || isRestoringBackup}
                    onClick={() => {
                      setHeaderMenuOpen(false);
                      adminBackupInputRef.current?.click();
                    }}
                    className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer disabled:opacity-50"
                  >
                    <Upload className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    <span>Pulihkan Cadangan (.JSON)</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setHeaderMenuOpen(false);
                      setIsBackupDbModalOpen(true);
                    }}
                    className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                  >
                    <Sliders className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    <span>Setup DB Cadangan</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setHeaderMenuOpen(false);
                      downloadUsersCsv(users);
                    }}
                    className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    <span className="tabular-nums">Ekspor CSV ({stats.total})</span>
                  </button>

                  {onUploadGlobalLogo && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setHeaderMenuOpen(false);
                        setIsLogoModalOpen(true);
                      }}
                      className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      <span>Logo Global Aplikasi</span>
                    </button>
                  )}

                  {isMainAdminSession && (
                    <>
                      <div className="my-1.5 border-t border-slate-100" />
                      <button
                        type="button"
                        role="menuitem"
                        disabled={isRevokingAll || Boolean(backupProgress)}
                        onClick={() => {
                          setHeaderMenuOpen(false);
                          setRevokeAllConfirmOpen(true);
                        }}
                        className="w-full px-3.5 py-2 text-left text-xs font-medium text-rose-600 hover:bg-rose-50 flex items-center gap-2.5 cursor-pointer disabled:opacity-50"
                      >
                        {isRevokingAll ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                        ) : (
                          <Pause className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span>Putuskan Semua Akses</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </header>

        {/* BACKUP / RESTORE LIVE PROGRESS BANNER */}
        {backupProgress && (
          <div className="rounded-xl px-4 py-3 text-xs font-bold flex items-center gap-2.5 border bg-indigo-50 border-indigo-200 text-indigo-900">
            <Loader2 className="w-4 h-4 animate-spin text-indigo-600 shrink-0" />
            <span>{backupProgress}</span>
          </div>
        )}

        {/* ADMIN CLOUD AUTH NOTICE (Shown only if Admin is on a local/offline session without Firebase Auth token) */}
        {!firebaseAuthUser && (
          <div className="rounded-xl px-4 py-3 text-xs font-medium flex flex-wrap items-center justify-between gap-3 border bg-amber-50 border-amber-300 text-amber-950">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <span>
                Sesi Admin saat ini belum terhubung ke autentikasi Google Cloud. Untuk melihat pengguna yang masuk dari HP, mode samaran (Incognito), atau browser lain secara real-time, silakan keluar lalu masuk kembali menggunakan <strong>email Google Admin utama</strong>.
              </span>
            </div>
          </div>
        )}

        {/* FIRESTORE SYNC WARNING BANNER (Only shown if cloud listener reports an issue) */}
        {firestoreSyncError && (
          <div className="rounded-xl px-4 py-3 text-xs font-medium flex flex-wrap items-center justify-between gap-3 border bg-amber-50 border-amber-200 text-amber-900">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>{firestoreSyncError}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setIsBackupDbModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-teal-600 hover:bg-teal-700 text-white font-bold rounded-lg text-[11px] cursor-pointer"
              >
                <Database className="w-3 h-3" />
                <span>Setup DB Cadangan</span>
              </button>
              <button
                type="button"
                disabled={isRefreshing}
                onClick={() => handleManualRefresh(false)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-lg text-[11px] cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3 h-3 ${isRefreshing ? "animate-spin" : ""}`} />
                <span>Muat Ulang Cloud</span>
              </button>
            </div>
          </div>
        )}

        {/* INLINE TOAST NOTIFICATION */}
        {toast && (
          <div
            className={`rounded-xl px-4 py-3 text-xs font-medium flex items-center justify-between gap-3 border ${
              toast.type === "success"
                ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                : toast.type === "error"
                ? "bg-rose-50 border-rose-200 text-rose-900"
                : "bg-slate-100 border-slate-200 text-slate-800"
            }`}
          >
            <div className="flex items-center gap-2">
              {toast.type === "success" ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{toast.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="opacity-60 hover:opacity-100 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* LIVE REAL-TIME ADMIN ACCESS REQUEST FEED */}
        {(() => {
          const activeWaitingAlerts = liveNotifications.filter((notif) => {
            const matched = users.find(
              (u) => String(u.email || "").toLowerCase().trim() === notif.email
            );
            if (!matched) return true;
            return getEffectiveCategory(matched, todayIso) === "menunggu";
          });

          if (activeWaitingAlerts.length === 0) return null;

          return (
            <section className="bg-white rounded-xl border border-amber-200 overflow-hidden">
              <div className="px-4 py-3 sm:px-5 bg-amber-50/60 border-b border-amber-100 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <BellRing className="w-4 h-4 text-amber-600 shrink-0" />
                  <h2 className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                    Pengajuan akses baru
                  </h2>
                  <span className="text-xs font-semibold text-amber-700 tabular-nums shrink-0">
                    · {activeWaitingAlerts.length} menunggu
                  </span>
                </div>
                <button
                  type="button"
                  onClick={dismissAllLiveNotifications}
                  className="text-xs font-medium text-slate-500 hover:text-slate-800 whitespace-nowrap shrink-0 transition cursor-pointer"
                >
                  Tutup semua
                </button>
              </div>

              <div className="divide-y divide-slate-100">
                {activeWaitingAlerts.map((notif) => {
                  const matchedUser =
                    users.find((u) => String(u.email || "").toLowerCase().trim() === notif.email) || {
                      uid: notif.uid,
                      id: notif.uid,
                      email: notif.email,
                      namaLengkap: notif.namaLengkap,
                      profesi: notif.profesi,
                      namaSPPG: notif.namaSPPG,
                      noHp: notif.noHp,
                      peran: "USER",
                      statusPersetujuan: "menunggu",
                    };
                  const isAccBusy = savingEmail === notif.email;
                  const kindLabel =
                    notif.kind === "new_registration"
                      ? "Pendaftaran Baru"
                      : notif.kind === "identity_update"
                      ? "Update Identitas"
                      : "Minta Akses";
                  const timeLabel = (() => {
                    try {
                      return new Date(notif.timestamp).toLocaleTimeString("id-ID", {
                        hour: "2-digit",
                        minute: "2-digit",
                      });
                    } catch {
                      return "";
                    }
                  })();

                  return (
                    <div
                      key={notif.id}
                      className="px-4 py-3 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-sm">
                          <span className="font-semibold text-slate-900 truncate">
                            {matchedUser.namaLengkap || notif.namaLengkap}
                          </span>
                          <span className="text-slate-300">·</span>
                          <span className="text-xs font-medium text-amber-700">
                            {kindLabel}
                          </span>
                          {timeLabel && (
                            <>
                              <span className="text-slate-300">·</span>
                              <span className="text-xs text-slate-400 tabular-nums">
                                {timeLabel} WIB
                              </span>
                            </>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 truncate mt-0.5">
                          <span className="text-slate-700 font-medium">{notif.email}</span>
                          {" · "}
                          {matchedUser.namaSPPG || notif.namaSPPG || "-"}
                          {" · "}
                          {matchedUser.profesi || notif.profesi || "Ahli Gizi"}
                          {(matchedUser.noHp || notif.noHp) && (matchedUser.noHp || notif.noHp) !== "-"
                            ? ` · WA ${matchedUser.noHp || notif.noHp}`
                            : ""}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={isAccBusy}
                          onClick={() => handleAccUser(matchedUser)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold whitespace-nowrap transition cursor-pointer disabled:opacity-60"
                        >
                          {isAccBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <UserCheck className="w-3.5 h-3.5" />
                          )}
                          <span>ACC</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setStatusFilter("menunggu");
                            setSearchInput(notif.email);
                            setAppliedSearch(notif.email);
                            setHighlightedEmail(notif.email);
                          }}
                          className="px-2.5 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-lg text-xs font-medium whitespace-nowrap transition cursor-pointer"
                        >
                          Lihat
                        </button>
                        <button
                          type="button"
                          onClick={() => dismissLiveNotification(notif)}
                          title="Tutup notifikasi ini"
                          className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })()}

        {/* PRIMARY SUB-TAB SWITCHER (UNDERLINE) */}
        <nav className="border-b border-slate-200 flex items-center justify-between gap-4 overflow-x-auto">
          <div className="flex items-center gap-6 shrink-0">
            <button
              type="button"
              id="admin-tab-users"
              onClick={() => setPanelView("users")}
              className={`relative pb-3 text-sm font-medium whitespace-nowrap shrink-0 inline-flex items-center gap-2 transition cursor-pointer ${
                panelView === "users"
                  ? "text-slate-900 font-semibold"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              <UserCheck className="w-4 h-4" />
              <span>Manajemen Akses</span>
              <span className="text-xs text-slate-400 tabular-nums">{stats.total}</span>
              {panelView === "users" && (
                <span className="absolute inset-x-0 bottom-0 h-0.5 bg-emerald-600 rounded-full" />
              )}
            </button>

            <button
              type="button"
              id="admin-tab-neon-users"
              onClick={() => setPanelView("neon_users")}
              className={`relative pb-3 text-sm font-medium whitespace-nowrap shrink-0 inline-flex items-center gap-2 transition cursor-pointer ${
                panelView === "neon_users"
                  ? "text-slate-900 font-semibold"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              <Database className="w-4 h-4" />
              <span>Pengguna &amp; Neon DB</span>
              {panelView === "neon_users" && (
                <span className="absolute inset-x-0 bottom-0 h-0.5 bg-emerald-600 rounded-full" />
              )}
            </button>

            <button
              type="button"
              id="admin-tab-audit-logs"
              onClick={() => setPanelView("audit_logs")}
              className={`relative pb-3 text-sm font-medium whitespace-nowrap shrink-0 inline-flex items-center gap-2 transition cursor-pointer ${
                panelView === "audit_logs"
                  ? "text-slate-900 font-semibold"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              <History className="w-4 h-4" />
              <span>Log Aktivitas</span>
              <span className="text-xs text-slate-400 tabular-nums">
                {auditTotal || auditLogs.length}
              </span>
              {panelView === "audit_logs" && (
                <span className="absolute inset-x-0 bottom-0 h-0.5 bg-emerald-600 rounded-full" />
              )}
            </button>
          </div>

          <div className="hidden md:flex items-center gap-1.5 pb-3 text-xs text-slate-400 whitespace-nowrap shrink-0">
            <Lock className="w-3.5 h-3.5 shrink-0" />
            <span>Audit terisolasi server</span>
          </div>
        </nav>

        {panelView === "users" ? (
          <>
            {/* UNIFIED 4-COLUMN KPI SUMMARY BAR */}
            <section className="bg-white rounded-xl border border-slate-200 grid grid-cols-2 lg:grid-cols-4 overflow-hidden">
              <button
                type="button"
                onClick={() => setStatusFilter("semua")}
                className={`relative text-left px-5 py-4 border-b lg:border-b-0 border-r border-slate-200 transition cursor-pointer hover:bg-slate-50/70 ${
                  statusFilter === "semua" ? "bg-slate-50/60" : ""
                }`}
              >
                {statusFilter === "semua" && (
                  <span className="absolute inset-x-0 bottom-0 h-0.5 bg-slate-900" />
                )}
                <div className="text-xs font-medium text-slate-500">Total Pengguna</div>
                <div className="text-2xl font-bold text-slate-900 tabular-nums mt-1.5 leading-none">
                  {stats.total}
                </div>
                <div className="text-[11px] text-slate-400 mt-1.5">Semua email terdaftar</div>
              </button>

              <button
                type="button"
                onClick={() => setStatusFilter("menunggu")}
                className={`relative text-left px-5 py-4 border-b lg:border-b-0 lg:border-r border-slate-200 transition cursor-pointer hover:bg-slate-50/70 ${
                  statusFilter === "menunggu" ? "bg-amber-50/40" : ""
                }`}
              >
                {statusFilter === "menunggu" && (
                  <span className="absolute inset-x-0 bottom-0 h-0.5 bg-amber-500" />
                )}
                <div className="text-xs font-medium text-slate-500">Daftar Tunggu</div>
                <div className="text-2xl font-bold text-amber-600 tabular-nums mt-1.5 leading-none">
                  {stats.menunggu}
                </div>
                <div className="text-[11px] text-slate-400 mt-1.5">Menunggu persetujuan</div>
              </button>

              <button
                type="button"
                onClick={() => setStatusFilter("aktif")}
                className={`relative text-left px-5 py-4 border-r border-slate-200 transition cursor-pointer hover:bg-slate-50/70 ${
                  statusFilter === "aktif" ? "bg-emerald-50/40" : ""
                }`}
              >
                {statusFilter === "aktif" && (
                  <span className="absolute inset-x-0 bottom-0 h-0.5 bg-emerald-600" />
                )}
                <div className="text-xs font-medium text-slate-500">Aktif (ACC)</div>
                <div className="text-2xl font-bold text-emerald-600 tabular-nums mt-1.5 leading-none">
                  {stats.aktif}
                </div>
                <div className="text-[11px] text-slate-400 mt-1.5">Dapat membuka aplikasi</div>
              </button>

              <button
                type="button"
                onClick={() =>
                  setStatusFilter(stats.diblokir > 0 ? "diblokir" : "kedaluwarsa")
                }
                className={`relative text-left px-5 py-4 transition cursor-pointer hover:bg-slate-50/70 ${
                  statusFilter === "kedaluwarsa" || statusFilter === "diblokir"
                    ? "bg-rose-50/40"
                    : ""
                }`}
              >
                {(statusFilter === "kedaluwarsa" || statusFilter === "diblokir") && (
                  <span className="absolute inset-x-0 bottom-0 h-0.5 bg-rose-500" />
                )}
                <div className="text-xs font-medium text-slate-500">Dihentikan / Habis</div>
                <div className="text-2xl font-bold text-rose-600 tabular-nums mt-1.5 leading-none">
                  {stats.kedaluwarsa + stats.diblokir}
                </div>
                <div className="text-[11px] text-slate-400 mt-1.5 tabular-nums">
                  {stats.diblokir} dihentikan · {stats.kedaluwarsa} kedaluwarsa
                </div>
              </button>
            </section>

            {/* MAIN USER ACCESS CONTROL WORKSPACE */}
            <section className="bg-white rounded-xl border border-slate-200">
              {/* Toolbar: Search + Clean Filter Tabs */}
              <div className="p-4 sm:px-5 sm:py-4 border-b border-slate-200 space-y-3">
                <form
                  onSubmit={handleSearchSubmit}
                  className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
                >
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      ref={searchInputRef}
                      type="text"
                      value={searchInput}
                      onChange={(e) => setSearchInput(e.target.value)}
                      placeholder="Cari email, nama pengguna, atau SPPG..."
                      className="w-full pl-9 pr-8 py-2 bg-slate-50/70 focus:bg-white border border-slate-200 rounded-lg text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition"
                    />
                    {searchInput && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchInput("");
                          setAppliedSearch("");
                        }}
                        aria-label="Hapus pencarian"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <button
                    type="submit"
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white font-medium text-xs rounded-lg whitespace-nowrap shrink-0 transition cursor-pointer"
                  >
                    <Search className="w-3.5 h-3.5" />
                    <span>Cari</span>
                  </button>
                </form>

                <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                  {(
                    [
                      { id: "semua", label: "Semua", count: stats.total },
                      { id: "menunggu", label: "Menunggu", count: stats.menunggu },
                      { id: "aktif", label: "Aktif", count: stats.aktif },
                      {
                        id: "belum_batas_waktu",
                        label: "Tanpa Batas Waktu",
                        count: stats.belumBatasWaktu,
                      },
                      { id: "kedaluwarsa", label: "Kedaluwarsa", count: stats.kedaluwarsa },
                      { id: "diblokir", label: "Dihentikan", count: stats.diblokir },
                    ] as const
                  ).map((tab) => {
                    const isActive = statusFilter === tab.id;
                    const showAmberDot = tab.id === "belum_batas_waktu" && tab.count > 0;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setStatusFilter(tab.id)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 tabular-nums transition cursor-pointer ${
                          isActive
                            ? "bg-slate-900 text-white"
                            : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                        }`}
                      >
                        {showAmberDot && (
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              isActive ? "bg-amber-300" : "bg-amber-500"
                            }`}
                          />
                        )}
                        <span>{tab.label}</span>
                        <span className={isActive ? "text-slate-300" : "text-slate-400"}>
                          {tab.count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Calm Notice for Users Without Access Time Limit */}
              {stats.belumBatasWaktu > 0 && (
                <div className="px-4 py-2.5 sm:px-5 bg-amber-50/50 border-b border-amber-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 text-amber-900">
                    <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>
                      <strong className="font-semibold tabular-nums">
                        {stats.belumBatasWaktu} pengguna
                      </strong>{" "}
                      belum memiliki tanggal berakhir akses
                      {stats.aktifBelumBatasWaktu > 0
                        ? ` (${stats.aktifBelumBatasWaktu} sedang aktif)`
                        : ""}
                      .
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setStatusFilter((prev) =>
                        prev === "belum_batas_waktu" ? "semua" : "belum_batas_waktu"
                      )
                    }
                    className="text-xs font-semibold text-amber-800 hover:text-amber-950 underline underline-offset-2 whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
                  >
                    {statusFilter === "belum_batas_waktu"
                      ? "Tampilkan semua"
                      : "Filter sekarang"}
                  </button>
                </div>
              )}

              {/* USER LIST (SINGLE-ELEVATION HAIRLINE ROWS) */}
              {loading && users.length === 0 ? (
                <div className="divide-y divide-slate-100">
                  {[1, 2, 3].map((idx) => (
                    <div key={idx} className="p-5 animate-pulse space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="space-y-2">
                          <div className="h-4 w-56 bg-slate-200 rounded" />
                          <div className="h-3 w-80 bg-slate-100 rounded" />
                        </div>
                        <div className="h-8 w-28 bg-slate-100 rounded-lg" />
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
                        <div className="h-9 bg-slate-100 rounded-lg" />
                        <div className="h-9 bg-slate-100 rounded-lg" />
                        <div className="h-9 bg-slate-100 rounded-lg" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : filteredUsers.length === 0 ? (
                <div className="py-14 px-6 text-center space-y-3">
                  <p className="text-sm font-semibold text-slate-800">
                    {effectiveQuery
                      ? `Tidak ditemukan pengguna untuk "${effectiveQuery}".`
                      : "Tidak ada pengguna pada filter ini."}
                  </p>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    Jika akun sudah terdaftar di Firebase Authentication tetapi belum muncul di daftar, tambahkan emailnya melalui tombol Tambah Akun.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        handleOpenAddAuthModal(
                          effectiveQuery.includes("@") ? effectiveQuery : undefined
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg cursor-pointer transition"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>
                        {effectiveQuery.includes("@")
                          ? `Tambahkan "${effectiveQuery}"`
                          : "Tambah / Impor Akun"}
                      </span>
                    </button>
                    {(effectiveQuery || statusFilter !== "semua") && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchInput("");
                          setAppliedSearch("");
                          setStatusFilter("semua");
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-medium rounded-lg cursor-pointer transition"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Reset filter</span>
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="divide-y divide-slate-200">
                  {filteredUsers.map((u) => {
                    const email = String(u.email || "").toLowerCase().trim();
                    const cat = getEffectiveCategory(u, todayIso);
                    const futureScheduled = isScheduledInFuture(u, todayIso);
                    const isProtectedMainAdmin = isMainAdminEmail(email);
                    const draft = getUserDraft(u);
                    const dirty = isDraftDirty(u);
                    const isSavingThis = savingEmail === email;
                    const justSaved = recentlySavedEmail === email;
                    const isHighlighted = highlightedEmail === email;
                    const noTimeLimit = hasNoTimeLimit(u);
                    const savedBerakhir =
                      typeof u.berakhirPada === "string" ? u.berakhirPada.trim() : "";
                    const remainingDays = savedBerakhir
                      ? getRemainingDaysToIso(savedBerakhir, todayIso)
                      : null;

                    const isSuspended =
                      cat === "diblokir" &&
                      String(u.suspensionMode || "").toLowerCase() === "penangguhan";
                    const statusLabel =
                      cat === "menunggu"
                        ? "Daftar Tunggu"
                        : cat === "diblokir"
                        ? isSuspended
                          ? "Ditangguhkan"
                          : "Diblokir"
                        : cat === "kedaluwarsa"
                        ? "Kedaluwarsa"
                        : futureScheduled
                        ? "Dijadwalkan"
                        : "Aktif";

                    const statusDotClass =
                      cat === "menunggu"
                        ? "bg-amber-500"
                        : cat === "diblokir"
                        ? isSuspended
                          ? "bg-orange-500"
                          : "bg-rose-500"
                        : cat === "kedaluwarsa"
                        ? "bg-rose-500"
                        : futureScheduled
                        ? "bg-indigo-500"
                        : "bg-emerald-500";

                    const statusColorClass =
                      cat === "menunggu"
                        ? "text-amber-700"
                        : cat === "diblokir"
                        ? isSuspended
                          ? "text-orange-700"
                          : "text-rose-700"
                        : cat === "kedaluwarsa"
                        ? "text-rose-700"
                        : futureScheduled
                        ? "text-indigo-700"
                        : "text-emerald-700";

                    const loginCount = Math.max(1, Number(u.loginCount) || 1);
                    const userDevices = devicesByEmailMap.get(email) || [];
                    const onlineCount = userDevices.filter((d) => isDeviceCurrentlyOnline(d)).length;
                    const overQuota =
                      draft.kuotaPerangkat > 0 && userDevices.length > draft.kuotaPerangkat;
                    const isDevicesExpanded = Boolean(expandedDevicesEmails[email]);
                    const isAdvancedExpanded = Boolean(expandedAdvancedEmails[email]);
                    const isActionMenuOpen = openActionMenuEmail === email;

                    return (
                      <article
                        key={email}
                        className={`p-4 sm:px-5 sm:py-4 space-y-3.5 last:rounded-b-xl transition ${
                          isHighlighted
                            ? "bg-emerald-50/40"
                            : "bg-white hover:bg-slate-50/40"
                        }`}
                      >
                        {/* Row Header: Identity + Clean Contextual Controls */}
                        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span
                                className={`w-2 h-2 rounded-full shrink-0 ${statusDotClass}`}
                                aria-hidden="true"
                              />
                              <span className="text-sm font-semibold text-slate-900 break-all">
                                {email}
                              </span>
                              <span className={`text-xs font-medium ${statusColorClass}`}>
                                {statusLabel}
                              </span>
                              {u.peran === "ADMIN" && (
                                <>
                                  <span className="text-slate-300">·</span>
                                  <span className="text-xs font-medium text-indigo-700">
                                    {isProtectedMainAdmin ? "Admin Utama" : "Admin"}
                                  </span>
                                </>
                              )}
                              {noTimeLimit ? (
                                <>
                                  <span className="text-slate-300">·</span>
                                  <span
                                    title="Pengguna belum memiliki tanggal berakhir akses"
                                    className="text-xs font-medium text-amber-700"
                                  >
                                    Tanpa batas waktu
                                  </span>
                                </>
                              ) : !isProtectedMainAdmin && savedBerakhir ? (
                                <>
                                  <span className="text-slate-300">·</span>
                                  <span
                                    className={`text-xs font-medium tabular-nums ${
                                      remainingDays !== null && remainingDays < 0
                                        ? "text-rose-600"
                                        : remainingDays !== null && remainingDays <= 3
                                        ? "text-amber-700"
                                        : "text-slate-500"
                                    }`}
                                  >
                                    Batas {savedBerakhir}
                                    {remainingDays === null
                                      ? ""
                                      : remainingDays < 0
                                      ? ` (lewat ${Math.abs(remainingDays)} hr)`
                                      : remainingDays === 0
                                      ? " (hari ini)"
                                      : ` (${remainingDays} hr)`}
                                  </span>
                                </>
                              ) : null}
                            </div>

                            <p className="text-xs text-slate-500 tabular-nums pl-4 leading-relaxed">
                              <span className="text-slate-700 font-medium">
                                {u.namaLengkap || email.split("@")[0]}
                              </span>
                              {u.namaSPPG ? ` · ${u.namaSPPG}` : ""}
                              {` · Login ${formatDateTimeId(u.loginTerakhir)} (${loginCount}x)`}
                              {overQuota ? (
                                <span className="text-rose-600 font-medium">
                                  {` · Kuota terlewati (${userDevices.length}/${draft.kuotaPerangkat})`}
                                </span>
                              ) : null}
                            </p>
                          </div>

                          {/* Minimalist Action Row */}
                          <div className="flex flex-wrap items-center gap-1.5 shrink-0 pl-4 lg:pl-0">
                            {cat === "menunggu" && (
                              <button
                                type="button"
                                disabled={isSavingThis}
                                onClick={() => handleAccUser(u)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs rounded-lg whitespace-nowrap shrink-0 transition cursor-pointer disabled:opacity-60"
                              >
                                {isSavingThis ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <UserCheck className="w-3.5 h-3.5" />
                                )}
                                <span>ACC</span>
                              </button>
                            )}

                            {!isProtectedMainAdmin &&
                              (cat === "diblokir" || cat === "kedaluwarsa") && (
                                <button
                                  type="button"
                                  disabled={isSavingThis}
                                  onClick={() => handleResumeUser(u)}
                                  title="Aktifkan kembali masa akses dashboard pengguna ini tanpa menghapus datanya"
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs rounded-lg whitespace-nowrap shrink-0 transition cursor-pointer disabled:opacity-60"
                                >
                                  {isSavingThis ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Play className="w-3.5 h-3.5" />
                                  )}
                                  <span>Aktifkan</span>
                                </button>
                              )}

                            {dirty && (
                              <button
                                type="button"
                                disabled={isSavingThis}
                                onClick={() => handleSaveDraft(u)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs rounded-lg whitespace-nowrap shrink-0 transition cursor-pointer disabled:opacity-60"
                              >
                                {isSavingThis ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Save className="w-3.5 h-3.5" />
                                )}
                                <span>Simpan</span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() =>
                                setExpandedDevicesEmails((prev) => ({
                                  ...prev,
                                  [email]: !prev[email],
                                }))
                              }
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border whitespace-nowrap shrink-0 transition cursor-pointer tabular-nums ${
                                isDevicesExpanded
                                  ? "bg-slate-100 text-slate-900 border-slate-300"
                                  : "bg-white hover:bg-slate-50 text-slate-600 border-slate-200"
                              }`}
                            >
                              <Monitor className="w-3.5 h-3.5 text-slate-400" />
                              <span>
                                Perangkat ({userDevices.length})
                                {onlineCount > 0 ? ` · ${onlineCount} online` : ""}
                              </span>
                            </button>

                            {!isProtectedMainAdmin && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedAdvancedEmails((prev) => ({
                                    ...prev,
                                    [email]: !prev[email],
                                  }))
                                }
                                title="Atur kuota perangkat & tingkat kontrol akses"
                                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border whitespace-nowrap shrink-0 transition cursor-pointer ${
                                  isAdvancedExpanded
                                    ? "bg-slate-100 text-slate-900 border-slate-300"
                                    : "bg-white hover:bg-slate-50 text-slate-600 border-slate-200"
                                }`}
                              >
                                <Sliders className="w-3.5 h-3.5 text-slate-400" />
                                <span>Izin</span>
                              </button>
                            )}

                            {/* Compact Overflow Action Menu */}
                            <div className="relative">
                              <button
                                type="button"
                                aria-label={`Aksi untuk ${email}`}
                                aria-expanded={isActionMenuOpen}
                                onClick={() => {
                                  setHeaderMenuOpen(false);
                                  setOpenActionMenuEmail((prev) =>
                                    prev === email ? null : email
                                  );
                                }}
                                className="inline-flex items-center justify-center p-1.5 bg-white hover:bg-slate-50 text-slate-600 border border-slate-200 rounded-lg transition cursor-pointer"
                              >
                                <MoreHorizontal className="w-4 h-4" />
                              </button>

                              {isActionMenuOpen && (
                                <div
                                  role="menu"
                                  className="absolute right-0 mt-1.5 w-52 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5 z-40"
                                >
                                  {!isProtectedMainAdmin && cat !== "menunggu" && (
                                    <button
                                      type="button"
                                      role="menuitem"
                                      disabled={isSavingThis}
                                      onClick={() => {
                                        setOpenActionMenuEmail(null);
                                        handleReturnToWaiting(u);
                                      }}
                                      className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer disabled:opacity-50"
                                    >
                                      <RotateCcw className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                      <span>Kembalikan ke Tunggu</span>
                                    </button>
                                  )}

                                  {!isProtectedMainAdmin && cat !== "diblokir" && (
                                    <button
                                      type="button"
                                      role="menuitem"
                                      disabled={isSavingThis}
                                      onClick={() => {
                                        setOpenActionMenuEmail(null);
                                        handleSuspendUser(u);
                                      }}
                                      className="w-full px-3.5 py-2 text-left text-xs font-medium text-amber-700 hover:bg-amber-50 flex items-center gap-2.5 cursor-pointer disabled:opacity-50"
                                    >
                                      <Pause className="w-3.5 h-3.5 shrink-0" />
                                      <span>Tangguhkan Sementara</span>
                                    </button>
                                  )}

                                  {!isProtectedMainAdmin && (cat !== "diblokir" || isSuspended) && (
                                    <button
                                      type="button"
                                      role="menuitem"
                                      disabled={isSavingThis}
                                      onClick={() => {
                                        setOpenActionMenuEmail(null);
                                        handleBlockUser(u);
                                      }}
                                      className="w-full px-3.5 py-2 text-left text-xs font-medium text-rose-600 hover:bg-rose-50 flex items-center gap-2.5 cursor-pointer disabled:opacity-50"
                                    >
                                      <Ban className="w-3.5 h-3.5 shrink-0" />
                                      <span>Blokir Akun</span>
                                    </button>
                                  )}

                                  {isMainAdminSession && !isProtectedMainAdmin && (
                                    <button
                                      type="button"
                                      role="menuitem"
                                      disabled={isSavingThis}
                                      onClick={() => {
                                        setOpenActionMenuEmail(null);
                                        handleToggleAdminRole(u);
                                      }}
                                      className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer disabled:opacity-50"
                                    >
                                      <Shield className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                      <span>
                                        {u.peran === "ADMIN" ? "Cabut Admin" : "Jadikan Admin"}
                                      </span>
                                    </button>
                                  )}

                                  <button
                                    type="button"
                                    role="menuitem"
                                    disabled={backingUpEmail === email || Boolean(backupProgress)}
                                    onClick={() => {
                                      setOpenActionMenuEmail(null);
                                      handleBackupSingleUser(u);
                                    }}
                                    className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer disabled:opacity-50"
                                  >
                                    {backingUpEmail === email ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400 shrink-0" />
                                    ) : (
                                      <Database className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                    )}
                                    <span>Backup Data (.JSON)</span>
                                  </button>

                                  {!isProtectedMainAdmin && (
                                    <>
                                      <div className="my-1.5 border-t border-slate-100" />
                                      <button
                                        type="button"
                                        role="menuitem"
                                        disabled={isSavingThis || isResettingData}
                                        onClick={() => {
                                          setOpenActionMenuEmail(null);
                                          setResetTargetUser(u);
                                        }}
                                        className="w-full px-3.5 py-2 text-left text-xs font-medium text-orange-700 hover:bg-orange-50 flex items-center gap-2.5 cursor-pointer disabled:opacity-50"
                                      >
                                        <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                                        <span>Reset Data Cloud</span>
                                      </button>
                                      <button
                                        type="button"
                                        role="menuitem"
                                        disabled={isSavingThis}
                                        onClick={() => {
                                          setOpenActionMenuEmail(null);
                                          setDeleteTargetUser(u);
                                        }}
                                        className="w-full px-3.5 py-2 text-left text-xs font-medium text-rose-600 hover:bg-rose-50 flex items-center gap-2.5 cursor-pointer disabled:opacity-50"
                                      >
                                        <Trash2 className="w-3.5 h-3.5 shrink-0" />
                                        <span>Hapus Catatan</span>
                                      </button>
                                    </>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Clean 3-Column Access Controls */}
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pl-4">
                          {/* Col 1: Tanggal Mulai */}
                          <div>
                            <div className="flex items-center justify-between mb-1">
                              <label
                                htmlFor={`start-date-${email}`}
                                className="text-[11px] font-medium text-slate-500"
                              >
                                Mulai Login
                              </label>
                              {draft.mulaiPada ? (
                                <button
                                  type="button"
                                  onClick={() => updateUserDraft(u, { mulaiPada: "" })}
                                  className="text-[11px] text-slate-400 hover:text-slate-700 cursor-pointer"
                                >
                                  Hapus
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => updateUserDraft(u, { mulaiPada: todayIso })}
                                  className="text-[11px] text-slate-400 hover:text-emerald-700 cursor-pointer"
                                >
                                  Hari ini
                                </button>
                              )}
                            </div>
                            <input
                              id={`start-date-${email}`}
                              type="date"
                              value={draft.mulaiPada}
                              onChange={(e) => updateUserDraft(u, { mulaiPada: e.target.value })}
                              className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-800 tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                            />
                          </div>

                          {/* Col 2: Tanggal Berakhir + Quick Presets */}
                          <div>
                            <div className="flex items-center justify-between mb-1 gap-2">
                              <label
                                htmlFor={`end-date-${email}`}
                                className="text-[11px] font-medium text-slate-500"
                              >
                                Berakhir Login
                              </label>
                              {draft.berakhirPada === "" ? (
                                <span
                                  className={`text-[11px] font-medium ${
                                    isProtectedMainAdmin ? "text-emerald-600" : "text-amber-700"
                                  }`}
                                >
                                  {isProtectedMainAdmin ? "Permanen" : "Belum diatur"}
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleApplyExpirationPreset(u, "unlimited")}
                                  className="text-[11px] text-slate-400 hover:text-rose-600 cursor-pointer"
                                >
                                  Hapus batas
                                </button>
                              )}
                            </div>
                            <input
                              id={`end-date-${email}`}
                              type="date"
                              value={draft.berakhirPada}
                              onChange={(e) => updateUserDraft(u, { berakhirPada: e.target.value })}
                              className={`w-full px-2.5 py-1.5 rounded-lg text-xs text-slate-800 tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 border ${
                                !isProtectedMainAdmin && draft.berakhirPada === ""
                                  ? "border-amber-300 bg-amber-50/30"
                                  : "border-slate-200 bg-white"
                              }`}
                            />
                            <div className="flex flex-wrap items-center gap-1 mt-1.5">
                              {(
                                [
                                  { id: "7d", label: "+7 Hr" },
                                  { id: "30d", label: "+30 Hr" },
                                  { id: "3m", label: "+3 Bln" },
                                  { id: "1y", label: "+1 Thn" },
                                ] as const
                              ).map((preset) => (
                                <button
                                  key={preset.id}
                                  type="button"
                                  disabled={isSavingThis}
                                  onClick={() => handleApplyExpirationPreset(u, preset.id)}
                                  className="px-2 py-0.5 bg-slate-50 hover:bg-emerald-50 text-slate-600 hover:text-emerald-700 border border-slate-200 hover:border-emerald-200 rounded text-[11px] font-medium tabular-nums transition cursor-pointer disabled:opacity-50"
                                >
                                  {preset.label}
                                </button>
                              ))}
                              {dirty && draft.berakhirPada !== savedBerakhir && (
                                <button
                                  type="button"
                                  disabled={isSavingThis}
                                  onClick={() => handleSaveDraft(u)}
                                  className="px-2 py-0.5 bg-slate-900 hover:bg-slate-800 text-white rounded text-[11px] font-medium transition cursor-pointer disabled:opacity-50"
                                >
                                  Simpan
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Col 3: Keterangan */}
                          <div>
                            <div className="flex items-center justify-between mb-1">
                              <label
                                htmlFor={`note-${email}`}
                                className="text-[11px] font-medium text-slate-500"
                              >
                                Keterangan untuk pengguna
                              </label>
                              {justSaved ? (
                                <span className="text-[11px] font-medium text-emerald-600">
                                  Tersimpan
                                </span>
                              ) : dirty ? (
                                <span className="text-[11px] font-medium text-amber-600">
                                  Belum disimpan
                                </span>
                              ) : null}
                            </div>
                            <input
                              id={`note-${email}`}
                              type="text"
                              value={draft.keterangan}
                              onChange={(e) => updateUserDraft(u, { keterangan: e.target.value })}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  handleSaveDraft(u);
                                }
                              }}
                              placeholder="Catatan status akses..."
                              className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                            />
                          </div>
                        </div>

                        {/* Collapsible Per-User Advanced Access Controls */}
                        {!isProtectedMainAdmin && isAdvancedExpanded && (
                          <div className="ml-4 pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <div className="flex items-center justify-between mb-1">
                                <label
                                  htmlFor={`quota-${email}`}
                                  className="text-[11px] font-medium text-slate-500"
                                >
                                  Kuota perangkat aktif (0 = tanpa batas)
                                </label>
                                <span className="text-[11px] text-slate-400 tabular-nums">
                                  {draft.kuotaPerangkat === 0
                                    ? "Tanpa batas"
                                    : `Maks. ${draft.kuotaPerangkat}`}
                                </span>
                              </div>
                              <input
                                id={`quota-${email}`}
                                type="number"
                                min={0}
                                max={100}
                                value={draft.kuotaPerangkat}
                                onChange={(e) =>
                                  updateUserDraft(u, {
                                    kuotaPerangkat: Math.max(
                                      0,
                                      Math.min(100, Math.floor(Number(e.target.value) || 0))
                                    ),
                                  })
                                }
                                className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-800 tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                              />
                            </div>

                            <div>
                              <label
                                htmlFor={`kontrol-${email}`}
                                className="text-[11px] font-medium text-slate-500 block mb-1"
                              >
                                Tingkat kontrol akses
                              </label>
                              <select
                                id={`kontrol-${email}`}
                                value={draft.kontrolAkses}
                                onChange={(e) =>
                                  updateUserDraft(u, {
                                    kontrolAkses: e.target.value as UserDraft["kontrolAkses"],
                                  })
                                }
                                className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                              >
                                <option value="standar">Standar (Semua Fitur SPPG)</option>
                                <option value="terbatas">Terbatas (Tanpa Ekspor Massal)</option>
                                <option value="baca_saja">Baca Saja (Mode Pratinjau)</option>
                                <option value="penuh">Penuh (Akses Prioritas)</option>
                              </select>
                            </div>
                          </div>
                        )}

                        {/* Collapsible Per-User Device List (Single-level hairline list) */}
                        {isDevicesExpanded && (
                          <div className="ml-4 pt-3 border-t border-slate-100 space-y-2">
                            <div className="text-[11px] text-slate-400 tabular-nums">
                              Login pertama: {formatDateTimeId(u.loginPertama || u.createdAt)}
                            </div>
                            {userDevices.length === 0 ? (
                              <p className="text-xs text-slate-500">
                                Belum ada sesi perangkat tercatat untuk akun ini.
                              </p>
                            ) : (
                              <div className="divide-y divide-slate-100">
                                {userDevices.map((dev) => {
                                  const devOnline = isDeviceCurrentlyOnline(dev);
                                  const DevTypeIcon =
                                    dev.deviceType === "Mobile"
                                      ? Smartphone
                                      : dev.deviceType === "Tablet"
                                      ? Tablet
                                      : Monitor;
                                  return (
                                    <div
                                      key={dev.deviceId}
                                      className="py-2 flex items-center justify-between gap-3 text-xs"
                                    >
                                      <div className="flex items-center gap-2.5 min-w-0">
                                        <DevTypeIcon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                        <div className="min-w-0 truncate">
                                          <span className="font-medium text-slate-800">
                                            {dev.deviceType}
                                          </span>
                                          <span className="text-slate-300 mx-1.5">·</span>
                                          <span
                                            className={`font-medium ${
                                              devOnline ? "text-emerald-600" : "text-slate-400"
                                            }`}
                                          >
                                            {devOnline ? "Online" : "Offline"}
                                          </span>
                                          <span className="text-slate-300 mx-1.5">·</span>
                                          <span className="text-slate-500">
                                            {dev.deviceModel || dev.osName} · {dev.browserName}
                                          </span>
                                          <span className="text-slate-300 mx-1.5">·</span>
                                          <span className="text-slate-400 tabular-nums">
                                            IP {dev.ipAddress || "-"} · {formatDateTimeId(dev.lastSeenAt)}
                                          </span>
                                        </div>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteDevice(dev.deviceId)}
                                        title="Hapus sesi perangkat ini"
                                        className="p-1 text-slate-400 hover:text-rose-600 rounded transition cursor-pointer shrink-0"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            {/* DATABASE SPREADSHEET ADMIN */}
            <SpreadsheetUserSyncCard
              users={users}
              onUsersImportedFromSheet={handleUsersImportedFromSheet}
            />

            {/* REAL-TIME MULTI-DEVICE REGISTRY */}
            <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-4 py-3.5 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setShowDevicesDrawer((prev) => !prev)}
                  className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-left cursor-pointer"
                >
                  <span className="text-sm font-semibold text-slate-900">
                    Semua Perangkat Terdeteksi
                  </span>
                  <span className="text-slate-300">·</span>
                  <span className="text-xs font-medium text-emerald-600 tabular-nums">
                    {onlineDevicesCount} online
                  </span>
                  <span className="text-slate-300">·</span>
                  <span className="text-xs text-slate-500 tabular-nums">
                    {deviceBreakdown.mobile} mobile · {deviceBreakdown.tablet} tablet ·{" "}
                    {deviceBreakdown.laptop} laptop
                  </span>
                  {showDevicesDrawer ? (
                    <ChevronUp className="w-4 h-4 text-slate-400 shrink-0 ml-1" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-400 shrink-0 ml-1" />
                  )}
                </button>

                <div className="flex items-center gap-1 overflow-x-auto">
                  {(
                    [
                      { id: "semua", label: `Semua (${devices.length})` },
                      { id: "Mobile", label: `Mobile (${deviceBreakdown.mobile})` },
                      { id: "Tablet", label: `Tablet (${deviceBreakdown.tablet})` },
                      { id: "Desktop / Laptop", label: `Laptop (${deviceBreakdown.laptop})` },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setDeviceTypeFilter(t.id);
                        if (!showDevicesDrawer) setShowDevicesDrawer(true);
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap shrink-0 transition cursor-pointer tabular-nums ${
                        deviceTypeFilter === t.id
                          ? "bg-slate-900 text-white"
                          : "text-slate-600 hover:bg-slate-100"
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              {showDevicesDrawer && (
                <div className="border-t border-slate-200 divide-y divide-slate-100">
                  {filteredDevicesList.length === 0 ? (
                    <div className="px-5 py-6 text-xs text-slate-500 text-center">
                      Belum ada perangkat pada kategori ini.
                    </div>
                  ) : (
                    filteredDevicesList.slice(0, 60).map((d) => {
                      const online = isDeviceCurrentlyOnline(d);
                      const DevIcon =
                        d.deviceType === "Mobile"
                          ? Smartphone
                          : d.deviceType === "Tablet"
                          ? Tablet
                          : Monitor;
                      return (
                        <div
                          key={d.deviceId}
                          className="px-4 py-2.5 sm:px-5 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <DevIcon className="w-4 h-4 text-slate-400 shrink-0" />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                                <span className="font-medium text-slate-900">
                                  {d.userEmail || "Pengunjung Login"}
                                </span>
                                <span className="text-slate-300">·</span>
                                <span className="text-slate-500">{d.deviceType}</span>
                                {d.statusPersetujuan && (
                                  <>
                                    <span className="text-slate-300">·</span>
                                    <span
                                      className={`font-medium ${
                                        d.statusPersetujuan === "aktif"
                                          ? "text-emerald-600"
                                          : d.statusPersetujuan === "diblokir"
                                          ? "text-rose-600"
                                          : "text-amber-700"
                                      }`}
                                    >
                                      {d.statusPersetujuan}
                                    </span>
                                  </>
                                )}
                                <span className="text-slate-300">·</span>
                                <span
                                  className={`font-medium ${
                                    online ? "text-emerald-600" : "text-slate-400"
                                  }`}
                                >
                                  {online ? "Online" : "Offline"}
                                </span>
                              </div>
                              <div className="text-slate-400 mt-0.5 tabular-nums truncate">
                                {d.deviceModel || d.deviceType} · {d.osName} · {d.browserName} · IP{" "}
                                {d.ipAddress || "-"} · {formatDateTimeId(d.lastSeenAt)}
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteDevice(d.deviceId)}
                            title="Hapus log perangkat"
                            className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </section>
          </>
        ) : panelView === "neon_users" ? (
          <AdminNeonUsersView
            isMainAdmin={Boolean(isMainAdminSession)}
            onSyncAllToNeon={onSyncAllToNeon}
            onNotify={showToast}
            onUserUpdated={() => handleManualRefresh(false)}
          />
        ) : (
          /* AUDIT LOG VIEW */
          <section className="space-y-4">
            <div className="bg-white rounded-xl border border-slate-200 px-4 py-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-slate-900">
                  Log Aktivitas ACC &amp; Akses
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Riwayat real-time yang ditulis langsung oleh server untuk setiap perubahan akses Admin.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={auditLoading}
                  onClick={() => fetchAuditLogs({ forceTokenRefresh: true })}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-lg text-xs font-medium whitespace-nowrap transition cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-slate-500 ${auditLoading ? "animate-spin" : ""}`} />
                  <span>Segarkan</span>
                </button>
                <button
                  type="button"
                  disabled={filteredAuditLogs.length === 0}
                  onClick={handleExportAuditCsv}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold whitespace-nowrap transition cursor-pointer disabled:opacity-50"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span className="tabular-nums">CSV ({filteredAuditLogs.length})</span>
                </button>
              </div>
            </div>

            {auditError && (
              <div className="rounded-xl px-4 py-3 text-xs font-medium flex items-center justify-between gap-3 border bg-rose-50 border-rose-200 text-rose-900">
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{auditError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => fetchAuditLogs({ forceTokenRefresh: true })}
                  className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-semibold rounded-lg text-[11px] cursor-pointer"
                >
                  Coba lagi
                </button>
              </div>
            )}

            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              {/* Filter & Search Bar */}
              <div className="p-4 sm:px-5 border-b border-slate-200 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="relative flex-1 max-w-xl">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="audit-log-search-input"
                      type="text"
                      value={auditSearchInput}
                      onChange={(e) => setAuditSearchInput(e.target.value)}
                      placeholder="Cari email target, Admin pelaksana, atau rincian..."
                      className="w-full pl-9 pr-8 py-2 bg-slate-50/70 focus:bg-white border border-slate-200 rounded-lg text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition"
                    />
                    {auditSearchInput && (
                      <button
                        type="button"
                        onClick={() => setAuditSearchInput("")}
                        aria-label="Hapus pencarian log"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="text-xs text-slate-500 tabular-nums whitespace-nowrap shrink-0">
                    {filteredAuditLogs.length} dari {auditTotal || auditLogs.length} catatan
                  </div>
                </div>

                <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                  {(
                    [
                      { id: "semua", label: "Semua" },
                      { id: "acc", label: "ACC" },
                      { id: "penangguhan", label: "Penangguhan" },
                      { id: "pemblokiran", label: "Pemblokiran" },
                      { id: "perpanjangan", label: "Perpanjangan" },
                      { id: "kuota_kontrol", label: "Kuota & Kontrol" },
                      { id: "pendaftaran", label: "Pendaftaran" },
                      { id: "aksi_massal", label: "Aksi Massal" },
                      { id: "reset_data", label: "Reset Data" },
                      { id: "penghapusan", label: "Penghapusan" },
                    ] as const
                  ).map((cat) => {
                    const isActive = auditCategoryFilter === cat.id;
                    const count =
                      cat.id === "semua"
                        ? auditCategoryCounts.semua ?? auditLogs.length
                        : auditCategoryCounts[cat.id] ?? 0;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setAuditCategoryFilter(cat.id)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition cursor-pointer tabular-nums ${
                          isActive
                            ? "bg-slate-900 text-white"
                            : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                        }`}
                      >
                        <span>{cat.label}</span>
                        <span className={isActive ? "text-slate-300" : "text-slate-400"}>
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Hairline-Divided Audit Entries */}
              {auditLoading && auditLogs.length === 0 ? (
                <div className="py-12 text-center space-y-2 text-xs text-slate-500">
                  <Loader2 className="w-5 h-5 animate-spin text-slate-400 mx-auto" />
                  <p>Memuat riwayat aktivitas...</p>
                </div>
              ) : filteredAuditLogs.length === 0 ? (
                <div className="py-12 px-6 text-center space-y-1.5">
                  <History className="w-6 h-6 text-slate-300 mx-auto" />
                  <p className="text-sm font-medium text-slate-800">
                    {auditSearchInput || auditCategoryFilter !== "semua"
                      ? "Tidak ada catatan log yang cocok."
                      : "Belum ada aktivitas perubahan akses."}
                  </p>
                  <p className="text-xs text-slate-500">
                    Setiap aksi Admin akan langsung tercatat di sini secara real-time.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {filteredAuditLogs.map((log) => {
                    const meta = AUDIT_CATEGORY_META[log.category] || {
                      label: log.category,
                      badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
                    };
                    return (
                      <article
                        key={log.id}
                        className="px-4 py-3.5 sm:px-5 space-y-1.5 hover:bg-slate-50/50 transition"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                            <span className="font-semibold text-slate-900">{log.actionLabel}</span>
                            <span className="text-slate-300">·</span>
                            <span className="text-slate-500">{meta.label}</span>
                          </div>
                          <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                            {formatDateTimeId(log.timestamp)} WIB
                          </span>
                        </div>

                        <p className="text-xs text-slate-600 leading-relaxed">{log.summary}</p>

                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                          <span>
                            Oleh <strong className="font-medium text-slate-700">{log.actorEmail}</strong>
                            {log.actorRole ? ` (${log.actorRole})` : ""}
                          </span>
                          <span className="text-slate-300">→</span>
                          <span>
                            Target{" "}
                            <strong className="font-medium text-slate-700">{log.targetEmail}</strong>
                            {log.targetSppg && log.targetSppg !== "-" ? ` · ${log.targetSppg}` : ""}
                          </span>
                        </div>

                        {Array.isArray(log.changes) && log.changes.length > 0 && (
                          <div className="flex flex-wrap gap-x-3 gap-y-1 pt-0.5 text-[11px]">
                            {log.changes.map((chg, idx) => (
                              <span key={`${log.id}-chg-${idx}`} className="text-slate-500">
                                <span className="font-medium text-slate-700">{chg.field}:</span>{" "}
                                <span className="line-through text-slate-400">{chg.before}</span>
                                <span className="mx-1 text-slate-300">→</span>
                                <span className="font-medium text-emerald-700">{chg.after}</span>
                              </span>
                            ))}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        )}
      </div>

      {/* CUSTOM CONFIRMATION MODAL: PUTUSKAN SEMUA AKSES */}
      {revokeAllConfirmOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-[9999] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 bg-rose-600 text-white flex items-center justify-between">
              <h4 className="text-sm font-extrabold">Putuskan Semua Akses Pengguna</h4>
              <button
                type="button"
                disabled={isRevokingAll}
                onClick={() => setRevokeAllConfirmOpen(false)}
                className="p-1 text-rose-100 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs text-slate-600 leading-relaxed">
              <p>
                Tindakan ini akan memutuskan akses{" "}
                <strong className="text-slate-900 tabular-nums">
                  {
                    users.filter((u) => {
                      const em = String(u?.email || "").toLowerCase().trim();
                      if (!em || isMainAdminEmail(em)) return false;
                      const st = String(u?.statusPersetujuan || "menunggu").toLowerCase();
                      if (st === "diblokir") return false;
                      return st !== "menunggu" || u?.peran === "ADMIN";
                    }).length
                  }{" "}
                  akun pengguna aktif/kedaluwarsa
                </strong>{" "}
                (selain Admin Utama) dan mengembalikannya ke{" "}
                <strong className="text-amber-800">Daftar Tunggu</strong>.
              </p>
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 text-emerald-900">
                <strong>Data Tetap Aman:</strong> Seluruh data SPPG, Menu, Food Cost, Nota, dan Arsip Dokumen pengguna tidak dihapus dan akan langsung muncul kembali begitu Anda menekan <strong>ACC Pengguna</strong>.
              </div>
              <p>
                Setiap pengguna yang sebelumnya sudah login wajib mengajukan / meminta akses kembali terlebih dahulu sebelum dapat membuka dashboard.
              </p>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isRevokingAll}
                onClick={() => setRevokeAllConfirmOpen(false)}
                className="px-4 py-2 bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 font-bold text-xs rounded-xl cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isRevokingAll}
                onClick={() => executeRevokeAllActiveUsers({ autoMigration: false })}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-xl cursor-pointer disabled:opacity-60"
              >
                {isRevokingAll ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Pause className="w-3.5 h-3.5" />
                )}
                <span>{isRevokingAll ? "Memutuskan Akses..." : "Ya, Putuskan Semua Akses"}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CUSTOM DELETE CONFIRMATION MODAL (No window.confirm) */}
      {deleteTargetUser && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-[9999] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <h4 className="text-sm font-extrabold text-slate-900">Hapus Catatan Pengguna</h4>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setDeleteTargetUser(null)}
                className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-2 text-xs text-slate-600 leading-relaxed">
              <p>
                Apakah Anda yakin ingin menghapus catatan akses untuk{" "}
                <strong className="text-slate-900">{deleteTargetUser.email}</strong>?
              </p>
              <p>
                Pengguna akan otomatis dikeluarkan dari aplikasi dan perlu masuk ulang ke Daftar Tunggu jika ingin meminta ACC kembali.
              </p>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setDeleteTargetUser(null)}
                className="px-4 py-2 bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 font-bold text-xs rounded-xl cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleConfirmDeleteUser}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-xl cursor-pointer disabled:opacity-60"
              >
                {isDeleting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                <span>{isDeleting ? "Menghapus..." : "Ya, Hapus Catatan"}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CUSTOM RESET DATA CONFIRMATION MODAL (No window.confirm) */}
      {resetTargetUser && (
        <div className="fixed inset-0 bg-slate-900/55 backdrop-blur-xs z-[9999] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 bg-orange-600 text-white flex items-center justify-between">
              <h4 className="text-sm font-extrabold">Reset Data Workspace Pengguna</h4>
              <button
                type="button"
                disabled={isResettingData}
                onClick={() => setResetTargetUser(null)}
                className="p-1 text-orange-100 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-2.5 text-xs text-slate-600 leading-relaxed">
              <p>
                Apakah Anda yakin ingin mereset seluruh lembar kerja Cloud (Profil SPPG, Menu, Food Cost, IKSS, SOP, Arsip) untuk{" "}
                <strong className="text-slate-900">{resetTargetUser.email}</strong>?
              </p>
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-amber-950">
                Akun pengguna tetap terdaftar di sistem, namun seluruh isian Cloud akan dikosongkan ke standar awal dan aktivitas ini dicatat di <strong>Log Aktivitas ACC &amp; Akses</strong>.
              </div>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isResettingData}
                onClick={() => setResetTargetUser(null)}
                className="px-4 py-2 bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 font-bold text-xs rounded-xl cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isResettingData}
                onClick={handleConfirmResetUserData}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs rounded-xl cursor-pointer disabled:opacity-60"
              >
                {isResettingData ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="w-3.5 h-3.5" />
                )}
                <span>{isResettingData ? "Mereset Data..." : "Ya, Reset Data"}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* GLOBAL LOGO UPLOAD MODAL */}
      {isLogoModalOpen && onUploadGlobalLogo && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-[9999] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <h4 className="text-sm font-extrabold text-slate-900">Logo Global Aplikasi &amp; Halaman Login</h4>
              <button
                type="button"
                onClick={() => setIsLogoModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-center">
              <div className="w-24 h-24 rounded-full overflow-hidden border-2 border-emerald-500 mx-auto bg-slate-50">
                <img
                  src={globalLogoUrl || "/assets/images/app_logo_sppg.png"}
                  alt="Logo Global SISPERMBG"
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    (e.target as HTMLImageElement).src = "/assets/images/app_logo_sppg.png";
                  }}
                />
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Khusus Admin: Logo ini hanya mengubah logo lingkaran di header atas aplikasi dan halaman depan Login (terpisah dari pengaturan Logo KOP Surat di Profil SPPG).
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <label className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl cursor-pointer transition">
                  <Camera className="w-4 h-4" />
                  <span>Pilih Gambar Logo Baru</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      onUploadGlobalLogo(e);
                      setIsLogoModalOpen(false);
                    }}
                    className="hidden"
                  />
                </label>
                {onResetGlobalLogo && globalLogoUrl && globalLogoUrl !== "/assets/images/app_logo_sppg.png" && (
                  <button
                    type="button"
                    onClick={() => {
                      onResetGlobalLogo();
                      setIsLogoModalOpen(false);
                      showToast("success", "Logo header aplikasi dikembalikan ke standar default.");
                    }}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl cursor-pointer transition"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset Default</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ADMIN JSON BACKUP RESTORE CONFIRMATION MODAL */}
      {pendingAdminRestore && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-[9999] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-emerald-400" />
                <h4 className="text-sm font-extrabold">
                  Pulihkan Backup Cloud ({pendingAdminRestore.entries.length} Akun)
                </h4>
              </div>
              <button
                type="button"
                disabled={isRestoringBackup}
                onClick={() => setPendingAdminRestore(null)}
                className="p-1 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs text-slate-600 leading-relaxed">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1">
                <div>
                  Berkas: <strong className="text-slate-900">{pendingAdminRestore.fileName}</strong>
                </div>
                <div>
                  Cakupan:{" "}
                  <strong className="text-slate-900">
                    {pendingAdminRestore.kind === "all_users"
                      ? `Semua Pengguna (${pendingAdminRestore.entries.length} akun)`
                      : `Akun Tunggal (${
                          pendingAdminRestore.entries[0]?.email ||
                          pendingAdminRestore.entries[0]?.uid ||
                          "Lokal"
                        })`}
                  </strong>
                </div>
                <div>
                  Akun Dengan Data Terisi:{" "}
                  <strong className="text-emerald-700">
                    {
                      pendingAdminRestore.entries.filter((e) =>
                        hasMeaningfulWorkspaceData(e.workspace)
                      ).length
                    }{" "}
                    akun
                  </strong>
                </div>
              </div>

              {pendingAdminRestore.kind === "single_user" && (
                <div className="space-y-1">
                  <label className="font-bold text-slate-700 block">
                    Akun Tujuan Pemulihan di Cloud:
                  </label>
                  <select
                    value={restoreTargetUid}
                    onChange={(e) => setRestoreTargetUid(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-semibold text-slate-800"
                  >
                    <option value="auto">Otomatis Sesuai UID/Email di File</option>
                    {users.map((u) => {
                      const uid = String(u.uid || u.id);
                      return (
                        <option key={uid} value={uid}>
                          {u.email} ({u.namaSPPG || u.namaLengkap || "SPPG"})
                        </option>
                      );
                    })}
                  </select>
                </div>
              )}

              <p>
                Mode <strong className="text-emerald-700">Gabung Aman (Lindungi Data)</strong> akan
                menggabungkan cadangan dengan data Cloud pengguna tanpa menghapus input yang sudah
                selesai dikerjakan.
              </p>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={isRestoringBackup}
                onClick={() => setPendingAdminRestore(null)}
                className="px-3.5 py-2 bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 font-bold text-xs rounded-xl cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isRestoringBackup}
                onClick={() => handleExecuteAdminRestore("replace")}
                className="px-3.5 py-2 bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 font-bold text-xs rounded-xl cursor-pointer disabled:opacity-60"
              >
                Timpa Cloud
              </button>
              <button
                type="button"
                disabled={isRestoringBackup}
                onClick={() => handleExecuteAdminRestore("merge")}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl cursor-pointer disabled:opacity-60"
              >
                {isRestoringBackup ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5" />
                )}
                <span>Gabung Aman (Lindungi Data)</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {/* TAMBAH / IMPOR AKUN FIREBASE AUTH MODAL */}
      {isAddAuthModalOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-[9999] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 bg-emerald-700 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-emerald-200" />
                <h4 className="text-sm font-extrabold">
                  Tambah / Sinkronkan Akun Firebase Authentication ke Panel Admin
                </h4>
              </div>
              <button
                type="button"
                disabled={isImportingAuthUsers}
                onClick={() => setIsAddAuthModalOpen(false)}
                className="p-1 text-emerald-100 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto text-xs text-slate-700">
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3.5 text-emerald-950 leading-relaxed space-y-1">
                <p className="font-bold">
                  Mengapa ada akun di Firebase Authentication Console yang belum muncul otomatis?
                </p>
                <p>
                  Pengguna yang login pada versi aplikasi sebelumnya (atau sebelum aplikasi dipublikasikan ulang) mungkin tercatat di <strong>Firebase Authentication → Users</strong> sebelum dokumennya ditulis ke Cloud Firestore. Tempelkan email lengkap mereka (atau salin baris tabel dari Firebase Console / unggah file CSV &amp; JSON ekspor Auth) di bawah ini agar langsung muncul dan terkontrol oleh Admin.
                </p>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="add-auth-users-textarea" className="font-bold text-slate-800">
                    Daftar Email Pengguna (1 per baris, koma, atau tempel tabel Firebase Console)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      ref={addAuthFileInputRef}
                      type="file"
                      accept=".csv,.txt,.json,text/csv,application/json"
                      onChange={handleSelectAddAuthFile}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => addAuthFileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-[11px] font-bold cursor-pointer transition"
                    >
                      <Upload className="w-3 h-3" />
                      <span>Unggah CSV / JSON</span>
                    </button>
                    {addAuthRawText && (
                      <button
                        type="button"
                        onClick={() => setAddAuthRawText("")}
                        className="px-2 py-1.5 text-[11px] font-bold text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        Bersihkan
                      </button>
                    )}
                  </div>
                </div>
                <textarea
                  id="add-auth-users-textarea"
                  rows={6}
                  value={addAuthRawText}
                  onChange={(e) => setAddAuthRawText(e.target.value)}
                  placeholder={`Contoh:\nnovihartatik9@gmail.com\nsppgjantunglembar@gmail.com\nphelyanisatin14131@gmail.com\n\nAtau langsung tempel baris dari Firebase Console → Authentication → Users`}
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-xs font-mono text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                />
              </div>

              {/* Status & Optional Time Limit Settings */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                <div>
                  <label className="text-[11px] font-bold text-slate-700 block mb-1">
                    Status Awal di Panel Admin
                  </label>
                  <select
                    value={addAuthInitialStatus}
                    onChange={(e) =>
                      setAddAuthInitialStatus(e.target.value as "menunggu" | "aktif" | "diblokir")
                    }
                    className="w-full px-2.5 py-2 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-800"
                  >
                    <option value="menunggu">Daftar Tunggu (Perlu ACC)</option>
                    <option value="aktif">Aktif (Langsung ACC)</option>
                    <option value="diblokir">Diblokir Admin</option>
                  </select>
                </div>

                <div>
                  <label className="text-[11px] font-bold text-slate-700 block mb-1">
                    Tanggal Mulai (Opsional)
                  </label>
                  <input
                    type="date"
                    value={addAuthMulaiPada}
                    onChange={(e) => setAddAuthMulaiPada(e.target.value)}
                    className="w-full px-2.5 py-2 bg-white border border-slate-300 rounded-lg text-xs text-slate-800 tabular-nums"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] font-bold text-slate-700">
                      Batas Berakhir (Opsional)
                    </label>
                    {addAuthBerakhirPada && (
                      <button
                        type="button"
                        onClick={() => setAddAuthBerakhirPada("")}
                        className="text-[10px] font-bold text-rose-600 hover:underline cursor-pointer"
                      >
                        Hapus
                      </button>
                    )}
                  </div>
                  <input
                    type="date"
                    value={addAuthBerakhirPada}
                    onChange={(e) => setAddAuthBerakhirPada(e.target.value)}
                    className="w-full px-2.5 py-2 bg-white border border-slate-300 rounded-lg text-xs text-slate-800 tabular-nums"
                  />
                  <div className="flex flex-wrap gap-1 mt-1.5">
                    {(
                      [
                        { id: "7d", label: "+7 Hr", delta: { days: 7 } },
                        { id: "30d", label: "+30 Hr", delta: { days: 30 } },
                        { id: "3m", label: "+3 Bln", delta: { months: 3 } },
                        { id: "1y", label: "+1 Thn", delta: { years: 1 } },
                      ] as const
                    ).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() =>
                          setAddAuthBerakhirPada(addDurationToDateIso(addAuthMulaiPada, p.delta))
                        }
                        className="px-2 py-0.5 bg-white hover:bg-emerald-50 border border-slate-300 hover:border-emerald-400 rounded text-[10px] font-bold text-slate-700 cursor-pointer"
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={addAuthOverwriteExisting}
                  onChange={(e) => setAddAuthOverwriteExisting(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                <span>
                  Terapkan juga status &amp; batas waktu di atas pada email yang sudah ada di Panel Admin
                </span>
              </label>

              {/* Live Parsing Preview & Truncation Warning */}
              {(parsedAddAuthSummary.accounts.length > 0 || parsedAddAuthSummary.truncatedLineCount > 0) && (
                <div className="space-y-2 border-t border-slate-200 pt-3">
                  {parsedAddAuthSummary.truncatedLineCount > 0 && (
                    <div className="bg-amber-50 border border-amber-300 rounded-xl p-3 text-amber-950 text-[11px] leading-relaxed">
                      <strong>
                        {parsedAddAuthSummary.truncatedLineCount} baris terpotong (&quot;...&quot;) dilewati:
                      </strong>{" "}
                      Pastikan menyalin email secara utuh (misal jika tampilan tabel Firebase terpotong <code>...</code>, klik baris user atau gunakan salin alamat email lengkap).
                    </div>
                  )}

                  {parsedAddAuthSummary.accounts.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-bold text-slate-600">
                        <span>
                          Pratinjau Email Terdeteksi ({parsedAddAuthSummary.accounts.length} akun)
                        </span>
                        <span className="text-emerald-700 tabular-nums">
                          {
                            parsedAddAuthSummary.accounts.filter(
                              (a) =>
                                !isMainAdminEmail(a.email) &&
                                (!existingUsersByEmailMap.has(a.email) || addAuthOverwriteExisting)
                            ).length
                          }{" "}
                          siap diproses
                        </span>
                      </div>
                      <div className="max-h-40 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100 bg-white">
                        {parsedAddAuthSummary.accounts.map((acc) => {
                          const isMain = isMainAdminEmail(acc.email);
                          const alreadyExists = existingUsersByEmailMap.has(acc.email);
                          return (
                            <div
                              key={acc.email}
                              className="px-3 py-2 flex items-center justify-between gap-2 text-[11px]"
                            >
                              <div className="min-w-0 truncate">
                                <span className="font-bold text-slate-900">{acc.email}</span>
                                {acc.uid && (
                                  <span className="ml-2 text-slate-400 font-mono">UID: {acc.uid}</span>
                                )}
                              </div>
                              {isMain ? (
                                <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-bold shrink-0">
                                  Admin Utama
                                </span>
                              ) : alreadyExists ? (
                                <span
                                  className={`px-2 py-0.5 rounded font-bold shrink-0 ${
                                    addAuthOverwriteExisting
                                      ? "bg-amber-100 text-amber-800"
                                      : "bg-slate-100 text-slate-600"
                                  }`}
                                >
                                  {addAuthOverwriteExisting ? "Akan Diperbarui" : "Sudah Ada (Lewati)"}
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold shrink-0">
                                  Baru (Ditambahkan)
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                disabled={isImportingAuthUsers}
                onClick={() => setIsAddAuthModalOpen(false)}
                className="px-4 py-2 bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 font-bold text-xs rounded-xl cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={
                  isImportingAuthUsers ||
                  parsedAddAuthSummary.accounts.filter(
                    (a) =>
                      !isMainAdminEmail(a.email) &&
                      (!existingUsersByEmailMap.has(a.email) || addAuthOverwriteExisting)
                  ).length === 0
                }
                onClick={handleImportAuthUsers}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl cursor-pointer disabled:opacity-50"
              >
                {isImportingAuthUsers ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <UserPlus className="w-3.5 h-3.5" />
                )}
                <span>
                  {isImportingAuthUsers
                    ? "Menyimpan ke Cloud..."
                    : "Masukkan ke Panel Admin"}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmSaveSopUser && (
        <div className="fixed inset-0 z-[99999] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-sm w-full p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="text-base font-bold text-slate-900">
                  {NOTIF_MESSAGES.SOP_CONFIRM_SAVE}
                </h4>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  Pastikan pengaturan akses untuk <strong>{confirmSaveSopUser.email}</strong> sudah sesuai sebelum disimpan.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfirmSaveSopUser(null)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setConfirmSaveSopUser(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={executeConfirmedSaveDraft}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
              >
                Ya, Simpan
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmSaveSopUser && (
        <div className="fixed inset-0 z-[99999] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-sm w-full p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="text-base font-bold text-slate-900">
                  {NOTIF_MESSAGES.SOP_CONFIRM_SAVE}
                </h4>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  Pastikan pengaturan akses untuk <strong>{confirmSaveSopUser.email}</strong> sudah sesuai sebelum disimpan.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfirmSaveSopUser(null)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setConfirmSaveSopUser(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={executeConfirmedSaveDraft}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
              >
                Ya, Simpan
              </button>
            </div>
          </div>
        </div>
      )}

      <BackupDatabaseSetupModal
        isOpen={isBackupDbModalOpen}
        onClose={() => setIsBackupDbModalOpen(false)}
        onConfigSaved={onBackupDbConfigChanged}
        onRetryPrimarySync={onRetryPrimarySync}
        onToast={showToast}
      />
    </div>
  );
}
