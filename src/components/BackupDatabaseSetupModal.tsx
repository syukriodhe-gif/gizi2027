import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Database,
  GitBranch,
  Loader2,
  RefreshCw,
  Server,
  ShieldCheck,
  UploadCloud,
  X,
} from "lucide-react";
import {
  FirestoreHealthState,
  getActiveFirebaseIdToken,
  resetFirestoreQuotaCooldown,
  subscribeFirestoreHealth,
  testFirestoreConnection,
} from "../lib/firebase.ts";
import { GithubAutoSetupCard } from "./GithubAutoSetupCard";

export type BackupDbProvider = "server_vault" | "github";

export interface BackupDbConfigPayload {
  provider: BackupDbProvider;
  autoFailoverOnQuota: boolean;
  autoBackfillPrimary: boolean;
  alwaysMirrorOnWrite?: boolean;
  payloadWarnKb?: number;
  githubRepo?: string;
  githubBranch?: string;
  githubPath?: string;
  hasGithubToken?: boolean;
  externalConfigured: boolean;
  updatedAt?: string;
  updatedBy?: string;
  lastBackupFailoverAtIso?: string | null;
  lastExternalMirrorAtIso?: string | null;
  lastExternalMirrorOk?: boolean | null;
  lastExternalMirrorError?: string | null;
  serverBackupCount?: number;
}

export interface GithubAccessibleRepoSummary {
  fullName: string;
  defaultBranch: string;
  private: boolean;
  canPush: boolean;
}

export const normalizeGithubRepoInput = (raw: string): string => {
  const cleaned = String(raw || "")
    .trim()
    .replace(/\s*\/\s*/g, "/")
    .replace(/^https?:\/\/(www\.)?github\.com\//i, "")
    .replace(/^(www\.)?github\.com\//i, "")
    .replace(/^git@github\.com:/i, "")
    .replace(/[?#].*$/, "")
    .replace(/\.git$/i, "")
    .replace(/^\/+|\/+$/g, "");
  if (!cleaned) return "";
  const parts = cleaned.split("/").map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]}/${parts[1]}`;
  }
  return cleaned;
};

export interface BackupDatabaseSetupModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfigSaved?: () => void;
  onRetryPrimarySync?: () => Promise<void> | void;
  onToast?: (type: "success" | "error" | "info", text: string) => void;
}


export const GITHUB_BACKUP_WORKFLOW_YAML = `# Simpan sebagai .github/workflows/sispermbg-auto-backup.yml di repositori GitHub Anda
# Opsional: arsip snapshot harian otomatis atau trigger manual saat inspeksi cadangan
name: SISPERMBG Auto Backup Snapshot

on:
  schedule:
    - cron: "0 17 * * *" # 00:00 WIB setiap hari
  workflow_dispatch:

permissions:
  contents: read

jobs:
  verify-snapshots:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4
      - name: Ringkasan file snapshot cadangan
        run: |
          if [ -d "backups/sispermbg/users" ]; then
            echo "Total akun tersimpan: $(ls -1 backups/sispermbg/users/*.json 2>/dev/null | wc -l)"
          else
            echo "Folder backups/sispermbg/users siap dibuat otomatis saat penulisan pertama."
          fi`;

export default function BackupDatabaseSetupModal({
  isOpen,
  onClose,
  onConfigSaved,
  onRetryPrimarySync,
  onToast,
}: BackupDatabaseSetupModalProps) {
  const [firestoreHealth, setFirestoreHealth] = useState<FirestoreHealthState | null>(null);
  const [loadingConfig, setLoadingConfig] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [testingConn, setTestingConn] = useState(false);
  const [migratingAll, setMigratingAll] = useState(false);
  const [retryingPrimary, setRetryingPrimary] = useState(false);

  const [provider, setProvider] = useState<BackupDbProvider>("server_vault");
  const [autoFailoverOnQuota, setAutoFailoverOnQuota] = useState(true);
  const [autoBackfillPrimary, setAutoBackfillPrimary] = useState(true);
  const [alwaysMirrorOnWrite, setAlwaysMirrorOnWrite] = useState(false);
  const [payloadWarnKb, setPayloadWarnKb] = useState(700);
  const [githubRepo, setGithubRepo] = useState("");
  const [githubBranch, setGithubBranch] = useState("main");
  const [githubPath, setGithubPath] = useState("backups/sispermbg");
  const [hasGithubToken, setHasGithubToken] = useState(false);
  const [detectedRepos, setDetectedRepos] = useState<GithubAccessibleRepoSummary[]>([]);
  const [loadingRepos, setLoadingRepos] = useState(false);

  const [serverBackupCount, setServerBackupCount] = useState(0);
  const [lastBackupFailoverAtIso, setLastBackupFailoverAtIso] = useState<string | null>(null);
  const [lastExternalMirrorAtIso, setLastExternalMirrorAtIso] = useState<string | null>(null);
  const [lastExternalMirrorOk, setLastExternalMirrorOk] = useState<boolean | null>(null);
  const [lastExternalMirrorError, setLastExternalMirrorError] = useState<string | null>(null);

  const [showGithubGuide, setShowGithubGuide] = useState(false);
  const [copiedCodeKind, setCopiedCodeKind] = useState<"gh" | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error" | "info";
    text: string;
  } | null>(null);

  useEffect(() => {
    const unsub = subscribeFirestoreHealth((state) => {
      setFirestoreHealth(state);
    });
    return unsub;
  }, []);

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
    setLastBackupFailoverAtIso(cfg.lastBackupFailoverAtIso || null);
    setLastExternalMirrorAtIso(cfg.lastExternalMirrorAtIso || null);
    setLastExternalMirrorOk(
      cfg.lastExternalMirrorOk !== undefined ? cfg.lastExternalMirrorOk : null
    );
    setLastExternalMirrorError(cfg.lastExternalMirrorError || null);
  }, []);

  const fetchConfig = useCallback(async () => {
    setLoadingConfig(true);
    setFeedback(null);
    try {
      const token = await getActiveFirebaseIdToken(false).catch(() => null);
      if (!token) {
        setFeedback({
          type: "error",
          text: "Sesi login Google Admin belum terdeteksi. Silakan muat ulang atau login ulang.",
        });
        return;
      }
      const res = await fetch("/api/backup-db/config", {
        method: "GET",
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok || !json?.config) {
        throw new Error(json?.error || `HTTP ${res.status}`);
      }
      applyServerConfig(json.config);
    } catch (err: any) {
      setFeedback({
        type: "error",
        text: err?.message || "Gagal memuat konfigurasi Database Cadangan.",
      });
    } finally {
      setLoadingConfig(false);
    }
  }, [applyServerConfig]);

  const fetchDetectedGithubRepos = useCallback(async (forceRefresh = false) => {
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
  }, []);

  useEffect(() => {
    if (isOpen) {
      void fetchConfig();
    }
  }, [isOpen, fetchConfig]);

  useEffect(() => {
    if (isOpen && provider === "github" && hasGithubToken && detectedRepos.length === 0) {
      void fetchDetectedGithubRepos(false);
    }
  }, [isOpen, provider, hasGithubToken, detectedRepos.length, fetchDetectedGithubRepos]);

  const handleCopyCode = async (kind: "gh", text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCodeKind(kind);
      setTimeout(() => setCopiedCodeKind((prev) => (prev === kind ? null : prev)), 2200);
    } catch {
      setFeedback({
        type: "info",
        text: "Tidak dapat menyalin otomatis; silakan blok dan salin teks skrip secara manual.",
      });
    }
  };

  const handleTestConnection = async () => {
    setTestingConn(true);
    setFeedback(null);
    const normalizedRepo = normalizeGithubRepoInput(githubRepo);
    if (normalizedRepo !== githubRepo) setGithubRepo(normalizedRepo);
    try {
      const token = await getActiveFirebaseIdToken(false).catch(() => null);
      if (!token) throw new Error("Token autentikasi tidak tersedia.");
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
      setFeedback({
        type: "success",
        text: json.message || "Koneksi database cadangan berhasil diverifikasi.",
      });
    } catch (err: any) {
      setFeedback({
        type: "error",
        text: err?.message || "Uji koneksi database cadangan gagal.",
      });
    } finally {
      setTestingConn(false);
    }
  };

  const handleSaveConfig = async () => {
    setSavingConfig(true);
    setFeedback(null);
    const normalizedRepo = normalizeGithubRepoInput(githubRepo);
    if (normalizedRepo !== githubRepo) setGithubRepo(normalizedRepo);
    try {
      const token = await getActiveFirebaseIdToken(false).catch(() => null);
      if (!token) throw new Error("Token autentikasi tidak tersedia.");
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
      setFeedback({
        type: "success",
        text: json.message || "Konfigurasi Database Cadangan Otomatis berhasil disimpan.",
      });
      onConfigSaved?.();
      onToast?.(
        "success",
        json.message || "Pengaturan Database Cadangan Otomatis berhasil diperbarui."
      );
    } catch (err: any) {
      setFeedback({
        type: "error",
        text: err?.message || "Gagal menyimpan konfigurasi.",
      });
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSyncAllToExternal = async () => {
    setMigratingAll(true);
    setFeedback(null);
    const normalizedRepo = normalizeGithubRepoInput(githubRepo);
    if (normalizedRepo !== githubRepo) setGithubRepo(normalizedRepo);
    try {
      const token = await getActiveFirebaseIdToken(false).catch(() => null);
      if (!token) throw new Error("Token autentikasi tidak tersedia.");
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
      onConfigSaved?.();
      if ((json.total || 0) === 0) {
        const emptyMsg =
          "Belum ada snapshot akun di Server Vault. Simpan/sinkronkan data harian terlebih dahulu agar snapshot tersedia untuk dimigrasikan.";
        setFeedback({ type: "info", text: emptyMsg });
        onToast?.("info", emptyMsg);
        return;
      }
      const summary = `Migrasi selesai: ${json.migratedCount || 0} dari ${json.total || 0} cadangan akun terkirim${
        json.failedCount ? ` (${json.failedCount} gagal: ${json.lastError || "-"})` : "."
      }`;
      setFeedback({
        type: json.failedCount > 0 ? "info" : "success",
        text: summary,
      });
      onToast?.(json.failedCount > 0 ? "info" : "success", summary);
    } catch (err: any) {
      setFeedback({
        type: "error",
        text: err?.message || "Gagal menjalankan migrasi cadangan.",
      });
    } finally {
      setMigratingAll(false);
    }
  };

  const handleResetAndRetryPrimary = async () => {
    setRetryingPrimary(true);
    setFeedback(null);
    try {
      resetFirestoreQuotaCooldown();
      const health = await testFirestoreConnection();
      await onRetryPrimarySync?.();
      setFeedback({
        type: health.status === "quota_exceeded" ? "info" : "success",
        text:
          health.status === "quota_exceeded"
            ? "Kuota Firestore utama masih limit. Pengalihan ke Database Cadangan tetap aktif menjaga seluruh inputan."
            : "Koneksi Firestore utama kembali pulih dan sinkronisasi ulang telah dijalankan.",
      });
    } finally {
      setRetryingPrimary(false);
    }
  };

  if (!isOpen) return null;

  const formatTime = (iso?: string | null) => {
    if (!iso) return "Belum ada";
    try {
      return new Date(iso).toLocaleString("id-ID", {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return iso;
    }
  };

  return (
    <div className="fixed inset-0 bg-slate-900/75 backdrop-blur-xs flex items-center justify-center z-[9998] p-3 sm:p-4 font-sans">
      <div className="bg-white rounded-2xl max-w-3xl w-full shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 bg-gradient-to-r from-teal-50 via-white to-slate-50 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-teal-600 text-white flex items-center justify-center shadow-xs shrink-0">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900">
                Setup Database Cadangan Otomatis (Anti-Limit Kuota)
              </h2>
              <p className="text-[11px] text-slate-600">
                Jika penyimpanan utama penuh/limit, seluruh input harian otomatis dialihkan ke database cadangan tanpa kehilangan data.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-200/70 text-slate-500 hover:text-slate-800 transition cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5 text-xs text-slate-700">
          {/* Live Health & Failover Metrics */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div
              className={`p-3.5 rounded-xl border ${
                firestoreHealth?.status === "quota_exceeded"
                  ? "bg-amber-50 border-amber-300"
                  : firestoreHealth?.status === "connected"
                  ? "bg-emerald-50 border-emerald-200"
                  : "bg-slate-50 border-slate-200"
              }`}
            >
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Database Utama (Firestore)
              </div>
              <div className="mt-1 font-extrabold text-sm text-slate-900 flex items-center gap-1.5">
                {firestoreHealth?.status === "quota_exceeded" ? (
                  <>
                    <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                    <span className="text-amber-900">Kuota Limit (Auto-Failover)</span>
                  </>
                ) : firestoreHealth?.status === "connected" ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span className="text-emerald-900">Normal / Aktif</span>
                  </>
                ) : (
                  <span>{firestoreHealth?.status || "Memeriksa..."}</span>
                )}
              </div>
              <div className="mt-1 text-[10px] text-slate-500">
                Failover terakhir: {formatTime(lastBackupFailoverAtIso)}
              </div>
            </div>

            <div className="p-3.5 rounded-xl border border-teal-200 bg-teal-50/70">
              <div className="text-[10px] font-bold uppercase tracking-wider text-teal-700">
                Cadangan Tersimpan di Server
              </div>
              <div className="mt-1 font-extrabold text-sm text-teal-950 tabular-nums">
                {serverBackupCount} Akun / Snapshot
              </div>
              <div className="mt-1 text-[10px] text-teal-700">
                Vault server aktif 24/7 sebagai penahan pertama
              </div>
            </div>

            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Status Mirror Eksternal
              </div>
              <div className="mt-1 font-extrabold text-sm text-slate-900">
                {provider === "server_vault"
                  ? "Server Vault Saja"
                  : lastExternalMirrorOk === true
                  ? "Tersinkronisasi"
                  : lastExternalMirrorOk === false
                  ? "Perlu Periksa Koneksi"
                  : "Siap Diuji"}
              </div>
              <div className="mt-1 text-[10px] text-slate-500 truncate" title={lastExternalMirrorError || ""}>
                {lastExternalMirrorError
                  ? lastExternalMirrorError
                  : `Terakhir: ${formatTime(lastExternalMirrorAtIso)}`}
              </div>
            </div>
          </div>

          {loadingConfig && (
            <div className="flex items-center gap-2 text-xs text-slate-500 py-2">
              <Loader2 className="w-4 h-4 animate-spin text-teal-600" />
              <span>Memuat konfigurasi database cadangan...</span>
            </div>
          )}

          {feedback && (
            <div
              className={`rounded-xl px-4 py-3 text-xs font-medium flex items-start gap-2.5 border ${
                feedback.type === "success"
                  ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                  : feedback.type === "error"
                  ? "bg-rose-50 border-rose-200 text-rose-900"
                  : "bg-amber-50 border-amber-200 text-amber-900"
              }`}
            >
              {feedback.type === "success" ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          {/* Auto-Failover & Auto-Backfill Toggles */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3">
            <div className="font-bold text-slate-900 text-xs uppercase tracking-wider">
              Perilaku Pengalihan Otomatis (Auto-Failover)
            </div>
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={autoFailoverOnQuota}
                onChange={(e) => setAutoFailoverOnQuota(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
              />
              <div>
                <div className="font-bold text-slate-900">
                  Alihkan otomatis ke Database Cadangan saat penyimpanan utama limit kuota
                </div>
                <p className="text-[11px] text-slate-600">
                  Mencegah status merah error dan menjamin inputan harian langsung tersimpan tanpa terhenti.
                </p>
              </div>
            </label>

            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={autoBackfillPrimary}
                onChange={(e) => setAutoBackfillPrimary(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
              />
              <div>
                <div className="font-bold text-slate-900">
                  Sinkronkan balik otomatis ke Firestore utama setelah kuota pulih
                </div>
                <p className="text-[11px] text-slate-600">
                  Data yang sempat disimpan di database cadangan akan dikirim kembali ke database utama secara berkala.
                </p>
              </div>
            </label>

            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={alwaysMirrorOnWrite}
                onChange={(e) => setAlwaysMirrorOnWrite(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
              />
              <div>
                <div className="font-bold text-slate-900">
                  Mode Dual-Write Proaktif (Cerminkan setiap simpan ke DB cadangan eksternal)
                </div>
                <p className="text-[11px] text-slate-600">
                  Setiap perubahan langsung disimpan serentak ke Firestore utama dan database cadangan eksternal tanpa menunggu limit terjadi.
                </p>
              </div>
            </label>
          </div>

          {/* Provider Selection */}
          <div className="space-y-3">
            <div className="font-bold text-slate-900 text-xs uppercase tracking-wider">
              Pilih Tujuan Database Cadangan
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {[
                {
                  id: "server_vault" as const,
                  title: "Server Vault Bawaan",
                  desc: "Otomatis aktif tanpa perlu kredensial eksternal.",
                  icon: Server,
                },
                {
                  id: "github" as const,
                  title: "GitHub Repository Vault",
                  desc: "Commit JSON otomatis untuk setiap input & penulisan baru.",
                  icon: GitBranch,
                },
              ].map((opt) => {
                const Icon = opt.icon;
                const active = provider === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setProvider(opt.id);
                      if (opt.id === "github") {
                        setAlwaysMirrorOnWrite(true);
                      }
                    }}
                    className={`p-3.5 rounded-xl border text-left transition cursor-pointer ${
                      active
                        ? "bg-teal-50 border-teal-500 ring-1 ring-teal-500"
                        : "bg-white hover:bg-slate-50 border-slate-200"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Icon
                        className={`w-4 h-4 ${active ? "text-teal-700" : "text-slate-500"}`}
                      />
                      {active && (
                        <span className="text-[10px] font-extrabold uppercase text-teal-700">
                          Dipilih
                        </span>
                      )}
                    </div>
                    <div className="mt-2 font-bold text-slate-900 text-xs">{opt.title}</div>
                    <div className="mt-0.5 text-[11px] text-slate-600 leading-snug">
                      {opt.desc}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* GitHub Config Section */}
          {provider === "github" && (
            <div className="rounded-xl border border-slate-300 bg-slate-50/70 p-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-bold text-slate-900 flex items-center gap-1.5">
                  <GitBranch className="w-4 h-4 text-slate-700" />
                  <span>Konfigurasi Auto-Backup Repositori GitHub</span>
                </div>
                <span
                  className={`text-[11px] font-bold flex items-center gap-1 ${
                    hasGithubToken ? "text-emerald-700" : "text-amber-700"
                  }`}
                >
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {hasGithubToken
                      ? "Token Server BACKUP_GITHUB_TOKEN Aktif"
                      : "Setel BACKUP_GITHUB_TOKEN atau Hubungkan OAuth"}
                  </span>
                </span>
              </div>

              <GithubAutoSetupCard
                currentRepo={githubRepo}
                currentPath={githubPath}
                onAutoSetupComplete={(res) => {
                  if (res.config) {
                    applyServerConfig(res.config as BackupDbConfigPayload);
                  } else {
                    setGithubRepo(res.repo);
                    setGithubBranch(res.branch);
                  }
                  void fetchDetectedGithubRepos(true);
                  onConfigSaved?.();
                }}
                onFeedback={(type, text) => setFeedback({ type, text })}
              />

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-1">
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Repositori GitHub (owner/repo)
                  </label>
                  <input
                    type="text"
                    value={githubRepo}
                    onChange={(e) => setGithubRepo(e.target.value)}
                    onBlur={() => setGithubRepo((prev) => normalizeGithubRepoInput(prev))}
                    placeholder="syukriyusuf00-prog/e-mbg"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Branch Target
                  </label>
                  <input
                    type="text"
                    value={githubBranch}
                    onChange={(e) => setGithubBranch(e.target.value)}
                    placeholder="main"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Folder Penyimpanan
                  </label>
                  <input
                    type="text"
                    value={githubPath}
                    onChange={(e) => setGithubPath(e.target.value)}
                    placeholder="backups/sispermbg"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>
              </div>

              {hasGithubToken && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={loadingRepos}
                    onClick={() => void fetchDetectedGithubRepos(true)}
                    className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3 h-3 ${loadingRepos ? "animate-spin text-teal-600" : "text-slate-600"}`} />
                    <span>{loadingRepos ? "Memeriksa repo..." : "Pilih Repo dari Token"}</span>
                  </button>
                  {detectedRepos.slice(0, 6).map((repoItem) => {
                    const selected =
                      normalizeGithubRepoInput(githubRepo).toLowerCase() ===
                      repoItem.fullName.toLowerCase();
                    return (
                      <button
                        key={repoItem.fullName}
                        type="button"
                        onClick={() => {
                          setGithubRepo(repoItem.fullName);
                          if (repoItem.defaultBranch) setGithubBranch(repoItem.defaultBranch);
                        }}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-mono font-semibold cursor-pointer transition ${
                          selected
                            ? "bg-teal-600 border-teal-600 text-white"
                            : "bg-white hover:bg-teal-50 border-slate-300 text-slate-800"
                        }`}
                      >
                        {repoItem.fullName}
                      </button>
                    );
                  })}
                </div>
              )}

              <p className="text-[11px] text-slate-600 leading-relaxed">
                Token GitHub dibaca dari environment server aplikasi{" "}
                <code className="px-1 py-0.5 rounded bg-slate-200/70 text-slate-900">
                  BACKUP_GITHUB_TOKEN
                </code>{" "}
                (menu <strong>Secrets</strong> aplikasi / <code>.env</code> server, bukan di GitHub Actions Secrets) dengan izin <code className="text-slate-900">Contents: Read &amp; Write</code>. Setiap penulisan baru otomatis dipecah per panel fitur &amp; tanggal ke{" "}
                <code className="text-slate-900">
                  {(githubPath.trim() || "backups/sispermbg").replace(/^\/+|\/+$/g, "")}/users/&lt;uid&gt;/panels/… &amp; dates/YYYY-MM-DD/…
                </code>
                .
              </p>

              <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowGithubGuide((v) => !v)}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between text-left font-bold text-slate-900 hover:bg-slate-50 transition cursor-pointer"
                >
                  <span>Panduan Setup Token Server &amp; Template GitHub Actions</span>
                  {showGithubGuide ? (
                    <ChevronUp className="w-4 h-4 text-slate-600" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-600" />
                  )}
                </button>
                {showGithubGuide && (
                  <div className="p-3 border-t border-slate-200 space-y-2.5 bg-slate-950 text-slate-100">
                    <div className="text-[11px] text-slate-300 space-y-1 leading-relaxed">
                      <div>1. Buat repositori privat di GitHub untuk menampung snapshot cadangan.</div>
                      <div>
                        2. Buat Fine-grained PAT dengan izin <code>Contents: Read &amp; Write</code> lalu simpan ke Secrets server sebagai <code>BACKUP_GITHUB_TOKEN</code>.
                      </div>
                      <div>
                        3. Opsional: Tambahkan workflow berikut untuk pemeriksaan harian otomatis di GitHub Actions.
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="text-[10px] text-slate-400">
                        .github/workflows/sispermbg-auto-backup.yml
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleCopyCode("gh", GITHUB_BACKUP_WORKFLOW_YAML)}
                        className="px-2.5 py-1 rounded bg-teal-600 hover:bg-teal-500 text-white text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedCodeKind === "gh" ? (
                          <>
                            <Check className="w-3 h-3" />
                            <span>Tersalin</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Salin Workflow</span>
                          </>
                        )}
                      </button>
                    </div>
                    <pre className="text-[11px] font-mono overflow-x-auto leading-relaxed text-teal-200 max-h-60">
                      {GITHUB_BACKUP_WORKFLOW_YAML}
                    </pre>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Action Tools */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={testingConn || loadingConfig}
              onClick={() => void handleTestConnection()}
              className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {testingConn ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-600" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 text-teal-600" />
              )}
              <span>Uji Koneksi</span>
            </button>

            {provider !== "server_vault" && (
              <button
                type="button"
                disabled={migratingAll || loadingConfig || savingConfig}
                onClick={() => void handleSyncAllToExternal()}
                className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {migratingAll ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <UploadCloud className="w-3.5 h-3.5" />
                )}
                <span>Migrasikan Semua Cadangan ({serverBackupCount})</span>
              </button>
            )}

            <button
              type="button"
              disabled={retryingPrimary}
              onClick={() => void handleResetAndRetryPrimary()}
              className="px-3.5 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${retryingPrimary ? "animate-spin" : ""}`} />
              <span>Reset Limit &amp; Uji Sinkron ke Utama</span>
            </button>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <span className="text-[11px] text-slate-500">
            Pengaturan ini berlaku global untuk seluruh akun SPPG saat kuota penyimpanan utama penuh.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-xs font-bold cursor-pointer"
            >
              Tutup
            </button>
            <button
              type="button"
              disabled={savingConfig || loadingConfig}
              onClick={() => void handleSaveConfig()}
              className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {savingConfig ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Database className="w-3.5 h-3.5" />
              )}
              <span>{savingConfig ? "Menyimpan..." : "Simpan Pengaturan"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
