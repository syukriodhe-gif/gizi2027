/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  CekGiziInput,
  DEFAULT_SIGNATURE_CONFIG,
  DEFAULT_UNIFIED_KOP_CONFIG,
  FoodCostCategoryEntry,
  FoodCostDay,
  HariPM,
  IkssDataState,
  MasterMenu,
  PanelLockKey,
  SandboxMenuCollection,
  SavedDocArchive,
  SekolahPM,
  SopDataState,
  SPPGProfile,
  StandarResep,
  TigaBPM,
  TKPIItem,
  UnifiedKopConfig,
} from "../types";

export const WORKSPACE_SCHEMA_VERSION = 3;
export const LOCAL_VAULT_KEY_PREFIX = "sisper_vault_v1_";
export const HANDBOOK_COVER_KEY_PREFIX = "sisper_handbook_cover_v2_";

export const USER_CLOUD_STATE_KEYS = [
  "profile",
  "sekolah",
  "tigab",
  "harianPM",
  "harianPmByDate",
  "menu",
  "foodCost",
  "foodCostByDate",
  "foodCostExtras",
  "notaData",
  "tkpi",
  "kopLine1",
  "kopLine2",
  "kopLine3",
  "kopLine4",
  "kopLeftLogo",
  "kopRightLogo",
  "leftLogoCrop",
  "rightLogoCrop",
  "paperSize",
  "cekGiziItems",
  "savedPeriods",
  "docArchives",
  "pmSettings",
  "kopConfig",
  "bumbuPct",
  "ikssData",
  "sopData",
  "handbookCover",
] as const;

export type UserCloudStateKey = (typeof USER_CLOUD_STATE_KEYS)[number];

export interface FoodCostExtrasState {
  appliedConfig?: any;
  customTables?: any[];
  customKriteriaLabels?: Record<string, string>;
  besarAkgMode?: string;
  kecilAkgMode?: string;
  besarNutrientModes?: Record<string, string>;
  kecilNutrientModes?: Record<string, string>;
  customBesar?: Record<string, number>;
  customKecil?: Record<string, number>;
  besarAkgType?: string;
  kecilAkgType?: string;
  autoAkgCache?: Record<string, { energi: number; protein: number; lemak: number; kh: number }>;
  planningMode?: "with_bumbu_10" | "all_ingredients";
  headerPotong?: string;
  headerEkor?: string;
  headerBuah?: string;
  headerButir?: string;
  sandboxMenuCollections?: SandboxMenuCollection[];
  standarResepList?: StandarResep[];
  updatedAtMs?: number;
}

export interface NotaDataState {
  sheets?: any[];
  activeSheetId?: string;
  autoModeFix?: boolean;
  previewWidth?: "standard" | "full";
  savedItemsByKey?: Record<string, any[]>;
  updatedAtMs?: number;
}

export interface LogoCropState {
  top: number;
  bottom: number;
  left: number;
  right: number;
  scale?: number;
  offsetX?: number;
  offsetY?: number;
}

export interface UserWorkspaceSnapshot {
  schemaVersion: number;
  uid?: string;
  email?: string;
  updatedAtMs: number;
  dirtyAtMs?: number;
  dirtyKeys?: string[];
  updatedAtIso?: string;
  profile?: SPPGProfile;
  sekolah?: SekolahPM[];
  tigab?: TigaBPM[];
  harianPM?: HariPM[];
  harianPmByDate?: Record<string, HariPM>;
  menu?: MasterMenu;
  foodCost?: FoodCostDay[];
  foodCostByDate?: Record<string, FoodCostDay[]>;
  foodCostExtras?: FoodCostExtrasState;
  notaData?: NotaDataState;
  tkpi?: TKPIItem[];
  kopLine1?: string;
  kopLine2?: string;
  kopLine3?: string;
  kopLine4?: string;
  kopLeftLogo?: string;
  kopRightLogo?: string;
  leftLogoCrop?: LogoCropState;
  rightLogoCrop?: LogoCropState;
  paperSize?: "A4" | "F4";
  cekGiziItems?: CekGiziInput[];
  savedPeriods?: any[];
  docArchives?: SavedDocArchive[];
  pmSettings?: any;
  kopConfig?: UnifiedKopConfig;
  bumbuPct?: number;
  ikssData?: IkssDataState;
  sopData?: SopDataState;
  handbookCover?: any;
}

export interface SingleUserBackupEnvelope {
  format: "sispermbg_user_backup_v1";
  schemaVersion: number;
  exportedAt: string;
  exportedBy?: string;
  user: {
    uid: string;
    email: string;
    namaLengkap?: string;
    namaSPPG?: string;
    profesi?: string;
    peran?: string;
    statusPersetujuan?: string;
  };
  workspace: UserWorkspaceSnapshot;
}

export interface AllUsersBackupEntry {
  uid: string;
  email: string;
  namaLengkap?: string;
  namaSPPG?: string;
  profesi?: string;
  peran?: string;
  statusPersetujuan?: string;
  userMeta: Record<string, any>;
  workspace: UserWorkspaceSnapshot;
  stateKeysFound: string[];
}

export interface AllUsersBackupEnvelope {
  format: "sispermbg_all_users_backup_v1";
  schemaVersion: number;
  exportedAt: string;
  exportedBy: string;
  totalUsers: number;
  usersWithData: number;
  users: AllUsersBackupEntry[];
}

const REDUNDANT_LEGACY_STORAGE_KEYS = [
  "sisper_global_admin_tkpi",
  "sisper_custom_logo",
  "sisper_master_menu",
] as const;

const REBUILDABLE_HEAVY_CACHE_KEYS = [
  "sisper_doc_archives",
  "sisper_saved_periods",
  "sisper_harian_pm_by_date",
  "sisper_food_cost_by_date",
  "sisper_ikss_data",
  "sisper_sop_data",
] as const;

const isProtectedDirtyStorageKey = (key: string): boolean =>
  key.startsWith("sisper_dirty_journal_v1_") || key.startsWith("sisper_dirty_slice_v1_");

export const safeRemoveStorage = (key: string): void => {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(key);
    }
  } catch {}
};

export const pruneHeavyLocalStorageCaches = (options?: {
  stage?: 1 | 2 | 3;
  protectedKey?: string;
  activeUid?: string | null;
}): void => {
  if (typeof localStorage === "undefined") return;
  const stage = options?.stage ?? 2;
  const protectedKey = options?.protectedKey || "";
  let resolvedUid = (options?.activeUid || "").trim();
  if (!resolvedUid) {
    try {
      resolvedUid =
        (localStorage.getItem("sisper_loaded_uid") || "").trim() ||
        (localStorage.getItem("custom_logged_in_uid") || "").trim();
    } catch {}
  }
  const activeVaultKey =
    resolvedUid && resolvedUid !== "__guest" ? `${LOCAL_VAULT_KEY_PREFIX}${resolvedUid}` : "";

  // Stage 1: Remove redundant duplicate keys, stale guest/demo scoped keys, and shrink bloated static TKPI cache
  try {
    REDUNDANT_LEGACY_STORAGE_KEYS.forEach((k) => {
      if (k !== protectedKey) safeRemoveStorage(k);
    });
    const allKeys = Object.keys(localStorage);
    allKeys.forEach((k) => {
      if (k === protectedKey || isProtectedDirtyStorageKey(k) || (activeVaultKey && k === activeVaultKey)) return;
      if (k.endsWith("__guest") || (resolvedUid !== "demo_user_5min" && k.endsWith("__demo_user_5min"))) {
        safeRemoveStorage(k);
      }
    });
    if (protectedKey !== "sisper_tkpi_list") {
      const rawTkpi = localStorage.getItem("sisper_tkpi_list");
      if (rawTkpi && rawTkpi.length > 100_000) {
        try {
          const parsed = JSON.parse(rawTkpi);
          if (Array.isArray(parsed) && parsed.length >= 200) {
            const customOnly = parsed.filter((item) => item && item.isCustom === true);
            localStorage.setItem("sisper_tkpi_list", JSON.stringify(customOnly));
          } else {
            safeRemoveStorage("sisper_tkpi_list");
          }
        } catch {
          safeRemoveStorage("sisper_tkpi_list");
        }
      }
    }
  } catch {}

  if (stage < 2) return;

  // Stage 2: Remove other-UID vault mirrors and duplicate non-scoped heavy caches (active vault stays protected!)
  try {
    Object.keys(localStorage).forEach((k) => {
      if (k === protectedKey || isProtectedDirtyStorageKey(k)) return;
      if (k.startsWith(LOCAL_VAULT_KEY_PREFIX) && (!activeVaultKey || k !== activeVaultKey)) {
        safeRemoveStorage(k);
      }
    });
    REBUILDABLE_HEAVY_CACHE_KEYS.forEach((k) => {
      if (k !== protectedKey) safeRemoveStorage(k);
    });
  } catch {}

  if (stage < 3) return;

  // Stage 3: Remove remaining rebuildable non-scoped raw caches ONLY; NEVER delete active UID vault or dirty slices!
  try {
    const stage3Disposable = [
      "sisper_menu",
      "sisper_food_cost",
      "sisper_harian_pm",
      "sisper_cek_gizi_items",
      "kop_left_logo",
      "kop_right_logo",
    ];
    stage3Disposable.forEach((k) => {
      if (k !== protectedKey) safeRemoveStorage(k);
    });
    if (!protectedKey.startsWith(LOCAL_VAULT_KEY_PREFIX)) {
      Object.keys(localStorage).forEach((k) => {
        if (
          k !== protectedKey &&
          !isProtectedDirtyStorageKey(k) &&
          (!activeVaultKey || k !== activeVaultKey) &&
          k.startsWith(LOCAL_VAULT_KEY_PREFIX)
        ) {
          safeRemoveStorage(k);
        }
      });
    }
  } catch {}
};

let lastLocalStorageFullDispatchMs = 0;

export const safeWriteStorage = (key: string, value: string): boolean => {
  if (typeof localStorage === "undefined") return false;
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    for (const stage of [1, 2, 3] as const) {
      pruneHeavyLocalStorageCaches({ stage, protectedKey: key });
      try {
        localStorage.setItem(key, value);
        return true;
      } catch {
        // Continue escalating pruning stage
      }
    }
    console.warn(`[GiziSync] Penyimpanan lokal penuh saat menulis "${key}".`);
    if (typeof window !== "undefined") {
      const now = Date.now();
      if (now - lastLocalStorageFullDispatchMs > 15_000) {
        lastLocalStorageFullDispatchMs = now;
        try {
          window.dispatchEvent(
            new CustomEvent("sisper:local-storage-full", {
              detail: { key, timestamp: now },
            })
          );
        } catch {}
      }
    }
    return false;
  }
};

export const cleanupLegacyLocalStorageBloat = (
  activeUid?: string | null,
  compactTkpiDelta?: (items: any[]) => any[]
): void => {
  if (typeof localStorage === "undefined") return;
  try {
    pruneHeavyLocalStorageCaches({ stage: 1, activeUid });
    const rawTkpi = localStorage.getItem("sisper_tkpi_list");
    if (rawTkpi && rawTkpi.length > 100_000) {
      try {
        const parsed = JSON.parse(rawTkpi);
        if (Array.isArray(parsed)) {
          const delta = compactTkpiDelta
            ? compactTkpiDelta(parsed)
            : parsed.filter((item) => item && item.isCustom === true);
          safeWriteStorage("sisper_tkpi_list", JSON.stringify(delta));
        }
      } catch {
        safeRemoveStorage("sisper_tkpi_list");
      }
    }
    let totalChars = 0;
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k) {
        totalChars += k.length + (localStorage.getItem(k)?.length || 0);
      }
    }
    if (totalChars > 3_500_000) {
      pruneHeavyLocalStorageCaches({ stage: 2, activeUid });
    }
  } catch {}
};

export const getHandbookCoverStorageKey = (email?: string | null): string => {
  const cleanEmail = (email || "default").trim().toLowerCase().replace(/[^a-z0-9._-]/g, "_");
  return `${HANDBOOK_COVER_KEY_PREFIX}${cleanEmail}`;
};

export const readHandbookCoverLocal = (email?: string | null): any | null => {
  try {
    const raw = localStorage.getItem(getHandbookCoverStorageKey(email));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
};

export const writeHandbookCoverLocal = (email: string | null | undefined, cover: any): void => {
  if (!cover || typeof cover !== "object") return;
  try {
    safeWriteStorage(getHandbookCoverStorageKey(email), JSON.stringify(cover));
  } catch {
    // Ignore storage quota issues
  }
};

export const getActiveWorkspaceUid = (explicitUid?: string | null): string => {
  const cleanExplicit = typeof explicitUid === "string" ? explicitUid.trim() : "";
  if (cleanExplicit && cleanExplicit !== "local" && cleanExplicit !== "__guest") {
    return cleanExplicit;
  }
  try {
    const loadedUid = (localStorage.getItem("sisper_loaded_uid") || "").trim();
    if (loadedUid && loadedUid !== "__guest") return loadedUid;
    const customUid = (localStorage.getItem("custom_logged_in_uid") || "").trim();
    if (customUid === "demo_user_5min") return "demo_user_5min";
  } catch {}
  return "__guest";
};

export const getScopedStorageKey = (baseKey: string, explicitUid?: string | null): string => {
  return `${baseKey}__${getActiveWorkspaceUid(explicitUid)}`;
};

export const readScopedWorkspaceStorage = (
  baseKey: string,
  explicitUid?: string | null
): string | null => {
  try {
    if (typeof localStorage === "undefined") return null;
    const uid = getActiveWorkspaceUid(explicitUid);
    if (!uid || uid === "__guest") return null;

    const scopedKey = `${baseKey}__${uid}`;
    const scopedVal = localStorage.getItem(scopedKey);
    if (scopedVal !== null) return scopedVal;

    // One-time safe migration only for the already-authenticated & hydrated active tenant UID
    if (uid !== "demo_user_5min" && localStorage.getItem("sisper_loaded_uid") === uid) {
      const legacyVal = localStorage.getItem(baseKey);
      if (legacyVal !== null) {
        try {
          localStorage.setItem(scopedKey, legacyVal);
        } catch {}
        return legacyVal;
      }
    }
    return null;
  } catch {
    return null;
  }
};

export const writeScopedWorkspaceStorage = (
  baseKey: string,
  value: string,
  explicitUid?: string | null
): void => {
  try {
    if (typeof localStorage === "undefined") return;
    const uid = getActiveWorkspaceUid(explicitUid);
    if (!uid || uid === "__guest") return;
    if (uid !== "demo_user_5min" && localStorage.getItem("sisper_loaded_uid") !== uid) return;
    safeWriteStorage(`${baseKey}__${uid}`, value);
  } catch {
    // Ignore storage quota errors
  }
};

export const removeScopedWorkspaceStorage = (
  baseKey: string,
  explicitUid?: string | null
): void => {
  try {
    if (typeof localStorage === "undefined") return;
    const uid = getActiveWorkspaceUid(explicitUid);
    if (!uid || uid === "__guest") return;
    localStorage.removeItem(`${baseKey}__${uid}`);
    if (localStorage.getItem("sisper_loaded_uid") === uid) {
      localStorage.removeItem(baseKey);
    }
  } catch {}
};

const safeParseJson = <T = any>(raw: string | null): T | undefined => {
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return undefined;
  }
};

export const readScopedFoodCostExtras = (explicitUid?: string | null): FoodCostExtrasState => {
  const uid = getActiveWorkspaceUid(explicitUid);
  if (!uid || uid === "__guest") return {};
  const result: FoodCostExtrasState = {};
  const applied = safeParseJson(readScopedWorkspaceStorage("sppg_fc_applied_config_v2", uid));
  if (applied) result.appliedConfig = applied;
  const customTables = safeParseJson(readScopedWorkspaceStorage("sppg_custom_fc_tables_v1", uid));
  if (Array.isArray(customTables)) result.customTables = customTables;
  const labels = safeParseJson(readScopedWorkspaceStorage("sppg_custom_kriteria_labels", uid));
  if (labels && typeof labels === "object") result.customKriteriaLabels = labels;
  const besarAkgMode = readScopedWorkspaceStorage("sppg_besar_akg_mode", uid);
  if (besarAkgMode) result.besarAkgMode = besarAkgMode;
  const kecilAkgMode = readScopedWorkspaceStorage("sppg_kecil_akg_mode", uid);
  if (kecilAkgMode) result.kecilAkgMode = kecilAkgMode;
  const besarNutrientModes = safeParseJson(readScopedWorkspaceStorage("sppg_besar_nutrient_modes", uid));
  if (besarNutrientModes && typeof besarNutrientModes === "object") result.besarNutrientModes = besarNutrientModes;
  const kecilNutrientModes = safeParseJson(readScopedWorkspaceStorage("sppg_kecil_nutrient_modes", uid));
  if (kecilNutrientModes && typeof kecilNutrientModes === "object") result.kecilNutrientModes = kecilNutrientModes;
  const customBesar = safeParseJson(readScopedWorkspaceStorage("sppg_custom_besar", uid));
  if (customBesar && typeof customBesar === "object") result.customBesar = customBesar;
  const customKecil = safeParseJson(readScopedWorkspaceStorage("sppg_custom_kecil", uid));
  if (customKecil && typeof customKecil === "object") result.customKecil = customKecil;
  const besarAkgType = readScopedWorkspaceStorage("sppg_besar_akg_type", uid);
  if (besarAkgType) result.besarAkgType = besarAkgType;
  const kecilAkgType = readScopedWorkspaceStorage("sppg_kecil_akg_type", uid);
  if (kecilAkgType) result.kecilAkgType = kecilAkgType;
  const autoAkgCache = safeParseJson(readScopedWorkspaceStorage("sppg_auto_akg_cache", uid));
  if (autoAkgCache && typeof autoAkgCache === "object") result.autoAkgCache = autoAkgCache;
  const planningMode = readScopedWorkspaceStorage("sisper_planning_mode", uid);
  if (planningMode === "with_bumbu_10" || planningMode === "all_ingredients") {
    result.planningMode = planningMode;
  }
  const hPotong = readScopedWorkspaceStorage("fc_header_potong", uid);
  if (hPotong) result.headerPotong = hPotong;
  const hEkor = readScopedWorkspaceStorage("fc_header_ekor", uid);
  if (hEkor) result.headerEkor = hEkor;
  const hBuah = readScopedWorkspaceStorage("fc_header_buah", uid);
  if (hBuah) result.headerBuah = hBuah;
  const hButir = readScopedWorkspaceStorage("fc_header_butir", uid);
  if (hButir) result.headerButir = hButir;
  return result;
};

export const mirrorFoodCostExtrasToScoped = (
  explicitUid: string | null | undefined,
  extras: FoodCostExtrasState | undefined
): void => {
  try {
    if (typeof localStorage === "undefined" || !extras || typeof extras !== "object") return;
    const uid = getActiveWorkspaceUid(explicitUid);
    if (!uid || uid === "__guest") return;
    const setKey = (baseKey: string, val: string) => {
      safeWriteStorage(`${baseKey}__${uid}`, val);
    };
    if (extras.appliedConfig !== undefined) setKey("sppg_fc_applied_config_v2", JSON.stringify(extras.appliedConfig));
    if (extras.customTables !== undefined) setKey("sppg_custom_fc_tables_v1", JSON.stringify(extras.customTables));
    if (extras.customKriteriaLabels !== undefined) setKey("sppg_custom_kriteria_labels", JSON.stringify(extras.customKriteriaLabels));
    if (extras.besarAkgMode !== undefined) setKey("sppg_besar_akg_mode", extras.besarAkgMode);
    if (extras.kecilAkgMode !== undefined) setKey("sppg_kecil_akg_mode", extras.kecilAkgMode);
    if (extras.besarNutrientModes !== undefined) setKey("sppg_besar_nutrient_modes", JSON.stringify(extras.besarNutrientModes));
    if (extras.kecilNutrientModes !== undefined) setKey("sppg_kecil_nutrient_modes", JSON.stringify(extras.kecilNutrientModes));
    if (extras.customBesar !== undefined) setKey("sppg_custom_besar", JSON.stringify(extras.customBesar));
    if (extras.customKecil !== undefined) setKey("sppg_custom_kecil", JSON.stringify(extras.customKecil));
    if (extras.besarAkgType !== undefined) setKey("sppg_besar_akg_type", extras.besarAkgType);
    if (extras.kecilAkgType !== undefined) setKey("sppg_kecil_akg_type", extras.kecilAkgType);
    if (extras.autoAkgCache !== undefined) setKey("sppg_auto_akg_cache", JSON.stringify(extras.autoAkgCache));
    if (extras.planningMode !== undefined) setKey("sisper_planning_mode", extras.planningMode);
    if (extras.headerPotong !== undefined) setKey("fc_header_potong", extras.headerPotong);
    if (extras.headerEkor !== undefined) setKey("fc_header_ekor", extras.headerEkor);
    if (extras.headerBuah !== undefined) setKey("fc_header_buah", extras.headerBuah);
    if (extras.headerButir !== undefined) setKey("fc_header_butir", extras.headerButir);
  } catch {}
};

export const readScopedNotaData = (explicitUid?: string | null): NotaDataState => {
  const uid = getActiveWorkspaceUid(explicitUid);
  if (!uid || uid === "__guest") return {};
  const result: NotaDataState = {};
  const sheets = safeParseJson(readScopedWorkspaceStorage("sisper_nota_sheets_meta_v2", uid));
  if (Array.isArray(sheets) && sheets.length > 0) result.sheets = sheets;
  const activeSheetId = readScopedWorkspaceStorage("sisper_nota_active_sheet_v2", uid);
  if (activeSheetId) result.activeSheetId = activeSheetId;
  const autoModeFixRaw = readScopedWorkspaceStorage("sisper_nota_auto_mode_fix", uid);
  if (autoModeFixRaw !== null) result.autoModeFix = autoModeFixRaw === "true";
  const previewWidth = readScopedWorkspaceStorage("nota_preview_width", uid);
  if (previewWidth === "standard" || previewWidth === "full") result.previewWidth = previewWidth;

  const savedItemsByKey: Record<string, any[]> = {};
  try {
    const suffix = `__${uid}`;
    for (let i = 0; i < localStorage.length; i++) {
      const fullKey = localStorage.key(i);
      if (!fullKey || !fullKey.endsWith(suffix)) continue;
      const baseKey = fullKey.slice(0, fullKey.length - suffix.length);
      if (baseKey.startsWith("sisper_nota_items_") || baseKey.startsWith("sisper_nota_sheet_")) {
        const parsed = safeParseJson(localStorage.getItem(fullKey));
        if (Array.isArray(parsed) && parsed.length > 0) {
          savedItemsByKey[baseKey] = parsed;
        }
      }
    }
  } catch {}
  if (Object.keys(savedItemsByKey).length > 0) {
    result.savedItemsByKey = savedItemsByKey;
  }
  return result;
};

export const mirrorNotaDataToScoped = (
  explicitUid: string | null | undefined,
  notaData: NotaDataState | undefined
): void => {
  try {
    if (typeof localStorage === "undefined" || !notaData || typeof notaData !== "object") return;
    const uid = getActiveWorkspaceUid(explicitUid);
    if (!uid || uid === "__guest") return;
    const setKey = (baseKey: string, val: string) => {
      safeWriteStorage(`${baseKey}__${uid}`, val);
    };
    if (Array.isArray(notaData.sheets) && notaData.sheets.length > 0) {
      setKey("sisper_nota_sheets_meta_v2", JSON.stringify(notaData.sheets));
    }
    if (notaData.activeSheetId) setKey("sisper_nota_active_sheet_v2", notaData.activeSheetId);
    if (notaData.autoModeFix !== undefined) setKey("sisper_nota_auto_mode_fix", String(notaData.autoModeFix));
    if (notaData.previewWidth) setKey("nota_preview_width", notaData.previewWidth);
    if (notaData.savedItemsByKey && typeof notaData.savedItemsByKey === "object") {
      Object.entries(notaData.savedItemsByKey).forEach(([baseKey, rows]) => {
        if (Array.isArray(rows)) {
          setKey(baseKey, JSON.stringify(rows));
        }
      });
    }
  } catch {}
};

/**
 * Strip heavy base64 signature/image fields from historical snapshot copies if needed
 * so savedPeriods stays well within Firestore's 950KB single-document limit while preserving
 * 100% of worksheet numbers, recipes, menus, IKSS, and SOP records.
 */
const stripHeavyImagesFromSnapshot = (snap: any): any => {
  if (!snap || typeof snap !== "object") return snap;
  const clone = { ...snap };
  if (clone.profile && typeof clone.profile === "object") {
    clone.profile = {
      ...clone.profile,
      ttdConfig: clone.profile.ttdConfig
        ? {
            ...clone.profile.ttdConfig,
            ttdImageKepala: clone.profile.ttdConfig.ttdImageKepala ? "[tersimpan]" : "",
            ttdImageAhliGizi: clone.profile.ttdConfig.ttdImageAhliGizi ? "[tersimpan]" : "",
            ttdImageAkuntan: clone.profile.ttdConfig.ttdImageAkuntan ? "[tersimpan]" : "",
            ttdImageYayasan: clone.profile.ttdConfig.ttdImageYayasan ? "[tersimpan]" : "",
            ttdImageChef: clone.profile.ttdConfig.ttdImageChef ? "[tersimpan]" : "",
            ttdImageAsistenLapangan: clone.profile.ttdConfig.ttdImageAsistenLapangan
              ? "[tersimpan]"
              : "",
          }
        : undefined,
    };
  }
  if (clone.ikssData && typeof clone.ikssData === "object" && clone.ikssData.photos) {
    clone.ikssData = {
      ...clone.ikssData,
      photos: {},
    };
  }
  delete clone.kopLeftLogo;
  delete clone.kopRightLogo;
  return clone;
};

export const compactSavedPeriodsForCloud = (
  periods: any[],
  maxBytes = 780_000
): any[] => {
  if (!Array.isArray(periods) || periods.length === 0) return [];
  const rawSerialized = JSON.stringify(periods);
  if (rawSerialized.length <= maxBytes) return periods;

  // Step 1: Strip duplicated base64 signatures/photos inside archive history snapshots
  let compacted = periods.map((p) => stripHeavyImagesFromSnapshot(p));
  if (JSON.stringify(compacted).length <= maxBytes) return compacted;

  // Step 2: Trim older auto-archives first, always preserving manual archives and the newest live auto-archive
  const manual = compacted.filter((p) => !p?.isAutoArchive);
  const auto = compacted.filter((p) => Boolean(p?.isAutoArchive));

  const keptAuto = auto.slice(0, 6);
  let candidate = [...keptAuto, ...manual];
  if (JSON.stringify(candidate).length <= maxBytes) return candidate;

  candidate = [...auto.slice(0, 3), ...manual.slice(0, 8)];
  while (candidate.length > 1 && JSON.stringify(candidate).length > maxBytes) {
    candidate.pop();
  }
  return candidate;
};

export const compactDocArchivesForCloud = (
  archives: SavedDocArchive[],
  maxBytes = 780_000
): SavedDocArchive[] => {
  if (!Array.isArray(archives) || archives.length === 0) return [];
  if (JSON.stringify(archives).length <= maxBytes) return archives;

  const manual = archives.filter((a) => !a?.isAutoArchive);
  const auto = archives.filter((a) => Boolean(a?.isAutoArchive));
  let candidate = [...auto.slice(0, 4), ...manual.slice(0, 12)];
  while (candidate.length > 1 && JSON.stringify(candidate).length > maxBytes) {
    candidate.pop();
  }
  return candidate;
};

export const readLocalUserVault = (uid?: string | null): UserWorkspaceSnapshot | null => {
  if (!uid) return null;
  try {
    const raw = localStorage.getItem(`${LOCAL_VAULT_KEY_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    return parsed as UserWorkspaceSnapshot;
  } catch {
    return null;
  }
};

export const writeLocalUserVault = (
  uid: string | null | undefined,
  snapshot: UserWorkspaceSnapshot
): void => {
  if (!uid || !snapshot || typeof snapshot !== "object") return;
  const key = `${LOCAL_VAULT_KEY_PREFIX}${uid}`;
  try {
    const compactTkpi = Array.isArray(snapshot.tkpi)
      ? snapshot.tkpi.filter((t) => t && t.isCustom === true)
      : snapshot.tkpi;
    const payload: UserWorkspaceSnapshot = {
      ...snapshot,
      ...(compactTkpi !== undefined ? { tkpi: compactTkpi } : {}),
      uid,
      schemaVersion: WORKSPACE_SCHEMA_VERSION,
      updatedAtMs: Number(snapshot.updatedAtMs) || Date.now(),
      updatedAtIso: snapshot.updatedAtIso || new Date().toISOString(),
    };
    const serialized = JSON.stringify(payload);
    if (serialized.length <= 1_800_000) {
      if (safeWriteStorage(key, serialized)) return;
    }
    // Compact savedPeriods / docArchives before saving to localStorage vault
    const lighter: UserWorkspaceSnapshot = {
      ...payload,
      savedPeriods: compactSavedPeriodsForCloud(payload.savedPeriods || [], 350_000),
      docArchives: compactDocArchivesForCloud(payload.docArchives || [], 250_000),
    };
    if (safeWriteStorage(key, JSON.stringify(lighter))) return;
    // Fallback retry with aggressively compacted archives if localStorage quota is tight
    const minimal: UserWorkspaceSnapshot = {
      ...payload,
      savedPeriods: compactSavedPeriodsForCloud(payload.savedPeriods || [], 120_000),
      docArchives: compactDocArchivesForCloud(payload.docArchives || [], 80_000),
    };
    safeWriteStorage(key, JSON.stringify(minimal));
  } catch {
    // Ignore unrecoverable browser storage limit
  }
};

/**
 * Update-safe Profile merger: ensures new fields added in app updates receive safe defaults
 * WITHOUT deleting any existing SPPG identity, dates, or TTD signatures filled by the user.
 */
export const TTD_IMAGE_KEYS = [
  "ttdImageKepala",
  "ttdImageAhliGizi",
  "ttdImageAkuntan",
  "ttdImageYayasan",
  "ttdImageChef",
  "ttdImageAsistenLapangan",
] as const;

export const isValidSignatureImageSrc = (val: unknown): val is string => {
  if (typeof val !== "string") return false;
  const s = val.trim();
  if (!s || s === "[tersimpan]" || s.startsWith("[")) return false;
  return s.startsWith("data:image/") || /^https?:\/\//i.test(s);
};

export const isValidMediaImageSrc = (val: unknown): val is string => {
  if (typeof val !== "string") return false;
  const s = val.trim();
  if (!s || s === "[tersimpan]" || s.startsWith("[")) return false;
  return s.startsWith("data:image/") || /^https?:\/\//i.test(s) || s.startsWith("/");
};

export const mergeProfileSafe = (
  baseDefault: SPPGProfile,
  incoming: Partial<SPPGProfile> | null | undefined
): SPPGProfile => {
  if (!incoming || typeof incoming !== "object") return baseDefault;
  const baseTtd: Partial<NonNullable<SPPGProfile["ttdConfig"]>> = baseDefault.ttdConfig || {};
  const incTtd: Partial<NonNullable<SPPGProfile["ttdConfig"]>> = incoming.ttdConfig || {};
  const mergedTtdImages: Record<string, string> = {};
  for (const key of TTD_IMAGE_KEYS) {
    const incVal = incTtd[key];
    const baseVal = baseTtd[key];
    if (isValidSignatureImageSrc(incVal)) {
      mergedTtdImages[key] = incVal;
    } else if (isValidSignatureImageSrc(baseVal)) {
      mergedTtdImages[key] = baseVal;
    } else {
      mergedTtdImages[key] = "";
    }
  }
  const mergedTtd = {
    ...DEFAULT_SIGNATURE_CONFIG,
    ...baseTtd,
    ...incTtd,
    ...mergedTtdImages,
    ttdSizes: {
      ...(DEFAULT_SIGNATURE_CONFIG.ttdSizes || {}),
      ...(baseTtd.ttdSizes || {}),
      ...(incTtd.ttdSizes || {}),
    },
    enabledDocs: {
      ...DEFAULT_SIGNATURE_CONFIG.enabledDocs,
      ...(baseTtd.enabledDocs || {}),
      ...(incTtd.enabledDocs || {}),
    },
  };
  const mergedLockedDatesByPanel: Partial<Record<PanelLockKey, string[]>> = {
    ...(baseDefault.lockedDatesByPanel || {}),
  };
  const allPanelKeys = new Set([
    ...Object.keys(baseDefault.lockedDatesByPanel || {}),
    ...Object.keys(incoming.lockedDatesByPanel || {}),
  ]);
  allPanelKeys.forEach((pk) => {
    const key = pk as PanelLockKey;
    const baseArr = Array.isArray(baseDefault.lockedDatesByPanel?.[key]) ? baseDefault.lockedDatesByPanel![key]! : [];
    const incArr = Array.isArray(incoming.lockedDatesByPanel?.[key]) ? incoming.lockedDatesByPanel![key]! : [];
    mergedLockedDatesByPanel[key] = Array.from(new Set([...baseArr, ...incArr]));
  });
  return {
    ...baseDefault,
    ...incoming,
    periodeDates:
      Array.isArray(incoming.periodeDates) && incoming.periodeDates.length > 0
        ? incoming.periodeDates
        : Array.isArray(baseDefault.periodeDates)
        ? baseDefault.periodeDates
        : [],
    ttdConfig: mergedTtd,
    panelLocks: {
      ...(baseDefault.panelLocks || {}),
      ...(incoming.panelLocks || {}),
    },
    panelLockedAt: {
      ...(baseDefault.panelLockedAt || {}),
      ...(incoming.panelLockedAt || {}),
    },
    lockedDatesByPanel: mergedLockedDatesByPanel,
  };
};

export const mergeKopConfigSafe = (incoming: any): UnifiedKopConfig => {
  if (!incoming || typeof incoming !== "object") return DEFAULT_UNIFIED_KOP_CONFIG;
  return {
    ...DEFAULT_UNIFIED_KOP_CONFIG,
    ...incoming,
    linkedDocs: {
      ...DEFAULT_UNIFIED_KOP_CONFIG.linkedDocs,
      ...(incoming.linkedDocs || {}),
    },
  };
};

const isMenuDayPopulated = (rawDay: any): boolean => {
  if (!rawDay || typeof rawDay !== "object") return false;
  return Boolean(
    (typeof rawDay.namaMenu === "string" && rawDay.namaMenu.trim()) ||
      (typeof rawDay.karbohidrat === "string" && rawDay.karbohidrat.trim()) ||
      (typeof rawDay.laukHewani === "string" && rawDay.laukHewani.trim()) ||
      (typeof rawDay.laukNabati === "string" && rawDay.laukNabati.trim()) ||
      (typeof rawDay.sayur === "string" && rawDay.sayur.trim()) ||
      (typeof rawDay.buah === "string" && rawDay.buah.trim()) ||
      (typeof rawDay.susu === "string" && rawDay.susu.trim()) ||
      (typeof rawDay.buahSusu === "string" && rawDay.buahSusu.trim()) ||
      (typeof rawDay.snack === "string" && rawDay.snack.trim()) ||
      (Array.isArray(rawDay.bahanList) && rawDay.bahanList.length > 0)
  );
};

const isFoodCostDayPopulated = (d: FoodCostDay | undefined | null): boolean => {
  if (!d || typeof d !== "object") return false;
  return Boolean(
    (d.porsiBesarBahan?.length || 0) > 0 ||
      (d.porsiKecilBahan?.length || 0) > 0 ||
      (d.categoryEntries || []).some(
        (ce) =>
          (ce.bahanList?.length || 0) > 0 ||
          Boolean(ce.customMenuName?.trim()) ||
          Boolean(ce.kriteriaPm?.trim()) ||
          ce.customPmCount !== undefined ||
          Boolean(ce.customAkgValues && Object.keys(ce.customAkgValues).length > 0)
      ) ||
      Boolean(d.namaMenu?.trim()) ||
      d.customPmBesarCount !== undefined ||
      d.customPmKecilCount !== undefined ||
      d.bumbuPct !== undefined ||
      (d.bufferPct !== undefined && d.bufferPct !== 2.5)
  );
};

export const hasMeaningfulWorkspaceData = (snap: Partial<UserWorkspaceSnapshot> | null | undefined): boolean => {
  if (!snap || typeof snap !== "object") return false;
  const p = snap.profile;
  if (
    p &&
    (Boolean(p.namaLembaga?.trim()) ||
      Boolean(p.idSPPG?.trim()) ||
      Boolean(p.namaKepala?.trim()) ||
      Boolean(p.namaAhliGizi?.trim()) ||
      Boolean(p.namaChef?.trim()) ||
      Boolean(p.namaAsistenLapangan?.trim()) ||
      Boolean(p.alamat?.trim()) ||
      (Array.isArray(p.periodeDates) && p.periodeDates.length > 0))
  ) {
    return true;
  }
  if (
    Array.isArray(snap.harianPM) &&
    snap.harianPM.some(
      (h) =>
        (h.sasaran || []).some((s) => (Number(s.porsiKecil) || 0) > 0 || (Number(s.porsiBesar) || 0) > 0) ||
        (h.uraian || []).length > 0
    )
  ) {
    return true;
  }
  if (
    snap.menu?.plans?.some(
      (pl) =>
        (pl.days || []).some((d) => isMenuDayPopulated(d)) ||
        Object.values(pl?.daysByDate || {}).some((rawDay) => isMenuDayPopulated(rawDay))
    )
  ) {
    return true;
  }
  if (snap.harianPmByDate && Object.keys(snap.harianPmByDate).length > 0) {
    return true;
  }
  if (snap.foodCostByDate && Object.keys(snap.foodCostByDate).length > 0) {
    return true;
  }
  if (Array.isArray(snap.foodCost) && snap.foodCost.some((d) => isFoodCostDayPopulated(d))) {
    return true;
  }
  if (Array.isArray(snap.cekGiziItems) && snap.cekGiziItems.length > 0) return true;
  if (Array.isArray(snap.savedPeriods) && snap.savedPeriods.length > 0) return true;
  if (Array.isArray(snap.docArchives) && snap.docArchives.length > 0) return true;
  if (
    snap.ikssData &&
    (Object.keys(snap.ikssData.dayOverrides || {}).length > 0 ||
      Object.keys(snap.ikssData.dailyPosts || {}).length > 0 ||
      Object.keys(snap.ikssData.photos || {}).length > 0 ||
      (snap.ikssData.worksheetConfigs?.length || 0) > 0)
  ) {
    return true;
  }
  if (
    snap.sopData &&
    (Object.keys(snap.sopData.organoleptikByDate || {}).length > 0 ||
      Object.keys(snap.sopData.pemorsianByDate || {}).length > 0 ||
      Object.keys(snap.sopData.sampelByDate || {}).length > 0 ||
      Object.keys(snap.sopData.penyimpananByDate || {}).length > 0 ||
      Object.keys(snap.sopData.suhuMasakByDate || {}).length > 0 ||
      Object.keys(snap.sopData.suhuOmprengByDate || {}).length > 0 ||
      Object.keys(snap.sopData.pendinginanByDate || {}).length > 0)
  ) {
    return true;
  }
  if (
    snap.foodCostExtras &&
    ((snap.foodCostExtras.customTables?.length || 0) > 0 ||
      Object.keys(snap.foodCostExtras.customKriteriaLabels || {}).length > 0 ||
      Object.keys(snap.foodCostExtras.autoAkgCache || {}).length > 0 ||
      (snap.foodCostExtras.sandboxMenuCollections?.length || 0) > 0 ||
      (snap.foodCostExtras.standarResepList?.length || 0) > 0 ||
      Object.keys(snap.foodCostExtras.appliedConfig?.categoryGroupsByGroupByDate || {}).length > 0)
  ) {
    return true;
  }
  if (
    snap.notaData &&
    (Object.keys(snap.notaData.savedItemsByKey || {}).length > 0 ||
      (snap.notaData.sheets?.length || 0) > 3)
  ) {
    return true;
  }
  if (snap.kopLeftLogo || snap.kopRightLogo) return true;
  return false;
};

/**
 * Non-destructive merge: preserves completed user entries in BOTH current and incoming states.
 * Never deletes finished rows, ingredients, menu items, IKSS overrides, SOP checks, or archives.
 */
export const nonDestructiveMergeWorkspaces = (
  current: UserWorkspaceSnapshot,
  incoming: Partial<UserWorkspaceSnapshot>,
  defaultProfile: SPPGProfile,
  options?: { authoritativeCurrent?: boolean }
): UserWorkspaceSnapshot => {
  const authoritativeCurrent = Boolean(options?.authoritativeCurrent);
  const curProfile = current.profile || defaultProfile;
  const incProfile = incoming.profile;
  let mergedProfile = mergeProfileSafe(curProfile, incProfile);
  if (curProfile && incProfile) {
    const mergedPanelLocks: Partial<Record<PanelLockKey, boolean>> = authoritativeCurrent
      ? { ...(curProfile.panelLocks || {}) }
      : {
          ...(incProfile.panelLocks || {}),
          ...(curProfile.panelLocks || {}),
        };
    if (!authoritativeCurrent) {
      (Object.keys(mergedPanelLocks) as PanelLockKey[]).forEach((k) => {
        mergedPanelLocks[k] = Boolean(curProfile.panelLocks?.[k] || incProfile.panelLocks?.[k]);
      });
    }

    const unionLockedDatesByPanel: Partial<Record<PanelLockKey, string[]>> = {};
    if (authoritativeCurrent) {
      Object.entries(curProfile.lockedDatesByPanel || {}).forEach(([pk, list]) => {
        if (Array.isArray(list)) {
          unionLockedDatesByPanel[pk as PanelLockKey] = Array.from(new Set(list));
        }
      });
    } else {
      const panelKeySet = new Set<string>([
        ...Object.keys(curProfile.lockedDatesByPanel || {}),
        ...Object.keys(incProfile.lockedDatesByPanel || {}),
      ]);
      panelKeySet.forEach((pk) => {
        const k = pk as PanelLockKey;
        const curList = Array.isArray(curProfile.lockedDatesByPanel?.[k]) ? curProfile.lockedDatesByPanel![k]! : [];
        const incList = Array.isArray(incProfile.lockedDatesByPanel?.[k]) ? incProfile.lockedDatesByPanel![k]! : [];
        unionLockedDatesByPanel[k] = Array.from(new Set([...curList, ...incList]));
      });
    }

    const mergedTtdImagesNonDestructive: Record<string, string> = {};
    for (const key of TTD_IMAGE_KEYS) {
      const curImg = curProfile.ttdConfig?.[key];
      const incImg = incProfile.ttdConfig?.[key];
      if (isValidSignatureImageSrc(curImg)) {
        mergedTtdImagesNonDestructive[key] = curImg;
      } else if (isValidSignatureImageSrc(incImg)) {
        mergedTtdImagesNonDestructive[key] = incImg;
      } else {
        mergedTtdImagesNonDestructive[key] = "";
      }
    }

    mergedProfile = {
      ...mergedProfile,
      isLocked: authoritativeCurrent
        ? Boolean(curProfile.isLocked)
        : Boolean(curProfile.isLocked || incProfile.isLocked),
      namaLembaga: curProfile.namaLembaga?.trim() || incProfile.namaLembaga || "",
      idSPPG: curProfile.idSPPG?.trim() || incProfile.idSPPG || "",
      alamat: curProfile.alamat?.trim() || incProfile.alamat || "",
      kabKota: curProfile.kabKota?.trim() || incProfile.kabKota || "",
      provinsi: curProfile.provinsi?.trim() || incProfile.provinsi || "",
      noHpSPPI: curProfile.noHpSPPI?.trim() || incProfile.noHpSPPI || "",
      namaKepala: curProfile.namaKepala?.trim() || incProfile.namaKepala || "",
      namaAhliGizi: curProfile.namaAhliGizi?.trim() || incProfile.namaAhliGizi || "",
      namaYayasan: curProfile.namaYayasan?.trim() || incProfile.namaYayasan || "",
      ketuaYayasan: curProfile.ketuaYayasan?.trim() || incProfile.ketuaYayasan || "",
      namaAkuntan: curProfile.namaAkuntan?.trim() || incProfile.namaAkuntan || "",
      namaChef: curProfile.namaChef?.trim() || incProfile.namaChef || "",
      namaAsistenLapangan:
        curProfile.namaAsistenLapangan?.trim() || incProfile.namaAsistenLapangan || "",
      ttdConfig: {
        ...DEFAULT_SIGNATURE_CONFIG,
        ...(incProfile.ttdConfig || {}),
        ...(curProfile.ttdConfig || {}),
        ...mergedTtdImagesNonDestructive,
        ttdSizes: {
          ...(DEFAULT_SIGNATURE_CONFIG.ttdSizes || {}),
          ...(incProfile.ttdConfig?.ttdSizes || {}),
          ...(curProfile.ttdConfig?.ttdSizes || {}),
        },
        enabledDocs: {
          ...DEFAULT_SIGNATURE_CONFIG.enabledDocs,
          ...(incProfile.ttdConfig?.enabledDocs || {}),
          ...(curProfile.ttdConfig?.enabledDocs || {}),
        },
      },
      periodeDates: (() => {
        const curIso = (curProfile.periodeDates || []).filter((d) =>
          /^\d{4}-\d{2}-\d{2}/.test((d || "").trim())
        );
        const incIso = (incProfile.periodeDates || []).filter((d) =>
          /^\d{4}-\d{2}-\d{2}/.test((d || "").trim())
        );
        if (authoritativeCurrent && curIso.length > 0) return curProfile.periodeDates;
        if (curIso.length > 0 && incIso.length === 0) return curProfile.periodeDates;
        if (incIso.length > 0 && curIso.length === 0) return incProfile.periodeDates;
        if (curIso.length >= incIso.length && curIso.length > 0) return curProfile.periodeDates;
        return incProfile.periodeDates || curProfile.periodeDates || [];
      })(),
      panelLocks: mergedPanelLocks,
      panelLockedAt: authoritativeCurrent
        ? { ...(curProfile.panelLockedAt || {}) }
        : {
            ...(incProfile.panelLockedAt || {}),
            ...(curProfile.panelLockedAt || {}),
          },
      lockedDatesByPanel: unionLockedDatesByPanel,
    };
  }

  const checkDayLockedInList = (
    keys: string[] | undefined,
    dates: string[] | undefined,
    hariKe: number
  ): boolean => {
    if (!keys || keys.length === 0) return false;
    const dStr = dates?.[Math.max(0, hariKe - 1)];
    if (dStr && keys.includes(dStr)) return true;
    return keys.includes(`day_${hariKe}`);
  };
  const activeDates = mergedProfile.periodeDates || [];

  // Merge harianPM by hariKe without erasing days with data (respecting locked dates)
  const curHarianMap = new Map<number, HariPM>((current.harianPM || []).map((h) => [h.hariKe, h]));
  const mergedHarianMap = new Map<number, HariPM>(curHarianMap);
  const lockedPmKeys = mergedProfile.lockedDatesByPanel?.penerima;
  (incoming.harianPM || []).forEach((incDay) => {
    const curDay = curHarianMap.get(incDay.hariKe);
    if (!curDay) {
      mergedHarianMap.set(incDay.hariKe, incDay);
      return;
    }
    const curFilled =
      (curDay.uraian?.length || 0) +
      (curDay.sasaran || []).filter((s) => (s.porsiBesar || 0) + (s.porsiKecil || 0) > 0).length;
    const incFilled =
      (incDay.uraian?.length || 0) +
      (incDay.sasaran || []).filter((s) => (s.porsiBesar || 0) + (s.porsiKecil || 0) > 0).length;
    if (checkDayLockedInList(lockedPmKeys, activeDates, incDay.hariKe)) {
      // Preserve existing populated locked day on current; only fill if current was empty
      if (curFilled === 0 && incFilled > 0) {
        mergedHarianMap.set(incDay.hariKe, incDay);
      }
      return;
    }
    if (curFilled === 0 && incFilled > 0) {
      mergedHarianMap.set(incDay.hariKe, incDay);
    } else if (curDay.uraian?.length === 0 && (incDay.uraian?.length || 0) > 0) {
      mergedHarianMap.set(incDay.hariKe, { ...curDay, uraian: incDay.uraian });
    }
  });
  const mergedHarianPM = Array.from(mergedHarianMap.values()).sort((a, b) => a.hariKe - b.hariKe);

  // Merge Master Menu plans non-destructively (protecting locked days)
  const curMenu = current.menu;
  const incMenu = incoming.menu;
  let mergedMenu = curMenu;
  if (!curMenu && incMenu) {
    mergedMenu = incMenu;
  } else if (curMenu && incMenu) {
    const curPlans = curMenu.plans || [];
    const incPlans = incMenu.plans || [];
    const planMap = new Map(curPlans.map((p) => [p.id, { ...p, days: [...(p.days || [])] }]));
    incPlans.forEach((ip) => {
      const existing = planMap.get(ip.id);
      if (!existing) {
        planMap.set(ip.id, ip);
        return;
      }
      const maxLen = Math.max(existing.days?.length || 0, ip.days?.length || 0);
      const nextDays = [];
      for (let i = 0; i < maxLen; i++) {
        const cd = existing.days?.[i];
        const iday = ip.days?.[i];
        const cdFilled = isMenuDayPopulated(cd);
        nextDays.push(cdFilled ? cd : iday || cd);
      }
      const mergedDatesMap = {
        ...(ip.sasaranIdsByDate || {}),
        ...(existing.sasaranIdsByDate || {}),
      };
      const mergedDaysByDate: Record<string, any> = {
        ...(ip.daysByDate || {}),
      };
      Object.entries(existing.daysByDate || {}).forEach(([dk, cd]) => {
        const iday = mergedDaysByDate[dk];
        if (!iday || isMenuDayPopulated(cd) || !isMenuDayPopulated(iday)) {
          mergedDaysByDate[dk] = cd;
        }
      });
      planMap.set(ip.id, {
        ...existing,
        days: nextDays as any,
        ...(Object.keys(mergedDatesMap).length > 0 ? { sasaranIdsByDate: mergedDatesMap } : {}),
        ...(Object.keys(mergedDaysByDate).length > 0 ? { daysByDate: mergedDaysByDate } : {}),
      });
    });
    mergedMenu = {
      ...incMenu,
      ...curMenu,
      plans: Array.from(planMap.values()),
    };
  }

  // Per-entry non-destructive merge helper for FoodCostDay.categoryEntries
  const mergeCategoryEntries = (
    curEntries: FoodCostCategoryEntry[] = [],
    incEntries: FoodCostCategoryEntry[] = []
  ): FoodCostCategoryEntry[] => {
    const entryKey = (e: FoodCostCategoryEntry) =>
      e.id ||
      (Array.isArray(e.sasaranIds) && e.sasaranIds.length === 1
        ? `cat_${e.sasaranIds[0]}`
        : `${e.porsi}_${e.title}`);

    const map = new Map<string, FoodCostCategoryEntry>();
    curEntries.forEach((ce) => {
      map.set(entryKey(ce), ce);
    });
    incEntries.forEach((ie) => {
      const k = entryKey(ie);
      let existing = map.get(k);
      if (!existing && Array.isArray(ie.sasaranIds) && ie.sasaranIds.length === 1) {
        existing = Array.from(map.values()).find(
          (m) => Array.isArray(m.sasaranIds) && m.sasaranIds.length === 1 && m.sasaranIds[0] === ie.sasaranIds[0]
        );
      }
      if (!existing) {
        map.set(k, ie);
        return;
      }
      const curCount = (existing.bahanList || []).length;
      const incCount = (ie.bahanList || []).length;
      const mergedEntry: FoodCostCategoryEntry = {
        ...ie,
        ...existing,
        bahanList: curCount >= incCount ? (existing.bahanList || ie.bahanList || []) : (ie.bahanList || []),
        customMenuName: existing.customMenuName?.trim() ? existing.customMenuName : ie.customMenuName,
        kriteriaPm: existing.kriteriaPm?.trim() ? existing.kriteriaPm : ie.kriteriaPm,
        customPmCount: existing.customPmCount !== undefined ? existing.customPmCount : ie.customPmCount,
        nutrientModes: { ...(ie.nutrientModes || {}), ...(existing.nutrientModes || {}) },
        customAkgValues: { ...(ie.customAkgValues || {}), ...(existing.customAkgValues || {}) },
      };
      map.set(entryKey(existing), mergedEntry);
    });
    return Array.from(map.values());
  };

  // Merge FoodCostDays by hariKe::jenisMenu keeping ALL category entries & finished ingredients
  const fcKey = (d: FoodCostDay) => `${d.hariKe}::${d.jenisMenu}`;
  const curFcMap = new Map<string, FoodCostDay>((current.foodCost || []).map((d) => [fcKey(d), d]));
  const mergedFcMap = new Map<string, FoodCostDay>(curFcMap);
  (incoming.foodCost || []).forEach((incDay) => {
    const key = fcKey(incDay);
    const curDay = curFcMap.get(key);
    if (!curDay) {
      mergedFcMap.set(key, incDay);
      return;
    }
    const mergedCategoryEntries = mergeCategoryEntries(
      curDay.categoryEntries || [],
      incDay.categoryEntries || []
    );

    mergedFcMap.set(key, {
      ...incDay,
      ...curDay,
      namaMenu: curDay.namaMenu?.trim() || incDay.namaMenu || "",
      porsiBesarBahan:
        (curDay.porsiBesarBahan?.length || 0) >= (incDay.porsiBesarBahan?.length || 0)
          ? curDay.porsiBesarBahan || []
          : incDay.porsiBesarBahan || [],
      porsiKecilBahan:
        (curDay.porsiKecilBahan?.length || 0) >= (incDay.porsiKecilBahan?.length || 0)
          ? curDay.porsiKecilBahan || []
          : incDay.porsiKecilBahan || [],
      ...(mergedCategoryEntries.length > 0 ? { categoryEntries: mergedCategoryEntries } : {}),
    });
  });
  const mergedFoodCost = Array.from(mergedFcMap.values());

  // Merge foodCostExtras non-destructively
  const mergeFoodCostExtras = (
    curEx?: FoodCostExtrasState,
    incEx?: FoodCostExtrasState
  ): FoodCostExtrasState | undefined => {
    if (!curEx && !incEx) return undefined;
    if (!curEx) return incEx;
    if (!incEx) return curEx;

    const mergedByDate: Record<string, any> = {
      ...(incEx.appliedConfig?.categoryGroupsByGroupByDate || {}),
    };
    Object.entries(curEx.appliedConfig?.categoryGroupsByGroupByDate || {}).forEach(([dk, mapVal]: [string, any]) => {
      mergedByDate[dk] = {
        ...(mergedByDate[dk] || {}),
        ...(mapVal || {}),
      };
    });

    const tableMap = new Map<string, any>();
    [...(curEx.customTables || []), ...(incEx.customTables || [])].forEach((t) => {
      if (!t || !t.id) return;
      const existing = tableMap.get(t.id);
      if (!existing || (t.bahanList?.length || 0) > (existing.bahanList?.length || 0)) {
        tableMap.set(t.id, t);
      }
    });

    const sandboxCollectionMap = new Map<string, SandboxMenuCollection>();
    [...(curEx.sandboxMenuCollections || []), ...(incEx.sandboxMenuCollections || [])].forEach((c) => {
      if (!c || !c.id) return;
      const existing = sandboxCollectionMap.get(c.id);
      if (!existing) {
        sandboxCollectionMap.set(c.id, c);
        return;
      }
      const existingTs = Date.parse(existing.updatedAtIso || existing.savedAtIso || "") || 0;
      const incomingTs = Date.parse(c.updatedAtIso || c.savedAtIso || "") || 0;
      if (incomingTs > existingTs) {
        sandboxCollectionMap.set(c.id, c);
      }
    });
    const mergedSandboxCollections = Array.from(sandboxCollectionMap.values()).sort(
      (a, b) =>
        (Date.parse(b.updatedAtIso || b.savedAtIso || "") || 0) -
        (Date.parse(a.updatedAtIso || a.savedAtIso || "") || 0)
    );

    const standarResepMap = new Map<string, StandarResep>();
    [...(curEx.standarResepList || []), ...(incEx.standarResepList || [])].forEach((r) => {
      if (!r || !r.id) return;
      const existing = standarResepMap.get(r.id);
      if (!existing) {
        standarResepMap.set(r.id, r);
        return;
      }
      const existingTs = Date.parse(existing.updatedAtIso || existing.savedAtIso || "") || 0;
      const incomingTs = Date.parse(r.updatedAtIso || r.savedAtIso || "") || 0;
      if (incomingTs > existingTs) {
        standarResepMap.set(r.id, r);
      }
    });
    const mergedStandarResepList = Array.from(standarResepMap.values()).sort(
      (a, b) =>
        (Date.parse(b.updatedAtIso || b.savedAtIso || "") || 0) -
        (Date.parse(a.updatedAtIso || a.savedAtIso || "") || 0)
    );

    return {
      ...incEx,
      ...curEx,
      appliedConfig: curEx.appliedConfig || incEx.appliedConfig
        ? {
            ...(incEx.appliedConfig || {}),
            ...(curEx.appliedConfig || {}),
            categoryGroupsByGroup: {
              ...(incEx.appliedConfig?.categoryGroupsByGroup || {}),
              ...(curEx.appliedConfig?.categoryGroupsByGroup || {}),
            },
            categoryGroupsByGroupByDate: mergedByDate,
          }
        : undefined,
      customTables: authoritativeCurrent && Array.isArray(curEx.customTables)
        ? curEx.customTables
        : Array.from(tableMap.values()),
      sandboxMenuCollections: authoritativeCurrent && Array.isArray(curEx.sandboxMenuCollections)
        ? curEx.sandboxMenuCollections
        : mergedSandboxCollections,
      standarResepList: authoritativeCurrent && Array.isArray(curEx.standarResepList)
        ? curEx.standarResepList
        : mergedStandarResepList,
      customKriteriaLabels: {
        ...(incEx.customKriteriaLabels || {}),
        ...(curEx.customKriteriaLabels || {}),
      },
      autoAkgCache: {
        ...(incEx.autoAkgCache || {}),
        ...(curEx.autoAkgCache || {}),
      },
      customBesar: {
        ...(incEx.customBesar || {}),
        ...(curEx.customBesar || {}),
      },
      customKecil: {
        ...(incEx.customKecil || {}),
        ...(curEx.customKecil || {}),
      },
      besarNutrientModes: {
        ...(incEx.besarNutrientModes || {}),
        ...(curEx.besarNutrientModes || {}),
      },
      kecilNutrientModes: {
        ...(incEx.kecilNutrientModes || {}),
        ...(curEx.kecilNutrientModes || {}),
      },
    };
  };

  // Merge notaData non-destructively (preserving all saved PO sheets and item lists)
  const mergeNotaData = (
    curNota?: NotaDataState,
    incNota?: NotaDataState
  ): NotaDataState | undefined => {
    if (!curNota && !incNota) return undefined;
    if (!curNota) return incNota;
    if (!incNota) return curNota;

    const sheetMap = new Map<string, any>();
    [...(curNota.sheets || []), ...(incNota.sheets || [])].forEach((s) => {
      if (s && s.id && !sheetMap.has(s.id)) sheetMap.set(s.id, s);
    });

    const countNamedRows = (arr: any[]) =>
      Array.isArray(arr) ? arr.filter((it) => it && String(it.nama || "").trim() !== "").length : 0;

    const mergedSavedItems: Record<string, any[]> = {
      ...(incNota.savedItemsByKey || {}),
    };
    Object.entries(curNota.savedItemsByKey || {}).forEach(([k, curArr]) => {
      const incArr = mergedSavedItems[k];
      if (authoritativeCurrent || !incArr || countNamedRows(curArr) >= countNamedRows(incArr)) {
        mergedSavedItems[k] = curArr;
      }
    });

    return {
      ...incNota,
      ...curNota,
      sheets:
        authoritativeCurrent && Array.isArray(curNota.sheets) && curNota.sheets.length >= 3
          ? curNota.sheets
          : Array.from(sheetMap.values()),
      savedItemsByKey: mergedSavedItems,
    };
  };

  // Union savedPeriods & docArchives by id (never delete finished archives)
  const periodMap = new Map<string, any>();
  [...(current.savedPeriods || []), ...(incoming.savedPeriods || [])].forEach((p) => {
    if (!p || typeof p !== "object") return;
    const pid = String(p.id || `${p.namaPeriode}_${p.createdAt}`);
    if (!periodMap.has(pid)) periodMap.set(pid, p);
  });

  const docMap = new Map<string, SavedDocArchive>();
  [...(current.docArchives || []), ...(incoming.docArchives || [])].forEach((d) => {
    if (!d || typeof d !== "object" || !d.id) return;
    if (!docMap.has(d.id)) docMap.set(d.id, d);
  });

  // Merge IKSS & SOP maps by date/key
  const mergedIkss: IkssDataState | undefined =
    current.ikssData || incoming.ikssData
      ? {
          ...(incoming.ikssData || { selectedFoodCostTypes: [], selectedSasaranIds: [], photos: {} }),
          ...(current.ikssData || {}),
          dayOverrides: {
            ...(incoming.ikssData?.dayOverrides || {}),
            ...(current.ikssData?.dayOverrides || {}),
          },
          dailyPosts: {
            ...(incoming.ikssData?.dailyPosts || {}),
            ...(current.ikssData?.dailyPosts || {}),
          },
          photos: {
            ...(incoming.ikssData?.photos || {}),
            ...(current.ikssData?.photos || {}),
          },
        }
      : undefined;

  const mergedSop: SopDataState | undefined =
    current.sopData || incoming.sopData
      ? {
          ...(incoming.sopData || {}),
          ...(current.sopData || {}),
          organoleptikByDate: {
            ...(incoming.sopData?.organoleptikByDate || {}),
            ...(current.sopData?.organoleptikByDate || {}),
          },
          pemorsianByDate: {
            ...(incoming.sopData?.pemorsianByDate || {}),
            ...(current.sopData?.pemorsianByDate || {}),
          },
          sampelByDate: {
            ...(incoming.sopData?.sampelByDate || {}),
            ...(current.sopData?.sampelByDate || {}),
          },
          penyimpananByDate: {
            ...(incoming.sopData?.penyimpananByDate || {}),
            ...(current.sopData?.penyimpananByDate || {}),
          },
          suhuMasakByDate: {
            ...(incoming.sopData?.suhuMasakByDate || {}),
            ...(current.sopData?.suhuMasakByDate || {}),
          },
          suhuOmprengByDate: {
            ...(incoming.sopData?.suhuOmprengByDate || {}),
            ...(current.sopData?.suhuOmprengByDate || {}),
          },
          pendinginanByDate: {
            ...(incoming.sopData?.pendinginanByDate || {}),
            ...(current.sopData?.pendinginanByDate || {}),
          },
        }
      : undefined;

  // Union custom TKPI rows by id
  const tkpiMap = new Map<string, TKPIItem>();
  [...(current.tkpi || []), ...(incoming.tkpi || [])].forEach((t) => {
    if (t && t.id && !tkpiMap.has(t.id)) tkpiMap.set(t.id, t);
  });

  const mergedHarianPmByDate: Record<string, HariPM> = {
    ...(incoming.harianPmByDate || {}),
  };
  if (current.harianPmByDate) {
    Object.keys(current.harianPmByDate).forEach((dateKey) => {
      const curDay = current.harianPmByDate?.[dateKey];
      if (!curDay) return;
      const incDay = mergedHarianPmByDate[dateKey];
      if (!incDay) {
        mergedHarianPmByDate[dateKey] = curDay;
        return;
      }
      const curScore =
        (curDay.uraian?.length || 0) +
        (curDay.sasaran || []).filter((s) => (s.porsiBesar || 0) + (s.porsiKecil || 0) > 0).length;
      const incScore =
        (incDay.uraian?.length || 0) +
        (incDay.sasaran || []).filter((s) => (s.porsiBesar || 0) + (s.porsiKecil || 0) > 0).length;
      if (curScore >= incScore) {
        mergedHarianPmByDate[dateKey] = curDay;
      }
    });
  }

  const mergedFoodCostByDate: Record<string, FoodCostDay[]> = {
    ...(incoming.foodCostByDate || {}),
  };
  if (current.foodCostByDate) {
    Object.keys(current.foodCostByDate).forEach((dateKey) => {
      const curArr = current.foodCostByDate?.[dateKey];
      if (!Array.isArray(curArr) || curArr.length === 0) return;
      const incArr = mergedFoodCostByDate[dateKey];
      if (!Array.isArray(incArr) || incArr.length === 0) {
        mergedFoodCostByDate[dateKey] = curArr;
        return;
      }
      const byType = new Map<string, FoodCostDay>(incArr.map((d) => [d.jenisMenu, d]));
      curArr.forEach((curD) => {
        const incD = byType.get(curD.jenisMenu);
        if (!incD) {
          byType.set(curD.jenisMenu, curD);
          return;
        }
        const mergedCats = mergeCategoryEntries(curD.categoryEntries || [], incD.categoryEntries || []);
        byType.set(curD.jenisMenu, {
          ...incD,
          ...curD,
          namaMenu: curD.namaMenu?.trim() || incD.namaMenu || "",
          porsiBesarBahan:
            (curD.porsiBesarBahan?.length || 0) >= (incD.porsiBesarBahan?.length || 0)
              ? curD.porsiBesarBahan || []
              : incD.porsiBesarBahan || [],
          porsiKecilBahan:
            (curD.porsiKecilBahan?.length || 0) >= (incD.porsiKecilBahan?.length || 0)
              ? curD.porsiKecilBahan || []
              : incD.porsiKecilBahan || [],
          ...(mergedCats.length > 0 ? { categoryEntries: mergedCats } : {}),
        });
      });
      mergedFoodCostByDate[dateKey] = Array.from(byType.values());
    });
  }

  return {
    ...incoming,
    ...current,
    schemaVersion: WORKSPACE_SCHEMA_VERSION,
    updatedAtMs: Math.max(current.updatedAtMs || 0, incoming.updatedAtMs || 0, Date.now()),
    updatedAtIso: new Date().toISOString(),
    profile: mergedProfile,
    sekolah:
      (current.sekolah?.length || 0) >= (incoming.sekolah?.length || 0)
        ? current.sekolah
        : incoming.sekolah,
    tigab:
      (current.tigab?.length || 0) >= (incoming.tigab?.length || 0)
        ? current.tigab
        : incoming.tigab,
    harianPM: mergedHarianPM,
    ...(Object.keys(mergedHarianPmByDate).length > 0 ? { harianPmByDate: mergedHarianPmByDate } : {}),
    menu: mergedMenu,
    foodCost: mergedFoodCost,
    ...(Object.keys(mergedFoodCostByDate).length > 0 ? { foodCostByDate: mergedFoodCostByDate } : {}),
    foodCostExtras: mergeFoodCostExtras(current.foodCostExtras, incoming.foodCostExtras),
    notaData: mergeNotaData(current.notaData, incoming.notaData),
    tkpi: Array.from(tkpiMap.values()),
    kopLine1: current.kopLine1?.trim() || incoming.kopLine1 || "BADAN GIZI NASIONAL",
    kopLine2: current.kopLine2?.trim() || incoming.kopLine2 || "SATUAN PELAYANAN PEMENUHAN GIZI",
    kopLine3: current.kopLine3?.trim() || incoming.kopLine3 || "",
    kopLine4: current.kopLine4?.trim() || incoming.kopLine4 || "",
    kopLeftLogo: isValidMediaImageSrc(current.kopLeftLogo)
      ? current.kopLeftLogo
      : isValidMediaImageSrc(incoming.kopLeftLogo)
      ? incoming.kopLeftLogo
      : "",
    kopRightLogo: isValidMediaImageSrc(current.kopRightLogo)
      ? current.kopRightLogo
      : isValidMediaImageSrc(incoming.kopRightLogo)
      ? incoming.kopRightLogo
      : "",
    leftLogoCrop: current.leftLogoCrop || incoming.leftLogoCrop,
    rightLogoCrop: current.rightLogoCrop || incoming.rightLogoCrop,
    paperSize: current.paperSize || incoming.paperSize || "A4",
    cekGiziItems:
      (current.cekGiziItems?.length || 0) >= (incoming.cekGiziItems?.length || 0)
        ? current.cekGiziItems
        : incoming.cekGiziItems,
    savedPeriods: Array.from(periodMap.values()),
    docArchives: Array.from(docMap.values()),
    pmSettings: current.pmSettings || incoming.pmSettings,
    kopConfig: current.kopConfig ? mergeKopConfigSafe(current.kopConfig) : incoming.kopConfig,
    bumbuPct: current.bumbuPct ?? incoming.bumbuPct ?? 10,
    ikssData: mergedIkss,
    sopData: mergedSop,
    handbookCover: (() => {
      const curC = current.handbookCover;
      const incC = incoming.handbookCover;
      if (!curC && !incC) return undefined;
      if (!curC) return incC;
      if (!incC) return curC;
      return {
        ...incC,
        ...curC,
        customBgUrl: isValidMediaImageSrc(curC.customBgUrl)
          ? curC.customBgUrl
          : isValidMediaImageSrc(incC.customBgUrl)
          ? incC.customBgUrl
          : "",
        customLeftLogoUrl: isValidMediaImageSrc(curC.customLeftLogoUrl)
          ? curC.customLeftLogoUrl
          : isValidMediaImageSrc(incC.customLeftLogoUrl)
          ? incC.customLeftLogoUrl
          : "",
        customLogoUrl: isValidMediaImageSrc(curC.customLogoUrl)
          ? curC.customLogoUrl
          : isValidMediaImageSrc(incC.customLogoUrl)
          ? incC.customLogoUrl
          : "",
        sections: {
          ...(incC.sections || {}),
          ...(curC.sections || {}),
        },
      };
    })(),
  };
};

export const decodeStateRecordMapToWorkspace = (
  stateDocs: Array<{ id?: string; stateKey?: string; data?: any; updatedAt?: any }>
): { workspace: UserWorkspaceSnapshot; stateKeysFound: string[] } => {
  const workspace: UserWorkspaceSnapshot = {
    schemaVersion: WORKSPACE_SCHEMA_VERSION,
    updatedAtMs: 0,
  };
  const foundKeys: string[] = [];
  const docMap = new Map<string, { data?: any; updatedAt?: any }>();

  for (const rawDoc of stateDocs) {
    const key = String(rawDoc?.stateKey || rawDoc?.id || "").trim();
    if (!key) continue;
    docMap.set(key, rawDoc);
  }

  for (const [key, rawDoc] of docMap.entries()) {
    if (key === "__sync_meta" || key.includes("__chunk_")) continue;

    let parsedVal: any = rawDoc.data;
    if (typeof rawDoc.data === "string") {
      try {
        parsedVal = JSON.parse(rawDoc.data);
      } catch {
        parsedVal = rawDoc.data;
      }
    }

    if (
      parsedVal &&
      typeof parsedVal === "object" &&
      parsedVal.__chunked === true &&
      Number.isFinite(Number(parsedVal.chunks))
    ) {
      const count = Math.max(0, Math.min(24, Math.floor(Number(parsedVal.chunks))));
      let joined = "";
      let complete = count > 0;
      for (let i = 0; i < count; i++) {
        const chunkDoc = docMap.get(`${key}__chunk_${i}`);
        if (!chunkDoc || typeof chunkDoc.data !== "string") {
          complete = false;
          break;
        }
        joined += chunkDoc.data;
      }
      if (!complete) continue;
      try {
        parsedVal = JSON.parse(joined);
      } catch {
        parsedVal = joined;
      }
    }

    foundKeys.push(key);
    (workspace as any)[key] = parsedVal;

    const ts = rawDoc.updatedAt
      ? typeof rawDoc.updatedAt?.seconds === "number"
        ? rawDoc.updatedAt.seconds * 1000
        : new Date(rawDoc.updatedAt).getTime()
      : 0;
    if (Number.isFinite(ts) && ts > workspace.updatedAtMs) {
      workspace.updatedAtMs = ts;
    }
  }

  return { workspace, stateKeysFound: foundKeys };
};

export const downloadJsonBackupFile = (data: unknown, filename: string): void => {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: "application/json;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
};

export type ParsedBackupResult =
  | {
      ok: true;
      kind: "all_users";
      envelope: AllUsersBackupEnvelope;
    }
  | {
      ok: true;
      kind: "single_user";
      envelope: SingleUserBackupEnvelope;
    }
  | {
      ok: false;
      error: string;
    };

export const parseBackupJsonFile = (rawText: string): ParsedBackupResult => {
  try {
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== "object") {
      return { ok: false, error: "Format berkas JSON tidak valid." };
    }
    if (parsed.format === "sispermbg_all_users_backup_v1" && Array.isArray(parsed.users)) {
      return {
        ok: true,
        kind: "all_users",
        envelope: parsed as AllUsersBackupEnvelope,
      };
    }
    if (parsed.format === "sispermbg_user_backup_v1" && parsed.workspace) {
      return {
        ok: true,
        kind: "single_user",
        envelope: parsed as SingleUserBackupEnvelope,
      };
    }
    // Support raw workspace JSON object as fallback
    if (parsed.profile || parsed.harianPM || parsed.foodCost || parsed.menu) {
      return {
        ok: true,
        kind: "single_user",
        envelope: {
          format: "sispermbg_user_backup_v1",
          schemaVersion: Number(parsed.schemaVersion) || 1,
          exportedAt: new Date().toISOString(),
          user: {
            uid: String(parsed.uid || "local"),
            email: String(parsed.email || ""),
          },
          workspace: parsed as UserWorkspaceSnapshot,
        },
      };
    }
    return {
      ok: false,
      error: "Berkas JSON bukan arsip backup SISPERMBG yang dikenali.",
    };
  } catch (err: any) {
    return {
      ok: false,
      error: `Gagal membaca file JSON: ${err?.message || "Sintaks JSON rusak."}`,
    };
  }
};

export interface WorkspacePanelCountsSummary {
  penerimaDays: number;
  foodCostDays: number;
  menuDays: number;
  ikssItems: number;
  sopDays: number;
  notaSheets: number;
}

export const summarizeWorkspacePopulatedCounts = (
  snap: Partial<UserWorkspaceSnapshot> | null | undefined
): WorkspacePanelCountsSummary => {
  if (!snap || typeof snap !== "object") {
    return {
      penerimaDays: 0,
      foodCostDays: 0,
      menuDays: 0,
      ikssItems: 0,
      sopDays: 0,
      notaSheets: 0,
    };
  }

  const pmDates = new Set<string>();
  Object.entries(snap.harianPmByDate || {}).forEach(([k, day]) => {
    if (!day) return;
    const filled =
      (day.uraian?.length || 0) > 0 ||
      (day.sasaran || []).some((s) => (Number(s.porsiKecil) || 0) + (Number(s.porsiBesar) || 0) > 0);
    if (filled) pmDates.add(k);
  });
  (snap.harianPM || []).forEach((day, idx) => {
    if (!day) return;
    const filled =
      (day.uraian?.length || 0) > 0 ||
      (day.sasaran || []).some((s) => (Number(s.porsiKecil) || 0) + (Number(s.porsiBesar) || 0) > 0);
    if (filled) pmDates.add(day.tanggal || `day_${day.hariKe || idx + 1}`);
  });

  const fcDates = new Set<string>();
  Object.entries(snap.foodCostByDate || {}).forEach(([k, arr]) => {
    if (Array.isArray(arr) && arr.some((d) => isFoodCostDayPopulated(d))) {
      fcDates.add(k);
    }
  });
  (snap.foodCost || []).forEach((d, idx) => {
    if (isFoodCostDayPopulated(d)) {
      fcDates.add(d.tanggal || `day_${d.hariKe || idx + 1}`);
    }
  });

  const menuKeys = new Set<string>();
  (snap.menu?.plans || []).forEach((pl) => {
    (pl.days || []).forEach((d, idx) => {
      if (isMenuDayPopulated(d)) {
        menuKeys.add(`${pl.id}_${idx}`);
      }
    });
    Object.entries(pl.daysByDate || {}).forEach(([dk, d]: [string, any]) => {
      if (isMenuDayPopulated(d)) {
        menuKeys.add(`${pl.id}_${dk}`);
      }
    });
  });

  const ikssItems =
    Object.keys(snap.ikssData?.dayOverrides || {}).length +
    Object.keys(snap.ikssData?.dailyPosts || {}).length +
    Object.keys(snap.ikssData?.photos || {}).length;

  const sopDateSet = new Set<string>([
    ...Object.keys(snap.sopData?.organoleptikByDate || {}),
    ...Object.keys(snap.sopData?.pemorsianByDate || {}),
    ...Object.keys(snap.sopData?.sampelByDate || {}),
    ...Object.keys(snap.sopData?.penyimpananByDate || {}),
    ...Object.keys(snap.sopData?.suhuMasakByDate || {}),
    ...Object.keys(snap.sopData?.suhuOmprengByDate || {}),
    ...Object.keys(snap.sopData?.pendinginanByDate || {}),
  ]);

  const notaCount = Object.values(snap.notaData?.savedItemsByKey || {}).filter(
    (rows) => Array.isArray(rows) && rows.some((r) => r && String(r.nama || "").trim() !== "")
  ).length;

  return {
    penerimaDays: pmDates.size,
    foodCostDays: fcDates.size,
    menuDays: menuKeys.size,
    ikssItems,
    sopDays: sopDateSet.size,
    notaSheets: notaCount,
  };
};

