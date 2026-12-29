import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  CloudUpload,
  Database,
  Download,
  Loader2,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { getActiveFirebaseIdToken } from "../lib/firebase";

const NEON_BRANCHES_URL =
  "https://console.neon.tech/app/projects/morning-sea-40284138/branches";

interface NeonConnectionInfo {
  configured: boolean;
  validFormat: boolean;
  sourceEnv: string | null;
  host: string | null;
  isPooled: boolean;
  hasSslMode: boolean;
  diagnosticCode: string;
  diagnosticMessage: string | null;
}

interface NeonStatusPayload {
  ok: boolean;
  configured: boolean;
  autoSchemaReady?: boolean;
  projectId: string;
  branchesUrl: string;
  tablesPresent: string[];
  missingTables: string[];
  tableRowCounts?: Record<string, number>;
  connectionInfo?: NeonConnectionInfo;
  lastMirrorAtIso?: string | null;
  lastMirrorOk?: boolean | null;
  lastMirrorError?: string | null;
  lastMirrorCount?: number;
  error?: string;
}

const TABLE_LABELS: Array<{ key: string; label: string }> = [
  { key: "sppg_profiles", label: "Profil SPPG" },
  { key: "penerima_manfaat", label: "Penerima Manfaat" },
  { key: "master_menu", label: "Master Menu" },
  { key: "sandbox_gizi", label: "Sandbox Gizi" },
  { key: "nilai_gizi_food_cost", label: "Food Cost & Gizi" },
  { key: "po_bahan", label: "PO Bahan" },
  { key: "menu_ikss", label: "Menu IKSS" },
  { key: "form_sop", label: "Form SOP" },
  { key: "arsip_dokumen", label: "Arsip Dokumen" },
  { key: "comments", label: "Komentar" },
  { key: "workspace_partitions", label: "Partisi Cloud" },
  { key: "rujukan_juknis_2025", label: "Rujukan Juknis" },
];

interface NeonSetupCardProps {
  isAdminUser?: boolean;
  onSyncAllToNeon?: () => Promise<{
    ok: boolean;
    syncedCount?: number;
    projectedRows?: number;
    neonOk?: boolean;
    supabaseOk?: boolean;
    error?: string;
  }>;
}

function formatSyncTime(iso?: string | null): string {
  if (!iso) return "Belum ada";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export const NeonSetupCard: React.FC<NeonSetupCardProps> = ({
  isAdminUser = false,
  onSyncAllToNeon,
}) => {
  const [status, setStatus] = useState<NeonStatusPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState<"setup" | "sync" | "reset" | null>(null);
  const [showResetModal, setShowResetModal] = useState(false);
  const [resetAllUsers, setResetAllUsers] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error" | "info";
    text: string;
  } | null>(null);

  const checkStatus = useCallback(async () => {
    setLoading(true);
    try {
      const token = await getActiveFirebaseIdToken(false).catch(() => null);
      if (!token) {
        setStatus(null);
        return;
      }
      const res = await fetch("/api/neon/status", {
        method: "GET",
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const json = (await res.json().catch(() => null)) as NeonStatusPayload | null;
      if (json) {
        setStatus(json);
      }
    } catch {
      setFeedback({
        tone: "error",
        text: "Gagal memeriksa status Neon. Periksa koneksi Anda.",
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void checkStatus();
  }, [checkStatus]);

  const handleSetupSchema = async () => {
    setBusyAction("setup");
    setFeedback(null);
    try {
      const token = await getActiveFirebaseIdToken(true).catch(() => null);
      if (!token) {
        setFeedback({ tone: "error", text: "Sesi login diperlukan." });
        return;
      }
      const res = await fetch("/api/neon/setup-schema", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.ok) {
        setFeedback({
          tone: "success",
          text: `Setup tabel otomatis selesai (${json.tablesCount || 13} tabel termasuk users, foreign key user_id, dan 12 rujukan Juknis 2025).`,
        });
        await checkStatus();
      } else {
        setFeedback({
          tone: "error",
          text:
            json?.error ||
            "Gagal membuat tabel. Pastikan DATABASE_URL sudah diatur di Secrets server.",
        });
      }
    } catch {
      setFeedback({
        tone: "error",
        text: "Gagal menyimpan data. Periksa koneksi Anda.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSyncNow = async () => {
    if (!onSyncAllToNeon) return;
    setBusyAction("sync");
    setFeedback(null);
    try {
      const res = await onSyncAllToNeon();
      if (res.ok) {
        const rowsNote =
          typeof res.projectedRows === "number" && res.projectedRows > 0
            ? ` · ${res.projectedRows} baris panel dipetakan`
            : "";
        const targets: string[] = [];
        if (res.neonOk) targets.push("Neon Console");
        if (res.supabaseOk) targets.push("Supabase");
        const targetText = targets.length > 0 ? targets.join(" & ") : "Neon Console";
        setFeedback({
          tone: "success",
          text: `Sinkronisasi selaras ke ${targetText} berhasil (${res.syncedCount || 0} partisi${rowsNote}).`,
        });
        await checkStatus();
      } else {
        setFeedback({
          tone: "error",
          text:
            res.error ||
            "Sinkronisasi gagal. Pastikan DATABASE_URL / SUPABASE_SERVICE_ROLE_KEY terpasang di Secrets server.",
        });
      }
    } catch {
      setFeedback({
        tone: "error",
        text: "Gagal mengirim data ke Neon. Periksa koneksi Anda.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmReset = async () => {
    setBusyAction("reset");
    setFeedback(null);
    try {
      const token = await getActiveFirebaseIdToken(true).catch(() => null);
      let serverMsg = "";
      if (token && status?.configured) {
        const res = await fetch("/api/neon/reset-user-data", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            confirmReset: true,
            scope: isAdminUser && resetAllUsers ? "all_users" : "self",
          }),
        });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.ok) {
          setFeedback({
            tone: "error",
            text: json?.error || "Gagal mereset data pengguna di Neon.",
          });
          setShowResetModal(false);
          return;
        }
        const parts: string[] = [];
        if ((json.clearedTables || 0) > 0) parts.push(`${json.clearedTables} tabel Neon`);
        if (json.supabaseResetOk) parts.push("data Supabase");
        serverMsg = parts.length > 0 ? `${parts.join(" & ")} dikosongkan. ` : "";
      }

      try {
        const keysToRemove: string[] = [];
        for (let i = 0; i < window.localStorage.length; i += 1) {
          const key = window.localStorage.key(i) || "";
          if (
            key.startsWith("sisper_") ||
            key.startsWith("sispermbg_") ||
            key.startsWith("sppg_")
          ) {
            keysToRemove.push(key);
          }
        }
        keysToRemove.forEach((k) => window.localStorage.removeItem(k));
      } catch {
        // Ignore storage restrictions
      }

      setShowResetModal(false);
      setResetAllUsers(false);
      setFeedback({
        tone: "success",
        text: `${serverMsg}Data lokal perangkat telah direset. Muat ulang halaman untuk memulai dari awal.`,
      });
      if (status?.configured) await checkStatus();
    } catch {
      setFeedback({
        tone: "error",
        text: "Gagal mereset data. Periksa koneksi Anda.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const rowCounts = status?.tableRowCounts || {};
  const hasRowCounts = Object.keys(rowCounts).length > 0;

  return (
    <div className="rounded-2xl border border-emerald-200 bg-white p-4 sm:p-5 shadow-sm space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white">
            <Database className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                Neon PostgreSQL · Proyek morning-sea-40284138
              </h3>
              <span
                className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                  status?.configured
                    ? status.missingTables.length === 0
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-amber-100 text-amber-800"
                    : status?.connectionInfo?.configured &&
                      !status.connectionInfo.validFormat
                    ? "bg-rose-100 text-rose-800"
                    : "bg-amber-100 text-amber-800"
                }`}
              >
                {loading
                  ? "Memeriksa..."
                  : status?.configured
                  ? status.missingTables.length === 0
                    ? "Sinkron Otomatis Aktif"
                    : "Auto-Setup Tabel"
                  : status?.connectionInfo?.configured &&
                    !status.connectionInfo.validFormat
                  ? "Format URL Perlu Cek"
                  : "Menunggu DATABASE_URL"}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-600">
              {status?.configured
                ? `${status.tablesPresent.length} dari ${
                    status.tablesPresent.length + status.missingTables.length
                  } tabel siap · Sinkron terakhir: ${formatSyncTime(status.lastMirrorAtIso)}${
                    status.lastMirrorOk === true
                      ? ` (${status.lastMirrorCount || 0} partisi)`
                      : status.lastMirrorOk === false
                      ? " (Periksa koneksi)"
                      : ""
                  }`
                : status?.connectionInfo?.diagnosticMessage ||
                  "Tambahkan DATABASE_URL (Pooled connection string berawalan postgresql:// dari Neon Console, tanpa awalan VITE_) ke Settings → Secrets (AI Studio) atau Environment Variables (Vercel). Setelah itu tabel & sinkronisasi akan berjalan otomatis."}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void checkStatus()}
            disabled={loading || busyAction !== null}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Cek Status</span>
          </button>
          <a
            href={NEON_BRANCHES_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
          >
            <span>Buka Neon Branches</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>

      {status?.configured && hasRowCounts && (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2">
          {TABLE_LABELS.map(({ key, label }) => {
            const count = Number(rowCounts[key] || 0);
            return (
              <div
                key={key}
                className="rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 py-2"
              >
                <div className="text-[10px] font-semibold text-slate-500 truncate">
                  {label}
                </div>
                <div className="mt-0.5 text-sm font-black text-slate-900">
                  {count}{" "}
                  <span className="text-[10px] font-medium text-slate-500">
                    baris
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {status?.connectionInfo && (
        <div
          className={`flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl border px-3.5 py-2 text-[11px] ${
            status.connectionInfo.validFormat
              ? "border-emerald-200 bg-emerald-50/60 text-emerald-900"
              : status.connectionInfo.configured
              ? "border-rose-200 bg-rose-50 text-rose-900"
              : "border-amber-200 bg-amber-50/70 text-amber-900"
          }`}
        >
          {status.connectionInfo.validFormat ? (
            <>
              <span className="font-semibold">
                Sumber: {status.connectionInfo.sourceEnv || "DATABASE_URL"}
              </span>
              {status.connectionInfo.host && (
                <span>Host: {status.connectionInfo.host}</span>
              )}
              <span>
                Pooled: {status.connectionInfo.isPooled ? "Ya" : "Tidak (disarankan -pooler)"}
              </span>
              <span>
                SSL: {status.connectionInfo.hasSslMode ? "Aktif" : "Default"}
              </span>
            </>
          ) : (
            <div className="flex items-start gap-2">
              <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              <span>
                {status.connectionInfo.diagnosticMessage ||
                  "URL koneksi Neon belum valid."}{" "}
                Simpan string <strong>Pooled connection</strong> berawalan{" "}
                <code>postgresql://</code> di{" "}
                <strong>Settings → Secrets / Vercel Environment Variables</strong>{" "}
                (jangan di <code>.env.example</code>).
              </span>
            </div>
          )}
        </div>
      )}

      {status?.configured && status.lastMirrorOk === false && status.lastMirrorError && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-900">
          <AlertCircle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
          <span>{status.lastMirrorError}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {onSyncAllToNeon && (
          <button
            type="button"
            onClick={() => void handleSyncNow()}
            disabled={busyAction !== null || !status?.configured}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busyAction === "sync" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <CloudUpload className="h-3.5 w-3.5" />
            )}
            <span>Sinkronkan Semua Panel (Neon & Supabase)</span>
          </button>
        )}

        {isAdminUser && (
          <button
            type="button"
            onClick={() => void handleSetupSchema()}
            disabled={busyAction !== null || !status?.configured}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busyAction === "setup" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Database className="h-3.5 w-3.5" />
            )}
            <span>Setup Tabel Otomatis (13 Tabel)</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setShowResetModal(true)}
          disabled={busyAction !== null}
          className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 cursor-pointer disabled:opacity-50"
        >
          <Trash2 className="h-3.5 w-3.5" />
          <span>Reset Data Pengguna</span>
        </button>

        <a
          href="/neon/schema.sql"
          download
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Unduh schema.sql</span>
        </a>
        <a
          href="/neon/reset_user_data.sql"
          download
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Unduh reset_user_data.sql</span>
        </a>
        <a
          href="/neon/PANDUAN_INTEGRASI_NEON_LENGKAP.md"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-bold text-indigo-700 hover:bg-indigo-100"
        >
          <span>Panduan Deploy Neon</span>
          <ArrowUpRight className="h-3.5 w-3.5" />
        </a>
      </div>

      {feedback && (
        <div
          role="status"
          className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
            feedback.tone === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : feedback.tone === "error"
              ? "border-rose-200 bg-rose-50 text-rose-900"
              : "border-slate-200 bg-slate-50 text-slate-700"
          }`}
        >
          {feedback.tone === "success" ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {showResetModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl space-y-4">
            <h4 className="text-base font-bold text-slate-900">
              Konfirmasi Reset Data Pengguna
            </h4>
            <p className="text-sm text-slate-600 leading-relaxed">
              Tindakan ini akan mengosongkan data operasional tersimpan di
              perangkat ini
              {status?.configured ? " dan database Neon" : ""}. Tabel acuan{" "}
              <strong>Rujukan Juknis 2025</strong> tetap aman.
            </p>
            {isAdminUser && status?.configured && (
              <label className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50/70 p-3 text-xs text-rose-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={resetAllUsers}
                  onChange={(e) => setResetAllUsers(e.target.checked)}
                  className="mt-0.5 rounded border-rose-300"
                />
                <span>
                  Reset seluruh akun pengguna di Neon (kosongkan semua baris di
                  11 tabel operasional).
                </span>
              </label>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setShowResetModal(false);
                  setResetAllUsers(false);
                }}
                disabled={busyAction === "reset"}
                className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmReset()}
                disabled={busyAction === "reset"}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-rose-700 cursor-pointer disabled:opacity-60"
              >
                {busyAction === "reset" && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                )}
                <span>Ya, Reset Sekarang</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
