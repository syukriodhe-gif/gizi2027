import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BadgeCheck,
  Check,
  ChevronDown,
  Copy,
  Laptop,
  LogOut,
  Monitor,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Tablet,
  User,
} from "lucide-react";
import { getEmailAccDocId, isMainAdminEmail } from "../context/AuthContext.tsx";
import { detectClientDeviceInfo } from "../lib/deviceTracker.ts";

export interface ActiveAccountBadgeProps {
  user: {
    uid?: string;
    email?: string | null;
    displayName?: string | null;
    photoURL?: string | null;
    emailVerified?: boolean;
  } | null;
  userProfile: Record<string, any> | null;
  sppgName?: string;
  isAdminUser?: boolean;
  isSyncing?: boolean;
  isLoading?: boolean;
  onSyncNow: () => void;
  onSignOut: () => void;
  onOpenProfile?: () => void;
  variant?: "header" | "mobile";
}

const AVATAR_PALETTES = [
  "bg-emerald-600 text-white",
  "bg-sky-600 text-white",
  "bg-indigo-600 text-white",
  "bg-teal-600 text-white",
  "bg-violet-600 text-white",
  "bg-amber-600 text-white",
  "bg-rose-600 text-white",
  "bg-cyan-600 text-white",
];

function getInitials(name: string, email: string): string {
  const source = (name || email.split("@")[0] || "U").trim();
  const parts = source
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

function getPaletteForSeed(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_PALETTES[hash % AVATAR_PALETTES.length];
}

function TenantAvatar({
  photoURL,
  initials,
  colorClass,
  size = "sm",
  isActive = true,
  displayName,
}: {
  photoURL?: string | null;
  initials: string;
  colorClass: string;
  size?: "sm" | "md" | "lg";
  isActive?: boolean;
  displayName: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [photoURL]);

  const sizeClass =
    size === "lg"
      ? "w-11 h-11 text-sm"
      : size === "md"
      ? "w-9 h-9 text-xs"
      : "w-7 h-7 text-[11px]";

  const dotSizeClass =
    size === "lg" ? "w-3 h-3 border-2" : "w-2.5 h-2.5 border-[1.5px]";

  return (
    <div className={`relative shrink-0 ${sizeClass}`}>
      {photoURL && !imgFailed ? (
        <img
          src={photoURL}
          alt={displayName}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className={`${sizeClass} rounded-full object-cover ring-1 ring-black/10 bg-slate-100`}
        />
      ) : (
        <div
          className={`${sizeClass} rounded-full ${colorClass} font-bold flex items-center justify-center ring-1 ring-black/10 select-none`}
          aria-hidden="true"
        >
          {initials}
        </div>
      )}
      <span
        className={`absolute -bottom-0.5 -right-0.5 ${dotSizeClass} rounded-full border-white ${
          isActive ? "bg-emerald-500" : "bg-amber-500"
        }`}
        title={isActive ? "Email aktif & terverifikasi" : "Menunggu verifikasi"}
      />
    </div>
  );
}

export default function ActiveAccountBadge({
  user,
  userProfile,
  sppgName,
  isAdminUser = false,
  isSyncing = false,
  isLoading = false,
  onSyncNow,
  onSignOut,
  onOpenProfile,
  variant = "header",
}: ActiveAccountBadgeProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [copiedId, setCopiedId] = useState(false);

  const authEmail = String(user?.email || "").trim().toLowerCase();
  const profileEmail = String(userProfile?.email || "").trim().toLowerCase();
  const activeEmail = authEmail || profileEmail;
  const emailMismatch = Boolean(authEmail && profileEmail && authEmail !== profileEmail);

  const displayName = useMemo(() => {
    const raw =
      String(userProfile?.namaLengkap || "").trim() ||
      String(user?.displayName || "").trim() ||
      (activeEmail ? activeEmail.split("@")[0] : "Pengguna");
    return raw;
  }, [userProfile?.namaLengkap, user?.displayName, activeEmail]);

  const resolvedSppg = String(userProfile?.namaSPPG || sppgName || "").trim();
  const isMainAdmin = isMainAdminEmail(activeEmail);
  const isVerified = Boolean(
    user?.emailVerified || userProfile?.emailVerified || userProfile?.authProvider === "google"
  );
  const statusRaw = String(userProfile?.statusPersetujuan || "aktif").toLowerCase().trim();
  const isAccessActive = isMainAdmin || (statusRaw === "aktif" && !emailMismatch);

  const roleLabel = isMainAdmin
    ? "Admin Utama"
    : isAdminUser
    ? "Admin"
    : String(userProfile?.profesi || "Pengguna SPPG").trim();

  const expiryLabel = useMemo(() => {
    if (isMainAdmin) return "Permanen";
    const end = String(userProfile?.berakhirPada || "").trim();
    return end || "Aktif";
  }, [isMainAdmin, userProfile?.berakhirPada]);

  const canonicalDashboardId = useMemo(
    () => getEmailAccDocId(activeEmail) || String(user?.uid || "-"),
    [activeEmail, user?.uid]
  );

  const currentDevice = useMemo(() => {
    try {
      return detectClientDeviceInfo();
    } catch {
      return {
        deviceType: "Desktop / Laptop" as const,
        deviceModel: "Perangkat Web",
        osName: "-",
        browserName: "Browser",
      };
    }
  }, []);

  const currentDeviceLabel =
    currentDevice.deviceType === "Mobile"
      ? "Handphone"
      : currentDevice.deviceType === "Tablet"
      ? "Tablet"
      : "Laptop / PC";

  const DeviceIcon =
    currentDevice.deviceType === "Mobile"
      ? Smartphone
      : currentDevice.deviceType === "Tablet"
      ? Tablet
      : Monitor;

  const initials = getInitials(displayName, activeEmail);
  const avatarColor = getPaletteForSeed(activeEmail || displayName);
  const photoURL =
    typeof user?.photoURL === "string" && user.photoURL.trim()
      ? user.photoURL.trim()
      : typeof userProfile?.photoURL === "string" && userProfile.photoURL.trim()
      ? userProfile.photoURL.trim()
      : null;

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [menuOpen]);

  const handleCopyDashboardId = async () => {
    try {
      await navigator.clipboard.writeText(canonicalDashboardId);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 1800);
    } catch {}
  };

  if (variant === "mobile") {
    return (
      <div className="w-full space-y-2.5">
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <TenantAvatar
              photoURL={photoURL}
              initials={initials}
              colorClass={avatarColor}
              size="md"
              isActive={isAccessActive && isVerified}
              displayName={displayName}
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1 min-w-0">
                <span className="text-xs font-bold text-slate-900 truncate">
                  {displayName}
                </span>
                {isVerified && (
                  <BadgeCheck
                    className="w-3.5 h-3.5 text-emerald-600 shrink-0"
                    aria-label="Email aktif terverifikasi"
                  />
                )}
              </div>
              <p className="text-[11px] font-medium text-slate-600 truncate">
                {activeEmail || "Akun Terhubung"}
              </p>
              <p className="text-[10px] text-slate-400 truncate mt-0.5">
                {roleLabel}
                {resolvedSppg ? ` · ${resolvedSppg}` : ""}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onSignOut}
            className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0 transition"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Keluar</span>
          </button>
        </div>

        <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-[10px] text-slate-500">
          <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
            <DeviceIcon className="w-3 h-3 text-emerald-600 shrink-0" />
            <span className="truncate">
              1 Dashboard Aktif · {currentDeviceLabel} ({currentDevice.osName})
            </span>
          </span>
          <button
            type="button"
            onClick={onSyncNow}
            disabled={isSyncing || isLoading}
            className="inline-flex items-center gap-1 text-indigo-700 font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${isSyncing ? "animate-spin" : ""}`} />
            <span>Sinkron</span>
          </button>
        </div>

        {emailMismatch && (
          <div className="px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-[10px] text-amber-900 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            <span>Email login & profil berbeda. Silakan keluar lalu masuk kembali.</span>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col items-end relative">
      {menuOpen && (
        <div
          className="fixed inset-0 z-40"
          onClick={() => setMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      <span className="text-[10px] text-slate-300/90 font-semibold tracking-wider uppercase leading-none mb-1.5 inline-flex items-center gap-1 select-none">
        <span
          className={`w-1.5 h-1.5 rounded-full ${
            isAccessActive && isVerified ? "bg-emerald-400" : "bg-amber-400"
          }`}
        />
        <span>{isVerified ? "Email Aktif · Terverifikasi" : "Pengguna Aktif"}</span>
      </span>

      <div className="flex items-center gap-1 bg-white/95 backdrop-blur-sm border border-white/60 pl-2 pr-1.5 py-1 rounded-full shadow-md relative z-50">
        {/* Clickable Tenant Profile Trigger */}
        <button
          type="button"
          onClick={() => setMenuOpen((prev) => !prev)}
          aria-expanded={menuOpen}
          aria-haspopup="dialog"
          title={`Lihat verifikasi akun & dashboard tunggal untuk ${activeEmail}`}
          className="flex items-center gap-2 pr-1.5 py-0.5 rounded-full hover:bg-slate-100/80 transition cursor-pointer text-left max-w-[260px]"
        >
          <TenantAvatar
            photoURL={photoURL}
            initials={initials}
            colorClass={avatarColor}
            size="sm"
            isActive={isAccessActive && isVerified}
            displayName={displayName}
          />
          <div className="min-w-0 leading-tight">
            <div className="flex items-center gap-1 min-w-0">
              <span className="text-xs font-bold text-slate-900 truncate max-w-[140px]">
                {displayName}
              </span>
              {isVerified && (
                <BadgeCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              )}
            </div>
            <div className="text-[10px] font-medium text-slate-500 truncate max-w-[175px]">
              {activeEmail}
            </div>
          </div>
          <ChevronDown
            className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform ${
              menuOpen ? "rotate-180" : ""
            }`}
          />
        </button>

        <span className="w-px h-5 bg-slate-200 shrink-0" aria-hidden="true" />

        <button
          type="button"
          onClick={onSyncNow}
          disabled={isSyncing || isLoading}
          title="Sinkronkan 1 dashboard lintas HP, Tablet, dan Laptop sekarang"
          className="px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 rounded-full text-indigo-700 text-[11px] font-semibold transition inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-3 h-3 ${isSyncing ? "animate-spin" : ""}`} />
          <span>Sinkron</span>
        </button>

        <button
          type="button"
          onClick={onSignOut}
          title="Keluar dari akun ini"
          aria-label="Keluar akun"
          className="p-1.5 hover:bg-rose-50 rounded-full text-rose-600 transition inline-flex items-center justify-center cursor-pointer shrink-0"
        >
          <LogOut className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Verification & Single-Dashboard Popover */}
      {menuOpen && (
        <div
          role="dialog"
          aria-label="Verifikasi Akun dan Dashboard Aktif"
          className="absolute right-0 top-full mt-2 w-[330px] bg-white rounded-2xl border border-slate-200 shadow-2xl text-slate-800 z-50 overflow-hidden"
        >
          {/* Tenant Identity Header */}
          <div className="p-4 border-b border-slate-100 flex items-start gap-3">
            <TenantAvatar
              photoURL={photoURL}
              initials={initials}
              colorClass={avatarColor}
              size="lg"
              isActive={isAccessActive && isVerified}
              displayName={displayName}
            />
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex items-center gap-1.5">
                <h3 className="text-sm font-bold text-slate-900 truncate">
                  {displayName}
                </h3>
                {isVerified && (
                  <BadgeCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                )}
              </div>
              <p className="text-xs font-medium text-slate-700 break-all">
                {activeEmail || "-"}
              </p>
              <p className="text-[11px] text-slate-500 truncate">
                {roleLabel}
                {resolvedSppg ? ` · ${resolvedSppg}` : ""}
              </p>
            </div>
          </div>

          {emailMismatch && (
            <div className="mx-3 mt-3 px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                Email login (<strong>{authEmail}</strong>) tidak cocok dengan profil (
                <strong>{profileEmail}</strong>). Keluar lalu masuk ulang untuk menyamakan sesi.
              </span>
            </div>
          )}

          {/* Account & Single Dashboard Details */}
          <div className="p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500">Status Email</span>
              <span
                className={`font-semibold inline-flex items-center gap-1 ${
                  isVerified && isAccessActive ? "text-emerald-700" : "text-amber-700"
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                {isVerified && isAccessActive ? "Aktif & Terverifikasi" : "Perlu Verifikasi"}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500">Masa Akses</span>
              <span className="font-semibold text-slate-800 tabular-nums">{expiryLabel}</span>
            </div>

            <div className="pt-2.5 border-t border-slate-100 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1.5">
                  <Laptop className="w-3.5 h-3.5 text-emerald-600" />
                  1 Dashboard Terpadu Lintas Perangkat
                </span>
              </div>

              <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-2.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-slate-500">ID Dashboard Email</span>
                  <button
                    type="button"
                    onClick={handleCopyDashboardId}
                    className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-800 font-medium cursor-pointer"
                    title="Salin ID Dashboard tunggal email ini"
                  >
                    {copiedId ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-600" />
                        <span className="text-emerald-600">Disalin</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Salin</span>
                      </>
                    )}
                  </button>
                </div>
                <p className="font-mono text-[10px] text-slate-700 break-all leading-snug">
                  {canonicalDashboardId}
                </p>

                <div className="pt-1.5 border-t border-slate-200/70 flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-slate-500 inline-flex items-center gap-1">
                    <DeviceIcon className="w-3 h-3 text-slate-400" />
                    Perangkat ini
                  </span>
                  <span className="font-medium text-slate-800 truncate max-w-[175px]">
                    {currentDeviceLabel} · {currentDevice.browserName}
                  </span>
                </div>

                {userProfile?.lastDeviceLabel && (
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-slate-500">Terakhir aktif</span>
                    <span className="text-slate-600 truncate max-w-[175px]">
                      {String(userProfile.lastDeviceLabel)}
                    </span>
                  </div>
                )}
              </div>

              <p className="text-[11px] text-slate-500 leading-relaxed">
                Login dari handphone, tablet, atau laptop dengan email ini selalu membuka 1 dashboard yang sama.
              </p>
            </div>
          </div>

          {/* Popover Actions */}
          <div className="px-3 py-2.5 bg-slate-50 border-t border-slate-100 flex items-center gap-1.5">
            {onOpenProfile && (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenProfile();
                }}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-2 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 transition cursor-pointer"
              >
                <User className="w-3.5 h-3.5 text-slate-500" />
                <span>Profil SPPG</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onSyncNow();
              }}
              disabled={isSyncing || isLoading}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-2 bg-emerald-600 hover:bg-emerald-700 rounded-lg text-xs font-semibold text-white transition cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? "animate-spin" : ""}`} />
              <span>Sinkron</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onSignOut();
              }}
              title="Keluar akun"
              className="p-2 bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-200 rounded-lg text-rose-600 transition cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
