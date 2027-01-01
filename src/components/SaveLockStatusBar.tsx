/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from "react";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Lock,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import type { CloudCommitStatusState } from "../context/AuthContext";

export interface WorkspaceSaveSyncProps {
  activePanelId?: string;
  commitState?: CloudCommitStatusState;
  pendingKeysCount?: number;
  cloudStatusMessage?: string;
  isCloudActive?: boolean;
  isDemoUser?: boolean;
  isSyncing?: boolean;
  backupProvider?: string;
  isAdminUser?: boolean;
  vaultStats?: {
    partitionCount: number;
    dirtyCount: number;
    totalKb: number;
  } | null;
  supabaseSync?: {
    phase: "idle" | "needs_auth" | "syncing" | "synced" | "offline" | "error";
    email?: string | null;
    lastSyncedAtIso?: string | null;
    pendingPartitionCount?: number;
    lastError?: string | null;
    serverFailoverConfigured?: boolean;
    serverFailoverLastOk?: boolean | null;
    serverFailoverLastAtIso?: string | null;
    serverFailoverLastError?: string | null;
  } | null;
  neonSync?: {
    configured: boolean;
    isSyncing?: boolean;
    lastOk?: boolean | null;
    lastAtIso?: string | null;
    lastError?: string | null;
  } | null;
  onSaveNow?: () => Promise<void | boolean> | void;
  onResetSaveQueue?: () => Promise<void> | void;
  onOpenSaveGuide?: () => void;
  onOpenBackupSetup?: () => void;
}

export interface SaveLockStatusBarProps {
  saveSync?: WorkspaceSaveSyncProps;
  lockInfo?: {
    isLocked?: boolean;
    lockedCount?: number;
    totalCount?: number;
    label?: string;
  };
  variant?: "compact" | "banner";
  className?: string;
}

const formatSavedTime = (iso?: string | null): string => {
  if (!iso) return "";
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return "";
    return dt.toLocaleTimeString("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
};

export function SaveLockStatusBar({
  saveSync,
  lockInfo,
  variant = "compact",
  className = "",
}: SaveLockStatusBarProps) {
  const commitState = saveSync?.commitState;
  const pendingCount = saveSync?.pendingKeysCount || 0;
  const isDemo = Boolean(saveSync?.isDemoUser);
  const isOffline = typeof navigator !== "undefined" && navigator.onLine === false;
  const isAuthExpired = !isDemo && Boolean(commitState?.authExpired);
  const isBusy = Boolean(saveSync?.isSyncing || commitState?.status === "saving");
  const isBackupSaved =
    !isDemo && !isBusy && !isAuthExpired && commitState?.status === "backup_saved";
  const isError =
    !isDemo && !isBusy && !isAuthExpired && !isBackupSaved && commitState?.status === "error";
  const isPending =
    !isDemo &&
    !isBusy &&
    !isError &&
    !isAuthExpired &&
    (pendingCount > 0 ||
      commitState?.status === "local_pending" ||
      commitState?.status === "local_fast_saved");
  const isSynced =
    !isDemo &&
    !isBusy &&
    !isError &&
    !isPending &&
    !isAuthExpired &&
    (isBackupSaved || commitState?.status === "saved" || Boolean(commitState?.lastSavedAtIso));

  const syncedTime = formatSavedTime(
    commitState?.lastSavedAtIso ||
      commitState?.backupSavedAtIso ||
      saveSync?.neonSync?.lastAtIso ||
      saveSync?.supabaseSync?.lastSyncedAtIso
  );

  const renderStatusBadge = () => {
    if (isDemo) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-semibold whitespace-nowrap">
          <ShieldCheck className="w-3.5 h-3.5 text-slate-500 shrink-0" />
          <span>Mode Demo Lokal</span>
        </span>
      );
    }
    if (isBusy) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-50 border border-sky-200 text-sky-800 text-[11px] font-semibold whitespace-nowrap">
          <RefreshCw className="w-3.5 h-3.5 text-sky-600 animate-spin shrink-0" />
          <span>Menyinkronkan...</span>
        </span>
      );
    }
    if (isAuthExpired) {
      return (
        <span
          title="Sesi login berakhir. Data aman di perangkat; silakan login ulang."
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-semibold whitespace-nowrap"
        >
          <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
          <span>Sesi Berakhir</span>
        </span>
      );
    }
    if (isError) {
      return (
        <span
          title={commitState?.lastError || "Gagal menyinkronkan. Klik Sinkronisasi untuk mencoba lagi."}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-semibold whitespace-nowrap"
        >
          <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
          <span>Gagal Sinkron</span>
        </span>
      );
    }
    if (isPending) {
      return (
        <span
          title={
            isOffline
              ? "Sedang offline. Perubahan aman di perangkat; klik Sinkronisasi saat online."
              : "Perubahan belum dikirim ke database. Klik Sinkronisasi untuk menyimpan ke database & aplikasi."
          }
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-semibold whitespace-nowrap tabular-nums"
        >
          <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
          <span>
            {isOffline
              ? "Offline · Lokal"
              : pendingCount > 0
              ? `Belum Disinkron (${pendingCount})`
              : "Belum Disinkron"}
          </span>
        </span>
      );
    }
    if (isSynced) {
      return (
        <span
          title="Seluruh data sudah tersimpan di aplikasi dan database."
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-semibold whitespace-nowrap tabular-nums"
        >
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
          <span>Tersinkron{syncedTime ? ` · ${syncedTime}` : ""}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-slate-600 text-[11px] font-semibold whitespace-nowrap">
        <ShieldCheck className="w-3.5 h-3.5 text-slate-500 shrink-0" />
        <span>Siap Disinkron</span>
      </span>
    );
  };

  const renderLockBadge = () => {
    if (!lockInfo) return null;
    if (lockInfo.isLocked) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-semibold whitespace-nowrap">
          <Lock className="w-3 h-3 text-emerald-600 shrink-0" />
          <span>{lockInfo.label || "Terkunci"}</span>
        </span>
      );
    }
    if (typeof lockInfo.lockedCount === "number" && lockInfo.lockedCount > 0) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-semibold whitespace-nowrap tabular-nums">
          <Lock className="w-3 h-3 text-emerald-600 shrink-0" />
          <span>
            {lockInfo.lockedCount}
            {typeof lockInfo.totalCount === "number" && lockInfo.totalCount > 0
              ? `/${lockInfo.totalCount}`
              : ""}{" "}
            Terkunci
          </span>
        </span>
      );
    }
    return null;
  };

  const renderSyncButton = (fullHeight = false) => {
    if (isDemo || !saveSync?.onSaveNow) return null;
    const needsAttention = isPending || isError || isAuthExpired;
    return (
      <button
        type="button"
        disabled={isBusy}
        onClick={() => void saveSync.onSaveNow?.()}
        title="Simpan semua perubahan ke database (Neon Console) serta penyimpanan aplikasi"
        className={`${
          fullHeight ? "px-3 py-1.5" : "px-2.5 py-1"
        } rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0 ${
          needsAttention
            ? "bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs"
            : "bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs"
        }`}
      >
        <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isBusy ? "animate-spin" : ""}`} />
        <span>{isBusy ? "Menyinkronkan..." : "Sinkronisasi"}</span>
      </button>
    );
  };

  if (variant === "banner") {
    return (
      <div
        className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 no-print ${
          isError || isAuthExpired
            ? "bg-rose-50/60 border-rose-200"
            : isPending
            ? "bg-amber-50/50 border-amber-200"
            : "bg-white border-slate-200"
        } ${className}`}
      >
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          {renderStatusBadge()}
          {renderLockBadge()}
        </div>
        <div className="shrink-0 w-full sm:w-auto flex justify-end">{renderSyncButton(true)}</div>
      </div>
    );
  }

  return (
    <div className={`inline-flex items-center gap-1.5 no-print ${className}`}>
      {renderStatusBadge()}
      {renderLockBadge()}
      {renderSyncButton(false)}
    </div>
  );
}

export default SaveLockStatusBar;
