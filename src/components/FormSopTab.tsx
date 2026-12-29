/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from "react";
import { NOTIF_MESSAGES } from "../lib/notifications";
import {
  ClipboardCheck,
  TestTube2,
  ThermometerSnowflake,
  Download,
  Plus,
  Trash2,
  RotateCcw,
  Users,
  Check,
  Calendar,
  X,
  Archive,
  ArrowRight,
  CheckCircle2,
  Layers,
  Lock,
  Unlock,
  AlertTriangle,
  Flame,
  Utensils,
  Shuffle,
  Scale,
  Thermometer,
  ShieldCheck,
  BookOpen,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  Save,
} from "lucide-react";
import * as XLSX from "xlsx";
import {
  DEFAULT_UNIFIED_KOP_CONFIG,
  FoodCostDay,
  HariPM,
  KelompokSasaranPM,
  MasterMenu,
  MasterMenuPlan,
  MasterMenuScheduleConfig,
  SPPGProfile,
  SavedDocArchive,
  SavedDocArchiveWorksheet,
  SopDataState,
  SopOrganoleptikDayRecord,
  SopOrganoleptikDishRow,
  SopPemorsianDayRecord,
  SopPemorsianRow,
  SopPendinginanDayRecord,
  SopPendinginanRow,
  SopPenyimpananRowRecord,
  SopSampelKloterItem,
  SopSampelOfficerTeam,
  SopSampelRowRecord,
  SopSubTabId,
  SopSuhuDateRecord,
  SopSuhuDishRow,
  TKPIItem,
  TtdSignerKey,
  UnifiedKopConfig,
  WorksheetChoiceItem,
} from "../types";
import { createTkpiMap } from "../utils/calc";
import {
  buildAutoPemorsianRowsHelper,
  buildAutoPendinginanRowsHelper,
  computePemorsianKeterangan,
  computePemorsianRataRata,
  computePendinginanCategoryStageQtyMap,
  generateCoolingStageMetrics,
  getNextPendinginanStageCode,
  getNextStageForPendinginanCategory,
  getPendinginanDishSlotIdx,
  hashSopSeed,
  isFruitItemName,
  lookupPendinginanCategoryStageQty,
  normalizePendinginanCategoryKey,
  parseNumericSample,
  parsePendinginanStageIdx,
  PENDINGINAN_DEFAULT_CATEGORIES,
  PENDINGINAN_JENIS_OPTIONS,
  PENDINGINAN_SOP_REFERENCE_ITEMS,
  PENDINGINAN_STAGE_OPTIONS,
  resolvePendinginanDishByCategory,
  resolvePlanDayGramasiFromFoodCost,
} from "../utils/sopAutoHelpers";
import {
  composeMenuName,
  ensureMasterMenuPlans,
  findCurrentPlanningDay,
  formatIndonesianDate,
  getActiveScheduleBounds,
  getInputtedCategoriesFromPM,
  getPlanSasaranIdsForDate,
  hasMenuItemContent,
  isAlergiSasaranId,
  isDateLockedInList,
  isWorkDay,
  parseLocalDate,
  resolveEffectivePmSasaranList,
  resolveSasaranPmFromTable2,
  stripAlergiPrefix,
  TIGAB_SASARAN_IDS,
  toYyyyMmDd,
  validateMonthAgainstActivePeriod,
} from "../utils/menuSchedule";
import { KopSuratRenderHeader, LogoCrop } from "./KopSuratConfigSection";
import AutoSignatureBlock, {
  getSignerByKey,
  IdSppgFooterStrip,
  resolveSignatureConfig,
  resolveTtdDimensions,
  SignatureImagePreview,
} from "./AutoSignatureBlock";
import UniformWorkingDayPanel from "./UniformWorkingDayPanel";
import WordDownloadControl, {
  WordOrientation,
  WordPaperSize,
} from "./WordDownloadControl";
import { FormSopWordSheet, generateFormSopDocxBlob } from "../lib/wordExport";
import SaveLockStatusBar, { WorkspaceSaveSyncProps } from "./SaveLockStatusBar";

type SopSubTabType = SopSubTabId;

interface SopSelectableTarget extends MasterMenuPlan {
  _pmCategoryId?: string;
  _pmCountOnActiveDate: number;
  _sourcePlanId: string;
  _sourcePlanTitle: string;
  _isExplicitlyMapped: boolean;
  _activeDayMenuName: string;
}

interface FormSopTabProps {
  profile: SPPGProfile;
  masterMenu: MasterMenu;
  foodCostDays: FoodCostDay[];
  tkpiList?: TKPIItem[];
  harianPM?: HariPM[];
  harianPmByDate?: Record<string, HariPM>;
  sopData: SopDataState;
  setSopData: React.Dispatch<React.SetStateAction<SopDataState>>;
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
  setPaperSize?: (val: "A4" | "F4") => void;
  onSaveToArchive?: (archive: SavedDocArchive) => void;
  onGoToArsip?: () => void;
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
  saveSync?: WorkspaceSaveSyncProps;
}

const INDONESIAN_MONTHS = [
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

const ROMAN_MONTHS = [
  "I",
  "II",
  "III",
  "IV",
  "V",
  "VI",
  "VII",
  "VIII",
  "IX",
  "X",
  "XI",
  "XII",
];

const DEFAULT_OFFICER_TEAMS: SopSampelOfficerTeam[] = [
  {
    id: "team_1",
    label: "Tim Pengantaran 1",
    members: ["Petugas 1", "Petugas 2", "Petugas 3"],
  },
  {
    id: "team_2",
    label: "Tim Pengantaran 2",
    members: ["Petugas A", "Petugas B", "Petugas C"],
  },
];

const VALID_SOP_TABS: SopSubTabType[] = [
  "organoleptik",
  "pemorsian",
  "sampel",
  "penyimpanan",
  "suhu_masak",
  "pendinginan",
  "suhu_ompreng",
];

const SOP_TAB_LABELS: Record<SopSubTabType, string> = {
  organoleptik: "Uji Organoleptik (Lamp. 3)",
  pemorsian: "Checklist Pemorsian (Lamp. 2)",
  sampel: "Pengambilan Sampel (Lamp. 2)",
  penyimpanan: "Penyimpanan Sampel (Chiller)",
  suhu_masak: "Suhu Makanan Masak",
  pendinginan: "Suhu & Pendinginan Makanan",
  suhu_ompreng: "Suhu Masuk Ompreng",
};

function formatShortDateId(dateStr: string): string {
  const dt = parseLocalDate(dateStr);
  if (!dt) return dateStr;
  const dd = String(dt.getDate()).padStart(2, "0");
  const mm = String(dt.getMonth() + 1).padStart(2, "0");
  const yyyy = dt.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function formatCompactTabDate(dateStr: string): string {
  const dt = parseLocalDate(dateStr);
  if (!dt) return dateStr;
  const days = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];
  const months = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  return `${days[dt.getDay()]}, ${String(dt.getDate()).padStart(2, "0")} ${months[dt.getMonth()]}`;
}

function addDaysToYyyyMmDd(dateStr: string, daysToAdd: number): string {
  const dt = parseLocalDate(dateStr);
  if (!dt) return dateStr;
  const next = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + daysToAdd);
  return toYyyyMmDd(next);
}

function buildMonthWorkDates(ym: string, workDaysPerWeek: 5 | 6 | 7): string[] {
  const match = /^(\d{4})-(\d{2})$/.exec((ym || "").trim());
  if (!match) return [];
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const lastDay = new Date(year, monthIdx + 1, 0).getDate();
  const out: string[] = [];
  for (let d = 1; d <= lastDay; d++) {
    const dt = new Date(year, monthIdx, d);
    if (isWorkDay(dt, workDaysPerWeek)) {
      out.push(toYyyyMmDd(dt));
    }
  }
  return out;
}

function formatTeamMembers(members: string[]): string {
  return members
    .map((m) => m.trim())
    .filter(Boolean)
    .map((m, idx) => `${idx + 1}. ${m}`)
    .join("\n");
}

function generateSampleCode(dateStr: string, menuName: string): string {
  const dt = parseLocalDate(dateStr);
  const codeDate = dt
    ? `${String(dt.getDate()).padStart(2, "0")}${String(dt.getMonth() + 1).padStart(2, "0")}${String(dt.getFullYear()).slice(-2)}`
    : dateStr;
  return menuName ? `SM-${codeDate} · ${menuName}` : `SM-${codeDate}`;
}

function scopedSopKey(planId: string, dateStr: string): string {
  return `${planId}__${dateStr}`;
}

function generateNormalTemperatureTenth(
  kind: "suhu_masak" | "suhu_ompreng",
  planId: string,
  dateStr: string,
  dishIdx: number,
  dishName: string,
  nonce = 0
): number {
  const decSeed = hashSopSeed(
    `dec|${kind}|${planId}|${dateStr}|${dishIdx}|${(dishName || "").trim().toLowerCase()}|${nonce}`
  );
  return 1 + (decSeed % 9); // .1 .. .9 so decimal comma always appears visibly
}

function generateNormalFoodTemperature(
  kind: "suhu_masak" | "suhu_ompreng",
  planId: string,
  dateStr: string,
  dishIdx: number,
  dishName: string,
  nonce = 0
): string {
  const clean = (dishName || "").trim();
  if (!clean) return "";
  if (isFruitItemName(clean)) return "";

  const lower = clean.toLowerCase();
  const isColdDrinkOrDessert =
    /\b(susu|uht|yoghurt|yogurt|yakult|jus|puding|agar-agar|jelly)\b/i.test(lower) &&
    !/\b(goreng|rebus|kukus|panggang|bakar|tumis|kolak|setup|sup|sop|soto|bubur|santan)\b/i.test(
      lower
    );

  const seed = hashSopSeed(`${kind}|${planId}|${dateStr}|${dishIdx}|${lower}|${nonce}`);
  const tenth = generateNormalTemperatureTenth(kind, planId, dateStr, dishIdx, clean, nonce);

  if (isColdDrinkOrDessert) {
    const min = kind === "suhu_masak" ? 23 : 21;
    const max = kind === "suhu_masak" ? 27 : 25;
    const whole = min + (seed % (max - min + 1));
    return `${whole},${tenth}`;
  }

  // Temperature reference:
  // - suhu_masak (matang): 70 °C – 85 °C (70,1 – 84,9 °C)
  // - suhu_ompreng (masuk ompreng): < 60 °C (49,1 – 59,8 °C)
  const isSoupOrBroth = /\b(sup|sop|soto|sayur|bening|kuah|lodeh|asem|asam|bakso|bubur)\b/i.test(
    lower
  );
  const isProteinFriedOrRoasted =
    /\b(ayam|ikan|telur|telor|daging|rendang|semur|goreng|bakar|panggang|tempe|tahu|bacem|pepes|nugget|rolade|perkedel|katsu|karage|teriyaki|bbq|balado)\b/i.test(
      lower
    );
  const isStaple = /\b(nasi|beras|kentang|mie|bihun|kwetiau|lontong|ketupat|jagung|ubi)\b/i.test(
    lower
  );

  let min = kind === "suhu_masak" ? 70 : 49;
  let max = kind === "suhu_masak" ? 84 : 59;
  if (isSoupOrBroth) {
    min = kind === "suhu_masak" ? 75 : 53;
    max = kind === "suhu_masak" ? 84 : 59;
  } else if (isProteinFriedOrRoasted) {
    min = kind === "suhu_masak" ? 72 : 51;
    max = kind === "suhu_masak" ? 83 : 58;
  } else if (isStaple) {
    min = kind === "suhu_masak" ? 70 : 50;
    max = kind === "suhu_masak" ? 79 : 57;
  }

  const whole = min + (seed % (max - min + 1));
  return `${whole},${tenth}`;
}

function parseTimeToMinutes(raw: string): number | null {
  const match = /^(\d{1,2})[:.](\d{2})$/.exec((raw || "").trim());
  if (!match) return null;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (!Number.isInteger(hh) || !Number.isInteger(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return null;
  }
  return hh * 60 + mm;
}

function computeRestingDurationMenit(mulai: string, selesai: string): string {
  const a = parseTimeToMinutes(mulai);
  const b = parseTimeToMinutes(selesai);
  if (a === null || b === null) return "";
  const diff = b >= a ? b - a : b + 1440 - a;
  return String(diff);
}

export default function FormSopTab({
  profile,
  masterMenu,
  foodCostDays,
  tkpiList = [],
  harianPM,
  harianPmByDate,
  sopData,
  setSopData,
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
  setPaperSize,
  onSaveToArchive,
  onGoToArsip,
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
  saveSync,
}: FormSopTabProps) {
  const [selectedDate, setSelectedDate] = useState<string>("");
  const [organoPrintAll, setOrganoPrintAll] = useState<boolean>(false);
  const [weekFilter, setWeekFilter] = useState<string>("all");
  const [showTeamEditor, setShowTeamEditor] = useState<boolean>(false);
  const [confirmResetModal, setConfirmResetModal] = useState<boolean>(false);
  const [confirmSaveSopModal, setConfirmSaveSopModal] = useState<"category" | "archive" | null>(null);
  const [savedArchiveNotice, setSavedArchiveNotice] = useState<string | null>(null);
  const [lockNotice, setLockNotice] = useState<string | null>(null);
  const [sopDateError, setSopDateError] = useState<string | null>(null);
  const [sopSaveError, setSopSaveError] = useState<string | null>(null);
  const [pendinginanBuilderTahap, setPendinginanBuilderTahap] = useState<string>("AUTO");
  const [pendinginanBuilderJenis, setPendinginanBuilderJenis] = useState<string>("ALL");
  const [showSopSettings, setShowSopSettings] = useState<boolean>(false);
  const [draftCategoryIds, setDraftCategoryIds] = useState<string[] | null>(null);
  const [draftPaketIds, setDraftPaketIds] = useState<string[] | null>(null);
  const [savedCategoryNotice, setSavedCategoryNotice] = useState<string | null>(null);

  const normalizedMenu = useMemo(
    () => ensureMasterMenuPlans(masterMenu, profile?.periodeDates),
    [masterMenu, profile?.periodeDates]
  );
  const rawPlans = normalizedMenu.plans || [];
  const sasaranSelectionMode: "kategori_pm" | "paket_menu" =
    sopData.sasaranSelectionMode === "paket_menu" ? "paket_menu" : "kategori_pm";

  const effectivePeriodDates = useMemo(() => {
    if (globalPlannedDates && globalPlannedDates.length > 0) return globalPlannedDates;
    const cleanProfile = (profile.periodeDates || []).map((d) => (d || "").trim()).filter(Boolean);
    if (cleanProfile.length > 0) return cleanProfile;
    const cleanSched = (normalizedMenu.scheduleConfig?.periodeDates || [])
      .map((d) => (d || "").trim())
      .filter(Boolean);
    return cleanSched;
  }, [globalPlannedDates, profile.periodeDates, normalizedMenu.scheduleConfig?.periodeDates]);

  const effectiveScheduleConfig = useMemo(
    () => globalScheduleConfig || normalizedMenu.scheduleConfig,
    [globalScheduleConfig, normalizedMenu.scheduleConfig]
  );

  const activePeriodBounds = useMemo(
    () => getActiveScheduleBounds(effectivePeriodDates, effectiveScheduleConfig),
    [effectivePeriodDates, effectiveScheduleConfig]
  );

  useEffect(() => {
    setSopDateError(null);
  }, [activePeriodBounds.minDate, activePeriodBounds.maxDate]);

  const defaultMonth = useMemo(() => {
    if (
      sopData.activeMonth &&
      /^\d{4}-\d{2}$/.test(sopData.activeMonth) &&
      sopData.activeMonth >= activePeriodBounds.minMonth &&
      sopData.activeMonth <= activePeriodBounds.maxMonth
    ) {
      return sopData.activeMonth;
    }
    if (
      effectiveScheduleConfig?.calendarMonth &&
      /^\d{4}-\d{2}$/.test(effectiveScheduleConfig.calendarMonth)
    ) {
      return effectiveScheduleConfig.calendarMonth;
    }
    if (activePeriodBounds.minMonth) {
      return activePeriodBounds.minMonth;
    }
    if (profile.periodeDates?.[0] && /^\d{4}-\d{2}/.test(profile.periodeDates[0])) {
      return profile.periodeDates[0].slice(0, 7);
    }
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  }, [
    sopData.activeMonth,
    activePeriodBounds.minMonth,
    activePeriodBounds.maxMonth,
    effectiveScheduleConfig?.calendarMonth,
    profile.periodeDates,
  ]);

  const selectedSubTabs = useMemo<SopSubTabType[]>(() => {
    const raw = (sopData.selectedSubTabs || []).filter((t): t is SopSubTabType =>
      VALID_SOP_TABS.includes(t as SopSubTabType)
    );
    if (raw.length > 0) return Array.from(new Set(raw));
    const single = sopData.activeSubTab;
    return [VALID_SOP_TABS.includes(single as SopSubTabType) ? (single as SopSubTabType) : "organoleptik"];
  }, [sopData.selectedSubTabs, sopData.activeSubTab]);

  const activeSubTab = selectedSubTabs[0];

  const dateMode = sopData.dateMode || "bulan_aktif";
  const workDaysPerWeek: 5 | 6 | 7 =
    sopData.workDaysPerWeek || normalizedMenu.scheduleConfig?.workDaysPerWeek || 5;
  const showKop = (sopData.showKop ?? true) && kopConfig?.linkedDocs?.sop !== false;
  const showDigitalTtd = sopData.showDigitalTtd ?? true;
  const organoSigMode = sopData.organoleptikSignatureMode || "petugas";
  const rawPenyimpananSigMode = sopData.penyimpananSignatureMode;
  const penyimpananSigMode: "verifikasi_gambar1" | "kotak_tabel" | "ttd_profil" =
    rawPenyimpananSigMode === "ttd_profil"
      ? "ttd_profil"
      : rawPenyimpananSigMode === "kotak_tabel"
        ? "kotak_tabel"
        : "verifikasi_gambar1";
  const penyimpananVerifikatorRole: TtdSignerKey =
    sopData.penyimpananVerifikatorRole || "ahliGizi";
  const penyimpananVerifikatorPrefix =
    sopData.penyimpananVerifikatorPrefix ?? "Disusun oleh,";
  const retentionDays = sopData.penyimpananRetentionDays ?? 2;
  const defaultJumlahSampel = sopData.penyimpananDefaultJumlah ?? "1 Porsi";
  const defaultJamMasuk = sopData.penyimpananDefaultJamMasuk ?? "07:30";
  const defaultJamKeluar = sopData.penyimpananDefaultJamKeluar ?? "07:30";
  const officerTeams =
    sopData.sampelTeams && sopData.sampelTeams.length > 0
      ? sopData.sampelTeams
      : DEFAULT_OFFICER_TEAMS;

  const ttdConfig = resolveSignatureConfig(profile);
  const ahliGiziTtdDims = resolveTtdDimensions(ttdConfig, "ahliGizi");
  const chefTtdDims = resolveTtdDimensions(ttdConfig, "chef");
  const kepalaTtdDims = resolveTtdDimensions(ttdConfig, "kepala");
  const verifikatorSigner = getSignerByKey(profile, penyimpananVerifikatorRole);
  const suhuSigMode: "pengawas_gizi" | "ttd_profil" =
    sopData.suhuSignatureMode === "ttd_profil" ? "ttd_profil" : "pengawas_gizi";
  const suhuVerifikatorRole: TtdSignerKey = sopData.suhuVerifikatorRole || "ahliGizi";
  const suhuVerifikatorSigner = getSignerByKey(profile, suhuVerifikatorRole);
  const pemorsianSigMode: "pengawas_gizi" | "ttd_profil" =
    sopData.pemorsianSignatureMode === "ttd_profil" ? "ttd_profil" : "pengawas_gizi";
  const pendinginanSigMode: "tabel_3_kolom" | "ttd_profil" =
    sopData.pendinginanSignatureMode === "ttd_profil" ? "ttd_profil" : "tabel_3_kolom";
  const suhuSeedNonce = sopData.suhuRandomSeedNonce ?? 0;

  const VIEW_ONLY_SOP_KEYS = new Set<keyof SopDataState>([
    "selectedSubTabs",
    "activeSubTab",
    "selectedPlanIds",
    "selectedPlanId",
    "sasaranSelectionMode",
    "selectedCategoryIds",
  ]);

  const guardSopUnlocked = () => {
    if (!isLocked) return true;
    setLockNotice(
      `Tanggal Hari ${selectedDayNumber} pada Form SOP sedang terkunci. Klik "Terkunci (H-${selectedDayNumber}) · Buka Kunci" atau pilih tanggal lain.`
    );
    return false;
  };

  const updateSop = (patch: Partial<SopDataState>) => {
    const patchKeys = Object.keys(patch) as Array<keyof SopDataState>;
    const hasMutatingKey = patchKeys.some((k) => !VIEW_ONLY_SOP_KEYS.has(k));
    if (hasMutatingKey && !guardSopUnlocked()) return;
    setSopData((prev) => ({ ...prev, ...patch }));
  };

  const toggleSubTab = (tab: SopSubTabType) => {
    const exists = selectedSubTabs.includes(tab);
    let next: SopSubTabType[];
    if (exists) {
      if (selectedSubTabs.length <= 1) return;
      next = selectedSubTabs.filter((t) => t !== tab);
    } else {
      next = VALID_SOP_TABS.filter((t) => t === tab || selectedSubTabs.includes(t));
    }
    updateSop({
      selectedSubTabs: next,
      activeSubTab: next[0],
    });
  };

  const selectAllSubTabs = () => {
    updateSop({
      selectedSubTabs: [...VALID_SOP_TABS],
      activeSubTab: "organoleptik",
    });
  };

  const selectSingleSubTab = (tab: SopSubTabType) => {
    updateSop({
      selectedSubTabs: [tab],
      activeSubTab: tab,
    });
  };

  const setSasaranMode = (mode: "kategori_pm" | "paket_menu") => {
    setSavedCategoryNotice(null);
    updateSop({ sasaranSelectionMode: mode });
  };

  // Parse activeMonth year & Indonesian month label
  const { activeYear, activeMonthName, activeMonthRoman } = useMemo(() => {
    const match = /^(\d{4})-(\d{2})$/.exec(defaultMonth);
    const y = match ? match[1] : profile.tahunAnggaran || String(new Date().getFullYear());
    const idx = match ? Math.max(0, Math.min(11, Number(match[2]) - 1)) : new Date().getMonth();
    return {
      activeYear: y,
      activeMonthIndex: idx,
      activeMonthName: INDONESIAN_MONTHS[idx],
      activeMonthRoman: ROMAN_MONTHS[idx],
    };
  }, [defaultMonth, profile.tahunAnggaran]);

  // Scheduled cycle dates from centralized Profil SPPG / Master Menu
  const cycleDates = useMemo(() => {
    const cleanProfileDates = (profile.periodeDates || [])
      .map((d) => (d || "").trim())
      .filter(Boolean);
    if (cleanProfileDates.length > 0) return cleanProfileDates;
    const cleanScheduleDates = (normalizedMenu.scheduleConfig?.periodeDates || [])
      .map((d) => (d || "").trim())
      .filter(Boolean);
    if (cleanScheduleDates.length > 0) return cleanScheduleDates;
    return buildMonthWorkDates(defaultMonth, workDaysPerWeek);
  }, [profile.periodeDates, normalizedMenu.scheduleConfig?.periodeDates, defaultMonth, workDaysPerWeek]);

  // Final list of active dates depending on dateMode (constrained to Global Schedule Control Bar period & excluding holidays)
  const activeDates = useMemo(() => {
    const holidaySet = new Set(effectiveScheduleConfig?.holidayDates || []);
    if (dateMode === "siklus") {
      return cycleDates.filter((d) => !holidaySet.has(d));
    }
    const monthDates = buildMonthWorkDates(defaultMonth, workDaysPerWeek).filter(
      (d) =>
        d >= activePeriodBounds.minDate &&
        d <= activePeriodBounds.maxDate &&
        !holidaySet.has(d)
    );
    return monthDates.length > 0 ? monthDates : cycleDates.filter((d) => !holidaySet.has(d));
  }, [
    dateMode,
    defaultMonth,
    workDaysPerWeek,
    cycleDates,
    activePeriodBounds.minDate,
    activePeriodBounds.maxDate,
    effectiveScheduleConfig?.holidayDates,
  ]);

  const selectedDateRef = React.useRef<string>(selectedDate);
  selectedDateRef.current = selectedDate;
  const prevSopDatesKeyRef = React.useRef<string>("");
  const prevSopTodayRef = React.useRef<string | undefined>(todayIso);
  const activeDatesKey = activeDates.join("|");
  useEffect(() => {
    if (activeDates.length === 0) return;
    const sigChanged = prevSopDatesKeyRef.current !== activeDatesKey;
    const todayChanged = prevSopTodayRef.current !== todayIso;
    if (
      !sigChanged &&
      !todayChanged &&
      selectedDateRef.current &&
      activeDates.includes(selectedDateRef.current)
    ) {
      return;
    }
    prevSopDatesKeyRef.current = activeDatesKey;
    prevSopTodayRef.current = todayIso;
    if (selectedDateRef.current && activeDates.includes(selectedDateRef.current)) {
      return;
    }
    const targetDay = findCurrentPlanningDay(activeDates, todayIso);
    const targetDate = activeDates[targetDay - 1] || activeDates[0];
    if (targetDate) {
      setSelectedDate(targetDate);
    }
  }, [activeDatesKey, todayIso]);

  // Active selected date for single-day Organoleptik view
  const effectiveOrganoDate = useMemo(() => {
    if (selectedDate && activeDates.includes(selectedDate)) return selectedDate;
    const fallbackDay = findCurrentPlanningDay(activeDates, todayIso);
    return activeDates[fallbackDay - 1] || activeDates[0] || toYyyyMmDd(new Date());
  }, [selectedDate, activeDates, todayIso]);

  const selectedDayNumber = useMemo(() => {
    const idx = activeDates.indexOf(effectiveOrganoDate);
    return idx >= 0 ? idx + 1 : findCurrentPlanningDay(activeDates, todayIso);
  }, [activeDates, effectiveOrganoDate, todayIso]);

  const hasPositivePmRows = (list: KelompokSasaranPM[] | undefined): boolean =>
    Array.isArray(list) &&
    list.some(
      (s) =>
        (Number(s.porsiKecil) || 0) +
          (Number(s.porsiBesar) || 0) +
          (Number(s.alergiKecil) || 0) +
          (Number(s.alergiBesar) || 0) >
        0
    );

  const getPmSasaranListForDate = React.useCallback(
    (dateStr: string, dayNum: number): { list: KelompokSasaranPM[]; isExactForDate: boolean } => {
      if (dateStr && harianPmByDate?.[dateStr] && hasPositivePmRows(harianPmByDate[dateStr].sasaran)) {
        return { list: harianPmByDate[dateStr].sasaran, isExactForDate: true };
      }
      if (Array.isArray(harianPM) && harianPM.length > 0) {
        if (dateStr) {
          const byDate = harianPM.find((h) => h.tanggal === dateStr);
          if (byDate && hasPositivePmRows(byDate.sasaran)) {
            return { list: byDate.sasaran, isExactForDate: true };
          }
        }
        const byDay = harianPM.find((h) => h.hariKe === dayNum);
        if (byDay && hasPositivePmRows(byDay.sasaran)) {
          return { list: byDay.sasaran, isExactForDate: true };
        }
        return { list: resolveEffectivePmSasaranList(harianPM, dayNum), isExactForDate: false };
      }
      return { list: [], isExactForDate: false };
    },
    [harianPmByDate, harianPM]
  );

  const resolveSourcePlanForCategoryOnDate = React.useCallback(
    (
      catId: string,
      _dateStr: string,
      dayNum: number
    ): { plan: MasterMenuPlan | undefined; isExplicitlyMapped: boolean } => {
      if (rawPlans.length === 0) return { plan: undefined, isExplicitlyMapped: false };
      const planDates =
        effectivePeriodDates.length > 0
          ? effectivePeriodDates
          : normalizedMenu.scheduleConfig?.periodeDates || profile?.periodeDates || [];
      const isAlergi = isAlergiSasaranId(catId);
      const baseCatId = stripAlergiPrefix(catId);

      // 1. Exact match in Master Menu's date-specific sasaranIdsByDate / sasaranIds
      const dateMatched = rawPlans.find((p) => {
        const isAlgPlan = p.dietType === "Alergi";
        const ids = getPlanSasaranIdsForDate(p, planDates, dayNum).map((rawId) =>
          isAlgPlan && !isAlergiSasaranId(rawId) ? `alergi_${rawId}` : rawId
        );
        return ids.includes(catId);
      });
      if (dateMatched) return { plan: dateMatched, isExplicitlyMapped: true };

      // 2. Match in static plan.sasaranIds
      const staticMatched = rawPlans.find((p) => {
        const isAlgPlan = p.dietType === "Alergi";
        const ids = (p.sasaranIds || []).map((rawId) =>
          isAlgPlan && !isAlergiSasaranId(rawId) ? `alergi_${rawId}` : rawId
        );
        return ids.includes(catId);
      });
      if (staticMatched) return { plan: staticMatched, isExplicitlyMapped: true };

      // 3. Smart diet/group fallback
      if (isAlergi) {
        const algPlan = rawPlans.find((p) => p.dietType === "Alergi");
        if (algPlan) return { plan: algPlan, isExplicitlyMapped: false };
      }
      if (baseCatId === "balita_6_11") {
        const mpAsiPlan = rawPlans.find(
          (p) =>
            p.dietType === "MP-ASI" ||
            /mp[\s-]?asi|balita|3b/i.test(p.title || "")
        );
        if (mpAsiPlan) return { plan: mpAsiPlan, isExplicitlyMapped: false };
      }
      if (TIGAB_SASARAN_IDS.includes(baseCatId)) {
        const tigaBPlan = rawPlans.find(
          (p) =>
            /3b|balita|bumil|busui/i.test(p.title || "") ||
            (p.sasaranIds || []).some((sid) => TIGAB_SASARAN_IDS.includes(stripAlergiPrefix(sid)))
        );
        if (tigaBPlan) return { plan: tigaBPlan, isExplicitlyMapped: false };
      }
      const stdPlan = rawPlans.find((p) => p.dietType !== "Alergi") || rawPlans[0];
      return { plan: stdPlan, isExplicitlyMapped: false };
    },
    [rawPlans, effectivePeriodDates, normalizedMenu.scheduleConfig?.periodeDates, profile?.periodeDates]
  );

  const activeDatePmInfo = useMemo(
    () => getPmSasaranListForDate(effectiveOrganoDate, selectedDayNumber),
    [getPmSasaranListForDate, effectiveOrganoDate, selectedDayNumber]
  );

  const activeDatePmCategories = useMemo(
    () => getInputtedCategoriesFromPM(activeDatePmInfo.list),
    [activeDatePmInfo.list]
  );

  const activeDatePmCategoryIds = useMemo(
    () => new Set(activeDatePmCategories.map((c) => c.id)),
    [activeDatePmCategories]
  );

  const resolveActiveDayMenuPreview = React.useCallback(
    (sourcePlan: MasterMenuPlan | undefined, catId?: string): string => {
      const exactCycleIdx = cycleDates.indexOf(effectiveOrganoDate);
      const activeIdx = activeDates.indexOf(effectiveOrganoDate);
      const dayIdx = exactCycleIdx >= 0 ? exactCycleIdx : activeIdx >= 0 ? activeIdx : Math.max(0, selectedDayNumber - 1);
      if (sourcePlan) {
        const planDays = sourcePlan.days || [];
        const dateSpecificItem = sourcePlan.daysByDate?.[effectiveOrganoDate];
        const fallbackDays =
          sourcePlan.id === (normalizedMenu.plans?.[0]?.id || rawPlans[0]?.id)
            ? normalizedMenu.usiaSekolah || []
            : [];
        const menuItem = hasMenuItemContent(dateSpecificItem)
          ? dateSpecificItem
          : planDays.length > 0
          ? planDays[dayIdx % planDays.length]
          : fallbackDays.length > 0
          ? fallbackDays[dayIdx % fallbackDays.length]
          : undefined;
        const name = menuItem ? composeMenuName(menuItem).trim() : "";
        if (name) return name;
      }
      // Fallback to FoodCostDay customMenuName / namaMenu if Master Menu is blank
      const dateFcPool = foodCostDays.filter((fc) => fc.tanggal && fc.tanggal === effectiveOrganoDate);
      const dayFcPool = foodCostDays.filter((fc) => fc.hariKe === selectedDayNumber);
      const fcPool = dateFcPool.length > 0 ? dateFcPool : dayFcPool;
      if (catId) {
        const cleanCatId = stripAlergiPrefix(catId);
        for (const fc of fcPool) {
          if (fc.activeMode === "kategori" && Array.isArray(fc.categoryEntries)) {
            const matchEntry = fc.categoryEntries.find((ce) =>
              (ce.sasaranIds || []).some((id) => id === catId || stripAlergiPrefix(id) === cleanCatId)
            );
            if (matchEntry?.customMenuName?.trim()) return matchEntry.customMenuName.trim();
          }
        }
      }
      const fcMatch =
        (sourcePlan ? fcPool.find((fc) => fc.masterMenuPlanId === sourcePlan.id) : undefined) ||
        fcPool.find((fc) => fc.namaMenu?.trim());
      return fcMatch?.namaMenu?.trim() || "";
    },
    [
      cycleDates,
      activeDates,
      effectiveOrganoDate,
      selectedDayNumber,
      normalizedMenu.plans,
      normalizedMenu.usiaSekolah,
      rawPlans,
      foodCostDays,
    ]
  );

  const plans = useMemo<SopSelectableTarget[]>(() => {
    const planDates =
      effectivePeriodDates.length > 0
        ? effectivePeriodDates
        : normalizedMenu.scheduleConfig?.periodeDates || profile?.periodeDates || [];

    if (sasaranSelectionMode === "kategori_pm") {
      return activeDatePmCategories.map((cat) => {
        const { plan: sourcePlan, isExplicitlyMapped } = resolveSourcePlanForCategoryOnDate(
          cat.id,
          effectiveOrganoDate,
          selectedDayNumber
        );
        const pmCount = resolveSasaranPmFromTable2(activeDatePmInfo.list, cat.id);
        const cleanTitle = cat.isAlergi
          ? cat.label.replace(/^Alergi\s*·\s*/i, "").trim()
          : cat.label;
        return {
          id: `pmcat__${cat.id}`,
          title: cleanTitle,
          dietType: cat.isAlergi ? "Alergi" : sourcePlan?.dietType || "Standar",
          sasaranIds: [cat.id],
          sasaranIdsByDate: sourcePlan?.sasaranIdsByDate,
          days: sourcePlan?.days || [],
          daysByDate: sourcePlan?.daysByDate,
          _pmCategoryId: cat.id,
          _pmCountOnActiveDate: pmCount,
          _sourcePlanId: sourcePlan?.id || "",
          _sourcePlanTitle: sourcePlan?.title || "Default Menu",
          _isExplicitlyMapped: isExplicitlyMapped,
          _activeDayMenuName: resolveActiveDayMenuPreview(sourcePlan, cat.id),
        };
      });
    }

    // "paket_menu" mode: dynamically filtered using active date's PM categories
    const filteredRaw =
      !Array.isArray(harianPM) && (!harianPmByDate || Object.keys(harianPmByDate).length === 0)
        ? rawPlans
        : activeDatePmCategoryIds.size === 0
        ? []
        : rawPlans.filter((p) => {
            const isAlergiPlan = p.dietType === "Alergi";
            const ids = getPlanSasaranIdsForDate(p, planDates, selectedDayNumber);
            return ids.some((rawId) => {
              const canonical = isAlergiPlan && !isAlergiSasaranId(rawId) ? `alergi_${rawId}` : rawId;
              return activeDatePmCategoryIds.has(canonical);
            });
          });

    return filteredRaw.map((p) => {
      const isAlergiPlan = p.dietType === "Alergi";
      const ids = getPlanSasaranIdsForDate(p, planDates, selectedDayNumber);
      let pmSum = 0;
      const seen = new Set<string>();
      ids.forEach((rawId) => {
        const canonical = isAlergiPlan && !isAlergiSasaranId(rawId) ? `alergi_${rawId}` : rawId;
        if (seen.has(canonical)) return;
        seen.add(canonical);
        pmSum += resolveSasaranPmFromTable2(activeDatePmInfo.list, canonical);
      });
      return {
        ...p,
        _pmCountOnActiveDate: pmSum,
        _sourcePlanId: p.id,
        _sourcePlanTitle: p.title,
        _isExplicitlyMapped: true,
        _activeDayMenuName: resolveActiveDayMenuPreview(p),
      };
    });
  }, [
    sasaranSelectionMode,
    effectivePeriodDates,
    normalizedMenu.scheduleConfig?.periodeDates,
    profile?.periodeDates,
    activeDatePmCategories,
    resolveSourcePlanForCategoryOnDate,
    effectiveOrganoDate,
    selectedDayNumber,
    activeDatePmInfo.list,
    resolveActiveDayMenuPreview,
    harianPM,
    harianPmByDate,
    rawPlans,
    activeDatePmCategoryIds,
  ]);

  const planMap = useMemo(() => {
    const m = new Map<string, SopSelectableTarget>();
    plans.forEach((p) => m.set(p.id, p));
    return m;
  }, [plans]);

  const activePlanId =
    sasaranSelectionMode === "kategori_pm"
      ? plans[0]?.id || ""
      : sopData.selectedPlanId || normalizedMenu.activePlanId || plans[0]?.id || "";

  const selectedPlanIds = useMemo(() => {
    const stored =
      sasaranSelectionMode === "kategori_pm" ? sopData.selectedCategoryIds : sopData.selectedPlanIds;
    const raw = (stored || []).filter((id) => planMap.has(id));
    if (raw.length > 0) return Array.from(new Set(raw));
    if (activePlanId && planMap.has(activePlanId)) return [activePlanId];
    return plans[0] ? [plans[0].id] : [];
  }, [
    sasaranSelectionMode,
    sopData.selectedCategoryIds,
    sopData.selectedPlanIds,
    activePlanId,
    planMap,
    plans,
  ]);

  const selectedPlans = useMemo(
    () => selectedPlanIds.map((id) => planMap.get(id)).filter((p): p is SopSelectableTarget => Boolean(p)),
    [selectedPlanIds, planMap]
  );

  const primaryPlanId = selectedPlans[0]?.id || activePlanId;

  const activeDraftRaw =
    sasaranSelectionMode === "kategori_pm" ? draftCategoryIds : draftPaketIds;

  const setActiveDraftIds = (nextIds: string[] | null) => {
    if (sasaranSelectionMode === "kategori_pm") {
      setDraftCategoryIds(nextIds);
    } else {
      setDraftPaketIds(nextIds);
    }
  };

  const draftSelectedIds = useMemo(() => {
    if (activeDraftRaw === null) return selectedPlanIds;
    const allowed = new Set(activeDraftRaw);
    return plans.map((p) => p.id).filter((id) => allowed.has(id));
  }, [activeDraftRaw, selectedPlanIds, plans]);

  const hasUnsavedCategoryChanges = useMemo(() => {
    if (activeDraftRaw === null) return false;
    if (draftSelectedIds.length !== selectedPlanIds.length) return true;
    return draftSelectedIds.some((id, idx) => id !== selectedPlanIds[idx]);
  }, [activeDraftRaw, draftSelectedIds, selectedPlanIds]);

  const togglePlanSelection = (planId: string) => {
    setSavedCategoryNotice(null);
    const base = draftSelectedIds;
    const exists = base.includes(planId);
    const next = exists
      ? base.filter((id) => id !== planId)
      : plans.map((p) => p.id).filter((id) => id === planId || base.includes(id));
    setActiveDraftIds(next);
  };

  const selectAllPlans = () => {
    const allIds = plans.map((p) => p.id);
    if (allIds.length === 0) return;
    setSavedCategoryNotice(null);
    setActiveDraftIds(allIds);
  };

  const selectSinglePlan = (planId: string) => {
    setSavedCategoryNotice(null);
    setActiveDraftIds([planId]);
  };

  const clearDraftPlanSelection = () => {
    setSavedCategoryNotice(null);
    setActiveDraftIds([]);
  };

  const discardDraftPlanSelection = () => {
    setActiveDraftIds(null);
  };

  const handleSaveCategorySelection = () => {
    const orderedIds = plans
      .map((p) => p.id)
      .filter((id) => draftSelectedIds.includes(id));
    if (orderedIds.length === 0) return;
    setConfirmSaveSopModal("category");
  };

  const executeSaveCategorySelection = async () => {
    setConfirmSaveSopModal(null);
    setSopSaveError(null);
    const orderedIds = plans
      .map((p) => p.id)
      .filter((id) => draftSelectedIds.includes(id));
    if (orderedIds.length === 0) return;

    if (sasaranSelectionMode === "kategori_pm") {
      updateSop({
        sasaranSelectionMode: "kategori_pm",
        selectedCategoryIds: orderedIds,
      });
    } else {
      updateSop({
        sasaranSelectionMode: "paket_menu",
        selectedPlanIds: orderedIds,
        selectedPlanId: orderedIds[0],
      });
    }
    setActiveDraftIds(null);
    try {
      const ok = await saveSync?.onSaveNow?.();
      if (ok === false) {
        setSopSaveError(NOTIF_MESSAGES.GENERAL_SAVE_ERROR);
      } else {
        setSavedCategoryNotice(NOTIF_MESSAGES.SOP_SAVE_SUCCESS);
      }
    } catch {
      setSopSaveError(NOTIF_MESSAGES.GENERAL_SAVE_ERROR);
    }

    setTimeout(() => {
      document
        .getElementById("sop-worksheet-anchor")
        ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }, 60);
  };

  const isDateStringLocked = (dateStr: string): boolean => {
    if (isLockedProp) return true;
    const idx = activeDates.indexOf(dateStr);
    const dayNum = idx >= 0 ? idx + 1 : selectedDayNumber;
    return (
      lockedDateKeys.includes(dateStr) ||
      isDateLockedInList(lockedDateKeys, activeDates, dayNum)
    );
  };

  const isLocked =
    Boolean(isLockedProp) ||
    isDateLockedInList(lockedDateKeys, activeDates, selectedDayNumber);

  const guardSopDateUnlocked = (dateStr: string): boolean => {
    if (!isDateStringLocked(dateStr)) return true;
    const idx = activeDates.indexOf(dateStr);
    const dayNum = idx >= 0 ? idx + 1 : selectedDayNumber;
    setLockNotice(
      `Tanggal Hari ${dayNum} (${formatIndonesianDate(dateStr)}) pada Form SOP sedang terkunci dan dilindungi dari perubahan.`
    );
    return false;
  };

  useEffect(() => {
    if (isLocked) {
      setShowTeamEditor(false);
      setConfirmResetModal(false);
    } else {
      setLockNotice(null);
    }
  }, [isLocked]);

  const filledDayNumbers = useMemo(() => {
    const filled: number[] = [];
    activeDates.forEach((dStr, idx) => {
      const hasOrg = selectedPlans.some((p) =>
        Boolean(sopData.organoleptikByDate?.[`${p.id}__${dStr}`] || sopData.organoleptikByDate?.[dStr])
      );
      const hasPem = selectedPlans.some((p) =>
        Boolean(sopData.pemorsianByDate?.[`${p.id}__${dStr}`] || sopData.pemorsianByDate?.[dStr])
      );
      const hasSampel = selectedPlans.some((p) =>
        Boolean(sopData.sampelByDate?.[`${p.id}__${dStr}`] || sopData.sampelByDate?.[dStr])
      );
      const hasPeny = selectedPlans.some((p) =>
        Boolean(sopData.penyimpananByDate?.[`${p.id}__${dStr}`] || sopData.penyimpananByDate?.[dStr])
      );
      const hasSuhuMasak = selectedPlans.some((p) =>
        Boolean(sopData.suhuMasakByDate?.[`${p.id}__${dStr}`] || sopData.suhuMasakByDate?.[dStr])
      );
      const hasPend = selectedPlans.some((p) =>
        Boolean(sopData.pendinginanByDate?.[`${p.id}__${dStr}`] || sopData.pendinginanByDate?.[dStr])
      );
      const hasSuhuOmpreng = selectedPlans.some((p) =>
        Boolean(sopData.suhuOmprengByDate?.[`${p.id}__${dStr}`] || sopData.suhuOmprengByDate?.[dStr])
      );
      if (hasOrg || hasPem || hasSampel || hasPeny || hasSuhuMasak || hasPend || hasSuhuOmpreng) {
        filled.push(idx + 1);
      }
    });
    return filled;
  }, [
    activeDates,
    selectedPlans,
    sopData.organoleptikByDate,
    sopData.pemorsianByDate,
    sopData.sampelByDate,
    sopData.penyimpananByDate,
    sopData.suhuMasakByDate,
    sopData.pendinginanByDate,
    sopData.suhuOmprengByDate,
  ]);

  useEffect(() => {
    if (!onWorksheetChoicesChange) return;
    const choices: WorksheetChoiceItem[] = [];
    const tabMeta: Record<SopSubTabType, { label: string; dot: string }> = {
      organoleptik: { label: "Uji Organoleptik", dot: "bg-teal-600" },
      pemorsian: { label: "Checklist Pemorsian", dot: "bg-emerald-600" },
      sampel: { label: "Pengambilan Sampel", dot: "bg-indigo-600" },
      penyimpanan: { label: "Penyimpanan Chiller", dot: "bg-sky-600" },
      suhu_masak: { label: "Suhu Makanan Masak", dot: "bg-orange-600" },
      pendinginan: { label: "Suhu & Pendinginan", dot: "bg-cyan-600" },
      suhu_ompreng: { label: "Suhu Masuk Ompreng", dot: "bg-amber-600" },
    };
    selectedSubTabs.forEach((subTab) => {
      selectedPlans.forEach((plan) => {
        choices.push({
          id: `sop-${subTab}-${plan.id}`,
          label: `${tabMeta[subTab].label} · ${plan.title || "Menu"}`,
          badge: plan.dietType === "Alergi" ? "ALERGI" : undefined,
          dotColor: tabMeta[subTab].dot,
          isActive: activeSubTab === subTab,
          targetDomId: `sop-sheet-${subTab}-${plan.id}`,
        });
      });
    });
    onWorksheetChoicesChange(choices);
  }, [onWorksheetChoicesChange, selectedSubTabs, selectedPlans, activeSubTab]);

  const tkpiMap = useMemo(() => createTkpiMap(tkpiList || []), [tkpiList]);

  // Resolve auto menu dishes, components, gramasi, & PM count per Plan & Date
  const resolvedMenuByPlanAndDate = useMemo(() => {
    const result: Record<
      string,
      Record<
        string,
        {
          dishes: string[];
          dishesNoFruit: string[];
          fruitNames: string[];
          fullName: string;
          hariKe: number;
          karbohidrat: string;
          laukUtama: string;
          laukPendamping: string;
          sayur: string;
          buah: string;
          susu: string;
          gramasiKarbo: number;
          gramasiLaukUtama: number;
          gramasiLaukPendamping: number;
          gramasiSayur: number;
          gramasiBuah: number;
          hasFoodCostData: boolean;
          hasMasterMenu: boolean;
          pmCount: number;
        }
      >
    > = {};

    selectedPlans.forEach((plan) => {
      const map: Record<
        string,
        {
          dishes: string[];
          dishesNoFruit: string[];
          fruitNames: string[];
          fullName: string;
          hariKe: number;
          karbohidrat: string;
          laukUtama: string;
          laukPendamping: string;
          sayur: string;
          buah: string;
          susu: string;
          gramasiKarbo: number;
          gramasiLaukUtama: number;
          gramasiLaukPendamping: number;
          gramasiSayur: number;
          gramasiBuah: number;
          hasFoodCostData: boolean;
          hasMasterMenu: boolean;
          pmCount: number;
        }
      > = {};
      const planDays = plan.days || [];
      const fallbackDays =
        !plan._pmCategoryId && plan.id === (normalizedMenu.plans?.[0]?.id || rawPlans[0]?.id)
          ? normalizedMenu.usiaSekolah || []
          : [];
      const isAlergi = (plan.dietType || "").toLowerCase().includes("alergi");
      const isKering = (plan.dietType || "").toLowerCase().includes("kering");
      const isMpAsi =
        (plan.dietType || "").toLowerCase().includes("mp-asi") ||
        (plan.dietType || "").toLowerCase().includes("balita") ||
        (plan.title || "").toLowerCase().includes("balita");
      const is3B =
        (plan.title || "").toLowerCase().includes("3b") ||
        (plan.sasaranIds || []).some((id) => /^(bumil|busui|balita|anak_balita|posyandu|ibu_hamil|ibu_menyusui)/.test(stripAlergiPrefix(id)));
      const isKecil =
        isMpAsi ||
        /kecil|paud|tk\b|sd.*1\s*[-–]\s*3|kelas\s*1\s*[-–]\s*3|balita/i.test(`${plan.title || ""} ${plan.dietType || ""}`) ||
        ((plan.sasaranIds || []).length > 0 &&
          (plan.sasaranIds || []).every((id) =>
            /^(tk_paud|sd_1_3|sd_kelas_1_3|balita|anak_balita|alergi_tk|alergi_sd_1_3|alergi_sd_kelas_1_3|alergi_balita)/.test(id)
          ));

      activeDates.forEach((dateStr, idx) => {
        const exactCycleIdx = cycleDates.indexOf(dateStr);
        const dayIdx = exactCycleIdx >= 0 ? exactCycleIdx : idx;
        const estimatedHariKe =
          planDays.length > 0 ? (dayIdx % planDays.length) + 1 : dayIdx + 1;

        // If this is a per-Kategori-PM target, dynamically resolve the Master Menu packet mapped to this category on this exact date
        const dynamicSource = plan._pmCategoryId
          ? resolveSourcePlanForCategoryOnDate(plan._pmCategoryId, dateStr, estimatedHariKe).plan
          : undefined;
        const activePlanForDate = dynamicSource || plan;
        const effectivePlanDays = activePlanForDate.days || [];
        const hariKe =
          effectivePlanDays.length > 0 ? (dayIdx % effectivePlanDays.length) + 1 : dayIdx + 1;
        const effectiveFallbackDays =
          activePlanForDate.id === (normalizedMenu.plans?.[0]?.id || rawPlans[0]?.id)
            ? normalizedMenu.usiaSekolah || []
            : fallbackDays;

        const dateSpecificItem = activePlanForDate.daysByDate?.[dateStr];
        const menuItem = hasMenuItemContent(dateSpecificItem)
          ? dateSpecificItem
          : effectivePlanDays.length > 0
          ? effectivePlanDays[dayIdx % effectivePlanDays.length]
          : effectiveFallbackDays.length > 0
          ? effectiveFallbackDays[dayIdx % effectiveFallbackDays.length]
          : undefined;

        const dishes: string[] = [];
        const dishesNoFruit: string[] = [];
        const fruitNames: string[] = [];

        if (menuItem) {
          const explicitBuah = (menuItem.buah || "").trim();
          if (explicitBuah && explicitBuah !== "-") {
            fruitNames.push(explicitBuah.toLowerCase());
          }

          const candidates = [
            menuItem.karbohidrat,
            menuItem.laukHewani,
            menuItem.laukNabati,
            menuItem.sayur,
            menuItem.buah,
            menuItem.susu,
            !menuItem.buah && !menuItem.susu ? menuItem.buahSusu : undefined,
          ]
            .map((s) => (s || "").trim())
            .filter((s) => s && s !== "-");

          const nonFruitCandidates = [
            menuItem.karbohidrat,
            menuItem.laukHewani,
            menuItem.laukNabati,
            menuItem.sayur,
            menuItem.susu,
          ]
            .map((s) => (s || "").trim())
            .filter((s) => s && s !== "-" && !isFruitItemName(s));

          if (!menuItem.buah && !menuItem.susu && menuItem.buahSusu) {
            const parts = menuItem.buahSusu
              .split(/\+|,/)
              .map((p) => p.trim())
              .filter((p) => p && p !== "-");
            parts.forEach((p) => {
              if (isFruitItemName(p)) {
                fruitNames.push(p.toLowerCase());
              } else {
                nonFruitCandidates.push(p);
              }
            });
          }

          if (candidates.length > 0) {
            dishes.push(...candidates);
            dishesNoFruit.push(...nonFruitCandidates);
          } else if (menuItem.buahSusu && menuItem.buahSusu.trim() && menuItem.buahSusu.trim() !== "-") {
            const rawBs = menuItem.buahSusu.trim();
            dishes.push(rawBs);
            rawBs
              .split(/\+|,/)
              .map((p) => p.trim())
              .filter((p) => p && p !== "-")
              .forEach((p) => {
                if (isFruitItemName(p)) {
                  fruitNames.push(p.toLowerCase());
                } else {
                  dishesNoFruit.push(p);
                }
              });
          } else if (menuItem.namaMenu && menuItem.namaMenu.trim()) {
            const split = menuItem.namaMenu
              .split(/\+|,/)
              .map((p) => p.trim())
              .filter(Boolean);
            dishes.push(...split);
            split.forEach((p) => {
              if (isFruitItemName(p)) {
                fruitNames.push(p.toLowerCase());
              } else {
                dishesNoFruit.push(p);
              }
            });
          }
        }

        const hasMasterMenu = Boolean(
          hasMenuItemContent(menuItem) || dishes.length > 0
        );
        let fullName = menuItem ? composeMenuName(menuItem).trim() : "";

        const pickFcForPlan = (pool: FoodCostDay[]) => {
          if (plan._pmCategoryId) {
            const catBase = stripAlergiPrefix(plan._pmCategoryId);
            const catEntryDay = pool.find(
              (fc) =>
                fc.activeMode === "kategori" &&
                (fc.categoryEntries || []).some((ce) =>
                  (ce.sasaranIds || []).some(
                    (id) => id === plan._pmCategoryId || stripAlergiPrefix(id) === catBase
                  )
                )
            );
            if (catEntryDay) return catEntryDay;
          }
          return (
            pool.find((fc) => fc.masterMenuPlanId === activePlanForDate.id) ||
            (isAlergi ? pool.find((fc) => fc.jenisMenu.includes("Alergi")) : undefined) ||
            (isMpAsi ? pool.find((fc) => fc.jenisMenu === "MP-ASI") : undefined) ||
            (isKering ? pool.find((fc) => fc.jenisMenu.includes("Kering")) : undefined) ||
            (is3B ? pool.find((fc) => fc.jenisMenu.startsWith("3B")) : undefined) ||
            pool.find((fc) => fc.jenisMenu === "Basah") ||
            pool[0]
          );
        };

        const dateFcPool = foodCostDays.filter((fc) => fc.tanggal && fc.tanggal === dateStr);
        const dayFcPool = foodCostDays.filter((fc) => fc.hariKe === hariKe);
        const fcMatch =
          (dateFcPool.length > 0 ? pickFcForPlan(dateFcPool) : undefined) ||
          pickFcForPlan(dayFcPool);

        if ((dishes.length === 0 || !fullName) && fcMatch) {
          let fcMenuFallback = fcMatch.namaMenu?.trim() || "";
          if (plan._pmCategoryId && fcMatch.activeMode === "kategori" && Array.isArray(fcMatch.categoryEntries)) {
            const catBase = stripAlergiPrefix(plan._pmCategoryId);
            const catEntry = fcMatch.categoryEntries.find((ce) =>
              (ce.sasaranIds || []).some(
                (id) => id === plan._pmCategoryId || stripAlergiPrefix(id) === catBase
              )
            );
            if (catEntry?.customMenuName?.trim()) {
              fcMenuFallback = catEntry.customMenuName.trim();
            }
          }
          if (!fullName && fcMenuFallback) {
            fullName = fcMenuFallback;
          }
          if (dishes.length === 0 && fcMenuFallback) {
            const split = fcMenuFallback
              .split(/\+|,/)
              .map((p) => p.trim())
              .filter(Boolean);
            dishes.push(...split);
            split.forEach((p) => {
              if (isFruitItemName(p)) {
                fruitNames.push(p.toLowerCase());
              } else {
                dishesNoFruit.push(p);
              }
            });
          }
        }

        const cleanOrEmpty = (val?: string) => {
          const s = (val || "").trim();
          return s && s !== "-" ? s : "";
        };
        const karbohidrat = cleanOrEmpty(menuItem?.karbohidrat) || cleanOrEmpty(dishesNoFruit[0]);
        const laukUtama = cleanOrEmpty(menuItem?.laukHewani) || cleanOrEmpty(dishesNoFruit[1]);
        const laukPendamping = cleanOrEmpty(menuItem?.laukNabati) || cleanOrEmpty(dishesNoFruit[2]);
        const sayur = cleanOrEmpty(menuItem?.sayur) || cleanOrEmpty(dishesNoFruit[3]);
        const buahFromBs = cleanOrEmpty(menuItem?.buahSusu)
          .split(/\+|,/)
          .map((p) => p.trim())
          .find((p) => p && isFruitItemName(p));
        const buah =
          cleanOrEmpty(menuItem?.buah) ||
          buahFromBs ||
          dishes.find((d) => isFruitItemName(d)) ||
          "";
        const susuFromBs = cleanOrEmpty(menuItem?.buahSusu)
          .split(/\+|,/)
          .map((p) => p.trim())
          .find((p) => /\b(susu|uht|yoghurt|yogurt)\b/i.test(p));
        const susu = cleanOrEmpty(menuItem?.susu) || susuFromBs || "";

        const hasAnyMenuDish = Boolean(
          karbohidrat || laukUtama || laukPendamping || sayur || buah || susu || fullName
        );

        const gramasi = resolvePlanDayGramasiFromFoodCost({
          fcMatch,
          tkpiMap,
          plan: plan._pmCategoryId
            ? {
                ...activePlanForDate,
                sasaranIds: [plan._pmCategoryId],
              }
            : plan,
          isKecil,
          hasAnyMenuDish,
        });

        // Compute PM count for this exact date (prioritizing harianPmByDate[dateStr] & date-matched harianPM)
        let pmCount = 0;
        const { list: datePmList } = getPmSasaranListForDate(dateStr, hariKe);
        if (datePmList.length > 0) {
          if (plan._pmCategoryId) {
            pmCount = resolveSasaranPmFromTable2(datePmList, plan._pmCategoryId);
          } else {
            const planIds = new Set(getPlanSasaranIdsForDate(plan, effectivePeriodDates, hariKe));
            datePmList.forEach((c) => {
              const canonical = isAlergi ? `alergi_${c.id}` : c.id;
              if (planIds.has(c.id) || planIds.has(canonical)) {
                pmCount += isAlergi
                  ? (c.alergiKecil || 0) + (c.alergiBesar || 0)
                  : (c.porsiKecil || 0) + (c.porsiBesar || 0);
              }
            });
            if (pmCount === 0 && plans.length === 1) {
              datePmList.forEach((c) => {
                pmCount += isAlergi
                  ? (c.alergiKecil || 0) + (c.alergiBesar || 0)
                  : (c.porsiKecil || 0) + (c.porsiBesar || 0);
              });
            }
          }
        }

        map[dateStr] = {
          dishes,
          dishesNoFruit,
          fruitNames,
          fullName,
          hariKe,
          karbohidrat,
          laukUtama,
          laukPendamping,
          sayur,
          buah,
          susu,
          gramasiKarbo: gramasi.gramasiKarbo,
          gramasiLaukUtama: gramasi.gramasiLaukUtama,
          gramasiLaukPendamping: gramasi.gramasiLaukPendamping,
          gramasiSayur: gramasi.gramasiSayur,
          gramasiBuah: gramasi.gramasiBuah,
          hasFoodCostData: gramasi.hasFoodCostData,
          hasMasterMenu,
          pmCount,
        };
      });

      result[plan.id] = map;
    });

    return result;
  }, [
    selectedPlans,
    plans,
    rawPlans,
    activeDates,
    cycleDates,
    normalizedMenu.plans,
    normalizedMenu.usiaSekolah,
    foodCostDays,
    tkpiMap,
    getPmSasaranListForDate,
    resolveSourcePlanForCategoryOnDate,
    effectivePeriodDates,
  ]);

  // Week-filtered dates for multi-row tables (Sampel & Penyimpanan)
  const filteredMultiDates = useMemo(() => {
    if (weekFilter === "all") return activeDates;
    const wk = Number(weekFilter);
    if (!Number.isFinite(wk) || wk < 1) return activeDates;
    return activeDates.filter((dateStr) => {
      const dt = parseLocalDate(dateStr);
      if (!dt) return true;
      const weekOfMonth = Math.ceil(dt.getDate() / 7);
      return weekOfMonth === wk;
    });
  }, [activeDates, weekFilter]);

  // --- ORGANOLEPTIK HELPERS (PLAN-SCOPED) ---
  const getOrganoDayRecord = (planId: string, dateStr: string): SopOrganoleptikDayRecord => {
    const sKey = scopedSopKey(planId, dateStr);
    const saved =
      sopData.organoleptikByDate?.[sKey] ??
      (planId === primaryPlanId ? sopData.organoleptikByDate?.[dateStr] : undefined);
    const autoMenu = resolvedMenuByPlanAndDate[planId]?.[dateStr];
    const autoDishes = autoMenu?.dishes || [];
    const baseMeta = sopData.organoleptikMeta || {};
    const minRows = Math.max(5, autoDishes.length);

    const baseAutoRows: SopOrganoleptikDishRow[] = Array.from({ length: minRows }, (_, i) => ({
      id: `org_${planId}_${dateStr}_${i + 1}`,
      namaHidangan: autoDishes[i] || "",
      rasa: "5",
      warna: "5",
      aroma: "5",
      tekstur: "5",
      waktuUji: "Sebelum Pengantaran",
      ket: "Sangat Baik",
      manual: false,
    }));

    let rows: SopOrganoleptikDishRow[];
    if (saved?.rows && saved.rows.length > 0) {
      if (saved.blanko) {
        rows = saved.rows;
      } else {
        const targetLen = saved.customRows
          ? saved.rows.length
          : Math.max(saved.rows.length, baseAutoRows.length);
        rows = Array.from({ length: targetLen }, (_, idx) => {
          const sr = saved.rows?.[idx];
          const ar = baseAutoRows[idx];
          if (!sr) {
            return (
              ar || {
                id: `org_${planId}_${dateStr}_${idx + 1}`,
                namaHidangan: "",
                rasa: "5",
                warna: "5",
                aroma: "5",
                tekstur: "5",
                waktuUji: "Sebelum Pengantaran",
                ket: "Sangat Baik",
              }
            );
          }
          if (sr.manual) {
            return sr;
          }
          const hasAnyScoreOrKet = Boolean(
            (sr.rasa || "").trim() ||
              (sr.warna || "").trim() ||
              (sr.aroma || "").trim() ||
              (sr.tekstur || "").trim() ||
              (sr.waktuUji || "").trim() ||
              (sr.ket || "").trim()
          );
          if (hasAnyScoreOrKet) {
            return {
              ...sr,
              namaHidangan: ar?.namaHidangan || sr.namaHidangan || "",
            };
          }
          return {
            ...sr,
            namaHidangan: ar?.namaHidangan || sr.namaHidangan || "",
            rasa: "5",
            warna: "5",
            aroma: "5",
            tekstur: "5",
            waktuUji: "Sebelum Pengantaran",
            ket: "Sangat Baik",
          };
        });
      }
    } else {
      rows = baseAutoRows;
    }

    const resolvedKesimpulan: "aman" | "tidak_aman" | "belum" =
      saved?.blanko || saved?.manualKesimpulan
        ? saved?.kesimpulan ?? "belum"
        : saved?.kesimpulan && saved.kesimpulan !== "belum"
        ? saved.kesimpulan
        : "aman";

    return {
      lampiranLabel: saved?.lampiranLabel,
      kelompokSasaranLabel: saved?.kelompokSasaranLabel,
      namaPemeriksa: saved?.namaPemeriksa ?? baseMeta.namaPemeriksa ?? profile.namaAhliGizi ?? "",
      tempatPemeriksaan:
        saved?.tempatPemeriksaan ?? baseMeta.tempatPemeriksaan ?? profile.namaLembaga ?? "",
      namaTempatPemeriksa:
        saved?.namaTempatPemeriksa ?? baseMeta.namaTempatPemeriksa ?? "Ruang Ahli Gizi",
      tanggalLabel: saved?.tanggalLabel,
      waktuJam: saved?.waktuJam ?? baseMeta.waktuDefault ?? "07:00",
      zonaWaktu: saved?.zonaWaktu ?? baseMeta.zonaWaktu ?? "WITA",
      jabatanPemeriksa: saved?.jabatanPemeriksa,
      signLocationDateLabel: saved?.signLocationDateLabel,
      kesimpulan: resolvedKesimpulan,
      blanko: saved?.blanko,
      manualKesimpulan: saved?.manualKesimpulan,
      customRows: saved?.customRows,
      rows,
    };
  };

  const updateOrganoDay = (
    planId: string,
    dateStr: string,
    updater: (current: SopOrganoleptikDayRecord) => SopOrganoleptikDayRecord
  ) => {
    if (!guardSopDateUnlocked(dateStr)) return;
    const current = getOrganoDayRecord(planId, dateStr);
    const nextRec = updater(current);
    const sKey = scopedSopKey(planId, dateStr);
    setSopData((prev) => ({
      ...prev,
      organoleptikByDate: {
        ...(prev.organoleptikByDate || {}),
        [sKey]: nextRec,
      },
    }));
  };

  const updateOrganoRow = (
    planId: string,
    dateStr: string,
    rowIdx: number,
    patch: Partial<SopOrganoleptikDishRow>
  ) => {
    updateOrganoDay(planId, dateStr, (rec) => {
      const nextRows = [...(rec.rows || [])];
      nextRows[rowIdx] = { ...nextRows[rowIdx], ...patch, manual: true };
      return { ...rec, blanko: false, rows: nextRows };
    });
  };

  const addOrganoRow = (planId: string, dateStr: string) => {
    updateOrganoDay(planId, dateStr, (rec) => ({
      ...rec,
      blanko: false,
      customRows: true,
      rows: [
        ...(rec.rows || []),
        {
          id: `org_${planId}_${dateStr}_${Date.now()}`,
          namaHidangan: "",
          rasa: "5",
          warna: "5",
          aroma: "5",
          tekstur: "5",
          waktuUji: "Sebelum Pengantaran",
          ket: "Sangat Baik",
          manual: true,
        },
      ],
    }));
  };

  const removeOrganoRow = (planId: string, dateStr: string, rowIdx: number) => {
    updateOrganoDay(planId, dateStr, (rec) => {
      const nextRows = (rec.rows || []).filter((_, i) => i !== rowIdx);
      return { ...rec, customRows: true, rows: nextRows.length > 0 ? nextRows : rec.rows };
    });
  };

  const applyQuickOrganoScore = (planId: string, dateStr: string, score: string) => {
    updateOrganoDay(planId, dateStr, (rec) => ({
      ...rec,
      blanko: score === "",
      manualKesimpulan: true,
      kesimpulan: score === "" ? "belum" : Number(score) >= 4 ? "aman" : rec.kesimpulan,
      rows: (rec.rows || []).map((r) =>
        score === ""
          ? {
              ...r,
              rasa: "",
              warna: "",
              aroma: "",
              tekstur: "",
              waktuUji: "",
              ket: "",
              manual: true,
            }
          : {
              ...r,
              rasa: score,
              warna: score,
              aroma: score,
              tekstur: score,
              waktuUji: r.waktuUji || "Sebelum Pengantaran",
              ket:
                score === "5"
                  ? "Sangat Baik"
                  : score === "4"
                  ? "Baik"
                  : r.ket || "Layak",
              manual: true,
            }
      ),
    }));
  };

  // --- SAMPEL MAKANAN HELPERS (PLAN-SCOPED, MULTI-KLOTER PER TANGGAL) ---
  const getSampelRow = (planId: string, dateStr: string, idx: number): SopSampelRowRecord => {
    const sKey = scopedSopKey(planId, dateStr);
    const saved =
      sopData.sampelByDate?.[sKey] ??
      (planId === primaryPlanId ? sopData.sampelByDate?.[dateStr] : undefined);
    const autoMenu = resolvedMenuByPlanAndDate[planId]?.[dateStr]?.fullName || "";
    const defaultTeam = officerTeams[idx % officerTeams.length];
    return {
      tanggalLabel: saved?.tanggalLabel,
      pengantaran: saved?.pengantaran ?? "",
      namaPetugas: saved?.namaPetugas ?? (defaultTeam ? formatTeamMembers(defaultTeam.members) : ""),
      namaMakanan: saved?.namaMakanan ?? autoMenu,
      parafChecked: saved?.parafChecked ?? false,
      extraKloter: Array.isArray(saved?.extraKloter) ? saved.extraKloter : [],
    };
  };

  const getSampelRowsForDate = (
    planId: string,
    dateStr: string,
    idx: number
  ): Array<{ kloterIndex: number; row: SopSampelKloterItem }> => {
    const base = getSampelRow(planId, dateStr, idx);
    const list: Array<{ kloterIndex: number; row: SopSampelKloterItem }> = [
      {
        kloterIndex: 0,
        row: {
          tanggalLabel: base.tanggalLabel,
          pengantaran: base.pengantaran,
          namaPetugas: base.namaPetugas,
          namaMakanan: base.namaMakanan,
          parafChecked: base.parafChecked,
        },
      },
    ];
    (base.extraKloter || []).forEach((extra, eIdx) => {
      list.push({
        kloterIndex: eIdx + 1,
        row: extra,
      });
    });
    return list;
  };

  const updateSampelKloterRow = (
    planId: string,
    dateStr: string,
    idx: number,
    kloterIndex: number,
    patch: Partial<SopSampelKloterItem>
  ) => {
    if (!guardSopDateUnlocked(dateStr)) return;
    const current = getSampelRow(planId, dateStr, idx);
    const sKey = scopedSopKey(planId, dateStr);
    let nextRecord: SopSampelRowRecord;
    if (kloterIndex === 0) {
      nextRecord = {
        ...current,
        ...patch,
        extraKloter: current.extraKloter || [],
      };
    } else {
      const nextExtra = [...(current.extraKloter || [])];
      const targetIdx = kloterIndex - 1;
      if (!nextExtra[targetIdx]) return;
      nextExtra[targetIdx] = { ...nextExtra[targetIdx], ...patch };
      nextRecord = {
        ...current,
        extraKloter: nextExtra,
      };
    }
    setSopData((prev) => ({
      ...prev,
      sampelByDate: {
        ...(prev.sampelByDate || {}),
        [sKey]: nextRecord,
      },
    }));
  };

  const addSampelKloterRow = (planId: string, dateStr: string, idx: number) => {
    if (!guardSopDateUnlocked(dateStr)) return;
    const current = getSampelRow(planId, dateStr, idx);
    const sKey = scopedSopKey(planId, dateStr);
    const existingExtra = current.extraKloter || [];
    const nextKloterNum = existingExtra.length + 2;
    const nextTeam =
      officerTeams.length > 0
        ? officerTeams[(idx + nextKloterNum - 1) % officerTeams.length]
        : undefined;
    const autoMenu = resolvedMenuByPlanAndDate[planId]?.[dateStr]?.fullName || "";
    const newKloter: SopSampelKloterItem = {
      id: `kloter_${planId}_${dateStr}_${nextKloterNum}_${Date.now()}`,
      pengantaran: `Ke - ${nextKloterNum}`,
      namaPetugas: nextTeam ? formatTeamMembers(nextTeam.members) : "",
      namaMakanan: current.namaMakanan || autoMenu,
      parafChecked: false,
    };
    const nextRecord: SopSampelRowRecord = {
      ...current,
      pengantaran: current.pengantaran?.trim() ? current.pengantaran : "Ke - 1",
      extraKloter: [...existingExtra, newKloter],
    };
    setSopData((prev) => ({
      ...prev,
      sampelByDate: {
        ...(prev.sampelByDate || {}),
        [sKey]: nextRecord,
      },
    }));
  };

  const removeSampelKloterRow = (
    planId: string,
    dateStr: string,
    idx: number,
    kloterIndex: number
  ) => {
    if (kloterIndex <= 0) return;
    if (!guardSopDateUnlocked(dateStr)) return;
    const current = getSampelRow(planId, dateStr, idx);
    const sKey = scopedSopKey(planId, dateStr);
    const nextExtra = (current.extraKloter || []).filter((_, i) => i !== kloterIndex - 1);
    setSopData((prev) => ({
      ...prev,
      sampelByDate: {
        ...(prev.sampelByDate || {}),
        [sKey]: {
          ...current,
          extraKloter: nextExtra,
        },
      },
    }));
  };

  const applyTeamsAcrossMonth = () => {
    if (!guardSopUnlocked()) return;
    if (officerTeams.length === 0) return;
    const nextMap: Record<string, SopSampelRowRecord> = {
      ...(sopData.sampelByDate || {}),
    };
    selectedPlans.forEach((plan) => {
      activeDates.forEach((dateStr, idx) => {
        if (isDateStringLocked(dateStr)) return;
        const sKey = scopedSopKey(plan.id, dateStr);
        const existing = nextMap[sKey] || (plan.id === primaryPlanId ? nextMap[dateStr] : undefined) || {};
        const team = officerTeams[idx % officerTeams.length];
        nextMap[sKey] = {
          ...existing,
          namaPetugas: formatTeamMembers(team.members),
        };
      });
    });
    updateSop({ sampelByDate: nextMap });
  };

  // --- PENYIMPANAN SAMPEL (CHILLER) HELPERS (PLAN-SCOPED) ---
  const getPenyimpananRow = (planId: string, dateStr: string): SopPenyimpananRowRecord => {
    const sKey = scopedSopKey(planId, dateStr);
    const saved =
      sopData.penyimpananByDate?.[sKey] ??
      (planId === primaryPlanId ? sopData.penyimpananByDate?.[dateStr] : undefined);
    const autoMenu = resolvedMenuByPlanAndDate[planId]?.[dateStr]?.fullName || "";
    const autoKeluarDate = addDaysToYyyyMmDd(dateStr, retentionDays);
    return {
      kodeIdentitas: saved?.kodeIdentitas ?? generateSampleCode(dateStr, autoMenu),
      jumlahSampel: saved?.jumlahSampel ?? defaultJumlahSampel,
      kondisi: saved?.kondisi ?? "",
      namaPenanggungJawab: saved?.namaPenanggungJawab ?? profile.namaAhliGizi ?? "",
      masukTanggal: saved?.masukTanggal ?? formatShortDateId(dateStr),
      masukJam: saved?.masukJam ?? defaultJamMasuk,
      keluarTanggal: saved?.keluarTanggal ?? formatShortDateId(autoKeluarDate),
      keluarJam: saved?.keluarJam ?? defaultJamKeluar,
    };
  };

  const updatePenyimpananRow = (
    planId: string,
    dateStr: string,
    patch: Partial<SopPenyimpananRowRecord>
  ) => {
    if (!guardSopDateUnlocked(dateStr)) return;
    const current = getPenyimpananRow(planId, dateStr);
    const sKey = scopedSopKey(planId, dateStr);
    setSopData((prev) => ({
      ...prev,
      penyimpananByDate: {
        ...(prev.penyimpananByDate || {}),
        [sKey]: { ...current, ...patch },
      },
    }));
  };

  const updateSampelPlanMeta = (
    planId: string,
    patch: Partial<NonNullable<SopDataState["sampelMetaByPlan"]>[string]>
  ) => {
    setSopData((prev) => ({
      ...prev,
      sampelMetaByPlan: {
        ...(prev.sampelMetaByPlan || {}),
        [planId]: {
          ...(prev.sampelMetaByPlan?.[planId] || {}),
          ...patch,
        },
      },
    }));
  };

  const updatePenyimpananPlanMeta = (
    planId: string,
    patch: Partial<NonNullable<SopDataState["penyimpananMetaByPlan"]>[string]>
  ) => {
    setSopData((prev) => ({
      ...prev,
      penyimpananMetaByPlan: {
        ...(prev.penyimpananMetaByPlan || {}),
        [planId]: {
          ...(prev.penyimpananMetaByPlan?.[planId] || {}),
          ...patch,
        },
      },
    }));
  };

  const updateSuhuMeta = (
    kind: "suhu_masak" | "suhu_ompreng",
    planId: string,
    patch: Partial<NonNullable<SopDataState["suhuMetaByKey"]>[string]>
  ) => {
    const metaKey = `${kind}__${planId}`;
    setSopData((prev) => ({
      ...prev,
      suhuMetaByKey: {
        ...(prev.suhuMetaByKey || {}),
        [metaKey]: {
          ...(prev.suhuMetaByKey?.[metaKey] || {}),
          ...patch,
        },
      },
    }));
  };

  const applyAllPenyimpananKondisi = (kondisi: "OK" | "") => {
    if (!guardSopUnlocked()) return;
    const nextMap: Record<string, SopPenyimpananRowRecord> = {
      ...(sopData.penyimpananByDate || {}),
    };
    selectedPlans.forEach((plan) => {
      filteredMultiDates.forEach((dateStr) => {
        if (isDateStringLocked(dateStr)) return;
        const sKey = scopedSopKey(plan.id, dateStr);
        const current = getPenyimpananRow(plan.id, dateStr);
        nextMap[sKey] = { ...current, kondisi };
      });
    });
    updateSop({ penyimpananByDate: nextMap });
  };

  // --- SUHU MAKANAN MASAK & MASUK OMPRENG HELPERS (PLAN-SCOPED) ---
  const buildAutoSuhuRows = (
    kind: "suhu_masak" | "suhu_ompreng",
    planId: string,
    dateStr: string,
    nonce: number
  ): SopSuhuDishRow[] => {
    const menuResolved = resolvedMenuByPlanAndDate[planId]?.[dateStr];
    const autoDishes = menuResolved?.dishes || [];
    const fruitNames = menuResolved?.fruitNames || [];
    const autoIdPrefix = `${kind}_${planId}_${dateStr}_`;
    const minRows = Math.max(5, autoDishes.length);

    return Array.from({ length: minRows }, (_, i) => {
      const dishName = autoDishes[i] || "";
      const isFruit =
        Boolean(dishName) &&
        (fruitNames.includes(dishName.toLowerCase()) || isFruitItemName(dishName));

      let autoSuhu = "";
      if (dishName && !isFruit) {
        autoSuhu = generateNormalFoodTemperature(
          kind,
          planId,
          dateStr,
          i,
          dishName,
          nonce
        );
      }

      return {
        id: `${autoIdPrefix}${i + 1}`,
        namaMakanan: dishName,
        suhu: autoSuhu,
        manual: false,
      };
    });
  };

  const getSuhuRecord = (
    kind: "suhu_masak" | "suhu_ompreng",
    planId: string,
    dateStr: string
  ): { tanggalLabel?: string; rows: SopSuhuDishRow[]; parafChecked: boolean; customRows?: boolean } => {
    const map = kind === "suhu_masak" ? sopData.suhuMasakByDate : sopData.suhuOmprengByDate;
    const sKey = scopedSopKey(planId, dateStr);
    const saved = map?.[sKey] ?? (planId === primaryPlanId ? map?.[dateStr] : undefined);
    const baseAutoRows = buildAutoSuhuRows(kind, planId, dateStr, suhuSeedNonce);

    let rows: SopSuhuDishRow[];
    if (saved?.rows && saved.rows.length > 0) {
      const targetLen = saved.customRows
        ? saved.rows.length
        : Math.max(saved.rows.length, baseAutoRows.length);
      rows = Array.from({ length: targetLen }, (_, idx) => {
        const savedRow = saved.rows?.[idx];
        const autoRow = baseAutoRows[idx];
        // Any row explicitly edited/added by user stays 100% consistent forever
        if (savedRow?.manual) {
          return savedRow;
        }
        // Unedited rows follow current Master Menu & active temperature rules
        if (autoRow) {
          return autoRow;
        }
        return (
          savedRow || {
            id: `${kind}_${planId}_${dateStr}_${idx + 1}`,
            namaMakanan: "",
            suhu: "",
          }
        );
      });
    } else {
      rows = baseAutoRows;
    }

    const defaultParaf = Boolean(showDigitalTtd && ttdConfig.ttdImageAhliGizi);
    return {
      tanggalLabel: saved?.tanggalLabel,
      rows,
      parafChecked: saved?.parafChecked ?? defaultParaf,
      customRows: saved?.customRows,
    };
  };

  const updateSuhuRecord = (
    kind: "suhu_masak" | "suhu_ompreng",
    planId: string,
    dateStr: string,
    updater: (current: {
      tanggalLabel?: string;
      rows: SopSuhuDishRow[];
      parafChecked: boolean;
      customRows?: boolean;
    }) => SopSuhuDateRecord
  ) => {
    if (!guardSopDateUnlocked(dateStr)) return;
    const current = getSuhuRecord(kind, planId, dateStr);
    const nextRec = updater(current);
    const sKey = scopedSopKey(planId, dateStr);
    if (kind === "suhu_masak") {
      setSopData((prev) => ({
        ...prev,
        suhuMasakByDate: {
          ...(prev.suhuMasakByDate || {}),
          [sKey]: nextRec,
        },
      }));
    } else {
      setSopData((prev) => ({
        ...prev,
        suhuOmprengByDate: {
          ...(prev.suhuOmprengByDate || {}),
          [sKey]: nextRec,
        },
      }));
    }
  };

  const toggleSuhuParaf = (
    kind: "suhu_masak" | "suhu_ompreng",
    planId: string,
    dateStr: string
  ) => {
    if (!guardSopDateUnlocked(dateStr)) return;
    const map = kind === "suhu_masak" ? sopData.suhuMasakByDate : sopData.suhuOmprengByDate;
    const sKey = scopedSopKey(planId, dateStr);
    const existing = map?.[sKey] ?? (planId === primaryPlanId ? map?.[dateStr] : undefined);
    const defaultParaf = Boolean(showDigitalTtd && ttdConfig.ttdImageAhliGizi);
    const nextChecked = !(existing?.parafChecked ?? defaultParaf);
    const nextRec: SopSuhuDateRecord = {
      ...(existing || {}),
      parafChecked: nextChecked,
    };
    if (kind === "suhu_masak") {
      setSopData((prev) => ({
        ...prev,
        suhuMasakByDate: {
          ...(prev.suhuMasakByDate || {}),
          [sKey]: nextRec,
        },
      }));
    } else {
      setSopData((prev) => ({
        ...prev,
        suhuOmprengByDate: {
          ...(prev.suhuOmprengByDate || {}),
          [sKey]: nextRec,
        },
      }));
    }
  };

  const updateSuhuDishRow = (
    kind: "suhu_masak" | "suhu_ompreng",
    planId: string,
    dateStr: string,
    rowIdx: number,
    patch: Partial<SopSuhuDishRow>
  ) => {
    updateSuhuRecord(kind, planId, dateStr, (cur) => {
      const nextRows = [...cur.rows];
      nextRows[rowIdx] = { ...nextRows[rowIdx], ...patch, manual: true };
      return { ...cur, rows: nextRows };
    });
  };

  const addSuhuDishRow = (
    kind: "suhu_masak" | "suhu_ompreng",
    planId: string,
    dateStr: string
  ) => {
    updateSuhuRecord(kind, planId, dateStr, (cur) => ({
      ...cur,
      customRows: true,
      rows: [
        ...cur.rows,
        {
          id: `${kind}_${planId}_${dateStr}_${Date.now()}`,
          namaMakanan: "",
          suhu: "",
          manual: true,
        },
      ],
    }));
  };

  const removeSuhuDishRow = (
    kind: "suhu_masak" | "suhu_ompreng",
    planId: string,
    dateStr: string,
    rowIdx: number
  ) => {
    updateSuhuRecord(kind, planId, dateStr, (cur) => {
      const nextRows = cur.rows.filter((_, i) => i !== rowIdx);
      const resultRows = nextRows.length > 0 ? nextRows : cur.rows;
      return { ...cur, customRows: true, rows: resultRows };
    });
  };

  const reshuffleUnlockedSuhuTemps = () => {
    if (!guardSopUnlocked()) return;
    const hasMasak = selectedSubTabs.includes("suhu_masak");
    const hasOmpreng = selectedSubTabs.includes("suhu_ompreng");
    if (!hasMasak && !hasOmpreng) return;
    const nextNonce = suhuSeedNonce + 1;
    const nextMasak = { ...(sopData.suhuMasakByDate || {}) };
    const nextOmpreng = { ...(sopData.suhuOmprengByDate || {}) };

    selectedPlans.forEach((plan) => {
      filteredMultiDates.forEach((dateStr) => {
        if (isDateStringLocked(dateStr)) return;
        const sKey = scopedSopKey(plan.id, dateStr);
        if (hasMasak) {
          const cur = getSuhuRecord("suhu_masak", plan.id, dateStr);
          const autoRows = buildAutoSuhuRows("suhu_masak", plan.id, dateStr, nextNonce);
          nextMasak[sKey] = {
            ...cur,
            rows: cur.rows.map((r, rIdx) => (r.manual ? r : autoRows[rIdx] || r)),
          };
        }
        if (hasOmpreng) {
          const cur = getSuhuRecord("suhu_ompreng", plan.id, dateStr);
          const autoRows = buildAutoSuhuRows("suhu_ompreng", plan.id, dateStr, nextNonce);
          nextOmpreng[sKey] = {
            ...cur,
            rows: cur.rows.map((r, rIdx) => (r.manual ? r : autoRows[rIdx] || r)),
          };
        }
      });
    });

    updateSop({
      suhuRandomSeedNonce: nextNonce,
      ...(hasMasak ? { suhuMasakByDate: nextMasak } : {}),
      ...(hasOmpreng ? { suhuOmprengByDate: nextOmpreng } : {}),
    });
  };

  const applyAllSuhuParaf = (checked: boolean) => {
    if (!guardSopUnlocked()) return;
    const hasMasak = selectedSubTabs.includes("suhu_masak");
    const hasOmpreng = selectedSubTabs.includes("suhu_ompreng");
    const nextMasak = { ...(sopData.suhuMasakByDate || {}) };
    const nextOmpreng = { ...(sopData.suhuOmprengByDate || {}) };

    selectedPlans.forEach((plan) => {
      filteredMultiDates.forEach((dateStr) => {
        if (isDateStringLocked(dateStr)) return;
        const sKey = scopedSopKey(plan.id, dateStr);
        if (hasMasak) {
          const existing =
            sopData.suhuMasakByDate?.[sKey] ??
            (plan.id === primaryPlanId ? sopData.suhuMasakByDate?.[dateStr] : undefined);
          nextMasak[sKey] = {
            ...(existing || {}),
            parafChecked: checked,
          };
        }
        if (hasOmpreng) {
          const existing =
            sopData.suhuOmprengByDate?.[sKey] ??
            (plan.id === primaryPlanId ? sopData.suhuOmprengByDate?.[dateStr] : undefined);
          nextOmpreng[sKey] = {
            ...(existing || {}),
            parafChecked: checked,
          };
        }
      });
    });

    updateSop({
      ...(hasMasak ? { suhuMasakByDate: nextMasak } : {}),
      ...(hasOmpreng ? { suhuOmprengByDate: nextOmpreng } : {}),
    });
  };

  // --- CHECKLIST PEMORSIAN & BERAT PORSI MBG (LAMP. 2) HELPERS ---
  const buildAutoPemorsianRows = (
    planId: string,
    dateStr: string,
    nonce: number
  ): SopPemorsianRow[] => {
    const auto = resolvedMenuByPlanAndDate[planId]?.[dateStr];
    return buildAutoPemorsianRowsHelper({
      planId,
      dateStr,
      nonce,
      karbohidrat: auto?.karbohidrat,
      laukUtama: auto?.laukUtama,
      laukPendamping: auto?.laukPendamping,
      sayur: auto?.sayur,
      buah: auto?.buah,
      gramasiKarbo: auto?.gramasiKarbo ?? 0,
      gramasiLaukUtama: auto?.gramasiLaukUtama ?? 0,
      gramasiLaukPendamping: auto?.gramasiLaukPendamping ?? 0,
      gramasiSayur: auto?.gramasiSayur ?? 0,
      gramasiBuah: auto?.gramasiBuah ?? 0,
      hasFoodCostData: Boolean(auto?.hasFoodCostData),
    });
  };

  const getPemorsianDayRecord = (planId: string, dateStr: string): SopPemorsianDayRecord => {
    const sKey = scopedSopKey(planId, dateStr);
    const saved =
      sopData.pemorsianByDate?.[sKey] ??
      (planId === primaryPlanId ? sopData.pemorsianByDate?.[dateStr] : undefined);
    const auto = resolvedMenuByPlanAndDate[planId]?.[dateStr];
    const baseAutoRows = buildAutoPemorsianRows(planId, dateStr, suhuSeedNonce);

    let rows: SopPemorsianRow[];
    if (saved?.rows && saved.rows.length > 0) {
      if (saved.blanko) {
        rows = saved.rows;
      } else {
        const targetLen = saved.customRows
          ? saved.rows.length
          : Math.max(saved.rows.length, baseAutoRows.length);
        rows = Array.from({ length: targetLen }, (_, idx) => {
          const sr = saved.rows?.[idx];
          const ar = baseAutoRows[idx];
          if (!sr) {
            return (
              ar || {
                id: `pem_${planId}_${dateStr}_${idx + 1}`,
                komponenMenu: "",
                standarGramasi: "... gr",
                sampel1: "",
                sampel2: "",
                sampel3: "",
                rataRata: "",
                keterangan: "",
              }
            );
          }
          if (sr.manual) return sr;
          return ar || sr;
        });
      }
    } else {
      rows = baseAutoRows;
    }

    const defaultLokasi = [profile.namaLembaga, profile.alamat]
      .map((s) => (s || "").trim())
      .filter(Boolean)
      .join(" / ");
    const defaultSiklus = auto?.fullName
      ? `Hari Ke-${auto.hariKe}: ${auto.fullName}`
      : auto?.hariKe
      ? `Hari Ke-${auto.hariKe}`
      : "";

    return {
      lampiranLabel: saved?.lampiranLabel,
      kelompokSasaranLabel: saved?.kelompokSasaranLabel,
      namaSppg: saved?.namaSppg ?? defaultLokasi,
      idSppg: saved?.idSppg ?? (profile.idSPPG || ""),
      tanggalLabel: saved?.tanggalLabel,
      siklusMenu: saved?.siklusMenu ?? defaultSiklus,
      pemeriksaPrefix: saved?.pemeriksaPrefix,
      jabatanPemeriksa: saved?.jabatanPemeriksa,
      namaPemeriksa: saved?.namaPemeriksa ?? (profile.namaAhliGizi || ""),
      blanko: saved?.blanko,
      customRows: saved?.customRows,
      rows,
    };
  };

  const updatePemorsianDay = (
    planId: string,
    dateStr: string,
    updater: (current: SopPemorsianDayRecord) => SopPemorsianDayRecord
  ) => {
    if (!guardSopDateUnlocked(dateStr)) return;
    const current = getPemorsianDayRecord(planId, dateStr);
    const nextRec = updater(current);
    const sKey = scopedSopKey(planId, dateStr);
    setSopData((prev) => ({
      ...prev,
      pemorsianByDate: {
        ...(prev.pemorsianByDate || {}),
        [sKey]: nextRec,
      },
    }));
  };

  const updatePemorsianRow = (
    planId: string,
    dateStr: string,
    rowIdx: number,
    patch: Partial<SopPemorsianRow>
  ) => {
    updatePemorsianDay(planId, dateStr, (rec) => {
      const nextRows = [...(rec.rows || [])];
      const prevRow = nextRows[rowIdx];
      const merged: SopPemorsianRow = {
        ...prevRow,
        ...patch,
        manual: true,
        ...(patch.rataRata !== undefined ? { manualRataRata: true } : {}),
        ...(patch.keterangan !== undefined ? { manualKeterangan: true } : {}),
      };
      const editedSamples =
        patch.sampel1 !== undefined ||
        patch.sampel2 !== undefined ||
        patch.sampel3 !== undefined;
      if (editedSamples && patch.rataRata === undefined && !merged.manualRataRata) {
        merged.rataRata = computePemorsianRataRata(
          merged.sampel1,
          merged.sampel2,
          merged.sampel3
        );
      }
      if (
        (editedSamples || patch.standarGramasi !== undefined) &&
        patch.keterangan === undefined &&
        !merged.manualKeterangan
      ) {
        merged.keterangan = computePemorsianKeterangan(
          merged.standarGramasi,
          merged.rataRata
        );
      }
      nextRows[rowIdx] = merged;
      return { ...rec, blanko: false, rows: nextRows };
    });
  };

  const addPemorsianRow = (planId: string, dateStr: string) => {
    updatePemorsianDay(planId, dateStr, (rec) => ({
      ...rec,
      blanko: false,
      customRows: true,
      rows: [
        ...(rec.rows || []),
        {
          id: `pem_${planId}_${dateStr}_${Date.now()}`,
          komponenMenu: "",
          standarGramasi: "",
          sampel1: "",
          sampel2: "",
          sampel3: "",
          rataRata: "",
          keterangan: "",
          manual: true,
        },
      ],
    }));
  };

  const removePemorsianRow = (planId: string, dateStr: string, rowIdx: number) => {
    updatePemorsianDay(planId, dateStr, (rec) => {
      const nextRows = (rec.rows || []).filter((_, i) => i !== rowIdx);
      return { ...rec, customRows: true, rows: nextRows.length > 0 ? nextRows : rec.rows };
    });
  };

  const togglePemorsianBlanko = (planId: string, dateStr: string, toBlank: boolean) => {
    if (toBlank) {
      updatePemorsianDay(planId, dateStr, (rec) => ({
        ...rec,
        blanko: true,
        rows: (rec.rows || []).map((r) => ({
          ...r,
          standarGramasi: "... gr",
          sampel1: "",
          sampel2: "",
          sampel3: "",
          rataRata: "",
          keterangan: "",
          manual: true,
          manualRataRata: false,
          manualKeterangan: false,
        })),
      }));
    } else {
      const autoRows = buildAutoPemorsianRows(planId, dateStr, suhuSeedNonce + 1).map((r) => ({
        ...r,
        manualRataRata: false,
        manualKeterangan: false,
      }));
      updatePemorsianDay(planId, dateStr, (rec) => ({
        ...rec,
        blanko: false,
        customRows: false,
        rows: autoRows,
      }));
    }
  };

  // --- PENCATATAN SUHU & WAKTU PENDINGINAN MAKANAN HELPERS ---
  const resolvePendinginanMenuName = (
    planId: string,
    dateStr: string,
    jenisMenu: string
  ): string => {
    const auto = resolvedMenuByPlanAndDate[planId]?.[dateStr];
    if (!auto) return "";
    return resolvePendinginanDishByCategory({
      jenisMenu,
      karbohidrat: auto.karbohidrat,
      laukUtama: auto.laukUtama,
      laukPendamping: auto.laukPendamping,
      sayur: auto.sayur,
      buah: auto.buah,
      susu: auto.susu,
      fullName: auto.fullName,
      dishes: auto.dishes,
      dishesNoFruit: auto.dishesNoFruit,
    });
  };

  const buildAutoPendinginanRows = (
    planId: string,
    dateStr: string,
    nonce: number
  ): SopPendinginanRow[] => {
    const auto = resolvedMenuByPlanAndDate[planId]?.[dateStr];
    return buildAutoPendinginanRowsHelper({
      planId,
      dateStr,
      nonce,
      pmCount: auto?.pmCount || 0,
      karbohidrat: auto?.karbohidrat,
      laukUtama: auto?.laukUtama,
      laukPendamping: auto?.laukPendamping,
      sayur: auto?.sayur,
      buah: auto?.buah,
      susu: auto?.susu,
      fullName: auto?.fullName,
      dishes: auto?.dishes,
      dishesNoFruit: auto?.dishesNoFruit,
    });
  };

  const getPendinginanDayRecord = (planId: string, dateStr: string): SopPendinginanDayRecord => {
    const sKey = scopedSopKey(planId, dateStr);
    const saved =
      sopData.pendinginanByDate?.[sKey] ??
      (planId === primaryPlanId ? sopData.pendinginanByDate?.[dateStr] : undefined);
    const baseAutoRows = buildAutoPendinginanRows(planId, dateStr, suhuSeedNonce);
    const auto = resolvedMenuByPlanAndDate[planId]?.[dateStr];
    const totalPm = auto?.pmCount || 0;
    const hasMenuForDay = Boolean(
      auto?.karbohidrat ||
        auto?.laukUtama ||
        auto?.laukPendamping ||
        auto?.sayur ||
        auto?.fullName ||
        (auto?.dishesNoFruit && auto.dishesNoFruit.length > 0)
    );

    let rows: SopPendinginanRow[];
    if (saved?.rows && saved.rows.length > 0) {
      if (saved.blanko) {
        rows = saved.rows;
      } else {
        const hasUserEdits = Boolean(saved.customRows || saved.rows.some((r) => r.manual));
        if (!hasUserEdits) {
          rows = baseAutoRows;
        } else {
          const catQtyMap = computePendinginanCategoryStageQtyMap(saved.rows, totalPm);
          rows = saved.rows.map((sr, idx) => {
            if (sr.manual) {
              return sr;
            }
            const stageKey = (sr.tahap || "T01").trim().toUpperCase();
            const resolvedDish = hasMenuForDay
              ? sr.namaMenuOlahan?.trim() ||
                resolvePendinginanMenuName(planId, dateStr, sr.jenisMenu || "")
              : sr.namaMenuOlahan?.trim() || "";
            const autoCatQty =
              hasMenuForDay && resolvedDish
                ? lookupPendinginanCategoryStageQty(catQtyMap, sr.jenisMenu || "", stageKey)
                : "";
            const ar = baseAutoRows[idx];
            if (!ar) return sr;
            return {
              ...ar,
              jumlahProduksi: autoCatQty || ar.jumlahProduksi,
            };
          });
        }
      }
    } else {
      rows = baseAutoRows;
    }

    return {
      kelompokSasaranLabel: saved?.kelompokSasaranLabel,
      namaSppg: saved?.namaSppg ?? (profile.namaLembaga || ""),
      tanggalLabel: saved?.tanggalLabel,
      petugas: saved?.petugas ?? (profile.namaChef || profile.namaAhliGizi || ""),
      verifikator: saved?.verifikator ?? (profile.namaAhliGizi || profile.namaKepala || ""),
      juruMasakNama: saved?.juruMasakNama ?? (profile.namaChef || ""),
      ahliGiziNama: saved?.ahliGiziNama ?? (profile.namaAhliGizi || ""),
      kepalaSppgNama: saved?.kepalaSppgNama ?? (profile.namaKepala || ""),
      blanko: saved?.blanko,
      customRows: saved?.customRows,
      rows,
    };
  };

  const updatePendinginanDay = (
    planId: string,
    dateStr: string,
    updater: (current: SopPendinginanDayRecord) => SopPendinginanDayRecord
  ) => {
    if (!guardSopDateUnlocked(dateStr)) return;
    const current = getPendinginanDayRecord(planId, dateStr);
    const nextRec = updater(current);
    const sKey = scopedSopKey(planId, dateStr);
    setSopData((prev) => ({
      ...prev,
      pendinginanByDate: {
        ...(prev.pendinginanByDate || {}),
        [sKey]: nextRec,
      },
    }));
  };

  const updatePendinginanRow = (
    planId: string,
    dateStr: string,
    rowIdx: number,
    patch: Partial<SopPendinginanRow>
  ) => {
    const totalPm = resolvedMenuByPlanAndDate[planId]?.[dateStr]?.pmCount || 0;
    updatePendinginanDay(planId, dateStr, (rec) => {
      const nextRows = [...(rec.rows || [])];
      const prevRow = nextRows[rowIdx];
      if (!prevRow) return rec;
      const editedTimingField =
        patch.mulaiPukul !== undefined ||
        patch.mulaiSuhu !== undefined ||
        patch.selesaiPukul !== undefined ||
        patch.selesaiSuhu !== undefined ||
        patch.durasiMenit !== undefined ||
        patch.suhuRuang !== undefined ||
        patch.keterangan !== undefined;

      const merged: SopPendinginanRow = {
        ...prevRow,
        ...patch,
        manual: true,
        ...(patch.jumlahProduksi !== undefined ? { manualQty: true } : {}),
        ...(editedTimingField ? { manualTiming: true } : {}),
      };

      if (patch.jenisMenu !== undefined && patch.tahap === undefined) {
        const otherRows = nextRows.filter((_, i) => i !== rowIdx);
        const catKey = normalizePendinginanCategoryKey(patch.jenisMenu);
        const prevCatKey = normalizePendinginanCategoryKey(prevRow.jenisMenu || "");
        const hasCollision = otherRows.some(
          (r) =>
            normalizePendinginanCategoryKey(r.jenisMenu || "") === catKey &&
            (r.tahap || "T01").trim().toUpperCase() ===
              (merged.tahap || "T01").trim().toUpperCase()
        );
        if (hasCollision || catKey !== prevCatKey) {
          merged.tahap = getNextStageForPendinginanCategory(otherRows, patch.jenisMenu);
        }
      }

      if (patch.jenisMenu !== undefined) {
        const prevAutoDish = resolvePendinginanMenuName(planId, dateStr, prevRow.jenisMenu || "");
        const shouldAutoDish =
          !prevRow.namaMenuOlahan?.trim() || prevRow.namaMenuOlahan.trim() === prevAutoDish;
        if (shouldAutoDish) {
          const autoDish = resolvePendinginanMenuName(planId, dateStr, patch.jenisMenu);
          merged.namaMenuOlahan = autoDish;
          if (autoDish && !prevRow.manualTiming) {
            const metrics = generateCoolingStageMetrics(
              planId,
              dateStr,
              parsePendinginanStageIdx(merged.tahap),
              getPendinginanDishSlotIdx(patch.jenisMenu),
              autoDish,
              suhuSeedNonce,
              patch.jenisMenu
            );
            merged.mulaiPukul = metrics.mulaiPukul;
            merged.mulaiSuhu = metrics.mulaiSuhu;
            merged.selesaiPukul = metrics.selesaiPukul;
            merged.selesaiSuhu = metrics.selesaiSuhu;
            merged.durasiMenit = metrics.durasiMenit;
            merged.suhuRuang = metrics.suhuRuang;
            merged.keterangan = metrics.keterangan;
            merged.parafChecked = true;
          }
        }
      }

      if (patch.tahap !== undefined && !prevRow.manualTiming) {
        const nextTahap = (patch.tahap || "T01").trim().toUpperCase();
        if (merged.namaMenuOlahan?.trim()) {
          const metrics = generateCoolingStageMetrics(
            planId,
            dateStr,
            parsePendinginanStageIdx(nextTahap),
            getPendinginanDishSlotIdx(merged.jenisMenu),
            merged.namaMenuOlahan || merged.jenisMenu,
            suhuSeedNonce,
            merged.jenisMenu
          );
          merged.mulaiPukul = metrics.mulaiPukul;
          merged.mulaiSuhu = metrics.mulaiSuhu;
          merged.selesaiPukul = metrics.selesaiPukul;
          merged.selesaiSuhu = metrics.selesaiSuhu;
          merged.durasiMenit = metrics.durasiMenit;
          merged.suhuRuang = metrics.suhuRuang;
          merged.keterangan = metrics.keterangan;
          merged.parafChecked = true;
        }
      }

      if (
        (patch.mulaiPukul !== undefined || patch.selesaiPukul !== undefined) &&
        patch.durasiMenit === undefined
      ) {
        const autoDur = computeRestingDurationMenit(merged.mulaiPukul, merged.selesaiPukul);
        if (autoDur) merged.durasiMenit = autoDur;
      }

      nextRows[rowIdx] = merged;

      // Recompute per-category PM batch splitting only on rows whose jumlahProduksi wasn't manually edited
      if (patch.jumlahProduksi === undefined && totalPm > 0) {
        const oldCatQtyMap = computePendinginanCategoryStageQtyMap(rec.rows || [], totalPm);
        const newCatQtyMap = computePendinginanCategoryStageQtyMap(nextRows, totalPm);
        return {
          ...rec,
          blanko: false,
          rows: nextRows.map((r, i) => {
            if (r.manualQty || !r.namaMenuOlahan?.trim()) return r;
            const prevAuto = lookupPendinginanCategoryStageQty(
              oldCatQtyMap,
              r.jenisMenu || "",
              r.tahap || "T01"
            );
            const nextAuto = lookupPendinginanCategoryStageQty(
              newCatQtyMap,
              r.jenisMenu || "",
              r.tahap || "T01"
            );
            if (!nextAuto) return r;
            if (
              (i === rowIdx && (patch.jenisMenu !== undefined || patch.tahap !== undefined)) ||
              !r.jumlahProduksi?.trim() ||
              r.jumlahProduksi.trim() === prevAuto
            ) {
              return { ...r, jumlahProduksi: nextAuto };
            }
            return r;
          }),
        };
      }

      return { ...rec, blanko: false, rows: nextRows };
    });
  };

  const addPendinginanStageEntries = (
    planId: string,
    dateStr: string,
    tahapChoice: string,
    jenisChoice: string
  ) => {
    const totalPm = resolvedMenuByPlanAndDate[planId]?.[dateStr]?.pmCount || 0;
    updatePendinginanDay(planId, dateStr, (rec) => {
      const existingRows = rec.rows || [];
      const targetJenisList: string[] =
        jenisChoice === "ALL" ? [...PENDINGINAN_DEFAULT_CATEGORIES] : [jenisChoice];

      const getStageForJenis = (jenis: string): string => {
        if (tahapChoice !== "AUTO") return tahapChoice.trim().toUpperCase();
        if (jenisChoice === "ALL") {
          return getNextPendinginanStageCode(existingRows);
        }
        return getNextStageForPendinginanCategory(existingRows, jenis);
      };

      const draftAdditions = targetJenisList.map((jenis, idx) => {
        const targetTahap = getStageForJenis(jenis);
        const dishName = resolvePendinginanMenuName(planId, dateStr, jenis);
        return { jenis, targetTahap, dishName, idx };
      });

      const oldCatQtyMap = computePendinginanCategoryStageQtyMap(existingRows, totalPm);
      const newCatQtyMap = computePendinginanCategoryStageQtyMap(
        [
          ...existingRows,
          ...draftAdditions.map((d) => ({ jenisMenu: d.jenis, tahap: d.targetTahap })),
        ],
        totalPm
      );

      const syncedExisting = existingRows.map((r) => {
        if (!r.namaMenuOlahan?.trim()) return r;
        const stKey = (r.tahap || "T01").trim().toUpperCase();
        const prevAutoQty = lookupPendinginanCategoryStageQty(oldCatQtyMap, r.jenisMenu || "", stKey);
        const nextAutoQty = lookupPendinginanCategoryStageQty(newCatQtyMap, r.jenisMenu || "", stKey);
        const shouldUpdateQty =
          Boolean(nextAutoQty) &&
          (!r.jumlahProduksi?.trim() || r.jumlahProduksi.trim() === prevAutoQty);
        return shouldUpdateQty ? { ...r, jumlahProduksi: nextAutoQty } : r;
      });

      const addedRows: SopPendinginanRow[] = draftAdditions.map(
        ({ jenis, targetTahap, dishName, idx }) => {
          const stageIdx = parsePendinginanStageIdx(targetTahap);
          const hasDish = Boolean(dishName);
          const slotIdx =
            jenisChoice === "ALL" ? idx : getPendinginanDishSlotIdx(jenis);
          const batchQty = hasDish
            ? lookupPendinginanCategoryStageQty(newCatQtyMap, jenis, targetTahap)
            : "";
          const metrics = hasDish
            ? generateCoolingStageMetrics(
                planId,
                dateStr,
                stageIdx,
                slotIdx,
                dishName,
                suhuSeedNonce,
                jenis
              )
            : {
                mulaiPukul: "",
                mulaiSuhu: "",
                selesaiPukul: "",
                selesaiSuhu: "",
                durasiMenit: "",
                suhuRuang: "",
                keterangan: "",
              };

          return {
            id: `cool_${planId}_${dateStr}_${targetTahap}_${Date.now()}_${idx}`,
            tahap: targetTahap,
            jenisMenu: jenis,
            namaMenuOlahan: dishName,
            jumlahProduksi: batchQty,
            mulaiPukul: metrics.mulaiPukul,
            mulaiSuhu: metrics.mulaiSuhu,
            selesaiPukul: metrics.selesaiPukul,
            selesaiSuhu: metrics.selesaiSuhu,
            durasiMenit: metrics.durasiMenit,
            suhuRuang: metrics.suhuRuang,
            keterangan: metrics.keterangan,
            parafChecked: hasDish,
            manual: true,
          };
        }
      );

      return {
        ...rec,
        blanko: false,
        customRows: true,
        rows: [...syncedExisting, ...addedRows],
      };
    });
  };

  const removePendinginanRow = (planId: string, dateStr: string, rowIdx: number) => {
    const totalPm = resolvedMenuByPlanAndDate[planId]?.[dateStr]?.pmCount || 0;
    updatePendinginanDay(planId, dateStr, (rec) => {
      const existingRows = rec.rows || [];
      if (existingRows.length <= 1) return rec;
      const oldCatQtyMap = computePendinginanCategoryStageQtyMap(existingRows, totalPm);
      const nextRows = existingRows.filter((_, i) => i !== rowIdx);
      const newCatQtyMap = computePendinginanCategoryStageQtyMap(nextRows, totalPm);
      return {
        ...rec,
        customRows: true,
        rows: nextRows.map((r) => {
          if (!r.namaMenuOlahan?.trim()) return r;
          const stKey = (r.tahap || "T01").trim().toUpperCase();
          const prevAuto = lookupPendinginanCategoryStageQty(oldCatQtyMap, r.jenisMenu || "", stKey);
          const nextAuto = lookupPendinginanCategoryStageQty(newCatQtyMap, r.jenisMenu || "", stKey);
          if (nextAuto && (!r.jumlahProduksi?.trim() || r.jumlahProduksi.trim() === prevAuto)) {
            return { ...r, jumlahProduksi: nextAuto };
          }
          return r;
        }),
      };
    });
  };

  const applyPendinginanParafAll = (planId: string, dateStr: string, checked: boolean) => {
    updatePendinginanDay(planId, dateStr, (rec) => ({
      ...rec,
      rows: (rec.rows || []).map((r) => ({ ...r, parafChecked: checked, manual: true })),
    }));
  };

  const randomizePendinginanSopValues = (planId: string, dateStr: string) => {
    if (!guardSopDateUnlocked(dateStr)) return;
    const nextNonce = suhuSeedNonce + 1;
    const totalPm = resolvedMenuByPlanAndDate[planId]?.[dateStr]?.pmCount || 0;
    const current = getPendinginanDayRecord(planId, dateStr);
    const currentRows = current.rows || [];
    const catQtyMap = computePendinginanCategoryStageQtyMap(currentRows, totalPm);
    const nextRows: SopPendinginanRow[] = currentRows.map((r, idx) => {
      const stageKey = (r.tahap || "T01").trim().toUpperCase();
      const stageIdx = parsePendinginanStageIdx(stageKey);
      const autoDish = resolvePendinginanMenuName(planId, dateStr, r.jenisMenu || "");
      const dishName = autoDish || r.namaMenuOlahan?.trim() || "";
      if (!dishName) {
        return {
          ...r,
          namaMenuOlahan: "",
          jumlahProduksi: "",
          mulaiPukul: "",
          mulaiSuhu: "",
          selesaiPukul: "",
          selesaiSuhu: "",
          durasiMenit: "",
          suhuRuang: "",
          keterangan: "",
          parafChecked: false,
          manualQty: false,
          manualTiming: false,
        };
      }
      const slotIdx = getPendinginanDishSlotIdx(r.jenisMenu || "") + Math.floor(idx / 4);
      const metrics = generateCoolingStageMetrics(
        planId,
        dateStr,
        stageIdx,
        slotIdx,
        dishName,
        nextNonce,
        r.jenisMenu || ""
      );
      const autoQty = lookupPendinginanCategoryStageQty(catQtyMap, r.jenisMenu || "", stageKey);
      return {
        ...r,
        namaMenuOlahan: dishName,
        jumlahProduksi: autoQty || r.jumlahProduksi || "",
        mulaiPukul: metrics.mulaiPukul,
        mulaiSuhu: metrics.mulaiSuhu,
        selesaiPukul: metrics.selesaiPukul,
        selesaiSuhu: metrics.selesaiSuhu,
        durasiMenit: metrics.durasiMenit,
        suhuRuang: metrics.suhuRuang,
        keterangan: metrics.keterangan,
        parafChecked: true,
        manual: true,
        manualQty: false,
        manualTiming: false,
      };
    });
    const sKey = scopedSopKey(planId, dateStr);
    setSopData((prev) => ({
      ...prev,
      suhuRandomSeedNonce: nextNonce,
      pendinginanByDate: {
        ...(prev.pendinginanByDate || {}),
        [sKey]: {
          ...current,
          blanko: false,
          rows: nextRows,
        },
      },
    }));
  };

  const togglePendinginanBlanko = (planId: string, dateStr: string, toBlank: boolean) => {
    if (toBlank) {
      updatePendinginanDay(planId, dateStr, (rec) => ({
        ...rec,
        blanko: true,
        rows: (rec.rows || []).map((r) => ({
          ...r,
          namaMenuOlahan: "",
          jumlahProduksi: "",
          mulaiPukul: "",
          mulaiSuhu: "",
          selesaiPukul: "",
          selesaiSuhu: "",
          durasiMenit: "",
          suhuRuang: "",
          keterangan: "",
          parafChecked: false,
          manual: true,
          manualQty: false,
          manualTiming: false,
        })),
      }));
    } else {
      const nextNonce = suhuSeedNonce + 1;
      const autoRows = buildAutoPendinginanRows(planId, dateStr, nextNonce);
      const current = getPendinginanDayRecord(planId, dateStr);
      const sKey = scopedSopKey(planId, dateStr);
      setSopData((prev) => ({
        ...prev,
        suhuRandomSeedNonce: nextNonce,
        pendinginanByDate: {
          ...(prev.pendinginanByDate || {}),
          [sKey]: {
            ...current,
            blanko: false,
            customRows: false,
            rows: autoRows,
          },
        },
      }));
    }
  };

  // --- RESET / RESYNC AUTO DATA (preserve locked dates!) ---
  const filterUnlockedSopMap = <T,>(source: Record<string, T> | undefined): Record<string, T> => {
    const next: Record<string, T> = {};
    if (!source) return next;
    Object.entries(source).forEach(([k, val]) => {
      const datePart = k.includes("__") ? k.split("__").pop() || "" : k;
      if (datePart && isDateStringLocked(datePart)) {
        next[k] = val;
      }
    });
    return next;
  };

  const handleConfirmResetCurrentTab = () => {
    if (!guardSopUnlocked()) return;
    const patch: Partial<SopDataState> = {};
    let preservedLockedCount = 0;
    if (selectedSubTabs.includes("organoleptik")) {
      const kept = filterUnlockedSopMap(sopData.organoleptikByDate);
      preservedLockedCount += Object.keys(kept).length;
      patch.organoleptikByDate = kept;
    }
    if (selectedSubTabs.includes("pemorsian")) {
      const kept = filterUnlockedSopMap(sopData.pemorsianByDate);
      preservedLockedCount += Object.keys(kept).length;
      patch.pemorsianByDate = kept;
    }
    if (selectedSubTabs.includes("sampel")) {
      const kept = filterUnlockedSopMap(sopData.sampelByDate);
      preservedLockedCount += Object.keys(kept).length;
      patch.sampelByDate = kept;
    }
    if (selectedSubTabs.includes("penyimpanan")) {
      const kept = filterUnlockedSopMap(sopData.penyimpananByDate);
      preservedLockedCount += Object.keys(kept).length;
      patch.penyimpananByDate = kept;
    }
    if (selectedSubTabs.includes("suhu_masak")) {
      const kept = filterUnlockedSopMap(sopData.suhuMasakByDate);
      preservedLockedCount += Object.keys(kept).length;
      patch.suhuMasakByDate = kept;
    }
    if (selectedSubTabs.includes("pendinginan")) {
      const kept = filterUnlockedSopMap(sopData.pendinginanByDate);
      preservedLockedCount += Object.keys(kept).length;
      patch.pendinginanByDate = kept;
    }
    if (selectedSubTabs.includes("suhu_ompreng")) {
      const kept = filterUnlockedSopMap(sopData.suhuOmprengByDate);
      preservedLockedCount += Object.keys(kept).length;
      patch.suhuOmprengByDate = kept;
    }
    updateSop(patch);
    setConfirmResetModal(false);
    if (preservedLockedCount > 0) {
      setLockNotice(
        `Data Form SOP pada tanggal yang belum dikunci direset, sedangkan ${preservedLockedCount} catatan tanggal terkunci tetap terlindungi.`
      );
    }
  };

  // --- SIMPAN KE MENU ARSIP ---
  const handleSaveSopToArchive = () => {
    setConfirmSaveSopModal("archive");
  };

  const executeSaveSopToArchive = async () => {
    setConfirmSaveSopModal(null);
    setSopSaveError(null);
    const worksheets: SavedDocArchiveWorksheet[] = [];

    selectedSubTabs.forEach((subTab) => {
      selectedPlans.forEach((plan) => {
        const sasaranLabel = `${plan.title} (${plan.dietType})`;

        if (subTab === "organoleptik") {
          const targetDates = organoPrintAll ? activeDates : [effectiveOrganoDate];
          const columns = [
            "Hari / Tanggal",
            "No",
            "Nama Hidangan",
            "Rasa",
            "Warna",
            "Aroma",
            "Tekstur",
            "Waktu Uji",
            "Ket",
            "Kesimpulan",
          ];
          const rows: string[][] = [];
          targetDates.forEach((dStr) => {
            const rec = getOrganoDayRecord(plan.id, dStr);
            const kesimpulanText =
              rec.kesimpulan === "aman"
                ? "Aman dikonsumsi"
                : rec.kesimpulan === "tidak_aman"
                ? "Tidak aman dikonsumsi"
                : "Aman/Tidak aman dikonsumsi";
            (rec.rows || []).forEach((r, idx) => {
              rows.push([
                rec.tanggalLabel || formatIndonesianDate(dStr),
                String(idx + 1),
                r.namaHidangan || "-",
                r.rasa || "-",
                r.warna || "-",
                r.aroma || "-",
                r.tekstur || "-",
                r.waktuUji || "-",
                r.ket || "-",
                idx === 0 ? kesimpulanText : "",
              ]);
            });
          });
          worksheets.push({
            id: `sop_org_${plan.id}`,
            title: `Uji Organoleptik (Lamp. 3) — ${sasaranLabel}`,
            sasaranLabel,
            subLabel: `${targetDates.length} Tanggal · ${activeMonthName} ${activeYear}`,
            columns,
            rows,
          });
        } else if (subTab === "pemorsian") {
          const targetDates = organoPrintAll ? activeDates : [effectiveOrganoDate];
          const columns = [
            "Hari / Tanggal",
            "Komponen Menu",
            "Standar Gramasi (gr)",
            "Sampel 1 (gr)",
            "Sampel 2 (gr)",
            "Sampel 3 (gr)",
            "Rata-Rata (gr)",
            "Keterangan / Kesesuaian",
          ];
          const rows: string[][] = [];
          targetDates.forEach((dStr) => {
            const rec = getPemorsianDayRecord(plan.id, dStr);
            const rowDateLabel = rec.tanggalLabel || formatIndonesianDate(dStr);
            (rec.rows || []).forEach((r) => {
              rows.push([
                rowDateLabel,
                r.komponenMenu || "-",
                r.standarGramasi || "-",
                r.sampel1 || "-",
                r.sampel2 || "-",
                r.sampel3 || "-",
                r.rataRata || "-",
                r.keterangan || "-",
              ]);
            });
          });
          worksheets.push({
            id: `sop_pemorsian_${plan.id}`,
            title: `Checklist Pemorsian & Berat Porsi (Lamp. 2) — ${sasaranLabel}`,
            sasaranLabel,
            subLabel: `${targetDates.length} Tanggal · ${activeMonthName} ${activeYear}`,
            columns,
            rows,
          });
        } else if (subTab === "pendinginan") {
          const targetDates = organoPrintAll ? activeDates : [effectiveOrganoDate];
          const columns = [
            "Tanggal Produksi",
            "No.",
            "Tahap",
            "Jenis Menu",
            "Nama Menu / Olahan",
            "Jumlah Produksi",
            "Mulai (Pukul)",
            "Mulai (°C)",
            "Selesai (Pukul)",
            "Selesai (°C)",
            "Durasi (menit)",
            "Suhu Ruang (°C)",
            "Keterangan / Koreksi",
            "Paraf",
          ];
          const rows: string[][] = [];
          targetDates.forEach((dStr) => {
            const rec = getPendinginanDayRecord(plan.id, dStr);
            const rowDateLabel = rec.tanggalLabel || formatIndonesianDate(dStr);
            (rec.rows || []).forEach((r, idx) => {
              rows.push([
                rowDateLabel,
                String(idx + 1),
                r.tahap || "-",
                r.jenisMenu || "-",
                r.namaMenuOlahan || "-",
                r.jumlahProduksi || "-",
                r.mulaiPukul || "-",
                r.mulaiSuhu || "-",
                r.selesaiPukul || "-",
                r.selesaiSuhu || "-",
                r.durasiMenit || "-",
                r.suhuRuang || "-",
                r.keterangan || "-",
                r.parafChecked ? "Terverifikasi" : "-",
              ]);
            });
          });
          worksheets.push({
            id: `sop_pendinginan_${plan.id}`,
            title: `Pencatatan Suhu & Pendinginan Makanan — ${sasaranLabel}`,
            sasaranLabel,
            subLabel: `${targetDates.length} Tanggal · ${activeMonthName} ${activeYear}`,
            columns,
            rows,
          });
        } else if (subTab === "sampel") {
          const columns = [
            "Tanggal",
            "Pengantaran",
            "Nama Petugas",
            "Nama Makanan",
            "Paraf",
          ];
          const rows = filteredMultiDates.flatMap((dStr, idx) =>
            getSampelRowsForDate(plan.id, dStr, idx).map(({ row: r }) => [
              r.tanggalLabel || formatIndonesianDate(dStr),
              r.pengantaran || "-",
              (r.namaPetugas || "-").replace(/\n/g, " | "),
              r.namaMakanan || "-",
              r.parafChecked ? "Terverifikasi" : "Belum",
            ])
          );
          worksheets.push({
            id: `sop_sampel_${plan.id}`,
            title: `Pengambilan Sampel (Lamp. 2) — ${sasaranLabel}`,
            sasaranLabel,
            subLabel: `${filteredMultiDates.length} Hari (${rows.length} Baris Kloter) · ${activeMonthName} ${activeYear}`,
            columns,
            rows,
          });
        } else if (subTab === "penyimpanan") {
          const columns = [
            "Kode Identitas Makanan",
            "Jumlah Sampel",
            "OK",
            "NOK",
            "Penanggung Jawab",
            "Masuk Tgl",
            "Masuk Jam",
            "Keluar Tgl",
            "Keluar Jam",
          ];
          const rows = filteredMultiDates.map((dStr) => {
            const r = getPenyimpananRow(plan.id, dStr);
            return [
              r.kodeIdentitas || "-",
              r.jumlahSampel || "-",
              r.kondisi === "OK" ? "✓" : "",
              r.kondisi === "NOK" ? "✓" : "",
              r.namaPenanggungJawab || "-",
              r.masukTanggal || "-",
              r.masukJam || "-",
              r.keluarTanggal || "-",
              r.keluarJam || "-",
            ];
          });
          worksheets.push({
            id: `sop_chiller_${plan.id}`,
            title: `Penyimpanan Sampel (Chiller) — ${sasaranLabel}`,
            sasaranLabel,
            subLabel: `${filteredMultiDates.length} Hari · ${activeMonthName} ${activeYear}`,
            columns,
            rows,
          });
        } else {
          const isMasak = subTab === "suhu_masak";
          const columns = ["Tanggal", "Nama Makanan", "Suhu Makanan (°C)", "Paraf"];
          const rows = filteredMultiDates.flatMap((dStr) => {
            const rec = getSuhuRecord(subTab, plan.id, dStr);
            const rowDateLabel = rec.tanggalLabel || formatIndonesianDate(dStr);
            return rec.rows.map((r, rIdx) => [
              rIdx === 0 ? rowDateLabel : "",
              r.namaMakanan || "-",
              r.suhu || "-",
              rIdx === 0 ? (rec.parafChecked ? "Terverifikasi" : "-") : "",
            ]);
          });
          worksheets.push({
            id: `sop_${subTab}_${plan.id}`,
            title: `${
              isMasak ? "Laporan Suhu Makanan Masak" : "Laporan Suhu Makanan Masuk Ompreng"
            } — ${sasaranLabel}`,
            sasaranLabel,
            subLabel: `${filteredMultiDates.length} Hari · ${activeMonthName} ${activeYear}`,
            columns,
            rows,
          });
        }
      });
    });

    const formNames = selectedSubTabs.map((t) => SOP_TAB_LABELS[t]).join(" + ");
    const sasaranSummary = selectedPlans.map((p) => p.title).join(" + ") || "Umum";
    const archive: SavedDocArchive = {
      id: `sop_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      source: "sop",
      subType: selectedSubTabs.join("+"),
      title: `Form SOP (${formNames}) — ${sasaranSummary}`,
      periodeLabel: `${activeMonthName} ${activeYear}`,
      sppgName: profile.namaLembaga || "",
      idSppg: profile.idSPPG || "",
      sasaranSummary,
      savedAt: new Date().toISOString(),
      selectedPlanIds: [...selectedPlanIds],
      selectedSubTabs: [...selectedSubTabs],
      worksheets,
    };

    onSaveToArchive?.(archive);
    try {
      const ok = await saveSync?.onSaveNow?.();
      if (ok === false) {
        setSopSaveError(NOTIF_MESSAGES.GENERAL_SAVE_ERROR);
      } else {
        setSavedArchiveNotice(NOTIF_MESSAGES.SOP_SAVE_SUCCESS);
      }
    } catch {
      setSopSaveError(NOTIF_MESSAGES.GENERAL_SAVE_ERROR);
    }
  };

  // --- EXCEL EXPORT ---
  const multiSheetCount = useMemo(() => {
    let total = 0;
    selectedSubTabs.forEach((tab) => {
      if (tab === "organoleptik" || tab === "pemorsian" || tab === "pendinginan") {
        total += selectedPlans.length * (organoPrintAll ? activeDates.length : 1);
      } else {
        total += selectedPlans.length;
      }
    });
    return total;
  }, [selectedSubTabs, selectedPlans.length, organoPrintAll, activeDates.length]);

  const currentDocFilename =
    selectedSubTabs.length === 1 && selectedPlans.length === 1
      ? activeSubTab === "organoleptik"
        ? `SOP_Uji_Organoleptik_${organoPrintAll ? defaultMonth : effectiveOrganoDate}`
        : activeSubTab === "pemorsian"
        ? `SOP_Checklist_Pemorsian_MBG_${organoPrintAll ? defaultMonth : effectiveOrganoDate}`
        : activeSubTab === "pendinginan"
        ? `SOP_Suhu_Pendinginan_Makanan_${organoPrintAll ? defaultMonth : effectiveOrganoDate}`
        : activeSubTab === "sampel"
        ? `SOP_Checklist_Sampel_Makanan_${defaultMonth}`
        : activeSubTab === "penyimpanan"
        ? `SOP_Penyimpanan_Sampel_Chiller_${defaultMonth}`
        : activeSubTab === "suhu_masak"
        ? `SOP_Laporan_Suhu_Makanan_Masak_${defaultMonth}`
        : `SOP_Laporan_Suhu_Masuk_Ompreng_${defaultMonth}`
      : `SOP_Gabungan_${selectedPlans.length}_Sasaran_${defaultMonth}`;

  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();
    const usedNames = new Set<string>();
    const makeSheetName = (raw: string, idx: number) => {
      const cleaned = raw.replace(/[\\/?*[\]:]/g, " ").replace(/\s+/g, " ").trim();
      let candidate = (cleaned || `SOP ${idx + 1}`).slice(0, 31);
      if (usedNames.has(candidate)) {
        const tag = `_${idx + 1}`;
        candidate = `${candidate.slice(0, 31 - tag.length)}${tag}`;
      }
      usedNames.add(candidate);
      return candidate;
    };

    let sheetCounter = 0;

    selectedSubTabs.forEach((subTab) => {
      selectedPlans.forEach((plan) => {
        if (subTab === "organoleptik") {
          const targetDates = organoPrintAll ? activeDates : [effectiveOrganoDate];
          const rows: any[][] = [
            ["LAMPIRAN 3 - CHECKLIST UJI ORGANOLEPTIK"],
            ["Kelompok Sasaran", `${plan.title} (${plan.dietType})`],
            ["Nama SPPG", profile.namaLembaga || "-", "ID SPPG", profile.idSPPG || "-"],
            ["Bulan / Tahun", `${activeMonthName} ${activeYear}`],
            [],
            [
              "Hari / Tanggal",
              "No",
              "Nama Hidangan",
              "Rasa (1-5)",
              "Warna (1-5)",
              "Aroma (1-5)",
              "Tekstur (1-5)",
              "Waktu Uji",
              "Ket",
              "Kesimpulan Menu MBG",
            ],
          ];
          targetDates.forEach((dStr) => {
            const rec = getOrganoDayRecord(plan.id, dStr);
            const kesimpulanText =
              rec.kesimpulan === "aman"
                ? "Aman dikonsumsi"
                : rec.kesimpulan === "tidak_aman"
                ? "Tidak aman dikonsumsi"
                : "Aman/Tidak aman dikonsumsi";
            (rec.rows || []).forEach((r, idx) => {
              rows.push([
                rec.tanggalLabel || formatIndonesianDate(dStr),
                idx + 1,
                r.namaHidangan,
                r.rasa,
                r.warna,
                r.aroma,
                r.tekstur,
                r.waktuUji,
                r.ket,
                idx === 0 ? kesimpulanText : "",
              ]);
            });
          });
          const ws = XLSX.utils.aoa_to_sheet(rows);
          ws["!cols"] = [
            { wch: 26 },
            { wch: 5 },
            { wch: 30 },
            { wch: 11 },
            { wch: 11 },
            { wch: 11 },
            { wch: 11 },
            { wch: 24 },
            { wch: 14 },
            { wch: 24 },
          ];
          const name = makeSheetName(`Organo ${plan.title}`, sheetCounter++);
          XLSX.utils.book_append_sheet(wb, ws, name);
        } else if (subTab === "sampel") {
          const sMeta = sopData.sampelMetaByPlan?.[plan.id] || {};
          const rows: any[][] = [
            ["LAMPIRAN 2 - CHECKLIST SAMPEL MAKANAN"],
            ["Kelompok Sasaran", sMeta.kelompokSasaranLabel || `${plan.title} (${plan.dietType})`],
            ["Nama SPPG", sMeta.namaSppg || profile.namaLembaga || "-"],
            ["ID SPPG", sMeta.idSppg || profile.idSPPG || "-"],
            ["Periode (Bulan)", sMeta.periodeBulan || activeMonthName, "Tahun", sMeta.tahun || activeYear],
            [],
            ["Tanggal", "Pengantaran", "Nama Petugas", "Nama Makanan", "Paraf (Pengawas Gizi/Ka SPPG)"],
          ];
          filteredMultiDates.forEach((dStr, idx) => {
            getSampelRowsForDate(plan.id, dStr, idx).forEach(({ row }) => {
              rows.push([
                row.tanggalLabel || formatIndonesianDate(dStr),
                row.pengantaran || "",
                row.namaPetugas || "",
                row.namaMakanan || "",
                row.parafChecked ? "Terverifikasi" : "",
              ]);
            });
          });
          const ws = XLSX.utils.aoa_to_sheet(rows);
          ws["!cols"] = [{ wch: 26 }, { wch: 20 }, { wch: 28 }, { wch: 42 }, { wch: 24 }];
          const name = makeSheetName(`Sampel ${plan.title}`, sheetCounter++);
          XLSX.utils.book_append_sheet(wb, ws, name);
        } else if (subTab === "penyimpanan") {
          const pMeta = sopData.penyimpananMetaByPlan?.[plan.id] || {};
          const rows: any[][] = [
            ["FORM PENYIMPANAN SAMPEL MAKANAN (CHILLER)"],
            ["Kelompok Sasaran", pMeta.kelompokSasaranLabel || `${plan.title} (${plan.dietType})`],
            ["Bulan", pMeta.bulanLabel || activeMonthName, "Tahun", pMeta.tahunLabel || activeYear, "ID SPPG", profile.idSPPG || "-"],
            ["Nama SPPG", pMeta.sppgInfoLabel || profile.namaLembaga || "-"],
            [],
            [
              "Kode Identitas Makanan",
              "Jumlah Sampel",
              "Kondisi OK",
              "Kondisi NOK",
              "Nama Penanggung Jawab",
              "Masuk Chiler - Tanggal",
              "Masuk Chiler - Jam",
              "Keluar Chiler - Tanggal",
              "Keluar Chiler - Jam",
            ],
          ];
          filteredMultiDates.forEach((dStr) => {
            const row = getPenyimpananRow(plan.id, dStr);
            rows.push([
              row.kodeIdentitas || "",
              row.jumlahSampel || "",
              row.kondisi === "OK" ? "✓" : "",
              row.kondisi === "NOK" ? "✓" : "",
              row.namaPenanggungJawab || "",
              row.masukTanggal || "",
              row.masukJam || "",
              row.keluarTanggal || "",
              row.keluarJam || "",
            ]);
          });
          const ws = XLSX.utils.aoa_to_sheet(rows);
          ws["!cols"] = [
            { wch: 44 },
            { wch: 15 },
            { wch: 11 },
            { wch: 12 },
            { wch: 30 },
            { wch: 18 },
            { wch: 14 },
            { wch: 18 },
            { wch: 14 },
          ];
          const name = makeSheetName(`Chiller ${plan.title}`, sheetCounter++);
          XLSX.utils.book_append_sheet(wb, ws, name);
        } else if (subTab === "pemorsian") {
          const targetDates = organoPrintAll ? activeDates : [effectiveOrganoDate];
          const rows: any[][] = [
            ["LAMPIRAN 2 - FORMULIR CHECKLIST PEMORSIAN DAN BERAT PORSI MBG"],
            ["Kelompok Sasaran", `${plan.title} (${plan.dietType})`],
            ["Nama SPPG", profile.namaLembaga || "-", "ID SPPG", profile.idSPPG || "-"],
            ["Bulan / Tahun", `${activeMonthName} ${activeYear}`],
            [],
            [
              "Hari / Tanggal",
              "Komponen Menu",
              "Standar Gramasi (gr)",
              "Sampel 1 (gr)",
              "Sampel 2 (gr)",
              "Sampel 3 (gr)",
              "Rata-Rata (gr)",
              "Keterangan / Kesesuaian",
            ],
          ];
          targetDates.forEach((dStr) => {
            const rec = getPemorsianDayRecord(plan.id, dStr);
            const rowDateLabel = rec.tanggalLabel || formatIndonesianDate(dStr);
            (rec.rows || []).forEach((r) => {
              rows.push([
                rowDateLabel,
                r.komponenMenu || "",
                r.standarGramasi || "",
                r.sampel1 || "",
                r.sampel2 || "",
                r.sampel3 || "",
                r.rataRata || "",
                r.keterangan || "",
              ]);
            });
          });
          const ws = XLSX.utils.aoa_to_sheet(rows);
          ws["!cols"] = [
            { wch: 24 },
            { wch: 30 },
            { wch: 18 },
            { wch: 13 },
            { wch: 13 },
            { wch: 13 },
            { wch: 14 },
            { wch: 24 },
          ];
          const name = makeSheetName(`Pemorsian ${plan.title}`, sheetCounter++);
          XLSX.utils.book_append_sheet(wb, ws, name);
        } else if (subTab === "pendinginan") {
          const targetDates = organoPrintAll ? activeDates : [effectiveOrganoDate];
          const rows: any[][] = [
            ["FORMULIR PENCATATAN SUHU DAN WAKTU PENDINGINAN MAKANAN"],
            ["Kelompok Sasaran", `${plan.title} (${plan.dietType})`],
            ["Nama SPPG", profile.namaLembaga || "-", "ID SPPG", profile.idSPPG || "-"],
            ["Bulan / Tahun", `${activeMonthName} ${activeYear}`],
            [],
            [
              "Tanggal Produksi",
              "No.",
              "Tahap",
              "Jenis Menu",
              "Nama Menu / Olahan",
              "Jumlah Produksi",
              "Mulai Resting - Pukul",
              "Mulai Resting - Suhu (°C)",
              "Selesai Resting - Pukul",
              "Selesai Resting - Suhu (°C)",
              "Total Durasi Resting (menit)",
              "Suhu Ruang (°C)",
              "Keterangan / Tindakan Koreksi",
              "Paraf",
            ],
          ];
          targetDates.forEach((dStr) => {
            const rec = getPendinginanDayRecord(plan.id, dStr);
            const rowDateLabel = rec.tanggalLabel || formatIndonesianDate(dStr);
            (rec.rows || []).forEach((r, idx) => {
              rows.push([
                rowDateLabel,
                idx + 1,
                r.tahap || "",
                r.jenisMenu || "",
                r.namaMenuOlahan || "",
                r.jumlahProduksi || "",
                r.mulaiPukul || "",
                r.mulaiSuhu || "",
                r.selesaiPukul || "",
                r.selesaiSuhu || "",
                r.durasiMenit || "",
                r.suhuRuang || "",
                r.keterangan || "",
                r.parafChecked ? "Terverifikasi" : "",
              ]);
            });
          });
          rows.push([]);
          rows.push(["RUJUKAN STANDAR SOP PENDINGINAN MAKANAN (MBG / BGN & PERMENKES JASABOGA)"]);
          PENDINGINAN_SOP_REFERENCE_ITEMS.forEach((ref) => {
            rows.push([ref.label, "", "", ref.standard]);
          });
          const ws = XLSX.utils.aoa_to_sheet(rows);
          ws["!cols"] = [
            { wch: 24 },
            { wch: 5 },
            { wch: 8 },
            { wch: 14 },
            { wch: 30 },
            { wch: 16 },
            { wch: 14 },
            { wch: 14 },
            { wch: 14 },
            { wch: 14 },
            { wch: 16 },
            { wch: 14 },
            { wch: 28 },
            { wch: 14 },
          ];
          const name = makeSheetName(`Pendinginan ${plan.title}`, sheetCounter++);
          XLSX.utils.book_append_sheet(wb, ws, name);
        } else {
          const isMasak = subTab === "suhu_masak";
          const suhuMeta = sopData.suhuMetaByKey?.[`${subTab}__${plan.id}`] || {};
          const rows: any[][] = [
            [
              isMasak
                ? "LAPORAN SUHU MAKANAN MASAK"
                : "LAPORAN SUHU MAKANAN MASUK OMPRENG",
            ],
            ["Kelompok Sasaran", suhuMeta.kelompokSasaranLabel || `${plan.title} (${plan.dietType})`],
            ["Bulan", suhuMeta.bulanLabel || `${activeMonthName} ${activeYear}`, "ID SPPG", profile.idSPPG || "-"],
            ["Nama SPPG", profile.namaLembaga || "-"],
            [],
            ["Tanggal", "Nama Makanan", "Suhu Makanan (°C)", "Paraf"],
          ];
          filteredMultiDates.forEach((dStr) => {
            const rec = getSuhuRecord(subTab, plan.id, dStr);
            const rowDateLabel = rec.tanggalLabel || formatIndonesianDate(dStr);
            rec.rows.forEach((r, rIdx) => {
              rows.push([
                rIdx === 0 ? rowDateLabel : "",
                r.namaMakanan || "",
                r.suhu || "",
                rIdx === 0 ? (rec.parafChecked ? "Terverifikasi" : "") : "",
              ]);
            });
          });
          const ws = XLSX.utils.aoa_to_sheet(rows);
          ws["!cols"] = [{ wch: 24 }, { wch: 38 }, { wch: 18 }, { wch: 18 }];
          const name = makeSheetName(
            `${isMasak ? "Suhu Masak" : "Suhu Ompreng"} ${plan.title}`,
            sheetCounter++
          );
          XLSX.utils.book_append_sheet(wb, ws, name);
        }
      });
    });

    XLSX.writeFile(wb, `${currentDocFilename}.xlsx`);
  };

  // --- WORD (.DOCX) PREVIEW & DOWNLOAD ---
  const handleExportWord = async (
    targetPaperSize: WordPaperSize,
    targetOrientation: WordOrientation
  ) => {
    const sheets: FormSopWordSheet[] = [];
    const kotaText = ttdConfig.kotaTTD || profile.kabKota || "";

    selectedSubTabs.forEach((subTab) => {
      selectedPlans.forEach((plan) => {
        if (subTab === "organoleptik") {
          const targetDates = organoPrintAll ? activeDates : [effectiveOrganoDate];
          targetDates.forEach((dStr) => {
            const rec = getOrganoDayRecord(plan.id, dStr);
            const dt = parseLocalDate(dStr);
            const formattedDate = rec.tanggalLabel ?? formatIndonesianDate(dStr);
            const signDateText = dt
              ? `${String(dt.getDate()).padStart(2, "0")} ${INDONESIAN_MONTHS[dt.getMonth()]} ${dt.getFullYear()}`
              : formattedDate;
            sheets.push({
              type: "organoleptik",
              lampiranLabel: rec.lampiranLabel,
              kelompokSasaranLabel: rec.kelompokSasaranLabel,
              planTitle: plan.title,
              dietType: plan.dietType,
              formattedDate,
              signDateText,
              signLocationDateLabel: rec.signLocationDateLabel,
              kotaText,
              namaPemeriksa: rec.namaPemeriksa || "",
              tempatPemeriksaan: rec.tempatPemeriksaan || "",
              namaTempatPemeriksa: rec.namaTempatPemeriksa || "",
              waktuJam: rec.waktuJam || "",
              zonaWaktu: rec.zonaWaktu || "WITA",
              kesimpulan: rec.kesimpulan || "belum",
              rows: (rec.rows || []).map((r) => ({
                namaHidangan: r.namaHidangan || "",
                rasa: r.rasa || "",
                warna: r.warna || "",
                aroma: r.aroma || "",
                tekstur: r.tekstur || "",
                waktuUji: r.waktuUji || "",
                ket: r.ket || "",
              })),
              sigMode: organoSigMode,
              petugasJabatan: rec.jabatanPemeriksa ?? (ttdConfig.jabatanAhliGizi || "Pengawas Gizi"),
              petugasTtdImage: ttdConfig.ttdImageAhliGizi,
              petugasTtdDims: ahliGiziTtdDims,
            });
          });
        } else if (subTab === "pemorsian") {
          const targetDates = organoPrintAll ? activeDates : [effectiveOrganoDate];
          targetDates.forEach((dStr) => {
            const rec = getPemorsianDayRecord(plan.id, dStr);
            const dt = parseLocalDate(dStr);
            const formattedDate = rec.tanggalLabel ?? formatIndonesianDate(dStr);
            const signDateText = dt
              ? `${String(dt.getDate()).padStart(2, "0")} ${INDONESIAN_MONTHS[dt.getMonth()]} ${dt.getFullYear()}`
              : formattedDate;
            sheets.push({
              type: "pemorsian",
              lampiranLabel: rec.lampiranLabel,
              kelompokSasaranLabel: rec.kelompokSasaranLabel,
              planTitle: plan.title,
              dietType: plan.dietType,
              formattedDate,
              signDateText,
              namaSppg: rec.namaSppg || "",
              idSppg: rec.idSppg || "",
              siklusMenu: rec.siklusMenu || "",
              pemeriksaPrefix: rec.pemeriksaPrefix,
              namaPemeriksa: rec.namaPemeriksa || "",
              rows: (rec.rows || []).map((r) => ({
                komponenMenu: r.komponenMenu || "",
                standarGramasi: r.standarGramasi || "",
                sampel1: r.sampel1 || "",
                sampel2: r.sampel2 || "",
                sampel3: r.sampel3 || "",
                rataRata: r.rataRata || "",
                keterangan: r.keterangan || "",
              })),
              sigMode: pemorsianSigMode,
              petugasJabatan: rec.jabatanPemeriksa ?? (ttdConfig.jabatanAhliGizi || "Pengawas Gizi"),
              petugasTtdImage: ttdConfig.ttdImageAhliGizi,
              petugasTtdDims: ahliGiziTtdDims,
            });
          });
        } else if (subTab === "pendinginan") {
          const targetDates = organoPrintAll ? activeDates : [effectiveOrganoDate];
          targetDates.forEach((dStr) => {
            const rec = getPendinginanDayRecord(plan.id, dStr);
            const targetPmCount = resolvedMenuByPlanAndDate[plan.id]?.[dStr]?.pmCount || 0;
            sheets.push({
              type: "pendinginan",
              kelompokSasaranLabel: rec.kelompokSasaranLabel,
              planTitle: plan.title,
              dietType: plan.dietType,
              targetPmCount,
              formattedDate: rec.tanggalLabel ?? formatIndonesianDate(dStr),
              namaSppg: rec.namaSppg || "",
              petugas: rec.petugas || "",
              verifikator: rec.verifikator || "",
              sopReferences: PENDINGINAN_SOP_REFERENCE_ITEMS,
              rows: (rec.rows || []).map((r) => ({
                tahap: r.tahap || "",
                jenisMenu: r.jenisMenu || "",
                namaMenuOlahan: r.namaMenuOlahan || "",
                jumlahProduksi: r.jumlahProduksi || "",
                mulaiPukul: r.mulaiPukul || "",
                mulaiSuhu: r.mulaiSuhu || "",
                selesaiPukul: r.selesaiPukul || "",
                selesaiSuhu: r.selesaiSuhu || "",
                durasiMenit: r.durasiMenit || "",
                suhuRuang: r.suhuRuang || "",
                keterangan: r.keterangan || "",
                parafChecked: Boolean(r.parafChecked),
              })),
              parafTtdImage: ttdConfig.ttdImageAhliGizi,
              sigMode: pendinginanSigMode,
              juruMasakNama: rec.juruMasakNama || "",
              juruMasakTtdImage: ttdConfig.ttdImageChef,
              juruMasakTtdDims: chefTtdDims,
              ahliGiziNama: rec.ahliGiziNama || "",
              ahliGiziTtdImage: ttdConfig.ttdImageAhliGizi,
              ahliGiziTtdDims: ahliGiziTtdDims,
              kepalaSppgNama: rec.kepalaSppgNama || "",
              kepalaSppgTtdImage: ttdConfig.ttdImageKepala,
              kepalaSppgTtdDims: kepalaTtdDims,
            });
          });
        } else if (subTab === "sampel") {
          const sMeta = sopData.sampelMetaByPlan?.[plan.id] || {};
          const rows = filteredMultiDates.flatMap((dStr, idx) =>
            getSampelRowsForDate(plan.id, dStr, idx).map(({ row }) => ({
              tanggalLabel: row.tanggalLabel ?? formatIndonesianDate(dStr),
              pengantaran: row.pengantaran || "",
              namaPetugas: row.namaPetugas || "",
              namaMakanan: row.namaMakanan || "",
              parafChecked: Boolean(row.parafChecked),
            }))
          );
          sheets.push({
            type: "sampel",
            lampiranLabel: sMeta.lampiranLabel,
            kelompokSasaranLabel: sMeta.kelompokSasaranLabel,
            namaSppgOverride: sMeta.namaSppg,
            idSppgOverride: sMeta.idSppg,
            nomorFullOverride: sMeta.nomorFull,
            planTitle: plan.title,
            dietType: plan.dietType,
            nomorPrefix: sopData.sampelNomorPrefix ?? "",
            activeMonthRoman,
            activeMonthName: sMeta.periodeBulan ?? activeMonthName,
            activeYear: sMeta.tahun ?? activeYear,
            rows,
            parafTtdImage: ttdConfig.ttdImageAhliGizi,
          });
        } else if (subTab === "penyimpanan") {
          const pMeta = sopData.penyimpananMetaByPlan?.[plan.id] || {};
          const rows = filteredMultiDates.map((dStr) => {
            const row = getPenyimpananRow(plan.id, dStr);
            return {
              kodeIdentitas: row.kodeIdentitas || "",
              jumlahSampel: row.jumlahSampel || "",
              kondisi: row.kondisi || "",
              namaPenanggungJawab: row.namaPenanggungJawab || "",
              masukTanggal: row.masukTanggal || "",
              masukJam: row.masukJam || "",
              keluarTanggal: row.keluarTanggal || "",
              keluarJam: row.keluarJam || "",
            };
          });
          sheets.push({
            type: "penyimpanan",
            kelompokSasaranLabel: pMeta.kelompokSasaranLabel,
            sppgInfoLabel: pMeta.sppgInfoLabel,
            planTitle: plan.title,
            dietType: plan.dietType,
            activeMonthName: pMeta.bulanLabel ?? activeMonthName,
            activeYear: pMeta.tahunLabel ?? activeYear,
            rows,
            sigMode: penyimpananSigMode,
            verifikatorPrefix: penyimpananVerifikatorPrefix,
            verifikatorJabatan: pMeta.verifikatorJabatan ?? verifikatorSigner.jabatan,
            verifikatorNama: pMeta.verifikatorNama ?? verifikatorSigner.nama,
            verifikatorTtdImage: verifikatorSigner.ttdImage,
            verifikatorTtdDims: verifikatorSigner.dimensions,
          });
        } else {
          const suhuMeta = sopData.suhuMetaByKey?.[`${subTab}__${plan.id}`] || {};
          const groups = filteredMultiDates.map((dStr) => {
            const rec = getSuhuRecord(subTab, plan.id, dStr);
            return {
              tanggalLabel: rec.tanggalLabel ?? formatIndonesianDate(dStr),
              parafChecked: rec.parafChecked,
              rows: rec.rows.map((r) => ({
                namaMakanan: r.namaMakanan || "",
                suhu: r.suhu || "",
              })),
            };
          });
          sheets.push({
            type: subTab,
            bulanLabel: suhuMeta.bulanLabel,
            kelompokSasaranLabel: suhuMeta.kelompokSasaranLabel,
            planTitle: plan.title,
            dietType: plan.dietType,
            activeMonthName,
            activeYear,
            groups,
            parafTtdImage: ttdConfig.ttdImageAhliGizi,
            sigMode: suhuSigMode,
            verifikatorJabatan: suhuMeta.verifikatorJabatan ?? suhuVerifikatorSigner.jabatan,
            verifikatorNama: suhuMeta.verifikatorNama ?? suhuVerifikatorSigner.nama,
            verifikatorTtdImage: suhuVerifikatorSigner.ttdImage,
            verifikatorTtdDims: suhuVerifikatorSigner.dimensions,
          });
        }
      });
    });

    return generateFormSopDocxBlob({
      sheets,
      includeKop: showKop,
      showDigitalTtd,
      filenameRaw: currentDocFilename,
      profile,
      kopLines: [kopLine1, kopLine2, kopLine3, kopLine4],
      leftLogo,
      rightLogo,
      kopConfig,
      paperSize: targetPaperSize,
      orientation: targetOrientation,
    });
  };

  // --- RENDER SINGLE ORGANOLEPTIK PAGE (exact Gambar 1 layout, plan-scoped) ---
  const renderOrganoleptikSheet = (
    plan: MasterMenuPlan,
    dateStr: string,
    isPageBreak: boolean
  ) => {
    const rec = getOrganoDayRecord(plan.id, dateStr);
    const rows = rec.rows || [];
    const sheetLocked = isLocked || isDateStringLocked(dateStr);
    const formattedDateFull = formatIndonesianDate(dateStr);
    const dateOnlyForSign = (() => {
      const dt = parseLocalDate(dateStr);
      if (!dt) return formattedDateFull;
      return `${String(dt.getDate()).padStart(2, "0")} ${INDONESIAN_MONTHS[dt.getMonth()]} ${dt.getFullYear()}`;
    })();
    const kotaText = ttdConfig.kotaTTD || profile.kabKota || "";

    return (
      <div
        key={`org_${plan.id}_${dateStr}`}
        className={`bg-white text-black mx-auto w-full max-w-[215mm] ${
          isPageBreak
            ? "print:break-before-page pt-8 border-t-2 border-dashed border-slate-300 print:border-t-0 print:pt-0 mt-8 print:mt-0"
            : ""
        }`}
        style={{ fontFamily: "Arial, Helvetica, sans-serif" }}
      >
        {showKop && (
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
            docKey="sop"
          />
        )}

        <div className="flex items-center justify-between gap-2 mb-1">
          <input
            type="text"
            disabled={sheetLocked}
            value={rec.lampiranLabel ?? "Lampiran 3."}
            onChange={(e) =>
              updateOrganoDay(plan.id, dateStr, (r) => ({ ...r, lampiranLabel: e.target.value }))
            }
            className="w-40 bg-transparent text-[11px] font-bold text-black border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none print:border-none disabled:opacity-75 disabled:cursor-not-allowed"
            placeholder="Lampiran 3."
          />
          <div className="inline-flex items-center gap-1 text-[10.5px] font-bold uppercase text-slate-700 print:text-black">
            <span>Kelompok Sasaran:</span>
            <input
              type="text"
              disabled={sheetLocked}
              value={rec.kelompokSasaranLabel ?? `${plan.title} (${plan.dietType})`}
              onChange={(e) =>
                updateOrganoDay(plan.id, dateStr, (r) => ({
                  ...r,
                  kelompokSasaranLabel: e.target.value,
                }))
              }
              className="min-w-[160px] text-right bg-transparent uppercase text-[10.5px] font-bold text-slate-700 print:text-black border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none print:border-none disabled:opacity-75 disabled:cursor-not-allowed"
            />
          </div>
        </div>
        <h2 className="text-center text-[13px] font-bold uppercase tracking-wide mb-4">
          CHECKLIST UJI ORGANOLEPTIK
        </h2>

        {/* Metadata Block matching Gambar 1 */}
        <div className="space-y-1 text-[11px] mb-3 max-w-2xl">
          <div className="flex items-center gap-2">
            <span className="w-44 shrink-0">Nama Pemeriksa</span>
            <span>:</span>
            <input
              type="text"
              disabled={sheetLocked}
              value={rec.namaPemeriksa || ""}
              onChange={(e) =>
                updateOrganoDay(plan.id, dateStr, (r) => ({ ...r, namaPemeriksa: e.target.value }))
              }
              className="flex-1 bg-transparent border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none py-0.5 text-[11px] text-black print:border-none disabled:opacity-75 disabled:cursor-not-allowed"
              placeholder={profile.namaAhliGizi || "Nama Ahli Gizi / Pemeriksa"}
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="w-44 shrink-0">Tempat Pemeriksaan</span>
            <span>:</span>
            <input
              type="text"
              disabled={sheetLocked}
              value={rec.tempatPemeriksaan || ""}
              onChange={(e) =>
                updateOrganoDay(plan.id, dateStr, (r) => ({
                  ...r,
                  tempatPemeriksaan: e.target.value,
                }))
              }
              className="flex-1 bg-transparent border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none py-0.5 text-[11px] text-black print:border-none disabled:opacity-75 disabled:cursor-not-allowed"
              placeholder={profile.namaLembaga || "Nama SPPG"}
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="w-44 shrink-0">Nama Tempat Pemeriksa</span>
            <span>:</span>
            <input
              type="text"
              disabled={sheetLocked}
              value={rec.namaTempatPemeriksa || ""}
              onChange={(e) =>
                updateOrganoDay(plan.id, dateStr, (r) => ({
                  ...r,
                  namaTempatPemeriksa: e.target.value,
                }))
              }
              className="flex-1 bg-transparent border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none py-0.5 text-[11px] text-black print:border-none disabled:opacity-75 disabled:cursor-not-allowed"
              placeholder="Ruang Ahli Gizi"
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="w-44 shrink-0">Hari/Tanggal Pemeriksa</span>
            <span>:</span>
            <input
              type="text"
              disabled={sheetLocked}
              value={rec.tanggalLabel ?? formattedDateFull}
              onChange={(e) =>
                updateOrganoDay(plan.id, dateStr, (r) => ({ ...r, tanggalLabel: e.target.value }))
              }
              className="flex-1 bg-transparent border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none py-0.5 text-[11px] font-medium text-black print:border-none disabled:opacity-75 disabled:cursor-not-allowed"
              placeholder={formattedDateFull}
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="w-44 shrink-0">Waktu Pemeriksa</span>
            <span>:</span>
            <div className="inline-flex items-center gap-1.5">
              <input
                type="text"
                disabled={sheetLocked}
                value={rec.waktuJam || ""}
                onChange={(e) =>
                  updateOrganoDay(plan.id, dateStr, (r) => ({ ...r, waktuJam: e.target.value }))
                }
                placeholder="   :   "
                className="w-20 bg-transparent border-b border-slate-300 focus:border-indigo-500 focus:outline-none py-0.5 text-[11px] text-center tabular-nums print:border-none disabled:opacity-75 disabled:cursor-not-allowed"
              />
              <select
                disabled={sheetLocked}
                value={rec.zonaWaktu || "WITA"}
                onChange={(e) =>
                  updateOrganoDay(plan.id, dateStr, (r) => ({
                    ...r,
                    zonaWaktu: e.target.value as "WIB" | "WITA" | "WIT",
                  }))
                }
                className="bg-transparent text-[11px] font-medium focus:outline-none print:appearance-none disabled:opacity-75 disabled:cursor-not-allowed"
              >
                <option value="WITA">WITA</option>
                <option value="WIB">WIB</option>
                <option value="WIT">WIT</option>
              </select>
            </div>
          </div>
        </div>

        {/* Main Organoleptik Table (exact Gambar 1 columns) */}
        <div className="overflow-x-auto">
          <table className="w-full border-collapse border border-black text-[11px] text-black">
            <thead>
              <tr>
                <th
                  rowSpan={2}
                  className="border border-black px-2 py-1.5 text-center font-bold w-9"
                >
                  No
                </th>
                <th
                  rowSpan={2}
                  className="border border-black px-2 py-1.5 text-center font-bold min-w-[180px]"
                >
                  Nama Hidangan
                </th>
                <th
                  colSpan={4}
                  className="border border-black px-2 py-1 text-center font-bold"
                >
                  Hasil Pemeriksaan
                  <div className="font-normal text-[10px]">(diberi skor 1-5)</div>
                </th>
                <th
                  rowSpan={2}
                  className="border border-black px-2 py-1.5 text-center font-bold w-40 leading-tight"
                >
                  Sebelum Pengantaran/ Tiba di Lokasi/ Sebelum Dikonsumsi
                </th>
                <th
                  rowSpan={2}
                  className="border border-black px-2 py-1.5 text-center font-bold w-24"
                >
                  Ket
                </th>
                <th className="border border-black px-1 py-1 text-center w-8 no-print bg-slate-50" rowSpan={2}>
                  ×
                </th>
              </tr>
              <tr>
                <th className="border border-black px-1.5 py-1 text-center font-normal text-[10px] w-12">
                  Rasa
                </th>
                <th className="border border-black px-1.5 py-1 text-center font-normal text-[10px] w-12">
                  Warna
                </th>
                <th className="border border-black px-1.5 py-1 text-center font-normal text-[10px] w-12">
                  Aroma
                </th>
                <th className="border border-black px-1.5 py-1 text-center font-normal text-[10px] w-12">
                  Tekstur
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rIdx) => (
                <tr key={row.id || rIdx}>
                  <td className="border border-black px-1.5 py-1.5 text-center tabular-nums">
                    {rIdx + 1}
                  </td>
                  <td className="border border-black px-2 py-1">
                    <input
                      type="text"
                      disabled={sheetLocked}
                      value={row.namaHidangan}
                      onChange={(e) =>
                        updateOrganoRow(plan.id, dateStr, rIdx, { namaHidangan: e.target.value })
                      }
                      className="w-full bg-transparent text-[11px] text-black focus:outline-none focus:bg-indigo-50/40 px-1 py-0.5 disabled:opacity-75 disabled:cursor-not-allowed"
                      placeholder=""
                    />
                  </td>
                  {(["rasa", "warna", "aroma", "tekstur"] as const).map((field) => (
                    <td key={field} className="border border-black p-0.5 text-center">
                      <select
                        disabled={sheetLocked}
                        value={row[field]}
                        onChange={(e) =>
                          updateOrganoRow(plan.id, dateStr, rIdx, { [field]: e.target.value })
                        }
                        className="w-full text-center bg-transparent text-[11px] font-semibold tabular-nums focus:outline-none py-1 print:appearance-none cursor-pointer disabled:opacity-75 disabled:cursor-not-allowed"
                      >
                        <option value=""> </option>
                        <option value="5">5</option>
                        <option value="4">4</option>
                        <option value="3">3</option>
                        <option value="2">2</option>
                        <option value="1">1</option>
                      </select>
                    </td>
                  ))}
                  <td className="border border-black px-1.5 py-1">
                    <input
                      type="text"
                      disabled={sheetLocked}
                      list={`waktu-uji-list-${plan.id}-${dateStr}`}
                      value={row.waktuUji}
                      onChange={(e) =>
                        updateOrganoRow(plan.id, dateStr, rIdx, { waktuUji: e.target.value })
                      }
                      className="w-full bg-transparent text-[10.5px] text-center text-black focus:outline-none focus:bg-indigo-50/40 px-1 py-0.5 disabled:opacity-75 disabled:cursor-not-allowed"
                      placeholder=""
                    />
                  </td>
                  <td className="border border-black px-1.5 py-1">
                    <input
                      type="text"
                      disabled={sheetLocked}
                      value={row.ket}
                      onChange={(e) =>
                        updateOrganoRow(plan.id, dateStr, rIdx, { ket: e.target.value })
                      }
                      className="w-full bg-transparent text-[10.5px] text-center text-black focus:outline-none focus:bg-indigo-50/40 px-1 py-0.5 disabled:opacity-75 disabled:cursor-not-allowed"
                      placeholder=""
                    />
                  </td>
                  <td className="border border-black p-0.5 text-center no-print">
                    <button
                      type="button"
                      onClick={() => removeOrganoRow(plan.id, dateStr, rIdx)}
                      disabled={sheetLocked || rows.length <= 1}
                      className="p-1 text-slate-400 hover:text-rose-600 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                      title={sheetLocked ? "Terkunci konfirmasi" : "Hapus baris"}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}

              {/* Kesimpulan Row matching Gambar 1 */}
              <tr>
                <td className="border border-black px-2 py-1.5" />
                <td colSpan={5} className="border border-black px-2 py-1.5 text-center font-bold">
                  Kesimpulan Menu MBG
                </td>
                <td colSpan={2} className="border border-black px-2 py-1.5 text-center">
                  <select
                    disabled={sheetLocked}
                    value={rec.kesimpulan || "belum"}
                    onChange={(e) =>
                      updateOrganoDay(plan.id, dateStr, (r) => ({
                        ...r,
                        blanko: false,
                        manualKesimpulan: true,
                        kesimpulan: e.target.value as "aman" | "tidak_aman" | "belum",
                      }))
                    }
                    className="w-full text-center bg-transparent text-[11px] font-semibold focus:outline-none print:appearance-none cursor-pointer disabled:opacity-75 disabled:cursor-not-allowed"
                  >
                    <option value="belum">Aman/Tidak aman dikonsumsi</option>
                    <option value="aman">Aman dikonsumsi</option>
                    <option value="tidak_aman">Tidak aman dikonsumsi</option>
                  </select>
                </td>
                <td className="border border-black no-print" />
              </tr>
            </tbody>
          </table>
          <datalist id={`waktu-uji-list-${plan.id}-${dateStr}`}>
            <option value="Sebelum Pengantaran" />
            <option value="Saat Tiba di Lokasi" />
            <option value="Sebelum Dikonsumsi" />
          </datalist>
        </div>

        <div className="mt-2 no-print flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            disabled={sheetLocked}
            onClick={() => addOrganoRow(plan.id, dateStr)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Plus className="w-3.5 h-3.5" />
            Tambah Baris Hidangan
          </button>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-slate-500">Isi cepat skor:</span>
            <button
              type="button"
              disabled={sheetLocked}
              onClick={() => applyQuickOrganoScore(plan.id, dateStr, "5")}
              className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Skor 5 (Sangat Baik)
            </button>
            <button
              type="button"
              disabled={sheetLocked}
              onClick={() => applyQuickOrganoScore(plan.id, dateStr, "4")}
              className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Skor 4 (Baik)
            </button>
            <button
              type="button"
              disabled={sheetLocked}
              onClick={() => applyQuickOrganoScore(plan.id, dateStr, "")}
              className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Kosongkan (Blanko)
            </button>
          </div>
        </div>

        {/* Catatan & Keterangan Skor matching Gambar 1 verbatim */}
        <div className="mt-3 space-y-2.5 text-[10.5px] leading-snug text-black">
          <div>
            <p className="font-bold">Catatan :</p>
            <ol className="list-decimal pl-6 mt-0.5 space-y-0.5">
              <li>
                Pilih salah satu waktu untuk pengisian hasil pelaksanaan uji organoleptik (Sebelum Pengantaran/Saat Tiba di Lokasi/Sebelum Dikonsumsi)
              </li>
              <li>
                Form dibawa oleh supir untuk diberikan ke penanggung jawab program MBG dan diambil kembali bersamaan dengan pengambilan ompreng MBG dan dibawa kembali ke SPPG.
              </li>
            </ol>
          </div>

          <div>
            <p className="font-bold underline">Keterangan Skor :</p>
            <div className="mt-0.5 grid grid-cols-[95px_12px_auto] gap-y-0.5 max-w-[200px]">
              <span>Sangat Baik</span><span>:</span><span className="tabular-nums">5</span>
              <span>BAIK</span><span>:</span><span className="tabular-nums">4</span>
              <span>Cukup</span><span>:</span><span className="tabular-nums">3</span>
              <span>Kurang</span><span>:</span><span className="tabular-nums">2</span>
              <span>Tidak Baik</span><span>:</span><span className="tabular-nums">1</span>
            </div>
          </div>
        </div>

        {/* Signature + ID SPPG Footer */}
        {organoSigMode === "petugas" ? (
          <div className="mt-5 print:break-inside-avoid break-inside-avoid">
            <div className="flex justify-end pr-6">
              <div className="text-left text-[11px] leading-snug min-w-[16rem] w-fit max-w-full">
                <input
                  type="text"
                  disabled={sheetLocked}
                  value={
                    rec.signLocationDateLabel ??
                    (kotaText ? `${kotaText}, ${dateOnlyForSign}` : dateOnlyForSign)
                  }
                  onChange={(e) =>
                    updateOrganoDay(plan.id, dateStr, (r) => ({
                      ...r,
                      signLocationDateLabel: e.target.value,
                    }))
                  }
                  className="w-full bg-transparent text-[11px] text-black border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none print:border-none disabled:opacity-75 disabled:cursor-not-allowed"
                />
                <p className="mt-0.5">Mengetahui</p>
                <p>Petugas Pemeriksaan</p>
                <input
                  type="text"
                  disabled={sheetLocked}
                  value={
                    rec.jabatanPemeriksa ??
                    (ttdConfig.jabatanAhliGizi && ttdConfig.jabatanAhliGizi !== "Ahli Gizi / SPPI"
                      ? ttdConfig.jabatanAhliGizi
                      : "Pengawas Gizi")
                  }
                  onChange={(e) =>
                    updateOrganoDay(plan.id, dateStr, (r) => ({
                      ...r,
                      jabatanPemeriksa: e.target.value,
                    }))
                  }
                  className="w-full bg-transparent font-bold text-[11px] text-black border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none print:border-none disabled:opacity-75 disabled:cursor-not-allowed"
                />
                <SignatureImagePreview
                  src={showDigitalTtd ? ttdConfig.ttdImageAhliGizi : ""}
                  alt="TTD Petugas Pemeriksaan"
                  dimensions={ahliGiziTtdDims}
                  align="left"
                />
                <input
                  type="text"
                  disabled={sheetLocked}
                  value={rec.namaPemeriksa || ""}
                  onChange={(e) =>
                    updateOrganoDay(plan.id, dateStr, (r) => ({
                      ...r,
                      namaPemeriksa: e.target.value,
                    }))
                  }
                  placeholder={profile.namaAhliGizi || "........................................"}
                  className="w-full bg-transparent font-bold underline text-[11px] text-black whitespace-nowrap border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none print:border-none disabled:opacity-75 disabled:cursor-not-allowed"
                />
              </div>
            </div>
            <IdSppgFooterStrip profile={profile} />
          </div>
        ) : (
          <AutoSignatureBlock
            profile={profile}
            docKey="sop"
            presetKey="sop_organoleptik"
            dateText={dateOnlyForSign}
            showDigitalTtd={showDigitalTtd}
          />
        )}
      </div>
    );
  };

  // --- RENDER SAMPEL MAKANAN SHEET (exact Gambar 2 layout, plan-scoped) ---
  const renderSampelSheet = (plan: MasterMenuPlan, isPageBreak: boolean) => {
    const sMeta = sopData.sampelMetaByPlan?.[plan.id] || {};
    const defaultNomorFull = `${sopData.sampelNomorPrefix || "....."} / SOP / SM / ${activeMonthRoman} / ${activeYear}`;
    return (
      <div
        key={`sampel_${plan.id}`}
        className={`bg-white text-black mx-auto w-full max-w-[215mm] ${
          isPageBreak
            ? "print:break-before-page pt-8 border-t-2 border-dashed border-slate-300 print:border-t-0 print:pt-0 mt-8 print:mt-0"
            : ""
        }`}
        style={{ fontFamily: "Arial, Helvetica, sans-serif" }}
      >
        {showKop && (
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
            docKey="sop"
          />
        )}

        <div className="flex items-center justify-between gap-2 mb-1">
          <input
            type="text"
            disabled={isLocked}
            value={sMeta.lampiranLabel ?? "Lampiran 2."}
            onChange={(e) =>
              updateSampelPlanMeta(plan.id, { lampiranLabel: e.target.value })
            }
            className="w-40 bg-transparent text-[11px] font-bold text-black border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none print:border-none disabled:opacity-75 disabled:cursor-not-allowed"
            placeholder="Lampiran 2."
          />
          <div className="inline-flex items-center gap-1 text-[10.5px] font-bold uppercase text-slate-700 print:text-black">
            <span>Kelompok Sasaran:</span>
            <input
              type="text"
              disabled={isLocked}
              value={sMeta.kelompokSasaranLabel ?? `${plan.title} (${plan.dietType})`}
              onChange={(e) =>
                updateSampelPlanMeta(plan.id, { kelompokSasaranLabel: e.target.value })
              }
              className="min-w-[160px] text-right bg-transparent uppercase text-[10.5px] font-bold text-slate-700 print:text-black border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none print:border-none disabled:opacity-75 disabled:cursor-not-allowed"
            />
          </div>
        </div>

        <div className="text-center mb-4">
          <h2 className="text-[13px] font-bold uppercase tracking-wide">
            CHECKLIST SAMPEL MAKANAN
          </h2>
          <div className="text-[11px] mt-0.5 inline-flex items-center justify-center gap-1">
            <span>No :</span>
            <input
              type="text"
              disabled={isLocked}
              value={sMeta.nomorFull ?? defaultNomorFull}
              onChange={(e) =>
                updateSampelPlanMeta(plan.id, { nomorFull: e.target.value })
              }
              placeholder={defaultNomorFull}
              className="w-64 text-center bg-transparent border-b border-slate-300 focus:border-indigo-500 focus:outline-none text-[11px] tabular-nums print:border-none disabled:opacity-75 disabled:cursor-not-allowed"
            />
          </div>
        </div>

        {/* Metadata Block matching Gambar 2 */}
        <div className="space-y-1 text-[11px] mb-4 max-w-xl">
          <div className="flex items-center gap-2">
            <span className="w-32 shrink-0">Nama SPPG</span>
            <span>:</span>
            <input
              type="text"
              disabled={isLocked}
              value={sMeta.namaSppg ?? (profile.namaLembaga || "")}
              onChange={(e) => updateSampelPlanMeta(plan.id, { namaSppg: e.target.value })}
              placeholder={profile.namaLembaga || "-"}
              className="flex-1 bg-transparent font-semibold text-black border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none py-0.5 text-[11px] print:border-none disabled:opacity-75 disabled:cursor-not-allowed"
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="w-32 shrink-0">ID SPPG</span>
            <span>:</span>
            <input
              type="text"
              disabled={isLocked}
              value={sMeta.idSppg ?? (profile.idSPPG || "")}
              onChange={(e) => updateSampelPlanMeta(plan.id, { idSppg: e.target.value })}
              placeholder={profile.idSPPG || "-"}
              className="flex-1 bg-transparent font-bold tabular-nums text-black border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none py-0.5 text-[11px] print:border-none disabled:opacity-75 disabled:cursor-not-allowed"
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="w-32 shrink-0">Kelompok Sasaran</span>
            <span>:</span>
            <input
              type="text"
              disabled={isLocked}
              value={sMeta.kelompokSasaranLabel ?? `${plan.title} (${plan.dietType})`}
              onChange={(e) =>
                updateSampelPlanMeta(plan.id, { kelompokSasaranLabel: e.target.value })
              }
              className="flex-1 bg-transparent font-semibold text-black border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none py-0.5 text-[11px] print:border-none disabled:opacity-75 disabled:cursor-not-allowed"
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="w-32 shrink-0">Periode (Bulan)</span>
            <span>:</span>
            <input
              type="text"
              disabled={isLocked}
              value={sMeta.periodeBulan ?? activeMonthName}
              onChange={(e) => updateSampelPlanMeta(plan.id, { periodeBulan: e.target.value })}
              className="flex-1 bg-transparent font-semibold text-black border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none py-0.5 text-[11px] print:border-none disabled:opacity-75 disabled:cursor-not-allowed"
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="w-32 shrink-0">Tahun</span>
            <span>:</span>
            <input
              type="text"
              disabled={isLocked}
              value={sMeta.tahun ?? activeYear}
              onChange={(e) => updateSampelPlanMeta(plan.id, { tahun: e.target.value })}
              className="flex-1 bg-transparent font-semibold tabular-nums text-black border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none py-0.5 text-[11px] print:border-none disabled:opacity-75 disabled:cursor-not-allowed"
            />
          </div>
        </div>

        {/* Exact 5-column Table from Gambar 2 */}
        <div className="overflow-x-auto">
          <table className="w-full border-collapse border border-black text-[11px] text-black">
            <thead>
              <tr>
                <th className="border border-black px-2 py-2 text-center font-bold w-32">
                  Tanggal
                </th>
                <th className="border border-black px-2 py-2 text-center font-bold w-28">
                  Pengantaran
                </th>
                <th className="border border-black px-2 py-2 text-center font-bold w-48">
                  Nama Petugas
                </th>
                <th className="border border-black px-2 py-2 text-center font-bold">
                  Nama Makanan
                </th>
                <th className="border border-black px-2 py-2 text-center font-bold w-32 leading-tight">
                  Paraf (Pengawas Gizi/Ka SPPG)
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredMultiDates.flatMap((dStr, idx) => {
                const kloters = getSampelRowsForDate(plan.id, dStr, idx);
                const rowLocked = isLocked || isDateStringLocked(dStr);
                const nextKloterNumber = kloters.length + 1;
                return kloters.map(({ kloterIndex, row }) => (
                  <tr
                    key={`${plan.id}_${dStr}_${idx}_k${kloterIndex}`}
                    className={`align-top break-inside-avoid ${
                      kloterIndex > 0 ? "bg-indigo-50/20 print:bg-transparent" : ""
                    }`}
                  >
                    <td className="border border-black px-2 py-2 text-[10.5px] leading-snug tabular-nums">
                      <input
                        type="text"
                        disabled={rowLocked}
                        value={row.tanggalLabel ?? formatIndonesianDate(dStr)}
                        onChange={(e) =>
                          updateSampelKloterRow(plan.id, dStr, idx, kloterIndex, {
                            tanggalLabel: e.target.value,
                          })
                        }
                        className="w-full bg-transparent text-[10.5px] text-black tabular-nums focus:outline-none focus:bg-indigo-50/40 px-0.5 py-0.5 disabled:opacity-75 disabled:cursor-not-allowed"
                      />
                      {kloterIndex === 0 ? (
                        !rowLocked && (
                          <button
                            type="button"
                            onClick={() => addSampelKloterRow(plan.id, dStr, idx)}
                            className="mt-1.5 no-print inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[10px] font-bold transition cursor-pointer"
                            title={`Tambah Kloter ${nextKloterNumber} di tanggal ${formatIndonesianDate(dStr)}`}
                          >
                            <Plus className="w-2.5 h-2.5" />
                            Kloter {nextKloterNumber}
                          </button>
                        )
                      ) : (
                        <div className="mt-1.5 no-print flex items-center gap-1.5">
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[9.5px] font-bold">
                            Kloter {kloterIndex + 1}
                          </span>
                          {!rowLocked && (
                            <button
                              type="button"
                              onClick={() => removeSampelKloterRow(plan.id, dStr, idx, kloterIndex)}
                              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[9.5px] font-semibold transition cursor-pointer"
                              title={`Hapus Kloter ${kloterIndex + 1}`}
                            >
                              <Trash2 className="w-2.5 h-2.5" />
                              Hapus
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="border border-black p-1.5">
                      <textarea
                        rows={kloters.length > 1 ? 2 : 3}
                        disabled={rowLocked}
                        value={row.pengantaran || ""}
                        onChange={(e) =>
                          updateSampelKloterRow(plan.id, dStr, idx, kloterIndex, {
                            pengantaran: e.target.value,
                          })
                        }
                        placeholder={kloterIndex === 0 ? "Kloter / Jam" : `Ke - ${kloterIndex + 1}`}
                        className="w-full bg-transparent text-[10.5px] text-black resize-none focus:outline-none focus:bg-indigo-50/40 p-0.5 leading-snug print:placeholder-transparent disabled:opacity-75 disabled:cursor-not-allowed"
                      />
                    </td>
                    <td className="border border-black p-1.5">
                      <textarea
                        rows={kloters.length > 1 ? 2 : 3}
                        disabled={rowLocked}
                        value={row.namaPetugas || ""}
                        onChange={(e) =>
                          updateSampelKloterRow(plan.id, dStr, idx, kloterIndex, {
                            namaPetugas: e.target.value,
                          })
                        }
                        placeholder={"1. ...\n2. ...\n3. ..."}
                        className="w-full bg-transparent text-[10.5px] text-black resize-none focus:outline-none focus:bg-indigo-50/40 p-0.5 leading-snug print:placeholder-transparent disabled:opacity-75 disabled:cursor-not-allowed"
                      />
                    </td>
                    <td className="border border-black p-1.5">
                      <textarea
                        rows={kloters.length > 1 ? 2 : 3}
                        disabled={rowLocked}
                        value={row.namaMakanan || ""}
                        onChange={(e) =>
                          updateSampelKloterRow(plan.id, dStr, idx, kloterIndex, {
                            namaMakanan: e.target.value,
                          })
                        }
                        className="w-full bg-transparent text-[10.5px] text-black resize-none focus:outline-none focus:bg-indigo-50/40 p-0.5 leading-snug disabled:opacity-75 disabled:cursor-not-allowed"
                      />
                    </td>
                    <td
                      onClick={() => {
                        if (rowLocked) {
                          guardSopDateUnlocked(dStr);
                          return;
                        }
                        updateSampelKloterRow(plan.id, dStr, idx, kloterIndex, {
                          parafChecked: !row.parafChecked,
                        });
                      }}
                      className={`border border-black p-1.5 text-center align-middle transition ${
                        rowLocked ? "cursor-default" : "cursor-pointer hover:bg-slate-50"
                      }`}
                      title={
                        rowLocked
                          ? "Terkunci konfirmasi"
                          : "Klik untuk tampilkan/sembunyikan paraf digital"
                      }
                    >
                      {row.parafChecked ? (
                        showDigitalTtd && ttdConfig.ttdImageAhliGizi ? (
                          <img
                            src={ttdConfig.ttdImageAhliGizi}
                            alt="Paraf"
                            className="max-h-10 max-w-[90px] mx-auto object-contain"
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <span className="inline-flex items-center justify-center text-emerald-700 font-bold text-xs">
                            <Check className="w-4 h-4" />
                          </span>
                        )
                      ) : (
                        <span className="text-[10px] text-slate-300 no-print">Klik paraf</span>
                      )}
                    </td>
                  </tr>
                ));
              })}
            </tbody>
          </table>
        </div>

        <AutoSignatureBlock
          profile={profile}
          docKey="sop"
          presetKey="sop_sampel"
          dateText={`${activeMonthName} ${activeYear}`}
          showDigitalTtd={showDigitalTtd}
        />
      </div>
    );
  };

  // --- RENDER PENYIMPANAN SAMPEL / CHILLER SHEET (exact Gambar 3 layout, plan-scoped) ---
  const renderPenyimpananSheet = (plan: MasterMenuPlan, isPageBreak: boolean) => {
    const pMeta = sopData.penyimpananMetaByPlan?.[plan.id] || {};
    return (
      <div
        key={`chiller_${plan.id}`}
        className={`bg-white text-black mx-auto w-full max-w-[297mm] ${
          isPageBreak
            ? "print:break-before-page pt-8 border-t-2 border-dashed border-slate-300 print:border-t-0 print:pt-0 mt-8 print:mt-0"
            : ""
        }`}
        style={{ fontFamily: "Arial, Helvetica, sans-serif" }}
      >
        {showKop && (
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
            docKey="sop"
          />
        )}

        <h2 className="text-center text-[13px] font-bold uppercase tracking-wide mb-1">
          FORM PENYIMPANAN SAMPEL MAKANAN (CHILLER)
        </h2>
        <div className="flex items-center justify-center gap-1 text-[11px] font-bold text-slate-700 print:text-black mb-3">
          <span>Kelompok Sasaran:</span>
          <input
            type="text"
            disabled={isLocked}
            value={pMeta.kelompokSasaranLabel ?? `${plan.title} (${plan.dietType})`}
            onChange={(e) =>
              updatePenyimpananPlanMeta(plan.id, { kelompokSasaranLabel: e.target.value })
            }
            className="min-w-[200px] text-center bg-transparent font-bold text-[11px] text-slate-700 print:text-black border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none print:border-none disabled:opacity-75 disabled:cursor-not-allowed"
          />
        </div>

        {/* Exact Gambar 3 Bold Italic Header Row */}
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1.5 mb-3 text-[12px]">
          <div className="flex flex-wrap items-center gap-8 font-bold italic">
            <label className="inline-flex items-center gap-1">
              <span>Bulan:</span>
              <input
                type="text"
                disabled={isLocked}
                value={pMeta.bulanLabel ?? activeMonthName}
                onChange={(e) =>
                  updatePenyimpananPlanMeta(plan.id, { bulanLabel: e.target.value })
                }
                className="w-28 bg-transparent font-bold italic text-[12px] text-black border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none print:border-none disabled:opacity-75 disabled:cursor-not-allowed"
              />
            </label>
            <label className="inline-flex items-center gap-1">
              <span>Tahun:</span>
              <input
                type="text"
                disabled={isLocked}
                value={pMeta.tahunLabel ?? activeYear}
                onChange={(e) =>
                  updatePenyimpananPlanMeta(plan.id, { tahunLabel: e.target.value })
                }
                className="w-20 bg-transparent font-bold italic text-[12px] text-black tabular-nums border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none print:border-none disabled:opacity-75 disabled:cursor-not-allowed"
              />
            </label>
          </div>
          <input
            type="text"
            disabled={isLocked}
            value={
              pMeta.sppgInfoLabel ??
              `${profile.namaLembaga || "-"} · ID SPPG: ${profile.idSPPG || "-"}`
            }
            onChange={(e) =>
              updatePenyimpananPlanMeta(plan.id, { sppgInfoLabel: e.target.value })
            }
            className="min-w-[260px] flex-1 max-w-md text-right bg-transparent text-[11px] font-semibold text-slate-800 print:text-black tabular-nums border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none print:border-none disabled:opacity-75 disabled:cursor-not-allowed"
          />
        </div>

        {/* Exact Gambar 3 Table with #D9D9D9 Shaded Header */}
        <div className="overflow-x-auto">
          <table className="w-full border-collapse border border-black text-[11px] text-black">
            <thead>
              <tr>
                <th
                  rowSpan={2}
                  className="border border-black px-2 py-2 text-center align-middle font-bold"
                  style={{ backgroundColor: "#D9D9D9", width: "26%" }}
                >
                  Kode Identitas Makanan
                </th>
                <th
                  rowSpan={2}
                  className="border border-black px-2 py-2 text-center align-middle font-bold"
                  style={{ backgroundColor: "#D9D9D9", width: "10%" }}
                >
                  Jumlah Sampel
                </th>
                <th
                  colSpan={2}
                  className="border border-black px-2 py-1.5 text-center align-middle font-bold"
                  style={{ backgroundColor: "#D9D9D9", width: "10%" }}
                >
                  Kondisi Sampel
                </th>
                <th
                  rowSpan={2}
                  className="border border-black px-2 py-2 text-center align-middle font-bold"
                  style={{ backgroundColor: "#D9D9D9", width: "20%" }}
                >
                  Nama Penanggung Jawab
                </th>
                <th
                  colSpan={2}
                  className="border border-black px-2 py-1.5 text-center align-middle font-bold"
                  style={{ backgroundColor: "#D9D9D9", width: "17%" }}
                >
                  Masuk Chiler
                </th>
                <th
                  colSpan={2}
                  className="border border-black px-2 py-1.5 text-center align-middle font-bold"
                  style={{ backgroundColor: "#D9D9D9", width: "17%" }}
                >
                  Keluar Chiler
                </th>
              </tr>
              <tr>
                <th
                  className="border border-black px-1.5 py-1.5 text-center align-middle font-bold"
                  style={{ backgroundColor: "#D9D9D9", width: "5%" }}
                >
                  OK
                </th>
                <th
                  className="border border-black px-1.5 py-1.5 text-center align-middle font-bold"
                  style={{ backgroundColor: "#D9D9D9", width: "5%" }}
                >
                  NOK
                </th>
                <th
                  className="border border-black px-1.5 py-1.5 text-center align-middle font-bold"
                  style={{ backgroundColor: "#D9D9D9", width: "10%" }}
                >
                  Tanggal
                </th>
                <th
                  className="border border-black px-1.5 py-1.5 text-center align-middle font-bold"
                  style={{ backgroundColor: "#D9D9D9", width: "7%" }}
                >
                  Jam
                </th>
                <th
                  className="border border-black px-1.5 py-1.5 text-center align-middle font-bold"
                  style={{ backgroundColor: "#D9D9D9", width: "10%" }}
                >
                  Tanggal
                </th>
                <th
                  className="border border-black px-1.5 py-1.5 text-center align-middle font-bold"
                  style={{ backgroundColor: "#D9D9D9", width: "7%" }}
                >
                  Jam
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredMultiDates.map((dStr, idx) => {
                const row = getPenyimpananRow(plan.id, dStr);
                const rowLocked = isLocked || isDateStringLocked(dStr);
                return (
                  <tr key={`${plan.id}_${dStr}_${idx}`} className="break-inside-avoid">
                    <td className="border border-black px-2 py-1">
                      <input
                        type="text"
                        disabled={rowLocked}
                        value={row.kodeIdentitas || ""}
                        onChange={(e) =>
                          updatePenyimpananRow(plan.id, dStr, { kodeIdentitas: e.target.value })
                        }
                        className="w-full bg-transparent text-[10.5px] text-black focus:outline-none focus:bg-indigo-50/40 py-0.5 disabled:opacity-75 disabled:cursor-not-allowed"
                      />
                    </td>
                    <td className="border border-black px-1.5 py-1">
                      <input
                        type="text"
                        disabled={rowLocked}
                        value={row.jumlahSampel || ""}
                        onChange={(e) =>
                          updatePenyimpananRow(plan.id, dStr, { jumlahSampel: e.target.value })
                        }
                        className="w-full bg-transparent text-[10.5px] text-center text-black focus:outline-none focus:bg-indigo-50/40 py-0.5 tabular-nums disabled:opacity-75 disabled:cursor-not-allowed"
                      />
                    </td>
                    <td
                      onClick={() => {
                        if (rowLocked) {
                          guardSopDateUnlocked(dStr);
                          return;
                        }
                        updatePenyimpananRow(plan.id, dStr, {
                          kondisi: row.kondisi === "OK" ? "" : "OK",
                        });
                      }}
                      className={`border border-black px-1 py-1 text-center font-bold transition select-none ${
                        rowLocked ? "cursor-default" : "cursor-pointer hover:bg-emerald-50"
                      }`}
                      title={rowLocked ? "Terkunci konfirmasi" : "Klik untuk menandai OK"}
                    >
                      {row.kondisi === "OK" ? "✓" : ""}
                    </td>
                    <td
                      onClick={() => {
                        if (rowLocked) {
                          guardSopDateUnlocked(dStr);
                          return;
                        }
                        updatePenyimpananRow(plan.id, dStr, {
                          kondisi: row.kondisi === "NOK" ? "" : "NOK",
                        });
                      }}
                      className={`border border-black px-1 py-1 text-center font-bold text-rose-700 print:text-black transition select-none ${
                        rowLocked ? "cursor-default" : "cursor-pointer hover:bg-rose-50"
                      }`}
                      title={rowLocked ? "Terkunci konfirmasi" : "Klik untuk menandai NOK"}
                    >
                      {row.kondisi === "NOK" ? "✓" : ""}
                    </td>
                    <td className="border border-black px-1.5 py-1">
                      <input
                        type="text"
                        disabled={rowLocked}
                        value={row.namaPenanggungJawab || ""}
                        onChange={(e) =>
                          updatePenyimpananRow(plan.id, dStr, {
                            namaPenanggungJawab: e.target.value,
                          })
                        }
                        className="w-full bg-transparent text-[10.5px] text-black focus:outline-none focus:bg-indigo-50/40 py-0.5 disabled:opacity-75 disabled:cursor-not-allowed"
                      />
                    </td>
                    <td className="border border-black px-1 py-1">
                      <input
                        type="text"
                        disabled={rowLocked}
                        value={row.masukTanggal || ""}
                        onChange={(e) =>
                          updatePenyimpananRow(plan.id, dStr, { masukTanggal: e.target.value })
                        }
                        className="w-full bg-transparent text-[10.5px] text-center text-black focus:outline-none focus:bg-indigo-50/40 py-0.5 tabular-nums disabled:opacity-75 disabled:cursor-not-allowed"
                      />
                    </td>
                    <td className="border border-black px-1 py-1">
                      <input
                        type="text"
                        disabled={rowLocked}
                        value={row.masukJam || ""}
                        onChange={(e) =>
                          updatePenyimpananRow(plan.id, dStr, { masukJam: e.target.value })
                        }
                        className="w-full bg-transparent text-[10.5px] text-center text-black focus:outline-none focus:bg-indigo-50/40 py-0.5 tabular-nums disabled:opacity-75 disabled:cursor-not-allowed"
                      />
                    </td>
                    <td className="border border-black px-1 py-1">
                      <input
                        type="text"
                        disabled={rowLocked}
                        value={row.keluarTanggal || ""}
                        onChange={(e) =>
                          updatePenyimpananRow(plan.id, dStr, { keluarTanggal: e.target.value })
                        }
                        className="w-full bg-transparent text-[10.5px] text-center text-black focus:outline-none focus:bg-indigo-50/40 py-0.5 tabular-nums disabled:opacity-75 disabled:cursor-not-allowed"
                      />
                    </td>
                    <td className="border border-black px-1 py-1">
                      <input
                        type="text"
                        disabled={rowLocked}
                        value={row.keluarJam || ""}
                        onChange={(e) =>
                          updatePenyimpananRow(plan.id, dStr, { keluarJam: e.target.value })
                        }
                        className="w-full bg-transparent text-[10.5px] text-center text-black focus:outline-none focus:bg-indigo-50/40 py-0.5 tabular-nums disabled:opacity-75 disabled:cursor-not-allowed"
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Verifikasi Penyimpanan Sampel (Gambar 1), Kotak Tabel, or Unified Profil SPPG TTD */}
        {penyimpananSigMode === "ttd_profil" ? (
          <AutoSignatureBlock
            profile={profile}
            docKey="sop"
            presetKey="sop_chiller"
            dateText={`${activeMonthName} ${activeYear}`}
            showDigitalTtd={showDigitalTtd}
          />
        ) : penyimpananSigMode === "kotak_tabel" ? (
          <div className="mt-6 print:break-inside-avoid break-inside-avoid">
            <div className="flex justify-end pr-8">
              <table className="border-collapse border border-black text-[11px] text-center min-w-[16rem] w-auto max-w-full">
                <tbody>
                  <tr>
                    <td className="border border-black px-3 py-1 font-normal">
                      <input
                        type="text"
                        disabled={isLocked}
                        value={penyimpananVerifikatorPrefix || "Diverifikasi Oleh,"}
                        onChange={(e) =>
                          updateSop({ penyimpananVerifikatorPrefix: e.target.value })
                        }
                        className="w-full bg-transparent text-center font-normal text-[11px] text-black focus:outline-none focus:bg-indigo-50/40 disabled:opacity-75 disabled:cursor-not-allowed"
                      />
                    </td>
                  </tr>
                  <tr>
                    <td className="border border-black px-3 py-2 align-middle">
                      <SignatureImagePreview
                        src={showDigitalTtd ? verifikatorSigner.ttdImage : ""}
                        alt="TTD Verifikasi"
                        dimensions={verifikatorSigner.dimensions}
                      />
                    </td>
                  </tr>
                  <tr>
                    <td className="border border-black px-3 py-1 font-bold whitespace-nowrap">
                      <input
                        type="text"
                        disabled={isLocked}
                        value={pMeta.verifikatorNama ?? verifikatorSigner.nama}
                        onChange={(e) =>
                          updatePenyimpananPlanMeta(plan.id, { verifikatorNama: e.target.value })
                        }
                        className="w-full bg-transparent text-center font-bold text-[11px] text-black focus:outline-none focus:bg-indigo-50/40 disabled:opacity-75 disabled:cursor-not-allowed"
                      />
                    </td>
                  </tr>
                  <tr>
                    <td className="border border-black px-3 py-1 font-semibold">
                      <input
                        type="text"
                        disabled={isLocked}
                        value={
                          pMeta.verifikatorJabatan ??
                          (verifikatorSigner.key === "ahliGizi" &&
                          verifikatorSigner.jabatan === "Ahli Gizi / SPPI"
                            ? "Pengawas Gizi"
                            : verifikatorSigner.jabatan)
                        }
                        onChange={(e) =>
                          updatePenyimpananPlanMeta(plan.id, { verifikatorJabatan: e.target.value })
                        }
                        className="w-full bg-transparent text-center font-semibold text-[11px] text-black focus:outline-none focus:bg-indigo-50/40 disabled:opacity-75 disabled:cursor-not-allowed"
                      />
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <IdSppgFooterStrip profile={profile} />
          </div>
        ) : (
          <div className="mt-6 print:break-inside-avoid break-inside-avoid text-black">
            <div className="flex justify-end pr-6">
              <div className="min-w-[18rem] w-fit max-w-full text-center text-[11px] leading-snug">
                <input
                  type="text"
                  disabled={isLocked}
                  value={penyimpananVerifikatorPrefix || "Disusun oleh,"}
                  onChange={(e) => updateSop({ penyimpananVerifikatorPrefix: e.target.value })}
                  className="w-full bg-transparent text-center text-[11px] text-black border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none print:border-none disabled:opacity-75 disabled:cursor-not-allowed"
                />
                <input
                  type="text"
                  disabled={isLocked}
                  value={
                    pMeta.verifikatorJabatan ??
                    (verifikatorSigner.key === "ahliGizi" &&
                    verifikatorSigner.jabatan === "Ahli Gizi / SPPI"
                      ? "Pengawas Gizi"
                      : verifikatorSigner.jabatan)
                  }
                  onChange={(e) =>
                    updatePenyimpananPlanMeta(plan.id, { verifikatorJabatan: e.target.value })
                  }
                  className="w-full bg-transparent text-center font-bold text-[11px] text-black border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none print:border-none disabled:opacity-75 disabled:cursor-not-allowed"
                />
                <SignatureImagePreview
                  src={showDigitalTtd ? verifikatorSigner.ttdImage : ""}
                  alt={`TTD Verifikasi ${pMeta.verifikatorNama ?? verifikatorSigner.nama}`}
                  dimensions={verifikatorSigner.dimensions}
                />
                <input
                  type="text"
                  disabled={isLocked}
                  value={pMeta.verifikatorNama ?? verifikatorSigner.nama}
                  onChange={(e) =>
                    updatePenyimpananPlanMeta(plan.id, { verifikatorNama: e.target.value })
                  }
                  className="w-full bg-transparent text-center font-bold underline tracking-normal text-[11px] text-slate-950 whitespace-nowrap border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none print:border-none disabled:opacity-75 disabled:cursor-not-allowed"
                />
              </div>
            </div>
            <IdSppgFooterStrip profile={profile} />
          </div>
        )}
      </div>
    );
  };

  // --- RENDER LAPORAN SUHU MAKANAN MASAK / MASUK OMPRENG SHEET (matching uploaded PDF) ---
  const renderSuhuSheet = (
    kind: "suhu_masak" | "suhu_ompreng",
    plan: MasterMenuPlan,
    isPageBreak: boolean
  ) => {
    const isMasak = kind === "suhu_masak";
    const suhuMeta = sopData.suhuMetaByKey?.[`${kind}__${plan.id}`] || {};
    const reportTitle = isMasak
      ? "LAPORAN SUHU MAKANAN MASAK"
      : "LAPORAN SUHU MAKANAN MASUK OMPRENG";

    return (
      <div
        key={`${kind}_${plan.id}`}
        className={`bg-white text-black mx-auto w-full max-w-[215mm] ${
          isPageBreak
            ? "print:break-before-page pt-8 border-t-2 border-dashed border-slate-300 print:border-t-0 print:pt-0 mt-8 print:mt-0"
            : ""
        }`}
        style={{ fontFamily: "Arial, Helvetica, sans-serif" }}
      >
        {showKop && (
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
            docKey="sop"
          />
        )}

        <h2 className="text-center text-[13px] font-bold italic uppercase tracking-wide mt-1 mb-3">
          {reportTitle}
        </h2>

        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2 text-[11px]">
          <div className="font-semibold inline-flex items-center gap-1">
            <span>Bulan : </span>
            <input
              type="text"
              disabled={isLocked}
              value={suhuMeta.bulanLabel ?? `${activeMonthName} ${activeYear}`}
              onChange={(e) => updateSuhuMeta(kind, plan.id, { bulanLabel: e.target.value })}
              className="w-40 bg-transparent font-semibold text-[11px] text-black border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none print:border-none disabled:opacity-75 disabled:cursor-not-allowed"
            />
          </div>
          <div className="inline-flex items-center gap-1 text-[10.5px] font-bold uppercase text-slate-700 print:text-black">
            <span>Kelompok Sasaran:</span>
            <input
              type="text"
              disabled={isLocked}
              value={suhuMeta.kelompokSasaranLabel ?? `${plan.title} (${plan.dietType})`}
              onChange={(e) =>
                updateSuhuMeta(kind, plan.id, { kelompokSasaranLabel: e.target.value })
              }
              className="min-w-[160px] text-right bg-transparent uppercase text-[10.5px] font-bold text-slate-700 print:text-black border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none print:border-none disabled:opacity-75 disabled:cursor-not-allowed"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse border border-black text-[11px] text-black">
            <thead>
              <tr style={{ backgroundColor: "#D9D9D9" }}>
                <th
                  className="border border-black px-2 py-2 text-center font-bold"
                  style={{ width: "21%" }}
                >
                  Tanggal
                </th>
                <th
                  className="border border-black px-2 py-2 text-center font-bold"
                  style={{ width: "44%" }}
                >
                  Nama Makanan
                </th>
                <th
                  className="border border-black px-2 py-2 text-center font-bold leading-tight"
                  style={{ width: "17%" }}
                >
                  Suhu Makanan
                  <br />
                  (°C)
                </th>
                <th
                  className="border border-black px-2 py-2 text-center font-bold"
                  style={{ width: "18%" }}
                >
                  Paraf
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredMultiDates.length === 0 ? (
                <tr>
                  <td colSpan={4} className="border border-black p-4 text-center text-slate-500">
                    Belum ada tanggal operasional pada periode/minggu terpilih.
                  </td>
                </tr>
              ) : (
                filteredMultiDates.flatMap((dStr) => {
                  const rec = getSuhuRecord(kind, plan.id, dStr);
                  const rows = rec.rows;
                  const rowLocked = isLocked || isDateStringLocked(dStr);
                  return rows.map((item, rIdx) => (
                    <tr
                      key={`${kind}_${plan.id}_${dStr}_${item.id || rIdx}`}
                      className="break-inside-avoid"
                    >
                      {rIdx === 0 && (
                        <td
                          rowSpan={rows.length}
                          className="border border-black px-2 py-1.5 text-center align-middle text-[10.5px] leading-snug tabular-nums"
                        >
                          <input
                            type="text"
                            disabled={rowLocked}
                            value={rec.tanggalLabel ?? formatIndonesianDate(dStr)}
                            onChange={(e) =>
                              updateSuhuRecord(kind, plan.id, dStr, (cur) => ({
                                ...cur,
                                tanggalLabel: e.target.value,
                              }))
                            }
                            className="w-full bg-transparent text-center font-medium text-[10.5px] text-black tabular-nums focus:outline-none focus:bg-indigo-50/40 px-0.5 py-0.5 disabled:opacity-75 disabled:cursor-not-allowed"
                          />
                          {!rowLocked && (
                            <button
                              type="button"
                              onClick={() => addSuhuDishRow(kind, plan.id, dStr)}
                              className="mt-1.5 no-print inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-slate-300 bg-slate-50 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 text-[9.5px] font-semibold cursor-pointer"
                              title="Tambah baris makanan pada tanggal ini"
                            >
                              <Plus className="w-2.5 h-2.5" />
                              Baris
                            </button>
                          )}
                        </td>
                      )}
                      <td className="border border-black px-1.5 py-1 align-middle">
                        <div className="flex items-center gap-1">
                          <input
                            type="text"
                            disabled={rowLocked}
                            value={item.namaMakanan}
                            onChange={(e) =>
                              updateSuhuDishRow(kind, plan.id, dStr, rIdx, {
                                namaMakanan: e.target.value,
                              })
                            }
                            className="w-full bg-transparent text-[10.5px] text-black focus:outline-none focus:bg-indigo-50/40 px-1 py-0.5 disabled:opacity-75 disabled:cursor-not-allowed"
                            placeholder=""
                          />
                          {!rowLocked && rows.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeSuhuDishRow(kind, plan.id, dStr, rIdx)}
                              className="p-0.5 text-slate-300 hover:text-rose-600 no-print shrink-0 cursor-pointer"
                              title="Hapus baris makanan ini"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="border border-black px-1.5 py-1 text-center align-middle">
                        <input
                          type="text"
                          disabled={rowLocked}
                          value={item.suhu}
                          onChange={(e) =>
                            updateSuhuDishRow(kind, plan.id, dStr, rIdx, {
                              suhu: e.target.value,
                            })
                          }
                          className="w-full bg-transparent text-[10.5px] text-center font-semibold text-black tabular-nums focus:outline-none focus:bg-indigo-50/40 px-1 py-0.5 disabled:opacity-75 disabled:cursor-not-allowed"
                          placeholder=""
                        />
                      </td>
                      {rIdx === 0 && (
                        <td
                          rowSpan={rows.length}
                          onClick={() => toggleSuhuParaf(kind, plan.id, dStr)}
                          className={`border border-black p-1.5 text-center align-middle transition ${
                            rowLocked ? "cursor-default" : "cursor-pointer hover:bg-slate-50"
                          }`}
                          title={
                            rowLocked
                              ? "Terkunci konfirmasi"
                              : "Klik untuk tampilkan/sembunyikan paraf"
                          }
                        >
                          {rec.parafChecked ? (
                            showDigitalTtd && ttdConfig.ttdImageAhliGizi ? (
                              <img
                                src={ttdConfig.ttdImageAhliGizi}
                                alt="Paraf"
                                className="max-h-12 max-w-[96px] mx-auto object-contain"
                                referrerPolicy="no-referrer"
                              />
                            ) : (
                              <span className="inline-flex items-center justify-center text-emerald-700 font-bold text-xs">
                                <Check className="w-4 h-4" />
                              </span>
                            )
                          ) : (
                            <span className="text-[10px] text-slate-300 no-print">Klik paraf</span>
                          )}
                        </td>
                      )}
                    </tr>
                  ));
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Bottom Signature Block matching PDF Page 1 & Page 2 */}
        {suhuSigMode === "ttd_profil" ? (
          <AutoSignatureBlock
            profile={profile}
            docKey="sop"
            presetKey="sop_suhu"
            dateText={`${activeMonthName} ${activeYear}`}
            showDigitalTtd={showDigitalTtd}
          />
        ) : (
          <div className="mt-6 print:break-inside-avoid break-inside-avoid text-black">
            <div className="flex justify-end pr-6">
              <div className="min-w-[18rem] w-fit max-w-full text-left text-[11px] leading-snug">
                <input
                  type="text"
                  disabled={isLocked}
                  value={
                    suhuMeta.verifikatorJabatan ??
                    (suhuVerifikatorSigner.key === "ahliGizi" &&
                    suhuVerifikatorSigner.jabatan === "Ahli Gizi / SPPI"
                      ? "Pengawas Gizi"
                      : suhuVerifikatorSigner.jabatan || "Pengawas Gizi")
                  }
                  onChange={(e) =>
                    updateSuhuMeta(kind, plan.id, { verifikatorJabatan: e.target.value })
                  }
                  className="w-full bg-transparent font-bold text-[11px] text-black border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none print:border-none disabled:opacity-75 disabled:cursor-not-allowed"
                />
                <SignatureImagePreview
                  src={showDigitalTtd ? suhuVerifikatorSigner.ttdImage : ""}
                  alt={`TTD ${suhuMeta.verifikatorNama ?? suhuVerifikatorSigner.nama}`}
                  dimensions={suhuVerifikatorSigner.dimensions}
                  align="left"
                />
                <input
                  type="text"
                  disabled={isLocked}
                  value={suhuMeta.verifikatorNama ?? suhuVerifikatorSigner.nama}
                  onChange={(e) =>
                    updateSuhuMeta(kind, plan.id, { verifikatorNama: e.target.value })
                  }
                  className="w-full bg-transparent font-bold tracking-normal text-[11px] text-slate-950 whitespace-nowrap border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none print:border-none disabled:opacity-75 disabled:cursor-not-allowed"
                />
              </div>
            </div>
            <IdSppgFooterStrip profile={profile} />
          </div>
        )}
      </div>
    );
  };

  // --- RENDER CHECKLIST PEMORSIAN DAN BERAT PORSI MBG (LAMPIRAN 2, IMAGE 1) ---
  const renderPemorsianSheet = (
    plan: MasterMenuPlan,
    dateStr: string,
    isPageBreak: boolean
  ) => {
    const rec = getPemorsianDayRecord(plan.id, dateStr);
    const rows = rec.rows || [];
    const sheetLocked = isLocked || isDateStringLocked(dateStr);
    const formattedDateFull = formatIndonesianDate(dateStr);
    const dateOnlyForSign = (() => {
      const dt = parseLocalDate(dateStr);
      if (!dt) return formattedDateFull;
      return `${String(dt.getDate()).padStart(2, "0")} ${INDONESIAN_MONTHS[dt.getMonth()]} ${dt.getFullYear()}`;
    })();

    return (
      <div
        key={`pem_${plan.id}_${dateStr}`}
        className={`bg-white text-black mx-auto w-full max-w-[215mm] ${
          isPageBreak
            ? "print:break-before-page pt-8 border-t-2 border-dashed border-slate-300 print:border-t-0 print:pt-0 mt-8 print:mt-0"
            : ""
        }`}
        style={{ fontFamily: "Arial, Helvetica, sans-serif" }}
      >
        {showKop && (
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
            docKey="sop"
          />
        )}

        <div className="flex items-center justify-between gap-2 mb-1">
          <input
            type="text"
            disabled={sheetLocked}
            value={rec.lampiranLabel ?? "Lampiran 2."}
            onChange={(e) =>
              updatePemorsianDay(plan.id, dateStr, (r) => ({ ...r, lampiranLabel: e.target.value }))
            }
            className="w-40 bg-transparent text-[11px] font-bold text-black border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none print:border-none disabled:opacity-75 disabled:cursor-not-allowed"
            placeholder="Lampiran 2."
          />
          <div className="inline-flex items-center gap-1 text-[10.5px] font-bold uppercase text-slate-700 print:text-black">
            <span>Kelompok Sasaran:</span>
            <input
              type="text"
              disabled={sheetLocked}
              value={rec.kelompokSasaranLabel ?? `${plan.title} (${plan.dietType})`}
              onChange={(e) =>
                updatePemorsianDay(plan.id, dateStr, (r) => ({
                  ...r,
                  kelompokSasaranLabel: e.target.value,
                }))
              }
              className="min-w-[160px] text-right bg-transparent uppercase text-[10.5px] font-bold text-slate-700 print:text-black border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none print:border-none disabled:opacity-75 disabled:cursor-not-allowed"
            />
          </div>
        </div>
        <h2 className="text-center text-[13px] font-bold uppercase tracking-wide">
          FORMULIR CHECKLIST PEMORSIAN DAN BERAT PORSI MBG
        </h2>
        <p className="text-center text-[11px] italic text-slate-800 print:text-black mb-4">
          Satuan Pelayanan Pemenuhan Gizi (SPPG)
        </p>

        {/* Metadata Block matching Image 1 */}
        <div className="space-y-1 text-[11px] mb-3 max-w-2xl">
          <div className="flex items-center gap-2">
            <span className="w-44 shrink-0 font-semibold">Nama SPPG / Lokasi</span>
            <span>:</span>
            <input
              type="text"
              disabled={sheetLocked}
              value={rec.namaSppg || ""}
              onChange={(e) =>
                updatePemorsianDay(plan.id, dateStr, (r) => ({ ...r, namaSppg: e.target.value }))
              }
              className="flex-1 bg-transparent border-b border-dotted border-slate-400 focus:border-indigo-500 focus:outline-none py-0.5 text-[11px] text-black print:border-dotted disabled:opacity-75 disabled:cursor-not-allowed"
              placeholder={profile.namaLembaga || "Nama SPPG / Alamat"}
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="w-44 shrink-0 font-semibold">ID SPPG</span>
            <span>:</span>
            <input
              type="text"
              disabled={sheetLocked}
              value={rec.idSppg || ""}
              onChange={(e) =>
                updatePemorsianDay(plan.id, dateStr, (r) => ({ ...r, idSppg: e.target.value }))
              }
              className="flex-1 bg-transparent border-b border-dotted border-slate-400 focus:border-indigo-500 focus:outline-none py-0.5 text-[11px] text-black print:border-dotted disabled:opacity-75 disabled:cursor-not-allowed"
              placeholder={profile.idSPPG || "ID SPPG"}
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="w-44 shrink-0 font-semibold">Hari / Tanggal</span>
            <span>:</span>
            <input
              type="text"
              disabled={sheetLocked}
              value={rec.tanggalLabel ?? formattedDateFull}
              onChange={(e) =>
                updatePemorsianDay(plan.id, dateStr, (r) => ({
                  ...r,
                  tanggalLabel: e.target.value,
                }))
              }
              className="flex-1 bg-transparent border-b border-dotted border-slate-400 focus:border-indigo-500 focus:outline-none py-0.5 text-[11px] font-medium text-black print:border-dotted disabled:opacity-75 disabled:cursor-not-allowed"
              placeholder={formattedDateFull}
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="w-44 shrink-0 font-semibold">Siklus Menu Hari Ini</span>
            <span>:</span>
            <input
              type="text"
              disabled={sheetLocked}
              value={rec.siklusMenu || ""}
              onChange={(e) =>
                updatePemorsianDay(plan.id, dateStr, (r) => ({ ...r, siklusMenu: e.target.value }))
              }
              className="flex-1 bg-transparent border-b border-dotted border-slate-400 focus:border-indigo-500 focus:outline-none py-0.5 text-[11px] text-black print:border-dotted disabled:opacity-75 disabled:cursor-not-allowed"
              placeholder="Siklus menu hari ini"
            />
          </div>
        </div>

        {/* 7-Column Table matching Image 1 */}
        <div className="overflow-x-auto">
          <table className="w-full border-collapse border border-black text-[11px] text-black">
            <thead>
              <tr className="bg-slate-50 print:bg-white">
                <th className="border border-black px-2 py-2 text-center font-bold w-[22%]">
                  Komponen Menu
                </th>
                <th className="border border-black px-2 py-1.5 text-center font-bold leading-tight w-[13%]">
                  Standar Gramasi
                  <br />
                  (gr)
                </th>
                <th className="border border-black px-1.5 py-1.5 text-center font-bold leading-tight w-[10%]">
                  Sampel 1
                  <br />
                  (gr)
                </th>
                <th className="border border-black px-1.5 py-1.5 text-center font-bold leading-tight w-[10%]">
                  Sampel 2
                  <br />
                  (gr)
                </th>
                <th className="border border-black px-1.5 py-1.5 text-center font-bold leading-tight w-[10%]">
                  Sampel 3
                  <br />
                  (gr)
                </th>
                <th className="border border-black px-1.5 py-1.5 text-center font-bold leading-tight w-[11%]">
                  Rata-Rata
                  <br />
                  (gr)
                </th>
                <th className="border border-black px-2 py-1.5 text-center font-bold leading-tight w-[24%]">
                  Keterangan /
                  <br />
                  Kesesuaian
                </th>
                <th className="border border-black px-1 py-1 text-center w-8 no-print bg-slate-50">
                  ×
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rIdx) => (
                <tr key={row.id || rIdx}>
                  <td className="border border-black px-2 py-1.5">
                    <input
                      type="text"
                      disabled={sheetLocked}
                      value={row.komponenMenu}
                      onChange={(e) =>
                        updatePemorsianRow(plan.id, dateStr, rIdx, { komponenMenu: e.target.value })
                      }
                      className="w-full bg-transparent text-[11px] font-medium text-black focus:outline-none focus:bg-indigo-50/40 px-0.5 py-0.5 disabled:opacity-75 disabled:cursor-not-allowed"
                    />
                  </td>
                  <td className="border border-black px-1.5 py-1.5 text-center">
                    <input
                      type="text"
                      disabled={sheetLocked}
                      value={row.standarGramasi}
                      onChange={(e) =>
                        updatePemorsianRow(plan.id, dateStr, rIdx, {
                          standarGramasi: e.target.value,
                        })
                      }
                      className="w-full bg-transparent text-[11px] text-center text-black tabular-nums focus:outline-none focus:bg-indigo-50/40 py-0.5 disabled:opacity-75 disabled:cursor-not-allowed"
                    />
                  </td>
                  {(["sampel1", "sampel2", "sampel3"] as const).map((field) => (
                    <td key={field} className="border border-black px-1 py-1.5 text-center">
                      <input
                        type="text"
                        disabled={sheetLocked}
                        value={row[field]}
                        onChange={(e) =>
                          updatePemorsianRow(plan.id, dateStr, rIdx, { [field]: e.target.value })
                        }
                        className="w-full bg-transparent text-[11px] text-center tabular-nums text-black focus:outline-none focus:bg-indigo-50/40 py-0.5 disabled:opacity-75 disabled:cursor-not-allowed"
                      />
                    </td>
                  ))}
                  <td className="border border-black px-1 py-1.5 text-center">
                    <input
                      type="text"
                      disabled={sheetLocked}
                      value={row.rataRata}
                      onChange={(e) =>
                        updatePemorsianRow(plan.id, dateStr, rIdx, { rataRata: e.target.value })
                      }
                      className="w-full bg-transparent text-[11px] font-bold text-center tabular-nums text-black focus:outline-none focus:bg-indigo-50/40 py-0.5 disabled:opacity-75 disabled:cursor-not-allowed"
                    />
                  </td>
                  <td className="border border-black px-1.5 py-1.5 text-center">
                    <input
                      type="text"
                      disabled={sheetLocked}
                      value={row.keterangan}
                      onChange={(e) =>
                        updatePemorsianRow(plan.id, dateStr, rIdx, { keterangan: e.target.value })
                      }
                      className="w-full bg-transparent text-[10.5px] text-center text-black focus:outline-none focus:bg-indigo-50/40 px-0.5 py-0.5 disabled:opacity-75 disabled:cursor-not-allowed"
                    />
                  </td>
                  <td className="border border-black p-0.5 text-center no-print">
                    <button
                      type="button"
                      onClick={() => removePemorsianRow(plan.id, dateStr, rIdx)}
                      disabled={sheetLocked || rows.length <= 1}
                      className="p-1 text-slate-400 hover:text-rose-600 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                      title="Hapus baris komponen"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-2 no-print flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            disabled={sheetLocked}
            onClick={() => addPemorsianRow(plan.id, dateStr)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Plus className="w-3.5 h-3.5" />
            Tambah Baris Komponen
          </button>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <button
              type="button"
              disabled={sheetLocked}
              onClick={() => togglePemorsianBlanko(plan.id, dateStr, false)}
              className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Isi Otomatis Berat Sampel
            </button>
            <button
              type="button"
              disabled={sheetLocked}
              onClick={() => togglePemorsianBlanko(plan.id, dateStr, true)}
              className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Kosongkan (Blanko)
            </button>
          </div>
        </div>

        {/* Bottom Signature Block matching Image 1 */}
        {pemorsianSigMode === "ttd_profil" ? (
          <AutoSignatureBlock
            profile={profile}
            docKey="sop"
            presetKey="sop_pemorsian"
            dateText={dateOnlyForSign}
            showDigitalTtd={showDigitalTtd}
          />
        ) : (
          <div className="mt-6 print:break-inside-avoid break-inside-avoid">
            <div className="flex justify-end pr-6">
              <div className="text-center text-[11px] leading-snug min-w-[16rem] w-fit max-w-full">
                <input
                  type="text"
                  disabled={sheetLocked}
                  value={rec.pemeriksaPrefix ?? "Yang Memeriksa,"}
                  onChange={(e) =>
                    updatePemorsianDay(plan.id, dateStr, (r) => ({
                      ...r,
                      pemeriksaPrefix: e.target.value,
                    }))
                  }
                  className="w-full bg-transparent text-center text-[11px] text-black border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none print:border-none disabled:opacity-75 disabled:cursor-not-allowed"
                />
                <input
                  type="text"
                  disabled={sheetLocked}
                  value={
                    rec.jabatanPemeriksa ??
                    (ttdConfig.jabatanAhliGizi && ttdConfig.jabatanAhliGizi !== "Ahli Gizi / SPPI"
                      ? ttdConfig.jabatanAhliGizi
                      : "Pengawas Gizi")
                  }
                  onChange={(e) =>
                    updatePemorsianDay(plan.id, dateStr, (r) => ({
                      ...r,
                      jabatanPemeriksa: e.target.value,
                    }))
                  }
                  className="w-full bg-transparent text-center font-bold text-[11px] text-black border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none print:border-none disabled:opacity-75 disabled:cursor-not-allowed"
                />
                <SignatureImagePreview
                  src={showDigitalTtd ? ttdConfig.ttdImageAhliGizi : ""}
                  alt="TTD Pengawas Gizi"
                  dimensions={ahliGiziTtdDims}
                />
                <input
                  type="text"
                  disabled={sheetLocked}
                  value={rec.namaPemeriksa || ""}
                  onChange={(e) =>
                    updatePemorsianDay(plan.id, dateStr, (r) => ({
                      ...r,
                      namaPemeriksa: e.target.value,
                    }))
                  }
                  placeholder={profile.namaAhliGizi || "........................................"}
                  className="w-full bg-transparent text-center font-bold tracking-normal whitespace-nowrap mt-1 text-[11px] text-black border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none print:border-none disabled:opacity-75 disabled:cursor-not-allowed"
                />
              </div>
            </div>
            <IdSppgFooterStrip profile={profile} />
          </div>
        )}
      </div>
    );
  };

  // --- RENDER PENCATATAN SUHU DAN WAKTU PENDINGINAN MAKANAN (MATCHING PDF PAGES 1 & 2 + SOP MBG) ---
  const renderPendinginanSheet = (
    plan: MasterMenuPlan,
    dateStr: string,
    isPageBreak: boolean
  ) => {
    const rec = getPendinginanDayRecord(plan.id, dateStr);
    const rows = rec.rows || [];
    const sheetLocked = isLocked || isDateStringLocked(dateStr);
    const formattedDateFull = formatIndonesianDate(dateStr);
    const autoMenu = resolvedMenuByPlanAndDate[plan.id]?.[dateStr];
    const totalPm = autoMenu?.pmCount || 0;
    const distinctStages = Array.from(
      new Set(rows.map((r) => (r.tahap || "").trim().toUpperCase()).filter(Boolean))
    );
    const nextAutoStage = getNextPendinginanStageCode(rows);
    const previewTahap =
      pendinginanBuilderTahap === "AUTO"
        ? pendinginanBuilderJenis === "ALL"
          ? nextAutoStage
          : getNextStageForPendinginanCategory(rows, pendinginanBuilderJenis)
        : pendinginanBuilderTahap;
    const previewMenuName =
      pendinginanBuilderJenis === "ALL"
        ? [
            autoMenu?.karbohidrat,
            autoMenu?.laukUtama,
            autoMenu?.laukPendamping,
            autoMenu?.sayur,
          ]
            .filter(Boolean)
            .join(" · ")
        : resolvePendinginanMenuName(plan.id, dateStr, pendinginanBuilderJenis);
    const previewNextRows = [
      ...rows,
      ...(pendinginanBuilderJenis === "ALL"
        ? PENDINGINAN_DEFAULT_CATEGORIES.map((j) => ({ jenisMenu: j, tahap: previewTahap }))
        : [{ jenisMenu: pendinginanBuilderJenis, tahap: previewTahap }]),
    ];
    const previewBatchMap = computePendinginanCategoryStageQtyMap(previewNextRows, totalPm);
    const previewBatchQty =
      pendinginanBuilderJenis === "ALL"
        ? totalPm > 0
          ? `${totalPm.toLocaleString("id-ID")} Porsi (dibagi per kategori & tahap)`
          : ""
        : lookupPendinginanCategoryStageQty(previewBatchMap, pendinginanBuilderJenis, previewTahap);

    const hasTimingWarning = rows.some((r) => {
      const dur = parseNumericSample(r.durasiMenit);
      return dur !== null && dur > 60;
    });

    return (
      <div
        key={`cool_${plan.id}_${dateStr}`}
        className={`bg-white text-black mx-auto w-full max-w-[297mm] ${
          isPageBreak
            ? "print:break-before-page pt-8 border-t-2 border-dashed border-slate-300 print:border-t-0 print:pt-0 mt-8 print:mt-0"
            : ""
        }`}
        style={{ fontFamily: "Arial, Helvetica, sans-serif" }}
      >
        {/* Executive SOP Status & Master Menu / PM Strip (Screen-only) */}
        <div className="mb-3 rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-2.5 no-print">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-700">
              <span>
                <strong className="text-slate-900">Master Menu H-{autoMenu?.hariKe || "-"}:</strong>{" "}
                {autoMenu?.fullName ? (
                  <span className="font-semibold text-teal-800">{autoMenu.fullName}</span>
                ) : (
                  <span className="italic text-amber-700">Belum diisi di Master Menu</span>
                )}
              </span>
              <span>
                <strong className="text-slate-900">Kelompok PM:</strong>{" "}
                {totalPm > 0 ? (
                  <span className="font-bold text-indigo-700 tabular-nums">
                    {totalPm.toLocaleString("id-ID")} Porsi
                  </span>
                ) : (
                  <span className="italic text-amber-700">0 Porsi</span>
                )}
              </span>
              <span>
                <strong className="text-slate-900">Tahap:</strong>{" "}
                <span className="font-semibold text-slate-800 tabular-nums">
                  {distinctStages.length} Tahap ({distinctStages.join(", ") || "-"}) · {rows.length} Baris
                </span>
              </span>
            </div>
            <div className="flex items-center gap-2">
              {rec.blanko ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[10.5px] font-bold">
                  Mode Blanko Kosong
                </span>
              ) : hasTimingWarning ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-[10.5px] font-bold">
                  <AlertTriangle className="w-3 h-3" />
                  Periksa Durasi &gt; 60 Menit
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-900 border border-emerald-300 text-[10.5px] font-bold">
                  <ShieldCheck className="w-3 h-3" />
                  Sesuai Standar SOP MBG
                </span>
              )}
            </div>
          </div>
        </div>

        {showKop && (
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
            docKey="sop"
          />
        )}

        <h2 className="text-center text-[13px] font-bold uppercase tracking-wide mb-0.5">
          FORMULIR PENCATATAN SUHU DAN WAKTU PENDINGINAN MAKANAN
        </h2>
        <div className="flex items-center justify-center gap-1 text-[10.5px] font-bold text-slate-700 print:text-black mb-3">
          <span>Kelompok Sasaran:</span>
          <input
            type="text"
            disabled={sheetLocked}
            value={
              rec.kelompokSasaranLabel ??
              `${plan.title} (${plan.dietType})${
                totalPm > 0 ? ` · Target Produksi PM: ${totalPm.toLocaleString("id-ID")} Porsi` : ""
              }`
            }
            onChange={(e) =>
              updatePendinginanDay(plan.id, dateStr, (r) => ({
                ...r,
                kelompokSasaranLabel: e.target.value,
              }))
            }
            className="min-w-[260px] text-center bg-transparent text-[10.5px] font-bold text-slate-700 print:text-black border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none print:border-none disabled:opacity-75 disabled:cursor-not-allowed"
          />
        </div>

        {/* Top 2-Column Bordered Metadata Table matching PDF Page 1 */}
        <table className="w-full border-collapse border border-black text-[11px] mb-2.5">
          <tbody>
            <tr>
              <td className="border border-black px-2.5 py-1 font-bold w-44">Nama SPPG</td>
              <td className="border border-black px-2.5 py-1">
                <div className="flex items-center gap-1.5">
                  <span>:</span>
                  <input
                    type="text"
                    disabled={sheetLocked}
                    value={rec.namaSppg || ""}
                    onChange={(e) =>
                      updatePendinginanDay(plan.id, dateStr, (r) => ({
                        ...r,
                        namaSppg: e.target.value,
                      }))
                    }
                    className="flex-1 bg-transparent text-[11px] text-black focus:outline-none focus:bg-indigo-50/40 px-1 disabled:opacity-75 disabled:cursor-not-allowed"
                    placeholder={profile.namaLembaga || "Nama SPPG"}
                  />
                </div>
              </td>
            </tr>
            <tr>
              <td className="border border-black px-2.5 py-1 font-bold">Tanggal Produksi</td>
              <td className="border border-black px-2.5 py-1 font-semibold">
                <div className="flex items-center gap-1.5">
                  <span>:</span>
                  <input
                    type="text"
                    disabled={sheetLocked}
                    value={rec.tanggalLabel ?? formattedDateFull}
                    onChange={(e) =>
                      updatePendinginanDay(plan.id, dateStr, (r) => ({
                        ...r,
                        tanggalLabel: e.target.value,
                      }))
                    }
                    className="flex-1 bg-transparent text-[11px] font-semibold text-black focus:outline-none focus:bg-indigo-50/40 px-1 disabled:opacity-75 disabled:cursor-not-allowed"
                    placeholder={formattedDateFull}
                  />
                </div>
              </td>
            </tr>
            <tr>
              <td className="border border-black px-2.5 py-1 font-bold">Petugas</td>
              <td className="border border-black px-2.5 py-1">
                <div className="flex items-center gap-1.5">
                  <span>:</span>
                  <input
                    type="text"
                    disabled={sheetLocked}
                    value={rec.petugas || ""}
                    onChange={(e) =>
                      updatePendinginanDay(plan.id, dateStr, (r) => ({
                        ...r,
                        petugas: e.target.value,
                      }))
                    }
                    className="flex-1 bg-transparent text-[11px] text-black focus:outline-none focus:bg-indigo-50/40 px-1 disabled:opacity-75 disabled:cursor-not-allowed"
                    placeholder="Nama Petugas"
                  />
                </div>
              </td>
            </tr>
            <tr>
              <td className="border border-black px-2.5 py-1 font-bold">Verifikator</td>
              <td className="border border-black px-2.5 py-1">
                <div className="flex items-center gap-1.5">
                  <span>:</span>
                  <input
                    type="text"
                    disabled={sheetLocked}
                    value={rec.verifikator || ""}
                    onChange={(e) =>
                      updatePendinginanDay(plan.id, dateStr, (r) => ({
                        ...r,
                        verifikator: e.target.value,
                      }))
                    }
                    className="flex-1 bg-transparent text-[11px] text-black focus:outline-none focus:bg-indigo-50/40 px-1 disabled:opacity-75 disabled:cursor-not-allowed"
                    placeholder="Nama Verifikator"
                  />
                </div>
              </td>
            </tr>
          </tbody>
        </table>

        {/* Instruction paragraph verbatim from PDF Page 1 */}
        <p className="text-[10px] leading-snug text-black mb-2.5">
          <span className="font-bold">Petunjuk pengisian:</span> Catat setiap tahap pengolahan secara
          terpisah. Satu baris = satu komponen menu dalam satu tahap. Suhu dicatat menggunakan
          termometer probe yang telah dikalibrasi. “Waktu mulai resting” adalah saat makanan selesai
          dimasak dan dipindahkan ke wadah resting; “waktu selesai resting” adalah saat komponen siap
          dilakukan pemorsian.
        </p>

        {/* Main 13-Column Pendinginan Table matching PDF Page 1 */}
        <div className="overflow-x-auto">
          <table className="w-full border-collapse border border-black text-[10px] text-black">
            <thead>
              <tr style={{ backgroundColor: "#D9D9D9" }}>
                <th rowSpan={2} className="border border-black px-1 py-1.5 text-center font-bold w-8">
                  No.
                </th>
                <th rowSpan={2} className="border border-black px-1 py-1.5 text-center font-bold w-14">
                  Tahap
                </th>
                <th rowSpan={2} className="border border-black px-1.5 py-1.5 text-center font-bold w-28">
                  Jenis Menu
                </th>
                <th rowSpan={2} className="border border-black px-2 py-1.5 text-center font-bold min-w-[150px]">
                  Nama Menu / Olahan
                </th>
                <th rowSpan={2} className="border border-black px-1.5 py-1.5 text-center font-bold w-20 leading-tight">
                  Jumlah
                  <br />
                  Produksi
                </th>
                <th colSpan={2} className="border border-black px-1.5 py-1 text-center font-bold">
                  Mulai Resting
                </th>
                <th colSpan={2} className="border border-black px-1.5 py-1 text-center font-bold">
                  Selesai Resting
                </th>
                <th rowSpan={2} className="border border-black px-1.5 py-1.5 text-center font-bold w-20 leading-tight">
                  Total Durasi
                  <br />
                  Resting
                  <br />
                  (menit)
                </th>
                <th rowSpan={2} className="border border-black px-1.5 py-1.5 text-center font-bold w-14 leading-tight">
                  Suhu
                  <br />
                  Ruang
                  <br />
                  (°C)
                </th>
                <th rowSpan={2} className="border border-black px-1.5 py-1.5 text-center font-bold min-w-[140px] leading-tight">
                  Keterangan /
                  <br />
                  Tindakan Koreksi
                </th>
                <th rowSpan={2} className="border border-black px-1.5 py-1.5 text-center font-bold w-14">
                  Paraf
                </th>
                <th rowSpan={2} className="border border-black px-1 py-1 text-center w-7 no-print bg-slate-50">
                  ×
                </th>
              </tr>
              <tr style={{ backgroundColor: "#D9D9D9" }}>
                <th className="border border-black px-1 py-1 text-center font-bold w-14">
                  Pukul
                </th>
                <th className="border border-black px-1 py-1 text-center font-bold w-16 leading-tight">
                  Suhu
                  <br />
                  Makanan
                  <br />
                  (°C)
                </th>
                <th className="border border-black px-1 py-1 text-center font-bold w-14">
                  Pukul
                </th>
                <th className="border border-black px-1 py-1 text-center font-bold w-16 leading-tight">
                  Suhu
                  <br />
                  Makanan
                  <br />
                  (°C)
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rIdx) => {
                const durNum = parseNumericSample(row.durasiMenit);
                const endTempNum = parseNumericSample(row.selesaiSuhu);
                const isDurWarning = durNum !== null && durNum > 60;
                const isTempWarning =
                  endTempNum !== null &&
                  !/buah|susu/i.test(row.jenisMenu || "") &&
                  endTempNum >= 60;
                const stageOptions = PENDINGINAN_STAGE_OPTIONS.includes(row.tahap)
                  ? PENDINGINAN_STAGE_OPTIONS
                  : [...PENDINGINAN_STAGE_OPTIONS, row.tahap].filter(Boolean);
                const jenisOptions = PENDINGINAN_JENIS_OPTIONS.includes(row.jenisMenu)
                  ? PENDINGINAN_JENIS_OPTIONS
                  : [...PENDINGINAN_JENIS_OPTIONS, row.jenisMenu].filter(Boolean);

                return (
                  <tr
                    key={row.id || rIdx}
                    className={`break-inside-avoid ${
                      rIdx % 2 === 1 ? "bg-slate-50/40 print:bg-white" : ""
                    }`}
                  >
                    <td className="border border-black px-1 py-1 text-center tabular-nums">
                      {rIdx + 1}
                    </td>
                    <td className="border border-black px-1 py-1 text-center">
                      <input
                        type="text"
                        disabled={sheetLocked}
                        list={`pendinginan-tahap-list-${plan.id}-${dateStr}`}
                        value={row.tahap}
                        onChange={(e) =>
                          updatePendinginanRow(plan.id, dateStr, rIdx, { tahap: e.target.value })
                        }
                        title="Pilih atau ketik bebas Tahap (contoh: T01, T02, dll.)"
                        className="w-full bg-transparent text-[10px] text-center font-bold text-black focus:outline-none focus:bg-indigo-50/60 disabled:opacity-75 disabled:cursor-not-allowed"
                      />
                    </td>
                    <td className="border border-black px-1 py-1">
                      <input
                        type="text"
                        disabled={sheetLocked}
                        list={`pendinginan-jenis-list-${plan.id}-${dateStr}`}
                        value={row.jenisMenu}
                        onChange={(e) =>
                          updatePendinginanRow(plan.id, dateStr, rIdx, {
                            jenisMenu: e.target.value,
                          })
                        }
                        title="Pilih atau ketik bebas Jenis Menu"
                        className="w-full bg-transparent text-[10px] font-medium text-black focus:outline-none focus:bg-indigo-50/60 disabled:opacity-75 disabled:cursor-not-allowed"
                      />
                    </td>
                    <td className="border border-black px-1.5 py-1">
                      <input
                        type="text"
                        disabled={sheetLocked}
                        value={row.namaMenuOlahan}
                        onChange={(e) =>
                          updatePendinginanRow(plan.id, dateStr, rIdx, {
                            namaMenuOlahan: e.target.value,
                          })
                        }
                        placeholder="Otomatis dari Master Menu"
                        className="w-full bg-transparent text-[10px] font-medium text-black focus:outline-none focus:bg-indigo-50/40 disabled:opacity-75 disabled:cursor-not-allowed"
                      />
                    </td>
                    <td className="border border-black px-1 py-1 text-center">
                      <input
                        type="text"
                        disabled={sheetLocked}
                        value={row.jumlahProduksi}
                        onChange={(e) =>
                          updatePendinginanRow(plan.id, dateStr, rIdx, {
                            jumlahProduksi: e.target.value,
                          })
                        }
                        placeholder="Porsi PM"
                        className="w-full bg-transparent text-[10px] text-center tabular-nums text-black focus:outline-none focus:bg-indigo-50/40 disabled:opacity-75 disabled:cursor-not-allowed"
                      />
                    </td>
                    <td className="border border-black px-1 py-1 text-center">
                      <input
                        type="text"
                        disabled={sheetLocked}
                        value={row.mulaiPukul}
                        onChange={(e) =>
                          updatePendinginanRow(plan.id, dateStr, rIdx, {
                            mulaiPukul: e.target.value,
                          })
                        }
                        className="w-full bg-transparent text-[10px] text-center tabular-nums text-black focus:outline-none focus:bg-indigo-50/40 disabled:opacity-75 disabled:cursor-not-allowed"
                      />
                    </td>
                    <td className="border border-black px-1 py-1 text-center">
                      <input
                        type="text"
                        disabled={sheetLocked}
                        value={row.mulaiSuhu}
                        onChange={(e) =>
                          updatePendinginanRow(plan.id, dateStr, rIdx, {
                            mulaiSuhu: e.target.value,
                          })
                        }
                        className="w-full bg-transparent text-[10px] text-center tabular-nums font-semibold text-amber-900 print:text-black focus:outline-none focus:bg-indigo-50/40 disabled:opacity-75 disabled:cursor-not-allowed"
                      />
                    </td>
                    <td className="border border-black px-1 py-1 text-center">
                      <input
                        type="text"
                        disabled={sheetLocked}
                        value={row.selesaiPukul}
                        onChange={(e) =>
                          updatePendinginanRow(plan.id, dateStr, rIdx, {
                            selesaiPukul: e.target.value,
                          })
                        }
                        className="w-full bg-transparent text-[10px] text-center tabular-nums text-black focus:outline-none focus:bg-indigo-50/40 disabled:opacity-75 disabled:cursor-not-allowed"
                      />
                    </td>
                    <td
                      className={`border border-black px-1 py-1 text-center ${
                        isTempWarning ? "bg-amber-50 print:bg-white" : ""
                      }`}
                    >
                      <input
                        type="text"
                        disabled={sheetLocked}
                        value={row.selesaiSuhu}
                        onChange={(e) =>
                          updatePendinginanRow(plan.id, dateStr, rIdx, {
                            selesaiSuhu: e.target.value,
                          })
                        }
                        className={`w-full bg-transparent text-[10px] text-center tabular-nums font-semibold focus:outline-none focus:bg-indigo-50/40 disabled:opacity-75 disabled:cursor-not-allowed ${
                          isTempWarning ? "text-rose-700" : "text-teal-900 print:text-black"
                        }`}
                      />
                    </td>
                    <td
                      className={`border border-black px-1 py-1 text-center ${
                        isDurWarning ? "bg-amber-50 print:bg-white" : ""
                      }`}
                    >
                      <input
                        type="text"
                        disabled={sheetLocked}
                        value={row.durasiMenit}
                        onChange={(e) =>
                          updatePendinginanRow(plan.id, dateStr, rIdx, {
                            durasiMenit: e.target.value,
                          })
                        }
                        className={`w-full bg-transparent text-[10px] font-bold text-center tabular-nums focus:outline-none focus:bg-indigo-50/40 disabled:opacity-75 disabled:cursor-not-allowed ${
                          isDurWarning ? "text-rose-700" : "text-black"
                        }`}
                      />
                    </td>
                    <td className="border border-black px-1 py-1 text-center">
                      <input
                        type="text"
                        disabled={sheetLocked}
                        value={row.suhuRuang}
                        onChange={(e) =>
                          updatePendinginanRow(plan.id, dateStr, rIdx, {
                            suhuRuang: e.target.value,
                          })
                        }
                        className="w-full bg-transparent text-[10px] text-center tabular-nums text-black focus:outline-none focus:bg-indigo-50/40 disabled:opacity-75 disabled:cursor-not-allowed"
                      />
                    </td>
                    <td className="border border-black px-1.5 py-1">
                      <input
                        type="text"
                        disabled={sheetLocked}
                        value={row.keterangan}
                        onChange={(e) =>
                          updatePendinginanRow(plan.id, dateStr, rIdx, {
                            keterangan: e.target.value,
                          })
                        }
                        className="w-full bg-transparent text-[10px] text-black focus:outline-none focus:bg-indigo-50/40 disabled:opacity-75 disabled:cursor-not-allowed"
                      />
                    </td>
                    <td
                      onClick={() => {
                        if (sheetLocked) {
                          guardSopDateUnlocked(dateStr);
                          return;
                        }
                        updatePendinginanRow(plan.id, dateStr, rIdx, {
                          parafChecked: !row.parafChecked,
                        });
                      }}
                      className={`border border-black p-1 text-center align-middle transition ${
                        sheetLocked ? "cursor-default" : "cursor-pointer hover:bg-slate-50"
                      }`}
                      title={sheetLocked ? "Terkunci" : "Klik untuk tampilkan/sembunyikan paraf"}
                    >
                      {row.parafChecked ? (
                        showDigitalTtd && ttdConfig.ttdImageAhliGizi ? (
                          <img
                            src={ttdConfig.ttdImageAhliGizi}
                            alt="Paraf"
                            className="max-h-7 max-w-[48px] mx-auto object-contain"
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <span className="inline-flex items-center justify-center text-emerald-700 print:text-black font-bold text-xs">
                            <Check className="w-3.5 h-3.5" />
                          </span>
                        )
                      ) : (
                        <span className="text-[9px] text-slate-300 no-print">Paraf</span>
                      )}
                    </td>
                    <td className="border border-black p-0.5 text-center no-print">
                      <button
                        type="button"
                        onClick={() => removePendinginanRow(plan.id, dateStr, rIdx)}
                        disabled={sheetLocked || rows.length <= 1}
                        className="p-0.5 text-slate-400 hover:text-rose-600 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                        title="Hapus baris"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <datalist id={`pendinginan-tahap-list-${plan.id}-${dateStr}`}>
            {PENDINGINAN_STAGE_OPTIONS.map((st) => (
              <option key={st} value={st} />
            ))}
          </datalist>
          <datalist id={`pendinginan-jenis-list-${plan.id}-${dateStr}`}>
            {PENDINGINAN_JENIS_OPTIONS.map((jm) => (
              <option key={jm} value={jm} />
            ))}
          </datalist>
        </div>

        {/* Interactive Smart Stage & Component Builder + SOP Randomizer (Screen-only) */}
        <div className="mt-3 no-print rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2.5">
          {/* Quick 1-click per-category stage auto-increment buttons */}
          <div className="flex flex-wrap items-center gap-1.5 pb-2 border-b border-slate-200/80">
            <span className="text-[10.5px] font-bold text-slate-700 mr-1">
              Tambah Cepat per Kategori (Otomatis T01 → T02 → T03):
            </span>
            {PENDINGINAN_DEFAULT_CATEGORIES.map((kat) => {
              const autoNextSt = getNextStageForPendinginanCategory(rows, kat);
              const dish = resolvePendinginanMenuName(plan.id, dateStr, kat);
              return (
                <button
                  key={kat}
                  type="button"
                  disabled={sheetLocked}
                  onClick={() => addPendinginanStageEntries(plan.id, dateStr, "AUTO", kat)}
                  title={
                    dish
                      ? `Tambah ${kat} (${autoNextSt}) — ${dish}`
                      : `Tambah baris ${kat} (${autoNextSt})`
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-teal-50 border border-slate-300 hover:border-teal-400 text-[11px] font-bold text-slate-800 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Plus className="w-3 h-3 text-teal-600" />
                  <span>{kat}</span>
                  <span className="px-1 py-0.2 rounded bg-teal-100 text-teal-800 text-[10px] font-extrabold">
                    {autoNextSt}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold text-slate-800">
                Tambah Tahapan (Master Menu + PM + SOP MBG):
              </span>
              <select
                disabled={sheetLocked}
                value={pendinginanBuilderTahap}
                onChange={(e) => setPendinginanBuilderTahap(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-800 focus:outline-none focus:border-teal-500 disabled:opacity-50"
              >
                <option value="AUTO">Otomatis ({previewTahap})</option>
                {PENDINGINAN_STAGE_OPTIONS.map((st) => (
                  <option key={st} value={st}>
                    Tahap {st}
                  </option>
                ))}
              </select>
              <select
                disabled={sheetLocked}
                value={pendinginanBuilderJenis}
                onChange={(e) => setPendinginanBuilderJenis(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 focus:outline-none focus:border-teal-500 disabled:opacity-50"
              >
                <option value="ALL">
                  Semua Komponen (Makanan Pokok, Protein Hewani, Protein Nabati, Sayur)
                </option>
                {PENDINGINAN_JENIS_OPTIONS.filter((j) => j !== "Lainnya").map((jenis) => {
                  const previewDish = resolvePendinginanMenuName(plan.id, dateStr, jenis);
                  const nextKatSt = getNextStageForPendinginanCategory(rows, jenis);
                  return (
                    <option key={jenis} value={jenis}>
                      {jenis} ({nextKatSt})
                      {previewDish ? ` — ${previewDish}` : ""}
                    </option>
                  );
                })}
                <option value="Lainnya">Lainnya (Input Manual)</option>
              </select>
              <button
                type="button"
                disabled={sheetLocked}
                onClick={() =>
                  addPendinginanStageEntries(
                    plan.id,
                    dateStr,
                    pendinginanBuilderTahap,
                    pendinginanBuilderJenis
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold shadow-xs transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Plus className="w-3.5 h-3.5" />
                Tambah {previewTahap}
                {pendinginanBuilderJenis === "ALL" ? " (4 Baris)" : ` · ${pendinginanBuilderJenis}`}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <button
                type="button"
                disabled={sheetLocked}
                onClick={() => randomizePendinginanSopValues(plan.id, dateStr)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                title="Generate ulang angka suhu, jam resting & keterangan acak sesuai standar SOP MBG"
              >
                <Shuffle className="w-3.5 h-3.5" />
                Acak Ulang Nilai SOP
              </button>
              <button
                type="button"
                disabled={sheetLocked}
                onClick={() => togglePendinginanBlanko(plan.id, dateStr, false)}
                className="px-2.5 py-1.5 rounded-lg bg-cyan-50 hover:bg-cyan-100 text-cyan-900 border border-cyan-200 font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Reset T01 Default
              </button>
              <button
                type="button"
                disabled={sheetLocked}
                onClick={() => applyPendinginanParafAll(plan.id, dateStr, true)}
                className="px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Paraf Semua
              </button>
              <button
                type="button"
                disabled={sheetLocked}
                onClick={() => applyPendinginanParafAll(plan.id, dateStr, false)}
                className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Kosongkan Paraf
              </button>
              <button
                type="button"
                disabled={sheetLocked}
                onClick={() => togglePendinginanBlanko(plan.id, dateStr, true)}
                className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Blanko Kosong
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[10.5px] text-slate-600 pt-1 border-t border-slate-200/80">
            <span>
              <strong>Pratinjau Tambahan ({previewTahap}):</strong>{" "}
              {previewMenuName || "Kosong (isi Master Menu agar masuk otomatis)"}
            </span>
            {previewBatchQty && (
              <span>
                <strong>Estimasi Produksi Kategori:</strong>{" "}
                <span className="font-semibold text-indigo-700">{previewBatchQty}</span> (dari PM)
              </span>
            )}
            <span className="text-slate-500">
              Memilih kategori berulang otomatis naik tahap (T01 → T02 → T03) &amp; membagi jumlah PM kategori tersebut.
            </span>
          </div>
        </div>

        {/* Traceability Footer Note matching PDF Page 1 */}
        <p className="mt-2.5 text-[10px] leading-snug text-black">
          <span className="font-bold">Catatan penting:</span> Formulir ini merekam proses per tahap.
          Nomor tahap harus konsisten dengan identifikasi tahap pada proses memasak, pemorsian, dan
          pencatatan pengiriman agar keterlacakan (traceability) terjaga.
        </p>

        {/* SOP MBG Standard Reference Box (Visible on Screen, Print & Word Export) */}
        <div className="mt-2.5 border border-black bg-slate-50/60 print:bg-white px-3 py-2 text-[9.5px] leading-snug text-black break-inside-avoid">
          <div className="flex items-center gap-1.5 font-bold uppercase tracking-wide mb-1">
            <BookOpen className="w-3 h-3 no-print text-slate-700" />
            <span>Rujukan Standar SOP Pendinginan Makanan (Program MBG / BGN &amp; Permenkes Jasaboga)</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-0.5">
            {PENDINGINAN_SOP_REFERENCE_ITEMS.map((refItem) => (
              <div key={refItem.label}>
                <span className="font-bold">{refItem.label}:</span> {refItem.standard}
              </div>
            ))}
          </div>
        </div>

        {/* Bottom 3-Column Bordered Signature Table matching PDF Page 2 */}
        {pendinginanSigMode === "ttd_profil" ? (
          <AutoSignatureBlock
            profile={profile}
            docKey="sop"
            presetKey="sop_pendinginan"
            dateText={formattedDateFull}
            showDigitalTtd={showDigitalTtd}
          />
        ) : (
          <div className="mt-4 print:break-inside-avoid break-inside-avoid text-black">
            <table className="w-full border-collapse border border-black text-[10.5px] text-center">
              <thead>
                <tr style={{ backgroundColor: "#D9D9D9" }}>
                  <th className="border border-black px-2 py-1.5 font-bold w-1/3">Juru Masak</th>
                  <th className="border border-black px-2 py-1.5 font-bold w-1/3">Ahli Gizi</th>
                  <th className="border border-black px-2 py-1.5 font-bold w-1/3">
                    Kepala SPPG / Verifikator
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="border border-black px-2 py-2 align-bottom h-24">
                    <div className="flex flex-col items-center justify-end h-full">
                      <SignatureImagePreview
                        src={showDigitalTtd ? ttdConfig.ttdImageChef : ""}
                        alt="TTD Juru Masak"
                        dimensions={chefTtdDims}
                      />
                      <input
                        type="text"
                        disabled={sheetLocked}
                        value={rec.juruMasakNama || ""}
                        onChange={(e) =>
                          updatePendinginanDay(plan.id, dateStr, (r) => ({
                            ...r,
                            juruMasakNama: e.target.value,
                          }))
                        }
                        className="w-full bg-transparent text-center font-bold underline text-[10.5px] text-black focus:outline-none focus:bg-indigo-50/40 disabled:opacity-80"
                        placeholder={profile.namaChef || "Nama Juru Masak"}
                      />
                      <p className="text-[10px] mt-0.5">{rec.tanggalLabel ?? formattedDateFull}</p>
                    </div>
                  </td>
                  <td className="border border-black px-2 py-2 align-bottom h-24">
                    <div className="flex flex-col items-center justify-end h-full">
                      <SignatureImagePreview
                        src={showDigitalTtd ? ttdConfig.ttdImageAhliGizi : ""}
                        alt="TTD Ahli Gizi"
                        dimensions={ahliGiziTtdDims}
                      />
                      <input
                        type="text"
                        disabled={sheetLocked}
                        value={rec.ahliGiziNama || ""}
                        onChange={(e) =>
                          updatePendinginanDay(plan.id, dateStr, (r) => ({
                            ...r,
                            ahliGiziNama: e.target.value,
                          }))
                        }
                        className="w-full bg-transparent text-center font-bold underline text-[10.5px] text-black focus:outline-none focus:bg-indigo-50/40 disabled:opacity-80"
                        placeholder={profile.namaAhliGizi || "Nama Ahli Gizi"}
                      />
                      <p className="text-[10px] mt-0.5">{rec.tanggalLabel ?? formattedDateFull}</p>
                    </div>
                  </td>
                  <td className="border border-black px-2 py-2 align-bottom h-24">
                    <div className="flex flex-col items-center justify-end h-full">
                      <SignatureImagePreview
                        src={showDigitalTtd ? ttdConfig.ttdImageKepala : ""}
                        alt="TTD Kepala SPPG"
                        dimensions={kepalaTtdDims}
                      />
                      <input
                        type="text"
                        disabled={sheetLocked}
                        value={rec.kepalaSppgNama || ""}
                        onChange={(e) =>
                          updatePendinginanDay(plan.id, dateStr, (r) => ({
                            ...r,
                            kepalaSppgNama: e.target.value,
                          }))
                        }
                        className="w-full bg-transparent text-center font-bold underline text-[10.5px] text-black focus:outline-none focus:bg-indigo-50/40 disabled:opacity-80"
                        placeholder={profile.namaKepala || "Nama Kepala SPPG"}
                      />
                      <p className="text-[10px] mt-0.5">{rec.tanggalLabel ?? formattedDateFull}</p>
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
            <IdSppgFooterStrip profile={profile} />
          </div>
        )}
      </div>
    );
  };

  // Build ordered worksheets list: every selected SOP Form × every selected Kelompok Sasaran
  const orderedSheetElements = (() => {
    const elements: React.ReactNode[] = [];
    let sheetIndex = 0;

    selectedSubTabs.forEach((subTab) => {
      selectedPlans.forEach((plan) => {
        const wrapperId = `sop-sheet-${subTab}-${plan.id}`;
        if (subTab === "organoleptik") {
          const dates = organoPrintAll ? activeDates : [effectiveOrganoDate];
          dates.forEach((dStr, dIdx) => {
            elements.push(
              <div
                key={`${wrapperId}-${dStr}-${dIdx}`}
                id={dIdx === 0 ? wrapperId : undefined}
              >
                {renderOrganoleptikSheet(plan, dStr, sheetIndex > 0)}
              </div>
            );
            sheetIndex += 1;
          });
        } else if (subTab === "pemorsian") {
          const dates = organoPrintAll ? activeDates : [effectiveOrganoDate];
          dates.forEach((dStr, dIdx) => {
            elements.push(
              <div
                key={`${wrapperId}-${dStr}-${dIdx}`}
                id={dIdx === 0 ? wrapperId : undefined}
              >
                {renderPemorsianSheet(plan, dStr, sheetIndex > 0)}
              </div>
            );
            sheetIndex += 1;
          });
        } else if (subTab === "pendinginan") {
          const dates = organoPrintAll ? activeDates : [effectiveOrganoDate];
          dates.forEach((dStr, dIdx) => {
            elements.push(
              <div
                key={`${wrapperId}-${dStr}-${dIdx}`}
                id={dIdx === 0 ? wrapperId : undefined}
              >
                {renderPendinginanSheet(plan, dStr, sheetIndex > 0)}
              </div>
            );
            sheetIndex += 1;
          });
        } else if (subTab === "sampel") {
          elements.push(
            <div key={wrapperId} id={wrapperId}>
              {renderSampelSheet(plan, sheetIndex > 0)}
            </div>
          );
          sheetIndex += 1;
        } else if (subTab === "penyimpanan") {
          elements.push(
            <div key={wrapperId} id={wrapperId}>
              {renderPenyimpananSheet(plan, sheetIndex > 0)}
            </div>
          );
          sheetIndex += 1;
        } else {
          elements.push(
            <div key={wrapperId} id={wrapperId}>
              {renderSuhuSheet(subTab, plan, sheetIndex > 0)}
            </div>
          );
          sheetIndex += 1;
        }
      });
    });

    return elements;
  })();

  return (
    <div id="form-sop-tab" className="space-y-5 font-sans">
      {lockNotice && (
        <div className="px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-semibold flex flex-wrap items-center justify-between gap-2 no-print">
          <span className="flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            {lockNotice}
          </span>
          <div className="flex items-center gap-2">
            {onToggleDateLock && isLocked && !isLockedProp && (
              <button
                type="button"
                onClick={() => {
                  void onToggleDateLock(selectedDayNumber, effectiveOrganoDate, false);
                  setLockNotice(null);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold cursor-pointer"
              >
                <Unlock className="w-3 h-3" />
                Buka Kunci Hari Ini untuk Edit
              </button>
            )}
            <button
              type="button"
              onClick={() => setLockNotice(null)}
              className="p-1 text-amber-700 hover:text-amber-950 cursor-pointer"
              aria-label="Tutup peringatan kunci SOP"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {sopDateError && (
        <div
          role="alert"
          className="px-4 py-2.5 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-semibold flex flex-wrap items-center justify-between gap-2 no-print"
        >
          <span className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{sopDateError}</span>
          </span>
          <div className="flex items-center gap-2">
            {onOpenGlobalScheduleConfig && (
              <button
                type="button"
                onClick={onOpenGlobalScheduleConfig}
                className="px-2.5 py-1 rounded-lg bg-white border border-rose-300 text-rose-800 hover:bg-rose-100 text-[11px] font-bold cursor-pointer"
              >
                Buka Global Schedule
              </button>
            )}
            <button
              type="button"
              onClick={() => setSopDateError(null)}
              className="p-1 text-rose-700 hover:text-rose-950 cursor-pointer"
              aria-label="Tutup peringatan validasi tanggal SOP"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* STRUCTURED FORM SOP COMMAND BAR & SELECTOR MATRIX */}
      <div className="bg-white rounded-xl sm:rounded-2xl border border-slate-200 overflow-hidden no-print">
        {/* Tier 1: Title, Metadata & Primary Export / Utility Dock */}
        <div className="p-3.5 sm:px-5 sm:py-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                Form SOP Operasional SPPG
              </h2>
              {isLocked && (
                <>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 border border-amber-300 text-[11px] font-bold">
                    <Lock className="w-3 h-3" />
                    Terkunci
                  </span>
                  {onToggleDateLock && !isLockedProp && (
                    <button
                      type="button"
                      onClick={() => {
                        void onToggleDateLock(selectedDayNumber, effectiveOrganoDate, false);
                        setLockNotice(null);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold cursor-pointer whitespace-nowrap"
                    >
                      <Unlock className="w-3 h-3" />
                      Buka Kunci Hari Ini
                    </button>
                  )}
                </>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-1 tabular-nums flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
              <span className="font-medium text-slate-700">
                {activeMonthName} {activeYear}
              </span>
              <span aria-hidden="true">·</span>
              <span>{activeDates.length} hari aktif</span>
              <span aria-hidden="true">·</span>
              <span>
                {selectedSubTabs.length} form × {selectedPlans.length} sasaran ({multiSheetCount} lembar)
              </span>
              <span aria-hidden="true">·</span>
              <span>ID SPPG: {profile.idSPPG || "Belum diisi"}</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <WordDownloadControl
              paperSize={paperSize}
              onPaperSizeChange={setPaperSize}
              defaultOrientation={
                selectedSubTabs.includes("penyimpanan") || selectedSubTabs.includes("pendinginan")
                  ? "landscape"
                  : "portrait"
              }
              previewTitle={`Form SOP (${selectedSubTabs
                .map((t) => SOP_TAB_LABELS[t])
                .join(" · ")})`}
              onDownload={handleExportWord}
            />
            <div className="inline-flex flex-wrap items-center gap-1.5 xl:pl-2 xl:border-l xl:border-slate-200">
              <button
                type="button"
                onClick={handleExportExcel}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Excel
              </button>
              <button
                type="button"
                onClick={handleSaveSopToArchive}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold transition shadow-xs cursor-pointer whitespace-nowrap shrink-0"
              >
                <Archive className="w-3.5 h-3.5" />
                Simpan Arsip
              </button>
              <button
                type="button"
                disabled={isLocked}
                onClick={() => {
                  if (!guardSopUnlocked()) return;
                  setConfirmResetModal(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
                title="Muat ulang isian form SOP aktif dari Master Menu & Profil SPPG"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Sinkron Ulang
              </button>
              <button
                type="button"
                onClick={() => setShowSopSettings((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                  showSopSettings
                    ? "bg-slate-900 border-slate-900 text-white"
                    : "bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700"
                }`}
                aria-expanded={showSopSettings}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Pengaturan</span>
                {showSopSettings ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Tier 2: Structured 2-Column Selector Matrix (1. Formulir SOP & 2. Sasaran Menu) */}
        <div className="border-t border-slate-200 bg-slate-50/60 grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
          {/* Column A: 1. Formulir SOP (grouped into Pemeriksaan & Sampel vs Pemantauan Suhu) */}
          <div className="lg:col-span-8 p-3.5 sm:px-5 sm:py-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-800">
                  1. Formulir SOP
                </span>
                <span className="text-[11px] text-slate-500 tabular-nums">
                  {selectedSubTabs.length} dari {VALID_SOP_TABS.length} aktif
                </span>
              </div>
              <div className="inline-flex items-center gap-1 p-0.5 bg-white border border-slate-200 rounded-lg">
                <button
                  type="button"
                  onClick={selectAllSubTabs}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition cursor-pointer whitespace-nowrap ${
                    selectedSubTabs.length === VALID_SOP_TABS.length
                      ? "bg-indigo-600 text-white"
                      : "text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  Pilih Semua ({VALID_SOP_TABS.length})
                </button>
                {selectedSubTabs.length > 1 && (
                  <button
                    type="button"
                    onClick={() => selectSingleSubTab(selectedSubTabs[0])}
                    className="px-2.5 py-1 rounded-md text-[11px] font-semibold text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition cursor-pointer whitespace-nowrap"
                  >
                    Fokus 1 Form
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-2.5">
              {(
                [
                  {
                    groupLabel: "Pemeriksaan, Pemorsian & Sampel",
                    items: [
                      { tab: "organoleptik" as SopSubTabType, label: "Uji Organoleptik", tag: "Lamp. 3", icon: ClipboardCheck, accent: "text-teal-600" },
                      { tab: "pemorsian" as SopSubTabType, label: "Checklist Pemorsian", tag: "Lamp. 2", icon: Scale, accent: "text-emerald-600" },
                      { tab: "sampel" as SopSubTabType, label: "Pengambilan Sampel", tag: "Lamp. 2", icon: TestTube2, accent: "text-indigo-600" },
                      { tab: "penyimpanan" as SopSubTabType, label: "Penyimpanan Sampel", tag: "Chiller", icon: ThermometerSnowflake, accent: "text-sky-600" },
                    ],
                  },
                  {
                    groupLabel: "Pemantauan Suhu Operasional",
                    items: [
                      { tab: "suhu_masak" as SopSubTabType, label: "Suhu Makanan Masak", tag: "Masak", icon: Flame, accent: "text-orange-600" },
                      { tab: "pendinginan" as SopSubTabType, label: "Suhu & Pendinginan", tag: "Cooling", icon: Thermometer, accent: "text-cyan-600" },
                      { tab: "suhu_ompreng" as SopSubTabType, label: "Suhu Masuk Ompreng", tag: "Distribusi", icon: Utensils, accent: "text-amber-600" },
                    ],
                  },
                ]
              ).map((group) => (
                <div key={group.groupLabel} className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-slate-500">
                    {group.groupLabel}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-1.5">
                    {group.items.map(({ tab, label, tag, icon: Icon, accent }) => {
                      const isSelected = selectedSubTabs.includes(tab);
                      return (
                        <button
                          key={tab}
                          type="button"
                          onClick={() => toggleSubTab(tab)}
                          aria-pressed={isSelected}
                          title={
                            isSelected
                              ? `${SOP_TAB_LABELS[tab]} (aktif — klik untuk sembunyikan)`
                              : `Tampilkan ${SOP_TAB_LABELS[tab]}`
                          }
                          className={`group flex items-center gap-2 px-2.5 py-2 rounded-lg border text-left transition cursor-pointer min-h-[40px] ${
                            isSelected
                              ? "bg-white border-indigo-600 ring-1 ring-indigo-600/20 text-slate-900 shadow-2xs"
                              : "bg-white/60 border-slate-200 text-slate-600 hover:bg-white hover:border-slate-300 hover:text-slate-900"
                          }`}
                        >
                          <span
                            className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 transition ${
                              isSelected
                                ? "bg-indigo-600 border-indigo-600 text-white"
                                : "bg-white border-slate-300 group-hover:border-slate-400"
                            }`}
                          >
                            {isSelected && <Check className="w-2.5 h-2.5" />}
                          </span>
                          <Icon
                            className={`w-3.5 h-3.5 shrink-0 ${
                              isSelected ? accent : "text-slate-400 group-hover:text-slate-600"
                            }`}
                          />
                          <span className="min-w-0 flex-1 flex items-center justify-between gap-1">
                            <span className="text-xs font-semibold truncate">
                              {label}
                            </span>
                            <span
                              className={`text-[10px] font-medium shrink-0 ${
                                isSelected ? "text-indigo-700" : "text-slate-400"
                              }`}
                            >
                              {tag}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Column B: 2. Kategori PM & Sasaran Menu (Sinkron Jumlah PM Tanggal Aktif & Menu Harian) */}
          <div className="lg:col-span-4 p-3.5 sm:px-5 sm:py-4 space-y-2.5 flex flex-col">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-bold text-slate-800">
                    2. Kategori PM &amp; Menu
                  </span>
                  {plans.length > 0 && (
                    <span className="text-[11px] text-slate-500 tabular-nums">
                      {draftSelectedIds.length}/{plans.length}
                      {hasUnsavedCategoryChanges ? " · draft" : ""}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-500 tabular-nums truncate">
                  Tgl aktif: Hari {selectedDayNumber} · {formatCompactTabDate(effectiveOrganoDate)}
                </p>
              </div>

              <div className="inline-flex items-center gap-0.5 p-0.5 bg-white border border-slate-200 rounded-lg shrink-0">
                <button
                  type="button"
                  onClick={() => setSasaranMode("kategori_pm")}
                  className={`px-2 py-1 rounded-md text-[11px] font-bold transition cursor-pointer whitespace-nowrap ${
                    sasaranSelectionMode === "kategori_pm"
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                  title="Pilih per kategori Penerima Manfaat (sesuai update jumlah PM per tanggal)"
                >
                  Kategori PM
                </button>
                <button
                  type="button"
                  onClick={() => setSasaranMode("paket_menu")}
                  className={`px-2 py-1 rounded-md text-[11px] font-bold transition cursor-pointer whitespace-nowrap ${
                    sasaranSelectionMode === "paket_menu"
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                  title="Pilih per paket gabungan Master Menu"
                >
                  Paket Menu
                </button>
              </div>
            </div>

            {plans.length > 0 && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500 truncate">
                  {sasaranSelectionMode === "kategori_pm"
                    ? "Centang kategori lalu klik Simpan Pilihan"
                    : "Centang paket menu lalu klik Simpan Pilihan"}
                </span>
                <div className="inline-flex items-center gap-1 shrink-0">
                  {draftSelectedIds.length < plans.length && (
                    <button
                      type="button"
                      onClick={selectAllPlans}
                      className="px-2 py-0.5 rounded-md border border-slate-200 bg-white text-[11px] font-bold text-indigo-700 hover:bg-indigo-50 transition cursor-pointer whitespace-nowrap"
                    >
                      Semua ({plans.length})
                    </button>
                  )}
                  {draftSelectedIds.length > 1 && (
                    <button
                      type="button"
                      onClick={() => selectSinglePlan(draftSelectedIds[0] || plans[0].id)}
                      className="px-2 py-0.5 rounded-md border border-slate-200 bg-white text-[11px] font-semibold text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition cursor-pointer whitespace-nowrap"
                    >
                      1 Saja
                    </button>
                  )}
                  {draftSelectedIds.length > 0 && (
                    <button
                      type="button"
                      onClick={clearDraftPlanSelection}
                      className="px-2 py-0.5 rounded-md border border-slate-200 bg-white text-[11px] font-semibold text-slate-500 hover:text-rose-700 hover:bg-rose-50 transition cursor-pointer whitespace-nowrap"
                    >
                      Kosongkan
                    </button>
                  )}
                </div>
              </div>
            )}

            {plans.length === 0 ? (
              <div className="text-xs text-slate-500 italic py-2">
                Belum ada kategori penerima manfaat yang terinput (PM &gt; 0) pada tanggal {formatCompactTabDate(effectiveOrganoDate)} di tab Penerima Manfaat.
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-1.5 max-h-[210px] overflow-y-auto pr-0.5">
                  {plans.map((p) => {
                    const checked = draftSelectedIds.includes(p.id);
                    const isAlergiCard = p.dietType === "Alergi";
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => togglePlanSelection(p.id)}
                        aria-pressed={checked}
                        className={`group flex flex-col gap-0.5 px-3 py-2 rounded-lg border text-left transition cursor-pointer ${
                          checked
                            ? isAlergiCard
                              ? "bg-white border-orange-600 ring-1 ring-orange-500/20 text-slate-900 shadow-2xs"
                              : "bg-white border-slate-900 ring-1 ring-slate-900/15 text-slate-900 shadow-2xs"
                            : "bg-white/60 border-slate-200 text-slate-600 hover:bg-white hover:border-slate-300 hover:text-slate-900"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 w-full">
                          <span className="flex items-center gap-2 min-w-0">
                            <span
                              className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 transition ${
                                checked
                                  ? isAlergiCard
                                    ? "bg-orange-600 border-orange-600 text-white"
                                    : "bg-slate-900 border-slate-900 text-white"
                                  : "bg-white border-slate-300 group-hover:border-slate-400"
                              }`}
                            >
                              {checked && <Check className="w-2.5 h-2.5" />}
                            </span>
                            <span className="text-xs font-bold truncate">
                              {p.title}
                            </span>
                          </span>
                          <span className="inline-flex items-center gap-1.5 shrink-0 text-[11px] tabular-nums">
                            <span
                              className={`font-bold ${
                                checked ? "text-emerald-700" : "text-slate-500"
                              }`}
                            >
                              {p._pmCountOnActiveDate.toLocaleString("id-ID")} PM
                            </span>
                            <span className="text-slate-300" aria-hidden="true">·</span>
                            <span
                              className={`font-medium ${
                                isAlergiCard
                                  ? "text-orange-700"
                                  : checked
                                    ? "text-slate-600"
                                    : "text-slate-400"
                              }`}
                            >
                              {p.dietType}
                            </span>
                          </span>
                        </div>
                        <div className="pl-6 text-[11px] text-slate-500 truncate w-full">
                          {p._pmCategoryId ? (
                            <>
                              <span className="font-medium text-slate-600">
                                {p._sourcePlanTitle}
                              </span>
                              {!p._isExplicitlyMapped && (
                                <span className="text-amber-700"> (default)</span>
                              )}
                              <span className="mx-1" aria-hidden="true">·</span>
                              <span>
                                {p._activeDayMenuName || "Menu harian belum diisi"}
                              </span>
                            </>
                          ) : (
                            <span>
                              {p._activeDayMenuName || "Menu harian belum diisi"}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Save & Apply Category Selection Footer */}
                <div className="pt-2.5 mt-auto border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 text-[11px]">
                    {draftSelectedIds.length === 0 ? (
                      <span className="font-semibold text-rose-700">
                        Pilih minimal 1 kategori untuk ditampilkan
                      </span>
                    ) : hasUnsavedCategoryChanges ? (
                      <span className="font-semibold text-amber-700">
                        {draftSelectedIds.length} dipilih · Belum disimpan
                      </span>
                    ) : (
                      <span className="font-semibold text-emerald-700">
                        Tersimpan · {selectedPlans.length} tampil di lembar kerja
                      </span>
                    )}
                  </div>
                  <div className="inline-flex items-center gap-1.5 shrink-0">
                    {hasUnsavedCategoryChanges && (
                      <button
                        type="button"
                        onClick={discardDraftPlanSelection}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 text-[11px] font-semibold transition cursor-pointer whitespace-nowrap"
                      >
                        Batal
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={draftSelectedIds.length === 0}
                      onClick={handleSaveCategorySelection}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed ${
                        hasUnsavedCategoryChanges
                          ? "bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs"
                          : "bg-slate-900 hover:bg-slate-800 text-white"
                      }`}
                      title="Simpan kategori terpilih dan pastikan lembar kerja SOP tampil sesuai pilihan"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {hasUnsavedCategoryChanges
                        ? `Simpan & Tampilkan (${draftSelectedIds.length})`
                        : "Simpan Pilihan"}
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Tier 3: Structured Period Filter & Contextual Bulk Action Toolbar */}
        <div className="border-t border-slate-200 px-3.5 py-2.5 sm:px-5 bg-white flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          {/* Left: Period / Date Scope Filters */}
          <div className="flex flex-wrap items-center gap-2">
            {(selectedSubTabs.includes("sampel") ||
              selectedSubTabs.includes("penyimpanan") ||
              selectedSubTabs.includes("suhu_masak") ||
              selectedSubTabs.includes("suhu_ompreng")) && (
              <div className="inline-flex items-center gap-1.5">
                <span className="text-[11px] font-semibold text-slate-500 hidden sm:inline whitespace-nowrap">
                  Minggu:
                </span>
                <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 border border-slate-200 rounded-lg overflow-x-auto max-w-full">
                  {[
                    { id: "all", label: `Semua (${activeDates.length} Hr)` },
                    { id: "1", label: "M1" },
                    { id: "2", label: "M2" },
                    { id: "3", label: "M3" },
                    { id: "4", label: "M4" },
                    { id: "5", label: "M5" },
                  ].map((w) => (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => setWeekFilter(w.id)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition cursor-pointer whitespace-nowrap tabular-nums ${
                        weekFilter === w.id
                          ? "bg-white text-slate-900 shadow-2xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {w.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {(selectedSubTabs.includes("organoleptik") ||
              selectedSubTabs.includes("pemorsian") ||
              selectedSubTabs.includes("pendinginan")) && (
              <button
                type="button"
                onClick={() => setOrganoPrintAll((v) => !v)}
                aria-pressed={organoPrintAll}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer whitespace-nowrap ${
                  organoPrintAll
                    ? "bg-indigo-600 text-white border-indigo-600 shadow-2xs"
                    : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                }`}
              >
                <Calendar className="w-3.5 h-3.5 shrink-0" />
                <span className="tabular-nums">
                  {organoPrintAll
                    ? `Semua Tanggal (${activeDates.length} Tgl × ${selectedPlans.length} Sasaran)`
                    : "Tampilkan Semua Tanggal"}
                </span>
              </button>
            )}
          </div>

          {/* Right: Grouped Contextual Form Actions */}
          {(selectedSubTabs.includes("sampel") ||
            selectedSubTabs.includes("penyimpanan") ||
            selectedSubTabs.includes("suhu_masak") ||
            selectedSubTabs.includes("suhu_ompreng")) && (
            <fieldset
              disabled={isLocked}
              className="flex flex-wrap items-center gap-2 min-w-0 disabled:opacity-60"
            >
              {selectedSubTabs.includes("sampel") && (
                <div className="inline-flex flex-wrap items-center gap-1 bg-slate-50 border border-slate-200 rounded-lg p-1">
                  <span className="px-1.5 text-[10px] font-bold text-slate-500">
                    Sampel
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowTeamEditor((v) => !v)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap disabled:cursor-not-allowed ${
                      showTeamEditor
                        ? "bg-indigo-600 text-white shadow-2xs"
                        : "bg-white border border-slate-200 hover:bg-slate-50 text-slate-700"
                    }`}
                  >
                    <Users
                      className={`w-3.5 h-3.5 ${
                        showTeamEditor ? "text-white" : "text-indigo-600"
                      }`}
                    />
                    {showTeamEditor ? "Tutup Tim" : "Atur Tim Petugas"}
                  </button>
                  <button
                    type="button"
                    onClick={applyTeamsAcrossMonth}
                    className="px-2.5 py-1 rounded-md bg-white border border-slate-200 hover:bg-indigo-50 hover:border-indigo-200 text-indigo-700 text-xs font-semibold transition cursor-pointer whitespace-nowrap disabled:cursor-not-allowed"
                  >
                    Terapkan ke Semua Tanggal
                  </button>
                </div>
              )}

              {selectedSubTabs.includes("penyimpanan") && (
                <div className="inline-flex flex-wrap items-center gap-1 bg-slate-50 border border-slate-200 rounded-lg p-1">
                  <span className="px-1.5 text-[10px] font-bold text-slate-500">
                    Chiller
                  </span>
                  <button
                    type="button"
                    onClick={() => applyAllPenyimpananKondisi("OK")}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-slate-200 hover:bg-emerald-50 hover:border-emerald-200 text-emerald-700 text-xs font-semibold transition cursor-pointer whitespace-nowrap disabled:cursor-not-allowed"
                  >
                    <Check className="w-3 h-3" />
                    Tandai OK
                  </button>
                  <button
                    type="button"
                    onClick={() => applyAllPenyimpananKondisi("")}
                    className="px-2.5 py-1 rounded-md bg-white border border-slate-200 hover:bg-slate-100 text-slate-600 text-xs font-semibold transition cursor-pointer whitespace-nowrap disabled:cursor-not-allowed"
                  >
                    Blanko Kondisi
                  </button>
                </div>
              )}

              {(selectedSubTabs.includes("suhu_masak") ||
                selectedSubTabs.includes("suhu_ompreng")) && (
                <div className="inline-flex flex-wrap items-center gap-1 bg-slate-50 border border-slate-200 rounded-lg p-1">
                  <span className="px-1.5 text-[10px] font-bold text-slate-500">
                    Suhu
                  </span>
                  <button
                    type="button"
                    onClick={reshuffleUnlockedSuhuTemps}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-slate-200 hover:bg-orange-50 hover:border-orange-200 text-orange-700 text-xs font-semibold transition cursor-pointer whitespace-nowrap disabled:cursor-not-allowed"
                    title="Acak ulang angka suhu acak otomatis (baris yang diubah manual tetap dipertahankan)"
                  >
                    <Shuffle className="w-3 h-3" />
                    Acak Suhu
                  </button>
                  <button
                    type="button"
                    onClick={() => applyAllSuhuParaf(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-slate-200 hover:bg-emerald-50 hover:border-emerald-200 text-emerald-700 text-xs font-semibold transition cursor-pointer whitespace-nowrap disabled:cursor-not-allowed"
                  >
                    <Check className="w-3 h-3" />
                    Paraf Semua
                  </button>
                  <button
                    type="button"
                    onClick={() => applyAllSuhuParaf(false)}
                    className="px-2.5 py-1 rounded-md bg-white border border-slate-200 hover:bg-slate-100 text-slate-600 text-xs font-semibold transition cursor-pointer whitespace-nowrap disabled:cursor-not-allowed"
                  >
                    Kosongkan Paraf
                  </button>
                </div>
              )}
            </fieldset>
          )}
        </div>


        {/* Inline Officer Team Editor (when opened for Sampel) */}
        {selectedSubTabs.includes("sampel") && showTeamEditor && (
          <fieldset disabled={isLocked} className="p-3.5 sm:px-5 sm:py-4 border-t border-slate-200 bg-slate-50/40 space-y-3 min-w-0 disabled:opacity-80">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {officerTeams.map((team, tIdx) => (
                <div
                  key={team.id}
                  className="p-3 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <input
                      type="text"
                      value={team.label}
                      onChange={(e) => {
                        const next = [...officerTeams];
                        next[tIdx] = { ...team, label: e.target.value };
                        updateSop({ sampelTeams: next });
                      }}
                      className="text-xs font-bold text-slate-800 bg-white border border-slate-200 rounded-lg px-2.5 py-1 flex-1 focus:outline-none focus:border-indigo-500"
                    />
                    {officerTeams.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          const next = officerTeams.filter((_, i) => i !== tIdx);
                          updateSop({ sampelTeams: next });
                        }}
                        className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                        title="Hapus tim"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <textarea
                    rows={3}
                    value={team.members.join("\n")}
                    onChange={(e) => {
                      const next = [...officerTeams];
                      next[tIdx] = {
                        ...team,
                        members: e.target.value.split("\n"),
                      };
                      updateSop({ sampelTeams: next });
                    }}
                    placeholder="Satu nama petugas per baris"
                    className="w-full text-xs text-slate-800 bg-white border border-slate-200 rounded-lg p-2 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() =>
                updateSop({
                  sampelTeams: [
                    ...officerTeams,
                    {
                      id: `team_${Date.now()}`,
                      label: `Tim Pengantaran ${officerTeams.length + 1}`,
                      members: ["Petugas 1", "Petugas 2", "Petugas 3"],
                    },
                  ],
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Tambah Tim Petugas
            </button>
          </fieldset>
        )}

        {/* Collapsible Advanced Settings Drawer (Period, KOP/TTD, Signature Modes, Chiller Defaults) */}
        {showSopSettings && (
          <fieldset
            disabled={isLocked}
            className="p-3.5 sm:px-5 sm:py-4 border-t border-slate-200 bg-slate-50/40 space-y-4 min-w-0 disabled:opacity-80"
          >
            {/* Group A: Periode, Pola Tanggal & KOP/TTD */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-slate-500 block">
                  Bulan Aktif (Tanggal Otomatis)
                </label>
                <input
                  type="month"
                  value={defaultMonth}
                  min={activePeriodBounds.minMonth || undefined}
                  max={activePeriodBounds.maxMonth || undefined}
                  title={`Periode aktif Global Schedule Control Bar: ${activePeriodBounds.periodLabel}`}
                  onChange={(e) => {
                    const check = validateMonthAgainstActivePeriod(
                      e.target.value,
                      effectivePeriodDates,
                      effectiveScheduleConfig,
                      "Bulan Aktif Form SOP"
                    );
                    if (!check.valid) {
                      setSopDateError(
                        check.error ||
                          "Bulan Aktif Form SOP berada di luar periode perencanaan aktif Global Schedule Control Bar."
                      );
                      return;
                    }
                    setSopDateError(null);
                    updateSop({ activeMonth: e.target.value });
                    setSelectedDate("");
                  }}
                  className={`w-full px-3 py-2 rounded-lg border text-xs font-semibold text-slate-800 bg-slate-50/50 focus:outline-none tabular-nums ${
                    sopDateError
                      ? "border-rose-400 focus:border-rose-500"
                      : "border-slate-200 focus:border-indigo-500"
                  }`}
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-slate-500 block">
                  Pola Tanggal Harian
                </label>
                <div className="flex gap-1.5">
                  <select
                    value={dateMode}
                    onChange={(e) =>
                      updateSop({ dateMode: e.target.value as "bulan_aktif" | "siklus" })
                    }
                    className="flex-1 px-2.5 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-800 bg-slate-50/50 focus:outline-none focus:border-indigo-500"
                  >
                    <option value="bulan_aktif">Bulan Aktif Penuh</option>
                    <option value="siklus">Tanggal Siklus Menu</option>
                  </select>
                  {dateMode === "bulan_aktif" && (
                    <select
                      value={workDaysPerWeek}
                      onChange={(e) =>
                        updateSop({ workDaysPerWeek: Number(e.target.value) as 5 | 6 | 7 })
                      }
                      className="w-24 px-2 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-800 bg-slate-50/50 focus:outline-none focus:border-indigo-500 tabular-nums"
                      title="Jumlah hari operasional per minggu"
                    >
                      <option value={5}>5 Hr/Mgg</option>
                      <option value={6}>6 Hr/Mgg</option>
                      <option value={7}>7 Hr/Mgg</option>
                    </select>
                  )}
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-slate-500 block">
                  KOP &amp; TTD dari Profil SPPG
                </label>
                <div className="flex flex-wrap items-center gap-4 pt-2 text-xs text-slate-700 font-medium">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer select-none whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={sopData.showKop ?? true}
                      onChange={(e) => updateSop({ showKop: e.target.checked })}
                      className="w-3.5 h-3.5 accent-indigo-600 cursor-pointer"
                    />
                    <span>KOP Surat</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer select-none whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={showDigitalTtd}
                      onChange={(e) => updateSop({ showDigitalTtd: e.target.checked })}
                      className="w-3.5 h-3.5 accent-indigo-600 cursor-pointer"
                    />
                    <span>Scan TTD</span>
                  </label>
                </div>
              </div>
            </div>

            {/* Group B: Format TTD Formulir Aktif */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-3 border-t border-slate-100">
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-slate-500 block">
                  Format TTD Organoleptik
                </label>
                <select
                  value={organoSigMode}
                  onChange={(e) =>
                    updateSop({
                      organoleptikSignatureMode: e.target.value as "petugas" | "ttd_profil",
                    })
                  }
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 bg-slate-50/50 focus:outline-none focus:border-indigo-500"
                >
                  <option value="petugas">Petugas Pemeriksaan (Lamp. 3)</option>
                  <option value="ttd_profil">TTD Terpusat Profil SPPG</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-slate-500 block">
                  Format TTD Pemorsian
                </label>
                <select
                  value={pemorsianSigMode}
                  onChange={(e) =>
                    updateSop({
                      pemorsianSignatureMode: e.target.value as "pengawas_gizi" | "ttd_profil",
                    })
                  }
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 bg-slate-50/50 focus:outline-none focus:border-indigo-500"
                >
                  <option value="pengawas_gizi">Pengawas Gizi (Lamp. 2)</option>
                  <option value="ttd_profil">TTD Terpusat Profil SPPG</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-slate-500 block">
                  Format TTD Pendinginan
                </label>
                <select
                  value={pendinginanSigMode}
                  onChange={(e) =>
                    updateSop({
                      pendinginanSignatureMode: e.target.value as "tabel_3_kolom" | "ttd_profil",
                    })
                  }
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 bg-slate-50/50 focus:outline-none focus:border-indigo-500"
                >
                  <option value="tabel_3_kolom">Tabel 3 Kolom (Juru Masak · Ahli Gizi · Kepala)</option>
                  <option value="ttd_profil">TTD Terpusat Profil SPPG</option>
                </select>
              </div>
            </div>

            {/* Group C: Default Chiller & TTD Suhu */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-slate-100">
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-slate-500 block">
                  Default Jumlah Sampel (Chiller)
                </label>
                <input
                  type="text"
                  value={defaultJumlahSampel}
                  onChange={(e) => updateSop({ penyimpananDefaultJumlah: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-800 bg-slate-50/50 focus:outline-none focus:border-indigo-500"
                  placeholder="1 Porsi"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-slate-500 block">
                  Jam Masuk &amp; Keluar Chiller
                </label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={defaultJamMasuk}
                    onChange={(e) => updateSop({ penyimpananDefaultJamMasuk: e.target.value })}
                    className="w-1/2 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-800 bg-slate-50/50 focus:outline-none focus:border-indigo-500 tabular-nums"
                    placeholder="Masuk 07:30"
                  />
                  <input
                    type="text"
                    value={defaultJamKeluar}
                    onChange={(e) => updateSop({ penyimpananDefaultJamKeluar: e.target.value })}
                    className="w-1/2 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-800 bg-slate-50/50 focus:outline-none focus:border-indigo-500 tabular-nums"
                    placeholder="Keluar 07:30"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-slate-500 block">
                  Retensi &amp; Verifikator Chiller
                </label>
                <div className="flex gap-1.5">
                  <select
                    value={retentionDays}
                    onChange={(e) =>
                      updateSop({ penyimpananRetentionDays: Number(e.target.value) })
                    }
                    className="w-1/2 px-2 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-800 bg-slate-50/50 focus:outline-none focus:border-indigo-500"
                  >
                    <option value={1}>24 Jam (+1 Hr)</option>
                    <option value={2}>48 Jam (+2 Hr)</option>
                    <option value={3}>72 Jam (+3 Hr)</option>
                  </select>
                  <select
                    value={penyimpananSigMode}
                    onChange={(e) =>
                      updateSop({
                        penyimpananSignatureMode: e.target.value as
                          | "verifikasi_gambar1"
                          | "kotak_tabel"
                          | "ttd_profil",
                      })
                    }
                    className="w-1/2 px-2 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-800 bg-slate-50/50 focus:outline-none focus:border-indigo-500"
                  >
                    <option value="verifikasi_gambar1">Verifikasi (Gbr. 1)</option>
                    <option value="kotak_tabel">Kotak Tabel</option>
                    <option value="ttd_profil">TTD Profil</option>
                  </select>
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-slate-500 block">
                  Format TTD Laporan Suhu
                </label>
                <select
                  value={suhuSigMode}
                  onChange={(e) =>
                    updateSop({
                      suhuSignatureMode: e.target.value as "pengawas_gizi" | "ttd_profil",
                    })
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-800 bg-slate-50/50 focus:outline-none focus:border-indigo-500"
                >
                  <option value="pengawas_gizi">Pengawas Gizi</option>
                  <option value="ttd_profil">TTD Terpusat Profil SPPG</option>
                </select>
              </div>
            </div>

            {(penyimpananSigMode !== "ttd_profil" || suhuSigMode === "pengawas_gizi") && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100">
                {penyimpananSigMode !== "ttd_profil" && (
                  <>
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-slate-500 block">
                        Keterangan Verifikasi Chiller
                      </label>
                      <input
                        type="text"
                        value={penyimpananVerifikatorPrefix}
                        onChange={(e) =>
                          updateSop({ penyimpananVerifikatorPrefix: e.target.value })
                        }
                        placeholder="Disusun oleh,"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-800 bg-slate-50/50 focus:outline-none focus:border-indigo-500"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-slate-500 block">
                        Pejabat Verifikasi Chiller
                      </label>
                      <select
                        value={penyimpananVerifikatorRole}
                        onChange={(e) =>
                          updateSop({
                            penyimpananVerifikatorRole: e.target.value as TtdSignerKey,
                          })
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-800 bg-slate-50/50 focus:outline-none focus:border-indigo-500"
                      >
                        <option value="ahliGizi">
                          {ttdConfig.jabatanAhliGizi || "Pengawas Gizi"} ({profile.namaAhliGizi || "Ahli Gizi"})
                        </option>
                        <option value="kepala">
                          {ttdConfig.jabatanKepala || "Kepala SPPG"} ({profile.namaKepala || "Kepala SPPG"})
                        </option>
                        <option value="chef">
                          {ttdConfig.jabatanChef || "Juru Masak / Chef"} ({profile.namaChef || "Belum diisi"})
                        </option>
                        <option value="asistenLapangan">
                          {ttdConfig.jabatanAsistenLapangan || "Asisten Lapangan"} ({profile.namaAsistenLapangan || "Belum diisi"})
                        </option>
                        <option value="akuntan">
                          {ttdConfig.jabatanAkuntan || "Akuntan SPPG"} ({profile.namaAkuntan || "Akuntan"})
                        </option>
                        <option value="yayasan">
                          {ttdConfig.jabatanYayasan || "Ketua Yayasan"} ({profile.ketuaYayasan || "Ketua Yayasan"})
                        </option>
                      </select>
                    </div>
                  </>
                )}

                {suhuSigMode === "pengawas_gizi" && (
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-slate-500 block">
                      Pejabat Penandatangan Laporan Suhu
                    </label>
                    <select
                      value={suhuVerifikatorRole}
                      onChange={(e) =>
                        updateSop({
                          suhuVerifikatorRole: e.target.value as TtdSignerKey,
                        })
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-800 bg-slate-50/50 focus:outline-none focus:border-indigo-500"
                    >
                      <option value="ahliGizi">
                        {ttdConfig.jabatanAhliGizi || "Pengawas Gizi"} ({profile.namaAhliGizi || "Ahli Gizi"})
                      </option>
                      <option value="kepala">
                        {ttdConfig.jabatanKepala || "Kepala SPPG"} ({profile.namaKepala || "Kepala SPPG"})
                      </option>
                      <option value="chef">
                        {ttdConfig.jabatanChef || "Juru Masak / Chef"} ({profile.namaChef || "Belum diisi"})
                      </option>
                      <option value="asistenLapangan">
                        {ttdConfig.jabatanAsistenLapangan || "Asisten Lapangan"} ({profile.namaAsistenLapangan || "Belum diisi"})
                      </option>
                      <option value="akuntan">
                        {ttdConfig.jabatanAkuntan || "Akuntan SPPG"} ({profile.namaAkuntan || "Akuntan"})
                      </option>
                      <option value="yayasan">
                        {ttdConfig.jabatanYayasan || "Ketua Yayasan"} ({profile.ketuaYayasan || "Ketua Yayasan"})
                      </option>
                    </select>
                  </div>
                )}
              </div>
            )}
          </fieldset>
        )}

        {/* Archive Saved Confirmation Banner */}
        {savedArchiveNotice && (
          <div className="mx-3.5 mb-3.5 sm:mx-5 sm:mb-4 flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs">
            <div className="flex items-center gap-2 font-semibold">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{savedArchiveNotice}</span>
            </div>
            <div className="flex items-center gap-2">
              {onGoToArsip && (
                <button
                  type="button"
                  onClick={onGoToArsip}
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                >
                  Buka Menu Arsip
                  <ArrowRight className="w-3 h-3" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setSavedArchiveNotice(null)}
                className="p-1 text-emerald-700 hover:text-emerald-950 cursor-pointer"
                aria-label="Tutup notifikasi arsip"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* UNIFORM WORKING DAY & SCHEDULE LOCK PANEL */}
      <UniformWorkingDayPanel
        dates={activeDates}
        totalDays={activeDates.length}
        selectedDay={selectedDayNumber}
        onSelectDay={(dayNum) => {
          const targetDate = activeDates[dayNum - 1];
          if (targetDate) {
            setSelectedDate(targetDate);
            setOrganoPrintAll(false);
          }
        }}
        lockedDateKeys={lockedDateKeys}
        filledDayNumbers={filledDayNumbers}
        panelLabel="Form SOP"
        onToggleDateLock={onToggleDateLock}
        isScheduleLocked={isScheduleLocked}
        lockedMaxDay={lockedMaxDay}
        onActiveDayChange={onActiveDayChange}
        saveSync={saveSync}
        onToggleScheduleLock={onToggleScheduleLock}
        onOpenGlobalScheduleConfig={onOpenGlobalScheduleConfig}
        todayIso={todayIso}
        panelIdPrefix="sop"
      />

      {sopSaveError && (
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-semibold no-print">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{sopSaveError}</span>
          </div>
          <button
            type="button"
            onClick={() => setSopSaveError(null)}
            className="p-1 text-rose-700 hover:text-rose-950 cursor-pointer"
            aria-label="Tutup notifikasi error SOP"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {sopSaveError && (
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-semibold no-print">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{sopSaveError}</span>
          </div>
          <button
            type="button"
            onClick={() => setSopSaveError(null)}
            className="p-1 text-rose-700 hover:text-rose-950 cursor-pointer"
            aria-label="Tutup notifikasi error SOP"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Saved Category Confirmation & Active Worksheet Summary Strip */}
      {savedCategoryNotice && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs no-print">
          <div className="flex items-center gap-2 font-semibold min-w-0">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{savedCategoryNotice}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                document
                  .getElementById("sop-worksheet-anchor")
                  ?.scrollIntoView({ behavior: "smooth", block: "start" })
              }
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer whitespace-nowrap"
            >
              Lihat Lembar Kerja
              <ArrowRight className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => setSavedCategoryNotice(null)}
              className="p-1 text-emerald-700 hover:text-emerald-950 cursor-pointer"
              aria-label="Tutup notifikasi pilihan kategori"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {hasUnsavedCategoryChanges && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs no-print">
          <div className="flex items-center gap-2 font-semibold min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              Ada perubahan pilihan kategori ({draftSelectedIds.length} dipilih). Klik Simpan Pilihan agar lembar kerja di bawah diperbarui.
            </span>
          </div>
          <div className="inline-flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={discardDraftPlanSelection}
              className="px-2.5 py-1 rounded-lg border border-amber-300 bg-white hover:bg-amber-100 text-amber-900 text-[11px] font-semibold cursor-pointer whitespace-nowrap"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={draftSelectedIds.length === 0}
              onClick={handleSaveCategorySelection}
              className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white text-[11px] font-bold cursor-pointer whitespace-nowrap"
            >
              <Save className="w-3 h-3" />
              Simpan &amp; Tampilkan ({draftSelectedIds.length})
            </button>
          </div>
        </div>
      )}

      {/* Active Worksheets Summary Bar */}
      <div
        id="sop-worksheet-anchor"
        className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-xl bg-white border border-slate-200 text-xs no-print"
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-slate-600 min-w-0">
          <span className="font-bold text-slate-900">Lembar Kerja Aktif</span>
          <span className="text-slate-300" aria-hidden="true">·</span>
          <span className="font-medium text-slate-700 tabular-nums">
            {multiSheetCount} lembar ({selectedSubTabs.map((t) => SOP_TAB_LABELS[t]).join(", ")})
          </span>
          <span className="text-slate-300" aria-hidden="true">·</span>
          <span className="text-slate-600">
            Kategori tampil:{" "}
            <strong className="text-slate-900">
              {selectedPlans.length > 0
                ? selectedPlans.map((p) => p.title).join(" · ")
                : "Belum ada kategori aktif"}
            </strong>
          </span>
        </div>
      </div>

      {/* UNIFIED MULTI-WORKSHEET PRINTABLE CANVAS */}
      <div className="bg-slate-100/80 p-2 sm:p-6 rounded-xl sm:rounded-2xl border border-slate-200 overflow-x-auto print:bg-transparent print:p-0 print:border-none">
        <div
          id="print-area-sop-active"
          className="bg-white mx-auto w-full max-w-[297mm] min-w-[680px] p-3 sm:p-8 border border-slate-300 shadow-xs print:border-none print:shadow-none print:p-0 text-black"
          style={{ fontFamily: "Arial, Helvetica, sans-serif" }}
        >
          {orderedSheetElements.length === 0 ? (
            <div className="py-12 px-6 text-center text-slate-500 space-y-1.5">
              <p className="text-sm font-bold text-slate-700">
                Belum ada lembar kerja Form SOP untuk ditampilkan
              </p>
              <p className="text-xs text-slate-500">
                Pastikan jumlah Penerima Manfaat (PM &gt; 0) sudah terisi pada tanggal aktif, lalu pilih kategori di atas dan klik Simpan Pilihan.
              </p>
            </div>
          ) : (
            <fieldset disabled={isLocked} className="min-w-0 disabled:opacity-100 print:opacity-100">
              {orderedSheetElements}
            </fieldset>
          )}
        </div>
      </div>

      {/* In-App Reset Confirm Modal */}
      {confirmResetModal && (
        <div className="fixed inset-0 z-[99999] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="text-base font-bold text-slate-900">
                  Sinkron Ulang Isian Form SOP?
                </h4>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  Tindakan ini akan memuat ulang seluruh nama menu, tanggal otomatis, dan identitas dari Master Menu &amp; Profil SPPG pada form SOP yang sedang dipilih. Perubahan manual pada form tersebut akan direset.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfirmResetModal(false)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setConfirmResetModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmResetCurrentTab}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
              >
                Ya, Sinkron Ulang
              </button>
            </div>
          </div>
        </div>
      )}
      {/* In-App Confirm Save SOP Modal */}
      {confirmSaveSopModal && (
        <div className="fixed inset-0 z-[99999] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-sm w-full p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="text-base font-bold text-slate-900">
                  {NOTIF_MESSAGES.SOP_CONFIRM_SAVE}
                </h4>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  Pastikan seluruh perubahan sudah sesuai sebelum disimpan.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfirmSaveSopModal(null)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setConfirmSaveSopModal(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  if (confirmSaveSopModal === "archive") {
                    void executeSaveSopToArchive();
                  } else {
                    void executeSaveCategorySelection();
                  }
                }}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
              >
                Ya, Simpan
              </button>
            </div>
          </div>
        </div>
      )}
      {/* In-App Confirm Save SOP Modal */}
      {confirmSaveSopModal && (
        <div className="fixed inset-0 z-[99999] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-sm w-full p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="text-base font-bold text-slate-900">
                  {NOTIF_MESSAGES.SOP_CONFIRM_SAVE}
                </h4>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  Pastikan seluruh perubahan sudah sesuai sebelum disimpan.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfirmSaveSopModal(null)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setConfirmSaveSopModal(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  if (confirmSaveSopModal === "archive") {
                    void executeSaveSopToArchive();
                  } else {
                    void executeSaveCategorySelection();
                  }
                }}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
              >
                Ya, Simpan
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
