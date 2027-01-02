/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { SPPGProfile, PanelLockKey, SekolahPM, TigaBPM, MasterMenu, FoodCostDay, BahanMakananInput, TKPIItem, KelompokSasaranPM, HariPM, UnifiedKopConfig, DEFAULT_UNIFIED_KOP_CONFIG, IkssDataState, SopDataState, SavedDocArchive, WorksheetChoiceItem } from "./types";
import { 
  INITIAL_SPPG_PROFILE, 
  INITIAL_SEKOLAH_PM, 
  INITIAL_TIGAB_PM, 
  INITIAL_MASTER_MENU, 
  INITIAL_FOOD_COST_DAYS, 
  INITIAL_HARIAN_PM,
  EMPTY_SPPG_PROFILE,
  EMPTY_SEKOLAH_PM,
  EMPTY_TIGAB_PM,
  EMPTY_HARIAN_PM,
  EMPTY_MASTER_MENU,
  EMPTY_FOOD_COST_DAYS,
  EMPTY_SASARAN_LIST,
  normalizeHarianPM
} from "./initialData";
import { INITIAL_TKPI_DATABASE } from "./tkpiData";
import { getCountsForDay } from "./utils/calc";
import {
  composeMenuName,
  computeNextPeriodStart,
  ensureMasterMenuPlans,
  findCurrentPlanningDay,
  formatIndonesianDate,
  generateScheduleDates,
  getDefaultScheduleConfig,
  getPlanSasaranIdsForDate,
  getTodayLocalIso,
  isAlergiSasaranId,
  isDateLockedInList,
  MPASI_SASARAN_IDS,
  remapMasterMenuToDates,
  resizeMenuDays,
  resolvePlannedDates,
  SEKOLAH_SASARAN_IDS,
  stripAlergiPrefix,
  syncMasterMenuToLegacy,
} from "./utils/menuSchedule";
import { autoExtractBahanListFromMenuItem } from "./utils/tkpiAutoMatch";
import {
  hydrateActiveFoodCostFromPool,
  hydrateActiveHarianPmFromPool,
  isIsoDateString,
  migrateLegacyIkssKeysToDate,
  rebuildFoodCostForDates,
  rebuildHarianPmForDates,
  snapshotFoodCostToPool,
  snapshotHarianPmToPool,
} from "./utils/datePools";
import { HandbookCoverState, normalizeLogoCrop } from "./lib/handbookCoverExport";

// Lazy-loaded tab modules (keeps initial mobile bundle fast & responsive)
import type { SandboxApplyToFoodCostPayload } from "./components/CekGiziTab";
import type { DatabaseCommandPanelProps } from "./components/DatabaseCommandPanel";
import GlobalScheduleControlBar, {
  GlobalScheduleTriggerButton,
} from "./components/GlobalScheduleControlBar";
import ActiveAccountBadge from "./components/ActiveAccountBadge";
import TenantSwitcher from "./components/TenantSwitcher";
import {
  createTenantOnServer,
  fetchTenantContext,
  flushOfflineOperationalQueue,
  selectTenantOnServer,
  type TenantInfo,
} from "./lib/tenantClient";

const CHUNK_RELOAD_GUARD_KEY = "sisper_chunk_reload_at";
const isDynamicImportFailure = (err: unknown): boolean => {
  const msg = err instanceof Error ? err.message : String(err || "");
  return /Failed to fetch dynamically imported module|Loading chunk|ChunkLoadError|Importing a module script failed|error loading dynamically imported module/i.test(
    msg
  );
};

function lazyWithRetry<T extends React.ComponentType<any>>(
  importer: () => Promise<{ default: T }>
): React.LazyExoticComponent<T> {
  return React.lazy(async () => {
    const delays = [500, 1200];
    let lastError: unknown;
    for (let attempt = 0; attempt <= delays.length; attempt++) {
      try {
        return await importer();
      } catch (err) {
        lastError = err;
        if (!isDynamicImportFailure(err) || attempt === delays.length) break;
        await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
      }
    }
    if (isDynamicImportFailure(lastError) && typeof window !== "undefined") {
      try {
        const lastReload = Number(sessionStorage.getItem(CHUNK_RELOAD_GUARD_KEY) || "0");
        if (Date.now() - lastReload > 15_000) {
          sessionStorage.setItem(CHUNK_RELOAD_GUARD_KEY, String(Date.now()));
          window.location.reload();
          return new Promise<{ default: T }>(() => {});
        }
      } catch {}
    }
    throw lastError;
  });
}

const SPPGProfileTab = lazyWithRetry(() => import("./components/SPPGProfileTab"));
const PenerimaManfaatTab = lazyWithRetry(() => import("./components/PenerimaManfaatTab"));
const MasterMenuTab = lazyWithRetry(() => import("./components/MasterMenuTab"));
const FoodCostTab = lazyWithRetry(() => import("./components/FoodCostTab"));
const CekGiziTab = lazyWithRetry(() => import("./components/CekGiziTab"));
const DashboardOutputs = lazyWithRetry(() => import("./components/DashboardOutputs"));
const NotaPesananLogistikTab = lazyWithRetry(() => import("./components/NotaPesananLogistikTab"));
const RujukanJuknisTab = lazyWithRetry(() => import("./components/RujukanJuknisTab"));
const HandbookTab = lazyWithRetry(() => import("./components/HandbookTab"));
const ArsipTab = lazyWithRetry(() => import("./components/ArsipTab"));
const IkssMenuTab = lazyWithRetry(() => import("./components/IkssMenuTab"));
const FormSopTab = lazyWithRetry(() => import("./components/FormSopTab"));
const AdminPanel = lazyWithRetry(() => import("./components/AdminPanel"));
const GoogleSheetsDbTab = lazyWithRetry(() => import("./components/GoogleSheetsDbTab"));
const OperationalLogsTab = lazyWithRetry(() => import("./components/OperationalLogsTab"));

// Icons & Animation
import {
  Heart,
  Book,
  TrendingUp,
  Settings,
  Users,
  Utensils,
  BookOpen,
  DollarSign,
  Search,
  Database,
  Printer,
  ChevronRight,
  Sparkles,
  Info,
  Calendar,
  Layers,
  ArrowRight,
  Plus,
  Trash2,
  Upload,
  Download,
  FileText,
  Camera,
  Cloud,
  CloudOff,
  RefreshCw,
  Clock,
  Lock,
  LogOut,
  AlertCircle,
  CheckCircle2,
  Zap,
  Eye,
  EyeOff,
  Tags,
  RotateCcw,
  MessageCircle,
  Key,
  X,
  Archive,
  PlayCircle,
  Shield,
  ShieldCheck,
  Ban,
  ExternalLink,
  Copy,
  Check,
  ClipboardList,
  ClipboardCheck,
  Loader2,
  Menu,
  ChevronDown,
  ChevronUp,
  HardDrive,
  FileSpreadsheet,
  Activity,
} from "lucide-react";
import SaveLockStatusBar, { WorkspaceSaveSyncProps } from "./components/SaveLockStatusBar";
import { NOTIF_MESSAGES, type NoticeTone } from "./lib/notifications";
import {
  useAuth,
  isMainAdminEmail,
  isWithinUserAccessWindow,
  clearPerUserWorksheetStorage,
  clearCloudPayloadCacheForUser,
  isEmbeddedInIframe,
  isMobileBrowser,
  isAndroidDevice,
  isInAppBrowser,
  buildOpenInChromeIntentUrl,
  buildNewTabGoogleAuthUrl,
} from "./context/AuthContext.tsx";
import {
  auth,
  db,
  FIREBASE_AUTH_SETTINGS_URL,
  FIREBASE_APPCHECK_URL,
  FIREBASE_PROJECT_ID,
  AppCheckProviderType,
  getConfiguredAppCheckInfo,
  clearRuntimeAppCheckSiteKey,
  getPreferredAuthorizedAppUrls,
  getActiveFirebaseIdToken,
  getCachedActiveIdTokenSync,
  refreshFirebaseSessionIfNeeded,
  isFirestoreQuotaCooldownActive,
  isServerBackupEndpointUnavailable,
  resetFirestoreQuotaCooldown,
  sendServerBackupWithFailoverDetail,
  type ServerBackupResponse,
  stripUndefinedDeep,
} from "./lib/firebase.ts";
import {
  clearLocalKeysDirtySync,
  deleteDurablePartitions,
  deleteDurableStateEntries,
  DurableVaultStats,
  getDurableVaultStats,
  markDurableKeysSynced,
  markDurablePartitionsSynced,
  markLocalKeysDirtySync,
  readDurableVault,
  readLocalDirtyJournal,
  readLocalDirtySlices,
  saveDurablePartitionsBatch,
  saveDurableStateEntriesBatch,
  saveDurableStateEntry,
  saveDurableVaultSnapshot,
  saveLocalDirtySliceSync,
} from "./lib/indexedVault";
import { doc, getDoc, onSnapshot, serverTimestamp, setDoc } from "firebase/firestore";
import {
  cleanupLegacyLocalStorageBloat,
  compactDocArchivesForCloud,
  compactSavedPeriodsForCloud,
  decodeStateRecordMapToWorkspace,
  downloadJsonBackupFile,
  FoodCostExtrasState,
  hasMeaningfulWorkspaceData,
  mergeKopConfigSafe,
  mergeProfileSafe,
  mirrorFoodCostExtrasToScoped,
  mirrorNotaDataToScoped,
  nonDestructiveMergeWorkspaces,
  NotaDataState,
  readHandbookCoverLocal,
  readLocalUserVault,
  readScopedFoodCostExtras,
  readScopedNotaData,
  safeWriteStorage,
  summarizeWorkspacePopulatedCounts,
  UserWorkspaceSnapshot,
  WORKSPACE_SCHEMA_VERSION,
  writeHandbookCoverLocal,
  writeLocalUserVault,
} from "./lib/workspaceBackup";
import {
  buildPerDateSyncRows,
  computeWorkspaceStorageFootprint,
  DateSyncStatusMap,
  formatShortIndonesianDate,
  readLocalDateSyncMap,
  writeLocalDateSyncMap,
} from "./lib/dateSyncUtils";
import {
  buildDatePanelPartitionId,
  extractWorkspacePartitions,
  reassembleWorkspaceFromPartitions,
  STORAGE_PANEL_LABELS,
  StoragePanelId,
  StoragePartitionRecord,
} from "./lib/storagePartitions";
import type { SupabaseSyncState } from "./lib/supabaseSync";

const DEFAULT_FALLBACK_LOGO = "/assets/images/app_logo_sppg.png";
const GLOBAL_LOGO_SCHEMA_VERSION = 3;
const GLOBAL_LOGO_VERSION_KEY = "sisper_global_app_logo_version";

const normalizeAppLogoUrl = (url?: string | null): string => {
  if (!url || !url.trim() || url === "/src/assets/images/logo_sppg_1782256222616.jpg") {
    return DEFAULT_FALLBACK_LOGO;
  }
  return url;
};

const sanitizeKopLogoUrl = (url?: string | null): string => {
  if (!url || !url.trim() || url === "/src/assets/images/logo_sppg_1782256222616.jpg") {
    return "";
  }
  return url;
};

const safeReadStorage = (key: string): string | null => {
  try {
    return typeof localStorage !== "undefined" ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
};

const hasHydratedWorkspaceInStorage = (): boolean => {
  try {
    if (typeof localStorage === "undefined") return false;
    const loaded = (localStorage.getItem("sisper_loaded_uid") || "").trim();
    const customUid = (localStorage.getItem("custom_logged_in_uid") || "").trim();
    return customUid === "demo_user_5min" || (Boolean(loaded) && loaded !== "demo_user_5min");
  } catch {
    return false;
  }
};

const safeReadWorkspaceStorage = (key: string): string | null => {
  if (!hasHydratedWorkspaceInStorage()) return null;
  return safeReadStorage(key);
};

interface SavedLastWorkingStage {
  activeTab: string;
  activePlanningDay: number;
  activeCalendarDate: string;
  updatedAtMs: number;
}

const getLastStageStorageKey = (uid: string): string => `sisper_stage_${uid}`;

const readSavedLastStage = (uid?: string | null): SavedLastWorkingStage | null => {
  if (!uid || typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(getLastStageStorageKey(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    return {
      activeTab: typeof parsed.activeTab === "string" ? parsed.activeTab : "",
      activePlanningDay: Number(parsed.activePlanningDay || 0),
      activeCalendarDate:
        typeof parsed.activeCalendarDate === "string" ? parsed.activeCalendarDate : "",
      updatedAtMs: Number(parsed.updatedAtMs || 0),
    };
  } catch {
    return null;
  }
};

const writeSavedLastStage = (
  uid: string,
  stage: { activeTab: string; activePlanningDay: number; activeCalendarDate: string }
): void => {
  if (!uid || typeof localStorage === "undefined") return;
  try {
    const payload: SavedLastWorkingStage = {
      activeTab: stage.activeTab,
      activePlanningDay: stage.activePlanningDay,
      activeCalendarDate: stage.activeCalendarDate,
      updatedAtMs: Date.now(),
    };
    localStorage.setItem(getLastStageStorageKey(uid), JSON.stringify(payload));
  } catch {}
};

const readCachedGlobalAppLogo = (): string => {
  try {
    if (safeReadStorage(GLOBAL_LOGO_VERSION_KEY) === String(GLOBAL_LOGO_SCHEMA_VERSION)) {
      return normalizeAppLogoUrl(safeReadStorage("sisper_global_app_logo"));
    }
  } catch {}
  return DEFAULT_FALLBACK_LOGO;
};

export default function App() {
  // Load initial state from LocalStorage only when logged in & hydrated; otherwise start completely empty
  const [profile, setProfile] = useState<SPPGProfile>(() => {
    const saved = safeReadWorkspaceStorage("sisper_profile");
    if (saved) {
      try { return JSON.parse(saved); } catch (e) {}
    }
    return EMPTY_SPPG_PROFILE;
  });

  const [sekolahPM, setSekolahPM] = useState<SekolahPM[]>(() => {
    const saved = safeReadWorkspaceStorage("sisper_sekolah");
    if (saved) {
      try { return JSON.parse(saved); } catch (e) {}
    }
    return EMPTY_SEKOLAH_PM;
  });

  const [tigaBPM, setTigaBPM] = useState<TigaBPM[]>(() => {
    const saved = safeReadWorkspaceStorage("sisper_tigab");
    if (saved) {
      try { return JSON.parse(saved); } catch (e) {}
    }
    return EMPTY_TIGAB_PM;
  });

  const [harianPM, setHarianPM] = useState<HariPM[]>(() => {
    const saved = safeReadWorkspaceStorage("sisper_harian_pm");
    if (saved) {
      try {
        return normalizeHarianPM(JSON.parse(saved));
      } catch (e) {
        console.error(e);
      }
    }
    return EMPTY_HARIAN_PM;
  });

  const [masterMenu, setMasterMenu] = useState<MasterMenu>(() => {
    const saved = safeReadWorkspaceStorage("sisper_menu");
    if (saved) {
      try { return JSON.parse(saved); } catch (e) {}
    }
    return EMPTY_MASTER_MENU;
  });

  const [foodCostDays, setFoodCostDays] = useState<FoodCostDay[]>(() => {
    const saved = safeReadWorkspaceStorage("sisper_food_cost");
    if (saved) {
      try { return JSON.parse(saved); } catch (e) {}
    }
    return EMPTY_FOOD_COST_DAYS;
  });

  const [harianPmByDate, setHarianPmByDate] = useState<Record<string, HariPM>>(() => {
    const saved = safeReadWorkspaceStorage("sisper_harian_pm_by_date");
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === "object") return parsed;
      } catch {}
    }
    return {};
  });

  const [foodCostByDate, setFoodCostByDate] = useState<Record<string, FoodCostDay[]>>(() => {
    const saved = safeReadWorkspaceStorage("sisper_food_cost_by_date");
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === "object") return parsed;
      } catch {}
    }
    return {};
  });

  const harianPMRef = useRef<HariPM[]>(harianPM);
  const foodCostDaysRef = useRef<FoodCostDay[]>(foodCostDays);
  const harianPmByDateRef = useRef<Record<string, HariPM>>(harianPmByDate);
  const foodCostByDateRef = useRef<Record<string, FoodCostDay[]>>(foodCostByDate);
  useEffect(() => { harianPMRef.current = harianPM; }, [harianPM]);
  useEffect(() => { foodCostDaysRef.current = foodCostDays; }, [foodCostDays]);
  useEffect(() => { harianPmByDateRef.current = harianPmByDate; }, [harianPmByDate]);
  useEffect(() => { foodCostByDateRef.current = foodCostByDate; }, [foodCostByDate]);

  const profileRef = useRef<SPPGProfile>(profile);
  const sekolahPMRef = useRef<SekolahPM[]>(sekolahPM);
  const tigaBPMRef = useRef<TigaBPM[]>(tigaBPM);
  const masterMenuRef = useRef<MasterMenu>(masterMenu);
  profileRef.current = profile;
  sekolahPMRef.current = sekolahPM;
  tigaBPMRef.current = tigaBPM;
  masterMenuRef.current = masterMenu;

  const mergeWithTkpi2020 = (incoming: TKPIItem[]): TKPIItem[] => {
    if (!Array.isArray(incoming) || incoming.length === 0) return INITIAL_TKPI_DATABASE;
    const hasTkpi2020 =
      incoming.length >= 200 &&
      incoming.some((t) => !t.isCustom && typeof t.no === "number" && t.no >= 100);
    if (hasTkpi2020) return incoming;
    const mergedMap = new Map<string, TKPIItem>();
    INITIAL_TKPI_DATABASE.forEach((item) => {
      if (item && item.id) mergedMap.set(item.id, item);
    });
    incoming.forEach((item) => {
      if (item && item.id && (!mergedMap.has(item.id) || item.isCustom === true)) {
        mergedMap.set(item.id, item);
      }
    });
    return Array.from(mergedMap.values());
  };

  const extractCustomTkpiDelta = (list: TKPIItem[]): TKPIItem[] => {
    const refIds = new Set(INITIAL_TKPI_DATABASE.map((i) => i.id));
    return list.filter((i) => i.isCustom === true || !refIds.has(i.id));
  };

  const [tkpiList, setTkpiList] = useState<TKPIItem[]>(() => {
    if (safeReadWorkspaceStorage("sisper_tkpi_cleared") === "true") {
      return [];
    }
    const saved = safeReadWorkspaceStorage("sisper_tkpi_list");
    if (saved) {
      try {
        return mergeWithTkpi2020(JSON.parse(saved));
      } catch (e) {}
    }
    return INITIAL_TKPI_DATABASE;
  });

  const [tkpiNotice, setTkpiNotice] = useState<{ type: "success" | "info" | "error"; text: string } | null>(null);
  const showTkpiNotice = (type: "success" | "info" | "error", text: string) => {
    setTkpiNotice({ type, text });
    setTimeout(() => setTkpiNotice(null), 5000);
  };

  const [activeTab, setActiveTab] = useState<string>(() => {
    const saved = safeReadWorkspaceStorage("sisper_active_tab") || "dashboard";
    return saved === "database" || saved === "comments" ? "dashboard" : saved;
  });
  const [tkpiSearchQuery, setTkpiSearchQuery] = useState<string>("");

  // Global App Brand Logo (Header & Login screen) — strictly controlled by Admin only, NEVER altered by Profil SPPG KOP settings
  const [globalAppLogo, setGlobalAppLogo] = useState<string>(() => readCachedGlobalAppLogo());

  const [customLogo, setCustomLogo] = useState<string>(() => sanitizeKopLogoUrl(safeReadWorkspaceStorage("kop_left_logo")));

  // State untuk penyesuaian/pemotongan logo header aplikasi (Khusus Admin)
  const [isCropModalOpen, setIsCropModalOpen] = useState(false);
  const [cropImageSrc, setCropImageSrc] = useState<string>("");
  const [cropImageRatio, setCropImageRatio] = useState<number>(1);
  const [cropZoom, setCropZoom] = useState<number>(1);
  const [cropOffsetX, setCropOffsetX] = useState<number>(0);
  const [cropOffsetY, setCropOffsetY] = useState<number>(0);
  const [cropDragging, setCropDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });

  // Synchronized KOP Surat, Logos, Logo Crop & Paper Size (Per-user SPPG KOP — completely independent from Header App Brand Logo)
  const [kopLine1, setKopLine1] = useState(() => safeReadWorkspaceStorage("kop_line1") || "BADAN GIZI NASIONAL");
  const [kopLine2, setKopLine2] = useState(() => safeReadWorkspaceStorage("kop_line2") || "SATUAN PELAYANAN PEMENUHAN GIZI");
  const [kopLine3, setKopLine3] = useState(() => safeReadWorkspaceStorage("kop_line3") || "");
  const [kopLine4, setKopLine4] = useState(() => safeReadWorkspaceStorage("kop_line4") || "");
  const [kopLeftLogo, setKopLeftLogo] = useState(() => sanitizeKopLogoUrl(safeReadWorkspaceStorage("kop_left_logo")));
  const [kopRightLogo, setKopRightLogo] = useState(() => sanitizeKopLogoUrl(safeReadWorkspaceStorage("kop_right_logo")));
  
  const [leftLogoCrop, setLeftLogoCrop] = useState(() => {
    try {
      const saved = safeReadWorkspaceStorage("kop_left_logo_crop");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === "object") return normalizeLogoCrop(parsed);
      }
    } catch {}
    return normalizeLogoCrop();
  });

  const [rightLogoCrop, setRightLogoCrop] = useState(() => {
    try {
      const saved = safeReadWorkspaceStorage("kop_right_logo_crop");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === "object") return normalizeLogoCrop(parsed);
      }
    } catch {}
    return normalizeLogoCrop();
  });

  const [paperSize, setPaperSize] = useState<"A4" | "F4">(() => {
    return (safeReadWorkspaceStorage("kop_paper_size") as "A4" | "F4") || "A4";
  });

  // Synchronized Sandbox Gizi (Cek Gizi) items (empty by default for new users)
  const [cekGiziItems, setCekGiziItems] = useState<any[]>(() => {
    const saved = safeReadWorkspaceStorage("sisper_cek_gizi_items");
    if (saved) {
      try { return JSON.parse(saved); } catch (e) {}
    }
    return [];
  });

  // Sistem Manajemen Multi-Periode & Riwayat Perencanaan
  const [savedPeriods, setSavedPeriods] = useState<any[]>(() => {
    const saved = safeReadWorkspaceStorage("sisper_saved_periods");
    if (saved) {
      try { return JSON.parse(saved); } catch (e) {}
    }
    return [];
  });

  // Arsip Lembar Kerja Menu IKSS & Form SOP
  const [docArchives, setDocArchives] = useState<SavedDocArchive[]>(() => {
    const saved = safeReadWorkspaceStorage("sisper_doc_archives");
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        return Array.isArray(parsed) ? parsed : [];
      } catch (e) {}
    }
    return [];
  });

  // Pengaturan Target Harga & Klasifikasi Sasaran PM
  const [pmSettings, setPmSettings] = useState<any>(() => {
    const saved = safeReadWorkspaceStorage("sisper_pm_settings");
    if (saved) {
      try { return JSON.parse(saved); } catch (e) {}
    }
    return {
      porsiKecilHarga: 8000,
      porsiBesarHarga: 10000,
      porsiKecilSasaranIds: ["tk_paud_lb", "sd_kelas_1_3", "anak_balita", "anak_balita_13_59", "balita_6_11", "sampel"],
      porsiBesarSasaranIds: ["sd_kelas_4_6", "smp_mts_smplb", "sma_smk_ma", "pendidik", "tenaga_kependidikan", "ibu_hamil", "ibu_menyusui", "sampel"]
    };
  });

  // Centralized KOP & Logo synchronization config (synced to Cloud per user)
  const [kopConfig, setKopConfig] = useState<UnifiedKopConfig>(() => {
    try {
      const saved = safeReadWorkspaceStorage("sisper_kop_config");
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          ...DEFAULT_UNIFIED_KOP_CONFIG,
          ...parsed,
          linkedDocs: {
            ...DEFAULT_UNIFIED_KOP_CONFIG.linkedDocs,
            ...(parsed?.linkedDocs || {}),
          },
        };
      }
    } catch {}
    return DEFAULT_UNIFIED_KOP_CONFIG;
  });

  // Global Custom Bumbu % for Food Cost & Nota Logistik (default 10%)
  const [bumbuPct, setBumbuPct] = useState<number>(() => {
    try {
      const saved = safeReadWorkspaceStorage("sisper_bumbu_pct");
      if (saved !== null) {
        const num = parseFloat(saved);
        if (Number.isFinite(num) && num >= 0) return num;
      }
    } catch {}
    return 10;
  });

  // Menu IKSS (Nilai Gizi & Foto Menu Makanan) state persisted to localStorage + Cloud
  const DEFAULT_IKSS_STATE: IkssDataState = {
    selectedFoodCostTypes: ["Basah", "3B-Basah"],
    selectedSasaranIds: ["anak_balita", "anak_balita_13_59"],
    customCategoryTitle: "",
    customPeriodeLabel: "",
    showKopOnIkss: false,
    autoPostOnUpload: true,
    photos: {},
  };

  const [ikssData, setIkssData] = useState<IkssDataState>(() => {
    try {
      const saved = safeReadWorkspaceStorage("sisper_ikss_data");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === "object") {
          return {
            ...DEFAULT_IKSS_STATE,
            ...parsed,
            photos: parsed.photos && typeof parsed.photos === "object" ? parsed.photos : {},
          };
        }
      }
    } catch {}
    return DEFAULT_IKSS_STATE;
  });

  const DEFAULT_SOP_STATE: SopDataState = {
    activeSubTab: "organoleptik",
    dateMode: "siklus",
    showKop: true,
    showDigitalTtd: true,
    organoleptikSignatureMode: "petugas",
    penyimpananSignatureMode: "verifikasi_gambar1",
    penyimpananVerifikatorRole: "ahliGizi",
    penyimpananVerifikatorPrefix: "Disusun oleh,",
    penyimpananDefaultJumlah: "1 Porsi",
    penyimpananDefaultJamMasuk: "07:30",
    penyimpananDefaultJamKeluar: "07:30",
    penyimpananRetentionDays: 2,
    organoleptikByDate: {},
    pemorsianSignatureMode: "pengawas_gizi",
    pemorsianByDate: {},
    sampelByDate: {},
    penyimpananByDate: {},
    suhuSignatureMode: "pengawas_gizi",
    suhuVerifikatorRole: "ahliGizi",
    suhuMasakByDate: {},
    suhuOmprengByDate: {},
    pendinginanSignatureMode: "tabel_3_kolom",
    pendinginanByDate: {},
  };

  const [sopData, setSopData] = useState<SopDataState>(() => {
    try {
      const saved = safeReadWorkspaceStorage("sisper_sop_data");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === "object") {
          return {
            ...DEFAULT_SOP_STATE,
            ...parsed,
          };
        }
      }
    } catch {}
    return DEFAULT_SOP_STATE;
  });

  const [foodCostExtras, setFoodCostExtras] = useState<FoodCostExtrasState>(() =>
    hasHydratedWorkspaceInStorage() ? readScopedFoodCostExtras() : {}
  );

  const [notaData, setNotaData] = useState<NotaDataState>(() =>
    hasHydratedWorkspaceInStorage() ? readScopedNotaData() : {}
  );

  const [handbookCover, setHandbookCover] = useState<HandbookCoverState | null>(null);
  const handbookCoverRef = useRef<HandbookCoverState | null>(handbookCover);
  handbookCoverRef.current = handbookCover;

  const pmSettingsRef = useRef<any>(pmSettings);
  const ikssDataRef = useRef<IkssDataState>(ikssData);
  const sopDataRef = useRef<SopDataState>(sopData);
  const foodCostExtrasRef = useRef<FoodCostExtrasState>(foodCostExtras);
  const notaDataRef = useRef<NotaDataState>(notaData);
  const cekGiziItemsRef = useRef<any[]>(cekGiziItems);
  const savedPeriodsRef = useRef<any[]>(savedPeriods);
  const docArchivesRef = useRef<SavedDocArchive[]>(docArchives);
  const tkpiListRef = useRef<TKPIItem[]>(tkpiList);
  const kopLine1Ref = useRef<string>(kopLine1);
  const kopLine2Ref = useRef<string>(kopLine2);
  const kopLine3Ref = useRef<string>(kopLine3);
  const kopLine4Ref = useRef<string>(kopLine4);
  const kopLeftLogoRef = useRef<string>(kopLeftLogo);
  const kopRightLogoRef = useRef<string>(kopRightLogo);
  const leftLogoCropRef = useRef(leftLogoCrop);
  const rightLogoCropRef = useRef(rightLogoCrop);
  const paperSizeRef = useRef<"A4" | "F4">(paperSize);
  const kopConfigRef = useRef<UnifiedKopConfig>(kopConfig);
  const bumbuPctRef = useRef<number>(bumbuPct);

  pmSettingsRef.current = pmSettings;
  ikssDataRef.current = ikssData;
  sopDataRef.current = sopData;
  foodCostExtrasRef.current = foodCostExtras;
  notaDataRef.current = notaData;
  cekGiziItemsRef.current = cekGiziItems;
  savedPeriodsRef.current = savedPeriods;
  docArchivesRef.current = docArchives;
  tkpiListRef.current = tkpiList;
  kopLine1Ref.current = kopLine1;
  kopLine2Ref.current = kopLine2;
  kopLine3Ref.current = kopLine3;
  kopLine4Ref.current = kopLine4;
  kopLeftLogoRef.current = kopLeftLogo;
  kopRightLogoRef.current = kopRightLogo;
  leftLogoCropRef.current = leftLogoCrop;
  rightLogoCropRef.current = rightLogoCrop;
  paperSizeRef.current = paperSize;
  kopConfigRef.current = kopConfig;
  bumbuPctRef.current = bumbuPct;

  const pendingDirtyKeysRef = useRef<Set<string>>(new Set());
  const [pendingDirtyKeyList, setPendingDirtyKeyList] = useState<string[]>([]);
  const lastPendingDirtySigRef = useRef<string>("");
  const userUidRef = useRef<string | undefined>(undefined);
  const isDemoUserRef = useRef<boolean>(false);
  const loadedCloudUidRef = useRef<string | null>(null);
  const lastHydratedCloudUidRef = useRef<string | null>(null);
  const retryAttemptRef = useRef<number>(0);
  const pendingPrimaryBackfillKeysRef = useRef<Set<string>>(new Set());
  const [serverBackupUpdatedAtMs, setServerBackupUpdatedAtMs] = useState<number>(0);
  const [backupDbStatus, setBackupDbStatus] = useState<{
    provider: string;
    autoFailoverOnQuota: boolean;
    autoBackfillPrimary: boolean;
    alwaysMirrorOnWrite?: boolean;
    payloadWarnKb?: number;
    externalConfigured: boolean;
    githubServerConfigured?: boolean;
    activeFailoverTarget?: "neon" | "supabase" | "github" | "server_vault" | null;
    lastBackupFailoverAtIso?: string | null;
    lastExternalMirrorOk?: boolean | null;
    neonServerConfigured?: boolean;
    lastNeonMirrorOk?: boolean | null;
    lastNeonMirrorAtIso?: string | null;
    lastNeonMirrorError?: string | null;
  }>({
    provider: "server_vault",
    autoFailoverOnQuota: true,
    autoBackfillPrimary: true,
    alwaysMirrorOnWrite: false,
    payloadWarnKb: 700,
    externalConfigured: false,
    githubServerConfigured: false,
    activeFailoverTarget: null,
  });
  const prevPlanningDateKeyRef = useRef<string>("");
  const autoInitialMirrorUidRef = useRef<string | null>(null);
  const [openBackupSetupInAdmin, setOpenBackupSetupInAdmin] = useState<boolean>(false);
  const [showSaveGuideModal, setShowSaveGuideModal] = useState<boolean>(false);
  const [requestedFoodCostDay, setRequestedFoodCostDay] = useState<number | null>(null);
  const [dateSyncMap, setDateSyncMap] = useState<DateSyncStatusMap>({});
  const dateSyncMapRef = useRef<DateSyncStatusMap>({});
  dateSyncMapRef.current = dateSyncMap;
  const centralPlannedDatesRef = useRef<string[]>([]);
  const activePlanningDateKeyRef = useRef<string>("");
  const lastDateStampEmitRef = useRef<Record<string, number>>({});
  const markCloudCommitPendingRef = useRef<(keys?: string[]) => void>(() => {});
  const latestStateValuesRef = React.useRef<Record<string, any>>({});

  const markDatesModified = useCallback(
    (rawDateKeys: string[], sectionLabel: string) => {
      const uidVal = userUidRef.current;
      if (!uidVal || isDemoUserRef.current) return;
      const validDates = Array.from(
        new Set(
          (rawDateKeys.length > 0 ? rawDateKeys : [activePlanningDateKeyRef.current])
            .map((k) => String(k || "").trim())
            .filter(Boolean)
        )
      );
      if (validDates.length === 0) return;

      const nowMs = Date.now();
      const prevMap = dateSyncMapRef.current || {};
      const nextMap: DateSyncStatusMap = { ...prevMap };
      let shouldEmitState = false;

      for (const dk of validDates) {
        const cur = nextMap[dk];
        const existingSections = cur?.updatedSections || [];
        const hasSection = existingSections.includes(sectionLabel);
        const alreadyPending =
          (cur?.lastModifiedMs || 0) > Math.max(cur?.lastPrimarySavedMs || 0, cur?.lastBackupSavedMs || 0);
        const throttleKey = `${dk}__${sectionLabel}`;
        const lastEmit = lastDateStampEmitRef.current[throttleKey] || 0;

        nextMap[dk] = {
          dateKey: dk,
          lastModifiedMs: nowMs,
          lastPrimarySavedMs: cur?.lastPrimarySavedMs,
          lastBackupSavedMs: cur?.lastBackupSavedMs,
          updatedSections: hasSection
            ? existingSections
            : [...existingSections, sectionLabel].slice(-8),
        };

        if (!hasSection || !alreadyPending || nowMs - lastEmit >= 1000) {
          shouldEmitState = true;
          lastDateStampEmitRef.current[throttleKey] = nowMs;
        }
      }

      dateSyncMapRef.current = nextMap;
      writeLocalDateSyncMap(uidVal, nextMap);
      if (shouldEmitState) {
        setDateSyncMap(nextMap);
      }
    },
    []
  );

  const markDatesSynced = useCallback(
    (
      rawDateKeys: string[],
      target: "primary" | "backup" | "both",
      timestampMs = Date.now()
    ) => {
      const uidVal = userUidRef.current;
      if (!uidVal || isDemoUserRef.current) return;
      const prevMap = dateSyncMapRef.current || {};
      const pendingKeys = Object.keys(prevMap).filter((dk) => {
        const entry = prevMap[dk];
        return (
          entry &&
          (entry.lastModifiedMs || 0) >
            Math.max(entry.lastPrimarySavedMs || 0, entry.lastBackupSavedMs || 0)
        );
      });
      const validDates = Array.from(
        new Set(
          [...rawDateKeys, ...pendingKeys]
            .map((k) => String(k || "").trim())
            .filter(Boolean)
        )
      );
      if (validDates.length === 0) return;

      const nextMap: DateSyncStatusMap = { ...prevMap };
      for (const dk of validDates) {
        const cur = nextMap[dk] || { dateKey: dk };
        nextMap[dk] = {
          ...cur,
          dateKey: dk,
          lastModifiedMs: cur.lastModifiedMs || timestampMs,
          lastPrimarySavedMs:
            target === "primary" || target === "both"
              ? Math.max(cur.lastPrimarySavedMs || 0, timestampMs)
              : cur.lastPrimarySavedMs,
          lastBackupSavedMs:
            target === "backup" || target === "both"
              ? Math.max(cur.lastBackupSavedMs || 0, timestampMs)
              : cur.lastBackupSavedMs,
        };
      }

      dateSyncMapRef.current = nextMap;
      writeLocalDateSyncMap(uidVal, nextMap);
      setDateSyncMap(nextMap);
    },
    []
  );

  const syncPendingDirtyListState = useCallback(() => {
    const nextList = Array.from(pendingDirtyKeysRef.current).sort();
    const sig = nextList.join("|");
    if (sig !== lastPendingDirtySigRef.current) {
      lastPendingDirtySigRef.current = sig;
      setPendingDirtyKeyList(nextList);
    }
  }, []);

  const persistDurableDirtyKey = useCallback((uidVal: string | undefined, key: string, val: any) => {
    const effectiveUid = uidVal || userUidRef.current;
    if (!effectiveUid || isDemoUserRef.current) return;
    const nowMs = Date.now();
    pendingDirtyKeysRef.current.add(key);
    syncPendingDirtyListState();
    markCloudCommitPendingRef.current([key]);
    markLocalKeysDirtySync(effectiveUid, [key], nowMs);
    saveLocalDirtySliceSync(effectiveUid, key, val, nowMs);
    void saveDurableStateEntry(effectiveUid, key, val, true, nowMs);
  }, [syncPendingDirtyListState]);

  const handleSetProfileSync = useCallback((updater: React.SetStateAction<SPPGProfile>) => {
    const next = typeof updater === "function" ? updater(profileRef.current) : updater;
    profileRef.current = next;
    latestStateValuesRef.current.profile = next;
    persistDurableDirtyKey(userUidRef.current, "profile", next);
    setProfile(next);
  }, [persistDurableDirtyKey]);

  const handleSetSekolahPmSync = useCallback((updater: React.SetStateAction<SekolahPM[]>) => {
    const next = typeof updater === "function" ? updater(sekolahPMRef.current) : updater;
    sekolahPMRef.current = next;
    latestStateValuesRef.current.sekolah = next;
    persistDurableDirtyKey(userUidRef.current, "sekolah", next);
    setSekolahPM(next);
  }, [persistDurableDirtyKey]);

  const handleSetTigaBPmSync = useCallback((updater: React.SetStateAction<TigaBPM[]>) => {
    const next = typeof updater === "function" ? updater(tigaBPMRef.current) : updater;
    tigaBPMRef.current = next;
    latestStateValuesRef.current.tigab = next;
    persistDurableDirtyKey(userUidRef.current, "tigab", next);
    setTigaBPM(next);
  }, [persistDurableDirtyKey]);

  const handleSetMasterMenuSync = useCallback((updater: React.SetStateAction<MasterMenu>) => {
    const next = typeof updater === "function" ? updater(masterMenuRef.current) : updater;
    masterMenuRef.current = next;
    latestStateValuesRef.current.menu = next;
    persistDurableDirtyKey(userUidRef.current, "menu", next);
    if (activePlanningDateKeyRef.current) {
      markDatesModified([activePlanningDateKeyRef.current], "Menu");
    }
    setMasterMenu(next);
  }, [persistDurableDirtyKey, markDatesModified]);

  const handleSetCekGiziItemsSync = useCallback((updater: React.SetStateAction<any[]>) => {
    const next = typeof updater === "function" ? updater(cekGiziItemsRef.current) : updater;
    cekGiziItemsRef.current = next;
    latestStateValuesRef.current.cekGiziItems = next;
    persistDurableDirtyKey(userUidRef.current, "cekGiziItems", next);
    setCekGiziItems(next);
  }, [persistDurableDirtyKey]);

  const handleSetSavedPeriodsSync = useCallback((updater: React.SetStateAction<any[]>) => {
    const next = typeof updater === "function" ? updater(savedPeriodsRef.current) : updater;
    savedPeriodsRef.current = next;
    latestStateValuesRef.current.savedPeriods = compactSavedPeriodsForCloud(next);
    persistDurableDirtyKey(userUidRef.current, "savedPeriods", latestStateValuesRef.current.savedPeriods);
    setSavedPeriods(next);
  }, [persistDurableDirtyKey]);

  const handleSetDocArchivesSync = useCallback((updater: React.SetStateAction<SavedDocArchive[]>) => {
    const next = typeof updater === "function" ? updater(docArchivesRef.current) : updater;
    docArchivesRef.current = next;
    latestStateValuesRef.current.docArchives = compactDocArchivesForCloud(next);
    persistDurableDirtyKey(userUidRef.current, "docArchives", latestStateValuesRef.current.docArchives);
    setDocArchives(next);
  }, [persistDurableDirtyKey]);

  const handleSetTkpiListSync = useCallback((updater: React.SetStateAction<TKPIItem[]>) => {
    const next = typeof updater === "function" ? updater(tkpiListRef.current) : updater;
    tkpiListRef.current = next;
    // TKPI is a permanent bundled reference — never enqueue Firestore or Supabase cloud writes
    const customDelta =
      safeReadStorage("sisper_tkpi_cleared") === "true" && next.length === 0
        ? []
        : extractCustomTkpiDelta(next);
    safeWriteStorage("sisper_tkpi_list", JSON.stringify(customDelta));
    setTkpiList(next);
  }, []);

  const handleSetKopLine1Sync = useCallback((next: string) => {
    kopLine1Ref.current = next;
    latestStateValuesRef.current.kopLine1 = next;
    persistDurableDirtyKey(userUidRef.current, "kopLine1", next);
    setKopLine1(next);
  }, [persistDurableDirtyKey]);

  const handleSetKopLine2Sync = useCallback((next: string) => {
    kopLine2Ref.current = next;
    latestStateValuesRef.current.kopLine2 = next;
    persistDurableDirtyKey(userUidRef.current, "kopLine2", next);
    setKopLine2(next);
  }, [persistDurableDirtyKey]);

  const handleSetKopLine3Sync = useCallback((next: string) => {
    kopLine3Ref.current = next;
    latestStateValuesRef.current.kopLine3 = next;
    persistDurableDirtyKey(userUidRef.current, "kopLine3", next);
    setKopLine3(next);
  }, [persistDurableDirtyKey]);

  const handleSetKopLine4Sync = useCallback((next: string) => {
    kopLine4Ref.current = next;
    latestStateValuesRef.current.kopLine4 = next;
    persistDurableDirtyKey(userUidRef.current, "kopLine4", next);
    setKopLine4(next);
  }, [persistDurableDirtyKey]);

  const handleSetLeftLogoCropSync = useCallback((next: { top: number; bottom: number; left: number; right: number }) => {
    leftLogoCropRef.current = next;
    latestStateValuesRef.current.leftLogoCrop = next;
    persistDurableDirtyKey(userUidRef.current, "leftLogoCrop", next);
    setLeftLogoCrop(next);
  }, [persistDurableDirtyKey]);

  const handleSetRightLogoCropSync = useCallback((next: { top: number; bottom: number; left: number; right: number }) => {
    rightLogoCropRef.current = next;
    latestStateValuesRef.current.rightLogoCrop = next;
    persistDurableDirtyKey(userUidRef.current, "rightLogoCrop", next);
    setRightLogoCrop(next);
  }, [persistDurableDirtyKey]);

  const handleSetPaperSizeSync = useCallback((next: "A4" | "F4") => {
    paperSizeRef.current = next;
    latestStateValuesRef.current.paperSize = next;
    persistDurableDirtyKey(userUidRef.current, "paperSize", next);
    setPaperSize(next);
  }, [persistDurableDirtyKey]);

  const handleSetKopConfigSync = useCallback((next: UnifiedKopConfig) => {
    kopConfigRef.current = next;
    latestStateValuesRef.current.kopConfig = next;
    persistDurableDirtyKey(userUidRef.current, "kopConfig", next);
    setKopConfig(next);
  }, [persistDurableDirtyKey]);

  const handleSetBumbuPctSync = useCallback((next: number) => {
    bumbuPctRef.current = next;
    latestStateValuesRef.current.bumbuPct = next;
    persistDurableDirtyKey(userUidRef.current, "bumbuPct", next);
    setBumbuPct(next);
  }, [persistDurableDirtyKey]);

  const handleSetPmSettingsSync = useCallback((updater: React.SetStateAction<any>) => {
    const next = typeof updater === "function" ? updater(pmSettingsRef.current) : updater;
    pmSettingsRef.current = next;
    latestStateValuesRef.current.pmSettings = next;
    persistDurableDirtyKey(userUidRef.current, "pmSettings", next);
    setPmSettings(next);
  }, [persistDurableDirtyKey]);

  const handleSetIkssDataSync = useCallback((updater: React.SetStateAction<IkssDataState>) => {
    const next = typeof updater === "function" ? updater(ikssDataRef.current) : updater;
    ikssDataRef.current = next;
    latestStateValuesRef.current.ikssData = next;
    persistDurableDirtyKey(userUidRef.current, "ikssData", next);
    if (activePlanningDateKeyRef.current) {
      markDatesModified([activePlanningDateKeyRef.current], "IKSS");
    }
    setIkssData(next);
  }, [persistDurableDirtyKey, markDatesModified]);

  const handleSetSopDataSync = useCallback((updater: React.SetStateAction<SopDataState>) => {
    const next = typeof updater === "function" ? updater(sopDataRef.current) : updater;
    sopDataRef.current = next;
    latestStateValuesRef.current.sopData = next;
    persistDurableDirtyKey(userUidRef.current, "sopData", next);
    if (activePlanningDateKeyRef.current) {
      markDatesModified([activePlanningDateKeyRef.current], "SOP");
    }
    setSopData(next);
  }, [persistDurableDirtyKey, markDatesModified]);

  const handleFoodCostExtrasChangeSync = useCallback((next: FoodCostExtrasState) => {
    foodCostExtrasRef.current = next;
    latestStateValuesRef.current.foodCostExtras = next;
    persistDurableDirtyKey(userUidRef.current, "foodCostExtras", next);
    if (activePlanningDateKeyRef.current) {
      markDatesModified([activePlanningDateKeyRef.current], "Food Cost");
    }
    setFoodCostExtras(next);
  }, [persistDurableDirtyKey, markDatesModified]);

  const handleNotaDataChangeSync = useCallback((next: NotaDataState) => {
    notaDataRef.current = next;
    latestStateValuesRef.current.notaData = next;
    persistDurableDirtyKey(userUidRef.current, "notaData", next);
    if (activePlanningDateKeyRef.current) {
      markDatesModified([activePlanningDateKeyRef.current], "PO Bahan");
    }
    setNotaData(next);
  }, [persistDurableDirtyKey, markDatesModified]);

  const handleHandbookCoverChangeSync = useCallback((next: HandbookCoverState) => {
    handbookCoverRef.current = next;
    latestStateValuesRef.current.handbookCover = next;
    persistDurableDirtyKey(userUidRef.current, "handbookCover", next);
    setHandbookCover(next);
  }, [persistDurableDirtyKey]);

  const userHasCustomLeftLogoRef = React.useRef<boolean>(false);
  const userHasCustomRightLogoRef = React.useRef<boolean>(false);

  // Welcome banner auto-hide after 10 seconds on login
  const [showWelcomeBanner, setShowWelcomeBanner] = useState<boolean>(true);
  const [autoArchiveToast, setAutoArchiveToast] = useState<string | null>(null);
  const [autoArchiveToastTone, setAutoArchiveToastTone] = useState<NoticeTone>("success");
  const activeTabRef = React.useRef<string>(activeTab);
  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);
  const showGlobalToast = React.useCallback(
    (text: string, tone: NoticeTone = "success", durationMs = 3800) => {
      setAutoArchiveToastTone(tone);
      setAutoArchiveToast(text);
      if (durationMs > 0) {
        window.setTimeout(() => {
          setAutoArchiveToast((cur) => (cur === text ? null : cur));
        }, durationMs);
      }
    },
    []
  );

  const { 
    user, 
    userProfile,
    loading,
    isCloudActive,
    tabSyncWriterId,
    cloudCommitState,
    markCloudCommitPending,
    markCloudCommitLocalFastSaved,
    markCloudCommitBackupSaved,
    clearCloudCommitAuthExpired,
    commitWorkspaceTransaction,
    commitPartitionsTransaction,
    publishSyncMeta,
    loadStateFromCloud, 
    loadStateFromCloudDetailed,
    loadAllPartitionsFromCloud,
    loadSpecificPartitionsFromCloud,
    loadAllLegacyStatesFromCloud,
    signInWithGoogle,
    signInWithGoogleRedirect,
    cancelPendingGoogleSignIn,
    signOutUser,
    updateOwnProfileDetails,
    refreshUserProfile,
    authError,
    setAuthError,
    cloudSyncStatus,
    cloudSyncError,
    retryCloudRegistration,
    domainAuthInfo,
    recheckDomainAndSignIn,
    appCheckStatus,
    recheckAppCheckAndSignIn,
    isDemo,
    demoSecondsLeft,
    demoNotice,
    clearDemoNotice,
    loginDemoAccount,
    forceCancelLoading,
    resetStuckSession
  } = useAuth();

  const isDemoUser = Boolean(
    isDemo ||
    userProfile?.isDemo ||
    userProfile?.peran === "DEMO" ||
    user?.uid === "demo_user_5min"
  );
  userUidRef.current = user?.uid;
  isDemoUserRef.current = isDemoUser;

  // Authoritative tenant state is kept strictly in memory and resolved from the server (/api/tenant/context)
  const [activeTenant, setActiveTenant] = useState<TenantInfo | null>(null);
  const [tenantList, setTenantList] = useState<TenantInfo[]>([]);
  const [isTenantLoading, setIsTenantLoading] = useState<boolean>(false);
  markCloudCommitPendingRef.current = markCloudCommitPending;

  // Strict admin guarantee: ONLY syukriyusuf00@gmail.com gets Panel Admin visibility & access
  const isAdminUser = Boolean(
    !isDemoUser &&
      user &&
      isMainAdminEmail(user.email)
  );

  useEffect(() => {
    if ((activeTab === "admin" && !isAdminUser) || activeTab === "gmail") {
      setActiveTab("dashboard");
    }
  }, [activeTab, isAdminUser]);

  useEffect(() => {
    if (!user?.uid || isDemoUser) {
      setDateSyncMap({});
      return;
    }
    setDateSyncMap(readLocalDateSyncMap(user.uid));
  }, [user?.uid, isDemoUser]);

  const refreshBackupDbPublicStatus = useCallback(async () => {
    if (!user?.uid || isDemoUser) return;
    try {
      const tok = await getActiveFirebaseIdToken(false).catch(() => null);
      if (!tok) return;
      const res = await fetch("/api/backup-db/public-status", {
        method: "GET",
        headers: { Authorization: `Bearer ${tok}` },
        cache: "no-store",
      });
      if (!res.ok) return;
      const json = await res.json().catch(() => null);
      if (json?.ok) {
        setBackupDbStatus({
          provider: String(json.provider || "server_vault"),
          autoFailoverOnQuota: json.autoFailoverOnQuota !== false,
          autoBackfillPrimary: json.autoBackfillPrimary !== false,
          alwaysMirrorOnWrite: Boolean(json.alwaysMirrorOnWrite),
          payloadWarnKb: typeof json.payloadWarnKb === "number" ? json.payloadWarnKb : 700,
          externalConfigured: Boolean(json.externalConfigured),
          githubServerConfigured: Boolean(json.githubServerConfigured),
          lastBackupFailoverAtIso: json.lastBackupFailoverAtIso || null,
          lastExternalMirrorOk:
            json.lastExternalMirrorOk !== undefined ? json.lastExternalMirrorOk : null,
          neonServerConfigured: Boolean(json.neonServerConfigured),
          lastNeonMirrorOk:
            json.lastNeonMirrorOk !== undefined ? json.lastNeonMirrorOk : null,
          lastNeonMirrorAtIso: json.lastNeonMirrorAtIso || null,
          lastNeonMirrorError: json.lastNeonMirrorError || null,
        });
      }
    } catch {}
  }, [user?.uid, isDemoUser]);

  useEffect(() => {
    void refreshBackupDbPublicStatus();
  }, [refreshBackupDbPublicStatus]);

  // Automatic failover whenever browser localStorage fills up after pruning
  useEffect(() => {
    const onLocalStorageFull = () => {
      if (!userUidRef.current || isDemoUserRef.current) return;
      setCloudStatusMessage("Penyimpanan lokal penuh · Otomatis beralih ke Neon Console...");
      void flushPendingWorkspaceWritesRef.current?.({
        isLocalStorageFull: true,
      });
    };
    window.addEventListener("sisper:local-storage-full", onLocalStorageFull);
    return () => {
      window.removeEventListener("sisper:local-storage-full", onLocalStorageFull);
    };
  }, []);

  const [isCheckingAccessStatus, setIsCheckingAccessStatus] = useState(false);

  const resolveOnboardingStep = (
    p: SPPGProfile,
    isMainAdmin: boolean,
    isDemoAcct: boolean
  ): "sppg" | "penerima" | null => {
    if (isMainAdmin || isDemoAcct) return null;
    if (p.onboardingCompleted === true || p.onboardingStep === "done") return null;
    if (p.onboardingStep === "penerima") return "penerima";
    if (p.onboardingStep === "sppg") return "sppg";
    const hasAnyExistingIdentity = Boolean(
      p.namaLembaga?.trim() ||
        p.namaKepala?.trim() ||
        p.namaAhliGizi?.trim() ||
        p.alamat?.trim()
    );
    return hasAnyExistingIdentity ? null : "sppg";
  };

  const getDefaultTabForProfesi = (profesi?: string, peran?: string) => {
    if (peran === "ADMIN") return "dashboard";
    const p = (profesi || "").toLowerCase();
    if (p.includes("gizi") || p.includes("nutrisi")) return "dashboard";
    if (p.includes("keuangan") || p.includes("akuntan") || p.includes("bendahara") || p.includes("finance")) return "notalogistik";
    if (p.includes("chef") || p.includes("masak") || p.includes("koki") || p.includes("logistik")) return "menu";
    if (p.includes("kepala") || p.includes("pimpinan") || p.includes("manager") || p.includes("direktur")) return "sppg";
    if (p.includes("kesehatan") || p.includes("pengawas") || p.includes("lapangan")) return "penerima";
    return "dashboard";
  };

  // Google Email Sign-In & Waiting-for-ACC UI states
  const [isGoogleSigningIn, setIsGoogleSigningIn] = useState(false);
  const googleSignInClickLockRef = useRef(false);
  const [splashElapsedSec, setSplashElapsedSec] = useState(0);
  const [googleSignInElapsedSec, setGoogleSignInElapsedSec] = useState(0);
  const [isResettingSplashSession, setIsResettingSplashSession] = useState(false);
  const [isRecheckingDomain, setIsRecheckingDomain] = useState(false);
  const [domainCopied, setDomainCopied] = useState(false);
  const [isRecheckingAppCheck, setIsRecheckingAppCheck] = useState(false);
  const [showAppCheckKeyForm, setShowAppCheckKeyForm] = useState(false);
  const [appCheckSiteKeyInput, setAppCheckSiteKeyInput] = useState(() => getConfiguredAppCheckInfo().siteKey);
  const [appCheckProviderInput, setAppCheckProviderInput] = useState<AppCheckProviderType>(
    () => getConfiguredAppCheckInfo().providerType
  );
  const [todayIsoTick, setTodayIsoTick] = useState<string>(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
      now.getDate()
    ).padStart(2, "0")}`;
  });

  useEffect(() => {
    const syncTodayIso = () => {
      const now = new Date();
      const iso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
        now.getDate()
      ).padStart(2, "0")}`;
      setTodayIsoTick((prev) => (prev === iso ? prev : iso));
    };
    const timer = window.setInterval(syncTodayIso, 60_000);
    window.addEventListener("focus", syncTodayIso);
    document.addEventListener("visibilitychange", syncTodayIso);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", syncTodayIso);
      document.removeEventListener("visibilitychange", syncTodayIso);
    };
  }, []);

  // Track elapsed loading seconds so the splash screen never leaves users stranded
  useEffect(() => {
    if (!loading) {
      setSplashElapsedSec(0);
      return;
    }
    const timer = window.setInterval(() => {
      setSplashElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [loading]);

  // Track elapsed Google popup seconds so users can cancel cleanly if mobile/browser swallows popup close
  useEffect(() => {
    if (!isGoogleSigningIn) {
      setGoogleSignInElapsedSec(0);
      return;
    }
    const timer = window.setInterval(() => {
      setGoogleSignInElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isGoogleSigningIn]);

  // Global Active Running Calendar (synchronized across all worksheets)
  const [showGlobalScheduleBar, setShowGlobalScheduleBar] = useState<boolean>(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState<boolean>(false);
  const [activeCalendarDate, setActiveCalendarDate] = useState<string>(() => {
    const fromMenu = masterMenu?.scheduleConfig?.startDate;
    if (fromMenu && /^\d{4}-\d{2}-\d{2}$/.test(fromMenu)) return fromMenu;
    const fromProfile = (profile?.periodeDates || []).find((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
    return fromProfile || todayIsoTick;
  });
  const autoAlignedSessionKeyRef = useRef<string | null>(null);
  const lastAutoTokenRefreshAtRef = useRef<number>(0);

  useEffect(() => {
    if (!isMobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsMobileMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isMobileMenuOpen]);

  useEffect(() => {
    const validDates = (profile?.periodeDates || []).filter((d) =>
      /^\d{4}-\d{2}-\d{2}$/.test(d)
    );
    const synced =
      (masterMenu?.scheduleConfig?.startDate &&
      /^\d{4}-\d{2}-\d{2}$/.test(masterMenu.scheduleConfig.startDate)
        ? masterMenu.scheduleConfig.startDate
        : "") ||
      validDates[0] ||
      "";
    if (synced) {
      setActiveCalendarDate((prev) => {
        if (prev && validDates.includes(prev)) return prev;
        return prev === synced ? prev : synced;
      });
    }
  }, [masterMenu?.scheduleConfig?.startDate, profile?.periodeDates]);

  const [activePlanningDay, setActivePlanningDay] = useState<number>(() =>
    findCurrentPlanningDay(profile?.periodeDates, todayIsoTick)
  );
  const [activeTabWorksheetChoices, setActiveTabWorksheetChoices] = useState<WorksheetChoiceItem[]>([]);
  const lastChoicesSigRef = useRef<string>("");
  const handleWorksheetChoicesChange = useCallback((choices: WorksheetChoiceItem[]) => {
    const sig = JSON.stringify(choices || []);
    if (sig === lastChoicesSigRef.current) return;
    lastChoicesSigRef.current = sig;
    setActiveTabWorksheetChoices(choices || []);
  }, []);
  useEffect(() => {
    lastChoicesSigRef.current = "";
    setActiveTabWorksheetChoices([]);
    setIsMobileMenuOpen(false);
  }, [activeTab]);
  const handleSelectWorksheetChoice = useCallback((choice: WorksheetChoiceItem) => {
    try {
      window.dispatchEvent(
        new CustomEvent("sisper:select-worksheet-choice", {
          detail: { id: choice.id },
        })
      );
    } catch {}
    if (choice.targetDomId) {
      setTimeout(() => {
        const el = document.getElementById(choice.targetDomId!);
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      }, 60);
    }
  }, []);

  const [isCloudLoading, setIsCloudLoading] = useState(false);
  const [isManualSyncing, setIsManualSyncing] = useState(false);
  const [loadedCloudUid, setLoadedCloudUid] = useState<string | null>(null);
  loadedCloudUidRef.current = loadedCloudUid;
  const [cloudStatusMessage, setCloudStatusMessage] = useState<string>("Mode Lokal");
  const [durableVaultStats, setDurableVaultStats] = useState<DurableVaultStats | null>(null);
  const refreshDurableVaultStats = useCallback(async (uidOverride?: string | null) => {
    const targetUid = uidOverride ?? user?.uid;
    if (!targetUid || isDemoUser) return;
    try {
      const stats = await getDurableVaultStats(targetUid);
      setDurableVaultStats(stats);
    } catch {}
  }, [user?.uid, isDemoUser]);
  useEffect(() => {
    if (!user?.uid || isDemoUser || loadedCloudUid !== user.uid) return;
    void refreshDurableVaultStats(user.uid);
  }, [user?.uid, isDemoUser, loadedCloudUid, refreshDurableVaultStats]);

  const registeredNeonUidRef = useRef<string | null>(null);
  useEffect(() => {
    if (!user?.uid || isDemoUser || !user.email) return;
    if (registeredNeonUidRef.current === user.uid) return;
    registeredNeonUidRef.current = user.uid;
    void getActiveFirebaseIdToken(false)
      .then((tok) => {
        if (!tok) return;
        return fetch("/api/neon/register-user", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${tok}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            email: user.email,
            displayName: user.displayName || userProfile?.namaLengkap || profileRef.current.namaKepala || "",
            namaSppg: profileRef.current.namaLembaga || userProfile?.namaSPPG || "",
          }),
        });
      })
      .catch(() => {});
  }, [user?.uid, user?.email, user?.displayName, isDemoUser, userProfile?.namaLengkap, userProfile?.namaSPPG]);

  const supabaseSyncState: SupabaseSyncState | undefined = undefined;

  const isMainAdminAccount = Boolean(
    !isDemoUser &&
      user &&
      isMainAdminEmail(user.email)
  );

  // Auto-hide Welcome Banner 10 seconds after login
  useEffect(() => {
    if (!user?.uid) {
      setShowWelcomeBanner(false);
      return;
    }
    setShowWelcomeBanner(true);
    const hideTimer = setTimeout(() => {
      setShowWelcomeBanner(false);
    }, 10000);
    return () => clearTimeout(hideTimer);
  }, [user?.uid]);

  // Clean up redundant legacy storage bloat (e.g. duplicated 1,146 static TKPI rows) once on mount
  useEffect(() => {
    cleanupLegacyLocalStorageBloat(undefined, (items) => extractCustomTkpiDelta(items as TKPIItem[]));
  }, []);

  // Real-time Global Logo subscription (TKPI 2020 is permanently bundled — zero Firestore reads!)
  useEffect(() => {
    const logoDocRef = doc(db, "configs", "app_logo");
    const unsubscribeLogo = onSnapshot(logoDocRef, (snap) => {
      const data = snap.exists() ? snap.data() : null;
      const hasCurrentSchema = Boolean(data && (data.schemaVersion ?? 0) >= GLOBAL_LOGO_SCHEMA_VERSION);
      const primaryLogo = hasCurrentSchema
        ? normalizeAppLogoUrl(data?.url)
        : DEFAULT_FALLBACK_LOGO;

      // Update ONLY the global app brand logo (Header & Login) — NEVER overwrite per-user Profil SPPG KOP logos
      setGlobalAppLogo(primaryLogo);
      safeWriteStorage("sisper_global_app_logo", primaryLogo);
      safeWriteStorage(GLOBAL_LOGO_VERSION_KEY, String(GLOBAL_LOGO_SCHEMA_VERSION));
    }, (error) => {
      console.warn("Gagal berlangganan logo global dari awan:", error);
    });

    return () => {
      unsubscribeLogo();
    };
  }, []);

  const resetWorksheetStateToEmpty = useCallback((opts?: { keepTabChosen?: boolean }) => {
    clearCloudPayloadCacheForUser();
    lastBaselineUidRef.current = null;
    lastHydratedCloudUidRef.current = null;
    loadedCloudUidRef.current = null;
    retryAttemptRef.current = 0;
    syncedBaselineRef.current = {};
    syncedPartitionBaselineRef.current = {};
    syncedServerPartitionBaselineRef.current = {};
    cloudHydratedSnapshotBaselineRef.current = null;
    pendingDirtyKeysRef.current.clear();
    syncPendingDirtyListState();
    setLoadedCloudUid(null);
    setServerBackupUpdatedAtMs(0);
    setCloudStatusMessage("Mode Lokal");
    if (!opts?.keepTabChosen) {
      try {
        sessionStorage.removeItem("sisper_user_tab_chosen");
      } catch {}
    }
    setProfile(EMPTY_SPPG_PROFILE);
    profileRef.current = EMPTY_SPPG_PROFILE;
    setSekolahPM(EMPTY_SEKOLAH_PM);
    sekolahPMRef.current = EMPTY_SEKOLAH_PM;
    setTigaBPM(EMPTY_TIGAB_PM);
    tigaBPMRef.current = EMPTY_TIGAB_PM;
    setHarianPM(EMPTY_HARIAN_PM);
    harianPMRef.current = EMPTY_HARIAN_PM;
    setHarianPmByDate({});
    harianPmByDateRef.current = {};
    setMasterMenu(EMPTY_MASTER_MENU);
    masterMenuRef.current = EMPTY_MASTER_MENU;
    setFoodCostDays(EMPTY_FOOD_COST_DAYS);
    foodCostDaysRef.current = EMPTY_FOOD_COST_DAYS;
    setFoodCostByDate({});
    foodCostByDateRef.current = {};
    setTkpiList(INITIAL_TKPI_DATABASE);
    tkpiListRef.current = INITIAL_TKPI_DATABASE;
    setKopLine1("BADAN GIZI NASIONAL");
    kopLine1Ref.current = "BADAN GIZI NASIONAL";
    setKopLine2("SATUAN PELAYANAN PEMENUHAN GIZI");
    kopLine2Ref.current = "SATUAN PELAYANAN PEMENUHAN GIZI";
    setKopLine3("");
    kopLine3Ref.current = "";
    setKopLine4("");
    kopLine4Ref.current = "";
    userHasCustomLeftLogoRef.current = false;
    userHasCustomRightLogoRef.current = false;
    setCustomLogo("");
    setKopLeftLogo("");
    setKopRightLogo("");
    setKopConfig(DEFAULT_UNIFIED_KOP_CONFIG);
    kopConfigRef.current = DEFAULT_UNIFIED_KOP_CONFIG;
    setBumbuPct(10);
    bumbuPctRef.current = 10;
    setIkssData(DEFAULT_IKSS_STATE);
    ikssDataRef.current = DEFAULT_IKSS_STATE;
    setSopData(DEFAULT_SOP_STATE);
    sopDataRef.current = DEFAULT_SOP_STATE;
    setFoodCostExtras({});
    foodCostExtrasRef.current = {};
    setNotaData({});
    notaDataRef.current = {};
    setHandbookCover(null);
    handbookCoverRef.current = null;
    setCekGiziItems([]);
    cekGiziItemsRef.current = [];
    setSavedPeriods([]);
    savedPeriodsRef.current = [];
    setDocArchives([]);
    docArchivesRef.current = [];
    const defaultPmSettings = {
      porsiKecilHarga: 8000,
      porsiBesarHarga: 10000,
      porsiKecilSasaranIds: ["tk_paud_lb", "sd_kelas_1_3", "anak_balita", "anak_balita_13_59", "balita_6_11", "sampel"],
      porsiBesarSasaranIds: ["sd_kelas_4_6", "smp_mts_smplb", "sma_smk_ma", "pendidik", "tenaga_kependidikan", "ibu_hamil", "ibu_menyusui", "sampel"],
    };
    setPmSettings(defaultPmSettings);
    pmSettingsRef.current = defaultPmSettings;
    clearPerUserWorksheetStorage();
  }, [syncPendingDirtyListState]);

  // Tenant State Loader: strict empty isolation for every new user & demo separation
  useEffect(() => {
    let cancelled = false;

    if (loading) {
      return;
    }

    if (user && isDemoUser) {
      setLoadedCloudUid(null);
      setIsCloudLoading(false);
      setCloudStatusMessage("Mode Demo 5 Menit (Lokal)");
      if (localStorage.getItem("sisper_demo_just_logged_in") === "true") {
        localStorage.removeItem("sisper_demo_just_logged_in");
        safeWriteStorage("sisper_loaded_uid", user.uid);
        setProfile(INITIAL_SPPG_PROFILE);
        setSekolahPM(INITIAL_SEKOLAH_PM);
        setTigaBPM(INITIAL_TIGAB_PM);
        setHarianPM(INITIAL_HARIAN_PM);
        harianPMRef.current = INITIAL_HARIAN_PM;
        setMasterMenu(INITIAL_MASTER_MENU);
        setFoodCostDays(INITIAL_FOOD_COST_DAYS);
        foodCostDaysRef.current = INITIAL_FOOD_COST_DAYS;
        const demoDates = INITIAL_SPPG_PROFILE.periodeDates || [];
        const demoPmPool = snapshotHarianPmToPool({}, INITIAL_HARIAN_PM, demoDates);
        const demoFcPool = snapshotFoodCostToPool({}, INITIAL_FOOD_COST_DAYS, demoDates);
        setHarianPmByDate(demoPmPool);
        harianPmByDateRef.current = demoPmPool;
        setFoodCostByDate(demoFcPool);
        foodCostByDateRef.current = demoFcPool;
        setTkpiList(INITIAL_TKPI_DATABASE);
        setKopLine1("BADAN GIZI NASIONAL");
        setKopLine2("SATUAN PELAYANAN PEMENUHAN GIZI");
        setKopLine3("SPPG DEMO PERENCANAAN GIZI");
        setKopLine4("Alamat : Lingkungan Simulasi Sistem SISPERMBG");
        setCekGiziItems([
          { id: "item_1", namaMenu: "Menu Uji Coba", tkpiId: "beras_giling", berat: 80, urt: "1 piring" },
          { id: "item_2", namaMenu: "Menu Uji Coba", tkpiId: "daging_ayam_tanpa_kulit", berat: 60, urt: "1 potong" },
          { id: "item_3", namaMenu: "Menu Uji Coba", tkpiId: "wortel_segar", berat: 30, urt: "1/2 gelas" }
        ]);
        setSavedPeriods([]);
        setDocArchives([]);
        setActiveTab("dashboard");
      }
      return;
    }

    if (user) {
      if (!isMainAdminAccount && userProfile === null) {
        return;
      }
      const canAccessWorkspace = isMainAdminAccount || isWithinUserAccessWindow(userProfile);
      if (!canAccessWorkspace) {
        resetWorksheetStateToEmpty({ keepTabChosen: true });
        return;
      }

      // Guard against blowing away or re-hydrating active edits on background profile ticks for the same UID
      if (lastHydratedCloudUidRef.current === user.uid && loadedCloudUidRef.current === user.uid) {
        return;
      }

      const prevLoadedUid = localStorage.getItem("sisper_loaded_uid");
      if (prevLoadedUid && prevLoadedUid !== user.uid) {
        clearPerUserWorksheetStorage();
      }

      const loadAllCloudData = async () => {
        setLoadedCloudUid(null);
        loadedCloudUidRef.current = null;
        lastBaselineUidRef.current = null;
        handledMetaNoncesRef.current.clear();
        lastRemoteMetaServerTimeRef.current = 0;
        setIsCloudLoading(true);
        setCloudStatusMessage("Sinkronisasi Awan...");
        try {
          const localVault = readLocalUserVault(user.uid);
          const localDirtyJournal = readLocalDirtyJournal(user.uid);
          const [durableVaultResult, idToken] = await Promise.all([
            readDurableVault(user.uid),
            getActiveFirebaseIdToken(false).catch(() => null),
          ]);
          const loadOpts = { idToken };

          let serverBackupFailed = false;
          const fetchServerBackupForLogin = async (): Promise<{
            workspace?: UserWorkspaceSnapshot;
            updatedAtMs?: number;
          } | null> => {
            if (!idToken) return null;

            const readBackupRelay = async (): Promise<{
              workspace?: UserWorkspaceSnapshot;
              updatedAtMs?: number;
            } | null> => {
              if (isServerBackupEndpointUnavailable("/api/backup/user")) return null;
              const ac = new AbortController();
              const t = setTimeout(() => ac.abort(), 12000);
              try {
                const r = await fetch(`/api/backup/user?uid=${encodeURIComponent(user.uid)}`, {
                  method: "GET",
                  headers: { Authorization: `Bearer ${idToken}` },
                  cache: "no-store",
                  signal: ac.signal,
                });
                const ct = r.headers.get("content-type") || "";
                if (r.ok && ct.includes("application/json")) {
                  const j = await r.json().catch(() => null);
                  if (j?.ok && j?.backup?.workspace && hasMeaningfulWorkspaceData(j.backup.workspace)) {
                    return j.backup;
                  }
                  if (j?.neonTimedOut || (j?.neonServerConfigured && j?.neonPullOk === false)) {
                    serverBackupFailed = true;
                  }
                } else if (!r.ok && r.status !== 404) {
                  serverBackupFailed = true;
                }
              } catch {
                serverBackupFailed = true;
              } finally {
                clearTimeout(t);
              }
              return null;
            };

            const readNeonWorkspace = async (): Promise<{
              workspace?: UserWorkspaceSnapshot;
              updatedAtMs?: number;
            } | null> => {
              const acNeon = new AbortController();
              const tNeon = setTimeout(() => acNeon.abort(), 12000);
              try {
                const nr = await fetch("/api/neon/load-workspace", {
                  method: "GET",
                  headers: { Authorization: `Bearer ${idToken}` },
                  cache: "no-store",
                  signal: acNeon.signal,
                });
                const nct = nr.headers.get("content-type") || "";
                if (nr.ok && nct.includes("application/json")) {
                  const nj = await nr.json().catch(() => null);
                  if (nj?.ok && Array.isArray(nj.partitions) && nj.partitions.length > 0) {
                    const parsedParts: StoragePartitionRecord[] = [];
                    let maxNeonMs = 0;
                    for (const p of nj.partitions) {
                      const ts = Date.parse(String(p?.updatedAt || ""));
                      if (Number.isFinite(ts) && ts > maxNeonMs) maxNeonMs = ts;
                      try {
                        parsedParts.push({
                          partitionId: String(p.partitionId || ""),
                          panel: p.panel,
                          kind: p.kind === "panel_date" || p.kind === "panel_item" ? p.kind : "panel_base",
                          ...(p.dateKey ? { dateKey: String(p.dateKey) } : {}),
                          relativePath: "",
                          data: typeof p.data === "string" ? JSON.parse(p.data) : p.data,
                        });
                      } catch {}
                    }
                    if (parsedParts.length > 0) {
                      const ws = reassembleWorkspaceFromPartitions(parsedParts, {
                        uid: user.uid,
                        email: user.email || "",
                        updatedAtMs: maxNeonMs || Date.now(),
                      });
                      if (hasMeaningfulWorkspaceData(ws)) {
                        return { workspace: ws, updatedAtMs: maxNeonMs || Date.now() };
                      }
                    }
                  }
                } else if (!nr.ok && nr.status !== 404) {
                  serverBackupFailed = true;
                }
              } catch {
                serverBackupFailed = true;
              } finally {
                clearTimeout(tNeon);
              }
              return null;
            };

            // Pull BOTH /api/backup/user and /api/neon/load-workspace in parallel so partial cache never masks any panel in Neon
            const [relayRes, neonRes] = await Promise.all([readBackupRelay(), readNeonWorkspace()]);
            const baseDef = isMainAdminAccount ? INITIAL_SPPG_PROFILE : EMPTY_SPPG_PROFILE;
            if (neonRes?.workspace && relayRes?.workspace) {
              serverBackupFailed = false;
              const merged = nonDestructiveMergeWorkspaces(
                { ...neonRes.workspace, uid: user.uid, email: user.email || "" },
                { ...relayRes.workspace, uid: user.uid, email: user.email || "" },
                baseDef,
                { authoritativeCurrent: false }
              );
              const maxMs = Math.max(Number(neonRes.updatedAtMs) || 0, Number(relayRes.updatedAtMs) || 0);
              return { workspace: merged, updatedAtMs: maxMs || Date.now() };
            }
            if (neonRes?.workspace) {
              serverBackupFailed = false;
              return neonRes;
            }
            if (relayRes?.workspace) {
              return relayRes;
            }
            return null;
          };

          const serverBackupPromise = fetchServerBackupForLogin();

          const [
            partitionsRes,
            legacyStatesRes,
            globalLogoSnap,
            serverBackupRecord,
          ] = await Promise.all([
            loadAllPartitionsFromCloud(loadOpts),
            loadAllLegacyStatesFromCloud(loadOpts),
            getDoc(doc(db, "configs", "app_logo")).catch(() => null),
            serverBackupPromise,
          ]);

          if (cancelled) return;

          // Extract __sync_meta from legacy states collection list (or fallback single read if list errored)
          const rawSyncMetaDoc = legacyStatesRes.docs.find(
            (d) => (d.stateKey || d.id) === "__sync_meta"
          );
          if (rawSyncMetaDoc?.data) {
            try {
              const parsedMeta =
                typeof rawSyncMetaDoc.data === "string"
                  ? JSON.parse(rawSyncMetaDoc.data)
                  : rawSyncMetaDoc.data;
              if (parsedMeta?.metaNonce) {
                handledMetaNoncesRef.current.add(String(parsedMeta.metaNonce));
              }
              const metaTs = rawSyncMetaDoc._updateTime
                ? new Date(rawSyncMetaDoc._updateTime).getTime() || 0
                : 0;
              if (metaTs > 0) {
                lastRemoteMetaServerTimeRef.current = Math.max(
                  lastRemoteMetaServerTimeRef.current,
                  metaTs
                );
              }
            } catch {}
          } else if (legacyStatesRes.status === "error") {
            const rSyncMeta = await loadStateFromCloudDetailed("__sync_meta", loadOpts);
            if (rSyncMeta.status === "found" && rSyncMeta.data && typeof rSyncMeta.data === "object") {
              if (rSyncMeta.data.metaNonce) {
                handledMetaNoncesRef.current.add(String(rSyncMeta.data.metaNonce));
              }
              if (rSyncMeta.serverUpdateTimeMs) {
                lastRemoteMetaServerTimeRef.current = Math.max(
                  lastRemoteMetaServerTimeRef.current,
                  rSyncMeta.serverUpdateTimeMs
                );
              }
            }
          }

          const decodedLegacy = decodeStateRecordMapToWorkspace(legacyStatesRes.docs);
          const legacyWs = decodedLegacy.workspace;
          const legacyKeySet = new Set(decodedLegacy.stateKeysFound);

          const partitionedWs =
            partitionsRes.partitions.length > 0
              ? reassembleWorkspaceFromPartitions(partitionsRes.partitions, {
                  uid: user.uid,
                  email: user.email || "",
                  updatedAtMs: partitionsRes.maxUpdatedAtMs,
                })
              : null;

          const baseProfileDefault = isMainAdminAccount ? INITIAL_SPPG_PROFILE : EMPTY_SPPG_PROFILE;
          const hasPartitionsOnCloud =
            partitionsRes.status === "found" && partitionsRes.partitions.length > 0;

          const mergedCloudWs: UserWorkspaceSnapshot = partitionedWs
            ? hasMeaningfulWorkspaceData(legacyWs)
              ? nonDestructiveMergeWorkspaces(
                  { ...partitionedWs, uid: user.uid, email: user.email || "" },
                  { ...legacyWs, uid: user.uid, email: user.email || "" },
                  baseProfileDefault,
                  {
                    authoritativeCurrent:
                      partitionsRes.maxUpdatedAtMs >= legacyStatesRes.maxUpdatedAtMs,
                  }
                )
              : partitionedWs
            : legacyWs;

          const anyCloudErrors =
            partitionsRes.status === "error" && legacyStatesRes.status === "error";
          const erroredKeySet = new Set<string>(
            anyCloudErrors ? ["profile", "harianPM", "harianPmByDate", "menu", "foodCost", "foodCostByDate", "ikssData", "sopData", "notaData"] : []
          );
          const maxCloudUpdatedAtMs = Math.max(
            partitionsRes.maxUpdatedAtMs || 0,
            legacyStatesRes.maxUpdatedAtMs || 0
          );

          const cloudProfile = mergedCloudWs.profile;
          const cloudSekolah = mergedCloudWs.sekolah;
          const cloudTigab = mergedCloudWs.tigab;
          const cloudHarianPM = mergedCloudWs.harianPM;
          const cloudHarianPmByDate = mergedCloudWs.harianPmByDate;
          const cloudMenu = mergedCloudWs.menu;
          const cloudFoodCost = mergedCloudWs.foodCost;
          const cloudFoodCostByDate = mergedCloudWs.foodCostByDate;
          const cloudKopLine1 = mergedCloudWs.kopLine1;
          const cloudKopLine2 = mergedCloudWs.kopLine2;
          const cloudKopLine3 = mergedCloudWs.kopLine3;
          const cloudKopLine4 = mergedCloudWs.kopLine4;
          const cloudCekGiziItems = mergedCloudWs.cekGiziItems;
          const cloudSavedPeriods = mergedCloudWs.savedPeriods;
          const cloudDocArchives = mergedCloudWs.docArchives;
          const cloudPmSettings = mergedCloudWs.pmSettings;
          const cloudKopConfig = mergedCloudWs.kopConfig;
          const cloudKopLeftLogo = mergedCloudWs.kopLeftLogo;
          const cloudKopRightLogo = mergedCloudWs.kopRightLogo;
          const cloudLeftLogoCrop = mergedCloudWs.leftLogoCrop;
          const cloudRightLogoCrop = mergedCloudWs.rightLogoCrop;
          const cloudPaperSize = mergedCloudWs.paperSize;
          const cloudBumbuPct = mergedCloudWs.bumbuPct;
          const cloudIkssData = mergedCloudWs.ikssData;
          const cloudSopData = mergedCloudWs.sopData;
          const cloudFoodCostExtras = mergedCloudWs.foodCostExtras;
          const cloudNotaData = mergedCloudWs.notaData;
          const cloudHandbookCover = mergedCloudWs.handbookCover;

          // Apply Admin-controlled Global App Brand Logo strictly for Header & Login screen (independent of SPPG KOP logos)
          const logoData = globalLogoSnap && globalLogoSnap.exists() ? globalLogoSnap.data() : null;
          const hasCurrentLogoSchema = Boolean(
            logoData && (logoData.schemaVersion ?? 0) >= GLOBAL_LOGO_SCHEMA_VERSION
          );
          const primaryLogo = hasCurrentLogoSchema
            ? normalizeAppLogoUrl(logoData?.url)
            : DEFAULT_FALLBACK_LOGO;

          setGlobalAppLogo(primaryLogo);
          safeWriteStorage("sisper_global_app_logo", primaryLogo);
          safeWriteStorage(GLOBAL_LOGO_VERSION_KEY, String(GLOBAL_LOGO_SCHEMA_VERSION));

          if (!hasCurrentLogoSchema && isAdminUser) {
            setDoc(
              doc(db, "configs", "app_logo"),
              {
                url: DEFAULT_FALLBACK_LOGO,
                schemaVersion: GLOBAL_LOGO_SCHEMA_VERSION,
                updatedBy: user.email || "Admin SISPERMBG",
                updatedAt: new Date().toISOString(),
              },
              { merge: true }
            ).catch((err) => {
              console.warn("Gagal menyinkronkan standar logo aplikasi global:", err);
            });
          }

          const defaultPmSettingsObj = {
            porsiKecilHarga: 8000,
            porsiBesarHarga: 10000,
            porsiKecilSasaranIds: ["tk_paud_lb", "sd_kelas_1_3", "anak_balita", "anak_balita_13_59", "balita_6_11", "sampel"],
            porsiBesarSasaranIds: ["sd_kelas_4_6", "smp_mts_smplb", "sma_smk_ma", "pendidik", "tenaga_kependidikan", "ibu_hamil", "ibu_menyusui", "sampel"]
          };

          // TKPI 2020 is permanently bundled in the app as a shared zero-quota reference (never fetched from Firestore/Supabase)
          let resolvedTkpi: TKPIItem[] = INITIAL_TKPI_DATABASE;
          try {
            if (safeReadStorage("sisper_tkpi_cleared") === "true") {
              resolvedTkpi = [];
            } else {
              const localCustomRaw = safeReadStorage("sisper_tkpi_list");
              if (localCustomRaw) {
                const parsedLocal = JSON.parse(localCustomRaw);
                if (Array.isArray(parsedLocal) && parsedLocal.length > 0) {
                  resolvedTkpi = mergeWithTkpi2020(parsedLocal);
                }
              }
            }
          } catch {}

          const cloudSnapshot: UserWorkspaceSnapshot = {
            schemaVersion: WORKSPACE_SCHEMA_VERSION,
            uid: user.uid,
            email: user.email || "",
            updatedAtMs: maxCloudUpdatedAtMs,
            profile: mergeProfileSafe(baseProfileDefault, cloudProfile),
            sekolah: Array.isArray(cloudSekolah)
              ? cloudSekolah
              : isMainAdminAccount
              ? INITIAL_SEKOLAH_PM
              : EMPTY_SEKOLAH_PM,
            tigab: Array.isArray(cloudTigab)
              ? cloudTigab
              : isMainAdminAccount
              ? INITIAL_TIGAB_PM
              : EMPTY_TIGAB_PM,
            harianPM: cloudHarianPM
              ? normalizeHarianPM(cloudHarianPM)
              : isMainAdminAccount
              ? INITIAL_HARIAN_PM
              : EMPTY_HARIAN_PM,
            harianPmByDate:
              cloudHarianPmByDate && typeof cloudHarianPmByDate === "object"
                ? cloudHarianPmByDate
                : undefined,
            menu: cloudMenu || EMPTY_MASTER_MENU,
            foodCost: Array.isArray(cloudFoodCost)
              ? cloudFoodCost
              : isMainAdminAccount
              ? INITIAL_FOOD_COST_DAYS
              : EMPTY_FOOD_COST_DAYS,
            foodCostByDate:
              cloudFoodCostByDate && typeof cloudFoodCostByDate === "object"
                ? cloudFoodCostByDate
                : undefined,
            tkpi: resolvedTkpi,
            kopLine1: cloudKopLine1 || "BADAN GIZI NASIONAL",
            kopLine2: cloudKopLine2 || "SATUAN PELAYANAN PEMENUHAN GIZI",
            kopLine3:
              cloudKopLine3 !== null && cloudKopLine3 !== undefined
                ? cloudKopLine3
                : isMainAdminAccount
                ? "SPPG MUNA BARAT SAWERIGADI ONDOKE"
                : "",
            kopLine4:
              cloudKopLine4 !== null && cloudKopLine4 !== undefined
                ? cloudKopLine4
                : isMainAdminAccount
                ? "Alamat : Jln. Poros Lagadi-Tondasi, Desa Ondoke, Kec. Sawerigadi, Kab. Muna Barat"
                : "",
            kopLeftLogo:
              typeof cloudKopLeftLogo === "string" ? sanitizeKopLogoUrl(cloudKopLeftLogo) : "",
            kopRightLogo:
              typeof cloudKopRightLogo === "string" ? sanitizeKopLogoUrl(cloudKopRightLogo) : "",
            leftLogoCrop: normalizeLogoCrop(cloudLeftLogoCrop),
            rightLogoCrop: normalizeLogoCrop(cloudRightLogoCrop),
            paperSize: cloudPaperSize === "F4" ? "F4" : "A4",
            cekGiziItems: Array.isArray(cloudCekGiziItems)
              ? cloudCekGiziItems
              : isMainAdminAccount
              ? [
                  { id: "item_1", namaMenu: "Menu Uji Coba", tkpiId: "beras_giling", berat: 80, urt: "1 piring" },
                  { id: "item_2", namaMenu: "Menu Uji Coba", tkpiId: "daging_ayam_tanpa_kulit", berat: 60, urt: "1 potong" },
                  { id: "item_3", namaMenu: "Menu Uji Coba", tkpiId: "wortel_segar", berat: 30, urt: "1/2 gelas" }
                ]
              : [],
            savedPeriods: Array.isArray(cloudSavedPeriods) ? cloudSavedPeriods : [],
            docArchives: Array.isArray(cloudDocArchives) ? cloudDocArchives : [],
            pmSettings: cloudPmSettings || defaultPmSettingsObj,
            kopConfig: mergeKopConfigSafe(cloudKopConfig),
            bumbuPct:
              cloudBumbuPct !== null && cloudBumbuPct !== undefined && Number.isFinite(Number(cloudBumbuPct))
                ? Math.max(0, Number(cloudBumbuPct))
                : 10,
            ikssData:
              cloudIkssData && typeof cloudIkssData === "object"
                ? {
                    ...DEFAULT_IKSS_STATE,
                    ...cloudIkssData,
                    photos:
                      cloudIkssData.photos && typeof cloudIkssData.photos === "object"
                        ? cloudIkssData.photos
                        : {},
                  }
                : DEFAULT_IKSS_STATE,
            sopData:
              cloudSopData && typeof cloudSopData === "object"
                ? { ...DEFAULT_SOP_STATE, ...cloudSopData }
                : DEFAULT_SOP_STATE,
            foodCostExtras:
              cloudFoodCostExtras && typeof cloudFoodCostExtras === "object"
                ? cloudFoodCostExtras
                : undefined,
            notaData:
              cloudNotaData && typeof cloudNotaData === "object"
                ? cloudNotaData
                : undefined,
            handbookCover: cloudHandbookCover || undefined,
          };

          const cloudKeyStatusMap = new Map<string, "found" | "missing" | "error">();
          [
            "profile",
            "sekolah",
            "tigab",
            "harianPM",
            "harianPmByDate",
            "menu",
            "foodCost",
            "foodCostByDate",
            "kopLine1",
            "kopLine2",
            "kopLine3",
            "kopLine4",
            "cekGiziItems",
            "savedPeriods",
            "docArchives",
            "pmSettings",
            "kopConfig",
            "kopLeftLogo",
            "kopRightLogo",
            "leftLogoCrop",
            "rightLogoCrop",
            "paperSize",
            "bumbuPct",
            "ikssData",
            "sopData",
            "foodCostExtras",
            "notaData",
            "handbookCover",
          ].forEach((k) => {
            const hasInMerged = (mergedCloudWs as any)[k] !== undefined || legacyKeySet.has(k);
            cloudKeyStatusMap.set(
              k,
              anyCloudErrors && !hasInMerged ? "error" : hasInMerged ? "found" : "missing"
            );
          });

          const isRecoverableKeyPayload = (key: string, candidate: any): boolean => {
            if (candidate === undefined || candidate === null) return false;
            if (["profile", "sekolah", "tigab", "harianPM", "menu", "foodCost"].includes(key)) {
              return hasMeaningfulWorkspaceData({ [key]: candidate } as Partial<UserWorkspaceSnapshot>);
            }
            if (key === "harianPmByDate" || key === "foodCostByDate" || key === "foodCostExtras" || key === "notaData") {
              return typeof candidate === "object" && !Array.isArray(candidate) && Object.keys(candidate).length > 0;
            }
            if (key === "sopData") {
              if (typeof candidate !== "object") return false;
              const s = candidate as SopDataState;
              return Boolean(
                Object.keys(s.organoleptikByDate || {}).length > 0 ||
                  Object.keys(s.pemorsianByDate || {}).length > 0 ||
                  Object.keys(s.sampelByDate || {}).length > 0 ||
                  Object.keys(s.penyimpananByDate || {}).length > 0 ||
                  Object.keys(s.suhuMasakByDate || {}).length > 0 ||
                  Object.keys(s.suhuOmprengByDate || {}).length > 0 ||
                  Object.keys(s.pendinginanByDate || {}).length > 0 ||
                  Object.keys(s.organoleptikMeta || {}).length > 0 ||
                  Object.keys(s.sampelTeams || {}).length > 0
              );
            }
            if (key === "ikssData") {
              if (typeof candidate !== "object") return false;
              const ik = candidate as IkssDataState;
              return Boolean(
                Object.keys(ik.photos || {}).length > 0 ||
                  Object.keys(ik.dailyPosts || {}).length > 0 ||
                  Object.keys(ik.dayOverrides || {}).length > 0 ||
                  (ik.worksheetConfigs?.length || 0) > 0
              );
            }
            if (["savedPeriods", "docArchives", "cekGiziItems"].includes(key)) {
              return Array.isArray(candidate) && candidate.length > 0;
            }
            if (key === "handbookCover" || key === "pmSettings" || key === "kopConfig") {
              return typeof candidate === "object" && Object.keys(candidate).length > 0;
            }
            if (typeof candidate === "string") return candidate.trim().length > 0;
            return false;
          };

          let finalWorkspace: UserWorkspaceSnapshot = cloudSnapshot;
          const cloudHasMeaningful = hasMeaningfulWorkspaceData(cloudSnapshot);
          let needsCloudReupload = Boolean(!hasPartitionsOnCloud && cloudHasMeaningful && partitionsRes.status !== "error");
          const pendingUploadKeys: string[] = [];
          if (needsCloudReupload) {
            pendingUploadKeys.push(
              "profile",
              "harianPM",
              "harianPmByDate",
              "menu",
              "foodCost",
              "foodCostByDate",
              "ikssData",
              "sopData",
              "notaData"
            );
          }

          const serverWs: UserWorkspaceSnapshot | null =
            serverBackupRecord?.workspace && typeof serverBackupRecord.workspace === "object"
              ? {
                  ...serverBackupRecord.workspace,
                  updatedAtMs: Number(serverBackupRecord.updatedAtMs || serverBackupRecord.workspace.updatedAtMs) || 0,
                }
              : null;

          if (serverWs?.updatedAtMs) {
            setServerBackupUpdatedAtMs(serverWs.updatedAtMs);
          }

          if (serverWs && hasMeaningfulWorkspaceData(serverWs)) {
            const serverStrictlyNewer = Number(serverWs.updatedAtMs || 0) > maxCloudUpdatedAtMs + 2000;
            if (!cloudHasMeaningful || serverStrictlyNewer) {
              const prevCounts = summarizeWorkspacePopulatedCounts(finalWorkspace);
              finalWorkspace = serverStrictlyNewer
                ? nonDestructiveMergeWorkspaces(
                    { ...cloudSnapshot, ...serverWs },
                    cloudSnapshot,
                    baseProfileDefault,
                    { authoritativeCurrent: false }
                  )
                : nonDestructiveMergeWorkspaces(cloudSnapshot, serverWs, baseProfileDefault);
              const nextCounts = summarizeWorkspacePopulatedCounts(finalWorkspace);
              if (
                !cloudHasMeaningful ||
                serverStrictlyNewer ||
                nextCounts.penerimaDays > prevCounts.penerimaDays ||
                nextCounts.foodCostDays > prevCounts.foodCostDays ||
                nextCounts.menuDays > prevCounts.menuDays ||
                nextCounts.ikssItems > prevCounts.ikssItems ||
                nextCounts.sopDays > prevCounts.sopDays ||
                nextCounts.notaSheets > prevCounts.notaSheets
              ) {
                pendingUploadKeys.push(
                  "harianPM",
                  "harianPmByDate",
                  "foodCost",
                  "foodCostByDate",
                  "menu",
                  "ikssData",
                  "sopData",
                  "notaData"
                );
                needsCloudReupload = true;
              }
            } else {
              // Non-destructive merge of ALL panels, locks, dates, logos, archives, sandbox, IKSS, SOP & nota between Firestore and Neon
              const prevCounts = summarizeWorkspacePopulatedCounts(finalWorkspace);
              const mergedWithServer = nonDestructiveMergeWorkspaces(
                finalWorkspace,
                serverWs,
                baseProfileDefault,
                { authoritativeCurrent: false }
              );
              const afterCounts = summarizeWorkspacePopulatedCounts(mergedWithServer);
              if (afterCounts.penerimaDays > prevCounts.penerimaDays) pendingUploadKeys.push("harianPM", "harianPmByDate");
              if (afterCounts.foodCostDays > prevCounts.foodCostDays) pendingUploadKeys.push("foodCost", "foodCostByDate");
              if (afterCounts.menuDays > prevCounts.menuDays) pendingUploadKeys.push("menu");
              if (afterCounts.ikssItems > prevCounts.ikssItems) pendingUploadKeys.push("ikssData");
              if (afterCounts.sopDays > prevCounts.sopDays) pendingUploadKeys.push("sopData");
              if (afterCounts.notaSheets > prevCounts.notaSheets) pendingUploadKeys.push("notaData");
              if (
                (!finalWorkspace.profile?.idSPPG?.trim() && serverWs.profile?.idSPPG?.trim()) ||
                (!finalWorkspace.profile?.namaLembaga?.trim() && serverWs.profile?.namaLembaga?.trim()) ||
                (!finalWorkspace.profile?.isLocked && serverWs.profile?.isLocked)
              ) {
                pendingUploadKeys.push("profile");
              }
              if (!finalWorkspace.kopLeftLogo && serverWs.kopLeftLogo) pendingUploadKeys.push("kopLeftLogo");
              if (!finalWorkspace.kopRightLogo && serverWs.kopRightLogo) pendingUploadKeys.push("kopRightLogo");
              if ((!finalWorkspace.savedPeriods || finalWorkspace.savedPeriods.length === 0) && (serverWs.savedPeriods?.length || 0) > 0) {
                pendingUploadKeys.push("savedPeriods");
              }
              if ((!finalWorkspace.docArchives || finalWorkspace.docArchives.length === 0) && (serverWs.docArchives?.length || 0) > 0) {
                pendingUploadKeys.push("docArchives");
              }
              if ((!finalWorkspace.cekGiziItems || finalWorkspace.cekGiziItems.length === 0) && (serverWs.cekGiziItems?.length || 0) > 0) {
                pendingUploadKeys.push("cekGiziItems");
              }
              if (!finalWorkspace.handbookCover && serverWs.handbookCover) pendingUploadKeys.push("handbookCover");
              finalWorkspace = mergedWithServer;
            }
            if (erroredKeySet.size > 0) {
              erroredKeySet.forEach((ek) => {
                if ((serverWs as any)[ek] !== undefined) {
                  (finalWorkspace as any)[ek] = (serverWs as any)[ek];
                  pendingUploadKeys.push(ek);
                }
              });
            }
            if (pendingUploadKeys.length > 0) needsCloudReupload = true;
          }

          const localDirtySlices = readLocalDirtySlices(user.uid);
          const localDirtyKeySet = new Set<string>([
            ...(Array.isArray(localVault?.dirtyKeys)
              ? localVault!.dirtyKeys!.filter((k) => typeof k === "string" && k.length > 0)
              : []),
            ...(durableVaultResult?.dirtyKeys || []),
            ...Object.keys(localDirtyJournal || {}),
            ...Object.keys(localDirtySlices || {}),
          ]);

          let effectiveLocalVault: UserWorkspaceSnapshot | null = null;
          const durableSnap =
            durableVaultResult?.snapshot && (!durableVaultResult.snapshot.uid || durableVaultResult.snapshot.uid === user.uid)
              ? durableVaultResult.snapshot
              : null;
          const localSnap =
            localVault && (!localVault.uid || localVault.uid === user.uid) ? localVault : null;

          if (localSnap && durableSnap) {
            const preferLocal = (Number(localSnap.updatedAtMs) || 0) >= (Number(durableSnap.updatedAtMs) || 0);
            effectiveLocalVault = nonDestructiveMergeWorkspaces(
              preferLocal ? localSnap : durableSnap,
              preferLocal ? durableSnap : localSnap,
              baseProfileDefault,
              { authoritativeCurrent: false }
            );
          } else if (localSnap) {
            effectiveLocalVault = { ...localSnap };
          } else if (durableSnap) {
            effectiveLocalVault = { ...durableSnap };
          }

          const mergeSliceIntoLocalVault = (k: string, val: any, updatedAtMs: number) => {
            if (val === undefined) return;
            if (!effectiveLocalVault) {
              effectiveLocalVault = {
                schemaVersion: WORKSPACE_SCHEMA_VERSION,
                uid: user.uid,
                email: user.email || "",
                updatedAtMs: updatedAtMs || Date.now(),
              };
            }
            (effectiveLocalVault as any)[k] = val;
            if (updatedAtMs > (Number(effectiveLocalVault.updatedAtMs) || 0)) {
              effectiveLocalVault.updatedAtMs = updatedAtMs;
            }
          };

          const partitionOverrideList: StoragePartitionRecord[] = [];
          if (durableVaultResult?.entryOverrides && Object.keys(durableVaultResult.entryOverrides).length > 0) {
            Object.entries(durableVaultResult.entryOverrides).forEach(([k, entry]) => {
              if (!entry || entry.value === undefined) return;
              if (k.startsWith("part::")) {
                if (entry.dirty) {
                  const rec = entry.value as StoragePartitionRecord;
                  if (rec?.partitionId && rec?.panel) {
                    partitionOverrideList.push(rec);
                  }
                }
                return;
              }
              if (entry.dirty || localDirtyKeySet.has(k) || !effectiveLocalVault || (effectiveLocalVault as any)[k] === undefined) {
                mergeSliceIntoLocalVault(k, entry.value, entry.updatedAtMs || 0);
              }
            });
          }
          if (partitionOverrideList.length > 0) {
            const reassembledDirtyParts = reassembleWorkspaceFromPartitions(partitionOverrideList);
            Object.entries(reassembledDirtyParts).forEach(([k, val]) => {
              if (val !== undefined && !["schemaVersion", "uid", "email", "updatedAtMs"].includes(k)) {
                mergeSliceIntoLocalVault(k, val, Date.now());
              }
            });
          }

          // Synchronous dirty slices ALWAYS take highest precedence if newer (0ms pre-close capture)
          Object.entries(localDirtySlices).forEach(([k, slice]) => {
            if (!slice || slice.value === undefined) return;
            const idbTs = durableVaultResult?.entryOverrides?.[k]?.updatedAtMs || 0;
            if (slice.updatedAtMs >= idbTs || !effectiveLocalVault || (effectiveLocalVault as any)[k] === undefined) {
              mergeSliceIntoLocalVault(k, slice.value, slice.updatedAtMs || Date.now());
            }
          });

          if (effectiveLocalVault && hasMeaningfulWorkspaceData(effectiveLocalVault)) {
            const localDirtyKeys = Array.from(localDirtyKeySet);
            const mergeMapKeys = new Set([
              "harianPM",
              "harianPmByDate",
              "foodCost",
              "foodCostByDate",
              "menu",
              "sopData",
              "ikssData",
              "notaData",
              "foodCostExtras",
              "savedPeriods",
              "docArchives",
            ]);
            if (!hasMeaningfulWorkspaceData(finalWorkspace)) {
              finalWorkspace = nonDestructiveMergeWorkspaces(
                effectiveLocalVault,
                finalWorkspace,
                baseProfileDefault
              );
              needsCloudReupload = true;
            } else {
              if (erroredKeySet.size > 0) {
                erroredKeySet.forEach((ek) => {
                  if ((effectiveLocalVault as any)[ek] !== undefined) {
                    (finalWorkspace as any)[ek] = (effectiveLocalVault as any)[ek];
                    pendingUploadKeys.push(ek);
                  }
                });
                if (pendingUploadKeys.length > 0) needsCloudReupload = true;
              }
              if (localDirtyKeys.length > 0) {
                // Apply dirty keys non-destructively so neither local pending edits nor another device's clean days are lost
                const dirtyPartial: Partial<UserWorkspaceSnapshot> = {};
                localDirtyKeys.forEach((dk) => {
                  const localVal = (effectiveLocalVault as any)[dk];
                  if (localVal === undefined) return;
                  if (mergeMapKeys.has(dk)) {
                    (dirtyPartial as any)[dk] = localVal;
                  } else {
                    (finalWorkspace as any)[dk] = localVal;
                  }
                  pendingUploadKeys.push(dk);
                });
                if (Object.keys(dirtyPartial).length > 0) {
                  finalWorkspace = nonDestructiveMergeWorkspaces(
                    { ...finalWorkspace, ...dirtyPartial } as UserWorkspaceSnapshot,
                    finalWorkspace,
                    baseProfileDefault,
                    { authoritativeCurrent: false }
                  );
                }
                if (pendingUploadKeys.length > 0) needsCloudReupload = true;
              }

              // Always recover extra populated days/forms from local vault when Cloud is missing those days
              const beforeLocalRecoveryCounts = summarizeWorkspacePopulatedCounts(finalWorkspace);
              const localStrictlyNewer =
                Number(effectiveLocalVault.updatedAtMs || 0) > maxCloudUpdatedAtMs + 2000;
              const mergedLocalBackup = nonDestructiveMergeWorkspaces(
                finalWorkspace,
                effectiveLocalVault,
                baseProfileDefault,
                { authoritativeCurrent: !localStrictlyNewer }
              );
              const afterLocalRecoveryCounts = summarizeWorkspacePopulatedCounts(mergedLocalBackup);
              let recoveredExtraDays = false;
              if (afterLocalRecoveryCounts.penerimaDays > beforeLocalRecoveryCounts.penerimaDays) {
                pendingUploadKeys.push("harianPM", "harianPmByDate");
                recoveredExtraDays = true;
              }
              if (afterLocalRecoveryCounts.foodCostDays > beforeLocalRecoveryCounts.foodCostDays) {
                pendingUploadKeys.push("foodCost", "foodCostByDate");
                recoveredExtraDays = true;
              }
              if (afterLocalRecoveryCounts.menuDays > beforeLocalRecoveryCounts.menuDays) {
                pendingUploadKeys.push("menu");
                recoveredExtraDays = true;
              }
              if (afterLocalRecoveryCounts.ikssItems > beforeLocalRecoveryCounts.ikssItems) {
                pendingUploadKeys.push("ikssData");
                recoveredExtraDays = true;
              }
              if (afterLocalRecoveryCounts.sopDays > beforeLocalRecoveryCounts.sopDays) {
                pendingUploadKeys.push("sopData");
                recoveredExtraDays = true;
              }
              if (afterLocalRecoveryCounts.notaSheets > beforeLocalRecoveryCounts.notaSheets) {
                pendingUploadKeys.push("notaData");
                recoveredExtraDays = true;
              }
              if (recoveredExtraDays || localStrictlyNewer) {
                finalWorkspace = mergedLocalBackup;
                needsCloudReupload = true;
              } else if (!finalWorkspace.handbookCover && effectiveLocalVault.handbookCover) {
                finalWorkspace = {
                  ...finalWorkspace,
                  handbookCover: effectiveLocalVault.handbookCover,
                };
              }
            }
          }

          // Recover any per-key documents that are missing in Cloud ("missing") from local vault or server backup
          cloudKeyStatusMap.forEach((status, k) => {
            if (status !== "missing") return;
            const localCand = effectiveLocalVault ? (effectiveLocalVault as any)[k] : undefined;
            const serverCand = serverWs ? (serverWs as any)[k] : undefined;
            const picked = isRecoverableKeyPayload(k, localCand)
              ? localCand
              : isRecoverableKeyPayload(k, serverCand)
              ? serverCand
              : undefined;
            if (picked !== undefined) {
              (finalWorkspace as any)[k] = picked;
              pendingUploadKeys.push(k);
              needsCloudReupload = true;
            }
          });

          if (!finalWorkspace.handbookCover) {
            const localCoverFallback = readHandbookCoverLocal(user.email);
            if (localCoverFallback) {
              finalWorkspace = {
                ...finalWorkspace,
                handbookCover: localCoverFallback,
              };
            }
          }

          // Recover Food Cost / Nota scoped storage ONLY when Cloud itself is empty or those exact keys were marked dirty offline
          const localScopedExtras = readScopedFoodCostExtras(user.uid);
          const localScopedNota = readScopedNotaData(user.uid);
          const hadCloudExtras = Boolean(cloudFoodCostExtras && Object.keys(cloudFoodCostExtras).length > 0);
          const hadCloudNota = Boolean(cloudNotaData && Object.keys(cloudNotaData).length > 0);
          const canRecoverExtras =
            !hadCloudExtras &&
            Object.keys(localScopedExtras).length > 0 &&
            (!cloudHasMeaningful || localDirtyKeySet.has("foodCostExtras") || cloudKeyStatusMap.get("foodCostExtras") === "missing");
          const canRecoverNota =
            !hadCloudNota &&
            Object.keys(localScopedNota).length > 0 &&
            (!cloudHasMeaningful || localDirtyKeySet.has("notaData") || cloudKeyStatusMap.get("notaData") === "missing");
          if (canRecoverExtras || canRecoverNota) {
            finalWorkspace = nonDestructiveMergeWorkspaces(
              finalWorkspace,
              {
                foodCostExtras: canRecoverExtras ? localScopedExtras : undefined,
                notaData: canRecoverNota ? localScopedNota : undefined,
              },
              baseProfileDefault
            );
            if (canRecoverExtras) pendingUploadKeys.push("foodCostExtras");
            if (canRecoverNota) pendingUploadKeys.push("notaData");
            needsCloudReupload = true;
          }

          // Seed baseline from raw CLOUD snapshot so any recovered deltas flush cleanly to Cloud
          const rawCloudBaseline: Record<string, string> = {
            profile: JSON.stringify(cloudSnapshot.profile),
            sekolah: JSON.stringify(cloudSnapshot.sekolah),
            tigab: JSON.stringify(cloudSnapshot.tigab),
            menu: JSON.stringify(cloudSnapshot.menu),
            foodCost: JSON.stringify(cloudSnapshot.foodCost),
            foodCostByDate: JSON.stringify(cloudSnapshot.foodCostByDate || {}),
            harianPM: JSON.stringify(cloudSnapshot.harianPM),
            harianPmByDate: JSON.stringify(cloudSnapshot.harianPmByDate || {}),
            kopLine1: cloudSnapshot.kopLine1 || "BADAN GIZI NASIONAL",
            kopLine2: cloudSnapshot.kopLine2 || "SATUAN PELAYANAN PEMENUHAN GIZI",
            kopLine3: cloudSnapshot.kopLine3 || "",
            kopLine4: cloudSnapshot.kopLine4 || "",
            kopLeftLogo: cloudSnapshot.kopLeftLogo || "",
            kopRightLogo: cloudSnapshot.kopRightLogo || "",
            leftLogoCrop: JSON.stringify(normalizeLogoCrop(cloudSnapshot.leftLogoCrop)),
            rightLogoCrop: JSON.stringify(normalizeLogoCrop(cloudSnapshot.rightLogoCrop)),
            paperSize: cloudSnapshot.paperSize || "A4",
            cekGiziItems: JSON.stringify(cloudSnapshot.cekGiziItems || []),
            savedPeriods: JSON.stringify(compactSavedPeriodsForCloud(cloudSnapshot.savedPeriods || [])),
            docArchives: JSON.stringify(compactDocArchivesForCloud(cloudSnapshot.docArchives || [])),
            pmSettings: JSON.stringify(cloudSnapshot.pmSettings || defaultPmSettingsObj),
            kopConfig: JSON.stringify(cloudSnapshot.kopConfig || DEFAULT_UNIFIED_KOP_CONFIG),
            bumbuPct: JSON.stringify(cloudSnapshot.bumbuPct ?? 10),
            ikssData: JSON.stringify(cloudSnapshot.ikssData || DEFAULT_IKSS_STATE),
            sopData: JSON.stringify(cloudSnapshot.sopData || DEFAULT_SOP_STATE),
            foodCostExtras: JSON.stringify(cloudSnapshot.foodCostExtras || {}),
            notaData: JSON.stringify(cloudSnapshot.notaData || {}),
            handbookCover: JSON.stringify(cloudHandbookCover || null),
          };

          // Apply hydrated & protected workspace to React state
          const resolvedLeftLogo = finalWorkspace.kopLeftLogo || "";
          const resolvedRightLogo = finalWorkspace.kopRightLogo || "";
          userHasCustomLeftLogoRef.current = Boolean(resolvedLeftLogo);
          userHasCustomRightLogoRef.current = Boolean(resolvedRightLogo);

          setCustomLogo(resolvedLeftLogo);
          setKopLeftLogo(resolvedLeftLogo);
          setKopRightLogo(resolvedRightLogo);
          safeWriteStorage("kop_left_logo", resolvedLeftLogo);
          safeWriteStorage("kop_right_logo", resolvedRightLogo);

          const resolvedLeftCrop = normalizeLogoCrop(finalWorkspace.leftLogoCrop);
          const resolvedRightCrop = normalizeLogoCrop(finalWorkspace.rightLogoCrop);
          setLeftLogoCrop(resolvedLeftCrop);
          setRightLogoCrop(resolvedRightCrop);
          safeWriteStorage("kop_left_logo_crop", JSON.stringify(resolvedLeftCrop));
          safeWriteStorage("kop_right_logo_crop", JSON.stringify(resolvedRightCrop));

          const resolvedPaper = finalWorkspace.paperSize === "F4" ? "F4" : "A4";
          setPaperSize(resolvedPaper);
          safeWriteStorage("kop_paper_size", resolvedPaper);

          const mergedKopCfg = mergeKopConfigSafe(finalWorkspace.kopConfig);
          setKopConfig(mergedKopCfg);
          safeWriteStorage("sisper_kop_config", JSON.stringify(mergedKopCfg));

          const rawBumbu = finalWorkspace.bumbuPct;
          const parsedBumbuNum =
            rawBumbu !== null && rawBumbu !== undefined && String(rawBumbu).trim() !== ""
              ? Number(rawBumbu)
              : 10;
          const parsedBumbu = Number.isFinite(parsedBumbuNum) ? Math.max(0, parsedBumbuNum) : 10;
          setBumbuPct(parsedBumbu);
          safeWriteStorage("sisper_bumbu_pct", String(parsedBumbu));

          const resolvedIkss: IkssDataState = {
            ...DEFAULT_IKSS_STATE,
            ...(finalWorkspace.ikssData || {}),
            photos:
              finalWorkspace.ikssData?.photos && typeof finalWorkspace.ikssData.photos === "object"
                ? finalWorkspace.ikssData.photos
                : {},
          };
          setIkssData(resolvedIkss);
          try {
            const s = JSON.stringify(resolvedIkss);
            if (s.length < 1_500_000) safeWriteStorage("sisper_ikss_data", s);
          } catch {}

          const resolvedSop: SopDataState = {
            ...DEFAULT_SOP_STATE,
            ...(finalWorkspace.sopData || {}),
          };
          setSopData(resolvedSop);
          try {
            safeWriteStorage("sisper_sop_data", JSON.stringify(resolvedSop));
          } catch {}

          const finalProfile = mergeProfileSafe(baseProfileDefault, finalWorkspace.profile);
          const resolvedMenuObj = finalWorkspace.menu || EMPTY_MASTER_MENU;
          const hydratedDates = resolvePlannedDates(
            finalProfile.periodeDates,
            ensureMasterMenuPlans(resolvedMenuObj, finalProfile.periodeDates).scheduleConfig
          );
          const hydratedPmPool = snapshotHarianPmToPool(
            finalWorkspace.harianPmByDate,
            normalizeHarianPM(finalWorkspace.harianPM || EMPTY_HARIAN_PM),
            hydratedDates,
            finalProfile.lockedDatesByPanel?.penerima,
            { allowDeleteEmpty: false }
          );
          const hydratedHarianPM = hydrateActiveHarianPmFromPool(
            hydratedPmPool,
            normalizeHarianPM(finalWorkspace.harianPM || EMPTY_HARIAN_PM),
            hydratedDates
          );
          const hydratedFcPool = snapshotFoodCostToPool(
            finalWorkspace.foodCostByDate,
            finalWorkspace.foodCost || EMPTY_FOOD_COST_DAYS,
            hydratedDates,
            finalProfile.lockedDatesByPanel?.foodcost,
            { allowDeleteEmpty: false }
          );
          const hydratedFoodCost = hydrateActiveFoodCostFromPool(
            hydratedFcPool,
            finalWorkspace.foodCost || EMPTY_FOOD_COST_DAYS,
            hydratedDates
          );

          setProfile(finalProfile);
          profileRef.current = finalProfile;
          setSekolahPM(finalWorkspace.sekolah || EMPTY_SEKOLAH_PM);
          sekolahPMRef.current = finalWorkspace.sekolah || EMPTY_SEKOLAH_PM;
          setTigaBPM(finalWorkspace.tigab || EMPTY_TIGAB_PM);
          tigaBPMRef.current = finalWorkspace.tigab || EMPTY_TIGAB_PM;
          setHarianPM(hydratedHarianPM);
          harianPMRef.current = hydratedHarianPM;
          setHarianPmByDate(hydratedPmPool);
          harianPmByDateRef.current = hydratedPmPool;
          setMasterMenu(resolvedMenuObj);
          masterMenuRef.current = resolvedMenuObj;
          setFoodCostDays(hydratedFoodCost);
          foodCostDaysRef.current = hydratedFoodCost;
          setFoodCostByDate(hydratedFcPool);
          foodCostByDateRef.current = hydratedFcPool;
          const isTkpiCleared = safeReadStorage("sisper_tkpi_cleared") === "true";
          setTkpiList(
            isTkpiCleared && Array.isArray(finalWorkspace.tkpi) && finalWorkspace.tkpi.length === 0
              ? []
              : mergeWithTkpi2020(finalWorkspace.tkpi || [])
          );
          setKopLine1(finalWorkspace.kopLine1 || "BADAN GIZI NASIONAL");
          setKopLine2(finalWorkspace.kopLine2 || "SATUAN PELAYANAN PEMENUHAN GIZI");
          setKopLine3(finalWorkspace.kopLine3 || "");
          setKopLine4(finalWorkspace.kopLine4 || "");
          setCekGiziItems(finalWorkspace.cekGiziItems || []);
          setSavedPeriods(finalWorkspace.savedPeriods || []);
          setDocArchives(finalWorkspace.docArchives || []);
          try {
            const compactedDocs = compactDocArchivesForCloud(finalWorkspace.docArchives || [], 400_000);
            safeWriteStorage("sisper_doc_archives", JSON.stringify(compactedDocs));
          } catch {}
          setPmSettings(finalWorkspace.pmSettings || defaultPmSettingsObj);
          const resolvedExtras = finalWorkspace.foodCostExtras || {};
          const resolvedNota = finalWorkspace.notaData || {};
          setFoodCostExtras(resolvedExtras);
          foodCostExtrasRef.current = resolvedExtras;
          mirrorFoodCostExtrasToScoped(user.uid, resolvedExtras);
          setNotaData(resolvedNota);
          notaDataRef.current = resolvedNota;
          mirrorNotaDataToScoped(user.uid, resolvedNota);
          const resolvedCover = finalWorkspace.handbookCover || null;
          setHandbookCover(resolvedCover);
          handbookCoverRef.current = resolvedCover;
          if (resolvedCover && user.email) {
            writeHandbookCoverLocal(user.email, resolvedCover);
          }

          lastRemoteMetaHandledAtRef.current = Math.max(
            lastRemoteMetaHandledAtRef.current,
            maxCloudUpdatedAtMs || 0
          );

          // Persist immediately into UID-scoped vault & durable IndexedDB; preserve pending keys if re-upload needed
          const cleanDirtyList = Array.from(new Set(pendingUploadKeys));
          const vaultSnapshotToPersist: UserWorkspaceSnapshot = {
            ...finalWorkspace,
            harianPM: hydratedHarianPM,
            harianPmByDate: hydratedPmPool,
            foodCost: hydratedFoodCost,
            foodCostByDate: hydratedFcPool,
            ...(needsCloudReupload
              ? { dirtyAtMs: Date.now(), dirtyKeys: cleanDirtyList }
              : { dirtyAtMs: undefined, dirtyKeys: undefined }),
          };
          writeLocalUserVault(user.uid, vaultSnapshotToPersist);
          void saveDurableVaultSnapshot(user.uid, vaultSnapshotToPersist);

          const quotaPausedAtLoad = isFirestoreQuotaCooldownActive();
          if (needsCloudReupload && cleanDirtyList.length > 0) {
            if (quotaPausedAtLoad) {
              cleanDirtyList.forEach((dk) => pendingPrimaryBackfillKeysRef.current.add(dk));
            } else {
              cleanDirtyList.forEach((dk) => pendingDirtyKeysRef.current.add(dk));
              syncPendingDirtyListState();
            }
          }

          if (!cancelled) {
            cloudHydratedSnapshotBaselineRef.current = rawCloudBaseline;
            lastBaselineUidRef.current = user.uid;
            syncedBaselineRef.current = rawCloudBaseline;
            syncedPartitionBaselineRef.current = { ...partitionsRes.rawSerializedById };
            syncedServerPartitionBaselineRef.current = {};
            extractWorkspacePartitions(finalWorkspace).forEach((p) => {
              try {
                syncedServerPartitionBaselineRef.current[p.partitionId] = JSON.stringify(p.data ?? null);
              } catch {}
            });

            const initialOnboardingStep = resolveOnboardingStep(
              finalProfile,
              isMainAdminAccount,
              false
            );
            if (initialOnboardingStep === "sppg") {
              setActiveTab("sppg");
              try {
                sessionStorage.removeItem("sisper_user_tab_chosen");
              } catch {}
            } else if (initialOnboardingStep === "penerima") {
              setActiveTab("penerima");
              try {
                sessionStorage.removeItem("sisper_user_tab_chosen");
              } catch {}
            }
            safeWriteStorage("sisper_loaded_uid", user.uid);
            loadedCloudUidRef.current = user.uid;
            lastHydratedCloudUidRef.current = user.uid;
            setLoadedCloudUid(user.uid);
            // Automatically pull IKSS food photos from Neon PostgreSQL media store on login across all devices
            try {
              window.dispatchEvent(new CustomEvent("sisper:remote-ikss-photos-refresh"));
            } catch {}
            if (quotaPausedAtLoad) {
              markCloudCommitBackupSaved({
                committedKeys: cleanDirtyList,
                provider: backupDbStatus.provider || "server_vault",
                quotaExceeded: true,
                savedAtMs: serverWs?.updatedAtMs || Date.now(),
              });
              setCloudStatusMessage("Limit Penyimpanan Utama · Dipulihkan dari DB Cadangan");
            } else if (!hasMeaningfulWorkspaceData(finalWorkspace) && (anyCloudErrors || serverBackupFailed)) {
              setCloudStatusMessage("Koneksi Lambat · Ketuk Sinkronisasi untuk Memuat Data");
            } else {
              setCloudStatusMessage(
                anyCloudErrors
                  ? "Pemulihan Lokal Aktif (Awan Terkendala)"
                  : needsCloudReupload
                  ? "Belum Disinkron · Klik Sinkronisasi"
                  : "Tersinkron"
              );
            }
            if (!hasMeaningfulWorkspaceData(finalWorkspace) && (anyCloudErrors || serverBackupFailed)) {
              window.setTimeout(() => {
                if (cancelled) return;
                void pullRemoteStateKeysRef.current?.([], {
                  forceAllPartitions: true,
                  silent: false,
                });
              }, 3500);
            }
          }
        } catch (error) {
          console.error("Gagal sinkronisasi awan (mengaktifkan vault lokal):", error);
          let localFallback = readLocalUserVault(user.uid);
          if (!localFallback || !hasMeaningfulWorkspaceData(localFallback)) {
            const durableRes = await readDurableVault(user.uid).catch(() => null);
            if (durableRes?.snapshot) {
              localFallback = durableRes.snapshot;
            }
          }
          if (localFallback && !cancelled) {
            if (localFallback.profile) {
              setProfile(localFallback.profile);
              profileRef.current = localFallback.profile;
            }
            if (localFallback.sekolah) {
              setSekolahPM(localFallback.sekolah);
              sekolahPMRef.current = localFallback.sekolah;
            }
            if (localFallback.tigab) {
              setTigaBPM(localFallback.tigab);
              tigaBPMRef.current = localFallback.tigab;
            }
            if (localFallback.menu) {
              setMasterMenu(localFallback.menu);
              masterMenuRef.current = localFallback.menu;
            }
            const fbDates = resolvePlannedDates(
              localFallback.profile?.periodeDates,
              localFallback.menu?.scheduleConfig
            );
            const fbPmPool = snapshotHarianPmToPool(
              localFallback.harianPmByDate,
              normalizeHarianPM(localFallback.harianPM || EMPTY_HARIAN_PM),
              fbDates,
              localFallback.profile?.lockedDatesByPanel?.penerima,
              { allowDeleteEmpty: false }
            );
            const fbHarianPM = hydrateActiveHarianPmFromPool(
              fbPmPool,
              normalizeHarianPM(localFallback.harianPM || EMPTY_HARIAN_PM),
              fbDates
            );
            const fbFcPool = snapshotFoodCostToPool(
              localFallback.foodCostByDate,
              localFallback.foodCost || EMPTY_FOOD_COST_DAYS,
              fbDates,
              localFallback.profile?.lockedDatesByPanel?.foodcost,
              { allowDeleteEmpty: false }
            );
            const fbFoodCost = hydrateActiveFoodCostFromPool(
              fbFcPool,
              localFallback.foodCost || EMPTY_FOOD_COST_DAYS,
              fbDates
            );
            setHarianPM(fbHarianPM);
            harianPMRef.current = fbHarianPM;
            setHarianPmByDate(fbPmPool);
            harianPmByDateRef.current = fbPmPool;
            setFoodCostDays(fbFoodCost);
            foodCostDaysRef.current = fbFoodCost;
            setFoodCostByDate(fbFcPool);
            foodCostByDateRef.current = fbFcPool;
            if (localFallback.cekGiziItems) setCekGiziItems(localFallback.cekGiziItems);
            if (localFallback.savedPeriods) setSavedPeriods(localFallback.savedPeriods);
            if (localFallback.docArchives) setDocArchives(localFallback.docArchives);
            if (localFallback.ikssData) {
              const ikssMerged = { ...DEFAULT_IKSS_STATE, ...localFallback.ikssData };
              setIkssData(ikssMerged);
              ikssDataRef.current = ikssMerged;
            }
            if (localFallback.sopData) {
              const sopMerged = { ...DEFAULT_SOP_STATE, ...localFallback.sopData };
              setSopData(sopMerged);
              sopDataRef.current = sopMerged;
            }
            if (localFallback.foodCostExtras) {
              setFoodCostExtras(localFallback.foodCostExtras);
              foodCostExtrasRef.current = localFallback.foodCostExtras;
              mirrorFoodCostExtrasToScoped(user.uid, localFallback.foodCostExtras);
            }
            if (localFallback.notaData) {
              setNotaData(localFallback.notaData);
              notaDataRef.current = localFallback.notaData;
              mirrorNotaDataToScoped(user.uid, localFallback.notaData);
            }
            if (localFallback.handbookCover) {
              setHandbookCover(localFallback.handbookCover);
              handbookCoverRef.current = localFallback.handbookCover;
            }
            if (localFallback.pmSettings) {
              setPmSettings(localFallback.pmSettings);
              pmSettingsRef.current = localFallback.pmSettings;
            }
            if (localFallback.kopConfig) setKopConfig(mergeKopConfigSafe(localFallback.kopConfig));
            safeWriteStorage("sisper_loaded_uid", user.uid);
            loadedCloudUidRef.current = user.uid;
            lastHydratedCloudUidRef.current = user.uid;
            setLoadedCloudUid(user.uid);
            setCloudStatusMessage("Vault Lokal Aktif (Menunggu Awan)");
          } else {
            setCloudStatusMessage("Gagal Sinkron");
          }
        } finally {
          if (!cancelled) {
            setIsCloudLoading(false);
          }
        }
      };
      loadAllCloudData();
    } else if (!loading) {
      resetWorksheetStateToEmpty();
    }

    return () => {
      cancelled = true;
    };
  }, [
    loading,
    user?.uid,
    isDemoUser,
    Boolean(userProfile),
    userProfile?.statusPersetujuan,
    userProfile?.mulaiPada,
    userProfile?.berakhirPada,
    isMainAdminAccount,
    resetWorksheetStateToEmpty,
  ]);

  const activeOnboardingStep =
    user?.uid && loadedCloudUid === user.uid
      ? resolveOnboardingStep(profile, isMainAdminAccount, isDemoUser)
      : null;

  useEffect(() => {
    if (
      userProfile?.profesi &&
      userProfile?.statusPersetujuan === "aktif" &&
      user?.uid &&
      loadedCloudUid === user.uid &&
      !activeOnboardingStep
    ) {
      const hasChosen = sessionStorage.getItem("sisper_user_tab_chosen");
      if (!hasChosen) {
        const roleTab = getDefaultTabForProfesi(userProfile.profesi, userProfile.peran);
        setActiveTab(roleTab);
      }
    }
  }, [
    userProfile?.profesi,
    userProfile?.peran,
    userProfile?.statusPersetujuan,
    user?.uid,
    loadedCloudUid,
    activeOnboardingStep,
  ]);

  const canAutoSyncCloud = Boolean(
    isCloudActive &&
    !isCloudLoading &&
    user?.uid &&
    loadedCloudUid === user.uid
  );

  // Guard against firing redundant Firestore writes on the exact render tick when cloud hydration completes
  const syncedBaselineRef = React.useRef<Record<string, string>>({});
  const syncedPartitionBaselineRef = React.useRef<Record<string, string>>({});
  const syncedServerPartitionBaselineRef = React.useRef<Record<string, string>>({});
  const cloudHydratedSnapshotBaselineRef = React.useRef<Record<string, string> | null>(null);
  const lastBaselineUidRef = React.useRef<string | null>(null);
  const queuedMetaKeysRef = React.useRef<Set<string>>(new Set());
  const metaBroadcastTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const retrySyncTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const atomicBatchQueueRef = React.useRef<Set<string>>(new Set());
  const atomicBatchTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastRemoteMetaHandledAtRef = React.useRef<number>(0);
  const lastRemoteMetaServerTimeRef = React.useRef<number>(0);
  const handledMetaNoncesRef = React.useRef<Set<string>>(new Set());
  const isPullingRemoteMetaRef = React.useRef<boolean>(false);
  const lastPullDiagnosticsRef = React.useRef<{
    hadRemoteData: boolean;
    hadError: boolean;
    updatedAny: boolean;
    firestoreOk: boolean;
    neonOk: boolean;
  }>({
    hadRemoteData: false,
    hadError: false,
    updatedAny: false,
    firestoreOk: false,
    neonOk: false,
  });
  const pullRemoteStateKeysRef = React.useRef<
    | ((
        keysToFetch: string[],
        metaInfo?: {
          metaNonce?: string;
          updatedAtMs?: number;
          serverTimeMs?: number;
          silent?: boolean;
          changedPartitions?: string[];
          forceAllPartitions?: boolean;
        }
      ) => Promise<boolean>)
    | null
  >(null);
  const localVaultTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const serverBackupTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastAutoArchiveSignatureRef = React.useRef<string>("");
  const lastModuleFpRef = React.useRef<Record<string, string>>({});

  useEffect(() => {
    if (!canAutoSyncCloud || !user?.uid) {
      lastBaselineUidRef.current = null;
      if (!user?.uid) {
        syncedBaselineRef.current = {};
        syncedPartitionBaselineRef.current = {};
        syncedServerPartitionBaselineRef.current = {};
        cloudHydratedSnapshotBaselineRef.current = null;
        pendingDirtyKeysRef.current.clear();
        syncPendingDirtyListState();
        queuedMetaKeysRef.current.clear();
        lastRemoteMetaHandledAtRef.current = 0;
        lastRemoteMetaServerTimeRef.current = 0;
        handledMetaNoncesRef.current.clear();
        lastAutoArchiveSignatureRef.current = "";
        lastModuleFpRef.current = {};
      }
      return;
    }
    if (lastBaselineUidRef.current !== user.uid) {
      lastBaselineUidRef.current = user.uid;
      syncedBaselineRef.current = cloudHydratedSnapshotBaselineRef.current || {
        profile: JSON.stringify(profile),
        sekolah: JSON.stringify(sekolahPM),
        tigab: JSON.stringify(tigaBPM),
        menu: JSON.stringify(masterMenu),
        foodCost: JSON.stringify(foodCostDays),
        foodCostByDate: JSON.stringify(foodCostByDate),
        harianPM: JSON.stringify(harianPM),
        harianPmByDate: JSON.stringify(harianPmByDate),
        kopLine1: kopLine1,
        kopLine2: kopLine2,
        kopLine3: kopLine3,
        kopLine4: kopLine4,
        kopLeftLogo: kopLeftLogo,
        kopRightLogo: kopRightLogo,
        leftLogoCrop: JSON.stringify(leftLogoCrop),
        rightLogoCrop: JSON.stringify(rightLogoCrop),
        paperSize: paperSize,
        cekGiziItems: JSON.stringify(cekGiziItems),
        savedPeriods: JSON.stringify(compactSavedPeriodsForCloud(savedPeriods)),
        docArchives: JSON.stringify(compactDocArchivesForCloud(docArchives)),
        pmSettings: JSON.stringify(pmSettings),
        kopConfig: JSON.stringify(kopConfig),
        bumbuPct: JSON.stringify(bumbuPct),
        ikssData: JSON.stringify(ikssData),
        sopData: JSON.stringify(sopData),
        foodCostExtras: JSON.stringify(foodCostExtras),
        notaData: JSON.stringify(notaData),
        handbookCover: JSON.stringify(handbookCoverRef.current || readHandbookCoverLocal(user.email) || null),
      };
    }
  }, [canAutoSyncCloud, user?.uid]);

  const queueSyncMetaBroadcast = React.useCallback(
    (keys: string[]) => {
      if (!canAutoSyncCloud || !user?.uid) return;
      keys.forEach((k) => {
        if (k) queuedMetaKeysRef.current.add(k);
      });
      if (metaBroadcastTimerRef.current) clearTimeout(metaBroadcastTimerRef.current);
      metaBroadcastTimerRef.current = setTimeout(() => {
        const toSend = Array.from(queuedMetaKeysRef.current);
        queuedMetaKeysRef.current.clear();
        if (toSend.length > 0) {
          void publishSyncMeta(toSend).catch(() => {});
        }
      }, 280);
    },
    [canAutoSyncCloud, user?.uid, publishSyncMeta]
  );

  // Maintain latest workspace ref for instant vault & keepalive lifecycle flushes
  const buildCurrentWorkspaceSnapshot = React.useCallback((): UserWorkspaceSnapshot => {
    const compactedPeriods = compactSavedPeriodsForCloud(savedPeriodsRef.current);
    const compactedDocArchives = compactDocArchivesForCloud(docArchivesRef.current);
    const dirtyList: string[] = Array.from(pendingDirtyKeysRef.current);
    const isDirty = dirtyList.length > 0;
    return {
      schemaVersion: WORKSPACE_SCHEMA_VERSION,
      uid: user?.uid || undefined,
      email: user?.email || undefined,
      updatedAtMs: Date.now(),
      ...(isDirty ? { dirtyAtMs: Date.now(), dirtyKeys: dirtyList } : {}),
      updatedAtIso: new Date().toISOString(),
      profile: profileRef.current,
      sekolah: sekolahPMRef.current,
      tigab: tigaBPMRef.current,
      harianPM: harianPMRef.current,
      harianPmByDate: harianPmByDateRef.current,
      menu: masterMenuRef.current,
      foodCost: foodCostDaysRef.current,
      foodCostByDate: foodCostByDateRef.current,
      kopLine1: kopLine1Ref.current,
      kopLine2: kopLine2Ref.current,
      kopLine3: kopLine3Ref.current,
      kopLine4: kopLine4Ref.current,
      kopLeftLogo: kopLeftLogoRef.current,
      kopRightLogo: kopRightLogoRef.current,
      leftLogoCrop: leftLogoCropRef.current,
      rightLogoCrop: rightLogoCropRef.current,
      paperSize: paperSizeRef.current,
      cekGiziItems: cekGiziItemsRef.current,
      savedPeriods: compactedPeriods,
      docArchives: compactedDocArchives,
      pmSettings: pmSettingsRef.current,
      kopConfig: kopConfigRef.current,
      bumbuPct: bumbuPctRef.current,
      ikssData: ikssDataRef.current,
      sopData: sopDataRef.current,
      foodCostExtras: foodCostExtrasRef.current,
      notaData: notaDataRef.current,
      handbookCover: handbookCoverRef.current || readHandbookCoverLocal(user?.email) || undefined,
    };
  }, [
    user?.uid, user?.email, profile, sekolahPM, tigaBPM, harianPM, harianPmByDate, masterMenu, foodCostDays, foodCostByDate,
    kopLine1, kopLine2, kopLine3, kopLine4, kopLeftLogo, kopRightLogo,
    leftLogoCrop, rightLogoCrop, paperSize, cekGiziItems, savedPeriods, docArchives,
    pmSettings, kopConfig, bumbuPct, ikssData, sopData, foodCostExtras, notaData, handbookCover,
  ]);

  const collectLiveWorkspaceValues = React.useCallback((): Record<string, any> => {
    const compactedPeriods = compactSavedPeriodsForCloud(savedPeriodsRef.current);
    const compactedDocs = compactDocArchivesForCloud(docArchivesRef.current);

    const vals: Record<string, any> = {
      ...latestStateValuesRef.current,
      profile: profileRef.current,
      sekolah: sekolahPMRef.current,
      tigab: tigaBPMRef.current,
      harianPM: harianPMRef.current,
      harianPmByDate: harianPmByDateRef.current,
      menu: masterMenuRef.current,
      foodCost: foodCostDaysRef.current,
      foodCostByDate: foodCostByDateRef.current,
      kopLine1: kopLine1Ref.current,
      kopLine2: kopLine2Ref.current,
      kopLine3: kopLine3Ref.current,
      kopLine4: kopLine4Ref.current,
      kopLeftLogo: kopLeftLogoRef.current,
      kopRightLogo: kopRightLogoRef.current,
      leftLogoCrop: leftLogoCropRef.current,
      rightLogoCrop: rightLogoCropRef.current,
      paperSize: paperSizeRef.current,
      cekGiziItems: cekGiziItemsRef.current,
      savedPeriods: compactedPeriods,
      docArchives: compactedDocs,
      pmSettings: pmSettingsRef.current,
      kopConfig: kopConfigRef.current,
      bumbuPct: bumbuPctRef.current,
      ikssData: ikssDataRef.current,
      sopData: sopDataRef.current,
      foodCostExtras: foodCostExtrasRef.current,
      notaData: notaDataRef.current,
      handbookCover: handbookCoverRef.current || readHandbookCoverLocal(user?.email) || null,
    };
    latestStateValuesRef.current = vals;
    return vals;
  }, [user?.email]);

  const isFlushInFlightRef = React.useRef<boolean>(false);
  const queuedFlushPendingRef = React.useRef<boolean>(false);
  const flushPendingWorkspaceWritesRef = React.useRef<
    ((opts?: {
      keepalive?: boolean;
      forceKeys?: string[];
      targetKeys?: string[];
      forcePartitionIds?: string[];
      targetPanels?: StoragePanelId[];
      targetDateKey?: string;
      bypassQuotaCooldown?: boolean;
      isLocalStorageFull?: boolean;
    }) => Promise<boolean>) | null
  >(null);

  const flushPendingWorkspaceWrites = React.useCallback(
    async (opts?: {
      keepalive?: boolean;
      forceKeys?: string[];
      targetKeys?: string[];
      forcePartitionIds?: string[];
      targetPanels?: StoragePanelId[];
      targetDateKey?: string;
      bypassQuotaCooldown?: boolean;
      isLocalStorageFull?: boolean;
    }): Promise<boolean> => {
      if (!user?.uid || isDemoUser) return false;
      const isHydratedActive =
        loadedCloudUid === user.uid ||
        loadedCloudUidRef.current === user.uid ||
        lastHydratedCloudUidRef.current === user.uid;
      if (!isHydratedActive) return false;

      if (atomicBatchTimerRef.current) {
        clearTimeout(atomicBatchTimerRef.current);
        atomicBatchTimerRef.current = null;
      }

      if (isFlushInFlightRef.current && !opts?.keepalive) {
        queuedFlushPendingRef.current = true;
        return true;
      }

      const isScopedFlush = Boolean(
        (opts?.targetPanels && opts.targetPanels.length > 0) || opts?.targetDateKey
      );
      const snap = buildCurrentWorkspaceSnapshot();
      if (!isScopedFlush) {
        writeLocalUserVault(user.uid, snap);
        void saveDurableVaultSnapshot(user.uid, snap);
      }

      if (!canAutoSyncCloud || lastBaselineUidRef.current !== user.uid) {
        setCloudStatusMessage("Tersimpan Lokal Cepat · Menunggu Awan");
        return false;
      }

      const vals = collectLiveWorkspaceValues();
      const forceSet = new Set(opts?.forceKeys || []);
      const forcePartSet = new Set(opts?.forcePartitionIds || []);
      if (opts?.bypassQuotaCooldown) {
        pendingPrimaryBackfillKeysRef.current.forEach((bk) => forceSet.add(bk));
      }
      const targetFilterSet = opts?.targetKeys ? new Set(opts.targetKeys) : null;
      const queuedSet = new Set(atomicBatchQueueRef.current);
      atomicBatchQueueRef.current.clear();

      const entriesToCommit: Record<string, any> = {};
      const serializedByKey: Record<string, string> = {};
      const flushNowMs = Date.now();

      for (const [k, v] of Object.entries(vals)) {
        if (k === "handbookCover" && !v) {
          if (pendingDirtyKeysRef.current.has(k)) {
            pendingDirtyKeysRef.current.delete(k);
            clearLocalKeysDirtySync(user.uid, [k]);
            void markDurableKeysSynced(user.uid, [k]);
          }
          continue;
        }
        if (
          targetFilterSet &&
          !targetFilterSet.has(k) &&
          !pendingDirtyKeysRef.current.has(k) &&
          !forceSet.has(k) &&
          !queuedSet.has(k)
        ) {
          continue;
        }
        try {
          const serialized = typeof v === "string" ? v : JSON.stringify(v);
          const hasChanged = syncedBaselineRef.current[k] !== serialized;
          if (
            (hasChanged ||
              pendingDirtyKeysRef.current.has(k) ||
              forceSet.has(k) ||
              queuedSet.has(k)) &&
            serialized.length < 12_000_000
          ) {
            entriesToCommit[k] = v;
            serializedByKey[k] = serialized;
            pendingDirtyKeysRef.current.add(k);
            markLocalKeysDirtySync(user.uid, [k], flushNowMs);
            if (serialized.length <= 400_000) {
              saveLocalDirtySliceSync(user.uid, k, v, flushNowMs);
            }
            void saveDurableStateEntry(user.uid, k, v, true, flushNowMs);
          }
        } catch {}
      }

      // Compute fine-grained per-panel + per-date partitions for incremental DB write
      // Single-pass JSON serialization cache prevents redundant stringify work on large workspaces
      const targetPanelSet =
        opts?.targetPanels && opts.targetPanels.length > 0 ? new Set(opts.targetPanels) : null;
      const allPartitions = extractWorkspacePartitions(snap);
      const partitionsToCommit: StoragePartitionRecord[] = [];
      const serializedAllPartById: Record<string, string> = {};
      const serializedPartitionById: Record<string, string> = {};
      const currentPartitionIdSet = new Set<string>();

      for (const part of allPartitions) {
        currentPartitionIdSet.add(part.partitionId);
        let serPart = "";
        try {
          serPart = JSON.stringify(part.data ?? null);
          serializedAllPartById[part.partitionId] = serPart;
        } catch {
          continue;
        }
        if (serPart.length >= 24_000_000) continue;
        if (
          targetPanelSet &&
          !targetPanelSet.has(part.panel) &&
          !forcePartSet.has(part.partitionId)
        ) {
          continue;
        }
        if (
          opts?.targetDateKey &&
          part.kind === "panel_date" &&
          part.dateKey !== opts.targetDateKey &&
          !forcePartSet.has(part.partitionId)
        ) {
          continue;
        }
        const partChanged = syncedPartitionBaselineRef.current[part.partitionId] !== serPart;
        if (partChanged || forcePartSet.has(part.partitionId)) {
          partitionsToCommit.push(part);
          serializedPartitionById[part.partitionId] = serPart;
        }
      }

      const deletedPartitionIds =
        !targetFilterSet && !targetPanelSet && !opts?.targetDateKey
          ? Object.keys(syncedPartitionBaselineRef.current).filter(
              (pid) => !currentPartitionIdSet.has(pid)
            )
          : [];

      if (partitionsToCommit.length > 0) {
        void saveDurablePartitionsBatch(
          user.uid,
          partitionsToCommit.map((p) => ({
            partition: p,
            serializedData: serializedPartitionById[p.partitionId],
            dirty: true,
            updatedAtMs: flushNowMs,
          }))
        ).then(() => void refreshDurableVaultStats(user.uid));
      }
      if (deletedPartitionIds.length > 0) {
        void deleteDurablePartitions(user.uid, deletedPartitionIds);
        void deleteDurableStateEntries(
          user.uid,
          deletedPartitionIds.map((pid) => `part::${pid}`)
        );
      }

      syncPendingDirtyListState();
      const keysToWrite = Object.keys(entriesToCommit);
      const unsyncedServerPartsPre = allPartitions.filter((p) => {
        const ser = serializedAllPartById[p.partitionId];
        if (ser === undefined) return false;
        return syncedServerPartitionBaselineRef.current[p.partitionId] !== ser;
      });
      const needsServerMirrorOnly =
        keysToWrite.length === 0 &&
        partitionsToCommit.length === 0 &&
        deletedPartitionIds.length === 0 &&
        unsyncedServerPartsPre.length > 0 &&
        !isServerBackupEndpointUnavailable("/api/backup/user") &&
        Boolean(backupDbStatus.neonServerConfigured);

      if (
        keysToWrite.length === 0 &&
        partitionsToCommit.length === 0 &&
        deletedPartitionIds.length === 0 &&
        !needsServerMirrorOnly
      ) {
        // Prune any stale pending dirty keys whose live value already equals synced baseline
        const cleanedStale: string[] = [];
        pendingDirtyKeysRef.current.forEach((dk) => {
          const liveVal = vals[dk];
          if (liveVal === undefined || (dk === "handbookCover" && !liveVal)) {
            pendingDirtyKeysRef.current.delete(dk);
            cleanedStale.push(dk);
            return;
          }
          try {
            const liveSer = typeof liveVal === "string" ? liveVal : JSON.stringify(liveVal);
            if (syncedBaselineRef.current[dk] === liveSer) {
              pendingDirtyKeysRef.current.delete(dk);
              cleanedStale.push(dk);
            }
          } catch {}
        });
        if (cleanedStale.length > 0) {
          clearLocalKeysDirtySync(user.uid, cleanedStale);
          void markDurableKeysSynced(user.uid, cleanedStale);
          syncPendingDirtyListState();
        }
        if (pendingDirtyKeysRef.current.size === 0) {
          retryAttemptRef.current = 0;
          setCloudStatusMessage("Tersimpan Atomis · Awan Aktif");
        }
        return true;
      }

      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        setCloudStatusMessage("Offline — Tersimpan di Perangkat (Akan Terkirim Otomatis)");
        return false;
      }

      const cooldownAlreadyActive = !opts?.bypassQuotaCooldown && isFirestoreQuotaCooldownActive();
      setCloudStatusMessage(
        cooldownAlreadyActive
          ? "Menyimpan Otomatis ke DB Cadangan..."
          : "Menyimpan Partisi Atomis..."
      );
      const sharedToken =
        getCachedActiveIdTokenSync() ||
        (opts?.keepalive ? null : await getActiveFirebaseIdToken(false).catch(() => null));

      const dirtyDateKeysToCommit = Object.keys(dateSyncMapRef.current).filter((dk) => {
        const entry = dateSyncMapRef.current[dk];
        return (
          entry &&
          (entry.lastModifiedMs || 0) >
            Math.max(entry.lastPrimarySavedMs || 0, entry.lastBackupSavedMs || 0)
        );
      });
      if (dirtyDateKeysToCommit.length === 0 && activePlanningDateKeyRef.current) {
        dirtyDateKeysToCommit.push(activePlanningDateKeyRef.current);
      }

      const commitPromise = needsServerMirrorOnly
        ? Promise.resolve({
            ok: true as const,
            committedPartitionIds: [] as string[],
            deletedPartitionIds: [] as string[],
            quotaExceeded: false,
            authExpired: false,
            error: undefined as string | undefined,
          })
        : commitPartitionsTransaction(partitionsToCommit, {
            keepalive: opts?.keepalive,
            forcePartitionIds: Array.from(forcePartSet),
            deletedPartitionIds,
            changedKeys: keysToWrite,
            reason: opts?.keepalive ? "page_exit_partition_atomic" : "workspace_partition_atomic",
            idToken: sharedToken,
            bypassQuotaCooldown: opts?.bypassQuotaCooldown,
          });

      const unsyncedServerParts = allPartitions.filter((p) => {
        const ser = serializedAllPartById[p.partitionId];
        if (ser === undefined) return false;
        return syncedServerPartitionBaselineRef.current[p.partitionId] !== ser;
      });
      const buildBackupPayload = (isQuotaFailoverFlag: boolean) => {
        const partsForServer =
          unsyncedServerParts.length > 0 ? unsyncedServerParts : partitionsToCommit;
        return {
          uid: user.uid,
          email: user.email || "",
          namaLengkap: userProfile?.namaLengkap || profileRef.current.namaKepala || "",
          namaSPPG: profileRef.current.namaLembaga || userProfile?.namaSPPG || "",
          updatedAtMs: snap.updatedAtMs,
          schemaVersion: WORKSPACE_SCHEMA_VERSION,
          isQuotaFailover: isQuotaFailoverFlag,
          isLocalStorageFull: Boolean(opts?.isLocalStorageFull),
          partitionedMode: true,
          partitions: partsForServer,
          deletedPartitionIds,
          expectedPartitionIds: allPartitions.map((p) => p.partitionId),
        };
      };

      const serverPartsNeedSync =
        partitionsToCommit.length > 0 ||
        deletedPartitionIds.length > 0 ||
        unsyncedServerParts.length > 0;
      const serverEndpointActive = !isServerBackupEndpointUnavailable("/api/backup/user");

      const runServerBackupMirror = (isFailover: boolean): Promise<ServerBackupResponse> => {
        if (!sharedToken || !serverPartsNeedSync || !serverEndpointActive) {
          return Promise.resolve({ ok: false, endpointUnavailable: !serverEndpointActive });
        }
        const basePayload = buildBackupPayload(isFailover);
        const rawParts = Array.isArray(basePayload.partitions) ? basePayload.partitions : [];
        const batches: Array<typeof rawParts> = [];
        let curBatch: typeof rawParts = [];
        let curBytes = 0;
        const MAX_BATCH_BYTES = 1_800_000;
        const MAX_BATCH_PARTS = 25;
        for (const p of rawParts) {
          const pSize =
            serializedAllPartById[p.partitionId]?.length ??
            (() => {
              try {
                return JSON.stringify(p).length;
              } catch {
                return 1024;
              }
            })();
          if (
            curBatch.length > 0 &&
            (curBatch.length >= MAX_BATCH_PARTS || curBytes + pSize > MAX_BATCH_BYTES)
          ) {
            batches.push(curBatch);
            curBatch = [];
            curBytes = 0;
          }
          curBatch.push(p);
          curBytes += pSize;
        }
        if (curBatch.length > 0 || batches.length === 0) {
          batches.push(curBatch);
        }

        const runBatches = async (): Promise<ServerBackupResponse> => {
          let lastRes: ServerBackupResponse = { ok: false };
          let anyOk = false;
          let allOk = true;
          let neonConfigured: boolean | undefined;
          let allNeonOk = true;
          let lastNeonErr: string | null = null;

          for (let i = 0; i < batches.length; i++) {
            const isLast = i === batches.length - 1;
            const res = await sendServerBackupWithFailoverDetail(
              "/api/backup/user",
              {
                ...basePayload,
                partitions: batches[i],
                deletedPartitionIds: isLast ? deletedPartitionIds : [],
              },
              sharedToken,
              { keepalive: Boolean(opts?.keepalive && batches.length === 1), timeoutMs: isFailover ? 20000 : 18000 }
            );
            lastRes = res;
            if (res.endpointUnavailable) {
              return res;
            }
            if (res.ok) {
              anyOk = true;
            } else {
              allOk = false;
              break;
            }
            if (res.neonServerConfigured !== undefined) {
              neonConfigured = Boolean(res.neonServerConfigured);
              if (res.neonServerConfigured && !res.neonMirrorOk) {
                allNeonOk = false;
                if (res.neonMirrorError) lastNeonErr = res.neonMirrorError;
              }
            }
          }

          const merged: ServerBackupResponse = {
            ...lastRes,
            ok: anyOk && allOk,
            ...(neonConfigured !== undefined
              ? {
                  neonServerConfigured: neonConfigured,
                  neonMirrorOk: neonConfigured ? allNeonOk : false,
                  neonMirrorError: lastNeonErr || lastRes.neonMirrorError || null,
                }
              : {}),
            supabaseServerConfigured: false,
            supabaseMirrorOk: false,
            supabaseMirrorError: null,
          };

          if (merged.ok) {
            setServerBackupUpdatedAtMs(merged.updatedAtMs || snap.updatedAtMs || Date.now());
            const neonAllGood = !merged.neonServerConfigured || Boolean(merged.neonMirrorOk);
            if (neonAllGood) {
              for (const p of allPartitions) {
                const ser = serializedAllPartById[p.partitionId];
                if (ser !== undefined) {
                  syncedServerPartitionBaselineRef.current[p.partitionId] = ser;
                }
              }
              for (const delId of deletedPartitionIds) {
                delete syncedServerPartitionBaselineRef.current[delId];
              }
            }
            if (merged.provider) {
              setBackupDbStatus((prev) => ({
                ...prev,
                provider: merged.provider || prev.provider,
                alwaysMirrorOnWrite:
                  merged.alwaysMirrorOnWrite !== undefined
                    ? merged.alwaysMirrorOnWrite
                    : prev.alwaysMirrorOnWrite,
                payloadWarnKb:
                  merged.payloadWarnKb !== undefined ? merged.payloadWarnKb : prev.payloadWarnKb,
                externalConfigured:
                  merged.externalConfigured !== undefined
                    ? merged.externalConfigured
                    : prev.externalConfigured,
                githubServerConfigured:
                  merged.githubServerConfigured !== undefined
                    ? merged.githubServerConfigured
                    : prev.githubServerConfigured,
                activeFailoverTarget: merged.activeFailoverTarget || prev.activeFailoverTarget,
                lastExternalMirrorOk: merged.externalConfigured
                  ? Boolean(merged.externalMirrorOk)
                  : prev.lastExternalMirrorOk,
                ...(merged.neonServerConfigured !== undefined
                  ? {
                      neonServerConfigured: Boolean(merged.neonServerConfigured),
                      lastNeonMirrorOk: Boolean(merged.neonMirrorOk),
                      lastNeonMirrorAtIso: merged.neonMirrorOk
                        ? new Date(merged.updatedAtMs || Date.now()).toISOString()
                        : prev.lastNeonMirrorAtIso,
                      lastNeonMirrorError: merged.neonMirrorOk
                        ? null
                        : merged.neonMirrorError || prev.lastNeonMirrorError || null,
                    }
                  : {}),
              }));
            }
          }
          return merged;
        };

        return runBatches();
      };

      isFlushInFlightRef.current = true;
      try {
      // Run /api/backup/user (Neon Console PostgreSQL) concurrently WITHOUT blocking primary save
      let mirrorSettled = false;
      let mirrorSettledOk = false;
      let mirrorSettledLabel = "";
      let mirrorSettledNeonActive: boolean | undefined;

      const backupWrite: Promise<ServerBackupResponse> =
        !cooldownAlreadyActive && serverEndpointActive && serverPartsNeedSync
          ? runServerBackupMirror(false)
          : Promise.resolve({ ok: false, endpointUnavailable: !serverEndpointActive });
      if (!cooldownAlreadyActive && serverEndpointActive && serverPartsNeedSync) {
        void backupWrite
          .then((mirrorRes) => {
            mirrorSettled = true;
            mirrorSettledNeonActive = mirrorRes.neonServerConfigured;
            if (mirrorRes.endpointUnavailable) return;
            const neonOk = !mirrorRes.neonServerConfigured || Boolean(mirrorRes.neonMirrorOk);
            const anyServerDbConfigured = Boolean(mirrorRes.neonServerConfigured);
            if (mirrorRes.ok && anyServerDbConfigured && neonOk) {
              mirrorSettledOk = true;
              mirrorSettledLabel = "Tersimpan · Neon Console";
              if (pendingDirtyKeysRef.current.size === 0) {
                setCloudStatusMessage(mirrorSettledLabel);
              }
              return;
            }
            if (!mirrorRes.ok || (anyServerDbConfigured && !neonOk)) {
              mirrorSettledOk = false;
              mirrorSettledLabel = !anyServerDbConfigured
                ? "Tersimpan di Aplikasi · Neon Belum Diset"
                : "Gagal Sinkron Neon · Klik Sinkronisasi";
              if (pendingDirtyKeysRef.current.size === 0) {
                setCloudStatusMessage(mirrorSettledLabel);
              }
            }
          })
          .catch(() => {});
      }

      const txRes = await commitPromise;
      let backupRes: ServerBackupResponse = cooldownAlreadyActive
        ? await runServerBackupMirror(true)
        : !txRes.ok && serverEndpointActive && serverPartsNeedSync
          ? await backupWrite
          : { ok: false, endpointUnavailable: !serverEndpointActive };

      if (txRes.ok) {
        const committedPartIds = txRes.committedPartitionIds || [];
        committedPartIds.forEach((pid) => {
          const ser = serializedPartitionById[pid];
          if (ser !== undefined) {
            syncedPartitionBaselineRef.current[pid] = ser;
          }
        });
        (txRes.deletedPartitionIds || deletedPartitionIds).forEach((pid) => {
          delete syncedPartitionBaselineRef.current[pid];
        });
        if (committedPartIds.length > 0) {
          void markDurablePartitionsSynced(user.uid, committedPartIds, flushNowMs).then(() =>
            void refreshDurableVaultStats(user.uid)
          );
          void markDurableKeysSynced(
            user.uid,
            committedPartIds.map((pid) => `part::${pid}`)
          );
        }

        const syncedSuccessfully: string[] = [];
        const latestNow = collectLiveWorkspaceValues();
        keysToWrite.forEach((ck) => {
          const committedSer = serializedByKey[ck];
          if (committedSer !== undefined) {
            syncedBaselineRef.current[ck] = committedSer;
          }
          const liveVal = latestNow[ck];
          const liveSer = typeof liveVal === "string" ? liveVal : JSON.stringify(liveVal);
          if (liveSer === committedSer) {
            pendingDirtyKeysRef.current.delete(ck);
            pendingPrimaryBackfillKeysRef.current.delete(ck);
            syncedSuccessfully.push(ck);
          }
        });
        // Sweep any leftover stale/empty pending keys not in keysToWrite
        pendingDirtyKeysRef.current.forEach((dk) => {
          const liveVal = latestNow[dk];
          if (liveVal === undefined || (dk === "handbookCover" && !liveVal)) {
            pendingDirtyKeysRef.current.delete(dk);
            syncedSuccessfully.push(dk);
            return;
          }
          try {
            const liveSer = typeof liveVal === "string" ? liveVal : JSON.stringify(liveVal);
            if (syncedBaselineRef.current[dk] === liveSer) {
              pendingDirtyKeysRef.current.delete(dk);
              syncedSuccessfully.push(dk);
            }
          } catch {}
        });
        syncPendingDirtyListState();
        if (syncedSuccessfully.length > 0) {
          clearLocalKeysDirtySync(user.uid, syncedSuccessfully);
          void markDurableKeysSynced(user.uid, syncedSuccessfully);
        }

        markDatesSynced(
          dirtyDateKeysToCommit,
          backupRes.ok || mirrorSettledOk ? "both" : "primary",
          flushNowMs
        );
        if (pendingDirtyKeysRef.current.size === 0) {
          retryAttemptRef.current = 0;
          const neonActive = Boolean(
            mirrorSettledNeonActive ??
              backupRes.neonServerConfigured ??
              backupDbStatus.neonServerConfigured
          );
          const defaultSyncedMsg = neonActive
            ? "Menyinkronkan ke Neon Console..."
            : "Tersimpan di Aplikasi · Menunggu Konfigurasi Neon Console";
          setCloudStatusMessage(
            opts?.isLocalStorageFull
              ? backupRes.activeFailoverTarget === "neon"
                ? "Tersimpan Otomatis di Neon Console"
                : "Tersimpan di Perangkat · Menunggu Konfigurasi Neon Console"
              : mirrorSettled && mirrorSettledLabel
                ? mirrorSettledLabel
                : !cooldownAlreadyActive && serverPartsNeedSync && neonActive
                  ? defaultSyncedMsg
                  : backupRes.ok && neonActive && backupRes.neonMirrorOk
                    ? "Tersimpan · Neon Console"
                    : defaultSyncedMsg
          );
          if (!isScopedFlush) {
            try {
              const cleanSnap = buildCurrentWorkspaceSnapshot();
              delete cleanSnap.dirtyAtMs;
              delete cleanSnap.dirtyKeys;
              writeLocalUserVault(user.uid, cleanSnap);
              void saveDurableVaultSnapshot(user.uid, cleanSnap);
            } catch {}
          }
        }
        return true;
      }

      if (txRes.authExpired) {
        setCloudStatusMessage("Sesi Login Berakhir · Draf Aman di Perangkat");
        return false;
      }

      if (
        txRes.quotaExceeded &&
        !cooldownAlreadyActive &&
        !opts?.keepalive &&
        sharedToken &&
        (!backupRes.ok ||
          (backupRes.externalConfigured && !backupRes.externalMirrorOk) ||
          (backupRes.neonServerConfigured && !backupRes.neonMirrorOk))
      ) {
        const failoverRes = await sendServerBackupWithFailoverDetail(
          "/api/backup/user",
          buildBackupPayload(true),
          sharedToken,
          { keepalive: false }
        );
        if (failoverRes.ok) {
          backupRes = failoverRes;
          setServerBackupUpdatedAtMs(failoverRes.updatedAtMs || snap.updatedAtMs || Date.now());
          setBackupDbStatus((prev) => ({
            ...prev,
            provider: failoverRes.provider || prev.provider,
            externalConfigured:
              failoverRes.externalConfigured !== undefined
                ? failoverRes.externalConfigured
                : prev.externalConfigured,
            githubServerConfigured:
              failoverRes.githubServerConfigured !== undefined
                ? failoverRes.githubServerConfigured
                : prev.githubServerConfigured,
            activeFailoverTarget: failoverRes.activeFailoverTarget || prev.activeFailoverTarget,
            lastExternalMirrorOk: failoverRes.externalConfigured
              ? Boolean(failoverRes.externalMirrorOk)
              : prev.lastExternalMirrorOk,
            ...(failoverRes.neonServerConfigured !== undefined
              ? {
                  neonServerConfigured: Boolean(failoverRes.neonServerConfigured),
                  lastNeonMirrorOk: Boolean(failoverRes.neonMirrorOk),
                  lastNeonMirrorAtIso: failoverRes.neonMirrorOk
                    ? new Date(failoverRes.updatedAtMs || Date.now()).toISOString()
                    : prev.lastNeonMirrorAtIso,
                  lastNeonMirrorError: failoverRes.neonMirrorOk
                    ? null
                    : failoverRes.neonMirrorError || prev.lastNeonMirrorError || null,
                }
              : {}),
          }));
        }
      }

      if (backupRes.ok) {
        const resolvedProvider = backupRes.neonMirrorOk
          ? "neon"
          : backupRes.provider || backupDbStatus.provider || "server_vault";
        const savedBackupAt = backupRes.updatedAtMs || snap.updatedAtMs || Date.now();
        markDatesSynced(dirtyDateKeysToCommit, "backup", savedBackupAt);
        markCloudCommitBackupSaved({
          committedKeys: keysToWrite,
          provider: resolvedProvider,
          externalMirrorOk: Boolean(backupRes.externalMirrorOk || backupRes.neonMirrorOk),
          quotaExceeded: Boolean(txRes.quotaExceeded),
          error: txRes.error,
          savedAtMs: savedBackupAt,
        });

        const latestNow = collectLiveWorkspaceValues();
        const backedUpCleanKeys: string[] = [];
        keysToWrite.forEach((bk) => {
          const committedSer = serializedByKey[bk];
          const liveVal = latestNow[bk];
          const liveSer = typeof liveVal === "string" ? liveVal : JSON.stringify(liveVal);
          pendingPrimaryBackfillKeysRef.current.add(bk);
          if ((txRes.quotaExceeded || backupRes.ok) && liveSer === committedSer) {
            if (committedSer !== undefined) {
              syncedBaselineRef.current[bk] = committedSer;
            }
            pendingDirtyKeysRef.current.delete(bk);
            backedUpCleanKeys.push(bk);
          }
        });
        syncPendingDirtyListState();
        if (backedUpCleanKeys.length > 0) {
          clearLocalKeysDirtySync(user.uid, backedUpCleanKeys);
          void markDurableKeysSynced(user.uid, backedUpCleanKeys);
        }

        if (
          txRes.quotaExceeded ||
          opts?.isLocalStorageFull ||
          backupRes.neonMirrorOk ||
          backupRes.ok
        ) {
          const triggerPrefix = opts?.isLocalStorageFull
            ? "Penyimpanan Lokal Penuh"
            : txRes.quotaExceeded
              ? "Limit Harian API Firestore"
              : "Tersinkron";
          const targetLabel =
            backupRes.activeFailoverTarget === "neon" || backupRes.neonMirrorOk
              ? "Neon Console"
              : "Penyimpanan Aplikasi";
          setCloudStatusMessage(`${triggerPrefix} · ${targetLabel}`);
          if (retrySyncTimerRef.current) {
            clearTimeout(retrySyncTimerRef.current);
            retrySyncTimerRef.current = null;
          }
          return true;
        }
      }

      setCloudStatusMessage("Belum Disinkron · Klik Sinkronisasi");
      if (retrySyncTimerRef.current) {
        clearTimeout(retrySyncTimerRef.current);
        retrySyncTimerRef.current = null;
      }
      return false;
      } finally {
        isFlushInFlightRef.current = false;
        if (queuedFlushPendingRef.current) {
          queuedFlushPendingRef.current = false;
          setTimeout(() => {
            void flushPendingWorkspaceWritesRef.current?.().catch(() => {});
          }, 0);
        }
      }
    },
    [
      user?.uid,
      user?.email,
      isDemoUser,
      loadedCloudUid,
      canAutoSyncCloud,
      buildCurrentWorkspaceSnapshot,
      collectLiveWorkspaceValues,
      commitPartitionsTransaction,
      markCloudCommitBackupSaved,
      markDatesSynced,
      syncPendingDirtyListState,
      backupDbStatus.provider,
      backupDbStatus.autoBackfillPrimary,
      backupDbStatus.neonServerConfigured,
      userProfile?.namaLengkap,
      userProfile?.namaSPPG,
      refreshDurableVaultStats,
      tabSyncWriterId,
    ]
  );

  useEffect(() => {
    flushPendingWorkspaceWritesRef.current = flushPendingWorkspaceWrites;
  }, [flushPendingWorkspaceWrites]);

  const persistStateKeyToCloud = React.useCallback(
    async (
      key: string,
      value: any,
      preSerialized?: string,
      options?: { keepalive?: boolean }
    ): Promise<boolean> => {
      if (!canAutoSyncCloud || !user?.uid || lastBaselineUidRef.current !== user.uid) return false;
      latestStateValuesRef.current[key] = value;
      const serialized =
        preSerialized !== undefined
          ? preSerialized
          : typeof value === "string"
          ? value
          : JSON.stringify(value);
      if (syncedBaselineRef.current[key] === serialized) {
        pendingDirtyKeysRef.current.delete(key);
        syncPendingDirtyListState();
        return true;
      }
      pendingDirtyKeysRef.current.add(key);
      syncPendingDirtyListState();
      markCloudCommitPending([key]);
      return flushPendingWorkspaceWrites({
        keepalive: options?.keepalive,
        forceKeys: [key],
        targetKeys: [key],
      });
    },
    [canAutoSyncCloud, user?.uid, flushPendingWorkspaceWrites, markCloudCommitPending, syncPendingDirtyListState]
  );

  const scheduleCloudSaveIfChanged = (key: string, value: any, preSerialized?: string) => {
    if (!user?.uid || isDemoUser || loadedCloudUid !== user.uid) return null;
    latestStateValuesRef.current[key] = value;
    const serialized =
      preSerialized !== undefined
        ? preSerialized
        : typeof value === "string"
        ? value
        : JSON.stringify(value);
    if (lastBaselineUidRef.current === user.uid && syncedBaselineRef.current[key] === serialized) {
      return null;
    }
    // Save immediately to local storage / IndexedDB, then auto-sync directly to Neon Console per panel.
    pendingDirtyKeysRef.current.add(key);
    syncPendingDirtyListState();
    markCloudCommitPending([key]);
    markLocalKeysDirtySync(user.uid, [key]);
    void saveDurableStateEntry(user.uid, key, value, true);
    if (atomicBatchTimerRef.current) {
      clearTimeout(atomicBatchTimerRef.current);
      atomicBatchTimerRef.current = null;
    }
    setCloudStatusMessage("Menyimpan perubahan...");
    if (typeof navigator === "undefined" || navigator.onLine !== false) {
      atomicBatchTimerRef.current = setTimeout(() => {
        atomicBatchTimerRef.current = null;
        void flushPendingWorkspaceWritesRef.current?.().catch(() => {});
      }, 1200);
    }
    return null;
  };

  // Automatic debounced per-panel save: every edit saves directly from its panel to Neon Console.

  const memoizedWorkspaceSnapshot = useMemo(() => {
    if (activeTab !== "arsip") return undefined;
    return buildCurrentWorkspaceSnapshot();
  }, [activeTab, buildCurrentWorkspaceSnapshot]);

  useEffect(() => {
    const compactedPeriods = compactSavedPeriodsForCloud(savedPeriods);
    const compactedDocs = compactDocArchivesForCloud(docArchives);

    latestStateValuesRef.current = {
      profile,
      sekolah: sekolahPM,
      tigab: tigaBPM,
      harianPM,
      harianPmByDate,
      menu: masterMenu,
      foodCost: foodCostDays,
      foodCostByDate,
      kopLine1,
      kopLine2,
      kopLine3,
      kopLine4,
      kopLeftLogo,
      kopRightLogo,
      leftLogoCrop,
      rightLogoCrop,
      paperSize,
      cekGiziItems,
      savedPeriods: compactedPeriods,
      docArchives: compactedDocs,
      pmSettings,
      kopConfig,
      bumbuPct,
      ikssData,
      sopData,
      foodCostExtras,
      notaData,
      handbookCover: handbookCover || null,
    };

    if (!user?.uid || isDemoUser || loadedCloudUid !== user.uid) return;

    if (localVaultTimerRef.current) clearTimeout(localVaultTimerRef.current);
    localVaultTimerRef.current = setTimeout(() => {
      const snap = buildCurrentWorkspaceSnapshot();
      writeLocalUserVault(user.uid, snap);
      void saveDurableVaultSnapshot(user.uid, snap);
    }, 150);

    if (canAutoSyncCloud) {
      if (serverBackupTimerRef.current) clearTimeout(serverBackupTimerRef.current);
      serverBackupTimerRef.current = setTimeout(async () => {
        try {
          const snap = buildCurrentWorkspaceSnapshot();
          const allParts = extractWorkspacePartitions(snap);
          const changedParts = allParts.filter((p) => {
            try {
              return (
                syncedServerPartitionBaselineRef.current[p.partitionId] !==
                JSON.stringify(p.data ?? null)
              );
            } catch {
              return true;
            }
          });
          const expectedIds = new Set(allParts.map((p) => p.partitionId));
          const deletedIds = Object.keys(syncedServerPartitionBaselineRef.current).filter(
            (pid) => !expectedIds.has(pid)
          );
          if (changedParts.length === 0 && deletedIds.length === 0) return;
          const idToken = await getActiveFirebaseIdToken(false).catch(() => null);
          if (!idToken) return;
          const resp = await fetch("/api/backup/user", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({
              uid: user.uid,
              email: user.email || "",
              namaLengkap: userProfile?.namaLengkap || profile.namaKepala || "",
              namaSPPG: profile.namaLembaga || userProfile?.namaSPPG || "",
              updatedAtMs: snap.updatedAtMs,
              schemaVersion: WORKSPACE_SCHEMA_VERSION,
              partitionedMode: true,
              partitions: changedParts,
              deletedPartitionIds: deletedIds,
              expectedPartitionIds: allParts.map((p) => p.partitionId),
            }),
          });
          if (resp.ok) {
            changedParts.forEach((p) => {
              try {
                syncedServerPartitionBaselineRef.current[p.partitionId] = JSON.stringify(
                  p.data ?? null
                );
              } catch {}
            });
            deletedIds.forEach((pid) => {
              delete syncedServerPartitionBaselineRef.current[pid];
            });
          }
        } catch {}
      }, 2800);
    }
    return () => {
      if (localVaultTimerRef.current) clearTimeout(localVaultTimerRef.current);
      if (serverBackupTimerRef.current) clearTimeout(serverBackupTimerRef.current);
    };
  }, [
    user?.uid, user?.email, isDemoUser, loadedCloudUid, canAutoSyncCloud,
    userProfile?.namaLengkap, userProfile?.namaSPPG,
    profile, sekolahPM, tigaBPM, harianPM, harianPmByDate, masterMenu, foodCostDays, foodCostByDate,
    tkpiList, kopLine1, kopLine2, kopLine3, kopLine4, kopLeftLogo, kopRightLogo,
    leftLogoCrop, rightLogoCrop, paperSize, cekGiziItems, savedPeriods, docArchives,
    pmSettings, kopConfig, bumbuPct, ikssData, sopData, foodCostExtras, notaData, handbookCover, buildCurrentWorkspaceSnapshot,
  ]);

  // Automatic Document Archiver: Whenever a user edits any worksheet and forgets to click Save,
  // auto-archive a live [Arsip Otomatis] snapshot in savedPeriods AND auto-archive IKSS/SOP into docArchives.
  const runAutoDocumentArchiveNow = React.useCallback(() => {
    if (!user?.uid || loadedCloudUid !== user.uid || isDemoUser) return;
    if (
      !hasMeaningfulWorkspaceData({
        profile,
        harianPM,
        menu: masterMenu,
        foodCost: foodCostDays,
        ikssData,
        sopData,
        cekGiziItems,
      })
    ) {
      return;
    }

    const moduleFingerprints: Record<string, string> = {
      "Profil SPPG": JSON.stringify({ profile, kopLine1, kopLine2, kopLine3, kopLine4, paperSize }),
      "Penerima Manfaat": JSON.stringify({ harianPM, pmSettings, sekolahPM, tigaBPM }),
      "Master Menu": JSON.stringify(masterMenu),
      "Food Cost": JSON.stringify({ foodCostDays, bumbuPct }),
      "Menu IKSS": JSON.stringify({
        dayOverrides: ikssData.dayOverrides,
        dailyPosts: ikssData.dailyPosts,
        worksheetConfigs: ikssData.worksheetConfigs,
        identityOverride: ikssData.identityOverride,
        photoKeys: Object.keys(ikssData.photos || {}),
      }),
      "Form SOP": JSON.stringify({
        organoleptikByDate: sopData.organoleptikByDate,
        pemorsianByDate: sopData.pemorsianByDate,
        sampelByDate: sopData.sampelByDate,
        penyimpananByDate: sopData.penyimpananByDate,
        suhuMasakByDate: sopData.suhuMasakByDate,
        suhuOmprengByDate: sopData.suhuOmprengByDate,
        pendinginanByDate: sopData.pendinginanByDate,
      }),
      "Sandbox Gizi": JSON.stringify(cekGiziItems),
    };

    const fullSignature = Object.values(moduleFingerprints).join("|");
    if (!lastAutoArchiveSignatureRef.current) {
      lastAutoArchiveSignatureRef.current = fullSignature;
      lastModuleFpRef.current = moduleFingerprints;
      return;
    }
    if (lastAutoArchiveSignatureRef.current === fullSignature) return;

    const changedModules = Object.keys(moduleFingerprints).filter(
      (mod) => lastModuleFpRef.current[mod] !== moduleFingerprints[mod]
    );
    lastAutoArchiveSignatureRef.current = fullSignature;
    lastModuleFpRef.current = moduleFingerprints;

    const activeDates = (profile.periodeDates || []).filter(Boolean);
    const formatShort = (iso: string) => {
      try {
        return new Date(iso + "T00:00:00").toLocaleDateString("id-ID", {
          day: "numeric",
          month: "short",
          year: "2-digit",
        });
      } catch {
        return iso;
      }
    };
    const dateRangeKey =
      activeDates.length > 0
        ? `${activeDates[0]}__${activeDates[activeDates.length - 1]}`
        : "periode_aktif";
    const periodeTitle =
      activeDates.length === 1
        ? `Arsip Otomatis · ${formatShort(activeDates[0])}`
        : activeDates.length > 1
        ? `Arsip Otomatis · ${formatShort(activeDates[0])} s/d ${formatShort(activeDates[activeDates.length - 1])}`
        : `Arsip Otomatis · ${profile.namaLembaga || "Lembar Kerja Aktif"}`;

    const timestampWib =
      new Date().toLocaleString("id-ID", {
        timeZone: "Asia/Jakarta",
        day: "numeric",
        month: "long",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }) + " WIB";

    const liveAutoRecord = {
      id: `auto_live_${dateRangeKey}`,
      dateRangeKey,
      namaPeriode: periodeTitle,
      createdAt: timestampWib,
      updatedAtMs: Date.now(),
      isAutoArchive: true,
      changedModules: changedModules.length > 0 ? changedModules : ["Pembaruan Otomatis"],
      profile,
      sekolahPM,
      tigaBPM,
      harianPM,
      masterMenu,
      foodCostDays,
      ikssData: { ...ikssData, photos: {} },
      sopData,
      cekGiziItems,
      pmSettings,
      bumbuPct,
      kopLines: [kopLine1, kopLine2, kopLine3, kopLine4],
      paperSize,
    };

    handleSetSavedPeriodsSync((prev) => {
      const idx = prev.findIndex((p: any) => p.id === liveAutoRecord.id);
      const nextList =
        idx >= 0
          ? prev.map((p, i) => (i === idx ? liveAutoRecord : p))
          : [liveAutoRecord, ...prev];
      return compactSavedPeriodsForCloud(nextList);
    });

    // Also auto-archive IKSS if user modified IKSS fields and hasn't explicitly clicked Save
    if (changedModules.includes("Menu IKSS")) {
      const autoIkssArc: SavedDocArchive = {
        id: `auto_doc_ikss_${dateRangeKey}`,
        source: "ikss",
        subType: ikssData.activeSubView === "foto_menu" ? "foto_menu" : "nilai_gizi",
        title: `Arsip Otomatis Menu IKSS (${profile.namaLembaga || "SPPG"})`,
        periodeLabel: activeDates.length > 0 ? `${formatShort(activeDates[0])} s/d ${formatShort(activeDates[activeDates.length - 1])}` : "Periode Aktif",
        sppgName: profile.namaLembaga || "",
        idSppg: profile.idSPPG || "",
        savedAt: timestampWib,
        createdAt: timestampWib,
        updatedAtMs: Date.now(),
        isAutoArchive: true,
        autoArchiveUpdatedAt: timestampWib,
        worksheetCount: Math.max(1, ikssData.worksheetConfigs?.length || 1),
        sasaranSummary: `${Object.keys(ikssData.dayOverrides || {}).length} penyesuaian hari • ${Object.keys(ikssData.photos || {}).length} foto`,
        worksheetConfigs: ikssData.worksheetConfigs,
        worksheets: [],
        restoreConfig: {
          ikssDataPatch: {
            dayOverrides: ikssData.dayOverrides,
            dailyPosts: ikssData.dailyPosts,
            worksheetConfigs: ikssData.worksheetConfigs,
            identityOverride: ikssData.identityOverride,
            selectedFoodCostTypes: ikssData.selectedFoodCostTypes,
            selectedSasaranIds: ikssData.selectedSasaranIds,
          },
        },
      };
      handleSetDocArchivesSync((prev) => {
        const idx = prev.findIndex((d) => d.id === autoIkssArc.id);
        const nextList =
          idx >= 0 ? prev.map((d, i) => (i === idx ? autoIkssArc : d)) : [autoIkssArc, ...prev];
        return compactDocArchivesForCloud(nextList);
      });
    }

    // Also auto-archive Form SOP if user modified SOP checklists and hasn't explicitly clicked Save
    if (changedModules.includes("Form SOP")) {
      const orgCount = Object.keys(sopData.organoleptikByDate || {}).length;
      const pemCount = Object.keys(sopData.pemorsianByDate || {}).length;
      const sampCount = Object.keys(sopData.sampelByDate || {}).length;
      const penyCount = Object.keys(sopData.penyimpananByDate || {}).length;
      const suhuMasakCount = Object.keys(sopData.suhuMasakByDate || {}).length;
      const suhuOmprengCount = Object.keys(sopData.suhuOmprengByDate || {}).length;
      const pendCount = Object.keys(sopData.pendinginanByDate || {}).length;
      const autoSopArc: SavedDocArchive = {
        id: `auto_doc_sop_${dateRangeKey}`,
        source: "sop",
        subType: sopData.activeSubTab || "organoleptik",
        title: `Arsip Otomatis Form SOP (${profile.namaLembaga || "SPPG"})`,
        periodeLabel: activeDates.length > 0 ? `${formatShort(activeDates[0])} s/d ${formatShort(activeDates[activeDates.length - 1])}` : "Periode Aktif",
        sppgName: profile.namaLembaga || "",
        idSppg: profile.idSPPG || "",
        savedAt: timestampWib,
        createdAt: timestampWib,
        updatedAtMs: Date.now(),
        isAutoArchive: true,
        autoArchiveUpdatedAt: timestampWib,
        worksheetCount: 7,
        sasaranSummary: `Organoleptik (${orgCount} hr) · Pemorsian (${pemCount} hr) · Sampel (${sampCount} hr) · Chiller (${penyCount} hr) · Suhu Masak (${suhuMasakCount} hr) · Pendinginan (${pendCount} hr) · Suhu Ompreng (${suhuOmprengCount} hr)`,
        selectedPlanIds: sopData.selectedPlanIds,
        selectedSubTabs: sopData.selectedSubTabs,
        worksheets: [],
        restoreConfig: {
          sopDataPatch: {
            organoleptikByDate: sopData.organoleptikByDate,
            pemorsianByDate: sopData.pemorsianByDate,
            sampelByDate: sopData.sampelByDate,
            penyimpananByDate: sopData.penyimpananByDate,
            suhuMasakByDate: sopData.suhuMasakByDate,
            suhuOmprengByDate: sopData.suhuOmprengByDate,
            pendinginanByDate: sopData.pendinginanByDate,
            organoleptikMeta: sopData.organoleptikMeta,
            sampelTeams: sopData.sampelTeams,
          },
        },
      };
      handleSetDocArchivesSync((prev) => {
        const idx = prev.findIndex((d) => d.id === autoSopArc.id);
        const nextList =
          idx >= 0 ? prev.map((d, i) => (i === idx ? autoSopArc : d)) : [autoSopArc, ...prev];
        return compactDocArchivesForCloud(nextList);
      });
    }
  }, [
    user?.uid, loadedCloudUid, isDemoUser, buildCurrentWorkspaceSnapshot,
    profile, kopLine1, kopLine2, kopLine3, kopLine4, paperSize,
    harianPM, pmSettings, sekolahPM, tigaBPM, masterMenu, foodCostDays,
    bumbuPct, ikssData, sopData, cekGiziItems, handleSetSavedPeriodsSync, handleSetDocArchivesSync,
  ]);

  useEffect(() => {
    if (!user?.uid || loadedCloudUid !== user.uid || isDemoUser) return;
    const timer = setTimeout(() => {
      runAutoDocumentArchiveNow();
    }, 2400);
    return () => clearTimeout(timer);
  }, [
    user?.uid, loadedCloudUid, isDemoUser, runAutoDocumentArchiveNow,
  ]);

  // Flush pending writes + trigger keepalive server/Firestore save on tab switch, visibility loss, or page close,
  // AND listen for remote __sync_meta updates from other devices logged into the same email!
  const shouldHandleRemoteMeta = React.useCallback(
    (meta: any, serverTimeMs?: number): boolean => {
      const hasChangedKeys = Array.isArray(meta?.changedKeys) && meta.changedKeys.length > 0;
      const hasChangedPartitions =
        Array.isArray(meta?.changedPartitions) && meta.changedPartitions.length > 0;
      if (
        !meta ||
        typeof meta !== "object" ||
        !meta.writerId ||
        meta.writerId === tabSyncWriterId ||
        (!hasChangedKeys && !hasChangedPartitions)
      ) {
        return false;
      }
      const nonce = typeof meta.metaNonce === "string" ? meta.metaNonce.trim() : "";
      if (nonce) {
        return !handledMetaNoncesRef.current.has(nonce);
      }
      if (serverTimeMs && serverTimeMs > 0) {
        return serverTimeMs > lastRemoteMetaServerTimeRef.current;
      }
      return Number(meta.updatedAtMs || 0) > lastRemoteMetaHandledAtRef.current;
    },
    [tabSyncWriterId]
  );

  const pullRemoteStateKeys = React.useCallback(
    async (
      keysToFetch: string[],
      metaInfo?: {
        metaNonce?: string;
        updatedAtMs?: number;
        serverTimeMs?: number;
        silent?: boolean;
        changedPartitions?: string[];
        forceAllPartitions?: boolean;
      }
    ): Promise<boolean> => {
      if (!canAutoSyncCloud || !user?.uid || isPullingRemoteMetaRef.current) return false;
      const nonce = metaInfo?.metaNonce?.trim();
      if (nonce && handledMetaNoncesRef.current.has(nonce)) return false;

      const changedPartitionsList = Array.isArray(metaInfo?.changedPartitions)
        ? Array.from(new Set(metaInfo.changedPartitions.filter((p) => typeof p === "string" && p.trim())))
        : [];
      const usePartitionPull = Boolean(metaInfo?.forceAllPartitions || changedPartitionsList.length > 0);

      const cleanKeys = Array.from(
        new Set(["profile", ...(keysToFetch || [])].filter((k) => k && k !== "__sync_meta"))
      );
      if (cleanKeys.length === 0 && !usePartitionPull) return false;

      const keyOrderPriority: Record<string, number> = {
        profile: 1,
        harianPmByDate: 2,
        harianPM: 3,
        foodCostByDate: 4,
        foodCost: 5,
        foodCostExtras: 6,
        notaData: 7,
        menu: 8,
        sekolah: 9,
        tigab: 10,
        pmSettings: 11,
        bumbuPct: 12,
        ikssData: 13,
        sopData: 14,
        handbookCover: 15,
      };
      cleanKeys.sort((a, b) => (keyOrderPriority[a] ?? 99) - (keyOrderPriority[b] ?? 99));

      isPullingRemoteMetaRef.current = true;
      try {
        const sharedToken = await getActiveFirebaseIdToken(false).catch(() => null);
        const fetchedEntries: Array<{ key: string; data: any }> = [];
        const fetchedKeySet = new Set<string>();
        const pushFetchedEntry = (key: string, data: any) => {
          if (data === undefined || data === null) return;
          if (fetchedKeySet.has(key)) return;
          fetchedKeySet.add(key);
          fetchedEntries.push({ key, data });
        };

        let firestoreOk = false;
        let neonOk = false;
        let hadRemoteData = false;
        let hadError = false;
        let pulledPartitionsRes: Awaited<ReturnType<typeof loadAllPartitionsFromCloud>> | null = null;

        if (metaInfo?.forceAllPartitions) {
          pulledPartitionsRes = await loadAllPartitionsFromCloud({ idToken: sharedToken });
          firestoreOk = pulledPartitionsRes.status !== "error";
          if (pulledPartitionsRes.status === "error") hadError = true;
        } else if (changedPartitionsList.length > 0) {
          const targetParts = Array.from(new Set(["panel_sppg", ...changedPartitionsList]));
          const specificParts = await loadSpecificPartitionsFromCloud(targetParts, {
            idToken: sharedToken,
          });
          pulledPartitionsRes = {
            status: specificParts.length > 0 ? "found" : "empty",
            partitions: specificParts,
            maxUpdatedAtMs: 0,
            rawSerializedById: {},
          };
          firestoreOk = true;
        }

        const firestorePartsList = pulledPartitionsRes?.partitions || [];
        if (firestorePartsList.length > 0) {
          hadRemoteData = true;
          for (const [pid, ser] of Object.entries(pulledPartitionsRes?.rawSerializedById || {})) {
            if (!pendingDirtyKeysRef.current.size) {
              syncedPartitionBaselineRef.current[pid] = ser;
            } else if (!syncedPartitionBaselineRef.current[pid]) {
              syncedPartitionBaselineRef.current[pid] = ser;
            }
          }
        }

        const needsNeonPull = Boolean(
          sharedToken &&
            (metaInfo?.forceAllPartitions ||
              firestorePartsList.length === 0 ||
              pulledPartitionsRes?.status === "error")
        );

        let neonPartsLoaded: StoragePartitionRecord[] = [];
        let backupWsLoaded: UserWorkspaceSnapshot | null = null;

        if (needsNeonPull && sharedToken) {
          const pullNeonDirect = async () => {
            const acNeon = new AbortController();
            const tNeon = setTimeout(() => acNeon.abort(), 12000);
            try {
              const nr = await fetch("/api/neon/load-workspace", {
                method: "GET",
                headers: { Authorization: `Bearer ${sharedToken}` },
                cache: "no-store",
                signal: acNeon.signal,
              });
              const nct = nr.headers.get("content-type") || "";
              if (nr.ok && nct.includes("application/json")) {
                const nj = await nr.json().catch(() => null);
                if (nj?.ok && Array.isArray(nj.partitions)) {
                  neonOk = true;
                  for (const p of nj.partitions) {
                    try {
                      const parsedData = typeof p.data === "string" ? JSON.parse(p.data) : p.data;
                      const rec: StoragePartitionRecord = {
                        partitionId: String(p.partitionId || ""),
                        panel: p.panel,
                        kind: p.kind === "panel_date" || p.kind === "panel_item" ? p.kind : "panel_base",
                        ...(p.dateKey ? { dateKey: String(p.dateKey) } : {}),
                        relativePath: "",
                        data: parsedData,
                      };
                      if (rec.partitionId) neonPartsLoaded.push(rec);
                    } catch {}
                  }
                } else {
                  hadError = true;
                }
              } else if (!nr.ok && nr.status !== 404) {
                hadError = true;
              }
            } catch {
              hadError = true;
            } finally {
              clearTimeout(tNeon);
            }
          };

          const pullBackupRelay = async () => {
            if (isServerBackupEndpointUnavailable("/api/backup/user")) return;
            const acBak = new AbortController();
            const tBak = setTimeout(() => acBak.abort(), 12000);
            try {
              const br = await fetch(`/api/backup/user?uid=${encodeURIComponent(user.uid)}`, {
                method: "GET",
                headers: { Authorization: `Bearer ${sharedToken}` },
                cache: "no-store",
                signal: acBak.signal,
              });
              const bct = br.headers.get("content-type") || "";
              if (br.ok && bct.includes("application/json")) {
                const bj = await br.json().catch(() => null);
                if (bj?.ok && bj?.backup?.workspace && hasMeaningfulWorkspaceData(bj.backup.workspace)) {
                  backupWsLoaded = bj.backup.workspace;
                  neonOk = neonOk || Boolean(bj?.neonPullOk);
                  hadRemoteData = true;
                } else if (bj?.neonTimedOut) {
                  hadError = true;
                }
              } else if (!br.ok && br.status !== 404) {
                hadError = true;
              }
            } catch {
              hadError = true;
            } finally {
              clearTimeout(tBak);
            }
          };

          // Pull Neon PostgreSQL AND backup relay in parallel so every panel is always checked
          await Promise.all([pullNeonDirect(), pullBackupRelay()]);

          if (neonPartsLoaded.length > 0) {
            hadRemoteData = true;
            for (const np of neonPartsLoaded) {
              try {
                syncedServerPartitionBaselineRef.current[np.partitionId] = JSON.stringify(
                  np.data ?? null
                );
              } catch {}
            }
          }
        }

        // Non-destructively merge ALL panels across Firestore + Neon PostgreSQL + Backup Relay
        const baseMergeDefault = isMainAdminAccount ? INITIAL_SPPG_PROFILE : EMPTY_SPPG_PROFILE;
        const firestoreSnap =
          firestorePartsList.length > 0
            ? reassembleWorkspaceFromPartitions(firestorePartsList)
            : null;
        const neonSnap =
          neonPartsLoaded.length > 0
            ? reassembleWorkspaceFromPartitions(neonPartsLoaded)
            : null;

        let combinedRemoteSnap: Partial<UserWorkspaceSnapshot> | null = null;
        const mergeCandidate = (candidate: Partial<UserWorkspaceSnapshot> | null) => {
          if (!candidate) return;
          if (!combinedRemoteSnap) {
            combinedRemoteSnap = { ...candidate };
            return;
          }
          combinedRemoteSnap = nonDestructiveMergeWorkspaces(
            {
              ...combinedRemoteSnap,
              schemaVersion: WORKSPACE_SCHEMA_VERSION,
              updatedAtMs: Date.now(),
              profile: combinedRemoteSnap.profile || baseMergeDefault,
            },
            candidate,
            baseMergeDefault,
            { authoritativeCurrent: false }
          );
        };
        // Merge Neon + Backup + Firestore non-destructively (preserving filled panels, dates, locks, logos, archives, sandbox, IKSS, SOP & nota)
        mergeCandidate(firestoreSnap);
        mergeCandidate(neonSnap);
        mergeCandidate(backupWsLoaded);

        if (combinedRemoteSnap) {
          const orderedCombinedKeys = Object.keys(combinedRemoteSnap).sort(
            (a, b) => (keyOrderPriority[a] ?? 99) - (keyOrderPriority[b] ?? 99)
          );
          for (const k of orderedCombinedKeys) {
            if (k === "schemaVersion" || k === "updatedAtMs" || k === "uid" || k === "email") continue;
            const val = (combinedRemoteSnap as Record<string, any>)[k];
            if (val !== undefined && val !== null) {
              pushFetchedEntry(k, val);
            }
          }
        }

        const shouldFetchLegacyFallback =
          !usePartitionPull ||
          (metaInfo?.forceAllPartitions && !combinedRemoteSnap);

        if (shouldFetchLegacyFallback && cleanKeys.length > 0) {
          const legacyFetched = await Promise.all(
            cleanKeys.map(async (k) => ({
              key: k,
              res: await loadStateFromCloudDetailed(k, { idToken: sharedToken }),
            }))
          );
          for (const { key, res } of legacyFetched) {
            if (res.status === "found" && res.data !== null && res.data !== undefined) {
              hadRemoteData = true;
              pushFetchedEntry(key, res.data);
            } else if (res.status === "error") {
              hadError = true;
            }
          }
        }

        let updatedAny = false;
        let touchedPoolOrDates = false;
        let nextDatesRef: string[] | undefined = profileRef.current?.periodeDates;
        const rawMirrorCap = isDemoUser ? 1_500_000 : 160_000;

        for (const { key, data } of fetchedEntries) {
          if (data === null || data === undefined) continue;
          const incomingSerialized = typeof data === "string" ? data : JSON.stringify(data);

          // Skip overwriting keys that currently have unsaved local edits in progress
          if (pendingDirtyKeysRef.current.has(key) && key !== "profile") {
            continue;
          }
          const isHydrationGap = (() => {
            if (key === "profile" && typeof data === "object") {
              return (
                Boolean(
                  data.idSPPG?.trim() ||
                    data.namaLembaga?.trim() ||
                    data.namaKepala?.trim() ||
                    data.isLocked
                ) &&
                (!profileRef.current?.idSPPG?.trim() ||
                  !profileRef.current?.namaLembaga?.trim() ||
                  Boolean(data.isLocked && !profileRef.current?.isLocked))
              );
            }
            if (key === "kopLeftLogo" && typeof data === "string") {
              return Boolean(data.trim()) && !kopLeftLogoRef.current;
            }
            if (key === "kopRightLogo" && typeof data === "string") {
              return Boolean(data.trim()) && !kopRightLogoRef.current;
            }
            if (key === "harianPmByDate" && typeof data === "object") {
              return Object.keys(data).length > Object.keys(harianPmByDateRef.current || {}).length;
            }
            if (key === "foodCostByDate" && typeof data === "object") {
              return Object.keys(data).length > Object.keys(foodCostByDateRef.current || {}).length;
            }
            if (key === "savedPeriods" && Array.isArray(data)) {
              return data.length > (savedPeriodsRef.current?.length || 0);
            }
            if (key === "docArchives" && Array.isArray(data)) {
              return data.length > (docArchivesRef.current?.length || 0);
            }
            if (key === "cekGiziItems" && Array.isArray(data)) {
              return data.length > (cekGiziItemsRef.current?.length || 0);
            }
            if (key === "handbookCover" && typeof data === "object") {
              return !handbookCoverRef.current;
            }
            return false;
          })();
          if (!isHydrationGap && syncedBaselineRef.current[key] === incomingSerialized) {
            continue;
          }

          if (key === "profile" && typeof data === "object") {
            const baseDefault = isMainAdminAccount ? INITIAL_SPPG_PROFILE : EMPTY_SPPG_PROFILE;
            const merged = mergeProfileSafe(baseDefault, data);
            const finalMerged = pendingDirtyKeysRef.current.has("profile")
              ? mergeProfileSafe(merged, profileRef.current)
              : mergeProfileSafe(profileRef.current, merged);
            if (pendingDirtyKeysRef.current.has("profile")) {
              const combined: Partial<Record<PanelLockKey, string[]>> = {};
              const allPks = new Set<string>([
                ...Object.keys(merged.lockedDatesByPanel || {}),
                ...Object.keys(profileRef.current?.lockedDatesByPanel || {}),
              ]);
              allPks.forEach((pk) => {
                const k2 = pk as PanelLockKey;
                combined[k2] = Array.from(
                  new Set([
                    ...(merged.lockedDatesByPanel?.[k2] || []),
                    ...(profileRef.current?.lockedDatesByPanel?.[k2] || []),
                  ])
                );
              });
              finalMerged.lockedDatesByPanel = combined;
            }
            syncedBaselineRef.current.profile = JSON.stringify(finalMerged);
            profileRef.current = finalMerged;
            setProfile(finalMerged);
            nextDatesRef = finalMerged.periodeDates;
            touchedPoolOrDates = true;
            safeWriteStorage("sisper_profile", JSON.stringify(finalMerged));
            updatedAny = true;
          } else if (key === "sekolah" && Array.isArray(data)) {
            syncedBaselineRef.current.sekolah = incomingSerialized;
            sekolahPMRef.current = data;
            setSekolahPM(data);
            safeWriteStorage("sisper_sekolah", incomingSerialized);
            updatedAny = true;
          } else if (key === "tigab" && Array.isArray(data)) {
            syncedBaselineRef.current.tigab = incomingSerialized;
            tigaBPMRef.current = data;
            setTigaBPM(data);
            safeWriteStorage("sisper_tigab", incomingSerialized);
            updatedAny = true;
          } else if (key === "harianPM" && Array.isArray(data)) {
            const normRemote = normalizeHarianPM(data);
            const mergedSnap = nonDestructiveMergeWorkspaces(
              {
                schemaVersion: WORKSPACE_SCHEMA_VERSION,
                updatedAtMs: Date.now(),
                profile: profileRef.current,
                harianPM: normRemote,
              },
              { harianPM: harianPMRef.current },
              EMPTY_SPPG_PROFILE,
              { authoritativeCurrent: false }
            );
            const norm = normalizeHarianPM(mergedSnap.harianPM || normRemote);
            syncedBaselineRef.current.harianPM = incomingSerialized;
            harianPMRef.current = norm;
            setHarianPM(norm);
            safeWriteStorage("sisper_harian_pm", JSON.stringify(norm));
            const nextPool = snapshotHarianPmToPool(
              harianPmByDateRef.current,
              norm,
              nextDatesRef || profileRef.current?.periodeDates,
              profileRef.current?.lockedDatesByPanel?.penerima
            );
            harianPmByDateRef.current = nextPool;
            setHarianPmByDate(nextPool);
            updatedAny = true;
          } else if (key === "harianPmByDate" && typeof data === "object") {
            const mergedSnap = nonDestructiveMergeWorkspaces(
              {
                schemaVersion: WORKSPACE_SCHEMA_VERSION,
                updatedAtMs: Date.now(),
                profile: profileRef.current,
                harianPmByDate: data,
              },
              { harianPmByDate: harianPmByDateRef.current },
              EMPTY_SPPG_PROFILE,
              { authoritativeCurrent: false }
            );
            const nextMap = mergedSnap.harianPmByDate || data;
            syncedBaselineRef.current.harianPmByDate = incomingSerialized;
            harianPmByDateRef.current = nextMap;
            setHarianPmByDate(nextMap);
            touchedPoolOrDates = true;
            const nextSerialized = JSON.stringify(nextMap);
            if (nextSerialized.length < rawMirrorCap) {
              safeWriteStorage("sisper_harian_pm_by_date", nextSerialized);
            }
            updatedAny = true;
          } else if (key === "menu" && typeof data === "object") {
            const mergedSnap = nonDestructiveMergeWorkspaces(
              {
                schemaVersion: WORKSPACE_SCHEMA_VERSION,
                updatedAtMs: Date.now(),
                profile: profileRef.current,
                menu: data,
              },
              { menu: masterMenuRef.current },
              EMPTY_SPPG_PROFILE,
              { authoritativeCurrent: false }
            );
            const nextMenu = mergedSnap.menu || data;
            syncedBaselineRef.current.menu = incomingSerialized;
            masterMenuRef.current = nextMenu;
            setMasterMenu(nextMenu);
            touchedPoolOrDates = true;
            safeWriteStorage("sisper_menu", JSON.stringify(nextMenu));
            updatedAny = true;
          } else if (key === "foodCost" && Array.isArray(data)) {
            const mergedSnap = nonDestructiveMergeWorkspaces(
              {
                schemaVersion: WORKSPACE_SCHEMA_VERSION,
                updatedAtMs: Date.now(),
                profile: profileRef.current,
                foodCost: data,
              },
              { foodCost: foodCostDaysRef.current },
              EMPTY_SPPG_PROFILE,
              { authoritativeCurrent: false }
            );
            const nextFc = mergedSnap.foodCost || data;
            syncedBaselineRef.current.foodCost = incomingSerialized;
            foodCostDaysRef.current = nextFc;
            setFoodCostDays(nextFc);
            safeWriteStorage("sisper_food_cost", JSON.stringify(nextFc));
            const nextPool = snapshotFoodCostToPool(
              foodCostByDateRef.current,
              nextFc,
              nextDatesRef || profileRef.current?.periodeDates,
              profileRef.current?.lockedDatesByPanel?.foodcost
            );
            foodCostByDateRef.current = nextPool;
            setFoodCostByDate(nextPool);
            updatedAny = true;
          } else if (key === "foodCostByDate" && typeof data === "object") {
            const mergedSnap = nonDestructiveMergeWorkspaces(
              {
                schemaVersion: WORKSPACE_SCHEMA_VERSION,
                updatedAtMs: Date.now(),
                profile: profileRef.current,
                foodCostByDate: data,
              },
              { foodCostByDate: foodCostByDateRef.current },
              EMPTY_SPPG_PROFILE,
              { authoritativeCurrent: false }
            );
            const nextMap = mergedSnap.foodCostByDate || data;
            syncedBaselineRef.current.foodCostByDate = incomingSerialized;
            foodCostByDateRef.current = nextMap;
            setFoodCostByDate(nextMap);
            touchedPoolOrDates = true;
            const nextSer = JSON.stringify(nextMap);
            if (nextSer.length < rawMirrorCap) {
              safeWriteStorage("sisper_food_cost_by_date", nextSer);
            }
            updatedAny = true;
          } else if (key === "foodCostExtras" && typeof data === "object") {
            const mergedSnap = nonDestructiveMergeWorkspaces(
              {
                schemaVersion: WORKSPACE_SCHEMA_VERSION,
                updatedAtMs: Date.now(),
                profile: profileRef.current,
                foodCostExtras: data,
              },
              { foodCostExtras: foodCostExtrasRef.current },
              EMPTY_SPPG_PROFILE,
              { authoritativeCurrent: false }
            );
            const nextEx = mergedSnap.foodCostExtras || data;
            syncedBaselineRef.current.foodCostExtras = incomingSerialized;
            foodCostExtrasRef.current = nextEx;
            setFoodCostExtras(nextEx);
            mirrorFoodCostExtrasToScoped(user.uid, nextEx);
            updatedAny = true;
          } else if (key === "notaData" && typeof data === "object") {
            const mergedSnap = nonDestructiveMergeWorkspaces(
              {
                schemaVersion: WORKSPACE_SCHEMA_VERSION,
                updatedAtMs: Date.now(),
                profile: profileRef.current,
                notaData: data,
              },
              { notaData: notaDataRef.current },
              EMPTY_SPPG_PROFILE,
              { authoritativeCurrent: false }
            );
            const nextNota = mergedSnap.notaData || data;
            syncedBaselineRef.current.notaData = incomingSerialized;
            notaDataRef.current = nextNota;
            setNotaData(nextNota);
            mirrorNotaDataToScoped(user.uid, nextNota);
            updatedAny = true;
          } else if (key === "handbookCover" && typeof data === "object") {
            syncedBaselineRef.current.handbookCover = incomingSerialized;
            handbookCoverRef.current = data;
            setHandbookCover(data);
            if (user.email) writeHandbookCoverLocal(user.email, data);
            updatedAny = true;
          } else if (key === "ikssData" && typeof data === "object") {
            const mergedSnap = nonDestructiveMergeWorkspaces(
              {
                schemaVersion: WORKSPACE_SCHEMA_VERSION,
                updatedAtMs: Date.now(),
                profile: profileRef.current,
                ikssData: {
                  ...DEFAULT_IKSS_STATE,
                  ...data,
                  photos: data.photos && typeof data.photos === "object" ? data.photos : {},
                },
              },
              { ikssData: ikssDataRef.current },
              EMPTY_SPPG_PROFILE,
              { authoritativeCurrent: false }
            );
            const nextIkss: IkssDataState = mergedSnap.ikssData || {
              ...DEFAULT_IKSS_STATE,
              ...data,
              photos: data.photos && typeof data.photos === "object" ? data.photos : {},
            };
            syncedBaselineRef.current.ikssData = incomingSerialized;
            ikssDataRef.current = nextIkss;
            setIkssData(nextIkss);
            const nextSer = JSON.stringify(nextIkss);
            if (nextSer.length < rawMirrorCap) {
              safeWriteStorage("sisper_ikss_data", nextSer);
            }
            try {
              window.dispatchEvent(new CustomEvent("sisper:remote-ikss-photos-refresh"));
            } catch {}
            updatedAny = true;
          } else if (key === "sopData" && typeof data === "object") {
            const mergedSnap = nonDestructiveMergeWorkspaces(
              {
                schemaVersion: WORKSPACE_SCHEMA_VERSION,
                updatedAtMs: Date.now(),
                profile: profileRef.current,
                sopData: { ...DEFAULT_SOP_STATE, ...data },
              },
              { sopData: sopDataRef.current },
              EMPTY_SPPG_PROFILE,
              { authoritativeCurrent: false }
            );
            const nextSop = mergedSnap.sopData || { ...DEFAULT_SOP_STATE, ...data };
            syncedBaselineRef.current.sopData = incomingSerialized;
            sopDataRef.current = nextSop;
            setSopData(nextSop);
            const nextSopSer = JSON.stringify(nextSop);
            if (nextSopSer.length < rawMirrorCap) {
              safeWriteStorage("sisper_sop_data", nextSopSer);
            }
            updatedAny = true;
          } else if (key === "pmSettings" && typeof data === "object") {
            syncedBaselineRef.current.pmSettings = incomingSerialized;
            pmSettingsRef.current = data;
            setPmSettings(data);
            safeWriteStorage("sisper_pm_settings", incomingSerialized);
            updatedAny = true;
          } else if (key === "kopConfig" && typeof data === "object") {
            const nextKopCfg = mergeKopConfigSafe(data);
            syncedBaselineRef.current.kopConfig = incomingSerialized;
            kopConfigRef.current = nextKopCfg;
            setKopConfig(nextKopCfg);
            safeWriteStorage("sisper_kop_config", JSON.stringify(nextKopCfg));
            updatedAny = true;
          } else if (key === "kopLine1" && typeof data === "string") {
            syncedBaselineRef.current.kopLine1 = data;
            kopLine1Ref.current = data;
            setKopLine1(data);
            safeWriteStorage("kop_line1", data);
            updatedAny = true;
          } else if (key === "kopLine2" && typeof data === "string") {
            syncedBaselineRef.current.kopLine2 = data;
            kopLine2Ref.current = data;
            setKopLine2(data);
            safeWriteStorage("kop_line2", data);
            updatedAny = true;
          } else if (key === "kopLine3" && typeof data === "string") {
            syncedBaselineRef.current.kopLine3 = data;
            kopLine3Ref.current = data;
            setKopLine3(data);
            safeWriteStorage("kop_line3", data);
            updatedAny = true;
          } else if (key === "kopLine4" && typeof data === "string") {
            syncedBaselineRef.current.kopLine4 = data;
            kopLine4Ref.current = data;
            setKopLine4(data);
            safeWriteStorage("kop_line4", data);
            updatedAny = true;
          } else if (key === "kopLeftLogo" && typeof data === "string") {
            const cleaned = sanitizeKopLogoUrl(data);
            syncedBaselineRef.current.kopLeftLogo = cleaned;
            kopLeftLogoRef.current = cleaned;
            setKopLeftLogo(cleaned);
            setCustomLogo(cleaned);
            safeWriteStorage("kop_left_logo", cleaned);
            updatedAny = true;
          } else if (key === "kopRightLogo" && typeof data === "string") {
            const cleaned = sanitizeKopLogoUrl(data);
            syncedBaselineRef.current.kopRightLogo = cleaned;
            kopRightLogoRef.current = cleaned;
            setKopRightLogo(cleaned);
            safeWriteStorage("kop_right_logo", cleaned);
            updatedAny = true;
          } else if (key === "leftLogoCrop" && typeof data === "object") {
            syncedBaselineRef.current.leftLogoCrop = incomingSerialized;
            leftLogoCropRef.current = data;
            setLeftLogoCrop(data);
            safeWriteStorage("kop_left_logo_crop", incomingSerialized);
            updatedAny = true;
          } else if (key === "rightLogoCrop" && typeof data === "object") {
            syncedBaselineRef.current.rightLogoCrop = incomingSerialized;
            rightLogoCropRef.current = data;
            setRightLogoCrop(data);
            safeWriteStorage("kop_right_logo_crop", incomingSerialized);
            updatedAny = true;
          } else if (key === "paperSize") {
            const p = data === "F4" ? "F4" : "A4";
            syncedBaselineRef.current.paperSize = p;
            paperSizeRef.current = p;
            setPaperSize(p);
            safeWriteStorage("kop_paper_size", p);
            updatedAny = true;
          } else if (key === "bumbuPct") {
            const num = Number(data);
            if (Number.isFinite(num) && num >= 0) {
              syncedBaselineRef.current.bumbuPct = JSON.stringify(num);
              bumbuPctRef.current = num;
              setBumbuPct(num);
              safeWriteStorage("sisper_bumbu_pct", String(num));
              updatedAny = true;
            }
          } else if (key === "savedPeriods" && Array.isArray(data)) {
            syncedBaselineRef.current.savedPeriods = incomingSerialized;
            savedPeriodsRef.current = data;
            setSavedPeriods(data);
            safeWriteStorage("sisper_saved_periods", incomingSerialized);
            updatedAny = true;
          } else if (key === "docArchives" && Array.isArray(data)) {
            syncedBaselineRef.current.docArchives = incomingSerialized;
            docArchivesRef.current = data;
            setDocArchives(data);
            if (incomingSerialized.length < rawMirrorCap) {
              safeWriteStorage("sisper_doc_archives", incomingSerialized);
            }
            updatedAny = true;
          } else if (key === "cekGiziItems" && Array.isArray(data)) {
            syncedBaselineRef.current.cekGiziItems = incomingSerialized;
            cekGiziItemsRef.current = data;
            setCekGiziItems(data);
            safeWriteStorage("sisper_cek_gizi_items", incomingSerialized);
            updatedAny = true;
          }
        }

        // Re-hydrate active visible PM & Food Cost views from merged date pools using resolved planned dates
        if (touchedPoolOrDates && updatedAny) {
          const resolvedDatesNow = resolvePlannedDates(
            nextDatesRef || profileRef.current?.periodeDates,
            ensureMasterMenuPlans(
              masterMenuRef.current || EMPTY_MASTER_MENU,
              nextDatesRef || profileRef.current?.periodeDates
            ).scheduleConfig
          );
          const nextActivePm = hydrateActiveHarianPmFromPool(
            harianPmByDateRef.current,
            normalizeHarianPM(harianPMRef.current || EMPTY_HARIAN_PM),
            resolvedDatesNow
          );
          harianPMRef.current = nextActivePm;
          setHarianPM(nextActivePm);
          const nextActiveFc = hydrateActiveFoodCostFromPool(
            foodCostByDateRef.current,
            foodCostDaysRef.current || EMPTY_FOOD_COST_DAYS,
            resolvedDatesNow
          );
          foodCostDaysRef.current = nextActiveFc;
          setFoodCostDays(nextActiveFc);

          // If user wasn't manually locked on a tab and profile just hydrated as complete, show Dashboard
          try {
            const tabManuallyChosen = sessionStorage.getItem("sisper_user_tab_chosen") === "true";
            if (
              !tabManuallyChosen &&
              resolveOnboardingStep(profileRef.current, isMainAdminAccount, false) === null
            ) {
              setActiveTab((cur) => (cur === "sppg" ? "dashboard" : cur));
            }
          } catch {}
        }

        if (updatedAny) {
          try {
            window.dispatchEvent(new CustomEvent("sisper:remote-ikss-photos-refresh"));
          } catch {}
        }

        if (nonce) {
          handledMetaNoncesRef.current.add(nonce);
          if (handledMetaNoncesRef.current.size > 200) {
            const firstVal = handledMetaNoncesRef.current.values().next().value;
            if (firstVal) handledMetaNoncesRef.current.delete(firstVal);
          }
        }
        if (metaInfo?.serverTimeMs) {
          lastRemoteMetaServerTimeRef.current = Math.max(
            lastRemoteMetaServerTimeRef.current,
            metaInfo.serverTimeMs
          );
        }
        if (metaInfo?.updatedAtMs) {
          lastRemoteMetaHandledAtRef.current = Math.max(
            lastRemoteMetaHandledAtRef.current,
            metaInfo.updatedAtMs
          );
        }

        lastPullDiagnosticsRef.current = {
          hadRemoteData,
          hadError,
          updatedAny,
          firestoreOk,
          neonOk,
        };
        if (updatedAny) {
          setCloudStatusMessage(neonOk ? "Tersinkron · Cloud & Neon" : "Tersinkron");
          if (!metaInfo?.silent) {
            setAutoArchiveToast("Perubahan & kunci lembar kerja dari perangkat lain tersinkronisasi.");
            setTimeout(() => {
              setAutoArchiveToast((cur) =>
                cur === "Perubahan & kunci lembar kerja dari perangkat lain tersinkronisasi." ? null : cur
              );
            }, 4500);
          }
        } else if (hadError && !hadRemoteData) {
          setCloudStatusMessage("Koneksi Lambat · Ketuk Sinkronisasi untuk Memuat Data");
        }
        return updatedAny;
      } catch (err) {
        console.warn("Notice menarik pembaruan lintas perangkat:", err);
        lastPullDiagnosticsRef.current = {
          hadRemoteData: false,
          hadError: true,
          updatedAny: false,
          firestoreOk: false,
          neonOk: false,
        };
        return false;
      } finally {
        isPullingRemoteMetaRef.current = false;
      }
    },
    [
      canAutoSyncCloud,
      user?.uid,
      user?.email,
      isDemoUser,
      isMainAdminAccount,
      loadAllPartitionsFromCloud,
      loadSpecificPartitionsFromCloud,
      loadStateFromCloudDetailed,
    ]
  );

  // Live __sync_meta subscription (1 doc read on open + 1 push only when another device saves)
  useEffect(() => {
    if (!canAutoSyncCloud || !user?.uid) return;
    const syncMetaRef = doc(db, "users", user.uid, "states", "__sync_meta");
    const unsubscribe = onSnapshot(
      syncMetaRef,
      (snap) => {
        if (!snap.exists()) return;
        const docData = snap.data();
        const raw = docData?.data;
        if (typeof raw !== "string") return;
        try {
          const parsed = JSON.parse(raw);
          const tsRaw = docData?.updatedAt;
          const serverTimeMs =
            typeof tsRaw?.seconds === "number"
              ? tsRaw.seconds * 1000
              : tsRaw
              ? new Date(tsRaw).getTime() || 0
              : 0;
          if (shouldHandleRemoteMeta(parsed, serverTimeMs)) {
            void pullRemoteStateKeys(parsed.changedKeys || [], {
              metaNonce: parsed.metaNonce,
              updatedAtMs: Number(parsed.updatedAtMs || 0),
              serverTimeMs,
              changedPartitions: Array.isArray(parsed.changedPartitions)
                ? parsed.changedPartitions
                : undefined,
            });
          }
        } catch {}
      },
      () => {}
    );

    const onIkssPhotosSynced = () => {
      try {
        const serialized = JSON.stringify(ikssDataRef.current);
        const cap = isDemoUser ? 1_200_000 : 160_000;
        if (serialized.length < cap) {
          safeWriteStorage("sisper_ikss_data", serialized);
        } else {
          try {
            localStorage.removeItem("sisper_ikss_data");
          } catch {}
        }
        if (serialized.length < 12_000_000) {
          scheduleCloudSaveIfChanged("ikssData", ikssDataRef.current, serialized);
        }
      } catch {}
      void flushPendingWorkspaceWrites()
        .catch(() => {})
        .finally(() => {
          queueSyncMetaBroadcast(["ikssData"]);
        });
    };
    window.addEventListener("sisper:local-ikss-photos-synced", onIkssPhotosSynced);

    return () => {
      unsubscribe();
      window.removeEventListener("sisper:local-ikss-photos-synced", onIkssPhotosSynced);
    };
  }, [
    canAutoSyncCloud,
    user?.uid,
    isDemoUser,
    shouldHandleRemoteMeta,
    pullRemoteStateKeys,
    queueSyncMetaBroadcast,
    flushPendingWorkspaceWrites,
  ]);

  useEffect(() => {
    if (!user?.uid || isDemoUser) return;
    let lastResumeCheckAt = 0;

    const checkRemoteSyncOnResume = async () => {
      const now = Date.now();
      if (now - lastResumeCheckAt < 1500) return;
      lastResumeCheckAt = now;

      if (typeof navigator === "undefined" || navigator.onLine !== false) {
        const fbTok = await refreshFirebaseSessionIfNeeded(false).catch(() => null);
        if (fbTok && cloudCommitState?.authExpired) {
          clearCloudCommitAuthExpired();
        }
      }

      if (pendingDirtyKeysRef.current.size > 0) {
        await flushPendingWorkspaceWrites().catch(() => {});
        return;
      }
      if (!canAutoSyncCloud) return;
      try {
        const metaRes = await loadStateFromCloudDetailed("__sync_meta");
        if (
          metaRes.status === "found" &&
          shouldHandleRemoteMeta(metaRes.data, metaRes.serverUpdateTimeMs)
        ) {
          await pullRemoteStateKeys(metaRes.data.changedKeys || [], {
            metaNonce: metaRes.data.metaNonce,
            updatedAtMs: Number(metaRes.data.updatedAtMs || 0),
            serverTimeMs: metaRes.serverUpdateTimeMs,
            changedPartitions: Array.isArray(metaRes.data.changedPartitions)
              ? metaRes.data.changedPartitions
              : undefined,
          });
        }
      } catch {}
    };

    const visiblePollTimer = window.setInterval(() => {
      if (
        typeof document !== "undefined" &&
        document.visibilityState === "visible" &&
        (typeof navigator === "undefined" || navigator.onLine !== false)
      ) {
        void checkRemoteSyncOnResume();
      }
    }, 15_000);

    const flushOnPageExitSync = () => {
      if (!user?.uid || isDemoUser) return;
      const snap = buildCurrentWorkspaceSnapshot();
      const canSaveLoaded =
        loadedCloudUidRef.current === user.uid ||
        lastHydratedCloudUidRef.current === user.uid ||
        hasMeaningfulWorkspaceData(snap);
      if (!canSaveLoaded) return;

      writeLocalUserVault(user.uid, snap);
      void saveDurableVaultSnapshot(user.uid, snap);

      const vals = collectLiveWorkspaceValues();
      const dirtyKeys: string[] = [];
      const exitNowMs = Date.now();

      for (const [k, v] of Object.entries(vals)) {
        if (k === "handbookCover" && !v) continue;
        try {
          const serialized = typeof v === "string" ? v : JSON.stringify(v);
          if (
            syncedBaselineRef.current[k] !== serialized ||
            pendingDirtyKeysRef.current.has(k)
          ) {
            dirtyKeys.push(k);
            pendingDirtyKeysRef.current.add(k);
            saveLocalDirtySliceSync(user.uid, k, v, exitNowMs);
            void saveDurableStateEntry(user.uid, k, v, true, exitNowMs);
          }
        } catch {}
      }

      if (dirtyKeys.length > 0) {
        markLocalKeysDirtySync(user.uid, dirtyKeys, exitNowMs);
        syncPendingDirtyListState();
        markCloudCommitPending(dirtyKeys);
      }
      // Manual sync mode: changes remain safely saved in local storage & IndexedDB on tab hide/exit.
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        runAutoDocumentArchiveNow();
        flushOnPageExitSync();
      } else if (document.visibilityState === "visible") {
        void checkRemoteSyncOnResume();
      }
    };
    const onPageHide = () => {
      runAutoDocumentArchiveNow();
      flushOnPageExitSync();
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      const hasPendingSync =
        pendingDirtyKeysRef.current.size > 0 || atomicBatchTimerRef.current !== null;
      runAutoDocumentArchiveNow();
      flushOnPageExitSync();
      if (hasPendingSync && !isDemoUser && user?.uid && navigator.onLine !== false) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    const onOnline = () => {
      retryAttemptRef.current = 0;
      lastAutoTokenRefreshAtRef.current = 0;
      void refreshFirebaseSessionIfNeeded(false)
        .catch(() => null)
        .then((fbTok) => {
        if (fbTok && cloudCommitState?.authExpired) {
          clearCloudCommitAuthExpired();
        }
        if (pendingDirtyKeysRef.current.size === 0) {
          void refreshBackupDbPublicStatus();
          void checkRemoteSyncOnResume();
        }
      });
    };
    const onFocus = () => {
      void checkRemoteSyncOnResume();
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener("online", onOnline);
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(visiblePollTimer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("focus", onFocus);
    };
  }, [
    user?.uid,
    isDemoUser,
    canAutoSyncCloud,
    cloudCommitState?.authExpired,
    clearCloudCommitAuthExpired,
    shouldHandleRemoteMeta,
    runAutoDocumentArchiveNow,
    flushPendingWorkspaceWrites,
    loadStateFromCloudDetailed,
    pullRemoteStateKeys,
  ]);

  useEffect(() => {
    pullRemoteStateKeysRef.current = pullRemoteStateKeys;
  }, [pullRemoteStateKeys]);

  const handleManualSyncNow = React.useCallback(async () => {
    if (!canAutoSyncCloud || !user?.uid || isManualSyncing) return;
    setIsManualSyncing(true);
    try {
      const localSnapBefore = buildCurrentWorkspaceSnapshot();
      const localHasMeaningful = hasMeaningfulWorkspaceData(localSnapBefore);
      // Never flush empty local defaults over Cloud/Neon before pulling on a fresh device
      if (localHasMeaningful && pendingDirtyKeysRef.current.size > 0) {
        await flushPendingWorkspaceWrites().catch(() => false);
      }
      const updated = await pullRemoteStateKeys(
        [
          "profile",
          "sekolah",
          "tigab",
          "harianPmByDate",
          "harianPM",
          "menu",
          "foodCostByDate",
          "foodCost",
          "foodCostExtras",
          "notaData",
          "pmSettings",
          "bumbuPct",
          "ikssData",
          "sopData",
          "handbookCover",
          "kopLine1",
          "kopLine2",
          "kopLine3",
          "kopLine4",
          "kopLeftLogo",
          "kopRightLogo",
          "kopConfig",
          "paperSize",
          "savedPeriods",
          "docArchives",
          "cekGiziItems",
        ],
        { silent: true, forceAllPartitions: true }
      );
      const diag = lastPullDiagnosticsRef.current;
      // If local device holds saved data while remote server is empty, push it now so other devices receive it
      if (!updated && localHasMeaningful && !diag.hadRemoteData && !diag.hadError) {
        await flushPendingWorkspaceWrites({
          forceKeys: ["profile", "kopLeftLogo", "kopRightLogo"],
        }).catch(() => false);
      }
      try {
        window.dispatchEvent(new CustomEvent("sisper:remote-ikss-photos-refresh"));
      } catch {}

      const localHasMeaningfulAfter = hasMeaningfulWorkspaceData(buildCurrentWorkspaceSnapshot());
      const toastMsg = updated
        ? "Pembaruan terbaru dari perangkat lain berhasil disinkronkan dari Cloud & Neon."
        : diag.hadError && !localHasMeaningfulAfter
        ? "Koneksi ke server/Neon tertunda — pastikan sinyal stabil lalu ketuk Sinkronisasi lagi."
        : !diag.hadRemoteData && !localHasMeaningfulAfter
        ? "Belum ada data tersimpan di server untuk akun ini. Simpan dari perangkat utama terlebih dahulu."
        : localHasMeaningful && !diag.hadRemoteData && !diag.hadError
        ? "Data lokal Anda telah dikirim ke Cloud & Neon agar sama di semua perangkat."
        : "Semua lembar kerja sudah sama & tersinkronisasi dengan Cloud & Neon.";

      // Refresh authoritative tenant list & flush any pending offline operational mutations
      void (async () => {
        const tok = await getActiveFirebaseIdToken(false).catch(() => null);
        if (!tok) return;
        const ctx = await fetchTenantContext(tok, {
          namaSPPG: profileRef.current?.namaLembaga || "",
          idSPPG: profileRef.current?.idSPPG || "",
          displayName: userProfile?.namaLengkap || "",
        });
        if (ctx.ok) {
          setActiveTenant(ctx.activeTenant);
          setTenantList(ctx.tenants);
        }
        await flushOfflineOperationalQueue(tok);
      })();

      setAutoArchiveToast(toastMsg);
      setTimeout(() => {
        setAutoArchiveToast((cur) => (cur === toastMsg ? null : cur));
      }, 4500);
    } finally {
      setIsManualSyncing(false);
    }
  }, [
    canAutoSyncCloud,
    user?.uid,
    userProfile?.namaLengkap,
    isManualSyncing,
    buildCurrentWorkspaceSnapshot,
    flushPendingWorkspaceWrites,
    pullRemoteStateKeys,
  ]);

  useEffect(() => {
    if (!isCloudActive || !user?.uid || isDemoUser) {
      setActiveTenant(null);
      setTenantList([]);
      setIsTenantLoading(false);
      return;
    }
    let cancelled = false;
    const syncTenantContext = async () => {
      setIsTenantLoading(true);
      try {
        const token = await getActiveFirebaseIdToken(false).catch(() => null);
        if (!token || cancelled) return;
        const ctx = await fetchTenantContext(token, {
          namaSPPG: profileRef.current?.namaLembaga || "",
          idSPPG: profileRef.current?.idSPPG || "",
          displayName: userProfile?.namaLengkap || "",
        });
        if (cancelled) return;
        if (ctx.ok) {
          setActiveTenant(ctx.activeTenant);
          setTenantList(ctx.tenants);
        }
        const flushed = await flushOfflineOperationalQueue(token);
        if (!cancelled && flushed.flushed > 0) {
          showGlobalToast(
            `${flushed.flushed} catatan lapangan offline berhasil disinkronkan ke Neon.`,
            "success",
            3600
          );
        }
      } finally {
        if (!cancelled) setIsTenantLoading(false);
      }
    };
    void syncTenantContext();

    const handleReconnect = () => {
      void (async () => {
        const token = await getActiveFirebaseIdToken(false).catch(() => null);
        if (!token || cancelled) return;
        const flushed = await flushOfflineOperationalQueue(token);
        if (!cancelled && flushed.flushed > 0) {
          showGlobalToast(
            `${flushed.flushed} catatan lapangan offline berhasil disinkronkan ke Neon.`,
            "success",
            3600
          );
        }
      })();
    };
    window.addEventListener("online", handleReconnect);
    return () => {
      cancelled = true;
      window.removeEventListener("online", handleReconnect);
    };
  }, [isCloudActive, user?.uid, isDemoUser, userProfile?.namaLengkap, showGlobalToast]);

  const handleSelectTenant = React.useCallback(
    async (tenantId: string) => {
      const token = await getActiveFirebaseIdToken(false).catch(() => null);
      if (!token) {
        showGlobalToast("Sesi login belum siap. Silakan coba lagi.", "error", 3500);
        return;
      }
      const res = await selectTenantOnServer(token, tenantId);
      if (!res.ok || !res.activeTenant) {
        showGlobalToast(res.error || "Gagal berpindah unit SPPG.", "error", 3800);
        return;
      }
      setActiveTenant(res.activeTenant);
      showGlobalToast(`Unit aktif beralih ke ${res.activeTenant.name}.`, "success", 3200);
      await pullRemoteStateKeysRef.current?.([], {
        forceAllPartitions: true,
        silent: true,
      });
    },
    [showGlobalToast]
  );

  const handleCreateTenant = React.useCallback(
    async (name: string, idSppg?: string): Promise<{ ok: boolean; error?: string }> => {
      const token = await getActiveFirebaseIdToken(false).catch(() => null);
      if (!token) {
        return { ok: false, error: "Sesi login belum siap." };
      }
      const res = await createTenantOnServer(token, { name, idSppg });
      if (!res.ok || !res.tenant) {
        return { ok: false, error: res.error || "Gagal membuat unit SPPG baru." };
      }
      setActiveTenant(res.tenant);
      setTenantList((prev) =>
        prev.some((t) => t.id === res.tenant!.id) ? prev : [...prev, res.tenant!]
      );
      showGlobalToast(`Unit SPPG "${res.tenant.name}" berhasil ditambahkan.`, "success", 3500);
      return { ok: true };
    },
    [showGlobalToast]
  );

  const handleSafeSignOut = React.useCallback(async () => {
    try {
      runAutoDocumentArchiveNow();
      await flushPendingWorkspaceWrites({ keepalive: true });
    } catch {
      // Never block sign-out if network flush fails (local vault already updated)
    }
    await signOutUser();
  }, [runAutoDocumentArchiveNow, flushPendingWorkspaceWrites, signOutUser]);

  const handleAtomicSaveNow = React.useCallback(async (): Promise<boolean> => {
    if (!user?.uid || isDemoUser) return false;
    const currentTab = activeTabRef.current;
    const isProfileOrMenu = currentTab === "sppg" || currentTab === "menu";
    const isOperational =
      currentTab === "penerima" ||
      currentTab === "cekgizi" ||
      currentTab === "nota" ||
      currentTab === "ikss";
    const isSopOrAdmin = currentTab === "sop" || currentTab === "admin";

    if (isProfileOrMenu) {
      showGlobalToast(NOTIF_MESSAGES.PROFILE_MENU_SAVING, "info", 0);
    }

    runAutoDocumentArchiveNow();
    setIsManualSyncing(true);
    try {
      const snap = buildCurrentWorkspaceSnapshot();
      writeLocalUserVault(user.uid, snap);
      void saveDurableVaultSnapshot(user.uid, snap);
      if (canAutoSyncCloud) {
        const ok = await flushPendingWorkspaceWrites();
        if (ok) {
          if (isProfileOrMenu) {
            showGlobalToast(NOTIF_MESSAGES.PROFILE_MENU_SUCCESS, "success");
          } else if (isOperational) {
            showGlobalToast(NOTIF_MESSAGES.OPERATIONAL_SUCCESS, "success");
          } else if (isSopOrAdmin) {
            showGlobalToast(NOTIF_MESSAGES.SOP_SAVE_SUCCESS, "success");
          } else {
            showGlobalToast(NOTIF_MESSAGES.OPERATIONAL_SUCCESS, "success");
          }
          return true;
        }
        showGlobalToast(
          isProfileOrMenu
            ? NOTIF_MESSAGES.PROFILE_MENU_ERROR
            : NOTIF_MESSAGES.GENERAL_SAVE_ERROR,
          "error",
          4600
        );
        return false;
      }
      if (isProfileOrMenu) {
        showGlobalToast(NOTIF_MESSAGES.PROFILE_MENU_SUCCESS, "success");
      } else if (isSopOrAdmin) {
        showGlobalToast(NOTIF_MESSAGES.SOP_SAVE_SUCCESS, "success");
      } else {
        showGlobalToast(NOTIF_MESSAGES.OPERATIONAL_SUCCESS, "success");
      }
      return true;
    } catch {
      showGlobalToast(
        isProfileOrMenu
          ? NOTIF_MESSAGES.PROFILE_MENU_ERROR
          : NOTIF_MESSAGES.GENERAL_SAVE_ERROR,
        "error",
        4600
      );
      return false;
    } finally {
      setIsManualSyncing(false);
    }
  }, [
    user?.uid,
    isDemoUser,
    canAutoSyncCloud,
    runAutoDocumentArchiveNow,
    buildCurrentWorkspaceSnapshot,
    flushPendingWorkspaceWrites,
    showGlobalToast,
  ]);

  const handleRetryPrimarySync = React.useCallback(async () => {
    if (!user?.uid || isDemoUser) return;
    resetFirestoreQuotaCooldown();
    setIsManualSyncing(true);
    try {
      const backfillKeys = Array.from(pendingPrimaryBackfillKeysRef.current);
      const ok = canAutoSyncCloud
        ? await flushPendingWorkspaceWrites({
            forceKeys: backfillKeys,
            bypassQuotaCooldown: true,
          })
        : false;
      const stillLimit = isFirestoreQuotaCooldownActive();
      setAutoArchiveToast(
        ok && !stillLimit
          ? "Sinkronisasi ke Firestore utama berhasil dipulihkan."
          : stillLimit
          ? "Kuota Firestore utama masih limit. Data tetap aman di Database Cadangan."
          : "Sinkronisasi dicoba ulang; perubahan tetap aman di perangkat & Database Cadangan."
      );
      setTimeout(() => {
        setAutoArchiveToast((cur) =>
          cur?.includes("Firestore utama") || cur?.includes("Database Cadangan") ? null : cur
        );
      }, 4200);
    } finally {
      setIsManualSyncing(false);
    }
  }, [user?.uid, isDemoUser, canAutoSyncCloud, flushPendingWorkspaceWrites]);

  const handleSyncDateNow = React.useCallback(
    async (dateKey?: string) => {
      if (!user?.uid || isDemoUser) return;
      const targetKey = (dateKey || activePlanningDateKeyRef.current || "").trim();
      setIsManualSyncing(true);
      try {
        if (targetKey) {
          markDatesModified([targetKey], "Update Tanggal");
        }
        const snap = buildCurrentWorkspaceSnapshot();
        writeLocalUserVault(user.uid, snap);
        void saveDurableVaultSnapshot(user.uid, snap);

        if (canAutoSyncCloud) {
          const datePanelIds: StoragePartitionRecord["panel"][] = [
            "penerima",
            "menu",
            "foodcost",
            "ikss",
            "sop",
            "nota",
          ];
          const forcePartitionIds = targetKey
            ? [
                ...datePanelIds.map((panel) => buildDatePanelPartitionId(targetKey, panel)),
                "panel_sppg",
                "panel_penerima_base",
                "panel_menu_base",
                "panel_foodcost_base",
                "panel_ikss_base",
                "panel_sop_base",
                "panel_nota_base",
              ]
            : undefined;
          const ok = await flushPendingWorkspaceWrites({
            targetDateKey: targetKey || undefined,
            forcePartitionIds,
            forceKeys: [
              "harianPM",
              "harianPmByDate",
              "foodCost",
              "foodCostByDate",
              "menu",
              "ikssData",
              "sopData",
              "foodCostExtras",
              "notaData",
            ],
          });
          if (ok && targetKey) {
            markDatesSynced(
              [targetKey],
              isFirestoreQuotaCooldownActive() ? "backup" : "both",
              Date.now()
            );
          }
          const toastMsg = ok
            ? targetKey
              ? `Data tanggal ${targetKey} berhasil diperbarui ke database.`
              : "Data tanggal aktif berhasil diperbarui ke database."
            : "Perubahan tanggal diamankan di perangkat lokal dan akan disinkronkan otomatis.";
          setAutoArchiveToast(toastMsg);
          setTimeout(() => {
            setAutoArchiveToast((cur) => (cur === toastMsg ? null : cur));
          }, 3800);
        }
      } finally {
        setIsManualSyncing(false);
      }
    },
    [
      user?.uid,
      isDemoUser,
      canAutoSyncCloud,
      buildCurrentWorkspaceSnapshot,
      flushPendingWorkspaceWrites,
      markDatesModified,
      markDatesSynced,
    ]
  );

  const handleSyncAllDatesNow = React.useCallback(async () => {
    if (!user?.uid || isDemoUser) return;
    await handleAtomicSaveNow();
    if (canAutoSyncCloud) {
      const targetDates = centralPlannedDatesRef.current.length > 0
        ? centralPlannedDatesRef.current
        : Object.keys(dateSyncMapRef.current);
      if (targetDates.length > 0) {
        markDatesSynced(
          targetDates,
          isFirestoreQuotaCooldownActive() ? "backup" : "both",
          Date.now()
        );
      }
    }
  }, [user?.uid, isDemoUser, canAutoSyncCloud, handleAtomicSaveNow, markDatesSynced]);

  const handleSyncAllToSupabase = React.useCallback(async () => {}, []);

  const handleSyncAllToNeon = React.useCallback(async () => {
    if (!user?.uid || isDemoUser) {
      return { ok: false, error: "Masuk dengan akun aktif untuk sinkron ke Neon." };
    }
    const token = await getActiveFirebaseIdToken(false).catch(() => null);
    if (!token) {
      return { ok: false, error: "Sesi login diperlukan untuk sinkron ke Neon." };
    }
    const allParts = extractWorkspacePartitions(buildCurrentWorkspaceSnapshot());
    try {
      const res = await fetch("/api/neon/sync-partition", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          partitions: allParts.slice(0, 200).map((p) => ({
            partitionId: p.partitionId,
            panel: p.panel,
            kind: p.kind,
            dateKey: p.dateKey || null,
            data: p.data ?? {},
            writerId: tabSyncWriterId,
          })),
          displayName: userProfile?.namaLengkap || profileRef.current.namaKepala || "",
          namaSPPG: profileRef.current.namaLembaga || userProfile?.namaSPPG || "",
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        neonServerConfigured?: boolean;
        neonOk?: boolean;
        syncedCount?: number;
        projectedRows?: number;
        error?: string;
      } | null;
      if (res.ok && json?.ok) {
        const nowIso = new Date().toISOString();
        setBackupDbStatus((prev) => ({
          ...prev,
          ...(json.neonServerConfigured !== undefined
            ? { neonServerConfigured: Boolean(json.neonServerConfigured) }
            : {}),
          ...(json.neonOk
            ? { lastNeonMirrorOk: true, lastNeonMirrorAtIso: nowIso, lastNeonMirrorError: null }
            : json.neonServerConfigured
              ? { lastNeonMirrorOk: false }
              : {}),
        }));
        return {
          ok: true,
          syncedCount: json.syncedCount || 0,
          projectedRows: json.projectedRows || 0,
          neonOk: Boolean(json.neonOk),
        };
      }
      return {
        ok: false,
        error: json?.error || "Gagal menyinkronkan data ke Neon Console.",
      };
    } catch {
      return { ok: false, error: "Koneksi ke server gagal saat sinkronisasi Neon Console." };
    }
  }, [
    user?.uid,
    isDemoUser,
    buildCurrentWorkspaceSnapshot,
    tabSyncWriterId,
    userProfile?.namaLengkap,
    userProfile?.namaSPPG,
  ]);

  // Automatic one-time initial mirror of ALL workspace panels to Neon Console after hydration
  useEffect(() => {
    if (!user?.uid || isDemoUser || loadedCloudUid !== user.uid) return;
    if (autoInitialMirrorUidRef.current === user.uid) return;
    if (!backupDbStatus.neonServerConfigured) return;

    autoInitialMirrorUidRef.current = user.uid;
    const timer = window.setTimeout(() => {
      void getActiveFirebaseIdToken(false)
        .then((tok) => {
          if (!tok) return;
          const snap = buildCurrentWorkspaceSnapshot();
          const allParts = extractWorkspacePartitions(snap);
          return sendServerBackupWithFailoverDetail(
            "/api/backup/user",
            {
              uid: user.uid,
              email: user.email || "",
              namaLengkap: userProfile?.namaLengkap || profileRef.current.namaKepala || "",
              namaSPPG: profileRef.current.namaLembaga || userProfile?.namaSPPG || "",
              updatedAtMs: snap.updatedAtMs || Date.now(),
              schemaVersion: WORKSPACE_SCHEMA_VERSION,
              partitionedMode: true,
              forceFullMirror: true,
              partitions: allParts,
              expectedPartitionIds: allParts.map((p) => p.partitionId),
            },
            tok,
            { timeoutMs: 12000 }
          ).then((res) => {
            if (res.ok) {
              const neonAllGood = !res.neonServerConfigured || Boolean(res.neonMirrorOk);
              if (neonAllGood) {
                for (const p of allParts) {
                  try {
                    syncedServerPartitionBaselineRef.current[p.partitionId] = JSON.stringify(p.data);
                  } catch {}
                }
              }
              void refreshBackupDbPublicStatus();
            }
          });
        })
        .catch(() => {});
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [
    user?.uid,
    user?.email,
    isDemoUser,
    loadedCloudUid,
    backupDbStatus.neonServerConfigured,
    handleSyncAllToNeon,
    refreshBackupDbPublicStatus,
    buildCurrentWorkspaceSnapshot,
    userProfile?.namaLengkap,
    userProfile?.namaSPPG,
  ]);

  const handleOptimizeQuotaStorage = React.useCallback(async (): Promise<{ savedKb: number }> => {
    const beforePeriods = savedPeriodsRef.current || [];
    const beforeArchives = docArchivesRef.current || [];
    let beforeBytes = 0;
    try {
      beforeBytes = JSON.stringify({
        savedPeriods: beforePeriods,
        docArchives: beforeArchives,
      }).length;
    } catch {}

    const compactedPeriods = compactSavedPeriodsForCloud(beforePeriods).slice(0, 12);
    const dedupedArchiveMap = new Map<string, SavedDocArchive>();
    compactDocArchivesForCloud(beforeArchives).forEach((item) => {
      if (item?.id && !dedupedArchiveMap.has(item.id)) {
        dedupedArchiveMap.set(item.id, item);
      }
    });
    const compactedArchives = Array.from(dedupedArchiveMap.values()).slice(0, 36);

    let afterBytes = beforeBytes;
    try {
      afterBytes = JSON.stringify({
        savedPeriods: compactedPeriods,
        docArchives: compactedArchives,
      }).length;
    } catch {}

    if (afterBytes < beforeBytes) {
      handleSetSavedPeriodsSync(compactedPeriods);
      handleSetDocArchivesSync(compactedArchives);
      if (canAutoSyncCloud) {
        await flushPendingWorkspaceWrites({
          forceKeys: ["savedPeriods", "docArchives"],
        });
      }
    }

    const savedKb = Math.max(0, Math.round(((beforeBytes - afterBytes) / 1024) * 10) / 10);
    return { savedKb };
  }, [
    canAutoSyncCloud,
    handleSetSavedPeriodsSync,
    handleSetDocArchivesSync,
    flushPendingWorkspaceWrites,
  ]);

  const handleDownloadQuickBackup = React.useCallback(() => {
    const snap = buildCurrentWorkspaceSnapshot();
    downloadJsonBackupFile(
      {
        format: "sispermbg_user_backup_v1",
        schemaVersion: WORKSPACE_SCHEMA_VERSION,
        exportedAt: new Date().toISOString(),
        user: {
          uid: user?.uid || "local",
          email: user?.email || "",
        },
        workspace: snap,
      },
      `backup_sispermbg_${todayIsoTick}.json`
    );
  }, [buildCurrentWorkspaceSnapshot, user?.uid, user?.email, todayIsoTick]);

  const handleRecoverAndSyncBackup = React.useCallback(async () => {
    if (!user?.uid || isDemoUser || isManualSyncing) return;
    setIsManualSyncing(true);
    try {
      const localVault = readLocalUserVault(user.uid);
      const localDirtySlices = readLocalDirtySlices(user.uid);
      const durableVault = await readDurableVault(user.uid).catch(() => null);
      const idToken = await getActiveFirebaseIdToken(false).catch(() => null);
      const serverRes = idToken
        ? await fetch(`/api/backup/user?uid=${encodeURIComponent(user.uid)}`, {
            method: "GET",
            headers: { Authorization: `Bearer ${idToken}` },
            cache: "no-store",
          })
            .then((r) => (r.ok ? r.json() : null))
            .then((j) => (j?.ok && j?.backup?.workspace ? (j.backup.workspace as UserWorkspaceSnapshot) : null))
            .catch(() => null)
        : null;

      let merged = buildCurrentWorkspaceSnapshot();
      const baseDefault = isMainAdminAccount ? INITIAL_SPPG_PROFILE : EMPTY_SPPG_PROFILE;

      if (localVault && hasMeaningfulWorkspaceData(localVault)) {
        merged = nonDestructiveMergeWorkspaces(merged, localVault, baseDefault, {
          authoritativeCurrent: false,
        });
      }
      if (durableVault?.snapshot && hasMeaningfulWorkspaceData(durableVault.snapshot)) {
        merged = nonDestructiveMergeWorkspaces(merged, durableVault.snapshot, baseDefault, {
          authoritativeCurrent: false,
        });
      }
      if (durableVault?.entryOverrides && Object.keys(durableVault.entryOverrides).length > 0) {
        const overridePartial: Partial<UserWorkspaceSnapshot> = {};
        (Object.entries(durableVault.entryOverrides) as Array<[string, { value: any; dirty?: boolean; updatedAtMs?: number }]>).forEach(([k, entry]) => {
          if (entry && entry.value !== undefined) {
            (overridePartial as any)[k] = entry.value;
          }
        });
        if (Object.keys(overridePartial).length > 0) {
          merged = nonDestructiveMergeWorkspaces(merged, overridePartial, baseDefault, {
            authoritativeCurrent: false,
          });
        }
      }
      if (Object.keys(localDirtySlices).length > 0) {
        const slicePartial: Partial<UserWorkspaceSnapshot> = {};
        Object.entries(localDirtySlices).forEach(([k, slice]) => {
          if (slice && slice.value !== undefined) {
            (slicePartial as any)[k] = slice.value;
          }
        });
        if (Object.keys(slicePartial).length > 0) {
          merged = nonDestructiveMergeWorkspaces(
            { ...merged, ...slicePartial } as UserWorkspaceSnapshot,
            merged,
            baseDefault,
            { authoritativeCurrent: false }
          );
        }
      }
      if (serverRes && hasMeaningfulWorkspaceData(serverRes)) {
        if (serverRes.updatedAtMs) setServerBackupUpdatedAtMs(Number(serverRes.updatedAtMs) || Date.now());
        merged = nonDestructiveMergeWorkspaces(merged, serverRes, baseDefault, {
          authoritativeCurrent: false,
        });
      }

      if (merged.profile) {
        profileRef.current = merged.profile;
        setProfile(merged.profile);
      }
      if (merged.harianPM) {
        const normPm = normalizeHarianPM(merged.harianPM);
        harianPMRef.current = normPm;
        setHarianPM(normPm);
      }
      if (merged.harianPmByDate) {
        harianPmByDateRef.current = merged.harianPmByDate;
        setHarianPmByDate(merged.harianPmByDate);
      }
      if (merged.foodCost) {
        foodCostDaysRef.current = merged.foodCost;
        setFoodCostDays(merged.foodCost);
      }
      if (merged.foodCostByDate) {
        foodCostByDateRef.current = merged.foodCostByDate;
        setFoodCostByDate(merged.foodCostByDate);
      }
      if (merged.menu) {
        masterMenuRef.current = merged.menu;
        setMasterMenu(merged.menu);
      }
      if (merged.sopData) {
        const nextSop = { ...DEFAULT_SOP_STATE, ...merged.sopData };
        sopDataRef.current = nextSop;
        setSopData(nextSop);
      }
      if (merged.ikssData) {
        const nextIkss = { ...DEFAULT_IKSS_STATE, ...merged.ikssData };
        ikssDataRef.current = nextIkss;
        setIkssData(nextIkss);
      }
      if (merged.notaData) {
        notaDataRef.current = merged.notaData;
        setNotaData(merged.notaData);
      }
      if (merged.foodCostExtras) {
        foodCostExtrasRef.current = merged.foodCostExtras;
        setFoodCostExtras(merged.foodCostExtras);
      }
      if (Array.isArray(merged.savedPeriods)) {
        savedPeriodsRef.current = merged.savedPeriods;
        setSavedPeriods(merged.savedPeriods);
      }
      if (Array.isArray(merged.docArchives)) {
        docArchivesRef.current = merged.docArchives;
        setDocArchives(merged.docArchives);
      }

      writeLocalUserVault(user.uid, merged);
      void saveDurableVaultSnapshot(user.uid, merged);
      const ok = canAutoSyncCloud
        ? await flushPendingWorkspaceWrites({
            forceKeys: [
              "profile",
              "harianPM",
              "harianPmByDate",
              "foodCost",
              "foodCostByDate",
              "menu",
              "sopData",
              "ikssData",
              "notaData",
              "foodCostExtras",
              "savedPeriods",
              "docArchives",
            ],
          })
        : false;
      setAutoArchiveToast(
        ok
          ? "Seluruh cadangan lokal & server berhasil digabungkan dan disimpan permanen."
          : "Cadangan berhasil digabungkan di perangkat lokal; unggahan awan akan dilanjutkan otomatis."
      );
      setTimeout(() => {
        setAutoArchiveToast((cur) =>
          cur?.includes("digabungkan") ? null : cur
        );
      }, 4200);
    } finally {
      setIsManualSyncing(false);
    }
  }, [
    user?.uid,
    isDemoUser,
    isManualSyncing,
    isMainAdminAccount,
    canAutoSyncCloud,
    buildCurrentWorkspaceSnapshot,
    flushPendingWorkspaceWrites,
  ]);

  const saveSyncProps = useMemo<WorkspaceSaveSyncProps>(
    () => ({
      activePanelId: activeTab,
      commitState: cloudCommitState,
      pendingKeysCount: pendingDirtyKeyList.length,
      cloudStatusMessage,
      isCloudActive: canAutoSyncCloud,
      isDemoUser,
      isSyncing: isManualSyncing,
      backupProvider: backupDbStatus.provider,
      isAdminUser,
      vaultStats: durableVaultStats,
      supabaseSync: null,
      neonSync: {
        configured: Boolean(backupDbStatus.neonServerConfigured),
        isSyncing: Boolean(
          (isManualSyncing || cloudCommitState?.status === "saving") &&
            backupDbStatus.neonServerConfigured
        ),
        lastOk: backupDbStatus.lastNeonMirrorOk ?? null,
        lastAtIso: backupDbStatus.lastNeonMirrorAtIso ?? null,
        lastError: backupDbStatus.lastNeonMirrorError ?? null,
      },
      onSaveNow: handleAtomicSaveNow,
      onOpenSaveGuide: () => setShowSaveGuideModal(true),
      onOpenBackupSetup: isAdminUser
        ? () => {
            setOpenBackupSetupInAdmin(true);
            setActiveTab("admin");
            window.scrollTo({ top: 0, behavior: "smooth" });
          }
        : undefined,
    }),
    [
      activeTab,
      cloudCommitState,
      pendingDirtyKeyList.length,
      cloudStatusMessage,
      canAutoSyncCloud,
      isDemoUser,
      isManualSyncing,
      backupDbStatus.provider,
      backupDbStatus.neonServerConfigured,
      backupDbStatus.lastNeonMirrorOk,
      backupDbStatus.lastNeonMirrorAtIso,
      backupDbStatus.lastNeonMirrorError,
      isAdminUser,
      durableVaultStats,
      supabaseSyncState,
      handleAtomicSaveNow,
    ]
  );

  // Save states to local storage (ONLY when logged in & tenant hydration completed — never pollute guest/waiting sessions)
  const canPersistLocalWorkspace = Boolean(user?.uid && (isDemoUser || loadedCloudUid === user.uid));

  useEffect(() => {
    if (!canPersistLocalWorkspace || !activeTab) return;
    safeWriteStorage("sisper_active_tab", activeTab);
    if (user?.uid) {
      writeSavedLastStage(user.uid, {
        activeTab,
        activePlanningDay,
        activeCalendarDate,
      });
    }
  }, [canPersistLocalWorkspace, user?.uid, activeTab, activePlanningDay, activeCalendarDate]);

  useEffect(() => {
    if (!canPersistLocalWorkspace || !user) return;
    safeWriteStorage("kop_left_logo_crop", JSON.stringify(leftLogoCrop));
    scheduleCloudSaveIfChanged("leftLogoCrop", leftLogoCrop);
  }, [canPersistLocalWorkspace, user, leftLogoCrop, canAutoSyncCloud]);

  useEffect(() => {
    if (!canPersistLocalWorkspace || !user) return;
    safeWriteStorage("kop_right_logo_crop", JSON.stringify(rightLogoCrop));
    scheduleCloudSaveIfChanged("rightLogoCrop", rightLogoCrop);
  }, [canPersistLocalWorkspace, user, rightLogoCrop, canAutoSyncCloud]);

  useEffect(() => {
    if (!canPersistLocalWorkspace || !user) return;
    safeWriteStorage("kop_paper_size", paperSize);
    scheduleCloudSaveIfChanged("paperSize", paperSize);
  }, [canPersistLocalWorkspace, user, paperSize, canAutoSyncCloud]);

  useEffect(() => {
    if (!canPersistLocalWorkspace || !user) return;
    safeWriteStorage("sisper_profile", JSON.stringify(profile));
    scheduleCloudSaveIfChanged("profile", profile);
  }, [canPersistLocalWorkspace, user, profile, canAutoSyncCloud]);

  useEffect(() => {
    if (!canPersistLocalWorkspace || !user) return;
    safeWriteStorage("sisper_sekolah", JSON.stringify(sekolahPM));
    scheduleCloudSaveIfChanged("sekolah", sekolahPM);
  }, [canPersistLocalWorkspace, user, sekolahPM, canAutoSyncCloud]);

  useEffect(() => {
    if (!canPersistLocalWorkspace || !user) return;
    safeWriteStorage("sisper_tigab", JSON.stringify(tigaBPM));
    scheduleCloudSaveIfChanged("tigab", tigaBPM);
  }, [canPersistLocalWorkspace, user, tigaBPM, canAutoSyncCloud]);

  useEffect(() => {
    if (!canPersistLocalWorkspace || !user) return;
    safeWriteStorage("sisper_menu", JSON.stringify(masterMenu));
    scheduleCloudSaveIfChanged("menu", masterMenu);
  }, [canPersistLocalWorkspace, user, masterMenu, canAutoSyncCloud]);

  useEffect(() => {
    if (!canPersistLocalWorkspace || !user) return;
    safeWriteStorage("sisper_food_cost", JSON.stringify(foodCostDays));
    scheduleCloudSaveIfChanged("foodCost", foodCostDays);
  }, [canPersistLocalWorkspace, user, foodCostDays, canAutoSyncCloud]);

  useEffect(() => {
    if (!canPersistLocalWorkspace || !user) return;
    safeWriteStorage("sisper_harian_pm", JSON.stringify(harianPM));
    scheduleCloudSaveIfChanged("harianPM", harianPM);
  }, [canPersistLocalWorkspace, user, harianPM, canAutoSyncCloud]);

  useEffect(() => {
    if (!canPersistLocalWorkspace || !user) return;
    try {
      const serialized = JSON.stringify(harianPmByDate);
      const rawMirrorCap = isDemoUser ? 1_500_000 : 160_000;
      if (serialized.length < rawMirrorCap) {
        safeWriteStorage("sisper_harian_pm_by_date", serialized);
      } else if (!isDemoUser) {
        try {
          localStorage.removeItem("sisper_harian_pm_by_date");
        } catch {}
      }
      if (serialized.length < 12_000_000) {
        scheduleCloudSaveIfChanged("harianPmByDate", harianPmByDate, serialized);
      }
    } catch {}
  }, [canPersistLocalWorkspace, user, isDemoUser, harianPmByDate, canAutoSyncCloud]);

  useEffect(() => {
    if (!canPersistLocalWorkspace || !user) return;
    try {
      const serialized = JSON.stringify(foodCostByDate);
      const rawMirrorCap = isDemoUser ? 1_500_000 : 160_000;
      if (serialized.length < rawMirrorCap) {
        safeWriteStorage("sisper_food_cost_by_date", serialized);
      } else if (!isDemoUser) {
        try {
          localStorage.removeItem("sisper_food_cost_by_date");
        } catch {}
      }
      if (serialized.length < 12_000_000) {
        scheduleCloudSaveIfChanged("foodCostByDate", foodCostByDate, serialized);
      }
    } catch {}
  }, [canPersistLocalWorkspace, user, isDemoUser, foodCostByDate, canAutoSyncCloud]);

  useEffect(() => {
    if (!canPersistLocalWorkspace || !user) return;
    // TKPI 2020 is permanently bundled in the app as a shared read-only reference.
    // Persist ONLY optional user-added custom rows locally — zero Firestore or Supabase reads/writes!
    const customDelta =
      safeReadStorage("sisper_tkpi_cleared") === "true" && tkpiList.length === 0
        ? []
        : extractCustomTkpiDelta(tkpiList);
    safeWriteStorage("sisper_tkpi_list", JSON.stringify(customDelta));
  }, [canPersistLocalWorkspace, user, tkpiList]);

  useEffect(() => {
    if (!canPersistLocalWorkspace || !user) return;
    safeWriteStorage("kop_line1", kopLine1);
    scheduleCloudSaveIfChanged("kopLine1", kopLine1);
  }, [canPersistLocalWorkspace, user, kopLine1, canAutoSyncCloud]);

  useEffect(() => {
    if (!canPersistLocalWorkspace || !user) return;
    safeWriteStorage("kop_line2", kopLine2);
    scheduleCloudSaveIfChanged("kopLine2", kopLine2);
  }, [canPersistLocalWorkspace, user, kopLine2, canAutoSyncCloud]);

  useEffect(() => {
    if (!canPersistLocalWorkspace || !user) return;
    safeWriteStorage("kop_line3", kopLine3);
    scheduleCloudSaveIfChanged("kopLine3", kopLine3);
  }, [canPersistLocalWorkspace, user, kopLine3, canAutoSyncCloud]);

  useEffect(() => {
    if (!canPersistLocalWorkspace || !user) return;
    safeWriteStorage("kop_line4", kopLine4);
    scheduleCloudSaveIfChanged("kopLine4", kopLine4);
  }, [canPersistLocalWorkspace, user, kopLine4, canAutoSyncCloud]);

  useEffect(() => {
    if (!canPersistLocalWorkspace || !user) return;
    safeWriteStorage("sisper_cek_gizi_items", JSON.stringify(cekGiziItems));
    scheduleCloudSaveIfChanged("cekGiziItems", cekGiziItems);
  }, [canPersistLocalWorkspace, user, cekGiziItems, canAutoSyncCloud]);

  useEffect(() => {
    if (!canPersistLocalWorkspace || !user) return;
    const compacted = compactSavedPeriodsForCloud(savedPeriods);
    try {
      safeWriteStorage("sisper_saved_periods", JSON.stringify(compacted));
    } catch {}
    const serialized = JSON.stringify(compacted);
    scheduleCloudSaveIfChanged("savedPeriods", compacted, serialized);
  }, [canPersistLocalWorkspace, user, savedPeriods, canAutoSyncCloud]);

  useEffect(() => {
    if (!canPersistLocalWorkspace || !user) return;
    try {
      const compacted = compactDocArchivesForCloud(docArchives);
      const serialized = JSON.stringify(compacted);
      const rawMirrorCap = isDemoUser ? 1_200_000 : 160_000;
      if (serialized.length < rawMirrorCap) {
        safeWriteStorage("sisper_doc_archives", serialized);
      } else if (!isDemoUser) {
        try {
          localStorage.removeItem("sisper_doc_archives");
        } catch {}
      }
      if (serialized.length < 12_000_000) {
        scheduleCloudSaveIfChanged("docArchives", compacted, serialized);
      }
    } catch {}
  }, [canPersistLocalWorkspace, user, isDemoUser, docArchives, canAutoSyncCloud]);

  useEffect(() => {
    if (!canPersistLocalWorkspace || !user) return;
    safeWriteStorage("sisper_pm_settings", JSON.stringify(pmSettings));
    scheduleCloudSaveIfChanged("pmSettings", pmSettings);
  }, [canPersistLocalWorkspace, user, pmSettings, canAutoSyncCloud]);

  useEffect(() => {
    if (!canPersistLocalWorkspace || !user) return;
    safeWriteStorage("sisper_kop_config", JSON.stringify(kopConfig));
    scheduleCloudSaveIfChanged("kopConfig", kopConfig);
  }, [canPersistLocalWorkspace, user, kopConfig, canAutoSyncCloud]);

  useEffect(() => {
    if (!canPersistLocalWorkspace || !user) return;
    safeWriteStorage("sisper_bumbu_pct", String(bumbuPct));
    scheduleCloudSaveIfChanged("bumbuPct", bumbuPct);
  }, [canPersistLocalWorkspace, user, bumbuPct, canAutoSyncCloud]);

  useEffect(() => {
    if (!canPersistLocalWorkspace || !user) return;
    try {
      const serialized = JSON.stringify(ikssData);
      const rawMirrorCap = isDemoUser ? 1_200_000 : 160_000;
      if (serialized.length < rawMirrorCap) {
        safeWriteStorage("sisper_ikss_data", serialized);
      } else if (!isDemoUser) {
        try {
          localStorage.removeItem("sisper_ikss_data");
        } catch {}
      }
      if (serialized.length < 12_000_000) {
        scheduleCloudSaveIfChanged("ikssData", ikssData, serialized);
      }
    } catch {}
  }, [canPersistLocalWorkspace, user, isDemoUser, ikssData, canAutoSyncCloud]);

  useEffect(() => {
    if (!canPersistLocalWorkspace || !user) return;
    try {
      const serialized = JSON.stringify(sopData);
      const rawMirrorCap = isDemoUser ? 1_200_000 : 160_000;
      if (serialized.length < rawMirrorCap) {
        safeWriteStorage("sisper_sop_data", serialized);
      } else if (!isDemoUser) {
        try {
          localStorage.removeItem("sisper_sop_data");
        } catch {}
      }
      if (serialized.length < 12_000_000) {
        scheduleCloudSaveIfChanged("sopData", sopData, serialized);
      }
    } catch {}
  }, [canPersistLocalWorkspace, user, isDemoUser, sopData, canAutoSyncCloud]);

  useEffect(() => {
    if (!canPersistLocalWorkspace || !user) return;
    mirrorFoodCostExtrasToScoped(user.uid, foodCostExtras);
    try {
      const serialized = JSON.stringify(foodCostExtras);
      if (serialized.length < 12_000_000) {
        scheduleCloudSaveIfChanged("foodCostExtras", foodCostExtras, serialized);
      }
    } catch {}
  }, [canPersistLocalWorkspace, user, foodCostExtras, canAutoSyncCloud]);

  useEffect(() => {
    if (!canPersistLocalWorkspace || !user) return;
    mirrorNotaDataToScoped(user.uid, notaData);
    try {
      const serialized = JSON.stringify(notaData);
      if (serialized.length < 12_000_000) {
        scheduleCloudSaveIfChanged("notaData", notaData, serialized);
      }
    } catch {}
  }, [canPersistLocalWorkspace, user, notaData, canAutoSyncCloud]);

  useEffect(() => {
    if (!canPersistLocalWorkspace || !user || !handbookCover) return;
    if (user.email) writeHandbookCoverLocal(user.email, handbookCover);
    try {
      const serialized = JSON.stringify(handbookCover);
      if (serialized.length < 12_000_000) {
        scheduleCloudSaveIfChanged("handbookCover", handbookCover, serialized);
      }
    } catch {}
  }, [canPersistLocalWorkspace, user, handbookCover, canAutoSyncCloud]);

  // Recipient totals (using Day 1 as default baseline display)
  const defaultDayCounts = getCountsForDay(harianPM, 1);
  const totalSekolahSiswa = defaultDayCounts.pmKecilSekolah + defaultDayCounts.pmBesarSekolah;
  const total3BOrang = defaultDayCounts.totalBalita + defaultDayCounts.totalBumil + defaultDayCounts.totalBusui;
  const grandTotalRecipients = totalSekolahSiswa + total3BOrang;

  // State for adding custom TKPI item manually (TKPI 2020 Table Format)
  const [newTkpiItem, setNewTkpiItem] = useState<Partial<TKPIItem>>({
    id: "",
    no: undefined,
    nama: "",
    sumber: "TKPI 2020 / Kustom",
    kategori: "Serealia & Olahannya",
    beratStandar: 100,
    bdd: 100,
    energi: 0,
    protein: 0,
    lemak: 0,
    kh: 0,
    serat: 0,
    abu: 0,
    ca: 0,
    p: 0,
    fe: 0,
    na: 0,
    k: 0,
    cu: 0,
    zn: 0,
    retinol: 0,
    b_karoten: 0,
    kartotal: 0,
    thiamin: 0,
    riboflavin: 0,
    niasin: 0,
    vit_c: 0,
    air: 0
  });

  const handleAddTkpiSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTkpiItem.nama || !newTkpiItem.nama.trim()) {
      showTkpiNotice("error", "Mohon masukkan NAMA BAHAN terlebih dahulu.");
      return;
    }
    localStorage.removeItem("sisper_tkpi_cleared");
    const nextNo = newTkpiItem.no ? Number(newTkpiItem.no) : tkpiList.reduce((max, item) => Math.max(max, item.no || 0), 0) + 1;
    const slug = (newTkpiItem.nama || "").toLowerCase().replace(/[^a-z0-9]/g, "_") + "_" + Date.now();
    const finalItem: TKPIItem = {
      id: slug,
      no: nextNo,
      nama: newTkpiItem.nama.trim(),
      sumber: newTkpiItem.sumber || "Kustom",
      kategori: newTkpiItem.kategori || "Makanan & Lainnya",
      beratStandar: Number(newTkpiItem.beratStandar) || 100,
      bdd: Number(newTkpiItem.bdd) || 100,
      energi: Number(newTkpiItem.energi) || 0,
      protein: Number(newTkpiItem.protein) || 0,
      lemak: Number(newTkpiItem.lemak) || 0,
      kh: Number(newTkpiItem.kh) || 0,
      serat: Number(newTkpiItem.serat) || 0,
      abu: Number(newTkpiItem.abu) || 0,
      ca: Number(newTkpiItem.ca) || 0,
      p: Number(newTkpiItem.p) || 0,
      fe: Number(newTkpiItem.fe) || 0,
      na: Number(newTkpiItem.na) || 0,
      k: Number(newTkpiItem.k) || 0,
      cu: Number(newTkpiItem.cu) || 0,
      zn: Number(newTkpiItem.zn) || 0,
      retinol: Number(newTkpiItem.retinol) || 0,
      b_karoten: Number(newTkpiItem.b_karoten) || 0,
      kartotal: Number(newTkpiItem.kartotal) || 0,
      thiamin: Number(newTkpiItem.thiamin) || 0,
      riboflavin: Number(newTkpiItem.riboflavin) || 0,
      niasin: Number(newTkpiItem.niasin) || 0,
      vit_c: Number(newTkpiItem.vit_c) || 0,
      air: Number(newTkpiItem.air) || 0,
      isCustom: true
    };

    handleSetTkpiListSync((prev) => [finalItem, ...prev]);
    showTkpiNotice("success", `Bahan "${finalItem.nama}" berhasil ditambahkan sesuai format tabel TKPI 2020.`);
    
    // Reset form
    setNewTkpiItem({
      id: "",
      no: undefined,
      nama: "",
      sumber: "TKPI 2020 / Kustom",
      kategori: finalItem.kategori,
      beratStandar: 100,
      bdd: 100,
      energi: 0,
      protein: 0,
      lemak: 0,
      kh: 0,
      serat: 0,
      abu: 0,
      ca: 0,
      p: 0,
      fe: 0,
      na: 0,
      k: 0,
      cu: 0,
      zn: 0,
      retinol: 0,
      b_karoten: 0,
      kartotal: 0,
      thiamin: 0,
      riboflavin: 0,
      niasin: 0,
      vit_c: 0,
      air: 0
    });
  };

  const handleDownloadTemplate = async () => {
    const XLSX = await import("xlsx");
    // Official TKPI 2020 spreadsheet column format
    const headers = [
      "NO",
      "NAMA BAHAN",
      "SUMBER",
      "BERAT STANDAR",
      "% BDD",
      "ENERGI",
      "PROTEIN",
      "LEMAK",
      "KH",
      "SERAT",
      "ABU",
      "KALSIUM",
      "FOSFOR",
      "BESI",
      "NATRIUM",
      "KALIUM",
      "TEMBAGA",
      "SENG",
      "RETINOL",
      "BKAR",
      "KARTOTAL",
      "THIAMIN",
      "RIBOFLAVIN",
      "NIASIN",
      "VIT_C",
      "AIR",
      "KATEGORI"
    ];

    const sampleRow = {
      "NO": 1191,
      "NAMA BAHAN": "Susu Kambing Segar",
      "SUMBER": "TKPI 2020 / Lokal",
      "BERAT STANDAR": 100,
      "% BDD": 100,
      "ENERGI": 64,
      "PROTEIN": 4.3,
      "LEMAK": 2.3,
      "KH": 6.6,
      "SERAT": 0,
      "ABU": 0.8,
      "KALSIUM": 98,
      "FOSFOR": 78,
      "BESI": 2.7,
      "NATRIUM": 35,
      "KALIUM": 145,
      "TEMBAGA": 0.05,
      "SENG": 0.3,
      "RETINOL": 37,
      "BKAR": 0,
      "KARTOTAL": 0,
      "THIAMIN": 0.05,
      "RIBOFLAVIN": 0.14,
      "NIASIN": 0.2,
      "VIT_C": 1,
      "AIR": 85.9,
      "KATEGORI": "Susu & Olahannya"
    };

    const ws = XLSX.utils.json_to_sheet([sampleRow], { header: headers });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Template_TKPI_2020");
    XLSX.writeFile(wb, "Template_Database_TKPI_2020.xlsx");
  };

  const resizeAndCompressImage = (file: File, maxWidth = 300, maxHeight = 300, quality = 0.75): Promise<string> => {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = (readerEvent) => {
        const image = new Image();
        image.onload = () => {
          const canvas = document.createElement("canvas");
          let width = image.width;
          let height = image.height;

          if (width > height) {
            if (width > maxWidth) {
              height = Math.round((height * maxWidth) / width);
              width = maxWidth;
            }
          } else {
            if (height > maxHeight) {
              width = Math.round((width * maxHeight) / height);
              height = maxHeight;
            }
          }

          canvas.width = width;
          canvas.height = height;

          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.drawImage(image, 0, 0, width, height);
            const mimeType = file.type === "image/png" ? "image/png" : "image/jpeg";
            const dataUrl = canvas.toDataURL(mimeType, mimeType === "image/jpeg" ? quality : undefined);
            resolve(dataUrl);
          } else {
            resolve(readerEvent.target?.result as string);
          }
        };
        image.onerror = () => {
          resolve(readerEvent.target?.result as string);
        };
        image.src = readerEvent.target?.result as string;
      };
      reader.onerror = () => {
        resolve("");
      };
      reader.readAsDataURL(file);
    });
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (!isAdminUser) {
      showTkpiNotice("error", "Hanya Administrator yang memiliki wewenang untuk mengubah logo utama aplikasi di header.");
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      showTkpiNotice("error", "Ukuran berkas terlalu besar. Silakan pilih gambar di bawah 10 MB.");
      return;
    }

    try {
      const reader = new FileReader();
      reader.onload = (readerEvent) => {
        const img = new Image();
        img.onload = () => {
          setCropImageRatio(img.width / img.height);
          setCropImageSrc(readerEvent.target?.result as string);
          setCropZoom(1.0);
          setCropOffsetX(0);
          setCropOffsetY(0);
          setIsCropModalOpen(true);
        };
        img.src = readerEvent.target?.result as string;
      };
      reader.readAsDataURL(file);
    } catch (err) {
      console.error("Gagal memuat gambar untuk dipotong:", err);
      showTkpiNotice("error", "Gagal memuat gambar. Silakan coba gambar lain.");
    }
  };

  const handleCropMouseDown = (e: React.MouseEvent) => {
    setCropDragging(true);
    setDragStart({ x: e.clientX - cropOffsetX, y: e.clientY - cropOffsetY });
  };

  const handleCropMouseMove = (e: React.MouseEvent) => {
    if (!cropDragging) return;
    setCropOffsetX(e.clientX - dragStart.x);
    setCropOffsetY(e.clientY - dragStart.y);
  };

  const handleCropMouseUp = () => setCropDragging(false);
  const handleCropMouseLeave = () => setCropDragging(false);

  const handleCropTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 1) {
      setCropDragging(true);
      setDragStart({
        x: e.touches[0].clientX - cropOffsetX,
        y: e.touches[0].clientY - cropOffsetY,
      });
    }
  };

  const handleCropTouchMove = (e: React.TouchEvent) => {
    if (!cropDragging) return;
    if (e.touches.length === 1) {
      setCropOffsetX(e.touches[0].clientX - dragStart.x);
      setCropOffsetY(e.touches[0].clientY - dragStart.y);
    }
  };

  const handleCropTouchEnd = () => setCropDragging(false);

  const handleSaveCroppedLogo = () => {
    if (!cropImageSrc) return;
    const img = new Image();
    img.onload = async () => {
      const canvas = document.createElement("canvas");
      canvas.width = 300;
      canvas.height = 300;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, 300, 300);

        const containerSize = 240;
        const targetSize = 300;
        const scaleFactor = targetSize / containerSize;

        let baseWidth = containerSize;
        let baseHeight = containerSize;
        if (cropImageRatio > 1) {
          baseWidth = containerSize * cropImageRatio;
        } else {
          baseHeight = containerSize / cropImageRatio;
        }

        const wDraw = baseWidth * cropZoom * scaleFactor;
        const hDraw = baseHeight * cropZoom * scaleFactor;

        const cx = 150 + (cropOffsetX * scaleFactor);
        const cy = 150 + (cropOffsetY * scaleFactor);

        const xDraw = cx - wDraw / 2;
        const yDraw = cy - hDraw / 2;

        ctx.drawImage(img, xDraw, yDraw, wDraw, hDraw);

        const compressedBase64 = canvas.toDataURL("image/jpeg", 0.85);
        if (compressedBase64 && isAdminUser) {
          // Update ONLY the Admin-controlled Global App Brand Logo (Header & Login) — NEVER touch Profil SPPG KOP logos
          setGlobalAppLogo(compressedBase64);
          safeWriteStorage("sisper_global_app_logo", compressedBase64);
          safeWriteStorage(GLOBAL_LOGO_VERSION_KEY, String(GLOBAL_LOGO_SCHEMA_VERSION));

          try {
            await setDoc(doc(db, "configs", "app_logo"), {
              url: compressedBase64,
              schemaVersion: GLOBAL_LOGO_SCHEMA_VERSION,
              updatedBy: user?.email || "Admin SISPERMBG",
              updatedAt: new Date().toISOString()
            }, { merge: true });
            void getActiveFirebaseIdToken(false).then((idToken) => {
              if (!idToken) return;
              fetch("/api/admin/audit-logs/record", {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  Authorization: `Bearer ${idToken}`,
                },
                body: JSON.stringify({
                  category: "kuota_kontrol",
                  actionLabel: "Pembaruan Logo Global Aplikasi",
                  summary: "Admin memperbarui logo header dan halaman masuk aplikasi SISPERMBG.",
                }),
              }).catch(() => {});
            });
            showTkpiNotice("success", "Logo header utama aplikasi berhasil diperbarui oleh Admin.");
          } catch (err) {
            console.warn("Gagal memperbarui logo global di Firestore:", err);
            showTkpiNotice("error", "Gagal menyimpan logo header aplikasi ke cloud.");
          }
        }
      }
      setIsCropModalOpen(false);
    };
    img.src = cropImageSrc;
  };

  // Admin-only reset for Header App Brand Logo back to default
  const handleResetGlobalAppLogo = async () => {
    if (!isAdminUser) return;
    setGlobalAppLogo(DEFAULT_FALLBACK_LOGO);
    safeWriteStorage("sisper_global_app_logo", DEFAULT_FALLBACK_LOGO);
    safeWriteStorage(GLOBAL_LOGO_VERSION_KEY, String(GLOBAL_LOGO_SCHEMA_VERSION));
    try {
      await setDoc(doc(db, "configs", "app_logo"), {
        url: DEFAULT_FALLBACK_LOGO,
        schemaVersion: GLOBAL_LOGO_SCHEMA_VERSION,
        updatedBy: user?.email || "Admin SISPERMBG",
        updatedAt: new Date().toISOString()
      }, { merge: true });
      void getActiveFirebaseIdToken(false).then((idToken) => {
        if (!idToken) return;
        fetch("/api/admin/audit-logs/record", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            category: "reset_data",
            actionLabel: "Reset Logo Global ke Default",
            summary: "Admin mengembalikan logo header utama aplikasi ke standar default.",
          }),
        }).catch(() => {});
      });
      showTkpiNotice("success", "Logo header utama aplikasi dikembalikan ke standar default.");
    } catch (err) {
      console.warn("Gagal mereset logo global di Firestore:", err);
    }
  };

  // Profil SPPG KOP Left Logo — updates worksheet KOP Surat, durable IndexedDB vault, and immediately flushes to cloud
  const handleUpdateLeftLogo = async (newLogo: string) => {
    const cleaned = sanitizeKopLogoUrl(newLogo);
    userHasCustomLeftLogoRef.current = Boolean(cleaned);
    kopLeftLogoRef.current = cleaned;
    latestStateValuesRef.current.kopLeftLogo = cleaned;
    persistDurableDirtyKey(userUidRef.current, "kopLeftLogo", cleaned);
    setKopLeftLogo(cleaned);
    setCustomLogo(cleaned);
    safeWriteStorage("kop_left_logo", cleaned);

    if (canAutoSyncCloud && user?.uid) {
      await flushPendingWorkspaceWrites({
        forceKeys: ["kopLeftLogo"],
        targetPanels: ["sppg"],
      });
    }
  };

  // Profil SPPG KOP Right Logo — updates worksheet KOP Surat, durable IndexedDB vault, and immediately flushes to cloud
  const handleUpdateRightLogo = async (newLogo: string) => {
    const cleaned = sanitizeKopLogoUrl(newLogo);
    userHasCustomRightLogoRef.current = Boolean(cleaned);
    kopRightLogoRef.current = cleaned;
    latestStateValuesRef.current.kopRightLogo = cleaned;
    persistDurableDirtyKey(userUidRef.current, "kopRightLogo", cleaned);
    setKopRightLogo(cleaned);
    safeWriteStorage("kop_right_logo", cleaned);

    if (canAutoSyncCloud && user?.uid) {
      await flushPendingWorkspaceWrites({
        forceKeys: ["kopRightLogo"],
        targetPanels: ["sppg"],
      });
    }
  };

  // Automatically archive active planning snapshot whenever planning dates change
  const autoArchiveOnDateChange = (prevProfile: SPPGProfile, nextDates: string[]) => {
    const prevDates = (prevProfile.periodeDates || []).filter(Boolean);
    const cleanedNext = (nextDates || []).filter(Boolean);
    if (prevDates.length === 0 || cleanedNext.length === 0) return;
    if (prevDates.join(",") === cleanedNext.join(",")) return;

    const hasExistingContent =
      (foodCostDays || []).some(
        (d) => (d.porsiBesarBahan?.length || 0) > 0 || (d.porsiKecilBahan?.length || 0) > 0 || Boolean(d.namaMenu)
      ) ||
      (masterMenu?.plans || []).some((p) =>
        (p.days || []).some((day) => Boolean(day?.namaMenu || day?.karbohidrat || day?.laukHewani))
      ) ||
      (harianPM || []).some((h) =>
        (h.sasaran || []).some((s) => (s.porsiKecil || 0) > 0 || (s.porsiBesar || 0) > 0)
      );

    if (!hasExistingContent) return;

    const formatShort = (iso: string) => {
      try {
        return new Date(iso + "T00:00:00").toLocaleDateString("id-ID", {
          day: "numeric",
          month: "short",
          year: "2-digit",
        });
      } catch {
        return iso;
      }
    };

    const firstFmt = formatShort(prevDates[0]);
    const lastFmt = formatShort(prevDates[prevDates.length - 1]);
    const dateRangeKey = `${prevDates[0]}__${prevDates[prevDates.length - 1]}`;
    const label =
      prevDates.length === 1
        ? `Arsip Otomatis · ${firstFmt}`
        : `Arsip Otomatis · ${firstFmt} s/d ${lastFmt}`;

    const timestampWib =
      new Date().toLocaleString("id-ID", {
        timeZone: "Asia/Jakarta",
        day: "numeric",
        month: "long",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }) + " WIB";

    const snapshotRecord = {
      id: `auto_${Date.now()}`,
      dateRangeKey,
      namaPeriode: label,
      createdAt: timestampWib,
      updatedAtMs: Date.now(),
      isAutoArchive: true,
      changedModules: ["Perubahan Tanggal Periode"],
      profile: JSON.parse(JSON.stringify(prevProfile)),
      sekolahPM: JSON.parse(JSON.stringify(sekolahPM)),
      tigaBPM: JSON.parse(JSON.stringify(tigaBPM)),
      harianPM: JSON.parse(JSON.stringify(harianPM)),
      masterMenu: JSON.parse(JSON.stringify(masterMenu)),
      foodCostDays: JSON.parse(JSON.stringify(foodCostDays)),
      ikssData: JSON.parse(JSON.stringify({ ...ikssData, photos: {} })),
      sopData: JSON.parse(JSON.stringify(sopData)),
      cekGiziItems: JSON.parse(JSON.stringify(cekGiziItems)),
      pmSettings: JSON.parse(JSON.stringify(pmSettings)),
      bumbuPct,
      kopLines: [kopLine1, kopLine2, kopLine3, kopLine4],
      paperSize,
    };

    handleSetSavedPeriodsSync((prev) => {
      // Update existing auto-archive with same date range so we never spam duplicates
      const existingIdx = prev.findIndex((p: any) => p.dateRangeKey === dateRangeKey && p.isAutoArchive);
      if (existingIdx >= 0) {
        const updated = [...prev];
        updated[existingIdx] = snapshotRecord;
        return compactSavedPeriodsForCloud(updated);
      }
      return compactSavedPeriodsForCloud([snapshotRecord, ...prev]);
    });

    setAutoArchiveToast(
      `Perencanaan periode ${firstFmt}${prevDates.length > 1 ? ` s/d ${lastFmt}` : ""} diarsipkan otomatis dan dapat dibuka kembali kapan saja.`
    );
    setTimeout(() => {
      setAutoArchiveToast((cur) => (cur?.includes(firstFmt) ? null : cur));
    }, 6000);
  };

  const handleTogglePanelLock = useCallback(
    async (panelKey: PanelLockKey, nextLocked: boolean, explicitLockDay?: number) => {
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const resolvedScheduleLockDay =
        panelKey === "schedule" && nextLocked
          ? Math.max(1, Number(explicitLockDay) || activePlanningDay || 1)
          : undefined;
      const baseProfile = profileRef.current || profile;
      const snapshotToPersist: SPPGProfile = {
        ...baseProfile,
        panelLocks: {
          ...(baseProfile.panelLocks || {}),
          [panelKey]: nextLocked,
        },
        panelLockedAt: {
          ...(baseProfile.panelLockedAt || {}),
          ...(nextLocked ? { [panelKey]: nowIso } : {}),
        },
        ...(panelKey === "schedule"
          ? nextLocked
            ? { scheduleLockedDay: resolvedScheduleLockDay }
            : {}
          : {}),
      };
      if (!nextLocked && snapshotToPersist.panelLockedAt) {
        delete snapshotToPersist.panelLockedAt[panelKey];
      }
      if (panelKey === "schedule" && !nextLocked) {
        delete snapshotToPersist.scheduleLockedDay;
      }

      const targetPanels: StoragePanelId[] =
        panelKey === "penerima"
          ? ["sppg", "penerima"]
          : panelKey === "menu" || panelKey === "schedule"
          ? ["sppg", "menu"]
          : panelKey === "foodcost"
          ? ["sppg", "foodcost", "menu"]
          : panelKey === "notalogistik"
          ? ["sppg", "nota"]
          : panelKey === "ikss"
          ? ["sppg", "ikss"]
          : panelKey === "sop"
          ? ["sppg", "sop"]
          : ["sppg"];

      // 1. Instant optimistic state lock (0ms UI feedback)
      profileRef.current = snapshotToPersist;
      latestStateValuesRef.current.profile = snapshotToPersist;
      pendingDirtyKeysRef.current.add("profile");
      syncPendingDirtyListState();
      setProfile(snapshotToPersist);
      // Fast sync only tiny profile doc (~2KB) to prevent main-thread freeze
      safeWriteStorage("sisper_profile", JSON.stringify(snapshotToPersist));

      const panelLabel =
        STORAGE_PANEL_LABELS[targetPanels[targetPanels.length - 1]] || "Lembar Kerja";
      if (nextLocked) {
        setCloudStatusMessage(`Terkunci & Tersimpan Cepat (${panelLabel})`);
      }

      // 2. Non-blocking high-capacity IndexedDB partition save + background cloud sync
      if (user?.uid && !isDemoUser) {
        markLocalKeysDirtySync(user.uid, ["profile"], nowMs);
        const scopedSnap = {
          ...buildCurrentWorkspaceSnapshot(),
          profile: snapshotToPersist,
          dirtyAtMs: nowMs,
        };
        const targetPanelSet = new Set(targetPanels);
        const panelParts = extractWorkspacePartitions(scopedSnap).filter((p) =>
          targetPanelSet.has(p.panel)
        );
        void saveDurablePartitionsBatch(
          user.uid,
          panelParts.map((p) => ({ partition: p, dirty: true, updatedAtMs: nowMs }))
        ).then((res) => {
          if (res.ok) {
            markCloudCommitLocalFastSaved({
              panelLabel,
              partitionCount: res.savedCount,
              savedAtMs: nowMs,
            });
            void refreshDurableVaultStats(user.uid);
          }
        });
      }

      if (canAutoSyncCloud) {
        const panelForceKeys =
          panelKey === "menu" || panelKey === "schedule" ? ["profile", "menu"] : ["profile"];
        setTimeout(() => {
          void flushPendingWorkspaceWritesRef.current?.({
            forceKeys: panelForceKeys,
            targetPanels,
          });
        }, 0);
      }
    },
    [
      user?.uid,
      isDemoUser,
      profile,
      activePlanningDay,
      canAutoSyncCloud,
      buildCurrentWorkspaceSnapshot,
      markCloudCommitLocalFastSaved,
      refreshDurableVaultStats,
      syncPendingDirtyListState,
    ]
  );

  const centralNormalizedMenu = useMemo(
    () => ensureMasterMenuPlans(masterMenu, profile?.periodeDates),
    [masterMenu, profile?.periodeDates]
  );
  const centralScheduleConfig = centralNormalizedMenu.scheduleConfig!;
  const centralPlannedDates = useMemo(
    () => resolvePlannedDates(profile?.periodeDates, centralScheduleConfig),
    [profile?.periodeDates, centralScheduleConfig]
  );
  centralPlannedDatesRef.current = centralPlannedDates;
  activePlanningDateKeyRef.current =
    centralPlannedDates[Math.max(0, (activePlanningDay || 1) - 1)] ||
    activeCalendarDate ||
    todayIsoTick;

  // Immediate dual-sync flush whenever the user switches planning date or calendar day
  const resolvedActiveDateKey = activePlanningDateKeyRef.current;
  useEffect(() => {
    if (!user?.uid || isDemoUser || loadedCloudUid !== user.uid || !canAutoSyncCloud) {
      prevPlanningDateKeyRef.current = resolvedActiveDateKey;
      return;
    }
    const prevDateKey = prevPlanningDateKeyRef.current;
    prevPlanningDateKeyRef.current = resolvedActiveDateKey;
    if (!prevDateKey || prevDateKey === resolvedActiveDateKey) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;

    if (atomicBatchTimerRef.current) {
      clearTimeout(atomicBatchTimerRef.current);
      atomicBatchTimerRef.current = null;
    }
    if (pendingDirtyKeysRef.current.size > 0) {
      void flushPendingWorkspaceWritesRef.current?.().catch(() => {});
    }
  }, [resolvedActiveDateKey, user?.uid, isDemoUser, loadedCloudUid, canAutoSyncCloud]);

  const handleToggleDateLock = useCallback(
    async (
      panelKey: PanelLockKey,
      dayNum: number,
      dateKey: string,
      nextLocked: boolean
    ) => {
      const nowMs = Date.now();
      const legacyDayKey = `day_${dayNum}`;
      const baseProfile = profileRef.current || profile;
      const existingList = baseProfile?.lockedDatesByPanel?.[panelKey] || [];
      const nextList = nextLocked
        ? Array.from(new Set([...existingList, dateKey]))
        : existingList.filter((k) => k !== dateKey && k !== legacyDayKey);

      const snapshotToPersist: SPPGProfile = {
        ...baseProfile,
        lockedDatesByPanel: {
          ...(baseProfile.lockedDatesByPanel || {}),
          [panelKey]: nextList,
        },
      };

      const panelForceKeys: string[] = ["profile"];
      const targetPanels: StoragePanelId[] = ["sppg"];
      if (panelKey === "penerima") {
        panelForceKeys.push("harianPM", "harianPmByDate", "pmSettings");
        targetPanels.push("penerima");
      } else if (panelKey === "menu") {
        panelForceKeys.push("menu");
        targetPanels.push("menu");
      } else if (panelKey === "foodcost") {
        panelForceKeys.push("foodCost", "foodCostByDate", "foodCostExtras", "bumbuPct", "menu");
        targetPanels.push("foodcost", "menu");
      } else if (panelKey === "notalogistik") {
        panelForceKeys.push("notaData", "foodCost", "foodCostByDate");
        targetPanels.push("nota");
      } else if (panelKey === "ikss") {
        panelForceKeys.push("ikssData");
        targetPanels.push("ikss");
      } else if (panelKey === "sop") {
        panelForceKeys.push("sopData");
        targetPanels.push("sop");
      }

      // 1. Instant optimistic lock state update (0ms UI feedback)
      profileRef.current = snapshotToPersist;
      latestStateValuesRef.current.profile = snapshotToPersist;
      setProfile(snapshotToPersist);
      panelForceKeys.forEach((k) => pendingDirtyKeysRef.current.add(k));
      syncPendingDirtyListState();

      // Sync ONLY the tiny profile lock metadata (<2KB) — avoid blocking main thread with all 9 panels
      safeWriteStorage("sisper_profile", JSON.stringify(snapshotToPersist));

      const sectionLabel =
        panelKey === "penerima"
          ? "PM"
          : panelKey === "menu"
          ? "Menu"
          : panelKey === "foodcost"
          ? "Food Cost"
          : panelKey === "notalogistik"
          ? "PO Bahan"
          : panelKey === "ikss"
          ? "IKSS"
          : panelKey === "sop"
          ? "SOP"
          : "Update Tanggal";

      if (nextLocked) {
        setCloudStatusMessage(`Terkunci & Tersimpan Cepat (${sectionLabel} · ${dateKey})`);
      }

      // 2. Non-blocking high-capacity IndexedDB partition commit (isolated to active worksheet + date)
      if (user?.uid && !isDemoUser) {
        markLocalKeysDirtySync(user.uid, panelForceKeys, nowMs);
        const scopedSnap = {
          ...buildCurrentWorkspaceSnapshot(),
          profile: snapshotToPersist,
          dirtyAtMs: nowMs,
        };
        const targetPanelSet = new Set(targetPanels);
        const datePanelParts = extractWorkspacePartitions(scopedSnap).filter((p) => {
          if (!targetPanelSet.has(p.panel)) return false;
          if (p.kind === "panel_date" && dateKey && p.dateKey && p.dateKey !== dateKey) return false;
          return true;
        });
        void saveDurablePartitionsBatch(
          user.uid,
          datePanelParts.map((p) => ({ partition: p, dirty: true, updatedAtMs: nowMs }))
        ).then((res) => {
          if (res.ok) {
            markCloudCommitLocalFastSaved({
              panelLabel: `${sectionLabel} · ${dateKey}`,
              partitionCount: res.savedCount,
              savedAtMs: nowMs,
            });
            void refreshDurableVaultStats(user.uid);
          }
        });
      }

      if (canAutoSyncCloud) {
        markDatesModified([dateKey], sectionLabel);
        setTimeout(() => {
          void flushPendingWorkspaceWritesRef.current?.({
            forceKeys: panelForceKeys,
            targetPanels,
            targetDateKey: dateKey,
          });
        }, 0);
      }
    },
    [
      user?.uid,
      isDemoUser,
      profile,
      canAutoSyncCloud,
      markDatesModified,
      buildCurrentWorkspaceSnapshot,
      markCloudCommitLocalFastSaved,
      refreshDurableVaultStats,
      syncPendingDirtyListState,
    ]
  );

  const lockedFoodCostKeys = useMemo(
    () => profile?.lockedDatesByPanel?.foodcost || [],
    [profile?.lockedDatesByPanel]
  );

  const allLockedDateKeys = useMemo(() => {
    const panels = profile?.lockedDatesByPanel || {};
    const combined = new Set<string>();
    Object.values(panels).forEach((arr) => {
      if (Array.isArray(arr)) {
        arr.forEach((k) => {
          if (typeof k === "string" && k.trim()) combined.add(k.trim());
        });
      }
    });
    return Array.from(combined);
  }, [profile?.lockedDatesByPanel]);

  const filledFoodCostDays = useMemo(() => {
    const totalDays = Math.max(centralPlannedDates.length, 1);
    const filled: number[] = [];
    for (let d = 1; d <= totalDays; d++) {
      const dateStr = centralPlannedDates[d - 1] || "";
      const dayRecords = foodCostDays.filter(
        (fc) =>
          Number(fc.hariKe) === d &&
          (!isIsoDateString(fc.tanggal) || !isIsoDateString(dateStr) || fc.tanggal === dateStr)
      );
      const hasContent = dayRecords.some(
        (fc) =>
          (fc.porsiBesarBahan && fc.porsiBesarBahan.length > 0) ||
          (fc.porsiKecilBahan && fc.porsiKecilBahan.length > 0) ||
          (fc.categoryEntries &&
            fc.categoryEntries.some(
              (entry) => entry.bahanList && entry.bahanList.length > 0
            )) ||
          Boolean(fc.namaMenu && fc.namaMenu.trim())
      );
      if (hasContent) filled.push(d);
    }
    return filled;
  }, [foodCostDays, centralPlannedDates]);

  const activeTabScheduleStats = useMemo(() => {
    const totalDays = Math.max(centralPlannedDates.length, 1);
    const countLocked = (keys: string[]) =>
      Array.from({ length: totalDays }).filter((_, idx) =>
        isDateLockedInList(keys, centralPlannedDates, idx + 1)
      ).length;

    if (activeTab === "penerima") {
      const filledCount = Array.from({ length: totalDays }).filter((_, idx) => {
        const day = harianPM.find((h) => Number(h.hariKe) === idx + 1) || harianPM[idx];
        const hasSasaran = Boolean(
          day?.sasaran?.some(
            (s) =>
              (s.porsiBesar || 0) +
                (s.porsiKecil || 0) +
                (s.alergiBesar || 0) +
                (s.alergiKecil || 0) >
              0
          )
        );
        const hasUraian = Boolean(day?.uraian && day.uraian.length > 0);
        return hasSasaran || hasUraian;
      }).length;
      return {
        label: "Penerima Manfaat",
        filledCount,
        lockedCount: countLocked(profile?.lockedDatesByPanel?.penerima || []),
      };
    }

    if (activeTab === "menu") {
      const plans = centralNormalizedMenu.plans || [];
      const filledCount = Array.from({ length: totalDays }).filter((_, idx) => {
        const dateStr = centralPlannedDates[idx] || "";
        return plans.some((p) => {
          const item = (isIsoDateString(dateStr) ? p.daysByDate?.[dateStr] : undefined) || p.days?.[idx];
          return Boolean(
            item &&
              (item.namaMenu ||
                item.karbohidrat ||
                item.laukHewani ||
                item.laukNabati ||
                item.sayur ||
                item.buah ||
                item.susu ||
                item.buahSusu)
          );
        });
      }).length;
      return {
        label: "Master Menu",
        filledCount,
        lockedCount: countLocked(profile?.lockedDatesByPanel?.menu || []),
      };
    }

    if (activeTab === "ikss") {
      const posts = ikssData?.dailyPosts || {};
      const overrides = ikssData?.dayOverrides || {};
      const photos = ikssData?.photos || {};
      const filledCount = Array.from({ length: totalDays }).filter((_, idx) => {
        const d = idx + 1;
        const dateStr = centralPlannedDates[idx] || "";
        const hasPost = Object.keys(posts).some((k) => {
          const post = posts[k];
          if (!post || (!post.posted && !post.customMenuName?.trim())) return false;
          if (dateStr && k.endsWith(`__date_${dateStr}`)) return true;
          if (k.endsWith(`__day_${d}`) || k === `day_${d}`) {
            return !dateStr || !post.dateStr || post.dateStr === dateStr;
          }
          return false;
        });
        const hasOv = Object.keys(overrides).some((k) => {
          const ov = overrides[k];
          if (!ov) return false;
          if (dateStr && k.endsWith(`__date_${dateStr}`)) return true;
          if (k.endsWith(`__day_${d}`) || k === String(d)) {
            return !dateStr || !ov.dateStr || ov.dateStr === dateStr;
          }
          return false;
        });
        const hasPhoto = Object.keys(photos).some((k) => {
          if (!photos[k]) return false;
          if (dateStr && k.endsWith(`__date_${dateStr}`)) return true;
          if (k.endsWith(`__day_${d}`) || k === `day_${d}`) {
            const linkedDate = posts[k]?.dateStr;
            return !dateStr || !linkedDate || linkedDate === dateStr;
          }
          return false;
        });
        return filledFoodCostDays.includes(d) || hasPost || hasOv || hasPhoto;
      }).length;
      return {
        label: "Menu IKSS",
        filledCount,
        lockedCount: countLocked(profile?.lockedDatesByPanel?.ikss || []),
      };
    }

    if (activeTab === "sop") {
      const isDateKeyMatch = (k: string, dStr: string) => k === dStr || k.endsWith(`__${dStr}`);
      const filledCount = Array.from({ length: totalDays }).filter((_, idx) => {
        const dateStr = centralPlannedDates[idx];
        if (!dateStr) return false;
        const orgDict = sopData?.organoleptikByDate;
        const hasOrgano = orgDict
          ? Object.keys(orgDict).some((k) => {
              const v = orgDict[k];
              return (
                isDateKeyMatch(k, dateStr) &&
                Boolean(v) &&
                ((v?.rows?.length || 0) > 0 || Boolean(v?.namaPemeriksa))
              );
            })
          : false;
        const sampDict = sopData?.sampelByDate;
        const hasSampel = sampDict
          ? Object.keys(sampDict).some((k) => {
              const v = sampDict[k];
              return (
                isDateKeyMatch(k, dateStr) &&
                Boolean(v) &&
                (Boolean(v?.namaMakanan) ||
                  Boolean(v?.namaPetugas) ||
                  Boolean(v?.pengantaran) ||
                  (v?.extraKloter?.length || 0) > 0)
              );
            })
          : false;
        const penyDict = sopData?.penyimpananByDate;
        const hasPenyimpanan = penyDict
          ? Object.keys(penyDict).some((k) => {
              const v = penyDict[k];
              return (
                isDateKeyMatch(k, dateStr) &&
                Boolean(v) &&
                (Boolean(v?.kodeIdentitas) || Boolean(v?.namaPenanggungJawab))
              );
            })
          : false;
        const suhuMasakDict = sopData?.suhuMasakByDate;
        const hasSuhuMasak = suhuMasakDict
          ? Object.keys(suhuMasakDict).some(
              (k) => isDateKeyMatch(k, dateStr) && Boolean(suhuMasakDict[k])
            )
          : false;
        const suhuOmprengDict = sopData?.suhuOmprengByDate;
        const hasSuhuOmpreng = suhuOmprengDict
          ? Object.keys(suhuOmprengDict).some(
              (k) => isDateKeyMatch(k, dateStr) && Boolean(suhuOmprengDict[k])
            )
          : false;
        const pemorsianDict = sopData?.pemorsianByDate;
        const hasPemorsian = pemorsianDict
          ? Object.keys(pemorsianDict).some(
              (k) => isDateKeyMatch(k, dateStr) && Boolean(pemorsianDict[k])
            )
          : false;
        const pendinginanDict = sopData?.pendinginanByDate;
        const hasPendinginan = pendinginanDict
          ? Object.keys(pendinginanDict).some(
              (k) => isDateKeyMatch(k, dateStr) && Boolean(pendinginanDict[k])
            )
          : false;
        return (
          hasOrgano ||
          hasPemorsian ||
          hasSampel ||
          hasPenyimpanan ||
          hasSuhuMasak ||
          hasPendinginan ||
          hasSuhuOmpreng
        );
      }).length;
      return {
        label: "Form SOP",
        filledCount,
        lockedCount: countLocked(profile?.lockedDatesByPanel?.sop || []),
      };
    }

    if (activeTab === "notalogistik") {
      return {
        label: "PO Bahan",
        filledCount: filledFoodCostDays.length,
        lockedCount: countLocked(profile?.lockedDatesByPanel?.notalogistik || []),
      };
    }

    return {
      label: "Nilai Gizi & Food Cost",
      filledCount: filledFoodCostDays.length,
      lockedCount: countLocked(lockedFoodCostKeys),
    };
  }, [
    activeTab,
    centralPlannedDates,
    profile?.lockedDatesByPanel,
    harianPM,
    centralNormalizedMenu.plans,
    filledFoodCostDays,
    ikssData,
    sopData,
    lockedFoodCostKeys,
  ]);

  const prevCentralScheduleSigRef = useRef<string>("");
  const prevTodayTickForDayRef = useRef<string>("");
  useEffect(() => {
    const nextSig = centralPlannedDates.join(",");
    const sigChanged = prevCentralScheduleSigRef.current !== nextSig;
    const todayChanged = prevTodayTickForDayRef.current !== todayIsoTick;
    if (!sigChanged && !todayChanged) return;
    const prevDatesArr = prevCentralScheduleSigRef.current
      ? prevCentralScheduleSigRef.current.split(",")
      : [];
    prevCentralScheduleSigRef.current = nextSig;
    prevTodayTickForDayRef.current = todayIsoTick;
    setActivePlanningDay((prevDay) => {
      if (sigChanged && prevDatesArr.length > 0 && prevDay >= 1 && prevDay <= prevDatesArr.length) {
        const prevIso = prevDatesArr[prevDay - 1];
        if (prevIso) {
          const newIdx = centralPlannedDates.indexOf(prevIso);
          if (newIdx >= 0) return newIdx + 1;
        }
      }
      return findCurrentPlanningDay(centralPlannedDates, todayIsoTick);
    });
  }, [centralPlannedDates, todayIsoTick]);

  const handleHarianPmChange = useCallback(
    (nextOrUpdater: HariPM[] | ((prev: HariPM[]) => HariPM[])) => {
      const resolvedRaw =
        typeof nextOrUpdater === "function"
          ? nextOrUpdater(harianPMRef.current)
          : nextOrUpdater;
      const norm = normalizeHarianPM(resolvedRaw);
      const stamped = norm.map((day, idx) => {
        const dStr = centralPlannedDates[Math.max(0, (Number(day.hariKe) || idx + 1) - 1)];
        return isIsoDateString(dStr) && !isIsoDateString(day.tanggal)
          ? { ...day, tanggal: dStr }
          : day;
      });
      const changedPmDates: string[] = [];
      stamped.forEach((day, idx) => {
        const dk = isIsoDateString(day.tanggal)
          ? day.tanggal!
          : centralPlannedDates[Math.max(0, (Number(day.hariKe) || idx + 1) - 1)];
        if (!dk) return;
        const prevDay = harianPmByDateRef.current?.[dk];
        if (JSON.stringify(prevDay || null) !== JSON.stringify(day)) {
          changedPmDates.push(dk);
        }
      });
      harianPMRef.current = stamped;
      const nextPool = snapshotHarianPmToPool(
        harianPmByDateRef.current,
        stamped,
        centralPlannedDates,
        profile?.lockedDatesByPanel?.penerima,
        { allowDeleteEmpty: Boolean(user?.uid && loadedCloudUidRef.current === user.uid) }
      );
      harianPmByDateRef.current = nextPool;
      latestStateValuesRef.current.harianPM = stamped;
      latestStateValuesRef.current.harianPmByDate = nextPool;
      if (user?.uid && !isDemoUser) {
        persistDurableDirtyKey(user.uid, "harianPM", stamped);
        persistDurableDirtyKey(user.uid, "harianPmByDate", nextPool);
        if (changedPmDates.length > 0) {
          markDatesModified(changedPmDates, "PM");
        } else if (activePlanningDateKeyRef.current) {
          markDatesModified([activePlanningDateKeyRef.current], "PM");
        }
      }
      setHarianPM(stamped);
      setHarianPmByDate(nextPool);
    },
    [
      centralPlannedDates,
      profile?.lockedDatesByPanel?.penerima,
      user?.uid,
      isDemoUser,
      persistDurableDirtyKey,
      markDatesModified,
    ]
  );

  const handleFoodCostDaysChange = useCallback(
    (nextOrUpdater: FoodCostDay[] | ((prev: FoodCostDay[]) => FoodCostDay[])) => {
      const resolved =
        typeof nextOrUpdater === "function"
          ? nextOrUpdater(foodCostDaysRef.current)
          : nextOrUpdater;
      const stamped = resolved.map((fc) => {
        const idx = Math.max(0, (Number(fc.hariKe) || 1) - 1);
        const dStr = centralPlannedDates[idx];
        return isIsoDateString(dStr) && !isIsoDateString(fc.tanggal)
          ? { ...fc, tanggal: dStr }
          : fc;
      });
      const groupedFcByDate = new Map<string, FoodCostDay[]>();
      stamped.forEach((fc) => {
        const idx = Math.max(0, (Number(fc.hariKe) || 1) - 1);
        const dk = isIsoDateString(fc.tanggal) ? fc.tanggal! : centralPlannedDates[idx];
        if (!dk) return;
        const list = groupedFcByDate.get(dk) || [];
        list.push(fc);
        groupedFcByDate.set(dk, list);
      });
      const changedFcDates: string[] = [];
      groupedFcByDate.forEach((arr, dk) => {
        const prevArr = foodCostByDateRef.current?.[dk];
        if (JSON.stringify(prevArr || null) !== JSON.stringify(arr)) {
          changedFcDates.push(dk);
        }
      });
      foodCostDaysRef.current = stamped;
      const nextPool = snapshotFoodCostToPool(
        foodCostByDateRef.current,
        stamped,
        centralPlannedDates,
        lockedFoodCostKeys,
        { allowDeleteEmpty: Boolean(user?.uid && loadedCloudUidRef.current === user.uid) }
      );
      foodCostByDateRef.current = nextPool;
      latestStateValuesRef.current.foodCost = stamped;
      latestStateValuesRef.current.foodCostByDate = nextPool;
      if (user?.uid && !isDemoUser) {
        persistDurableDirtyKey(user.uid, "foodCost", stamped);
        persistDurableDirtyKey(user.uid, "foodCostByDate", nextPool);
        if (changedFcDates.length > 0) {
          markDatesModified(changedFcDates, "Food Cost");
        } else if (activePlanningDateKeyRef.current) {
          markDatesModified([activePlanningDateKeyRef.current], "Food Cost");
        }
      }
      setFoodCostDays(stamped);
      setFoodCostByDate(nextPool);
    },
    [
      centralPlannedDates,
      lockedFoodCostKeys,
      user?.uid,
      isDemoUser,
      persistDurableDirtyKey,
      markDatesModified,
    ]
  );

  const handleApplySandboxCollectionToFoodCost = useCallback(
    (payload: SandboxApplyToFoodCostPayload) => {
      const targetHari = Math.max(1, Number(payload.hariKe) || 1);
      const targetDate =
        isIsoDateString(payload.tanggal)
          ? payload.tanggal
          : centralPlannedDates[targetHari - 1];
      const tkpiById = new Map<string, TKPIItem>();
      (tkpiListRef.current || []).forEach((it) => {
        if (it && it.id) tkpiById.set(it.id, it);
      });
      const makeBahanRows = (prefix: string): BahanMakananInput[] =>
        (payload.items || []).map((item, idx) => {
          const tkpi = tkpiById.get(item.tkpiId);
          return {
            id: `fc_${prefix}_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
            tkpiId: item.tkpiId,
            nama: item.namaBahan || tkpi?.nama || "",
            beratBB: Number(item.beratBB) || 0,
            urt: item.urt || "1 porsi",
            hargaSatuan: Number(item.hargaSatuan) || 0,
            bdd: item.bdd ?? tkpi?.bdd ?? 100,
            formula: item.formula || "kg",
          };
        });

      handleFoodCostDaysChange((prevDays) => {
        const idx = prevDays.findIndex(
          (d) =>
            Number(d.hariKe) === targetHari &&
            d.jenisMenu === payload.jenisMenu
        );
        const mergeRows = (
          existing: BahanMakananInput[],
          incoming: BahanMakananInput[]
        ) => (payload.mode === "append" ? [...existing, ...incoming] : incoming);

        if (idx >= 0) {
          const next = [...prevDays];
          const cur = next[idx];
          next[idx] = {
            ...cur,
            tanggal: isIsoDateString(targetDate) ? targetDate : cur.tanggal,
            namaMenu: payload.updateMenuName ? payload.namaMenu : cur.namaMenu,
            isCustomNamaMenu: payload.updateMenuName
              ? true
              : cur.isCustomNamaMenu,
            masterMenuPlanId: payload.masterMenuPlanId || cur.masterMenuPlanId,
            porsiBesarBahan:
              payload.targetPorsi === "besar" || payload.targetPorsi === "both"
                ? mergeRows(cur.porsiBesarBahan || [], makeBahanRows("b"))
                : cur.porsiBesarBahan || [],
            porsiKecilBahan:
              payload.targetPorsi === "kecil" || payload.targetPorsi === "both"
                ? mergeRows(cur.porsiKecilBahan || [], makeBahanRows("k"))
                : cur.porsiKecilBahan || [],
          };
          return next;
        }

        const newDay: FoodCostDay = {
          jenisMenu: payload.jenisMenu,
          hariKe: targetHari,
          tanggal: isIsoDateString(targetDate) ? targetDate : undefined,
          namaMenu: payload.updateMenuName ? payload.namaMenu : undefined,
          isCustomNamaMenu: payload.updateMenuName ? true : false,
          masterMenuPlanId: payload.masterMenuPlanId,
          porsiBesarBahan:
            payload.targetPorsi === "besar" || payload.targetPorsi === "both"
              ? makeBahanRows("b")
              : [],
          porsiKecilBahan:
            payload.targetPorsi === "kecil" || payload.targetPorsi === "both"
              ? makeBahanRows("k")
              : [],
          bufferPct: 2.5,
          bumbuPct: 10,
        };
        return [...prevDays, newDay];
      });

      setRequestedFoodCostDay(targetHari);
      setActivePlanningDay(targetHari);
      const toastMsg = `Menu "${payload.namaMenu}" (${payload.items.length} bahan & BB) diterapkan ke Food Cost Hari ${targetHari}.`;
      setAutoArchiveToast(toastMsg);
      setTimeout(() => {
        setAutoArchiveToast((cur) => (cur === toastMsg ? null : cur));
      }, 4500);
    },
    [centralPlannedDates, handleFoodCostDaysChange]
  );

  const applyDatePoolsForPeriodSwitch = useCallback(
    (
      prevDates: string[],
      newDates: string[],
      remappedMenuSnapshot: MasterMenu,
      workDaysPerWeek?: 5 | 6 | 7
    ) => {
      const { nextPool: nextPmPool, nextDays: nextPmDays } = rebuildHarianPmForDates(
        harianPmByDateRef.current,
        harianPMRef.current,
        prevDates,
        newDates,
        profile?.lockedDatesByPanel?.penerima
      );
      harianPmByDateRef.current = nextPmPool;
      latestStateValuesRef.current.harianPmByDate = nextPmPool;
      harianPMRef.current = nextPmDays;
      latestStateValuesRef.current.harianPM = nextPmDays;
      persistDurableDirtyKey(userUidRef.current, "harianPmByDate", nextPmPool);
      persistDurableDirtyKey(userUidRef.current, "harianPM", nextPmDays);
      setHarianPmByDate(nextPmPool);
      setHarianPM(nextPmDays);

      const { nextPool: nextFcPool, nextDays: nextFcDays } = rebuildFoodCostForDates(
        foodCostByDateRef.current,
        foodCostDaysRef.current,
        prevDates,
        newDates,
        remappedMenuSnapshot,
        lockedFoodCostKeys
      );
      foodCostByDateRef.current = nextFcPool;
      latestStateValuesRef.current.foodCostByDate = nextFcPool;
      foodCostDaysRef.current = nextFcDays;
      latestStateValuesRef.current.foodCost = nextFcDays;
      persistDurableDirtyKey(userUidRef.current, "foodCostByDate", nextFcPool);
      persistDurableDirtyKey(userUidRef.current, "foodCost", nextFcDays);
      setFoodCostByDate(nextFcPool);
      setFoodCostDays(nextFcDays);

      const firstDate = newDates[0] || todayIsoTick;
      handleSetSopDataSync((prev) => ({
        ...prev,
        dateMode: "siklus",
        activeMonth: firstDate.slice(0, 7),
        ...(workDaysPerWeek ? { workDaysPerWeek } : {}),
      }));

      handleSetIkssDataSync((prev) => migrateLegacyIkssKeysToDate(prev, prevDates));
    },
    [
      profile?.lockedDatesByPanel?.penerima,
      lockedFoodCostKeys,
      todayIsoTick,
      persistDurableDirtyKey,
      handleSetSopDataSync,
      handleSetIkssDataSync,
    ]
  );

  const handleApplyCentralSchedule = useCallback(
    (
      nextCfgInput: typeof centralScheduleConfig,
      explicitDates?: string[],
      opts?: { showToast?: boolean; closeAfter?: boolean; isNewPlan?: boolean }
    ) => {
      // Mengatur rentang tampilan & tanggal kalender yang ditampilkan selalu diizinkan
      // tanpa memengaruhi atau membuka kunci tanggal yang sudah dikunci (lockedDatesByPanel).

      const workDaysPerWeek = nextCfgInput.workDaysPerWeek || 5;
      const newDates =
        explicitDates && explicitDates.length > 0
          ? explicitDates
          : generateScheduleDates(nextCfgInput);
      const nextPeriodStart = computeNextPeriodStart(newDates, workDaysPerWeek);
      const firstDate = newDates[0] || nextCfgInput.startDate || todayIsoTick;
      const resolvedActive = newDates.includes(todayIsoTick) ? todayIsoTick : firstDate;
      setActiveCalendarDate(resolvedActive);

      autoArchiveOnDateChange(profile, newDates);

      handleSetProfileSync((prev) => ({
        ...prev,
        periodeDates: newDates,
        awalPeriodeBerikutnya: nextPeriodStart || prev.awalPeriodeBerikutnya,
        tahunAnggaran: firstDate.slice(0, 4) || prev.tahunAnggaran,
      }));

      const remappedMenuSnapshot = remapMasterMenuToDates(
        masterMenu,
        centralPlannedDates,
        newDates,
        nextCfgInput
      );
      handleSetMasterMenuSync((prevMenu) =>
        remapMasterMenuToDates(prevMenu, centralPlannedDates, newDates, nextCfgInput)
      );

      applyDatePoolsForPeriodSwitch(
        centralPlannedDates,
        newDates,
        remappedMenuSnapshot,
        workDaysPerWeek
      );

      if (opts?.showToast) {
        const appliedMsg = opts?.isNewPlan
          ? `Perencanaan baru (${newDates.length} hari: ${formatIndonesianDate(firstDate)} s.d. ${formatIndonesianDate(newDates[newDates.length - 1])}) dibuka dengan semua lembar kerja baru.`
          : `Konfirmasi Tanggal Perencanaan (${newDates.length} hari) diterapkan otomatis ke seluruh lembar kerja.`;
        setAutoArchiveToast(appliedMsg);
        setTimeout(() => {
          setAutoArchiveToast((cur) => (cur === appliedMsg ? null : cur));
        }, 5000);
      }
      if (opts?.closeAfter) {
        setShowGlobalScheduleBar(false);
      }
    },
    [profile, masterMenu, todayIsoTick, centralPlannedDates, applyDatePoolsForPeriodSwitch]
  );

  // Global Active Running Calendar applicator: updates active dates across unlocked worksheets non-destructively
  const applyGlobalActiveDate = useCallback(
    (targetIso: string, opts?: { isInitialAutoAlign?: boolean }) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(targetIso)) return;

      const locks = profile?.panelLocks || {};
      const isScheduleFixLocked = Boolean(locks.schedule);
      const isProfileLocked = Boolean(profile?.isLocked);
      const hasExistingMenuContent = Boolean(
        masterMenu?.plans?.some(
          (pl) =>
            (pl.days || []).some(
              (d) =>
                Boolean(d?.namaMenu?.trim()) ||
                Boolean(d?.karbohidrat?.trim()) ||
                Boolean(d?.laukHewani?.trim()) ||
                Boolean(d?.laukNabati?.trim()) ||
                Boolean(d?.sayur?.trim())
            ) ||
            Object.values(pl?.daysByDate || {}).some((rawDay) => {
              const d = rawDay as { namaMenu?: string; karbohidrat?: string; laukHewani?: string; laukNabati?: string; sayur?: string } | undefined;
              return (
                Boolean(d?.namaMenu?.trim()) ||
                Boolean(d?.karbohidrat?.trim()) ||
                Boolean(d?.laukHewani?.trim()) ||
                Boolean(d?.laukNabati?.trim()) ||
                Boolean(d?.sayur?.trim())
              );
            })
        )
      );
      const hasExistingSopContent = Boolean(
        sopData &&
          (Object.keys(sopData.organoleptikByDate || {}).length > 0 ||
            Object.keys(sopData.pemorsianByDate || {}).length > 0 ||
            Object.keys(sopData.sampelByDate || {}).length > 0 ||
            Object.keys(sopData.penyimpananByDate || {}).length > 0 ||
            Object.keys(sopData.suhuMasakByDate || {}).length > 0 ||
            Object.keys(sopData.suhuOmprengByDate || {}).length > 0 ||
            Object.keys(sopData.pendinginanByDate || {}).length > 0)
      );
      const hasExistingIkssContent = Boolean(
        ikssData &&
          (Object.keys(ikssData.dayOverrides || {}).length > 0 ||
            Object.keys(ikssData.dailyPosts || {}).length > 0 ||
            Object.keys(ikssData.photos || {}).length > 0 ||
            (ikssData.worksheetConfigs?.length || 0) > 0)
      );
      const hasExistingNotaContent = Boolean(
        notaData &&
          ((notaData.sheets?.length || 0) > 3 ||
            Object.keys(notaData.savedItemsByKey || {}).length > 0)
      );
      const hasExistingOtherWorksheets =
        Object.keys(harianPmByDate || {}).length > 0 ||
        Object.keys(foodCostByDate || {}).length > 0 ||
        (savedPeriods?.length || 0) > 0 ||
        (docArchives?.length || 0) > 0 ||
        (cekGiziItems?.length || 0) > 0 ||
        hasExistingMenuContent ||
        hasExistingSopContent ||
        hasExistingIkssContent ||
        hasExistingNotaContent;

      const hasExistingSchedule =
        isScheduleFixLocked ||
        isProfileLocked ||
        hasExistingOtherWorksheets ||
        (Array.isArray(profile?.periodeDates) &&
          profile.periodeDates.length > 0 &&
          (profile.periodeDates.includes(targetIso) ||
            Boolean(
              masterMenu?.lastSentAt ||
                profile?.sppgSavedAt ||
                profile?.pmSavedAt ||
                profile?.namaLembaga?.trim() ||
                masterMenu?.scheduleConfig?.periodeDates?.length ||
                foodCostDays?.length > 0 ||
                harianPM?.some(
                  (h) =>
                    (h.uraian?.length || 0) > 0 ||
                    h.sasaran?.some((s) => (Number(s.porsiKecil) || 0) + (Number(s.porsiBesar) || 0) > 0)
                )
            )));

      // On initial session load, preserve user's existing/fixed planning dates and only align activeCalendarDate to today if present
      if (opts?.isInitialAutoAlign && hasExistingSchedule) {
        setActiveCalendarDate(
          profile?.periodeDates?.includes(targetIso)
            ? targetIso
            : profile?.periodeDates?.[0] || targetIso
        );
        return;
      }

      if (isScheduleFixLocked || isProfileLocked) return;

      setActiveCalendarDate(targetIso);

      const baseCfg = masterMenu?.scheduleConfig || getDefaultScheduleConfig();
      const workDaysPerWeek = baseCfg.workDaysPerWeek || 5;
      const nextCfg = {
        ...baseCfg,
        startDate: targetIso,
        calendarMonth: targetIso.slice(0, 7),
      };
      const newDates = generateScheduleDates(nextCfg);
      const nextPeriodStart = computeNextPeriodStart(newDates, workDaysPerWeek);

      if (!opts?.isInitialAutoAlign) {
        autoArchiveOnDateChange(profile, newDates);
      }

      if (!(opts?.isInitialAutoAlign && isProfileLocked)) {
        handleSetProfileSync((prev) => {
          if (opts?.isInitialAutoAlign && (prev.isLocked || prev.panelLocks?.schedule)) return prev;
          return {
            ...prev,
            periodeDates: newDates,
            awalPeriodeBerikutnya: nextPeriodStart || prev.awalPeriodeBerikutnya,
            tahunAnggaran: targetIso.slice(0, 4) || prev.tahunAnggaran,
          };
        });
      }

      const nextScheduleOverride = {
        startDate: targetIso,
        calendarMonth: targetIso.slice(0, 7),
        periodeDates: newDates,
      };
      const remappedSnapshot = remapMasterMenuToDates(
        masterMenu,
        centralPlannedDates,
        newDates,
        nextScheduleOverride
      );
      handleSetMasterMenuSync((prevMenu) =>
        remapMasterMenuToDates(prevMenu, centralPlannedDates, newDates, nextScheduleOverride)
      );

      applyDatePoolsForPeriodSwitch(centralPlannedDates, newDates, remappedSnapshot);
    },
    [
      masterMenu,
      profile,
      centralPlannedDates,
      applyDatePoolsForPeriodSwitch,
      harianPmByDate,
      foodCostByDate,
      savedPeriods,
      docArchives,
      cekGiziItems,
      sopData,
      ikssData,
      notaData,
      foodCostDays,
      harianPM,
      handleSetProfileSync,
      handleSetMasterMenuSync,
    ]
  );

  // Restore user's last working stage (panel, planning day, calendar date) on reopen, or align to today if none saved
  useEffect(() => {
    if (!user?.uid) {
      autoAlignedSessionKeyRef.current = null;
      return;
    }
    const sessionKey = isDemoUser ? "demo_session" : loadedCloudUid === user.uid ? user.uid : null;
    if (!sessionKey || isCloudLoading) return;
    if (autoAlignedSessionKeyRef.current === sessionKey) return;

    autoAlignedSessionKeyRef.current = sessionKey;
    const savedStage = readSavedLastStage(user.uid);
    const validDates = (profile?.periodeDates || []).filter((d) =>
      /^\d{4}-\d{2}-\d{2}$/.test(d)
    );
    if (savedStage) {
      if (savedStage.activeTab && savedStage.activeTab.trim()) {
        setActiveTab(savedStage.activeTab);
      }
      const savedDateValid =
        /^\d{4}-\d{2}-\d{2}$/.test(savedStage.activeCalendarDate) &&
        (validDates.length === 0 || validDates.includes(savedStage.activeCalendarDate));
      if (savedDateValid) {
        setActiveCalendarDate(savedStage.activeCalendarDate);
      }
      const maxDay = Math.max(validDates.length, 1);
      if (
        Number.isFinite(savedStage.activePlanningDay) &&
        savedStage.activePlanningDay >= 1 &&
        savedStage.activePlanningDay <= maxDay
      ) {
        setActivePlanningDay(Math.floor(savedStage.activePlanningDay));
      } else if (savedDateValid && validDates.includes(savedStage.activeCalendarDate)) {
        const matchedIdx = validDates.indexOf(savedStage.activeCalendarDate);
        if (matchedIdx >= 0) setActivePlanningDay(matchedIdx + 1);
      }
      if (savedDateValid || validDates.length > 0) {
        return;
      }
    }
    applyGlobalActiveDate(todayIsoTick, { isInitialAutoAlign: true });
  }, [
    user?.uid,
    isDemoUser,
    loadedCloudUid,
    isCloudLoading,
    todayIsoTick,
    profile?.periodeDates,
    applyGlobalActiveDate,
  ]);

  const handleSaveDocArchive = (archive: SavedDocArchive) => {
    handleSetDocArchivesSync((prev) => compactDocArchivesForCloud([archive, ...prev]));
  };

  const handleOpenDocArchive = (archive: SavedDocArchive) => {
    runAutoDocumentArchiveNow();
    if (archive.source === "ikss") {
      handleSetIkssDataSync((prev) => ({
        ...prev,
        activeSubView:
          archive.subType === "foto_menu" ? "foto_menu" : "nilai_gizi",
        worksheetConfigs:
          archive.worksheetConfigs && archive.worksheetConfigs.length > 0
            ? archive.worksheetConfigs
            : archive.restoreConfig?.ikssDataPatch?.worksheetConfigs || prev.worksheetConfigs,
        ...(archive.restoreConfig?.ikssDataPatch || {}),
      }));
      setActiveTab("ikss");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } else if (archive.source === "sop") {
      handleSetSopDataSync((prev) => ({
        ...prev,
        selectedPlanIds:
          archive.selectedPlanIds && archive.selectedPlanIds.length > 0
            ? archive.selectedPlanIds
            : prev.selectedPlanIds,
        selectedSubTabs:
          archive.selectedSubTabs && archive.selectedSubTabs.length > 0
            ? archive.selectedSubTabs
            : prev.selectedSubTabs,
        activeSubTab:
          archive.selectedSubTabs?.[0] || prev.activeSubTab || "organoleptik",
        ...(archive.restoreConfig?.sopDataPatch || {}),
      }));
      setActiveTab("sop");
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const handleRestoreWorkspaceSnapshot = (
    incoming: Partial<UserWorkspaceSnapshot>,
    mode: "merge" | "replace" = "merge"
  ) => {
    const baseDefault = isMainAdminAccount ? INITIAL_SPPG_PROFILE : EMPTY_SPPG_PROFILE;
    const currentSnap = buildCurrentWorkspaceSnapshot();
    const resolved: UserWorkspaceSnapshot =
      mode === "merge"
        ? nonDestructiveMergeWorkspaces(currentSnap, incoming, baseDefault)
        : {
            ...currentSnap,
            ...incoming,
            profile: mergeProfileSafe(baseDefault, incoming.profile || currentSnap.profile),
            updatedAtMs: Date.now(),
          };

    if (resolved.profile) handleSetProfileSync(resolved.profile);
    if (resolved.sekolah) handleSetSekolahPmSync(resolved.sekolah);
    if (resolved.tigab) handleSetTigaBPmSync(resolved.tigab);
    const rDates = resolvePlannedDates(
      resolved.profile?.periodeDates,
      resolved.menu?.scheduleConfig
    );
    const nextPm = normalizeHarianPM(resolved.harianPM || EMPTY_HARIAN_PM);
    if (resolved.harianPM) {
      harianPMRef.current = nextPm;
      latestStateValuesRef.current.harianPM = nextPm;
      persistDurableDirtyKey(userUidRef.current, "harianPM", nextPm);
      setHarianPM(nextPm);
    }
    if (resolved.menu) handleSetMasterMenuSync(resolved.menu);
    const nextFc = resolved.foodCost || EMPTY_FOOD_COST_DAYS;
    if (resolved.foodCost) {
      foodCostDaysRef.current = nextFc;
      latestStateValuesRef.current.foodCost = nextFc;
      persistDurableDirtyKey(userUidRef.current, "foodCost", nextFc);
      setFoodCostDays(nextFc);
    }
    const nextPmPool = snapshotHarianPmToPool(
      resolved.harianPmByDate,
      nextPm,
      rDates,
      resolved.profile?.lockedDatesByPanel?.penerima
    );
    const nextFcPool = snapshotFoodCostToPool(
      resolved.foodCostByDate,
      nextFc,
      rDates,
      resolved.profile?.lockedDatesByPanel?.foodcost
    );
    harianPmByDateRef.current = nextPmPool;
    latestStateValuesRef.current.harianPmByDate = nextPmPool;
    persistDurableDirtyKey(userUidRef.current, "harianPmByDate", nextPmPool);
    setHarianPmByDate(nextPmPool);
    foodCostByDateRef.current = nextFcPool;
    latestStateValuesRef.current.foodCostByDate = nextFcPool;
    persistDurableDirtyKey(userUidRef.current, "foodCostByDate", nextFcPool);
    setFoodCostByDate(nextFcPool);
    if (resolved.tkpi && resolved.tkpi.length > 0) {
      handleSetTkpiListSync(mergeWithTkpi2020(resolved.tkpi));
    }
    if (resolved.kopLine1) handleSetKopLine1Sync(resolved.kopLine1);
    if (resolved.kopLine2) handleSetKopLine2Sync(resolved.kopLine2);
    if (resolved.kopLine3 !== undefined) handleSetKopLine3Sync(resolved.kopLine3);
    if (resolved.kopLine4 !== undefined) handleSetKopLine4Sync(resolved.kopLine4);
    if (resolved.kopLeftLogo !== undefined) {
      kopLeftLogoRef.current = resolved.kopLeftLogo;
      latestStateValuesRef.current.kopLeftLogo = resolved.kopLeftLogo;
      persistDurableDirtyKey(userUidRef.current, "kopLeftLogo", resolved.kopLeftLogo);
      setKopLeftLogo(resolved.kopLeftLogo);
      setCustomLogo(resolved.kopLeftLogo);
    }
    if (resolved.kopRightLogo !== undefined) {
      kopRightLogoRef.current = resolved.kopRightLogo;
      latestStateValuesRef.current.kopRightLogo = resolved.kopRightLogo;
      persistDurableDirtyKey(userUidRef.current, "kopRightLogo", resolved.kopRightLogo);
      setKopRightLogo(resolved.kopRightLogo);
    }
    if (resolved.leftLogoCrop) handleSetLeftLogoCropSync(resolved.leftLogoCrop);
    if (resolved.rightLogoCrop) handleSetRightLogoCropSync(resolved.rightLogoCrop);
    if (resolved.paperSize) handleSetPaperSizeSync(resolved.paperSize);
    if (resolved.cekGiziItems) handleSetCekGiziItemsSync(resolved.cekGiziItems);
    if (resolved.savedPeriods) handleSetSavedPeriodsSync(resolved.savedPeriods);
    if (resolved.docArchives) handleSetDocArchivesSync(resolved.docArchives);
    if (resolved.pmSettings) handleSetPmSettingsSync(resolved.pmSettings);
    if (resolved.kopConfig) handleSetKopConfigSync(mergeKopConfigSafe(resolved.kopConfig));
    if (resolved.bumbuPct !== undefined) handleSetBumbuPctSync(resolved.bumbuPct);
    if (resolved.ikssData) handleSetIkssDataSync({ ...DEFAULT_IKSS_STATE, ...resolved.ikssData });
    if (resolved.sopData) handleSetSopDataSync({ ...DEFAULT_SOP_STATE, ...resolved.sopData });
    if (resolved.foodCostExtras) {
      handleFoodCostExtrasChangeSync(resolved.foodCostExtras);
      mirrorFoodCostExtrasToScoped(user?.uid, resolved.foodCostExtras);
    }
    if (resolved.notaData) {
      handleNotaDataChangeSync(resolved.notaData);
      mirrorNotaDataToScoped(user?.uid, resolved.notaData);
    }
    if (resolved.handbookCover) {
      handleHandbookCoverChangeSync(resolved.handbookCover);
      if (user?.email) writeHandbookCoverLocal(user.email, resolved.handbookCover);
    }

    if (user?.uid) {
      writeLocalUserVault(user.uid, resolved);
    }
  };

  const buildOdheGiziWhatsAppUrl = (opts?: {
    nama?: string;
    email?: string;
    namaSPPG?: string;
    keperluan?: string;
  }) => {
    const nama = (opts?.nama || userProfile?.namaLengkap || user?.displayName || "").trim();
    const email = (opts?.email || user?.email || userProfile?.email || "").trim();
    const sppg = (opts?.namaSPPG || userProfile?.namaSPPG || "").trim();
    const keperluan = opts?.keperluan || "konsultasi penggunaan dashboard SISPERMBG";
    const lines = [
      "Halo Odhe Gizi,",
      nama ? `Saya ${nama}` : "Saya pengguna SISPERMBG",
      email ? `Email Akun: ${email}` : "",
      sppg ? `Instansi / SPPG: ${sppg}` : "",
      `Izin ${keperluan}. Terima kasih.`
    ].filter(Boolean);
    return `https://wa.me/6282271095251?text=${encodeURIComponent(lines.join("\n"))}`;
  };

  const handleTkpiUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const parseTkpiNum = (v: any, fallback = 0): number => {
      if (v === undefined || v === null || v === "") return fallback;
      if (typeof v === "number") return isNaN(v) ? fallback : v;
      const s = String(v).replace(/,/g, "").replace(/\s+/g, "").trim();
      if (!s || /^#+$/.test(s) || s === "-") return fallback;
      const n = parseFloat(s);
      return isNaN(n) ? fallback : n;
    };

    const pickCol = (row: Record<string, any>, candidates: string[]): any => {
      for (const c of candidates) {
        if (row[c] !== undefined && row[c] !== "") return row[c];
      }
      const lowerMap: Record<string, any> = {};
      Object.keys(row).forEach((k) => {
        lowerMap[k.trim().toLowerCase()] = row[k];
      });
      for (const c of candidates) {
        const hit = lowerMap[c.trim().toLowerCase()];
        if (hit !== undefined && hit !== "") return hit;
      }
      return undefined;
    };

    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const XLSX = await import("xlsx");
        const bstr = evt.target?.result;
        const wb = XLSX.read(bstr, { type: "binary" });
        const wsname = wb.SheetNames[0];
        const ws = wb.Sheets[wsname];
        const rawData = XLSX.utils.sheet_to_json<any>(ws);

        if (rawData && rawData.length > 0) {
          localStorage.removeItem("sisper_tkpi_cleared");
          const parsed: TKPIItem[] = rawData
            .map((row: any, idx: number) => {
              const rawNama = pickCol(row, ["NAMA BAHAN", "Nama Bahan", "nama", "NamaBahan"]);
              if (!rawNama || String(rawNama).trim() === "") return null;
              const nama = String(rawNama).replace(/\s+/g, " ").trim();
              const sumber = String(pickCol(row, ["SUMBER", "Sumber", "sumber"]) || "TKPI 2020").trim();
              const kategori = String(pickCol(row, ["KATEGORI", "Kategori", "kategori"]) || "Makanan & Lainnya").trim();
              const noVal = parseTkpiNum(pickCol(row, ["NO", "No", "no"]), tkpiList.length + idx + 1);
              return {
                id: `tkpi_import_${idx}_${Date.now()}`,
                no: noVal,
                nama,
                sumber,
                kategori,
                beratStandar: parseTkpiNum(pickCol(row, ["BERAT STANDAR", "Berat Standar", "berat_standar"]), 100),
                bdd: parseTkpiNum(pickCol(row, ["% BDD", "BDD", "bdd"]), 100),
                energi: parseTkpiNum(pickCol(row, ["ENERGI", "Energi", "energi"]), 0),
                protein: parseTkpiNum(pickCol(row, ["PROTEIN", "Protein", "protein"]), 0),
                lemak: parseTkpiNum(pickCol(row, ["LEMAK", "Lemak", "lemak"]), 0),
                kh: parseTkpiNum(pickCol(row, ["KH", "Karbohidrat", "kh"]), 0),
                serat: parseTkpiNum(pickCol(row, ["SERAT", "Serat", "serat"]), 0),
                abu: parseTkpiNum(pickCol(row, ["ABU", "Abu", "abu"]), 0),
                ca: parseTkpiNum(pickCol(row, ["KALSIUM", "Kalsium", "Ca", "ca"]), 0),
                p: parseTkpiNum(pickCol(row, ["FOSFOR", "Fosfor", "P", "p"]), 0),
                fe: parseTkpiNum(pickCol(row, ["BESI", "Zat Besi", "Fe", "fe"]), 0),
                na: parseTkpiNum(pickCol(row, ["NATRIUM", "Natrium", "Na", "na"]), 0),
                k: parseTkpiNum(pickCol(row, ["KALIUM", "Kalium", "K", "k"]), 0),
                cu: parseTkpiNum(pickCol(row, ["TEMBAGA", "Tembaga", "Cu", "cu"]), 0),
                zn: parseTkpiNum(pickCol(row, ["SENG", "Seng", "Zn", "zn"]), 0),
                retinol: parseTkpiNum(pickCol(row, ["RETINOL", "Retinol", "retinol"]), 0),
                b_karoten: parseTkpiNum(pickCol(row, ["BKAR", "Beta Karoten", "b_karoten"]), 0),
                kartotal: parseTkpiNum(pickCol(row, ["KARTOTAL", "Kartotal", "kartotal"]), 0),
                thiamin: parseTkpiNum(pickCol(row, ["THIAMIN", "Thiamin", "thiamin"]), 0),
                riboflavin: parseTkpiNum(pickCol(row, ["RIBOFLAVIN", "Riboflavin", "riboflavin"]), 0),
                niasin: parseTkpiNum(pickCol(row, ["NIASIN", "Niasin", "niasin"]), 0),
                vit_c: parseTkpiNum(pickCol(row, ["VIT_C", "Vit C", "vit_c"]), 0),
                air: parseTkpiNum(pickCol(row, ["AIR", "Air", "air"]), 0),
                isCustom: true
              } as TKPIItem;
            })
            .filter((x): x is TKPIItem => x !== null);

          if (parsed.length > 0) {
            handleSetTkpiListSync((prev) => [...parsed, ...prev]);
            showTkpiNotice("success", `Berhasil mengimpor ${parsed.length} bahan makanan sesuai format TKPI 2020.`);
          } else {
            showTkpiNotice("error", "Tidak ditemukan baris valid dengan kolom NAMA BAHAN / Nama Bahan.");
          }
        }
      } catch (err) {
        showTkpiNotice("error", "Gagal memproses berkas Excel/CSV. Pastikan menggunakan format kolom TKPI 2020.");
      }
    };
    reader.readAsBinaryString(file);
    e.target.value = "";
  };

  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string>("all");

  const deleteTkpiItem = (id: string) => {
    const item = tkpiList.find((t) => t.id === id);
    handleSetTkpiListSync((prev) => prev.filter((t) => t.id !== id));
    if (item) {
      showTkpiNotice("info", `"${item.nama}" dihapus dari daftar TKPI aktif.`);
    }
  };

  const deleteCategory = (categoryName: string) => {
    const itemsToDelete = tkpiList.filter(
      (t) => (t.kategori || t.sumber || "Umum").trim() === categoryName
    );
    if (itemsToDelete.length === 0) return;
    handleSetTkpiListSync((prev) =>
      prev.filter((t) => (t.kategori || t.sumber || "Umum").trim() !== categoryName)
    );
    if (selectedCategoryFilter === categoryName) {
      setSelectedCategoryFilter("all");
    }
    showTkpiNotice("info", `Kategori "${categoryName}" (${itemsToDelete.length} bahan) dihapus.`);
  };

  const clearAllTkpi = () => {
    safeWriteStorage("sisper_tkpi_cleared", "true");
    handleSetTkpiListSync([]);
    setSelectedCategoryFilter("all");
    showTkpiNotice("info", "Database TKPI dikosongkan. Klik 'Sinkronkan TKPI 2020' kapan saja untuk memulihkan 1.189 bahan.");
  };

  const restoreDefaultTkpi = () => {
    localStorage.removeItem("sisper_tkpi_cleared");
    const customItems = tkpiList.filter((i) => i.isCustom === true);
    const refIds = new Set(INITIAL_TKPI_DATABASE.map((i) => i.id));
    const uniqueCustom = customItems.filter((c) => !refIds.has(c.id));
    handleSetTkpiListSync([...INITIAL_TKPI_DATABASE, ...uniqueCustom]);
    setSelectedCategoryFilter("all");
    showTkpiNotice(
      "success",
      `Database TKPI 2020 berhasil disinkronkan (${INITIAL_TKPI_DATABASE.length} bahan rujukan${uniqueCustom.length > 0 ? ` + ${uniqueCustom.length} bahan kustom` : ""}).`
    );
  };

  const [tkpiPage, setTkpiPage] = useState<number>(1);
  const [tkpiItemsPerPage, setTkpiItemsPerPage] = useState<number>(50);

  const { availableCategories, categoryCountsMap } = React.useMemo(() => {
    const counts: Record<string, number> = {};
    tkpiList.forEach((item) => {
      const cat = (item.kategori || item.sumber || "Umum").trim();
      if (cat) {
        counts[cat] = (counts[cat] || 0) + 1;
      }
    });
    return {
      availableCategories: Object.keys(counts).sort(),
      categoryCountsMap: counts
    };
  }, [tkpiList]);

  const filteredTkpiList = React.useMemo(() => {
    const q = tkpiSearchQuery.toLowerCase().trim();
    return tkpiList.filter((item) => {
      const cat = (item.kategori || item.sumber || "Umum").trim();
      if (selectedCategoryFilter !== "all" && cat !== selectedCategoryFilter) {
        return false;
      }
      if (!q) return true;
      const namaMatch = (item.nama || "").toLowerCase().includes(q);
      const sumberMatch = (item.sumber || "").toLowerCase().includes(q);
      const kategoriMatch = (item.kategori || "").toLowerCase().includes(q);
      return namaMatch || sumberMatch || kategoriMatch;
    });
  }, [tkpiList, selectedCategoryFilter, tkpiSearchQuery]);

  const totalTkpiPages = Math.ceil(filteredTkpiList.length / tkpiItemsPerPage) || 1;

  const paginatedTkpiList = React.useMemo(() => {
    const start = (tkpiPage - 1) * tkpiItemsPerPage;
    return filteredTkpiList.slice(start, start + tkpiItemsPerPage);
  }, [filteredTkpiList, tkpiPage, tkpiItemsPerPage]);

  // Reset page to 1 when filter or items per page change
  React.useEffect(() => {
    setTkpiPage(1);
  }, [selectedCategoryFilter, tkpiSearchQuery, tkpiItemsPerPage]);

  const perDateSyncRows = useMemo(
    () =>
      buildPerDateSyncRows({
        plannedDates: centralPlannedDates,
        harianPM,
        harianPmByDate,
        foodCostDays,
        foodCostByDate,
        masterMenu,
        ikssData,
        sopData,
        dateSyncMap,
        lockedDatesByPanel: profile?.lockedDatesByPanel,
        quotaCooldownActive: isFirestoreQuotaCooldownActive(),
      }),
    [
      centralPlannedDates,
      harianPM,
      harianPmByDate,
      foodCostDays,
      foodCostByDate,
      masterMenu,
      ikssData,
      sopData,
      dateSyncMap,
      profile?.lockedDatesByPanel,
      cloudCommitState.status,
      backupDbStatus.lastBackupFailoverAtIso,
    ]
  );

  const workspaceStorageFootprint = useMemo(
    () =>
      computeWorkspaceStorageFootprint(
        {
          profile,
          sekolah: sekolahPM,
          tigab: tigaBPM,
          harianPM,
          harianPmByDate,
          pmSettings,
          menu: masterMenu,
          foodCost: foodCostDays,
          foodCostByDate,
          foodCostExtras,
          bumbuPct,
          notaData,
          ikssData,
          sopData,
          cekGiziItems,
          docArchives,
          savedPeriods,
          kopConfig,
          kopLine1,
          kopLine2,
          kopLine3,
          kopLine4,
          kopLeftLogo,
          kopRightLogo,
          paperSize,
          handbookCover,
        },
        backupDbStatus.payloadWarnKb || 700
      ),
    [
      profile,
      sekolahPM,
      tigaBPM,
      harianPM,
      harianPmByDate,
      pmSettings,
      masterMenu,
      foodCostDays,
      foodCostByDate,
      foodCostExtras,
      bumbuPct,
      notaData,
      ikssData,
      sopData,
      cekGiziItems,
      docArchives,
      savedPeriods,
      kopConfig,
      kopLine1,
      kopLine2,
      kopLine3,
      kopLine4,
      kopLeftLogo,
      kopRightLogo,
      paperSize,
      handbookCover,
      backupDbStatus.payloadWarnKb,
    ]
  );

  const sharedDatabasePanelProps = useMemo<Omit<DatabaseCommandPanelProps, "variant">>(
    () => ({
      dateRows: perDateSyncRows,
      storageFootprint: workspaceStorageFootprint,
      commitState: cloudCommitState,
      backupDbStatus,
      pendingKeysCount: pendingDirtyKeyList.length,
      serverBackupUpdatedAtMs,
      isCloudActive: canAutoSyncCloud,
      isDemoUser,
      isAdminUser,
      isSyncing: isManualSyncing,
      onSyncDateNow: handleSyncDateNow,
      onSyncAllDatesNow: handleSyncAllDatesNow,
      onRetryPrimarySync: handleRetryPrimarySync,
      onRecoverAndSyncBackup: handleRecoverAndSyncBackup,
      onOptimizeStorage: handleOptimizeQuotaStorage,
      onDownloadLocalBackup: handleDownloadQuickBackup,
      supabaseSyncState,
      onSyncAllToSupabase: handleSyncAllToSupabase,
      onSyncAllToNeon: handleSyncAllToNeon,
      onOpenFullDatabaseSetup: () => {
        setOpenBackupSetupInAdmin(true);
        setActiveTab("admin");
        window.scrollTo({ top: 0, behavior: "smooth" });
      },
      onBackupConfigChanged: () => void refreshBackupDbPublicStatus(),
      onToast: (_type, text) => {
        setAutoArchiveToast(text);
        setTimeout(() => {
          setAutoArchiveToast((cur) => (cur === text ? null : cur));
        }, 4200);
      },
    }),
    [
      perDateSyncRows,
      workspaceStorageFootprint,
      cloudCommitState,
      backupDbStatus,
      pendingDirtyKeyList.length,
      serverBackupUpdatedAtMs,
      canAutoSyncCloud,
      isDemoUser,
      isAdminUser,
      isManualSyncing,
      handleSyncDateNow,
      handleSyncAllDatesNow,
      handleRetryPrimarySync,
      handleRecoverAndSyncBackup,
      handleOptimizeQuotaStorage,
      handleDownloadQuickBackup,
      supabaseSyncState,
      handleSyncAllToSupabase,
      handleSyncAllToNeon,
      refreshBackupDbPublicStatus,
    ]
  );

  if (loading) {
    const showRecoveryActions = splashElapsedSec >= 4;
    const handleResetFromSplash = async () => {
      setIsResettingSplashSession(true);
      try {
        await resetStuckSession();
      } finally {
        setIsResettingSplashSession(false);
      }
    };

    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col justify-center items-center p-6 relative font-sans">
        <div className="flex flex-col items-center max-w-sm w-full text-center">
          <div className="animate-spin rounded-full h-10 w-10 border-2 border-slate-800 border-t-emerald-400"></div>
          <p className="mt-4 text-xs font-semibold text-slate-300">
            Memuat Sistem GiziSync...
          </p>
          {splashElapsedSec >= 2 && (
            <p className="mt-1.5 text-[11px] text-slate-400 leading-relaxed">
              {showRecoveryActions
                ? "Koneksi autentikasi membutuhkan waktu lebih lama dari biasanya."
                : "Memeriksa sesi autentikasi & koneksi server..."}
            </p>
          )}

          {showRecoveryActions && (
            <div className="mt-6 w-full bg-slate-900/90 border border-slate-800 rounded-2xl p-4 space-y-2.5 shadow-xl">
              <button
                type="button"
                onClick={forceCancelLoading}
                className="w-full py-2.5 px-4 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold rounded-xl text-xs transition cursor-pointer"
              >
                Lanjutkan ke Halaman Masuk
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="py-2 px-3 bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold rounded-xl text-[11px] border border-slate-700 transition cursor-pointer"
                >
                  Muat Ulang
                </button>
                <button
                  type="button"
                  disabled={isResettingSplashSession}
                  onClick={handleResetFromSplash}
                  className="py-2 px-3 bg-slate-800 hover:bg-slate-700 text-amber-300 font-semibold rounded-xl text-[11px] border border-slate-700 transition cursor-pointer disabled:opacity-60"
                >
                  {isResettingSplashSession ? "Mereset..." : "Reset Sesi Lokal"}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  const handleGoogleSignInClick = async () => {
    if (googleSignInClickLockRef.current) return;
    googleSignInClickLockRef.current = true;
    setAuthError(null);
    setIsGoogleSigningIn(true);
    try {
      await signInWithGoogle();
    } finally {
      googleSignInClickLockRef.current = false;
      setIsGoogleSigningIn(false);
    }
  };

  const handleCopyCurrentDomain = async (domainText: string) => {
    if (!domainText) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(domainText);
      } else {
        const ta = document.createElement("textarea");
        ta.value = domainText;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      setDomainCopied(true);
      setTimeout(() => setDomainCopied(false), 2500);
    } catch {
      setDomainCopied(false);
    }
  };

  const handleRecheckDomainClick = async () => {
    setIsRecheckingDomain(true);
    try {
      await recheckDomainAndSignIn();
    } finally {
      setIsRecheckingDomain(false);
    }
  };

  const handleRecheckAppCheckClick = async () => {
    setIsRecheckingAppCheck(true);
    try {
      await recheckAppCheckAndSignIn();
    } finally {
      setIsRecheckingAppCheck(false);
    }
  };

  const handleApplyAppCheckKey = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanKey = appCheckSiteKeyInput.trim();
    if (!cleanKey) return;
    setIsRecheckingAppCheck(true);
    try {
      await recheckAppCheckAndSignIn(cleanKey, appCheckProviderInput);
    } finally {
      setIsRecheckingAppCheck(false);
    }
  };

  // If user is not logged in, show clean Email Google Login screen (no password / registration tabs)
  if (!user) {
    const isIframeBlocked = authError === "IFRAME_BLOCKED";
    const isNetworkAuthError = authError === "NETWORK_AUTH_ERROR";
    const isInternalAuthError = authError === "INTERNAL_AUTH_ERROR";
    const isMobileStorageBlocked = authError === "MOBILE_STORAGE_BLOCKED";
    const isInAppBlockedErr = authError === "IN_APP_BROWSER_BLOCKED";
    const isEmbeddedIframe = isEmbeddedInIframe();
    const isMobile = isMobileBrowser();
    const isAndroid = isAndroidDevice();
    const isInAppWebView = isInAppBrowser();
    const openInChromeUrl = buildOpenInChromeIntentUrl();
    const newTabAuthUrl = buildNewTabGoogleAuthUrl();
    const currentPageUrl =
      typeof window !== "undefined" ? window.location.href : "https://gizi2027-2sor.vercel.app/";
    const isUnauthorizedDomain =
      authError === "UNAUTHORIZED_DOMAIN" ||
      (domainAuthInfo.checked && !domainAuthInfo.isAuthorized);
    const isAppCheckRequired =
      authError === "APP_CHECK_REQUIRED" ||
      (appCheckStatus.checked && appCheckStatus.appCheckEnforced && !appCheckStatus.hasSiteKeyConfigured);
    const currentDomainHost =
      domainAuthInfo.currentHostname ||
      (typeof window !== "undefined" ? window.location.hostname : "");
    const preferredAuthorizedUrls = getPreferredAuthorizedAppUrls(
      domainAuthInfo.authorizedDomains || []
    );

    return (
      <div className="min-h-dvh-safe bg-[#F1F3F9] text-slate-700 flex items-center justify-center p-3 sm:p-6 md:p-8 pt-safe pb-safe font-sans">
        <div className="w-full max-w-5xl bg-white rounded-2xl sm:rounded-3xl shadow-xl flex flex-col md:flex-row overflow-hidden border border-slate-200/90">
          
          {/* LEFT COLUMN: Branded Navy Banner with Synced Global Admin Logo */}
          <div className="w-full md:w-[340px] lg:w-[410px] shrink-0 bg-[#112461] bg-gradient-to-b from-[#112461] via-[#0E1E52] to-[#0A153A] text-white p-6 sm:p-8 md:p-10 flex flex-col justify-between min-h-[240px] sm:min-h-[300px] md:min-h-[580px] relative items-center text-center">
            <div className="flex flex-col items-center gap-3 w-full">
              <div className="relative shrink-0 w-16 h-16 sm:w-20 sm:h-20 md:w-24 md:h-24 rounded-full overflow-hidden border-2 border-emerald-400 shadow-lg bg-white flex items-center justify-center">
                <img
                  src={globalAppLogo || DEFAULT_FALLBACK_LOGO}
                  alt="Logo GiziSync"
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    (e.target as HTMLImageElement).src = DEFAULT_FALLBACK_LOGO;
                  }}
                />
              </div>

              <div>
                <div className="font-extrabold text-lg tracking-wider text-white">GIZISYNC</div>
                <div className="text-[10px] text-emerald-400 font-bold uppercase tracking-widest -mt-0.5">SISPERMBG</div>
              </div>
            </div>

            <div className="my-6 md:my-8 space-y-3.5">
              <h1 className="text-xl md:text-2xl font-extrabold text-white leading-tight tracking-tight">
                Sistem Perencanaan &amp; Pemantauan Gizi Nasional
              </h1>
              <p className="text-slate-300 text-xs leading-relaxed font-normal">
                Platform terpadu untuk perencanaan menu siklus, perhitungan kecukupan gizi TKPI 2020, food cost, menu IKSS, nota pesanan logistik, dan arsip dokumen SPPG.
              </p>
            </div>

            <div className="space-y-5 w-full">
              <div className="bg-white/5 border border-white/10 rounded-2xl p-4 text-left">
                <p className="text-[10px] font-bold text-blue-300 tracking-wider uppercase mb-2">MULTI-PLATFORM READY</p>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-200">
                  <span>iPhone / Android</span>
                  <span>·</span>
                  <span>iPad / Tablet</span>
                  <span>·</span>
                  <span>Laptop / PC</span>
                </div>
              </div>

              <p className="text-[10px] text-slate-400 font-medium">
                © 2026 GIZISYNC | SISPERMBG Berdasarkan TKPI 2020.
              </p>
            </div>
          </div>

          {/* RIGHT COLUMN: Clean Per-User Email Google Sign-In */}
          <div className="bg-white p-7 md:p-10 flex-grow flex flex-col justify-between gap-6">
            <div className="space-y-5">
              <div className="space-y-1.5">
                <h2 className="text-2xl font-extrabold text-slate-900 tracking-tight">
                  Masuk Dashboard SISPERMBG
                </h2>
                <p className="text-slate-500 text-xs leading-relaxed">
                  Masuk langsung menggunakan akun email Google masing-masing untuk mengakses ruang kerja dashboard pribadi Anda.
                </p>
              </div>

              {demoNotice && (
                <div className="bg-rose-50 border border-rose-200 rounded-2xl p-3.5 text-xs text-rose-900 flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2">
                    <Clock className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span className="font-semibold">{demoNotice}</span>
                  </div>
                  <button
                    type="button"
                    onClick={clearDemoNotice}
                    className="text-rose-700 font-bold hover:underline shrink-0 cursor-pointer"
                  >
                    Tutup
                  </button>
                </div>
              )}

              {isUnauthorizedDomain && (
                <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 text-xs text-amber-950 space-y-3 text-left">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-extrabold text-amber-950">
                          Domain Belum Terdaftar di Firebase Authentication
                        </p>
                        <p className="text-[11px] text-amber-900/90 mt-0.5 leading-relaxed">
                          Login Google ditolak (<code>auth/unauthorized-domain</code>) karena domain aplikasi yang Anda buka saat ini belum ditambahkan ke daftar <strong>Authorized domains</strong> pada proyek Firebase aktif (<code>{FIREBASE_PROJECT_ID}</code>).
                        </p>
                      </div>
                    </div>
                    {authError === "UNAUTHORIZED_DOMAIN" && (
                      <button
                        type="button"
                        onClick={() => setAuthError(null)}
                        className="text-amber-800 font-bold hover:underline shrink-0 cursor-pointer"
                      >
                        Tutup
                      </button>
                    )}
                  </div>

                  {currentDomainHost && (
                    <div className="bg-white border border-amber-200 rounded-xl p-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Domain Aktif Saat Ini · Proyek: {FIREBASE_PROJECT_ID}
                        </div>
                        <code className="text-xs font-bold text-slate-900 break-all">
                          {currentDomainHost}
                        </code>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopyCurrentDomain(currentDomainHost)}
                        className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold rounded-lg text-[11px] transition cursor-pointer"
                      >
                        {domainCopied ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                            <span>Tersalin</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Salin Domain</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}

                  <ol className="space-y-1 text-[11px] text-amber-950/90 list-decimal pl-4">
                    <li>Klik tombol <strong>Buka Authorized Domains Firebase</strong> di bawah.</li>
                    <li>Pilih tab <strong>Authorized domains</strong> lalu klik <strong>Add domain</strong>.</li>
                    <li>Tempel domain <strong>{currentDomainHost || "aplikasi Anda"}</strong>, klik <strong>Add</strong>, lalu klik <strong>Cek Ulang &amp; Masuk Google</strong>.</li>
                  </ol>

                  <div className="bg-white/80 border border-amber-200/90 rounded-xl p-2.5 text-[11px] text-amber-950/90 leading-relaxed">
                    <strong>Deploy dengan Proyek / API Firebase Baru (Vercel):</strong> isi Environment Variables <code>VITE_FIREBASE_API_KEY</code>, <code>VITE_FIREBASE_AUTH_DOMAIN</code>, <code>VITE_FIREBASE_PROJECT_ID</code>, <code>VITE_FIREBASE_STORAGE_BUCKET</code>, <code>VITE_FIREBASE_MESSAGING_SENDER_ID</code>, <code>VITE_FIREBASE_APP_ID</code>, dan <code>VITE_FIREBASE_FIRESTORE_DATABASE_ID=(default)</code> lalu Redeploy. Pada proyek baru, aktifkan <strong>Sign-in Google</strong>, tambahkan <strong>{currentDomainHost || "domain Vercel Anda"}</strong> ke <strong>Authorized domains</strong>, dan deploy <code>firestore.rules</code>.
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <a
                      href={FIREBASE_AUTH_SETTINGS_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#112461] hover:bg-[#193382] text-white font-bold rounded-xl text-xs transition"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Buka Authorized Domains Firebase</span>
                    </a>
                    <button
                      type="button"
                      onClick={handleRecheckDomainClick}
                      disabled={isRecheckingDomain}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs transition cursor-pointer disabled:opacity-60"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isRecheckingDomain ? "animate-spin" : ""}`} />
                      <span>{isRecheckingDomain ? "Memeriksa..." : "Cek Ulang & Masuk Google"}</span>
                    </button>
                  </div>

                  {preferredAuthorizedUrls.length > 0 && (
                    <div className="pt-2 border-t border-amber-200/80 space-y-1.5">
                      <p className="text-[11px] font-bold text-amber-900">
                        Atau buka langsung melalui domain SISPERMBG yang sudah terdaftar:
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {preferredAuthorizedUrls.map((host) => (
                          <a
                            key={host}
                            href={`https://${host}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-white hover:bg-amber-100 border border-amber-300 text-amber-950 font-semibold rounded-lg text-[11px] transition"
                          >
                            <ExternalLink className="w-3 h-3" />
                            <span>{host}</span>
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {isAppCheckRequired && (
                <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 text-xs text-amber-950 space-y-3 text-left">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-extrabold text-amber-950">
                          Autentikasi Google Ditolak oleh Firebase App Check (auth/internal-error)
                        </p>
                        <p className="text-[11px] text-amber-900/90 mt-0.5 leading-relaxed">
                          Proyek Firebase (<code>{FIREBASE_PROJECT_ID}</code>) saat ini mewajibkan token <strong>App Check</strong> pada layanan Authentication, sehingga semua pengguna belum dapat login sebelum App Check dibuka atau Site Key reCAPTCHA dipasang.
                        </p>
                      </div>
                    </div>
                    {authError === "APP_CHECK_REQUIRED" && (
                      <button
                        type="button"
                        onClick={() => setAuthError(null)}
                        className="text-amber-800 font-bold hover:underline shrink-0 cursor-pointer"
                      >
                        Tutup
                      </button>
                    )}
                  </div>

                  <ol className="space-y-1 text-[11px] text-amber-950/90 list-decimal pl-4">
                    <li>
                      <strong>Cara Tercepat untuk Semua Pengguna:</strong> Pengelola proyek buka <strong>App Check → APIs</strong> di Firebase Console, pilih <strong>Authentication</strong>, lalu klik <strong>Unenforce</strong>.
                    </li>
                    <li>
                      <strong>Atau gunakan reCAPTCHA App Check:</strong> Daftarkan <strong>reCAPTCHA v3 / Enterprise</strong> pada aplikasi web di Firebase App Check lalu pasang Site Key-nya di bawah.
                    </li>
                  </ol>

                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <a
                      href={FIREBASE_APPCHECK_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#112461] hover:bg-[#193382] text-white font-bold rounded-xl text-xs transition"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Buka Pengaturan App Check Firebase</span>
                    </a>
                    <button
                      type="button"
                      onClick={handleRecheckAppCheckClick}
                      disabled={isRecheckingAppCheck}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs transition cursor-pointer disabled:opacity-60"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isRecheckingAppCheck ? "animate-spin" : ""}`} />
                      <span>{isRecheckingAppCheck ? "Memeriksa..." : "Cek Status & Masuk Google"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowAppCheckKeyForm((v) => !v)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-amber-100 border border-amber-300 text-amber-950 font-bold rounded-xl text-xs transition cursor-pointer"
                    >
                      <Key className="w-3.5 h-3.5" />
                      <span>{showAppCheckKeyForm ? "Sembunyikan Site Key" : "Pasang Site Key reCAPTCHA"}</span>
                    </button>
                  </div>

                  {showAppCheckKeyForm && (
                    <form onSubmit={handleApplyAppCheckKey} className="bg-white border border-amber-200 rounded-xl p-3 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-slate-800">Konfigurasi reCAPTCHA Site Key (Admin)</span>
                        <div className="inline-flex rounded-lg border border-slate-200 overflow-hidden text-[10px] font-bold">
                          <button
                            type="button"
                            onClick={() => setAppCheckProviderInput("v3")}
                            className={`px-2 py-1 cursor-pointer ${appCheckProviderInput === "v3" ? "bg-[#112461] text-white" : "bg-slate-50 text-slate-600"}`}
                          >
                            reCAPTCHA v3
                          </button>
                          <button
                            type="button"
                            onClick={() => setAppCheckProviderInput("enterprise")}
                            className={`px-2 py-1 cursor-pointer ${appCheckProviderInput === "enterprise" ? "bg-[#112461] text-white" : "bg-slate-50 text-slate-600"}`}
                          >
                            Enterprise
                          </button>
                        </div>
                      </div>
                      <input
                        type="text"
                        value={appCheckSiteKeyInput}
                        onChange={(e) => setAppCheckSiteKeyInput(e.target.value)}
                        placeholder="Tempel reCAPTCHA Site Key dari Firebase App Check..."
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono"
                      />
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="submit"
                          disabled={!appCheckSiteKeyInput.trim() || isRecheckingAppCheck}
                          className="px-3.5 py-1.5 bg-[#112461] hover:bg-[#193382] text-white font-bold rounded-lg text-[11px] cursor-pointer disabled:opacity-50"
                        >
                          Terapkan &amp; Masuk Google
                        </button>
                        {appCheckStatus.siteKeySource === "local" && (
                          <button
                            type="button"
                            onClick={() => {
                              clearRuntimeAppCheckSiteKey();
                              setAppCheckSiteKeyInput("");
                              window.location.reload();
                            }}
                            className="text-[11px] text-rose-700 font-bold hover:underline cursor-pointer"
                          >
                            Reset Site Key Lokal
                          </button>
                        )}
                      </div>
                    </form>
                  )}

                  <p className="text-[11px] text-amber-900/80 leading-snug">
                    Bukan pengelola proyek Firebase? Hubungi Admin / Odhe Gizi melalui WhatsApp di bawah atau coba fitur melalui <strong>Panel Masuk Demo 5 Menit</strong>.
                  </p>
                </div>
              )}

              {(isInAppWebView || isInAppBlockedErr || isMobileStorageBlocked) && (
                <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-xs text-amber-950 space-y-2.5">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="font-bold leading-snug">
                        Gunakan Browser Utama (Chrome / Safari) untuk Login Google
                      </p>
                      <p className="text-[11px] text-amber-900 leading-relaxed">
                        {isMobileStorageBlocked
                          ? "Browser ponsel ini membatasi penyimpanan sementara saat kembali dari halaman login Google. Buka tautan ini langsung di Chrome atau Safari lalu login kembali."
                          : "Browser dalam aplikasi (seperti WhatsApp, Telegram, atau pratinjau tautan) sering menampilkan layar putih saat login Google. Buka langsung di Chrome atau Safari."}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {isAndroid ? (
                      <a
                        href={openInChromeUrl}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] bg-[#112461] hover:bg-[#193382] text-white font-bold rounded-xl text-xs transition"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Buka di Chrome</span>
                      </a>
                    ) : (
                      <span className="text-[11px] font-semibold text-amber-900">
                        Ketuk ikon bagikan / titik tiga lalu pilih Buka di Safari/Chrome.
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleCopyCurrentDomain(currentPageUrl)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] bg-white hover:bg-amber-100/60 text-amber-950 border border-amber-300 font-bold rounded-xl text-xs transition cursor-pointer"
                    >
                      <span>{domainCopied ? "Tautan Disalin" : "Salin Tautan"}</span>
                    </button>
                  </div>
                </div>
              )}

              {authError &&
                authError !== "UNAUTHORIZED_DOMAIN" &&
                authError !== "APP_CHECK_REQUIRED" &&
                authError !== "IN_APP_BROWSER_BLOCKED" &&
                authError !== "MOBILE_STORAGE_BLOCKED" && (
                <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 text-xs text-rose-900 space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                      <span className="font-semibold leading-relaxed">
                        {isIframeBlocked
                          ? "Browser memblokir jendela login Google di tampilan tertanam. Klik tombol di bawah untuk membuka tab baru dan langsung memilih email Google Anda — data tetap aman."
                          : isNetworkAuthError
                          ? "Koneksi ke layanan login Google gagal (auth/network-request-failed). Periksa koneksi internet Anda atau matikan sementara pemblokir iklan/firewall."
                          : isInternalAuthError
                          ? "Layanan autentikasi Google gagal dimuat di browser ini (auth/internal-error). Matikan sementara pemblokir skrip/iklan atau buka aplikasi di tab baru lalu coba masuk kembali."
                          : authError}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAuthError(null)}
                      className="text-rose-700 font-bold hover:underline shrink-0 cursor-pointer"
                    >
                      Tutup
                    </button>
                  </div>
                  {(isIframeBlocked || isNetworkAuthError || isInternalAuthError) && (
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={newTabAuthUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#112461] hover:bg-[#193382] text-white font-bold rounded-xl text-xs transition"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Buka di Tab Baru &amp; Pilih Email Google</span>
                      </a>
                      {!isEmbeddedIframe && (
                        <button
                          type="button"
                          onClick={() => void signInWithGoogleRedirect()}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 text-[#112461] border border-indigo-200 font-bold rounded-xl text-xs transition cursor-pointer"
                        >
                          <span>Masuk via Redirect</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* PRIMARY ACTION: Sign In With Own Google Email */}
              <div className="space-y-3 pt-1">
                <button
                  type="button"
                  id="btn-google-email-login"
                  onClick={handleGoogleSignInClick}
                  disabled={isGoogleSigningIn}
                  className="w-full py-3.5 px-5 bg-[#112461] hover:bg-[#193382] active:scale-[0.99] text-white font-extrabold rounded-2xl transition cursor-pointer shadow-md shadow-indigo-950/15 disabled:opacity-60 text-sm flex items-center justify-center gap-3"
                >
                  {isGoogleSigningIn ? (
                    <>
                      <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
                      <span>Membuka Pilihan Email Google...</span>
                    </>
                  ) : (
                    <>
                      <span className="w-7 h-7 rounded-lg bg-white flex items-center justify-center shrink-0 shadow-xs">
                        <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                          <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64z" />
                          <path fill="#34A853" d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.1A12 12 0 0 0 12 24z" />
                          <path fill="#FBBC05" d="M5.28 14.29A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.29v-3.1H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.39l4-3.1z" />
                          <path fill="#EA4335" d="M12 4.76c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.61l4 3.1C6.23 6.87 8.88 4.76 12 4.76z" />
                        </svg>
                      </span>
                      <span>Masuk dengan Email Google Anda</span>
                    </>
                  )}
                </button>
                {isGoogleSigningIn && googleSignInElapsedSec >= 4 && (
                  <div className="bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-900">
                    <span className="font-medium">
                      Jendela login Google tampak putih atau belum muncul?
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {!isEmbeddedIframe && (
                        <button
                          type="button"
                          onClick={() => {
                            cancelPendingGoogleSignIn();
                            googleSignInClickLockRef.current = false;
                            setIsGoogleSigningIn(false);
                            setGoogleSignInElapsedSec(0);
                            void signInWithGoogleRedirect();
                          }}
                          className="px-2.5 py-1.5 min-h-[36px] bg-[#112461] hover:bg-[#193382] text-white font-bold rounded-lg text-[11px] transition cursor-pointer shrink-0"
                        >
                          Coba via Redirect
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          cancelPendingGoogleSignIn();
                          googleSignInClickLockRef.current = false;
                          setIsGoogleSigningIn(false);
                          setGoogleSignInElapsedSec(0);
                        }}
                        className="px-2.5 py-1.5 min-h-[36px] bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-lg text-[11px] transition cursor-pointer shrink-0"
                      >
                        Batalkan
                      </button>
                    </div>
                  </div>
                )}
                {isMobile && !isEmbeddedIframe && !isGoogleSigningIn && (
                  <button
                    type="button"
                    onClick={() => void signInWithGoogleRedirect()}
                    className="w-full py-2.5 px-4 min-h-[42px] bg-white hover:bg-slate-50 text-[#112461] border border-slate-200 font-bold rounded-xl text-xs transition cursor-pointer"
                  >
                    Alternatif HP: Masuk via Redirect Halaman Penuh
                  </button>
                )}
                {isEmbeddedIframe && !authError && (
                  <p className="text-[11px] text-slate-600 text-center bg-slate-50 border border-slate-200/80 rounded-xl px-3 py-2 leading-snug">
                    Sedang di tampilan tertanam?{" "}
                    <a
                      href={newTabAuthUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-bold text-[#112461] hover:underline"
                    >
                      <span>Buka di tab baru &amp; pilih email Google</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  </p>
                )}
                <p className="text-[11px] text-slate-500 text-center">
                  Pilih akun Gmail pribadi Anda — tanpa perlu membuat atau mengingat kata sandi.
                </p>
              </div>

              {/* Concise Access Flow Guide */}
              <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 space-y-3 text-left">
                <div className="text-[11px] font-extrabold text-slate-800 uppercase tracking-wide flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-[#112461] shrink-0" />
                  <span>Alur Akses Pengguna SISPERMBG</span>
                </div>
                <ol className="space-y-2 text-xs text-slate-600">
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-md bg-indigo-100 text-[#112461] font-extrabold text-[11px] flex items-center justify-center shrink-0 mt-0.5 tabular-nums">1</span>
                    <span>
                      <strong className="text-slate-900">Masuk dengan Email Sendiri:</strong> Klik tombol di atas lalu pilih email Google aktif Anda.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-md bg-emerald-100 text-emerald-800 font-extrabold text-[11px] flex items-center justify-center shrink-0 mt-0.5 tabular-nums">2</span>
                    <span>
                      <strong className="text-slate-900">Langsung Masuk Dashboard Otomatis:</strong> Setelah memilih akun Google, Anda langsung masuk ke seluruh fitur perencanaan gizi tanpa menunggu ACC.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-md bg-blue-100 text-blue-800 font-extrabold text-[11px] flex items-center justify-center shrink-0 mt-0.5 tabular-nums">3</span>
                    <span>
                      <strong className="text-slate-900">Data Pribadi &amp; Tersimpan Otomatis:</strong> Seluruh data SPPG, Menu, Food Cost, Nota &amp; Arsip langsung tersimpan aman di akun email Anda masing-masing.
                    </span>
                  </li>
                </ol>
              </div>

              {/* Direct WhatsApp Contact to Odhe Gizi */}
              <a
                href={buildOdheGiziWhatsAppUrl({ keperluan: "konsultasi penggunaan dashboard SISPERMBG" })}
                target="_blank"
                rel="noopener noreferrer"
                className="block bg-amber-50/90 border border-amber-300/90 hover:border-emerald-500 rounded-2xl p-4 text-left transition-all hover:shadow-sm group"
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-xs font-extrabold text-amber-950 flex items-center gap-1.5">
                    <Info className="w-4 h-4 text-amber-600 shrink-0" />
                    Konsultasi &amp; Bantuan Odhe Gizi
                  </span>
                  <span className="text-[11px] font-extrabold text-emerald-800 bg-emerald-100 border border-emerald-300 px-2.5 py-0.5 rounded-lg inline-flex items-center gap-1 group-hover:bg-emerald-600 group-hover:text-white transition-colors shrink-0">
                    <MessageCircle className="w-3.5 h-3.5" />
                    Chat WA
                  </span>
                </div>
                <p className="text-xs text-slate-700 font-semibold">
                  Syukri Odhe | Ahli Gizi — <span className="font-mono text-emerald-700 font-extrabold">WA 082271095251</span>
                </p>
              </a>

              {/* PANEL MASUK DEMO 5 MENIT */}
              <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-4 space-y-2.5 text-left">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                    <Clock className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-xs font-extrabold text-emerald-950 uppercase tracking-wide">
                      Panel Masuk Demo 5 Menit
                    </h4>
                    <p className="text-[11px] text-emerald-800 font-medium">
                      Coba fitur secara langsung · Keluar otomatis setelah 5 menit
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  id="btn-demo-5min-login"
                  onClick={loginDemoAccount}
                  className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white font-extrabold rounded-xl text-xs transition flex items-center justify-center gap-2 shadow-xs cursor-pointer"
                >
                  <PlayCircle className="w-4 h-4" />
                  <span>Masuk Akun Demo (Batas Waktu 5 Menit)</span>
                </button>
              </div>
            </div>

            <div className="border-t border-slate-100 pt-4 flex flex-wrap justify-between gap-x-6 gap-y-2 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
              <span>AUTENTIKASI EMAIL GOOGLE</span>
              <span>DATA TENANT TERISOLASI</span>
              <span>TKPI 2020 · JUKNIS BGN 2025</span>
            </div>
          </div>

        </div>
      </div>
    );
  }

  // Enforce server/Admin access control for suspended, blocked, waiting, or out-of-window accounts
  const isAccessRestricted = Boolean(
    user &&
      userProfile &&
      !isMainAdminEmail(user.email) &&
      !isDemoUser &&
      !isWithinUserAccessWindow(userProfile)
  );

  if (isAccessRestricted && userProfile) {
    const rawStatus = String(userProfile.statusPersetujuan || "menunggu").toLowerCase();
    const isSuspended = rawStatus === "diblokir" && userProfile.suspensionMode === "penangguhan";
    const isBlocked = rawStatus === "diblokir" && !isSuspended;
    const isWaiting = rawStatus === "menunggu" || rawStatus === "pending";
    const todayIso = todayIsoTick;
    const startDate = String(userProfile.mulaiPada || "").trim();
    const endDate = String(userProfile.berakhirPada || "").trim();
    const isBeforeStart = !isBlocked && !isSuspended && !isWaiting && Boolean(startDate && todayIso < startDate);
    const isExpired = !isBlocked && !isSuspended && !isWaiting && !isBeforeStart && Boolean(endDate && todayIso > endDate);

    let titleText = "Akses Dashboard Dibatasi";
    let badgeText = "Akses Nonaktif";
    let badgeClass = "bg-rose-500/20 text-rose-100 border-rose-300/40";
    let descriptionText =
      "Akses akun Anda sedang dibatasi oleh Administrator. Silakan hubungi Odhe Gizi untuk verifikasi atau pembaruan akses.";

    if (isSuspended) {
      titleText = "Akses Dashboard Ditangguhkan Sementara";
      badgeText = "Ditangguhkan Admin";
      badgeClass = "bg-amber-500/20 text-amber-100 border-amber-300/40";
      descriptionText =
        "Akses dashboard Anda sedang ditangguhkan sementara oleh Admin SISPERMBG. Data Anda tetap aman tersimpan dan akses dapat dibuka kembali setelah konfirmasi Admin.";
    } else if (isBlocked) {
      titleText = "Akun Diblokir oleh Administrator";
      badgeText = "Akun Diblokir";
      badgeClass = "bg-rose-500/25 text-rose-100 border-rose-300/40";
      descriptionText =
        "Akun Anda diblokir oleh Administrator sehingga tidak dapat mengakses dashboard kerja. Hubungi Odhe Gizi untuk peninjauan ulang.";
    } else if (isWaiting) {
      titleText = "Menunggu ACC Akses Dashboard";
      badgeText = "Menunggu ACC Admin";
      badgeClass = "bg-amber-500/20 text-amber-100 border-amber-300/40";
      descriptionText =
        "Akun Anda telah tercatat di Panel Admin SISPERMBG. Silakan hubungi Odhe Gizi untuk persetujuan (ACC) akses penuh dashboard.";
    } else if (isBeforeStart) {
      titleText = `Jadwal Akses Belum Dimulai (${startDate})`;
      badgeText = "Menunggu Jadwal Mulai";
      badgeClass = "bg-indigo-500/25 text-indigo-100 border-indigo-300/40";
      descriptionText = `Akses akun Anda dijadwalkan aktif mulai tanggal ${startDate}.`;
    } else if (isExpired) {
      titleText = `Masa Aktif Akses Telah Berakhir (${endDate})`;
      badgeText = "Masa Aktif Berakhir";
      badgeClass = "bg-rose-500/25 text-rose-100 border-rose-300/40";
      descriptionText = `Masa berlaku akses akun Anda berakhir pada ${endDate}. Silakan hubungi Odhe Gizi untuk perpanjangan masa aktif.`;
    }

    const handleRefreshAccessStatus = async () => {
      setIsCheckingAccessStatus(true);
      try {
        await refreshUserProfile();
      } finally {
        setIsCheckingAccessStatus(false);
      }
    };

    return (
      <div className="min-h-screen bg-[#F1F3F9] text-slate-800 flex items-center justify-center p-4 md:p-8 font-sans">
        <div className="w-full max-w-xl bg-white rounded-3xl shadow-xl border border-slate-200 overflow-hidden">
          <div className="bg-gradient-to-r from-[#172C6E] via-[#1E3A8A] to-slate-900 text-white px-6 py-5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-12 h-12 rounded-full overflow-hidden border-2 border-white/40 bg-white shrink-0">
                <img
                  src={globalAppLogo || DEFAULT_FALLBACK_LOGO}
                  alt="Logo SISPERMBG"
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    (e.target as HTMLImageElement).src = DEFAULT_FALLBACK_LOGO;
                  }}
                />
              </div>
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-widest text-indigo-200">
                  GiziSync · SISPERMBG
                </p>
                <h1 className="text-lg font-extrabold leading-snug">{titleText}</h1>
                <p className="text-xs text-indigo-100/90 truncate">
                  Email masuk: <span className="font-bold">{user?.email || userProfile.email}</span>
                </p>
              </div>
            </div>
            <span
              className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-extrabold border ${badgeClass}`}
            >
              {isBlocked ? (
                <Ban className="w-3.5 h-3.5" />
              ) : isSuspended || isWaiting ? (
                <Clock className="w-3.5 h-3.5" />
              ) : (
                <Lock className="w-3.5 h-3.5" />
              )}
              {badgeText}
            </span>
          </div>

          <div className="p-6 space-y-4">
            <div className="bg-amber-50/70 border border-amber-200 rounded-2xl p-4 space-y-3">
              <p className="text-xs sm:text-sm text-slate-700 leading-relaxed font-medium">
                {descriptionText}
              </p>

              {userProfile.keterangan && (
                <div className="bg-white border border-amber-200/80 rounded-xl px-3.5 py-2.5 text-xs text-slate-700">
                  <span className="font-extrabold text-amber-800">Keterangan Admin: </span>
                  <span>{userProfile.keterangan}</span>
                </div>
              )}

              {(startDate || endDate) && (
                <div className="flex flex-wrap gap-2 text-[11px] font-semibold text-slate-600">
                  {startDate && (
                    <span className="px-2.5 py-1 bg-white border border-slate-200 rounded-lg">
                      Mulai: {startDate}
                    </span>
                  )}
                  {endDate && (
                    <span className="px-2.5 py-1 bg-white border border-slate-200 rounded-lg">
                      Berakhir: {endDate}
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={isCheckingAccessStatus}
                onClick={handleRefreshAccessStatus}
                className="w-full py-2.5 px-4 bg-[#1E3A8A] hover:bg-[#172C6E] text-white rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-4 h-4 ${isCheckingAccessStatus ? "animate-spin" : ""}`} />
                {isCheckingAccessStatus ? "Memeriksa Status..." : "Cek Status Akses"}
              </button>

              <a
                href={buildOdheGiziWhatsAppUrl({
                  keperluan: "konfirmasi status akses dashboard SISPERMBG",
                })}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-2.5 px-4 bg-[#009966] hover:bg-[#008256] text-white rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-2 transition"
              >
                <MessageCircle className="w-4 h-4" />
                Hubungi Odhe Gizi (WA)
              </a>
            </div>

            <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-3">
              <span className="text-[11px] text-slate-500">
                Ingin masuk menggunakan akun Google lain?
              </span>
              <button
                type="button"
                onClick={handleSafeSignOut}
                className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Keluar Akun
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const navTabItems = [
    { id: "dashboard", label: "Dashboard and Output", shortLabel: "Dasbor", icon: Layers, color: "text-indigo-600", group: "utama", hint: "Ringkasan & RAB harian" },
    { id: "sppg", label: "Profil SPPG", shortLabel: "Profil", icon: Settings, color: "text-slate-500", group: "referensi", hint: "KOP, TTD & identitas lembaga" },
    { id: "juknis", label: "Rujukan Juknis 2025", shortLabel: "Juknis", icon: BookOpen, color: "text-teal-600", group: "referensi", hint: "Standar AKG & porsi BGN" },
    { id: "penerima", label: "Penerima Manfaat", shortLabel: "PM", icon: Users, color: "text-cyan-500", group: "utama", hint: "Data siswa, balita & 3B" },
    { id: "menu", label: "Master Menu", shortLabel: "Menu", icon: Utensils, color: "text-emerald-500", group: "utama", hint: "Susun siklus menu harian" },
    { id: "cekgizi", label: "Sandbox Gizi", shortLabel: "Sandbox", icon: Search, color: "text-purple-500", group: "utama", hint: "Koleksi menu, BB & simulasi gizi" },
    { id: "foodcost", label: "Nilai Gizi & Food Cost", shortLabel: "Food Cost", icon: DollarSign, color: "text-amber-500", group: "utama", hint: "Gramasi, gizi & harga bahan" },
    { id: "notalogistik", label: "PO Bahan", shortLabel: "PO Bahan", icon: FileText, color: "text-orange-500", group: "utama", hint: "Nota bahan baku & bumbu" },
    { id: "ikss", label: "Menu IKSS", shortLabel: "IKSS", icon: ClipboardList, color: "text-emerald-600", group: "dokumen", hint: "Rekap nilai gizi & foto" },
    { id: "sop", label: "Form SOP", shortLabel: "SOP", icon: ClipboardCheck, color: "text-teal-600", group: "dokumen", hint: "Organoleptik, sampel & suhu" },
    { id: "arsip", label: "Arsip Dokumen", shortLabel: "Arsip", icon: Archive, color: "text-indigo-600", group: "dokumen", hint: "Lihat semua isian & dokumen per tanggal" },
    { id: "gsheets", label: "Google Sheets DB", shortLabel: "Sheets DB", icon: FileSpreadsheet, color: "text-emerald-600", group: "dokumen", hint: "Setup database otomatis & sinkron ke Google Sheets" },
    { id: "oplogs", label: "Log Operasional", shortLabel: "Log Ops", icon: Activity, color: "text-indigo-600", group: "dokumen", hint: "Catat menu, HACCP, suhu & stok terisolasi di Neon" },
    { id: "tkpi", label: "Database TKPI 2020", shortLabel: "TKPI", icon: Database, color: "text-rose-500", group: "referensi", hint: "Katalog bahan & nilai gizi" },
    { id: "handbook", label: "Handbook", shortLabel: "Handbook", icon: Book, color: "text-indigo-500", group: "referensi", hint: "Cover & pedoman SPPG" },
    ...(isAdminUser
      ? [{ id: "admin", label: "Panel Admin", shortLabel: "Admin", icon: Shield, color: "text-rose-600", group: "referensi", hint: "Konfirmasi pengguna & Neon DB" }]
      : []),
  ];

  const activeNavTabMeta =
    navTabItems.find((t) => t.id === activeTab) || navTabItems[0];

  const handleSelectNavTab = (tabId: string) => {
    const resolvedTab =
      tabId === "database"
        ? isAdminUser
          ? "admin"
          : "dashboard"
        : tabId === "comments"
        ? "dashboard"
        : tabId;
    runAutoDocumentArchiveNow();
    flushPendingWorkspaceWrites();
    setActiveTab(resolvedTab);
    setIsMobileMenuOpen(false);
    sessionStorage.setItem("sisper_user_tab_chosen", "true");
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
  };

  return (
    <div id="sisper-app-root" className="min-h-dvh-safe bg-slate-50 text-slate-800 font-sans flex flex-col overflow-x-clip pb-[calc(4.25rem+env(safe-area-inset-bottom,0px))] md:pb-4 xl:pb-0">
      {/* MOBILE & TABLET COMPACT TOP BAR (SAFE-AREA AWARE + TABLET QUICK NAV STRIP) */}
      <div className="xl:hidden sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200 pt-safe shadow-2xs no-print">
      <div className="h-12 px-2.5 sm:px-4 md:px-5 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setIsMobileMenuOpen(true)}
          className="flex-1 min-w-0 min-h-[40px] flex items-center gap-2 text-left cursor-pointer"
          aria-label="Buka semua menu aplikasi"
        >
          <img
            src={globalAppLogo || DEFAULT_FALLBACK_LOGO}
            alt="Logo SISPERMBG"
            className="w-7 h-7 rounded-full object-cover border border-emerald-400 shrink-0 bg-white"
            referrerPolicy="no-referrer"
            onError={(e) => {
              (e.target as HTMLImageElement).src = DEFAULT_FALLBACK_LOGO;
            }}
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1 min-w-0">
              <span className="text-[13px] font-extrabold text-slate-900 truncate">
                {activeNavTabMeta.label}
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            </div>
            <p className="text-[10px] text-slate-500 truncate leading-none">
              {profile.namaLembaga}
            </p>
          </div>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          {isCloudActive && !isDemoUser && (
            <button
              type="button"
              onClick={handleManualSyncNow}
              disabled={isManualSyncing || isCloudLoading}
              title="Sinkronkan perubahan lintas perangkat sekarang"
              className="min-h-[38px] px-2.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 active:scale-95 text-indigo-700 border border-indigo-200 text-xs font-bold inline-flex items-center gap-1 cursor-pointer transition disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isManualSyncing ? "animate-spin" : ""}`} />
              <span className="hidden sm:inline">Sinkron</span>
            </button>
          )}
          {isDemoUser && (
            <span className="px-2 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-black font-mono tabular-nums">
              {String(Math.floor((demoSecondsLeft ?? 0) / 60)).padStart(2, "0")}:
              {String((demoSecondsLeft ?? 0) % 60).padStart(2, "0")}
            </span>
          )}
          <button
            type="button"
            onClick={() => setIsMobileMenuOpen(true)}
            className="min-h-[38px] px-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 active:scale-95 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition"
          >
            <Menu className="w-4 h-4" />
            <span>Menu</span>
          </button>
        </div>
      </div>

      {/* TABLET (md..xl) HORIZONTAL ONE-TAP NAVIGATION STRIP */}
      <nav
        aria-label="Navigasi tablet"
        className="hidden md:flex xl:hidden items-center gap-1 overflow-x-auto no-scrollbar border-t border-slate-100 bg-slate-50/90 px-4 py-1.5"
      >
        {navTabItems.map((tab) => {
          const TabIcon = tab.icon;
          const isCurrent = activeTab === tab.id;
          return (
            <button
              key={`tablet-${tab.id}`}
              type="button"
              onClick={() => handleSelectNavTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition cursor-pointer ${
                isCurrent
                  ? "bg-white text-indigo-700 shadow-xs border border-indigo-200"
                  : "text-slate-600 hover:bg-white/80 hover:text-slate-900 border border-transparent"
              }`}
            >
              <TabIcon className={`w-3.5 h-3.5 shrink-0 ${isCurrent ? "text-indigo-600" : tab.color}`} />
              <span>{tab.shortLabel || tab.label}</span>
            </button>
          );
        })}
      </nav>
      </div>

      {/* DESKTOP HEADER BANNER */}
      <header className="hidden xl:block bg-gradient-to-r from-indigo-900 via-indigo-950 to-slate-900 text-white shadow-md py-3.5 2xl:py-5 px-6 shrink-0 relative z-50 no-print">
        {/* Abstract design elements to express high craftsmanship */}
        <div className="absolute inset-0 overflow-hidden pointer-events-none">
          <div className="absolute right-0 top-0 w-80 h-80 bg-indigo-500/10 rounded-full blur-3xl"></div>
          <div className="absolute left-1/3 bottom-0 w-64 h-64 bg-emerald-500/5 rounded-full blur-2xl"></div>
        </div>
        
        <div className="max-w-7xl 2xl:max-w-[1680px] mx-auto flex flex-col md:flex-row md:items-center justify-between gap-4 relative z-10">
          <div className="flex items-center gap-3.5">
            <div className={`relative shrink-0 w-16 h-16 2xl:w-20 2xl:h-20 rounded-full overflow-hidden border-2 border-emerald-400 shadow-lg bg-white ${isAdminUser ? "group cursor-pointer" : ""}`}>
              <img
                src={globalAppLogo || DEFAULT_FALLBACK_LOGO}
                alt="Logo Aplikasi SISPERMBG"
                className="w-full h-full object-cover"
                referrerPolicy="no-referrer"
                onError={(e) => {
                  (e.target as HTMLImageElement).src = DEFAULT_FALLBACK_LOGO;
                }}
              />
              {isAdminUser && (
                <>
                  <label
                    htmlFor="logo-uploader"
                    className="absolute inset-0 bg-slate-950/60 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center cursor-pointer text-[10px] text-white font-bold text-center px-1"
                    title="Khusus Admin: Ubah logo utama aplikasi di header & halaman login"
                  >
                    <Camera className="w-5 h-5 mb-0.5 text-emerald-400" />
                    <span>Ubah Logo</span>
                    <span className="text-[8px] text-emerald-300 font-semibold">(Khusus Admin)</span>
                  </label>
                  <input
                    id="logo-uploader"
                    type="file"
                    accept="image/*"
                    onChange={handleLogoUpload}
                    className="hidden"
                  />
                </>
              )}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="bg-white px-3.5 py-1.5 rounded-full inline-flex items-center shadow-md font-sans text-[15px] font-black tracking-wide leading-none select-none">
                  <span className="text-[#0D6D41] font-extrabold">Gizi</span>
                  <span className="text-[#2088C2] font-extrabold">Sync</span>
                  <span className="text-[#A2B4FF] mx-1 font-normal text-sm">|</span>
                  <span className="text-[#0D6D41] text-[11px] font-extrabold">Nutrition</span>
                  <span className="text-[#626FFF] text-[11px] ml-0.5 font-extrabold">Synchronized</span>
                </div>
              </div>
              <h1 className="text-2xl font-extrabold text-white tracking-tight mt-0.5">
                SISPERMBG <span className="font-light text-slate-300">| Sistem Perencanaan Makan Bergizi Gratis</span>
              </h1>
              <p className="text-xs text-slate-400 mt-0.5">
                {profile.namaLembaga} • {profile.alamat}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-4">
            {isDemoUser ? (
              <div className="flex flex-col items-end relative select-none">
                <span className="text-[9px] text-emerald-300 font-extrabold tracking-wider uppercase leading-none mb-1">
                  MODE DEMO 5 MENIT
                </span>
                <div className="flex items-center gap-2.5 bg-emerald-500/15 border border-emerald-400/40 px-3 py-1.5 rounded-2xl shadow-sm">
                  <div className="flex items-center gap-1.5 text-emerald-200 font-black text-xs font-mono">
                    <Clock className="w-3.5 h-3.5 text-emerald-400 animate-pulse" />
                    <span>
                      {String(Math.floor((demoSecondsLeft ?? 0) / 60)).padStart(2, "0")}:
                      {String((demoSecondsLeft ?? 0) % 60).padStart(2, "0")}
                    </span>
                  </div>
                  <span className="text-white/80 font-bold text-xs hidden sm:inline">Akun Demo</span>
                  <button
                    type="button"
                    onClick={handleSafeSignOut}
                    title="Keluar Mode Demo"
                    className="px-2 py-1 bg-rose-500/20 hover:bg-rose-500/40 rounded-lg text-rose-200 text-[11px] font-bold transition inline-flex items-center gap-1 cursor-pointer"
                  >
                    <LogOut className="w-3 h-3" />
                    Keluar
                  </button>
                </div>
              </div>
            ) : isCloudActive ? (
              <div className="flex items-center gap-2">
                <TenantSwitcher
                  activeTenant={activeTenant}
                  tenants={tenantList}
                  loading={isTenantLoading}
                  onSelectTenant={handleSelectTenant}
                  onCreateTenant={handleCreateTenant}
                  variant="header"
                />
                <ActiveAccountBadge
                  user={user}
                  userProfile={userProfile}
                  sppgName={profile.namaLembaga}
                  isAdminUser={isAdminUser}
                  isSyncing={isManualSyncing}
                  isLoading={isCloudLoading}
                  onSyncNow={handleManualSyncNow}
                  onSignOut={handleSafeSignOut}
                  onOpenProfile={() => handleSelectNavTab("profil")}
                  variant="header"
                />
              </div>
            ) : (
              <div className="flex flex-col items-end relative select-none">
                <span className="text-[9px] text-slate-400 font-extrabold tracking-wider uppercase leading-none mb-1">
                  SINKRONISASI
                </span>
                <button
                  type="button"
                  disabled={isCloudLoading || isGoogleSigningIn}
                  onClick={handleGoogleSignInClick}
                  className="flex items-center gap-2 bg-slate-100 hover:bg-slate-200 border border-slate-200 px-3.5 py-1.5 rounded-xl shadow-sm text-xs text-slate-700 font-extrabold transition disabled:opacity-50"
                >
                  <Cloud className="w-3.5 h-3.5 text-[#3B4FEB] animate-pulse" />
                  <span>Masuk dengan Google</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* DESKTOP STICKY NAVIGATION & CONTEXT BAR */}
      <section className="hidden xl:block bg-white border-b border-slate-200 py-2.5 px-6 sticky top-0 z-40 shadow-sm shrink-0 no-print">
        <div className="max-w-7xl 2xl:max-w-[1680px] mx-auto flex flex-col gap-2">
          
          {/* Main Navigation Tabs */}
          <nav className="w-full flex flex-wrap items-center gap-1 bg-slate-100 p-1 rounded-2xl">
            {navTabItems.map((tab) => {
              const TabIcon = tab.icon;
              return (
                <button
                  key={tab.id}
                  id={`tab-nav-${tab.id}`}
                  onClick={() => handleSelectNavTab(tab.id)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition duration-150 whitespace-nowrap ${
                    activeTab === tab.id
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-600 hover:text-slate-950 hover:bg-white/50"
                  }`}
                >
                  <TabIcon className={`w-3.5 h-3.5 ${tab.color}`} />
                  {tab.label}
                </button>
              );
            })}
          </nav>

          {/* Compact Centralized Planning Date Bar + Atomic Save Status + Active Worksheet Choices on Right */}
          <div className="flex items-center justify-between gap-3 flex-nowrap min-w-0">
            <div className="flex items-center gap-2 shrink-0">
              <GlobalScheduleTriggerButton
                scheduleConfig={centralScheduleConfig}
                plannedDates={centralPlannedDates}
                todayIso={todayIsoTick}
                activeTabLabel={activeTabScheduleStats.label}
                activeTabFilledCount={activeTabScheduleStats.filledCount}
                activeTabLockedCount={activeTabScheduleStats.lockedCount}
                isOpen={showGlobalScheduleBar}
                onToggleOpen={() => setShowGlobalScheduleBar((v) => !v)}
              />
              <SaveLockStatusBar
                saveSync={saveSyncProps}
                lockInfo={{
                  lockedCount: activeTabScheduleStats.lockedCount,
                  totalCount: Math.max(centralPlannedDates.length, 1),
                  label:
                    activeTabScheduleStats.lockedCount > 0
                      ? `${activeTabScheduleStats.lockedCount}/${Math.max(centralPlannedDates.length, 1)} Tgl Terkunci`
                      : "Mode Edit Terbuka",
                }}
                variant="compact"
              />
            </div>

            {activeTabWorksheetChoices.length > 0 && (
              <div
                id="global-worksheet-choices-bar"
                className="flex items-center gap-1.5 overflow-x-auto no-scrollbar flex-nowrap min-w-0 py-0.5 justify-start xl:justify-end"
                title="Geser ke samping untuk memilih lembar kerja"
              >
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mr-0.5 whitespace-nowrap shrink-0">
                  Lembar ({activeTabWorksheetChoices.length}):
                </span>
                {activeTabWorksheetChoices.map((choice) => (
                  <button
                    key={choice.id}
                    type="button"
                    onClick={() => handleSelectWorksheetChoice(choice)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                      choice.isActive
                        ? "bg-indigo-600 border-indigo-600 text-white shadow-xs"
                        : "bg-slate-50 hover:bg-indigo-50 border-slate-200 hover:border-indigo-300 text-slate-700 hover:text-indigo-800"
                    }`}
                  >
                    {choice.dotColor && (
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: choice.dotColor }}
                      />
                    )}
                    <span>{choice.label}</span>
                    {choice.badge && (
                      <span
                        className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase ${
                          choice.isActive
                            ? "bg-white/20 text-white"
                            : "bg-cyan-50 text-cyan-800 border border-cyan-200"
                        }`}
                      >
                        {choice.badge}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

        </div>

        <GlobalScheduleControlBar
          scheduleConfig={centralScheduleConfig}
          plannedDates={centralPlannedDates}
          todayIso={todayIsoTick}
          lockedFoodCostKeys={lockedFoodCostKeys}
          lockedAllPanelKeys={allLockedDateKeys}
          filledFoodCostDays={filledFoodCostDays}
          isOpen={showGlobalScheduleBar}
          onToggleOpen={() => setShowGlobalScheduleBar((v) => !v)}
          onApplySchedule={handleApplyCentralSchedule}
        />
      </section>

      {/* ACTIVE SCREEN CONTENT */}
      <main
        key={user?.uid || "guest"}
        className={`flex-grow w-full mx-auto overflow-y-auto px-safe ${
          activeTab === "notalogistik" || activeTab === "ikss" || activeTab === "sop"
            ? "max-w-full px-2.5 py-2.5 sm:px-4 sm:py-4 lg:px-6 xl:px-8 xl:py-6"
            : activeTab === "foodcost"
            ? "max-w-[1680px] px-2.5 py-2.5 sm:px-4 sm:py-4 lg:px-6 xl:p-6"
            : "max-w-7xl 2xl:max-w-[1680px] px-2.5 py-2.5 sm:px-4 sm:py-4 lg:px-6 xl:p-6"
        }`}
      >
          <>
            {cloudCommitState?.authExpired && user && !isDemoUser && (
              <div
                role="alert"
                className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shadow-2xs no-print"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-rose-900">
                      Sesi login Google perlu diperbarui — draf Anda tetap aman di perangkat ini
                    </div>
                    <p className="text-[11px] text-rose-800 leading-snug">
                      Perubahan tetap tersimpan lokal tanpa menutup layar kerja. Klik{" "}
                      <strong>Login Ulang</strong> agar seluruh data otomatis tersinkronisasi ke database.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isGoogleSigningIn}
                  onClick={() => void handleGoogleSignInClick()}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-800 disabled:opacity-60 text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition"
                >
                  {isGoogleSigningIn ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  <span>Login Ulang</span>
                </button>
              </div>
            )}
            {/* MOBILE & TABLET INLINE (NON-STICKY) SCHEDULE & WORKSHEET STRIP — KEEPS SCREEN FULL-HEIGHT WHILE READING/EDITING */}
            <div className="xl:hidden mb-2.5 space-y-2 no-print">
              <SaveLockStatusBar
                saveSync={saveSyncProps}
                lockInfo={{
                  lockedCount: activeTabScheduleStats.lockedCount,
                  totalCount: Math.max(centralPlannedDates.length, 1),
                  label:
                    activeTabScheduleStats.lockedCount > 0
                      ? `${activeTabScheduleStats.lockedCount}/${Math.max(centralPlannedDates.length, 1)} Tgl Terkunci`
                      : "Mode Edit Terbuka",
                }}
                variant="banner"
              />
              <GlobalScheduleTriggerButton
                scheduleConfig={centralScheduleConfig}
                plannedDates={centralPlannedDates}
                todayIso={todayIsoTick}
                activeTabLabel={activeTabScheduleStats.label}
                activeTabFilledCount={activeTabScheduleStats.filledCount}
                activeTabLockedCount={activeTabScheduleStats.lockedCount}
                isOpen={showGlobalScheduleBar}
                onToggleOpen={() => setShowGlobalScheduleBar((v) => !v)}
              />

              <GlobalScheduleControlBar
                scheduleConfig={centralScheduleConfig}
                plannedDates={centralPlannedDates}
                todayIso={todayIsoTick}
                lockedFoodCostKeys={lockedFoodCostKeys}
                lockedAllPanelKeys={allLockedDateKeys}
                filledFoodCostDays={filledFoodCostDays}
                isOpen={showGlobalScheduleBar}
                onToggleOpen={() => setShowGlobalScheduleBar((v) => !v)}
                onApplySchedule={handleApplyCentralSchedule}
              />

              {activeTabWorksheetChoices.length > 0 && (
                <div
                  id="mobile-worksheet-choices-bar"
                  className="bg-white border border-slate-200 rounded-xl px-2.5 py-2 space-y-1.5 shadow-2xs"
                >
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 block">
                    Pilih Lembar Kerja ({activeTabWorksheetChoices.length})
                  </span>
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                    {activeTabWorksheetChoices.map((choice) => (
                      <button
                        key={choice.id}
                        type="button"
                        onClick={() => handleSelectWorksheetChoice(choice)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[36px] rounded-lg border text-[11px] font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                          choice.isActive
                            ? "bg-indigo-600 border-indigo-600 text-white shadow-xs"
                            : "bg-slate-50 hover:bg-indigo-50 border-slate-200 text-slate-700"
                        }`}
                      >
                        {choice.dotColor && (
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: choice.dotColor }}
                          />
                        )}
                        <span>{choice.label}</span>
                        {choice.badge && (
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase ${
                              choice.isActive
                                ? "bg-white/20 text-white"
                                : "bg-cyan-50 text-cyan-800 border border-cyan-200"
                            }`}
                          >
                            {choice.badge}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* AUTO-ARCHIVE & GLOBAL SAVE TOAST NOTIFICATION */}
            {autoArchiveToast && (
              <div
                className={`mb-3 sm:mb-4 px-3 sm:px-4 py-2.5 sm:py-3 rounded-xl sm:rounded-2xl text-xs font-semibold flex items-center justify-between gap-2.5 shadow-xs border no-print ${
                  autoArchiveToastTone === "error"
                    ? "bg-rose-50 border-rose-200 text-rose-900"
                    : autoArchiveToastTone === "info"
                    ? "bg-sky-50 border-sky-200 text-sky-900"
                    : "bg-emerald-50 border-emerald-200 text-emerald-900"
                }`}
              >
                <div className="flex items-center gap-2">
                  {autoArchiveToastTone === "error" ? (
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  ) : autoArchiveToastTone === "info" ? (
                    <RefreshCw className="w-4 h-4 text-sky-600 animate-spin shrink-0" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  )}
                  <span>{autoArchiveToast}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setAutoArchiveToast(null)}
                  className={`p-1 rounded-lg cursor-pointer ${
                    autoArchiveToastTone === "error"
                      ? "text-rose-700 hover:bg-rose-100"
                      : autoArchiveToastTone === "info"
                      ? "text-sky-700 hover:bg-sky-100"
                      : "text-emerald-700 hover:bg-emerald-100"
                  }`}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* PERSONALIZED ROLE-BASED DASHBOARD BANNER (Auto-hides after 10s on login) */}
            {userProfile && showWelcomeBanner && (
              <div className="mb-3 sm:mb-6 bg-gradient-to-r from-blue-900 via-indigo-900 to-slate-900 rounded-2xl sm:rounded-3xl p-3.5 sm:p-5 md:p-6 text-white shadow-md relative overflow-hidden no-print">
                <div className="absolute right-0 top-0 w-80 h-80 bg-blue-500/10 rounded-full blur-3xl pointer-events-none"></div>
                <button
                  type="button"
                  onClick={() => setShowWelcomeBanner(false)}
                  title="Tutup sambutan"
                  className="absolute top-3 right-3 z-20 p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white/80 hover:text-white transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-5 relative z-10 pr-8">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                      <span className="bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 px-2.5 py-0.5 sm:px-3 sm:py-1 rounded-full text-[10px] sm:text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5">
                        DASBOR {userProfile.profesi?.toUpperCase() || "PENGAWAS GIZI"}
                      </span>
                      <span className="bg-white/10 text-slate-200 px-2.5 py-0.5 sm:px-3 sm:py-1 rounded-full text-[10px] sm:text-[11px] font-bold">
                        {userProfile.namaSPPG || profile.namaLembaga}
                      </span>
                      <span className="hidden sm:inline-block bg-blue-500/20 text-blue-300 px-2.5 py-0.5 rounded-full text-[10px] font-semibold border border-blue-400/30">
                        Status: Akses Aktif Otomatis
                      </span>
                    </div>
                    <h2 className="text-lg sm:text-xl md:text-2xl font-black text-white tracking-tight">
                      Selamat Datang, {userProfile.namaLengkap || user?.email}
                    </h2>
                    <p className="text-xs text-slate-300 leading-relaxed max-w-3xl">
                      {userProfile.profesi?.toLowerCase().includes("keuangan") || userProfile.profesi?.toLowerCase().includes("akuntan")
                        ? "Dasbor Anda dikustomisasi khusus untuk Manajemen Keuangan, Rekapitulasi Food Cost, Anggaran Belanja, dan Verifikasi Nota Logistik SPPG."
                        : userProfile.profesi?.toLowerCase().includes("chef") || userProfile.profesi?.toLowerCase().includes("masak") || userProfile.profesi?.toLowerCase().includes("koki")
                        ? "Dasbor Anda dikustomisasi khusus untuk Operasional Dapur, Master Resep Siklus, Pembagian Gramatur Porsi, dan Nota Pesanan Bahan Baku."
                        : userProfile.profesi?.toLowerCase().includes("kepala") || userProfile.profesi?.toLowerCase().includes("pimpinan") || userProfile.profesi?.toLowerCase().includes("manager")
                        ? "Dasbor Pengawasan Executive SPPG: Monitoring Realisasi Anggaran, Kepatuhan Juknis BGN 2025, dan Status Penerima Manfaat."
                        : userProfile.profesi?.toLowerCase().includes("kesehatan") || userProfile.profesi?.toLowerCase().includes("pengawas")
                        ? "Dasbor Pengawasan Lapangan & Kesehatan: Tracking kecukupan nutrisi penerima manfaat (Siswa SD/SMP/SMA, Ibu Hamil & Balita)."
                        : "Dasbor Utama Perencanaan Gizi: Analisis Kecukupan Standar AKG 2025, Penyusunan Menu Siklus, dan Sandbox Formulasi Nutrisi."}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      onClick={() => {
                        const targetTab = getDefaultTabForProfesi(userProfile.profesi, userProfile.peran);
                        setActiveTab(targetTab);
                        sessionStorage.setItem("sisper_user_tab_chosen", "true");
                      }}
                      className="px-3.5 py-2 sm:px-4 sm:py-2.5 bg-blue-500 hover:bg-blue-400 active:scale-98 text-white font-extrabold text-xs rounded-xl shadow-sm transition-all flex items-center gap-2 cursor-pointer"
                    >
                      <Layers className="w-4 h-4" />
                      <span>Fokus Dasbor Peranku ({userProfile.profesi || "Gizi"})</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            <React.Suspense
              fallback={
                <div className="bg-white border border-slate-200 rounded-2xl p-8 sm:p-12 flex flex-col items-center justify-center gap-3 text-center shadow-xs">
                  <Loader2 className="w-6 h-6 text-indigo-600 animate-spin" />
                  <p className="text-xs font-semibold text-slate-600">
                    Memuat panel...
                  </p>
                </div>
              }
            >
            {activeTab === "dashboard" && (
              <div className="space-y-6">
                <DashboardOutputs
                  foodCostDays={foodCostDays}
                  foodCostByDate={foodCostByDate}
                  tkpiList={tkpiList}
                  masterMenu={masterMenu}
                  harianPM={harianPM}
                  harianPmByDate={harianPmByDate}
                  profile={profile}
                  notaData={notaData}
                  ikssData={ikssData}
                  sopData={sopData}
                  kopLine1={kopLine1}
                  setKopLine1={handleSetKopLine1Sync}
                  kopLine2={kopLine2}
                  setKopLine2={handleSetKopLine2Sync}
                  kopLine3={kopLine3}
                  setKopLine3={handleSetKopLine3Sync}
                  kopLine4={kopLine4}
                  setKopLine4={handleSetKopLine4Sync}
                  leftLogo={kopLeftLogo}
                  setLeftLogo={handleUpdateLeftLogo}
                  rightLogo={kopRightLogo}
                  setRightLogo={handleUpdateRightLogo}
                  leftLogoCrop={leftLogoCrop}
                  setLeftLogoCrop={handleSetLeftLogoCropSync}
                  rightLogoCrop={rightLogoCrop}
                  setRightLogoCrop={handleSetRightLogoCropSync}
                  kopConfig={kopConfig}
                  bumbuPct={bumbuPct}
                  foodCostExtras={foodCostExtras}
                  dateSyncMap={dateSyncMap}
                  paperSize={paperSize}
                  setPaperSize={handleSetPaperSizeSync}
                  isAdmin={isAdminUser}
                  pmSettings={pmSettings}
                  setPmSettings={handleSetPmSettingsSync}
                  lockedDateKeys={lockedFoodCostKeys}
                  lockedMenuDateKeys={profile?.lockedDatesByPanel?.menu || []}
                  lockedDatesByPanel={profile?.lockedDatesByPanel}
                  pendingDirtyKeys={pendingDirtyKeyList}
                  canAutoSyncCloud={canAutoSyncCloud}
                  cloudStatusMessage={cloudStatusMessage}
                  saveSync={saveSyncProps}
                  activePlanningDay={activePlanningDay}
                  onActiveDayChange={setActivePlanningDay}
                  onNavigateToTab={handleSelectNavTab}
                  onApplyDashboardSchedule={(dates, opts) => {
                    handleApplyCentralSchedule(
                      {
                        ...centralScheduleConfig,
                        durationType:
                          opts?.durationType ||
                          (dates.length > 21 ? "1_bulan" : centralScheduleConfig.durationType),
                        startDate: dates[0] || centralScheduleConfig.startDate,
                        calendarMonth:
                          opts?.calendarMonth || (dates[0] || todayIsoTick).slice(0, 7),
                        workDaysPerWeek:
                          opts?.workDaysPerWeek || centralScheduleConfig.workDaysPerWeek,
                        periodeDates: dates,
                      },
                      dates,
                      { showToast: opts?.showToast ?? true }
                    );
                    if (opts?.targetDateIso) {
                      const idx = dates.indexOf(opts.targetDateIso);
                      if (idx >= 0) setActivePlanningDay(idx + 1);
                    }
                  }}
                  todayIso={todayIsoTick}
                />
              </div>
            )}

        {activeTab === "notalogistik" && (
          <NotaPesananLogistikTab
            profile={profile}
            foodCostDays={foodCostDays}
            tkpiList={tkpiList}
            harianPM={harianPM}
            masterMenu={masterMenu}
            kopLine1={kopLine1}
            setKopLine1={handleSetKopLine1Sync}
            kopLine2={kopLine2}
            setKopLine2={handleSetKopLine2Sync}
            kopLine3={kopLine3}
            setKopLine3={handleSetKopLine3Sync}
            kopLine4={kopLine4}
            setKopLine4={handleSetKopLine4Sync}
            leftLogo={kopLeftLogo}
            setLeftLogo={handleUpdateLeftLogo}
            rightLogo={kopRightLogo}
            setRightLogo={handleUpdateRightLogo}
            leftLogoCrop={leftLogoCrop}
            setLeftLogoCrop={handleSetLeftLogoCropSync}
            rightLogoCrop={rightLogoCrop}
            setRightLogoCrop={handleSetRightLogoCropSync}
            kopConfig={kopConfig}
            bumbuPct={bumbuPct}
            paperSize={paperSize}
            setPaperSize={handleSetPaperSizeSync}
            isAdmin={isAdminUser}
            userUid={user?.uid}
            notaData={notaData}
            onNotaDataChange={handleNotaDataChangeSync}
            foodCostExtras={foodCostExtras}
            lockedDateKeys={profile?.lockedDatesByPanel?.notalogistik || []}
            onToggleDateLock={(dayNum, dateKey, nextLocked) =>
              handleToggleDateLock("notalogistik", dayNum, dateKey, nextLocked)
            }
            onWorksheetChoicesChange={handleWorksheetChoicesChange}
            onActiveDayChange={setActivePlanningDay}
            onOpenGlobalScheduleConfig={() => setShowGlobalScheduleBar(true)}
            todayIso={todayIsoTick}
            pmSettings={pmSettings}
            saveSync={saveSyncProps}
            onNavigateToPM={() => {
              setActiveTab("penerima");
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          />
        )}

        {activeTab === "ikss" && (
          <IkssMenuTab
            profile={profile}
            globalPlannedDates={centralPlannedDates}
            globalScheduleConfig={centralScheduleConfig}
            isLocked={false}
            lockedDateKeys={profile?.lockedDatesByPanel?.ikss || []}
            onToggleDateLock={(dayNum, dateKey, nextLocked) =>
              handleToggleDateLock("ikss", dayNum, dateKey, nextLocked)
            }
            onWorksheetChoicesChange={handleWorksheetChoicesChange}
            onActiveDayChange={setActivePlanningDay}
            onOpenGlobalScheduleConfig={() => setShowGlobalScheduleBar(true)}
            todayIso={todayIsoTick}
            foodCostDays={foodCostDays}
            tkpiList={tkpiList}
            harianPM={harianPM}
            masterMenu={masterMenu}
            ikssData={ikssData}
            setIkssData={handleSetIkssDataSync}
            kopLine1={kopLine1}
            kopLine2={kopLine2}
            kopLine3={kopLine3}
            kopLine4={kopLine4}
            leftLogo={kopLeftLogo}
            rightLogo={kopRightLogo}
            leftLogoCrop={leftLogoCrop}
            rightLogoCrop={rightLogoCrop}
            kopConfig={kopConfig}
            paperSize={paperSize}
            bumbuPct={bumbuPct}
            cloudUserId={user?.uid || "local"}
            isCloudActive={canAutoSyncCloud}
            saveSync={saveSyncProps}
            onSaveToArchive={handleSaveDocArchive}
            onGoToArsip={() => {
              setActiveTab("arsip");
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          />
        )}

        {activeTab === "sop" && (
          <FormSopTab
            profile={profile}
            globalPlannedDates={centralPlannedDates}
            globalScheduleConfig={centralScheduleConfig}
            isLocked={false}
            lockedDateKeys={profile?.lockedDatesByPanel?.sop || []}
            onToggleDateLock={(dayNum, dateKey, nextLocked) =>
              handleToggleDateLock("sop", dayNum, dateKey, nextLocked)
            }
            onWorksheetChoicesChange={handleWorksheetChoicesChange}
            onActiveDayChange={setActivePlanningDay}
            onOpenGlobalScheduleConfig={() => setShowGlobalScheduleBar(true)}
            todayIso={todayIsoTick}
            masterMenu={masterMenu}
            foodCostDays={foodCostDays}
            tkpiList={tkpiList}
            harianPM={harianPM}
            harianPmByDate={harianPmByDate}
            sopData={sopData}
            setSopData={handleSetSopDataSync}
            kopLine1={kopLine1}
            kopLine2={kopLine2}
            kopLine3={kopLine3}
            kopLine4={kopLine4}
            leftLogo={kopLeftLogo}
            rightLogo={kopRightLogo}
            leftLogoCrop={leftLogoCrop}
            rightLogoCrop={rightLogoCrop}
            kopConfig={kopConfig}
            paperSize={paperSize}
            setPaperSize={handleSetPaperSizeSync}
            saveSync={saveSyncProps}
            onSaveToArchive={handleSaveDocArchive}
            onGoToArsip={() => {
              setActiveTab("arsip");
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          />
        )}

        {activeTab === "arsip" && (
          <ArsipTab
            profile={profile}
            harianPM={harianPM}
            masterMenu={masterMenu}
            foodCostDays={foodCostDays}
            tkpiList={tkpiList}
            pmSettings={pmSettings}
            savedPeriods={savedPeriods}
            setSavedPeriods={handleSetSavedPeriodsSync}
            loadPeriod={(period: any) => {
              // Automatically preserve current active workspace before switching to another archive
              runAutoDocumentArchiveNow();
              const baseDefault = isMainAdminAccount ? INITIAL_SPPG_PROFILE : EMPTY_SPPG_PROFILE;
              const loadedProfile = period.profile ? mergeProfileSafe(baseDefault, period.profile) : profile;
              if (period.profile) handleSetProfileSync(loadedProfile);
              if (period.sekolahPM) handleSetSekolahPmSync(period.sekolahPM);
              if (period.tigaBPM) handleSetTigaBPmSync(period.tigaBPM);
              const loadedPm = period.harianPM ? normalizeHarianPM(period.harianPM) : harianPM;
              if (period.harianPM) {
                harianPMRef.current = loadedPm;
                latestStateValuesRef.current.harianPM = loadedPm;
                persistDurableDirtyKey(userUidRef.current, "harianPM", loadedPm);
                setHarianPM(loadedPm);
              }
              if (period.masterMenu) handleSetMasterMenuSync(period.masterMenu);
              const loadedFc = period.foodCostDays || foodCostDays;
              if (period.foodCostDays) {
                foodCostDaysRef.current = loadedFc;
                latestStateValuesRef.current.foodCost = loadedFc;
                persistDurableDirtyKey(userUidRef.current, "foodCost", loadedFc);
                setFoodCostDays(loadedFc);
              }
              const pDates = resolvePlannedDates(
                loadedProfile?.periodeDates,
                (period.masterMenu || masterMenu)?.scheduleConfig
              );
              const seededPmPool = snapshotHarianPmToPool(harianPmByDateRef.current, loadedPm, pDates);
              const seededFcPool = snapshotFoodCostToPool(foodCostByDateRef.current, loadedFc, pDates);
              harianPmByDateRef.current = seededPmPool;
              latestStateValuesRef.current.harianPmByDate = seededPmPool;
              persistDurableDirtyKey(userUidRef.current, "harianPmByDate", seededPmPool);
              setHarianPmByDate(seededPmPool);
              foodCostByDateRef.current = seededFcPool;
              latestStateValuesRef.current.foodCostByDate = seededFcPool;
              persistDurableDirtyKey(userUidRef.current, "foodCostByDate", seededFcPool);
              setFoodCostByDate(seededFcPool);
              if (period.ikssData && typeof period.ikssData === "object") {
                handleSetIkssDataSync((prev) => ({
                  ...prev,
                  ...period.ikssData,
                  photos: Object.keys(period.ikssData.photos || {}).length > 0
                    ? period.ikssData.photos
                    : prev.photos,
                }));
              }
              if (period.sopData && typeof period.sopData === "object") {
                handleSetSopDataSync((prev) => ({ ...prev, ...period.sopData }));
              }
              if (Array.isArray(period.cekGiziItems)) handleSetCekGiziItemsSync(period.cekGiziItems);
              if (period.pmSettings) handleSetPmSettingsSync(period.pmSettings);
              if (period.bumbuPct !== undefined) handleSetBumbuPctSync(period.bumbuPct);
            }}
            activeSekolahPM={sekolahPM}
            activeTigaBPM={tigaBPM}
            cekGiziItems={cekGiziItems}
            ikssData={ikssData}
            sopData={sopData}
            kopLines={[kopLine1, kopLine2, kopLine3, kopLine4]}
            leftLogo={kopLeftLogo}
            rightLogo={kopRightLogo}
            leftLogoCrop={leftLogoCrop}
            rightLogoCrop={rightLogoCrop}
            kopConfig={kopConfig}
            paperSize={paperSize}
            bumbuPct={bumbuPct}
            userEmail={user?.email}
            userUid={user?.uid}
            userName={userProfile?.namaLengkap || user?.displayName || undefined}
            userRole={isAdminUser ? "ADMIN" : userProfile?.profesi || userProfile?.peran || "USER"}
            userApproved={Boolean(
              !isDemoUser &&
                user &&
                (userProfile?.statusPersetujuan === "aktif" || isMainAdminEmail(user?.email))
            )}
            sppgName={profile?.namaLembaga || userProfile?.namaSPPG || undefined}
            isDemo={isDemoUser}
            docArchives={docArchives}
            setDocArchives={handleSetDocArchivesSync}
            onOpenDocArchive={handleOpenDocArchive}
            currentWorkspaceSnapshot={memoizedWorkspaceSnapshot}
            onRestoreWorkspace={handleRestoreWorkspaceSnapshot}
            saveSync={saveSyncProps}
            onNavigateTab={(tabId) => {
              setActiveTab(tabId);
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          />
        )}

        {activeTab === "gsheets" && (
          <GoogleSheetsDbTab
            userUid={user?.uid}
            userEmail={user?.email || undefined}
            profile={profile}
            harianPM={harianPM}
            masterMenu={masterMenu}
            foodCostDays={foodCostDays}
            activeTenantId={activeTenant?.id || null}
            onNotify={(msg, tone) => showGlobalToast(msg, tone || "success", 4000)}
          />
        )}

        {activeTab === "oplogs" && (
          <OperationalLogsTab
            activeTenant={activeTenant}
            getIdToken={() => getActiveFirebaseIdToken(false).catch(() => null)}
            userEmail={user?.email || undefined}
            isCloudActive={isCloudActive && !isDemoUser}
            onNotify={(msg, tone) => showGlobalToast(msg, tone || "success", 3800)}
          />
        )}

        {activeTab === "sppg" && (
          <SPPGProfileTab
            profile={profile}
            onChange={handleSetProfileSync}
            isOnboardingStep={activeOnboardingStep === "sppg"}
            onImmediateProfileFlush={async (updatedProfile) => {
              handleSetProfileSync(updatedProfile);
              try {
                safeWriteStorage("sisper_profile", JSON.stringify(updatedProfile));
              } catch {}
              if (canAutoSyncCloud && user?.uid) {
                await flushPendingWorkspaceWrites({
                  forceKeys: ["profile"],
                  targetPanels: ["sppg"],
                });
              }
            }}
            onSaveProfile={async (updatedProfile, options) => {
              const continueToPm = Boolean(options?.continueToPm);
              const nextProfile: SPPGProfile = {
                ...updatedProfile,
                sppgSavedAt: new Date().toISOString(),
                onboardingStep: updatedProfile.onboardingCompleted
                  ? "done"
                  : continueToPm
                    ? "penerima"
                    : updatedProfile.onboardingStep || "sppg",
              };
              const nextKop3 =
                !kopLine3.trim() && nextProfile.namaLembaga?.trim()
                  ? nextProfile.namaLembaga.trim().toUpperCase()
                  : kopLine3;
              const nextKop4 =
                !kopLine4.trim() && nextProfile.alamat?.trim()
                  ? `Alamat : ${nextProfile.alamat.trim()}`
                  : kopLine4;

              handleSetProfileSync(nextProfile);
              if (nextKop3 !== kopLine3) handleSetKopLine3Sync(nextKop3);
              if (nextKop4 !== kopLine4) handleSetKopLine4Sync(nextKop4);

              try {
                safeWriteStorage("sisper_profile", JSON.stringify(nextProfile));
                if (nextKop3 !== kopLine3) safeWriteStorage("kop_line3", nextKop3);
                if (nextKop4 !== kopLine4) safeWriteStorage("kop_line4", nextKop4);
              } catch {}

              let ok = true;
              if (canAutoSyncCloud) {
                const forceKeys = ["profile"];
                if (nextKop3 !== kopLine3) forceKeys.push("kopLine3");
                if (nextKop4 !== kopLine4) forceKeys.push("kopLine4");
                ok = await flushPendingWorkspaceWrites({ forceKeys });
              }

              showGlobalToast(
                ok ? NOTIF_MESSAGES.PROFILE_MENU_SUCCESS : NOTIF_MESSAGES.PROFILE_MENU_ERROR,
                ok ? "success" : "error"
              );

              if (ok && continueToPm) {
                setActiveTab("penerima");
                try {
                  sessionStorage.setItem("sisper_user_tab_chosen", "true");
                } catch {}
                window.scrollTo({ top: 0, behavior: "smooth" });
              }
              return ok;
            }}
            kopLine1={kopLine1}
            setKopLine1={handleSetKopLine1Sync}
            kopLine2={kopLine2}
            setKopLine2={handleSetKopLine2Sync}
            kopLine3={kopLine3}
            setKopLine3={handleSetKopLine3Sync}
            kopLine4={kopLine4}
            setKopLine4={handleSetKopLine4Sync}
            leftLogo={kopLeftLogo}
            setLeftLogo={handleUpdateLeftLogo}
            rightLogo={kopRightLogo}
            setRightLogo={handleUpdateRightLogo}
            kopConfig={kopConfig}
            setKopConfig={handleSetKopConfigSync}
            paperSize={paperSize}
            setPaperSize={handleSetPaperSizeSync}
            saveSync={saveSyncProps}
          />
        )}

        {activeTab === "penerima" && (
          <PenerimaManfaatTab
            harianPM={harianPM}
            onChange={handleHarianPmChange}
            profile={profile}
            isLocked={false}
            lockedDateKeys={profile?.lockedDatesByPanel?.penerima || []}
            onToggleDateLock={(dayNum, dateKey, nextLocked) =>
              handleToggleDateLock("penerima", dayNum, dateKey, nextLocked)
            }
            onWorksheetChoicesChange={handleWorksheetChoicesChange}
            onActiveDayChange={setActivePlanningDay}
            onOpenGlobalScheduleConfig={() => setShowGlobalScheduleBar(true)}
            todayIso={todayIsoTick}
            sekolahPM={sekolahPM}
            tigaBPM={tigaBPM}
            pmSettings={pmSettings}
            setPmSettings={handleSetPmSettingsSync}
            kopLine1={kopLine1}
            setKopLine1={handleSetKopLine1Sync}
            kopLine2={kopLine2}
            setKopLine2={handleSetKopLine2Sync}
            kopLine3={kopLine3}
            setKopLine3={handleSetKopLine3Sync}
            kopLine4={kopLine4}
            setKopLine4={handleSetKopLine4Sync}
            leftLogo={kopLeftLogo}
            setLeftLogo={handleUpdateLeftLogo}
            rightLogo={kopRightLogo}
            setRightLogo={handleUpdateRightLogo}
            leftLogoCrop={leftLogoCrop}
            setLeftLogoCrop={handleSetLeftLogoCropSync}
            rightLogoCrop={rightLogoCrop}
            setRightLogoCrop={handleSetRightLogoCropSync}
            kopConfig={kopConfig}
            paperSize={paperSize}
            setPaperSize={handleSetPaperSizeSync}
            isAdmin={isAdminUser}
            isOnboardingStep={activeOnboardingStep === "penerima"}
            saveSync={saveSyncProps}
            onSavePM={async () => {
              const nextProfile: SPPGProfile = {
                ...profile,
                onboardingStep: "done",
                onboardingCompleted: true,
                pmSavedAt: new Date().toISOString(),
              };
              handleSetProfileSync(nextProfile);
              persistDurableDirtyKey(userUidRef.current, "harianPM", harianPMRef.current);
              persistDurableDirtyKey(userUidRef.current, "harianPmByDate", harianPmByDateRef.current);
              persistDurableDirtyKey(userUidRef.current, "pmSettings", pmSettingsRef.current);
              try {
                safeWriteStorage("sisper_profile", JSON.stringify(nextProfile));
                safeWriteStorage("sisper_harian_pm", JSON.stringify(harianPMRef.current));
                safeWriteStorage("sisper_pm_settings", JSON.stringify(pmSettingsRef.current));
              } catch {}

              let ok = true;
              if (canAutoSyncCloud) {
                ok = await flushPendingWorkspaceWrites({
                  forceKeys: ["harianPM", "harianPmByDate", "pmSettings", "profile"],
                });
              }
              return ok;
            }}
            onGoToMasterMenu={() => {
              setActiveTab("menu");
              try {
                sessionStorage.setItem("sisper_user_tab_chosen", "true");
              } catch {}
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
            onGoToDashboard={() => {
              setActiveTab("dashboard");
              try {
                sessionStorage.setItem("sisper_user_tab_chosen", "true");
              } catch {}
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          />
        )}

        {activeTab === "menu" && (
          <MasterMenuTab 
            menu={masterMenu} 
            onChange={handleSetMasterMenuSync} 
            profile={profile}
            globalPlannedDates={centralPlannedDates}
            globalScheduleConfig={centralScheduleConfig}
            isLocked={false}
            lockedDateKeys={profile?.lockedDatesByPanel?.menu || []}
            onToggleDateLock={(dayNum, dateKey, nextLocked) =>
              handleToggleDateLock("menu", dayNum, dateKey, nextLocked)
            }
            onWorksheetChoicesChange={handleWorksheetChoicesChange}
            onActiveDayChange={setActivePlanningDay}
            onOpenGlobalScheduleConfig={() => setShowGlobalScheduleBar(true)}
            todayIso={todayIsoTick}
            isFoodCostLocked={Boolean(profile?.isLocked || profile?.panelLocks?.foodcost)}
            harianPM={harianPM}
            pmSettings={pmSettings}
            tkpiList={tkpiList}
            onOpenInSandbox={({ namaMenu, items }) => {
              const stamp = Date.now();
              const nextRows = items
                .filter((it) => it.tkpiId)
                .map((it, i) => ({
                  id: `cek_mm_${stamp}_${i}_${Math.random().toString(36).slice(2, 5)}`,
                  namaMenu,
                  tkpiId: it.tkpiId,
                  berat: Number(it.beratBB) || 0,
                  urt: it.urt || "1 porsi",
                  hargaSatuan: Number(it.hargaSatuan) || 0,
                  bdd: it.bdd,
                }));
              if (nextRows.length > 0) {
                handleSetCekGiziItemsSync(nextRows);
              }
              setActiveTab("cekgizi");
            }}
            onSyncBahanToFoodCost={({
              planId,
              dietType,
              dayIndex,
              tanggal,
              menuName,
              sasaranIds,
              bahanList,
            }) => {
              const dayNum = dayIndex + 1;
              const lockedFoodCostKeys = profile?.lockedDatesByPanel?.foodcost || [];
              if (isDateLockedInList(lockedFoodCostKeys, centralPlannedDates, dayNum)) {
                return;
              }
              const targets: FoodCostDay["jenisMenu"][] = [];
              const hasSekolah = sasaranIds.some((id) =>
                SEKOLAH_SASARAN_IDS.includes(stripAlergiPrefix(id))
              );
              const hasMpAsi = sasaranIds.some((id) =>
                MPASI_SASARAN_IDS.includes(stripAlergiPrefix(id))
              );
              const has3B = sasaranIds.some((id) =>
                ["anak_balita", "anak_balita_13_59", "ibu_hamil", "ibu_menyusui"].includes(
                  stripAlergiPrefix(id)
                )
              );
              const isAlergiPlan =
                dietType === "Alergi" || sasaranIds.some((id) => isAlergiSasaranId(id));

              if (hasSekolah) {
                if (isAlergiPlan) targets.push("Alergi");
                else if (dietType === "Kering") targets.push("Kering");
                else targets.push("Basah");
              }
              if (hasMpAsi || dietType === "MP-ASI") {
                targets.push("MP-ASI");
              }
              if (has3B) {
                if (isAlergiPlan) targets.push("3B-Alergi");
                else if (dietType === "Kering") targets.push("3B-Kering");
                else if (dietType !== "MP-ASI") targets.push("3B-Basah");
              }
              if (targets.length === 0) targets.push("Basah");

              const rowPrefix = `fc_mm_${planId}_${dayNum}_`;
              const validBahan = (bahanList || []).filter((b) => b.tkpiId);
              const isAutoStaleRow = (id?: string) =>
                (id || "").startsWith(rowPrefix) ||
                (id || "").startsWith("pb_auto_") ||
                (id || "").startsWith("pk_auto_");

              handleFoodCostDaysChange((prevDays) => {
                // Collect existing non-zero Harga Satuan from Food Cost panel keyed by tkpiId / normalized nama
                const priceMap = new Map<string, number>();
                const recordPrice = (r: BahanMakananInput) => {
                  const p = Number(r.hargaSatuan) || 0;
                  if (p <= 0) return;
                  if (r.tkpiId && !priceMap.has(r.tkpiId)) priceMap.set(r.tkpiId, p);
                  const nm = (r.nama || "").trim().toLowerCase();
                  if (nm && !priceMap.has(nm)) priceMap.set(nm, p);
                };
                prevDays.forEach((d) => {
                  (d.porsiBesarBahan || []).forEach(recordPrice);
                  (d.porsiKecilBahan || []).forEach(recordPrice);
                  (d.categoryEntries || []).forEach((ce) => (ce.bahanList || []).forEach(recordPrice));
                });

                const makeRows = (slot: string): BahanMakananInput[] =>
                  validBahan.map((b) => {
                    const normNama = (b.namaBahan || "").trim().toLowerCase();
                    const ownPrice = Number(b.hargaSatuan) || 0;
                    const resolvedPrice =
                      ownPrice > 0
                        ? ownPrice
                        : priceMap.get(b.tkpiId) || (normNama ? priceMap.get(normNama) : undefined) || 0;
                    return {
                      id: `${rowPrefix}${slot}_${b.id}`,
                      tkpiId: b.tkpiId,
                      nama: b.namaBahan || "",
                      beratBB: Number(b.beratBB) || 0,
                      urt: b.urt || "",
                      hargaSatuan: resolvedPrice,
                      bdd: b.bdd ?? 100,
                      formula: b.formula || "kg",
                    };
                  });

                const mergeKeepManual = (
                  existing: BahanMakananInput[] = [],
                  slot: string
                ): BahanMakananInput[] => {
                  const manualRows = existing.filter((r) => !isAutoStaleRow(r.id));
                  return [...makeRows(slot), ...manualRows];
                };

                const nextDays = [...prevDays];
                targets.forEach((jenisMenu) => {
                  const existingIdx = nextDays.findIndex(
                    (fc) => Number(fc.hariKe) === dayNum && fc.jenisMenu === jenisMenu
                  );
                  if (existingIdx >= 0) {
                    const cur = nextDays[existingIdx];
                    const nextCategoryEntries = Array.isArray(cur.categoryEntries)
                      ? cur.categoryEntries.map((ce, ceIdx) => ({
                          ...ce,
                          bahanList: mergeKeepManual(ce.bahanList || [], `cat_${ceIdx}`),
                        }))
                      : cur.categoryEntries;
                    nextDays[existingIdx] = {
                      ...cur,
                      tanggal: tanggal || cur.tanggal || centralPlannedDates[dayIndex] || "",
                      namaMenu:
                        cur.isCustomNamaMenu && (cur.namaMenu || "").trim()
                          ? cur.namaMenu
                          : menuName || cur.namaMenu,
                      sasaranIds: sasaranIds.length > 0 ? sasaranIds : cur.sasaranIds,
                      masterMenuPlanId: cur.masterMenuPlanId || planId,
                      porsiBesarBahan: mergeKeepManual(cur.porsiBesarBahan || [], "b"),
                      porsiKecilBahan: mergeKeepManual(cur.porsiKecilBahan || [], "k"),
                      categoryEntries: nextCategoryEntries,
                    };
                  } else if (validBahan.length > 0 || menuName.trim()) {
                    nextDays.push({
                      hariKe: dayNum,
                      jenisMenu,
                      namaMenu: menuName,
                      tanggal: tanggal || centralPlannedDates[dayIndex] || "",
                      sasaranIds,
                      masterMenuPlanId: planId,
                      porsiBesarBahan: makeRows("b"),
                      porsiKecilBahan: makeRows("k"),
                      bufferPct: 2.5,
                    });
                  }
                });
                return nextDays;
              });
            }}
            onProfileChange={(updatedProfile) => {
              if (profile?.isLocked || profile?.panelLocks?.schedule) return;
              const newDates = updatedProfile.periodeDates || [];
              autoArchiveOnDateChange(profile, newDates);
              handleSetProfileSync(updatedProfile);
              if (newDates[0] && /^\d{4}-\d{2}-\d{2}$/.test(newDates[0])) {
                const remapped = remapMasterMenuToDates(masterMenu, centralPlannedDates, newDates, {
                  startDate: newDates[0],
                  calendarMonth: newDates[0].slice(0, 7),
                  periodeDates: newDates,
                });
                handleSetMasterMenuSync((prevMenu) =>
                  remapMasterMenuToDates(prevMenu, centralPlannedDates, newDates, {
                    startDate: newDates[0],
                    calendarMonth: newDates[0].slice(0, 7),
                    periodeDates: newDates,
                  })
                );
                setActiveCalendarDate(newDates[0]);
                applyDatePoolsForPeriodSwitch(centralPlannedDates, newDates, remapped);
              }
            }}
            onSendToFoodCost={(updatedMenu, dates) => {
              const effectiveDates = dates && dates.length > 0 ? dates : centralPlannedDates;
              autoArchiveOnDateChange(profile, effectiveDates);
              const normMenu = ensureMasterMenuPlans(updatedMenu, effectiveDates);
              const targetDays = Math.max(effectiveDates.length, 1);

              // Ensure harianPM covers all planned days and stays synced with pool
              if (targetDays > harianPMRef.current.length) {
                const basePm = harianPMRef.current;
                const templateSasaran = basePm[0]?.sasaran || EMPTY_SASARAN_LIST;
                const templateUraian = basePm[0]?.uraian || [];
                const nextHarian = [...basePm];
                for (let d = basePm.length + 1; d <= targetDays; d++) {
                  nextHarian.push({
                    hariKe: d,
                    tanggal: isIsoDateString(effectiveDates[d - 1]) ? effectiveDates[d - 1] : undefined,
                    sasaran: templateSasaran.map((s) => ({ ...s })),
                    uraian: templateUraian.map((u) => ({ ...u })),
                  });
                }
                handleHarianPmChange(nextHarian);
              }

              // Map Master Menu plans & dates into FoodCostDay entries automatically
              const nextFoodCostDays = [...foodCostDaysRef.current];
              // Build existing non-zero Harga Satuan lookup from Food Cost panel
              const priceMap = new Map<string, number>();
              const recordPrice = (r: BahanMakananInput) => {
                const p = Number(r.hargaSatuan) || 0;
                if (p <= 0) return;
                if (r.tkpiId && !priceMap.has(r.tkpiId)) priceMap.set(r.tkpiId, p);
                const nm = (r.nama || "").trim().toLowerCase();
                if (nm && !priceMap.has(nm)) priceMap.set(nm, p);
              };
              nextFoodCostDays.forEach((d) => {
                (d.porsiBesarBahan || []).forEach(recordPrice);
                (d.porsiKecilBahan || []).forEach(recordPrice);
                (d.categoryEntries || []).forEach((ce) => (ce.bahanList || []).forEach(recordPrice));
              });

              const plans = normMenu.plans || [];

              plans.forEach((plan) => {
                for (let idx = 0; idx < targetDays; idx++) {
                  const dayNum = idx + 1;
                  if (isDateLockedInList(lockedFoodCostKeys, effectiveDates, dayNum)) {
                    continue;
                  }
                  const daySasaranIds = getPlanSasaranIdsForDate(plan, effectiveDates, dayNum);
                  const targets: FoodCostDay["jenisMenu"][] = [];
                  const hasSekolah = daySasaranIds.some((id) =>
                    SEKOLAH_SASARAN_IDS.includes(stripAlergiPrefix(id))
                  );
                  const hasMpAsi = daySasaranIds.some((id) =>
                    MPASI_SASARAN_IDS.includes(stripAlergiPrefix(id))
                  );
                  const has3B = daySasaranIds.some((id) =>
                    ["anak_balita", "anak_balita_13_59", "ibu_hamil", "ibu_menyusui"].includes(
                      stripAlergiPrefix(id)
                    )
                  );
                  const isAlergiPlan =
                    plan.dietType === "Alergi" || daySasaranIds.some((id) => isAlergiSasaranId(id));

                  if (hasSekolah) {
                    if (isAlergiPlan) targets.push("Alergi");
                    else if (plan.dietType === "Kering") targets.push("Kering");
                    else targets.push("Basah");
                  }
                  if (hasMpAsi || plan.dietType === "MP-ASI") {
                    targets.push("MP-ASI");
                  }
                  if (has3B) {
                    if (isAlergiPlan) targets.push("3B-Alergi");
                    else if (plan.dietType === "Kering") targets.push("3B-Kering");
                    else if (plan.dietType !== "MP-ASI") targets.push("3B-Basah");
                  }

                  const dayMenuItem = plan.days?.[idx];
                  const menuName = composeMenuName(dayMenuItem);
                  const tanggal = effectiveDates[idx] || "";
                  const explicitBahan = (dayMenuItem?.bahanList || []).filter((b) => b.tkpiId);
                  const hasExplicitBahan = explicitBahan.length > 0;
                  const mmBahan = hasExplicitBahan
                    ? explicitBahan
                    : autoExtractBahanListFromMenuItem(dayMenuItem, tkpiList).items;
                  const rowPrefix = `fc_mm_${plan.id}_${dayNum}_`;
                  const toFcRows = (prefix: string): BahanMakananInput[] =>
                    mmBahan.map((b, bIdx) => {
                      const normNama = (b.namaBahan || "").trim().toLowerCase();
                      const ownPrice = Number(b.hargaSatuan) || 0;
                      const resolvedPrice =
                        ownPrice > 0
                          ? ownPrice
                          : priceMap.get(b.tkpiId) || (normNama ? priceMap.get(normNama) : undefined) || 0;
                      return {
                        id: `${rowPrefix}${prefix}_${b.id || bIdx}`,
                        tkpiId: b.tkpiId,
                        nama: b.namaBahan || "",
                        beratBB: Number(b.beratBB) || 0,
                        urt: b.urt || "",
                        hargaSatuan: resolvedPrice,
                        bdd: b.bdd ?? 100,
                        formula: b.formula || "kg",
                      };
                    });

                  targets.forEach((jenisMenu) => {
                    const existingIdx = nextFoodCostDays.findIndex(
                      (fc) => fc.hariKe === dayNum && fc.jenisMenu === jenisMenu
                    );
                    if (existingIdx >= 0) {
                      const prevFc = nextFoodCostDays[existingIdx];
                      const nextCategoryEntries = Array.isArray(prevFc.categoryEntries)
                        ? prevFc.categoryEntries.map((ce, ceIdx) =>
                            (hasExplicitBahan || (ce.bahanList || []).length === 0) && mmBahan.length > 0
                              ? { ...ce, bahanList: toFcRows(`cat_${ceIdx}`) }
                              : ce
                          )
                        : prevFc.categoryEntries;
                      nextFoodCostDays[existingIdx] = {
                        ...prevFc,
                        namaMenu:
                          prevFc.isCustomNamaMenu && (prevFc.namaMenu || "").trim()
                            ? prevFc.namaMenu
                            : menuName,
                        tanggal,
                        sasaranIds: daySasaranIds,
                        masterMenuPlanId: plan.id,
                        porsiBesarBahan:
                          (hasExplicitBahan || (prevFc.porsiBesarBahan || []).length === 0) && mmBahan.length > 0
                            ? toFcRows("b")
                            : prevFc.porsiBesarBahan,
                        porsiKecilBahan:
                          (hasExplicitBahan || (prevFc.porsiKecilBahan || []).length === 0) && mmBahan.length > 0
                            ? toFcRows("k")
                            : prevFc.porsiKecilBahan,
                        categoryEntries: nextCategoryEntries,
                      };
                    } else if (menuName.trim() || mmBahan.length > 0) {
                      nextFoodCostDays.push({
                        hariKe: dayNum,
                        jenisMenu,
                        namaMenu: menuName,
                        tanggal,
                        sasaranIds: daySasaranIds,
                        masterMenuPlanId: plan.id,
                        porsiBesarBahan: mmBahan.length > 0 ? toFcRows("b") : [],
                        porsiKecilBahan: mmBahan.length > 0 ? toFcRows("k") : [],
                        bufferPct: 2.5,
                      });
                    }
                  });
                }
              });

              handleFoodCostDaysChange(nextFoodCostDays);
            }}
            onNavigateToFoodCost={() => setActiveTab("foodcost")}
            customLogo={customLogo} 
            kopLine1={kopLine1}
            setKopLine1={handleSetKopLine1Sync}
            kopLine2={kopLine2}
            setKopLine2={handleSetKopLine2Sync}
            kopLine3={kopLine3}
            setKopLine3={handleSetKopLine3Sync}
            kopLine4={kopLine4}
            setKopLine4={handleSetKopLine4Sync}
            leftLogo={kopLeftLogo}
            setLeftLogo={handleUpdateLeftLogo}
            rightLogo={kopRightLogo}
            setRightLogo={handleUpdateRightLogo}
            leftLogoCrop={leftLogoCrop}
            setLeftLogoCrop={handleSetLeftLogoCropSync}
            rightLogoCrop={rightLogoCrop}
            setRightLogoCrop={handleSetRightLogoCropSync}
            kopConfig={kopConfig}
            paperSize={paperSize}
            setPaperSize={handleSetPaperSizeSync}
            isAdmin={isAdminUser}
            saveSync={saveSyncProps}
          />
        )}

        {activeTab === "foodcost" && (
          <FoodCostTab
            foodCostDays={foodCostDays}
            tkpiList={tkpiList}
            masterMenu={masterMenu}
            onMasterMenuChange={handleSetMasterMenuSync}
            harianPM={harianPM}
            onFoodCostDaysChange={handleFoodCostDaysChange}
            profile={profile}
            globalPlannedDates={centralPlannedDates}
            globalScheduleConfig={centralScheduleConfig}
            isLocked={false}
            lockedDateKeys={lockedFoodCostKeys}
            lockedMenuDateKeys={profile?.lockedDatesByPanel?.menu || []}
            onToggleDateLock={(dayNum, dateKey, nextLocked) =>
              handleToggleDateLock("foodcost", dayNum, dateKey, nextLocked)
            }
            onWorksheetChoicesChange={handleWorksheetChoicesChange}
            onActiveDayChange={setActivePlanningDay}
            onOpenGlobalScheduleConfig={() => setShowGlobalScheduleBar(true)}
            todayIso={todayIsoTick}
            customLogo={customLogo}
            kopLine1={kopLine1}
            setKopLine1={handleSetKopLine1Sync}
            kopLine2={kopLine2}
            setKopLine2={handleSetKopLine2Sync}
            kopLine3={kopLine3}
            setKopLine3={handleSetKopLine3Sync}
            kopLine4={kopLine4}
            setKopLine4={handleSetKopLine4Sync}
            leftLogo={kopLeftLogo}
            setLeftLogo={handleUpdateLeftLogo}
            rightLogo={kopRightLogo}
            setRightLogo={handleUpdateRightLogo}
            leftLogoCrop={leftLogoCrop}
            setLeftLogoCrop={handleSetLeftLogoCropSync}
            rightLogoCrop={rightLogoCrop}
            setRightLogoCrop={handleSetRightLogoCropSync}
            kopConfig={kopConfig}
            bumbuPct={bumbuPct}
            setBumbuPct={handleSetBumbuPctSync}
            paperSize={paperSize}
            setPaperSize={handleSetPaperSizeSync}
            pmSettings={pmSettings}
            setPmSettings={handleSetPmSettingsSync}
            onNavigateToMasterMenu={() => setActiveTab("menu")}
            onNavigateToPM={() => setActiveTab("penerima")}
            onSendToNotaPesanan={() => {
              setActiveTab("notalogistik");
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
            isAdmin={isAdminUser}
            userUid={user?.uid}
            foodCostExtras={foodCostExtras}
            onFoodCostExtrasChange={handleFoodCostExtrasChangeSync}
            saveSync={saveSyncProps}
            requestedDay={requestedFoodCostDay}
            onClearRequestedDay={() => setRequestedFoodCostDay(null)}
          />
        )}

        {activeTab === "cekgizi" && (
          <CekGiziTab 
            tkpiList={tkpiList} 
            items={cekGiziItems}
            setItems={handleSetCekGiziItemsSync}
            kopLine1={kopLine1}
            setKopLine1={handleSetKopLine1Sync}
            kopLine2={kopLine2}
            setKopLine2={handleSetKopLine2Sync}
            kopLine3={kopLine3}
            setKopLine3={handleSetKopLine3Sync}
            kopLine4={kopLine4}
            setKopLine4={handleSetKopLine4Sync}
            leftLogo={kopLeftLogo}
            setLeftLogo={handleUpdateLeftLogo}
            rightLogo={kopRightLogo}
            setRightLogo={handleUpdateRightLogo}
            leftLogoCrop={leftLogoCrop}
            setLeftLogoCrop={handleSetLeftLogoCropSync}
            rightLogoCrop={rightLogoCrop}
            setRightLogoCrop={handleSetRightLogoCropSync}
            kopConfig={kopConfig}
            setKopConfig={handleSetKopConfigSync}
            profile={profile}
            paperSize={paperSize}
            setPaperSize={handleSetPaperSizeSync}
            isAdmin={isAdminUser}
            saveSync={saveSyncProps}
            masterMenu={masterMenu}
            plannedDates={centralPlannedDates}
            foodCostDays={foodCostDays}
            harianPM={harianPM}
            collections={foodCostExtras.sandboxMenuCollections || []}
            onCollectionsChange={(nextCols) =>
              handleFoodCostExtrasChangeSync({
                ...foodCostExtrasRef.current,
                sandboxMenuCollections: nextCols,
                updatedAtMs: Date.now(),
              })
            }
            standarResepList={foodCostExtras.standarResepList || []}
            onStandarResepChange={(nextReseps) =>
              handleFoodCostExtrasChangeSync({
                ...foodCostExtrasRef.current,
                standarResepList: nextReseps,
                updatedAtMs: Date.now(),
              })
            }
            onApplyToFoodCost={handleApplySandboxCollectionToFoodCost}
            onNavigateToFoodCost={() => {
              handleSelectNavTab("foodcost");
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          />
        )}

        {activeTab === "juknis" && (
          <RujukanJuknisTab />
        )}

        {activeTab === "tkpi" && (
          <div className="space-y-6" id="tkpi-database-tab">
            {/* TKPI top summary and excel upload */}
            <div className="bg-white p-5 rounded-2xl border border-slate-100 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-5">
              <div className="space-y-1">
                <h3 className="text-base font-semibold text-slate-800 flex items-center gap-2">
                  <Database className="w-5 h-5 text-rose-500" />
                  Database TKPI 2020 — Rujukan Permanen Bawaan Aplikasi
                </h3>
                <p className="text-xs text-slate-500">
                  Data komposisi gizi per 100 gram sesuai standar resmi TKPI 2020 ({INITIAL_TKPI_DATABASE.length} bahan) tertanam permanen di dalam aplikasi sebagai acuan bersama seluruh pengguna. Tidak menggunakan kuota database sehingga tidak memengaruhi batas penyimpanan Anda.
                </p>
                <div className="pt-1 flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold whitespace-nowrap">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span>Rujukan Permanen · 0 Kuota Database</span>
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={restoreDefaultTkpi}
                  type="button"
                  className="flex items-center gap-1.5 px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold cursor-pointer transition"
                  title="Sinkronkan ulang seluruh data standar spreadsheet TKPI 2020"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Sinkronkan TKPI 2020
                </button>
                <button
                  onClick={clearAllTkpi}
                  type="button"
                  className="flex items-center gap-1.5 px-3 py-2 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-xl text-xs font-semibold cursor-pointer transition"
                  title="Kosongkan seluruh data TKPI untuk unggah kustom"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Kosongkan TKPI
                </button>
                <button
                  onClick={handleDownloadTemplate}
                  type="button"
                  className="flex items-center gap-1.5 px-3 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-600 rounded-xl text-xs font-semibold cursor-pointer transition"
                >
                  <Download className="w-3.5 h-3.5" />
                  Unduh Format TKPI 2020
                </button>
                <label className="flex items-center gap-1.5 px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold cursor-pointer transition shadow-xs">
                  <Upload className="w-3.5 h-3.5" />
                  Unggah Excel / CSV
                  <input type="file" accept=".xlsx, .xls, .csv" onChange={handleTkpiUpload} className="hidden" />
                </label>
              </div>
            </div>

            {tkpiNotice && (
              <div
                className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 ${
                  tkpiNotice.type === "success"
                    ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                    : tkpiNotice.type === "error"
                      ? "bg-rose-50 border-rose-200 text-rose-900"
                      : "bg-indigo-50 border-indigo-200 text-indigo-900"
                }`}
              >
                <span>{tkpiNotice.text}</span>
                <button
                  type="button"
                  onClick={() => setTkpiNotice(null)}
                  className="px-2 py-0.5 text-xs font-bold hover:underline cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            )}

            {/* Category Management Panel */}
            <div className="bg-white p-5 rounded-2xl border border-slate-100 shadow-sm space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <Tags className="w-4 h-4 text-indigo-600" />
                  <h4 className="font-bold text-slate-800 text-sm">Kelola Kategori Bahan Pangan ({availableCategories.length} Kategori)</h4>
                </div>
                <span className="text-[11px] text-slate-400">Pilih kategori untuk memfilter, atau klik tombol hapus (<Trash2 className="w-3 h-3 inline text-rose-500" />) pada kategori untuk menghapus seluruh bahannya.</span>
              </div>

              <div className="flex flex-wrap gap-2 pt-1 max-h-36 overflow-y-auto pr-1">
                <button
                  type="button"
                  onClick={() => setSelectedCategoryFilter("all")}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                    selectedCategoryFilter === "all"
                      ? "bg-slate-900 text-white shadow-xs"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  Semua Kategori ({tkpiList.length})
                </button>
                {availableCategories.map((cat) => {
                  const count = categoryCountsMap[cat] || 0;
                  const isSelected = selectedCategoryFilter === cat;
                  return (
                    <div
                      key={cat}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                        isSelected
                          ? "bg-indigo-50 border-indigo-200 text-indigo-700 shadow-2xs"
                          : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedCategoryFilter(isSelected ? "all" : cat)}
                        className="flex items-center gap-1.5 cursor-pointer"
                      >
                        <span>{cat}</span>
                        <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${isSelected ? "bg-indigo-200 text-indigo-900" : "bg-slate-100 text-slate-600"}`}>
                          {count}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteCategory(cat);
                        }}
                        className="text-slate-400 hover:text-rose-600 p-0.5 rounded transition cursor-pointer ml-1"
                        title={`Hapus kategori "${cat}" beserta ${count} bahannya`}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
              {/* Form to add item manually */}
              <div className="bg-white p-5 rounded-2xl border border-slate-100 shadow-sm h-fit xl:col-span-4 space-y-4">
                <h4 className="font-bold text-slate-800 text-sm pb-2 border-b border-slate-100 flex items-center gap-1.5">
                  <Plus className="w-4 h-4 text-rose-500" />
                  Tambah Bahan Makanan Kustom
                </h4>

                <form onSubmit={handleAddTkpiSubmit} className="space-y-4 text-xs">
                  {/* GROUP 1: Informasi Utama */}
                  <div className="space-y-3 bg-slate-50/50 p-3 rounded-xl border border-slate-100">
                    <span className="text-[10px] font-black text-rose-700 uppercase tracking-wider block">1. Informasi Utama & Klasifikasi</span>
                    
                    <div className="space-y-1">
                      <label className="font-bold text-slate-500 uppercase tracking-wider block">Nama Bahan Pangan <span className="text-red-500">*</span></label>
                      <input
                        id="form-tkpi-nama"
                        type="text"
                        required
                        value={newTkpiItem.nama || ""}
                        onChange={(e) => setNewTkpiItem({ ...newTkpiItem, nama: e.target.value })}
                        className="w-full px-3 py-1.5 border border-slate-200 rounded-lg text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-rose-500 bg-white"
                        placeholder="e.g. Ikan Mas Segar"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <label className="font-bold text-slate-500 uppercase tracking-wider block">Kategori</label>
                        <input
                          id="form-tkpi-kategori"
                          type="text"
                          value={newTkpiItem.kategori || ""}
                          onChange={(e) => setNewTkpiItem({ ...newTkpiItem, kategori: e.target.value })}
                          className="w-full px-2 py-1.5 border border-slate-200 rounded-lg text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-rose-500 bg-white"
                          placeholder="e.g. Ikan & Kerang"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="font-bold text-slate-500 uppercase tracking-wider block">(SUMBER)</label>
                        <input
                          id="form-tkpi-sumber"
                          type="text"
                          value={newTkpiItem.sumber || ""}
                          onChange={(e) => setNewTkpiItem({ ...newTkpiItem, sumber: e.target.value })}
                          className="w-full px-2 py-1.5 border border-slate-200 rounded-lg text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-rose-500 bg-white"
                          placeholder="e.g. Hewani"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <label className="font-bold text-slate-500 uppercase tracking-wider block">Berat Standar (g)</label>
                        <input
                          id="form-tkpi-beratStandar"
                          type="number"
                          min="1"
                          value={newTkpiItem.beratStandar || ""}
                          onChange={(e) => setNewTkpiItem({ ...newTkpiItem, beratStandar: Number(e.target.value) })}
                          className="w-full px-2 py-1.5 border border-slate-200 rounded-lg text-xs text-slate-800 font-mono text-right bg-white"
                          placeholder="100"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="font-bold text-slate-500 uppercase tracking-wider block">BDD (%)</label>
                        <input
                          id="form-tkpi-bdd"
                          type="number"
                          min="1"
                          max="100"
                          value={newTkpiItem.bdd || ""}
                          onChange={(e) => setNewTkpiItem({ ...newTkpiItem, bdd: Number(e.target.value) })}
                          className="w-full px-2 py-1.5 border border-slate-200 rounded-lg text-xs text-slate-800 font-mono text-right bg-white"
                          placeholder="100"
                        />
                      </div>
                    </div>
                  </div>

                  {/* GROUP 2: Proksimat / Makro Gizi */}
                  <div className="space-y-3 bg-amber-50/20 p-3 rounded-xl border border-amber-100/30">
                    <span className="text-[10px] font-black text-amber-700 uppercase tracking-wider block">2. Kandungan Makro & Proksimat</span>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      <div className="space-y-1">
                        <label className="text-slate-500 block text-[10px]">Energi (kkal)</label>
                        <input
                          id="form-tkpi-energi"
                          type="number"
                          step="0.1"
                          value={newTkpiItem.energi || 0}
                          onChange={(e) => setNewTkpiItem({ ...newTkpiItem, energi: Number(e.target.value) })}
                          className="w-full px-1.5 py-1 border border-slate-200 rounded bg-white font-mono text-right"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-slate-500 block text-[10px]">Protein (g)</label>
                        <input
                          id="form-tkpi-protein"
                          type="number"
                          step="0.1"
                          value={newTkpiItem.protein || 0}
                          onChange={(e) => setNewTkpiItem({ ...newTkpiItem, protein: Number(e.target.value) })}
                          className="w-full px-1.5 py-1 border border-slate-200 rounded bg-white font-mono text-right"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-slate-500 block text-[10px]">Lemak (g)</label>
                        <input
                          id="form-tkpi-lemak"
                          type="number"
                          step="0.1"
                          value={newTkpiItem.lemak || 0}
                          onChange={(e) => setNewTkpiItem({ ...newTkpiItem, lemak: Number(e.target.value) })}
                          className="w-full px-1.5 py-1 border border-slate-200 rounded bg-white font-mono text-right"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-slate-500 block text-[10px]">Karbohidrat (g)</label>
                        <input
                          id="form-tkpi-kh"
                          type="number"
                          step="0.1"
                          value={newTkpiItem.kh || 0}
                          onChange={(e) => setNewTkpiItem({ ...newTkpiItem, kh: Number(e.target.value) })}
                          className="w-full px-1.5 py-1 border border-slate-200 rounded bg-white font-mono text-right"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-slate-500 block text-[10px]">Serat (g)</label>
                        <input
                          id="form-tkpi-serat"
                          type="number"
                          step="0.1"
                          value={newTkpiItem.serat || 0}
                          onChange={(e) => setNewTkpiItem({ ...newTkpiItem, serat: Number(e.target.value) })}
                          className="w-full px-1.5 py-1 border border-slate-200 rounded bg-white font-mono text-right"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-slate-500 block text-[10px]">Abu (g)</label>
                        <input
                          id="form-tkpi-abu"
                          type="number"
                          step="0.1"
                          value={newTkpiItem.abu || 0}
                          onChange={(e) => setNewTkpiItem({ ...newTkpiItem, abu: Number(e.target.value) })}
                          className="w-full px-1.5 py-1 border border-slate-200 rounded bg-white font-mono text-right"
                        />
                      </div>
                      <div className="space-y-1 col-span-2 sm:col-span-1">
                        <label className="text-slate-500 block text-[10px]">AIR (g)</label>
                        <input
                          id="form-tkpi-air"
                          type="number"
                          step="0.1"
                          value={newTkpiItem.air || 0}
                          onChange={(e) => setNewTkpiItem({ ...newTkpiItem, air: Number(e.target.value) })}
                          className="w-full px-1.5 py-1 border border-slate-200 rounded bg-white font-mono text-right"
                        />
                      </div>
                    </div>
                  </div>

                  {/* GROUP 3: Mineral */}
                  <div className="space-y-3 bg-indigo-50/20 p-3 rounded-xl border border-indigo-100/30">
                    <span className="text-[10px] font-black text-indigo-700 uppercase tracking-wider block">3. Kandungan Mineral</span>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      <div className="space-y-1">
                        <label className="text-slate-500 block text-[10px]">Kalsium (mg)</label>
                        <input
                          id="form-tkpi-ca"
                          type="number"
                          step="0.1"
                          value={newTkpiItem.ca || 0}
                          onChange={(e) => setNewTkpiItem({ ...newTkpiItem, ca: Number(e.target.value) })}
                          className="w-full px-1.5 py-1 border border-slate-200 rounded bg-white font-mono text-right"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-slate-500 block text-[10px]">Fosfor (mg)</label>
                        <input
                          id="form-tkpi-p"
                          type="number"
                          step="0.1"
                          value={newTkpiItem.p || 0}
                          onChange={(e) => setNewTkpiItem({ ...newTkpiItem, p: Number(e.target.value) })}
                          className="w-full px-1.5 py-1 border border-slate-200 rounded bg-white font-mono text-right"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-slate-500 block text-[10px]">Zat Besi (mg)</label>
                        <input
                          id="form-tkpi-fe"
                          type="number"
                          step="0.1"
                          value={newTkpiItem.fe || 0}
                          onChange={(e) => setNewTkpiItem({ ...newTkpiItem, fe: Number(e.target.value) })}
                          className="w-full px-1.5 py-1 border border-slate-200 rounded bg-white font-mono text-right"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-slate-500 block text-[10px]">Natrium (mg)</label>
                        <input
                          id="form-tkpi-na"
                          type="number"
                          step="0.1"
                          value={newTkpiItem.na || 0}
                          onChange={(e) => setNewTkpiItem({ ...newTkpiItem, na: Number(e.target.value) })}
                          className="w-full px-1.5 py-1 border border-slate-200 rounded bg-white font-mono text-right"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-slate-500 block text-[10px]">Kalium (mg)</label>
                        <input
                          id="form-tkpi-k"
                          type="number"
                          step="0.1"
                          value={newTkpiItem.k || 0}
                          onChange={(e) => setNewTkpiItem({ ...newTkpiItem, k: Number(e.target.value) })}
                          className="w-full px-1.5 py-1 border border-slate-200 rounded bg-white font-mono text-right"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-slate-500 block text-[10px]">Tembaga (mg)</label>
                        <input
                          id="form-tkpi-cu"
                          type="number"
                          step="0.01"
                          value={newTkpiItem.cu || 0}
                          onChange={(e) => setNewTkpiItem({ ...newTkpiItem, cu: Number(e.target.value) })}
                          className="w-full px-1.5 py-1 border border-slate-200 rounded bg-white font-mono text-right"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-slate-500 block text-[10px]">Seng (mg)</label>
                        <input
                          id="form-tkpi-zn"
                          type="number"
                          step="0.1"
                          value={newTkpiItem.zn || 0}
                          onChange={(e) => setNewTkpiItem({ ...newTkpiItem, zn: Number(e.target.value) })}
                          className="w-full px-1.5 py-1 border border-slate-200 rounded bg-white font-mono text-right"
                        />
                      </div>
                    </div>
                  </div>

                  {/* GROUP 4: Vitamin */}
                  <div className="space-y-3 bg-rose-50/20 p-3 rounded-xl border border-rose-100/30">
                    <span className="text-[10px] font-black text-rose-700 uppercase tracking-wider block">4. Kandungan Vitamin</span>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      <div className="space-y-1">
                        <label className="text-slate-500 block text-[10px]">Retinol (mcg)</label>
                        <input
                          id="form-tkpi-retinol"
                          type="number"
                          step="0.1"
                          value={newTkpiItem.retinol || 0}
                          onChange={(e) => setNewTkpiItem({ ...newTkpiItem, retinol: Number(e.target.value) })}
                          className="w-full px-1.5 py-1 border border-slate-200 rounded bg-white font-mono text-right"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-slate-500 block text-[10px]">BKAR (mcg)</label>
                        <input
                          id="form-tkpi-b-karoten"
                          type="number"
                          step="0.1"
                          value={newTkpiItem.b_karoten || 0}
                          onChange={(e) => setNewTkpiItem({ ...newTkpiItem, b_karoten: Number(e.target.value) })}
                          className="w-full px-1.5 py-1 border border-slate-200 rounded bg-white font-mono text-right"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-slate-500 block text-[10px]">KARTOTAL (mcg)</label>
                        <input
                          id="form-tkpi-kartotal"
                          type="number"
                          step="0.1"
                          value={newTkpiItem.kartotal || 0}
                          onChange={(e) => setNewTkpiItem({ ...newTkpiItem, kartotal: Number(e.target.value) })}
                          className="w-full px-1.5 py-1 border border-slate-200 rounded bg-white font-mono text-right"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-slate-500 block text-[10px]">THIAMIN (mg)</label>
                        <input
                          id="form-tkpi-thiamin"
                          type="number"
                          step="0.01"
                          value={newTkpiItem.thiamin || 0}
                          onChange={(e) => setNewTkpiItem({ ...newTkpiItem, thiamin: Number(e.target.value) })}
                          className="w-full px-1.5 py-1 border border-slate-200 rounded bg-white font-mono text-right"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-slate-500 block text-[10px]">RIBOFLAVIN (mg)</label>
                        <input
                          id="form-tkpi-riboflavin"
                          type="number"
                          step="0.01"
                          value={newTkpiItem.riboflavin || 0}
                          onChange={(e) => setNewTkpiItem({ ...newTkpiItem, riboflavin: Number(e.target.value) })}
                          className="w-full px-1.5 py-1 border border-slate-200 rounded bg-white font-mono text-right"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-slate-500 block text-[10px]">NIASIN (mg)</label>
                        <input
                          id="form-tkpi-niasin"
                          type="number"
                          step="0.1"
                          value={newTkpiItem.niasin || 0}
                          onChange={(e) => setNewTkpiItem({ ...newTkpiItem, niasin: Number(e.target.value) })}
                          className="w-full px-1.5 py-1 border border-slate-200 rounded bg-white font-mono text-right"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-slate-500 block text-[10px]">VIT_C (mg)</label>
                        <input
                          id="form-tkpi-vit_c"
                          type="number"
                          step="0.1"
                          value={newTkpiItem.vit_c || 0}
                          onChange={(e) => setNewTkpiItem({ ...newTkpiItem, vit_c: Number(e.target.value) })}
                          className="w-full px-1.5 py-1 border border-slate-200 rounded bg-white font-mono text-right"
                        />
                      </div>
                    </div>
                  </div>

                  <button
                    id="btn-form-tkpi-submit"
                    type="submit"
                    className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold transition text-xs shadow-md mt-6"
                  >
                    Tambah Bahan (Format Tabel TKPI)
                  </button>
                </form>
              </div>

              {/* List of items */}
              <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden xl:col-span-8 flex flex-col h-[750px]">
                <div className="p-4 bg-slate-50/50 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <h4 className="font-bold text-slate-800 text-sm">
                      Daftar Bahan Terdaftar ({filteredTkpiList.length} Bahan)
                    </h4>
                    <span className="text-[10px] text-slate-400 italic font-medium">
                      Bahan kustom memiliki tombol hapus. Geser tabel ke kanan untuk melihat nutrisi lengkap.
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative w-full sm:w-60">
                      <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        id="search-tkpi-input"
                        type="text"
                        placeholder="Cari nama, kategori, sumber..."
                        value={tkpiSearchQuery}
                        onChange={(e) => setTkpiSearchQuery(e.target.value)}
                        className="w-full pl-8 pr-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-700 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-rose-500"
                      />
                    </div>
                  </div>
                </div>

                <div className="overflow-x-auto flex-1">
                  <table className="w-full text-left border-collapse text-xs table-fixed min-w-[2160px]">
                    <thead className="bg-slate-100 text-slate-700 font-bold uppercase tracking-wider text-[10px] sticky top-0 z-10 shadow-xs">
                      <tr>
                        <th className="p-3 w-14 text-center">NO</th>
                        <th className="p-3 w-40">KATEGORI</th>
                        <th className="p-3 w-56">NAMA BAHAN</th>
                        <th className="p-3 w-36">SUMBER</th>
                        <th className="p-3 w-28 text-center">BERAT STANDAR</th>
                        <th className="p-3 w-24 text-center">% BDD</th>
                        <th className="p-3 w-24 text-center">ENERGI</th>
                        <th className="p-3 w-24 text-center">PROTEIN</th>
                        <th className="p-3 w-24 text-center">LEMAK</th>
                        <th className="p-3 w-20 text-center">KH</th>
                        <th className="p-3 w-24 text-center">SERAT</th>
                        <th className="p-3 w-20 text-center">ABU</th>
                        <th className="p-3 w-24 text-center">KALSIUM</th>
                        <th className="p-3 w-24 text-center">FOSFOR</th>
                        <th className="p-3 w-20 text-center">BESI</th>
                        <th className="p-3 w-24 text-center">NATRIUM</th>
                        <th className="p-3 w-24 text-center">KALIUM</th>
                        <th className="p-3 w-24 text-center">TEMBAGA</th>
                        <th className="p-3 w-20 text-center">SENG</th>
                        <th className="p-3 w-24 text-center">RETINOL</th>
                        <th className="p-3 w-24 text-center">BKAR</th>
                        <th className="p-3 w-24 text-center">KARTOTAL</th>
                        <th className="p-3 w-24 text-center">THIAMIN</th>
                        <th className="p-3 w-24 text-center">RIBOFLAVIN</th>
                        <th className="p-3 w-24 text-center">NIASIN</th>
                        <th className="p-3 w-24 text-center">VIT_C</th>
                        <th className="p-3 w-24 text-center">AIR</th>
                        <th className="p-3 w-20 text-center">AKSI</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-slate-700">
                      {paginatedTkpiList.length > 0 ? (
                        paginatedTkpiList.map((t, idx) => {
                          const globalIdx = (tkpiPage - 1) * tkpiItemsPerPage + idx + 1;
                          return (
                            <tr key={t.id} className="hover:bg-slate-50/50">
                              <td className="p-2.5 text-center text-slate-500 font-mono tabular-nums">{t.no ?? globalIdx}</td>
                              <td className="p-2.5 truncate font-semibold text-rose-800 bg-rose-50/10">
                                {t.kategori || t.sumber || "Umum"}
                              </td>
                              <td className="p-2.5 font-bold text-slate-800 truncate" title={t.nama}>{t.nama}</td>
                              <td className="p-2.5 truncate text-slate-500 font-medium">{t.sumber}</td>
                              <td className="p-2.5 text-center font-mono tabular-nums text-indigo-700 font-medium">
                                {t.beratStandar !== undefined ? t.beratStandar : 100} g
                              </td>
                              <td className="p-2.5 text-center font-mono tabular-nums font-bold text-slate-600">{t.bdd}%</td>
                              <td className="p-2.5 text-center font-mono tabular-nums text-amber-700 font-extrabold">{(t.energi || 0).toFixed(0)}</td>
                              <td className="p-2.5 text-center font-mono tabular-nums text-indigo-700 font-bold">{(t.protein || 0).toFixed(1)}g</td>
                              <td className="p-2.5 text-center font-mono tabular-nums text-rose-700 font-bold">{(t.lemak || 0).toFixed(1)}g</td>
                              <td className="p-2.5 text-center font-mono tabular-nums text-cyan-700 font-bold">{(t.kh || 0).toFixed(1)}g</td>
                              <td className="p-2.5 text-center font-mono tabular-nums text-emerald-700 font-bold">{(t.serat || 0).toFixed(1)}g</td>
                              <td className="p-2.5 text-center font-mono tabular-nums text-slate-500">{t.abu !== undefined ? t.abu.toFixed(1) : "0.0"}g</td>
                              <td className="p-2.5 text-center font-mono tabular-nums text-teal-700 font-semibold">{t.ca ?? 0}</td>
                              <td className="p-2.5 text-center font-mono tabular-nums text-purple-700">{t.p ?? 0}</td>
                              <td className="p-2.5 text-center font-mono tabular-nums text-pink-700 font-semibold">{t.fe !== undefined ? t.fe.toFixed(1) : "0.0"}</td>
                              <td className="p-2.5 text-center font-mono tabular-nums text-blue-700">{t.na ?? 0}</td>
                              <td className="p-2.5 text-center font-mono tabular-nums text-orange-700">{t.k ?? 0}</td>
                              <td className="p-2.5 text-center font-mono tabular-nums text-yellow-800">{t.cu !== undefined ? t.cu.toFixed(2) : "0.00"}</td>
                              <td className="p-2.5 text-center font-mono tabular-nums text-violet-800">{t.zn !== undefined ? t.zn.toFixed(1) : "0.0"}</td>
                              <td className="p-2.5 text-center font-mono tabular-nums text-red-600">{t.retinol ?? 0}</td>
                              <td className="p-2.5 text-center font-mono tabular-nums text-orange-600">{t.b_karoten ?? 0}</td>
                              <td className="p-2.5 text-center font-mono tabular-nums text-amber-700">{t.kartotal ?? 0}</td>
                              <td className="p-2.5 text-center font-mono tabular-nums text-amber-600 font-medium">{t.thiamin !== undefined ? t.thiamin.toFixed(2) : "0.00"}</td>
                              <td className="p-2.5 text-center font-mono tabular-nums text-lime-600 font-medium">{t.riboflavin !== undefined ? t.riboflavin.toFixed(2) : "0.00"}</td>
                              <td className="p-2.5 text-center font-mono tabular-nums text-indigo-500">{t.niasin !== undefined ? t.niasin.toFixed(1) : "0.0"}</td>
                              <td className="p-2.5 text-center font-mono tabular-nums text-red-500 font-semibold">{t.vit_c !== undefined ? t.vit_c.toFixed(1) : "0.0"}</td>
                              <td className="p-2.5 text-center font-mono tabular-nums text-sky-600 font-semibold bg-sky-50/10">
                                {t.air !== undefined ? t.air.toFixed(1) : "0.0"}g
                              </td>
                              <td className="p-2.5 text-center">
                                <button
                                  id={`btn-del-tkpi-${t.id}`}
                                  type="button"
                                  onClick={() => deleteTkpiItem(t.id)}
                                  className="p-1 hover:bg-rose-50 text-slate-400 hover:text-rose-600 rounded transition inline-flex items-center justify-center cursor-pointer"
                                  title="Hapus bahan makanan ini"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          );
                        })
                      ) : (
                        <tr>
                          <td colSpan={28} className="p-8 text-center text-slate-400 italic">
                            Tidak ada bahan makanan yang sesuai dengan kata kunci atau filter.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Pagination Controls */}
                <div className="p-3 bg-slate-50 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-600 shrink-0 select-none">
                  <div className="flex items-center gap-2">
                    <span>Tampilkan per halaman:</span>
                    <select
                      value={tkpiItemsPerPage}
                      onChange={(e) => setTkpiItemsPerPage(Number(e.target.value))}
                      className="bg-white border border-slate-200 rounded px-2 py-1 text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-rose-500"
                    >
                      <option value={25}>25</option>
                      <option value={50}>50</option>
                      <option value={100}>100</option>
                      <option value={250}>250</option>
                    </select>
                    <span className="text-slate-400">
                      • Menampilkan {filteredTkpiList.length > 0 ? (tkpiPage - 1) * tkpiItemsPerPage + 1 : 0} - {Math.min(tkpiPage * tkpiItemsPerPage, filteredTkpiList.length)} dari {filteredTkpiList.length} bahan
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={tkpiPage <= 1}
                      onClick={() => setTkpiPage((p) => Math.max(1, p - 1))}
                      className="px-3 py-1 bg-white border border-slate-200 rounded text-slate-700 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-100 font-semibold transition"
                    >
                      &laquo; Sebelumnya
                    </button>
                    <span className="font-bold text-slate-800">
                      Halaman {tkpiPage} dari {totalTkpiPages}
                    </span>
                    <button
                      type="button"
                      disabled={tkpiPage >= totalTkpiPages}
                      onClick={() => setTkpiPage((p) => Math.min(totalTkpiPages, p + 1))}
                      className="px-3 py-1 bg-white border border-slate-200 rounded text-slate-700 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-100 font-semibold transition"
                    >
                      Berikutnya &raquo;
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

            {activeTab === "handbook" && (
              <HandbookTab
                profile={profile}
                kopLines={[kopLine1, kopLine2, kopLine3, kopLine4]}
                leftLogo={kopLeftLogo}
                rightLogo={kopRightLogo}
                leftLogoCrop={leftLogoCrop}
                rightLogoCrop={rightLogoCrop}
                harianPM={harianPM}
                activeSekolahPM={sekolahPM}
                activeTigaBPM={tigaBPM}
                masterMenu={masterMenu}
                foodCostDays={foodCostDays}
                ikssData={ikssData}
                sopData={sopData}
                paperSize={paperSize}
                userEmail={user?.email}
                handbookCover={handbookCover}
                onHandbookCoverChange={handleHandbookCoverChangeSync}
                saveSync={saveSyncProps}
              />
            )}

            {activeTab === "admin" && isAdminUser && (
              <AdminPanel
                onClose={() => setActiveTab("dashboard")}
                globalLogoUrl={globalAppLogo}
                onUploadGlobalLogo={handleLogoUpload}
                onResetGlobalLogo={handleResetGlobalAppLogo}
                adminEmail={user?.email || ""}
                initialOpenBackupSetup={openBackupSetupInAdmin}
                onConsumedOpenBackupSetup={() => setOpenBackupSetupInAdmin(false)}
                onBackupDbConfigChanged={() => void refreshBackupDbPublicStatus()}
                onRetryPrimarySync={handleRetryPrimarySync}
                onSyncAllToNeon={handleSyncAllToNeon}
              />
            )}
            </React.Suspense>
          </>
      </main>

      {/* PHONE BOTTOM THUMB BAR (FIXED, SAFE-AREA AWARE, 5 ERGONOMIC >=48PX SLOTS) */}
      <nav
        aria-label="Navigasi cepat mobile"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 pb-safe bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-5 shadow-[0_-4px_12px_-4px_rgba(15,23,42,0.08)] no-print"
      >
        {[
          { id: "dashboard", label: "Dasbor", ariaLabel: "Dashboard and Output", icon: Layers },
          { id: "penerima", label: "PM", ariaLabel: "Penerima Manfaat", icon: Users },
          { id: "menu", label: "Menu", ariaLabel: "Master Menu", icon: Utensils },
          { id: "foodcost", label: "Food Cost", ariaLabel: "Nilai Gizi & Food Cost", icon: DollarSign },
        ].map((item) => {
          const ItemIcon = item.icon;
          const isCurrent = activeTab === item.id && !isMobileMenuOpen;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelectNavTab(item.id)}
              title={item.ariaLabel}
              aria-label={item.ariaLabel}
              className={`min-h-[54px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition cursor-pointer active:scale-95 ${
                isCurrent
                  ? "text-indigo-600 bg-indigo-50/70"
                  : "text-slate-500 hover:text-slate-900"
              }`}
            >
              <ItemIcon className={`w-4.5 h-4.5 ${isCurrent ? "text-indigo-600" : "text-slate-500"}`} />
              <span className="truncate max-w-full px-1 leading-tight">{item.label}</span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => setIsMobileMenuOpen(true)}
          aria-label="Buka semua menu"
          className={`min-h-[54px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition cursor-pointer active:scale-95 ${
            isMobileMenuOpen ||
            !["dashboard", "penerima", "menu", "foodcost"].includes(activeTab)
              ? "text-indigo-600 bg-indigo-50/70"
              : "text-slate-500 hover:text-slate-900"
          }`}
        >
          <Menu className="w-4.5 h-4.5" />
          <span className="truncate max-w-full px-1 leading-tight">Semua</span>
        </button>
      </nav>

      {/* MOBILE & TABLET FULL-SCREEN GROUPED MENU DRAWER */}
      {isMobileMenuOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Semua Menu Aplikasi"
          className="xl:hidden fixed inset-0 z-50 bg-slate-50 flex flex-col pb-safe no-print animate-in fade-in duration-150"
        >
          <div className="bg-gradient-to-r from-indigo-900 via-indigo-950 to-slate-900 text-white px-4 pt-[calc(0.75rem+env(safe-area-inset-top,0px))] pb-3 flex items-center justify-between gap-3 shrink-0 shadow-sm">
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src={globalAppLogo || DEFAULT_FALLBACK_LOGO}
                alt="Logo Aplikasi"
                className="w-9 h-9 rounded-full object-cover border border-emerald-400 bg-white shrink-0"
                referrerPolicy="no-referrer"
                onError={(e) => {
                  (e.target as HTMLImageElement).src = DEFAULT_FALLBACK_LOGO;
                }}
              />
              <div className="min-w-0">
                <p className="text-sm font-extrabold text-white truncate leading-tight">
                  SISPERMBG · GiziSync
                </p>
                <p className="text-[11px] text-slate-300 truncate">
                  {profile.namaLembaga}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setIsMobileMenuOpen(false)}
              className="min-w-[44px] min-h-[44px] rounded-xl bg-white/10 hover:bg-white/20 text-white inline-flex items-center justify-center cursor-pointer shrink-0"
              aria-label="Tutup menu"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
            {/* Account Status Card */}
            <div className="bg-white border border-slate-200 rounded-xl p-3 flex items-center justify-between gap-2 shadow-2xs">
              {isDemoUser ? (
                <>
                  <div className="min-w-0">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-700 block">
                      Mode Demo Aktif
                    </span>
                    <span className="text-xs font-bold text-slate-800 font-mono">
                      Sisa{" "}
                      {String(Math.floor((demoSecondsLeft ?? 0) / 60)).padStart(2, "0")}:
                      {String((demoSecondsLeft ?? 0) % 60).padStart(2, "0")}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleSafeSignOut}
                    className="min-h-[40px] px-3 py-1.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Keluar
                  </button>
                </>
              ) : isCloudActive ? (
                <div className="w-full space-y-2">
                  <TenantSwitcher
                    activeTenant={activeTenant}
                    tenants={tenantList}
                    loading={isTenantLoading}
                    onSelectTenant={handleSelectTenant}
                    onCreateTenant={handleCreateTenant}
                    variant="mobile"
                  />
                  <ActiveAccountBadge
                    user={user}
                    userProfile={userProfile}
                    sppgName={profile.namaLembaga}
                    isAdminUser={isAdminUser}
                    isSyncing={isManualSyncing}
                    isLoading={isCloudLoading}
                    onSyncNow={handleManualSyncNow}
                    onSignOut={handleSafeSignOut}
                    variant="mobile"
                  />
                </div>
              ) : (
                <>
                  <div className="min-w-0">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 block">
                      Sinkronisasi Cloud
                    </span>
                    <span className="text-xs font-semibold text-slate-700">
                      Masuk agar data tersimpan otomatis
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={isCloudLoading || isGoogleSigningIn}
                    onClick={handleGoogleSignInClick}
                    className="min-h-[40px] px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-50"
                  >
                    <Cloud className="w-3.5 h-3.5" />
                    Masuk
                  </button>
                </>
              )}
            </div>

            {(
              [
                { key: "utama", title: "1. Operasional Harian" },
                { key: "dokumen", title: "2. Mutu, SOP & Arsip Laporan" },
                { key: "referensi", title: "3. Referensi & Pengaturan" },
              ] as const
            ).map((grp) => {
              const items = navTabItems.filter((t) => t.group === grp.key);
              if (items.length === 0) return null;
              return (
                <div key={grp.key} className="space-y-2">
                  <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 px-1">
                    {grp.title}
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {items.map((tab) => {
                      const TabIcon = tab.icon;
                      const isActive = activeTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => handleSelectNavTab(tab.id)}
                          className={`min-h-[52px] px-3 py-2.5 rounded-xl border text-left flex items-center gap-3 transition cursor-pointer ${
                            isActive
                              ? "bg-indigo-600 border-indigo-600 text-white shadow-sm"
                              : "bg-white border-slate-200 text-slate-800 hover:border-indigo-300"
                          }`}
                        >
                          <div
                            className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                              isActive ? "bg-white/15 text-white" : "bg-slate-100"
                            }`}
                          >
                            <TabIcon
                              className={`w-4.5 h-4.5 ${isActive ? "text-white" : tab.color}`}
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <span className="text-xs font-extrabold block truncate">
                              {tab.label}
                            </span>
                            <span
                              className={`text-[11px] block truncate ${
                                isActive ? "text-indigo-100" : "text-slate-500"
                              }`}
                            >
                              {tab.hint}
                            </span>
                          </div>
                          <ChevronRight
                            className={`w-4 h-4 shrink-0 ${
                              isActive ? "text-white" : "text-slate-300"
                            }`}
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* FOOTER */}
      <footer className="bg-white border-t border-slate-200 text-slate-600 text-xs py-3 sm:py-4 px-3 sm:px-6 mt-auto shrink-0 flex flex-col md:flex-row items-center justify-between gap-2 sm:gap-4 max-w-full shadow-[0_-4px_12px_-4px_rgba(0,0,0,0.05)] select-none">
        <div className="flex flex-col items-center md:items-start gap-1 text-center md:text-left">
          <div className="flex flex-wrap items-center justify-center md:justify-start gap-1.5 text-slate-800 text-xs font-bold">
            <span className="font-extrabold text-slate-950">Syukri Odhe | Ahli Gizi</span>
            <span className="text-slate-300">|</span>
            <span className="text-slate-600 font-medium">Sistem Perencanaan Menu Makan Bergizi Gratis</span>
          </div>
          <span className="italic text-[10px] text-slate-400">
            Dirancang untuk {profile.namaLembaga} • Juknis BGN No. 401.1/2025
          </span>
        </div>
      </footer>

      {/* AUTH ERROR WARNING MODAL */}
      {authError && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-[9999] p-4 font-sans select-none">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-rose-100/60 animate-in fade-in zoom-in duration-200 text-left">
            <div className="flex items-center gap-3 text-rose-600 mb-4">
              <div className="p-3 bg-rose-50 rounded-2xl text-rose-500 shrink-0">
                <AlertCircle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-extrabold text-slate-900 text-base leading-snug">
                  {authError === "UNAUTHORIZED_DOMAIN"
                    ? "Domain Belum Terdaftar di Firebase"
                    : authError === "APP_CHECK_REQUIRED"
                    ? "Firebase App Check Wajib Diatur"
                    : "Otentikasi Google Terkendala"}
                </h3>
                <p className="text-[10px] text-rose-500 font-extrabold tracking-wider uppercase">
                  {authError === "UNAUTHORIZED_DOMAIN"
                    ? "auth/unauthorized-domain"
                    : authError === "APP_CHECK_REQUIRED"
                    ? "auth/internal-error · Firebase App Check"
                    : authError === "INTERNAL_AUTH_ERROR"
                    ? "auth/internal-error"
                    : "Kebijakan Proteksi Iframe Browser"}
                </p>
              </div>
            </div>

            {authError === "UNAUTHORIZED_DOMAIN" ? (
              <div className="space-y-4 text-slate-600 text-xs leading-relaxed">
                <p>
                  Domain <strong>{domainAuthInfo.currentHostname || (typeof window !== "undefined" ? window.location.hostname : "")}</strong> belum terdaftar pada <strong>Authorized domains</strong> proyek Firebase aktif (<code>{FIREBASE_PROJECT_ID}</code>).
                </p>
                <div className="bg-amber-50 border border-amber-200 p-3.5 rounded-2xl text-amber-950 space-y-2.5">
                  <p className="text-[11px] leading-snug">
                    Salin domain di bawah lalu tambahkan di Firebase Console ({FIREBASE_PROJECT_ID}) → Authentication → Settings → <strong>Authorized domains</strong>.
                  </p>
                  <div className="flex items-center justify-between gap-2 bg-white border border-amber-200 rounded-xl px-2.5 py-2">
                    <code className="text-[11px] font-bold text-slate-900 break-all">
                      {domainAuthInfo.currentHostname || (typeof window !== "undefined" ? window.location.hostname : "")}
                    </code>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopyCurrentDomain(
                          domainAuthInfo.currentHostname ||
                            (typeof window !== "undefined" ? window.location.hostname : "")
                        )
                      }
                      className="shrink-0 px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-[11px] font-bold cursor-pointer"
                    >
                      {domainCopied ? "Tersalin" : "Salin"}
                    </button>
                  </div>
                  <a
                    href={FIREBASE_AUTH_SETTINGS_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-2.5 px-3 bg-[#112461] hover:bg-[#193382] text-white text-xs font-bold rounded-xl transition shadow-sm flex items-center justify-center gap-2"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Buka Authorized Domains Firebase</span>
                  </a>
                </div>
              </div>
            ) : authError === "APP_CHECK_REQUIRED" ? (
              <div className="space-y-4 text-slate-600 text-xs leading-relaxed">
                <p>
                  Proyek Firebase (<code>{FIREBASE_PROJECT_ID}</code>) menolak permintaan masuk karena <strong>Firebase App Check</strong> diwajibkan pada layanan Authentication.
                </p>
                <div className="bg-amber-50 border border-amber-200 p-3.5 rounded-2xl text-amber-950 space-y-2.5">
                  <p className="text-[11px] leading-snug">
                    Buka Firebase Console → <strong>App Check → APIs</strong> → pilih <strong>Authentication</strong> → klik <strong>Unenforce</strong> agar semua pengguna dapat masuk langsung.
                  </p>
                  <a
                    href={FIREBASE_APPCHECK_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-2.5 px-3 bg-[#112461] hover:bg-[#193382] text-white text-xs font-bold rounded-xl transition shadow-sm flex items-center justify-center gap-2"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Buka Pengaturan App Check Firebase</span>
                  </a>
                </div>
              </div>
            ) : (
              <div className="space-y-4 text-slate-600 text-xs leading-relaxed">
                <p>
                  {authError === "IFRAME_BLOCKED"
                    ? "Browser Anda memblokir Google Sign-In pop-up karena aplikasi berjalan di dalam jendela pratinjau (iframe). Buka di tab baru agar Anda bisa langsung memilih email Google dengan lancar."
                    : authError === "NETWORK_AUTH_ERROR"
                    ? "Koneksi ke layanan login Google gagal (auth/network-request-failed). Periksa koneksi internet Anda atau matikan sementara pemblokir iklan/firewall."
                    : authError === "INTERNAL_AUTH_ERROR"
                    ? "Layanan autentikasi Google gagal dimuat di browser ini (auth/internal-error). Matikan sementara pemblokir skrip/iklan atau buka aplikasi di tab baru lalu coba masuk kembali."
                    : authError}
                </p>

                <div className="bg-blue-50/80 border border-blue-100 p-3.5 rounded-2xl text-slate-700 space-y-2.5">
                  <p className="font-bold text-blue-800 flex items-center gap-1.5">
                    <span className="inline-block w-1.5 h-1.5 rounded-full bg-blue-600"></span>
                    Solusi Utama (Direkomendasikan):
                  </p>
                  <p className="text-[11px] text-slate-600 pl-3 leading-snug">
                    Buka aplikasi SISPERMBG di tab browser terpisah agar pemilihan akun email Google terbuka otomatis.
                  </p>
                  <a
                    href={buildNewTabGoogleAuthUrl()}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-2.5 px-3 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl transition shadow-sm flex items-center justify-center gap-2"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Buka di Tab Baru &amp; Pilih Email Google</span>
                  </a>
                  {!isEmbeddedInIframe() && (
                    <button
                      type="button"
                      onClick={() => void signInWithGoogleRedirect()}
                      className="w-full py-2 px-3 bg-white hover:bg-slate-50 text-[#112461] border border-blue-200 text-xs font-bold rounded-xl transition cursor-pointer"
                    >
                      Masuk via Redirect
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="mt-5 pt-3 border-t border-slate-100 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => {
                  if (authError === "UNAUTHORIZED_DOMAIN") {
                    handleRecheckDomainClick();
                  } else if (authError === "APP_CHECK_REQUIRED") {
                    handleRecheckAppCheckClick();
                  } else {
                    setAuthError(null);
                    handleGoogleSignInClick();
                  }
                }}
                className="py-2 px-4 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition cursor-pointer"
              >
                {authError === "UNAUTHORIZED_DOMAIN" || authError === "APP_CHECK_REQUIRED"
                  ? "Cek Ulang & Masuk"
                  : "Coba Masuk Google Lagi"}
              </button>
              <button
                type="button"
                onClick={() => setAuthError(null)}
                className="py-2 px-4 bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-bold rounded-xl transition cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL PENYESUAIAN & PEMOTONGAN LOGO / FOTO PROFIL */}
      {isCropModalOpen && cropImageSrc && (
        <div className="fixed inset-0 bg-slate-900/80 backdrop-blur-sm flex items-center justify-center z-[9999] p-4 font-sans select-none animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl max-w-md w-full shadow-2xl border border-slate-100 overflow-hidden flex flex-col animate-in zoom-in-95 duration-200">
            {/* Header */}
            <div className="px-6 py-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Camera className="w-5 h-5 text-emerald-600" />
                <div>
                  <h3 className="font-extrabold text-slate-800 text-sm">Sesuaikan Logo Header Aplikasi (Khusus Admin)</h3>
                  <p className="text-[10px] text-slate-400">Hanya mengubah logo aplikasi di header &amp; layar login (tidak mengubah KOP surat)</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsCropModalOpen(false)}
                className="p-1.5 hover:bg-slate-200/60 rounded-full text-slate-400 hover:text-slate-600 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Content */}
            <div className="p-6 flex flex-col items-center gap-6">
              {/* Circular Viewport for Cropping */}
              <div
                className="relative w-[240px] h-[240px] rounded-full border-2 border-dashed border-emerald-500 overflow-hidden bg-slate-950 flex items-center justify-center cursor-move shadow-inner"
                onMouseDown={handleCropMouseDown}
                onMouseMove={handleCropMouseMove}
                onMouseUp={handleCropMouseUp}
                onMouseLeave={handleCropMouseLeave}
                onTouchStart={handleCropTouchStart}
                onTouchMove={handleCropTouchMove}
                onTouchEnd={handleCropTouchEnd}
                title="Seret gambar untuk memposisikan"
              >
                <img
                  src={cropImageSrc}
                  alt="Crop preview"
                  className="max-w-none absolute select-none pointer-events-none"
                  style={{
                    width: cropImageRatio > 1 ? `${240 * cropImageRatio}px` : "240px",
                    height: cropImageRatio > 1 ? "240px" : `${240 / cropImageRatio}px`,
                    transform: `translate(${cropOffsetX}px, ${cropOffsetY}px) scale(${cropZoom})`,
                    transformOrigin: "center center",
                  }}
                />
                
                {/* Visual grid guide lines for professional look */}
                <div className="absolute inset-0 pointer-events-none border border-white/10 rounded-full flex items-center justify-center">
                  <div className="w-1/3 h-full border-l border-r border-white/5"></div>
                  <div className="h-1/3 w-full border-t border-b border-white/5 absolute"></div>
                </div>

                {/* Dark circular overlay for non-selected region */}
                <div className="absolute inset-0 pointer-events-none rounded-full shadow-[0_0_0_9999px_rgba(15,23,42,0.45)]"></div>
              </div>

              {/* Instructions */}
              <div className="text-center space-y-1">
                <p className="text-xs font-bold text-slate-700">Gunakan Mouse / Sentuhan untuk Menggeser</p>
                <p className="text-[10px] text-slate-400">Seret gambar tepat ke posisi tengah lingkaran crop.</p>
              </div>

              {/* Interactive Sliders */}
              <div className="w-full space-y-4 pt-2 border-t border-slate-100">
                {/* Zoom control */}
                <div className="space-y-1">
                  <div className="flex justify-between items-center text-xs">
                    <span className="font-bold text-slate-600">Perbesaran (Zoom):</span>
                    <span className="font-mono bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded text-[10px] font-bold">
                      {cropZoom.toFixed(2)}x
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setCropZoom(prev => Math.max(1, prev - 0.1))}
                      className="text-xs font-bold w-6 h-6 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-600 transition cursor-pointer"
                    >
                      -
                    </button>
                    <input
                      type="range"
                      min="1"
                      max="3"
                      step="0.01"
                      value={cropZoom}
                      onChange={(e) => setCropZoom(parseFloat(e.target.value))}
                      className="flex-grow h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-emerald-600"
                    />
                    <button
                      type="button"
                      onClick={() => setCropZoom(prev => Math.min(3, prev + 0.1))}
                      className="text-xs font-bold w-6 h-6 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-600 transition cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                </div>

                {/* Fine-tune X-axis alignment */}
                <div className="space-y-1">
                  <div className="flex justify-between items-center text-xs">
                    <span className="font-bold text-slate-600">Geser Horizontal (X):</span>
                    <span className="font-mono bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded text-[10px] font-bold">
                      {cropOffsetX > 0 ? `+${cropOffsetX}` : cropOffsetX}px
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setCropOffsetX(prev => prev - 5)}
                      className="text-xs font-bold w-6 h-6 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-600 transition cursor-pointer"
                    >
                      ←
                    </button>
                    <input
                      type="range"
                      min="-200"
                      max="200"
                      value={cropOffsetX}
                      onChange={(e) => setCropOffsetX(parseInt(e.target.value))}
                      className="flex-grow h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-slate-600"
                    />
                    <button
                      type="button"
                      onClick={() => setCropOffsetX(prev => prev + 5)}
                      className="text-xs font-bold w-6 h-6 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-600 transition cursor-pointer"
                    >
                      →
                    </button>
                  </div>
                </div>

                {/* Fine-tune Y-axis alignment */}
                <div className="space-y-1">
                  <div className="flex justify-between items-center text-xs">
                    <span className="font-bold text-slate-600">Geser Vertikal (Y):</span>
                    <span className="font-mono bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded text-[10px] font-bold">
                      {cropOffsetY > 0 ? `+${cropOffsetY}` : cropOffsetY}px
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setCropOffsetY(prev => prev - 5)}
                      className="text-xs font-bold w-6 h-6 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-600 transition cursor-pointer"
                    >
                      ↑
                    </button>
                    <input
                      type="range"
                      min="-200"
                      max="200"
                      value={cropOffsetY}
                      onChange={(e) => setCropOffsetY(parseInt(e.target.value))}
                      className="flex-grow h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-slate-600"
                    />
                    <button
                      type="button"
                      onClick={() => setCropOffsetY(prev => prev + 5)}
                      className="text-xs font-bold w-6 h-6 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-600 transition cursor-pointer"
                    >
                      ↓
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="px-6 py-4 border-t border-slate-100 bg-slate-50 flex justify-end gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setIsCropModalOpen(false)}
                className="px-4 py-2 bg-white hover:bg-slate-100 text-slate-600 text-xs font-bold rounded-xl border border-slate-200 transition cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleSaveCroppedLogo}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black rounded-xl shadow-md transition cursor-pointer flex items-center gap-1.5"
              >
                <Camera className="w-4 h-4" />
                <span>Simpan & Terapkan</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL PANDUAN SIMPAN AMAN & PEMULIHAN DATA HARIAN */}
      {showSaveGuideModal && (
        <div className="fixed inset-0 bg-slate-900/75 backdrop-blur-xs flex items-center justify-center z-[9998] p-4 font-sans">
          <div className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]">
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-5 h-5 text-emerald-700" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">
                    Status Penyimpanan &amp; Cara Mencegah Data Hilang
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Pemantauan real-time per panel dan langkah aman sebelum keluar aplikasi
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowSaveGuideModal(false)}
                className="p-1.5 hover:bg-slate-200/70 rounded-lg text-slate-500 hover:text-slate-700 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5 text-xs text-slate-700">
              {(() => {
                const counts = summarizeWorkspacePopulatedCounts({
                  harianPM,
                  harianPmByDate,
                  foodCost: foodCostDays,
                  foodCostByDate,
                  menu: masterMenu,
                  ikssData,
                  sopData,
                  notaData,
                });
                const lastCloudIso = cloudCommitState?.lastSavedAtIso
                  ? new Date(cloudCommitState.lastSavedAtIso).toLocaleTimeString("id-ID", {
                      hour: "2-digit",
                      minute: "2-digit",
                      second: "2-digit",
                    })
                  : "Belum ada transaksi baru";
                const lastServerStr = serverBackupUpdatedAtMs
                  ? new Date(serverBackupUpdatedAtMs).toLocaleTimeString("id-ID", {
                      hour: "2-digit",
                      minute: "2-digit",
                    })
                  : "Siaga";
                return (
                  <>
                    {/* Live Verification Strip */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/70">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                          Status Cloud
                        </div>
                        <div
                          className={`mt-1 font-bold text-xs tabular-nums ${
                            cloudCommitState?.authExpired
                              ? "text-rose-700"
                              : pendingDirtyKeyList.length > 0
                              ? "text-amber-700"
                              : "text-emerald-700"
                          }`}
                        >
                          {cloudCommitState?.authExpired
                            ? "Sesi Berakhir"
                            : pendingDirtyKeyList.length > 0
                            ? `${pendingDirtyKeyList.length} Antrean Tertunda`
                            : "Tersinkron Penuh"}
                        </div>
                        <div className="mt-0.5 text-[10px] text-slate-500 tabular-nums">
                          {lastCloudIso}
                        </div>
                      </div>

                      <div className="p-3 rounded-xl border border-teal-200 bg-teal-50/70">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-teal-700">
                          Penyimpanan Cloud
                        </div>
                        <div className="mt-1 font-bold text-xs text-teal-950 tabular-nums">
                          Neon Console (PostgreSQL)
                        </div>
                        <div className="mt-0.5 text-[10px] text-teal-700 tabular-nums">
                          Sinkron Otomatis · {lastServerStr}
                        </div>
                      </div>

                      <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/70">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                          PM &amp; Food Cost
                        </div>
                        <div className="mt-1 font-bold text-xs text-slate-900 tabular-nums">
                          {counts.penerimaDays} hr PM · {counts.foodCostDays} hr FC
                        </div>
                        <div className="mt-0.5 text-[10px] text-slate-500 tabular-nums">
                          {counts.menuDays} hari menu terisi
                        </div>
                      </div>

                      <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/70">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                          SOP, IKSS &amp; Nota
                        </div>
                        <div className="mt-1 font-bold text-xs text-slate-900 tabular-nums">
                          {counts.sopDays} hr SOP · {counts.notaSheets} Nota
                        </div>
                        <div className="mt-0.5 text-[10px] text-slate-500 tabular-nums">
                          {counts.ikssItems} entri Nilai Gizi/Foto
                        </div>
                      </div>
                    </div>

                    {(cloudCommitState?.status === "backup_saved" || cloudCommitState?.quotaExceeded) && (
                      <div className="p-3.5 rounded-xl border border-teal-200 bg-teal-50 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="space-y-0.5">
                          <div className="font-bold text-teal-950">
                            Mode Database Cadangan Otomatis Aktif (Penyimpanan Utama Limit)
                          </div>
                          <p className="text-[11px] text-teal-800">
                            Data input harian Anda tetap aman dan otomatis disinkronkan ke{" "}
                            <strong>
                              Neon Console (PostgreSQL)
                            </strong>
                            .
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={isManualSyncing}
                          onClick={() => void handleRetryPrimarySync()}
                          className="px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Coba Sinkronkan ke Utama
                        </button>
                      </div>
                    )}

                    {cloudCommitState?.authExpired && (
                      <div className="p-3.5 rounded-xl border border-rose-200 bg-rose-50 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="space-y-0.5">
                          <div className="font-bold text-rose-900">
                            Sesi Login Google Berakhir — Draf Masih Tersimpan Aman di Perangkat
                          </div>
                          <p className="text-[11px] text-rose-800">
                            Jangan tutup incognito atau hapus cache. Login ulang Google agar draf yang tersisa otomatis terkirim ke akun Anda.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setShowSaveGuideModal(false);
                            handleGoogleSignInClick();
                          }}
                          className="px-3 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Login Ulang Google
                        </button>
                      </div>
                    )}

                    {/* Actionable Guide: Cara Mengatasi Masalah Data Hilang */}
                    <div className="space-y-2.5">
                      <h4 className="font-bold text-slate-900 text-xs uppercase tracking-wider">
                        Cara Mengatasi &amp; Mencegah Input Harian Hilang
                      </h4>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div className="p-3 rounded-xl border border-slate-200 bg-white space-y-1">
                          <div className="font-bold text-slate-900">
                            1. Sebelum Menutup Tab atau Browser
                          </div>
                          <p className="text-[11px] text-slate-600 leading-relaxed">
                            Pastikan lencana di bagian atas bertuliskan{" "}
                            <strong className="text-emerald-700">Tersimpan Permanen</strong> atau{" "}
                            <strong className="text-teal-700">Tersimpan DB Cadangan</strong>. Jika masih bertuliskan{" "}
                            <strong className="text-amber-700">Menyimpan / Tertunda</strong>, klik{" "}
                            <strong>Simpan Sekarang</strong> sebelum menutup tab.
                          </p>
                        </div>

                        <div className="p-3 rounded-xl border border-slate-200 bg-white space-y-1">
                          <div className="font-bold text-slate-900">
                            2. Saat Pindah Perangkat (HP ↔ Laptop)
                          </div>
                          <p className="text-[11px] text-slate-600 leading-relaxed">
                            Pastikan login dengan email Google yang sama. Klik <strong>Simpan</strong> di perangkat lama sebelum berpindah, lalu buka kembali atau klik <strong>Gabungkan Cadangan</strong> di perangkat baru agar semua tanggal tergabung utuh.
                          </p>
                        </div>

                        <div className="p-3 rounded-xl border border-slate-200 bg-white space-y-1">
                          <div className="font-bold text-slate-900">
                            3. Saat Internet Lambat atau Terputus
                          </div>
                          <p className="text-[11px] text-slate-600 leading-relaxed">
                            Ketikan Anda tetap tersimpan seketika ke memori lokal perangkat dan otomatis dikirim ulang saat internet stabil. Jangan membersihkan data browser/cache sebelum status kembali hijau.
                          </p>
                        </div>

                        <div className="p-3 rounded-xl border border-slate-200 bg-white space-y-1">
                          <div className="font-bold text-slate-900">
                            4. Jika Penyimpanan Utama Limit Kuota
                          </div>
                          <p className="text-[11px] text-slate-600 leading-relaxed">
                            Aplikasi otomatis menyimpan setiap perubahan langsung ke database Neon Console dari masing-masing panel. Admin dapat mengelola akun &amp; koneksi Neon melalui Panel Admin.
                          </p>
                        </div>
                      </div>
                    </div>
                  </>
                );
              })()}
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isManualSyncing || isDemoUser}
                  onClick={() => void handleRecoverAndSyncBackup()}
                  className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isManualSyncing ? "animate-spin" : ""}`} />
                  <span>
                    {isManualSyncing ? "Memulihkan & Menyimpan..." : "Gabungkan Cadangan & Simpan"}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={isManualSyncing || isDemoUser}
                  onClick={() => void handleRetryPrimarySync()}
                  className="px-3 py-2 rounded-xl bg-white hover:bg-teal-50 border border-teal-300 text-teal-800 text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap disabled:opacity-60"
                >
                  <Database className="w-3.5 h-3.5 shrink-0" />
                  <span>Coba Sinkronkan ke Utama</span>
                </button>
                {isAdminUser && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowSaveGuideModal(false);
                      setOpenBackupSetupInAdmin(true);
                      setActiveTab("admin");
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                    className="px-3 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                  >
                    <Database className="w-3.5 h-3.5 shrink-0" />
                    <span>Kelola Neon &amp; Akun</span>
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setShowSaveGuideModal(false)}
                className="px-4 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-bold transition cursor-pointer whitespace-nowrap"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
