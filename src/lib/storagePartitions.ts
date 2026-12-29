/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  FoodCostDay,
  HariPM,
  IkssDataState,
  MasterMenu,
  SavedDocArchive,
  SopDataState,
} from "../types";
import type {
  FoodCostExtrasState,
  NotaDataState,
  UserWorkspaceSnapshot,
} from "./workspaceBackup";

export type StoragePanelId =
  | "sppg"
  | "penerima"
  | "menu"
  | "foodcost"
  | "ikss"
  | "sop"
  | "nota"
  | "gizi"
  | "arsip";

export type StoragePartitionKind = "panel_base" | "panel_date" | "panel_item";

export interface StoragePartitionRecord {
  partitionId: string;
  panel: StoragePanelId;
  kind: StoragePartitionKind;
  dateKey?: string;
  subKey?: string;
  relativePath: string;
  data: any;
}

export interface PartitionFootprintSummary {
  totalPartitions: number;
  totalBytes: number;
  totalKb: number;
  maxPartitionBytes: number;
  maxPartitionKb: number;
  maxPartitionId: string;
  nearLimitCount: number;
  panelTotals: Array<{
    panel: StoragePanelId;
    label: string;
    partitionCount: number;
    datePartitionCount: number;
    bytes: number;
    kb: number;
    maxPartKb: number;
  }>;
  datePartitionTotals: Record<
    string,
    {
      dateKey: string;
      bytes: number;
      kb: number;
      panels: StoragePanelId[];
      partitionIds: string[];
    }
  >;
}

export const STORAGE_PANEL_LABELS: Record<StoragePanelId, string> = {
  sppg: "Profil SPPG & KOP Surat",
  penerima: "Penerima Manfaat",
  menu: "Master Menu & Siklus",
  foodcost: "Nilai Gizi & Food Cost",
  ikss: "Menu IKSS & Dokumentasi",
  sop: "Form SOP Harian",
  nota: "PO Bahan & Nota Logistik",
  gizi: "Sandbox Gizi & Sampul",
  arsip: "Arsip Dokumen & Periode",
};

const ISO_DATE_CAPTURE_REGEX = /(\d{4}-\d{2}-\d{2})/;
const DAY_INDEX_CAPTURE_REGEX = /(?:^|__)day_(\d+)(?:__|$)/;

const isIsoDate = (val: unknown): val is string =>
  typeof val === "string" && /^\d{4}-\d{2}-\d{2}$/.test(val.trim());

const fnv1aHex = (input: string): string => {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
};

export const sanitizePartitionId = (raw: string, maxLen = 104): string => {
  const cleaned = String(raw || "")
    .trim()
    .replace(/[^a-zA-Z0-9_\-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (!cleaned) return `part_${fnv1aHex(String(raw || "empty"))}`;
  if (cleaned.length <= maxLen) return cleaned;
  const hash = fnv1aHex(raw);
  return `${cleaned.slice(0, Math.max(16, maxLen - 9))}_${hash}`;
};

export const buildDatePanelPartitionId = (dateKey: string, panel: StoragePanelId): string =>
  sanitizePartitionId(`pdate_${dateKey}__${panel}`);

export const buildDatePanelRelativePath = (dateKey: string, panel: StoragePanelId): string =>
  `dates/${dateKey}/${panel}.json`;

export const extractIsoDateFromKeyOrValue = (
  key: string,
  val: any,
  plannedDates: string[]
): string | null => {
  if (val && typeof val === "object") {
    const candidateStr =
      (typeof val.dateStr === "string" && val.dateStr.trim()) ||
      (typeof val.tanggal === "string" && val.tanggal.trim()) ||
      "";
    if (isIsoDate(candidateStr)) return candidateStr;
  }
  const mIso = String(key || "").match(ISO_DATE_CAPTURE_REGEX);
  if (mIso && isIsoDate(mIso[1])) {
    return mIso[1];
  }
  const mDay = String(key || "").match(DAY_INDEX_CAPTURE_REGEX);
  if (mDay) {
    const dayNum = Number(mDay[1]);
    if (Number.isFinite(dayNum) && dayNum >= 1 && dayNum <= plannedDates.length) {
      const mapped = plannedDates[dayNum - 1];
      if (isIsoDate(mapped)) return mapped;
    }
  }
  return null;
};

const isHariPmDayNonEmpty = (day: HariPM | undefined | null): boolean => {
  if (!day || typeof day !== "object") return false;
  if (Array.isArray(day.uraian) && day.uraian.length > 0) return true;
  if (
    Array.isArray(day.sasaran) &&
    day.sasaran.some(
      (s) =>
        (Number(s?.porsiKecil) || 0) > 0 ||
        (Number(s?.porsiBesar) || 0) > 0 ||
        (Number(s?.alergiKecil) || 0) > 0 ||
        (Number(s?.alergiBesar) || 0) > 0
    )
  ) {
    return true;
  }
  return false;
};

const isMenuDayNonEmpty = (d: any): boolean => {
  if (!d || typeof d !== "object") return false;
  return Boolean(
    (typeof d.namaMenu === "string" && d.namaMenu.trim()) ||
      (typeof d.karbohidrat === "string" && d.karbohidrat.trim()) ||
      (typeof d.laukHewani === "string" && d.laukHewani.trim()) ||
      (typeof d.laukNabati === "string" && d.laukNabati.trim()) ||
      (typeof d.sayur === "string" && d.sayur.trim()) ||
      (typeof d.buah === "string" && d.buah.trim()) ||
      (typeof d.susu === "string" && d.susu.trim()) ||
      (typeof d.buahSusu === "string" && d.buahSusu.trim()) ||
      (typeof d.snack === "string" && d.snack.trim()) ||
      (Array.isArray(d.bahanList) && d.bahanList.length > 0)
  );
};

const isFoodCostDayNonEmpty = (fc: FoodCostDay | undefined | null): boolean => {
  if (!fc || typeof fc !== "object") return false;
  if (Array.isArray(fc.porsiBesarBahan) && fc.porsiBesarBahan.length > 0) return true;
  if (Array.isArray(fc.porsiKecilBahan) && fc.porsiKecilBahan.length > 0) return true;
  if (
    Array.isArray(fc.categoryEntries) &&
    fc.categoryEntries.some(
      (ce) =>
        (Array.isArray(ce?.bahanList) && ce.bahanList.length > 0) ||
        Boolean(ce?.customMenuName && ce.customMenuName.trim()) ||
        Boolean(ce?.kriteriaPm && ce.kriteriaPm.trim()) ||
        ce?.customPmCount !== undefined ||
        ce?.bufferPct !== undefined ||
        Boolean(ce?.akgMode && ce.akgMode.trim()) ||
        Boolean(ce?.akgType && ce.akgType.trim()) ||
        Boolean(ce?.customAkgValues && Object.keys(ce.customAkgValues).length > 0) ||
        Boolean(ce?.nutrientModes && Object.keys(ce.nutrientModes).length > 0)
    )
  ) {
    return true;
  }
  if (typeof fc.namaMenu === "string" && fc.namaMenu.trim()) return true;
  if (fc.isCustomNamaMenu) return true;
  if (fc.customPmBesarCount !== undefined || fc.customPmKecilCount !== undefined) return true;
  if (fc.bumbuPct !== undefined) return true;
  if (fc.bufferPct !== undefined && fc.bufferPct !== 2.5) return true;
  if (fc.activeMode === "kategori") return true;
  return false;
};

const SOP_BY_DATE_MAP_KEYS = [
  "organoleptikByDate",
  "pemorsianByDate",
  "sampelByDate",
  "penyimpananByDate",
  "suhuMasakByDate",
  "suhuOmprengByDate",
  "pendinginanByDate",
] as const;

type SopByDateMapKey = (typeof SOP_BY_DATE_MAP_KEYS)[number];

/**
 * Splits a full UserWorkspaceSnapshot into fine-grained partitions grouped by
 * feature panel AND by input date (YYYY-MM-DD).
 */
export const extractWorkspacePartitions = (
  workspace: Partial<UserWorkspaceSnapshot> | null | undefined
): StoragePartitionRecord[] => {
  const ws = workspace || {};
  const plannedDates = Array.isArray(ws.profile?.periodeDates)
    ? ws.profile!.periodeDates.map((d) => (typeof d === "string" ? d.trim() : ""))
    : [];

  const partitions: StoragePartitionRecord[] = [];
  const dateBuckets = new Map<string, Record<string, any>>();

  const ensureDateBucket = (dateKey: string, panel: StoragePanelId): Record<string, any> => {
    const key = `${dateKey}::${panel}`;
    let bucket = dateBuckets.get(key);
    if (!bucket) {
      bucket = { dateKey };
      dateBuckets.set(key, bucket);
    }
    return bucket;
  };

  // ---------------------------------------------------------------------------
  // 1. PANEL: SPPG (Profile + KOP config, separated from heavy base64 logos)
  // ---------------------------------------------------------------------------
  const hasSppgBase =
    ws.profile !== undefined ||
    ws.kopLine1 !== undefined ||
    ws.kopLine2 !== undefined ||
    ws.kopLine3 !== undefined ||
    ws.kopLine4 !== undefined ||
    ws.leftLogoCrop !== undefined ||
    ws.rightLogoCrop !== undefined ||
    ws.paperSize !== undefined ||
    ws.kopConfig !== undefined;

  if (hasSppgBase) {
    partitions.push({
      partitionId: "panel_sppg",
      panel: "sppg",
      kind: "panel_base",
      relativePath: "panels/sppg.json",
      data: {
        ...(ws.profile !== undefined ? { profile: ws.profile } : {}),
        ...(ws.kopLine1 !== undefined ? { kopLine1: ws.kopLine1 } : {}),
        ...(ws.kopLine2 !== undefined ? { kopLine2: ws.kopLine2 } : {}),
        ...(ws.kopLine3 !== undefined ? { kopLine3: ws.kopLine3 } : {}),
        ...(ws.kopLine4 !== undefined ? { kopLine4: ws.kopLine4 } : {}),
        ...(ws.leftLogoCrop !== undefined ? { leftLogoCrop: ws.leftLogoCrop } : {}),
        ...(ws.rightLogoCrop !== undefined ? { rightLogoCrop: ws.rightLogoCrop } : {}),
        ...(ws.paperSize !== undefined ? { paperSize: ws.paperSize } : {}),
        ...(ws.kopConfig !== undefined ? { kopConfig: ws.kopConfig } : {}),
      },
    });
  }

  if (ws.kopLeftLogo !== undefined || ws.kopRightLogo !== undefined) {
    partitions.push({
      partitionId: "panel_sppg_logos",
      panel: "sppg",
      kind: "panel_base",
      relativePath: "panels/sppg_logos.json",
      data: {
        kopLeftLogo: ws.kopLeftLogo || "",
        kopRightLogo: ws.kopRightLogo || "",
      },
    });
  }

  // ---------------------------------------------------------------------------
  // 2. PANEL: PENERIMA MANFAAT
  // ---------------------------------------------------------------------------
  const unmappedHarianPM: HariPM[] = [];
  if (ws.harianPmByDate && typeof ws.harianPmByDate === "object") {
    for (const [dk, dayVal] of Object.entries(ws.harianPmByDate)) {
      if (!dayVal) continue;
      if (isIsoDate(dk)) {
        const b = ensureDateBucket(dk, "penerima");
        b.poolDay = dayVal;
      } else {
        unmappedHarianPM.push(dayVal);
      }
    }
  }
  if (Array.isArray(ws.harianPM)) {
    ws.harianPM.forEach((day, idx) => {
      if (!day) return;
      const dayIdx = Math.max(0, (Number(day.hariKe) || idx + 1) - 1);
      const dk = isIsoDate(day.tanggal)
        ? day.tanggal.trim()
        : isIsoDate(plannedDates[dayIdx])
        ? plannedDates[dayIdx]
        : "";
      if (dk) {
        const b = ensureDateBucket(dk, "penerima");
        if (isHariPmDayNonEmpty(day) || b.poolDay) {
          b.activeDay = day;
        }
      } else if (isHariPmDayNonEmpty(day)) {
        unmappedHarianPM.push(day);
      }
    });
  }

  if (
    ws.sekolah !== undefined ||
    ws.tigab !== undefined ||
    ws.pmSettings !== undefined ||
    ws.harianPM !== undefined ||
    unmappedHarianPM.length > 0
  ) {
    partitions.push({
      partitionId: "panel_penerima_base",
      panel: "penerima",
      kind: "panel_base",
      relativePath: "panels/penerima_base.json",
      data: {
        ...(ws.sekolah !== undefined ? { sekolah: ws.sekolah } : {}),
        ...(ws.tigab !== undefined ? { tigab: ws.tigab } : {}),
        ...(ws.pmSettings !== undefined ? { pmSettings: ws.pmSettings } : {}),
        harianPmCount: Array.isArray(ws.harianPM) ? ws.harianPM.length : 0,
        ...(unmappedHarianPM.length > 0 ? { unmappedHarianPM } : {}),
      },
    });
  }

  // ---------------------------------------------------------------------------
  // 3. PANEL: MASTER MENU
  // ---------------------------------------------------------------------------
  if (ws.menu && typeof ws.menu === "object") {
    const plansMeta: any[] = [];
    for (const plan of ws.menu.plans || []) {
      if (!plan || !plan.id) continue;
      const unmappedDays: Array<{ idx: number; day: any }> = [];
      const unmappedDaysByDate: Record<string, any> = {};
      const unmappedSasaranIdsByDate: Record<string, string[]> = {};

      if (plan.daysByDate && typeof plan.daysByDate === "object") {
        for (const [dk, dayObj] of Object.entries(plan.daysByDate)) {
          if (isIsoDate(dk)) {
            const b = ensureDateBucket(dk, "menu");
            if (!b.byPlanId) b.byPlanId = {};
            if (!b.byPlanId[plan.id]) b.byPlanId[plan.id] = {};
            b.byPlanId[plan.id].dayByDate = dayObj;
          } else if (dayObj) {
            unmappedDaysByDate[dk] = dayObj;
          }
        }
      }

      if (plan.sasaranIdsByDate && typeof plan.sasaranIdsByDate === "object") {
        for (const [dk, sIds] of Object.entries(plan.sasaranIdsByDate)) {
          if (isIsoDate(dk)) {
            const b = ensureDateBucket(dk, "menu");
            if (!b.byPlanId) b.byPlanId = {};
            if (!b.byPlanId[plan.id]) b.byPlanId[plan.id] = {};
            b.byPlanId[plan.id].sasaranIds = sIds;
          } else if (Array.isArray(sIds)) {
            unmappedSasaranIdsByDate[dk] = sIds;
          }
        }
      }

      if (Array.isArray(plan.days)) {
        plan.days.forEach((d: any, idx: number) => {
          if (!d) return;
          const dk = isIsoDate(d?.tanggal)
            ? d.tanggal.trim()
            : isIsoDate(plannedDates[idx])
            ? plannedDates[idx]
            : "";
          if (dk) {
            if (isMenuDayNonEmpty(d) || plan.daysByDate?.[dk]) {
              const b = ensureDateBucket(dk, "menu");
              if (!b.byPlanId) b.byPlanId = {};
              if (!b.byPlanId[plan.id]) b.byPlanId[plan.id] = {};
              b.byPlanId[plan.id].dayAtIndex = { idx, day: d };
            }
          } else if (isMenuDayNonEmpty(d)) {
            unmappedDays.push({ idx, day: d });
          }
        });
      }

      const {
        days: _days,
        daysByDate: _daysByDate,
        sasaranIdsByDate: _sasaranIdsByDate,
        ...restPlan
      } = plan as any;
      plansMeta.push({
        ...restPlan,
        daysCount: Array.isArray(plan.days) ? plan.days.length : 0,
        ...(unmappedDays.length > 0 ? { unmappedDays } : {}),
        ...(Object.keys(unmappedDaysByDate).length > 0 ? { unmappedDaysByDate } : {}),
        ...(Object.keys(unmappedSasaranIdsByDate).length > 0 ? { unmappedSasaranIdsByDate } : {}),
      });
    }

    const { plans: _allPlans, ...restMenu } = ws.menu as any;
    partitions.push({
      partitionId: "panel_menu_base",
      panel: "menu",
      kind: "panel_base",
      relativePath: "panels/menu_base.json",
      data: {
        ...restMenu,
        plansMeta,
      },
    });
  }

  // ---------------------------------------------------------------------------
  // 4. PANEL: FOOD COST
  // ---------------------------------------------------------------------------
  const unmappedFoodCostDays: FoodCostDay[] = [];
  if (ws.foodCostByDate && typeof ws.foodCostByDate === "object") {
    for (const [dk, arr] of Object.entries(ws.foodCostByDate)) {
      if (!Array.isArray(arr) || arr.length === 0) continue;
      if (isIsoDate(dk)) {
        const b = ensureDateBucket(dk, "foodcost");
        b.poolDays = arr;
      } else {
        unmappedFoodCostDays.push(...arr);
      }
    }
  }
  if (Array.isArray(ws.foodCost)) {
    ws.foodCost.forEach((fc) => {
      if (!fc) return;
      const idx = Math.max(0, (Number(fc.hariKe) || 1) - 1);
      const dk = isIsoDate(fc.tanggal)
        ? fc.tanggal.trim()
        : isIsoDate(plannedDates[idx])
        ? plannedDates[idx]
        : "";
      if (dk) {
        if (isFoodCostDayNonEmpty(fc) || ws.foodCostByDate?.[dk]) {
          const b = ensureDateBucket(dk, "foodcost");
          if (!Array.isArray(b.activeDays)) b.activeDays = [];
          b.activeDays.push(fc);
        }
      } else if (isFoodCostDayNonEmpty(fc)) {
        unmappedFoodCostDays.push(fc);
      }
    });
  }

  let foodCostExtrasBase: FoodCostExtrasState | undefined = ws.foodCostExtras;
  if (ws.foodCostExtras && typeof ws.foodCostExtras === "object") {
    const byGroupByDate = ws.foodCostExtras.appliedConfig?.categoryGroupsByGroupByDate;
    if (byGroupByDate && typeof byGroupByDate === "object") {
      const unmappedCategoryGroupsByDate: Record<string, any> = {};
      for (const [dk, mapVal] of Object.entries(byGroupByDate)) {
        if (isIsoDate(dk)) {
          const b = ensureDateBucket(dk, "foodcost");
          b.categoryGroupsByGroup = mapVal;
        } else {
          unmappedCategoryGroupsByDate[dk] = mapVal;
        }
      }
      const { categoryGroupsByGroupByDate: _stripped, ...restApplied } =
        ws.foodCostExtras.appliedConfig || {};
      foodCostExtrasBase = {
        ...ws.foodCostExtras,
        appliedConfig: {
          ...restApplied,
          ...(Object.keys(unmappedCategoryGroupsByDate).length > 0
            ? { categoryGroupsByGroupByDate: unmappedCategoryGroupsByDate }
            : {}),
        },
      };
    }
  }

  if (
    ws.bumbuPct !== undefined ||
    foodCostExtrasBase !== undefined ||
    ws.foodCost !== undefined ||
    unmappedFoodCostDays.length > 0
  ) {
    partitions.push({
      partitionId: "panel_foodcost_base",
      panel: "foodcost",
      kind: "panel_base",
      relativePath: "panels/foodcost_base.json",
      data: {
        ...(ws.bumbuPct !== undefined ? { bumbuPct: ws.bumbuPct } : {}),
        ...(foodCostExtrasBase !== undefined ? { foodCostExtrasBase } : {}),
        foodCostCount: Array.isArray(ws.foodCost) ? ws.foodCost.length : 0,
        ...(unmappedFoodCostDays.length > 0 ? { unmappedFoodCostDays } : {}),
      },
    });
  }

  // ---------------------------------------------------------------------------
  // 5. PANEL: MENU IKSS & DOKUMENTASI FOTO
  // ---------------------------------------------------------------------------
  if (ws.ikssData && typeof ws.ikssData === "object") {
    const unmappedDayOverrides: Record<string, any> = {};
    const unmappedDailyPosts: Record<string, any> = {};
    const unmappedPhotos: Record<string, any> = {};

    const resolvedDateByKey = new Map<string, string>();
    for (const [k, v] of Object.entries(ws.ikssData.dayOverrides || {})) {
      const dk = extractIsoDateFromKeyOrValue(k, v, plannedDates);
      if (dk) {
        resolvedDateByKey.set(k, dk);
        const b = ensureDateBucket(dk, "ikss");
        if (!b.dayOverrides) b.dayOverrides = {};
        b.dayOverrides[k] = v;
      } else {
        unmappedDayOverrides[k] = v;
      }
    }
    for (const [k, v] of Object.entries(ws.ikssData.dailyPosts || {})) {
      const dk = resolvedDateByKey.get(k) || extractIsoDateFromKeyOrValue(k, v, plannedDates);
      if (dk) {
        resolvedDateByKey.set(k, dk);
        const b = ensureDateBucket(dk, "ikss");
        if (!b.dailyPosts) b.dailyPosts = {};
        b.dailyPosts[k] = v;
      } else {
        unmappedDailyPosts[k] = v;
      }
    }
    for (const [k, v] of Object.entries(ws.ikssData.photos || {})) {
      const dk = resolvedDateByKey.get(k) || extractIsoDateFromKeyOrValue(k, v, plannedDates);
      if (dk) {
        const b = ensureDateBucket(dk, "ikss");
        if (!b.photos) b.photos = {};
        b.photos[k] = v;
      } else {
        unmappedPhotos[k] = v;
      }
    }

    const {
      dayOverrides: _do,
      dailyPosts: _dp,
      photos: _ph,
      ...restIkss
    } = ws.ikssData as any;

    partitions.push({
      partitionId: "panel_ikss_base",
      panel: "ikss",
      kind: "panel_base",
      relativePath: "panels/ikss_base.json",
      data: {
        ...restIkss,
        ...(Object.keys(unmappedDayOverrides).length > 0 ? { unmappedDayOverrides } : {}),
        ...(Object.keys(unmappedDailyPosts).length > 0 ? { unmappedDailyPosts } : {}),
        ...(Object.keys(unmappedPhotos).length > 0 ? { unmappedPhotos } : {}),
      },
    });
  }

  // ---------------------------------------------------------------------------
  // 6. PANEL: FORM SOP HARIAN
  // ---------------------------------------------------------------------------
  if (ws.sopData && typeof ws.sopData === "object") {
    const unmappedMaps: Partial<Record<SopByDateMapKey, Record<string, any>>> = {};
    for (const mapKey of SOP_BY_DATE_MAP_KEYS) {
      const mapObj = (ws.sopData as any)[mapKey];
      if (!mapObj || typeof mapObj !== "object") continue;
      for (const [entryKey, entryVal] of Object.entries(mapObj)) {
        const dk = extractIsoDateFromKeyOrValue(entryKey, entryVal, plannedDates);
        if (dk) {
          const b = ensureDateBucket(dk, "sop");
          if (!b[mapKey]) b[mapKey] = {};
          b[mapKey][entryKey] = entryVal;
        } else {
          if (!unmappedMaps[mapKey]) unmappedMaps[mapKey] = {};
          unmappedMaps[mapKey]![entryKey] = entryVal;
        }
      }
    }

    const restSop: Record<string, any> = {};
    for (const [k, v] of Object.entries(ws.sopData)) {
      if (!(SOP_BY_DATE_MAP_KEYS as readonly string[]).includes(k)) {
        restSop[k] = v;
      }
    }

    partitions.push({
      partitionId: "panel_sop_base",
      panel: "sop",
      kind: "panel_base",
      relativePath: "panels/sop_base.json",
      data: {
        ...restSop,
        ...(Object.keys(unmappedMaps).length > 0 ? { unmappedMaps } : {}),
      },
    });
  }

  // ---------------------------------------------------------------------------
  // 7. PANEL: PO BAHAN & NOTA LOGISTIK
  // ---------------------------------------------------------------------------
  if (ws.notaData && typeof ws.notaData === "object") {
    const unmappedSavedItemsByKey: Record<string, any[]> = {};
    for (const [k, rows] of Object.entries(ws.notaData.savedItemsByKey || {})) {
      const dk = extractIsoDateFromKeyOrValue(k, null, plannedDates);
      if (dk) {
        const b = ensureDateBucket(dk, "nota");
        if (!b.savedItemsByKey) b.savedItemsByKey = {};
        b.savedItemsByKey[k] = rows;
      } else {
        unmappedSavedItemsByKey[k] = rows;
      }
    }
    const { savedItemsByKey: _sib, ...restNota } = ws.notaData as any;
    partitions.push({
      partitionId: "panel_nota_base",
      panel: "nota",
      kind: "panel_base",
      relativePath: "panels/nota_base.json",
      data: {
        ...restNota,
        ...(Object.keys(unmappedSavedItemsByKey).length > 0
          ? { unmappedSavedItemsByKey }
          : {}),
      },
    });
  }

  // ---------------------------------------------------------------------------
  // 8. PANEL: SANDBOX GIZI & SAMPUL HANDBOOK
  // (TKPI 2020 is permanently bundled in the app — never written to cloud partitions)
  // ---------------------------------------------------------------------------
  if (ws.cekGiziItems !== undefined) {
    partitions.push({
      partitionId: "panel_gizi_base",
      panel: "gizi",
      kind: "panel_base",
      relativePath: "panels/gizi_base.json",
      data: {
        cekGiziItems: ws.cekGiziItems,
      },
    });
  }
  if (ws.handbookCover !== undefined && ws.handbookCover !== null) {
    partitions.push({
      partitionId: "panel_gizi_cover",
      panel: "gizi",
      kind: "panel_base",
      relativePath: "panels/gizi_cover.json",
      data: ws.handbookCover,
    });
  }

  // ---------------------------------------------------------------------------
  // 9. PANEL: ARSIP DOKUMEN & PERIODE (Each period/archive gets its own slice)
  // ---------------------------------------------------------------------------
  const periodPartitionIds: string[] = [];
  const docPartitionIds: string[] = [];
  const usedArsipIds = new Set<string>();

  if (Array.isArray(ws.savedPeriods)) {
    ws.savedPeriods.forEach((p: any, idx: number) => {
      if (!p || typeof p !== "object") return;
      const rawId = String(p.id || `period_${idx}`);
      let partId = sanitizePartitionId(`arsip_p_${rawId}`, 88);
      while (usedArsipIds.has(partId)) {
        partId = sanitizePartitionId(`${partId}_${idx}`, 96);
      }
      usedArsipIds.add(partId);
      periodPartitionIds.push(partId);
      partitions.push({
        partitionId: partId,
        panel: "arsip",
        kind: "panel_item",
        subKey: rawId,
        relativePath: `arsip/periods/${partId}.json`,
        data: p,
      });
    });
  }

  if (Array.isArray(ws.docArchives)) {
    ws.docArchives.forEach((d: SavedDocArchive, idx: number) => {
      if (!d || typeof d !== "object") return;
      const rawId = String(d.id || `doc_${idx}`);
      let partId = sanitizePartitionId(`arsip_d_${rawId}`, 88);
      while (usedArsipIds.has(partId)) {
        partId = sanitizePartitionId(`${partId}_${idx}`, 96);
      }
      usedArsipIds.add(partId);
      docPartitionIds.push(partId);
      partitions.push({
        partitionId: partId,
        panel: "arsip",
        kind: "panel_item",
        subKey: rawId,
        relativePath: `arsip/docs/${partId}.json`,
        data: d,
      });
    });
  }

  if (ws.savedPeriods !== undefined || ws.docArchives !== undefined) {
    partitions.push({
      partitionId: "panel_arsip_index",
      panel: "arsip",
      kind: "panel_base",
      relativePath: "panels/arsip_index.json",
      data: {
        periodPartitionIds,
        docPartitionIds,
      },
    });
  }

  // ---------------------------------------------------------------------------
  // Emit Per-Date + Per-Panel Partitions (Sorted deterministically by dateKey + panel)
  // ---------------------------------------------------------------------------
  const sortedBucketKeys = Array.from(dateBuckets.keys()).sort();
  for (const compositeKey of sortedBucketKeys) {
    const sepIdx = compositeKey.indexOf("::");
    const dateKey = compositeKey.slice(0, sepIdx);
    const panel = compositeKey.slice(sepIdx + 2) as StoragePanelId;
    const bucketData = dateBuckets.get(compositeKey)!;
    partitions.push({
      partitionId: buildDatePanelPartitionId(dateKey, panel),
      panel,
      kind: "panel_date",
      dateKey,
      relativePath: buildDatePanelRelativePath(dateKey, panel),
      data: bucketData,
    });
  }

  return partitions;
};

/**
 * Reassembles a complete UserWorkspaceSnapshot from panel & date partition records.
 */
export const reassembleWorkspaceFromPartitions = (
  partitions: Array<Partial<StoragePartitionRecord>>,
  fallback?: Partial<UserWorkspaceSnapshot>
): UserWorkspaceSnapshot => {
  const result: UserWorkspaceSnapshot = {
    schemaVersion: fallback?.schemaVersion || 3,
    ...(fallback?.uid ? { uid: fallback.uid } : {}),
    ...(fallback?.email ? { email: fallback.email } : {}),
    updatedAtMs: Number(fallback?.updatedAtMs) || 0,
  };

  const byId = new Map<string, Partial<StoragePartitionRecord>>();
  for (const p of partitions || []) {
    if (p && p.partitionId) {
      byId.set(p.partitionId, p);
    }
  }

  // 1. SPPG
  const sppgPart = byId.get("panel_sppg")?.data;
  if (sppgPart && typeof sppgPart === "object") {
    if (sppgPart.profile !== undefined) result.profile = sppgPart.profile;
    if (sppgPart.kopLine1 !== undefined) result.kopLine1 = sppgPart.kopLine1;
    if (sppgPart.kopLine2 !== undefined) result.kopLine2 = sppgPart.kopLine2;
    if (sppgPart.kopLine3 !== undefined) result.kopLine3 = sppgPart.kopLine3;
    if (sppgPart.kopLine4 !== undefined) result.kopLine4 = sppgPart.kopLine4;
    if (sppgPart.leftLogoCrop !== undefined) result.leftLogoCrop = sppgPart.leftLogoCrop;
    if (sppgPart.rightLogoCrop !== undefined) result.rightLogoCrop = sppgPart.rightLogoCrop;
    if (sppgPart.paperSize !== undefined) result.paperSize = sppgPart.paperSize;
    if (sppgPart.kopConfig !== undefined) result.kopConfig = sppgPart.kopConfig;
  }
  const sppgLogos = byId.get("panel_sppg_logos")?.data;
  if (sppgLogos && typeof sppgLogos === "object") {
    if (sppgLogos.kopLeftLogo !== undefined) result.kopLeftLogo = sppgLogos.kopLeftLogo;
    if (sppgLogos.kopRightLogo !== undefined) result.kopRightLogo = sppgLogos.kopRightLogo;
  }

  const plannedDates = Array.isArray(result.profile?.periodeDates)
    ? result.profile!.periodeDates.map((d) => (typeof d === "string" ? d.trim() : ""))
    : [];

  // Collect date partitions grouped by panel
  const datePartList = (partitions || [])
    .filter((p) => p && (p.kind === "panel_date" || String(p.partitionId || "").startsWith("pdate_")))
    .sort((a, b) => String(a.dateKey || a.partitionId || "").localeCompare(String(b.dateKey || b.partitionId || "")));

  // 2. Penerima Manfaat
  const pmBase = byId.get("panel_penerima_base")?.data;
  const pmDateParts = datePartList.filter(
    (p) => p.panel === "penerima" || String(p.partitionId || "").endsWith("__penerima")
  );
  if (pmBase || pmDateParts.length > 0) {
    if (pmBase?.sekolah !== undefined) result.sekolah = pmBase.sekolah;
    if (pmBase?.tigab !== undefined) result.tigab = pmBase.tigab;
    if (pmBase?.pmSettings !== undefined) result.pmSettings = pmBase.pmSettings;

    const pool: Record<string, HariPM> = {};
    const activeByHari = new Map<number, HariPM>();
    if (Array.isArray(pmBase?.unmappedHarianPM)) {
      pmBase.unmappedHarianPM.forEach((d: HariPM) => {
        if (d && Number.isFinite(Number(d.hariKe))) {
          activeByHari.set(Number(d.hariKe), d);
        }
      });
    }
    pmDateParts.forEach((part) => {
      const dk = String(part.dateKey || part.data?.dateKey || "").trim();
      const dObj = part.data;
      if (!dObj || typeof dObj !== "object") return;
      if (dk && dObj.poolDay) {
        pool[dk] = dObj.poolDay;
      }
      if (dObj.activeDay) {
        const hKe = Number(dObj.activeDay.hariKe) || (dk ? plannedDates.indexOf(dk) + 1 : 0);
        if (hKe > 0) {
          activeByHari.set(hKe, { ...dObj.activeDay, hariKe: hKe });
        }
      } else if (dk && dObj.poolDay) {
        const idx = plannedDates.indexOf(dk);
        if (idx >= 0) {
          activeByHari.set(idx + 1, { ...dObj.poolDay, hariKe: idx + 1, tanggal: dk });
        }
      }
    });
    if (Object.keys(pool).length > 0) {
      result.harianPmByDate = pool;
    }
    if (activeByHari.size > 0 || (pmBase && typeof pmBase.harianPmCount === "number")) {
      result.harianPM = Array.from(activeByHari.values()).sort((a, b) => a.hariKe - b.hariKe);
    }
  }

  // 3. Master Menu
  const menuBase = byId.get("panel_menu_base")?.data;
  const menuDateParts = datePartList.filter(
    (p) => p.panel === "menu" || String(p.partitionId || "").endsWith("__menu")
  );
  if (menuBase || menuDateParts.length > 0) {
    const plansMeta: any[] = Array.isArray(menuBase?.plansMeta) ? menuBase.plansMeta : [];
    const planMaps = new Map<
      string,
      {
        meta: any;
        daysByIdx: Map<number, any>;
        daysByDate: Record<string, any>;
        sasaranIdsByDate: Record<string, string[]>;
      }
    >();

    plansMeta.forEach((pm) => {
      if (!pm?.id) return;
      const daysByIdx = new Map<number, any>();
      if (Array.isArray(pm.unmappedDays)) {
        pm.unmappedDays.forEach((u: any) => {
          if (u && typeof u.idx === "number" && u.day) {
            daysByIdx.set(u.idx, u.day);
          }
        });
      }
      planMaps.set(pm.id, {
        meta: pm,
        daysByIdx,
        daysByDate: { ...(pm.unmappedDaysByDate || {}) },
        sasaranIdsByDate: { ...(pm.unmappedSasaranIdsByDate || {}) },
      });
    });

    menuDateParts.forEach((part) => {
      const dk = String(part.dateKey || part.data?.dateKey || "").trim();
      const byPlanId = part.data?.byPlanId;
      if (!dk || !byPlanId || typeof byPlanId !== "object") return;
      for (const [planId, pSlice] of Object.entries(byPlanId as Record<string, any>)) {
        if (!pSlice || typeof pSlice !== "object") continue;
        let holder = planMaps.get(planId);
        if (!holder) {
          holder = {
            meta: { id: planId, name: planId, daysCount: plannedDates.length },
            daysByIdx: new Map(),
            daysByDate: {},
            sasaranIdsByDate: {},
          };
          planMaps.set(planId, holder);
        }
        if (pSlice.dayByDate) {
          holder.daysByDate[dk] = pSlice.dayByDate;
        }
        if (Array.isArray(pSlice.sasaranIds)) {
          holder.sasaranIdsByDate[dk] = pSlice.sasaranIds;
        }
        if (pSlice.dayAtIndex && typeof pSlice.dayAtIndex.idx === "number" && pSlice.dayAtIndex.day) {
          holder.daysByIdx.set(pSlice.dayAtIndex.idx, pSlice.dayAtIndex.day);
        }
      }
    });

    const reconstructedPlans = Array.from(planMaps.values()).map(
      ({ meta, daysByIdx, daysByDate, sasaranIdsByDate }) => {
        const {
          daysCount = 0,
          unmappedDays: _ud,
          unmappedDaysByDate: _udbd,
          unmappedSasaranIdsByDate: _usbd,
          ...cleanMeta
        } = meta;
        const maxIdx = Math.max(
          daysCount,
          plannedDates.length,
          daysByIdx.size > 0 ? Math.max(...Array.from(daysByIdx.keys())) + 1 : 0
        );
        const days: any[] = [];
        for (let i = 0; i < maxIdx; i++) {
          const dk = plannedDates[i];
          const fromIdx = daysByIdx.get(i);
          const fromDate = dk ? daysByDate[dk] : undefined;
          days.push(
            fromIdx ||
              fromDate || {
                hariKe: i + 1,
                ...(dk ? { tanggal: dk } : {}),
                namaMenu: "",
                karbohidrat: "",
                laukHewani: "",
                laukNabati: "",
                sayur: "",
                buah: "",
                susu: "",
              }
          );
        }
        return {
          ...cleanMeta,
          days,
          ...(Object.keys(daysByDate).length > 0 ? { daysByDate } : {}),
          ...(Object.keys(sasaranIdsByDate).length > 0 ? { sasaranIdsByDate } : {}),
        };
      }
    );

    const { plansMeta: _pm, ...cleanMenuRest } = menuBase || {};
    result.menu = {
      ...cleanMenuRest,
      plans: reconstructedPlans,
    } as MasterMenu;
  }

  // 4. Food Cost
  const fcBase = byId.get("panel_foodcost_base")?.data;
  const fcDateParts = datePartList.filter(
    (p) => p.panel === "foodcost" || String(p.partitionId || "").endsWith("__foodcost")
  );
  if (fcBase || fcDateParts.length > 0) {
    if (fcBase?.bumbuPct !== undefined) result.bumbuPct = fcBase.bumbuPct;
    const fcPool: Record<string, FoodCostDay[]> = {};
    const fcActive: FoodCostDay[] = Array.isArray(fcBase?.unmappedFoodCostDays)
      ? [...fcBase.unmappedFoodCostDays]
      : [];
    const categoryGroupsByDate: Record<string, any> = {
      ...(fcBase?.foodCostExtrasBase?.appliedConfig?.categoryGroupsByGroupByDate || {}),
    };

    fcDateParts.forEach((part) => {
      const dk = String(part.dateKey || part.data?.dateKey || "").trim();
      const d = part.data;
      if (!d || typeof d !== "object") return;
      if (dk && Array.isArray(d.poolDays) && d.poolDays.length > 0) {
        fcPool[dk] = d.poolDays;
      }
      if (Array.isArray(d.activeDays) && d.activeDays.length > 0) {
        fcActive.push(...d.activeDays);
      } else if (dk && Array.isArray(d.poolDays)) {
        const idx = plannedDates.indexOf(dk);
        if (idx >= 0) {
          d.poolDays.forEach((item: FoodCostDay) => {
            fcActive.push({ ...item, hariKe: idx + 1, tanggal: dk });
          });
        }
      }
      if (dk && d.categoryGroupsByGroup) {
        categoryGroupsByDate[dk] = d.categoryGroupsByGroup;
      }
    });

    if (Object.keys(fcPool).length > 0) {
      result.foodCostByDate = fcPool;
    }
    if (fcActive.length > 0 || (fcBase && typeof fcBase.foodCostCount === "number")) {
      result.foodCost = fcActive.sort((a, b) => (a.hariKe || 0) - (b.hariKe || 0));
    }
    if (fcBase?.foodCostExtrasBase || Object.keys(categoryGroupsByDate).length > 0) {
      const baseEx = fcBase?.foodCostExtrasBase || {};
      result.foodCostExtras = {
        ...baseEx,
        ...(baseEx.appliedConfig || Object.keys(categoryGroupsByDate).length > 0
          ? {
              appliedConfig: {
                ...(baseEx.appliedConfig || {}),
                ...(Object.keys(categoryGroupsByDate).length > 0
                  ? { categoryGroupsByGroupByDate: categoryGroupsByDate }
                  : {}),
              },
            }
          : {}),
      };
    }
  }

  // 5. IKSS
  const ikssBase = byId.get("panel_ikss_base")?.data;
  const ikssDateParts = datePartList.filter(
    (p) => p.panel === "ikss" || String(p.partitionId || "").endsWith("__ikss")
  );
  if (ikssBase || ikssDateParts.length > 0) {
    const {
      unmappedDayOverrides = {},
      unmappedDailyPosts = {},
      unmappedPhotos = {},
      ...restIkss
    } = ikssBase || {};

    const dayOverrides: Record<string, any> = { ...unmappedDayOverrides };
    const dailyPosts: Record<string, any> = { ...unmappedDailyPosts };
    const photos: Record<string, any> = { ...unmappedPhotos };

    ikssDateParts.forEach((part) => {
      const d = part.data;
      if (!d || typeof d !== "object") return;
      if (d.dayOverrides) Object.assign(dayOverrides, d.dayOverrides);
      if (d.dailyPosts) Object.assign(dailyPosts, d.dailyPosts);
      if (d.photos) Object.assign(photos, d.photos);
    });

    result.ikssData = {
      ...restIkss,
      dayOverrides,
      dailyPosts,
      photos,
    } as IkssDataState;
  }

  // 6. SOP
  const sopBase = byId.get("panel_sop_base")?.data;
  const sopDateParts = datePartList.filter(
    (p) => p.panel === "sop" || String(p.partitionId || "").endsWith("__sop")
  );
  if (sopBase || sopDateParts.length > 0) {
    const { unmappedMaps = {}, ...restSop } = sopBase || {};
    const reconstructedSop: Record<string, any> = { ...restSop };
    for (const mapKey of SOP_BY_DATE_MAP_KEYS) {
      reconstructedSop[mapKey] = { ...(unmappedMaps?.[mapKey] || {}) };
    }
    sopDateParts.forEach((part) => {
      const d = part.data;
      if (!d || typeof d !== "object") return;
      for (const mapKey of SOP_BY_DATE_MAP_KEYS) {
        if (d[mapKey] && typeof d[mapKey] === "object") {
          Object.assign(reconstructedSop[mapKey], d[mapKey]);
        }
      }
    });
    result.sopData = reconstructedSop as SopDataState;
  }

  // 7. Nota / PO Bahan
  const notaBase = byId.get("panel_nota_base")?.data;
  const notaDateParts = datePartList.filter(
    (p) => p.panel === "nota" || String(p.partitionId || "").endsWith("__nota")
  );
  if (notaBase || notaDateParts.length > 0) {
    const { unmappedSavedItemsByKey = {}, ...restNota } = notaBase || {};
    const savedItemsByKey: Record<string, any[]> = { ...unmappedSavedItemsByKey };
    notaDateParts.forEach((part) => {
      if (part.data?.savedItemsByKey && typeof part.data.savedItemsByKey === "object") {
        Object.assign(savedItemsByKey, part.data.savedItemsByKey);
      }
    });
    result.notaData = {
      ...restNota,
      savedItemsByKey,
    } as NotaDataState;
  }

  // 8. Gizi & Handbook Cover
  const giziBase = byId.get("panel_gizi_base")?.data;
  if (giziBase && typeof giziBase === "object") {
    if (giziBase.cekGiziItems !== undefined) result.cekGiziItems = giziBase.cekGiziItems;
    if (giziBase.tkpi !== undefined) result.tkpi = giziBase.tkpi;
  }
  const giziCover = byId.get("panel_gizi_cover")?.data;
  if (giziCover !== undefined && giziCover !== null) {
    result.handbookCover = giziCover;
  }

  // 9. Arsip
  const arsipIndex = byId.get("panel_arsip_index")?.data;
  const periodItems = new Map<string, any>();
  const docItems = new Map<string, SavedDocArchive>();

  (partitions || []).forEach((p) => {
    if (!p?.partitionId || !p.data) return;
    if (p.partitionId.startsWith("arsip_p_")) {
      periodItems.set(p.partitionId, p.data);
    } else if (p.partitionId.startsWith("arsip_d_")) {
      docItems.set(p.partitionId, p.data);
    }
  });

  if (arsipIndex || periodItems.size > 0 || docItems.size > 0) {
    const orderedPeriodIds: string[] = Array.isArray(arsipIndex?.periodPartitionIds)
      ? arsipIndex.periodPartitionIds
      : Array.from(periodItems.keys());
    const orderedDocIds: string[] = Array.isArray(arsipIndex?.docPartitionIds)
      ? arsipIndex.docPartitionIds
      : Array.from(docItems.keys());

    const periods: any[] = [];
    const seenP = new Set<string>();
    orderedPeriodIds.forEach((pid) => {
      const val = periodItems.get(pid);
      if (val) {
        periods.push(val);
        seenP.add(pid);
      }
    });
    periodItems.forEach((val, pid) => {
      if (!seenP.has(pid)) periods.push(val);
    });

    const docs: SavedDocArchive[] = [];
    const seenD = new Set<string>();
    orderedDocIds.forEach((did) => {
      const val = docItems.get(did);
      if (val) {
        docs.push(val);
        seenD.add(did);
      }
    });
    docItems.forEach((val, did) => {
      if (!seenD.has(did)) docs.push(val);
    });

    result.savedPeriods = periods;
    result.docArchives = docs;
  }

  return result;
};

/**
 * Computes live footprint stats across panel + date partitions so users can verify
 * each partition remains small and far below database doc limits.
 */
export const computePartitionedStorageFootprint = (
  workspace: Partial<UserWorkspaceSnapshot> | Record<string, any>,
  warnKb = 700
): PartitionFootprintSummary => {
  const warnBytes = Math.max(200, Math.min(950, warnKb)) * 1024;
  const partitions = extractWorkspacePartitions(workspace as Partial<UserWorkspaceSnapshot>);

  const panelAcc = new Map<
    StoragePanelId,
    {
      partitionCount: number;
      datePartitionCount: number;
      bytes: number;
      maxPartBytes: number;
    }
  >();
  const datePartitionTotals: PartitionFootprintSummary["datePartitionTotals"] = {};

  let totalBytes = 0;
  let maxPartitionBytes = 0;
  let maxPartitionId = "";
  let nearLimitCount = 0;

  for (const part of partitions) {
    let bytes = 0;
    try {
      bytes = JSON.stringify(part.data).length;
    } catch {
      bytes = 0;
    }
    totalBytes += bytes;
    if (bytes > maxPartitionBytes) {
      maxPartitionBytes = bytes;
      maxPartitionId = part.partitionId;
    }
    if (bytes >= warnBytes) {
      nearLimitCount++;
    }

    const cur = panelAcc.get(part.panel) || {
      partitionCount: 0,
      datePartitionCount: 0,
      bytes: 0,
      maxPartBytes: 0,
    };
    cur.partitionCount += 1;
    if (part.kind === "panel_date") cur.datePartitionCount += 1;
    cur.bytes += bytes;
    if (bytes > cur.maxPartBytes) cur.maxPartBytes = bytes;
    panelAcc.set(part.panel, cur);

    if (part.kind === "panel_date" && part.dateKey) {
      if (!datePartitionTotals[part.dateKey]) {
        datePartitionTotals[part.dateKey] = {
          dateKey: part.dateKey,
          bytes: 0,
          kb: 0,
          panels: [],
          partitionIds: [],
        };
      }
      const dEntry = datePartitionTotals[part.dateKey];
      dEntry.bytes += bytes;
      dEntry.kb = Math.round((dEntry.bytes / 1024) * 10) / 10;
      if (!dEntry.panels.includes(part.panel)) dEntry.panels.push(part.panel);
      dEntry.partitionIds.push(part.partitionId);
    }
  }

  const panelTotals = Array.from(panelAcc.entries())
    .map(([panel, stats]) => ({
      panel,
      label: STORAGE_PANEL_LABELS[panel] || panel,
      partitionCount: stats.partitionCount,
      datePartitionCount: stats.datePartitionCount,
      bytes: stats.bytes,
      kb: Math.round((stats.bytes / 1024) * 10) / 10,
      maxPartKb: Math.round((stats.maxPartBytes / 1024) * 10) / 10,
    }))
    .sort((a, b) => b.bytes - a.bytes);

  return {
    totalPartitions: partitions.length,
    totalBytes,
    totalKb: Math.round((totalBytes / 1024) * 10) / 10,
    maxPartitionBytes,
    maxPartitionKb: Math.round((maxPartitionBytes / 1024) * 10) / 10,
    maxPartitionId,
    nearLimitCount,
    panelTotals,
    datePartitionTotals,
  };
};

export interface DecodedPartitionCollection {
  partitions: StoragePartitionRecord[];
  maxUpdatedAtMs: number;
  rawSerializedById: Record<string, string>;
  chunkCountById: Record<string, number>;
}

const VALID_PANELS = new Set<StoragePanelId>([
  "sppg",
  "penerima",
  "menu",
  "foodcost",
  "ikss",
  "sop",
  "nota",
  "gizi",
  "arsip",
]);

const extractDocTimestampMs = (rawDoc: Record<string, any>): number => {
  const candidates = [rawDoc?._updateTime, rawDoc?.updatedAt];
  for (const val of candidates) {
    if (!val) continue;
    if (typeof val?.seconds === "number") return val.seconds * 1000;
    if (typeof val?.toDate === "function") {
      try {
        return val.toDate().getTime() || 0;
      } catch {}
    }
    const ms = new Date(val).getTime();
    if (Number.isFinite(ms) && ms > 0) return ms;
  }
  return 0;
};

/**
 * Decodes raw Firestore /users/{uid}/partitions documents, reassembling any chunked
 * partition manifests cleanly.
 */
export const decodePartitionDocsToRecords = (
  rawDocs: Array<Record<string, any>>
): DecodedPartitionCollection => {
  const byId = new Map<string, Record<string, any>>();
  let maxUpdatedAtMs = 0;

  for (const d of rawDocs || []) {
    if (!d || typeof d !== "object") continue;
    const pid = String(d.partitionId || d.id || "").trim();
    if (!pid) continue;
    byId.set(pid, d);
    const ts = extractDocTimestampMs(d);
    if (ts > maxUpdatedAtMs) maxUpdatedAtMs = ts;
  }

  const partitions: StoragePartitionRecord[] = [];
  const rawSerializedById: Record<string, string> = {};
  const chunkCountById: Record<string, number> = {};

  for (const [pid, rawDoc] of byId.entries()) {
    if (rawDoc.kind === "chunk" || pid.includes("__chunk_")) continue;
    const panel = String(rawDoc.panel || "").trim() as StoragePanelId;
    if (!VALID_PANELS.has(panel)) continue;

    const kind: StoragePartitionKind =
      rawDoc.kind === "panel_date" || rawDoc.kind === "panel_item"
        ? rawDoc.kind
        : "panel_base";
    const dateKey =
      typeof rawDoc.dateKey === "string" && /^\d{4}-\d{2}-\d{2}$/.test(rawDoc.dateKey.trim())
        ? rawDoc.dateKey.trim()
        : undefined;

    let rawStr = typeof rawDoc.data === "string" ? rawDoc.data : JSON.stringify(rawDoc.data ?? null);
    let parsed: any = rawDoc.data;
    if (typeof rawDoc.data === "string") {
      try {
        parsed = JSON.parse(rawDoc.data);
      } catch {
        parsed = rawDoc.data;
      }
    }

    if (
      parsed &&
      typeof parsed === "object" &&
      parsed.__chunked === true &&
      Number.isFinite(Number(parsed.chunks))
    ) {
      const chunkCount = Math.max(0, Math.min(24, Math.floor(Number(parsed.chunks))));
      let joined = "";
      let complete = chunkCount > 0;
      for (let i = 0; i < chunkCount; i++) {
        const chunkDoc = byId.get(`${pid}__chunk_${i}`);
        if (!chunkDoc || typeof chunkDoc.data !== "string") {
          complete = false;
          break;
        }
        joined += chunkDoc.data;
      }
      if (!complete) continue;
      rawStr = joined;
      chunkCountById[pid] = chunkCount;
      try {
        parsed = JSON.parse(joined);
      } catch {
        parsed = joined;
      }
    } else {
      chunkCountById[pid] = 0;
    }

    rawSerializedById[pid] = rawStr;
    const relativePath =
      kind === "panel_date" && dateKey
        ? buildDatePanelRelativePath(dateKey, panel)
        : pid.startsWith("arsip_p_")
        ? `arsip/periods/${pid}.json`
        : pid.startsWith("arsip_d_")
        ? `arsip/docs/${pid}.json`
        : `panels/${pid.replace(/^panel_/, "")}.json`;

    partitions.push({
      partitionId: pid,
      panel,
      kind,
      ...(dateKey ? { dateKey } : {}),
      relativePath,
      data: parsed,
    });
  }

  return {
    partitions,
    maxUpdatedAtMs,
    rawSerializedById,
    chunkCountById,
  };
};
