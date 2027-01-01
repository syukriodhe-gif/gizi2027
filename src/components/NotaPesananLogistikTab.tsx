/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useCallback } from "react";
import {
  SPPGProfile,
  HariPM,
  FoodCostDay,
  TKPIItem,
  MasterMenu,
  UnifiedKopConfig,
  DEFAULT_UNIFIED_KOP_CONFIG,
  WorksheetChoiceItem,
} from "../types";
import { calculateDay, formatRupiah } from "../utils/calc";
import {
  findCurrentPlanningDay,
  getDateLockKey,
  isDateLockedInList,
  resolveSasaranPmFromTable2,
} from "../utils/menuSchedule";
import { isIsoDateString } from "../utils/datePools";
import {
  Download,
  RefreshCw,
  Plus,
  Trash2,
  FileText,
  Combine,
  Maximize2,
  Minimize2,
  Zap,
  Layers,
  Lock,
  X,
  Edit3,
  Check,
  Sparkles,
  Calendar,
  ShoppingCart,
  ImageDown,
  Loader2,
  AlertCircle,
  CheckCircle2,
} from "lucide-react";
import { NOTIF_MESSAGES } from "../lib/notifications";
import { PriceCalculatorPopover } from "./PriceCalculatorPopover";
import * as XLSX from "xlsx";
import { KopSuratRenderHeader, LogoCrop } from "./KopSuratConfigSection";
import AutoSignatureBlock from "./AutoSignatureBlock";
import {
  FoodCostExtrasState,
  NotaDataState,
  readScopedNotaData,
  readScopedWorkspaceStorage,
  removeScopedWorkspaceStorage,
  writeScopedWorkspaceStorage,
} from "../lib/workspaceBackup";
import WordDownloadControl, { WordOrientation, WordPaperSize } from "./WordDownloadControl";
import { generateNotaPesananDocxBlob } from "../lib/wordExport";
import { downloadElementAsImage } from "../lib/printUtils";
import UniformWorkingDayPanel from "./UniformWorkingDayPanel";
import type { WorkspaceSaveSyncProps } from "./SaveLockStatusBar";

const formatThousandSeparator = (val: number) => {
  return new Intl.NumberFormat("id-ID").format(Math.round(val || 0));
};

interface NotaPesananLogistikTabProps {
  profile: SPPGProfile;
  foodCostDays: FoodCostDay[];
  tkpiList: TKPIItem[];
  harianPM: HariPM[];
  masterMenu: MasterMenu;
  kopLine1: string;
  setKopLine1?: (val: string) => void;
  kopLine2: string;
  setKopLine2?: (val: string) => void;
  kopLine3: string;
  setKopLine3?: (val: string) => void;
  kopLine4: string;
  setKopLine4?: (val: string) => void;
  leftLogo: string;
  setLeftLogo?: (val: string) => void;
  rightLogo: string;
  setRightLogo?: (val: string) => void;
  leftLogoCrop?: LogoCrop;
  setLeftLogoCrop?: (val: LogoCrop) => void;
  rightLogoCrop?: LogoCrop;
  setRightLogoCrop?: (val: LogoCrop) => void;
  paperSize?: "A4" | "F4";
  setPaperSize?: (val: "A4" | "F4") => void;
  kopConfig?: UnifiedKopConfig;
  bumbuPct?: number;
  isAdmin?: boolean;
  userUid?: string;
  lockedDateKeys?: string[];
  onToggleDateLock?: (
    dayNum: number,
    dateKey: string,
    nextLocked: boolean
  ) => Promise<void> | void;
  onWorksheetChoicesChange?: (choices: WorksheetChoiceItem[]) => void;
  isScheduleLocked?: boolean;
  lockedMaxDay?: number;
  onActiveDayChange?: (dayNum: number) => void;
  onToggleScheduleLock?: (nextLocked: boolean) => Promise<void> | void;
  onOpenGlobalScheduleConfig?: () => void;
  todayIso?: string;
  pmSettings?: {
    porsiKecilHarga?: number;
    porsiBesarHarga?: number;
    porsiKecilSasaranIds?: string[];
    porsiBesarSasaranIds?: string[];
    [key: string]: any;
  };
  onNavigateToPM?: () => void;
  notaData?: NotaDataState;
  onNotaDataChange?: (
    next: NotaDataState | ((prev: NotaDataState) => NotaDataState)
  ) => void;
  foodCostExtras?: FoodCostExtrasState;
  saveSync?: WorkspaceSaveSyncProps;
}

interface NotaItem {
  id: string;
  nama: string;
  jumlah: number;
  satuan: string;
  hargaSatuan: number;
  sumKg?: number;
  sumPotong?: number;
  sumEkor?: number;
  sumButir?: number;
  defaultUnit?: string;
  selectedUnitType?: "foodcost" | "kg" | "potong" | "ekor" | "custom";
  customUnit?: string;
}

type BuiltinSheetKind = "otomatis" | "bahan_baku" | "bumbu" | "custom";

interface NotaSheetMeta {
  id: string;
  title: string;
  kind: BuiltinSheetKind;
  kepada: string;
  subtitle: string;
}

const DEFAULT_BUILTIN_SHEETS: NotaSheetMeta[] = [
  {
    id: "sheet_otomatis",
    title: "Nota Otomatis (Semua Bahan)",
    kind: "otomatis",
    kepada: "Penyedia Logistik Bahan Makanan",
    subtitle: "NOTA PESANAN BAHAN MAKANAN (OTOMATIS)",
  },
  {
    id: "sheet_bahan_baku",
    title: "Nota Bahan Baku Utama",
    kind: "bahan_baku",
    kepada: "Penyedia Bahan Baku Utama",
    subtitle: "NOTA PESANAN BAHAN BAKU UTAMA",
  },
  {
    id: "sheet_bumbu",
    title: "Nota Bahan Baku Bumbu",
    kind: "bumbu",
    kepada: "Penyedia Bahan Baku Bumbu & Rempah",
    subtitle: "NOTA PESANAN BAHAN BAKU BUMBU",
  },
];

const QUICK_BUMBU_PRESETS: Array<{ nama: string; satuan: string; harga: number }> = [
  { nama: "Bawang Merah", satuan: "Kg", harga: 40000 },
  { nama: "Bawang Putih", satuan: "Kg", harga: 42000 },
  { nama: "Minyak Goreng", satuan: "Liter", harga: 18000 },
  { nama: "Garam Halus Beryodium", satuan: "Bks", harga: 3500 },
  { nama: "Gula Pasir", satuan: "Kg", harga: 18000 },
  { nama: "Kecap Manis", satuan: "Botol", harga: 22000 },
  { nama: "Saus Tiram", satuan: "Botol", harga: 20000 },
  { nama: "Merica / Lada Bubuk", satuan: "Bks", harga: 12000 },
  { nama: "Ketumbar Bubuk", satuan: "Bks", harga: 8000 },
  { nama: "Kaldu Bubuk (Ayam/Sapi)", satuan: "Bks", harga: 15000 },
  { nama: "Kunyit Segar", satuan: "Kg", harga: 18000 },
  { nama: "Jahe & Lengkuas", satuan: "Kg", harga: 22000 },
  { nama: "Kemiri", satuan: "Kg", harga: 55000 },
  { nama: "Serai & Daun Salam / Jeruk", satuan: "Ikat", harga: 5000 },
  { nama: "Cabai Merah / Keriting", satuan: "Kg", harga: 45000 },
  { nama: "Tomat Segar", satuan: "Kg", harga: 16000 },
];

const BUMBU_KEYWORDS = [
  "bumbu",
  "bawang",
  "garam",
  "gula",
  "merica",
  "lada",
  "ketumbar",
  "kunyit",
  "jahe",
  "lengkuas",
  "laos",
  "serai",
  "sereh",
  "daun salam",
  "daun jeruk",
  "kemiri",
  "kecap",
  "saus",
  "saos",
  "kaldu",
  "royco",
  "masako",
  "penyedap",
  "vetsin",
  "micin",
  "minyak",
  "cuka",
  "asam jawa",
  "terasi",
  "cabai",
  "cabe",
  "jinten",
  "jintan",
  "kayu manis",
  "cengkeh",
  "pala",
  "kapulaga",
  "wijen",
  "mentega",
  "margarin",
  "santan",
  "tepung bumbu",
  "bumbu racik",
  "oregano",
  "peterseli",
];

function isBumbuIngredient(name: string): boolean {
  const lower = (name || "").toLowerCase();
  return BUMBU_KEYWORDS.some((kw) => lower.includes(kw));
}

const formatNumber = (num: number, decimalPlaces = 0) => {
  return new Intl.NumberFormat("id-ID", {
    minimumFractionDigits: decimalPlaces,
    maximumFractionDigits: decimalPlaces,
  }).format(num);
};

const formatIndonesianDate = (dateStr: string): string => {
  if (!dateStr) return "";
  try {
    const clean = dateStr.trim();
    const parts = clean.split("-");
    const d =
      parts.length === 3
        ? new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]))
        : new Date(clean);
    if (isNaN(d.getTime())) return dateStr;
    const days = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
    const months = [
      "Januari",
      "Februari",
      "Maret",
      "April",
      "Mei",
      "Juni",
      "Juli",
      "Agustus",
      "September",
      "Oktober",
      "November",
      "Desember",
    ];
    return `${days[d.getDay()]}, ${String(d.getDate()).padStart(2, "0")} ${
      months[d.getMonth()]
    } ${d.getFullYear()}`;
  } catch {
    return dateStr;
  }
};

const guessSatuan = (name: string): string => {
  const lower = name.toLowerCase();
  if (lower.includes("minyak")) return "Liter";
  if (lower.includes("susu") && !lower.includes("bubuk")) return "Liter";
  if (lower.includes("kecap") || lower.includes("saus") || lower.includes("tiram")) return "Botol";
  if (lower.includes("pisang") && lower.includes("mas")) return "Rak";
  if (lower.includes("telur")) return "Butir";
  if (lower.includes("tahu") || lower.includes("tempe")) return "Pcs";
  if (
    lower.includes("garam") ||
    lower.includes("royco") ||
    lower.includes("masako") ||
    lower.includes("bumbu")
  ) {
    return "Bks";
  }
  return "Kg";
};

const formatJumlahDisplay = (val: number | string | undefined | null): string => {
  if (val === undefined || val === null || val === "" || val === 0) return "";
  const num = typeof val === "number" ? val : parseFloat(String(val));
  if (isNaN(num) || num === 0) return "";
  const rounded = Math.round(num * 10) / 10;
  return Number.isInteger(rounded) ? rounded.toString() : rounded.toFixed(1);
};

function stripEmptyNotaItems(list: NotaItem[]): NotaItem[] {
  if (!Array.isArray(list)) return [];
  return list.filter((it) => it && typeof it.nama === "string" && it.nama.trim() !== "");
}

export default function NotaPesananLogistikTab({
  profile,
  foodCostDays,
  tkpiList,
  harianPM,
  kopLine1,
  kopLine2,
  kopLine3,
  kopLine4,
  leftLogo,
  rightLogo,
  leftLogoCrop = { top: 0, bottom: 0, left: 0, right: 0 },
  rightLogoCrop = { top: 0, bottom: 0, left: 0, right: 0 },
  paperSize = "A4",
  setPaperSize,
  kopConfig = DEFAULT_UNIFIED_KOP_CONFIG,
  bumbuPct = 10,
  userUid,
  lockedDateKeys = [],
  onToggleDateLock,
  onWorksheetChoicesChange,
  isScheduleLocked = false,
  lockedMaxDay,
  onActiveDayChange,
  onToggleScheduleLock,
  onOpenGlobalScheduleConfig,
  todayIso,
  pmSettings: pmSettingsProp,
  onNavigateToPM,
  notaData,
  onNotaDataChange,
  foodCostExtras,
  saveSync,
}: NotaPesananLogistikTabProps) {
  const totalDays = Math.max(profile?.periodeDates?.length || 10, 1);
  const currentPlanningDay = findCurrentPlanningDay(profile?.periodeDates, todayIso);

  const [selectedDay, setSelectedDay] = useState<number>(() => currentPlanningDay);
  const selectedDayRef = React.useRef<number>(selectedDay);
  selectedDayRef.current = selectedDay;
  const notaDatesKey = (profile?.periodeDates || []).join("|");
  const prevNotaDatesRef = React.useRef<string[]>(profile?.periodeDates || []);
  const prevNotaSigRef = React.useRef<string>(notaDatesKey);
  const prevNotaTodayRef = React.useRef<string | undefined>(todayIso);
  useEffect(() => {
    const dates = profile?.periodeDates || [];
    if (dates.length === 0) return;
    const sigChanged = prevNotaSigRef.current !== notaDatesKey;
    const todayChanged = prevNotaTodayRef.current !== todayIso;
    if (!sigChanged && !todayChanged) return;
    const currentIso =
      prevNotaDatesRef.current[selectedDayRef.current - 1] ||
      dates[selectedDayRef.current - 1] ||
      "";
    prevNotaDatesRef.current = dates;
    prevNotaSigRef.current = notaDatesKey;
    prevNotaTodayRef.current = todayIso;
    if (currentIso && dates.includes(currentIso)) {
      const mappedDay = dates.indexOf(currentIso) + 1;
      if (mappedDay !== selectedDayRef.current) {
        setSelectedDay(mappedDay);
      }
      return;
    }
    setSelectedDay(findCurrentPlanningDay(dates, todayIso));
  }, [notaDatesKey, todayIso]);
  const [mode, setMode] = useState<"harian" | "gabungan">("harian");
  const [selectedDays, setSelectedDays] = useState<number[]>(() =>
    Array.from({ length: totalDays }, (_, i) => i + 1)
  );

  // Multi-Sheet State (Nota Otomatis, Bahan Baku Utama, Bahan Baku Bumbu, + Custom Sheets)
  const [sheets, setSheets] = useState<NotaSheetMeta[]>(() => {
    try {
      const saved = readScopedWorkspaceStorage("sisper_nota_sheets_meta_v2", userUid);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length >= 3) return parsed;
      }
    } catch {}
    return DEFAULT_BUILTIN_SHEETS;
  });

  const [activeSheetId, setActiveSheetId] = useState<string>(() => {
    return readScopedWorkspaceStorage("sisper_nota_active_sheet_v2", userUid) || "sheet_otomatis";
  });

  // Auto-sync Fix Food Cost mode toggle (when ON, Nota Otomatis always pulls live directly from Food Cost)
  const [autoModeFix, setAutoModeFix] = useState<boolean>(() => {
    const saved = readScopedWorkspaceStorage("sisper_nota_auto_mode_fix", userUid);
    return saved === null ? true : saved === "true";
  });

  // Add/Edit/Delete Sheet UI states
  const [showAddSheetModal, setShowAddSheetModal] = useState(false);
  const [newSheetTitle, setNewSheetTitle] = useState("");
  const [newSheetKepada, setNewSheetKepada] = useState("Penyedia Logistik Bahan Makanan");
  const [newSheetTemplate, setNewSheetTemplate] = useState<"blank" | "bahan_baku" | "bumbu">("blank");
  const [renamingSheetId, setRenamingSheetId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [confirmDeleteSheet, setConfirmDeleteSheet] = useState<NotaSheetMeta | null>(null);

  const [items, setItems] = useState<NotaItem[]>([]);
  const [itemsOwnerKey, setItemsOwnerKey] = useState<string>("");
  const dirtyOwnerKeyRef = React.useRef<string>("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingVal, setEditingVal] = useState<string>("");
  const [showAddIngredientForm, setShowAddIngredientForm] = useState(false);
  const [newIngNama, setNewIngNama] = useState("");
  const [newIngJumlah, setNewIngJumlah] = useState("1");
  const [newIngSatuan, setNewIngSatuan] = useState("Kg");
  const [newIngHarga, setNewIngHarga] = useState("");
  const newIngNameInputRef = React.useRef<HTMLInputElement | null>(null);
  const [previewWidth, setPreviewWidth] = useState<"standard" | "full">(
    () => (readScopedWorkspaceStorage("nota_preview_width", userUid) as "standard" | "full") || "full"
  );
  const [isExportingImage, setIsExportingImage] = useState(false);
  const [imageExportStatus, setImageExportStatus] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const showSaveNotice = useCallback((tone: "success" | "error", text: string) => {
    setSaveNotice({ tone, text });
    window.setTimeout(() => {
      setSaveNotice((cur) => (cur?.text === text ? null : cur));
    }, 3800);
  }, []);

  // Metadata automatically synced from Profil SPPG (Kepada & Tanggal editable inline cleanly)
  const [tanggalOverride, setTanggalOverride] = useState<string>("");

  const activeSheet = useMemo(() => {
    return sheets.find((s) => s.id === activeSheetId) || sheets[0] || DEFAULT_BUILTIN_SHEETS[0];
  }, [sheets, activeSheetId]);

  const savedItemsByKeyRef = React.useRef<Record<string, any[]>>(
    notaData?.savedItemsByKey || readScopedNotaData(userUid).savedItemsByKey || {}
  );
  const [notaCloudRevision, setNotaCloudRevision] = useState(0);
  const lastExternalNotaSigRef = React.useRef<string>("");
  const lastPushedNotaSigRef = React.useRef<string>("");
  const hasInitializedNotaOutboundRef = React.useRef<boolean>(false);
  const skipNextNotaOutboundRef = React.useRef<boolean>(false);
  const prevNotaUserUidRef = React.useRef<string | undefined>(userUid);

  useEffect(() => {
    if (prevNotaUserUidRef.current !== userUid) {
      prevNotaUserUidRef.current = userUid;
      lastExternalNotaSigRef.current = "";
      lastPushedNotaSigRef.current = "";
      hasInitializedNotaOutboundRef.current = false;
      skipNextNotaOutboundRef.current = false;
      dirtyOwnerKeyRef.current = "";
    }
  }, [userUid]);

  const pushNotaDataToParent = useCallback(
    (
      nextSheets = sheets,
      nextActiveSheetId = activeSheetId,
      nextAutoModeFix = autoModeFix,
      nextPreviewWidth = previewWidth
    ) => {
      if (!onNotaDataChange) return;
      const payload: Omit<NotaDataState, "updatedAtMs"> = {
        sheets: nextSheets,
        activeSheetId: nextActiveSheetId,
        autoModeFix: nextAutoModeFix,
        previewWidth: nextPreviewWidth,
        savedItemsByKey: savedItemsByKeyRef.current,
      };
      const sig = JSON.stringify(payload);
      if (sig === lastPushedNotaSigRef.current || sig === lastExternalNotaSigRef.current) return;
      lastPushedNotaSigRef.current = sig;
      onNotaDataChange({ ...payload, updatedAtMs: Date.now() });
    },
    [onNotaDataChange, sheets, activeSheetId, autoModeFix, previewWidth]
  );

  useEffect(() => {
    if (!notaData || typeof notaData !== "object") return;
    const { updatedAtMs: _ignoreTs, ...comparable } = notaData;
    const incomingSig = JSON.stringify(comparable);
    if (!incomingSig || incomingSig === "{}") return;
    if (incomingSig === lastPushedNotaSigRef.current || incomingSig === lastExternalNotaSigRef.current) {
      return;
    }
    lastExternalNotaSigRef.current = incomingSig;
    skipNextNotaOutboundRef.current = true;

    if (Array.isArray(notaData.sheets) && notaData.sheets.length >= 3) {
      setSheets(notaData.sheets);
    }
    if (notaData.activeSheetId) setActiveSheetId(notaData.activeSheetId);
    if (typeof notaData.autoModeFix === "boolean") setAutoModeFix(notaData.autoModeFix);
    if (notaData.previewWidth) setPreviewWidth(notaData.previewWidth);
    if (notaData.savedItemsByKey && typeof notaData.savedItemsByKey === "object") {
      const dirtyKey = dirtyOwnerKeyRef.current;
      const nextSavedMap: Record<string, any[]> = { ...notaData.savedItemsByKey };
      if (dirtyKey && savedItemsByKeyRef.current[dirtyKey]) {
        nextSavedMap[dirtyKey] = savedItemsByKeyRef.current[dirtyKey];
      }
      savedItemsByKeyRef.current = nextSavedMap;
      Object.entries(nextSavedMap).forEach(([k, rows]) => {
        if (Array.isArray(rows)) {
          writeScopedWorkspaceStorage(k, JSON.stringify(rows), userUid);
        }
      });
      setNotaCloudRevision((r) => r + 1);
    }
  }, [notaData, userUid]);

  useEffect(() => {
    writeScopedWorkspaceStorage("sisper_nota_sheets_meta_v2", JSON.stringify(sheets), userUid);
  }, [sheets, userUid]);

  useEffect(() => {
    writeScopedWorkspaceStorage("sisper_nota_active_sheet_v2", activeSheetId, userUid);
  }, [activeSheetId, userUid]);

  useEffect(() => {
    writeScopedWorkspaceStorage("sisper_nota_auto_mode_fix", String(autoModeFix), userUid);
  }, [autoModeFix, userUid]);

  useEffect(() => {
    writeScopedWorkspaceStorage("nota_preview_width", previewWidth, userUid);
  }, [previewWidth, userUid]);

  useEffect(() => {
    const payload: Omit<NotaDataState, "updatedAtMs"> = {
      sheets,
      activeSheetId,
      autoModeFix,
      previewWidth,
      savedItemsByKey: savedItemsByKeyRef.current,
    };
    const sig = JSON.stringify(payload);
    if (!hasInitializedNotaOutboundRef.current) {
      hasInitializedNotaOutboundRef.current = true;
      skipNextNotaOutboundRef.current = false;
      lastPushedNotaSigRef.current = sig;
      return;
    }
    if (skipNextNotaOutboundRef.current) {
      skipNextNotaOutboundRef.current = false;
      lastPushedNotaSigRef.current = sig;
      return;
    }
    pushNotaDataToParent(sheets, activeSheetId, autoModeFix, previewWidth);
  }, [sheets, activeSheetId, autoModeFix, previewWidth, pushNotaDataToParent]);

  useEffect(() => {
    if (selectedDay > totalDays) setSelectedDay(totalDays);
    setSelectedDays((prev) => {
      const valid = prev.filter((d) => d >= 1 && d <= totalDays);
      return valid.length > 0 ? valid : Array.from({ length: totalDays }, (_, i) => i + 1);
    });
  }, [totalDays, selectedDay]);

  const isEffectiveLocked = useMemo(() => {
    if (mode === "gabungan") {
      return selectedDays.some((d) =>
        isDateLockedInList(lockedDateKeys, profile?.periodeDates, d)
      );
    }
    return isDateLockedInList(lockedDateKeys, profile?.periodeDates, selectedDay);
  }, [mode, selectedDays, selectedDay, lockedDateKeys, profile?.periodeDates]);

  const hasPopulatedFcBahan = useCallback(
    (
      list?: Array<{
        nama?: string;
        tkpiId?: string;
        beratBB?: number;
        potong?: number | string;
        ekor?: number | string;
        buah?: number | string;
        butir?: number;
      }>
    ): boolean =>
      Boolean(
        list &&
          list.some(
            (b) =>
              (Number(b.beratBB) || 0) > 0 ||
              (Number(b.potong) || 0) > 0 ||
              (Number(b.ekor) || 0) > 0 ||
              (Number(b.buah) || 0) > 0 ||
              (Number(b.butir) || 0) > 0 ||
              Boolean(b.tkpiId && b.tkpiId.trim()) ||
              Boolean(b.nama && b.nama.trim() && b.nama.trim().toLowerCase() !== "ketik bahan...")
          )
      ),
    []
  );

  const dayHasFoodCostPlanning = useCallback(
    (dayNum: number): boolean => {
      const dateStr = profile?.periodeDates?.[dayNum - 1] || "";
      const dayRecords = foodCostDays.filter(
        (item) =>
          Number(item.hariKe) === dayNum &&
          (!isIsoDateString(item.tanggal) || !isIsoDateString(dateStr) || item.tanggal === dateStr)
      );
      const hasPrimaryContent = dayRecords.some((fd) => {
        if (
          fd.activeMode === "kategori" &&
          Array.isArray(fd.categoryEntries) &&
          fd.categoryEntries.length > 0
        ) {
          return fd.categoryEntries.some((entry) => hasPopulatedFcBahan(entry.bahanList));
        }
        return (
          hasPopulatedFcBahan(fd.porsiBesarBahan) ||
          hasPopulatedFcBahan(fd.porsiKecilBahan) ||
          Boolean(
            fd.categoryEntries &&
              fd.categoryEntries.some((entry) => hasPopulatedFcBahan(entry.bahanList))
          )
        );
      });
      if (hasPrimaryContent) return true;

      const resolveCustomTablesList = (): any[] => {
        if (Array.isArray(foodCostExtras?.customTables)) {
          return foodCostExtras.customTables;
        }
        try {
          const saved = readScopedWorkspaceStorage("sppg_custom_fc_tables_v1", userUid);
          if (saved) {
            const parsed = JSON.parse(saved);
            if (Array.isArray(parsed)) return parsed;
          }
        } catch {}
        return [];
      };
      const customTables = resolveCustomTablesList();
      if (customTables.length > 0) {
        return customTables.some((tbl: any) => {
          if (!hasPopulatedFcBahan(tbl?.bahanList)) return false;
          if (tbl?.tanggal) return Boolean(dateStr && tbl.tanggal === dateStr);
          if (tbl?.hariKe !== undefined) return Number(tbl.hariKe) === dayNum;
          return false;
        });
      }
      return false;
    },
    [foodCostDays, foodCostExtras?.customTables, profile?.periodeDates, userUid, hasPopulatedFcBahan]
  );

  const hasFoodCostForActiveDays = useMemo(() => {
    const dayNums = mode === "gabungan" ? selectedDays : [selectedDay];
    return dayNums.some((d) => dayHasFoodCostPlanning(d));
  }, [mode, selectedDays, selectedDay, dayHasFoodCostPlanning]);

  const filledDayNumbers = useMemo(() => {
    const filled: number[] = [];
    for (let d = 1; d <= totalDays; d++) {
      if (dayHasFoodCostPlanning(d)) filled.push(d);
    }
    return filled;
  }, [totalDays, dayHasFoodCostPlanning]);

  useEffect(() => {
    const onSelectChoice = (ev: Event) => {
      const customEv = ev as CustomEvent<{ id?: string }>;
      const rawId = customEv.detail?.id || "";
      if (rawId.startsWith("nota-sheet-")) {
        const sheetId = rawId.replace("nota-sheet-", "");
        if (sheets.some((s) => s.id === sheetId)) {
          setActiveSheetId(sheetId);
        }
      }
    };
    window.addEventListener("sisper:select-worksheet-choice", onSelectChoice);
    return () => window.removeEventListener("sisper:select-worksheet-choice", onSelectChoice);
  }, [sheets]);

  useEffect(() => {
    if (!onWorksheetChoicesChange) return;
    const choices: WorksheetChoiceItem[] = sheets.map((s) => ({
      id: `nota-sheet-${s.id}`,
      label: s.title,
      badge: s.kind === "bumbu" ? "BUMBU" : s.kind === "otomatis" ? "AUTO" : undefined,
      dotColor:
        s.kind === "otomatis"
          ? "bg-emerald-600"
          : s.kind === "bumbu"
          ? "bg-amber-500"
          : "bg-indigo-600",
      isActive: activeSheet.id === s.id,
      targetDomId: "print-area-nota-logistik",
    }));
    onWorksheetChoicesChange(choices);
  }, [onWorksheetChoicesChange, sheets, activeSheet.id]);

  // Settings for Target Price and Classifications (live from App pmSettings or scoped storage)
  const settings = useMemo(() => {
    const fallback = {
      porsiKecilHarga: 8000,
      porsiBesarHarga: 10000,
      porsiKecilSasaranIds: [
        "tk_paud_lb",
        "sd_kelas_1_3",
        "anak_balita",
        "anak_balita_13_59",
        "balita_6_11",
      ],
      porsiBesarSasaranIds: [
        "sd_kelas_4_6",
        "smp_mts_smplb",
        "sma_smk_ma",
        "pendidik",
        "tenaga_kependidikan",
        "ibu_hamil",
        "ibu_menyusui",
      ],
    };
    if (pmSettingsProp && typeof pmSettingsProp === "object") {
      return {
        ...fallback,
        ...pmSettingsProp,
        porsiKecilHarga: Number(pmSettingsProp.porsiKecilHarga) || fallback.porsiKecilHarga,
        porsiBesarHarga: Number(pmSettingsProp.porsiBesarHarga) || fallback.porsiBesarHarga,
        porsiKecilSasaranIds: Array.isArray(pmSettingsProp.porsiKecilSasaranIds)
          ? pmSettingsProp.porsiKecilSasaranIds
          : fallback.porsiKecilSasaranIds,
        porsiBesarSasaranIds: Array.isArray(pmSettingsProp.porsiBesarSasaranIds)
          ? pmSettingsProp.porsiBesarSasaranIds
          : fallback.porsiBesarSasaranIds,
      };
    }
    const saved = readScopedWorkspaceStorage("sisper_pm_settings", userUid);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        return {
          ...fallback,
          ...parsed,
          porsiKecilHarga: Number(parsed?.porsiKecilHarga) || fallback.porsiKecilHarga,
          porsiBesarHarga: Number(parsed?.porsiBesarHarga) || fallback.porsiBesarHarga,
        };
      } catch {}
    }
    return fallback;
  }, [pmSettingsProp, userUid]);

  const planningMode = useMemo<"with_bumbu_10" | "all_ingredients">(() => {
    if (foodCostExtras?.planningMode === "all_ingredients" || foodCostExtras?.planningMode === "with_bumbu_10") {
      return foodCostExtras.planningMode;
    }
    const saved = readScopedWorkspaceStorage("sisper_planning_mode", userUid);
    return saved === "all_ingredients" ? "all_ingredients" : "with_bumbu_10";
  }, [foodCostExtras?.planningMode, userUid, foodCostDays]);

  // Auto-derived Tanggal from Profil SPPG dates
  const autoTanggal = useMemo(() => {
    if (mode === "gabungan") {
      const datesList = selectedDays
        .map((d) => profile.periodeDates?.[d - 1])
        .filter(Boolean);
      if (datesList.length > 0) {
        const first = formatIndonesianDate(datesList[0]);
        const last = formatIndonesianDate(datesList[datesList.length - 1]);
        return first === last ? first : `Gabungan Siklus: ${first} s.d. ${last}`;
      }
      return "";
    }
    const defaultDateStr = profile.periodeDates?.[selectedDay - 1] || "";
    return defaultDateStr ? formatIndonesianDate(defaultDateStr) : "";
  }, [selectedDay, selectedDays, mode, profile.periodeDates]);

  // Clear manual date override whenever day/mode/profile dates change
  useEffect(() => {
    setTanggalOverride("");
  }, [selectedDay, selectedDays, mode, profile.periodeDates]);

  const effectiveTanggal = tanggalOverride || autoTanggal;
  const dari = profile.namaLembaga || "SPPG";
  const alamat = profile.alamat || "-";

  // Compute RAB, Rincian Hitungan Food Cost, Bumbu Allocation, and Surplus
  const summaryStats = useMemo(() => {
    const isCombined = mode === "gabungan";
    const daysToProcess = isCombined ? selectedDays : [selectedDay];

    let totalRAB = 0;
    let rabPorsiKecilTotal = 0;
    let rabPorsiBesarTotal = 0;
    let totalPMKecil = 0;
    let totalPMBesar = 0;

    let totalActualCost = 0;
    let porsiKecilActualCostTotal = 0;
    let porsiBesarActualCostTotal = 0;

    let totalBumbu10Nominal = 0;
    let bumbuKecilNominalTotal = 0;
    let bumbuBesarNominalTotal = 0;

    const kecilIds: string[] = settings.porsiKecilSasaranIds || [];
    const besarIds: string[] = settings.porsiBesarSasaranIds || [];
    const sharedIds = [
      "sampel",
      ...besarIds.filter((id) => kecilIds.includes(id)),
    ];

    daysToProcess.forEach((d) => {
      const dateStr = profile?.periodeDates?.[d - 1] || "";
      const dayPM = harianPM.find((h) => h.hariKe === d) || { sasaran: [] };
      let pmKecil = 0;
      let pmBesar = 0;

      kecilIds.forEach((sId: string) => {
        const sasItem = dayPM.sasaran?.find((item) => item.id === sId);
        if (sasItem) {
          const isShared = sId === "sampel" || besarIds.includes(sId);
          pmKecil += isShared
            ? Number(sasItem.porsiKecil) || 0
            : (Number(sasItem.porsiKecil) || 0) + (Number(sasItem.porsiBesar) || 0);
        }
      });

      besarIds.forEach((sId: string) => {
        const sasItem = dayPM.sasaran?.find((item) => item.id === sId);
        if (sasItem) {
          const isShared = sId === "sampel" || kecilIds.includes(sId);
          pmBesar += isShared
            ? Number(sasItem.porsiBesar) || 0
            : (Number(sasItem.porsiKecil) || 0) + (Number(sasItem.porsiBesar) || 0);
        }
      });

      const matchingDays = foodCostDays.filter(
        (fd) =>
          Number(fd.hariKe) === d &&
          (!isIsoDateString(fd.tanggal) || !isIsoDateString(dateStr) || fd.tanggal === dateStr)
      );
      const primaryDayFC = matchingDays[0];
      if (primaryDayFC && primaryDayFC.customPmBesarCount !== undefined) {
        pmBesar = primaryDayFC.customPmBesarCount;
      }
      if (primaryDayFC && primaryDayFC.customPmKecilCount !== undefined) {
        pmKecil = primaryDayFC.customPmKecilCount;
      }

      totalPMKecil += pmKecil;
      totalPMBesar += pmBesar;

      const rabKecilDay = pmKecil * (settings.porsiKecilHarga || 8000);
      const rabBesarDay = pmBesar * (settings.porsiBesarHarga || 10000);
      rabPorsiKecilTotal += rabKecilDay;
      rabPorsiBesarTotal += rabBesarDay;
      totalRAB += rabKecilDay + rabBesarDay;

      matchingDays.forEach((dayData) => {
        const dayBumbuPct = dayData.bumbuPct ?? bumbuPct;

        if (
          dayData.activeMode === "kategori" &&
          Array.isArray(dayData.categoryEntries) &&
          dayData.categoryEntries.length > 0
        ) {
          const isAlergi = dayData.jenisMenu.includes("Alergi");
          const fcSampelCount = dayData.categoryEntries.filter((e) =>
            (e.sasaranIds || []).includes("sampel")
          ).length;
          const fcAlergiSampelCount = dayData.categoryEntries.filter((e) =>
            (e.sasaranIds || []).includes("alergi_sampel")
          ).length;
          const sampelRow = dayPM.sasaran?.find((s) => s.id === "sampel");

          dayData.categoryEntries.forEach((ce) => {
            if (!ce.bahanList || ce.bahanList.length === 0) return;
            const entryPm =
              ce.customPmCount !== undefined
                ? ce.customPmCount
                : (ce.sasaranIds || []).reduce((sum, sId) => {
                    if (sId === "sampel" && fcSampelCount <= 1) {
                      if (isAlergi) {
                        const algSum =
                          (Number(sampelRow?.alergiBesar) || 0) +
                          (Number(sampelRow?.alergiKecil) || 0);
                        if (algSum > 0) return sum + algSum;
                      }
                      return (
                        sum +
                        (Number(sampelRow?.porsiBesar) || 0) +
                        (Number(sampelRow?.porsiKecil) || 0)
                      );
                    }
                    if (sId === "alergi_sampel" && fcAlergiSampelCount <= 1) {
                      return (
                        sum +
                        (Number(sampelRow?.alergiBesar) || 0) +
                        (Number(sampelRow?.alergiKecil) || 0)
                      );
                    }
                    return sum + resolveSasaranPmFromTable2(dayPM.sasaran, sId, ce.porsi, isAlergi, sharedIds);
                  }, 0);
            const entryBuf = ce.bufferPct !== undefined ? ce.bufferPct : (dayData.bufferPct ?? 2.5);
            const resCat =
              ce.porsi === "besar"
                ? calculateDay(ce.bahanList, [], entryPm, 0, entryBuf, tkpiList, dayBumbuPct)
                : calculateDay([], ce.bahanList, 0, entryPm, entryBuf, tkpiList, dayBumbuPct);

            if (ce.porsi === "besar") {
              const actual =
                planningMode === "with_bumbu_10" ? resCat.subtotalBesarCost : resCat.totalBesarBahanCost;
              porsiBesarActualCostTotal += actual;
              totalActualCost += actual;
              bumbuBesarNominalTotal += resCat.bumbuBesarCost;
              totalBumbu10Nominal += resCat.bumbuBesarCost;
            } else {
              const actual =
                planningMode === "with_bumbu_10" ? resCat.subtotalKecilCost : resCat.totalKecilBahanCost;
              porsiKecilActualCostTotal += actual;
              totalActualCost += actual;
              bumbuKecilNominalTotal += resCat.bumbuKecilCost;
              totalBumbu10Nominal += resCat.bumbuKecilCost;
            }
          });
          return;
        }

        const dayPmBesar =
          dayData.customPmBesarCount !== undefined ? dayData.customPmBesarCount : pmBesar;
        const dayPmKecil =
          dayData.customPmKecilCount !== undefined ? dayData.customPmKecilCount : pmKecil;

        const calcDay = calculateDay(
          dayData.porsiBesarBahan || [],
          dayData.porsiKecilBahan || [],
          dayPmBesar,
          dayPmKecil,
          dayData.bufferPct ?? 2.5,
          tkpiList,
          dayBumbuPct
        );

        const actualKecil =
          planningMode === "with_bumbu_10" ? calcDay.subtotalKecilCost : calcDay.totalKecilBahanCost;
        const actualBesar =
          planningMode === "with_bumbu_10" ? calcDay.subtotalBesarCost : calcDay.totalBesarBahanCost;

        porsiKecilActualCostTotal += actualKecil;
        porsiBesarActualCostTotal += actualBesar;
        totalActualCost += actualKecil + actualBesar;

        bumbuKecilNominalTotal += calcDay.bumbuKecilCost;
        bumbuBesarNominalTotal += calcDay.bumbuBesarCost;
        totalBumbu10Nominal += calcDay.bumbuKecilCost + calcDay.bumbuBesarCost;
      });
    });

    // Include custom Food Cost tables matching selected planning dates (never leak onto empty Food Cost dates)
    if (daysToProcess.length > 0) {
      let customTables: any[] = [];
      if (Array.isArray(foodCostExtras?.customTables)) {
        customTables = foodCostExtras.customTables;
      } else {
        try {
          const saved = readScopedWorkspaceStorage("sppg_custom_fc_tables_v1", userUid);
          if (saved) customTables = JSON.parse(saved);
        } catch {}
      }

      const selectedDateStrs = new Set(
        daysToProcess.map((d) => profile?.periodeDates?.[d - 1] || "").filter(Boolean)
      );
      const hasAnyFcInDays = daysToProcess.some((d) => {
        const dateStr = profile?.periodeDates?.[d - 1] || "";
        return foodCostDays.some(
          (fd) =>
            Number(fd.hariKe) === d &&
            (!isIsoDateString(fd.tanggal) || !isIsoDateString(dateStr) || fd.tanggal === dateStr) &&
            (hasPopulatedFcBahan(fd.porsiBesarBahan) ||
              hasPopulatedFcBahan(fd.porsiKecilBahan) ||
              Boolean(fd.categoryEntries?.some((ce) => hasPopulatedFcBahan(ce.bahanList))))
        );
      });

      customTables.forEach((t) => {
        if (!hasPopulatedFcBahan(t?.bahanList)) return;
        if (t?.tanggal && !selectedDateStrs.has(t.tanggal)) return;
        if (!t?.tanggal && t?.hariKe !== undefined && !daysToProcess.includes(Number(t.hariKe))) {
          return;
        }
        if (!t?.tanggal && t?.hariKe === undefined && !hasAnyFcInDays) {
          return;
        }

        const pCount = Number(t.pmCount) || 0;
        const pPrice =
          Number(t.plafon) ||
          (t.porsi === "besar" ? settings.porsiBesarHarga : settings.porsiKecilHarga);
        totalRAB += pCount * pPrice;
        if (t.porsi === "besar") {
          rabPorsiBesarTotal += pCount * pPrice;
        } else {
          rabPorsiKecilTotal += pCount * pPrice;
        }

        const calcCustom =
          t.porsi === "besar"
            ? calculateDay(t.bahanList || [], [], pCount, 0, t.bufferPct ?? 2.5, tkpiList, bumbuPct)
            : calculateDay([], t.bahanList || [], 0, pCount, t.bufferPct ?? 2.5, tkpiList, bumbuPct);

        if (t.porsi === "besar") {
          const actual =
            planningMode === "with_bumbu_10" ? calcCustom.subtotalBesarCost : calcCustom.totalBesarBahanCost;
          porsiBesarActualCostTotal += actual;
          totalActualCost += actual;
          bumbuBesarNominalTotal += calcCustom.bumbuBesarCost;
          totalBumbu10Nominal += calcCustom.bumbuBesarCost;
        } else {
          const actual =
            planningMode === "with_bumbu_10" ? calcCustom.subtotalKecilCost : calcCustom.totalKecilBahanCost;
          porsiKecilActualCostTotal += actual;
          totalActualCost += actual;
          bumbuKecilNominalTotal += calcCustom.bumbuKecilCost;
          totalBumbu10Nominal += calcCustom.bumbuKecilCost;
        }
      });
    }

    const sisaEfisiensiAnggaran = totalRAB - totalActualCost;
    const porsiKecilPerPorsi =
      totalPMKecil > 0 ? Math.round(porsiKecilActualCostTotal / totalPMKecil) : 0;
    const porsiBesarPerPorsi =
      totalPMBesar > 0 ? Math.round(porsiBesarActualCostTotal / totalPMBesar) : 0;

    return {
      isCombined,
      daysToProcess,
      totalRAB,
      rabPorsiKecilTotal,
      rabPorsiBesarTotal,
      totalPMKecil,
      totalPMBesar,
      totalActualCost,
      porsiKecilActualCostTotal,
      porsiBesarActualCostTotal,
      porsiKecilPerPorsi,
      porsiBesarPerPorsi,
      totalBumbu10Nominal,
      bumbuKecilNominalTotal,
      bumbuBesarNominalTotal,
      sisaEfisiensiAnggaran,
    };
  }, [mode, selectedDays, selectedDay, harianPM, settings, foodCostDays, foodCostExtras?.customTables, tkpiList, bumbuPct, planningMode, userUid, profile?.periodeDates, hasPopulatedFcBahan]);

  const calculateRowTotal = (row: NotaItem): number => {
    if (!row.nama || row.nama.trim() === "") return 0;
    const qty = Number(row.jumlah) || 0;
    const price = Number(row.hargaSatuan) || 0;
    return qty * price;
  };

  // Main Food Cost ingredient extraction (returns ALL unpadded items)
  const computeRawMergedIngredients = useCallback(
    (dayNums: number[]): NotaItem[] => {
      const parseVal = (val: number | string | undefined | null): number => {
        if (val === undefined || val === null) return 0;
        if (typeof val === "number") return val;
        const str = String(val).trim();
        if (!str) return 0;
        try {
          const sanitized = str.replace(/[^0-9+\-*/().\s]/g, "");
          if (!sanitized.trim()) return 0;
          const evaluated = new Function(`return (${sanitized})`)();
          if (typeof evaluated === "number" && !isNaN(evaluated) && isFinite(evaluated)) {
            return evaluated;
          }
        } catch {}
        const parsed = parseFloat(str);
        return isNaN(parsed) ? 0 : parsed;
      };

      const aggregated: Record<
        string,
        {
          nama: string;
          sumKg: number;
          sumPotong: number;
          sumEkor: number;
          sumButir: number;
          hargaSatuan: number;
          defaultUnit: string;
        }
      > = {};

      const getFoodCostUnit = (item: any) => {
        const jChoice = item.jumlahBufferChoice || "auto";
        let unit = "Kg";
        if (jChoice === "auto") {
          const selectedBase = item.bufferBase || "auto";
          if (selectedBase === "kg") unit = "Kg";
          else if (selectedBase === "potong") unit = "Potong";
          else if (selectedBase === "ekor") unit = "Ekor";
          else if (selectedBase === "custom") unit = "Custom";
          else {
            if (parseVal(item.potong) > 0) unit = "Potong";
            else if (parseVal(item.ekor) > 0) unit = "Ekor";
            else unit = "Kg";
          }
        } else {
          const baseType = jChoice.split("_")[0];
          if (baseType === "kg") unit = "Kg";
          else if (baseType === "potong") unit = "Potong";
          else if (baseType === "ekor") unit = "Ekor";
          else if (baseType === "custom") unit = "Custom";
        }
        if (unit === "Custom") return guessSatuan(item.nama);
        return unit;
      };

      const processItems = (itemsList: any[], pmCount: number, bufferPct: number) => {
        itemsList.forEach((item) => {
          const rawName = item.nama;
          if (!rawName || rawName.trim() === "" || rawName.trim().toLowerCase() === "ketik bahan...") {
            return;
          }
          if ((item.butir || 0) <= 0 && (item.totalKebutuhanKg || 0) <= 0) return;

          const key =
            item.tkpiId && item.tkpiId !== "unknown"
              ? item.tkpiId
              : rawName.trim().toLowerCase();

          const addBuffer =
            !item.jumlahBufferChoice ||
            item.jumlahBufferChoice.endsWith("_with") ||
            item.jumlahBufferChoice === "auto";
          const rowBufferPct =
            item.bufferBase === "custom" && item.bufferCustomVal !== undefined
              ? parseVal(item.bufferCustomVal)
              : bufferPct;
          const bufMult = addBuffer ? 1 + rowBufferPct / 100 : 1;

          const kgVal = (item.totalKebutuhanKg || 0) * bufMult;
          const potongVal = parseVal(item.potong) * pmCount * bufMult;
          const ekorVal = parseVal(item.ekor) * pmCount * bufMult;
          const activeVal =
            typeof item.butir === "number" && item.butir > 0
              ? item.butir
              : (item.totalKebutuhanKg || 0) * bufMult;
          const activeUnit = getFoodCostUnit(item);

          if (!aggregated[key]) {
            aggregated[key] = {
              nama: rawName.trim(),
              sumKg: kgVal,
              sumPotong: potongVal,
              sumEkor: ekorVal,
              sumButir: activeVal,
              hargaSatuan: item.hargaSatuan,
              defaultUnit: activeUnit,
            };
          } else {
            aggregated[key].sumKg += kgVal;
            aggregated[key].sumPotong += potongVal;
            aggregated[key].sumEkor += ekorVal;
            aggregated[key].sumButir += activeVal;
            if (item.hargaSatuan > aggregated[key].hargaSatuan) {
              aggregated[key].hargaSatuan = item.hargaSatuan;
            }
          }
        });
      };

      const besarSasaranIds = settings?.porsiBesarSasaranIds || [
        "sd_kelas_4_6",
        "smp_mts_smplb",
        "sma_smk_ma",
        "pendidik",
        "tenaga_kependidikan",
        "ibu_hamil",
        "ibu_menyusui",
        "sampel",
      ];
      const kecilSasaranIds = settings?.porsiKecilSasaranIds || [
        "tk_paud_lb",
        "sd_kelas_1_3",
        "anak_balita",
        "anak_balita_13_59",
        "balita_6_11",
        "sampel",
      ];

      dayNums.forEach((dayNum) => {
        const dateStr = profile?.periodeDates?.[dayNum - 1] || "";
        const dayPM = harianPM.find((h) => h.hariKe === dayNum) || { sasaran: [] };
        const matchingDays = foodCostDays.filter(
          (d) =>
            d.hariKe === dayNum &&
            (!isIsoDateString(d.tanggal) || !isIsoDateString(dateStr) || d.tanggal === dateStr)
        );

        matchingDays.forEach((dayData) => {
          const isAlergi = dayData.jenisMenu.includes("Alergi");

          const sharedIds = [
            "sampel",
            ...besarSasaranIds.filter((id) => kecilSasaranIds.includes(id)),
          ];
          const getCategoryPmCount = (sId: string, porsi: "besar" | "kecil"): number =>
            resolveSasaranPmFromTable2(dayPM.sasaran, sId, porsi, isAlergi, sharedIds);

          if (
            dayData.activeMode === "kategori" &&
            Array.isArray(dayData.categoryEntries) &&
            dayData.categoryEntries.length > 0
          ) {
            const fcSampelCount = dayData.categoryEntries.filter((e) =>
              (e.sasaranIds || []).includes("sampel")
            ).length;
            const fcAlergiSampelCount = dayData.categoryEntries.filter((e) =>
              (e.sasaranIds || []).includes("alergi_sampel")
            ).length;
            const sampelRow = dayPM.sasaran?.find((s) => s.id === "sampel");

            dayData.categoryEntries.forEach((ce) => {
              if (!ce.bahanList || ce.bahanList.length === 0) return;
              const entryPm =
                ce.customPmCount !== undefined
                  ? ce.customPmCount
                  : (ce.sasaranIds || []).reduce((sum, sId) => {
                      if (sId === "sampel" && fcSampelCount <= 1) {
                        if (isAlergi) {
                          const algSum =
                            (Number(sampelRow?.alergiBesar) || 0) +
                            (Number(sampelRow?.alergiKecil) || 0);
                          if (algSum > 0) return sum + algSum;
                        }
                        return (
                          sum +
                          (Number(sampelRow?.porsiBesar) || 0) +
                          (Number(sampelRow?.porsiKecil) || 0)
                        );
                      }
                      if (sId === "alergi_sampel" && fcAlergiSampelCount <= 1) {
                        return (
                          sum +
                          (Number(sampelRow?.alergiBesar) || 0) +
                          (Number(sampelRow?.alergiKecil) || 0)
                        );
                      }
                      return sum + getCategoryPmCount(sId, ce.porsi);
                    }, 0);
              const entryBuf = ce.bufferPct !== undefined ? ce.bufferPct : (dayData.bufferPct ?? 2.5);
              const resCat =
                ce.porsi === "besar"
                  ? calculateDay(
                      ce.bahanList,
                      [],
                      entryPm,
                      0,
                      entryBuf,
                      tkpiList,
                      dayData.bumbuPct ?? bumbuPct
                    )
                  : calculateDay(
                      [],
                      ce.bahanList,
                      0,
                      entryPm,
                      entryBuf,
                      tkpiList,
                      dayData.bumbuPct ?? bumbuPct
                    );
              const itemsCat =
                ce.porsi === "besar" ? resCat.porsiBesarItems : resCat.porsiKecilItems;
              processItems(itemsCat, entryPm, entryBuf);
            });
            return;
          }

          let pmBesar = 0;
          let pmKecil = 0;

          besarSasaranIds.forEach((sId: string) => {
            const sasItem = dayPM.sasaran?.find((item) => item.id === sId);
            if (sasItem) {
              const isShared = sId === "sampel" || kecilSasaranIds.includes(sId);
              if (isAlergi) {
                const cAlergi = Number(sasItem.alergiBesar) || 0;
                const cNormal = isShared
                  ? Number(sasItem.porsiBesar) || 0
                  : (Number(sasItem.porsiKecil) || 0) + (Number(sasItem.porsiBesar) || 0);
                pmBesar += cAlergi > 0 ? cAlergi : cNormal;
              } else {
                pmBesar += isShared
                  ? Number(sasItem.porsiBesar) || 0
                  : (Number(sasItem.porsiKecil) || 0) + (Number(sasItem.porsiBesar) || 0);
              }
            }
          });

          kecilSasaranIds.forEach((sId: string) => {
            const sasItem = dayPM.sasaran?.find((item) => item.id === sId);
            if (sasItem) {
              const isShared = sId === "sampel" || besarSasaranIds.includes(sId);
              if (isAlergi) {
                const cAlergi = Number(sasItem.alergiKecil) || 0;
                const cNormal = isShared
                  ? Number(sasItem.porsiKecil) || 0
                  : (Number(sasItem.porsiKecil) || 0) + (Number(sasItem.porsiBesar) || 0);
                pmKecil += cAlergi > 0 ? cAlergi : cNormal;
              } else {
                pmKecil += isShared
                  ? Number(sasItem.porsiKecil) || 0
                  : (Number(sasItem.porsiKecil) || 0) + (Number(sasItem.porsiBesar) || 0);
              }
            }
          });

          if (dayData.customPmBesarCount !== undefined) pmBesar = dayData.customPmBesarCount;
          if (dayData.customPmKecilCount !== undefined) pmKecil = dayData.customPmKecilCount;

          const result = calculateDay(
            dayData.porsiBesarBahan,
            dayData.porsiKecilBahan,
            pmBesar,
            pmKecil,
            dayData.bufferPct ?? 2.5,
            tkpiList,
            dayData.bumbuPct ?? bumbuPct
          );
          processItems(result.porsiBesarItems, result.jumlahPMBesar, dayData.bufferPct ?? 2.5);
          processItems(result.porsiKecilItems, result.jumlahPMKecil, dayData.bufferPct ?? 2.5);
        });
      });

      // Custom Food Cost tables matching selected planning dates (never leak onto empty Food Cost dates)
      let customTables: any[] = [];
      if (Array.isArray(foodCostExtras?.customTables)) {
        customTables = foodCostExtras.customTables;
      } else {
        try {
          const saved = readScopedWorkspaceStorage("sppg_custom_fc_tables_v1", userUid);
          if (saved) customTables = JSON.parse(saved);
        } catch {}
      }

      const selectedDateStrs = new Set(
        dayNums.map((d) => profile?.periodeDates?.[d - 1] || "").filter(Boolean)
      );
      const hasAnyFcInDays = dayNums.some((d) => {
        const dateStr = profile?.periodeDates?.[d - 1] || "";
        return foodCostDays.some(
          (fd) =>
            Number(fd.hariKe) === d &&
            (!isIsoDateString(fd.tanggal) || !isIsoDateString(dateStr) || fd.tanggal === dateStr) &&
            (hasPopulatedFcBahan(fd.porsiBesarBahan) ||
              hasPopulatedFcBahan(fd.porsiKecilBahan) ||
              Boolean(fd.categoryEntries?.some((ce) => hasPopulatedFcBahan(ce.bahanList))))
        );
      });

      customTables.forEach((table) => {
        if (!hasPopulatedFcBahan(table?.bahanList)) return;
        if (table?.tanggal && !selectedDateStrs.has(table.tanggal)) return;
        if (!table?.tanggal && table?.hariKe !== undefined && !dayNums.includes(Number(table.hariKe))) {
          return;
        }
        if (!table?.tanggal && table?.hariKe === undefined && !hasAnyFcInDays) {
          return;
        }
        const resultsCustom =
          table.porsi === "besar"
            ? calculateDay(table.bahanList, [], table.pmCount, 0, table.bufferPct ?? 2.5, tkpiList, bumbuPct)
            : calculateDay([], table.bahanList, 0, table.pmCount, table.bufferPct ?? 2.5, tkpiList, bumbuPct);
        const itemsCustom =
          table.porsi === "besar" ? resultsCustom.porsiBesarItems : resultsCustom.porsiKecilItems;
        processItems(itemsCustom, table.pmCount, table.bufferPct ?? 2.5);
      });

      return Object.values(aggregated).map((x, idx) => {
        const initialUnit = x.defaultUnit || guessSatuan(x.nama);
        const initialJumlah = x.sumButir > 0 ? x.sumButir : x.sumKg;
        return {
          id: `merged_${idx}_${Date.now()}`,
          nama: x.nama,
          jumlah: parseFloat(initialJumlah.toFixed(1)),
          satuan: initialUnit,
          hargaSatuan: x.hargaSatuan,
          sumKg: parseFloat(x.sumKg.toFixed(1)),
          sumPotong: parseFloat(x.sumPotong.toFixed(1)),
          sumEkor: parseFloat(x.sumEkor.toFixed(1)),
          sumButir: parseFloat(x.sumButir.toFixed(1)),
          defaultUnit: initialUnit,
          selectedUnitType: "foodcost" as const,
          customUnit: "",
        };
      });
    },
    [foodCostDays, foodCostExtras?.customTables, harianPM, tkpiList, settings, bumbuPct, userUid, profile?.periodeDates, hasPopulatedFcBahan]
  );

  const getStorageKey = useCallback(
    (sheetId: string, m: string, sDay: number, sDays: number[]) => {
      const periodKey =
        m === "harian"
          ? `harian_${getDateLockKey(profile?.periodeDates, sDay)}`
          : `gabungan_${[...sDays]
              .sort((a, b) => a - b)
              .map((d) => getDateLockKey(profile?.periodeDates, d))
              .join("_")}`;
      if (sheetId === "sheet_otomatis") {
        return `sisper_nota_items_${periodKey}`;
      }
      return `sisper_nota_sheet_${sheetId}_${periodKey}`;
    },
    [profile?.periodeDates]
  );

  const readPersistedRowsForKey = useCallback(
    (key: string): { exists: boolean; rows: NotaItem[] } => {
      const fromRef = savedItemsByKeyRef.current[key];
      if (Array.isArray(fromRef)) {
        const cleaned = stripEmptyNotaItems(fromRef);
        if (cleaned.length > 0 || fromRef.length === 0) {
          return { exists: true, rows: cleaned };
        }
      }
      const saved = readScopedWorkspaceStorage(key, userUid);
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) {
            const cleaned = stripEmptyNotaItems(parsed);
            if (cleaned.length > 0 || parsed.length === 0) {
              return { exists: true, rows: cleaned };
            }
          }
        } catch {}
      }
      return { exists: false, rows: [] };
    },
    [userUid]
  );

  // Resolve active items for Nota Bahan Baku Utama or Nota Bahan Baku Bumbu
  // (saved modifications/additions take precedence over live Food Cost)
  const resolveBuiltinSheetItems = useCallback(
    (
      kind: "bahan_baku" | "bumbu",
      dayNums: number[],
      ignoreSaved = false
    ): NotaItem[] => {
      const targetSheetId = kind === "bahan_baku" ? "sheet_bahan_baku" : "sheet_bumbu";
      const key = getStorageKey(targetSheetId, mode, selectedDay, selectedDays);
      const hasFcOnDays = dayNums.some((d) => dayHasFoodCostPlanning(d));

      if (!ignoreSaved) {
        const persisted = readPersistedRowsForKey(key);
        if (persisted.exists && (persisted.rows.length > 0 || hasFcOnDays || isEffectiveLocked)) {
          return persisted.rows;
        }
      }

      if (!hasFcOnDays) {
        return [];
      }

      const allRaw = computeRawMergedIngredients(dayNums);
      return kind === "bahan_baku"
        ? allRaw.filter((it) => !isBumbuIngredient(it.nama))
        : allRaw.filter((it) => isBumbuIngredient(it.nama));
    },
    [
      getStorageKey,
      mode,
      selectedDay,
      selectedDays,
      dayHasFoodCostPlanning,
      readPersistedRowsForKey,
      isEffectiveLocked,
      computeRawMergedIngredients,
    ]
  );

  // Build default rows for a given sheet kind (without empty padding)
  const buildDefaultItemsForSheet = useCallback(
    (sheet: NotaSheetMeta, dayNums: number[], ignoreSavedSubSheets = false): NotaItem[] => {
      if (sheet.kind === "custom") {
        return [];
      }
      if (sheet.kind === "otomatis") {
        const mainItems = resolveBuiltinSheetItems("bahan_baku", dayNums, ignoreSavedSubSheets);
        const bumbuItems = resolveBuiltinSheetItems("bumbu", dayNums, ignoreSavedSubSheets);
        const seenIds = new Set<string>();
        return [...mainItems, ...bumbuItems].map((it, idx) => {
          let uid = it.id;
          if (!uid || seenIds.has(uid)) {
            uid = `auto_${idx}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          }
          seenIds.add(uid);
          return { ...it, id: uid };
        });
      }
      const hasFcOnDays = dayNums.some((d) => dayHasFoodCostPlanning(d));
      if (!hasFcOnDays) return [];
      const allRaw = computeRawMergedIngredients(dayNums);
      if (sheet.kind === "bahan_baku") {
        return allRaw.filter((it) => !isBumbuIngredient(it.nama));
      }
      return allRaw.filter((it) => isBumbuIngredient(it.nama));
    },
    [resolveBuiltinSheetItems, dayHasFoodCostPlanning, computeRawMergedIngredients]
  );

  const loadSheetItems = useCallback(
    (forceReset = false) => {
      if (forceReset && isEffectiveLocked) return;
      const dayNums = mode === "gabungan" ? selectedDays : [selectedDay];
      const key = getStorageKey(activeSheet.id, mode, selectedDay, selectedDays);
      const hasFcOnDays = dayNums.some((d) => dayHasFoodCostPlanning(d));

      if (forceReset) {
        dirtyOwnerKeyRef.current = "";
        removeScopedWorkspaceStorage(key, userUid);
        if (savedItemsByKeyRef.current[key]) {
          const nextMap = { ...savedItemsByKeyRef.current };
          delete nextMap[key];
          savedItemsByKeyRef.current = nextMap;
          pushNotaDataToParent();
        }
        const fresh = buildDefaultItemsForSheet(activeSheet, dayNums, false);
        setItems(fresh);
        setItemsOwnerKey(key);
        return;
      }

      // Nota Otomatis with autoModeFix enabled always combines ALL rows from Nota Bahan Baku Utama & Bumbu
      const shouldForceLiveAuto = activeSheet.kind === "otomatis" && autoModeFix;

      if (!shouldForceLiveAuto) {
        const persisted = readPersistedRowsForKey(key);
        if (
          persisted.exists &&
          (persisted.rows.length > 0 || hasFcOnDays || activeSheet.kind === "custom" || isEffectiveLocked)
        ) {
          dirtyOwnerKeyRef.current = "";
          setItems(persisted.rows);
          setItemsOwnerKey(key);
          return;
        }
      }

      dirtyOwnerKeyRef.current = "";
      const fresh = buildDefaultItemsForSheet(activeSheet, dayNums, false);
      setItems(fresh);
      setItemsOwnerKey(key);
    },
    [
      activeSheet,
      autoModeFix,
      mode,
      selectedDay,
      selectedDays,
      getStorageKey,
      buildDefaultItemsForSheet,
      dayHasFoodCostPlanning,
      readPersistedRowsForKey,
      userUid,
      isEffectiveLocked,
      pushNotaDataToParent,
    ]
  );

  useEffect(() => {
    loadSheetItems(false);
  }, [loadSheetItems, notaCloudRevision]);

  // Persist ONLY when the active sheet was actually modified/added by the user (so unmodified sheets stay live-synced)
  useEffect(() => {
    if (isEffectiveLocked) return;
    if (activeSheet.kind === "otomatis" && autoModeFix) return;
    const key = getStorageKey(activeSheet.id, mode, selectedDay, selectedDays);
    if (itemsOwnerKey !== key) return;
    if (dirtyOwnerKeyRef.current !== key) return;

    const cleaned = stripEmptyNotaItems(items);
    const hasFilledRow = cleaned.length > 0;

    if (!hasFoodCostForActiveDays && !hasFilledRow && activeSheet.kind !== "custom") {
      removeScopedWorkspaceStorage(key, userUid);
      if (savedItemsByKeyRef.current[key]) {
        const nextMap = { ...savedItemsByKeyRef.current };
        delete nextMap[key];
        savedItemsByKeyRef.current = nextMap;
        pushNotaDataToParent();
      }
      return;
    }

    writeScopedWorkspaceStorage(key, JSON.stringify(cleaned), userUid);
    const prevStr = JSON.stringify(savedItemsByKeyRef.current[key] || null);
    const curStr = JSON.stringify(cleaned);
    if (prevStr !== curStr) {
      savedItemsByKeyRef.current = {
        ...savedItemsByKeyRef.current,
        [key]: cleaned,
      };
      pushNotaDataToParent();
    }
  }, [
    items,
    itemsOwnerKey,
    activeSheet,
    autoModeFix,
    hasFoodCostForActiveDays,
    mode,
    selectedDay,
    selectedDays,
    getStorageKey,
    userUid,
    isEffectiveLocked,
    pushNotaDataToParent,
  ]);

  // Sheet CRUD handlers
  const handleCreateSheet = (e: React.FormEvent) => {
    e.preventDefault();
    if (isEffectiveLocked) return;
    const trimmed = newSheetTitle.trim();
    if (!trimmed) return;
    const id = `sheet_custom_${Date.now()}`;
    const newMeta: NotaSheetMeta = {
      id,
      title: trimmed,
      kind: "custom",
      kepada: newSheetKepada.trim() || "Penyedia Logistik Bahan Makanan",
      subtitle: `NOTA PESANAN — ${trimmed.toUpperCase()}`,
    };

    const dayNums = mode === "gabungan" ? selectedDays : [selectedDay];
    let initialRows: NotaItem[] = [];
    if (newSheetTemplate === "bahan_baku") {
      initialRows = resolveBuiltinSheetItems("bahan_baku", dayNums, false);
    } else if (newSheetTemplate === "bumbu") {
      initialRows = resolveBuiltinSheetItems("bumbu", dayNums, false);
    }

    const key = getStorageKey(id, mode, selectedDay, selectedDays);
    writeScopedWorkspaceStorage(key, JSON.stringify(initialRows), userUid);
    savedItemsByKeyRef.current = {
      ...savedItemsByKeyRef.current,
      [key]: initialRows,
    };

    const nextSheets = [...sheets, newMeta];
    setSheets(nextSheets);
    setActiveSheetId(id);
    pushNotaDataToParent(nextSheets, id, autoModeFix, previewWidth);
    setNewSheetTitle("");
    setNewSheetKepada("Penyedia Logistik Bahan Makanan");
    setNewSheetTemplate("blank");
    setShowAddSheetModal(false);
  };

  const handleUpdateActiveSheetMeta = (patch: Partial<NotaSheetMeta>) => {
    if (isEffectiveLocked) return;
    setSheets((prev) =>
      prev.map((s) => (s.id === activeSheet.id ? { ...s, ...patch } : s))
    );
  };

  const handleSaveSheetRename = (id: string) => {
    if (isEffectiveLocked) {
      setRenamingSheetId(null);
      setRenameDraft("");
      return;
    }
    const trimmed = renameDraft.trim();
    if (trimmed) {
      setSheets((prev) =>
        prev.map((s) =>
          s.id === id
            ? { ...s, title: trimmed, subtitle: `NOTA PESANAN — ${trimmed.toUpperCase()}` }
            : s
        )
      );
      void Promise.resolve(saveSync?.onSaveNow?.())
        .then((ok) => {
          if (ok === false) showSaveNotice("error", NOTIF_MESSAGES.GENERAL_SAVE_ERROR);
          else showSaveNotice("success", NOTIF_MESSAGES.OPERATIONAL_SUCCESS);
        })
        .catch(() => showSaveNotice("error", NOTIF_MESSAGES.GENERAL_SAVE_ERROR));
    }
    setRenamingSheetId(null);
    setRenameDraft("");
  };

  const handleConfirmDeleteSheet = () => {
    if (isEffectiveLocked || !confirmDeleteSheet) {
      setConfirmDeleteSheet(null);
      return;
    }
    const delId = confirmDeleteSheet.id;
    setSheets((prev) => prev.filter((s) => s.id !== delId));
    if (activeSheetId === delId) {
      setActiveSheetId("sheet_otomatis");
    }
    setConfirmDeleteSheet(null);
    showSaveNotice("success", NOTIF_MESSAGES.OPERATIONAL_SUCCESS);
  };

  // Row edit handlers (if editing on Nota Otomatis while autoModeFix is on, gently disengage autoModeFix so user edits stick)
  const ensureEditableMode = () => {
    const activeKey = getStorageKey(activeSheet.id, mode, selectedDay, selectedDays);
    dirtyOwnerKeyRef.current = activeKey;
    if (activeSheet.kind === "otomatis" && autoModeFix) {
      setAutoModeFix(false);
    }
  };

  const handleEditItem = (id: string, field: keyof NotaItem, value: any) => {
    if (isEffectiveLocked) return;
    ensureEditableMode();
    setItems((prevItems) =>
      prevItems.map((it) => {
        if (it.id !== id) return it;
        let parsedValue = value;
        if (field === "jumlah") {
          if (typeof value === "string") {
            parsedValue = value.endsWith(".") ? value : value === "" ? 0 : Number(value);
          } else {
            parsedValue = Number(value);
          }
        } else if (field === "hargaSatuan") {
          parsedValue = value === "" ? 0 : Number(value);
        }
        return { ...it, [field]: parsedValue };
      })
    );
  };

  const handleEditSatuan = (id: string, value: string) => {
    if (isEffectiveLocked) return;
    ensureEditableMode();
    setItems((prevItems) =>
      prevItems.map((it) =>
        it.id === id
          ? {
              ...it,
              satuan: value,
              customUnit: value,
              selectedUnitType: "custom",
            }
          : it
      )
    );
  };

  const handleUnitTypeChange = (
    id: string,
    type: "foodcost" | "kg" | "potong" | "ekor" | "custom",
    customUnitValue?: string
  ) => {
    if (isEffectiveLocked) return;
    ensureEditableMode();
    setItems((prevItems) =>
      prevItems.map((it) => {
        if (it.id !== id) return it;
        const updated = { ...it, selectedUnitType: type };
        if (customUnitValue !== undefined) updated.customUnit = customUnitValue;

        if (type === "foodcost") {
          updated.satuan = it.defaultUnit || it.satuan || "Kg";
          if ((it.sumButir || 0) > 0) {
            updated.jumlah = parseFloat((it.sumButir || 0).toFixed(1));
          }
        } else if (type === "kg") {
          updated.satuan = "Kg";
          if ((it.sumKg || 0) > 0) {
            updated.jumlah = parseFloat((it.sumKg || 0).toFixed(1));
          }
        } else if (type === "potong") {
          updated.satuan = "Potong";
          if ((it.sumPotong || 0) > 0) {
            updated.jumlah = parseFloat((it.sumPotong || 0).toFixed(1));
          }
        } else if (type === "ekor") {
          updated.satuan = "Ekor";
          if ((it.sumEkor || 0) > 0) {
            updated.jumlah = parseFloat((it.sumEkor || 0).toFixed(1));
          }
        } else {
          updated.satuan =
            customUnitValue !== undefined ? customUnitValue : it.customUnit || it.satuan || "Kg";
        }
        return updated;
      })
    );
  };

  const handleOpenAddIngredient = () => {
    if (isEffectiveLocked) return;
    setShowAddIngredientForm(true);
    setNewIngNama("");
    setNewIngJumlah("1");
    setNewIngSatuan(activeSheet.kind === "bumbu" ? "Bks" : "Kg");
    setNewIngHarga("");
    setTimeout(() => {
      newIngNameInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      newIngNameInputRef.current?.focus();
    }, 60);
  };

  const handleSubmitNewIngredient = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isEffectiveLocked) return;
    const cleanName = newIngNama.trim();
    if (!cleanName) return;
    const parsedQty = Math.max(0, parseFloat(newIngJumlah.replace(",", ".")) || 0);
    const cleanSatuan = newIngSatuan.trim() || guessSatuan(cleanName);
    const parsedHarga = Math.max(0, parseInt(newIngHarga.replace(/\D/g, ""), 10) || 0);

    ensureEditableMode();
    const newItem: NotaItem = {
      id: `manual_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      nama: cleanName,
      jumlah: parseFloat((Math.round(parsedQty * 10) / 10).toFixed(1)),
      satuan: cleanSatuan,
      hargaSatuan: parsedHarga,
      sumKg: 0,
      sumPotong: 0,
      sumEkor: 0,
      sumButir: 0,
      defaultUnit: cleanSatuan,
      selectedUnitType: "custom",
      customUnit: cleanSatuan,
    };
    setItems((prev) => [...stripEmptyNotaItems(prev), newItem]);
    setNewIngNama("");
    setNewIngJumlah("1");
    setNewIngHarga("");
    setTimeout(() => newIngNameInputRef.current?.focus(), 20);
  };

  const handleQuickAddBumbu = (preset: { nama: string; satuan: string; harga: number }) => {
    if (isEffectiveLocked) return;
    ensureEditableMode();
    setItems((prev) => {
      const cleaned = stripEmptyNotaItems(prev);
      const newRow: NotaItem = {
        id: `bumbu_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        nama: preset.nama,
        jumlah: 1,
        satuan: preset.satuan,
        hargaSatuan: preset.harga,
        sumKg: 0,
        sumPotong: 0,
        sumEkor: 0,
        sumButir: 0,
        defaultUnit: preset.satuan,
        selectedUnitType: "custom",
        customUnit: preset.satuan,
      };
      return [...cleaned, newRow];
    });
  };

  const handleDeleteItem = (id: string) => {
    if (isEffectiveLocked) return;
    ensureEditableMode();
    setItems((prev) => prev.filter((it) => it.id !== id));
  };

  const handleMergeDuplicates = () => {
    if (isEffectiveLocked) return;
    ensureEditableMode();
    const aggregated: Record<string, NotaItem> = {};
    items.forEach((item) => {
      if (!item.nama || item.nama.trim() === "") return;
      const key = item.nama.trim().toLowerCase();
      if (!aggregated[key]) {
        aggregated[key] = { ...item, nama: item.nama.trim() };
      } else {
        aggregated[key].jumlah = parseFloat((aggregated[key].jumlah + item.jumlah).toFixed(1));
        aggregated[key].sumKg = parseFloat(
          ((aggregated[key].sumKg || 0) + (item.sumKg || 0)).toFixed(1)
        );
        aggregated[key].sumPotong = parseFloat(
          ((aggregated[key].sumPotong || 0) + (item.sumPotong || 0)).toFixed(1)
        );
        aggregated[key].sumEkor = parseFloat(
          ((aggregated[key].sumEkor || 0) + (item.sumEkor || 0)).toFixed(1)
        );
        aggregated[key].sumButir = parseFloat(
          ((aggregated[key].sumButir || 0) + (item.sumButir || 0)).toFixed(1)
        );
        if (item.hargaSatuan > aggregated[key].hargaSatuan) {
          aggregated[key].hargaSatuan = item.hargaSatuan;
        }
      }
    });
    setItems(Object.values(aggregated));
  };

  const totalBelanja = useMemo(
    () => items.reduce((acc, it) => acc + calculateRowTotal(it), 0),
    [items]
  );

  const poBreakdown = useMemo(() => {
    let mainBelanja = 0;
    let bumbuBelanja = 0;
    items.forEach((it) => {
      const rowTotal = calculateRowTotal(it);
      if (rowTotal <= 0) return;
      if (isBumbuIngredient(it.nama)) bumbuBelanja += rowTotal;
      else mainBelanja += rowTotal;
    });
    return { mainBelanja, bumbuBelanja };
  }, [items]);

  const filledRowCount = useMemo(
    () => items.filter((r) => r.nama && r.nama.trim() !== "").length,
    [items]
  );

  const sheetSlug = activeSheet.title.replace(/[^A-Za-z0-9]+/g, "_");
  const periodSlug = mode === "gabungan" ? "Gabungan" : `Hari_${selectedDay}`;

  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();
    const sheetData = [
      [kopLine1],
      [kopLine2],
      [kopLine3],
      [kopLine4],
      [],
      [activeSheet.subtitle],
      [],
      [`Dari : ${dari}`],
      [`Kepada : ${activeSheet.kepada}`],
      [`Alamat : ${alamat}`],
      [`Tanggal : ${effectiveTanggal}`],
      [],
      ["No.", "Uraian Jenis Bahan Makanan", "Jumlah", "Satuan", "Harga", "Total"],
    ];

    stripEmptyNotaItems(items).forEach((row, idx) => {
      const rowTotal = calculateRowTotal(row);
      sheetData.push([
        String(idx + 1),
        row.nama.trim(),
        row.jumlah === 0 ? "" : formatJumlahDisplay(row.jumlah),
        row.satuan,
        row.hargaSatuan === 0 ? "Rp -" : `Rp ${formatNumber(row.hargaSatuan)}`,
        rowTotal === 0 ? "Rp -" : `Rp ${formatNumber(rowTotal)}`,
      ]);
    });

    sheetData.push(["TOTAL BELANJA", "", "", "", "", `Rp ${formatNumber(totalBelanja)}`]);
    sheetData.push([]);
    sheetData.push(["", "", "", "Mengetahui,"]);
    sheetData.push([
      "",
      "",
      "",
      profile.ttdConfig?.jabatanKepala || "Kepala Satuan Pelayanan Pemenuhan Gizi",
    ]);
    sheetData.push([]);
    sheetData.push([]);
    sheetData.push(["", "", "", profile.namaKepala || ""]);

    const ws = XLSX.utils.aoa_to_sheet(sheetData);
    ws["!cols"] = [
      { wch: 8 },
      { wch: 38 },
      { wch: 14 },
      { wch: 12 },
      { wch: 18 },
      { wch: 20 },
    ];
    XLSX.utils.book_append_sheet(wb, ws, activeSheet.title.slice(0, 31));
    XLSX.writeFile(wb, `${sheetSlug}_${periodSlug}.xlsx`);
  };

  const activeSelectedDateStr = profile?.periodeDates?.[selectedDay - 1] || "";
  const activeBumbuDisplay =
    mode === "harian"
      ? foodCostDays.find(
          (fd) =>
            fd.hariKe === selectedDay &&
            (!isIsoDateString(fd.tanggal) ||
              !isIsoDateString(activeSelectedDateStr) ||
              fd.tanggal === activeSelectedDateStr)
        )?.bumbuPct ?? bumbuPct
      : bumbuPct;

  const handleExportWord = async (pSize: WordPaperSize, orient: WordOrientation) => {
    setPaperSize?.(pSize);
    const modeLabel =
      mode === "gabungan"
        ? `Gabungan ${selectedDays.length} Hari`
        : `Harian (Hari Ke-${selectedDay})`;

    return await generateNotaPesananDocxBlob({
      sheetTitle: activeSheet.title,
      sheetSubtitle: activeSheet.subtitle,
      dari,
      kepada: activeSheet.kepada,
      alamat,
      tanggal: effectiveTanggal || "-",
      modeLabel,
      summary: {
        totalRAB: summaryStats.totalRAB,
        totalActualCost: summaryStats.totalActualCost,
        totalBumbu10Nominal: summaryStats.totalBumbu10Nominal,
        totalBelanja,
        totalPMKecil: summaryStats.totalPMKecil,
        totalPMBesar: summaryStats.totalPMBesar,
        bumbuPct: activeBumbuDisplay,
      },
      items: items.map((row) => ({
        nama: row.nama,
        jumlah: row.jumlah === 0 ? "" : formatJumlahDisplay(row.jumlah),
        satuan: row.satuan,
        hargaSatuan: row.hargaSatuan,
        total: calculateRowTotal(row),
      })),
      profile,
      kopLines: [kopLine1, kopLine2, kopLine3, kopLine4],
      leftLogo,
      rightLogo,
      kopConfig,
      paperSize: pSize,
      orientation: orient,
    });
  };

  const handleExportImage = async () => {
    if (isExportingImage) return;
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setIsExportingImage(true);
    try {
      const sheetSlug = (activeSheet.title || "Nota_Pesanan")
        .replace(/[^a-zA-Z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "");
      const periodSlug =
        mode === "gabungan" ? `Gabungan_${selectedDays.length}_Hari` : `Hari_Ke_${selectedDay}`;
      await downloadElementAsImage(
        "print-area-nota-logistik",
        `${sheetSlug}_${periodSlug}`,
        (msg) => setImageExportStatus(msg),
        {
          paperSize: paperSize || "A4",
          orientation: "portrait",
          paddingPx: 20,
          tightHeight: true,
        }
      );
    } finally {
      setIsExportingImage(false);
    }
  };

  return (
    <div className="space-y-5 font-sans" id="nota-pesanan-logistik-tab-container">
      {/* Dynamic Print CSS */}
      <style>{`
        @media print {
          body {
            background-color: white !important;
            color: black !important;
            font-family: Arial, Helvetica, sans-serif !important;
            margin: 0 !important;
            padding: 0 !important;
          }
          #nota-pesanan-logistik-tab-container .no-print {
            display: none !important;
          }
          .print-container {
            width: 100% !important;
            max-width: 100% !important;
            min-height: auto !important;
            padding: 0 !important;
            margin: 0 auto !important;
            box-shadow: none !important;
            border: none !important;
            background: white !important;
          }
          .print-container table {
            border-collapse: collapse !important;
            width: 100% !important;
          }
          .print-container th, .print-container td {
            border: 1px solid black !important;
            padding: 4px 6px !important;
            font-size: 10.5px !important;
            line-height: 1.2 !important;
          }
          .print-container input {
            border: none !important;
            background: transparent !important;
            color: black !important;
          }
        }
      `}</style>

      {/* UNIFORM WORKING DAY PANEL AT TOP (FOLLOWS EACH PLANNING DATE) */}
      <div className="no-print">
        <UniformWorkingDayPanel
          dates={profile?.periodeDates || []}
          totalDays={totalDays}
          selectedDay={selectedDay}
          onSelectDay={(dayNum) => setSelectedDay(dayNum)}
          multiSelect={mode === "gabungan"}
          selectedDays={selectedDays}
          onToggleMultiDay={(dayNum) =>
            setSelectedDays((prev) =>
              prev.includes(dayNum)
                ? prev.filter((x) => x !== dayNum)
                : [...prev, dayNum].sort((a, b) => a - b)
            )
          }
          onSelectAllMultiDays={() =>
            setSelectedDays(Array.from({ length: totalDays }, (_, i) => i + 1))
          }
          onClearMultiDays={() => setSelectedDays([])}
          lockedDateKeys={lockedDateKeys}
          filledDayNumbers={filledDayNumbers}
          panelLabel="PO Bahan"
          onToggleDateLock={
            onToggleDateLock
              ? async (dayNum, dateKey, nextLocked) => {
                  const activeKey = getStorageKey(activeSheet.id, mode, selectedDay, selectedDays);
                  let nextItems = items;
                  if (editingId) {
                    const num = editingVal === "" ? 0 : parseFloat(editingVal);
                    const finalNum = isNaN(num)
                      ? 0
                      : parseFloat((Math.round(num * 10) / 10).toFixed(1));
                    nextItems = items.map((it) =>
                      it.id === editingId ? { ...it, jumlah: finalNum } : it
                    );
                    setEditingId(null);
                    setItems(nextItems);
                    dirtyOwnerKeyRef.current = activeKey;
                  }
                  if (
                    dirtyOwnerKeyRef.current === activeKey &&
                    !(activeSheet.kind === "otomatis" && autoModeFix)
                  ) {
                    const cleaned = stripEmptyNotaItems(nextItems);
                    writeScopedWorkspaceStorage(activeKey, JSON.stringify(cleaned), userUid);
                    savedItemsByKeyRef.current = {
                      ...savedItemsByKeyRef.current,
                      [activeKey]: cleaned,
                    };
                  }
                  pushNotaDataToParent(sheets, activeSheetId, autoModeFix, previewWidth);
                  await onToggleDateLock(dayNum, dateKey, nextLocked);
                }
              : undefined
          }
          isScheduleLocked={isScheduleLocked}
          lockedMaxDay={lockedMaxDay}
          onActiveDayChange={onActiveDayChange}
          onToggleScheduleLock={onToggleScheduleLock}
          onOpenGlobalScheduleConfig={onOpenGlobalScheduleConfig}
          todayIso={todayIso}
          panelIdPrefix="nota"
          saveSync={saveSync}
        />
      </div>

      {saveNotice && (
        <div
          className={`px-4 py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 no-print ${
            saveNotice.tone === "error"
              ? "bg-rose-50 border-rose-200 text-rose-900"
              : "bg-emerald-50 border-emerald-200 text-emerald-900"
          }`}
        >
          <div className="flex items-center gap-2">
            {saveNotice.tone === "error" ? (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            )}
            <span>{saveNotice.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setSaveNotice(null)}
            className="p-1 rounded-lg hover:bg-black/5 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* CONTROL PANEL (NO-PRINT) */}
      <div className="bg-white p-3 sm:p-5 rounded-xl sm:rounded-2xl border border-slate-200 shadow-xs space-y-3 sm:space-y-4 no-print">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 sm:gap-4">
          <div className="space-y-1">
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900 flex items-center gap-2">
              <FileText className="w-4 h-4 sm:w-5 sm:h-5 text-orange-600 shrink-0" />
              PO Bahan — Nota Pesanan Logistik (Otomatis &amp; Pisah Lembaran Bahan Baku / Bumbu)
            </h3>
            <p className="text-xs text-slate-500">
              Identitas, KOP surat, tanggal periode, dan penandatangan (TTD) tersinkron otomatis dari <strong>Profil SPPG</strong>. Setiap tanggal perencanaan mengikuti jadwal aktif dan memisahkan lembaran PO Bahan Baku Utama, Bahan Baku Bumbu, lembaran kustom, atau <strong>Nota Otomatis</strong>.
            </p>
          </div>

          {/* Mode Harian vs Gabungan */}
          <div className="flex bg-slate-100 p-1 rounded-xl border border-slate-200 self-start lg:self-center shrink-0">
            <button
              type="button"
              onClick={() => setMode("harian")}
              className={`px-3 sm:px-4 py-1.5 sm:py-2 text-xs font-bold rounded-lg transition cursor-pointer ${
                mode === "harian"
                  ? "bg-white text-indigo-600 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Mode Harian
            </button>
            <button
              type="button"
              onClick={() => setMode("gabungan")}
              className={`px-3 sm:px-4 py-1.5 sm:py-2 text-xs font-bold rounded-lg transition cursor-pointer ${
                mode === "gabungan"
                  ? "bg-white text-indigo-600 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Gabungan {totalDays} Hari
            </button>
          </div>
        </div>

        {/* MULTI-SHEET BAR: NOTA OTOMATIS | BAHAN BAKU | BUMBU | + TAMBAH LEMBARAN */}
        <div className="p-2.5 sm:p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2.5 sm:space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-orange-600" />
              Pilih atau Tambah Lembaran Nota Pesanan
            </span>

            {/* Auto Mode Fix Switch */}
            <label
              className={`inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-white border border-emerald-200 text-xs font-bold text-emerald-800 select-none ${
                isEffectiveLocked ? "opacity-60 cursor-not-allowed" : "cursor-pointer"
              }`}
            >
              <input
                type="checkbox"
                disabled={isEffectiveLocked}
                checked={autoModeFix}
                onChange={(e) => {
                  if (isEffectiveLocked) return;
                  const checked = e.target.checked;
                  setAutoModeFix(checked);
                  if (checked) {
                    setActiveSheetId("sheet_otomatis");
                  }
                }}
                className="w-3.5 h-3.5 accent-emerald-600 cursor-pointer disabled:cursor-not-allowed"
              />
              <Zap className="w-3.5 h-3.5 text-emerald-600" />
              <span>Nota Otomatis (Gabung Bahan Baku Utama &amp; Bumbu)</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {sheets.map((sheet) => {
              const isActive = sheet.id === activeSheet.id;
              const isRenaming = renamingSheetId === sheet.id;
              return (
                <div
                  key={sheet.id}
                  className={`inline-flex items-center gap-1.5 rounded-xl border transition ${
                    isActive
                      ? "bg-slate-900 border-slate-900 text-white shadow-xs"
                      : "bg-white border-slate-200 text-slate-700 hover:border-slate-300"
                  }`}
                >
                  {isRenaming ? (
                    <div className="flex items-center gap-1 px-2 py-1">
                      <input
                        type="text"
                        disabled={isEffectiveLocked}
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleSaveSheetRename(sheet.id);
                          if (e.key === "Escape") setRenamingSheetId(null);
                        }}
                        autoFocus
                        className="w-36 px-1.5 py-0.5 text-xs rounded bg-white text-slate-900 border border-slate-300 focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={isEffectiveLocked}
                        onClick={() => handleSaveSheetRename(sheet.id)}
                        className="p-1 text-emerald-400 hover:text-emerald-300 cursor-pointer disabled:opacity-40"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => setActiveSheetId(sheet.id)}
                        className="px-3 py-2 text-xs font-bold cursor-pointer flex items-center gap-1.5"
                      >
                        {sheet.kind === "otomatis" && (
                          <Zap className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        )}
                        <span>{sheet.title}</span>
                      </button>

                      {sheet.kind === "custom" && (
                        <div className="flex items-center pr-1.5 gap-0.5">
                          <button
                            type="button"
                            disabled={isEffectiveLocked}
                            onClick={() => {
                              if (isEffectiveLocked) return;
                              setRenamingSheetId(sheet.id);
                              setRenameDraft(sheet.title);
                            }}
                            title="Ubah nama lembaran"
                            className={`p-1 rounded hover:bg-white/15 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                              isActive ? "text-slate-300 hover:text-white" : "text-slate-400 hover:text-slate-700"
                            }`}
                          >
                            <Edit3 className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={isEffectiveLocked}
                            onClick={() => {
                              if (isEffectiveLocked) return;
                              setConfirmDeleteSheet(sheet);
                            }}
                            title="Hapus lembaran"
                            className={`p-1 rounded hover:bg-rose-500/20 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                              isActive ? "text-rose-300 hover:text-rose-200" : "text-rose-500"
                            }`}
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })}

            <button
              type="button"
              disabled={isEffectiveLocked}
              onClick={() => {
                if (isEffectiveLocked) return;
                setShowAddSheetModal(true);
              }}
              className="px-3 py-2 rounded-xl border border-dashed border-orange-400 bg-orange-50 hover:bg-orange-100 disabled:opacity-50 disabled:cursor-not-allowed text-orange-800 text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Lembaran Nota</span>
            </button>
          </div>
        </div>

        {/* ACTIONS BAR */}
        <div className="pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                setPreviewWidth((w) => (w === "full" ? "standard" : "full"))
              }
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              title="Ubah lebar pratinjau kertas"
            >
              {previewWidth === "full" ? (
                <>
                  <Minimize2 className="w-3.5 h-3.5" />
                  <span>A4 Standar</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>Lebar Penuh</span>
                </>
              )}
            </button>

            <button
              type="button"
              disabled={isEffectiveLocked}
              onClick={() => loadSheetItems(true)}
              className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl border border-slate-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              title={
                activeSheet.kind === "otomatis"
                  ? "Tarik ulang gabungan bahan dari Nota Bahan Baku Utama & Nota Bahan Baku Bumbu"
                  : "Tarik ulang bahan otomatis dari Food Cost (reset modifikasi)"
              }
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>
                {activeSheet.kind === "otomatis"
                  ? "Sinkron Bahan Baku & Bumbu"
                  : "Sinkron Food Cost"}
              </span>
            </button>

            <button
              type="button"
              disabled={isEffectiveLocked}
              onClick={handleOpenAddIngredient}
              className="px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shadow-xs"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Bahan</span>
            </button>

            <button
              type="button"
              disabled={isEffectiveLocked}
              onClick={handleMergeDuplicates}
              className="px-3 py-2 bg-teal-50 hover:bg-teal-100 text-teal-700 rounded-xl border border-teal-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Combine className="w-3.5 h-3.5" />
              <span>Gabung Duplikat</span>
            </button>

            <WordDownloadControl
              paperSize={paperSize}
              onPaperSizeChange={setPaperSize}
              defaultOrientation="portrait"
              previewTitle={`${activeSheet.title} (${mode === "gabungan" ? "Gabungan" : `H-${selectedDay}`})`}
              onDownload={handleExportWord}
            />

            <button
              type="button"
              disabled={isExportingImage}
              onClick={handleExportImage}
              title={imageExportStatus || "Unduh lembar nota pesanan ini sebagai gambar (.PNG)"}
              className="px-3 py-2 bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              {isExportingImage ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ImageDown className="w-3.5 h-3.5" />
              )}
              <span>{isExportingImage ? "Menyiapkan Gambar..." : "Gambar (.PNG)"}</span>
            </button>

            <button
              type="button"
              onClick={handleExportExcel}
              className="px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Excel</span>
            </button>
          </div>
          {imageExportStatus && (
            <div className="mt-2 text-right text-[11px] font-semibold text-sky-700">
              {imageExportStatus}
            </div>
          )}
        </div>

        {/* QUICK BUMBU ADDER BAR (ONLY SHOWN WHEN ON BUMBU SHEET) */}
        {activeSheet.kind === "bumbu" && (
          <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-amber-900">
                <Sparkles className="w-4 h-4 text-amber-600" />
                <span>Tambah Cepat Bahan Baku Bumbu &amp; Rempah Dapur</span>
              </div>
              <div className="text-xs font-bold tabular-nums text-amber-900 bg-white px-2.5 py-1 rounded-lg border border-amber-200">
                Alokasi Anggaran Bumbu ({activeBumbuDisplay}%):{" "}
                <span className="text-emerald-700">
                  Rp {formatThousandSeparator(summaryStats.totalBumbu10Nominal)}
                </span>{" "}
                • Belanja Nota Ini:{" "}
                <span
                  className={
                    totalBelanja > summaryStats.totalBumbu10Nominal &&
                    summaryStats.totalBumbu10Nominal > 0
                      ? "text-rose-600"
                      : "text-indigo-700"
                  }
                >
                  Rp {formatThousandSeparator(totalBelanja)}
                </span>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_BUMBU_PRESETS.map((bp) => (
                <button
                  key={bp.nama}
                  type="button"
                  disabled={isEffectiveLocked}
                  onClick={() => handleQuickAddBumbu(bp)}
                  className="px-2.5 py-1 rounded-lg bg-white hover:bg-amber-100 border border-amber-200 text-amber-950 text-[11px] font-semibold transition cursor-pointer inline-flex items-center gap-1 disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <Plus className="w-3 h-3 text-amber-600" />
                  <span>{bp.nama}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* ACTIVE PLANNING DATE BANNER + 4-CARD RAB & REALISASI PO BAHAN DASHBOARD (NO-PRINT) */}
      <div className="space-y-3 no-print">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs">
          <div className="flex items-center gap-2 font-bold text-slate-800">
            <Calendar className="w-4 h-4 text-orange-600 shrink-0" />
            <span>
              {summaryStats.isCombined
                ? `Ringkasan PO Bahan Gabungan (${selectedDays.length} Hari Terpilih)`
                : `Ringkasan PO Bahan • Hari Ke-${selectedDay}`}
            </span>
            {effectiveTanggal && (
              <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700 font-semibold">
                {effectiveTanggal}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-600">
            {isEffectiveLocked && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 font-bold border border-emerald-200">
                <Lock className="w-3 h-3" />
                Tanggal Terkunci
              </span>
            )}
            <span>
              Lembar Aktif: <strong className="text-slate-900">{activeSheet.title}</strong>
            </span>
          </div>
        </div>

        {!hasFoodCostForActiveDays && (
          <div className="flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold">
            <Calendar className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              Belum ada perencanaan bahan pada panel <strong>Nilai Gizi &amp; Food Cost</strong> untuk tanggal ini, sehingga tabel <strong>PO Bahan</strong> ikut dikosongkan (0 item · Rp 0).
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5 sm:gap-4">
          {/* 1. Rencana Anggaran Biaya (RAB) */}
          <div className="bg-gradient-to-br from-emerald-50 to-emerald-100/40 p-3 sm:p-4 rounded-xl sm:rounded-2xl border border-emerald-100 shadow-xs flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-black text-emerald-800 uppercase tracking-wider block">
                  Rencana Anggaran Biaya ({summaryStats.isCombined ? "RAB Gabungan" : "RAB Harian"})
                </span>
                {onNavigateToPM && (
                  <button
                    type="button"
                    onClick={onNavigateToPM}
                    className="text-[9px] font-bold bg-emerald-600/10 hover:bg-emerald-600/20 text-emerald-800 px-2 py-0.5 rounded-md transition cursor-pointer shrink-0"
                    title="Atur harga per porsi & klasifikasi sasaran di menu Penerima Manfaat"
                  >
                    Atur di Data PM →
                  </button>
                )}
              </div>
              <div className="mt-2 flex items-baseline gap-1">
                <span className="text-xl font-black text-emerald-900 font-mono">
                  Rp {formatThousandSeparator(summaryStats.totalRAB)}
                </span>
              </div>
            </div>
            <div className="text-[10px] text-emerald-700 font-semibold mt-3 space-y-0.5 border-t border-emerald-200/50 pt-2 font-mono">
              <div>
                Kecil: {summaryStats.totalPMKecil} PM × Rp{" "}
                {formatThousandSeparator(settings.porsiKecilHarga)} = Rp{" "}
                {formatThousandSeparator(summaryStats.rabPorsiKecilTotal)}
              </div>
              <div>
                Besar: {summaryStats.totalPMBesar} PM × Rp{" "}
                {formatThousandSeparator(settings.porsiBesarHarga)} = Rp{" "}
                {formatThousandSeparator(summaryStats.rabPorsiBesarTotal)}
              </div>
            </div>
          </div>

          {/* 2. Rincian Hitungan Food Cost */}
          <div className="bg-gradient-to-br from-indigo-50 to-indigo-100/40 p-3 sm:p-4 rounded-xl sm:rounded-2xl border border-indigo-100 shadow-xs flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-black text-indigo-800 uppercase tracking-wider block">
                  Rincian Hitungan Food Cost
                </span>
                <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 border border-indigo-200 shrink-0">
                  {planningMode === "with_bumbu_10" ? `+${activeBumbuDisplay}% Bumbu` : "Uraian Bumbu"}
                </span>
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-1">
                <span className="text-xl font-black text-indigo-900 font-mono">
                  Rp {formatThousandSeparator(summaryStats.totalActualCost)}
                </span>
                {planningMode === "with_bumbu_10" && (
                  <div className="text-right">
                    <span className="text-[9px] font-extrabold text-indigo-600 block uppercase tracking-tight">
                      Total Bumbu {activeBumbuDisplay}%:
                    </span>
                    <span className="text-xs font-black text-indigo-900 font-mono">
                      Rp {formatThousandSeparator(summaryStats.totalBumbu10Nominal)}
                    </span>
                  </div>
                )}
              </div>
            </div>
            <div className="text-[10px] text-indigo-700 font-semibold mt-3 space-y-1.5 border-t border-indigo-200/50 pt-2 font-mono">
              <div className="flex items-center justify-between gap-1 flex-wrap">
                <span>
                  Kecil: Rp {formatThousandSeparator(summaryStats.porsiKecilActualCostTotal)} (Rp{" "}
                  {formatThousandSeparator(summaryStats.porsiKecilPerPorsi)}/porsi)
                </span>
                {planningMode === "with_bumbu_10" && (
                  <span className="text-[9px] font-bold text-indigo-900 bg-indigo-100/90 px-1.5 py-0.5 rounded border border-indigo-200/70">
                    Bumbu {activeBumbuDisplay}%: Rp{" "}
                    {formatThousandSeparator(summaryStats.bumbuKecilNominalTotal)}
                  </span>
                )}
              </div>
              <div className="flex items-center justify-between gap-1 flex-wrap">
                <span>
                  Besar: Rp {formatThousandSeparator(summaryStats.porsiBesarActualCostTotal)} (Rp{" "}
                  {formatThousandSeparator(summaryStats.porsiBesarPerPorsi)}/porsi)
                </span>
                {planningMode === "with_bumbu_10" && (
                  <span className="text-[9px] font-bold text-indigo-900 bg-indigo-100/90 px-1.5 py-0.5 rounded border border-indigo-200/70">
                    Bumbu {activeBumbuDisplay}%: Rp{" "}
                    {formatThousandSeparator(summaryStats.bumbuBesarNominalTotal)}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* 3. Sisa / Efisiensi Anggaran */}
          <div
            className={`p-3 sm:p-4 rounded-xl sm:rounded-2xl border shadow-xs flex flex-col justify-between ${
              summaryStats.sisaEfisiensiAnggaran >= 0
                ? "bg-gradient-to-br from-teal-50 to-teal-100/40 border-teal-100"
                : "bg-gradient-to-br from-rose-50 to-rose-100/40 border-rose-100"
            }`}
          >
            <div>
              <span
                className={`text-[10px] font-black uppercase tracking-wider block ${
                  summaryStats.sisaEfisiensiAnggaran >= 0 ? "text-teal-800" : "text-rose-800"
                }`}
              >
                {summaryStats.sisaEfisiensiAnggaran >= 0
                  ? "Sisa / Efisiensi Anggaran (Surplus)"
                  : "Defisit / Melebihi Anggaran"}
              </span>
              <div className="mt-2 flex items-baseline gap-1">
                <span
                  className={`text-xl font-black font-mono ${
                    summaryStats.sisaEfisiensiAnggaran >= 0 ? "text-teal-900" : "text-rose-900"
                  }`}
                >
                  {summaryStats.sisaEfisiensiAnggaran >= 0 ? "+" : ""}
                  {formatRupiah(summaryStats.sisaEfisiensiAnggaran)}
                </span>
              </div>
            </div>
            <div
              className={`text-[10px] font-semibold mt-3 border-t pt-2 ${
                summaryStats.sisaEfisiensiAnggaran >= 0
                  ? "text-teal-700 border-teal-200/50"
                  : "text-rose-700 border-rose-200/50"
              }`}
            >
              {summaryStats.sisaEfisiensiAnggaran >= 0
                ? "✓ Komponen hitungan Food Cost aman di bawah plafon RAB."
                : "⚠ Perhatian: Hitungan Food Cost melebihi plafon dana RAB!"}
            </div>
          </div>

          {/* 4. Realisasi Belanja Actual PO Bahan Baku */}
          {(() => {
            const selisihVsRab = summaryStats.totalRAB - totalBelanja;
            const selisihVsFc = summaryStats.totalActualCost - totalBelanja;
            const isOverRab = summaryStats.totalRAB > 0 && totalBelanja > summaryStats.totalRAB;
            return (
              <div
                className={`p-3 sm:p-4 rounded-xl sm:rounded-2xl border shadow-xs flex flex-col justify-between ${
                  isOverRab
                    ? "bg-gradient-to-br from-rose-50 to-amber-50 border-rose-200"
                    : "bg-gradient-to-br from-amber-50 to-orange-100/40 border-amber-200/80"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-black text-amber-900 uppercase tracking-wider flex items-center gap-1">
                      <ShoppingCart className="w-3.5 h-3.5 text-orange-600 shrink-0" />
                      Realisasi Belanja Actual PO Bahan Baku
                    </span>
                    <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-200 shrink-0 tabular-nums">
                      {filledRowCount} Item
                    </span>
                  </div>
                  <div className="mt-2 flex items-baseline justify-between gap-2">
                    <span className="text-xl font-black text-amber-950 font-mono">
                      Rp {formatThousandSeparator(totalBelanja)}
                    </span>
                    <span
                      className={`text-[10px] font-extrabold font-mono ${
                        selisihVsRab >= 0 ? "text-emerald-700" : "text-rose-700"
                      }`}
                    >
                      {selisihVsRab >= 0 ? "Sisa RAB: +" : "Over RAB: -"}Rp{" "}
                      {formatThousandSeparator(Math.abs(selisihVsRab))}
                    </span>
                  </div>
                </div>
                <div className="text-[10px] text-amber-900 font-semibold mt-3 space-y-1 border-t border-amber-200/60 pt-2 font-mono">
                  <div className="flex items-center justify-between gap-2">
                    <span>Bahan Baku: Rp {formatThousandSeparator(poBreakdown.mainBelanja)}</span>
                    <span>Bumbu: Rp {formatThousandSeparator(poBreakdown.bumbuBelanja)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[9.5px] text-amber-800">
                    <span className="truncate" title={activeSheet.title}>
                      Lembar: {activeSheet.title}
                    </span>
                    <span className="shrink-0 font-bold">
                      vs FC: {selisihVsFc >= 0 ? "+" : "-"}Rp{" "}
                      {formatThousandSeparator(Math.abs(selisihVsFc))}
                    </span>
                  </div>
                </div>
              </div>
            );
          })()}
        </div>
      </div>

      {/* FULL-WIDTH PRINTABLE NOTA SHEET (GAMBAR 4 SIDEBAR COMPLETELY REMOVED) */}
      <div className="flex justify-center w-full" id="print-area-wrapper">
        <div
          id="print-area-nota-logistik"
          style={{ fontFamily: "Arial, Helvetica, sans-serif" }}
          className={`print-container w-full ${
            previewWidth === "full" ? "max-w-full" : "max-w-[210mm]"
          } min-h-[297mm] bg-white text-black p-2.5 sm:p-[14mm] border border-slate-200 rounded-xl sm:rounded-2xl shadow-sm relative flex flex-col gap-3 sm:gap-4 overflow-x-auto`}
        >
          {/* Centralized KOP Surat from Profil SPPG */}
          <KopSuratRenderHeader
            kopLine1={kopLine1}
            kopLine2={kopLine2}
            kopLine3={kopLine3}
            kopLine4={kopLine4}
            leftLogo={leftLogo}
            rightLogo={rightLogo}
            leftLogoCrop={leftLogoCrop}
            rightLogoCrop={rightLogoCrop}
            kopConfig={kopConfig}
            docKey="nota"
          />

          {/* Sheet Title Banner */}
          <div className="text-center -mt-1">
            <input
              type="text"
              disabled={isEffectiveLocked}
              value={activeSheet.subtitle}
              onChange={(e) => handleUpdateActiveSheetMeta({ subtitle: e.target.value })}
              className="w-full text-center text-sm font-bold uppercase tracking-wide text-black bg-transparent border-0 focus:outline-none focus:bg-slate-50 rounded py-0.5"
            />
          </div>

          {/* Inline Metadata Block (Dari & Alamat auto from Profil SPPG; Kepada & Tanggal editable inline) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1.5 text-xs font-medium my-1 leading-normal">
            <div className="space-y-1">
              <div className="flex items-start">
                <span className="w-20 inline-block font-bold shrink-0">Dari</span>
                <span className="mr-2">:</span>
                <span className="flex-1 font-semibold">{dari}</span>
              </div>
              <div className="flex items-center">
                <span className="w-20 inline-block font-bold shrink-0">Kepada</span>
                <span className="mr-2">:</span>
                <input
                  type="text"
                  disabled={isEffectiveLocked}
                  value={activeSheet.kepada}
                  onChange={(e) => handleUpdateActiveSheetMeta({ kepada: e.target.value })}
                  className="flex-1 font-semibold bg-transparent border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none py-0.5"
                  placeholder="Nama Supplier / Penyedia..."
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-start">
                <span className="w-20 inline-block font-bold shrink-0">Alamat</span>
                <span className="mr-2">:</span>
                <span className="flex-1 font-semibold">{alamat}</span>
              </div>
              <div className="flex items-center">
                <span className="w-20 inline-block font-bold shrink-0">Tanggal</span>
                <span className="mr-2">:</span>
                <input
                  type="text"
                  disabled={isEffectiveLocked}
                  value={effectiveTanggal}
                  onChange={(e) => {
                    if (isEffectiveLocked) return;
                    setTanggalOverride(e.target.value);
                  }}
                  className="flex-1 font-semibold bg-transparent border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none py-0.5 disabled:cursor-not-allowed"
                  placeholder="Otomatis dari Profil SPPG..."
                />
              </div>
            </div>
          </div>

          {activeSheet.kind === "otomatis" && (
            <div className="no-print px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-[11px] font-semibold flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5">
                <Zap className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                {autoModeFix
                  ? "Nota Otomatis aktif: seluruh uraian bahan mengambil otomatis dari Nota Bahan Baku Utama & Nota Bahan Baku Bumbu (hanya menampilkan baris terisi)."
                  : "Mode edit manual pada Nota Otomatis aktif. Aktifkan kembali sinkron otomatis atau klik Sinkron Bahan Baku & Bumbu untuk menggabung ulang."}
              </span>
            </div>
          )}

          {/* Main Order Table */}
          <fieldset disabled={isEffectiveLocked} className="w-full min-w-0 disabled:opacity-95 print:opacity-100">
            <table className="w-full text-[12px] border-collapse border border-black leading-relaxed">
              <thead>
                <tr className="bg-[#92D050] text-black font-bold border-b border-black">
                  <th className="border border-black p-2 text-center w-12 uppercase">No.</th>
                  <th className="border border-black p-2 text-left uppercase">
                    Uraian Jenis Bahan Makanan
                  </th>
                  <th className="border border-black p-2 text-center w-24 uppercase">Jumlah</th>
                  <th className="border border-black p-2 text-center w-36 uppercase">Satuan</th>
                  <th className="border border-black p-2 text-center w-36 uppercase">Harga</th>
                  <th className="border border-black p-2 text-center w-40 uppercase">Total</th>
                </tr>
              </thead>
              <tbody>
                {items.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="border border-black px-3 py-5 text-center text-xs text-slate-500 italic"
                    >
                      Belum ada uraian bahan pada nota pesanan ini.
                    </td>
                  </tr>
                ) : (
                  items.map((row, idx) => {
                    const rowTotal = calculateRowTotal(row);
                    return (
                      <tr key={row.id} className="hover:bg-slate-50/70 print:hover:bg-transparent group">
                        <td className="border border-black text-center py-1 font-bold tabular-nums">
                          {idx + 1}
                        </td>

                        <td className="border border-black px-2 py-0.5 relative">
                          <input
                            type="text"
                            value={row.nama}
                            placeholder="Ketik nama bahan..."
                            onChange={(e) => handleEditItem(row.id, "nama", e.target.value)}
                            className="w-full bg-transparent border-0 p-0 focus:outline-none font-medium text-slate-900 print:text-black placeholder:text-slate-300 print:placeholder:text-transparent pr-6"
                          />
                          {!isEffectiveLocked && (
                            <button
                              type="button"
                              onClick={() => handleDeleteItem(row.id)}
                              className="absolute right-1 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 p-0.5 hover:bg-rose-100 text-rose-600 rounded transition no-print cursor-pointer"
                              title="Hapus bahan ini"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </td>

                        <td className="border border-black px-1.5 py-0.5 text-center font-semibold tabular-nums">
                          <input
                            type="text"
                            value={
                              editingId === row.id
                                ? editingVal
                                : row.jumlah === 0
                                ? ""
                                : formatJumlahDisplay(row.jumlah)
                            }
                            placeholder="-"
                            onFocus={() => {
                              setEditingId(row.id);
                              setEditingVal(
                                row.jumlah === 0 ? "" : formatJumlahDisplay(row.jumlah)
                              );
                            }}
                            onBlur={() => {
                              setEditingId(null);
                              const num = editingVal === "" ? 0 : parseFloat(editingVal);
                              handleEditItem(
                                row.id,
                                "jumlah",
                                isNaN(num) ? 0 : parseFloat((Math.round(num * 10) / 10).toFixed(1))
                              );
                            }}
                            onChange={(e) => {
                              const cleaned = e.target.value.replace(/[^0-9.]/g, "");
                              setEditingVal(cleaned);
                              if (!cleaned.endsWith(".")) {
                                const parsed = cleaned === "" ? 0 : parseFloat(cleaned);
                                if (!isNaN(parsed)) {
                                  handleEditItem(row.id, "jumlah", parsed);
                                }
                              }
                            }}
                            className="w-full bg-transparent border-0 p-0 text-center focus:outline-none font-bold placeholder:text-slate-300 print:placeholder:text-transparent text-xs tabular-nums"
                          />
                        </td>

                        <td className="border border-black px-1.5 py-0.5">
                          <div className="flex items-center justify-center gap-1">
                            <span className="font-semibold text-center hidden print:inline">
                              {row.satuan}
                            </span>
                            <div className="flex items-center gap-1 no-print w-full justify-center">
                              <input
                                type="text"
                                placeholder="Satuan"
                                value={row.satuan || ""}
                                onChange={(e) => handleEditSatuan(row.id, e.target.value)}
                                className="w-16 bg-transparent border border-transparent hover:border-slate-200 focus:border-indigo-500 rounded px-1 py-0.5 text-center focus:outline-none font-semibold text-slate-900 text-xs"
                              />
                              <select
                                value={row.selectedUnitType || "foodcost"}
                                onChange={(e) => handleUnitTypeChange(row.id, e.target.value as any)}
                                className="text-[10px] py-0.5 px-1 border border-slate-200 rounded bg-white text-slate-700 cursor-pointer font-semibold"
                              >
                                <option value="foodcost">Asli ({row.defaultUnit || row.satuan || "Kg"})</option>
                                <option value="kg">Kg</option>
                                <option value="ekor">Ekor</option>
                                <option value="potong">Potong</option>
                                <option value="custom">Kustom</option>
                              </select>
                            </div>
                          </div>
                        </td>

                        <td className="border border-black px-1.5 py-0.5 tabular-nums">
                          <div className="flex justify-between items-center w-full gap-1">
                            <span className="text-slate-400 print:text-black font-bold">Rp</span>
                            <div className="flex-1 flex items-center justify-end gap-1">
                              <input
                                type="text"
                                value={
                                  row.hargaSatuan === 0
                                    ? ""
                                    : Number(row.hargaSatuan).toLocaleString("id-ID")
                                }
                                placeholder="-"
                                onChange={(e) => {
                                  const rawVal = e.target.value.replace(/\D/g, "");
                                  handleEditItem(
                                    row.id,
                                    "hargaSatuan",
                                    rawVal ? parseInt(rawVal, 10) : 0
                                  );
                                }}
                                className="w-full bg-transparent border-0 p-0 text-right focus:outline-none font-bold placeholder:text-slate-400 print:placeholder:text-transparent text-xs text-slate-900 tabular-nums"
                              />
                              <PriceCalculatorPopover
                                initialValue={row.hargaSatuan || 0}
                                onApply={(val) => handleEditItem(row.id, "hargaSatuan", val)}
                                placeholder="Hitung Harga Satuan"
                                className="no-print"
                                ingredientName={row.nama}
                              />
                            </div>
                          </div>
                        </td>

                        <td className="border border-black px-2 py-0.5 font-bold tabular-nums bg-slate-50/30">
                          <div className="flex justify-between w-full">
                            <span>Rp</span>
                            <span>{rowTotal === 0 ? "-" : formatNumber(rowTotal)}</span>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}

                {/* TOTAL BELANJA */}
                <tr className="bg-slate-200 font-bold text-black border-t-2 border-black">
                  <td
                    colSpan={4}
                    className="border border-black px-4 py-2 text-center text-xs font-extrabold uppercase tracking-wider"
                  >
                    TOTAL BELANJA
                  </td>
                  <td className="border border-black px-2 py-2 text-xs font-bold text-center text-slate-500">
                    Rp -
                  </td>
                  <td className="border border-black px-3 py-2 text-xs font-extrabold tabular-nums">
                    <div className="flex justify-between w-full">
                      <span>Rp</span>
                      <span>{formatNumber(totalBelanja)}</span>
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>

            {/* FOOTER TAMBAH BAHAN (AKHIR TABEL = BATAS URAIAN, BISA TAMBAH & URAIKAN NAMA/JUMLAH/SATUAN/HARGA) */}
            {!isEffectiveLocked && (
              <div className="no-print mt-3">
                {!showAddIngredientForm ? (
                  <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-dashed border-slate-300">
                    <span className="text-[11px] font-semibold text-slate-600">
                      Akhir tabel sesuai batas uraian bahan ({items.length} item). Ingin menambah item?
                    </span>
                    <button
                      type="button"
                      onClick={handleOpenAddIngredient}
                      className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-xs whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Tambah Bahan Baru</span>
                    </button>
                  </div>
                ) : (
                  <form
                    onSubmit={handleSubmitNewIngredient}
                    className="p-3.5 rounded-xl bg-indigo-50/70 border border-indigo-200 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-indigo-950 flex items-center gap-1.5">
                        <Plus className="w-4 h-4 text-indigo-600" />
                        Uraian Tambah Bahan Baru (Nama Bahan, Jumlah, Satuan &amp; Harga)
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowAddIngredientForm(false)}
                        className="p-1 text-slate-500 hover:text-slate-800 rounded-lg cursor-pointer"
                        title="Tutup form tambah bahan"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                      <div className="sm:col-span-5 space-y-1">
                        <label className="text-[11px] font-bold text-slate-700 block">
                          Nama Bahan Makanan / Bumbu
                        </label>
                        <input
                          ref={newIngNameInputRef}
                          type="text"
                          required
                          value={newIngNama}
                          onChange={(e) => setNewIngNama(e.target.value)}
                          placeholder="Ketik nama bahan..."
                          className="w-full px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                        />
                      </div>

                      <div className="sm:col-span-2 space-y-1">
                        <label className="text-[11px] font-bold text-slate-700 block">
                          Jumlah
                        </label>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={newIngJumlah}
                          onChange={(e) => setNewIngJumlah(e.target.value.replace(/[^0-9.,]/g, ""))}
                          placeholder="1"
                          className="w-full px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-white text-xs font-bold text-center text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                        />
                      </div>

                      <div className="sm:col-span-2 space-y-1">
                        <label className="text-[11px] font-bold text-slate-700 block">
                          Satuan
                        </label>
                        <input
                          type="text"
                          list="nota-satuan-options"
                          value={newIngSatuan}
                          onChange={(e) => setNewIngSatuan(e.target.value)}
                          placeholder="Kg / Bks / Liter"
                          className="w-full px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-white text-xs font-bold text-center text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                        />
                        <datalist id="nota-satuan-options">
                          <option value="Kg" />
                          <option value="Gram" />
                          <option value="Liter" />
                          <option value="Bks" />
                          <option value="Botol" />
                          <option value="Ikat" />
                          <option value="Pcs" />
                          <option value="Potong" />
                          <option value="Ekor" />
                          <option value="Butir" />
                          <option value="Rak" />
                          <option value="Pack" />
                          <option value="Dus" />
                        </datalist>
                      </div>

                      <div className="sm:col-span-3 space-y-1">
                        <label className="text-[11px] font-bold text-slate-700 block">
                          Harga Satuan (Rp)
                        </label>
                        <div className="flex items-center gap-1">
                          <input
                            type="text"
                            inputMode="numeric"
                            value={
                              newIngHarga
                                ? Number(newIngHarga.replace(/\D/g, "") || 0).toLocaleString("id-ID")
                                : ""
                            }
                            onChange={(e) => setNewIngHarga(e.target.value.replace(/\D/g, ""))}
                            placeholder="0"
                            className="w-full px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-white text-xs font-bold text-right text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                          />
                          <PriceCalculatorPopover
                            initialValue={parseInt(newIngHarga.replace(/\D/g, ""), 10) || 0}
                            onApply={(val) => setNewIngHarga(String(Math.round(val)))}
                            placeholder="Hitung Harga Satuan"
                            ingredientName={newIngNama}
                          />
                        </div>
                      </div>
                    </div>

                    {/* Quick autocomplete suggestions from Bumbu Presets or TKPI */}
                    {newIngNama.trim().length >= 2 && (() => {
                      const q = newIngNama.trim().toLowerCase();
                      const bumbuMatches = QUICK_BUMBU_PRESETS.filter((b) =>
                        b.nama.toLowerCase().includes(q)
                      ).slice(0, 4);
                      const tkpiMatches = tkpiList
                        .filter((t) => (t.nama || "").toLowerCase().includes(q))
                        .slice(0, 4);
                      if (bumbuMatches.length === 0 && tkpiMatches.length === 0) return null;
                      return (
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className="font-bold text-indigo-800">Rekomendasi:</span>
                          {bumbuMatches.map((b) => (
                            <button
                              key={`sug_b_${b.nama}`}
                              type="button"
                              onClick={() => {
                                setNewIngNama(b.nama);
                                setNewIngSatuan(b.satuan);
                                setNewIngHarga(String(b.harga));
                              }}
                              className="px-2 py-0.5 rounded-md bg-white border border-amber-300 text-amber-900 hover:bg-amber-50 font-semibold cursor-pointer"
                            >
                              {b.nama} ({b.satuan} · Rp {formatThousandSeparator(b.harga)})
                            </button>
                          ))}
                          {tkpiMatches.map((t) => {
                            const suggestedUnit = guessSatuan(t.nama);
                            return (
                              <button
                                key={`sug_t_${t.id}`}
                                type="button"
                                onClick={() => {
                                  setNewIngNama(t.nama);
                                  setNewIngSatuan(suggestedUnit);
                                }}
                                className="px-2 py-0.5 rounded-md bg-white border border-indigo-200 text-indigo-900 hover:bg-indigo-100/60 font-semibold cursor-pointer"
                              >
                                {t.nama} ({suggestedUnit})
                              </button>
                            );
                          })}
                        </div>
                      );
                    })()}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-indigo-200/70">
                      <div className="text-xs font-bold text-indigo-950 tabular-nums">
                        Estimasi Total Baris:{" "}
                        <span className="text-emerald-700">
                          Rp{" "}
                          {formatThousandSeparator(
                            (parseFloat(newIngJumlah.replace(",", ".")) || 0) *
                              (parseInt(newIngHarga.replace(/\D/g, ""), 10) || 0)
                          )}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setShowAddIngredientForm(false)}
                          className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
                        >
                          Selesai
                        </button>
                        <button
                          type="submit"
                          disabled={!newIngNama.trim()}
                          className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-45 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Tambahkan ke Tabel</span>
                        </button>
                      </div>
                    </div>
                  </form>
                )}
              </div>
            )}
          </fieldset>

          {/* Centralized Auto Signature & ID SPPG Block from Profil SPPG */}
          <AutoSignatureBlock
            profile={profile}
            docKey="nota"
            dateText={effectiveTanggal}
          />
        </div>
      </div>

      {/* ADD NEW NOTA SHEET MODAL */}
      {showAddSheetModal && (
        <div className="fixed inset-0 z-[99999] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="text-base font-bold text-slate-900">
                  Tambah Lembaran Nota Pesanan Baru
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  Buat lembaran nota terpisah untuk supplier tertentu, bahan bumbu tambahan, atau kategori khusus.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddSheetModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSheet} className="space-y-3.5">
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-600 block">
                  Nama Lembaran Nota
                </label>
                <input
                  type="text"
                  required
                  value={newSheetTitle}
                  onChange={(e) => setNewSheetTitle(e.target.value)}
                  placeholder="Contoh: Nota Sayur & Buah / Nota Supplier Protein"
                  className="w-full px-3.5 py-2 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-600 block">
                  Tujuan / Kepada (Supplier)
                </label>
                <input
                  type="text"
                  value={newSheetKepada}
                  onChange={(e) => setNewSheetKepada(e.target.value)}
                  placeholder="Contoh: CV Sumber Pangan / Toko Bumbu Jaya"
                  className="w-full px-3.5 py-2 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-600 block">
                  Isi Awal Lembaran
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {[
                    { id: "blank" as const, label: "Kosong (Manual)" },
                    { id: "bahan_baku" as const, label: "Salin Bahan Baku" },
                    { id: "bumbu" as const, label: "Salin Bumbu" },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setNewSheetTemplate(opt.id)}
                      className={`px-3 py-2.5 min-h-[42px] rounded-xl border text-xs sm:text-[11px] font-bold transition cursor-pointer ${
                        newSheetTemplate === opt.id
                          ? "bg-orange-600 border-orange-600 text-white"
                          : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddSheetModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-bold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold cursor-pointer"
                >
                  Buat Lembaran Nota
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CONFIRM DELETE CUSTOM SHEET MODAL */}
      {confirmDeleteSheet && (
        <div className="fixed inset-0 z-[99999] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="text-base font-bold text-slate-900">Hapus Lembaran Nota?</h4>
                <p className="text-xs text-slate-500 mt-1">
                  Lembaran <strong>"{confirmDeleteSheet.title}"</strong> akan dihapus dari daftar nota pesanan.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfirmDeleteSheet(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteSheet(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-bold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteSheet}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                Ya, Hapus Lembaran
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
