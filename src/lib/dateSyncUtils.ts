/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  FoodCostDay,
  HariPM,
  IkssDataState,
  MasterMenu,
  PanelLockKey,
  SopDataState,
} from "../types";
import type { UserWorkspaceSnapshot } from "./workspaceBackup";
import {
  computePartitionedStorageFootprint,
  type PartitionFootprintSummary,
} from "./storagePartitions";

export interface DateSyncEntry {
  dateKey: string;
  lastModifiedMs?: number;
  lastPrimarySavedMs?: number;
  lastBackupSavedMs?: number;
  updatedSections?: string[];
}

export type DateSyncStatusMap = Record<string, DateSyncEntry>;

export interface DateRowStatusSummary {
  dayNumber: number;
  dateKey: string;
  formattedDate: string;
  sections: string[];
  estimatedBytes: number;
  status: "primary_synced" | "backup_saved" | "pending_update" | "empty";
  lastModifiedMs?: number;
  lastPrimarySavedMs?: number;
  lastBackupSavedMs?: number;
}

export interface StorageKeyFootprint {
  key: string;
  label: string;
  bytes: number;
  kb: number;
  maxPartKb?: number;
  partitionCount?: number;
  datePartitionCount?: number;
  ratioOfDocLimit: number;
  nearLimit: boolean;
}

export interface WorkspaceStorageFootprint {
  totalBytes: number;
  totalKb: number;
  totalMb: number;
  largestKey: StorageKeyFootprint | null;
  keys: StorageKeyFootprint[];
  heaviestKeysNearLimitCount: number;
  partitionSummary?: PartitionFootprintSummary;
}

const DATE_SYNC_STORAGE_PREFIX = "sisper_date_sync_v1_";
const FIRESTORE_SAFE_DOC_BYTES = 900_000;

export const readLocalDateSyncMap = (uid?: string | null): DateSyncStatusMap => {
  if (!uid || uid === "__guest" || typeof localStorage === "undefined") return {};
  try {
    const raw = localStorage.getItem(`${DATE_SYNC_STORAGE_PREFIX}${uid}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return parsed as DateSyncStatusMap;
  } catch {
    return {};
  }
};

export const writeLocalDateSyncMap = (
  uid: string | null | undefined,
  map: DateSyncStatusMap
): void => {
  if (!uid || uid === "__guest" || typeof localStorage === "undefined") return;
  try {
    const entries = Object.entries(map || {}).slice(0, 180);
    const trimmed = Object.fromEntries(entries);
    localStorage.setItem(`${DATE_SYNC_STORAGE_PREFIX}${uid}`, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors
  }
};

export const mergeDateSyncMaps = (
  a: DateSyncStatusMap | undefined,
  b: DateSyncStatusMap | undefined
): DateSyncStatusMap => {
  const result: DateSyncStatusMap = {};
  const allKeys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  allKeys.forEach((dk) => {
    const ea = a?.[dk];
    const eb = b?.[dk];
    if (!ea && eb) {
      result[dk] = eb;
      return;
    }
    if (ea && !eb) {
      result[dk] = ea;
      return;
    }
    if (!ea || !eb) return;
    const mergedSections = Array.from(
      new Set([...(ea.updatedSections || []), ...(eb.updatedSections || [])])
    ).slice(0, 8);
    result[dk] = {
      dateKey: dk,
      lastModifiedMs: Math.max(ea.lastModifiedMs || 0, eb.lastModifiedMs || 0) || undefined,
      lastPrimarySavedMs:
        Math.max(ea.lastPrimarySavedMs || 0, eb.lastPrimarySavedMs || 0) || undefined,
      lastBackupSavedMs:
        Math.max(ea.lastBackupSavedMs || 0, eb.lastBackupSavedMs || 0) || undefined,
      updatedSections: mergedSections.length > 0 ? mergedSections : undefined,
    };
  });
  return result;
};

const safeByteLen = (val: unknown): number => {
  if (val === undefined || val === null) return 0;
  try {
    return typeof val === "string" ? val.length : JSON.stringify(val).length;
  } catch {
    return 0;
  }
};

export const computeWorkspaceStorageFootprint = (
  vals: Partial<UserWorkspaceSnapshot> | Record<string, any>,
  warnKb = 700
): WorkspaceStorageFootprint => {
  const warnBytes = Math.max(200, Math.min(950, warnKb)) * 1024;
  const partitionSummary = computePartitionedStorageFootprint(vals, warnKb);

  const items: StorageKeyFootprint[] = partitionSummary.panelTotals.map((p) => {
    const maxDocBytes = p.maxPartKb * 1024;
    return {
      key: p.panel,
      label: p.label,
      bytes: p.bytes,
      kb: p.kb,
      maxPartKb: p.maxPartKb,
      partitionCount: p.partitionCount,
      datePartitionCount: p.datePartitionCount,
      ratioOfDocLimit: Math.min(1, maxDocBytes / FIRESTORE_SAFE_DOC_BYTES),
      nearLimit: maxDocBytes >= warnBytes,
    };
  });

  const maxPartBytes = partitionSummary.maxPartitionBytes;
  const maxPartKb = partitionSummary.maxPartitionKb;
  const matchedPanel = items.find((i) => Math.abs((i.maxPartKb || 0) - maxPartKb) < 0.2) || items[0];
  const largestKey: StorageKeyFootprint | null =
    maxPartBytes > 0
      ? {
          key: partitionSummary.maxPartitionId || matchedPanel?.key || "partition",
          label: matchedPanel
            ? `${matchedPanel.label}`
            : partitionSummary.maxPartitionId || "Partisi Terbesar",
          bytes: maxPartBytes,
          kb: maxPartKb,
          maxPartKb,
          ratioOfDocLimit: Math.min(1, maxPartBytes / FIRESTORE_SAFE_DOC_BYTES),
          nearLimit: maxPartBytes >= warnBytes,
        }
      : null;

  return {
    totalBytes: partitionSummary.totalBytes,
    totalKb: partitionSummary.totalKb,
    totalMb: Math.round((partitionSummary.totalBytes / (1024 * 1024)) * 100) / 100,
    largestKey,
    keys: items,
    heaviestKeysNearLimitCount: partitionSummary.nearLimitCount,
    partitionSummary,
  };
};

export const formatShortIndonesianDate = (isoDate: string): string => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  try {
    const [y, m, d] = isoDate.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    return dt.toLocaleDateString("id-ID", {
      weekday: "short",
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  } catch {
    return isoDate;
  }
};

export const buildPerDateSyncRows = (params: {
  plannedDates: string[];
  harianPM: HariPM[];
  harianPmByDate?: Record<string, HariPM>;
  foodCostDays: FoodCostDay[];
  foodCostByDate?: Record<string, FoodCostDay[]>;
  masterMenu?: MasterMenu;
  ikssData?: IkssDataState;
  sopData?: SopDataState;
  dateSyncMap: DateSyncStatusMap;
  lockedDatesByPanel?: Partial<Record<PanelLockKey, string[]>>;
  quotaCooldownActive?: boolean;
}): DateRowStatusSummary[] => {
  const {
    plannedDates,
    harianPM,
    harianPmByDate,
    foodCostDays,
    foodCostByDate,
    masterMenu,
    ikssData,
    sopData,
    dateSyncMap,
    lockedDatesByPanel,
    quotaCooldownActive,
  } = params;

  return plannedDates.map((dateKey, idx) => {
    const dayNumber = idx + 1;
    const sections: string[] = [];
    let estimatedBytes = 0;

    // 1. Penerima Manfaat check
    const pmDay =
      harianPmByDate?.[dateKey] ||
      harianPM.find((h) => h.tanggal === dateKey || h.hariKe === dayNumber);
    const pmHasData = Boolean(
      pmDay &&
        ((pmDay.uraian?.length || 0) > 0 ||
          (pmDay.sasaran || []).some(
            (s) => (Number(s.porsiBesar) || 0) + (Number(s.porsiKecil) || 0) > 0
          ))
    );
    if (pmHasData && pmDay) {
      sections.push("PM");
      estimatedBytes += safeByteLen(pmDay);
    }

    // 2. Master Menu check
    let menuHasData = false;
    (masterMenu?.plans || []).forEach((pl) => {
      const mDay = pl.daysByDate?.[dateKey] || pl.days?.[idx];
      if (
        mDay &&
        (mDay.namaMenu?.trim() ||
          mDay.karbohidrat?.trim() ||
          mDay.laukHewani?.trim() ||
          mDay.sayur?.trim())
      ) {
        menuHasData = true;
        estimatedBytes += safeByteLen(mDay);
      }
    });
    if (menuHasData) sections.push("Menu");

    // 3. Food Cost check
    const fcArr =
      foodCostByDate?.[dateKey] ||
      foodCostDays.filter(
        (d) => d.hariKe === dayNumber && (!d.tanggal || d.tanggal === dateKey)
      );
    const fcHasData = Array.isArray(fcArr)
      ? fcArr.some(
          (d) =>
            (d.porsiBesarBahan?.length || 0) > 0 ||
            (d.porsiKecilBahan?.length || 0) > 0 ||
            (d.categoryEntries || []).some((ce) => (ce.bahanList?.length || 0) > 0) ||
            Boolean(d.namaMenu?.trim())
        )
      : false;
    if (fcHasData) {
      sections.push("Food Cost");
      estimatedBytes += safeByteLen(fcArr);
    }

    // 4. IKSS check (supports both bare dateKey and scoped `${groupKey}__day_${N}` / metadata dateStr)
    const ikssPostEntries = Object.entries(ikssData?.dailyPosts || {}).filter(
      ([k, v]) =>
        Boolean(v) &&
        (k === dateKey ||
          k.includes(dateKey) ||
          v?.dateStr === dateKey ||
          (dayNumber > 0 && (k.endsWith(`__day_${dayNumber}`) || k === `day_${dayNumber}`)))
    );
    const ikssOvEntries = Object.entries(ikssData?.dayOverrides || {}).filter(
      ([k, v]) =>
        Boolean(v) &&
        (k === dateKey ||
          k.includes(dateKey) ||
          v?.dateStr === dateKey ||
          v?.tanggal === dateKey ||
          (dayNumber > 0 && (k.endsWith(`__day_${dayNumber}`) || k === `day_${dayNumber}`)))
    );
    if (ikssPostEntries.length > 0 || ikssOvEntries.length > 0) {
      sections.push("IKSS");
      estimatedBytes += safeByteLen(ikssPostEntries) + safeByteLen(ikssOvEntries);
    }

    // 5. SOP check (supports both bare dateKey and plan/category-scoped `${planId}__${dateKey}`)
    const collectSopSlices = (map: Record<string, unknown> | undefined) => {
      if (!map) return [];
      return Object.entries(map)
        .filter(([k, v]) => Boolean(v) && (k === dateKey || k.endsWith(`__${dateKey}`)))
        .map(([, v]) => v);
    };
    const sopDaySlices = [
      ...collectSopSlices(sopData?.organoleptikByDate),
      ...collectSopSlices(sopData?.pemorsianByDate),
      ...collectSopSlices(sopData?.sampelByDate),
      ...collectSopSlices(sopData?.penyimpananByDate),
      ...collectSopSlices(sopData?.suhuMasakByDate),
      ...collectSopSlices(sopData?.suhuOmprengByDate),
      ...collectSopSlices(sopData?.pendinginanByDate),
    ];
    const sopLockedForDate = Boolean(
      lockedDatesByPanel?.sop?.includes(dateKey) ||
        (dayNumber > 0 && lockedDatesByPanel?.sop?.includes(`day_${dayNumber}`))
    );
    if (sopDaySlices.length > 0 || sopLockedForDate) {
      sections.push("SOP");
      estimatedBytes += safeByteLen(sopDaySlices);
    }

    const syncEntry = dateSyncMap?.[dateKey];
    const modMs = syncEntry?.lastModifiedMs || 0;
    const priMs = syncEntry?.lastPrimarySavedMs || 0;
    const bakMs = syncEntry?.lastBackupSavedMs || 0;
    const hasPending = modMs > 0 && modMs > Math.max(priMs, bakMs);

    let status: DateRowStatusSummary["status"] = "empty";
    if (hasPending) {
      status = "pending_update";
    } else if (priMs > 0 && (!quotaCooldownActive || priMs >= bakMs)) {
      status = "primary_synced";
    } else if (bakMs > 0) {
      status = "backup_saved";
    } else if (sections.length > 0) {
      status = quotaCooldownActive ? "backup_saved" : "primary_synced";
    }

    return {
      dayNumber,
      dateKey,
      formattedDate: formatShortIndonesianDate(dateKey),
      sections:
        sections.length > 0
          ? sections
          : syncEntry?.updatedSections && syncEntry.updatedSections.length > 0
          ? syncEntry.updatedSections
          : [],
      estimatedBytes,
      status,
      lastModifiedMs: modMs || undefined,
      lastPrimarySavedMs: priMs || undefined,
      lastBackupSavedMs: bakMs || undefined,
    };
  });
};
