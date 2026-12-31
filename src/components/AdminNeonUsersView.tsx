import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Database,
  Loader2,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  UserCheck,
  UserX,
  Clock,
} from "lucide-react";
import { getActiveFirebaseIdToken } from "../lib/firebase";
import { isMainAdminEmail } from "../context/AuthContext";
import { NeonSetupCard } from "./NeonSetupCard";

export interface NeonAdminUserRow {
  id: string;
  email: string;
  displayName: string;
  namaSppg: string;
  role: "USER" | "ADMIN";
  approvalStatus: "menunggu" | "aktif" | "diblokir";
  note: string;
  partitionCount: number;
  lastLoginAt: string | null;
  lastSavedAt: string | null;
  approvedAt: string | null;
  approvedBy: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

interface AdminNeonUsersViewProps {
  isMainAdmin: boolean;
  onSyncAllToNeon?: () => Promise<{
    ok: boolean;
    syncedCount?: number;
    projectedRows?: number;
    neonOk?: boolean;
    error?: string;
  }>;
  onNotify?: (type: "success" | "error" | "info", text: string) => void;
  onUserUpdated?: () => void;
}

const formatTimeId = (iso?: string | null): string => {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
};

export const AdminNeonUsersView: React.FC<AdminNeonUsersViewProps> = ({
  isMainAdmin,
  onSyncAllToNeon,
  onNotify,
  onUserUpdated,
}) => {
  const [users, setUsers] = useState<NeonAdminUserRow[]>([]);
  const [configured, setConfigured] = useState<boolean>(true);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [search, setSearch] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<"semua" | "menunggu" | "aktif" | "diblokir">(
    "semua"
  );

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const token = await getActiveFirebaseIdToken(false).catch(() => null);
      if (!token) {
        setErrorMsg("Sesi login Admin diperlukan untuk membaca daftar pengguna Neon.");
        return;
      }
      const res = await fetch("/api/admin/neon-users", {
        method: "GET",
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        configured?: boolean;
        users?: NeonAdminUserRow[];
        error?: string;
      } | null;
      if (!json) {
        setErrorMsg("Gagal membaca respons server Neon.");
        return;
      }
      setConfigured(json.configured !== false);
      if (json.ok) {
        setUsers(Array.isArray(json.users) ? json.users : []);
      } else {
        setUsers([]);
        setErrorMsg(
          json.error ||
            (json.configured === false
              ? "DATABASE_URL Neon Console belum diatur di Environment Variables server."
              : "Gagal memuat daftar pengguna dari Neon Console.")
        );
      }
    } catch {
      setErrorMsg("Koneksi ke server gagal saat memuat pengguna Neon Console.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const handleUpdateAccess = async (
    row: NeonAdminUserRow,
    patch: { approvalStatus?: "menunggu" | "aktif" | "diblokir"; role?: "USER" | "ADMIN"; note?: string }
  ) => {
    setBusyUserId(row.id);
    try {
      const token = await getActiveFirebaseIdToken(true).catch(() => null);
      if (!token) {
        onNotify?.("error", "Sesi login Admin diperlukan.");
        return;
      }
      const res = await fetch("/api/admin/neon-users/access", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          userId: row.id,
          email: row.email,
          ...patch,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        user?: NeonAdminUserRow;
        error?: string;
      } | null;
      if (res.ok && json?.ok && json.user) {
        setUsers((prev) =>
          prev.map((item) =>
            item.id === row.id ? { ...item, ...json.user } : item
          )
        );
        const statusLabel =
          patch.approvalStatus === "aktif"
            ? "dikonfirmasi (Aktif)"
            : patch.approvalStatus === "diblokir"
              ? "diblokir"
              : patch.approvalStatus === "menunggu"
                ? "ditangguhkan (Menunggu)"
                : patch.role
                  ? `diubah menjadi ${patch.role}`
                  : "diperbarui";
        onNotify?.("success", `${row.email} berhasil ${statusLabel} di Neon Console.`);
        onUserUpdated?.();
      } else {
        onNotify?.(
          "error",
          json?.error || "Gagal memperbarui akses pengguna di Neon Console."
        );
      }
    } catch {
      onNotify?.("error", "Koneksi gagal saat memperbarui akses pengguna.");
    } finally {
      setBusyUserId(null);
    }
  };

  const counts = useMemo(() => {
    const out = { semua: users.length, menunggu: 0, aktif: 0, diblokir: 0 };
    for (const u of users) {
      if (u.approvalStatus === "aktif") out.aktif += 1;
      else if (u.approvalStatus === "diblokir") out.diblokir += 1;
      else out.menunggu += 1;
    }
    return out;
  }, [users]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (statusFilter !== "semua" && u.approvalStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        u.email.toLowerCase().includes(q) ||
        u.displayName.toLowerCase().includes(q) ||
        u.namaSppg.toLowerCase().includes(q)
      );
    });
  }, [users, search, statusFilter]);

  return (
    <section className="space-y-5">
      {/* Neon Console Connection & Table Status (moved inside Admin Panel) */}
      <NeonSetupCard isAdminUser={true} onSyncAllToNeon={onSyncAllToNeon} />

      {/* Neon Registered Users & Confirmation Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-900">
                Daftar Akun Terdaftar di Neon Console
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Setiap email aktif yang berhasil login otomatis masuk ke tabel{" "}
                <code className="px-1 py-0.5 rounded bg-slate-100 text-slate-700">users</code>{" "}
                di Neon Console. Konfirmasi di sini untuk membuka akses dashboard mereka.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadUsers()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-50 shrink-0 self-start lg:self-auto"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>{loading ? "Memuat..." : "Muat Ulang Neon"}</span>
          </button>
        </div>

        {/* Filters & Search */}
        <div className="px-4 py-3 sm:px-5 border-b border-slate-100 bg-slate-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "semua", label: "Semua", count: counts.semua },
                { id: "menunggu", label: "Menunggu ACC", count: counts.menunggu },
                { id: "aktif", label: "Aktif", count: counts.aktif },
                { id: "diblokir", label: "Diblokir", count: counts.diblokir },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer tabular-nums ${
                  statusFilter === f.id
                    ? "bg-slate-900 text-white"
                    : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-100"
                }`}
              >
                {f.label} ({f.count})
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari email, nama, atau SPPG..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
            />
          </div>
        </div>

        {!configured && (
          <div className="m-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span>
              <strong>Neon Console belum terhubung di server ini.</strong> Tambahkan variabel{" "}
              <code className="px-1 py-0.5 rounded bg-amber-100">DATABASE_URL</code> dari Neon
              Console (branch <code className="px-1 py-0.5 rounded bg-amber-100">main</code>) ke
              Environment Variables server Vercel/AI Studio, lalu muat ulang halaman.
            </span>
          </div>
        )}

        {configured && errorMsg && (
          <div className="m-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-900 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {loading && users.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
            <span>Membaca daftar pengguna dari Neon Console...</span>
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            {configured
              ? "Belum ada pengguna yang cocok di Neon Console."
              : "Data pengguna akan tampil otomatis setelah DATABASE_URL terhubung."}
          </div>
        ) : (
          <div className="divide-y divide-slate-100 overflow-x-auto">
            {filteredUsers.map((row) => {
              const protectedMain = isMainAdminEmail(row.email);
              const isBusy = busyUserId === row.id;
              return (
                <div
                  key={row.id}
                  className="px-4 py-3.5 sm:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-slate-50/60 transition"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                        {row.email || row.id}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                          row.role === "ADMIN"
                            ? "bg-indigo-100 text-indigo-800"
                            : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {row.role === "ADMIN" && <Shield className="w-3 h-3" />}
                        {protectedMain ? "ADMIN UTAMA" : row.role}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                          row.approvalStatus === "aktif"
                            ? "bg-emerald-100 text-emerald-800"
                            : row.approvalStatus === "diblokir"
                              ? "bg-rose-100 text-rose-800"
                              : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {row.approvalStatus === "aktif" ? (
                          <CheckCircle2 className="w-3 h-3" />
                        ) : row.approvalStatus === "diblokir" ? (
                          <UserX className="w-3 h-3" />
                        ) : (
                          <Clock className="w-3 h-3" />
                        )}
                        {row.approvalStatus === "aktif"
                          ? "Aktif"
                          : row.approvalStatus === "diblokir"
                            ? "Diblokir"
                            : "Menunggu ACC"}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500 tabular-nums">
                      <span>
                        Nama: <strong className="text-slate-700">{row.displayName || "—"}</strong>
                      </span>
                      {row.namaSppg && (
                        <span>
                          SPPG: <strong className="text-slate-700">{row.namaSppg}</strong>
                        </span>
                      )}
                      <span>
                        Data Neon:{" "}
                        <strong className="text-slate-800">{row.partitionCount} partisi</strong>
                      </span>
                      <span>Login terakhir: {formatTimeId(row.lastLoginAt || row.createdAt)}</span>
                      {row.lastSavedAt && <span>Simpan terakhir: {formatTimeId(row.lastSavedAt)}</span>}
                    </div>
                  </div>

                  {!protectedMain && (
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {row.approvalStatus !== "aktif" && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void handleUpdateAccess(row, {
                              approvalStatus: "aktif",
                              note: "Dikonfirmasi Admin via Panel Admin",
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                        >
                          {isBusy ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <UserCheck className="w-3 h-3" />
                          )}
                          <span>ACC &amp; Aktifkan</span>
                        </button>
                      )}
                      {row.approvalStatus === "aktif" && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void handleUpdateAccess(row, {
                              approvalStatus: "menunggu",
                              note: "Ditangguhkan sementara oleh Admin",
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                        >
                          <Clock className="w-3 h-3" />
                          <span>Tangguhkan</span>
                        </button>
                      )}
                      {row.approvalStatus !== "diblokir" && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void handleUpdateAccess(row, {
                              approvalStatus: "diblokir",
                              note: "Diblokir oleh Admin",
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                        >
                          <UserX className="w-3 h-3" />
                          <span>Blokir</span>
                        </button>
                      )}
                      {isMainAdmin && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void handleUpdateAccess(row, {
                              role: row.role === "ADMIN" ? "USER" : "ADMIN",
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                        >
                          <ShieldCheck className="w-3 h-3 text-indigo-600" />
                          <span>{row.role === "ADMIN" ? "Ubah ke User" : "Jadikan Admin"}</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};

export default AdminNeonUsersView;
