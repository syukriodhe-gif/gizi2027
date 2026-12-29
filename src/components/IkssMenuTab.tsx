/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { NOTIF_MESSAGES } from "../lib/notifications";
import {
  Camera,
  Image as ImageIcon,
  Download,
  Trash2,
  RotateCcw,
  RotateCw,
  ClipboardList,
  Check,
  CheckCircle2,
  Layers,
  AlertCircle,
  X,
  Upload,
  Send,
  Cloud,
  CloudOff,
  Loader2,
  LayoutGrid,
  Table2,
  Pencil,
  Plus,
  Minus,
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  Archive,
  ArrowRight,
  Lock,
  Eye,
  Scissors,
  Crop,
  RefreshCw,
  Users,
} from "lucide-react";
import * as XLSX from "xlsx";
import {
  DEFAULT_UNIFIED_KOP_CONFIG,
  FoodCostDay,
  HariPM,
  IkssDailyPostMeta,
  IkssDataState,
  IkssDayOverride,
  IkssIdentityOverride,
  IkssWorksheetConfig,
  MasterMenu,
  MasterMenuScheduleConfig,
  SPPGProfile,
  SavedDocArchive,
  SavedDocArchiveWorksheet,
  TKPIItem,
  UnifiedKopConfig,
  WorksheetChoiceItem,
} from "../types";
import { calculateDay, createTkpiMap } from "../utils/calc";
import { isIsoDateString } from "../utils/datePools";
import {
  SASARAN_KATEGORI_LIST,
  composeMenuName,
  ensureMasterMenuPlans,
  findCurrentPlanningDay,
  formatIndonesianDate,
  generateScheduleDates,
  getActiveScheduleBounds,
  getInputtedBaseCategoriesAcrossAllDaysPM,
  getInputtedCategoriesAcrossAllDaysPM,
  getPlanSasaranIdsForDate,
  isDateLockedInList,
  normalizeMenuItem,
  resolveEffectivePmSasaranList,
  resolvePlannedDates,
  resolveSasaranPmFromTable2,
  stripAlergiPrefix,
  validateDateAgainstActivePeriod,
} from "../utils/menuSchedule";
import { TARGET_AKG_LIMITS } from "../tkpiData";
import {
  compressMenuPhoto,
  IkssPhotoMeta,
  loadIkssPhotoMetaLocal,
  loadIkssPhotosFromCloudDetailed,
  loadIkssPhotosLocal,
  mergeIkssPhotosNonDestructive,
  rotatePhotoDataUrl90,
  saveIkssPhotoMetaLocal,
  saveIkssPhotosLocal,
  saveIkssPhotosToCloud,
} from "../utils/ikssPhotoStore";
import { KopSuratRenderHeader, LogoCrop } from "./KopSuratConfigSection";
import AutoSignatureBlock from "./AutoSignatureBlock";
import UniformWorkingDayPanel from "./UniformWorkingDayPanel";
import type { WorkspaceSaveSyncProps } from "./SaveLockStatusBar";
import { readScopedWorkspaceStorage } from "../lib/workspaceBackup";
import WordDownloadControl, { WordOrientation, WordPaperSize } from "./WordDownloadControl";
import { generateIkssDocxBlob, IkssWordWorksheet } from "../lib/wordExport";
import WeeklyFoodGalleryModal, { WeeklyGalleryItem } from "./WeeklyFoodGalleryModal";
import ImageCropModal from "./ImageCropModal";

interface IkssMenuTabProps {
  profile: SPPGProfile;
  isLocked?: boolean;
  onToggleLock?: (nextLocked: boolean) => void | Promise<void>;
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
  globalPlannedDates?: string[];
  globalScheduleConfig?: MasterMenuScheduleConfig;
  todayIso?: string;
  foodCostDays: FoodCostDay[];
  tkpiList: TKPIItem[];
  harianPM: HariPM[];
  masterMenu: MasterMenu;
  ikssData: IkssDataState;
  setIkssData: React.Dispatch<React.SetStateAction<IkssDataState>>;
  kopLine1: string;
  kopLine2: string;
  kopLine3: string;
  kopLine4: string;
  leftLogo: string;
  rightLogo: string;
  leftLogoCrop?: LogoCrop;
  rightLogoCrop?: LogoCrop;
  kopConfig?: UnifiedKopConfig;
  paperSize?: "A4" | "F4";
  bumbuPct?: number;
  cloudUserId?: string;
  isCloudActive?: boolean;
  onSaveToArchive?: (archive: SavedDocArchive) => void;
  onGoToArsip?: () => void;
  saveSync?: WorkspaceSaveSyncProps;
}

const DEFAULT_FC_TYPES: string[] = ["Basah", "3B-Basah"];
const DEFAULT_SASARAN_IDS: string[] = ["anak_balita", "anak_balita_13_59"];

const STANDARD_FOOD_COST_TYPES: Array<{
  id: FoodCostDay["jenisMenu"];
  label: string;
}> = [
  { id: "Basah", label: "Menu Utama (Standar)" },
  { id: "Alergi", label: "Menu Khusus Alergi" },
  { id: "Kering", label: "Menu Alternatif / Paket" },
  { id: "MP-ASI", label: "Menu MP-ASI" },
  { id: "3B-Basah", label: "Menu 3B (Standar)" },
  { id: "3B-Alergi", label: "Menu 3B (Alergi)" },
  { id: "3B-Kering", label: "Menu 3B (Alternatif)" },
];

const FC_TYPE_LABEL_MAP = new Map<string, string>(
  STANDARD_FOOD_COST_TYPES.map((t) => [t.id, t.label])
);

const PORSI_KECIL_IDS = new Set([
  "tk_paud_lb",
  "sd_kelas_1_3",
  "anak_balita",
  "anak_balita_13_59",
  "balita_6_11",
]);

const PORSI_BESAR_IDS = new Set([
  "sd_kelas_4_6",
  "smp_mts_smplb",
  "sma_smk_ma",
  "pendidik",
  "tenaga_kependidikan",
  "ibu_hamil",
  "ibu_menyusui",
]);

interface AkgPresetTarget {
  label: string;
  energi: number;
  protein: number;
  lemak: number;
  kh: number;
  serat: number;
}

const SASARAN_AKG_REF: Record<string, AkgPresetTarget> = {
  balita_6_11: {
    label: "Rujukan AKG 30-35%",
    energi: Math.round(
      (TARGET_AKG_LIMITS.balita_6_11.energiMin + TARGET_AKG_LIMITS.balita_6_11.energiMax) / 2
    ),
    protein: TARGET_AKG_LIMITS.balita_6_11.proteinMin,
    lemak: TARGET_AKG_LIMITS.balita_6_11.lemakMin,
    kh: TARGET_AKG_LIMITS.balita_6_11.khMin,
    serat: 2.5,
  },
  anak_balita: {
    label: "Rujukan AKG 30-35%",
    energi: Math.round(
      (TARGET_AKG_LIMITS.anak_balita.energiMin + TARGET_AKG_LIMITS.anak_balita.energiMax) / 2
    ),
    protein: TARGET_AKG_LIMITS.anak_balita.proteinMin,
    lemak: TARGET_AKG_LIMITS.anak_balita.lemakMin,
    kh: TARGET_AKG_LIMITS.anak_balita.khMin,
    serat: 4.5,
  },
  anak_balita_13_59: {
    label: "Rujukan AKG 20-25%",
    energi: Math.round(
      (TARGET_AKG_LIMITS.balita.energiMin + TARGET_AKG_LIMITS.balita.energiMax) / 2
    ),
    protein: TARGET_AKG_LIMITS.balita.proteinMin,
    lemak: TARGET_AKG_LIMITS.balita.lemakMin,
    kh: TARGET_AKG_LIMITS.balita.khMin,
    serat: 4.8,
  },
  tk_paud_lb: {
    label: "Rujukan AKG 20-25%",
    energi: Math.round(
      (TARGET_AKG_LIMITS.tk_paud.energiMin + TARGET_AKG_LIMITS.tk_paud.energiMax) / 2
    ),
    protein: TARGET_AKG_LIMITS.tk_paud.proteinMin,
    lemak: TARGET_AKG_LIMITS.tk_paud.lemakMin,
    kh: TARGET_AKG_LIMITS.tk_paud.khMin,
    serat: 5.0,
  },
  sd_kelas_1_3: {
    label: "Rujukan AKG 20-25%",
    energi: Math.round(
      (TARGET_AKG_LIMITS.sd_kecil.energiMin + TARGET_AKG_LIMITS.sd_kecil.energiMax) / 2
    ),
    protein: TARGET_AKG_LIMITS.sd_kecil.proteinMin,
    lemak: TARGET_AKG_LIMITS.sd_kecil.lemakMin,
    kh: TARGET_AKG_LIMITS.sd_kecil.khMin,
    serat: 5.8,
  },
  sd_kelas_4_6: {
    label: "Rujukan AKG 30-35%",
    energi: Math.round(
      (TARGET_AKG_LIMITS.sd_besar.energiMin + TARGET_AKG_LIMITS.sd_besar.energiMax) / 2
    ),
    protein: TARGET_AKG_LIMITS.sd_besar.proteinMin,
    lemak: TARGET_AKG_LIMITS.sd_besar.lemakMin,
    kh: TARGET_AKG_LIMITS.sd_besar.khMin,
    serat: 8.5,
  },
  smp_mts_smplb: {
    label: "Rujukan AKG 30-35%",
    energi: Math.round(
      (TARGET_AKG_LIMITS.smp.energiMin + TARGET_AKG_LIMITS.smp.energiMax) / 2
    ),
    protein: TARGET_AKG_LIMITS.smp.proteinMin,
    lemak: TARGET_AKG_LIMITS.smp.lemakMin,
    kh: TARGET_AKG_LIMITS.smp.khMin,
    serat: 10.0,
  },
  sma_smk_ma: {
    label: "Rujukan AKG 30-35%",
    energi: Math.round(
      (TARGET_AKG_LIMITS.sma.energiMin + TARGET_AKG_LIMITS.sma.energiMax) / 2
    ),
    protein: TARGET_AKG_LIMITS.sma.proteinMin,
    lemak: TARGET_AKG_LIMITS.sma.lemakMin,
    kh: TARGET_AKG_LIMITS.sma.khMin,
    serat: 10.5,
  },
  pendidik: {
    label: "Rujukan AKG 30-35%",
    energi: Math.round(
      (TARGET_AKG_LIMITS.pendidik.energiMin + TARGET_AKG_LIMITS.pendidik.energiMax) / 2
    ),
    protein: TARGET_AKG_LIMITS.pendidik.proteinMin,
    lemak: TARGET_AKG_LIMITS.pendidik.lemakMin,
    kh: TARGET_AKG_LIMITS.pendidik.khMin,
    serat: 10.5,
  },
  tenaga_kependidikan: {
    label: "Rujukan AKG 30-35%",
    energi: Math.round(
      (TARGET_AKG_LIMITS.tenaga_pendidikan.energiMin + TARGET_AKG_LIMITS.tenaga_pendidikan.energiMax) / 2
    ),
    protein: TARGET_AKG_LIMITS.tenaga_pendidikan.proteinMin,
    lemak: TARGET_AKG_LIMITS.tenaga_pendidikan.lemakMin,
    kh: TARGET_AKG_LIMITS.tenaga_pendidikan.khMin,
    serat: 10.5,
  },
  ibu_hamil: {
    label: "Rujukan AKG 30-35%",
    energi: Math.round(
      (TARGET_AKG_LIMITS.bumil.energiMin + TARGET_AKG_LIMITS.bumil.energiMax) / 2
    ),
    protein: TARGET_AKG_LIMITS.bumil.proteinMin,
    lemak: TARGET_AKG_LIMITS.bumil.lemakMin,
    kh: TARGET_AKG_LIMITS.bumil.khMin,
    serat: 11.0,
  },
  ibu_menyusui: {
    label: "Rujukan AKG 30-35%",
    energi: Math.round(
      (TARGET_AKG_LIMITS.busui.energiMin + TARGET_AKG_LIMITS.busui.energiMax) / 2
    ),
    protein: TARGET_AKG_LIMITS.busui.proteinMin,
    lemak: TARGET_AKG_LIMITS.busui.lemakMin,
    kh: TARGET_AKG_LIMITS.busui.khMin,
    serat: 11.5,
  },
  sampel: {
    label: "Rujukan AKG Standar",
    energi: Math.round(
      (TARGET_AKG_LIMITS.sd_besar.energiMin + TARGET_AKG_LIMITS.sd_besar.energiMax) / 2
    ),
    protein: TARGET_AKG_LIMITS.sd_besar.proteinMin,
    lemak: TARGET_AKG_LIMITS.sd_besar.lemakMin,
    kh: TARGET_AKG_LIMITS.sd_besar.khMin,
    serat: 8.5,
  },
};

const QUICK_PRESETS: Array<{
  id: string;
  label: string;
  title: string;
  sasaranIds: string[];
  foodCostTypes: string[];
}> = [
  {
    id: "balita",
    label: "Balita 12-23 Bln / Balita",
    title: "BALITA 12-23 BULAN/BALITA",
    sasaranIds: ["anak_balita", "anak_balita_13_59"],
    foodCostTypes: ["Basah", "3B-Basah"],
  },
  {
    id: "porsi_kecil",
    label: "Porsi Kecil Gabungan",
    title: "PAUD/TK, SD 1-3 & BALITA (PORSI KECIL)",
    sasaranIds: ["tk_paud_lb", "sd_kelas_1_3", "anak_balita", "anak_balita_13_59"],
    foodCostTypes: ["Basah", "3B-Basah"],
  },
  {
    id: "porsi_besar",
    label: "Porsi Besar Gabungan",
    title: "SD 4-6, SMP, SMA/SMK & PENDIDIK (PORSI BESAR)",
    sasaranIds: [
      "sd_kelas_4_6",
      "smp_mts_smplb",
      "sma_smk_ma",
      "pendidik",
      "tenaga_kependidikan",
    ],
    foodCostTypes: ["Basah"],
  },
  {
    id: "3b",
    label: "Ibu Hamil & Menyusui (3B)",
    title: "IBU HAMIL & IBU MENYUSUI (3B)",
    sasaranIds: ["ibu_hamil", "ibu_menyusui"],
    foodCostTypes: ["3B-Basah", "Basah"],
  },
  {
    id: "mpasi",
    label: "MP-ASI (6-11 Bln)",
    title: "BALITA 6-11 BULAN (MP-ASI)",
    sasaranIds: ["balita_6_11"],
    foodCostTypes: ["MP-ASI", "3B-Basah"],
  },
  {
    id: "all",
    label: "Semua Kategori",
    title: "SEMUA KATEGORI PENERIMA MANFAAT",
    sasaranIds: SASARAN_KATEGORI_LIST.map((s) => s.id),
    foodCostTypes: STANDARD_FOOD_COST_TYPES.map((t) => t.id),
  },
];

function formatIndoFullDate(dateStr?: string): string {
  if (!dateStr) return "-";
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
}

function formatShortTimestamp(iso?: string): string {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    const months = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return `${d.getDate()} ${months[d.getMonth()]} ${hh}.${mm}`;
  } catch {
    return "";
  }
}

function derivePeriodeBulanLabel(dates: string[]): string {
  const valid = (dates || []).filter((d) => /^\d{4}-\d{2}-\d{2}/.test(d || ""));
  if (valid.length === 0) {
    const now = new Date();
    return now
      .toLocaleDateString("id-ID", { month: "long", year: "numeric" })
      .toUpperCase();
  }
  const months = [
    "JANUARI",
    "FEBRUARI",
    "MARET",
    "APRIL",
    "MEI",
    "JUNI",
    "JULI",
    "AGUSTUS",
    "SEPTEMBER",
    "OKTOBER",
    "NOVEMBER",
    "DESEMBER",
  ];
  const parsed = valid.map((d) => {
    const [y, m] = d.split("-").map(Number);
    return { y, m: m - 1 };
  });
  const first = parsed[0];
  const last = parsed[parsed.length - 1];
  if (first.y === last.y && first.m === last.m) {
    return `${months[first.m]} ${first.y}`;
  }
  if (first.y === last.y) {
    return `${months[first.m]} SD ${months[last.m]} ${first.y}`;
  }
  return `${months[first.m]} ${first.y} SD ${months[last.m]} ${last.y}`;
}

function formatDec1(val: number): string {
  if (!Number.isFinite(val)) return "0.0";
  return (Math.round(val * 10) / 10).toFixed(1);
}

function parseNonNegativeNumber(
  raw: string,
  opts: { integer?: boolean; label: string }
): { valid: boolean; value: number; error?: string } {
  const trimmed = raw.trim().replace(",", ".");
  if (trimmed === "") return { valid: true, value: 0 };
  if (trimmed.startsWith("-")) {
    return { valid: false, value: 0, error: `${opts.label} tidak boleh negatif.` };
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num)) {
    return { valid: false, value: 0, error: `${opts.label} harus berupa angka valid.` };
  }
  if (num < 0) {
    return { valid: false, value: 0, error: `${opts.label} tidak boleh negatif.` };
  }
  if (opts.integer && !Number.isInteger(num)) {
    return {
      valid: false,
      value: Math.floor(num),
      error: `${opts.label} harus berupa bilangan bulat.`,
    };
  }
  return {
    valid: true,
    value: opts.integer ? Math.round(num) : Math.round(num * 100) / 100,
  };
}

type IkssNumericField = "energi" | "protein" | "lemak" | "kh" | "serat" | "jumlahManfaat";
type IkssAkgNumericField = "energi" | "protein" | "lemak" | "kh" | "serat";

interface GiziRowDraft {
  tanggal: string;
  namaMenu: string;
  energi: string;
  protein: string;
  lemak: string;
  kh: string;
  serat: string;
  jumlahManfaat: string;
}

const NUTRIENT_FIELD_LABELS: Record<IkssNumericField, string> = {
  energi: "Energi (kkal)",
  protein: "Protein (gram)",
  lemak: "Lemak (gram)",
  kh: "Karbohidrat (gram)",
  serat: "Serat (gram)",
  jumlahManfaat: "Jumlah PM",
};

interface DailyNutritionValues {
  energi: number;
  protein: number;
  lemak: number;
  kh: number;
  serat: number;
  hasNutrition: boolean;
}

const EMPTY_NUTRITION: DailyNutritionValues = {
  energi: 0,
  protein: 0,
  lemak: 0,
  kh: 0,
  serat: 0,
  hasNutrition: false,
};

function inferFoodCostTypesForSasaranIds(sasaranIds: string[]): string[] {
  const types = new Set<string>();
  const hasMpAsi = sasaranIds.includes("balita_6_11");
  const hasTigaB = sasaranIds.some((id) =>
    ["anak_balita", "anak_balita_13_59", "ibu_hamil", "ibu_menyusui"].includes(id)
  );
  const hasSekolah = sasaranIds.some((id) =>
    [
      "tk_paud_lb",
      "sd_kelas_1_3",
      "sd_kelas_4_6",
      "smp_mts_smplb",
      "sma_smk_ma",
      "pendidik",
      "tenaga_kependidikan",
    ].includes(id)
  );
  if (hasSekolah) types.add("Basah");
  if (hasTigaB) {
    types.add("3B-Basah");
    types.add("Basah");
  }
  if (hasMpAsi) {
    types.add("MP-ASI");
    types.add("3B-Basah");
  }
  if (types.size === 0) types.add("Basah");
  return Array.from(types);
}

export default function IkssMenuTab({
  profile,
  isLocked: isLockedProp = false,
  onToggleLock,
  lockedDateKeys = [],
  onToggleDateLock,
  onWorksheetChoicesChange,
  isScheduleLocked = false,
  lockedMaxDay,
  onActiveDayChange,
  onToggleScheduleLock,
  onOpenGlobalScheduleConfig,
  globalPlannedDates,
  globalScheduleConfig,
  todayIso,
  foodCostDays,
  tkpiList,
  harianPM,
  masterMenu,
  ikssData,
  setIkssData,
  kopLine1,
  kopLine2,
  kopLine3,
  kopLine4,
  leftLogo,
  rightLogo,
  leftLogoCrop,
  rightLogoCrop,
  kopConfig = DEFAULT_UNIFIED_KOP_CONFIG,
  paperSize = "A4",
  bumbuPct = 10,
  cloudUserId = "local",
  isCloudActive = false,
  onSaveToArchive,
  onGoToArsip,
  saveSync,
}: IkssMenuTabProps) {
  const [subView, setSubView] = useState<"nilai_gizi" | "foto_menu">(
    ikssData.activeSubView === "foto_menu" ? "foto_menu" : "nilai_gizi"
  );
  const [wordPaperSize, setWordPaperSize] = useState<WordPaperSize>(paperSize);
  useEffect(() => {
    setWordPaperSize(paperSize);
  }, [paperSize]);

  const normalizedMenu = useMemo(
    () => ensureMasterMenuPlans(masterMenu, profile?.periodeDates),
    [masterMenu, profile?.periodeDates]
  );

  const effectiveDates = useMemo(
    () => resolvePlannedDates(profile?.periodeDates, normalizedMenu.scheduleConfig),
    [profile?.periodeDates, normalizedMenu.scheduleConfig]
  );

  const effectivePeriodDates = useMemo(
    () =>
      globalPlannedDates && globalPlannedDates.length > 0
        ? globalPlannedDates
        : effectiveDates,
    [globalPlannedDates, effectiveDates]
  );

  const effectiveScheduleConfig = useMemo(
    () => globalScheduleConfig || normalizedMenu.scheduleConfig,
    [globalScheduleConfig, normalizedMenu.scheduleConfig]
  );

  const activePeriodBounds = useMemo(
    () => getActiveScheduleBounds(effectivePeriodDates, effectiveScheduleConfig),
    [effectivePeriodDates, effectiveScheduleConfig]
  );

  const [selectedDay, setSelectedDay] = useState<number>(() =>
    findCurrentPlanningDay(effectiveDates, todayIso)
  );
  const selectedDayRef = useRef<number>(selectedDay);
  selectedDayRef.current = selectedDay;
  const ikssDatesKey = effectiveDates.join("|");
  const prevIkssDatesRef = useRef<string[]>(effectiveDates);
  const prevIkssSigRef = useRef<string>(ikssDatesKey);
  const prevIkssTodayRef = useRef<string | undefined>(todayIso);
  useEffect(() => {
    if (effectiveDates.length === 0) return;
    const sigChanged = prevIkssSigRef.current !== ikssDatesKey;
    const todayChanged = prevIkssTodayRef.current !== todayIso;
    if (!sigChanged && !todayChanged) return;
    const currentIso =
      prevIkssDatesRef.current[selectedDayRef.current - 1] ||
      effectiveDates[selectedDayRef.current - 1] ||
      "";
    prevIkssDatesRef.current = effectiveDates;
    prevIkssSigRef.current = ikssDatesKey;
    prevIkssTodayRef.current = todayIso;
    if (currentIso && effectiveDates.includes(currentIso)) {
      const mappedDay = effectiveDates.indexOf(currentIso) + 1;
      if (mappedDay !== selectedDayRef.current) {
        setSelectedDay(mappedDay);
      }
      return;
    }
    setSelectedDay(findCurrentPlanningDay(effectiveDates, todayIso));
  }, [ikssDatesKey, todayIso]);

  const isDayLocked = useCallback(
    (dayNum: number): boolean =>
      Boolean(isLockedProp) ||
      isDateLockedInList(lockedDateKeys, effectiveDates, dayNum),
    [isLockedProp, lockedDateKeys, effectiveDates]
  );
  const isActiveDayLocked = isDayLocked(selectedDay);
  const isLocked = isActiveDayLocked;
  const [photoViewMode, setPhotoViewMode] = useState<"tabel" | "kartu">("kartu");
  const [photoFilter, setPhotoFilter] = useState<"semua" | "diposting" | "draft" | "belum">("semua");
  const [showCategoryDrawer, setShowCategoryDrawer] = useState(true);
  const [worksheetDisplayMode, setWorksheetDisplayMode] = useState<"all" | "focused">("all");

  // Localized async photo map (IndexedDB + chunked Cloud) so uploading never re-renders App.tsx
  const [photoMap, setPhotoMap] = useState<Record<string, string>>({});
  const [photosHydrated, setPhotosHydrated] = useState(false);
  const [processingDays, setProcessingDays] = useState<Record<string, boolean>>({});
  const [dragOverDay, setDragOverDay] = useState<string | null>(null);
  const [bulkProgress, setBulkProgress] = useState<{ current: number; total: number } | null>(null);
  const [syncState, setSyncState] = useState<"idle" | "saving" | "synced" | "local_only">("idle");
  const [photoBanner, setPhotoBanner] = useState<{ type: "success" | "error" | "info"; text: string } | null>(null);

  // Multi-worksheet active focus (for Foto Menu card editor & category drawer)
  const [activeWorksheetId, setActiveWorksheetId] = useState<string>("default");
  const [savedArchiveNotice, setSavedArchiveNotice] = useState<string | null>(null);

  // Lightbox, weekly gallery, crop editor & inline menu / full table editor state
  const [lightboxTarget, setLightboxTarget] = useState<{ wsId: string; hariKe: number } | null>(null);
  const [isWeeklyGalleryOpen, setIsWeeklyGalleryOpen] = useState(false);
  const [cropPhotoTarget, setCropPhotoTarget] = useState<{
    wsPhotoGroupKey: string;
    hariKe: number;
    photoSrc: string;
  } | null>(null);
  const [isTableEditMode, setIsTableEditMode] = useState(false);
  const [isEditingIdentity, setIsEditingIdentity] = useState(false);
  const [editingAkgWsId, setEditingAkgWsId] = useState<string | null>(null);
  const [confirmResetAllEdits, setConfirmResetAllEdits] = useState(false);

  // Per-row Pencil edit for IKSS Nilai Gizi (scoped `${wsId}__${hariKe}`)
  const [editingGiziKey, setEditingGiziKey] = useState<string | null>(null);
  const [giziRowDraft, setGiziRowDraft] = useState<GiziRowDraft>({
    tanggal: "",
    namaMenu: "",
    energi: "",
    protein: "",
    lemak: "",
    kh: "",
    serat: "",
    jumlahManfaat: "",
  });
  const [giziRowErrors, setGiziRowErrors] = useState<Record<string, string>>({});

  // Smooth string draft & validation error map for global table edit mode & AKG inputs
  const [bulkCellDrafts, setBulkCellDrafts] = useState<Record<string, string>>({});
  const [bulkCellErrors, setBulkCellErrors] = useState<Record<string, string>>({});

  // Per-row Pencil edit for IKSS Foto Menu (scoped `${wsId}__${hariKe}`)
  const [editingMenuKey, setEditingMenuKey] = useState<string | null>(null);
  const [editDateDraft, setEditDateDraft] = useState("");
  const [editSppgDraft, setEditSppgDraft] = useState("");
  const [editIdSppgDraft, setEditIdSppgDraft] = useState("");
  const [editMenuDraft, setEditMenuDraft] = useState("");
  const [editCaptionDraft, setEditCaptionDraft] = useState("");
  const [fotoDateError, setFotoDateError] = useState<string | null>(null);


  const photoMapRef = useRef<Record<string, string>>(photoMap);
  photoMapRef.current = photoMap;
  const photoMetaRef = useRef<IkssPhotoMeta>({
    dirtyKeys: [],
    tombstones: {},
    photoUpdatedAt: {},
  });
  const cloudSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bulkInputRef = useRef<HTMLInputElement | null>(null);

  const showNotice = useCallback((type: "success" | "error" | "info", text: string) => {
    setPhotoBanner({ type, text });
  }, []);

  const guardUnlocked = useCallback(() => {
    if (!isLocked) return true;
    showNotice(
      "info",
      `Tanggal Hari ${selectedDay} pada Menu IKSS sedang terkunci. Klik "Terkunci (H-${selectedDay}) · Buka Kunci" atau pilih tanggal lain.`
    );
    return false;
  }, [isLocked, selectedDay, showNotice]);

  const guardDayUnlocked = useCallback(
    (dayNum: number) => {
      if (!isDayLocked(dayNum)) return true;
      showNotice(
        "info",
        `Tanggal Hari ${dayNum} pada Menu IKSS sedang terkunci dan dilindungi dari perubahan. Buka kunci Hari ${dayNum} terlebih dahulu jika ingin mengedit.`
      );
      return false;
    },
    [isDayLocked, showNotice]
  );

  useEffect(() => {
    if (isLocked) {
      setIsTableEditMode(false);
      setIsEditingIdentity(false);
      setEditingAkgWsId(null);
      setConfirmResetAllEdits(false);
      setEditingGiziKey(null);
      setEditingMenuKey(null);
      setGiziRowErrors({});
      setFotoDateError(null);
      setBulkCellDrafts({});
      setBulkCellErrors({});
      setDragOverDay(null);
    }
  }, [isLocked]);

  const getPhotoBusyKey = useCallback(
    (wsPhotoGroupKey: string, hariKe: number) => `${wsPhotoGroupKey}__${hariKe}`,
    []
  );

  const getDirtyPhotoKeysStorageKey = useCallback(
    (scope: string) => `sisper_ikss_dirty_photos_${scope || "local"}`,
    []
  );

  const readDirtyPhotoKeys = useCallback(
    (scope: string): Set<string> => {
      try {
        const raw = window.localStorage.getItem(getDirtyPhotoKeysStorageKey(scope));
        if (!raw) return new Set();
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return new Set(parsed.filter((item): item is string => typeof item === "string" && item.length > 0));
        }
      } catch {}
      return new Set();
    },
    [getDirtyPhotoKeysStorageKey]
  );

  const writeDirtyPhotoKeys = useCallback(
    (scope: string, keys: Set<string>) => {
      try {
        const storageKey = getDirtyPhotoKeysStorageKey(scope);
        if (keys.size === 0) {
          window.localStorage.removeItem(storageKey);
        } else {
          window.localStorage.setItem(storageKey, JSON.stringify(Array.from(keys)));
        }
      } catch {}
    },
    [getDirtyPhotoKeysStorageKey]
  );

  // Hydrate photos asynchronously from IndexedDB (photos + meta/tombstones) + Cloud (Supabase + Server Backup)
  useEffect(() => {
    let cancelled = false;
    const scope = cloudUserId || "local";

    const hydrate = async () => {
      const [localPhotos, localMeta] = await Promise.all([
        loadIkssPhotosLocal(scope),
        loadIkssPhotoMetaLocal(scope),
      ]);
      const legacyPhotos =
        ikssData.photos && typeof ikssData.photos === "object" ? ikssData.photos : {};
      const hasLegacy = Object.keys(legacyPhotos).length > 0;

      const mergedLocal: Record<string, string> = { ...legacyPhotos, ...localPhotos };
      const dirtySet = new Set<string>(localMeta.dirtyKeys || []);
      const photoUpdatedAt: Record<string, number> = { ...(localMeta.photoUpdatedAt || {}) };
      const tombstones: Record<string, number> = { ...(localMeta.tombstones || {}) };
      if (hasLegacy) {
        Object.keys(legacyPhotos).forEach((k) => {
          if (!localPhotos[k]) {
            dirtySet.add(k);
            photoUpdatedAt[k] = photoUpdatedAt[k] || Date.now();
          }
        });
      }
      const nextLocalMeta: IkssPhotoMeta = {
        dirtyKeys: Array.from(dirtySet),
        tombstones,
        photoUpdatedAt,
      };
      photoMetaRef.current = nextLocalMeta;

      if (!cancelled) {
        setPhotoMap(mergedLocal);
        setPhotosHydrated(true);
      }

      if (hasLegacy) {
        await Promise.all([
          saveIkssPhotosLocal(scope, mergedLocal),
          saveIkssPhotoMetaLocal(scope, nextLocalMeta),
        ]);
        // Strip heavy base64 blobs from App.tsx ikssData state once safely persisted in IndexedDB
        if (!cancelled) {
          setIkssData((prev) => {
            if (!prev.photos || Object.keys(prev.photos).length === 0) return prev;
            const migratedPosts: Record<string, IkssDailyPostMeta> = { ...(prev.dailyPosts || {}) };
            Object.keys(prev.photos).forEach((k) => {
              if (!migratedPosts[k]) {
                migratedPosts[k] = { posted: true, postedAt: new Date().toISOString() };
              }
            });
            return { ...prev, photos: {}, dailyPosts: migratedPosts };
          });
        }
      }

      if (cloudUserId && cloudUserId !== "local") {
        const cloudRes = await loadIkssPhotosFromCloudDetailed(cloudUserId);
        if (cancelled) return;

        if (cloudRes.sourceFound) {
          const mergedResult = mergeIkssPhotosNonDestructive(
            mergedLocal,
            nextLocalMeta,
            cloudRes.photos,
            {
              tombstones: cloudRes.tombstones,
              photoUpdatedAt: cloudRes.photoUpdatedAt,
            }
          );
          const mergedMeta: IkssPhotoMeta = {
            dirtyKeys: mergedResult.keysNeedingUpload,
            tombstones: mergedResult.mergedTombstones,
            photoUpdatedAt: mergedResult.mergedPhotoUpdatedAt,
          };
          photoMetaRef.current = mergedMeta;
          setPhotoMap(mergedResult.mergedPhotos);
          await Promise.all([
            saveIkssPhotosLocal(scope, mergedResult.mergedPhotos),
            saveIkssPhotoMetaLocal(scope, mergedMeta),
          ]);

          if (mergedResult.keysNeedingUpload.length > 0 && isCloudActive) {
            setSyncState("saving");
            saveIkssPhotosToCloud(cloudUserId, mergedResult.mergedPhotos, mergedMeta)
              .then(async (res) => {
                if (res?.ok) {
                  const cleanMeta: IkssPhotoMeta = { ...photoMetaRef.current, dirtyKeys: [] };
                  photoMetaRef.current = cleanMeta;
                  await saveIkssPhotoMetaLocal(scope, cleanMeta);
                  setSyncState("synced");
                  window.dispatchEvent(new CustomEvent("sisper:local-ikss-photos-synced"));
                } else {
                  setSyncState("local_only");
                }
              })
              .catch(() => {
                setSyncState("local_only");
              });
          } else {
            setSyncState("synced");
          }
        } else if (Object.keys(mergedLocal).length > 0 && isCloudActive) {
          // Cloud has no photo record yet — push local photos safely so they survive cache clear / other devices
          setSyncState("saving");
          saveIkssPhotosToCloud(cloudUserId, mergedLocal, nextLocalMeta)
            .then(async (res) => {
              if (res?.ok) {
                const cleanMeta: IkssPhotoMeta = { ...photoMetaRef.current, dirtyKeys: [] };
                photoMetaRef.current = cleanMeta;
                await saveIkssPhotoMetaLocal(scope, cleanMeta);
                setSyncState("synced");
                window.dispatchEvent(new CustomEvent("sisper:local-ikss-photos-synced"));
              } else {
                setSyncState("local_only");
              }
            })
            .catch(() => {
              setSyncState("local_only");
            });
        }
      }
    };

    hydrate();
    return () => {
      cancelled = true;
    };
  }, [cloudUserId, isCloudActive]);

  // Listen for live cross-device IKSS photo updates triggered by __sync_meta (non-destructive merge)
  useEffect(() => {
    if (!isCloudActive || !cloudUserId || cloudUserId === "local") return;
    const scope = cloudUserId || "local";
    const onRemotePhotoRefresh = async () => {
      try {
        const cloudRes = await loadIkssPhotosFromCloudDetailed(cloudUserId);
        if (!cloudRes.sourceFound) return;
        const mergedResult = mergeIkssPhotosNonDestructive(
          photoMapRef.current,
          photoMetaRef.current,
          cloudRes.photos,
          {
            tombstones: cloudRes.tombstones,
            photoUpdatedAt: cloudRes.photoUpdatedAt,
          }
        );
        const nextMeta: IkssPhotoMeta = {
          dirtyKeys: mergedResult.keysNeedingUpload,
          tombstones: mergedResult.mergedTombstones,
          photoUpdatedAt: mergedResult.mergedPhotoUpdatedAt,
        };
        photoMetaRef.current = nextMeta;
        setPhotoMap(mergedResult.mergedPhotos);
        await Promise.all([
          saveIkssPhotosLocal(scope, mergedResult.mergedPhotos),
          saveIkssPhotoMetaLocal(scope, nextMeta),
        ]);
      } catch {}
    };
    window.addEventListener("sisper:remote-ikss-photos-refresh", onRemotePhotoRefresh);
    return () => {
      window.removeEventListener("sisper:remote-ikss-photos-refresh", onRemotePhotoRefresh);
    };
  }, [cloudUserId, isCloudActive]);

  // Also migrate any legacy inline photos that arrive later after cloud hydration
  const legacyPhotoCount = ikssData.photos ? Object.keys(ikssData.photos).length : 0;
  useEffect(() => {
    if (legacyPhotoCount === 0) return;
    const legacyPhotos = ikssData.photos || {};
    const scope = cloudUserId || "local";
    const nowMs = Date.now();
    const merged = { ...legacyPhotos, ...photoMapRef.current };
    const nextDirty = new Set<string>(photoMetaRef.current.dirtyKeys || []);
    const nextUpdatedAt = { ...(photoMetaRef.current.photoUpdatedAt || {}) };
    Object.keys(legacyPhotos).forEach((k) => {
      if (!photoMapRef.current[k]) {
        nextDirty.add(k);
        nextUpdatedAt[k] = nowMs;
      }
    });
    const nextMeta: IkssPhotoMeta = {
      dirtyKeys: Array.from(nextDirty),
      tombstones: { ...(photoMetaRef.current.tombstones || {}) },
      photoUpdatedAt: nextUpdatedAt,
    };
    photoMetaRef.current = nextMeta;
    setPhotoMap(merged);
    Promise.all([
      saveIkssPhotosLocal(scope, merged),
      saveIkssPhotoMetaLocal(scope, nextMeta),
    ]).then(() => {
      if (isCloudActive && cloudUserId && cloudUserId !== "local") {
        saveIkssPhotosToCloud(cloudUserId, merged, nextMeta)
          .then(async (res) => {
            if (res?.ok) {
              const cleanMeta: IkssPhotoMeta = { ...photoMetaRef.current, dirtyKeys: [] };
              photoMetaRef.current = cleanMeta;
              await saveIkssPhotoMetaLocal(scope, cleanMeta);
              setSyncState("synced");
              window.dispatchEvent(new CustomEvent("sisper:local-ikss-photos-synced"));
            }
          })
          .catch(() => {});
      }
    });
    setIkssData((prev) => {
      if (!prev.photos || Object.keys(prev.photos).length === 0) return prev;
      const migratedPosts: Record<string, IkssDailyPostMeta> = { ...(prev.dailyPosts || {}) };
      Object.keys(prev.photos).forEach((k) => {
        if (!migratedPosts[k]) {
          migratedPosts[k] = { posted: true, postedAt: new Date().toISOString() };
        }
      });
      return { ...prev, photos: {}, dailyPosts: migratedPosts };
    });
  }, [legacyPhotoCount, cloudUserId, isCloudActive]);

  const persistPhotos = useCallback(
    async (
      nextPhotos: Record<string, string>,
      immediateCloud = true,
      changedKeys?: string[],
      deletedKeys?: string[]
    ): Promise<{ cloudOk: boolean; error?: string }> => {
      const scope = cloudUserId || "local";
      const nowMs = Date.now();
      setSyncState("saving");

      const dirtySet = new Set<string>(photoMetaRef.current.dirtyKeys || []);
      const nextTombstones: Record<string, number> = { ...(photoMetaRef.current.tombstones || {}) };
      const nextUpdatedAt: Record<string, number> = { ...(photoMetaRef.current.photoUpdatedAt || {}) };

      if (changedKeys && changedKeys.length > 0) {
        changedKeys.forEach((k) => {
          if (!k) return;
          dirtySet.add(k);
          if (nextPhotos[k]) {
            nextUpdatedAt[k] = nowMs;
            delete nextTombstones[k];
          }
        });
      }
      if (deletedKeys && deletedKeys.length > 0) {
        deletedKeys.forEach((k) => {
          if (!k) return;
          dirtySet.add(k);
          nextTombstones[k] = nowMs;
          delete nextUpdatedAt[k];
        });
      }

      const nextMeta: IkssPhotoMeta = {
        dirtyKeys: Array.from(dirtySet),
        tombstones: nextTombstones,
        photoUpdatedAt: nextUpdatedAt,
      };
      photoMetaRef.current = nextMeta;

      await Promise.all([
        saveIkssPhotosLocal(scope, nextPhotos),
        saveIkssPhotoMetaLocal(scope, nextMeta),
      ]);

      if (!cloudUserId || cloudUserId === "local") {
        setSyncState("local_only");
        return { cloudOk: false };
      }

      if (cloudSyncTimerRef.current) {
        clearTimeout(cloudSyncTimerRef.current);
        cloudSyncTimerRef.current = null;
      }

      const pushAndMark = async () => {
        const res = await saveIkssPhotosToCloud(cloudUserId, nextPhotos, photoMetaRef.current);
        if (res.ok) {
          const syncedSet = new Set(changedKeys || []);
          (deletedKeys || []).forEach((dk) => syncedSet.add(dk));
          const remainingDirty = (photoMetaRef.current.dirtyKeys || []).filter(
            (dk) => !syncedSet.has(dk) && !(res.ok && syncedSet.size === 0)
          );
          const cleanMeta: IkssPhotoMeta = {
            ...photoMetaRef.current,
            dirtyKeys: syncedSet.size > 0 ? remainingDirty : [],
          };
          photoMetaRef.current = cleanMeta;
          await saveIkssPhotoMetaLocal(scope, cleanMeta);
          setSyncState("synced");
          try {
            window.dispatchEvent(new CustomEvent("sisper:local-ikss-photos-synced"));
          } catch {}
        } else {
          setSyncState("local_only");
        }
        return { cloudOk: res.ok, error: res.error };
      };

      if (immediateCloud) {
        return pushAndMark();
      }

      cloudSyncTimerRef.current = setTimeout(() => {
        cloudSyncTimerRef.current = null;
        void pushAndMark();
      }, 450);
      return { cloudOk: true };
    },
    [cloudUserId]
  );

  // Flush pending photo sync & retry offline dirty keys on background, online, or unmount
  useEffect(() => {
    const scope = cloudUserId || "local";
    const flushOrRetryCloud = async () => {
      if (!cloudUserId || cloudUserId === "local") return;
      const hasPendingTimer = Boolean(cloudSyncTimerRef.current);
      const localMeta = photoMetaRef.current;
      if (!hasPendingTimer && (localMeta.dirtyKeys?.length || 0) === 0) return;

      if (cloudSyncTimerRef.current) {
        clearTimeout(cloudSyncTimerRef.current);
        cloudSyncTimerRef.current = null;
      }
      setSyncState("saving");
      const res = await saveIkssPhotosToCloud(
        cloudUserId,
        photoMapRef.current,
        photoMetaRef.current
      ).catch(() => ({ ok: false }));
      if (res.ok) {
        const cleanMeta: IkssPhotoMeta = { ...photoMetaRef.current, dirtyKeys: [] };
        photoMetaRef.current = cleanMeta;
        await saveIkssPhotoMetaLocal(scope, cleanMeta);
        setSyncState("synced");
        try {
          window.dispatchEvent(new CustomEvent("sisper:local-ikss-photos-synced"));
        } catch {}
      } else {
        setSyncState("local_only");
      }
    };

    const onOnline = () => {
      void flushOrRetryCloud();
    };
    const onPageHide = () => {
      void flushOrRetryCloud();
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden" || document.visibilityState === "visible") {
        void flushOrRetryCloud();
      }
    };

    window.addEventListener("online", onOnline);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("sisper:supabase-auth-connected", onOnline);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("sisper:supabase-auth-connected", onOnline);
      document.removeEventListener("visibilitychange", onVisibility);
      if (cloudSyncTimerRef.current) {
        clearTimeout(cloudSyncTimerRef.current);
        cloudSyncTimerRef.current = null;
        if (cloudUserId && cloudUserId !== "local") {
          void saveIkssPhotosToCloud(
            cloudUserId,
            photoMapRef.current,
            photoMetaRef.current
          ).catch(() => {});
        }
      }
    };
  }, [cloudUserId]);

  const availableBaseCategoriesFromPM = useMemo(
    () => getInputtedBaseCategoriesAcrossAllDaysPM(harianPM),
    [harianPM]
  );

  const availableBaseCategoryIdSet = useMemo(
    () => new Set(availableBaseCategoriesFromPM.map((c) => c.id)),
    [availableBaseCategoriesFromPM]
  );

  const availableAllCategoriesFromPM = useMemo(
    () => getInputtedCategoriesAcrossAllDaysPM(harianPM),
    [harianPM]
  );

  const inputtedPmCountByCategoryId = useMemo(() => {
    const map: Record<
      string,
      { standar: number; alergi: number; total: number; kecil: number; besar: number }
    > = {};
    const effectiveList = resolveEffectivePmSasaranList(harianPM, selectedDay);
    effectiveList.forEach((row) => {
      if (!row || !row.id) return;
      const pK = Number(row.porsiKecil) || 0;
      const pB = Number(row.porsiBesar) || 0;
      const aK = Number(row.alergiKecil) || 0;
      const aB = Number(row.alergiBesar) || 0;
      const standar = pK + pB;
      const alergi = aK + aB;
      map[row.id] = {
        standar,
        alergi,
        total: standar + alergi,
        kecil: pK + aK,
        besar: pB + aB,
      };
    });
    return map;
  }, [harianPM, selectedDay]);

  const totalInputtedPmSelectedDay = useMemo(
    () =>
      availableBaseCategoriesFromPM.reduce(
        (sum, cat) => sum + (inputtedPmCountByCategoryId[cat.id]?.total || 0),
        0
      ),
    [availableBaseCategoriesFromPM, inputtedPmCountByCategoryId]
  );

  const hasAlergiPmInTabel2 = useMemo(
    () => availableAllCategoriesFromPM.some((c) => !!c.isAlergi),
    [availableAllCategoriesFromPM]
  );

  const hasTigaBPmInTabel2 = useMemo(
    () =>
      availableBaseCategoriesFromPM.some(
        (c) => c.group === "tigaB" || c.group === "mpAsi"
      ),
    [availableBaseCategoriesFromPM]
  );

  const hasMpAsiPmInTabel2 = useMemo(
    () => availableBaseCategoryIdSet.has("balita_6_11"),
    [availableBaseCategoryIdSet]
  );

  const availableFoodCostTypes = useMemo(() => {
    return STANDARD_FOOD_COST_TYPES.filter((t) => {
      if (t.id === "Alergi" || t.id === "3B-Alergi") {
        return hasAlergiPmInTabel2 || populatedFcTypesCheckEarly(t.id);
      }
      if (t.id === "MP-ASI") {
        return hasMpAsiPmInTabel2 || populatedFcTypesCheckEarly(t.id);
      }
      if (t.id === "3B-Basah" || t.id === "3B-Kering") {
        return hasTigaBPmInTabel2 || populatedFcTypesCheckEarly(t.id);
      }
      return true;
    });
    function populatedFcTypesCheckEarly(typeId: FoodCostDay["jenisMenu"]) {
      return foodCostDays.some(
        (d) =>
          d.jenisMenu === typeId &&
          ((d.porsiBesarBahan || []).some((b) => (b.beratBB || 0) > 0 && b.nama?.trim()) ||
            (d.porsiKecilBahan || []).some((b) => (b.beratBB || 0) > 0 && b.nama?.trim()) ||
            (d.categoryEntries || []).some((ce) =>
              (ce.bahanList || []).some((b) => (b.beratBB || 0) > 0 && b.nama?.trim())
            ))
      );
    }
  }, [hasAlergiPmInTabel2, hasMpAsiPmInTabel2, hasTigaBPmInTabel2, foodCostDays]);

  const availableQuickPresets = useMemo(() => {
    if (availableBaseCategoryIdSet.size === 0) return [];
    const availableFcIdSet = new Set(availableFoodCostTypes.map((t) => t.id));
    return QUICK_PRESETS.map((preset) => {
      const nextIds =
        preset.id === "all"
          ? availableBaseCategoriesFromPM.map((s) => s.id)
          : preset.sasaranIds.filter((id) => availableBaseCategoryIdSet.has(id));
      const nextFcTypes = preset.foodCostTypes.filter((t) =>
        availableFcIdSet.has(t as FoodCostDay["jenisMenu"])
      );
      return {
        ...preset,
        sasaranIds: nextIds,
        foodCostTypes:
          nextFcTypes.length > 0 ? nextFcTypes : [availableFoodCostTypes[0]?.id || "Basah"],
      };
    }).filter((preset) => preset.sasaranIds.length > 0);
  }, [availableBaseCategoryIdSet, availableBaseCategoriesFromPM, availableFoodCostTypes]);

  // Base fallback selections for default worksheet
  const selectedFoodCostTypes = useMemo(() => {
    if (ikssData.selectedFoodCostTypes && ikssData.selectedFoodCostTypes.length > 0) {
      return ikssData.selectedFoodCostTypes;
    }
    const availableFcIdSet = new Set(availableFoodCostTypes.map((t) => t.id));
    const filteredDefault = DEFAULT_FC_TYPES.filter((t) =>
      availableFcIdSet.has(t as FoodCostDay["jenisMenu"])
    );
    return filteredDefault.length > 0 ? filteredDefault : ["Basah"];
  }, [ikssData.selectedFoodCostTypes, availableFoodCostTypes]);

  const selectedSasaranIds = useMemo(() => {
    if (availableBaseCategoryIdSet.size === 0) {
      return [];
    }
    const raw =
      ikssData.selectedSasaranIds && ikssData.selectedSasaranIds.length > 0
        ? ikssData.selectedSasaranIds
        : DEFAULT_SASARAN_IDS;
    const valid = raw.filter((id) => availableBaseCategoryIdSet.has(id));
    if (valid.length > 0) return valid;
    return availableBaseCategoriesFromPM.slice(0, 2).map((c) => c.id);
  }, [ikssData.selectedSasaranIds, availableBaseCategoryIdSet, availableBaseCategoriesFromPM]);

  const tkpiMap = useMemo(() => createTkpiMap(tkpiList), [tkpiList]);

  // Read any custom Food Cost tables stored by FoodCostTab (scoped to tenant UID)
  const customFcTables = useMemo(() => {
    try {
      const raw = readScopedWorkspaceStorage("sppg_custom_fc_tables_v1", cloudUserId);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [] as any[];
  }, [foodCostDays, cloudUserId]);

  const autoPeriodeBulan = useMemo(
    () => derivePeriodeBulanLabel(effectiveDates),
    [effectiveDates]
  );
  const displayPeriodeBulan = (
    ikssData.customPeriodeLabel?.trim() || autoPeriodeBulan
  ).toUpperCase();

  // Synchronize row count automatically with effective scheduled dates (or fallback to 10)
  const baseAutoDays = Math.min(
    62,
    effectiveDates.length > 0
      ? effectiveDates.length
      : Math.max(harianPM?.length || 0, 10)
  );

  // Effective SPPG identity (defaults to Profil SPPG, editable directly inside IKSS)
  const effectiveIdentity = useMemo(() => {
    const ov = ikssData.identityOverride || {};
    return {
      namaLembaga: ov.namaLembaga !== undefined ? ov.namaLembaga : profile.namaLembaga || "",
      idSPPG: ov.idSPPG !== undefined ? ov.idSPPG : profile.idSPPG || "",
      alamat: ov.alamat !== undefined ? ov.alamat : profile.alamat || "",
      kabKota: ov.kabKota !== undefined ? ov.kabKota : profile.kabKota || "",
      provinsi: ov.provinsi !== undefined ? ov.provinsi : profile.provinsi || "",
      namaAhliGizi: ov.namaAhliGizi !== undefined ? ov.namaAhliGizi : profile.namaAhliGizi || "",
      noHpSPPI: ov.noHpSPPI !== undefined ? ov.noHpSPPI : profile.noHpSPPI || "",
    };
  }, [ikssData.identityOverride, profile]);

  const hasIdentityOverride = useMemo(() => {
    const ov = ikssData.identityOverride;
    return Boolean(ov && Object.keys(ov).length > 0);
  }, [ikssData.identityOverride]);

  // Pre-index FoodCostDays & HarianPM by hariKe for O(1) lookup
  const fcByDay = useMemo(() => {
    const map = new Map<number, FoodCostDay[]>();
    for (let i = 0; i < foodCostDays.length; i++) {
      const fc = foodCostDays[i];
      if (!fc) continue;
      const list = map.get(fc.hariKe);
      if (list) list.push(fc);
      else map.set(fc.hariKe, [fc]);
    }
    return map;
  }, [foodCostDays]);

  const pmByDay = useMemo(() => {
    const map = new Map<number, HariPM>();
    for (let i = 0; i < harianPM.length; i++) {
      const h = harianPM[i];
      if (h) map.set(h.hariKe, h);
    }
    return map;
  }, [harianPM]);

  const populatedFcTypes = useMemo(() => {
    const set = new Set<string>();
    const activeDateSet = new Set(effectiveDates.filter((d) => isIsoDateString(d)));
    foodCostDays.forEach((d) => {
      const targetDate = effectiveDates[(d.hariKe || 1) - 1] || "";
      if (isIsoDateString(d.tanggal) && isIsoDateString(targetDate) && d.tanggal !== targetDate) {
        return;
      }
      const hasKategoriData =
        d.activeMode === "kategori" &&
        (d.categoryEntries || []).some((ce) =>
          (ce.bahanList || []).some((b) => (b.beratBB || 0) > 0 && b.nama?.trim())
        );
      const hasData =
        hasKategoriData ||
        (d.porsiBesarBahan || []).some((b) => (b.beratBB || 0) > 0 && b.nama?.trim()) ||
        (d.porsiKecilBahan || []).some((b) => (b.beratBB || 0) > 0 && b.nama?.trim());
      if (hasData) set.add(d.jenisMenu);
    });
    customFcTables.forEach((t: any) => {
      if (isIsoDateString(t.tanggal) && activeDateSet.size > 0 && !activeDateSet.has(t.tanggal)) {
        return;
      }
      if (Array.isArray(t.bahanList) && t.bahanList.some((b: any) => (b.beratBB || 0) > 0)) {
        set.add(`custom:${t.id}`);
      }
    });
    return set;
  }, [foodCostDays, customFcTables, effectiveDates]);

  const worksheetConfigs: IkssWorksheetConfig[] = useMemo(() => {
    if (ikssData.worksheetConfigs && ikssData.worksheetConfigs.length > 0) {
      if (availableBaseCategoryIdSet.size === 0) {
        return ikssData.worksheetConfigs.slice(0, 1).map((ws) => ({
          ...ws,
          sasaranIds: [],
          foodCostTypes:
            ws.foodCostTypes && ws.foodCostTypes.length > 0 ? ws.foodCostTypes : ["Basah"],
        }));
      }
      const filtered = ikssData.worksheetConfigs
        .map((ws) => {
          const validIds = (ws.sasaranIds || []).filter((id) =>
            availableBaseCategoryIdSet.has(id)
          );
          if (validIds.length === 0) return null;
          return {
            ...ws,
            sasaranIds: validIds,
            foodCostTypes:
              ws.foodCostTypes && ws.foodCostTypes.length > 0
                ? ws.foodCostTypes
                : inferFoodCostTypesForSasaranIds(validIds),
          };
        })
        .filter((ws): ws is IkssWorksheetConfig => Boolean(ws));

      if (filtered.length > 0) return filtered;

      const firstCat = availableBaseCategoriesFromPM[0];
      return [
        {
          ...ikssData.worksheetConfigs[0],
          sasaranIds: firstCat ? [firstCat.id] : [],
          foodCostTypes: firstCat
            ? inferFoodCostTypesForSasaranIds([firstCat.id])
            : ["Basah"],
        },
      ];
    }
    return [
      {
        id: "default",
        title: ikssData.customCategoryTitle || "",
        sasaranIds: selectedSasaranIds,
        foodCostTypes: selectedFoodCostTypes,
        customDayCount: ikssData.customDayCount,
        akgOverride: ikssData.akgOverride,
      },
    ];
  }, [
    ikssData.worksheetConfigs,
    ikssData.customCategoryTitle,
    ikssData.customDayCount,
    ikssData.akgOverride,
    selectedSasaranIds,
    selectedFoodCostTypes,
    availableBaseCategoryIdSet,
    availableBaseCategoriesFromPM,
  ]);

  useEffect(() => {
    if (!worksheetConfigs.some((w) => w.id === activeWorksheetId)) {
      setActiveWorksheetId(worksheetConfigs[0]?.id || "default");
    }
  }, [worksheetConfigs, activeWorksheetId]);

  const dailyPosts = ikssData.dailyPosts || {};
  const dayOverrides = ikssData.dayOverrides || {};

  const worksheetsComputed = useMemo(() => {
    const usedPhotoGroupKeys = new Set<string>();
    return worksheetConfigs.map((wsConfig) => {
      const wsSasaranIds = wsConfig.sasaranIds;
      const wsFcTypes = wsConfig.foodCostTypes;
      const wsSasaranSet = new Set(wsSasaranIds);
      const wsFcTypeSet = new Set(wsFcTypes);

      const matchedPreset = availableQuickPresets.find(
        (p) =>
          p.sasaranIds.length === wsSasaranIds.length &&
          p.sasaranIds.every((id) => wsSasaranSet.has(id))
      );
      const autoCategoryTitle = matchedPreset
        ? matchedPreset.title
        : (() => {
            const sourceList =
              availableBaseCategoriesFromPM.length > 0
                ? availableBaseCategoriesFromPM
                : SASARAN_KATEGORI_LIST;
            const labels = sourceList
              .filter((s) => wsSasaranSet.has(s.id))
              .map((s) => s.shortLabel.toUpperCase());
            if (labels.length === 0) return "BELUM ADA KATEGORI PM";
            if (labels.length <= 3) return labels.join(" / ");
            return `${labels.slice(0, 3).join(", ")} +${labels.length - 3} LAINNYA`;
          })();

      const displayCategoryTitle = (wsConfig.title?.trim() || autoCategoryTitle).toUpperCase();
      const sorted = [...wsSasaranIds].sort().join("_");
      const baseGroupKey = sorted || "default";
      const photoGroupKey = usedPhotoGroupKeys.has(baseGroupKey)
        ? `${baseGroupKey}__ws_${wsConfig.id}`
        : baseGroupKey;
      usedPhotoGroupKeys.add(photoGroupKey);
      const totalDays = Math.min(
        62,
        Math.max(
          1,
          wsConfig.customDayCount !== undefined
            ? Math.max(baseAutoDays, wsConfig.customDayCount)
            : baseAutoDays
        )
      );

      const hasNonAlergiFc = wsFcTypes.some((t) => !t.toLowerCase().includes("alergi"));
      const hasAlergiFc = wsFcTypes.some((t) => t.toLowerCase().includes("alergi"));
      const hasMpAsiFc =
        wsFcTypes.some((t) => t === "MP-ASI") || wsSasaranSet.has("balita_6_11");
      const hasStandarFc = wsFcTypes.some(
        (t) =>
          t === "Basah" ||
          t === "Kering" ||
          t === "3B-Basah" ||
          t === "3B-Kering" ||
          t.startsWith("custom:")
      );

      const dietCompatiblePlans = (normalizedMenu.plans || []).filter((plan) => {
        if (plan.dietType === "Alergi") return hasAlergiFc;
        if (plan.dietType === "MP-ASI") return hasMpAsiFc;
        return hasStandarFc || (!hasAlergiFc && !hasMpAsiFc);
      });

      const baseDailyRows: Array<{
        hariKe: number;
        dateStr: string;
        formattedDate: string;
        autoNamaMenu: string;
        hasMasterMenu: boolean;
        pmKecilCount: number;
        pmBesarCount: number;
        jumlahManfaat: number;
        photoKey: string;
        legacyPhotoKey: string;
      }> = [];

      for (let i = 0; i < totalDays; i++) {
        const hariKe = i + 1;
        const dateStr = (effectiveDates[i] || "").trim();
        const isIsoDate = /^\d{4}-\d{2}-\d{2}/.test(dateStr);
        const formattedDate = isIsoDate
          ? formatIndonesianDate(dateStr) || formatIndoFullDate(dateStr)
          : `Hari Ke-${hariKe}`;

        const effectiveDaySasaran = resolveEffectivePmSasaranList(harianPM, hariKe);
        let pmKecilCount = 0;
        let pmBesarCount = 0;
        if (effectiveDaySasaran.length > 0) {
          for (let sIdx = 0; sIdx < effectiveDaySasaran.length; sIdx++) {
            const sas = effectiveDaySasaran[sIdx];
            if (!wsSasaranSet.has(sas.id)) continue;
            const pK = Number(sas.porsiKecil) || 0;
            const pB = Number(sas.porsiBesar) || 0;
            const aK = Number(sas.alergiKecil) || 0;
            const aB = Number(sas.alergiBesar) || 0;
            if (hasAlergiFc && !hasNonAlergiFc) {
              pmKecilCount += aK;
              pmBesarCount += aB;
            } else if (hasNonAlergiFc && !hasAlergiFc) {
              pmKecilCount += pK;
              pmBesarCount += pB;
            } else {
              pmKecilCount += pK + aK;
              pmBesarCount += pB + aB;
            }
          }
        }

        const masterMenuNames: string[] = [];
        const dayMatchingPlans = dietCompatiblePlans.filter((plan) => {
          if (wsSasaranIds.length === 0) return true;
          const planDateIds = getPlanSasaranIdsForDate(plan, effectiveDates, hariKe);
          return planDateIds.some(
            (id) => wsSasaranSet.has(id) || wsSasaranSet.has(stripAlergiPrefix(id))
          );
        });

        const collectNamesFromPlans = (targetPlans: typeof dietCompatiblePlans) => {
          for (let pIdx = 0; pIdx < targetPlans.length; pIdx++) {
            const rawDayItem = targetPlans[pIdx].days?.[i];
            if (!rawDayItem) continue;
            const composed = composeMenuName(normalizeMenuItem(rawDayItem)).trim();
            if (composed && !masterMenuNames.includes(composed)) {
              masterMenuNames.push(composed);
            }
          }
        };

        collectNamesFromPlans(dayMatchingPlans);

        if (masterMenuNames.length === 0 && worksheetConfigs.length === 1) {
          collectNamesFromPlans(dietCompatiblePlans);
          if (masterMenuNames.length === 0) {
            collectNamesFromPlans(normalizedMenu.plans || []);
          }
        }

        if (masterMenuNames.length === 0) {
          const matchedFc = (fcByDay.get(hariKe) || []).filter(
            (fc) =>
              wsFcTypeSet.has(fc.jenisMenu) &&
              (!isIsoDate || !fc.tanggal || fc.tanggal === dateStr)
          );
          for (let mIdx = 0; mIdx < matchedFc.length; mIdx++) {
            const fcName = (matchedFc[mIdx].namaMenu || "").trim();
            if (fcName && !masterMenuNames.includes(fcName)) {
              masterMenuNames.push(fcName);
            }
          }
        }

        const hasMasterMenu = masterMenuNames.length > 0;
        const autoNamaMenu = hasMasterMenu ? masterMenuNames.join(" | ") : "";
        const legacyPhotoKey = `${photoGroupKey}__day_${hariKe}`;
        const datePhotoKey = isIsoDate ? `${photoGroupKey}__date_${dateStr}` : legacyPhotoKey;

        baseDailyRows.push({
          hariKe,
          dateStr,
          formattedDate,
          autoNamaMenu,
          hasMasterMenu,
          pmKecilCount,
          pmBesarCount,
          jumlahManfaat: pmKecilCount + pmBesarCount,
          photoKey: datePhotoKey,
          legacyPhotoKey,
        });
      }

      const nutritionByDay = new Map<number, DailyNutritionValues>();
      if (subView === "nilai_gizi") {
        const hasKecilSelected = wsSasaranIds.some((id) => PORSI_KECIL_IDS.has(id));
        const hasBesarSelected = wsSasaranIds.some((id) => PORSI_BESAR_IDS.has(id));
        const hasSampelSelected = wsSasaranSet.has("sampel");

        for (let i = 0; i < baseDailyRows.length; i++) {
          const base = baseDailyRows[i];
          const { hariKe, pmKecilCount, pmBesarCount } = base;
          const matchedDays = (fcByDay.get(hariKe) || []).filter(
            (fc) =>
              wsFcTypeSet.has(fc.jenisMenu) &&
              (!isIsoDateString(base.dateStr) || !isIsoDateString(fc.tanggal) || fc.tanggal === base.dateStr)
          );

          const nutriSamples: Array<{
            energi: number;
            protein: number;
            lemak: number;
            kh: number;
            serat: number;
            weight: number;
          }> = [];

          for (let mIdx = 0; mIdx < matchedDays.length; mIdx++) {
            const fc = matchedDays[mIdx];

            if (
              fc.activeMode === "kategori" &&
              Array.isArray(fc.categoryEntries) &&
              fc.categoryEntries.length > 0
            ) {
              const isAlergi = fc.jenisMenu.toLowerCase().includes("alergi");
              const matchingEntries = fc.categoryEntries.filter((ce) =>
                (ce.sasaranIds || []).some((id) =>
                  isAlergi
                    ? wsSasaranSet.has(id) || wsSasaranSet.has(stripAlergiPrefix(id))
                    : wsSasaranSet.has(id)
                )
              );
              const targetEntries = matchingEntries.length > 0 ? matchingEntries : fc.categoryEntries;
              const dayPM = pmByDay.get(hariKe);

              for (let eIdx = 0; eIdx < targetEntries.length; eIdx++) {
                const ce = targetEntries[eIdx];
                const hasCeBahan = (ce.bahanList || []).some(
                  (b) => (Number(b.beratBB) || 0) > 0 && (b.nama?.trim() || b.tkpiId)
                );
                if (!hasCeBahan) continue;

                let cePm = 0;
                if (ce.customPmCount !== undefined) {
                  cePm = Math.max(0, Number(ce.customPmCount) || 0);
                } else if (dayPM?.sasaran) {
                  cePm = (ce.sasaranIds || []).reduce(
                    (sum, sId) =>
                      sum + resolveSasaranPmFromTable2(dayPM.sasaran, sId, ce.porsi, isAlergi, ["sampel"]),
                    0
                  );
                }

                const calcCat =
                  ce.porsi === "besar"
                    ? calculateDay(
                        ce.bahanList || [],
                        [],
                        Math.max(cePm, 1),
                        0,
                        ce.bufferPct ?? fc.bufferPct ?? 2.5,
                        tkpiMap,
                        fc.bumbuPct ?? bumbuPct
                      )
                    : calculateDay(
                        [],
                        ce.bahanList || [],
                        0,
                        Math.max(cePm, 1),
                        ce.bufferPct ?? fc.bufferPct ?? 2.5,
                        tkpiMap,
                        fc.bumbuPct ?? bumbuPct
                      );
                const nutCat = ce.porsi === "besar" ? calcCat.nutrisiPorsiBesar : calcCat.nutrisiPorsiKecil;
                nutriSamples.push({
                  energi: Number(nutCat.energi) || 0,
                  protein: Number(nutCat.protein) || 0,
                  lemak: Number(nutCat.lemak) || 0,
                  kh: Number(nutCat.kh) || 0,
                  serat: Number(nutCat.serat) || 0,
                  weight: Math.max(cePm, 1),
                });
              }
              continue;
            }

            const hasBesarBahan = (fc.porsiBesarBahan || []).some(
              (b) => (Number(b.beratBB) || 0) > 0 && (b.nama?.trim() || b.tkpiId)
            );
            const hasKecilBahan = (fc.porsiKecilBahan || []).some(
              (b) => (Number(b.beratBB) || 0) > 0 && (b.nama?.trim() || b.tkpiId)
            );
            if (!hasBesarBahan && !hasKecilBahan) continue;

            const calc = calculateDay(
              fc.porsiBesarBahan || [],
              fc.porsiKecilBahan || [],
              Math.max(pmBesarCount, 1),
              Math.max(pmKecilCount, 1),
              fc.bufferPct ?? 2.5,
              tkpiMap,
              fc.bumbuPct ?? bumbuPct
            );

            const toSample = (n: Record<string, number>, weight: number) => ({
              energi: Number(n.energi) || 0,
              protein: Number(n.protein) || 0,
              lemak: Number(n.lemak) || 0,
              kh: Number(n.kh) || 0,
              serat: Number(n.serat) || 0,
              weight,
            });

            const nKecil = calc.nutrisiPorsiKecil;
            const nBesar = calc.nutrisiPorsiBesar;
            const effKecilSelected =
              hasKecilSelected ||
              (hasSampelSelected && pmKecilCount > 0) ||
              (hasSampelSelected && !hasBesarSelected && pmBesarCount === 0);
            const effBesarSelected =
              hasBesarSelected ||
              (hasSampelSelected && pmBesarCount > 0) ||
              (hasSampelSelected && !hasKecilSelected && pmKecilCount === 0);

            if (effKecilSelected && effBesarSelected) {
              if (hasKecilBahan && hasBesarBahan) {
                const wK = pmKecilCount > 0 ? pmKecilCount : 1;
                const wB = pmBesarCount > 0 ? pmBesarCount : 1;
                const totalW = wK + wB;
                nutriSamples.push({
                  energi:
                    ((Number(nKecil.energi) || 0) * wK + (Number(nBesar.energi) || 0) * wB) /
                    totalW,
                  protein:
                    ((Number(nKecil.protein) || 0) * wK + (Number(nBesar.protein) || 0) * wB) /
                    totalW,
                  lemak:
                    ((Number(nKecil.lemak) || 0) * wK + (Number(nBesar.lemak) || 0) * wB) /
                    totalW,
                  kh: ((Number(nKecil.kh) || 0) * wK + (Number(nBesar.kh) || 0) * wB) / totalW,
                  serat:
                    ((Number(nKecil.serat) || 0) * wK + (Number(nBesar.serat) || 0) * wB) /
                    totalW,
                  weight: totalW,
                });
              } else if (hasKecilBahan) {
                nutriSamples.push(toSample(nKecil, Math.max(pmKecilCount, 1)));
              } else if (hasBesarBahan) {
                nutriSamples.push(toSample(nBesar, Math.max(pmBesarCount, 1)));
              }
            } else if (effKecilSelected) {
              if (hasKecilBahan) {
                nutriSamples.push(toSample(nKecil, Math.max(pmKecilCount, 1)));
              }
            } else if (effBesarSelected) {
              if (hasBesarBahan) {
                nutriSamples.push(toSample(nBesar, Math.max(pmBesarCount, 1)));
              }
            }
          }

          for (let cIdx = 0; cIdx < customFcTables.length; cIdx++) {
            const tbl = customFcTables[cIdx];
            if (!wsFcTypeSet.has(`custom:${tbl.id}`)) continue;
            if (!Array.isArray(tbl.bahanList) || tbl.bahanList.length === 0) continue;
            const hasCustomBahan = tbl.bahanList.some(
              (b: any) => (Number(b.beratBB) || 0) > 0 && (b.nama?.trim() || b.tkpiId)
            );
            if (!hasCustomBahan) continue;
            if (isIsoDateString(tbl.tanggal)) {
              if (!isIsoDateString(base.dateStr) || tbl.tanggal !== base.dateStr) continue;
            } else if (tbl.hariKe !== undefined && Number(tbl.hariKe) !== hariKe) {
              continue;
            } else if (isIsoDateString(base.dateStr) && matchedDays.length === 0) {
              continue;
            }
            const calc =
              tbl.porsi === "besar"
                ? calculateDay(
                    tbl.bahanList,
                    [],
                    Math.max(tbl.pmCount || 1, 1),
                    0,
                    tbl.bufferPct ?? 2.5,
                    tkpiMap,
                    bumbuPct
                  )
                : calculateDay(
                    [],
                    tbl.bahanList,
                    0,
                    Math.max(tbl.pmCount || 1, 1),
                    tbl.bufferPct ?? 2.5,
                    tkpiMap,
                    bumbuPct
                  );
            const nut = tbl.porsi === "besar" ? calc.nutrisiPorsiBesar : calc.nutrisiPorsiKecil;
            const eVal = Number(nut.energi) || 0;
            const pVal = Number(nut.protein) || 0;
            if (eVal > 0 || pVal > 0) {
              nutriSamples.push({
                energi: eVal,
                protein: pVal,
                lemak: Number(nut.lemak) || 0,
                kh: Number(nut.kh) || 0,
                serat: Number(nut.serat) || 0,
                weight: Math.max(tbl.pmCount || 1, 1),
              });
            }
          }

          if (nutriSamples.length > 0) {
            const sumW = nutriSamples.reduce((a, b) => a + b.weight, 0) || nutriSamples.length;
            nutritionByDay.set(hariKe, {
              energi: nutriSamples.reduce((a, b) => a + b.energi * b.weight, 0) / sumW,
              protein: nutriSamples.reduce((a, b) => a + b.protein * b.weight, 0) / sumW,
              lemak: nutriSamples.reduce((a, b) => a + b.lemak * b.weight, 0) / sumW,
              kh: nutriSamples.reduce((a, b) => a + b.kh * b.weight, 0) / sumW,
              serat: nutriSamples.reduce((a, b) => a + b.serat * b.weight, 0) / sumW,
              hasNutrition: true,
            });
          } else {
            nutritionByDay.set(hariKe, EMPTY_NUTRITION);
          }
        }
      }

      const dailyRows = baseDailyRows.map((row) => {
        const nut = nutritionByDay.get(row.hariKe) || EMPTY_NUTRITION;
        const legacyMeta = dailyPosts[row.legacyPhotoKey];
        const legacyOv = dayOverrides[row.legacyPhotoKey];
        const fallbackDayMeta = dailyPosts[`day_${row.hariKe}`];
        const legacyDateStr = legacyOv?.dateStr || legacyMeta?.dateStr;
        const canUseLegacyMeta =
          !row.dateStr ||
          !legacyDateStr ||
          legacyDateStr === row.dateStr;
        const canUseFallbackDayMeta =
          !row.dateStr ||
          !fallbackDayMeta?.dateStr ||
          fallbackDayMeta.dateStr === row.dateStr;
        const meta =
          dailyPosts[row.photoKey] ||
          (canUseLegacyMeta ? legacyMeta : undefined) ||
          (canUseFallbackDayMeta ? fallbackDayMeta : undefined);
        const ov =
          dayOverrides[row.photoKey] ||
          (canUseLegacyMeta ? legacyOv : undefined);

        const autoFormattedDate = row.formattedDate;
        const formattedDate = ov?.tanggal !== undefined ? ov.tanggal : autoFormattedDate;
        const namaMenu =
          ov?.namaMenu !== undefined
            ? ov.namaMenu
            : (meta?.customMenuName || "").trim() || row.autoNamaMenu;
        const namaSppg = ov?.namaSppg !== undefined ? ov.namaSppg : effectiveIdentity.namaLembaga;
        const idSppg = ov?.idSppg !== undefined ? ov.idSppg : effectiveIdentity.idSPPG;

        const energi = ov?.energi !== undefined ? ov.energi : nut.energi;
        const protein = ov?.protein !== undefined ? ov.protein : nut.protein;
        const lemak = ov?.lemak !== undefined ? ov.lemak : nut.lemak;
        const kh = ov?.kh !== undefined ? ov.kh : nut.kh;
        const serat = ov?.serat !== undefined ? ov.serat : nut.serat;
        const jumlahManfaat = ov?.jumlahManfaat !== undefined ? ov.jumlahManfaat : row.jumlahManfaat;

        const hasManualNutri =
          ov?.energi !== undefined ||
          ov?.protein !== undefined ||
          ov?.lemak !== undefined ||
          ov?.kh !== undefined ||
          ov?.serat !== undefined;

        const hasNutrition =
          nut.hasNutrition ||
          (hasManualNutri && (energi > 0 || protein > 0 || lemak > 0 || kh > 0 || serat > 0));

        const editedFields = {
          tanggal: ov?.tanggal !== undefined,
          namaMenu: ov?.namaMenu !== undefined || Boolean((meta?.customMenuName || "").trim()),
          namaSppg: ov?.namaSppg !== undefined,
          idSppg: ov?.idSppg !== undefined,
          energi: ov?.energi !== undefined,
          protein: ov?.protein !== undefined,
          lemak: ov?.lemak !== undefined,
          kh: ov?.kh !== undefined,
          serat: ov?.serat !== undefined,
          jumlahManfaat: ov?.jumlahManfaat !== undefined,
        };

        const isEdited = Object.values(editedFields).some(Boolean);

        return {
          ...row,
          autoFormattedDate,
          formattedDate,
          namaMenu,
          namaSppg,
          idSppg,
          caption: meta?.caption || "",
          autoEnergi: nut.energi,
          autoProtein: nut.protein,
          autoLemak: nut.lemak,
          autoKh: nut.kh,
          autoSerat: nut.serat,
          autoJumlahManfaat: row.jumlahManfaat,
          energi,
          protein,
          lemak,
          kh,
          serat,
          jumlahManfaat,
          hasNutrition,
          isEdited,
          editedFields,
        };
      });

      const autoAkg: AkgPresetTarget = (() => {
        const matched = wsSasaranIds.map((id) => SASARAN_AKG_REF[id]).filter(Boolean);
        if (matched.length === 0) {
          return {
            label: "Rujukan AKG 20-25%",
            energi: 350,
            protein: 10,
            lemak: 12,
            kh: 50,
            serat: 4.5,
          };
        }
        const isOnlySampel = wsSasaranIds.length === 1 && wsSasaranIds[0] === "sampel";
        const allKecil = wsSasaranIds.every((id) => PORSI_KECIL_IDS.has(id));
        const allBesar = wsSasaranIds.every((id) => PORSI_BESAR_IDS.has(id));
        const label = isOnlySampel
          ? SASARAN_AKG_REF.sampel.label
          : allKecil
          ? "Rujukan AKG 20-25%"
          : allBesar
          ? "Rujukan AKG 30-35%"
          : "Rujukan AKG Gabungan";
        const n = matched.length;
        return {
          label,
          energi: Math.round((matched.reduce((a, b) => a + b.energi, 0) / n) * 10) / 10,
          protein: Math.round((matched.reduce((a, b) => a + b.protein, 0) / n) * 10) / 10,
          lemak: Math.round((matched.reduce((a, b) => a + b.lemak, 0) / n) * 10) / 10,
          kh: Math.round((matched.reduce((a, b) => a + b.kh, 0) / n) * 10) / 10,
          serat: Math.round((matched.reduce((a, b) => a + b.serat, 0) / n) * 10) / 10,
        };
      })();

      const wsAkgOv = wsConfig.akgOverride;
      const effectiveAkg = {
        label: wsAkgOv?.label || autoAkg.label,
        energi: wsAkgOv?.energi !== undefined ? wsAkgOv.energi : autoAkg.energi,
        protein: wsAkgOv?.protein !== undefined ? wsAkgOv.protein : autoAkg.protein,
        lemak: wsAkgOv?.lemak !== undefined ? wsAkgOv.lemak : autoAkg.lemak,
        kh: wsAkgOv?.kh !== undefined ? wsAkgOv.kh : autoAkg.kh,
        serat: wsAkgOv?.serat !== undefined ? wsAkgOv.serat : autoAkg.serat,
      };

      const totalEnergi = dailyRows.reduce((s, r) => s + (r.hasNutrition ? r.energi : 0), 0);
      const totalProtein = dailyRows.reduce((s, r) => s + (r.hasNutrition ? r.protein : 0), 0);
      const totalLemak = dailyRows.reduce((s, r) => s + (r.hasNutrition ? r.lemak : 0), 0);
      const totalKh = dailyRows.reduce((s, r) => s + (r.hasNutrition ? r.kh : 0), 0);
      const totalSerat = dailyRows.reduce((s, r) => s + (r.hasNutrition ? r.serat : 0), 0);
      const totalManfaat = dailyRows.reduce((s, r) => s + r.jumlahManfaat, 0);

      const activeNutriDays = dailyRows.filter(
        (r) =>
          r.hasNutrition &&
          (r.energi > 0 || r.protein > 0 || r.lemak > 0 || r.kh > 0 || r.serat > 0)
      ).length;
      const activePmDays = dailyRows.filter((r) => r.jumlahManfaat > 0).length;

      const avgEnergi = activeNutriDays > 0 ? totalEnergi / activeNutriDays : 0;
      const avgProtein = activeNutriDays > 0 ? totalProtein / activeNutriDays : 0;
      const avgLemak = activeNutriDays > 0 ? totalLemak / activeNutriDays : 0;
      const avgKh = activeNutriDays > 0 ? totalKh / activeNutriDays : 0;
      const avgSerat = activeNutriDays > 0 ? totalSerat / activeNutriDays : 0;
      const avgManfaat = activePmDays > 0 ? Math.round(totalManfaat / activePmDays) : 0;
      const pct = (avg: number, ref: number) => (ref > 0 ? Math.round((avg / ref) * 100) : 0);

      const summary = {
        totalEnergi,
        totalProtein,
        totalLemak,
        totalKh,
        totalSerat,
        totalManfaat,
        activeNutriDays,
        activePmDays,
        avgEnergi,
        avgProtein,
        avgLemak,
        avgKh,
        avgSerat,
        avgManfaat,
        pctEnergi: pct(avgEnergi, effectiveAkg.energi),
        pctProtein: pct(avgProtein, effectiveAkg.protein),
        pctLemak: pct(avgLemak, effectiveAkg.lemak),
        pctKh: pct(avgKh, effectiveAkg.kh),
        pctSerat: pct(avgSerat, effectiveAkg.serat),
      };

      let uploaded = 0;
      let posted = 0;
      let draft = 0;
      for (let i = 0; i < baseDailyRows.length; i++) {
        const r = baseDailyRows[i];
        const legacyMeta = dailyPosts[r.legacyPhotoKey];
        const legacyOv = dayOverrides[r.legacyPhotoKey];
        const fallbackDayMeta = dailyPosts[`day_${r.hariKe}`];
        const legacyDateStr = legacyOv?.dateStr || legacyMeta?.dateStr;
        const canUseLegacy = !r.dateStr || !legacyDateStr || legacyDateStr === r.dateStr;
        const canUseFallbackDay = !r.dateStr || !fallbackDayMeta?.dateStr || fallbackDayMeta.dateStr === r.dateStr;
        const hasPhoto = Boolean(
          photoMap[r.photoKey] ||
            (canUseLegacy ? photoMap[r.legacyPhotoKey] : "") ||
            (canUseFallbackDay ? photoMap[`day_${r.hariKe}`] : "")
        );
        if (hasPhoto) {
          uploaded += 1;
          const meta =
            dailyPosts[r.photoKey] ||
            (canUseLegacy ? legacyMeta : undefined) ||
            (canUseFallbackDay ? fallbackDayMeta : undefined);
          if (meta?.posted) posted += 1;
          else draft += 1;
        }
      }
      const empty = Math.max(0, baseDailyRows.length - uploaded);
      const photoPct =
        baseDailyRows.length > 0 ? Math.round((posted / baseDailyRows.length) * 100) : 0;

      const hasAkg = Boolean(wsAkgOv && Object.keys(wsAkgOv).length > 0);
      const hasCustomCount =
        wsConfig.customDayCount !== undefined && wsConfig.customDayCount !== baseAutoDays;
      const editedDays = dailyRows.filter((r) => r.isEdited).length;

      return {
        config: wsConfig,
        wsSasaranIds,
        wsFcTypes,
        wsSasaranSet,
        wsFcTypeSet,
        autoCategoryTitle,
        displayCategoryTitle,
        photoGroupKey,
        totalDays,
        baseDailyRows,
        dailyRows,
        autoAkg,
        effectiveAkg,
        summary,
        photoStats: {
          total: baseDailyRows.length,
          uploaded,
          posted,
          draft,
          empty,
          pct: photoPct,
        },
        manualEditStats: {
          editedDays,
          hasIdentity: hasIdentityOverride,
          hasAkg,
          hasCustomCount,
          totalCount:
            editedDays + (hasIdentityOverride ? 1 : 0) + (hasAkg ? 1 : 0) + (hasCustomCount ? 1 : 0),
        },
      };
    });
  }, [
    worksheetConfigs,
    baseAutoDays,
    effectiveDates,
    pmByDay,
    normalizedMenu,
    ikssData.worksheetConfigs,
    subView,
    fcByDay,
    tkpiMap,
    bumbuPct,
    customFcTables,
    dailyPosts,
    dayOverrides,
    effectiveIdentity,
    photoMap,
    hasIdentityOverride,
  ]);

  const activeWs =
    worksheetsComputed.find((w) => w.config.id === activeWorksheetId) || worksheetsComputed[0];
  const activeWsIndex = Math.max(
    0,
    worksheetsComputed.findIndex((w) => w.config.id === activeWs.config.id)
  );

  const selectedFoodCostTypesForFocus = activeWs.wsFcTypes;
  const selectedSasaranIdsForFocus = activeWs.wsSasaranIds;
  const selectedFcTypeSet = activeWs.wsFcTypeSet;
  const selectedSasaranSet = activeWs.wsSasaranSet;
  const displayCategoryTitle = activeWs.displayCategoryTitle;
  const photoGroupKey = activeWs.photoGroupKey;
  const totalDays = activeWs.totalDays;
  const baseDailyRows = activeWs.baseDailyRows;
  const dailyRows = activeWs.dailyRows;

  // Free-selection draft state for Gambar 2 (Panel Pilih Kategori & Tambah Lembar Kerja)
  const [builderSasaranIds, setBuilderSasaranIds] = useState<string[]>(
    () => activeWs.wsSasaranIds
  );
  const [builderFcTypes, setBuilderFcTypes] = useState<string[]>(
    () => activeWs.wsFcTypes
  );
  const [builderTitle, setBuilderTitle] = useState<string>(
    () => activeWs.config.title ?? ""
  );

  useEffect(() => {
    setBuilderSasaranIds(activeWs.wsSasaranIds);
    setBuilderFcTypes(activeWs.wsFcTypes);
    setBuilderTitle(activeWs.config.title ?? "");
  }, [activeWs.config.id]);

  const builderSasaranSet = useMemo(
    () => new Set(builderSasaranIds),
    [builderSasaranIds]
  );
  const builderFcTypeSet = useMemo(
    () => new Set(builderFcTypes),
    [builderFcTypes]
  );

  const builderAutoTitle = useMemo(() => {
    if (builderSasaranIds.length === 0) return "BELUM ADA KATEGORI DIPILIH";
    const matchedPreset = availableQuickPresets.find(
      (p) =>
        p.sasaranIds.length === builderSasaranIds.length &&
        p.sasaranIds.every((id) => builderSasaranSet.has(id))
    );
    if (matchedPreset) return matchedPreset.title;
    const sourceList =
      availableBaseCategoriesFromPM.length > 0
        ? availableBaseCategoriesFromPM
        : SASARAN_KATEGORI_LIST;
    const labels = sourceList
      .filter((s) => builderSasaranSet.has(s.id))
      .map((s) => s.shortLabel.toUpperCase());
    if (labels.length === 0) return "BELUM ADA KATEGORI DIPILIH";
    if (labels.length <= 3) return labels.join(" / ");
    return `${labels.slice(0, 3).join(", ")} +${labels.length - 3} LAINNYA`;
  }, [builderSasaranIds, builderSasaranSet, availableQuickPresets, availableBaseCategoriesFromPM]);

  const builderDisplayTitle = (builderTitle.trim() || builderAutoTitle).toUpperCase();

  const builderPmTotal = useMemo(
    () =>
      builderSasaranIds.reduce(
        (sum, id) => sum + (inputtedPmCountByCategoryId[id]?.total || 0),
        0
      ),
    [builderSasaranIds, inputtedPmCountByCategoryId]
  );

  const builderHasChanges = useMemo(() => {
    const sameSasaran =
      builderSasaranIds.length === activeWs.wsSasaranIds.length &&
      builderSasaranIds.every((id) => selectedSasaranSet.has(id));
    const sameFc =
      builderFcTypes.length === activeWs.wsFcTypes.length &&
      builderFcTypes.every((t) => selectedFcTypeSet.has(t));
    const sameTitle = (builderTitle.trim() || "") === (activeWs.config.title?.trim() || "");
    return !(sameSasaran && sameFc && sameTitle);
  }, [
    builderSasaranIds,
    builderFcTypes,
    builderTitle,
    activeWs.wsSasaranIds,
    activeWs.wsFcTypes,
    activeWs.config.title,
    selectedSasaranSet,
    selectedFcTypeSet,
  ]);
  const photoStats = activeWs.photoStats;
  const manualEditStats = activeWs.manualEditStats;

  const totalPhotoAggregate = useMemo(() => {
    return worksheetsComputed.reduce(
      (acc, ws) => ({
        posted: acc.posted + ws.photoStats.posted,
        total: acc.total + ws.photoStats.total,
      }),
      { posted: 0, total: 0 }
    );
  }, [worksheetsComputed]);

  const resolveStorageKeyForDay = useCallback(
    (wsPhotoGroupKey: string, hariKe: number): { key: string; legacyKey: string; dateStr: string } => {
      const dateStr = (effectiveDates[hariKe - 1] || "").trim();
      const isIso = /^\d{4}-\d{2}-\d{2}/.test(dateStr);
      const legacyKey = `${wsPhotoGroupKey}__day_${hariKe}`;
      return {
        key: isIso ? `${wsPhotoGroupKey}__date_${dateStr}` : legacyKey,
        legacyKey,
        dateStr: isIso ? dateStr : "",
      };
    },
    [effectiveDates]
  );

  const getPhotoForWsDay = useCallback(
    (wsPhotoGroupKey: string, hariKe: number): string => {
      const { key, legacyKey, dateStr } = resolveStorageKeyForDay(wsPhotoGroupKey, hariKe);
      if (photoMap[key]) return photoMap[key];
      const legacyDateStr = dayOverrides[legacyKey]?.dateStr || dailyPosts[legacyKey]?.dateStr;
      if ((!dateStr || !legacyDateStr || legacyDateStr === dateStr) && photoMap[legacyKey]) {
        return photoMap[legacyKey];
      }
      const fallbackDayMeta = dailyPosts[`day_${hariKe}`];
      if ((!dateStr || !fallbackDayMeta?.dateStr || fallbackDayMeta.dateStr === dateStr) && photoMap[`day_${hariKe}`]) {
        return photoMap[`day_${hariKe}`];
      }
      return "";
    },
    [photoMap, dailyPosts, dayOverrides, resolveStorageKeyForDay]
  );

  const getPostMetaForWsDay = useCallback(
    (wsPhotoGroupKey: string, hariKe: number): IkssDailyPostMeta | undefined => {
      const { key, legacyKey, dateStr } = resolveStorageKeyForDay(wsPhotoGroupKey, hariKe);
      if (dailyPosts[key]) return dailyPosts[key];
      const legacyMeta = dailyPosts[legacyKey];
      const legacyDateStr = dayOverrides[legacyKey]?.dateStr || legacyMeta?.dateStr;
      if (legacyMeta && (!dateStr || !legacyDateStr || legacyDateStr === dateStr)) {
        return legacyMeta;
      }
      const fallbackDayMeta = dailyPosts[`day_${hariKe}`];
      if (fallbackDayMeta && (!dateStr || !fallbackDayMeta.dateStr || fallbackDayMeta.dateStr === dateStr)) {
        return fallbackDayMeta;
      }
      return undefined;
    },
    [dailyPosts, dayOverrides, resolveStorageKeyForDay]
  );

  const getPhotoForDay = useCallback(
    (hariKe: number): string => getPhotoForWsDay(photoGroupKey, hariKe),
    [getPhotoForWsDay, photoGroupKey]
  );

  const getPostMetaForDay = useCallback(
    (hariKe: number): IkssDailyPostMeta | undefined => getPostMetaForWsDay(photoGroupKey, hariKe),
    [getPostMetaForWsDay, photoGroupKey]
  );

  const visibleFotoWorksheets = useMemo(() => {
    if (worksheetDisplayMode === "focused" && worksheetsComputed.length > 1) {
      return [activeWs];
    }
    return worksheetsComputed;
  }, [worksheetDisplayMode, worksheetsComputed, activeWs]);

  const filteredPhotoRows = useMemo(() => {
    if (photoFilter === "semua") return dailyRows;
    return dailyRows.filter((row) => {
      const hasPhoto = Boolean(getPhotoForDay(row.hariKe));
      const meta = getPostMetaForDay(row.hariKe);
      if (photoFilter === "diposting") return hasPhoto && Boolean(meta?.posted);
      if (photoFilter === "draft") return hasPhoto && !meta?.posted;
      return !hasPhoto;
    });
  }, [dailyRows, photoFilter, getPhotoForDay, getPostMetaForDay]);

  const filledDayNumbers = useMemo(() => {
    const filled: number[] = [];
    for (let d = 1; d <= totalDays; d++) {
      const hasRowData = worksheetsComputed.some((ws) => {
        const r = ws.dailyRows.find((item) => item.hariKe === d);
        if (!r) return false;
        const hasPhoto = Boolean(getPhotoForWsDay(ws.photoGroupKey, d));
        return (
          r.hasNutrition ||
          r.isEdited ||
          hasPhoto ||
          Boolean((r.namaMenu || "").trim())
        );
      });
      if (hasRowData) filled.push(d);
    }
    return filled;
  }, [worksheetsComputed, totalDays, getPhotoForWsDay]);

  useEffect(() => {
    const onSelectChoice = (ev: Event) => {
      const customEv = ev as CustomEvent<{ id?: string }>;
      const rawId = customEv.detail?.id || "";
      if (rawId.startsWith("ikss-")) {
        const wsId = rawId.slice(5);
        if (worksheetConfigs.some((w) => w.id === wsId)) {
          setActiveWorksheetId(wsId);
        }
      }
    };
    window.addEventListener("sisper:select-worksheet-choice", onSelectChoice);
    return () => window.removeEventListener("sisper:select-worksheet-choice", onSelectChoice);
  }, [worksheetConfigs]);

  useEffect(() => {
    if (!onWorksheetChoicesChange) return;
    const prefix = subView === "foto_menu" ? "ikss-foto-ws-" : "ikss-gizi-ws-";
    const choices: WorksheetChoiceItem[] = worksheetsComputed.map((ws) => ({
      id: `ikss-${ws.config.id}`,
      label: ws.displayCategoryTitle,
      badge: subView === "foto_menu" ? "FOTO MENU" : "NILAI GIZI",
      dotColor: subView === "foto_menu" ? "#4f46e5" : "#059669",
      isActive: activeWorksheetId === ws.config.id,
      targetDomId: `${prefix}${ws.config.id}`,
    }));
    onWorksheetChoicesChange(choices);
  }, [onWorksheetChoicesChange, worksheetsComputed, subView, activeWorksheetId]);

  // Sub-view switch handler (remember user choice when unlocked, always allow view switch)
  const handleSwitchSubView = (nextView: "nilai_gizi" | "foto_menu") => {
    setSubView(nextView);
    if (isLocked) return;
    setIkssData((prev) =>
      prev.activeSubView === nextView ? prev : { ...prev, activeSubView: nextView }
    );
  };

  // Multi-worksheet update helper (mirrors [0] to legacy top-level fields)
  const updateWorksheetConfig = useCallback(
    (wsId: string, updater: (ws: IkssWorksheetConfig) => IkssWorksheetConfig) => {
      if (isLocked) return;
      setIkssData((prev) => {
        const baseList: IkssWorksheetConfig[] =
          prev.worksheetConfigs && prev.worksheetConfigs.length > 0
            ? prev.worksheetConfigs
            : [
                {
                  id: "default",
                  title: prev.customCategoryTitle || "",
                  sasaranIds:
                    prev.selectedSasaranIds && prev.selectedSasaranIds.length > 0
                      ? prev.selectedSasaranIds
                      : DEFAULT_SASARAN_IDS,
                  foodCostTypes:
                    prev.selectedFoodCostTypes && prev.selectedFoodCostTypes.length > 0
                      ? prev.selectedFoodCostTypes
                      : DEFAULT_FC_TYPES,
                  customDayCount: prev.customDayCount,
                  akgOverride: prev.akgOverride,
                },
              ];

        const nextList = baseList.map((item) => (item.id === wsId ? updater(item) : item));
        const primary = nextList[0];
        const nextState: IkssDataState = {
          ...prev,
          selectedSasaranIds: primary.sasaranIds,
          selectedFoodCostTypes: primary.foodCostTypes,
          customCategoryTitle: primary.title,
        };
        if (primary.customDayCount !== undefined) nextState.customDayCount = primary.customDayCount;
        else delete nextState.customDayCount;
        if (primary.akgOverride !== undefined) nextState.akgOverride = primary.akgOverride;
        else delete nextState.akgOverride;

        if (prev.worksheetConfigs && prev.worksheetConfigs.length > 0) {
          nextState.worksheetConfigs = nextList;
        }
        return nextState;
      });
    },
    [isLocked, setIkssData]
  );

  const setAllWorksheetConfigs = useCallback(
    (nextList: IkssWorksheetConfig[], nextFocusId?: string) => {
      if (isLocked) return;
      const sanitized = nextList.length > 0 ? nextList : worksheetConfigs.slice(0, 1);
      const primary = sanitized[0];
      setIkssData((prev) => {
        const nextState: IkssDataState = {
          ...prev,
          worksheetConfigs: sanitized,
          selectedSasaranIds: primary.sasaranIds,
          selectedFoodCostTypes: primary.foodCostTypes,
          customCategoryTitle: primary.title,
        };
        if (primary.customDayCount !== undefined) nextState.customDayCount = primary.customDayCount;
        else delete nextState.customDayCount;
        if (primary.akgOverride !== undefined) nextState.akgOverride = primary.akgOverride;
        else delete nextState.akgOverride;
        return nextState;
      });
      if (nextFocusId) setActiveWorksheetId(nextFocusId);
      else if (sanitized[0]) setActiveWorksheetId(sanitized[0].id);
    },
    [isLocked, setIkssData, worksheetConfigs]
  );

  const handleSplitWorksheetCategories = (wsId: string) => {
    if (!guardUnlocked()) return;
    const targetIdx = worksheetConfigs.findIndex((w) => w.id === wsId);
    if (targetIdx < 0) return;
    const targetWs = worksheetConfigs[targetIdx];
    if (targetWs.sasaranIds.length <= 1) {
      showNotice("info", "Lembar kerja ini sudah hanya berisi 1 kelompok sasaran.");
      return;
    }
    setEditingGiziKey(null);
    setEditingMenuKey(null);
    setBulkCellDrafts({});
    setBulkCellErrors({});

    const existingIds = new Set(worksheetConfigs.map((w) => w.id));
    existingIds.delete(wsId);
    const catSource =
      availableBaseCategoriesFromPM.length > 0
        ? availableBaseCategoriesFromPM
        : SASARAN_KATEGORI_LIST;
    const catLabelById = new Map<string, string>(catSource.map((c) => [c.id, c.label]));

    const splitSheets: IkssWorksheetConfig[] = targetWs.sasaranIds.map((sasId, idx) => {
      const catLabel = catLabelById.get(sasId);
      let candidateId = `ws_${sasId}`;
      if (existingIds.has(candidateId)) {
        candidateId = `ws_${sasId}_${Date.now().toString(36)}_${idx}`;
      }
      existingIds.add(candidateId);
      return {
        id: candidateId,
        title: (catLabel || sasId).toUpperCase(),
        sasaranIds: [sasId],
        foodCostTypes:
          targetWs.foodCostTypes && targetWs.foodCostTypes.length > 0
            ? [...targetWs.foodCostTypes]
            : inferFoodCostTypesForSasaranIds([sasId]),
      };
    });

    const nextList = [
      ...worksheetConfigs.slice(0, targetIdx),
      ...splitSheets,
      ...worksheetConfigs.slice(targetIdx + 1),
    ];
    setAllWorksheetConfigs(nextList, splitSheets[0]?.id);
    showNotice(
      "success",
      `Lembar kerja dipecah menjadi ${splitSheets.length} lembar terpisah sesuai kelompok sasarannya.`
    );
  };

  const handleRemoveWorksheet = (wsId: string) => {
    if (!guardUnlocked()) return;
    if (worksheetConfigs.length <= 1) return;
    const next = worksheetConfigs.filter((w) => w.id !== wsId);
    setAllWorksheetConfigs(next);
  };

  // Builder selection handlers inside Gambar 2 (free combine / add worksheet)
  const toggleBuilderFoodCostType = (typeId: string) => {
    if (!guardUnlocked()) return;
    setBuilderFcTypes((prev) =>
      prev.includes(typeId) ? prev.filter((x) => x !== typeId) : [...prev, typeId]
    );
  };

  const toggleBuilderSasaranId = (sasId: string) => {
    if (!guardUnlocked()) return;
    setBuilderSasaranIds((prev) =>
      prev.includes(sasId) ? prev.filter((x) => x !== sasId) : [...prev, sasId]
    );
    setBuilderTitle("");
  };

  const applyBuilderPreset = (preset: (typeof QUICK_PRESETS)[number]) => {
    if (!guardUnlocked()) return;
    setBuilderSasaranIds([...preset.sasaranIds]);
    setBuilderFcTypes([...preset.foodCostTypes]);
    setBuilderTitle(preset.title);
  };

  const handleAddWorksheetFromBuilder = () => {
    if (!guardUnlocked()) return;
    if (builderSasaranIds.length === 0) {
      showNotice("info", "Pilih minimal 1 kelompok sasaran penerima manfaat sebelum menambah lembar kerja.");
      return;
    }
    setEditingGiziKey(null);
    setEditingMenuKey(null);
    setBulkCellDrafts({});
    setBulkCellErrors({});
    const newId = `ws_custom_${Date.now().toString(36)}`;
    const fcList =
      builderFcTypes.length > 0
        ? [...builderFcTypes]
        : inferFoodCostTypesForSasaranIds(builderSasaranIds);
    const newWs: IkssWorksheetConfig = {
      id: newId,
      title: (builderTitle.trim() || builderAutoTitle).toUpperCase(),
      sasaranIds: [...builderSasaranIds],
      foodCostTypes: fcList,
    };
    setAllWorksheetConfigs([...worksheetConfigs, newWs], newId);
    showNotice(
      "success",
      `Lembar kerja baru "${newWs.title}" berhasil ditambahkan ke daftar lembar kerja.`
    );
  };

  const handleAddSplitWorksheetsFromBuilder = () => {
    if (!guardUnlocked()) return;
    if (builderSasaranIds.length <= 1) {
      handleAddWorksheetFromBuilder();
      return;
    }
    setEditingGiziKey(null);
    setEditingMenuKey(null);
    setBulkCellDrafts({});
    setBulkCellErrors({});

    const existingIds = new Set(worksheetConfigs.map((w) => w.id));
    const catSource =
      availableBaseCategoriesFromPM.length > 0
        ? availableBaseCategoriesFromPM
        : SASARAN_KATEGORI_LIST;
    const catLabelById = new Map<string, string>(catSource.map((c) => [c.id, c.label]));
    const stamp = Date.now().toString(36);

    const newSheets: IkssWorksheetConfig[] = builderSasaranIds.map((sasId, idx) => {
      let candidateId = `ws_${sasId}_${stamp}_${idx}`;
      while (existingIds.has(candidateId)) {
        candidateId = `${candidateId}_x`;
      }
      existingIds.add(candidateId);
      const fcList =
        builderFcTypes.length > 0
          ? [...builderFcTypes]
          : inferFoodCostTypesForSasaranIds([sasId]);
      return {
        id: candidateId,
        title: (catLabelById.get(sasId) || sasId).toUpperCase(),
        sasaranIds: [sasId],
        foodCostTypes: fcList,
      };
    });

    setAllWorksheetConfigs([...worksheetConfigs, ...newSheets], newSheets[0]?.id);
    showNotice(
      "success",
      `${newSheets.length} lembar kerja terpisah sesuai kategori pilihan berhasil ditambahkan.`
    );
  };

  const handleApplyBuilderToFocusedWorksheet = () => {
    if (!guardUnlocked()) return;
    if (builderSasaranIds.length === 0) {
      showNotice("info", "Pilih minimal 1 kelompok sasaran penerima manfaat terlebih dahulu.");
      return;
    }
    setEditingGiziKey(null);
    setEditingMenuKey(null);
    setBulkCellDrafts({});
    setBulkCellErrors({});
    const fcList =
      builderFcTypes.length > 0
        ? [...builderFcTypes]
        : inferFoodCostTypesForSasaranIds(builderSasaranIds);
    updateWorksheetConfig(activeWs.config.id, (ws) => {
      const copy: IkssWorksheetConfig = {
        ...ws,
        sasaranIds: [...builderSasaranIds],
        foodCostTypes: fcList,
        title: builderTitle.trim(),
      };
      delete copy.akgOverride;
      return copy;
    });
    showNotice(
      "success",
      `Pengaturan kategori pada Lembar ${activeWsIndex + 1} (${builderDisplayTitle}) berhasil diperbarui.`
    );
  };

  // =========================================================================
  // PHOTO UPLOAD, ROTATE, POSTING & BULK HANDLERS (100% NON-BLOCKING)
  // =========================================================================

  const processSinglePhotoFile = useCallback(
    async (wsPhotoGroupKey: string, hariKe: number, file: File) => {
      if (!guardDayUnlocked(hariKe)) return;
      const busyKey = getPhotoBusyKey(wsPhotoGroupKey, hariKe);
      setPhotoBanner(null);
      setProcessingDays((prev) => ({ ...prev, [busyKey]: true }));
      try {
        const compressed = await compressMenuPhoto(file, {
          maxWidth: 640,
          maxHeight: 480,
          targetMaxChars: 72_000,
        });
        const { key, legacyKey, dateStr } = resolveStorageKeyForDay(wsPhotoGroupKey, hariKe);
        const nextPhotos = { ...photoMapRef.current, [key]: compressed };
        setPhotoMap(nextPhotos);

        const autoPost = ikssData.autoPostOnUpload !== false;
        const nowIso = new Date().toISOString();
        setIkssData((prev) => ({
          ...prev,
          dailyPosts: {
            ...(prev.dailyPosts || {}),
            [key]: {
              ...(prev.dailyPosts?.[key] || prev.dailyPosts?.[legacyKey] || {}),
              posted: autoPost,
              postedAt: autoPost
                ? nowIso
                : prev.dailyPosts?.[key]?.postedAt || prev.dailyPosts?.[legacyKey]?.postedAt,
              dateStr: dateStr || undefined,
              updatedAt: nowIso,
            },
          },
        }));

        const res = await persistPhotos(nextPhotos, true, [key]);
        if (autoPost) {
          showNotice(
            "success",
            res.cloudOk
              ? `Foto menu Hari Ke-${hariKe} berhasil diunggah, diposting, dan tersimpan otomatis di aplikasi & cloud.`
              : `Foto menu Hari Ke-${hariKe} berhasil diunggah & diposting (tersimpan otomatis di penyimpanan aplikasi perangkat ini).`
          );
        } else {
          showNotice(
            "info",
            res.cloudOk
              ? `Foto menu Hari Ke-${hariKe} tersimpan sebagai Draft di aplikasi & cloud. Klik "Posting Foto" untuk mempublikasikan.`
              : `Foto menu Hari Ke-${hariKe} tersimpan sebagai Draft di penyimpanan perangkat ini.`
          );
        }
      } catch (err: any) {
        showNotice("error", err?.message || `Gagal memproses foto Hari Ke-${hariKe}.`);
      } finally {
        setProcessingDays((prev) => {
          const copy = { ...prev };
          delete copy[busyKey];
          return copy;
        });
      }
    },
    [
      guardDayUnlocked,
      getPhotoBusyKey,
      resolveStorageKeyForDay,
      ikssData.autoPostOnUpload,
      persistPhotos,
      setIkssData,
      showNotice,
    ]
  );

  const handlePhotoInputChange = (
    wsPhotoGroupKey: string,
    hariKe: number,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!guardDayUnlocked(hariKe)) return;
    if (!file) return;
    void processSinglePhotoFile(wsPhotoGroupKey, hariKe, file);
  };

  const handleDropOnDay = (
    wsPhotoGroupKey: string,
    hariKe: number,
    e: React.DragEvent
  ) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverDay(null);
    if (!guardDayUnlocked(hariKe)) return;
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith("image/")) {
      void processSinglePhotoFile(wsPhotoGroupKey, hariKe, file);
    } else if (file) {
      showNotice("error", "Harap lepaskan file gambar (JPG, PNG, WEBP).");
    }
  };

  const handleBulkUploadChange = async (
    ws: (typeof worksheetsComputed)[number],
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const fileList = e.target.files;
    const files: File[] = fileList
      ? Array.from<File>(fileList).filter((f) => f.type.startsWith("image/"))
      : [];
    e.target.value = "";
    if (!guardUnlocked()) return;
    if (files.length === 0) return;

    const unlockedRows = ws.baseDailyRows.filter((r) => !isDayLocked(r.hariKe));
    const unfilledDays = unlockedRows
      .filter((r) => !getPhotoForWsDay(ws.photoGroupKey, r.hariKe))
      .map((r) => r.hariKe);
    const targetDays =
      unfilledDays.length > 0
        ? unfilledDays
        : unlockedRows.map((r) => r.hariKe);
    if (targetDays.length === 0) {
      showNotice("info", "Seluruh tanggal sudah dikunci sehingga foto tidak dapat ditimpa.");
      return;
    }

    const pairs = files.slice(0, targetDays.length).map((file, idx) => ({
      file,
      hariKe: targetDays[idx],
    }));

    setPhotoBanner(null);
    setBulkProgress({ current: 0, total: pairs.length });

    const updatedPhotos: Record<string, string> = { ...photoMapRef.current };
    const postedMetaPatch: Record<string, IkssDailyPostMeta> = {};
    const autoPost = ikssData.autoPostOnUpload !== false;
    const nowIso = new Date().toISOString();
    let successCount = 0;

    for (let i = 0; i < pairs.length; i++) {
      const { file, hariKe } = pairs[i];
      const busyKey = getPhotoBusyKey(ws.photoGroupKey, hariKe);
      setBulkProgress({ current: i + 1, total: pairs.length });
      setProcessingDays((prev) => ({ ...prev, [busyKey]: true }));
      try {
        const compressed = await compressMenuPhoto(file, {
          maxWidth: 640,
          maxHeight: 480,
          targetMaxChars: 72_000,
        });
        const { key, legacyKey, dateStr } = resolveStorageKeyForDay(ws.photoGroupKey, hariKe);
        updatedPhotos[key] = compressed;
        postedMetaPatch[key] = {
          ...(ikssData.dailyPosts?.[key] || ikssData.dailyPosts?.[legacyKey] || {}),
          posted: autoPost,
          postedAt: autoPost
            ? nowIso
            : ikssData.dailyPosts?.[key]?.postedAt || ikssData.dailyPosts?.[legacyKey]?.postedAt,
          dateStr: dateStr || undefined,
          updatedAt: nowIso,
        };
        successCount += 1;
        setPhotoMap({ ...updatedPhotos });
      } catch {
        // Continue with remaining files
      } finally {
        setProcessingDays((prev) => {
          const copy = { ...prev };
          delete copy[busyKey];
          return copy;
        });
      }
      await new Promise<void>((r) => requestAnimationFrame(() => r()));
    }

    setBulkProgress(null);

    if (successCount > 0) {
      setIkssData((prev) => ({
        ...prev,
        dailyPosts: {
          ...(prev.dailyPosts || {}),
          ...postedMetaPatch,
        },
      }));
      const res = await persistPhotos(updatedPhotos, true, Object.keys(postedMetaPatch));
      showNotice(
        "success",
        autoPost
          ? `${successCount} foto menu harian (${ws.displayCategoryTitle}) berhasil diunggah, diposting & tersimpan otomatis${res.cloudOk ? " ke aplikasi & cloud" : " di penyimpanan aplikasi"}.`
          : `${successCount} foto (${ws.displayCategoryTitle}) tersimpan otomatis sebagai Draft${res.cloudOk ? " ke aplikasi & cloud" : " di perangkat"}. Klik "Posting Semua Foto" untuk mempublikasikan.`
      );
    } else {
      showNotice("error", "Tidak ada foto valid yang berhasil diproses.");
    }
  };

  const handlePostDayPhoto = async (wsPhotoGroupKey: string, hariKe: number) => {
    if (!guardDayUnlocked(hariKe)) return;
    const photoSrc = getPhotoForWsDay(wsPhotoGroupKey, hariKe);
    if (!photoSrc) {
      showNotice("error", `Unggah foto menu Hari Ke-${hariKe} terlebih dahulu sebelum memposting.`);
      return;
    }
    const { key, legacyKey, dateStr } = resolveStorageKeyForDay(wsPhotoGroupKey, hariKe);
    const nowIso = new Date().toISOString();

    const nextPhotos = { ...photoMapRef.current, [key]: photoSrc };
    setPhotoMap(nextPhotos);

    setIkssData((prev) => ({
      ...prev,
      dailyPosts: {
        ...(prev.dailyPosts || {}),
        [key]: {
          ...(prev.dailyPosts?.[key] || prev.dailyPosts?.[legacyKey] || {}),
          posted: true,
          postedAt: nowIso,
          dateStr: dateStr || undefined,
          updatedAt: nowIso,
        },
      },
    }));

    const res = await persistPhotos(nextPhotos, true, [key]);
    showNotice(
      "success",
      res.cloudOk
        ? `Foto menu Hari Ke-${hariKe} resmi diposting & tersinkron ke cloud.`
        : `Foto menu Hari Ke-${hariKe} resmi diposting & tersimpan aman di perangkat.`
    );
  };

  const handleUnpostDayPhoto = (wsPhotoGroupKey: string, hariKe: number) => {
    if (!guardDayUnlocked(hariKe)) return;
    const { key, legacyKey, dateStr } = resolveStorageKeyForDay(wsPhotoGroupKey, hariKe);
    setIkssData((prev) => {
      const nextPosts = { ...(prev.dailyPosts || {}) };
      nextPosts[key] = {
        ...(nextPosts[key] || nextPosts[legacyKey] || {}),
        posted: false,
        dateStr: dateStr || undefined,
        updatedAt: new Date().toISOString(),
      };
      if (nextPosts[legacyKey] && legacyKey !== key && (!dateStr || !nextPosts[legacyKey].dateStr || nextPosts[legacyKey].dateStr === dateStr)) {
        nextPosts[legacyKey] = {
          ...nextPosts[legacyKey],
          posted: false,
          updatedAt: new Date().toISOString(),
        };
      }
      return { ...prev, dailyPosts: nextPosts };
    });
    if (isCloudActive && cloudUserId && cloudUserId !== "local") {
      try {
        window.dispatchEvent(new CustomEvent("sisper:local-ikss-photos-synced"));
      } catch {}
    }
  };

  const handlePostAllPhotos = async (ws: (typeof worksheetsComputed)[number]) => {
    if (!guardUnlocked()) return;
    const uploadedTargets: Array<{ key: string; legacyKey: string; dateStr: string; src: string }> = [];
    for (let i = 0; i < ws.baseDailyRows.length; i++) {
      const r = ws.baseDailyRows[i];
      if (isDayLocked(r.hariKe)) continue;
      const src = getPhotoForWsDay(ws.photoGroupKey, r.hariKe);
      if (src) {
        const resolved = resolveStorageKeyForDay(ws.photoGroupKey, r.hariKe);
        uploadedTargets.push({ ...resolved, src });
      }
    }

    if (uploadedTargets.length === 0) {
      showNotice("error", "Belum ada foto menu harian (pada tanggal belum terkunci) yang diunggah untuk diposting.");
      return;
    }

    const nowIso = new Date().toISOString();
    const nextPhotos = { ...photoMapRef.current };
    uploadedTargets.forEach((t) => {
      nextPhotos[t.key] = t.src;
    });
    setPhotoMap(nextPhotos);

    setIkssData((prev) => {
      const nextPosts = { ...(prev.dailyPosts || {}) };
      uploadedTargets.forEach((t) => {
        nextPosts[t.key] = {
          ...(nextPosts[t.key] || nextPosts[t.legacyKey] || {}),
          posted: true,
          postedAt: nowIso,
          dateStr: t.dateStr || undefined,
          updatedAt: nowIso,
        };
      });
      return { ...prev, dailyPosts: nextPosts };
    });

    const res = await persistPhotos(
      nextPhotos,
      true,
      uploadedTargets.map((t) => t.key)
    );
    showNotice(
      "success",
      res.cloudOk
        ? `${uploadedTargets.length} foto (${ws.displayCategoryTitle}) berhasil diposting & disinkronkan ke cloud (${formatShortTimestamp(nowIso)}).`
        : `${uploadedTargets.length} foto (${ws.displayCategoryTitle}) berhasil diposting & disimpan lokal${res.error ? ` — ${res.error}` : "."}`
    );
  };

  const handleRotateDayPhoto = async (wsPhotoGroupKey: string, hariKe: number) => {
    if (!guardDayUnlocked(hariKe)) return;
    const photoSrc = getPhotoForWsDay(wsPhotoGroupKey, hariKe);
    if (!photoSrc) return;
    const busyKey = getPhotoBusyKey(wsPhotoGroupKey, hariKe);
    setProcessingDays((prev) => ({ ...prev, [busyKey]: true }));
    try {
      const rotated = await rotatePhotoDataUrl90(photoSrc);
      const { key } = resolveStorageKeyForDay(wsPhotoGroupKey, hariKe);
      const nextPhotos = { ...photoMapRef.current, [key]: rotated };
      setPhotoMap(nextPhotos);
      await persistPhotos(nextPhotos, true, [key]);
    } catch (err: any) {
      showNotice("error", err?.message || "Gagal memutar foto.");
    } finally {
      setProcessingDays((prev) => {
        const copy = { ...prev };
        delete copy[busyKey];
        return copy;
      });
    }
  };

  const handleRetrySyncAllPhotos = useCallback(async () => {
    const allKeys = Object.keys(photoMapRef.current);
    const res = await persistPhotos(photoMapRef.current, true, allKeys);
    if (res.cloudOk) {
      showNotice("success", NOTIF_MESSAGES.OPERATIONAL_SUCCESS);
    } else {
      showNotice("error", NOTIF_MESSAGES.GENERAL_SAVE_ERROR);
    }
  }, [persistPhotos, showNotice]);

  const handleDeletePhoto = async (wsPhotoGroupKey: string, hariKe: number) => {
    if (!guardDayUnlocked(hariKe)) return;
    const { key, legacyKey, dateStr } = resolveStorageKeyForDay(wsPhotoGroupKey, hariKe);
    const fallbackKey = `day_${hariKe}`;
    const nextPhotos = { ...photoMapRef.current };
    const deletedKeys: string[] = [key];
    delete nextPhotos[key];
    const legacyDateStr = dayOverrides[legacyKey]?.dateStr || dailyPosts[legacyKey]?.dateStr;
    const canDeleteLegacy = !dateStr || !legacyDateStr || legacyDateStr === dateStr;
    if (canDeleteLegacy) {
      delete nextPhotos[legacyKey];
      deletedKeys.push(legacyKey);
    }
    if (!dateStr || !dailyPosts[fallbackKey]?.dateStr || dailyPosts[fallbackKey]?.dateStr === dateStr) {
      delete nextPhotos[fallbackKey];
      deletedKeys.push(fallbackKey);
    }
    setPhotoMap(nextPhotos);

    setIkssData((prev) => {
      const nextPosts = { ...(prev.dailyPosts || {}) };
      if (nextPosts[key]) {
        nextPosts[key] = { ...nextPosts[key], posted: false, postedAt: undefined };
      }
      if (nextPosts[legacyKey] && canDeleteLegacy) {
        nextPosts[legacyKey] = { ...nextPosts[legacyKey], posted: false, postedAt: undefined };
      }
      if (nextPosts[fallbackKey] && (!dateStr || !nextPosts[fallbackKey].dateStr || nextPosts[fallbackKey].dateStr === dateStr)) {
        nextPosts[fallbackKey] = { ...nextPosts[fallbackKey], posted: false, postedAt: undefined };
      }
      return { ...prev, dailyPosts: nextPosts };
    });

    if (lightboxTarget?.hariKe === hariKe) setLightboxTarget(null);
    await persistPhotos(nextPhotos, true, [], deletedKeys);
  };

  // =========================================================================
  // FULL TABLE, ROW, IDENTITY & AKG EDITING HANDLERS (PENCIL EDIT)
  // =========================================================================

  const updateIdentityField = (field: keyof IkssIdentityOverride, value: string) => {
    if (!guardUnlocked()) return;
    const profileVal = String((profile as any)[field] || "");
    setIkssData((prev) => {
      const nextOv: IkssIdentityOverride = { ...(prev.identityOverride || {}) };
      if (value === profileVal) {
        delete nextOv[field];
      } else {
        nextOv[field] = value;
      }
      const nextState: IkssDataState = { ...prev };
      if (Object.keys(nextOv).length === 0) {
        delete nextState.identityOverride;
      } else {
        nextState.identityOverride = nextOv;
      }
      return nextState;
    });
  };

  const resetIdentityOverrides = () => {
    if (!guardUnlocked()) return;
    setIkssData((prev) => {
      const nextState: IkssDataState = { ...prev, customPeriodeLabel: "" };
      delete nextState.identityOverride;
      return nextState;
    });
    showNotice("info", "Identitas SPPG & Periode dikembalikan mengikuti Profil SPPG.");
  };

  const patchDayOverride = useCallback(
    (
      wsPhotoGroupKey: string,
      hariKe: number,
      patch: Partial<{
        tanggal: string | null;
        namaMenu: string | null;
        namaSppg: string | null;
        idSppg: string | null;
        energi: number | null;
        protein: number | null;
        lemak: number | null;
        kh: number | null;
        serat: number | null;
        jumlahManfaat: number | null;
      }>,
      captionUpdate?: string
    ) => {
      if (isDayLocked(hariKe)) return;
      const { key, legacyKey, dateStr } = resolveStorageKeyForDay(wsPhotoGroupKey, hariKe);
      const nowIso = new Date().toISOString();

      setIkssData((prev) => {
        const nextOverrides: Record<string, IkssDayOverride> = {
          ...(prev.dayOverrides || {}),
        };
        const legacyDateStr = prev.dayOverrides?.[legacyKey]?.dateStr || prev.dailyPosts?.[legacyKey]?.dateStr;
        const canMigrateLegacy = !dateStr || !legacyDateStr || legacyDateStr === dateStr;
        const currentDay: IkssDayOverride = {
          ...(nextOverrides[key] || (canMigrateLegacy ? nextOverrides[legacyKey] : undefined) || {}),
        };

        (Object.keys(patch) as Array<keyof typeof patch>).forEach((k) => {
          const val = patch[k];
          if (val === null || val === undefined) {
            delete (currentDay as any)[k];
          } else {
            (currentDay as any)[k] = val;
          }
        });

        const remainingKeys = Object.keys(currentDay).filter((k) => k !== "updatedAt" && k !== "dateStr");
        if (remainingKeys.length === 0) {
          delete nextOverrides[key];
          if (legacyKey !== key && canMigrateLegacy) delete nextOverrides[legacyKey];
        } else {
          if (dateStr) currentDay.dateStr = dateStr;
          currentDay.updatedAt = nowIso;
          nextOverrides[key] = currentDay;
          if (legacyKey !== key && canMigrateLegacy) delete nextOverrides[legacyKey];
        }

        const nextState: IkssDataState = { ...prev };
        if (Object.keys(nextOverrides).length === 0) {
          delete nextState.dayOverrides;
        } else {
          nextState.dayOverrides = nextOverrides;
        }

        if (patch.namaMenu !== undefined || captionUpdate !== undefined) {
          const nextPosts: Record<string, IkssDailyPostMeta> = {
            ...(prev.dailyPosts || {}),
          };
          const existingPost: IkssDailyPostMeta = {
            ...(nextPosts[key] || (canMigrateLegacy ? nextPosts[legacyKey] : undefined) || { posted: false }),
          };
          if (dateStr) existingPost.dateStr = dateStr;
          if (patch.namaMenu !== undefined) {
            existingPost.customMenuName = patch.namaMenu || "";
          }
          if (captionUpdate !== undefined) {
            existingPost.caption = captionUpdate;
          }
          existingPost.updatedAt = nowIso;
          nextPosts[key] = existingPost;
          if (legacyKey !== key && canMigrateLegacy) delete nextPosts[legacyKey];
          nextState.dailyPosts = nextPosts;
        }

        return nextState;
      });
    },
    [isDayLocked, resolveStorageKeyForDay, setIkssData]
  );

  const resetDayOverride = (ws: (typeof worksheetsComputed)[number], hariKe: number) => {
    if (!guardDayUnlocked(hariKe)) return;
    const { key, legacyKey } = resolveStorageKeyForDay(ws.photoGroupKey, hariKe);
    const cellPrefix = `${ws.config.id}:${hariKe}:`;
    setBulkCellDrafts((prev) => {
      const copy = { ...prev };
      Object.keys(copy).forEach((k) => {
        if (k.startsWith(cellPrefix)) delete copy[k];
      });
      return copy;
    });
    setBulkCellErrors((prev) => {
      const copy = { ...prev };
      Object.keys(copy).forEach((k) => {
        if (k.startsWith(cellPrefix)) delete copy[k];
      });
      return copy;
    });
    const rowKey = `${ws.config.id}__${hariKe}`;
    if (editingGiziKey === rowKey) {
      setEditingGiziKey(null);
      setGiziRowErrors({});
    }
    if (editingMenuKey === rowKey) {
      setEditingMenuKey(null);
    }

    setIkssData((prev) => {
      const nextOverrides: Record<string, IkssDayOverride> = { ...(prev.dayOverrides || {}) };
      delete nextOverrides[key];
      delete nextOverrides[legacyKey];
      const nextPosts: Record<string, IkssDailyPostMeta> = { ...(prev.dailyPosts || {}) };
      if (nextPosts[key]) {
        nextPosts[key] = { ...nextPosts[key], customMenuName: "" };
      }
      if (nextPosts[legacyKey]) {
        nextPosts[legacyKey] = { ...nextPosts[legacyKey], customMenuName: "" };
      }
      const nextState: IkssDataState = { ...prev, dailyPosts: nextPosts };
      if (Object.keys(nextOverrides).length === 0) {
        delete nextState.dayOverrides;
      } else {
        nextState.dayOverrides = nextOverrides;
      }
      return nextState;
    });
    showNotice("info", `Baris Hari Ke-${hariKe} dikembalikan ke tanggal otomatis & Master Menu.`);
  };

  const handleSyncAutoDatesAndMenu = (ws: (typeof worksheetsComputed)[number]) => {
    if (!guardUnlocked()) return;
    let syncedCount = 0;
    setEditingMenuKey(null);
    setIkssData((prev) => {
      const nextOverrides: Record<string, IkssDayOverride> = { ...(prev.dayOverrides || {}) };
      const nextPosts: Record<string, IkssDailyPostMeta> = { ...(prev.dailyPosts || {}) };
      ws.baseDailyRows.forEach((r) => {
        if (isDayLocked(r.hariKe)) return;
        [r.photoKey, r.legacyPhotoKey].forEach((k) => {
          if (nextOverrides[k]) {
            const copy = { ...nextOverrides[k] };
            let touched = false;
            if (copy.tanggal !== undefined) {
              delete copy.tanggal;
              touched = true;
            }
            if (copy.namaMenu !== undefined) {
              delete copy.namaMenu;
              touched = true;
            }
            if (touched) syncedCount += 1;
            const remaining = Object.keys(copy).filter((x) => x !== "updatedAt");
            if (remaining.length === 0) delete nextOverrides[k];
            else nextOverrides[k] = copy;
          }
          if (nextPosts[k]?.customMenuName) {
            nextPosts[k] = { ...nextPosts[k], customMenuName: "" };
            syncedCount += 1;
          }
        });
      });
      const nextState: IkssDataState = {
        ...prev,
        dailyPosts: nextPosts,
        customPeriodeLabel: "",
      };
      if (prev.customDayCount !== undefined) {
        delete nextState.customDayCount;
        syncedCount += 1;
      }
      if (prev.worksheetConfigs && prev.worksheetConfigs.length > 0) {
        nextState.worksheetConfigs = prev.worksheetConfigs.map((cfg) => {
          if (cfg.customDayCount !== undefined) {
            syncedCount += 1;
            const copy = { ...cfg };
            delete copy.customDayCount;
            return copy;
          }
          return cfg;
        });
      }
      if (Object.keys(nextOverrides).length === 0) delete nextState.dayOverrides;
      else nextState.dayOverrides = nextOverrides;
      return nextState;
    });
    showNotice(
      "success",
      syncedCount > 0
        ? `Tanggal & daftar menu pada "${ws.displayCategoryTitle}" telah diselaraskan otomatis dengan Master Menu & Jadwal (${ws.totalDays} hari).`
        : `Semua hari belum terkunci pada "${ws.displayCategoryTitle}" sudah selaras otomatis dengan Master Menu & Tanggal (${ws.totalDays} hari).`
    );
  };

  const resetAllCurrentManualEdits = (ws: (typeof worksheetsComputed)[number]) => {
    if (!guardUnlocked()) return;
    const dayPrefix = `${ws.photoGroupKey}__day_`;
    const datePrefix = `${ws.photoGroupKey}__date_`;
    let preservedLockedDays = 0;
    const hasAnyLockedDayInWs = ws.baseDailyRows.some((r) => isDayLocked(r.hariKe));
    setEditingGiziKey(null);
    setEditingMenuKey(null);
    setGiziRowErrors({});
    setBulkCellDrafts({});
    setBulkCellErrors({});
    setConfirmResetAllEdits(false);

    const isDateKeyLocked = (dateStr: string): boolean => {
      const idx = effectiveDates.findIndex((d) => d === dateStr);
      if (idx >= 0) return isDayLocked(idx + 1);
      return lockedDateKeys.includes(dateStr);
    };

    setIkssData((prev) => {
      const nextOverrides: Record<string, IkssDayOverride> = { ...(prev.dayOverrides || {}) };
      Object.keys(nextOverrides).forEach((k) => {
        if (k.startsWith(dayPrefix)) {
          const dayNum = Number(k.slice(dayPrefix.length));
          if (Number.isFinite(dayNum) && isDayLocked(dayNum)) {
            preservedLockedDays += 1;
            return;
          }
          delete nextOverrides[k];
        } else if (k.startsWith(datePrefix)) {
          const dStr = k.slice(datePrefix.length);
          if (isDateKeyLocked(dStr)) {
            preservedLockedDays += 1;
            return;
          }
          delete nextOverrides[k];
        }
      });

      const nextPosts: Record<string, IkssDailyPostMeta> = { ...(prev.dailyPosts || {}) };
      Object.keys(nextPosts).forEach((k) => {
        if (!nextPosts[k]) return;
        if (k.startsWith(dayPrefix)) {
          const dayNum = Number(k.slice(dayPrefix.length));
          if (Number.isFinite(dayNum) && isDayLocked(dayNum)) return;
          nextPosts[k] = { ...nextPosts[k], customMenuName: "" };
        } else if (k.startsWith(datePrefix)) {
          const dStr = k.slice(datePrefix.length);
          if (isDateKeyLocked(dStr)) return;
          nextPosts[k] = { ...nextPosts[k], customMenuName: "" };
        }
      });

      const nextState: IkssDataState = {
        ...prev,
        dailyPosts: nextPosts,
        customPeriodeLabel: hasAnyLockedDayInWs ? prev.customPeriodeLabel : "",
      };
      if (Object.keys(nextOverrides).length === 0) {
        delete nextState.dayOverrides;
      } else {
        nextState.dayOverrides = nextOverrides;
      }
      if (!hasAnyLockedDayInWs) {
        delete nextState.identityOverride;
        delete nextState.akgOverride;
        delete nextState.customDayCount;
      }
      if (prev.worksheetConfigs && prev.worksheetConfigs.length > 0 && !hasAnyLockedDayInWs) {
        nextState.worksheetConfigs = prev.worksheetConfigs.map((item) => {
          if (item.id !== ws.config.id) return item;
          const copy = { ...item };
          delete copy.akgOverride;
          delete copy.customDayCount;
          return copy;
        });
      }
      return nextState;
    });
    showNotice(
      "success",
      preservedLockedDays > 0 || hasAnyLockedDayInWs
        ? `Perubahan manual hari belum terkunci pada "${ws.displayCategoryTitle}" direset, sedangkan tanggal yang sudah dikunci tetap dipertahankan.`
        : `Seluruh perubahan manual pada lembar "${ws.displayCategoryTitle}" dikembalikan ke perhitungan otomatis.`
    );
  };

  const handleAddDayRow = (ws: (typeof worksheetsComputed)[number]) => {
    if (!guardUnlocked()) return;
    if (ws.totalDays >= 62) {
      showNotice("info", "Maksimal 62 baris hari dapat ditampilkan pada tabel IKSS.");
      return;
    }
    const nextCount = ws.totalDays + 1;
    updateWorksheetConfig(ws.config.id, (cfg) => ({
      ...cfg,
      customDayCount: nextCount,
    }));
    showNotice("success", `Baris Hari Ke-${nextCount} ditambahkan ke lembar "${ws.displayCategoryTitle}".`);
  };

  const handleRemoveLastExtraDay = (ws: (typeof worksheetsComputed)[number]) => {
    if (!guardUnlocked()) return;
    if (ws.totalDays <= baseAutoDays) return;
    const removedDay = ws.totalDays;
    if (!guardDayUnlocked(removedDay)) return;
    const nextCount = ws.totalDays - 1;
    const key = `${ws.photoGroupKey}__day_${removedDay}`;
    updateWorksheetConfig(ws.config.id, (cfg) => {
      const copy = { ...cfg };
      if (nextCount <= baseAutoDays) {
        delete copy.customDayCount;
      } else {
        copy.customDayCount = nextCount;
      }
      return copy;
    });
    setIkssData((prev) => {
      const nextOverrides: Record<string, IkssDayOverride> = { ...(prev.dayOverrides || {}) };
      delete nextOverrides[key];
      const nextState: IkssDataState = { ...prev };
      if (Object.keys(nextOverrides).length === 0) {
        delete nextState.dayOverrides;
      } else {
        nextState.dayOverrides = nextOverrides;
      }
      return nextState;
    });
    showNotice("info", `Baris tambahan Hari Ke-${removedDay} dihapus.`);
  };

  const handleToggleTableEditMode = () => {
    if (!guardUnlocked()) return;
    if (isTableEditMode) {
      setIsTableEditMode(false);
      setIsEditingIdentity(false);
      setEditingAkgWsId(null);
      setBulkCellDrafts({});
      setBulkCellErrors({});
      setFotoDateError(null);
      setConfirmResetAllEdits(false);
    } else {
      setEditingGiziKey(null);
      setEditingMenuKey(null);
      setGiziRowErrors({});
      setFotoDateError(null);
      setIsTableEditMode(true);
    }
  };

  // Per-row Pencil edit for IKSS Nilai Gizi
  const startEditGiziRow = (ws: (typeof worksheetsComputed)[number], hariKe: number) => {
    if (!guardDayUnlocked(hariKe)) return;
    const row = ws.dailyRows.find((r) => r.hariKe === hariKe);
    if (!row) return;
    setEditingGiziKey(`${ws.config.id}__${hariKe}`);
    setGiziRowErrors({});
    setGiziRowDraft({
      tanggal: row.formattedDate,
      namaMenu: row.namaMenu || "",
      energi: row.hasNutrition || row.editedFields.energi ? formatDec1(row.energi) : "",
      protein: row.hasNutrition || row.editedFields.protein ? formatDec1(row.protein) : "",
      lemak: row.hasNutrition || row.editedFields.lemak ? formatDec1(row.lemak) : "",
      kh: row.hasNutrition || row.editedFields.kh ? formatDec1(row.kh) : "",
      serat: row.hasNutrition || row.editedFields.serat ? formatDec1(row.serat) : "",
      jumlahManfaat: String(row.jumlahManfaat),
    });
  };

  const updateGiziRowDraftField = (field: keyof GiziRowDraft, raw: string) => {
    setGiziRowDraft((prev) => ({ ...prev, [field]: raw }));
    if (field === "tanggal") {
      const dateCheck = validateDateAgainstActivePeriod(
        raw,
        effectivePeriodDates,
        effectiveScheduleConfig,
        {
          allowEmpty: true,
          fieldLabel: "Tanggal Nilai Gizi",
        }
      );
      setGiziRowErrors((prev) => {
        const next = { ...prev };
        if (!dateCheck.valid && dateCheck.error) next.tanggal = dateCheck.error;
        else delete next.tanggal;
        return next;
      });
      return;
    }
    if (
      field === "energi" ||
      field === "protein" ||
      field === "lemak" ||
      field === "kh" ||
      field === "serat" ||
      field === "jumlahManfaat"
    ) {
      const parsed = parseNonNegativeNumber(raw, {
        integer: field === "jumlahManfaat",
        label: NUTRIENT_FIELD_LABELS[field],
      });
      setGiziRowErrors((prev) => {
        const next = { ...prev };
        if (!parsed.valid && parsed.error) next[field] = parsed.error;
        else delete next[field];
        return next;
      });
    }
  };

  const saveEditGiziRow = (ws: (typeof worksheetsComputed)[number], hariKe: number) => {
    if (!guardDayUnlocked(hariKe)) return;
    const row = ws.dailyRows.find((r) => r.hariKe === hariKe);
    if (!row) return;

    const numFields: IkssNumericField[] = [
      "energi",
      "protein",
      "lemak",
      "kh",
      "serat",
      "jumlahManfaat",
    ];
    const errors: Record<string, string> = {};
    const parsedValues: Record<IkssNumericField, number> = {
      energi: 0,
      protein: 0,
      lemak: 0,
      kh: 0,
      serat: 0,
      jumlahManfaat: 0,
    };

    const dateCheck = validateDateAgainstActivePeriod(
      giziRowDraft.tanggal,
      effectivePeriodDates,
      effectiveScheduleConfig,
      {
        allowEmpty: true,
        fieldLabel: `Tanggal Nilai Gizi Hari Ke-${hariKe}`,
      }
    );
    if (!dateCheck.valid && dateCheck.error) {
      errors.tanggal = dateCheck.error;
    }

    numFields.forEach((f) => {
      const res = parseNonNegativeNumber(giziRowDraft[f], {
        integer: f === "jumlahManfaat",
        label: NUTRIENT_FIELD_LABELS[f],
      });
      if (!res.valid && res.error) {
        errors[f] = res.error;
      } else {
        parsedValues[f] = res.value;
      }
    });

    if (Object.keys(errors).length > 0) {
      setGiziRowErrors(errors);
      showNotice("error", Object.values(errors)[0]);
      return;
    }

    const trimmedTanggal = giziRowDraft.tanggal.trim();
    const trimmedMenu = giziRowDraft.namaMenu.trim();
    const autoMap: Record<IkssNumericField, number> = {
      energi: Math.round(row.autoEnergi * 10) / 10,
      protein: Math.round(row.autoProtein * 10) / 10,
      lemak: Math.round(row.autoLemak * 10) / 10,
      kh: Math.round(row.autoKh * 10) / 10,
      serat: Math.round(row.autoSerat * 10) / 10,
      jumlahManfaat: row.autoJumlahManfaat,
    };

    const patch: Parameters<typeof patchDayOverride>[2] = {
      tanggal:
        trimmedTanggal === "" || trimmedTanggal === row.autoFormattedDate.trim()
          ? null
          : trimmedTanggal,
      namaMenu:
        trimmedMenu === "" || trimmedMenu === (row.autoNamaMenu || "").trim()
          ? null
          : trimmedMenu,
    };

    numFields.forEach((f) => {
      if (f !== "jumlahManfaat" && giziRowDraft[f].trim() === "") {
        patch[f] = null;
        return;
      }
      const isUnchangedFromAuto =
        Math.abs(parsedValues[f] - autoMap[f]) < 0.001 && !row.editedFields[f];
      patch[f] = isUnchangedFromAuto ? null : parsedValues[f];
    });

    patchDayOverride(ws.photoGroupKey, hariKe, patch);
    setEditingGiziKey(null);
    setGiziRowErrors({});
    showNotice("success", NOTIF_MESSAGES.OPERATIONAL_SUCCESS);
  };

  // Global Edit Mode live cell handlers
  const handleBulkNumericChange = (
    ws: (typeof worksheetsComputed)[number],
    hariKe: number,
    field: IkssNumericField,
    raw: string
  ) => {
    if (!guardDayUnlocked(hariKe)) return;
    const cellKey = `${ws.config.id}:${hariKe}:${field}`;
    setBulkCellDrafts((prev) => ({ ...prev, [cellKey]: raw }));

    if (field !== "jumlahManfaat" && raw.trim() === "") {
      setBulkCellErrors((prev) => {
        if (!prev[cellKey]) return prev;
        const copy = { ...prev };
        delete copy[cellKey];
        return copy;
      });
      patchDayOverride(ws.photoGroupKey, hariKe, { [field]: null });
      return;
    }

    const res = parseNonNegativeNumber(raw, {
      integer: field === "jumlahManfaat",
      label: NUTRIENT_FIELD_LABELS[field],
    });

    if (!res.valid && res.error) {
      setBulkCellErrors((prev) => ({ ...prev, [cellKey]: res.error! }));
      return;
    }

    setBulkCellErrors((prev) => {
      if (!prev[cellKey]) return prev;
      const copy = { ...prev };
      delete copy[cellKey];
      return copy;
    });

    patchDayOverride(ws.photoGroupKey, hariKe, { [field]: res.value });
  };

  const handleBulkNumericBlur = (wsId: string, hariKe: number, field: IkssNumericField) => {
    const cellKey = `${wsId}:${hariKe}:${field}`;
    setBulkCellDrafts((prev) => {
      if (!(cellKey in prev)) return prev;
      const copy = { ...prev };
      delete copy[cellKey];
      return copy;
    });
    setBulkCellErrors((prev) => {
      if (!(cellKey in prev)) return prev;
      const copy = { ...prev };
      delete copy[cellKey];
      return copy;
    });
  };

  const handleBulkDateChange = (
    ws: (typeof worksheetsComputed)[number],
    hariKe: number,
    raw: string
  ) => {
    if (!guardDayUnlocked(hariKe)) return;
    const row = ws.dailyRows.find((r) => r.hariKe === hariKe);
    if (!row) return;
    const cellKey = `${ws.config.id}:${hariKe}:tanggal`;
    setBulkCellDrafts((prev) => ({ ...prev, [cellKey]: raw }));

    const trimmed = raw.trim();
    if (trimmed === "" || trimmed === row.autoFormattedDate.trim()) {
      setBulkCellErrors((prev) => {
        if (!prev[cellKey]) return prev;
        const copy = { ...prev };
        delete copy[cellKey];
        return copy;
      });
      patchDayOverride(ws.photoGroupKey, hariKe, { tanggal: null });
      return;
    }

    const res = validateDateAgainstActivePeriod(
      raw,
      effectivePeriodDates,
      effectiveScheduleConfig,
      {
        fieldLabel: `Tanggal IKSS Hari Ke-${hariKe}`,
      }
    );

    if (!res.valid && res.error) {
      setBulkCellErrors((prev) => ({ ...prev, [cellKey]: res.error! }));
      return;
    }

    setBulkCellErrors((prev) => {
      if (!prev[cellKey]) return prev;
      const copy = { ...prev };
      delete copy[cellKey];
      return copy;
    });
    patchDayOverride(ws.photoGroupKey, hariKe, { tanggal: trimmed });
  };

  const handleBulkDateBlur = (wsId: string, hariKe: number) => {
    const cellKey = `${wsId}:${hariKe}:tanggal`;
    const err = bulkCellErrors[cellKey];
    if (err) {
      showNotice("error", err);
    }
    setBulkCellDrafts((prev) => {
      if (!(cellKey in prev)) return prev;
      const copy = { ...prev };
      delete copy[cellKey];
      return copy;
    });
    setBulkCellErrors((prev) => {
      if (!(cellKey in prev)) return prev;
      const copy = { ...prev };
      delete copy[cellKey];
      return copy;
    });
  };

  const handleBulkTextChange = (
    ws: (typeof worksheetsComputed)[number],
    hariKe: number,
    field: "tanggal" | "namaMenu" | "namaSppg" | "idSppg",
    value: string
  ) => {
    if (!guardDayUnlocked(hariKe)) return;
    const row = ws.dailyRows.find((r) => r.hariKe === hariKe);
    if (!row) return;
    if (field === "tanggal") {
      handleBulkDateChange(ws, hariKe, value);
    } else if (field === "namaMenu") {
      patchDayOverride(ws.photoGroupKey, hariKe, {
        namaMenu: value.trim() === (row.autoNamaMenu || "").trim() ? null : value,
      });
    } else if (field === "namaSppg") {
      patchDayOverride(ws.photoGroupKey, hariKe, {
        namaSppg: value.trim() === effectiveIdentity.namaLembaga.trim() ? null : value,
      });
    } else if (field === "idSppg") {
      patchDayOverride(ws.photoGroupKey, hariKe, {
        idSppg: value.trim() === effectiveIdentity.idSPPG.trim() ? null : value,
      });
    }
  };

  const handleAkgNumericChange = (wsId: string, field: IkssAkgNumericField, raw: string) => {
    if (!guardUnlocked()) return;
    const cellKey = `${wsId}:akg:${field}`;
    setBulkCellDrafts((prev) => ({ ...prev, [cellKey]: raw }));
    const res = parseNonNegativeNumber(raw, {
      integer: false,
      label: `Rujukan AKG ${NUTRIENT_FIELD_LABELS[field]}`,
    });
    if (!res.valid && res.error) {
      setBulkCellErrors((prev) => ({ ...prev, [cellKey]: res.error! }));
      return;
    }
    setBulkCellErrors((prev) => {
      if (!prev[cellKey]) return prev;
      const copy = { ...prev };
      delete copy[cellKey];
      return copy;
    });
    updateWorksheetConfig(wsId, (cfg) => ({
      ...cfg,
      akgOverride: {
        ...(cfg.akgOverride || {}),
        [field]: res.value,
      },
    }));
  };

  const handleAkgNumericBlur = (wsId: string, field: IkssAkgNumericField) => {
    const cellKey = `${wsId}:akg:${field}`;
    setBulkCellDrafts((prev) => {
      if (!(cellKey in prev)) return prev;
      const copy = { ...prev };
      delete copy[cellKey];
      return copy;
    });
    setBulkCellErrors((prev) => {
      if (!(cellKey in prev)) return prev;
      const copy = { ...prev };
      delete copy[cellKey];
      return copy;
    });
  };

  const resetAkgOverride = (wsId: string) => {
    if (!guardUnlocked()) return;
    updateWorksheetConfig(wsId, (cfg) => {
      const copy = { ...cfg };
      delete copy.akgOverride;
      return copy;
    });
    setEditingAkgWsId(null);
    showNotice("info", "Rujukan AKG dikembalikan ke standar otomatis kategori terpilih.");
  };

  // Per-row Pencil edit for IKSS Foto Menu (edits Tanggal, Nama SPPG, ID SPPG, Nama Menu, Catatan)
  const startEditDayMenu = (ws: (typeof worksheetsComputed)[number], hariKe: number) => {
    if (!guardDayUnlocked(hariKe)) return;
    const row = ws.dailyRows.find((r) => r.hariKe === hariKe);
    const meta = getPostMetaForWsDay(ws.photoGroupKey, hariKe);
    setEditingMenuKey(`${ws.config.id}__${hariKe}`);
    setEditDateDraft(row?.formattedDate ?? "");
    setEditSppgDraft(row?.namaSppg ?? effectiveIdentity.namaLembaga);
    setEditIdSppgDraft(row?.idSppg ?? effectiveIdentity.idSPPG);
    setEditMenuDraft(row?.namaMenu ?? "");
    setEditCaptionDraft(meta?.caption ?? "");
    setFotoDateError(null);
  };

  const handleEditFotoDateChange = (hariKe: number, raw: string) => {
    setEditDateDraft(raw);
    const res = validateDateAgainstActivePeriod(
      raw,
      effectivePeriodDates,
      effectiveScheduleConfig,
      {
        allowEmpty: true,
        fieldLabel: `Tanggal Foto Menu Hari Ke-${hariKe}`,
      }
    );
    setFotoDateError(!res.valid && res.error ? res.error : null);
  };

  const saveEditDayMenu = (ws: (typeof worksheetsComputed)[number], hariKe: number) => {
    if (!guardDayUnlocked(hariKe)) return;
    const row = ws.dailyRows.find((r) => r.hariKe === hariKe);
    if (!row) return;
    const trimmedDate = editDateDraft.trim();
    const dateCheck = validateDateAgainstActivePeriod(
      trimmedDate,
      effectivePeriodDates,
      effectiveScheduleConfig,
      {
        allowEmpty: true,
        fieldLabel: `Tanggal Foto Menu Hari Ke-${hariKe}`,
      }
    );
    if (!dateCheck.valid && dateCheck.error) {
      setFotoDateError(dateCheck.error);
      showNotice("error", dateCheck.error);
      return;
    }

    const trimmedSppg = editSppgDraft.trim();
    const trimmedIdSppg = editIdSppgDraft.trim();
    const trimmedMenu = editMenuDraft.trim();

    patchDayOverride(
      ws.photoGroupKey,
      hariKe,
      {
        tanggal:
          trimmedDate === "" || trimmedDate === row.autoFormattedDate.trim()
            ? null
            : trimmedDate,
        namaSppg:
          trimmedSppg === "" || trimmedSppg === effectiveIdentity.namaLembaga.trim()
            ? null
            : trimmedSppg,
        idSppg:
          trimmedIdSppg === "" || trimmedIdSppg === effectiveIdentity.idSPPG.trim()
            ? null
            : trimmedIdSppg,
        namaMenu:
          trimmedMenu === "" || trimmedMenu === (row.autoNamaMenu || "").trim()
            ? null
            : trimmedMenu,
      },
      editCaptionDraft.trim()
    );
    setEditingMenuKey(null);
    setFotoDateError(null);
    showNotice("success", NOTIF_MESSAGES.OPERATIONAL_SUCCESS);
  };

  // =========================================================================
  // SIMPAN KE MENU ARSIP
  // =========================================================================

  const handleSaveIkssToArchive = () => {
    const isNilaiGizi = subView === "nilai_gizi";
    const worksheets: SavedDocArchiveWorksheet[] = worksheetsComputed.map((ws) => {
      if (isNilaiGizi) {
        return {
          title: `REKAPAN NILAI GIZI ${ws.displayCategoryTitle}`,
          sasaranLabel: ws.displayCategoryTitle,
          headers: [
            "Hari, Tanggal",
            "Kategori",
            "Nama Menu",
            "Energi (kkal)",
            "Protein (g)",
            "Lemak (g)",
            "Karbohidrat (g)",
            "Serat (g)",
            "Jumlah PM",
          ],
          rows: [
            ...ws.dailyRows.map((r) => [
              r.formattedDate,
              ws.displayCategoryTitle,
              r.namaMenu || "-",
              r.hasNutrition ? formatDec1(r.energi) : "-",
              r.hasNutrition ? formatDec1(r.protein) : "-",
              r.hasNutrition ? formatDec1(r.lemak) : "-",
              r.hasNutrition ? formatDec1(r.kh) : "-",
              r.hasNutrition ? formatDec1(r.serat) : "-",
              String(r.jumlahManfaat),
            ]),
            [
              "Nilai Rata-Rata",
              ws.displayCategoryTitle,
              "",
              ws.summary.activeNutriDays > 0 ? formatDec1(ws.summary.avgEnergi) : "-",
              ws.summary.activeNutriDays > 0 ? formatDec1(ws.summary.avgProtein) : "-",
              ws.summary.activeNutriDays > 0 ? formatDec1(ws.summary.avgLemak) : "-",
              ws.summary.activeNutriDays > 0 ? formatDec1(ws.summary.avgKh) : "-",
              ws.summary.activeNutriDays > 0 ? formatDec1(ws.summary.avgSerat) : "-",
              `${ws.summary.avgManfaat} Orang`,
            ],
            [
              ws.effectiveAkg.label,
              "",
              "",
              String(ws.effectiveAkg.energi),
              String(ws.effectiveAkg.protein),
              String(ws.effectiveAkg.lemak),
              String(ws.effectiveAkg.kh),
              String(ws.effectiveAkg.serat),
              "",
            ],
            [
              "% Kebutuhan 90-110%",
              "",
              "",
              ws.summary.activeNutriDays > 0 ? `${ws.summary.pctEnergi}%` : "-",
              ws.summary.activeNutriDays > 0 ? `${ws.summary.pctProtein}%` : "-",
              ws.summary.activeNutriDays > 0 ? `${ws.summary.pctLemak}%` : "-",
              ws.summary.activeNutriDays > 0 ? `${ws.summary.pctKh}%` : "-",
              ws.summary.activeNutriDays > 0 ? `${ws.summary.pctSerat}%` : "-",
              "",
            ],
          ],
        };
      }

      return {
        title: `REKAPAN FOTO MENU ${ws.displayCategoryTitle}`,
        sasaranLabel: ws.displayCategoryTitle,
        headers: [
          "Hari Ke",
          "Nama SPPG",
          "ID SPPG",
          "Hari / Tanggal",
          "Nama Menu",
          "Catatan",
          "Status Foto",
        ],
        rows: ws.dailyRows.map((r) => {
          const hasPhoto = Boolean(getPhotoForWsDay(ws.photoGroupKey, r.hariKe));
          const meta = getPostMetaForWsDay(ws.photoGroupKey, r.hariKe);
          const status = !hasPhoto
            ? "Belum Foto"
            : meta?.posted
            ? "Diposting"
            : "Draft";
          return [
            String(r.hariKe),
            (r.namaSppg || effectiveIdentity.namaLembaga || "-").toUpperCase(),
            (r.idSppg || effectiveIdentity.idSPPG || "-").toUpperCase(),
            r.formattedDate,
            r.namaMenu || "-",
            r.caption || "-",
            status,
          ];
        }),
      };
    });

    const titlePrefix = isNilaiGizi ? "IKSS Nilai Gizi" : "IKSS Foto Menu";
    const sasaranSummary =
      worksheetsComputed.length > 1
        ? `${worksheetsComputed.length} Kelompok Sasaran (${worksheetsComputed
            .map((w) => w.displayCategoryTitle)
            .slice(0, 2)
            .join(", ")}${worksheetsComputed.length > 2 ? ", ..." : ""})`
        : displayCategoryTitle;

    const archive: SavedDocArchive = {
      id: `arsip_ikss_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      source: "ikss",
      subType: subView,
      title: `${titlePrefix} — ${sasaranSummary}`,
      periodeLabel: displayPeriodeBulan,
      sppgName: effectiveIdentity.namaLembaga || profile.namaLembaga || "",
      idSppg: effectiveIdentity.idSPPG || profile.idSPPG || "",
      sasaranSummary,
      savedAt: new Date().toISOString(),
      worksheetConfigs: worksheetConfigs.map((c) => ({ ...c })),
      worksheets,
    };

    onSaveToArchive?.(archive);
    setSavedArchiveNotice(NOTIF_MESSAGES.OPERATIONAL_SUCCESS);
  };

  // =========================================================================
  // PRINT / PDF / EXCEL EXPORTS
  // =========================================================================

  const multiSuffix =
    worksheetsComputed.length > 1
      ? `${worksheetsComputed.length}_Kelompok_Sasaran`
      : displayCategoryTitle;
  const activeFilename =
    subView === "nilai_gizi"
      ? `IKSS_Nilai_Gizi_${multiSuffix.replace(/[^A-Za-z0-9]+/g, "_")}`
      : `IKSS_Foto_Menu_${multiSuffix.replace(/[^A-Za-z0-9]+/g, "_")}`;

  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();
    const usedSheetNames = new Set<string>();
    const makeSheetName = (rawTitle: string, idx: number) => {
      const cleaned = rawTitle
        .replace(/[\\/?*[\]:]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      let candidate = (cleaned || `Lembar ${idx + 1}`).slice(0, 31);
      if (usedSheetNames.has(candidate)) {
        const tag = `_${idx + 1}`;
        candidate = `${candidate.slice(0, 31 - tag.length)}${tag}`;
      }
      usedSheetNames.add(candidate);
      return candidate;
    };

    worksheetsComputed.forEach((ws, wsIdx) => {
      const identityRows = [
        [
          subView === "nilai_gizi"
            ? `REKAPAN NILAI GIZI ${ws.displayCategoryTitle}`
            : `REKAPAN MENU ${ws.displayCategoryTitle}`,
        ],
        ["Nama SPPG", ":", (effectiveIdentity.namaLembaga || "").toUpperCase()],
        ["ID SPPG", ":", (effectiveIdentity.idSPPG || "").toUpperCase()],
        ["Alamat", ":", effectiveIdentity.alamat || ""],
        ["Kab/Kota", ":", (effectiveIdentity.kabKota || "").toUpperCase()],
        ["Provinsi", ":", (effectiveIdentity.provinsi || "").toUpperCase()],
        ["Nama SPPI/AG", ":", effectiveIdentity.namaAhliGizi || ""],
        ["Nomor Handphone", ":", effectiveIdentity.noHpSPPI || ""],
        ["Periode/Bulan", ":", displayPeriodeBulan],
        [],
      ];

      if (subView === "nilai_gizi") {
        const sheetData: any[][] = [
          ...identityRows,
          [
            "Hari / Tanggal",
            "Nama Menu",
            "Energi (kkal)",
            "Protein (gram)",
            "Lemak (gram)",
            "Karbohidrat (gram)",
            "Serat (gram)",
            "Jumlah Manfaat",
          ],
          ...ws.dailyRows.map((r) => [
            r.formattedDate,
            r.namaMenu || "-",
            r.hasNutrition ? Number(formatDec1(r.energi)) : "-",
            r.hasNutrition ? Number(formatDec1(r.protein)) : "-",
            r.hasNutrition ? Number(formatDec1(r.lemak)) : "-",
            r.hasNutrition ? Number(formatDec1(r.kh)) : "-",
            r.hasNutrition ? Number(formatDec1(r.serat)) : "-",
            r.jumlahManfaat,
          ]),
          [
            "Total Nilai Gizi",
            "",
            ws.summary.activeNutriDays > 0 ? Number(formatDec1(ws.summary.totalEnergi)) : "-",
            ws.summary.activeNutriDays > 0 ? Number(formatDec1(ws.summary.totalProtein)) : "-",
            ws.summary.activeNutriDays > 0 ? Number(formatDec1(ws.summary.totalLemak)) : "-",
            ws.summary.activeNutriDays > 0 ? Number(formatDec1(ws.summary.totalKh)) : "-",
            ws.summary.activeNutriDays > 0 ? Number(formatDec1(ws.summary.totalSerat)) : "-",
            ws.summary.totalManfaat,
          ],
          [
            "Jumlah Hari",
            "",
            `${ws.summary.activeNutriDays} Hari`,
            `${ws.summary.activeNutriDays} Hari`,
            `${ws.summary.activeNutriDays} Hari`,
            `${ws.summary.activeNutriDays} Hari`,
            `${ws.summary.activeNutriDays} Hari`,
            `${ws.summary.activePmDays} Hari`,
          ],
          [
            "Nilai Rata-Rata",
            "",
            ws.summary.activeNutriDays > 0 ? Number(formatDec1(ws.summary.avgEnergi)) : "-",
            ws.summary.activeNutriDays > 0 ? Number(formatDec1(ws.summary.avgProtein)) : "-",
            ws.summary.activeNutriDays > 0 ? Number(formatDec1(ws.summary.avgLemak)) : "-",
            ws.summary.activeNutriDays > 0 ? Number(formatDec1(ws.summary.avgKh)) : "-",
            ws.summary.activeNutriDays > 0 ? Number(formatDec1(ws.summary.avgSerat)) : "-",
            `${ws.summary.avgManfaat} Orang`,
          ],
          [
            ws.effectiveAkg.label,
            "",
            ws.effectiveAkg.energi,
            ws.effectiveAkg.protein,
            ws.effectiveAkg.lemak,
            ws.effectiveAkg.kh,
            ws.effectiveAkg.serat,
            "",
          ],
          [
            "% Kebutuhan 90-110%",
            "",
            ws.summary.activeNutriDays > 0 ? `${ws.summary.pctEnergi}%` : "-",
            ws.summary.activeNutriDays > 0 ? `${ws.summary.pctProtein}%` : "-",
            ws.summary.activeNutriDays > 0 ? `${ws.summary.pctLemak}%` : "-",
            ws.summary.activeNutriDays > 0 ? `${ws.summary.pctKh}%` : "-",
            ws.summary.activeNutriDays > 0 ? `${ws.summary.pctSerat}%` : "-",
            "",
          ],
        ];
        const sheet = XLSX.utils.aoa_to_sheet(sheetData);
        sheet["!cols"] = [
          { wch: 24 },
          { wch: 44 },
          { wch: 14 },
          { wch: 14 },
          { wch: 14 },
          { wch: 16 },
          { wch: 13 },
          { wch: 15 },
        ];
        const name =
          worksheetsComputed.length === 1
            ? "IKSS Nilai Gizi"
            : makeSheetName(ws.displayCategoryTitle, wsIdx);
        XLSX.utils.book_append_sheet(wb, sheet, name);
      } else {
        const sheetData: any[][] = [
          ...identityRows,
          [
            "Hari Ke",
            "Nama SPPG",
            "ID SPPG",
            "Hari / Tanggal",
            "Nama Menu",
            "Catatan",
            "Status Foto Menu",
          ],
          ...ws.dailyRows.map((r) => {
            const hasPhoto = Boolean(getPhotoForWsDay(ws.photoGroupKey, r.hariKe));
            const meta = getPostMetaForWsDay(ws.photoGroupKey, r.hariKe);
            const status = !hasPhoto
              ? "Belum Diunggah"
              : meta?.posted
              ? `Diposting (${formatShortTimestamp(meta.postedAt)})`
              : "Draft (Belum Diposting)";
            return [
              r.hariKe,
              (r.namaSppg || effectiveIdentity.namaLembaga || "").toUpperCase(),
              (r.idSppg || effectiveIdentity.idSPPG || "").toUpperCase(),
              r.formattedDate,
              r.namaMenu || "-",
              r.caption || "-",
              status,
            ];
          }),
        ];
        const sheet = XLSX.utils.aoa_to_sheet(sheetData);
        sheet["!cols"] = [
          { wch: 10 },
          { wch: 32 },
          { wch: 14 },
          { wch: 24 },
          { wch: 44 },
          { wch: 24 },
          { wch: 28 },
        ];
        const name =
          worksheetsComputed.length === 1
            ? "IKSS Foto Menu"
            : makeSheetName(ws.displayCategoryTitle, wsIdx);
        XLSX.utils.book_append_sheet(wb, sheet, name);
      }
    });

    XLSX.writeFile(wb, `${activeFilename}.xlsx`);
  };

  const handleExportWord = async (
    targetPaper: WordPaperSize,
    targetOrientation: WordOrientation
  ) => {
    const wordWorksheets: IkssWordWorksheet[] = worksheetsComputed.map((ws) => ({
      displayCategoryTitle: ws.displayCategoryTitle,
      dailyRows: ws.dailyRows.map((r) => {
        const isPopulated = r.hasNutrition || r.editedFields.energi || r.editedFields.protein || r.editedFields.lemak || r.editedFields.kh || r.editedFields.serat;
        return {
          formattedDate: r.formattedDate || "-",
          namaMenu: r.namaMenu || "-",
          energi: r.hasNutrition || r.editedFields.energi ? formatDec1(r.energi) : isPopulated ? "0,0" : "-",
          protein: r.hasNutrition || r.editedFields.protein ? formatDec1(r.protein) : isPopulated ? "0,0" : "-",
          lemak: r.hasNutrition || r.editedFields.lemak ? formatDec1(r.lemak) : isPopulated ? "0,0" : "-",
          kh: r.hasNutrition || r.editedFields.kh ? formatDec1(r.kh) : isPopulated ? "0,0" : "-",
          serat: r.hasNutrition || r.editedFields.serat ? formatDec1(r.serat) : isPopulated ? "0,0" : "-",
          jumlahManfaat: r.jumlahManfaat,
        };
      }),
      summary: {
        activeNutriDays: ws.summary.activeNutriDays,
        activePmDays: ws.summary.activePmDays,
        totalEnergi: ws.summary.activeNutriDays > 0 ? formatDec1(ws.summary.totalEnergi) : "-",
        totalProtein: ws.summary.activeNutriDays > 0 ? formatDec1(ws.summary.totalProtein) : "-",
        totalLemak: ws.summary.activeNutriDays > 0 ? formatDec1(ws.summary.totalLemak) : "-",
        totalKh: ws.summary.activeNutriDays > 0 ? formatDec1(ws.summary.totalKh) : "-",
        totalSerat: ws.summary.activeNutriDays > 0 ? formatDec1(ws.summary.totalSerat) : "-",
        totalManfaat: ws.summary.totalManfaat,
        avgEnergi: ws.summary.activeNutriDays > 0 ? formatDec1(ws.summary.avgEnergi) : "-",
        avgProtein: ws.summary.activeNutriDays > 0 ? formatDec1(ws.summary.avgProtein) : "-",
        avgLemak: ws.summary.activeNutriDays > 0 ? formatDec1(ws.summary.avgLemak) : "-",
        avgKh: ws.summary.activeNutriDays > 0 ? formatDec1(ws.summary.avgKh) : "-",
        avgSerat: ws.summary.activeNutriDays > 0 ? formatDec1(ws.summary.avgSerat) : "-",
        avgManfaat: ws.summary.avgManfaat,
        pctEnergi: ws.summary.pctEnergi,
        pctProtein: ws.summary.pctProtein,
        pctLemak: ws.summary.pctLemak,
        pctKh: ws.summary.pctKh,
        pctSerat: ws.summary.pctSerat,
      },
      effectiveAkg: {
        label: ws.effectiveAkg.label,
        energi: ws.effectiveAkg.energi,
        protein: ws.effectiveAkg.protein,
        lemak: ws.effectiveAkg.lemak,
        kh: ws.effectiveAkg.kh,
        serat: ws.effectiveAkg.serat,
      },
      fotoRows: ws.dailyRows.map((r) => ({
        hariKe: r.hariKe,
        namaSppg: r.namaSppg || effectiveIdentity.namaLembaga || "-",
        idSppg: r.idSppg || effectiveIdentity.idSPPG || "-",
        formattedDate: r.formattedDate || "-",
        namaMenu: r.namaMenu || "-",
        caption: r.caption || "",
        photoSrc: getPhotoForWsDay(ws.photoGroupKey, r.hariKe),
      })),
    }));

    return generateIkssDocxBlob({
      subView,
      includeKop: !!ikssData.showKopOnIkss,
      periodeLabel: displayPeriodeBulan,
      identity: {
        namaLembaga: effectiveIdentity.namaLembaga,
        idSPPG: effectiveIdentity.idSPPG,
        alamat: effectiveIdentity.alamat,
        kabKota: effectiveIdentity.kabKota,
        provinsi: effectiveIdentity.provinsi,
        namaAhliGizi: effectiveIdentity.namaAhliGizi,
        noHpSPPI: effectiveIdentity.noHpSPPI,
      },
      worksheets: wordWorksheets,
      filenameRaw: activeFilename,
      profile,
      kopLines: [kopLine1, kopLine2, kopLine3, kopLine4],
      leftLogo,
      rightLogo,
      kopConfig,
      paperSize: targetPaper,
      orientation: targetOrientation,
    });
  };

  // Visibility flags for interactive inputs
  const showInlineTableInputs = isTableEditMode;
  const showIdentityInputs = isTableEditMode || isEditingIdentity;

  const activeValidationMessages = useMemo(() => {
    const msgs = [
      ...Object.values(giziRowErrors),
      ...Object.values(bulkCellErrors),
      ...(fotoDateError ? [fotoDateError] : []),
    ];
    return Array.from(new Set(msgs));
  }, [giziRowErrors, bulkCellErrors, fotoDateError]);

  const renderIdentityBlock = () => {
    const identityFields: Array<{
      key: keyof IkssIdentityOverride | "periode";
      label: string;
      val: string;
      displayVal: string;
      placeholder: string;
      uppercase?: boolean;
    }> = [
      {
        key: "namaLembaga",
        label: "Nama SPPG",
        val: effectiveIdentity.namaLembaga,
        displayVal: (effectiveIdentity.namaLembaga || "-").toUpperCase(),
        placeholder: profile.namaLembaga || "Nama SPPG",
        uppercase: true,
      },
      {
        key: "idSPPG",
        label: "ID SPPG",
        val: effectiveIdentity.idSPPG,
        displayVal: (effectiveIdentity.idSPPG || "-").toUpperCase(),
        placeholder: profile.idSPPG || "ID SPPG",
        uppercase: true,
      },
      {
        key: "alamat",
        label: "Alamat",
        val: effectiveIdentity.alamat,
        displayVal: effectiveIdentity.alamat || "-",
        placeholder: profile.alamat || "Alamat SPPG",
      },
      {
        key: "kabKota",
        label: "Kab/Kota",
        val: effectiveIdentity.kabKota,
        displayVal: (effectiveIdentity.kabKota || "-").toUpperCase(),
        placeholder: profile.kabKota || "Kabupaten / Kota",
        uppercase: true,
      },
      {
        key: "provinsi",
        label: "Provinsi",
        val: effectiveIdentity.provinsi,
        displayVal: (effectiveIdentity.provinsi || "-").toUpperCase(),
        placeholder: profile.provinsi || "Provinsi",
        uppercase: true,
      },
      {
        key: "namaAhliGizi",
        label: "Nama SPPI/AG",
        val: effectiveIdentity.namaAhliGizi,
        displayVal: effectiveIdentity.namaAhliGizi || "-",
        placeholder: profile.namaAhliGizi || "Nama SPPI / Ahli Gizi",
      },
      {
        key: "noHpSPPI",
        label: "Nomor Handphone",
        val: effectiveIdentity.noHpSPPI,
        displayVal: effectiveIdentity.noHpSPPI || "-",
        placeholder: profile.noHpSPPI || "Nomor Handphone",
      },
      {
        key: "periode",
        label: "Periode/Bulan",
        val: ikssData.customPeriodeLabel ?? "",
        displayVal: displayPeriodeBulan,
        placeholder: autoPeriodeBulan,
        uppercase: true,
      },
    ];

    return (
      <div className="relative border-x border-black bg-white text-black">
        <div className="no-print absolute top-1 right-1.5 z-10 flex items-center gap-1 font-sans">
          {(hasIdentityOverride || Boolean(ikssData.customPeriodeLabel)) && (
            <button
              type="button"
              disabled={isLocked}
              onClick={resetIdentityOverrides}
              title="Kembalikan Identitas ke Profil SPPG"
              className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 disabled:opacity-40 disabled:cursor-not-allowed text-slate-600 text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Profil</span>
            </button>
          )}
          <button
            type="button"
            disabled={isLocked}
            onClick={() => {
              if (!guardUnlocked()) return;
              setIsEditingIdentity((v) => !v);
            }}
            title={showIdentityInputs ? "Selesai Edit Identitas" : "Edit Identitas & Judul Tabel"}
            className={`px-2 py-0.5 rounded text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer transition disabled:opacity-40 disabled:cursor-not-allowed ${
              showIdentityInputs
                ? "bg-emerald-600 text-white hover:bg-emerald-700"
                : "bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-800"
            }`}
          >
            {showIdentityInputs ? (
              <>
                <Check className="w-3 h-3" />
                <span>Selesai</span>
              </>
            ) : (
              <>
                <Pencil className="w-3 h-3" />
                <span>Edit Identitas</span>
              </>
            )}
          </button>
        </div>

        <table
          className="w-full text-[11px] leading-snug bg-white text-black"
          style={{ fontFamily: "Arial, Helvetica, sans-serif", borderCollapse: "collapse" }}
        >
          <tbody>
            {identityFields.map((item) => (
              <tr key={item.key}>
                <td className="px-2 py-0.5 font-bold w-[165px] align-middle">{item.label}</td>
                <td className="px-1 py-0.5 font-bold w-[14px] text-center align-middle">:</td>
                <td className="px-1.5 py-0.5 font-bold align-middle pr-28 print:pr-1.5">
                  {showIdentityInputs ? (
                    <>
                      <input
                        type="text"
                        value={item.val}
                        placeholder={item.placeholder}
                        onChange={(e) => {
                          if (item.key === "periode") {
                            setIkssData((prev) => ({
                              ...prev,
                              customPeriodeLabel: e.target.value,
                            }));
                          } else {
                            updateIdentityField(item.key, e.target.value);
                          }
                        }}
                        className={`print:hidden w-full max-w-[460px] px-1.5 py-0.5 text-[11px] font-bold text-slate-900 bg-amber-50/70 border border-amber-300 rounded focus:outline-none focus:bg-white focus:border-emerald-600 ${
                          item.uppercase ? "uppercase" : ""
                        }`}
                      />
                      <span className="hidden print:inline">{item.displayVal}</span>
                    </>
                  ) : (
                    item.displayVal
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  const renderPctCell = (pctVal: number, hasData: boolean) => {
    if (!hasData) {
      return (
        <td className="border border-black px-1.5 py-1.5 text-center font-bold tabular-nums text-[11px] bg-white text-slate-400 print:text-black">
          -
        </td>
      );
    }
    const isGood = pctVal >= 90 && pctVal <= 110;
    return (
      <td
        className={`border border-black px-1.5 py-1.5 text-center font-bold tabular-nums text-[11px] ${
          isGood ? "bg-[#00B050] text-black" : "bg-[#FF0000] text-black"
        }`}
      >
        {pctVal > 0 ? `${pctVal}%` : "0%"}
      </td>
    );
  };

  // Active lightbox row info
  const activeLightboxWs = lightboxTarget
    ? worksheetsComputed.find((w) => w.config.id === lightboxTarget.wsId) || activeWs
    : null;
  const activeLightboxRow =
    lightboxTarget && activeLightboxWs
      ? activeLightboxWs.dailyRows.find((r) => r.hariKe === lightboxTarget.hariKe) || null
      : null;
  const activeLightboxPhoto =
    lightboxTarget && activeLightboxWs
      ? getPhotoForWsDay(activeLightboxWs.photoGroupKey, lightboxTarget.hariKe)
      : "";
  const activeLightboxMeta =
    lightboxTarget && activeLightboxWs
      ? getPostMetaForWsDay(activeLightboxWs.photoGroupKey, lightboxTarget.hariKe)
      : undefined;

  return (
    <div id="ikss-menu-tab" className="space-y-3 sm:space-y-5 font-sans">
      {/* TOP CONTROL BAR */}
      <div className="bg-white rounded-xl sm:rounded-2xl border border-slate-200 p-3 sm:p-5 shadow-xs space-y-3 sm:space-y-4 no-print">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2 flex-wrap">
              <ClipboardList className="w-5 h-5 text-emerald-600" />
              <span>Menu IKSS — Rekapan Nilai Gizi &amp; Foto Menu Makanan</span>
              {isLocked && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 border border-emerald-300 text-emerald-800 text-[10px] font-black uppercase">
                  <Lock className="w-3 h-3" />
                  TERKUNCI
                </span>
              )}
            </h2>
            <p className="text-xs text-slate-500">
              Terhubung otomatis dengan <strong>Profil SPPG</strong>, <strong>Master Menu</strong>, <strong>Penerima Manfaat</strong>, dan <strong>Food Cost</strong>. Dapat menampilkan beberapa lembar kerja sekaligus sesuai Kelompok Sasaran yang dipilih dan disimpan ke Menu Arsip.
            </p>
          </div>

          {/* Sub-view Segmented Control */}
          <div className="flex bg-slate-100 p-1 rounded-xl border border-slate-200 self-start lg:self-center shrink-0">
            <button
              type="button"
              onClick={() => handleSwitchSubView("nilai_gizi")}
              className={`px-4 py-2 text-xs font-bold rounded-lg transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                subView === "nilai_gizi"
                  ? "bg-white text-emerald-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <ClipboardList className="w-3.5 h-3.5" />
              IKSS Nilai Gizi
            </button>
            <button
              type="button"
              onClick={() => handleSwitchSubView("foto_menu")}
              className={`px-4 py-2 text-xs font-bold rounded-lg transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                subView === "foto_menu"
                  ? "bg-white text-emerald-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Camera className="w-3.5 h-3.5" />
              IKSS Foto Menu Makanan
              <span className="ml-0.5 text-[11px] font-extrabold tabular-nums text-emerald-700">
                ({totalPhotoAggregate.posted}/{totalPhotoAggregate.total})
              </span>
            </button>
          </div>
        </div>

        {/* Action Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={isLocked}
              onClick={handleToggleTableEditMode}
              className={`px-3.5 py-1.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition shadow-xs disabled:opacity-50 disabled:cursor-not-allowed ${
                isTableEditMode
                  ? "bg-amber-500 hover:bg-amber-600 border-amber-500 text-white"
                  : "bg-amber-50 hover:bg-amber-100 border-amber-300 text-amber-900"
              }`}
            >
              {isTableEditMode ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Selesai Edit Tabel</span>
                </>
              ) : (
                <>
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Edit Semua Tabel</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowCategoryDrawer((v) => !v)}
              className={`px-3 py-1.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition ${
                showCategoryDrawer
                  ? "bg-emerald-50 border-emerald-300 text-emerald-900"
                  : "border-slate-200 hover:bg-slate-50 text-slate-700"
              }`}
            >
              <Layers className="w-3.5 h-3.5 text-emerald-600" />
              <span>
                {showCategoryDrawer
                  ? `Tutup Panel Kategori (${worksheetsComputed.length} Lembar)`
                  : `Buka Panel Kategori & Lembar Kerja (${worksheetsComputed.length})`}
              </span>
            </button>

            <label className={`inline-flex items-center gap-2 text-xs font-semibold text-slate-700 select-none whitespace-nowrap ${isLocked ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}`}>
              <input
                type="checkbox"
                disabled={isLocked}
                checked={!!ikssData.showKopOnIkss}
                onChange={(e) => {
                  if (!guardUnlocked()) return;
                  setIkssData((prev) => ({
                    ...prev,
                    showKopOnIkss: e.target.checked,
                  }));
                }}
                className="w-4 h-4 accent-emerald-600 rounded cursor-pointer disabled:cursor-not-allowed"
              />
              <span>Sertakan KOP Surat SPPG</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSaveIkssToArchive}
              className="px-3 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-xs"
            >
              <Archive className="w-3.5 h-3.5" />
              Simpan Arsip
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              className="px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Unduh Excel
            </button>
            <WordDownloadControl
              paperSize={wordPaperSize}
              onPaperSizeChange={setWordPaperSize}
              defaultOrientation="portrait"
              onDownload={handleExportWord}
              previewTitle={
                subView === "nilai_gizi"
                  ? "IKSS Nilai Gizi"
                  : "IKSS Foto Menu Makanan"
              }
              buttonLabel="Pratinjau & Unduh Word"
            />
          </div>
        </div>

        {/* Saved Archive Confirmation Banner */}
        {savedArchiveNotice && (
          <div className="px-3.5 py-2.5 rounded-xl bg-teal-50 border border-teal-200 text-teal-950 text-xs font-semibold flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0" />
              <span>{savedArchiveNotice}</span>
            </div>
            <div className="flex items-center gap-2">
              {onGoToArsip && (
                <button
                  type="button"
                  onClick={onGoToArsip}
                  className="px-2.5 py-1 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <span>Buka Menu Arsip</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setSavedArchiveNotice(null)}
                className="p-1 rounded-lg hover:bg-teal-100 text-teal-700 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* PANEL PENAMPIL LEMBAR KERJA (ALWAYS VISIBLE) */}
        <div className="p-3.5 rounded-xl bg-slate-50/90 border border-slate-200 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-extrabold text-slate-800 inline-flex items-center gap-1.5">
                <Eye className="w-4 h-4 text-emerald-600" />
                Panel Lembar Kerja Ditampilkan ({worksheetsComputed.length} Lembar)
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100/80 text-emerald-900 text-[11px] font-bold tabular-nums">
                <Users className="w-3 h-3" />
                {availableBaseCategoriesFromPM.length} Kategori PM Terinput ({totalInputtedPmSelectedDay.toLocaleString("id-ID")} PM)
              </span>
            </div>

            {worksheetsComputed.length > 1 && (
              <div className="inline-flex bg-white p-0.5 rounded-lg border border-slate-200">
                <button
                  type="button"
                  onClick={() => setWorksheetDisplayMode("all")}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer transition ${
                    worksheetDisplayMode === "all"
                      ? "bg-emerald-600 text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Tampilkan Semua ({worksheetsComputed.length})
                </button>
                <button
                  type="button"
                  onClick={() => setWorksheetDisplayMode("focused")}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer transition ${
                    worksheetDisplayMode === "focused"
                      ? "bg-emerald-600 text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Fokus 1 Lembar
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {worksheetsComputed.map((ws, idx) => {
              const isFocused = ws.config.id === activeWs.config.id;
              const wsDayPm =
                ws.dailyRows.find((r) => r.hariKe === selectedDay)?.jumlahManfaat ??
                ws.wsSasaranIds.reduce(
                  (sum, sId) => sum + (inputtedPmCountByCategoryId[sId]?.total || 0),
                  0
                );
              const targetWsDomId =
                subView === "foto_menu"
                  ? `ikss-foto-ws-${ws.config.id}`
                  : `ikss-gizi-ws-${ws.config.id}`;

              return (
                <div
                  key={ws.config.id}
                  className={`rounded-xl border p-2.5 transition flex items-start justify-between gap-2 ${
                    isFocused
                      ? "bg-emerald-600 border-emerald-600 text-white shadow-xs"
                      : "bg-white border-slate-200 text-slate-800 hover:border-emerald-300 hover:bg-emerald-50/40"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setActiveWorksheetId(ws.config.id);
                      setTimeout(() => {
                        document.getElementById(targetWsDomId)?.scrollIntoView({
                          behavior: "smooth",
                          block: "start",
                        });
                      }, 50);
                    }}
                    className="flex-1 min-w-0 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`text-[10px] font-black px-1.5 py-0.5 rounded uppercase ${
                          isFocused
                            ? "bg-white/20 text-white"
                            : "bg-emerald-100 text-emerald-800"
                        }`}
                      >
                        Lembar {idx + 1}
                      </span>
                      <span
                        className={`text-[10px] font-bold tabular-nums px-1.5 py-0.5 rounded ${
                          isFocused
                            ? "bg-white/15 text-emerald-50"
                            : "bg-slate-100 text-slate-700"
                        }`}
                      >
                        {ws.wsSasaranIds.length} Sasaran · {wsDayPm.toLocaleString("id-ID")} PM
                      </span>
                    </div>
                    <div className="text-xs font-extrabold truncate mt-1">
                      {ws.displayCategoryTitle}
                    </div>
                    <div
                      className={`text-[10px] truncate mt-0.5 ${
                        isFocused ? "text-emerald-100" : "text-slate-500"
                      }`}
                    >
                      Sumber:{" "}
                      {ws.wsFcTypes
                        .map((id) =>
                          id.startsWith("custom:")
                            ? customFcTables.find((t: any) => `custom:${t.id}` === id)?.title || "Tabel Kustom"
                            : FC_TYPE_LABEL_MAP.get(id) || id
                        )
                        .join(", ") || "Menu Utama (Standar)"}
                    </div>
                  </button>

                  <div className="flex flex-col items-end gap-1 shrink-0">
                    {ws.wsSasaranIds.length > 1 && (
                      <button
                        type="button"
                        disabled={isLocked}
                        onClick={() => handleSplitWorksheetCategories(ws.config.id)}
                        title={`Pisahkan ${ws.wsSasaranIds.length} kategori pada lembar ini menjadi lembar terpisah`}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                          isFocused
                            ? "bg-white/20 hover:bg-white/30 text-white"
                            : "bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200"
                        }`}
                      >
                        <Scissors className="w-2.5 h-2.5" />
                        Pisah
                      </button>
                    )}
                    {worksheetsComputed.length > 1 && (
                      <button
                        type="button"
                        disabled={isLocked}
                        onClick={() => handleRemoveWorksheet(ws.config.id)}
                        title={`Tutup lembar ${ws.displayCategoryTitle}`}
                        className={`p-1 rounded cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                          isFocused
                            ? "text-emerald-100 hover:bg-white/20 hover:text-white"
                            : "text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        }`}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Active Full-Table Edit Helper Bar */}
        {isTableEditMode && (
          <div className="p-3.5 rounded-xl bg-amber-50/90 border border-amber-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-start gap-2 text-xs text-amber-950">
              <Pencil className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold">
                  Mode Input &amp; Edit Semua Tabel Aktif — Fokus Lembar: {displayCategoryTitle}
                </div>
                <p className="text-[11px] text-amber-900/90 mt-0.5">
                  Anda dapat mengubah langsung <strong>Identitas SPPG</strong>, <strong>Hari/Tanggal</strong>, <strong>Nama Menu</strong>, seluruh <strong>Nilai Gizi</strong>, <strong>Jumlah PM</strong>, dan <strong>Rujukan AKG</strong> pada semua lembar kerja yang tampil.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleAddDayRow(activeWs)}
                disabled={isLocked}
                className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-emerald-50 border border-emerald-300 text-emerald-800 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Plus className="w-3.5 h-3.5" />
                Tambah Baris Hari
              </button>

              {totalDays > baseAutoDays && (
                <button
                  type="button"
                  onClick={() => handleRemoveLastExtraDay(activeWs)}
                  disabled={isLocked || isDayLocked(totalDays)}
                  className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Minus className="w-3.5 h-3.5" />
                  Hapus Baris Ke-{totalDays}
                </button>
              )}

              {manualEditStats.totalCount > 0 && (
                confirmResetAllEdits ? (
                  <div className="inline-flex items-center gap-1.5 bg-white px-2 py-1 rounded-lg border border-rose-300">
                    <span className="text-[11px] font-bold text-rose-700">Reset semua edit?</span>
                    <button
                      type="button"
                      onClick={() => resetAllCurrentManualEdits(activeWs)}
                      disabled={isLocked}
                      className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                    >
                      Ya
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmResetAllEdits(false)}
                      className="px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold cursor-pointer"
                    >
                      Batal
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmResetAllEdits(true)}
                    disabled={isLocked}
                    className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reset ke Otomatis ({manualEditStats.editedDays} Hari)
                  </button>
                )
              )}
            </div>
          </div>
        )}

        {/* Inline non-negative validation alert */}
        {activeValidationMessages.length > 0 && (
          <div
            role="alert"
            className="px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-semibold flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{activeValidationMessages[0]}</span>
          </div>
        )}


        {/* CATEGORY BUILDER & PANEL TAMBAH LEMBAR KERJA */}
        {showCategoryDrawer && (
          <div className="pt-4 border-t border-slate-100 space-y-4">
            {/* PANEL PILIH KATEGORI BEBAS & TAMBAH LEMBAR KERJA */}
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-extrabold text-slate-800 uppercase tracking-wider">
                    Pilih Kategori Sesuai Kemauan Bebas &amp; Tambah Lembar Kerja
                  </span>
                  {activeWs.wsSasaranIds.length > 1 && (
                    <button
                      type="button"
                      disabled={isLocked}
                      onClick={() => handleSplitWorksheetCategories(activeWs.config.id)}
                      className="px-2 py-0.5 rounded-md bg-amber-100 hover:bg-amber-200 border border-amber-300 text-amber-900 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Scissors className="w-3 h-3" />
                      Pisahkan Lembar Fokus ({activeWs.wsSasaranIds.length})
                    </button>
                  )}
                </div>
                {worksheetsComputed.length > 1 && (
                  <div className="flex flex-wrap gap-1">
                    {worksheetsComputed.map((ws, idx) => (
                      <button
                        key={`focus_${ws.config.id}`}
                        type="button"
                        onClick={() => setActiveWorksheetId(ws.config.id)}
                        className={`px-2 py-0.5 rounded text-[11px] font-bold cursor-pointer ${
                          ws.config.id === activeWs.config.id
                            ? "bg-slate-800 text-white"
                            : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-100"
                        }`}
                      >
                        Lembar {idx + 1}: {ws.displayCategoryTitle}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <fieldset disabled={isLocked} className={`space-y-3 min-w-0 ${isLocked ? "opacity-75" : ""}`}>
                <div className="space-y-1.5">
                  <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
                    Pilih Cepat dari Preset Gabungan
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {availableQuickPresets.map((preset) => {
                      const isActive =
                        preset.sasaranIds.length === builderSasaranIds.length &&
                        preset.sasaranIds.every((id) => builderSasaranSet.has(id));
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => applyBuilderPreset(preset)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer ${
                            isActive
                              ? "bg-emerald-600 border-emerald-600 text-white"
                              : "bg-white border-slate-200 text-slate-700 hover:bg-slate-100"
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="p-3.5 rounded-xl bg-white border border-slate-200/80 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                        Sumber Perencanaan Food Cost (Bisa Gabung Bebas)
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setBuilderFcTypes([
                            ...availableFoodCostTypes.map((t) => t.id),
                            ...customFcTables.map((c: any) => `custom:${c.id}`),
                          ])
                        }
                        className="text-[11px] font-bold text-emerald-700 hover:underline cursor-pointer"
                      >
                        Pilih Semua
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {availableFoodCostTypes.map((fcType) => {
                        const checked = builderFcTypeSet.has(fcType.id);
                        const hasData = populatedFcTypes.has(fcType.id);
                        return (
                          <button
                            key={fcType.id}
                            type="button"
                            onClick={() => toggleBuilderFoodCostType(fcType.id)}
                            className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer ${
                              checked
                                ? "bg-emerald-50 border-emerald-500 text-emerald-900"
                                : "bg-white border-slate-200 text-slate-500 hover:bg-slate-50"
                            }`}
                          >
                            <span
                              className={`w-3.5 h-3.5 rounded flex items-center justify-center border ${
                                checked
                                  ? "bg-emerald-600 border-emerald-600 text-white"
                                  : "border-slate-300 bg-white"
                              }`}
                            >
                              {checked && <Check className="w-2.5 h-2.5" />}
                            </span>
                            <span>{fcType.label}</span>
                            {hasData && (
                              <span className="text-[10px] font-bold text-emerald-600">•</span>
                            )}
                          </button>
                        );
                      })}

                      {customFcTables.map((tbl: any) => {
                        const customKey = `custom:${tbl.id}`;
                        const checked = builderFcTypeSet.has(customKey);
                        return (
                          <button
                            key={customKey}
                            type="button"
                            onClick={() => toggleBuilderFoodCostType(customKey)}
                            className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer ${
                              checked
                                ? "bg-indigo-50 border-indigo-500 text-indigo-900"
                                : "bg-white border-slate-200 text-slate-500 hover:bg-slate-50"
                            }`}
                          >
                            <span
                              className={`w-3.5 h-3.5 rounded flex items-center justify-center border ${
                                checked
                                  ? "bg-indigo-600 border-indigo-600 text-white"
                                  : "border-slate-300 bg-white"
                              }`}
                            >
                              {checked && <Check className="w-2.5 h-2.5" />}
                            </span>
                            <span>{tbl.title || "Tabel Kustom"}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="p-3.5 rounded-xl bg-white border border-slate-200/80 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                        Kelompok Sasaran Penerima Manfaat (Gabung Bebas)
                      </span>
                      {availableBaseCategoriesFromPM.length > 0 && (
                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => {
                              setBuilderSasaranIds([]);
                              setBuilderTitle("");
                            }}
                            className="text-[11px] font-bold text-slate-500 hover:text-rose-600 hover:underline cursor-pointer"
                          >
                            Kosongkan
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setBuilderSasaranIds(
                                availableBaseCategoriesFromPM.map((s) => s.id)
                              );
                              setBuilderTitle("SEMUA KATEGORI PENERIMA MANFAAT");
                            }}
                            className="text-[11px] font-bold text-emerald-700 hover:underline cursor-pointer"
                          >
                            Pilih Semua
                          </button>
                        </div>
                      )}
                    </div>

                    {availableBaseCategoriesFromPM.length === 0 ? (
                      <p className="text-[11px] text-slate-500 italic">
                        Belum ada kategori penerima manfaat yang terinput (PM &gt; 0) di Tabel 2 tab Penerima Manfaat.
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {availableBaseCategoriesFromPM.map((sas) => {
                          const checked = builderSasaranSet.has(sas.id);
                          const pmInfo = inputtedPmCountByCategoryId[sas.id];
                          const pmCount = pmInfo?.total || 0;
                          return (
                            <button
                              key={sas.id}
                              type="button"
                              onClick={() => toggleBuilderSasaranId(sas.id)}
                              className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer ${
                                checked
                                  ? "bg-emerald-50 border-emerald-500 text-emerald-900"
                                  : "bg-white border-slate-200 text-slate-500 hover:bg-slate-50"
                              }`}
                            >
                              <span
                                className={`w-3.5 h-3.5 rounded flex items-center justify-center border ${
                                  checked
                                    ? "bg-emerald-600 border-emerald-600 text-white"
                                    : "border-slate-300 bg-white"
                                }`}
                              >
                                {checked && <Check className="w-2.5 h-2.5" />}
                              </span>
                              <span>{sas.shortLabel}</span>
                              <span
                                className={`text-[10px] font-bold tabular-nums px-1.5 py-0.5 rounded ${
                                  checked
                                    ? "bg-emerald-100 text-emerald-800"
                                    : "bg-slate-100 text-slate-600"
                                }`}
                              >
                                {pmCount.toLocaleString("id-ID")} PM
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
                      Judul Kategori pada Header Rekapan (Otomatis / Edit Bebas)
                    </label>
                    <input
                      type="text"
                      value={builderTitle}
                      onChange={(e) => setBuilderTitle(e.target.value)}
                      placeholder={builderAutoTitle}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                    />
                  </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
                      Periode / Bulan (Otomatis dari Profil SPPG)
                    </label>
                    {ikssData.customPeriodeLabel && (
                      <button
                        type="button"
                        onClick={() =>
                          setIkssData((prev) => ({ ...prev, customPeriodeLabel: "" }))
                        }
                        className="text-[10px] font-bold text-emerald-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" /> Ikuti Profil
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={ikssData.customPeriodeLabel ?? ""}
                    onChange={(e) =>
                      setIkssData((prev) => ({
                        ...prev,
                        customPeriodeLabel: e.target.value,
                      }))
                    }
                    placeholder={autoPeriodeBulan}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                  />
                </div>
              </div>

              {/* PANEL TAMBAH LEMBAR KERJA SETELAH MEMILIH KATEGORI BEBAS */}
              <div
                className={`p-3.5 rounded-xl border transition flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${
                  builderHasChanges
                    ? "bg-emerald-50 border-emerald-300"
                    : "bg-white border-slate-200"
                }`}
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-extrabold text-slate-900">
                      Panel Tambah Lembar Kerja (Sesuai Kategori Terpilih)
                    </span>
                    <span className="text-[10px] font-bold tabular-nums px-2 py-0.5 rounded bg-emerald-100 text-emerald-900">
                      {builderSasaranIds.length} Sasaran · {builderPmTotal.toLocaleString("id-ID")} PM
                    </span>
                    {builderHasChanges && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-900">
                        Pilihan siap ditambahkan / diterapkan
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-600 truncate">
                    <strong>Judul:</strong> {builderDisplayTitle} ·{" "}
                    <strong>Food Cost:</strong>{" "}
                    {builderFcTypes.length > 0 ? builderFcTypes.join(", ") : "Otomatis"}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={builderSasaranIds.length === 0 || isLocked}
                    onClick={handleAddWorksheetFromBuilder}
                    className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-xs disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Tambah Lembar Kerja</span>
                  </button>

                  {builderSasaranIds.length > 1 && (
                    <button
                      type="button"
                      disabled={isLocked}
                      onClick={handleAddSplitWorksheetsFromBuilder}
                      className="px-3 py-2 rounded-xl bg-teal-50 hover:bg-teal-100 border border-teal-300 text-teal-900 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      <Scissors className="w-3.5 h-3.5" />
                      <span>Tambah Terpisah ({builderSasaranIds.length} Lembar)</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={builderSasaranIds.length === 0 || isLocked}
                    onClick={handleApplyBuilderToFocusedWorksheet}
                    className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Terapkan ke Lembar {activeWsIndex + 1}</span>
                  </button>
                </div>
              </div>
              </fieldset>
            </div>
          </div>
        )}
      </div>

      {/* UNIFORM WORKING DAY & SCHEDULE LOCK PANEL */}
      <UniformWorkingDayPanel
        dates={effectiveDates}
        totalDays={activeWs?.totalDays || baseAutoDays}
        selectedDay={selectedDay}
        onSelectDay={(dayNum) => {
          setSelectedDay(dayNum);
          const targetId =
            subView === "nilai_gizi"
              ? `ikss-gizi-row-${activeWs.config.id}-${dayNum}`
              : photoViewMode === "kartu"
              ? `ikss-foto-card-${activeWs.config.id}-${dayNum}`
              : `ikss-foto-row-${activeWs.config.id}-${dayNum}`;
          setTimeout(() => {
            document.getElementById(targetId)?.scrollIntoView({
              behavior: "smooth",
              block: "center",
            });
          }, 40);
        }}
        lockedDateKeys={lockedDateKeys}
        filledDayNumbers={filledDayNumbers}
        panelLabel="Menu IKSS"
        onToggleDateLock={
          onToggleDateLock
            ? async (dayNum, dateKey, nextLocked) => {
                if (cloudSyncTimerRef.current && isCloudActive && cloudUserId && cloudUserId !== "local") {
                  clearTimeout(cloudSyncTimerRef.current);
                  cloudSyncTimerRef.current = null;
                  await persistPhotos(photoMapRef.current, true).catch(() => {});
                }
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
        panelIdPrefix="ikss"
        saveSync={saveSync}
      />

      {/* Inline Feedback Banner */}
      {photoBanner && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-3 no-print ${
            photoBanner.type === "error"
              ? "bg-rose-50 border-rose-200 text-rose-900"
              : photoBanner.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-900"
              : "bg-sky-50 border-sky-200 text-sky-900"
          }`}
        >
          <div className="flex items-center gap-2">
            {photoBanner.type === "error" ? (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            ) : (
              <CheckCircle2
                className={`w-4 h-4 shrink-0 ${
                  photoBanner.type === "success" ? "text-emerald-600" : "text-sky-600"
                }`}
              />
            )}
            <span>{photoBanner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setPhotoBanner(null)}
            className="p-1 hover:bg-black/5 rounded-lg cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ================================================================= */}
      {/* SUB-VIEW A: IKSS NILAI GIZI                                       */}
      {/* ================================================================= */}
      {subView === "nilai_gizi" && (
        <div className="bg-white rounded-xl sm:rounded-2xl border border-slate-200 shadow-xs overflow-x-auto p-2.5 sm:p-6">
          <div
            id="print-area-ikss-gizi"
            className="w-full min-w-[780px] bg-white text-black"
            style={{ fontFamily: "Arial, Helvetica, sans-serif" }}
          >
            {worksheetsComputed.map((ws, wsIdx) => {
              const showAkgInputsWs =
                isTableEditMode || editingAkgWsId === ws.config.id;
              const isFocusedWs = ws.config.id === activeWs.config.id;
              const hiddenInFocusMode =
                worksheetDisplayMode === "focused" &&
                worksheetsComputed.length > 1 &&
                !isFocusedWs;

              return (
                <div
                  key={ws.config.id}
                  id={`ikss-gizi-ws-${ws.config.id}`}
                  className={`${hiddenInFocusMode ? "hidden print:block" : ""} ${
                    wsIdx > 0 && worksheetDisplayMode === "all"
                      ? "mt-10 pt-8 border-t-4 border-dashed border-slate-300 print:break-before-page print:border-t-0 print:pt-0 print:mt-0"
                      : wsIdx > 0
                      ? "print:break-before-page"
                      : ""
                  }`}
                >
                  {worksheetsComputed.length > 1 && (
                    <div className="no-print mb-2 flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-slate-100 border border-slate-200 font-sans">
                      <span className="text-[11px] font-extrabold text-slate-700">
                        Lembar {wsIdx + 1} dari {worksheetsComputed.length}: {ws.displayCategoryTitle}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded uppercase ${
                          isFocusedWs
                            ? "bg-emerald-600 text-white"
                            : "bg-white text-slate-600 border border-slate-200"
                        }`}
                      >
                        {isFocusedWs ? "Fokus Aktif" : "Pratinjau"}
                      </span>
                    </div>
                  )}
                  {ikssData.showKopOnIkss && (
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
                      docKey="ikss"
                    />
                  )}

                  <div className="relative bg-[#00B050] border border-black py-2 px-3 text-center">
                    {showIdentityInputs ? (
                      <div className="print:hidden flex items-center justify-center gap-2 font-sans">
                        <span className="text-xs font-extrabold uppercase text-black shrink-0">
                          REKAPAN NILAI GIZI
                        </span>
                        <input
                          type="text"
                          value={ws.config.title ?? ""}
                          onChange={(e) =>
                            updateWorksheetConfig(ws.config.id, (cfg) => ({
                              ...cfg,
                              title: e.target.value,
                            }))
                          }
                          placeholder={ws.autoCategoryTitle}
                          className="w-full max-w-[380px] px-2 py-0.5 text-xs font-bold uppercase text-slate-900 bg-white/95 border border-black/40 rounded focus:outline-none focus:ring-2 focus:ring-white"
                        />
                      </div>
                    ) : null}
                    <h3
                      className={`text-sm font-bold uppercase text-black tracking-wide ${
                        showIdentityInputs ? "hidden print:block" : ""
                      }`}
                    >
                      REKAPAN NILAI GIZI {ws.displayCategoryTitle}
                    </h3>
                    <button
                      type="button"
                      disabled={isLocked}
                      onClick={() => {
                        if (!guardUnlocked()) return;
                        setIsEditingIdentity((v) => !v);
                      }}
                      title="Edit Judul & Identitas SPPG"
                      className="no-print absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded bg-white/85 hover:bg-white disabled:opacity-40 disabled:cursor-not-allowed text-slate-800 border border-black/20 cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {renderIdentityBlock()}

                  <table
                    className="w-full border-collapse border border-black text-[11px]"
                    style={{ fontFamily: "Arial, Helvetica, sans-serif" }}
                  >
                    <thead>
                      <tr>
                        <th
                          rowSpan={2}
                          className="border border-black bg-[#8EA9DB] text-black font-bold px-2 py-2 text-center w-[155px]"
                        >
                          Hari / Tanggal
                        </th>
                        <th
                          rowSpan={2}
                          className="border border-black bg-[#8EA9DB] text-black font-bold px-2 py-2 text-center"
                        >
                          Nama Menu
                        </th>
                        <th
                          colSpan={5}
                          className="border border-black bg-[#8EA9DB] text-black font-bold px-2 py-1.5 text-center"
                        >
                          Data Nilai Gizi {ws.displayCategoryTitle}
                        </th>
                        <th
                          rowSpan={2}
                          className="border border-black bg-[#00B050] text-black font-bold px-2 py-2 text-center w-[88px]"
                        >
                          Jumlah
                          <br />
                          Manfaat
                        </th>
                        <th
                          rowSpan={2}
                          className="no-print border border-black bg-[#8EA9DB] text-black font-bold px-1.5 py-2 text-center w-[68px] font-sans"
                        >
                          Edit
                        </th>
                      </tr>
                      <tr>
                        <th className="border border-black bg-[#8EA9DB] text-black font-bold px-1.5 py-1.5 text-center w-[72px]">
                          Energi
                          <br />
                          (kkal)
                        </th>
                        <th className="border border-black bg-[#8EA9DB] text-black font-bold px-1.5 py-1.5 text-center w-[72px]">
                          Protein
                          <br />
                          (gram)
                        </th>
                        <th className="border border-black bg-[#8EA9DB] text-black font-bold px-1.5 py-1.5 text-center w-[72px]">
                          Lemak
                          <br />
                          (gram)
                        </th>
                        <th className="border border-black bg-[#8EA9DB] text-black font-bold px-1.5 py-1.5 text-center w-[84px]">
                          Karbohidrat
                          <br />
                          (gram)
                        </th>
                        <th className="border border-black bg-[#8EA9DB] text-black font-bold px-1.5 py-1.5 text-center w-[68px]">
                          Serat
                          <br />
                          (gram)
                        </th>
                      </tr>
                    </thead>

                    <tbody>
                      {ws.dailyRows.map((row) => {
                        const rowKey = `${ws.config.id}__${row.hariKe}`;
                        const rowDayLocked = isDayLocked(row.hariKe);
                        const isRowEditing = editingGiziKey === rowKey && !showInlineTableInputs && !rowDayLocked;
                        const onRowKeyDown = (e: React.KeyboardEvent) => {
                          if (e.key === "Enter" && (e.target as HTMLElement).tagName !== "TEXTAREA") {
                            e.preventDefault();
                            saveEditGiziRow(ws, row.hariKe);
                          } else if (e.key === "Escape") {
                            setEditingGiziKey(null);
                            setGiziRowErrors({});
                          }
                        };

                        return (
                          <tr
                            key={row.hariKe}
                            id={`ikss-gizi-row-${ws.config.id}-${row.hariKe}`}
                            className={
                              isRowEditing
                                ? "bg-amber-50/70 print:bg-transparent"
                                : row.hariKe === selectedDay
                                ? "bg-indigo-50/70 ring-1 ring-inset ring-indigo-400 print:bg-transparent print:ring-0"
                                : rowDayLocked
                                ? "bg-emerald-50/25 print:bg-transparent"
                                : row.isEdited
                                ? "bg-amber-50/25 print:bg-transparent"
                                : ""
                            }
                          >
                            {/* Hari / Tanggal */}
                            <td className="border border-black px-1.5 py-2 text-left align-middle font-normal whitespace-nowrap">
                              {showInlineTableInputs ? (
                                <>
                                  <input
                                    type="text"
                                    disabled={rowDayLocked}
                                    value={bulkCellDrafts[`${ws.config.id}:${row.hariKe}:tanggal`] ?? row.formattedDate}
                                    onChange={(e) =>
                                      handleBulkDateChange(ws, row.hariKe, e.target.value)
                                    }
                                    onBlur={() => handleBulkDateBlur(ws.config.id, row.hariKe)}
                                    title={`Periode aktif: ${activePeriodBounds.periodLabel}`}
                                    aria-label={`Hari / Tanggal Hari Ke-${row.hariKe}`}
                                    className={`print:hidden w-full min-w-[138px] px-1.5 py-1 text-[11px] bg-white disabled:bg-emerald-50/50 disabled:text-slate-600 border rounded focus:outline-none font-sans ${
                                      bulkCellErrors[`${ws.config.id}:${row.hariKe}:tanggal`]
                                        ? "border-rose-500 ring-1 ring-rose-300 bg-rose-50/60 focus:border-rose-600"
                                        : "border-amber-300 focus:border-emerald-600"
                                    }`}
                                  />
                                  <span className="hidden print:inline">{row.formattedDate}</span>
                                </>
                              ) : isRowEditing ? (
                                <input
                                  type="text"
                                  value={giziRowDraft.tanggal}
                                  onChange={(e) => updateGiziRowDraftField("tanggal", e.target.value)}
                                  onKeyDown={onRowKeyDown}
                                  title={`Periode aktif: ${activePeriodBounds.periodLabel}`}
                                  className={`w-full min-w-[138px] px-1.5 py-1 text-[11px] bg-white border rounded focus:outline-none focus:ring-2 font-sans ${
                                    giziRowErrors.tanggal
                                      ? "border-rose-500 ring-rose-500/20 bg-rose-50/60"
                                      : "border-emerald-500 focus:ring-emerald-500/20"
                                  }`}
                                />
                              ) : (
                                <span className="px-0.5 inline-flex items-center gap-1">
                                  {rowDayLocked && (
                                    <Lock className="w-3 h-3 text-emerald-700 shrink-0 no-print" />
                                  )}
                                  <span>{row.formattedDate}</span>
                                </span>
                              )}
                            </td>

                            {/* Nama Menu */}
                            <td className="border border-black px-1.5 py-2 text-left align-middle leading-snug">
                              {showInlineTableInputs ? (
                                <>
                                  <textarea
                                    rows={2}
                                    disabled={rowDayLocked}
                                    value={row.namaMenu}
                                    onChange={(e) =>
                                      handleBulkTextChange(ws, row.hariKe, "namaMenu", e.target.value)
                                    }
                                    placeholder="Isi nama menu..."
                                    aria-label={`Nama Menu Hari Ke-${row.hariKe}`}
                                    className="print:hidden w-full min-w-[160px] px-1.5 py-1 text-[11px] bg-white disabled:bg-emerald-50/50 disabled:text-slate-600 border border-amber-300 rounded focus:outline-none focus:border-emerald-600 leading-snug resize-y font-sans"
                                  />
                                  <span className="hidden print:inline">{row.namaMenu || "-"}</span>
                                </>
                              ) : isRowEditing ? (
                                <textarea
                                  rows={2}
                                  value={giziRowDraft.namaMenu}
                                  onChange={(e) => updateGiziRowDraftField("namaMenu", e.target.value)}
                                  onKeyDown={onRowKeyDown}
                                  placeholder="Isi nama menu..."
                                  className="w-full min-w-[160px] px-1.5 py-1 text-[11px] bg-white border border-emerald-500 rounded focus:outline-none focus:ring-2 focus:ring-emerald-500/20 leading-snug resize-y font-sans"
                                />
                              ) : (
                                <span className="px-0.5">{row.namaMenu || "-"}</span>
                              )}
                            </td>

                            {/* 5 Nutrition Columns: Energi, Protein, Lemak, Karbohidrat, Serat */}
                            {(["energi", "protein", "lemak", "kh", "serat"] as const).map((field) => {
                              const cellKey = `${ws.config.id}:${row.hariKe}:${field}`;
                              const isPopulated = row.hasNutrition || row.editedFields[field];
                              const bulkVal =
                                cellKey in bulkCellDrafts
                                  ? bulkCellDrafts[cellKey]
                                  : isPopulated
                                  ? formatDec1(row[field])
                                  : "";
                              const displayVal = isPopulated ? formatDec1(row[field]) : "-";
                              const bulkErr = bulkCellErrors[cellKey];
                              const rowErr = isRowEditing ? giziRowErrors[field] : undefined;

                              return (
                                <td
                                  key={field}
                                  className={`border border-black px-1 py-2 text-center align-middle tabular-nums ${
                                    row.editedFields[field] && !showInlineTableInputs && !isRowEditing
                                      ? "bg-amber-50/70 print:bg-transparent font-semibold"
                                      : ""
                                  }`}
                                >
                                  {showInlineTableInputs ? (
                                    <>
                                      <input
                                        type="text"
                                        inputMode="decimal"
                                        disabled={rowDayLocked}
                                        value={bulkVal}
                                        placeholder="-"
                                        onChange={(e) =>
                                          handleBulkNumericChange(ws, row.hariKe, field, e.target.value)
                                        }
                                        onBlur={() => handleBulkNumericBlur(ws.config.id, row.hariKe, field)}
                                        aria-label={`${NUTRIENT_FIELD_LABELS[field]} Hari Ke-${row.hariKe}`}
                                        title={bulkErr || NUTRIENT_FIELD_LABELS[field]}
                                        className={`print:hidden w-full min-w-[54px] px-1 py-1 text-center text-[11px] tabular-nums rounded border focus:outline-none font-sans disabled:bg-emerald-50/50 disabled:text-slate-600 ${
                                          bulkErr
                                            ? "bg-rose-50 border-rose-500 text-rose-900 ring-1 ring-rose-500"
                                            : row.editedFields[field]
                                            ? "bg-amber-50 border-amber-400 text-slate-900 font-bold focus:bg-white focus:border-emerald-600"
                                            : "bg-white border-amber-300 text-slate-900 focus:border-emerald-600"
                                        }`}
                                      />
                                      <span className="hidden print:inline">{displayVal}</span>
                                    </>
                                  ) : isRowEditing ? (
                                    <input
                                      type="text"
                                      inputMode="decimal"
                                      value={giziRowDraft[field]}
                                      placeholder="-"
                                      onChange={(e) => updateGiziRowDraftField(field, e.target.value)}
                                      onKeyDown={onRowKeyDown}
                                      title={rowErr || NUTRIENT_FIELD_LABELS[field]}
                                      className={`w-full min-w-[54px] px-1 py-1 text-center text-[11px] tabular-nums rounded border focus:outline-none font-sans ${
                                        rowErr
                                          ? "bg-rose-50 border-rose-500 text-rose-900 ring-1 ring-rose-500"
                                          : "bg-white border-emerald-500 text-slate-900 focus:ring-2 focus:ring-emerald-500/20"
                                      }`}
                                    />
                                  ) : (
                                    <span className={isPopulated ? "" : "text-slate-400 print:text-black"}>
                                      {displayVal}
                                    </span>
                                  )}
                                </td>
                              );
                            })}

                            {/* Jumlah Manfaat (PM) */}
                            {(() => {
                              const pmKey = `${ws.config.id}:${row.hariKe}:jumlahManfaat`;
                              const bulkPmVal =
                                pmKey in bulkCellDrafts
                                  ? bulkCellDrafts[pmKey]
                                  : String(row.jumlahManfaat);
                              const bulkPmErr = bulkCellErrors[pmKey];
                              const rowPmErr = isRowEditing ? giziRowErrors.jumlahManfaat : undefined;

                              return (
                                <td
                                  className={`border border-black px-1 py-2 text-center align-middle tabular-nums ${
                                    row.editedFields.jumlahManfaat && !showInlineTableInputs && !isRowEditing
                                      ? "bg-amber-50/70 print:bg-transparent font-bold"
                                      : ""
                                  }`}
                                >
                                  {showInlineTableInputs ? (
                                    <>
                                      <input
                                        type="text"
                                        inputMode="numeric"
                                        disabled={rowDayLocked}
                                        value={bulkPmVal}
                                        onChange={(e) =>
                                          handleBulkNumericChange(
                                            ws,
                                            row.hariKe,
                                            "jumlahManfaat",
                                            e.target.value
                                          )
                                        }
                                        onBlur={() =>
                                          handleBulkNumericBlur(ws.config.id, row.hariKe, "jumlahManfaat")
                                        }
                                        aria-label={`Jumlah PM Hari Ke-${row.hariKe}`}
                                        title={bulkPmErr || "Jumlah Penerima Manfaat (PM)"}
                                        className={`print:hidden w-full min-w-[60px] px-1 py-1 text-center text-[11px] tabular-nums rounded border focus:outline-none font-sans disabled:bg-emerald-50/50 disabled:text-slate-600 ${
                                          bulkPmErr
                                            ? "bg-rose-50 border-rose-500 text-rose-900 ring-1 ring-rose-500"
                                            : row.editedFields.jumlahManfaat
                                            ? "bg-amber-50 border-amber-400 text-slate-900 font-bold focus:bg-white focus:border-emerald-600"
                                            : "bg-white border-amber-300 text-slate-900 focus:border-emerald-600"
                                        }`}
                                      />
                                      <span className="hidden print:inline">{row.jumlahManfaat}</span>
                                    </>
                                  ) : isRowEditing ? (
                                    <input
                                      type="text"
                                      inputMode="numeric"
                                      value={giziRowDraft.jumlahManfaat}
                                      onChange={(e) =>
                                        updateGiziRowDraftField("jumlahManfaat", e.target.value)
                                      }
                                      onKeyDown={onRowKeyDown}
                                      title={rowPmErr || "Jumlah Penerima Manfaat (PM)"}
                                      className={`w-full min-w-[60px] px-1 py-1 text-center text-[11px] tabular-nums rounded border focus:outline-none font-sans ${
                                        rowPmErr
                                          ? "bg-rose-50 border-rose-500 text-rose-900 ring-1 ring-rose-500"
                                          : "bg-white border-emerald-500 text-slate-900 focus:ring-2 focus:ring-emerald-500/20"
                                      }`}
                                    />
                                  ) : (
                                    row.jumlahManfaat
                                  )}
                                </td>
                              );
                            })()}

                            {/* Per-row Pencil Edit Action Column (Hidden on Print / PDF) */}
                            <td className="no-print border border-black px-1 py-1.5 text-center align-middle font-sans bg-slate-50/60">
                              {showInlineTableInputs ? (
                                <div className="flex items-center justify-center gap-1">
                                  {row.isEdited ? (
                                    <button
                                      type="button"
                                      onClick={() => resetDayOverride(ws, row.hariKe)}
                                      disabled={rowDayLocked}
                                      title="Reset baris ini ke perhitungan otomatis"
                                      className="p-1 rounded bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-300 text-slate-600 hover:text-rose-700 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                    >
                                      <RotateCcw className="w-3.5 h-3.5" />
                                    </button>
                                  ) : (
                                    <span className="text-[10px] font-semibold text-slate-400">
                                      {rowDayLocked ? "Terkunci" : "Auto"}
                                    </span>
                                  )}
                                </div>
                              ) : isRowEditing ? (
                                <div className="flex items-center justify-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => saveEditGiziRow(ws, row.hariKe)}
                                    disabled={rowDayLocked || Object.keys(giziRowErrors).length > 0}
                                    title="Simpan Perubahan Baris"
                                    className="p-1 rounded bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white cursor-pointer disabled:cursor-not-allowed"
                                  >
                                    <Check className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingGiziKey(null);
                                      setGiziRowErrors({});
                                    }}
                                    title="Batal Edit"
                                    className="p-1 rounded bg-slate-200 hover:bg-slate-300 text-slate-700 cursor-pointer"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ) : (
                                <div className="flex items-center justify-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => startEditGiziRow(ws, row.hariKe)}
                                    disabled={rowDayLocked}
                                    title={
                                      rowDayLocked
                                        ? `Tanggal Hari ${row.hariKe} terkunci`
                                        : "Edit Nilai Gizi, Menu, Tanggal & Jumlah PM"
                                    }
                                    className="p-1 rounded bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-800 cursor-pointer transition disabled:opacity-40 disabled:cursor-not-allowed"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  {row.isEdited && (
                                    <button
                                      type="button"
                                      onClick={() => resetDayOverride(ws, row.hariKe)}
                                      disabled={rowDayLocked}
                                      title="Kembalikan baris ini ke nilai otomatis"
                                      className="p-1 rounded bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-300 text-slate-500 hover:text-rose-700 cursor-pointer transition disabled:opacity-40 disabled:cursor-not-allowed"
                                    >
                                      <RotateCcw className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}

                      <tr>
                        <td
                          colSpan={2}
                          className="border border-black bg-[#00B050] text-black font-bold px-2 py-1.5 text-left"
                        >
                          Total Nilai Gizi
                        </td>
                        <td className="border border-black bg-[#00B050] text-black font-bold px-1.5 py-1.5 text-center tabular-nums">
                          {ws.summary.activeNutriDays > 0 ? formatDec1(ws.summary.totalEnergi) : "-"}
                        </td>
                        <td className="border border-black bg-[#00B050] text-black font-bold px-1.5 py-1.5 text-center tabular-nums">
                          {ws.summary.activeNutriDays > 0 ? formatDec1(ws.summary.totalProtein) : "-"}
                        </td>
                        <td className="border border-black bg-[#00B050] text-black font-bold px-1.5 py-1.5 text-center tabular-nums">
                          {ws.summary.activeNutriDays > 0 ? formatDec1(ws.summary.totalLemak) : "-"}
                        </td>
                        <td className="border border-black bg-[#00B050] text-black font-bold px-1.5 py-1.5 text-center tabular-nums">
                          {ws.summary.activeNutriDays > 0 ? formatDec1(ws.summary.totalKh) : "-"}
                        </td>
                        <td className="border border-black bg-[#00B050] text-black font-bold px-1.5 py-1.5 text-center tabular-nums">
                          {ws.summary.activeNutriDays > 0 ? formatDec1(ws.summary.totalSerat) : "-"}
                        </td>
                        <td className="border border-black bg-white text-black font-bold px-1.5 py-1.5 text-center tabular-nums">
                          {ws.summary.totalManfaat}
                        </td>
                        <td className="no-print border border-black bg-[#00B050]/40 px-1 py-1 text-center text-[10px] font-semibold text-slate-700 font-sans">
                          Auto
                        </td>
                      </tr>

                      <tr>
                        <td
                          colSpan={2}
                          className="border border-black bg-[#00B050] text-black font-bold px-2 py-1.5 text-left"
                        >
                          Jumlah Hari
                        </td>
                        <td className="border border-black bg-[#00B050] text-black font-bold px-1.5 py-1.5 text-center tabular-nums">
                          {ws.summary.activeNutriDays} Hari
                        </td>
                        <td className="border border-black bg-[#00B050] text-black font-bold px-1.5 py-1.5 text-center tabular-nums">
                          {ws.summary.activeNutriDays} Hari
                        </td>
                        <td className="border border-black bg-[#00B050] text-black font-bold px-1.5 py-1.5 text-center tabular-nums">
                          {ws.summary.activeNutriDays} Hari
                        </td>
                        <td className="border border-black bg-[#00B050] text-black font-bold px-1.5 py-1.5 text-center tabular-nums">
                          {ws.summary.activeNutriDays} Hari
                        </td>
                        <td className="border border-black bg-[#00B050] text-black font-bold px-1.5 py-1.5 text-center tabular-nums">
                          {ws.summary.activeNutriDays} Hari
                        </td>
                        <td className="border border-black bg-[#00B050] text-black font-bold px-1.5 py-1.5 text-center tabular-nums">
                          {ws.summary.activePmDays} Hari
                        </td>
                        <td className="no-print border border-black bg-[#00B050]/40 px-1 py-1 text-center text-[10px] font-semibold text-slate-700 font-sans">
                          Auto
                        </td>
                      </tr>

                      <tr>
                        <td
                          colSpan={2}
                          className="border border-black bg-[#FFFF00] text-black font-bold px-2 py-1.5 text-left"
                        >
                          Nilai Rata-Rata
                        </td>
                        <td className="border border-black bg-[#FFFF00] text-black font-bold px-1.5 py-1.5 text-center tabular-nums">
                          {ws.summary.activeNutriDays > 0 ? formatDec1(ws.summary.avgEnergi) : "-"}
                        </td>
                        <td className="border border-black bg-[#FFFF00] text-black font-bold px-1.5 py-1.5 text-center tabular-nums">
                          {ws.summary.activeNutriDays > 0 ? formatDec1(ws.summary.avgProtein) : "-"}
                        </td>
                        <td className="border border-black bg-[#FFFF00] text-black font-bold px-1.5 py-1.5 text-center tabular-nums">
                          {ws.summary.activeNutriDays > 0 ? formatDec1(ws.summary.avgLemak) : "-"}
                        </td>
                        <td className="border border-black bg-[#FFFF00] text-black font-bold px-1.5 py-1.5 text-center tabular-nums">
                          {ws.summary.activeNutriDays > 0 ? formatDec1(ws.summary.avgKh) : "-"}
                        </td>
                        <td className="border border-black bg-[#FFFF00] text-black font-bold px-1.5 py-1.5 text-center tabular-nums">
                          {ws.summary.activeNutriDays > 0 ? formatDec1(ws.summary.avgSerat) : "-"}
                        </td>
                        <td
                          rowSpan={3}
                          className="border border-black bg-[#FFFF00] text-black font-bold px-1.5 py-1.5 text-center align-middle tabular-nums"
                        >
                          {ws.summary.avgManfaat} Orang
                        </td>
                        <td className="no-print border border-black bg-[#FFFF00]/60 px-1 py-1 text-center text-[10px] font-semibold text-slate-700 font-sans">
                          Auto
                        </td>
                      </tr>

                      <tr>
                        <td
                          colSpan={2}
                          className="border border-black bg-[#00B050] text-black font-bold px-2 py-1.5 text-left"
                        >
                          {showAkgInputsWs ? (
                            <>
                              <input
                                type="text"
                                value={ws.effectiveAkg.label}
                                onChange={(e) =>
                                  updateWorksheetConfig(ws.config.id, (cfg) => ({
                                    ...cfg,
                                    akgOverride: {
                                      ...(cfg.akgOverride || {}),
                                      label: e.target.value,
                                    },
                                  }))
                                }
                                aria-label="Label Rujukan AKG"
                                className="print:hidden w-full max-w-[280px] px-1.5 py-0.5 text-[11px] font-bold text-slate-900 bg-white/95 border border-black/40 rounded focus:outline-none font-sans"
                              />
                              <span className="hidden print:inline">{ws.effectiveAkg.label}</span>
                            </>
                          ) : (
                            ws.effectiveAkg.label
                          )}
                        </td>
                        {(["energi", "protein", "lemak", "kh", "serat"] as const).map(
                          (field) => {
                            const akgKey = `${ws.config.id}:akg:${field}`;
                            const akgDraftVal =
                              akgKey in bulkCellDrafts
                                ? bulkCellDrafts[akgKey]
                                : String(ws.effectiveAkg[field]);
                            const akgErr = bulkCellErrors[akgKey];

                            return (
                              <td
                                key={field}
                                className="border border-black bg-[#00B050] text-black font-bold px-1 py-1 text-center tabular-nums"
                              >
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={akgDraftVal}
                                  disabled={isLocked}
                                  onChange={(e) =>
                                    handleAkgNumericChange(ws.config.id, field, e.target.value)
                                  }
                                  onBlur={() => handleAkgNumericBlur(ws.config.id, field)}
                                  aria-label={`Rujukan AKG ${NUTRIENT_FIELD_LABELS[field]}`}
                                  title={akgErr || `Edit Rujukan AKG ${NUTRIENT_FIELD_LABELS[field]}`}
                                  className={`print:hidden w-full text-center font-bold rounded tabular-nums px-1 py-0.5 focus:outline-none disabled:cursor-not-allowed disabled:opacity-90 ${
                                    akgErr
                                      ? "bg-rose-100 text-rose-900 ring-1 ring-rose-600"
                                      : showAkgInputsWs
                                      ? "bg-white/95 text-slate-900 border border-black/30"
                                      : "bg-transparent text-black hover:bg-white/25 focus:bg-white/90"
                                  }`}
                                />
                                <span className="hidden print:inline">{ws.effectiveAkg[field]}</span>
                              </td>
                            );
                          }
                        )}
                        <td className="no-print border border-black bg-[#00B050]/40 px-1 py-1 text-center align-middle font-sans">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                if (!guardUnlocked()) return;
                                setEditingAkgWsId((prev) =>
                                  prev === ws.config.id ? null : ws.config.id
                                );
                              }}
                              disabled={isLocked}
                              title={
                                showAkgInputsWs
                                  ? "Selesai Edit AKG"
                                  : "Edit Label & Nilai Rujukan AKG"
                              }
                              className={`p-1 rounded cursor-pointer transition disabled:opacity-40 disabled:cursor-not-allowed ${
                                showAkgInputsWs
                                  ? "bg-emerald-700 text-white"
                                  : "bg-white/90 hover:bg-white border border-black/25 text-slate-800"
                              }`}
                            >
                              {showAkgInputsWs ? (
                                <Check className="w-3 h-3" />
                              ) : (
                                <Pencil className="w-3 h-3" />
                              )}
                            </button>
                            {ws.manualEditStats.hasAkg && (
                              <button
                                type="button"
                                onClick={() => resetAkgOverride(ws.config.id)}
                                disabled={isLocked}
                                title="Reset Rujukan AKG ke otomatis"
                                className="p-1 rounded bg-white/90 hover:bg-rose-50 border border-black/20 text-slate-700 hover:text-rose-700 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                              >
                                <RotateCcw className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>

                      <tr>
                        <td
                          colSpan={2}
                          className="border border-black bg-[#00B050] text-black font-bold px-2 py-1.5 text-left"
                        >
                          % Kebutuhan 90-110%
                        </td>
                        {renderPctCell(ws.summary.pctEnergi, ws.summary.activeNutriDays > 0)}
                        {renderPctCell(ws.summary.pctProtein, ws.summary.activeNutriDays > 0)}
                        {renderPctCell(ws.summary.pctLemak, ws.summary.activeNutriDays > 0)}
                        {renderPctCell(ws.summary.pctKh, ws.summary.activeNutriDays > 0)}
                        {renderPctCell(ws.summary.pctSerat, ws.summary.activeNutriDays > 0)}
                        <td className="no-print border border-black bg-[#00B050]/40 px-1 py-1 text-center text-[10px] font-semibold text-slate-700 font-sans">
                          Auto
                        </td>
                      </tr>
                    </tbody>
                  </table>

                  <AutoSignatureBlock profile={profile} docKey="ikss" />
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* SUB-VIEW B: IKSS FOTO MENU MAKANAN (UPLOAD & POSTING HARIAN)      */}
      {/* ================================================================= */}
      {subView === "foto_menu" && (
        <div className="space-y-4">
          {/* DAILY PHOTO UPLOAD & POSTING CONTROL PANEL */}
          <div className="bg-white rounded-xl sm:rounded-2xl border border-slate-200 p-3 sm:p-5 shadow-xs space-y-3 sm:space-y-4 no-print">
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
              {/* Progress & Stats */}
              <div className="space-y-2 flex-1 min-w-[240px]">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                  <span className="font-extrabold text-slate-900 text-sm">
                    IKSS Foto Menu — Kartu Posting Harian
                    {worksheetsComputed.length > 1 && (
                      <span className="ml-2 text-xs font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-lg">
                        Fokus: {activeWs.displayCategoryTitle}
                      </span>
                    )}
                  </span>
                  <span className="text-slate-600 font-semibold tabular-nums">
                    Terunggah: <strong className="text-slate-900">{photoStats.uploaded}</strong>/{photoStats.total} Hari
                  </span>
                  <span className="text-emerald-700 font-semibold tabular-nums">
                    Diposting: <strong>{photoStats.posted}</strong> Hari
                  </span>
                  {worksheetsComputed.length > 1 && (
                    <span className="text-indigo-700 font-semibold tabular-nums">
                      Total Semua Tabel: <strong>{totalPhotoAggregate.posted}</strong>/{totalPhotoAggregate.total}
                    </span>
                  )}
                  {photoStats.draft > 0 && (
                    <span className="text-amber-700 font-semibold tabular-nums">
                      Draft: <strong>{photoStats.draft}</strong>
                    </span>
                  )}
                  {syncState === "saving" ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700">
                      <Loader2 className="w-3 h-3 animate-spin text-indigo-600" />
                      Menyimpan ke Aplikasi &amp; Cloud...
                    </span>
                  ) : syncState === "synced" || (isCloudActive && photosHydrated && syncState === "idle") ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-700">
                      <Cloud className="w-3.5 h-3.5 text-emerald-600" />
                      Cloud OK
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleRetrySyncAllPhotos()}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 hover:bg-amber-100 border border-amber-200 text-[11px] font-semibold text-amber-800 cursor-pointer transition"
                      title="Klik untuk mencoba ulang sinkronisasi semua foto ke cloud"
                    >
                      <CloudOff className="w-3.5 h-3.5 text-amber-700" />
                      Lokal · Coba Ulang
                      <RefreshCw className="w-3 h-3 text-amber-700" />
                    </button>
                  )}
                </div>

                {/* Progress Bar */}
                <div className="w-full max-w-md h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-600 transition-all duration-300"
                    style={{ width: `${photoStats.pct}%` }}
                  />
                </div>
              </div>

              {/* Bulk Upload + Post All Primary Controls */}
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <input
                  ref={bulkInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  disabled={isLocked}
                  onChange={(e) => void handleBulkUploadChange(activeWs, e)}
                  className="hidden"
                />

                <button
                  type="button"
                  onClick={() => setIsWeeklyGalleryOpen(true)}
                  className="px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <LayoutGrid className="w-3.5 h-3.5 text-indigo-600" />
                  Galeri Mingguan
                </button>

                <button
                  type="button"
                  onClick={() => handleSyncAutoDatesAndMenu(activeWs)}
                  disabled={isLocked}
                  title="Selaraskan tanggal otomatis & nama menu dari Master Menu untuk seluruh hari yang belum dikunci"
                  className="px-3 py-2 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-indigo-600" />
                  Sinkronkan Tanggal &amp; Master Menu
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (!guardUnlocked()) return;
                    bulkInputRef.current?.click();
                  }}
                  disabled={isLocked || Boolean(bulkProgress)}
                  className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                >
                  {bulkProgress ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600" />
                  ) : (
                    <Upload className="w-3.5 h-3.5 text-emerald-600" />
                  )}
                  {bulkProgress
                    ? `Memproses ${bulkProgress.current}/${bulkProgress.total}...`
                    : "Unggah Banyak Foto"}
                </button>

                <button
                  type="button"
                  onClick={() => void handlePostAllPhotos(activeWs)}
                  disabled={isLocked || photoStats.uploaded === 0 || syncState === "saving"}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs cursor-pointer whitespace-nowrap"
                >
                  {syncState === "saving" ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  Posting Semua Foto ({photoStats.uploaded})
                </button>
              </div>
            </div>

            {/* Category Table Quick Jump Bar (Synced with created/selected category tables) */}
            <div className="pt-3 border-t border-slate-100 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-extrabold text-slate-700 uppercase tracking-wider">
                  Kartu Posting Sesuai Tabel Kategori ({worksheetsComputed.length} Tabel)
                </span>
                <span className="text-[11px] text-slate-500">
                  Pilih kategori untuk fokus atau unggah langsung pada kartu tabel kategori masing-masing
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {worksheetsComputed.map((ws, idx) => {
                  const isFocused = ws.config.id === activeWs.config.id;
                  return (
                    <button
                      key={`foto-cat-pill-${ws.config.id}`}
                      type="button"
                      onClick={() => {
                        setActiveWorksheetId(ws.config.id);
                        const domId =
                          photoViewMode === "kartu"
                            ? `ikss-foto-cards-ws-${ws.config.id}`
                            : `ikss-foto-ws-${ws.config.id}`;
                        setTimeout(() => {
                          document.getElementById(domId)?.scrollIntoView({
                            behavior: "smooth",
                            block: "start",
                          });
                        }, 40);
                      }}
                      className={`px-3 py-1.5 rounded-xl border text-xs font-bold inline-flex items-center gap-2 transition cursor-pointer ${
                        isFocused
                          ? "bg-emerald-600 border-emerald-600 text-white shadow-xs"
                          : "bg-slate-50 hover:bg-emerald-50 border-slate-200 text-slate-700"
                      }`}
                    >
                      <span className="truncate max-w-[220px]">
                        {worksheetsComputed.length > 1 ? `Tabel ${idx + 1}: ` : ""}
                        {ws.displayCategoryTitle}
                      </span>
                      <span
                        className={`text-[10px] font-extrabold tabular-nums px-1.5 py-0.5 rounded-md ${
                          isFocused
                            ? "bg-white/20 text-white"
                            : "bg-white text-emerald-700 border border-slate-200"
                        }`}
                      >
                        {ws.photoStats.posted}/{ws.photoStats.total}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Secondary Row: Filter, Auto-Post Toggle, Layout Mode */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: "semua", label: `Semua (${photoStats.total})` },
                    { id: "diposting", label: `Diposting (${photoStats.posted})` },
                    { id: "draft", label: `Draft (${photoStats.draft})` },
                    { id: "belum", label: `Belum Foto (${photoStats.empty})` },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setPhotoFilter(item.id)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                      photoFilter === item.id
                        ? "bg-slate-900 text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200/70"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <label
                  className={`inline-flex items-center gap-2 text-xs font-semibold text-slate-700 select-none whitespace-nowrap ${
                    isLocked ? "opacity-50 cursor-not-allowed" : "cursor-pointer"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={ikssData.autoPostOnUpload !== false}
                    disabled={isLocked}
                    onChange={(e) => {
                      if (!guardUnlocked()) return;
                      setIkssData((prev) => ({
                        ...prev,
                        autoPostOnUpload: e.target.checked,
                      }));
                    }}
                    className="w-4 h-4 accent-emerald-600 rounded cursor-pointer disabled:cursor-not-allowed"
                  />
                  <span>Auto-Posting &amp; Simpan Otomatis saat Unggah</span>
                </label>

                <div className="flex bg-slate-100 p-0.5 rounded-lg border border-slate-200">
                  <button
                    type="button"
                    onClick={() => setPhotoViewMode("kartu")}
                    className={`px-2.5 py-1 rounded-md text-xs font-bold inline-flex items-center gap-1 cursor-pointer transition ${
                      photoViewMode === "kartu"
                        ? "bg-white text-slate-900 shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    <LayoutGrid className="w-3.5 h-3.5" />
                    Kartu Posting
                  </button>
                  <button
                    type="button"
                    onClick={() => setPhotoViewMode("tabel")}
                    className={`px-2.5 py-1 rounded-md text-xs font-bold inline-flex items-center gap-1 cursor-pointer transition ${
                      photoViewMode === "tabel"
                        ? "bg-white text-slate-900 shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    <Table2 className="w-3.5 h-3.5" />
                    Tabel Resmi
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* INTERACTIVE CARD POSTING VIEW PER CREATED/SELECTED CATEGORY TABLE */}
          {photoViewMode === "kartu" && (
            <div className="space-y-5 no-print">
              {visibleFotoWorksheets.map((ws) => {
                const wsIndex = worksheetsComputed.findIndex((w) => w.config.id === ws.config.id);
                const isFocusedWs = ws.config.id === activeWs.config.id;
                const wsFilteredCardRows =
                  photoFilter === "semua"
                    ? ws.dailyRows
                    : ws.dailyRows.filter((row) => {
                        const hasPhoto = Boolean(getPhotoForWsDay(ws.photoGroupKey, row.hariKe));
                        const meta = getPostMetaForWsDay(ws.photoGroupKey, row.hariKe);
                        if (photoFilter === "diposting") return hasPhoto && Boolean(meta?.posted);
                        if (photoFilter === "draft") return hasPhoto && !meta?.posted;
                        return !hasPhoto;
                      });

                const sasaranLabels = ws.wsSasaranIds
                  .map(
                    (id) =>
                      SASARAN_KATEGORI_LIST.find((s) => s.id === id)?.shortLabel || id
                  )
                  .filter(Boolean);

                return (
                  <section
                    key={`foto-cards-section-${ws.config.id}`}
                    id={`ikss-foto-cards-ws-${ws.config.id}`}
                    className={`rounded-2xl border p-3 sm:p-5 space-y-4 transition ${
                      isFocusedWs
                        ? "bg-white border-emerald-300 shadow-xs"
                        : "bg-slate-50/70 border-slate-200"
                    }`}
                  >
                    {/* Category Table Header for Kartu Posting */}
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-200/80">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-black uppercase tracking-wider">
                            {worksheetsComputed.length > 1
                              ? `Tabel ${wsIndex + 1} / ${worksheetsComputed.length}`
                              : "Kartu Posting Kategori"}
                          </span>
                          <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                            {ws.displayCategoryTitle}
                          </h3>
                          <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold tabular-nums">
                            {ws.photoStats.posted}/{ws.photoStats.total} Diposting
                          </span>
                          {ws.photoStats.draft > 0 && (
                            <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold tabular-nums">
                              {ws.photoStats.draft} Draft
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600">
                          {sasaranLabels.length > 0 && (
                            <span className="font-semibold text-slate-700">
                              Kategori: {sasaranLabels.join(", ")}
                            </span>
                          )}
                          {ws.wsFcTypes.length > 0 && (
                            <span className="text-slate-400">
                              · Sumber:{" "}
                              {ws.wsFcTypes
                                .map((id) =>
                                  id.startsWith("custom:")
                                    ? customFcTables.find((t: any) => `custom:${t.id}` === id)?.title || "Tabel Kustom"
                                    : FC_TYPE_LABEL_MAP.get(id) || id
                                )
                                .join(", ")}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {worksheetsComputed.length > 1 && !isFocusedWs && (
                          <button
                            type="button"
                            onClick={() => setActiveWorksheetId(ws.config.id)}
                            className="px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer"
                          >
                            Jadikan Fokus
                          </button>
                        )}
                        <label
                          className={`px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap ${
                            isLocked || Boolean(bulkProgress)
                              ? "opacity-50 pointer-events-none cursor-not-allowed"
                              : "cursor-pointer"
                          }`}
                        >
                          <Upload className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Unggah Banyak</span>
                          <input
                            type="file"
                            accept="image/*"
                            multiple
                            disabled={isLocked || Boolean(bulkProgress)}
                            onChange={(e) => void handleBulkUploadChange(ws, e)}
                            className="hidden"
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => void handlePostAllPhotos(ws)}
                          disabled={isLocked || ws.photoStats.uploaded === 0 || syncState === "saving"}
                          className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-xs"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>Posting Semua ({ws.photoStats.uploaded})</span>
                        </button>
                      </div>
                    </div>

                    {/* Responsive Grid for Mobile (1 col), Tablet (2 cols), Laptop (3-4 cols) */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4">
                      {wsFilteredCardRows.map((row) => {
                        const photoSrc = getPhotoForWsDay(ws.photoGroupKey, row.hariKe);
                        const postMeta = getPostMetaForWsDay(ws.photoGroupKey, row.hariKe);
                        const isPosted = Boolean(photoSrc && postMeta?.posted);
                        const busyKey = getPhotoBusyKey(ws.photoGroupKey, row.hariKe);
                        const isBusy = Boolean(processingDays[busyKey]);
                        const isDragging = dragOverDay === busyKey;
                        const rowKey = `${ws.config.id}__${row.hariKe}`;
                        const cardDayLocked = isDayLocked(row.hariKe);
                        const isEditing = editingMenuKey === rowKey && !cardDayLocked;

                        return (
                          <div
                            key={rowKey}
                            id={`ikss-foto-card-${ws.config.id}-${row.hariKe}`}
                            onDragOver={(e) => {
                              if (cardDayLocked) return;
                              e.preventDefault();
                              setDragOverDay(busyKey);
                            }}
                            onDragLeave={() => setDragOverDay(null)}
                            onDrop={(e) => handleDropOnDay(ws.photoGroupKey, row.hariKe, e)}
                            className={`bg-white rounded-2xl border transition flex flex-col overflow-hidden ${
                              isDragging
                                ? "border-emerald-500 ring-2 ring-emerald-500/30"
                                : row.hariKe === selectedDay && isFocusedWs
                                ? "border-indigo-500 ring-2 ring-indigo-400/60"
                                : cardDayLocked
                                ? "border-emerald-400"
                                : isPosted
                                ? "border-emerald-200"
                                : "border-slate-200"
                            }`}
                          >
                            {/* Card Header */}
                            <div className="px-3.5 py-2.5 border-b border-slate-100 flex items-center justify-between gap-2 bg-slate-50/70">
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-xs font-extrabold text-slate-900 tabular-nums inline-flex items-center gap-1">
                                    {cardDayLocked && <Lock className="w-3 h-3 text-emerald-700 shrink-0" />}
                                    <span>Hari Ke-{row.hariKe}</span>
                                  </span>
                                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-200/70 text-slate-700 truncate max-w-[115px]">
                                    {ws.displayCategoryTitle}
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-500 truncate mt-0.5">
                                  {row.formattedDate}
                                </div>
                              </div>
                              <span
                                className={`text-[11px] font-bold shrink-0 ${
                                  isPosted
                                    ? "text-emerald-700"
                                    : photoSrc
                                    ? "text-amber-700"
                                    : "text-slate-400"
                                }`}
                              >
                                {isPosted ? "Diposting" : photoSrc ? "Draft" : "Belum Foto"}
                              </span>
                            </div>

                            {/* Photo Stage */}
                            <div className="p-3 space-y-2.5 flex-1 flex flex-col">
                              <div className="relative w-full aspect-[4/3] rounded-xl overflow-hidden border border-slate-200 bg-slate-50 flex items-center justify-center">
                                {isBusy ? (
                                  <div className="flex flex-col items-center gap-1.5 text-emerald-700">
                                    <Loader2 className="w-6 h-6 animate-spin" />
                                    <span className="text-[11px] font-bold">Menyimpan foto...</span>
                                  </div>
                                ) : photoSrc ? (
                                  <>
                                    <img
                                      src={photoSrc}
                                      alt={`Foto Menu ${ws.displayCategoryTitle} Hari Ke-${row.hariKe}`}
                                      onClick={() =>
                                        setLightboxTarget({
                                          wsId: ws.config.id,
                                          hariKe: row.hariKe,
                                        })
                                      }
                                      className="w-full h-full object-cover cursor-zoom-in"
                                      loading="lazy"
                                      decoding="async"
                                    />
                                    <div className="absolute top-1.5 right-1.5 flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setLightboxTarget({
                                            wsId: ws.config.id,
                                            hariKe: row.hariKe,
                                          })
                                        }
                                        title="Perbesar Foto"
                                        className="p-1.5 rounded-lg bg-slate-900/75 hover:bg-slate-900 text-white cursor-pointer"
                                      >
                                        <ZoomIn className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setCropPhotoTarget({
                                            wsPhotoGroupKey: ws.photoGroupKey,
                                            hariKe: row.hariKe,
                                            photoSrc,
                                          })
                                        }
                                        disabled={cardDayLocked}
                                        title="Potong & Perbesar"
                                        className="p-1.5 rounded-lg bg-slate-900/75 hover:bg-slate-900 text-white cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                      >
                                        <Crop className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void handleRotateDayPhoto(ws.photoGroupKey, row.hariKe)
                                        }
                                        disabled={cardDayLocked}
                                        title="Putar 90°"
                                        className="p-1.5 rounded-lg bg-slate-900/75 hover:bg-slate-900 text-white cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                      >
                                        <RotateCw className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void handleDeletePhoto(ws.photoGroupKey, row.hariKe)
                                        }
                                        disabled={cardDayLocked}
                                        title="Hapus Foto"
                                        className="p-1.5 rounded-lg bg-rose-600/90 hover:bg-rose-700 text-white cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  </>
                                ) : (
                                  <div className="text-center px-3 space-y-1">
                                    <Camera className="w-6 h-6 text-slate-300 mx-auto" />
                                    <p className="text-[11px] text-slate-400 font-medium">
                                      Ambil kamera, pilih galeri, atau seret foto ke sini
                                    </p>
                                  </div>
                                )}
                              </div>

                              {/* Date, Menu Name & Caption */}
                              {isEditing ? (
                                <div className="space-y-1.5">
                                  <input
                                    type="text"
                                    value={editDateDraft}
                                    onChange={(e) => setEditDateDraft(e.target.value)}
                                    placeholder="Hari / Tanggal..."
                                    className="w-full px-2.5 py-1 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-500"
                                  />
                                  <textarea
                                    rows={2}
                                    value={editMenuDraft}
                                    onChange={(e) => setEditMenuDraft(e.target.value)}
                                    placeholder="Nama Menu Harian..."
                                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-500"
                                  />
                                  <input
                                    type="text"
                                    value={editCaptionDraft}
                                    onChange={(e) => setEditCaptionDraft(e.target.value)}
                                    placeholder="Catatan penyajian (opsional)"
                                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-500"
                                  />
                                  <div className="flex items-center justify-between gap-1.5">
                                    {row.isEdited ? (
                                      <button
                                        type="button"
                                        onClick={() => resetDayOverride(ws, row.hariKe)}
                                        className="px-2 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 rounded-md cursor-pointer inline-flex items-center gap-1"
                                      >
                                        <RotateCcw className="w-3 h-3" /> Reset
                                      </button>
                                    ) : (
                                      <span />
                                    )}
                                    <div className="flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => setEditingMenuKey(null)}
                                        className="px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 rounded-md cursor-pointer"
                                      >
                                        Batal
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => saveEditDayMenu(ws, row.hariKe)}
                                        className="px-2.5 py-1 text-[11px] font-bold bg-emerald-600 text-white rounded-md cursor-pointer"
                                      >
                                        Simpan
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              ) : (
                                <div className="flex items-start justify-between gap-1.5 min-h-[38px]">
                                  <div className="min-w-0">
                                    <p className="text-xs font-bold text-slate-800 leading-snug line-clamp-2">
                                      {row.namaMenu || "Menu belum diisi"}
                                    </p>
                                    {row.caption && (
                                      <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">
                                        {row.caption}
                                      </p>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => startEditDayMenu(ws, row.hariKe)}
                                    disabled={cardDayLocked}
                                    title="Edit Tanggal, Nama Menu & Catatan"
                                    className="p-1.5 bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 rounded-lg cursor-pointer shrink-0 transition disabled:opacity-40 disabled:cursor-not-allowed"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              )}

                              {/* Camera + Gallery + Post Action */}
                              <div className="pt-2 border-t border-slate-100 mt-auto space-y-2">
                                <div className="grid grid-cols-2 gap-1.5">
                                  <label
                                    className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-2 min-h-[38px] rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs font-bold transition ${
                                      cardDayLocked ? "pointer-events-none opacity-50 cursor-not-allowed" : "cursor-pointer"
                                    }`}
                                  >
                                    <Camera className="w-3.5 h-3.5" />
                                    <span>Kamera</span>
                                    <input
                                      type="file"
                                      accept="image/*"
                                      capture="environment"
                                      disabled={cardDayLocked}
                                      onChange={(e) =>
                                        handlePhotoInputChange(ws.photoGroupKey, row.hariKe, e)
                                      }
                                      className="hidden"
                                    />
                                  </label>
                                  <label
                                    className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-2 min-h-[38px] rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-xs font-bold transition ${
                                      cardDayLocked ? "pointer-events-none opacity-50 cursor-not-allowed" : "cursor-pointer"
                                    }`}
                                  >
                                    <ImageIcon className="w-3.5 h-3.5" />
                                    <span>Galeri</span>
                                    <input
                                      type="file"
                                      accept="image/*"
                                      disabled={cardDayLocked}
                                      onChange={(e) =>
                                        handlePhotoInputChange(ws.photoGroupKey, row.hariKe, e)
                                      }
                                      className="hidden"
                                    />
                                  </label>
                                </div>

                                {photoSrc && !isPosted && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handlePostDayPhoto(ws.photoGroupKey, row.hariKe)
                                    }
                                    disabled={cardDayLocked}
                                    className="w-full py-2 min-h-[38px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition"
                                  >
                                    <Send className="w-3.5 h-3.5" />
                                    Posting Foto Hari Ke-{row.hariKe}
                                  </button>
                                )}
                                {isPosted && (
                                  <div className="flex items-center justify-between text-[11px] text-emerald-700 font-semibold px-1">
                                    <span className="inline-flex items-center gap-1">
                                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                      Diposting {formatShortTimestamp(postMeta?.postedAt)}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleUnpostDayPhoto(ws.photoGroupKey, row.hariKe)
                                      }
                                      disabled={cardDayLocked}
                                      className="text-slate-400 hover:text-slate-700 underline cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                    >
                                      Draft
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}

                      {wsFilteredCardRows.length === 0 && (
                        <div className="col-span-full bg-white rounded-2xl border border-slate-200 p-6 text-center text-xs text-slate-500">
                          Tidak ada hari pada kategori <strong>{ws.displayCategoryTitle}</strong> yang cocok dengan filter status foto yang dipilih.
                        </div>
                      )}
                    </div>
                  </section>
                );
              })}
            </div>
          )}

          {/* OFFICIAL PRINTABLE IKSS FOTO MENU TABLES (MULTI-WORKSHEET BY KELOMPOK SASARAN) */}
          <div className="bg-white rounded-xl sm:rounded-2xl border border-slate-200 shadow-xs overflow-x-auto p-2.5 sm:p-6">
            {photoViewMode === "kartu" && (
              <div className="mb-3 pb-2 border-b border-slate-100 flex items-center justify-between no-print">
                <span className="text-xs font-bold text-slate-700">
                  Pratinjau Lembar Resmi IKSS Foto Menu ({worksheetsComputed.length} Kelompok Sasaran — Siap Cetak / PDF)
                </span>
                <span className="text-[11px] text-slate-500">
                  Seluruh foto yang diunggah &amp; diposting tampil otomatis di tabel ini
                </span>
              </div>
            )}

            <div
              id="print-area-ikss-foto"
              className="w-full min-w-[780px] bg-white text-black"
              style={{ fontFamily: "Arial, Helvetica, sans-serif" }}
            >
              {worksheetsComputed.map((ws, wsIdx) => {
                const wsFilteredRows =
                  photoViewMode === "tabel" &&
                  photoFilter !== "semua"
                    ? ws.dailyRows.filter((r) => {
                        const hasPhoto = Boolean(getPhotoForWsDay(ws.photoGroupKey, r.hariKe));
                        const meta = getPostMetaForWsDay(ws.photoGroupKey, r.hariKe);
                        if (photoFilter === "diposting") return hasPhoto && Boolean(meta?.posted);
                        if (photoFilter === "draft") return hasPhoto && !meta?.posted;
                        return !hasPhoto;
                      })
                    : ws.dailyRows;
                const isFocusedWs = ws.config.id === activeWs.config.id;
                const hiddenInFocusMode =
                  worksheetDisplayMode === "focused" &&
                  worksheetsComputed.length > 1 &&
                  !isFocusedWs;

                return (
                  <div
                    key={ws.config.id}
                    id={`ikss-foto-ws-${ws.config.id}`}
                    className={`${hiddenInFocusMode ? "hidden print:block" : ""} ${
                      wsIdx > 0 && worksheetDisplayMode === "all"
                        ? "mt-10 pt-8 border-t-4 border-dashed border-slate-300 print:break-before-page print:border-t-0 print:pt-0 print:mt-0"
                        : wsIdx > 0
                        ? "print:break-before-page"
                        : ""
                    }`}
                  >
                    {worksheetsComputed.length > 1 && (
                      <div className="no-print mb-2 flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-slate-100 border border-slate-200 font-sans">
                        <span className="text-[11px] font-extrabold text-slate-700">
                          Lembar {wsIdx + 1} dari {worksheetsComputed.length}: {ws.displayCategoryTitle}
                        </span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded uppercase ${
                            isFocusedWs
                              ? "bg-emerald-600 text-white"
                              : "bg-white text-slate-600 border border-slate-200"
                          }`}
                        >
                          {isFocusedWs ? "Fokus Aktif" : "Pratinjau"}
                        </span>
                      </div>
                    )}
                    {ikssData.showKopOnIkss && (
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
                        docKey="ikss"
                      />
                    )}

                    <div className="relative bg-[#00B050] border border-black py-2 px-3 text-center">
                      {showIdentityInputs ? (
                        <div className="print:hidden flex items-center justify-center gap-2 font-sans">
                          <span className="text-xs font-extrabold uppercase text-black shrink-0">
                            REKAPAN MENU
                          </span>
                          <input
                            type="text"
                            value={ws.config.title ?? ""}
                            onChange={(e) =>
                              updateWorksheetConfig(ws.config.id, (cfg) => ({
                                ...cfg,
                                title: e.target.value,
                              }))
                            }
                            placeholder={ws.autoCategoryTitle}
                            className="w-full max-w-[380px] px-2 py-0.5 text-xs font-bold uppercase text-slate-900 bg-white/95 border border-black/40 rounded focus:outline-none focus:ring-2 focus:ring-white"
                          />
                        </div>
                      ) : null}
                      <h3
                        className={`text-sm font-bold uppercase text-black tracking-wide ${
                          showIdentityInputs ? "hidden print:block" : ""
                        }`}
                      >
                        REKAPAN MENU {ws.displayCategoryTitle}
                      </h3>
                      <button
                        type="button"
                        onClick={() => {
                          if (!guardUnlocked()) return;
                          setIsEditingIdentity((v) => !v);
                        }}
                        disabled={isLocked}
                        title="Edit Judul & Identitas SPPG"
                        className="no-print absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded bg-white/85 hover:bg-white text-slate-800 border border-black/20 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {renderIdentityBlock()}

                    <table
                      className="w-full border-collapse border border-black text-[11px]"
                      style={{ fontFamily: "Arial, Helvetica, sans-serif" }}
                    >
                      <thead>
                        <tr>
                          <th
                            rowSpan={2}
                            className="border border-black bg-[#E54D3D] text-black font-bold px-1.5 py-2 text-center w-[46px]"
                          >
                            Hari
                            <br />
                            Ke
                          </th>
                          <th
                            colSpan={2}
                            className="border border-black bg-[#E54D3D] text-black font-bold px-2 py-1 text-center"
                          >
                            IDENTITAS SPPG
                          </th>
                          <th
                            rowSpan={2}
                            className="border border-black bg-[#8EA9DB] text-black font-bold px-2 py-2 text-center w-[155px]"
                          >
                            Hari / Tanggal
                          </th>
                          <th
                            rowSpan={2}
                            className="border border-black bg-[#8EA9DB] text-black font-bold px-2 py-2 text-center"
                          >
                            Nama Menu
                          </th>
                          <th
                            rowSpan={2}
                            className="border border-black bg-[#8EA9DB] text-black font-bold px-2 py-2 text-center w-[210px]"
                          >
                            FOTO MENU
                          </th>
                          <th
                            rowSpan={2}
                            className="no-print border border-black bg-[#8EA9DB] text-black font-bold px-1.5 py-2 text-center w-[68px] font-sans"
                          >
                            Edit
                          </th>
                        </tr>
                        <tr>
                          <th className="border border-black bg-[#E54D3D] text-black font-bold px-2 py-1 text-center w-[190px]">
                            Nama SPPG
                          </th>
                          <th className="border border-black bg-[#E54D3D] text-black font-bold px-2 py-1 text-center w-[88px]">
                            ID SPPG
                          </th>
                        </tr>
                      </thead>

                      <tbody>
                        {wsFilteredRows.map((row) => {
                          const photoSrc = getPhotoForWsDay(ws.photoGroupKey, row.hariKe);
                          const postMeta = getPostMetaForWsDay(ws.photoGroupKey, row.hariKe);
                          const isPosted = Boolean(photoSrc && postMeta?.posted);
                          const busyKey = getPhotoBusyKey(ws.photoGroupKey, row.hariKe);
                          const isBusy = Boolean(processingDays[busyKey]);
                          const isDragging = dragOverDay === busyKey;
                          const rowKey = `${ws.config.id}__${row.hariKe}`;
                          const rowDayLocked = isDayLocked(row.hariKe);
                          const isEditing = editingMenuKey === rowKey && !showInlineTableInputs && !rowDayLocked;

                          return (
                            <tr
                              key={rowKey}
                              id={`ikss-foto-row-${ws.config.id}-${row.hariKe}`}
                              className={
                                isEditing
                                  ? "bg-amber-50/70 print:bg-transparent"
                                  : row.hariKe === selectedDay
                                  ? "bg-indigo-50/70 ring-1 ring-inset ring-indigo-400 print:bg-transparent print:ring-0"
                                  : rowDayLocked
                                  ? "bg-emerald-50/25 print:bg-transparent"
                                  : row.isEdited
                                  ? "bg-amber-50/20 print:bg-transparent"
                                  : ""
                              }
                            >
                              <td className="border border-black px-1.5 py-2 text-center align-middle font-normal tabular-nums">
                                <span className="inline-flex items-center justify-center gap-0.5">
                                  {rowDayLocked && (
                                    <Lock className="w-3 h-3 text-emerald-700 shrink-0 no-print" />
                                  )}
                                  <span>{row.hariKe}</span>
                                </span>
                              </td>
                              <td className="border border-black px-1.5 py-2 text-left align-middle uppercase">
                                {showInlineTableInputs ? (
                                  <>
                                    <input
                                      type="text"
                                      disabled={rowDayLocked}
                                      value={row.namaSppg}
                                      onChange={(e) =>
                                        handleBulkTextChange(ws, row.hariKe, "namaSppg", e.target.value)
                                      }
                                      aria-label={`Nama SPPG Hari Ke-${row.hariKe}`}
                                      className="print:hidden w-full min-w-[140px] px-1.5 py-1 text-[11px] uppercase bg-white disabled:bg-emerald-50/50 disabled:text-slate-600 border border-amber-300 rounded focus:outline-none focus:border-emerald-600 font-sans"
                                    />
                                    <span className="hidden print:inline">{row.namaSppg || "-"}</span>
                                  </>
                                ) : isEditing ? (
                                  <input
                                    type="text"
                                    value={editSppgDraft}
                                    onChange={(e) => setEditSppgDraft(e.target.value)}
                                    className="w-full min-w-[140px] px-1.5 py-1 text-[11px] uppercase bg-white border border-emerald-500 rounded focus:outline-none font-sans"
                                  />
                                ) : (
                                  <span className="px-0.5">{row.namaSppg || "-"}</span>
                                )}
                              </td>
                              <td className="border border-black px-1.5 py-2 text-center align-middle uppercase tabular-nums">
                                {showInlineTableInputs ? (
                                  <>
                                    <input
                                      type="text"
                                      disabled={rowDayLocked}
                                      value={row.idSppg}
                                      onChange={(e) =>
                                        handleBulkTextChange(ws, row.hariKe, "idSppg", e.target.value)
                                      }
                                      aria-label={`ID SPPG Hari Ke-${row.hariKe}`}
                                      className="print:hidden w-full min-w-[74px] px-1 py-1 text-center text-[11px] uppercase bg-white disabled:bg-emerald-50/50 disabled:text-slate-600 border border-amber-300 rounded focus:outline-none focus:border-emerald-600 font-sans"
                                    />
                                    <span className="hidden print:inline">{row.idSppg || "-"}</span>
                                  </>
                                ) : isEditing ? (
                                  <input
                                    type="text"
                                    value={editIdSppgDraft}
                                    onChange={(e) => setEditIdSppgDraft(e.target.value)}
                                    className="w-full min-w-[74px] px-1 py-1 text-center text-[11px] uppercase bg-white border border-emerald-500 rounded focus:outline-none font-sans"
                                  />
                                ) : (
                                  row.idSppg || "-"
                                )}
                              </td>
                              <td className="border border-black px-1.5 py-2 text-left align-middle whitespace-nowrap">
                                {showInlineTableInputs ? (
                                  <>
                                    <input
                                      type="text"
                                      disabled={rowDayLocked}
                                      value={bulkCellDrafts[`${ws.config.id}:${row.hariKe}:tanggal`] ?? row.formattedDate}
                                      onChange={(e) =>
                                        handleBulkDateChange(ws, row.hariKe, e.target.value)
                                      }
                                      onBlur={() => handleBulkDateBlur(ws.config.id, row.hariKe)}
                                      title={`Periode aktif: ${activePeriodBounds.periodLabel}`}
                                      aria-label={`Hari / Tanggal Hari Ke-${row.hariKe}`}
                                      className={`print:hidden w-full min-w-[138px] px-1.5 py-1 text-[11px] bg-white disabled:bg-emerald-50/50 disabled:text-slate-600 border rounded focus:outline-none font-sans ${
                                        bulkCellErrors[`${ws.config.id}:${row.hariKe}:tanggal`]
                                          ? "border-rose-500 ring-1 ring-rose-300 bg-rose-50/60 focus:border-rose-600"
                                          : "border-amber-300 focus:border-emerald-600"
                                      }`}
                                    />
                                    <span className="hidden print:inline">{row.formattedDate}</span>
                                  </>
                                ) : isEditing ? (
                                  <input
                                    type="text"
                                    value={editDateDraft}
                                    onChange={(e) => handleEditFotoDateChange(row.hariKe, e.target.value)}
                                    title={`Periode aktif: ${activePeriodBounds.periodLabel}`}
                                    className={`w-full min-w-[138px] px-1.5 py-1 text-[11px] bg-white border rounded focus:outline-none font-sans ${
                                      fotoDateError
                                        ? "border-rose-500 ring-1 ring-rose-300 bg-rose-50/60"
                                        : "border-emerald-500"
                                    }`}
                                  />
                                ) : (
                                  <span className="px-0.5">{row.formattedDate}</span>
                                )}
                              </td>
                              <td className="border border-black px-1.5 py-2 text-left align-middle leading-snug">
                                {showInlineTableInputs ? (
                                  <>
                                    <div className="print:hidden space-y-1 font-sans">
                                      <textarea
                                        rows={2}
                                        disabled={rowDayLocked}
                                        value={row.namaMenu}
                                        onChange={(e) =>
                                          handleBulkTextChange(ws, row.hariKe, "namaMenu", e.target.value)
                                        }
                                        placeholder="Nama Menu Harian..."
                                        className="w-full min-w-[160px] px-1.5 py-1 text-[11px] bg-white disabled:bg-emerald-50/50 disabled:text-slate-600 border border-amber-300 rounded focus:outline-none focus:border-emerald-600 resize-y"
                                      />
                                      <input
                                        type="text"
                                        disabled={rowDayLocked}
                                        value={row.caption}
                                        onChange={(e) =>
                                          patchDayOverride(ws.photoGroupKey, row.hariKe, {}, e.target.value)
                                        }
                                        placeholder="Catatan singkat (opsional)"
                                        className="w-full px-1.5 py-0.5 text-[10px] bg-white disabled:bg-emerald-50/50 disabled:text-slate-600 border border-slate-200 rounded focus:outline-none focus:border-emerald-600"
                                      />
                                    </div>
                                    <div className="hidden print:block">
                                      <div>{row.namaMenu || "-"}</div>
                                      {row.caption && (
                                        <div className="text-[10px] text-slate-600 mt-0.5 italic">
                                          {row.caption}
                                        </div>
                                      )}
                                    </div>
                                  </>
                                ) : isEditing ? (
                                  <div className="space-y-1.5 no-print font-sans">
                                    <textarea
                                      rows={2}
                                      value={editMenuDraft}
                                      onChange={(e) => setEditMenuDraft(e.target.value)}
                                      placeholder="Nama Menu Harian..."
                                      className="w-full px-2 py-1 text-xs border border-emerald-500 rounded focus:outline-none"
                                    />
                                    <input
                                      type="text"
                                      value={editCaptionDraft}
                                      onChange={(e) => setEditCaptionDraft(e.target.value)}
                                      placeholder="Catatan singkat (opsional)"
                                      className="w-full px-2 py-1 text-xs border border-slate-300 rounded focus:outline-none focus:border-emerald-500"
                                    />
                                  </div>
                                ) : (
                                  <div className="px-0.5">
                                    <div>{row.namaMenu || "-"}</div>
                                    {row.caption && (
                                      <div className="text-[10px] text-slate-600 mt-0.5 italic">
                                        {row.caption}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </td>
                              <td
                                className="border border-black p-1.5 text-center align-middle"
                                onDragOver={(e) => {
                                  if (rowDayLocked) return;
                                  e.preventDefault();
                                  setDragOverDay(busyKey);
                                }}
                                onDragLeave={() => setDragOverDay(null)}
                                onDrop={(e) => handleDropOnDay(ws.photoGroupKey, row.hariKe, e)}
                              >
                                <div className="flex flex-col items-center justify-center gap-1.5">
                                  {isBusy ? (
                                    <div className="w-[176px] h-[106px] border border-emerald-300 bg-emerald-50/70 flex flex-col items-center justify-center gap-1 text-[10px] font-bold text-emerald-700 font-sans">
                                      <Loader2 className="w-4 h-4 animate-spin" />
                                      <span>Memproses foto...</span>
                                    </div>
                                  ) : photoSrc ? (
                                    <div className="relative group w-[176px] h-[106px] overflow-hidden border border-slate-300 bg-slate-50">
                                      <img
                                        src={photoSrc}
                                        alt={`Foto Menu Hari Ke-${row.hariKe}`}
                                        onClick={() =>
                                          setLightboxTarget({
                                            wsId: ws.config.id,
                                            hariKe: row.hariKe,
                                          })
                                        }
                                        className="w-full h-full object-cover cursor-zoom-in"
                                        loading="lazy"
                                        decoding="async"
                                      />
                                      <div className="no-print absolute top-1 right-1 flex items-center gap-1 opacity-95">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setLightboxTarget({
                                              wsId: ws.config.id,
                                              hariKe: row.hariKe,
                                            })
                                          }
                                          title="Perbesar Foto"
                                          className="p-1 rounded bg-slate-900/80 hover:bg-slate-900 text-white cursor-pointer"
                                        >
                                          <ZoomIn className="w-3 h-3" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setCropPhotoTarget({
                                              wsPhotoGroupKey: ws.photoGroupKey,
                                              hariKe: row.hariKe,
                                              photoSrc,
                                            })
                                          }
                                          disabled={rowDayLocked}
                                          title="Potong & Perbesar"
                                          className="p-1 rounded bg-slate-900/80 hover:bg-slate-900 text-white cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                        >
                                          <Crop className="w-3 h-3" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            void handleRotateDayPhoto(ws.photoGroupKey, row.hariKe)
                                          }
                                          disabled={rowDayLocked}
                                          title="Putar 90°"
                                          className="p-1 rounded bg-slate-900/80 hover:bg-slate-900 text-white cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                        >
                                          <RotateCw className="w-3 h-3" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            void handleDeletePhoto(ws.photoGroupKey, row.hariKe)
                                          }
                                          disabled={rowDayLocked}
                                          title="Hapus Foto"
                                          className="p-1 rounded bg-rose-600/90 hover:bg-rose-700 text-white cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                        >
                                          <Trash2 className="w-3 h-3" />
                                        </button>
                                      </div>
                                    </div>
                                  ) : (
                                    <div
                                      className={`w-[176px] h-[72px] border border-dashed flex flex-col items-center justify-center gap-0.5 text-[10px] transition print:border-transparent print:bg-transparent font-sans ${
                                        isDragging
                                          ? "border-emerald-600 bg-emerald-50 text-emerald-700 font-bold"
                                          : "border-slate-300 bg-slate-50/70 text-slate-400"
                                      }`}
                                    >
                                      <span className="no-print">
                                        {isDragging ? "Lepaskan foto di sini" : "Belum ada foto / seret ke sini"}
                                      </span>
                                    </div>
                                  )}

                                  {/* Upload & Posting Controls (Hidden on Print/PDF) */}
                                  <div className="no-print flex flex-col items-center gap-1 w-full font-sans">
                                    <div className="flex items-center justify-center gap-1.5 w-full">
                                      <label
                                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[10px] font-bold transition whitespace-nowrap ${
                                          rowDayLocked ? "pointer-events-none opacity-50 cursor-not-allowed" : "cursor-pointer"
                                        }`}
                                      >
                                        <Camera className="w-3 h-3" />
                                        <span>Kamera</span>
                                        <input
                                          type="file"
                                          accept="image/*"
                                          capture="environment"
                                          disabled={rowDayLocked}
                                          onChange={(e) =>
                                            handlePhotoInputChange(ws.photoGroupKey, row.hariKe, e)
                                          }
                                          className="hidden"
                                        />
                                      </label>
                                      <label
                                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-md bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-[10px] font-bold transition whitespace-nowrap ${
                                          rowDayLocked ? "pointer-events-none opacity-50 cursor-not-allowed" : "cursor-pointer"
                                        }`}
                                      >
                                        <ImageIcon className="w-3 h-3" />
                                        <span>Galeri</span>
                                        <input
                                          type="file"
                                          accept="image/*"
                                          disabled={rowDayLocked}
                                          onChange={(e) =>
                                            handlePhotoInputChange(ws.photoGroupKey, row.hariKe, e)
                                          }
                                          className="hidden"
                                        />
                                      </label>
                                    </div>

                                    {photoSrc && !isPosted && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void handlePostDayPhoto(ws.photoGroupKey, row.hariKe)
                                        }
                                        disabled={rowDayLocked}
                                        className="w-[176px] py-1 px-2 rounded-md bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-[10px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer transition"
                                      >
                                        <Send className="w-3 h-3" />
                                        Posting Foto
                                      </button>
                                    )}

                                    {isPosted && (
                                      <div className="w-[176px] flex items-center justify-between text-[10px] text-emerald-700 font-bold px-0.5">
                                        <span className="inline-flex items-center gap-1">
                                          <CheckCircle2 className="w-3 h-3 shrink-0" />
                                          Diposting{postMeta?.postedAt ? ` • ${formatShortTimestamp(postMeta.postedAt)}` : ""}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleUnpostDayPhoto(ws.photoGroupKey, row.hariKe)
                                          }
                                          disabled={rowDayLocked}
                                          className="text-slate-400 hover:text-slate-700 underline font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                        >
                                          Draft
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </td>
                              <td className="no-print border border-black px-1 py-1.5 text-center align-middle font-sans bg-slate-50/60">
                                {showInlineTableInputs ? (
                                  <div className="flex items-center justify-center gap-1">
                                    {row.isEdited ? (
                                      <button
                                        type="button"
                                        onClick={() => resetDayOverride(ws, row.hariKe)}
                                        disabled={rowDayLocked}
                                        title="Reset baris ini ke otomatis"
                                        className="p-1 rounded bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-300 text-slate-600 hover:text-rose-700 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                      >
                                        <RotateCcw className="w-3.5 h-3.5" />
                                      </button>
                                    ) : (
                                      <span className="text-[10px] font-semibold text-slate-400">
                                        {rowDayLocked ? "Terkunci" : "Auto"}
                                      </span>
                                    )}
                                  </div>
                                ) : isEditing ? (
                                  <div className="flex items-center justify-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => saveEditDayMenu(ws, row.hariKe)}
                                      disabled={rowDayLocked}
                                      title="Simpan Perubahan Baris"
                                      className="p-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                    >
                                      <Check className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingMenuKey(null);
                                        setFotoDateError(null);
                                      }}
                                      title="Batal Edit"
                                      className="p-1 rounded bg-slate-200 hover:bg-slate-300 text-slate-700 cursor-pointer"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                ) : (
                                  <div className="flex items-center justify-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => startEditDayMenu(ws, row.hariKe)}
                                      disabled={rowDayLocked}
                                      title="Edit Nama SPPG, ID SPPG, Tanggal, Menu & Catatan"
                                      className="p-1 rounded bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-800 cursor-pointer transition disabled:opacity-40 disabled:cursor-not-allowed"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                    {row.isEdited && (
                                      <button
                                        type="button"
                                        onClick={() => resetDayOverride(ws, row.hariKe)}
                                        disabled={rowDayLocked}
                                        title="Reset baris ini ke otomatis"
                                        className="p-1 rounded bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-300 text-slate-500 hover:text-rose-700 cursor-pointer transition disabled:opacity-40 disabled:cursor-not-allowed"
                                      >
                                        <RotateCcw className="w-3 h-3" />
                                      </button>
                                    )}
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>

                    <AutoSignatureBlock profile={profile} docKey="ikss" />
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* PHOTO LIGHTBOX MODAL */}
      {lightboxTarget !== null && activeLightboxWs && activeLightboxRow && (
        <div
          className="fixed inset-0 z-[9998] bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4 no-print"
          onClick={() => setLightboxTarget(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-2xl w-full overflow-hidden flex flex-col max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-extrabold text-slate-900">
                  Hari Ke-{activeLightboxRow.hariKe} — {activeLightboxRow.formattedDate}
                  {worksheetsComputed.length > 1 && (
                    <span className="ml-2 text-xs font-bold text-indigo-700">
                      ({activeLightboxWs.displayCategoryTitle})
                    </span>
                  )}
                </div>
                <div className="text-xs text-slate-600 truncate">
                  {activeLightboxRow.namaMenu || "Menu belum diisi"}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLightboxTarget(null)}
                className="p-1.5 text-slate-400 hover:text-slate-800 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-slate-900 flex items-center justify-center p-3 min-h-[260px] max-h-[58vh] overflow-hidden relative">
              {activeLightboxPhoto ? (
                <img
                  src={activeLightboxPhoto}
                  alt={`Foto Menu Hari Ke-${activeLightboxRow.hariKe}`}
                  className="max-h-[54vh] max-w-full object-contain rounded"
                />
              ) : (
                <div className="text-slate-400 text-xs">Foto belum diunggah</div>
              )}

              {lightboxTarget.hariKe > 1 && (
                <button
                  type="button"
                  onClick={() =>
                    setLightboxTarget((prev) =>
                      prev && prev.hariKe > 1 ? { ...prev, hariKe: prev.hariKe - 1 } : prev
                    )
                  }
                  className="absolute left-3 top-1/2 -translate-y-1/2 p-2 rounded-full bg-white/15 hover:bg-white/30 text-white cursor-pointer"
                  title="Hari Sebelumnya"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
              )}
              {lightboxTarget.hariKe < activeLightboxWs.totalDays && (
                <button
                  type="button"
                  onClick={() =>
                    setLightboxTarget((prev) =>
                      prev && prev.hariKe < activeLightboxWs.totalDays
                        ? { ...prev, hariKe: prev.hariKe + 1 }
                        : prev
                    )
                  }
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-2 rounded-full bg-white/15 hover:bg-white/30 text-white cursor-pointer"
                  title="Hari Berikutnya"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              )}
            </div>

            <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
              {(() => {
                const lightboxDayLocked = isDayLocked(activeLightboxRow.hariKe);
                return (
                  <>
                    <div className="flex flex-wrap items-center gap-2">
                      <label
                        className={`px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs font-bold inline-flex items-center gap-1.5 ${
                          lightboxDayLocked ? "pointer-events-none opacity-50 cursor-not-allowed" : "cursor-pointer"
                        }`}
                      >
                        <Camera className="w-3.5 h-3.5" />
                        <span>Ganti Kamera</span>
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          disabled={lightboxDayLocked}
                          onChange={(e) =>
                            handlePhotoInputChange(
                              activeLightboxWs.photoGroupKey,
                              activeLightboxRow.hariKe,
                              e
                            )
                          }
                          className="hidden"
                        />
                      </label>
                      <label
                        className={`px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-xs font-bold inline-flex items-center gap-1.5 ${
                          lightboxDayLocked ? "pointer-events-none opacity-50 cursor-not-allowed" : "cursor-pointer"
                        }`}
                      >
                        <ImageIcon className="w-3.5 h-3.5" />
                        <span>Ganti Galeri</span>
                        <input
                          type="file"
                          accept="image/*"
                          disabled={lightboxDayLocked}
                          onChange={(e) =>
                            handlePhotoInputChange(
                              activeLightboxWs.photoGroupKey,
                              activeLightboxRow.hariKe,
                              e
                            )
                          }
                          className="hidden"
                        />
                      </label>
                      {activeLightboxPhoto && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              void handleRotateDayPhoto(
                                activeLightboxWs.photoGroupKey,
                                activeLightboxRow.hariKe
                              )
                            }
                            disabled={lightboxDayLocked}
                            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <RotateCw className="w-3.5 h-3.5" />
                            Putar 90°
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void handleDeletePhoto(
                                activeLightboxWs.photoGroupKey,
                                activeLightboxRow.hariKe
                              )
                            }
                            disabled={lightboxDayLocked}
                            className="px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Hapus
                          </button>
                        </>
                      )}
                    </div>

                    {activeLightboxPhoto && (
                      activeLightboxMeta?.posted ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700">
                          <CheckCircle2 className="w-4 h-4" />
                          Sudah Diposting ({formatShortTimestamp(activeLightboxMeta.postedAt)})
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            void handlePostDayPhoto(
                              activeLightboxWs.photoGroupKey,
                              activeLightboxRow.hariKe
                            )
                          }
                          disabled={lightboxDayLocked}
                          className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
                          Posting Foto Ini
                        </button>
                      )
                    )}
                  </>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      <WeeklyFoodGalleryModal
        isOpen={isWeeklyGalleryOpen}
        title={activeWs.displayCategoryTitle}
        items={activeWs.baseDailyRows.map((row): WeeklyGalleryItem => {
          const meta = getPostMetaForWsDay(activeWs.photoGroupKey, row.hariKe);
          return {
            hariKe: row.hariKe,
            dateStr: row.dateStr,
            label: row.formattedDate,
            menuTitle: meta?.caption || row.autoNamaMenu || "",
            photoSrc: getPhotoForWsDay(activeWs.photoGroupKey, row.hariKe),
            posted: Boolean(meta?.posted),
          };
        })}
        syncState={syncState}
        onClose={() => setIsWeeklyGalleryOpen(false)}
        onRetrySync={() => void handleRetrySyncAllPhotos()}
        onUploadFile={(hariKe, file) => {
          if (!guardDayUnlocked(hariKe)) return;
          void processSinglePhotoFile(activeWs.photoGroupKey, hariKe, file);
        }}
        onOpenCrop={(hariKe, photoSrc) => {
          if (!guardDayUnlocked(hariKe)) return;
          setCropPhotoTarget({
            wsPhotoGroupKey: activeWs.photoGroupKey,
            hariKe,
            photoSrc,
          });
        }}
        onRotate={(hariKe) => {
          void handleRotateDayPhoto(activeWs.photoGroupKey, hariKe);
        }}
        onPreview={(hariKe) => {
          setIsWeeklyGalleryOpen(false);
          setLightboxTarget({ wsId: activeWs.config.id, hariKe });
        }}
      />

      <ImageCropModal
        isOpen={Boolean(cropPhotoTarget)}
        imageSrc={cropPhotoTarget?.photoSrc || ""}
        title={cropPhotoTarget ? `Potong Foto Makanan — Hari Ke-${cropPhotoTarget.hariKe}` : "Potong Foto"}
        mode="photo"
        onClose={() => setCropPhotoTarget(null)}
        onSave={(croppedDataUrl) => {
          if (!cropPhotoTarget) return;
          const { wsPhotoGroupKey, hariKe } = cropPhotoTarget;
          const { key } = resolveStorageKeyForDay(wsPhotoGroupKey, hariKe);
          const nextPhotos = { ...photoMapRef.current, [key]: croppedDataUrl };
          setPhotoMap(nextPhotos);
          void persistPhotos(nextPhotos, true, [key]).then((res) => {
            showNotice(
              res.cloudOk ? "success" : "info",
              res.cloudOk
                ? `Foto Hari Ke-${hariKe} berhasil dipotong & disinkronkan.`
                : `Foto Hari Ke-${hariKe} berhasil dipotong & tersimpan di perangkat.`
            );
          });
        }}
      />

    </div>
  );
}
