/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Database,
  Download,
  GitBranch,
  HardDrive,
  Layers,
  Loader2,
  Minimize2,
  RefreshCw,
  Save,
  Search,
  Server,
  ShieldCheck,
  Sliders,
  UploadCloud,
} from "lucide-react";
import type { CloudCommitStatusState } from "../context/AuthContext";
import {
  FirestoreHealthState,
  getActiveFirebaseIdToken,
  resetFirestoreQuotaCooldown,
  subscribeFirestoreHealth,
  testFirestoreConnection,
} from "../lib/firebase";
import type {
  DateRowStatusSummary,
  WorkspaceStorageFootprint,
} from "../lib/dateSyncUtils";
import {
  BackupDbConfigPayload,
  BackupDbProvider,
  GITHUB_BACKUP_WORKFLOW_YAML,
  type GithubAccessibleRepoSummary,
  normalizeGithubRepoInput,
} from "./BackupDatabaseSetupModal";
import {
  clearSupabaseOAuthCallbackError,
  getActiveSupabaseSession,
  sendSupabaseEmailOtp,
  signInSupabaseWithGoogle,
  signOutSupabaseSession,
  type SupabaseSyncState,
  verifySupabaseEmailOtp,
} from "../lib/supabaseSync";
import {
  SUPABASE_CALLBACK_URL,
  SUPABASE_DASHBOARD_PROVIDERS_URL,
} from "../lib/supabase";
import { GithubAutoSetupCard } from "./GithubAutoSetupCard";
import { NeonSetupCard } from "./NeonSetupCard";

export interface DatabaseCommandPanelProps {
  variant: "embedded" | "command_center";
  selectedDay?: number;
  activeDateKey?: string;
  formattedActiveDate?: string;
  onSelectDay?: (dayNumber: number) => void;
  onNavigateToFoodCostDay?: (dayNumber: number) => void;
  dateRows: DateRowStatusSummary[];
  storageFootprint: WorkspaceStorageFootprint;
  commitState?: CloudCommitStatusState;
  backupDbStatus: {
    provider: string;
    autoFailoverOnQuota: boolean;
    autoBackfillPrimary: boolean;
    alwaysMirrorOnWrite?: boolean;
    payloadWarnKb?: number;
    externalConfigured: boolean;
    githubServerConfigured?: boolean;
    activeFailoverTarget?: "neon" | "supabase" | "github" | "server_vault" | null;
    lastBackupFailoverAtIso?: string | null;
    lastExternalMirrorOk?: boolean | null;
    lastExternalMirrorAtIso?: string | null;
    neonServerConfigured?: boolean;
    lastNeonMirrorOk?: boolean | null;
    lastNeonMirrorAtIso?: string | null;
  };
  pendingKeysCount: number;
  serverBackupUpdatedAtMs?: number;
  isCloudActive: boolean;
  isDemoUser: boolean;
  isAdminUser: boolean;
  isSyncing: boolean;
  onSyncDateNow: (dateKey?: string) => Promise<void> | void;
  onSyncAllDatesNow: () => Promise<void> | void;
  onRetryPrimarySync: () => Promise<void> | void;
  onRecoverAndSyncBackup?: () => Promise<void> | void;
  onOptimizeStorage?: () => Promise<{ savedKb: number } | void> | void;
  onDownloadLocalBackup?: () => void;
  onOpenFullDatabaseSetup?: () => void;
  onBackupConfigChanged?: () => void;
  supabaseSyncState?: SupabaseSyncState;
  onSyncAllToSupabase?: () => Promise<void> | void;
  onSyncAllToNeon?: () => Promise<{
    ok: boolean;
    syncedCount?: number;
    projectedRows?: number;
    neonOk?: boolean;
    supabaseOk?: boolean;
    error?: string;
  }>;
  onToast?: (type: "success" | "error" | "info", text: string) => void;
}

const formatClockTime = (msOrIso?: number | string | null): string => {
  if (!msOrIso) return "Belum";
  try {
    const dt = new Date(msOrIso);
    if (Number.isNaN(dt.getTime())) return "Belum";
    return dt.toLocaleTimeString("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "Belum";
  }
};

const getSupabaseBadgeMeta = (sb: SupabaseSyncState) => {
  if (sb.phase === "syncing") {
    return {
      label: "Menyinkronkan...",
      shortLabel: "Menyinkronkan...",
      badgeClass: "bg-sky-100 text-sky-800",
      textClass: "text-sky-700",
      isError: false,
    };
  }
  if (sb.phase === "offline") {
    return {
      label: sb.pendingPartitionCount > 0 ? `Offline · Antre (${sb.pendingPartitionCount})` : "Offline · Antre",
      shortLabel: "Antre Offline",
      badgeClass: "bg-slate-200 text-slate-800",
      textClass: "text-slate-700",
      isError: false,
    };
  }
  if (sb.phase === "synced") {
    return {
      label: "Tersinkronisasi",
      shortLabel: `Aktif (${sb.syncedPartitionCount} partisi)`,
      badgeClass: "bg-emerald-100 text-emerald-800",
      textClass: "text-emerald-700",
      isError: false,
    };
  }
  if (sb.serverFailoverConfigured && sb.serverFailoverLastOk === false) {
    return {
      label: "Perlu Cek Koneksi",
      shortLabel: "Perlu Cek",
      badgeClass: "bg-rose-100 text-rose-800",
      textClass: "text-rose-700",
      isError: true,
    };
  }
  if (sb.serverFailoverConfigured) {
    return {
      label: "Server Auto-Sync Aktif",
      shortLabel: "Auto-Sync Aktif",
      badgeClass: "bg-teal-100 text-teal-800",
      textClass: "text-teal-700",
      isError: false,
    };
  }
  if (sb.phase === "needs_auth") {
    return {
      label: "Perlu Sesi Supabase",
      shortLabel: "Perlu Sesi",
      badgeClass: "bg-amber-100 text-amber-800",
      textClass: "text-amber-700",
      isError: false,
    };
  }
  if (sb.phase === "error") {
    return {
      label: "Tertunda",
      shortLabel: "Tertunda",
      badgeClass: "bg-rose-100 text-rose-800",
      textClass: "text-rose-700",
      isError: true,
    };
  }
  return {
    label: "Siaga",
    shortLabel: "Siaga",
    badgeClass: "bg-slate-100 text-slate-700",
    textClass: "text-slate-700",
    isError: false,
  };
};

const formatProviderLabel = (provider?: string): string => {
  if (provider === "neon") return "Neon Console";
  if (provider === "supabase") return "Supabase";
  return "Neon Console & Supabase";
};

const formatCooldownRemaining = (untilMs?: number | null, nowMs = Date.now()): string => {
  if (!untilMs || untilMs <= nowMs) return "Siap Uji Ulang";
  const sec = Math.max(0, Math.ceil((untilMs - nowMs) / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
};

export default function DatabaseCommandPanel({
  variant,
  selectedDay = 1,
  activeDateKey = "",
  formattedActiveDate = "",
  onSelectDay,
  onNavigateToFoodCostDay,
  dateRows,
  storageFootprint,
  commitState,
  backupDbStatus,
  pendingKeysCount,
  serverBackupUpdatedAtMs = 0,
  isCloudActive,
  isDemoUser,
  isAdminUser,
  isSyncing,
  onSyncDateNow,
  onSyncAllDatesNow,
  onRetryPrimarySync,
  onRecoverAndSyncBackup,
  onOptimizeStorage,
  onDownloadLocalBackup,
  onOpenFullDatabaseSetup,
  onBackupConfigChanged,
  supabaseSyncState,
  onSyncAllToSupabase,
  onSyncAllToNeon,
  onToast,
}: DatabaseCommandPanelProps) {
  const [firestoreHealth, setFirestoreHealth] = useState<FirestoreHealthState | null>(null);
  const [nowTickMs, setNowTickMs] = useState<number>(() => Date.now());
  const [isEmbeddedExpanded, setIsEmbeddedExpanded] = useState<boolean>(false);
  const [syncingDateKey, setSyncingDateKey] = useState<string | null>(null);
  const [optimizing, setOptimizing] = useState<boolean>(false);
  const [localFeedback, setLocalFeedback] = useState<{
    type: "success" | "error" | "info";
    text: string;
  } | null>(null);

  const [dateFilter, setDateFilter] = useState<"all" | "pending" | "filled" | "backup">("all");
  const [dateSearch, setDateSearch] = useState<string>("");

  const [loadingConfig, setLoadingConfig] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [testingConn, setTestingConn] = useState(false);
  const [migratingAll, setMigratingAll] = useState(false);
  const [retryingPrimary, setRetryingPrimary] = useState(false);
  const [provider, setProvider] = useState<BackupDbProvider>(
    backupDbStatus.provider === "github" ? "github" : "server_vault"
  );
  const [autoFailoverOnQuota, setAutoFailoverOnQuota] = useState(
    backupDbStatus.autoFailoverOnQuota !== false
  );
  const [autoBackfillPrimary, setAutoBackfillPrimary] = useState(
    backupDbStatus.autoBackfillPrimary !== false
  );
  const [alwaysMirrorOnWrite, setAlwaysMirrorOnWrite] = useState(
    Boolean(backupDbStatus.alwaysMirrorOnWrite)
  );
  const [payloadWarnKb, setPayloadWarnKb] = useState<number>(
    backupDbStatus.payloadWarnKb || 700
  );
  const [githubRepo, setGithubRepo] = useState("");
  const [githubBranch, setGithubBranch] = useState("main");
  const [githubPath, setGithubPath] = useState("backups/sispermbg");
  const [hasGithubToken, setHasGithubToken] = useState(false);
  const [detectedRepos, setDetectedRepos] = useState<GithubAccessibleRepoSummary[]>([]);
  const [loadingRepos, setLoadingRepos] = useState(false);
  const [serverBackupCount, setServerBackupCount] = useState(0);
  const [lastExternalMirrorError, setLastExternalMirrorError] = useState<string | null>(null);
  const [showGithubGuide, setShowGithubGuide] = useState(false);
  const [copiedCodeKind, setCopiedCodeKind] = useState<"gh" | null>(null);

  const [sbEmail, setSbEmail] = useState("");
  const [sbOtpToken, setSbOtpToken] = useState("");
  const [sbOtpSent, setSbOtpSent] = useState(false);
  const [sbAuthBusy, setSbAuthBusy] = useState(false);
  const [sbSyncBusy, setSbSyncBusy] = useState(false);
  const [sbFeedback, setSbFeedback] = useState<{
    type: "success" | "error" | "info";
    text: string;
    actionUrl?: string;
    actionLabel?: string;
  } | null>(null);
  const [copiedCallbackUri, setCopiedCallbackUri] = useState(false);

  useEffect(() => {
    const unsub = subscribeFirestoreHealth((state) => {
      setFirestoreHealth(state);
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!firestoreHealth?.quotaCooldownUntilMs) return;
    const timer = window.setInterval(() => setNowTickMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [firestoreHealth?.quotaCooldownUntilMs]);

  const applyServerConfig = useCallback((cfg: BackupDbConfigPayload) => {
    setProvider(cfg.provider === "github" ? "github" : "server_vault");
    setAutoFailoverOnQuota(cfg.autoFailoverOnQuota !== false);
    setAutoBackfillPrimary(cfg.autoBackfillPrimary !== false);
    setAlwaysMirrorOnWrite(Boolean(cfg.alwaysMirrorOnWrite));
    setPayloadWarnKb(typeof cfg.payloadWarnKb === "number" ? cfg.payloadWarnKb : 700);
    setGithubRepo(cfg.githubRepo || "");
    setGithubBranch(cfg.githubBranch || "main");
    setGithubPath(cfg.githubPath || "backups/sispermbg");
    setHasGithubToken(Boolean(cfg.hasGithubToken));
    setServerBackupCount(Number(cfg.serverBackupCount) || 0);
    setLastExternalMirrorError(cfg.lastExternalMirrorError || null);
  }, []);

  const fetchAdminBackupConfig = useCallback(async () => {
    if (!isAdminUser || isDemoUser) return;
    setLoadingConfig(true);
    try {
      const token = await getActiveFirebaseIdToken(false).catch(() => null);
      if (!token) return;
      const res = await fetch("/api/backup-db/config", {
        method: "GET",
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.ok && json?.config) {
        applyServerConfig(json.config);
      }
    } finally {
      setLoadingConfig(false);
    }
  }, [isAdminUser, isDemoUser, applyServerConfig]);

  const fetchDetectedGithubRepos = useCallback(async (forceRefresh = false) => {
    if (!isAdminUser || isDemoUser) return;
    setLoadingRepos(true);
    try {
      const token = await getActiveFirebaseIdToken(false).catch(() => null);
      if (!token) return;
      const res = await fetch(
        `/api/backup-db/github-repos${forceRefresh ? "?refresh=1" : ""}`,
        {
          method: "GET",
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        }
      );
      const json = await res.json().catch(() => null);
      if (res.ok && json?.ok && Array.isArray(json.repos)) {
        const list = json.repos as GithubAccessibleRepoSummary[];
        setDetectedRepos(list);
        const pushable = list.filter((r) => r.canPush !== false);
        if (pushable.length === 1) {
          setGithubRepo((prev) => (prev.trim() ? prev : pushable[0].fullName));
          setGithubBranch((prev) => (prev.trim() ? prev : pushable[0].defaultBranch || "main"));
        }
      }
    } finally {
      setLoadingRepos(false);
    }
  }, [isAdminUser, isDemoUser]);

  // Setup Database strictly uses Neon Console & Supabase; skip legacy Server Vault / GitHub fetches on mount.

  const activeDateRow = useMemo(() => {
    return (
      dateRows.find((r) => r.dateKey === activeDateKey) ||
      dateRows.find((r) => r.dayNumber === selectedDay) ||
      null
    );
  }, [dateRows, activeDateKey, selectedDay]);

  const dateStats = useMemo(() => {
    let primaryCount = 0;
    let backupCount = 0;
    let pendingCount = 0;
    let emptyCount = 0;
    for (const r of dateRows) {
      if (r.status === "primary_synced") primaryCount++;
      else if (r.status === "backup_saved") backupCount++;
      else if (r.status === "pending_update") pendingCount++;
      else emptyCount++;
    }
    return {
      total: dateRows.length,
      primaryCount,
      backupCount,
      pendingCount,
      emptyCount,
      filledCount: dateRows.length - emptyCount,
    };
  }, [dateRows]);

  const filteredDateRows = useMemo(() => {
    const q = dateSearch.trim().toLowerCase();
    return dateRows.filter((row) => {
      if (dateFilter === "pending" && row.status !== "pending_update") return false;
      if (dateFilter === "filled" && row.sections.length === 0) return false;
      if (dateFilter === "backup" && row.status !== "backup_saved") return false;
      if (q) {
        const hay = `hari ${row.dayNumber} ${row.dateKey} ${row.formattedDate} ${row.sections.join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [dateRows, dateFilter, dateSearch]);

  const handleCopyCode = async (kind: "gh", text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCodeKind(kind);
      setTimeout(() => setCopiedCodeKind((prev) => (prev === kind ? null : prev)), 2200);
    } catch {
      setLocalFeedback({
        type: "info",
        text: "Salin manual skrip dari kotak di bawah jika izin clipboard dibatasi.",
      });
    }
  };

  const handleTriggerDateSync = async (targetDateKey?: string) => {
    if (isDemoUser) {
      setLocalFeedback({
        type: "info",
        text: "Mode Demo menyimpan data di browser lokal saja. Masuk dengan akun Google untuk sinkronisasi database.",
      });
      return;
    }
    const keyLabel = targetDateKey || activeDateKey || "all";
    setSyncingDateKey(keyLabel);
    setLocalFeedback(null);
    try {
      await onSyncDateNow(targetDateKey);
      const labelDate = targetDateKey || activeDateKey;
      setLocalFeedback({
        type: "success",
        text: labelDate
          ? `Perubahan tanggal ${labelDate} berhasil diperbarui ke database.`
          : "Perubahan tanggal aktif berhasil diperbarui.",
      });
    } catch (err: any) {
      setLocalFeedback({
        type: "error",
        text: err?.message || "Gagal memperbarui data tanggal.",
      });
    } finally {
      setSyncingDateKey(null);
    }
  };

  const handleTriggerOptimize = async () => {
    if (!onOptimizeStorage) return;
    setOptimizing(true);
    setLocalFeedback(null);
    try {
      const res = await onOptimizeStorage();
      const savedKb = res && typeof res.savedKb === "number" ? res.savedKb : 0;
      setLocalFeedback({
        type: "success",
        text:
          savedKb > 0
            ? `Optimasi kapasitas selesai: menghemat ${savedKb.toFixed(1)} KB dari arsip riwayat duplikat tanpa menghapus input harian.`
            : "Struktur data sudah optimal dan berada di bawah batas aman dokumen.",
      });
    } finally {
      setOptimizing(false);
    }
  };

  const handleTestConnection = async () => {
    setTestingConn(true);
    setLocalFeedback(null);
    const normalizedRepo = normalizeGithubRepoInput(githubRepo);
    if (normalizedRepo !== githubRepo) setGithubRepo(normalizedRepo);
    try {
      const token = await getActiveFirebaseIdToken(false).catch(() => null);
      if (!token) throw new Error("Token autentikasi belum siap.");
      const res = await fetch("/api/backup-db/test", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          provider,
          githubRepo: normalizedRepo,
          githubBranch: githubBranch.trim() || "main",
          githubPath: githubPath.trim() || "backups/sispermbg",
        }),
      });
      const json = await res.json().catch(() => null);
      if (Array.isArray(json?.repos)) setDetectedRepos(json.repos);
      if (!res.ok || !json?.ok) {
        throw new Error(json?.error || "Uji koneksi database cadangan gagal.");
      }
      if (json.config) {
        applyServerConfig(json.config);
      } else if (json.resolvedRepo) {
        setGithubRepo(json.resolvedRepo);
        if (json.resolvedBranch) setGithubBranch(json.resolvedBranch);
      }
      setLocalFeedback({
        type: "success",
        text: json.message || "Koneksi database cadangan berhasil diverifikasi.",
      });
    } catch (err: any) {
      setLocalFeedback({
        type: "error",
        text: err?.message || "Uji koneksi gagal.",
      });
    } finally {
      setTestingConn(false);
    }
  };

  const handleSaveAdminConfig = async () => {
    setSavingConfig(true);
    setLocalFeedback(null);
    const normalizedRepo = normalizeGithubRepoInput(githubRepo);
    if (normalizedRepo !== githubRepo) setGithubRepo(normalizedRepo);
    try {
      const token = await getActiveFirebaseIdToken(false).catch(() => null);
      if (!token) throw new Error("Token autentikasi belum tersedia.");
      const res = await fetch("/api/backup-db/config", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          provider,
          autoFailoverOnQuota,
          autoBackfillPrimary,
          alwaysMirrorOnWrite,
          payloadWarnKb,
          githubRepo: normalizedRepo,
          githubBranch: githubBranch.trim() || "main",
          githubPath: githubPath.trim() || "backups/sispermbg",
        }),
      });
      const json = await res.json().catch(() => null);
      if (Array.isArray(json?.repos)) setDetectedRepos(json.repos);
      if (!res.ok || !json?.ok || !json?.config) {
        throw new Error(json?.error || "Gagal menyimpan konfigurasi database cadangan.");
      }
      applyServerConfig(json.config);
      setLocalFeedback({
        type: "success",
        text: json.message || "Konfigurasi Setup Database & Anti-Limit berhasil disimpan.",
      });
      onBackupConfigChanged?.();
      onToast?.("success", json.message || "Pengaturan Setup Database Anti-Limit berhasil diperbarui.");
    } catch (err: any) {
      setLocalFeedback({
        type: "error",
        text: err?.message || "Gagal menyimpan konfigurasi.",
      });
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSyncAllToExternal = async () => {
    setMigratingAll(true);
    setLocalFeedback(null);
    const normalizedRepo = normalizeGithubRepoInput(githubRepo);
    if (normalizedRepo !== githubRepo) setGithubRepo(normalizedRepo);
    try {
      if (serverBackupCount === 0 && !isDemoUser) {
        await onSyncAllDatesNow();
      }
      const token = await getActiveFirebaseIdToken(false).catch(() => null);
      if (!token) throw new Error("Token autentikasi belum tersedia.");
      const res = await fetch("/api/backup-db/sync-all", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          provider,
          autoFailoverOnQuota,
          autoBackfillPrimary,
          alwaysMirrorOnWrite,
          payloadWarnKb,
          githubRepo: normalizedRepo,
          githubBranch: githubBranch.trim() || "main",
          githubPath: githubPath.trim() || "backups/sispermbg",
        }),
      });
      const rawText = await res.text();
      let json: any = null;
      try {
        json = rawText ? JSON.parse(rawText) : null;
      } catch {
        json = null;
      }
      if (Array.isArray(json?.repos)) setDetectedRepos(json.repos);
      if (json?.config) applyServerConfig(json.config);
      if (!res.ok || !json?.ok) {
        const detailedError =
          json?.error ||
          json?.lastError ||
          (rawText && !rawText.trim().startsWith("<") ? rawText.slice(0, 220) : "") ||
          `HTTP ${res.status} — Gagal memigrasikan cadangan ke database eksternal.`;
        throw new Error(detailedError);
      }
      onBackupConfigChanged?.();
      if ((json.total || 0) === 0) {
        const emptyMsg =
          "Belum ada snapshot akun di Server Vault. Klik Update Semua Tanggal terlebih dahulu agar cadangan tersimpan di server, lalu ulangi migrasi.";
        setLocalFeedback({ type: "info", text: emptyMsg });
        onToast?.("info", emptyMsg);
        return;
      }
      const summary = `Migrasi selesai: ${json.migratedCount || 0} dari ${json.total || 0} akun terkirim${
        json.failedCount ? ` (${json.failedCount} gagal: ${json.lastError || "-"})` : "."
      }`;
      setLocalFeedback({
        type: json.failedCount > 0 ? "info" : "success",
        text: summary,
      });
      onToast?.(json.failedCount > 0 ? "info" : "success", summary);
    } catch (err: any) {
      setLocalFeedback({
        type: "error",
        text: err?.message || "Gagal menjalankan migrasi cadangan.",
      });
    } finally {
      setMigratingAll(false);
    }
  };

  const handleResetAndRetryPrimary = async () => {
    setRetryingPrimary(true);
    setLocalFeedback(null);
    try {
      resetFirestoreQuotaCooldown();
      const health = await testFirestoreConnection();
      await onRetryPrimarySync();
      setLocalFeedback({
        type: health.status === "quota_exceeded" ? "info" : "success",
        text:
          health.status === "quota_exceeded"
            ? "Kuota Firestore utama masih limit. Pengalihan ke Database Cadangan tetap aktif."
            : "Firestore utama kembali normal dan sinkronisasi ulang dijalankan.",
      });
    } finally {
      setRetryingPrimary(false);
    }
  };

  useEffect(() => {
    if (supabaseSyncState.userId && sbOtpSent) {
      setSbOtpSent(false);
      setSbOtpToken("");
      setSbFeedback({
        type: "success",
        text: "Sesi Supabase berhasil terhubung. Sinkronisasi otomatis sedang berjalan.",
      });
    }
  }, [supabaseSyncState.userId, sbOtpSent]);

  const handleSendSupabaseOtp = async () => {
    setSbAuthBusy(true);
    setSbFeedback(null);
    try {
      const res = await sendSupabaseEmailOtp(sbEmail);
      if (res.ok) {
        setSbOtpSent(true);
        setSbFeedback({
          type: "success",
          text:
            res.message ||
            "Email login telah dikirim. Cukup klik tautan di email atau masukkan kode OTP jika tersedia.",
        });
      } else {
        setSbFeedback({
          type: "error",
          text: res.error || "Gagal mengirim email login Supabase.",
        });
      }
    } finally {
      setSbAuthBusy(false);
    }
  };

  const handleVerifySupabaseOtp = async () => {
    setSbAuthBusy(true);
    setSbFeedback(null);
    try {
      const res = await verifySupabaseEmailOtp(sbEmail, sbOtpToken);
      if (res.ok) {
        setSbOtpToken("");
        setSbOtpSent(false);
        setSbFeedback({
          type: "success",
          text: "Sesi Supabase berhasil terhubung. Sinkronisasi otomatis sedang berjalan.",
        });
      } else {
        setSbFeedback({
          type: "error",
          text: res.error || "Kode atau tautan verifikasi tidak valid.",
        });
      }
    } finally {
      setSbAuthBusy(false);
    }
  };

  const handleCheckSupabaseSession = async () => {
    setSbAuthBusy(true);
    setSbFeedback(null);
    try {
      const session = await getActiveSupabaseSession();
      if (session?.user?.id) {
        setSbOtpToken("");
        setSbOtpSent(false);
        setSbFeedback({
          type: "success",
          text: "Sesi Supabase sudah aktif dan terhubung. Sinkronisasi otomatis berjalan.",
        });
      } else {
        setSbFeedback({
          type: "info",
          text: "Sesi belum terdeteksi. Klik tautan login terbaru di email Anda terlebih dahulu, lalu tekan Cek Sesi lagi.",
        });
      }
    } finally {
      setSbAuthBusy(false);
    }
  };

  const handleGoogleSupabaseSignIn = async () => {
    setSbAuthBusy(true);
    setSbFeedback(null);
    try {
      const res = await signInSupabaseWithGoogle();
      if (!res.ok) {
        setSbFeedback({
          type: "error",
          text:
            res.error ||
            "Google Login belum aktif di Supabase. Aktifkan di Authentication → Providers atau gunakan masuk lewat email.",
          ...(res.providerDisabled
            ? {
                actionUrl: SUPABASE_DASHBOARD_PROVIDERS_URL,
                actionLabel: "Buka Pengaturan Provider Supabase",
              }
            : {}),
        });
      }
    } finally {
      setSbAuthBusy(false);
    }
  };

  const handleManualSupabaseSync = async () => {
    if (!onSyncAllToSupabase) return;
    setSbSyncBusy(true);
    setSbFeedback(null);
    try {
      await onSyncAllToSupabase();
    } catch (err) {
      setSbFeedback({
        type: "error",
        text:
          err instanceof Error && err.message
            ? err.message
            : "Sinkronisasi Supabase gagal dijalankan. Periksa koneksi lalu coba ulang.",
      });
    } finally {
      setSbSyncBusy(false);
    }
  };

  const handleDisconnectSupabase = async () => {
    setSbAuthBusy(true);
    setSbFeedback(null);
    try {
      await signOutSupabaseSession();
      setSbFeedback({
        type: "info",
        text: "Sesi Supabase diputuskan. Data tetap aman di perangkat dan Neon Console.",
      });
    } finally {
      setSbAuthBusy(false);
    }
  };

  const isQuotaExceeded = firestoreHealth?.status === "quota_exceeded";
  const largestRatioPct = storageFootprint.largestKey
    ? Math.min(100, Math.round(storageFootprint.largestKey.ratioOfDocLimit * 100))
    : 0;
  const activeProviderLabel = formatProviderLabel(backupDbStatus.provider);

  const renderDateStatusText = (row: DateRowStatusSummary) => {
    if (row.status === "pending_update") {
      return (
        <span className="inline-flex items-center gap-1.5 text-amber-800 font-semibold">
          <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
          <span>Perlu Update</span>
        </span>
      );
    }
    if (row.status === "backup_saved") {
      return (
        <span className="inline-flex items-center gap-1.5 text-teal-800 font-semibold">
          <span className="w-2 h-2 rounded-full bg-teal-600 shrink-0" />
          <span>Tersimpan Cadangan</span>
        </span>
      );
    }
    if (row.status === "primary_synced") {
      return (
        <span className="inline-flex items-center gap-1.5 text-emerald-800 font-semibold">
          <span className="w-2 h-2 rounded-full bg-emerald-600 shrink-0" />
          <span>Tersimpan Utama</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-slate-500 font-medium">
        <span className="w-2 h-2 rounded-full bg-slate-300 shrink-0" />
        <span>Belum Diisi</span>
      </span>
    );
  };

  // =========================================================================
  // EMBEDDED PANEL (Directly below NILAI GIZI & FOOD COST SPPG)
  // =========================================================================
  if (variant === "embedded") {
    const activeStatus = activeDateRow?.status || "empty";
    const activeClock = formatClockTime(
      activeDateRow?.lastPrimarySavedMs ||
        activeDateRow?.lastBackupSavedMs ||
        commitState?.lastSavedAtIso ||
        serverBackupUpdatedAtMs
    );

    return (
      <section
        id="foodcost-database-sync-panel"
        className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden no-print"
      >
        {/* Compact 1-Row Status & Action Strip */}
        <div className="px-4 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-slate-50/70">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-teal-600 text-white flex items-center justify-center shrink-0">
              <Database className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-extrabold text-slate-900">
                  Penyimpanan &amp; Update Data Per Tanggal
                </span>
                <span className="text-[11px] font-semibold text-slate-600 tabular-nums">
                  H-{selectedDay}
                  {activeDateKey ? ` (${formattedActiveDate || activeDateKey})` : ""}
                </span>
                <span className="text-slate-300">·</span>
                <span className="text-[11px]">
                  {isDemoUser ? (
                    <span className="text-slate-600 font-semibold">Mode Demo Lokal</span>
                  ) : activeStatus === "pending_update" ? (
                    <span className="text-amber-700 font-bold">Ada Perubahan Belum Terkirim</span>
                  ) : isQuotaExceeded || activeStatus === "backup_saved" ? (
                    <span className="text-teal-700 font-bold tabular-nums">
                      Aman di Cadangan ({activeProviderLabel}) · {activeClock}
                    </span>
                  ) : (
                    <span className="text-emerald-700 font-bold tabular-nums">
                      Tersimpan Permanen · {activeClock}
                    </span>
                  )}
                </span>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500 tabular-nums">
                <span>
                  Terisi: <strong className="text-slate-700">{dateStats.filledCount}/{dateStats.total}</strong> tgl
                </span>
                {dateStats.pendingCount > 0 && (
                  <span className="text-amber-700 font-semibold">
                    {dateStats.pendingCount} tgl menunggu update
                  </span>
                )}
                <span>
                  Partisi Terbesar:{" "}
                  <strong
                    className={
                      largestRatioPct >= 75
                        ? "text-amber-700"
                        : "text-slate-700"
                    }
                  >
                    {storageFootprint.largestKey
                      ? `${storageFootprint.largestKey.kb.toFixed(0)} KB (${largestRatioPct}% batas 900 KB · ${storageFootprint.partitionSummary?.totalPartitions || storageFootprint.keys.length} partisi)`
                      : "0 KB"}
                  </strong>
                </span>
                <span>
                  Penyimpanan:{" "}
                  <strong className="text-slate-700">Neon &amp; Supabase</strong>
                </span>
                {supabaseSyncState && !isDemoUser && (() => {
                  const meta = getSupabaseBadgeMeta(supabaseSyncState);
                  return (
                    <span>
                      Supabase: <strong className={meta.textClass}>{meta.shortLabel}</strong>
                    </span>
                  );
                })()}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={isDemoUser || isSyncing || syncingDateKey !== null}
              onClick={() => void handleTriggerDateSync(activeDateKey || undefined)}
              className="px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
              title="Simpan dan perbarui data tanggal yang sedang dibuka ke database utama & cadangan"
            >
              {syncingDateKey && syncingDateKey === (activeDateKey || "all") ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <Save className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>Update Tanggal Ini</span>
            </button>

            <button
              type="button"
              disabled={isDemoUser || isSyncing || syncingDateKey !== null}
              onClick={() => void onSyncAllDatesNow()}
              className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
              title="Perbarui seluruh tanggal pada periode aktif sekaligus"
            >
              <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isSyncing ? "animate-spin text-teal-600" : "text-slate-600"}`} />
              <span>Update Semua</span>
            </button>

            <button
              type="button"
              onClick={() => setIsEmbeddedExpanded((v) => !v)}
              className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
            >
              <span>{isEmbeddedExpanded ? "Tutup Riwayat" : "Riwayat & Kapasitas"}</span>
              {isEmbeddedExpanded ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>

            {onOpenFullDatabaseSetup && (
              <button
                type="button"
                onClick={onOpenFullDatabaseSetup}
                className="px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
              >
                <Sliders className="w-3.5 h-3.5 shrink-0" />
                <span>Setup Database</span>
              </button>
            )}
          </div>
        </div>

        {localFeedback && (
          <div
            className={`px-4 py-2 border-t text-xs font-medium flex items-center justify-between gap-2 ${
              localFeedback.type === "success"
                ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                : localFeedback.type === "error"
                ? "bg-rose-50 border-rose-200 text-rose-900"
                : "bg-amber-50 border-amber-200 text-amber-900"
            }`}
          >
            <span>{localFeedback.text}</span>
            <button
              type="button"
              onClick={() => setLocalFeedback(null)}
              className="text-[11px] font-bold hover:underline cursor-pointer"
            >
              Tutup
            </button>
          </div>
        )}

        {/* Expandable Per-Date Matrix + Capacity Gauge */}
        {isEmbeddedExpanded && (
          <div className="p-4 border-t border-slate-200 space-y-4 bg-white">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Left: Capacity Anti-Limit Bar */}
              <div className="lg:col-span-4 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                    Kapasitas Partisi Anti-Limit
                  </span>
                  <span className="text-xs font-bold text-slate-900 tabular-nums">
                    {storageFootprint.partitionSummary?.totalPartitions || 0} partisi · {storageFootprint.totalKb.toFixed(0)} KB
                  </span>
                </div>

                <div>
                  <div className="flex items-center justify-between text-[11px] text-slate-600 mb-1 tabular-nums">
                    <span className="truncate">
                      {storageFootprint.largestKey?.label || "Partisi Terbesar"}
                    </span>
                    <span className="font-bold text-slate-900 shrink-0">
                      {storageFootprint.largestKey ? `${storageFootprint.largestKey.kb.toFixed(0)} KB` : "0 KB"} ({largestRatioPct}%)
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        largestRatioPct >= 85
                          ? "bg-rose-600"
                          : largestRatioPct >= 65
                          ? "bg-amber-500"
                          : "bg-teal-600"
                      }`}
                      style={{ width: `${largestRatioPct}%` }}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {onOptimizeStorage && (
                    <button
                      type="button"
                      disabled={optimizing}
                      onClick={() => void handleTriggerOptimize()}
                      className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      {optimizing ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Minimize2 className="w-3 h-3 text-teal-600" />
                      )}
                      <span>Optimasi Arsip</span>
                    </button>
                  )}
                  {onDownloadLocalBackup && (
                    <button
                      type="button"
                      onClick={onDownloadLocalBackup}
                      className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Download className="w-3 h-3 text-slate-600" />
                      <span>Unduh JSON</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Right: Compact Per-Date Change Grid */}
              <div className="lg:col-span-8 rounded-xl border border-slate-200 overflow-hidden">
                <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                    Status Perubahan Setiap Tanggal ({dateRows.length} Hari)
                  </span>
                  <span className="text-[11px] text-slate-500 tabular-nums">
                    Klik tanggal untuk pindah atau perbarui langsung
                  </span>
                </div>
                <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
                  {dateRows.map((row) => {
                    const isCurrent = row.dayNumber === selectedDay;
                    const rowBusy = syncingDateKey === row.dateKey;
                    return (
                      <div
                        key={row.dateKey}
                        className={`px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs ${
                          isCurrent ? "bg-teal-50/50" : "hover:bg-slate-50/80"
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <button
                            type="button"
                            onClick={() => onSelectDay?.(row.dayNumber)}
                            className={`px-2 py-0.5 rounded-md text-[11px] font-extrabold tabular-nums cursor-pointer ${
                              isCurrent
                                ? "bg-teal-600 text-white"
                                : "bg-slate-100 hover:bg-slate-200 text-slate-800"
                            }`}
                          >
                            H-{row.dayNumber}
                          </button>
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 truncate tabular-nums">
                              {row.formattedDate}
                            </div>
                            <div className="text-[10px] text-slate-500 truncate">
                              {row.sections.length > 0
                                ? row.sections.join(" · ")
                                : "Belum ada input"}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                          <div className="text-[11px]">{renderDateStatusText(row)}</div>
                          <span className="text-[11px] text-slate-500 tabular-nums hidden sm:inline">
                            {formatClockTime(
                              row.lastModifiedMs || row.lastPrimarySavedMs || row.lastBackupSavedMs
                            )}
                          </span>
                          <button
                            type="button"
                            disabled={isDemoUser || isSyncing || syncingDateKey !== null}
                            onClick={() => void handleTriggerDateSync(row.dateKey)}
                            className="px-2.5 py-1 rounded-lg bg-white hover:bg-teal-50 border border-slate-200 hover:border-teal-300 text-slate-700 hover:text-teal-800 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            {rowBusy ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <RefreshCw className="w-3 h-3" />
                            )}
                            <span>Update</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}
      </section>
    );
  }

  // =========================================================================
  // COMMAND CENTER VIEW (Dedicated "Setup Database" Tab)
  // =========================================================================
  return (
    <div id="database-command-center" className="space-y-6 pb-8">
      {/* Header Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-teal-600 text-white flex items-center justify-center shrink-0 shadow-xs">
            <HardDrive className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-black text-slate-900 tracking-tight">
              Pusat Penyimpanan · Neon Console &amp; Supabase
            </h2>
            <p className="text-xs text-slate-600 mt-0.5 max-w-2xl">
              Seluruh data operasional disimpan otomatis pada 2 penyimpanan utama: <strong>Neon Console (PostgreSQL)</strong> dan <strong>Supabase (PostgreSQL &amp; Realtime)</strong>.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onDownloadLocalBackup && (
            <button
              type="button"
              onClick={onDownloadLocalBackup}
              className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-slate-600" />
              <span>Unduh Snapshot JSON</span>
            </button>
          )}
          {onRecoverAndSyncBackup && (
            <button
              type="button"
              disabled={isDemoUser || isSyncing}
              onClick={() => void onRecoverAndSyncBackup()}
              className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition whitespace-nowrap"
            >
              <Layers className="w-3.5 h-3.5 text-indigo-600" />
              <span>Gabung Cadangan Lokal</span>
            </button>
          )}
          <button
            type="button"
            disabled={isDemoUser || isSyncing || syncingDateKey !== null}
            onClick={() => void onSyncAllDatesNow()}
            className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-xs transition whitespace-nowrap"
          >
            {isSyncing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Save className="w-3.5 h-3.5" />
            )}
            <span>Update Semua Tanggal</span>
          </button>
        </div>
      </div>

      {localFeedback && (
        <div
          className={`rounded-2xl px-4 py-3 text-xs font-semibold flex items-center justify-between gap-3 border ${
            localFeedback.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-900"
              : localFeedback.type === "error"
              ? "bg-rose-50 border-rose-200 text-rose-900"
              : "bg-amber-50 border-amber-200 text-amber-900"
          }`}
        >
          <div className="flex items-center gap-2">
            {localFeedback.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{localFeedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setLocalFeedback(null)}
            className="text-xs font-bold hover:underline cursor-pointer shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      {/* 2 Primary Cloud Storage Backends: Neon Console & Supabase */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        <div
          className={`rounded-2xl border p-4 space-y-1.5 ${
            backupDbStatus.neonServerConfigured
              ? backupDbStatus.lastNeonMirrorOk === false
                ? "bg-amber-50/70 border-amber-300"
                : "bg-emerald-50/60 border-emerald-200"
              : "bg-white border-slate-200"
          }`}
        >
          <div className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-700">
            Penyimpanan 1 · Neon Console (PostgreSQL)
          </div>
          <div className="text-sm font-black text-slate-900 flex items-center gap-1.5">
            {backupDbStatus.neonServerConfigured ? (
              backupDbStatus.lastNeonMirrorOk === false ? (
                <>
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span className="text-amber-900">Perlu Cek Koneksi</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Sinkron Otomatis Aktif</span>
                </>
              )
            ) : (
              <span>Menunggu DATABASE_URL</span>
            )}
          </div>
          <p className="text-[11px] text-slate-600 leading-relaxed tabular-nums">
            Proyek: <strong className="font-mono text-slate-800">morning-sea-40284138</strong> · Sinkron terakhir:{" "}
            <strong>{formatClockTime(backupDbStatus.lastNeonMirrorAtIso)}</strong>
          </p>
        </div>

        <div
          className={`rounded-2xl border p-4 space-y-1.5 ${
            supabaseSyncState?.userId ||
            (supabaseSyncState?.serverFailoverConfigured &&
              supabaseSyncState.serverFailoverLastOk !== false)
              ? "bg-emerald-50/60 border-emerald-200"
              : "bg-white border-slate-200"
          }`}
        >
          <div className="text-[10px] font-extrabold uppercase tracking-wider text-teal-700">
            Penyimpanan 2 · Supabase (PostgreSQL &amp; Realtime)
          </div>
          <div className="text-sm font-black text-slate-900 flex items-center gap-1.5">
            {supabaseSyncState?.userId ||
            (supabaseSyncState?.serverFailoverConfigured &&
              supabaseSyncState.serverFailoverLastOk !== false) ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>
                  {supabaseSyncState.userId ? "Sesi & Sinkron Aktif" : "Server Auto-Sync Aktif"}
                </span>
              </>
            ) : (
              <span>Perlu Sesi / Service Key</span>
            )}
          </div>
          <p className="text-[11px] text-slate-600 leading-relaxed tabular-nums">
            Proyek: <strong className="font-mono text-slate-800">{supabaseSyncState?.projectRef || "zxrstgpiwkqsajkxdgun"}</strong> · Terakhir:{" "}
            <strong>
              {formatClockTime(
                supabaseSyncState?.lastSyncedAtIso ||
                  supabaseSyncState?.serverFailoverLastAtIso
              )}
            </strong>
          </p>
        </div>
      </div>

      {/* Neon PostgreSQL Integration Card (morning-sea-40284138) */}
      {!isDemoUser && (
        <NeonSetupCard
          isAdminUser={isAdminUser}
          onSyncAllToNeon={onSyncAllToNeon}
        />
      )}

      {/* Supabase Auto-Sync (MBG PROJEK) Mirror Card */}
      {!isDemoUser && supabaseSyncState && (
        <div className="bg-white rounded-2xl border border-emerald-200 shadow-2xs p-4 sm:p-5 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <Database className="w-5 h-5" />
              </div>
              <div className="space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-black text-slate-900">
                    Supabase Auto-Sync · MBG PROJEK
                  </h3>
                  {(() => {
                    const meta = getSupabaseBadgeMeta(supabaseSyncState);
                    return (
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wide ${meta.badgeClass}`}
                      >
                        {meta.label}
                      </span>
                    );
                  })()}
                </div>
                <p className="text-xs text-slate-600 leading-relaxed tabular-nums">
                  Project: <strong className="font-mono text-slate-800">{supabaseSyncState.projectRef}</strong>{" "}
                  · Partisi tersinkron: <strong className="text-slate-900">{supabaseSyncState.syncedPartitionCount}</strong>
                  {supabaseSyncState.pendingPartitionCount > 0
                    ? ` · Antrean: ${supabaseSyncState.pendingPartitionCount}`
                    : ""}
                  {supabaseSyncState.lastSyncedAtIso
                    ? ` · Terakhir: ${formatClockTime(supabaseSyncState.lastSyncedAtIso)}`
                    : ""}
                  {" · "}Server Auto-Sync:{" "}
                  <strong
                    className={
                      supabaseSyncState.serverFailoverConfigured
                        ? supabaseSyncState.serverFailoverLastOk === false
                          ? "text-rose-700"
                          : "text-teal-700"
                        : "text-amber-700"
                    }
                  >
                    {supabaseSyncState.serverFailoverConfigured
                      ? supabaseSyncState.serverFailoverLastOk === true
                        ? `Aktif (${formatClockTime(supabaseSyncState.serverFailoverLastAtIso)})`
                        : supabaseSyncState.serverFailoverLastOk === false
                        ? "Perlu Cek"
                        : "Siaga Otomatis"
                      : "Belum Aktif"}
                  </strong>
                  {" · "}Realtime:{" "}
                  <strong className={supabaseSyncState.realtimeConnected ? "text-emerald-700" : "text-slate-500"}>
                    {supabaseSyncState.realtimeConnected ? "Aktif" : "Nonaktif"}
                  </strong>
                </p>
              </div>
            </div>

            {supabaseSyncState.userId && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <span className="text-xs font-semibold text-slate-700 bg-slate-100 px-2.5 py-1.5 rounded-lg">
                  {supabaseSyncState.email || "Akun Supabase Aktif"}
                </span>
                {onSyncAllToSupabase && (
                  <button
                    type="button"
                    disabled={sbSyncBusy || supabaseSyncState.phase === "syncing"}
                    onClick={() => void handleManualSupabaseSync()}
                    className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${
                        sbSyncBusy || supabaseSyncState.phase === "syncing" ? "animate-spin" : ""
                      }`}
                    />
                    <span>Sinkronkan Semua ke Supabase</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={sbAuthBusy}
                  onClick={() => void handleDisconnectSupabase()}
                  className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  Putuskan Sesi
                </button>
              </div>
            )}
          </div>

          {!supabaseSyncState.userId && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 space-y-3">
              <div className="text-xs text-amber-950 leading-relaxed space-y-1.5">
                <div>
                  <strong>Dua Jalur Koneksi Otomatis Supabase:</strong>
                </div>
                <div>
                  1. <strong>Sinkron Server Otomatis (Direkomendasikan — tanpa login ulang):</strong>{" "}
                  {supabaseSyncState.serverFailoverConfigured ? (
                    <span className="text-teal-800 font-bold">
                      Aktif! Setiap penyimpanan otomatis dikirim ke Supabase lewat server terverifikasi.
                    </span>
                  ) : (
                    <span>
                      Tambahkan kunci rahasia <code className="px-1 py-0.5 rounded bg-amber-100 text-amber-950">SUPABASE_SERVICE_ROLE_KEY</code> pada <strong>Settings → Secrets</strong> server AI Studio (atau Environment Variables Vercel) agar setiap data otomatis tersimpan ke Supabase tanpa perlu OTP.
                    </span>
                  )}
                </div>
                <div>
                  2. <strong>Sesi Browser Otomatis (Google Login / Email OTP):</strong> Aplikasi otomatis menukar token Google Login ke sesi Supabase begitu provider Google diaktifkan di dashboard Supabase (<em>Authentication → Providers → Google</em>), atau hubungkan manual satu kali di bawah ini.
                </div>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <input
                  type="email"
                  value={sbEmail}
                  onChange={(e) => {
                    setSbEmail(e.target.value);
                    if (sbFeedback?.type === "error") setSbFeedback(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !sbOtpSent && sbEmail.trim() && !sbAuthBusy) {
                      e.preventDefault();
                      void handleSendSupabaseOtp();
                    }
                  }}
                  placeholder="Email akun Supabase (mis. nama@email.com)"
                  className="flex-1 px-3 py-2 rounded-xl border border-amber-300 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                {!sbOtpSent ? (
                  <button
                    type="button"
                    disabled={sbAuthBusy || !sbEmail.trim()}
                    onClick={() => void handleSendSupabaseOtp()}
                    className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    {sbAuthBusy ? "Mengirim..." : "Kirim Tautan / Kode"}
                  </button>
                ) : (
                  <>
                    <input
                      type="text"
                      inputMode="text"
                      value={sbOtpToken}
                      onChange={(e) => {
                        setSbOtpToken(e.target.value);
                        if (sbFeedback?.type === "error") setSbFeedback(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && sbOtpToken.trim() && !sbAuthBusy) {
                          e.preventDefault();
                          void handleVerifySupabaseOtp();
                        }
                      }}
                      placeholder="Kode / tempel tautan"
                      title="Opsional jika Anda langsung mengklik tautan login di email"
                      className="w-full sm:w-44 px-3 py-2 rounded-xl border border-amber-300 bg-white text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                    <button
                      type="button"
                      disabled={sbAuthBusy || !sbOtpToken.trim()}
                      onClick={() => void handleVerifySupabaseOtp()}
                      className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    >
                      {sbAuthBusy ? "Verifikasi..." : "Verifikasi"}
                    </button>
                    <button
                      type="button"
                      disabled={sbAuthBusy}
                      onClick={() => void handleCheckSupabaseSession()}
                      className="px-2.5 py-2 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-300 text-sky-800 text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      Cek Sesi
                    </button>
                    <button
                      type="button"
                      disabled={sbAuthBusy}
                      onClick={() => void handleSendSupabaseOtp()}
                      className="px-2.5 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      Kirim Ulang
                    </button>
                  </>
                )}
                <button
                  type="button"
                  disabled={sbAuthBusy}
                  onClick={() => void handleGoogleSupabaseSignIn()}
                  className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-xs font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  Masuk Google (Supabase)
                </button>
              </div>
              <p className="text-[11px] text-amber-900/80 leading-relaxed">
                <strong>Catatan:</strong> Tidak wajib mengisi kode jika email yang masuk berisi <strong>tautan login (Magic Link)</strong> — cukup klik tautan tersebut (lalu tekan <strong>Cek Sesi</strong> bila dibuka di tab lain). Untuk selalu menerima kode angka 6 digit, buka dashboard Supabase → <em>Authentication → Email Templates → Magic Link</em> dan tambahkan <code className="px-1 py-0.5 rounded bg-amber-100 text-amber-950">{"{{ .Token }}"}</code>.
              </p>
            </div>
          )}

          {(() => {
            const failoverErrorMsg =
              supabaseSyncState.serverFailoverConfigured &&
              supabaseSyncState.serverFailoverLastOk === false
                ? supabaseSyncState.serverFailoverLastError ||
                  "Failover server ke Supabase mengalami kendala sementara."
                : null;
            const showSyncLastError =
              Boolean(supabaseSyncState.lastError) &&
              supabaseSyncState.phase !== "synced" &&
              (Boolean(supabaseSyncState.userId) ||
                supabaseSyncState.phase === "offline" ||
                !supabaseSyncState.serverFailoverConfigured ||
                supabaseSyncState.serverFailoverLastOk === false);
            const activeText =
              sbFeedback?.text ||
              failoverErrorMsg ||
              (showSyncLastError ? supabaseSyncState.lastError : null);
            if (!activeText) return null;

            const isErrorTone =
              sbFeedback?.type === "error" ||
              (!sbFeedback &&
                (Boolean(failoverErrorMsg) ||
                  supabaseSyncState.phase === "error" ||
                  supabaseSyncState.phase === "needs_auth"));
            const isSuccessTone = sbFeedback?.type === "success";
            const isOfflineTone =
              !sbFeedback && !failoverErrorMsg && supabaseSyncState.phase === "offline";

            return (
              <div
                className={`rounded-xl px-3.5 py-2.5 text-xs font-medium border flex flex-wrap items-start justify-between gap-2 ${
                  isSuccessTone
                    ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                    : isErrorTone
                    ? "bg-rose-50 border-rose-200 text-rose-900"
                    : isOfflineTone
                    ? "bg-slate-100 border-slate-300 text-slate-800"
                    : "bg-slate-50 border-slate-200 text-slate-700"
                }`}
              >
                <div className="flex items-start gap-2 min-w-0 flex-1">
                  {isSuccessTone ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : isErrorTone ? (
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  ) : null}
                  <span className="leading-relaxed break-words">{activeText}</span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                  {(sbFeedback?.actionUrl ||
                    (!sbFeedback && supabaseSyncState.lastOAuthCallbackError)) && (
                    <a
                      href={sbFeedback?.actionUrl || SUPABASE_DASHBOARD_PROVIDERS_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2.5 py-1 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <span>
                        {sbFeedback?.actionLabel || "Buka Pengaturan Google Supabase"}
                      </span>
                      <ArrowUpRight className="w-3 h-3" />
                    </a>
                  )}
                  {!sbFeedback && supabaseSyncState.lastOAuthCallbackError && (
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard
                          ?.writeText(SUPABASE_CALLBACK_URL)
                          .then(() => {
                            setCopiedCallbackUri(true);
                            window.setTimeout(() => setCopiedCallbackUri(false), 2000);
                          })
                          .catch(() => undefined);
                      }}
                      title={SUPABASE_CALLBACK_URL}
                      className="px-2.5 py-1 rounded-lg bg-white hover:bg-rose-50 border border-rose-300 text-rose-800 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      {copiedCallbackUri ? (
                        <Check className="w-3 h-3 text-emerald-600" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>
                        {copiedCallbackUri ? "Callback Tersalin" : "Salin Callback URI"}
                      </span>
                    </button>
                  )}
                  {!isSuccessTone &&
                    onSyncAllToSupabase &&
                    supabaseSyncState.userId &&
                    supabaseSyncState.phase !== "syncing" && (
                      <button
                        type="button"
                        disabled={sbSyncBusy}
                        onClick={() => void handleManualSupabaseSync()}
                        className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3 h-3 ${sbSyncBusy ? "animate-spin" : ""}`} />
                        <span>Coba Ulang</span>
                      </button>
                    )}
                  {(sbFeedback || supabaseSyncState.lastOAuthCallbackError) && (
                    <button
                      type="button"
                      onClick={() => {
                        setSbFeedback(null);
                        clearSupabaseOAuthCallbackError();
                      }}
                      className="px-2 py-1 rounded-lg hover:bg-black/5 text-[11px] font-semibold cursor-pointer"
                    >
                      Tutup
                    </button>
                  )}
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* Main Split: Per-Date Update Matrix (Left 7 cols) + Quota Capacity Analyzer (Right 5 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Per-Date Change & Sync Matrix */}
        <div className="xl:col-span-7 bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden flex flex-col">
          <div className="p-4 border-b border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  Matriks Perubahan &amp; Update Per Tanggal
                </h3>
                <p className="text-[11px] text-slate-500 tabular-nums">
                  {dateStats.filledCount} tanggal terisi · {dateStats.pendingCount} perlu update ·{" "}
                  {dateStats.backupCount} tersimpan di cadangan
                </p>
              </div>
              <div className="relative w-full sm:w-52">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={dateSearch}
                  onChange={(e) => setDateSearch(e.target.value)}
                  placeholder="Cari hari / tanggal..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-900 focus:outline-none focus:bg-white focus:ring-2 focus:ring-teal-500"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: "all" as const, label: `Semua (${dateRows.length})` },
                { id: "pending" as const, label: `Perlu Update (${dateStats.pendingCount})` },
                { id: "filled" as const, label: `Terisi (${dateStats.filledCount})` },
                { id: "backup" as const, label: `Di Cadangan (${dateStats.backupCount})` },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setDateFilter(f.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer tabular-nums ${
                    dateFilter === f.id
                      ? "bg-slate-900 text-white"
                      : "bg-slate-100 hover:bg-slate-200 text-slate-700"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto max-h-[440px] overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 sticky top-0 z-10 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="py-2.5 px-3.5">Tanggal</th>
                  <th className="py-2.5 px-3">Modul Terisi</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 text-right">Ukuran</th>
                  <th className="py-2.5 px-3.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredDateRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-xs text-slate-500">
                      Tidak ada tanggal yang cocok dengan filter saat ini.
                    </td>
                  </tr>
                ) : (
                  filteredDateRows.map((row) => {
                    const rowBusy = syncingDateKey === row.dateKey;
                    const kb = (row.estimatedBytes / 1024).toFixed(1);
                    return (
                      <tr key={row.dateKey} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3.5 whitespace-nowrap">
                          <div className="font-bold text-slate-900 tabular-nums">
                            H-{row.dayNumber} · {row.formattedDate}
                          </div>
                          <div className="text-[10px] text-slate-500 tabular-nums">
                            Diubah:{" "}
                            {formatClockTime(
                              row.lastModifiedMs || row.lastPrimarySavedMs || row.lastBackupSavedMs
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-[11px] text-slate-700">
                          {row.sections.length > 0 ? row.sections.join(", ") : "—"}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap text-[11px]">
                          {renderDateStatusText(row)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-[11px] text-slate-600 tabular-nums whitespace-nowrap">
                          {kb} KB
                        </td>
                        <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {onNavigateToFoodCostDay && (
                              <button
                                type="button"
                                onClick={() => onNavigateToFoodCostDay(row.dayNumber)}
                                className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                                title={`Buka H-${row.dayNumber} di Nilai Gizi & Food Cost`}
                              >
                                <span>Buka</span>
                                <ArrowUpRight className="w-3 h-3" />
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={isDemoUser || isSyncing || syncingDateKey !== null}
                              onClick={() => void handleTriggerDateSync(row.dateKey)}
                              className="px-2.5 py-1 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                            >
                              {rowBusy ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <RefreshCw className="w-3 h-3" />
                              )}
                              <span>Update</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Capacity & Anti-Limit Storage Analyzer */}
        <div className="xl:col-span-5 bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 sm:p-5 flex flex-col justify-between gap-4">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  Analisis Kapasitas Partisi Panel &amp; Tanggal
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Penyimpanan dipecah menjadi{" "}
                  <strong className="text-slate-700">
                    {storageFootprint.partitionSummary?.totalPartitions || storageFootprint.keys.length} dokumen terpisah
                  </strong>{" "}
                  per panel fitur dan per tanggal (maks{" "}
                  <strong className="text-slate-700">
                    {(storageFootprint.partitionSummary?.maxPartitionKb ?? storageFootprint.largestKey?.kb ?? 0).toFixed(1)} KB
                  </strong>{" "}
                  dari batas 900 KB/dokumen).
                </p>
              </div>
              <div className="text-right shrink-0 tabular-nums">
                <div className="text-base font-black text-slate-900">
                  {storageFootprint.totalKb.toFixed(0)} KB
                </div>
                <div className="text-[10px] text-slate-500">
                  ({storageFootprint.totalMb.toFixed(2)} MB total)
                </div>
              </div>
            </div>

            {storageFootprint.heaviestKeysNearLimitCount > 0 && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  {storageFootprint.heaviestKeysNearLimitCount} partisi mendekati ambang{" "}
                  <strong>{backupDbStatus.payloadWarnKb || 700} KB</strong>. Jalankan{" "}
                  <strong>Optimasi Arsip</strong> untuk memadatkan riwayat duplikat tanpa menghapus input harian.
                </span>
              </div>
            )}

            <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
              {storageFootprint.keys.slice(0, 9).map((item) => {
                const pct = Math.min(100, Math.round(item.ratioOfDocLimit * 100));
                const maxPartKb = item.maxPartKb ?? item.kb;
                return (
                  <div key={item.key} className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] gap-2 tabular-nums">
                      <span className="font-semibold text-slate-700 truncate">
                        {item.label}
                        {item.partitionCount ? (
                          <span className="text-[10px] font-normal text-slate-500 ml-1">
                            ({item.partitionCount} file{item.datePartitionCount ? ` · ${item.datePartitionCount} tgl` : ""})
                          </span>
                        ) : null}
                      </span>
                      <span
                        className={`font-bold shrink-0 ${
                          item.nearLimit ? "text-amber-700" : "text-slate-900"
                        }`}
                        title={`Total panel ${item.kb.toFixed(1)} KB · Partisi terberat ${maxPartKb.toFixed(1)} KB`}
                      >
                        {item.kb.toFixed(1)} KB · maks {maxPartKb.toFixed(1)} KB ({pct}%)
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          pct >= 85
                            ? "bg-rose-600"
                            : item.nearLimit
                            ? "bg-amber-500"
                            : "bg-teal-600"
                        }`}
                        style={{ width: `${Math.max(2, pct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-slate-500 tabular-nums">
              Ambang peringatan: {backupDbStatus.payloadWarnKb || 700} KB/dokumen
            </span>
            {onOptimizeStorage && (
              <button
                type="button"
                disabled={optimizing}
                onClick={() => void handleTriggerOptimize()}
                className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {optimizing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Minimize2 className="w-3.5 h-3.5" />
                )}
                <span>Optimasi Arsip &amp; Hemat Kuota</span>
              </button>
            )}
          </div>
        </div>
      </div>

    </div>
  );
}
