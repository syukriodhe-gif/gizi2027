/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from "react";
import {
  BahanMakananInput,
  CekGiziInput,
  DEFAULT_UNIFIED_KOP_CONFIG,
  FoodCostDay,
  HariPM,
  MasterMenu,
  MasterMenuDietType,
  SandboxMenuCollection,
  SandboxMenuCollectionItem,
  SandboxMenuNutritionSummary,
  SPPGProfile,
  StandarResep,
  StandarResepItem,
  StandarResepKategori,
  TKPIItem,
  UnifiedKopConfig,
} from "../types";
import { TARGET_AKG_LIMITS, resolveAkgConfig } from "../tkpiData";
import { NOTIF_MESSAGES } from "../lib/notifications";
import {
  ALL_KATEGORI_WITH_ALERGI,
  composeMenuName,
  ensureMasterMenuPlans,
  formatIndonesianDate,
  getInputtedCategoriesAcrossAllDaysPM,
  isAlergiSasaranId,
  stripAlergiPrefix,
} from "../utils/menuSchedule";
import {
  STANDAR_RESEP_CATEGORIES,
  computeResepNutritionSummary,
  formatStandarResepCategoryLabels,
  getStandarResepCategories,
  getStandarResepCategoryMeta,
  standarResepMatchesCategory,
} from "../utils/standarResep";
import {
  Activity,
  ArrowRight,
  Bookmark,
  BookmarkCheck,
  BookMarked,
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  FolderOpen,
  History,
  Layers,
  ListPlus,
  Plus,
  RotateCcw,
  Scale,
  Search,
  Send,
  Settings,
  Sliders,
  Trash2,
  Utensils,
  X,
} from "lucide-react";
import SearchableTkpiDropdown from "./SearchableTkpiDropdown";
import WordDownloadControl, {
  WordOrientation,
  WordPaperSize,
} from "./WordDownloadControl";
import { generateSandboxGiziDocxBlob } from "../lib/wordExport";
import SaveLockStatusBar, { WorkspaceSaveSyncProps } from "./SaveLockStatusBar";
import KopSuratConfigSection, { KopSuratRenderHeader } from "./KopSuratConfigSection";

export interface LogoCrop {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface SandboxApplyToFoodCostPayload {
  namaMenu: string;
  hariKe: number;
  tanggal?: string;
  jenisMenu: FoodCostDay["jenisMenu"];
  targetPorsi: "besar" | "kecil" | "both";
  mode: "replace" | "append";
  updateMenuName: boolean;
  masterMenuPlanId?: string;
  items: SandboxMenuCollectionItem[];
}

interface MasterMenuOption {
  key: string;
  namaMenu: string;
  sourceLabel: string;
  planTitle: string;
  planId?: string;
  hariKe: number;
  tanggal?: string;
  dietType: MasterMenuDietType;
  suggestedJenisMenu: FoodCostDay["jenisMenu"];
}

interface ApplyModalTarget {
  namaMenu: string;
  sourceLabel?: string;
  masterMenuPlanId?: string;
  defaultJenisMenu: FoodCostDay["jenisMenu"];
  defaultHariKe?: number;
  items: SandboxMenuCollectionItem[];
}

interface CekGiziTabProps {
  tkpiList: TKPIItem[];
  items: CekGiziInput[];
  setItems: React.Dispatch<React.SetStateAction<CekGiziInput[]>>;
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
  setKopConfig?: (val: UnifiedKopConfig) => void;
  profile?: SPPGProfile;
  isAdmin?: boolean;
  saveSync?: WorkspaceSaveSyncProps;
  masterMenu?: MasterMenu;
  plannedDates?: string[];
  foodCostDays?: FoodCostDay[];
  harianPM?: HariPM[];
  collections?: SandboxMenuCollection[];
  onCollectionsChange?: (next: SandboxMenuCollection[]) => void;
  standarResepList?: StandarResep[];
  onStandarResepChange?: (next: StandarResep[]) => void;
  onApplyToFoodCost?: (payload: SandboxApplyToFoodCostPayload) => void;
  onNavigateToFoodCost?: () => void;
}

function mapDietToJenisMenu(
  dietType: MasterMenuDietType,
  planTitle: string
): FoodCostDay["jenisMenu"] {
  const is3B = /\b3b\b|bumil|busui|balita/i.test(planTitle);
  if (dietType === "MP-ASI") return "MP-ASI";
  if (dietType === "Alergi") return is3B ? "3B-Alergi" : "Alergi";
  if (dietType === "Kering") return is3B ? "3B-Kering" : "Kering";
  return is3B ? "3B-Basah" : "Basah";
}

function formatRupiah(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "Rp 0";
  return `Rp ${Math.round(value).toLocaleString("id-ID")}`;
}

function formatShortDateTime(iso?: string): string {
  if (!iso) return "-";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "-";
  return dt.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function createId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

const NUTRIENTS_LIST = [
  { key: "energi", label: "Energi", shortLabel: "Energi", unit: "kkal", color: "bg-amber-500", text: "text-amber-700 font-bold" },
  { key: "protein", label: "Protein", shortLabel: "Protein", unit: "g", color: "bg-indigo-500", text: "text-indigo-700 font-bold" },
  { key: "lemak", label: "Lemak", shortLabel: "Lemak", unit: "g", color: "bg-rose-500", text: "text-rose-700 font-bold" },
  { key: "kh", label: "Karbohidrat", shortLabel: "KH", unit: "g", color: "bg-cyan-500", text: "text-cyan-700 font-bold" },
  { key: "serat", label: "Serat", shortLabel: "Serat", unit: "g", color: "bg-emerald-500", text: "text-emerald-700 font-medium" },
  { key: "abu", label: "Abu", shortLabel: "Abu", unit: "g", color: "bg-slate-400", text: "text-slate-600 font-medium" },
  { key: "ca", label: "Kalsium (Ca)", shortLabel: "Ca", unit: "mg", color: "bg-purple-500", text: "text-purple-700 font-medium" },
  { key: "p", label: "Fosfor (P)", shortLabel: "P", unit: "mg", color: "bg-blue-500", text: "text-blue-700 font-medium" },
  { key: "fe", label: "Zat Besi (Fe)", shortLabel: "Fe", unit: "mg", color: "bg-red-500", text: "text-red-700 font-medium" },
  { key: "na", label: "Natrium (Na)", shortLabel: "Na", unit: "mg", color: "bg-yellow-600", text: "text-yellow-800 font-medium" },
  { key: "k", label: "Kalium (K)", shortLabel: "K", unit: "mg", color: "bg-teal-500", text: "text-teal-700 font-medium" },
  { key: "cu", label: "Tembaga (Cu)", shortLabel: "Cu", unit: "mg", color: "bg-orange-400", text: "text-orange-700 font-medium" },
  { key: "zn", label: "Seng (Zn)", shortLabel: "Zn", unit: "mg", color: "bg-sky-500", text: "text-sky-700 font-medium" },
  { key: "retinol", label: "Retinol", shortLabel: "Retinol", unit: "mcg", color: "bg-pink-400", text: "text-pink-700 font-medium" },
  { key: "b_karoten", label: "β-Karoten", shortLabel: "β-Kar", unit: "mcg", color: "bg-amber-600", text: "text-amber-800 font-medium" },
  { key: "thiamin", label: "Thiamin (Vit B1)", shortLabel: "Vit B1", unit: "mg", color: "bg-emerald-400", text: "text-emerald-800 font-medium" },
  { key: "riboflavin", label: "Riboflavin (Vit B2)", shortLabel: "Vit B2", unit: "mg", color: "bg-lime-500", text: "text-lime-700 font-medium" },
  { key: "niasin", label: "Niasin", shortLabel: "Niasin", unit: "mg", color: "bg-violet-500", text: "text-violet-700 font-medium" },
  { key: "vit_c", label: "Vitamin C", shortLabel: "Vit C", unit: "mg", color: "bg-orange-500", text: "text-orange-700 font-medium" },
];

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

function getDefaultAkgTypeForSasaran(
  sasaranIds: string[] = [],
  porsi: "besar" | "kecil" = "besar"
): string {
  for (const id of sasaranIds) {
    const cleanId = stripAlergiPrefix(id);
    if (SASARAN_AKG_PRESET_MAP[cleanId]) return SASARAN_AKG_PRESET_MAP[cleanId];
  }
  return porsi === "besar" ? "sd_besar" : "sd_kecil";
}

function buildAkgTargetsFromRujukan(
  type: string,
  customOverrides?: Record<string, number>
): Record<string, number | null> {
  const targets: Record<string, number | null> = {};
  NUTRIENTS_LIST.forEach((n) => {
    targets[n.key] = null;
  });
  const config = type && type !== "custom" ? resolveAkgConfig(type) : undefined;
  if (config) {
    targets.energi = Number(((config.energiMin + config.energiMax) / 2).toFixed(0));
    targets.protein = Number(((config.proteinMin + config.proteinMax) / 2).toFixed(1));
    targets.lemak = Number(((config.lemakMin + config.lemakMax) / 2).toFixed(1));
    targets.kh = Number(((config.khMin + config.khMax) / 2).toFixed(1));
  }
  if (customOverrides) {
    Object.entries(customOverrides).forEach(([k, v]) => {
      if (typeof v === "number" && Number.isFinite(v) && v > 0) {
        targets[k] = v;
      }
    });
  }
  return targets;
}

function buildAkgRangeDisplay(
  type: string,
  key: string,
  numericTarget: number | null,
  hasCustomOverride: boolean
): string {
  if (hasCustomOverride && typeof numericTarget === "number" && numericTarget > 0) {
    return numericTarget.toFixed(2);
  }
  const config = type && type !== "custom" ? resolveAkgConfig(type) : undefined;
  if (!config) {
    return typeof numericTarget === "number" && numericTarget > 0
      ? numericTarget.toFixed(2)
      : "";
  }
  if (key === "energi") return `${config.energiMin}–${config.energiMax}`;
  if (key === "protein") return `${config.proteinMin}–${config.proteinMax}`;
  if (key === "lemak") return `${config.lemakMin}–${config.lemakMax}`;
  if (key === "kh") return `${config.khMin}–${config.khMax}`;
  return typeof numericTarget === "number" && numericTarget > 0
    ? numericTarget.toFixed(2)
    : "";
}

function getAkgPercentAndStatus(
  actual: number,
  target: number | null,
  rangeMin?: number,
  rangeMax?: number
): { percent: number | null; statusLabel: string; tone: "none" | "kurang" | "sesuai" | "lebih" } {
  if (typeof target !== "number" || target <= 0) {
    return { percent: null, statusLabel: "", tone: "none" };
  }
  const percent = (actual / target) * 100;
  if (typeof rangeMin === "number" && typeof rangeMax === "number" && rangeMin > 0 && rangeMax > 0) {
    if (actual < rangeMin) return { percent, statusLabel: "KURANG", tone: "kurang" };
    if (actual <= rangeMax) return { percent, statusLabel: "SESUAI", tone: "sesuai" };
    return { percent, statusLabel: "LEBIH", tone: "lebih" };
  }
  if (percent < 90) return { percent, statusLabel: "KURANG (<90%)", tone: "kurang" };
  if (percent <= 110) return { percent, statusLabel: "SESUAI (90-110%)", tone: "sesuai" };
  return { percent, statusLabel: "LEBIH (>110%)", tone: "lebih" };
}

export default function CekGiziTab({
  tkpiList,
  items,
  setItems,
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
  leftLogoCrop,
  setLeftLogoCrop,
  rightLogoCrop,
  setRightLogoCrop,
  paperSize = "A4",
  setPaperSize = () => {},
  kopConfig = DEFAULT_UNIFIED_KOP_CONFIG,
  profile,
  isAdmin = true,
  saveSync,
  masterMenu,
  plannedDates = [],
  foodCostDays = [],
  harianPM = [],
  collections = [],
  onCollectionsChange,
  standarResepList = [],
  onStandarResepChange,
  onApplyToFoodCost,
  onNavigateToFoodCost,
}: CekGiziTabProps) {
  const [rujukanAkgType, setRujukanAkgType] = useState<string>("sd_besar");
  const [customRujukanAkg, setCustomRujukanAkg] = useState<number>(700);
  const [showTargetsEditor, setShowTargetsEditor] = useState<boolean>(false);

  // Sync from Food Cost by planning date
  const [selectedSyncHariKe, setSelectedSyncHariKe] = useState<number>(() => {
    const firstWithData = foodCostDays.find(
      (d) =>
        (d.categoryEntries || []).some((ce) => (ce.bahanList || []).length > 0) ||
        (d.porsiBesarBahan || []).length > 0 ||
        (d.porsiKecilBahan || []).length > 0 ||
        Boolean((d.namaMenu || "").trim())
    );
    return firstWithData?.hariKe || 1;
  });
  const [syncRujukanOverrides, setSyncRujukanOverrides] = useState<Record<string, string>>({});
  const [showSyncDetails, setShowSyncDetails] = useState<boolean>(true);

  // Active menu draft metadata
  const [selectedMasterKey, setSelectedMasterKey] = useState<string>("");
  const [activeMenuName, setActiveMenuName] = useState<string>(
    () => items[0]?.namaMenu || ""
  );
  const [activeSourceLabel, setActiveSourceLabel] = useState<string>("");
  const [activePlanId, setActivePlanId] = useState<string | undefined>(undefined);
  const [activeJenisMenu, setActiveJenisMenu] =
    useState<FoodCostDay["jenisMenu"]>("Basah");
  const [activeDefaultHariKe, setActiveDefaultHariKe] = useState<number>(1);
  const [activeSasaranIds, setActiveSasaranIds] = useState<string[]>([]);
  const [loadedCollectionId, setLoadedCollectionId] = useState<string | null>(
    null
  );

  // Save panel state
  const [showSaveBar, setShowSaveBar] = useState<boolean>(false);
  const [saveNameDraft, setSaveNameDraft] = useState<string>("");
  const [saveNoteDraft, setSaveNoteDraft] = useState<string>("");
  const [saveJenisDraft, setSaveJenisDraft] =
    useState<FoodCostDay["jenisMenu"]>("Basah");
  const [saveSasaranIdsDraft, setSaveSasaranIdsDraft] = useState<string[]>([]);

  // Library state
  const [collectionSearch, setCollectionSearch] = useState<string>("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmClearDraft, setConfirmClearDraft] = useState<boolean>(false);

  // Feedback banner
  const [notice, setNotice] = useState<{
    message: string;
    tone: "success" | "info" | "warn";
    showGoToFoodCost?: boolean;
  } | null>(null);

  // Apply modal state
  const [applyTarget, setApplyTarget] = useState<ApplyModalTarget | null>(null);
  const [applyHariKe, setApplyHariKe] = useState<number>(1);
  const [applyJenisMenu, setApplyJenisMenu] =
    useState<FoodCostDay["jenisMenu"]>("Basah");
  const [applyTargetPorsi, setApplyTargetPorsi] = useState<
    "besar" | "kecil" | "both"
  >("both");
  const [applyMode, setApplyMode] = useState<"replace" | "append">("replace");
  const [applyUpdateMenuName, setApplyUpdateMenuName] = useState<boolean>(true);

  // Standar Resep state
  const [loadedResepId, setLoadedResepId] = useState<string | null>(null);
  const [showSaveResepBar, setShowSaveResepBar] = useState<boolean>(false);
  const [resepNameDraft, setResepNameDraft] = useState<string>("");
  const [resepKategoriListDraft, setResepKategoriListDraft] = useState<
    StandarResepKategori[]
  >(["karbohidrat"]);
  const [resepTargetPorsiDraft, setResepTargetPorsiDraft] = useState<
    "besar" | "kecil" | "umum"
  >("umum");
  const [resepSasaranIdsDraft, setResepSasaranIdsDraft] = useState<string[]>(
    []
  );
  const [resepNoteDraft, setResepNoteDraft] = useState<string>("");
  const [resepFilterKategori, setResepFilterKategori] = useState<
    "semua" | StandarResepKategori
  >("semua");
  const [resepFilterPmId, setResepFilterPmId] = useState<string>("semua");
  const [resepSearch, setResepSearch] = useState<string>("");
  const [confirmDeleteResepId, setConfirmDeleteResepId] = useState<string | null>(
    null
  );

  // Standalone modal to create Standar Resep without touching Sandbox draft
  const [showCreateResepModal, setShowCreateResepModal] =
    useState<boolean>(false);
  const [modalResepKategoriList, setModalResepKategoriList] = useState<
    StandarResepKategori[]
  >(["karbohidrat"]);
  const [modalResepNama, setModalResepNama] = useState<string>("");
  const [modalResepTargetPorsi, setModalResepTargetPorsi] = useState<
    "besar" | "kecil" | "umum"
  >("umum");
  const [modalResepSasaranIds, setModalResepSasaranIds] = useState<string[]>(
    []
  );
  const [modalResepCatatan, setModalResepCatatan] = useState<string>("");
  const [modalResepItems, setModalResepItems] = useState<StandarResepItem[]>([]);

  // Active PM categories strictly matching what the user filled on Panel PM
  const activePmCategories = useMemo(
    () => getInputtedCategoriesAcrossAllDaysPM(harianPM),
    [harianPM]
  );

  const pmCategoryLabelMap = useMemo(() => {
    const map = new Map<string, { label: string; shortLabel: string; isAlergi?: boolean }>();
    ALL_KATEGORI_WITH_ALERGI.forEach((def) => {
      map.set(def.id, {
        label: def.label,
        shortLabel: def.shortLabel,
        isAlergi: def.isAlergi,
      });
    });
    activePmCategories.forEach((cat) => {
      map.set(cat.id, {
        label: cat.label,
        shortLabel: cat.shortLabel,
        isAlergi: cat.isAlergi,
      });
    });
    return map;
  }, [activePmCategories]);

  const formatPmLabel = (id: string) =>
    pmCategoryLabelMap.get(id)?.shortLabel ||
    pmCategoryLabelMap.get(id)?.label ||
    id;

  const renderPmCategoryPicker = (
    selectedIds: string[],
    onChangeIds: (next: string[]) => void,
    labelText = "Kategori Sasaran PM (dari Panel PM)"
  ) => {
    const toggleId = (id: string) => {
      if (selectedIds.includes(id)) {
        onChangeIds(selectedIds.filter((x) => x !== id));
      } else {
        onChangeIds([...selectedIds, id]);
      }
    };
    const allSelected =
      activePmCategories.length > 0 &&
      activePmCategories.every((c) => selectedIds.includes(c.id));

    return (
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-slate-600">
            {labelText}
          </span>
          {activePmCategories.length > 0 && (
            <div className="flex items-center gap-2 text-[10px]">
              <button
                type="button"
                onClick={() =>
                  onChangeIds(
                    allSelected ? [] : activePmCategories.map((c) => c.id)
                  )
                }
                className="font-semibold text-indigo-600 hover:text-indigo-800 cursor-pointer"
              >
                {allSelected ? "Reset (Umum)" : "Pilih Semua"}
              </button>
              {selectedIds.length > 0 && !allSelected && (
                <button
                  type="button"
                  onClick={() => onChangeIds([])}
                  className="font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Kosongkan
                </button>
              )}
            </div>
          )}
        </div>
        {activePmCategories.length === 0 ? (
          <p className="text-[11px] text-slate-400 italic bg-white border border-dashed border-slate-200 rounded-lg px-3 py-2">
            Belum ada jumlah PM diisi pada panel Penerima Manfaat (PM). Setelah diisi, pilihan kategori PM akan muncul otomatis di sini.
          </p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {activePmCategories.map((cat) => {
              const active = selectedIds.includes(cat.id);
              const isAlg = Boolean(cat.isAlergi || isAlergiSasaranId(cat.id));
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => toggleId(cat.id)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium transition cursor-pointer ${
                    active
                      ? isAlg
                        ? "bg-amber-600 border-amber-600 text-white"
                        : "bg-indigo-600 border-indigo-600 text-white"
                      : isAlg
                        ? "bg-amber-50/70 border-amber-200 text-amber-800 hover:bg-amber-100/70"
                        : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  {active && <Check className="w-3 h-3 shrink-0" />}
                  <span>{cat.label}</span>
                </button>
              );
            })}
          </div>
        )}
        {activePmCategories.length > 0 && selectedIds.length === 0 && (
          <p className="text-[10px] text-slate-400">
            Tidak ada yang dipilih = berlaku umum untuk semua kategori PM.
          </p>
        )}
      </div>
    );
  };

  const renderResepCategoryMultiPicker = (
    selectedList: StandarResepKategori[],
    onChangeList: (next: StandarResepKategori[]) => void,
    labelText = "Kategori Komponen Resep (bisa pilih 1, beberapa, atau semua)"
  ) => {
    const toggleKat = (katId: StandarResepKategori) => {
      if (selectedList.includes(katId)) {
        onChangeList(selectedList.filter((k) => k !== katId));
      } else {
        onChangeList([...selectedList, katId]);
      }
    };
    const allSelected =
      selectedList.length === STANDAR_RESEP_CATEGORIES.length;

    return (
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-slate-600">
            {labelText}
            {selectedList.length > 0 && (
              <span className="ml-1.5 text-[10px] font-medium text-emerald-700 tabular-nums">
                ({selectedList.length} dipilih)
              </span>
            )}
          </span>
          <div className="flex items-center gap-2 text-[10px]">
            <button
              type="button"
              onClick={() =>
                onChangeList(
                  allSelected
                    ? [STANDAR_RESEP_CATEGORIES[0].id]
                    : STANDAR_RESEP_CATEGORIES.map((c) => c.id)
                )
              }
              className="font-semibold text-emerald-700 hover:text-emerald-900 cursor-pointer"
            >
              {allSelected ? "Reset (1)" : "Pilih Semua"}
            </button>
            {selectedList.length > 1 && !allSelected && (
              <button
                type="button"
                onClick={() => onChangeList([])}
                className="font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                Kosongkan
              </button>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {STANDAR_RESEP_CATEGORIES.map((cat) => {
            const active = selectedList.includes(cat.id);
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => toggleKat(cat.id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium transition cursor-pointer ${
                  active
                    ? "bg-emerald-600 border-emerald-600 text-white shadow-xs"
                    : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                }`}
              >
                {active ? (
                  <Check className="w-3 h-3 shrink-0" />
                ) : (
                  <span className={`w-2 h-2 rounded-full shrink-0 ${cat.dotClass}`} />
                )}
                <span>{cat.label}</span>
              </button>
            );
          })}
        </div>
        {selectedList.length === 0 && (
          <p className="text-[10px] text-amber-700">
            Pilih minimal 1 kategori komponen sebelum menyimpan standar resep.
          </p>
        )}
      </div>
    );
  };

  useEffect(() => {
    if (!applyTarget && !showCreateResepModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (showCreateResepModal) setShowCreateResepModal(false);
        else if (applyTarget) setApplyTarget(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [applyTarget, showCreateResepModal]);

  const showNotice = (
    message: string,
    tone: "success" | "info" | "warn" = "success",
    showGoToFoodCost = false
  ) => {
    setNotice({ message, tone, showGoToFoodCost });
  };

  const tkpiMap = useMemo(() => {
    const map = new Map<string, TKPIItem>();
    for (let i = 0; i < tkpiList.length; i++) {
      const item = tkpiList[i];
      if (item && item.id) map.set(item.id, item);
    }
    return map;
  }, [tkpiList]);

  // Extract selectable menu names from Master Menu plans (with legacy fallback)
  const masterMenuOptions = useMemo<MasterMenuOption[]>(() => {
    if (!masterMenu) return [];
    const normalized = ensureMasterMenuPlans(masterMenu, plannedDates);
    const results: MasterMenuOption[] = [];

    const plans = normalized.plans || [];
    plans.forEach((plan) => {
      const dayCount = Math.max(plannedDates.length, plan.days?.length || 0);
      for (let idx = 0; idx < dayCount; idx++) {
        const tanggal = plannedDates[idx];
        const dayItem =
          (tanggal && plan.daysByDate?.[tanggal]) || plan.days?.[idx];
        const composed = composeMenuName(dayItem).trim();
        if (!composed) continue;
        const hariKe = idx + 1;
        const dateSuffix = tanggal ? ` · ${formatIndonesianDate(tanggal)}` : "";
        const sourceLabel = `${plan.title} · Hari ${hariKe}${dateSuffix}`;
        results.push({
          key: `plan_${plan.id}_h${hariKe}`,
          namaMenu: composed,
          sourceLabel,
          planTitle: plan.title,
          planId: plan.id,
          hariKe,
          tanggal,
          dietType: plan.dietType,
          suggestedJenisMenu: mapDietToJenisMenu(plan.dietType, plan.title),
        });
      }
    });

    if (results.length === 0) {
      const legacySets: Array<{
        title: string;
        dietType: MasterMenuDietType;
        items: MasterMenu["usiaSekolah"];
      }> = [
        { title: "Usia Sekolah", dietType: "Standar", items: masterMenu.usiaSekolah || [] },
        { title: "3B (Bumil/Busui/Balita)", dietType: "Standar", items: masterMenu.tigaB || [] },
        { title: "MP-ASI", dietType: "MP-ASI", items: masterMenu.mpAsi || [] },
        { title: "Usia Sekolah Alergi", dietType: "Alergi", items: masterMenu.usiaSekolahAlergi || [] },
        { title: "3B Alergi", dietType: "Alergi", items: masterMenu.tigaBAlergi || [] },
      ];
      legacySets.forEach((set, sIdx) => {
        set.items.forEach((dayItem, idx) => {
          const composed = composeMenuName(dayItem).trim();
          if (!composed) return;
          const hariKe = idx + 1;
          const tanggal = plannedDates[idx];
          const dateSuffix = tanggal ? ` · ${formatIndonesianDate(tanggal)}` : "";
          results.push({
            key: `legacy_${sIdx}_h${hariKe}`,
            namaMenu: composed,
            sourceLabel: `${set.title} · Hari ${hariKe}${dateSuffix}`,
            planTitle: set.title,
            hariKe,
            tanggal,
            dietType: set.dietType,
            suggestedJenisMenu: mapDietToJenisMenu(set.dietType, set.title),
          });
        });
      });
    }

    return results;
  }, [masterMenu, plannedDates]);

  const masterMenuOptionGroups = useMemo(() => {
    const groups = new Map<string, MasterMenuOption[]>();
    masterMenuOptions.forEach((opt) => {
      const list = groups.get(opt.planTitle) || [];
      list.push(opt);
      groups.set(opt.planTitle, list);
    });
    return Array.from(groups.entries());
  }, [masterMenuOptions]);

  const dayPickerOptions = useMemo(() => {
    const maxDay = Math.max(
      plannedDates.length,
      ...foodCostDays.map((d) => Number(d.hariKe) || 0),
      10
    );
    const list: Array<{ hariKe: number; tanggal?: string; label: string }> = [];
    for (let h = 1; h <= maxDay; h++) {
      const tanggal = plannedDates[h - 1];
      const label = tanggal
        ? `Hari ${h} — ${formatIndonesianDate(tanggal)}`
        : `Hari ${h}`;
      list.push({ hariKe: h, tanggal, label });
    }
    return list;
  }, [plannedDates, foodCostDays]);

  const applyTargetMenuChoices = useMemo(() => {
    const tanggal = plannedDates[Math.max(0, applyHariKe - 1)];
    const choices: Array<{
      key: string;
      label: string;
      jenisMenu: FoodCostDay["jenisMenu"];
    }> = [];
    const seen = new Set<string>();

    const pushChoice = (
      key: string,
      label: string,
      jenisMenu: FoodCostDay["jenisMenu"]
    ) => {
      if (seen.has(key)) return;
      seen.add(key);
      choices.push({ key, label, jenisMenu });
    };

    // Existing Food Cost entries on the selected day (by actual menu name)
    foodCostDays.forEach((d) => {
      if (Number(d.hariKe) !== applyHariKe) return;
      if (tanggal && d.tanggal && d.tanggal !== tanggal) return;
      const menuLabel = d.namaMenu?.trim();
      const catTitles = (d.categoryEntries || [])
        .map((c) => c.title?.trim())
        .filter(Boolean);
      const displayLabel = menuLabel
        ? menuLabel
        : catTitles.length > 0
          ? catTitles.join(" · ")
          : `Data Food Cost Hari ${applyHariKe}`;
      pushChoice(`fc_${d.jenisMenu}`, displayLabel, d.jenisMenu);
    });

    // Master Menu plans matching the selected day
    masterMenuOptions.forEach((opt) => {
      if (opt.hariKe !== applyHariKe) return;
      pushChoice(
        `mm_${opt.key}`,
        `${opt.namaMenu} — ${opt.planTitle}`,
        opt.suggestedJenisMenu
      );
    });

    // Active/default fallback labeled by actual menu name & PM categories
    if (applyTarget) {
      const pmLabel =
        activeSasaranIds.length > 0
          ? activeSasaranIds.map((id) => formatPmLabel(id)).join(", ")
          : "";
      const fallbackLabel = pmLabel
        ? `${applyTarget.namaMenu} (${pmLabel})`
        : applyTarget.namaMenu;
      pushChoice(
        `default_${applyTarget.defaultJenisMenu}`,
        fallbackLabel,
        applyTarget.defaultJenisMenu
      );
    }

    return choices;
  }, [
    plannedDates,
    applyHariKe,
    foodCostDays,
    masterMenuOptions,
    applyTarget,
    activeSasaranIds,
    formatPmLabel,
  ]);

  // Detailed targets for all 19 nutrients: ONLY populate nutrients present in the selected reference!
  // Nutrients without a reference stay null (displayed blank).
  const [akgTargets, setAkgTargets] = useState<Record<string, number | null>>(() =>
    buildAkgTargetsFromRujukan("sd_besar")
  );

  const handleRujukanChange = (type: string) => {
    setRujukanAkgType(type);
    if (type !== "custom") {
      setAkgTargets(buildAkgTargetsFromRujukan(type));
    }
  };

  const handleCustomEnergyChange = (energyVal: number) => {
    setCustomRujukanAkg(energyVal);
    setAkgTargets((prev) => ({
      ...prev,
      energi: energyVal > 0 ? energyVal : null,
    }));
  };

  const handleTargetFieldChange = (key: string, rawValue: string) => {
    const trimmed = rawValue.trim();
    const parsed = trimmed === "" ? null : Number(trimmed);
    setAkgTargets((prev) => ({
      ...prev,
      [key]: parsed !== null && Number.isFinite(parsed) && parsed > 0 ? parsed : null,
    }));
    setRujukanAkgType("custom");
  };

  const handleSelectMasterMenu = (optionKey: string) => {
    setSelectedMasterKey(optionKey);
    if (!optionKey) return;
    const found = masterMenuOptions.find((o) => o.key === optionKey);
    if (!found) return;
    setActiveMenuName(found.namaMenu);
    setActiveSourceLabel(found.sourceLabel);
    setActivePlanId(found.planId);
    setActiveJenisMenu(found.suggestedJenisMenu);
    setActiveDefaultHariKe(found.hariKe);
    setSaveNameDraft(found.namaMenu);
    setSaveJenisDraft(found.suggestedJenisMenu);
    if (items.length > 0) {
      setItems((prev) =>
        prev.map((row) => ({ ...row, namaMenu: found.namaMenu }))
      );
    }
    showNotice(
      `Nama menu diambil dari Master Menu: "${found.namaMenu}". Silakan atur uraian bahan dan BB (gram).`,
      "info"
    );
  };

  const handleApplyNameToAllRows = () => {
    const clean = activeMenuName.trim();
    if (!clean) return;
    setItems((prev) => prev.map((row) => ({ ...row, namaMenu: clean })));
    showNotice(`Nama menu "${clean}" diterapkan ke semua baris bahan.`, "info");
  };

  const addRow = () => {
    const newItem: CekGiziInput = {
      id: createId("cek"),
      namaMenu: activeMenuName.trim() || items[0]?.namaMenu || "Menu Baru",
      tkpiId: tkpiList[0]?.id || "beras_giling",
      berat: 50,
      urt: "1 porsi",
      hargaSatuan: 0,
    };
    setItems([...items, newItem]);
  };

  const removeRow = (id: string) => {
    setItems(items.filter((item) => item.id !== id));
  };

  const handleRowChange = (
    index: number,
    field: keyof CekGiziInput,
    value: CekGiziInput[keyof CekGiziInput]
  ) => {
    const updated = [...items];
    updated[index] = { ...updated[index], [field]: value };
    setItems(updated);
  };

  const handleClearDraft = () => {
    setItems([]);
    setActiveMenuName("");
    setActiveSourceLabel("");
    setActivePlanId(undefined);
    setSelectedMasterKey("");
    setActiveSasaranIds([]);
    setLoadedCollectionId(null);
    setLoadedResepId(null);
    setConfirmClearDraft(false);
    setShowSaveBar(false);
    setShowSaveResepBar(false);
    showNotice("Draft Sandbox dikosongkan. Koleksi & standar resep tersimpan tetap aman.", "info");
  };

  // Totals across all 19 nutrients + estimated cost & BB weight
  const { totals, estHargaPorsi, totalBeratBB } = useMemo(() => {
    const nextTotals: Record<string, number> = {};
    NUTRIENTS_LIST.forEach((n) => {
      nextTotals[n.key] = 0;
    });
    let hargaTotal = 0;
    let beratTotal = 0;
    items.forEach((item) => {
      const berat = Number(item.berat) || 0;
      beratTotal += berat;
      const harga = Number(item.hargaSatuan) || 0;
      if (harga > 0 && berat > 0) {
        hargaTotal += (berat / 1000) * harga;
      }
      const tkpi = tkpiMap.get(item.tkpiId);
      if (tkpi) {
        const factor = berat / 100;
        NUTRIENTS_LIST.forEach((n) => {
          const val = Number((tkpi as unknown as Record<string, unknown>)[n.key]) || 0;
          nextTotals[n.key] += val * factor;
        });
      }
    });
    return {
      totals: nextTotals,
      estHargaPorsi: hargaTotal,
      totalBeratBB: beratTotal,
    };
  }, [items, tkpiMap]);

  const buildCollectionItemsFromDraft = (): SandboxMenuCollectionItem[] =>
    items.map((row) => {
      const tkpi = tkpiMap.get(row.tkpiId);
      return {
        id: row.id || createId("sb_item"),
        tkpiId: row.tkpiId,
        namaBahan: tkpi?.nama || row.namaMenu || row.tkpiId,
        beratBB: Number(row.berat) || 0,
        urt: row.urt || "1 porsi",
        hargaSatuan: Number(row.hargaSatuan) || 0,
        bdd: row.bdd ?? tkpi?.bdd ?? 100,
        formula: "kg",
      };
    });

  const buildNutritionSummary = (): SandboxMenuNutritionSummary => ({
    energi: Number((totals.energi || 0).toFixed(1)),
    protein: Number((totals.protein || 0).toFixed(1)),
    lemak: Number((totals.lemak || 0).toFixed(1)),
    kh: Number((totals.kh || 0).toFixed(1)),
    serat: Number((totals.serat || 0).toFixed(1)),
    estHargaPorsi: Math.round(estHargaPorsi),
  });

  const handleOpenSaveBar = () => {
    if (items.length === 0) {
      showNotice("Tambahkan minimal 1 bahan makanan sebelum menyimpan koleksi.", "warn");
      return;
    }
    const loadedCol = loadedCollectionId
      ? collections.find((c) => c.id === loadedCollectionId)
      : undefined;
    setSaveNameDraft(
      activeMenuName.trim() ||
        loadedCol?.namaMenu ||
        items[0]?.namaMenu?.trim() ||
        "Koleksi Menu Baru"
    );
    setSaveNoteDraft(loadedCol?.catatan || "");
    setSaveJenisDraft(loadedCol?.jenisMenu || activeJenisMenu);
    setSaveSasaranIdsDraft(
      loadedCol?.sasaranIds?.length ? loadedCol.sasaranIds : activeSasaranIds
    );
    setShowSaveBar(true);
  };

  const handleSaveCollection = (mode: "new" | "update") => {
    if (!onCollectionsChange) return;
    if (items.length === 0) {
      showNotice("Tambahkan minimal 1 bahan makanan terlebih dahulu.", "warn");
      return;
    }
    const cleanName =
      saveNameDraft.trim() || activeMenuName.trim() || "Koleksi Menu Sandbox";
    const nowIso = new Date().toISOString();
    const mappedItems = buildCollectionItemsFromDraft();
    const summary = buildNutritionSummary();
    const cleanSasaranIds =
      saveSasaranIdsDraft.length > 0 ? [...saveSasaranIdsDraft] : undefined;

    if (mode === "update" && loadedCollectionId) {
      const next = collections.map((col) =>
        col.id === loadedCollectionId
          ? {
              ...col,
              namaMenu: cleanName,
              sourceLabel: activeSourceLabel || col.sourceLabel,
              masterMenuPlanId: activePlanId || col.masterMenuPlanId,
              jenisMenu: saveJenisDraft,
              sasaranIds: cleanSasaranIds,
              rujukanAkgType,
              items: mappedItems,
              nutritionSummary: summary,
              catatan: saveNoteDraft.trim() || undefined,
              updatedAtIso: nowIso,
            }
          : col
      );
      onCollectionsChange(next);
      setActiveMenuName(cleanName);
      setActiveJenisMenu(saveJenisDraft);
      setActiveSasaranIds(cleanSasaranIds || []);
      setShowSaveBar(false);
      showNotice(NOTIF_MESSAGES.OPERATIONAL_SUCCESS, "success");
      return;
    }

    const newCol: SandboxMenuCollection = {
      id: createId("sb_col"),
      namaMenu: cleanName,
      sourceLabel: activeSourceLabel || undefined,
      masterMenuPlanId: activePlanId,
      jenisMenu: saveJenisDraft,
      sasaranIds: cleanSasaranIds,
      rujukanAkgType,
      items: mappedItems,
      nutritionSummary: summary,
      catatan: saveNoteDraft.trim() || undefined,
      savedAtIso: nowIso,
      updatedAtIso: nowIso,
    };
    onCollectionsChange([newCol, ...collections]);
    setLoadedCollectionId(newCol.id);
    setActiveMenuName(cleanName);
    setActiveJenisMenu(saveJenisDraft);
    setActiveSasaranIds(cleanSasaranIds || []);
    setShowSaveBar(false);
    showNotice(NOTIF_MESSAGES.OPERATIONAL_SUCCESS, "success");
  };

  const handleLoadCollection = (col: SandboxMenuCollection) => {
    const nextRows: CekGiziInput[] = (col.items || []).map((it) => ({
      id: createId("cek"),
      namaMenu: col.namaMenu,
      tkpiId: it.tkpiId,
      berat: Number(it.beratBB) || 0,
      urt: it.urt || "1 porsi",
      hargaSatuan: Number(it.hargaSatuan) || 0,
      bdd: it.bdd,
    }));
    setItems(nextRows);
    setActiveMenuName(col.namaMenu);
    setActiveSourceLabel(col.sourceLabel || "");
    setActivePlanId(col.masterMenuPlanId);
    setActiveJenisMenu(col.jenisMenu || "Basah");
    setActiveSasaranIds(col.sasaranIds || []);
    setLoadedCollectionId(col.id);
    setSelectedMasterKey("");
    setShowSaveBar(false);
    if (col.rujukanAkgType && col.rujukanAkgType !== "custom") {
      handleRujukanChange(col.rujukanAkgType);
    }
    showNotice(
      `Koleksi "${col.namaMenu}" dimuat ke editor (${nextRows.length} bahan beserta BB).`,
      "info"
    );
  };

  const handleDuplicateCollection = (col: SandboxMenuCollection) => {
    if (!onCollectionsChange) return;
    const nowIso = new Date().toISOString();
    const copy: SandboxMenuCollection = {
      ...col,
      id: createId("sb_col"),
      namaMenu: `${col.namaMenu} (Salinan)`,
      items: (col.items || []).map((it) => ({ ...it, id: createId("sb_item") })),
      savedAtIso: nowIso,
      updatedAtIso: nowIso,
    };
    onCollectionsChange([copy, ...collections]);
    showNotice(`Salinan "${copy.namaMenu}" berhasil dibuat.`, "success");
  };

  const handleDeleteCollection = (id: string) => {
    if (!onCollectionsChange) return;
    const target = collections.find((c) => c.id === id);
    onCollectionsChange(collections.filter((c) => c.id !== id));
    if (loadedCollectionId === id) setLoadedCollectionId(null);
    setConfirmDeleteId(null);
    showNotice(`Koleksi "${target?.namaMenu || ""}" dihapus.`, "info");
  };

  const openApplyModalForDraft = () => {
    if (items.length === 0) {
      showNotice("Tambahkan minimal 1 bahan makanan sebelum menerapkan ke Food Cost.", "warn");
      return;
    }
    const cleanName =
      activeMenuName.trim() || items[0]?.namaMenu?.trim() || "Menu Sandbox";
    setApplyHariKe(activeDefaultHariKe || 1);
    setApplyJenisMenu(activeJenisMenu || "Basah");
    setApplyTargetPorsi("both");
    setApplyMode("replace");
    setApplyUpdateMenuName(true);
    setApplyTarget({
      namaMenu: cleanName,
      sourceLabel: activeSourceLabel || undefined,
      masterMenuPlanId: activePlanId,
      defaultJenisMenu: activeJenisMenu || "Basah",
      defaultHariKe: activeDefaultHariKe || 1,
      items: buildCollectionItemsFromDraft(),
    });
  };

  const openApplyModalForCollection = (col: SandboxMenuCollection) => {
    if (!col.items || col.items.length === 0) {
      showNotice("Koleksi ini belum memiliki uraian bahan.", "warn");
      return;
    }
    const matchedDay = (() => {
      const m = /Hari\s+(\d+)/i.exec(col.sourceLabel || "");
      return m ? Math.max(1, Number(m[1]) || 1) : 1;
    })();
    setApplyHariKe(matchedDay);
    setApplyJenisMenu(col.jenisMenu || "Basah");
    setApplyTargetPorsi("both");
    setApplyMode("replace");
    setApplyUpdateMenuName(true);
    setApplyTarget({
      namaMenu: col.namaMenu,
      sourceLabel: col.sourceLabel,
      masterMenuPlanId: col.masterMenuPlanId,
      defaultJenisMenu: col.jenisMenu || "Basah",
      defaultHariKe: matchedDay,
      items: col.items,
    });
  };

  const handleConfirmApply = () => {
    if (!applyTarget || !onApplyToFoodCost) return;
    const tanggal = plannedDates[Math.max(0, applyHariKe - 1)];
    onApplyToFoodCost({
      namaMenu: applyTarget.namaMenu,
      hariKe: applyHariKe,
      tanggal,
      jenisMenu: applyJenisMenu,
      targetPorsi: applyTargetPorsi,
      mode: applyMode,
      updateMenuName: applyUpdateMenuName,
      masterMenuPlanId: applyTarget.masterMenuPlanId,
      items: applyTarget.items,
    });
    const porsiLabel =
      applyTargetPorsi === "both"
        ? "Porsi Besar & Kecil"
        : applyTargetPorsi === "besar"
          ? "Porsi Besar"
          : "Porsi Kecil";
    const tanggalLabel = tanggal ? ` (${formatIndonesianDate(tanggal)})` : "";
    showNotice(
      `"${applyTarget.namaMenu}" (${applyTarget.items.length} bahan & BB) berhasil diterapkan ke Nilai Gizi & Food Cost — Hari ${applyHariKe}${tanggalLabel}, ${porsiLabel}.`,
      "success",
      true
    );
    setApplyTarget(null);
  };

  const filteredCollections = useMemo(() => {
    const q = collectionSearch.trim().toLowerCase();
    if (!q) return collections;
    return collections.filter((col) => {
      const hay = [
        col.namaMenu,
        col.sourceLabel || "",
        col.catatan || "",
        ...(col.sasaranIds || []).map((sid) => formatPmLabel(sid)),
        ...(col.items || []).map((it) => it.namaBahan),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [collections, collectionSearch]);

  const loadedCollection = useMemo(
    () =>
      loadedCollectionId
        ? collections.find((c) => c.id === loadedCollectionId) || null
        : null,
    [collections, loadedCollectionId]
  );

  const loadedResep = useMemo(
    () =>
      loadedResepId
        ? standarResepList.find((r) => r.id === loadedResepId) || null
        : null,
    [standarResepList, loadedResepId]
  );

  const resepCountsByKategori = useMemo(() => {
    const counts: Record<string, number> = { semua: standarResepList.length };
    STANDAR_RESEP_CATEGORIES.forEach((cat) => {
      counts[cat.id] = 0;
    });
    standarResepList.forEach((r) => {
      getStandarResepCategories(r).forEach((kat) => {
        counts[kat] = (counts[kat] || 0) + 1;
      });
    });
    return counts;
  }, [standarResepList]);

  const filteredStandarResep = useMemo(() => {
    const q = resepSearch.trim().toLowerCase();
    return standarResepList.filter((r) => {
      if (!standarResepMatchesCategory(r, resepFilterKategori)) {
        return false;
      }
      if (resepFilterPmId !== "semua") {
        const ids = r.sasaranIds || [];
        if (ids.length > 0 && !ids.includes(resepFilterPmId)) {
          return false;
        }
        if (resepFilterPmId === "__khusus__" && ids.length === 0) return false;
      }
      if (!q) return true;
      const catLabel = formatStandarResepCategoryLabels(r);
      const pmLabels = (r.sasaranIds || []).map(formatPmLabel).join(" ");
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
  }, [standarResepList, resepFilterKategori, resepFilterPmId, resepSearch, pmCategoryLabelMap]);

  const handleOpenSaveResepBar = () => {
    if (items.length === 0) {
      showNotice("Tambahkan minimal 1 bahan makanan sebelum menyimpan Standar Resep.", "warn");
      return;
    }
    const curResep = loadedResepId
      ? standarResepList.find((r) => r.id === loadedResepId)
      : undefined;
    setResepNameDraft(
      curResep?.namaResep ||
        activeMenuName.trim() ||
        items[0]?.namaMenu?.trim() ||
        ""
    );
    setResepKategoriListDraft(
      curResep ? getStandarResepCategories(curResep) : ["karbohidrat"]
    );
    setResepTargetPorsiDraft(curResep?.targetPorsi || "umum");
    setResepSasaranIdsDraft(
      curResep?.sasaranIds?.length ? curResep.sasaranIds : activeSasaranIds
    );
    setResepNoteDraft(curResep?.catatan || "");
    setShowSaveBar(false);
    setShowSaveResepBar(true);
  };

  const handleSaveStandarResepFromDraft = (mode: "new" | "update") => {
    if (!onStandarResepChange) return;
    if (items.length === 0) {
      showNotice("Tambahkan minimal 1 bahan makanan terlebih dahulu.", "warn");
      return;
    }
    if (resepKategoriListDraft.length === 0) {
      showNotice("Pilih minimal 1 kategori komponen untuk standar resep.", "warn");
      return;
    }
    const cleanCats: StandarResepKategori[] = Array.from(
      new Set<StandarResepKategori>(resepKategoriListDraft)
    );
    const primaryKat = cleanCats[0];
    const primaryMeta = getStandarResepCategoryMeta(primaryKat);
    const catLabelsText = cleanCats
      .map((k) => getStandarResepCategoryMeta(k).label)
      .join(", ");
    const cleanName =
      resepNameDraft.trim() ||
      activeMenuName.trim() ||
      `Standar ${primaryMeta.shortLabel}`;
    const nowIso = new Date().toISOString();
    const mappedItems: StandarResepItem[] = buildCollectionItemsFromDraft();
    const summary = computeResepNutritionSummary(mappedItems, tkpiMap);
    const cleanSasaranIds =
      resepSasaranIdsDraft.length > 0 ? [...resepSasaranIdsDraft] : undefined;

    if (mode === "update" && loadedResepId) {
      const next = standarResepList.map((r) =>
        r.id === loadedResepId
          ? {
              ...r,
              kategori: primaryKat,
              kategoriList: cleanCats,
              namaResep: cleanName,
              targetPorsi: resepTargetPorsiDraft,
              sasaranIds: cleanSasaranIds,
              items: mappedItems,
              nutritionSummary: summary,
              catatan: resepNoteDraft.trim() || undefined,
              updatedAtIso: nowIso,
            }
          : r
      );
      onStandarResepChange(next);
      setShowSaveResepBar(false);
      showNotice(NOTIF_MESSAGES.OPERATIONAL_SUCCESS, "success");
      return;
    }

    const created: StandarResep = {
      id: createId("sr"),
      kategori: primaryKat,
      kategoriList: cleanCats,
      namaResep: cleanName,
      targetPorsi: resepTargetPorsiDraft,
      sasaranIds: cleanSasaranIds,
      items: mappedItems,
      nutritionSummary: summary,
      catatan: resepNoteDraft.trim() || undefined,
      savedAtIso: nowIso,
      updatedAtIso: nowIso,
    };
    onStandarResepChange([created, ...standarResepList]);
    setLoadedResepId(created.id);
    setShowSaveResepBar(false);
    showNotice(NOTIF_MESSAGES.OPERATIONAL_SUCCESS, "success");
  };

  const openCreateResepModal = (defaultKat?: StandarResepKategori) => {
    const kat: StandarResepKategori =
      defaultKat ||
      (resepFilterKategori === "semua" ? "karbohidrat" : resepFilterKategori);
    setModalResepKategoriList([kat]);
    setModalResepNama("");
    setModalResepTargetPorsi("umum");
    setModalResepSasaranIds(
      resepFilterPmId !== "semua" && resepFilterPmId !== "__khusus__"
        ? [resepFilterPmId]
        : activeSasaranIds
    );
    setModalResepCatatan("");
    const firstTkpi = tkpiList[0];
    setModalResepItems([
      {
        id: createId("sr_it"),
        tkpiId: firstTkpi?.id || "",
        namaBahan: firstTkpi?.nama || "",
        beratBB: 50,
        urt: "1 porsi",
        hargaSatuan: 0,
        bdd: firstTkpi?.bdd ?? 100,
        formula: "kg",
      },
    ]);
    setShowCreateResepModal(true);
  };

  const handleSaveModalStandarResep = () => {
    if (!onStandarResepChange) return;
    if (modalResepKategoriList.length === 0) {
      showNotice("Pilih minimal 1 kategori komponen untuk standar resep.", "warn");
      return;
    }
    const validItems = modalResepItems.filter((it) => it.tkpiId);
    if (validItems.length === 0) {
      showNotice("Pilih minimal 1 bahan TKPI pada standar resep.", "warn");
      return;
    }
    const cleanCats: StandarResepKategori[] = Array.from(
      new Set<StandarResepKategori>(modalResepKategoriList)
    );
    const primaryKat = cleanCats[0];
    const primaryMeta = getStandarResepCategoryMeta(primaryKat);
    const catLabelsText = cleanCats
      .map((k) => getStandarResepCategoryMeta(k).label)
      .join(", ");
    const cleanName = modalResepNama.trim() || `Standar ${primaryMeta.shortLabel}`;
    const normalizedItems: StandarResepItem[] = validItems.map((it) => {
      const tkpi = tkpiMap.get(it.tkpiId);
      return {
        ...it,
        namaBahan: tkpi?.nama || it.namaBahan || it.tkpiId,
        beratBB: Number(it.beratBB) || 0,
        urt: it.urt || "1 porsi",
        hargaSatuan: Number(it.hargaSatuan) || 0,
        bdd: it.bdd ?? tkpi?.bdd ?? 100,
        formula: it.formula || "kg",
      };
    });
    const nowIso = new Date().toISOString();
    const created: StandarResep = {
      id: createId("sr"),
      kategori: primaryKat,
      kategoriList: cleanCats,
      namaResep: cleanName,
      targetPorsi: modalResepTargetPorsi,
      sasaranIds:
        modalResepSasaranIds.length > 0 ? [...modalResepSasaranIds] : undefined,
      items: normalizedItems,
      nutritionSummary: computeResepNutritionSummary(normalizedItems, tkpiMap),
      catatan: modalResepCatatan.trim() || undefined,
      savedAtIso: nowIso,
      updatedAtIso: nowIso,
    };
    onStandarResepChange([created, ...standarResepList]);
    setShowCreateResepModal(false);
    if (
      resepFilterKategori !== "semua" &&
      !cleanCats.includes(resepFilterKategori)
    ) {
      setResepFilterKategori(cleanCats.length === 1 ? cleanCats[0] : "semua");
    }
    showNotice(NOTIF_MESSAGES.OPERATIONAL_SUCCESS, "success");
  };

  const handleAppendResepToEditor = (resep: StandarResep) => {
    const newRows: CekGiziInput[] = (resep.items || []).map((it) => ({
      id: createId("cek"),
      namaMenu: activeMenuName.trim() || resep.namaResep,
      tkpiId: it.tkpiId,
      berat: Number(it.beratBB) || 0,
      urt: it.urt || "1 porsi",
      hargaSatuan: Number(it.hargaSatuan) || 0,
      bdd: it.bdd,
    }));
    setItems((prev) => [...prev, ...newRows]);
    showNotice(
      `Komponen "${resep.namaResep}" (${newRows.length} bahan) ditambahkan ke editor Sandbox.`,
      "info"
    );
  };

  const handleLoadResepForEdit = (resep: StandarResep) => {
    const nextRows: CekGiziInput[] = (resep.items || []).map((it) => ({
      id: createId("cek"),
      namaMenu: resep.namaResep,
      tkpiId: it.tkpiId,
      berat: Number(it.beratBB) || 0,
      urt: it.urt || "1 porsi",
      hargaSatuan: Number(it.hargaSatuan) || 0,
      bdd: it.bdd,
    }));
    setItems(nextRows);
    setActiveMenuName(resep.namaResep);
    setActiveSourceLabel(
      `Standar Resep · ${formatStandarResepCategoryLabels(resep)}`
    );
    setActiveSasaranIds(resep.sasaranIds || []);
    setLoadedResepId(resep.id);
    setLoadedCollectionId(null);
    setSelectedMasterKey("");
    setShowSaveBar(false);
    setResepNameDraft(resep.namaResep);
    setResepKategoriListDraft(getStandarResepCategories(resep));
    setResepTargetPorsiDraft(resep.targetPorsi || "umum");
    setResepSasaranIdsDraft(resep.sasaranIds || []);
    setResepNoteDraft(resep.catatan || "");
    setShowSaveResepBar(true);
    showNotice(
      `Standar resep "${resep.namaResep}" dimuat ke editor untuk diperbarui.`,
      "info"
    );
  };

  const handleDuplicateResep = (resep: StandarResep) => {
    if (!onStandarResepChange) return;
    const nowIso = new Date().toISOString();
    const copy: StandarResep = {
      ...resep,
      id: createId("sr"),
      namaResep: `${resep.namaResep} (Salinan)`,
      items: (resep.items || []).map((it) => ({ ...it, id: createId("sr_it") })),
      savedAtIso: nowIso,
      updatedAtIso: nowIso,
    };
    onStandarResepChange([copy, ...standarResepList]);
    showNotice(`Salinan "${copy.namaResep}" berhasil dibuat.`, "success");
  };

  const handleDeleteResep = (id: string) => {
    if (!onStandarResepChange) return;
    const target = standarResepList.find((r) => r.id === id);
    onStandarResepChange(standarResepList.filter((r) => r.id !== id));
    if (loadedResepId === id) setLoadedResepId(null);
    setConfirmDeleteResepId(null);
    showNotice(`Standar resep "${target?.namaResep || ""}" dihapus.`, "info");
  };

  const openApplyModalForResep = (resep: StandarResep) => {
    if (!resep.items || resep.items.length === 0) {
      showNotice("Standar resep ini belum memiliki bahan.", "warn");
      return;
    }
    const defaultPorsi: "besar" | "kecil" | "both" =
      resep.targetPorsi === "besar"
        ? "besar"
        : resep.targetPorsi === "kecil"
          ? "kecil"
          : "both";
    setApplyHariKe(activeDefaultHariKe || 1);
    setApplyJenisMenu(activeJenisMenu || "Basah");
    setApplyTargetPorsi(defaultPorsi);
    setApplyMode("append");
    setApplyUpdateMenuName(false);
    setApplyTarget({
      namaMenu: resep.namaResep,
      sourceLabel: `Standar Resep · ${formatStandarResepCategoryLabels(resep)}`,
      defaultJenisMenu: activeJenisMenu || "Basah",
      defaultHariKe: activeDefaultHariKe || 1,
      items: resep.items,
    });
  };

  const getFulfillmentStatus = (percent: number | null) => {
    if (percent === null || percent === 0)
      return {
        label: "",
        textClass: "text-slate-400 bg-transparent",
        barClass: "bg-slate-200",
      };
    if (percent < 90)
      return {
        label: "KURANG (<90%)",
        textClass: "text-amber-700 bg-amber-50 border border-amber-200",
        barClass: "bg-amber-500",
      };
    if (percent <= 110)
      return {
        label: "SESUAI (90-110%)",
        textClass: "text-emerald-700 bg-emerald-50 border border-emerald-200",
        barClass: "bg-emerald-500",
      };
    return {
      label: "LEBIH (>110%)",
      textClass: "text-rose-700 bg-rose-50 border border-rose-200",
      barClass: "bg-rose-500",
    };
  };

  // Auto-derive Food Cost category blocks for the selected planning date/day
  const selectedSyncDateIso = plannedDates[Math.max(0, selectedSyncHariKe - 1)] || "";
  const selectedSyncDateLabel = selectedSyncDateIso
    ? `Hari ${selectedSyncHariKe} — ${formatIndonesianDate(selectedSyncDateIso)}`
    : `Hari ${selectedSyncHariKe}`;

  const syncedFoodCostBlocks = useMemo(() => {
    const matchingDays = foodCostDays.filter((d) => {
      if (selectedSyncDateIso && d.tanggal && d.tanggal.slice(0, 10) === selectedSyncDateIso.slice(0, 10)) {
        return true;
      }
      return Number(d.hariKe) === selectedSyncHariKe;
    });

    interface SyncBlock {
      blockKey: string;
      categoryTitle: string;
      menuName: string;
      jenisMenu: FoodCostDay["jenisMenu"];
      sasaranIds: string[];
      baseAkgType: string;
      effectiveAkgType: string;
      rujukanLabel: string;
      customAkgValues?: Record<string, number>;
      items: Array<{
        id: string;
        tkpiId: string;
        namaBahan: string;
        beratBB: number;
        urt: string;
        hargaSatuan: number;
        bdd?: number;
        formula?: BahanMakananInput["formula"];
        nutrientValues: number[];
      }>;
      totalBeratBB: number;
      totals: Record<string, number>;
      nutrients: Array<{
        key: string;
        label: string;
        unit: string;
        color: string;
        actual: number;
        target: number | null;
        targetDisplay: string;
        percent: number | null;
        statusLabel: string;
        tone: "none" | "kurang" | "sesuai" | "lebih";
      }>;
    }

    const computeBlock = (params: {
      blockKey: string;
      categoryTitle: string;
      menuName: string;
      jenisMenu: FoodCostDay["jenisMenu"];
      sasaranIds: string[];
      baseAkgType: string;
      customAkgValues?: Record<string, number>;
      rawItems: Array<{
        id: string;
        tkpiId: string;
        nama?: string;
        beratBB: number;
        urt?: string;
        hargaSatuan?: number;
        bdd?: number;
        formula?: BahanMakananInput["formula"];
      }>;
    }): SyncBlock => {
      const effectiveAkgType = syncRujukanOverrides[params.blockKey] || params.baseAkgType;
      const isOverridden = Boolean(syncRujukanOverrides[params.blockKey]);
      const config = effectiveAkgType && effectiveAkgType !== "custom"
        ? resolveAkgConfig(effectiveAkgType)
        : undefined;
      const rujukanLabel =
        effectiveAkgType === "custom"
          ? "Target Kustom"
          : config?.label || effectiveAkgType;

      const customOverrides = isOverridden ? undefined : params.customAkgValues;
      const targetMap = buildAkgTargetsFromRujukan(effectiveAkgType, customOverrides);

      const totalsObj: Record<string, number> = {};
      NUTRIENTS_LIST.forEach((n) => {
        totalsObj[n.key] = 0;
      });
      let totalBB = 0;

      const normItems = (params.rawItems || []).map((row, idx) => {
        const tkpi = tkpiMap.get(row.tkpiId);
        const bb = Number(row.beratBB) || 0;
        totalBB += bb;
        const factor = bb / 100;
        const nutrientValues = NUTRIENTS_LIST.map((n) => {
          const val = tkpi
            ? (Number((tkpi as unknown as Record<string, unknown>)[n.key]) || 0) * factor
            : 0;
          totalsObj[n.key] += val;
          return val;
        });
        return {
          id: row.id || `${params.blockKey}_${idx}`,
          tkpiId: row.tkpiId,
          namaBahan: row.nama || tkpi?.nama || row.tkpiId || "-",
          beratBB: bb,
          urt: row.urt || "1 porsi",
          hargaSatuan: Number(row.hargaSatuan) || 0,
          bdd: row.bdd ?? tkpi?.bdd,
          formula: row.formula,
          nutrientValues,
        };
      });

      const nutrientRows = NUTRIENTS_LIST.map((n) => {
        const actual = totalsObj[n.key] || 0;
        const target = targetMap[n.key] ?? null;
        const hasCustomVal = Boolean(
          customOverrides && typeof customOverrides[n.key] === "number" && customOverrides[n.key] > 0
        );
        const rangeMin =
          !hasCustomVal && config
            ? n.key === "energi"
              ? config.energiMin
              : n.key === "protein"
                ? config.proteinMin
                : n.key === "lemak"
                  ? config.lemakMin
                  : n.key === "kh"
                    ? config.khMin
                    : undefined
            : undefined;
        const rangeMax =
          !hasCustomVal && config
            ? n.key === "energi"
              ? config.energiMax
              : n.key === "protein"
                ? config.proteinMax
                : n.key === "lemak"
                  ? config.lemakMax
                  : n.key === "kh"
                    ? config.khMax
                    : undefined
            : undefined;

        const targetDisplay = buildAkgRangeDisplay(
          effectiveAkgType,
          n.key,
          target,
          hasCustomVal
        );
        const evalRes = getAkgPercentAndStatus(actual, target, rangeMin, rangeMax);
        return {
          key: n.key,
          label: n.label,
          unit: n.unit,
          color: n.color,
          actual,
          target,
          targetDisplay,
          percent: evalRes.percent,
          statusLabel: evalRes.statusLabel,
          tone: evalRes.tone,
        };
      });

      return {
        blockKey: params.blockKey,
        categoryTitle: params.categoryTitle,
        menuName: params.menuName,
        jenisMenu: params.jenisMenu,
        sasaranIds: params.sasaranIds,
        baseAkgType: params.baseAkgType,
        effectiveAkgType,
        rujukanLabel,
        customAkgValues: params.customAkgValues,
        items: normItems,
        totalBeratBB: totalBB,
        totals: totalsObj,
        nutrients: nutrientRows,
      };
    };

    const blocks: SyncBlock[] = [];
    matchingDays.forEach((d, dIdx) => {
      const catEntries = Array.isArray(d.categoryEntries) ? d.categoryEntries : [];
      const hasCatEntries = catEntries.length > 0;
      if (hasCatEntries) {
        catEntries.forEach((ce, ceIdx) => {
          const title = (ce.title || "").trim() || `Kategori ${ceIdx + 1}`;
          const menuName = (ce.customMenuName || d.namaMenu || "").trim();
          const baseAkg = ce.akgType || getDefaultAkgTypeForSasaran(ce.sasaranIds || [], ce.porsi || "besar");
          blocks.push(
            computeBlock({
              blockKey: `${d.jenisMenu}_${d.hariKe}_${dIdx}_cat_${ce.id || ceIdx}`,
              categoryTitle: title,
              menuName,
              jenisMenu: d.jenisMenu,
              sasaranIds: ce.sasaranIds || d.sasaranIds || [],
              baseAkgType: baseAkg,
              customAkgValues: ce.customAkgValues,
              rawItems: ce.bahanList || [],
            })
          );
        });
      } else {
        const besarList = d.porsiBesarBahan || [];
        const kecilList = d.porsiKecilBahan || [];
        const menuName = (d.namaMenu || "").trim();
        const catTitleBase =
          (d.sasaranIds || []).length > 0
            ? d.sasaranIds!.map((id) => formatPmLabel(id)).join(", ")
            : menuName || `Menu Hari ${selectedSyncHariKe}`;
        if (besarList.length > 0 || (kecilList.length === 0 && menuName)) {
          blocks.push(
            computeBlock({
              blockKey: `${d.jenisMenu}_${d.hariKe}_${dIdx}_besar`,
              categoryTitle: besarList.length > 0 && kecilList.length > 0 ? "Porsi Besar" : catTitleBase,
              menuName,
              jenisMenu: d.jenisMenu,
              sasaranIds: d.sasaranIds || [],
              baseAkgType: getDefaultAkgTypeForSasaran(d.sasaranIds || [], "besar"),
              rawItems: besarList,
            })
          );
        }
        if (kecilList.length > 0) {
          blocks.push(
            computeBlock({
              blockKey: `${d.jenisMenu}_${d.hariKe}_${dIdx}_kecil`,
              categoryTitle: "Porsi Kecil",
              menuName,
              jenisMenu: d.jenisMenu,
              sasaranIds: d.sasaranIds || [],
              baseAkgType: getDefaultAkgTypeForSasaran(d.sasaranIds || [], "kecil"),
              rawItems: kecilList,
            })
          );
        }
      }
    });

    return blocks;
  }, [foodCostDays, selectedSyncHariKe, selectedSyncDateIso, syncRujukanOverrides, tkpiMap, formatPmLabel]);

  const handleLoadSyncBlockToEditor = (block: (typeof syncedFoodCostBlocks)[number]) => {
    const nextRows: CekGiziInput[] = block.items
      .filter((it) => it.tkpiId)
      .map((it) => ({
        id: createId("cek"),
        namaMenu: block.menuName || block.categoryTitle,
        tkpiId: it.tkpiId,
        berat: it.beratBB,
        urt: it.urt || "1 porsi",
        hargaSatuan: it.hargaSatuan || 0,
        bdd: it.bdd,
      }));
    setItems(nextRows);
    setActiveMenuName(block.menuName || block.categoryTitle);
    setActiveSourceLabel(`Food Cost · ${selectedSyncDateLabel} · ${block.categoryTitle}`);
    setActiveJenisMenu(block.jenisMenu);
    setActiveDefaultHariKe(selectedSyncHariKe);
    setActiveSasaranIds(block.sasaranIds || []);
    setLoadedCollectionId(null);
    setLoadedResepId(null);
    if (block.effectiveAkgType && block.effectiveAkgType !== "custom") {
      setRujukanAkgType(block.effectiveAkgType);
      setAkgTargets(buildAkgTargetsFromRujukan(block.effectiveAkgType, block.customAkgValues));
    }
    showNotice(
      `Kategori "${block.categoryTitle}" (${nextRows.length} bahan beserta BB) dimuat ke editor Sandbox.`,
      "info"
    );
  };

  const handleExportSyncWord = async (
    pSize: WordPaperSize,
    orient: WordOrientation
  ) => {
    setPaperSize?.(pSize);
    const sections = syncedFoodCostBlocks.map((block) => ({
      categoryTitle: block.categoryTitle,
      menuName: block.menuName || "-",
      rujukanLabel: block.rujukanLabel,
      items: block.items.map((it) => ({
        namaMenu: block.menuName || block.categoryTitle || "-",
        namaBahan: it.namaBahan || "-",
        berat: it.beratBB,
        urt: it.urt || "-",
        nutrientValues: it.nutrientValues,
      })),
      nutrients: block.nutrients.map((n) => {
        const meta = NUTRIENTS_LIST.find((m) => m.key === n.key);
        return {
          label: n.label,
          shortLabel: meta?.shortLabel || n.label,
          unit: n.unit,
          actual: n.actual,
          target: n.target,
          targetDisplay: n.targetDisplay || undefined,
          percent: n.percent,
          statusLabel: n.statusLabel,
        };
      }),
    }));
    const safeDateTag = (selectedSyncDateIso || `Hari_${selectedSyncHariKe}`).replace(/[^0-9A-Za-z_-]/g, "_");
    return await generateSandboxGiziDocxBlob({
      items: sections[0]?.items || [],
      rujukanLabel: sections[0]?.rujukanLabel || "Per Kategori Food Cost",
      nutrients: sections[0]?.nutrients || [],
      tanggalLabel: selectedSyncDateLabel,
      documentHeading: "ANALISIS NILAI GIZI PER KATEGORI FOOD COST",
      filenameRawOverride: `Nilai_Gizi_FoodCost_${safeDateTag}`,
      sections,
      profile,
      kopLines: [kopLine1, kopLine2, kopLine3, kopLine4],
      leftLogo,
      rightLogo,
      kopConfig,
      paperSize: pSize,
      orientation: orient,
    });
  };

  const handleExportWord = async (
    pSize: WordPaperSize,
    orient: WordOrientation
  ) => {
    setPaperSize?.(pSize);
    const rujukanConfig = rujukanAkgType !== "custom" ? resolveAkgConfig(rujukanAkgType) : undefined;
    const rujukanLabel =
      rujukanAkgType === "custom"
        ? "Target Kustom"
        : rujukanConfig?.label || rujukanAkgType;

    return await generateSandboxGiziDocxBlob({
      items: items.map((it) => {
        const tkpi = tkpiMap.get(it.tkpiId);
        const bb = Number(it.berat) || 0;
        const factor = bb / 100;
        return {
          namaMenu: it.namaMenu || activeMenuName || "-",
          namaBahan: tkpi?.nama || it.tkpiId || "-",
          berat: bb,
          urt: it.urt || "-",
          nutrientValues: NUTRIENTS_LIST.map((n) =>
            tkpi ? (Number((tkpi as unknown as Record<string, unknown>)[n.key]) || 0) * factor : 0
          ),
        };
      }),
      rujukanLabel,
      tanggalLabel: selectedSyncDateLabel,
      nutrients: NUTRIENTS_LIST.map((n) => {
        const actual = totals[n.key] || 0;
        const target = akgTargets[n.key] ?? null;
        const hasTarget = typeof target === "number" && target > 0;
        const rangeMin =
          rujukanConfig
            ? n.key === "energi"
              ? rujukanConfig.energiMin
              : n.key === "protein"
                ? rujukanConfig.proteinMin
                : n.key === "lemak"
                  ? rujukanConfig.lemakMin
                  : n.key === "kh"
                    ? rujukanConfig.khMin
                    : undefined
            : undefined;
        const rangeMax =
          rujukanConfig
            ? n.key === "energi"
              ? rujukanConfig.energiMax
              : n.key === "protein"
                ? rujukanConfig.proteinMax
                : n.key === "lemak"
                  ? rujukanConfig.lemakMax
                  : n.key === "kh"
                    ? rujukanConfig.khMax
                    : undefined
            : undefined;
        const evalRes = getAkgPercentAndStatus(actual, target, rangeMin, rangeMax);
        const targetDisplay = buildAkgRangeDisplay(
          rujukanAkgType,
          n.key,
          target,
          rujukanAkgType === "custom"
        );
        return {
          label: n.label,
          shortLabel: n.shortLabel,
          unit: n.unit,
          actual,
          target: hasTarget ? target : null,
          targetDisplay: hasTarget ? targetDisplay : undefined,
          percent: evalRes.percent,
          statusLabel: evalRes.statusLabel,
        };
      }),
      profile,
      kopLines: [kopLine1, kopLine2, kopLine3, kopLine4],
      leftLogo,
      rightLogo,
      kopConfig,
      paperSize: pSize,
      orientation: orient,
    });
  };

  const quickMacros = [
    { key: "energi", label: "Energi", unit: "kkal", digits: 0 },
    { key: "protein", label: "Protein", unit: "g", digits: 1 },
    { key: "lemak", label: "Lemak", unit: "g", digits: 1 },
    { key: "kh", label: "Karbohidrat", unit: "g", digits: 1 },
    { key: "serat", label: "Serat", unit: "g", digits: 1 },
  ];

  return (
    <div id="cek-gizi-container" className="space-y-5">
      <SaveLockStatusBar
        saveSync={saveSync}
        variant="banner"
        className="no-print"
      />

      {/* Inline Feedback Notice */}
      {notice && (
        <div
          className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-3 rounded-xl border text-xs ${
            notice.tone === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : notice.tone === "warn"
                ? "bg-amber-50 border-amber-200 text-amber-800"
                : "bg-indigo-50 border-indigo-200 text-indigo-800"
          }`}
        >
          <div className="flex items-center gap-2 font-medium">
            <Check className="w-4 h-4 shrink-0" />
            <span>{notice.message}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {notice.showGoToFoodCost && onNavigateToFoodCost && (
              <button
                type="button"
                onClick={onNavigateToFoodCost}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                Buka Nilai Gizi & Food Cost
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="p-1 rounded hover:bg-black/5 cursor-pointer"
              aria-label="Tutup pesan"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* KONFIGURASI KOP SURAT LENGKAP (SAMA SEPERTI PANEL LAINNYA) */}
      <div className="no-print">
        <KopSuratConfigSection
          kopLine1={kopLine1}
          setKopLine1={setKopLine1}
          kopLine2={kopLine2}
          setKopLine2={setKopLine2}
          kopLine3={kopLine3}
          setKopLine3={setKopLine3}
          kopLine4={kopLine4}
          setKopLine4={setKopLine4}
          leftLogo={leftLogo}
          setLeftLogo={setLeftLogo}
          rightLogo={rightLogo}
          setRightLogo={setRightLogo}
          leftLogoCrop={leftLogoCrop}
          setLeftLogoCrop={setLeftLogoCrop}
          rightLogoCrop={rightLogoCrop}
          setRightLogoCrop={setRightLogoCrop}
          paperSize={paperSize}
          setPaperSize={setPaperSize}
          printTargetId="sandbox-gizi-tkpi-report"
          filename={`Nilai_Gizi_FoodCost_${selectedSyncDateIso || `Hari_${selectedSyncHariKe}`}`}
          title="Konfigurasi Kop Surat & Cetak Sandbox Gizi"
          subtitle="Atur 4 baris teks kop, logo kiri & kanan, pemotongan (crop) presisi, serta ukuran kertas A4 atau F4 untuk laporan nilai gizi."
          isAdmin={isAdmin}
        />
      </div>

      {/* AUTO-SYNC PERENCANAAN FOOD COST PER TANGGAL & KATEGORI (FORMAT TABEL TKPI) */}
      <div
        id="sandbox-gizi-tkpi-report"
        className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm space-y-4"
      >
        <KopSuratRenderHeader
          kopLine1={kopLine1 || "BADAN GIZI NASIONAL"}
          kopLine2={kopLine2 || "SATUAN PELAYANAN PEMENUHAN GIZI"}
          kopLine3={kopLine3 || profile?.namaLembaga || "SPPG"}
          kopLine4={kopLine4 || (profile?.alamat ? `Alamat : ${profile.alamat}` : "")}
          leftLogo={leftLogo}
          rightLogo={rightLogo}
          leftLogoCrop={leftLogoCrop}
          rightLogoCrop={rightLogoCrop}
          kopConfig={kopConfig}
          docKey="cekgizi"
        />
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="space-y-0.5">
            <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Calendar className="w-5 h-5 text-emerald-600 shrink-0" />
              Nilai Gizi Otomatis dari Perencanaan Food Cost (Sesuai Tanggal)
            </h3>
            <p className="text-xs text-slate-500">
              Otomatis menampilkan nama menu, uraian bahan, BB (gram), dan 19 nilai gizi untuk setiap kategori yang dibuat di panel Food Cost. Nilai tanpa rujukan AKG otomatis dikosongkan.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 bg-slate-50 border border-slate-200 rounded-lg p-1">
              <button
                type="button"
                onClick={() => setSelectedSyncHariKe((h) => Math.max(1, h - 1))}
                disabled={selectedSyncHariKe <= 1}
                className="p-1 rounded hover:bg-white disabled:opacity-35 text-slate-600 cursor-pointer"
                title="Tanggal sebelumnya"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <select
                value={selectedSyncHariKe}
                onChange={(e) => setSelectedSyncHariKe(Number(e.target.value) || 1)}
                className="bg-transparent text-xs font-semibold text-slate-800 px-1.5 py-0.5 focus:outline-none cursor-pointer"
              >
                {dayPickerOptions.map((opt) => (
                  <option key={opt.hariKe} value={opt.hariKe}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() =>
                  setSelectedSyncHariKe((h) =>
                    Math.min(dayPickerOptions.length || 10, h + 1)
                  )
                }
                disabled={selectedSyncHariKe >= (dayPickerOptions.length || 10)}
                className="p-1 rounded hover:bg-white disabled:opacity-35 text-slate-600 cursor-pointer"
                title="Tanggal berikutnya"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {syncedFoodCostBlocks.length > 0 && (
              <WordDownloadControl
                paperSize={paperSize}
                onPaperSizeChange={setPaperSize}
                defaultOrientation="landscape"
                previewTitle={`Nilai Gizi Food Cost (${selectedSyncDateLabel})`}
                onDownload={handleExportSyncWord}
                compact
              />
            )}

            <button
              type="button"
              onClick={() => setShowSyncDetails((v) => !v)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
            >
              {showSyncDetails ? (
                <>
                  Sembunyikan
                  <ChevronUp className="w-3.5 h-3.5" />
                </>
              ) : (
                <>
                  Tampilkan ({syncedFoodCostBlocks.length})
                  <ChevronDown className="w-3.5 h-3.5" />
                </>
              )}
            </button>
          </div>
        </div>

        {showSyncDetails && (
          syncedFoodCostBlocks.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-6 text-center space-y-2">
              <p className="text-xs font-medium text-slate-600">
                Belum ada perencanaan menu Food Cost untuk <strong>{selectedSyncDateLabel}</strong>.
              </p>
              <p className="text-[11px] text-slate-400">
                Kirim menu dari Master Menu ke Food Cost atau tambahkan bahan di panel Food Cost agar otomatis muncul di sini lengkap dengan kategori dan rujukan AKG.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {syncedFoodCostBlocks.map((block, bIdx) => (
                <div
                  key={block.blockKey}
                  className="rounded-xl border border-slate-200 overflow-hidden bg-white"
                >
                  <div className="px-4 py-3 bg-slate-50/90 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-2">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold uppercase tracking-wide">
                          <Layers className="w-3 h-3" />
                          {bIdx + 1}. {block.categoryTitle}
                        </span>
                        <span className="text-sm font-bold text-slate-900 truncate">
                          {block.menuName || "-"}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        {block.items.length} bahan · Total BB{" "}
                        <strong className="text-slate-700">
                          {block.totalBeratBB.toFixed(1)} g
                        </strong>{" "}
                        · Energi{" "}
                        <strong className="text-emerald-700">
                          {(block.totals.energi || 0).toFixed(1)} kkal
                        </strong>
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <select
                        value={block.effectiveAkgType}
                        onChange={(e) =>
                          setSyncRujukanOverrides((prev) => ({
                            ...prev,
                            [block.blockKey]: e.target.value,
                          }))
                        }
                        className="bg-white border border-slate-200 rounded-lg text-[11px] px-2.5 py-1.5 text-slate-700 font-semibold focus:outline-none focus:ring-1 focus:ring-emerald-500"
                        title="Pilih rujukan AKG untuk kategori ini"
                      >
                        {Object.entries(TARGET_AKG_LIMITS).map(([key, val]) => (
                          <option key={key} value={key}>
                            {val.label}
                          </option>
                        ))}
                        <option value="custom">Kustom</option>
                      </select>
                    </div>
                  </div>

                  <div className="p-3 overflow-x-auto">
                    <table className="w-full text-[10px] border-collapse border border-slate-300">
                      <thead>
                        <tr className="bg-slate-100 text-slate-700 font-bold">
                          <th rowSpan={2} className="py-1.5 px-1.5 border border-slate-300 text-center w-8">
                            No
                          </th>
                          <th rowSpan={2} className="py-1.5 px-2 border border-slate-300 text-left min-w-[180px]">
                            Nama Bahan Makanan (TKPI)
                          </th>
                          <th rowSpan={2} className="py-1.5 px-1.5 border border-slate-300 text-right w-14">
                            BB (g)
                          </th>
                          <th rowSpan={2} className="py-1.5 px-1.5 border border-slate-300 text-center w-16">
                            URT
                          </th>
                          <th colSpan={NUTRIENTS_LIST.length} className="py-1 px-2 border border-slate-300 text-center bg-emerald-50 text-emerald-900">
                            Kandungan Zat Gizi (Sesuai BB &amp; Database TKPI) — Rujukan: {block.rujukanLabel}
                          </th>
                        </tr>
                        <tr className="bg-slate-50 text-slate-600 font-semibold">
                          {NUTRIENTS_LIST.map((n) => (
                            <th
                              key={`hdr-${block.blockKey}-${n.key}`}
                              className="py-1 px-1.5 border border-slate-300 text-right whitespace-nowrap"
                              title={`${n.label} (${n.unit})`}
                            >
                              <div>{n.shortLabel}</div>
                              <div className="text-[9px] font-normal text-slate-400">({n.unit})</div>
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {block.items.length === 0 ? (
                          <tr>
                            <td
                              colSpan={4 + NUTRIENTS_LIST.length}
                              className="py-4 px-3 text-center text-slate-400 italic border border-slate-200"
                            >
                              Belum ada uraian bahan di kategori ini.
                            </td>
                          </tr>
                        ) : (
                          block.items.map((it, idx) => (
                            <tr key={it.id} className="hover:bg-slate-50/80">
                              <td className="py-1.5 px-1.5 border border-slate-200 text-center text-slate-500 tabular-nums">
                                {idx + 1}
                              </td>
                              <td className="py-1.5 px-2 border border-slate-200 font-medium text-slate-800 whitespace-nowrap">
                                {it.namaBahan}
                              </td>
                              <td className="py-1.5 px-1.5 border border-slate-200 text-right font-semibold text-slate-800 tabular-nums">
                                {it.beratBB}
                              </td>
                              <td className="py-1.5 px-1.5 border border-slate-200 text-center text-slate-500 whitespace-nowrap">
                                {it.urt || "-"}
                              </td>
                              {NUTRIENTS_LIST.map((n, nIdx) => {
                                const val = Number(it.nutrientValues[nIdx] || 0);
                                return (
                                  <td
                                    key={`${it.id}-${n.key}`}
                                    className="py-1.5 px-1.5 border border-slate-200 text-right text-slate-700 tabular-nums"
                                  >
                                    {n.unit === "kkal" || n.unit === "mcg"
                                      ? val.toFixed(0)
                                      : val.toFixed(1)}
                                  </td>
                                );
                              })}
                            </tr>
                          ))
                        )}
                      </tbody>
                      <tfoot className="tabular-nums text-[10px]">
                        <tr className="bg-emerald-50/80 font-bold text-emerald-950">
                          <td colSpan={2} className="py-1.5 px-2 border border-slate-300 text-right">
                            Total / Realisasi
                          </td>
                          <td className="py-1.5 px-1.5 border border-slate-300 text-right">
                            {block.totalBeratBB.toFixed(1)}
                          </td>
                          <td className="py-1.5 px-1.5 border border-slate-300 text-center text-slate-500">
                            g
                          </td>
                          {block.nutrients.map((n) => (
                            <td key={`tot-${block.blockKey}-${n.key}`} className="py-1.5 px-1.5 border border-slate-300 text-right">
                              {n.unit === "kkal" || n.unit === "mcg"
                                ? n.actual.toFixed(0)
                                : n.actual.toFixed(1)}
                            </td>
                          ))}
                        </tr>
                        <tr className="bg-slate-50 text-slate-700 font-semibold">
                          <td colSpan={4} className="py-1 px-2 border border-slate-300 text-right">
                            Rujukan AKG ({block.rujukanLabel})
                          </td>
                          {block.nutrients.map((n) => (
                            <td key={`ref-${block.blockKey}-${n.key}`} className="py-1 px-1.5 border border-slate-300 text-right whitespace-nowrap">
                              {n.targetDisplay || ""}
                            </td>
                          ))}
                        </tr>
                        <tr className="bg-white text-slate-700 font-semibold">
                          <td colSpan={4} className="py-1 px-2 border border-slate-300 text-right">
                            % Capaian
                          </td>
                          {block.nutrients.map((n) => (
                            <td key={`pct-${block.blockKey}-${n.key}`} className="py-1 px-1.5 border border-slate-300 text-right">
                              {n.percent !== null ? `${n.percent.toFixed(0)}%` : ""}
                            </td>
                          ))}
                        </tr>
                        <tr className="bg-slate-100/80 font-bold">
                          <td colSpan={4} className="py-1 px-2 border border-slate-300 text-right text-slate-700">
                            Status
                          </td>
                          {block.nutrients.map((n) => {
                            const shortSt = n.statusLabel
                              ? n.statusLabel.replace(/\s*\([^)]*\)/g, "")
                              : "";
                            const stCls =
                              n.tone === "sesuai"
                                ? "bg-emerald-50 text-emerald-700"
                                : n.tone === "kurang"
                                  ? "bg-amber-50 text-amber-700"
                                  : n.tone === "lebih"
                                    ? "bg-rose-50 text-rose-700"
                                    : "";
                            return (
                              <td
                                key={`st-${block.blockKey}-${n.key}`}
                                className={`py-1 px-1 border border-slate-300 text-center text-[9px] whitespace-nowrap ${stCls}`}
                              >
                                {shortSt}
                              </td>
                            );
                          })}
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          )
        )}
      </div>

      {/* STANDAR RESEP BANK (RUJUKAN KOMPONEN MENU & FOOD COST) */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h4 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <BookMarked className="w-4 h-4 text-emerald-600 shrink-0" />
              Bank Standar Resep (Rujukan Komponen Menu & Food Cost)
              <span className="text-[11px] font-semibold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md tabular-nums">
                {standarResepList.length}
              </span>
            </h4>
            <p className="text-xs text-slate-500 mt-0.5">
              Simpan standar takaran per komponen (Karbohidrat, Protein Hewani, Protein Nabati, Sayur, Buah, Susu) agar mudah dirujuk di setiap menu Nilai Gizi & Food Cost.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activePmCategories.length > 0 && (
              <select
                value={resepFilterPmId}
                onChange={(e) => setResepFilterPmId(e.target.value)}
                className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-700 font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                title="Filter berdasarkan kategori PM"
              >
                <option value="semua">Semua Kategori PM</option>
                {activePmCategories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.label}
                  </option>
                ))}
              </select>
            )}
            <div className="relative w-full sm:w-52">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={resepSearch}
                onChange={(e) => setResepSearch(e.target.value)}
                placeholder="Cari resep atau bahan..."
                className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
              />
            </div>
            {onStandarResepChange && (
              <button
                type="button"
                onClick={() => openCreateResepModal()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold transition whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Buat Standar Resep
              </button>
            )}
          </div>
        </div>

        {/* Underline Category Filter Tabs */}
        <div className="flex items-center gap-4 overflow-x-auto border-b border-slate-200/80">
          <button
            type="button"
            onClick={() => setResepFilterKategori("semua")}
            className={`pb-2.5 text-xs font-semibold border-b-2 transition whitespace-nowrap shrink-0 cursor-pointer ${
              resepFilterKategori === "semua"
                ? "border-slate-900 text-slate-900"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            Semua{" "}
            <span className="ml-1 text-[10px] text-slate-400 tabular-nums">
              {resepCountsByKategori.semua || 0}
            </span>
          </button>
          {STANDAR_RESEP_CATEGORIES.map((cat) => {
            const active = resepFilterKategori === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setResepFilterKategori(cat.id)}
                className={`pb-2.5 text-xs font-semibold border-b-2 transition whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer ${
                  active
                    ? "border-emerald-600 text-emerald-700"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                <span className={`w-2 h-2 rounded-full shrink-0 ${cat.dotClass}`} />
                {cat.shortLabel}
                <span className="text-[10px] text-slate-400 tabular-nums">
                  {resepCountsByKategori[cat.id] || 0}
                </span>
              </button>
            );
          })}
        </div>

        {filteredStandarResep.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl bg-slate-50/40">
            {standarResepList.length === 0
              ? "Belum ada standar resep tersimpan. Klik Buat Standar Resep untuk menambahkan komponen Karbohidrat, Protein Hewani, Protein Nabati, Sayur, Buah, atau Susu."
              : "Belum ada standar resep pada kategori atau pencarian ini."}
          </div>
        ) : (
          <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-xl overflow-hidden">
            {filteredStandarResep.map((resep) => {
              const resepCats = getStandarResepCategories(resep);
              const sum = resep.nutritionSummary;
              const isLoaded = loadedResepId === resep.id;
              const previewItems = (resep.items || []).slice(0, 6);
              const extraCount = Math.max(
                0,
                (resep.items || []).length - previewItems.length
              );
              const porsiBadge =
                resep.targetPorsi === "besar"
                  ? "Porsi Besar"
                  : resep.targetPorsi === "kecil"
                    ? "Porsi Kecil"
                    : "Umum";
              return (
                <div
                  key={resep.id}
                  className={`p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 transition ${
                    isLoaded ? "bg-emerald-50/30" : "bg-white hover:bg-slate-50/50"
                  }`}
                >
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {resepCats.map((katId) => {
                        const catMeta = getStandarResepCategoryMeta(katId);
                        return (
                          <span
                            key={katId}
                            className={`inline-flex items-center gap-1.5 text-[10px] font-semibold px-2 py-0.5 rounded border ${catMeta.badgeClass}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${catMeta.dotClass}`} />
                            {catMeta.label}
                          </span>
                        );
                      })}
                      <span className="text-sm font-semibold text-slate-900">
                        {resep.namaResep}
                      </span>
                      <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                        {porsiBadge}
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
                            {formatPmLabel(sid)}
                          </span>
                        );
                      })}
                    </div>

                    {sum && (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] tabular-nums text-slate-700">
                        <span>
                          <span className="text-slate-400">E:</span>{" "}
                          <strong>{Number(sum.energi || 0).toFixed(0)}</strong> kkal
                        </span>
                        <span>
                          <span className="text-slate-400">P:</span>{" "}
                          <strong>{Number(sum.protein || 0).toFixed(1)}</strong> g
                        </span>
                        <span>
                          <span className="text-slate-400">L:</span>{" "}
                          <strong>{Number(sum.lemak || 0).toFixed(1)}</strong> g
                        </span>
                        <span>
                          <span className="text-slate-400">KH:</span>{" "}
                          <strong>{Number(sum.kh || 0).toFixed(1)}</strong> g
                        </span>
                        <span>
                          <span className="text-slate-400">Serat:</span>{" "}
                          <strong>{Number(sum.serat || 0).toFixed(1)}</strong> g
                        </span>
                        {sum.estHargaPorsi ? (
                          <span className="text-emerald-700 font-semibold">
                            {formatRupiah(sum.estHargaPorsi)}/porsi
                          </span>
                        ) : null}
                      </div>
                    )}

                    <div className="text-[11px] text-slate-500 truncate">
                      {previewItems
                        .map((it) => `${it.namaBahan} ${Number(it.beratBB) || 0}g`)
                        .join(" · ")}
                      {extraCount > 0 ? ` · +${extraCount} bahan lainnya` : ""}
                      {resep.catatan ? ` — “${resep.catatan}”` : ""}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {onApplyToFoodCost && (
                      <button
                        type="button"
                        onClick={() => openApplyModalForResep(resep)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                        Food Cost
                      </button>
                    )}
                    {onStandarResepChange && (
                      <button
                        type="button"
                        onClick={() => handleDuplicateResep(resep)}
                        className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-500 hover:text-slate-800 cursor-pointer"
                        title="Duplikat standar resep"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {onStandarResepChange && confirmDeleteResepId !== resep.id && (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteResepId(resep.id)}
                        className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 hover:border-rose-200 text-slate-500 hover:text-rose-600 cursor-pointer"
                        title="Hapus standar resep"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {onStandarResepChange && confirmDeleteResepId === resep.id && (
                      <div className="inline-flex items-center gap-1 pl-1">
                        <button
                          type="button"
                          onClick={() => handleDeleteResep(resep.id)}
                          className="px-2 py-1 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Hapus
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteResepId(null)}
                          className="px-2 py-1 rounded-md border border-slate-200 bg-white text-slate-600 text-[11px] whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Batal
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* SAVED COLLECTIONS LIBRARY */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h4 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <History className="w-4 h-4 text-indigo-600 shrink-0" />
              Riwayat & Koleksi Menu Tersimpan
              <span className="text-[11px] font-semibold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md tabular-nums">
                {collections.length}
              </span>
            </h4>
            <p className="text-xs text-slate-500 mt-0.5">
              Tersinkron lintas perangkat. Muat kembali ke editor atau terapkan langsung ke Nilai Gizi & Food Cost beserta BB setiap bahan.
            </p>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={collectionSearch}
              onChange={(e) => setCollectionSearch(e.target.value)}
              placeholder="Cari menu atau bahan..."
              className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
            />
          </div>
        </div>

        {filteredCollections.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl bg-slate-50/40">
            {collections.length === 0
              ? "Belum ada koleksi menu tersimpan. Susun uraian bahan & BB di atas lalu klik Simpan Koleksi."
              : "Tidak ada koleksi menu yang cocok dengan kata kunci pencarian."}
          </div>
        ) : (
          <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-xl overflow-hidden">
            {filteredCollections.map((col) => {
              const sum = col.nutritionSummary;
              const isLoaded = loadedCollectionId === col.id;
              const previewItems = (col.items || []).slice(0, 6);
              const extraCount = Math.max(0, (col.items || []).length - previewItems.length);
              return (
                <div
                  key={col.id}
                  className={`p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 transition ${
                    isLoaded ? "bg-indigo-50/30" : "bg-white hover:bg-slate-50/50"
                  }`}
                >
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">
                        {col.namaMenu}
                      </span>
                      {(col.sasaranIds || []).map((sid) => {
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
                            {formatPmLabel(sid)}
                          </span>
                        );
                      })}
                      {isLoaded && (
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                          Aktif di Editor
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                      {col.sourceLabel && <span>{col.sourceLabel}</span>}
                      <span className="tabular-nums">
                        {col.items?.length || 0} bahan
                      </span>
                      <span>
                        Disimpan {formatShortDateTime(col.updatedAtIso || col.savedAtIso)}
                      </span>
                      {col.catatan && (
                        <span className="text-slate-600 italic">“{col.catatan}”</span>
                      )}
                    </div>

                    {sum && (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] tabular-nums text-slate-700">
                        <span>
                          <span className="text-slate-400">E:</span>{" "}
                          <strong>{Number(sum.energi || 0).toFixed(0)}</strong> kkal
                        </span>
                        <span>
                          <span className="text-slate-400">P:</span>{" "}
                          <strong>{Number(sum.protein || 0).toFixed(1)}</strong> g
                        </span>
                        <span>
                          <span className="text-slate-400">L:</span>{" "}
                          <strong>{Number(sum.lemak || 0).toFixed(1)}</strong> g
                        </span>
                        <span>
                          <span className="text-slate-400">KH:</span>{" "}
                          <strong>{Number(sum.kh || 0).toFixed(1)}</strong> g
                        </span>
                        <span>
                          <span className="text-slate-400">Serat:</span>{" "}
                          <strong>{Number(sum.serat || 0).toFixed(1)}</strong> g
                        </span>
                        {sum.estHargaPorsi ? (
                          <span className="text-emerald-700 font-semibold">
                            {formatRupiah(sum.estHargaPorsi)}/porsi
                          </span>
                        ) : null}
                      </div>
                    )}

                    <div className="text-[11px] text-slate-500 truncate">
                      {previewItems
                        .map((it) => `${it.namaBahan} ${Number(it.beratBB) || 0}g`)
                        .join(" · ")}
                      {extraCount > 0 ? ` · +${extraCount} bahan lainnya` : ""}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {onApplyToFoodCost && (
                      <button
                        type="button"
                        onClick={() => openApplyModalForCollection(col)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                        Terapkan
                      </button>
                    )}
                    {onCollectionsChange && (
                      <button
                        type="button"
                        onClick={() => handleDuplicateCollection(col)}
                        className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-500 hover:text-slate-800 cursor-pointer"
                        title="Duplikat koleksi"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {onCollectionsChange && confirmDeleteId !== col.id && (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(col.id)}
                        className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 hover:border-rose-200 text-slate-500 hover:text-rose-600 cursor-pointer"
                        title="Hapus koleksi"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {onCollectionsChange && confirmDeleteId === col.id && (
                      <div className="inline-flex items-center gap-1 pl-1">
                        <button
                          type="button"
                          onClick={() => handleDeleteCollection(col.id)}
                          className="px-2 py-1 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Hapus
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-1 rounded-md border border-slate-200 bg-white text-slate-600 text-[11px] whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Batal
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* APPLY TO FOOD COST MODAL */}
      {applyTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4"
          onClick={() => setApplyTarget(null)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3">
              <div>
                <h4 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                  <Send className="w-4 h-4 text-emerald-600 shrink-0" />
                  Terapkan ke Nilai Gizi & Food Cost
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  Menu: <span className="font-semibold text-slate-800">{applyTarget.namaMenu}</span>
                  {applyTarget.sourceLabel ? ` · ${applyTarget.sourceLabel}` : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setApplyTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 cursor-pointer"
                aria-label="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Hari Ke- / Tanggal Tujuan
                  </label>
                  <select
                    value={applyHariKe}
                    onChange={(e) => setApplyHariKe(Number(e.target.value))}
                    className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                  >
                    {dayPickerOptions.map((opt) => (
                      <option key={opt.hariKe} value={opt.hariKe}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Menu / Kategori Tujuan
                  </label>
                  <select
                    value={
                      applyTargetMenuChoices.find(
                        (c) => c.jenisMenu === applyJenisMenu
                      )?.key ||
                      applyTargetMenuChoices[0]?.key ||
                      ""
                    }
                    onChange={(e) => {
                      const found = applyTargetMenuChoices.find(
                        (c) => c.key === e.target.value
                      );
                      if (found) setApplyJenisMenu(found.jenisMenu);
                    }}
                    className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                  >
                    {applyTargetMenuChoices.map((ch) => (
                      <option key={ch.key} value={ch.key}>
                        {ch.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Target Porsi
                  </label>
                  <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
                    {(
                      [
                        { id: "besar", label: "P. Besar" },
                        { id: "kecil", label: "P. Kecil" },
                        { id: "both", label: "Keduanya" },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setApplyTargetPorsi(opt.id)}
                        className={`py-1.5 rounded-md text-xs font-semibold transition whitespace-nowrap cursor-pointer ${
                          applyTargetPorsi === opt.id
                            ? "bg-white text-slate-900 shadow-sm"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Mode Penerapan
                  </label>
                  <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                    {(
                      [
                        { id: "replace", label: "Ganti Bahan" },
                        { id: "append", label: "Tambahkan" },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setApplyMode(opt.id)}
                        className={`py-1.5 rounded-md text-xs font-semibold transition whitespace-nowrap cursor-pointer ${
                          applyMode === opt.id
                            ? "bg-white text-slate-900 shadow-sm"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={applyUpdateMenuName}
                  onChange={(e) => setApplyUpdateMenuName(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                Perbarui nama menu di Nilai Gizi & Food Cost sesuai nama menu ini
              </label>

              {/* Preview Table */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
                  <span>Pratinjau Uraian Bahan & BB ({applyTarget.items.length} baris)</span>
                  <span className="tabular-nums">
                    Total BB:{" "}
                    {applyTarget.items
                      .reduce((acc, it) => acc + (Number(it.beratBB) || 0), 0)
                      .toFixed(0)}{" "}
                    g
                  </span>
                </div>
                <div className="border border-slate-200 rounded-xl overflow-hidden max-h-56 overflow-y-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 font-bold border-b border-slate-200 sticky top-0">
                      <tr>
                        <th className="py-2 px-3">Uraian Bahan</th>
                        <th className="py-2 px-3 text-right">BB (gram)</th>
                        <th className="py-2 px-3 text-center">URT</th>
                        <th className="py-2 px-3 text-right">Harga/Kg</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {applyTarget.items.map((it, idx) => (
                        <tr key={it.id || idx}>
                          <td className="py-2 px-3 font-medium text-slate-800">
                            {it.namaBahan || tkpiMap.get(it.tkpiId)?.nama || it.tkpiId}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums font-semibold text-slate-900">
                            {Number(it.beratBB) || 0} g
                          </td>
                          <td className="py-2 px-3 text-center text-slate-600">
                            {it.urt || "1 porsi"}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums text-slate-600">
                            {it.hargaSatuan ? formatRupiah(it.hargaSatuan) : "-"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setApplyTarget(null)}
                className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmApply}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                Terapkan Otomatis ke Food Cost
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STANDALONE CREATE STANDAR RESEP MODAL */}
      {showCreateResepModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4"
          onClick={() => setShowCreateResepModal(false)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3">
              <div>
                <h4 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                  <BookMarked className="w-4 h-4 text-emerald-600 shrink-0" />
                  Buat Standar Resep Baru
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  Tentukan kategori komponen, nama resep, dan daftar bahan beserta BB (gram) untuk rujukan menu di Food Cost.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateResepModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 cursor-pointer"
                aria-label="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              {renderResepCategoryMultiPicker(
                modalResepKategoriList,
                setModalResepKategoriList
              )}

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-8">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Nama Standar Resep
                  </label>
                  <input
                    type="text"
                    value={modalResepNama}
                    onChange={(e) => setModalResepNama(e.target.value)}
                    placeholder={getStandarResepCategoryMeta(modalResepKategoriList[0]).placeholder}
                    className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                  />
                </div>
                <div className="sm:col-span-4">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Target Porsi
                  </label>
                  <select
                    value={modalResepTargetPorsi}
                    onChange={(e) =>
                      setModalResepTargetPorsi(
                        e.target.value as "besar" | "kecil" | "umum"
                      )
                    }
                    className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                  >
                    <option value="umum">Umum</option>
                    <option value="besar">Porsi Besar</option>
                    <option value="kecil">Porsi Kecil</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Catatan (opsional)
                </label>
                <input
                  type="text"
                  value={modalResepCatatan}
                  onChange={(e) => setModalResepCatatan(e.target.value)}
                  placeholder="Misal: Bisa diganti ikan kembung pada menu alergi"
                  className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>

              {renderPmCategoryPicker(
                modalResepSasaranIds,
                setModalResepSasaranIds,
                "Kategori Sasaran PM (sesuai yang diisi di Panel PM)"
              )}

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-600">
                    Daftar Bahan & Berat Bersih (BB)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const firstTkpi = tkpiList[0];
                      setModalResepItems((prev) => [
                        ...prev,
                        {
                          id: createId("sr_it"),
                          tkpiId: firstTkpi?.id || "",
                          namaBahan: firstTkpi?.nama || "",
                          beratBB: 50,
                          urt: "1 porsi",
                          hargaSatuan: 0,
                          bdd: firstTkpi?.bdd ?? 100,
                          formula: "kg",
                        },
                      ]);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    Tambah Baris
                  </button>
                </div>

                <div className="border border-slate-200 rounded-xl overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 font-bold border-b border-slate-200">
                      <tr>
                        <th className="py-2 px-3 min-w-[220px]">Bahan Makanan (TKPI)</th>
                        <th className="py-2 px-2 text-right w-24">BB (g)</th>
                        <th className="py-2 px-2 text-center w-28">URT</th>
                        <th className="py-2 px-2 text-right w-28">Harga/Kg</th>
                        <th className="py-2 px-2 text-center w-10">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {modalResepItems.map((it, idx) => (
                        <tr key={it.id}>
                          <td className="p-2">
                            <SearchableTkpiDropdown
                              id={`modal-resep-tkpi-${idx}`}
                              tkpiList={tkpiList}
                              selectedValue={it.tkpiId}
                              onChange={(tkpiId) => {
                                const tkpi = tkpiMap.get(tkpiId);
                                setModalResepItems((prev) =>
                                  prev.map((row, rIdx) =>
                                    rIdx === idx
                                      ? {
                                          ...row,
                                          tkpiId,
                                          namaBahan: tkpi?.nama || tkpiId,
                                          bdd: tkpi?.bdd ?? 100,
                                        }
                                      : row
                                  )
                                );
                              }}
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              min={0}
                              step="any"
                              value={it.beratBB}
                              onChange={(e) =>
                                setModalResepItems((prev) =>
                                  prev.map((row, rIdx) =>
                                    rIdx === idx
                                      ? { ...row, beratBB: Number(e.target.value) }
                                      : row
                                  )
                                )
                              }
                              className="w-full text-right bg-white border border-slate-200 rounded p-1.5 text-xs tabular-nums font-semibold"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              value={it.urt}
                              onChange={(e) =>
                                setModalResepItems((prev) =>
                                  prev.map((row, rIdx) =>
                                    rIdx === idx
                                      ? { ...row, urt: e.target.value }
                                      : row
                                  )
                                )
                              }
                              className="w-full text-center bg-white border border-slate-200 rounded p-1.5 text-xs"
                              placeholder="1 porsi"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              min={0}
                              step={500}
                              value={it.hargaSatuan || 0}
                              onChange={(e) =>
                                setModalResepItems((prev) =>
                                  prev.map((row, rIdx) =>
                                    rIdx === idx
                                      ? {
                                          ...row,
                                          hargaSatuan: Number(e.target.value),
                                        }
                                      : row
                                  )
                                )
                              }
                              className="w-full text-right bg-white border border-slate-200 rounded p-1.5 text-xs tabular-nums"
                            />
                          </td>
                          <td className="p-2 text-center">
                            <button
                              type="button"
                              disabled={modalResepItems.length <= 1}
                              onClick={() =>
                                setModalResepItems((prev) =>
                                  prev.filter((_, rIdx) => rIdx !== idx)
                                )
                              }
                              className="p-1 text-slate-400 hover:text-rose-600 disabled:opacity-30 rounded cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {(() => {
                  const previewSum = computeResepNutritionSummary(
                    modalResepItems,
                    tkpiMap
                  );
                  return (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600 bg-slate-50 border border-slate-200/80 rounded-lg px-3 py-2 tabular-nums">
                      <span>
                        Energi: <strong className="text-slate-900">{previewSum.energi.toFixed(0)} kkal</strong>
                      </span>
                      <span>
                        Protein: <strong className="text-slate-900">{previewSum.protein.toFixed(1)} g</strong>
                      </span>
                      <span>
                        Lemak: <strong className="text-slate-900">{previewSum.lemak.toFixed(1)} g</strong>
                      </span>
                      <span>
                        KH: <strong className="text-slate-900">{previewSum.kh.toFixed(1)} g</strong>
                      </span>
                      <span>
                        Serat: <strong className="text-slate-900">{previewSum.serat.toFixed(1)} g</strong>
                      </span>
                      {previewSum.estHargaPorsi ? (
                        <span className="text-emerald-700 font-semibold">
                          Est. {formatRupiah(previewSum.estHargaPorsi)}/porsi
                        </span>
                      ) : null}
                    </div>
                  );
                })()}
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreateResepModal(false)}
                className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleSaveModalStandarResep}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                Simpan Standar Resep
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
