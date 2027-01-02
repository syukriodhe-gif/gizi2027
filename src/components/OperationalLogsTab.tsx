/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertCircle,
  Building2,
  CheckCircle2,
  CloudOff,
  Loader2,
  RefreshCw,
  Send,
  ShieldCheck,
  Wifi,
} from "lucide-react";
import {
  fetchTenantRecordsRls,
  flushOfflineOperationalQueue,
  getPendingOfflineQueueCount,
  saveOperationalRecordIdempotent,
  type OperationalLogRecord,
  type TenantInfo,
} from "../lib/tenantClient";
import { canWriteOperationalLogs, getRoleLabel } from "../lib/permissions";

interface OperationalLogsTabProps {
  activeTenant: TenantInfo | null;
  getIdToken: () => Promise<string | null>;
  userEmail?: string;
  isCloudActive: boolean;
  onNotify?: (message: string, tone?: "success" | "error") => void;
}

const LOG_MODULES = [
  { id: "menu", label: "Input Menu" },
  { id: "haccp", label: "HACCP" },
  { id: "suhu", label: "Suhu & Penyimpanan" },
  { id: "stok", label: "Stok / Bahan" },
  { id: "ikss", label: "Menu IKSS" },
  { id: "sop", label: "Form SOP" },
] as const;

const MODULE_LABEL_MAP: Record<string, string> = Object.fromEntries(
  LOG_MODULES.map((m) => [m.id, m.label])
);

const getTodayIso = (): string => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

const formatDateTimeId = (iso?: string | null): string => {
  if (!iso) return "-";
  try {
    return new Date(iso).toLocaleString("id-ID", {
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return iso;
  }
};

export const OperationalLogsTab: React.FC<OperationalLogsTabProps> = ({
  activeTenant,
  getIdToken,
  userEmail,
  isCloudActive,
  onNotify,
}) => {
  const [records, setRecords] = useState<OperationalLogRecord[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [filterModule, setFilterModule] = useState<string>("all");
  const [filterDate, setFilterDate] = useState<string>("");

  const [moduleInput, setModuleInput] = useState<string>("haccp");
  const [dateInput, setDateInput] = useState<string>(getTodayIso);
  const [titleInput, setTitleInput] = useState<string>("");
  const [metricInput, setMetricInput] = useState<string>("");
  const [notesInput, setNotesInput] = useState<string>("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [pendingQueueCount, setPendingQueueCount] = useState<number>(() =>
    getPendingOfflineQueueCount()
  );
  const [isFlushingQueue, setIsFlushingQueue] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true
  );

  const canWrite = canWriteOperationalLogs(activeTenant?.role);

  useEffect(() => {
    const syncQueueCount = () => setPendingQueueCount(getPendingOfflineQueueCount());
    const onOnline = () => {
      setIsOnline(true);
      syncQueueCount();
    };
    const onOffline = () => {
      setIsOnline(false);
      syncQueueCount();
    };
    window.addEventListener("sisper:ops-queue-changed", syncQueueCount);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("sisper:ops-queue-changed", syncQueueCount);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  const loadRecords = useCallback(async () => {
    if (!isCloudActive || !activeTenant?.id) {
      setRecords([]);
      return;
    }
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const token = await getIdToken();
      if (!token) {
        setErrorMsg("Sesi login belum siap. Muat ulang halaman atau masuk kembali.");
        return;
      }
      const res = await fetchTenantRecordsRls(token, {
        tenantId: activeTenant.id,
        module: filterModule !== "all" ? filterModule : undefined,
        logDate: filterDate || undefined,
        limit: 80,
      });
      if (!res.ok) {
        setErrorMsg(res.error || "Gagal mengambil log operasional dari Neon PostgreSQL.");
        return;
      }
      setRecords(res.records);
    } finally {
      setIsLoading(false);
    }
  }, [isCloudActive, activeTenant?.id, filterModule, filterDate, getIdToken]);

  useEffect(() => {
    void loadRecords();
  }, [loadRecords]);

  const handleFlushQueue = async () => {
    setIsFlushingQueue(true);
    setErrorMsg(null);
    try {
      const token = await getIdToken();
      if (!token) {
        setErrorMsg("Sesi login belum siap untuk mengirim ulang antrean.");
        return;
      }
      const res = await flushOfflineOperationalQueue(token);
      setPendingQueueCount(res.remaining);
      if (res.flushed > 0) {
        onNotify?.(`${res.flushed} catatan offline berhasil dikirim ke Neon PostgreSQL.`, "success");
        await loadRecords();
      } else if (res.remaining > 0) {
        setErrorMsg("Sebagian antrean masih tertunda karena sinyal/server belum siap.");
      }
    } finally {
      setIsFlushingQueue(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenant?.id || !canWrite) return;
    const summary = titleInput.trim();
    if (summary.length < 2) {
      setErrorMsg("Judul / ringkasan catatan minimal 2 karakter.");
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      const token = await getIdToken();
      if (!token) {
        setErrorMsg("Sesi login belum siap. Silakan coba lagi.");
        return;
      }
      const res = await saveOperationalRecordIdempotent(token, {
        tenantId: activeTenant.id,
        module: moduleInput,
        logDate: dateInput || getTodayIso(),
        payload: {
          ringkasan: summary,
          nilai: metricInput.trim(),
          catatan: notesInput.trim(),
          userEmail: userEmail || "",
          recordedAt: new Date().toISOString(),
        },
      });
      if (!res.ok) {
        setErrorMsg(res.error || "Gagal menyimpan log operasional.");
        return;
      }
      setTitleInput("");
      setMetricInput("");
      setNotesInput("");
      setPendingQueueCount(getPendingOfflineQueueCount());
      if (res.queued) {
        onNotify?.(
          "Koneksi lemah — catatan disimpan ke antrean offline dan akan dikirim otomatis saat online.",
          "success"
        );
      } else {
        onNotify?.("Catatan operasional tersimpan langsung ke Neon PostgreSQL.", "success");
        await loadRecords();
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isCloudActive) {
    return (
      <div className="max-w-2xl mx-auto py-8">
        <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center space-y-3 shadow-2xs">
          <CloudOff className="w-10 h-10 text-slate-300 mx-auto" />
          <h2 className="text-lg font-extrabold text-slate-900">
            Log Operasional Lintas Perangkat
          </h2>
          <p className="text-xs text-slate-600 leading-relaxed">
            Masuk dengan akun Google Anda agar catatan menu, HACCP, suhu, dan stok langsung
            tersimpan terisolasi per unit di Neon PostgreSQL dan sinkron otomatis di HP, tablet,
            dan laptop.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Header Summary */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <Activity className="w-5 h-5 text-indigo-600 shrink-0" />
            <h2 className="text-lg sm:text-xl font-extrabold text-slate-900">
              Log Operasional Multi-Tenant
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
              <Building2 className="w-3.5 h-3.5 text-emerald-600" />
              {activeTenant ? activeTenant.name : "Memuat unit aktif..."}
            </span>
            {activeTenant && (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-700">
                <ShieldCheck className="w-3.5 h-3.5" />
                Peran: {getRoleLabel(activeTenant.role)}
              </span>
            )}
            <span
              className={`inline-flex items-center gap-1 text-[11px] font-bold ${
                isOnline ? "text-emerald-700" : "text-amber-700"
              }`}
            >
              {isOnline ? <Wifi className="w-3.5 h-3.5" /> : <CloudOff className="w-3.5 h-3.5" />}
              {isOnline ? "Online" : "Offline (Antrean Aktif)"}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {pendingQueueCount > 0 && (
            <button
              type="button"
              onClick={() => void handleFlushQueue()}
              disabled={isFlushingQueue || !isOnline}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {isFlushingQueue ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
              Kirim Antrean ({pendingQueueCount})
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadRecords()}
            disabled={isLoading || !activeTenant}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
            Segarkan dari Neon
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Form Input */}
        <div className="lg:col-span-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-2xs space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900">Catat Aktivitas Baru</h3>
            {!activeTenant ? (
              <p className="text-xs text-slate-500">
                Unit aktif sedang dimuat dari server. Pastikan koneksi Neon PostgreSQL aktif.
              </p>
            ) : !canWrite ? (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
                Akun Anda memiliki peran <strong>Viewer</strong> (hanya baca) pada unit ini.
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-600">Modul</label>
                    <select
                      value={moduleInput}
                      onChange={(e) => setModuleInput(e.target.value)}
                      className="w-full min-h-[40px] px-2.5 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      {LOG_MODULES.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-600">Tanggal</label>
                    <input
                      type="date"
                      value={dateInput}
                      onChange={(e) => setDateInput(e.target.value)}
                      className="w-full min-h-[40px] px-2.5 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600">
                    Ringkasan / Aktivitas
                  </label>
                  <input
                    type="text"
                    value={titleInput}
                    onChange={(e) => setTitleInput(e.target.value)}
                    placeholder="Misal: Cek suhu chiller bahan basah"
                    maxLength={140}
                    className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600">
                    Nilai / Parameter (Opsional)
                  </label>
                  <input
                    type="text"
                    value={metricInput}
                    onChange={(e) => setMetricInput(e.target.value)}
                    placeholder="Misal: 4°C / 25 kg / Sesuai"
                    maxLength={80}
                    className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600">
                    Catatan Lapangan (Opsional)
                  </label>
                  <textarea
                    value={notesInput}
                    onChange={(e) => setNotesInput(e.target.value)}
                    rows={3}
                    maxLength={500}
                    placeholder="Detail temuan, koreksi, atau keterangan tambahan..."
                    className="w-full p-2.5 rounded-lg border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full min-h-[42px] rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {isSubmitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  Simpan ke Neon PostgreSQL
                </button>
                <p className="text-[10px] text-slate-500 leading-snug">
                  Setiap catatan diberi kunci anti-duplikasi otomatis sehingga aman dikirim ulang
                  dari area sinyal lemah.
                </p>
              </form>
            )}
          </div>
        </div>

        {/* Live Records List */}
        <div className="lg:col-span-8">
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-2xs space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <h3 className="text-sm font-extrabold text-slate-900">
                Riwayat Unit Aktif ({records.length})
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={filterModule}
                  onChange={(e) => setFilterModule(e.target.value)}
                  className="min-h-[38px] px-2.5 rounded-lg border border-slate-300 text-xs bg-white"
                >
                  <option value="all">Semua Modul</option>
                  {LOG_MODULES.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  value={filterDate}
                  onChange={(e) => setFilterDate(e.target.value)}
                  className="min-h-[38px] px-2.5 rounded-lg border border-slate-300 text-xs bg-white"
                />
                {filterDate && (
                  <button
                    type="button"
                    onClick={() => setFilterDate("")}
                    className="text-xs font-bold text-slate-500 hover:text-slate-800 px-2 cursor-pointer"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>

            {isLoading ? (
              <div className="space-y-2">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="h-16 rounded-xl bg-slate-100 animate-pulse" />
                ))}
              </div>
            ) : records.length === 0 ? (
              <div className="p-8 rounded-xl bg-slate-50 border border-dashed border-slate-300 text-center space-y-1.5">
                <p className="text-xs font-bold text-slate-700">Belum ada catatan operasional</p>
                <p className="text-[11px] text-slate-500">
                  Data yang ditambahkan dari HP, tablet, atau laptop pada unit ini akan tampil di
                  sini secara terisolasi.
                </p>
              </div>
            ) : (
              <div className="space-y-2 max-h-[460px] overflow-y-auto pr-0.5">
                {records.map((rec) => {
                  const p = rec.payload || {};
                  const summary = String(p.ringkasan || p.summary || "Catatan operasional");
                  const value = p.nilai ? String(p.nilai) : "";
                  const notes = p.catatan ? String(p.catatan) : "";
                  const author = String(p.userEmail || rec.createdBy || "");
                  return (
                    <div
                      key={rec.id}
                      className="p-3.5 rounded-xl border border-slate-200 hover:border-indigo-200 hover:bg-indigo-50/20 transition space-y-1"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-700">
                              {MODULE_LABEL_MAP[rec.module] || rec.module}
                            </span>
                            {rec.logDate && (
                              <span className="text-[10px] font-semibold text-slate-400">
                                · {rec.logDate}
                              </span>
                            )}
                          </div>
                          <div className="text-xs font-bold text-slate-900 mt-0.5">{summary}</div>
                        </div>
                        {value && (
                          <span className="text-xs font-extrabold text-emerald-700 shrink-0">
                            {value}
                          </span>
                        )}
                      </div>
                      {notes && <p className="text-[11px] text-slate-600 leading-snug">{notes}</p>}
                      <div className="text-[10px] text-slate-400 pt-0.5 flex flex-wrap items-center justify-between gap-1">
                        <span>{author}</span>
                        <span>{formatDateTimeId(rec.updatedAt)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default OperationalLogsTab;
