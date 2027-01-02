/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Database,
  ExternalLink,
  FileSpreadsheet,
  Link2,
  Loader2,
  LogOut,
  Plus,
  RefreshCw,
  ShieldCheck,
  Table2,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import {
  buildWorkspaceSheetRows,
  clearSheetDataRows,
  clearSheetsSession,
  connectGoogleSheets,
  createDatabaseSpreadsheet,
  DATABASE_SCHEMA_TABS,
  ensureDatabaseSchema,
  extractSpreadsheetId,
  getSheetsSession,
  listAppDatabaseSpreadsheets,
  readDatabaseFromSheets,
  SheetsApiError,
  syncWorkspaceSnapshotToSheets,
  type DatabaseReadResult,
  type SheetsSessionInfo,
  type SheetsWorkspaceSnapshot,
  type SpreadsheetSummary,
} from "../lib/googleSheetsDb";
import type { FoodCostDay, HariPM, MasterMenu, SPPGProfile } from "../types";

interface GoogleSheetsDbTabProps {
  userUid?: string;
  userEmail?: string;
  profile: SPPGProfile;
  harianPM: HariPM[];
  masterMenu: MasterMenu;
  foodCostDays: FoodCostDay[];
  activeTenantId?: string | null;
  onNotify?: (message: string, tone?: "success" | "error") => void;
}

type ConfirmAction =
  | {
      kind: "create";
      title: string;
      message: string;
      confirmLabel: string;
      danger?: false;
    }
  | {
      kind: "sync";
      title: string;
      message: string;
      details: string[];
      confirmLabel: string;
      danger?: false;
    }
  | {
      kind: "repair";
      title: string;
      message: string;
      details: string[];
      confirmLabel: string;
      danger?: false;
    }
  | {
      kind: "clear_tab";
      tabName: string;
      rowCount: number;
      title: string;
      message: string;
      confirmLabel: string;
      danger: true;
    };

const getSheetIdPrefKey = (uid?: string) =>
  `sisper_gsheets_id_${uid && uid.trim() ? uid.trim() : "guest"}`;

const readSavedSheetId = (uid?: string): string => {
  try {
    return localStorage.getItem(getSheetIdPrefKey(uid)) || "";
  } catch {
    return "";
  }
};

const writeSavedSheetId = (uid: string | undefined, sheetId: string): void => {
  try {
    const key = getSheetIdPrefKey(uid);
    if (sheetId) localStorage.setItem(key, sheetId);
    else localStorage.removeItem(key);
  } catch {}
};

const formatDateTimeId = (iso?: string | null): string => {
  if (!iso) return "Belum pernah";
  try {
    return new Date(iso).toLocaleString("id-ID", {
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return iso;
  }
};

const GoogleLogoSvg: React.FC = () => (
  <svg
    version="1.1"
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 48 48"
    className="w-[18px] h-[18px] shrink-0 block"
    aria-hidden="true"
  >
    <path
      fill="#EA4335"
      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
    />
    <path
      fill="#4285F4"
      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
    />
    <path
      fill="#FBBC05"
      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
    />
    <path
      fill="#34A853"
      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
    />
    <path fill="none" d="M0 0h48v48H0z" />
  </svg>
);

export const GoogleSheetsDbTab: React.FC<GoogleSheetsDbTabProps> = ({
  userUid,
  userEmail,
  profile,
  harianPM,
  masterMenu,
  foodCostDays,
  activeTenantId,
  onNotify,
}) => {
  const [session, setSession] = useState<SheetsSessionInfo | null>(() => getSheetsSession());
  const [isConnecting, setIsConnecting] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [needsReauth, setNeedsReauth] = useState(false);

  const [spreadsheets, setSpreadsheets] = useState<SpreadsheetSummary[]>([]);
  const [isLoadingList, setIsLoadingList] = useState(false);

  const [activeSheetId, setActiveSheetId] = useState<string>(() => readSavedSheetId(userUid));
  const [manualInput, setManualInput] = useState("");
  const [dbData, setDbData] = useState<DatabaseReadResult | null>(null);
  const [isLoadingDb, setIsLoadingDb] = useState(false);
  const [selectedTabName, setSelectedTabName] = useState<string>("");

  const [isExecutingAction, setIsExecutingAction] = useState(false);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);

  const snapshot: SheetsWorkspaceSnapshot = useMemo(
    () => ({
      profile,
      harianPM,
      masterMenu,
      foodCostDays,
      userEmail: session?.email || userEmail || "",
      tenantId: activeTenantId,
    }),
    [profile, harianPM, masterMenu, foodCostDays, session?.email, userEmail, activeTenantId]
  );

  const pendingRowCounts = useMemo(() => {
    const built = buildWorkspaceSheetRows(snapshot);
    return {
      Profil_SPPG: built.profilRows.length,
      Penerima_Manfaat: built.pmRows.length,
      Master_Menu: built.menuRows.length,
      Food_Cost: built.foodCostRows.length,
    };
  }, [snapshot]);

  const handleApiFailure = useCallback((err: unknown, fallback: string) => {
    if (err instanceof SheetsApiError) {
      setErrorBanner(err.message);
      if (err.needsReauth) {
        setNeedsReauth(true);
        if (err.status === 401) {
          setSession(null);
        }
      }
      return;
    }
    setErrorBanner(err instanceof Error ? err.message : fallback);
  }, []);

  const loadSpreadsheetList = useCallback(
    async (token: string) => {
      setIsLoadingList(true);
      setErrorBanner(null);
      try {
        const list = await listAppDatabaseSpreadsheets(token);
        setSpreadsheets(list);
        setNeedsReauth(false);
        return list;
      } catch (err) {
        handleApiFailure(err, "Gagal memuat daftar database Google Sheets.");
        return [];
      } finally {
        setIsLoadingList(false);
      }
    },
    [handleApiFailure]
  );

  const loadDatabaseDetails = useCallback(
    async (token: string, spreadsheetId: string) => {
      if (!spreadsheetId) {
        setDbData(null);
        return;
      }
      setIsLoadingDb(true);
      setErrorBanner(null);
      try {
        const data = await readDatabaseFromSheets(token, spreadsheetId);
        setDbData(data);
        setActiveSheetId(data.spreadsheetId);
        writeSavedSheetId(userUid, data.spreadsheetId);
        setSelectedTabName((prev) =>
          prev && data.actualTabNames.includes(prev) ? prev : data.actualTabNames[0] || ""
        );
        setNeedsReauth(false);
      } catch (err) {
        handleApiFailure(err, "Gagal membaca isi spreadsheet.");
        setDbData(null);
      } finally {
        setIsLoadingDb(false);
      }
    },
    [handleApiFailure, userUid]
  );

  // Sync saved sheet ID when user changes
  useEffect(() => {
    setActiveSheetId(readSavedSheetId(userUid));
  }, [userUid]);

  // Initial load when already signed in with an in-memory Workspace token
  useEffect(() => {
    if (!session?.accessToken) return;
    let cancelled = false;
    void (async () => {
      const list = await loadSpreadsheetList(session.accessToken);
      if (cancelled) return;
      const saved = readSavedSheetId(userUid);
      const targetId = saved || list[0]?.id || "";
      if (targetId) {
        await loadDatabaseDetails(session.accessToken, targetId);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [session?.accessToken, userUid, loadSpreadsheetList, loadDatabaseDetails]);

  const handleConnectGoogle = async () => {
    setIsConnecting(true);
    setErrorBanner(null);
    setNeedsReauth(false);
    try {
      const s = await connectGoogleSheets(userEmail);
      setSession(s);
      onNotify?.(`Terhubung ke Google Sheets (${s.email}).`, "success");
    } catch (err) {
      handleApiFailure(err, "Login Google dibatalkan atau pop-up terblokir.");
    } finally {
      setIsConnecting(false);
    }
  };

  const handleDisconnect = () => {
    clearSheetsSession();
    setSession(null);
    setSpreadsheets([]);
    setDbData(null);
    setErrorBanner(null);
    setNeedsReauth(false);
    onNotify?.("Koneksi Google Sheets diputuskan dari sesi ini.", "success");
  };

  const handleAttachManualId = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.accessToken) return;
    const extracted = extractSpreadsheetId(manualInput);
    if (!extracted) {
      setErrorBanner("Masukkan URL Google Sheets atau ID Spreadsheet yang valid.");
      return;
    }
    setManualInput("");
    await loadDatabaseDetails(session.accessToken, extracted);
  };

  const openCreateConfirm = () => {
    const label = (profile.namaLembaga || "SPPG Aktif").trim();
    setConfirmAction({
      kind: "create",
      title: "Buat Database Otomatis di Google Sheets?",
      message: `Aplikasi akan membuat spreadsheet baru "SISPERMBG_DB — ${label}" di Google Drive Anda lengkap dengan ${DATABASE_SCHEMA_TABS.length} tab tabel terstruktur (${DATABASE_SCHEMA_TABS.map((t) => t.title).join(", ")}).`,
      confirmLabel: "Buat Database",
    });
  };

  const openSyncConfirm = () => {
    if (!dbData) return;
    setConfirmAction({
      kind: "sync",
      title: "Sinkronkan & Perbarui Data di Google Sheets?",
      message: `Baris data pada "${dbData.title}" akan diperbarui sesuai isi aplikasi saat ini (header baris 1 tetap aman dan tab Log_Operasional tidak dihapus).`,
      details: [
        `Profil_SPPG: ${pendingRowCounts.Profil_SPPG} baris`,
        `Penerima_Manfaat: ${pendingRowCounts.Penerima_Manfaat} baris`,
        `Master_Menu: ${pendingRowCounts.Master_Menu} baris`,
        `Food_Cost: ${pendingRowCounts.Food_Cost} baris`,
      ],
      confirmLabel: "Ya, Sinkronkan Sekarang",
    });
  };

  const openRepairConfirm = () => {
    if (!dbData || dbData.missingSchemaTabs.length === 0) return;
    setConfirmAction({
      kind: "repair",
      title: "Lengkapi Tab Skema Database?",
      message: `Tambahkan tab yang belum tersedia ke "${dbData.title}" tanpa menghapus data yang sudah ada.`,
      details: dbData.missingSchemaTabs.map((name) => `Tab baru: ${name}`),
      confirmLabel: "Tambahkan Tab",
    });
  };

  const openClearTabConfirm = (tabName: string, rowCount: number) => {
    setConfirmAction({
      kind: "clear_tab",
      tabName,
      rowCount,
      title: `Kosongkan Data pada Tab "${tabName}"?`,
      message: `Sebanyak ${rowCount} baris data (baris 2 ke bawah) pada tab "${tabName}" akan dihapus dari Google Sheets. Header baris 1 tetap dipertahankan. Tindakan ini tidak dapat dibatalkan.`,
      confirmLabel: "Hapus Baris Data",
      danger: true,
    });
  };

  const executeConfirmedAction = async () => {
    if (!confirmAction || !session?.accessToken) return;
    const action = confirmAction;
    setIsExecutingAction(true);
    setErrorBanner(null);
    try {
      if (action.kind === "create") {
        const created = await createDatabaseSpreadsheet(
          session.accessToken,
          profile.namaLembaga || "SPPG Aktif",
          session.email || userEmail || ""
        );
        setSpreadsheets((prev) => [created, ...prev.filter((s) => s.id !== created.id)]);
        writeSavedSheetId(userUid, created.id);
        setActiveSheetId(created.id);
        setConfirmAction(null);
        await loadDatabaseDetails(session.accessToken, created.id);
        onNotify?.(`Database "${created.name}" berhasil dibuat otomatis di Google Sheets.`, "success");
      } else if (action.kind === "sync" && dbData) {
        const result = await syncWorkspaceSnapshotToSheets(
          session.accessToken,
          dbData.spreadsheetId,
          snapshot
        );
        setConfirmAction(null);
        await loadDatabaseDetails(session.accessToken, dbData.spreadsheetId);
        const total = Object.values(result.rowCounts).reduce((a, b) => a + b, 0);
        onNotify?.(`Sinkronisasi selesai: ${total} baris tersimpan ke Google Sheets.`, "success");
      } else if (action.kind === "repair" && dbData) {
        const res = await ensureDatabaseSchema(
          session.accessToken,
          dbData.spreadsheetId,
          session.email || userEmail || ""
        );
        setConfirmAction(null);
        await loadDatabaseDetails(session.accessToken, dbData.spreadsheetId);
        onNotify?.(`${res.addedTabs.length} tab skema berhasil ditambahkan.`, "success");
      } else if (action.kind === "clear_tab" && dbData) {
        await clearSheetDataRows(session.accessToken, dbData.spreadsheetId, action.tabName);
        setConfirmAction(null);
        await loadDatabaseDetails(session.accessToken, dbData.spreadsheetId);
        onNotify?.(`Baris data pada tab "${action.tabName}" telah dikosongkan.`, "success");
      }
    } catch (err) {
      setConfirmAction(null);
      handleApiFailure(err, "Gagal menjalankan operasi pada Google Sheets.");
    } finally {
      setIsExecutingAction(false);
    }
  };

  // SIGNED-OUT / DISCONNECTED STATE (never show mocked spreadsheet data)
  if (!session) {
    return (
      <div className="max-w-3xl mx-auto py-4 sm:py-8">
        <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-6 sm:p-8 text-center space-y-5">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center">
            <FileSpreadsheet className="w-7 h-7 text-emerald-600" />
          </div>

          <div className="space-y-2 max-w-xl mx-auto">
            <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900">
              Database Otomatis Google Sheets
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Hubungkan akun Google Anda untuk membuat spreadsheet database terstruktur secara
              otomatis, menyinkronkan data Profil SPPG, Penerima Manfaat, Master Menu, dan Food
              Cost, serta membaca isi tabel langsung dari Google Sheets &amp; Google Drive Anda.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left pt-1">
            {DATABASE_SCHEMA_TABS.slice(0, 3).map((tab) => (
              <div
                key={tab.title}
                className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1"
              >
                <div className="text-xs font-bold text-slate-800">{tab.title}</div>
                <p className="text-[11px] text-slate-500 leading-snug">{tab.description}</p>
              </div>
            ))}
          </div>

          {errorBanner && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2 text-left">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorBanner}</span>
            </div>
          )}

          <div className="pt-2 flex flex-col items-center gap-3">
            <button
              type="button"
              onClick={() => void handleConnectGoogle()}
              disabled={isConnecting}
              className="min-h-[44px] px-5 py-2.5 rounded-full bg-white hover:bg-slate-50 border border-slate-300 shadow-xs text-slate-800 text-sm font-semibold inline-flex items-center gap-3 transition disabled:opacity-60 cursor-pointer"
            >
              {isConnecting ? (
                <Loader2 className="w-[18px] h-[18px] animate-spin text-emerald-600" />
              ) : (
                <GoogleLogoSvg />
              )}
              <span>Sign in with Google</span>
            </button>
            <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              Token akses hanya disimpan di memori sesi browser dan tidak disimpan di penyimpanan lokal.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const activeTabData =
    dbData && selectedTabName ? dbData.tabs[selectedTabName] || null : null;

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Header Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="w-5 h-5 text-emerald-600 shrink-0" />
            <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 truncate">
              Database Otomatis Google Sheets
            </h2>
          </div>
          <p className="text-xs text-slate-600">
            Terhubung sebagai <span className="font-bold text-slate-800">{session.email}</span> ·
            Siap deploy &amp; tersinkron langsung ke Google Sheets Anda.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openCreateConfirm}
            disabled={isExecutingAction}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Setup Database Otomatis
          </button>
          <button
            type="button"
            onClick={() => void loadSpreadsheetList(session.accessToken)}
            disabled={isLoadingList}
            className="min-h-[42px] px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoadingList ? "animate-spin" : ""}`} />
            Muat Ulang
          </button>
          <button
            type="button"
            onClick={handleDisconnect}
            className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 hover:bg-rose-50 hover:border-rose-200 hover:text-rose-700 text-slate-600 text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Putuskan
          </button>
        </div>
      </div>

      {/* Error / Re-auth Banner */}
      {errorBanner && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-start gap-2 text-xs text-rose-800">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span>{errorBanner}</span>
          </div>
          {needsReauth && (
            <button
              type="button"
              onClick={() => void handleConnectGoogle()}
              className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shrink-0 cursor-pointer"
            >
              Hubungkan Ulang
            </button>
          )}
        </div>
      )}

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left Sidebar: Database List & Manual Link */}
        <div className="lg:col-span-4 space-y-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Database className="w-3.5 h-3.5" />
                Spreadsheet Anda
              </h3>
              <span className="text-[11px] font-semibold text-slate-400">
                {spreadsheets.length} file
              </span>
            </div>

            {isLoadingList ? (
              <div className="space-y-2">
                {[1, 2].map((n) => (
                  <div key={n} className="h-14 rounded-xl bg-slate-100 animate-pulse" />
                ))}
              </div>
            ) : spreadsheets.length === 0 ? (
              <div className="p-4 rounded-xl bg-slate-50 border border-dashed border-slate-300 text-center space-y-2">
                <p className="text-xs font-semibold text-slate-700">
                  Belum ada spreadsheet database
                </p>
                <p className="text-[11px] text-slate-500">
                  Klik <strong>Setup Database Otomatis</strong> untuk membuat file baru beserta 6
                  tabel secara otomatis.
                </p>
              </div>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {spreadsheets.map((sheet) => {
                  const isActive = sheet.id === activeSheetId;
                  return (
                    <button
                      key={sheet.id}
                      type="button"
                      onClick={() => void loadDatabaseDetails(session.accessToken, sheet.id)}
                      className={`w-full p-3 rounded-xl border text-left transition cursor-pointer ${
                        isActive
                          ? "bg-emerald-50 border-emerald-300 text-emerald-950"
                          : "bg-white hover:bg-slate-50 border-slate-200 text-slate-800"
                      }`}
                    >
                      <div className="text-xs font-bold truncate">{sheet.name}</div>
                      <div className="text-[10px] text-slate-500 truncate mt-0.5">
                        Diperbarui: {formatDateTimeId(sheet.modifiedTime)}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            <form onSubmit={handleAttachManualId} className="pt-3 border-t border-slate-200 space-y-2">
              <label className="text-[11px] font-bold text-slate-600 flex items-center gap-1">
                <Link2 className="w-3.5 h-3.5" />
                Tautkan URL / ID Spreadsheet Lain
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={manualInput}
                  onChange={(e) => setManualInput(e.target.value)}
                  placeholder="Tempel URL atau ID Sheet..."
                  className="flex-1 min-w-0 min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                <button
                  type="submit"
                  className="min-h-[40px] px-3 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold shrink-0 cursor-pointer"
                >
                  Buka
                </button>
              </div>
            </form>
          </div>

          {/* Schema Reference Card */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs space-y-2.5">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
              Struktur 6 Tabel Otomatis
            </h3>
            <ul className="space-y-1.5">
              {DATABASE_SCHEMA_TABS.map((tab) => {
                const exists = dbData ? dbData.actualTabNames.includes(tab.title) : null;
                return (
                  <li
                    key={tab.title}
                    className="flex items-start justify-between gap-2 text-xs py-1 border-b border-slate-100 last:border-0"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-slate-800">{tab.title}</div>
                      <div className="text-[10px] text-slate-500">{tab.headers.length} kolom</div>
                    </div>
                    {exists === true ? (
                      <span className="text-[10px] font-bold text-emerald-700 inline-flex items-center gap-0.5 shrink-0">
                        <CheckCircle2 className="w-3 h-3" /> Siap
                      </span>
                    ) : exists === false ? (
                      <span className="text-[10px] font-bold text-amber-700 shrink-0">Belum ada</span>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </div>
        </div>

        {/* Right Panel: Active Spreadsheet Controls & Live Viewer */}
        <div className="lg:col-span-8 space-y-4">
          {isLoadingDb ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
              <div className="h-6 w-2/3 bg-slate-100 rounded animate-pulse" />
              <div className="h-4 w-1/2 bg-slate-100 rounded animate-pulse" />
              <div className="h-44 w-full bg-slate-100 rounded-xl animate-pulse mt-4" />
            </div>
          ) : !dbData ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-3">
              <Table2 className="w-10 h-10 text-slate-300 mx-auto" />
              <div className="text-sm font-bold text-slate-700">
                Pilih atau buat database Google Sheets
              </div>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Setelah database dipilih, isi seluruh tab tabel langsung ditarik secara real-time
                dari Google Sheets dan dapat disinkronkan dengan satu klik.
              </p>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-2xs space-y-4">
              {/* Active Sheet Header */}
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-3 border-b border-slate-200">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-base font-extrabold text-slate-900 truncate">
                      {dbData.title}
                    </h3>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Sinkronisasi terakhir:{" "}
                    <span className="font-semibold text-slate-700">
                      {formatDateTimeId(dbData.lastSyncAt)}
                    </span>
                    {dbData.lastSyncBy ? ` oleh ${dbData.lastSyncBy}` : ""}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {dbData.missingSchemaTabs.length > 0 && (
                    <button
                      type="button"
                      onClick={openRepairConfirm}
                      className="min-h-[40px] px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Wrench className="w-3.5 h-3.5" />
                      Lengkapi Skema ({dbData.missingSchemaTabs.length})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={openSyncConfirm}
                    disabled={isExecutingAction}
                    className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Sinkronkan Data ke Sheet
                  </button>
                  <a
                    href={dbData.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Buka di Sheets
                  </a>
                </div>
              </div>

              {/* Tab Switcher */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {dbData.actualTabNames.map((tName) => {
                  const active = tName === selectedTabName;
                  const count = dbData.tabs[tName]?.totalRows ?? 0;
                  return (
                    <button
                      key={tName}
                      type="button"
                      onClick={() => setSelectedTabName(tName)}
                      className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 border transition cursor-pointer ${
                        active
                          ? "bg-emerald-600 border-emerald-600 text-white"
                          : "bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700"
                      }`}
                    >
                      {tName} <span className="opacity-75">({count})</span>
                    </button>
                  );
                })}
              </div>

              {/* Live Table Content */}
              {activeTabData && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-500">
                      Menampilkan {activeTabData.rows.length} baris dari Google Sheets (maks. 100
                      baris pratinjau)
                    </span>
                    {activeTabData.rows.length > 0 && activeTabData.title !== "Sync_Meta" && (
                      <button
                        type="button"
                        onClick={() =>
                          openClearTabConfirm(activeTabData.title, activeTabData.rows.length)
                        }
                        className="text-[11px] font-bold text-rose-600 hover:text-rose-800 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Kosongkan Baris
                      </button>
                    )}
                  </div>

                  <div className="border border-slate-200 rounded-xl overflow-x-auto max-h-[380px]">
                    <table className="min-w-full text-left border-collapse text-xs">
                      <thead className="bg-slate-100 sticky top-0 z-10">
                        <tr>
                          {(activeTabData.headers.length > 0
                            ? activeTabData.headers
                            : ["Kolom 1"]
                          ).map((h, i) => (
                            <th
                              key={`${h}-${i}`}
                              className="px-3 py-2 font-bold text-slate-700 border-b border-slate-200 whitespace-nowrap"
                            >
                              {h || `Kolom ${i + 1}`}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {activeTabData.rows.length === 0 ? (
                          <tr>
                            <td
                              colSpan={Math.max(1, activeTabData.headers.length)}
                              className="px-4 py-8 text-center text-slate-500"
                            >
                              Tab ini belum memiliki baris data. Klik{" "}
                              <strong>Sinkronkan Data ke Sheet</strong> untuk mengisinya.
                            </td>
                          </tr>
                        ) : (
                          activeTabData.rows.map((row, rIdx) => (
                            <tr
                              key={rIdx}
                              className="border-b border-slate-100 hover:bg-slate-50/70"
                            >
                              {activeTabData.headers.map((_, cIdx) => (
                                <td
                                  key={cIdx}
                                  className="px-3 py-2 text-slate-700 whitespace-nowrap max-w-[240px] truncate"
                                  title={row[cIdx] || ""}
                                >
                                  {row[cIdx] ?? ""}
                                </td>
                              ))}
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Explicit Confirmation Modal for ALL Mutating / Destructive Actions */}
      {confirmAction && (
        <div
          className="fixed inset-0 z-[140] bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <h4 className="text-base font-extrabold text-slate-900">{confirmAction.title}</h4>
              <button
                type="button"
                onClick={() => !isExecutingAction && setConfirmAction(null)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer"
                aria-label="Tutup dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">{confirmAction.message}</p>

            {"details" in confirmAction && confirmAction.details.length > 0 && (
              <ul className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1 text-xs text-slate-700 font-medium">
                {confirmAction.details.map((d, i) => (
                  <li key={i}>• {d}</li>
                ))}
              </ul>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isExecutingAction}
                onClick={() => setConfirmAction(null)}
                className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isExecutingAction}
                onClick={() => void executeConfirmedAction()}
                className={`min-h-[42px] px-4 py-2 rounded-xl text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 ${
                  confirmAction.danger
                    ? "bg-rose-600 hover:bg-rose-700"
                    : "bg-emerald-600 hover:bg-emerald-700"
                }`}
              >
                {isExecutingAction && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {confirmAction.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default GoogleSheetsDbTab;
