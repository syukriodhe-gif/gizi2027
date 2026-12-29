/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo } from "react";
import {
  HariPM,
  KelompokSasaranPM,
  SPPGProfile,
  SekolahPM,
  TigaBPM,
  UnifiedKopConfig,
  DEFAULT_UNIFIED_KOP_CONFIG,
  UraianKategoriPM,
  UraianSasaranPM,
  WorksheetChoiceItem,
} from "../types";
import { EMPTY_SASARAN_LIST, normalizeSasaranList } from "../initialData";
import {
  findCurrentPlanningDay,
  formatIndonesianDate,
  isDateLockedInList,
} from "../utils/menuSchedule";
import UniformWorkingDayPanel from "./UniformWorkingDayPanel";
import SaveLockStatusBar, { WorkspaceSaveSyncProps } from "./SaveLockStatusBar";
import { computeSasaranBreakdown } from "../utils/calc";
import {
  validatePortionString,
  isRawNegativeInput,
  computeRegisteredSchoolCapacity,
  computeActiveSchoolPortions,
  getUraianRowTotal,
  SCHOOL_URAIAN_KATEGORI,
} from "../utils/pmValidation";
import {
  Calendar,
  CalendarDays,
  Download,
  Copy,
  Clipboard,
  ClipboardCheck,
  AlertTriangle,
  AlertCircle,
  ShieldCheck,
  Users,
  Settings,
  ChevronDown,
  ChevronUp,
  Plus,
  Trash2,
  Edit3,
  School,
  Home,
  GraduationCap,
  FlaskConical,
  ArrowUp,
  ArrowDown,
  RefreshCw,
  Check,
  X,
  Database,
  Save,
  CheckCircle2,
  ArrowRight,
  Lock,
  FileSpreadsheet,
} from "lucide-react";
import * as XLSX from "xlsx";
import { KopSuratRenderHeader, LogoCrop } from "./KopSuratConfigSection";
import AutoSignatureBlock from "./AutoSignatureBlock";
import {
  readScopedWorkspaceStorage,
  writeScopedWorkspaceStorage,
  removeScopedWorkspaceStorage,
} from "../lib/workspaceBackup";
import WordDownloadControl, { WordOrientation, WordPaperSize } from "./WordDownloadControl";
import { generatePenerimaManfaatDocxBlob } from "../lib/wordExport";
import { NOTIF_MESSAGES } from "../lib/notifications";

interface PenerimaManfaatTabProps {
  harianPM: HariPM[];
  onChange: (updated: HariPM[]) => void;
  profile?: SPPGProfile;
  sekolahPM?: SekolahPM[];
  tigaBPM?: TigaBPM[];
  pmSettings?: {
    porsiKecilHarga: number;
    porsiBesarHarga: number;
    porsiKecilSasaranIds: string[];
    porsiBesarSasaranIds: string[];
  };
  setPmSettings?: (updated: any) => void;
  kopLine1?: string;
  setKopLine1?: (val: string) => void;
  kopLine2?: string;
  setKopLine2?: (val: string) => void;
  kopLine3?: string;
  setKopLine3?: (val: string) => void;
  kopLine4?: string;
  setKopLine4?: (val: string) => void;
  leftLogo?: string;
  setLeftLogo?: (val: string) => void;
  rightLogo?: string;
  setRightLogo?: (val: string) => void;
  leftLogoCrop?: LogoCrop;
  setLeftLogoCrop?: (val: LogoCrop) => void;
  rightLogoCrop?: LogoCrop;
  setRightLogoCrop?: (val: LogoCrop) => void;
  paperSize?: "A4" | "F4";
  setPaperSize?: (val: "A4" | "F4") => void;
  kopConfig?: UnifiedKopConfig;
  isAdmin?: boolean;
  isOnboardingStep?: boolean;
  onSavePM?: () => Promise<void | boolean> | void;
  onGoToMasterMenu?: () => void;
  onGoToDashboard?: () => void;
  isLocked?: boolean;
  onToggleLock?: (nextLocked: boolean) => Promise<void> | void;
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
  saveSync?: WorkspaceSaveSyncProps;
}

type InputModeTab = "sekolah" | "tiga_b" | "tenaga" | "sampel";
type SampelChoiceMode = "none" | "besar" | "kecil" | "both";

interface PmTabel1Clipboard {
  sourceDay: number;
  sourceDateLabel: string;
  uraian: UraianSasaranPM[];
  sasaran: KelompokSasaranPM[];
  totalUnits: number;
  totalPorsi: number;
}

const KATEGORI_BADGE_MAP: Record<UraianKategoriPM, { label: string; color: string }> = {
  tk_paud_lb: { label: "TK / PAUD / LB", color: "bg-sky-50 text-sky-700 border-sky-200" },
  sd_mi_slb: { label: "SD / MI / SLB", color: "bg-indigo-50 text-indigo-700 border-indigo-200" },
  smp_mts_smplb: { label: "SMP / MTS", color: "bg-violet-50 text-violet-700 border-violet-200" },
  sma_smk_ma: { label: "SMA / SMK / MA", color: "bg-purple-50 text-purple-700 border-purple-200" },
  pendidik: { label: "Pendidik", color: "bg-teal-50 text-teal-700 border-teal-200" },
  tenaga_kependidikan: { label: "Tenaga Pendidikan", color: "bg-slate-100 text-slate-700 border-slate-200" },
  posyandu_3b: { label: "3B Desa / Posyandu", color: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  sampel: { label: "Sampel", color: "bg-blue-50 text-blue-700 border-blue-200" },
};

function detectSchoolCategoryFromName(name: string): UraianKategoriPM {
  const upper = name.toUpperCase();
  if (/\b(PAUD|TK|KB|RA|TKN|TK-IT)\b/.test(upper)) return "tk_paud_lb";
  if (/\b(SMP|SMPN|MTS|SMPLB)\b/.test(upper)) return "smp_mts_smplb";
  if (/\b(SMA|SMAN|SMK|SMKS|SMKN|MA|MAS|MAN)\b/.test(upper)) return "sma_smk_ma";
  if (/\b(SD|SDN|MI|MIN|MIS|SLB)\b/.test(upper)) return "sd_mi_slb";
  return "sd_mi_slb";
}

function parseExcelClipboardMatrix(rawText: string): string[][] {
  const normalized = (rawText || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (!normalized.trim()) return [];
  const hasTabs = normalized.includes("\t");

  const parseDelimited = (text: string, delimiter: string): string[][] => {
    const rows: string[][] = [];
    let currentRow: string[] = [];
    let currentCell = "";
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"' && text[i + 1] === '"') {
          currentCell += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          currentCell += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === delimiter) {
          currentRow.push(currentCell.trim());
          currentCell = "";
        } else if (ch === "\n") {
          currentRow.push(currentCell.trim());
          rows.push(currentRow);
          currentRow = [];
          currentCell = "";
        } else {
          currentCell += ch;
        }
      }
    }
    if (currentCell.length > 0 || currentRow.length > 0) {
      currentRow.push(currentCell.trim());
      rows.push(currentRow);
    }
    return rows.filter((r) => r.some((cell) => cell !== ""));
  };

  if (hasTabs) {
    return parseDelimited(normalized, "\t");
  }

  const rawLines = normalized
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (rawLines.length > 0 && rawLines.every((l) => l.includes(";"))) {
    return parseDelimited(normalized, ";");
  }
  return rawLines.map((l) => [l]);
}

function parseExcelPortionNumber(raw: string | undefined): number {
  const str = (raw || "").trim();
  if (!str || str === "-" || str === "–" || str === "—") return 0;
  const noPrefix = str.replace(/^rp\s*/i, "").trim();
  if (/^\d{1,3}(\.\d{3})+$/.test(noPrefix)) {
    return Math.max(0, parseInt(noPrefix.replace(/\./g, ""), 10) || 0);
  }
  if (/^\d{1,3}(,\d{3})+$/.test(noPrefix)) {
    return Math.max(0, parseInt(noPrefix.replace(/,/g, ""), 10) || 0);
  }
  const normalizedNum = noPrefix.replace(/,/g, ".");
  const parsed = parseFloat(normalizedNum);
  if (!isNaN(parsed) && isFinite(parsed)) {
    return Math.max(0, Math.round(parsed));
  }
  const digitsOnly = noPrefix.replace(/[^0-9]/g, "");
  return digitsOnly ? Math.max(0, parseInt(digitsOnly, 10) || 0) : 0;
}

function isExcelNumericCell(raw: string | undefined): boolean {
  const str = (raw || "").trim();
  if (!str || str === "-" || str === "–" || str === "—") return true;
  return /^(?:rp\s*)?\d[\d.,\s]*$/i.test(str);
}

function detectUnitAndCategoryFromExcel(
  nama: string,
  explicitKat?: string
): { tipeUnit: InputModeTab; kategori: UraianKategoriPM } {
  const katRaw = (explicitKat || "").toLowerCase().trim();
  if (katRaw) {
    if (katRaw.includes("3b") || katRaw.includes("posyandu") || katRaw.includes("desa")) {
      return { tipeUnit: "tiga_b", kategori: "posyandu_3b" };
    }
    if (katRaw.includes("sampel")) {
      return { tipeUnit: "sampel", kategori: "sampel" };
    }
    if (katRaw === "pendidik") {
      return { tipeUnit: "tenaga", kategori: "pendidik" };
    }
    if (katRaw.includes("tenaga") || katRaw.includes("guru") || katRaw.includes("tendik")) {
      return { tipeUnit: "tenaga", kategori: "tenaga_kependidikan" };
    }
    if (katRaw.includes("paud") || katRaw.includes("tk") || katRaw.includes("kb")) {
      return { tipeUnit: "sekolah", kategori: "tk_paud_lb" };
    }
    if (katRaw.includes("smp") || katRaw.includes("mts")) {
      return { tipeUnit: "sekolah", kategori: "smp_mts_smplb" };
    }
    if (katRaw.includes("sma") || katRaw.includes("smk") || katRaw.includes("ma")) {
      return { tipeUnit: "sekolah", kategori: "sma_smk_ma" };
    }
    if (katRaw.includes("sd") || katRaw.includes("mi") || katRaw.includes("slb")) {
      return { tipeUnit: "sekolah", kategori: "sd_mi_slb" };
    }
  }

  const upper = nama.toUpperCase();
  if (/\b(POSYANDU|3B|BUMIL|BUSUI|BALITA|DESA|KELURAHAN)\b/.test(upper)) {
    return { tipeUnit: "tiga_b", kategori: "posyandu_3b" };
  }
  if (/\b(SAMPEL|SAMPLE)\b/.test(upper)) {
    return { tipeUnit: "sampel", kategori: "sampel" };
  }
  if (/^\s*PENDIDIK\s*$/.test(upper)) {
    return { tipeUnit: "tenaga", kategori: "pendidik" };
  }
  if (/\b(GURU|TENAGA\s*(PENDIDIK|KEPENDIDIKAN)|TENDIK)\b/.test(upper)) {
    return { tipeUnit: "tenaga", kategori: "tenaga_kependidikan" };
  }
  return { tipeUnit: "sekolah", kategori: detectSchoolCategoryFromName(nama) };
}

function isExcelCategoryText(raw: string): boolean {
  const low = raw.toLowerCase().trim();
  if (!low || isExcelNumericCell(low)) return false;
  return /^(tk\s*\/\s*paud|sd\s*\/\s*mi|smp\s*\/\s*mts|sma\s*\/\s*smk|3b|posyandu|pendidik|tenaga|sampel)/i.test(
    low
  );
}

function isExcelHeaderOrSummaryRow(cells: string[]): boolean {
  const joined = cells.map((c) => c.toLowerCase().trim()).join(" ");
  if (!joined.trim()) return true;
  if (
    joined.includes("data penerima kelompok sasaran") ||
    joined.includes("jumlah penerima manfaat") ||
    joined.includes("total penerima manfaat") ||
    (joined.includes("kelompok sasaran") && (joined.includes("porsi") || joined.includes("no"))) ||
    (joined.includes("tanpa alergi") && joined.includes("alergi")) ||
    (joined.includes("porsi besar") && joined.includes("porsi kecil"))
  ) {
    return true;
  }
  const firstNonIndex =
    cells.length >= 2 && /^\d+\.?$/.test((cells[0] || "").trim())
      ? (cells[1] || "").toLowerCase().trim()
      : (cells[0] || "").toLowerCase().trim();
  if (
    firstNonIndex === "sub. total" ||
    firstNonIndex === "sub total" ||
    firstNonIndex === "subtotal" ||
    firstNonIndex === "total" ||
    firstNonIndex === "jumlah" ||
    firstNonIndex === "jumlah keseluruhan" ||
    firstNonIndex.startsWith("estimasi rab")
  ) {
    return true;
  }
  return false;
}

function parseExcelMatrixToUraianRows(
  matrix: string[][],
  showSampelCol: boolean
): UraianSasaranPM[] {
  const cleanedRows = matrix.filter((r) => !isExcelHeaderOrSummaryRow(r));
  if (cleanedRows.length === 0) return [];

  const withMultiCols = cleanedRows.filter((r) => r.length >= 2);
  const hasLeadingNoCol =
    withMultiCols.length > 0 &&
    withMultiCols.every(
      (r) =>
        /^\d+\.?$/.test((r[0] || "").trim()) &&
        (r[1] || "").trim() !== "" &&
        !isExcelNumericCell(r[1])
    );

  const now = Date.now();
  const parsed: UraianSasaranPM[] = [];

  cleanedRows.forEach((rawCols, idx) => {
    const cols = hasLeadingNoCol ? rawCols.slice(1) : rawCols;
    const rawName = (cols[0] || "").trim();
    if (!rawName || /^\d+\.?$/.test(rawName)) return;

    let explicitKat: string | undefined;
    let numStartIdx = 1;
    if (cols.length >= 3 && isExcelCategoryText(cols[1] || "") && isExcelNumericCell(cols[2])) {
      explicitKat = cols[1];
      numStartIdx = 2;
    }

    const numCells = cols.slice(numStartIdx);
    const pb = parseExcelPortionNumber(numCells[0]);
    const pk = parseExcelPortionNumber(numCells[1]);
    const ab = parseExcelPortionNumber(numCells[2]);
    const ak = parseExcelPortionNumber(numCells[3]);
    const baseSum = pb + pk + ab + ak;

    let sb = 0;
    let sk = 0;
    if (numCells.length >= 6) {
      sb = parseExcelPortionNumber(numCells[4]);
      sk = parseExcelPortionNumber(numCells[5]);
    } else if (numCells.length === 5) {
      const fifth = parseExcelPortionNumber(numCells[4]);
      const looksLikeTotal = fifth === baseSum && (baseSum > 0 || !showSampelCol);
      if (!looksLikeTotal && showSampelCol) {
        sb = fifth;
      }
    }

    const { tipeUnit, kategori } = detectUnitAndCategoryFromExcel(rawName, explicitKat);
    parsed.push({
      id: `xls_paste_${idx}_${now}_${Math.random().toString(36).slice(2, 6)}`,
      nama: rawName,
      tipeUnit,
      kategori,
      balitaTargetId: tipeUnit === "tiga_b" ? "anak_balita" : undefined,
      bumil: tipeUnit === "tiga_b" ? pb : undefined,
      busui: tipeUnit === "tiga_b" ? 0 : undefined,
      porsiBesar: tipeUnit === "sampel" ? 0 : pb,
      porsiKecil: tipeUnit === "sampel" ? 0 : pk,
      alergiBesar: ab,
      alergiKecil: ak,
      sampelBesar: tipeUnit === "sampel" && sb === 0 && pb > 0 ? pb : sb,
      sampelKecil: tipeUnit === "sampel" && sk === 0 && pk > 0 ? pk : sk,
    });
  });

  return parsed;
}

/**
 * Rebuilds Tabel 2 (Rekapitulasi Keseluruhan — 13 kelompok sasaran termasuk Sampel)
 * accurately from Tabel 1 (Uraian Kelompok Sasaran per sekolah, 3B desa/posyandu, tenaga, sampel)
 * so Tabel 1 Sub. Total === Tabel 2 Sub. Total down to every single portion.
 */
function recalculateSasaranFromUraian(uraianList: UraianSasaranPM[]): KelompokSasaranPM[] {
  const map = new Map<string, KelompokSasaranPM>();
  EMPTY_SASARAN_LIST.forEach((def) => {
    map.set(def.id, { ...def, porsiBesar: 0, porsiKecil: 0, alergiBesar: 0, alergiKecil: 0 });
  });

  const addTo = (
    id: string,
    pb: number,
    pk: number,
    ab: number,
    ak: number
  ) => {
    const target = map.get(id);
    if (!target) return;
    target.porsiBesar += Math.max(0, Number(pb) || 0);
    target.porsiKecil += Math.max(0, Number(pk) || 0);
    target.alergiBesar += Math.max(0, Number(ab) || 0);
    target.alergiKecil += Math.max(0, Number(ak) || 0);
  };

  uraianList.forEach((u) => {
    const pb = Math.max(0, Number(u.porsiBesar) || 0);
    const pk = Math.max(0, Number(u.porsiKecil) || 0);
    const ab = Math.max(0, Number(u.alergiBesar) || 0);
    const ak = Math.max(0, Number(u.alergiKecil) || 0);
    const sb = Math.max(0, Number(u.sampelBesar) || 0);
    const sk = Math.max(0, Number(u.sampelKecil) || 0);

    switch (u.kategori) {
      case "tk_paud_lb":
        addTo("tk_paud_lb", pb, pk, ab, ak);
        break;
      case "sd_mi_slb":
        addTo("sd_kelas_1_3", 0, pk, 0, ak);
        addTo("sd_kelas_4_6", pb, 0, ab, 0);
        break;
      case "smp_mts_smplb":
        addTo("smp_mts_smplb", pb, pk, ab, ak);
        break;
      case "sma_smk_ma":
        addTo("sma_smk_ma", pb, pk, ab, ak);
        break;
      case "pendidik":
        addTo("pendidik", pb, pk, ab, ak);
        break;
      case "tenaga_kependidikan":
        addTo("tenaga_kependidikan", pb, pk, ab, ak);
        break;
      case "posyandu_3b": {
        const balitaId = u.balitaTargetId || "anak_balita";
        addTo(balitaId, 0, pk, 0, ak);

        const rawBumil = Math.max(0, Number(u.bumil) || 0);
        const rawBusui = Math.max(0, Number(u.busui) || 0);
        if (rawBumil + rawBusui === pb && pb > 0) {
          addTo("ibu_hamil", rawBumil, 0, ab, 0);
          addTo("ibu_menyusui", rawBusui, 0, 0, 0);
        } else if (pb > 0) {
          const busuiAllocated = Math.min(rawBusui, pb);
          const bumilAllocated = Math.max(0, pb - busuiAllocated);
          addTo("ibu_hamil", bumilAllocated, 0, ab, 0);
          addTo("ibu_menyusui", busuiAllocated, 0, 0, 0);
        } else if (ab > 0) {
          addTo("ibu_hamil", 0, 0, ab, 0);
        }
        break;
      }
      case "sampel":
        addTo("sampel", pb + sb, pk + sk, ab, ak);
        return; // already included sb & sk
      default:
        addTo("tenaga_kependidikan", pb, pk, ab, ak);
        break;
    }

    // Any sample portions tagged on school/3B/tenaga rows roll up into Row 13 "Sampel"
    if (sb > 0 || sk > 0) {
      addTo("sampel", sb, sk, 0, 0);
    }
  });

  return EMPTY_SASARAN_LIST.map((def) => map.get(def.id) || { ...def });
}

export default function PenerimaManfaatTab({
  harianPM,
  onChange,
  profile,
  sekolahPM = [],
  tigaBPM = [],
  pmSettings,
  setPmSettings,
  kopLine1 = "BADAN GIZI NASIONAL",
  kopLine2 = "SATUAN PELAYANAN PEMENUHAN GIZI",
  kopLine3 = "SPPG MUNA BARAT SAWERIGADI ONDOKE",
  kopLine4 = "Alamat : Jln. Poros Lagadi-Tondasi, Desa Ondoke, Kec. Sawerigadi, Kab. Muna Barat",
  leftLogo = "/assets/images/app_logo_sppg.png",
  rightLogo = "",
  leftLogoCrop = { top: 0, bottom: 0, left: 0, right: 0 },
  rightLogoCrop = { top: 0, bottom: 0, left: 0, right: 0 },
  paperSize = "A4",
  setPaperSize,
  kopConfig = DEFAULT_UNIFIED_KOP_CONFIG,
  isOnboardingStep = false,
  onSavePM,
  onGoToMasterMenu,
  onGoToDashboard,
  isLocked: isLockedProp = false,
  lockedDateKeys = [],
  onToggleDateLock,
  onWorksheetChoicesChange,
  isScheduleLocked = false,
  lockedMaxDay,
  onActiveDayChange,
  onToggleScheduleLock,
  onOpenGlobalScheduleConfig,
  todayIso,
  saveSync,
}: PenerimaManfaatTabProps) {
  const [selectedDay, setSelectedDay] = useState<number>(() =>
    findCurrentPlanningDay(profile?.periodeDates, todayIso)
  );
  const selectedDayRef = React.useRef<number>(selectedDay);
  selectedDayRef.current = selectedDay;
  const periodeDatesSig = (profile?.periodeDates || []).join(",");
  const prevPmDatesRef = React.useRef<string[]>(profile?.periodeDates || []);
  const prevPmSigRef = React.useRef<string>(periodeDatesSig);
  const prevPmTodayRef = React.useRef<string | undefined>(todayIso);
  useEffect(() => {
    const dates = profile?.periodeDates || [];
    if (dates.length === 0) return;
    const sigChanged = prevPmSigRef.current !== periodeDatesSig;
    const todayChanged = prevPmTodayRef.current !== todayIso;
    if (!sigChanged && !todayChanged) return;
    const currentIso =
      prevPmDatesRef.current[selectedDayRef.current - 1] ||
      dates[selectedDayRef.current - 1] ||
      "";
    prevPmDatesRef.current = dates;
    prevPmSigRef.current = periodeDatesSig;
    prevPmTodayRef.current = todayIso;
    if (currentIso && dates.includes(currentIso)) {
      const mappedDay = dates.indexOf(currentIso) + 1;
      if (mappedDay !== selectedDayRef.current) {
        setSelectedDay(mappedDay);
      }
      return;
    }
    setSelectedDay(findCurrentPlanningDay(dates, todayIso));
  }, [periodeDatesSig, todayIso]);

  const isActiveDayLocked = isDateLockedInList(
    lockedDateKeys,
    profile?.periodeDates,
    selectedDay
  );
  const isLocked = Boolean(isLockedProp) || isActiveDayLocked;

  const [alertMsg, setAlertMsg] = useState<{ type: "success" | "info" | "error"; text: string } | null>(null);
  const [isSavingPM, setIsSavingPM] = useState<boolean>(false);
  const [pmSavedDone, setPmSavedDone] = useState<boolean>(false);
  const [copiedTabel1, setCopiedTabel1] = useState<PmTabel1Clipboard | null>(() => {
    try {
      const saved = readScopedWorkspaceStorage("sppg_pm_tabel1_clipboard_v1");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && Array.isArray(parsed.uraian) && Array.isArray(parsed.sasaran)) {
          return parsed as PmTabel1Clipboard;
        }
      }
    } catch {}
    return null;
  });

  useEffect(() => {
    try {
      if (copiedTabel1) {
        writeScopedWorkspaceStorage("sppg_pm_tabel1_clipboard_v1", JSON.stringify(copiedTabel1));
      } else {
        removeScopedWorkspaceStorage("sppg_pm_tabel1_clipboard_v1");
      }
    } catch {}
  }, [copiedTabel1]);

  useEffect(() => {
    if (isLocked) {
      setEditingRowId(null);
      setShowExcelPastePanel(false);
    }
  }, [isLocked]);

  // Display options
  const [showSampelColInTable1, setShowSampelColInTable1] = useState<boolean>(true);
  const [showExcelPastePanel, setShowExcelPastePanel] = useState<boolean>(false);
  const [excelPasteDraft, setExcelPasteDraft] = useState<string>("");

  // Accordion state for classification editing
  const [showKecilSasaranEditor, setShowKecilSasaranEditor] = useState(false);
  const [showBesarSasaranEditor, setShowBesarSasaranEditor] = useState(false);

  // Dedicated Input Panel Form State
  const [inputMode, setInputMode] = useState<InputModeTab>("sekolah");
  const [editingRowId, setEditingRowId] = useState<string | null>(null);
  const [formNama, setFormNama] = useState<string>("");
  const [formKategori, setFormKategori] = useState<UraianKategoriPM>("sd_mi_slb");
  const [formBalitaTarget, setFormBalitaTarget] = useState<"anak_balita" | "anak_balita_13_59" | "balita_6_11">("anak_balita");
  const [formBumil, setFormBumil] = useState<string>("");
  const [formBusui, setFormBusui] = useState<string>("");
  const [formPorsiBesar, setFormPorsiBesar] = useState<string>("");
  const [formPorsiKecil, setFormPorsiKecil] = useState<string>("");
  const [formAlergiBesar, setFormAlergiBesar] = useState<string>("");
  const [formAlergiKecil, setFormAlergiKecil] = useState<string>("");
  const [formSampelChoice, setFormSampelChoice] = useState<SampelChoiceMode>("none");
  const [formSampelBesar, setFormSampelBesar] = useState<string>("");
  const [formSampelKecil, setFormSampelKecil] = useState<string>("");

  // Capacity validation & inline cell error feedback state
  const [manualSchoolCapacity] = useState<number | null>(() => {
    try {
      const saved = readScopedWorkspaceStorage("sisper_manual_school_capacity");
      if (!saved) return null;
      const parsed = parseInt(saved, 10);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
    } catch {
      return null;
    }
  });
  const [inlineCellError, setInlineCellError] = useState<{
    cellKey: string;
    table: "tabel1" | "tabel2";
    message: string;
  } | null>(null);

  const totalDays = Math.max(profile?.periodeDates?.length || 0, 1);
  const effectiveTotalDays =
    profile?.periodeDates && profile.periodeDates.length > 0
      ? totalDays
      : Math.max(harianPM.length, 10);

  useEffect(() => {
    if (selectedDay > effectiveTotalDays) {
      setSelectedDay(effectiveTotalDays);
    }
  }, [effectiveTotalDays, selectedDay]);

  const filledDayNumbers = useMemo(() => {
    const filled: number[] = [];
    for (let d = 1; d <= effectiveTotalDays; d++) {
      const h = harianPM.find((item) => item.hariKe === d);
      if (!h) continue;
      const hasSasaran = (h.sasaran || []).some(
        (s) =>
          (s.porsiBesar || 0) +
            (s.porsiKecil || 0) +
            (s.alergiBesar || 0) +
            (s.alergiKecil || 0) >
          0
      );
      const hasUraian = Array.isArray(h.uraian) && h.uraian.length > 0;
      if (hasSasaran || hasUraian) filled.push(d);
    }
    return filled;
  }, [harianPM, effectiveTotalDays]);

  useEffect(() => {
    if (!onWorksheetChoicesChange) return;
    onWorksheetChoicesChange([
      {
        id: "pm-tabel-1",
        label: `Tabel 1 · Uraian Unit (H-${selectedDay})`,
        dotColor: "bg-indigo-600",
        isActive: true,
        targetDomId: "print-area-pm-tabel-1",
      },
      {
        id: "pm-tabel-2",
        label: `Tabel 2 · Rekapitulasi Sasaran (H-${selectedDay})`,
        dotColor: "bg-emerald-600",
        isActive: true,
        targetDomId: "print-area-pm-tabel-2",
      },
      {
        id: "pm-rab-settings",
        label: "Klasifikasi & Harga RAB",
        dotColor: "bg-amber-500",
        targetDomId: "pm-rab-settings",
      },
    ]);
  }, [onWorksheetChoicesChange, selectedDay]);

  const rawActiveDay = harianPM.find((h) => h.hariKe === selectedDay) || {
    hariKe: selectedDay,
    sasaran: EMPTY_SASARAN_LIST,
    uraian: [],
  };

  const activeSasaran = useMemo(
    () => normalizeSasaranList(rawActiveDay.sasaran),
    [rawActiveDay.sasaran]
  );

  const activeUraian: UraianSasaranPM[] = useMemo(
    () => (Array.isArray(rawActiveDay.uraian) ? rawActiveDay.uraian : []),
    [rawActiveDay.uraian]
  );

  const activeDateStr = profile?.periodeDates?.[selectedDay - 1] || "";
  const formattedActiveDateBanner = activeDateStr
    ? formatIndonesianDate(activeDateStr)
    : `Hari Kerja Ke-${selectedDay}`;

  // Fallbacks for dynamic PM settings
  const defaultSettings = {
    porsiKecilHarga: 8000,
    porsiBesarHarga: 10000,
    porsiKecilSasaranIds: ["tk_paud_lb", "sd_kelas_1_3", "anak_balita", "anak_balita_13_59", "balita_6_11", "sampel"],
    porsiBesarSasaranIds: [
      "sd_kelas_4_6",
      "smp_mts_smplb",
      "sma_smk_ma",
      "pendidik",
      "tenaga_kependidikan",
      "ibu_hamil",
      "ibu_menyusui",
      "sampel",
    ],
  };

  const settings = pmSettings || defaultSettings;

  const updateSetting = (key: string, value: any) => {
    if (isLocked) {
      triggerAlert("error", "Panel Penerima Manfaat sedang terkunci. Klik Buka Kunci untuk Mengubah terlebih dahulu.");
      return;
    }
    if (setPmSettings) {
      setPmSettings({
        ...settings,
        [key]: value,
      });
    }
  };

  const handleToggleKecilSasaran = (sasaranId: string) => {
    if (isLocked) {
      triggerAlert("error", "Panel Penerima Manfaat sedang terkunci. Klik Buka Kunci untuk Mengubah terlebih dahulu.");
      return;
    }
    const alreadySelected = settings.porsiKecilSasaranIds.includes(sasaranId);
    const updatedIds = alreadySelected
      ? settings.porsiKecilSasaranIds.filter((id) => id !== sasaranId)
      : [...settings.porsiKecilSasaranIds, sasaranId];
    updateSetting("porsiKecilSasaranIds", updatedIds);
  };

  const handleToggleBesarSasaran = (sasaranId: string) => {
    if (isLocked) {
      triggerAlert("error", "Panel Penerima Manfaat sedang terkunci. Klik Buka Kunci untuk Mengubah terlebih dahulu.");
      return;
    }
    const alreadySelected = settings.porsiBesarSasaranIds.includes(sasaranId);
    const updatedIds = alreadySelected
      ? settings.porsiBesarSasaranIds.filter((id) => id !== sasaranId)
      : [...settings.porsiBesarSasaranIds, sasaranId];
    updateSetting("porsiBesarSasaranIds", updatedIds);
  };

  const triggerAlert = (type: "success" | "info" | "error", text: string) => {
    setAlertMsg({ type, text });
    setTimeout(() => {
      setAlertMsg((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  };

  const ensureUnlocked = (): boolean => {
    if (!isLocked) return true;
    triggerAlert("error", "Panel Penerima Manfaat sedang terkunci. Klik Buka Kunci untuk Mengubah terlebih dahulu.");
    return false;
  };

  // Persist active day change cleanly (ensuring day exists up to effectiveTotalDays)
  const commitActiveDayUpdate = (
    nextSasaran: KelompokSasaranPM[],
    nextUraian: UraianSasaranPM[]
  ) => {
    if (!ensureUnlocked()) return;
    const existingLen = Math.max(harianPM.length, selectedDay);
    const updatedHarian: HariPM[] = Array.from({ length: existingLen }, (_, i) => {
      const dayNum = i + 1;
      const found = harianPM.find((h) => h.hariKe === dayNum);
      if (dayNum === selectedDay) {
        return {
          hariKe: dayNum,
          sasaran: normalizeSasaranList(nextSasaran),
          uraian: nextUraian,
        };
      }
      if (found) {
        return {
          ...found,
          sasaran: normalizeSasaranList(found.sasaran),
          uraian: Array.isArray(found.uraian) ? found.uraian : [],
        };
      }
      return {
        hariKe: dayNum,
        sasaran: EMPTY_SASARAN_LIST.map((s) => ({ ...s })),
        uraian: [],
      };
    });
    onChange(updatedHarian);
  };

  // Calculations for Active Day (Harian — clean 5-bucket & Tabel 2 column sums)
  const dailyBreakdown = useMemo(
    () => computeSasaranBreakdown(activeSasaran, settings.porsiKecilHarga, settings.porsiBesarHarga),
    [activeSasaran, settings.porsiKecilHarga, settings.porsiBesarHarga]
  );

  const totalPorsiBesar = dailyBreakdown.totalPorsiBesar;
  const totalPorsiKecil = dailyBreakdown.totalPorsiKecil;
  const totalAlergiBesar = dailyBreakdown.totalAlergiBesar;
  const totalAlergiKecil = dailyBreakdown.totalAlergiKecil;
  const totalAlergi = dailyBreakdown.totalAlergi;
  const totalPM = dailyBreakdown.totalPM;

  const sampelPorsiBesar = dailyBreakdown.sampelBesar;
  const sampelPorsiKecil = dailyBreakdown.sampelKecil;
  const totalSampel = dailyBreakdown.totalSampel;

  // Calculations for Tabel 1 (Uraian Kelompok Sasaran)
  const uraianTotals = useMemo(() => {
    let pb = 0;
    let pk = 0;
    let ab = 0;
    let ak = 0;
    let sb = 0;
    let sk = 0;
    activeUraian.forEach((u) => {
      pb += Number(u.porsiBesar) || 0;
      pk += Number(u.porsiKecil) || 0;
      ab += Number(u.alergiBesar) || 0;
      ak += Number(u.alergiKecil) || 0;
      sb += Number(u.sampelBesar) || 0;
      sk += Number(u.sampelKecil) || 0;
    });
    return {
      pb,
      pk,
      ab,
      ak,
      sb,
      sk,
      grandTotal: pb + pk + ab + ak + sb + sk,
    };
  }, [activeUraian]);

  // Dynamic RAB calculations (Column sums matching Tabel 2)
  const rabPorsiKecil = dailyBreakdown.rabPorsiKecil;
  const rabPorsiBesar = dailyBreakdown.rabPorsiBesar;
  const rabAlergiKecil = dailyBreakdown.rabAlergiKecil;
  const rabAlergiBesar = dailyBreakdown.rabAlergiBesar;
  const totalRABHarian = dailyBreakdown.totalRAB;

  const formatIDR = (num: number) =>
    new Intl.NumberFormat("id-ID", {
      style: "currency",
      currency: "IDR",
      maximumFractionDigits: 0,
    }).format(num);

  // Registered school capacity & active-day utilization validation
  const capacityInfo = useMemo(
    () => computeRegisteredSchoolCapacity(sekolahPM, tigaBPM, manualSchoolCapacity),
    [sekolahPM, tigaBPM, manualSchoolCapacity]
  );

  const activeSchoolPortions = useMemo(
    () => computeActiveSchoolPortions(activeSasaran),
    [activeSasaran]
  );

  const dayCapacityStatus = useMemo(() => {
    const cap = capacityInfo.effectiveSchoolCapacity;
    const usedSchool = activeSchoolPortions.schoolWithSampleTotal;
    const pct = cap > 0 ? Math.round((usedSchool / cap) * 1000) / 10 : 0;
    const excessSchool = cap > 0 ? Math.max(0, usedSchool - cap) : 0;
    const isSchoolOver = cap > 0 && usedSchool > cap;

    const combinedCap = capacityInfo.effectiveCombinedCapacity;
    const isCombinedOver = combinedCap > 0 && totalPM > combinedCap;
    const excessCombined = combinedCap > 0 ? Math.max(0, totalPM - combinedCap) : 0;
    const isOver = isSchoolOver || isCombinedOver;
    const isNear = cap > 0 && !isOver && pct >= 85;

    return {
      capacity: cap,
      usedSchool,
      pct,
      excessSchool,
      isSchoolOver,
      combinedCap,
      isCombinedOver,
      excessCombined,
      isOver,
      isNear,
    };
  }, [capacityInfo, activeSchoolPortions, totalPM]);

  // Live form validation for Panel Input Khusus (non-negative + capacity projection)
  const formValidation = useMemo(() => {
    const bumil =
      inputMode === "tiga_b"
        ? validatePortionString(formBumil, "Ibu Hamil (3B)")
        : validatePortionString("", "Ibu Hamil (3B)");
    const busui =
      inputMode === "tiga_b"
        ? validatePortionString(formBusui, "Ibu Menyusui (3B)")
        : validatePortionString("", "Ibu Menyusui (3B)");
    const porsiBesar =
      inputMode !== "tiga_b" && inputMode !== "sampel"
        ? validatePortionString(formPorsiBesar, "Porsi Besar")
        : validatePortionString("", "Porsi Besar");
    const porsiKecil =
      inputMode !== "sampel"
        ? validatePortionString(formPorsiKecil, "Porsi Kecil")
        : validatePortionString("", "Porsi Kecil");
    const alergiBesar =
      inputMode !== "sampel"
        ? validatePortionString(formAlergiBesar, "Alergi Porsi Besar")
        : validatePortionString("", "Alergi Porsi Besar");
    const alergiKecil =
      inputMode !== "sampel"
        ? validatePortionString(formAlergiKecil, "Alergi Porsi Kecil")
        : validatePortionString("", "Alergi Porsi Kecil");
    const sampelBesar =
      formSampelChoice === "besar" || formSampelChoice === "both"
        ? validatePortionString(formSampelBesar, "Sampel Porsi Besar")
        : validatePortionString("", "Sampel Porsi Besar");
    const sampelKecil =
      formSampelChoice === "kecil" || formSampelChoice === "both"
        ? validatePortionString(formSampelKecil, "Sampel Porsi Kecil")
        : validatePortionString("", "Sampel Porsi Kecil");
    const fields = {
      bumil,
      busui,
      porsiBesar,
      porsiKecil,
      alergiBesar,
      alergiKecil,
      sampelBesar,
      sampelKecil,
    };

    const invalidErrors = Object.values(fields)
      .filter((f) => !f.isValid && f.error)
      .map((f) => f.error as string);
    const hasNegativeOrInvalid = invalidErrors.length > 0;

    // Draft numeric values (safe >= 0)
    const draftBesar =
      inputMode === "tiga_b"
        ? bumil.value + busui.value
        : inputMode === "sampel"
        ? 0
        : porsiBesar.value;
    const draftKecil = inputMode === "sampel" ? 0 : porsiKecil.value;
    const draftAlergiBesar = inputMode === "sampel" ? 0 : alergiBesar.value;
    const draftAlergiKecil = inputMode === "sampel" ? 0 : alergiKecil.value;
    const draftSampelBesar = sampelBesar.value;
    const draftSampelKecil = sampelKecil.value;
    const draftSampelTotal = draftSampelBesar + draftSampelKecil;
    const draftRowTotal =
      draftBesar + draftKecil + draftAlergiBesar + draftAlergiKecil + draftSampelTotal;

    const editingPrevRow = editingRowId
      ? activeUraian.find((u) => u.id === editingRowId)
      : undefined;
    const prevRowTotal = editingPrevRow ? getUraianRowTotal(editingPrevRow) : 0;
    const prevRowIsSchool = editingPrevRow
      ? SCHOOL_URAIAN_KATEGORI.has(editingPrevRow.kategori)
      : false;
    const prevRowSchoolAndSample = editingPrevRow
      ? prevRowIsSchool
        ? prevRowTotal
        : (Number(editingPrevRow.sampelBesar) || 0) +
          (Number(editingPrevRow.sampelKecil) || 0) +
          (editingPrevRow.kategori === "sampel"
            ? (Number(editingPrevRow.porsiBesar) || 0) +
              (Number(editingPrevRow.porsiKecil) || 0) +
              (Number(editingPrevRow.alergiBesar) || 0) +
              (Number(editingPrevRow.alergiKecil) || 0)
            : 0)
      : 0;

    const draftIsSchool = inputMode === "sekolah" && SCHOOL_URAIAN_KATEGORI.has(formKategori);
    const draftSchoolAndSample = draftIsSchool
      ? draftRowTotal
      : draftSampelTotal;

    const projectedSchoolWithSample = Math.max(
      0,
      activeSchoolPortions.schoolWithSampleTotal - prevRowSchoolAndSample + draftSchoolAndSample
    );
    const projectedTotalPM = Math.max(0, totalPM - prevRowTotal + draftRowTotal);

    const matchedSchool =
      inputMode === "sekolah" && formNama.trim()
        ? capacityInfo.byName.get(formNama.trim().toLowerCase()) || null
        : null;

    const perSchoolExceeds = Boolean(matchedSchool && draftRowTotal > matchedSchool.total);
    const perSchoolExcess = matchedSchool
      ? Math.max(0, draftRowTotal - matchedSchool.total)
      : 0;

    const cap = capacityInfo.effectiveSchoolCapacity;
    const exceedsTotalSchoolCap =
      cap > 0 && (projectedSchoolWithSample > cap || draftRowTotal > cap);
    const totalSchoolExcess =
      cap > 0 ? Math.max(0, Math.max(projectedSchoolWithSample, draftRowTotal) - cap) : 0;

    const combinedCap = capacityInfo.effectiveCombinedCapacity;
    const exceedsCombinedCap = combinedCap > 0 && projectedTotalPM > combinedCap;
    const combinedExcess =
      combinedCap > 0 ? Math.max(0, projectedTotalPM - combinedCap) : 0;

    const hasCapacityWarning =
      !hasNegativeOrInvalid &&
      draftRowTotal > 0 &&
      (perSchoolExceeds || exceedsTotalSchoolCap || exceedsCombinedCap);

    return {
      fields,
      invalidErrors,
      hasNegativeOrInvalid,
      draftRowTotal,
      projectedSchoolWithSample,
      projectedTotalPM,
      matchedSchool,
      perSchoolExceeds,
      perSchoolExcess,
      exceedsTotalSchoolCap,
      totalSchoolExcess,
      exceedsCombinedCap,
      combinedExcess,
      hasCapacityWarning,
    };
  }, [
    inputMode,
    formNama,
    formKategori,
    formBumil,
    formBusui,
    formPorsiBesar,
    formPorsiKecil,
    formAlergiBesar,
    formAlergiKecil,
    formSampelChoice,
    formSampelBesar,
    formSampelKecil,
    editingRowId,
    activeUraian,
    activeSchoolPortions.schoolWithSampleTotal,
    totalPM,
    capacityInfo,
  ]);

  const triggerInlineCellError = (
    cellKey: string,
    table: "tabel1" | "tabel2",
    message: string
  ) => {
    setInlineCellError({ cellKey, table, message });
    setTimeout(() => {
      setInlineCellError((prev) => (prev?.cellKey === cellKey ? null : prev));
    }, 4000);
  };

  // Prevent scientific notation & decimal characters in Panel Input Khusus (keep '-' so explicit red validation shows)
  const handleFormNumericKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (["e", "E", "+", ".", ","].includes(e.key)) {
      e.preventDefault();
    }
  };

  // Strictly block negative sign & scientific notation in Tabel 1 & Tabel 2 inline cells with instant visual feedback
  const handleTableNumericKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    cellKey: string,
    table: "tabel1" | "tabel2"
  ) => {
    if (e.key === "-") {
      e.preventDefault();
      triggerInlineCellError(
        cellKey,
        table,
        "Nilai jumlah porsi tidak boleh negatif (minimal 0)."
      );
      return;
    }
    if (["e", "E", "+", ".", ","].includes(e.key)) {
      e.preventDefault();
    }
  };

  // 1-click fix for all negative / invalid fields in Panel Input Khusus
  const handleFixNegativeFormFields = () => {
    if (!formValidation.fields.bumil.isValid) setFormBumil("0");
    if (!formValidation.fields.busui.isValid) setFormBusui("0");
    if (!formValidation.fields.porsiBesar.isValid) setFormPorsiBesar("0");
    if (!formValidation.fields.porsiKecil.isValid) setFormPorsiKecil("0");
    if (!formValidation.fields.alergiBesar.isValid) setFormAlergiBesar("0");
    if (!formValidation.fields.alergiKecil.isValid) setFormAlergiKecil("0");
    if (!formValidation.fields.sampelBesar.isValid) setFormSampelBesar("0");
    if (!formValidation.fields.sampelKecil.isValid) setFormSampelKecil("0");
  };

  // Switch mode tab in Dedicated Input Panel
  const handleSelectInputMode = (mode: InputModeTab) => {
    setInputMode(mode);
    setEditingRowId(null);
    setFormNama("");
    setFormBumil("");
    setFormBusui("");
    setFormPorsiBesar("");
    setFormPorsiKecil("");
    setFormAlergiBesar("");
    setFormAlergiKecil("");

    if (mode === "sekolah") {
      setFormKategori("sd_mi_slb");
      setFormSampelChoice("none");
      setFormSampelBesar("");
      setFormSampelKecil("");
    } else if (mode === "tiga_b") {
      setFormKategori("posyandu_3b");
      setFormBalitaTarget("anak_balita");
      setFormSampelChoice("none");
      setFormSampelBesar("");
      setFormSampelKecil("");
    } else if (mode === "tenaga") {
      setFormKategori("tenaga_kependidikan");
      setFormNama("Tenaga Pendidikan");
      setFormSampelChoice("none");
      setFormSampelBesar("");
      setFormSampelKecil("");
    } else {
      setFormKategori("sampel");
      setFormNama("Sampel Makanan");
      setFormSampelChoice("both");
      setFormSampelBesar("1");
      setFormSampelKecil("1");
    }
  };

  const handleSampelChoiceChange = (choice: SampelChoiceMode) => {
    setFormSampelChoice(choice);
    if (choice === "none") {
      setFormSampelBesar("");
      setFormSampelKecil("");
    } else if (choice === "besar") {
      setFormSampelBesar((prev) => (Number(prev) > 0 ? prev : "1"));
      setFormSampelKecil("");
    } else if (choice === "kecil") {
      setFormSampelBesar("");
      setFormSampelKecil((prev) => (Number(prev) > 0 ? prev : "1"));
    } else {
      setFormSampelBesar((prev) => (Number(prev) > 0 ? prev : "1"));
      setFormSampelKecil((prev) => (Number(prev) > 0 ? prev : "1"));
    }
  };

  const resetInputForm = () => {
    setEditingRowId(null);
    setFormNama(inputMode === "tenaga" ? "Tenaga Pendidikan" : inputMode === "sampel" ? "Sampel Makanan" : "");
    setFormBumil("");
    setFormBusui("");
    setFormPorsiBesar("");
    setFormPorsiKecil("");
    setFormAlergiBesar("");
    setFormAlergiKecil("");
    if (inputMode === "sampel") {
      setFormSampelChoice("both");
      setFormSampelBesar("1");
      setFormSampelKecil("1");
    } else {
      setFormSampelChoice("none");
      setFormSampelBesar("");
      setFormSampelKecil("");
    }
  };

  // Add or Update row in Tabel 1 + auto-recalculate Tabel 2
  const handleSubmitUraianForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ensureUnlocked()) return;
    const cleanedName = formNama.trim();
    if (!cleanedName) {
      triggerAlert(
        "error",
        inputMode === "tiga_b"
          ? "Mohon isi Nama Desa / Posyandu (3B) terlebih dahulu."
          : inputMode === "sekolah"
          ? "Mohon isi Nama Sekolah terlebih dahulu."
          : "Mohon isi Nama Kelompok Sasaran terlebih dahulu."
      );
      return;
    }

    // Strict non-negative & integer validation across all portion fields
    if (formValidation.hasNegativeOrInvalid) {
      triggerAlert(
        "error",
        `Gagal menyimpan — nilai tidak valid: ${formValidation.invalidErrors.join(" ")}`
      );
      return;
    }

    const parsedAlergiBesar = formValidation.fields.alergiBesar.value;
    const parsedAlergiKecil = formValidation.fields.alergiKecil.value;
    const parsedSampelBesar = formValidation.fields.sampelBesar.value;
    const parsedSampelKecil = formValidation.fields.sampelKecil.value;

    if (inputMode === "sampel" && parsedSampelBesar + parsedSampelKecil <= 0) {
      triggerAlert(
        "error",
        "Mohon isi minimal 1 porsi Sampel (Porsi Besar atau Porsi Kecil) yang bernilai positif."
      );
      return;
    }

    let finalPorsiBesar = formValidation.fields.porsiBesar.value;
    let finalPorsiKecil = formValidation.fields.porsiKecil.value;
    let bumilVal: number | undefined;
    let busuiVal: number | undefined;

    if (inputMode === "tiga_b") {
      const b = formValidation.fields.bumil.value;
      const s = formValidation.fields.busui.value;
      bumilVal = b;
      busuiVal = s;
      finalPorsiBesar = b + s;
    }

    const rowPayload: UraianSasaranPM = {
      id: editingRowId || `uraian_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      nama: cleanedName,
      tipeUnit: inputMode,
      kategori:
        inputMode === "tiga_b"
          ? "posyandu_3b"
          : inputMode === "sampel"
          ? "sampel"
          : formKategori,
      balitaTargetId: inputMode === "tiga_b" ? formBalitaTarget : undefined,
      bumil: bumilVal,
      busui: busuiVal,
      porsiBesar: inputMode === "sampel" ? 0 : finalPorsiBesar,
      porsiKecil: inputMode === "sampel" ? 0 : finalPorsiKecil,
      alergiBesar: parsedAlergiBesar,
      alergiKecil: parsedAlergiKecil,
      sampelBesar: parsedSampelBesar,
      sampelKecil: parsedSampelKecil,
    };

    const nextUraian = editingRowId
      ? activeUraian.map((u) => (u.id === editingRowId ? rowPayload : u))
      : [...activeUraian, rowPayload];

    const nextSasaran = recalculateSasaranFromUraian(nextUraian);
    commitActiveDayUpdate(nextSasaran, nextUraian);

    if (formValidation.hasCapacityWarning) {
      triggerAlert(
        "info",
        `"${cleanedName}" disimpan, namun jumlah porsi saat ini melebihi kapasitas sekolah terdaftar. Mohon tinjau kembali peringatan kapasitas.`
      );
    } else {
      triggerAlert(
        "success",
        editingRowId
          ? `Data "${cleanedName}" diperbarui & Tabel 2 Rekapitulasi otomatis tersinkron.`
          : `"${cleanedName}" berhasil ditambahkan ke Tabel 1 & direkap otomatis ke Tabel 2!`
      );
    }
    resetInputForm();
  };

  // Load a row into Panel Input Khusus for full editing
  const handleStartEditUraianRow = (row: UraianSasaranPM) => {
    if (!ensureUnlocked()) return;
    setEditingRowId(row.id);
    setInputMode(row.tipeUnit);
    setFormNama(row.nama);
    setFormKategori(row.kategori);
    setFormBalitaTarget(row.balitaTargetId || "anak_balita");
    setFormBumil(row.bumil ? String(row.bumil) : "");
    setFormBusui(row.busui ? String(row.busui) : "");
    setFormPorsiBesar(row.porsiBesar ? String(row.porsiBesar) : "");
    setFormPorsiKecil(row.porsiKecil ? String(row.porsiKecil) : "");
    setFormAlergiBesar(row.alergiBesar ? String(row.alergiBesar) : "");
    setFormAlergiKecil(row.alergiKecil ? String(row.alergiKecil) : "");

    if (row.sampelBesar > 0 && row.sampelKecil > 0) {
      setFormSampelChoice("both");
    } else if (row.sampelBesar > 0) {
      setFormSampelChoice("besar");
    } else if (row.sampelKecil > 0) {
      setFormSampelChoice("kecil");
    } else {
      setFormSampelChoice("none");
    }
    setFormSampelBesar(row.sampelBesar ? String(row.sampelBesar) : "");
    setFormSampelKecil(row.sampelKecil ? String(row.sampelKecil) : "");
  };

  // Inline edit inside Tabel 1 -> auto-syncs Tabel 2 immediately with non-negative guard
  const handleUraianInlineChange = (
    rowId: string,
    field: "nama" | "porsiBesar" | "porsiKecil" | "alergiBesar" | "alergiKecil" | "sampelBesar" | "sampelKecil",
    rawValue: string
  ) => {
    if (!ensureUnlocked()) return;
    if (field !== "nama" && isRawNegativeInput(rawValue)) {
      triggerInlineCellError(
        `t1-${rowId}-${field}`,
        "tabel1",
        "Nilai jumlah porsi tidak boleh negatif (minimal 0)."
      );
      return;
    }
    const nextUraian = activeUraian.map((u) => {
      if (u.id !== rowId) return u;
      if (field === "nama") {
        return { ...u, nama: rawValue };
      }
      const numVal = Math.max(0, parseInt(rawValue, 10) || 0);
      if (field === "porsiBesar" && u.kategori === "posyandu_3b") {
        const prevBusui = Math.max(0, Number(u.busui) || 0);
        const nextBusui = Math.min(prevBusui, numVal);
        const nextBumil = Math.max(0, numVal - nextBusui);
        return { ...u, porsiBesar: numVal, bumil: nextBumil, busui: nextBusui };
      }
      return { ...u, [field]: numVal };
    });
    const nextSasaran = recalculateSasaranFromUraian(nextUraian);
    commitActiveDayUpdate(nextSasaran, nextUraian);
  };

  const handleDeleteUraianRow = (rowId: string) => {
    if (!ensureUnlocked()) return;
    const nextUraian = activeUraian.filter((u) => u.id !== rowId);
    const nextSasaran =
      nextUraian.length > 0 ? recalculateSasaranFromUraian(nextUraian) : activeSasaran;
    if (editingRowId === rowId) resetInputForm();
    commitActiveDayUpdate(nextSasaran, nextUraian);
  };

  const handleMoveUraianRow = (index: number, direction: -1 | 1) => {
    if (!ensureUnlocked()) return;
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= activeUraian.length) return;
    const nextUraian = [...activeUraian];
    const [moved] = nextUraian.splice(index, 1);
    nextUraian.splice(targetIdx, 0, moved);
    commitActiveDayUpdate(activeSasaran, nextUraian);
  };

  const handleAddBlankRow = () => {
    if (!ensureUnlocked()) return;
    const blank: UraianSasaranPM = {
      id: `blank_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      nama: "",
      tipeUnit: "sekolah",
      kategori: "sd_mi_slb",
      porsiBesar: 0,
      porsiKecil: 0,
      alergiBesar: 0,
      alergiKecil: 0,
      sampelBesar: 0,
      sampelKecil: 0,
    };
    commitActiveDayUpdate(activeSasaran, [...activeUraian, blank]);
  };

  const handleImportFromProfileLists = () => {
    if (!ensureUnlocked()) return;
    const imported: UraianSasaranPM[] = [];
    sekolahPM.forEach((s, idx) => {
      const kat = detectSchoolCategoryFromName(s.namaSekolah);
      imported.push({
        id: `imp_sch_${idx}_${Date.now()}`,
        nama: s.namaSekolah,
        tipeUnit: "sekolah",
        kategori: kat,
        porsiBesar: Number(s.porsiBesar) || 0,
        porsiKecil: Number(s.porsiKecil) || 0,
        alergiBesar: kat === "tk_paud_lb" ? 0 : Number(s.alergi) || 0,
        alergiKecil: kat === "tk_paud_lb" ? Number(s.alergi) || 0 : 0,
        sampelBesar: 0,
        sampelKecil: 0,
      });
    });
    tigaBPM.forEach((t, idx) => {
      const bumil = Number(t.bumil) || 0;
      const busui = Number(t.busui) || 0;
      const balita = (Number(t.balita) || 0) + (Number(t.mpAsi) || 0);
      imported.push({
        id: `imp_3b_${idx}_${Date.now()}`,
        nama: t.namaDesa,
        tipeUnit: "tiga_b",
        kategori: "posyandu_3b",
        balitaTargetId: "anak_balita",
        bumil,
        busui,
        porsiBesar: bumil + busui,
        porsiKecil: balita,
        alergiBesar: 0,
        alergiKecil: Number(t.alergi) || 0,
        sampelBesar: 0,
        sampelKecil: 0,
      });
    });
    if (imported.length === 0) {
      triggerAlert("info", "Belum ada data sekolah / 3B tersimpan. Silakan input langsung melalui panel di atas.");
      return;
    }
    const nextSasaran = recalculateSasaranFromUraian(imported);
    commitActiveDayUpdate(nextSasaran, imported);
    triggerAlert("success", `Berhasil memuat ${imported.length} unit Sekolah & 3B ke Tabel 1 dan merekap ke Tabel 2.`);
  };

  const handleForceSyncTable1ToTable2 = () => {
    if (!ensureUnlocked()) return;
    if (activeUraian.length === 0) {
      triggerAlert("info", "Tabel 1 (Uraian Kelompok Sasaran) masih kosong.");
      return;
    }
    const nextSasaran = recalculateSasaranFromUraian(activeUraian);
    commitActiveDayUpdate(nextSasaran, activeUraian);
    triggerAlert("success", "Tabel 2 (Rekapitulasi Keseluruhan) berhasil disinkronkan 100% dari Tabel 1.");
  };

  // Sync Tabel 1 row(s) when Sampel, Tenaga Pendidikan (Guru), or Pendidik is updated directly from Tabel 2 or Quick Bar
  const syncSpecialCategoryFromTarget = (
    targetId: "tenaga_kependidikan" | "pendidik" | "sampel",
    nextValues: Partial<Pick<KelompokSasaranPM, "porsiBesar" | "porsiKecil" | "alergiBesar" | "alergiKecil">>
  ) => {
    if (!ensureUnlocked()) return;
    const currentRow = activeSasaran.find((s) => s.id === targetId);
    const merged = {
      porsiBesar: nextValues.porsiBesar ?? (Number(currentRow?.porsiBesar) || 0),
      porsiKecil: nextValues.porsiKecil ?? (Number(currentRow?.porsiKecil) || 0),
      alergiBesar: nextValues.alergiBesar ?? (Number(currentRow?.alergiBesar) || 0),
      alergiKecil: nextValues.alergiKecil ?? (Number(currentRow?.alergiKecil) || 0),
    };

    let nextUraian = [...activeUraian];

    if (targetId === "sampel") {
      // Sum samples already tagged on school / 3B / tenaga rows
      let taggedBesar = 0;
      let taggedKecil = 0;
      nextUraian.forEach((u) => {
        if (u.kategori !== "sampel") {
          taggedBesar += Math.max(0, Number(u.sampelBesar) || 0);
          taggedKecil += Math.max(0, Number(u.sampelKecil) || 0);
        }
      });

      const remBesar = Math.max(0, merged.porsiBesar - taggedBesar);
      const remKecil = Math.max(0, merged.porsiKecil - taggedKecil);

      // If target is lower than sum of tagged samples on unit rows, clear tagged samples and put exact total on Sampel row
      let clearTagsBesar = merged.porsiBesar < taggedBesar;
      let clearTagsKecil = merged.porsiKecil < taggedKecil;
      if (clearTagsBesar || clearTagsKecil) {
        nextUraian = nextUraian.map((u) =>
          u.kategori === "sampel"
            ? u
            : {
                ...u,
                sampelBesar: clearTagsBesar ? 0 : u.sampelBesar,
                sampelKecil: clearTagsKecil ? 0 : u.sampelKecil,
              }
        );
      }

      const finalSampelBesar = clearTagsBesar ? merged.porsiBesar : remBesar;
      const finalSampelKecil = clearTagsKecil ? merged.porsiKecil : remKecil;
      const sampelIdx = nextUraian.findIndex((u) => u.kategori === "sampel");

      if (sampelIdx >= 0) {
        nextUraian = nextUraian.map((u, idx) =>
          idx === sampelIdx
            ? {
                ...u,
                porsiBesar: 0,
                porsiKecil: 0,
                alergiBesar: merged.alergiBesar,
                alergiKecil: merged.alergiKecil,
                sampelBesar: finalSampelBesar,
                sampelKecil: finalSampelKecil,
              }
            : u
        );
      } else if (finalSampelBesar + finalSampelKecil + merged.alergiBesar + merged.alergiKecil > 0) {
        nextUraian.push({
          id: `uraian_sampel_${Date.now()}`,
          nama: "Sampel Makanan",
          tipeUnit: "sampel",
          kategori: "sampel",
          porsiBesar: 0,
          porsiKecil: 0,
          alergiBesar: merged.alergiBesar,
          alergiKecil: merged.alergiKecil,
          sampelBesar: finalSampelBesar,
          sampelKecil: finalSampelKecil,
        });
      }
    } else {
      const targetKat = targetId === "pendidik" ? "pendidik" : "tenaga_kependidikan";
      const defaultLabel = targetId === "pendidik" ? "Pendidik" : "Tenaga Pendidikan";
      const firstIdx = nextUraian.findIndex((u) => u.kategori === targetKat);

      if (firstIdx >= 0) {
        let otherPB = 0;
        let otherPK = 0;
        let otherAB = 0;
        let otherAK = 0;
        nextUraian.forEach((u, idx) => {
          if (idx !== firstIdx && u.kategori === targetKat) {
            otherPB += Math.max(0, Number(u.porsiBesar) || 0);
            otherPK += Math.max(0, Number(u.porsiKecil) || 0);
            otherAB += Math.max(0, Number(u.alergiBesar) || 0);
            otherAK += Math.max(0, Number(u.alergiKecil) || 0);
          }
        });
        // Update primary row so total matches exact value
        nextUraian = nextUraian.map((u, idx) => {
          if (idx === firstIdx) {
            return {
              ...u,
              porsiBesar: Math.max(0, merged.porsiBesar - otherPB),
              porsiKecil: Math.max(0, merged.porsiKecil - otherPK),
              alergiBesar: Math.max(0, merged.alergiBesar - otherAB),
              alergiKecil: Math.max(0, merged.alergiKecil - otherAK),
            };
          }
          if (u.kategori === targetKat) {
            return {
              ...u,
              porsiBesar: merged.porsiBesar < otherPB ? 0 : u.porsiBesar,
              porsiKecil: merged.porsiKecil < otherPK ? 0 : u.porsiKecil,
              alergiBesar: merged.alergiBesar < otherAB ? 0 : u.alergiBesar,
              alergiKecil: merged.alergiKecil < otherAK ? 0 : u.alergiKecil,
            };
          }
          return u;
        });
      } else if (
        merged.porsiBesar + merged.porsiKecil + merged.alergiBesar + merged.alergiKecil > 0
      ) {
        nextUraian.push({
          id: `uraian_${targetKat}_${Date.now()}`,
          nama: defaultLabel,
          tipeUnit: "tenaga",
          kategori: targetKat,
          porsiBesar: merged.porsiBesar,
          porsiKecil: merged.porsiKecil,
          alergiBesar: merged.alergiBesar,
          alergiKecil: merged.alergiKecil,
          sampelBesar: 0,
          sampelKecil: 0,
        });
      }
    }

    const updatedSasaran = activeSasaran.map((s) =>
      s.id === targetId ? { ...s, ...merged } : s
    );
    commitActiveDayUpdate(updatedSasaran, nextUraian);
  };

  // Direct inline edit on Tabel 2 (Rekapitulasi Keseluruhan) with non-negative guard
  const handleCellChangeTable2 = (
    id: string,
    field: "porsiKecil" | "porsiBesar" | "alergiKecil" | "alergiBesar",
    rawValue: string
  ) => {
    if (!ensureUnlocked()) return;
    if (isRawNegativeInput(rawValue)) {
      triggerInlineCellError(
        `t2-${id}-${field}`,
        "tabel2",
        "Nilai jumlah porsi tidak boleh negatif (minimal 0)."
      );
      return;
    }
    const cleanVal = Math.max(0, parseInt(rawValue, 10) || 0);
    if (id === "tenaga_kependidikan" || id === "pendidik" || id === "sampel") {
      syncSpecialCategoryFromTarget(id, { [field]: cleanVal });
      return;
    }
    const updatedSasaran = activeSasaran.map((s) =>
      s.id === id ? { ...s, [field]: cleanVal } : s
    );
    commitActiveDayUpdate(updatedSasaran, activeUraian);
  };

  // Salin Tabel 1 dari hari aktif ke clipboard (diperbolehkan meski hari sumber terkunci agar mudah salin dari Hari 1)
  const handleCopyTabel1 = () => {
    if (activeUraian.length === 0 && totalPM === 0) {
      triggerAlert(
        "info",
        `Tabel 1 pada Hari Ke-${selectedDay} masih kosong, belum ada data yang dapat disalin.`
      );
      return;
    }
    const clonedUraian = activeUraian.map((u) => ({ ...u }));
    const syncedSasaran =
      clonedUraian.length > 0
        ? recalculateSasaranFromUraian(clonedUraian)
        : activeSasaran.map((s) => ({ ...s }));
    const payload: PmTabel1Clipboard = {
      sourceDay: selectedDay,
      sourceDateLabel: formattedActiveDateBanner,
      uraian: clonedUraian,
      sasaran: syncedSasaran,
      totalUnits: clonedUraian.length,
      totalPorsi: totalPM,
    };
    setCopiedTabel1(payload);
    triggerAlert(
      "success",
      `Tabel 1 Hari Ke-${selectedDay} (${clonedUraian.length} unit · ${totalPM.toLocaleString("id-ID")} porsi) tersalin! Pilih hari tujuan lalu klik "Tempel PM".`
    );
  };

  // Tempel PM (Tabel 1 + otomatis rekap Tabel 2) ke lembar kerja hari aktif yang terbuka
  const handlePastePM = () => {
    if (!ensureUnlocked()) return;
    if (!copiedTabel1) {
      triggerAlert(
        "info",
        'Belum ada data Tabel 1 yang disalin. Klik "Salin Tabel 1" pada Hari Ke-1 (atau hari sumber) terlebih dahulu.'
      );
      return;
    }
    const now = Date.now();
    const pastedUraian: UraianSasaranPM[] = copiedTabel1.uraian.map((u, idx) => ({
      ...u,
      id: `uraian_paste_${selectedDay}_${idx}_${now}_${Math.random().toString(36).slice(2, 6)}`,
    }));
    const nextSasaran =
      pastedUraian.length > 0
        ? recalculateSasaranFromUraian(pastedUraian)
        : normalizeSasaranList(copiedTabel1.sasaran).map((s) => ({ ...s }));
    commitActiveDayUpdate(nextSasaran, pastedUraian);
    triggerAlert(
      "success",
      `Berhasil menempel ${pastedUraian.length} unit Tabel 1 & Rekap Tabel 2 dari Hari Ke-${copiedTabel1.sourceDay} ke Hari Ke-${selectedDay}!`
    );
  };

  // Salin & Tempel langsung dari hari terisi mana pun ke hari aktif (1 klik)
  const handleCopyDirectlyFromDay = (sourceDayNum: number) => {
    if (!ensureUnlocked()) return;
    if (!sourceDayNum || sourceDayNum === selectedDay) return;
    const sourceDay = harianPM.find((h) => h.hariKe === sourceDayNum);
    if (!sourceDay) {
      triggerAlert("info", `Data Hari Ke-${sourceDayNum} belum tersedia.`);
      return;
    }
    const sourceUraian = Array.isArray(sourceDay.uraian) ? sourceDay.uraian : [];
    const now = Date.now();
    const pastedUraian: UraianSasaranPM[] = sourceUraian.map((u, idx) => ({
      ...u,
      id: `uraian_paste_${selectedDay}_${idx}_${now}_${Math.random().toString(36).slice(2, 6)}`,
    }));
    const nextSasaran =
      pastedUraian.length > 0
        ? recalculateSasaranFromUraian(pastedUraian)
        : normalizeSasaranList(sourceDay.sasaran).map((s) => ({ ...s }));
    commitActiveDayUpdate(nextSasaran, pastedUraian);
    triggerAlert(
      "success",
      `Berhasil menyalin Tabel 1 (${pastedUraian.length} unit) & Rekap Tabel 2 dari Hari Ke-${sourceDayNum} ke Hari Ke-${selectedDay}!`
    );
  };

  const handleClearClipboard = () => {
    setCopiedTabel1(null);
  };

  // Preview rows parsed from Excel paste box
  const excelPastePreview = useMemo(() => {
    if (!excelPasteDraft.trim()) return [];
    return parseExcelMatrixToUraianRows(
      parseExcelClipboardMatrix(excelPasteDraft),
      showSampelColInTable1
    );
  }, [excelPasteDraft, showSampelColInTable1]);

  const applyParsedExcelRows = (
    parsedRows: UraianSasaranPM[],
    applyMode: "replace" | "append",
    startRowIndex?: number
  ) => {
    if (!ensureUnlocked()) return;
    if (parsedRows.length === 0) {
      triggerAlert(
        "error",
        "Tidak ada baris valid yang terbaca. Pastikan Anda sudah Copy (Ctrl+C) sel/tabel dari Excel sebelum menempel."
      );
      return;
    }

    let nextUraian: UraianSasaranPM[];
    if (applyMode === "replace") {
      nextUraian = parsedRows;
    } else if (startRowIndex !== undefined && startRowIndex >= 0) {
      nextUraian = [...activeUraian.slice(0, startRowIndex), ...parsedRows];
    } else {
      nextUraian = [...activeUraian, ...parsedRows];
    }

    const nextSasaran = recalculateSasaranFromUraian(nextUraian);
    commitActiveDayUpdate(nextSasaran, nextUraian);
    setShowExcelPastePanel(false);
    setExcelPasteDraft("");
    const totalPastedPorsi = parsedRows.reduce(
      (sum, r) =>
        sum +
        (Number(r.porsiBesar) || 0) +
        (Number(r.porsiKecil) || 0) +
        (Number(r.alergiBesar) || 0) +
        (Number(r.alergiKecil) || 0) +
        (Number(r.sampelBesar) || 0) +
        (Number(r.sampelKecil) || 0),
      0
    );
    triggerAlert(
      "success",
      `Berhasil menempel ${parsedRows.length} baris dari Excel (${totalPastedPorsi.toLocaleString("id-ID")} porsi) ke Tabel 1 & otomatis menyinkronkan Tabel 2!`
    );
  };

  const handleOpenExcelPastePanel = async () => {
    if (!ensureUnlocked()) return;
    const nextOpen = !showExcelPastePanel;
    setShowExcelPastePanel(nextOpen);
    if (nextOpen && navigator.clipboard?.readText) {
      try {
        const clipText = await navigator.clipboard.readText();
        if (clipText && (clipText.includes("\t") || clipText.includes("\n"))) {
          setExcelPasteDraft(clipText);
        }
      } catch {
        // User can simply press Ctrl+V directly inside the paste box
      }
    }
  };

  const handleDirectClipboardRead = async () => {
    if (!ensureUnlocked()) return;
    if (!navigator.clipboard?.readText) {
      triggerAlert("info", "Silakan klik kotak di bawah lalu tekan Ctrl+V dari Excel.");
      return;
    }
    try {
      const clipText = await navigator.clipboard.readText();
      if (!clipText || !clipText.trim()) {
        triggerAlert("info", "Clipboard masih kosong. Copy tabel di Excel (Ctrl+C) terlebih dahulu.");
        return;
      }
      setExcelPasteDraft(clipText);
    } catch {
      triggerAlert("info", "Browser meminta tempel manual: klik kotak di bawah lalu tekan Ctrl+V.");
    }
  };

  type Tabel1EditableField =
    | "nama"
    | "porsiBesar"
    | "porsiKecil"
    | "alergiBesar"
    | "alergiKecil"
    | "sampelBesar"
    | "sampelKecil";

  const handleTable1Paste = (
    e: React.ClipboardEvent,
    startRowIdx: number | null,
    startField?: Tabel1EditableField
  ) => {
    const text = e.clipboardData?.getData("text/plain") || "";
    if (!text.trim()) return;

    const isMultiCellPaste = text.includes("\t") || text.includes("\n") || text.includes("\r");
    if (!isMultiCellPaste && startRowIdx !== null) {
      // Allow normal browser paste when pasting a single word/number into a single cell
      return;
    }

    e.preventDefault();
    e.stopPropagation();
    if (!ensureUnlocked()) return;

    const matrix = parseExcelClipboardMatrix(text);
    if (matrix.length === 0) return;

    const looksLikeFullTable =
      startRowIdx === null ||
      (startField === "nama" && matrix.some((r) => r.length >= 2)) ||
      matrix.some(
        (r) =>
          r.length >= 3 &&
          /^\d+\.?$/.test((r[0] || "").trim()) &&
          (r[1] || "").trim() !== "" &&
          !isExcelNumericCell(r[1])
      );

    if (looksLikeFullTable) {
      const parsedRows = parseExcelMatrixToUraianRows(matrix, showSampelColInTable1);
      if (parsedRows.length === 0) {
        triggerAlert(
          "error",
          "Format baris Excel tidak dikenali. Klik tombol 'Tempel dari Excel' untuk meninjau hasil tempelan."
        );
        return;
      }
      const isEffectivelyEmpty =
        activeUraian.length === 0 || activeUraian.every((r) => !(r.nama || "").trim());
      if (isEffectivelyEmpty) {
        applyParsedExcelRows(parsedRows, "replace");
      } else if (startRowIdx !== null) {
        applyParsedExcelRows(parsedRows, "append", startRowIdx);
      } else {
        applyParsedExcelRows(parsedRows, "append");
      }
      return;
    }

    // Rectangular cell-grid paste starting from (startRowIdx, startField)
    const fieldsOrder: Tabel1EditableField[] = showSampelColInTable1
      ? ["nama", "porsiBesar", "porsiKecil", "alergiBesar", "alergiKecil", "sampelBesar", "sampelKecil"]
      : ["nama", "porsiBesar", "porsiKecil", "alergiBesar", "alergiKecil"];

    const startColIdx = Math.max(0, fieldsOrder.indexOf(startField || "nama"));
    const nextUraian: UraianSasaranPM[] = activeUraian.map((u) => ({ ...u }));
    const now = Date.now();
    let updatedCount = 0;

    matrix.forEach((rawRow, rOffset) => {
      if (isExcelHeaderOrSummaryRow(rawRow)) return;
      const targetRowIdx = (startRowIdx ?? 0) + rOffset;
      while (nextUraian.length <= targetRowIdx) {
        nextUraian.push({
          id: `xls_grid_${nextUraian.length}_${now}_${Math.random().toString(36).slice(2, 6)}`,
          nama: "",
          tipeUnit: "sekolah",
          kategori: "sd_mi_slb",
          porsiBesar: 0,
          porsiKecil: 0,
          alergiBesar: 0,
          alergiKecil: 0,
          sampelBesar: 0,
          sampelKecil: 0,
        });
      }

      const row = { ...nextUraian[targetRowIdx] };
      rawRow.forEach((cellVal, cOffset) => {
        const targetField = fieldsOrder[startColIdx + cOffset];
        if (!targetField) return;
        if (targetField === "nama") {
          const cleanNama = cellVal.trim();
          const wasBlank = !(row.nama || "").trim();
          row.nama = cleanNama;
          if (wasBlank && cleanNama) {
            const detected = detectUnitAndCategoryFromExcel(cleanNama);
            row.tipeUnit = detected.tipeUnit;
            row.kategori = detected.kategori;
            if (detected.tipeUnit === "tiga_b") row.balitaTargetId = "anak_balita";
          }
        } else {
          const numVal = parseExcelPortionNumber(cellVal);
          if (targetField === "porsiBesar" && row.kategori === "posyandu_3b") {
            const prevBusui = Math.max(0, Number(row.busui) || 0);
            const nextBusui = Math.min(prevBusui, numVal);
            row.porsiBesar = numVal;
            row.bumil = Math.max(0, numVal - nextBusui);
            row.busui = nextBusui;
          } else {
            row[targetField] = numVal;
          }
        }
      });

      nextUraian[targetRowIdx] = row;
      updatedCount++;
    });

    if (updatedCount > 0) {
      const nextSasaran = recalculateSasaranFromUraian(nextUraian);
      commitActiveDayUpdate(nextSasaran, nextUraian);
      triggerAlert(
        "success",
        `Berhasil menempel ${updatedCount} baris data sel dari Excel ke Tabel 1 & menyinkronkan Tabel 2!`
      );
    }
  };

  // Export 2-Sheet Excel (Tabel 1 Uraian + Tabel 2 Rekapitulasi persis format Tabel 2)
  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();

    const uraianExport = activeUraian.map((u, idx) => ({
      No: idx + 1,
      "Kelompok Sasaran": u.nama,
      Kategori: KATEGORI_BADGE_MAP[u.kategori]?.label || u.kategori,
      "Porsi Besar": u.porsiBesar,
      "Porsi Kecil": u.porsiKecil,
      "Diet/Alergi Porsi Besar": u.alergiBesar,
      "Diet/Alergi Porsi Kecil": u.alergiKecil,
      "Sampel Porsi Besar": u.sampelBesar,
      "Sampel Porsi Kecil": u.sampelKecil,
      "Ibu Hamil (3B)": u.bumil ?? "",
      "Ibu Menyusui (3B)": u.busui ?? "",
      "Total Penerima Manfaat":
        (Number(u.porsiBesar) || 0) +
        (Number(u.porsiKecil) || 0) +
        (Number(u.alergiBesar) || 0) +
        (Number(u.alergiKecil) || 0) +
        (Number(u.sampelBesar) || 0) +
        (Number(u.sampelKecil) || 0),
    }));

    if (uraianExport.length > 0) {
      const ws1 = XLSX.utils.json_to_sheet(uraianExport);
      XLSX.utils.book_append_sheet(wb, ws1, `Tabel 1 Uraian H-${selectedDay}`);
    }

    const ws2AoA: Array<Array<string | number>> = [
      [formattedActiveDateBanner, "", "", "", "", "", ""],
      ["DATA PENERIMA KELOMPOK SASARAN", "", "JUMLAH PENERIMA MANFAAT", "", "", "", "TOTAL PENERIMA MANFAAT"],
      ["No.", "Kelompok Sasaran", "Tanpa Alergi", "", "Diet/Alergi", "", ""],
      ["", "", "Porsi Besar", "Porsi Kecil", "Porsi Besar", "Porsi Kecil", ""],
      ...activeSasaran.map((s, idx) => {
        const pb = Number(s.porsiBesar) || 0;
        const pk = Number(s.porsiKecil) || 0;
        const ab = Number(s.alergiBesar) || 0;
        const ak = Number(s.alergiKecil) || 0;
        const tot = pb + pk + ab + ak;
        return [
          idx + 1,
          s.label,
          pb > 0 ? pb : "",
          pk > 0 ? pk : "",
          ab > 0 ? ab : "",
          ak > 0 ? ak : "",
          tot > 0 ? tot : "",
        ];
      }),
      [
        "Sub. Total",
        "",
        totalPorsiBesar,
        totalPorsiKecil,
        totalAlergiBesar,
        totalAlergiKecil,
        totalPM,
      ],
    ];

    const ws2 = XLSX.utils.aoa_to_sheet(ws2AoA);
    ws2["!merges"] = [
      { s: { r: 0, c: 0 }, e: { r: 0, c: 6 } },
      { s: { r: 1, c: 0 }, e: { r: 1, c: 1 } },
      { s: { r: 1, c: 2 }, e: { r: 1, c: 5 } },
      { s: { r: 1, c: 6 }, e: { r: 3, c: 6 } },
      { s: { r: 2, c: 0 }, e: { r: 3, c: 0 } },
      { s: { r: 2, c: 1 }, e: { r: 3, c: 1 } },
      { s: { r: 2, c: 2 }, e: { r: 2, c: 3 } },
      { s: { r: 2, c: 4 }, e: { r: 2, c: 5 } },
      { s: { r: 4 + activeSasaran.length, c: 0 }, e: { r: 4 + activeSasaran.length, c: 1 } },
    ];
    ws2["!cols"] = [
      { wch: 6 },
      { wch: 32 },
      { wch: 14 },
      { wch: 14 },
      { wch: 14 },
      { wch: 14 },
      { wch: 22 },
    ];
    XLSX.utils.book_append_sheet(wb, ws2, `Tabel 2 Rekap H-${selectedDay}`);

    XLSX.writeFile(wb, `Penerima_Manfaat_Hari_${selectedDay}.xlsx`);
    triggerAlert("success", "File Excel 2 Tabel Penerima Manfaat (termasuk Sampel & Guru) berhasil diunduh.");
  };

  const handleExportWord = async (pSize: WordPaperSize, orient: WordOrientation) => {
    setPaperSize?.(pSize);
    return await generatePenerimaManfaatDocxBlob({
      selectedDay,
      dateLabel: formattedActiveDateBanner,
      totalDays: effectiveTotalDays,
      uraianList: activeUraian,
      showSampelColInTable1,
      uraianTotals,
      sasaranList: activeSasaran,
      totals: {
        porsiBesar: totalPorsiBesar,
        porsiKecil: totalPorsiKecil,
        alergiBesar: totalAlergiBesar,
        alergiKecil: totalAlergiKecil,
        totalPM,
        rabPorsiBesar,
        rabPorsiKecil,
        rabAlergiBesar,
        rabAlergiKecil,
        totalRABHarian,
        rabSampel: dailyBreakdown.rabSampel,
      },
      hargaBesar: settings.porsiBesarHarga,
      hargaKecil: settings.porsiKecilHarga,
      profile,
      kopLines: [kopLine1, kopLine2, kopLine3, kopLine4],
      leftLogo,
      rightLogo,
      kopConfig,
      paperSize: pSize,
      orientation: orient,
    });
  };


  // Dynamic labels list for bottom classification settings
  const porsiKecilLabels = activeSasaran
    .filter((s) => settings.porsiKecilSasaranIds.includes(s.id))
    .map((s) => s.label)
    .join(", ");

  const porsiBesarLabels = activeSasaran
    .filter((s) => settings.porsiBesarSasaranIds.includes(s.id))
    .map((s) => s.label)
    .join(", ");


  // Helper to show blank on 0 in numeric inputs (matching Gambar 1 & Gambar 2 clean look)
  const numInputVal = (val: number) => (val > 0 ? String(val) : "");

  const previewBesar3B = formValidation.fields.bumil.value + formValidation.fields.busui.value;

  const handleSavePmClick = async () => {
    setIsSavingPM(true);
    try {
      let ok: boolean | void = true;
      if (onSavePM) {
        ok = await onSavePM();
      }
      if (ok === false) {
        triggerAlert("error", NOTIF_MESSAGES.GENERAL_SAVE_ERROR);
      } else {
        setPmSavedDone(true);
        triggerAlert("success", NOTIF_MESSAGES.OPERATIONAL_SUCCESS);
      }
    } catch {
      triggerAlert("error", NOTIF_MESSAGES.GENERAL_SAVE_ERROR);
    } finally {
      setIsSavingPM(false);
    }
  };

  return (
    <div id="penerima-manfaat-container" className="space-y-4 sm:space-y-6 font-sans">
      {/* Guided Onboarding Step 2 Banner */}
      {isOnboardingStep && !pmSavedDone && (
        <div
          id="pm-onboarding-banner"
          className="bg-gradient-to-r from-emerald-700 via-teal-700 to-cyan-700 rounded-xl sm:rounded-2xl p-3.5 sm:p-5 text-white shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3 sm:gap-4 no-print"
        >
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-wider text-emerald-100">
              <span>Langkah 2 dari 2 · Update Data Penerima Manfaat (PM)</span>
              <span>·</span>
              <span>Profil SPPG Tersimpan</span>
            </div>
            <h2 className="text-lg font-extrabold tracking-tight">
              Sesuaikan Jumlah Penerima Manfaat Anda, Lalu Klik Simpan
            </h2>
            <p className="text-xs text-emerald-100 leading-relaxed max-w-2xl">
              Silakan tambahkan atau sesuaikan data Sekolah, 3B (Desa/Posyandu), Porsi Besar/Kecil, Alergi, maupun Sampel pada hari perencanaan di bawah ini. Jika sudah sesuai, klik tombol <strong>Simpan Data PM</strong>.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              id="btn-onboarding-save-pm-top"
              disabled={isSavingPM}
              onClick={handleSavePmClick}
              className="px-5 py-2.5 rounded-xl bg-amber-300 hover:bg-amber-200 text-slate-950 text-xs font-extrabold flex items-center gap-2 transition cursor-pointer whitespace-nowrap shadow-sm"
            >
              <Save className="w-4 h-4" />
              <span>{isSavingPM ? "Menyimpan..." : "Simpan Data PM & Selesai"}</span>
            </button>
          </div>
        </div>
      )}

      {pmSavedDone && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print">
          <div className="flex items-center gap-2.5 text-emerald-900 text-xs font-semibold">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            <span>
              Pengaturan awal Profil SPPG &amp; Data Penerima Manfaat sudah tersimpan. Anda dapat melanjutkan ke Master Menu atau melihat Dashboard.
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onGoToMasterMenu && (
              <button
                type="button"
                onClick={onGoToMasterMenu}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition"
              >
                <span>Lanjut ke Master Menu</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
            {onGoToDashboard && (
              <button
                type="button"
                onClick={onGoToDashboard}
                className="px-3.5 py-2 rounded-xl bg-white border border-emerald-300 hover:bg-emerald-100 text-emerald-900 text-xs font-bold cursor-pointer transition"
              >
                Buka Dashboard
              </button>
            )}
          </div>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 no-print">
        <div>
          <h2 className="text-xl font-bold text-slate-800 tracking-tight flex items-center gap-2">
            <Users className="w-5 h-5 text-indigo-600" />
            Penerima Manfaat ({effectiveTotalDays} Hari Perencanaan)
            {isLocked && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                <Lock className="w-3 h-3" />
                Terkunci
              </span>
            )}
          </h2>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            id="btn-save-pm-header"
            disabled={isSavingPM || isLocked}
            onClick={handleSavePmClick}
            className={`px-4 py-2.5 rounded-xl text-xs font-extrabold flex items-center gap-2 transition cursor-pointer whitespace-nowrap shadow-xs disabled:opacity-50 disabled:cursor-not-allowed ${
              isOnboardingStep && !pmSavedDone
                ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                : "bg-indigo-600 hover:bg-indigo-700 text-white"
            }`}
          >
            <Save className="w-4 h-4" />
            <span>
              {isSavingPM
                ? "Menyimpan..."
                : isOnboardingStep && !pmSavedDone
                  ? "Simpan Data PM & Selesai"
                  : "Simpan Data PM"}
            </span>
          </button>
        </div>
      </div>

      {/* Alert Toast Banner */}
      {alertMsg && (
        <div
          className={`p-3.5 rounded-xl flex items-center justify-between gap-2 text-sm transition-all duration-200 shadow-xs border no-print ${
            alertMsg.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : alertMsg.type === "info"
              ? "bg-blue-50 border-blue-200 text-blue-800"
              : "bg-rose-50 border-rose-200 text-rose-800"
          }`}
        >
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-current shrink-0" />
            <span className="font-medium">{alertMsg.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setAlertMsg(null)}
            className="p-1 rounded-lg hover:bg-black/5 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Active Clipboard Banner for Salin Tabel 1 -> Tempel PM */}
      {copiedTabel1 && (
        <div
          id="pm-clipboard-banner"
          className="p-3.5 rounded-2xl bg-indigo-50 border border-indigo-200 text-indigo-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs no-print"
        >
          <div className="flex items-start gap-2.5 text-xs">
            <Clipboard className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-extrabold text-indigo-950">
                Clipboard PM Aktif: Tabel 1 Hari Ke-{copiedTabel1.sourceDay} ({copiedTabel1.sourceDateLabel})
              </p>
              <p className="text-indigo-800 mt-0.5">
                {copiedTabel1.totalUnits} unit sasaran · {copiedTabel1.totalPorsi.toLocaleString("id-ID")} porsi siap ditempel ke lembar kerja hari berikutnya.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {!isLocked && copiedTabel1.sourceDay !== selectedDay && (
              <button
                type="button"
                onClick={handlePastePM}
                className="px-3.5 py-2 rounded-xl text-xs font-extrabold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5 cursor-pointer transition shadow-xs"
              >
                <ClipboardCheck className="w-3.5 h-3.5" />
                <span>Tempel PM ke Hari Ke-{selectedDay}</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleClearClipboard}
              className="px-3 py-2 rounded-xl text-xs font-semibold bg-white border border-indigo-200 text-indigo-700 hover:bg-indigo-100/60 flex items-center gap-1 cursor-pointer transition"
              title="Hapus clipboard"
            >
              <X className="w-3.5 h-3.5" />
              <span>Hapus Clipboard</span>
            </button>
          </div>
        </div>
      )}

      {/* Uniform Working Day Selector Bar */}
      <UniformWorkingDayPanel
        dates={profile?.periodeDates || []}
        totalDays={effectiveTotalDays}
        selectedDay={selectedDay}
        onSelectDay={setSelectedDay}
        lockedDateKeys={lockedDateKeys}
        filledDayNumbers={filledDayNumbers}
        panelLabel="Penerima Manfaat"
        onToggleDateLock={onToggleDateLock}
        isScheduleLocked={isScheduleLocked}
        lockedMaxDay={lockedMaxDay}
        onActiveDayChange={onActiveDayChange}
        onToggleScheduleLock={onToggleScheduleLock}
        onOpenGlobalScheduleConfig={onOpenGlobalScheduleConfig}
        todayIso={todayIso}
        panelIdPrefix="pm-day"
        saveSync={saveSync}
      />

      {/* Ringkasan Harian (Total PM Harian & Estimasi RAB Harian dengan Tanggal) */}
      <div className="space-y-3 no-print">
        {/* 2 Wide Daily Hero Cards WITH DATE (Total PM Harian & Estimasi RAB Harian) */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
          {/* TOTAL PM HARIAN */}
          <div
            className={`bg-slate-900 p-4 rounded-2xl border text-white space-y-3 shadow-xs transition-colors ${
              dayCapacityStatus.isOver
                ? "border-amber-400 ring-2 ring-amber-400/30"
                : "border-slate-800"
            }`}
          >
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[11px] font-extrabold text-slate-300 uppercase tracking-wider">
                    Total PM Harian (H-{selectedDay})
                  </span>
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-200 bg-slate-800 border border-slate-700 px-2 py-0.5 rounded-lg">
                    <CalendarDays className="w-3 h-3 text-indigo-400" />
                    {formattedActiveDateBanner}
                  </span>
                  {dayCapacityStatus.isOver && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-extrabold text-amber-200 bg-amber-950/80 border border-amber-500/70 px-2 py-0.5 rounded-lg">
                      <AlertTriangle className="w-3 h-3 text-amber-400" />
                      Melebihi Kapasitas (+
                      {(dayCapacityStatus.isSchoolOver
                        ? dayCapacityStatus.excessSchool
                        : dayCapacityStatus.excessCombined
                      ).toLocaleString("id-ID")}
                      )
                    </span>
                  )}
                </div>
                <div className="mt-1.5 flex items-baseline gap-2">
                  <span className="text-3xl font-black text-white tabular-nums tracking-tight">
                    {totalPM.toLocaleString("id-ID")}
                  </span>
                  <span className="text-xs text-slate-300 font-bold">Porsi</span>
                  <span className="text-[11px] text-slate-400 ml-1">
                    ({activeUraian.length} unit di Tabel 1)
                  </span>
                </div>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-2.5 border-t border-slate-800 text-[11px]">
              <div className="bg-slate-800/70 rounded-xl px-2.5 py-1.5">
                <span className="text-[10px] text-emerald-300 font-semibold block">Porsi Besar</span>
                <span className="font-extrabold text-white tabular-nums">
                  {dailyBreakdown.nonSampelBesar.toLocaleString("id-ID")}
                </span>
              </div>
              <div className="bg-slate-800/70 rounded-xl px-2.5 py-1.5">
                <span className="text-[10px] text-orange-300 font-semibold block">Alergi Besar</span>
                <span className="font-extrabold text-white tabular-nums">
                  {dailyBreakdown.nonSampelAlergiBesar.toLocaleString("id-ID")}
                </span>
              </div>
              <div className="bg-slate-800/70 rounded-xl px-2.5 py-1.5">
                <span className="text-[10px] text-sky-300 font-semibold block">Porsi Kecil</span>
                <span className="font-extrabold text-white tabular-nums">
                  {dailyBreakdown.nonSampelKecil.toLocaleString("id-ID")}
                </span>
              </div>
              <div className="bg-slate-800/70 rounded-xl px-2.5 py-1.5">
                <span className="text-[10px] text-amber-300 font-semibold block">Alergi Kecil</span>
                <span className="font-extrabold text-white tabular-nums">
                  {dailyBreakdown.nonSampelAlergiKecil.toLocaleString("id-ID")}
                </span>
              </div>
              <div className="bg-slate-800/70 rounded-xl px-2.5 py-1.5 col-span-2 sm:col-span-1">
                <span className="text-[10px] text-blue-300 font-semibold block">Sampel</span>
                <span className="font-extrabold text-white tabular-nums">
                  {totalSampel.toLocaleString("id-ID")}{" "}
                  <span className="text-[9px] font-normal text-slate-300">
                    (B:{sampelPorsiBesar}/K:{sampelPorsiKecil})
                  </span>
                </span>
              </div>
            </div>
          </div>

          {/* ESTIMASI RAB HARIAN */}
          <div className="bg-gradient-to-br from-emerald-700 to-teal-800 p-4 rounded-2xl border border-emerald-600 text-white space-y-3 shadow-xs">
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[11px] font-extrabold text-emerald-100 uppercase tracking-wider">
                    Estimasi RAB Harian (H-{selectedDay})
                  </span>
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-white bg-emerald-900/50 border border-emerald-500/50 px-2 py-0.5 rounded-lg">
                    <CalendarDays className="w-3 h-3 text-emerald-200" />
                    {formattedActiveDateBanner}
                  </span>
                </div>
                <div className="mt-1.5 flex items-baseline gap-2 flex-wrap">
                  <span className="text-3xl font-black font-mono text-white tracking-tight">
                    {formatIDR(totalRABHarian)}
                  </span>
                  <span className="text-[11px] text-emerald-100/90 font-medium">
                    (Besar {formatIDR(settings.porsiBesarHarga)} · Kecil {formatIDR(settings.porsiKecilHarga)})
                  </span>
                </div>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-2.5 border-t border-emerald-600/60 text-[11px]">
              <div className="bg-emerald-950/35 rounded-xl px-2.5 py-1.5">
                <span className="text-[10px] text-emerald-200 font-semibold block">Porsi Besar</span>
                <span className="font-extrabold font-mono text-white block truncate">
                  {formatIDR(dailyBreakdown.rabNonSampelBesar)}
                </span>
              </div>
              <div className="bg-emerald-950/35 rounded-xl px-2.5 py-1.5">
                <span className="text-[10px] text-amber-200 font-semibold block">Alergi Besar</span>
                <span className="font-extrabold font-mono text-white block truncate">
                  {formatIDR(dailyBreakdown.rabNonSampelAlergiBesar)}
                </span>
              </div>
              <div className="bg-emerald-950/35 rounded-xl px-2.5 py-1.5">
                <span className="text-[10px] text-sky-200 font-semibold block">Porsi Kecil</span>
                <span className="font-extrabold font-mono text-white block truncate">
                  {formatIDR(dailyBreakdown.rabNonSampelKecil)}
                </span>
              </div>
              <div className="bg-emerald-950/35 rounded-xl px-2.5 py-1.5">
                <span className="text-[10px] text-orange-200 font-semibold block">Alergi Kecil</span>
                <span className="font-extrabold font-mono text-white block truncate">
                  {formatIDR(dailyBreakdown.rabNonSampelAlergiKecil)}
                </span>
              </div>
              <div className="bg-emerald-950/35 rounded-xl px-2.5 py-1.5 col-span-2 sm:col-span-1">
                <span className="text-[10px] text-blue-200 font-semibold block">Sampel</span>
                <span className="font-extrabold font-mono text-white block truncate">
                  {formatIDR(dailyBreakdown.rabSampel)}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* PANEL INPUT KHUSUS: SEKOLAH, 3B (DESA/POSYANDU), TENAGA PENDIDIKAN, & SAMPEL */}
      <fieldset disabled={isLocked} className={`bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden no-print ${isLocked ? "opacity-80" : ""}`}>
        <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Plus className="w-4 h-4 text-emerald-600" />
              {editingRowId
                ? "Edit Data Kelompok Sasaran (Tabel 1)"
                : "Panel Input Khusus Kelompok Sasaran (Sekolah, 3B Desa/Posyandu & Sampel)"}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Setiap unit yang ditambahkan masuk ke <strong>Tabel 1 (Uraian Kelompok Sasaran)</strong> dan otomatis dihitung ke <strong>Tabel 2 (Rekapitulasi Keseluruhan)</strong>.
            </p>
          </div>

          {/* Input Mode Segmented Buttons */}
          <div className="flex flex-wrap items-center gap-1.5 bg-white p-1 rounded-xl border border-slate-200">
            <button
              type="button"
              onClick={() => handleSelectInputMode("sekolah")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                inputMode === "sekolah"
                  ? "bg-emerald-600 text-white shadow-xs"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              <School className="w-3.5 h-3.5" />
              Sekolah
            </button>
            <button
              type="button"
              onClick={() => handleSelectInputMode("tiga_b")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                inputMode === "tiga_b"
                  ? "bg-emerald-600 text-white shadow-xs"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              <Home className="w-3.5 h-3.5" />
              3B (Desa / Posyandu)
            </button>
            <button
              type="button"
              onClick={() => handleSelectInputMode("tenaga")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                inputMode === "tenaga"
                  ? "bg-teal-600 text-white shadow-xs"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              <GraduationCap className="w-3.5 h-3.5" />
              Guru / Tenaga Pendidik
            </button>
            <button
              type="button"
              onClick={() => handleSelectInputMode("sampel")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                inputMode === "sampel"
                  ? "bg-blue-600 text-white shadow-xs"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              <FlaskConical className="w-3.5 h-3.5" />
              Sampel Khusus
            </button>
          </div>
        </div>

        <form noValidate onSubmit={handleSubmitUraianForm} className="p-5 space-y-4">
          {/* Row 1: Unit Name + Category Mapping */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-7">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                {inputMode === "sekolah"
                  ? "Nama Sekolah *"
                  : inputMode === "tiga_b"
                  ? "Nama Desa / Posyandu (3B) *"
                  : inputMode === "tenaga"
                  ? "Nama Unit Guru / Tenaga Pendidik *"
                  : "Keterangan Baris Sampel *"}
              </label>
              <input
                type="text"
                list={inputMode === "sekolah" && sekolahPM.length > 0 ? "registered-schools-datalist" : undefined}
                value={formNama}
                onChange={(e) => {
                  const val = e.target.value;
                  setFormNama(val);
                  if (inputMode === "sekolah" && !editingRowId) {
                    setFormKategori(detectSchoolCategoryFromName(val));
                  }
                }}
                placeholder={
                  inputMode === "sekolah"
                    ? "Contoh: Paud Bersama, SDN 3 Sawerigadi, SMPN 1 Sawerigadi, SMA 1 Sawerigadi"
                    : inputMode === "tiga_b"
                    ? "Contoh: Posyandu Kasih Ibu Desa Marobea, Mawar Ondoke, Kuncup Mekar Lakalamba"
                    : inputMode === "tenaga"
                    ? "Contoh: Tenaga Pendidikan / Guru Sekolah"
                    : "Contoh: Sampel Makanan Harian"
                }
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 font-medium"
              />
              {inputMode === "sekolah" && sekolahPM.length > 0 && (
                <datalist id="registered-schools-datalist">
                  {sekolahPM.map((s) => (
                    <option key={s.id} value={s.namaSekolah} />
                  ))}
                </datalist>
              )}
              {formValidation.matchedSchool && (
                <div
                  className={`mt-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] flex items-center gap-1.5 ${
                    formValidation.perSchoolExceeds
                      ? "bg-amber-50 border-amber-300 text-amber-900 font-bold"
                      : "bg-emerald-50/70 border-emerald-200 text-emerald-800 font-medium"
                  }`}
                >
                  {formValidation.perSchoolExceeds ? (
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  ) : (
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  )}
                  <span>
                    Kapasitas terdaftar <strong>{formValidation.matchedSchool.sekolah.namaSekolah}</strong>:{" "}
                    <strong>{formValidation.matchedSchool.total.toLocaleString("id-ID")} porsi</strong>{" "}
                    (Besar {formValidation.matchedSchool.besar}, Kecil {formValidation.matchedSchool.kecil}, Alergi {formValidation.matchedSchool.alergi})
                    {formValidation.perSchoolExceeds && (
                      <> — input saat ini melebihi +{formValidation.perSchoolExcess.toLocaleString("id-ID")} porsi!</>
                    )}
                  </span>
                </div>
              )}
            </div>

            <div className="md:col-span-5">
              {inputMode === "sekolah" && (
                <>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Jenjang / Kelompok Rekap Tabel 2
                  </label>
                  <select
                    value={formKategori}
                    onChange={(e) => setFormKategori(e.target.value as UraianKategoriPM)}
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 font-semibold text-slate-800"
                  >
                    <option value="tk_paud_lb">PAUD / TK / KB / LB → Siswa TK/PAUD/LB</option>
                    <option value="sd_mi_slb">SD / MI / SLB → Kecil (Kls 1-3) & Besar (Kls 4-6)</option>
                    <option value="smp_mts_smplb">SMP / MTS / SMPLB → Siswa SMP/MTS/SMPLB</option>
                    <option value="sma_smk_ma">SMA / SMK / MK / MA → Siswa SMA/SMK/MA</option>
                  </select>
                </>
              )}

              {inputMode === "tiga_b" && (
                <>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Kategori Balita (untuk Porsi Kecil 3B di Tabel 2)
                  </label>
                  <select
                    value={formBalitaTarget}
                    onChange={(e) =>
                      setFormBalitaTarget(
                        e.target.value as "anak_balita" | "anak_balita_13_59" | "balita_6_11"
                      )
                    }
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 font-semibold text-slate-800"
                  >
                    <option value="anak_balita">Anak Balita (Baris 3)</option>
                    <option value="anak_balita_13_59">Anak Balita Usia 13-59 Bulan (Baris 2)</option>
                    <option value="balita_6_11">Balita 6-11 Bulan / MP-ASI (Baris 1)</option>
                  </select>
                </>
              )}

              {inputMode === "tenaga" && (
                <>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Target Baris Rekap Tabel 2
                  </label>
                  <select
                    value={formKategori}
                    onChange={(e) => {
                      const next = e.target.value as UraianKategoriPM;
                      setFormKategori(next);
                      if (!editingRowId) {
                        setFormNama(next === "pendidik" ? "Pendidik" : "Tenaga Pendidikan");
                      }
                    }}
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 font-semibold text-slate-800"
                  >
                    <option value="tenaga_kependidikan">Tenaga Pendidikan (Baris 10)</option>
                    <option value="pendidik">Pendidik (Baris 9)</option>
                  </select>
                </>
              )}

              {inputMode === "sampel" && (
                <div className="h-full flex items-end">
                  <div className="w-full px-3.5 py-2.5 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-800 font-semibold">
                    Otomatis masuk ke Baris 13 <strong>Sampel</strong> pada Tabel 2 (Rekapitulasi Keseluruhan).
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Row 2: Portion Counts + Allergy Counts */}
          {inputMode !== "sampel" && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {inputMode === "tiga_b" ? (
                <>
                  <div
                    className={`p-3 rounded-xl border space-y-2 transition-colors ${
                      !formValidation.fields.bumil.isValid || !formValidation.fields.busui.isValid
                        ? "bg-rose-50/70 border-rose-300"
                        : formValidation.hasCapacityWarning && previewBesar3B > 0
                        ? "bg-amber-50/70 border-amber-300"
                        : "bg-emerald-50/60 border-emerald-200"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-emerald-900 uppercase">
                        Porsi Besar 3B (Bumil &amp; Busui)
                      </span>
                      <span className="text-[11px] font-black text-emerald-700 tabular-nums">
                        Total: {previewBesar3B}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] font-semibold text-emerald-800 mb-0.5">
                          Ibu Hamil
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={formBumil}
                          onKeyDown={handleFormNumericKeyDown}
                          onChange={(e) => setFormBumil(e.target.value)}
                          placeholder="0"
                          aria-invalid={!formValidation.fields.bumil.isValid}
                          className={`w-full px-2.5 py-1.5 text-sm font-bold font-mono text-center bg-white border rounded-lg focus:outline-none ${
                            !formValidation.fields.bumil.isValid
                              ? "border-rose-500 ring-2 ring-rose-500/20 text-rose-900 bg-rose-50/40"
                              : formValidation.hasCapacityWarning && formValidation.fields.bumil.value > 0
                              ? "border-amber-500 ring-2 ring-amber-400/25"
                              : "border-emerald-300 focus:border-emerald-600"
                          }`}
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-emerald-800 mb-0.5">
                          Ibu Menyusui
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={formBusui}
                          onKeyDown={handleFormNumericKeyDown}
                          onChange={(e) => setFormBusui(e.target.value)}
                          placeholder="0"
                          aria-invalid={!formValidation.fields.busui.isValid}
                          className={`w-full px-2.5 py-1.5 text-sm font-bold font-mono text-center bg-white border rounded-lg focus:outline-none ${
                            !formValidation.fields.busui.isValid
                              ? "border-rose-500 ring-2 ring-rose-500/20 text-rose-900 bg-rose-50/40"
                              : formValidation.hasCapacityWarning && formValidation.fields.busui.value > 0
                              ? "border-amber-500 ring-2 ring-amber-400/25"
                              : "border-emerald-300 focus:border-emerald-600"
                          }`}
                        />
                      </div>
                    </div>
                    {(!formValidation.fields.bumil.isValid || !formValidation.fields.busui.isValid) && (
                      <p className="text-[11px] font-bold text-rose-600 flex items-center gap-1">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        {formValidation.fields.bumil.error || formValidation.fields.busui.error}
                      </p>
                    )}
                  </div>

                  <div
                    className={`p-3 rounded-xl border flex flex-col justify-between transition-colors ${
                      !formValidation.fields.porsiKecil.isValid
                        ? "bg-rose-50/70 border-rose-300"
                        : formValidation.hasCapacityWarning && formValidation.fields.porsiKecil.value > 0
                        ? "bg-amber-50/70 border-amber-300"
                        : "bg-emerald-50/60 border-emerald-200"
                    }`}
                  >
                    <label className="block text-[11px] font-bold text-emerald-900 uppercase mb-1">
                      Jumlah Porsi Kecil (Balita)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={formPorsiKecil}
                      onKeyDown={handleFormNumericKeyDown}
                      onChange={(e) => setFormPorsiKecil(e.target.value)}
                      placeholder="0"
                      aria-invalid={!formValidation.fields.porsiKecil.isValid}
                      className={`w-full px-3 py-2 text-sm font-bold font-mono text-center bg-white border rounded-lg focus:outline-none ${
                        !formValidation.fields.porsiKecil.isValid
                          ? "border-rose-500 ring-2 ring-rose-500/20 text-rose-900 bg-rose-50/40"
                          : formValidation.hasCapacityWarning && formValidation.fields.porsiKecil.value > 0
                          ? "border-amber-500 ring-2 ring-amber-400/25"
                          : "border-emerald-300 focus:border-emerald-600"
                      }`}
                    />
                    {!formValidation.fields.porsiKecil.isValid && (
                      <p className="text-[11px] font-bold text-rose-600 mt-1 flex items-center gap-1">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        {formValidation.fields.porsiKecil.error}
                      </p>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div
                    className={`p-3 rounded-xl border transition-colors ${
                      !formValidation.fields.porsiBesar.isValid
                        ? "bg-rose-50/70 border-rose-300"
                        : formValidation.hasCapacityWarning && formValidation.fields.porsiBesar.value > 0
                        ? "bg-amber-50/70 border-amber-300"
                        : "bg-emerald-50/60 border-emerald-200"
                    }`}
                  >
                    <label className="block text-[11px] font-bold text-emerald-900 uppercase mb-1">
                      Jumlah Porsi Besar (Tanpa Alergi)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={formPorsiBesar}
                      onKeyDown={handleFormNumericKeyDown}
                      onChange={(e) => setFormPorsiBesar(e.target.value)}
                      placeholder="0"
                      aria-invalid={!formValidation.fields.porsiBesar.isValid}
                      className={`w-full px-3 py-2 text-sm font-bold font-mono text-center bg-white border rounded-lg focus:outline-none ${
                        !formValidation.fields.porsiBesar.isValid
                          ? "border-rose-500 ring-2 ring-rose-500/20 text-rose-900 bg-rose-50/40"
                          : formValidation.hasCapacityWarning && formValidation.fields.porsiBesar.value > 0
                          ? "border-amber-500 ring-2 ring-amber-400/25"
                          : "border-emerald-300 focus:border-emerald-600"
                      }`}
                    />
                    {!formValidation.fields.porsiBesar.isValid ? (
                      <p className="text-[11px] font-bold text-rose-600 mt-1 flex items-center gap-1">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        {formValidation.fields.porsiBesar.error}
                      </p>
                    ) : (
                      inputMode === "sekolah" &&
                      formKategori === "sd_mi_slb" && (
                        <span className="block text-[10px] text-emerald-700 mt-1">
                          Otomatis masuk SD Kelas 4-6
                        </span>
                      )
                    )}
                  </div>

                  <div
                    className={`p-3 rounded-xl border transition-colors ${
                      !formValidation.fields.porsiKecil.isValid
                        ? "bg-rose-50/70 border-rose-300"
                        : formValidation.hasCapacityWarning && formValidation.fields.porsiKecil.value > 0
                        ? "bg-amber-50/70 border-amber-300"
                        : "bg-emerald-50/60 border-emerald-200"
                    }`}
                  >
                    <label className="block text-[11px] font-bold text-emerald-900 uppercase mb-1">
                      Jumlah Porsi Kecil (Tanpa Alergi)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={formPorsiKecil}
                      onKeyDown={handleFormNumericKeyDown}
                      onChange={(e) => setFormPorsiKecil(e.target.value)}
                      placeholder="0"
                      aria-invalid={!formValidation.fields.porsiKecil.isValid}
                      className={`w-full px-3 py-2 text-sm font-bold font-mono text-center bg-white border rounded-lg focus:outline-none ${
                        !formValidation.fields.porsiKecil.isValid
                          ? "border-rose-500 ring-2 ring-rose-500/20 text-rose-900 bg-rose-50/40"
                          : formValidation.hasCapacityWarning && formValidation.fields.porsiKecil.value > 0
                          ? "border-amber-500 ring-2 ring-amber-400/25"
                          : "border-emerald-300 focus:border-emerald-600"
                      }`}
                    />
                    {!formValidation.fields.porsiKecil.isValid ? (
                      <p className="text-[11px] font-bold text-rose-600 mt-1 flex items-center gap-1">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        {formValidation.fields.porsiKecil.error}
                      </p>
                    ) : (
                      inputMode === "sekolah" &&
                      formKategori === "sd_mi_slb" && (
                        <span className="block text-[10px] text-emerald-700 mt-1">
                          Otomatis masuk SD Kelas 1-3
                        </span>
                      )
                    )}
                  </div>
                </>
              )}

              <div
                className={`p-3 rounded-xl border transition-colors ${
                  !formValidation.fields.alergiBesar.isValid
                    ? "bg-rose-50/70 border-rose-300"
                    : formValidation.hasCapacityWarning && formValidation.fields.alergiBesar.value > 0
                    ? "bg-amber-50/80 border-amber-400"
                    : "bg-orange-50/70 border-orange-200"
                }`}
              >
                <label className="block text-[11px] font-bold text-orange-900 uppercase mb-1">
                  Alergi Porsi Besar
                </label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={formAlergiBesar}
                  onKeyDown={handleFormNumericKeyDown}
                  onChange={(e) => setFormAlergiBesar(e.target.value)}
                  placeholder="0"
                  aria-invalid={!formValidation.fields.alergiBesar.isValid}
                  className={`w-full px-3 py-2 text-sm font-bold font-mono text-center bg-white border rounded-lg focus:outline-none ${
                    !formValidation.fields.alergiBesar.isValid
                      ? "border-rose-500 ring-2 ring-rose-500/20 text-rose-900 bg-rose-50/40"
                      : formValidation.hasCapacityWarning && formValidation.fields.alergiBesar.value > 0
                      ? "border-amber-500 ring-2 ring-amber-400/25 text-orange-950"
                      : "border-orange-300 focus:border-orange-500 text-orange-950"
                  }`}
                />
                {!formValidation.fields.alergiBesar.isValid && (
                  <p className="text-[11px] font-bold text-rose-600 mt-1 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    {formValidation.fields.alergiBesar.error}
                  </p>
                )}
              </div>

              <div
                className={`p-3 rounded-xl border transition-colors ${
                  !formValidation.fields.alergiKecil.isValid
                    ? "bg-rose-50/70 border-rose-300"
                    : formValidation.hasCapacityWarning && formValidation.fields.alergiKecil.value > 0
                    ? "bg-amber-50/80 border-amber-400"
                    : "bg-orange-50/70 border-orange-200"
                }`}
              >
                <label className="block text-[11px] font-bold text-orange-900 uppercase mb-1">
                  Alergi Porsi Kecil
                </label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={formAlergiKecil}
                  onKeyDown={handleFormNumericKeyDown}
                  onChange={(e) => setFormAlergiKecil(e.target.value)}
                  placeholder="0"
                  aria-invalid={!formValidation.fields.alergiKecil.isValid}
                  className={`w-full px-3 py-2 text-sm font-bold font-mono text-center bg-white border rounded-lg focus:outline-none ${
                    !formValidation.fields.alergiKecil.isValid
                      ? "border-rose-500 ring-2 ring-rose-500/20 text-rose-900 bg-rose-50/40"
                      : formValidation.hasCapacityWarning && formValidation.fields.alergiKecil.value > 0
                      ? "border-amber-500 ring-2 ring-amber-400/25 text-orange-950"
                      : "border-orange-300 focus:border-orange-500 text-orange-950"
                  }`}
                />
                {!formValidation.fields.alergiKecil.isValid && (
                  <p className="text-[11px] font-bold text-rose-600 mt-1 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    {formValidation.fields.alergiKecil.error}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Row 3: Sampel Selector (Porsi Kecil / Porsi Besar / Keduanya) */}
          <div
            className={`p-3.5 rounded-xl border flex flex-col lg:flex-row lg:items-center justify-between gap-3 transition-colors ${
              !formValidation.fields.sampelBesar.isValid || !formValidation.fields.sampelKecil.isValid
                ? "bg-rose-50/70 border-rose-300"
                : formValidation.hasCapacityWarning &&
                  (formValidation.fields.sampelBesar.value > 0 ||
                    formValidation.fields.sampelKecil.value > 0)
                ? "bg-amber-50/70 border-amber-300"
                : "bg-blue-50/70 border-blue-200"
            }`}
          >
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-blue-900">
                <FlaskConical className="w-4 h-4 text-blue-600" />
                <span>Pengaturan Sampel Makanan (Porsi Besar / Porsi Kecil)</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: "none", label: "Tanpa Sampel" },
                    { id: "besar", label: "Sampel Porsi Besar" },
                    { id: "kecil", label: "Sampel Porsi Kecil" },
                    { id: "both", label: "Porsi Besar & Kecil" },
                  ] as { id: SampelChoiceMode; label: string }[]
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={inputMode === "sampel" && opt.id === "none"}
                    onClick={() => handleSampelChoiceChange(opt.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer disabled:opacity-40 ${
                      formSampelChoice === opt.id
                        ? "bg-blue-600 text-white border-blue-600 shadow-xs"
                        : "bg-white text-blue-900 border-blue-200 hover:bg-blue-100/70"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col items-start lg:items-end gap-1.5">
              <div className="flex flex-wrap items-center gap-3">
                {(formSampelChoice === "besar" || formSampelChoice === "both") && (
                  <div
                    className={`flex items-center gap-2 bg-white px-3 py-1.5 rounded-lg border ${
                      !formValidation.fields.sampelBesar.isValid
                        ? "border-rose-500 ring-2 ring-rose-500/20"
                        : formValidation.hasCapacityWarning && formValidation.fields.sampelBesar.value > 0
                        ? "border-amber-500 ring-2 ring-amber-400/25"
                        : "border-blue-200"
                    }`}
                  >
                    <label className="text-[11px] font-bold text-blue-900 whitespace-nowrap">
                      Sampel Porsi Besar:
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={formSampelBesar}
                      onKeyDown={handleFormNumericKeyDown}
                      onChange={(e) => setFormSampelBesar(e.target.value)}
                      placeholder="0"
                      aria-invalid={!formValidation.fields.sampelBesar.isValid}
                      className={`w-20 px-2 py-1 text-sm font-bold font-mono text-center border rounded-md focus:outline-none ${
                        !formValidation.fields.sampelBesar.isValid
                          ? "bg-rose-50 border-rose-500 text-rose-900"
                          : "bg-blue-50/40 border-blue-300 focus:border-blue-600"
                      }`}
                    />
                  </div>
                )}

                {(formSampelChoice === "kecil" || formSampelChoice === "both") && (
                  <div
                    className={`flex items-center gap-2 bg-white px-3 py-1.5 rounded-lg border ${
                      !formValidation.fields.sampelKecil.isValid
                        ? "border-rose-500 ring-2 ring-rose-500/20"
                        : formValidation.hasCapacityWarning && formValidation.fields.sampelKecil.value > 0
                        ? "border-amber-500 ring-2 ring-amber-400/25"
                        : "border-blue-200"
                    }`}
                  >
                    <label className="text-[11px] font-bold text-blue-900 whitespace-nowrap">
                      Sampel Porsi Kecil:
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={formSampelKecil}
                      onKeyDown={handleFormNumericKeyDown}
                      onChange={(e) => setFormSampelKecil(e.target.value)}
                      placeholder="0"
                      aria-invalid={!formValidation.fields.sampelKecil.isValid}
                      className={`w-20 px-2 py-1 text-sm font-bold font-mono text-center border rounded-md focus:outline-none ${
                        !formValidation.fields.sampelKecil.isValid
                          ? "bg-rose-50 border-rose-500 text-rose-900"
                          : "bg-blue-50/40 border-blue-300 focus:border-blue-600"
                      }`}
                    />
                  </div>
                )}
              </div>
              {(!formValidation.fields.sampelBesar.isValid ||
                !formValidation.fields.sampelKecil.isValid) && (
                <p className="text-[11px] font-bold text-rose-600 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  {formValidation.fields.sampelBesar.error ||
                    formValidation.fields.sampelKecil.error}
                </p>
              )}
            </div>
          </div>

          {/* Live Validation Error Summary (Negative / Invalid Input Blocker) */}
          {formValidation.hasNegativeOrInvalid && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-start gap-2 text-xs">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-extrabold">
                    Input porsi tidak valid — nilai negatif atau desimal tidak diperbolehkan:
                  </p>
                  <ul className="list-disc list-inside mt-0.5 space-y-0.5 text-rose-800">
                    {formValidation.invalidErrors.map((err, i) => (
                      <li key={i}>{err}</li>
                    ))}
                  </ul>
                </div>
              </div>
              <button
                type="button"
                onClick={handleFixNegativeFormFields}
                className="px-3 py-1.5 rounded-lg text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white shrink-0 cursor-pointer transition"
              >
                Perbaiki ke 0
              </button>
            </div>
          )}

          {/* Live Visual Capacity Overrun Warning (Non-Blocking Visual Alert) */}
          {formValidation.hasCapacityWarning && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 flex items-start gap-2.5 text-xs"
            >
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-extrabold text-amber-950">
                  Peringatan Kapasitas Sekolah Terlampaui
                </p>
                {formValidation.perSchoolExceeds && formValidation.matchedSchool && (
                  <p>
                    • Input untuk <strong>{formValidation.matchedSchool.sekolah.namaSekolah}</strong>{" "}
                    ({formValidation.draftRowTotal.toLocaleString("id-ID")} porsi) melebihi kapasitas
                    terdaftar sekolah tersebut (
                    <strong>{formValidation.matchedSchool.total.toLocaleString("id-ID")} porsi</strong>
                    , kelebihan{" "}
                    <strong>+{formValidation.perSchoolExcess.toLocaleString("id-ID")} porsi</strong>).
                  </p>
                )}
                {formValidation.exceedsTotalSchoolCap && (
                  <p>
                    • Estimasi total porsi sekolah &amp; sampel (
                    <strong>
                      {Math.max(
                        formValidation.projectedSchoolWithSample,
                        formValidation.draftRowTotal
                      ).toLocaleString("id-ID")}{" "}
                      porsi
                    </strong>
                    ) melebihi kapasitas total{" "}
                    {capacityInfo.capacitySource === "registered"
                      ? `${capacityInfo.schoolCount} sekolah terdaftar`
                      : "sekolah yang ditetapkan"}{" "}
                    (<strong>{capacityInfo.effectiveSchoolCapacity.toLocaleString("id-ID")} porsi</strong>
                    , kelebihan{" "}
                    <strong>+{formValidation.totalSchoolExcess.toLocaleString("id-ID")} porsi</strong>).
                  </p>
                )}
                {!formValidation.exceedsTotalSchoolCap && formValidation.exceedsCombinedCap && (
                  <p>
                    • Proyeksi total seluruh PM harian (
                    <strong>{formValidation.projectedTotalPM.toLocaleString("id-ID")} porsi</strong>)
                    melebihi total kapasitas gabungan terdaftar (
                    <strong>{capacityInfo.effectiveCombinedCapacity.toLocaleString("id-ID")} porsi</strong>
                    , kelebihan{" "}
                    <strong>+{formValidation.combinedExcess.toLocaleString("id-ID")} porsi</strong>).
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Form Action Footer */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={formValidation.hasNegativeOrInvalid}
                className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-xs transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                  formValidation.hasCapacityWarning
                    ? "bg-amber-600 hover:bg-amber-700 text-white"
                    : "bg-emerald-600 hover:bg-emerald-700 text-white"
                }`}
              >
                {formValidation.hasCapacityWarning ? (
                  <AlertTriangle className="w-4 h-4" />
                ) : editingRowId ? (
                  <Check className="w-4 h-4" />
                ) : (
                  <Plus className="w-4 h-4" />
                )}
                {editingRowId
                  ? formValidation.hasCapacityWarning
                    ? "Simpan Perubahan (Melebihi Kapasitas)"
                    : "Simpan Perubahan Baris"
                  : formValidation.hasCapacityWarning
                  ? "Tetap Tambahkan (Melebihi Kapasitas)"
                  : "Tambah ke Tabel 1 & Rekap Otomatis"}
              </button>

              {editingRowId && (
                <button
                  type="button"
                  onClick={resetInputForm}
                  className="px-3.5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition cursor-pointer"
                >
                  Batal Edit
                </button>
              )}

              <button
                type="button"
                onClick={handleAddBlankRow}
                className="px-3.5 py-2.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
                title="Tambahkan baris kosong bernomor di bagian bawah Tabel 1 (seperti baris cadangan)"
              >
                <Plus className="w-3.5 h-3.5 text-slate-500" />
                Baris Kosong (Blanko)
              </button>

              {activeUraian.length === 0 && (sekolahPM.length > 0 || tigaBPM.length > 0) && (
                <button
                  type="button"
                  onClick={handleImportFromProfileLists}
                  className="px-3.5 py-2.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
                >
                  <Database className="w-3.5 h-3.5" />
                  Muat {sekolahPM.length} Sekolah &amp; {tigaBPM.length} Desa 3B
                </button>
              )}
            </div>

            {activeUraian.length > 0 && (
              <button
                type="button"
                onClick={handleForceSyncTable1ToTable2}
                className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
                title="Hitung ulang seluruh baris Tabel 2 berdasarkan data terbaru Tabel 1"
              >
                <RefreshCw className="w-3.5 h-3.5 text-emerald-600" />
                Sinkronkan Tabel 1 → Tabel 2
              </button>
            )}
          </div>
        </form>
      </fieldset>

      {/* GLOBAL EXCEL & DAY ACTION TOOLBAR */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3 no-print">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 bg-blue-50/70 border border-blue-200 px-2.5 py-1.5 rounded-xl cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showSampelColInTable1}
                onChange={(e) => setShowSampelColInTable1(e.target.checked)}
                className="rounded text-blue-600 focus:ring-blue-500 w-3.5 h-3.5"
              />
              <span>Kolom Sampel di Tabel 1</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              id="btn-salin-tabel1-pm"
              type="button"
              onClick={handleCopyTabel1}
              className="flex items-center gap-1.5 px-3 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl text-xs font-bold transition cursor-pointer"
              title={`Salin seluruh data Tabel 1 Hari Ke-${selectedDay} agar mudah ditempel ke hari berikutnya`}
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Salin Tabel 1</span>
            </button>

            <button
              id="btn-tempel-pm"
              type="button"
              disabled={isLocked || !copiedTabel1}
              onClick={handlePastePM}
              className="flex items-center gap-1.5 px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shadow-xs"
              title={
                copiedTabel1
                  ? `Tempel Tabel 1 & Rekap Tabel 2 dari Hari Ke-${copiedTabel1.sourceDay} ke Hari Ke-${selectedDay}`
                  : "Klik Salin Tabel 1 terlebih dahulu pada hari sumber"
              }
            >
              <ClipboardCheck className="w-3.5 h-3.5" />
              <span>
                {copiedTabel1 ? `Tempel PM (H-${copiedTabel1.sourceDay})` : "Tempel PM"}
              </span>
            </button>

            {filledDayNumbers.filter((d) => d !== selectedDay).length > 0 && (
              <select
                id="select-salin-dari-hari-pm"
                disabled={isLocked}
                value=""
                onChange={(e) => {
                  const src = Number(e.target.value);
                  if (src > 0) handleCopyDirectlyFromDay(src);
                }}
                className="px-2.5 py-2 bg-slate-50 hover:bg-slate-100 border border-slate-300 text-slate-700 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed focus:outline-none focus:border-indigo-500"
                title="Ambil & tempel langsung Tabel 1 + Tabel 2 dari hari lain yang sudah terisi"
              >
                <option value="">Salin dari Hari...</option>
                {filledDayNumbers
                  .filter((d) => d !== selectedDay)
                  .map((d) => {
                    const dDate = profile?.periodeDates?.[d - 1];
                    return (
                      <option key={d} value={d}>
                        Hari {d}
                        {dDate ? ` (${formatIndonesianDate(dDate)})` : ""}
                      </option>
                    );
                  })}
              </select>
            )}

            <button
              id="btn-tempel-excel-tabel1"
              type="button"
              disabled={isLocked}
              onClick={handleOpenExcelPastePanel}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                showExcelPastePanel
                  ? "bg-teal-600 text-white border-teal-600 shadow-xs"
                  : "bg-teal-50 hover:bg-teal-100 text-teal-800 border-teal-200"
              }`}
              title="Salin (Ctrl+C) tabel dari Microsoft Excel offline lalu tempel langsung ke Tabel 1"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Tempel dari Excel</span>
            </button>

            <WordDownloadControl
              paperSize={paperSize}
              onPaperSizeChange={setPaperSize}
              defaultOrientation="portrait"
              previewTitle={`Penerima Manfaat Hari Ke-${selectedDay}`}
              onDownload={handleExportWord}
            />

            <button
              id="btn-export-pm"
              type="button"
              onClick={handleExportExcel}
              className="flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Unduh Excel
            </button>
          </div>
        </div>

        {showExcelPastePanel && !isLocked && (
          <div
            id="pm-excel-paste-panel"
            className="p-4 rounded-xl bg-teal-50/70 border border-teal-200 space-y-3"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="space-y-0.5">
                <h4 className="text-xs font-extrabold text-teal-950 flex items-center gap-1.5">
                  <FileSpreadsheet className="w-4 h-4 text-teal-700" />
                  Tempel Data dari Microsoft Excel Offline ke Tabel 1 (Hari Ke-{selectedDay})
                </h4>
                <p className="text-[11px] text-teal-900">
                  Copy (Ctrl+C) tabel di Excel dengan urutan kolom: <strong>(No. opsional) | Kelompok Sasaran | Porsi Besar | Porsi Kecil | Alergi Besar | Alergi Kecil | Sampel Besar | Sampel Kecil</strong>, lalu tekan <strong>Ctrl+V</strong> di kotak ini atau langsung di sel Tabel 1.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleDirectClipboardRead}
                  className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-teal-100 border border-teal-300 text-teal-800 text-[11px] font-bold cursor-pointer transition"
                >
                  Baca Clipboard
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowExcelPastePanel(false);
                    setExcelPasteDraft("");
                  }}
                  className="p-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-600 cursor-pointer"
                  title="Tutup panel tempel Excel"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <textarea
              id="textarea-excel-paste-tabel1"
              rows={4}
              autoFocus
              value={excelPasteDraft}
              onChange={(e) => setExcelPasteDraft(e.target.value)}
              placeholder={"Klik di sini lalu tekan Ctrl+V hasil Copy dari Excel offline...\nContoh:\n1\tSDN 1 Sawerigadi\t120\t110\t2\t1\t1\t1\n2\tPosyandu Mawar Desa Ondoke\t35\t40\t0\t0\t0\t0"}
              className="w-full p-3 rounded-xl bg-white border border-teal-300 text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-600"
            />

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="text-[11px] font-semibold text-teal-900">
                {excelPasteDraft.trim() ? (
                  excelPastePreview.length > 0 ? (
                    <span className="text-emerald-800 font-bold">
                      Terdeteksi {excelPastePreview.length} baris sasaran (
                      {excelPastePreview
                        .reduce(
                          (s, r) =>
                            s +
                            r.porsiBesar +
                            r.porsiKecil +
                            r.alergiBesar +
                            r.alergiKecil +
                            r.sampelBesar +
                            r.sampelKecil,
                          0
                        )
                        .toLocaleString("id-ID")}{" "}
                      total porsi) siap ditempel.
                    </span>
                  ) : (
                    <span className="text-rose-700 font-bold">
                      Belum terbaca baris sasaran yang valid. Pastikan ada nama sekolah/unit &amp; pemisah kolom Tab dari Excel.
                    </span>
                  )
                ) : (
                  <span>Tip: Anda juga bisa langsung klik sel atau area Tabel 1 di bawah lalu tekan Ctrl+V.</span>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {activeUraian.length > 0 && (
                  <button
                    type="button"
                    disabled={excelPastePreview.length === 0}
                    onClick={() => applyParsedExcelRows(excelPastePreview, "append")}
                    className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-45 text-white text-xs font-bold cursor-pointer transition"
                  >
                    Tambahkan ke Tabel 1
                  </button>
                )}
                <button
                  type="button"
                  disabled={excelPastePreview.length === 0}
                  onClick={() => applyParsedExcelRows(excelPastePreview, "replace")}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white text-xs font-bold cursor-pointer transition"
                >
                  {activeUraian.length > 0 ? "Ganti Isi Tabel 1" : "Tempel ke Tabel 1"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* PRINTABLE WORKSHEET AREA CONTAINING BOTH TABEL 1 & TABEL 2 */}
      <div
        id="print-area-penerima-manfaat"
        className="printable-area bg-white rounded-xl sm:rounded-2xl border border-slate-200 shadow-sm p-2.5 sm:p-6 space-y-6 sm:space-y-8"
        style={{ fontFamily: "Arial, Helvetica, sans-serif" }}
      >
        {/* Printable KOP Surat Header */}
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
          docKey="penerima"
        />

        <fieldset
          disabled={isLocked}
          className={`space-y-8 ${isLocked ? "opacity-95 print:opacity-100" : ""}`}
        >
        {/* ===================================================================== */}
        {/* TABEL 1 — URAIAN KELOMPOK SASARAN (PERSIS GAMBAR 1 + KOLOM SAMPEL)   */}
        {/* ===================================================================== */}
        <div
          id="print-area-pm-tabel-1"
          className="space-y-3"
        >

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-2">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-black uppercase tracking-tight">
                TABEL 1. URAIAN KELOMPOK SASARAN PENERIMA MANFAAT (HARI KE-{selectedDay})
              </h3>
              <p className="text-xs text-slate-600">
                {formattedActiveDateBanner} · Rincian per Sekolah, 3B (Desa / Posyandu), Pendidik/Tenaga Pendidikan &amp; Sampel
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap no-print self-start">
              {dayCapacityStatus.isOver && (
                <span className="inline-flex items-center gap-1 text-xs font-bold text-rose-800 bg-rose-50 border border-rose-300 px-2.5 py-1 rounded-lg">
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                  Melebihi Kapasitas (+
                  {(dayCapacityStatus.isSchoolOver
                    ? dayCapacityStatus.excessSchool
                    : dayCapacityStatus.excessCombined
                  ).toLocaleString("id-ID")}{" "}
                  Porsi)
                </span>
              )}
              <span className="text-xs font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg">
                {activeUraian.length} Unit Sasaran
              </span>
            </div>
          </div>

          {inlineCellError?.table === "tabel1" && (
            <div
              role="alert"
              className="flex items-center gap-2 px-3 py-2 rounded-xl bg-rose-50 border border-rose-300 text-rose-800 text-xs font-bold no-print"
            >
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{inlineCellError.message}</span>
            </div>
          )}

          <div
            className="overflow-x-auto focus:outline-none focus:ring-2 focus:ring-teal-500/30 rounded-lg"
            tabIndex={0}
            onPaste={(e) => handleTable1Paste(e, null)}
            title="Anda bisa klik area Tabel 1 lalu tekan Ctrl+V langsung setelah Copy dari Excel offline"
          >
            <table
              className="w-full border-collapse text-xs text-black"
              style={{ fontFamily: "Arial, Helvetica, sans-serif" }}
            >
              <thead>
                <tr>
                  <th
                    colSpan={2}
                    className="border border-black px-2 py-2 text-center font-bold text-black align-middle"
                    style={{ backgroundColor: "#1B9E4B" }}
                  >
                    DATA PENERIMA KELOMPOK SASARAN
                  </th>
                  <th
                    colSpan={showSampelColInTable1 ? 6 : 4}
                    className="border border-black px-2 py-2 text-center font-bold text-black align-middle"
                    style={{ backgroundColor: "#1B9E4B" }}
                  >
                    JUMLAH PENERIMA MANFAAT
                  </th>
                  <th
                    rowSpan={3}
                    className="border border-black px-2 py-2 text-center font-bold text-black align-middle w-24"
                    style={{ backgroundColor: "#1B9E4B" }}
                  >
                    TOTAL PENERIMA MANFAAT
                  </th>
                  <th
                    rowSpan={3}
                    className="border border-black px-2 py-2 text-center font-bold text-slate-800 align-middle w-24 no-print"
                    style={{ backgroundColor: "#E2E8F0" }}
                  >
                    Aksi
                  </th>
                </tr>
                <tr>
                  <th
                    rowSpan={2}
                    className="border border-black px-2 py-2 text-center font-bold text-black align-middle w-10"
                    style={{ backgroundColor: "#1B9E4B" }}
                  >
                    No.
                  </th>
                  <th
                    rowSpan={2}
                    className="border border-black px-2.5 py-2 text-center font-bold text-black align-middle min-w-[210px]"
                    style={{ backgroundColor: "#1B9E4B" }}
                  >
                    Kelompok Sasaran
                  </th>
                  <th
                    colSpan={2}
                    className="border border-black px-2 py-1.5 text-center font-bold text-black align-middle"
                    style={{ backgroundColor: "#1B9E4B" }}
                  >
                    Tanpa Alergi
                  </th>
                  <th
                    colSpan={2}
                    className="border border-black px-2 py-1.5 text-center font-bold text-black align-middle"
                    style={{ backgroundColor: "#FF6B00" }}
                  >
                    Diet/Alergi
                  </th>
                  {showSampelColInTable1 && (
                    <th
                      colSpan={2}
                      className="border border-black px-2 py-1.5 text-center font-bold text-black align-middle"
                      style={{ backgroundColor: "#93C5FD" }}
                    >
                      Sampel
                    </th>
                  )}
                </tr>
                <tr>
                  <th
                    className="border border-black px-2 py-1.5 text-center font-bold text-black align-middle w-20"
                    style={{ backgroundColor: "#1B9E4B" }}
                  >
                    Porsi Besar
                  </th>
                  <th
                    className="border border-black px-2 py-1.5 text-center font-bold text-black align-middle w-20"
                    style={{ backgroundColor: "#1B9E4B" }}
                  >
                    Porsi Kecil
                  </th>
                  <th
                    className="border border-black px-2 py-1.5 text-center font-bold text-black align-middle w-20"
                    style={{ backgroundColor: "#FF6B00" }}
                  >
                    Porsi Besar
                  </th>
                  <th
                    className="border border-black px-2 py-1.5 text-center font-bold text-black align-middle w-20"
                    style={{ backgroundColor: "#FF6B00" }}
                  >
                    Porsi Kecil
                  </th>
                  {showSampelColInTable1 && (
                    <>
                      <th
                        className="border border-black px-2 py-1.5 text-center font-bold text-black align-middle w-20"
                        style={{ backgroundColor: "#93C5FD" }}
                      >
                        Porsi Besar
                      </th>
                      <th
                        className="border border-black px-2 py-1.5 text-center font-bold text-black align-middle w-20"
                        style={{ backgroundColor: "#93C5FD" }}
                      >
                        Porsi Kecil
                      </th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {activeUraian.length === 0 ? (
                  <tr>
                    <td
                      colSpan={showSampelColInTable1 ? 10 : 8}
                      className="border border-black px-4 py-6 text-center text-slate-500"
                      style={{ backgroundColor: "#FFFFFF" }}
                    >
                      Belum ada daftar Sekolah / Desa-Posyandu (3B) / Sampel pada Hari Ke-{selectedDay}. Gunakan <strong>Panel Input Khusus</strong> di atas, klik <strong>Tempel dari Excel</strong>, atau klik tabel ini lalu tekan <strong>Ctrl+V</strong> setelah Copy dari Excel offline.
                    </td>
                  </tr>
                ) : (
                  activeUraian.map((u, idx) => {
                    const rowTotal =
                      (Number(u.porsiBesar) || 0) +
                      (Number(u.porsiKecil) || 0) +
                      (Number(u.alergiBesar) || 0) +
                      (Number(u.alergiKecil) || 0) +
                      (Number(u.sampelBesar) || 0) +
                      (Number(u.sampelKecil) || 0);
                    const badge = KATEGORI_BADGE_MAP[u.kategori];
                    const isEditingThis = editingRowId === u.id;
                    const matchedRowSchool =
                      u.tipeUnit === "sekolah" && u.nama?.trim()
                        ? capacityInfo.byName.get(u.nama.trim().toLowerCase()) || null
                        : null;
                    const isRowOverSchoolCap = Boolean(
                      matchedRowSchool && rowTotal > matchedRowSchool.total
                    );

                    return (
                      <tr key={u.id}>
                        <td
                          className="border border-black px-2 py-1.5 text-center align-middle"
                          style={{ backgroundColor: isEditingThis ? "#FEF9C3" : "#FFFFFF" }}
                        >
                          {idx + 1}
                        </td>
                        <td
                          className="border border-black px-2 py-1.5 text-left align-middle"
                          style={{ backgroundColor: isEditingThis ? "#FEF9C3" : "#FFFFFF" }}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <input
                              type="text"
                              value={u.nama}
                              onPaste={(e) => handleTable1Paste(e, idx, "nama")}
                              onChange={(e) => handleUraianInlineChange(u.id, "nama", e.target.value)}
                              placeholder="Nama sekolah / desa / posyandu..."
                              className="w-full bg-transparent text-xs text-black focus:outline-none focus:bg-indigo-50/60 px-1 py-0.5 rounded"
                            />
                            <div className="flex items-center gap-1 shrink-0 no-print">
                              {isRowOverSchoolCap && matchedRowSchool && (
                                <span
                                  className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded border border-amber-300 bg-amber-50 text-amber-800 whitespace-nowrap"
                                  title={`Melebihi kapasitas terdaftar ${matchedRowSchool.sekolah.namaSekolah} (${matchedRowSchool.total} porsi)`}
                                >
                                  <AlertTriangle className="w-3 h-3 text-amber-600" />
                                  &gt; Kapasitas ({rowTotal}/{matchedRowSchool.total})
                                </span>
                              )}
                              {badge && (
                                <span
                                  className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border whitespace-nowrap ${badge.color}`}
                                >
                                  {badge.label}
                                </span>
                              )}
                            </div>
                          </div>
                          {u.kategori === "posyandu_3b" &&
                            ((u.bumil || 0) > 0 || (u.busui || 0) > 0) && (
                              <span className="block text-[10px] text-emerald-700 px-1 no-print">
                                Bumil: {u.bumil || 0} · Busui: {u.busui || 0}
                              </span>
                            )}
                        </td>
                        <td
                          className="border border-black px-1.5 py-1 text-center align-middle"
                          style={{ backgroundColor: isEditingThis ? "#FEF9C3" : "#FFFFFF" }}
                        >
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={numInputVal(u.porsiBesar)}
                            onPaste={(e) => handleTable1Paste(e, idx, "porsiBesar")}
                            onKeyDown={(e) =>
                              handleTableNumericKeyDown(e, `t1-${u.id}-porsiBesar`, "tabel1")
                            }
                            onChange={(e) =>
                              handleUraianInlineChange(u.id, "porsiBesar", e.target.value)
                            }
                            className={`w-full text-center bg-transparent text-xs text-black focus:outline-none focus:bg-emerald-50 py-0.5 rounded tabular-nums ${
                              inlineCellError?.cellKey === `t1-${u.id}-porsiBesar`
                                ? "ring-2 ring-rose-500 bg-rose-50"
                                : ""
                            }`}
                          />
                        </td>
                        <td
                          className="border border-black px-1.5 py-1 text-center align-middle"
                          style={{ backgroundColor: isEditingThis ? "#FEF9C3" : "#FFFFFF" }}
                        >
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={numInputVal(u.porsiKecil)}
                            onPaste={(e) => handleTable1Paste(e, idx, "porsiKecil")}
                            onKeyDown={(e) =>
                              handleTableNumericKeyDown(e, `t1-${u.id}-porsiKecil`, "tabel1")
                            }
                            onChange={(e) =>
                              handleUraianInlineChange(u.id, "porsiKecil", e.target.value)
                            }
                            className={`w-full text-center bg-transparent text-xs text-black focus:outline-none focus:bg-emerald-50 py-0.5 rounded tabular-nums ${
                              inlineCellError?.cellKey === `t1-${u.id}-porsiKecil`
                                ? "ring-2 ring-rose-500 bg-rose-50"
                                : ""
                            }`}
                          />
                        </td>
                        <td
                          className="border border-black px-1.5 py-1 text-center align-middle"
                          style={{ backgroundColor: isEditingThis ? "#FEF9C3" : "#FFFFFF" }}
                        >
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={numInputVal(u.alergiBesar)}
                            onPaste={(e) => handleTable1Paste(e, idx, "alergiBesar")}
                            onKeyDown={(e) =>
                              handleTableNumericKeyDown(e, `t1-${u.id}-alergiBesar`, "tabel1")
                            }
                            onChange={(e) =>
                              handleUraianInlineChange(u.id, "alergiBesar", e.target.value)
                            }
                            className={`w-full text-center bg-transparent text-xs text-black focus:outline-none focus:bg-orange-50 py-0.5 rounded tabular-nums ${
                              inlineCellError?.cellKey === `t1-${u.id}-alergiBesar`
                                ? "ring-2 ring-rose-500 bg-rose-50"
                                : ""
                            }`}
                          />
                        </td>
                        <td
                          className="border border-black px-1.5 py-1 text-center align-middle"
                          style={{ backgroundColor: isEditingThis ? "#FEF9C3" : "#FFFFFF" }}
                        >
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={numInputVal(u.alergiKecil)}
                            onPaste={(e) => handleTable1Paste(e, idx, "alergiKecil")}
                            onKeyDown={(e) =>
                              handleTableNumericKeyDown(e, `t1-${u.id}-alergiKecil`, "tabel1")
                            }
                            onChange={(e) =>
                              handleUraianInlineChange(u.id, "alergiKecil", e.target.value)
                            }
                            className={`w-full text-center bg-transparent text-xs text-black focus:outline-none focus:bg-orange-50 py-0.5 rounded tabular-nums ${
                              inlineCellError?.cellKey === `t1-${u.id}-alergiKecil`
                                ? "ring-2 ring-rose-500 bg-rose-50"
                                : ""
                            }`}
                          />
                        </td>
                        {showSampelColInTable1 && (
                          <>
                            <td
                              className="border border-black px-1.5 py-1 text-center align-middle"
                              style={{ backgroundColor: isEditingThis ? "#FEF9C3" : "#EFF6FF" }}
                            >
                              <input
                                type="number"
                                min="0"
                                step="1"
                                value={numInputVal(u.sampelBesar)}
                                onPaste={(e) => handleTable1Paste(e, idx, "sampelBesar")}
                                onKeyDown={(e) =>
                                  handleTableNumericKeyDown(e, `t1-${u.id}-sampelBesar`, "tabel1")
                                }
                                onChange={(e) =>
                                  handleUraianInlineChange(u.id, "sampelBesar", e.target.value)
                                }
                                className={`w-full text-center bg-transparent text-xs text-black focus:outline-none focus:bg-blue-100/70 py-0.5 rounded tabular-nums ${
                                  inlineCellError?.cellKey === `t1-${u.id}-sampelBesar`
                                    ? "ring-2 ring-rose-500 bg-rose-50"
                                    : ""
                                }`}
                              />
                            </td>
                            <td
                              className="border border-black px-1.5 py-1 text-center align-middle"
                              style={{ backgroundColor: isEditingThis ? "#FEF9C3" : "#EFF6FF" }}
                            >
                              <input
                                type="number"
                                min="0"
                                step="1"
                                value={numInputVal(u.sampelKecil)}
                                onPaste={(e) => handleTable1Paste(e, idx, "sampelKecil")}
                                onKeyDown={(e) =>
                                  handleTableNumericKeyDown(e, `t1-${u.id}-sampelKecil`, "tabel1")
                                }
                                onChange={(e) =>
                                  handleUraianInlineChange(u.id, "sampelKecil", e.target.value)
                                }
                                className={`w-full text-center bg-transparent text-xs text-black focus:outline-none focus:bg-blue-100/70 py-0.5 rounded tabular-nums ${
                                  inlineCellError?.cellKey === `t1-${u.id}-sampelKecil`
                                    ? "ring-2 ring-rose-500 bg-rose-50"
                                    : ""
                                }`}
                              />
                            </td>
                          </>
                        )}
                        <td
                          className={`border border-black px-2 py-1.5 text-center font-medium align-middle tabular-nums ${
                            isRowOverSchoolCap ? "text-amber-900 font-bold" : "text-black"
                          }`}
                          style={{ backgroundColor: isEditingThis ? "#FEF9C3" : "#FFFFFF" }}
                        >
                          {rowTotal}
                        </td>
                        <td
                          className="border border-black px-1 py-1 text-center align-middle no-print"
                          style={{ backgroundColor: "#F8FAFC" }}
                        >
                          <div className="flex items-center justify-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => handleStartEditUraianRow(u)}
                              className="p-1 text-indigo-600 hover:bg-indigo-100 rounded cursor-pointer"
                              title="Edit detail baris"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMoveUraianRow(idx, -1)}
                              disabled={idx === 0}
                              className="p-1 text-slate-500 hover:bg-slate-200 disabled:opacity-30 rounded cursor-pointer"
                              title="Geser ke atas"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMoveUraianRow(idx, 1)}
                              disabled={idx === activeUraian.length - 1}
                              className="p-1 text-slate-500 hover:bg-slate-200 disabled:opacity-30 rounded cursor-pointer"
                              title="Geser ke bawah"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteUraianRow(u.id)}
                              className="p-1 text-rose-600 hover:bg-rose-100 rounded cursor-pointer"
                              title="Hapus baris"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}

                {/* Sub. Total Footer Row — Persis Gambar 1 (Abu-abu #A3A3A3) */}
                <tr>
                  <td
                    colSpan={2}
                    className="border border-black px-2 py-2 text-center font-bold text-black align-middle"
                    style={{ backgroundColor: "#A3A3A3" }}
                  >
                    Sub. Total
                  </td>
                  <td
                    className="border border-black px-2 py-2 text-center font-bold text-black align-middle tabular-nums"
                    style={{ backgroundColor: "#A3A3A3" }}
                  >
                    {uraianTotals.pb}
                  </td>
                  <td
                    className="border border-black px-2 py-2 text-center font-bold text-black align-middle tabular-nums"
                    style={{ backgroundColor: "#A3A3A3" }}
                  >
                    {uraianTotals.pk}
                  </td>
                  <td
                    className="border border-black px-2 py-2 text-center font-bold text-black align-middle tabular-nums"
                    style={{ backgroundColor: "#A3A3A3" }}
                  >
                    {uraianTotals.ab}
                  </td>
                  <td
                    className="border border-black px-2 py-2 text-center font-bold text-black align-middle tabular-nums"
                    style={{ backgroundColor: "#A3A3A3" }}
                  >
                    {uraianTotals.ak}
                  </td>
                  {showSampelColInTable1 && (
                    <>
                      <td
                        className="border border-black px-2 py-2 text-center font-bold text-black align-middle tabular-nums"
                        style={{ backgroundColor: "#A3A3A3" }}
                      >
                        {uraianTotals.sb}
                      </td>
                      <td
                        className="border border-black px-2 py-2 text-center font-bold text-black align-middle tabular-nums"
                        style={{ backgroundColor: "#A3A3A3" }}
                      >
                        {uraianTotals.sk}
                      </td>
                    </>
                  )}
                  <td
                    className="border border-black px-2 py-2 text-center font-bold text-black align-middle tabular-nums"
                    style={{ backgroundColor: "#A3A3A3" }}
                  >
                    {uraianTotals.grandTotal}
                  </td>
                  <td
                    className="border border-black px-2 py-2 no-print"
                    style={{ backgroundColor: "#A3A3A3" }}
                  />
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* ===================================================================== */}
        {/* TABEL 2 — REKAPITULASI KESELURUHAN (PERSIS GAMBAR 2 + BARIS SAMPEL)  */}
        {/* ===================================================================== */}
        <div
          id="print-area-pm-tabel-2"
          className={`space-y-3 ${
            activeUraian.length >= 16 ? "break-before-page" : ""
          }`}
        >

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-2">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-black uppercase tracking-tight">
                TABEL 2. REKAPITULASI KESELURUHAN PENERIMA MANFAAT (HARI KE-{selectedDay})
              </h3>
            </div>
            <div className="flex items-center gap-2 flex-wrap no-print self-start">
              {dayCapacityStatus.isOver && (
                <span className="inline-flex items-center gap-1 text-xs font-bold text-rose-800 bg-rose-50 border border-rose-300 px-2.5 py-1 rounded-lg">
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                  Melebihi Kapasitas Sekolah Terdaftar
                </span>
              )}
              <span className="text-xs font-bold text-indigo-800 bg-indigo-50 border border-indigo-200 px-2.5 py-1 rounded-lg">
                13 Kelompok Sasaran (termasuk Sampel &amp; Tenaga Pendidikan/Guru)
              </span>
            </div>
          </div>

          {inlineCellError?.table === "tabel2" && (
            <div
              role="alert"
              className="flex items-center gap-2 px-3 py-2 rounded-xl bg-rose-50 border border-rose-300 text-rose-800 text-xs font-bold no-print"
            >
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{inlineCellError.message}</span>
            </div>
          )}

          <div className="overflow-x-auto">
            <table
              className="w-full border-collapse text-xs text-black"
              style={{ fontFamily: "Arial, Helvetica, sans-serif" }}
            >
              <thead>
                {/* Yellow Date Banner Row — Persis Gambar 2 */}
                <tr>
                  <th
                    colSpan={7}
                    className="border border-black px-3 py-2 text-center font-bold text-sm text-black align-middle"
                    style={{ backgroundColor: "#E6FF00" }}
                  >
                    {formattedActiveDateBanner}
                  </th>
                </tr>
                <tr>
                  <th
                    colSpan={2}
                    className="border border-black px-2 py-2 text-center font-bold text-black align-middle"
                    style={{ backgroundColor: "#1B9E4B" }}
                  >
                    DATA PENERIMA KELOMPOK SASARAN
                  </th>
                  <th
                    colSpan={4}
                    className="border border-black px-2 py-2 text-center font-bold text-black align-middle"
                    style={{ backgroundColor: "#1B9E4B" }}
                  >
                    JUMLAH PENERIMA MANFAAT
                  </th>
                  <th
                    rowSpan={3}
                    className="border border-black px-2 py-2 text-center font-bold text-black align-middle w-28"
                    style={{ backgroundColor: "#1B9E4B" }}
                  >
                    TOTAL PENERIMA MANFAAT
                  </th>
                </tr>
                <tr>
                  <th
                    rowSpan={2}
                    className="border border-black px-2 py-2 text-center font-bold text-black align-middle w-12"
                    style={{ backgroundColor: "#1B9E4B" }}
                  >
                    No.
                  </th>
                  <th
                    rowSpan={2}
                    className="border border-black px-3 py-2 text-center font-bold text-black align-middle min-w-[240px]"
                    style={{ backgroundColor: "#1B9E4B" }}
                  >
                    Kelompok Sasaran
                  </th>
                  <th
                    colSpan={2}
                    className="border border-black px-2 py-1.5 text-center font-bold text-black align-middle"
                    style={{ backgroundColor: "#1B9E4B" }}
                  >
                    Tanpa Alergi
                  </th>
                  <th
                    colSpan={2}
                    className="border border-black px-2 py-1.5 text-center font-bold text-black align-middle"
                    style={{ backgroundColor: "#FF6B00" }}
                  >
                    Diet/Alergi
                  </th>
                </tr>
                <tr>
                  <th
                    className="border border-black px-2 py-1.5 text-center font-bold text-black align-middle w-24"
                    style={{ backgroundColor: "#1B9E4B" }}
                  >
                    Porsi Besar
                  </th>
                  <th
                    className="border border-black px-2 py-1.5 text-center font-bold text-black align-middle w-24"
                    style={{ backgroundColor: "#1B9E4B" }}
                  >
                    Porsi Kecil
                  </th>
                  <th
                    className="border border-black px-2 py-1.5 text-center font-bold text-black align-middle w-24"
                    style={{ backgroundColor: "#FF6B00" }}
                  >
                    Porsi Besar
                  </th>
                  <th
                    className="border border-black px-2 py-1.5 text-center font-bold text-black align-middle w-24"
                    style={{ backgroundColor: "#FF6B00" }}
                  >
                    Porsi Kecil
                  </th>
                </tr>
              </thead>
              <tbody>
                {activeSasaran.map((s, idx) => {
                  const rowTotal =
                    (Number(s.porsiBesar) || 0) +
                    (Number(s.porsiKecil) || 0) +
                    (Number(s.alergiBesar) || 0) +
                    (Number(s.alergiKecil) || 0);
                  const isSampelRow = s.id === "sampel";
                  const isTendikRow = s.id === "tenaga_kependidikan";

                  return (
                    <tr key={s.id}>
                      <td
                        className="border border-black px-2 py-1.5 text-center align-middle"
                        style={{ backgroundColor: "#FFFFFF" }}
                      >
                        {idx + 1}
                      </td>
                      <td
                        className="border border-black px-3 py-1.5 text-left align-middle font-normal text-black"
                        style={{ backgroundColor: "#FFFFFF" }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className={isSampelRow ? "font-semibold" : ""}>{s.label}</span>
                          {isTendikRow && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-teal-50 text-teal-800 border border-teal-200 no-print">
                              Termasuk Guru
                            </span>
                          )}
                        </div>
                      </td>
                      <td
                        className="border border-black px-2 py-1 text-center align-middle"
                        style={{ backgroundColor: "#FFFFFF" }}
                      >
                        <input
                          id={`input-pm-besar-${s.id}`}
                          type="number"
                          min="0"
                          step="1"
                          value={numInputVal(s.porsiBesar)}
                          onKeyDown={(e) =>
                            handleTableNumericKeyDown(e, `t2-${s.id}-porsiBesar`, "tabel2")
                          }
                          onChange={(e) =>
                            handleCellChangeTable2(s.id, "porsiBesar", e.target.value)
                          }
                          className={`w-full text-center bg-transparent text-xs text-black focus:outline-none focus:bg-emerald-50 py-0.5 rounded tabular-nums ${
                            inlineCellError?.cellKey === `t2-${s.id}-porsiBesar`
                              ? "ring-2 ring-rose-500 bg-rose-50"
                              : ""
                          }`}
                        />
                      </td>
                      <td
                        className="border border-black px-2 py-1 text-center align-middle"
                        style={{ backgroundColor: "#FFFFFF" }}
                      >
                        <input
                          id={`input-pm-kecil-${s.id}`}
                          type="number"
                          min="0"
                          step="1"
                          value={numInputVal(s.porsiKecil)}
                          onKeyDown={(e) =>
                            handleTableNumericKeyDown(e, `t2-${s.id}-porsiKecil`, "tabel2")
                          }
                          onChange={(e) =>
                            handleCellChangeTable2(s.id, "porsiKecil", e.target.value)
                          }
                          className={`w-full text-center bg-transparent text-xs text-black focus:outline-none focus:bg-emerald-50 py-0.5 rounded tabular-nums ${
                            inlineCellError?.cellKey === `t2-${s.id}-porsiKecil`
                              ? "ring-2 ring-rose-500 bg-rose-50"
                              : ""
                          }`}
                        />
                      </td>
                      <td
                        className="border border-black px-2 py-1 text-center align-middle"
                        style={{ backgroundColor: "#FFFFFF" }}
                      >
                        <input
                          id={`input-pm-alergi-besar-${s.id}`}
                          type="number"
                          min="0"
                          step="1"
                          value={numInputVal(s.alergiBesar)}
                          onKeyDown={(e) =>
                            handleTableNumericKeyDown(e, `t2-${s.id}-alergiBesar`, "tabel2")
                          }
                          onChange={(e) =>
                            handleCellChangeTable2(s.id, "alergiBesar", e.target.value)
                          }
                          className={`w-full text-center bg-transparent text-xs text-black focus:outline-none focus:bg-orange-50 py-0.5 rounded tabular-nums ${
                            inlineCellError?.cellKey === `t2-${s.id}-alergiBesar`
                              ? "ring-2 ring-rose-500 bg-rose-50"
                              : ""
                          }`}
                        />
                      </td>
                      <td
                        className="border border-black px-2 py-1 text-center align-middle"
                        style={{ backgroundColor: "#FFFFFF" }}
                      >
                        <input
                          id={`input-pm-alergi-kecil-${s.id}`}
                          type="number"
                          min="0"
                          step="1"
                          value={numInputVal(s.alergiKecil)}
                          onKeyDown={(e) =>
                            handleTableNumericKeyDown(e, `t2-${s.id}-alergiKecil`, "tabel2")
                          }
                          onChange={(e) =>
                            handleCellChangeTable2(s.id, "alergiKecil", e.target.value)
                          }
                          className={`w-full text-center bg-transparent text-xs text-black focus:outline-none focus:bg-orange-50 py-0.5 rounded tabular-nums ${
                            inlineCellError?.cellKey === `t2-${s.id}-alergiKecil`
                              ? "ring-2 ring-rose-500 bg-rose-50"
                              : ""
                          }`}
                        />
                      </td>
                      <td
                        className="border border-black px-2 py-1.5 text-center align-middle tabular-nums text-black"
                        style={{ backgroundColor: "#FFFFFF" }}
                      >
                        {rowTotal > 0 ? rowTotal : ""}
                      </td>
                    </tr>
                  );
                })}

                {/* Sub. Total Footer Row — Persis Gambar 2 (Kuning-Hijau-Oranye-Kuning) */}
                <tr>
                  <td
                    colSpan={2}
                    className="border border-black px-3 py-2 text-center font-bold text-black align-middle"
                    style={{ backgroundColor: "#FFFF00" }}
                  >
                    Sub. Total
                  </td>
                  <td
                    className="border border-black px-2 py-2 text-center font-bold text-black align-middle tabular-nums"
                    style={{ backgroundColor: "#1B9E4B" }}
                  >
                    {totalPorsiBesar}
                  </td>
                  <td
                    className="border border-black px-2 py-2 text-center font-bold text-black align-middle tabular-nums"
                    style={{ backgroundColor: "#1B9E4B" }}
                  >
                    {totalPorsiKecil}
                  </td>
                  <td
                    className="border border-black px-2 py-2 text-center font-bold text-black align-middle tabular-nums"
                    style={{ backgroundColor: "#FF6B00" }}
                  >
                    {totalAlergiBesar}
                  </td>
                  <td
                    className="border border-black px-2 py-2 text-center font-bold text-black align-middle tabular-nums"
                    style={{ backgroundColor: "#FF6B00" }}
                  >
                    {totalAlergiKecil}
                  </td>
                  <td
                    className="border border-black px-2 py-2 text-center font-bold text-black align-middle tabular-nums"
                    style={{ backgroundColor: "#FFFF00" }}
                  >
                    {totalPM}
                  </td>
                </tr>

                {/* RAB & Period Summary Rows */}
                <tr>
                  <td
                    colSpan={2}
                    className="border border-black px-3 py-2 text-left font-bold text-emerald-950 align-middle"
                    style={{ backgroundColor: "#ECFDF5" }}
                  >
                    <div>ESTIMASI RAB HARIAN (H-{selectedDay} · {formattedActiveDateBanner})</div>
                    <div className="text-[10px] font-normal text-emerald-800">
                      Besar {formatIDR(settings.porsiBesarHarga)}/porsi · Kecil {formatIDR(settings.porsiKecilHarga)}/porsi (termasuk Sampel: {formatIDR(dailyBreakdown.rabSampel)})
                    </div>
                  </td>
                  <td
                    className="border border-black px-2 py-2 text-center font-bold font-mono text-emerald-900 align-middle"
                    style={{ backgroundColor: "#ECFDF5" }}
                  >
                    {formatIDR(rabPorsiBesar)}
                  </td>
                  <td
                    className="border border-black px-2 py-2 text-center font-bold font-mono text-emerald-900 align-middle"
                    style={{ backgroundColor: "#ECFDF5" }}
                  >
                    {formatIDR(rabPorsiKecil)}
                  </td>
                  <td
                    className="border border-black px-2 py-2 text-center font-bold font-mono text-orange-900 align-middle"
                    style={{ backgroundColor: "#FFF7ED" }}
                  >
                    {formatIDR(rabAlergiBesar)}
                  </td>
                  <td
                    className="border border-black px-2 py-2 text-center font-bold font-mono text-orange-900 align-middle"
                    style={{ backgroundColor: "#FFF7ED" }}
                  >
                    {formatIDR(rabAlergiKecil)}
                  </td>
                  <td
                    className="border border-black px-2 py-2 text-center font-extrabold font-mono text-emerald-950 align-middle"
                    style={{ backgroundColor: "#D1FAE5" }}
                  >
                    {formatIDR(totalRABHarian)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
        </fieldset>

        {/* Unified Auto Signature Block (always shown at bottom of printed/exported sheet) */}
        {profile && (
          <AutoSignatureBlock
            profile={profile}
            docKey="penerima"
            dateText={activeDateStr ? formatIndonesianDate(activeDateStr) : undefined}
          />
        )}
      </div>

      {/* Classification & Unit Cost Configuration (No Print) */}
      <fieldset
        id="pm-rab-settings"
        disabled={isLocked}
        className={`bg-white rounded-xl sm:rounded-2xl border border-slate-200 p-3 sm:p-5 space-y-3 sm:space-y-4 no-print ${isLocked ? "opacity-80" : ""}`}
      >
        <div className="flex items-start gap-2.5 text-xs text-indigo-800">
          <AlertTriangle className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <span className="font-bold text-slate-800 text-sm">
              Pedoman Klasifikasi Jenis Porsi &amp; Harga Satuan (Juknis BGN 2025):
            </span>
            <p className="text-slate-600">
              Atur harga satuan porsi dan pilih kelompok sasaran (termasuk <strong>Sampel</strong>) yang masuk ke kalkulasi RAB, Food Cost, dan Nota Pesanan.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* PORSI KECIL CONFIG CARD */}
          <div className="bg-slate-50/70 p-4 rounded-2xl border border-slate-200 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <span className="px-2.5 py-1 bg-indigo-50 text-indigo-700 text-xs font-bold rounded-lg uppercase tracking-wider self-start border border-indigo-100">
                Porsi Kecil
              </span>
              <div className="flex items-center gap-1.5 text-xs text-slate-600 font-semibold">
                <span>Target Rp</span>
                <input
                  id="input-harga-kecil"
                  type="number"
                  value={settings.porsiKecilHarga}
                  min="0"
                  onChange={(e) =>
                    updateSetting("porsiKecilHarga", Math.max(0, parseInt(e.target.value, 10) || 0))
                  }
                  className="w-24 px-2 py-1 border border-slate-300 rounded-lg text-center text-xs font-extrabold text-emerald-700 bg-white focus:outline-none focus:border-emerald-500 font-mono"
                />
                <span>/ porsi</span>
              </div>
            </div>

            <div className="text-xs text-slate-600 leading-relaxed bg-white p-3 rounded-xl border border-slate-200/80">
              <span className="font-bold text-slate-700 block mb-1">Klasifikasi Sasaran Terpilih:</span>
              <p className="text-slate-500 text-[11px]">
                {porsiKecilLabels || "Belum ada sasaran terpilih."}
              </p>
            </div>

            <div>
              <button
                type="button"
                onClick={() => setShowKecilSasaranEditor(!showKecilSasaranEditor)}
                className="w-full flex items-center justify-between px-3 py-2 bg-indigo-50 hover:bg-indigo-100/80 text-indigo-700 rounded-xl text-[11px] font-bold transition cursor-pointer"
              >
                <span className="flex items-center gap-1">
                  <Settings className="w-3.5 h-3.5" />
                  Pilih Klasifikasi Sasaran Porsi Kecil
                </span>
                {showKecilSasaranEditor ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>

              {showKecilSasaranEditor && (
                <div className="mt-2 p-3 bg-white border border-slate-200 rounded-xl grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] max-h-[210px] overflow-y-auto">
                  {activeSasaran.map((s) => {
                    const isChecked = settings.porsiKecilSasaranIds.includes(s.id);
                    return (
                      <label
                        key={s.id}
                        className={`flex items-center gap-2 p-1.5 rounded-lg border cursor-pointer transition ${
                          isChecked
                            ? "bg-indigo-50/50 border-indigo-200 text-indigo-950 font-semibold"
                            : "border-slate-100 text-slate-600 hover:bg-slate-50"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => handleToggleKecilSasaran(s.id)}
                          className="rounded text-indigo-600 focus:ring-indigo-500 w-3.5 h-3.5"
                        />
                        <span className="truncate">{s.label}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* PORSI BESAR CONFIG CARD */}
          <div className="bg-slate-50/70 p-4 rounded-2xl border border-slate-200 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <span className="px-2.5 py-1 bg-cyan-50 text-cyan-700 text-xs font-bold rounded-lg uppercase tracking-wider self-start border border-cyan-100">
                Porsi Besar
              </span>
              <div className="flex items-center gap-1.5 text-xs text-slate-600 font-semibold">
                <span>Target Rp</span>
                <input
                  id="input-harga-besar"
                  type="number"
                  value={settings.porsiBesarHarga}
                  min="0"
                  onChange={(e) =>
                    updateSetting("porsiBesarHarga", Math.max(0, parseInt(e.target.value, 10) || 0))
                  }
                  className="w-24 px-2 py-1 border border-slate-300 rounded-lg text-center text-xs font-extrabold text-emerald-700 bg-white focus:outline-none focus:border-emerald-500 font-mono"
                />
                <span>/ porsi</span>
              </div>
            </div>

            <div className="text-xs text-slate-600 leading-relaxed bg-white p-3 rounded-xl border border-slate-200/80">
              <span className="font-bold text-slate-700 block mb-1">Klasifikasi Sasaran Terpilih:</span>
              <p className="text-slate-500 text-[11px]">
                {porsiBesarLabels || "Belum ada sasaran terpilih."}
              </p>
            </div>

            <div>
              <button
                type="button"
                onClick={() => setShowBesarSasaranEditor(!showBesarSasaranEditor)}
                className="w-full flex items-center justify-between px-3 py-2 bg-cyan-50 hover:bg-cyan-100/80 text-cyan-700 rounded-xl text-[11px] font-bold transition cursor-pointer"
              >
                <span className="flex items-center gap-1">
                  <Settings className="w-3.5 h-3.5" />
                  Pilih Klasifikasi Sasaran Porsi Besar
                </span>
                {showBesarSasaranEditor ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>

              {showBesarSasaranEditor && (
                <div className="mt-2 p-3 bg-white border border-slate-200 rounded-xl grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] max-h-[210px] overflow-y-auto">
                  {activeSasaran.map((s) => {
                    const isChecked = settings.porsiBesarSasaranIds.includes(s.id);
                    return (
                      <label
                        key={s.id}
                        className={`flex items-center gap-2 p-1.5 rounded-lg border cursor-pointer transition ${
                          isChecked
                            ? "bg-cyan-50/50 border-cyan-200 text-cyan-950 font-semibold"
                            : "border-slate-100 text-slate-600 hover:bg-slate-50"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => handleToggleBesarSasaran(s.id)}
                          className="rounded text-cyan-600 focus:ring-cyan-500 w-3.5 h-3.5"
                        />
                        <span className="truncate">{s.label}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </fieldset>

      {/* Visual Save & Lock Status Indicator */}
      <SaveLockStatusBar
        saveSync={saveSync}
        lockInfo={{
          isLocked,
          label: isLocked ? "Hari Terkunci" : "Mode Edit Terbuka",
        }}
        variant="banner"
        className="no-print"
      />

      {/* Bottom Save Action Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs no-print">
        <div className="text-xs text-slate-600">
          <strong className="text-slate-900 block">
            {isOnboardingStep && !pmSavedDone
              ? "Sudah selesai menyesuaikan seluruh data Penerima Manfaat?"
              : "Simpan & Sinkronkan Data Penerima Manfaat"}
          </strong>
          <span>
            Total aktif Hari Ke-{selectedDay}:{" "}
            <strong className="text-indigo-700 tabular-nums">
              {totalPM.toLocaleString("id-ID")} porsi
            </strong>{" "}
            ({activeUraian.length} unit pada Tabel 1).
          </span>
        </div>
        <button
          type="button"
          id="btn-save-pm-bottom"
          disabled={isSavingPM || isLocked}
          onClick={handleSavePmClick}
          className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-extrabold flex items-center justify-center gap-2 transition cursor-pointer whitespace-nowrap shadow-xs"
        >
          <Save className="w-4 h-4" />
          <span>
            {isSavingPM
              ? "Menyimpan Data PM..."
              : isOnboardingStep && !pmSavedDone
                ? "Simpan Data PM & Selesai"
                : "Simpan Data Penerima Manfaat"}
          </span>
        </button>
      </div>

    </div>
  );
}
