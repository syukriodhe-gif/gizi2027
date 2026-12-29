/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  EMPTY_SASARAN_LIST,
  normalizeHarianPM,
} from "../initialData";
import {
  FoodCostDay,
  HariPM,
  IkssDailyPostMeta,
  IkssDataState,
  IkssDayOverride,
  MasterMenu,
  MasterMenuPlan,
} from "../types";
import {
  composeMenuName,
  ensureMasterMenuPlans,
  hasMenuItemContent,
  isDateLockedInList,
} from "./menuSchedule";

export const isIsoDateString = (val: unknown): val is string =>
  typeof val === "string" && /^\d{4}-\d{2}-\d{2}$/.test(val.trim());

export const isHariPmPopulated = (day: HariPM | undefined | null): boolean => {
  if (!day || typeof day !== "object") return false;
  const hasSasaran = Array.isArray(day.sasaran)
    ? day.sasaran.some(
        (s) =>
          (Number(s.porsiKecil) || 0) > 0 ||
          (Number(s.porsiBesar) || 0) > 0 ||
          (Number(s.alergiKecil) || 0) > 0 ||
          (Number(s.alergiBesar) || 0) > 0
      )
    : false;
  const hasUraian = Array.isArray(day.uraian) && day.uraian.length > 0;
  return hasSasaran || hasUraian;
};

export const isFoodCostDayPopulated = (fc: FoodCostDay | undefined | null): boolean => {
  if (!fc || typeof fc !== "object") return false;
  if (Array.isArray(fc.porsiBesarBahan) && fc.porsiBesarBahan.length > 0) return true;
  if (Array.isArray(fc.porsiKecilBahan) && fc.porsiKecilBahan.length > 0) return true;
  if (
    Array.isArray(fc.categoryEntries) &&
    fc.categoryEntries.some(
      (ce) =>
        (Array.isArray(ce.bahanList) && ce.bahanList.length > 0) ||
        Boolean(ce.customMenuName && ce.customMenuName.trim())
    )
  ) {
    return true;
  }
  if (Boolean(fc.namaMenu && fc.namaMenu.trim())) return true;
  if (fc.customPmBesarCount !== undefined || fc.customPmKecilCount !== undefined) return true;
  return false;
};

export const createEmptyHariPM = (hariKe: number, tanggal?: string): HariPM => ({
  hariKe,
  ...(tanggal && isIsoDateString(tanggal) ? { tanggal: tanggal.trim() } : {}),
  sasaran: EMPTY_SASARAN_LIST.map((s) => ({ ...s })),
  uraian: [],
});

const cloneHariPMForDate = (day: HariPM, hariKe: number, dateStr?: string): HariPM => {
  const norm = normalizeHarianPM([{ ...day, hariKe }])[0];
  return {
    ...norm,
    hariKe,
    ...(dateStr && isIsoDateString(dateStr) ? { tanggal: dateStr.trim() } : {}),
    sasaran: (norm.sasaran || []).map((s) => ({ ...s })),
    uraian: (norm.uraian || []).map((u) => ({ ...u })),
  };
};

const cloneFoodCostDayForDate = (fc: FoodCostDay, hariKe: number, dateStr?: string): FoodCostDay => ({
  ...fc,
  hariKe,
  ...(dateStr && isIsoDateString(dateStr) ? { tanggal: dateStr.trim() } : {}),
  porsiBesarBahan: (fc.porsiBesarBahan || []).map((b) => ({ ...b })),
  porsiKecilBahan: (fc.porsiKecilBahan || []).map((b) => ({ ...b })),
  ...(Array.isArray(fc.categoryEntries)
    ? {
        categoryEntries: fc.categoryEntries.map((ce) => ({
          ...ce,
          sasaranIds: [...(ce.sasaranIds || [])],
          bahanList: (ce.bahanList || []).map((b) => ({ ...b })),
        })),
      }
    : {}),
});

/**
 * Snapshot active harianPM rows into the persistent date-keyed pool (`YYYY-MM-DD -> HariPM`).
 */
export const snapshotHarianPmToPool = (
  pool: Record<string, HariPM> | undefined,
  days: HariPM[],
  dates: string[],
  lockedPmKeys?: string[],
  options?: { allowDeleteEmpty?: boolean }
): Record<string, HariPM> => {
  const nextPool: Record<string, HariPM> = { ...(pool || {}) };
  const allowDeleteEmpty = Boolean(options?.allowDeleteEmpty);

  const cleanDates = (dates || []).map((d) => (typeof d === "string" ? d.trim() : ""));
  cleanDates.forEach((dStr, idx) => {
    if (!isIsoDateString(dStr)) return;
    const dayNum = idx + 1;
    const dayObj = days.find((d) => Number(d.hariKe) === dayNum) || days[idx];
    const belongsToThisDate =
      dayObj && (!isIsoDateString(dayObj.tanggal) || dayObj.tanggal.trim() === dStr);
    const isLocked = isDateLockedInList(lockedPmKeys, cleanDates, dayNum);

    if (belongsToThisDate && isHariPmPopulated(dayObj)) {
      nextPool[dStr] = cloneHariPMForDate(dayObj, dayNum, dStr);
    } else if (
      allowDeleteEmpty &&
      !isLocked &&
      belongsToThisDate &&
      dayObj &&
      isIsoDateString(dayObj.tanggal) &&
      dayObj.tanggal.trim() === dStr &&
      !isHariPmPopulated(dayObj)
    ) {
      delete nextPool[dStr];
    }
  });

  // Also preserve any day entries that carry an explicit ISO tanggal outside the current index mapping
  days.forEach((d) => {
    if (isIsoDateString(d?.tanggal) && isHariPmPopulated(d)) {
      const dKey = d.tanggal.trim();
      nextPool[dKey] = cloneHariPMForDate(d, Number(d.hariKe) || 1, dKey);
    }
  });

  return nextPool;
};

/**
 * Backfill active harianPM rows from `pool` when active array missed populated dates during load.
 */
export const hydrateActiveHarianPmFromPool = (
  pool: Record<string, HariPM> | undefined,
  days: HariPM[],
  dates: string[]
): HariPM[] => {
  const cleanDates = (dates || []).map((d) => (typeof d === "string" ? d.trim() : ""));
  const baseDays = normalizeHarianPM(days);
  if (!pool || cleanDates.length === 0) return baseDays;

  const targetCount = Math.max(baseDays.length, cleanDates.length);
  const nextDays: HariPM[] = [];
  let changed = false;

  for (let idx = 0; idx < targetCount; idx++) {
    const dayNum = idx + 1;
    const targetDate = cleanDates[idx] || "";
    const existing = baseDays.find((d) => Number(d.hariKe) === dayNum) || baseDays[idx];
    const poolDay = isIsoDateString(targetDate) ? pool[targetDate] : undefined;

    if (existing && isHariPmPopulated(existing)) {
      nextDays.push(
        isIsoDateString(targetDate) && !isIsoDateString(existing.tanggal)
          ? { ...existing, tanggal: targetDate }
          : existing
      );
    } else if (poolDay && isHariPmPopulated(poolDay)) {
      nextDays.push(cloneHariPMForDate(poolDay, dayNum, targetDate));
      changed = true;
    } else if (existing) {
      nextDays.push(existing);
    } else {
      nextDays.push(createEmptyHariPM(dayNum, isIsoDateString(targetDate) ? targetDate : undefined));
    }
  }

  return changed ? normalizeHarianPM(nextDays) : baseDays;
};

/**
 * Rebuild active harianPM strictly aligned with `nextDates`.
 * Unseen dates always open with fresh zeroed counts; previously planned dates restore automatically.
 */
export const rebuildHarianPmForDates = (
  pool: Record<string, HariPM> | undefined,
  prevDays: HariPM[],
  prevDates: string[],
  nextDates: string[],
  lockedPmKeys?: string[]
): { nextPool: Record<string, HariPM>; nextDays: HariPM[] } => {
  const nextPool = snapshotHarianPmToPool(pool, prevDays, prevDates, lockedPmKeys, {
    allowDeleteEmpty: false,
  });
  const cleanNext = (nextDates || []).map((d) => (typeof d === "string" ? d.trim() : ""));
  const targetCount = Math.max(cleanNext.length, 1);

  const nextDays: HariPM[] = [];
  for (let idx = 0; idx < targetCount; idx++) {
    const dayNum = idx + 1;
    const targetDate = cleanNext[idx] || "";
    const savedForDate = isIsoDateString(targetDate) ? nextPool[targetDate] : undefined;
    if (savedForDate && isHariPmPopulated(savedForDate)) {
      nextDays.push(cloneHariPMForDate(savedForDate, dayNum, targetDate));
    } else {
      nextDays.push(createEmptyHariPM(dayNum, isIsoDateString(targetDate) ? targetDate : undefined));
    }
  }

  return {
    nextPool,
    nextDays: normalizeHarianPM(nextDays),
  };
};

/**
 * Snapshot active FoodCostDay records into the persistent date-keyed pool (`YYYY-MM-DD -> FoodCostDay[]`).
 */
export const snapshotFoodCostToPool = (
  pool: Record<string, FoodCostDay[]> | undefined,
  foodCostDays: FoodCostDay[],
  dates: string[],
  lockedFoodCostKeys?: string[],
  options?: { allowDeleteEmpty?: boolean }
): Record<string, FoodCostDay[]> => {
  const allowDeleteEmpty = Boolean(options?.allowDeleteEmpty);
  const nextPool: Record<string, FoodCostDay[]> = {};
  if (pool) {
    Object.keys(pool).forEach((k) => {
      if (isIsoDateString(k) && Array.isArray(pool[k]) && pool[k].length > 0) {
        nextPool[k] = pool[k];
      }
    });
  }

  const cleanDates = (dates || []).map((d) => (typeof d === "string" ? d.trim() : ""));
  const groupedByDate: Record<string, FoodCostDay[]> = {};

  (foodCostDays || []).forEach((fc) => {
    if (!fc) return;
    let canonicalDate = isIsoDateString(fc.tanggal) ? fc.tanggal.trim() : "";
    if (!canonicalDate) {
      const idx = Math.max(0, (Number(fc.hariKe) || 1) - 1);
      const fromDates = cleanDates[idx] || "";
      if (isIsoDateString(fromDates)) canonicalDate = fromDates;
    }
    if (!isIsoDateString(canonicalDate)) return;
    if (!groupedByDate[canonicalDate]) groupedByDate[canonicalDate] = [];
    groupedByDate[canonicalDate].push(fc);
  });

  // Update dates belonging to the active date window
  cleanDates.forEach((dStr, idx) => {
    if (!isIsoDateString(dStr)) return;
    const dayNum = idx + 1;
    const recordsForDate = groupedByDate[dStr] || [];
    const records = recordsForDate.filter(isFoodCostDayPopulated);
    const isLocked = isDateLockedInList(lockedFoodCostKeys, cleanDates, dayNum);
    if (records.length > 0) {
      nextPool[dStr] = records.map((fc) => cloneFoodCostDayForDate(fc, dayNum, dStr));
    } else if (allowDeleteEmpty && !isLocked && recordsForDate.length > 0) {
      // Only clear a date if the user explicitly had FoodCostDay rows for that exact date and emptied them
      delete nextPool[dStr];
    }
  });

  // Preserve any explicitly-dated records outside the active window
  Object.keys(groupedByDate).forEach((dKey) => {
    if (cleanDates.includes(dKey)) return;
    const records = (groupedByDate[dKey] || []).filter(isFoodCostDayPopulated);
    if (records.length > 0) {
      nextPool[dKey] = records.map((fc) => cloneFoodCostDayForDate(fc, Number(fc.hariKe) || 1, dKey));
    }
  });

  return nextPool;
};

/**
 * Backfill missing active FoodCostDay entries for `dates` from `pool` when Cloud active doc lagged behind pool.
 */
export const hydrateActiveFoodCostFromPool = (
  pool: Record<string, FoodCostDay[]> | undefined,
  foodCostDays: FoodCostDay[],
  dates: string[]
): FoodCostDay[] => {
  const cleanDates = (dates || []).map((d) => (typeof d === "string" ? d.trim() : ""));
  const baseList = Array.isArray(foodCostDays) ? [...foodCostDays] : [];
  if (!pool || cleanDates.length === 0) return baseList;

  let changed = false;
  cleanDates.forEach((dStr, idx) => {
    if (!isIsoDateString(dStr)) return;
    const dayNum = idx + 1;
    const poolRows = (pool[dStr] || []).filter(isFoodCostDayPopulated);
    if (poolRows.length === 0) return;

    const alreadyHasActive = baseList.some((fc) => {
      if (!isFoodCostDayPopulated(fc)) return false;
      const fcDate = isIsoDateString(fc.tanggal) ? fc.tanggal.trim() : "";
      if (fcDate) return fcDate === dStr;
      return Number(fc.hariKe) === dayNum;
    });

    if (!alreadyHasActive) {
      poolRows.forEach((fc) => {
        baseList.push(cloneFoodCostDayForDate(fc, dayNum, dStr));
      });
      changed = true;
    }
  });

  return changed ? baseList : foodCostDays;
};

const resolveSyncedMenuNameFromPlans = (
  fc: FoodCostDay,
  plans: MasterMenuPlan[],
  dayIdx: number
): string | undefined => {
  if (fc.isCustomNamaMenu || plans.length === 0) return undefined;
  const byPlanId = fc.masterMenuPlanId
    ? plans.find((p) => p.id === fc.masterMenuPlanId)
    : undefined;
  const matched =
    byPlanId ||
    plans.find((p) => {
      const jenisLower = (fc.jenisMenu || "").toLowerCase();
      if (jenisLower.includes("alergi")) return p.dietType === "Alergi";
      if (fc.jenisMenu === "MP-ASI") return p.dietType === "MP-ASI";
      if (jenisLower.startsWith("3b")) {
        return (
          p.dietType === "Standar" &&
          Array.isArray(p.sasaranIds) &&
          p.sasaranIds.some((id) =>
            ["anak_balita", "anak_balita_13_59", "ibu_hamil", "ibu_menyusui"].includes(id)
          )
        );
      }
      return p.dietType === "Standar";
    });
  if (!matched) return undefined;
  const item = matched.days?.[dayIdx];
  if (!item || !hasMenuItemContent(item)) return undefined;
  const composed = composeMenuName(item);
  return composed.trim() ? composed : undefined;
};

/**
 * Rebuild active foodCostDays strictly aligned with `nextDates`.
 * New/unplanned months produce zero stale FoodCostDay records; returning to a saved month restores everything.
 */
export const rebuildFoodCostForDates = (
  pool: Record<string, FoodCostDay[]> | undefined,
  prevDays: FoodCostDay[],
  prevDates: string[],
  nextDates: string[],
  remappedMenu?: MasterMenu,
  lockedFoodCostKeys?: string[]
): { nextPool: Record<string, FoodCostDay[]>; nextDays: FoodCostDay[] } => {
  const nextPool = snapshotFoodCostToPool(pool, prevDays, prevDates, lockedFoodCostKeys, {
    allowDeleteEmpty: false,
  });
  const cleanNext = (nextDates || []).map((d) => (typeof d === "string" ? d.trim() : ""));
  const plans = remappedMenu
    ? ensureMasterMenuPlans(remappedMenu, cleanNext).plans || []
    : [];

  const nextDays: FoodCostDay[] = [];
  for (let idx = 0; idx < cleanNext.length; idx++) {
    const dayNum = idx + 1;
    const targetDate = cleanNext[idx] || "";
    if (!isIsoDateString(targetDate)) continue;
    const savedList = nextPool[targetDate];
    if (!Array.isArray(savedList) || savedList.length === 0) continue;

    const isLocked = isDateLockedInList(lockedFoodCostKeys, cleanNext, dayNum);
    savedList.forEach((fc) => {
      const cloned = cloneFoodCostDayForDate(fc, dayNum, targetDate);
      if (!isLocked) {
        const syncedName = resolveSyncedMenuNameFromPlans(cloned, plans, idx);
        if (syncedName !== undefined) {
          cloned.namaMenu = syncedName;
        }
      }
      nextDays.push(cloned);
    });
  }

  return { nextPool, nextDays };
};

/**
 * Migrate any legacy day-index IKSS keys (`__day_X`, `day_X`, or bare `X`) to their
 * corresponding ISO date keys (`__date_YYYY-MM-DD`) before switching calendar periods so
 * old months' manual overrides/posts/photos stay tied to their original dates and never bleed.
 */
export const migrateLegacyIkssKeysToDate = (
  prev: IkssDataState,
  prevDates: string[]
): IkssDataState => {
  const cleanPrev = (prevDates || []).map((d) => (typeof d === "string" ? d.trim() : ""));
  let changed = false;
  const nextState: IkssDataState = {
    ...prev,
    photos: { ...(prev.photos || {}) },
  };

  if (prev.customDayCount !== undefined) {
    delete nextState.customDayCount;
    changed = true;
  }
  if (
    prev.worksheetConfigs &&
    prev.worksheetConfigs.some((c) => c.customDayCount !== undefined)
  ) {
    nextState.worksheetConfigs = prev.worksheetConfigs.map((cfg) => {
      if (cfg.customDayCount === undefined) return cfg;
      const copy = { ...cfg };
      delete copy.customDayCount;
      return copy;
    });
    changed = true;
  }

  const getDateForDayNum = (dayNum: number): string => {
    if (!Number.isFinite(dayNum) || dayNum < 1) return "";
    const raw = cleanPrev[dayNum - 1] || "";
    return isIsoDateString(raw) ? raw : "";
  };

  // 1. Migrate legacy dayOverrides (`group__day_X` -> `group__date_YYYY-MM-DD`)
  if (prev.dayOverrides && Object.keys(prev.dayOverrides).length > 0) {
    const nextOverrides: Record<string, IkssDayOverride> = {};
    Object.keys(prev.dayOverrides).forEach((k) => {
      const ov = prev.dayOverrides?.[k];
      if (!ov) return;
      const groupDayMatch = k.match(/^(.+)__day_(\d+)$/);
      const bareDayMatch = !groupDayMatch ? k.match(/^(\d+)$/) : null;
      if (groupDayMatch) {
        const groupPrefix = groupDayMatch[1];
        const dNum = Number(groupDayMatch[2]);
        const targetDate = isIsoDateString(ov.dateStr) ? ov.dateStr : getDateForDayNum(dNum);
        if (targetDate) {
          const dateKey = `${groupPrefix}__date_${targetDate}`;
          const cleanedOv: IkssDayOverride = { ...ov, dateStr: targetDate };
          delete cleanedOv.tanggal;
          const remaining = Object.keys(cleanedOv).filter(
            (f) => f !== "updatedAt" && f !== "dateStr"
          );
          if (remaining.length > 0) {
            nextOverrides[dateKey] = {
              ...cleanedOv,
              ...(nextOverrides[dateKey] || {}),
              dateStr: targetDate,
            };
          }
          changed = true;
          return;
        }
      } else if (bareDayMatch) {
        const dNum = Number(bareDayMatch[1]);
        const targetDate = isIsoDateString(ov.dateStr) ? ov.dateStr : getDateForDayNum(dNum);
        if (targetDate) {
          const dateKey = `default__date_${targetDate}`;
          nextOverrides[dateKey] = {
            ...ov,
            ...(nextOverrides[dateKey] || {}),
            dateStr: targetDate,
          };
          changed = true;
          return;
        }
      }
      nextOverrides[k] = ov;
    });
    if (Object.keys(nextOverrides).length === 0) {
      delete nextState.dayOverrides;
    } else {
      nextState.dayOverrides = nextOverrides;
    }
  }

  // 2. Migrate legacy dailyPosts (`group__day_X` -> `group__date_YYYY-MM-DD`)
  if (prev.dailyPosts && Object.keys(prev.dailyPosts).length > 0) {
    const nextPosts: Record<string, IkssDailyPostMeta> = {};
    Object.keys(prev.dailyPosts).forEach((k) => {
      const post = prev.dailyPosts?.[k];
      if (!post) return;
      const groupDayMatch = k.match(/^(.+)__day_(\d+)$/);
      const legacyDayMatch = !groupDayMatch ? k.match(/^day_(\d+)$/) : null;
      if (groupDayMatch) {
        const groupPrefix = groupDayMatch[1];
        const dNum = Number(groupDayMatch[2]);
        const targetDate = isIsoDateString(post.dateStr) ? post.dateStr : getDateForDayNum(dNum);
        if (targetDate) {
          const dateKey = `${groupPrefix}__date_${targetDate}`;
          if (!nextPosts[dateKey]) {
            nextPosts[dateKey] = { ...post, dateStr: targetDate };
          }
          changed = true;
          return;
        }
      } else if (legacyDayMatch) {
        const dNum = Number(legacyDayMatch[1]);
        const targetDate = isIsoDateString(post.dateStr) ? post.dateStr : getDateForDayNum(dNum);
        if (targetDate && !post.dateStr) {
          nextPosts[k] = { ...post, dateStr: targetDate };
          changed = true;
          return;
        }
      }
      nextPosts[k] = post;
    });
    nextState.dailyPosts = nextPosts;
  }

  // 3. Migrate legacy inline photos (`group__day_X` -> `group__date_YYYY-MM-DD`)
  if (prev.photos && Object.keys(prev.photos).length > 0) {
    const nextPhotos: Record<string, string> = {};
    Object.keys(prev.photos).forEach((k) => {
      const val = prev.photos[k];
      if (!val) return;
      const groupDayMatch = k.match(/^(.+)__day_(\d+)$/);
      if (groupDayMatch) {
        const groupPrefix = groupDayMatch[1];
        const dNum = Number(groupDayMatch[2]);
        const linkedDate = prev.dailyPosts?.[k]?.dateStr;
        const targetDate = isIsoDateString(linkedDate) ? linkedDate : getDateForDayNum(dNum);
        if (targetDate) {
          const dateKey = `${groupPrefix}__date_${targetDate}`;
          if (!nextPhotos[dateKey]) nextPhotos[dateKey] = val;
          changed = true;
          return;
        }
      }
      nextPhotos[k] = val;
    });
    nextState.photos = nextPhotos;
  }

  return changed ? nextState : prev;
};
