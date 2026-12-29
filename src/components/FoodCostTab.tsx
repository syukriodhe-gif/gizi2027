/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useLayoutEffect } from "react";
import {
  TKPIItem,
  BahanMakananInput,
  FoodCostDay,
  FoodCostCategoryGroup,
  FoodCostCategoryEntry,
  MasterMenu,
  MasterMenuPlan,
  MasterMenuScheduleConfig,
  MenuItem,
  HariPM,
  UnifiedKopConfig,
  DEFAULT_UNIFIED_KOP_CONFIG,
  WorksheetChoiceItem,
  StandarResep,
  StandarResepKategori,
} from "../types";
import {
  STANDAR_RESEP_CATEGORIES,
  formatStandarResepCategoryLabels,
  getStandarResepCategories,
  getStandarResepCategoryMeta,
  standarResepItemsToBahanMakanan,
  standarResepMatchesCategory,
} from "../utils/standarResep";
import { calculateDay, formatRupiah, getCountsForDay, CalcIngredientResult } from "../utils/calc";
import SearchableTkpiDropdown from "./SearchableTkpiDropdown";
import { PriceCalculatorPopover } from "./PriceCalculatorPopover";
import type { WorkspaceSaveSyncProps } from "./SaveLockStatusBar";
import DatabaseCommandPanel, {
  DatabaseCommandPanelProps,
} from "./DatabaseCommandPanel";
import {
  Plus,
  Trash2,
  HelpCircle,
  Sparkles,
  AlertTriangle,
  CheckCircle2,
  Calculator,
  Info,
  Sliders,
  FileSpreadsheet,
  Edit3,
  RefreshCw,
  Settings,
  Layers,
  Tag,
  ChevronDown,
  ChevronUp,
  X,
  Check,
  Send,
  Copy,
  Clipboard,
  ClipboardCheck,
  Combine,
  Split,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Lock,
  BookMarked,
  Search,
} from "lucide-react";
import {
  TARGET_AKG_LIMITS,
  resolveAkgConfig,
  pickOptimalRandomAkgValue,
  isAkgValueOptimalForActual,
  AkgLimitConfig,
  AkgCoreNutrientKey,
} from "../tkpiData";
import * as XLSX from "xlsx";

import { KopSuratRenderHeader, LogoCrop } from "./KopSuratConfigSection";
import AutoSignatureBlock from "./AutoSignatureBlock";
import {
  FoodCostExtrasState,
  readScopedWorkspaceStorage,
  removeScopedWorkspaceStorage,
  writeScopedWorkspaceStorage,
} from "../lib/workspaceBackup";
import WordDownloadControl, { WordOrientation, WordPaperSize } from "./WordDownloadControl";
import UniformWorkingDayPanel from "./UniformWorkingDayPanel";
import FoodCostAkg2025Panel, { Akg2025TableInput } from "./FoodCostAkg2025Panel";
import {
  FoodCostTableExportBlock,
  generateFoodCostDocxBlob,
} from "../lib/wordExport";
import {
  ALERGI_KATEGORI_LIST,
  ALL_KATEGORI_WITH_ALERGI,
  buildCategoryLabelFromIds,
  composeMenuName,
  ensureMasterMenuPlans,
  findCurrentPlanningDay,
  formatIndonesianDate as formatScheduleIndonesianDate,
  getActiveScheduleBounds,
  getDateLockKey,
  getInputtedCategoriesAcrossAllDaysPM,
  getInputtedCategoriesFromPM,
  getPlanSasaranIdsForDate,
  isAlergiSasaranId,
  isDateLockedInList,
  MPASI_SASARAN_IDS,
  normalizeMenuItem,
  resolveCategoryPorsiDefault,
  resolveEffectivePmSasaranList,
  resolvePlannedDates,
  resolveSasaranPmFromTable2,
  SASARAN_KATEGORI_LIST,
  SEKOLAH_SASARAN_IDS,
  setPlanSasaranIdsForDate,
  snapshotLockedPlanDates,
  stripAlergiPrefix,
  syncMasterMenuToLegacy,
  TIGAB_SASARAN_IDS,
  validateDateAgainstActivePeriod,
} from "../utils/menuSchedule";
import { isIsoDateString } from "../utils/datePools";

interface FoodCostTabProps {
  foodCostDays: FoodCostDay[];
  tkpiList: TKPIItem[];
  masterMenu: MasterMenu;
  onMasterMenuChange?: (updated: MasterMenu) => void;
  harianPM: HariPM[];
  onFoodCostDaysChange: (updated: FoodCostDay[]) => void;
  profile?: any;
  globalPlannedDates?: string[];
  globalScheduleConfig?: MasterMenuScheduleConfig;
  customLogo?: string;
  kopLine1: string;
  setKopLine1: (val: string) => void;
  kopLine2: string;
  setKopLine2: (val: string) => void;
  kopLine3: string;
  setKopLine3: (val: string) => void;
  kopLine4: string;
  setKopLine4: (val: string) => void;
  leftLogo: string;
  setLeftLogo: (val: string) => void;
  rightLogo: string;
  setRightLogo: (val: string) => void;
  leftLogoCrop?: LogoCrop;
  setLeftLogoCrop?: (val: LogoCrop) => void;
  rightLogoCrop?: LogoCrop;
  setRightLogoCrop?: (val: LogoCrop) => void;
  paperSize?: "A4" | "F4";
  setPaperSize?: (val: "A4" | "F4") => void;
  kopConfig?: UnifiedKopConfig;
  bumbuPct?: number;
  setBumbuPct?: (val: number) => void;
  pmSettings?: any;
  setPmSettings?: (val: any) => void;
  onNavigateToMasterMenu?: () => void;
  onNavigateToPM?: () => void;
  onSendToNotaPesanan?: () => void;
  isAdmin?: boolean;
  userUid?: string;
  isLocked?: boolean;
  onToggleLock?: (nextLocked: boolean) => void | Promise<void>;
  isScheduleLocked?: boolean;
  lockedMaxDay?: number;
  lockedDateKeys?: string[];
  lockedMenuDateKeys?: string[];
  onToggleDateLock?: (dayNum: number, dateKey: string, nextLocked: boolean) => Promise<void> | void;
  onWorksheetChoicesChange?: (choices: WorksheetChoiceItem[]) => void;
  onActiveDayChange?: (dayNum: number) => void;
  onToggleScheduleLock?: (nextLocked: boolean) => Promise<void> | void;
  onOpenGlobalScheduleConfig?: () => void;
  todayIso?: string;
  foodCostExtras?: FoodCostExtrasState;
  onFoodCostExtrasChange?: (
    next: FoodCostExtrasState | ((prev: FoodCostExtrasState) => FoodCostExtrasState)
  ) => void;
  saveSync?: WorkspaceSaveSyncProps;
  requestedDay?: number | null;
  onClearRequestedDay?: () => void;
  databasePanelProps?: Omit<
    DatabaseCommandPanelProps,
    "variant" | "selectedDay" | "activeDateKey" | "formattedActiveDate" | "onSelectDay"
  >;
}

const formatThousandSeparator = (value: number | string | undefined | null): string => {
  if (value === undefined || value === null || value === "") return "";
  let num: number;
  if (typeof value === "number") {
    num = value;
  } else {
    const str = String(value).trim();
    if (!str) return "";
    const cleanStr = str.replace(/\./g, "").replace(/,/g, ".");
    num = parseFloat(cleanStr);
  }
  if (isNaN(num) || !isFinite(num)) return "";
  return new Intl.NumberFormat("id-ID").format(Math.round(num));
};

const parseThousandSeparator = (value: string): number => {
  const clean = value.replace(/[^0-9]/g, "");
  return clean ? parseInt(clean, 10) : 0;
};

const getDistinctSatuanUnits = (
  rows: Array<{ urt?: string } | undefined> | undefined
): string[] => {
  if (!rows || rows.length === 0) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const row of rows) {
    const raw = (row?.urt || "").trim();
    if (!raw) continue;
    if (/^1\s*porsi$/i.test(raw)) continue;
    const key = raw.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(raw);
  }
  return result;
};

const deriveDynamicUnitHeaders = (
  rows: Array<{ urt?: string } | undefined> | undefined,
  fallback1: string,
  fallback2: string
): { h1: string; h2: string; isDynamic: boolean } => {
  const units = getDistinctSatuanUnits(rows);
  if (units.length === 0) {
    return { h1: fallback1, h2: fallback2, isDynamic: false };
  }
  if (units.length === 1) {
    return { h1: units[0], h2: fallback2, isDynamic: true };
  }
  if (units.length === 2) {
    return { h1: units[0], h2: units[1], isDynamic: true };
  }
  return { h1: units[0], h2: units.slice(1).join(" / "), isDynamic: true };
};

const formatDecimalDisplay = (val: number | undefined | null): string => {
  if (val === undefined || val === null || !Number.isFinite(val) || val === 0) return "";
  const str = String(val);
  if (str.startsWith(".")) return `0${str}`;
  if (str.startsWith("-.")) return `-0${str.slice(1)}`;
  return str;
};

interface DecimalInputProps {
  id?: string;
  value: number | undefined | null;
  disabled?: boolean;
  className?: string;
  placeholder?: string;
  title?: string;
  onValueChange: (val: number) => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
}

function DecimalInput({
  id,
  value,
  disabled = false,
  className = "",
  placeholder = "",
  title,
  onValueChange,
  onKeyDown,
}: DecimalInputProps) {
  const [focused, setFocused] = React.useState(false);
  const [draft, setDraft] = React.useState<string>(() => formatDecimalDisplay(value));

  React.useEffect(() => {
    if (!focused) {
      setDraft(formatDecimalDisplay(value));
    }
  }, [value, focused]);

  const normalizeInput = (raw: string): string => {
    const cleaned = raw.replace(/,/g, ".").replace(/[^0-9.]/g, "");
    const parts = cleaned.split(".");
    const joined = parts.length > 2 ? `${parts[0]}.${parts.slice(1).join("")}` : cleaned;
    if (joined.startsWith(".")) return `0${joined}`;
    return joined;
  };

  return (
    <input
      id={id}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      disabled={disabled}
      value={focused ? draft : formatDecimalDisplay(value)}
      placeholder={placeholder}
      title={title}
      onFocus={() => {
        setFocused(true);
        setDraft(formatDecimalDisplay(value));
      }}
      onBlur={() => {
        setFocused(false);
        const normalized = normalizeInput(draft);
        if (!normalized || normalized === "0.") {
          setDraft("");
          onValueChange(0);
          return;
        }
        const parsed = parseFloat(normalized);
        if (Number.isFinite(parsed) && parsed >= 0) {
          onValueChange(parsed);
          setDraft(formatDecimalDisplay(parsed));
        } else {
          setDraft(formatDecimalDisplay(value));
        }
      }}
      onChange={(e) => {
        if (disabled) return;
        const normalized = normalizeInput(e.target.value);
        setDraft(normalized);
        if (normalized === "") {
          onValueChange(0);
          return;
        }
        const parsed = parseFloat(normalized);
        if (Number.isFinite(parsed) && parsed >= 0) {
          onValueChange(parsed);
        }
      }}
      onKeyDown={onKeyDown}
      className={className}
    />
  );
}

const SASARAN_AKG_PRESET_MAP: Record<string, string> = {
  tk_paud_lb: "tk_paud",
  sd_kelas_1_3: "sd_kecil",
  sd_kelas_4_6: "sd_besar",
  smp_mts_smplb: "smp",
  sma_smk_ma: "sma",
  pendidik: "pendidik",
  tenaga_kependidikan: "tenaga_pendidikan",
  anak_balita: "anak_balita",
  anak_balita_13_59: "balita",
  balita_6_11: "balita_6_11",
  ibu_hamil: "bumil",
  ibu_menyusui: "busui",
  sampel: "sd_besar",
};

const getDefaultAkgTypeForGroup = (sasaranIds: string[], porsi: "besar" | "kecil"): string => {
  for (const id of sasaranIds) {
    const cleanId = stripAlergiPrefix(id);
    if (SASARAN_AKG_PRESET_MAP[cleanId]) return SASARAN_AKG_PRESET_MAP[cleanId];
  }
  return porsi === "besar" ? "sd_besar" : "sd_kecil";
};

const makeSeededRng = (seedStr: string): (() => number) => {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h += 0x6d2b79f5;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const cloneBahanListFresh = (list: BahanMakananInput[], prefix = "cp"): BahanMakananInput[] =>
  (list || []).map((b, idx) => ({
    id: `${prefix}_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
    tkpiId: b.tkpiId || "",
    nama: b.nama,
    beratBB: Number(b.beratBB) || 0,
    urt: b.urt || "",
    hargaSatuan: Number(b.hargaSatuan) || 0,
    customSerat: b.customSerat,
    bdd: b.bdd,
    potong: b.potong,
    ekor: b.ekor,
    buah: b.buah,
    butir: b.butir,
    formula: b.formula,
    bufferBase: b.bufferBase,
    bufferCustomVal: b.bufferCustomVal,
    jumlahBufferChoice: b.jumlahBufferChoice,
    jumlahBufferCustomVal: b.jumlahBufferCustomVal,
  }));

interface CopiedFoodCostPayload {
  sourceLabel: string;
  sourcePorsi: "besar" | "kecil";
  copiedAt: string;
  bufferPct: number;
  bahanList: BahanMakananInput[];
}

interface EditableBddCellProps {
  value: number; // resolved BDD
  isCustom: boolean; // whether currently customized
  disabled?: boolean;
  onChange: (newVal: number | undefined) => void;
}

function EditableBddCell({ value, isCustom, disabled = false, onChange }: EditableBddCellProps) {
  const [localVal, setLocalVal] = React.useState<string>(String(value));

  // Sync when the resolved value changes from outside (e.g. changing ingredient)
  React.useEffect(() => {
    setLocalVal(String(value));
  }, [value]);

  const handleBlur = () => {
    if (disabled) {
      setLocalVal(String(value));
      return;
    }
    if (localVal === "") {
      onChange(undefined);
    } else {
      const parsed = Number(localVal);
      if (!isNaN(parsed) && parsed >= 0 && parsed <= 100) {
        onChange(parsed);
      } else {
        // Revert to current prop value
        setLocalVal(String(value));
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      handleBlur();
      e.currentTarget.blur();
    }
  };

  return (
    <div className="flex items-center justify-center">
      <input
        type="number"
        step="any"
        min="1"
        max="100"
        disabled={disabled}
        value={localVal}
        onChange={(e) => {
          if (disabled) return;
          setLocalVal(e.target.value);
        }}
        onBlur={handleBlur}
        onKeyDown={handleKeyDown}
        className={`w-full text-center bg-transparent border-0 font-mono font-bold p-0 text-xs focus:ring-1 focus:ring-indigo-500 rounded disabled:cursor-not-allowed [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${isCustom ? "text-indigo-600 bg-indigo-50/20" : "text-slate-950"}`}
        placeholder="bdd"
        title={isCustom ? "BDD Dikustomisasi (Hapus untuk menggunakan bawaan TKPI)" : "BDD Bawaan TKPI (Klik untuk kustomisasi)"}
      />
      <span className="text-slate-500 text-[9px] font-bold pr-1">%</span>
    </div>
  );
}

function AutoExpandTextarea({
  value,
  onChange,
  disabled,
  className = "",
  placeholder,
  title,
}: {
  value: string;
  onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => void;
  disabled?: boolean;
  className?: string;
  placeholder?: string;
  title?: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);

  const adjustHeight = () => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.max(el.scrollHeight + 4, 34)}px`;
  };

  useLayoutEffect(() => {
    adjustHeight();
    const rafId = window.requestAnimationFrame(adjustHeight);
    let ro: ResizeObserver | null = null;
    if (ref.current && typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => adjustHeight());
      ro.observe(ref.current);
    }
    window.addEventListener("resize", adjustHeight);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", adjustHeight);
      if (ro) ro.disconnect();
    };
  }, [value, placeholder]);

  return (
    <textarea
      ref={ref}
      rows={1}
      disabled={disabled}
      value={value}
      onChange={(e) => {
        onChange(e);
        adjustHeight();
      }}
      className={className}
      placeholder={placeholder}
      title={title}
    />
  );
}

export default function FoodCostTab({
  foodCostDays,
  tkpiList,
  masterMenu,
  onMasterMenuChange,
  harianPM,
  onFoodCostDaysChange,
  profile,
  globalPlannedDates,
  globalScheduleConfig,
  customLogo,
  kopLine1,
  setKopLine1,
  kopLine2,
  setKopLine2,
  kopLine3,
  setKopLine3,
  kopLine4,
  setKopLine4,
  leftLogo,
  setLeftLogo,
  rightLogo,
  setRightLogo,
  leftLogoCrop = { top: 0, bottom: 0, left: 0, right: 0 },
  setLeftLogoCrop = () => {},
  rightLogoCrop = { top: 0, bottom: 0, left: 0, right: 0 },
  setRightLogoCrop = () => {},
  paperSize = "A4",
  setPaperSize = () => {},
  kopConfig = DEFAULT_UNIFIED_KOP_CONFIG,
  bumbuPct: propBumbuPct,
  setBumbuPct: propSetBumbuPct,
  pmSettings,
  onNavigateToMasterMenu,
  onNavigateToPM,
  onSendToNotaPesanan,
  userUid,
  isLocked: isLockedProp = false,
  isScheduleLocked = false,
  lockedDateKeys = [],
  lockedMenuDateKeys = [],
  onToggleDateLock,
  onWorksheetChoicesChange,
  onActiveDayChange,
  onToggleScheduleLock,
  onOpenGlobalScheduleConfig,
  todayIso,
  foodCostExtras,
  onFoodCostExtrasChange,
  saveSync,
  requestedDay,
  onClearRequestedDay,
  databasePanelProps,
}: FoodCostTabProps) {
  const normalizedMasterMenu = React.useMemo(
    () => ensureMasterMenuPlans(masterMenu, profile?.periodeDates),
    [masterMenu, profile?.periodeDates]
  );

  const effectiveScheduleConfig = globalScheduleConfig || normalizedMasterMenu.scheduleConfig;

  const scheduleDates = React.useMemo(
    () =>
      globalPlannedDates && globalPlannedDates.length > 0
        ? globalPlannedDates
        : resolvePlannedDates(profile?.periodeDates, effectiveScheduleConfig),
    [globalPlannedDates, profile?.periodeDates, effectiveScheduleConfig]
  );

  const activePeriodBounds = React.useMemo(
    () => getActiveScheduleBounds(scheduleDates, effectiveScheduleConfig),
    [scheduleDates, effectiveScheduleConfig]
  );

  const totalDays = Math.max(scheduleDates.length > 0 ? scheduleDates.length : 10, 1);

  const [selectedDay, setSelectedDay] = useState<number>(() =>
    findCurrentPlanningDay(scheduleDates, todayIso)
  );
  const selectedDayRef = React.useRef<number>(selectedDay);
  selectedDayRef.current = selectedDay;
  const [fcDateError, setFcDateError] = useState<string | null>(null);
  const scheduleDatesSig = scheduleDates.join(",");
  const prevFcDatesRef = React.useRef<string[]>(scheduleDates);
  const prevFcSigRef = React.useRef<string>(scheduleDatesSig);
  const prevFcTodayRef = React.useRef<string | undefined>(todayIso);
  useEffect(() => {
    setFcDateError(null);
    if (scheduleDates.length === 0) return;
    const sigChanged = prevFcSigRef.current !== scheduleDatesSig;
    const todayChanged = prevFcTodayRef.current !== todayIso;
    if (!sigChanged && !todayChanged) return;
    const currentIso =
      prevFcDatesRef.current[selectedDayRef.current - 1] ||
      scheduleDates[selectedDayRef.current - 1] ||
      "";
    prevFcDatesRef.current = scheduleDates;
    prevFcSigRef.current = scheduleDatesSig;
    prevFcTodayRef.current = todayIso;
    if (currentIso && scheduleDates.includes(currentIso)) {
      const mappedDay = scheduleDates.indexOf(currentIso) + 1;
      if (mappedDay !== selectedDayRef.current) {
        setSelectedDay(mappedDay);
      }
      return;
    }
    setSelectedDay(findCurrentPlanningDay(scheduleDates, todayIso));
  }, [scheduleDatesSig, todayIso]);
  const [selectedGroup, setSelectedGroup] = useState<"sekolah" | "tigaB" | "custom">("sekolah");
  const [selectedType, setSelectedType] = useState<"Basah" | "Alergi" | "Kering" | "MP-ASI">("Basah");
  const [selectedPlanOverrideId, setSelectedPlanOverrideId] = useState<string>("");

  useEffect(() => {
    if (selectedDay > totalDays) {
      setSelectedDay(totalDays);
    }
  }, [totalDays, selectedDay]);

  useEffect(() => {
    if (
      typeof requestedDay === "number" &&
      requestedDay >= 1 &&
      requestedDay <= totalDays
    ) {
      setSelectedDay(requestedDay);
      onClearRequestedDay?.();
    }
  }, [requestedDay, totalDays, onClearRequestedDay]);

  const getDbType = (group: "sekolah" | "tigaB" | "custom", type: "Basah" | "Alergi" | "Kering" | "MP-ASI") => {
    if (group === "sekolah") {
      return type === "MP-ASI" ? "Basah" : type;
    } else {
      if (type === "MP-ASI") return "MP-ASI";
      return `3B-${type}` as FoodCostDay["jenisMenu"];
    }
  };
  const activeDbType = getDbType(selectedGroup, selectedType);

  const fcEffectiveDates = React.useMemo(
    () =>
      Array.from({ length: totalDays }).map((_, i) => {
        const dayNum = i + 1;
        const schedDate = scheduleDates[i] || "";
        const dayOverrideDate = foodCostDays.find(
          (d) =>
            d.hariKe === dayNum &&
            d.jenisMenu === activeDbType &&
            (!isIsoDateString(d.tanggal) || !isIsoDateString(schedDate) || d.tanggal === schedDate)
        )?.tanggal;
        return dayOverrideDate || schedDate;
      }),
    [totalDays, foodCostDays, activeDbType, scheduleDates]
  );

  const activeDateKey = getDateLockKey(fcEffectiveDates, selectedDay);
  const isActiveDayLocked = isDateLockedInList(lockedDateKeys, fcEffectiveDates, selectedDay);
  const isLocked = Boolean(isLockedProp) || isActiveDayLocked;

  const filledFoodCostDays = React.useMemo(() => {
    const filled = new Set<number>();
    foodCostDays.forEach((d) => {
      if (!d || !d.hariKe || d.hariKe > totalDays) return;
      const targetDate = scheduleDates[d.hariKe - 1] || "";
      if (isIsoDateString(d.tanggal) && isIsoDateString(targetDate) && d.tanggal !== targetDate) {
        return;
      }
      const hasBasic = (d.porsiBesarBahan || []).length > 0 || (d.porsiKecilBahan || []).length > 0;
      const hasCat = (d.categoryEntries || []).some((ce) => (ce.bahanList || []).length > 0);
      if (hasBasic || hasCat) filled.add(d.hariKe);
    });
    return Array.from(filled).sort((a, b) => a - b);
  }, [foodCostDays, totalDays, scheduleDates]);

  const [planningMode, setPlanningMode] = useState<"with_bumbu_10" | "all_ingredients">(() => {
    return (readScopedWorkspaceStorage("sisper_planning_mode", userUid) as any) || "with_bumbu_10";
  });

  const handlePlanningModeChange = (mode: "with_bumbu_10" | "all_ingredients") => {
    if (!guardUnlocked()) return;
    setPlanningMode(mode);
    writeScopedWorkspaceStorage("sisper_planning_mode", mode, userUid);
  };

  const [localBumbuPct, setLocalBumbuPct] = useState<number>(() => {
    const raw = readScopedWorkspaceStorage("sisper_bumbu_pct", userUid);
    const saved = raw !== null && raw.trim() !== "" ? Number(raw) : NaN;
    return !isNaN(saved) && saved >= 0 && saved <= 100 ? saved : 10;
  });

  const activeBumbuPct = propBumbuPct !== undefined ? propBumbuPct : localBumbuPct;

  const handleBumbuPctChange = (val: number) => {
    if (!guardUnlocked()) return;
    const clamped = Math.max(0, Math.min(100, isNaN(val) ? 10 : val));
    setLocalBumbuPct(clamped);
    writeScopedWorkspaceStorage("sisper_bumbu_pct", String(clamped), userUid);
    if (propSetBumbuPct) propSetBumbuPct(clamped);
    if (
      foodCostDays.some(
        (d) =>
          d.hariKe === selectedDay &&
          d.jenisMenu === activeDbType &&
          (!isIsoDateString(d.tanggal) || !isIsoDateString(activeDateKey) || d.tanggal === activeDateKey)
      )
    ) {
      onFoodCostDaysChange(
        foodCostDays.map((d) =>
          d.hariKe === selectedDay &&
          d.jenisMenu === activeDbType &&
          (!isIsoDateString(d.tanggal) || !isIsoDateString(activeDateKey) || d.tanggal === activeDateKey)
            ? { ...d, bumbuPct: clamped }
            : d
        )
      );
    }
  };

  // State for Calculator Modal
  const [confirmModal, setConfirmModal] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
    confirmText?: string;
    cancelText?: string;
    variant?: "danger" | "warning" | "info";
  }>({
    isOpen: false,
    title: "",
    message: "",
    onConfirm: () => {},
  });

  const triggerConfirm = ({
    title,
    message,
    onConfirm,
    confirmText = "Hapus",
    cancelText = "Batal",
    variant = "danger"
  }: {
    title: string;
    message: string;
    onConfirm: () => void;
    confirmText?: string;
    cancelText?: string;
    variant?: "danger" | "warning" | "info";
  }) => {
    if (!guardUnlocked()) return;
    setConfirmModal({
      isOpen: true,
      title,
      message,
      onConfirm: () => {
        onConfirm();
        setConfirmModal(prev => ({ ...prev, isOpen: false }));
      },
      confirmText,
      cancelText,
      variant
    });
  };

  const [activeCalcField, setActiveCalcField] = useState<{
    porsi: "besar" | "kecil" | string; // If custom table, it is the tableId
    rowIndex: number;
    field: "potong" | "ekor" | "buah" | "butir";
    initialValue: string;
    ingredientName?: string;
  } | null>(null);

  const [calcExpr, setCalcExpr] = useState<string>("");
  const [calcResult, setCalcResult] = useState<string>("");

  // State for Buffer & Jumlah Config Modal
  const [activeBufferConfig, setActiveBufferConfig] = useState<{
    porsi: "besar" | "kecil" | string; // If custom table, it is the tableId
    rowIndex: number;
    namaBahan: string;
    bufferBase: string;
    bufferCustomVal?: string;
    jumlahBufferChoice: string;
    jumlahBufferCustomVal?: string;
  } | null>(null);

  const openBufferConfig = (porsi: "besar" | "kecil" | string, rowIndex: number, b: any) => {
    if (!guardUnlocked()) return;
    setActiveBufferConfig({
      porsi,
      rowIndex,
      namaBahan: b.nama || b.namaBahan || "Bahan Makanan",
      bufferBase: b.bufferBase || "auto",
      bufferCustomVal: b.bufferCustomVal || "",
      jumlahBufferChoice: b.jumlahBufferChoice || "auto",
      jumlahBufferCustomVal: b.jumlahBufferCustomVal || ""
    });
  };

  const saveBufferConfig = (config: typeof activeBufferConfig) => {
    if (!guardUnlocked()) return;
    if (!config) return;
    const { porsi, rowIndex, bufferBase, bufferCustomVal, jumlahBufferChoice, jumlahBufferCustomVal } = config;

    const updates = {
      bufferBase: bufferBase as any,
      bufferCustomVal,
      jumlahBufferChoice,
      jumlahBufferCustomVal
    };

    if (porsi === "besar" || porsi === "kecil") {
      handleRowBatchChange(porsi, rowIndex, updates);
    } else if (porsi.startsWith("cat:")) {
      editIngredientInCategoryEntryBatch(porsi.slice(4), rowIndex, updates);
    } else {
      editIngredientInCustomTableBatch(porsi, rowIndex, updates);
    }
    setActiveBufferConfig(null);
  };

  const safeEvalMath = (expr: string): string => {
    try {
      // Sanitasi input: hanya boleh angka, operator (+ - * / . ( )), spasi
      const sanitized = expr.replace(/[^0-9+\-*/().\s]/g, "");
      if (!sanitized.trim()) return "";
      
      // Gunakan Function constructor untuk kalkulasi ekspresi matematika ter-sanitasi secara aman
      const evaluated = new Function(`return (${sanitized})`)();
      if (typeof evaluated === "number" && !isNaN(evaluated) && isFinite(evaluated)) {
        // Bulatkan ke desimal yang wajar jika panjang desimalnya terlalu banyak
        return Number(evaluated.toFixed(3)).toString();
      }
      return "";
    } catch (error) {
      return "";
    }
  };

  const openCalculator = (
    porsi: "besar" | "kecil" | string,
    rowIndex: number,
    field: "potong" | "ekor" | "buah" | "butir",
    currentVal: string,
    ingredientName?: string
  ) => {
    if (!guardUnlocked()) return;
    setActiveCalcField({ porsi, rowIndex, field, initialValue: currentVal, ingredientName });
    setCalcExpr(currentVal || "");
    const initialRes = safeEvalMath(currentVal);
    setCalcResult(initialRes || currentVal || "");
  };

  const handleCalcKeyPress = (key: string) => {
    if (key === "C") {
      setCalcExpr("");
      setCalcResult("");
    } else if (key === "Del") {
      const newVal = calcExpr.slice(0, -1);
      setCalcExpr(newVal);
      const res = safeEvalMath(newVal);
      setCalcResult(res || newVal || "");
    } else if (key === "=") {
      const res = safeEvalMath(calcExpr);
      if (res) {
        setCalcExpr(res);
        setCalcResult(res);
      }
    } else {
      const newVal = calcExpr + key;
      setCalcExpr(newVal);
      const res = safeEvalMath(newVal);
      setCalcResult(res || newVal || "");
    }
  };

  const saveCalculatorResult = (valToSave: string) => {
    if (!guardUnlocked()) return;
    if (!activeCalcField) return;
    const { porsi, rowIndex, field } = activeCalcField;
    const finalVal = valToSave === "" ? undefined : (isNaN(Number(valToSave)) ? valToSave : Number(valToSave));

    if (porsi === "besar" || porsi === "kecil") {
      handleRowChange(porsi, rowIndex, field, finalVal);
    } else if (porsi.startsWith("cat:")) {
      editIngredientInCategoryEntry(porsi.slice(4), rowIndex, field, finalVal);
    } else {
      editIngredientInCustomTable(porsi, rowIndex, field, finalVal);
    }
    setActiveCalcField(null);
  };

  // Keyboard support for Food Cost calculator modal (laptop/tablet keyboard typing)
  useEffect(() => {
    if (!activeCalcField) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const targetTag = (e.target as HTMLElement)?.tagName?.toLowerCase();
      if (targetTag === "input" || targetTag === "textarea") {
        if (e.key === "Escape") {
          setActiveCalcField(null);
          e.preventDefault();
        } else if (e.key === "Enter") {
          saveCalculatorResult(calcResult || calcExpr);
          e.preventDefault();
        }
        return;
      }

      const key = e.key;
      if (key >= "0" && key <= "9") {
        handleCalcKeyPress(key);
        e.preventDefault();
      } else if (key === "+" || key === "-" || key === "*" || key === "/" || key === "(" || key === ")" || key === ".") {
        handleCalcKeyPress(key);
        e.preventDefault();
      } else if (key === "Enter") {
        saveCalculatorResult(calcResult || calcExpr);
        e.preventDefault();
      } else if (key === "=") {
        handleCalcKeyPress("=");
        e.preventDefault();
      } else if (key === "Backspace") {
        handleCalcKeyPress("Del");
        e.preventDefault();
      } else if (key === "Escape") {
        setActiveCalcField(null);
        e.preventDefault();
      } else if (key.toLowerCase() === "c") {
        handleCalcKeyPress("C");
        e.preventDefault();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [activeCalcField, calcExpr, calcResult]);

  // PM & Harga per porsi settings synced directly from menu Penerima Manfaat
  const settings = pmSettings || {
    porsiKecilHarga: 8000,
    porsiBesarHarga: 10000,
    porsiKecilSasaranIds: ["tk_paud_lb", "sd_kelas_1_3", "anak_balita", "anak_balita_13_59", "balita_6_11", "sampel"],
    porsiBesarSasaranIds: ["sd_kelas_4_6", "smp_mts_smplb", "sma_smk_ma", "pendidik", "tenaga_kependidikan", "ibu_hamil", "ibu_menyusui", "sampel"]
  };

  const defaultKecilIds: string[] = Array.isArray(settings.porsiKecilSasaranIds)
    ? settings.porsiKecilSasaranIds
    : ["tk_paud_lb", "sd_kelas_1_3", "anak_balita", "anak_balita_13_59", "balita_6_11"];
  const defaultBesarIds: string[] = Array.isArray(settings.porsiBesarSasaranIds)
    ? settings.porsiBesarSasaranIds
    : ["sd_kelas_4_6", "smp_mts_smplb", "sma_smk_ma", "pendidik", "tenaga_kependidikan", "ibu_hamil", "ibu_menyusui"];

  // Helper to resolve default porsi & label for any sasaran ID (Standar & Alergi)
  const resolveDefaultPorsiForSasaran = (sId: string): "besar" | "kecil" =>
    resolveCategoryPorsiDefault(sId, defaultKecilIds, defaultBesarIds);

  const resolveStaticSasaranLabel = (sId: string): string => {
    if (sId === "sampel") return "Sampel";
    if (sId === "alergi_sampel") return "Alergi · Sampel";
    return ALL_KATEGORI_WITH_ALERGI.find((s) => s.id === sId)?.label || sId;
  };

  const buildDefaultAlergiGroupsForTabGroup = (
    tabGroup: "sekolah" | "tigaB" | "custom"
  ): FoodCostCategoryGroup[] => {
    const baseIds =
      tabGroup === "sekolah"
        ? SEKOLAH_SASARAN_IDS
        : tabGroup === "tigaB"
          ? [...TIGAB_SASARAN_IDS, ...MPASI_SASARAN_IDS]
          : SASARAN_KATEGORI_LIST.map((s) => s.id);
    const kecilAlergiIds = baseIds
      .filter((id) => resolveDefaultPorsiForSasaran(id) === "kecil")
      .map((id) => `alergi_${id}`);
    const besarAlergiIds = baseIds
      .filter((id) => resolveDefaultPorsiForSasaran(id) === "besar")
      .map((id) => `alergi_${id}`);
    const groups: FoodCostCategoryGroup[] = [];
    if (kecilAlergiIds.length > 0) {
      groups.push({
        id: `cat_alergi_kecil_${tabGroup}`,
        title:
          tabGroup === "sekolah"
            ? "Alergi · Sekolah (Porsi Kecil)"
            : tabGroup === "tigaB"
              ? "Alergi · Balita / 3B (Porsi Kecil)"
              : "Alergi · Porsi Kecil",
        porsi: "kecil",
        sasaranIds: kecilAlergiIds,
      });
    }
    if (besarAlergiIds.length > 0) {
      groups.push({
        id: `cat_alergi_besar_${tabGroup}`,
        title:
          tabGroup === "sekolah"
            ? "Alergi · Sekolah (Porsi Besar)"
            : tabGroup === "tigaB"
              ? "Alergi · Bumil & Busui (Porsi Besar)"
              : "Alergi · Porsi Besar",
        porsi: "besar",
        sasaranIds: besarAlergiIds,
      });
    }
    return groups;
  };

  const buildDefaultGroupsForTabGroup = (tabGroup: "sekolah" | "tigaB" | "custom"): FoodCostCategoryGroup[] => {
    const ids =
      tabGroup === "sekolah"
        ? [...SEKOLAH_SASARAN_IDS, "sampel"]
        : tabGroup === "tigaB"
          ? [...TIGAB_SASARAN_IDS, ...MPASI_SASARAN_IDS, "sampel"]
          : SASARAN_KATEGORI_LIST.map((s) => s.id);
    const standardGroups: FoodCostCategoryGroup[] = ids.map((sId) => ({
      id: `cat_${sId}`,
      title: resolveStaticSasaranLabel(sId),
      porsi: resolveDefaultPorsiForSasaran(sId),
      sasaranIds: [sId],
    }));
    return [...standardGroups, ...buildDefaultAlergiGroupsForTabGroup(tabGroup)];
  };

  const ensureAlergiInSavedGroups = (
    groups: FoodCostCategoryGroup[],
    tabGroup: "sekolah" | "tigaB" | "custom"
  ): FoodCostCategoryGroup[] => {
    const hasAlergi = groups.some((g) => (g.sasaranIds || []).some((id) => isAlergiSasaranId(id)));
    if (hasAlergi) return groups;
    return [...groups, ...buildDefaultAlergiGroupsForTabGroup(tabGroup)];
  };

  const ensureSampelInSavedGroups = (
    groups: FoodCostCategoryGroup[]
  ): FoodCostCategoryGroup[] => {
    const hasSampel = groups.some((g) => (g.sasaranIds || []).includes("sampel"));
    if (hasSampel) return groups;
    const sampelGroup: FoodCostCategoryGroup = {
      id: "cat_sampel",
      title: "Sampel",
      porsi: resolveDefaultPorsiForSasaran("sampel"),
      sasaranIds: ["sampel"],
    };
    const firstAlergiIdx = groups.findIndex((g) => g.id.startsWith("cat_alergi_"));
    if (firstAlergiIdx >= 0) {
      return [
        ...groups.slice(0, firstAlergiIdx),
        sampelGroup,
        ...groups.slice(firstAlergiIdx),
      ];
    }
    return [...groups, sampelGroup];
  };

  // Food Cost display scope, per-category / merged-category grouping & confirmation workflow (supports per-date selections)
  type AppliedConfigShape = {
    confirmed: boolean;
    layoutMode: "per_kategori" | "gabung_porsi";
    scope: "kecil" | "besar" | "all";
    kecilIds: string[];
    besarIds: string[];
    categoryGroupsByGroup: Record<"sekolah" | "tigaB" | "custom", FoodCostCategoryGroup[]>;
    categoryGroupsByGroupByDate?: Record<
      string,
      Partial<Record<"sekolah" | "tigaB" | "custom", FoodCostCategoryGroup[]>>
    >;
  };

  const [appliedConfig, setAppliedConfig] = useState<AppliedConfigShape>(() => {
    const defaultGroupsByGroup: Record<"sekolah" | "tigaB" | "custom", FoodCostCategoryGroup[]> = {
      sekolah: buildDefaultGroupsForTabGroup("sekolah"),
      tigaB: buildDefaultGroupsForTabGroup("tigaB"),
      custom: buildDefaultGroupsForTabGroup("custom"),
    };
    try {
      const savedV2 = readScopedWorkspaceStorage("sppg_fc_applied_config_v2", userUid);
      if (savedV2) {
        const parsed = JSON.parse(savedV2);
        const needAlergiMigration = !readScopedWorkspaceStorage("sppg_fc_alergi_groups_added_v1", userUid);
        if (needAlergiMigration) {
          writeScopedWorkspaceStorage("sppg_fc_alergi_groups_added_v1", "1", userUid);
        }
        const needSampelMigration = !readScopedWorkspaceStorage("sppg_fc_sampel_group_added_v1", userUid);
        if (needSampelMigration) {
          writeScopedWorkspaceStorage("sppg_fc_sampel_group_added_v1", "1", userUid);
        }
        const hydrateGroups = (
          raw: FoodCostCategoryGroup[] | undefined,
          key: "sekolah" | "tigaB" | "custom"
        ) => {
          const base =
            Array.isArray(raw) && raw.length > 0 ? raw : defaultGroupsByGroup[key];
          const withAlergi = needAlergiMigration ? ensureAlergiInSavedGroups(base, key) : base;
          return needSampelMigration ? ensureSampelInSavedGroups(withAlergi) : withAlergi;
        };
        const hydratedByDate: AppliedConfigShape["categoryGroupsByGroupByDate"] = {};
        if (parsed.categoryGroupsByGroupByDate && typeof parsed.categoryGroupsByGroupByDate === "object") {
          Object.entries(parsed.categoryGroupsByGroupByDate).forEach(([dk, map]: [string, any]) => {
            if (!map || typeof map !== "object") return;
            hydratedByDate[dk] = {};
            (["sekolah", "tigaB", "custom"] as const).forEach((gk) => {
              if (Array.isArray(map[gk]) && map[gk].length > 0) {
                hydratedByDate[dk]![gk] = map[gk];
              }
            });
          });
        }
        return {
          confirmed: parsed.confirmed !== undefined ? Boolean(parsed.confirmed) : true,
          layoutMode: "per_kategori",
          scope: "all",
          kecilIds: Array.isArray(parsed.kecilIds) ? parsed.kecilIds : defaultKecilIds,
          besarIds: Array.isArray(parsed.besarIds) ? parsed.besarIds : defaultBesarIds,
          categoryGroupsByGroup: {
            sekolah: hydrateGroups(parsed.categoryGroupsByGroup?.sekolah, "sekolah"),
            tigaB: hydrateGroups(parsed.categoryGroupsByGroup?.tigaB, "tigaB"),
            custom: hydrateGroups(parsed.categoryGroupsByGroup?.custom, "custom"),
          },
          categoryGroupsByGroupByDate: hydratedByDate,
        };
      }
      const savedV1 = readScopedWorkspaceStorage("sppg_fc_applied_config_v1", userUid);
      if (savedV1) {
        const parsed = JSON.parse(savedV1);
        return {
          confirmed: true,
          layoutMode: "per_kategori",
          scope: "all",
          kecilIds: Array.isArray(parsed.kecilIds) ? parsed.kecilIds : defaultKecilIds,
          besarIds: Array.isArray(parsed.besarIds) ? parsed.besarIds : defaultBesarIds,
          categoryGroupsByGroup: defaultGroupsByGroup,
          categoryGroupsByGroupByDate: {},
        };
      }
    } catch {
      // ignore corrupted storage
    }
    return {
      confirmed: true,
      layoutMode: "per_kategori",
      scope: "all",
      kecilIds: defaultKecilIds,
      besarIds: defaultBesarIds,
      categoryGroupsByGroup: defaultGroupsByGroup,
      categoryGroupsByGroupByDate: {},
    };
  });

  const getGroupsForDayAndTabGroup = React.useCallback(
    (
      dayNum: number,
      groupKey: "sekolah" | "tigaB" | "custom",
      cfg: AppliedConfigShape = appliedConfig
    ): FoodCostCategoryGroup[] => {
      const dk = getDateLockKey(fcEffectiveDates, dayNum);
      const exactDayGroups = cfg.categoryGroupsByGroupByDate?.[dk]?.[groupKey];
      if (Array.isArray(exactDayGroups) && exactDayGroups.length > 0) {
        return exactDayGroups;
      }
      const fallbackDayKey = `day_${dayNum}`;
      const dayNumGroups = cfg.categoryGroupsByGroupByDate?.[fallbackDayKey]?.[groupKey];
      if (Array.isArray(dayNumGroups) && dayNumGroups.length > 0) {
        return dayNumGroups;
      }
      return cfg.categoryGroupsByGroup?.[groupKey] || buildDefaultGroupsForTabGroup(groupKey);
    },
    [appliedConfig, fcEffectiveDates, defaultKecilIds, defaultBesarIds]
  );

  const [draftLayoutMode, setDraftLayoutMode] = useState<"per_kategori" | "gabung_porsi">("per_kategori");
  const [draftScope, setDraftScope] = useState<"kecil" | "besar" | "all">("all");
  const [draftKecilIds, setDraftKecilIds] = useState<string[]>(appliedConfig.kecilIds);
  const [draftBesarIds, setDraftBesarIds] = useState<string[]>(appliedConfig.besarIds);
  const [draftCategoryGroupsByGroup, setDraftCategoryGroupsByGroup] = useState<
    Record<"sekolah" | "tigaB" | "custom", FoodCostCategoryGroup[]>
  >(() => ({
    sekolah: getGroupsForDayAndTabGroup(selectedDay, "sekolah"),
    tigaB: getGroupsForDayAndTabGroup(selectedDay, "tigaB"),
    custom: getGroupsForDayAndTabGroup(selectedDay, "custom"),
  }));
  const [mergeSelectedGroupIds, setMergeSelectedGroupIds] = useState<string[]>([]);

  useEffect(() => {
    setDraftCategoryGroupsByGroup({
      sekolah: getGroupsForDayAndTabGroup(selectedDay, "sekolah"),
      tigaB: getGroupsForDayAndTabGroup(selectedDay, "tigaB"),
      custom: getGroupsForDayAndTabGroup(selectedDay, "custom"),
    });
    setMergeSelectedGroupIds([]);
  }, [selectedDay, activeDateKey, appliedConfig.categoryGroupsByGroupByDate, appliedConfig.categoryGroupsByGroup]);
  const [mergeCustomTitle, setMergeCustomTitle] = useState<string>("");
  const [mergeCustomPorsi, setMergeCustomPorsi] = useState<"auto" | "kecil" | "besar">("auto");
  const [showCrossGroupPicker, setShowCrossGroupPicker] = useState<boolean>(false);
  const [isSelectorExpanded, setIsSelectorExpanded] = useState<boolean>(true);
  const [showCategoryConfirmModal, setShowCategoryConfirmModal] = useState<boolean>(false);
  const [autoFillOnConfirm, setAutoFillOnConfirm] = useState<boolean>(true);
  const [fcNotice, setFcNotice] = useState<{ type: "info" | "success" | "warning"; text: string } | null>(null);

  const guardUnlocked = () => {
    if (!isLocked) return true;
    setFcNotice({
      type: "warning",
      text: "Panel Food Cost sedang terkunci konfirmasi. Klik Buka Kunci untuk Mengubah terlebih dahulu.",
    });
    return false;
  };

  // Copy & Paste Food Cost clipboard (to quickly reuse all ingredients & descriptions across categories/days and just change BB)
  const [copiedFoodCost, setCopiedFoodCost] = useState<CopiedFoodCostPayload | null>(() => {
    try {
      const saved = readScopedWorkspaceStorage("sppg_fc_clipboard_v1", userUid);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && Array.isArray(parsed.bahanList) && parsed.bahanList.length > 0) {
          return parsed;
        }
      }
    } catch {
      // ignore corrupted clipboard
    }
    return null;
  });

  useEffect(() => {
    if (copiedFoodCost) {
      writeScopedWorkspaceStorage("sppg_fc_clipboard_v1", JSON.stringify(copiedFoodCost), userUid);
    } else {
      removeScopedWorkspaceStorage("sppg_fc_clipboard_v1", userUid);
    }
  }, [copiedFoodCost, userUid]);

  const [pastedHighlightMap, setPastedHighlightMap] = useState<
    Record<string, { from: string; count: number }>
  >({});

  const [pasteConfirmModal, setPasteConfirmModal] = useState<{
    isOpen: boolean;
    targetKey: string;
    targetLabel: string;
    existingCount: number;
    onReplace: () => void;
    onAppend: () => void;
  } | null>(null);

  useEffect(() => {
    writeScopedWorkspaceStorage("sppg_fc_applied_config_v2", JSON.stringify(appliedConfig), userUid);
  }, [appliedConfig, userUid]);

  // Keep selected category IDs synchronized with PM classification changes
  useEffect(() => {
    setDraftKecilIds((prev) => {
      const valid = prev.filter((id) => defaultKecilIds.includes(id));
      return valid.length > 0 ? valid : defaultKecilIds;
    });
    setDraftBesarIds((prev) => {
      const valid = prev.filter((id) => defaultBesarIds.includes(id));
      return valid.length > 0 ? valid : defaultBesarIds;
    });
    setAppliedConfig((prev) => {
      if (isLocked) return prev;
      const nextKecil = prev.kecilIds.filter((id) => defaultKecilIds.includes(id));
      const nextBesar = prev.besarIds.filter((id) => defaultBesarIds.includes(id));
      const resolvedKecil = nextKecil.length > 0 ? nextKecil : defaultKecilIds;
      const resolvedBesar = nextBesar.length > 0 ? nextBesar : defaultBesarIds;
      if (
        resolvedKecil.length === prev.kecilIds.length &&
        resolvedBesar.length === prev.besarIds.length &&
        resolvedKecil.every((v, i) => v === prev.kecilIds[i]) &&
        resolvedBesar.every((v, i) => v === prev.besarIds[i])
      ) {
        return prev;
      }
      return { ...prev, kecilIds: resolvedKecil, besarIds: resolvedBesar };
    });
  }, [settings.porsiKecilSasaranIds, settings.porsiBesarSasaranIds, isLocked]);

  const handleSelectDraftScope = (nextScope: "kecil" | "besar" | "all") => {
    if (!guardUnlocked()) return;
    setDraftScope(nextScope);
    if (nextScope === "kecil") {
      setDraftKecilIds(defaultKecilIds);
    } else if (nextScope === "besar") {
      setDraftBesarIds(defaultBesarIds);
    }
  };

  const toggleDraftCategory = (porsi: "kecil" | "besar", sasaranId: string) => {
    if (!guardUnlocked()) return;
    if (porsi === "kecil") {
      setDraftKecilIds((prev) =>
        prev.includes(sasaranId) ? prev.filter((id) => id !== sasaranId) : [...prev, sasaranId]
      );
    } else {
      setDraftBesarIds((prev) =>
        prev.includes(sasaranId) ? prev.filter((id) => id !== sasaranId) : [...prev, sasaranId]
      );
    }
  };

  // Over-budget decision tracking ("Tetap Lanjutkan" vs "Ubah Menu")
  const [overBudgetDecisions, setOverBudgetDecisions] = useState<
    Record<string, { cost: number; action: "continue" }>
  >({});
  const [changeMenuModal, setChangeMenuModal] = useState<{
    isOpen: boolean;
    scope: string;
    label: string;
    actualCost: number;
    targetPrice: number;
    items: { id: string; nama: string; costPerPortion: number }[];
  } | null>(null);
  const [changeMenuNameInput, setChangeMenuNameInput] = useState<string>("");

  useEffect(() => {
    if (isLocked) {
      setShowCategoryConfirmModal(false);
      setPasteConfirmModal(null);
      setChangeMenuModal(null);
      setConfirmModal((prev) => ({ ...prev, isOpen: false }));
      setActiveCalcField(null);
      setActiveBufferConfig(null);
    }
  }, [isLocked]);

  // Custom tables state
  const [customTables, setCustomTables] = useState<any[]>(() => {
    const saved = readScopedWorkspaceStorage("sppg_custom_fc_tables_v1", userUid);
    return saved ? JSON.parse(saved) : [];
  });

  React.useEffect(() => {
    writeScopedWorkspaceStorage("sppg_custom_fc_tables_v1", JSON.stringify(customTables), userUid);
  }, [customTables, userUid]);

  const activeCustomTables = React.useMemo(
    () =>
      (customTables || []).filter((t) => {
        if (!t) return false;
        if (isIsoDateString(t.tanggal)) {
          return isIsoDateString(activeDateKey) ? t.tanggal === activeDateKey : false;
        }
        if (t.hariKe !== undefined) {
          return Number(t.hariKe) === selectedDay;
        }
        return !isIsoDateString(activeDateKey) || filledFoodCostDays.includes(selectedDay);
      }),
    [customTables, activeDateKey, selectedDay, filledFoodCostDays]
  );

  // Kriteria PM labels state
  const [customKriteriaLabels, setCustomKriteriaLabels] = useState<Record<string, string>>(() => {
    const saved = readScopedWorkspaceStorage("sppg_custom_kriteria_labels", userUid);
    return saved ? JSON.parse(saved) : {};
  });

  const saveCustomKriteriaLabel = (key: string, value: string) => {
    if (!guardUnlocked()) return;
    const updated = { ...customKriteriaLabels, [key]: value };
    setCustomKriteriaLabels(updated);
    writeScopedWorkspaceStorage("sppg_custom_kriteria_labels", JSON.stringify(updated), userUid);
  };

  // Custom tables action handlers
  const addIngredientToCustomTable = (tableId: string) => {
    if (!guardUnlocked()) return;
    const newBahan: BahanMakananInput = {
      id: `custom_row_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
      tkpiId: "",
      beratBB: 0,
      urt: "",
      hargaSatuan: 0
    };
    setCustomTables(prev => prev.map(t => {
      if (t.id === tableId) {
        return {
          ...t,
          ...(isIsoDateString(activeDateKey) ? { tanggal: activeDateKey } : {}),
          hariKe: t.hariKe ?? selectedDay,
          bahanList: [...t.bahanList, newBahan],
        };
      }
      return t;
    }));
  };

  const removeIngredientFromCustomTable = (tableId: string, rowId: string, index: number) => {
    if (!guardUnlocked()) return;
    setCustomTables(prev => {
      const updated = prev.map(t => {
        if (t.id === tableId) {
          const updatedList = t.bahanList.filter((b: any, idx: number) => {
            if (rowId && b.id && b.id === rowId) return false;
            if (idx === index) return false;
            return true;
          });
          return {
            ...t,
            ...(isIsoDateString(activeDateKey) ? { tanggal: activeDateKey } : {}),
            hariKe: t.hariKe ?? selectedDay,
            bahanList: updatedList,
          };
        }
        return t;
      });
      writeScopedWorkspaceStorage("sppg_custom_fc_tables_v1", JSON.stringify(updated), userUid);
      return updated;
    });
  };

  const editIngredientInCustomTable = (tableId: string, rowIndex: number, field: keyof BahanMakananInput, value: any) => {
    if (!guardUnlocked()) return;
    setCustomTables(prev => prev.map(t => {
      if (t.id === tableId) {
        const updatedList = [...t.bahanList];
        updatedList[rowIndex] = { ...updatedList[rowIndex], [field]: value };
        return {
          ...t,
          ...(isIsoDateString(activeDateKey) ? { tanggal: activeDateKey } : {}),
          hariKe: t.hariKe ?? selectedDay,
          bahanList: updatedList,
        };
      }
      return t;
    }));
  };

  const editIngredientInCustomTableBatch = (tableId: string, rowIndex: number, updates: Partial<BahanMakananInput>) => {
    if (!guardUnlocked()) return;
    setCustomTables(prev => prev.map(t => {
      if (t.id === tableId) {
        const updatedList = [...t.bahanList];
        updatedList[rowIndex] = { ...updatedList[rowIndex], ...updates };
        return {
          ...t,
          ...(isIsoDateString(activeDateKey) ? { tanggal: activeDateKey } : {}),
          hariKe: t.hariKe ?? selectedDay,
          bahanList: updatedList,
        };
      }
      return t;
    }));
  };

  const editCustomTableMeta = (tableId: string, field: string, value: any) => {
    if (!guardUnlocked()) return;
    setCustomTables(prev => prev.map(t => {
      if (t.id === tableId) {
        return {
          ...t,
          ...(isIsoDateString(activeDateKey) ? { tanggal: activeDateKey } : {}),
          hariKe: t.hariKe ?? selectedDay,
          [field]: value,
        };
      }
      return t;
    }));
  };

  const deleteCustomTable = (tableId: string) => {
    if (!guardUnlocked()) return;
    triggerConfirm({
      title: "Hapus Tabel Komponen Kustom",
      message: "Apakah Anda yakin ingin menghapus tabel komponen kustom ini? Seluruh isi data bahan di dalamnya akan hilang secara permanen.",
      onConfirm: () => {
        setCustomTables(prev => {
          const updated = prev.filter(t => t.id !== tableId);
          writeScopedWorkspaceStorage("sppg_custom_fc_tables_v1", JSON.stringify(updated), userUid);
          return updated;
        });
      }
    });
  };

  // Customizable column headers
  const [headerPotong, setHeaderPotong] = useState(() => readScopedWorkspaceStorage("fc_header_potong", userUid) || "Potong");
  const [headerEkor, setHeaderEkor] = useState(() => readScopedWorkspaceStorage("fc_header_ekor", userUid) || "Ekor");
  const [headerBuah, setHeaderBuah] = useState(() => readScopedWorkspaceStorage("fc_header_buah", userUid) || "Buah");
  const [headerButir, setHeaderButir] = useState(() => readScopedWorkspaceStorage("fc_header_butir", userUid) || "Butir");

  // Selected AKG reference templates
  const [besarAkgType, setBesarAkgType] = useState<string>(
    () => readScopedWorkspaceStorage("sppg_besar_akg_type", userUid) || "sd_besar"
  );
  const [kecilAkgType, setKecilAkgType] = useState<string>(
    () => readScopedWorkspaceStorage("sppg_kecil_akg_type", userUid) || "sd_kecil"
  );

  // Auto-random 90%-110% AKG target cache keyed by `${tableKey}:${akgId}`
  type AutoAkgSet = { energi: number; protein: number; lemak: number; kh: number };
  const [autoAkgCache, setAutoAkgCache] = useState<Record<string, AutoAkgSet>>(() => {
    try {
      const saved = readScopedWorkspaceStorage("sppg_auto_akg_cache", userUid);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === "object") return parsed;
      }
    } catch {}
    return {};
  });

  // Selected AKG reference modes ("auto" | "custom")
  const [besarAkgMode, setBesarAkgMode] = useState<string>(() => {
    const saved = readScopedWorkspaceStorage("sppg_besar_akg_mode", userUid);
    return saved === "custom" ? "custom" : "auto";
  });
  const [kecilAkgMode, setKecilAkgMode] = useState<string>(() => {
    const saved = readScopedWorkspaceStorage("sppg_kecil_akg_mode", userUid);
    return saved === "custom" ? "custom" : "auto";
  });

  // Per-Nutrient AKG reference modes (energi, protein, lemak, kh, serat)
  const [besarNutrientModes, setBesarNutrientModes] = useState<Record<string, string>>(() => {
    const saved = readScopedWorkspaceStorage("sppg_besar_nutrient_modes", userUid);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        return {
          energi: parsed.energi === "custom" ? "custom" : "auto",
          protein: parsed.protein === "custom" ? "custom" : "auto",
          lemak: parsed.lemak === "custom" ? "custom" : "auto",
          kh: parsed.kh === "custom" ? "custom" : "auto",
          serat: parsed.serat === "custom" ? "custom" : "auto",
        };
      } catch { /* ignore */ }
    }
    return { energi: "auto", protein: "auto", lemak: "auto", kh: "auto", serat: "auto" };
  });
  const [kecilNutrientModes, setKecilNutrientModes] = useState<Record<string, string>>(() => {
    const saved = readScopedWorkspaceStorage("sppg_kecil_nutrient_modes", userUid);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        return {
          energi: parsed.energi === "custom" ? "custom" : "auto",
          protein: parsed.protein === "custom" ? "custom" : "auto",
          lemak: parsed.lemak === "custom" ? "custom" : "auto",
          kh: parsed.kh === "custom" ? "custom" : "auto",
          serat: parsed.serat === "custom" ? "custom" : "auto",
        };
      } catch { /* ignore */ }
    }
    return { energi: "auto", protein: "auto", lemak: "auto", kh: "auto", serat: "auto" };
  });

  React.useEffect(() => {
    writeScopedWorkspaceStorage("sppg_besar_akg_mode", besarAkgMode, userUid);
  }, [besarAkgMode, userUid]);

  React.useEffect(() => {
    writeScopedWorkspaceStorage("sppg_kecil_akg_mode", kecilAkgMode, userUid);
  }, [kecilAkgMode, userUid]);

  React.useEffect(() => {
    writeScopedWorkspaceStorage("sppg_besar_akg_type", besarAkgType, userUid);
  }, [besarAkgType, userUid]);

  React.useEffect(() => {
    writeScopedWorkspaceStorage("sppg_kecil_akg_type", kecilAkgType, userUid);
  }, [kecilAkgType, userUid]);

  React.useEffect(() => {
    writeScopedWorkspaceStorage("sppg_auto_akg_cache", JSON.stringify(autoAkgCache), userUid);
  }, [autoAkgCache, userUid]);

  React.useEffect(() => {
    writeScopedWorkspaceStorage("sppg_besar_nutrient_modes", JSON.stringify(besarNutrientModes), userUid);
  }, [besarNutrientModes, userUid]);

  React.useEffect(() => {
    writeScopedWorkspaceStorage("sppg_kecil_nutrient_modes", JSON.stringify(kecilNutrientModes), userUid);
  }, [kecilNutrientModes, userUid]);

  const updateIndividualNutrientMode = (porsi: "besar" | "kecil", key: string, mode: string) => {
    if (!guardUnlocked()) return;
    if (porsi === "besar") {
      setBesarNutrientModes(prev => ({ ...prev, [key]: mode }));
    } else {
      setKecilNutrientModes(prev => ({ ...prev, [key]: mode }));
    }
  };

  // Custom values for manual overrides (Serat defaults blank = 0)
  const [customBesar, setCustomBesar] = useState<Record<string, number>>(() => {
    const saved = readScopedWorkspaceStorage("sppg_custom_besar", userUid);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        return { energi: 634, protein: 15, lemak: 18, kh: 85, serat: 0, ...parsed };
      } catch { /* ignore */ }
    }
    return { energi: 634, protein: 15, lemak: 18, kh: 85, serat: 0 };
  });
  const [customKecil, setCustomKecil] = useState<Record<string, number>>(() => {
    const saved = readScopedWorkspaceStorage("sppg_custom_kecil", userUid);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        return { energi: 371, protein: 8, lemak: 11, kh: 55, serat: 0, ...parsed };
      } catch { /* ignore */ }
    }
    return { energi: 371, protein: 8, lemak: 11, kh: 55, serat: 0 };
  });

  React.useEffect(() => {
    writeScopedWorkspaceStorage("sppg_custom_besar", JSON.stringify(customBesar), userUid);
  }, [customBesar, userUid]);

  React.useEffect(() => {
    writeScopedWorkspaceStorage("sppg_custom_kecil", JSON.stringify(customKecil), userUid);
  }, [customKecil, userUid]);

  // Synchronize target templates only when user switches selectedGroup manually (never overwrite saved types on initial mount or locked day)
  const prevSelectedGroupRef = React.useRef(selectedGroup);
  React.useEffect(() => {
    if (prevSelectedGroupRef.current === selectedGroup) return;
    prevSelectedGroupRef.current = selectedGroup;
    if (isLocked) return;
    if (selectedGroup === "sekolah") {
      setBesarAkgType("sd_besar");
      setKecilAkgType("sd_kecil");
    } else {
      setBesarAkgType("bumil");
      setKecilAkgType("balita");
    }
  }, [selectedGroup, isLocked]);

  // Bidirectional cloud & vault synchronization for Food Cost configuration, custom tables, labels & AKG settings
  const lastExternalFcExtrasSigRef = React.useRef<string>("");
  const lastPushedFcExtrasSigRef = React.useRef<string>("");
  const hasInitializedFcOutboundRef = React.useRef<boolean>(false);
  const skipNextFcOutboundRef = React.useRef<boolean>(false);
  const prevFcUserUidRef = React.useRef<string | undefined>(userUid);
  const latestFoodCostExtrasRef = React.useRef<FoodCostExtrasState | undefined>(foodCostExtras);
  latestFoodCostExtrasRef.current = foodCostExtras;

  React.useEffect(() => {
    if (prevFcUserUidRef.current !== userUid) {
      prevFcUserUidRef.current = userUid;
      lastExternalFcExtrasSigRef.current = "";
      lastPushedFcExtrasSigRef.current = "";
      hasInitializedFcOutboundRef.current = false;
      skipNextFcOutboundRef.current = false;
    }
  }, [userUid]);

  React.useEffect(() => {
    if (!foodCostExtras || typeof foodCostExtras !== "object") return;
    const {
      updatedAtMs: _ignoreTs,
      sandboxMenuCollections: _ignoreSandboxCols,
      standarResepList: _ignoreStandarResep,
      ...comparable
    } = foodCostExtras;
    const incomingSig = JSON.stringify(comparable);
    if (!incomingSig || incomingSig === "{}") return;
    if (incomingSig === lastPushedFcExtrasSigRef.current || incomingSig === lastExternalFcExtrasSigRef.current) {
      return;
    }
    lastExternalFcExtrasSigRef.current = incomingSig;
    skipNextFcOutboundRef.current = true;

    if (foodCostExtras.appliedConfig && typeof foodCostExtras.appliedConfig === "object") {
      setAppliedConfig((prev) => ({
        ...prev,
        ...foodCostExtras.appliedConfig,
        categoryGroupsByGroup: foodCostExtras.appliedConfig.categoryGroupsByGroup || prev.categoryGroupsByGroup,
        categoryGroupsByGroupByDate: foodCostExtras.appliedConfig.categoryGroupsByGroupByDate || prev.categoryGroupsByGroupByDate,
      }));
    }
    if (Array.isArray(foodCostExtras.customTables)) {
      setCustomTables(foodCostExtras.customTables);
    }
    if (foodCostExtras.customKriteriaLabels && typeof foodCostExtras.customKriteriaLabels === "object") {
      setCustomKriteriaLabels(foodCostExtras.customKriteriaLabels);
    }
    if (foodCostExtras.besarAkgMode) setBesarAkgMode(foodCostExtras.besarAkgMode === "custom" ? "custom" : "auto");
    if (foodCostExtras.kecilAkgMode) setKecilAkgMode(foodCostExtras.kecilAkgMode === "custom" ? "custom" : "auto");
    if (foodCostExtras.besarNutrientModes) setBesarNutrientModes((prev) => ({ ...prev, ...foodCostExtras.besarNutrientModes }));
    if (foodCostExtras.kecilNutrientModes) setKecilNutrientModes((prev) => ({ ...prev, ...foodCostExtras.kecilNutrientModes }));
    if (foodCostExtras.customBesar) setCustomBesar((prev) => ({ ...prev, ...foodCostExtras.customBesar }));
    if (foodCostExtras.customKecil) setCustomKecil((prev) => ({ ...prev, ...foodCostExtras.customKecil }));
    if (foodCostExtras.besarAkgType) setBesarAkgType(foodCostExtras.besarAkgType);
    if (foodCostExtras.kecilAkgType) setKecilAkgType(foodCostExtras.kecilAkgType);
    if (foodCostExtras.autoAkgCache) setAutoAkgCache((prev) => ({ ...prev, ...foodCostExtras.autoAkgCache }));
    if (foodCostExtras.planningMode) setPlanningMode(foodCostExtras.planningMode);
    if (foodCostExtras.headerPotong) setHeaderPotong(foodCostExtras.headerPotong);
    if (foodCostExtras.headerEkor) setHeaderEkor(foodCostExtras.headerEkor);
    if (foodCostExtras.headerBuah) setHeaderBuah(foodCostExtras.headerBuah);
    if (foodCostExtras.headerButir) setHeaderButir(foodCostExtras.headerButir);
  }, [foodCostExtras, userUid]);

  React.useEffect(() => {
    if (!onFoodCostExtrasChange) return;
    const payload: Omit<FoodCostExtrasState, "updatedAtMs"> = {
      appliedConfig,
      customTables,
      customKriteriaLabels,
      besarAkgMode,
      kecilAkgMode,
      besarNutrientModes,
      kecilNutrientModes,
      customBesar,
      customKecil,
      besarAkgType,
      kecilAkgType,
      autoAkgCache,
      planningMode,
      headerPotong,
      headerEkor,
      headerBuah,
      headerButir,
    };
    const nextSig = JSON.stringify(payload);
    // Never clobber Cloud with initial localStorage state on mount or right after inbound Cloud sync
    if (!hasInitializedFcOutboundRef.current) {
      hasInitializedFcOutboundRef.current = true;
      skipNextFcOutboundRef.current = false;
      lastPushedFcExtrasSigRef.current = nextSig;
      return;
    }
    if (skipNextFcOutboundRef.current) {
      skipNextFcOutboundRef.current = false;
      lastPushedFcExtrasSigRef.current = nextSig;
      return;
    }
    if (nextSig === lastPushedFcExtrasSigRef.current || nextSig === lastExternalFcExtrasSigRef.current) {
      return;
    }
    lastPushedFcExtrasSigRef.current = nextSig;
    const preservedExtras = latestFoodCostExtrasRef.current;
    onFoodCostExtrasChange({
      ...payload,
      ...(preservedExtras?.sandboxMenuCollections
        ? { sandboxMenuCollections: preservedExtras.sandboxMenuCollections }
        : {}),
      ...(preservedExtras?.standarResepList
        ? { standarResepList: preservedExtras.standarResepList }
        : {}),
      updatedAtMs: Date.now(),
    });
  }, [
    onFoodCostExtrasChange,
    appliedConfig,
    customTables,
    customKriteriaLabels,
    besarAkgMode,
    kecilAkgMode,
    besarNutrientModes,
    kecilNutrientModes,
    customBesar,
    customKecil,
    besarAkgType,
    kecilAkgType,
    autoAkgCache,
    planningMode,
    headerPotong,
    headerEkor,
    headerBuah,
    headerButir,
  ]);

  const getNutrientBounds = (config: AkgLimitConfig, key: AkgCoreNutrientKey) => {
    const min = config[`${key}Min` as keyof AkgLimitConfig] as number;
    const max = config[`${key}Max` as keyof AkgLimitConfig] as number;
    const decimals = key === "energi" ? 0 : 1;
    return { min, max, decimals };
  };

  const resolveAutoAkgValue = (
    tableKey: string,
    akgType: string,
    key: AkgCoreNutrientKey,
    actual: number
  ): number => {
    const config = resolveAkgConfig(akgType);
    if (!config) return 0;
    const cacheKey = `${tableKey}:${config.id}`;
    const cached = autoAkgCache[cacheKey]?.[key];
    const { min, max, decimals } = getNutrientBounds(config, key);
    if (isAkgValueOptimalForActual(cached, actual, min, max)) {
      return cached!;
    }
    return pickOptimalRandomAkgValue(
      actual,
      min,
      max,
      decimals,
      makeSeededRng(`${cacheKey}:${key}`)
    );
  };

  const rerollAutoAkgForTable = (
    tableKey: string,
    akgType: string,
    sums: { energi: number; protein: number; lemak: number; kh: number }
  ) => {
    if (!guardUnlocked()) return;
    const config = resolveAkgConfig(akgType);
    if (!config) return;
    const cacheKey = `${tableKey}:${config.id}`;
    const coreKeys: AkgCoreNutrientKey[] = ["energi", "protein", "lemak", "kh"];
    const nextSet = {} as AutoAkgSet;
    coreKeys.forEach((k) => {
      const { min, max, decimals } = getNutrientBounds(config, k);
      nextSet[k] = pickOptimalRandomAkgValue(sums[k], min, max, decimals, Math.random);
    });
    setAutoAkgCache((prev) => ({ ...prev, [cacheKey]: nextSet }));
  };

  const getAkgTarget = (porsi: "besar" | "kecil", key: string): number => {
    const isBesar = porsi === "besar";
    const type = isBesar ? besarAkgType : kecilAkgType;
    const modesMap = isBesar ? besarNutrientModes : kecilNutrientModes;
    const mode = modesMap[key] || (isBesar ? besarAkgMode : kecilAkgMode) || "auto";
    const customMap = isBesar ? customBesar : customKecil;

    if (key === "serat") {
      return mode === "custom" || type === "custom" ? customMap.serat || 0 : 0;
    }

    if (type === "custom" || mode === "custom") {
      return customMap[key] || 0;
    }

    const coreKey = key as AkgCoreNutrientKey;
    const items = isBesar ? results.porsiBesarItems : results.porsiKecilItems;
    const actual = items.reduce((acc, b) => acc + (Number((b as any)[coreKey]) || 0), 0);
    return resolveAutoAkgValue(`porsi_${porsi}`, type, coreKey, actual);
  };

  const handleAkgValChange = (
    porsi: "besar" | "kecil",
    key: string,
    rawVal: number,
    _currentMode: string,
    _akgTypeFromTable?: string,
    tableId?: string
  ) => {
    if (!guardUnlocked()) return;
    const val = isNaN(rawVal) || rawVal < 0 ? 0 : rawVal;
    const isBesar = porsi === "besar";
    const setCustom = isBesar ? setCustomBesar : setCustomKecil;

    if (tableId) {
      setCustomTables((prev) =>
        prev.map((t) => {
          if (t.id !== tableId) return t;
          const nextModes = { ...(t.nutrientModes || {}), [key]: key === "serat" && val <= 0 ? "auto" : "custom" };
          const nextValues = { ...(t.customAkgValues || {}), [key]: val };
          return { ...t, nutrientModes: nextModes, customAkgValues: nextValues };
        })
      );
      return;
    }

    updateIndividualNutrientMode(porsi, key, key === "serat" && val <= 0 ? "auto" : "custom");
    setCustom((prev) => ({ ...prev, [key]: val }));
  };

  // Force selectedType to MP-ASI if threeB group is active and user wants it, or vice versa
  React.useEffect(() => {
    if (selectedGroup === "sekolah" && selectedType === "MP-ASI") {
      setSelectedType("Basah");
    }
  }, [selectedGroup, selectedType]);

  // Get active Day's data (using activeDbType defined above)

  // Get active Day's data
  const dayIndex = selectedDay - 1;
  const activeScheduleDate = scheduleDates[dayIndex] || "";
  const currentDayData = (foodCostDays.find(
    (d) =>
      d.hariKe === selectedDay &&
      d.jenisMenu === activeDbType &&
      (!isIsoDateString(d.tanggal) || !isIsoDateString(activeScheduleDate) || d.tanggal === activeScheduleDate)
  ) || {
    hariKe: selectedDay,
    ...(isIsoDateString(activeScheduleDate) ? { tanggal: activeScheduleDate } : {}),
    jenisMenu: activeDbType,
    porsiBesarBahan: [],
    porsiKecilBahan: [],
    bufferPct: 2.5
  }) as FoodCostDay;

  // Get recipient counts based on selected group and type from harianPM
  const dayCounts = getCountsForDay(harianPM, selectedDay);

  const effectiveDaySasaranList = React.useMemo(
    () => resolveEffectivePmSasaranList(harianPM, selectedDay),
    [harianPM, selectedDay]
  );

  const dayPMForLabels = { sasaran: effectiveDaySasaranList };

  const availableCategoriesForDay = React.useMemo(
    () => getInputtedCategoriesFromPM(effectiveDaySasaranList),
    [effectiveDaySasaranList]
  );

  const availableCategoryIdSet = React.useMemo(
    () => new Set(availableCategoriesForDay.map((c) => c.id)),
    [availableCategoriesForDay]
  );

  const getSasaranLabel = (sId: string): string => {
    if (sId === "sampel") return "Sampel";
    if (sId === "alergi_sampel") return "Alergi · Sampel";
    const cleanId = stripAlergiPrefix(sId);
    const fromDay = dayPMForLabels.sasaran.find((s) => s.id === cleanId)?.label;
    if (fromDay) return isAlergiSasaranId(sId) ? `Alergi · ${fromDay}` : fromDay;
    const fromConst = ALL_KATEGORI_WITH_ALERGI.find((s) => s.id === sId)?.label;
    return fromConst || sId;
  };

  const sharedPortionIds = React.useMemo(
    () =>
      Array.from(
        new Set([
          "sampel",
          ...defaultKecilIds.filter((id) => defaultBesarIds.includes(id)),
        ])
      ),
    [defaultKecilIds, defaultBesarIds]
  );

  const getSasaranPmCount = (sId: string, porsi: "besar" | "kecil"): number =>
    resolveSasaranPmFromTable2(
      dayPMForLabels.sasaran,
      sId,
      porsi,
      selectedType === "Alergi",
      sharedPortionIds
    );

  const activeKecilIds = (appliedConfig.confirmed ? appliedConfig.kecilIds : draftKecilIds).filter((id) =>
    defaultKecilIds.includes(id)
  );
  const activeBesarIds = (appliedConfig.confirmed ? appliedConfig.besarIds : draftBesarIds).filter((id) =>
    defaultBesarIds.includes(id)
  );

  const isPerKategoriMode = appliedConfig.layoutMode === "per_kategori";
  const activeGroupKey: "sekolah" | "tigaB" | "custom" = selectedGroup;

  const activeCategoryGroupsRaw = getGroupsForDayAndTabGroup(selectedDay, activeGroupKey);

  const activeCategoryGroupsForSampelCheck = activeCategoryGroupsRaw;
  const sampelGroupCount = activeCategoryGroupsForSampelCheck.filter((g) =>
    (g.sasaranIds || []).includes("sampel")
  ).length;
  const alergiSampelGroupCount = activeCategoryGroupsForSampelCheck.filter((g) =>
    (g.sasaranIds || []).includes("alergi_sampel")
  ).length;
  const sampelRowInDay = dayPMForLabels.sasaran.find((s) => s.id === "sampel");

  const getEntryAutoPmCount = (sasaranIds: string[], porsi: "besar" | "kecil"): number => {
    return (sasaranIds || []).reduce((sum, sId) => {
      if (sId === "sampel" && sampelGroupCount <= 1) {
        if (selectedType === "Alergi") {
          const algSum =
            (Number(sampelRowInDay?.alergiBesar) || 0) +
            (Number(sampelRowInDay?.alergiKecil) || 0);
          if (algSum > 0) return sum + algSum;
        }
        return (
          sum +
          (Number(sampelRowInDay?.porsiBesar) || 0) +
          (Number(sampelRowInDay?.porsiKecil) || 0)
        );
      }
      if (sId === "alergi_sampel" && alergiSampelGroupCount <= 1) {
        return (
          sum +
          (Number(sampelRowInDay?.alergiBesar) || 0) +
          (Number(sampelRowInDay?.alergiKecil) || 0)
        );
      }
      return sum + getSasaranPmCount(sId, porsi);
    }, 0);
  };

  const getEntryEffectivePmCount = (entry: FoodCostCategoryEntry): number => {
    if (entry.customPmCount !== undefined && entry.customPmCount !== null) {
      return Math.max(0, Number(entry.customPmCount) || 0);
    }
    return getEntryAutoPmCount(entry.sasaranIds, entry.porsi);
  };

  const filterGroupsToInputtedPM = (groups: FoodCostCategoryGroup[]): FoodCostCategoryGroup[] => {
    if (availableCategoryIdSet.size === 0) return [];
    const filtered: FoodCostCategoryGroup[] = [];
    groups.forEach((g) => {
      const validIds = (g.sasaranIds || []).filter((id) => availableCategoryIdSet.has(id));
      if (validIds.length === 0) return;
      if (getEntryAutoPmCount(validIds, g.porsi) <= 0) return;
      if (validIds.length === g.sasaranIds.length) {
        filtered.push(g);
        return;
      }
      const prevAutoTitle = g.sasaranIds.map((id) => getSasaranLabel(id)).join(" + ");
      const shouldRename =
        validIds.length === 1 || g.title === prevAutoTitle || g.id.startsWith("cat_");
      filtered.push({
        ...g,
        title: shouldRename
          ? validIds.length === 1
            ? getSasaranLabel(validIds[0])
            : validIds.map((id) => getSasaranLabel(id)).join(" + ")
          : g.title,
        sasaranIds: validIds,
      });
    });
    return filtered;
  };

  const activeCategoryGroups = filterGroupsToInputtedPM(activeCategoryGroupsRaw).filter((g) => {
    if (appliedConfig.scope !== "all" && g.porsi !== appliedConfig.scope) return false;
    if (selectedGroup === "tigaB" && selectedType === "MP-ASI") {
      const hasMpAsiGroup = activeCategoryGroupsRaw.some((x) =>
        x.sasaranIds.some((id) => MPASI_SASARAN_IDS.includes(id))
      );
      if (hasMpAsiGroup) {
        return g.sasaranIds.some((id) => MPASI_SASARAN_IDS.includes(id) || id === "sampel");
      }
    }
    return true;
  });

  const resolvedCategoryEntries: FoodCostCategoryEntry[] = React.useMemo(() => {
    const existingList = currentDayData.categoryEntries || [];
    const mapped = activeCategoryGroups.map((g) => {
      const existing =
        existingList.find((e) => e.id === g.id) ||
        (g.sasaranIds.length === 1
          ? existingList.find((e) => e.sasaranIds.length === 1 && e.sasaranIds[0] === g.sasaranIds[0])
          : undefined);

      if (existing) {
        return {
          ...existing,
          id: g.id,
          title: g.title,
          porsi: g.porsi,
          sasaranIds: g.sasaranIds,
          bahanList: existing.bahanList || [],
          bufferPct: existing.bufferPct !== undefined ? existing.bufferPct : (currentDayData.bufferPct ?? 2.5),
          akgType: existing.akgType || getDefaultAkgTypeForGroup(g.sasaranIds, g.porsi),
          akgMode: existing.akgMode || "min",
          nutrientModes: existing.nutrientModes || {
            energi: "min",
            protein: "min",
            lemak: "min",
            kh: "min",
            serat: "min",
          },
          kriteriaPm: existing.kriteriaPm !== undefined ? existing.kriteriaPm : g.title,
        };
      }

      return {
        id: g.id,
        title: g.title,
        porsi: g.porsi,
        sasaranIds: g.sasaranIds,
        bahanList: [],
        bufferPct: currentDayData.bufferPct ?? 2.5,
        akgType: getDefaultAkgTypeForGroup(g.sasaranIds, g.porsi),
        akgMode: "min",
        nutrientModes: {
          energi: "min",
          protein: "min",
          lemak: "min",
          kh: "min",
          serat: "min",
        },
        kriteriaPm: g.title,
      };
    });

    // Preserve any saved legacy/orphaned category entries with real user inputs ONLY if their category still has inputted PM > 0
    const rawIds = new Set(activeCategoryGroupsRaw.map((g) => g.id));
    existingList.forEach((orphan) => {
      const hasSavedData =
        (orphan.bahanList?.length || 0) > 0 ||
        Boolean(orphan.customMenuName && orphan.customMenuName.trim()) ||
        orphan.customPmCount !== undefined;
      if (!hasSavedData) return;
      if (mapped.some((m) => m.id === orphan.id)) return;
      if (rawIds.has(orphan.id)) return; // Hidden intentionally by active scope/filter, kept intact on disk by commitCategoryEntries
      if (appliedConfig.scope !== "all" && orphan.porsi !== appliedConfig.scope) return;
      const validOrphanIds = (orphan.sasaranIds || []).filter((id) =>
        availableCategoryIdSet.has(id)
      );
      if (validOrphanIds.length === 0) return;
      if (getEntryEffectivePmCount({ ...orphan, sasaranIds: validOrphanIds }) <= 0) return;
      mapped.push({
        ...orphan,
        sasaranIds: validOrphanIds,
        bahanList: orphan.bahanList || [],
        bufferPct: orphan.bufferPct !== undefined ? orphan.bufferPct : (currentDayData.bufferPct ?? 2.5),
        akgType: orphan.akgType || getDefaultAkgTypeForGroup(validOrphanIds, orphan.porsi),
        akgMode: orphan.akgMode || "min",
        nutrientModes: orphan.nutrientModes || {
          energi: "min",
          protein: "min",
          lemak: "min",
          kh: "min",
          serat: "min",
        },
        kriteriaPm: orphan.kriteriaPm !== undefined ? orphan.kriteriaPm : orphan.title,
      });
    });

    return mapped;
  }, [activeCategoryGroups, activeCategoryGroupsRaw, appliedConfig.scope, availableCategoryIdSet, currentDayData.categoryEntries, currentDayData.bufferPct]);

  const worksheetChoicesPayload = React.useMemo<WorksheetChoiceItem[]>(() => {
    const list: WorksheetChoiceItem[] = [];
    if (isPerKategoriMode && resolvedCategoryEntries.length > 0) {
      resolvedCategoryEntries.forEach((entry) => {
        const isAlg = entry.sasaranIds.some((id) => isAlergiSasaranId(id));
        list.push({
          id: `cat_${entry.id}`,
          label: `FOOD COST — ${entry.title}`,
          badge: entry.porsi === "besar" ? "PORSI BESAR" : "PORSI KECIL",
          dotColor: isAlg ? "bg-orange-500" : entry.porsi === "besar" ? "bg-amber-500" : "bg-cyan-500",
          targetDomId: `fc-block-cat_${entry.id}`,
        });
      });
    } else {
      list.push(
        {
          id: "besar",
          label: "FOOD COST — PORSI BESAR",
          badge: "PORSI BESAR",
          dotColor: "bg-amber-500",
          targetDomId: "fc-block-besar",
        },
        {
          id: "kecil",
          label: "FOOD COST — PORSI KECIL",
          badge: "PORSI KECIL",
          dotColor: "bg-cyan-500",
          targetDomId: "fc-block-kecil",
        }
      );
    }
    return list;
  }, [isPerKategoriMode, resolvedCategoryEntries]);

  const worksheetChoicesSig = worksheetChoicesPayload
    .map((c) => `${c.id}|${c.label}|${c.badge}|${c.targetDomId}`)
    .join(";;");

  useEffect(() => {
    onWorksheetChoicesChange?.(worksheetChoicesPayload);
  }, [worksheetChoicesSig, onWorksheetChoicesChange]);

  // Helper to compute dynamic combined/merged count and target price based on chosen categories
  const getPmCountAndTargetPrice = (porsi: "besar" | "kecil") => {
    const targetPrice = porsi === "besar" ? settings.porsiBesarHarga : settings.porsiKecilHarga;

    if (isPerKategoriMode) {
      const matchingEntries = resolvedCategoryEntries.filter((e) => e.porsi === porsi);
      const count = matchingEntries.reduce((sum, e) => sum + getEntryEffectivePmCount(e), 0);
      return { count, targetPrice };
    }

    const targetIds = porsi === "besar" ? activeBesarIds : activeKecilIds;
    let count = 0;
    targetIds.forEach((sId: string) => {
      count += getSasaranPmCount(sId, porsi);
    });

    // Check if there is an active custom count for today
    const currentCustom = porsi === "besar" ? currentDayData.customPmBesarCount : currentDayData.customPmKecilCount;
    if (currentCustom !== undefined) {
      count = currentCustom;
    }

    return { count, targetPrice };
  };

  const pmBesarInfo = getPmCountAndTargetPrice("besar");
  const pmKecilInfo = getPmCountAndTargetPrice("kecil");

  const pmBesar = pmBesarInfo.count;
  const pmKecil = pmKecilInfo.count;

  const activeTargetPriceBesar = pmBesarInfo.targetPrice;
  const activeTargetPriceKecil = pmKecilInfo.targetPrice;

  const selectedKecilCategories = isPerKategoriMode
    ? resolvedCategoryEntries
        .filter((e) => e.porsi === "kecil")
        .map((e) => ({ id: e.id, label: e.title, count: getEntryEffectivePmCount(e) }))
    : activeKecilIds.map((id) => ({
        id,
        label: getSasaranLabel(id),
        count: getSasaranPmCount(id, "kecil"),
      }));

  const selectedBesarCategories = isPerKategoriMode
    ? resolvedCategoryEntries
        .filter((e) => e.porsi === "besar")
        .map((e) => ({ id: e.id, label: e.title, count: getEntryEffectivePmCount(e) }))
    : activeBesarIds.map((id) => ({
        id,
        label: getSasaranLabel(id),
        count: getSasaranPmCount(id, "besar"),
      }));

  const porsiKecilLabels = selectedKecilCategories.map((c) => c.label).join(", ");
  const porsiBesarLabels = selectedBesarCategories.map((c) => c.label).join(", ");

  const showBesarTable =
    !isPerKategoriMode &&
    appliedConfig.confirmed &&
    (appliedConfig.scope === "all" || appliedConfig.scope === "besar");
  const showKecilTable =
    !isPerKategoriMode &&
    appliedConfig.confirmed &&
    (appliedConfig.scope === "all" || appliedConfig.scope === "kecil");

  const rabPorsiKecil = pmKecil * activeTargetPriceKecil;
  const rabPorsiBesar = pmBesar * activeTargetPriceBesar;

  // Match Master Menu plans strictly by active date (selectedDay) & selected category
  const allPlans = normalizedMasterMenu.plans || [];
  const targetDiet =
    selectedType === "Basah"
      ? "Standar"
      : selectedType;

  const targetSubset =
    selectedGroup === "sekolah"
      ? SEKOLAH_SASARAN_IDS
      : selectedType === "MP-ASI"
        ? MPASI_SASARAN_IDS
        : ["anak_balita", "anak_balita_13_59", "ibu_hamil", "ibu_menyusui"];

  const matchingPlans =
    selectedGroup === "custom"
      ? allPlans
      : allPlans.filter((p) => {
          const dayIds = getPlanSasaranIdsForDate(p, scheduleDates, selectedDay);
          return dayIds.some((id) => targetSubset.includes(stripAlergiPrefix(id)));
        });

  const activeMatchedPlan =
    matchingPlans.find((p) => p.id === selectedPlanOverrideId) ||
    matchingPlans.find((p) => p.dietType === targetDiet) ||
    matchingPlans[0];

  const matchedPlanDayItem = activeMatchedPlan?.days?.[dayIndex]
    ? normalizeMenuItem(activeMatchedPlan.days[dayIndex])
    : undefined;

  let legacyMenuItem: any | undefined;
  if (allPlans.length === 0) {
    if (selectedGroup === "sekolah") {
      const list = selectedType === "Alergi" ? masterMenu.usiaSekolahAlergi : masterMenu.usiaSekolah;
      legacyMenuItem = list?.[dayIndex];
    } else if (selectedGroup === "tigaB") {
      if (selectedType === "MP-ASI") {
        legacyMenuItem = masterMenu.mpAsi?.[dayIndex];
      } else {
        const list = selectedType === "Alergi" ? masterMenu.tigaBAlergi : masterMenu.tigaB;
        legacyMenuItem = list?.[dayIndex];
      }
    }
  }

  const effectiveMenuItem =
    matchedPlanDayItem && composeMenuName(matchedPlanDayItem)
      ? matchedPlanDayItem
      : legacyMenuItem
        ? normalizeMenuItem(legacyMenuItem)
        : matchedPlanDayItem;

  const autoMasterMenuName =
    composeMenuName(matchedPlanDayItem) ||
    composeMenuName(legacyMenuItem) ||
    "";

  const namaMenuHariIni =
    currentDayData.isCustomNamaMenu && (currentDayData.namaMenu || "").trim()
      ? (currentDayData.namaMenu || "").trim()
      : autoMasterMenuName ||
        (allPlans.length === 0 ? (currentDayData.namaMenu || "").trim() : "") ||
        "";

  // Per-category Master Menu matching strictly by active date + category (empty when uncreated)
  const resolveMatchedPlanForSasaran = (
    sasaranIds: string[],
    entryPlanId?: string
  ): MasterMenuPlan | undefined => {
    if (!allPlans || allPlans.length === 0) return undefined;
    const ids = sasaranIds || [];
    if (ids.length === 0) return undefined;
    const entryIsAlergi = ids.some((id) => isAlergiSasaranId(id)) || selectedType === "Alergi";
    const entryIsMpAsi = ids.some((id) => MPASI_SASARAN_IDS.includes(stripAlergiPrefix(id)));

    let bestPlan: MasterMenuPlan | undefined;
    let bestScore = -Infinity;

    allPlans.forEach((plan) => {
      const planIds = getPlanSasaranIdsForDate(plan, scheduleDates, selectedDay);
      const planIsAlergi =
        plan.dietType === "Alergi" || planIds.some((id) => isAlergiSasaranId(id));

      // Strict diet match so Alergi plans do not bleed into Standard categories or vice versa
      if (entryIsAlergi !== planIsAlergi) return;

      const exactMatches = ids.filter((id) =>
        planIsAlergi
          ? planIds.includes(id) || planIds.includes(stripAlergiPrefix(id))
          : planIds.includes(id)
      ).length;
      const baseMatches = ids.filter((id) =>
        planIds.some((pid) => stripAlergiPrefix(pid) === stripAlergiPrefix(id))
      ).length;

      if (exactMatches === 0 && baseMatches === 0) return;

      let score = exactMatches * 120 + baseMatches * 35 + 220;
      if (!entryIsAlergi && entryIsMpAsi && plan.dietType === "MP-ASI") {
        score += 90;
      } else if (!entryIsAlergi && plan.dietType === targetDiet) {
        score += 60;
      }
      if (entryPlanId && plan.id === entryPlanId) {
        score += 45;
      }
      const planDayItem = plan.days?.[dayIndex]
        ? normalizeMenuItem(plan.days[dayIndex])
        : undefined;
      if (planDayItem && composeMenuName(planDayItem)) {
        score += 30;
      }

      if (score > bestScore) {
        bestScore = score;
        bestPlan = plan;
      }
    });

    if (bestPlan && bestScore > 0) return bestPlan;
    return undefined;
  };

  const resolveCategoryLegacyMenuItem = (sasaranIds: string[]): MenuItem | undefined => {
    const ids = sasaranIds || [];
    const isAlg = ids.some((id) => isAlergiSasaranId(id)) || selectedType === "Alergi";
    const baseIds = ids.map((id) => stripAlergiPrefix(id));
    if (baseIds.some((id) => MPASI_SASARAN_IDS.includes(id))) {
      const raw = isAlg ? masterMenu.mpAsiAlergi?.[dayIndex] : masterMenu.mpAsi?.[dayIndex];
      return raw ? normalizeMenuItem(raw) : undefined;
    }
    if (baseIds.some((id) => TIGAB_SASARAN_IDS.includes(id))) {
      const raw = isAlg ? masterMenu.tigaBAlergi?.[dayIndex] : masterMenu.tigaB?.[dayIndex];
      return raw ? normalizeMenuItem(raw) : undefined;
    }
    const raw = isAlg ? masterMenu.usiaSekolahAlergi?.[dayIndex] : masterMenu.usiaSekolah?.[dayIndex];
    return raw ? normalizeMenuItem(raw) : undefined;
  };

  const resolveCategoryMenuItem = (entry: FoodCostCategoryEntry): MenuItem | undefined => {
    const matchedPlan = resolveMatchedPlanForSasaran(entry.sasaranIds, entry.masterMenuPlanId);
    const planItem = matchedPlan?.days?.[dayIndex]
      ? normalizeMenuItem(matchedPlan.days[dayIndex])
      : undefined;
    if (planItem && composeMenuName(planItem)) return planItem;
    if (!allPlans || allPlans.length === 0) {
      const leg = resolveCategoryLegacyMenuItem(entry.sasaranIds);
      if (leg && composeMenuName(leg)) return leg;
    }
    return undefined;
  };

  const resolveCategoryAutoMenuName = (entry: FoodCostCategoryEntry): string => {
    const matchedPlan = resolveMatchedPlanForSasaran(entry.sasaranIds, entry.masterMenuPlanId);
    const planItem = matchedPlan?.days?.[dayIndex]
      ? normalizeMenuItem(matchedPlan.days[dayIndex])
      : undefined;
    const planName = composeMenuName(planItem);
    if (planName) return planName;

    if (!allPlans || allPlans.length === 0) {
      const legItem = resolveCategoryLegacyMenuItem(entry.sasaranIds);
      const legName = composeMenuName(legItem);
      if (legName) return legName;
    }

    return "";
  };

  const resolveCategoryMenuName = (entry: FoodCostCategoryEntry): string => {
    if (entry.customMenuName !== undefined) {
      return entry.customMenuName;
    }
    return resolveCategoryAutoMenuName(entry);
  };

  // Bi-directional Kelompok Sasaran sync: Master Menu <-> Food Cost (per date, preserving locked dates & Food Cost split/merge)
  const MASTER_SASARAN_SIG_STORAGE_KEY = "sppg_fc_last_master_sasaran_list_v1";

  const isUntouchedDefaultAlergiPlan = (
    plan: MasterMenuPlan,
    dates: string[] | undefined,
    dayNum: number
  ): boolean => {
    if (plan.id !== "plan_sekolah_alergi") return false;
    const hasFilledDay = (plan.days || []).some((d) => Boolean(composeMenuName(normalizeMenuItem(d))));
    if (hasFilledDay) return false;
    const ids = getPlanSasaranIdsForDate(plan, dates, dayNum);
    return (
      ids.length === SEKOLAH_SASARAN_IDS.length &&
      SEKOLAH_SASARAN_IDS.every((id) => ids.includes(id))
    );
  };

  const extractMasterPlansSyncState = (
    plans: MasterMenuPlan[] | undefined,
    dates: string[] | undefined,
    dayNum: number
  ) => {
    if (!plans || plans.length === 0) return null;
    const stdIds: string[] = [];
    const algIds: string[] = [];
    let hasExplicitAlergiSelection = false;

    plans.forEach((plan) => {
      if (isUntouchedDefaultAlergiPlan(plan, dates, dayNum)) return;
      const planIsAlergi = plan.dietType === "Alergi";
      getPlanSasaranIdsForDate(plan, dates, dayNum).forEach((rawId) => {
        if (isAlergiSasaranId(rawId)) {
          hasExplicitAlergiSelection = true;
          if (!algIds.includes(rawId)) algIds.push(rawId);
        } else if (planIsAlergi) {
          hasExplicitAlergiSelection = true;
          const prefixed = `alergi_${rawId}`;
          if (!algIds.includes(prefixed)) algIds.push(prefixed);
        } else {
          if (!stdIds.includes(rawId)) stdIds.push(rawId);
        }
      });
    });

    const combined = [...stdIds, ...algIds];
    return {
      stdIds,
      algIds,
      combined,
      hasExplicitAlergiSelection,
      signature: JSON.stringify({ stdIds, algIds, hasExplicitAlergiSelection }),
    };
  };

  const reconcileGroupsWithMasterSasaranIds = (
    currentGroups: FoodCostCategoryGroup[],
    masterState: { stdIds: string[]; algIds: string[]; hasExplicitAlergiSelection: boolean }
  ): FoodCostCategoryGroup[] => {
    const allowedSet = new Set([...masterState.stdIds, ...masterState.algIds]);
    const nextGroups: FoodCostCategoryGroup[] = [];

    currentGroups.forEach((g) => {
      const groupIsOnlyAlergi =
        (g.sasaranIds || []).length > 0 &&
        g.sasaranIds.every((id) => isAlergiSasaranId(id));
      const groupIsOnlySampel =
        (g.sasaranIds || []).length > 0 &&
        g.sasaranIds.every((id) => stripAlergiPrefix(id) === "sampel");

      // Keep existing Food Cost Alergi & Sampel groups untouched unless Master Menu explicitly configured them
      if (groupIsOnlyAlergi && !masterState.hasExplicitAlergiSelection) {
        nextGroups.push(g);
        return;
      }
      if (groupIsOnlySampel && !allowedSet.has("sampel") && !allowedSet.has("alergi_sampel")) {
        nextGroups.push(g);
        return;
      }

      const keptIds = (g.sasaranIds || []).filter((id) => {
        if (isAlergiSasaranId(id) && !masterState.hasExplicitAlergiSelection) return true;
        if (stripAlergiPrefix(id) === "sampel") return true;
        return allowedSet.has(id);
      });

      if (keptIds.length === 0) return;

      if (keptIds.length === g.sasaranIds.length) {
        nextGroups.push(g);
        return;
      }

      const prevAutoMergedTitle = g.sasaranIds.map((id) => resolveStaticSasaranLabel(id)).join(" + ");
      const shouldRename =
        keptIds.length === 1 ||
        g.title === prevAutoMergedTitle ||
        g.id.startsWith("cat_");

      nextGroups.push({
        ...g,
        title: shouldRename
          ? keptIds.length === 1
            ? getSasaranLabel(keptIds[0])
            : keptIds.map((id) => getSasaranLabel(id)).join(" + ")
          : g.title,
        sasaranIds: keptIds,
      });
    });

    const alreadyAssigned = new Set(nextGroups.flatMap((g) => g.sasaranIds));
    const missingFromMaster = [...masterState.stdIds, ...masterState.algIds].filter(
      (id) => !alreadyAssigned.has(id)
    );

    missingFromMaster.forEach((sId) => {
      nextGroups.push({
        id: `cat_${sId}`,
        title: getSasaranLabel(sId),
        porsi: resolveDefaultPorsiForSasaran(sId),
        sasaranIds: [sId],
      });
    });

    if (nextGroups.length === 0) {
      return buildDefaultGroupsForTabGroup(activeGroupKey);
    }

    return nextGroups;
  };

  // Sync Master Menu -> Food Cost for active date only (strictly skipped if active date is locked)
  React.useEffect(() => {
    if (isLocked) return;
    const rawPlans = masterMenu.plans;
    if (!rawPlans || rawPlans.length === 0) return;

    const masterState = extractMasterPlansSyncState(rawPlans, scheduleDates, selectedDay);
    if (!masterState || masterState.combined.length === 0) return;

    const sigKey = `${MASTER_SASARAN_SIG_STORAGE_KEY}_${activeDateKey}`;
    const prevSig =
      readScopedWorkspaceStorage(sigKey, userUid) ||
      readScopedWorkspaceStorage(MASTER_SASARAN_SIG_STORAGE_KEY, userUid);
    if (prevSig === masterState.signature) return;

    writeScopedWorkspaceStorage(sigKey, masterState.signature, userUid);

    const currentGroups = getGroupsForDayAndTabGroup(selectedDay, activeGroupKey);
    const reconciled = reconcileGroupsWithMasterSasaranIds(currentGroups, masterState);

    const isSameGroups =
      reconciled.length === currentGroups.length &&
      reconciled.every(
        (g, idx) =>
          g.id === currentGroups[idx].id &&
          g.title === currentGroups[idx].title &&
          g.porsi === currentGroups[idx].porsi &&
          g.sasaranIds.length === currentGroups[idx].sasaranIds.length &&
          g.sasaranIds.every((id, j) => id === currentGroups[idx].sasaranIds[j])
      );

    if (!isSameGroups) {
      setDraftCategoryGroupsByGroup((prev) => ({
        ...prev,
        [activeGroupKey]: reconciled,
      }));
      setAppliedConfig((prev) => ({
        ...prev,
        confirmed: true,
        layoutMode: "per_kategori",
        scope: "all",
        categoryGroupsByGroupByDate: {
          ...(prev.categoryGroupsByGroupByDate || {}),
          [activeDateKey]: {
            ...(prev.categoryGroupsByGroupByDate?.[activeDateKey] || {}),
            [activeGroupKey]: reconciled,
          },
        },
      }));
    }
  }, [masterMenu.plans, masterMenu.lastSentAt, selectedDay, activeDateKey, isLocked]);

  // Sync Food Cost -> Master Menu for active date (or all unlocked dates when requested), never overwriting locked Master Menu dates
  const syncFoodCostCategoriesToMasterMenu = (
    nextGroups: FoodCostCategoryGroup[],
    options?: { applyAllUnlockedDays?: boolean }
  ) => {
    if (!onMasterMenuChange || isLocked) return;
    const basePlans = normalizedMasterMenu.plans || [];
    if (basePlans.length === 0) return;

    const selectedUnion = Array.from(new Set(nextGroups.flatMap((g) => g.sasaranIds)));
    const selectedSet = new Set(selectedUnion);
    const selectedStdIds = selectedUnion.filter((id) => !isAlergiSasaranId(id));
    const selectedAlgIds = selectedUnion.filter((id) => isAlergiSasaranId(id));

    const computeNextPlansForDay = (
      plansInput: MasterMenuPlan[],
      dayNum: number
    ): MasterMenuPlan[] => {
      if (isDateLockedInList(lockedMenuDateKeys, scheduleDates, dayNum)) {
        return plansInput;
      }

      let updatedPlans = plansInput.map((plan) => {
        const currentDayIds = getPlanSasaranIdsForDate(plan, scheduleDates, dayNum);
        const planIsAlergi =
          plan.dietType === "Alergi" || currentDayIds.some((id) => isAlergiSasaranId(id));

        if (isUntouchedDefaultAlergiPlan(plan, scheduleDates, dayNum) && selectedAlgIds.length === 0) {
          return plan;
        }

        const keptIds: string[] = [];
        currentDayIds.forEach((rawId) => {
          const canonical = planIsAlergi && !isAlergiSasaranId(rawId) ? `alergi_${rawId}` : rawId;
          if (selectedSet.has(canonical) && !keptIds.includes(canonical)) {
            keptIds.push(canonical);
          }
        });

        return setPlanSasaranIdsForDate(
          plan,
          scheduleDates,
          dayNum,
          keptIds,
          totalDays,
          lockedMenuDateKeys
        );
      });

      const assignedAfterPrune = new Set(
        updatedPlans.flatMap((p) => getPlanSasaranIdsForDate(p, scheduleDates, dayNum))
      );

      const missingStd = selectedStdIds.filter((id) => id !== "sampel" && !assignedAfterPrune.has(id));
      if (missingStd.length > 0) {
        missingStd.forEach((sId) => {
          let targetIdx = -1;
          if (MPASI_SASARAN_IDS.includes(sId)) {
            targetIdx = updatedPlans.findIndex(
              (p) => p.dietType === "MP-ASI" || p.id === "plan_mpasi"
            );
          } else if (TIGAB_SASARAN_IDS.includes(sId)) {
            targetIdx = updatedPlans.findIndex(
              (p) =>
                p.dietType !== "Alergi" &&
                (p.id === "plan_tigab_standar" ||
                  getPlanSasaranIdsForDate(p, scheduleDates, dayNum).some((pid) =>
                    TIGAB_SASARAN_IDS.includes(pid)
                  ))
            );
          }
          if (targetIdx < 0) {
            targetIdx = updatedPlans.findIndex(
              (p) => p.id === normalizedMasterMenu.activePlanId && p.dietType !== "Alergi"
            );
          }
          if (targetIdx < 0) {
            targetIdx = updatedPlans.findIndex((p) => p.dietType !== "Alergi");
          }
          if (targetIdx < 0) targetIdx = 0;

          if (updatedPlans[targetIdx]) {
            const curIds = getPlanSasaranIdsForDate(updatedPlans[targetIdx], scheduleDates, dayNum);
            updatedPlans[targetIdx] = setPlanSasaranIdsForDate(
              updatedPlans[targetIdx],
              scheduleDates,
              dayNum,
              Array.from(new Set([...curIds, sId])),
              totalDays,
              lockedMenuDateKeys
            );
          }
        });
      }

      const missingAlg = selectedAlgIds.filter(
        (id) => id !== "alergi_sampel" && !assignedAfterPrune.has(id)
      );
      if (missingAlg.length > 0) {
        let algPlanIdx = updatedPlans.findIndex((p) => p.dietType === "Alergi");
        if (algPlanIdx < 0) {
          algPlanIdx = updatedPlans.findIndex(
            (p) => p.id === normalizedMasterMenu.activePlanId
          );
        }
        if (algPlanIdx < 0) algPlanIdx = 0;
        if (updatedPlans[algPlanIdx]) {
          const curIds = getPlanSasaranIdsForDate(updatedPlans[algPlanIdx], scheduleDates, dayNum);
          updatedPlans[algPlanIdx] = setPlanSasaranIdsForDate(
            updatedPlans[algPlanIdx],
            scheduleDates,
            dayNum,
            Array.from(new Set([...curIds, ...missingAlg])),
            totalDays,
            lockedMenuDateKeys
          );
        }
      }

      return updatedPlans;
    };

    let nextPlans: MasterMenuPlan[] = basePlans.map((plan) => ({
      ...plan,
      sasaranIdsByDate: snapshotLockedPlanDates(plan, scheduleDates, totalDays, lockedMenuDateKeys),
    }));

    if (options?.applyAllUnlockedDays) {
      for (let d = 1; d <= totalDays; d++) {
        nextPlans = computeNextPlansForDay(nextPlans, d);
        const dk = getDateLockKey(fcEffectiveDates, d);
        const stateForDay = extractMasterPlansSyncState(nextPlans, scheduleDates, d);
        if (stateForDay) {
          writeScopedWorkspaceStorage(
            `${MASTER_SASARAN_SIG_STORAGE_KEY}_${dk}`,
            stateForDay.signature,
            userUid
          );
        }
      }
      // Update base template on plans while locked dates keep frozen snapshots in sasaranIdsByDate
      nextPlans = nextPlans.map((plan) => ({
        ...plan,
        sasaranIds: [...getPlanSasaranIdsForDate(plan, scheduleDates, selectedDay)],
      }));
    } else {
      nextPlans = computeNextPlansForDay(nextPlans, selectedDay);
      const nextSyncState = extractMasterPlansSyncState(nextPlans, scheduleDates, selectedDay);
      if (nextSyncState) {
        writeScopedWorkspaceStorage(
          `${MASTER_SASARAN_SIG_STORAGE_KEY}_${activeDateKey}`,
          nextSyncState.signature,
          userUid
        );
      }
    }

    const updatedMasterMenu = syncMasterMenuToLegacy({
      ...normalizedMasterMenu,
      plans: nextPlans,
    });
    onMasterMenuChange(updatedMasterMenu);
  };

  const rawDateStr = currentDayData.tanggal || scheduleDates[dayIndex] || "";
  const currentCalendarDate = rawDateStr
    ? formatScheduleIndonesianDate(rawDateStr)
    : `Hari Ke-${selectedDay}`;

  // Calculate results for the day (Gabung per Porsi mode)
  const results = calculateDay(
    currentDayData.porsiBesarBahan,
    currentDayData.porsiKecilBahan,
    pmBesar,
    pmKecil,
    currentDayData.bufferPct ?? 2.5,
    tkpiList,
    activeBumbuPct
  );

  // Per-Category calculation results
  const categoryCalcResultsMap = React.useMemo(() => {
    const map: Record<
      string,
      {
        pmCount: number;
        targetPrice: number;
        items: CalcIngredientResult[];
        totalBahanCost: number;
        bufferCost: number;
        bumbuCost: number;
        subtotalCost: number;
        costPerPorsi: number;
        calculatedCostPerPorsi: number;
        actualTotalCost: number;
      }
    > = {};
    resolvedCategoryEntries.forEach((entry) => {
      const entryPm = getEntryEffectivePmCount(entry);
      const entryTargetPrice = entry.porsi === "besar" ? activeTargetPriceBesar : activeTargetPriceKecil;
      const entryBuffer = entry.bufferPct !== undefined ? entry.bufferPct : (currentDayData.bufferPct ?? 2.5);
      const calc =
        entry.porsi === "besar"
          ? calculateDay(entry.bahanList || [], [], entryPm, 0, entryBuffer, tkpiList, activeBumbuPct)
          : calculateDay([], entry.bahanList || [], 0, entryPm, entryBuffer, tkpiList, activeBumbuPct);
      const items = entry.porsi === "besar" ? calc.porsiBesarItems : calc.porsiKecilItems;
      const totalBahanCost = entry.porsi === "besar" ? calc.totalBesarBahanCost : calc.totalKecilBahanCost;
      const bufferCost = entry.porsi === "besar" ? calc.bufferBesarCost : calc.bufferKecilCost;
      const bumbuCost = entry.porsi === "besar" ? calc.bumbuBesarCost : calc.bumbuKecilCost;
      const subtotalCost = entry.porsi === "besar" ? calc.subtotalBesarCost : calc.subtotalKecilCost;
      const costPerPorsi = entry.porsi === "besar" ? calc.costPerPorsiBesar : calc.costPerPorsiKecil;
      const calculatedCostPerPorsi =
        planningMode === "all_ingredients" ? (entryPm > 0 ? totalBahanCost / entryPm : 0) : costPerPorsi;
      const actualTotalCost = planningMode === "with_bumbu_10" ? subtotalCost : totalBahanCost;

      map[entry.id] = {
        pmCount: entryPm,
        targetPrice: entryTargetPrice,
        items,
        totalBahanCost,
        bufferCost,
        bumbuCost,
        subtotalCost,
        costPerPorsi,
        calculatedCostPerPorsi,
        actualTotalCost,
      };
    });
    return map;
  }, [
    resolvedCategoryEntries,
    activeTargetPriceBesar,
    activeTargetPriceKecil,
    currentDayData.bufferPct,
    tkpiList,
    activeBumbuPct,
    planningMode,
    dayPMForLabels,
    selectedType,
  ]);

  // Custom tables RAB calculation
  const customTablesRABTotal = (activeCustomTables || []).reduce((acc, t) => {
    const pCount = Number(t.pmCount) || 0;
    const pPrice = Number(t.plafon) || (t.porsi === "besar" ? activeTargetPriceBesar : activeTargetPriceKecil);
    return acc + (pCount * pPrice);
  }, 0);

  const includeKecilInDashboard = isPerKategoriMode
    ? resolvedCategoryEntries.some((e) => e.porsi === "kecil")
    : !appliedConfig.confirmed || showKecilTable;
  const includeBesarInDashboard = isPerKategoriMode
    ? resolvedCategoryEntries.some((e) => e.porsi === "besar")
    : !appliedConfig.confirmed || showBesarTable;

  const totalRAB =
    (includeKecilInDashboard ? rabPorsiKecil : 0) +
    (includeBesarInDashboard ? rabPorsiBesar : 0) +
    customTablesRABTotal;

  // Realisasi Belanja (Actual) calculation
  const porsiKecilActualCost = isPerKategoriMode
    ? resolvedCategoryEntries
        .filter((e) => e.porsi === "kecil")
        .reduce((s, e) => s + (categoryCalcResultsMap[e.id]?.actualTotalCost || 0), 0)
    : planningMode === "with_bumbu_10"
      ? results.subtotalKecilCost
      : results.totalKecilBahanCost;

  const porsiBesarActualCost = isPerKategoriMode
    ? resolvedCategoryEntries
        .filter((e) => e.porsi === "besar")
        .reduce((s, e) => s + (categoryCalcResultsMap[e.id]?.actualTotalCost || 0), 0)
    : planningMode === "with_bumbu_10"
      ? results.subtotalBesarCost
      : results.totalBesarBahanCost;

  const porsiKecilPerPorsi = pmKecil > 0 ? Math.round(porsiKecilActualCost / pmKecil) : 0;
  const porsiBesarPerPorsi = pmBesar > 0 ? Math.round(porsiBesarActualCost / pmBesar) : 0;

  const bumbuKecilNominal = isPerKategoriMode
    ? resolvedCategoryEntries
        .filter((e) => e.porsi === "kecil")
        .reduce((s, e) => s + (categoryCalcResultsMap[e.id]?.bumbuCost || 0), 0)
    : results.bumbuKecilCost || 0;
  const bumbuBesarNominal = isPerKategoriMode
    ? resolvedCategoryEntries
        .filter((e) => e.porsi === "besar")
        .reduce((s, e) => s + (categoryCalcResultsMap[e.id]?.bumbuCost || 0), 0)
    : results.bumbuBesarCost || 0;

  // Custom tables actual cost & bumbu nominal
  let customTablesBumbuTotal = 0;
  const customTablesActualTotal = (activeCustomTables || []).reduce((acc, t) => {
    const calcCustom = t.porsi === "besar"
      ? calculateDay(t.bahanList || [], [], Number(t.pmCount) || 0, 0, t.bufferPct ?? 2.5, tkpiList, activeBumbuPct)
      : calculateDay([], t.bahanList || [], 0, Number(t.pmCount) || 0, t.bufferPct ?? 2.5, tkpiList, activeBumbuPct);
    
    const bumbuCustom = t.porsi === "besar" ? calcCustom.bumbuBesarCost : calcCustom.bumbuKecilCost;
    customTablesBumbuTotal += bumbuCustom;

    if (t.porsi === "besar") {
      return acc + (planningMode === "with_bumbu_10" ? calcCustom.subtotalBesarCost : calcCustom.totalBesarBahanCost);
    } else {
      return acc + (planningMode === "with_bumbu_10" ? calcCustom.subtotalKecilCost : calcCustom.totalKecilBahanCost);
    }
  }, 0);

  const totalBumbu10Nominal =
    (includeKecilInDashboard ? bumbuKecilNominal : 0) +
    (includeBesarInDashboard ? bumbuBesarNominal : 0) +
    customTablesBumbuTotal;

  const totalActualCost =
    (includeKecilInDashboard ? porsiKecilActualCost : 0) +
    (includeBesarInDashboard ? porsiBesarActualCost : 0) +
    customTablesActualTotal;
  const sisaEfisiensiAnggaran = totalRAB - totalActualCost;

  const updateDayData = (updatedDay: FoodCostDay) => {
    const targetDayLocked = isDateLockedInList(lockedDateKeys, fcEffectiveDates, updatedDay.hariKe);
    if (!guardUnlocked() || targetDayLocked) return;
    if (updatedDay.tanggal && updatedDay.tanggal.trim()) {
      const dateCheck = validateDateAgainstActivePeriod(
        updatedDay.tanggal,
        scheduleDates,
        effectiveScheduleConfig,
        { fieldLabel: "Tanggal Hari Ini (Food Cost)" }
      );
      if (!dateCheck.valid) {
        const msg =
          dateCheck.error ||
          `Tanggal berada di luar periode perencanaan aktif (${activePeriodBounds.periodLabel}).`;
        setFcDateError(msg);
        setFcNotice({ type: "warning", text: msg });
        return;
      }
    }
    const schedTargetDate = scheduleDates[updatedDay.hariKe - 1] || "";
    const resolvedTanggal =
      (isIsoDateString(schedTargetDate) ? schedTargetDate : "") ||
      (isIsoDateString(updatedDay.tanggal) ? updatedDay.tanggal : "");
    const dayToSave: FoodCostDay = {
      ...updatedDay,
      ...(resolvedTanggal ? { tanggal: resolvedTanggal } : {}),
    };
    let foundMatch = false;
    const updatedDays = foodCostDays.map((d) => {
      const sameDate =
        !isIsoDateString(d.tanggal) || !resolvedTanggal || d.tanggal === resolvedTanggal;
      if (d.hariKe === dayToSave.hariKe && d.jenisMenu === dayToSave.jenisMenu && sameDate) {
        foundMatch = true;
        return dayToSave;
      }
      return d;
    });

    if (!foundMatch) {
      updatedDays.push(dayToSave);
    }
    onFoodCostDaysChange(updatedDays);
  };

  // Category Entry CRUD helpers (for "per_kategori" & selective merged categories)
  const commitCategoryEntries = (nextVisibleEntries: FoodCostCategoryEntry[], extraDayPatch?: Partial<FoodCostDay>) => {
    if (!guardUnlocked()) return;
    const visibleMap = new Map(nextVisibleEntries.map((e) => [e.id, e]));
    const existingList = currentDayData.categoryEntries || [];
    const mergedList: FoodCostCategoryEntry[] = [];

    activeCategoryGroupsRaw.forEach((g) => {
      if (visibleMap.has(g.id)) {
        mergedList.push(visibleMap.get(g.id)!);
      } else {
        const prevHidden = existingList.find((e) => e.id === g.id);
        if (prevHidden) mergedList.push(prevHidden);
      }
    });

    // Also include any custom entry in nextVisibleEntries not already in activeCategoryGroupsRaw
    nextVisibleEntries.forEach((e) => {
      if (!mergedList.some((m) => m.id === e.id)) {
        mergedList.push(e);
      }
    });

    // Preserve any existing legacy/orphaned category entries with user data so nothing is ever lost across updates
    existingList.forEach((prev) => {
      const hasData =
        (prev.bahanList?.length || 0) > 0 ||
        Boolean(prev.customMenuName && prev.customMenuName.trim()) ||
        prev.customPmCount !== undefined;
      if (hasData && !mergedList.some((m) => m.id === prev.id)) {
        mergedList.push(prev);
      }
    });

    updateDayData({
      ...currentDayData,
      ...extraDayPatch,
      activeMode: "kategori",
      categoryEntries: mergedList,
    });
  };

  const updateCategoryEntry = (entryId: string, updater: (entry: FoodCostCategoryEntry) => FoodCostCategoryEntry) => {
    const nextVisible = resolvedCategoryEntries.map((e) => (e.id === entryId ? updater(e) : e));
    commitCategoryEntries(nextVisible);
  };

  const addIngredientToCategoryEntry = (entryId: string) => {
    const newBahan: BahanMakananInput = {
      id: `cat_${entryId}_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
      tkpiId: "",
      beratBB: 0,
      urt: "",
      hargaSatuan: 0,
    };
    updateCategoryEntry(entryId, (e) => ({
      ...e,
      bahanList: [...(e.bahanList || []), newBahan],
    }));
  };

  const removeIngredientFromCategoryEntry = (entryId: string, rowId: string, index: number) => {
    updateCategoryEntry(entryId, (e) => ({
      ...e,
      bahanList: (e.bahanList || []).filter((b, idx) => {
        if (rowId && b.id && b.id === rowId) return false;
        if (idx === index) return false;
        return true;
      }),
    }));
  };

  const editIngredientInCategoryEntry = (
    entryId: string,
    rowIndex: number,
    field: keyof BahanMakananInput,
    value: any
  ) => {
    updateCategoryEntry(entryId, (e) => {
      const nextList = [...(e.bahanList || [])];
      if (!nextList[rowIndex]) return e;
      nextList[rowIndex] = { ...nextList[rowIndex], [field]: value };
      return { ...e, bahanList: nextList };
    });
  };

  const editIngredientInCategoryEntryBatch = (
    entryId: string,
    rowIndex: number,
    updates: Partial<BahanMakananInput>
  ) => {
    updateCategoryEntry(entryId, (e) => {
      const nextList = [...(e.bahanList || [])];
      if (!nextList[rowIndex]) return e;
      nextList[rowIndex] = { ...nextList[rowIndex], ...updates };
      return { ...e, bahanList: nextList };
    });
  };

  const getCategoryEntryAkgTarget = (entry: FoodCostCategoryEntry, key: string): number => {
    const type = entry.akgType || getDefaultAkgTypeForGroup(entry.sasaranIds, entry.porsi);
    const mode = entry.nutrientModes?.[key] || entry.akgMode || "auto";

    if (key === "serat") {
      return mode === "custom" || type === "custom" ? entry.customAkgValues?.serat || 0 : 0;
    }

    if (type === "custom" || mode === "custom") {
      if (entry.customAkgValues && entry.customAkgValues[key] !== undefined) {
        return entry.customAkgValues[key];
      }
      return (entry.porsi === "besar" ? customBesar[key] : customKecil[key]) ?? 0;
    }

    const coreKey = key as AkgCoreNutrientKey;
    const items = categoryCalcResultsMap[entry.id]?.items || [];
    const actual = items.reduce((acc, b) => acc + (Number((b as any)[coreKey]) || 0), 0);
    return resolveAutoAkgValue(`cat_${entry.id}`, type, coreKey, actual);
  };

  const handleCategoryEntryAkgValChange = (entry: FoodCostCategoryEntry, key: string, rawVal: number) => {
    const val = isNaN(rawVal) || rawVal < 0 ? 0 : rawVal;
    const nextCustom: Record<string, number> = { ...(entry.customAkgValues || {}), [key]: val };
    updateCategoryEntry(entry.id, (e) => ({
      ...e,
      nutrientModes: {
        ...(e.nutrientModes || {}),
        [key]: key === "serat" && val <= 0 ? "auto" : "custom",
      },
      customAkgValues: nextCustom,
    }));
  };

  const updateCategoryEntryNutrientMode = (entryId: string, key: string, mode: string) => {
    updateCategoryEntry(entryId, (e) => ({
      ...e,
      nutrientModes: {
        energi: e.nutrientModes?.energi || e.akgMode || "auto",
        protein: e.nutrientModes?.protein || e.akgMode || "auto",
        lemak: e.nutrientModes?.lemak || e.akgMode || "auto",
        kh: e.nutrientModes?.kh || e.akgMode || "auto",
        serat: e.nutrientModes?.serat || e.akgMode || "auto",
        [key]: mode,
      },
    }));
  };

  const getCustomTableSums = (table: any) => {
    const calc =
      table.porsi === "besar"
        ? calculateDay(table.bahanList || [], [], table.pmCount || 0, 0, table.bufferPct ?? 2.5, tkpiList, activeBumbuPct)
        : calculateDay([], table.bahanList || [], 0, table.pmCount || 0, table.bufferPct ?? 2.5, tkpiList, activeBumbuPct);
    const items = table.porsi === "besar" ? calc.porsiBesarItems : calc.porsiKecilItems;
    return {
      calc,
      items,
      energi: items.reduce((s, b) => s + b.energi, 0),
      protein: items.reduce((s, b) => s + b.protein, 0),
      lemak: items.reduce((s, b) => s + b.lemak, 0),
      kh: items.reduce((s, b) => s + b.kh, 0),
      serat: items.reduce((s, b) => s + b.serat, 0),
    };
  };

  const getCustomTableAkgTarget = (table: any, key: string): number => {
    const type = table.akgType || (table.porsi === "besar" ? "sd_besar" : "sd_kecil");
    const mode = table.nutrientModes?.[key] || table.akgMode || "auto";
    const fallbackMap = table.porsi === "besar" ? customBesar : customKecil;

    if (key === "serat") {
      return mode === "custom" || type === "custom"
        ? table.customAkgValues?.serat ?? fallbackMap.serat ?? 0
        : 0;
    }

    if (type === "custom" || mode === "custom") {
      if (table.customAkgValues && table.customAkgValues[key] !== undefined) {
        return table.customAkgValues[key];
      }
      return fallbackMap[key] || 0;
    }

    const coreKey = key as AkgCoreNutrientKey;
    const sums = getCustomTableSums(table);
    return resolveAutoAkgValue(`custom_${table.id}`, type, coreKey, sums[coreKey]);
  };

  // Sync Auto-Random 90%-110% AKG cache whenever active tables' sums or AKG type change
  React.useEffect(() => {
    if (isLocked) return;
    const checks: Array<{
      tableKey: string;
      akgType: string;
      sums: { energi: number; protein: number; lemak: number; kh: number };
    }> = [];

    if (isPerKategoriMode) {
      resolvedCategoryEntries.forEach((entry) => {
        const type = entry.akgType || getDefaultAkgTypeForGroup(entry.sasaranIds, entry.porsi);
        const items = categoryCalcResultsMap[entry.id]?.items || [];
        checks.push({
          tableKey: `cat_${entry.id}`,
          akgType: type,
          sums: {
            energi: items.reduce((s, b) => s + b.energi, 0),
            protein: items.reduce((s, b) => s + b.protein, 0),
            lemak: items.reduce((s, b) => s + b.lemak, 0),
            kh: items.reduce((s, b) => s + b.kh, 0),
          },
        });
      });
    } else {
      checks.push({
        tableKey: "porsi_besar",
        akgType: besarAkgType,
        sums: {
          energi: results.porsiBesarItems.reduce((s, b) => s + b.energi, 0),
          protein: results.porsiBesarItems.reduce((s, b) => s + b.protein, 0),
          lemak: results.porsiBesarItems.reduce((s, b) => s + b.lemak, 0),
          kh: results.porsiBesarItems.reduce((s, b) => s + b.kh, 0),
        },
      });
      checks.push({
        tableKey: "porsi_kecil",
        akgType: kecilAkgType,
        sums: {
          energi: results.porsiKecilItems.reduce((s, b) => s + b.energi, 0),
          protein: results.porsiKecilItems.reduce((s, b) => s + b.protein, 0),
          lemak: results.porsiKecilItems.reduce((s, b) => s + b.lemak, 0),
          kh: results.porsiKecilItems.reduce((s, b) => s + b.kh, 0),
        },
      });
    }

    (activeCustomTables || []).forEach((table) => {
      const type = table.akgType || (table.porsi === "besar" ? "sd_besar" : "sd_kecil");
      const sums = getCustomTableSums(table);
      checks.push({
        tableKey: `custom_${table.id}`,
        akgType: type,
        sums: {
          energi: sums.energi,
          protein: sums.protein,
          lemak: sums.lemak,
          kh: sums.kh,
        },
      });
    });

    const coreKeys: AkgCoreNutrientKey[] = ["energi", "protein", "lemak", "kh"];
    const updates: Record<string, AutoAkgSet> = {};
    let hasChanges = false;

    checks.forEach(({ tableKey, akgType, sums }) => {
      const config = resolveAkgConfig(akgType);
      if (!config) return;
      const cacheKey = `${tableKey}:${config.id}`;
      const existingSet = autoAkgCache[cacheKey];
      const nextSet: AutoAkgSet = {
        energi: existingSet?.energi ?? 0,
        protein: existingSet?.protein ?? 0,
        lemak: existingSet?.lemak ?? 0,
        kh: existingSet?.kh ?? 0,
      };
      let dirty = false;
      coreKeys.forEach((k) => {
        const { min, max, decimals } = getNutrientBounds(config, k);
        if (!isAkgValueOptimalForActual(existingSet?.[k], sums[k], min, max)) {
          nextSet[k] = pickOptimalRandomAkgValue(sums[k], min, max, decimals, Math.random);
          dirty = true;
        }
      });
      if (dirty) {
        updates[cacheKey] = nextSet;
        hasChanges = true;
      }
    });

    if (hasChanges) {
      setAutoAkgCache((prev) => ({ ...prev, ...updates }));
    }
  }, [
    isLocked,
    isPerKategoriMode,
    resolvedCategoryEntries,
    categoryCalcResultsMap,
    besarAkgType,
    kecilAkgType,
    results.porsiBesarItems,
    results.porsiKecilItems,
    activeCustomTables,
    autoAkgCache,
  ]);

  // Copy & Paste Food Cost workflow (copy all ingredients & descriptions, paste to next Food Cost and edit BB quickly)
  const focusAndHighlightBb = (targetKey: string, sourceLabel: string, count: number) => {
    setPastedHighlightMap((prev) => ({
      ...prev,
      [targetKey]: { from: sourceLabel, count },
    }));
    setTimeout(() => {
      const el = document.getElementById(`fc-input-bb-${targetKey}-0`) as HTMLInputElement | null;
      if (el) {
        el.focus();
        el.select();
      }
    }, 90);
  };

  const handleCopyFoodCost = (
    sourceLabel: string,
    sourcePorsi: "besar" | "kecil",
    bahanList: BahanMakananInput[],
    bufferPct?: number
  ) => {
    if (!bahanList || bahanList.length === 0) {
      setFcNotice({
        type: "warning",
        text: `Isian "${sourceLabel}" masih kosong, belum ada bahan yang bisa disalin.`,
      });
      return;
    }
    const payload: CopiedFoodCostPayload = {
      sourceLabel,
      sourcePorsi,
      copiedAt: new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }),
      bufferPct: bufferPct !== undefined ? bufferPct : (currentDayData.bufferPct ?? 2.5),
      bahanList: cloneBahanListFresh(bahanList, "clip"),
    };
    setCopiedFoodCost(payload);
    setFcNotice({
      type: "success",
      text: `Berhasil menyalin ${payload.bahanList.length} bahan & uraian dari "${sourceLabel}". Silakan klik "Tempel Isian" pada kategori/hari berikutnya lalu ubah kolom BERAT (BB).`,
    });
  };

  const executePastePayload = (
    targetType: "category" | "porsi" | "custom",
    targetId: string,
    targetLabel: string,
    payload: CopiedFoodCostPayload,
    mode: "replace" | "append"
  ) => {
    const cloned = cloneBahanListFresh(payload.bahanList, `p_${targetId}`);
    const highlightKey =
      targetType === "category"
        ? `cat_${targetId}`
        : targetType === "custom"
          ? `custom_${targetId}`
          : targetId;

    if (targetType === "category") {
      updateCategoryEntry(targetId, (e) => ({
        ...e,
        bahanList: mode === "append" ? [...(e.bahanList || []), ...cloned] : cloned,
        bufferPct: mode === "replace" ? payload.bufferPct : e.bufferPct,
      }));
    } else if (targetType === "porsi") {
      const listKey = targetId === "besar" ? "porsiBesarBahan" : "porsiKecilBahan";
      const existing = currentDayData[listKey] || [];
      updateDayData({
        ...currentDayData,
        activeMode: "porsi",
        [listKey]: mode === "append" ? [...existing, ...cloned] : cloned,
      });
    } else if (targetType === "custom") {
      setCustomTables((prev) =>
        prev.map((t) => {
          if (t.id !== targetId) return t;
          return {
            ...t,
            ...(isIsoDateString(activeDateKey) ? { tanggal: activeDateKey } : {}),
            hariKe: t.hariKe ?? selectedDay,
            bahanList: mode === "append" ? [...(t.bahanList || []), ...cloned] : cloned,
            bufferPct: mode === "replace" ? payload.bufferPct : t.bufferPct,
          };
        })
      );
    }

    focusAndHighlightBb(highlightKey, payload.sourceLabel, cloned.length);
    setFcNotice({
      type: "success",
      text: `Isian "${payload.sourceLabel}" (${cloned.length} bahan) ditempel ke "${targetLabel}". Silakan langsung ubah kolom BERAT (BB) dan tekan Enter untuk lanjut ke baris berikutnya.`,
    });
  };

  const handlePasteToTarget = (
    targetType: "category" | "porsi" | "custom",
    targetId: string,
    targetLabel: string,
    existingCount: number,
    explicitPayload?: CopiedFoodCostPayload
  ) => {
    if (!guardUnlocked()) return;
    const payload = explicitPayload || copiedFoodCost;
    if (!payload || !payload.bahanList || payload.bahanList.length === 0) {
      setFcNotice({
        type: "warning",
        text: 'Belum ada data Food Cost yang disalin. Klik tombol "Salin Semua Isian" pada salah satu Food Cost terlebih dahulu.',
      });
      return;
    }

    if (existingCount === 0) {
      executePastePayload(targetType, targetId, targetLabel, payload, "replace");
      return;
    }

    const highlightKey =
      targetType === "category"
        ? `cat_${targetId}`
        : targetType === "custom"
          ? `custom_${targetId}`
          : targetId;

    setPasteConfirmModal({
      isOpen: true,
      targetKey: highlightKey,
      targetLabel,
      existingCount,
      onReplace: () => {
        executePastePayload(targetType, targetId, targetLabel, payload, "replace");
        setPasteConfirmModal(null);
      },
      onAppend: () => {
        executePastePayload(targetType, targetId, targetLabel, payload, "append");
        setPasteConfirmModal(null);
      },
    });
  };

  const handlePasteToAllEmptyCategoryEntries = () => {
    if (!guardUnlocked()) return;
    if (!copiedFoodCost || copiedFoodCost.bahanList.length === 0) return;
    const emptyTargets = resolvedCategoryEntries.filter((e) => (e.bahanList || []).length === 0);
    if (emptyTargets.length === 0) {
      setFcNotice({
        type: "info",
        text: "Semua tabel kategori yang tampil sudah memiliki isi bahan baku.",
      });
      return;
    }

    const nextEntries = resolvedCategoryEntries.map((e) => {
      if ((e.bahanList || []).length > 0) return e;
      return {
        ...e,
        bahanList: cloneBahanListFresh(copiedFoodCost.bahanList, `bulk_${e.id}`),
        bufferPct: copiedFoodCost.bufferPct,
      };
    });
    commitCategoryEntries(nextEntries);

    const newHighlights: Record<string, { from: string; count: number }> = { ...pastedHighlightMap };
    emptyTargets.forEach((e) => {
      newHighlights[`cat_${e.id}`] = {
        from: copiedFoodCost.sourceLabel,
        count: copiedFoodCost.bahanList.length,
      };
    });
    setPastedHighlightMap(newHighlights);

    setFcNotice({
      type: "success",
      text: `Berhasil menempel isian "${copiedFoodCost.sourceLabel}" ke ${emptyTargets.length} tabel kategori kosong. Anda tinggal menyesuaikan BERAT (BB) di masing-masing kategori.`,
    });
  };

  // Quick-pull sources available right from dropdown on each table
  const copySourceOptions = React.useMemo(() => {
    const opts: { key: string; label: string; porsi: "besar" | "kecil"; bufferPct: number; bahanList: BahanMakananInput[] }[] = [];
    if (isPerKategoriMode) {
      resolvedCategoryEntries.forEach((e) => {
        if ((e.bahanList || []).length > 0) {
          opts.push({
            key: `cat:${e.id}`,
            label: `${e.title} (${e.bahanList.length} bahan)`,
            porsi: e.porsi,
            bufferPct: e.bufferPct ?? currentDayData.bufferPct ?? 2.5,
            bahanList: e.bahanList,
          });
        }
      });
    }
    if ((currentDayData.porsiBesarBahan || []).length > 0) {
      opts.push({
        key: "porsi:besar",
        label: `Porsi Besar Hari ${selectedDay} (${currentDayData.porsiBesarBahan.length} bahan)`,
        porsi: "besar",
        bufferPct: currentDayData.bufferPct ?? 2.5,
        bahanList: currentDayData.porsiBesarBahan,
      });
    }
    if ((currentDayData.porsiKecilBahan || []).length > 0) {
      opts.push({
        key: "porsi:kecil",
        label: `Porsi Kecil Hari ${selectedDay} (${currentDayData.porsiKecilBahan.length} bahan)`,
        porsi: "kecil",
        bufferPct: currentDayData.bufferPct ?? 2.5,
        bahanList: currentDayData.porsiKecilBahan,
      });
    }
    // Also collect populated entries from other days in foodCostDays for current schedule
    foodCostDays.forEach((d) => {
      if (d.hariKe > totalDays) return;
      const targetDate = scheduleDates[d.hariKe - 1] || "";
      if (isIsoDateString(d.tanggal) && isIsoDateString(targetDate) && d.tanggal !== targetDate) {
        return;
      }
      if (d.hariKe === selectedDay && d.jenisMenu === activeDbType) return;
      const menuTag = d.namaMenu?.trim() ? ` (${d.namaMenu.trim()})` : "";
      (d.categoryEntries || []).forEach((ce) => {
        if ((ce.bahanList || []).length > 0) {
          opts.push({
            key: `day_${d.hariKe}_${d.jenisMenu}_cat_${ce.id}`,
            label: `H${d.hariKe}${menuTag} · ${ce.title} (${ce.bahanList.length} bahan)`,
            porsi: ce.porsi,
            bufferPct: ce.bufferPct ?? d.bufferPct ?? 2.5,
            bahanList: ce.bahanList,
          });
        }
      });
      if ((d.porsiBesarBahan || []).length > 0) {
        opts.push({
          key: `day_${d.hariKe}_${d.jenisMenu}_besar`,
          label: `H${d.hariKe}${menuTag} · Porsi Besar (${d.porsiBesarBahan.length} bahan)`,
          porsi: "besar",
          bufferPct: d.bufferPct ?? 2.5,
          bahanList: d.porsiBesarBahan,
        });
      }
      if ((d.porsiKecilBahan || []).length > 0) {
        opts.push({
          key: `day_${d.hariKe}_${d.jenisMenu}_kecil`,
          label: `H${d.hariKe}${menuTag} · Porsi Kecil (${d.porsiKecilBahan.length} bahan)`,
          porsi: "kecil",
          bufferPct: d.bufferPct ?? 2.5,
          bahanList: d.porsiKecilBahan,
        });
      }
    });
    return opts;
  }, [
    isPerKategoriMode,
    resolvedCategoryEntries,
    currentDayData,
    foodCostDays,
    selectedDay,
    activeDbType,
    totalDays,
    scheduleDates,
  ]);

  // Selective category grouping helpers (1 category each vs merge selected categories)
  const syncGroupsState = (nextGroups: FoodCostCategoryGroup[], nextMode?: "per_kategori" | "gabung_porsi") => {
    if (isLocked) return;
    setDraftCategoryGroupsByGroup((prev) => ({
      ...prev,
      [activeGroupKey]: nextGroups,
    }));
    setAppliedConfig((prev) => ({
      ...prev,
      confirmed: true,
      layoutMode: nextMode || prev.layoutMode,
      categoryGroupsByGroupByDate: {
        ...(prev.categoryGroupsByGroupByDate || {}),
        [activeDateKey]: {
          ...(prev.categoryGroupsByGroupByDate?.[activeDateKey] || {}),
          [activeGroupKey]: nextGroups,
        },
      },
    }));
  };

  const handleSwitchLayoutMode = (mode: "per_kategori" | "gabung_porsi") => {
    if (!guardUnlocked()) return;
    setDraftLayoutMode(mode);
    setMergeSelectedGroupIds([]);
    setAppliedConfig((prev) => ({
      ...prev,
      confirmed: true,
      layoutMode: mode,
    }));
    updateDayData({
      ...currentDayData,
      activeMode: mode === "per_kategori" ? "kategori" : "porsi",
    });
  };

  const toggleMergeSelection = (groupId: string) => {
    if (!guardUnlocked()) return;
    setMergeSelectedGroupIds((prev) =>
      prev.includes(groupId) ? prev.filter((id) => id !== groupId) : [...prev, groupId]
    );
  };

  const handleMergeSelectedDraftGroups = () => {
    if (!guardUnlocked()) return;
    const currentGroups = draftCategoryGroupsByGroup[activeGroupKey] || buildDefaultGroupsForTabGroup(activeGroupKey);
    const selectedSet = new Set(mergeSelectedGroupIds);
    const toMerge = currentGroups.filter((g) => selectedSet.has(g.id));
    if (toMerge.length < 2) {
      setFcNotice({
        type: "warning",
        text: "Centang minimal 2 kategori terlebih dahulu untuk disatukan menjadi 1 Food Cost.",
      });
      return;
    }

    const mergedSasaranIds: string[] = Array.from(
      new Set<string>(toMerge.flatMap((g) => g.sasaranIds))
    );
    const resolvedPorsi: "besar" | "kecil" =
      mergeCustomPorsi !== "auto"
        ? mergeCustomPorsi
        : toMerge.every((g) => g.porsi === "kecil")
          ? "kecil"
          : "besar";
    const resolvedTitle =
      mergeCustomTitle.trim() || toMerge.map((g) => g.title).join(" + ");
    const mergedId = `merged_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;

    const mergedGroup: FoodCostCategoryGroup = {
      id: mergedId,
      title: resolvedTitle,
      porsi: resolvedPorsi,
      sasaranIds: mergedSasaranIds,
    };

    const nextGroups: FoodCostCategoryGroup[] = [];
    let inserted = false;
    currentGroups.forEach((g) => {
      if (selectedSet.has(g.id)) {
        if (!inserted) {
          nextGroups.push(mergedGroup);
          inserted = true;
        }
      } else {
        nextGroups.push(g);
      }
    });

    // Preserve first populated source's ingredients into the newly created merged entry if available
    const existingEntries = currentDayData.categoryEntries || [];
    const firstSourceWithData = toMerge
      .map((g) => existingEntries.find((e) => e.id === g.id))
      .find((e) => e && (e.bahanList || []).length > 0);

    if (firstSourceWithData) {
      const mergedEntry: FoodCostCategoryEntry = {
        id: mergedId,
        title: resolvedTitle,
        porsi: resolvedPorsi,
        sasaranIds: mergedSasaranIds,
        bahanList: cloneBahanListFresh(firstSourceWithData.bahanList, "mrg"),
        bufferPct: firstSourceWithData.bufferPct ?? currentDayData.bufferPct ?? 2.5,
        akgType: getDefaultAkgTypeForGroup(mergedSasaranIds, resolvedPorsi),
        akgMode: firstSourceWithData.akgMode || "min",
        nutrientModes: firstSourceWithData.nutrientModes,
        kriteriaPm: resolvedTitle,
      };
      updateDayData({
        ...currentDayData,
        activeMode: "kategori",
        categoryEntries: [...existingEntries, mergedEntry],
      });
    }

    syncGroupsState(nextGroups, "per_kategori");
    setDraftLayoutMode("per_kategori");
    setMergeSelectedGroupIds([]);
    setMergeCustomTitle("");
    setMergeCustomPorsi("auto");
    setFcNotice({
      type: "success",
      text: `Berhasil menyatukan ${toMerge.length} kategori menjadi 1 Food Cost: "${resolvedTitle}".`,
    });
  };

  const handleSplitMergedGroup = (groupId: string) => {
    if (!guardUnlocked()) return;
    const currentGroups = draftCategoryGroupsByGroup[activeGroupKey] || buildDefaultGroupsForTabGroup(activeGroupKey);
    const target = currentGroups.find((g) => g.id === groupId);
    if (!target || target.sasaranIds.length <= 1) return;

    const splitItems: FoodCostCategoryGroup[] = target.sasaranIds.map((sId) => ({
      id: `cat_${sId}`,
      title: getSasaranLabel(sId),
      porsi: resolveDefaultPorsiForSasaran(sId),
      sasaranIds: [sId],
    }));

    const nextGroups: FoodCostCategoryGroup[] = [];
    const seenIds = new Set<string>();
    currentGroups.forEach((g) => {
      if (g.id === groupId) {
        splitItems.forEach((si) => {
          if (!seenIds.has(si.id)) {
            seenIds.add(si.id);
            nextGroups.push(si);
          }
        });
      } else if (!seenIds.has(g.id)) {
        seenIds.add(g.id);
        nextGroups.push(g);
      }
    });

    syncGroupsState(nextGroups, "per_kategori");
    setMergeSelectedGroupIds((prev) => prev.filter((id) => id !== groupId));
    setFcNotice({
      type: "info",
      text: `Grup "${target.title}" dipisahkan kembali menjadi ${splitItems.length} kategori Food Cost masing-masing.`,
    });
  };

  const handleRemoveGroupFromActive = (groupId: string) => {
    if (!guardUnlocked()) return;
    const currentGroups = draftCategoryGroupsByGroup[activeGroupKey] || buildDefaultGroupsForTabGroup(activeGroupKey);
    if (currentGroups.length <= 1) {
      setFcNotice({
        type: "warning",
        text: "Minimal harus ada 1 kategori Food Cost yang aktif.",
      });
      return;
    }
    const nextGroups = currentGroups.filter((g) => g.id !== groupId);
    syncGroupsState(nextGroups, "per_kategori");
    syncFoodCostCategoriesToMasterMenu(nextGroups);
    setMergeSelectedGroupIds((prev) => prev.filter((id) => id !== groupId));
  };

  const handleAddSingleCategoryToActive = (sId: string) => {
    if (!guardUnlocked()) return;
    const currentGroups = draftCategoryGroupsByGroup[activeGroupKey] || buildDefaultGroupsForTabGroup(activeGroupKey);
    if (currentGroups.some((g) => g.sasaranIds.includes(sId))) return;
    const newGroup: FoodCostCategoryGroup = {
      id: `cat_${sId}`,
      title: getSasaranLabel(sId),
      porsi: resolveDefaultPorsiForSasaran(sId),
      sasaranIds: [sId],
    };
    const nextGroups = [...currentGroups, newGroup];
    syncGroupsState(nextGroups, "per_kategori");
    syncFoodCostCategoriesToMasterMenu(nextGroups);
  };

  const handleResetToSingleCategories = (allWithAlergi = false) => {
    if (!guardUnlocked()) return;
    if (availableCategoriesForDay.length === 0) {
      setFcNotice({
        type: "warning",
        text: `Belum ada kategori dengan jumlah PM > 0 pada Tabel 2 Penerima Manfaat untuk Hari Ke-${selectedDay}.`,
      });
      return;
    }
    const allInputtedSingles: FoodCostCategoryGroup[] = availableCategoriesForDay.map((s) => ({
      id: `cat_${s.id}`,
      title: getSasaranLabel(s.id),
      porsi: resolveDefaultPorsiForSasaran(s.id),
      sasaranIds: [s.id],
    }));
    const filteredDefault = filterGroupsToInputtedPM(buildDefaultGroupsForTabGroup(activeGroupKey));
    const nextGroups = allWithAlergi
      ? allInputtedSingles
      : filteredDefault.length > 0
        ? filteredDefault
        : allInputtedSingles;
    syncGroupsState(nextGroups, "per_kategori");
    syncFoodCostCategoriesToMasterMenu(nextGroups);
    setDraftLayoutMode("per_kategori");
    setMergeSelectedGroupIds([]);
    setFcNotice({
      type: "info",
      text: allWithAlergi
        ? `Menampilkan seluruh ${nextGroups.length} kategori yang terinput di Tabel 2 (Standar & Diet Alergi, masing-masing 1 Food Cost) dan menyinkronkan ke Master Menu.`
        : `Menampilkan ${nextGroups.length} kategori aktif sesuai Tabel 2 Penerima Manfaat.`,
    });
  };

  const handleAddAllAlergiCategories = () => {
    if (!guardUnlocked()) return;
    const rawCurrentGroups =
      draftCategoryGroupsByGroup[activeGroupKey] || buildDefaultGroupsForTabGroup(activeGroupKey);
    const currentGroups = filterGroupsToInputtedPM(rawCurrentGroups);
    const existingAssigned = new Set(currentGroups.flatMap((g) => g.sasaranIds));
    const missingAlergi = availableCategoriesForDay.filter(
      (a) => !!a.isAlergi && !existingAssigned.has(a.id)
    );
    if (missingAlergi.length === 0) {
      const hasAnyAlergiInPm = availableCategoriesForDay.some((a) => !!a.isAlergi);
      setFcNotice({
        type: "info",
        text: hasAnyAlergiInPm
          ? "Semua Kategori Alergi yang terinput (PM > 0) di Tabel 2 sudah ada di panel Food Cost."
          : `Belum ada Kategori Diet Alergi dengan jumlah PM > 0 pada Tabel 2 Penerima Manfaat Hari Ke-${selectedDay}.`,
      });
      return;
    }

    const newAlergiGroups: FoodCostCategoryGroup[] = missingAlergi.map((a) => ({
      id: `cat_${a.id}`,
      title: getSasaranLabel(a.id),
      porsi: resolveDefaultPorsiForSasaran(a.id),
      sasaranIds: [a.id],
    }));
    const nextGroups = [...currentGroups, ...newAlergiGroups];
    syncGroupsState(nextGroups, "per_kategori");
    syncFoodCostCategoriesToMasterMenu(nextGroups);
    setFcNotice({
      type: "success",
      text: `Berhasil menambahkan ${newAlergiGroups.length} Kategori Alergi dari Tabel 2 ke panel Food Cost & Master Menu.`,
    });
  };

  const handleKeepOnlyPmPositiveCategories = () => {
    if (!guardUnlocked()) return;
    const positiveGroups: FoodCostCategoryGroup[] = availableCategoriesForDay.map((s) => ({
      id: `cat_${s.id}`,
      title: getSasaranLabel(s.id),
      porsi: resolveDefaultPorsiForSasaran(s.id),
      sasaranIds: [s.id],
    }));
    if (positiveGroups.length === 0) {
      setFcNotice({
        type: "warning",
        text: `Belum ada kategori dengan jumlah PM > 0 pada Tabel 2 untuk Hari Ke-${selectedDay}. Silakan isi Penerima Manfaat terlebih dahulu.`,
      });
      return;
    }
    syncGroupsState(positiveGroups, "per_kategori");
    syncFoodCostCategoriesToMasterMenu(positiveGroups);
    setDraftLayoutMode("per_kategori");
    setMergeSelectedGroupIds([]);
    setFcNotice({
      type: "success",
      text: `Menampilkan ${positiveGroups.length} kategori (Standar & Diet Alergi) yang memiliki Penerima Manfaat (PM > 0) dan menyinkronkan ke Master Menu.`,
    });
  };

  const handleBufferChange = (val: number) => {
    if (!guardUnlocked()) return;
    if (isPerKategoriMode && (currentDayData.categoryEntries || []).length > 0) {
      const updatedEntries = resolvedCategoryEntries.map((e) => ({ ...e, bufferPct: val }));
      commitCategoryEntries(updatedEntries, { bufferPct: val });
      return;
    }
    updateDayData({ ...currentDayData, bufferPct: val });
  };

  const autoMatchFromMasterMenu = (options?: { silent?: boolean; onlyIfEmpty?: boolean; scope?: "kecil" | "besar" | "all" }) => {
    if (isLocked) {
      if (!options?.silent) guardUnlocked();
      return;
    }
    const menuItem = effectiveMenuItem;

    if (!menuItem || !composeMenuName(menuItem)) {
      if (!options?.silent) {
        setFcNotice({
          type: "warning",
          text: "Menu Master belum diisi untuk hari dan kategori ini. Silakan isi di tab Master Menu terlebih dahulu.",
        });
      }
      return;
    }

    const matchTkpi = (text: string, defaultId: string): string => {
      if (!text) return defaultId;
      const t = text.toLowerCase();
      
      const found = tkpiList.find(item => {
        const name = item.nama.toLowerCase();
        return name.includes(t) || t.includes(name);
      });
      if (found) return found.id;

      if (t.includes("beras") || t.includes("nasi") || t.includes("bubur")) return "beras_giling";
      if (t.includes("kentang")) return "kentang_segar";
      if (t.includes("singkong") || t.includes("ubi")) return "singkong_segar";
      
      if (t.includes("ayam")) return "daging_ayam_tanpa_kulit";
      if (t.includes("sapi") || t.includes("daging")) return "daging_sapi";
      if (t.includes("telur")) return "telur_ayam_ras";
      if (t.includes("ikan")) {
        if (t.includes("kembung")) return "ikan_kembung_segar";
        if (t.includes("mujair")) return "ikan_mujair_segar";
        if (t.includes("teri")) return "ikan_teri_kering";
        return "ikan_kembung_segar";
      }
      if (t.includes("udang")) return "udang_segar";
      
      if (t.includes("tempe")) return "tempe_kedelai";
      if (t.includes("tahu")) return "tahu_mentah";
      if (t.includes("kacang hijau")) return "kacang_hijau_kering";
      if (t.includes("kacang merah")) return "kacang_merah_segar";
      if (t.includes("kacang tanah")) return "kacang_tanah_kupas";
      
      if (t.includes("wortel")) return "wortel_segar";
      if (t.includes("bayam")) return "bayam_segar";
      if (t.includes("kangkung")) return "kangkung_segar";
      if (t.includes("labu siam")) return "labu_siam_segar";
      if (t.includes("labu kuning")) return "labu_kuning";
      if (t.includes("sawi")) return "sawi_segar";
      if (t.includes("kol") || t.includes("kubis")) return "kubis_kol_segar";
      if (t.includes("tomat")) return "tomat_masak_segar";
      
      if (t.includes("pisang")) {
        if (t.includes("ambon")) return "pisang_ambon";
        if (t.includes("raja")) return "pisang_raja";
        return "pisang_ambon";
      }
      if (t.includes("jeruk")) return "jeruk_manis";
      if (t.includes("pepaya")) return "pepaya_segar";
      if (t.includes("apel")) return "apel_segar";
      if (t.includes("semangka")) return "semangka";
      if (t.includes("susu")) return "susu_bubuk_fullcream";

      return defaultId;
    };

    const existingPriceMap = new Map<string, number>();
    const recordFcPrice = (r: BahanMakananInput) => {
      const p = Number(r.hargaSatuan) || 0;
      if (p <= 0) return;
      if (r.tkpiId && !existingPriceMap.has(r.tkpiId)) existingPriceMap.set(r.tkpiId, p);
      const nm = (r.nama || "").trim().toLowerCase();
      if (nm && !existingPriceMap.has(nm)) existingPriceMap.set(nm, p);
    };
    foodCostDays.forEach((d) => {
      (d.porsiBesarBahan || []).forEach(recordFcPrice);
      (d.porsiKecilBahan || []).forEach(recordFcPrice);
      (d.categoryEntries || []).forEach((ce) => (ce.bahanList || []).forEach(recordFcPrice));
    });
    (customTables || []).forEach((ct) => (ct.bahanList || []).forEach(recordFcPrice));

    const lookupFcPrice = (tkpiId: string, nama?: string, ownPrice?: number): number => {
      if (ownPrice && ownPrice > 0) return ownPrice;
      const nm = (nama || "").trim().toLowerCase();
      return existingPriceMap.get(tkpiId) || (nm ? existingPriceMap.get(nm) : undefined) || 0;
    };

    const pbBahan: BahanMakananInput[] = [];
    const pkBahan: BahanMakananInput[] = [];

    const explicitMenuBahan = (menuItem.bahanList || []).filter((b) => b.tkpiId);
    if (explicitMenuBahan.length > 0) {
      explicitMenuBahan.forEach((b, idx) => {
        const hargaDb = lookupFcPrice(b.tkpiId, b.namaBahan, Number(b.hargaSatuan) || 0);
        const rowBase = {
          tkpiId: b.tkpiId,
          nama: b.namaBahan || "",
          beratBB: Number(b.beratBB) || 0,
          urt: b.urt || "",
          hargaSatuan: hargaDb,
          bdd: b.bdd ?? 100,
          formula: b.formula || ("kg" as const),
        };
        pbBahan.push({ id: `fc_mm_pb_${idx}_${Date.now()}`, ...rowBase });
        pkBahan.push({ id: `fc_mm_pk_${idx}_${Date.now()}`, ...rowBase });
      });
    } else {
      const components = [
        { text: menuItem.karbohidrat, defaultTkpi: "beras_giling", defaultBeratPb: 80, defaultBeratPk: 50, defaultUrtPb: "", defaultUrtPk: "" },
        { text: menuItem.laukHewani, defaultTkpi: "daging_ayam_tanpa_kulit", defaultBeratPb: 65, defaultBeratPk: 40, defaultUrtPb: "", defaultUrtPk: "" },
        { text: menuItem.laukNabati, defaultTkpi: "tempe_kedelai", defaultBeratPb: 30, defaultBeratPk: 20, defaultUrtPb: "", defaultUrtPk: "" },
        { text: menuItem.sayur, defaultTkpi: "wortel_segar", defaultBeratPb: 40, defaultBeratPk: 25, defaultUrtPb: "", defaultUrtPk: "" },
        { text: menuItem.buah || menuItem.buahSusu, defaultTkpi: "pisang_ambon", defaultBeratPb: 100, defaultBeratPk: 80, defaultUrtPb: "", defaultUrtPk: "" },
        ...(menuItem.susu ? [{ text: menuItem.susu, defaultTkpi: "susu_bubuk_fullcream", defaultBeratPb: 25, defaultBeratPk: 20, defaultUrtPb: "", defaultUrtPk: "" }] : [])
      ];

      components.forEach((comp, idx) => {
        if (!comp.text || comp.text.trim() === "" || comp.text.toLowerCase().includes("tidak ada") || comp.text.toLowerCase() === "-") {
          return;
        }

        const tkpiId = matchTkpi(comp.text, comp.defaultTkpi);
        const hargaDb = lookupFcPrice(tkpiId, comp.text);

        pbBahan.push({
          id: `pb_auto_${idx}_${Date.now()}`,
          tkpiId,
          beratBB: comp.defaultBeratPb,
          urt: comp.defaultUrtPb,
          hargaSatuan: hargaDb
        });

        pkBahan.push({
          id: `pk_auto_${idx}_${Date.now()}`,
          tkpiId,
          beratBB: comp.defaultBeratPk,
          urt: comp.defaultUrtPk,
          hargaSatuan: hargaDb
        });
      });
    }

    if (pbBahan.length === 0) {
      if (!options?.silent) {
        setFcNotice({
          type: "warning",
          text: "Gagal mengidentifikasi bahan makanan yang valid dari Master Menu.",
        });
      }
      return;
    }

    const targetScope = options?.scope || "all";

    if (isPerKategoriMode) {
      const buildBahanForMenuItem = (
        menuItemToMap: MenuItem | undefined,
        porsi: "besar" | "kecil",
        prefix: string
      ): BahanMakananInput[] => {
        if (!menuItemToMap || !composeMenuName(menuItemToMap)) return [];
        const explicitRows = (menuItemToMap.bahanList || []).filter((b) => b.tkpiId);
        if (explicitRows.length > 0) {
          return explicitRows.map((b, idx) => ({
            id: `${prefix}_mm_${idx}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            tkpiId: b.tkpiId,
            nama: b.namaBahan || "",
            beratBB: Number(b.beratBB) || 0,
            urt: b.urt || "",
            hargaSatuan: lookupFcPrice(b.tkpiId, b.namaBahan, Number(b.hargaSatuan) || 0),
            bdd: b.bdd ?? 100,
            formula: b.formula || "kg",
          }));
        }
        const comps = [
          { text: menuItemToMap.karbohidrat, defaultTkpi: "beras_giling", defaultBeratPb: 80, defaultBeratPk: 50, defaultUrtPb: "", defaultUrtPk: "" },
          { text: menuItemToMap.laukHewani, defaultTkpi: "daging_ayam_tanpa_kulit", defaultBeratPb: 65, defaultBeratPk: 40, defaultUrtPb: "", defaultUrtPk: "" },
          { text: menuItemToMap.laukNabati, defaultTkpi: "tempe_kedelai", defaultBeratPb: 30, defaultBeratPk: 20, defaultUrtPb: "", defaultUrtPk: "" },
          { text: menuItemToMap.sayur, defaultTkpi: "wortel_segar", defaultBeratPb: 40, defaultBeratPk: 25, defaultUrtPb: "", defaultUrtPk: "" },
          { text: menuItemToMap.buah || menuItemToMap.buahSusu, defaultTkpi: "pisang_ambon", defaultBeratPb: 100, defaultBeratPk: 80, defaultUrtPb: "", defaultUrtPk: "" },
          ...(menuItemToMap.susu ? [{ text: menuItemToMap.susu, defaultTkpi: "susu_bubuk_fullcream", defaultBeratPb: 25, defaultBeratPk: 20, defaultUrtPb: "", defaultUrtPk: "" }] : [])
        ];
        const list: BahanMakananInput[] = [];
        comps.forEach((comp, idx) => {
          if (!comp.text || comp.text.trim() === "" || comp.text.toLowerCase().includes("tidak ada") || comp.text.toLowerCase() === "-") {
            return;
          }
          const tkpiId = matchTkpi(comp.text, comp.defaultTkpi);
          const hargaDb = lookupFcPrice(tkpiId, comp.text);
          list.push({
            id: `${prefix}_auto_${idx}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            tkpiId,
            beratBB: porsi === "besar" ? comp.defaultBeratPb : comp.defaultBeratPk,
            urt: porsi === "besar" ? comp.defaultUrtPb : comp.defaultUrtPk,
            hargaSatuan: hargaDb,
          });
        });
        return list;
      };

      let updatedCount = 0;
      const nextEntries = resolvedCategoryEntries.map((entry) => {
        if (targetScope !== "all" && entry.porsi !== targetScope) return entry;
        if (options?.onlyIfEmpty && (entry.bahanList || []).length > 0) return entry;
        const entryMenuItem = resolveCategoryMenuItem(entry) || menuItem;
        const mappedList = buildBahanForMenuItem(entryMenuItem, entry.porsi, `mm_${entry.id}`);
        if (mappedList.length === 0) return entry;
        updatedCount++;
        return {
          ...entry,
          bahanList: mappedList,
        };
      });
      if (updatedCount > 0) {
        commitCategoryEntries(nextEntries);
        if (!options?.silent) {
          setFcNotice({
            type: "success",
            text: `Berhasil memetakan komponen menu Master Menu ke ${updatedCount} tabel kategori Food Cost.`,
          });
        }
      }
      return;
    }

    const fillBesar =
      (targetScope === "all" || targetScope === "besar") &&
      (!options?.onlyIfEmpty || currentDayData.porsiBesarBahan.length === 0);
    const fillKecil =
      (targetScope === "all" || targetScope === "kecil") &&
      (!options?.onlyIfEmpty || currentDayData.porsiKecilBahan.length === 0);

    if (!fillBesar && !fillKecil) return;

    updateDayData({
      ...currentDayData,
      activeMode: "porsi",
      porsiBesarBahan: fillBesar ? pbBahan : currentDayData.porsiBesarBahan,
      porsiKecilBahan: fillKecil ? pkBahan : currentDayData.porsiKecilBahan,
    });

    if (!options?.silent) {
      setFcNotice({
        type: "success",
        text: `Berhasil menyalin & memetakan ${pbBahan.length} komponen menu "${namaMenuHariIni}" ke tabel Food Cost.`,
      });
    }
  };

  const handleOpenCategoryConfirmModal = () => {
    if (!guardUnlocked()) return;
    const currentGroups = filterGroupsToInputtedPM(
      draftCategoryGroupsByGroup[activeGroupKey] || buildDefaultGroupsForTabGroup(activeGroupKey)
    );
    if (currentGroups.length === 0) {
      setFcNotice({
        type: "warning",
        text: "Belum ada kategori penerima manfaat dengan jumlah PM > 0 di Tabel 2 untuk ditampilkan.",
      });
      return;
    }
    setFcNotice(null);
    setShowCategoryConfirmModal(true);
  };

  const handleConfirmApplyFoodCost = () => {
    if (!guardUnlocked()) return;
    const rawCurrentGroups =
      draftCategoryGroupsByGroup[activeGroupKey] || buildDefaultGroupsForTabGroup(activeGroupKey);
    const currentGroups = filterGroupsToInputtedPM(rawCurrentGroups);

    setAppliedConfig((prev) => ({
      ...prev,
      confirmed: true,
      layoutMode: "per_kategori",
      scope: "all",
      kecilIds: draftKecilIds,
      besarIds: draftBesarIds,
      categoryGroupsByGroupByDate: {
        ...(prev.categoryGroupsByGroupByDate || {}),
        [activeDateKey]: {
          ...(prev.categoryGroupsByGroupByDate?.[activeDateKey] || {}),
          ...draftCategoryGroupsByGroup,
        },
      },
    }));
    syncFoodCostCategoriesToMasterMenu(currentGroups);
    updateDayData({
      ...currentDayData,
      activeMode: "kategori",
    });
    setShowCategoryConfirmModal(false);
    setIsSelectorExpanded(false);

    if (autoFillOnConfirm && selectedGroup !== "custom") {
      autoMatchFromMasterMenu({ silent: true, onlyIfEmpty: true, scope: "all" });
    }

    setFcNotice({
      type: "success",
      text: `Konfirmasi berhasil! Menampilkan ${currentGroups.length} panel Food Cost dan menyinkronkan ke Master Menu.`,
    });

    setTimeout(() => {
      document.getElementById("fc-tables-container")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
  };

  const renderCategorySignBanner = (porsi: "besar" | "kecil", isPrint: boolean) => {
    const categories = porsi === "besar" ? selectedBesarCategories : selectedKecilCategories;
    const totalPm = porsi === "besar" ? pmBesar : pmKecil;
    const plafon = porsi === "besar" ? targetPriceBesar : targetPriceKecil;
    const isKecil = porsi === "kecil";

    if (isPrint) {
      return (
        <div
          className={`rounded-lg border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[10px] ${
            isKecil
              ? "bg-indigo-50/70 border-indigo-400 text-indigo-950"
              : "bg-cyan-50/70 border-cyan-500 text-cyan-950"
          }`}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-black uppercase tracking-wide px-1.5 py-0.5 rounded bg-white border border-black/20">
              TANDA KATEGORI: {isKecil ? "PORSI KECIL" : "PORSI BESAR"}
              {namaMenuHariIni ? ` (${namaMenuHariIni})` : ""}
            </span>
            <span className="font-bold">
              {categories.length > 0
                ? categories.map((c) => `${c.label} (${c.count} PM)`).join(" · ")
                : "Belum ada kategori sasaran terpilih"}
            </span>
          </div>
          <span className="font-mono font-black">
            Total: {totalPm} PM · Plafon {formatRupiah(plafon)}/porsi
          </span>
        </div>
      );
    }

    return (
      <div
        className={`rounded-xl border px-4 py-3 flex flex-col gap-2 ${
          isKecil
            ? "bg-indigo-50/80 border-indigo-200"
            : "bg-cyan-50/80 border-cyan-200"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider text-white shadow-xs ${
                isKecil ? "bg-indigo-600" : "bg-cyan-700"
              }`}
            >
              <Tag className="w-3 h-3" />
              Tanda Kategori Dipilih: {isKecil ? "Porsi Kecil" : "Porsi Besar"}
            </span>
            <span className="text-[11px] font-bold text-slate-700">
              Menu: <span className="text-slate-950 font-extrabold">{namaMenuHariIni || "-"}</span>
            </span>
          </div>
          <span
            className={`text-[11px] font-black font-mono px-2.5 py-1 rounded-lg bg-white border ${
              isKecil ? "text-indigo-800 border-indigo-200" : "text-cyan-800 border-cyan-200"
            }`}
          >
            {totalPm} PM · Plafon {formatRupiah(plafon)}/porsi
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-bold text-slate-500 uppercase mr-1">
            Sasaran ({categories.length}):
          </span>
          {categories.length > 0 ? (
            categories.map((c) => (
              <span
                key={c.id}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border bg-white ${
                  isKecil
                    ? "text-indigo-800 border-indigo-200"
                    : "text-cyan-800 border-cyan-200"
                }`}
              >
                <Check className="w-3 h-3 shrink-0" />
                {c.label}
                <span className="text-slate-400 font-mono">({c.count})</span>
              </span>
            ))
          ) : (
            <span className="text-[10px] font-bold text-rose-600">
              Belum ada kategori sasaran dipilih untuk porsi ini.
            </span>
          )}
        </div>
      </div>
    );
  };

  const addIngredientRow = (porsi: "besar" | "kecil") => {
    if (!guardUnlocked()) return;
    const newBahan: BahanMakananInput = {
      id: `${porsi}_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
      tkpiId: "",
      beratBB: 0,
      urt: "",
      hargaSatuan: 0
    };

    if (porsi === "besar") {
      updateDayData({
        ...currentDayData,
        porsiBesarBahan: [...currentDayData.porsiBesarBahan, newBahan]
      });
    } else {
      updateDayData({
        ...currentDayData,
        porsiKecilBahan: [...currentDayData.porsiKecilBahan, newBahan]
      });
    }
  };

  // Standar Resep Picker state (references recipes authored in Sandbox Gizi)
  const standarResepLibrary: StandarResep[] = React.useMemo(
    () =>
      Array.isArray(foodCostExtras?.standarResepList)
        ? foodCostExtras!.standarResepList!
        : [],
    [foodCostExtras?.standarResepList]
  );

  const tkpiByIdMap = React.useMemo(() => {
    const map = new Map<string, TKPIItem>();
    for (let i = 0; i < tkpiList.length; i++) {
      const it = tkpiList[i];
      if (it && it.id) map.set(it.id, it);
    }
    return map;
  }, [tkpiList]);

  const [standarResepPickerTarget, setStandarResepPickerTarget] = useState<
    | null
    | { kind: "porsi"; porsi: "besar" | "kecil"; label: string }
    | { kind: "category"; entryId: string; label: string }
  >(null);
  const [resepPickerKategori, setResepPickerKategori] = useState<
    "semua" | StandarResepKategori
  >("semua");
  const [resepPickerPmId, setResepPickerPmId] = useState<string>("semua");
  const [resepPickerSearch, setResepPickerSearch] = useState<string>("");

  const activePmCategoriesForResep = React.useMemo(
    () => getInputtedCategoriesAcrossAllDaysPM(harianPM),
    [harianPM]
  );

  const resepPmLabelMap = React.useMemo(() => {
    const map = new Map<string, string>();
    ALL_KATEGORI_WITH_ALERGI.forEach((d) => map.set(d.id, d.shortLabel || d.label));
    activePmCategoriesForResep.forEach((d) => map.set(d.id, d.shortLabel || d.label));
    return map;
  }, [activePmCategoriesForResep]);
  const [resepPickerMode, setResepPickerMode] = useState<"append" | "replace">(
    "append"
  );
  const [resepPickerSelectedIds, setResepPickerSelectedIds] = useState<string[]>(
    []
  );

  useEffect(() => {
    if (!standarResepPickerTarget) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setStandarResepPickerTarget(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [standarResepPickerTarget]);

  const openStandarResepPicker = (
    target:
      | { kind: "porsi"; porsi: "besar" | "kecil"; label: string }
      | { kind: "category"; entryId: string; label: string }
  ) => {
    if (!guardUnlocked()) return;
    setStandarResepPickerTarget(target);
    setResepPickerKategori("semua");
    setResepPickerPmId("semua");
    setResepPickerSearch("");
    setResepPickerMode("append");
    setResepPickerSelectedIds([]);
  };

  const applyStandarResepsToTarget = (selectedReseps: StandarResep[]) => {
    if (!standarResepPickerTarget || selectedReseps.length === 0) return;
    if (!guardUnlocked()) return;
    const prefix =
      standarResepPickerTarget.kind === "porsi"
        ? standarResepPickerTarget.porsi === "besar"
          ? "sr_b"
          : "sr_k"
        : "sr_c";
    const incomingBahan = selectedReseps.flatMap((r, rIdx) =>
      standarResepItemsToBahanMakanan(r.items || [], tkpiByIdMap, `${prefix}${rIdx}`)
    );

    if (standarResepPickerTarget.kind === "porsi") {
      const listKey =
        standarResepPickerTarget.porsi === "besar"
          ? "porsiBesarBahan"
          : "porsiKecilBahan";
      const curList = currentDayData[listKey] || [];
      updateDayData({
        ...currentDayData,
        [listKey]:
          resepPickerMode === "replace"
            ? incomingBahan
            : [...curList, ...incomingBahan],
      });
    } else {
      const entryId = standarResepPickerTarget.entryId;
      updateCategoryEntry(entryId, (cur) => ({
        ...cur,
        bahanList:
          resepPickerMode === "replace"
            ? incomingBahan
            : [...(cur.bahanList || []), ...incomingBahan],
      }));
    }
    setStandarResepPickerTarget(null);
    setResepPickerSelectedIds([]);
  };

  const filteredPickerReseps = React.useMemo(() => {
    const q = resepPickerSearch.trim().toLowerCase();
    return standarResepLibrary.filter((r) => {
      if (!standarResepMatchesCategory(r, resepPickerKategori)) {
        return false;
      }
      if (resepPickerPmId !== "semua") {
        const ids = r.sasaranIds || [];
        if (ids.length > 0 && !ids.includes(resepPickerPmId)) {
          return false;
        }
      }
      if (!q) return true;
      const catLabel = formatStandarResepCategoryLabels(r);
      const pmLabels = (r.sasaranIds || [])
        .map((id) => resepPmLabelMap.get(id) || id)
        .join(" ");
      const hay = [
        r.namaResep,
        catLabel,
        pmLabels,
        r.catatan || "",
        ...(r.items || []).map((it) => it.namaBahan),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [standarResepLibrary, resepPickerKategori, resepPickerPmId, resepPickerSearch, resepPmLabelMap]);

  const removeIngredientRow = (porsi: "besar" | "kecil", id: string, index: number) => {
    if (!guardUnlocked()) return;
    const listKey = porsi === "besar" ? "porsiBesarBahan" : "porsiKecilBahan";
    const currentList = currentDayData[listKey] || [];
    const updatedList = currentList.filter((b, idx) => {
      if (id && b.id && b.id === id) return false;
      if (idx === index) return false;
      return true;
    });

    updateDayData({
      ...currentDayData,
      [listKey]: updatedList
    });
  };

  const handleRowChange = (
    porsi: "besar" | "kecil",
    index: number,
    field: keyof BahanMakananInput,
    value: any
  ) => {
    if (!guardUnlocked()) return;
    const listKey = porsi === "besar" ? "porsiBesarBahan" : "porsiKecilBahan";
    const list = [...currentDayData[listKey]];
    list[index] = { ...list[index], [field]: value };
    updateDayData({ ...currentDayData, [listKey]: list });
  };

  const handleRowBatchChange = (
    porsi: "besar" | "kecil",
    index: number,
    updates: Partial<BahanMakananInput>
  ) => {
    if (!guardUnlocked()) return;
    const listKey = porsi === "besar" ? "porsiBesarBahan" : "porsiKecilBahan";
    const list = [...currentDayData[listKey]];
    list[index] = { ...list[index], ...updates };
    updateDayData({ ...currentDayData, [listKey]: list });
  };

  const targetPriceKecil = activeTargetPriceKecil;
  const targetPriceBesar = activeTargetPriceBesar;

  const activeCostPerPorsiBesar =
    planningMode === "all_ingredients"
      ? pmBesar > 0
        ? results.totalBesarBahanCost / pmBesar
        : 0
      : results.costPerPorsiBesar;
  const activeCostPerPorsiKecil =
    planningMode === "all_ingredients"
      ? pmKecil > 0
        ? results.totalKecilBahanCost / pmKecil
        : 0
      : results.costPerPorsiKecil;
  const isOverBudgetBesar = pmBesar > 0 && activeCostPerPorsiBesar > targetPriceBesar;
  const isOverBudgetKecil = pmKecil > 0 && activeCostPerPorsiKecil > targetPriceKecil;

  const getOverBudgetKey = (scope: string) =>
    `${isIsoDateString(activeDateKey) ? activeDateKey : `day_${selectedDay}`}_${activeDbType}_${scope}`;

  const isOverBudgetContinued = (scope: string, actualCost: number) => {
    const decision = overBudgetDecisions[getOverBudgetKey(scope)];
    if (!decision || decision.action !== "continue") return false;
    return Math.round(actualCost) <= Math.round(decision.cost) + 1;
  };

  const handleContinueOverBudget = (scope: string, actualCost: number) => {
    if (!guardUnlocked()) return;
    setOverBudgetDecisions((prev) => ({
      ...prev,
      [getOverBudgetKey(scope)]: { cost: actualCost, action: "continue" },
    }));
  };

  const openChangeMenuModal = (
    scope: string,
    label: string,
    actualCost: number,
    targetPrice: number,
    items: CalcIngredientResult[],
    pmCount: number
  ) => {
    if (!guardUnlocked()) return;
    const multiplier = planningMode === "with_bumbu_10" ? (1 + activeBumbuPct / 100) : 1;
    const sortedDrivers = items
      .map((item) => ({
        id: item.id,
        nama: item.nama || "Bahan belum dipilih",
        costPerPortion: pmCount > 0 ? (item.hargaTotal * multiplier) / pmCount : 0,
      }))
      .filter((x) => x.costPerPortion > 0)
      .sort((a, b) => b.costPerPortion - a.costPerPortion)
      .slice(0, 5);

    const matchingEntry = scope.startsWith("cat_")
      ? resolvedCategoryEntries.find((e) => `cat_${e.id}` === scope)
      : undefined;
    setChangeMenuNameInput(matchingEntry ? resolveCategoryMenuName(matchingEntry) : namaMenuHariIni);
    setChangeMenuModal({
      isOpen: true,
      scope,
      label,
      actualCost,
      targetPrice,
      items: sortedDrivers,
    });
  };

  const renderOverBudgetNotice = (
    scope: string,
    label: string,
    actualCost: number,
    targetPrice: number,
    recipientCount: number,
    items: CalcIngredientResult[]
  ) => {
    if (recipientCount <= 0 || actualCost <= 0) return null;
    const diff = actualCost - targetPrice;
    if (diff <= 0) {
      return (
        <div className="mt-2 px-3.5 py-2 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2 text-[11px] font-bold text-emerald-800 no-print">
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            Harga per porsi {label} (Rp {formatThousandSeparator(Math.round(actualCost))}) sesuai plafon Data PM (Rp {formatThousandSeparator(targetPrice)}) — efisiensi Rp {formatThousandSeparator(Math.round(Math.abs(diff)))}/porsi.
          </span>
        </div>
      );
    }

    const continued = isOverBudgetContinued(scope, actualCost);
    if (continued) {
      return (
        <div className="mt-2 px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-300 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs no-print">
          <div className="flex items-center gap-2 text-amber-900 font-bold">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              Over Budget (+Rp {formatThousandSeparator(Math.round(diff))}/porsi dari plafon Rp {formatThousandSeparator(targetPrice)}) —{" "}
              <span className="underline">Tetap Dilanjutkan</span>.
            </span>
          </div>
          <button
            type="button"
            onClick={() => openChangeMenuModal(scope, label, actualCost, targetPrice, items, recipientCount)}
            className="px-3 py-1.5 bg-white hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-lg text-[11px] font-extrabold transition cursor-pointer shrink-0 self-start sm:self-auto"
          >
            Ubah Menu
          </button>
        </div>
      );
    }

    return (
      <div className="mt-2.5 p-4 rounded-xl bg-rose-50 border-2 border-rose-400 flex flex-col lg:flex-row lg:items-center justify-between gap-3 shadow-xs no-print">
        <div className="flex items-start gap-2.5">
          <div className="p-2 bg-rose-100 text-rose-700 rounded-lg shrink-0 mt-0.5">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="space-y-0.5">
            <h5 className="text-xs font-black text-rose-900 uppercase tracking-wide">
              Peringatan Over Budget Harga Per Porsi ({label})
            </h5>
            <p className="text-xs text-rose-800 font-semibold leading-relaxed">
              Harga per porsi saat ini{" "}
              <span className="font-mono font-black text-rose-950">
                Rp {formatThousandSeparator(Math.round(actualCost))}
              </span>{" "}
              melebihi plafon harga per porsi dari Data PM (
              <span className="font-mono font-black">
                Rp {formatThousandSeparator(targetPrice)}
              </span>
              ) sebesar{" "}
              <span className="font-mono font-black text-rose-700">
                +Rp {formatThousandSeparator(Math.round(diff))} / porsi
              </span>
              . Pilih apakah ingin tetap melanjutkan atau mengubah menu.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 pl-9 lg:pl-0">
          <button
            type="button"
            onClick={() => handleContinueOverBudget(scope, actualCost)}
            className="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-extrabold transition cursor-pointer shadow-xs"
          >
            Tetap Lanjutkan
          </button>
          <button
            type="button"
            onClick={() => openChangeMenuModal(scope, label, actualCost, targetPrice, items, recipientCount)}
            className="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-extrabold transition cursor-pointer shadow-xs"
          >
            Ubah Menu
          </button>
        </div>
      </div>
    );
  };

  const logoSrc = leftLogo || customLogo || readScopedWorkspaceStorage("kop_left_logo", userUid) || "";

  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();

    const generateSheetData = (porsi: "besar" | "kecil") => {
      const activeItems = porsi === "besar" ? results.porsiBesarItems : results.porsiKecilItems;
      const totalBahan = porsi === "besar" ? results.totalBesarBahanCost : results.totalKecilBahanCost;
      const buffer = porsi === "besar" ? results.bufferBesarCost : results.bufferKecilCost;
      const bumbu = porsi === "besar" ? results.bumbuBesarCost : results.bumbuKecilCost;
      const subtotal = porsi === "besar" ? results.subtotalBesarCost : results.subtotalKecilCost;
      const perPorsi = porsi === "besar" ? results.costPerPorsiBesar : results.costPerPorsiKecil;
      const pmCount = porsi === "besar" ? pmBesar : pmKecil;

      const sheetData: any[][] = [];

      sheetData.push([kopLine1]);
      sheetData.push([kopLine2]);
      sheetData.push([kopLine3]);
      sheetData.push([kopLine4]);
      sheetData.push([]);
      
      sheetData.push(["LAPORAN FOOD COST (ANALISIS BIAYA & GIZI) - " + (porsi === "besar" ? "PORSI BESAR" : "PORSI KECIL")]);
      sheetData.push(["Siklus Hari Ke:", selectedDay, "Kategori:", porsi === "besar" ? "Porsi Besar" : "Porsi Kecil", "Menu:", namaMenuHariIni]);
      sheetData.push(["Jumlah Penerima Manfaat (PM):", pmCount, "Penerima Manfaat"]);
      sheetData.push([]);

      const dynUnitsSheet = deriveDynamicUnitHeaders(activeItems, headerPotong, headerEkor);
      sheetData.push([
        "KRITERIA PM", "MENU", "BAHAN MAKANAN", "BERAT (BB) (g)", "URT",
        "ENERGI (Kal)", "PROTEIN (g)", "LEMAK (g)", "KH (g)", "SERAT (g)",
        "BDD (%)", "BK (gr)", "Jumlah Manfaat", "Gram", "Kg",
        dynUnitsSheet.h1, dynUnitsSheet.h2, `Buffer (${currentDayData.bufferPct ?? 2.5}%)`, "Jumlah+Buffer", "Harga Satuan (Rp)", "Harga Total (Rp)"
      ]);

      const defaultLabel = porsi === "besar"
        ? (porsiBesarLabels || (selectedGroup === "sekolah" ? "Siswa SD 4-6 / SMP / SMA" : selectedGroup === "tigaB" ? "Ibu Hamil / Ibu Menyusui" : "PM Porsi Besar (Custom)"))
        : (porsiKecilLabels || (selectedGroup === "sekolah" ? "Siswa TK/PAUD / SD 1-3" : selectedGroup === "tigaB" ? "Balita (6-59 Bln)" : "PM Porsi Kecil (Custom)"));

      const labelKey = `${selectedDay}_${selectedGroup}_${selectedType}_${porsi}`;
      const kriteriaPmText = customKriteriaLabels[labelKey] ?? defaultLabel;

      activeItems.forEach((b) => {
        sheetData.push([
          kriteriaPmText,
          namaMenuHariIni || "",
          b.nama,
          b.beratBB,
          b.urt,
          b.energi,
          b.protein,
          b.lemak,
          b.kh,
          b.serat,
          b.bdd,
          b.beratKotor,
          pmCount,
          b.totalKebutuhanGram,
          b.totalKebutuhanKg,
          b.potong || 0,
          b.ekor || 0,
          b.buah || 0,
          b.butir || 0,
          b.hargaSatuan,
          b.hargaTotal
        ]);
      });

      sheetData.push([]);

      const sumEnergi = activeItems.reduce((acc, b) => acc + b.energi, 0);
      const sumProtein = activeItems.reduce((acc, b) => acc + b.protein, 0);
      const sumLemak = activeItems.reduce((acc, b) => acc + b.lemak, 0);
      const sumKH = activeItems.reduce((acc, b) => acc + b.kh, 0);
      const sumSerat = activeItems.reduce((acc, b) => acc + b.serat, 0);

      const targetEnergi = getAkgTarget(porsi, "energi");
      const targetProtein = getAkgTarget(porsi, "protein");
      const targetLemak = getAkgTarget(porsi, "lemak");
      const targetKH = getAkgTarget(porsi, "kh");
      const targetSerat = getAkgTarget(porsi, "serat");

      const pctEnergi = targetEnergi > 0 ? (sumEnergi / targetEnergi) * 100 : 0;
      const pctProtein = targetProtein > 0 ? (sumProtein / targetProtein) * 100 : 0;
      const pctLemak = targetLemak > 0 ? (sumLemak / targetLemak) * 100 : 0;
      const pctKH = targetKH > 0 ? (sumKH / targetKH) * 100 : 0;
      const pctSerat = targetSerat > 0 ? (sumSerat / targetSerat) * 100 : 0;

      sheetData.push(["KANDUNGAN GIZI", "", "", "", "", sumEnergi, sumProtein, sumLemak, sumKH, sumSerat, "", "", "JUMLAH (Rp)", totalBahan, "", "", "JUMLAH (Rp)", totalBahan]);
      sheetData.push([`KEBUTUHAN RUJUKAN AKG`, "", "", "", "", targetEnergi, targetProtein, targetLemak, targetKH, targetSerat > 0 ? targetSerat : "", "", "", `BUMBU ${activeBumbuPct}% (Rp)`, totalBahan * (activeBumbuPct / 100), "", "", `BUMBU ${activeBumbuPct}% (Rp)`, totalBahan * (activeBumbuPct / 100)]);
      sheetData.push(["KEBUTUHAN 90-110%", "", "", "", "", `${pctEnergi.toFixed(0)}%`, `${pctProtein.toFixed(0)}%`, `${pctLemak.toFixed(0)}%`, `${pctKH.toFixed(0)}%`, targetSerat > 0 ? `${pctSerat.toFixed(0)}%` : "", "", "", `JUMLAH+BUMBU ${activeBumbuPct}% (Rp)`, totalBahan * (1 + activeBumbuPct / 100), "", "", `JUMLAH+BUMBU ${activeBumbuPct}% (Rp)`, totalBahan * (1 + activeBumbuPct / 100)]);
      sheetData.push([]);
      sheetData.push(["", "", "", "", "", "", "", "", "", "", "", "", "HARGA PER PORSI (Rp)", perPorsi]);

      return sheetData;
    };

    if (isPerKategoriMode) {
      resolvedCategoryEntries.forEach((entry, idx) => {
        const calcInfo = categoryCalcResultsMap[entry.id];
        if (!calcInfo) return;
        const { items: activeItems, totalBahanCost: totalBahan, perPorsiCost, pmCount } = {
          items: calcInfo.items,
          totalBahanCost: calcInfo.totalBahanCost,
          perPorsiCost: calcInfo.calculatedCostPerPorsi,
          pmCount: calcInfo.pmCount,
        };
        const entryBuffer = entry.bufferPct !== undefined ? entry.bufferPct : (currentDayData.bufferPct ?? 2.5);

        const entryMenuName = resolveCategoryMenuName(entry) || "";

        const sheetData: any[][] = [];
        sheetData.push([kopLine1]);
        sheetData.push([kopLine2]);
        sheetData.push([kopLine3]);
        sheetData.push([kopLine4]);
        sheetData.push([]);
        sheetData.push([`LAPORAN FOOD COST (ANALISIS BIAYA & GIZI) - ${entry.title.toUpperCase()} (${entry.porsi === "besar" ? "PORSI BESAR" : "PORSI KECIL"})`]);
        sheetData.push(["Siklus Hari Ke:", selectedDay, "Kategori:", entry.title, "Menu:", entryMenuName]);
        sheetData.push(["Jumlah Penerima Manfaat (PM):", pmCount, "Penerima Manfaat"]);
        sheetData.push([]);
        const dynUnitsCat = deriveDynamicUnitHeaders(activeItems, headerPotong, headerEkor);
        sheetData.push([
          "KRITERIA PM", "MENU", "BAHAN MAKANAN", "BERAT (BB) (g)", "URT",
          "ENERGI (Kal)", "PROTEIN (g)", "LEMAK (g)", "KH (g)", "SERAT (g)",
          "BDD (%)", "BK (gr)", "Jumlah Manfaat", "Gram", "Kg",
          dynUnitsCat.h1, dynUnitsCat.h2, `Buffer (${entryBuffer}%)`, "Jumlah+Buffer", "Harga Satuan (Rp)", "Harga Total (Rp)"
        ]);

        const kriteriaPmText = entry.kriteriaPm || entry.title;
        activeItems.forEach((b) => {
          sheetData.push([
            kriteriaPmText,
            entryMenuName,
            b.nama,
            b.beratBB,
            b.urt,
            b.energi,
            b.protein,
            b.lemak,
            b.kh,
            b.serat,
            b.bdd,
            b.beratKotor,
            pmCount,
            b.totalKebutuhanGram,
            b.totalKebutuhanKg,
            b.potong || 0,
            b.ekor || 0,
            b.buah || 0,
            b.butir || 0,
            b.hargaSatuan,
            b.hargaTotal
          ]);
        });

        sheetData.push([]);
        const sumEnergi = activeItems.reduce((acc, b) => acc + b.energi, 0);
        const sumProtein = activeItems.reduce((acc, b) => acc + b.protein, 0);
        const sumLemak = activeItems.reduce((acc, b) => acc + b.lemak, 0);
        const sumKH = activeItems.reduce((acc, b) => acc + b.kh, 0);
        const sumSerat = activeItems.reduce((acc, b) => acc + b.serat, 0);

        const targetEnergi = getCategoryEntryAkgTarget(entry, "energi");
        const targetProtein = getCategoryEntryAkgTarget(entry, "protein");
        const targetLemak = getCategoryEntryAkgTarget(entry, "lemak");
        const targetKH = getCategoryEntryAkgTarget(entry, "kh");
        const targetSerat = getCategoryEntryAkgTarget(entry, "serat");

        const pctEnergi = targetEnergi > 0 ? (sumEnergi / targetEnergi) * 100 : 0;
        const pctProtein = targetProtein > 0 ? (sumProtein / targetProtein) * 100 : 0;
        const pctLemak = targetLemak > 0 ? (sumLemak / targetLemak) * 100 : 0;
        const pctKH = targetKH > 0 ? (sumKH / targetKH) * 100 : 0;
        const pctSerat = targetSerat > 0 ? (sumSerat / targetSerat) * 100 : 0;

        sheetData.push(["KANDUNGAN GIZI", "", "", "", "", sumEnergi, sumProtein, sumLemak, sumKH, sumSerat, "", "", "JUMLAH (Rp)", totalBahan, "", "", "JUMLAH (Rp)", totalBahan]);
        sheetData.push([`KEBUTUHAN RUJUKAN AKG`, "", "", "", "", targetEnergi, targetProtein, targetLemak, targetKH, targetSerat > 0 ? targetSerat : "", "", "", `BUMBU ${activeBumbuPct}% (Rp)`, totalBahan * (activeBumbuPct / 100), "", "", `BUMBU ${activeBumbuPct}% (Rp)`, totalBahan * (activeBumbuPct / 100)]);
        sheetData.push(["KEBUTUHAN 90-110%", "", "", "", "", `${pctEnergi.toFixed(0)}%`, `${pctProtein.toFixed(0)}%`, `${pctLemak.toFixed(0)}%`, `${pctKH.toFixed(0)}%`, targetSerat > 0 ? `${pctSerat.toFixed(0)}%` : "", "", "", `JUMLAH+BUMBU ${activeBumbuPct}% (Rp)`, totalBahan * (1 + activeBumbuPct / 100), "", "", `JUMLAH+BUMBU ${activeBumbuPct}% (Rp)`, totalBahan * (1 + activeBumbuPct / 100)]);
        sheetData.push([]);
        sheetData.push(["", "", "", "", "", "", "", "", "", "", "", "", "HARGA PER PORSI (Rp)", perPorsiCost]);

        const wsCat = XLSX.utils.aoa_to_sheet(sheetData);
        const rawSheetName = (entry.title || `Kat ${idx + 1}`).replace(/[\\\/\?\*\[\]:]/g, "").trim();
        const sheetName = rawSheetName.substring(0, 28) || `Kategori ${idx + 1}`;
        XLSX.utils.book_append_sheet(wb, wsCat, sheetName);
      });
    } else {
      if (!appliedConfig.confirmed || appliedConfig.scope === "all" || appliedConfig.scope === "besar") {
        const besarData = generateSheetData("besar");
        const wsBesar = XLSX.utils.aoa_to_sheet(besarData);
        XLSX.utils.book_append_sheet(wb, wsBesar, "Porsi Besar");
      }

      if (!appliedConfig.confirmed || appliedConfig.scope === "all" || appliedConfig.scope === "kecil") {
        const kecilData = generateSheetData("kecil");
        const wsKecil = XLSX.utils.aoa_to_sheet(kecilData);
        XLSX.utils.book_append_sheet(wb, wsKecil, "Porsi Kecil");
      }
    }

    // Append custom tables to Excel
    activeCustomTables.forEach((table, index) => {
      const resultsCustom = table.porsi === "besar"
        ? calculateDay(table.bahanList, [], table.pmCount, 0, table.bufferPct ?? 2.5, tkpiList, activeBumbuPct)
        : calculateDay([], table.bahanList, 0, table.pmCount, table.bufferPct ?? 2.5, tkpiList, activeBumbuPct);

      const itemsCustom = table.porsi === "besar" ? resultsCustom.porsiBesarItems : resultsCustom.porsiKecilItems;
      const totalBahanCustom = table.porsi === "besar" ? resultsCustom.totalBesarBahanCost : resultsCustom.totalKecilBahanCost;
      const bufferCustom = table.porsi === "besar" ? resultsCustom.bufferBesarCost : resultsCustom.bufferKecilCost;
      const subtotalCustom = table.porsi === "besar" ? resultsCustom.subtotalBesarCost : resultsCustom.subtotalKecilCost;
      const perPorsiCustom = table.porsi === "besar" ? resultsCustom.costPerPorsiBesar : resultsCustom.costPerPorsiKecil;
      const pmCountCustom = table.pmCount;

      const sheetDataCustom: any[][] = [];

      sheetDataCustom.push([kopLine1]);
      sheetDataCustom.push([kopLine2]);
      sheetDataCustom.push([kopLine3]);
      sheetDataCustom.push([kopLine4]);
      sheetDataCustom.push([]);
      
      sheetDataCustom.push(["LAPORAN FOOD COST (ANALISIS BIAYA & GIZI) - " + table.namaTabel.toUpperCase()]);
      sheetDataCustom.push(["Siklus Hari Ke:", selectedDay, "Kategori:", table.kriteriaPm || table.namaTabel, "Porsi:", table.porsi.toUpperCase()]);
      sheetDataCustom.push(["Jumlah Penerima Manfaat (PM):", pmCountCustom, "Penerima Manfaat"]);
      sheetDataCustom.push([]);

      const dynUnitsCustom = deriveDynamicUnitHeaders(itemsCustom, headerPotong, headerEkor);
      sheetDataCustom.push([
        "KRITERIA PM", "MENU", "BAHAN MAKANAN", "BERAT (BB) (g)", "URT",
        "ENERGI (Kal)", "PROTEIN (g)", "LEMAK (g)", "KH (g)", "SERAT (g)",
        "BDD (%)", "BK (gr)", "Jumlah Manfaat", "Gram", "Kg",
        dynUnitsCustom.h1, dynUnitsCustom.h2, "Buah", "Butir", "Harga Satuan (Rp)", "Harga Total (Rp)"
      ]);

      const tableKriteria = table.kriteriaPm || (table.porsi === "besar" ? "Kriteria PM Besar" : "Kriteria PM Kecil");

      itemsCustom.forEach((b) => {
        sheetDataCustom.push([
          tableKriteria,
          table.namaMenu || namaMenuHariIni || "",
          b.nama,
          b.beratBB,
          b.urt,
          b.energi,
          b.protein,
          b.lemak,
          b.kh,
          b.serat,
          b.bdd,
          b.beratKotor,
          pmCountCustom,
          b.totalKebutuhanGram,
          b.totalKebutuhanKg,
          b.potong || 0,
          b.ekor || 0,
          b.buah || 0,
          b.butir || 0,
          b.hargaSatuan,
          b.hargaTotal
        ]);
      });

      sheetDataCustom.push([]);

      const sumEnergiCustom = itemsCustom.reduce((acc, b) => acc + b.energi, 0);
      const sumProteinCustom = itemsCustom.reduce((acc, b) => acc + b.protein, 0);
      const sumLemakCustom = itemsCustom.reduce((acc, b) => acc + b.lemak, 0);
      const sumKHCustom = itemsCustom.reduce((acc, b) => acc + b.kh, 0);
      const sumSeratCustom = itemsCustom.reduce((acc, b) => acc + b.serat, 0);

      const targetEnergiCustom = getCustomTableAkgTarget(table, "energi");
      const targetProteinCustom = getCustomTableAkgTarget(table, "protein");
      const targetLemakCustom = getCustomTableAkgTarget(table, "lemak");
      const targetKHCustom = getCustomTableAkgTarget(table, "kh");
      const targetSeratCustom = getCustomTableAkgTarget(table, "serat");

      const pctEnergiCustom = targetEnergiCustom > 0 ? (sumEnergiCustom / targetEnergiCustom) * 100 : 0;
      const pctProteinCustom = targetProteinCustom > 0 ? (sumProteinCustom / targetProteinCustom) * 100 : 0;
      const pctLemakCustom = targetLemakCustom > 0 ? (sumLemakCustom / targetLemakCustom) * 100 : 0;
      const pctKHCustom = targetKHCustom > 0 ? (sumKHCustom / targetKHCustom) * 100 : 0;
      const pctSeratCustom = targetSeratCustom > 0 ? (sumSeratCustom / targetSeratCustom) * 100 : 0;

      sheetDataCustom.push(["KANDUNGAN GIZI", "", "", "", "", sumEnergiCustom, sumProteinCustom, sumLemakCustom, sumKHCustom, sumSeratCustom, "", "", "JUMLAH (Rp)", totalBahanCustom, "", "", "JUMLAH (Rp)", totalBahanCustom]);
      sheetDataCustom.push([`KEBUTUHAN RUJUKAN AKG`, "", "", "", "", targetEnergiCustom, targetProteinCustom, targetLemakCustom, targetKHCustom, targetSeratCustom > 0 ? targetSeratCustom : "", "", "", `BUMBU ${activeBumbuPct}% (Rp)`, totalBahanCustom * (activeBumbuPct / 100), "", "", `BUMBU ${activeBumbuPct}% (Rp)`, totalBahanCustom * (activeBumbuPct / 100)]);
      sheetDataCustom.push(["KEBUTUHAN 90-110%", "", "", "", "", `${pctEnergiCustom.toFixed(0)}%`, `${pctProteinCustom.toFixed(0)}%`, `${pctLemakCustom.toFixed(0)}%`, `${pctKHCustom.toFixed(0)}%`, targetSeratCustom > 0 ? `${pctSeratCustom.toFixed(0)}%` : "", "", "", `JUMLAH+BUMBU ${activeBumbuPct}% (Rp)`, totalBahanCustom * (1 + activeBumbuPct / 100), "", "", `JUMLAH+BUMBU ${activeBumbuPct}% (Rp)`, totalBahanCustom * (1 + activeBumbuPct / 100)]);
      sheetDataCustom.push([]);
      sheetDataCustom.push(["", "", "", "", "", "", "", "", "", "", "", "", "HARGA PER PORSI (Rp)", perPorsiCustom]);

      const wsCustom = XLSX.utils.aoa_to_sheet(sheetDataCustom);
      const cleanSheetName = table.namaTabel.substring(0, 25).replace(/[\\\/\?\*\[\]]/g, "") || `Tabel ${index + 1}`;
      XLSX.utils.book_append_sheet(wb, wsCustom, cleanSheetName);
    });

    XLSX.writeFile(wb, `Food_Cost_Hari_${selectedDay}_${selectedGroup}.xlsx`);
  };

  const handleExportWord = async (pSize: WordPaperSize, orient: WordOrientation) => {
    setPaperSize(pSize);
    const tables: FoodCostTableExportBlock[] = [];
    const groupLabel =
      selectedGroup === "sekolah"
        ? "Sekolah"
        : selectedGroup === "tigaB"
          ? "3B (Bumil, Busui, Balita)"
          : "Gabungan / Kustom";

    if (isPerKategoriMode) {
      resolvedCategoryEntries.forEach((entry) => {
        const calcInfo = categoryCalcResultsMap[entry.id];
        if (!calcInfo) return;
        const entryBuffer = entry.bufferPct !== undefined ? entry.bufferPct : (currentDayData.bufferPct ?? 2.5);
        const akgType = entry.akgType || getDefaultAkgTypeForGroup(entry.sasaranIds, entry.porsi);
        const akgLabel =
          akgType === "custom" ? "Kustom" : resolveAkgConfig(akgType)?.label || akgType;
        const isAlg =
          entry.sasaranIds.some((id) => isAlergiSasaranId(id)) || selectedType === "Alergi";

        tables.push({
          title: entry.title,
          porsi: entry.porsi,
          dietLabel: isAlg ? "Diet Alergi" : "",
          kriteriaPm: entry.kriteriaPm || entry.title,
          menuName: resolveCategoryMenuName(entry) || "",
          pmCount: calcInfo.pmCount,
          targetPrice: calcInfo.targetPrice,
          calculatedCostPerPorsi: calcInfo.calculatedCostPerPorsi,
          totalBahanCost: calcInfo.totalBahanCost,
          bumbuCost: calcInfo.bumbuCost,
          subtotalCost: calcInfo.subtotalCost,
          bufferPct: entryBuffer,
          headerPotong: deriveDynamicUnitHeaders(calcInfo.items, headerPotong, headerEkor).h1,
          headerEkor: deriveDynamicUnitHeaders(calcInfo.items, headerPotong, headerEkor).h2,
          items: calcInfo.items,
          akgTargets: {
            energi: getCategoryEntryAkgTarget(entry, "energi"),
            protein: getCategoryEntryAkgTarget(entry, "protein"),
            lemak: getCategoryEntryAkgTarget(entry, "lemak"),
            kh: getCategoryEntryAkgTarget(entry, "kh"),
            serat: getCategoryEntryAkgTarget(entry, "serat"),
          },
          akgLabel,
        });
      });
    } else {
      if (!appliedConfig.confirmed || showBesarTable) {
        const totalB = results.totalBesarBahanCost;
        const subB = planningMode === "all_ingredients" ? totalB : results.subtotalBesarCost;
        const perB =
          planningMode === "all_ingredients"
            ? pmBesar > 0
              ? totalB / pmBesar
              : 0
            : results.costPerPorsiBesar;
        tables.push({
          title: "Food Cost Porsi Besar",
          porsi: "besar",
          dietLabel: "",
          kriteriaPm: customKriteriaLabels[`${selectedDay}_${activeDbType}_besar`] || porsiBesarLabels || "Porsi Besar",
          menuName: namaMenuHariIni || "",
          pmCount: pmBesar,
          targetPrice: targetPriceBesar,
          calculatedCostPerPorsi: perB,
          totalBahanCost: totalB,
          bumbuCost: results.bumbuBesarCost,
          subtotalCost: subB,
          bufferPct: currentDayData.bufferPct ?? 2.5,
          headerPotong: deriveDynamicUnitHeaders(results.porsiBesarItems, headerPotong, headerEkor).h1,
          headerEkor: deriveDynamicUnitHeaders(results.porsiBesarItems, headerPotong, headerEkor).h2,
          items: results.porsiBesarItems,
          akgTargets: {
            energi: getAkgTarget("besar", "energi"),
            protein: getAkgTarget("besar", "protein"),
            lemak: getAkgTarget("besar", "lemak"),
            kh: getAkgTarget("besar", "kh"),
            serat: getAkgTarget("besar", "serat"),
          },
          akgLabel:
            besarAkgType === "custom" ? "Kustom" : resolveAkgConfig(besarAkgType)?.label || besarAkgType,
        });
      }
      if (!appliedConfig.confirmed || showKecilTable) {
        const totalK = results.totalKecilBahanCost;
        const subK = planningMode === "all_ingredients" ? totalK : results.subtotalKecilCost;
        const perK =
          planningMode === "all_ingredients"
            ? pmKecil > 0
              ? totalK / pmKecil
              : 0
            : results.costPerPorsiKecil;
        tables.push({
          title: "Food Cost Porsi Kecil",
          porsi: "kecil",
          dietLabel: "",
          kriteriaPm: customKriteriaLabels[`${selectedDay}_${activeDbType}_kecil`] || porsiKecilLabels || "Porsi Kecil",
          menuName: namaMenuHariIni || "",
          pmCount: pmKecil,
          targetPrice: targetPriceKecil,
          calculatedCostPerPorsi: perK,
          totalBahanCost: totalK,
          bumbuCost: results.bumbuKecilCost,
          subtotalCost: subK,
          bufferPct: currentDayData.bufferPct ?? 2.5,
          headerPotong: deriveDynamicUnitHeaders(results.porsiKecilItems, headerPotong, headerEkor).h1,
          headerEkor: deriveDynamicUnitHeaders(results.porsiKecilItems, headerPotong, headerEkor).h2,
          items: results.porsiKecilItems,
          akgTargets: {
            energi: getAkgTarget("kecil", "energi"),
            protein: getAkgTarget("kecil", "protein"),
            lemak: getAkgTarget("kecil", "lemak"),
            kh: getAkgTarget("kecil", "kh"),
            serat: getAkgTarget("kecil", "serat"),
          },
          akgLabel:
            kecilAkgType === "custom" ? "Kustom" : resolveAkgConfig(kecilAkgType)?.label || kecilAkgType,
        });
      }
    }

    (activeCustomTables || []).forEach((table) => {
      const cPm = Number(table.pmCount) || 0;
      const cBuf = table.bufferPct ?? 2.5;
      const cCalc =
        table.porsi === "besar"
          ? calculateDay(table.bahanList || [], [], cPm, 0, cBuf, tkpiList, activeBumbuPct)
          : calculateDay([], table.bahanList || [], 0, cPm, cBuf, tkpiList, activeBumbuPct);
      const cItems = table.porsi === "besar" ? cCalc.porsiBesarItems : cCalc.porsiKecilItems;
      const cTotalBahan =
        table.porsi === "besar" ? cCalc.totalBesarBahanCost : cCalc.totalKecilBahanCost;
      const cBumbu = table.porsi === "besar" ? cCalc.bumbuBesarCost : cCalc.bumbuKecilCost;
      const cSub =
        planningMode === "all_ingredients"
          ? cTotalBahan
          : table.porsi === "besar"
            ? cCalc.subtotalBesarCost
            : cCalc.subtotalKecilCost;
      const cPer =
        planningMode === "all_ingredients"
          ? cPm > 0
            ? cTotalBahan / cPm
            : 0
          : table.porsi === "besar"
            ? cCalc.costPerPorsiBesar
            : cCalc.costPerPorsiKecil;
      const tableAkgType = table.akgType || (table.porsi === "besar" ? "sd_besar" : "sd_kecil");
      tables.push({
        title: table.namaTabel || "Tabel Kustom",
        porsi: table.porsi === "kecil" ? "kecil" : "besar",
        dietLabel: "Kustom",
        kriteriaPm: table.kriteriaPm || table.namaTabel || "Kustom",
        menuName: table.namaMenu || namaMenuHariIni || "",
        pmCount: cPm,
        targetPrice:
          Number(table.plafon) ||
          (table.porsi === "kecil" ? activeTargetPriceKecil : activeTargetPriceBesar),
        calculatedCostPerPorsi: cPer,
        totalBahanCost: cTotalBahan,
        bumbuCost: cBumbu,
        subtotalCost: cSub,
        bufferPct: cBuf,
        headerPotong: deriveDynamicUnitHeaders(cItems, headerPotong, headerEkor).h1,
        headerEkor: deriveDynamicUnitHeaders(cItems, headerPotong, headerEkor).h2,
        items: cItems,
        akgTargets: {
          energi: getCustomTableAkgTarget(table, "energi"),
          protein: getCustomTableAkgTarget(table, "protein"),
          lemak: getCustomTableAkgTarget(table, "lemak"),
          kh: getCustomTableAkgTarget(table, "kh"),
          serat: getCustomTableAkgTarget(table, "serat"),
        },
        akgLabel:
          tableAkgType === "custom" ? "Kustom" : resolveAkgConfig(tableAkgType)?.label || tableAkgType,
      });
    });

    return await generateFoodCostDocxBlob({
      selectedDay,
      dateLabel: currentCalendarDate,
      selectedGroupLabel: groupLabel,
      selectedType,
      planningMode,
      activeBumbuPct,
      summary: {
        pmKecil,
        pmBesar,
        totalRAB,
        totalActualCost,
        totalBumbu10Nominal,
        sisaEfisiensiAnggaran,
      },
      tables,
      profile,
      kopLines: [kopLine1, kopLine2, kopLine3, kopLine4],
      leftLogo,
      rightLogo,
      kopConfig,
      paperSize: pSize,
      orientation: orient,
    });
  };

  const renderFoodCostTable = (porsi: "besar" | "kecil", isPrint: boolean) => {
    const items = porsi === "besar" ? results.porsiBesarItems : results.porsiKecilItems;
    const totalBahanCost = porsi === "besar" ? results.totalBesarBahanCost : results.totalKecilBahanCost;
    const bufferCost = porsi === "besar" ? results.bufferBesarCost : results.bufferKecilCost;
    const bumbuCost = porsi === "besar" ? results.bumbuBesarCost : results.bumbuKecilCost;
    const subtotalCost = porsi === "besar" ? results.subtotalBesarCost : results.subtotalKecilCost;
    const costPerPorsi = porsi === "besar" ? results.costPerPorsiBesar : results.costPerPorsiKecil;
    const recipientCount = porsi === "besar" ? pmBesar : pmKecil;
    const targetPrice = porsi === "besar" ? targetPriceBesar : targetPriceKecil;

    const calculatedCostPerPorsi = planningMode === "all_ingredients"
      ? (recipientCount > 0 ? totalBahanCost / recipientCount : 0)
      : costPerPorsi;

    const akgType = porsi === "besar" ? besarAkgType : kecilAkgType;
    const setAkgType = porsi === "besar" ? setBesarAkgType : setKecilAkgType;
    const customMap = porsi === "besar" ? customBesar : customKecil;
    const setCustomMap = porsi === "besar" ? setCustomBesar : setCustomKecil;

    const sumEnergi = items.reduce((acc, b) => acc + b.energi, 0);
    const sumProtein = items.reduce((acc, b) => acc + b.protein, 0);
    const sumLemak = items.reduce((acc, b) => acc + b.lemak, 0);
    const sumKH = items.reduce((acc, b) => acc + b.kh, 0);
    const sumSerat = items.reduce((acc, b) => acc + b.serat, 0);

    const targetEnergi = getAkgTarget(porsi, "energi");
    const targetProtein = getAkgTarget(porsi, "protein");
    const targetLemak = getAkgTarget(porsi, "lemak");
    const targetKH = getAkgTarget(porsi, "kh");
    const targetSerat = getAkgTarget(porsi, "serat");

    const pctEnergi = targetEnergi > 0 ? (sumEnergi / targetEnergi) * 100 : 0;
    const pctProtein = targetProtein > 0 ? (sumProtein / targetProtein) * 100 : 0;
    const pctLemak = targetLemak > 0 ? (sumLemak / targetLemak) * 100 : 0;
    const pctKH = targetKH > 0 ? (sumKH / targetKH) * 100 : 0;
    const pctSerat = targetSerat > 0 ? (sumSerat / targetSerat) * 100 : 0;

    const diffPrice = calculatedCostPerPorsi - targetPrice;
    const isOverBudget = diffPrice > 0;

    const defaultLabel = porsi === "besar"
      ? (porsiBesarLabels || (selectedGroup === "sekolah" ? "Siswa SD 4-6 / SMP / SMA" : selectedGroup === "tigaB" ? "Ibu Hamil / Ibu Menyusui" : "PM Porsi Besar (Custom)"))
      : (porsiKecilLabels || (selectedGroup === "sekolah" ? "Siswa TK/PAUD / SD 1-3" : selectedGroup === "tigaB" ? "Balita (6-59 Bln)" : "PM Porsi Kecil (Custom)"));

    const labelKey = `${selectedDay}_${selectedGroup}_${selectedType}_${porsi}`;
    const kriteriaPmText = customKriteriaLabels[labelKey] ?? defaultLabel;

    if (items.length === 0) {
      if (isPrint) {
        return (
          <div className="p-4 border border-black rounded-lg text-center text-xs font-bold text-slate-500 italic uppercase bg-slate-50">
            Tidak ada komponen bahan baku untuk porsi {porsi} hari ini.
          </div>
        );
      }
      return (
        <div className="flex flex-col items-center justify-center p-8 bg-slate-50 border border-dashed border-slate-300 rounded-2xl space-y-3 text-center my-2">
          <div className="p-3 bg-rose-50 text-rose-500 rounded-full animate-pulse">
            <Trash2 className="w-6 h-6" />
          </div>
          <div>
            <h5 className="text-xs font-black text-slate-700 uppercase tracking-wide">
              Komponen Bahan Baku Kosong
            </h5>
            <p className="text-[11px] text-slate-500 mt-1 max-w-sm">
              Seluruh bahan baku telah dihapus. Silakan klik tombol <strong className="text-indigo-600 font-extrabold">+ Tambah Bahan Baku</strong> di atas untuk menginput ulang.
            </p>
          </div>
        </div>
      );
    }

    const bbHighlight = !isPrint && Boolean(pastedHighlightMap[porsi]);

    return (
      <>
      <div className={isPrint ? "w-full border border-black rounded-lg shadow-xs overflow-hidden" : "relative overflow-x-auto border border-black rounded-lg shadow-xs [scrollbar-width:auto]"}>
        <table className={`w-full border-collapse border border-black font-sans text-center ${isPrint ? "table-fixed text-[9px] leading-tight" : "text-xs"}`} style={isPrint ? { tableLayout: 'fixed', width: '100%' } : { fontSize: '12px' }}>
          <thead className="bg-[#92D050] text-black font-bold uppercase border border-black text-center">
            <tr>
              <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-black whitespace-nowrap ${isPrint ? "" : "w-[110px] min-w-[110px] max-w-[110px] bg-[#92D050] md:sticky md:left-0 md:z-20 md:shadow-[inset_-1px_0_0_#000,inset_1px_0_0_#000,inset_0_-1px_0_#000]"}`} style={isPrint ? { width: '5.5%' } : undefined}>KRITERIA PM</th>
              <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-black whitespace-nowrap ${isPrint ? "" : "w-[140px] min-w-[140px] max-w-[140px] bg-[#92D050] md:sticky md:left-[110px] md:z-20 md:shadow-[inset_-1px_0_0_#000,inset_0_-1px_0_#000]"}`} style={isPrint ? { width: '5.5%' } : undefined}>MENU</th>
              <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-black whitespace-nowrap ${isPrint ? "" : "w-[160px] min-w-[160px] max-w-[160px] bg-[#92D050] sticky left-0 md:left-[250px] z-20 shadow-[inset_-2px_0_0_#000,inset_1px_0_0_#000,inset_0_-1px_0_#000,3px_0_6px_-2px_rgba(15,23,42,0.22)]"}`} style={isPrint ? { width: '10%' } : undefined}>BAHAN MAKANAN</th>
              <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-black whitespace-nowrap ${isPrint ? "" : "w-[76px] min-w-[76px]"} ${bbHighlight ? "bg-amber-300 ring-2 ring-inset ring-amber-600" : ""}`} style={isPrint ? { width: '4.2%' } : undefined}>
                BERAT (BB){bbHighlight && <span className="block text-[8px] font-black text-amber-950 normal-case">Ubah ↵</span>}
              </th>
              <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-black whitespace-nowrap ${isPrint ? "" : "w-[58px] min-w-[58px]"}`} style={isPrint ? { width: '3.5%' } : undefined} title="Kolom URT bersifat opsional dan tidak memengaruhi persentase kerja">
                {isPrint ? "URT" : <>URT<span className="block text-[8px] font-bold normal-case opacity-75">(Opsional)</span></>}
              </th>
              <th colSpan={5} className="p-1 border border-black text-center text-slate-950 font-black whitespace-nowrap bg-[#76933C] print:text-black">KOMPOSISI ZAT GIZI MAKANAN</th>
              <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-black whitespace-nowrap ${isPrint ? "" : "w-[58px] min-w-[58px]"}`} style={isPrint ? { width: '3.5%' } : undefined}>BDD (%)</th>
              <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-black whitespace-nowrap ${isPrint ? "" : "w-[68px] min-w-[68px]"}`} style={isPrint ? { width: '4%' } : undefined}>BK (g)</th>
              <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-black leading-tight ${isPrint ? "" : "w-[68px] min-w-[68px]"}`} style={isPrint ? { width: '4%' } : undefined}>Jumlah<br/>Manfaat</th>
              <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-black whitespace-nowrap ${isPrint ? "" : "w-[76px] min-w-[76px]"}`} style={isPrint ? { width: '4.5%' } : undefined}>Gram (g)</th>
              <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-black whitespace-nowrap ${isPrint ? "" : "w-[76px] min-w-[76px]"}`} style={isPrint ? { width: '4.5%' } : undefined}>Kg (kg)</th>
              {(() => {
                const dynHdr = deriveDynamicUnitHeaders(items, headerPotong, headerEkor);
                return (
                  <>
                    <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-black whitespace-nowrap bg-[#92D050] ${isPrint ? "" : "w-[74px] min-w-[74px]"}`} style={isPrint ? { width: '4.2%' } : undefined} title={dynHdr.isDynamic ? "Judul otomatis dari satuan bahan yang dipilih" : "Ubah judul kolom satuan 1"}>
                      {isPrint || dynHdr.isDynamic ? (
                        <span className="uppercase text-[10px] leading-tight block whitespace-normal">{dynHdr.h1}</span>
                      ) : (
                        <input
                          type="text"
                          disabled={isLocked}
                          value={headerPotong}
                          onChange={(e) => {
                            setHeaderPotong(e.target.value);
                            writeScopedWorkspaceStorage("fc_header_potong", e.target.value, userUid);
                          }}
                          className="w-full text-center bg-[#92D050] border-0 hover:bg-[#86c145] focus:bg-white font-black p-0.5 rounded text-slate-950 uppercase text-[11px] focus:ring-1 focus:ring-slate-600 disabled:cursor-not-allowed disabled:opacity-80"
                          title="Ubah judul kolom Potong"
                        />
                      )}
                    </th>
                    <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-black whitespace-nowrap bg-[#92D050] ${isPrint ? "" : "w-[74px] min-w-[74px]"}`} style={isPrint ? { width: '4.2%' } : undefined} title={dynHdr.isDynamic ? "Judul otomatis dari satuan bahan yang dipilih" : "Ubah judul kolom satuan 2"}>
                      {isPrint || dynHdr.isDynamic ? (
                        <span className="uppercase text-[10px] leading-tight block whitespace-normal">{dynHdr.h2}</span>
                      ) : (
                        <input
                          type="text"
                          disabled={isLocked}
                          value={headerEkor}
                          onChange={(e) => {
                            setHeaderEkor(e.target.value);
                            writeScopedWorkspaceStorage("fc_header_ekor", e.target.value, userUid);
                          }}
                          className="w-full text-center bg-[#92D050] border-0 hover:bg-[#86c145] focus:bg-white font-black p-0.5 rounded text-slate-950 uppercase text-[11px] focus:ring-1 focus:ring-slate-600 disabled:cursor-not-allowed disabled:opacity-80"
                          title="Ubah judul kolom Ekor"
                        />
                      )}
                    </th>
                  </>
                );
              })()}
              <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-black bg-[#92D050] text-[11px] leading-tight select-none ${isPrint ? "" : "w-[80px] min-w-[80px]"}`} style={isPrint ? { width: '4.5%' } : undefined}>
                Buffer<br/><span className="text-[10px] font-bold">({currentDayData.bufferPct ?? 2.5}%)</span>
              </th>
              <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-black bg-[#92D050] text-[11px] leading-tight select-none ${isPrint ? "" : "w-[90px] min-w-[90px]"}`} style={isPrint ? { width: '5.5%' } : undefined}>
                Jumlah +<br/>Buffer
              </th>
              <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-extrabold ${isPrint ? "" : "w-[130px] min-w-[130px]"}`} style={isPrint ? { width: '7.5%' } : undefined}>Harga Satuan</th>
              <th rowSpan={2} className={`p-1 border border-black border-r-2 border-r-slate-950 text-center text-slate-950 font-extrabold ${isPrint ? "" : "w-[136px] min-w-[136px]"}`} style={isPrint ? { width: '8.5%' } : undefined}>Harga Total</th>
              {!isPrint && <th rowSpan={2} className="p-1 border border-black border-l-2 border-l-slate-950 text-center text-rose-800 w-[44px] min-w-[44px] no-print">Aksi</th>}
            </tr>
            <tr>
              <th className={`p-1 border border-black text-center bg-[#D8E4BC] text-slate-950 font-bold ${isPrint ? "" : "w-[54px] min-w-[54px]"}`} style={isPrint ? { width: '3.5%' } : undefined}>ENERGI (Kal)</th>
              <th className={`p-1 border border-black text-center bg-[#D8E4BC] text-slate-950 font-bold ${isPrint ? "" : "w-[56px] min-w-[56px]"}`} style={isPrint ? { width: '3.5%' } : undefined}>Protein (g)</th>
              <th className={`p-1 border border-black text-center bg-[#D8E4BC] text-slate-950 font-bold ${isPrint ? "" : "w-[56px] min-w-[56px]"}`} style={isPrint ? { width: '3.5%' } : undefined}>LEMAK (g)</th>
              <th className={`p-1 border border-black text-center bg-[#D8E4BC] text-slate-950 font-bold ${isPrint ? "" : "w-[56px] min-w-[56px]"}`} style={isPrint ? { width: '3.5%' } : undefined}>KH (g)</th>
              <th className={`p-1 border border-black text-center bg-[#D8E4BC] text-slate-950 font-bold ${isPrint ? "" : "w-[56px] min-w-[56px]"}`} style={isPrint ? { width: '3.5%' } : undefined}>SERAT (g)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-black text-[11px] text-slate-900 bg-white">
            {items.length === 0 ? (
              <tr>
                <td colSpan={isPrint ? 21 : 22} className="p-6 text-center text-slate-400 italic bg-slate-50 border border-black">
                  Belum ada bahan makanan yang diinput untuk porsi {porsi}.
                </td>
              </tr>
            ) : (
              items.map((b, idx) => (
                <tr key={b.id} className="hover:bg-slate-50/50">
                  {idx === 0 && (
                    <td rowSpan={items.length} className={`p-1 border border-black text-center font-extrabold bg-[#E2EFDA] align-middle text-[10px] uppercase leading-snug w-[110px] min-w-[110px] ${isPrint ? "" : "max-w-[110px] md:sticky md:left-0 md:z-10 md:shadow-[inset_-1px_0_0_#000,inset_1px_0_0_#000,inset_0_-1px_0_#000]"}`}>
                      {isPrint ? (
                        <span className="block p-1 text-[10px] font-extrabold text-slate-950 uppercase leading-snug whitespace-normal break-words">{kriteriaPmText}</span>
                      ) : (
                        <AutoExpandTextarea
                          disabled={isLocked}
                          value={kriteriaPmText}
                          onChange={(e) => saveCustomKriteriaLabel(labelKey, e.target.value)}
                          className="w-full text-center bg-transparent border-0 font-extrabold text-[10px] uppercase leading-snug focus:ring-1 focus:ring-indigo-500 p-1 resize-none overflow-hidden whitespace-pre-wrap break-words disabled:cursor-not-allowed"
                          placeholder="Edit Kriteria PM..."
                        />
                      )}
                    </td>
                  )}
                  {idx === 0 && (
                    <td rowSpan={items.length} className={`p-1.5 border border-black text-center font-bold bg-[#F2F2F2] align-middle text-[10px] leading-snug whitespace-normal break-words text-slate-950 ${isPrint ? "w-[110px] min-w-[110px]" : "w-[140px] min-w-[140px] max-w-[140px] md:sticky md:left-[110px] md:z-10 md:shadow-[inset_-1px_0_0_#000,inset_0_-1px_0_#000]"}`}>
                      {namaMenuHariIni || ""}
                    </td>
                  )}
                  <td className={`p-1 border border-black font-semibold w-[160px] min-w-[160px] text-center ${isPrint ? "" : "max-w-[160px] bg-white sticky left-0 md:left-[250px] z-10 shadow-[inset_-2px_0_0_#000,inset_1px_0_0_#000,inset_0_-1px_0_#000,3px_0_6px_-2px_rgba(15,23,42,0.18)]"}`}>
                    {isPrint ? (
                      <span className="p-0.5 block text-xs font-bold text-slate-950 text-center">{b.nama}</span>
                    ) : (
                      <div className="flex items-center gap-1.5 justify-center">
                        <div className="flex-1 min-w-0">
                          <SearchableTkpiDropdown
                            id={`fc-select-tkpi-${porsi}-${idx}`}
                            tkpiList={tkpiList}
                            selectedValue={currentDayData[porsi === "besar" ? "porsiBesarBahan" : "porsiKecilBahan"][idx]?.tkpiId || ""}
                            onChange={(val) => handleRowChange(porsi, idx, "tkpiId", val)}
                            minimal
                          />
                        </div>
                        <button
                          type="button"
                          disabled={isLocked}
                          onClick={() => removeIngredientRow(porsi, b.id, idx)}
                          className="p-1 bg-rose-50 hover:bg-rose-100 disabled:opacity-40 disabled:cursor-not-allowed text-rose-600 rounded-lg transition hover:scale-105 active:scale-95 shrink-0 no-print"
                          title="Hapus Bahan Makanan Ini"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </td>
                  <td className={`p-1 border border-black text-center w-[76px] min-w-[76px] ${bbHighlight ? "bg-amber-50 ring-1 ring-inset ring-amber-400" : ""}`}>
                    {isPrint ? (
                      <span className="font-mono font-bold text-slate-950 text-xs text-center">{formatDecimalDisplay(b.beratBB) || "0"}</span>
                    ) : (
                      <DecimalInput
                        id={`fc-input-bb-${porsi}-${idx}`}
                        disabled={isLocked}
                        value={currentDayData[porsi === "besar" ? "porsiBesarBahan" : "porsiKecilBahan"][idx]?.beratBB}
                        onValueChange={(val) => handleRowChange(porsi, idx, "beratBB", val)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            const nextEl = document.getElementById(`fc-input-bb-${porsi}-${idx + 1}`) as HTMLInputElement | null;
                            if (nextEl) {
                              nextEl.focus();
                              nextEl.select();
                            }
                          }
                        }}
                        className={`w-full text-center border-0 font-mono font-bold px-1 py-0.5 text-slate-950 text-xs tabular-nums rounded focus:outline-none focus:ring-1 focus:ring-indigo-500 disabled:cursor-not-allowed ${bbHighlight ? "bg-amber-100/80 focus:bg-white focus:ring-2 focus:ring-amber-500" : "bg-transparent"}`}
                      />
                    )}
                  </td>
                  <td className="p-1 border border-black text-center w-[56px] min-w-[56px]">
                    {isPrint ? (
                      <span className="text-slate-950 text-xs text-center">{b.urt}</span>
                    ) : (
                      <input
                        id={`fc-input-urt-${porsi}-${idx}`}
                        type="text"
                        disabled={isLocked}
                        value={currentDayData[porsi === "besar" ? "porsiBesarBahan" : "porsiKecilBahan"][idx]?.urt || ""}
                        onChange={(e) => handleRowChange(porsi, idx, "urt", e.target.value)}
                        placeholder="Opsional"
                        title="Kolom URT bersifat opsional dan tidak memengaruhi persentase kerja"
                        className="w-full text-center bg-transparent border-0 p-0 text-slate-950 text-xs placeholder:text-[9px] placeholder:text-slate-400 disabled:cursor-not-allowed"
                      />
                    )}
                  </td>
                  <td className="p-1 border border-black text-center font-mono text-slate-950 font-semibold bg-slate-50/30 w-[54px] min-w-[54px] text-xs">{b.energi.toFixed(1)}</td>
                  <td className="p-1 border border-black text-center font-mono text-slate-950 font-semibold bg-slate-50/30 w-[56px] min-w-[56px] text-xs">{b.protein.toFixed(1)}</td>
                  <td className="p-1 border border-black text-center font-mono text-slate-950 font-semibold bg-slate-50/30 w-[56px] min-w-[56px] text-xs">{b.lemak.toFixed(1)}</td>
                  <td className="p-1 border border-black text-center font-mono text-slate-950 font-semibold bg-slate-50/30 w-[56px] min-w-[56px] text-xs">{b.kh.toFixed(1)}</td>
                  <td className="p-1 border border-black text-center font-mono text-slate-950 font-semibold bg-slate-50/30 w-[56px] min-w-[56px] text-xs">{b.serat.toFixed(1)}</td>
                  
                  <td className="p-1 border border-black text-center w-[56px] min-w-[56px]">
                    {isPrint ? (
                      <span className="font-mono font-bold text-slate-950 text-xs">{b.bdd}%</span>
                    ) : (
                      <EditableBddCell
                        value={b.bdd}
                        disabled={isLocked}
                        isCustom={currentDayData[porsi === "besar" ? "porsiBesarBahan" : "porsiKecilBahan"][idx]?.bdd !== undefined}
                        onChange={(newVal) => handleRowChange(porsi, idx, "bdd", newVal)}
                      />
                    )}
                  </td>
                  <td className="p-1 border border-black text-center font-mono text-indigo-955 font-bold bg-[#E6F0FA]/20 w-[64px] min-w-[64px] text-slate-950 text-xs">{b.beratKotor.toFixed(1)}</td>
                  
                  {idx === 0 && (
                    <td rowSpan={items.length} className="p-1 border border-black text-center font-extrabold bg-[#FFF2CC] align-middle font-mono w-[64px] min-w-[64px] text-slate-950 text-xs">
                      {isPrint ? (
                        <span className="font-mono font-extrabold text-slate-950 text-xs">{recipientCount}</span>
                      ) : (
                        <input
                          type="number"
                          min="0"
                          disabled={isLocked}
                          value={
                            porsi === "besar"
                              ? (currentDayData.customPmBesarCount !== undefined ? currentDayData.customPmBesarCount : recipientCount)
                              : (currentDayData.customPmKecilCount !== undefined ? currentDayData.customPmKecilCount : recipientCount)
                          }
                          onChange={(e) => {
                            const raw = e.target.value;
                            const val = raw === "" ? undefined : Math.max(0, Number(raw));
                            if (porsi === "besar") {
                              updateDayData({ ...currentDayData, customPmBesarCount: val });
                            } else {
                              updateDayData({ ...currentDayData, customPmKecilCount: val });
                            }
                          }}
                          className="w-full text-center bg-transparent border-0 font-mono font-extrabold p-0.5 text-slate-950 text-xs focus:bg-white focus:ring-1 focus:ring-amber-500 rounded cursor-pointer hover:bg-amber-100/60"
                          title="Klik untuk mengedit atau menghapus/mengubah Jumlah Penerima Manfaat"
                        />
                      )}
                    </td>
                  )}
                  
                  <td className="p-1 border border-black text-center font-mono text-slate-950 w-[72px] min-w-[72px] font-semibold text-xs">{b.totalKebutuhanGram.toFixed(1)}</td>
                  <td className="p-1 border border-black text-center font-mono font-bold text-slate-950 w-[72px] min-w-[72px] text-xs">{b.totalKebutuhanKg.toFixed(1)}</td>
                  
                   <td className="p-1 border border-black text-center w-[68px] min-w-[68px]">
                    {isPrint ? (
                      <span className="font-mono text-slate-950">{b.potong || "-"}</span>
                    ) : (
                      <div className="relative group/calc flex items-center justify-center h-full w-full">
                        <input
                          type="text"
                          value={currentDayData[porsi === "besar" ? "porsiBesarBahan" : "porsiKecilBahan"][idx]?.potong ?? ""}
                          onChange={(e) => handleRowChange(porsi, idx, "potong", e.target.value)}
                          className="w-full text-center bg-white border border-slate-900 rounded-lg font-mono font-bold text-xs p-1 focus:ring-2 focus:ring-indigo-600 focus:outline-none shadow-2xs"
                        />
                        <button
                          type="button"
                          onClick={() => openCalculator(porsi, idx, "potong", String(currentDayData[porsi === "besar" ? "porsiBesarBahan" : "porsiKecilBahan"][idx]?.potong ?? ""), b.nama)}
                          className="absolute right-0.5 top-1/2 -translate-y-1/2 opacity-0 group-hover/calc:opacity-100 focus:opacity-100 bg-white hover:bg-slate-100 border border-slate-300 shadow-xs px-1 py-0.5 rounded text-[10px] text-slate-600 z-10 transition-opacity"
                          title={`Hitung Potong - ${b.nama}`}
                        >
                          🧮
                        </button>
                      </div>
                    )}
                  </td>
                  <td className="p-1 border border-black text-center w-[68px] min-w-[68px]">
                    {isPrint ? (
                      <span className="font-mono text-slate-950">{b.ekor || "-"}</span>
                    ) : (
                      <div className="relative group/calc flex items-center justify-center h-full w-full">
                        <input
                          type="text"
                          value={currentDayData[porsi === "besar" ? "porsiBesarBahan" : "porsiKecilBahan"][idx]?.ekor ?? ""}
                          onChange={(e) => handleRowChange(porsi, idx, "ekor", e.target.value)}
                          className="w-full text-center bg-white border border-slate-900 rounded-lg font-mono font-bold text-xs p-1 focus:ring-2 focus:ring-indigo-600 focus:outline-none shadow-2xs"
                        />
                        <button
                          type="button"
                          onClick={() => openCalculator(porsi, idx, "ekor", String(currentDayData[porsi === "besar" ? "porsiBesarBahan" : "porsiKecilBahan"][idx]?.ekor ?? ""), b.nama)}
                          className="absolute right-0.5 top-1/2 -translate-y-1/2 opacity-0 group-hover/calc:opacity-100 focus:opacity-100 bg-white hover:bg-slate-100 border border-slate-300 shadow-xs px-1 py-0.5 rounded text-[10px] text-slate-600 z-10 transition-opacity"
                          title={`Hitung Ekor - ${b.nama}`}
                        >
                          🧮
                        </button>
                      </div>
                    )}
                  </td>
                  <td
                    onClick={() => !isPrint && openBufferConfig(porsi, idx, b)}
                    className={`p-1 border border-black text-center w-[80px] min-w-[80px] bg-slate-50/50 ${!isPrint ? "cursor-pointer hover:bg-indigo-50/70 transition-all group/buffer" : ""}`}
                    title={!isPrint ? "Klik untuk memilih basis Buffer (Kg, Potong, Ekor)" : undefined}
                  >
                    <div className="flex flex-col items-center justify-center h-full min-h-[36px]">
                      <span className="font-mono text-slate-950 text-xs font-semibold">
                        {typeof b.buah === "number" && b.buah >= 0 ? b.buah.toFixed(1) : "-"}
                      </span>
                      {!isPrint && (
                        <span className="text-[8px] text-indigo-600 font-extrabold uppercase tracking-wider block leading-none mt-0.5 opacity-70 group-hover/buffer:opacity-100 transition-opacity">
                          {b.bufferBase === "kg" ? "KG" : b.bufferBase === "potong" ? "Ptg" : b.bufferBase === "ekor" ? "Ekr" : b.bufferBase === "custom" ? "Cust" : "Auto"} ⚙️
                        </span>
                      )}
                    </div>
                  </td>
                  <td
                    onClick={() => !isPrint && openBufferConfig(porsi, idx, b)}
                    className={`p-1 border border-black text-center w-[90px] min-w-[90px] bg-[#E6F0FA]/30 ${!isPrint ? "cursor-pointer hover:bg-indigo-50/70 transition-all group/jumlah" : ""}`}
                    title={!isPrint ? "Klik untuk mengatur rumus Jumlah + Buffer" : undefined}
                  >
                    <div className="flex flex-col items-center justify-center h-full min-h-[36px]">
                      <span className="font-mono text-slate-950 text-xs font-bold text-indigo-950">
                        {typeof b.butir === "number" && b.butir >= 0 ? b.butir.toFixed(1) : "-"}
                      </span>
                      {!isPrint && (
                        <span className="text-[8px] text-indigo-700 font-extrabold uppercase tracking-wider block leading-none mt-0.5 opacity-70 group-hover/jumlah:opacity-100 transition-opacity">
                          {(() => {
                            const val = b.jumlahBufferChoice || "auto";
                            if (val === "auto") return "Auto";
                            if (val === "kg_with") return "KG + Buf";
                            if (val === "kg_without") return "KG Saja";
                            if (val === "potong_with") return "Ptg + Buf";
                            if (val === "potong_without") return "Ptg Saja";
                            if (val === "ekor_with") return "Ekr + Buf";
                            if (val === "ekor_without") return "Ekr Saja";
                            if (val === "custom_with") return "Cust + Buf";
                            if (val === "custom_without") return "Cust Saja";
                            return val;
                          })()} ⚙️
                        </span>
                      )}
                    </div>
                  </td>
                  
                  <td className="p-1 border border-black text-center w-[130px] min-w-[130px]">
                    {isPrint ? (
                      b.hargaSatuan > 0 ? (
                        <div className="flex items-center justify-between px-1 w-full font-mono text-xs font-bold text-slate-950">
                          <span className="text-slate-500">Rp</span>
                          <span>{formatRupiah(b.hargaSatuan).replace("Rp", "").trim()}</span>
                        </div>
                      ) : (
                        <div className="px-1 w-full h-4" />
                      )
                    ) : (
                      <div className="flex items-center justify-center gap-1 w-full">
                        <div className="flex items-center gap-1 bg-white/50 px-1 rounded border border-slate-200 w-full max-w-[84px]">
                          <span className="text-[10px] font-bold text-slate-400">Rp</span>
                          <input
                            id={`fc-input-price-${porsi}-${idx}`}
                            type="text"
                            inputMode="numeric"
                            value={
                              (currentDayData[porsi === "besar" ? "porsiBesarBahan" : "porsiKecilBahan"][idx]?.hargaSatuan || 0) > 0
                                ? formatThousandSeparator(currentDayData[porsi === "besar" ? "porsiBesarBahan" : "porsiKecilBahan"][idx]?.hargaSatuan)
                                : ""
                            }
                            onChange={(e) => handleRowChange(porsi, idx, "hargaSatuan", parseThousandSeparator(e.target.value))}
                            className="w-full text-right bg-transparent border-0 font-mono font-bold p-0 focus:ring-0 text-slate-950 text-xs"
                          />
                        </div>
                        <PriceCalculatorPopover
                          initialValue={currentDayData[porsi === "besar" ? "porsiBesarBahan" : "porsiKecilBahan"][idx]?.hargaSatuan || 0}
                          onApply={(val) => handleRowChange(porsi, idx, "hargaSatuan", val)}
                          placeholder="Hitung Harga Satuan"
                          ingredientName={b.nama}
                        />
                      </div>
                    )}
                  </td>
                  <td className="p-1 border border-black border-r-2 border-r-slate-950 text-center w-[136px] min-w-[136px]">
                    <div className="flex items-center justify-between px-1 w-full h-full">
                      <span className="text-slate-500 text-[10px] font-bold">Rp</span>
                      <div className="flex items-center gap-1 font-mono text-xs font-bold text-slate-950 whitespace-nowrap">
                        <span>{formatRupiah(b.hargaTotal).replace("Rp", "").trim()}</span>
                      </div>
                    </div>
                  </td>
                  {!isPrint && (
                    <td className="p-1 border border-black border-l-2 border-l-slate-950 text-center w-[44px] min-w-[44px] no-print">
                      <button
                        id={`fc-btn-del-${porsi}-${idx}`}
                        type="button"
                        onClick={() => removeIngredientRow(porsi, b.id, idx)}
                        className="p-0.5 text-slate-400 hover:text-rose-600 rounded"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
          
          <tfoot className="border border-black font-semibold text-slate-950 text-xs text-center">
            {/* ROW 1: KANDUNGAN GIZI + JUMLAH */}
            <tr className="border border-black">
              {/* Left Part: Kandungan Gizi (cols 1-10) */}
              <td colSpan={5} className="p-1.5 border border-black font-extrabold text-black uppercase bg-[#92D050] text-center">
                KANDUNGAN GIZI
              </td>
              <td className="p-1.5 border border-black text-center font-mono font-extrabold text-black w-[54px] min-w-[54px] bg-[#92D050]">
                {sumEnergi.toFixed(1)}
              </td>
              <td className="p-1.5 border border-black text-center font-mono font-extrabold text-black w-[56px] min-w-[56px] bg-[#92D050]">
                {sumProtein.toFixed(1)}
              </td>
              <td className="p-1.5 border border-black text-center font-mono font-extrabold text-black w-[56px] min-w-[56px] bg-[#92D050]">
                {sumLemak.toFixed(1)}
              </td>
              <td className="p-1.5 border border-black text-center font-mono font-extrabold text-black w-[56px] min-w-[56px] bg-[#92D050]">
                {sumKH.toFixed(1)}
              </td>
              <td className="p-1.5 border border-black text-center font-mono font-extrabold text-black w-[56px] min-w-[56px] bg-[#92D050]">
                {sumSerat.toFixed(1)}
              </td>

              {/* Right Part: JUMLAH (cols 11-22) */}
              <td colSpan={10} className="p-1.5 border border-black border-r-2 border-r-slate-950 text-right pr-4 uppercase text-slate-950 font-black bg-[#BFBFBF]">
                JUMLAH
              </td>
              <td className="p-1 border border-black border-l-2 border-l-slate-950 border-r-2 border-r-slate-950 bg-[#BFBFBF]">
                <div className="flex items-center justify-between px-1 w-full font-mono text-xs font-black text-slate-950">
                  <span className="text-slate-600 font-black">Rp</span>
                  <span className="font-black">{formatRupiah(totalBahanCost).replace("Rp", "").trim()}</span>
                </div>
              </td>
              {!isPrint && (
                <td className="p-1 border border-black border-l-2 border-l-slate-950 bg-[#BFBFBF] no-print"></td>
              )}
            </tr>

            {/* ROW 2: KEBUTUHAN RUJUKAN AKG + (BUMBU 10% OR HARGA PER PORSI) */}
            <tr className="border border-black">
              {/* Left Part: Rujukan AKG (cols 1-10) */}
              <td colSpan={5} className="p-1.5 border border-black font-extrabold text-black uppercase bg-[#92D050] text-center">
                KEBUTUHAN RUJUKAN AKG PORSI {porsi === "besar" ? "BESAR" : "KECIL"}
              </td>
              
              {/* ENERGI */}
              <td className="p-1 border border-black text-center font-mono font-bold text-black w-[58px] min-w-[58px] bg-[#92D050]">
                {isPrint ? (
                  <span>{targetEnergi > 0 ? targetEnergi.toFixed(1) : "-"}</span>
                ) : (
                  <DecimalInput
                    placeholder=""
                    value={targetEnergi > 0 ? Number(targetEnergi.toFixed(1)) : 0}
                    onValueChange={(val) => handleAkgValChange(porsi, "energi", val, "custom")}
                    className="w-full text-center bg-[#C6E0B4] hover:bg-white focus:bg-white border border-emerald-700/40 focus:ring-2 focus:ring-indigo-600 font-mono font-extrabold px-0.5 py-0.5 rounded-md text-slate-900 text-[11px] tabular-nums shadow-2xs transition-all"
                  />
                )}
              </td>

              {/* PROTEIN */}
              <td className="p-1 border border-black text-center font-mono font-bold text-black w-[58px] min-w-[58px] bg-[#92D050]">
                {isPrint ? (
                  <span>{targetProtein > 0 ? targetProtein.toFixed(1) : "-"}</span>
                ) : (
                  <DecimalInput
                    placeholder=""
                    value={targetProtein > 0 ? Number(targetProtein.toFixed(1)) : 0}
                    onValueChange={(val) => handleAkgValChange(porsi, "protein", val, "custom")}
                    className="w-full text-center bg-[#C6E0B4] hover:bg-white focus:bg-white border border-emerald-700/40 focus:ring-2 focus:ring-indigo-600 font-mono font-extrabold px-0.5 py-0.5 rounded-md text-slate-900 text-[11px] tabular-nums shadow-2xs transition-all"
                  />
                )}
              </td>

              {/* LEMAK */}
              <td className="p-1 border border-black text-center font-mono font-bold text-black w-[58px] min-w-[58px] bg-[#92D050]">
                {isPrint ? (
                  <span>{targetLemak > 0 ? targetLemak.toFixed(1) : "-"}</span>
                ) : (
                  <DecimalInput
                    placeholder=""
                    value={targetLemak > 0 ? Number(targetLemak.toFixed(1)) : 0}
                    onValueChange={(val) => handleAkgValChange(porsi, "lemak", val, "custom")}
                    className="w-full text-center bg-[#C6E0B4] hover:bg-white focus:bg-white border border-emerald-700/40 focus:ring-2 focus:ring-indigo-600 font-mono font-extrabold px-0.5 py-0.5 rounded-md text-slate-900 text-[11px] tabular-nums shadow-2xs transition-all"
                  />
                )}
              </td>

              {/* KH */}
              <td className="p-1 border border-black text-center font-mono font-bold text-black w-[58px] min-w-[58px] bg-[#92D050]">
                {isPrint ? (
                  <span>{targetKH > 0 ? targetKH.toFixed(1) : "-"}</span>
                ) : (
                  <DecimalInput
                    placeholder=""
                    value={targetKH > 0 ? Number(targetKH.toFixed(1)) : 0}
                    onValueChange={(val) => handleAkgValChange(porsi, "kh", val, "custom")}
                    className="w-full text-center bg-[#C6E0B4] hover:bg-white focus:bg-white border border-emerald-700/40 focus:ring-2 focus:ring-indigo-600 font-mono font-extrabold px-0.5 py-0.5 rounded-md text-slate-900 text-[11px] tabular-nums shadow-2xs transition-all"
                  />
                )}
              </td>

              {/* SERAT (Kosong default, manual langsung) */}
              <td className="p-1 border border-black text-center font-mono font-bold text-black w-[58px] min-w-[58px] bg-[#92D050]">
                {isPrint ? (
                  <span>{targetSerat > 0 ? targetSerat.toFixed(1) : ""}</span>
                ) : (
                  <DecimalInput
                    placeholder="-"
                    value={targetSerat > 0 ? Number(targetSerat.toFixed(1)) : 0}
                    onValueChange={(val) => handleAkgValChange(porsi, "serat", val, "custom")}
                    title="Serat tidak memiliki rujukan AKG standar; isi manual jika diperlukan"
                    className="w-full text-center bg-[#C6E0B4] hover:bg-white focus:bg-white border border-emerald-700/40 focus:ring-2 focus:ring-indigo-600 font-mono font-extrabold px-0.5 py-0.5 rounded-md text-slate-900 placeholder:text-slate-600/60 text-[11px] tabular-nums shadow-2xs transition-all"
                  />
                )}
              </td>

              {planningMode === "all_ingredients" ? (
                <>
                  {/* Right Part: HARGA PER PORSI (cols 11-22) */}
                  <td colSpan={10} className="p-1.5 border border-black border-r-2 border-r-slate-950 text-right pr-4 uppercase text-slate-950 font-black bg-[#A9D08E]">
                    HARGA PER PORSI
                  </td>
                  <td className={`p-1 border border-black border-l-2 border-l-slate-950 border-r-2 border-r-slate-950 ${calculatedCostPerPorsi > targetPrice ? "bg-[#FF0000]" : "bg-[#00B050]"}`}>
                    <div className="flex items-center justify-between px-1 w-full font-mono text-xs font-black text-slate-950 print:text-black">
                      <span className="text-slate-950 print:text-black font-black">Rp</span>
                      <span className="font-black text-slate-950 print:text-black">{formatRupiah(calculatedCostPerPorsi).replace("Rp", "").trim()}</span>
                    </div>
                  </td>
                  {!isPrint && (
                    <td className={`p-1 border border-black border-l-2 border-l-slate-950 no-print ${calculatedCostPerPorsi > targetPrice ? "bg-[#FF0000]" : "bg-[#00B050]"}`}></td>
                  )}
                </>
              ) : (
                <>
                  {/* Right Part: BUMBU CUSTOM % (cols 11-22) */}
                  <td colSpan={10} className="p-1.5 border border-black border-r-2 border-r-slate-950 text-right pr-4 uppercase text-slate-950 font-black bg-[#FFFF00]">
                    BUMBU {activeBumbuPct}%
                  </td>
                  <td className="p-1 border border-black border-l-2 border-l-slate-950 border-r-2 border-r-slate-950 bg-[#FFFF00]">
                    <div className="flex items-center justify-between px-1 w-full font-mono text-xs font-black text-slate-950">
                      <span className="text-slate-600 font-black">Rp</span>
                      <span className="font-black">{formatRupiah(bumbuCost).replace("Rp", "").trim()}</span>
                    </div>
                  </td>
                  {!isPrint && (
                    <td className="p-1 border border-black border-l-2 border-l-slate-950 bg-[#FFFF00] no-print"></td>
                  )}
                </>
              )}
            </tr>

            {/* ROW 3: KEBUTUHAN 90-110% + (JUMLAH+BUMBU % OR BLANK) */}
            <tr className="border border-black">
              {/* Left Part: Kebutuhan 90-110% (cols 1-10) */}
              <td colSpan={5} className="p-1.5 border border-black font-extrabold text-black uppercase bg-[#92D050] text-center">
                KEBUTUHAN 90-110%
              </td>
              
              {[
                { val: pctEnergi, active: targetEnergi > 0 && !isNaN(pctEnergi) && isFinite(pctEnergi) },
                { val: pctProtein, active: targetProtein > 0 && !isNaN(pctProtein) && isFinite(pctProtein) },
                { val: pctLemak, active: targetLemak > 0 && !isNaN(pctLemak) && isFinite(pctLemak) },
                { val: pctKH, active: targetKH > 0 && !isNaN(pctKH) && isFinite(pctKH) },
                { val: pctSerat, active: targetSerat > 0 && !isNaN(pctSerat) && isFinite(pctSerat) },
              ].map((pctInfo, idx) => {
                const isOk = pctInfo.active && pctInfo.val >= 90 && pctInfo.val <= 110;
                const cellBg = pctInfo.active ? (isOk ? '#00B050' : '#FF0000') : '#E2EFDA';
                const cellText = pctInfo.active ? 'black' : '#64748B';
                return (
                  <td 
                    key={idx} 
                    className="p-1.5 border border-black text-center font-mono font-black" 
                    style={{ backgroundColor: cellBg, color: cellText }}
                  >
                    {pctInfo.active ? `${pctInfo.val.toFixed(0)}%` : "-"}
                  </td>
                );
              })}

              {planningMode === "all_ingredients" ? (
                <>
                  <td colSpan={10} className="p-1.5 border border-black bg-slate-50/10"></td>
                  <td className="p-1 border border-black bg-slate-50/10"></td>
                  {!isPrint && (
                    <td className="p-1 border border-black bg-slate-50/10 no-print"></td>
                  )}
                </>
              ) : (
                <>
                  {/* Right Part: JUMLAH+BUMBU % (cols 11-22) */}
                  <td colSpan={10} className="p-1.5 border border-black border-r-2 border-r-slate-950 text-right pr-3 uppercase text-slate-950 font-black bg-[#F8CBAD]">
                    {isPrint ? (
                      <span>JUMLAH+BUMBU {activeBumbuPct}%</span>
                    ) : (
                      <div className="flex items-center justify-end gap-2 flex-wrap">
                        <span>JUMLAH+BUMBU {activeBumbuPct}%</span>
                        <div
                          className="inline-flex items-center rounded-md border border-slate-900/20 bg-white/85 p-0.5 shadow-xs no-print"
                          role="group"
                          aria-label="Pilih Persentase Bumbu"
                        >
                          {[10, 5, 0].map((pct) => {
                            const isSelected = activeBumbuPct === pct;
                            return (
                              <button
                                key={pct}
                                type="button"
                                onClick={() => handleBumbuPctChange(pct)}
                                title={
                                  pct === 10
                                    ? "Bumbu 10% (Dasar)"
                                    : `Ubah persentase bumbu menjadi ${pct}%`
                                }
                                className={`px-2 py-0.5 rounded text-[10px] font-mono font-black transition cursor-pointer ${
                                  isSelected
                                    ? "bg-slate-950 text-white shadow-xs"
                                    : "text-slate-700 hover:bg-amber-100 hover:text-slate-950"
                                }`}
                              >
                                {pct}%
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </td>
                  <td className="p-1 border border-black border-l-2 border-l-slate-950 border-r-2 border-r-slate-950 bg-[#F8CBAD]">
                    <div className="flex items-center justify-between px-1 w-full font-mono text-xs font-black text-slate-950">
                      <span className="text-slate-600 font-black">Rp</span>
                      <span className="font-black">{formatRupiah(subtotalCost).replace("Rp", "").trim()}</span>
                    </div>
                  </td>
                  {!isPrint && (
                    <td className="p-1 border border-black border-l-2 border-l-slate-950 bg-[#F8CBAD] no-print"></td>
                  )}
                </>
              )}
            </tr>

            {/* ROW 4: HARGA PER PORSI */}
            {planningMode === "with_bumbu_10" && (
              <tr className="border border-black font-extrabold text-black">
                {/* Left Part: Empty (cols 1-10) */}
                <td colSpan={10} className="p-1.5 border border-black bg-slate-50/30"></td>

                {/* Right Part: HARGA PER PORSI (cols 11-22) */}
                <td colSpan={10} className="p-1.5 border border-black border-r-2 border-r-slate-950 text-right pr-4 uppercase text-slate-950 font-black bg-[#A9D08E]">
                  HARGA PER PORSI
                </td>
                <td className={`p-1 border border-black border-l-2 border-l-slate-950 border-r-2 border-r-slate-950 ${calculatedCostPerPorsi > targetPrice ? "bg-[#FF0000]" : "bg-[#00B050]"}`}>
                  <div className="flex items-center justify-between px-1 w-full font-mono text-xs font-black text-slate-950 print:text-black">
                    <span className="text-slate-950 print:text-black font-black">Rp</span>
                    <span className="font-black text-slate-950 print:text-black">{formatRupiah(calculatedCostPerPorsi).replace("Rp", "").trim()}</span>
                  </div>
                </td>
                {!isPrint && (
                  <td className={`p-1 border border-black border-l-2 border-l-slate-950 no-print ${calculatedCostPerPorsi > targetPrice ? "bg-[#FF0000]" : "bg-[#00B050]"}`}></td>
                )}
              </tr>
            )}
          </tfoot>
        </table>
      </div>
      {!isPrint &&
        renderOverBudgetNotice(
          porsi,
          porsi === "besar" ? "Porsi Besar" : "Porsi Kecil",
          calculatedCostPerPorsi,
          targetPrice,
          recipientCount,
          items
        )}
      </>
    );
  };

  const renderCategoryFoodCostTable = (entry: FoodCostCategoryEntry, isPrint: boolean) => {
    const calcInfo = categoryCalcResultsMap[entry.id];
    const items = calcInfo ? calcInfo.items : [];
    const totalBahanCost = calcInfo ? calcInfo.totalBahanCost : 0;
    const bumbuCost = calcInfo ? calcInfo.bumbuCost : 0;
    const subtotalCost = calcInfo ? calcInfo.subtotalCost : 0;
    const calculatedCostPerPorsi = calcInfo ? calcInfo.calculatedCostPerPorsi : 0;
    const recipientCount = calcInfo ? calcInfo.pmCount : getEntryEffectivePmCount(entry);
    const targetPrice = calcInfo ? calcInfo.targetPrice : (entry.porsi === "besar" ? activeTargetPriceBesar : activeTargetPriceKecil);
    const entryBuffer = entry.bufferPct !== undefined ? entry.bufferPct : (currentDayData.bufferPct ?? 2.5);

    const sumEnergi = items.reduce((acc, b) => acc + b.energi, 0);
    const sumProtein = items.reduce((acc, b) => acc + b.protein, 0);
    const sumLemak = items.reduce((acc, b) => acc + b.lemak, 0);
    const sumKH = items.reduce((acc, b) => acc + b.kh, 0);
    const sumSerat = items.reduce((acc, b) => acc + b.serat, 0);

    const targetEnergi = getCategoryEntryAkgTarget(entry, "energi");
    const targetProtein = getCategoryEntryAkgTarget(entry, "protein");
    const targetLemak = getCategoryEntryAkgTarget(entry, "lemak");
    const targetKH = getCategoryEntryAkgTarget(entry, "kh");
    const targetSerat = getCategoryEntryAkgTarget(entry, "serat");

    const pctEnergi = targetEnergi > 0 ? (sumEnergi / targetEnergi) * 100 : 0;
    const pctProtein = targetProtein > 0 ? (sumProtein / targetProtein) * 100 : 0;
    const pctLemak = targetLemak > 0 ? (sumLemak / targetLemak) * 100 : 0;
    const pctKH = targetKH > 0 ? (sumKH / targetKH) * 100 : 0;
    const pctSerat = targetSerat > 0 ? (sumSerat / targetSerat) * 100 : 0;

    const tableKey = `cat_${entry.id}`;
    const bbHighlight = !isPrint && Boolean(pastedHighlightMap[tableKey]);
    const kriteriaPmText = entry.kriteriaPm !== undefined ? entry.kriteriaPm : entry.title;
    const autoMenuName = resolveCategoryAutoMenuName(entry);
    const resolvedMenuText =
      entry.customMenuName !== undefined ? entry.customMenuName : autoMenuName;
    const isCustomMenuOverride = entry.customMenuName !== undefined;

    if (items.length === 0) {
      if (isPrint) {
        return (
          <div className="p-4 border border-black rounded-lg text-center text-xs font-bold text-slate-500 italic uppercase bg-slate-50">
            Tidak ada komponen bahan baku untuk kategori {entry.title} hari ini.
          </div>
        );
      }
      return (
        <div className="flex flex-col items-center justify-center p-7 bg-slate-50 border border-dashed border-slate-300 rounded-2xl space-y-3 text-center my-2">
          <div className="p-2.5 bg-indigo-50 text-indigo-500 rounded-full">
            <Layers className="w-5 h-5" />
          </div>
          <div>
            <h5 className="text-xs font-black text-slate-700 uppercase tracking-wide">
              Komponen Bahan Baku "{entry.title}" Masih Kosong
            </h5>
            <p className="text-[11px] text-slate-500 mt-1 max-w-md">
              Klik <strong>+ Tambah Bahan Baku</strong> untuk input manual, atau klik <strong>Tempel Isian</strong> / pilih di dropdown <strong>Salin dari...</strong> jika bahan &amp; uraiannya sama dengan Food Cost lain (Anda tinggal ubah BB).
            </p>
          </div>
        </div>
      );
    }

    return (
      <>
      <div className={isPrint ? "w-full border border-black rounded-lg shadow-xs overflow-hidden" : "relative overflow-x-auto border border-black rounded-lg shadow-xs [scrollbar-width:auto]"}>
        <table className={`w-full border-collapse border border-black font-sans text-center ${isPrint ? "table-fixed text-[9px] leading-tight" : "text-xs"}`} style={isPrint ? { tableLayout: 'fixed', width: '100%' } : { fontSize: '12px' }}>
          <thead className="bg-[#92D050] text-black font-bold uppercase border border-black text-center">
            <tr>
              <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-black whitespace-nowrap ${isPrint ? "" : "w-[110px] min-w-[110px] max-w-[110px] bg-[#92D050] md:sticky md:left-0 md:z-20 md:shadow-[inset_-1px_0_0_#000,inset_1px_0_0_#000,inset_0_-1px_0_#000]"}`} style={isPrint ? { width: '5.5%' } : undefined}>KRITERIA PM</th>
              <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-black whitespace-nowrap ${isPrint ? "" : "w-[140px] min-w-[140px] max-w-[140px] bg-[#92D050] md:sticky md:left-[110px] md:z-20 md:shadow-[inset_-1px_0_0_#000,inset_0_-1px_0_#000]"}`} style={isPrint ? { width: '5.5%' } : undefined}>MENU</th>
              <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-black whitespace-nowrap ${isPrint ? "" : "w-[160px] min-w-[160px] max-w-[160px] bg-[#92D050] sticky left-0 md:left-[250px] z-20 shadow-[inset_-2px_0_0_#000,inset_1px_0_0_#000,inset_0_-1px_0_#000,3px_0_6px_-2px_rgba(15,23,42,0.22)]"}`} style={isPrint ? { width: '10%' } : undefined}>BAHAN MAKANAN</th>
              <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-black whitespace-nowrap ${isPrint ? "" : "w-[76px] min-w-[76px]"} ${bbHighlight ? "bg-amber-300 ring-2 ring-inset ring-amber-600" : ""}`} style={isPrint ? { width: '4.2%' } : undefined}>
                BERAT (BB){bbHighlight && <span className="block text-[8px] font-black text-amber-950 normal-case">Ubah ↵</span>}
              </th>
              <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-black whitespace-nowrap ${isPrint ? "" : "w-[58px] min-w-[58px]"}`} style={isPrint ? { width: '3.5%' } : undefined} title="Kolom URT bersifat opsional dan tidak memengaruhi persentase kerja">
                {isPrint ? "URT" : <>URT<span className="block text-[8px] font-bold normal-case opacity-75">(Opsional)</span></>}
              </th>
              <th colSpan={5} className="p-1 border border-black text-center text-slate-950 font-black whitespace-nowrap bg-[#76933C] print:text-black">KOMPOSISI ZAT GIZI MAKANAN</th>
              <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-black whitespace-nowrap ${isPrint ? "" : "w-[58px] min-w-[58px]"}`} style={isPrint ? { width: '3.5%' } : undefined}>BDD (%)</th>
              <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-black whitespace-nowrap ${isPrint ? "" : "w-[68px] min-w-[68px]"}`} style={isPrint ? { width: '4%' } : undefined}>BK (g)</th>
              <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-black leading-tight ${isPrint ? "" : "w-[68px] min-w-[68px]"}`} style={isPrint ? { width: '4%' } : undefined}>Jumlah<br/>Manfaat</th>
              <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-black whitespace-nowrap ${isPrint ? "" : "w-[76px] min-w-[76px]"}`} style={isPrint ? { width: '4.5%' } : undefined}>Gram (g)</th>
              <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-black whitespace-nowrap ${isPrint ? "" : "w-[76px] min-w-[76px]"}`} style={isPrint ? { width: '4.5%' } : undefined}>Kg (kg)</th>
              {(() => {
                const dynHdr = deriveDynamicUnitHeaders(items, headerPotong, headerEkor);
                return (
                  <>
                    <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-black whitespace-nowrap bg-[#92D050] ${isPrint ? "" : "w-[74px] min-w-[74px]"}`} style={isPrint ? { width: '4.2%' } : undefined} title={dynHdr.isDynamic ? "Judul otomatis dari satuan bahan yang dipilih" : "Ubah judul kolom satuan 1"}>
                      {isPrint || dynHdr.isDynamic ? (
                        <span className="uppercase text-[10px] leading-tight block whitespace-normal">{dynHdr.h1}</span>
                      ) : (
                        <input
                          type="text"
                          disabled={isLocked}
                          value={headerPotong}
                          onChange={(e) => {
                            setHeaderPotong(e.target.value);
                            writeScopedWorkspaceStorage("fc_header_potong", e.target.value, userUid);
                          }}
                          className="w-full text-center bg-[#92D050] border-0 hover:bg-[#86c145] focus:bg-white font-black p-0.5 rounded text-slate-950 uppercase text-[11px] focus:ring-1 focus:ring-slate-600 disabled:cursor-not-allowed disabled:opacity-80"
                          title="Ubah judul kolom Potong"
                        />
                      )}
                    </th>
                    <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-black whitespace-nowrap bg-[#92D050] ${isPrint ? "" : "w-[74px] min-w-[74px]"}`} style={isPrint ? { width: '4.2%' } : undefined} title={dynHdr.isDynamic ? "Judul otomatis dari satuan bahan yang dipilih" : "Ubah judul kolom satuan 2"}>
                      {isPrint || dynHdr.isDynamic ? (
                        <span className="uppercase text-[10px] leading-tight block whitespace-normal">{dynHdr.h2}</span>
                      ) : (
                        <input
                          type="text"
                          disabled={isLocked}
                          value={headerEkor}
                          onChange={(e) => {
                            setHeaderEkor(e.target.value);
                            writeScopedWorkspaceStorage("fc_header_ekor", e.target.value, userUid);
                          }}
                          className="w-full text-center bg-[#92D050] border-0 hover:bg-[#86c145] focus:bg-white font-black p-0.5 rounded text-slate-950 uppercase text-[11px] focus:ring-1 focus:ring-slate-600 disabled:cursor-not-allowed disabled:opacity-80"
                          title="Ubah judul kolom Ekor"
                        />
                      )}
                    </th>
                  </>
                );
              })()}
              <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-black bg-[#92D050] text-[11px] leading-tight select-none ${isPrint ? "" : "w-[80px] min-w-[80px]"}`} style={isPrint ? { width: '4.5%' } : undefined}>
                Buffer<br/><span className="text-[10px] font-bold">({entryBuffer}%)</span>
              </th>
              <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-black bg-[#92D050] text-[11px] leading-tight select-none ${isPrint ? "" : "w-[90px] min-w-[90px]"}`} style={isPrint ? { width: '5.5%' } : undefined}>
                Jumlah +<br/>Buffer
              </th>
              <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-extrabold ${isPrint ? "" : "w-[130px] min-w-[130px]"}`} style={isPrint ? { width: '7.5%' } : undefined}>Harga Satuan</th>
              <th rowSpan={2} className={`p-1 border border-black border-r-2 border-r-slate-950 text-center text-slate-950 font-extrabold ${isPrint ? "" : "w-[136px] min-w-[136px]"}`} style={isPrint ? { width: '8.5%' } : undefined}>Harga Total</th>
              {!isPrint && <th rowSpan={2} className="p-1 border border-black border-l-2 border-l-slate-950 text-center text-rose-800 w-[44px] min-w-[44px] no-print">Aksi</th>}
            </tr>
            <tr>
              <th className={`p-1 border border-black text-center bg-[#D8E4BC] text-slate-950 font-bold ${isPrint ? "" : "w-[54px] min-w-[54px]"}`} style={isPrint ? { width: '3.5%' } : undefined}>ENERGI (Kal)</th>
              <th className={`p-1 border border-black text-center bg-[#D8E4BC] text-slate-950 font-bold ${isPrint ? "" : "w-[56px] min-w-[56px]"}`} style={isPrint ? { width: '3.5%' } : undefined}>Protein (g)</th>
              <th className={`p-1 border border-black text-center bg-[#D8E4BC] text-slate-950 font-bold ${isPrint ? "" : "w-[56px] min-w-[56px]"}`} style={isPrint ? { width: '3.5%' } : undefined}>LEMAK (g)</th>
              <th className={`p-1 border border-black text-center bg-[#D8E4BC] text-slate-950 font-bold ${isPrint ? "" : "w-[56px] min-w-[56px]"}`} style={isPrint ? { width: '3.5%' } : undefined}>KH (g)</th>
              <th className={`p-1 border border-black text-center bg-[#D8E4BC] text-slate-950 font-bold ${isPrint ? "" : "w-[56px] min-w-[56px]"}`} style={isPrint ? { width: '3.5%' } : undefined}>SERAT (g)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-black text-[11px] text-slate-900 bg-white">
            {items.map((b, idx) => (
              <tr key={b.id} className="hover:bg-slate-50/50">
                {idx === 0 && (
                  <td rowSpan={items.length} className={`p-1 border border-black text-center font-extrabold bg-[#E2EFDA] align-middle text-[10px] uppercase leading-snug w-[110px] min-w-[110px] ${isPrint ? "" : "max-w-[110px] md:sticky md:left-0 md:z-10 md:shadow-[inset_-1px_0_0_#000,inset_1px_0_0_#000,inset_0_-1px_0_#000]"}`}>
                    {isPrint ? (
                      <span className="block p-1 text-[10px] font-extrabold text-slate-950 uppercase leading-snug whitespace-normal break-words">{kriteriaPmText}</span>
                    ) : (
                      <AutoExpandTextarea
                        disabled={isLocked}
                        value={kriteriaPmText}
                        onChange={(e) => updateCategoryEntry(entry.id, (cur) => ({ ...cur, kriteriaPm: e.target.value }))}
                        className="w-full text-center bg-transparent border-0 font-extrabold text-[10px] uppercase leading-snug focus:ring-1 focus:ring-indigo-500 p-1 resize-none overflow-hidden whitespace-pre-wrap break-words disabled:cursor-not-allowed"
                        placeholder="Edit Kriteria PM..."
                      />
                    )}
                  </td>
                )}
                {idx === 0 && (
                  <td rowSpan={items.length} className={`p-1 border border-black text-center font-bold bg-[#F2F2F2] align-middle text-[10px] leading-snug whitespace-normal break-words text-slate-950 ${isPrint ? "w-[110px] min-w-[110px]" : "w-[140px] min-w-[140px] max-w-[140px] md:sticky md:left-[110px] md:z-10 md:shadow-[inset_-1px_0_0_#000,inset_0_-1px_0_#000]"}`}>
                    {isPrint ? (
                      <span className="block p-1 text-[10px] font-bold leading-snug text-slate-950 whitespace-normal break-words">
                        {resolvedMenuText || ""}
                      </span>
                    ) : (
                      <div className="flex flex-col items-center gap-1 w-full">
                        <AutoExpandTextarea
                          disabled={isLocked}
                          value={resolvedMenuText}
                          onChange={(e) =>
                            updateCategoryEntry(entry.id, (cur) => ({
                              ...cur,
                              customMenuName: e.target.value,
                            }))
                          }
                          className="w-full text-center bg-transparent hover:bg-white/70 focus:bg-white border-0 font-bold text-[10px] leading-snug text-slate-950 focus:ring-1 focus:ring-indigo-500 p-1 rounded resize-none overflow-hidden whitespace-pre-wrap break-words disabled:cursor-not-allowed"
                          placeholder={autoMenuName || ""}
                          title="Nama menu mengikuti Master Menu sesuai tanggal & kategori secara otomatis"
                        />
                        {isCustomMenuOverride && (
                          <button
                            type="button"
                            disabled={isLocked}
                            onClick={() =>
                              updateCategoryEntry(entry.id, (cur) => ({
                                ...cur,
                                customMenuName: undefined,
                              }))
                            }
                            className="px-1.5 py-0.5 rounded bg-indigo-50 hover:bg-indigo-100 disabled:opacity-50 disabled:cursor-not-allowed text-[9px] font-extrabold text-indigo-700 border border-indigo-200 transition cursor-pointer no-print"
                            title={
                              autoMenuName
                                ? `Ikuti Master Menu: "${autoMenuName}"`
                                : "Kembalikan sinkronisasi otomatis Master Menu"
                            }
                          >
                            Ikuti Master
                          </button>
                        )}
                      </div>
                    )}
                  </td>
                )}
                <td className={`p-1 border border-black font-semibold w-[160px] min-w-[160px] text-center ${isPrint ? "" : "max-w-[160px] bg-white sticky left-0 md:left-[250px] z-10 shadow-[inset_-2px_0_0_#000,inset_1px_0_0_#000,inset_0_-1px_0_#000,3px_0_6px_-2px_rgba(15,23,42,0.18)]"}`}>
                  {isPrint ? (
                    <span className="p-0.5 block text-xs font-bold text-slate-950 text-center">{b.nama}</span>
                  ) : (
                    <div className="flex items-center gap-1.5 justify-center">
                      <div className="flex-1 min-w-0">
                        <SearchableTkpiDropdown
                          id={`fc-select-tkpi-${tableKey}-${idx}`}
                          tkpiList={tkpiList}
                          selectedValue={entry.bahanList[idx]?.tkpiId || ""}
                          onChange={(val) => editIngredientInCategoryEntry(entry.id, idx, "tkpiId", val)}
                          minimal
                        />
                      </div>
                      <button
                        type="button"
                        disabled={isLocked}
                        onClick={() => removeIngredientFromCategoryEntry(entry.id, b.id, idx)}
                        className="p-1 bg-rose-50 hover:bg-rose-100 disabled:opacity-40 disabled:cursor-not-allowed text-rose-600 rounded-lg transition hover:scale-105 active:scale-95 shrink-0 no-print"
                        title="Hapus Bahan Makanan Ini"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </td>
                <td className={`p-1 border border-black text-center w-[76px] min-w-[76px] ${bbHighlight ? "bg-amber-50 ring-1 ring-inset ring-amber-400" : ""}`}>
                  {isPrint ? (
                    <span className="font-mono font-bold text-slate-950 text-xs text-center">{formatDecimalDisplay(b.beratBB) || "0"}</span>
                  ) : (
                    <DecimalInput
                      id={`fc-input-bb-${tableKey}-${idx}`}
                      disabled={isLocked}
                      value={entry.bahanList[idx]?.beratBB}
                      onValueChange={(val) => editIngredientInCategoryEntry(entry.id, idx, "beratBB", val)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          const nextEl = document.getElementById(`fc-input-bb-${tableKey}-${idx + 1}`) as HTMLInputElement | null;
                          if (nextEl) {
                            nextEl.focus();
                            nextEl.select();
                          }
                        }
                      }}
                      className={`w-full text-center border-0 font-mono font-bold px-1 py-0.5 text-slate-950 text-xs tabular-nums rounded focus:outline-none focus:ring-1 focus:ring-indigo-500 disabled:cursor-not-allowed ${bbHighlight ? "bg-amber-100/80 focus:bg-white focus:ring-2 focus:ring-amber-500" : "bg-transparent"}`}
                    />
                  )}
                </td>
                <td className="p-1 border border-black text-center w-[56px] min-w-[56px]">
                  {isPrint ? (
                    <span className="text-slate-950 text-xs text-center">{b.urt}</span>
                  ) : (
                    <input
                      id={`fc-input-urt-${tableKey}-${idx}`}
                      type="text"
                      disabled={isLocked}
                      value={entry.bahanList[idx]?.urt || ""}
                      onChange={(e) => editIngredientInCategoryEntry(entry.id, idx, "urt", e.target.value)}
                      placeholder="Opsional"
                      title="Kolom URT bersifat opsional dan tidak memengaruhi persentase kerja"
                      className="w-full text-center bg-transparent border-0 p-0 text-slate-950 text-xs placeholder:text-[9px] placeholder:text-slate-400 disabled:cursor-not-allowed"
                    />
                  )}
                </td>
                <td className="p-1 border border-black text-center font-mono text-slate-950 font-semibold bg-slate-50/30 w-[54px] min-w-[54px] text-xs">{b.energi.toFixed(1)}</td>
                <td className="p-1 border border-black text-center font-mono text-slate-950 font-semibold bg-slate-50/30 w-[56px] min-w-[56px] text-xs">{b.protein.toFixed(1)}</td>
                <td className="p-1 border border-black text-center font-mono text-slate-950 font-semibold bg-slate-50/30 w-[56px] min-w-[56px] text-xs">{b.lemak.toFixed(1)}</td>
                <td className="p-1 border border-black text-center font-mono text-slate-950 font-semibold bg-slate-50/30 w-[56px] min-w-[56px] text-xs">{b.kh.toFixed(1)}</td>
                <td className="p-1 border border-black text-center font-mono text-slate-950 font-semibold bg-slate-50/30 w-[56px] min-w-[56px] text-xs">{b.serat.toFixed(1)}</td>

                <td className="p-1 border border-black text-center w-[56px] min-w-[56px]">
                  {isPrint ? (
                    <span className="font-mono font-bold text-slate-950 text-xs">{b.bdd}%</span>
                  ) : (
                    <EditableBddCell
                      value={b.bdd}
                      disabled={isLocked}
                      isCustom={entry.bahanList[idx]?.bdd !== undefined}
                      onChange={(newVal) => editIngredientInCategoryEntry(entry.id, idx, "bdd", newVal)}
                    />
                  )}
                </td>
                <td className="p-1 border border-black text-center font-mono font-bold bg-[#E6F0FA]/20 w-[64px] min-w-[64px] text-slate-950 text-xs">{b.beratKotor.toFixed(1)}</td>

                {idx === 0 && (
                  <td rowSpan={items.length} className="p-1 border border-black text-center font-extrabold bg-[#FFF2CC] align-middle font-mono w-[64px] min-w-[64px] text-slate-950 text-xs">
                    {isPrint ? (
                      <span className="font-mono font-extrabold text-slate-950 text-xs">{recipientCount}</span>
                    ) : (
                      <input
                        type="number"
                        min="0"
                        disabled={isLocked}
                        value={entry.customPmCount !== undefined ? entry.customPmCount : recipientCount}
                        onChange={(e) => {
                          const raw = e.target.value;
                          const val = raw === "" ? undefined : Math.max(0, Number(raw));
                          updateCategoryEntry(entry.id, (cur) => ({ ...cur, customPmCount: val }));
                        }}
                        className="w-full text-center bg-transparent border-0 font-mono font-extrabold p-0.5 text-slate-950 text-xs focus:bg-white focus:ring-1 focus:ring-amber-500 rounded cursor-pointer hover:bg-amber-100/60 disabled:cursor-not-allowed"
                        title="Klik untuk mengedit Jumlah Penerima Manfaat kategori ini"
                      />
                    )}
                  </td>
                )}

                <td className="p-1 border border-black text-center font-mono text-slate-950 w-[72px] min-w-[72px] font-semibold text-xs">{b.totalKebutuhanGram.toFixed(1)}</td>
                <td className="p-1 border border-black text-center font-mono font-bold text-slate-950 w-[72px] min-w-[72px] text-xs">{b.totalKebutuhanKg.toFixed(1)}</td>

                <td className="p-1 border border-black text-center w-[68px] min-w-[68px]">
                  {isPrint ? (
                    <span className="font-mono text-slate-950">{b.potong || "-"}</span>
                  ) : (
                    <div className="relative group/calc flex items-center justify-center h-full w-full">
                      <input
                        type="text"
                        value={entry.bahanList[idx]?.potong ?? ""}
                        onChange={(e) => editIngredientInCategoryEntry(entry.id, idx, "potong", e.target.value)}
                        className="w-full text-center bg-white border border-slate-900 rounded-lg font-mono font-bold text-xs p-1 focus:ring-2 focus:ring-indigo-600 focus:outline-none shadow-2xs"
                      />
                      <button
                        type="button"
                        onClick={() => openCalculator(`cat:${entry.id}`, idx, "potong", String(entry.bahanList[idx]?.potong ?? ""), b.nama)}
                        className="absolute right-0.5 top-1/2 -translate-y-1/2 opacity-0 group-hover/calc:opacity-100 focus:opacity-100 bg-white hover:bg-slate-100 border border-slate-300 shadow-xs px-1 py-0.5 rounded text-[10px] text-slate-600 z-10 transition-opacity"
                        title={`Hitung Potong - ${b.nama}`}
                      >
                        🧮
                      </button>
                    </div>
                  )}
                </td>
                <td className="p-1 border border-black text-center w-[68px] min-w-[68px]">
                  {isPrint ? (
                    <span className="font-mono text-slate-950">{b.ekor || "-"}</span>
                  ) : (
                    <div className="relative group/calc flex items-center justify-center h-full w-full">
                      <input
                        type="text"
                        value={entry.bahanList[idx]?.ekor ?? ""}
                        onChange={(e) => editIngredientInCategoryEntry(entry.id, idx, "ekor", e.target.value)}
                        className="w-full text-center bg-white border border-slate-900 rounded-lg font-mono font-bold text-xs p-1 focus:ring-2 focus:ring-indigo-600 focus:outline-none shadow-2xs"
                      />
                      <button
                        type="button"
                        onClick={() => openCalculator(`cat:${entry.id}`, idx, "ekor", String(entry.bahanList[idx]?.ekor ?? ""), b.nama)}
                        className="absolute right-0.5 top-1/2 -translate-y-1/2 opacity-0 group-hover/calc:opacity-100 focus:opacity-100 bg-white hover:bg-slate-100 border border-slate-300 shadow-xs px-1 py-0.5 rounded text-[10px] text-slate-600 z-10 transition-opacity"
                        title={`Hitung Ekor - ${b.nama}`}
                      >
                        🧮
                      </button>
                    </div>
                  )}
                </td>
                <td
                  onClick={() => !isPrint && openBufferConfig(`cat:${entry.id}`, idx, b)}
                  className={`p-1 border border-black text-center w-[80px] min-w-[80px] bg-slate-50/50 ${!isPrint ? "cursor-pointer hover:bg-indigo-50/70 transition-all group/buffer" : ""}`}
                  title={!isPrint ? "Klik untuk memilih basis Buffer (Kg, Potong, Ekor)" : undefined}
                >
                  <div className="flex flex-col items-center justify-center h-full min-h-[36px]">
                    <span className="font-mono text-slate-950 text-xs font-semibold">
                      {typeof b.buah === "number" && b.buah >= 0 ? b.buah.toFixed(1) : "-"}
                    </span>
                    {!isPrint && (
                      <span className="text-[8px] text-indigo-600 font-extrabold uppercase tracking-wider block leading-none mt-0.5 opacity-70 group-hover/buffer:opacity-100 transition-opacity">
                        {b.bufferBase === "kg" ? "KG" : b.bufferBase === "potong" ? "Ptg" : b.bufferBase === "ekor" ? "Ekr" : b.bufferBase === "custom" ? "Cust" : "Auto"} ⚙️
                      </span>
                    )}
                  </div>
                </td>
                <td
                  onClick={() => !isPrint && openBufferConfig(`cat:${entry.id}`, idx, b)}
                  className={`p-1 border border-black text-center w-[90px] min-w-[90px] bg-[#E6F0FA]/30 ${!isPrint ? "cursor-pointer hover:bg-indigo-50/70 transition-all group/jumlah" : ""}`}
                  title={!isPrint ? "Klik untuk mengatur rumus Jumlah + Buffer" : undefined}
                >
                  <div className="flex flex-col items-center justify-center h-full min-h-[36px]">
                    <span className="font-mono text-slate-950 text-xs font-bold text-indigo-950">
                      {typeof b.butir === "number" && b.butir >= 0 ? b.butir.toFixed(1) : "-"}
                    </span>
                    {!isPrint && (
                      <span className="text-[8px] text-indigo-700 font-extrabold uppercase tracking-wider block leading-none mt-0.5 opacity-70 group-hover/jumlah:opacity-100 transition-opacity">
                        {(() => {
                          const val = b.jumlahBufferChoice || "auto";
                          if (val === "auto") return "Auto";
                          if (val === "kg_with") return "KG + Buf";
                          if (val === "kg_without") return "KG Saja";
                          if (val === "potong_with") return "Ptg + Buf";
                          if (val === "potong_without") return "Ptg Saja";
                          if (val === "ekor_with") return "Ekr + Buf";
                          if (val === "ekor_without") return "Ekr Saja";
                          if (val === "custom_with") return "Cust + Buf";
                          if (val === "custom_without") return "Cust Saja";
                          return val;
                        })()} ⚙️
                      </span>
                    )}
                  </div>
                </td>
                <td className="p-1 border border-black text-center w-[130px] min-w-[130px]">
                  {isPrint ? (
                    b.hargaSatuan > 0 ? (
                      <div className="flex items-center justify-between px-1 w-full font-mono text-xs font-bold text-slate-950">
                        <span className="text-slate-500">Rp</span>
                        <span>{formatRupiah(b.hargaSatuan).replace("Rp", "").trim()}</span>
                      </div>
                    ) : (
                      <div className="px-1 w-full h-4" />
                    )
                  ) : (
                    <div className="flex items-center justify-center gap-1 w-full">
                      <div className="flex items-center gap-1 bg-white/50 px-1 rounded border border-slate-200 w-full max-w-[84px]">
                        <span className="text-[10px] font-bold text-slate-400">Rp</span>
                        <input
                          id={`fc-input-price-${tableKey}-${idx}`}
                          type="text"
                          inputMode="numeric"
                          value={
                            (entry.bahanList[idx]?.hargaSatuan || 0) > 0
                              ? formatThousandSeparator(entry.bahanList[idx]?.hargaSatuan)
                              : ""
                          }
                          onChange={(e) => editIngredientInCategoryEntry(entry.id, idx, "hargaSatuan", parseThousandSeparator(e.target.value))}
                          className="w-full text-right bg-transparent border-0 font-mono font-bold p-0 focus:ring-0 text-slate-950 text-xs"
                        />
                      </div>
                      <PriceCalculatorPopover
                        initialValue={entry.bahanList[idx]?.hargaSatuan || 0}
                        onApply={(val) => editIngredientInCategoryEntry(entry.id, idx, "hargaSatuan", val)}
                        placeholder="Hitung Harga Satuan"
                        ingredientName={b.nama}
                      />
                    </div>
                  )}
                </td>
                <td className="p-1 border border-black border-r-2 border-r-slate-950 text-center w-[136px] min-w-[136px]">
                  <div className="flex items-center justify-between px-1 w-full h-full">
                    <span className="text-slate-500 text-[10px] font-bold">Rp</span>
                    <div className="flex items-center gap-1 font-mono text-xs font-bold text-slate-950 whitespace-nowrap">
                      <span>{formatRupiah(b.hargaTotal).replace("Rp", "").trim()}</span>
                    </div>
                  </div>
                </td>
                {!isPrint && (
                  <td className="p-1 border border-black border-l-2 border-l-slate-950 text-center w-[44px] min-w-[44px] no-print">
                    <button
                      type="button"
                      onClick={() => removeIngredientFromCategoryEntry(entry.id, b.id, idx)}
                      className="p-0.5 text-slate-400 hover:text-rose-600 rounded"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>

          <tfoot className="border border-black font-semibold text-slate-950 text-xs text-center">
            <tr className="border border-black">
              <td colSpan={5} className="p-1.5 border border-black font-extrabold text-black uppercase bg-[#92D050] text-center">
                KANDUNGAN GIZI
              </td>
              <td className="p-1.5 border border-black text-center font-mono font-extrabold text-black w-[54px] min-w-[54px] bg-[#92D050]">{sumEnergi.toFixed(1)}</td>
              <td className="p-1.5 border border-black text-center font-mono font-extrabold text-black w-[56px] min-w-[56px] bg-[#92D050]">{sumProtein.toFixed(1)}</td>
              <td className="p-1.5 border border-black text-center font-mono font-extrabold text-black w-[56px] min-w-[56px] bg-[#92D050]">{sumLemak.toFixed(1)}</td>
              <td className="p-1.5 border border-black text-center font-mono font-extrabold text-black w-[56px] min-w-[56px] bg-[#92D050]">{sumKH.toFixed(1)}</td>
              <td className="p-1.5 border border-black text-center font-mono font-extrabold text-black w-[56px] min-w-[56px] bg-[#92D050]">{sumSerat.toFixed(1)}</td>
              <td colSpan={10} className="p-1.5 border border-black border-r-2 border-r-slate-950 text-right pr-4 uppercase text-slate-950 font-black bg-[#BFBFBF]">JUMLAH</td>
              <td className="p-1 border border-black border-l-2 border-l-slate-950 border-r-2 border-r-slate-950 bg-[#BFBFBF]">
                <div className="flex items-center justify-between px-1 w-full font-mono text-xs font-black text-slate-950">
                  <span className="text-slate-600 font-black">Rp</span>
                  <span className="font-black">{formatRupiah(totalBahanCost).replace("Rp", "").trim()}</span>
                </div>
              </td>
              {!isPrint && <td className="p-1 border border-black border-l-2 border-l-slate-950 bg-[#BFBFBF] no-print"></td>}
            </tr>

            <tr className="border border-black">
              <td colSpan={5} className="p-1.5 border border-black font-extrabold text-black uppercase bg-[#92D050] text-center">
                KEBUTUHAN RUJUKAN AKG · {entry.title.toUpperCase()}
              </td>

              {[
                { key: "energi", target: targetEnergi },
                { key: "protein", target: targetProtein },
                { key: "lemak", target: targetLemak },
                { key: "kh", target: targetKH },
                { key: "serat", target: targetSerat },
              ].map((nut) => (
                <td key={nut.key} className="p-1 border border-black text-center font-mono font-bold text-black w-[58px] min-w-[58px] bg-[#92D050]">
                  {isPrint ? (
                    <span>{nut.target > 0 ? nut.target.toFixed(1) : nut.key === "serat" ? "" : "-"}</span>
                  ) : (
                    <DecimalInput
                      placeholder={nut.key === "serat" ? "-" : ""}
                      value={nut.target > 0 ? Number(nut.target.toFixed(1)) : 0}
                      onValueChange={(val) => handleCategoryEntryAkgValChange(entry, nut.key, val)}
                      title={nut.key === "serat" ? "Serat tidak memiliki rujukan AKG standar; isi manual jika diperlukan" : undefined}
                      className="w-full text-center bg-[#C6E0B4] hover:bg-white focus:bg-white border border-emerald-700/40 focus:ring-2 focus:ring-indigo-600 font-mono font-extrabold px-0.5 py-0.5 rounded-md text-slate-900 placeholder:text-slate-600/60 text-[11px] tabular-nums shadow-2xs"
                    />
                  )}
                </td>
              ))}

              {planningMode === "all_ingredients" ? (
                <>
                  <td colSpan={10} className="p-1.5 border border-black border-r-2 border-r-slate-950 text-right pr-4 uppercase text-slate-950 font-black bg-[#A9D08E]">
                    HARGA PER PORSI
                  </td>
                  <td className={`p-1 border border-black border-l-2 border-l-slate-950 border-r-2 border-r-slate-950 ${calculatedCostPerPorsi > targetPrice ? "bg-[#FF0000]" : "bg-[#00B050]"}`}>
                    <div className="flex items-center justify-between px-1 w-full font-mono text-xs font-black text-slate-950 print:text-black">
                      <span className="font-black">Rp</span>
                      <span className="font-black">{formatRupiah(calculatedCostPerPorsi).replace("Rp", "").trim()}</span>
                    </div>
                  </td>
                  {!isPrint && (
                    <td className={`p-1 border border-black border-l-2 border-l-slate-950 no-print ${calculatedCostPerPorsi > targetPrice ? "bg-[#FF0000]" : "bg-[#00B050]"}`}></td>
                  )}
                </>
              ) : (
                <>
                  <td colSpan={10} className="p-1.5 border border-black border-r-2 border-r-slate-950 text-right pr-4 uppercase text-slate-950 font-black bg-[#FFFF00]">
                    BUMBU {activeBumbuPct}%
                  </td>
                  <td className="p-1 border border-black border-l-2 border-l-slate-950 border-r-2 border-r-slate-950 bg-[#FFFF00]">
                    <div className="flex items-center justify-between px-1 w-full font-mono text-xs font-black text-slate-950">
                      <span className="text-slate-600 font-black">Rp</span>
                      <span className="font-black">{formatRupiah(bumbuCost).replace("Rp", "").trim()}</span>
                    </div>
                  </td>
                  {!isPrint && <td className="p-1 border border-black border-l-2 border-l-slate-950 bg-[#FFFF00] no-print"></td>}
                </>
              )}
            </tr>

            <tr className="border border-black">
              <td colSpan={5} className="p-1.5 border border-black font-extrabold text-black uppercase bg-[#92D050] text-center">
                KEBUTUHAN 90-110%
              </td>
              {[
                { val: pctEnergi, active: targetEnergi > 0 && !isNaN(pctEnergi) && isFinite(pctEnergi) },
                { val: pctProtein, active: targetProtein > 0 && !isNaN(pctProtein) && isFinite(pctProtein) },
                { val: pctLemak, active: targetLemak > 0 && !isNaN(pctLemak) && isFinite(pctLemak) },
                { val: pctKH, active: targetKH > 0 && !isNaN(pctKH) && isFinite(pctKH) },
                { val: pctSerat, active: targetSerat > 0 && !isNaN(pctSerat) && isFinite(pctSerat) },
              ].map((pctInfo, idx) => {
                const isOk = pctInfo.active && pctInfo.val >= 90 && pctInfo.val <= 110;
                const cellBg = pctInfo.active ? (isOk ? '#00B050' : '#FF0000') : '#E2EFDA';
                const cellText = pctInfo.active ? 'black' : '#64748B';
                return (
                  <td key={idx} className="p-1.5 border border-black text-center font-mono font-black" style={{ backgroundColor: cellBg, color: cellText }}>
                    {pctInfo.active ? `${pctInfo.val.toFixed(0)}%` : "-"}
                  </td>
                );
              })}

              {planningMode === "all_ingredients" ? (
                <>
                  <td colSpan={10} className="p-1.5 border border-black bg-slate-50/10"></td>
                  <td className="p-1 border border-black bg-slate-50/10"></td>
                  {!isPrint && <td className="p-1 border border-black bg-slate-50/10 no-print"></td>}
                </>
              ) : (
                <>
                  <td colSpan={10} className="p-1.5 border border-black border-r-2 border-r-slate-950 text-right pr-3 uppercase text-slate-950 font-black bg-[#F8CBAD]">
                    {isPrint ? (
                      <span>JUMLAH+BUMBU {activeBumbuPct}%</span>
                    ) : (
                      <div className="flex items-center justify-end gap-2 flex-wrap">
                        <span>JUMLAH+BUMBU {activeBumbuPct}%</span>
                        <div
                          className="inline-flex items-center rounded-md border border-slate-900/20 bg-white/85 p-0.5 shadow-xs no-print"
                          role="group"
                          aria-label="Pilih Persentase Bumbu"
                        >
                          {[10, 5, 0].map((pct) => {
                            const isSelected = activeBumbuPct === pct;
                            return (
                              <button
                                key={pct}
                                type="button"
                                onClick={() => handleBumbuPctChange(pct)}
                                title={
                                  pct === 10
                                    ? "Bumbu 10% (Dasar)"
                                    : `Ubah persentase bumbu menjadi ${pct}%`
                                }
                                className={`px-2 py-0.5 rounded text-[10px] font-mono font-black transition cursor-pointer ${
                                  isSelected
                                    ? "bg-slate-950 text-white shadow-xs"
                                    : "text-slate-700 hover:bg-amber-100 hover:text-slate-950"
                                }`}
                              >
                                {pct}%
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </td>
                  <td className="p-1 border border-black border-l-2 border-l-slate-950 border-r-2 border-r-slate-950 bg-[#F8CBAD]">
                    <div className="flex items-center justify-between px-1 w-full font-mono text-xs font-black text-slate-950">
                      <span className="text-slate-600 font-black">Rp</span>
                      <span className="font-black">{formatRupiah(subtotalCost).replace("Rp", "").trim()}</span>
                    </div>
                  </td>
                  {!isPrint && <td className="p-1 border border-black border-l-2 border-l-slate-950 bg-[#F8CBAD] no-print"></td>}
                </>
              )}
            </tr>

            {planningMode === "with_bumbu_10" && (
              <tr className="border border-black font-extrabold text-black">
                <td colSpan={10} className="p-1.5 border border-black bg-slate-50/30"></td>
                <td colSpan={10} className="p-1.5 border border-black border-r-2 border-r-slate-950 text-right pr-4 uppercase text-slate-950 font-black bg-[#A9D08E]">
                  HARGA PER PORSI
                </td>
                <td className={`p-1 border border-black border-l-2 border-l-slate-950 border-r-2 border-r-slate-950 ${calculatedCostPerPorsi > targetPrice ? "bg-[#FF0000]" : "bg-[#00B050]"}`}>
                  <div className="flex items-center justify-between px-1 w-full font-mono text-xs font-black text-slate-950 print:text-black">
                    <span className="font-black">Rp</span>
                    <span className="font-black">{formatRupiah(calculatedCostPerPorsi).replace("Rp", "").trim()}</span>
                  </div>
                </td>
                {!isPrint && (
                  <td className={`p-1 border border-black border-l-2 border-l-slate-950 no-print ${calculatedCostPerPorsi > targetPrice ? "bg-[#FF0000]" : "bg-[#00B050]"}`}></td>
                )}
              </tr>
            )}
          </tfoot>
        </table>
      </div>
      {!isPrint &&
        renderOverBudgetNotice(
          `cat_${entry.id}`,
          entry.title,
          calculatedCostPerPorsi,
          targetPrice,
          recipientCount,
          items
        )}
      </>
    );
  };

  const renderCustomFoodCostTable = (table: any, isPrint: boolean) => {
    const results = table.porsi === "besar"
      ? calculateDay(table.bahanList, [], table.pmCount, 0, table.bufferPct ?? 2.5, tkpiList, activeBumbuPct)
      : calculateDay([], table.bahanList, 0, table.pmCount, table.bufferPct ?? 2.5, tkpiList, activeBumbuPct);

    const items = table.porsi === "besar" ? results.porsiBesarItems : results.porsiKecilItems;
    const totalBahanCost = table.porsi === "besar" ? results.totalBesarBahanCost : results.totalKecilBahanCost;
    const bufferCost = table.porsi === "besar" ? results.bufferBesarCost : results.bufferKecilCost;
    const bumbuCost = table.porsi === "besar" ? results.bumbuBesarCost : results.bumbuKecilCost;
    const subtotalCost = table.porsi === "besar" ? results.subtotalBesarCost : results.subtotalKecilCost;
    const costPerPorsi = table.porsi === "besar" ? results.costPerPorsiBesar : results.costPerPorsiKecil;
    const recipientCount = table.pmCount;
    const targetPrice = table.plafon;

    const calculatedCostPerPorsi = planningMode === "all_ingredients"
      ? (recipientCount > 0 ? totalBahanCost / recipientCount : 0)
      : costPerPorsi;

    const sumEnergi = items.reduce((s, b) => s + b.energi, 0);
    const sumProtein = items.reduce((s, b) => s + b.protein, 0);
    const sumLemak = items.reduce((s, b) => s + b.lemak, 0);
    const sumKH = items.reduce((s, b) => s + b.kh, 0);
    const sumSerat = items.reduce((s, b) => s + b.serat, 0);

    const targetEnergi = getCustomTableAkgTarget(table, "energi");
    const targetProtein = getCustomTableAkgTarget(table, "protein");
    const targetLemak = getCustomTableAkgTarget(table, "lemak");
    const targetKH = getCustomTableAkgTarget(table, "kh");
    const targetSerat = getCustomTableAkgTarget(table, "serat");

    const pctEnergi = targetEnergi > 0 ? (sumEnergi / targetEnergi) * 100 : 0;
    const pctProtein = targetProtein > 0 ? (sumProtein / targetProtein) * 100 : 0;
    const pctLemak = targetLemak > 0 ? (sumLemak / targetLemak) * 100 : 0;
    const pctKH = targetKH > 0 ? (sumKH / targetKH) * 100 : 0;
    const pctSerat = targetSerat > 0 ? (sumSerat / targetSerat) * 100 : 0;

    const tableKriteria = table.kriteriaPm || (table.porsi === "besar" ? "Kriteria PM Besar" : "Kriteria PM Kecil");

    if (items.length === 0) {
      if (isPrint) {
        return (
          <div className="p-4 border border-black rounded-lg text-center text-xs font-bold text-slate-500 italic uppercase bg-slate-50">
            Tidak ada komponen bahan baku untuk porsi {table.porsi} di tabel kustom ini.
          </div>
        );
      }
      return (
        <div className="flex flex-col items-center justify-center p-8 bg-slate-50 border border-dashed border-slate-300 rounded-2xl space-y-3 text-center my-2">
          <div className="p-3 bg-rose-50 text-rose-500 rounded-full animate-pulse">
            <Trash2 className="w-6 h-6" />
          </div>
          <div>
            <h5 className="text-xs font-black text-slate-700 uppercase tracking-wide">
              Komponen Bahan Baku Kosong
            </h5>
            <p className="text-[11px] text-slate-500 mt-1 max-w-sm">
              Seluruh bahan baku telah dihapus. Silakan klik tombol <strong className="text-indigo-600 font-extrabold">+ Tambah Bahan Baku</strong> di atas untuk menginput ulang.
            </p>
          </div>
        </div>
      );
    }

    const customBufferPct = table.bufferPct ?? 2.5;
    const customTableKey = `custom_${table.id}`;
    const customBbHighlight = !isPrint && Boolean(pastedHighlightMap[customTableKey]);

    return (
      <>
      <div className={isPrint ? "w-full border border-black rounded-lg shadow-xs overflow-hidden" : "relative overflow-x-auto border border-black rounded-lg shadow-xs [scrollbar-width:auto]"}>
        <table className={`w-full border-collapse border border-black font-sans text-center ${isPrint ? "table-fixed text-[9px] leading-tight" : "text-xs"}`} style={isPrint ? { tableLayout: 'fixed', width: '100%' } : { fontSize: '12px' }}>
          <thead className="bg-[#92D050] text-black font-bold uppercase border border-black text-center">
            <tr>
              <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-extrabold ${isPrint ? "" : "w-[110px] min-w-[110px] max-w-[110px] bg-[#92D050] md:sticky md:left-0 md:z-20 md:shadow-[inset_-1px_0_0_#000,inset_1px_0_0_#000,inset_0_-1px_0_#000]"}`} style={isPrint ? { width: '5.5%' } : undefined}>KRITERIA PM</th>
              <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-extrabold ${isPrint ? "" : "w-[140px] min-w-[140px] max-w-[140px] bg-[#92D050] md:sticky md:left-[110px] md:z-20 md:shadow-[inset_-1px_0_0_#000,inset_0_-1px_0_#000]"}`} style={isPrint ? { width: '5.5%' } : undefined}>MENU</th>
              <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-extrabold ${isPrint ? "" : "w-[160px] min-w-[160px] max-w-[160px] bg-[#92D050] sticky left-0 md:left-[250px] z-20 shadow-[inset_-2px_0_0_#000,inset_1px_0_0_#000,inset_0_-1px_0_#000,3px_0_6px_-2px_rgba(15,23,42,0.22)]"}`} style={isPrint ? { width: '10%' } : undefined}>BAHAN MAKANAN</th>
              <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-extrabold ${isPrint ? "" : "w-[76px] min-w-[76px]"} ${customBbHighlight ? "bg-amber-300 ring-2 ring-inset ring-amber-600" : ""}`} style={isPrint ? { width: '4.2%' } : undefined}>
                BERAT (BB){customBbHighlight && <span className="block text-[8px] font-black text-amber-950 normal-case">Ubah ↵</span>}
              </th>
              <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-extrabold ${isPrint ? "" : "w-[56px] min-w-[56px]"}`} style={isPrint ? { width: '3.5%' } : undefined} title="Kolom URT bersifat opsional dan tidak memengaruhi persentase kerja">
                {isPrint ? "URT" : <>URT<span className="block text-[8px] font-bold normal-case opacity-75">(Opsional)</span></>}
              </th>
              <th colSpan={5} className="p-1 border border-black text-center text-slate-950 font-extrabold bg-[#76933C] print:text-black">KOMPOSISI ZAT GIZI MAKANAN</th>
              <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-extrabold ${isPrint ? "" : "w-[56px] min-w-[56px]"}`} style={isPrint ? { width: '3.5%' } : undefined}>BDD (%)</th>
              <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-extrabold ${isPrint ? "" : "w-[64px] min-w-[64px]"}`} style={isPrint ? { width: '4%' } : undefined}>BK (g)</th>
              <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-extrabold leading-tight ${isPrint ? "" : "w-[68px] min-w-[68px]"}`} style={isPrint ? { width: '4%' } : undefined}>Jumlah<br/>Manfaat</th>
              <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-extrabold ${isPrint ? "" : "w-[72px] min-w-[72px]"}`} style={isPrint ? { width: '4.5%' } : undefined}>Gram (g)</th>
              <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-extrabold ${isPrint ? "" : "w-[72px] min-w-[72px]"}`} style={isPrint ? { width: '4.5%' } : undefined}>Kg (kg)</th>
              {(() => {
                const dynHdr = deriveDynamicUnitHeaders(items, headerPotong, headerEkor);
                return (
                  <>
                    <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-extrabold bg-[#92D050] ${isPrint ? "" : "w-[74px] min-w-[74px]"}`} style={isPrint ? { width: '4.2%' } : undefined} title={dynHdr.isDynamic ? "Judul otomatis dari satuan bahan yang dipilih" : "Ubah judul kolom satuan 1"}>
                      {isPrint || dynHdr.isDynamic ? (
                        <span className="uppercase text-[10px] leading-tight block whitespace-normal">{dynHdr.h1}</span>
                      ) : (
                        <input
                          type="text"
                          disabled={isLocked}
                          value={headerPotong}
                          onChange={(e) => {
                            setHeaderPotong(e.target.value);
                            writeScopedWorkspaceStorage("fc_header_potong", e.target.value, userUid);
                          }}
                          className="w-full text-center bg-[#92D050] border-0 hover:bg-[#86c145] focus:bg-white font-extrabold p-0.5 rounded text-slate-950 uppercase text-[11px] focus:ring-1 focus:ring-slate-600 disabled:cursor-not-allowed disabled:opacity-80"
                          title="Ubah judul kolom Potong"
                        />
                      )}
                    </th>
                    <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-extrabold bg-[#92D050] ${isPrint ? "" : "w-[74px] min-w-[74px]"}`} style={isPrint ? { width: '4.2%' } : undefined} title={dynHdr.isDynamic ? "Judul otomatis dari satuan bahan yang dipilih" : "Ubah judul kolom satuan 2"}>
                      {isPrint || dynHdr.isDynamic ? (
                        <span className="uppercase text-[10px] leading-tight block whitespace-normal">{dynHdr.h2}</span>
                      ) : (
                        <input
                          type="text"
                          disabled={isLocked}
                          value={headerEkor}
                          onChange={(e) => {
                            setHeaderEkor(e.target.value);
                            writeScopedWorkspaceStorage("fc_header_ekor", e.target.value, userUid);
                          }}
                          className="w-full text-center bg-[#92D050] border-0 hover:bg-[#86c145] focus:bg-white font-extrabold p-0.5 rounded text-slate-950 uppercase text-[11px] focus:ring-1 focus:ring-slate-600 disabled:cursor-not-allowed disabled:opacity-80"
                          title="Ubah judul kolom Ekor"
                        />
                      )}
                    </th>
                  </>
                );
              })()}
              <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-extrabold bg-[#92D050] text-[10px] leading-tight select-none ${isPrint ? "" : "w-[80px] min-w-[80px]"}`} style={isPrint ? { width: '4.5%' } : undefined}>
                Buffer<br/><span className="text-[10px] font-bold">({customBufferPct}%)</span>
              </th>
              <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-extrabold bg-[#92D050] text-[10px] leading-tight select-none ${isPrint ? "" : "w-[90px] min-w-[90px]"}`} style={isPrint ? { width: '5.5%' } : undefined}>
                Jumlah +<br/>Buffer
              </th>
              <th rowSpan={2} className={`p-1 border border-black text-center text-slate-950 font-extrabold ${isPrint ? "" : "w-[130px] min-w-[130px]"}`} style={isPrint ? { width: '7.5%' } : undefined}>Harga Satuan</th>
              <th rowSpan={2} className={`p-1 border border-black border-r-2 border-r-slate-950 text-center text-slate-950 font-extrabold ${isPrint ? "" : "w-[136px] min-w-[136px]"}`} style={isPrint ? { width: '8.5%' } : undefined}>Harga Total</th>
              {!isPrint && <th rowSpan={2} className="p-1 border border-black border-l-2 border-l-slate-950 text-center text-rose-800 w-[44px] min-w-[44px] no-print">Aksi</th>}
            </tr>
            <tr>
              <th className={`p-1 border border-black text-center bg-[#D8E4BC] text-slate-950 font-bold ${isPrint ? "" : "w-[54px] min-w-[54px]"}`} style={isPrint ? { width: '3.5%' } : undefined}>ENERGI (Kal)</th>
              <th className={`p-1 border border-black text-center bg-[#D8E4BC] text-slate-950 font-bold ${isPrint ? "" : "w-[56px] min-w-[56px]"}`} style={isPrint ? { width: '3.5%' } : undefined}>Protein (g)</th>
              <th className={`p-1 border border-black text-center bg-[#D8E4BC] text-slate-950 font-bold ${isPrint ? "" : "w-[56px] min-w-[56px]"}`} style={isPrint ? { width: '3.5%' } : undefined}>LEMAK (g)</th>
              <th className={`p-1 border border-black text-center bg-[#D8E4BC] text-slate-950 font-bold ${isPrint ? "" : "w-[56px] min-w-[56px]"}`} style={isPrint ? { width: '3.5%' } : undefined}>KH (g)</th>
              <th className={`p-1 border border-black text-center bg-[#D8E4BC] text-slate-950 font-bold ${isPrint ? "" : "w-[56px] min-w-[56px]"}`} style={isPrint ? { width: '3.5%' } : undefined}>SERAT (g)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-black text-[11px] text-slate-900 bg-white">
            {items.length === 0 ? (
              <tr>
                <td colSpan={isPrint ? 21 : 22} className="p-6 text-center text-slate-400 italic bg-slate-50 border border-black">
                  Belum ada bahan makanan yang diinput untuk tabel ini.
                </td>
              </tr>
            ) : (
              items.map((b, idx) => (
                <tr key={b.id} className="hover:bg-slate-50/50">
                  {idx === 0 && (
                    <td rowSpan={items.length} className={`p-1 border border-black text-center font-extrabold bg-[#E2EFDA] align-middle text-[10px] uppercase leading-snug w-[110px] min-w-[110px] ${isPrint ? "" : "max-w-[110px] md:sticky md:left-0 md:z-10 md:shadow-[inset_-1px_0_0_#000,inset_1px_0_0_#000,inset_0_-1px_0_#000]"}`}>
                      {isPrint ? (
                        <span className="block p-1 text-[10px] font-extrabold text-slate-950 uppercase leading-snug whitespace-normal break-words">{tableKriteria}</span>
                      ) : (
                        <AutoExpandTextarea
                          disabled={isLocked}
                          value={tableKriteria}
                          onChange={(e) => editCustomTableMeta(table.id, "kriteriaPm", e.target.value)}
                          className="w-full text-center bg-transparent border-0 font-extrabold text-[10px] uppercase leading-snug focus:ring-1 focus:ring-indigo-500 p-1 resize-none overflow-hidden whitespace-pre-wrap break-words disabled:cursor-not-allowed"
                          placeholder="Edit Kriteria PM..."
                        />
                      )}
                    </td>
                  )}
                  {idx === 0 && (
                    <td rowSpan={items.length} className={`p-1.5 border border-black text-center font-bold bg-[#F2F2F2] align-middle text-[10px] leading-snug whitespace-normal break-words text-slate-950 ${isPrint ? "w-[110px] min-w-[110px]" : "w-[140px] min-w-[140px] max-w-[140px] md:sticky md:left-[110px] md:z-10 md:shadow-[inset_-1px_0_0_#000,inset_0_-1px_0_#000]"}`}>
                      {table.namaMenu || namaMenuHariIni || ""}
                    </td>
                  )}
                  <td className={`p-1 border border-black font-semibold w-[160px] min-w-[160px] text-center ${isPrint ? "" : "max-w-[160px] bg-white sticky left-0 md:left-[250px] z-10 shadow-[inset_-2px_0_0_#000,inset_1px_0_0_#000,inset_0_-1px_0_#000,3px_0_6px_-2px_rgba(15,23,42,0.18)]"}`}>
                    {isPrint ? (
                      <span className="p-0.5 block text-xs font-bold text-slate-950 text-center">{b.nama}</span>
                    ) : (
                      <SearchableTkpiDropdown
                        id={`fc-custom-select-tkpi-${table.id}-${idx}`}
                        tkpiList={tkpiList}
                        selectedValue={table.bahanList[idx]?.tkpiId || ""}
                        onChange={(tkpiId) => editIngredientInCustomTable(table.id, idx, "tkpiId", tkpiId)}
                        minimal
                      />
                    )}
                  </td>
                  <td className={`p-1 border border-black text-center w-[76px] min-w-[76px] ${customBbHighlight ? "bg-amber-50 ring-1 ring-inset ring-amber-400" : ""}`}>
                    {isPrint ? (
                      <span className="font-mono font-bold text-slate-950 text-xs text-center">{formatDecimalDisplay(b.beratBB) || "0"}</span>
                    ) : (
                      <DecimalInput
                        id={`fc-input-bb-${customTableKey}-${idx}`}
                        disabled={isLocked}
                        value={table.bahanList[idx]?.beratBB}
                        onValueChange={(val) => editIngredientInCustomTable(table.id, idx, "beratBB", val)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            const nextEl = document.getElementById(`fc-input-bb-${customTableKey}-${idx + 1}`) as HTMLInputElement | null;
                            if (nextEl) {
                              nextEl.focus();
                              nextEl.select();
                            }
                          }
                        }}
                        className={`w-full text-center border-0 font-mono font-bold px-1 py-0.5 text-slate-950 text-xs tabular-nums rounded focus:outline-none focus:ring-1 focus:ring-indigo-500 disabled:cursor-not-allowed ${customBbHighlight ? "bg-amber-100/80 focus:bg-white focus:ring-2 focus:ring-amber-500" : "bg-transparent"}`}
                      />
                    )}
                  </td>
                  <td className="p-1 border border-black text-center w-[56px] min-w-[56px]">
                    {isPrint ? (
                      <span className="text-slate-950 text-xs text-center">{b.urt}</span>
                    ) : (
                      <input
                        type="text"
                        disabled={isLocked}
                        value={table.bahanList[idx]?.urt || ""}
                        onChange={(e) => editIngredientInCustomTable(table.id, idx, "urt", e.target.value)}
                        placeholder="Opsional"
                        title="Kolom URT bersifat opsional dan tidak memengaruhi persentase kerja"
                        className="w-full text-center bg-transparent border-0 p-0 text-slate-950 text-xs placeholder:text-[9px] placeholder:text-slate-400 disabled:cursor-not-allowed"
                      />
                    )}
                  </td>
                  <td className="p-1 border border-black text-center font-mono text-slate-950 font-semibold bg-slate-50/30 w-[54px] min-w-[54px] text-xs">{b.energi.toFixed(1)}</td>
                  <td className="p-1 border border-black text-center font-mono text-slate-950 font-semibold bg-slate-50/30 w-[56px] min-w-[56px] text-xs">{b.protein.toFixed(1)}</td>
                  <td className="p-1 border border-black text-center font-mono text-slate-950 font-semibold bg-slate-50/30 w-[56px] min-w-[56px] text-xs">{b.lemak.toFixed(1)}</td>
                  <td className="p-1 border border-black text-center font-mono text-slate-950 font-semibold bg-slate-50/30 w-[56px] min-w-[56px] text-xs">{b.kh.toFixed(1)}</td>
                  <td className="p-1 border border-black text-center font-mono text-slate-950 font-semibold bg-slate-50/30 w-[56px] min-w-[56px] text-xs">{b.serat.toFixed(1)}</td>
                  
                  <td className="p-1 border border-black text-center w-[56px] min-w-[56px]">
                    {isPrint ? (
                      <span className="font-mono font-bold text-slate-950 text-xs">{b.bdd}%</span>
                    ) : (
                      <EditableBddCell
                        value={b.bdd}
                        disabled={isLocked}
                        isCustom={table.bahanList[idx]?.bdd !== undefined}
                        onChange={(newVal) => editIngredientInCustomTable(table.id, idx, "bdd", newVal)}
                      />
                    )}
                  </td>
                  <td className="p-1 border border-black text-center font-mono text-indigo-955 font-bold bg-[#E6F0FA]/20 w-[64px] min-w-[64px] text-slate-950 text-xs">{b.beratKotor.toFixed(1)}</td>
                  
                  {idx === 0 && (
                    <td rowSpan={items.length} className="p-1 border border-black text-center font-extrabold bg-[#FFF2CC] align-middle font-mono w-[64px] min-w-[64px] text-slate-950 text-xs">
                      {isPrint ? (
                        <span className="font-mono font-extrabold text-slate-950 text-xs">{recipientCount}</span>
                      ) : (
                        <input
                          type="number"
                          min="0"
                          disabled={isLocked}
                          value={table.pmCount !== undefined ? table.pmCount : ""}
                          onChange={(e) => {
                            const raw = e.target.value;
                            const val = raw === "" ? 0 : Math.max(0, Number(raw));
                            editCustomTableMeta(table.id, "pmCount", val);
                          }}
                          className="w-full text-center bg-transparent border-0 font-mono font-extrabold p-0.5 text-slate-950 text-xs focus:bg-white focus:ring-1 focus:ring-amber-500 rounded cursor-pointer hover:bg-amber-100/60 disabled:cursor-not-allowed"
                          title="Klik untuk mengedit atau menghapus/mengubah Jumlah Penerima Manfaat"
                        />
                      )}
                    </td>
                  )}
                  
                  <td className="p-1 border border-black text-center font-mono text-slate-950 w-[72px] min-w-[72px] font-semibold text-xs">{b.totalKebutuhanGram.toFixed(1)}</td>
                  <td className="p-1 border border-black text-center font-mono font-bold text-slate-950 w-[72px] min-w-[72px] text-xs">{b.totalKebutuhanKg.toFixed(1)}</td>
                  
                  <td className="p-1 border border-black text-center w-[68px] min-w-[68px]">
                    {isPrint ? (
                      <span className="font-mono text-slate-950">{b.potong || "-"}</span>
                    ) : (
                      <div className="relative group/calc flex items-center justify-center h-full w-full">
                        <input
                          type="text"
                          disabled={isLocked}
                          value={b.potong ?? ""}
                          onChange={(e) => editIngredientInCustomTable(table.id, idx, "potong", e.target.value)}
                          className="w-full text-center bg-white border border-slate-900 rounded-lg font-mono font-bold text-xs p-1 focus:ring-2 focus:ring-indigo-600 focus:outline-none shadow-2xs disabled:cursor-not-allowed disabled:bg-slate-100"
                        />
                        <button
                          type="button"
                          disabled={isLocked}
                          onClick={() => openCalculator(table.id, idx, "potong", String(b.potong ?? ""), b.nama)}
                          className="absolute right-0.5 top-1/2 -translate-y-1/2 opacity-0 group-hover/calc:opacity-100 focus:opacity-100 disabled:hidden bg-white hover:bg-slate-100 border border-slate-300 shadow-xs px-1 py-0.5 rounded text-[10px] text-slate-600 z-10 transition-opacity"
                          title={`Hitung Potong - ${b.nama}`}
                        >
                          🧮
                        </button>
                      </div>
                    )}
                  </td>
                  <td className="p-1 border border-black text-center w-[68px] min-w-[68px]">
                    {isPrint ? (
                      <span className="font-mono text-slate-950">{b.ekor || "-"}</span>
                    ) : (
                      <div className="relative group/calc flex items-center justify-center h-full w-full">
                        <input
                          type="text"
                          value={b.ekor ?? ""}
                          onChange={(e) => editIngredientInCustomTable(table.id, idx, "ekor", e.target.value)}
                          className="w-full text-center bg-white border border-slate-900 rounded-lg font-mono font-bold text-xs p-1 focus:ring-2 focus:ring-indigo-600 focus:outline-none shadow-2xs"
                        />
                        <button
                          type="button"
                          onClick={() => openCalculator(table.id, idx, "ekor", String(b.ekor ?? ""), b.nama)}
                          className="absolute right-0.5 top-1/2 -translate-y-1/2 opacity-0 group-hover/calc:opacity-100 focus:opacity-100 bg-white hover:bg-slate-100 border border-slate-300 shadow-xs px-1 py-0.5 rounded text-[10px] text-slate-600 z-10 transition-opacity"
                          title={`Hitung Ekor - ${b.nama}`}
                        >
                          🧮
                        </button>
                      </div>
                    )}
                  </td>
                  <td
                    onClick={() => !isPrint && openBufferConfig(table.id, idx, b)}
                    className={`p-1 border border-black text-center w-[80px] min-w-[80px] bg-slate-50/50 ${!isPrint ? "cursor-pointer hover:bg-indigo-50/70 transition-all group/buffer" : ""}`}
                    title={!isPrint ? "Klik untuk memilih basis Buffer (Kg, Potong, Ekor)" : undefined}
                  >
                    <div className="flex flex-col items-center justify-center h-full min-h-[36px]">
                      <span className="font-mono text-slate-950 text-xs font-semibold">
                        {typeof b.buah === "number" && b.buah >= 0 ? b.buah.toFixed(1) : "-"}
                      </span>
                      {!isPrint && (
                        <span className="text-[8px] text-indigo-600 font-extrabold uppercase tracking-wider block leading-none mt-0.5 opacity-70 group-hover/buffer:opacity-100 transition-opacity">
                          {b.bufferBase === "kg" ? "KG" : b.bufferBase === "potong" ? "Ptg" : b.bufferBase === "ekor" ? "Ekr" : b.bufferBase === "custom" ? "Cust" : "Auto"} ⚙️
                        </span>
                      )}
                    </div>
                  </td>
                  <td
                    onClick={() => !isPrint && openBufferConfig(table.id, idx, b)}
                    className={`p-1 border border-black text-center w-[90px] min-w-[90px] bg-[#E6F0FA]/30 ${!isPrint ? "cursor-pointer hover:bg-indigo-50/70 transition-all group/jumlah" : ""}`}
                    title={!isPrint ? "Klik untuk mengatur rumus Jumlah + Buffer" : undefined}
                  >
                    <div className="flex flex-col items-center justify-center h-full min-h-[36px]">
                      <span className="font-mono text-slate-950 text-xs font-bold text-indigo-950">
                        {typeof b.butir === "number" && b.butir >= 0 ? b.butir.toFixed(1) : "-"}
                      </span>
                      {!isPrint && (
                        <span className="text-[8px] text-indigo-700 font-extrabold uppercase tracking-wider block leading-none mt-0.5 opacity-70 group-hover/jumlah:opacity-100 transition-opacity">
                          {(() => {
                            const val = b.jumlahBufferChoice || "auto";
                            if (val === "auto") return "Auto";
                            if (val === "kg_with") return "KG + Buf";
                            if (val === "kg_without") return "KG Saja";
                            if (val === "potong_with") return "Ptg + Buf";
                            if (val === "potong_without") return "Ptg Saja";
                            if (val === "ekor_with") return "Ekr + Buf";
                            if (val === "ekor_without") return "Ekr Saja";
                            if (val === "custom_with") return "Cust + Buf";
                            if (val === "custom_without") return "Cust Saja";
                            return val;
                          })()} ⚙️
                        </span>
                      )}
                    </div>
                  </td>
                  
                  <td className="p-1 border border-black text-center w-[130px] min-w-[130px]">
                    {isPrint ? (
                      b.hargaSatuan > 0 ? (
                        <div className="flex items-center justify-between px-1 w-full font-mono text-xs font-bold text-slate-950">
                          <span className="text-slate-500">Rp</span>
                          <span>{formatRupiah(b.hargaSatuan).replace("Rp", "").trim()}</span>
                        </div>
                      ) : (
                        <div className="px-1 w-full h-4" />
                      )
                    ) : (
                      <div className="flex items-center justify-center gap-1 w-full">
                        <div className="flex items-center gap-1 bg-white/50 px-1 rounded border border-slate-200 w-full max-w-[84px]">
                          <span className="text-[10px] font-bold text-slate-400">Rp</span>
                          <input
                            type="text"
                            inputMode="numeric"
                            value={(b.hargaSatuan || 0) > 0 ? formatThousandSeparator(b.hargaSatuan) : ""}
                            onChange={(e) => editIngredientInCustomTable(table.id, idx, "hargaSatuan", parseThousandSeparator(e.target.value))}
                            className="w-full text-right bg-transparent border-0 font-mono font-bold p-0 focus:ring-0 text-slate-950 text-xs"
                          />
                        </div>
                        <PriceCalculatorPopover
                          initialValue={b.hargaSatuan || 0}
                          onApply={(val) => editIngredientInCustomTable(table.id, idx, "hargaSatuan", val)}
                          placeholder="Hitung Harga Satuan"
                          ingredientName={b.nama}
                        />
                      </div>
                    )}
                  </td>
                  <td className="p-1 border border-black border-r-2 border-r-slate-950 text-center w-[136px] min-w-[136px]">
                    <div className="flex items-center justify-between px-1 w-full h-full">
                      <span className="text-slate-500 text-[10px] font-bold">Rp</span>
                      <div className="flex items-center gap-1 font-mono text-xs font-bold text-slate-950 whitespace-nowrap">
                        <span>{formatRupiah(b.hargaTotal).replace("Rp", "").trim()}</span>
                      </div>
                    </div>
                  </td>
                  {!isPrint && (
                    <td className="p-1 border border-black border-l-2 border-l-slate-950 text-center w-[44px] min-w-[44px] no-print">
                      <button
                        type="button"
                        onClick={() => removeIngredientFromCustomTable(table.id, b.id, idx)}
                        className="p-0.5 text-slate-400 hover:text-rose-600 rounded"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
          
          <tfoot className="border border-black font-semibold text-slate-950 text-xs text-center">
            {/* ROW 1: KANDUNGAN GIZI + JUMLAH */}
            <tr className="border border-black">
              {/* Left Part: Kandungan Gizi (cols 1-10) */}
              <td colSpan={5} className="p-1.5 border border-black font-extrabold text-black uppercase bg-[#92D050] text-center">
                KANDUNGAN GIZI
              </td>
              <td className="p-1.5 border border-black text-center font-mono font-extrabold text-black w-[54px] min-w-[54px] bg-[#92D050]">
                {sumEnergi.toFixed(1)}
              </td>
              <td className="p-1.5 border border-black text-center font-mono font-extrabold text-black w-[56px] min-w-[56px] bg-[#92D050]">
                {sumProtein.toFixed(1)}
              </td>
              <td className="p-1.5 border border-black text-center font-mono font-extrabold text-black w-[56px] min-w-[56px] bg-[#92D050]">
                {sumLemak.toFixed(1)}
              </td>
              <td className="p-1.5 border border-black text-center font-mono font-extrabold text-black w-[56px] min-w-[56px] bg-[#92D050]">
                {sumKH.toFixed(1)}
              </td>
              <td className="p-1.5 border border-black text-center font-mono font-extrabold text-black w-[56px] min-w-[56px] bg-[#92D050]">
                {sumSerat.toFixed(1)}
              </td>

              {/* Right Part: JUMLAH (cols 11-22) */}
              <td colSpan={10} className="p-1.5 border border-black border-r-2 border-r-slate-950 text-right pr-4 uppercase text-slate-950 font-black bg-[#BFBFBF]">
                JUMLAH
              </td>
              <td className="p-1 border border-black border-l-2 border-l-slate-950 border-r-2 border-r-slate-950 bg-[#BFBFBF]">
                <div className="flex items-center justify-between px-1 w-full font-mono text-xs font-black text-slate-950">
                  <span className="text-slate-600 font-black">Rp</span>
                  <span className="font-black">{formatRupiah(totalBahanCost).replace("Rp", "").trim()}</span>
                </div>
              </td>
              {!isPrint && (
                <td className="p-1 border border-black border-l-2 border-l-slate-950 bg-[#BFBFBF] no-print"></td>
              )}
            </tr>

            {/* ROW 2: KEBUTUHAN RUJUKAN AKG + (BUMBU 10% OR HARGA PER PORSI) */}
            <tr className="border border-black">
              {/* Left Part: Rujukan AKG (cols 1-10) */}
              <td colSpan={5} className="p-1.5 border border-black font-extrabold text-black uppercase bg-[#92D050] text-center">
                KEBUTUHAN RUJUKAN AKG PORSI {table.porsi === "besar" ? "BESAR" : "KECIL"}
              </td>
              
              {/* ENERGI */}
              <td className="p-1 border border-black text-center font-mono font-bold text-black w-[54px] min-w-[54px] bg-[#92D050]">
                {isPrint ? (
                  <span>{targetEnergi > 0 ? targetEnergi.toFixed(1) : "-"}</span>
                ) : (
                  <DecimalInput
                    placeholder=""
                    value={targetEnergi > 0 ? Number(targetEnergi.toFixed(1)) : 0}
                    onValueChange={(val) => handleAkgValChange(table.porsi, "energi", val, "custom", table.akgType, table.id)}
                    className="w-full text-center bg-[#C6E0B4] hover:bg-white focus:bg-white border border-emerald-700/40 focus:ring-2 focus:ring-indigo-600 font-mono font-extrabold px-0.5 py-1 rounded-md text-slate-900 text-xs tabular-nums shadow-2xs transition-all"
                  />
                )}
              </td>

              {/* PROTEIN */}
              <td className="p-1 border border-black text-center font-mono font-bold text-black w-[56px] min-w-[56px] bg-[#92D050]">
                {isPrint ? (
                  <span>{targetProtein > 0 ? targetProtein.toFixed(1) : "-"}</span>
                ) : (
                  <DecimalInput
                    placeholder=""
                    value={targetProtein > 0 ? Number(targetProtein.toFixed(1)) : 0}
                    onValueChange={(val) => handleAkgValChange(table.porsi, "protein", val, "custom", table.akgType, table.id)}
                    className="w-full text-center bg-[#C6E0B4] hover:bg-white focus:bg-white border border-emerald-700/40 focus:ring-2 focus:ring-indigo-600 font-mono font-extrabold px-0.5 py-1 rounded-md text-slate-900 text-xs tabular-nums shadow-2xs transition-all"
                  />
                )}
              </td>

              {/* LEMAK */}
              <td className="p-1 border border-black text-center font-mono font-bold text-black w-[56px] min-w-[56px] bg-[#92D050]">
                {isPrint ? (
                  <span>{targetLemak > 0 ? targetLemak.toFixed(1) : "-"}</span>
                ) : (
                  <DecimalInput
                    placeholder=""
                    value={targetLemak > 0 ? Number(targetLemak.toFixed(1)) : 0}
                    onValueChange={(val) => handleAkgValChange(table.porsi, "lemak", val, "custom", table.akgType, table.id)}
                    className="w-full text-center bg-[#C6E0B4] hover:bg-white focus:bg-white border border-emerald-700/40 focus:ring-2 focus:ring-indigo-600 font-mono font-extrabold px-0.5 py-1 rounded-md text-slate-900 text-xs tabular-nums shadow-2xs transition-all"
                  />
                )}
              </td>

              {/* KH */}
              <td className="p-1 border border-black text-center font-mono font-bold text-black w-[56px] min-w-[56px] bg-[#92D050]">
                {isPrint ? (
                  <span>{targetKH > 0 ? targetKH.toFixed(1) : "-"}</span>
                ) : (
                  <DecimalInput
                    placeholder=""
                    value={targetKH > 0 ? Number(targetKH.toFixed(1)) : 0}
                    onValueChange={(val) => handleAkgValChange(table.porsi, "kh", val, "custom", table.akgType, table.id)}
                    className="w-full text-center bg-[#C6E0B4] hover:bg-white focus:bg-white border border-emerald-700/40 focus:ring-2 focus:ring-indigo-600 font-mono font-extrabold px-0.5 py-1 rounded-md text-slate-900 text-xs tabular-nums shadow-2xs transition-all"
                  />
                )}
              </td>

              {/* SERAT */}
              <td className="p-1 border border-black text-center font-mono font-bold text-black w-[56px] min-w-[56px] bg-[#92D050]">
                {isPrint ? (
                  <span>{targetSerat > 0 ? targetSerat.toFixed(1) : ""}</span>
                ) : (
                  <DecimalInput
                    placeholder="-"
                    value={targetSerat > 0 ? Number(targetSerat.toFixed(1)) : 0}
                    onValueChange={(val) => handleAkgValChange(table.porsi, "serat", val, "custom", table.akgType, table.id)}
                    title="Serat tidak memiliki rujukan AKG standar; isi manual jika diperlukan"
                    className="w-full text-center bg-[#C6E0B4] hover:bg-white focus:bg-white border border-emerald-700/40 focus:ring-2 focus:ring-indigo-600 font-mono font-extrabold px-0.5 py-1 rounded-md text-slate-900 placeholder:text-slate-600/60 text-xs tabular-nums shadow-2xs transition-all"
                  />
                )}
              </td>

              {planningMode === "all_ingredients" ? (
                <>
                  {/* Right Part: HARGA PER PORSI (cols 11-22) */}
                  <td colSpan={10} className="p-1.5 border border-black border-r-2 border-r-slate-950 text-right pr-4 uppercase text-slate-950 font-black bg-[#A9D08E]">
                    HARGA PER PORSI
                  </td>
                  <td className={`p-1 border border-black border-l-2 border-l-slate-950 border-r-2 border-r-slate-950 ${calculatedCostPerPorsi > targetPrice ? "bg-[#FF0000]" : "bg-[#00B050]"}`}>
                    <div className="flex items-center justify-between px-1 w-full font-mono text-xs font-black text-slate-950 print:text-black">
                      <span className="text-slate-950 print:text-black font-black">Rp</span>
                      <span className="font-black text-slate-950 print:text-black">{formatRupiah(calculatedCostPerPorsi).replace("Rp", "").trim()}</span>
                    </div>
                  </td>
                  {!isPrint && (
                    <td className={`p-1 border border-black border-l-2 border-l-slate-950 no-print ${calculatedCostPerPorsi > targetPrice ? "bg-[#FF0000]" : "bg-[#00B050]"}`}></td>
                  )}
                </>
              ) : (
                <>
                  {/* Right Part: BUMBU CUSTOM % (cols 11-22) */}
                  <td colSpan={10} className="p-1.5 border border-black border-r-2 border-r-slate-950 text-right pr-4 uppercase text-slate-950 font-black bg-[#FFFF00]">
                    BUMBU {activeBumbuPct}%
                  </td>
                  <td className="p-1 border border-black border-l-2 border-l-slate-950 border-r-2 border-r-slate-950 bg-[#FFFF00]">
                    <div className="flex items-center justify-between px-1 w-full font-mono text-xs font-black text-slate-950">
                      <span className="text-slate-600 font-black">Rp</span>
                      <span className="font-black">{formatRupiah(bumbuCost).replace("Rp", "").trim()}</span>
                    </div>
                  </td>
                  {!isPrint && (
                    <td className="p-1 border border-black border-l-2 border-l-slate-950 bg-[#FFFF00] no-print"></td>
                  )}
                </>
              )}
            </tr>

            {/* ROW 3: KEBUTUHAN 90-110% + (JUMLAH+BUMBU % OR BLANK) */}
            <tr className="border border-black">
              {/* Left Part: Kebutuhan 90-110% (cols 1-10) */}
              <td colSpan={5} className="p-1.5 border border-black font-extrabold text-black uppercase bg-[#92D050] text-center">
                KEBUTUHAN 90-110%
              </td>
              
              {[
                { val: pctEnergi, active: targetEnergi > 0 && !isNaN(pctEnergi) && isFinite(pctEnergi) },
                { val: pctProtein, active: targetProtein > 0 && !isNaN(pctProtein) && isFinite(pctProtein) },
                { val: pctLemak, active: targetLemak > 0 && !isNaN(pctLemak) && isFinite(pctLemak) },
                { val: pctKH, active: targetKH > 0 && !isNaN(pctKH) && isFinite(pctKH) },
                { val: pctSerat, active: targetSerat > 0 && !isNaN(pctSerat) && isFinite(pctSerat) },
              ].map((pctInfo, idx) => {
                const isOk = pctInfo.active && pctInfo.val >= 90 && pctInfo.val <= 110;
                const cellBg = pctInfo.active ? (isOk ? '#00B050' : '#FF0000') : '#E2EFDA';
                const cellText = pctInfo.active ? 'black' : '#64748B';
                return (
                  <td 
                    key={idx} 
                    className="p-1.5 border border-black text-center font-mono font-black" 
                    style={{ backgroundColor: cellBg, color: cellText }}
                  >
                    {pctInfo.active ? `${pctInfo.val.toFixed(0)}%` : "-"}
                  </td>
                );
              })}

              {planningMode === "all_ingredients" ? (
                <>
                  <td colSpan={10} className="p-1.5 border border-black bg-slate-50/10"></td>
                  <td className="p-1 border border-black bg-slate-50/10"></td>
                  {!isPrint && (
                    <td className="p-1 border border-black bg-slate-50/10 no-print"></td>
                  )}
                </>
              ) : (
                <>
                  {/* Right Part: JUMLAH+BUMBU % (cols 11-22) */}
                  <td colSpan={10} className="p-1.5 border border-black border-r-2 border-r-slate-950 text-right pr-3 uppercase text-slate-950 font-black bg-[#F8CBAD]">
                    {isPrint ? (
                      <span>JUMLAH+BUMBU {activeBumbuPct}%</span>
                    ) : (
                      <div className="flex items-center justify-end gap-2 flex-wrap">
                        <span>JUMLAH+BUMBU {activeBumbuPct}%</span>
                        <div
                          className="inline-flex items-center rounded-md border border-slate-900/20 bg-white/85 p-0.5 shadow-xs no-print"
                          role="group"
                          aria-label="Pilih Persentase Bumbu"
                        >
                          {[10, 5, 0].map((pct) => {
                            const isSelected = activeBumbuPct === pct;
                            return (
                              <button
                                key={pct}
                                type="button"
                                onClick={() => handleBumbuPctChange(pct)}
                                title={
                                  pct === 10
                                    ? "Bumbu 10% (Dasar)"
                                    : `Ubah persentase bumbu menjadi ${pct}%`
                                }
                                className={`px-2 py-0.5 rounded text-[10px] font-mono font-black transition cursor-pointer ${
                                  isSelected
                                    ? "bg-slate-950 text-white shadow-xs"
                                    : "text-slate-700 hover:bg-amber-100 hover:text-slate-950"
                                }`}
                              >
                                {pct}%
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </td>
                  <td className="p-1 border border-black border-l-2 border-l-slate-950 border-r-2 border-r-slate-950 bg-[#F8CBAD]">
                    <div className="flex items-center justify-between px-1 w-full font-mono text-xs font-black text-slate-950">
                      <span className="text-slate-600 font-black">Rp</span>
                      <span className="font-black">{formatRupiah(subtotalCost).replace("Rp", "").trim()}</span>
                    </div>
                  </td>
                  {!isPrint && (
                    <td className="p-1 border border-black border-l-2 border-l-slate-950 bg-[#F8CBAD] no-print"></td>
                  )}
                </>
              )}
            </tr>

            {/* ROW 4: HARGA PER PORSI */}
            {planningMode === "with_bumbu_10" && (
              <tr className="border border-black font-extrabold text-black">
                {/* Left Part: Empty (cols 1-10) */}
                <td colSpan={10} className="p-1.5 border border-black bg-slate-50/30"></td>

                {/* Right Part: HARGA PER PORSI (cols 11-22) */}
                <td colSpan={10} className="p-1.5 border border-black border-r-2 border-r-slate-950 text-right pr-4 uppercase text-slate-950 font-black bg-[#A9D08E]">
                  HARGA PER PORSI
                </td>
                <td className={`p-1 border border-black border-l-2 border-l-slate-950 border-r-2 border-r-slate-950 ${calculatedCostPerPorsi > targetPrice ? "bg-[#FF0000]" : "bg-[#00B050]"}`}>
                  <div className="flex items-center justify-between px-1 w-full font-mono text-xs font-black text-slate-950 print:text-black">
                    <span className="text-slate-950 print:text-black font-black">Rp</span>
                    <span className="font-black text-slate-950 print:text-black">{formatRupiah(calculatedCostPerPorsi).replace("Rp", "").trim()}</span>
                  </div>
                </td>
                {!isPrint && (
                  <td className={`p-1 border border-black border-l-2 border-l-slate-950 no-print ${calculatedCostPerPorsi > targetPrice ? "bg-[#FF0000]" : "bg-[#00B050]"}`}></td>
                )}
              </tr>
            )}
          </tfoot>
        </table>
      </div>
      {!isPrint &&
        renderOverBudgetNotice(
          `custom_${table.id}`,
          table.namaTabel || (table.porsi === "besar" ? "Porsi Besar Kustom" : "Porsi Kecil Kustom"),
          calculatedCostPerPorsi,
          targetPrice,
          recipientCount,
          items
        )}
      </>
    );
  };

  return (
    <div id="food-cost-container" className="space-y-6">
      {/* 1. Injected Print Styles */}
      <style dangerouslySetInnerHTML={{ __html: `
        @media print {
          @page {
            size: A4 landscape;
            margin: 6mm 8mm;
          }
          html, body, #sisper-app-root, main, #food-cost-container {
            height: auto !important;
            overflow: visible !important;
            max-width: none !important;
            margin: 0 !important;
            padding: 0 !important;
            background-color: white !important;
            color: black !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .no-print, header, nav, footer, .sidebar, button, .tab-bar, #select-fc-day, #select-fc-group, #select-fc-type {
            display: none !important;
          }
          #print-area-food-cost {
            display: block !important;
            width: 100% !important;
            position: relative !important;
            left: 0 !important;
            right: 0 !important;
            top: 0 !important;
            margin: 0 auto !important;
            padding: 0 !important;
          }
          /* Centered block layout */
          #print-area-food-cost > div {
            margin: 0 auto !important;
            width: 100% !important;
            max-width: 100% !important;
            display: block !important;
          }
          /* Enforce compact layout and prevent spill */
          #print-area-food-cost table {
            width: 100% !important;
            table-layout: fixed !important;
            border-collapse: collapse !important;
            margin: 0 auto !important;
          }
          #print-area-food-cost th, #print-area-food-cost td {
            font-size: 8px !important;
            padding: 2px 2px !important;
            line-height: 1.12 !important;
            word-wrap: break-word !important;
            white-space: normal !important;
            overflow: hidden !important;
            text-overflow: ellipsis !important;
            border: 1px solid black !important;
          }

          input, select {
            border: none !important;
            background: transparent !important;
            box-shadow: none !important;
            outline: none !important;
            padding: 0 !important;
            font-size: inherit !important;
            color: black !important;
          }
        }
      `}} />

      {/* 1. Panel Tanggal Perencanaan & Simpan/Kunci Lembar Kerja (di atas header Nilai Gizi & Food Cost) */}
      <div className="no-print">
        <UniformWorkingDayPanel
          dates={fcEffectiveDates}
          totalDays={totalDays}
          selectedDay={selectedDay}
          onSelectDay={setSelectedDay}
          lockedDateKeys={lockedDateKeys}
          filledDayNumbers={filledFoodCostDays}
          panelLabel="Nilai Gizi & Food Cost"
          onToggleDateLock={onToggleDateLock}
          isScheduleLocked={isScheduleLocked}
          onActiveDayChange={onActiveDayChange}
          onToggleScheduleLock={onToggleScheduleLock}
          onOpenGlobalScheduleConfig={onOpenGlobalScheduleConfig}
          todayIso={todayIso}
          panelIdPrefix="fc-day"
          saveSync={saveSync}
          rightExtra={
            <div
              className={`flex items-center gap-1.5 rounded-lg px-2 py-1 border ${
                fcDateError
                  ? "bg-rose-50 border-rose-400 ring-2 ring-rose-500/20"
                  : "bg-slate-50 border-slate-200"
              }`}
              title={`Sesuaikan tanggal dalam periode aktif (${activePeriodBounds.periodLabel})`}
            >
              <span
                className={`text-[10px] font-bold uppercase whitespace-nowrap ${
                  fcDateError ? "text-rose-700" : "text-slate-500"
                }`}
              >
                Tgl Hari Ini:
              </span>
              <input
                id="input-foodcost-active-date"
                type="date"
                disabled={isLocked}
                min={activePeriodBounds.minDate || undefined}
                max={activePeriodBounds.maxDate || undefined}
                value={rawDateStr}
                onChange={(e) => {
                  const nextDate = e.target.value;
                  if (!nextDate) {
                    setFcDateError(null);
                    updateDayData({
                      ...currentDayData,
                      tanggal: scheduleDates[dayIndex] || undefined,
                    });
                    return;
                  }
                  const res = validateDateAgainstActivePeriod(
                    nextDate,
                    scheduleDates,
                    effectiveScheduleConfig,
                    { fieldLabel: "Tanggal Hari Ini (Food Cost)" }
                  );
                  if (!res.valid) {
                    const msg =
                      res.error ||
                      `Tanggal berada di luar periode perencanaan aktif (${activePeriodBounds.periodLabel}).`;
                    setFcDateError(msg);
                    setFcNotice({ type: "warning", text: msg });
                    return;
                  }
                  setFcDateError(null);
                  updateDayData({
                    ...currentDayData,
                    tanggal: res.isoDate || undefined,
                  });
                }}
                className="bg-transparent border-0 text-[11px] font-bold text-slate-800 focus:outline-none focus:ring-0 p-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              />
            </div>
          }
        />

        {fcDateError && (
          <div
            role="alert"
            className="mt-3 px-4 py-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-bold flex items-center justify-between gap-3"
          >
            <span className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{fcDateError}</span>
            </span>
            <button
              type="button"
              onClick={() => setFcDateError(null)}
              className="p-1 rounded-lg hover:bg-rose-100 text-rose-700 cursor-pointer shrink-0"
              aria-label="Tutup peringatan tanggal"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* 2. Top Navigation header & Mode Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4 no-print">
        <div>
          <h3 className="text-base font-black text-slate-800 flex items-center gap-2 flex-wrap">
            <Calculator className="w-5 h-5 text-indigo-600" />
            <span>NILAI GIZI &amp; FOOD COST SPPG</span>
            {isLocked && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 border border-emerald-300 text-emerald-800 text-[10px] font-black uppercase">
                <Lock className="w-3 h-3" />
                TERKUNCI (H-{selectedDay})
              </span>
            )}
          </h3>
          <p className="text-xs text-slate-500">
            Kalkulasi nilai gizi rujukan AKG, unit cost, penyusutan (buffer), dan ekspor Word A4/F4 &amp; Excel presisi.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0 self-end sm:self-center">
          <WordDownloadControl
            paperSize={paperSize}
            onPaperSizeChange={setPaperSize}
            defaultOrientation="landscape"
            previewTitle={`Nilai Gizi & Food Cost Hari Ke-${selectedDay}`}
            onDownload={handleExportWord}
          />
          <button
            id="btn-fc-export-excel"
            type="button"
            onClick={handleExportExcel}
            className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center gap-2 transition cursor-pointer whitespace-nowrap shadow-xs"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Unduh Excel (.XLSX)
          </button>
          {onSendToNotaPesanan && (
            <button
              type="button"
              id="btn-send-fc-to-nota"
              onClick={() => {
                if (!isLocked) {
                  onFoodCostDaysChange([...foodCostDays]);
                }
                onSendToNotaPesanan();
              }}
              className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-2 transition cursor-pointer whitespace-nowrap shadow-xs"
              title="Kirim perencanaan Food Cost dan langsung menuju ke panel PO Bahan"
            >
              <Send className="w-3.5 h-3.5" />
              Kirim Perencanaan
            </button>
          )}
        </div>
      </div>

      {/* Panel Penyimpanan & Setup Database Per Tanggal (langsung di bawah header Nilai Gizi & Food Cost) */}
      {databasePanelProps && (
        <DatabaseCommandPanel
          variant="embedded"
          selectedDay={selectedDay}
          activeDateKey={activeDateKey}
          formattedActiveDate={
            activeDateKey ? formatScheduleIndonesianDate(activeDateKey) : ""
          }
          onSelectDay={(dNum) => setSelectedDay(dNum)}
          {...databasePanelProps}
        />
      )}

      {/* Inline Non-Blocking Feedback Banner */}
      {fcNotice && (
        <div
          className={`px-4 py-3 rounded-xl border flex items-center justify-between gap-3 text-xs font-bold no-print ${
            fcNotice.type === "warning"
              ? "bg-amber-50 border-amber-300 text-amber-900"
              : fcNotice.type === "success"
                ? "bg-emerald-50 border-emerald-300 text-emerald-900"
                : "bg-indigo-50 border-indigo-200 text-indigo-900"
          }`}
        >
          <span className="flex items-center gap-2">
            {fcNotice.type === "warning" ? (
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            ) : fcNotice.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <Info className="w-4 h-4 text-indigo-600 shrink-0" />
            )}
            {fcNotice.text}
          </span>
          <button
            type="button"
            onClick={() => setFcNotice(null)}
            className="p-1 rounded-lg hover:bg-black/5 transition cursor-pointer shrink-0"
            title="Tutup pesan"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* --- KALKULATOR FOOD COST --- */}
      <div className="space-y-6 no-print">

          {/* Pilah Kategori Porsi Kecil & Porsi Besar + Masing-Masing 1 Kategori / Gabung Pilihan */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-4 sm:px-5 bg-slate-50/80 border-b border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start sm:items-center gap-3">
                <div className="p-2 rounded-xl bg-indigo-100 text-indigo-700 shrink-0">
                  <Layers className="w-4 h-4" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="text-xs font-black text-slate-900 uppercase tracking-wide">
                      Pilih &amp; Pilah Kategori Food Cost
                    </h4>
                    <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-800 border border-indigo-200 text-[10px] font-black inline-flex items-center gap-1">
                      <Calendar className="w-3 h-3" />
                      Hari {selectedDay} · {currentCalendarDate || activeDateKey}
                    </span>
                    {isLocked && (
                      <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 border border-emerald-300 text-[10px] font-black inline-flex items-center gap-1">
                        <Lock className="w-3 h-3" />
                        Kategori Tanggal Ini Terkunci
                      </span>
                    )}
                    {appliedConfig.confirmed ? (
                      <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 border border-emerald-200 text-[10px] font-black uppercase">
                        Aktif: {resolvedCategoryEntries.length} Panel Food Cost (Tersinkron Master Menu)
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-black uppercase">
                        Menunggu Pemilihan &amp; Konfirmasi
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Pemilihan kategori mengikuti setiap tanggal perencanaan &amp; tersinkronisasi otomatis dengan Master Menu.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsSelectorExpanded((prev) => !prev)}
                className="px-3.5 py-2 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5 self-start sm:self-center shrink-0 cursor-pointer transition"
              >
                {isSelectorExpanded ? (
                  <>
                    <ChevronUp className="w-3.5 h-3.5" />
                    Tutup Pengaturan Kategori
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-3.5 h-3.5" />
                    Atur / Satukan Kategori
                  </>
                )}
              </button>
            </div>

            {isSelectorExpanded && (
              <fieldset disabled={isLocked} className={`p-3 sm:p-5 space-y-3.5 sm:space-y-5 min-w-0 ${isLocked ? "opacity-80" : ""}`}>
                {/* Step 1: Per-Kategori + Selective Merge UI */}
                {(() => {
                  const rawCurrentGroups =
                    draftCategoryGroupsByGroup[activeGroupKey] || buildDefaultGroupsForTabGroup(activeGroupKey);
                  const currentGroups = filterGroupsToInputtedPM(rawCurrentGroups);
                  const assignedIds = new Set(currentGroups.flatMap((g) => g.sasaranIds));
                  const omittedCategories = availableCategoriesForDay.filter((s) => !assignedIds.has(s.id));

                  return (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="text-[10px] font-black text-slate-500 uppercase tracking-wider block">
                            1. Kelola Kelompok Sasaran &amp; Satukan Kategori Terpilih
                          </span>
                          <p className="text-[11px] text-slate-500">
                            Menampilkan hanya kategori yang terinput (PM &gt; 0) di Tabel 2 Penerima Manfaat. Centang minimal 2 kartu kategori (Standar maupun{" "}
                            <strong className="text-orange-700">Diet Alergi</strong>) lalu klik{" "}
                            <strong className="text-indigo-700">Satukan Kategori Terpilih</strong> untuk menggabungkan jadi 1 Food Cost, atau klik <strong>Pisahkan</strong> untuk memecah kembali.
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={handleKeepOnlyPmPositiveCategories}
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[10px] font-extrabold transition cursor-pointer"
                          >
                            Hanya Ada PM &gt; 0
                          </button>
                          <button
                            type="button"
                            onClick={() => handleResetToSingleCategories(false)}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-700 text-[10px] font-extrabold transition cursor-pointer"
                          >
                            Sesuai Kelompok + Alergi
                          </button>
                          <button
                            type="button"
                            onClick={() => handleResetToSingleCategories(true)}
                            className="px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 text-[10px] font-extrabold transition cursor-pointer"
                          >
                            Semua {availableCategoriesForDay.length} Kategori Terinput
                          </button>
                          <button
                            type="button"
                            onClick={handleAddAllAlergiCategories}
                            className="px-2.5 py-1.5 rounded-lg bg-orange-50 hover:bg-orange-100 border border-orange-200 text-orange-800 text-[10px] font-extrabold transition cursor-pointer"
                          >
                            + Kategori Alergi
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowCrossGroupPicker((prev) => !prev)}
                            className={`px-2.5 py-1.5 rounded-lg border text-[10px] font-extrabold transition cursor-pointer ${
                              showCrossGroupPicker
                                ? "bg-amber-100 border-amber-300 text-amber-900"
                                : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"
                            }`}
                          >
                            + Tambah Kategori Lainnya ({omittedCategories.length})
                          </button>
                        </div>
                      </div>

                      {currentGroups.length === 0 ? (
                        <div className="p-5 rounded-xl bg-slate-50 border border-dashed border-slate-300 text-center text-xs text-slate-500">
                          {availableCategoriesForDay.length === 0
                            ? "Belum ada kategori penerima manfaat yang terinput (jumlah PM > 0) di Tabel 2 tab Penerima Manfaat. Silakan input penerima manfaat terlebih dahulu."
                            : "Belum ada kategori terpilih untuk ditampilkan. Klik salah satu kategori di bawah atau klik 'Semua Kategori Terinput'."}
                        </div>
                      ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                        {currentGroups.map((g) => {
                          const isChecked = mergeSelectedGroupIds.includes(g.id);
                          const autoPm = getEntryAutoPmCount(g.sasaranIds, g.porsi);
                          const isMerged = g.sasaranIds.length > 1;
                          const isAlergiGroup = g.sasaranIds.some((id) => isAlergiSasaranId(id));

                          return (
                            <div
                              key={g.id}
                              className={`rounded-xl border p-3 transition flex flex-col justify-between gap-2 ${
                                isChecked
                                  ? "bg-indigo-50/80 border-indigo-400 ring-2 ring-indigo-500/20 shadow-xs"
                                  : isAlergiGroup
                                    ? "bg-orange-50/50 border-orange-300"
                                    : isMerged
                                      ? "bg-amber-50/50 border-amber-300"
                                      : "bg-slate-50/60 border-slate-200 hover:border-slate-300"
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <label className="flex items-start gap-2 cursor-pointer min-w-0 flex-1">
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    onChange={() => toggleMergeSelection(g.id)}
                                    className="mt-0.5 rounded border-indigo-300 text-indigo-600 focus:ring-indigo-500 shrink-0"
                                  />
                                  <div className="min-w-0">
                                    <span className="text-xs font-black text-slate-900 block break-words leading-snug">
                                      {g.title}
                                    </span>
                                    <div className="flex flex-wrap items-center gap-1 mt-1">
                                      <span
                                        className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${
                                          g.porsi === "besar"
                                            ? "bg-amber-100 text-amber-800"
                                            : "bg-cyan-100 text-cyan-800"
                                        }`}
                                      >
                                        {g.porsi === "besar" ? "Porsi Besar" : "Porsi Kecil"}
                                      </span>
                                      {isAlergiGroup && (
                                        <span className="px-1.5 py-0.5 rounded bg-orange-100 text-orange-800 text-[9px] font-black uppercase">
                                          Diet Alergi
                                        </span>
                                      )}
                                      <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[9px] font-mono font-bold text-slate-700">
                                        {autoPm} PM
                                        {g.sasaranIds.includes("sampel") &&
                                          sampelRowInDay &&
                                          (Number(sampelRowInDay.porsiBesar) || 0) > 0 &&
                                          (Number(sampelRowInDay.porsiKecil) || 0) > 0 &&
                                          ` (B:${sampelRowInDay.porsiBesar} · K:${sampelRowInDay.porsiKecil})`}
                                      </span>
                                      {isMerged && (
                                        <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[9px] font-black">
                                          Gabungan {g.sasaranIds.length}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </label>

                                <div className="flex items-center gap-1 shrink-0">
                                  {isMerged && (
                                    <button
                                      type="button"
                                      onClick={() => handleSplitMergedGroup(g.id)}
                                      title="Pisahkan kembali menjadi kategori masing-masing"
                                      className="px-2 py-1 rounded-lg bg-white hover:bg-amber-100 border border-amber-300 text-amber-800 text-[10px] font-extrabold flex items-center gap-1 cursor-pointer transition"
                                    >
                                      <Split className="w-3 h-3" />
                                      Pisahkan
                                    </button>
                                  )}
                                  {currentGroups.length > 1 && (
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveGroupFromActive(g.id)}
                                      title="Hapus kategori ini dari tampilan & sinkronkan ke Master Menu"
                                      className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </div>

                              {isMerged && (
                                <div className="text-[10px] text-slate-600 bg-white/80 rounded-lg px-2 py-1 border border-amber-200/70 font-semibold">
                                  Termasuk: {g.sasaranIds.map((id) => getSasaranLabel(id)).join(", ")}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                      )}

                      {/* Merge Selected Categories Action Bar */}
                      {mergeSelectedGroupIds.length >= 2 && (
                        <div className="p-3.5 rounded-xl bg-indigo-50 border-2 border-indigo-300 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                          <div className="flex flex-col sm:flex-row sm:items-center gap-2 flex-1">
                            <span className="text-xs font-black text-indigo-950 shrink-0">
                              {mergeSelectedGroupIds.length} Kategori Dipilih:
                            </span>
                            <input
                              type="text"
                              value={mergeCustomTitle}
                              onChange={(e) => setMergeCustomTitle(e.target.value)}
                              placeholder="Nama Food Cost gabungan (opsional, kosongkan agar otomatis)"
                              className="flex-1 bg-white border border-indigo-200 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                            />
                            <select
                              value={mergeCustomPorsi}
                              onChange={(e) => setMergeCustomPorsi(e.target.value as "auto" | "kecil" | "besar")}
                              className="bg-white border border-indigo-200 rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-800 focus:outline-none"
                            >
                              <option value="auto">Plafon &amp; Porsi Otomatis</option>
                              <option value="besar">Tetapkan Porsi Besar</option>
                              <option value="kecil">Tetapkan Porsi Kecil</option>
                            </select>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={handleMergeSelectedDraftGroups}
                              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black flex items-center gap-1.5 shadow-xs transition cursor-pointer"
                            >
                              <Combine className="w-3.5 h-3.5" />
                              Satukan {mergeSelectedGroupIds.length} Kategori Terpilih menjadi 1 Food Cost
                            </button>
                            <button
                              type="button"
                              onClick={() => setMergeSelectedGroupIds([])}
                              className="px-3 py-2 bg-white hover:bg-slate-100 border border-slate-200 text-slate-600 rounded-xl text-xs font-bold transition cursor-pointer"
                            >
                              Batal Pilih
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Omitted / Cross-Group & Alergi Categories Picker */}
                      {(showCrossGroupPicker || omittedCategories.length > 0) && omittedCategories.length > 0 && (
                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2">
                          <span className="text-[10px] font-black text-slate-500 uppercase tracking-wider block">
                            Tambahkan Kategori Terinput Lainnya ke Panel Food Cost &amp; Master Menu:
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {omittedCategories.map((s) => {
                              const defPorsi = resolveDefaultPorsiForSasaran(s.id);
                              const cnt = getSasaranPmCount(s.id, defPorsi);
                              const isAlg = !!s.isAlergi;
                              return (
                                <button
                                  key={s.id}
                                  type="button"
                                  onClick={() => handleAddSingleCategoryToActive(s.id)}
                                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold transition cursor-pointer inline-flex items-center gap-1 ${
                                    isAlg
                                      ? "bg-orange-50/70 hover:bg-orange-100 border-orange-200 text-orange-900"
                                      : "bg-white hover:bg-indigo-50 border-slate-200 hover:border-indigo-300 text-slate-700 hover:text-indigo-800"
                                  }`}
                                >
                                  <Plus className={`w-3 h-3 ${isAlg ? "text-orange-600" : "text-indigo-600"}`} />
                                  {s.label}
                                  <span className={`text-[10px] font-mono ${isAlg ? "text-orange-700" : "text-slate-400"}`}>
                                    ({cnt})
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Step 2: Confirmation & Apply-All CTA */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-100">
                  <div className="text-[11px] text-slate-600 font-semibold">
                    Panel aktif Hari {selectedDay}:{" "}
                    <span className="font-black text-slate-900">
                      {filterGroupsToInputtedPM(draftCategoryGroupsByGroup[activeGroupKey] || buildDefaultGroupsForTabGroup(activeGroupKey)).length} Panel Kategori Food Cost
                    </span>
                    {isLocked && (
                      <span className="ml-2 text-emerald-700 font-bold">
                        (Terkunci — pemilihan kategori tidak dapat diubah)
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      id="btn-confirm-fc-categories"
                      disabled={isLocked}
                      onClick={handleOpenCategoryConfirmModal}
                      className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl text-xs font-black flex items-center justify-center gap-2 shadow-sm transition cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      Konfirmasi &amp; Tampilkan Food Cost Otomatis
                    </button>
                  </div>
                </div>
              </fieldset>
            )}
          </div>

          {/* RAB & Realisasi Belanja Dashboard */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* 1. Rencana Anggaran Biaya (RAB) */}
            <div className="bg-gradient-to-br from-emerald-50 to-emerald-100/40 p-4 rounded-2xl border border-emerald-100 shadow-xs flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-black text-emerald-800 uppercase tracking-wider block">
                    Rencana Anggaran Biaya (RAB Harian)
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
                    Rp {formatThousandSeparator(totalRAB)}
                  </span>
                </div>
              </div>
              <div className="text-[10px] text-emerald-700 font-semibold mt-3 space-y-0.5 border-t border-emerald-200/50 pt-2 font-mono">
                {includeKecilInDashboard && (
                  <div>Kecil: {pmKecil} PM x Rp {formatThousandSeparator(activeTargetPriceKecil)} = Rp {formatThousandSeparator(rabPorsiKecil)}</div>
                )}
                {includeBesarInDashboard && (
                  <div>Besar: {pmBesar} PM x Rp {formatThousandSeparator(activeTargetPriceBesar)} = Rp {formatThousandSeparator(rabPorsiBesar)}</div>
                )}
                {activeCustomTables && activeCustomTables.map((t) => {
                  const tRAB = (Number(t.pmCount) || 0) * (Number(t.plafon) || (t.porsi === "besar" ? activeTargetPriceBesar : activeTargetPriceKecil));
                  return (
                    <div key={t.id} className="text-purple-800 font-bold">
                      {t.namaTabel}: {t.pmCount || 0} PM x Rp {formatThousandSeparator(t.plafon || 0)} = Rp {formatThousandSeparator(tRAB)}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 2. Realisasi Belanja Harian */}
            <div className="bg-gradient-to-br from-indigo-50 to-indigo-100/40 p-4 rounded-2xl border border-indigo-100 shadow-xs flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black text-indigo-800 uppercase tracking-wider block">
                    Rincian Hitungan Food Cost
                  </span>
                  <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 border border-indigo-200">
                    {planningMode === "with_bumbu_10" ? `+${activeBumbuPct}% Bumbu` : "Uraian Bumbu"}
                  </span>
                </div>
                <div className="mt-2 flex items-baseline justify-between gap-1">
                  <span className="text-xl font-black text-indigo-900 font-mono">
                    Rp {formatThousandSeparator(totalActualCost)}
                  </span>
                  {planningMode === "with_bumbu_10" && (
                    <div className="text-right">
                      <span className="text-[9px] font-extrabold text-indigo-600 block uppercase tracking-tight">Total Bumbu {activeBumbuPct}%:</span>
                      <span className="text-xs font-black text-indigo-900 font-mono">
                        Rp {formatThousandSeparator(totalBumbu10Nominal)}
                      </span>
                    </div>
                  )}
                </div>
              </div>
              <div className="text-[10px] text-indigo-700 font-semibold mt-3 space-y-1.5 border-t border-indigo-200/50 pt-2 font-mono">
                {includeKecilInDashboard && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                    <span className="flex items-center gap-1.5 flex-wrap">
                      <span>Kecil: Rp {formatThousandSeparator(porsiKecilActualCost)} (Rp {formatThousandSeparator(porsiKecilPerPorsi)}/porsi)</span>
                      {isOverBudgetKecil && (
                        <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-black">
                          OVER BUDGET
                        </span>
                      )}
                    </span>
                    {planningMode === "with_bumbu_10" && (
                      <span className="text-[9.5px] font-bold text-indigo-900 bg-indigo-100/90 px-1.5 py-0.5 rounded border border-indigo-200/70 shrink-0 w-fit">
                        Bumbu {activeBumbuPct}%: Rp {formatThousandSeparator(bumbuKecilNominal)}
                      </span>
                    )}
                  </div>
                )}

                {includeBesarInDashboard && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                    <span className="flex items-center gap-1.5 flex-wrap">
                      <span>Besar: Rp {formatThousandSeparator(porsiBesarActualCost)} (Rp {formatThousandSeparator(porsiBesarPerPorsi)}/porsi)</span>
                      {isOverBudgetBesar && (
                        <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-black">
                          OVER BUDGET
                        </span>
                      )}
                    </span>
                    {planningMode === "with_bumbu_10" && (
                      <span className="text-[9.5px] font-bold text-indigo-900 bg-indigo-100/90 px-1.5 py-0.5 rounded border border-indigo-200/70 shrink-0 w-fit">
                        Bumbu {activeBumbuPct}%: Rp {formatThousandSeparator(bumbuBesarNominal)}
                      </span>
                    )}
                  </div>
                )}

                {activeCustomTables && activeCustomTables.map((t) => {
                  const calcCustom = t.porsi === "besar"
                    ? calculateDay(t.bahanList || [], [], Number(t.pmCount) || 0, 0, t.bufferPct ?? 2.5, tkpiList, activeBumbuPct)
                    : calculateDay([], t.bahanList || [], 0, Number(t.pmCount) || 0, t.bufferPct ?? 2.5, tkpiList, activeBumbuPct);
                  const tActual = t.porsi === "besar"
                    ? (planningMode === "with_bumbu_10" ? calcCustom.subtotalBesarCost : calcCustom.totalBesarBahanCost)
                    : (planningMode === "with_bumbu_10" ? calcCustom.subtotalKecilCost : calcCustom.totalKecilBahanCost);
                  const tPerPorsi = t.pmCount > 0 ? Math.round(tActual / t.pmCount) : 0;
                  const tBumbuNominal = t.porsi === "besar" ? calcCustom.bumbuBesarCost : calcCustom.bumbuKecilCost;

                  return (
                    <div key={t.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-purple-800 font-bold">
                      <span>{t.namaTabel}: Rp {formatThousandSeparator(tActual)} (Rp {formatThousandSeparator(tPerPorsi)}/porsi)</span>
                      {planningMode === "with_bumbu_10" && (
                        <span className="text-[9.5px] font-bold text-purple-900 bg-purple-100/90 px-1.5 py-0.5 rounded border border-purple-200/70 shrink-0 w-fit">
                          Bumbu {activeBumbuPct}%: Rp {formatThousandSeparator(tBumbuNominal)}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 3. Sisa / Efisiensi Saldo */}
            <div className={`p-4 rounded-2xl border shadow-xs flex flex-col justify-between ${
              sisaEfisiensiAnggaran >= 0 
                ? "bg-gradient-to-br from-teal-50 to-teal-100/40 border-teal-100" 
                : "bg-gradient-to-br from-rose-50 to-rose-100/40 border-rose-100"
            }`}>
              <div>
                <span className={`text-[10px] font-black uppercase tracking-wider block ${
                  sisaEfisiensiAnggaran >= 0 ? "text-teal-800" : "text-rose-800"
                }`}>
                  {sisaEfisiensiAnggaran >= 0 ? "Sisa / Efisiensi Anggaran (Surplus)" : "Defisit / Melebihi Anggaran"}
                </span>
                <div className="mt-2 flex items-baseline gap-1">
                  <span className={`text-xl font-black font-mono ${
                    sisaEfisiensiAnggaran >= 0 ? "text-teal-900" : "text-rose-900"
                  }`}>
                    {sisaEfisiensiAnggaran >= 0 ? "+" : ""}{formatRupiah(sisaEfisiensiAnggaran)}
                  </span>
                </div>
              </div>
              <div className={`text-[10px] font-semibold mt-3 border-t pt-2 ${
                sisaEfisiensiAnggaran >= 0 
                  ? "text-teal-700 border-teal-200/50" 
                  : "text-rose-700 border-rose-200/50"
              }`}>
                {sisaEfisiensiAnggaran >= 0 
                  ? "✓ Komponen belanja aman di bawah plafon harian." 
                  : "⚠️ Perhatian: Anggaran belanja melebihi pagu dana yang diatur!"}
              </div>
            </div>
          </div>

          {/* Panel Indikator Kecukupan Zat Gizi Harian Real-Time (Standar AKG 2025) */}
          {appliedConfig.confirmed && (() => {
            const akgPanelTables: Akg2025TableInput[] = [];
            if (isPerKategoriMode) {
              resolvedCategoryEntries.forEach((entry) => {
                const c = categoryCalcResultsMap[entry.id];
                const items = c?.items || [];
                const resolvedType = entry.akgType || getDefaultAkgTypeForGroup(entry.sasaranIds, entry.porsi);
                const fallbackCustom = entry.porsi === "besar" ? customBesar : customKecil;
                akgPanelTables.push({
                  id: `cat_${entry.id}`,
                  domId: `fc-block-cat_${entry.id}`,
                  title: entry.title,
                  porsi: entry.porsi,
                  pmCount: c?.pmCount || 0,
                  ingredientCount: items.length,
                  akgType: resolvedType,
                  sums: {
                    energi: items.reduce((s, b) => s + b.energi, 0),
                    protein: items.reduce((s, b) => s + b.protein, 0),
                    lemak: items.reduce((s, b) => s + b.lemak, 0),
                    kh: items.reduce((s, b) => s + b.kh, 0),
                    serat: items.reduce((s, b) => s + b.serat, 0),
                  },
                  customTargets: entry.customAkgValues || fallbackCustom,
                });
              });
            } else {
              if (includeKecilInDashboard) {
                const items = results.porsiKecilItems || [];
                akgPanelTables.push({
                  id: "kecil",
                  domId: "fc-block-kecil",
                  title: "Porsi Kecil",
                  porsi: "kecil",
                  pmCount: pmKecil,
                  ingredientCount: items.length,
                  akgType: kecilAkgType,
                  sums: {
                    energi: items.reduce((s, b) => s + b.energi, 0),
                    protein: items.reduce((s, b) => s + b.protein, 0),
                    lemak: items.reduce((s, b) => s + b.lemak, 0),
                    kh: items.reduce((s, b) => s + b.kh, 0),
                    serat: items.reduce((s, b) => s + b.serat, 0),
                  },
                  customTargets: customKecil,
                });
              }
              if (includeBesarInDashboard) {
                const items = results.porsiBesarItems || [];
                akgPanelTables.push({
                  id: "besar",
                  domId: "fc-block-besar",
                  title: "Porsi Besar",
                  porsi: "besar",
                  pmCount: pmBesar,
                  ingredientCount: items.length,
                  akgType: besarAkgType,
                  sums: {
                    energi: items.reduce((s, b) => s + b.energi, 0),
                    protein: items.reduce((s, b) => s + b.protein, 0),
                    lemak: items.reduce((s, b) => s + b.lemak, 0),
                    kh: items.reduce((s, b) => s + b.kh, 0),
                    serat: items.reduce((s, b) => s + b.serat, 0),
                  },
                  customTargets: customBesar,
                });
              }
            }
            (activeCustomTables || []).forEach((t) => {
              const sums = getCustomTableSums(t);
              const fallbackCustom = t.porsi === "besar" ? customBesar : customKecil;
              akgPanelTables.push({
                id: `custom_${t.id}`,
                domId: `fc-block-custom_${t.id}`,
                title: t.namaTabel || (t.porsi === "besar" ? "Porsi Besar Kustom" : "Porsi Kecil Kustom"),
                porsi: t.porsi,
                pmCount: Number(t.pmCount) || 0,
                ingredientCount: sums.items.length,
                akgType: t.akgType || (t.porsi === "besar" ? "sd_besar" : "sd_kecil"),
                sums: {
                  energi: sums.energi,
                  protein: sums.protein,
                  lemak: sums.lemak,
                  kh: sums.kh,
                  serat: sums.serat,
                },
                customTargets: t.customAkgValues || fallbackCustom,
              });
            });

            return (
              <FoodCostAkg2025Panel
                tables={akgPanelTables}
                dayLabel={`Hari Ke-${selectedDay}`}
                dateLabel={rawDateStr ? currentCalendarDate : undefined}
              />
            );
          })()}

          <div id="fc-tables-container" className="space-y-6">
            {/* Persistent Clipboard Banner for Quick Copy & Paste */}
            {copiedFoodCost && (
              <div className="bg-amber-50/90 border border-amber-300 rounded-2xl p-3.5 sm:px-5 flex flex-col md:flex-row md:items-center justify-between gap-3 shadow-xs">
                <div className="flex items-start sm:items-center gap-3">
                  <div className="p-2 rounded-xl bg-amber-100 text-amber-800 shrink-0">
                    <Clipboard className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-black text-amber-950 uppercase">
                        Clipboard Food Cost Aktif: {copiedFoodCost.sourceLabel}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-white border border-amber-200 text-[10px] font-mono font-bold text-amber-800">
                        {copiedFoodCost.bahanList.length} Bahan · Buffer {copiedFoodCost.bufferPct}% · {copiedFoodCost.copiedAt}
                      </span>
                    </div>
                    <p className="text-[11px] text-amber-800 font-medium mt-0.5">
                      Klik tombol <strong>Tempel Isian</strong> pada Food Cost kategori atau hari berikutnya, lalu cukup ubah kolom <strong>BERAT (BB)</strong> &amp; tekan Enter untuk lanjut baris berikutnya.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {isPerKategoriMode && (
                    <button
                      type="button"
                      disabled={isLocked}
                      onClick={handlePasteToAllEmptyCategoryEntries}
                      className="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl text-xs font-black flex items-center gap-1.5 shadow-xs transition cursor-pointer"
                    >
                      <ClipboardCheck className="w-3.5 h-3.5" />
                      Tempel ke Semua Tabel Kosong
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isLocked}
                    onClick={() => setCopiedFoodCost(null)}
                    className="px-3 py-2 bg-white hover:bg-amber-100 disabled:opacity-50 disabled:cursor-not-allowed border border-amber-300 text-amber-900 rounded-xl text-xs font-bold transition cursor-pointer"
                  >
                    Hapus Clipboard
                  </button>
                </div>
              </div>
            )}

            {!appliedConfig.confirmed ? (
              <div className="bg-gradient-to-br from-slate-50 to-indigo-50/40 border-2 border-dashed border-indigo-200 rounded-2xl p-8 text-center space-y-3">
                <div className="w-11 h-11 rounded-2xl bg-indigo-100 text-indigo-700 flex items-center justify-center mx-auto">
                  <Layers className="w-5 h-5" />
                </div>
                <div className="space-y-1 max-w-xl mx-auto">
                  <h4 className="text-sm font-black text-slate-900 uppercase tracking-tight">
                    Konfirmasi Kategori Food Cost Terlebih Dahulu
                  </h4>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Pilih mode tampilan beserta kategori sasaran pada panel di atas, lalu klik{" "}
                    <strong>Konfirmasi &amp; Tampilkan Food Cost Otomatis</strong>.
                  </p>
                </div>
                <div className="pt-1 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    disabled={isLocked}
                    onClick={() => {
                      setIsSelectorExpanded(true);
                      handleOpenCategoryConfirmModal();
                    }}
                    className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl text-xs font-black shadow-xs transition cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Konfirmasi Pilihan Saat Ini
                  </button>
                </div>
              </div>
            ) : isPerKategoriMode ? (
              resolvedCategoryEntries.length === 0 ? (
                <div className="bg-slate-50 border-2 border-dashed border-slate-200 rounded-2xl p-8 text-center space-y-3">
                  <p className="text-xs font-bold text-slate-600">
                    Belum ada kelompok sasaran Food Cost yang dipilih saat ini.
                  </p>
                  <button
                    type="button"
                    disabled={isLocked}
                    onClick={() => {
                      if (!guardUnlocked()) return;
                      setAppliedConfig((prev) => ({ ...prev, scope: "all", confirmed: true }));
                      handleResetToSingleCategories(false);
                    }}
                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl text-xs font-bold cursor-pointer"
                  >
                    Tampilkan Semua Kategori Kelompok
                  </button>
                </div>
              ) : (
                resolvedCategoryEntries.map((entry) => {
                  const calcInfo = categoryCalcResultsMap[entry.id];
                  const entryPm = calcInfo?.pmCount ?? getEntryEffectivePmCount(entry);
                  const entryTargetPrice =
                    calcInfo?.targetPrice ?? (entry.porsi === "besar" ? activeTargetPriceBesar : activeTargetPriceKecil);
                  const entryActualPerPorsi = calcInfo?.calculatedCostPerPorsi ?? 0;
                  const entryActualTotal = calcInfo?.actualTotalCost ?? 0;
                  const isEntryOver = entryPm > 0 && entryActualPerPorsi > entryTargetPrice;
                  const highlightInfo = pastedHighlightMap[`cat_${entry.id}`];
                  const isMergedEntry = entry.sasaranIds.length > 1;
                  const quickSources = copySourceOptions.filter((opt) => opt.key !== `cat:${entry.id}`);

                  return (
                    <div
                      key={entry.id}
                      id={`fc-block-cat_${entry.id}`}
                      className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden space-y-3 p-4"
                    >
                      <div className="border-b border-slate-200 pb-3">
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
                          docKey="foodcost"
                        />
                      </div>

                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-2 border-b border-slate-100">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                                entry.sasaranIds.some((id) => isAlergiSasaranId(id))
                                  ? "bg-orange-500"
                                  : entry.porsi === "besar"
                                    ? "bg-amber-500"
                                    : "bg-cyan-500"
                              }`}
                            ></span>
                            <h4 className="font-extrabold text-slate-900 uppercase text-xs tracking-wide">
                              FOOD COST — {entry.title}
                            </h4>
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase border ${
                                entry.porsi === "besar"
                                  ? "bg-amber-50 text-amber-800 border-amber-200"
                                  : "bg-cyan-50 text-cyan-800 border-cyan-200"
                              }`}
                            >
                              {entry.porsi === "besar" ? "Porsi Besar" : "Porsi Kecil"}
                            </span>
                            {entry.sasaranIds.some((id) => isAlergiSasaranId(id)) && (
                              <span className="px-2 py-0.5 rounded-md bg-orange-100 text-orange-800 border border-orange-200 text-[10px] font-black uppercase">
                                Diet Alergi
                              </span>
                            )}
                            {isMergedEntry && (
                              <>
                                <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-800 border border-indigo-200 text-[10px] font-black">
                                  Gabungan {entry.sasaranIds.length} Kategori
                                </span>
                                <button
                                  type="button"
                                  disabled={isLocked}
                                  onClick={() => handleSplitMergedGroup(entry.id)}
                                  className="px-2 py-0.5 rounded-md bg-amber-50 hover:bg-amber-100 disabled:opacity-50 disabled:cursor-not-allowed text-amber-800 border border-amber-300 text-[10px] font-extrabold inline-flex items-center gap-1 cursor-pointer transition"
                                  title="Pisahkan kembali kategori gabungan ini"
                                >
                                  <Split className="w-3 h-3" />
                                  Pisahkan
                                </button>
                              </>
                            )}
                            {isEntryOver && (
                              <span className="px-2 py-0.5 rounded-md bg-rose-100 text-rose-800 border border-rose-300 text-[10px] font-black">
                                OVER BUDGET
                              </span>
                            )}
                          </div>

                          <p className="text-[11px] text-slate-500 font-semibold">
                            Plafon PM:{" "}
                            <span className="text-slate-800 font-bold">{formatRupiah(entryTargetPrice)}/porsi</span>
                            {" · "}
                            Aktual:{" "}
                            <span className={isEntryOver ? "text-rose-600 font-black" : "text-emerald-700 font-bold"}>
                              {formatRupiah(Math.round(entryActualPerPorsi))}/porsi
                            </span>
                            {" · "}
                            Total Biaya:{" "}
                            <span className="text-slate-800 font-bold">{formatRupiah(Math.round(entryActualTotal))}</span>
                            {" · "}
                            Jumlah:{" "}
                            <span className="text-slate-900 font-black">
                              {entryPm} PM
                              {entry.sasaranIds.includes("sampel") &&
                                sampelRowInDay &&
                                (Number(sampelRowInDay.porsiBesar) || 0) > 0 &&
                                (Number(sampelRowInDay.porsiKecil) || 0) > 0 &&
                                ` (B:${sampelRowInDay.porsiBesar} · K:${sampelRowInDay.porsiKecil})`}
                            </span>
                            {" · "}
                            Menu:{" "}
                            <span className="text-indigo-800 font-bold">
                              {resolveCategoryMenuName(entry) || "-"}
                            </span>
                          </p>

                          {isMergedEntry && (
                            <div className="flex flex-wrap items-center gap-1 pt-0.5">
                              {entry.sasaranIds.map((sId) => (
                                <span
                                  key={sId}
                                  className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-bold text-slate-700"
                                >
                                  {getSasaranLabel(sId)} ({getSasaranPmCount(sId, entry.porsi)})
                                </span>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              handleCopyFoodCost(entry.title, entry.porsi, entry.bahanList, entry.bufferPct)
                            }
                            className="flex items-center gap-1 px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-[11px] font-extrabold transition cursor-pointer"
                            title="Salin semua bahan, uraian, harga, dan buffer dari Food Cost ini"
                          >
                            <Copy className="w-3.5 h-3.5 text-indigo-600" />
                            Salin Semua Isian
                          </button>

                          <button
                            type="button"
                            disabled={isLocked}
                            onClick={() =>
                              handlePasteToTarget(
                                "category",
                                entry.id,
                                entry.title,
                                (entry.bahanList || []).length
                              )
                            }
                            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                              copiedFoodCost
                                ? "bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300"
                                : "bg-slate-50 hover:bg-slate-100 text-slate-500 border border-slate-200"
                            }`}
                            title="Tempel semua isian Food Cost yang sudah disalin"
                          >
                            <ClipboardCheck className="w-3.5 h-3.5" />
                            Tempel Isian
                          </button>

                          {quickSources.length > 0 && (
                            <select
                              disabled={isLocked}
                              value=""
                              onChange={(e) => {
                                const picked = quickSources.find((o) => o.key === e.target.value);
                                if (!picked) return;
                                handlePasteToTarget(
                                  "category",
                                  entry.id,
                                  entry.title,
                                  (entry.bahanList || []).length,
                                  {
                                    sourceLabel: picked.label,
                                    sourcePorsi: picked.porsi,
                                    copiedAt: "Langsung",
                                    bufferPct: picked.bufferPct,
                                    bahanList: picked.bahanList,
                                  }
                                );
                              }}
                              className="bg-white border border-slate-200 hover:border-indigo-300 rounded-lg text-[11px] font-bold text-slate-700 px-2 py-1.5 max-w-[165px] cursor-pointer focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed"
                              title="Tarik langsung isian dari Food Cost kategori atau hari lain"
                            >
                              <option value="">Salin dari...</option>
                              {quickSources.map((opt) => (
                                <option key={opt.key} value={opt.key}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          )}

                          <button
                            type="button"
                            disabled={isLocked}
                            onClick={() =>
                              openStandarResepPicker({
                                kind: "category",
                                entryId: entry.id,
                                label: entry.title,
                              })
                            }
                            className="flex items-center gap-1 px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 disabled:cursor-not-allowed text-emerald-700 rounded-lg text-[11px] font-bold transition shadow-xs whitespace-nowrap shrink-0 cursor-pointer"
                            title="Ambil komponen dari Bank Standar Resep Sandbox Gizi"
                          >
                            <BookMarked className="w-3.5 h-3.5" />
                            Standar Resep
                            {standarResepLibrary.length > 0 && (
                              <span className="text-[10px] px-1 rounded bg-emerald-100 text-emerald-800 tabular-nums">
                                {standarResepLibrary.length}
                              </span>
                            )}
                          </button>

                          <button
                            type="button"
                            disabled={isLocked}
                            onClick={() => addIngredientToCategoryEntry(entry.id)}
                            className="flex items-center gap-1 px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 disabled:opacity-50 disabled:cursor-not-allowed text-indigo-700 rounded-lg text-[11px] font-bold transition shadow-xs cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            Tambah Bahan Baku
                          </button>

                          <button
                            type="button"
                            disabled={isLocked}
                            onClick={() => {
                              triggerConfirm({
                                title: `Hapus Semua Bahan (${entry.title})`,
                                message: `Apakah Anda yakin ingin menghapus seluruh komponen bahan baku pada kategori "${entry.title}"?`,
                                onConfirm: () => {
                                  updateCategoryEntry(entry.id, (cur) => ({ ...cur, bahanList: [] }));
                                },
                              });
                            }}
                            className="flex items-center gap-1 px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 disabled:opacity-50 disabled:cursor-not-allowed text-rose-600 rounded-lg text-[11px] font-bold transition shadow-xs cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Hapus Semua
                          </button>
                        </div>
                      </div>

                      {highlightInfo && (
                        <div className="bg-amber-50 border border-amber-300 rounded-xl px-3.5 py-2 flex items-center justify-between gap-2 text-[11px] text-amber-900">
                          <span>
                            <strong>Isian ditempel dari &ldquo;{highlightInfo.from}&rdquo;.</strong> Kolom{" "}
                            <strong>BERAT (BB)</strong> disorot — silakan ubah angka BB sesuai standar porsi kategori ini &amp; tekan{" "}
                            <kbd className="px-1.5 py-0.5 bg-white border border-amber-300 rounded text-[10px] font-mono">
                              Enter
                            </kbd>{" "}
                            untuk lanjut ke baris berikutnya.
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setPastedHighlightMap((prev) => {
                                const next = { ...prev };
                                delete next[`cat_${entry.id}`];
                                return next;
                              })
                            }
                            className="px-2 py-0.5 rounded bg-white border border-amber-300 text-[10px] font-bold hover:bg-amber-100 shrink-0 cursor-pointer"
                          >
                            Selesai
                          </button>
                        </div>
                      )}

                      <fieldset disabled={isLocked} className="min-w-0 space-y-3">
                        {renderCategoryFoodCostTable(entry, false)}

                      <div className="bg-slate-50 p-3 rounded-xl border border-slate-200/60 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-slate-700 flex items-center gap-1.5">
                            <Sliders className="w-3.5 h-3.5 text-indigo-500" />
                            Rujukan AKG {entry.title}:
                          </span>
                          <select
                            value={
                              resolveAkgConfig(entry.akgType || getDefaultAkgTypeForGroup(entry.sasaranIds, entry.porsi))?.id ||
                              (entry.akgType === "custom" ? "custom" : "sd_besar")
                            }
                            onChange={(e) => {
                              const nextType = e.target.value;
                              updateCategoryEntry(entry.id, (cur) => ({
                                ...cur,
                                akgType: nextType,
                                akgMode: nextType === "custom" ? "custom" : "auto",
                                nutrientModes: {
                                  energi: nextType === "custom" ? "custom" : "auto",
                                  protein: nextType === "custom" ? "custom" : "auto",
                                  lemak: nextType === "custom" ? "custom" : "auto",
                                  kh: nextType === "custom" ? "custom" : "auto",
                                  serat: cur.nutrientModes?.serat === "custom" ? "custom" : "auto",
                                },
                              }));
                            }}
                            className="bg-white border border-slate-200 rounded-lg text-xs px-2 py-1 text-slate-700 font-bold focus:outline-none"
                          >
                            {Object.entries(TARGET_AKG_LIMITS).map(([key, val]) => (
                              <option key={key} value={key}>
                                {val.label}
                              </option>
                            ))}
                            <option value="custom">Target Kustom (Input Manual)</option>
                          </select>
                          <button
                            type="button"
                            onClick={() => {
                              const curType = entry.akgType || getDefaultAkgTypeForGroup(entry.sasaranIds, entry.porsi);
                              const items = categoryCalcResultsMap[entry.id]?.items || [];
                              updateCategoryEntry(entry.id, (cur) => ({
                                ...cur,
                                akgMode: "auto",
                                nutrientModes: {
                                  energi: "auto",
                                  protein: "auto",
                                  lemak: "auto",
                                  kh: "auto",
                                  serat: cur.nutrientModes?.serat === "custom" ? "custom" : "auto",
                                },
                              }));
                              rerollAutoAkgForTable(`cat_${entry.id}`, curType, {
                                energi: items.reduce((s, b) => s + b.energi, 0),
                                protein: items.reduce((s, b) => s + b.protein, 0),
                                lemak: items.reduce((s, b) => s + b.lemak, 0),
                                kh: items.reduce((s, b) => s + b.kh, 0),
                              });
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-white hover:bg-emerald-50 border border-emerald-300 text-emerald-800 rounded-lg text-[11px] font-bold transition cursor-pointer"
                            title="Acak ulang nilai rujukan AKG paling mendekati kebutuhan 90%-110%"
                          >
                            <RefreshCw className="w-3 h-3" />
                            Acak 90-110%
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-bold text-slate-600">Buffer Kategori (%):</span>
                          {[2.5, 3, 5].map((pctVal) => (
                            <button
                              key={pctVal}
                              type="button"
                              onClick={() =>
                                updateCategoryEntry(entry.id, (cur) => ({ ...cur, bufferPct: pctVal }))
                              }
                              className={`px-2 py-1 rounded-lg text-[10px] font-mono font-bold border transition cursor-pointer ${
                                (entry.bufferPct ?? currentDayData.bufferPct ?? 2.5) === pctVal
                                  ? "bg-indigo-600 text-white border-indigo-600"
                                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
                              }`}
                            >
                              {pctVal}%
                            </button>
                          ))}
                          <input
                            type="number"
                            step="0.5"
                            min="0"
                            max="50"
                            value={entry.bufferPct ?? currentDayData.bufferPct ?? 2.5}
                            onChange={(e) =>
                              updateCategoryEntry(entry.id, (cur) => ({
                                ...cur,
                                bufferPct: Math.max(0, Math.min(50, Number(e.target.value) || 0)),
                              }))
                            }
                            className="w-16 bg-white border border-slate-200 rounded-lg text-xs px-2 py-1 text-center font-mono font-bold text-slate-800"
                          />
                        </div>
                      </div>
                      </fieldset>

                      {profile && (
                        <div className="border-t border-slate-200 pt-4 mt-2">
                          <AutoSignatureBlock
                            profile={profile}
                            docKey="foodcost"
                            dateText={currentCalendarDate || undefined}
                          />
                        </div>
                      )}
                    </div>
                  );
                })
              )
            ) : (
              <>
                {/* Table 1: Porsi Besar Block (Shown when scope is all or besar in gabung_porsi mode) */}
                {showBesarTable && (
                  <div id="fc-block-besar" className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden space-y-3 p-4">
                    <div className="border-b border-slate-200 pb-3">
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
                        docKey="foodcost"
                      />
                    </div>
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div>
                        <h4 className="font-extrabold text-slate-800 flex items-center gap-2 uppercase text-xs">
                          <span className="w-2.5 h-2.5 rounded-full bg-amber-500"></span>
                          KOMPONEN BAHAN BAKU - PORSI BESAR
                          {isOverBudgetBesar && (
                            <span className="px-2 py-0.5 rounded-md bg-rose-100 text-rose-800 border border-rose-300 text-[10px] font-black">
                              OVER BUDGET
                            </span>
                          )}
                        </h4>
                        <p className="text-[11px] text-slate-500 mt-0.5 font-semibold">
                          Plafon PM: <span className="text-slate-800 font-bold">{formatRupiah(targetPriceBesar)}/porsi</span>
                          {" · "}
                          Aktual: <span className={isOverBudgetBesar ? "text-rose-600 font-black" : "text-emerald-700 font-bold"}>{formatRupiah(Math.round(activeCostPerPorsiBesar))}/porsi</span>
                          {" · "}
                          Jumlah: <span className="text-slate-800 font-bold">{pmBesar} PM</span>
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            handleCopyFoodCost(
                              `Porsi Besar Hari ${selectedDay}`,
                              "besar",
                              currentDayData.porsiBesarBahan || [],
                              currentDayData.bufferPct
                            )
                          }
                          className="flex items-center gap-1 px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-xs font-extrabold transition cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5 text-indigo-600" />
                          Salin Semua Isian
                        </button>
                        <button
                          type="button"
                          disabled={isLocked}
                          onClick={() =>
                            handlePasteToTarget(
                              "porsi",
                              "besar",
                              `Porsi Besar Hari ${selectedDay}`,
                              (currentDayData.porsiBesarBahan || []).length
                            )
                          }
                          className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-extrabold transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                            copiedFoodCost
                              ? "bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300"
                              : "bg-slate-50 hover:bg-slate-100 text-slate-500 border border-slate-200"
                          }`}
                        >
                          <ClipboardCheck className="w-3.5 h-3.5" />
                          Tempel Isian
                        </button>
                        {copySourceOptions.filter((o) => o.key !== "porsi:besar").length > 0 && (
                          <select
                            disabled={isLocked}
                            value=""
                            onChange={(e) => {
                              const picked = copySourceOptions.find((o) => o.key === e.target.value);
                              if (!picked) return;
                              handlePasteToTarget(
                                "porsi",
                                "besar",
                                `Porsi Besar Hari ${selectedDay}`,
                                (currentDayData.porsiBesarBahan || []).length,
                                {
                                  sourceLabel: picked.label,
                                  sourcePorsi: picked.porsi,
                                  copiedAt: "Langsung",
                                  bufferPct: picked.bufferPct,
                                  bahanList: picked.bahanList,
                                }
                              );
                            }}
                            className="bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-700 px-2 py-1.5 max-w-[160px] cursor-pointer focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            <option value="">Salin dari...</option>
                            {copySourceOptions
                              .filter((o) => o.key !== "porsi:besar")
                              .map((opt) => (
                                <option key={opt.key} value={opt.key}>
                                  {opt.label}
                                </option>
                              ))}
                          </select>
                        )}
                        <button
                          type="button"
                          disabled={isLocked}
                          onClick={() =>
                            openStandarResepPicker({
                              kind: "porsi",
                              porsi: "besar",
                              label: `Porsi Besar · Hari ${selectedDay}`,
                            })
                          }
                          className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 disabled:cursor-not-allowed text-emerald-700 rounded-lg text-xs font-bold transition shadow-xs whitespace-nowrap shrink-0 cursor-pointer"
                          title="Ambil komponen dari Bank Standar Resep Sandbox Gizi"
                        >
                          <BookMarked className="w-3.5 h-3.5" />
                          Standar Resep
                          {standarResepLibrary.length > 0 && (
                            <span className="text-[10px] px-1 rounded bg-emerald-100 text-emerald-800 tabular-nums">
                              {standarResepLibrary.length}
                            </span>
                          )}
                        </button>
                        <button
                          id="btn-add-ing-besar"
                          type="button"
                          disabled={isLocked}
                          onClick={() => addIngredientRow("besar")}
                          className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 disabled:opacity-50 disabled:cursor-not-allowed text-indigo-600 rounded-lg text-xs font-bold transition shadow-xs"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Tambah Bahan Baku
                        </button>
                        <button
                          type="button"
                          disabled={isLocked}
                          onClick={() => {
                            triggerConfirm({
                              title: "Hapus Semua Bahan Porsi Besar",
                              message: "Apakah Anda yakin ingin menghapus seluruh komponen bahan baku porsi besar hari ini?",
                              onConfirm: () => {
                                updateDayData({
                                  ...currentDayData,
                                  porsiBesarBahan: []
                                });
                              }
                            });
                          }}
                          className="flex items-center gap-1.5 px-3 py-1.5 bg-rose-50 hover:bg-rose-100 disabled:opacity-50 disabled:cursor-not-allowed text-rose-600 rounded-lg text-xs font-bold transition shadow-xs"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Hapus Semua
                        </button>
                      </div>
                    </div>

                    {pastedHighlightMap["besar"] && (
                      <div className="bg-amber-50 border border-amber-300 rounded-xl px-3.5 py-2 flex items-center justify-between gap-2 text-[11px] text-amber-900">
                        <span>
                          <strong>Isian ditempel dari &ldquo;{pastedHighlightMap["besar"].from}&rdquo;.</strong> Kolom{" "}
                          <strong>BERAT (BB)</strong> disorot — ubah angka BB &amp; tekan Enter untuk lanjut baris berikutnya.
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setPastedHighlightMap((prev) => {
                              const next = { ...prev };
                              delete next["besar"];
                              return next;
                            })
                          }
                          className="px-2 py-0.5 rounded bg-white border border-amber-300 text-[10px] font-bold hover:bg-amber-100 shrink-0 cursor-pointer"
                        >
                          Selesai
                        </button>
                      </div>
                    )}

                    {/* Tanda Kategori Terpilih di atas Tabel Porsi Besar */}
                    {renderCategorySignBanner("besar", false)}

                    <fieldset disabled={isLocked} className="min-w-0 space-y-3">
                      {renderFoodCostTable("besar", false)}

                    <div className="bg-slate-50 p-3 rounded-xl border border-slate-200/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                      <span className="font-bold text-slate-700 flex items-center gap-1.5">
                        <Sliders className="w-3.5 h-3.5 text-indigo-500" />
                        Rujukan AKG Porsi Besar Aktif:
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          id="select-akg-besar"
                          disabled={isLocked}
                          value={resolveAkgConfig(besarAkgType)?.id || (besarAkgType === "custom" ? "custom" : "sd_besar")}
                          onChange={(e) => {
                            if (!guardUnlocked()) return;
                            const nextType = e.target.value;
                            setBesarAkgType(nextType);
                            setBesarAkgMode(nextType === "custom" ? "custom" : "auto");
                            setBesarNutrientModes((prev) => ({
                              energi: nextType === "custom" ? "custom" : "auto",
                              protein: nextType === "custom" ? "custom" : "auto",
                              lemak: nextType === "custom" ? "custom" : "auto",
                              kh: nextType === "custom" ? "custom" : "auto",
                              serat: prev.serat === "custom" ? "custom" : "auto",
                            }));
                          }}
                          className="bg-white border border-slate-200 rounded-lg text-xs px-2 py-1 text-slate-700 font-bold focus:outline-none disabled:opacity-60 disabled:cursor-not-allowed"
                        >
                          {Object.entries(TARGET_AKG_LIMITS).map(([key, val]) => (
                            <option key={key} value={key}>
                              {val.label}
                            </option>
                          ))}
                          <option value="custom">Target Kustom (Input Manual)</option>
                        </select>
                        <button
                          type="button"
                          disabled={isLocked}
                          onClick={() => {
                            if (!guardUnlocked()) return;
                            setBesarAkgMode("auto");
                            setBesarNutrientModes((prev) => ({
                              energi: "auto",
                              protein: "auto",
                              lemak: "auto",
                              kh: "auto",
                              serat: prev.serat === "custom" ? "custom" : "auto",
                            }));
                            rerollAutoAkgForTable("porsi_besar", besarAkgType, {
                              energi: results.porsiBesarItems.reduce((s, b) => s + b.energi, 0),
                              protein: results.porsiBesarItems.reduce((s, b) => s + b.protein, 0),
                              lemak: results.porsiBesarItems.reduce((s, b) => s + b.lemak, 0),
                              kh: results.porsiBesarItems.reduce((s, b) => s + b.kh, 0),
                            });
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-white hover:bg-emerald-50 border border-emerald-300 text-emerald-800 rounded-lg text-[11px] font-bold transition cursor-pointer"
                          title="Acak ulang nilai rujukan AKG paling mendekati kebutuhan 90%-110%"
                        >
                          <RefreshCw className="w-3 h-3" />
                          Acak 90-110%
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-bold text-slate-600">Buffer (%):</span>
                        {[2.5, 3, 5].map((pctVal) => (
                          <button
                            key={pctVal}
                            type="button"
                            onClick={() => handleBufferChange(pctVal)}
                            className={`px-2 py-1 rounded-lg text-[10px] font-mono font-bold border transition cursor-pointer ${
                              (currentDayData.bufferPct ?? 2.5) === pctVal
                                ? "bg-indigo-600 text-white border-indigo-600"
                                : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
                            }`}
                          >
                            {pctVal}%
                          </button>
                        ))}
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          max="50"
                          value={currentDayData.bufferPct ?? 2.5}
                          onChange={(e) =>
                            handleBufferChange(Math.max(0, Math.min(50, Number(e.target.value) || 0)))
                          }
                          className="w-16 bg-white border border-slate-200 rounded-lg text-xs px-2 py-1 text-center font-mono font-bold text-slate-800"
                        />
                      </div>
                    </div>
                    </fieldset>

                    {profile && (
                      <div className="border-t border-slate-200 pt-4 mt-2">
                        <AutoSignatureBlock
                          profile={profile}
                          docKey="foodcost"
                          dateText={currentCalendarDate || undefined}
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* Table 2: Porsi Kecil Block (Shown when scope is all or kecil in gabung_porsi mode) */}
                {showKecilTable && (
                  <div id="fc-block-kecil" className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden space-y-3 p-4">
                    <div className="border-b border-slate-200 pb-3">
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
                        docKey="foodcost"
                      />
                    </div>
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div>
                        <h4 className="font-extrabold text-slate-800 flex items-center gap-2 uppercase text-xs">
                          <span className="w-2.5 h-2.5 rounded-full bg-cyan-500"></span>
                          KOMPONEN BAHAN BAKU - PORSI KECIL
                          {isOverBudgetKecil && (
                            <span className="px-2 py-0.5 rounded-md bg-rose-100 text-rose-800 border border-rose-300 text-[10px] font-black">
                              OVER BUDGET
                            </span>
                          )}
                        </h4>
                        <p className="text-[11px] text-slate-500 mt-0.5 font-semibold">
                          Plafon PM: <span className="text-slate-800 font-bold">{formatRupiah(targetPriceKecil)}/porsi</span>
                          {" · "}
                          Aktual: <span className={isOverBudgetKecil ? "text-rose-600 font-black" : "text-emerald-700 font-bold"}>{formatRupiah(Math.round(activeCostPerPorsiKecil))}/porsi</span>
                          {" · "}
                          Jumlah: <span className="text-slate-800 font-bold">{pmKecil} PM</span>
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            handleCopyFoodCost(
                              `Porsi Kecil Hari ${selectedDay}`,
                              "kecil",
                              currentDayData.porsiKecilBahan || [],
                              currentDayData.bufferPct
                            )
                          }
                          className="flex items-center gap-1 px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-xs font-extrabold transition cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5 text-indigo-600" />
                          Salin Semua Isian
                        </button>
                        <button
                          type="button"
                          disabled={isLocked}
                          onClick={() =>
                            handlePasteToTarget(
                              "porsi",
                              "kecil",
                              `Porsi Kecil Hari ${selectedDay}`,
                              (currentDayData.porsiKecilBahan || []).length
                            )
                          }
                          className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-extrabold transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                            copiedFoodCost
                              ? "bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300"
                              : "bg-slate-50 hover:bg-slate-100 text-slate-500 border border-slate-200"
                          }`}
                        >
                          <ClipboardCheck className="w-3.5 h-3.5" />
                          Tempel Isian
                        </button>
                        {copySourceOptions.filter((o) => o.key !== "porsi:kecil").length > 0 && (
                          <select
                            disabled={isLocked}
                            value=""
                            onChange={(e) => {
                              const picked = copySourceOptions.find((o) => o.key === e.target.value);
                              if (!picked) return;
                              handlePasteToTarget(
                                "porsi",
                                "kecil",
                                `Porsi Kecil Hari ${selectedDay}`,
                                (currentDayData.porsiKecilBahan || []).length,
                                {
                                  sourceLabel: picked.label,
                                  sourcePorsi: picked.porsi,
                                  copiedAt: "Langsung",
                                  bufferPct: picked.bufferPct,
                                  bahanList: picked.bahanList,
                                }
                              );
                            }}
                            className="bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-700 px-2 py-1.5 max-w-[160px] cursor-pointer focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            <option value="">Salin dari...</option>
                            {copySourceOptions
                              .filter((o) => o.key !== "porsi:kecil")
                              .map((opt) => (
                                <option key={opt.key} value={opt.key}>
                                  {opt.label}
                                </option>
                              ))}
                          </select>
                        )}
                        <button
                          type="button"
                          disabled={isLocked}
                          onClick={() =>
                            openStandarResepPicker({
                              kind: "porsi",
                              porsi: "kecil",
                              label: `Porsi Kecil · Hari ${selectedDay}`,
                            })
                          }
                          className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 disabled:cursor-not-allowed text-emerald-700 rounded-lg text-xs font-bold transition shadow-xs whitespace-nowrap shrink-0 cursor-pointer"
                          title="Ambil komponen dari Bank Standar Resep Sandbox Gizi"
                        >
                          <BookMarked className="w-3.5 h-3.5" />
                          Standar Resep
                          {standarResepLibrary.length > 0 && (
                            <span className="text-[10px] px-1 rounded bg-emerald-100 text-emerald-800 tabular-nums">
                              {standarResepLibrary.length}
                            </span>
                          )}
                        </button>
                        <button
                          id="btn-add-ing-kecil"
                          type="button"
                          disabled={isLocked}
                          onClick={() => addIngredientRow("kecil")}
                          className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 disabled:opacity-50 disabled:cursor-not-allowed text-indigo-600 rounded-lg text-xs font-bold transition shadow-xs"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Tambah Bahan Baku
                        </button>
                        <button
                          type="button"
                          disabled={isLocked}
                          onClick={() => {
                            triggerConfirm({
                              title: "Hapus Semua Bahan Porsi Kecil",
                              message: "Apakah Anda yakin ingin menghapus seluruh komponen bahan baku porsi kecil hari ini?",
                              onConfirm: () => {
                                updateDayData({
                                  ...currentDayData,
                                  porsiKecilBahan: []
                                });
                              }
                            });
                          }}
                          className="flex items-center gap-1.5 px-3 py-1.5 bg-rose-50 hover:bg-rose-100 disabled:opacity-50 disabled:cursor-not-allowed text-rose-600 rounded-lg text-xs font-bold transition shadow-xs"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Hapus Semua
                        </button>
                      </div>
                    </div>

                    {pastedHighlightMap["kecil"] && (
                      <div className="bg-amber-50 border border-amber-300 rounded-xl px-3.5 py-2 flex items-center justify-between gap-2 text-[11px] text-amber-900">
                        <span>
                          <strong>Isian ditempel dari &ldquo;{pastedHighlightMap["kecil"].from}&rdquo;.</strong> Kolom{" "}
                          <strong>BERAT (BB)</strong> disorot — ubah angka BB &amp; tekan Enter untuk lanjut baris berikutnya.
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setPastedHighlightMap((prev) => {
                              const next = { ...prev };
                              delete next["kecil"];
                              return next;
                            })
                          }
                          className="px-2 py-0.5 rounded bg-white border border-amber-300 text-[10px] font-bold hover:bg-amber-100 shrink-0 cursor-pointer"
                        >
                          Selesai
                        </button>
                      </div>
                    )}

                    {/* Tanda Kategori Terpilih di atas Tabel Porsi Kecil */}
                    {renderCategorySignBanner("kecil", false)}

                    <fieldset disabled={isLocked} className="min-w-0 space-y-3">
                      {renderFoodCostTable("kecil", false)}

                    <div className="bg-slate-50 p-3 rounded-xl border border-slate-200/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                      <span className="font-bold text-slate-700 flex items-center gap-1.5">
                        <Sliders className="w-3.5 h-3.5 text-indigo-500" />
                        Rujukan AKG Porsi Kecil Aktif:
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          id="select-akg-kecil"
                          disabled={isLocked}
                          value={resolveAkgConfig(kecilAkgType)?.id || (kecilAkgType === "custom" ? "custom" : "sd_kecil")}
                          onChange={(e) => {
                            if (!guardUnlocked()) return;
                            const nextType = e.target.value;
                            setKecilAkgType(nextType);
                            setKecilAkgMode(nextType === "custom" ? "custom" : "auto");
                            setKecilNutrientModes((prev) => ({
                              energi: nextType === "custom" ? "custom" : "auto",
                              protein: nextType === "custom" ? "custom" : "auto",
                              lemak: nextType === "custom" ? "custom" : "auto",
                              kh: nextType === "custom" ? "custom" : "auto",
                              serat: prev.serat === "custom" ? "custom" : "auto",
                            }));
                          }}
                          className="bg-white border border-slate-200 rounded-lg text-xs px-2 py-1 text-slate-700 font-bold focus:outline-none disabled:opacity-60 disabled:cursor-not-allowed"
                        >
                          {Object.entries(TARGET_AKG_LIMITS).map(([key, val]) => (
                            <option key={key} value={key}>
                              {val.label}
                            </option>
                          ))}
                          <option value="custom">Target Kustom (Input Manual)</option>
                        </select>
                        <button
                          type="button"
                          disabled={isLocked}
                          onClick={() => {
                            if (!guardUnlocked()) return;
                            setKecilAkgMode("auto");
                            setKecilNutrientModes((prev) => ({
                              energi: "auto",
                              protein: "auto",
                              lemak: "auto",
                              kh: "auto",
                              serat: prev.serat === "custom" ? "custom" : "auto",
                            }));
                            rerollAutoAkgForTable("porsi_kecil", kecilAkgType, {
                              energi: results.porsiKecilItems.reduce((s, b) => s + b.energi, 0),
                              protein: results.porsiKecilItems.reduce((s, b) => s + b.protein, 0),
                              lemak: results.porsiKecilItems.reduce((s, b) => s + b.lemak, 0),
                              kh: results.porsiKecilItems.reduce((s, b) => s + b.kh, 0),
                            });
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-white hover:bg-emerald-50 border border-emerald-300 text-emerald-800 rounded-lg text-[11px] font-bold transition cursor-pointer"
                          title="Acak ulang nilai rujukan AKG paling mendekati kebutuhan 90%-110%"
                        >
                          <RefreshCw className="w-3 h-3" />
                          Acak 90-110%
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-bold text-slate-600">Buffer (%):</span>
                        {[2.5, 3, 5].map((pctVal) => (
                          <button
                            key={pctVal}
                            type="button"
                            onClick={() => handleBufferChange(pctVal)}
                            className={`px-2 py-1 rounded-lg text-[10px] font-mono font-bold border transition cursor-pointer ${
                              (currentDayData.bufferPct ?? 2.5) === pctVal
                                ? "bg-indigo-600 text-white border-indigo-600"
                                : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
                            }`}
                          >
                            {pctVal}%
                          </button>
                        ))}
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          max="50"
                          value={currentDayData.bufferPct ?? 2.5}
                          onChange={(e) =>
                            handleBufferChange(Math.max(0, Math.min(50, Number(e.target.value) || 0)))
                          }
                          className="w-16 bg-white border border-slate-200 rounded-lg text-xs px-2 py-1 text-center font-mono font-bold text-slate-800"
                        />
                      </div>
                    </div>
                    </fieldset>

                    {profile && (
                      <div className="border-t border-slate-200 pt-4 mt-2">
                        <AutoSignatureBlock
                          profile={profile}
                          docKey="foodcost"
                          dateText={currentCalendarDate || undefined}
                        />
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Existing Custom Tables (only rendered if date-matching legacy custom tables exist) */}
          {activeCustomTables.length > 0 && (
          <div className="space-y-6">
            {/* Custom Tables List */}
            {activeCustomTables.map((table) => {
              return (
                <div key={table.id} id={`fc-block-custom_${table.id}`} className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden space-y-3 p-4">
                  <div className="border-b border-slate-200 pb-3">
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
                      docKey="foodcost"
                    />
                  </div>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-slate-100">
                    <fieldset disabled={isLocked} className="space-y-1 flex-grow min-w-0">
                      <div className="flex items-center gap-2">
                        <span className={`w-2.5 h-2.5 rounded-full ${table.porsi === "besar" ? "bg-amber-500" : "bg-cyan-500"}`}></span>
                        <input
                          type="text"
                          value={table.namaTabel}
                          onChange={(e) => editCustomTableMeta(table.id, "namaTabel", e.target.value)}
                          className="font-extrabold text-slate-800 text-xs bg-slate-50 hover:bg-slate-100 border border-transparent hover:border-slate-200 focus:bg-white focus:border-indigo-500 rounded px-2 py-1 focus:outline-none disabled:opacity-70"
                        />
                        <span className="text-[9px] font-black uppercase text-purple-600 bg-purple-50 px-1.5 py-0.5 rounded">Tabel Baru</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-400 font-semibold pl-4">
                        <div className="flex items-center gap-1">
                          Plafon: 
                          <input
                            type="number"
                            value={table.plafon || ""}
                            onChange={(e) => editCustomTableMeta(table.id, "plafon", Number(e.target.value))}
                            className="w-16 font-mono text-xs font-bold text-slate-700 bg-slate-50 border border-slate-100 rounded px-1 text-right disabled:opacity-70"
                          />
                          / porsi
                        </div>
                        <div className="flex items-center gap-1">
                          Jumlah PM: 
                          <input
                            type="number"
                            value={table.pmCount || ""}
                            onChange={(e) => editCustomTableMeta(table.id, "pmCount", Number(e.target.value))}
                            className="w-12 font-mono text-xs font-bold text-slate-700 bg-slate-50 border border-slate-100 rounded px-1 text-center disabled:opacity-70"
                          />
                        </div>
                      </div>
                    </fieldset>

                    <div className="flex flex-wrap items-center gap-1.5 self-end sm:self-auto">
                      <button
                        type="button"
                        onClick={() =>
                          handleCopyFoodCost(table.namaTabel, table.porsi, table.bahanList || [], table.bufferPct)
                        }
                        className="flex items-center gap-1 px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-xs font-extrabold transition cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5 text-indigo-600" />
                        Salin Semua Isian
                      </button>
                      <button
                        type="button"
                        disabled={isLocked}
                        onClick={() =>
                          handlePasteToTarget(
                            "custom",
                            table.id,
                            table.namaTabel,
                            (table.bahanList || []).length
                          )
                        }
                        className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-extrabold transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                          copiedFoodCost
                            ? "bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300"
                            : "bg-slate-50 hover:bg-slate-100 text-slate-500 border border-slate-200"
                        }`}
                      >
                        <ClipboardCheck className="w-3.5 h-3.5" />
                        Tempel Isian
                      </button>
                      {copySourceOptions.length > 0 && (
                        <select
                          disabled={isLocked}
                          value=""
                          onChange={(e) => {
                            const picked = copySourceOptions.find((o) => o.key === e.target.value);
                            if (!picked) return;
                            handlePasteToTarget(
                              "custom",
                              table.id,
                              table.namaTabel,
                              (table.bahanList || []).length,
                              {
                                sourceLabel: picked.label,
                                sourcePorsi: picked.porsi,
                                copiedAt: "Langsung",
                                bufferPct: picked.bufferPct,
                                bahanList: picked.bahanList,
                              }
                            );
                          }}
                          className="bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-700 px-2 py-1.5 max-w-[150px] cursor-pointer focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <option value="">Salin dari...</option>
                          {copySourceOptions.map((opt) => (
                            <option key={opt.key} value={opt.key}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      )}
                      <button
                        type="button"
                        disabled={isLocked}
                        onClick={() => addIngredientToCustomTable(table.id)}
                        className="flex items-center gap-1 px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 disabled:opacity-50 disabled:cursor-not-allowed text-indigo-600 rounded-lg text-xs font-bold transition shadow-xs"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Tambah Bahan Baku
                      </button>
                      <button
                        type="button"
                        disabled={isLocked}
                        onClick={() => deleteCustomTable(table.id)}
                        className="flex items-center gap-1 px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 disabled:opacity-50 disabled:cursor-not-allowed text-rose-600 rounded-lg text-xs font-bold transition shadow-xs"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Hapus Tabel
                      </button>
                    </div>
                  </div>

                  {pastedHighlightMap[`custom_${table.id}`] && (
                    <div className="bg-amber-50 border border-amber-300 rounded-xl px-3.5 py-2 flex items-center justify-between gap-2 text-[11px] text-amber-900">
                      <span>
                        <strong>Isian ditempel dari &ldquo;{pastedHighlightMap[`custom_${table.id}`].from}&rdquo;.</strong> Kolom{" "}
                        <strong>BERAT (BB)</strong> disorot — ubah angka BB &amp; tekan Enter untuk lanjut baris berikutnya.
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setPastedHighlightMap((prev) => {
                            const next = { ...prev };
                            delete next[`custom_${table.id}`];
                            return next;
                          })
                        }
                        className="px-2 py-0.5 rounded bg-white border border-amber-300 text-[10px] font-bold hover:bg-amber-100 shrink-0 cursor-pointer"
                      >
                        Selesai
                      </button>
                    </div>
                  )}

                  <fieldset disabled={isLocked} className="min-w-0 space-y-3">
                    {renderCustomFoodCostTable(table, false)}

                  <div className="bg-slate-50 p-3 rounded-xl border border-slate-200/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <span className="font-bold text-slate-700 flex items-center gap-1.5">
                      <Sliders className="w-3.5 h-3.5 text-indigo-500" />
                      Rujukan AKG Aktif:
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={
                          resolveAkgConfig(table.akgType || (table.porsi === "besar" ? "sd_besar" : "sd_kecil"))?.id ||
                          (table.akgType === "custom" ? "custom" : "sd_besar")
                        }
                        onChange={(e) => {
                          const nextType = e.target.value;
                          setCustomTables((prev) =>
                            prev.map((t) =>
                              t.id === table.id
                                ? {
                                    ...t,
                                    akgType: nextType,
                                    akgMode: nextType === "custom" ? "custom" : "auto",
                                    nutrientModes: {
                                      energi: nextType === "custom" ? "custom" : "auto",
                                      protein: nextType === "custom" ? "custom" : "auto",
                                      lemak: nextType === "custom" ? "custom" : "auto",
                                      kh: nextType === "custom" ? "custom" : "auto",
                                      serat: t.nutrientModes?.serat === "custom" ? "custom" : "auto",
                                    },
                                  }
                                : t
                            )
                          );
                        }}
                        className="bg-white border border-slate-200 rounded-lg text-xs px-2 py-1 text-slate-700 font-bold focus:outline-none"
                      >
                        {Object.entries(TARGET_AKG_LIMITS).map(([key, val]) => (
                          <option key={key} value={key}>
                            {val.label}
                          </option>
                        ))}
                        <option value="custom">Target Kustom (Input Manual)</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => {
                          const curType = table.akgType || (table.porsi === "besar" ? "sd_besar" : "sd_kecil");
                          const sums = getCustomTableSums(table);
                          setCustomTables((prev) =>
                            prev.map((t) =>
                              t.id === table.id
                                ? {
                                    ...t,
                                    akgMode: "auto",
                                    nutrientModes: {
                                      energi: "auto",
                                      protein: "auto",
                                      lemak: "auto",
                                      kh: "auto",
                                      serat: t.nutrientModes?.serat === "custom" ? "custom" : "auto",
                                    },
                                  }
                                : t
                            )
                          );
                          rerollAutoAkgForTable(`custom_${table.id}`, curType, sums);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-white hover:bg-emerald-50 border border-emerald-300 text-emerald-800 rounded-lg text-[11px] font-bold transition cursor-pointer"
                        title="Acak ulang nilai rujukan AKG paling mendekati kebutuhan 90%-110%"
                      >
                        <RefreshCw className="w-3 h-3" />
                        Acak 90-110%
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-bold text-slate-600">Buffer (%):</span>
                      {[2.5, 3, 5].map((pctVal) => (
                        <button
                          key={pctVal}
                          type="button"
                          onClick={() => editCustomTableMeta(table.id, "bufferPct", pctVal)}
                          className={`px-2 py-1 rounded-lg text-[10px] font-mono font-bold border transition cursor-pointer ${
                            (table.bufferPct ?? 2.5) === pctVal
                              ? "bg-indigo-600 text-white border-indigo-600"
                              : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
                          }`}
                        >
                          {pctVal}%
                        </button>
                      ))}
                      <input
                        type="number"
                        step="0.5"
                        min="0"
                        max="50"
                        value={table.bufferPct ?? 2.5}
                        onChange={(e) =>
                          editCustomTableMeta(
                            table.id,
                            "bufferPct",
                            Math.max(0, Math.min(50, Number(e.target.value) || 0))
                          )
                        }
                        className="w-16 bg-white border border-slate-200 rounded-lg text-xs px-2 py-1 text-center font-mono font-bold text-slate-800"
                      />
                    </div>
                  </div>
                  </fieldset>

                  {profile && (
                    <div className="border-t border-slate-200 pt-4 mt-2">
                      <AutoSignatureBlock
                        profile={profile}
                        docKey="foodcost"
                        dateText={currentCalendarDate || undefined}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          )}
        </div>

      {/* CALCULATOR POPUP MODAL */}
      {activeCalcField && (
        <div className="fixed inset-0 bg-black/55 backdrop-blur-xs flex items-center justify-center z-50 animate-fade-in no-print">
          <div className="bg-slate-900 border border-slate-700 rounded-3xl p-6 shadow-2xl w-full max-w-sm overflow-hidden flex flex-col relative text-white">
            {/* Header */}
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2 overflow-hidden">
                <Calculator className="w-5 h-5 text-indigo-400 shrink-0" />
                <span className="font-sans font-bold text-sm tracking-wide text-indigo-200 truncate">
                  Hitung {activeCalcField.field.toUpperCase()}: {activeCalcField.ingredientName || "Bahan Makanan"}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setActiveCalcField(null)}
                className="text-slate-400 hover:text-white hover:bg-slate-800 p-1 rounded-full transition-colors shrink-0"
              >
                ✕
              </button>
            </div>

            {/* Display Screen */}
            <div className="bg-slate-950 p-3 rounded-2xl mb-4 border border-slate-800 flex flex-col justify-between shadow-inner">
              <label className="text-[10px] font-bold text-indigo-400 uppercase tracking-wider mb-1 block">
                Ketik / Keyboard:
              </label>
              <input
                type="text"
                autoFocus
                value={calcExpr}
                onChange={(e) => {
                  const val = e.target.value;
                  setCalcExpr(val);
                  const res = safeEvalMath(val);
                  setCalcResult(res || val || "");
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    saveCalculatorResult(calcResult || calcExpr);
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    setActiveCalcField(null);
                  }
                }}
                placeholder="0"
                className="w-full bg-slate-900 border border-slate-700 focus:border-indigo-500 rounded-xl px-3 py-1.5 text-right font-mono text-white text-base font-semibold focus:ring-2 focus:ring-indigo-500/50 focus:outline-none transition-all placeholder:text-slate-600 mb-2"
              />
              <div className="text-right font-mono">
                <span className="text-[10px] text-slate-500 block">Hasil:</span>
                <span className="text-emerald-400 text-2xl font-black truncate block">
                  {calcResult || "0"}
                </span>
              </div>
            </div>

            {/* Keypad Grid */}
            <div className="grid grid-cols-4 gap-2 mb-4">
              {/* Row 1 */}
              <button
                type="button"
                onClick={() => handleCalcKeyPress("C")}
                className="p-3 bg-rose-950 hover:bg-rose-900 border border-rose-900 text-rose-300 font-bold rounded-xl text-center text-sm transition-all"
              >
                C
              </button>
              <button
                type="button"
                onClick={() => handleCalcKeyPress("(")}
                className="p-3 bg-slate-800 hover:bg-slate-700 text-indigo-300 font-bold rounded-xl text-center text-sm transition-all"
              >
                (
              </button>
              <button
                type="button"
                onClick={() => handleCalcKeyPress(")")}
                className="p-3 bg-slate-800 hover:bg-slate-700 text-indigo-300 font-bold rounded-xl text-center text-sm transition-all"
              >
                )
              </button>
              <button
                type="button"
                onClick={() => handleCalcKeyPress("/")}
                className="p-3 bg-indigo-950 hover:bg-indigo-900 border border-indigo-900 text-indigo-300 font-bold rounded-xl text-center text-sm transition-all"
              >
                ÷
              </button>

              {/* Row 2 */}
              <button
                type="button"
                onClick={() => handleCalcKeyPress("7")}
                className="p-3 bg-slate-800 hover:bg-slate-700 text-white font-bold rounded-xl text-center text-sm transition-all"
              >
                7
              </button>
              <button
                type="button"
                onClick={() => handleCalcKeyPress("8")}
                className="p-3 bg-slate-800 hover:bg-slate-700 text-white font-bold rounded-xl text-center text-sm transition-all"
              >
                8
              </button>
              <button
                type="button"
                onClick={() => handleCalcKeyPress("9")}
                className="p-3 bg-slate-800 hover:bg-slate-700 text-white font-bold rounded-xl text-center text-sm transition-all"
              >
                9
              </button>
              <button
                type="button"
                onClick={() => handleCalcKeyPress("*")}
                className="p-3 bg-indigo-950 hover:bg-indigo-900 border border-indigo-900 text-indigo-300 font-bold rounded-xl text-center text-sm transition-all"
              >
                ×
              </button>

              {/* Row 3 */}
              <button
                type="button"
                onClick={() => handleCalcKeyPress("4")}
                className="p-3 bg-slate-800 hover:bg-slate-700 text-white font-bold rounded-xl text-center text-sm transition-all"
              >
                4
              </button>
              <button
                type="button"
                onClick={() => handleCalcKeyPress("5")}
                className="p-3 bg-slate-800 hover:bg-slate-700 text-white font-bold rounded-xl text-center text-sm transition-all"
              >
                5
              </button>
              <button
                type="button"
                onClick={() => handleCalcKeyPress("6")}
                className="p-3 bg-slate-800 hover:bg-slate-700 text-white font-bold rounded-xl text-center text-sm transition-all"
              >
                6
              </button>
              <button
                type="button"
                onClick={() => handleCalcKeyPress("-")}
                className="p-3 bg-indigo-950 hover:bg-indigo-900 border border-indigo-900 text-indigo-300 font-bold rounded-xl text-center text-sm transition-all"
              >
                -
              </button>

              {/* Row 4 */}
              <button
                type="button"
                onClick={() => handleCalcKeyPress("1")}
                className="p-3 bg-slate-800 hover:bg-slate-700 text-white font-bold rounded-xl text-center text-sm transition-all"
              >
                1
              </button>
              <button
                type="button"
                onClick={() => handleCalcKeyPress("2")}
                className="p-3 bg-slate-800 hover:bg-slate-700 text-white font-bold rounded-xl text-center text-sm transition-all"
              >
                2
              </button>
              <button
                type="button"
                onClick={() => handleCalcKeyPress("3")}
                className="p-3 bg-slate-800 hover:bg-slate-700 text-white font-bold rounded-xl text-center text-sm transition-all"
              >
                3
              </button>
              <button
                type="button"
                onClick={() => handleCalcKeyPress("+")}
                className="p-3 bg-indigo-950 hover:bg-indigo-900 border border-indigo-900 text-indigo-300 font-bold rounded-xl text-center text-sm transition-all"
              >
                +
              </button>

              {/* Row 5 */}
              <button
                type="button"
                onClick={() => handleCalcKeyPress("0")}
                className="p-3 bg-slate-800 hover:bg-slate-700 text-white font-bold rounded-xl text-center text-sm transition-all col-span-2"
              >
                0
              </button>
              <button
                type="button"
                onClick={() => handleCalcKeyPress(".")}
                className="p-3 bg-slate-800 hover:bg-slate-700 text-white font-bold rounded-xl text-center text-sm transition-all"
              >
                .
              </button>
              <button
                type="button"
                onClick={() => handleCalcKeyPress("Del")}
                className="p-3 bg-rose-950 hover:bg-rose-900 border border-rose-900 text-rose-300 font-bold rounded-xl text-center text-sm transition-all"
              >
                ⌫
              </button>
            </div>

            {/* Actions Panel */}
            <div className="grid grid-cols-2 gap-2 mt-2">
              <button
                type="button"
                onClick={() => setActiveCalcField(null)}
                className="py-3 px-4 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold rounded-xl text-sm transition-all uppercase"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => saveCalculatorResult(calcResult || calcExpr)}
                className="py-3 px-4 bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold rounded-xl text-sm transition-all shadow-md shadow-emerald-950/20 uppercase"
              >
                Simpan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* BUFFER & JUMLAH CONFIG MODAL */}
      {activeBufferConfig && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center z-50 animate-fade-in no-print p-4">
          <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col relative text-slate-800 animate-in zoom-in-95 duration-200">
            {/* Header */}
            <div className="flex items-center justify-between mb-5 pb-4 border-b border-slate-100">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-indigo-50 text-indigo-600 rounded-2xl">
                  <Settings className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-base text-slate-900 leading-tight">
                    Konfigurasi Penyusutan/Kerusakan (Buffer) & Jumlah + Buffer
                  </h3>
                  <p className="text-xs text-slate-500 font-medium mt-0.5">
                    Bahan: <span className="text-indigo-600 font-bold font-mono">{activeBufferConfig.namaBahan}</span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveBufferConfig(null)}
                className="text-slate-400 hover:text-slate-600 hover:bg-slate-100 p-1.5 rounded-full transition cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Scrollable Content */}
            <div className="space-y-6 max-h-[60vh] overflow-y-auto pr-1">
              
              {/* Bagian 1: BUFFER */}
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <span className="flex items-center justify-center w-5 h-5 bg-indigo-100 text-indigo-700 text-xs font-black rounded-full">
                    1
                  </span>
                  <h4 className="text-xs font-black text-slate-800 uppercase tracking-wider">
                    Pilih Basis Perhitungan Nilai Penyusutan/Kerusakan (Buffer)
                  </h4>
                </div>
                <p className="text-xs text-slate-500 font-medium leading-relaxed">
                  Tentukan basis perhitungan untuk menentukan nilai penyusutan (Buffer):
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                  {/* Option: Total Kilogram */}
                  <label
                    onClick={() => setActiveBufferConfig({ ...activeBufferConfig, bufferBase: "kg" })}
                    className={`p-3 rounded-2xl border flex items-start gap-3 cursor-pointer transition-all ${
                      activeBufferConfig.bufferBase === "kg" || activeBufferConfig.bufferBase === "custom" || !activeBufferConfig.bufferBase
                        ? "bg-indigo-50/50 border-indigo-400 ring-2 ring-indigo-100 shadow-xs"
                        : "bg-white border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    <input
                      type="radio"
                      name="bufferBase"
                      checked={activeBufferConfig.bufferBase === "kg" || activeBufferConfig.bufferBase === "custom" || !activeBufferConfig.bufferBase}
                      onChange={() => {}}
                      className="mt-1 text-indigo-600 focus:ring-indigo-500 h-4 w-4 cursor-pointer shrink-0"
                    />
                    <div className="space-y-0.5 leading-snug">
                      <span className="text-xs font-extrabold text-slate-800 block">
                        Total Kilogram (KG)
                      </span>
                      <span className="text-[10px] text-slate-500 font-medium block leading-tight">
                        Otomatis dari total kebutuhan bersih (KG)
                      </span>
                    </div>
                  </label>

                  {/* Option: Total Potongan */}
                  <label
                    onClick={() => setActiveBufferConfig({ ...activeBufferConfig, bufferBase: "potong" })}
                    className={`p-3 rounded-2xl border flex items-start gap-3 cursor-pointer transition-all ${
                      activeBufferConfig.bufferBase === "potong"
                        ? "bg-indigo-50/50 border-indigo-400 ring-2 ring-indigo-100 shadow-xs"
                        : "bg-white border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    <input
                      type="radio"
                      name="bufferBase"
                      checked={activeBufferConfig.bufferBase === "potong"}
                      onChange={() => {}}
                      className="mt-1 text-indigo-600 focus:ring-indigo-500 h-4 w-4 cursor-pointer shrink-0"
                    />
                    <div className="space-y-0.5 leading-snug">
                      <span className="text-xs font-extrabold text-slate-800 block">
                        Total Potongan
                      </span>
                      <span className="text-[10px] text-slate-500 font-medium block leading-tight">
                        Penyusutan dari jumlah potong porsi PM
                      </span>
                    </div>
                  </label>

                  {/* Option: Total Ekor */}
                  <label
                    onClick={() => setActiveBufferConfig({ ...activeBufferConfig, bufferBase: "ekor" })}
                    className={`p-3 rounded-2xl border flex items-start gap-3 cursor-pointer transition-all ${
                      activeBufferConfig.bufferBase === "ekor"
                        ? "bg-indigo-50/50 border-indigo-400 ring-2 ring-indigo-100 shadow-xs"
                        : "bg-white border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    <input
                      type="radio"
                      name="bufferBase"
                      checked={activeBufferConfig.bufferBase === "ekor"}
                      onChange={() => {}}
                      className="mt-1 text-indigo-600 focus:ring-indigo-500 h-4 w-4 cursor-pointer shrink-0"
                    />
                    <div className="space-y-0.5 leading-snug">
                      <span className="text-xs font-extrabold text-slate-800 block">
                        Total Ekor
                      </span>
                      <span className="text-[10px] text-slate-500 font-medium block leading-tight">
                        Penyusutan dari total jumlah ekor porsi PM
                      </span>
                    </div>
                  </label>
                </div>
              </div>

              {/* Bagian 2: JUMLAH & BUFFER */}
              <div className="space-y-4 pt-4 border-t border-slate-100">
                <div className="flex items-center gap-2">
                  <span className="flex items-center justify-center w-5 h-5 bg-indigo-100 text-indigo-700 text-xs font-black rounded-full">
                    2
                  </span>
                  <h4 className="text-xs font-black text-slate-800 uppercase tracking-wider">
                    Pilih Basis Perhitungan Nilai Jumlah + Buffer
                  </h4>
                </div>
                <p className="text-xs text-slate-500 font-medium leading-relaxed">
                  Pilih nilai dasar yang akan ditambahkan dengan buffer untuk masuk secara otomatis ke kolom <strong>Jumlah + Buffer</strong>:
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Option: Total kilo + Buffer */}
                  <label
                    onClick={() => setActiveBufferConfig({ ...activeBufferConfig, jumlahBufferChoice: "kg_with" })}
                    className={`p-3 rounded-2xl border flex items-start gap-3 cursor-pointer transition-all ${
                      activeBufferConfig.jumlahBufferChoice === "kg_with" || activeBufferConfig.jumlahBufferChoice === "custom_with" || !activeBufferConfig.jumlahBufferChoice
                        ? "bg-indigo-50/50 border-indigo-400 ring-2 ring-indigo-100 shadow-xs"
                        : "bg-white border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    <input
                      type="radio"
                      name="jumlahBufferChoice"
                      checked={activeBufferConfig.jumlahBufferChoice === "kg_with" || activeBufferConfig.jumlahBufferChoice === "custom_with" || !activeBufferConfig.jumlahBufferChoice}
                      onChange={() => {}}
                      className="mt-1 text-indigo-600 focus:ring-indigo-500 h-4 w-4 cursor-pointer shrink-0"
                    />
                    <div className="space-y-0.5 leading-snug">
                      <span className="text-xs font-extrabold text-slate-800 block">
                        Total Kilo + Buffer (KG)
                      </span>
                      <span className="text-[10px] text-slate-500 font-medium block leading-tight">
                        Kebutuhan (KG) ditambah nilai penyusutan buffer
                      </span>
                    </div>
                  </label>

                  {/* Option: Total kilo tanpa buffer */}
                  <label
                    onClick={() => setActiveBufferConfig({ ...activeBufferConfig, jumlahBufferChoice: "kg_without" })}
                    className={`p-3 rounded-2xl border flex items-start gap-3 cursor-pointer transition-all ${
                      activeBufferConfig.jumlahBufferChoice === "kg_without" || activeBufferConfig.jumlahBufferChoice === "custom_without"
                        ? "bg-indigo-50/50 border-indigo-400 ring-2 ring-indigo-100 shadow-xs"
                        : "bg-white border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    <input
                      type="radio"
                      name="jumlahBufferChoice"
                      checked={activeBufferConfig.jumlahBufferChoice === "kg_without" || activeBufferConfig.jumlahBufferChoice === "custom_without"}
                      onChange={() => {}}
                      className="mt-1 text-indigo-600 focus:ring-indigo-500 h-4 w-4 cursor-pointer shrink-0"
                    />
                    <div className="space-y-0.5 leading-snug">
                      <span className="text-xs font-extrabold text-slate-800 block">
                        Total Kilo Saja
                      </span>
                      <span className="text-[10px] text-slate-500 font-medium block leading-tight">
                        Mengambil nilai berat total (KG) tanpa buffer
                      </span>
                    </div>
                  </label>

                  {/* Option: Total potong + buffer */}
                  <label
                    onClick={() => setActiveBufferConfig({ ...activeBufferConfig, jumlahBufferChoice: "potong_with" })}
                    className={`p-3 rounded-2xl border flex items-start gap-3 cursor-pointer transition-all ${
                      activeBufferConfig.jumlahBufferChoice === "potong_with"
                        ? "bg-indigo-50/50 border-indigo-400 ring-2 ring-indigo-100 shadow-xs"
                        : "bg-white border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    <input
                      type="radio"
                      name="jumlahBufferChoice"
                      checked={activeBufferConfig.jumlahBufferChoice === "potong_with"}
                      onChange={() => {}}
                      className="mt-1 text-indigo-600 focus:ring-indigo-500 h-4 w-4 cursor-pointer shrink-0"
                    />
                    <div className="space-y-0.5 leading-snug">
                      <span className="text-xs font-extrabold text-slate-800 block">
                        Total Potong + Buffer
                      </span>
                      <span className="text-[10px] text-slate-500 font-medium block leading-tight">
                        Total potongan porsi ditambah nilai buffer
                      </span>
                    </div>
                  </label>

                  {/* Option: Total potong tanpa buffer */}
                  <label
                    onClick={() => setActiveBufferConfig({ ...activeBufferConfig, jumlahBufferChoice: "potong_without" })}
                    className={`p-3 rounded-2xl border flex items-start gap-3 cursor-pointer transition-all ${
                      activeBufferConfig.jumlahBufferChoice === "potong_without"
                        ? "bg-indigo-50/50 border-indigo-400 ring-2 ring-indigo-100 shadow-xs"
                        : "bg-white border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    <input
                      type="radio"
                      name="jumlahBufferChoice"
                      checked={activeBufferConfig.jumlahBufferChoice === "potong_without"}
                      onChange={() => {}}
                      className="mt-1 text-indigo-600 focus:ring-indigo-500 h-4 w-4 cursor-pointer shrink-0"
                    />
                    <div className="space-y-0.5 leading-snug">
                      <span className="text-xs font-extrabold text-slate-800 block">
                        Total Potong Saja
                      </span>
                      <span className="text-[10px] text-slate-500 font-medium block leading-tight">
                        Mengambil total potongan porsi tanpa buffer
                      </span>
                    </div>
                  </label>

                  {/* Option: Total ekor + buffer */}
                  <label
                    onClick={() => setActiveBufferConfig({ ...activeBufferConfig, jumlahBufferChoice: "ekor_with" })}
                    className={`p-3 rounded-2xl border flex items-start gap-3 cursor-pointer transition-all ${
                      activeBufferConfig.jumlahBufferChoice === "ekor_with"
                        ? "bg-indigo-50/50 border-indigo-400 ring-2 ring-indigo-100 shadow-xs"
                        : "bg-white border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    <input
                      type="radio"
                      name="jumlahBufferChoice"
                      checked={activeBufferConfig.jumlahBufferChoice === "ekor_with"}
                      onChange={() => {}}
                      className="mt-1 text-indigo-600 focus:ring-indigo-500 h-4 w-4 cursor-pointer shrink-0"
                    />
                    <div className="space-y-0.5 leading-snug">
                      <span className="text-xs font-extrabold text-slate-800 block">
                        Total Ekor + Buffer
                      </span>
                      <span className="text-[10px] text-slate-500 font-medium block leading-tight">
                        Total ekor porsi ditambah nilai buffer
                      </span>
                    </div>
                  </label>

                  {/* Option: Total ekor tanpa buffer */}
                  <label
                    onClick={() => setActiveBufferConfig({ ...activeBufferConfig, jumlahBufferChoice: "ekor_without" })}
                    className={`p-3 rounded-2xl border flex items-start gap-3 cursor-pointer transition-all ${
                      activeBufferConfig.jumlahBufferChoice === "ekor_without"
                        ? "bg-indigo-50/50 border-indigo-400 ring-2 ring-indigo-100 shadow-xs"
                        : "bg-white border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    <input
                      type="radio"
                      name="jumlahBufferChoice"
                      checked={activeBufferConfig.jumlahBufferChoice === "ekor_without"}
                      onChange={() => {}}
                      className="mt-1 text-indigo-600 focus:ring-indigo-500 h-4 w-4 cursor-pointer shrink-0"
                    />
                    <div className="space-y-0.5 leading-snug">
                      <span className="text-xs font-extrabold text-slate-800 block">
                        Total Ekor Saja
                      </span>
                      <span className="text-[10px] text-slate-500 font-medium block leading-tight">
                        Mengambil total ekor porsi tanpa buffer
                      </span>
                    </div>
                  </label>
                </div>
              </div>

            </div>

            {/* Footer Buttons */}
            <div className="flex items-center justify-end gap-3 mt-6 pt-4 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setActiveBufferConfig(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-bold rounded-xl transition cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => saveBufferConfig(activeBufferConfig)}
                className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-extrabold rounded-xl transition shadow-md shadow-indigo-100 cursor-pointer"
              >
                Simpan Konfigurasi
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CUSTOM NON-BLOCKING CONFIRMATION MODAL */}
      {confirmModal.isOpen && (
        <div 
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-[9999] p-4 no-print animate-fade-in"
          onClick={() => setConfirmModal(prev => ({ ...prev, isOpen: false }))}
        >
          <div 
            className="bg-white border border-slate-100 rounded-3xl p-6 shadow-2xl w-full max-w-sm animate-in zoom-in-95 duration-150 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3.5">
              <div className={`p-2.5 rounded-full shrink-0 ${
                confirmModal.variant === "warning" 
                  ? "bg-amber-50 text-amber-600" 
                  : confirmModal.variant === "info" 
                    ? "bg-indigo-50 text-indigo-600" 
                    : "bg-rose-50 text-rose-600"
              }`}>
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h4 className="font-black text-slate-900 text-sm tracking-tight">
                  {confirmModal.title}
                </h4>
                <p className="text-[11px] text-slate-500 font-semibold leading-relaxed">
                  {confirmModal.message}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmModal(prev => ({ ...prev, isOpen: false }))}
                className="px-3.5 py-2 text-xs font-bold text-slate-600 hover:text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-xl transition"
              >
                {confirmModal.cancelText || "Batal"}
              </button>
              <button
                type="button"
                onClick={confirmModal.onConfirm}
                className={`px-4 py-2 text-xs font-black text-white rounded-xl transition shadow-xs ${
                  confirmModal.variant === "warning"
                    ? "bg-amber-600 hover:bg-amber-700"
                    : confirmModal.variant === "info"
                      ? "bg-indigo-600 hover:bg-indigo-700"
                      : "bg-rose-600 hover:bg-rose-700"
                }`}
              >
                {confirmModal.confirmText || "Hapus"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* OVER BUDGET: UBAH MENU & PENYESUAIAN ANGGARAN MODAL */}
      {changeMenuModal?.isOpen && (
        <div
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-[9999] p-4 no-print"
          onClick={() => setChangeMenuModal(null)}
        >
          <div
            className="bg-white border border-slate-200 rounded-3xl p-6 shadow-2xl w-full max-w-lg space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="p-2.5 rounded-xl bg-rose-50 text-rose-600 shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="font-black text-slate-900 text-sm uppercase tracking-tight">
                    Ubah Menu / Penyesuaian Anggaran — {changeMenuModal.label}
                  </h4>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Hari Ke-{selectedDay} ({currentCalendarDate}) · Kelebihan{" "}
                    <span className="font-mono font-bold text-rose-600">
                      +Rp {formatThousandSeparator(Math.round(changeMenuModal.actualCost - changeMenuModal.targetPrice))} / porsi
                    </span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setChangeMenuModal(null)}
                className="text-xs font-bold text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                Tutup
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 bg-slate-50 p-3.5 rounded-2xl border border-slate-200/80">
              <div>
                <span className="text-[10px] font-bold text-slate-500 uppercase block">Harga Per Porsi Saat Ini</span>
                <span className="text-base font-black font-mono text-rose-700">
                  Rp {formatThousandSeparator(Math.round(changeMenuModal.actualCost))}
                </span>
              </div>
              <div>
                <span className="text-[10px] font-bold text-slate-500 uppercase block">Plafon Target (Data PM)</span>
                <span className="text-base font-black font-mono text-emerald-700">
                  Rp {formatThousandSeparator(changeMenuModal.targetPrice)}
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-slate-700 uppercase block">
                Ganti Nama Menu Hari Ini
              </label>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={changeMenuNameInput}
                  onChange={(e) => setChangeMenuNameInput(e.target.value)}
                  placeholder="Contoh: Nasi + Telur Balado + Tempe + Tumis Kol..."
                  className="flex-1 min-w-[200px] bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
                {!changeMenuModal.scope.startsWith("cat_") &&
                  currentDayData.isCustomNamaMenu &&
                  autoMasterMenuName && (
                    <button
                      type="button"
                      onClick={() => {
                        updateDayData({
                          ...currentDayData,
                          namaMenu: autoMasterMenuName,
                          isCustomNamaMenu: false,
                        });
                        setChangeMenuNameInput(autoMasterMenuName);
                      }}
                      className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition cursor-pointer shrink-0"
                    >
                      Ikut Master Menu
                    </button>
                  )}
                <button
                  type="button"
                  onClick={() => {
                    const nextName = changeMenuNameInput.trim();
                    if (changeMenuModal.scope.startsWith("cat_")) {
                      const entryId = changeMenuModal.scope.slice(4);
                      updateCategoryEntry(entryId, (cur) => ({
                        ...cur,
                        customMenuName: nextName,
                      }));
                    } else {
                      updateDayData({
                        ...currentDayData,
                        namaMenu: nextName,
                        isCustomNamaMenu: Boolean(nextName && nextName !== autoMasterMenuName),
                      });
                    }
                    const targetEl = document.getElementById(`fc-block-${changeMenuModal.scope}`);
                    setChangeMenuModal(null);
                    if (targetEl) targetEl.scrollIntoView({ behavior: "smooth", block: "start" });
                  }}
                  className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition cursor-pointer shrink-0"
                >
                  Simpan &amp; Edit Bahan
                </button>
              </div>
            </div>

            {changeMenuModal.items.length > 0 && (
              <div className="space-y-2">
                <span className="text-[11px] font-bold text-slate-700 uppercase block">
                  Komponen Biaya Tertinggi Per Porsi:
                </span>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden bg-white">
                  {changeMenuModal.items.map((item) => (
                    <div key={item.id} className="px-3 py-2 flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-800 truncate pr-2">{item.nama}</span>
                      <span className="font-mono font-bold text-rose-700 shrink-0">
                        Rp {formatThousandSeparator(Math.round(item.costPerPortion))}/porsi
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
              <div className="flex flex-wrap items-center gap-2">
                {onNavigateToMasterMenu && (
                  <button
                    type="button"
                    onClick={() => {
                      setChangeMenuModal(null);
                      onNavigateToMasterMenu();
                    }}
                    className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-extrabold transition cursor-pointer"
                  >
                    Buka Master Menu →
                  </button>
                )}
                {selectedGroup !== "custom" && (
                  <button
                    type="button"
                    onClick={() => {
                      autoMatchFromMasterMenu();
                      setChangeMenuModal(null);
                    }}
                    className="px-3.5 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-xl text-xs font-bold transition cursor-pointer"
                  >
                    Sinkron Ulang Master Menu
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  const targetEl = document.getElementById(`fc-block-${changeMenuModal.scope}`);
                  setChangeMenuModal(null);
                  if (targetEl) targetEl.scrollIntoView({ behavior: "smooth", block: "start" });
                }}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold transition cursor-pointer"
              >
                Sesuaikan Bahan di Tabel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* KONFIRMASI PILIHAN KATEGORI FOOD COST MODAL */}
      {showCategoryConfirmModal && (
        <div
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-[9999] p-4 no-print"
          onClick={() => setShowCategoryConfirmModal(false)}
        >
          <div
            className="bg-white border border-slate-200 rounded-3xl p-6 shadow-2xl w-full max-w-lg space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-700 shrink-0">
                  <Layers className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="font-black text-slate-900 text-sm uppercase tracking-tight">
                    Konfirmasi Penerapan Kategori Food Cost
                  </h4>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Hari Ke-{selectedDay} ({currentCalendarDate}){namaMenuHariIni ? ` · ${namaMenuHariIni}` : ""}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowCategoryConfirmModal(false)}
                className="text-xs font-bold text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                Tutup
              </button>
            </div>

            <div className="space-y-3 bg-slate-50 p-4 rounded-2xl border border-slate-200/80 text-xs">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200">
                <span className="font-bold text-slate-500 uppercase text-[10px]">Tampilan &amp; Sinkronisasi:</span>
                <span className="font-black text-slate-900">
                  Per Kategori / Gabungan Pilihan (Tersinkron Master Menu)
                </span>
              </div>

              {(() => {
                const groups = filterGroupsToInputtedPM(
                  draftCategoryGroupsByGroup[activeGroupKey] || buildDefaultGroupsForTabGroup(activeGroupKey)
                );
                const totalPmPreview = groups.reduce(
                  (sum, g) => sum + getEntryAutoPmCount(g.sasaranIds, g.porsi),
                  0
                );
                return (
                  <div className="space-y-1.5 max-h-48 overflow-y-auto">
                    <div className="flex items-center justify-between">
                      <span className="font-black text-emerald-800 uppercase text-[10px]">
                        Panel Kategori Aktif ({groups.length})
                      </span>
                      <span className="font-mono font-bold text-emerald-800">{totalPmPreview} PM</span>
                    </div>
                    <div className="space-y-1">
                      {groups.map((g) => (
                        <div
                          key={g.id}
                          className="flex items-center justify-between bg-white px-2.5 py-1.5 rounded-lg border border-slate-200 text-[11px]"
                        >
                          <span className="font-bold text-slate-800">{g.title}</span>
                          <span className="font-mono font-bold text-slate-600">
                            {g.porsi === "besar" ? "Besar" : "Kecil"} · {getEntryAutoPmCount(g.sasaranIds, g.porsi)} PM
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>

            {selectedGroup !== "custom" && namaMenuHariIni && (
              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-indigo-50/70 border border-indigo-200 cursor-pointer text-xs">
                <input
                  type="checkbox"
                  checked={autoFillOnConfirm}
                  onChange={(e) => setAutoFillOnConfirm(e.target.checked)}
                  className="mt-0.5 rounded border-indigo-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span className="text-indigo-950 font-semibold leading-snug">
                  Otomatis salin &amp; petakan bahan makanan dari Master Menu (<strong>{namaMenuHariIni}</strong>) jika tabel masih kosong.
                </span>
              </label>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowCategoryConfirmModal(false)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition cursor-pointer"
              >
                Periksa Kembali
              </button>
              <button
                type="button"
                id="btn-modal-confirm-apply-fc"
                onClick={handleConfirmApplyFoodCost}
                className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black transition shadow-sm cursor-pointer flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4" />
                Ya, Konfirmasi &amp; Tampilkan Otomatis
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PASTE CONFIRMATION MODAL WHEN TARGET ALREADY HAS DATA */}
      {pasteConfirmModal?.isOpen && (
        <div
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-[9999] p-4 no-print"
          onClick={() => setPasteConfirmModal(null)}
        >
          <div
            className="bg-white border border-slate-200 rounded-3xl p-6 shadow-2xl w-full max-w-md space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-amber-50 text-amber-700 shrink-0">
                <ClipboardCheck className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h4 className="font-black text-slate-900 text-sm uppercase tracking-tight">
                  Tabel Tujuan Sudah Terisi
                </h4>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Food Cost <strong>&ldquo;{pasteConfirmModal.targetLabel}&rdquo;</strong> saat ini sudah memiliki{" "}
                  <strong>{pasteConfirmModal.existingCount} bahan</strong>. Pilih cara menempel isian yang disalin:
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setPasteConfirmModal(null)}
                className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={pasteConfirmModal.onAppend}
                className="px-3.5 py-2 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 rounded-xl text-xs font-black transition cursor-pointer"
              >
                Tambahkan di Bawahnya
              </button>
              <button
                type="button"
                onClick={pasteConfirmModal.onReplace}
                className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-black transition shadow-xs cursor-pointer"
              >
                Ganti Semua Isian
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STANDAR RESEP REFERENCE PICKER MODAL */}
      {standarResepPickerTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4"
          onClick={() => setStandarResepPickerTarget(null)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3">
              <div>
                <h4 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                  <BookMarked className="w-4 h-4 text-emerald-600 shrink-0" />
                  Rujukan Standar Resep
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  Target: <span className="font-semibold text-slate-800">{standarResepPickerTarget.label}</span> — pilih 1 atau beberapa komponen (Karbohidrat, Protein Hewani, Protein Nabati, Sayur, Buah, Susu).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStandarResepPickerTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 cursor-pointer"
                aria-label="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 pt-3 pb-0 space-y-3 border-b border-slate-100">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 flex-1">
                  <div className="relative flex-1 min-w-[180px] max-w-xs">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={resepPickerSearch}
                      onChange={(e) => setResepPickerSearch(e.target.value)}
                      placeholder="Cari nama resep atau bahan..."
                      className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                    />
                  </div>
                  {activePmCategoriesForResep.length > 0 && (
                    <select
                      value={resepPickerPmId}
                      onChange={(e) => setResepPickerPmId(e.target.value)}
                      className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-700 font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                      title="Filter berdasarkan kategori PM"
                    >
                      <option value="semua">Semua Kategori PM</option>
                      {activePmCategoriesForResep.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.label}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg shrink-0">
                  <button
                    type="button"
                    onClick={() => setResepPickerMode("append")}
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold transition whitespace-nowrap cursor-pointer ${
                      resepPickerMode === "append"
                        ? "bg-white text-slate-900 shadow-sm"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Tambahkan
                  </button>
                  <button
                    type="button"
                    onClick={() => setResepPickerMode("replace")}
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold transition whitespace-nowrap cursor-pointer ${
                      resepPickerMode === "replace"
                        ? "bg-white text-amber-800 shadow-sm"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Ganti Semua
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-4 overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setResepPickerKategori("semua")}
                  className={`pb-2 text-xs font-semibold border-b-2 whitespace-nowrap shrink-0 cursor-pointer ${
                    resepPickerKategori === "semua"
                      ? "border-slate-900 text-slate-900"
                      : "border-transparent text-slate-500 hover:text-slate-800"
                  }`}
                >
                  Semua ({standarResepLibrary.length})
                </button>
                {STANDAR_RESEP_CATEGORIES.map((cat) => {
                  const count = standarResepLibrary.filter((r) =>
                    standarResepMatchesCategory(r, cat.id)
                  ).length;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setResepPickerKategori(cat.id)}
                      className={`pb-2 text-xs font-semibold border-b-2 whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer ${
                        resepPickerKategori === cat.id
                          ? "border-emerald-600 text-emerald-700"
                          : "border-transparent text-slate-500 hover:text-slate-800"
                      }`}
                    >
                      <span className={`w-2 h-2 rounded-full ${cat.dotClass}`} />
                      {cat.shortLabel} ({count})
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="p-5 overflow-y-auto flex-1">
              {filteredPickerReseps.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl bg-slate-50/40">
                  {standarResepLibrary.length === 0
                    ? "Belum ada Standar Resep tersimpan. Silakan buat dulu di tab Sandbox Gizi."
                    : "Tidak ada Standar Resep pada kategori atau pencarian ini."}
                </div>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-xl overflow-hidden">
                  {filteredPickerReseps.map((resep) => {
                    const resepCats = getStandarResepCategories(resep);
                    const checked = resepPickerSelectedIds.includes(resep.id);
                    const sum = resep.nutritionSummary;
                    return (
                      <div
                        key={resep.id}
                        className={`p-3.5 flex items-start justify-between gap-3 transition ${
                          checked ? "bg-emerald-50/40" : "bg-white hover:bg-slate-50/60"
                        }`}
                      >
                        <label className="flex items-start gap-3 min-w-0 flex-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              setResepPickerSelectedIds((prev) =>
                                e.target.checked
                                  ? [...prev, resep.id]
                                  : prev.filter((id) => id !== resep.id)
                              );
                            }}
                            className="mt-1 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                          />
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              {resepCats.map((katId) => {
                                const catMeta = getStandarResepCategoryMeta(katId);
                                return (
                                  <span
                                    key={katId}
                                    className={`inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded border ${catMeta.badgeClass}`}
                                  >
                                    <span className={`w-1.5 h-1.5 rounded-full ${catMeta.dotClass}`} />
                                    {catMeta.label}
                                  </span>
                                );
                              })}
                              <span className="text-xs font-semibold text-slate-900">
                                {resep.namaResep}
                              </span>
                              {(resep.sasaranIds || []).map((sid) => {
                                const isAlg = isAlergiSasaranId(sid);
                                return (
                                  <span
                                    key={sid}
                                    className={`text-[10px] font-medium px-1.5 py-0.5 rounded border ${
                                      isAlg
                                        ? "bg-amber-50 text-amber-800 border-amber-200"
                                        : "bg-indigo-50 text-indigo-700 border-indigo-200"
                                    }`}
                                  >
                                    {resepPmLabelMap.get(sid) || sid}
                                  </span>
                                );
                              })}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {(resep.items || [])
                                .map((it) => `${it.namaBahan} ${Number(it.beratBB) || 0}g`)
                                .join(" · ")}
                            </div>
                            {sum && (
                              <div className="text-[10px] text-slate-600 tabular-nums">
                                E: <strong>{Number(sum.energi || 0).toFixed(0)}</strong> kkal · P:{" "}
                                <strong>{Number(sum.protein || 0).toFixed(1)}</strong> g · L:{" "}
                                <strong>{Number(sum.lemak || 0).toFixed(1)}</strong> g · KH:{" "}
                                <strong>{Number(sum.kh || 0).toFixed(1)}</strong> g
                                {sum.estHargaPorsi
                                  ? ` · ${formatRupiah(sum.estHargaPorsi)}/porsi`
                                  : ""}
                              </div>
                            )}
                          </div>
                        </label>
                        <button
                          type="button"
                          onClick={() => applyStandarResepsToTarget([resep])}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Pakai
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50 flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-600 tabular-nums">
                {resepPickerSelectedIds.length > 0
                  ? `${resepPickerSelectedIds.length} standar resep dipilih`
                  : "Klik Pakai atau centang beberapa resep sekaligus"}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setStandarResepPickerTarget(null)}
                  className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  disabled={resepPickerSelectedIds.length === 0}
                  onClick={() => {
                    const selected = standarResepLibrary.filter((r) =>
                      resepPickerSelectedIds.includes(r.id)
                    );
                    applyStandarResepsToTarget(selected);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400 text-xs font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  Terapkan ({resepPickerSelectedIds.length})
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
