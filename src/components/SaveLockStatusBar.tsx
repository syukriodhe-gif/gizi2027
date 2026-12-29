/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from "react";
import {
  AlertCircle,
  CheckCircle2,
  Database,
  HelpCircle,
  Lock,
  RefreshCw,
  Save,
  ShieldCheck,
  Unlock,
} from "lucide-react";
import type { CloudCommitStatusState } from "../context/AuthContext";
import { NOTIF_MESSAGES } from "../lib/notifications";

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

const formatProviderName = (provider?: string): string => {
  if (provider === "neon") return "Neon PostgreSQL";
  if (provider === "supabase") return "Supabase";
  return "Neon & Supabase";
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
  const isCloud = Boolean(saveSync?.isCloudActive);
  const isOffline = typeof navigator !== "undefined" && navigator.onLine === false;
  const isAuthExpired = !isDemo && Boolean(commitState?.authExpired);
  const isBusy = Boolean(saveSync?.isSyncing || commitState?.status === "saving");
  const isBackupSaved =
    !isDemo &&
    !isBusy &&
    !isAuthExpired &&
    commitState?.status === "backup_saved";
  const isError =
    !isDemo &&
    !isAuthExpired &&
    !isBackupSaved &&
    commitState?.status === "error";
  const isFastSaved =
    !isDemo &&
    !isBusy &&
    !isAuthExpired &&
    !isError &&
    !isBackupSaved &&
    commitState?.status === "local_fast_saved";
  const isPending =
    !isDemo &&
    !isBusy &&
    !isError &&
    !isBackupSaved &&
    !isFastSaved &&
    !isAuthExpired &&
    (pendingCount > 0 || commitState?.status === "local_pending");
  const isSaved =
    !isDemo &&
    !isBusy &&
    !isError &&
    !isBackupSaved &&
    !isFastSaved &&
    !isPending &&
    !isAuthExpired &&
    (commitState?.status === "saved" || isCloud);
  const savedTime = formatSavedTime(commitState?.lastSavedAtIso);
  const localSavedTime = formatSavedTime(commitState?.localSavedAtIso);
  const backupTime = formatSavedTime(commitState?.backupSavedAtIso || commitState?.lastSavedAtIso);
  const activeBackupProvider = formatProviderName(
    commitState?.backupProvider || saveSync?.backupProvider
  );
  const vaultStats = saveSync?.vaultStats;
  const formattedVaultSize =
    vaultStats && vaultStats.totalKb >= 1024
      ? `${(vaultStats.totalKb / 1024).toFixed(1)} MB`
      : vaultStats
      ? `${Math.round(vaultStats.totalKb)} KB`
      : "";

  const renderSaveBadge = () => {
    if (isDemo) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-bold whitespace-nowrap">
          <ShieldCheck className="w-3.5 h-3.5 text-slate-500 shrink-0" />
          <span>Mode Demo Lokal</span>
        </span>
      );
    }
    if (isAuthExpired) {
      return (
        <span
          title={
            commitState?.lastError ||
            "Sesi login Google berakhir. Data aman di perangkat ini; silakan login ulang."
          }
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-50 border border-rose-300 text-rose-900 text-[11px] font-bold whitespace-nowrap"
        >
          <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
          <span>Sesi Berakhir · Draf Aman Lokal</span>
        </span>
      );
    }
    if (isBusy) {
      const savingLabel =
        saveSync?.activePanelId === "sppg" || saveSync?.activePanelId === "menu"
          ? NOTIF_MESSAGES.PROFILE_MENU_SAVING
          : "Menyimpan ke Database...";
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-50 border border-sky-200 text-sky-800 text-[11px] font-bold whitespace-nowrap">
          <RefreshCw className="w-3.5 h-3.5 text-sky-600 animate-spin shrink-0" />
          <span>{savingLabel}</span>
        </span>
      );
    }
    if (isBackupSaved) {
      return (
        <span
          title={`Penyimpanan utama sedang limit kuota. Data Anda aman & tersimpan otomatis di Database Cadangan (${activeBackupProvider}) dan akan disinkronkan ulang ke cloud utama saat kuota pulih.`}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-teal-50 border border-teal-200 text-teal-900 text-[11px] font-bold whitespace-nowrap tabular-nums"
        >
          <Database className="w-3.5 h-3.5 text-teal-600 shrink-0" />
          <span>
            Tersimpan DB Cadangan{backupTime ? ` · ${backupTime}` : ""}
          </span>
        </span>
      );
    }
    if (isError) {
      return (
        <span
          title={commitState?.lastError || NOTIF_MESSAGES.GENERAL_SAVE_ERROR}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-bold whitespace-nowrap"
        >
          <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
          <span>{NOTIF_MESSAGES.GENERAL_SAVE_ERROR}</span>
        </span>
      );
    }
    if (isFastSaved) {
      return (
        <span
          title={`Data${commitState?.lastSavedPanelLabel ? ` (${commitState.lastSavedPanelLabel})` : ""} telah tersimpan cepat di penyimpanan perangkat berkapasitas besar. Sinkronisasi cloud berjalan otomatis di latar belakang.`}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-[11px] font-bold whitespace-nowrap tabular-nums"
        >
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
          <span>
            Tersimpan Cepat{commitState?.lastSavedPanelLabel ? ` · ${commitState.lastSavedPanelLabel}` : ""}
            {localSavedTime ? ` · ${localSavedTime}` : ""}
          </span>
        </span>
      );
    }
    if (isPending) {
      const label = isOffline
        ? `Offline · Draf Aman Lokal${pendingCount > 0 ? ` (${pendingCount})` : ""}`
        : `Auto-Simpan${pendingCount > 0 ? ` (${pendingCount} bagian)` : "..."}`;
      const tooltip = isOffline
        ? "Koneksi terputus; perubahan aman di perangkat dan akan tersinkron otomatis saat online."
        : "Perubahan aman di perangkat & sedang disinkronkan otomatis ke cloud. Klik untuk sinkron segera.";
      if (!isOffline && saveSync?.onSaveNow) {
        return (
          <button
            type="button"
            onClick={() => void saveSync.onSaveNow?.()}
            title={tooltip}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-50 border border-sky-200 text-sky-900 hover:bg-sky-100 text-[11px] font-bold whitespace-nowrap tabular-nums cursor-pointer transition"
          >
            <RefreshCw className="w-3.5 h-3.5 text-sky-600 animate-spin shrink-0" />
            <span>{label}</span>
          </button>
        );
      }
      return (
        <span
          title={tooltip}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-bold whitespace-nowrap tabular-nums"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-amber-600 shrink-0 ${isOffline ? "" : "animate-spin"}`} />
          <span>{label}</span>
        </span>
      );
    }
    if (isSaved) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold whitespace-nowrap tabular-nums">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
          <span>
            Tersimpan Permanen{savedTime ? ` · ${savedTime}` : ""}
          </span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-semibold whitespace-nowrap">
        <ShieldCheck className="w-3.5 h-3.5 text-slate-500 shrink-0" />
        <span>{saveSync?.cloudStatusMessage || "Penyimpanan Aktif"}</span>
      </span>
    );
  };

  const renderNeonBadge = () => {
    const neon = saveSync?.neonSync;
    if (isDemo || !neon) return null;
    const neonTime = formatSavedTime(neon.lastAtIso);
    const openSetup = saveSync?.onOpenBackupSetup;

    const wrapInteractive = (
      label: string,
      title: string,
      toneClass: string,
      iconClass: string,
      spinning = false
    ) => {
      const inner = (
        <>
          {spinning ? (
            <RefreshCw className={`w-3 h-3 shrink-0 animate-spin ${iconClass}`} />
          ) : (
            <Database className={`w-3 h-3 shrink-0 ${iconClass}`} />
          )}
          <span>{label}</span>
        </>
      );
      if (openSetup) {
        return (
          <button
            type="button"
            onClick={() => openSetup()}
            title={`${title} Klik untuk membuka Setup Database.`}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-semibold whitespace-nowrap tabular-nums cursor-pointer transition hover:brightness-95 ${toneClass}`}
          >
            {inner}
          </button>
        );
      }
      return (
        <span
          title={title}
          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-semibold whitespace-nowrap tabular-nums ${toneClass}`}
        >
          {inner}
        </span>
      );
    };

    if (neon.isSyncing && neon.configured) {
      return wrapInteractive(
        "Neon...",
        "Menyinkronkan data panel ke Neon PostgreSQL (morning-sea-40284138).",
        "bg-sky-50 border-sky-200 text-sky-800",
        "text-sky-600",
        true
      );
    }
    if (isOffline && neon.configured) {
      return wrapInteractive(
        "Neon: Antre",
        "Offline; perubahan menunggu koneksi untuk disinkronkan ke Neon PostgreSQL.",
        "bg-slate-100 border-slate-200 text-slate-700",
        "text-slate-500"
      );
    }
    if (neon.configured && neon.lastOk === false) {
      return wrapInteractive(
        "Neon: Cek",
        neon.lastError ||
          "Sinkronisasi Neon PostgreSQL mengalami kendala. Periksa DATABASE_URL & branch Neon.",
        "bg-rose-50 border-rose-200 text-rose-800",
        "text-rose-600"
      );
    }
    if (neon.configured && neon.lastOk === true) {
      return wrapInteractive(
        `Neon${neonTime ? ` · ${neonTime}` : " Aktif"}`,
        "Sinkronisasi otomatis ke Neon PostgreSQL (morning-sea-40284138) aktif.",
        "bg-emerald-50 border-emerald-200 text-emerald-800",
        "text-emerald-600"
      );
    }
    if (neon.configured) {
      return wrapInteractive(
        "Neon Siaga",
        "Neon PostgreSQL (morning-sea-40284138) siap menyinkronkan setiap perubahan data.",
        "bg-teal-50 border-teal-200 text-teal-800",
        "text-teal-600"
      );
    }
    return wrapInteractive(
      "Neon: Setup",
      "Tambahkan DATABASE_URL proyek morning-sea-40284138 di Settings → Secrets / Vercel Env Vars.",
      "bg-amber-50 border-amber-200 text-amber-800",
      "text-amber-600"
    );
  };

  const renderSupabaseBadge = () => {
    const sb = saveSync?.supabaseSync;
    if (isDemo || !sb) return null;
    const sbTime = formatSavedTime(sb.lastSyncedAtIso);
    const openSetup = saveSync?.onOpenBackupSetup;

    const renderWarningBadge = (
      label: string,
      title: string,
      toneClass: string,
      iconClass: string
    ) => {
      if (openSetup) {
        return (
          <button
            type="button"
            onClick={() => openSetup()}
            title={`${title} Klik untuk membuka Setup Database.`}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-semibold whitespace-nowrap tabular-nums cursor-pointer transition hover:brightness-95 ${toneClass}`}
          >
            <Database className={`w-3 h-3 shrink-0 ${iconClass}`} />
            <span>{label}</span>
          </button>
        );
      }
      return (
        <span
          title={title}
          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-semibold whitespace-nowrap tabular-nums ${toneClass}`}
        >
          <Database className={`w-3 h-3 shrink-0 ${iconClass}`} />
          <span>{label}</span>
        </span>
      );
    };

    if (sb.phase === "syncing") {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-sky-50 border border-sky-200 text-sky-800 text-[11px] font-semibold whitespace-nowrap">
          <RefreshCw className="w-3 h-3 text-sky-600 animate-spin shrink-0" />
          <span>Supabase...</span>
        </span>
      );
    }
    if (sb.phase === "offline") {
      return renderWarningBadge(
        `Supabase: Antre${sb.pendingPartitionCount ? ` (${sb.pendingPartitionCount})` : ""}`,
        sb.lastError || "Offline; perubahan menunggu koneksi untuk dikirim ke Supabase.",
        "bg-slate-100 border-slate-200 text-slate-700",
        "text-slate-500"
      );
    }
    if (sb.phase === "synced") {
      return (
        <span
          title={`Tersinkronisasi otomatis ke Supabase${sb.email ? ` (${sb.email})` : ""}.`}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-semibold whitespace-nowrap tabular-nums"
        >
          <Database className="w-3 h-3 text-emerald-600 shrink-0" />
          <span>Supabase{sbTime ? ` · ${sbTime}` : " Aktif"}</span>
        </span>
      );
    }
    if (sb.serverFailoverConfigured && sb.serverFailoverLastOk === false) {
      return renderWarningBadge(
        "Supabase: Cek",
        sb.serverFailoverLastError ||
          "Sinkronisasi server ke Supabase (zxrstgpiwkqsajkxdgun) mengalami kendala sementara. Data aman di perangkat.",
        "bg-rose-50 border-rose-200 text-rose-800",
        "text-rose-600"
      );
    }
    if (sb.serverFailoverConfigured) {
      const srvTime = formatSavedTime(sb.serverFailoverLastAtIso);
      return (
        <span
          title="Sinkronisasi otomatis ke Supabase (zxrstgpiwkqsajkxdgun) aktif selaras dengan Neon PostgreSQL."
          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-teal-50 border border-teal-200 text-teal-800 text-[11px] font-semibold whitespace-nowrap tabular-nums"
        >
          <Database className="w-3 h-3 text-teal-600 shrink-0" />
          <span>
            Supabase{srvTime ? ` · ${srvTime}` : " Siaga"}
          </span>
        </span>
      );
    }
    if (sb.phase === "needs_auth") {
      return renderWarningBadge(
        "Supabase: Perlu Sesi",
        sb.lastError ||
          "Hubungkan sesi Supabase atau pasang SUPABASE_SERVICE_ROLE_KEY agar sinkronisasi otomatis aktif.",
        "bg-amber-50 border-amber-200 text-amber-800",
        "text-amber-600"
      );
    }
    if (sb.phase === "error") {
      return renderWarningBadge(
        "Supabase: Tertunda",
        sb.lastError || "Sinkronisasi Supabase tertunda; data aman di perangkat & akan dicoba ulang otomatis.",
        "bg-rose-50 border-rose-200 text-rose-800",
        "text-rose-600"
      );
    }
    return null;
  };

  const renderLockBadge = () => {
    if (!lockInfo) return null;
    if (lockInfo.isLocked) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-100/80 border border-emerald-300 text-emerald-900 text-[11px] font-extrabold whitespace-nowrap">
          <Lock className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
          <span>{lockInfo.label || "Data Terkunci"}</span>
        </span>
      );
    }
    if (typeof lockInfo.lockedCount === "number" && lockInfo.lockedCount > 0) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold whitespace-nowrap tabular-nums">
          <Lock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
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
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-slate-600 text-[11px] font-semibold whitespace-nowrap">
        <Unlock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
        <span>{lockInfo.label || "Mode Edit Terbuka"}</span>
      </span>
    );
  };

  const showSaveCta =
    Boolean(saveSync?.onSaveNow) &&
    !isDemo &&
    (variant === "banner" || isError || isPending || isAuthExpired);

  if (variant === "banner") {
    return (
      <div
        className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 no-print ${
          isError || isAuthExpired
            ? "bg-rose-50/60 border-rose-200"
            : isBackupSaved
            ? "bg-teal-50/60 border-teal-200"
            : isPending
            ? "bg-amber-50/50 border-amber-200"
            : "bg-slate-50/80 border-slate-200/80"
        } ${className}`}
      >
        <div className="flex flex-wrap items-center gap-2">
          {renderSaveBadge()}
          {renderNeonBadge()}
          {renderSupabaseBadge()}
          {renderLockBadge()}
          {!isDemo && vaultStats && vaultStats.partitionCount > 0 && (
            <span
              title="Penyimpanan lokal berkapasitas besar (IndexedDB terpartisi per menu dan tanggal)."
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-slate-200 text-slate-600 text-[11px] font-semibold whitespace-nowrap tabular-nums"
            >
              <Database className="w-3 h-3 text-slate-400 shrink-0" />
              <span>
                {vaultStats.partitionCount} partisi · {formattedVaultSize}
                {vaultStats.dirtyCount > 0 ? ` · ${vaultStats.dirtyCount} antre` : ""}
              </span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {saveSync?.isAdminUser && saveSync?.onOpenBackupSetup && !isDemo && (isBackupSaved || isError) && (
            <button
              type="button"
              onClick={saveSync.onOpenBackupSetup}
              className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-teal-600 hover:bg-teal-700 text-white inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap shrink-0"
              title="Buka Pengaturan Database Cadangan Otomatis (Admin)"
            >
              <Database className="w-3.5 h-3.5 shrink-0" />
              <span>Setup DB Cadangan</span>
            </button>
          )}
          {saveSync?.onOpenSaveGuide && !isDemo && (
            <button
              type="button"
              onClick={saveSync.onOpenSaveGuide}
              className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap shrink-0"
              title="Cek status penyimpanan, database cadangan, & cara cegah data hilang"
            >
              <HelpCircle className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span>Panduan &amp; DB Cadangan</span>
            </button>
          )}
          {showSaveCta && saveSync?.onSaveNow && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void saveSync.onSaveNow?.()}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-extrabold inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0 ${
                isError || isPending || isAuthExpired
                  ? "bg-amber-600 hover:bg-amber-700 text-white shadow-xs"
                  : isBackupSaved
                  ? "bg-white hover:bg-teal-50 text-teal-800 border border-teal-300"
                  : "bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-300"
              }`}
            >
              {isBusy ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <Save className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>
                {isBusy
                  ? "Menyimpan..."
                  : isError || isPending || isAuthExpired
                  ? "Simpan Sekarang"
                  : isBackupSaved
                  ? "Simpan Cadangan"
                  : "Simpan & Sinkronkan"}
              </span>
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className={`inline-flex flex-wrap items-center gap-1.5 no-print ${className}`}>
      {renderSaveBadge()}
      {renderNeonBadge()}
      {renderSupabaseBadge()}
      {renderLockBadge()}
      {showSaveCta && saveSync?.onSaveNow && (
        <button
          type="button"
          disabled={isBusy}
          onClick={() => void saveSync.onSaveNow?.()}
          className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-extrabold inline-flex items-center gap-1 transition cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
        >
          <Save className="w-3 h-3 shrink-0" />
          <span>Simpan</span>
        </button>
      )}
      {saveSync?.onOpenSaveGuide && !isDemo && (
        <button
          type="button"
          onClick={saveSync.onOpenSaveGuide}
          className="px-2 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-600 text-[11px] font-semibold inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap shrink-0"
          title="Panduan Simpan Aman & Pemulihan Draf"
        >
          <HelpCircle className="w-3 h-3 text-slate-500 shrink-0" />
          <span>Panduan</span>
        </button>
      )}
    </div>
  );
}

export default SaveLockStatusBar;
