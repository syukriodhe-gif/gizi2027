/**
 * Responsive TenantSwitcher
 * - Laptop & tablet: compact dropdown button in header
 * - Mobile: touch-friendly bottom sheet with safe-area padding
 * Active tenant is ALWAYS driven by server state (/api/tenant/context),
 * never read from localStorage or VITE_TENANT_ID.
 */

import React, { useState, useRef, useEffect } from "react";
import { Building2, Check, ChevronDown, Plus, X, Loader2 } from "lucide-react";
import type { TenantInfo } from "../lib/tenantClient";

interface TenantSwitcherProps {
  activeTenant: TenantInfo | null;
  tenants: TenantInfo[];
  loading?: boolean;
  onSelectTenant: (tenantId: string) => Promise<void>;
  onCreateTenant: (name: string, idSppg?: string) => Promise<{ ok: boolean; error?: string }>;
  variant?: "header" | "mobile";
}

const ROLE_LABELS: Record<string, string> = {
  owner: "Owner",
  admin: "Admin",
  supervisor: "Supervisor",
  member: "Anggota",
  viewer: "Viewer",
};

export const TenantSwitcher: React.FC<TenantSwitcherProps> = ({
  activeTenant,
  tenants,
  loading = false,
  onSelectTenant,
  onCreateTenant,
  variant = "header",
}) => {
  const [open, setOpen] = useState(false);
  const [switchingId, setSwitchingId] = useState<string | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newName, setNewName] = useState("");
  const [newIdSppg, setNewIdSppg] = useState("");
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || variant === "mobile") return;
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setShowCreateForm(false);
        setFormError(null);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [open, variant]);

  if (!activeTenant && tenants.length === 0 && !loading) {
    return null;
  }

  const handleSelect = async (tenantId: string) => {
    if (tenantId === activeTenant?.id) {
      setOpen(false);
      return;
    }
    setSwitchingId(tenantId);
    setFormError(null);
    try {
      await onSelectTenant(tenantId);
      setOpen(false);
    } finally {
      setSwitchingId(null);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newName.trim();
    if (clean.length < 2) {
      setFormError("Nama unit/SPPG minimal 2 karakter.");
      return;
    }
    setCreating(true);
    setFormError(null);
    try {
      const res = await onCreateTenant(clean, newIdSppg.trim() || undefined);
      if (res.ok) {
        setNewName("");
        setNewIdSppg("");
        setShowCreateForm(false);
        setOpen(false);
      } else {
        setFormError(res.error || "Gagal menambahkan unit SPPG.");
      }
    } finally {
      setCreating(false);
    }
  };

  const renderPanelContent = () => (
    <div className="space-y-2">
      <div className="px-1 flex items-center justify-between">
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
          Unit / Tenant Aktif
        </span>
        {variant === "mobile" && (
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              setShowCreateForm(false);
              setFormError(null);
            }}
            className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer"
            aria-label="Tutup pemilih tenant"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="space-y-1 max-h-60 overflow-y-auto">
        {tenants.map((t) => {
          const isActive = t.id === activeTenant?.id;
          const isBusy = switchingId === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => void handleSelect(t.id)}
              disabled={isBusy}
              className={`w-full min-h-[44px] px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-left transition cursor-pointer ${
                isActive
                  ? "bg-indigo-50 border border-indigo-200 text-indigo-900"
                  : "bg-white hover:bg-slate-50 border border-slate-200 text-slate-800"
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="text-xs font-bold truncate">{t.name}</div>
                <div className="text-[10px] text-slate-500 truncate">
                  {t.idSppg ? `ID: ${t.idSppg} · ` : ""}
                  {ROLE_LABELS[t.role] || t.role}
                </div>
              </div>
              {isBusy ? (
                <Loader2 className="w-4 h-4 animate-spin text-indigo-600 shrink-0" />
              ) : isActive ? (
                <Check className="w-4 h-4 text-indigo-600 shrink-0" />
              ) : null}
            </button>
          );
        })}
      </div>

      {!showCreateForm ? (
        <button
          type="button"
          onClick={() => {
            setShowCreateForm(true);
            setFormError(null);
          }}
          className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-dashed border-slate-300 hover:border-indigo-400 hover:bg-indigo-50/50 text-slate-700 hover:text-indigo-700 text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          Tambah Unit SPPG
        </button>
      ) : (
        <form onSubmit={handleCreate} className="pt-2 border-t border-slate-200 space-y-2">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Nama SPPG / Unit baru"
            maxLength={120}
            className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-300 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          <input
            type="text"
            value={newIdSppg}
            onChange={(e) => setNewIdSppg(e.target.value)}
            placeholder="ID SPPG (opsional)"
            maxLength={64}
            className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-300 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          {formError && <p className="text-[11px] text-rose-600 font-medium">{formError}</p>}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setShowCreateForm(false);
                setFormError(null);
              }}
              className="flex-1 min-h-[40px] rounded-lg border border-slate-300 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={creating}
              className="flex-1 min-h-[40px] rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {creating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Simpan
            </button>
          </div>
        </form>
      )}
    </div>
  );

  if (variant === "mobile") {
    return (
      <>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-left cursor-pointer"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Building2 className="w-4 h-4 text-indigo-600 shrink-0" />
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Unit Aktif (Cloud)
              </div>
              <div className="text-xs font-bold text-slate-800 truncate">
                {loading ? "Memuat unit..." : activeTenant?.name || "Pilih Unit"}
              </div>
            </div>
          </div>
          <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
        </button>

        {open && (
          <div
            className="fixed inset-0 z-[120] bg-slate-900/50 flex items-end justify-center md:hidden"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setOpen(false);
                setShowCreateForm(false);
                setFormError(null);
              }
            }}
          >
            <div
              className="w-full max-w-lg bg-white rounded-t-2xl p-4 shadow-2xl border-t border-slate-200"
              style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}
            >
              {renderPanelContent()}
            </div>
          </div>
        )}
      </>
    );
  }

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="Pilih atau tambah unit SPPG (tersinkron lintas perangkat)"
        className="min-h-[38px] max-w-[200px] px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer"
      >
        <Building2 className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
        <span className="truncate">
          {loading ? "Memuat..." : activeTenant?.name || "Unit SPPG"}
        </span>
        <ChevronDown className="w-3.5 h-3.5 text-white/70 shrink-0" />
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-72 bg-white rounded-2xl shadow-xl border border-slate-200 p-3 z-[100] text-slate-800">
          {renderPanelContent()}
        </div>
      )}
    </div>
  );
};

export default TenantSwitcher;
