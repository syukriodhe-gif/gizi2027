/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  FoodCostDay,
  TKPIItem,
  MasterMenu,
  MasterMenuDurationType,
  HariPM,
  SPPGProfile,
  UnifiedKopConfig,
  DEFAULT_UNIFIED_KOP_CONFIG,
  IkssDataState,
  SopDataState,
  PanelLockKey,
  PanelLocksConfig,
} from "../types";
import { NotaDataState, FoodCostExtrasState } from "../lib/workspaceBackup";
import type { DateSyncStatusMap } from "../lib/dateSyncUtils";
import {
  calculateDay,
  computeSasaranBreakdown,
  formatRupiah,
  getCountsForDay,
  PMPeriodBreakdown,
} from "../utils/calc";
import {
  buildCategoryLabelFromIds,
  composeMenuName,
  ensureMasterMenuPlans,
  findCurrentPlanningDay,
  formatIndonesianDate,
  formatIndonesianMonthYear,
  generateScheduleDates,
  getPlanSasaranIdsForDate,
  getTodayLocalIso,
  isWorkDay,
  parseLocalDate,
  resolveSasaranPmFromTable2,
  toYyyyMmDd,
} from "../utils/menuSchedule";
import {
  isFoodCostDayPopulated,
  isHariPmPopulated,
  isIsoDateString,
} from "../utils/datePools";
import { TARGET_AKG_LIMITS } from "../tkpiData";
import {
  PieChart,
  PiggyBank,
  CalendarRange,
  CalendarDays,
  CalendarCheck2,
  Lock,
  Unlock,
  RefreshCw,
  Users,
  Wallet,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Clock,
  Database,
  ClipboardCheck,
  SlidersHorizontal,
  ChevronLeft,
  ChevronRight,
  CheckSquare,
  Square,
} from "lucide-react";
import { LogoCrop } from "./KopSuratConfigSection";
import SaveLockStatusBar, { WorkspaceSaveSyncProps } from "./SaveLockStatusBar";

type DashboardScopeMode =
  | "1_bulan"
  | "jadwal_global"
  | "1_minggu"
  | "2_minggu"
  | "3_minggu"
  | "4_minggu"
  | "kustom";

interface DashboardOutputsProps {
  foodCostDays: FoodCostDay[];
  foodCostByDate?: Record<string, FoodCostDay[]>;
  tkpiList: TKPIItem[];
  masterMenu: MasterMenu;
  harianPM: HariPM[];
  harianPmByDate?: Record<string, HariPM>;
  profile?: SPPGProfile;
  notaData?: NotaDataState;
  ikssData?: IkssDataState;
  sopData?: SopDataState;
  foodCostExtras?: FoodCostExtrasState;
  dateSyncMap?: DateSyncStatusMap;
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
  isAdmin?: boolean;
  pmSettings?: {
    porsiKecilHarga: number;
    porsiBesarHarga: number;
    porsiKecilSasaranIds: string[];
    porsiBesarSasaranIds: string[];
  };
  setPmSettings?: (updated: any) => void;
  lockedDateKeys?: string[];
  lockedMenuDateKeys?: string[];
  lockedDatesByPanel?: Partial<Record<PanelLockKey, string[]>>;
  pendingDirtyKeys?: string[];
  canAutoSyncCloud?: boolean;
  cloudStatusMessage?: string;
  activePlanningDay?: number;
  onActiveDayChange?: (dayNum: number) => void;
  onNavigateToTab?: (tabId: string) => void;
  onApplyDashboardSchedule?: (
    dates: string[],
    opts?: {
      durationType?: MasterMenuDurationType;
      calendarMonth?: string;
      workDaysPerWeek?: 5 | 6 | 7;
      targetDateIso?: string;
      showToast?: boolean;
    }
  ) => void;
  todayIso?: string;
  saveSync?: WorkspaceSaveSyncProps;
}

const formatShortIndoDate = (dateIso: string, fallbackIdx: number): string => {
  if (!isIsoDateString(dateIso)) return `Hari ${fallbackIdx + 1}`;
  const parts = dateIso.split("-");
  const months = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  const mIdx = Math.max(0, Math.min(11, Number(parts[1]) - 1));
  return `${parts[2]} ${months[mIdx]}`;
};

const getMonthBounds = (ym: string): { start: string; end: string } => {
  const m = /^(\d{4})-(\d{2})$/.exec((ym || "").trim());
  if (!m) {
    const today = getTodayLocalIso();
    return getMonthBounds(today.slice(0, 7));
  }
  const y = Number(m[1]);
  const monIdx = Number(m[2]) - 1;
  const lastDay = new Date(y, monIdx + 1, 0).getDate();
  return {
    start: `${m[1]}-${m[2]}-01`,
    end: `${m[1]}-${m[2]}-${String(lastDay).padStart(2, "0")}`,
  };
};

const shiftYearMonth = (ym: string, delta: number): string => {
  const m = /^(\d{4})-(\d{2})$/.exec((ym || "").trim());
  const base = m ? new Date(Number(m[1]), Number(m[2]) - 1, 1) : new Date();
  base.setMonth(base.getMonth() + delta);
  return `${base.getFullYear()}-${String(base.getMonth() + 1).padStart(2, "0")}`;
};

export default function DashboardOutputs({
  foodCostDays,
  foodCostByDate,
  tkpiList,
  masterMenu,
  harianPM,
  harianPmByDate,
  profile,
  notaData,
  ikssData,
  sopData,
  foodCostExtras,
  dateSyncMap,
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
  bumbuPct = 10,
  pmSettings,
  setPmSettings,
  lockedDateKeys = [],
  lockedMenuDateKeys = [],
  lockedDatesByPanel,
  pendingDirtyKeys = [],
  canAutoSyncCloud = false,
  cloudStatusMessage = "Tersimpan Lokal",
  activePlanningDay,
  onActiveDayChange,
  onNavigateToTab,
  onApplyDashboardSchedule,
  todayIso,
  saveSync,
}: DashboardOutputsProps) {
  const [targetBudgetPorsiBesar, setTargetBudgetPorsiBesar] = useState<number>(pmSettings?.porsiBesarHarga ?? 10000);
  const [targetBudgetPorsiKecil, setTargetBudgetPorsiKecil] = useState<number>(pmSettings?.porsiKecilHarga ?? 8000);

  useEffect(() => {
    if (pmSettings?.porsiBesarHarga !== undefined && pmSettings.porsiBesarHarga !== targetBudgetPorsiBesar) {
      setTargetBudgetPorsiBesar(pmSettings.porsiBesarHarga);
    }
    if (pmSettings?.porsiKecilHarga !== undefined && pmSettings.porsiKecilHarga !== targetBudgetPorsiKecil) {
      setTargetBudgetPorsiKecil(pmSettings.porsiKecilHarga);
    }
  }, [pmSettings?.porsiBesarHarga, pmSettings?.porsiKecilHarga]);

  const activePeriodeDates = useMemo(
    () =>
      profile?.periodeDates && profile.periodeDates.length > 0
        ? profile.periodeDates
        : masterMenu?.scheduleConfig?.periodeDates || [],
    [profile?.periodeDates, masterMenu?.scheduleConfig?.periodeDates]
  );

  const activeIsoDates = useMemo(
    () => activePeriodeDates.filter((d) => isIsoDateString(d)),
    [activePeriodeDates]
  );

  const fallbackTodayIso =
    todayIso && isIsoDateString(todayIso) ? todayIso : getTodayLocalIso();

  const defaultScheduleMonth = useMemo(() => {
    const cfgMonth = masterMenu?.scheduleConfig?.calendarMonth;
    if (cfgMonth && /^\d{4}-\d{2}$/.test(cfgMonth)) return cfgMonth;
    if (activeIsoDates.length > 0) return activeIsoDates[0].slice(0, 7);
    return fallbackTodayIso.slice(0, 7);
  }, [masterMenu?.scheduleConfig?.calendarMonth, activeIsoDates, fallbackTodayIso]);

  // Dashboard & Output Date Scope: automatically defaults to 1 Full Month ("1_bulan"), freely customizable
  const [dashScopeMode, setDashScopeMode] = useState<DashboardScopeMode>("1_bulan");
  const [dashMonth, setDashMonth] = useState<string>(defaultScheduleMonth);
  const [dashWorkDays, setDashWorkDays] = useState<5 | 6 | 7>(
    masterMenu?.scheduleConfig?.workDaysPerWeek ?? 5
  );
  const [includeHolidays, setIncludeHolidays] = useState<boolean>(false);
  const [dashPresetStartDate, setDashPresetStartDate] = useState<string>(
    () => activeIsoDates[0] || `${defaultScheduleMonth}-01`
  );
  const [dashCustomStart, setDashCustomStart] = useState<string>(
    () => getMonthBounds(defaultScheduleMonth).start
  );
  const [dashCustomEnd, setDashCustomEnd] = useState<string>(
    () => getMonthBounds(defaultScheduleMonth).end
  );
  const [excludedDates, setExcludedDates] = useState<string[]>([]);
  const [showDatePickerGrid, setShowDatePickerGrid] = useState<boolean>(false);
  const userEditedScopeRef = useRef<boolean>(false);

  // Sync month/workdays automatically with workspace schedule until user explicitly customizes Dashboard scope
  useEffect(() => {
    if (userEditedScopeRef.current) return;
    setDashMonth(defaultScheduleMonth);
    const bounds = getMonthBounds(defaultScheduleMonth);
    setDashCustomStart(bounds.start);
    setDashCustomEnd(bounds.end);
    setDashPresetStartDate(activeIsoDates[0] || bounds.start);
    if (masterMenu?.scheduleConfig?.workDaysPerWeek) {
      setDashWorkDays(masterMenu.scheduleConfig.workDaysPerWeek);
    }
  }, [defaultScheduleMonth, activeIsoDates, masterMenu?.scheduleConfig?.workDaysPerWeek]);

  const scheduleHolidays = useMemo(
    () =>
      (masterMenu?.scheduleConfig?.holidayDates || [])
        .map((d) => (typeof d === "string" ? d.trim() : ""))
        .filter((d) => isIsoDateString(d)),
    [masterMenu?.scheduleConfig?.holidayDates]
  );

  const baseViewDates = useMemo<string[]>(() => {
    const holidayDatesToApply = includeHolidays ? [] : scheduleHolidays;

    if (dashScopeMode === "jadwal_global") {
      if (activeIsoDates.length > 0) return activeIsoDates;
      return generateScheduleDates({
        durationType: "1_bulan",
        startDate: `${dashMonth}-01`,
        calendarMonth: dashMonth,
        workDaysPerWeek: dashWorkDays,
        holidayDates: holidayDatesToApply,
      });
    }

    if (dashScopeMode === "1_bulan") {
      const ym = /^\d{4}-\d{2}$/.test(dashMonth) ? dashMonth : defaultScheduleMonth;
      return generateScheduleDates({
        durationType: "1_bulan",
        startDate: `${ym}-01`,
        calendarMonth: ym,
        workDaysPerWeek: dashWorkDays,
        holidayDates: holidayDatesToApply,
      });
    }

    if (
      dashScopeMode === "1_minggu" ||
      dashScopeMode === "2_minggu" ||
      dashScopeMode === "3_minggu" ||
      dashScopeMode === "4_minggu"
    ) {
      const start = isIsoDateString(dashPresetStartDate)
        ? dashPresetStartDate
        : activeIsoDates[0] || fallbackTodayIso;
      return generateScheduleDates({
        durationType: dashScopeMode,
        startDate: start,
        calendarMonth: start.slice(0, 7),
        workDaysPerWeek: dashWorkDays,
        holidayDates: holidayDatesToApply,
      });
    }

    // "kustom": user-selected start & end date range
    const startDt = parseLocalDate(dashCustomStart) || parseLocalDate(`${dashMonth}-01`) || new Date();
    const endDt = parseLocalDate(dashCustomEnd) || startDt;
    const minDt = startDt.getTime() <= endDt.getTime() ? startDt : endDt;
    const maxDt = startDt.getTime() <= endDt.getTime() ? endDt : startDt;
    const holidaySet = new Set(holidayDatesToApply);
    const out: string[] = [];
    const cursor = new Date(minDt.getFullYear(), minDt.getMonth(), minDt.getDate());
    let guard = 0;
    while (cursor.getTime() <= maxDt.getTime() && guard < 62) {
      const iso = toYyyyMmDd(cursor);
      if (isWorkDay(cursor, dashWorkDays) && !holidaySet.has(iso)) {
        out.push(iso);
      }
      cursor.setDate(cursor.getDate() + 1);
      guard++;
    }
    if (out.length === 0) {
      return [toYyyyMmDd(minDt)];
    }
    return out;
  }, [
    dashScopeMode,
    dashMonth,
    dashWorkDays,
    includeHolidays,
    scheduleHolidays,
    activeIsoDates,
    defaultScheduleMonth,
    dashPresetStartDate,
    fallbackTodayIso,
    dashCustomStart,
    dashCustomEnd,
  ]);

  const excludedSet = useMemo(() => new Set(excludedDates), [excludedDates]);
  const viewDates = useMemo(() => {
    const filtered = baseViewDates.filter((d) => !excludedSet.has(d));
    return filtered.length > 0 ? filtered : baseViewDates;
  }, [baseViewDates, excludedSet]);

  const [selectedDashboardDay, setSelectedDashboardDay] = useState<number>(() =>
    findCurrentPlanningDay(viewDates, fallbackTodayIso)
  );
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [syncAlert, setSyncAlert] = useState<string | null>(null);

  const totalDays = Math.max(viewDates.length, 1);
  const selectedDashboardDateStr = viewDates[selectedDashboardDay - 1] || "";

  const isDateKeyLocked = (keys: string[] | undefined, dateIso: string): boolean => {
    if (!Array.isArray(keys) || keys.length === 0 || !dateIso) return false;
    if (keys.includes(dateIso)) return true;
    const activeIdx = activePeriodeDates.indexOf(dateIso);
    if (activeIdx >= 0 && keys.includes(`day_${activeIdx + 1}`)) return true;
    return false;
  };

  const isActiveDayFoodCostLocked = isDateKeyLocked(lockedDateKeys, selectedDashboardDateStr);
  const isActiveDayMenuLocked = isDateKeyLocked(lockedMenuDateKeys, selectedDashboardDateStr);
  const isActiveDashDayLocked = isActiveDayFoodCostLocked || isActiveDayMenuLocked;

  const handleUpdateBudgetBesar = (val: number) => {
    if (isActiveDashDayLocked) {
      setSyncAlert(
        `Tanggal ${formatIndonesianDate(selectedDashboardDateStr) || `Hari Ke-${selectedDashboardDay}`} sedang terkunci — pengaturan anggaran & kategori dilindungi dari perubahan.`
      );
      return;
    }
    const clean = Math.max(0, Number(val) || 0);
    setTargetBudgetPorsiBesar(clean);
    if (setPmSettings && pmSettings) {
      setPmSettings({ ...pmSettings, porsiBesarHarga: clean });
    }
  };

  const handleUpdateBudgetKecil = (val: number) => {
    if (isActiveDashDayLocked) {
      setSyncAlert(
        `Tanggal ${formatIndonesianDate(selectedDashboardDateStr) || `Hari Ke-${selectedDashboardDay}`} sedang terkunci — pengaturan anggaran & kategori dilindungi dari perubahan.`
      );
      return;
    }
    const clean = Math.max(0, Number(val) || 0);
    setTargetBudgetPorsiKecil(clean);
    if (setPmSettings && pmSettings) {
      setPmSettings({ ...pmSettings, porsiKecilHarga: clean });
    }
  };

  // Auto-sync function
  const handleAutoSync = () => {
    setIsSyncing(true);
    setTimeout(() => {
      setIsSyncing(false);
      setSyncAlert(
        isActiveDashDayLocked
          ? `Tampilan Dashboard disinkronkan. Data, anggaran & kategori ${formatIndonesianDate(selectedDashboardDateStr)} tetap terlindungi (terkunci).`
          : `Sinkronisasi Berhasil! Seluruh kalkulasi Dashboard & Output (${totalDays} hari) telah disinkronkan secara otomatis.`
      );
      setTimeout(() => setSyncAlert(null), 5000);
    }, 500);
  };

  // Helper: Resolve HariPM record by exact ISO date (with active slot fallback)
  const resolveHariPmForDate = (dateIso: string): HariPM | undefined => {
    if (!dateIso) return undefined;
    const activeIdx = activePeriodeDates.indexOf(dateIso);
    const activeDayNum = activeIdx >= 0 ? activeIdx + 1 : -1;
    const activeRec =
      activeDayNum > 0
        ? harianPM.find(
            (h) =>
              h.hariKe === activeDayNum &&
              (!isIsoDateString(h.tanggal) || h.tanggal.trim() === dateIso)
          )
        : undefined;
    const explicitRec = harianPM.find(
      (h) => isIsoDateString(h.tanggal) && h.tanggal.trim() === dateIso
    );
    const poolRec = harianPmByDate?.[dateIso];

    if (activeRec && isHariPmPopulated(activeRec)) return activeRec;
    if (explicitRec && isHariPmPopulated(explicitRec)) return explicitRec;
    if (poolRec && isHariPmPopulated(poolRec)) return poolRec;
    return activeRec || explicitRec || poolRec;
  };

  // Helper: Resolve FoodCostDay[] by exact ISO date (with active slot fallback)
  const resolveFoodCostListForDate = (dateIso: string): FoodCostDay[] => {
    if (!dateIso) return [];
    const activeIdx = activePeriodeDates.indexOf(dateIso);
    const activeDayNum = activeIdx >= 0 ? activeIdx + 1 : -1;

    const fromActive = foodCostDays.filter((fc) => {
      if (isIsoDateString(fc.tanggal)) return fc.tanggal.trim() === dateIso;
      return activeDayNum > 0 && fc.hariKe === activeDayNum;
    });
    const fromPool = foodCostByDate?.[dateIso] || [];

    if (fromActive.some(isFoodCostDayPopulated)) return fromActive;
    if (fromPool.some(isFoodCostDayPopulated)) return fromPool;
    return fromActive.length > 0 ? fromActive : fromPool;
  };

  // Selected dashboard day counts (date-driven!)
  const selectedHariPmRecord = useMemo(
    () => resolveHariPmForDate(selectedDashboardDateStr),
    [selectedDashboardDateStr, harianPM, harianPmByDate, activePeriodeDates]
  );

  const currentDayCounts = useMemo(
    () =>
      getCountsForDay(
        selectedHariPmRecord ? [{ ...selectedHariPmRecord, hariKe: 1 }] : [],
        1
      ),
    [selectedHariPmRecord]
  );

  const pmKecilSekolah = currentDayCounts.pmKecilSekolah;
  const pmBesarSekolah = currentDayCounts.pmBesarSekolah;
  const totalSekolahSiswa = pmKecilSekolah + pmBesarSekolah;

  const totalBalita = currentDayCounts.totalBalita;
  const totalBumil = currentDayCounts.totalBumil;
  const totalBusui = currentDayCounts.totalBusui;
  const total3BPM = totalBalita + totalBumil + totalBusui;

  const totalSekolahAlergi = currentDayCounts.totalSekolahAlergi;
  const total3BAlergi = currentDayCounts.total3BAlergi;
  const totalAlergiCombined = currentDayCounts.totalAlergiCombined;

  const totalMPAsi = currentDayCounts.totalMPAsi;
  const grandTotalPMAll = totalSekolahSiswa + total3BPM;

  const pmKecil3B = totalBalita;
  const pmBesar3B = totalBumil + totalBusui;

  const formattedDashboardDate = selectedDashboardDateStr
    ? formatIndonesianDate(selectedDashboardDateStr)
    : `Hari Kerja Ke-${selectedDashboardDay}`;

  const periodRangeLabel = useMemo(() => {
    const validDates = viewDates.filter((d): d is string => Boolean(d && d.trim()));
    if (validDates.length >= 2) {
      return `${formatIndonesianDate(validDates[0])} s/d ${formatIndonesianDate(validDates[validDates.length - 1])}`;
    }
    if (validDates.length === 1) {
      return formatIndonesianDate(validDates[0]);
    }
    return `Siklus ${totalDays} Hari Kerja`;
  }, [viewDates, totalDays]);

  const dailyBreakdown = useMemo(
    () =>
      computeSasaranBreakdown(
        selectedHariPmRecord?.sasaran || [],
        targetBudgetPorsiKecil,
        targetBudgetPorsiBesar
      ),
    [selectedHariPmRecord, targetBudgetPorsiKecil, targetBudgetPorsiBesar]
  );

  const periodSummary = useMemo<PMPeriodBreakdown>(() => {
    const acc: PMPeriodBreakdown = {
      nonSampelBesar: 0,
      nonSampelKecil: 0,
      nonSampelAlergiBesar: 0,
      nonSampelAlergiKecil: 0,
      sampelBesar: 0,
      sampelKecil: 0,
      totalSampel: 0,
      totalPorsiBesar: 0,
      totalPorsiKecil: 0,
      totalAlergiBesar: 0,
      totalAlergiKecil: 0,
      totalAlergi: 0,
      totalPM: 0,
      rabNonSampelBesar: 0,
      rabNonSampelKecil: 0,
      rabNonSampelAlergiBesar: 0,
      rabNonSampelAlergiKecil: 0,
      rabSampelBesar: 0,
      rabSampelKecil: 0,
      rabSampel: 0,
      rabPorsiBesar: 0,
      rabPorsiKecil: 0,
      rabAlergiBesar: 0,
      rabAlergiKecil: 0,
      totalRAB: 0,
      totalDays,
      filledDaysCount: 0,
    };

    viewDates.forEach((dateIso) => {
      const rec = resolveHariPmForDate(dateIso);
      const d = computeSasaranBreakdown(
        rec?.sasaran || [],
        targetBudgetPorsiKecil,
        targetBudgetPorsiBesar
      );
      if (d.totalPM > 0) acc.filledDaysCount += 1;
      acc.nonSampelBesar += d.nonSampelBesar;
      acc.nonSampelKecil += d.nonSampelKecil;
      acc.nonSampelAlergiBesar += d.nonSampelAlergiBesar;
      acc.nonSampelAlergiKecil += d.nonSampelAlergiKecil;
      acc.sampelBesar += d.sampelBesar;
      acc.sampelKecil += d.sampelKecil;
      acc.totalSampel += d.totalSampel;
      acc.totalPorsiBesar += d.totalPorsiBesar;
      acc.totalPorsiKecil += d.totalPorsiKecil;
      acc.totalAlergiBesar += d.totalAlergiBesar;
      acc.totalAlergiKecil += d.totalAlergiKecil;
      acc.totalAlergi += d.totalAlergi;
      acc.totalPM += d.totalPM;
      acc.rabNonSampelBesar += d.rabNonSampelBesar;
      acc.rabNonSampelKecil += d.rabNonSampelKecil;
      acc.rabNonSampelAlergiBesar += d.rabNonSampelAlergiBesar;
      acc.rabNonSampelAlergiKecil += d.rabNonSampelAlergiKecil;
      acc.rabSampelBesar += d.rabSampelBesar;
      acc.rabSampelKecil += d.rabSampelKecil;
      acc.rabSampel += d.rabSampel;
      acc.rabPorsiBesar += d.rabPorsiBesar;
      acc.rabPorsiKecil += d.rabPorsiKecil;
      acc.rabAlergiBesar += d.rabAlergiBesar;
      acc.rabAlergiKecil += d.rabAlergiKecil;
      acc.totalRAB += d.totalRAB;
    });

    return acc;
  }, [
    viewDates,
    totalDays,
    harianPM,
    harianPmByDate,
    activePeriodeDates,
    targetBudgetPorsiKecil,
    targetBudgetPorsiBesar,
  ]);

  const formatIDRCompact = (num: number) => `Rp ${Math.round(num).toLocaleString("id-ID")}`;

  const selectedDashboardDayRef = useRef<number>(selectedDashboardDay);
  selectedDashboardDayRef.current = selectedDashboardDay;
  const viewDatesSig = viewDates.join(",");
  const prevDashViewDatesRef = useRef<string[]>(viewDates);
  const prevDashSigRef = useRef<string>(viewDatesSig);
  const prevDashTodayRef = useRef<string>(fallbackTodayIso);
  useEffect(() => {
    if (viewDates.length === 0) return;
    const sigChanged = prevDashSigRef.current !== viewDatesSig;
    const todayChanged = prevDashTodayRef.current !== fallbackTodayIso;
    if (!sigChanged && !todayChanged) return;
    const currentIso =
      prevDashViewDatesRef.current[selectedDashboardDayRef.current - 1] ||
      viewDates[selectedDashboardDayRef.current - 1] ||
      "";
    prevDashViewDatesRef.current = viewDates;
    prevDashSigRef.current = viewDatesSig;
    prevDashTodayRef.current = fallbackTodayIso;
    if (currentIso && viewDates.includes(currentIso)) {
      const mappedDay = viewDates.indexOf(currentIso) + 1;
      if (mappedDay !== selectedDashboardDayRef.current) {
        setSelectedDashboardDay(mappedDay);
      }
      return;
    }
    setSelectedDashboardDay(findCurrentPlanningDay(viewDates, fallbackTodayIso));
  }, [viewDatesSig, fallbackTodayIso]);

  useEffect(() => {
    if (
      typeof activePlanningDay === "number" &&
      activePlanningDay >= 1 &&
      activePlanningDay <= activePeriodeDates.length
    ) {
      const activeDateIso = activePeriodeDates[activePlanningDay - 1];
      const matchIdx = activeDateIso ? viewDates.indexOf(activeDateIso) : -1;
      if (matchIdx >= 0 && matchIdx + 1 !== selectedDashboardDay) {
        setSelectedDashboardDay(matchIdx + 1);
      }
    }
  }, [activePlanningDay, activePeriodeDates, viewDates]);

  useEffect(() => {
    if (selectedDashboardDay > totalDays) {
      setSelectedDashboardDay(totalDays);
    } else if (selectedDashboardDay < 1) {
      setSelectedDashboardDay(1);
    }
  }, [totalDays, selectedDashboardDay]);

  const handleSelectViewDay = (viewDayNum: number) => {
    setSelectedDashboardDay(viewDayNum);
    const dateIso = viewDates[viewDayNum - 1];
    if (dateIso) {
      const activeIdx = activePeriodeDates.indexOf(dateIso);
      if (activeIdx >= 0) {
        onActiveDayChange?.(activeIdx + 1);
      }
    }
  };

  const navigateToDateAndTab = (dateIso: string, tabId: string) => {
    const activeIdx = activePeriodeDates.indexOf(dateIso);
    if (activeIdx >= 0) {
      onActiveDayChange?.(activeIdx + 1);
      onNavigateToTab?.(tabId);
      return;
    }
    if (onApplyDashboardSchedule && viewDates.length > 0) {
      onApplyDashboardSchedule(viewDates, {
        durationType:
          dashScopeMode === "1_bulan" ||
          dashScopeMode === "1_minggu" ||
          dashScopeMode === "2_minggu" ||
          dashScopeMode === "3_minggu" ||
          dashScopeMode === "4_minggu"
            ? dashScopeMode
            : viewDates.length > 21
            ? "1_bulan"
            : undefined,
        calendarMonth: (dateIso || dashMonth).slice(0, 7),
        workDaysPerWeek: dashWorkDays,
        targetDateIso: dateIso,
        showToast: true,
      });
    }
    onNavigateToTab?.(tabId);
  };

  const lockedDashCount = useMemo(() => {
    return viewDates.filter(
      (dateIso) =>
        isDateKeyLocked(lockedDateKeys, dateIso) ||
        isDateKeyLocked(lockedMenuDateKeys, dateIso)
    ).length;
  }, [lockedDateKeys, lockedMenuDateKeys, viewDates, activePeriodeDates]);

  const pendingDirtySet = useMemo(() => new Set(pendingDirtyKeys), [pendingDirtyKeys]);
  const activePeriodeDatesSig = activePeriodeDates.join(",");
  const normalizedMasterMenu = useMemo(
    () => ensureMasterMenuPlans(masterMenu, activePeriodeDates),
    [masterMenu, activePeriodeDatesSig]
  );

  // Per-Date Multi-Panel Worksheet Monitoring Engine (7 Panel + 7 Sub-Form SOP)
  const dayMonitoringList = useMemo(() => {
    const hasProfileNama = Boolean(profile?.namaLembaga?.trim());
    const hasProfileAlamat = Boolean(profile?.alamat?.trim());
    const hasProfileKepala = Boolean(profile?.namaKepala?.trim());
    const hasProfileAhliGizi = Boolean(profile?.namaAhliGizi?.trim());
    const hasScheduleDates = activePeriodeDates.some((d) => isIsoDateString(d));
    const profileChecks = [hasProfileNama, hasProfileAlamat, hasProfileKepala, hasProfileAhliGizi, hasScheduleDates];
    const profileRawPct = Math.round((profileChecks.filter(Boolean).length / profileChecks.length) * 100);
    const profileDirty = pendingDirtySet.has("profile");
    const profilePct = profileDirty ? Math.min(95, profileRawPct) : profileRawPct;
    const profileMissing: string[] = [];
    if (!hasProfileNama) profileMissing.push("Nama SPPG");
    if (!hasProfileAlamat) profileMissing.push("Alamat");
    if (!hasProfileKepala) profileMissing.push("Kepala SPPG");
    if (!hasProfileAhliGizi) profileMissing.push("Ahli Gizi");
    if (!hasScheduleDates) profileMissing.push("Tanggal Siklus");

    const pmDirty = pendingDirtySet.has("harianPM") || pendingDirtySet.has("harianPmByDate") || pendingDirtySet.has("pmSettings");
    const menuDirty = pendingDirtySet.has("menu");
    const fcDirty =
      pendingDirtySet.has("foodCost") ||
      pendingDirtySet.has("foodCostByDate") ||
      pendingDirtySet.has("foodCostExtras") ||
      pendingDirtySet.has("bumbuPct");
    const notaDirty = pendingDirtySet.has("notaData") || fcDirty;
    const ikssDirty = pendingDirtySet.has("ikssData");
    const sopDirty = pendingDirtySet.has("sopData");

    const dailyPostsMap = ikssData?.dailyPosts || {};
    const ikssPhotosMap = ikssData?.photos || {};
    const ikssOverridesMap = ikssData?.dayOverrides || {};

    return viewDates.map((rawDate, idx) => {
      const dayNum = idx + 1;
      const dateIso = isIsoDateString(rawDate) ? rawDate : "";
      const activeIdx = dateIso ? activePeriodeDates.indexOf(dateIso) : -1;
      const activeDayNum = activeIdx >= 0 ? activeIdx + 1 : -1;
      const dateKey = dateIso || `day_${dayNum}`;
      const formattedDate = dateIso ? formatIndonesianDate(dateIso) : `Hari Kerja Ke-${dayNum}`;
      const shortDateLabel = formatShortIndoDate(dateIso, idx);

      // 1. Profil SPPG & Jadwal
      const panelSppg = {
        id: "sppg" as const,
        tabId: "sppg",
        label: "Profil SPPG & Jadwal",
        pct: profilePct,
        isSaved: !profileDirty,
        isCompleteAndSaved: profilePct === 100 && !profileDirty,
        isLocked: Boolean(profile?.isLocked || profile?.panelLocks?.schedule),
        detail:
          profilePct === 100 && !profileDirty
            ? `Identitas ${profile?.namaLembaga || "SPPG"} & ${activePeriodeDates.length} tgl jadwal tersimpan`
            : profileDirty
            ? "Perubahan profil sedang disimpan otomatis..."
            : `Belum diisi: ${profileMissing.join(", ")}`,
        missingAction: profilePct === 100 && !profileDirty ? "" : "Lengkapi Profil SPPG",
      };

      // 2. Penerima Manfaat
      const dayPmEntry = resolveHariPmForDate(dateIso);
      const pmCounts = getCountsForDay(dayPmEntry ? [{ ...dayPmEntry, hariKe: 1 }] : [], 1);
      const pmTotal =
        pmCounts.pmKecilSekolah +
        pmCounts.pmBesarSekolah +
        pmCounts.totalBalita +
        pmCounts.totalBumil +
        pmCounts.totalBusui +
        pmCounts.totalMPAsi;
      const pmHasUraian = Array.isArray(dayPmEntry?.uraian) && dayPmEntry!.uraian.length > 0;
      const pmRawPct = pmTotal > 0 ? (pmHasUraian || pmTotal > 0 ? 100 : 80) : 0;
      const pmPct = pmDirty ? Math.min(95, pmRawPct) : pmRawPct;
      const pmLocked = isDateKeyLocked(lockedDatesByPanel?.penerima, dateIso);
      const panelPm = {
        id: "penerima" as const,
        tabId: "penerima",
        label: "Penerima Manfaat",
        pct: pmPct,
        isSaved: !pmDirty,
        isCompleteAndSaved: pmPct === 100 && !pmDirty,
        isLocked: pmLocked,
        detail:
          pmPct === 100 && !pmDirty
            ? `${pmTotal.toLocaleString("id-ID")} PM tercatat otomatis untuk tanggal ini`
            : pmDirty
            ? "Menyimpan perubahan jumlah PM..."
            : `Jumlah penerima manfaat tanggal ${shortDateLabel} masih 0`,
        missingAction: pmPct === 100 && !pmDirty ? "" : "Isi Jumlah PM",
      };

      // 3. Master Menu
      const plans = normalizedMasterMenu.plans || [];
      let filledPlanCount = 0;
      let sampleMenuName = "";
      plans.forEach((plan) => {
        const item =
          (dateIso && plan.daysByDate?.[dateIso]) ||
          (activeIdx >= 0 ? plan.days?.[activeIdx] : undefined);
        const composed = item ? composeMenuName(item).trim() : "";
        const hasCoreDish = Boolean(
          item &&
            (composed ||
              item.karbohidrat?.trim() ||
              item.laukHewani?.trim() ||
              item.laukNabati?.trim() ||
              item.sayur?.trim())
        );
        if (hasCoreDish) {
          filledPlanCount += 1;
          if (!sampleMenuName) sampleMenuName = composed || item?.namaMenu || "Menu Terisi";
        }
      });
      const totalPlans = Math.max(plans.length, 1);
      const menuRawPct =
        filledPlanCount === 0
          ? 0
          : filledPlanCount >= totalPlans
          ? 100
          : Math.max(40, Math.round((filledPlanCount / totalPlans) * 100));
      const menuPct = menuDirty ? Math.min(95, menuRawPct) : menuRawPct;
      const menuLocked = isDateKeyLocked(lockedMenuDateKeys, dateIso);
      const panelMenu = {
        id: "menu" as const,
        tabId: "menu",
        label: "Master Menu",
        pct: menuPct,
        isSaved: !menuDirty,
        isCompleteAndSaved: menuPct === 100 && !menuDirty,
        isLocked: menuLocked,
        detail:
          menuPct === 100 && !menuDirty
            ? `${filledPlanCount}/${totalPlans} kategori menu terisi (${sampleMenuName})`
            : menuDirty
            ? "Menyimpan rancangan menu..."
            : filledPlanCount > 0
            ? `Baru ${filledPlanCount}/${totalPlans} kategori menu diisi untuk ${shortDateLabel}`
            : `Menu harian ${shortDateLabel} belum diisi`,
        missingAction: menuPct === 100 && !menuDirty ? "" : "Lengkapi Master Menu",
      };

      // 4. Nilai Gizi & Food Cost
      // URT bersifat opsional & tidak memengaruhi persentase progres.
      // Jika perencanaan memakai bumbu != 0% (bukan mode all_ingredients / bukan 0%), bahan tanpa harga satuan (mis. bumbu) tetap dihitung 100% selama ada bahan yang sudah diberi harga satuan.
      const fcListForDay = resolveFoodCostListForDate(dateIso);
      let fcItemCount = 0;
      let fcPricedItemCount = 0;
      fcListForDay.forEach((fc) => {
        const allItems = [
          ...(fc.porsiBesarBahan || []),
          ...(fc.porsiKecilBahan || []),
          ...(fc.categoryEntries || []).flatMap((ce) => ce.bahanList || []),
        ];
        fcItemCount += allItems.length;
        fcPricedItemCount += allItems.filter((b) => Number(b.hargaSatuan) > 0).length;
      });
      const dayBumbuPct =
        fcListForDay.find((fc) => typeof fc.bumbuPct === "number")?.bumbuPct ??
        (typeof bumbuPct === "number" ? bumbuPct : 10);
      const isZeroBumbuPlanning =
        foodCostExtras?.planningMode === "all_ingredients" || dayBumbuPct === 0;
      const fcRawPct =
        fcItemCount === 0
          ? 0
          : fcPricedItemCount === fcItemCount
          ? 100
          : !isZeroBumbuPlanning && fcPricedItemCount > 0
          ? 100
          : Math.max(50, Math.round((fcPricedItemCount / fcItemCount) * 100));
      const fcPct = fcDirty ? Math.min(95, fcRawPct) : fcRawPct;
      const fcLocked = isDateKeyLocked(lockedDateKeys, dateIso);
      const panelFoodCost = {
        id: "foodcost" as const,
        tabId: "foodcost",
        label: "Nilai Gizi & Food Cost",
        pct: fcPct,
        isSaved: !fcDirty,
        isCompleteAndSaved: fcPct === 100 && !fcDirty,
        isLocked: fcLocked,
        detail:
          fcPct === 100 && !fcDirty
            ? fcPricedItemCount === fcItemCount
              ? `${fcItemCount} bahan & harga satuan lengkap tersimpan`
              : `${fcPricedItemCount}/${fcItemCount} bahan berharga · Bumbu ${dayBumbuPct}% (Lengkap tersimpan)`
            : fcDirty
            ? "Menyimpan rincian bahan & food cost..."
            : fcItemCount > 0
            ? isZeroBumbuPlanning
              ? `${fcPricedItemCount}/${fcItemCount} bahan sudah diberi harga satuan (Mode Bumbu 0%)`
              : `${fcPricedItemCount}/${fcItemCount} bahan sudah diberi harga satuan`
            : `Belum ada input bahan Food Cost untuk ${shortDateLabel}`,
        missingAction: fcPct === 100 && !fcDirty ? "" : "Lengkapi Food Cost",
      };

      // 5. PO Bahan / Nota Pesanan
      const savedNotaEntries = Object.entries(notaData?.savedItemsByKey || {});
      const matchingNotaRows = savedNotaEntries
        .filter(([k, rows]) => {
          if (!Array.isArray(rows) || rows.length === 0) return false;
          if (dateIso && k.includes(dateIso)) return true;
          return activeDayNum > 0 && k.includes(`day_${activeDayNum}`);
        })
        .reduce((acc, [, rows]) => acc + rows.length, 0);
      const notaHasAnySheetConfirmed = Boolean(notaData?.updatedAtMs) && fcItemCount > 0;
      const notaLocked = isDateKeyLocked(lockedDatesByPanel?.notalogistik, dateIso);
      let notaRawPct = 0;
      if (matchingNotaRows > 0 || notaLocked) {
        notaRawPct = fcItemCount > 0 || matchingNotaRows > 0 ? 100 : 0;
      } else if (fcItemCount > 0 && notaHasAnySheetConfirmed) {
        notaRawPct = fcPricedItemCount > 0 ? 100 : 80;
      } else if (fcItemCount > 0) {
        notaRawPct = 65;
      }
      const notaPct = notaDirty ? Math.min(95, notaRawPct) : notaRawPct;
      const panelNota = {
        id: "notalogistik" as const,
        tabId: "notalogistik",
        label: "PO Bahan / Nota Pesanan",
        pct: notaPct,
        isSaved: !notaDirty,
        isCompleteAndSaved: notaPct === 100 && !notaDirty,
        isLocked: notaLocked,
        detail:
          notaPct === 100 && !notaDirty
            ? matchingNotaRows > 0
              ? `${matchingNotaRows} item PO logistik tersimpan untuk ${shortDateLabel}`
              : `PO bahan siap dari ${fcItemCount} item Food Cost`
            : notaDirty
            ? "Menyimpan daftar PO logistik..."
            : fcItemCount > 0
            ? "Bahan tersedia — buka Nota Pesanan untuk konfirmasi & simpan PO tanggal ini"
            : "Menunggu isian bahan dari Food Cost",
        missingAction: notaPct === 100 && !notaDirty ? "" : "Buka & Simpan PO",
      };

      // 6. Menu IKSS & Foto Menu
      const hasIkssOverride = Object.entries(ikssOverridesMap).some(
        ([k, v]) =>
          ((dateIso && (k.includes(dateIso) || v?.dateStr === dateIso || v?.tanggal === dateIso)) ||
            (activeDayNum > 0 && (k.endsWith(`__day_${activeDayNum}`) || k === `day_${activeDayNum}`))) &&
          Boolean(v?.namaMenu?.trim() || Number(v?.energi) > 0)
      );
      const hasIkssPhotoOrPost =
        Object.entries(dailyPostsMap).some(([k, v]) => {
          const matchesDay =
            (dateIso && (k.includes(dateIso) || v?.dateStr === dateIso)) ||
            (activeDayNum > 0 && (k.endsWith(`__day_${activeDayNum}`) || k === `day_${activeDayNum}`));
          return matchesDay && Boolean(v?.posted);
        }) ||
        Object.entries(ikssPhotosMap).some(
          ([k, val]) =>
            Boolean(val) &&
            ((dateIso && k.includes(dateIso)) ||
              (activeDayNum > 0 && (k.endsWith(`__day_${activeDayNum}`) || k === `day_${activeDayNum}`)))
        );
      const ikssNutritionReady = fcItemCount > 0 || hasIkssOverride || filledPlanCount > 0;
      let ikssRawPct = 0;
      if (ikssNutritionReady && hasIkssPhotoOrPost) ikssRawPct = 100;
      else if (ikssNutritionReady) ikssRawPct = 60;
      else if (hasIkssPhotoOrPost) ikssRawPct = 50;
      const ikssPct = ikssDirty ? Math.min(95, ikssRawPct) : ikssRawPct;
      const ikssLocked = isDateKeyLocked(lockedDatesByPanel?.ikss, dateIso);
      const panelIkss = {
        id: "ikss" as const,
        tabId: "ikss",
        label: "Menu IKSS & Foto Menu",
        pct: ikssPct,
        isSaved: !ikssDirty,
        isCompleteAndSaved: ikssPct === 100 && !ikssDirty,
        isLocked: ikssLocked,
        detail:
          ikssPct === 100 && !ikssDirty
            ? `Tabel Gizi IKSS & posting foto menu tanggal ${shortDateLabel} tersimpan`
            : ikssDirty
            ? "Menyimpan data & foto IKSS..."
            : ikssNutritionReady
            ? `Tabel gizi siap — foto/posting menu tanggal ${shortDateLabel} belum diunggah`
            : `Menu & foto IKSS tanggal ${shortDateLabel} belum lengkap`,
        missingAction: ikssPct === 100 && !ikssDirty ? "" : "Lengkapi Menu IKSS",
      };

      // 7. Form SOP (7 Formulir Harian per Tanggal — mendukung key scoped `${planId}__${dateIso}`, TTD & paraf petugas, serta status Simpan & Kunci Tanggal di Setup Database)
      const collectSopRecordsForDate = <T,>(
        map: Record<string, T> | undefined,
        iso: string
      ): T[] => {
        if (!map || !iso) return [];
        const out: T[] = [];
        Object.entries(map).forEach(([k, val]) => {
          if (val && (k === iso || k.endsWith(`__${iso}`))) {
            out.push(val);
          }
        });
        return out;
      };

      const orgRecs = collectSopRecordsForDate(sopData?.organoleptikByDate, dateIso);
      const pemRecs = collectSopRecordsForDate(sopData?.pemorsianByDate, dateIso);
      const samRecs = collectSopRecordsForDate(sopData?.sampelByDate, dateIso);
      const penRecs = collectSopRecordsForDate(sopData?.penyimpananByDate, dateIso);
      const suhuMasakRecs = collectSopRecordsForDate(sopData?.suhuMasakByDate, dateIso);
      const pendinginanRecs = collectSopRecordsForDate(sopData?.pendinginanByDate, dateIso);
      const suhuOmprengRecs = collectSopRecordsForDate(sopData?.suhuOmprengByDate, dateIso);

      const sopLocked = isDateKeyLocked(lockedDatesByPanel?.sop, dateIso);
      const dateSyncEntry = dateIso ? dateSyncMap?.[dateIso] : undefined;
      const isDateSyncedInDb = Boolean(
        dateSyncEntry &&
          ((dateSyncEntry.lastPrimarySavedMs || 0) > 0 ||
            (dateSyncEntry.lastBackupSavedMs || 0) > 0) &&
          !(
            dateSyncEntry.lastModifiedMs &&
            dateSyncEntry.lastModifiedMs >
              Math.max(
                dateSyncEntry.lastPrimarySavedMs || 0,
                dateSyncEntry.lastBackupSavedMs || 0
              )
          )
      );

      const ttdCfg = profile?.ttdConfig;
      const showTtd = sopData?.showDigitalTtd ?? true;
      const hasDigitalParaf = Boolean(
        showTtd &&
          (ttdCfg?.ttdImageAhliGizi || ttdCfg?.ttdImageKepala || ttdCfg?.ttdImageChef)
      );
      const hasOfficerTtdReady = Boolean(
        (profile?.namaAhliGizi?.trim() || sopData?.organoleptikMeta?.namaPemeriksa?.trim()) &&
          (profile?.namaKepala?.trim() ||
            profile?.namaChef?.trim() ||
            hasDigitalParaf ||
            (sopData?.sampelTeams && sopData.sampelTeams.length > 0))
      );
      const sopHasBaseData = filledPlanCount > 0 || fcItemCount > 0;
      const hasAnySopRecordForDate =
        orgRecs.length > 0 ||
        pemRecs.length > 0 ||
        samRecs.length > 0 ||
        penRecs.length > 0 ||
        suhuMasakRecs.length > 0 ||
        pendinginanRecs.length > 0 ||
        suhuOmprengRecs.length > 0;

      // Bila tanggal Form SOP sudah dikunci ("Simpan & Kunci Tanggal") & tersimpan ke database dengan data dasar/TTD lengkap,
      // seluruh formulir yang tidak berstatus Blanko dianggap tuntas & terverifikasi.
      const sopAutoFinalized = Boolean(
        sopLocked &&
          !sopDirty &&
          (sopHasBaseData || hasAnySopRecordForDate || isDateSyncedInDb) &&
          (hasOfficerTtdReady || hasAnySopRecordForDate || isDateSyncedInDb)
      );

      const orgBlankoOnly =
        orgRecs.length > 0 && orgRecs.every((r) => Boolean(r?.blanko));
      const pemBlankoOnly =
        pemRecs.length > 0 && pemRecs.every((r) => Boolean(r?.blanko));
      const pendinginanBlankoOnly =
        pendinginanRecs.length > 0 && pendinginanRecs.every((r) => Boolean(r?.blanko));

      const orgRecordDone = orgRecs.some(
        (r) =>
          !r?.blanko &&
          (Boolean(r?.rows && r.rows.length > 0) ||
            Boolean(r?.kesimpulan?.trim()) ||
            Boolean(r?.namaPemeriksa?.trim()))
      );
      const pemRecordDone = pemRecs.some(
        (r) =>
          !r?.blanko &&
          (Boolean(r?.rows && r.rows.length > 0) || Boolean(r?.namaPemeriksa?.trim()))
      );
      const samRecordDone = samRecs.some(
        (r) =>
          Boolean(r?.namaMakanan?.trim()) ||
          Boolean(r?.namaPetugas?.trim()) ||
          Boolean(r?.parafChecked) ||
          Boolean(
            r?.extraKloter?.some(
              (ek) => ek?.parafChecked || ek?.namaMakanan?.trim() || ek?.namaPetugas?.trim()
            )
          )
      );
      const penRecordDone = penRecs.some(
        (r) =>
          Boolean(r?.kodeIdentitas?.trim()) ||
          Boolean(r?.namaPenanggungJawab?.trim()) ||
          Boolean(r?.kondisi)
      );
      const suhuMasakRecordDone = suhuMasakRecs.some(
        (r) => Boolean(r?.rows && r.rows.length > 0) || Boolean(r?.parafChecked)
      );
      const pendinginanRecordDone = pendinginanRecs.some(
        (r) =>
          !r?.blanko &&
          (Boolean(r?.rows && r.rows.length > 0) ||
            Boolean(r?.petugas?.trim()) ||
            Boolean(r?.verifikator?.trim()) ||
            Boolean(r?.juruMasakNama?.trim()) ||
            Boolean(r?.ahliGiziNama?.trim()) ||
            Boolean(r?.kepalaSppgNama?.trim()) ||
            Boolean(r?.rows?.some((row) => row?.parafChecked)))
      );
      const suhuOmprengRecordDone = suhuOmprengRecs.some(
        (r) => Boolean(r?.rows && r.rows.length > 0) || Boolean(r?.parafChecked)
      );

      const sopSubStatuses = [
        {
          id: "organoleptik",
          label: "Organoleptik",
          done: orgRecordDone || (sopAutoFinalized && !orgBlankoOnly),
        },
        {
          id: "pemorsian",
          label: "Pemorsian",
          done: pemRecordDone || (sopAutoFinalized && !pemBlankoOnly),
        },
        {
          id: "sampel",
          label: "Sampel",
          done: samRecordDone || sopAutoFinalized,
        },
        {
          id: "penyimpanan",
          label: "Penyimpanan",
          done: penRecordDone || sopAutoFinalized,
        },
        {
          id: "suhu_masak",
          label: "Suhu Masak",
          done: suhuMasakRecordDone || sopAutoFinalized,
        },
        {
          id: "pendinginan",
          label: "Pendinginan",
          done: pendinginanRecordDone || (sopAutoFinalized && !pendinginanBlankoOnly),
        },
        {
          id: "suhu_ompreng",
          label: "Suhu Ompreng",
          done: suhuOmprengRecordDone || sopAutoFinalized,
        },
      ];
      const sopDoneCount = sopSubStatuses.filter((s) => s.done).length;
      const sopRawPct = Math.round((sopDoneCount / sopSubStatuses.length) * 100);
      const sopPct = sopDirty ? Math.min(95, sopRawPct) : sopRawPct;
      const missingSopLabels = sopSubStatuses.filter((s) => !s.done).map((s) => s.label);
      const panelSop = {
        id: "sop" as const,
        tabId: "sop",
        label: "Form SOP (7 Formulir)",
        pct: sopPct,
        isSaved: !sopDirty,
        isCompleteAndSaved: sopPct === 100 && !sopDirty,
        isLocked: sopLocked,
        sopSubStatuses,
        detail:
          sopPct === 100 && !sopDirty
            ? sopLocked
              ? `Seluruh 7 formulir SOP + TTD/Paraf tanggal ${shortDateLabel} lengkap, terkunci & tersimpan`
              : `Seluruh 7 formulir SOP tanggal ${shortDateLabel} lengkap & tersimpan`
            : sopDirty
            ? "Menyimpan perubahan formulir SOP..."
            : `Terisi ${sopDoneCount}/7 form. Belum lengkap: ${missingSopLabels.slice(0, 4).join(", ")}${missingSopLabels.length > 4 ? ` (+${missingSopLabels.length - 4})` : ""}`,
        missingAction: sopPct === 100 && !sopDirty ? "" : "Lengkapi Form SOP",
      };

      const panels = [panelSppg, panelPm, panelMenu, panelFoodCost, panelNota, panelIkss, panelSop];
      const completedCount = panels.filter((p) => p.isCompleteAndSaved).length;
      const rawOverall = Math.round(panels.reduce((acc, p) => acc + p.pct, 0) / panels.length);
      const hasAnyDirty = panels.some((p) => !p.isSaved);
      const overallPct =
        completedCount === panels.length && !hasAnyDirty ? 100 : Math.min(99, rawOverall);

      return {
        dayNum,
        dateIso,
        dateKey,
        activeDayNum,
        formattedDate,
        shortDateLabel,
        panels,
        completedCount,
        totalPanels: panels.length,
        overallPct,
        allSaved: !hasAnyDirty,
        isAnyLocked: panels.some((p) => p.isLocked),
      };
    });
  }, [
    viewDates,
    activePeriodeDates,
    profile,
    harianPM,
    harianPmByDate,
    normalizedMasterMenu,
    foodCostDays,
    foodCostByDate,
    foodCostExtras?.planningMode,
    bumbuPct,
    notaData,
    ikssData,
    sopData,
    dateSyncMap,
    lockedDateKeys,
    lockedMenuDateKeys,
    lockedDatesByPanel,
    pendingDirtySet,
  ]);

  const activeDayMonitoring =
    dayMonitoringList[Math.max(0, Math.min(dayMonitoringList.length - 1, selectedDashboardDay - 1))] ||
    dayMonitoringList[0];

  const firstIncompletePanel = activeDayMonitoring?.panels.find((p) => !p.isCompleteAndSaved);

  const activeDayCategorySummary = useMemo(() => {
    const plans = masterMenu.plans || [];
    const seen = new Set<string>();
    const ids: string[] = [];
    const activeIdx = selectedDashboardDateStr ? activePeriodeDates.indexOf(selectedDashboardDateStr) : -1;
    plans.forEach((plan) => {
      const fromDateMap = selectedDashboardDateStr
        ? plan.sasaranIdsByDate?.[selectedDashboardDateStr]
        : undefined;
      const resolvedIds = Array.isArray(fromDateMap)
        ? fromDateMap
        : activeIdx >= 0
        ? getPlanSasaranIdsForDate(plan, activePeriodeDates, activeIdx + 1)
        : Array.isArray(plan.sasaranIds)
        ? plan.sasaranIds
        : [];
      resolvedIds.forEach((id) => {
        if (!seen.has(id)) {
          seen.add(id);
          ids.push(id);
        }
      });
    });
    return ids.length > 0 ? buildCategoryLabelFromIds(ids) : "";
  }, [masterMenu.plans, activePeriodeDates, selectedDashboardDateStr]);

  const getMenuNameForDate = (dateIso: string): string => {
    const activeIdx = dateIso ? activePeriodeDates.indexOf(dateIso) : -1;
    const activeDayNum = activeIdx >= 0 ? activeIdx + 1 : -1;
    const plans = normalizedMasterMenu.plans || [];
    const activePlan =
      plans.find((p) => p.id === normalizedMasterMenu.activePlanId) || plans[0];
    if (activePlan) {
      const fromDate = dateIso ? activePlan.daysByDate?.[dateIso] : undefined;
      const fromSlot = activeIdx >= 0 ? activePlan.days?.[activeIdx] : undefined;
      const composed = composeMenuName(fromDate || fromSlot);
      if (composed) return composed;
    }
    for (const plan of plans) {
      const fromDate = dateIso ? plan.daysByDate?.[dateIso] : undefined;
      const fromSlot = activeIdx >= 0 ? plan.days?.[activeIdx] : undefined;
      const nm = composeMenuName(fromDate || fromSlot);
      if (nm) return nm;
    }
    const fcList = resolveFoodCostListForDate(dateIso);
    const fromFc = fcList.find((d) => (d.namaMenu || "").trim())?.namaMenu;
    if (fromFc) return fromFc;
    if (plans.length === 0 && activeDayNum > 0) {
      return composeMenuName(masterMenu.usiaSekolah?.[activeIdx]);
    }
    return "";
  };

  const SEKOLAH_IDS_SET = new Set([
    "tk_paud_lb",
    "sd_kelas_1_3",
    "sd_kelas_4_6",
    "smp_mts_smplb",
    "sma_smk_ma",
    "pendidik",
    "tenaga_kependidikan",
    "sampel",
  ]);
  const THREEB_IDS_SET = new Set([
    "anak_balita",
    "anak_balita_13_59",
    "balita_6_11",
    "ibu_hamil",
    "ibu_menyusui",
  ]);

  const computeDashboardGroupResult = (
    dateIso: string,
    fcDay: Partial<FoodCostDay>,
    pmBesarFallback: number,
    pmKecilFallback: number,
    targetIdsSet: Set<string>
  ) => {
    const entries = fcDay.activeMode === "kategori" ? fcDay.categoryEntries : undefined;
    if (!Array.isArray(entries) || entries.length === 0) {
      return calculateDay(
        fcDay.porsiBesarBahan || [],
        fcDay.porsiKecilBahan || [],
        pmBesarFallback,
        pmKecilFallback,
        fcDay.bufferPct ?? 2.5,
        tkpiList,
        fcDay.bumbuPct ?? bumbuPct
      );
    }

    const dayPM = resolveHariPmForDate(dateIso);
    const matching = entries.filter((ce) => (ce.sasaranIds || []).some((id) => targetIdsSet.has(id)));
    const targetEntries = matching.length > 0 ? matching : entries;

    const baseRes = calculateDay(
      [],
      [],
      pmBesarFallback,
      pmKecilFallback,
      fcDay.bufferPct ?? 2.5,
      tkpiList,
      fcDay.bumbuPct ?? bumbuPct
    );

    let subtotalBesarCost = 0;
    let subtotalKecilCost = 0;
    let totalBesarBahanCost = 0;
    let totalKecilBahanCost = 0;
    let bufferBesarCost = 0;
    let bufferKecilCost = 0;
    let bumbuBesarCost = 0;
    let bumbuKecilCost = 0;
    let sumPmBesar = 0;
    let sumPmKecil = 0;
    const porsiBesarItems: typeof baseRes.porsiBesarItems = [];
    const porsiKecilItems: typeof baseRes.porsiKecilItems = [];
    let wBesar = 0;
    let eBesar = 0, pBesar = 0, lBesar = 0, khBesar = 0, sBesar = 0;
    let wKecil = 0;
    let eKecil = 0, pKecil = 0, lKecil = 0, khKecil = 0, sKecil = 0;

    targetEntries.forEach((ce) => {
      if (!ce.bahanList || ce.bahanList.length === 0) return;
      const entryPm =
        ce.customPmCount !== undefined
          ? Math.max(0, Number(ce.customPmCount) || 0)
          : (ce.sasaranIds || []).reduce(
              (sum, sId) =>
                sum +
                resolveSasaranPmFromTable2(
                  dayPM?.sasaran,
                  sId,
                  ce.porsi,
                  String(fcDay.jenisMenu || "").toLowerCase().includes("alergi"),
                  ["sampel"]
                ),
              0
            );
      const entryBuf = ce.bufferPct ?? fcDay.bufferPct ?? 2.5;
      const res =
        ce.porsi === "besar"
          ? calculateDay(ce.bahanList, [], entryPm, 0, entryBuf, tkpiList, fcDay.bumbuPct ?? bumbuPct)
          : calculateDay([], ce.bahanList, 0, entryPm, entryBuf, tkpiList, fcDay.bumbuPct ?? bumbuPct);

      if (ce.porsi === "besar") {
        subtotalBesarCost += res.subtotalBesarCost;
        totalBesarBahanCost += res.totalBesarBahanCost;
        bufferBesarCost += res.bufferBesarCost;
        bumbuBesarCost += res.bumbuBesarCost;
        sumPmBesar += entryPm;
        porsiBesarItems.push(...res.porsiBesarItems);
        const w = Math.max(entryPm, 1);
        wBesar += w;
        eBesar += (res.nutrisiPorsiBesar.energi || 0) * w;
        pBesar += (res.nutrisiPorsiBesar.protein || 0) * w;
        lBesar += (res.nutrisiPorsiBesar.lemak || 0) * w;
        khBesar += (res.nutrisiPorsiBesar.kh || 0) * w;
        sBesar += (res.nutrisiPorsiBesar.serat || 0) * w;
      } else {
        subtotalKecilCost += res.subtotalKecilCost;
        totalKecilBahanCost += res.totalKecilBahanCost;
        bufferKecilCost += res.bufferKecilCost;
        bumbuKecilCost += res.bumbuKecilCost;
        sumPmKecil += entryPm;
        porsiKecilItems.push(...res.porsiKecilItems);
        const w = Math.max(entryPm, 1);
        wKecil += w;
        eKecil += (res.nutrisiPorsiKecil.energi || 0) * w;
        pKecil += (res.nutrisiPorsiKecil.protein || 0) * w;
        lKecil += (res.nutrisiPorsiKecil.lemak || 0) * w;
        khKecil += (res.nutrisiPorsiKecil.kh || 0) * w;
        sKecil += (res.nutrisiPorsiKecil.serat || 0) * w;
      }
    });

    const finalPmBesar = sumPmBesar > 0 ? sumPmBesar : pmBesarFallback;
    const finalPmKecil = sumPmKecil > 0 ? sumPmKecil : pmKecilFallback;

    return {
      ...baseRes,
      jumlahPMBesar: finalPmBesar,
      jumlahPMKecil: finalPmKecil,
      porsiBesarItems,
      porsiKecilItems,
      subtotalBesarCost,
      subtotalKecilCost,
      totalBesarBahanCost,
      totalKecilBahanCost,
      bufferBesarCost,
      bufferKecilCost,
      bumbuBesarCost,
      bumbuKecilCost,
      costPerPorsiBesar: finalPmBesar > 0 ? subtotalBesarCost / finalPmBesar : 0,
      costPerPorsiKecil: finalPmKecil > 0 ? subtotalKecilCost / finalPmKecil : 0,
      nutrisiPorsiBesar: {
        ...baseRes.nutrisiPorsiBesar,
        energi: wBesar > 0 ? eBesar / wBesar : 0,
        protein: wBesar > 0 ? pBesar / wBesar : 0,
        lemak: wBesar > 0 ? lBesar / wBesar : 0,
        kh: wBesar > 0 ? khBesar / wBesar : 0,
        serat: wBesar > 0 ? sBesar / wBesar : 0,
      },
      nutrisiPorsiKecil: {
        ...baseRes.nutrisiPorsiKecil,
        energi: wKecil > 0 ? eKecil / wKecil : 0,
        protein: wKecil > 0 ? pKecil / wKecil : 0,
        lemak: wKecil > 0 ? lKecil / wKecil : 0,
        kh: wKecil > 0 ? khKecil / wKecil : 0,
        serat: wKecil > 0 ? sKecil / wKecil : 0,
      },
    };
  };

  // Precalculate all selected days (default 1 full month) by exact ISO date
  const calculatedDays = useMemo(() => {
    return viewDates.map((dateIso, idx) => {
      const dayNum = idx + 1;
      const dayPmRec = resolveHariPmForDate(dateIso);
      const dayCounts = getCountsForDay(dayPmRec ? [{ ...dayPmRec, hariKe: 1 }] : [], 1);
      const fcListForDate = resolveFoodCostListForDate(dateIso);

      // School Group (Basah/Standard)
      const schoolDayData =
        fcListForDate.find((d) => d.jenisMenu === "Basah") ||
        fcListForDate.find((d) => d.jenisMenu !== "MP-ASI") || {
          hariKe: dayNum,
          tanggal: dateIso,
          jenisMenu: "Basah" as const,
          porsiBesarBahan: [],
          porsiKecilBahan: [],
          bufferPct: 2.5,
        };

      const schoolResult = computeDashboardGroupResult(
        dateIso,
        schoolDayData,
        dayCounts.pmBesarSekolah,
        dayCounts.pmKecilSekolah,
        SEKOLAH_IDS_SET
      );

      // 3B Group (MP-ASI)
      const threeBDayData = fcListForDate.find((d) => d.jenisMenu === "MP-ASI") || {
        hariKe: dayNum,
        tanggal: dateIso,
        jenisMenu: "MP-ASI" as const,
        porsiBesarBahan: [],
        porsiKecilBahan: [],
        bufferPct: 2.5,
      };

      const threeBResult = computeDashboardGroupResult(
        dateIso,
        threeBDayData,
        dayCounts.pmBesar3B,
        dayCounts.pmKecil3B,
        THREEB_IDS_SET
      );

      return {
        dayNum,
        dateIso,
        shortDateLabel: formatShortIndoDate(dateIso, idx),
        formattedDate: formatIndonesianDate(dateIso),
        schoolResult,
        threeBResult,
        menuName: getMenuNameForDate(dateIso),
      };
    });
  }, [
    viewDates,
    harianPM,
    harianPmByDate,
    foodCostDays,
    foodCostByDate,
    activePeriodeDates,
    normalizedMasterMenu,
    masterMenu,
    tkpiList,
    bumbuPct,
  ]);

  // Overall calculations for selected period (full month or user-chosen dates)
  const totalBelanjaSekolah = calculatedDays.reduce((acc, d) => acc + d.schoolResult.subtotalBesarCost + d.schoolResult.subtotalKecilCost, 0);
  const totalBelanja3B = calculatedDays.reduce((acc, d) => acc + d.threeBResult.subtotalBesarCost + d.threeBResult.subtotalKecilCost, 0);
  const grandTotalBelanja = totalBelanjaSekolah + totalBelanja3B;

  const isViewMatchingGlobalSchedule = useMemo(() => {
    if (viewDates.length !== activeIsoDates.length) return false;
    return viewDates.every((d, i) => d === activeIsoDates[i]);
  }, [viewDates, activeIsoDates]);

  const activeScopeSummaryLabel = useMemo(() => {
    if (dashScopeMode === "1_bulan") {
      return `1 Bulan Penuh · ${formatIndonesianMonthYear(dashMonth)} (${totalDays} Hari)`;
    }
    if (dashScopeMode === "jadwal_global") {
      return `Sesuai Jadwal Aktif (${totalDays} Hari)`;
    }
    if (dashScopeMode === "kustom") {
      return `Pilihan Kustom (${totalDays} Hari)`;
    }
    const labelMap: Record<string, string> = {
      "1_minggu": "1 Minggu",
      "2_minggu": "2 Minggu",
      "3_minggu": "3 Minggu",
      "4_minggu": "4 Minggu",
    };
    return `${labelMap[dashScopeMode] || "Siklus"} (${totalDays} Hari)`;
  }, [dashScopeMode, dashMonth, totalDays]);

  // Rujukan AKG Standards (Average for color coding)
  // Standard SD Besar is 585-683 kkal -> midpoint ~634 kkal
  const akgEnergyRef = 634;
  const akgProteinRef = 18.5; // g
  const akgLemakRef = 20; // g
  const akgKhRef = 95; // g
  const akgSeratRef = 8; // g

  // Helper for AKG indicator color-coding
  const getAKGColorBadge = (actual: number, ref: number) => {
    const pct = (actual / ref) * 100;
    if (pct >= 90 && pct <= 110) {
      return { text: "bg-emerald-50 text-emerald-800 border-emerald-200/80", icon: "✅", label: "Sesuai", pct };
    } else if (pct < 90) {
      return { text: "bg-amber-50 text-amber-800 border-amber-200/80", icon: "⚠️", label: "Kurang", pct };
    } else {
      return { text: "bg-rose-50 text-rose-800 border-rose-200/80", icon: "❌", label: "Lebih", pct };
    }
  };

  return (
    <div id="outputs-view-container" className="space-y-6">
      {/* Top Controls: Title & Action Buttons */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-3 no-print">
        <div className="px-2 py-1 text-xs font-extrabold uppercase tracking-wider text-indigo-700">
          Dashboard &amp; Output Interaktif
        </div>

        {/* Action Button: Sinkronisasi */}
        <div className="flex items-center gap-2 mb-2 sm:mb-0">
          <button
            id="btn-sync-dashboard"
            type="button"
            onClick={handleAutoSync}
            disabled={isSyncing}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold text-xs rounded-xl transition shadow-xs cursor-pointer"
            title="Sinkronisasi Otomatis data terbaru dari Penerima Manfaat, Master Menu, dan Food Cost"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? "animate-spin" : ""}`} />
            {isSyncing ? "Menyinkronkan..." : "Sinkronisasi Otomatis"}
          </button>
        </div>
      </div>

      <SaveLockStatusBar
        saveSync={saveSync}
        lockInfo={{
          lockedCount: lockedDateKeys.length,
          totalCount: activePeriodeDates.length,
        }}
        variant="banner"
        className="no-print"
      />

      {syncAlert && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-3.5 rounded-xl text-xs font-bold flex items-center justify-between gap-2 no-print">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{syncAlert}</span>
          </div>
          <button onClick={() => setSyncAlert(null)} className="text-emerald-600 hover:text-emerald-900 font-extrabold cursor-pointer">✕</button>
        </div>
      )}

      {/* PENGATURAN RENTANG TAMPILAN DASHBOARD & OUTPUT (OTOMATIS 1 BULAN PENUH + BEBAS PILIH) */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4 no-print">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900 inline-flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-indigo-600 shrink-0" />
                <span>Rentang Tampilan Dashboard &amp; Output</span>
              </h2>
              <span className="px-2.5 py-0.5 rounded-lg bg-indigo-50 text-indigo-800 border border-indigo-200 text-xs font-bold">
                {activeScopeSummaryLabel}
              </span>
              {excludedDates.length > 0 && (
                <span className="px-2 py-0.5 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-bold">
                  {viewDates.length}/{baseViewDates.length} Tgl Dipilih
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Otomatis menampilkan <strong className="text-slate-700">1 Bulan Penuh</strong>, atau pilih bulan, durasi minggu, rentang kustom, hingga tanggal tertentu sesuai kemauan.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowDatePickerGrid((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition cursor-pointer ${
                showDatePickerGrid || excludedDates.length > 0
                  ? "bg-indigo-50 border-indigo-300 text-indigo-800"
                  : "bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700"
              }`}
            >
              <CalendarCheck2 className="w-3.5 h-3.5 shrink-0" />
              <span>
                Pilih Tanggal ({viewDates.length}/{baseViewDates.length})
              </span>
            </button>

            {onApplyDashboardSchedule && !isViewMatchingGlobalSchedule && (
              <button
                type="button"
                onClick={() => {
                  onApplyDashboardSchedule(viewDates, {
                    durationType:
                      dashScopeMode === "1_bulan" ||
                      dashScopeMode === "1_minggu" ||
                      dashScopeMode === "2_minggu" ||
                      dashScopeMode === "3_minggu" ||
                      dashScopeMode === "4_minggu"
                        ? dashScopeMode
                        : viewDates.length > 21
                        ? "1_bulan"
                        : undefined,
                    calendarMonth: dashMonth,
                    workDaysPerWeek: dashWorkDays,
                    showToast: true,
                  });
                  setSyncAlert(`Rentang ${totalDays} hari diterapkan ke Jadwal Kerja semua panel.`);
                  setTimeout(() => setSyncAlert(null), 4500);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition cursor-pointer"
                title="Sinkronkan daftar tanggal ini ke Master Menu, Food Cost, PM, SOP, IKSS, dan Nota"
              >
                <CalendarRange className="w-3.5 h-3.5 shrink-0" />
                <span>Terapkan ke Jadwal Kerja</span>
              </button>
            )}
          </div>
        </div>

        {/* Mode Preset Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-xl">
          {(
            [
              { id: "1_bulan", label: "1 Bulan Penuh (Otomatis)" },
              { id: "jadwal_global", label: "Sesuai Jadwal Aktif" },
              { id: "1_minggu", label: "1 Minggu" },
              { id: "2_minggu", label: "2 Minggu" },
              { id: "3_minggu", label: "3 Minggu" },
              { id: "4_minggu", label: "4 Minggu" },
              { id: "kustom", label: "Rentang Kustom" },
            ] as { id: DashboardScopeMode; label: string }[]
          ).map((mode) => {
            const isActive = dashScopeMode === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                onClick={() => {
                  userEditedScopeRef.current = true;
                  setDashScopeMode(mode.id);
                  setExcludedDates([]);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                  isActive
                    ? "bg-indigo-600 text-white shadow-xs"
                    : "text-slate-600 hover:text-slate-900 hover:bg-white"
                }`}
              >
                {mode.label}
              </button>
            );
          })}
        </div>

        {/* Contextual Controls Row */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end bg-slate-50/80 p-3 rounded-xl border border-slate-200/80">
          {dashScopeMode === "1_bulan" && (
            <div className="md:col-span-5 space-y-1">
              <label className="text-[11px] font-bold text-slate-700 block">
                Pilih Bulan Kalender
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    userEditedScopeRef.current = true;
                    setDashMonth((m) => shiftYearMonth(m, -1));
                    setExcludedDates([]);
                  }}
                  className="p-2 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 cursor-pointer"
                  title="Bulan Sebelumnya"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <input
                  type="month"
                  value={dashMonth}
                  onChange={(e) => {
                    if (!e.target.value) return;
                    userEditedScopeRef.current = true;
                    setDashMonth(e.target.value);
                    setExcludedDates([]);
                  }}
                  className="flex-1 px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
                <button
                  type="button"
                  onClick={() => {
                    userEditedScopeRef.current = true;
                    setDashMonth((m) => shiftYearMonth(m, 1));
                    setExcludedDates([]);
                  }}
                  className="p-2 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 cursor-pointer"
                  title="Bulan Berikutnya"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {(dashScopeMode === "1_minggu" ||
            dashScopeMode === "2_minggu" ||
            dashScopeMode === "3_minggu" ||
            dashScopeMode === "4_minggu") && (
            <div className="md:col-span-5 space-y-1">
              <label className="text-[11px] font-bold text-slate-700 block">
                Tanggal Mulai Siklus
              </label>
              <input
                type="date"
                value={dashPresetStartDate}
                onChange={(e) => {
                  if (!e.target.value) return;
                  userEditedScopeRef.current = true;
                  setDashPresetStartDate(e.target.value);
                  setExcludedDates([]);
                }}
                className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>
          )}

          {dashScopeMode === "kustom" && (
            <>
              <div className="md:col-span-3 space-y-1">
                <label className="text-[11px] font-bold text-slate-700 block">
                  Dari Tanggal
                </label>
                <input
                  type="date"
                  value={dashCustomStart}
                  onChange={(e) => {
                    if (!e.target.value) return;
                    userEditedScopeRef.current = true;
                    setDashCustomStart(e.target.value);
                    setExcludedDates([]);
                  }}
                  className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>
              <div className="md:col-span-3 space-y-1">
                <label className="text-[11px] font-bold text-slate-700 block">
                  Sampai Tanggal
                </label>
                <input
                  type="date"
                  value={dashCustomEnd}
                  onChange={(e) => {
                    if (!e.target.value) return;
                    userEditedScopeRef.current = true;
                    setDashCustomEnd(e.target.value);
                    setExcludedDates([]);
                  }}
                  className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>
            </>
          )}

          {dashScopeMode === "jadwal_global" && (
            <div className="md:col-span-8 space-y-1">
              <span className="text-[11px] font-bold text-slate-700 block">
                Periode Aktif Global Schedule Control Bar
              </span>
              <div className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-800">
                {periodRangeLabel}
              </div>
            </div>
          )}

          {dashScopeMode !== "jadwal_global" && (
            <div className="md:col-span-4 space-y-1">
              <label className="text-[11px] font-bold text-slate-700 block">
                Hari Operasional Ditampilkan
              </label>
              <select
                value={dashWorkDays}
                onChange={(e) => {
                  userEditedScopeRef.current = true;
                  setDashWorkDays(Number(e.target.value) as 5 | 6 | 7);
                  setExcludedDates([]);
                }}
                className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              >
                <option value={5}>5 Hari Kerja (Senin – Jum&apos;at)</option>
                <option value={6}>6 Hari Kerja (Senin – Sabtu)</option>
                <option value={7}>Semua Hari Kalender (1 – 31)</option>
              </select>
            </div>
          )}

          <div className={dashScopeMode === "kustom" ? "md:col-span-2" : dashScopeMode === "jadwal_global" ? "md:col-span-4" : "md:col-span-3"}>
            {dashScopeMode !== "jadwal_global" && scheduleHolidays.length > 0 ? (
              <button
                type="button"
                onClick={() => {
                  userEditedScopeRef.current = true;
                  setIncludeHolidays((v) => !v);
                }}
                className={`w-full px-3 py-1.5 rounded-lg border text-xs font-bold transition cursor-pointer ${
                  includeHolidays
                    ? "bg-amber-50 border-amber-300 text-amber-800"
                    : "bg-white border-slate-200 text-slate-700 hover:bg-slate-100"
                }`}
              >
                {includeHolidays ? "Libur Ditampilkan" : `Sembunyikan ${scheduleHolidays.length} Libur`}
              </button>
            ) : (
              <div className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-700 text-center tabular-nums">
                Total: {totalDays} Hari
              </div>
            )}
          </div>
        </div>

        {/* Expandable Individual Date Multi-Select Picker ("Sesuai Kemauan") */}
        {showDatePickerGrid && (
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800">
                Centang / Pilih Tanggal yang Ingin Ditampilkan di Dashboard &amp; Output:
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setExcludedDates([])}
                  className="px-2.5 py-1 rounded-lg bg-white hover:bg-indigo-50 border border-slate-200 text-[11px] font-bold text-indigo-700 cursor-pointer"
                >
                  Pilih Semua ({baseViewDates.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const filledOnlyExcluded = baseViewDates.filter((d) => {
                      const pmOk = isHariPmPopulated(resolveHariPmForDate(d));
                      const fcOk = resolveFoodCostListForDate(d).some(isFoodCostDayPopulated);
                      const menuOk = Boolean(getMenuNameForDate(d));
                      return !(pmOk || fcOk || menuOk);
                    });
                    if (filledOnlyExcluded.length < baseViewDates.length) {
                      setExcludedDates(filledOnlyExcluded);
                    }
                  }}
                  className="px-2.5 py-1 rounded-lg bg-white hover:bg-emerald-50 border border-slate-200 text-[11px] font-bold text-emerald-700 cursor-pointer"
                >
                  Hanya Tanggal Terisi
                </button>
                <button
                  type="button"
                  onClick={() => {
                    userEditedScopeRef.current = false;
                    setDashScopeMode("1_bulan");
                    setDashMonth(defaultScheduleMonth);
                    setDashWorkDays(masterMenu?.scheduleConfig?.workDaysPerWeek ?? 5);
                    setExcludedDates([]);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-700 cursor-pointer"
                >
                  Reset 1 Bulan Penuh
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-1.5">
              {baseViewDates.map((dIso, idx) => {
                const isChecked = viewDates.includes(dIso);
                const dt = parseLocalDate(dIso);
                const dayNames = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];
                const dayLabel = dt ? dayNames[dt.getDay()] : "";
                return (
                  <button
                    key={dIso}
                    type="button"
                    onClick={() => {
                      if (isChecked && viewDates.length <= 1) return;
                      setExcludedDates((prev) =>
                        prev.includes(dIso) ? prev.filter((x) => x !== dIso) : [...prev, dIso]
                      );
                    }}
                    className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg border text-left text-[11px] font-bold transition cursor-pointer ${
                      isChecked
                        ? "bg-indigo-600 border-indigo-600 text-white"
                        : "bg-white border-slate-200 text-slate-500 hover:bg-slate-100"
                    }`}
                  >
                    {isChecked ? (
                      <CheckSquare className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <Square className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span className="truncate tabular-nums">
                      {formatShortIndoDate(dIso, idx)} ({dayLabel})
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* PER-DATE WORKING DAY MONITORING HUB ACROSS ALL 7 PANELS */}
      {activeDayMonitoring && (
        <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden no-print">
          {/* Header & Period Date Strip */}
          <div className="p-4 sm:p-5 border-b border-slate-200 bg-slate-50/70 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base sm:text-lg font-extrabold text-slate-900 inline-flex items-center gap-2">
                    <ClipboardCheck className="w-5 h-5 text-indigo-600 shrink-0" />
                    <span>Monitoring Kelengkapan Lembar Kerja per Tanggal Kerja</span>
                  </h2>
                  <span
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold tabular-nums border ${
                      activeDayMonitoring.overallPct === 100
                        ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                        : "bg-amber-50 text-amber-800 border-amber-200"
                    }`}
                  >
                    {activeDayMonitoring.overallPct}% · {activeDayMonitoring.formattedDate}
                  </span>
                </div>
                <p className="text-xs text-slate-600 mt-1">
                  Nilai <span className="font-bold text-slate-800">100%</span> hanya tampil jika seluruh isian pada tanggal dipilih telah lengkap dan{" "}
                  <span className="font-bold text-slate-800">tersimpan otomatis permanen</span>. Panel di bawah 100% dapat langsung dibuka untuk diselesaikan.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border tabular-nums ${
                    saveSync?.commitState?.authExpired || saveSync?.commitState?.status === "error"
                      ? "bg-rose-50 text-rose-800 border-rose-200"
                      : activeDayMonitoring.allSaved && saveSync?.commitState?.status !== "saving"
                      ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                      : "bg-amber-50 text-amber-800 border-amber-200"
                  }`}
                >
                  {saveSync?.commitState?.authExpired || saveSync?.commitState?.status === "error" ? (
                    <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                  ) : activeDayMonitoring.allSaved && saveSync?.commitState?.status !== "saving" ? (
                    <Database className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  ) : (
                    <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  )}
                  <span>
                    {saveSync?.commitState?.authExpired
                      ? "Sesi Berakhir · Draf Aman Lokal"
                      : saveSync?.commitState?.status === "error"
                      ? "Simpan Awan Tertunda · Lokal Aman"
                      : activeDayMonitoring.allSaved && saveSync?.commitState?.status !== "saving"
                      ? canAutoSyncCloud
                        ? "Tersimpan Otomatis (Lokal + Awan)"
                        : "Tersimpan Permanen di Aplikasi"
                      : pendingDirtyKeys.length > 0
                      ? `Menyimpan (${pendingDirtyKeys.length} modul)...`
                      : "Menyimpan ke Database..."}
                  </span>
                </span>

                {(!activeDayMonitoring.allSaved ||
                  saveSync?.commitState?.status === "error" ||
                  saveSync?.commitState?.authExpired) &&
                  (saveSync?.onResetSaveQueue || saveSync?.onSaveNow) && (
                    <button
                      type="button"
                      onClick={() =>
                        void (
                          saveSync?.commitState?.status === "saving"
                            ? (saveSync?.onResetSaveQueue || saveSync?.onSaveNow)?.()
                            : saveSync?.onSaveNow?.()
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold rounded-xl transition cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                      <span>Simpan Sekarang</span>
                    </button>
                  )}

                {firstIncompletePanel && onNavigateToTab && (
                  <button
                    type="button"
                    onClick={() => navigateToDateAndTab(activeDayMonitoring.dateIso, firstIncompletePanel.tabId)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl transition cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <span>Selesaikan: {firstIncompletePanel.label}</span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                  </button>
                )}
              </div>
            </div>

            {/* Working-Date Selector Strip (All Dates H-1 .. H-N with % Indicator) */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-thin">
              {dayMonitoringList.map((dm) => {
                const isSelected = dm.dayNum === activeDayMonitoring.dayNum;
                const isDone100 = dm.overallPct === 100;
                return (
                  <button
                    key={dm.dateKey}
                    type="button"
                    onClick={() => handleSelectViewDay(dm.dayNum)}
                    className={`min-w-[104px] px-3 py-2 rounded-xl border text-left transition shrink-0 cursor-pointer ${
                      isSelected
                        ? "bg-indigo-600 text-white border-indigo-600"
                        : isDone100
                        ? "bg-emerald-50/70 hover:bg-emerald-100/70 text-slate-800 border-emerald-200"
                        : "bg-white hover:bg-slate-100 text-slate-700 border-slate-200"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className={`text-[11px] font-bold ${isSelected ? "text-indigo-100" : "text-slate-500"}`}>
                        H-{dm.dayNum}
                      </span>
                      <span
                        className={`text-[11px] font-extrabold tabular-nums ${
                          isSelected
                            ? "text-white"
                            : isDone100
                            ? "text-emerald-700"
                            : "text-amber-700"
                        }`}
                      >
                        {dm.overallPct}%
                      </span>
                    </div>
                    <div className="text-xs font-bold mt-0.5 truncate tabular-nums">{dm.shortDateLabel}</div>
                    <div className={`w-full h-1 rounded-full mt-1.5 overflow-hidden ${isSelected ? "bg-indigo-400/50" : "bg-slate-200"}`}>
                      <div
                        className={`h-full rounded-full ${
                          isSelected ? "bg-white" : isDone100 ? "bg-emerald-500" : "bg-amber-500"
                        }`}
                        style={{ width: `${dm.overallPct}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4 Summary Metrics for Selected Working Date */}
          <div className="grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 border-b border-slate-200">
            <div className="p-3.5 sm:p-4">
              <div className="text-[11px] font-semibold text-slate-500">Tanggal Kerja Dipilih</div>
              <div className="text-sm sm:text-base font-extrabold text-slate-900 mt-0.5">
                H-{activeDayMonitoring.dayNum} · {activeDayMonitoring.formattedDate}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">{periodRangeLabel}</div>
            </div>
            <div className="p-3.5 sm:p-4">
              <div className="text-[11px] font-semibold text-slate-500">Progres Tanggal Ini</div>
              <div className="flex items-baseline gap-2 mt-0.5">
                <span
                  className={`text-xl font-black tabular-nums ${
                    activeDayMonitoring.overallPct === 100 ? "text-emerald-700" : "text-amber-700"
                  }`}
                >
                  {activeDayMonitoring.overallPct}%
                </span>
                <span className="text-xs font-semibold text-slate-600 tabular-nums">
                  ({activeDayMonitoring.completedCount}/{activeDayMonitoring.totalPanels} panel selesai)
                </span>
              </div>
              <div className="w-full h-1.5 bg-slate-100 rounded-full mt-1.5 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    activeDayMonitoring.overallPct === 100 ? "bg-emerald-600" : "bg-amber-500"
                  }`}
                  style={{ width: `${activeDayMonitoring.overallPct}%` }}
                />
              </div>
            </div>
            <div className="p-3.5 sm:p-4">
              <div className="text-[11px] font-semibold text-slate-500">Status Penyimpanan Permanen</div>
              <div className="mt-1 flex items-center gap-1.5">
                {activeDayMonitoring.allSaved ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span className="text-xs sm:text-sm font-bold text-emerald-800">
                      Tersimpan Otomatis
                    </span>
                  </>
                ) : (
                  <>
                    <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                    <span className="text-xs sm:text-sm font-bold text-amber-800">
                      Menyinkronkan Perubahan
                    </span>
                  </>
                )}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5 truncate">{cloudStatusMessage}</div>
            </div>
            <div className="p-3.5 sm:p-4">
              <div className="text-[11px] font-semibold text-slate-500">Kesiapan Data Periode</div>
              <div className="text-sm sm:text-base font-extrabold text-slate-900 mt-0.5 tabular-nums">
                {dayMonitoringList.filter((d) => d.overallPct === 100).length} / {totalDays} Hari 100%
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {activeDayMonitoring.isAnyLocked
                  ? "Tanggal ini memiliki pengaman kunci panel"
                  : "Siap diselesaikan & disimpan otomatis"}
              </div>
            </div>
          </div>

          {/* 7-Panel Monitoring Table for Selected Date */}
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-2.5 px-4">Panel Lembar Kerja</th>
                  <th className="py-2.5 px-4">Kelengkapan &amp; Catatan Tanggal ({activeDayMonitoring.shortDateLabel})</th>
                  <th className="py-2.5 px-4 w-44">Progres</th>
                  <th className="py-2.5 px-4 w-44">Status Simpan</th>
                  <th className="py-2.5 px-4 text-right w-40">Tindakan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                {activeDayMonitoring.panels.map((panel) => {
                  const isDone100 = panel.isCompleteAndSaved;
                  return (
                    <tr
                      key={panel.id}
                      className={isDone100 ? "bg-white hover:bg-slate-50/70" : "bg-amber-50/25 hover:bg-amber-50/50"}
                    >
                      <td className="py-3 px-4 align-top">
                        <div className="font-bold text-slate-900 flex items-center gap-1.5">
                          <span>{panel.label}</span>
                          {panel.isLocked && (
                            <span title="Tanggal ini dikunci agar aman">
                              <Lock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 align-top">
                        <p className={`text-xs ${isDone100 ? "text-slate-600" : "text-slate-800 font-medium"}`}>
                          {panel.detail}
                        </p>
                        {"sopSubStatuses" in panel && Array.isArray(panel.sopSubStatuses) && (
                          <div className="flex flex-wrap gap-1 mt-1.5">
                            {panel.sopSubStatuses.map((sub) => (
                              <span
                                key={sub.id}
                                className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                                  sub.done
                                    ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                                    : "bg-rose-50 text-rose-800 border-rose-200"
                                }`}
                              >
                                {sub.done ? "✓ " : "✕ "}
                                {sub.label}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 align-top">
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span
                            className={`text-xs font-extrabold tabular-nums ${
                              isDone100 ? "text-emerald-700" : panel.pct >= 50 ? "text-amber-700" : "text-rose-700"
                            }`}
                          >
                            {panel.pct}%
                          </span>
                          <span className="text-[11px] font-semibold text-slate-500">
                            {isDone100 ? "Lengkap" : "Belum 100%"}
                          </span>
                        </div>
                        <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${
                              isDone100 ? "bg-emerald-600" : panel.pct >= 50 ? "bg-amber-500" : "bg-rose-500"
                            }`}
                            style={{ width: `${panel.pct}%` }}
                          />
                        </div>
                      </td>
                      <td className="py-3 px-4 align-top">
                        {isDone100 ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-bold whitespace-nowrap">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            <span>Tersimpan Otomatis</span>
                          </span>
                        ) : !panel.isSaved ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-bold whitespace-nowrap">
                            <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                            <span>Menyimpan...</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 text-rose-800 border border-rose-200 text-[11px] font-bold whitespace-nowrap">
                            <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                            <span>Perlu Dilengkapi</span>
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right align-top">
                        {onNavigateToTab && (
                          <button
                            type="button"
                            onClick={() => navigateToDateAndTab(activeDayMonitoring.dateIso, panel.tabId)}
                            className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                              isDone100
                                ? "bg-slate-100 hover:bg-slate-200 text-slate-700"
                                : "bg-indigo-600 hover:bg-indigo-700 text-white"
                            }`}
                          >
                            <span>{isDone100 ? "Buka Panel" : panel.missingAction || "Selesaikan"}</span>
                            <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <div className="space-y-6">
          {/* Dashboard PM & Day Selector Panel */}
          <div className="bg-white p-6 rounded-2xl border border-slate-100 shadow-sm space-y-5">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="text-[#4F46E5] shrink-0 mt-0.5">
              <CalendarRange className="w-6 h-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-lg font-extrabold text-slate-900 leading-tight">
                  Monitoring Penerima Manfaat (PM) Siklus {totalDays} Hari Kerja
                </h3>
                <span
                  className={`px-2.5 py-0.5 rounded-lg text-[11px] font-extrabold inline-flex items-center gap-1 border whitespace-nowrap ${
                    lockedDashCount > 0
                      ? "bg-emerald-50 border-emerald-500 text-emerald-800"
                      : "bg-slate-50 border-slate-300 text-slate-600"
                  }`}
                >
                  {lockedDashCount > 0 ? (
                    <>
                      <Lock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>{lockedDashCount}/{totalDays} Tgl Terkunci</span>
                    </>
                  ) : (
                    <>
                      <Unlock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>Belum Ada Tgl Terkunci</span>
                    </>
                  )}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Pilih hari siklus (Hari 1 s/d Hari {totalDays}) untuk melihat rincian alokasi porsi dan menu gizi sasaran harian.
              </p>
            </div>
          </div>
          
          {/* Day Cycle Navigation Bar */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-2 xl:pb-0 scrollbar-none max-w-full">
            {viewDates.map((dateIso, idx) => {
              const day = idx + 1;
              const isMarkedLocked =
                isDateKeyLocked(lockedDateKeys, dateIso) ||
                isDateKeyLocked(lockedMenuDateKeys, dateIso);
              const isSelected = selectedDashboardDay === day;
              return (
                <button
                  key={dateIso || day}
                  id={`btn-dash-day-${day}`}
                  type="button"
                  title={
                    isMarkedLocked
                      ? `Hari ${day} (${formatIndonesianDate(dateIso)}) sudah terkunci`
                      : `Lihat Hari ${day} (${formatIndonesianDate(dateIso)})`
                  }
                  onClick={() => handleSelectViewDay(day)}
                  className={`relative min-w-[56px] px-2 py-1.5 rounded-lg text-center flex flex-col justify-center items-center transition shrink-0 cursor-pointer ${
                    isSelected
                      ? "bg-[#4F46E5] text-white shadow-xs"
                      : isMarkedLocked
                      ? "bg-emerald-50/70 hover:bg-emerald-100/70 text-slate-700 border border-emerald-300"
                      : "bg-[#F8FAFC] hover:bg-slate-100 text-slate-600 border border-slate-100/60"
                  }`}
                >
                  {isMarkedLocked && (
                    <Lock
                      className={`w-2.5 h-2.5 absolute top-1 right-1 ${
                        isSelected ? "text-emerald-200" : "text-emerald-600"
                      }`}
                    />
                  )}
                  <span className={`text-[9px] block leading-none ${isSelected ? "text-white/80" : "text-slate-400 font-medium"}`}>
                    H-{day}
                  </span>
                  <span className="text-[11px] font-bold block leading-none mt-1 tabular-nums">
                    {formatShortIndoDate(dateIso, idx)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Ringkasan PM & Estimasi RAB Harian (dengan Tanggal) + Keseluruhan Periode */}
        <div className="space-y-3">
          {/* 2 Wide Daily Hero Cards WITH DATE (Total PM Harian & Total RAB Harian) */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
            {/* TOTAL PM HARIAN */}
            <div className="bg-[#1E1B4B] border border-indigo-950 text-white rounded-2xl p-4 space-y-3 shadow-sm">
              <div className="flex items-start justify-between gap-2 flex-wrap">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[10px] font-black text-indigo-200 uppercase tracking-wider">
                      Total PM Harian (H-{selectedDashboardDay})
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-100 bg-indigo-900/70 border border-indigo-700/80 px-2 py-0.5 rounded-lg">
                      <CalendarDays className="w-3 h-3 text-indigo-300" />
                      {formattedDashboardDate}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-baseline gap-1.5">
                    <span className="text-3xl font-black text-white tracking-tight tabular-nums">
                      {dailyBreakdown.totalPM.toLocaleString("id-ID")}
                    </span>
                    <span className="text-xs text-indigo-300 font-bold">Porsi</span>
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-2.5 border-t border-indigo-800/70 text-[11px]">
                <div className="bg-indigo-950/70 rounded-xl px-2.5 py-1.5">
                  <span className="text-[10px] text-cyan-300 font-semibold block">Porsi Besar</span>
                  <span className="font-extrabold text-white tabular-nums">{dailyBreakdown.nonSampelBesar.toLocaleString("id-ID")}</span>
                </div>
                <div className="bg-indigo-950/70 rounded-xl px-2.5 py-1.5">
                  <span className="text-[10px] text-amber-300 font-semibold block">Alergi Besar</span>
                  <span className="font-extrabold text-white tabular-nums">{dailyBreakdown.nonSampelAlergiBesar.toLocaleString("id-ID")}</span>
                </div>
                <div className="bg-indigo-950/70 rounded-xl px-2.5 py-1.5">
                  <span className="text-[10px] text-indigo-300 font-semibold block">Porsi Kecil</span>
                  <span className="font-extrabold text-white tabular-nums">{dailyBreakdown.nonSampelKecil.toLocaleString("id-ID")}</span>
                </div>
                <div className="bg-indigo-950/70 rounded-xl px-2.5 py-1.5">
                  <span className="text-[10px] text-orange-300 font-semibold block">Alergi Kecil</span>
                  <span className="font-extrabold text-white tabular-nums">{dailyBreakdown.nonSampelAlergiKecil.toLocaleString("id-ID")}</span>
                </div>
                <div className="bg-indigo-950/70 rounded-xl px-2.5 py-1.5 col-span-2 sm:col-span-1">
                  <span className="text-[10px] text-blue-300 font-semibold block">Sampel</span>
                  <span className="font-extrabold text-white tabular-nums">
                    {dailyBreakdown.totalSampel.toLocaleString("id-ID")}{" "}
                    <span className="text-[9px] font-normal text-indigo-200">(B:{dailyBreakdown.sampelBesar}/K:{dailyBreakdown.sampelKecil})</span>
                  </span>
                </div>
              </div>
            </div>

            {/* TOTAL RAB HARIAN */}
            <div className="bg-gradient-to-br from-emerald-600 to-teal-700 border border-emerald-800 text-white rounded-2xl p-4 space-y-3 shadow-sm">
              <div className="flex items-start justify-between gap-2 flex-wrap">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[10px] font-black text-emerald-100 uppercase tracking-wider">
                      Total RAB Harian (H-{selectedDashboardDay})
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-white bg-emerald-900/45 border border-emerald-400/50 px-2 py-0.5 rounded-lg">
                      <CalendarDays className="w-3 h-3 text-emerald-200" />
                      {formattedDashboardDate}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-baseline gap-2 flex-wrap">
                    <span className="text-3xl font-black font-mono text-white tracking-tight">
                      {formatIDRCompact(dailyBreakdown.totalRAB)}
                    </span>
                    <span className="text-[11px] text-emerald-100/90 font-medium">
                      (Besar {formatIDRCompact(targetBudgetPorsiBesar)} · Kecil {formatIDRCompact(targetBudgetPorsiKecil)})
                    </span>
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-2.5 border-t border-emerald-500/40 text-[11px]">
                <div className="bg-emerald-950/35 rounded-xl px-2.5 py-1.5">
                  <span className="text-[10px] text-emerald-200 font-semibold block">Porsi Besar</span>
                  <span className="font-extrabold font-mono text-white block truncate">
                    {formatIDRCompact(dailyBreakdown.rabNonSampelBesar)}
                  </span>
                </div>
                <div className="bg-emerald-950/35 rounded-xl px-2.5 py-1.5">
                  <span className="text-[10px] text-amber-200 font-semibold block">Alergi Besar</span>
                  <span className="font-extrabold font-mono text-white block truncate">
                    {formatIDRCompact(dailyBreakdown.rabNonSampelAlergiBesar)}
                  </span>
                </div>
                <div className="bg-emerald-950/35 rounded-xl px-2.5 py-1.5">
                  <span className="text-[10px] text-sky-200 font-semibold block">Porsi Kecil</span>
                  <span className="font-extrabold font-mono text-white block truncate">
                    {formatIDRCompact(dailyBreakdown.rabNonSampelKecil)}
                  </span>
                </div>
                <div className="bg-emerald-950/35 rounded-xl px-2.5 py-1.5">
                  <span className="text-[10px] text-orange-200 font-semibold block">Alergi Kecil</span>
                  <span className="font-extrabold font-mono text-white block truncate">
                    {formatIDRCompact(dailyBreakdown.rabNonSampelAlergiKecil)}
                  </span>
                </div>
                <div className="bg-emerald-950/35 rounded-xl px-2.5 py-1.5 col-span-2 sm:col-span-1">
                  <span className="text-[10px] text-blue-200 font-semibold block">Sampel</span>
                  <span className="font-extrabold font-mono text-white block truncate">
                    {formatIDRCompact(dailyBreakdown.rabSampel)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Row 3: Ringkasan Keseluruhan Periode (Jumlah PM & Estimasi Total RAB Keseluruhan) */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
            {/* KESELURUHAN JUMLAH PM */}
            <div className="bg-slate-50/90 border border-indigo-200/80 rounded-2xl p-4 space-y-3">
              <div className="flex items-start justify-between gap-2 flex-wrap">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-indigo-800 uppercase tracking-wider">
                      <Users className="w-3.5 h-3.5 text-indigo-600" />
                      Keseluruhan Jumlah PM ({totalDays} Hari Kerja)
                    </span>
                    <span className="text-[10px] font-bold text-indigo-700 bg-white border border-indigo-200 px-2 py-0.5 rounded-lg">
                      {periodSummary.filledDaysCount}/{totalDays} Hari Terisi
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Periode: <strong className="text-slate-700">{periodRangeLabel}</strong>
                  </p>
                </div>
                <div className="text-right">
                  <span className="text-2xl font-black text-slate-900 tabular-nums">
                    {periodSummary.totalPM.toLocaleString("id-ID")}
                  </span>
                  <span className="text-xs font-bold text-indigo-600 ml-1">Total Porsi</span>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-2.5 border-t border-slate-200/70 text-[11px]">
                <div className="bg-white border border-cyan-200/70 rounded-xl px-2.5 py-1.5">
                  <span className="text-[10px] text-cyan-800 font-bold block">Porsi Besar</span>
                  <span className="text-sm font-black text-cyan-950 tabular-nums">{periodSummary.nonSampelBesar.toLocaleString("id-ID")}</span>
                </div>
                <div className="bg-white border border-amber-200/70 rounded-xl px-2.5 py-1.5">
                  <span className="text-[10px] text-amber-800 font-bold block">Alergi Besar</span>
                  <span className="text-sm font-black text-amber-950 tabular-nums">{periodSummary.nonSampelAlergiBesar.toLocaleString("id-ID")}</span>
                </div>
                <div className="bg-white border border-indigo-200/70 rounded-xl px-2.5 py-1.5">
                  <span className="text-[10px] text-indigo-800 font-bold block">Porsi Kecil</span>
                  <span className="text-sm font-black text-indigo-950 tabular-nums">{periodSummary.nonSampelKecil.toLocaleString("id-ID")}</span>
                </div>
                <div className="bg-white border border-orange-200/70 rounded-xl px-2.5 py-1.5">
                  <span className="text-[10px] text-orange-800 font-bold block">Alergi Kecil</span>
                  <span className="text-sm font-black text-orange-950 tabular-nums">{periodSummary.nonSampelAlergiKecil.toLocaleString("id-ID")}</span>
                </div>
                <div className="bg-white border border-blue-200/70 rounded-xl px-2.5 py-1.5 col-span-2 sm:col-span-1">
                  <span className="text-[10px] text-blue-800 font-bold block">Sampel</span>
                  <span className="text-sm font-black text-blue-950 tabular-nums">{periodSummary.totalSampel.toLocaleString("id-ID")}</span>
                  <span className="text-[9px] text-blue-700 font-semibold block">B:{periodSummary.sampelBesar} · K:{periodSummary.sampelKecil}</span>
                </div>
              </div>
            </div>

            {/* ESTIMASI TOTAL RAB KESELURUHAN */}
            <div className="bg-slate-50/90 border border-emerald-200/80 rounded-2xl p-4 space-y-3">
              <div className="flex items-start justify-between gap-2 flex-wrap">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-emerald-800 uppercase tracking-wider">
                      <Wallet className="w-3.5 h-3.5 text-emerald-600" />
                      Estimasi Total RAB Keseluruhan ({totalDays} Hari Kerja)
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Periode: <strong className="text-slate-700">{periodRangeLabel}</strong>
                  </p>
                </div>
                <div className="text-right">
                  <span className="text-2xl font-black font-mono text-emerald-800">
                    {formatIDRCompact(periodSummary.totalRAB)}
                  </span>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-2.5 border-t border-slate-200/70 text-[11px]">
                <div className="bg-white border border-emerald-200/70 rounded-xl px-2.5 py-1.5">
                  <span className="text-[10px] text-emerald-800 font-bold block">Porsi Besar</span>
                  <span className="font-extrabold font-mono text-emerald-950 block truncate">{formatIDRCompact(periodSummary.rabNonSampelBesar)}</span>
                </div>
                <div className="bg-white border border-amber-200/70 rounded-xl px-2.5 py-1.5">
                  <span className="text-[10px] text-amber-800 font-bold block">Alergi Besar</span>
                  <span className="font-extrabold font-mono text-amber-950 block truncate">{formatIDRCompact(periodSummary.rabNonSampelAlergiBesar)}</span>
                </div>
                <div className="bg-white border border-sky-200/70 rounded-xl px-2.5 py-1.5">
                  <span className="text-[10px] text-sky-800 font-bold block">Porsi Kecil</span>
                  <span className="font-extrabold font-mono text-sky-950 block truncate">{formatIDRCompact(periodSummary.rabNonSampelKecil)}</span>
                </div>
                <div className="bg-white border border-orange-200/70 rounded-xl px-2.5 py-1.5">
                  <span className="text-[10px] text-orange-800 font-bold block">Alergi Kecil</span>
                  <span className="font-extrabold font-mono text-orange-950 block truncate">{formatIDRCompact(periodSummary.rabNonSampelAlergiKecil)}</span>
                </div>
                <div className="bg-white border border-blue-200/70 rounded-xl px-2.5 py-1.5 col-span-2 sm:col-span-1">
                  <span className="text-[10px] text-blue-800 font-bold block">Sampel</span>
                  <span className="font-extrabold font-mono text-blue-950 block truncate">{formatIDRCompact(periodSummary.rabSampel)}</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Selected Day Status Bar */}
        <div className={`rounded-xl p-3 flex flex-wrap items-center justify-between gap-3 text-xs border ${
          isActiveDashDayLocked ? "bg-emerald-50/70 border-emerald-200" : "bg-slate-50 border-slate-200/70"
        }`}>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="bg-indigo-100 text-indigo-800 px-2.5 py-0.5 rounded font-bold">
              Hari Ke-{selectedDashboardDay} · {formattedDashboardDate}
            </span>
            <span
              className={`px-2 py-0.5 rounded font-extrabold inline-flex items-center gap-1 text-[11px] border ${
                isActiveDashDayLocked
                  ? "bg-emerald-100 text-emerald-800 border-emerald-300"
                  : "bg-white text-slate-600 border-slate-200"
              }`}
            >
              {isActiveDashDayLocked ? (
                <>
                  <Lock className="w-3 h-3 text-emerald-700" />
                  Terkunci · Kategori &amp; Lembar Kerja Dilindungi
                </>
              ) : (
                <>
                  <Unlock className="w-3 h-3 text-slate-400" />
                  Belum Dikunci
                </>
              )}
            </span>
            <span className="text-slate-600 font-medium">
              Menu Aktif:{" "}
              <strong className="text-slate-900">
                {getMenuNameForDate(selectedDashboardDateStr) || "-"}
              </strong>
            </span>
            {activeDayCategorySummary && (
              <span className="text-[11px] bg-white border border-slate-200 text-slate-700 px-2 py-0.5 rounded font-semibold">
                Kategori ({selectedDashboardDay}): <strong className="text-slate-900">{activeDayCategorySummary}</strong>
              </span>
            )}
          </div>
          <div className="flex items-center gap-4 text-[11px] text-slate-500 flex-wrap">
            <span>Estimasi Porsi Sekolah: <strong className="text-slate-700 font-mono">{totalSekolahSiswa} porsi</strong></span>
            <span>Estimasi Porsi 3B: <strong className="text-slate-700 font-mono">{total3BPM} porsi</strong></span>
            <span>Sampel: <strong className="text-blue-700 font-mono">{dailyBreakdown.totalSampel} porsi</strong></span>
          </div>
        </div>
      </div>

      {/* Output 1 Section Heading */}
      <div className="flex items-center border-b border-slate-200 pb-2">
        <div className="py-1.5 px-2 font-bold text-sm text-indigo-700 flex items-center gap-2">
          <PieChart className="w-4 h-4" />
          Output 1 — Rekap Nilai Gizi &amp; Food Cost Harian
        </div>
      </div>

      <div className="space-y-6">
          {/* Budget Setting Panel */}
          <div className={`bg-white p-3 sm:p-5 rounded-xl sm:rounded-2xl border shadow-sm flex flex-col xl:flex-row xl:items-center justify-between gap-4 sm:gap-6 ${
            isActiveDashDayLocked ? "border-emerald-200 bg-emerald-50/20" : "border-slate-100"
          }`}>
            <div className="space-y-1.5 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                  <PiggyBank className="w-4.5 h-4.5 text-emerald-600" />
                  Alokasi Anggaran Target Per Porsi
                </h4>
                {isActiveDashDayLocked && (
                  <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 border border-emerald-300 text-[10px] font-black inline-flex items-center gap-1">
                    <ShieldCheck className="w-3 h-3" />
                    Tanggal H-{selectedDashboardDay} Terkunci — Perubahan Anggaran &amp; Kategori Diblokir
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500">
                {isActiveDashDayLocked
                  ? "Tanggal perencanaan ini sudah dikunci. Buka kunci di bar tanggal terlebih dahulu bila ingin mengubah anggaran atau pemilihan kategori."
                  : "Tentukan target plafon anggaran makan bergizi per porsi untuk memicu analisis real-time LOW/OVER budget di tabel bawah."}
              </p>
            </div>
            
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 xl:shrink-0 w-full xl:w-auto">
              {/* PORSI BESAR */}
              <div className="space-y-1">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                  PORSI BESAR (SD 1-4, SMP, BUMIL/BUSUI) Target Plafon:
                </span>
                <div className="flex items-center">
                  <span className="bg-amber-50 border border-amber-200 border-r-0 rounded-l-lg text-xs font-bold text-amber-700 px-3 py-2">Rp</span>
                  <input
                    id="input-budget-porsi-besar"
                    type="number"
                    disabled={isActiveDashDayLocked}
                    value={targetBudgetPorsiBesar}
                    onChange={(e) => handleUpdateBudgetBesar(Number(e.target.value))}
                    className="px-3 py-1.5 border border-slate-200 rounded-r-lg text-sm text-slate-800 font-semibold focus:outline-none focus:ring-2 focus:ring-amber-500/20 font-mono text-right w-full sm:w-32 disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                  />
                </div>
              </div>

              {/* PORSI KECIL */}
              <div className="space-y-1">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                  PORSI KECIL (BALITA, TK/PAUD, SD 1-3) Target Plafon:
                </span>
                <div className="flex items-center">
                  <span className="bg-cyan-50 border border-cyan-200 border-r-0 rounded-l-lg text-xs font-bold text-cyan-700 px-3 py-2">Rp</span>
                  <input
                    id="input-budget-porsi-kecil"
                    type="number"
                    disabled={isActiveDashDayLocked}
                    value={targetBudgetPorsiKecil}
                    onChange={(e) => handleUpdateBudgetKecil(Number(e.target.value))}
                    className="px-3 py-1.5 border border-slate-200 rounded-r-lg text-sm text-slate-800 font-semibold focus:outline-none focus:ring-2 focus:ring-cyan-500/20 font-mono text-right w-full sm:w-32 disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Table of 10 days rekap */}
          <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
            <div className="p-4 bg-slate-50/50 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-bold text-slate-800 flex items-center gap-2">
                  <CalendarRange className="w-5 h-5 text-indigo-600" />
                  <span>{activeScopeSummaryLabel} — Analisis Kandungan Gizi vs Cost</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Ringkasan gizi harian (AKG Rujukan SD 4-6) dan realisasi harga porsi periode <strong className="text-slate-700">{periodRangeLabel}</strong>
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-slate-100 text-[10px] font-bold text-slate-600 uppercase tracking-wider">
                  <tr>
                    <th className="p-3 pl-4 min-w-[110px]">Hari / Tanggal</th>
                    <th className="p-3 min-w-[150px]">Nama Menu</th>
                    <th className="p-3 text-right">Berat Bersih (g)</th>
                    <th className="p-3 text-right">Energi (kkal)</th>
                    <th className="p-3 text-right">Protein (g)</th>
                    <th className="p-3 text-right">Lemak (g)</th>
                    <th className="p-3 text-right">Karbohidrat (g)</th>
                    <th className="p-3 text-right">Serat (g)</th>
                    <th className="p-3 text-right">Porsi Kecil (Rp)</th>
                    <th className="p-3 text-right">Porsi Besar (Rp)</th>
                    <th className="p-3 text-right">RAB Harian (Rp)</th>
                    <th className="p-3 text-center min-w-[120px]">Status Anggaran</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
                  {calculatedDays.map((d) => {
                    // Average nutrisi
                    const energi = d.schoolResult.nutrisiPorsiBesar.energi || 0;
                    const protein = d.schoolResult.nutrisiPorsiBesar.protein || 0;
                    const lemak = d.schoolResult.nutrisiPorsiBesar.lemak || 0;
                    const kh = d.schoolResult.nutrisiPorsiBesar.kh || 0;
                    const serat = d.schoolResult.nutrisiPorsiBesar.serat || 0;

                    const beratBersih = d.schoolResult.porsiBesarItems.reduce((acc, item) => acc + item.beratBB, 0);

                    const costKecil = d.schoolResult.costPerPorsiKecil;
                    const costBesar = d.schoolResult.costPerPorsiBesar;
                    const rabHarian = d.schoolResult.subtotalBesarCost + d.schoolResult.subtotalKecilCost + d.threeBResult.subtotalBesarCost + d.threeBResult.subtotalKecilCost;

                    const isBesarOver = costBesar > 0 && costBesar > targetBudgetPorsiBesar;
                    const isKecilOver = costKecil > 0 && costKecil > targetBudgetPorsiKecil;
                    const isAnyOver = isBesarOver || isKecilOver;
                    const isAnyValid = costBesar > 0 || costKecil > 0;

                    const budgetStatus = !isAnyValid
                      ? { text: "text-slate-400 bg-slate-50", label: "N/A" }
                      : isAnyOver
                        ? { text: "text-rose-700 bg-rose-50 font-bold", label: "OVER BUDGET" }
                        : { text: "text-emerald-700 bg-emerald-50 font-bold", label: "UNDER BUDGET" };

                    // Nutrients status
                    const nEnergy = getAKGColorBadge(energi, akgEnergyRef);
                    const nProtein = getAKGColorBadge(protein, akgProteinRef);
                    const nLemak = getAKGColorBadge(lemak, akgLemakRef);
                    const nKh = getAKGColorBadge(kh, akgKhRef);
                    const nSerat = getAKGColorBadge(serat, akgSeratRef);

                    return (
                      <tr key={d.dateIso || d.dayNum} className="hover:bg-slate-50/50 transition-colors">
                        <td className="p-3 pl-4 whitespace-nowrap">
                          <span className="font-bold text-indigo-600 font-mono">H-{d.dayNum}</span>
                          <span className="block text-[11px] font-semibold text-slate-600 tabular-nums">
                            {d.shortDateLabel}
                          </span>
                        </td>
                        <td className="p-3 font-medium text-slate-800">{d.menuName || "-"}</td>
                        
                        {/* Berat Bersih */}
                        <td className="p-3 text-right font-mono font-semibold text-indigo-700">
                          {beratBersih > 0 ? `${beratBersih.toFixed(1)}g` : "-"}
                        </td>

                        {/* Energi */}
                        <td className="p-3 text-right font-mono">
                          <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] border font-semibold ${nEnergy.text}`}>
                            {energi.toFixed(0)} ({nEnergy.pct.toFixed(0)}%)
                          </span>
                        </td>

                        {/* Protein */}
                        <td className="p-3 text-right font-mono">
                          <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] border font-semibold ${nProtein.text}`}>
                            {protein.toFixed(1)}g ({nProtein.pct.toFixed(0)}%)
                          </span>
                        </td>

                        {/* Lemak */}
                        <td className="p-3 text-right font-mono">
                          <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] border font-semibold ${nLemak.text}`}>
                            {lemak.toFixed(1)}g ({nLemak.pct.toFixed(0)}%)
                          </span>
                        </td>

                        {/* KH */}
                        <td className="p-3 text-right font-mono">
                          <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] border font-semibold ${nKh.text}`}>
                            {kh.toFixed(1)}g ({nKh.pct.toFixed(0)}%)
                          </span>
                        </td>

                        {/* Serat */}
                        <td className="p-3 text-right font-mono">
                          <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] border font-semibold ${nSerat.text}`}>
                            {serat.toFixed(1)}g ({nSerat.pct.toFixed(0)}%)
                          </span>
                        </td>

                        {/* Porsi Kecil */}
                        <td className="p-3 text-right font-mono text-cyan-700 font-semibold bg-cyan-50/10">
                          {costKecil > 0 ? formatRupiah(costKecil) : "-"}
                        </td>

                        {/* Porsi Besar */}
                        <td className="p-3 text-right font-mono text-amber-700 font-semibold bg-amber-50/10">
                          {costBesar > 0 ? formatRupiah(costBesar) : "-"}
                        </td>

                        {/* RAB Harian */}
                        <td className="p-3 text-right font-mono text-indigo-900 font-extrabold bg-indigo-50/10">
                          {formatRupiah(rabHarian)}
                        </td>

                        {/* Status Budget */}
                        <td className="p-3 text-center">
                          <span className={`px-2 py-1.5 rounded-lg text-[10px] border tracking-wider uppercase font-extrabold ${budgetStatus.text}`}>
                            {budgetStatus.label}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Rekap footer */}
            <div className="p-4 bg-indigo-50/20 border-t border-slate-200 flex flex-col md:flex-row items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0"></span>
                <span className="text-xs text-slate-500 font-medium">Legend Nutrisi (% AKG):</span>
                <span className="text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200/80 px-2 py-0.5 rounded">KURANG (&lt;90%)</span>
                <span className="text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200/80 px-2 py-0.5 rounded">SESUAI (90–110%)</span>
                <span className="text-[10px] font-bold bg-rose-50 text-rose-800 border border-rose-200/80 px-2 py-0.5 rounded">LEBIH (&gt;110%)</span>
              </div>
              
              <div className="text-right">
                <span className="text-xs text-slate-500 font-semibold block">Total Proyeksi Belanja {totalDays} Hari Kerja:</span>
                <span className="text-xl font-black text-indigo-950 font-mono">{formatRupiah(grandTotalBelanja)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
