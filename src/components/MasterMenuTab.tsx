/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from "react";
import {
  HariPM,
  MasterMenu,
  MasterMenuDurationType,
  MasterMenuPlan,
  MasterMenuScheduleConfig,
  MenuItem,
  SandboxMenuCollectionItem,
  SPPGProfile,
  TKPIItem,
  UnifiedKopConfig,
  DEFAULT_UNIFIED_KOP_CONFIG,
  WorksheetChoiceItem,
} from "../types";
import { KopSuratRenderHeader, LogoCrop } from "./KopSuratConfigSection";
import AutoSignatureBlock from "./AutoSignatureBlock";
import UniformWorkingDayPanel from "./UniformWorkingDayPanel";
import SearchableTkpiDropdown from "./SearchableTkpiDropdown";
import type { WorkspaceSaveSyncProps } from "./SaveLockStatusBar";
import WordDownloadControl, { WordOrientation, WordPaperSize } from "./WordDownloadControl";
import { generateMasterMenuDocxBlob } from "../lib/wordExport";
import { readScopedWorkspaceStorage, writeScopedWorkspaceStorage } from "../lib/workspaceBackup";
import { NOTIF_MESSAGES, type NoticeTone } from "../lib/notifications";
import { computeResepNutritionSummary } from "../utils/standarResep";
import { autoExtractBahanListFromMenuItem } from "../utils/tkpiAutoMatch";
import {
  isAlergiSasaranId,
  resolveCategoryPorsiDefault,
  resolveEffectivePmSasaranList,
  getInputtedCategoriesFromPM,
  resolveSasaranPmFromTable2,
  applyPlanSasaranIdsToAllUnlockedDates,
  buildCategoryLabelFromIds,
  composeMenuName,
  computeNextPeriodStart,
  createEmptyMenuItem,
  ensureMasterMenuPlans,
  findCurrentPlanningDay,
  formatIndonesianDate,
  formatIndonesianMonthYear,
  generateScheduleDates,
  getActiveScheduleBounds,
  getDurationBadgeLabel,
  getPlanSasaranIdsForDate,
  groupDatesIntoWeeks,
  hasMenuItemContent,
  isDateLockedInList,
  normalizeMenuItem,
  parseCommaMenuComponents,
  resizeMenuDays,
  resolvePlannedDates,
  setPlanSasaranIdsForDate,
  syncMasterMenuToLegacy,
  validateDateAgainstActivePeriod,
} from "../utils/menuSchedule";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clipboard,
  Combine,
  Copy,
  Download,
  Eye,
  EyeOff,
  FlaskConical,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Lock,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
  Table2,
  Trash2,
  UtensilsCrossed,
  X,
} from "lucide-react";

interface MasterMenuTabProps {
  menu: MasterMenu;
  onChange: (updated: MasterMenu) => void;
  profile?: SPPGProfile;
  globalPlannedDates?: string[];
  globalScheduleConfig?: MasterMenuScheduleConfig;
  onProfileChange?: (updated: SPPGProfile) => void;
  harianPM?: HariPM[];
  pmSettings?: {
    porsiKecilSasaranIds?: string[];
    porsiBesarSasaranIds?: string[];
  };
  onSendToFoodCost?: (updatedMenu: MasterMenu, dates: string[]) => void;
  onNavigateToFoodCost?: () => void;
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
  isAdmin?: boolean;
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
  isFoodCostLocked?: boolean;
  saveSync?: WorkspaceSaveSyncProps;
  tkpiList?: TKPIItem[];
  onOpenInSandbox?: (payload: {
    namaMenu: string;
    items: SandboxMenuCollectionItem[];
  }) => void;
  onSyncBahanToFoodCost?: (payload: {
    planId: string;
    planTitle: string;
    dietType: MasterMenuPlan["dietType"];
    dayIndex: number;
    tanggal?: string;
    menuName: string;
    sasaranIds: string[];
    bahanList: SandboxMenuCollectionItem[];
  }) => void;
}

const DURATION_OPTIONS: { value: MasterMenuDurationType; label: string; hint: string }[] = [
  { value: "1_hari", label: "1 Hari", hint: "Harian" },
  { value: "1_minggu", label: "1 Minggu", hint: "1 Pekan" },
  { value: "2_minggu", label: "2 Minggu", hint: "2 Pekan" },
  { value: "3_minggu", label: "3 Minggu", hint: "3 Pekan" },
  { value: "4_minggu", label: "4 Minggu", hint: "4 Pekan" },
  { value: "1_bulan", label: "1 Bulan Penuh", hint: "Kalender" },
];

const MENU_COMPONENT_ROWS: {
  key: keyof Pick<MenuItem, "karbohidrat" | "laukHewani" | "laukNabati" | "sayur" | "buah" | "susu">;
  label: string;
  placeholder: string;
}[] = [
  { key: "karbohidrat", label: "Makanan Pokok", placeholder: "Nasi Putih" },
  { key: "laukHewani", label: "Lauk Hewani", placeholder: "Ayam / Telur / Ikan" },
  { key: "laukNabati", label: "Lauk Nabati", placeholder: "Tempe / Tahu" },
  { key: "sayur", label: "Sayuran", placeholder: "Tumis / Sup Sayur" },
  { key: "buah", label: "Buah", placeholder: "Pisang / Semangka / Jeruk" },
  { key: "susu", label: "Susu", placeholder: "Susu UHT / (opsional)" },
];

export default function MasterMenuTab({
  menu,
  onChange,
  profile,
  globalPlannedDates,
  globalScheduleConfig,
  onProfileChange,
  harianPM = [],
  pmSettings,
  onSendToFoodCost,
  onNavigateToFoodCost,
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
  isAdmin = false,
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
  isFoodCostLocked = false,
  saveSync,
  tkpiList = [],
  onOpenInSandbox,
  onSyncBahanToFoodCost,
}: MasterMenuTabProps) {
  const normalizedMenu = useMemo(
    () => ensureMasterMenuPlans(menu, profile?.periodeDates),
    [menu, profile?.periodeDates]
  );

  const tkpiMap = useMemo(() => {
    const map = new Map<string, TKPIItem>();
    tkpiList.forEach((t) => {
      if (t.id) map.set(t.id, t);
    });
    return map;
  }, [tkpiList]);

  const [expandedBahanKeys, setExpandedBahanKeys] = useState<Record<string, boolean>>({});
  const [tableBahanModalTarget, setTableBahanModalTarget] = useState<{
    planId: string;
    dayIndex: number;
  } | null>(null);

  const [previewPlanId, setPreviewPlanId] = useState<string | undefined>(undefined);
  const plans = normalizedMenu.plans || [];

  const scheduleConfig: MasterMenuScheduleConfig =
    globalScheduleConfig || normalizedMenu.scheduleConfig!;
  const plannedDates = useMemo(
    () =>
      globalPlannedDates && globalPlannedDates.length > 0
        ? globalPlannedDates
        : resolvePlannedDates(profile?.periodeDates, scheduleConfig),
    [globalPlannedDates, profile?.periodeDates, scheduleConfig]
  );

  const activePeriodBounds = useMemo(
    () =>
      getActiveScheduleBounds(
        globalPlannedDates && globalPlannedDates.length > 0
          ? globalPlannedDates
          : plannedDates,
        scheduleConfig
      ),
    [globalPlannedDates, plannedDates, scheduleConfig]
  );

  const totalDays = Math.max(1, plannedDates.length);
  const weekBlocks = useMemo(() => groupDatesIntoWeeks(plannedDates), [plannedDates]);

  const [selectedDay, setSelectedDay] = useState<number>(() =>
    findCurrentPlanningDay(plannedDates, todayIso)
  );
  const selectedDayRef = React.useRef<number>(selectedDay);
  selectedDayRef.current = selectedDay;
  const plannedDatesSig = plannedDates.join(",");
  const prevPlannedDatesRef = React.useRef<string[]>(plannedDates);
  const prevPlannedSigRef = React.useRef<string>(plannedDatesSig);
  const prevMenuTodayRef = React.useRef<string | undefined>(todayIso);
  useEffect(() => {
    const sigChanged = prevPlannedSigRef.current !== plannedDatesSig;
    const todayChanged = prevMenuTodayRef.current !== todayIso;
    if (!sigChanged && !todayChanged) return;
    const currentIso =
      prevPlannedDatesRef.current[selectedDayRef.current - 1] ||
      plannedDates[selectedDayRef.current - 1] ||
      "";
    prevPlannedDatesRef.current = plannedDates;
    prevPlannedSigRef.current = plannedDatesSig;
    prevMenuTodayRef.current = todayIso;
    if (currentIso && plannedDates.includes(currentIso)) {
      const mappedDay = plannedDates.indexOf(currentIso) + 1;
      if (mappedDay !== selectedDayRef.current) {
        setSelectedDay(mappedDay);
      }
      return;
    }
    setSelectedDay(findCurrentPlanningDay(plannedDates, todayIso));
  }, [plannedDatesSig, todayIso]);

  useEffect(() => {
    if (selectedDay > totalDays) {
      setSelectedDay(totalDays);
    }
  }, [totalDays, selectedDay]);

  const isDayLocked = (dayNum: number): boolean =>
    Boolean(isLockedProp) || isDateLockedInList(lockedDateKeys, plannedDates, dayNum);
  const isActiveDayLocked = isDayLocked(selectedDay);
  const isLocked = Boolean(isLockedProp) || isActiveDayLocked;

  const [viewMode, setViewMode] = useState<"table" | "cards">("table");
  const [copiedItem, setCopiedItem] = useState<{ sourceLabel: string; item: MenuItem } | null>(() => {
    try {
      const raw = readScopedWorkspaceStorage("sppg_master_menu_clipboard_v1");
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && parsed.item ? parsed : null;
    } catch {
      return null;
    }
  });
  useEffect(() => {
    try {
      if (copiedItem) {
        writeScopedWorkspaceStorage("sppg_master_menu_clipboard_v1", JSON.stringify(copiedItem));
      }
    } catch {}
  }, [copiedItem]);
  const [justPastedKey, setJustPastedKey] = useState<string | null>(null);
  const [sendFeedback, setSendFeedback] = useState<string | null>(null);
  const [sendFeedbackTone, setSendFeedbackTone] = useState<NoticeTone>("success");
  const [dateValidationError, setDateValidationError] = useState<string | null>(null);
  const [showCategoryPicker, setShowCategoryPicker] = useState<boolean>(true);
  const [hiddenPlanIds, setHiddenPlanIds] = useState<Record<string, boolean>>({});
  const [manualClearedPlanId, setManualClearedPlanId] = useState<string | null>(null);
  const [categoryViewFilter, setCategoryViewFilter] = useState<
    "all" | "standar" | "alergi"
  >("all");
  const [mergeCustomPlanTitle, setMergeCustomPlanTitle] = useState<string>("");
  const [confirmModal, setConfirmModal] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => void;
  } | null>(null);

  useEffect(() => {
    setManualClearedPlanId(null);
  }, [selectedDay]);

  useEffect(() => {
    if (isLocked) {
      setConfirmModal(null);
    } else {
      setPreviewPlanId(undefined);
    }
  }, [isLocked]);

  const kecilSettingIds = pmSettings?.porsiKecilSasaranIds;
  const besarSettingIds = pmSettings?.porsiBesarSasaranIds;
  const sharedPortionIds = useMemo(() => {
    if (!Array.isArray(kecilSettingIds) || !Array.isArray(besarSettingIds)) return ["sampel"];
    return Array.from(
      new Set([
        "sampel",
        ...kecilSettingIds.filter((id) => besarSettingIds.includes(id)),
      ])
    );
  }, [kecilSettingIds, besarSettingIds]);

  const getMasterSasaranPorsi = (sId: string): "besar" | "kecil" =>
    resolveCategoryPorsiDefault(sId, kecilSettingIds, besarSettingIds);

  const getSasaranListForDay = (dayNum: number) =>
    resolveEffectivePmSasaranList(harianPM, dayNum);

  const availableCategoriesForDay = useMemo(
    () => getInputtedCategoriesFromPM(resolveEffectivePmSasaranList(harianPM, selectedDay)),
    [harianPM, selectedDay]
  );

  const standarAvailable = useMemo(
    () => availableCategoriesForDay.filter((c) => !c.isAlergi),
    [availableCategoriesForDay]
  );

  const alergiAvailable = useMemo(
    () => availableCategoriesForDay.filter((c) => !!c.isAlergi),
    [availableCategoriesForDay]
  );

  const getMasterSasaranPmCount = (
    sId: string,
    forceAlergi?: boolean,
    dayNum: number = selectedDay
  ): number =>
    resolveSasaranPmFromTable2(
      getSasaranListForDay(dayNum),
      sId,
      undefined,
      forceAlergi,
      sharedPortionIds
    );

  const getEffectivePlanSasaranIds = (
    plan: MasterMenuPlan | undefined,
    dayNum: number = selectedDay
  ): string[] => {
    if (!plan) return [];
    const dayAvailableIds = new Set(
      getInputtedCategoriesFromPM(resolveEffectivePmSasaranList(harianPM, dayNum)).map((c) => c.id)
    );
    const rawIds = getPlanSasaranIdsForDate(plan, plannedDates, dayNum);
    const isAlergiPlan = plan.dietType === "Alergi";
    const normalized: string[] = [];
    rawIds.forEach((rawId) => {
      const canonical = isAlergiPlan && !isAlergiSasaranId(rawId) ? `alergi_${rawId}` : rawId;
      if (dayAvailableIds.has(canonical) && !normalized.includes(canonical)) {
        normalized.push(canonical);
      }
    });
    return normalized;
  };

  const visiblePlans = useMemo(() => {
    if (availableCategoriesForDay.length === 0) return [];
    return plans.filter(
      (p) =>
        getEffectivePlanSasaranIds(p, selectedDay).length > 0 ||
        p.id === manualClearedPlanId
    );
  }, [plans, availableCategoriesForDay, selectedDay, harianPM, plannedDates, manualClearedPlanId]);

  const effectiveActivePlanId = isLocked
    ? previewPlanId || normalizedMenu.activePlanId
    : normalizedMenu.activePlanId;
  const activePlan =
    visiblePlans.find((p) => p.id === effectiveActivePlanId) ||
    visiblePlans[0] ||
    (availableCategoriesForDay.length > 0 ? plans[0] : undefined);

  const filledDayNumbers = useMemo(() => {
    const sourcePlans = visiblePlans.length > 0 ? visiblePlans : plans;
    const filled: number[] = [];
    for (let d = 1; d <= totalDays; d++) {
      const idx = d - 1;
      const hasAnyDish = sourcePlans.some((plan) => {
        const item = normalizeMenuItem(plan.days[idx]);
        return Boolean(
          (item.namaMenu || "").trim() ||
            (item.karbohidrat || "").trim() ||
            (item.laukHewani || "").trim() ||
            (item.laukNabati || "").trim() ||
            (item.sayur || "").trim() ||
            (item.buah || "").trim() ||
            (item.susu || "").trim()
        );
      });
      if (hasAnyDish) filled.push(d);
    }
    return filled;
  }, [visiblePlans, plans, totalDays]);

  useEffect(() => {
    if (!onWorksheetChoicesChange) return;
    const choices: WorksheetChoiceItem[] = visiblePlans.map((plan, idx) => ({
      id: `menu-plan-${plan.id}`,
      label: plan.title || `Master Menu ${idx + 1}`,
      badge: plan.dietType === "Alergi" ? "ALERGI" : "STANDAR",
      dotColor: plan.dietType === "Alergi" ? "bg-orange-500" : "bg-emerald-600",
      isActive: activePlan?.id === plan.id,
      targetDomId:
        viewMode === "cards"
          ? `master-plan-cards-${plan.id}`
          : `master-plan-section-${plan.id}`,
    }));
    onWorksheetChoicesChange(choices);
  }, [onWorksheetChoicesChange, visiblePlans, activePlan?.id, viewMode]);

  const getPlanTotalPm = (plan: MasterMenuPlan, dayNum: number = selectedDay): number => {
    const isAlergiPlan = plan.dietType === "Alergi";
    const dayIds = getEffectivePlanSasaranIds(plan, dayNum);
    return dayIds.reduce(
      (sum, sId) =>
        sum + getMasterSasaranPmCount(sId, isAlergiPlan && !isAlergiSasaranId(sId), dayNum),
      0
    );
  };

  const activePlanSasaranIds = activePlan
    ? getEffectivePlanSasaranIds(activePlan, selectedDay)
    : [];

  // Sync KOP defaults when profile updates and no custom KOP line exists (only when unlocked)
  useEffect(() => {
    if (profile && !profile.isLocked) {
      if (!kopLine3?.trim() && profile.namaLembaga) {
        setKopLine3(profile.namaLembaga);
      }
      if (!kopLine4?.trim() && profile.alamat) {
        setKopLine4(`Alamat : ${profile.alamat}`);
      }
    }
  }, [profile, kopLine3, kopLine4]);

  const ensureUnlocked = (): boolean => {
    if (!isLocked) return true;
    setSendFeedback(
      `Tanggal Hari ${selectedDay} sedang terkunci. Klik "Terkunci (H-${selectedDay}) · Buka Kunci" atau pilih tanggal lain yang belum dikunci.`
    );
    return false;
  };

  const ensureDayUnlocked = (dayNum: number): boolean => {
    if (!isDayLocked(dayNum)) return true;
    setSendFeedback(
      `Tanggal Hari ${dayNum} sedang terkunci. Buka kunci Hari ${dayNum} di panel atas terlebih dahulu jika ingin mengubah menu tanggal ini.`
    );
    return false;
  };

  const validateDayDateInActivePeriod = (dayNum: number): boolean => {
    const rawDate = (plannedDates[dayNum - 1] || "").trim();
    const res = validateDateAgainstActivePeriod(
      rawDate,
      globalPlannedDates && globalPlannedDates.length > 0 ? globalPlannedDates : plannedDates,
      scheduleConfig,
      {
        fieldLabel: `Tanggal Master Menu Hari Ke-${dayNum}`,
      }
    );
    if (!res.valid) {
      setDateValidationError(
        res.error ||
          `Tanggal Hari Ke-${dayNum} berada di luar periode perencanaan aktif Global Schedule Control Bar (${activePeriodBounds.periodLabel}).`
      );
      return false;
    }
    setDateValidationError(null);
    return true;
  };

  const commitMenuUpdate = (nextMenu: MasterMenu, bypassActiveDayLock = false) => {
    if (!bypassActiveDayLock && !ensureUnlocked()) return;
    if (isLockedProp) return;
    const synced = syncMasterMenuToLegacy(nextMenu);
    onChange(synced);
  };

  const updateActivePlan = (updater: (plan: MasterMenuPlan) => MasterMenuPlan) => {
    if (!activePlan) return;
    const nextPlans = plans.map((p) => (p.id === activePlan.id ? updater(p) : p));
    commitMenuUpdate({
      ...normalizedMenu,
      plans: nextPlans,
    });
  };

  const handleSelectPlan = (planId: string) => {
    if (isLocked) {
      setPreviewPlanId(planId);
    } else {
      commitMenuUpdate({
        ...normalizedMenu,
        activePlanId: planId,
      });
    }
    const targetId =
      viewMode === "cards"
        ? `master-plan-cards-${planId}`
        : `master-plan-section-${planId}`;
    setTimeout(() => {
      document.getElementById(targetId)?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 60);
  };

  const toggleHidePlan = (planId: string) => {
    setHiddenPlanIds((prev) => ({
      ...prev,
      [planId]: !prev[planId],
    }));
  };

  const handleAddPlan = () => {
    if (!ensureUnlocked()) return;
    if (availableCategoriesForDay.length === 0) {
      setSendFeedback(
        "Belum ada kategori dengan Penerima Manfaat > 0 di Tabel 2. Input jumlah Penerima Manfaat terlebih dahulu sebelum membuat paket menu."
      );
      return;
    }
    const newId = `plan_${Date.now()}`;
    const firstCat = availableCategoriesForDay[0];
    const initialSasaranIds = firstCat ? [firstCat.id] : [];
    const newPlan: MasterMenuPlan = {
      id: newId,
      title: firstCat ? firstCat.label : `Paket Menu ${visiblePlans.length + 1}`,
      sasaranIds: initialSasaranIds,
      dietType: firstCat?.isAlergi ? "Alergi" : "Standar",
      days: Array.from({ length: totalDays }, () => createEmptyMenuItem()),
    };
    setManualClearedPlanId(null);
    commitMenuUpdate({
      ...normalizedMenu,
      plans: [...plans, newPlan],
      activePlanId: newId,
    });
  };

  const handleDuplicatePlan = () => {
    if (!ensureUnlocked()) return;
    if (!activePlan) return;
    const newId = `plan_${Date.now()}`;
    const clonedPlan: MasterMenuPlan = {
      ...activePlan,
      id: newId,
      title: `${activePlan.title} (Salinan)`,
      sasaranIds: [...activePlanSasaranIds],
      sasaranIdsByDate: activePlan.sasaranIdsByDate
        ? Object.fromEntries(
            Object.entries(activePlan.sasaranIdsByDate).map(([k, v]) => [
              k,
              Array.isArray(v) ? [...v] : [],
            ])
          )
        : undefined,
      daysByDate: activePlan.daysByDate
        ? Object.fromEntries(
            Object.keys(activePlan.daysByDate).map((k) => [
              k,
              { ...activePlan.daysByDate![k] },
            ])
          )
        : undefined,
      days: activePlan.days.map((d) => ({ ...d })),
    };
    commitMenuUpdate({
      ...normalizedMenu,
      plans: [...plans, clonedPlan],
      activePlanId: newId,
    });
  };

  const handleDeleteActivePlan = () => {
    if (!ensureUnlocked()) return;
    if (!activePlan || plans.length <= 1) return;
    const hasLockedDates = plannedDates.some((_, idx) =>
      isDateLockedInList(lockedDateKeys, plannedDates, idx + 1)
    );
    if (hasLockedDates) {
      setSendFeedback(
        "Paket Master Menu tidak dapat dihapus karena ada tanggal perencanaan yang sudah dikunci."
      );
      return;
    }
    setConfirmModal({
      title: "Hapus Paket Master Menu?",
      message: `Paket "${activePlan.title}" akan dihapus beserta seluruh menu hariannya. Tindakan ini tidak dapat dibatalkan.`,
      confirmLabel: "Ya, Hapus Paket",
      onConfirm: () => {
        const remaining = plans.filter((p) => p.id !== activePlan.id);
        commitMenuUpdate({
          ...normalizedMenu,
          plans: remaining,
          activePlanId: remaining[0]?.id,
        });
        setConfirmModal(null);
      },
    });
  };

  const handleToggleSasaran = (sasaranId: string) => {
    if (!ensureUnlocked()) return;
    if (!validateDayDateInActivePeriod(selectedDay)) return;
    if (!activePlan) return;
    const currentDayIds = getEffectivePlanSasaranIds(activePlan, selectedDay);
    const exists = currentDayIds.includes(sasaranId);
    const nextIds = exists
      ? currentDayIds.filter((id) => id !== sasaranId)
      : [...currentDayIds, sasaranId];

    if (nextIds.length > 0 && manualClearedPlanId === activePlan.id) {
      setManualClearedPlanId(null);
    }

    // If current title still equals the previous auto-label, keep it cleanly updated
    const prevAuto = buildCategoryLabelFromIds(currentDayIds);
    const shouldAutoUpdateTitle =
      !activePlan.title || activePlan.title === prevAuto || activePlan.title === "BELUM ADA KATEGORI";

    updateActivePlan((p) => {
      const updatedPlan = setPlanSasaranIdsForDate(
        p,
        plannedDates,
        selectedDay,
        nextIds,
        totalDays,
        lockedDateKeys
      );
      return {
        ...updatedPlan,
        title: shouldAutoUpdateTitle ? buildCategoryLabelFromIds(nextIds) : updatedPlan.title,
      };
    });
  };

  const handleApplyCategoriesToAllDays = () => {
    if (!ensureUnlocked()) return;
    const result = applyPlanSasaranIdsToAllUnlockedDates(
      plans,
      plannedDates,
      selectedDay,
      totalDays,
      lockedDateKeys
    );
    commitMenuUpdate({
      ...normalizedMenu,
      plans: result.plans,
    });
    setSendFeedback(
      result.skippedLockedCount > 0
        ? `Pemilihan kategori Hari Ke-${selectedDay} telah diterapkan ke ${result.appliedDaysCount} hari yang belum dikunci (${result.skippedLockedCount} hari terkunci dilewati agar tetap terlindungi).`
        : `Pemilihan kategori Hari Ke-${selectedDay} berhasil diterapkan ke semua ${result.appliedDaysCount} hari perencanaan.`
    );
  };

  const updatePlanById = (planId: string, updater: (plan: MasterMenuPlan) => MasterMenuPlan) => {
    const nextPlans = plans.map((p) => (p.id === planId ? updater(p) : p));
    commitMenuUpdate({
      ...normalizedMenu,
      plans: nextPlans,
    });
  };

  const handlePlanDayFieldChange = (
    planId: string,
    dayIndex: number,
    field: keyof MenuItem,
    value: string
  ) => {
    if (!ensureDayUnlocked(dayIndex + 1)) return;
    if (!validateDayDateInActivePeriod(dayIndex + 1)) return;
    const targetPlan = plans.find((p) => p.id === planId);
    if (!targetPlan) return;
    const nextDays = resizeMenuDays(targetPlan.days, totalDays);
    const current = normalizeMenuItem(nextDays[dayIndex]);
    const updatedItem: MenuItem = {
      ...current,
      [field]: value,
    };

    if (field === "namaMenu") {
      const otherComponentsEmpty =
        !(current.laukHewani || "").trim() &&
        !(current.laukNabati || "").trim() &&
        !(current.sayur || "").trim() &&
        !(current.buah || "").trim() &&
        !(current.susu || "").trim();
      const prevParsed = parseCommaMenuComponents(current.namaMenu || "");
      const componentsMatchPrevNama =
        (current.karbohidrat || "").trim() === prevParsed.karbohidrat &&
        (current.laukHewani || "").trim() === prevParsed.laukHewani &&
        (current.laukNabati || "").trim() === prevParsed.laukNabati &&
        (current.sayur || "").trim() === prevParsed.sayur &&
        (current.buah || "").trim() === prevParsed.buah &&
        (current.susu || "").trim() === prevParsed.susu;

      if (
        value.includes(",") ||
        (current.namaMenu || "").includes(",") ||
        otherComponentsEmpty ||
        componentsMatchPrevNama
      ) {
        const parsed = parseCommaMenuComponents(value);
        updatedItem.karbohidrat = parsed.karbohidrat;
        updatedItem.laukHewani = parsed.laukHewani;
        updatedItem.laukNabati = parsed.laukNabati;
        updatedItem.sayur = parsed.sayur;
        updatedItem.buah = parsed.buah;
        updatedItem.susu = parsed.susu;
        updatedItem.buahSusu = parsed.buahSusu;
      }
    } else if (field === "buah" || field === "susu") {
      const buahVal = field === "buah" ? value : updatedItem.buah || "";
      const susuVal = field === "susu" ? value : updatedItem.susu || "";
      updatedItem.buahSusu = [buahVal.trim(), susuVal.trim()].filter(Boolean).join(" + ");
    }

    nextDays[dayIndex] = updatedItem;
    const dateKey = (plannedDates[dayIndex] || "").trim();
    const nextDaysByDate: Record<string, MenuItem> = { ...(targetPlan.daysByDate || {}) };
    if (/^\d{4}-\d{2}-\d{2}/.test(dateKey)) {
      if (hasMenuItemContent(updatedItem)) {
        nextDaysByDate[dateKey] = updatedItem;
      } else {
        delete nextDaysByDate[dateKey];
      }
    }
    const nextPlans = plans.map((p) =>
      p.id === planId ? { ...p, days: nextDays, daysByDate: nextDaysByDate } : p
    );
    commitMenuUpdate({ ...normalizedMenu, plans: nextPlans }, true);
  };

  const commitPlanDayBahanList = (
    planId: string,
    dayIndex: number,
    nextBahanList: SandboxMenuCollectionItem[]
  ) => {
    if (!ensureDayUnlocked(dayIndex + 1)) return;
    if (!validateDayDateInActivePeriod(dayIndex + 1)) return;
    const targetPlan = plans.find((p) => p.id === planId);
    if (!targetPlan) return;
    const nextDays = resizeMenuDays(targetPlan.days, totalDays);
    const current = normalizeMenuItem(nextDays[dayIndex]);
    const updatedItem: MenuItem = {
      ...current,
      bahanList: nextBahanList.length > 0 ? nextBahanList : undefined,
    };
    nextDays[dayIndex] = updatedItem;
    const dateKey = (plannedDates[dayIndex] || "").trim();
    const nextDaysByDate: Record<string, MenuItem> = { ...(targetPlan.daysByDate || {}) };
    if (/^\d{4}-\d{2}-\d{2}/.test(dateKey)) {
      if (hasMenuItemContent(updatedItem)) {
        nextDaysByDate[dateKey] = updatedItem;
      } else {
        delete nextDaysByDate[dateKey];
      }
    }
    const nextPlans = plans.map((p) =>
      p.id === planId ? { ...p, days: nextDays, daysByDate: nextDaysByDate } : p
    );
    commitMenuUpdate({ ...normalizedMenu, plans: nextPlans }, true);
    if (onSyncBahanToFoodCost) {
      const daySasaranIds = getPlanSasaranIdsForDate(targetPlan, plannedDates, dayIndex + 1);
      onSyncBahanToFoodCost({
        planId: targetPlan.id,
        planTitle: targetPlan.title,
        dietType: targetPlan.dietType,
        dayIndex,
        tanggal: /^\d{4}-\d{2}-\d{2}/.test(dateKey) ? dateKey : undefined,
        menuName: composeMenuName(updatedItem),
        sasaranIds: daySasaranIds,
        bahanList: nextBahanList,
      });
    }
  };

  const SATUAN_PO_OPTIONS = ["Kg", "Rak", "Pcs", "Cetakan", "Gen", "Liter", "Sisir"] as const;

  const handleAddBahanRow = (plan: MasterMenuPlan, dayIndex: number) => {
    if (!ensureDayUnlocked(dayIndex + 1)) return;
    if (!validateDayDateInActivePeriod(dayIndex + 1)) return;
    const curItem = getPlanDayMenuItem(plan, dayIndex);
    const curList = curItem.bahanList || [];
    const newRow: SandboxMenuCollectionItem = {
      id: `mm_bh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      tkpiId: "",
      namaBahan: "",
      beratBB: 50,
      urt: "",
      hargaSatuan: 0,
      bdd: 100,
      formula: "kg",
    };
    setExpandedBahanKeys((prev) => ({
      ...prev,
      [`${plan.id}:${dayIndex}`]: true,
    }));
    commitPlanDayBahanList(plan.id, dayIndex, [...curList, newRow]);
  };

  const handleUpdateBahanRow = (
    plan: MasterMenuPlan,
    dayIndex: number,
    rowId: string,
    patch: Partial<SandboxMenuCollectionItem>
  ) => {
    const curItem = getPlanDayMenuItem(plan, dayIndex);
    const curList = curItem.bahanList || [];
    const nextList = curList.map((row) => {
      if (row.id !== rowId) return row;
      const merged = { ...row, ...patch };
      if (patch.tkpiId !== undefined) {
        const tkpi = tkpiMap.get(patch.tkpiId);
        if (tkpi) {
          merged.namaBahan = tkpi.nama || patch.tkpiId;
          merged.bdd = tkpi.bdd ?? 100;
        }
      }
      return merged;
    });
    commitPlanDayBahanList(plan.id, dayIndex, nextList);
  };

  const handleRemoveBahanRow = (
    plan: MasterMenuPlan,
    dayIndex: number,
    rowId: string
  ) => {
    const curItem = getPlanDayMenuItem(plan, dayIndex);
    const curList = curItem.bahanList || [];
    commitPlanDayBahanList(
      plan.id,
      dayIndex,
      curList.filter((row) => row.id !== rowId)
    );
  };

  const handleAutoExtractBahan = (plan: MasterMenuPlan, dayIndex: number) => {
    if (!ensureDayUnlocked(dayIndex + 1)) return;
    if (!validateDayDateInActivePeriod(dayIndex + 1)) return;
    if (tkpiList.length === 0) {
      setSendFeedback("Data TKPI belum tersedia untuk menguraikan bahan otomatis.");
      return;
    }
    const curItem = getPlanDayMenuItem(plan, dayIndex);
    const curList = curItem.bahanList || [];
    const result = autoExtractBahanListFromMenuItem(curItem, tkpiList, curList);
    setExpandedBahanKeys((prev) => ({
      ...prev,
      [`${plan.id}:${dayIndex}`]: true,
    }));
    if (result.addedCount > 0) {
      commitPlanDayBahanList(plan.id, dayIndex, result.items);
      const unmatchedNote =
        result.unmatchedPhrases.length > 0
          ? ` (${result.unmatchedPhrases.length} frasa belum cocok: ${result.unmatchedPhrases.slice(0, 3).join(", ")})`
          : "";
      setSendFeedback(
        `${result.addedCount} bahan makanan otomatis diuraikan dari menu "${composeMenuName(curItem).trim() || `Menu ${dayIndex + 1}`}". Silakan sesuaikan BB (gram) bila perlu.${unmatchedNote}`
      );
    } else if (result.matchedCount > 0) {
      setSendFeedback(
        "Semua bahan yang terdeteksi dari menu ini sudah ada dalam daftar bahan."
      );
    } else if (result.unmatchedPhrases.length > 0) {
      setSendFeedback(
        `Belum menemukan kecocokan TKPI untuk: ${result.unmatchedPhrases.slice(0, 4).join(", ")}. Tambahkan bahan manual via "+ Bahan".`
      );
    } else {
      setSendFeedback(
        "Ketik nama menu atau komponen menu terlebih dahulu (pisahkan dengan koma) agar dapat diuraikan otomatis."
      );
    }
  };

  const renderInlineBahanEditor = (
    plan: MasterMenuPlan,
    dayIndex: number,
    item: MenuItem,
    dayCardLocked: boolean
  ) => {
    const list = item.bahanList || [];
    const summary = computeResepNutritionSummary(list, tkpiMap);
    const totalBB = list.reduce((acc, r) => acc + (Number(r.beratBB) || 0), 0);
    const menuLabel = composeMenuName(item).trim() || `Menu ${dayIndex + 1}`;
    const datalistId = "mm-satuan-po-options";

    return (
      <div className="space-y-2.5">
        <datalist id={datalistId}>
          {SATUAN_PO_OPTIONS.map((opt) => (
            <option key={opt} value={opt} />
          ))}
        </datalist>
        {list.length === 0 ? (
          <div className="text-[11px] text-slate-400 italic bg-slate-50/70 border border-dashed border-slate-200 rounded-lg px-3 py-3 text-center">
            Belum ada bahan makanan TKPI ditambahkan. Klik <strong>Uraikan Otomatis</strong> atau <strong>Tambah Bahan (TKPI)</strong>.
          </div>
        ) : (
          <div className="border border-slate-200 rounded-lg overflow-x-auto bg-white">
            <table className="w-full text-[11px] border-collapse">
              <thead>
                <tr className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                  <th className="py-2 px-2 text-center w-8 border-r border-slate-200/70">No</th>
                  <th className="py-2 px-2.5 text-left min-w-[220px] border-r border-slate-200/70">
                    Uraian Bahan Makanan (TKPI)
                  </th>
                  <th className="py-2 px-2 text-right w-20 border-r border-slate-200/70">BB (g)</th>
                  <th className="py-2 px-2 text-left w-36 min-w-[130px] border-r border-slate-200/70">
                    Satuan PO Bahan Baku
                  </th>
                  <th className="py-2 px-2 text-right w-28 border-r border-slate-200/70">
                    Harga Satuan
                  </th>
                  {!dayCardLocked && (
                    <th className="py-2 px-1.5 text-center w-9">Aksi</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {list.map((row, rIdx) => {
                  return (
                    <tr key={row.id || rIdx} className="hover:bg-slate-50/70">
                      <td className="py-1.5 px-2 text-center font-semibold text-slate-400 tabular-nums border-r border-slate-100">
                        {rIdx + 1}
                      </td>
                      <td className="py-1 px-1.5 border-r border-slate-100 min-w-[220px]">
                        <SearchableTkpiDropdown
                          minimal
                          tkpiList={tkpiList}
                          selectedValue={row.tkpiId}
                          onChange={(tkpiId) =>
                            handleUpdateBahanRow(plan, dayIndex, row.id, { tkpiId })
                          }
                        />
                      </td>
                      <td className="py-1 px-1.5 border-r border-slate-100">
                        <input
                          type="number"
                          min={0}
                          step="any"
                          disabled={dayCardLocked}
                          value={row.beratBB === 0 ? "" : row.beratBB}
                          onChange={(e) =>
                            handleUpdateBahanRow(plan, dayIndex, row.id, {
                              beratBB: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          placeholder="0"
                          className="w-full px-1.5 py-1 bg-white border border-slate-200 rounded text-[11px] font-semibold text-slate-800 text-right tabular-nums focus:outline-none focus:ring-1 focus:ring-indigo-500"
                        />
                      </td>
                      <td className="py-1 px-1.5 border-r border-slate-100">
                        <input
                          type="text"
                          list={datalistId}
                          disabled={dayCardLocked}
                          value={row.urt || ""}
                          onChange={(e) =>
                            handleUpdateBahanRow(plan, dayIndex, row.id, {
                              urt: e.target.value,
                            })
                          }
                          placeholder="Kg / Rak / Pcs..."
                          className="w-full px-1.5 py-1 bg-white border border-slate-200 rounded text-[11px] text-slate-700 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                        />
                      </td>
                      <td className="py-1 px-1.5 border-r border-slate-100">
                        <input
                          type="number"
                          min={0}
                          step={500}
                          disabled={dayCardLocked}
                          value={row.hargaSatuan ? row.hargaSatuan : ""}
                          onChange={(e) =>
                            handleUpdateBahanRow(plan, dayIndex, row.id, {
                              hargaSatuan: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          placeholder=""
                          className="w-full px-1.5 py-1 bg-white border border-slate-200 rounded text-[11px] text-slate-700 text-right tabular-nums focus:outline-none focus:ring-1 focus:ring-indigo-500"
                        />
                      </td>
                      {!dayCardLocked && (
                        <td className="py-1 px-1 text-center">
                          <button
                            type="button"
                            onClick={() => handleRemoveBahanRow(plan, dayIndex, row.id)}
                            className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                            title="Hapus bahan"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-emerald-50/60 border-t border-emerald-200/80 font-bold text-slate-800 text-[11px] tabular-nums">
                  <td colSpan={2} className="py-1.5 px-2.5 text-right border-r border-emerald-200/60">
                    Total
                  </td>
                  <td className="py-1.5 px-2 text-right border-r border-emerald-200/60">
                    {totalBB.toFixed(1)} g
                  </td>
                  <td colSpan={2} className="py-1.5 px-2 text-[10px] font-medium text-slate-600 border-r border-emerald-200/60">
                    P {summary.protein.toFixed(1)}g · L {summary.lemak.toFixed(1)}g · KH {summary.kh.toFixed(1)}g
                    {summary.estHargaPorsi > 0 && (
                      <span className="ml-2 font-bold text-emerald-800">
                        · Rp {summary.estHargaPorsi.toLocaleString("id-ID")}/porsi
                      </span>
                    )}
                  </td>
                  {!dayCardLocked && <td />}
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          {!dayCardLocked && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleAutoExtractBahan(plan, dayIndex)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-[11px] font-semibold cursor-pointer"
                title="Uraikan nama menu menjadi daftar bahan makanan TKPI secara otomatis"
              >
                <Sparkles className="w-3 h-3" />
                Uraikan Otomatis
              </button>
              <button
                type="button"
                onClick={() => handleAddBahanRow(plan, dayIndex)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 text-[11px] font-semibold cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                Tambah Bahan (TKPI)
              </button>
              {onSyncBahanToFoodCost && list.length > 0 && (
                <span className="text-[10px] font-medium text-emerald-700 pl-1">
                  · Tersinkron otomatis ke tabel Food Cost
                </span>
              )}
            </div>
          )}
          {onOpenInSandbox && list.length > 0 && (
            <button
              type="button"
              onClick={() =>
                onOpenInSandbox({
                  namaMenu: menuLabel,
                  items: list,
                })
              }
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-semibold cursor-pointer"
              title="Buka & analisis di Sandbox Gizi"
            >
              <FlaskConical className="w-3 h-3" />
              Sandbox Gizi
            </button>
          )}
        </div>
      </div>
    );
  };

  const getPlanDayMenuItem = (plan: MasterMenuPlan, dayIndex: number): MenuItem =>
    normalizeMenuItem(plan.days[dayIndex]);

  const handleExportWord = async (pSize: WordPaperSize, orient: WordOrientation) => {
    setPaperSize(pSize);
    const activeVisible = visiblePlans.filter((p) => !hiddenPlanIds[p.id]);
    const exportPlans =
      activeVisible.length > 0 ? activeVisible : visiblePlans.length > 0 ? visiblePlans : plans;
    const planTotals: Record<string, number> = {};
    exportPlans.forEach((p) => {
      planTotals[p.id] = getPlanTotalPm(p);
    });
    const durationLabel =
      DURATION_OPTIONS.find((o) => o.value === scheduleConfig.durationType)?.label ||
      getDurationBadgeLabel(scheduleConfig.durationType, plannedDates.length);

    return await generateMasterMenuDocxBlob({
      plans: exportPlans,
      weekBlocks,
      plannedDates,
      durationLabel,
      workDaysPerWeek: scheduleConfig.workDaysPerWeek,
      planTotals,
      profile,
      kopLines: [kopLine1, kopLine2, kopLine3, kopLine4],
      leftLogo,
      rightLogo,
      kopConfig,
      paperSize: pSize,
      orientation: orient,
    });
  };

  const handleCopyDay = (plan: MasterMenuPlan, dayIdx: number) => {
    const item = getPlanDayMenuItem(plan, dayIdx);
    setCopiedItem({
      sourceLabel: `${plan.title || "Menu"} • Hari ${dayIdx + 1}`,
      item: { ...item },
    });
  };

  const handlePasteDay = (planId: string, dayIdx: number) => {
    if (!ensureDayUnlocked(dayIdx + 1)) return;
    if (!validateDayDateInActivePeriod(dayIdx + 1)) return;
    if (!copiedItem) return;
    const targetPlan = plans.find((p) => p.id === planId);
    if (!targetPlan) return;
    const nextDays = resizeMenuDays(targetPlan.days, totalDays);
    const pastedItem: MenuItem = {
      ...normalizeMenuItem(copiedItem.item),
      ...(Array.isArray(copiedItem.item.bahanList) && copiedItem.item.bahanList.length > 0
        ? {
            bahanList: copiedItem.item.bahanList.map((b) => ({
              ...b,
              id: `mm_bh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            })),
          }
        : {}),
    };
    nextDays[dayIdx] = pastedItem;
    const dateKey = (plannedDates[dayIdx] || "").trim();
    const nextDaysByDate: Record<string, MenuItem> = { ...(targetPlan.daysByDate || {}) };
    if (/^\d{4}-\d{2}-\d{2}/.test(dateKey)) {
      if (hasMenuItemContent(pastedItem)) {
        nextDaysByDate[dateKey] = pastedItem;
      } else {
        delete nextDaysByDate[dateKey];
      }
    }
    const nextPlans = plans.map((p) =>
      p.id === planId ? { ...p, days: nextDays, daysByDate: nextDaysByDate } : p
    );
    commitMenuUpdate({ ...normalizedMenu, plans: nextPlans }, true);
    const pasteKey = `${planId}:${dayIdx}`;
    setJustPastedKey(pasteKey);
    setTimeout(() => setJustPastedKey((cur) => (cur === pasteKey ? null : cur)), 1500);
  };

  const handleResetDay = (plan: MasterMenuPlan, dayIdx: number) => {
    if (!ensureDayUnlocked(dayIdx + 1)) return;
    if (!validateDayDateInActivePeriod(dayIdx + 1)) return;
    setConfirmModal({
      title: `Kosongkan Menu Hari Ke-${dayIdx + 1}?`,
      message: `Seluruh isian Makanan Pokok, Lauk, Sayuran, Buah, dan Susu pada Hari Ke-${dayIdx + 1} (${formatIndonesianDate(plannedDates[dayIdx]) || ""}) untuk paket "${plan.title}" akan dikosongkan.`,
      confirmLabel: "Kosongkan Hari Ini",
      onConfirm: () => {
        const nextDays = resizeMenuDays(plan.days, totalDays);
        nextDays[dayIdx] = createEmptyMenuItem();
        const dateKey = (plannedDates[dayIdx] || "").trim();
        const nextDaysByDate: Record<string, MenuItem> = { ...(plan.daysByDate || {}) };
        if (/^\d{4}-\d{2}-\d{2}/.test(dateKey)) {
          delete nextDaysByDate[dateKey];
        }
        const nextPlans = plans.map((p) =>
          p.id === plan.id ? { ...p, days: nextDays, daysByDate: nextDaysByDate } : p
        );
        commitMenuUpdate({ ...normalizedMenu, plans: nextPlans }, true);
        setConfirmModal(null);
      },
    });
  };

  const handleResetPlanDays = (plan: MasterMenuPlan) => {
    if (!ensureUnlocked()) return;
    setConfirmModal({
      title: `Reset Semua ${totalDays} Hari pada Paket "${plan.title}"?`,
      message: `Seluruh isian menu (${totalDays} hari) pada paket "${plan.title}" (kecuali hari yang terkunci) akan dikosongkan.`,
      confirmLabel: "Ya, Reset Paket Ini",
      onConfirm: () => {
        const existingDays = resizeMenuDays(plan.days, totalDays);
        const nextDaysByDate: Record<string, MenuItem> = { ...(plan.daysByDate || {}) };
        const nextDays = existingDays.map((dItem, dIdx) => {
          if (isDayLocked(dIdx + 1)) return dItem;
          const dateKey = (plannedDates[dIdx] || "").trim();
          if (/^\d{4}-\d{2}-\d{2}/.test(dateKey)) {
            delete nextDaysByDate[dateKey];
          }
          return createEmptyMenuItem();
        });
        const nextPlans = plans.map((p) =>
          p.id === plan.id ? { ...p, days: nextDays, daysByDate: nextDaysByDate } : p
        );
        commitMenuUpdate({ ...normalizedMenu, plans: nextPlans }, true);
        setConfirmModal(null);
      },
    });
  };

  const handleResetActivePlanDays = () => {
    if (!ensureUnlocked()) return;
    if (!activePlan) return;
    handleResetPlanDays(activePlan);
  };

  const handleSendMenuToFoodCost = async () => {
    if (isFoodCostLocked) {
      setSendFeedbackTone("error");
      setSendFeedback(
        "Panel Food Cost sedang terkunci konfirmasi. Buka kunci di panel Food Cost terlebih dahulu jika ingin menyinkronkan menu dari Master Menu."
      );
      return;
    }

    for (let i = 0; i < plannedDates.length; i++) {
      const check = validateDateAgainstActivePeriod(
        plannedDates[i] || "",
        globalPlannedDates && globalPlannedDates.length > 0 ? globalPlannedDates : plannedDates,
        scheduleConfig,
        { fieldLabel: `Tanggal Master Menu Hari Ke-${i + 1}` }
      );
      if (!check.valid) {
        setDateValidationError(
          check.error ||
            `Sinkronisasi dibatalkan: Tanggal Hari Ke-${i + 1} berada di luar periode perencanaan aktif Global Schedule Control Bar (${activePeriodBounds.periodLabel}).`
        );
        return;
      }
    }
    setDateValidationError(null);
    setSendFeedbackTone("info");
    setSendFeedback(NOTIF_MESSAGES.PROFILE_MENU_SAVING);

    try {
      const syncedMenu = syncMasterMenuToLegacy({
        ...normalizedMenu,
        lastSentAt: new Date().toISOString(),
      });
      if (!isLocked) {
        onChange(syncedMenu);

        if (onProfileChange && profile && !profile.isLocked && !profile.panelLocks?.schedule) {
          const nextPeriodStart = computeNextPeriodStart(
            plannedDates,
            scheduleConfig.workDaysPerWeek
          );
          onProfileChange({
            ...profile,
            periodeDates: plannedDates,
            awalPeriodeBerikutnya: nextPeriodStart || profile.awalPeriodeBerikutnya,
          });
        }
      }

      if (onSendToFoodCost) {
        onSendToFoodCost(syncedMenu, plannedDates);
      }

      let ok: boolean | void = true;
      if (saveSync?.onSaveNow) {
        ok = await saveSync.onSaveNow();
      }
      if (ok === false) {
        setSendFeedbackTone("error");
        setSendFeedback(NOTIF_MESSAGES.PROFILE_MENU_ERROR);
      } else {
        setSendFeedbackTone("success");
        setSendFeedback(NOTIF_MESSAGES.PROFILE_MENU_SUCCESS);
      }
    } catch {
      setSendFeedbackTone("error");
      setSendFeedback(NOTIF_MESSAGES.PROFILE_MENU_ERROR);
    }
  };

  const defaultLogoSrc = customLogo || "/assets/images/app_logo_sppg.png";

  const getPlanBannerHeadline = (plan: MasterMenuPlan): string => {
    const titlePart = (plan.title || buildCategoryLabelFromIds(plan.sasaranIds)).toUpperCase();
    const dietSuffix =
      plan.dietType && plan.dietType !== "Standar"
        ? ` (${plan.dietType.toUpperCase()})`
        : "";
    const catTitle = `${titlePart}${dietSuffix}`.trim();
    if (scheduleConfig.durationType === "1_bulan") {
      const monthName = formatIndonesianMonthYear(scheduleConfig.calendarMonth).toUpperCase();
      return `MASTER MENU ${monthName} (${totalDays} HARI) ${catTitle}`.trim();
    }
    return `MASTER MENU ${totalDays} HARI ${catTitle}`.trim();
  };

  const masterBannerHeadline = useMemo(() => {
    if (plans.length > 1) {
      if (scheduleConfig.durationType === "1_bulan") {
        const monthName = formatIndonesianMonthYear(scheduleConfig.calendarMonth).toUpperCase();
        return `MASTER MENU ${monthName} (${totalDays} HARI) — ${plans.length} PAKET`;
      }
      return `MASTER MENU ${totalDays} HARI — ${plans.length} PAKET`;
    }
    return activePlan ? getPlanBannerHeadline(activePlan) : `MASTER MENU ${totalDays} HARI`;
  }, [plans, activePlan, scheduleConfig.durationType, scheduleConfig.calendarMonth, totalDays]);

  const activeKopLeftSrc = leftLogo || defaultLogoSrc;

  return (
    <div id="master-menu-tab-container" className="space-y-5 font-sans">
      {/* SECTION 1: PANEL HARI KERJA SERAGAM (KONFIGURASI JADWAL DIPINDAH KE ATAS TERPUSAT) */}
      <UniformWorkingDayPanel
        dates={plannedDates}
        totalDays={totalDays}
        selectedDay={selectedDay}
        onSelectDay={(dayNum) => {
          setSelectedDay(dayNum);
          if (activePlan) {
            const cardEl = document.getElementById(`master-day-card-${activePlan.id}-${dayNum}`);
            cardEl?.scrollIntoView({ behavior: "smooth", block: "nearest" });
          }
        }}
        lockedDateKeys={lockedDateKeys}
        filledDayNumbers={filledDayNumbers}
        panelLabel="Master Menu"
        onToggleDateLock={onToggleDateLock}
        isScheduleLocked={isScheduleLocked}
        lockedMaxDay={lockedMaxDay}
        onActiveDayChange={onActiveDayChange}
        onToggleScheduleLock={onToggleScheduleLock}
        onOpenGlobalScheduleConfig={onOpenGlobalScheduleConfig}
        todayIso={todayIso}
        panelIdPrefix="menu-day"
        saveSync={saveSync}
        rightExtra={
          <button
            type="button"
            id="btn-send-menu-to-foodcost"
            onClick={handleSendMenuToFoodCost}
            className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shadow-xs"
          >
            <Send className="w-3.5 h-3.5" />
            Kirim Perencanaan Menu ke Food Cost
          </button>
        }
      />

      {/* Validation Error Banner when date is outside Global Schedule Control Bar */}
      {dateValidationError && (
        <div
          role="alert"
          className="bg-rose-50 border border-rose-300 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-rose-900 no-print"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{dateValidationError}</span>
          </div>
          <div className="flex items-center gap-2">
            {onOpenGlobalScheduleConfig && (
              <button
                type="button"
                onClick={onOpenGlobalScheduleConfig}
                className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer"
              >
                Buka Global Schedule
              </button>
            )}
            <button
              type="button"
              onClick={() => setDateValidationError(null)}
              className="p-1 rounded-lg hover:bg-rose-100 text-rose-700 cursor-pointer"
              aria-label="Tutup peringatan validasi tanggal"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Feedback Banner when sent to Food Cost */}
      {sendFeedback && (
        <div
          className={`rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border no-print ${
            sendFeedbackTone === "error"
              ? "bg-rose-50 border-rose-200 text-rose-900"
              : sendFeedbackTone === "info"
              ? "bg-sky-50 border-sky-200 text-sky-900"
              : "bg-emerald-50 border-emerald-200 text-emerald-900"
          }`}
        >
          <div className="flex items-center gap-2.5 text-xs font-semibold">
            {sendFeedbackTone === "error" ? (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            ) : sendFeedbackTone === "info" ? (
              <RefreshCw className="w-4 h-4 text-sky-600 animate-spin shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            )}
            <span>{sendFeedback}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {sendFeedbackTone === "success" && onNavigateToFoodCost && (
              <button
                type="button"
                onClick={onNavigateToFoodCost}
                className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer transition"
              >
                Buka Panel Food Cost
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setSendFeedback(null)}
              className="px-2.5 py-1.5 text-xs font-semibold hover:bg-black/5 rounded-lg cursor-pointer"
            >
              Tutup
            </button>
          </div>
        </div>
      )}

      {/* SECTION 2: PAKET MASTER MENU & PEMILIHAN KATEGORI SASARAN (GAMBAR 2) */}
      <div className="bg-white rounded-xl sm:rounded-2xl border border-slate-200 p-3 sm:p-5 space-y-3 sm:space-y-4 no-print">
        {/* Plans tabs */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-indigo-600 shrink-0" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Paket Menu & Pengelompokan Kategori Sasaran
              </h3>
              <p className="text-xs text-slate-500">
                Pilih 1 kategori atau centang bebas beberapa kategori sekaligus jika menggunakan Master Menu yang sama.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              id="btn-toggle-category-picker"
              onClick={() => setShowCategoryPicker((prev) => !prev)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer transition whitespace-nowrap border ${
                showCategoryPicker
                  ? "bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200"
                  : "bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border-indigo-200"
              }`}
              title={showCategoryPicker ? "Sembunyikan pilihan kategori sasaran" : "Tampilkan pilihan kategori sasaran"}
            >
              {showCategoryPicker ? (
                <>
                  <EyeOff className="w-3.5 h-3.5" />
                  <span>Sembunyikan Menu Kategori</span>
                  <ChevronUp className="w-3.5 h-3.5" />
                </>
              ) : (
                <>
                  <Eye className="w-3.5 h-3.5" />
                  <span>Tampilkan Menu Kategori</span>
                  <ChevronDown className="w-3.5 h-3.5" />
                </>
              )}
            </button>
            <button
              type="button"
              id="btn-add-menu-plan"
              disabled={isLocked}
              onClick={() => {
                handleAddPlan();
                setShowCategoryPicker(true);
              }}
              className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer transition whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Plus className="w-3.5 h-3.5" />
              Buat Paket Baru
            </button>
            <button
              type="button"
              disabled={isLocked}
              onClick={handleDuplicatePlan}
              className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
              title="Salin paket aktif menjadi paket baru"
            >
              <Copy className="w-3.5 h-3.5" />
              Duplikat
            </button>
            {plans.length > 1 && (
              <button
                type="button"
                disabled={isLocked}
                onClick={handleDeleteActivePlan}
                className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Hapus Paket
              </button>
            )}
          </div>
        </div>

        {/* Plan Switcher Row */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            {visiblePlans.map((p) => {
              const isActive = activePlan?.id === p.id;
              const dayPlanIds = getEffectivePlanSasaranIds(p, selectedDay);
              const catCount = dayPlanIds.length;
              const planPm = getPlanTotalPm(p, selectedDay);
              const isHidden = !!hiddenPlanIds[p.id];
              const hasAlergiBadge =
                p.dietType === "Alergi" || dayPlanIds.some((id) => isAlergiSasaranId(id));
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleSelectPlan(p.id)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition text-left cursor-pointer ${
                    isActive
                      ? "bg-slate-900 text-white border-slate-900 shadow-xs"
                      : hasAlergiBadge
                        ? "bg-orange-50/70 text-slate-800 border-orange-200 hover:bg-orange-100/70"
                        : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  <div className="flex items-center gap-2 whitespace-nowrap">
                    <span>{p.title || "Paket Tanpa Judul"}</span>
                    <span
                      className={`text-[10px] font-mono ${
                        isActive ? "text-emerald-300" : hasAlergiBadge ? "text-orange-700" : "text-slate-400"
                      }`}
                    >
                      {p.dietType} · {catCount} Kategori · {planPm.toLocaleString("id-ID")} PM
                    </span>
                    {isHidden && (
                      <span className="px-1.5 py-0.5 rounded bg-slate-200/80 text-slate-700 text-[9px] font-bold">
                        Disembunyikan
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
          {Object.values(hiddenPlanIds).some(Boolean) && (
            <button
              type="button"
              onClick={() => setHiddenPlanIds({})}
              className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 cursor-pointer whitespace-nowrap"
            >
              Tampilkan Semua Menu ({visiblePlans.length})
            </button>
          )}
        </div>

        {/* Active Plan Config: Multi-Category Sasaran Grid (Gambar 2 - Collapsible) */}
        {showCategoryPicker && (
          <div className="pt-2">
            {/* Kelompok Kategori & Jumlah Manfaat Tabel 2 (Gambar 2 + Kategori Alergi) */}
            <div className="space-y-3">
              {(() => {
                const effectiveFilter =
                  categoryViewFilter === "standar" && standarAvailable.length === 0
                    ? "all"
                    : categoryViewFilter === "alergi" && alergiAvailable.length === 0
                      ? "all"
                      : categoryViewFilter;

                const visibleCategories = availableCategoriesForDay.filter((cat) => {
                  if (effectiveFilter === "standar") return !cat.isAlergi;
                  if (effectiveFilter === "alergi") return !!cat.isAlergi;
                  return true;
                });
                const selectedTotalPm = activePlan ? getPlanTotalPm(activePlan, selectedDay) : 0;
                const activeDateLabel =
                  formatIndonesianDate(plannedDates[selectedDay - 1] || "") || `Hari ${selectedDay}`;

                return (
                  <div className="border border-slate-200 rounded-2xl p-4 bg-slate-50/40 space-y-3.5">
                    {/* Header bar matching Gambar 2 */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[10px] font-black text-slate-600 uppercase tracking-wider">
                            KELOMPOK KATEGORI &amp; JUMLAH PENERIMA MANFAAT (DARI TABEL 2)
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-800 border border-indigo-200 text-[10px] font-extrabold inline-flex items-center gap-1">
                            <Calendar className="w-3 h-3 text-indigo-600" />
                            Hari {selectedDay} · {activeDateLabel}
                          </span>
                          {isLocked && (
                            <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 border border-emerald-300 text-[10px] font-black inline-flex items-center gap-1">
                              <Lock className="w-3 h-3" />
                              Kategori Tanggal Ini Terkunci
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Menampilkan hanya kategori penerima manfaat yang terinput (PM &gt; 0) di Tabel 2 pada tanggal aktif ({activeDateLabel}). Centang kategori untuk tanggal ini, atau klik{" "}
                          <strong className="text-emerald-700">Terapkan ke Semua Hari</strong>.
                        </p>
                      </div>

                      {availableCategoriesForDay.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="px-2.5 py-1.5 rounded-lg border bg-emerald-50 border-emerald-200 text-emerald-800 text-[10px] font-extrabold">
                            Sesuai Tabel 2 PM (&gt; 0)
                          </span>
                          {standarAvailable.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setCategoryViewFilter("standar")}
                              className={`px-2.5 py-1.5 rounded-lg border text-[10px] font-extrabold transition cursor-pointer ${
                                effectiveFilter === "standar"
                                  ? "bg-slate-900 text-white border-slate-900"
                                  : "bg-white hover:bg-slate-100 border-slate-200 text-slate-700"
                              }`}
                            >
                              Standar ({standarAvailable.length})
                            </button>
                          )}
                          {alergiAvailable.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setCategoryViewFilter("alergi")}
                              className={`px-2.5 py-1.5 rounded-lg border text-[10px] font-extrabold transition cursor-pointer ${
                                effectiveFilter === "alergi"
                                  ? "bg-orange-600 text-white border-orange-600"
                                  : "bg-orange-50 hover:bg-orange-100 border-orange-200 text-orange-800"
                              }`}
                            >
                              Kategori Alergi ({alergiAvailable.length})
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setCategoryViewFilter("all")}
                            className={`px-2.5 py-1.5 rounded-lg border text-[10px] font-extrabold transition cursor-pointer ${
                              effectiveFilter === "all"
                                ? "bg-indigo-600 text-white border-indigo-600"
                                : "bg-indigo-50 hover:bg-indigo-100 border-indigo-200 text-indigo-700"
                            }`}
                          >
                            Semua ({availableCategoriesForDay.length})
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Card Grid matching Gambar 2 */}
                    {visibleCategories.length === 0 ? (
                      <div className="p-6 rounded-xl bg-white border border-dashed border-slate-200 text-center text-xs text-slate-500">
                        Belum ada kategori penerima manfaat yang terinput (jumlah PM &gt; 0) pada Tabel 2 di tab <strong>Penerima Manfaat</strong>. Silakan isi jumlah penerima manfaat terlebih dahulu agar kategori dan lembar kerja menu muncul otomatis.
                      </div>
                    ) : (
                      <fieldset disabled={isLocked} className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-[430px] overflow-y-auto pr-1 ${isLocked ? "opacity-75" : ""}`}>
                        {visibleCategories.map((sasaran) => {
                          const checked = activePlanSasaranIds.includes(sasaran.id);
                          const porsi = getMasterSasaranPorsi(sasaran.id);
                          const pmCount = getMasterSasaranPmCount(sasaran.id, undefined, selectedDay);
                          const isAlergi = !!sasaran.isAlergi;

                          return (
                            <div
                              key={sasaran.id}
                              className={`rounded-xl border p-3 transition flex items-start justify-between gap-2 ${
                                checked
                                  ? isAlergi
                                    ? "bg-orange-50/90 border-orange-400 ring-2 ring-orange-500/20 shadow-xs"
                                    : "bg-indigo-50/80 border-indigo-400 ring-2 ring-indigo-500/20 shadow-xs"
                                  : isAlergi
                                    ? "bg-orange-50/30 border-orange-200/80 hover:border-orange-300"
                                    : "bg-white border-slate-200 hover:border-slate-300"
                              }`}
                            >
                              <label className={`flex items-start gap-2 min-w-0 flex-1 select-none ${isLocked ? "cursor-not-allowed" : "cursor-pointer"}`}>
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  disabled={isLocked}
                                  onChange={() => handleToggleSasaran(sasaran.id)}
                                  className={`mt-0.5 w-4 h-4 rounded shrink-0 ${isLocked ? "cursor-not-allowed" : "cursor-pointer"} ${
                                    isAlergi
                                      ? "border-orange-300 text-orange-600 focus:ring-orange-500"
                                      : "border-indigo-300 text-indigo-600 focus:ring-indigo-500"
                                  }`}
                                />
                                <div className="min-w-0">
                                  <span
                                    className="text-xs font-black text-slate-900 block break-words leading-snug"
                                    title={sasaran.label}
                                  >
                                    {sasaran.label}
                                  </span>
                                  <div className="flex flex-wrap items-center gap-1 mt-1">
                                    <span
                                      className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${
                                        porsi === "besar"
                                          ? "bg-amber-100 text-amber-800"
                                          : "bg-cyan-100 text-cyan-800"
                                      }`}
                                    >
                                      {porsi === "besar" ? "Porsi Besar" : "Porsi Kecil"}
                                    </span>
                                    {isAlergi && (
                                      <span className="px-1.5 py-0.5 rounded bg-orange-100 text-orange-800 text-[9px] font-black uppercase">
                                        Diet Alergi
                                      </span>
                                    )}
                                    <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[9px] font-mono font-bold text-slate-700 tabular-nums">
                                      {pmCount.toLocaleString("id-ID")} PM
                                    </span>
                                  </div>
                                </div>
                              </label>

                              {checked && activePlanSasaranIds.length > 1 && (
                                <button
                                  type="button"
                                  disabled={isLocked}
                                  onClick={() => handleToggleSasaran(sasaran.id)}
                                  title="Batalkan centang kategori ini"
                                  className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </fieldset>
                    )}

                    {/* Bottom Action Bar matching Gambar 2 */}
                    {activePlan && availableCategoriesForDay.length > 0 && (
                    <fieldset disabled={isLocked} className={`p-3.5 rounded-xl bg-indigo-50 border-2 border-indigo-200 flex flex-col xl:flex-row xl:items-center justify-between gap-3 ${isLocked ? "opacity-75" : ""}`}>
                      <div className="flex flex-col sm:flex-row sm:items-center gap-2 flex-1">
                        <span className="text-xs font-black text-indigo-950 shrink-0">
                          {activePlanSasaranIds.length} Kategori Dipilih ({selectedTotalPm.toLocaleString("id-ID")} PM):
                        </span>
                        <input
                          type="text"
                          disabled={isLocked}
                          value={mergeCustomPlanTitle}
                          onChange={(e) => setMergeCustomPlanTitle(e.target.value)}
                          placeholder="Nama Paket Menu gabungan (opsional, kosongkan agar otomatis)"
                          className="flex-1 bg-white border border-indigo-200 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 disabled:bg-slate-100"
                        />
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          id="btn-apply-menu-categories-all-days"
                          disabled={isLocked}
                          onClick={handleApplyCategoriesToAllDays}
                          className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white rounded-xl text-xs font-black flex items-center gap-1.5 shadow-xs transition cursor-pointer disabled:cursor-not-allowed"
                          title="Terapkan pilihan kategori hari ini ke semua hari perencanaan yang belum dikunci"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Terapkan ke Semua Hari
                        </button>
                        <button
                          type="button"
                          disabled={activePlanSasaranIds.length === 0 || isLocked}
                          onClick={() => {
                            const nextTitle =
                              mergeCustomPlanTitle.trim() ||
                              buildCategoryLabelFromIds(activePlanSasaranIds);
                            const allAlergiSelected =
                              activePlanSasaranIds.length > 0 &&
                              activePlanSasaranIds.every((id) => isAlergiSasaranId(id));
                            updateActivePlan((p) => ({
                              ...p,
                              title: nextTitle,
                              dietType: allAlergiSelected ? "Alergi" : p.dietType,
                            }));
                            setMergeCustomPlanTitle("");
                          }}
                          className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white rounded-xl text-xs font-black flex items-center gap-1.5 shadow-xs transition cursor-pointer disabled:cursor-not-allowed"
                        >
                          <Combine className="w-3.5 h-3.5" />
                          Satukan {activePlanSasaranIds.length} Kategori Terpilih ke Paket Ini
                        </button>
                        <button
                          type="button"
                          disabled={isLocked}
                          onClick={() => {
                            setManualClearedPlanId(activePlan.id);
                            updateActivePlan((p) => ({
                              ...setPlanSasaranIdsForDate(
                                p,
                                plannedDates,
                                selectedDay,
                                [],
                                totalDays,
                                lockedDateKeys
                              ),
                              title: "BELUM ADA KATEGORI",
                            }));
                            setMergeCustomPlanTitle("");
                          }}
                          className="px-3 py-2 bg-white hover:bg-slate-100 border border-slate-200 text-slate-600 rounded-xl text-xs font-bold transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          Batal Pilih
                        </button>
                      </div>
                    </fieldset>
                    )}
                  </div>
                );
              })()}
            </div>
          </div>
        )}
      </div>

      {/* SECTION 3: TOOLBAR TAMPILAN, EKSPOR & KOP SURAT */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 no-print">
        {/* View mode toggle */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex bg-slate-100 p-1 rounded-xl border border-slate-200">
            <button
              type="button"
              id="btn-mode-table"
              onClick={() => setViewMode("table")}
              className={`px-3.5 py-2 text-xs font-bold rounded-lg transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                viewMode === "table"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Table2 className="w-3.5 h-3.5" />
              Tabel Master Menu (Edit Langsung)
            </button>
            <button
              type="button"
              id="btn-mode-cards"
              onClick={() => setViewMode("cards")}
              className={`px-3.5 py-2 text-xs font-bold rounded-lg transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                viewMode === "cards"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              Kartu Input & Nama Menu
            </button>
          </div>
        </div>

        {/* Actions: Reset */}
        <div className="flex flex-wrap items-center gap-2">
          {copiedItem && (
            <span className="text-[11px] font-semibold text-indigo-700 mr-1">
              Tersalin: {copiedItem.sourceLabel}
            </span>
          )}
          <WordDownloadControl
            paperSize={paperSize}
            onPaperSizeChange={setPaperSize}
            defaultOrientation="landscape"
            previewTitle="Master Menu Harian SPPG"
            onDownload={handleExportWord}
          />
          <button
            type="button"
            disabled={isLocked}
            onClick={handleResetActivePlanDays}
            className="px-3 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Paket Ini
          </button>
        </div>
      </div>

      {/* SECTION 4A: CARD INPUT VIEW — ALL SELECTED MASTER MENU PLANS STACKED VERTICALLY */}
      {viewMode === "cards" && visiblePlans.length > 0 && (
        <div className="space-y-6 no-print">
          {visiblePlans.map((plan, planIdx) => {
            const isHidden = !!hiddenPlanIds[plan.id];
            const planDayIds = getEffectivePlanSasaranIds(plan, selectedDay);
            const planPm = getPlanTotalPm(plan, selectedDay);
            const hasAlergi = plan.dietType === "Alergi" || planDayIds.some((id) => isAlergiSasaranId(id));
            return (
              <div
                key={plan.id}
                id={`master-plan-cards-${plan.id}`}
                className="bg-slate-50/70 rounded-2xl border border-slate-200 p-4 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200/80">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 rounded-lg bg-slate-900 text-white text-[10px] font-black uppercase">
                      Paket {planIdx + 1}
                    </span>
                    <h4 className="text-sm font-extrabold text-slate-900">
                      {plan.title || "Paket Tanpa Judul"}
                    </h4>
                    <span
                      className={`px-2 py-0.5 rounded-lg text-[10px] font-bold ${
                        hasAlergi ? "bg-orange-100 text-orange-800" : "bg-emerald-100 text-emerald-800"
                      }`}
                    >
                      {plan.dietType} · {planDayIds.length} Kategori · {planPm.toLocaleString("id-ID")} PM
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isLocked}
                      onClick={() => {
                        commitMenuUpdate({ ...normalizedMenu, activePlanId: plan.id });
                        setShowCategoryPicker(true);
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-[11px] font-bold text-slate-700 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      Edit Kategori
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleHidePlan(plan.id)}
                      className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-[11px] font-bold text-slate-700 flex items-center gap-1 cursor-pointer"
                    >
                      {isHidden ? (
                        <>
                          <Eye className="w-3.5 h-3.5 text-indigo-600" />
                          Tampilkan Menu
                        </>
                      ) : (
                        <>
                          <EyeOff className="w-3.5 h-3.5 text-slate-500" />
                          Sembunyikan Menu
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {!isHidden && (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                    {plannedDates.map((dateStr, idx) => {
                      const item = getPlanDayMenuItem(plan, idx);
                      const autoComposed = composeMenuName(item);
                      const pasteKey = `${plan.id}:${idx}`;
                      const dayCardLocked = isDayLocked(idx + 1);
                      return (
                        <div
                          key={idx}
                          id={`master-day-card-${plan.id}-${idx + 1}`}
                          onClick={() => setSelectedDay(idx + 1)}
                          className={`bg-white rounded-2xl border p-4 space-y-3 flex flex-col justify-between transition ${
                            selectedDay === idx + 1
                              ? "border-indigo-500 ring-2 ring-indigo-500/20"
                              : dayCardLocked
                              ? "border-emerald-300 bg-emerald-50/15"
                              : "border-slate-200"
                          }`}
                        >
                          <div className="space-y-3">
                            <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-slate-100">
                              <div>
                                <span className="text-[11px] font-extrabold text-emerald-700 font-mono inline-flex items-center gap-1">
                                  {dayCardLocked && <Lock className="w-3 h-3 text-emerald-700" />}
                                  <span>MENU {idx + 1} · {formatIndonesianDate(dateStr)}</span>
                                </span>
                                <span className="text-xs font-bold text-slate-800 block mt-0.5 truncate max-w-[230px]">
                                  {autoComposed || "Belum diisi"}
                                </span>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handleCopyDay(plan, idx)}
                                  className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600 cursor-pointer"
                                  title="Salin menu hari ini"
                                >
                                  <Copy className="w-3.5 h-3.5" />
                                </button>
                                {copiedItem && (
                                  <button
                                    type="button"
                                    disabled={dayCardLocked}
                                    onClick={() => handlePasteDay(plan.id, idx)}
                                    className={`p-1.5 rounded-lg cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                                      justPastedKey === pasteKey
                                        ? "bg-emerald-100 text-emerald-700"
                                        : "hover:bg-indigo-50 text-indigo-600"
                                    }`}
                                    title="Tempel menu tersalin"
                                  >
                                    {justPastedKey === pasteKey ? (
                                      <Check className="w-3.5 h-3.5" />
                                    ) : (
                                      <Clipboard className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={dayCardLocked}
                                  onClick={() => handleResetDay(plan, idx)}
                                  className="p-1.5 rounded-lg hover:bg-rose-50 text-rose-500 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                                  title="Kosongkan hari ini"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>

                            <fieldset disabled={dayCardLocked} className={`space-y-2 text-xs ${dayCardLocked ? "opacity-80" : ""}`}>
                              <div>
                                <div className="flex items-center justify-between gap-2 mb-0.5">
                                  <label className="text-[10px] font-bold text-indigo-700 block">
                                    Nama Menu (Otomatis ke Panel Food Cost)
                                  </label>
                                  {tkpiList.length > 0 && (
                                    <div className="flex items-center gap-1 shrink-0">
                                      {!dayCardLocked && (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handleAutoExtractBahan(plan, idx);
                                          }}
                                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100 text-[10px] font-semibold transition cursor-pointer shrink-0"
                                          title="Uraikan nama menu menjadi bahan makanan TKPI secara otomatis"
                                        >
                                          <Sparkles className="w-2.5 h-2.5" />
                                          Uraikan
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          const key = `${plan.id}:${idx}`;
                                          const curList = item.bahanList || [];
                                          const isOpen =
                                            expandedBahanKeys[key] !== undefined
                                              ? expandedBahanKeys[key]
                                              : curList.length > 0;
                                          if (!isOpen && curList.length === 0 && !dayCardLocked) {
                                            handleAddBahanRow(plan, idx);
                                          } else {
                                            setExpandedBahanKeys((prev) => ({
                                              ...prev,
                                              [key]: !isOpen,
                                            }));
                                          }
                                        }}
                                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-semibold transition cursor-pointer shrink-0 ${
                                          (item.bahanList?.length || 0) > 0
                                            ? "bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100"
                                            : "bg-indigo-50 border-indigo-200 text-indigo-700 hover:bg-indigo-100"
                                        }`}
                                        title="Tambahkan atau lihat uraian bahan makanan (TKPI) seperti di Sandbox Gizi"
                                      >
                                        <UtensilsCrossed className="w-2.5 h-2.5" />
                                        {(item.bahanList?.length || 0) > 0
                                          ? `${item.bahanList!.length} Bahan`
                                          : "+ Bahan"}
                                      </button>
                                    </div>
                                  )}
                                </div>
                                <input
                                  type="text"
                                  value={item.namaMenu}
                                  onChange={(e) => handlePlanDayFieldChange(plan.id, idx, "namaMenu", e.target.value)}
                                  placeholder={
                                    autoComposed ||
                                    "Ketik dipisah koma: Nasi Putih, Ikan Goreng, Tahu, Sayur, Buah, Susu"
                                  }
                                  className="w-full px-2.5 py-1.5 bg-indigo-50/40 border border-indigo-200 rounded-lg text-xs font-bold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                                />
                                <p className="text-[10px] text-slate-500 mt-1 leading-tight">
                                  Pisahkan dengan tanda koma (<span className="font-bold text-indigo-700">,</span>) untuk mengisi otomatis baris Makanan Pokok → Lauk Hewani → Lauk Nabati → Sayuran → Buah → Susu.
                                </p>
                              </div>

                              {tkpiList.length > 0 &&
                                (expandedBahanKeys[`${plan.id}:${idx}`] !== undefined
                                  ? expandedBahanKeys[`${plan.id}:${idx}`]
                                  : (item.bahanList?.length || 0) > 0) && (
                                  <div className="pt-2 border-t border-dashed border-slate-200 space-y-1.5">
                                    <div className="flex items-center justify-between">
                                      <span className="text-[10px] font-bold text-slate-700 flex items-center gap-1">
                                        <UtensilsCrossed className="w-3 h-3 text-emerald-600" />
                                        Bahan Makanan &amp; BB (TKPI)
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setExpandedBahanKeys((prev) => ({
                                            ...prev,
                                            [`${plan.id}:${idx}`]: false,
                                          }))
                                        }
                                        className="text-[10px] font-medium text-slate-400 hover:text-slate-700 cursor-pointer"
                                      >
                                        Tutup
                                      </button>
                                    </div>
                                    {renderInlineBahanEditor(plan, idx, item, dayCardLocked)}
                                  </div>
                                )}

                              {MENU_COMPONENT_ROWS.map((row, rowIdx) => {
                                const hasCommaDraft = (item.namaMenu || "").includes(",");
                                const activeCommaStep = hasCommaDraft
                                  ? Math.min(MENU_COMPONENT_ROWS.length - 1, (item.namaMenu || "").split(",").length - 1)
                                  : -1;
                                const isActiveStep = activeCommaStep === rowIdx;
                                return (
                                  <div key={row.key} className="grid grid-cols-12 items-center gap-2">
                                    <span
                                      className={`col-span-4 text-[11px] font-semibold ${
                                        isActiveStep ? "text-indigo-700 font-bold" : "text-slate-600"
                                      }`}
                                    >
                                      {row.label}
                                    </span>
                                    <input
                                      type="text"
                                      value={item[row.key] || ""}
                                      onChange={(e) => handlePlanDayFieldChange(plan.id, idx, row.key, e.target.value)}
                                      placeholder={row.placeholder}
                                      className={`col-span-8 px-2.5 py-1.5 rounded-lg text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-emerald-500 focus:bg-white border ${
                                        isActiveStep
                                          ? "bg-indigo-50/50 border-indigo-300"
                                          : (item[row.key] || "").trim()
                                            ? "bg-emerald-50/35 border-emerald-200"
                                            : "bg-slate-50 border-slate-200"
                                      }`}
                                    />
                                  </div>
                                );
                              })}
                            </fieldset>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* SECTION 4B: TABEL MASTER MENU RESMI — MENAMPILKAN KESELURUHAN MASTER MENU YANG DIPILIH BERGULIR KE BAWAH */}
      <div
        className={`${
          viewMode === "cards" ? "hidden print:block" : "block"
        } bg-slate-100/80 p-2.5 sm:p-5 rounded-xl sm:rounded-2xl border border-slate-300 responsive-scroll-x print:bg-white print:p-0 print:border-none`}
      >
        <div
          id="print-area-master-menu"
          className="space-y-8 print:space-y-0 mx-auto min-w-[980px] max-w-[1400px] print:max-w-full"
          style={{ fontFamily: "Arial, Helvetica, sans-serif" }}
        >
          {visiblePlans.length === 0 ? (
            <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500">
              Belum ada lembar kerja Master Menu yang ditampilkan karena belum ada kategori dengan jumlah Penerima Manfaat &gt; 0 pada Tabel 2 di tab <strong>Penerima Manfaat</strong>.
            </div>
          ) : (
            visiblePlans.map((plan, planIdx) => {
              const isHidden = !!hiddenPlanIds[plan.id];
              const planHeadline = getPlanBannerHeadline(plan);
              const planDayIds = getEffectivePlanSasaranIds(plan, selectedDay);
              const planPm = getPlanTotalPm(plan, selectedDay);
              const hasAlergi = plan.dietType === "Alergi" || planDayIds.some((id) => isAlergiSasaranId(id));
            return (
              <div
                key={plan.id}
                id={`master-plan-section-${plan.id}`}
                className={`bg-white border border-slate-300 shadow-sm text-black print:shadow-none print:border-none ${
                  planIdx > 0 ? "print:break-before-page" : ""
                } ${isHidden ? "no-print" : ""}`}
              >
                {/* Plan Toolbar Bar (no-print): Edit Kategori + Sembunyikan/Tampilkan Menu */}
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 no-print">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 rounded-md bg-slate-900 text-white text-[10px] font-black uppercase">
                      Master Menu {planIdx + 1}
                    </span>
                    <span className="text-xs font-extrabold text-slate-900">
                      {plan.title || "Paket Tanpa Judul"}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                        hasAlergi ? "bg-orange-100 text-orange-800" : "bg-emerald-100 text-emerald-800"
                      }`}
                    >
                      {plan.dietType} · {planDayIds.length} Kategori · {planPm.toLocaleString("id-ID")} PM
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isLocked}
                      onClick={() => {
                        commitMenuUpdate({ ...normalizedMenu, activePlanId: plan.id });
                        setShowCategoryPicker(true);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-[11px] font-bold text-slate-700 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      Edit Kategori
                    </button>
                    <button
                      type="button"
                      disabled={isLocked}
                      onClick={() => handleResetPlanDays(plan)}
                      className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-[11px] font-bold text-rose-700 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      Reset
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleHidePlan(plan.id)}
                      className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-[11px] font-bold text-slate-700 flex items-center gap-1 cursor-pointer"
                    >
                      {isHidden ? (
                        <>
                          <Eye className="w-3.5 h-3.5 text-indigo-600" />
                          Tampilkan Menu
                        </>
                      ) : (
                        <>
                          <EyeOff className="w-3.5 h-3.5 text-slate-500" />
                          Sembunyikan Menu
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {!isHidden && (
                  <div className="p-4 sm:p-6 print:p-0">
                    {/* KOP SURAT TERPUSAT SPPG */}
                    <KopSuratRenderHeader
                      kopLine1={kopLine1 || "BADAN GIZI NASIONAL"}
                      kopLine2={kopLine2 || "SATUAN PELAYANAN PEMENUHAN GIZI"}
                      kopLine3={kopLine3 || profile?.namaLembaga || "SPPG"}
                      kopLine4={kopLine4 || (profile?.alamat ? `Alamat : ${profile.alamat}` : "")}
                      leftLogo={activeKopLeftSrc}
                      rightLogo={rightLogo}
                      leftLogoCrop={leftLogoCrop}
                      rightLogoCrop={rightLogoCrop}
                      kopConfig={kopConfig}
                      docKey="menu"
                    />

                    {/* FULL-WIDTH GREEN TITLE BANNER (GAMBAR 1) */}
                    <table className="w-full border-collapse border border-black text-[10.5pt]">
                      <thead>
                        <tr>
                          <th
                            className="border border-black py-1.5 px-2 text-center font-extrabold uppercase text-black"
                            style={{ backgroundColor: "#00B050", fontSize: "14pt" }}
                          >
                            {planHeadline}
                          </th>
                        </tr>
                      </thead>
                    </table>

                    {/* WEEKLY BLOCKS MATCHING GAMBAR 1 */}
                    <fieldset disabled={Boolean(isLockedProp)} className={isLockedProp ? "opacity-95 print:opacity-100" : ""}>
                    {weekBlocks.map((week) => {
                      const colWidthPct = `${84 / Math.max(week.days.length, 1)}%`;
                      return (
                        <table
                          key={week.weekNumber}
                          className="w-full border-collapse border border-black table-fixed -mt-[1px] break-inside-avoid"
                          style={{ fontSize: "10pt" }}
                        >
                          <thead>
                            {/* Yellow Header Row: Kelompok Bahan Makanan + Calendar Dates */}
                            <tr style={{ backgroundColor: "#FFFF00" }}>
                              <th
                                className="border border-black py-1.5 px-2 text-center font-bold text-black align-middle"
                                style={{ backgroundColor: "#FFFF00", width: "16%" }}
                              >
                                {week.weekNumber === 1
                                  ? "Kelompok Bahan Makanan"
                                  : "Kelompok bahan makanan"}
                              </th>
                              {week.days.map((d) => {
                                const isActiveDayCol = selectedDay === d.dayIndex + 1;
                                const isColLocked = isDayLocked(d.dayIndex + 1);
                                return (
                                  <th
                                    key={d.dayIndex}
                                    onClick={() => setSelectedDay(d.dayIndex + 1)}
                                    className={`border border-black py-1.5 px-1.5 text-center font-bold text-black align-middle cursor-pointer print:cursor-default ${
                                      isActiveDayCol ? "ring-2 ring-inset ring-indigo-600 print:ring-0" : ""
                                    }`}
                                    style={{ backgroundColor: "#FFFF00", width: colWidthPct }}
                                  >
                                    <span className="inline-flex items-center justify-center gap-1">
                                      {isColLocked && (
                                        <Lock className="w-3 h-3 text-emerald-800 shrink-0 no-print" />
                                      )}
                                      <span>{formatIndonesianDate(d.dateStr) || `Hari ${d.menuNumber}`}</span>
                                    </span>
                                  </th>
                                );
                              })}
                            </tr>
                          </thead>
                          <tbody>
                            {/* 6 Component Rows matching Gambar 1 */}
                            {MENU_COMPONENT_ROWS.map((comp) => (
                              <tr key={comp.key} className="bg-white">
                                <td className="border border-black py-1 px-2 text-left font-bold text-black align-middle bg-white">
                                  {comp.label}
                                </td>
                                {week.days.map((d) => {
                                  const dayItem = getPlanDayMenuItem(plan, d.dayIndex);
                                  const val = dayItem[comp.key] || "";
                                  const isColLocked = isDayLocked(d.dayIndex + 1);
                                  return (
                                    <td
                                      key={d.dayIndex}
                                      className={`border border-black p-0.5 text-center align-middle ${
                                        isColLocked ? "bg-emerald-50/35 print:bg-white" : "bg-white"
                                      }`}
                                    >
                                      <textarea
                                        rows={val.length > 26 ? 2 : 1}
                                        disabled={isColLocked}
                                        value={val}
                                        onChange={(e) =>
                                          handlePlanDayFieldChange(plan.id, d.dayIndex, comp.key, e.target.value)
                                        }
                                        placeholder="-"
                                        className="w-full text-center bg-transparent border-0 focus:ring-1 focus:ring-emerald-600 focus:bg-emerald-50/30 rounded-xs px-1 py-0.5 text-black font-medium leading-tight resize-none overflow-hidden disabled:text-slate-700"
                                        style={{ fontSize: "10pt" }}
                                      />
                                    </td>
                                  );
                                })}
                              </tr>
                            ))}

                            {/* Inline Nama Menu row */}
                            {viewMode === "table" && (
                              <tr className="bg-slate-50 no-print">
                                <td className="border border-black py-1 px-2 text-left font-bold text-indigo-800 text-[9pt] align-middle">
                                  Nama Menu (Food Cost)
                                </td>
                                {week.days.map((d) => {
                                  const dayItem = getPlanDayMenuItem(plan, d.dayIndex);
                                  const autoComposed = composeMenuName(dayItem);
                                  const isColLocked = isDayLocked(d.dayIndex + 1);
                                  return (
                                    <td key={d.dayIndex} className="border border-black p-0.5 align-middle">
                                      <input
                                        type="text"
                                        disabled={isColLocked}
                                        value={dayItem.namaMenu || ""}
                                        onChange={(e) =>
                                          handlePlanDayFieldChange(plan.id, d.dayIndex, "namaMenu", e.target.value)
                                        }
                                        placeholder={autoComposed || `Menu ${d.menuNumber}`}
                                        title={
                                          isColLocked
                                            ? `Tanggal Hari ${d.dayIndex + 1} terkunci`
                                            : "Opsional: isi judul menu khusus atau biarkan kosong untuk otomatis dari komponen di atas"
                                        }
                                        className="w-full text-center bg-white/80 disabled:bg-emerald-50/40 disabled:text-slate-600 border-0 focus:ring-1 focus:ring-indigo-500 px-1 py-0.5 text-[9pt] font-semibold text-indigo-900 placeholder:text-slate-400"
                                      />
                                      {tkpiList.length > 0 && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setTableBahanModalTarget({
                                              planId: plan.id,
                                              dayIndex: d.dayIndex,
                                            })
                                          }
                                          className={`mt-0.5 w-full inline-flex items-center justify-center gap-1 px-1 py-0.5 rounded text-[9px] font-semibold transition cursor-pointer ${
                                            (dayItem.bahanList?.length || 0) > 0
                                              ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                              : "bg-indigo-50/70 text-indigo-700 hover:bg-indigo-100"
                                          }`}
                                          title="Masukkan bahan makanan (TKPI) untuk menu hari ini"
                                        >
                                          <UtensilsCrossed className="w-2.5 h-2.5" />
                                          {(dayItem.bahanList?.length || 0) > 0
                                            ? `${dayItem.bahanList!.length} bahan`
                                            : "+ Bahan"}
                                        </button>
                                      )}
                                    </td>
                                  );
                                })}
                              </tr>
                            )}

                            {/* Green Summary Footer Row: Minggu Ke- X | MENU 1..N */}
                            <tr style={{ backgroundColor: "#00B050" }}>
                              <td
                                className="border border-black py-1 px-2 text-center font-bold text-black align-middle"
                                style={{ backgroundColor: "#00B050" }}
                              >
                                Minggu Ke- {week.weekNumber}
                              </td>
                              {week.days.map((d) => (
                                <td
                                  key={d.dayIndex}
                                  className="border border-black py-1 px-1 text-center font-bold text-black align-middle font-mono"
                                  style={{ backgroundColor: "#00B050" }}
                                >
                                  MENU {d.menuNumber}
                                </td>
                              ))}
                            </tr>
                          </tbody>
                        </table>
                      );
                    })}
                    </fieldset>
                    <AutoSignatureBlock profile={profile} docKey="menu" />
                  </div>
                )}
              </div>
            );
            })
          )}
        </div>
      </div>

      {/* Confirmation Modal (in-app, zero window.confirm) */}
      {confirmModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-50 p-4 no-print">
          <div className="bg-white rounded-2xl p-6 max-w-md w-full border border-slate-200 shadow-xl space-y-4">
            <h3 className="font-bold text-slate-900 text-base">{confirmModal.title}</h3>
            <p className="text-xs text-slate-600 leading-relaxed">{confirmModal.message}</p>
            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setConfirmModal(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={confirmModal.onConfirm}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-xl cursor-pointer"
              >
                {confirmModal.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Input Bahan Makanan TKPI (dari Tampilan Tabel) */}
      {tableBahanModalTarget && (() => {
        const modalPlan = plans.find((p) => p.id === tableBahanModalTarget.planId);
        if (!modalPlan) return null;
        const modalDayIdx = tableBahanModalTarget.dayIndex;
        const modalItem = getPlanDayMenuItem(modalPlan, modalDayIdx);
        const modalLocked = isDayLocked(modalDayIdx + 1);
        const modalMenuName = composeMenuName(modalItem).trim() || `Menu ${modalDayIdx + 1}`;
        return (
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center z-50 p-4 no-print"
            onClick={() => setTableBahanModalTarget(null)}
          >
            <div
              className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <UtensilsCrossed className="w-4 h-4 text-emerald-600" />
                    Bahan Makanan (TKPI) — Menu {modalDayIdx + 1}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {modalPlan.title} · {formatIndonesianDate(plannedDates[modalDayIdx]) || `Hari ${modalDayIdx + 1}`}
                    {modalMenuName ? ` · ${modalMenuName}` : ""}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setTableBahanModalTarget(null)}
                  className="p-1 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 cursor-pointer"
                  aria-label="Tutup"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-5 overflow-y-auto">
                {renderInlineBahanEditor(modalPlan, modalDayIdx, modalItem, modalLocked)}
              </div>
              <div className="px-5 py-3 border-t border-slate-100 bg-slate-50/70 flex justify-end">
                <button
                  type="button"
                  onClick={() => setTableBahanModalTarget(null)}
                  className="px-4 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
                >
                  Selesai
                </button>
              </div>
            </div>
          </div>
        );
      })()}

    </div>
  );
}
