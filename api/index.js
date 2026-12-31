// server.ts
import "dotenv/config";
import express from "express";
import cookieParser from "cookie-parser";
import nodemailer from "nodemailer";
import crypto3 from "node:crypto";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

// src/lib/storagePartitions.ts
var ISO_DATE_CAPTURE_REGEX = /(\d{4}-\d{2}-\d{2})/;
var DAY_INDEX_CAPTURE_REGEX = /(?:^|__)day_(\d+)(?:__|$)/;
var isIsoDate = (val) => typeof val === "string" && /^\d{4}-\d{2}-\d{2}$/.test(val.trim());
var fnv1aHex = (input) => {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
};
var sanitizePartitionId = (raw, maxLen = 104) => {
  const cleaned = String(raw || "").trim().replace(/[^a-zA-Z0-9_\-]+/g, "_").replace(/^_+|_+$/g, "");
  if (!cleaned) return `part_${fnv1aHex(String(raw || "empty"))}`;
  if (cleaned.length <= maxLen) return cleaned;
  const hash = fnv1aHex(raw);
  return `${cleaned.slice(0, Math.max(16, maxLen - 9))}_${hash}`;
};
var buildDatePanelPartitionId = (dateKey, panel) => sanitizePartitionId(`pdate_${dateKey}__${panel}`);
var buildDatePanelRelativePath = (dateKey, panel) => `dates/${dateKey}/${panel}.json`;
var extractIsoDateFromKeyOrValue = (key, val, plannedDates) => {
  if (val && typeof val === "object") {
    const candidateStr = typeof val.dateStr === "string" && val.dateStr.trim() || typeof val.tanggal === "string" && val.tanggal.trim() || "";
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
var isHariPmDayNonEmpty = (day) => {
  if (!day || typeof day !== "object") return false;
  if (Array.isArray(day.uraian) && day.uraian.length > 0) return true;
  if (Array.isArray(day.sasaran) && day.sasaran.some(
    (s) => (Number(s?.porsiKecil) || 0) > 0 || (Number(s?.porsiBesar) || 0) > 0 || (Number(s?.alergiKecil) || 0) > 0 || (Number(s?.alergiBesar) || 0) > 0
  )) {
    return true;
  }
  return false;
};
var isMenuDayNonEmpty = (d) => {
  if (!d || typeof d !== "object") return false;
  return Boolean(
    typeof d.namaMenu === "string" && d.namaMenu.trim() || typeof d.karbohidrat === "string" && d.karbohidrat.trim() || typeof d.laukHewani === "string" && d.laukHewani.trim() || typeof d.laukNabati === "string" && d.laukNabati.trim() || typeof d.sayur === "string" && d.sayur.trim() || typeof d.buah === "string" && d.buah.trim() || typeof d.susu === "string" && d.susu.trim() || typeof d.buahSusu === "string" && d.buahSusu.trim() || typeof d.snack === "string" && d.snack.trim() || Array.isArray(d.bahanList) && d.bahanList.length > 0
  );
};
var isFoodCostDayNonEmpty = (fc) => {
  if (!fc || typeof fc !== "object") return false;
  if (Array.isArray(fc.porsiBesarBahan) && fc.porsiBesarBahan.length > 0) return true;
  if (Array.isArray(fc.porsiKecilBahan) && fc.porsiKecilBahan.length > 0) return true;
  if (Array.isArray(fc.categoryEntries) && fc.categoryEntries.some(
    (ce) => Array.isArray(ce?.bahanList) && ce.bahanList.length > 0 || Boolean(ce?.customMenuName && ce.customMenuName.trim()) || Boolean(ce?.kriteriaPm && ce.kriteriaPm.trim()) || ce?.customPmCount !== void 0 || ce?.bufferPct !== void 0 || Boolean(ce?.akgMode && ce.akgMode.trim()) || Boolean(ce?.akgType && ce.akgType.trim()) || Boolean(ce?.customAkgValues && Object.keys(ce.customAkgValues).length > 0) || Boolean(ce?.nutrientModes && Object.keys(ce.nutrientModes).length > 0)
  )) {
    return true;
  }
  if (typeof fc.namaMenu === "string" && fc.namaMenu.trim()) return true;
  if (fc.isCustomNamaMenu) return true;
  if (fc.customPmBesarCount !== void 0 || fc.customPmKecilCount !== void 0) return true;
  if (fc.bumbuPct !== void 0) return true;
  if (fc.bufferPct !== void 0 && fc.bufferPct !== 2.5) return true;
  if (fc.activeMode === "kategori") return true;
  return false;
};
var SOP_BY_DATE_MAP_KEYS = [
  "organoleptikByDate",
  "pemorsianByDate",
  "sampelByDate",
  "penyimpananByDate",
  "suhuMasakByDate",
  "suhuOmprengByDate",
  "pendinginanByDate"
];
var extractWorkspacePartitions = (workspace) => {
  const ws = workspace || {};
  const plannedDates = Array.isArray(ws.profile?.periodeDates) ? ws.profile.periodeDates.map((d) => typeof d === "string" ? d.trim() : "") : [];
  const partitions = [];
  const dateBuckets = /* @__PURE__ */ new Map();
  const ensureDateBucket = (dateKey, panel) => {
    const key = `${dateKey}::${panel}`;
    let bucket = dateBuckets.get(key);
    if (!bucket) {
      bucket = { dateKey };
      dateBuckets.set(key, bucket);
    }
    return bucket;
  };
  const hasSppgBase = ws.profile !== void 0 || ws.kopLine1 !== void 0 || ws.kopLine2 !== void 0 || ws.kopLine3 !== void 0 || ws.kopLine4 !== void 0 || ws.leftLogoCrop !== void 0 || ws.rightLogoCrop !== void 0 || ws.paperSize !== void 0 || ws.kopConfig !== void 0;
  if (hasSppgBase) {
    partitions.push({
      partitionId: "panel_sppg",
      panel: "sppg",
      kind: "panel_base",
      relativePath: "panels/sppg.json",
      data: {
        ...ws.profile !== void 0 ? { profile: ws.profile } : {},
        ...ws.kopLine1 !== void 0 ? { kopLine1: ws.kopLine1 } : {},
        ...ws.kopLine2 !== void 0 ? { kopLine2: ws.kopLine2 } : {},
        ...ws.kopLine3 !== void 0 ? { kopLine3: ws.kopLine3 } : {},
        ...ws.kopLine4 !== void 0 ? { kopLine4: ws.kopLine4 } : {},
        ...ws.leftLogoCrop !== void 0 ? { leftLogoCrop: ws.leftLogoCrop } : {},
        ...ws.rightLogoCrop !== void 0 ? { rightLogoCrop: ws.rightLogoCrop } : {},
        ...ws.paperSize !== void 0 ? { paperSize: ws.paperSize } : {},
        ...ws.kopConfig !== void 0 ? { kopConfig: ws.kopConfig } : {}
      }
    });
  }
  if (ws.kopLeftLogo !== void 0 || ws.kopRightLogo !== void 0) {
    partitions.push({
      partitionId: "panel_sppg_logos",
      panel: "sppg",
      kind: "panel_base",
      relativePath: "panels/sppg_logos.json",
      data: {
        kopLeftLogo: ws.kopLeftLogo || "",
        kopRightLogo: ws.kopRightLogo || ""
      }
    });
  }
  const unmappedHarianPM = [];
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
      const dk = isIsoDate(day.tanggal) ? day.tanggal.trim() : isIsoDate(plannedDates[dayIdx]) ? plannedDates[dayIdx] : "";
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
  if (ws.sekolah !== void 0 || ws.tigab !== void 0 || ws.pmSettings !== void 0 || ws.harianPM !== void 0 || unmappedHarianPM.length > 0) {
    partitions.push({
      partitionId: "panel_penerima_base",
      panel: "penerima",
      kind: "panel_base",
      relativePath: "panels/penerima_base.json",
      data: {
        ...ws.sekolah !== void 0 ? { sekolah: ws.sekolah } : {},
        ...ws.tigab !== void 0 ? { tigab: ws.tigab } : {},
        ...ws.pmSettings !== void 0 ? { pmSettings: ws.pmSettings } : {},
        harianPmCount: Array.isArray(ws.harianPM) ? ws.harianPM.length : 0,
        ...unmappedHarianPM.length > 0 ? { unmappedHarianPM } : {}
      }
    });
  }
  if (ws.menu && typeof ws.menu === "object") {
    const plansMeta = [];
    for (const plan of ws.menu.plans || []) {
      if (!plan || !plan.id) continue;
      const unmappedDays = [];
      const unmappedDaysByDate = {};
      const unmappedSasaranIdsByDate = {};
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
        plan.days.forEach((d, idx) => {
          if (!d) return;
          const dk = isIsoDate(d?.tanggal) ? d.tanggal.trim() : isIsoDate(plannedDates[idx]) ? plannedDates[idx] : "";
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
      } = plan;
      plansMeta.push({
        ...restPlan,
        daysCount: Array.isArray(plan.days) ? plan.days.length : 0,
        ...unmappedDays.length > 0 ? { unmappedDays } : {},
        ...Object.keys(unmappedDaysByDate).length > 0 ? { unmappedDaysByDate } : {},
        ...Object.keys(unmappedSasaranIdsByDate).length > 0 ? { unmappedSasaranIdsByDate } : {}
      });
    }
    const { plans: _allPlans, ...restMenu } = ws.menu;
    partitions.push({
      partitionId: "panel_menu_base",
      panel: "menu",
      kind: "panel_base",
      relativePath: "panels/menu_base.json",
      data: {
        ...restMenu,
        plansMeta
      }
    });
  }
  const unmappedFoodCostDays = [];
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
      const dk = isIsoDate(fc.tanggal) ? fc.tanggal.trim() : isIsoDate(plannedDates[idx]) ? plannedDates[idx] : "";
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
  let foodCostExtrasBase = ws.foodCostExtras;
  if (ws.foodCostExtras && typeof ws.foodCostExtras === "object") {
    const byGroupByDate = ws.foodCostExtras.appliedConfig?.categoryGroupsByGroupByDate;
    if (byGroupByDate && typeof byGroupByDate === "object") {
      const unmappedCategoryGroupsByDate = {};
      for (const [dk, mapVal] of Object.entries(byGroupByDate)) {
        if (isIsoDate(dk)) {
          const b = ensureDateBucket(dk, "foodcost");
          b.categoryGroupsByGroup = mapVal;
        } else {
          unmappedCategoryGroupsByDate[dk] = mapVal;
        }
      }
      const { categoryGroupsByGroupByDate: _stripped, ...restApplied } = ws.foodCostExtras.appliedConfig || {};
      foodCostExtrasBase = {
        ...ws.foodCostExtras,
        appliedConfig: {
          ...restApplied,
          ...Object.keys(unmappedCategoryGroupsByDate).length > 0 ? { categoryGroupsByGroupByDate: unmappedCategoryGroupsByDate } : {}
        }
      };
    }
  }
  if (ws.bumbuPct !== void 0 || foodCostExtrasBase !== void 0 || ws.foodCost !== void 0 || unmappedFoodCostDays.length > 0) {
    partitions.push({
      partitionId: "panel_foodcost_base",
      panel: "foodcost",
      kind: "panel_base",
      relativePath: "panels/foodcost_base.json",
      data: {
        ...ws.bumbuPct !== void 0 ? { bumbuPct: ws.bumbuPct } : {},
        ...foodCostExtrasBase !== void 0 ? { foodCostExtrasBase } : {},
        foodCostCount: Array.isArray(ws.foodCost) ? ws.foodCost.length : 0,
        ...unmappedFoodCostDays.length > 0 ? { unmappedFoodCostDays } : {}
      }
    });
  }
  if (ws.ikssData && typeof ws.ikssData === "object") {
    const unmappedDayOverrides = {};
    const unmappedDailyPosts = {};
    const unmappedPhotos = {};
    const resolvedDateByKey = /* @__PURE__ */ new Map();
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
    } = ws.ikssData;
    partitions.push({
      partitionId: "panel_ikss_base",
      panel: "ikss",
      kind: "panel_base",
      relativePath: "panels/ikss_base.json",
      data: {
        ...restIkss,
        ...Object.keys(unmappedDayOverrides).length > 0 ? { unmappedDayOverrides } : {},
        ...Object.keys(unmappedDailyPosts).length > 0 ? { unmappedDailyPosts } : {},
        ...Object.keys(unmappedPhotos).length > 0 ? { unmappedPhotos } : {}
      }
    });
  }
  if (ws.sopData && typeof ws.sopData === "object") {
    const unmappedMaps = {};
    for (const mapKey of SOP_BY_DATE_MAP_KEYS) {
      const mapObj = ws.sopData[mapKey];
      if (!mapObj || typeof mapObj !== "object") continue;
      for (const [entryKey, entryVal] of Object.entries(mapObj)) {
        const dk = extractIsoDateFromKeyOrValue(entryKey, entryVal, plannedDates);
        if (dk) {
          const b = ensureDateBucket(dk, "sop");
          if (!b[mapKey]) b[mapKey] = {};
          b[mapKey][entryKey] = entryVal;
        } else {
          if (!unmappedMaps[mapKey]) unmappedMaps[mapKey] = {};
          unmappedMaps[mapKey][entryKey] = entryVal;
        }
      }
    }
    const restSop = {};
    for (const [k, v] of Object.entries(ws.sopData)) {
      if (!SOP_BY_DATE_MAP_KEYS.includes(k)) {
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
        ...Object.keys(unmappedMaps).length > 0 ? { unmappedMaps } : {}
      }
    });
  }
  if (ws.notaData && typeof ws.notaData === "object") {
    const unmappedSavedItemsByKey = {};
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
    const { savedItemsByKey: _sib, ...restNota } = ws.notaData;
    partitions.push({
      partitionId: "panel_nota_base",
      panel: "nota",
      kind: "panel_base",
      relativePath: "panels/nota_base.json",
      data: {
        ...restNota,
        ...Object.keys(unmappedSavedItemsByKey).length > 0 ? { unmappedSavedItemsByKey } : {}
      }
    });
  }
  if (ws.cekGiziItems !== void 0) {
    partitions.push({
      partitionId: "panel_gizi_base",
      panel: "gizi",
      kind: "panel_base",
      relativePath: "panels/gizi_base.json",
      data: {
        cekGiziItems: ws.cekGiziItems
      }
    });
  }
  if (ws.handbookCover !== void 0 && ws.handbookCover !== null) {
    partitions.push({
      partitionId: "panel_gizi_cover",
      panel: "gizi",
      kind: "panel_base",
      relativePath: "panels/gizi_cover.json",
      data: ws.handbookCover
    });
  }
  const periodPartitionIds = [];
  const docPartitionIds = [];
  const usedArsipIds = /* @__PURE__ */ new Set();
  if (Array.isArray(ws.savedPeriods)) {
    ws.savedPeriods.forEach((p, idx) => {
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
        data: p
      });
    });
  }
  if (Array.isArray(ws.docArchives)) {
    ws.docArchives.forEach((d, idx) => {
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
        data: d
      });
    });
  }
  if (ws.savedPeriods !== void 0 || ws.docArchives !== void 0) {
    partitions.push({
      partitionId: "panel_arsip_index",
      panel: "arsip",
      kind: "panel_base",
      relativePath: "panels/arsip_index.json",
      data: {
        periodPartitionIds,
        docPartitionIds
      }
    });
  }
  const sortedBucketKeys = Array.from(dateBuckets.keys()).sort();
  for (const compositeKey of sortedBucketKeys) {
    const sepIdx = compositeKey.indexOf("::");
    const dateKey = compositeKey.slice(0, sepIdx);
    const panel = compositeKey.slice(sepIdx + 2);
    const bucketData = dateBuckets.get(compositeKey);
    partitions.push({
      partitionId: buildDatePanelPartitionId(dateKey, panel),
      panel,
      kind: "panel_date",
      dateKey,
      relativePath: buildDatePanelRelativePath(dateKey, panel),
      data: bucketData
    });
  }
  return partitions;
};
var reassembleWorkspaceFromPartitions = (partitions, fallback) => {
  const result = {
    schemaVersion: fallback?.schemaVersion || 3,
    ...fallback?.uid ? { uid: fallback.uid } : {},
    ...fallback?.email ? { email: fallback.email } : {},
    updatedAtMs: Number(fallback?.updatedAtMs) || 0
  };
  const byId = /* @__PURE__ */ new Map();
  for (const p of partitions || []) {
    if (p && p.partitionId) {
      byId.set(p.partitionId, p);
    }
  }
  const sppgPart = byId.get("panel_sppg")?.data;
  if (sppgPart && typeof sppgPart === "object") {
    if (sppgPart.profile !== void 0) result.profile = sppgPart.profile;
    if (sppgPart.kopLine1 !== void 0) result.kopLine1 = sppgPart.kopLine1;
    if (sppgPart.kopLine2 !== void 0) result.kopLine2 = sppgPart.kopLine2;
    if (sppgPart.kopLine3 !== void 0) result.kopLine3 = sppgPart.kopLine3;
    if (sppgPart.kopLine4 !== void 0) result.kopLine4 = sppgPart.kopLine4;
    if (sppgPart.leftLogoCrop !== void 0) result.leftLogoCrop = sppgPart.leftLogoCrop;
    if (sppgPart.rightLogoCrop !== void 0) result.rightLogoCrop = sppgPart.rightLogoCrop;
    if (sppgPart.paperSize !== void 0) result.paperSize = sppgPart.paperSize;
    if (sppgPart.kopConfig !== void 0) result.kopConfig = sppgPart.kopConfig;
  }
  const sppgLogos = byId.get("panel_sppg_logos")?.data;
  if (sppgLogos && typeof sppgLogos === "object") {
    if (sppgLogos.kopLeftLogo !== void 0) result.kopLeftLogo = sppgLogos.kopLeftLogo;
    if (sppgLogos.kopRightLogo !== void 0) result.kopRightLogo = sppgLogos.kopRightLogo;
  }
  const plannedDates = Array.isArray(result.profile?.periodeDates) ? result.profile.periodeDates.map((d) => typeof d === "string" ? d.trim() : "") : [];
  const datePartList = (partitions || []).filter((p) => p && (p.kind === "panel_date" || String(p.partitionId || "").startsWith("pdate_"))).sort((a, b) => String(a.dateKey || a.partitionId || "").localeCompare(String(b.dateKey || b.partitionId || "")));
  const pmBase = byId.get("panel_penerima_base")?.data;
  const pmDateParts = datePartList.filter(
    (p) => p.panel === "penerima" || String(p.partitionId || "").endsWith("__penerima")
  );
  if (pmBase || pmDateParts.length > 0) {
    if (pmBase?.sekolah !== void 0) result.sekolah = pmBase.sekolah;
    if (pmBase?.tigab !== void 0) result.tigab = pmBase.tigab;
    if (pmBase?.pmSettings !== void 0) result.pmSettings = pmBase.pmSettings;
    const pool = {};
    const activeByHari = /* @__PURE__ */ new Map();
    if (Array.isArray(pmBase?.unmappedHarianPM)) {
      pmBase.unmappedHarianPM.forEach((d) => {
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
    if (activeByHari.size > 0 || pmBase && typeof pmBase.harianPmCount === "number") {
      result.harianPM = Array.from(activeByHari.values()).sort((a, b) => a.hariKe - b.hariKe);
    }
  }
  const menuBase = byId.get("panel_menu_base")?.data;
  const menuDateParts = datePartList.filter(
    (p) => p.panel === "menu" || String(p.partitionId || "").endsWith("__menu")
  );
  if (menuBase || menuDateParts.length > 0) {
    const plansMeta = Array.isArray(menuBase?.plansMeta) ? menuBase.plansMeta : [];
    const planMaps = /* @__PURE__ */ new Map();
    plansMeta.forEach((pm) => {
      if (!pm?.id) return;
      const daysByIdx = /* @__PURE__ */ new Map();
      if (Array.isArray(pm.unmappedDays)) {
        pm.unmappedDays.forEach((u) => {
          if (u && typeof u.idx === "number" && u.day) {
            daysByIdx.set(u.idx, u.day);
          }
        });
      }
      planMaps.set(pm.id, {
        meta: pm,
        daysByIdx,
        daysByDate: { ...pm.unmappedDaysByDate || {} },
        sasaranIdsByDate: { ...pm.unmappedSasaranIdsByDate || {} }
      });
    });
    menuDateParts.forEach((part) => {
      const dk = String(part.dateKey || part.data?.dateKey || "").trim();
      const byPlanId = part.data?.byPlanId;
      if (!dk || !byPlanId || typeof byPlanId !== "object") return;
      for (const [planId, pSlice] of Object.entries(byPlanId)) {
        if (!pSlice || typeof pSlice !== "object") continue;
        let holder = planMaps.get(planId);
        if (!holder) {
          holder = {
            meta: { id: planId, name: planId, daysCount: plannedDates.length },
            daysByIdx: /* @__PURE__ */ new Map(),
            daysByDate: {},
            sasaranIdsByDate: {}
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
        const days = [];
        for (let i = 0; i < maxIdx; i++) {
          const dk = plannedDates[i];
          const fromIdx = daysByIdx.get(i);
          const fromDate = dk ? daysByDate[dk] : void 0;
          days.push(
            fromIdx || fromDate || {
              hariKe: i + 1,
              ...dk ? { tanggal: dk } : {},
              namaMenu: "",
              karbohidrat: "",
              laukHewani: "",
              laukNabati: "",
              sayur: "",
              buah: "",
              susu: ""
            }
          );
        }
        return {
          ...cleanMeta,
          days,
          ...Object.keys(daysByDate).length > 0 ? { daysByDate } : {},
          ...Object.keys(sasaranIdsByDate).length > 0 ? { sasaranIdsByDate } : {}
        };
      }
    );
    const { plansMeta: _pm, ...cleanMenuRest } = menuBase || {};
    result.menu = {
      ...cleanMenuRest,
      plans: reconstructedPlans
    };
  }
  const fcBase = byId.get("panel_foodcost_base")?.data;
  const fcDateParts = datePartList.filter(
    (p) => p.panel === "foodcost" || String(p.partitionId || "").endsWith("__foodcost")
  );
  if (fcBase || fcDateParts.length > 0) {
    if (fcBase?.bumbuPct !== void 0) result.bumbuPct = fcBase.bumbuPct;
    const fcPool = {};
    const fcActive = Array.isArray(fcBase?.unmappedFoodCostDays) ? [...fcBase.unmappedFoodCostDays] : [];
    const categoryGroupsByDate = {
      ...fcBase?.foodCostExtrasBase?.appliedConfig?.categoryGroupsByGroupByDate || {}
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
          d.poolDays.forEach((item) => {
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
    if (fcActive.length > 0 || fcBase && typeof fcBase.foodCostCount === "number") {
      result.foodCost = fcActive.sort((a, b) => (a.hariKe || 0) - (b.hariKe || 0));
    }
    if (fcBase?.foodCostExtrasBase || Object.keys(categoryGroupsByDate).length > 0) {
      const baseEx = fcBase?.foodCostExtrasBase || {};
      result.foodCostExtras = {
        ...baseEx,
        ...baseEx.appliedConfig || Object.keys(categoryGroupsByDate).length > 0 ? {
          appliedConfig: {
            ...baseEx.appliedConfig || {},
            ...Object.keys(categoryGroupsByDate).length > 0 ? { categoryGroupsByGroupByDate: categoryGroupsByDate } : {}
          }
        } : {}
      };
    }
  }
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
    const dayOverrides = { ...unmappedDayOverrides };
    const dailyPosts = { ...unmappedDailyPosts };
    const photos = { ...unmappedPhotos };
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
      photos
    };
  }
  const sopBase = byId.get("panel_sop_base")?.data;
  const sopDateParts = datePartList.filter(
    (p) => p.panel === "sop" || String(p.partitionId || "").endsWith("__sop")
  );
  if (sopBase || sopDateParts.length > 0) {
    const { unmappedMaps = {}, ...restSop } = sopBase || {};
    const reconstructedSop = { ...restSop };
    for (const mapKey of SOP_BY_DATE_MAP_KEYS) {
      reconstructedSop[mapKey] = { ...unmappedMaps?.[mapKey] || {} };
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
    result.sopData = reconstructedSop;
  }
  const notaBase = byId.get("panel_nota_base")?.data;
  const notaDateParts = datePartList.filter(
    (p) => p.panel === "nota" || String(p.partitionId || "").endsWith("__nota")
  );
  if (notaBase || notaDateParts.length > 0) {
    const { unmappedSavedItemsByKey = {}, ...restNota } = notaBase || {};
    const savedItemsByKey = { ...unmappedSavedItemsByKey };
    notaDateParts.forEach((part) => {
      if (part.data?.savedItemsByKey && typeof part.data.savedItemsByKey === "object") {
        Object.assign(savedItemsByKey, part.data.savedItemsByKey);
      }
    });
    result.notaData = {
      ...restNota,
      savedItemsByKey
    };
  }
  const giziBase = byId.get("panel_gizi_base")?.data;
  if (giziBase && typeof giziBase === "object") {
    if (giziBase.cekGiziItems !== void 0) result.cekGiziItems = giziBase.cekGiziItems;
    if (giziBase.tkpi !== void 0) result.tkpi = giziBase.tkpi;
  }
  const giziCover = byId.get("panel_gizi_cover")?.data;
  if (giziCover !== void 0 && giziCover !== null) {
    result.handbookCover = giziCover;
  }
  const arsipIndex = byId.get("panel_arsip_index")?.data;
  const periodItems = /* @__PURE__ */ new Map();
  const docItems = /* @__PURE__ */ new Map();
  (partitions || []).forEach((p) => {
    if (!p?.partitionId || !p.data) return;
    if (p.partitionId.startsWith("arsip_p_")) {
      periodItems.set(p.partitionId, p.data);
    } else if (p.partitionId.startsWith("arsip_d_")) {
      docItems.set(p.partitionId, p.data);
    }
  });
  if (arsipIndex || periodItems.size > 0 || docItems.size > 0) {
    const orderedPeriodIds = Array.isArray(arsipIndex?.periodPartitionIds) ? arsipIndex.periodPartitionIds : Array.from(periodItems.keys());
    const orderedDocIds = Array.isArray(arsipIndex?.docPartitionIds) ? arsipIndex.docPartitionIds : Array.from(docItems.keys());
    const periods = [];
    const seenP = /* @__PURE__ */ new Set();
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
    const docs = [];
    const seenD = /* @__PURE__ */ new Set();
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

// server/oauthHelpers.ts
import crypto from "node:crypto";
var STATE_TTL_MS = 10 * 60 * 1e3;
var MAX_PENDING_STATES = 1e3;
var SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1e3;
var MAX_SESSIONS = 5e3;
var globalStore = globalThis;
var pendingStates = globalStore.__sisperGithubOAuthStates ??= /* @__PURE__ */ new Map();
var sessions = globalStore.__sisperGithubOAuthSessions ??= /* @__PURE__ */ new Map();
var STATE_COOKIE_NAME = "oauth_state_nonce";
var SESSION_COOKIE_NAME = "oauth_session";
function getAppUrl() {
  const raw = process.env["APP_URL"] || "http://localhost:3000";
  return raw.replace(/\/+$/, "");
}
function getExpectedOrigin() {
  try {
    return new URL(getAppUrl()).origin;
  } catch {
    return "http://localhost:3000";
  }
}
function isAllowedRequestOrigin(originHeader) {
  return Boolean(originHeader && originHeader === getExpectedOrigin());
}
function getRedirectUri(callbackPath = "/auth/callback") {
  return `${getAppUrl()}${callbackPath}`;
}
function sha256Hex(value) {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}
function createOAuthState() {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }
  const state = crypto.randomBytes(32).toString("hex");
  const nonce = crypto.randomBytes(32).toString("hex");
  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    expiresAt: now + STATE_TTL_MS
  });
  return { state, nonce };
}
function consumeOAuthState(incomingState, cookieNonce) {
  if (!incomingState || !cookieNonce) return false;
  const entry = pendingStates.get(incomingState);
  if (!entry) return false;
  pendingStates.delete(incomingState);
  if (entry.expiresAt <= Date.now()) return false;
  const expectedBuf = Buffer.from(entry.nonceHash, "utf8");
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), "utf8");
  return expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf);
}
function saveGithubSession(sessionId, accessToken, login) {
  const now = Date.now();
  for (const [key, entry] of sessions.entries()) {
    if (entry.expiresAt <= now) sessions.delete(key);
  }
  while (sessions.size >= MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (!oldestKey) break;
    sessions.delete(oldestKey);
  }
  sessions.set(sessionId, {
    accessToken,
    login,
    expiresAt: now + SESSION_TTL_MS
  });
}
function getGithubSession(sessionId) {
  if (!sessionId) return null;
  const entry = sessions.get(sessionId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    sessions.delete(sessionId);
    return null;
  }
  return { accessToken: entry.accessToken, login: entry.login };
}
function deleteGithubSession(sessionId) {
  if (sessionId) sessions.delete(sessionId);
}
function renderOAuthCallbackHtml(success, errorMessage) {
  const payload = success ? { type: "OAUTH_AUTH_SUCCESS" } : { type: "OAUTH_AUTH_ERROR", error: errorMessage || "Autentikasi GitHub gagal" };
  const safeJson = JSON.stringify(payload).replace(/</g, "\\u003c");
  const statusText = success ? "GitHub berhasil terhubung. Jendela ini akan tertutup otomatis." : "Autentikasi GitHub gagal. Anda dapat menutup jendela ini dan mencoba lagi.";
  return `<!doctype html>
<html lang="id">
  <head><meta charset="utf-8" /><title>GitHub OAuth Callback</title></head>
  <body style="font-family:system-ui,sans-serif;padding:24px;color:#0f172a;">
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;
}

// server/neonDb.ts
import crypto2 from "crypto";
import { neon } from "@neondatabase/serverless";
var NEON_PROJECT_ID = "morning-sea-40284138";
var NEON_BRANCHES_URL = `https://console.neon.tech/app/projects/${NEON_PROJECT_ID}/branches`;
var ALLOWED_PANELS = /* @__PURE__ */ new Set([
  "sppg",
  "penerima",
  "menu",
  "foodcost",
  "ikss",
  "sop",
  "nota",
  "gizi",
  "arsip"
]);
var ALLOWED_KINDS = /* @__PURE__ */ new Set([
  "panel_base",
  "panel_date",
  "panel_item",
  "chunk"
]);
var USER_DATA_TABLES = [
  "workspace_partitions",
  "sppg_profiles",
  "penerima_manfaat",
  "master_menu",
  "sandbox_gizi",
  "nilai_gizi_food_cost",
  "po_bahan",
  "menu_ikss",
  "form_sop",
  "arsip_dokumen",
  "comments"
];
var ALL_SCHEMA_TABLES = [
  "users",
  ...USER_DATA_TABLES,
  "rujukan_juknis_2025"
];
var ALLOWED_PM_UNIT = /* @__PURE__ */ new Set(["sekolah", "tiga_b", "tenaga", "sampel"]);
var ALLOWED_PM_KAT = /* @__PURE__ */ new Set([
  "tk_paud_lb",
  "sd_mi_slb",
  "smp_mts_smplb",
  "sma_smk_ma",
  "pendidik",
  "tenaga_kependidikan",
  "posyandu_3b",
  "sampel"
]);
var ALLOWED_DIET_TYPES = /* @__PURE__ */ new Set(["Standar", "Alergi", "Kering", "MP-ASI"]);
var ALLOWED_FC_TYPES = /* @__PURE__ */ new Set([
  "Basah",
  "Alergi",
  "Kering",
  "MP-ASI",
  "3B-Basah",
  "3B-Alergi",
  "3B-Kering"
]);
var ALLOWED_FC_FORMULAS = /* @__PURE__ */ new Set(["kg", "potong", "ekor", "buah", "butir"]);
var ALLOWED_SOP_SUBTABS = /* @__PURE__ */ new Set([
  "organoleptik",
  "pemorsian",
  "sampel",
  "penyimpanan",
  "suhu_masak",
  "pendinginan",
  "suhu_ompreng"
]);
var SAFE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
var ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
var MAX_PARTITION_BYTES = 95e4;
var MAX_COMMENT_LENGTH = 1e3;
var MAX_RELATIONAL_ROWS_PER_SYNC = 450;
var schemaReadyForUrl = "";
var schemaBootstrapInFlight = null;
var lastNeonMirrorAtIso = "";
var lastNeonMirrorOk = null;
var lastNeonMirrorError = "";
var lastNeonMirrorCount = 0;
var ensuredNeonUsersCache = /* @__PURE__ */ new Map();
var userSppgProfileCache = /* @__PURE__ */ new Map();
async function batchUpsertRows(sql, opts) {
  if (opts.rows.length === 0) return 0;
  const deduped = /* @__PURE__ */ new Map();
  for (const r of opts.rows) {
    deduped.set(r.key, r.values);
  }
  const uniqueRows = Array.from(deduped.values());
  const maxRows = opts.maxRowsPerBatch ?? 40;
  const maxBytes = opts.maxBytesPerBatch ?? 2e6;
  const colCount = opts.columns.length;
  const colList = opts.columns.join(", ");
  const updateList = [
    ...opts.updateColumns.map((c) => `${c} = EXCLUDED.${c}`),
    "updated_at = now()"
  ].join(", ");
  const batches = [];
  let curBatch = [];
  let curBytes = 0;
  for (const rowVals of uniqueRows) {
    let rowBytes = 64;
    for (let i = 0; i < rowVals.length; i++) {
      const v = rowVals[i];
      if (typeof v === "string") rowBytes += v.length;
      else rowBytes += 16;
    }
    if (curBatch.length > 0 && (curBatch.length >= maxRows || curBytes + rowBytes > maxBytes)) {
      batches.push(curBatch);
      curBatch = [];
      curBytes = 0;
    }
    curBatch.push(rowVals);
    curBytes += rowBytes;
  }
  if (curBatch.length > 0) batches.push(curBatch);
  for (const batch of batches) {
    const params = [];
    const valueGroups = [];
    let pIdx = 1;
    for (const rowVals of batch) {
      const placeholders = [];
      for (let c = 0; c < colCount; c++) {
        const cast = opts.casts?.[c] || "";
        placeholders.push(`$${pIdx}${cast}`);
        params.push(rowVals[c]);
        pIdx += 1;
      }
      placeholders.push("now()");
      valueGroups.push(`(${placeholders.join(",")})`);
    }
    const stmt = `INSERT INTO ${opts.table} (${colList}, updated_at) VALUES ${valueGroups.join(",")} ON CONFLICT (${opts.conflictTarget}) DO UPDATE SET ${updateList}`;
    await withNeonRetry(() => sql.query(stmt, params));
  }
  return uniqueRows.length;
}
var NEON_ENV_CANDIDATES = [
  "DATABASE_URL",
  "POSTGRES_URL",
  "NEON_DATABASE_URL",
  "DATABASE_URL_UNPOOLED",
  "POSTGRES_URL_NON_POOLING"
];
function cleanRawConnectionString(raw) {
  return String(raw || "").trim().replace(/^psql\s+/i, "").replace(/^['"]|['"]$/g, "").trim();
}
function inspectNeonConnection() {
  for (const envName of NEON_ENV_CANDIDATES) {
    const raw = cleanRawConnectionString(process.env[envName] || "");
    if (!raw) continue;
    if (/^https?:\/\//i.test(raw)) {
      return {
        configured: true,
        validFormat: false,
        sourceEnv: envName,
        host: null,
        isPooled: false,
        hasSslMode: false,
        normalizedUrl: null,
        diagnosticCode: "https_console_url",
        diagnosticMessage: `Variabel ${envName} berisi URL web (http/https). Salin string koneksi PostgreSQL berawalan postgresql:// dari tombol Connect di Neon Console.`
      };
    }
    if (/(USER:PASSWORD|YOUR_PASSWORD|YOUR_HOST|<password>|\[password\]|\[your-password\]|ISI_DISINI|REPLACE_ME)/i.test(raw)) {
      return {
        configured: true,
        validFormat: false,
        sourceEnv: envName,
        host: null,
        isPooled: false,
        hasSslMode: false,
        normalizedUrl: null,
        diagnosticCode: "placeholder_value",
        diagnosticMessage: `Variabel ${envName} masih berisi placeholder. Ganti dengan connection string asli dari Neon Console (tombol Connect).`
      };
    }
    const candidate = !/^postgres(ql)?:\/\//i.test(raw) && raw.includes("@") && raw.includes(".neon.tech") ? `postgresql://${raw}` : raw;
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
        return {
          configured: true,
          validFormat: false,
          sourceEnv: envName,
          host: null,
          isPooled: false,
          hasSslMode: false,
          normalizedUrl: null,
          diagnosticCode: "invalid_format",
          diagnosticMessage: `Format ${envName} tidak valid. Gunakan awalan postgresql:// atau postgres://.`
        };
      }
      if (!parsed.hostname || !parsed.username) {
        return {
          configured: true,
          validFormat: false,
          sourceEnv: envName,
          host: parsed.hostname || null,
          isPooled: false,
          hasSslMode: false,
          normalizedUrl: null,
          diagnosticCode: "invalid_format",
          diagnosticMessage: `Format ${envName} tidak lengkap (nama host atau user PostgreSQL kosong).`
        };
      }
      const isNeonHost = parsed.hostname.endsWith(".neon.tech");
      let hasSslMode = parsed.searchParams.has("sslmode");
      if (isNeonHost && !hasSslMode) {
        parsed.searchParams.set("sslmode", "require");
        hasSslMode = true;
      }
      return {
        configured: true,
        validFormat: true,
        sourceEnv: envName,
        host: parsed.hostname,
        isPooled: parsed.hostname.includes("-pooler"),
        hasSslMode,
        normalizedUrl: parsed.toString(),
        diagnosticCode: "ok",
        diagnosticMessage: null
      };
    } catch {
      return {
        configured: true,
        validFormat: false,
        sourceEnv: envName,
        host: null,
        isPooled: false,
        hasSslMode: false,
        normalizedUrl: null,
        diagnosticCode: "invalid_format",
        diagnosticMessage: `Format ${envName} tidak dapat diparse sebagai URL PostgreSQL. Pastikan tidak ada spasi atau tanda kutip berlebih.`
      };
    }
  }
  return {
    configured: false,
    validFormat: false,
    sourceEnv: null,
    host: null,
    isPooled: false,
    hasSslMode: false,
    normalizedUrl: null,
    diagnosticCode: "missing_env",
    diagnosticMessage: "DATABASE_URL belum dipasang di Environment Variables server (Settings \u2192 Secrets di AI Studio atau Environment Variables di Vercel)."
  };
}
function isTransientNeonError(err) {
  const msg = (err instanceof Error ? err.message : String(err || "")).toLowerCase();
  return msg.includes("fetch failed") || msg.includes("etimedout") || msg.includes("econnreset") || msg.includes("enotfound") || msg.includes("57p01") || msg.includes("terminating connection") || msg.includes("compute is starting") || msg.includes("429") || msg.includes("503") || msg.includes("502") || msg.includes("timeout");
}
async function withNeonRetry(fn, maxRetries = 2) {
  let lastErr;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt >= maxRetries || !isTransientNeonError(err)) {
        throw err;
      }
      const delayMs = attempt === 0 ? 350 : 900;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastErr;
}
var neonUserSyncQueues = /* @__PURE__ */ new Map();
function enqueueUserNeonTask(userId, task) {
  const prev = neonUserSyncQueues.get(userId) || Promise.resolve();
  const next = prev.catch(() => {
  }).then(task);
  neonUserSyncQueues.set(userId, next);
  next.finally(() => {
    if (neonUserSyncQueues.get(userId) === next) {
      neonUserSyncQueues.delete(userId);
    }
  });
  return next;
}
function getNeonMirrorTelemetry() {
  const { normalizedUrl, ...connectionInfo } = inspectNeonConnection();
  return {
    configured: Boolean(normalizedUrl),
    autoSchemaReady: Boolean(normalizedUrl && schemaReadyForUrl === normalizedUrl),
    lastMirrorAtIso: lastNeonMirrorAtIso || null,
    lastMirrorOk: lastNeonMirrorOk,
    lastMirrorError: lastNeonMirrorError || null,
    lastMirrorCount: lastNeonMirrorCount,
    connectionInfo
  };
}
function getNeonDatabaseUrl() {
  return inspectNeonConnection().normalizedUrl;
}
function isNeonConfigured() {
  return Boolean(inspectNeonConnection().normalizedUrl);
}
function getSqlClient() {
  const info = inspectNeonConnection();
  if (!info.normalizedUrl) {
    throw new Error(
      info.diagnosticMessage || "DATABASE_URL belum diatur di Secrets server."
    );
  }
  return neon(info.normalizedUrl);
}
function recordNeonMirrorSuccess(count) {
  lastNeonMirrorAtIso = (/* @__PURE__ */ new Date()).toISOString();
  lastNeonMirrorOk = true;
  lastNeonMirrorError = "";
  lastNeonMirrorCount = count;
}
function recordNeonMirrorFailure(msg) {
  lastNeonMirrorAtIso = (/* @__PURE__ */ new Date()).toISOString();
  lastNeonMirrorOk = false;
  lastNeonMirrorError = String(msg || "Gagal sinkron ke Neon.").slice(0, 220);
}
function makeSafeId(prefix, rawParts) {
  const base = rawParts.map((p) => String(p ?? "").replace(/[^a-zA-Z0-9_-]/g, "_")).filter(Boolean).join("_");
  const joined = `${prefix}_${base}`;
  if (joined.length <= 120 && SAFE_ID_PATTERN.test(joined)) return joined;
  const hash = crypto2.createHash("sha1").update(joined).digest("hex").slice(0, 16);
  const head = prefix.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 24);
  const tail = base.slice(0, 72);
  return `${head}_${tail}_${hash}`.slice(0, 120);
}
function clampStr(val, maxLen, fallback = "") {
  if (val === void 0 || val === null) return fallback;
  return String(val).slice(0, maxLen);
}
function toSafeNum(val, fallback = 0, min = 0, max = 99999999) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}
function toSafeInt(val, fallback = 0, min = 0, max = 1e7) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(n)));
}
function toIsoDateOrNull(val) {
  const s = String(val ?? "").trim().slice(0, 10);
  return ISO_DATE_PATTERN.test(s) ? s : null;
}
function safeParseObject(raw) {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return raw;
  }
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed;
      }
    } catch {
      return null;
    }
  }
  return null;
}
var SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (
    id text PRIMARY KEY,
    email text NOT NULL DEFAULT '',
    display_name text NOT NULL DEFAULT '',
    role text NOT NULL DEFAULT 'USER' CHECK (role IN ('USER','ADMIN')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_users_email ON users (email)`,
  `INSERT INTO users (id, email, display_name, role)
   VALUES ('legacy_user', '', 'Legacy User', 'USER')
   ON CONFLICT (id) DO NOTHING`,
  `CREATE TABLE IF NOT EXISTS workspace_partitions (
    user_id text NOT NULL,
    partition_id text NOT NULL,
    panel text NOT NULL CHECK (panel IN ('sppg','penerima','menu','foodcost','ikss','sop','nota','gizi','arsip')),
    kind text NOT NULL DEFAULT 'panel_base' CHECK (kind IN ('panel_base','panel_date','panel_item','chunk')),
    date_key text,
    data text NOT NULL CHECK (octet_length(data) <= 950000),
    tx_id text,
    tx_revision integer NOT NULL DEFAULT 0,
    writer_id text,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, partition_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_ws_partitions_user_panel ON workspace_partitions (user_id, panel)`,
  `CREATE TABLE IF NOT EXISTS sppg_profiles (
    id text PRIMARY KEY,
    user_id text NOT NULL,
    id_sppg text NOT NULL DEFAULT '',
    nama_lembaga text NOT NULL,
    alamat text NOT NULL DEFAULT '',
    kab_kota text NOT NULL DEFAULT '',
    provinsi text NOT NULL DEFAULT '',
    no_hp_sppi text NOT NULL DEFAULT '',
    nama_kepala text NOT NULL DEFAULT '',
    nama_ahli_gizi text NOT NULL DEFAULT '',
    nama_yayasan text NOT NULL DEFAULT '',
    ketua_yayasan text NOT NULL DEFAULT '',
    nama_akuntan text NOT NULL DEFAULT '',
    nama_chef text NOT NULL DEFAULT '',
    nama_asisten_lapangan text NOT NULL DEFAULT '',
    tahun_anggaran text NOT NULL DEFAULT '',
    awal_periode_berikutnya text NOT NULL DEFAULT '',
    periode_dates jsonb NOT NULL DEFAULT '[]'::jsonb,
    kop_line1 text NOT NULL DEFAULT 'BADAN GIZI NASIONAL',
    kop_line2 text NOT NULL DEFAULT 'SATUAN PELAYANAN PEMENUHAN GIZI',
    paper_size text NOT NULL DEFAULT 'A4' CHECK (paper_size IN ('A4','F4')),
    onboarding_completed boolean NOT NULL DEFAULT false,
    is_locked boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_sppg_profiles_user_id ON sppg_profiles (user_id)`,
  `CREATE TABLE IF NOT EXISTS rujukan_juknis_2025 (
    no integer PRIMARY KEY,
    kode_sasaran text NOT NULL UNIQUE,
    kelompok text NOT NULL,
    distribusi text NOT NULL DEFAULT 'Siang',
    rujukan_akg text NOT NULL DEFAULT '30-35%',
    energi_min numeric(8,2) NOT NULL DEFAULT 0,
    energi_max numeric(8,2) NOT NULL DEFAULT 0,
    protein_min numeric(8,2) NOT NULL DEFAULT 0,
    protein_max numeric(8,2) NOT NULL DEFAULT 0,
    lemak_min numeric(8,2) NOT NULL DEFAULT 0,
    lemak_max numeric(8,2) NOT NULL DEFAULT 0,
    kh_min numeric(8,2) NOT NULL DEFAULT 0,
    kh_max numeric(8,2) NOT NULL DEFAULT 0,
    serat_min numeric(8,2),
    serat_max numeric(8,2),
    sumber_regulasi text NOT NULL DEFAULT 'Juknis BGN No. 401.1/2025',
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS penerima_manfaat (
    id text PRIMARY KEY,
    user_id text NOT NULL,
    id_sppg text NOT NULL DEFAULT '',
    hari_ke integer NOT NULL DEFAULT 1 CHECK (hari_ke >= 1),
    tanggal date,
    nama_unit text NOT NULL,
    alamat_desa text NOT NULL DEFAULT '',
    tipe_unit text NOT NULL CHECK (tipe_unit IN ('sekolah','tiga_b','tenaga','sampel')),
    kategori text NOT NULL CHECK (kategori IN ('tk_paud_lb','sd_mi_slb','smp_mts_smplb','sma_smk_ma','pendidik','tenaga_kependidikan','posyandu_3b','sampel')),
    balita_target_id text DEFAULT '',
    porsi_besar integer NOT NULL DEFAULT 0 CHECK (porsi_besar >= 0),
    porsi_kecil integer NOT NULL DEFAULT 0 CHECK (porsi_kecil >= 0),
    bumil integer NOT NULL DEFAULT 0 CHECK (bumil >= 0),
    busui integer NOT NULL DEFAULT 0 CHECK (busui >= 0),
    balita integer NOT NULL DEFAULT 0 CHECK (balita >= 0),
    mp_asi integer NOT NULL DEFAULT 0 CHECK (mp_asi >= 0),
    alergi_besar integer NOT NULL DEFAULT 0 CHECK (alergi_besar >= 0),
    alergi_kecil integer NOT NULL DEFAULT 0 CHECK (alergi_kecil >= 0),
    sampel_besar integer NOT NULL DEFAULT 0 CHECK (sampel_besar >= 0),
    sampel_kecil integer NOT NULL DEFAULT 0 CHECK (sampel_kecil >= 0),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS master_menu (
    id text PRIMARY KEY,
    user_id text NOT NULL,
    plan_id text NOT NULL DEFAULT 'default',
    plan_title text NOT NULL DEFAULT 'Menu Utama',
    diet_type text NOT NULL DEFAULT 'Standar' CHECK (diet_type IN ('Standar','Alergi','Kering','MP-ASI')),
    sasaran_ids text NOT NULL DEFAULT '',
    hari_ke integer NOT NULL DEFAULT 1 CHECK (hari_ke >= 1),
    tanggal date,
    nama_menu text NOT NULL,
    karbohidrat text NOT NULL DEFAULT '',
    lauk_hewani text NOT NULL DEFAULT '',
    lauk_nabati text NOT NULL DEFAULT '',
    sayur text NOT NULL DEFAULT '',
    buah text NOT NULL DEFAULT '',
    susu text DEFAULT '',
    durasi_tipe text NOT NULL DEFAULT '1_minggu',
    hari_kerja_per_minggu integer NOT NULL DEFAULT 5 CHECK (hari_kerja_per_minggu IN (5,6,7)),
    last_sent_at timestamptz,
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS sandbox_gizi (
    id text PRIMARY KEY,
    user_id text NOT NULL,
    tipe_entri text NOT NULL DEFAULT 'koleksi_menu' CHECK (tipe_entri IN ('koleksi_menu','standar_resep')),
    kategori_resep text DEFAULT '',
    nama_menu_resep text NOT NULL,
    jenis_menu text NOT NULL DEFAULT 'Basah',
    rujukan_akg_type text NOT NULL DEFAULT 'sd_besar',
    sasaran_ids text NOT NULL DEFAULT '',
    tkpi_id text NOT NULL DEFAULT '',
    nama_bahan text NOT NULL,
    berat_bb numeric(10,2) NOT NULL DEFAULT 0,
    satuan_po text NOT NULL DEFAULT 'KG',
    harga_satuan numeric(12,2) NOT NULL DEFAULT 0,
    bdd numeric(6,2) NOT NULL DEFAULT 100,
    energi_kkal numeric(10,2) NOT NULL DEFAULT 0,
    protein_g numeric(10,2) NOT NULL DEFAULT 0,
    lemak_g numeric(10,2) NOT NULL DEFAULT 0,
    kh_g numeric(10,2) NOT NULL DEFAULT 0,
    serat_g numeric(10,2) NOT NULL DEFAULT 0,
    est_harga_porsi numeric(12,2) NOT NULL DEFAULT 0,
    catatan text NOT NULL DEFAULT '',
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS nilai_gizi_food_cost (
    id text PRIMARY KEY,
    user_id text NOT NULL,
    hari_ke integer NOT NULL DEFAULT 1 CHECK (hari_ke >= 1),
    tanggal date,
    jenis_menu text NOT NULL DEFAULT 'Basah' CHECK (jenis_menu IN ('Basah','Alergi','Kering','MP-ASI','3B-Basah','3B-Alergi','3B-Kering')),
    kategori_label text NOT NULL DEFAULT 'Porsi Besar',
    porsi_tipe text NOT NULL DEFAULT 'besar' CHECK (porsi_tipe IN ('besar','kecil')),
    nama_menu text NOT NULL DEFAULT '',
    tkpi_id text NOT NULL DEFAULT '',
    nama_bahan text NOT NULL,
    berat_bb numeric(10,2) NOT NULL DEFAULT 0,
    satuan_po text NOT NULL DEFAULT 'KG',
    harga_satuan numeric(12,2) NOT NULL DEFAULT 0,
    formula text NOT NULL DEFAULT 'kg' CHECK (formula IN ('kg','potong','ekor','buah','butir')),
    bdd numeric(6,2) NOT NULL DEFAULT 100,
    bk_gram numeric(10,2) NOT NULL DEFAULT 0,
    jumlah_manfaat integer NOT NULL DEFAULT 0,
    buffer_pct numeric(6,2) NOT NULL DEFAULT 2.5,
    bumbu_pct numeric(6,2) NOT NULL DEFAULT 10,
    energi_kkal numeric(10,2) NOT NULL DEFAULT 0,
    protein_g numeric(10,2) NOT NULL DEFAULT 0,
    lemak_g numeric(10,2) NOT NULL DEFAULT 0,
    kh_g numeric(10,2) NOT NULL DEFAULT 0,
    serat_g numeric(10,2) NOT NULL DEFAULT 0,
    total_kebutuhan_kg numeric(12,3) NOT NULL DEFAULT 0,
    total_harga numeric(14,2) NOT NULL DEFAULT 0,
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS po_bahan (
    id text PRIMARY KEY,
    user_id text NOT NULL,
    nomor_po text NOT NULL,
    tanggal_po date NOT NULL,
    nama_sheet text NOT NULL DEFAULT 'Nota Pesanan Harian',
    nama_pemasok text NOT NULL DEFAULT '',
    kontak_pemasok text NOT NULL DEFAULT '',
    kategori_bahan text NOT NULL DEFAULT 'Bahan Utama',
    nama_bahan text NOT NULL,
    jumlah numeric(12,3) NOT NULL DEFAULT 0,
    satuan text NOT NULL DEFAULT 'KG',
    harga_satuan numeric(12,2) NOT NULL DEFAULT 0,
    total_harga numeric(14,2) NOT NULL DEFAULT 0,
    status_po text NOT NULL DEFAULT 'draft' CHECK (status_po IN ('draft','dikirim','diterima','selesai','batal')),
    keterangan text NOT NULL DEFAULT '',
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS menu_ikss (
    id text PRIMARY KEY,
    user_id text NOT NULL,
    group_key text NOT NULL DEFAULT 'sd_besar',
    judul_lembar text NOT NULL DEFAULT 'IKSS Porsi Besar',
    hari_ke integer NOT NULL DEFAULT 1 CHECK (hari_ke >= 1),
    tanggal date,
    periode_label text NOT NULL DEFAULT '',
    nama_menu text NOT NULL DEFAULT '',
    jumlah_manfaat integer NOT NULL DEFAULT 0,
    energi_kkal numeric(10,2) NOT NULL DEFAULT 0,
    protein_g numeric(10,2) NOT NULL DEFAULT 0,
    lemak_g numeric(10,2) NOT NULL DEFAULT 0,
    kh_g numeric(10,2) NOT NULL DEFAULT 0,
    serat_g numeric(10,2) NOT NULL DEFAULT 0,
    posted boolean NOT NULL DEFAULT false,
    posted_at timestamptz,
    caption text NOT NULL DEFAULT '',
    photo_url text DEFAULT '',
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS form_sop (
    id text PRIMARY KEY,
    user_id text NOT NULL,
    sub_tab text NOT NULL CHECK (sub_tab IN ('organoleptik','pemorsian','sampel','penyimpanan','suhu_masak','pendinginan','suhu_ompreng')),
    tanggal date,
    hari_ke integer NOT NULL DEFAULT 1 CHECK (hari_ke >= 1),
    kelompok_sasaran text NOT NULL DEFAULT '',
    nama_hidangan_menu text NOT NULL DEFAULT '',
    parameter_utama text NOT NULL DEFAULT '',
    nilai_uji text NOT NULL DEFAULT '',
    status_hasil text NOT NULL DEFAULT 'OK',
    petugas text NOT NULL DEFAULT '',
    catatan text NOT NULL DEFAULT '',
    payload jsonb NOT NULL DEFAULT '{}'::jsonb,
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS arsip_dokumen (
    id text PRIMARY KEY,
    user_id text NOT NULL,
    source text NOT NULL CHECK (source IN ('ikss','sop')),
    sub_type text NOT NULL DEFAULT '',
    title text NOT NULL,
    periode_label text NOT NULL DEFAULT '',
    sasaran_summary text NOT NULL DEFAULT '',
    is_auto_archive boolean NOT NULL DEFAULT false,
    payload jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS comments (
    id text PRIMARY KEY,
    user_id text NOT NULL,
    comment text NOT NULL CHECK (char_length(comment) BETWEEN 1 AND 1000),
    author_name text DEFAULT '',
    author_email text DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    created_at_ms bigint NOT NULL DEFAULT (extract(epoch from now()) * 1000)::bigint
  )`,
  `ALTER TABLE comments
    ADD COLUMN IF NOT EXISTS id text,
    ADD COLUMN IF NOT EXISTS user_id text NOT NULL DEFAULT 'legacy_user',
    ADD COLUMN IF NOT EXISTS comment text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS author_name text DEFAULT '',
    ADD COLUMN IF NOT EXISTS author_email text DEFAULT '',
    ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS created_at_ms bigint NOT NULL DEFAULT (extract(epoch from now()) * 1000)::bigint`,
  `UPDATE comments
    SET id = 'cmt_legacy_' || substr(md5(random()::text || clock_timestamp()::text), 1, 12)
    WHERE id IS NULL OR id = ''`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_comments_id_unique ON comments (id)`,
  `CREATE INDEX IF NOT EXISTS idx_comments_user_created ON comments (user_id, created_at_ms DESC)`,
  `DO $$
  DECLARE
    tbl text;
    fk_name text;
    idx_name text;
    user_tables text[] := ARRAY[
      'workspace_partitions', 'sppg_profiles', 'penerima_manfaat', 'master_menu',
      'sandbox_gizi', 'nilai_gizi_food_cost', 'po_bahan', 'menu_ikss',
      'form_sop', 'arsip_dokumen', 'comments'
    ];
    sppg_child_tables text[] := ARRAY[
      'penerima_manfaat', 'master_menu', 'nilai_gizi_food_cost',
      'po_bahan', 'menu_ikss', 'form_sop'
    ];
  BEGIN
    FOREACH tbl IN ARRAY user_tables LOOP
      EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS user_id text', tbl);
      EXECUTE format('UPDATE %I SET user_id = ''legacy_user'' WHERE user_id IS NULL OR user_id = ''''', tbl);
      EXECUTE format('ALTER TABLE %I ALTER COLUMN user_id SET DEFAULT ''legacy_user''', tbl);
      EXECUTE format('ALTER TABLE %I ALTER COLUMN user_id SET NOT NULL', tbl);
      EXECUTE format(
        'INSERT INTO users (id) SELECT DISTINCT user_id FROM %I WHERE user_id IS NOT NULL AND user_id <> '''' ON CONFLICT (id) DO NOTHING',
        tbl
      );
      idx_name := 'idx_' || tbl || '_user_fk';
      EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I (user_id)', idx_name, tbl);
      fk_name := 'fk_' || tbl || '_user';
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = fk_name) THEN
        EXECUTE format(
          'ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE',
          tbl, fk_name
        );
      END IF;
    END LOOP;
    FOREACH tbl IN ARRAY sppg_child_tables LOOP
      EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS sppg_profile_id text', tbl);
      idx_name := 'idx_' || tbl || '_sppg_profile_fk';
      EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I (sppg_profile_id)', idx_name, tbl);
      fk_name := 'fk_' || tbl || '_sppg_profile';
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = fk_name) THEN
        EXECUTE format(
          'ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (sppg_profile_id) REFERENCES sppg_profiles(id) ON DELETE SET NULL',
          tbl, fk_name
        );
      END IF;
    END LOOP;
  END $$`,
  `INSERT INTO rujukan_juknis_2025 (
    no, kode_sasaran, kelompok, distribusi, rujukan_akg,
    energi_min, energi_max, protein_min, protein_max,
    lemak_min, lemak_max, kh_min, kh_max, sumber_regulasi
  ) VALUES
    (1,  'tk_paud_lb',          'Siswa TK/PAUD/LB',             'Pagi',  '20-25%', 280, 350,  5.0,  6.3, 10.0, 12.5,  44.0,  55.0, 'Juknis BGN No. 401.1/2025'),
    (2,  'sd_kecil',            'Siswa SD/MI/SLB Kelas 1-3',    'Pagi',  '20-25%', 330, 413,  8.0, 10.0, 11.0, 13.8,  50.0,  62.5, 'Juknis BGN No. 401.1/2025'),
    (3,  'sd_besar',            'Siswa SD/MI/SLB Kelas 4-6',    'Siang', '30-35%', 585, 683, 15.8, 18.4, 19.5, 22.8,  87.0, 101.5, 'Juknis BGN No. 401.1/2025'),
    (4,  'smp',                 'Siswa SMP/MTS/SMPLB',          'Siang', '30-35%', 668, 779, 20.3, 23.6, 22.5, 26.3,  97.7, 113.8, 'Juknis BGN No. 401.1/2025'),
    (5,  'sma',                 'Siswa SMA/SMK/MK/MASMALB',     'Siang', '30-35%', 713, 831, 21.0, 24.5, 22.5, 26.3, 105.0, 122.5, 'Juknis BGN No. 401.1/2025'),
    (6,  'pendidik',            'Pendidik',                     'Siang', '30-35%', 713, 831, 21.0, 24.5, 22.5, 26.3, 105.0, 122.5, 'Juknis BGN No. 401.1/2025'),
    (7,  'tenaga_kependidikan', 'Tenaga Pendidikan',            'Siang', '30-35%', 713, 831, 21.0, 24.5, 22.5, 26.3, 105.0, 122.5, 'Juknis BGN No. 401.1/2025'),
    (8,  'anak_balita',         'Anak Balita',                  'Siang', '30-35%', 405, 473,  6.0,  7.0, 13.5, 15.8,  64.5,  75.3, 'Juknis BGN No. 401.1/2025'),
    (9,  'anak_balita_13_59',   'Anak Balita Usia 13-59 Bulan', 'Siang', '20-25%', 270, 338,  4.0,  5.0,  9.0, 11.3,  43.0,  53.8, 'Juknis BGN No. 401.1/2025'),
    (10, 'balita_6_11',         'Balita 6-11 Bulan',            'Siang', '30-35%', 240, 280,  4.5,  5.2, 10.5, 12.2,  31.5,  36.7, 'Juknis BGN No. 401.1/2025'),
    (11, 'ibu_hamil',           'Ibu Hamil',                    'Siang', '30-35%', 753, 879, 22.1, 25.8, 20.2, 23.6, 118.5, 138.3, 'Juknis BGN No. 401.1/2025'),
    (12, 'ibu_menyusui',        'Ibu Menyusui',                 'Siang', '30-35%', 782, 912, 26.3, 30.6, 20.2, 23.5, 123.0, 143.5, 'Juknis BGN No. 401.1/2025')
  ON CONFLICT (no) DO NOTHING`
];
async function setupNeonSchema(force = false) {
  const url = getNeonDatabaseUrl();
  if (!url) {
    return {
      ok: false,
      tablesCount: 0,
      error: "DATABASE_URL belum diatur di Secrets server / Environment Variables."
    };
  }
  if (!force && schemaReadyForUrl === url) {
    return { ok: true, tablesCount: ALL_SCHEMA_TABLES.length };
  }
  try {
    const sql = getSqlClient();
    for (const stmt of SCHEMA_STATEMENTS) {
      await sql.query(stmt);
    }
    schemaReadyForUrl = url;
    return { ok: true, tablesCount: ALL_SCHEMA_TABLES.length };
  } catch (err) {
    console.error("[Neon] Setup schema failed:", err instanceof Error ? err.message : String(err));
    return {
      ok: false,
      tablesCount: 0,
      error: "Gagal membuat tabel di Neon PostgreSQL. Periksa hak akses dan DATABASE_URL."
    };
  }
}
async function ensureNeonSchemaReady() {
  const url = getNeonDatabaseUrl();
  if (!url) return false;
  if (schemaReadyForUrl === url) return true;
  if (schemaBootstrapInFlight) {
    return schemaBootstrapInFlight;
  }
  schemaBootstrapInFlight = (async () => {
    try {
      const sql = getSqlClient();
      const rows = await withNeonRetry(
        () => sql.query(
          `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`
        )
      );
      const existing = new Set(rows.map((r) => String(r.table_name)));
      const allPresent = ALL_SCHEMA_TABLES.every((t) => existing.has(t));
      if (allPresent) {
        const fkCheck = await withNeonRetry(
          () => sql.query(
            `SELECT conname FROM pg_constraint WHERE conname = 'fk_comments_user'`
          )
        );
        if (fkCheck.length > 0) {
          schemaReadyForUrl = url;
          return true;
        }
      }
      const res = await setupNeonSchema(true);
      return res.ok;
    } catch (err) {
      console.error(
        "[Neon] Auto schema check failed:",
        err instanceof Error ? err.message : String(err)
      );
      return false;
    } finally {
      schemaBootstrapInFlight = null;
    }
  })();
  return schemaBootstrapInFlight;
}
async function getNeonStatus(userId) {
  const telemetry = getNeonMirrorTelemetry();
  if (!telemetry.configured) {
    return {
      ok: true,
      configured: false,
      autoSchemaReady: false,
      projectId: NEON_PROJECT_ID,
      branchesUrl: NEON_BRANCHES_URL,
      tablesPresent: [],
      missingTables: [...ALL_SCHEMA_TABLES],
      tableRowCounts: {},
      connectionInfo: telemetry.connectionInfo,
      lastMirrorAtIso: telemetry.lastMirrorAtIso,
      lastMirrorOk: telemetry.lastMirrorOk,
      lastMirrorError: telemetry.lastMirrorError,
      lastMirrorCount: telemetry.lastMirrorCount,
      error: telemetry.connectionInfo.diagnosticMessage || void 0
    };
  }
  try {
    await withNeonRetry(() => ensureNeonSchemaReady());
    const sql = getSqlClient();
    const rows = await withNeonRetry(
      () => sql.query(
        `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`
      )
    );
    const existingSet = new Set(rows.map((r) => String(r.table_name)));
    const tablesPresent = ALL_SCHEMA_TABLES.filter((t) => existingSet.has(t));
    const missingTables = ALL_SCHEMA_TABLES.filter((t) => !existingSet.has(t));
    const tableRowCounts = {};
    const validUid = userId && SAFE_ID_PATTERN.test(userId) ? userId : "";
    for (const tbl of tablesPresent) {
      try {
        if (tbl === "rujukan_juknis_2025") {
          const cntRows = await sql.query(
            `SELECT COUNT(*)::int AS cnt FROM rujukan_juknis_2025`
          );
          tableRowCounts[tbl] = Number(cntRows[0]?.cnt || 0);
        } else if (tbl === "users") {
          const cntRows = validUid ? await sql.query(`SELECT COUNT(*)::int AS cnt FROM users WHERE id = $1`, [
            validUid
          ]) : await sql.query(`SELECT COUNT(*)::int AS cnt FROM users`);
          tableRowCounts[tbl] = Number(cntRows[0]?.cnt || 0);
        } else if (validUid) {
          const cntRows = await sql.query(
            `SELECT COUNT(*)::int AS cnt FROM ${tbl} WHERE user_id = $1`,
            [validUid]
          );
          tableRowCounts[tbl] = Number(cntRows[0]?.cnt || 0);
        }
      } catch {
      }
    }
    const updatedTel = getNeonMirrorTelemetry();
    return {
      ok: true,
      configured: true,
      autoSchemaReady: updatedTel.autoSchemaReady,
      projectId: NEON_PROJECT_ID,
      branchesUrl: NEON_BRANCHES_URL,
      tablesPresent,
      missingTables,
      tableRowCounts,
      connectionInfo: updatedTel.connectionInfo,
      lastMirrorAtIso: updatedTel.lastMirrorAtIso,
      lastMirrorOk: updatedTel.lastMirrorOk,
      lastMirrorError: updatedTel.lastMirrorError,
      lastMirrorCount: updatedTel.lastMirrorCount
    };
  } catch (err) {
    console.error("[Neon] Status check failed:", err instanceof Error ? err.message : String(err));
    const updatedTel = getNeonMirrorTelemetry();
    return {
      ok: false,
      configured: true,
      autoSchemaReady: updatedTel.autoSchemaReady,
      projectId: NEON_PROJECT_ID,
      branchesUrl: NEON_BRANCHES_URL,
      tablesPresent: [],
      missingTables: [...ALL_SCHEMA_TABLES],
      tableRowCounts: {},
      connectionInfo: updatedTel.connectionInfo,
      lastMirrorAtIso: updatedTel.lastMirrorAtIso,
      lastMirrorOk: updatedTel.lastMirrorOk,
      lastMirrorError: updatedTel.lastMirrorError,
      lastMirrorCount: updatedTel.lastMirrorCount,
      error: "Gagal terhubung ke database Neon. Periksa DATABASE_URL dan pastikan branch sedang aktif."
    };
  }
}
async function ensureNeonUser(params) {
  if (!isNeonConfigured() || !SAFE_ID_PATTERN.test(params.userId)) return;
  const safeEmail = String(params.email || "").slice(0, 256);
  const safeName = String(params.displayName || "").slice(0, 160);
  const safeRole = params.role === "ADMIN" ? "ADMIN" : "USER";
  const url = getNeonDatabaseUrl() || "";
  const fingerprint = `${url}|${safeEmail}|${safeName}|${safeRole}`;
  if (!params.force && ensuredNeonUsersCache.get(params.userId) === fingerprint) {
    return;
  }
  const sql = getSqlClient();
  await withNeonRetry(
    () => sql.query(
      `INSERT INTO users (id, email, display_name, role, created_at, updated_at)
       VALUES ($1, $2, $3, $4, now(), now())
       ON CONFLICT (id) DO UPDATE SET
         email = CASE WHEN EXCLUDED.email <> '' THEN EXCLUDED.email ELSE users.email END,
         display_name = CASE WHEN EXCLUDED.display_name <> '' THEN EXCLUDED.display_name ELSE users.display_name END,
         role = EXCLUDED.role,
         updated_at = now()`,
      [params.userId, safeEmail, safeName, safeRole]
    )
  );
  ensuredNeonUsersCache.set(params.userId, fingerprint);
}
async function projectPartitionsToRelationalTables(sql, userId, partitions, fallbackNamaSppg) {
  let projectedRows = 0;
  const cachedSppg = userSppgProfileCache.get(userId);
  let sppgProfileId = cachedSppg?.id || null;
  let idSppgGlobal = cachedSppg?.idSppg || "";
  const url = getNeonDatabaseUrl() || "";
  const hasSppgPartition = partitions.some(
    (p) => p.panel === "sppg" && p.partitionId === "panel_sppg"
  );
  if (!sppgProfileId && !hasSppgPartition) {
    try {
      const existingSppg = await sql.query(
        `SELECT id, id_sppg FROM sppg_profiles WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 1`,
        [userId]
      );
      if (existingSppg[0]?.id) {
        sppgProfileId = existingSppg[0].id;
        idSppgGlobal = existingSppg[0].id_sppg || "";
        userSppgProfileCache.set(userId, { id: sppgProfileId, idSppg: idSppgGlobal });
      }
    } catch {
    }
  }
  for (const part of partitions) {
    if (part.panel !== "sppg" || part.partitionId !== "panel_sppg") continue;
    const obj = safeParseObject(part.data);
    if (!obj) continue;
    const profile = obj.profile && typeof obj.profile === "object" ? obj.profile : {};
    const namaLembaga = clampStr(profile.namaLembaga || fallbackNamaSppg || "SPPG", 240, "SPPG").trim() || "SPPG";
    const rowId = makeSafeId("sppg", [userId]);
    const idSppg = clampStr(profile.idSPPG || "", 120);
    const paperSize = obj.paperSize === "F4" ? "F4" : "A4";
    const periodeDatesJson = JSON.stringify(
      Array.isArray(profile.periodeDates) ? profile.periodeDates.slice(0, 62) : []
    );
    try {
      await withNeonRetry(
        () => sql.query(
          `INSERT INTO sppg_profiles (
            id, user_id, id_sppg, nama_lembaga, alamat, kab_kota, provinsi, no_hp_sppi,
            nama_kepala, nama_ahli_gizi, nama_yayasan, ketua_yayasan, nama_akuntan,
            nama_chef, nama_asisten_lapangan, tahun_anggaran, awal_periode_berikutnya,
            periode_dates, kop_line1, kop_line2, paper_size, onboarding_completed, is_locked, updated_at
          ) VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8,
            $9, $10, $11, $12, $13,
            $14, $15, $16, $17,
            $18::jsonb, $19, $20, $21, $22, $23, now()
          )
          ON CONFLICT (id) DO UPDATE SET
            id_sppg = EXCLUDED.id_sppg,
            nama_lembaga = EXCLUDED.nama_lembaga,
            alamat = EXCLUDED.alamat,
            kab_kota = EXCLUDED.kab_kota,
            provinsi = EXCLUDED.provinsi,
            no_hp_sppi = EXCLUDED.no_hp_sppi,
            nama_kepala = EXCLUDED.nama_kepala,
            nama_ahli_gizi = EXCLUDED.nama_ahli_gizi,
            nama_yayasan = EXCLUDED.nama_yayasan,
            ketua_yayasan = EXCLUDED.ketua_yayasan,
            nama_akuntan = EXCLUDED.nama_akuntan,
            nama_chef = EXCLUDED.nama_chef,
            nama_asisten_lapangan = EXCLUDED.nama_asisten_lapangan,
            tahun_anggaran = EXCLUDED.tahun_anggaran,
            awal_periode_berikutnya = EXCLUDED.awal_periode_berikutnya,
            periode_dates = EXCLUDED.periode_dates,
            kop_line1 = EXCLUDED.kop_line1,
            kop_line2 = EXCLUDED.kop_line2,
            paper_size = EXCLUDED.paper_size,
            onboarding_completed = EXCLUDED.onboarding_completed,
            is_locked = EXCLUDED.is_locked,
            updated_at = now()`,
          [
            rowId,
            userId,
            idSppg,
            namaLembaga,
            clampStr(profile.alamat, 500),
            clampStr(profile.kabKota, 160),
            clampStr(profile.provinsi, 160),
            clampStr(profile.noHpSPPI, 64),
            clampStr(profile.namaKepala, 200),
            clampStr(profile.namaAhliGizi, 200),
            clampStr(profile.namaYayasan, 200),
            clampStr(profile.ketuaYayasan, 200),
            clampStr(profile.namaAkuntan, 200),
            clampStr(profile.namaChef, 200),
            clampStr(profile.namaAsistenLapangan, 200),
            clampStr(profile.tahunAnggaran, 32),
            clampStr(profile.awalPeriodeBerikutnya, 32),
            periodeDatesJson,
            clampStr(obj.kopLine1, 200, "BADAN GIZI NASIONAL"),
            clampStr(obj.kopLine2, 200, "SATUAN PELAYANAN PEMENUHAN GIZI"),
            paperSize,
            Boolean(profile.onboardingCompleted),
            Boolean(profile.isLocked)
          ]
        )
      );
      sppgProfileId = rowId;
      idSppgGlobal = idSppg;
      if (url) {
        userSppgProfileCache.set(userId, { id: rowId, idSppg });
      }
      projectedRows += 1;
    } catch (err) {
      console.warn(
        "[Neon] Project sppg_profiles warning:",
        err instanceof Error ? err.message : String(err)
      );
    }
  }
  const pmSekolahRows = [];
  const pmTigabRows = [];
  const pmDateRows = [];
  const menuRows = [];
  const giziRows = [];
  const fcRows = [];
  const poRows = [];
  const ikssRows = [];
  const sopRows = [];
  const arsipRows = [];
  let queuedCount = projectedRows;
  for (const part of partitions) {
    if (queuedCount >= MAX_RELATIONAL_ROWS_PER_SYNC) break;
    const obj = safeParseObject(part.data);
    if (!obj) continue;
    if (part.panel === "penerima") {
      if (part.partitionId === "panel_penerima_base") {
        const sekolahList = Array.isArray(obj.sekolah) ? obj.sekolah : [];
        for (const s of sekolahList) {
          if (queuedCount >= MAX_RELATIONAL_ROWS_PER_SYNC) break;
          if (!s || typeof s !== "object") continue;
          const id = makeSafeId("pm_skl", [userId, s.id || s.namaSekolah]);
          pmSekolahRows.push({
            key: id,
            values: [
              id,
              userId,
              sppgProfileId,
              idSppgGlobal,
              1,
              clampStr(s.namaSekolah || "Sekolah", 240, "Sekolah"),
              clampStr(s.alamatDesa, 300),
              "sekolah",
              "sd_mi_slb",
              toSafeInt(s.porsiBesar),
              toSafeInt(s.porsiKecil),
              toSafeInt(s.alergi)
            ]
          });
          queuedCount += 1;
        }
        const tigabList = Array.isArray(obj.tigab) ? obj.tigab : [];
        for (const t of tigabList) {
          if (queuedCount >= MAX_RELATIONAL_ROWS_PER_SYNC) break;
          if (!t || typeof t !== "object") continue;
          const id = makeSafeId("pm_3b", [userId, t.id || t.namaDesa]);
          const namaDesa = clampStr(t.namaDesa || "Posyandu 3B", 240, "Posyandu 3B");
          pmTigabRows.push({
            key: id,
            values: [
              id,
              userId,
              sppgProfileId,
              idSppgGlobal,
              1,
              namaDesa,
              namaDesa,
              "tiga_b",
              "posyandu_3b",
              toSafeInt(t.bumil),
              toSafeInt(t.busui),
              toSafeInt(t.balita),
              toSafeInt(t.mpAsi),
              toSafeInt(t.alergi)
            ]
          });
          queuedCount += 1;
        }
      } else if (part.kind === "panel_date") {
        const dayObj = obj.activeDay || obj.poolDay;
        const uraian = dayObj && Array.isArray(dayObj.uraian) ? dayObj.uraian : [];
        const tanggal = toIsoDateOrNull(part.dateKey || dayObj?.tanggal);
        const hariKe = Math.max(1, toSafeInt(dayObj?.hariKe, 1, 1, 366));
        for (const u of uraian) {
          if (queuedCount >= MAX_RELATIONAL_ROWS_PER_SYNC) break;
          if (!u || typeof u !== "object") continue;
          const tipeUnit = ALLOWED_PM_UNIT.has(String(u.tipeUnit)) ? String(u.tipeUnit) : "sekolah";
          const kategori = ALLOWED_PM_KAT.has(String(u.kategori)) ? String(u.kategori) : "sd_mi_slb";
          const id = makeSafeId("pm_d", [userId, tanggal || `h${hariKe}`, u.id || u.nama]);
          pmDateRows.push({
            key: id,
            values: [
              id,
              userId,
              sppgProfileId,
              idSppgGlobal,
              hariKe,
              tanggal,
              clampStr(u.nama || "Unit Sasaran", 240, "Unit Sasaran"),
              tipeUnit,
              kategori,
              clampStr(u.balitaTargetId, 64),
              toSafeInt(u.porsiBesar),
              toSafeInt(u.porsiKecil),
              toSafeInt(u.bumil),
              toSafeInt(u.busui),
              toSafeInt(u.alergiBesar),
              toSafeInt(u.alergiKecil),
              toSafeInt(u.sampelBesar),
              toSafeInt(u.sampelKecil)
            ]
          });
          queuedCount += 1;
        }
      }
    }
    if (part.panel === "menu" && part.kind === "panel_date") {
      const byPlanId = obj.byPlanId && typeof obj.byPlanId === "object" ? obj.byPlanId : {};
      const tanggal = toIsoDateOrNull(part.dateKey);
      for (const [planId, entry] of Object.entries(byPlanId)) {
        if (queuedCount >= MAX_RELATIONAL_ROWS_PER_SYNC) break;
        if (!entry || typeof entry !== "object") continue;
        const dayData = entry.dayByDate || entry.dayAtIndex?.day;
        if (!dayData || typeof dayData !== "object") continue;
        const hariKe = Math.max(
          1,
          toSafeInt(entry.dayAtIndex?.idx !== void 0 ? Number(entry.dayAtIndex.idx) + 1 : dayData.hariKe, 1, 1, 366)
        );
        const namaMenu = clampStr(dayData.namaMenu || "", 260).trim();
        const hasContent = namaMenu || dayData.karbohidrat || dayData.laukHewani || dayData.laukNabati || dayData.sayur || dayData.buah || dayData.susu;
        if (!hasContent) continue;
        const dietType = ALLOWED_DIET_TYPES.has(String(dayData.dietType)) ? String(dayData.dietType) : "Standar";
        const sasaranIds = Array.isArray(entry.sasaranIds) ? entry.sasaranIds.join(",") : "";
        const id = makeSafeId("mn", [userId, planId, tanggal || `h${hariKe}`]);
        menuRows.push({
          key: id,
          values: [
            id,
            userId,
            sppgProfileId,
            clampStr(planId, 80, "default"),
            clampStr(dayData.planTitle || planId, 160, "Menu Utama"),
            dietType,
            clampStr(sasaranIds, 400),
            hariKe,
            tanggal,
            namaMenu || "(Tanpa Judul Menu)",
            clampStr(dayData.karbohidrat, 240),
            clampStr(dayData.laukHewani, 240),
            clampStr(dayData.laukNabati, 240),
            clampStr(dayData.sayur, 240),
            clampStr(dayData.buah || dayData.buahSusu, 240),
            clampStr(dayData.susu, 240)
          ]
        });
        queuedCount += 1;
      }
    }
    if (part.panel === "gizi" && part.partitionId === "panel_gizi_base") {
      const items = Array.isArray(obj.cekGiziItems) ? obj.cekGiziItems : [];
      for (const item of items) {
        if (queuedCount >= MAX_RELATIONAL_ROWS_PER_SYNC) break;
        if (!item || typeof item !== "object") continue;
        const id = makeSafeId("gz", [userId, item.id || item.namaMenu || item.tkpiId]);
        giziRows.push({
          key: id,
          values: [
            id,
            userId,
            "koleksi_menu",
            clampStr(item.namaMenu || "Menu Sandbox", 240, "Menu Sandbox"),
            clampStr(item.tkpiId, 120),
            clampStr(item.namaBahan || item.namaMenu || "Bahan", 240, "Bahan"),
            toSafeNum(item.berat ?? item.beratBB, 0, 0, 1e5),
            toSafeNum(item.hargaSatuan, 0, 0, 99999999),
            toSafeNum(item.bdd, 100, 0, 100),
            clampStr(item.urt || item.catatan, 240)
          ]
        });
        queuedCount += 1;
      }
    }
    if (part.panel === "foodcost" && part.kind === "panel_date") {
      const days = Array.isArray(obj.activeDays) ? obj.activeDays : Array.isArray(obj.poolDays) ? obj.poolDays : [];
      const tanggal = toIsoDateOrNull(part.dateKey);
      for (const fc of days) {
        if (queuedCount >= MAX_RELATIONAL_ROWS_PER_SYNC) break;
        if (!fc || typeof fc !== "object") continue;
        const jenisMenu = ALLOWED_FC_TYPES.has(String(fc.jenisMenu)) ? String(fc.jenisMenu) : "Basah";
        const hariKe = Math.max(1, toSafeInt(fc.hariKe, 1, 1, 366));
        const groups = [
          {
            porsi: "besar",
            label: "Porsi Besar",
            arr: Array.isArray(fc.porsiBesarBahan) ? fc.porsiBesarBahan : []
          },
          {
            porsi: "kecil",
            label: "Porsi Kecil",
            arr: Array.isArray(fc.porsiKecilBahan) ? fc.porsiKecilBahan : []
          }
        ];
        for (const g of groups) {
          for (const b of g.arr) {
            if (queuedCount >= MAX_RELATIONAL_ROWS_PER_SYNC) break;
            if (!b || typeof b !== "object") continue;
            const namaBahan = clampStr(b.namaBahan || b.nama || "", 240).trim();
            if (!namaBahan && !b.tkpiId) continue;
            const formula = ALLOWED_FC_FORMULAS.has(String(b.formula)) ? String(b.formula) : "kg";
            const id = makeSafeId("fc", [
              userId,
              tanggal || `h${hariKe}`,
              jenisMenu,
              g.porsi,
              b.id || b.tkpiId || namaBahan
            ]);
            fcRows.push({
              key: id,
              values: [
                id,
                userId,
                sppgProfileId,
                hariKe,
                tanggal,
                jenisMenu,
                g.label,
                g.porsi,
                clampStr(fc.namaMenu, 240),
                clampStr(b.tkpiId, 120),
                namaBahan || "Bahan",
                toSafeNum(b.beratBB ?? b.berat ?? b.gram, 0, 0, 1e5),
                clampStr(b.satuan || "KG", 32, "KG"),
                toSafeNum(b.hargaSatuan, 0, 0, 99999999),
                formula,
                toSafeNum(b.bdd, 100, 0, 100),
                toSafeNum(fc.bufferPct, 2.5, 0, 100),
                toSafeNum(fc.bumbuPct, 10, 0, 100)
              ]
            });
            queuedCount += 1;
          }
        }
      }
    }
    if (part.panel === "nota") {
      const mapObj = obj.savedItemsByKey || obj.unmappedSavedItemsByKey || {};
      const tanggalPo = toIsoDateOrNull(part.dateKey) || (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
      for (const [sheetKey, rows] of Object.entries(mapObj)) {
        if (!Array.isArray(rows)) continue;
        for (let idx = 0; idx < rows.length; idx++) {
          if (queuedCount >= MAX_RELATIONAL_ROWS_PER_SYNC) break;
          const r = rows[idx];
          if (!r || typeof r !== "object") continue;
          const namaBahan = clampStr(r.namaBahan || r.nama || r.uraian || "", 240).trim();
          if (!namaBahan) continue;
          const jumlah = toSafeNum(r.jumlah ?? r.qty ?? r.kebutuhan, 0, 0, 1e6);
          const hargaSatuan = toSafeNum(r.hargaSatuan ?? r.harga, 0, 0, 99999999);
          const totalHarga = toSafeNum(r.totalHarga ?? jumlah * hargaSatuan, 0, 0, 999999999);
          const id = makeSafeId("po", [userId, sheetKey, r.id || idx]);
          poRows.push({
            key: id,
            values: [
              id,
              userId,
              sppgProfileId,
              clampStr(r.nomorPo || `PO-${tanggalPo}`, 80),
              tanggalPo,
              clampStr(sheetKey, 160, "Nota Pesanan Harian"),
              clampStr(r.namaPemasok || r.supplier, 200),
              clampStr(r.kontakPemasok || r.kontak, 80),
              clampStr(r.kategori || "Bahan Utama", 120, "Bahan Utama"),
              namaBahan,
              jumlah,
              clampStr(r.satuan || "KG", 32, "KG"),
              hargaSatuan,
              totalHarga,
              "draft",
              clampStr(r.keterangan || r.catatan, 300)
            ]
          });
          queuedCount += 1;
        }
      }
    }
    if (part.panel === "ikss" && part.kind === "panel_date") {
      const overrides = obj.dayOverrides || {};
      const posts = obj.dailyPosts || {};
      const keys = Array.from(/* @__PURE__ */ new Set([...Object.keys(overrides), ...Object.keys(posts)]));
      const tanggalDefault = toIsoDateOrNull(part.dateKey);
      for (const k of keys) {
        if (queuedCount >= MAX_RELATIONAL_ROWS_PER_SYNC) break;
        const ov = overrides[k] || {};
        const po = posts[k] || {};
        const [groupKeyRaw, dayPart] = k.split("__day_");
        const hariKe = Math.max(1, toSafeInt(dayPart, 1, 1, 366));
        const id = makeSafeId("ikss", [userId, k]);
        const postedAt = po.postedAt && !Number.isNaN(Date.parse(po.postedAt)) ? po.postedAt : null;
        ikssRows.push({
          key: id,
          values: [
            id,
            userId,
            sppgProfileId,
            clampStr(groupKeyRaw || "sd_besar", 100, "sd_besar"),
            hariKe,
            toIsoDateOrNull(ov.tanggal) || tanggalDefault,
            clampStr(po.customMenuName || ov.namaMenu, 260),
            toSafeInt(ov.jumlahManfaat),
            toSafeNum(ov.energi, 0, 0, 2e4),
            toSafeNum(ov.protein, 0, 0, 2e3),
            toSafeNum(ov.lemak, 0, 0, 2e3),
            toSafeNum(ov.kh, 0, 0, 5e3),
            toSafeNum(ov.serat, 0, 0, 1e3),
            Boolean(po.posted),
            postedAt,
            clampStr(po.caption, 500)
          ]
        });
        queuedCount += 1;
      }
    }
    if (part.panel === "sop" && part.kind === "panel_date") {
      const mapKeyToSubTab = [
        ["organoleptikByDate", "organoleptik"],
        ["pemorsianByDate", "pemorsian"],
        ["sampelByDate", "sampel"],
        ["penyimpananByDate", "penyimpanan"],
        ["suhuMasakByDate", "suhu_masak"],
        ["pendinginanByDate", "pendinginan"],
        ["suhuOmprengByDate", "suhu_ompreng"]
      ];
      const tanggal = toIsoDateOrNull(part.dateKey);
      for (const [mapKey, subTab] of mapKeyToSubTab) {
        if (!ALLOWED_SOP_SUBTABS.has(subTab)) continue;
        const entries = obj[mapKey];
        if (!entries || typeof entries !== "object") continue;
        for (const [entryKey, val] of Object.entries(entries)) {
          if (queuedCount >= MAX_RELATIONAL_ROWS_PER_SYNC) break;
          if (!val || typeof val !== "object") continue;
          const rec = val;
          const id = makeSafeId("sop", [userId, subTab, entryKey]);
          sopRows.push({
            key: id,
            values: [
              id,
              userId,
              sppgProfileId,
              subTab,
              tanggal,
              clampStr(rec.kelompokSasaranLabel, 200),
              clampStr(rec.namaMakanan || rec.namaHidangan || rec.siklusMenu, 260),
              clampStr(rec.kesimpulan || rec.kondisi || "OK", 60, "OK"),
              clampStr(rec.namaPemeriksa || rec.namaPetugas || rec.petugas, 180),
              JSON.stringify(rec).slice(0, 6e4)
            ]
          });
          queuedCount += 1;
        }
      }
    }
    if (part.panel === "arsip" && part.kind === "panel_item" && part.partitionId.startsWith("arsip_d_")) {
      const source = obj.source === "sop" ? "sop" : "ikss";
      const id = makeSafeId("ars", [userId, obj.id || part.partitionId]);
      arsipRows.push({
        key: id,
        values: [
          id,
          userId,
          source,
          clampStr(obj.subType, 80),
          clampStr(obj.title || "Arsip Dokumen", 260, "Arsip Dokumen"),
          clampStr(obj.periodeLabel, 120),
          clampStr(obj.sasaranSummary, 300),
          Boolean(obj.isAutoArchive),
          JSON.stringify(obj).slice(0, 12e4)
        ]
      });
      queuedCount += 1;
    }
  }
  const flushTasks = [];
  if (pmSekolahRows.length > 0) {
    flushTasks.push({
      label: "penerima_sekolah",
      run: () => batchUpsertRows(sql, {
        table: "penerima_manfaat",
        columns: [
          "id",
          "user_id",
          "sppg_profile_id",
          "id_sppg",
          "hari_ke",
          "nama_unit",
          "alamat_desa",
          "tipe_unit",
          "kategori",
          "porsi_besar",
          "porsi_kecil",
          "alergi_besar"
        ],
        conflictTarget: "id",
        updateColumns: [
          "sppg_profile_id",
          "id_sppg",
          "nama_unit",
          "alamat_desa",
          "porsi_besar",
          "porsi_kecil",
          "alergi_besar"
        ],
        rows: pmSekolahRows
      })
    });
  }
  if (pmTigabRows.length > 0) {
    flushTasks.push({
      label: "penerima_3b",
      run: () => batchUpsertRows(sql, {
        table: "penerima_manfaat",
        columns: [
          "id",
          "user_id",
          "sppg_profile_id",
          "id_sppg",
          "hari_ke",
          "nama_unit",
          "alamat_desa",
          "tipe_unit",
          "kategori",
          "bumil",
          "busui",
          "balita",
          "mp_asi",
          "alergi_kecil"
        ],
        conflictTarget: "id",
        updateColumns: [
          "sppg_profile_id",
          "id_sppg",
          "nama_unit",
          "bumil",
          "busui",
          "balita",
          "mp_asi",
          "alergi_kecil"
        ],
        rows: pmTigabRows
      })
    });
  }
  if (pmDateRows.length > 0) {
    flushTasks.push({
      label: "penerima_date",
      run: () => batchUpsertRows(sql, {
        table: "penerima_manfaat",
        columns: [
          "id",
          "user_id",
          "sppg_profile_id",
          "id_sppg",
          "hari_ke",
          "tanggal",
          "nama_unit",
          "tipe_unit",
          "kategori",
          "balita_target_id",
          "porsi_besar",
          "porsi_kecil",
          "bumil",
          "busui",
          "alergi_besar",
          "alergi_kecil",
          "sampel_besar",
          "sampel_kecil"
        ],
        conflictTarget: "id",
        updateColumns: [
          "sppg_profile_id",
          "hari_ke",
          "tanggal",
          "nama_unit",
          "tipe_unit",
          "kategori",
          "balita_target_id",
          "porsi_besar",
          "porsi_kecil",
          "bumil",
          "busui",
          "alergi_besar",
          "alergi_kecil",
          "sampel_besar",
          "sampel_kecil"
        ],
        rows: pmDateRows
      })
    });
  }
  if (menuRows.length > 0) {
    flushTasks.push({
      label: "master_menu",
      run: () => batchUpsertRows(sql, {
        table: "master_menu",
        columns: [
          "id",
          "user_id",
          "sppg_profile_id",
          "plan_id",
          "plan_title",
          "diet_type",
          "sasaran_ids",
          "hari_ke",
          "tanggal",
          "nama_menu",
          "karbohidrat",
          "lauk_hewani",
          "lauk_nabati",
          "sayur",
          "buah",
          "susu"
        ],
        conflictTarget: "id",
        updateColumns: [
          "sppg_profile_id",
          "plan_title",
          "diet_type",
          "sasaran_ids",
          "hari_ke",
          "tanggal",
          "nama_menu",
          "karbohidrat",
          "lauk_hewani",
          "lauk_nabati",
          "sayur",
          "buah",
          "susu"
        ],
        rows: menuRows
      })
    });
  }
  if (giziRows.length > 0) {
    flushTasks.push({
      label: "sandbox_gizi",
      run: () => batchUpsertRows(sql, {
        table: "sandbox_gizi",
        columns: [
          "id",
          "user_id",
          "tipe_entri",
          "nama_menu_resep",
          "tkpi_id",
          "nama_bahan",
          "berat_bb",
          "harga_satuan",
          "bdd",
          "catatan"
        ],
        conflictTarget: "id",
        updateColumns: [
          "nama_menu_resep",
          "tkpi_id",
          "nama_bahan",
          "berat_bb",
          "harga_satuan",
          "bdd",
          "catatan"
        ],
        rows: giziRows
      })
    });
  }
  if (fcRows.length > 0) {
    flushTasks.push({
      label: "nilai_gizi_food_cost",
      run: () => batchUpsertRows(sql, {
        table: "nilai_gizi_food_cost",
        columns: [
          "id",
          "user_id",
          "sppg_profile_id",
          "hari_ke",
          "tanggal",
          "jenis_menu",
          "kategori_label",
          "porsi_tipe",
          "nama_menu",
          "tkpi_id",
          "nama_bahan",
          "berat_bb",
          "satuan_po",
          "harga_satuan",
          "formula",
          "bdd",
          "buffer_pct",
          "bumbu_pct"
        ],
        conflictTarget: "id",
        updateColumns: [
          "sppg_profile_id",
          "hari_ke",
          "tanggal",
          "nama_menu",
          "tkpi_id",
          "nama_bahan",
          "berat_bb",
          "satuan_po",
          "harga_satuan",
          "formula",
          "bdd",
          "buffer_pct",
          "bumbu_pct"
        ],
        rows: fcRows
      })
    });
  }
  if (poRows.length > 0) {
    flushTasks.push({
      label: "po_bahan",
      run: () => batchUpsertRows(sql, {
        table: "po_bahan",
        columns: [
          "id",
          "user_id",
          "sppg_profile_id",
          "nomor_po",
          "tanggal_po",
          "nama_sheet",
          "nama_pemasok",
          "kontak_pemasok",
          "kategori_bahan",
          "nama_bahan",
          "jumlah",
          "satuan",
          "harga_satuan",
          "total_harga",
          "status_po",
          "keterangan"
        ],
        conflictTarget: "id",
        updateColumns: [
          "sppg_profile_id",
          "tanggal_po",
          "nama_pemasok",
          "nama_bahan",
          "jumlah",
          "satuan",
          "harga_satuan",
          "total_harga",
          "keterangan"
        ],
        rows: poRows
      })
    });
  }
  if (ikssRows.length > 0) {
    flushTasks.push({
      label: "menu_ikss",
      run: () => batchUpsertRows(sql, {
        table: "menu_ikss",
        columns: [
          "id",
          "user_id",
          "sppg_profile_id",
          "group_key",
          "hari_ke",
          "tanggal",
          "nama_menu",
          "jumlah_manfaat",
          "energi_kkal",
          "protein_g",
          "lemak_g",
          "kh_g",
          "serat_g",
          "posted",
          "posted_at",
          "caption"
        ],
        conflictTarget: "id",
        updateColumns: [
          "sppg_profile_id",
          "tanggal",
          "nama_menu",
          "jumlah_manfaat",
          "energi_kkal",
          "protein_g",
          "lemak_g",
          "kh_g",
          "serat_g",
          "posted",
          "posted_at",
          "caption"
        ],
        rows: ikssRows
      })
    });
  }
  if (sopRows.length > 0) {
    flushTasks.push({
      label: "form_sop",
      run: () => batchUpsertRows(sql, {
        table: "form_sop",
        columns: [
          "id",
          "user_id",
          "sppg_profile_id",
          "sub_tab",
          "tanggal",
          "kelompok_sasaran",
          "nama_hidangan_menu",
          "status_hasil",
          "petugas",
          "payload"
        ],
        casts: { 9: "::jsonb" },
        conflictTarget: "id",
        updateColumns: [
          "sppg_profile_id",
          "tanggal",
          "kelompok_sasaran",
          "nama_hidangan_menu",
          "status_hasil",
          "petugas",
          "payload"
        ],
        rows: sopRows,
        maxRowsPerBatch: 20
      })
    });
  }
  if (arsipRows.length > 0) {
    flushTasks.push({
      label: "arsip_dokumen",
      run: () => batchUpsertRows(sql, {
        table: "arsip_dokumen",
        columns: [
          "id",
          "user_id",
          "source",
          "sub_type",
          "title",
          "periode_label",
          "sasaran_summary",
          "is_auto_archive",
          "payload"
        ],
        casts: { 8: "::jsonb" },
        conflictTarget: "id",
        updateColumns: [
          "source",
          "sub_type",
          "title",
          "periode_label",
          "sasaran_summary",
          "is_auto_archive",
          "payload"
        ],
        rows: arsipRows,
        maxRowsPerBatch: 15
      })
    });
  }
  if (flushTasks.length > 0) {
    const settled = await Promise.allSettled(flushTasks.map((t) => t.run()));
    settled.forEach((res, idx) => {
      if (res.status === "fulfilled") {
        projectedRows += res.value;
      } else {
        console.warn(
          `[Neon] Project ${flushTasks[idx].label} warning:`,
          res.reason instanceof Error ? res.reason.message : String(res.reason)
        );
      }
    });
  }
  return { projectedRows, sppgProfileId };
}
async function deletePartitionsFromNeon(userId, deletedPartitionIds) {
  if (!isNeonConfigured() || !SAFE_ID_PATTERN.test(userId)) {
    return { ok: false, deletedCount: 0 };
  }
  const cleanIds = Array.from(
    new Set(
      (deletedPartitionIds || []).map((id) => String(id || "").trim()).filter((id) => SAFE_ID_PATTERN.test(id))
    )
  ).slice(0, 100);
  if (cleanIds.length === 0) return { ok: true, deletedCount: 0 };
  try {
    await ensureNeonSchemaReady();
    const sql = getSqlClient();
    await withNeonRetry(
      () => sql.query(
        `DELETE FROM workspace_partitions WHERE user_id = $1 AND partition_id = ANY($2::text[])`,
        [userId, cleanIds]
      )
    );
    return { ok: true, deletedCount: cleanIds.length };
  } catch (err) {
    console.warn(
      "[Neon] Delete partitions warning:",
      err instanceof Error ? err.message : String(err)
    );
    return { ok: false, deletedCount: 0 };
  }
}
async function syncPartitionsToNeon(userId, partitions, userMeta) {
  if (!isNeonConfigured()) {
    const conn = inspectNeonConnection();
    return {
      ok: false,
      syncedCount: 0,
      projectedRows: 0,
      error: conn.diagnosticMessage || "DATABASE_URL belum diatur di server."
    };
  }
  if (!SAFE_ID_PATTERN.test(userId)) {
    return {
      ok: false,
      syncedCount: 0,
      projectedRows: 0,
      error: "Identitas pengguna tidak valid."
    };
  }
  return enqueueUserNeonTask(userId, async () => {
    let syncedCount = 0;
    let projectedRows = 0;
    try {
      const schemaOk = await withNeonRetry(() => ensureNeonSchemaReady());
      if (!schemaOk) {
        const msg = "Gagal menyiapkan tabel otomatis di Neon. Periksa DATABASE_URL dan pastikan branch sedang aktif.";
        recordNeonMirrorFailure(msg);
        return { ok: false, syncedCount: 0, projectedRows: 0, error: msg };
      }
      const sql = getSqlClient();
      await ensureNeonUser({
        userId,
        email: userMeta?.email,
        displayName: userMeta?.displayName,
        role: userMeta?.role
      });
      const partitionRowsToUpsert = [];
      for (const item of partitions) {
        const partitionId = String(item.partitionId || "").trim();
        const panel = String(item.panel || "").trim();
        const kind = ALLOWED_KINDS.has(String(item.kind || "")) ? String(item.kind) : "panel_base";
        const dataStr = typeof item.data === "string" ? item.data : JSON.stringify(item.data ?? {});
        if (!SAFE_ID_PATTERN.test(partitionId)) continue;
        if (!ALLOWED_PANELS.has(panel)) continue;
        if (Buffer.byteLength(dataStr, "utf8") > MAX_PARTITION_BYTES) continue;
        partitionRowsToUpsert.push({
          key: `${userId}:${partitionId}`,
          values: [
            userId,
            partitionId,
            panel,
            kind,
            item.dateKey ? String(item.dateKey).slice(0, 16) : null,
            dataStr,
            item.txId ? String(item.txId).slice(0, 64) : null,
            Number.isFinite(item.txRevision) ? Math.max(0, Math.floor(Number(item.txRevision))) : 0,
            item.writerId ? String(item.writerId).slice(0, 64) : null
          ]
        });
      }
      if (partitionRowsToUpsert.length > 0) {
        syncedCount = await batchUpsertRows(sql, {
          table: "workspace_partitions",
          columns: [
            "user_id",
            "partition_id",
            "panel",
            "kind",
            "date_key",
            "data",
            "tx_id",
            "tx_revision",
            "writer_id"
          ],
          conflictTarget: "user_id, partition_id",
          updateColumns: ["panel", "kind", "date_key", "data", "tx_id", "tx_revision", "writer_id"],
          rows: partitionRowsToUpsert,
          maxRowsPerBatch: 15,
          maxBytesPerBatch: 18e5
        });
      }
      if (userMeta?.deletedPartitionIds?.length) {
        await deletePartitionsFromNeon(userId, userMeta.deletedPartitionIds);
      }
      const projRes = await projectPartitionsToRelationalTables(
        sql,
        userId,
        partitions,
        userMeta?.namaSPPG
      );
      projectedRows = projRes.projectedRows;
      recordNeonMirrorSuccess(syncedCount);
      return { ok: true, syncedCount, projectedRows };
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : "Gagal menyimpan partisi ke Neon.";
      if (errMsg.includes("23503") || errMsg.toLowerCase().includes("foreign key")) {
        ensuredNeonUsersCache.delete(userId);
        userSppgProfileCache.delete(userId);
      }
      console.error("[Neon] Sync partitions failed:", errMsg);
      const safeErr = "Gagal menyimpan partisi ke Neon. Pastikan DATABASE_URL valid dan branch aktif.";
      recordNeonMirrorFailure(safeErr);
      return {
        ok: false,
        syncedCount,
        projectedRows,
        error: safeErr
      };
    }
  });
}
async function loadWorkspaceFromNeon(userId) {
  if (!isNeonConfigured()) {
    const conn = inspectNeonConnection();
    return {
      ok: false,
      partitions: [],
      error: conn.diagnosticMessage || "DATABASE_URL belum diatur di server."
    };
  }
  if (!SAFE_ID_PATTERN.test(userId)) {
    return { ok: false, partitions: [], error: "Identitas pengguna tidak valid." };
  }
  try {
    await withNeonRetry(() => ensureNeonSchemaReady());
    const sql = getSqlClient();
    const rows = await withNeonRetry(
      () => sql.query(
        `SELECT wp.partition_id, wp.user_id, u.email AS owner_email,
                wp.panel, wp.kind, wp.date_key, wp.data, wp.updated_at
         FROM workspace_partitions wp
         INNER JOIN users u ON u.id = wp.user_id
         WHERE wp.user_id = $1
         ORDER BY wp.updated_at DESC`,
        [userId]
      )
    );
    return {
      ok: true,
      partitions: rows.map((r) => ({
        partitionId: r.partition_id,
        userId: r.user_id,
        ownerEmail: r.owner_email || "",
        panel: r.panel,
        kind: r.kind,
        dateKey: r.date_key,
        data: r.data,
        updatedAt: String(r.updated_at)
      }))
    };
  } catch (err) {
    console.error("[Neon] Load workspace failed:", err instanceof Error ? err.message : String(err));
    return {
      ok: false,
      partitions: [],
      error: "Gagal memuat data dari Neon PostgreSQL."
    };
  }
}
async function resetNeonUserData(params) {
  if (!isNeonConfigured()) {
    return { ok: false, clearedTables: 0, error: "DATABASE_URL belum diatur di server." };
  }
  try {
    const sql = getSqlClient();
    const existingRows = await sql.query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`
    );
    const existingSet = new Set(existingRows.map((r) => String(r.table_name)));
    let clearedTables = 0;
    for (const table of USER_DATA_TABLES) {
      if (!existingSet.has(table)) continue;
      if (params.resetAllUsers) {
        await sql.query(`TRUNCATE TABLE ${table} CASCADE`);
      } else {
        await sql.query(`DELETE FROM ${table} WHERE user_id = $1`, [params.userId]);
      }
      clearedTables += 1;
    }
    if (params.resetAllUsers) {
      userSppgProfileCache.clear();
    } else {
      userSppgProfileCache.delete(params.userId);
    }
    return { ok: true, clearedTables };
  } catch (err) {
    console.error("[Neon] Reset user data failed:", err instanceof Error ? err.message : String(err));
    return {
      ok: false,
      clearedTables: 0,
      error: "Gagal mereset data pengguna di Neon PostgreSQL."
    };
  }
}
async function listNeonComments(userId) {
  if (!isNeonConfigured()) {
    const conn = inspectNeonConnection();
    return {
      ok: false,
      comments: [],
      error: conn.diagnosticMessage || "DATABASE_URL belum diatur di server."
    };
  }
  if (!SAFE_ID_PATTERN.test(userId)) {
    return { ok: false, comments: [], error: "Identitas pengguna tidak valid." };
  }
  try {
    await withNeonRetry(() => ensureNeonSchemaReady());
    const sql = getSqlClient();
    const rows = await withNeonRetry(
      () => sql.query(
        `SELECT c.id, c.user_id, c.comment,
                COALESCE(NULLIF(c.author_name, ''), u.display_name, '') AS author_name,
                COALESCE(NULLIF(c.author_email, ''), u.email, '') AS author_email,
                c.created_at, c.created_at_ms
         FROM comments c
         INNER JOIN users u ON u.id = c.user_id
         WHERE c.user_id = $1
         ORDER BY c.created_at_ms DESC
         LIMIT 50`,
        [userId]
      )
    );
    return {
      ok: true,
      comments: rows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        comment: r.comment,
        authorName: r.author_name,
        authorEmail: r.author_email,
        createdAt: String(r.created_at),
        createdAtMs: Number(r.created_at_ms || 0)
      }))
    };
  } catch (err) {
    console.error("[Neon] List comments failed:", err instanceof Error ? err.message : String(err));
    return { ok: false, comments: [], error: "Gagal memuat komentar dari Neon PostgreSQL." };
  }
}
async function insertNeonComment(params) {
  if (!isNeonConfigured()) {
    const conn = inspectNeonConnection();
    return {
      ok: false,
      error: conn.diagnosticMessage || "DATABASE_URL belum diatur di server."
    };
  }
  if (!SAFE_ID_PATTERN.test(params.userId)) {
    return { ok: false, error: "Identitas pengguna tidak valid." };
  }
  const cleanComment = String(params.comment || "").trim();
  if (!cleanComment || cleanComment.length > MAX_COMMENT_LENGTH) {
    return { ok: false, error: `Komentar harus 1\u2013${MAX_COMMENT_LENGTH} karakter.` };
  }
  const safeId = params.id && SAFE_ID_PATTERN.test(params.id) ? params.id : `cmt_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const createdMs = Number.isFinite(params.createdAtMs) ? Math.max(0, Math.floor(Number(params.createdAtMs))) : Date.now();
  try {
    await withNeonRetry(() => ensureNeonSchemaReady());
    await ensureNeonUser({
      userId: params.userId,
      email: params.authorEmail,
      displayName: params.authorName,
      role: params.role
    });
    const sql = getSqlClient();
    await withNeonRetry(
      () => sql.query(
        `INSERT INTO comments (id, user_id, comment, author_name, author_email, created_at, created_at_ms)
         VALUES ($1, $2, $3, $4, $5, now(), $6)
         ON CONFLICT (id) DO UPDATE SET
           comment = EXCLUDED.comment,
           author_name = EXCLUDED.author_name,
           author_email = EXCLUDED.author_email`,
        [
          safeId,
          params.userId,
          cleanComment,
          String(params.authorName || "").slice(0, 160),
          String(params.authorEmail || "").slice(0, 256),
          createdMs
        ]
      )
    );
    return { ok: true, id: safeId };
  } catch (err) {
    console.error("[Neon] Insert comment failed:", err instanceof Error ? err.message : String(err));
    return { ok: false, error: "Gagal menyimpan komentar ke Neon PostgreSQL." };
  }
}
async function deleteNeonComment(params) {
  if (!isNeonConfigured()) {
    const conn = inspectNeonConnection();
    return {
      ok: false,
      error: conn.diagnosticMessage || "DATABASE_URL belum diatur di server."
    };
  }
  if (!SAFE_ID_PATTERN.test(params.userId) || !SAFE_ID_PATTERN.test(params.commentId)) {
    return { ok: false, error: "ID komentar atau pengguna tidak valid." };
  }
  try {
    await withNeonRetry(() => ensureNeonSchemaReady());
    const sql = getSqlClient();
    await withNeonRetry(
      () => sql.query(
        `DELETE FROM comments WHERE id = $1 AND user_id = $2`,
        [params.commentId, params.userId]
      )
    );
    return { ok: true };
  } catch (err) {
    console.error("[Neon] Delete comment failed:", err instanceof Error ? err.message : String(err));
    return { ok: false, error: "Gagal menghapus komentar dari Neon PostgreSQL." };
  }
}

// server.ts
var __filename = fileURLToPath(import.meta.url);
var __dirname = path.dirname(__filename);
var readCliFlag = (flag) => {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === flag && i + 1 < args.length) return args[i + 1];
    if (arg.startsWith(`${flag}=`)) return arg.slice(flag.length + 1);
  }
  return void 0;
};
var resolveServerPort = () => {
  const cliPort = Number(readCliFlag("--port"));
  if (Number.isFinite(cliPort) && cliPort > 0) return cliPort;
  const envPort = Number(process.env.PORT);
  const nginxPort = Number(process.env.NGINX_PORT);
  const defaultAppPort = Number(process.env.DEFAULT_APP_PORT || 3e3);
  if (process.env.NODE_ENV !== "production" && Number.isFinite(envPort) && Number.isFinite(nginxPort) && envPort === nginxPort) {
    return Number.isFinite(defaultAppPort) && defaultAppPort > 0 ? defaultAppPort : 3e3;
  }
  return Number.isFinite(envPort) && envPort > 0 ? envPort : 3e3;
};
var PORT = resolveServerPort();
var HOST = readCliFlag("--host") || "0.0.0.0";
var OTP_TTL_MS = 10 * 60 * 1e3;
var OTP_RESEND_COOLDOWN_MS = 15 * 1e3;
var OTP_MAX_ATTEMPTS = 5;
var OTP_HMAC_SECRET = process.env.OTP_SECRET || process.env.SMTP_PASS || process.env.RESEND_API_KEY || "sispermbg_gizisync_otp_signing_secret_v1";
var otpChallenges = /* @__PURE__ */ new Map();
var usedNonces = /* @__PURE__ */ new Set();
var normalizeEmail = (email) => {
  if (typeof email !== "string") return "";
  return email.trim().toLowerCase();
};
var isValidEmail = (email) => {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 256;
};
var hashOtpCode = (email, code, nonce) => {
  return crypto3.createHmac("sha256", OTP_HMAC_SECRET).update(`${email}|${code}|${nonce}`).digest("hex");
};
var signVerificationToken = (payload) => {
  const encodedPayload = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = crypto3.createHmac("sha256", OTP_HMAC_SECRET).update(encodedPayload).digest("base64url");
  return `${encodedPayload}.${signature}`;
};
var verifyAndDecodeToken = (token) => {
  if (!token || typeof token !== "string" || !token.includes(".")) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encodedPayload, signature] = parts;
  const expectedSig = crypto3.createHmac("sha256", OTP_HMAC_SECRET).update(encodedPayload).digest("base64url");
  const sigBuf = Buffer.from(signature, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expectedBuf.length || !crypto3.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8"));
    if (typeof parsed?.email === "string" && typeof parsed?.nonce === "string" && typeof parsed?.codeHash === "string" && typeof parsed?.expiresAt === "number") {
      return parsed;
    }
  } catch {
    return null;
  }
  return null;
};
var extractClientIp = (req) => {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim()) {
    const first = forwarded.split(",")[0].trim();
    return first.replace(/^::ffff:/i, "");
  }
  if (Array.isArray(forwarded) && forwarded.length > 0) {
    return forwarded[0].trim().replace(/^::ffff:/i, "");
  }
  const realIp = req.headers["x-real-ip"];
  if (typeof realIp === "string" && realIp.trim()) {
    return realIp.trim().replace(/^::ffff:/i, "");
  }
  const remote = req.socket?.remoteAddress || req.ip || "";
  const clean = remote.replace(/^::ffff:/i, "");
  if (clean === "::1" || clean === "127.0.0.1") return "127.0.0.1 (Lokal)";
  return clean || "Terdeteksi Otomatis";
};
var buildVerificationEmailHtml = (params) => {
  const safeName = (params.namaLengkap || "Pengguna SISPERMBG").replace(/[<>]/g, "");
  const safeSppg = (params.namaSPPG || "Satuan Pelayanan Pemenuhan Gizi").replace(/[<>]/g, "");
  return `
    <div style="font-family: Arial, Helvetica, sans-serif; max-width: 560px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden;">
      <div style="background: linear-gradient(135deg, #112461, #1e3a8a); padding: 24px 28px; color: #ffffff; text-align: center;">
        <div style="font-size: 12px; font-weight: 700; letter-spacing: 2px; color: #34d399; text-transform: uppercase;">GIZISYNC \xB7 SISPERMBG</div>
        <h2 style="margin: 8px 0 0; font-size: 20px; font-weight: 800;">Kode Verifikasi Pendaftaran Akun</h2>
      </div>
      <div style="padding: 28px; color: #1e293b; font-size: 14px; line-height: 1.6;">
        <p style="margin: 0 0 12px;">Halo <strong>${safeName}</strong>,</p>
        <p style="margin: 0 0 18px;">
          Terima kasih telah mendaftar pada sistem <strong>SISPERMBG (${safeSppg})</strong>.
          Masukkan kode verifikasi 6 digit berikut pada halaman pendaftaran untuk mengaktifkan akun Anda secara langsung:
        </p>
        <div style="background: #f1f5f9; border: 2px dashed #4f46e5; border-radius: 12px; padding: 18px; text-align: center; margin: 20px 0;">
          <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #64748b; font-weight: 700; margin-bottom: 6px;">Kode Verifikasi Anda</div>
          <div style="font-size: 34px; font-weight: 900; letter-spacing: 10px; color: #112461; font-family: 'Courier New', monospace;">${params.code}</div>
        </div>
        <p style="margin: 0 0 10px; font-size: 13px; color: #475569;">
          Kode ini berlaku selama <strong>10 menit</strong>. Setelah berhasil divalidasi, akun Anda otomatis aktif dan terhubung di Panel Admin.
        </p>
        <p style="margin: 0; font-size: 12px; color: #94a3b8;">
          Jika Anda tidak merasa melakukan pendaftaran menggunakan email ${params.email}, abaikan pesan ini.
        </p>
      </div>
      <div style="background: #f8fafc; padding: 14px 28px; text-align: center; font-size: 11px; color: #94a3b8; border-top: 1px solid #e2e8f0;">
        \xA9 2026 GiziSync \xB7 Sistem Perencanaan & Pemantauan Gizi Nasional (SISPERMBG)
      </div>
    </div>
  `;
};
var sendVerificationEmail = async (params) => {
  const subject = `[SISPERMBG] Kode Verifikasi Pendaftaran Anda: ${params.code}`;
  const html = buildVerificationEmailHtml(params);
  const text = `Halo ${params.namaLengkap || "Pengguna"},

Kode verifikasi pendaftaran SISPERMBG (${params.namaSPPG || "SPPG"}) Anda adalah: ${params.code}

Kode berlaku selama 10 menit. Masukkan kode tersebut di aplikasi untuk mengaktifkan akun Anda secara otomatis.`;
  const resendApiKey = process.env.RESEND_API_KEY?.trim();
  if (resendApiKey && resendApiKey !== "MY_RESEND_API_KEY") {
    try {
      const fromAddress = process.env.SMTP_FROM?.trim() || "SISPERMBG GiziSync <onboarding@resend.dev>";
      const resp = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          from: fromAddress,
          to: [params.email],
          subject,
          html,
          text
        })
      });
      if (resp.ok) {
        return { delivered: true, provider: "resend" };
      }
      const errText = await resp.text();
      console.warn("[OTP Email] Resend API error:", errText);
    } catch (err) {
      console.warn("[OTP Email] Resend fetch error:", err);
    }
  }
  const smtpUser = process.env.SMTP_USER?.trim();
  const smtpPass = process.env.SMTP_PASS?.trim();
  if (smtpUser && smtpPass && smtpUser !== "MY_SMTP_USER" && smtpPass !== "MY_SMTP_PASS") {
    try {
      const smtpHost = process.env.SMTP_HOST?.trim() || "smtp.gmail.com";
      const smtpPort = Number(process.env.SMTP_PORT || 465);
      const secure = process.env.SMTP_SECURE ? process.env.SMTP_SECURE === "true" : smtpPort === 465;
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure,
        auth: {
          user: smtpUser,
          pass: smtpPass
        }
      });
      const fromAddress = process.env.SMTP_FROM?.trim() || `SISPERMBG GiziSync <${smtpUser}>`;
      await transporter.sendMail({
        from: fromAddress,
        to: params.email,
        subject,
        text,
        html
      });
      return { delivered: true, provider: "smtp" };
    } catch (err) {
      console.warn("[OTP Email] SMTP error:", err?.message || err);
      return {
        delivered: false,
        provider: "preview",
        errorDetail: err?.message || "Gagal terhubung ke server SMTP."
      };
    }
  }
  return { delivered: false, provider: "preview" };
};
var REALTIME_CACHE_FILE = path.join("/tmp", "sispermbg_realtime_hub_v1.json");
var USER_BACKUP_CACHE_FILE = path.join("/tmp", "sispermbg_user_backups_v1.json");
var PARTITIONED_BACKUP_ROOT = path.join("/tmp", "sispermbg_vault_v2");
var AUDIT_LOG_CACHE_FILE = path.join("/tmp", "sispermbg_audit_logs_v1.json");
var BACKUP_DB_CONFIG_FILE = path.join("/tmp", "sispermbg_backup_db_config_v1.json");
var GLOBAL_ACCESS_RESET_FLOOR_ISO = "2026-11-24T11:38:00.000Z";
var GLOBAL_ACCESS_RESET_FLOOR_MS = Date.parse(GLOBAL_ACCESS_RESET_FLOOR_ISO);
var REVOKED_ACCESS_WAITING_NOTE = "Akses diputus oleh Admin \u2014 silakan ajukan / minta akses kembali terlebih dahulu";
var MAIN_ADMIN_EMAILS = /* @__PURE__ */ new Set([
  "syukriyusuf82@gmail.com",
  "sukriyusuf82@gmail.com",
  "syukriyusuf00@gmail.com"
]);
var VALID_AUDIT_CATEGORIES = /* @__PURE__ */ new Set([
  "acc",
  "penangguhan",
  "pemblokiran",
  "perpanjangan",
  "kuota_kontrol",
  "pendaftaran",
  "aksi_massal",
  "reset_data",
  "penghapusan"
]);
var VALID_STORAGE_PANELS = /* @__PURE__ */ new Set([
  "sppg",
  "penerima",
  "menu",
  "foodcost",
  "ikss",
  "sop",
  "nota",
  "gizi",
  "arsip"
]);
var realtimeUsers = /* @__PURE__ */ new Map();
var realtimeDevices = /* @__PURE__ */ new Map();
var cachedSheetUsers = /* @__PURE__ */ new Map();
var userWorkspaceBackups = /* @__PURE__ */ new Map();
var userPartitionMaps = /* @__PURE__ */ new Map();
var userPartitionHashes = /* @__PURE__ */ new Map();
var deletedAccountTombstones = /* @__PURE__ */ new Map();
var verifiedTokenCache = /* @__PURE__ */ new Map();
var auditLogs = [];
var MAX_AUDIT_LOGS = 2500;
var sheetSyncConfig = null;
var lastPublicSheetFetchAt = 0;
var activeAccessResetFloorIso = GLOBAL_ACCESS_RESET_FLOOR_ISO;
var activeAccessResetFloorMs = GLOBAL_ACCESS_RESET_FLOOR_MS;
var resetFloorAppliedIso = "";
var sseClients = /* @__PURE__ */ new Set();
var recentAccessRequests = [];
var persistTimer = null;
var backupPersistTimer = null;
var auditPersistTimer = null;
var autoWebhookTimer = null;
var loadAuditLogsFromDisk = () => {
  try {
    if (!fs.existsSync(AUDIT_LOG_CACHE_FILE)) return;
    const raw = fs.readFileSync(AUDIT_LOG_CACHE_FILE, "utf8");
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed?.logs)) {
      auditLogs.length = 0;
      for (const item of parsed.logs) {
        if (item && typeof item.id === "string" && typeof item.timestamp === "string" && VALID_AUDIT_CATEGORIES.has(item.category)) {
          auditLogs.push(item);
          if (auditLogs.length >= MAX_AUDIT_LOGS) break;
        }
      }
    }
  } catch (err) {
    console.warn("[AuditLog] Notice loading audit logs:", err);
  }
};
var schedulePersistAuditLogs = () => {
  if (auditPersistTimer) return;
  auditPersistTimer = setTimeout(() => {
    auditPersistTimer = null;
    try {
      const payload = {
        updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
        logs: auditLogs.slice(0, MAX_AUDIT_LOGS)
      };
      fs.writeFileSync(AUDIT_LOG_CACHE_FILE, JSON.stringify(payload), "utf8");
    } catch (err) {
      console.warn("[AuditLog] Notice writing audit logs:", err);
    }
  }, 350);
};
var resolveVerifiedActorInfo = (verified) => {
  const email = normalizeEmail(verified.email);
  let matchedUser = verified.uid ? realtimeUsers.get(verified.uid) || null : null;
  if (!matchedUser && email) {
    for (const u of realtimeUsers.values()) {
      if (normalizeEmail(u?.email) === email) {
        matchedUser = u;
        break;
      }
    }
  }
  const fallbackName = email ? email.split("@")[0] : "Administrator";
  return {
    actorUid: clampField(verified.uid, 128) || "system",
    actorName: clampField(matchedUser?.namaLengkap || "", 160) || fallbackName,
    actorEmail: email || "sistem@sispermbg.local",
    actorRole: verified.isMainAdmin ? "MAIN_ADMIN" : verified.isAdmin ? "ADMIN" : "SYSTEM"
  };
};
var recordServerAuditLog = (input) => {
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const safeChanges = Array.isArray(input.changes) ? input.changes.filter((c) => c && typeof c.field === "string").slice(0, 12).map((c) => ({
    field: clampField(c.field, 80),
    before: clampField(String(c.before ?? "\u2014"), 240) || "\u2014",
    after: clampField(String(c.after ?? "\u2014"), 240) || "\u2014"
  })) : [];
  const entry = {
    id: `audit_${Date.now()}_${crypto3.randomBytes(4).toString("hex")}`,
    timestamp: nowIso,
    category: VALID_AUDIT_CATEGORIES.has(input.category) ? input.category : "kuota_kontrol",
    actionLabel: clampField(input.actionLabel, 140) || "Perubahan Akses",
    actorUid: clampField(input.actorUid, 128) || "system",
    actorName: clampField(input.actorName, 160) || "Admin SISPERMBG",
    actorEmail: normalizeEmail(input.actorEmail) || "sistem@sispermbg.local",
    actorRole: input.actorRole === "MAIN_ADMIN" || input.actorRole === "ADMIN" ? input.actorRole : "SYSTEM",
    targetUid: clampField(input.targetUid || "", 128),
    targetEmail: normalizeEmail(input.targetEmail || "") || "-",
    targetName: clampField(input.targetName || "", 160) || "-",
    targetSppg: clampField(input.targetSppg || "", 160) || "-",
    summary: clampField(input.summary, 420) || "Perubahan status akses pengguna",
    changes: safeChanges
  };
  auditLogs.unshift(entry);
  if (auditLogs.length > MAX_AUDIT_LOGS) {
    auditLogs.length = MAX_AUDIT_LOGS;
  }
  schedulePersistAuditLogs();
  broadcastRealtimeEvent("audit_log_added", entry);
  return entry;
};
var resolveAccessRequestNotification = (uid, email) => {
  const cleanEmail = normalizeEmail(email);
  const cleanUid = clampField(uid, 128);
  if (!cleanEmail && !cleanUid) return;
  let removed = false;
  for (let i = recentAccessRequests.length - 1; i >= 0; i--) {
    const item = recentAccessRequests[i];
    if (cleanEmail && normalizeEmail(item.email) === cleanEmail || cleanUid && item.uid === cleanUid) {
      recentAccessRequests.splice(i, 1);
      removed = true;
    }
  }
  if (removed) {
    broadcastRealtimeEvent("admin_access_request_resolved", {
      uid: cleanUid,
      email: cleanEmail
    });
  }
};
var readFirebaseAppletConfigFile = () => {
  const candidates = [
    path.resolve(__dirname, "firebase-applet-config.json"),
    path.resolve(process.cwd(), "firebase-applet-config.json")
  ];
  for (const cfgPath of candidates) {
    try {
      if (fs.existsSync(cfgPath)) {
        const parsed = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
        if (parsed && typeof parsed === "object") return parsed;
      }
    } catch {
    }
  }
  return null;
};
var getFirebaseWebApiKey = () => {
  const envKey = String(
    process.env.FIREBASE_API_KEY || process.env.VITE_FIREBASE_API_KEY || ""
  ).trim();
  if (envKey) return envKey;
  const parsed = readFirebaseAppletConfigFile();
  if (typeof parsed?.apiKey === "string") return parsed.apiKey.trim();
  return "";
};
var hashPartitionPayload = (data) => {
  try {
    const serialized = JSON.stringify(data ?? null);
    return crypto3.createHash("sha256").update(serialized).digest("hex");
  } catch {
    return crypto3.createHash("sha256").update("null").digest("hex");
  }
};
var sanitizePartitionRelativePath = (rawPath, fallbackId, panel, kind, dateKey) => {
  const defaultRel = kind === "panel_date" && dateKey && /^\d{4}-\d{2}-\d{2}$/.test(dateKey) ? `dates/${dateKey}/${panel}.json` : fallbackId.startsWith("arsip_p_") ? `arsip/periods/${fallbackId}.json` : fallbackId.startsWith("arsip_d_") ? `arsip/docs/${fallbackId}.json` : `panels/${fallbackId.replace(/^panel_/, "")}.json`;
  if (typeof rawPath !== "string" || !rawPath.trim()) return defaultRel;
  const segments = rawPath.trim().replace(/\\/g, "/").split("/").map((s) => s.trim()).filter((s) => Boolean(s) && s !== "." && s !== ".." && /^[a-zA-Z0-9._-]+$/.test(s));
  if (segments.length < 2 || !segments[segments.length - 1].endsWith(".json")) {
    return defaultRel;
  }
  return segments.join("/");
};
var normalizeIncomingPartitions = (rawList) => {
  const out = [];
  for (const item of rawList) {
    if (!item || typeof item !== "object") continue;
    const rawId = clampField(item.partitionId || "", 120);
    if (!rawId || !/^[a-zA-Z0-9_-]+$/.test(rawId)) continue;
    const panel = String(item.panel || "").trim();
    if (!VALID_STORAGE_PANELS.has(panel)) continue;
    const rawKind = String(item.kind || "").trim();
    const kind = rawKind === "panel_date" || rawKind === "panel_item" ? rawKind : "panel_base";
    const rawDateKey = typeof item.dateKey === "string" && /^\d{4}-\d{2}-\d{2}$/.test(item.dateKey.trim()) ? item.dateKey.trim() : void 0;
    const subKey = typeof item.subKey === "string" && item.subKey.trim() ? clampField(item.subKey.trim(), 120) : void 0;
    const relativePath = sanitizePartitionRelativePath(
      item.relativePath,
      rawId,
      panel,
      kind,
      rawDateKey
    );
    out.push({
      partitionId: rawId,
      panel,
      kind,
      ...rawDateKey ? { dateKey: rawDateKey } : {},
      ...subKey ? { subKey } : {},
      relativePath,
      data: item.data
    });
  }
  return out;
};
var buildPartitionManifest = (record, partMap, hashes) => {
  const partitionHashes = {};
  const partitionPaths = {};
  const sortedIds = Array.from(partMap.keys()).sort();
  for (const pid of sortedIds) {
    const part = partMap.get(pid);
    partitionHashes[pid] = hashes[pid] || hashPartitionPayload(part.data);
    partitionPaths[pid] = part.relativePath;
  }
  return {
    format: "sispermbg_partitioned_v1",
    uid: record.uid,
    email: record.email || "",
    namaLengkap: record.namaLengkap || "",
    namaSPPG: record.namaSPPG || "",
    schemaVersion: Number(record.workspace?.schemaVersion || 3),
    updatedAtMs: Number(record.updatedAtMs) || Date.now(),
    updatedAtIso: record.updatedAtIso || (/* @__PURE__ */ new Date()).toISOString(),
    partitionHashes,
    partitionPaths
  };
};
var syncUserPartitionIndex = (uid, incomingPartitions, options) => {
  let partMap = userPartitionMaps.get(uid);
  let hashes = userPartitionHashes.get(uid);
  if (!partMap) {
    partMap = /* @__PURE__ */ new Map();
    userPartitionMaps.set(uid, partMap);
  }
  if (!hashes) {
    hashes = {};
    userPartitionHashes.set(uid, hashes);
  }
  const changedPartitions = [];
  const deletedPartitions = [];
  if (options?.replaceAll) {
    const incomingIds = new Set(incomingPartitions.map((p) => p.partitionId));
    for (const [oldId, oldPart] of partMap.entries()) {
      if (!incomingIds.has(oldId)) {
        deletedPartitions.push({ partitionId: oldId, relativePath: oldPart.relativePath });
        partMap.delete(oldId);
        delete hashes[oldId];
      }
    }
  } else {
    const explicitDeleted = new Set(options?.deletedPartitionIds || []);
    if (Array.isArray(options?.expectedPartitionIds) && options.expectedPartitionIds.length > 0) {
      const expectedSet = new Set(options.expectedPartitionIds);
      for (const existingId of partMap.keys()) {
        if (!expectedSet.has(existingId)) {
          explicitDeleted.add(existingId);
        }
      }
    }
    for (const delId of explicitDeleted) {
      const prevPart = partMap.get(delId);
      if (prevPart) {
        deletedPartitions.push({ partitionId: delId, relativePath: prevPart.relativePath });
        partMap.delete(delId);
      }
      delete hashes[delId];
    }
  }
  for (const part of incomingPartitions) {
    const nextHash = hashPartitionPayload(part.data);
    const prevHash = hashes[part.partitionId];
    const prevPart = partMap.get(part.partitionId);
    if (prevHash !== nextHash || prevPart?.relativePath !== part.relativePath) {
      changedPartitions.push(part);
    }
    if (prevPart && prevPart.relativePath !== part.relativePath) {
      deletedPartitions.push({
        partitionId: part.partitionId,
        relativePath: prevPart.relativePath
      });
    }
    partMap.set(part.partitionId, part);
    hashes[part.partitionId] = nextHash;
  }
  return { partMap, hashes, changedPartitions, deletedPartitions };
};
var resolveSafePartitionDiskPath = (uidDir, relativePath) => {
  const resolvedBase = path.resolve(uidDir);
  const resolvedTarget = path.resolve(uidDir, relativePath);
  if (!resolvedTarget.startsWith(`${resolvedBase}${path.sep}`)) return null;
  return resolvedTarget;
};
var persistUserPartitionsToDisk = (record, partMap, hashes, changedPartitions, deletedPartitions) => {
  try {
    const safeUid = sanitizeGithubSafeUid(record.uid);
    const uidDir = path.join(PARTITIONED_BACKUP_ROOT, safeUid);
    fs.mkdirSync(uidDir, { recursive: true });
    for (const del of deletedPartitions) {
      const target = resolveSafePartitionDiskPath(uidDir, del.relativePath);
      if (target && fs.existsSync(target)) {
        try {
          fs.unlinkSync(target);
        } catch {
        }
      }
    }
    for (const part of changedPartitions) {
      const target = resolveSafePartitionDiskPath(uidDir, part.relativePath);
      if (!target) continue;
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(
        target,
        JSON.stringify({
          partitionId: part.partitionId,
          panel: part.panel,
          kind: part.kind,
          ...part.dateKey ? { dateKey: part.dateKey } : {},
          ...part.subKey ? { subKey: part.subKey } : {},
          relativePath: part.relativePath,
          updatedAtMs: record.updatedAtMs,
          hash: hashes[part.partitionId] || hashPartitionPayload(part.data),
          data: part.data
        }),
        "utf8"
      );
    }
    const manifest = buildPartitionManifest(record, partMap, hashes);
    fs.writeFileSync(path.join(uidDir, "manifest.json"), JSON.stringify(manifest), "utf8");
  } catch (err) {
    console.warn("[BackupVaultV2] Notice writing partitioned backup:", err);
  }
};
var loadUserBackupsFromDisk = () => {
  try {
    if (fs.existsSync(USER_BACKUP_CACHE_FILE)) {
      const raw = fs.readFileSync(USER_BACKUP_CACHE_FILE, "utf8");
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.backups)) {
        parsed.backups.forEach((b) => {
          if (b && typeof b.uid === "string" && b.uid && b.workspace && typeof b.workspace === "object") {
            userWorkspaceBackups.set(b.uid, b);
            const extracted = extractWorkspacePartitions(b.workspace);
            syncUserPartitionIndex(b.uid, extracted, { replaceAll: true });
          }
        });
      }
    }
  } catch (err) {
    console.warn("[BackupRelay] Notice loading legacy backups:", err);
  }
  try {
    if (!fs.existsSync(PARTITIONED_BACKUP_ROOT)) return;
    const uidDirs = fs.readdirSync(PARTITIONED_BACKUP_ROOT, { withFileTypes: true });
    for (const dirEnt of uidDirs) {
      if (!dirEnt.isDirectory()) continue;
      const uidDir = path.join(PARTITIONED_BACKUP_ROOT, dirEnt.name);
      const manifestFile = path.join(uidDir, "manifest.json");
      if (!fs.existsSync(manifestFile)) continue;
      try {
        const manifestRaw = fs.readFileSync(manifestFile, "utf8");
        const manifest = JSON.parse(manifestRaw);
        if (!manifest || typeof manifest.uid !== "string" || !manifest.partitionPaths) continue;
        const loadedParts = [];
        const loadedHashes = {};
        for (const [pid, relPath] of Object.entries(manifest.partitionPaths)) {
          const filePath = resolveSafePartitionDiskPath(uidDir, relPath);
          if (!filePath || !fs.existsSync(filePath)) continue;
          try {
            const partJson = JSON.parse(fs.readFileSync(filePath, "utf8"));
            if (!partJson || !VALID_STORAGE_PANELS.has(partJson.panel)) continue;
            loadedParts.push({
              partitionId: String(partJson.partitionId || pid),
              panel: partJson.panel,
              kind: partJson.kind || "panel_base",
              ...partJson.dateKey ? { dateKey: partJson.dateKey } : {},
              ...partJson.subKey ? { subKey: partJson.subKey } : {},
              relativePath: relPath,
              data: partJson.data
            });
            loadedHashes[pid] = typeof partJson.hash === "string" ? partJson.hash : manifest.partitionHashes?.[pid] || hashPartitionPayload(partJson.data);
          } catch {
          }
        }
        if (loadedParts.length === 0) continue;
        const existingBackup = userWorkspaceBackups.get(manifest.uid);
        if (existingBackup && Number(existingBackup.updatedAtMs || 0) > Number(manifest.updatedAtMs || 0)) {
          continue;
        }
        const reassembled = reassembleWorkspaceFromPartitions(loadedParts);
        const workspace = {
          ...reassembled,
          uid: manifest.uid,
          email: manifest.email || "",
          schemaVersion: Number(manifest.schemaVersion || 3),
          updatedAtMs: Number(manifest.updatedAtMs || Date.now())
        };
        const partMap = /* @__PURE__ */ new Map();
        loadedParts.forEach((p) => partMap.set(p.partitionId, p));
        userPartitionMaps.set(manifest.uid, partMap);
        userPartitionHashes.set(manifest.uid, loadedHashes);
        userWorkspaceBackups.set(manifest.uid, {
          uid: manifest.uid,
          email: manifest.email || "",
          namaLengkap: manifest.namaLengkap || "",
          namaSPPG: manifest.namaSPPG || "",
          updatedAtMs: Number(manifest.updatedAtMs || Date.now()),
          updatedAtIso: manifest.updatedAtIso || (/* @__PURE__ */ new Date()).toISOString(),
          workspace
        });
      } catch {
      }
    }
  } catch (err) {
    console.warn("[BackupVaultV2] Notice scanning partitioned backups:", err);
  }
};
var schedulePersistUserBackups = () => {
  if (backupPersistTimer) return;
  backupPersistTimer = setTimeout(() => {
    backupPersistTimer = null;
    try {
      const payload = {
        updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
        backups: Array.from(userWorkspaceBackups.values())
      };
      fs.writeFileSync(USER_BACKUP_CACHE_FILE, JSON.stringify(payload), "utf8");
    } catch (err) {
      console.warn("[BackupRelay] Notice writing backups:", err);
    }
  }, 1500);
};
var clampPayloadWarnKb = (rawVal) => {
  const num = Number(rawVal);
  if (!Number.isFinite(num)) return 700;
  return Math.min(950, Math.max(200, Math.round(num)));
};
var DEFAULT_BACKUP_GITHUB_BRANCH = "main";
var DEFAULT_BACKUP_GITHUB_PATH = "backups/sispermbg";
var pickNonEmptyString = (...candidates) => {
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim()) {
      return candidate.trim();
    }
  }
  return "";
};
var normalizeGithubRepo = (rawRepo) => {
  let cleaned = String(rawRepo || "").trim();
  if (!cleaned) return "";
  cleaned = cleaned.replace(/\s*\/\s*/g, "/").replace(/^https?:\/\/(www\.)?github\.com\//i, "").replace(/^(www\.)?github\.com\//i, "").replace(/^git@github\.com:/i, "").replace(/[?#].*$/, "").replace(/\.git$/i, "").replace(/^\/+|\/+$/g, "");
  const parts = cleaned.split("/").map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]}/${parts[1]}`;
  }
  return cleaned;
};
var isValidGithubRepo = (rawRepo) => {
  const normalized = normalizeGithubRepo(rawRepo);
  return /^[a-zA-Z0-9._-]{1,100}\/[a-zA-Z0-9._-]{1,100}$/.test(normalized);
};
var isValidGithubRepoSlug = (rawSlug) => {
  const cleaned = String(rawSlug || "").trim();
  return /^[a-zA-Z0-9._-]{1,100}$/.test(cleaned) && !cleaned.includes("/");
};
var normalizeGithubBranch = (rawBranch) => {
  const cleaned = String(rawBranch || "").trim().replace(/^\/+|\/+$/g, "");
  if (!cleaned || cleaned.includes("..") || /[\s~^:?*\[\]\\]/.test(cleaned)) {
    return DEFAULT_BACKUP_GITHUB_BRANCH;
  }
  return cleaned.slice(0, 120);
};
var normalizeGithubBasePath = (rawPath) => {
  const segments = String(rawPath || "").trim().split("/").map((s) => s.trim()).filter((s) => Boolean(s) && s !== "." && s !== ".." && /^[a-zA-Z0-9._-]+$/.test(s));
  return segments.length > 0 ? segments.join("/") : DEFAULT_BACKUP_GITHUB_PATH;
};
var sanitizeGithubSafeUid = (uid) => {
  const safe = String(uid || "").trim().replace(/[^a-zA-Z0-9._@-]/g, "_");
  return safe || "unknown_user";
};
var encodeGithubPathSegments = (filePath) => filePath.split("/").filter(Boolean).map((seg) => encodeURIComponent(seg)).join("/");
var resolveGithubTokenFromEnv = () => String(
  process.env.BACKUP_GITHUB_TOKEN || process.env.GITHUB_BACKUP_TOKEN || process.env.GH_BACKUP_TOKEN || process.env.GITHUB_TOKEN || process.env.GH_TOKEN || ""
).trim();
var isGithubOAuthConfigured = () => Boolean(
  String(process.env["GITHUB_CLIENT_ID"] || "").trim() && String(process.env["GITHUB_CLIENT_SECRET"] || "").trim()
);
var resolveGithubTokenForRequest = (req) => {
  const envTok = resolveGithubTokenFromEnv();
  if (envTok) return { token: envTok, source: "env" };
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getGithubSession(sid);
  if (session?.accessToken) {
    return { token: session.accessToken, source: "oauth", login: session.login };
  }
  return { token: "", source: "none" };
};
var envGithubToken = resolveGithubTokenFromEnv();
var envGithubRepo = normalizeGithubRepo(process.env.BACKUP_GITHUB_REPO || "");
var hasInitialGithubEnv = Boolean(envGithubToken && isValidGithubRepo(envGithubRepo));
var backupDbConfig = {
  provider: hasInitialGithubEnv ? "github" : "server_vault",
  autoFailoverOnQuota: true,
  autoBackfillPrimary: true,
  alwaysMirrorOnWrite: hasInitialGithubEnv,
  payloadWarnKb: 700,
  githubRepo: envGithubRepo,
  githubBranch: normalizeGithubBranch(process.env.BACKUP_GITHUB_BRANCH || DEFAULT_BACKUP_GITHUB_BRANCH),
  githubPath: normalizeGithubBasePath(process.env.BACKUP_GITHUB_PATH || DEFAULT_BACKUP_GITHUB_PATH),
  updatedAt: "",
  updatedBy: ""
};
var lastBackupFailoverAtIso = "";
var lastExternalMirrorAtIso = "";
var lastExternalMirrorOk = null;
var lastExternalMirrorError = "";
var lastSupabaseMirrorAtIso = "";
var lastSupabaseMirrorOk = null;
var lastSupabaseMirrorError = "";
var firestoreBackupConfigHydrated = false;
var firestoreBackupConfigHydrateInFlight = null;
var SERVER_SB_SAFE_CHARS = 64e4;
var SERVER_SB_SAFE_BYTES = 68e4;
var SERVER_SB_MAX_CHUNKS = 48;
var SERVER_SB_PARTITION_PREFIX = "part__";
var SERVER_SB_CHUNK_SUFFIX = "__chunk_";
var serverSupabaseKnownChunks = /* @__PURE__ */ new Map();
var serverUserNeonFullSynced = /* @__PURE__ */ new Map();
var serverUserSupabaseFullSynced = /* @__PURE__ */ new Map();
var resolveSupabaseServerConfig = () => {
  const serviceRoleKey = String(
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || ""
  ).trim().replace(/^['"]|['"]$/g, "").replace(/^Bearer\s+/i, "").trim();
  if (!serviceRoleKey) return null;
  const rawUrl = String(
    process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "https://zxrstgpiwkqsajkxdgun.supabase.co"
  ).trim().replace(/^['"]|['"]$/g, "").trim().replace(/\/rest\/v1\/?$/i, "").replace(/\/auth\/v1\/?$/i, "").replace(/\/+$/, "");
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return null;
    if (!parsed.hostname.endsWith(".supabase.co") && !parsed.hostname.endsWith(".supabase.in")) {
      return null;
    }
    return { url: parsed.origin, serviceRoleKey };
  } catch {
    return null;
  }
};
var buildSupabaseServerHeaders = (cfg, extra) => {
  const isNewSecretKey = /^sb_secret_/i.test(cfg.serviceRoleKey);
  return {
    apikey: cfg.serviceRoleKey,
    ...isNewSecretKey ? {} : { Authorization: `Bearer ${cfg.serviceRoleKey}` },
    ...extra
  };
};
var formatSupabaseHttpError = (status, errText) => {
  const raw = String(errText || "").slice(0, 220);
  if (status === 401 || status === 403) {
    return `HTTP ${status}: Kunci Supabase ditolak. Pastikan SUPABASE_SERVICE_ROLE_KEY / SUPABASE_SECRET_KEY sesuai proyek aktif.`;
  }
  if (status === 404 || /PGRST205|Could not find the table|relation .*user_states.* does not exist/i.test(raw)) {
    return `HTTP ${status}: Tabel public.user_states belum ada di Supabase. Jalankan supabase/schema.sql di SQL Editor Supabase.`;
  }
  return `HTTP ${status}: ${raw}`;
};
var isSupabaseServerConfigured = () => Boolean(resolveSupabaseServerConfig());
var splitUtf8SafeForSupabase = (str, maxBytes = SERVER_SB_SAFE_BYTES) => {
  if (!str) return [""];
  const chunks = [];
  let start = 0;
  while (start < str.length) {
    let end = Math.min(str.length, start + SERVER_SB_SAFE_CHARS);
    if (end < str.length) {
      const code = str.charCodeAt(end - 1);
      if (code >= 55296 && code <= 56319) end -= 1;
    }
    let slice = str.slice(start, end);
    while (slice.length > 1 && Buffer.byteLength(slice, "utf8") > maxBytes) {
      end = Math.max(start + 1, start + Math.floor((end - start) * 0.8));
      const code = str.charCodeAt(end - 1);
      if (code >= 55296 && code <= 56319) end -= 1;
      slice = str.slice(start, end);
    }
    chunks.push(slice);
    start = end;
  }
  return chunks;
};
async function pushPartitionsToSupabaseServer(targetUserId, partitions, deletedPartitionIds, options) {
  const cfg = resolveSupabaseServerConfig();
  if (!cfg) {
    return { ok: false, syncedCount: 0, error: "SUPABASE_SERVICE_ROLE_KEY belum diatur di server." };
  }
  if (!targetUserId || !/^[a-zA-Z0-9_.:@-]{1,140}$/.test(targetUserId)) {
    return { ok: false, syncedCount: 0, error: "UID target tidak valid." };
  }
  const timeoutMs = options?.timeoutMs ?? 9e3;
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const txId = `srv_sb_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const rowsToUpsert = [];
  const keysToDelete = [];
  let syncedCount = 0;
  for (const part of partitions) {
    if (!part || typeof part.partitionId !== "string" || !part.partitionId.trim()) continue;
    const pid = part.partitionId.trim();
    const stateKey = `${SERVER_SB_PARTITION_PREFIX}${pid}`;
    let envelopeStr = "";
    try {
      envelopeStr = JSON.stringify({
        partitionId: pid,
        panel: part.panel,
        kind: part.kind,
        dateKey: part.dateKey || null,
        relativePath: part.relativePath || "",
        data: part.data ?? null
      });
    } catch {
      continue;
    }
    const cacheKey = `${targetUserId}:${pid}`;
    const prevChunks = serverSupabaseKnownChunks.get(cacheKey) || 0;
    const byteLen = Buffer.byteLength(envelopeStr, "utf8");
    if (envelopeStr.length <= SERVER_SB_SAFE_CHARS && byteLen <= SERVER_SB_SAFE_BYTES) {
      rowsToUpsert.push({
        user_id: targetUserId,
        state_key: stateKey,
        data: envelopeStr,
        tx_id: txId,
        writer_id: "server_failover",
        updated_at: nowIso
      });
      for (let c = 0; c < prevChunks; c++) {
        keysToDelete.push(`${stateKey}${SERVER_SB_CHUNK_SUFFIX}${c}`);
      }
      serverSupabaseKnownChunks.set(cacheKey, 0);
      syncedCount += 1;
    } else {
      const chunks = splitUtf8SafeForSupabase(envelopeStr, SERVER_SB_SAFE_BYTES);
      if (chunks.length > SERVER_SB_MAX_CHUNKS) continue;
      chunks.forEach((chunkStr, idx) => {
        rowsToUpsert.push({
          user_id: targetUserId,
          state_key: `${stateKey}${SERVER_SB_CHUNK_SUFFIX}${idx}`,
          data: chunkStr,
          tx_id: txId,
          writer_id: "server_failover",
          updated_at: nowIso
        });
      });
      rowsToUpsert.push({
        user_id: targetUserId,
        state_key: stateKey,
        data: JSON.stringify({
          __chunked: true,
          version: 1,
          chunks: chunks.length,
          totalLength: envelopeStr.length,
          updatedAtMs: Date.now(),
          txId,
          sourceReason: clampField(options?.reason || "quota_failover", 48)
        }),
        tx_id: txId,
        writer_id: "server_failover",
        updated_at: nowIso
      });
      for (let c = chunks.length; c < prevChunks; c++) {
        keysToDelete.push(`${stateKey}${SERVER_SB_CHUNK_SUFFIX}${c}`);
      }
      serverSupabaseKnownChunks.set(cacheKey, chunks.length);
      syncedCount += 1;
    }
  }
  for (const delId of deletedPartitionIds || []) {
    const clean = String(delId || "").trim();
    if (!clean || clean.includes(SERVER_SB_CHUNK_SUFFIX)) continue;
    const stateKey = `${SERVER_SB_PARTITION_PREFIX}${clean}`;
    keysToDelete.push(stateKey);
    const prevChunks = serverSupabaseKnownChunks.get(`${targetUserId}:${clean}`) || 0;
    for (let c = 0; c < prevChunks; c++) {
      keysToDelete.push(`${stateKey}${SERVER_SB_CHUNK_SUFFIX}${c}`);
    }
    serverSupabaseKnownChunks.delete(`${targetUserId}:${clean}`);
  }
  if (rowsToUpsert.length > 0) {
    rowsToUpsert.push({
      user_id: targetUserId,
      state_key: "__sync_meta",
      data: JSON.stringify({
        updatedAtMs: Date.now(),
        writerId: "server_failover",
        txId,
        reason: clampField(options?.reason || "quota_failover", 48)
      }),
      tx_id: txId,
      writer_id: "server_failover",
      updated_at: nowIso
    });
  }
  const headers = buildSupabaseServerHeaders(cfg, {
    "Content-Type": "application/json",
    Prefer: "resolution=merge-duplicates,return=minimal"
  });
  try {
    const batches = [];
    let currentBatch = [];
    let currentBytes = 0;
    for (const r of rowsToUpsert) {
      const sz = Buffer.byteLength(r.data, "utf8") + 256;
      if (currentBatch.length > 0 && (currentBytes + sz > 32e5 || currentBatch.length >= 40)) {
        batches.push(currentBatch);
        currentBatch = [];
        currentBytes = 0;
      }
      currentBatch.push(r);
      currentBytes += sz;
    }
    if (currentBatch.length > 0) batches.push(currentBatch);
    const flushSingleBatch = async (batchRows) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const resp = await fetch(`${cfg.url}/rest/v1/user_states?on_conflict=user_id,state_key`, {
          method: "POST",
          headers,
          body: JSON.stringify(batchRows),
          signal: controller.signal
        });
        if (!resp.ok) {
          const errText = await resp.text().catch(() => "");
          throw new Error(formatSupabaseHttpError(resp.status, errText));
        }
      } finally {
        clearTimeout(timer);
      }
    };
    const MAX_CONCURRENT_BATCHES = 3;
    for (let i = 0; i < batches.length; i += MAX_CONCURRENT_BATCHES) {
      const slice = batches.slice(i, i + MAX_CONCURRENT_BATCHES);
      await Promise.all(slice.map((b) => flushSingleBatch(b)));
    }
    if (keysToDelete.length > 0) {
      const safeDeleteKeys = keysToDelete.filter(
        (k) => /^part__[a-zA-Z0-9_.:-]{1,180}$/.test(k)
      );
      if (safeDeleteKeys.length > 0) {
        const inList = safeDeleteKeys.map((k) => `"${k}"`).join(",");
        const delUrl = new URL(`${cfg.url}/rest/v1/user_states`);
        delUrl.searchParams.set("user_id", `eq.${targetUserId}`);
        delUrl.searchParams.set("state_key", `in.(${inList})`);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
          await fetch(delUrl.toString(), {
            method: "DELETE",
            headers: buildSupabaseServerHeaders(cfg),
            signal: controller.signal
          });
        } finally {
          clearTimeout(timer);
        }
      }
    }
    lastSupabaseMirrorAtIso = (/* @__PURE__ */ new Date()).toISOString();
    lastSupabaseMirrorOk = true;
    lastSupabaseMirrorError = "";
    return { ok: true, syncedCount };
  } catch (err) {
    const msg = err?.message || "Gagal mengirim failover ke Supabase.";
    lastSupabaseMirrorAtIso = (/* @__PURE__ */ new Date()).toISOString();
    lastSupabaseMirrorOk = false;
    lastSupabaseMirrorError = clampField(msg, 220);
    return { ok: false, syncedCount: 0, error: lastSupabaseMirrorError };
  }
}
async function pullPartitionsFromSupabaseServer(targetUserId, options) {
  const cfg = resolveSupabaseServerConfig();
  if (!cfg) {
    return {
      ok: false,
      partitions: [],
      partitionTimestamps: {},
      updatedAtMs: 0,
      error: "SUPABASE_SERVICE_ROLE_KEY belum diatur."
    };
  }
  if (!targetUserId || !/^[a-zA-Z0-9_.:@-]{1,140}$/.test(targetUserId)) {
    return { ok: false, partitions: [], partitionTimestamps: {}, updatedAtMs: 0, error: "UID target tidak valid." };
  }
  const timeoutMs = options?.timeoutMs ?? 6e3;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const url = new URL(`${cfg.url}/rest/v1/user_states`);
    url.searchParams.set("select", "state_key,data,updated_at");
    url.searchParams.set("user_id", `eq.${targetUserId}`);
    url.searchParams.set("limit", "400");
    const resp = await fetch(url.toString(), {
      method: "GET",
      headers: buildSupabaseServerHeaders(cfg),
      signal: controller.signal
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => "");
      return {
        ok: false,
        partitions: [],
        partitionTimestamps: {},
        updatedAtMs: 0,
        error: formatSupabaseHttpError(resp.status, errText)
      };
    }
    const rows = await resp.json().catch(() => []);
    const rawMap = /* @__PURE__ */ new Map();
    const rawTimeMap = /* @__PURE__ */ new Map();
    let maxUpdatedAtMs = 0;
    for (const r of rows) {
      if (!r || typeof r.state_key !== "string" || typeof r.data !== "string") continue;
      rawMap.set(r.state_key, r.data);
      const ts = r.updated_at ? Date.parse(r.updated_at) : 0;
      if (Number.isFinite(ts) && ts > 0) {
        rawTimeMap.set(r.state_key, ts);
        if (ts > maxUpdatedAtMs) maxUpdatedAtMs = ts;
      }
    }
    const partitions = [];
    const partitionTimestamps = {};
    for (const [stateKey, dataStr] of rawMap.entries()) {
      if (!stateKey.startsWith(SERVER_SB_PARTITION_PREFIX)) continue;
      if (stateKey.includes(SERVER_SB_CHUNK_SUFFIX)) continue;
      try {
        let parsed = JSON.parse(dataStr);
        if (parsed && parsed.__chunked === true && Number(parsed.chunks) > 0) {
          const count = Math.min(SERVER_SB_MAX_CHUNKS, Math.floor(Number(parsed.chunks)));
          let joined = "";
          let complete = true;
          for (let i = 0; i < count; i++) {
            const chunk = rawMap.get(`${stateKey}${SERVER_SB_CHUNK_SUFFIX}${i}`);
            if (typeof chunk !== "string") {
              complete = false;
              break;
            }
            joined += chunk;
          }
          if (!complete) continue;
          parsed = JSON.parse(joined);
        }
        const pid = String(parsed?.partitionId || stateKey.slice(SERVER_SB_PARTITION_PREFIX.length)).trim();
        const panel = String(parsed?.panel || "").trim();
        if (!pid || !VALID_STORAGE_PANELS.has(panel)) continue;
        const kind = parsed?.kind === "panel_date" || parsed?.kind === "panel_item" ? parsed.kind : "panel_base";
        const partTs = rawTimeMap.get(stateKey) || maxUpdatedAtMs || 0;
        partitions.push({
          partitionId: pid,
          panel,
          kind,
          ...parsed?.dateKey ? { dateKey: String(parsed.dateKey) } : {},
          relativePath: sanitizePartitionRelativePath(
            parsed?.relativePath,
            pid,
            panel,
            kind,
            parsed?.dateKey ? String(parsed.dateKey) : void 0
          ),
          data: parsed?.data ?? {}
        });
        partitionTimestamps[pid] = partTs;
      } catch {
      }
    }
    return { ok: true, partitions, partitionTimestamps, updatedAtMs: maxUpdatedAtMs };
  } catch (err) {
    return { ok: false, partitions: [], partitionTimestamps: {}, updatedAtMs: 0, error: err?.message || "Gagal membaca Supabase." };
  } finally {
    clearTimeout(timer);
  }
}
async function deleteUserStatesFromSupabaseServer(targetUserId, resetAllUsers = false) {
  const cfg = resolveSupabaseServerConfig();
  if (!cfg) return { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY belum diatur." };
  if (!resetAllUsers && (!targetUserId || !/^[a-zA-Z0-9_.:@-]{1,140}$/.test(targetUserId))) {
    return { ok: false, error: "UID target tidak valid." };
  }
  const delUrl = new URL(`${cfg.url}/rest/v1/user_states`);
  if (resetAllUsers) {
    delUrl.searchParams.set("state_key", "neq.__never_match__");
  } else {
    delUrl.searchParams.set("user_id", `eq.${targetUserId}`);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9e3);
  try {
    const resp = await fetch(delUrl.toString(), {
      method: "DELETE",
      headers: buildSupabaseServerHeaders(cfg),
      signal: controller.signal
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => "");
      return { ok: false, error: formatSupabaseHttpError(resp.status, errText) };
    }
    if (resetAllUsers) {
      serverSupabaseKnownChunks.clear();
      serverUserSupabaseFullSynced.clear();
    } else {
      serverUserSupabaseFullSynced.delete(targetUserId);
      for (const k of Array.from(serverSupabaseKnownChunks.keys())) {
        if (k.startsWith(`${targetUserId}:`)) serverSupabaseKnownChunks.delete(k);
      }
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err?.message || "Gagal menghapus data Supabase." };
  } finally {
    clearTimeout(timer);
  }
}
var SERVER_SB_COMMENTS_KEY = "panel_comments";
async function pullCommentsFromSupabaseServer(targetUserId) {
  const cfg = resolveSupabaseServerConfig();
  if (!cfg || !targetUserId || !/^[a-zA-Z0-9_.:@-]{1,140}$/.test(targetUserId)) {
    return { ok: false, comments: [] };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const url = new URL(`${cfg.url}/rest/v1/user_states`);
    url.searchParams.set("select", "data");
    url.searchParams.set("user_id", `eq.${targetUserId}`);
    url.searchParams.set("state_key", `eq.${SERVER_SB_COMMENTS_KEY}`);
    url.searchParams.set("limit", "1");
    const resp = await fetch(url.toString(), {
      method: "GET",
      headers: buildSupabaseServerHeaders(cfg),
      signal: controller.signal
    });
    if (!resp.ok) return { ok: false, comments: [] };
    const rows = await resp.json().catch(() => []);
    const raw = rows[0]?.data;
    if (!raw) return { ok: true, comments: [] };
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed?.comments) ? parsed.comments : [];
    return { ok: true, comments: list.slice(0, 50) };
  } catch {
    return { ok: false, comments: [] };
  } finally {
    clearTimeout(timer);
  }
}
async function saveCommentsToSupabaseServer(targetUserId, comments) {
  const cfg = resolveSupabaseServerConfig();
  if (!cfg || !targetUserId || !/^[a-zA-Z0-9_.:@-]{1,140}$/.test(targetUserId)) {
    return false;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5e3);
  try {
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const resp = await fetch(`${cfg.url}/rest/v1/user_states?on_conflict=user_id,state_key`, {
      method: "POST",
      headers: buildSupabaseServerHeaders(cfg, {
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates,return=minimal"
      }),
      body: JSON.stringify([
        {
          user_id: targetUserId,
          state_key: SERVER_SB_COMMENTS_KEY,
          data: JSON.stringify({ comments: comments.slice(0, 50), updatedAt: nowIso }),
          tx_id: `cmt_${Date.now()}`,
          writer_id: "server_auto_sync",
          updated_at: nowIso
        }
      ]),
      signal: controller.signal
    });
    return resp.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
var githubFileShaCache = /* @__PURE__ */ new Map();
var githubRemoteManifestCache = /* @__PURE__ */ new Map();
var githubWriteQueueMap = /* @__PURE__ */ new Map();
var githubReposCache = /* @__PURE__ */ new Map();
var fetchAccessibleGithubRepos = async (token, forceRefresh = false) => {
  const cleanToken = String(token || "").trim();
  if (!cleanToken) return [];
  const tokenKey = crypto3.createHash("sha256").update(cleanToken).digest("hex").slice(0, 16);
  const now = Date.now();
  const cached = githubReposCache.get(tokenKey);
  if (!forceRefresh && cached && cached.expiresAt > now) {
    return cached.repos;
  }
  const ghHeaders = {
    Authorization: `Bearer ${cleanToken}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "SISPERMBG-GiziSync-Backup"
  };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6500);
  try {
    const res = await fetch(
      "https://api.github.com/user/repos?sort=pushed&per_page=30&affiliation=owner,collaborator,organization_member",
      {
        method: "GET",
        headers: ghHeaders,
        signal: controller.signal
      }
    );
    clearTimeout(timer);
    if (!res.ok) return cached?.repos || [];
    const list = await res.json().catch(() => null);
    if (!Array.isArray(list)) return cached?.repos || [];
    const repos = list.filter((item) => item && typeof item.full_name === "string" && isValidGithubRepo(item.full_name)).map((item) => ({
      fullName: normalizeGithubRepo(item.full_name),
      defaultBranch: normalizeGithubBranch(item.default_branch || DEFAULT_BACKUP_GITHUB_BRANCH),
      private: Boolean(item.private),
      canPush: item?.permissions ? item.permissions.push !== false : true
    }));
    githubReposCache.set(tokenKey, {
      expiresAt: now + 6e4,
      repos
    });
    return repos;
  } catch {
    clearTimeout(timer);
    return cached?.repos || [];
  }
};
var resolveGithubRepoWithToken = async (rawCandidate, token) => {
  const normalized = normalizeGithubRepo(rawCandidate);
  if (isValidGithubRepo(normalized)) {
    return { repo: normalized, autoResolved: false, accessibleRepos: [] };
  }
  const cleanToken = String(token || "").trim();
  if (!cleanToken) {
    return { repo: normalized, autoResolved: false, accessibleRepos: [] };
  }
  const accessibleRepos = await fetchAccessibleGithubRepos(cleanToken);
  const pushableRepos = accessibleRepos.filter((r) => r.canPush);
  const pool = pushableRepos.length > 0 ? pushableRepos : accessibleRepos;
  if (normalized && isValidGithubRepoSlug(normalized)) {
    const slugLower = normalized.toLowerCase();
    const matched = pool.find((r) => {
      const repoPart = r.fullName.split("/")[1] || "";
      return repoPart.toLowerCase() === slugLower;
    });
    if (matched) {
      return {
        repo: matched.fullName,
        defaultBranch: matched.defaultBranch,
        autoResolved: true,
        accessibleRepos
      };
    }
    const ghHeaders = {
      Authorization: `Bearer ${cleanToken}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "SISPERMBG-GiziSync-Backup"
    };
    const userCtrl = new AbortController();
    const userTimer = setTimeout(() => userCtrl.abort(), 4500);
    try {
      const userRes = await fetch("https://api.github.com/user", {
        method: "GET",
        headers: ghHeaders,
        signal: userCtrl.signal
      });
      clearTimeout(userTimer);
      if (userRes.ok) {
        const userJson = await userRes.json().catch(() => null);
        const login = typeof userJson?.login === "string" ? userJson.login.trim() : "";
        if (login) {
          const candidateFull = normalizeGithubRepo(`${login}/${normalized}`);
          if (isValidGithubRepo(candidateFull)) {
            const probeCtrl = new AbortController();
            const probeTimer = setTimeout(() => probeCtrl.abort(), 4500);
            try {
              const probeRes = await fetch(`https://api.github.com/repos/${candidateFull}`, {
                method: "GET",
                headers: ghHeaders,
                signal: probeCtrl.signal
              });
              clearTimeout(probeTimer);
              if (probeRes.ok) {
                const probeJson = await probeRes.json().catch(() => null);
                return {
                  repo: candidateFull,
                  defaultBranch: normalizeGithubBranch(
                    probeJson?.default_branch || DEFAULT_BACKUP_GITHUB_BRANCH
                  ),
                  autoResolved: true,
                  accessibleRepos
                };
              }
            } catch {
              clearTimeout(probeTimer);
            }
          }
        }
      }
    } catch {
      clearTimeout(userTimer);
    }
  }
  if (!normalized && pool.length === 1) {
    return {
      repo: pool[0].fullName,
      defaultBranch: pool[0].defaultBranch,
      autoResolved: true,
      accessibleRepos
    };
  }
  return {
    repo: normalized,
    autoResolved: false,
    accessibleRepos
  };
};
var enqueueGithubFileWrite = (queueKey, task) => {
  const prev = githubWriteQueueMap.get(queueKey) || Promise.resolve();
  const next = prev.catch(() => void 0).then(task);
  const cleanup = next.finally(() => {
    if (githubWriteQueueMap.get(queueKey) === cleanup) {
      githubWriteQueueMap.delete(queueKey);
    }
  });
  githubWriteQueueMap.set(queueKey, cleanup);
  return next;
};
var loadBackupDbConfigFromDisk = () => {
  try {
    if (!fs.existsSync(BACKUP_DB_CONFIG_FILE)) return;
    const raw = fs.readFileSync(BACKUP_DB_CONFIG_FILE, "utf8");
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return;
    const candidateProvider = parsed.provider === "github" ? "github" : hasInitialGithubEnv && (parsed.provider === "supabase" || parsed.provider === "apps_script") ? "github" : "server_vault";
    const diskGithubRepo = normalizeGithubRepo(String(parsed.githubRepo || ""));
    const diskGithubBranch = normalizeGithubBranch(
      String(parsed.githubBranch || process.env.BACKUP_GITHUB_BRANCH || DEFAULT_BACKUP_GITHUB_BRANCH)
    );
    const diskGithubPath = normalizeGithubBasePath(
      String(parsed.githubPath || process.env.BACKUP_GITHUB_PATH || DEFAULT_BACKUP_GITHUB_PATH)
    );
    backupDbConfig = {
      provider: candidateProvider,
      autoFailoverOnQuota: typeof parsed.autoFailoverOnQuota === "boolean" ? parsed.autoFailoverOnQuota : true,
      autoBackfillPrimary: typeof parsed.autoBackfillPrimary === "boolean" ? parsed.autoBackfillPrimary : true,
      alwaysMirrorOnWrite: typeof parsed.alwaysMirrorOnWrite === "boolean" ? parsed.alwaysMirrorOnWrite : candidateProvider === "github",
      payloadWarnKb: clampPayloadWarnKb(parsed.payloadWarnKb),
      githubRepo: (diskGithubRepo && isValidGithubRepo(diskGithubRepo) ? diskGithubRepo : "") || normalizeGithubRepo(process.env.BACKUP_GITHUB_REPO || ""),
      githubBranch: diskGithubBranch,
      githubPath: diskGithubPath,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
      updatedBy: typeof parsed.updatedBy === "string" ? parsed.updatedBy : ""
    };
  } catch (err) {
    console.warn("[BackupDB] Notice loading config:", err);
  }
};
var persistBackupDbConfigToDisk = () => {
  try {
    const safeDiskPayload = {
      provider: backupDbConfig.provider,
      autoFailoverOnQuota: backupDbConfig.autoFailoverOnQuota,
      autoBackfillPrimary: backupDbConfig.autoBackfillPrimary,
      alwaysMirrorOnWrite: backupDbConfig.alwaysMirrorOnWrite,
      payloadWarnKb: clampPayloadWarnKb(backupDbConfig.payloadWarnKb),
      githubRepo: backupDbConfig.githubRepo,
      githubBranch: backupDbConfig.githubBranch,
      githubPath: backupDbConfig.githubPath,
      updatedAt: backupDbConfig.updatedAt,
      updatedBy: backupDbConfig.updatedBy
    };
    fs.writeFileSync(BACKUP_DB_CONFIG_FILE, JSON.stringify(safeDiskPayload), "utf8");
  } catch (err) {
    console.warn("[BackupDB] Notice saving config:", err);
  }
};
var hydrateBackupDbConfigFromFirestore = async (idToken) => {
  if (firestoreBackupConfigHydrated || !idToken) return;
  if (firestoreBackupConfigHydrateInFlight) {
    await firestoreBackupConfigHydrateInFlight;
    return;
  }
  firestoreBackupConfigHydrateInFlight = (async () => {
    const { projectId, databaseId } = getFirebaseProjectConfig();
    if (!projectId) return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3200);
    try {
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        projectId
      )}/databases/${encodeURIComponent(databaseId)}/documents/configs/backup_db_config`;
      const res = await fetch(url, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${idToken}`,
          Accept: "application/json"
        },
        signal: controller.signal
      });
      clearTimeout(timer);
      if (res.status === 404) {
        firestoreBackupConfigHydrated = true;
        return;
      }
      if (!res.ok) return;
      const json = await res.json().catch(() => null);
      const fields = json?.fields;
      firestoreBackupConfigHydrated = true;
      if (!fields || typeof fields !== "object") return;
      const getStr = (k) => typeof fields[k]?.stringValue === "string" ? fields[k].stringValue : "";
      const getBool = (k, fallback) => typeof fields[k]?.booleanValue === "boolean" ? fields[k].booleanValue : fallback;
      const getNum = (k, fallback) => {
        const v = fields[k];
        if (!v) return fallback;
        if (v.integerValue !== void 0) return Number(v.integerValue);
        if (v.doubleValue !== void 0) return Number(v.doubleValue);
        return fallback;
      };
      const remoteUpdatedAt = getStr("updatedAt");
      const remoteUpdatedMs = Date.parse(remoteUpdatedAt) || 0;
      const localUpdatedMs = Date.parse(backupDbConfig.updatedAt) || 0;
      const remoteRepo = normalizeGithubRepo(getStr("githubRepo"));
      if (remoteUpdatedMs >= localUpdatedMs || !isValidGithubRepo(backupDbConfig.githubRepo) && isValidGithubRepo(remoteRepo)) {
        const remoteProvider = getStr("provider") === "github" ? "github" : "server_vault";
        backupDbConfig = {
          provider: remoteProvider,
          autoFailoverOnQuota: getBool("autoFailoverOnQuota", backupDbConfig.autoFailoverOnQuota),
          autoBackfillPrimary: getBool("autoBackfillPrimary", backupDbConfig.autoBackfillPrimary),
          alwaysMirrorOnWrite: getBool(
            "alwaysMirrorOnWrite",
            remoteProvider === "github" ? true : backupDbConfig.alwaysMirrorOnWrite
          ),
          payloadWarnKb: clampPayloadWarnKb(getNum("payloadWarnKb", backupDbConfig.payloadWarnKb)),
          githubRepo: (isValidGithubRepo(remoteRepo) ? remoteRepo : "") || backupDbConfig.githubRepo || envGithubRepo,
          githubBranch: normalizeGithubBranch(
            getStr("githubBranch") || backupDbConfig.githubBranch || DEFAULT_BACKUP_GITHUB_BRANCH
          ),
          githubPath: normalizeGithubBasePath(
            getStr("githubPath") || backupDbConfig.githubPath || DEFAULT_BACKUP_GITHUB_PATH
          ),
          updatedAt: remoteUpdatedAt || backupDbConfig.updatedAt,
          updatedBy: getStr("updatedBy") || backupDbConfig.updatedBy
        };
        persistBackupDbConfigToDisk();
      }
    } catch {
      clearTimeout(timer);
    } finally {
      firestoreBackupConfigHydrateInFlight = null;
    }
  })();
  await firestoreBackupConfigHydrateInFlight;
};
var persistBackupDbConfigToFirestore = async (idToken, cfg) => {
  if (!idToken) return false;
  const { projectId, databaseId } = getFirebaseProjectConfig();
  if (!projectId) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      projectId
    )}/databases/${encodeURIComponent(databaseId)}/documents/configs/backup_db_config`;
    const res = await fetch(url, {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${idToken}`,
        "Content-Type": "application/json",
        Accept: "application/json"
      },
      body: JSON.stringify({
        fields: {
          provider: { stringValue: cfg.provider },
          autoFailoverOnQuota: { booleanValue: Boolean(cfg.autoFailoverOnQuota) },
          autoBackfillPrimary: { booleanValue: Boolean(cfg.autoBackfillPrimary) },
          alwaysMirrorOnWrite: { booleanValue: Boolean(cfg.alwaysMirrorOnWrite) },
          payloadWarnKb: { integerValue: String(clampPayloadWarnKb(cfg.payloadWarnKb)) },
          githubRepo: { stringValue: String(cfg.githubRepo || "") },
          githubBranch: { stringValue: String(cfg.githubBranch || DEFAULT_BACKUP_GITHUB_BRANCH) },
          githubPath: { stringValue: String(cfg.githubPath || DEFAULT_BACKUP_GITHUB_PATH) },
          updatedAt: { stringValue: String(cfg.updatedAt || (/* @__PURE__ */ new Date()).toISOString()) },
          updatedBy: { stringValue: String(cfg.updatedBy || "") }
        }
      }),
      signal: controller.signal
    });
    clearTimeout(timer);
    if (res.ok) {
      firestoreBackupConfigHydrated = true;
      return true;
    }
    return false;
  } catch {
    clearTimeout(timer);
    return false;
  }
};
var resolveEffectiveGithubAuth = (cfg = backupDbConfig) => {
  const token = resolveGithubTokenFromEnv();
  const repo = normalizeGithubRepo(cfg.githubRepo || process.env.BACKUP_GITHUB_REPO || "");
  const branch = normalizeGithubBranch(
    cfg.githubBranch || process.env.BACKUP_GITHUB_BRANCH || DEFAULT_BACKUP_GITHUB_BRANCH
  );
  const basePath = normalizeGithubBasePath(
    cfg.githubPath || process.env.BACKUP_GITHUB_PATH || DEFAULT_BACKUP_GITHUB_PATH
  );
  return { token, repo, branch, basePath };
};
var isGithubEnvBackupReady = (cfg = backupDbConfig) => {
  const { token, repo } = resolveEffectiveGithubAuth(cfg);
  return Boolean(token && isValidGithubRepo(repo));
};
var isExternalBackupConfigured = (cfg = backupDbConfig) => {
  if (cfg.provider === "github") {
    return isGithubEnvBackupReady(cfg);
  }
  return false;
};
var sanitizeBackupConfigForAdmin = (cfg) => {
  const effectiveGithub = resolveEffectiveGithubAuth(cfg);
  return {
    provider: cfg.provider,
    autoFailoverOnQuota: cfg.autoFailoverOnQuota,
    autoBackfillPrimary: cfg.autoBackfillPrimary,
    alwaysMirrorOnWrite: Boolean(cfg.alwaysMirrorOnWrite),
    payloadWarnKb: clampPayloadWarnKb(cfg.payloadWarnKb),
    githubRepo: effectiveGithub.repo,
    githubBranch: effectiveGithub.branch,
    githubPath: effectiveGithub.basePath,
    hasGithubToken: Boolean(effectiveGithub.token),
    githubOAuthConfigured: isGithubOAuthConfigured(),
    externalConfigured: isExternalBackupConfigured(cfg),
    updatedAt: cfg.updatedAt,
    updatedBy: cfg.updatedBy,
    lastBackupFailoverAtIso,
    lastExternalMirrorAtIso,
    lastExternalMirrorOk,
    lastExternalMirrorError,
    serverBackupCount: userWorkspaceBackups.size
  };
};
var fetchGithubJsonFile = async (repo, branch, filePath, headers, timeoutMs = 5500) => {
  const encodedPath = encodeGithubPathSegments(filePath);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(
      `https://api.github.com/repos/${repo}/contents/${encodedPath}?ref=${encodeURIComponent(
        branch
      )}`,
      {
        method: "GET",
        headers: {
          ...headers,
          Accept: "application/vnd.github.raw+json"
        },
        signal: controller.signal
      }
    );
    clearTimeout(timer);
    if (!resp.ok) return null;
    const rawText = await resp.text().catch(() => "");
    if (!rawText) return null;
    const parsed = JSON.parse(rawText);
    if (parsed && typeof parsed.content === "string" && parsed.encoding === "base64") {
      return JSON.parse(Buffer.from(parsed.content, "base64").toString("utf8"));
    }
    return parsed;
  } catch {
    clearTimeout(timer);
    return null;
  }
};
var runWithConcurrency = async (items, limit, worker) => {
  const results = new Array(items.length);
  let cursor = 0;
  const runWorker = async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= items.length) break;
      results[idx] = await worker(items[idx]);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(Math.max(1, limit), items.length || 1) }, () => runWorker())
  );
  return results;
};
var formatGithubApiError = (status, rawMessage, repo, branch) => {
  const msg = String(rawMessage || "").trim().slice(0, 220);
  if (status === 401) {
    return `Token GitHub (BACKUP_GITHUB_TOKEN) tidak valid atau kedaluwarsa (HTTP 401${msg ? `: ${msg}` : ""}).`;
  }
  if (status === 403) {
    return `Izin tulis ke repositori "${repo}" ditolak GitHub (HTTP 403${msg ? `: ${msg}` : ""}). Pastikan token memiliki izin "Contents: Read and write".`;
  }
  if (status === 404) {
    return `Repositori "${repo}" atau branch "${branch}" tidak ditemukan / belum diberi akses pada token (HTTP 404).`;
  }
  if (status === 409 && /empty/i.test(msg)) {
    return `Repositori "${repo}" masih kosong dan belum memiliki branch "${branch}" (HTTP 409).`;
  }
  if (status === 422) {
    return `GitHub menolak commit pada "${repo}@${branch}" (HTTP 422${msg ? `: ${msg}` : ""}).`;
  }
  return msg ? `GitHub HTTP ${status}: ${msg}` : `GitHub HTTP ${status}`;
};
var pushBackupToExternalDb = async (record, options) => {
  const provider = options?.forceGithub && isGithubEnvBackupReady(backupDbConfig) ? "github" : backupDbConfig.provider;
  if (provider === "server_vault") {
    return { ok: true, provider: "server_vault" };
  }
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  if (provider === "github") {
    const { token, repo, branch, basePath } = resolveEffectiveGithubAuth(backupDbConfig);
    if (!token || !isValidGithubRepo(repo)) {
      return {
        ok: false,
        provider: "github",
        error: "Konfigurasi GitHub Backup (BACKUP_GITHUB_TOKEN / owner/repo) belum lengkap."
      };
    }
    const safeUid = sanitizeGithubSafeUid(record.uid);
    const userFolder = `${basePath}/users/${safeUid}`;
    const manifestPath = `${userFolder}/manifest.json`;
    const userQueueKey = `${repo}@${branch}:${userFolder}`;
    const timeoutMs = options?.timeoutMs ?? 12e3;
    return enqueueGithubFileWrite(userQueueKey, async () => {
      const ghHeaders = {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "SISPERMBG-GiziSync-Backup"
      };
      let partMap = userPartitionMaps.get(record.uid);
      let hashes = userPartitionHashes.get(record.uid);
      if (!partMap || partMap.size === 0 || !hashes) {
        const extracted = extractWorkspacePartitions(record.workspace);
        const synced = syncUserPartitionIndex(record.uid, extracted, { replaceAll: true });
        partMap = synced.partMap;
        hashes = synced.hashes;
      }
      const manifest = buildPartitionManifest(record, partMap, hashes);
      let remoteBaseline = githubRemoteManifestCache.get(userQueueKey);
      if (!remoteBaseline && !options?.forceFullSync) {
        const remoteManifest = await fetchGithubJsonFile(
          repo,
          branch,
          manifestPath,
          ghHeaders,
          Math.min(timeoutMs, 4500)
        );
        if (remoteManifest && remoteManifest.format === "sispermbg_partitioned_v1" && remoteManifest.partitionHashes && remoteManifest.partitionPaths) {
          remoteBaseline = {
            hashes: { ...remoteManifest.partitionHashes },
            paths: { ...remoteManifest.partitionPaths }
          };
          githubRemoteManifestCache.set(userQueueKey, remoteBaseline);
        } else {
          remoteBaseline = { hashes: {}, paths: {} };
        }
      } else if (!remoteBaseline) {
        remoteBaseline = { hashes: {}, paths: {} };
      }
      const reasonLabel = clampField(options?.reason || "auto_failover", 48);
      const changedFiles = [];
      const currentRelPathSet = /* @__PURE__ */ new Set();
      for (const [pid, part] of partMap.entries()) {
        const repoPath = `${userFolder}/${part.relativePath}`;
        currentRelPathSet.add(repoPath);
        const curHash = hashes[pid] || hashPartitionPayload(part.data);
        const remoteHash = remoteBaseline.hashes[pid];
        const remoteRelPath = remoteBaseline.paths[pid];
        if (options?.forceFullSync || remoteHash !== curHash || remoteRelPath !== part.relativePath) {
          changedFiles.push({
            repoPath,
            contentStr: JSON.stringify({
              partitionId: part.partitionId,
              panel: part.panel,
              kind: part.kind,
              ...part.dateKey ? { dateKey: part.dateKey } : {},
              ...part.subKey ? { subKey: part.subKey } : {},
              relativePath: part.relativePath,
              updatedAtMs: record.updatedAtMs,
              updatedAtIso: record.updatedAtIso || nowIso,
              sourceReason: reasonLabel,
              hash: curHash,
              data: part.data
            })
          });
        }
      }
      const deletedRepoPaths = [];
      for (const [oldPid, oldRelPath] of Object.entries(remoteBaseline.paths || {})) {
        const oldRepoPath = `${userFolder}/${oldRelPath}`;
        if (!partMap.has(oldPid) || !currentRelPathSet.has(oldRepoPath)) {
          if (!currentRelPathSet.has(oldRepoPath)) {
            deletedRepoPaths.push(oldRepoPath);
          }
        }
      }
      if (changedFiles.length === 0 && deletedRepoPaths.length === 0) {
        lastExternalMirrorAtIso = nowIso;
        lastExternalMirrorOk = true;
        lastExternalMirrorError = "";
        return { ok: true, provider: "github" };
      }
      const manifestStr = JSON.stringify(manifest);
      const actorLabel = record.email || record.uid;
      const commitMessage = `backup(${reasonLabel}): ${actorLabel} (${changedFiles.length} partisi) @ ${nowIso}`;
      const fetchFileSha = async (repoPath) => {
        const cacheKey = `${repo}@${branch}:${repoPath}`;
        const cached = githubFileShaCache.get(cacheKey);
        if (cached) return cached;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), Math.min(timeoutMs, 4500));
        try {
          const res = await fetch(
            `https://api.github.com/repos/${repo}/contents/${encodeGithubPathSegments(
              repoPath
            )}?ref=${encodeURIComponent(branch)}`,
            { method: "GET", headers: ghHeaders, signal: controller.signal }
          );
          clearTimeout(timer);
          if (!res.ok) return void 0;
          const json = await res.json().catch(() => null);
          const sha = typeof json?.sha === "string" ? json.sha : void 0;
          if (sha) githubFileShaCache.set(cacheKey, sha);
          return sha;
        } catch {
          clearTimeout(timer);
          return void 0;
        }
      };
      const putSingleContentsFile = async (repoPath, contentStr, msg) => {
        const cacheKey = `${repo}@${branch}:${repoPath}`;
        const encoded = encodeGithubPathSegments(repoPath);
        const contentBase64 = Buffer.from(contentStr, "utf8").toString("base64");
        const attemptPut = async (shaToUse) => {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), timeoutMs);
          try {
            const resp2 = await fetch(`https://api.github.com/repos/${repo}/contents/${encoded}`, {
              method: "PUT",
              headers: { ...ghHeaders, "Content-Type": "application/json" },
              body: JSON.stringify({
                message: msg,
                content: contentBase64,
                branch,
                ...shaToUse ? { sha: shaToUse } : {}
              }),
              signal: controller.signal
            });
            clearTimeout(timer);
            return resp2;
          } catch (err) {
            clearTimeout(timer);
            throw err;
          }
        };
        let sha = await fetchFileSha(repoPath);
        let resp = await attemptPut(sha);
        if (resp.status === 409 || resp.status === 422) {
          githubFileShaCache.delete(cacheKey);
          sha = await fetchFileSha(repoPath);
          resp = await attemptPut(sha);
        }
        if (resp.ok) {
          const putJson = await resp.json().catch(() => null);
          if (typeof putJson?.content?.sha === "string") {
            githubFileShaCache.set(cacheKey, putJson.content.sha);
          }
          return { ok: true };
        }
        const errJson = await resp.json().catch(() => null);
        return {
          ok: false,
          error: formatGithubApiError(resp.status, errJson?.message, repo, branch)
        };
      };
      const commitViaGitTreesApi = async (filesToUpsert, pathsToDelete) => {
        const ghFetch = async (urlPath, init) => {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), Math.max(timeoutMs, 18e3));
          try {
            const resp = await fetch(`https://api.github.com/repos/${repo}${urlPath}`, {
              ...init,
              headers: {
                ...ghHeaders,
                ...init?.headers || {}
              },
              signal: controller.signal
            });
            clearTimeout(timer);
            return resp;
          } catch (err) {
            clearTimeout(timer);
            throw err;
          }
        };
        let headCommitSha = "";
        const refRes = await ghFetch(`/git/ref/heads/${encodeURIComponent(branch)}`, {
          method: "GET"
        });
        if (refRes.status === 404 || refRes.status === 409) {
          const repoProbeRes = await ghFetch("", { method: "GET" });
          if (!repoProbeRes.ok) {
            const ej = await repoProbeRes.json().catch(() => null);
            return {
              ok: false,
              error: formatGithubApiError(repoProbeRes.status, ej?.message, repo, branch)
            };
          }
          const repoProbeJson = await repoProbeRes.json().catch(() => null);
          if (repoProbeJson?.permissions && repoProbeJson.permissions.push === false) {
            return {
              ok: false,
              error: `Token terbaca pada "${repo}", tetapi tidak memiliki izin tulis (Contents: Read and write).`
            };
          }
          const defaultBranch = normalizeGithubBranch(
            repoProbeJson?.default_branch || DEFAULT_BACKUP_GITHUB_BRANCH
          );
          let hasInitializedDefault = false;
          if (defaultBranch && defaultBranch !== branch) {
            const defRefRes = await ghFetch(`/git/ref/heads/${encodeURIComponent(defaultBranch)}`, {
              method: "GET"
            });
            if (defRefRes.ok) {
              const defRefJson = await defRefRes.json().catch(() => null);
              const defSha = String(defRefJson?.object?.sha || "");
              if (defSha) {
                hasInitializedDefault = true;
                const createRefRes = await ghFetch("/git/refs", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    ref: `refs/heads/${branch}`,
                    sha: defSha
                  })
                });
                if (!createRefRes.ok) {
                  const ej = await createRefRes.json().catch(() => null);
                  return {
                    ok: false,
                    error: formatGithubApiError(createRefRes.status, ej?.message, repo, branch)
                  };
                }
                headCommitSha = defSha;
              }
            }
          }
          if (!hasInitializedDefault) {
            return { ok: false, branchMissing: true, error: "Branch belum diinisialisasi" };
          }
        } else if (!refRes.ok) {
          const ej = await refRes.json().catch(() => null);
          return {
            ok: false,
            error: formatGithubApiError(refRes.status, ej?.message, repo, branch)
          };
        } else {
          const refJson = await refRes.json().catch(() => null);
          headCommitSha = String(refJson?.object?.sha || "");
          if (!headCommitSha) {
            return { ok: false, branchMissing: true, error: "HEAD commit SHA kosong" };
          }
        }
        const commitInfoRes = await ghFetch(`/git/commits/${headCommitSha}`, { method: "GET" });
        if (!commitInfoRes.ok) {
          const ej = await commitInfoRes.json().catch(() => null);
          return {
            ok: false,
            error: formatGithubApiError(commitInfoRes.status, ej?.message, repo, branch)
          };
        }
        const commitInfoJson = await commitInfoRes.json().catch(() => null);
        const baseTreeSha = String(commitInfoJson?.tree?.sha || "");
        if (!baseTreeSha) {
          return { ok: false, error: "Base tree SHA tidak ditemukan" };
        }
        const totalBytes = filesToUpsert.reduce((acc, f) => acc + f.contentStr.length, 0);
        const useSeparateBlobs = totalBytes > 4e5 || filesToUpsert.length > 60;
        const treeEntries = [];
        if (useSeparateBlobs) {
          const blobResults = await runWithConcurrency(filesToUpsert, 4, async (f) => {
            const bRes = await ghFetch("/git/blobs", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                content: Buffer.from(f.contentStr, "utf8").toString("base64"),
                encoding: "base64"
              })
            });
            if (!bRes.ok) {
              const ej = await bRes.json().catch(() => null);
              throw new Error(ej?.message || `GitHub blob HTTP ${bRes.status}`);
            }
            const bJson = await bRes.json();
            return {
              path: f.repoPath,
              mode: "100644",
              type: "blob",
              sha: String(bJson.sha)
            };
          });
          treeEntries.push(...blobResults);
        } else {
          for (const f of filesToUpsert) {
            treeEntries.push({
              path: f.repoPath,
              mode: "100644",
              type: "blob",
              content: f.contentStr
            });
          }
        }
        for (const delPath of pathsToDelete) {
          treeEntries.push({
            path: delPath,
            mode: "100644",
            type: "blob",
            sha: null
          });
        }
        const treeRes = await ghFetch("/git/trees", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            base_tree: baseTreeSha,
            tree: treeEntries
          })
        });
        if (!treeRes.ok) {
          const ej = await treeRes.json().catch(() => null);
          return { ok: false, error: ej?.message || `GitHub tree HTTP ${treeRes.status}` };
        }
        const treeJson = await treeRes.json();
        const newTreeSha = String(treeJson?.sha || "");
        if (!newTreeSha) {
          return { ok: false, error: "Gagal membuat Git tree baru" };
        }
        const newCommitRes = await ghFetch("/git/commits", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: commitMessage,
            tree: newTreeSha,
            parents: [headCommitSha]
          })
        });
        if (!newCommitRes.ok) {
          const ej = await newCommitRes.json().catch(() => null);
          return { ok: false, error: ej?.message || `GitHub create commit HTTP ${newCommitRes.status}` };
        }
        const newCommitJson = await newCommitRes.json();
        const newCommitSha = String(newCommitJson?.sha || "");
        const patchRefRes = await ghFetch(`/git/refs/heads/${encodeURIComponent(branch)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sha: newCommitSha, force: false })
        });
        if (!patchRefRes.ok) {
          const ej = await patchRefRes.json().catch(() => null);
          return { ok: false, error: ej?.message || `GitHub update ref HTTP ${patchRefRes.status}` };
        }
        return { ok: true };
      };
      try {
        const allFilesToWrite = [
          ...changedFiles,
          { repoPath: manifestPath, contentStr: manifestStr }
        ];
        let commitOk = false;
        let commitErr = "";
        if (allFilesToWrite.length <= 2 && deletedRepoPaths.length === 0) {
          let allOk = true;
          for (const item of allFilesToWrite) {
            const putRes = await putSingleContentsFile(item.repoPath, item.contentStr, commitMessage);
            if (!putRes.ok) {
              allOk = false;
              commitErr = putRes.error || "Gagal menulis file cadangan ke GitHub";
              break;
            }
          }
          commitOk = allOk;
        } else {
          let treeRes = await commitViaGitTreesApi(allFilesToWrite, deletedRepoPaths);
          if (!treeRes.ok && treeRes.error && /fast forward|409|422/i.test(treeRes.error)) {
            treeRes = await commitViaGitTreesApi(allFilesToWrite, deletedRepoPaths);
          }
          if (treeRes.ok) {
            commitOk = true;
            for (const item of allFilesToWrite) {
              githubFileShaCache.delete(`${repo}@${branch}:${item.repoPath}`);
            }
          } else if (treeRes.branchMissing) {
            const bootstrapRes = await putSingleContentsFile(
              manifestPath,
              manifestStr,
              `backup(${reasonLabel}): init branch ${branch} (${actorLabel})`
            );
            if (!bootstrapRes.ok) {
              commitErr = bootstrapRes.error || "Gagal menginisialisasi commit awal di repositori GitHub.";
            } else if (changedFiles.length === 0) {
              commitOk = true;
            } else if (changedFiles.length === 1) {
              const singleRes = await putSingleContentsFile(
                changedFiles[0].repoPath,
                changedFiles[0].contentStr,
                commitMessage
              );
              if (singleRes.ok) {
                commitOk = true;
              } else {
                commitErr = singleRes.error || "Gagal menulis partisi awal ke GitHub.";
              }
            } else {
              const atomicRes = await commitViaGitTreesApi(changedFiles, []);
              if (atomicRes.ok) {
                commitOk = true;
                for (const item of allFilesToWrite) {
                  githubFileShaCache.delete(`${repo}@${branch}:${item.repoPath}`);
                }
              } else {
                commitErr = atomicRes.error || "Gagal mengirim seluruh partisi setelah inisialisasi branch GitHub.";
              }
            }
          } else {
            commitErr = treeRes.error || "Gagal membuat commit partisi di GitHub";
          }
        }
        if (commitOk) {
          githubRemoteManifestCache.set(userQueueKey, {
            hashes: { ...manifest.partitionHashes },
            paths: { ...manifest.partitionPaths }
          });
          lastExternalMirrorAtIso = nowIso;
          lastExternalMirrorOk = true;
          lastExternalMirrorError = "";
          return { ok: true, provider: "github" };
        }
        lastExternalMirrorAtIso = nowIso;
        lastExternalMirrorOk = false;
        lastExternalMirrorError = commitErr;
        return { ok: false, provider: "github", error: commitErr };
      } catch (err) {
        const rawErrMsg = err?.name === "AbortError" ? `Koneksi ke GitHub "${repo}" timeout saat mengirim file partisi. Coba ulangi migrasi.` : err?.message || "Gagal mengirim commit partisi cadangan ke GitHub";
        lastExternalMirrorAtIso = nowIso;
        lastExternalMirrorOk = false;
        lastExternalMirrorError = rawErrMsg;
        return { ok: false, provider: "github", error: rawErrMsg };
      }
    });
  }
  return { ok: true, provider: "server_vault" };
};
var verifiedAdminRoleCache = /* @__PURE__ */ new Map();
var getFirebaseProjectConfig = () => {
  let fileProjectId = "";
  let fileDatabaseId = "(default)";
  const parsed = readFirebaseAppletConfigFile();
  if (parsed) {
    fileProjectId = String(parsed?.projectId || "").trim();
    fileDatabaseId = String(parsed?.firestoreDatabaseId || "(default)").trim() || "(default)";
  }
  const envProjectId = String(
    process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || ""
  ).trim();
  const envDatabaseId = String(
    process.env.FIRESTORE_DATABASE_ID || process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || ""
  ).trim();
  const projectId = envProjectId || fileProjectId;
  const isOverridden = Boolean(envProjectId && fileProjectId && envProjectId !== fileProjectId);
  const databaseId = envDatabaseId || (isOverridden ? "(default)" : fileDatabaseId);
  return { projectId, databaseId };
};
var isProtectedMainAdminEmail = (email) => {
  const cleanEmail = normalizeEmail(email);
  return Boolean(cleanEmail && MAIN_ADMIN_EMAILS.has(cleanEmail));
};
var fetchAuthoritativeUserDocFromFirestore = async (uid, idToken) => {
  if (!uid || !idToken) return null;
  const { projectId, databaseId } = getFirebaseProjectConfig();
  if (!projectId) return null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3200);
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      projectId
    )}/databases/${encodeURIComponent(databaseId)}/documents/users/${encodeURIComponent(uid)}`;
    const res = await fetch(url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${idToken}`,
        Accept: "application/json"
      },
      signal: controller.signal
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const json = await res.json().catch(() => null);
    const fields = json?.fields;
    if (!fields || typeof fields !== "object") return null;
    const getStr = (k) => {
      const v = fields[k];
      if (!v) return void 0;
      if (typeof v.stringValue === "string") return v.stringValue;
      return void 0;
    };
    return {
      uid,
      email: normalizeEmail(getStr("email") || ""),
      peran: getStr("peran"),
      statusPersetujuan: getStr("statusPersetujuan"),
      mulaiPada: getStr("mulaiPada"),
      berakhirPada: getStr("berakhirPada"),
      keterangan: getStr("keterangan"),
      approvedAt: getStr("approvedAt"),
      revokedAllAt: getStr("revokedAllAt")
    };
  } catch {
    return null;
  }
};
var parseEpochMs = (val) => {
  if (typeof val !== "string" || !val.trim()) return 0;
  const ms = Date.parse(val.trim());
  return Number.isNaN(ms) ? 0 : ms;
};
var checkServerVerifiedAdmin = async (uid, email, idToken) => {
  if (isProtectedMainAdminEmail(email)) return true;
  if (!uid || !idToken) return false;
  const now = Date.now();
  const cached = verifiedAdminRoleCache.get(uid);
  if (cached && cached.expiresAt > now) {
    return cached.isAdmin;
  }
  const fsDoc = await fetchAuthoritativeUserDocFromFirestore(uid, idToken);
  const approvedMs = parseEpochMs(fsDoc?.approvedAt);
  const isPromotedAdmin = Boolean(
    fsDoc && fsDoc.peran === "ADMIN" && (!fsDoc.statusPersetujuan || fsDoc.statusPersetujuan === "aktif") && approvedMs >= activeAccessResetFloorMs
  );
  if (verifiedAdminRoleCache.size > 500) {
    verifiedAdminRoleCache.clear();
  }
  verifiedAdminRoleCache.set(uid, {
    isAdmin: isPromotedAdmin,
    expiresAt: now + 3e4
  });
  return isPromotedAdmin;
};
var invalidateAdminVerificationCacheForUid = (uid) => {
  if (uid) {
    verifiedAdminRoleCache.delete(uid);
  } else {
    verifiedAdminRoleCache.clear();
  }
};
var verifyFirebaseIdTokenString = async (rawToken) => {
  const idToken = String(rawToken || "").trim();
  if (!idToken || idToken.length < 40 || idToken.length > 8192) return null;
  const tokenHash = crypto3.createHash("sha256").update(idToken).digest("hex");
  const now = Date.now();
  const cached = verifiedTokenCache.get(tokenHash);
  if (cached && cached.expiresAt > now) {
    const isMainAdmin = Boolean(cached.emailVerified && isProtectedMainAdminEmail(cached.email));
    const isAdmin = isMainAdmin || cached.emailVerified && await checkServerVerifiedAdmin(cached.uid, cached.email, idToken);
    return {
      uid: cached.uid,
      email: cached.email,
      isAdmin,
      isMainAdmin,
      idToken
    };
  }
  const apiKey = getFirebaseWebApiKey();
  if (!apiKey) return null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5e3);
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
        signal: controller.signal
      }
    );
    clearTimeout(timer);
    if (!res.ok) return null;
    const json = await res.json().catch(() => null);
    const fbUser = Array.isArray(json?.users) ? json.users[0] : null;
    const uid = typeof fbUser?.localId === "string" ? fbUser.localId.trim() : "";
    const email = normalizeEmail(fbUser?.email || "");
    const hasGoogleProvider = Array.isArray(fbUser?.providerUserInfo) ? fbUser.providerUserInfo.some((p) => p?.providerId === "google.com") : false;
    const emailVerified = Boolean(fbUser?.emailVerified || hasGoogleProvider);
    if (!uid) return null;
    if (verifiedTokenCache.size > 500) {
      verifiedTokenCache.clear();
    }
    verifiedTokenCache.set(tokenHash, {
      uid,
      email,
      emailVerified,
      expiresAt: now + 6e4
    });
    const isMainAdmin = Boolean(emailVerified && isProtectedMainAdminEmail(email));
    const isAdmin = isMainAdmin || emailVerified && await checkServerVerifiedAdmin(uid, email, idToken);
    return {
      uid,
      email,
      isAdmin,
      isMainAdmin,
      idToken
    };
  } catch {
    return null;
  }
};
var verifyFirebaseBearerToken = async (req) => {
  const authHeader = String(req.headers.authorization || "");
  if (!authHeader.startsWith("Bearer ")) return null;
  return verifyFirebaseIdTokenString(authHeader.slice(7));
};
var applyResetFloorToRealtimeHub = (resetIso, forceAll) => {
  const parsedMs = parseEpochMs(resetIso);
  const nextFloorMs = Math.max(GLOBAL_ACCESS_RESET_FLOOR_MS, activeAccessResetFloorMs, parsedMs || Date.now());
  const nextFloorIso = new Date(nextFloorMs).toISOString();
  activeAccessResetFloorMs = nextFloorMs;
  activeAccessResetFloorIso = nextFloorIso;
  resetFloorAppliedIso = nextFloorIso;
  cachedSheetUsers.clear();
  verifiedAdminRoleCache.clear();
  const updatedUsers = [];
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  for (const [k, u] of realtimeUsers.entries()) {
    const email = normalizeEmail(u?.email);
    if (!email || isProtectedMainAdminEmail(email)) continue;
    const status = String(u?.statusPersetujuan || "menunggu").toLowerCase();
    if (status === "diblokir") continue;
    const approvedMs = parseEpochMs(u?.approvedAt);
    const shouldReset = forceAll || status !== "menunggu" || u?.peran === "ADMIN" || approvedMs < nextFloorMs;
    if (!shouldReset) continue;
    const nextUser = {
      ...u,
      statusPersetujuan: "menunggu",
      peran: "USER",
      mulaiPada: "",
      berakhirPada: "",
      approvedAt: "",
      revokedAllAt: resetIso || nowIso,
      keterangan: REVOKED_ACCESS_WAITING_NOTE,
      updatedAt: nowIso
    };
    realtimeUsers.set(k, nextUser);
    updatedUsers.push(nextUser);
  }
  for (const [devId, dev] of realtimeDevices.entries()) {
    const devEmail = normalizeEmail(dev?.userEmail);
    if (!devEmail || isProtectedMainAdminEmail(devEmail)) continue;
    if (String(dev?.statusPersetujuan || "").toLowerCase() === "diblokir") continue;
    realtimeDevices.set(devId, {
      ...dev,
      peran: "USER",
      statusPersetujuan: "menunggu",
      sessionState: "registering"
    });
  }
  return updatedUsers;
};
var loadRealtimeCacheFromDisk = () => {
  try {
    if (fs.existsSync(REALTIME_CACHE_FILE)) {
      const raw = fs.readFileSync(REALTIME_CACHE_FILE, "utf8");
      const parsed = JSON.parse(raw);
      if (typeof parsed?.activeAccessResetFloorIso === "string") {
        const ms = parseEpochMs(parsed.activeAccessResetFloorIso);
        if (ms > activeAccessResetFloorMs) {
          activeAccessResetFloorMs = ms;
          activeAccessResetFloorIso = parsed.activeAccessResetFloorIso;
        }
      }
      if (typeof parsed?.resetFloorAppliedIso === "string") {
        resetFloorAppliedIso = parsed.resetFloorAppliedIso;
      }
      if (Array.isArray(parsed?.users)) {
        parsed.users.forEach((u) => {
          if (u && typeof u.uid === "string" && u.uid) {
            const cleanUser = { ...u };
            delete cleanUser.sandi;
            realtimeUsers.set(u.uid, cleanUser);
          }
        });
      }
      if (Array.isArray(parsed?.devices)) {
        parsed.devices.forEach((d) => {
          if (d && typeof d.deviceId === "string" && d.deviceId) {
            realtimeDevices.set(d.deviceId, d);
          }
        });
      }
      if (parsed?.sheetSyncConfig && (typeof parsed.sheetSyncConfig.spreadsheetId === "string" || typeof parsed.sheetSyncConfig.webhookUrl === "string")) {
        sheetSyncConfig = parsed.sheetSyncConfig;
      }
      if (Array.isArray(parsed?.cachedSheetUsers)) {
        parsed.cachedSheetUsers.forEach((su) => {
          const em = normalizeEmail(su?.email);
          if (em && isValidEmail(em)) {
            cachedSheetUsers.set(em, { ...su, email: em });
          }
        });
      }
      if (Array.isArray(parsed?.deletedAccountTombstones)) {
        parsed.deletedAccountTombstones.forEach((entry) => {
          if (Array.isArray(entry) && typeof entry[0] === "string" && typeof entry[1] === "number") {
            const em = normalizeEmail(entry[0]);
            if (em && Number.isFinite(entry[1])) {
              deletedAccountTombstones.set(em, entry[1]);
            }
          }
        });
      }
    }
  } catch (err) {
    console.warn("[RealtimeHub] Notice loading cache:", err);
  }
  if (!resetFloorAppliedIso || parseEpochMs(resetFloorAppliedIso) < activeAccessResetFloorMs) {
    const swept = applyResetFloorToRealtimeHub(activeAccessResetFloorIso, false);
    if (swept.length > 0 || !resetFloorAppliedIso) {
      resetFloorAppliedIso = activeAccessResetFloorIso;
      schedulePersistRealtimeCache();
    }
  }
};
var schedulePersistRealtimeCache = () => {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    try {
      const payload = {
        updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
        activeAccessResetFloorIso,
        resetFloorAppliedIso,
        users: Array.from(realtimeUsers.values()).slice(0, 1e4),
        devices: Array.from(realtimeDevices.values()).slice(0, 2e3),
        sheetSyncConfig,
        cachedSheetUsers: Array.from(cachedSheetUsers.values()).slice(0, 1e4),
        deletedAccountTombstones: Array.from(deletedAccountTombstones.entries()).slice(-2e3)
      };
      fs.writeFileSync(REALTIME_CACHE_FILE, JSON.stringify(payload), "utf8");
    } catch (err) {
      console.warn("[RealtimeHub] Notice writing cache:", err);
    }
  }, 300);
};
var parseCsvRows = (csvText) => {
  const rows = [];
  let row = [];
  let cell = "";
  let inQuotes = false;
  for (let i = 0; i < csvText.length; i++) {
    const ch = csvText[i];
    if (inQuotes) {
      if (ch === '"') {
        if (csvText[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\r") {
      if (csvText[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
};
var normalizeServerSheetStatus = (raw) => {
  const val = String(raw ?? "").trim().toLowerCase();
  if (val === "diblokir" || val === "blokir" || val === "blocked" || val === "nonaktif" || val === "non-aktif" || val === "ditolak" || val === "suspend" || val === "suspended") {
    return "diblokir";
  }
  if (val === "menunggu" || val === "pending" || val === "wait" || val === "waiting" || val === "belum acc" || val === "belum disetujui") {
    return "menunggu";
  }
  return "aktif";
};
var normalizeDateCell = (raw) => {
  const val = String(raw ?? "").trim();
  if (!val) return "";
  const lower = val.toLowerCase();
  if (lower === "tanpa batas" || lower === "unlimited" || lower === "selamanya" || lower === "-" || lower === "none" || lower === "tidak ada") {
    return "";
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(val)) return val;
  const slashMatch = val.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (slashMatch) {
    const [, a, b, y] = slashMatch;
    const first = Number(a);
    const second = Number(b);
    const month = first > 12 ? second : first;
    const day = first > 12 ? first : second;
    return `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }
  return val.slice(0, 32);
};
var isValidAppsScriptWebhookUrl = (rawUrl) => {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return host === "script.google.com" || host === "script.googleusercontent.com";
  } catch {
    return false;
  }
};
var getTodayIsoLocal = () => {
  const now = /* @__PURE__ */ new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
    now.getDate()
  ).padStart(2, "0")}`;
};
var computeUserEffectiveCategory = (u) => {
  const status = String(u?.statusPersetujuan || "menunggu").toLowerCase();
  if (status === "diblokir") return "diblokir";
  if (status === "menunggu" || status === "pending") return "menunggu";
  const berakhir = typeof u?.berakhirPada === "string" ? u.berakhirPada.trim() : "";
  if (berakhir && u?.peran !== "ADMIN" && getTodayIsoLocal() > berakhir) {
    return "kedaluwarsa";
  }
  return "aktif";
};
var buildAppsScriptWebhookPayload = (usersList) => {
  const dedupByEmail = /* @__PURE__ */ new Map();
  for (const u of usersList) {
    const email = normalizeEmail(u?.email);
    if (!email) continue;
    dedupByEmail.set(email, u);
  }
  const uniqueUsers = Array.from(dedupByEmail.values());
  let menunggu = 0;
  let aktif = 0;
  let kedaluwarsa = 0;
  let diblokir = 0;
  const rows = uniqueUsers.map((u) => {
    const cat = computeUserEffectiveCategory(u);
    if (cat === "menunggu") menunggu++;
    else if (cat === "aktif") aktif++;
    else if (cat === "kedaluwarsa") kedaluwarsa++;
    else if (cat === "diblokir") diblokir++;
    const statusLabel = cat === "menunggu" ? "Daftar Tunggu (Menunggu ACC)" : cat === "aktif" ? "Aktif (ACC)" : cat === "kedaluwarsa" ? "Kedaluwarsa" : "Diblokir";
    return {
      email: normalizeEmail(u.email),
      namaLengkap: String(u.namaLengkap || "").trim(),
      profesi: String(u.profesi || "").trim(),
      namaSPPG: String(u.namaSPPG || "").trim(),
      noHp: String(u.noHp || "").trim(),
      peran: u.peran === "ADMIN" ? "ADMIN" : "USER",
      statusPersetujuan: String(u.statusPersetujuan || "menunggu"),
      statusEfektif: cat,
      statusLabel,
      mulaiPada: typeof u.mulaiPada === "string" ? u.mulaiPada.trim() : "",
      berakhirPada: typeof u.berakhirPada === "string" && u.berakhirPada.trim() ? u.berakhirPada.trim() : "Tanpa Batas",
      keterangan: typeof u.keterangan === "string" ? u.keterangan.trim() : "",
      loginPertama: String(u.loginPertama || u.createdAt || ""),
      loginTerakhir: String(u.loginTerakhir || ""),
      loginCount: Number(u.loginCount) || 1,
      sumber: String(u.sumber || (u.registeredViaSpreadsheet ? "Spreadsheet" : "Login Google"))
    };
  });
  return {
    action: "sync_users",
    app: "SISPERMBG",
    syncedAt: (/* @__PURE__ */ new Date()).toISOString(),
    summary: {
      total: rows.length,
      menunggu,
      aktif,
      kedaluwarsa,
      diblokir
    },
    users: rows
  };
};
var dispatchAppsScriptWebhook = async (webhookUrl, usersList) => {
  const trimmedUrl = (webhookUrl || "").trim();
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  if (!isValidAppsScriptWebhookUrl(trimmedUrl)) {
    return {
      ok: false,
      pushedCount: 0,
      syncedAt: nowIso,
      message: "URL Webhook harus berupa tautan HTTPS Google Apps Script Web App (https://script.google.com/macros/s/.../exec)."
    };
  }
  const payload = buildAppsScriptWebhookPayload(usersList);
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12e3);
    const resp = await fetch(trimmedUrl, {
      method: "POST",
      headers: {
        "Content-Type": "text/plain;charset=utf-8"
      },
      redirect: "follow",
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    clearTimeout(timer);
    const text = await resp.text().catch(() => "");
    if (!resp.ok) {
      return {
        ok: false,
        statusCode: resp.status,
        pushedCount: 0,
        syncedAt: nowIso,
        message: `Apps Script Webhook mengembalikan status ${resp.status}. Pastikan Web App dideploy dengan akses "Anyone" (Siapa saja).`
      };
    }
    let parsedResp = null;
    try {
      parsedResp = JSON.parse(text);
    } catch {
    }
    if (parsedResp && parsedResp.ok === false) {
      return {
        ok: false,
        statusCode: resp.status,
        pushedCount: 0,
        syncedAt: nowIso,
        message: parsedResp.error || "Apps Script Webhook melaporkan kegagalan pemrosesan."
      };
    }
    if (sheetSyncConfig && sheetSyncConfig.webhookUrl === trimmedUrl) {
      sheetSyncConfig = {
        ...sheetSyncConfig,
        lastWebhookPushAt: nowIso,
        lastWebhookStatus: `Berhasil (${payload.users.length} pengguna)`
      };
      schedulePersistRealtimeCache();
    }
    return {
      ok: true,
      statusCode: resp.status,
      pushedCount: payload.users.length,
      syncedAt: nowIso,
      message: `Data ${payload.users.length} pengguna & ringkasan status berhasil dikirim ke Google Spreadsheet melalui Apps Script Webhook.`
    };
  } catch (err) {
    return {
      ok: false,
      pushedCount: 0,
      syncedAt: nowIso,
      message: err?.name === "AbortError" ? "Waktu koneksi ke Google Apps Script Webhook habis (timeout 12 detik)." : err?.message || "Gagal mengirim data ke Google Apps Script Webhook."
    };
  }
};
var scheduleAutoWebhookPush = () => {
  if (!sheetSyncConfig?.autoWebhookEnabled || !sheetSyncConfig?.webhookUrl) return;
  if (!isValidAppsScriptWebhookUrl(sheetSyncConfig.webhookUrl)) return;
  if (autoWebhookTimer) clearTimeout(autoWebhookTimer);
  const targetUrl = sheetSyncConfig.webhookUrl;
  autoWebhookTimer = setTimeout(() => {
    autoWebhookTimer = null;
    dispatchAppsScriptWebhook(targetUrl, Array.from(realtimeUsers.values())).catch((err) => {
      console.warn("[AppsScriptWebhook] Auto-push notice:", err);
    });
  }, 1800);
};
var parseSheetRowsOnServer = (rows) => {
  if (!Array.isArray(rows) || rows.length === 0) return [];
  const firstRow = rows[0].map((c) => String(c ?? "").trim().toLowerCase());
  const firstRowHasEmail = firstRow.some((c) => isValidEmail(c));
  const findHeader = (patterns) => {
    for (let i = 0; i < firstRow.length; i++) {
      if (firstRow[i] && patterns.some((rx) => rx.test(firstRow[i]))) return i;
    }
    return -1;
  };
  let hasHeader = false;
  let emailIdx = 0;
  let namaIdx = 1;
  let profesiIdx = 2;
  let sppgIdx = 3;
  let hpIdx = 4;
  let peranIdx = 5;
  let statusIdx = 6;
  let mulaiIdx = -1;
  let berakhirIdx = 7;
  let keteranganIdx = -1;
  let loginPertamaIdx = -1;
  let loginIdx = 8;
  let loginCountIdx = -1;
  let sumberIdx = 9;
  if (!firstRowHasEmail) {
    const hEmail = findHeader([/\bemail\b/, /e-mail/, /gmail/, /alamat\s*email/, /\bakun\b/]);
    const hNama = findHeader([/nama\s*lengkap/, /^nama$/, /nama\s*pengguna/, /full\s*name/, /^name$/]);
    const hStatus = findHeader([/status/, /\bacc\b/, /persetujuan/, /approval/]);
    if (hEmail >= 0 || hNama >= 0 || hStatus >= 0) {
      hasHeader = true;
      emailIdx = hEmail >= 0 ? hEmail : 0;
      namaIdx = hNama >= 0 ? hNama : emailIdx === 0 ? 1 : 0;
      profesiIdx = findHeader([/profesi/, /jabatan/, /pekerjaan/]);
      sppgIdx = findHeader([/sppg/, /lembaga/, /instansi/, /dapur/, /unit/]);
      hpIdx = findHeader([/no\.?\s*hp/, /^hp$/, /whatsapp/, /\bwa\b/, /telepon/, /phone/, /kontak/]);
      peranIdx = findHeader([/^peran$/, /^role$/, /hak\s*akses/, /level/]);
      statusIdx = hStatus;
      mulaiIdx = findHeader([/mulai/, /start\s*date/, /tanggal\s*mulai/]);
      berakhirIdx = findHeader([/berakhir/, /masa\s*aktif/, /expir/, /kadaluarsa/, /kedaluwarsa/, /berlaku/]);
      keteranganIdx = findHeader([/keterangan/, /catatan/, /note/, /alasan/]);
      loginPertamaIdx = findHeader([/login\s*pertama/, /first\s*login/]);
      loginIdx = findHeader([/login\s*terakhir/, /last\s*login/, /terakhir\s*masuk/]);
      loginCountIdx = findHeader([/jumlah\s*login/, /login\s*count/, /total\s*login/]);
      sumberIdx = findHeader([/sumber/, /source/]);
    }
  }
  if (!hasHeader) {
    for (let r = 0; r < Math.min(rows.length, 15); r++) {
      const idx = (rows[r] || []).findIndex((c) => isValidEmail(normalizeEmail(c)));
      if (idx >= 0) {
        emailIdx = idx;
        namaIdx = idx === 0 ? 1 : 0;
        break;
      }
    }
  }
  const startIdx = hasHeader ? 1 : 0;
  const byEmail = /* @__PURE__ */ new Map();
  for (let i = startIdx; i < rows.length; i++) {
    const row = rows[i] || [];
    let email = normalizeEmail(row[emailIdx]);
    if (!isValidEmail(email)) {
      const fallbackCell = row.find((c) => isValidEmail(normalizeEmail(c)));
      email = normalizeEmail(fallbackCell);
    }
    if (!isValidEmail(email)) continue;
    const getVal = (colIdx) => colIdx >= 0 && colIdx < row.length ? String(row[colIdx] ?? "").trim() : "";
    const rawName = getVal(namaIdx);
    const safeName = rawName && normalizeEmail(rawName) !== email ? rawName : email.split("@")[0] || "Pengguna SISPERMBG";
    const rawRole = getVal(peranIdx).toUpperCase();
    const rawCount = Number(getVal(loginCountIdx));
    byEmail.set(email, {
      rowNumber: i + 1,
      email,
      namaLengkap: safeName.slice(0, 160),
      profesi: (getVal(profesiIdx) || "Ahli Gizi / Pengelola SPPG").slice(0, 120),
      namaSPPG: getVal(sppgIdx).slice(0, 160),
      noHp: getVal(hpIdx).slice(0, 40),
      peran: rawRole === "ADMIN" || rawRole === "ADMINISTRATOR" ? "ADMIN" : "USER",
      statusPersetujuan: normalizeServerSheetStatus(getVal(statusIdx)),
      mulaiPada: normalizeDateCell(getVal(mulaiIdx)),
      berakhirPada: normalizeDateCell(getVal(berakhirIdx)),
      keterangan: getVal(keteranganIdx).slice(0, 300),
      loginPertama: getVal(loginPertamaIdx).slice(0, 64),
      loginTerakhir: getVal(loginIdx).slice(0, 64),
      loginCount: Number.isFinite(rawCount) && rawCount > 0 ? Math.floor(rawCount) : 1,
      sumber: (getVal(sumberIdx) || "Spreadsheet").slice(0, 64)
    });
  }
  return Array.from(byEmail.values());
};
var mergeSheetUsersIntoRealtimeHub = (sheetUsers) => {
  const nowIso = new Date(Math.max(Date.now(), activeAccessResetFloorMs + 1e3)).toISOString();
  let createdCount = 0;
  let updatedCount = 0;
  const impactedEmails = [];
  for (const su of sheetUsers) {
    const email = normalizeEmail(su.email);
    if (!isValidEmail(email)) continue;
    const isActiveSheetRow = su.statusPersetujuan === "aktif";
    cachedSheetUsers.set(email, {
      ...su,
      approvedAt: isActiveSheetRow ? nowIso : ""
    });
    let existingKey = "";
    let existingVal = null;
    for (const [k, u] of realtimeUsers.entries()) {
      if (normalizeEmail(u.email) === email) {
        existingKey = k;
        existingVal = u;
        break;
      }
    }
    if (existingVal && existingKey) {
      const promotedFromWaiting = existingVal.statusPersetujuan === "menunggu" && isActiveSheetRow;
      const nextStatus = promotedFromWaiting ? "aktif" : existingVal.statusPersetujuan || su.statusPersetujuan;
      const nextPeran = existingVal.peran === "ADMIN" ? "ADMIN" : su.peran;
      const nextMulai = existingVal.mulaiPada ?? su.mulaiPada ?? "";
      const nextBerakhir = existingVal.berakhirPada !== void 0 ? existingVal.berakhirPada : su.berakhirPada ?? "";
      const hasChange = existingVal.statusPersetujuan !== nextStatus || existingVal.peran !== nextPeran || (existingVal.mulaiPada ?? "") !== nextMulai || (existingVal.berakhirPada ?? "") !== nextBerakhir || !existingVal.registeredViaSpreadsheet;
      const mergedUser = {
        ...existingVal,
        namaLengkap: existingVal.namaLengkap || su.namaLengkap,
        profesi: existingVal.profesi || su.profesi,
        namaSPPG: existingVal.namaSPPG || su.namaSPPG,
        noHp: existingVal.noHp || su.noHp,
        mulaiPada: nextMulai,
        berakhirPada: nextBerakhir,
        keterangan: existingVal.keterangan || su.keterangan || "",
        peran: nextPeran,
        statusPersetujuan: nextStatus,
        approvedAt: promotedFromWaiting ? nowIso : existingVal.statusPersetujuan === "aktif" ? existingVal.approvedAt || "" : "",
        revokedAllAt: promotedFromWaiting ? "" : existingVal.revokedAllAt || "",
        registeredViaSpreadsheet: true,
        sumber: existingVal.sumber || su.sumber || "Spreadsheet",
        updatedAt: nowIso
      };
      realtimeUsers.set(existingKey, mergedUser);
      broadcastRealtimeEvent("user_upsert", mergedUser);
      if (hasChange) {
        updatedCount++;
        impactedEmails.push(email);
      }
    } else {
      const sheetUid = `sheet_user_${email.replace(/[^a-z0-9]/g, "_")}`;
      const createdUser = {
        uid: sheetUid,
        id: sheetUid,
        email,
        namaLengkap: su.namaLengkap,
        profesi: su.profesi,
        namaSPPG: su.namaSPPG,
        noHp: su.noHp,
        peran: su.peran,
        statusPersetujuan: su.statusPersetujuan,
        mulaiPada: su.mulaiPada || "",
        berakhirPada: su.berakhirPada || "",
        keterangan: su.keterangan || "",
        approvedAt: isActiveSheetRow ? nowIso : "",
        revokedAllAt: "",
        authProvider: "google",
        emailVerified: true,
        registeredViaSpreadsheet: true,
        sumber: su.sumber || "Spreadsheet",
        loginPertama: su.loginPertama || nowIso,
        loginCount: su.loginCount || 1,
        createdAt: nowIso,
        updatedAt: nowIso,
        loginTerakhir: su.loginTerakhir || null
      };
      realtimeUsers.set(sheetUid, createdUser);
      broadcastRealtimeEvent("user_upsert", createdUser);
      createdCount++;
      impactedEmails.push(email);
    }
  }
  schedulePersistRealtimeCache();
  return { createdCount, updatedCount, impactedEmails };
};
var fetchPublicGoogleSheetUsers = async (params) => {
  const spreadsheetId = clampField(params.spreadsheetId, 128);
  if (!spreadsheetId || !/^[a-zA-Z0-9_-]+$/.test(spreadsheetId)) {
    return { ok: false, users: [], error: "ID Spreadsheet tidak valid." };
  }
  const query = new URLSearchParams({ tqx: "out:csv" });
  if (params.sheetTitle) {
    query.set("sheet", params.sheetTitle);
  } else if (params.gid) {
    query.set("gid", params.gid);
  }
  const csvUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(
    spreadsheetId
  )}/gviz/tq?${query.toString()}`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7e3);
    const res = await fetch(csvUrl, {
      method: "GET",
      redirect: "follow",
      signal: controller.signal
    });
    clearTimeout(timer);
    const contentType = (res.headers.get("content-type") || "").toLowerCase();
    const text = await res.text();
    if (!res.ok || contentType.includes("text/html") || text.trim().startsWith("<!DOCTYPE") || text.trim().startsWith("<html")) {
      return {
        ok: false,
        users: [],
        requiresOAuth: true,
        error: "Spreadsheet bersifat privat. Hubungkan Google Sheets di Panel Admin atau ubah izin berbagi spreadsheet menjadi 'Siapa saja yang memiliki link dapat melihat'."
      };
    }
    const parsedRows = parseCsvRows(text);
    const users = parseSheetRowsOnServer(parsedRows);
    lastPublicSheetFetchAt = Date.now();
    const mergeStats = users.length > 0 ? mergeSheetUsersIntoRealtimeHub(users) : { createdCount: 0, updatedCount: 0, impactedEmails: [] };
    return { ok: true, users, mergeStats };
  } catch (err) {
    return {
      ok: false,
      users: [],
      error: err?.message || "Gagal mengambil data spreadsheet."
    };
  }
};
var stripRealtimeUserSecrets = (u) => {
  if (!u || typeof u !== "object") return null;
  if (!("sandi" in u)) return u;
  const copy = { ...u };
  delete copy.sandi;
  return copy;
};
var isEmailTombstonedForActivity = (email, activityMs = 0) => {
  const deletedMs = deletedAccountTombstones.get(email);
  if (!deletedMs) return false;
  return activityMs <= deletedMs + 1500;
};
var collectAllKnownHubUsers = () => {
  const byEmail = /* @__PURE__ */ new Map();
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  for (const u of realtimeUsers.values()) {
    const clean = stripRealtimeUserSecrets(u);
    if (!clean) continue;
    const em = normalizeEmail(clean.email);
    if (!isValidEmail(em) || em === "demo@sispermbg.id") continue;
    byEmail.set(em, { ...clean, email: em });
  }
  for (const su of cachedSheetUsers.values()) {
    const em = normalizeEmail(su?.email);
    if (!isValidEmail(em) || em === "demo@sispermbg.id" || byEmail.has(em)) continue;
    const sheetActivityMs = Math.max(
      parseEpochMs(su.loginTerakhir),
      parseEpochMs(su.approvedAt),
      parseEpochMs(su.loginPertama)
    );
    if (isEmailTombstonedForActivity(em, sheetActivityMs)) continue;
    const sheetUid = `sheet_user_${em.replace(/[^a-z0-9]/g, "_")}`;
    byEmail.set(em, {
      uid: sheetUid,
      id: sheetUid,
      email: em,
      namaLengkap: su.namaLengkap || em.split("@")[0] || "Pengguna SISPERMBG",
      profesi: su.profesi || "Ahli Gizi / Pengelola SPPG",
      namaSPPG: su.namaSPPG || "",
      noHp: su.noHp || "",
      peran: isProtectedMainAdminEmail(em) ? "ADMIN" : su.peran === "ADMIN" ? "ADMIN" : "USER",
      statusPersetujuan: isProtectedMainAdminEmail(em) ? "aktif" : su.statusPersetujuan || "aktif",
      mulaiPada: su.mulaiPada || "",
      berakhirPada: su.berakhirPada || "",
      keterangan: su.keterangan || "",
      approvedAt: su.statusPersetujuan === "aktif" ? su.approvedAt || nowIso : "",
      revokedAllAt: "",
      registeredViaSpreadsheet: true,
      sumber: su.sumber || "Spreadsheet",
      loginPertama: su.loginPertama || nowIso,
      loginTerakhir: su.loginTerakhir || null,
      loginCount: su.loginCount || 1,
      createdAt: su.loginPertama || nowIso,
      updatedAt: su.approvedAt || su.loginTerakhir || nowIso
    });
  }
  for (const b of userWorkspaceBackups.values()) {
    const wsProfile = b?.workspace && typeof b.workspace === "object" ? b.workspace.profile : null;
    const em = normalizeEmail(b?.email || b?.workspace?.email || wsProfile?.email);
    if (!isValidEmail(em) || em === "demo@sispermbg.id") continue;
    const backupIso = b?.updatedAtIso || nowIso;
    const backupMs = Number(b?.updatedAtMs) || parseEpochMs(backupIso);
    if (isEmailTombstonedForActivity(em, backupMs)) continue;
    const recoveredName = clampField(b?.namaLengkap || wsProfile?.namaKepala || wsProfile?.namaAhliGizi || "", 160) || em.split("@")[0] || "Pengguna SISPERMBG";
    const recoveredSppg = clampField(b?.namaSPPG || wsProfile?.namaLembaga || "", 160);
    const existing = byEmail.get(em);
    if (existing) {
      if (!existing.namaLengkap && recoveredName) existing.namaLengkap = recoveredName;
      if (!existing.namaSPPG && recoveredSppg) existing.namaSPPG = recoveredSppg;
      continue;
    }
    const backupUid = clampField(b?.uid, 128) || `backup_user_${em.replace(/[^a-z0-9]/g, "_")}`;
    const isMain = isProtectedMainAdminEmail(em);
    byEmail.set(em, {
      uid: backupUid,
      id: backupUid,
      email: em,
      namaLengkap: recoveredName,
      profesi: "Ahli Gizi / Pengelola SPPG",
      namaSPPG: recoveredSppg,
      noHp: clampField(wsProfile?.noHpSPPI || "", 40),
      peran: isMain ? "ADMIN" : "USER",
      statusPersetujuan: "aktif",
      mulaiPada: "",
      berakhirPada: "",
      approvedAt: backupIso,
      revokedAllAt: "",
      keterangan: isMain ? "Administrator Utama" : "Terdeteksi dari Backup Workspace",
      authProvider: "google",
      emailVerified: true,
      sumber: "Backup Workspace",
      loginPertama: backupIso,
      loginTerakhir: backupIso,
      loginCount: 1,
      createdAt: backupIso,
      updatedAt: backupIso
    });
  }
  for (const dev of realtimeDevices.values()) {
    const em = normalizeEmail(dev?.userEmail);
    if (!isValidEmail(em) || em === "demo@sispermbg.id" || byEmail.has(em)) continue;
    const seenIso = clampField(dev?.lastSeenAt, 64) || nowIso;
    const seenMs = parseEpochMs(seenIso);
    if (isEmailTombstonedForActivity(em, seenMs)) continue;
    const isMain = isProtectedMainAdminEmail(em);
    const devUid = clampField(dev?.userUid, 128) && dev?.userUid !== "demo_user_5min" ? clampField(dev?.userUid, 128) : `device_user_${em.replace(/[^a-z0-9]/g, "_")}`;
    const devStatus = isMain ? "aktif" : dev?.statusPersetujuan === "diblokir" ? "diblokir" : dev?.statusPersetujuan === "menunggu" ? "menunggu" : "aktif";
    byEmail.set(em, {
      uid: devUid,
      id: devUid,
      email: em,
      namaLengkap: clampField(dev?.userName, 160) || em.split("@")[0] || "Pengguna Baru",
      profesi: "Ahli Gizi / Pengelola SPPG",
      namaSPPG: clampField(dev?.namaSPPG, 160),
      noHp: "",
      peran: isMain ? "ADMIN" : dev?.peran === "ADMIN" && devStatus === "aktif" ? "ADMIN" : "USER",
      statusPersetujuan: devStatus,
      mulaiPada: "",
      berakhirPada: "",
      approvedAt: devStatus === "aktif" ? seenIso : "",
      revokedAllAt: "",
      keterangan: isMain ? "Administrator Utama" : "",
      authProvider: "google",
      emailVerified: true,
      sumber: "Login Google",
      lastDeviceId: clampField(dev?.deviceId, 64) || void 0,
      loginPertama: clampField(dev?.firstSeenAt, 64) || seenIso,
      loginTerakhir: seenIso,
      loginCount: 1,
      createdAt: clampField(dev?.firstSeenAt, 64) || seenIso,
      updatedAt: seenIso,
      _fromDeviceFallback: true
    });
  }
  return Array.from(byEmail.values());
};
var broadcastRealtimeEvent = (eventType, payload) => {
  if (sseClients.size === 0) return;
  const safePayload = eventType === "user_upsert" && payload && typeof payload === "object" ? stripRealtimeUserSecrets(payload) : payload;
  const serialized = `event: ${eventType}
data: ${JSON.stringify(safePayload)}

`;
  const payloadObj = safePayload && typeof safePayload === "object" ? safePayload : null;
  const targetUid = payloadObj ? clampField(payloadObj.uid, 128) : "";
  const targetEmail = payloadObj ? normalizeEmail(payloadObj.email) : "";
  const removedList = Array.isArray(payloadObj?.removedUids) ? payloadObj.removedUids : [];
  for (const client of sseClients) {
    try {
      if (!client.isAdmin) {
        if (eventType === "audit_log_added") {
          continue;
        }
        if (eventType !== "user_upsert" && eventType !== "user_delete" && eventType !== "access_reset") {
          continue;
        }
        if (eventType !== "access_reset") {
          const matchesTenant = targetUid && targetUid === client.uid || client.email && targetEmail && targetEmail === client.email || removedList.includes(client.uid);
          if (!matchesTenant) {
            continue;
          }
        }
      }
      client.res.write(serialized);
    } catch {
      sseClients.delete(client);
    }
  }
};
var parseJsonBodySafe = (body) => {
  if (body && typeof body === "object") return body;
  if (typeof body === "string" && body.trim()) {
    try {
      const parsed = JSON.parse(body);
      if (parsed && typeof parsed === "object") return parsed;
    } catch {
    }
  }
  return {};
};
var clampField = (val, maxLen) => {
  if (typeof val !== "string") return "";
  return val.trim().slice(0, maxLen);
};
var sanitizeRealtimeUser = (raw, callerIsAdmin = false, callerIsMainAdmin = false, authoritativeFsDoc) => {
  const email = normalizeEmail(raw.email);
  const uid = clampField(raw.uid || raw.id || (email ? `custom_user_${email.replace(/[^a-z0-9_-]/g, "_")}` : ""), 128);
  if (!uid || !email) return null;
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  let prev = realtimeUsers.get(uid) || {};
  if (!realtimeUsers.has(uid)) {
    for (const existingUser of realtimeUsers.values()) {
      if (normalizeEmail(existingUser.email) === email) {
        prev = existingUser;
        break;
      }
    }
  }
  if (authoritativeFsDoc) {
    prev = {
      ...prev,
      peran: authoritativeFsDoc.peran ?? prev.peran,
      statusPersetujuan: authoritativeFsDoc.statusPersetujuan ?? prev.statusPersetujuan,
      mulaiPada: authoritativeFsDoc.mulaiPada !== void 0 ? authoritativeFsDoc.mulaiPada : prev.mulaiPada,
      berakhirPada: authoritativeFsDoc.berakhirPada !== void 0 ? authoritativeFsDoc.berakhirPada : prev.berakhirPada,
      keterangan: authoritativeFsDoc.keterangan !== void 0 ? authoritativeFsDoc.keterangan : prev.keterangan,
      approvedAt: authoritativeFsDoc.approvedAt !== void 0 ? authoritativeFsDoc.approvedAt : prev.approvedAt,
      revokedAllAt: authoritativeFsDoc.revokedAllAt !== void 0 ? authoritativeFsDoc.revokedAllAt : prev.revokedAllAt
    };
  }
  const targetIsMainAdmin = isProtectedMainAdminEmail(email);
  const safeApprovedStamp = new Date(Math.max(Date.now(), activeAccessResetFloorMs + 1e3)).toISOString();
  const normalizeStatusVal = (val) => {
    const s = String(val ?? "").toLowerCase().trim();
    if (s === "aktif" || s === "menunggu" || s === "diblokir") return s;
    return "";
  };
  const resolvedPeran = targetIsMainAdmin ? "ADMIN" : callerIsMainAdmin ? clampField(raw.peran ?? prev.peran ?? "USER", 32) === "ADMIN" ? "ADMIN" : "USER" : prev.peran === "ADMIN" ? "ADMIN" : "USER";
  const prevStatus = normalizeStatusVal(prev.statusPersetujuan);
  const rawStatus = normalizeStatusVal(raw.statusPersetujuan);
  const hasExistingRestriction = prevStatus === "diblokir" || prevStatus === "menunggu" || Boolean(typeof prev.berakhirPada === "string" && prev.berakhirPada.trim()) || Boolean(typeof prev.mulaiPada === "string" && prev.mulaiPada.trim());
  let resolvedStatus = "aktif";
  let resolvedMulaiPada = "";
  let resolvedBerakhirPada = "";
  let resolvedApprovedAt = clampField(raw.approvedAt ?? prev.approvedAt ?? "", 64) || safeApprovedStamp;
  let resolvedRevokedAllAt = "";
  let resolvedKeterangan = targetIsMainAdmin ? "Administrator Utama" : "Akses Aktif Otomatis";
  let resolvedSuspensionMode = "";
  if (targetIsMainAdmin) {
    resolvedStatus = "aktif";
    resolvedMulaiPada = "";
    resolvedBerakhirPada = "";
    resolvedRevokedAllAt = "";
    resolvedKeterangan = "Administrator Utama";
    resolvedSuspensionMode = "";
  } else if (callerIsAdmin) {
    resolvedStatus = rawStatus || prevStatus || "aktif";
    resolvedMulaiPada = clampField(raw.mulaiPada !== void 0 ? raw.mulaiPada : prev.mulaiPada ?? "", 32);
    resolvedBerakhirPada = clampField(
      raw.berakhirPada !== void 0 ? raw.berakhirPada : prev.berakhirPada ?? "",
      32
    );
    resolvedApprovedAt = resolvedStatus === "aktif" ? clampField(raw.approvedAt ?? prev.approvedAt ?? "", 64) || safeApprovedStamp : "";
    resolvedRevokedAllAt = resolvedStatus === "menunggu" ? clampField(raw.revokedAllAt !== void 0 ? raw.revokedAllAt : prev.revokedAllAt ?? "", 64) : "";
    resolvedKeterangan = clampField(
      raw.keterangan !== void 0 ? raw.keterangan : prev.keterangan ?? "",
      300
    );
    resolvedSuspensionMode = resolvedStatus === "diblokir" || resolvedStatus === "menunggu" ? clampField(raw.suspensionMode !== void 0 ? raw.suspensionMode : prev.suspensionMode ?? "", 32) : "";
  } else if (hasExistingRestriction) {
    resolvedStatus = prevStatus || "aktif";
    resolvedMulaiPada = clampField(prev.mulaiPada ?? "", 32);
    resolvedBerakhirPada = clampField(prev.berakhirPada ?? "", 32);
    resolvedApprovedAt = resolvedStatus === "aktif" ? clampField(prev.approvedAt ?? "", 64) || safeApprovedStamp : "";
    resolvedRevokedAllAt = clampField(prev.revokedAllAt ?? "", 64);
    resolvedKeterangan = clampField(prev.keterangan ?? "", 300) || "Akses Aktif Otomatis";
    resolvedSuspensionMode = clampField(prev.suspensionMode ?? "", 32);
  }
  const rawKuota = Number(callerIsAdmin ? raw.kuotaPerangkat ?? prev.kuotaPerangkat : prev.kuotaPerangkat);
  const resolvedKuotaPerangkat = Number.isFinite(rawKuota) && rawKuota > 0 ? Math.min(100, Math.floor(rawKuota)) : 0;
  const validKontrolModes = /* @__PURE__ */ new Set(["standar", "terbatas", "baca_saja", "penuh"]);
  const candidateKontrol = clampField(
    callerIsAdmin ? raw.kontrolAkses ?? prev.kontrolAkses ?? "standar" : prev.kontrolAkses ?? "standar",
    32
  );
  const resolvedKontrolAkses = validKontrolModes.has(candidateKontrol) ? candidateKontrol : "standar";
  const incomingLoginCount = Number(raw.loginCount);
  const prevLoginCount = Number(prev.loginCount);
  const resolvedLoginCount = Number.isFinite(incomingLoginCount) && incomingLoginCount > 0 ? Math.floor(incomingLoginCount) : Number.isFinite(prevLoginCount) && prevLoginCount > 0 ? Math.floor(prevLoginCount) : 1;
  const merged = {
    ...prev,
    uid,
    id: uid,
    email,
    namaLengkap: clampField(raw.namaLengkap ?? prev.namaLengkap ?? "", 160),
    profesi: clampField(raw.profesi ?? prev.profesi ?? "", 120),
    namaSPPG: clampField(raw.namaSPPG ?? prev.namaSPPG ?? "", 160),
    noHp: clampField(raw.noHp ?? prev.noHp ?? "", 40),
    peran: resolvedPeran,
    statusPersetujuan: resolvedStatus,
    mulaiPada: resolvedMulaiPada,
    berakhirPada: resolvedBerakhirPada,
    keterangan: resolvedKeterangan,
    suspensionMode: resolvedSuspensionMode,
    kuotaPerangkat: resolvedKuotaPerangkat,
    kontrolAkses: resolvedKontrolAkses,
    approvedAt: resolvedApprovedAt,
    revokedAllAt: resolvedRevokedAllAt,
    authProvider: clampField(raw.authProvider ?? prev.authProvider ?? "", 32) || void 0,
    sumber: clampField(raw.sumber ?? prev.sumber ?? "", 64) || void 0,
    registeredViaSpreadsheet: callerIsAdmin ? typeof raw.registeredViaSpreadsheet === "boolean" ? raw.registeredViaSpreadsheet : Boolean(prev.registeredViaSpreadsheet) : Boolean(prev.registeredViaSpreadsheet),
    emailVerified: typeof raw.emailVerified === "boolean" ? raw.emailVerified : Boolean(prev.emailVerified),
    verificationStatus: clampField(raw.verificationStatus ?? prev.verificationStatus ?? "", 32) || void 0,
    emailVerifiedAt: clampField(raw.emailVerifiedAt ?? prev.emailVerifiedAt ?? "", 64) || void 0,
    activatedBy: callerIsAdmin ? clampField(raw.activatedBy ?? prev.activatedBy ?? "", 40) || void 0 : clampField(prev.activatedBy ?? "", 40) || void 0,
    lastDeviceId: clampField(raw.lastDeviceId ?? prev.lastDeviceId ?? "", 64) || void 0,
    lastDeviceLabel: clampField(raw.lastDeviceLabel ?? prev.lastDeviceLabel ?? "", 160) || void 0,
    lastDeviceSeenAt: clampField(raw.lastDeviceSeenAt ?? prev.lastDeviceSeenAt ?? "", 64) || void 0,
    lastDevice: raw.lastDevice && typeof raw.lastDevice === "object" ? raw.lastDevice : prev.lastDevice,
    loginPertama: typeof prev.loginPertama === "string" && prev.loginPertama ? prev.loginPertama : typeof raw.loginPertama === "string" && raw.loginPertama ? raw.loginPertama : typeof prev.createdAt === "string" && prev.createdAt ? prev.createdAt : typeof raw.createdAt === "string" && raw.createdAt ? raw.createdAt : nowIso,
    loginCount: resolvedLoginCount,
    createdAt: typeof raw.createdAt === "string" && raw.createdAt ? raw.createdAt : prev.createdAt || nowIso,
    updatedAt: nowIso,
    loginTerakhir: raw.loginTerakhir === null ? prev.loginTerakhir ?? null : typeof raw.loginTerakhir === "string" && raw.loginTerakhir ? raw.loginTerakhir : prev.loginTerakhir ?? null
  };
  delete merged.sandi;
  return merged;
};
var sanitizeRealtimeDevice = (raw, observedIp) => {
  const deviceId = clampField(raw.deviceId, 64);
  if (!deviceId || !/^[a-zA-Z0-9_-]+$/.test(deviceId)) return null;
  const prev = realtimeDevices.get(deviceId) || {};
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const validTypes = /* @__PURE__ */ new Set(["Mobile", "Tablet", "Desktop / Laptop"]);
  const validStates = /* @__PURE__ */ new Set(["guest", "registering", "active", "demo"]);
  const deviceType = validTypes.has(raw.deviceType) ? raw.deviceType : prev.deviceType || "Desktop / Laptop";
  const sessionState = validStates.has(raw.sessionState) ? raw.sessionState : prev.sessionState || "guest";
  const resolvedIp = observedIp && observedIp !== "Terdeteksi Otomatis" ? observedIp : clampField(raw.ipAddress ?? prev.ipAddress ?? "Terdeteksi", 64);
  return {
    ...prev,
    deviceId,
    deviceType,
    deviceModel: clampField(raw.deviceModel ?? prev.deviceModel ?? deviceType, 100),
    osName: clampField(raw.osName ?? prev.osName ?? "Tidak Diketahui", 80),
    browserName: clampField(raw.browserName ?? prev.browserName ?? "Browser Web", 80),
    screenResolution: clampField(raw.screenResolution ?? prev.screenResolution ?? "-", 40),
    viewportSize: clampField(raw.viewportSize ?? prev.viewportSize ?? "-", 40),
    language: clampField(raw.language ?? prev.language ?? "id-ID", 32),
    timezone: clampField(raw.timezone ?? prev.timezone ?? "Asia/Jakarta", 80),
    ipAddress: resolvedIp,
    userAgent: clampField(raw.userAgent ?? prev.userAgent ?? "", 320),
    sessionState,
    userUid: raw.userUid === null ? null : clampField(raw.userUid ?? prev.userUid ?? "", 128) || null,
    userEmail: raw.userEmail === null ? null : normalizeEmail(raw.userEmail ?? prev.userEmail ?? "") || null,
    userName: raw.userName === null ? null : clampField(raw.userName ?? prev.userName ?? "", 160) || null,
    namaSPPG: raw.namaSPPG === null ? null : clampField(raw.namaSPPG ?? prev.namaSPPG ?? "", 160) || null,
    peran: raw.peran === null ? null : clampField(raw.peran ?? prev.peran ?? "", 32) || null,
    statusPersetujuan: raw.statusPersetujuan === null ? null : clampField(raw.statusPersetujuan ?? prev.statusPersetujuan ?? "", 32) || null,
    isOnline: typeof raw.isOnline === "boolean" ? raw.isOnline : true,
    firstSeenAt: clampField(raw.firstSeenAt ?? prev.firstSeenAt ?? nowIso, 64) || nowIso,
    lastSeenAt: nowIso
  };
};
async function createApp(options) {
  loadRealtimeCacheFromDisk();
  loadUserBackupsFromDisk();
  loadAuditLogsFromDisk();
  loadBackupDbConfigFromDisk();
  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "6mb" }));
  app.use(express.text({ type: "text/plain", limit: "2mb" }));
  app.use(cookieParser());
  const GITHUB_AUTHORIZE_URL = "https://github.com/login/oauth/authorize";
  const GITHUB_TOKEN_URL = "https://github.com/login/oauth/access_token";
  const GITHUB_OAUTH_SCOPE = "repo";
  const BASE_OAUTH_COOKIE_OPTIONS = {
    httpOnly: true,
    secure: true,
    sameSite: "none",
    path: "/"
  };
  const STATE_OAUTH_COOKIE_OPTIONS = {
    httpOnly: true,
    secure: true,
    sameSite: "none",
    path: "/auth/callback"
  };
  app.get("/api/github/auth/url", (_req, res) => {
    const clientId = String(process.env["GITHUB_CLIENT_ID"] || "").trim();
    const clientSecret = String(process.env["GITHUB_CLIENT_SECRET"] || "").trim();
    if (!clientId || !clientSecret) {
      res.status(400).json({
        ok: false,
        error: "GITHUB_CLIENT_ID dan GITHUB_CLIENT_SECRET belum disetel di Settings \u2192 Secrets."
      });
      return;
    }
    const { state, nonce } = createOAuthState();
    res.cookie(STATE_COOKIE_NAME, nonce, {
      ...STATE_OAUTH_COOKIE_OPTIONS,
      maxAge: 10 * 60 * 1e3
    });
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: getRedirectUri("/auth/callback"),
      response_type: "code",
      scope: GITHUB_OAUTH_SCOPE,
      state
    });
    res.json({ ok: true, url: `${GITHUB_AUTHORIZE_URL}?${params.toString()}` });
  });
  app.get(["/auth/callback", "/auth/callback/"], async (req, res) => {
    const error = typeof req.query["error"] === "string" ? req.query["error"] : void 0;
    const code = typeof req.query["code"] === "string" ? req.query["code"] : void 0;
    const state = typeof req.query["state"] === "string" ? req.query["state"] : void 0;
    const stateNonce = req.cookies?.[STATE_COOKIE_NAME];
    res.clearCookie(STATE_COOKIE_NAME, STATE_OAUTH_COOKIE_OPTIONS);
    if (error || !code || !consumeOAuthState(state, stateNonce)) {
      res.status(400).type("html").send(
        renderOAuthCallbackHtml(
          false,
          error || "Validasi keamanan state OAuth tidak cocok atau kedaluwarsa."
        )
      );
      return;
    }
    try {
      const tokenResp = await fetch(GITHUB_TOKEN_URL, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/x-www-form-urlencoded"
        },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          client_id: String(process.env["GITHUB_CLIENT_ID"] || "").trim(),
          client_secret: String(process.env["GITHUB_CLIENT_SECRET"] || "").trim(),
          code,
          redirect_uri: getRedirectUri("/auth/callback")
        })
      });
      const tokenData = await tokenResp.json().catch(() => ({}));
      if (!tokenResp.ok || !tokenData.access_token) {
        throw new Error(
          tokenData.error_description || tokenData.error || "Token exchange GitHub gagal."
        );
      }
      let login = "";
      try {
        const userResp = await fetch("https://api.github.com/user", {
          headers: {
            Authorization: `Bearer ${tokenData.access_token}`,
            Accept: "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
            "User-Agent": "SISPERMBG-GiziSync-Backup"
          }
        });
        if (userResp.ok) {
          const userJson = await userResp.json().catch(() => null);
          if (typeof userJson?.login === "string") login = userJson.login.trim();
        }
      } catch {
      }
      const sessionId = crypto3.randomBytes(32).toString("hex");
      saveGithubSession(sessionId, tokenData.access_token, login);
      res.cookie(SESSION_COOKIE_NAME, sessionId, {
        ...BASE_OAUTH_COOKIE_OPTIONS,
        maxAge: 7 * 24 * 60 * 60 * 1e3
      });
      res.type("html").send(renderOAuthCallbackHtml(true));
    } catch {
      res.status(500).type("html").send(renderOAuthCallbackHtml(false, "Gagal menukar kode OAuth dengan GitHub."));
    }
  });
  app.get("/api/github/auth/status", (req, res) => {
    const resolved = resolveGithubTokenForRequest(req);
    const sid = req.cookies?.[SESSION_COOKIE_NAME];
    const oauthSession = getGithubSession(sid);
    res.setHeader("Cache-Control", "no-store");
    res.json({
      ok: true,
      oauthConfigured: isGithubOAuthConfigured(),
      envTokenConfigured: Boolean(resolveGithubTokenFromEnv()),
      connected: Boolean(resolved.token),
      source: resolved.source,
      login: oauthSession?.login || null
    });
  });
  app.post("/api/github/auth/logout", (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin)) {
      res.status(403).json({ ok: false, error: "Origin permintaan tidak diizinkan." });
      return;
    }
    const sid = req.cookies?.[SESSION_COOKIE_NAME];
    deleteGithubSession(sid);
    res.clearCookie(SESSION_COOKIE_NAME, BASE_OAUTH_COOKIE_OPTIONS);
    res.json({ ok: true });
  });
  setInterval(() => {
    const now = Date.now();
    for (const [key, rec] of otpChallenges.entries()) {
      if (now > rec.expiresAt + 6e4) {
        otpChallenges.delete(key);
      }
    }
    if (usedNonces.size > 5e3) {
      usedNonces.clear();
    }
  }, 5 * 60 * 1e3).unref();
  app.get("/api/device/info", (req, res) => {
    res.json({
      ipAddress: extractClientIp(req),
      userAgent: typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"].slice(0, 280) : "",
      serverTime: (/* @__PURE__ */ new Date()).toISOString()
    });
  });
  app.get("/api/realtime/stream", async (req, res) => {
    const queryToken = typeof req.query.token === "string" ? req.query.token : "";
    const verified = await verifyFirebaseBearerToken(req) || (queryToken ? await verifyFirebaseIdTokenString(queryToken) : null);
    if (!verified) {
      res.status(401).json({ ok: false, error: "Sesi Firebase diperlukan untuk stream real-time." });
      return;
    }
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    if (typeof res.flushHeaders === "function") {
      res.flushHeaders();
    }
    const clientEntry = {
      res,
      uid: verified.uid,
      email: verified.email,
      isAdmin: verified.isAdmin
    };
    sseClients.add(clientEntry);
    const visibleUsers = verified.isAdmin ? collectAllKnownHubUsers() : Array.from(realtimeUsers.values()).filter(
      (u) => u?.uid === verified.uid || verified.email && normalizeEmail(u?.email) === verified.email
    ).map((u) => stripRealtimeUserSecrets(u));
    const initialSnapshot = {
      users: visibleUsers,
      devices: verified.isAdmin ? Array.from(realtimeDevices.values()) : [],
      accessRequests: verified.isAdmin ? recentAccessRequests : [],
      auditLogs: verified.isAdmin ? auditLogs.slice(0, 300) : [],
      accessResetAt: activeAccessResetFloorIso,
      serverTime: (/* @__PURE__ */ new Date()).toISOString()
    };
    res.write(`event: snapshot
data: ${JSON.stringify(initialSnapshot)}

`);
    const keepAlive = setInterval(() => {
      try {
        res.write(`: keepalive ${Date.now()}

`);
      } catch {
        clearInterval(keepAlive);
        sseClients.delete(clientEntry);
      }
    }, 2e4);
    req.on("close", () => {
      clearInterval(keepAlive);
      sseClients.delete(clientEntry);
    });
  });
  app.get("/api/realtime/snapshot", async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req);
    if (!verified) {
      res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
      return;
    }
    if (!verified.isAdmin) {
      res.status(403).json({ ok: false, error: "Hanya Admin utama yang dapat mengakses daftar seluruh pengguna." });
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    res.json({
      ok: true,
      users: collectAllKnownHubUsers(),
      devices: Array.from(realtimeDevices.values()),
      accessRequests: recentAccessRequests,
      auditLogs: auditLogs.slice(0, 300),
      accessResetAt: activeAccessResetFloorIso,
      connectedListeners: sseClients.size,
      serverTime: (/* @__PURE__ */ new Date()).toISOString()
    });
  });
  app.get("/api/realtime/user", async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req);
    if (!verified) {
      res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    const reqEmail = normalizeEmail(req.query.email);
    const reqUid = clampField(req.query.uid, 128);
    if (!verified.isAdmin && (reqUid && reqUid !== verified.uid || reqEmail && verified.email && reqEmail !== verified.email)) {
      res.status(403).json({ ok: false, error: "Akses profil pengguna lain ditolak." });
      return;
    }
    const email = verified.isAdmin ? reqEmail || verified.email : verified.email;
    const uid = verified.isAdmin ? reqUid || verified.uid : verified.uid;
    let found = null;
    if (uid && realtimeUsers.has(uid)) {
      found = realtimeUsers.get(uid) || null;
    }
    if (!found && email) {
      for (const u of realtimeUsers.values()) {
        if (normalizeEmail(u.email) === email) {
          found = u;
          break;
        }
      }
    }
    res.json({
      ok: true,
      user: stripRealtimeUserSecrets(found),
      accessResetAt: activeAccessResetFloorIso
    });
  });
  app.post("/api/realtime/sync-user", async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req);
    if (!verified) {
      res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
      return;
    }
    const body = parseJsonBodySafe(req.body);
    const requestedUid = clampField(body.uid || body.id, 128);
    const requestedEmail = normalizeEmail(body.email);
    if (!verified.isAdmin) {
      if (requestedUid && requestedUid !== verified.uid || requestedEmail && verified.email && requestedEmail !== verified.email) {
        res.status(403).json({ ok: false, error: "Tidak diizinkan menyinkronkan profil pengguna lain." });
        return;
      }
    }
    const effectiveBody = verified.isAdmin ? body : {
      ...body,
      uid: verified.uid,
      id: verified.uid,
      email: verified.email || requestedEmail
    };
    const lookupEmail = normalizeEmail(effectiveBody.email || requestedEmail);
    const lookupUid = clampField(effectiveBody.uid || effectiveBody.id || "", 128);
    let prevBeforeSync = lookupUid ? realtimeUsers.get(lookupUid) || null : null;
    if (!prevBeforeSync && lookupEmail) {
      for (const existingVal of realtimeUsers.values()) {
        if (normalizeEmail(existingVal.email) === lookupEmail) {
          prevBeforeSync = existingVal;
          break;
        }
      }
    }
    let authoritativeFsDoc = null;
    if (!verified.isAdmin) {
      const existingHub = realtimeUsers.get(verified.uid);
      if (!existingHub || effectiveBody.statusPersetujuan && effectiveBody.statusPersetujuan !== existingHub.statusPersetujuan || effectiveBody.peran === "ADMIN") {
        authoritativeFsDoc = await fetchAuthoritativeUserDocFromFirestore(verified.uid, verified.idToken);
      }
    }
    const sanitized = sanitizeRealtimeUser(
      effectiveBody,
      verified.isAdmin,
      verified.isMainAdmin,
      authoritativeFsDoc
    );
    if (!sanitized) {
      res.status(400).json({ ok: false, error: "Data pengguna tidak valid." });
      return;
    }
    invalidateAdminVerificationCacheForUid(sanitized.uid);
    const targetEmail = normalizeEmail(sanitized.email);
    const isRealFirebaseUid = !sanitized.uid.startsWith("custom_user_") && !sanitized.uid.startsWith("sheet_user_");
    for (const [existingKey, existingVal] of realtimeUsers.entries()) {
      if (existingKey !== sanitized.uid && normalizeEmail(existingVal.email) === targetEmail) {
        if (isRealFirebaseUid || existingKey.startsWith("custom_user_") || existingKey.startsWith("sheet_user_")) {
          realtimeUsers.delete(existingKey);
        }
      }
    }
    realtimeUsers.set(sanitized.uid, sanitized);
    if (targetEmail) {
      deletedAccountTombstones.delete(targetEmail);
    }
    const updatedLinkedDevices = [];
    for (const [devId, dev] of realtimeDevices.entries()) {
      const devEm = normalizeEmail(dev?.userEmail);
      if (targetEmail && devEm === targetEmail || sanitized.uid && dev?.userUid === sanitized.uid) {
        const nextDev = {
          ...dev,
          userEmail: targetEmail || dev.userEmail,
          userUid: sanitized.uid || dev.userUid,
          peran: sanitized.peran,
          statusPersetujuan: sanitized.statusPersetujuan
        };
        realtimeDevices.set(devId, nextDev);
        updatedLinkedDevices.push(nextDev);
      }
    }
    schedulePersistRealtimeCache();
    broadcastRealtimeEvent("user_upsert", sanitized);
    updatedLinkedDevices.forEach((dev) => {
      broadcastRealtimeEvent("device_upsert", dev);
    });
    resolveAccessRequestNotification(sanitized.uid, sanitized.email);
    const actor = resolveVerifiedActorInfo(verified);
    if (!prevBeforeSync) {
      recordServerAuditLog({
        category: "pendaftaran",
        actionLabel: "Pendaftaran Tenant Baru",
        actorUid: verified.isAdmin ? actor.actorUid : sanitized.uid,
        actorName: verified.isAdmin ? actor.actorName : sanitized.namaLengkap || sanitized.email,
        actorEmail: verified.isAdmin ? actor.actorEmail : sanitized.email,
        actorRole: verified.isAdmin ? actor.actorRole : "SYSTEM",
        targetUid: sanitized.uid,
        targetEmail: sanitized.email,
        targetName: sanitized.namaLengkap || sanitized.email,
        targetSppg: sanitized.namaSPPG || "-",
        summary: `Tenant baru terdaftar (${sanitized.sumber || "Login Google"}) dengan status awal "${sanitized.statusPersetujuan}".`,
        changes: [
          { field: "Status Akses", before: "Belum Terdaftar", after: String(sanitized.statusPersetujuan || "aktif") },
          { field: "Peran", before: "\u2014", after: String(sanitized.peran || "USER") }
        ]
      });
    } else if (verified.isAdmin) {
      const prevSt = String(prevBeforeSync.statusPersetujuan || "menunggu").toLowerCase();
      const nextSt = String(sanitized.statusPersetujuan || "menunggu").toLowerCase();
      const prevPeran = String(prevBeforeSync.peran || "USER");
      const nextPeran = String(sanitized.peran || "USER");
      const prevMulai = String(prevBeforeSync.mulaiPada || "");
      const nextMulai = String(sanitized.mulaiPada || "");
      const prevBerakhir = String(prevBeforeSync.berakhirPada || "");
      const nextBerakhir = String(sanitized.berakhirPada || "");
      const prevKuota = Number(prevBeforeSync.kuotaPerangkat || 0);
      const nextKuota = Number(sanitized.kuotaPerangkat || 0);
      const prevKontrol = String(prevBeforeSync.kontrolAkses || "standar");
      const nextKontrol = String(sanitized.kontrolAkses || "standar");
      const prevKet = String(prevBeforeSync.keterangan || "");
      const nextKet = String(sanitized.keterangan || "");
      const diffs = [];
      if (prevSt !== nextSt) {
        diffs.push({ field: "Status Akses", before: prevSt, after: nextSt });
      }
      if (prevPeran !== nextPeran) {
        diffs.push({ field: "Peran", before: prevPeran, after: nextPeran });
      }
      if (prevMulai !== nextMulai) {
        diffs.push({ field: "Tanggal Mulai", before: prevMulai || "Segera", after: nextMulai || "Segera" });
      }
      if (prevBerakhir !== nextBerakhir) {
        diffs.push({
          field: "Masa Aktif Berakhir",
          before: prevBerakhir || "Tanpa Batas",
          after: nextBerakhir || "Tanpa Batas"
        });
      }
      if (prevKuota !== nextKuota) {
        diffs.push({
          field: "Kuota Perangkat",
          before: prevKuota > 0 ? `${prevKuota} perangkat` : "Tanpa Batas",
          after: nextKuota > 0 ? `${nextKuota} perangkat` : "Tanpa Batas"
        });
      }
      if (prevKontrol !== nextKontrol) {
        diffs.push({ field: "Kontrol Akses", before: prevKontrol, after: nextKontrol });
      }
      if (prevKet !== nextKet) {
        diffs.push({ field: "Keterangan", before: prevKet || "\u2014", after: nextKet || "\u2014" });
      }
      if (diffs.length > 0) {
        const todayIso = getTodayIsoLocal();
        const suspMode = String(sanitized.suspensionMode || "").toLowerCase();
        const lowerKet = nextKet.toLowerCase();
        let category = "kuota_kontrol";
        let actionLabel = "Perubahan Kuota & Kontrol";
        let summary = `Admin memperbarui kontrol/pengaturan akses untuk ${sanitized.email}.`;
        if (prevSt !== "diblokir" && nextSt === "diblokir") {
          const isTempSuspension = suspMode === "penangguhan" || lowerKet.includes("sementara") || lowerKet.includes("tangguh");
          if (isTempSuspension) {
            category = "penangguhan";
            actionLabel = "Penangguhan Akses Sementara";
            summary = `Akses dashboard ${sanitized.email} ditangguhkan sementara oleh Admin.`;
          } else {
            category = "pemblokiran";
            actionLabel = "Pemblokiran Akun Pengguna";
            summary = `Akun ${sanitized.email} diblokir oleh Admin (${nextKet || "Pelanggaran / Nonaktif"}).`;
          }
        } else if (prevSt !== "menunggu" && nextSt === "menunggu") {
          category = "penangguhan";
          actionLabel = "Penangguhan ke Daftar Tunggu";
          summary = `Akses ${sanitized.email} ditangguhkan dan dikembalikan ke Daftar Tunggu ACC.`;
        } else if (prevSt !== "aktif" && nextSt === "aktif") {
          category = "acc";
          actionLabel = prevSt === "diblokir" ? "Pengaktifan Kembali / ACC Akses" : "ACC Persetujuan Akses";
          summary = prevSt === "diblokir" ? `Akses ${sanitized.email} diaktifkan kembali (ACC) oleh Admin.` : `Pengajuan akses ${sanitized.email} disetujui (ACC) oleh Admin.`;
        } else if (prevPeran !== nextPeran || prevKuota !== nextKuota || prevKontrol !== nextKontrol) {
          category = "kuota_kontrol";
          actionLabel = prevPeran !== nextPeran ? nextPeran === "ADMIN" ? "Promosi Hak Admin & Kontrol" : "Pencabutan Hak Admin" : "Perubahan Kuota & Kontrol Akses";
          summary = prevPeran !== nextPeran ? `Peran ${sanitized.email} diubah dari ${prevPeran} menjadi ${nextPeran}.` : `Kuota/kontrol akses ${sanitized.email} diperbarui oleh Admin.`;
        } else if (prevBerakhir !== nextBerakhir || prevMulai !== nextMulai) {
          if (prevSt === "aktif" && prevBerakhir && todayIso > prevBerakhir && (!nextBerakhir || nextBerakhir >= todayIso)) {
            category = "acc";
            actionLabel = "ACC Perpanjangan Akses Kedaluwarsa";
            summary = `Akses kedaluwarsa ${sanitized.email} diaktifkan kembali hingga ${nextBerakhir || "Tanpa Batas"}.`;
          } else {
            category = "perpanjangan";
            actionLabel = "Perubahan / Perpanjangan Masa Aktif";
            summary = `Masa aktif ${sanitized.email} diperbarui menjadi ${nextBerakhir || "Tanpa Batas"}.`;
          }
        } else {
          category = "kuota_kontrol";
          actionLabel = "Pembaruan Catatan Kontrol";
          summary = `Catatan kontrol akses ${sanitized.email} diperbarui.`;
        }
        recordServerAuditLog({
          category,
          actionLabel,
          ...actor,
          targetUid: sanitized.uid,
          targetEmail: sanitized.email,
          targetName: sanitized.namaLengkap || sanitized.email,
          targetSppg: sanitized.namaSPPG || "-",
          summary,
          changes: diffs
        });
      }
    }
    scheduleAutoWebhookPush();
    res.json({ ok: true, user: stripRealtimeUserSecrets(sanitized), serverTime: (/* @__PURE__ */ new Date()).toISOString() });
  });
  app.post("/api/realtime/delete-user", async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req);
    if (!verified) {
      res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
      return;
    }
    if (!verified.isAdmin) {
      res.status(403).json({ ok: false, error: "Hanya Admin yang dapat menghapus pengguna." });
      return;
    }
    const body = parseJsonBodySafe(req.body);
    const uid = clampField(body.uid, 128);
    const email = normalizeEmail(body.email);
    if (email && isProtectedMainAdminEmail(email)) {
      res.status(403).json({ ok: false, error: "Akun Administrator Utama tidak dapat dihapus." });
      return;
    }
    let snapshotTarget = uid ? realtimeUsers.get(uid) || null : null;
    const removedUids = [];
    for (const [k, u] of realtimeUsers.entries()) {
      if (isProtectedMainAdminEmail(u?.email)) continue;
      if (uid && (k === uid || u.uid === uid) || email && normalizeEmail(u.email) === email) {
        if (!snapshotTarget) snapshotTarget = u;
        realtimeUsers.delete(k);
        removedUids.push(k);
        invalidateAdminVerificationCacheForUid(u.uid || k);
      }
    }
    if (uid) invalidateAdminVerificationCacheForUid(uid);
    const tombstoneEmail = email || normalizeEmail(snapshotTarget?.email);
    if (tombstoneEmail) {
      cachedSheetUsers.delete(tombstoneEmail);
      deletedAccountTombstones.set(tombstoneEmail, Date.now());
    }
    const removedDeviceIds = [];
    for (const [devId, dev] of realtimeDevices.entries()) {
      const devEm = normalizeEmail(dev?.userEmail);
      if (tombstoneEmail && devEm === tombstoneEmail || uid && dev?.userUid === uid) {
        realtimeDevices.delete(devId);
        removedDeviceIds.push(devId);
      }
    }
    const actor = resolveVerifiedActorInfo(verified);
    recordServerAuditLog({
      category: "penghapusan",
      actionLabel: "Penghapusan Akun Pengguna",
      ...actor,
      targetUid: uid || snapshotTarget?.uid || "",
      targetEmail: email || snapshotTarget?.email || "-",
      targetName: snapshotTarget?.namaLengkap || email || uid || "-",
      targetSppg: snapshotTarget?.namaSPPG || "-",
      summary: `Catatan akun ${email || snapshotTarget?.email || uid} dihapus permanen oleh Admin.`,
      changes: [
        {
          field: "Status Akun",
          before: String(snapshotTarget?.statusPersetujuan || "terdaftar"),
          after: "Dihapus Permanen"
        }
      ]
    });
    resolveAccessRequestNotification(uid, email);
    schedulePersistRealtimeCache();
    broadcastRealtimeEvent("user_delete", { uid, email, removedUids });
    removedDeviceIds.forEach((deviceId) => {
      broadcastRealtimeEvent("device_delete", { deviceId, email: tombstoneEmail });
    });
    scheduleAutoWebhookPush();
    res.json({ ok: true, removedUids, removedDeviceIds });
  });
  app.post("/api/realtime/revoke-all-users", async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req);
    if (!verified) {
      res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
      return;
    }
    if (!verified.isMainAdmin) {
      res.status(403).json({
        ok: false,
        error: "Hanya Administrator Utama yang dapat memutus akses semua pengguna secara massal."
      });
      return;
    }
    const body = parseJsonBodySafe(req.body);
    const requestedResetAt = clampField(body.accessResetAt, 64);
    const nowMs = Math.max(Date.now(), GLOBAL_ACCESS_RESET_FLOOR_MS + 1e3);
    const effectiveResetIso = requestedResetAt && parseEpochMs(requestedResetAt) >= GLOBAL_ACCESS_RESET_FLOOR_MS ? requestedResetAt : new Date(nowMs).toISOString();
    const updatedUsers = applyResetFloorToRealtimeHub(effectiveResetIso, !body.autoMigration);
    recentAccessRequests.length = 0;
    if (updatedUsers.length > 0 || !body.autoMigration) {
      const actor = resolveVerifiedActorInfo(verified);
      const sampleEmails = updatedUsers.slice(0, 5).map((u) => normalizeEmail(u.email)).filter(Boolean).join(", ");
      recordServerAuditLog({
        category: "aksi_massal",
        actionLabel: body.autoMigration ? "Penyesuaian Akses Massal Sistem" : "Putuskan Semua Akses Pengguna (Massal)",
        ...actor,
        targetUid: "mass_action",
        targetEmail: `${updatedUsers.length} akun pengguna`,
        targetName: "Aksi Massal Seluruh Tenant",
        targetSppg: sampleEmails || "Semua SPPG Non-Admin Utama",
        summary: `${updatedUsers.length} akun diputus aksesnya secara massal dan dikembalikan ke Daftar Tunggu.`,
        changes: [
          {
            field: "Cakupan Akun",
            before: `${updatedUsers.length} akun aktif/admin`,
            after: "Menunggu ACC Ulang"
          },
          {
            field: "Epoch Reset",
            before: "Sebelumnya",
            after: effectiveResetIso
          }
        ]
      });
    }
    schedulePersistRealtimeCache();
    broadcastRealtimeEvent("access_reset", { accessResetAt: activeAccessResetFloorIso });
    updatedUsers.forEach((u) => {
      broadcastRealtimeEvent("user_upsert", u);
    });
    for (const dev of realtimeDevices.values()) {
      broadcastRealtimeEvent("device_upsert", dev);
    }
    scheduleAutoWebhookPush();
    res.json({
      ok: true,
      revokedCount: updatedUsers.length,
      accessResetAt: activeAccessResetFloorIso,
      serverTime: (/* @__PURE__ */ new Date()).toISOString()
    });
  });
  app.post("/api/realtime/sync-device", (req, res) => {
    const body = parseJsonBodySafe(req.body);
    const observedIp = extractClientIp(req);
    const sanitized = sanitizeRealtimeDevice(body, observedIp);
    if (!sanitized) {
      res.status(400).json({ ok: false, error: "Data perangkat tidak valid." });
      return;
    }
    const devEmail = normalizeEmail(sanitized.userEmail);
    const devUid = clampField(sanitized.userUid, 128);
    let authUser = devUid ? realtimeUsers.get(devUid) || null : null;
    if (!authUser && devEmail) {
      for (const candidate of realtimeUsers.values()) {
        if (normalizeEmail(candidate?.email) === devEmail) {
          authUser = candidate;
          break;
        }
      }
    }
    if (devEmail && !authUser) {
      const tombstoneMs = deletedAccountTombstones.get(devEmail);
      if (tombstoneMs && Date.now() - tombstoneMs < 24 * 60 * 60 * 1e3) {
        realtimeDevices.delete(sanitized.deviceId);
        schedulePersistRealtimeCache();
        broadcastRealtimeEvent("device_delete", { deviceId: sanitized.deviceId, email: devEmail });
        res.json({
          ok: true,
          deletedByAdmin: true,
          device: null,
          authoritativeUser: null,
          serverTime: (/* @__PURE__ */ new Date()).toISOString()
        });
        return;
      }
    }
    if (authUser) {
      sanitized.statusPersetujuan = isProtectedMainAdminEmail(devEmail) ? "aktif" : authUser.statusPersetujuan || sanitized.statusPersetujuan || "aktif";
      sanitized.peran = isProtectedMainAdminEmail(devEmail) ? "ADMIN" : authUser.peran || sanitized.peran || "USER";
      if (!sanitized.namaSPPG && authUser.namaSPPG) {
        sanitized.namaSPPG = clampField(authUser.namaSPPG, 160);
      }
    }
    realtimeDevices.set(sanitized.deviceId, sanitized);
    schedulePersistRealtimeCache();
    broadcastRealtimeEvent("device_upsert", sanitized);
    res.json({
      ok: true,
      device: sanitized,
      authoritativeUser: stripRealtimeUserSecrets(authUser),
      serverTime: (/* @__PURE__ */ new Date()).toISOString()
    });
  });
  app.post("/api/realtime/delete-device", async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req);
    if (!verified) {
      res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
      return;
    }
    if (!verified.isAdmin) {
      res.status(403).json({ ok: false, error: "Hanya Admin utama yang dapat menghapus perangkat." });
      return;
    }
    const body = parseJsonBodySafe(req.body);
    const deviceId = clampField(body.deviceId, 64);
    if (deviceId) {
      realtimeDevices.delete(deviceId);
      schedulePersistRealtimeCache();
      broadcastRealtimeEvent("device_delete", { deviceId });
    }
    res.json({ ok: true, deviceId });
  });
  app.get("/api/realtime/sheet-config", async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req);
    if (!verified) {
      res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    const safeCfg = verified.isAdmin ? sheetSyncConfig : sheetSyncConfig ? {
      spreadsheetId: sheetSyncConfig.spreadsheetId,
      gid: sheetSyncConfig.gid,
      sheetTitle: sheetSyncConfig.sheetTitle,
      spreadsheetTitle: sheetSyncConfig.spreadsheetTitle,
      updatedAt: sheetSyncConfig.updatedAt
    } : null;
    res.json({
      ok: true,
      config: safeCfg,
      cachedSheetUsersCount: verified.isAdmin ? cachedSheetUsers.size : 0,
      serverTime: (/* @__PURE__ */ new Date()).toISOString()
    });
  });
  app.post("/api/realtime/sheet-config", async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req);
    if (!verified) {
      res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
      return;
    }
    if (!verified.isAdmin) {
      res.status(403).json({ ok: false, error: "Hanya Admin utama yang dapat mengubah konfigurasi Spreadsheet." });
      return;
    }
    const body = parseJsonBodySafe(req.body);
    const spreadsheetId = clampField(body.spreadsheetId ?? sheetSyncConfig?.spreadsheetId ?? "", 128);
    const webhookUrl = clampField(body.webhookUrl ?? sheetSyncConfig?.webhookUrl ?? "", 512);
    if (spreadsheetId && !/^[a-zA-Z0-9_-]+$/.test(spreadsheetId)) {
      res.status(400).json({ ok: false, error: "ID Google Spreadsheet tidak valid." });
      return;
    }
    if (webhookUrl && !isValidAppsScriptWebhookUrl(webhookUrl)) {
      res.status(400).json({
        ok: false,
        error: "URL Apps Script Webhook harus diawali https://script.google.com/macros/s/..."
      });
      return;
    }
    if (!spreadsheetId && !webhookUrl) {
      res.status(400).json({
        ok: false,
        error: "Masukkan tautan Google Spreadsheet atau URL Apps Script Webhook terlebih dahulu."
      });
      return;
    }
    sheetSyncConfig = {
      sheetUrl: clampField(body.sheetUrl ?? sheetSyncConfig?.sheetUrl ?? "", 512) || (spreadsheetId ? `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit` : ""),
      spreadsheetId,
      gid: clampField(body.gid ?? sheetSyncConfig?.gid ?? "", 40),
      sheetTitle: clampField(body.sheetTitle ?? sheetSyncConfig?.sheetTitle ?? "", 120),
      spreadsheetTitle: clampField(body.spreadsheetTitle ?? sheetSyncConfig?.spreadsheetTitle ?? "", 200),
      webhookUrl,
      autoWebhookEnabled: typeof body.autoWebhookEnabled === "boolean" ? body.autoWebhookEnabled : Boolean(sheetSyncConfig?.autoWebhookEnabled),
      lastWebhookPushAt: clampField(body.lastWebhookPushAt ?? sheetSyncConfig?.lastWebhookPushAt ?? "", 64) || void 0,
      lastWebhookStatus: clampField(body.lastWebhookStatus ?? sheetSyncConfig?.lastWebhookStatus ?? "", 160) || void 0,
      updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
      updatedBy: verified.email || clampField(body.updatedBy ?? sheetSyncConfig?.updatedBy ?? "", 160) || void 0
    };
    lastPublicSheetFetchAt = 0;
    schedulePersistRealtimeCache();
    broadcastRealtimeEvent("sheet_config_update", sheetSyncConfig);
    res.json({ ok: true, config: sheetSyncConfig });
  });
  app.post("/api/sheets/webhook-push", async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req);
    if (!verified) {
      res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
      return;
    }
    if (!verified.isAdmin) {
      res.status(403).json({ ok: false, error: "Hanya Admin utama yang dapat mengirim data ke Webhook." });
      return;
    }
    const body = parseJsonBodySafe(req.body);
    const targetUrl = clampField(body.webhookUrl || sheetSyncConfig?.webhookUrl || "", 512);
    if (!targetUrl) {
      res.status(400).json({
        ok: false,
        error: "URL Apps Script Webhook belum diatur. Tempel URL Web App Google Apps Script terlebih dahulu."
      });
      return;
    }
    const incomingUsers = Array.isArray(body.users) ? body.users : [];
    const combinedByEmail = /* @__PURE__ */ new Map();
    for (const u of realtimeUsers.values()) {
      const em = normalizeEmail(u.email);
      if (em) combinedByEmail.set(em, u);
    }
    for (const u of incomingUsers) {
      const em = normalizeEmail(u?.email);
      if (em) {
        combinedByEmail.set(em, { ...combinedByEmail.get(em) || {}, ...u, email: em });
      }
    }
    const result = await dispatchAppsScriptWebhook(targetUrl, Array.from(combinedByEmail.values()));
    res.status(result.ok ? 200 : 400).json(result);
  });
  app.post("/api/realtime/sheet-users-cache", async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req);
    if (!verified) {
      res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
      return;
    }
    if (!verified.isAdmin) {
      res.status(403).json({ ok: false, error: "Hanya Admin utama yang dapat memperbarui cache pengguna Spreadsheet." });
      return;
    }
    const body = parseJsonBodySafe(req.body);
    const incomingUsers = Array.isArray(body.users) ? body.users : [];
    const normalized = [];
    for (const item of incomingUsers) {
      const email = normalizeEmail(item?.email);
      if (!isValidEmail(email)) continue;
      normalized.push({
        rowNumber: Number(item?.rowNumber) || 0,
        email,
        namaLengkap: clampField(item?.namaLengkap, 160) || email.split("@")[0] || "Pengguna SISPERMBG",
        profesi: clampField(item?.profesi, 120) || "Ahli Gizi / Pengelola SPPG",
        namaSPPG: clampField(item?.namaSPPG, 160),
        noHp: clampField(item?.noHp, 40),
        peran: String(item?.peran || "").toUpperCase() === "ADMIN" ? "ADMIN" : "USER",
        statusPersetujuan: normalizeServerSheetStatus(item?.statusPersetujuan),
        mulaiPada: normalizeDateCell(String(item?.mulaiPada ?? "")),
        berakhirPada: normalizeDateCell(String(item?.berakhirPada ?? "")),
        keterangan: clampField(item?.keterangan, 300),
        loginPertama: clampField(item?.loginPertama, 64),
        loginTerakhir: clampField(item?.loginTerakhir, 64),
        loginCount: Number(item?.loginCount) > 0 ? Math.floor(Number(item.loginCount)) : 1,
        sumber: clampField(item?.sumber, 64) || "Spreadsheet"
      });
    }
    if (normalized.length > 0) {
      const mergeStats = mergeSheetUsersIntoRealtimeHub(normalized);
      if (mergeStats.createdCount > 0 || mergeStats.updatedCount > 0) {
        const actor = resolveVerifiedActorInfo(verified);
        recordServerAuditLog({
          category: "aksi_massal",
          actionLabel: "Impor / Sinkronisasi Massal Spreadsheet",
          ...actor,
          targetUid: "sheet_sync",
          targetEmail: `${normalized.length} baris spreadsheet`,
          targetName: "Database Google Sheets",
          targetSppg: mergeStats.impactedEmails.slice(0, 4).join(", ") || "-",
          summary: `Sinkronisasi massal Spreadsheet memproses ${normalized.length} baris (${mergeStats.createdCount} baru, ${mergeStats.updatedCount} diperbarui).`,
          changes: [
            { field: "Akun Baru", before: "0", after: String(mergeStats.createdCount) },
            { field: "Akun Diperbarui", before: "0", after: String(mergeStats.updatedCount) }
          ]
        });
      }
    }
    res.json({ ok: true, cachedCount: normalized.length, totalCached: cachedSheetUsers.size });
  });
  app.get("/api/sheets/read-public", async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req);
    if (!verified) {
      res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
      return;
    }
    if (!verified.isAdmin) {
      res.status(403).json({ ok: false, error: "Hanya Admin utama yang dapat membaca daftar Spreadsheet publik." });
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    const spreadsheetId = clampField(req.query.spreadsheetId, 128) || sheetSyncConfig?.spreadsheetId || "";
    const gid = clampField(req.query.gid, 40) || sheetSyncConfig?.gid || "";
    const sheetTitle = clampField(req.query.sheetTitle, 120) || sheetSyncConfig?.sheetTitle || "";
    if (!spreadsheetId) {
      res.status(400).json({ ok: false, error: "Link Google Spreadsheet belum dikonfigurasi." });
      return;
    }
    const result = await fetchPublicGoogleSheetUsers({ spreadsheetId, gid, sheetTitle });
    if (result.ok && result.mergeStats && (result.mergeStats.createdCount > 0 || result.mergeStats.updatedCount > 0)) {
      const actor = resolveVerifiedActorInfo(verified);
      recordServerAuditLog({
        category: "aksi_massal",
        actionLabel: "Sinkronisasi Publik Google Spreadsheet",
        ...actor,
        targetUid: "sheet_public_read",
        targetEmail: `${result.users.length} baris`,
        targetName: "Google Sheets Publik",
        targetSppg: result.mergeStats.impactedEmails.slice(0, 4).join(", ") || "-",
        summary: `Pembacaan Spreadsheet publik memperbarui data pengguna (${result.mergeStats.createdCount} baru, ${result.mergeStats.updatedCount} diperbarui).`,
        changes: [
          { field: "Akun Baru", before: "0", after: String(result.mergeStats.createdCount) },
          { field: "Akun Diperbarui", before: "0", after: String(result.mergeStats.updatedCount) }
        ]
      });
    }
    res.json({
      ok: result.ok,
      users: result.users,
      requiresOAuth: result.requiresOAuth,
      error: result.error,
      rowCount: result.users.length,
      serverTime: (/* @__PURE__ */ new Date()).toISOString()
    });
  });
  app.get("/api/sheets/lookup-email", async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req);
    if (!verified) {
      res.status(401).json({ ok: false, found: false, error: "Sesi Firebase tidak terverifikasi." });
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    const requestedEmail = normalizeEmail(req.query.email);
    const email = verified.isAdmin ? requestedEmail || verified.email : verified.email;
    if (!verified.isAdmin && requestedEmail && requestedEmail !== verified.email) {
      res.status(403).json({ ok: false, found: false, error: "Akses ditolak untuk email pengguna lain." });
      return;
    }
    if (!isValidEmail(email)) {
      res.status(400).json({ ok: false, found: false, error: "Email tidak valid." });
      return;
    }
    const sheetUpdatedMs = parseEpochMs(sheetSyncConfig?.updatedAt);
    const sheetAllowedAfterReset = sheetUpdatedMs >= activeAccessResetFloorMs;
    if (sheetSyncConfig?.spreadsheetId && sheetAllowedAfterReset && Date.now() - lastPublicSheetFetchAt > 15e3) {
      await fetchPublicGoogleSheetUsers({
        spreadsheetId: sheetSyncConfig.spreadsheetId,
        gid: sheetSyncConfig.gid,
        sheetTitle: sheetSyncConfig.sheetTitle
      }).catch(() => {
      });
    }
    const rawMatch = sheetAllowedAfterReset ? cachedSheetUsers.get(email) || null : null;
    const match = rawMatch && parseEpochMs(rawMatch.approvedAt) >= activeAccessResetFloorMs ? rawMatch : null;
    res.json({
      ok: true,
      found: Boolean(match),
      sheetUser: match,
      hasLinkedSpreadsheet: Boolean(sheetSyncConfig?.spreadsheetId)
    });
  });
  app.post("/api/auth/send-verification-code", async (req, res) => {
    try {
      const email = normalizeEmail(req.body?.email);
      const namaLengkap = typeof req.body?.namaLengkap === "string" ? req.body.namaLengkap.trim().slice(0, 140) : "";
      const namaSPPG = typeof req.body?.namaSPPG === "string" ? req.body.namaSPPG.trim().slice(0, 140) : "";
      const uid = typeof req.body?.uid === "string" && req.body.uid.trim() ? req.body.uid.trim().slice(0, 128) : `custom_user_${email.replace(/[@.]/g, "_")}`;
      if (!isValidEmail(email)) {
        res.status(400).json({ ok: false, error: "Format alamat email tidak valid." });
        return;
      }
      const existing = otpChallenges.get(email);
      const now = Date.now();
      if (existing && !existing.used && now - existing.lastSentAt < OTP_RESEND_COOLDOWN_MS) {
        const retryAfter = Math.ceil((OTP_RESEND_COOLDOWN_MS - (now - existing.lastSentAt)) / 1e3);
        res.status(429).json({
          ok: false,
          error: `Mohon tunggu ${retryAfter} detik sebelum meminta kirim ulang kode verifikasi.`,
          retryAfterSeconds: retryAfter
        });
        return;
      }
      const code = String(crypto3.randomInt(1e5, 1e6));
      const nonce = crypto3.randomBytes(10).toString("hex");
      const expiresAt = now + OTP_TTL_MS;
      const codeHash = hashOtpCode(email, code, nonce);
      const record = {
        email,
        uid,
        nonce,
        codeHash,
        expiresAt,
        attempts: 0,
        used: false,
        lastSentAt: now
      };
      otpChallenges.set(email, record);
      const verificationToken = signVerificationToken({
        email,
        uid,
        nonce,
        codeHash,
        expiresAt
      });
      const emailResult = await sendVerificationEmail({
        email,
        namaLengkap,
        namaSPPG,
        code
      });
      if (emailResult.delivered) {
        res.json({
          ok: true,
          deliveryMode: "email",
          provider: emailResult.provider,
          recipientEmail: email,
          verificationToken,
          expiresAt,
          expiresInSeconds: Math.floor(OTP_TTL_MS / 1e3),
          message: `Kode verifikasi 6 digit telah dikirim otomatis ke email ${email}. Silakan cek Kotak Masuk atau folder Spam.`
        });
        return;
      }
      res.json({
        ok: true,
        deliveryMode: "preview",
        provider: "preview",
        recipientEmail: email,
        verificationToken,
        expiresAt,
        expiresInSeconds: Math.floor(OTP_TTL_MS / 1e3),
        emailSubject: `[SISPERMBG] Kode Verifikasi Pendaftaran Anda: ${code}`,
        previewCode: code,
        smtpWarning: emailResult.errorDetail || null,
        message: `Kode verifikasi 6 digit untuk ${email} telah dibuat otomatis. Masukkan kode pada pratinjau email di bawah untuk mengaktifkan akun.`
      });
    } catch (err) {
      console.error("[OTP Send Error]:", err);
      res.status(500).json({
        ok: false,
        error: "Terjadi kesalahan saat mengirim kode verifikasi email. Silakan coba lagi."
      });
    }
  });
  app.post("/api/auth/verify-code", (req, res) => {
    try {
      const email = normalizeEmail(req.body?.email);
      const rawCode = typeof req.body?.code === "string" ? req.body.code.replace(/\D/g, "").trim() : "";
      const verificationToken = typeof req.body?.verificationToken === "string" ? req.body.verificationToken.trim() : "";
      if (!isValidEmail(email)) {
        res.status(400).json({ ok: false, error: "Alamat email tidak valid." });
        return;
      }
      if (!/^\d{6}$/.test(rawCode)) {
        res.status(400).json({ ok: false, error: "Kode verifikasi harus terdiri dari 6 digit angka." });
        return;
      }
      const tokenData = verifyAndDecodeToken(verificationToken);
      const memRecord = otpChallenges.get(email);
      const challenge = tokenData && tokenData.email === email ? {
        email: tokenData.email,
        uid: tokenData.uid,
        nonce: tokenData.nonce,
        codeHash: tokenData.codeHash,
        expiresAt: tokenData.expiresAt
      } : memRecord ? {
        email: memRecord.email,
        uid: memRecord.uid,
        nonce: memRecord.nonce,
        codeHash: memRecord.codeHash,
        expiresAt: memRecord.expiresAt
      } : null;
      if (!challenge) {
        res.status(400).json({
          ok: false,
          error: "Sesi kode verifikasi tidak ditemukan atau tidak valid. Silakan kirim ulang kode baru."
        });
        return;
      }
      if (usedNonces.has(challenge.nonce) || memRecord && memRecord.nonce === challenge.nonce && memRecord.used) {
        res.status(400).json({
          ok: false,
          error: "Kode verifikasi ini sudah digunakan. Silakan masuk menggunakan akun Anda."
        });
        return;
      }
      if (Date.now() > challenge.expiresAt) {
        res.status(400).json({
          ok: false,
          error: "Kode verifikasi telah kedaluwarsa (lebih dari 10 menit). Silakan klik Kirim Ulang Kode."
        });
        return;
      }
      if (memRecord && memRecord.nonce === challenge.nonce && memRecord.attempts >= OTP_MAX_ATTEMPTS) {
        res.status(429).json({
          ok: false,
          error: "Batas percobaan kode verifikasi tercapai (5 kali). Silakan minta kode verifikasi baru."
        });
        return;
      }
      const expectedHash = hashOtpCode(email, rawCode, challenge.nonce);
      const expectedBuf = Buffer.from(expectedHash, "hex");
      const actualBuf = Buffer.from(challenge.codeHash, "hex");
      const isMatch = expectedBuf.length === actualBuf.length && crypto3.timingSafeEqual(expectedBuf, actualBuf);
      if (!isMatch) {
        let remaining = OTP_MAX_ATTEMPTS - 1;
        if (memRecord && memRecord.nonce === challenge.nonce) {
          memRecord.attempts += 1;
          remaining = Math.max(0, OTP_MAX_ATTEMPTS - memRecord.attempts);
        }
        res.status(400).json({
          ok: false,
          error: remaining > 0 ? `Kode verifikasi tidak sesuai. Sisa percobaan: ${remaining} kali.` : "Kode verifikasi salah dan batas percobaan habis. Silakan kirim ulang kode baru."
        });
        return;
      }
      usedNonces.add(challenge.nonce);
      if (memRecord && memRecord.nonce === challenge.nonce) {
        memRecord.used = true;
      }
      res.json({
        ok: true,
        verified: true,
        email: challenge.email,
        uid: challenge.uid,
        verifiedAt: (/* @__PURE__ */ new Date()).toISOString()
      });
    } catch (err) {
      console.error("[OTP Verify Error]:", err);
      res.status(500).json({
        ok: false,
        error: "Terjadi kesalahan saat memvalidasi kode verifikasi."
      });
    }
  });
  app.post("/api/backup/user", async (req, res) => {
    try {
      const body = parseJsonBodySafe(req.body);
      const verified = await verifyFirebaseBearerToken(req) || (typeof body.idToken === "string" && body.idToken.trim() ? await verifyFirebaseIdTokenString(body.idToken.trim()) : null);
      if (!verified) {
        res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
        return;
      }
      const requestedUid = clampField(body.uid || verified.uid, 140);
      if (!requestedUid || !/^[a-zA-Z0-9_.:@-]{1,140}$/.test(requestedUid)) {
        res.status(400).json({ ok: false, error: "UID pengguna tidak valid." });
        return;
      }
      if (requestedUid !== verified.uid && !verified.isAdmin) {
        res.status(403).json({ ok: false, error: "Akses ditolak untuk UID pengguna lain." });
        return;
      }
      const existing = userWorkspaceBackups.get(requestedUid);
      const isPartitionedPayload = body.partitionedMode === true && Array.isArray(body.partitions);
      const rawWorkspace = body.workspace;
      const rawPatchEntries = body.patchEntries && typeof body.patchEntries === "object" && !Array.isArray(body.patchEntries) ? body.patchEntries : null;
      if (!isPartitionedPayload && (!rawWorkspace || typeof rawWorkspace !== "object" || Array.isArray(rawWorkspace)) && !rawPatchEntries) {
        res.status(400).json({ ok: false, error: "Payload workspace tidak valid." });
        return;
      }
      const serverSavedAtMs = Date.now();
      const finalEmail = requestedUid === verified.uid && !verified.isAdmin ? verified.email || existing?.email || "" : normalizeEmail(body.email) || existing?.email || (requestedUid === verified.uid ? verified.email : "");
      let cleanedWorkspace;
      let partitionSyncRes;
      if (isPartitionedPayload) {
        const incomingParts = normalizeIncomingPartitions(body.partitions);
        const deletedIds = Array.isArray(body.deletedPartitionIds) ? body.deletedPartitionIds.map((id) => clampField(id, 120)).filter(Boolean) : [];
        const expectedIds = Array.isArray(body.expectedPartitionIds) ? body.expectedPartitionIds.map((id) => clampField(id, 120)).filter(Boolean) : null;
        if (!userPartitionMaps.has(requestedUid) && existing?.workspace) {
          syncUserPartitionIndex(
            requestedUid,
            extractWorkspacePartitions(existing.workspace),
            { replaceAll: true }
          );
        }
        partitionSyncRes = syncUserPartitionIndex(requestedUid, incomingParts, {
          deletedPartitionIds: deletedIds,
          expectedPartitionIds: expectedIds,
          replaceAll: false
        });
        const reassembled = reassembleWorkspaceFromPartitions(
          Array.from(partitionSyncRes.partMap.values())
        );
        cleanedWorkspace = {
          ...existing?.workspace || {},
          ...reassembled,
          schemaVersion: Number(body.schemaVersion || existing?.workspace?.schemaVersion || 3),
          uid: requestedUid,
          email: finalEmail,
          updatedAtMs: serverSavedAtMs
        };
      } else {
        const workspace = rawWorkspace && typeof rawWorkspace === "object" && !Array.isArray(rawWorkspace) ? rawWorkspace : {
          ...existing?.workspace || {},
          ...rawPatchEntries,
          schemaVersion: Number(existing?.workspace?.schemaVersion || body.schemaVersion || 3)
        };
        cleanedWorkspace = {
          ...workspace,
          uid: requestedUid,
          email: finalEmail,
          updatedAtMs: serverSavedAtMs
        };
        if (!workspace.dirtyAtMs) {
          delete cleanedWorkspace.dirtyAtMs;
        }
        const extractedParts = extractWorkspacePartitions(cleanedWorkspace);
        partitionSyncRes = syncUserPartitionIndex(requestedUid, extractedParts, {
          replaceAll: true
        });
      }
      const record = {
        uid: requestedUid,
        email: finalEmail,
        namaLengkap: clampField(body.namaLengkap ?? existing?.namaLengkap ?? "", 160),
        namaSPPG: clampField(body.namaSPPG ?? existing?.namaSPPG ?? "", 160),
        updatedAtMs: serverSavedAtMs,
        updatedAtIso: new Date(serverSavedAtMs).toISOString(),
        workspace: cleanedWorkspace
      };
      userWorkspaceBackups.set(requestedUid, record);
      setImmediate(() => {
        persistUserPartitionsToDisk(
          record,
          partitionSyncRes.partMap,
          partitionSyncRes.hashes,
          partitionSyncRes.changedPartitions,
          partitionSyncRes.deletedPartitions
        );
      });
      schedulePersistUserBackups();
      const isQuotaFailover = Boolean(body.isQuotaFailover);
      const isLocalStorageFull = Boolean(body.isLocalStorageFull);
      const isAnyFailover = isQuotaFailover || isLocalStorageFull;
      const failoverReasonLabel = isLocalStorageFull ? "local_storage_full" : isQuotaFailover ? "api_quota_limit" : backupDbConfig.alwaysMirrorOnWrite ? "mirror" : "";
      if (isAnyFailover) {
        lastBackupFailoverAtIso = record.updatedAtIso;
      }
      void hydrateBackupDbConfigFromFirestore(verified.idToken).catch(() => {
      });
      const sbServerReady = isSupabaseServerConfigured();
      const neonServerReady = isNeonConfigured();
      const mirrorParts = Array.from(partitionSyncRes.partMap.values());
      const changedParts = partitionSyncRes.changedPartitions || [];
      const mirrorDeletes = Array.from(partitionSyncRes.deletedPartitions || []).map((d) => typeof d === "string" ? d : d?.partitionId || "").filter(Boolean);
      const forceFull = Boolean(body.forceFullMirror);
      const neonNeedsFullCatchup = forceFull || !serverUserNeonFullSynced.get(requestedUid);
      const supabaseNeedsFullCatchup = forceFull || !serverUserSupabaseFullSynced.get(requestedUid);
      const neonPartsToSend = neonNeedsFullCatchup ? mirrorParts : changedParts;
      const supabasePartsToSend = supabaseNeedsFullCatchup ? mirrorParts : changedParts;
      const neonShouldWrite = neonServerReady && (neonPartsToSend.length > 0 || mirrorDeletes.length > 0);
      const supabaseShouldWrite = sbServerReady && (supabasePartsToSend.length > 0 || mirrorDeletes.length > 0);
      const neonMirrorTask = neonShouldWrite ? syncPartitionsToNeon(
        requestedUid,
        neonPartsToSend.slice(0, 200).map((p) => ({
          partitionId: p.partitionId,
          panel: p.panel,
          kind: p.kind,
          dateKey: p.dateKey || null,
          data: p.data ?? {},
          writerId: "server_auto_sync"
        })),
        {
          email: finalEmail,
          displayName: record.namaLengkap || "",
          namaSPPG: record.namaSPPG || "",
          role: verified.isAdmin ? "ADMIN" : "USER",
          deletedPartitionIds: mirrorDeletes
        }
      ) : Promise.resolve({
        ok: neonServerReady && !neonNeedsFullCatchup,
        syncedCount: 0,
        projectedRows: 0,
        error: void 0
      });
      const supabaseMirrorTask = supabaseShouldWrite ? pushPartitionsToSupabaseServer(
        requestedUid,
        supabasePartsToSend,
        mirrorDeletes,
        {
          reason: failoverReasonLabel || "server_auto_sync",
          timeoutMs: 12e3
        }
      ) : Promise.resolve({
        ok: sbServerReady && !supabaseNeedsFullCatchup,
        syncedCount: 0,
        error: void 0
      });
      const [neonMirrorRes, supabaseMirrorRes] = await Promise.all([
        neonMirrorTask,
        supabaseMirrorTask
      ]);
      if (neonShouldWrite) {
        serverUserNeonFullSynced.set(requestedUid, Boolean(neonMirrorRes.ok));
      }
      if (supabaseShouldWrite) {
        serverUserSupabaseFullSynced.set(requestedUid, Boolean(supabaseMirrorRes.ok));
      }
      const githubReady = false;
      const shouldSyncGithub = false;
      const externalResult = {
        ok: false,
        provider: backupDbConfig.provider
      };
      if (verified.isAdmin && (body.auditAction === "reset" || body.auditAction === "restore")) {
        const actor = resolveVerifiedActorInfo(verified);
        const isReset = body.auditAction === "reset";
        recordServerAuditLog({
          category: "reset_data",
          actionLabel: isReset ? "Reset Data Workspace Pengguna" : "Pemulihan Cadangan Workspace",
          ...actor,
          targetUid: requestedUid,
          targetEmail: finalEmail || requestedUid,
          targetName: record.namaLengkap || finalEmail || requestedUid,
          targetSppg: record.namaSPPG || "-",
          summary: isReset ? `Admin mereset data lembar kerja milik ${finalEmail || requestedUid}.` : `Admin memulihkan cadangan lembar kerja (${clampField(body.restoreMode || "merge", 24)}) untuk ${finalEmail || requestedUid}.`,
          changes: [
            {
              field: isReset ? "Operasi Reset" : "Mode Pemulihan",
              before: "Data Cloud Sebelumnya",
              after: isReset ? "Direset ke Standar Kosong" : body.restoreMode === "replace" ? "Timpa Cloud (.JSON)" : "Gabung Aman (.JSON)"
            }
          ]
        });
      }
      const activeFailoverTarget = neonServerReady && neonMirrorRes.ok ? "neon" : sbServerReady && supabaseMirrorRes.ok ? "supabase" : "server_vault";
      res.json({
        ok: true,
        uid: requestedUid,
        updatedAtMs: record.updatedAtMs,
        updatedAtIso: record.updatedAtIso,
        provider: backupDbConfig.provider,
        activeFailoverTarget,
        failoverReason: failoverReasonLabel || null,
        githubServerConfigured: githubReady,
        externalConfigured: shouldSyncGithub,
        externalMirrorOk: shouldSyncGithub ? externalResult.ok : false,
        externalMirrorError: externalResult.error || null,
        neonServerConfigured: neonServerReady,
        neonMirrorOk: neonServerReady ? neonMirrorRes.ok : false,
        neonMirrorCount: neonServerReady ? neonMirrorRes.syncedCount : 0,
        neonProjectedRows: neonServerReady ? neonMirrorRes.projectedRows : 0,
        neonMirrorError: neonServerReady ? neonMirrorRes.error || null : null,
        supabaseServerConfigured: sbServerReady,
        supabaseMirrorOk: sbServerReady ? supabaseMirrorRes.ok : false,
        supabaseMirrorCount: sbServerReady ? supabaseMirrorRes.syncedCount : 0,
        supabaseMirrorError: sbServerReady ? supabaseMirrorRes.error || lastSupabaseMirrorError || null : null,
        autoFailoverOnQuota: backupDbConfig.autoFailoverOnQuota,
        alwaysMirrorOnWrite: Boolean(backupDbConfig.alwaysMirrorOnWrite),
        payloadWarnKb: clampPayloadWarnKb(backupDbConfig.payloadWarnKb)
      });
    } catch (err) {
      console.error("[BackupRelay POST Error]:", err);
      res.status(500).json({ ok: false, error: "Gagal menyimpan cadangan pengguna di server." });
    }
  });
  app.get("/api/backup/user", async (req, res) => {
    try {
      const verified = await verifyFirebaseBearerToken(req);
      if (!verified) {
        res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
        return;
      }
      const requestedUid = clampField(req.query.uid || verified.uid, 140) || verified.uid;
      if (requestedUid !== verified.uid && !verified.isAdmin) {
        res.status(403).json({ ok: false, error: "Akses ditolak untuk UID pengguna lain." });
        return;
      }
      res.setHeader("Cache-Control", "no-store");
      let found = userWorkspaceBackups.get(requestedUid) || null;
      if (!found && verified.email && requestedUid === verified.uid) {
        for (const item of userWorkspaceBackups.values()) {
          if (normalizeEmail(item.email) === verified.email) {
            found = item;
            break;
          }
        }
      }
      const targetEmail = requestedUid === verified.uid ? verified.email : found?.email || normalizeEmail(req.query.email);
      void hydrateBackupDbConfigFromFirestore(verified.idToken).catch(() => {
      });
      const neonReady = isNeonConfigured();
      const sbReady = isSupabaseServerConfigured();
      const [neonPull, sbPull] = await Promise.all([
        neonReady ? Promise.race([
          loadWorkspaceFromNeon(requestedUid).catch(() => null),
          new Promise((resolve) => setTimeout(() => resolve(null), 4500))
        ]) : Promise.resolve(null),
        sbReady ? Promise.race([
          pullPartitionsFromSupabaseServer(requestedUid, { timeoutMs: 4500 }).catch(() => null),
          new Promise((resolve) => setTimeout(() => resolve(null), 4500))
        ]) : Promise.resolve(null)
      ]);
      const mergedByPid = /* @__PURE__ */ new Map();
      const neonPidSet = /* @__PURE__ */ new Set();
      const sbPidSet = /* @__PURE__ */ new Set();
      const neonTsMap = /* @__PURE__ */ new Map();
      const sbTsMap = /* @__PURE__ */ new Map();
      const cachedPartMap = userPartitionMaps.get(requestedUid);
      const cachedUpdatedMs = Number(found?.updatedAtMs || 0);
      if (cachedPartMap && cachedPartMap.size > 0) {
        for (const [pid, part] of cachedPartMap.entries()) {
          mergedByPid.set(pid, { part, updatedAtMs: cachedUpdatedMs, source: "cache" });
        }
      }
      const considerMergedPart = (part, tsMs, source) => {
        const cur = mergedByPid.get(part.partitionId);
        if (!cur || tsMs > cur.updatedAtMs) {
          mergedByPid.set(part.partitionId, { part, updatedAtMs: tsMs, source });
        }
      };
      let neonHasData = false;
      if (neonPull?.ok && neonPull.partitions.length > 0) {
        neonHasData = true;
        for (const p of neonPull.partitions) {
          const ts = Date.parse(p.updatedAt || "");
          const safeTs = Number.isFinite(ts) && ts > 0 ? ts : 0;
          const panel = String(p.panel || "");
          if (!VALID_STORAGE_PANELS.has(panel)) continue;
          const kind = p.kind === "panel_date" || p.kind === "panel_item" ? p.kind : "panel_base";
          let parsedData = {};
          try {
            parsedData = typeof p.data === "string" ? JSON.parse(p.data) : p.data;
          } catch {
            continue;
          }
          const rec = {
            partitionId: p.partitionId,
            panel,
            kind,
            ...p.dateKey ? { dateKey: p.dateKey } : {},
            relativePath: sanitizePartitionRelativePath(
              void 0,
              p.partitionId,
              panel,
              kind,
              p.dateKey || void 0
            ),
            data: parsedData
          };
          neonPidSet.add(p.partitionId);
          neonTsMap.set(p.partitionId, safeTs);
          considerMergedPart(rec, safeTs, "neon");
        }
      }
      let sbHasData = false;
      if (sbPull?.ok && sbPull.partitions.length > 0) {
        sbHasData = true;
        for (const p of sbPull.partitions) {
          const safeTs = Number(sbPull.partitionTimestamps?.[p.partitionId] || sbPull.updatedAtMs || 0);
          sbPidSet.add(p.partitionId);
          sbTsMap.set(p.partitionId, safeTs);
          considerMergedPart(p, safeTs, "supabase");
        }
      }
      const mergedFromSources = Array.from(
        new Set(Array.from(mergedByPid.values()).map((e) => e.source))
      );
      if (mergedByPid.size > 0 && (neonHasData || sbHasData)) {
        const mergedParts = Array.from(mergedByPid.values()).map((e) => e.part);
        const maxMergedMs = Array.from(mergedByPid.values()).reduce(
          (acc, e) => e.updatedAtMs > acc ? e.updatedAtMs : acc,
          cachedUpdatedMs
        );
        const reassembled = reassembleWorkspaceFromPartitions(mergedParts);
        const ws = {
          ...reassembled,
          uid: requestedUid,
          email: targetEmail || found?.email || "",
          schemaVersion: Number(reassembled?.schemaVersion || 3),
          updatedAtMs: maxMergedMs || Date.now()
        };
        found = {
          uid: requestedUid,
          email: targetEmail || found?.email || "",
          namaLengkap: found?.namaLengkap || "",
          namaSPPG: found?.namaSPPG || ws.profile?.namaLembaga || "",
          updatedAtMs: maxMergedMs || Date.now(),
          updatedAtIso: new Date(maxMergedMs || Date.now()).toISOString(),
          workspace: ws
        };
        userWorkspaceBackups.set(requestedUid, found);
        syncUserPartitionIndex(requestedUid, mergedParts, { replaceAll: true });
        schedulePersistUserBackups();
        if (neonReady) {
          const neonBehind = Array.from(mergedByPid.entries()).some(
            ([pid, entry]) => !neonPidSet.has(pid) || (neonTsMap.get(pid) || 0) + 1e3 < entry.updatedAtMs
          );
          if (neonBehind) serverUserNeonFullSynced.set(requestedUid, false);
        }
        if (sbReady) {
          const sbBehind = Array.from(mergedByPid.entries()).some(
            ([pid, entry]) => !sbPidSet.has(pid) || (sbTsMap.get(pid) || 0) + 1e3 < entry.updatedAtMs
          );
          if (sbBehind) serverUserSupabaseFullSynced.set(requestedUid, false);
        }
      }
      res.json({
        ok: true,
        backup: found,
        provider: backupDbConfig.provider,
        externalConfigured: false,
        githubServerConfigured: false,
        neonServerConfigured: neonReady,
        supabaseServerConfigured: sbReady,
        mergedFromSources
      });
    } catch (err) {
      console.error("[BackupRelay GET Error]:", err);
      res.status(500).json({ ok: false, error: "Gagal membaca cadangan pengguna." });
    }
  });
  const MEDIA_BACKUP_BASE_DIR = path.resolve("/tmp", "sispermbg_media_backups_v1");
  const MEDIA_DATA_URL_REGEX = /^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
  const MEDIA_MAX_PHOTOS_PER_USER = 160;
  const MEDIA_MAX_SINGLE_PHOTO_CHARS = 24e4;
  const MEDIA_KEY_REGEX = /^[a-zA-Z0-9_.:-]{1,140}$/;
  const mediaBackupCache = /* @__PURE__ */ new Map();
  const resolveMediaBackupFilePath = (uid) => {
    const safeUid = String(uid || "").trim().replace(/[^a-zA-Z0-9_-]/g, "_");
    if (!safeUid || safeUid.length > 140) return null;
    try {
      if (!fs.existsSync(MEDIA_BACKUP_BASE_DIR)) {
        fs.mkdirSync(MEDIA_BACKUP_BASE_DIR, { recursive: true });
      }
      const resolved = path.resolve(MEDIA_BACKUP_BASE_DIR, `${safeUid}.json`);
      if (!resolved.startsWith(MEDIA_BACKUP_BASE_DIR + path.sep)) return null;
      return resolved;
    } catch {
      return null;
    }
  };
  const readUserMediaRecord = (uid) => {
    const cached = mediaBackupCache.get(uid);
    if (cached) return cached;
    const fp = resolveMediaBackupFilePath(uid);
    if (!fp || !fs.existsSync(fp)) return null;
    try {
      const parsed = JSON.parse(fs.readFileSync(fp, "utf8"));
      if (parsed && typeof parsed === "object") {
        const rec = {
          photos: parsed.photos && typeof parsed.photos === "object" ? parsed.photos : {},
          tombstones: parsed.tombstones && typeof parsed.tombstones === "object" ? parsed.tombstones : {},
          photoUpdatedAt: parsed.photoUpdatedAt && typeof parsed.photoUpdatedAt === "object" ? parsed.photoUpdatedAt : {},
          updatedAtMs: Number(parsed.updatedAtMs) || 0
        };
        mediaBackupCache.set(uid, rec);
        return rec;
      }
    } catch {
    }
    return null;
  };
  const mirrorMediaToSupabaseServer = async (targetUid, record) => {
    const cfg = resolveSupabaseServerConfig();
    if (!cfg) return false;
    const entries = Object.entries(record.photos);
    const batches = [];
    let currentBatch = {};
    let currentChars = 2;
    for (const [k, v] of entries) {
      const cost = k.length + v.length + 8;
      if (currentChars + cost > 52e4 && Object.keys(currentBatch).length > 0) {
        if (batches.length < 23) {
          batches.push(currentBatch);
          currentBatch = {};
          currentChars = 2;
        } else {
          break;
        }
      }
      currentBatch[k] = v;
      currentChars += cost;
    }
    if (Object.keys(currentBatch).length > 0) batches.push(currentBatch);
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const rows = batches.map((b, i) => ({
      user_id: targetUid,
      state_key: `ikss_photo_batch_${i}`,
      data: JSON.stringify(b),
      tx_id: `media_${record.updatedAtMs}`,
      writer_id: "server_media_relay",
      updated_at: nowIso
    }));
    rows.push({
      user_id: targetUid,
      state_key: "ikss_photo_manifest",
      data: JSON.stringify({
        version: 2,
        batchCount: batches.length,
        totalPhotos: entries.length,
        updatedAt: nowIso,
        updatedAtMs: record.updatedAtMs
      }),
      tx_id: `media_${record.updatedAtMs}`,
      writer_id: "server_media_relay",
      updated_at: nowIso
    });
    rows.push({
      user_id: targetUid,
      state_key: "ikss_photo_meta",
      data: JSON.stringify({
        tombstones: record.tombstones,
        photoUpdatedAt: record.photoUpdatedAt,
        updatedAtMs: record.updatedAtMs
      }),
      tx_id: `media_${record.updatedAtMs}`,
      writer_id: "server_media_relay",
      updated_at: nowIso
    });
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9e3);
      try {
        const resp = await fetch(`${cfg.url}/rest/v1/user_states?on_conflict=user_id,state_key`, {
          method: "POST",
          headers: buildSupabaseServerHeaders(cfg, {
            "Content-Type": "application/json",
            Prefer: "resolution=merge-duplicates,return=minimal"
          }),
          body: JSON.stringify(rows),
          signal: controller.signal
        });
        return resp.ok;
      } finally {
        clearTimeout(timer);
      }
    } catch {
      return false;
    }
  };
  app.get("/api/backup/media", async (req, res) => {
    try {
      const verified = await verifyFirebaseBearerToken(req);
      if (!verified) {
        res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
        return;
      }
      const requestedUid = clampField(req.query.uid || verified.uid, 140) || verified.uid;
      if (requestedUid !== verified.uid && !verified.isAdmin) {
        res.status(403).json({ ok: false, error: "Akses ditolak untuk UID pengguna lain." });
        return;
      }
      res.setHeader("Cache-Control", "no-store");
      const rec = readUserMediaRecord(requestedUid);
      res.json({
        ok: true,
        media: rec || { photos: {}, tombstones: {}, photoUpdatedAt: {}, updatedAtMs: 0 }
      });
    } catch (err) {
      console.error("[MediaBackup GET Error]:", err);
      res.status(500).json({ ok: false, error: "Gagal membaca cadangan foto." });
    }
  });
  app.post("/api/backup/media", async (req, res) => {
    try {
      const verified = await verifyFirebaseBearerToken(req);
      if (!verified) {
        res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
        return;
      }
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const requestedUid = clampField(body.uid || verified.uid, 140) || verified.uid;
      if (requestedUid !== verified.uid && !verified.isAdmin) {
        res.status(403).json({ ok: false, error: "Akses ditolak untuk UID pengguna lain." });
        return;
      }
      const existing = readUserMediaRecord(requestedUid) || {
        photos: {},
        tombstones: {},
        photoUpdatedAt: {},
        updatedAtMs: 0
      };
      const mergedTombstones = { ...existing.tombstones };
      if (body.tombstones && typeof body.tombstones === "object" && !Array.isArray(body.tombstones)) {
        Object.entries(body.tombstones).forEach(([k, v]) => {
          const ts = Number(v);
          if (MEDIA_KEY_REGEX.test(k) && Number.isFinite(ts) && ts > (mergedTombstones[k] || 0)) {
            mergedTombstones[k] = ts;
          }
        });
      }
      const mergedPhotoUpdatedAt = { ...existing.photoUpdatedAt };
      if (body.photoUpdatedAt && typeof body.photoUpdatedAt === "object" && !Array.isArray(body.photoUpdatedAt)) {
        Object.entries(body.photoUpdatedAt).forEach(([k, v]) => {
          const ts = Number(v);
          if (MEDIA_KEY_REGEX.test(k) && Number.isFinite(ts) && ts > (mergedPhotoUpdatedAt[k] || 0)) {
            mergedPhotoUpdatedAt[k] = ts;
          }
        });
      }
      const mergedPhotos = { ...existing.photos };
      if (body.photos && typeof body.photos === "object" && !Array.isArray(body.photos)) {
        Object.entries(body.photos).forEach(([k, v]) => {
          if (MEDIA_KEY_REGEX.test(k) && typeof v === "string" && v.length <= MEDIA_MAX_SINGLE_PHOTO_CHARS && MEDIA_DATA_URL_REGEX.test(v.trim())) {
            const incomingTs = Number(body.photoUpdatedAt?.[k]) || Date.now();
            const existingTs = Number(existing.photoUpdatedAt?.[k]) || 0;
            const delTs = Number(mergedTombstones[k]) || 0;
            if (incomingTs >= delTs && (incomingTs >= existingTs || !mergedPhotos[k])) {
              mergedPhotos[k] = v.trim();
              mergedPhotoUpdatedAt[k] = Math.max(incomingTs, mergedPhotoUpdatedAt[k] || 0);
            }
          }
        });
      }
      Object.entries(mergedTombstones).forEach(([k, delTs]) => {
        const photoTs = Number(mergedPhotoUpdatedAt[k]) || 0;
        if (delTs > photoTs && k in mergedPhotos) {
          delete mergedPhotos[k];
        }
      });
      const keys = Object.keys(mergedPhotos);
      if (keys.length > MEDIA_MAX_PHOTOS_PER_USER) {
        keys.sort((a, b) => (mergedPhotoUpdatedAt[a] || 0) - (mergedPhotoUpdatedAt[b] || 0)).slice(0, keys.length - MEDIA_MAX_PHOTOS_PER_USER).forEach((oldKey) => delete mergedPhotos[oldKey]);
      }
      const nextRecord = {
        photos: mergedPhotos,
        tombstones: mergedTombstones,
        photoUpdatedAt: mergedPhotoUpdatedAt,
        updatedAtMs: Math.max(Date.now(), existing.updatedAtMs || 0)
      };
      mediaBackupCache.set(requestedUid, nextRecord);
      const fp = resolveMediaBackupFilePath(requestedUid);
      if (fp) {
        try {
          fs.writeFileSync(fp, JSON.stringify(nextRecord), "utf8");
        } catch (err) {
          console.warn("[MediaBackup] Notice writing media backup file:", err);
        }
      }
      const supabaseMirrored = await mirrorMediaToSupabaseServer(requestedUid, nextRecord).catch(
        () => false
      );
      res.json({
        ok: true,
        savedCount: Object.keys(mergedPhotos).length,
        updatedAtMs: nextRecord.updatedAtMs,
        supabaseMirrored
      });
    } catch (err) {
      console.error("[MediaBackup POST Error]:", err);
      res.status(500).json({ ok: false, error: "Gagal menyimpan cadangan foto di server." });
    }
  });
  app.get("/api/backup/all", async (req, res) => {
    try {
      const verified = await verifyFirebaseBearerToken(req);
      if (!verified) {
        res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
        return;
      }
      if (!verified.isAdmin) {
        res.status(403).json({ ok: false, error: "Hanya Admin yang dapat mengakses backup semua pengguna." });
        return;
      }
      res.setHeader("Cache-Control", "no-store");
      res.json({
        ok: true,
        exportedAt: (/* @__PURE__ */ new Date()).toISOString(),
        backups: Array.from(userWorkspaceBackups.values()),
        serverUsers: collectAllKnownHubUsers()
      });
    } catch (err) {
      console.error("[BackupRelay ALL Error]:", err);
      res.status(500).json({ ok: false, error: "Gagal memuat daftar backup semua pengguna." });
    }
  });
  app.get("/api/backup-db/public-status", async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req);
    if (!verified) {
      res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
      return;
    }
    await hydrateBackupDbConfigFromFirestore(verified.idToken);
    res.setHeader("Cache-Control", "no-store");
    const neonTel = getNeonMirrorTelemetry();
    res.json({
      ok: true,
      provider: backupDbConfig.provider,
      autoFailoverOnQuota: backupDbConfig.autoFailoverOnQuota,
      autoBackfillPrimary: backupDbConfig.autoBackfillPrimary,
      alwaysMirrorOnWrite: Boolean(backupDbConfig.alwaysMirrorOnWrite),
      payloadWarnKb: clampPayloadWarnKb(backupDbConfig.payloadWarnKb),
      externalConfigured: isExternalBackupConfigured(backupDbConfig),
      githubServerConfigured: isGithubEnvBackupReady(backupDbConfig),
      activeFailoverChain: ["neon", "supabase"],
      lastBackupFailoverAtIso,
      lastExternalMirrorAtIso,
      lastExternalMirrorOk,
      neonServerConfigured: neonTel.configured,
      neonAutoSchemaReady: neonTel.autoSchemaReady,
      lastNeonMirrorAtIso: neonTel.lastMirrorAtIso,
      lastNeonMirrorOk: neonTel.lastMirrorOk,
      lastNeonMirrorError: neonTel.lastMirrorError,
      lastNeonMirrorCount: neonTel.lastMirrorCount,
      supabaseServerConfigured: isSupabaseServerConfigured(),
      lastSupabaseMirrorAtIso: lastSupabaseMirrorAtIso || null,
      lastSupabaseMirrorOk,
      lastSupabaseMirrorError: lastSupabaseMirrorError || null
    });
  });
  app.get("/api/backup-db/github-repos", async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req);
    if (!verified) {
      res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
      return;
    }
    if (!verified.isAdmin) {
      res.status(403).json({ ok: false, error: "Hanya Admin yang dapat melihat daftar repositori GitHub." });
      return;
    }
    await hydrateBackupDbConfigFromFirestore(verified.idToken);
    const { token, source } = resolveGithubTokenForRequest(req);
    if (!token) {
      res.setHeader("Cache-Control", "no-store");
      res.json({ ok: true, hasToken: false, source: "none", repos: [] });
      return;
    }
    const forceRefresh = req.query.refresh === "1" || req.query.refresh === "true";
    const repos = await fetchAccessibleGithubRepos(token, forceRefresh);
    res.setHeader("Cache-Control", "no-store");
    res.json({
      ok: true,
      hasToken: true,
      source,
      repos: repos.map((r) => ({
        fullName: r.fullName,
        defaultBranch: r.defaultBranch,
        private: r.private,
        canPush: r.canPush
      }))
    });
  });
  app.post("/api/backup-db/github-auto-setup", async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req);
    if (!verified) {
      res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
      return;
    }
    if (!verified.isAdmin) {
      res.status(403).json({
        ok: false,
        error: "Hanya Admin yang dapat menjalankan setup otomatis database GitHub."
      });
      return;
    }
    await hydrateBackupDbConfigFromFirestore(verified.idToken);
    const { token, source } = resolveGithubTokenForRequest(req);
    if (!token) {
      res.status(400).json({
        ok: false,
        needsCredentials: true,
        oauthConfigured: isGithubOAuthConfigured(),
        error: "Kredensial GitHub belum terhubung. Tambahkan BACKUP_GITHUB_TOKEN di Settings \u2192 Secrets atau hubungkan lewat tombol GitHub OAuth terlebih dahulu."
      });
      return;
    }
    const body = parseJsonBodySafe(req.body);
    const requestedRepoName = String(body.repoName || "sispermbg-backup").trim().toLowerCase().replace(/[^a-z0-9._-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 64) || "sispermbg-backup";
    const ghHeaders = {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "SISPERMBG-GiziSync-Backup",
      "Content-Type": "application/json"
    };
    try {
      const userCtrl = new AbortController();
      const userTimer = setTimeout(() => userCtrl.abort(), 7e3);
      const userRes = await fetch("https://api.github.com/user", {
        method: "GET",
        headers: ghHeaders,
        signal: userCtrl.signal
      }).finally(() => clearTimeout(userTimer));
      if (!userRes.ok) {
        const errJson = await userRes.json().catch(() => null);
        res.status(400).json({
          ok: false,
          error: `Gagal memverifikasi akun GitHub (HTTP ${userRes.status}): ${errJson?.message || "Periksa izin token atau sambungkan ulang GitHub OAuth."}`
        });
        return;
      }
      const userJson = await userRes.json().catch(() => null);
      const ownerLogin = String(userJson?.login || "").trim();
      if (!ownerLogin) {
        res.status(400).json({
          ok: false,
          error: "Username akun GitHub tidak terbaca dari kredensial saat ini."
        });
        return;
      }
      const accessible = await fetchAccessibleGithubRepos(token, true);
      const pushable = accessible.filter((r) => r.canPush);
      const configuredRepo = normalizeGithubRepo(
        String(body.githubRepo || backupDbConfig.githubRepo || envGithubRepo || "")
      );
      let chosenRepo = "";
      let chosenBranch = DEFAULT_BACKUP_GITHUB_BRANCH;
      let created = false;
      const existingConfigured = isValidGithubRepo(configuredRepo) ? pushable.find((r) => r.fullName.toLowerCase() === configuredRepo.toLowerCase()) : void 0;
      const existingPreferred = pushable.find((r) => {
        const slug = (r.fullName.split("/")[1] || "").toLowerCase();
        return slug === requestedRepoName || slug === "sispermbg-backup" || slug === "e-mbg-backup";
      });
      if (existingConfigured) {
        chosenRepo = existingConfigured.fullName;
        chosenBranch = existingConfigured.defaultBranch || DEFAULT_BACKUP_GITHUB_BRANCH;
      } else if (existingPreferred) {
        chosenRepo = existingPreferred.fullName;
        chosenBranch = existingPreferred.defaultBranch || DEFAULT_BACKUP_GITHUB_BRANCH;
      } else {
        const createCtrl = new AbortController();
        const createTimer = setTimeout(() => createCtrl.abort(), 9e3);
        const createRes = await fetch("https://api.github.com/user/repos", {
          method: "POST",
          headers: ghHeaders,
          body: JSON.stringify({
            name: requestedRepoName,
            private: true,
            auto_init: true,
            description: "Automatic private backup database for SISPERMBG GiziSync"
          }),
          signal: createCtrl.signal
        }).finally(() => clearTimeout(createTimer));
        if (createRes.ok) {
          const createdJson = await createRes.json().catch(() => null);
          chosenRepo = normalizeGithubRepo(
            String(createdJson?.full_name || `${ownerLogin}/${requestedRepoName}`)
          );
          chosenBranch = normalizeGithubBranch(
            String(createdJson?.default_branch || DEFAULT_BACKUP_GITHUB_BRANCH)
          );
          created = true;
        } else if (pushable.length > 0) {
          chosenRepo = pushable[0].fullName;
          chosenBranch = pushable[0].defaultBranch || DEFAULT_BACKUP_GITHUB_BRANCH;
        } else {
          const createErr = await createRes.json().catch(() => null);
          res.status(400).json({
            ok: false,
            error: `Tidak dapat membuat repositori privat "${requestedRepoName}" (HTTP ${createRes.status}): ${createErr?.message || "Pastikan token memiliki izin membuat repositori atau buat 1 repo privat manual lalu jalankan Setup Otomatis lagi."}`
          });
          return;
        }
      }
      backupDbConfig = {
        ...backupDbConfig,
        provider: "github",
        autoFailoverOnQuota: true,
        autoBackfillPrimary: true,
        alwaysMirrorOnWrite: true,
        githubRepo: chosenRepo,
        githubBranch: chosenBranch,
        githubPath: normalizeGithubBasePath(
          String(body.githubPath || backupDbConfig.githubPath || DEFAULT_BACKUP_GITHUB_PATH)
        ),
        updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
        updatedBy: verified.email || verified.uid
      };
      persistBackupDbConfigToDisk();
      await persistBackupDbConfigToFirestore(verified.idToken, backupDbConfig);
      const envNote = source === "oauth" ? " Catatan: Untuk failover otomatis di latar belakang setelah sesi berakhir, tambahkan juga BACKUP_GITHUB_TOKEN di Settings \u2192 Secrets." : "";
      res.json({
        ok: true,
        created,
        source,
        resolvedRepo: chosenRepo,
        resolvedBranch: chosenBranch,
        config: sanitizeBackupConfigForAdmin(backupDbConfig),
        message: created ? `Repositori privat "${chosenRepo}" otomatis dibuat & failover GitHub aktif (${chosenBranch}).${envNote}` : `Repositori "${chosenRepo}" otomatis terhubung & failover GitHub aktif (${chosenBranch}).${envNote}`
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: `Setup otomatis GitHub gagal: ${err?.message || "Koneksi timeout"}`
      });
    }
  });
  app.get("/api/backup-db/config", async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req);
    if (!verified) {
      res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
      return;
    }
    if (!verified.isAdmin) {
      res.status(403).json({ ok: false, error: "Hanya Admin yang dapat membuka pengaturan Database Cadangan." });
      return;
    }
    await hydrateBackupDbConfigFromFirestore(verified.idToken);
    if (!isValidGithubRepo(backupDbConfig.githubRepo)) {
      const token = resolveGithubTokenFromEnv();
      if (token) {
        const resolved = await resolveGithubRepoWithToken("", token);
        if (resolved.autoResolved && isValidGithubRepo(resolved.repo)) {
          backupDbConfig = {
            ...backupDbConfig,
            githubRepo: resolved.repo,
            githubBranch: resolved.defaultBranch || backupDbConfig.githubBranch
          };
          persistBackupDbConfigToDisk();
        }
      }
    }
    res.setHeader("Cache-Control", "no-store");
    res.json({
      ok: true,
      config: sanitizeBackupConfigForAdmin(backupDbConfig)
    });
  });
  app.post("/api/backup-db/config", async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req);
    if (!verified) {
      res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
      return;
    }
    if (!verified.isAdmin) {
      res.status(403).json({ ok: false, error: "Hanya Admin yang dapat mengubah pengaturan Database Cadangan." });
      return;
    }
    await hydrateBackupDbConfigFromFirestore(verified.idToken);
    const body = parseJsonBodySafe(req.body);
    const provider = body.provider === "github" ? "github" : "server_vault";
    const autoFailoverOnQuota = typeof body.autoFailoverOnQuota === "boolean" ? body.autoFailoverOnQuota : backupDbConfig.autoFailoverOnQuota;
    const autoBackfillPrimary = typeof body.autoBackfillPrimary === "boolean" ? body.autoBackfillPrimary : backupDbConfig.autoBackfillPrimary;
    const alwaysMirrorOnWrite = typeof body.alwaysMirrorOnWrite === "boolean" ? body.alwaysMirrorOnWrite : backupDbConfig.alwaysMirrorOnWrite;
    const payloadWarnKb = body.payloadWarnKb !== void 0 ? clampPayloadWarnKb(body.payloadWarnKb) : clampPayloadWarnKb(backupDbConfig.payloadWarnKb);
    if (typeof body.githubToken === "string" && body.githubToken.trim()) {
      res.status(400).json({
        ok: false,
        error: "Token GitHub (PAT) tidak boleh dikirim lewat form browser. Setel variabel environment BACKUP_GITHUB_TOKEN di server (.env / Secrets)."
      });
      return;
    }
    const token = resolveGithubTokenFromEnv();
    const rawGithubRepo = clampField(
      pickNonEmptyString(body.githubRepo, backupDbConfig.githubRepo, envGithubRepo),
      200
    );
    const resolvedGithub = provider === "github" ? await resolveGithubRepoWithToken(rawGithubRepo, token) : { repo: normalizeGithubRepo(rawGithubRepo), autoResolved: false, accessibleRepos: [] };
    const normalizedGithubRepo = resolvedGithub.repo;
    const rawBranchInput = pickNonEmptyString(
      body.githubBranch,
      resolvedGithub.defaultBranch,
      backupDbConfig.githubBranch,
      DEFAULT_BACKUP_GITHUB_BRANCH
    );
    const normalizedGithubBranch = normalizeGithubBranch(clampField(rawBranchInput, 120));
    const normalizedGithubPath = normalizeGithubBasePath(
      clampField(
        pickNonEmptyString(body.githubPath, backupDbConfig.githubPath, DEFAULT_BACKUP_GITHUB_PATH),
        160
      )
    );
    if (provider === "github") {
      if (!isValidGithubRepo(normalizedGithubRepo)) {
        const pushableHints = resolvedGithub.accessibleRepos.filter((r) => r.canPush).slice(0, 4).map((r) => r.fullName);
        res.status(400).json({
          ok: false,
          repos: resolvedGithub.accessibleRepos,
          error: pushableHints.length > 0 ? `Repositori GitHub belum dipilih atau format tidak valid. Pilih salah satu repo yang terbaca dari token: ${pushableHints.join(", ")}.` : "Repositori GitHub tidak valid. Gunakan format owner/nama-repo (contoh: syukriyusuf00-prog/e-mbg)."
        });
        return;
      }
    }
    backupDbConfig = {
      provider,
      autoFailoverOnQuota,
      autoBackfillPrimary,
      alwaysMirrorOnWrite,
      payloadWarnKb,
      githubRepo: isValidGithubRepo(normalizedGithubRepo) ? normalizedGithubRepo : backupDbConfig.githubRepo,
      githubBranch: normalizedGithubBranch,
      githubPath: normalizedGithubPath,
      updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
      updatedBy: verified.email || verified.uid
    };
    persistBackupDbConfigToDisk();
    await persistBackupDbConfigToFirestore(verified.idToken, backupDbConfig);
    const effectiveTokenMissing = provider === "github" && !token;
    res.json({
      ok: true,
      config: sanitizeBackupConfigForAdmin(backupDbConfig),
      message: provider === "server_vault" ? "Penyimpanan cadangan otomatis (Server Vault) aktif." : effectiveTokenMissing ? `Pengaturan repositori GitHub (${backupDbConfig.githubRepo}) disimpan. Tambahkan Secret BACKUP_GITHUB_TOKEN (izin Contents: Read & Write) di Secrets aplikasi / .env server agar commit otomatis berjalan.` : `Database cadangan GitHub (${backupDbConfig.githubRepo}@${backupDbConfig.githubBranch}) aktif untuk semua penulisan baru!`
    });
  });
  app.post("/api/backup-db/test", async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req);
    if (!verified) {
      res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
      return;
    }
    if (!verified.isAdmin) {
      res.status(403).json({ ok: false, error: "Hanya Admin yang dapat menguji koneksi Database Cadangan." });
      return;
    }
    await hydrateBackupDbConfigFromFirestore(verified.idToken);
    const body = parseJsonBodySafe(req.body);
    const provider = body.provider === "github" ? "github" : body.provider === "server_vault" ? "server_vault" : backupDbConfig.provider;
    if (provider === "server_vault") {
      res.json({
        ok: true,
        provider: "server_vault",
        message: `Server Vault Otomatis siap (${userWorkspaceBackups.size} cadangan workspace tersimpan di server).`
      });
      return;
    }
    if (provider === "github") {
      const { token } = resolveGithubTokenForRequest(req);
      if (!token) {
        res.status(400).json({
          ok: false,
          error: "Token GitHub server belum ditemukan. Tambahkan Secret bernama BACKUP_GITHUB_TOKEN (izin Contents: Read & Write) di panel Secrets aplikasi atau hubungkan lewat GitHub OAuth."
        });
        return;
      }
      const rawCandidateRepo = clampField(
        pickNonEmptyString(body.githubRepo, backupDbConfig.githubRepo, envGithubRepo),
        200
      );
      const resolvedGithub = await resolveGithubRepoWithToken(rawCandidateRepo, token);
      const candidateRepo = resolvedGithub.repo;
      const candidateBranch = normalizeGithubBranch(
        clampField(
          pickNonEmptyString(
            body.githubBranch,
            resolvedGithub.defaultBranch,
            backupDbConfig.githubBranch,
            process.env.BACKUP_GITHUB_BRANCH,
            DEFAULT_BACKUP_GITHUB_BRANCH
          ),
          120
        )
      );
      if (!isValidGithubRepo(candidateRepo)) {
        const pushableHints = resolvedGithub.accessibleRepos.filter((r) => r.canPush).slice(0, 4).map((r) => r.fullName);
        res.status(400).json({
          ok: false,
          repos: resolvedGithub.accessibleRepos,
          error: pushableHints.length > 0 ? `Repositori GitHub belum dipilih atau format tidak valid. Pilih salah satu repo yang terbaca: ${pushableHints.join(", ")}.` : "Format Repositori GitHub harus owner/nama-repo (contoh: syukriyusuf00-prog/e-mbg)."
        });
        return;
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7500);
      try {
        const ghHeaders = {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "SISPERMBG-GiziSync-Backup"
        };
        const repoRes = await fetch(`https://api.github.com/repos/${candidateRepo}`, {
          method: "GET",
          headers: ghHeaders,
          signal: controller.signal
        });
        clearTimeout(timer);
        if (!repoRes.ok) {
          const errJson = await repoRes.json().catch(() => null);
          res.status(400).json({
            ok: false,
            error: `GitHub menolak akses ke "${candidateRepo}" (HTTP ${repoRes.status}): ${errJson?.message || "Periksa BACKUP_GITHUB_TOKEN & nama repositori."}`
          });
          return;
        }
        const repoJson = await repoRes.json().catch(() => null);
        if (repoJson?.permissions && repoJson.permissions.push === false) {
          res.status(400).json({
            ok: false,
            error: `Token terbaca pada "${candidateRepo}", tetapi tidak memiliki izin tulis (push / Contents: Read and write).`
          });
          return;
        }
        const branchController = new AbortController();
        const branchTimer = setTimeout(() => branchController.abort(), 5e3);
        const branchRes = await fetch(
          `https://api.github.com/repos/${candidateRepo}/branches/${encodeURIComponent(
            candidateBranch
          )}`,
          {
            method: "GET",
            headers: ghHeaders,
            signal: branchController.signal
          }
        ).finally(() => clearTimeout(branchTimer));
        const branchMsg = branchRes.ok ? `branch "${candidateBranch}" siap` : `branch "${candidateBranch}" belum memiliki commit (akan dibuat/gunakan default "${repoJson?.default_branch || "main"}" saat commit)`;
        if (resolvedGithub.autoResolved || !isValidGithubRepo(backupDbConfig.githubRepo)) {
          backupDbConfig = {
            ...backupDbConfig,
            githubRepo: candidateRepo,
            githubBranch: candidateBranch,
            updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
            updatedBy: verified.email || verified.uid
          };
          persistBackupDbConfigToDisk();
        }
        res.json({
          ok: true,
          provider: "github",
          resolvedRepo: candidateRepo,
          resolvedBranch: candidateBranch,
          config: sanitizeBackupConfigForAdmin(backupDbConfig),
          message: `Koneksi ke GitHub "${candidateRepo}" (${repoJson?.private ? "Private" : "Public"}, ${branchMsg}) berhasil! Setiap penulisan baru siap di-commit otomatis.`
        });
        return;
      } catch (err) {
        clearTimeout(timer);
        res.status(400).json({
          ok: false,
          error: `Gagal menghubungi GitHub API: ${err?.message || "Timeout"}`
        });
        return;
      }
    }
  });
  app.post("/api/backup-db/sync-all", async (req, res) => {
    try {
      const verified = await verifyFirebaseBearerToken(req);
      if (!verified) {
        res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
        return;
      }
      if (!verified.isAdmin) {
        res.status(403).json({ ok: false, error: "Hanya Admin yang dapat menyinkronkan semua cadangan." });
        return;
      }
      await hydrateBackupDbConfigFromFirestore(verified.idToken);
      const body = parseJsonBodySafe(req.body);
      const token = resolveGithubTokenFromEnv();
      const effectiveProvider = body?.provider === "github" ? "github" : body?.provider === "server_vault" ? "server_vault" : backupDbConfig.provider;
      if (effectiveProvider === "github") {
        const rawCandidateRepo = clampField(
          pickNonEmptyString(body?.githubRepo, backupDbConfig.githubRepo, envGithubRepo),
          200
        );
        const resolvedGithub = await resolveGithubRepoWithToken(rawCandidateRepo, token);
        const candidateRepo = resolvedGithub.repo;
        if (!isValidGithubRepo(candidateRepo)) {
          const pushableHints = resolvedGithub.accessibleRepos.filter((r) => r.canPush).slice(0, 4).map((r) => r.fullName);
          res.status(400).json({
            ok: false,
            repos: resolvedGithub.accessibleRepos,
            error: pushableHints.length > 0 ? `Repositori GitHub belum dipilih. Pilih salah satu repo yang terdeteksi dari token (${pushableHints.join(", ")}) atau ketik format owner/nama-repo.` : "Repositori GitHub belum diisi atau formatnya tidak valid. Gunakan format owner/nama-repo (contoh: syukriyusuf00-prog/e-mbg)."
          });
          return;
        }
        backupDbConfig = {
          ...backupDbConfig,
          provider: "github",
          autoFailoverOnQuota: typeof body?.autoFailoverOnQuota === "boolean" ? body.autoFailoverOnQuota : backupDbConfig.autoFailoverOnQuota,
          autoBackfillPrimary: typeof body?.autoBackfillPrimary === "boolean" ? body.autoBackfillPrimary : backupDbConfig.autoBackfillPrimary,
          alwaysMirrorOnWrite: typeof body?.alwaysMirrorOnWrite === "boolean" ? body.alwaysMirrorOnWrite : true,
          payloadWarnKb: body?.payloadWarnKb !== void 0 ? clampPayloadWarnKb(body.payloadWarnKb) : backupDbConfig.payloadWarnKb,
          githubRepo: candidateRepo,
          githubBranch: normalizeGithubBranch(
            clampField(
              pickNonEmptyString(
                body?.githubBranch,
                resolvedGithub.defaultBranch,
                backupDbConfig.githubBranch,
                DEFAULT_BACKUP_GITHUB_BRANCH
              ),
              120
            )
          ),
          githubPath: normalizeGithubBasePath(
            clampField(
              pickNonEmptyString(body?.githubPath, backupDbConfig.githubPath, DEFAULT_BACKUP_GITHUB_PATH),
              160
            )
          ),
          updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
          updatedBy: verified.email || verified.uid
        };
        persistBackupDbConfigToDisk();
        await persistBackupDbConfigToFirestore(verified.idToken, backupDbConfig);
      }
      if (backupDbConfig.provider !== "github") {
        res.status(400).json({
          ok: false,
          error: "Pilih opsi 'GitHub Repository Vault', isi Repositori (owner/nama-repo), lalu klik Simpan Setup Database sebelum migrasi."
        });
        return;
      }
      const { repo } = resolveEffectiveGithubAuth(backupDbConfig);
      if (!isValidGithubRepo(repo)) {
        res.status(400).json({
          ok: false,
          error: "Repositori GitHub belum diisi. Masukkan target repositori format owner/nama-repo (contoh: syukriyusuf00-prog/e-mbg)."
        });
        return;
      }
      if (!token) {
        res.status(400).json({
          ok: false,
          error: "Token GitHub server belum terbaca. Tambahkan Secret BACKUP_GITHUB_TOKEN (izin Contents: Read & Write) di Secrets aplikasi / .env server \u2014 bukan di GitHub Actions Secrets \u2014 lalu coba lagi."
        });
        return;
      }
      const backups = Array.from(userWorkspaceBackups.values());
      let migratedCount = 0;
      let failedCount = 0;
      let lastErr = "";
      for (const rec of backups) {
        const result = await pushBackupToExternalDb(rec, {
          reason: "admin_bulk_mirror",
          timeoutMs: backupDbConfig.provider === "github" ? 25e3 : 7e3,
          forceFullSync: true
        });
        if (result.ok) {
          migratedCount++;
        } else {
          failedCount++;
          if (result.error) lastErr = result.error;
        }
      }
      const allFailed = backups.length > 0 && failedCount > 0 && migratedCount === 0;
      if (allFailed) {
        res.status(400).json({
          ok: false,
          total: backups.length,
          migratedCount,
          failedCount,
          lastError: lastErr || "Gagal memigrasikan cadangan ke GitHub.",
          error: lastErr || `Seluruh ${failedCount} cadangan akun gagal dikirim ke GitHub. Periksa BACKUP_GITHUB_TOKEN (izin Contents: Read & Write) dan nama branch target.`,
          config: sanitizeBackupConfigForAdmin(backupDbConfig)
        });
        return;
      }
      res.json({
        ok: true,
        total: backups.length,
        migratedCount,
        failedCount,
        lastError: lastErr || null,
        error: failedCount > 0 ? lastErr || null : null,
        config: sanitizeBackupConfigForAdmin(backupDbConfig)
      });
    } catch (err) {
      console.error("[BackupDB Sync-All Error]:", err);
      res.status(500).json({
        ok: false,
        error: err?.message || "Terjadi kesalahan internal server saat memigrasikan cadangan ke GitHub."
      });
    }
  });
  app.get("/api/admin/audit-logs", async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req);
    if (!verified) {
      res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
      return;
    }
    if (!verified.isAdmin) {
      res.status(403).json({
        ok: false,
        error: "Akses data audit ditolak: hanya sesi Admin terverifikasi yang diizinkan."
      });
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    const categoryParam = clampField(req.query.category, 40);
    const searchParam = clampField(req.query.search, 160).toLowerCase();
    const rawLimit = Number(req.query.limit);
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(1e3, Math.floor(rawLimit)) : 500;
    const categoryCounts = {
      semua: auditLogs.length,
      acc: 0,
      penangguhan: 0,
      pemblokiran: 0,
      perpanjangan: 0,
      kuota_kontrol: 0,
      pendaftaran: 0,
      aksi_massal: 0,
      reset_data: 0,
      penghapusan: 0
    };
    const filtered = [];
    for (const item of auditLogs) {
      if (item.category in categoryCounts) {
        categoryCounts[item.category] += 1;
      }
      if (categoryParam && VALID_AUDIT_CATEGORIES.has(categoryParam) && item.category !== categoryParam) {
        continue;
      }
      if (searchParam) {
        const haystack = [
          item.targetEmail,
          item.targetName,
          item.targetSppg,
          item.actorName,
          item.actorEmail,
          item.actionLabel,
          item.summary,
          ...item.changes.map((c) => `${c.field} ${c.before} ${c.after}`)
        ].join(" ").toLowerCase();
        if (!haystack.includes(searchParam)) continue;
      }
      if (filtered.length < limit) {
        filtered.push(item);
      }
    }
    res.json({
      ok: true,
      logs: filtered,
      total: auditLogs.length,
      categoryCounts,
      serverTime: (/* @__PURE__ */ new Date()).toISOString()
    });
  });
  app.post("/api/admin/audit-logs/record", async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req);
    if (!verified) {
      res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
      return;
    }
    if (!verified.isAdmin) {
      res.status(403).json({
        ok: false,
        error: "Penulisan log audit ditolak: hanya sesi Admin terverifikasi yang diizinkan."
      });
      return;
    }
    const body = parseJsonBodySafe(req.body);
    const category = clampField(body.category, 40);
    if (!VALID_AUDIT_CATEGORIES.has(category)) {
      res.status(400).json({ ok: false, error: "Kategori log aktivitas tidak valid." });
      return;
    }
    const actor = resolveVerifiedActorInfo(verified);
    const changes = Array.isArray(body.changes) ? body.changes.filter((c) => c && typeof c.field === "string").slice(0, 12).map((c) => ({
      field: clampField(c.field, 80),
      before: clampField(String(c.before ?? "\u2014"), 240) || "\u2014",
      after: clampField(String(c.after ?? "\u2014"), 240) || "\u2014"
    })) : [];
    const entry = recordServerAuditLog({
      category,
      actionLabel: clampField(body.actionLabel, 140) || "Aktivitas Admin",
      ...actor,
      targetUid: clampField(body.targetUid, 128),
      targetEmail: normalizeEmail(body.targetEmail) || clampField(body.targetEmail, 160) || "-",
      targetName: clampField(body.targetName, 160) || "-",
      targetSppg: clampField(body.targetSppg, 160) || "-",
      summary: clampField(body.summary, 420) || "Perubahan tercatat oleh Admin.",
      changes
    });
    res.json({ ok: true, log: entry });
  });
  app.get("/api/neon/status", async (req, res) => {
    const authUser = await verifyFirebaseBearerToken(req);
    if (!authUser) {
      res.status(401).json({ ok: false, error: "Autentikasi diperlukan." });
      return;
    }
    const status = await getNeonStatus(authUser.uid);
    res.json(status);
  });
  app.post("/api/neon/setup-schema", async (req, res) => {
    const authUser = await verifyFirebaseBearerToken(req);
    if (!authUser) {
      res.status(401).json({ ok: false, error: "Autentikasi diperlukan." });
      return;
    }
    if (!authUser.isAdmin && !authUser.isMainAdmin) {
      res.status(403).json({
        ok: false,
        error: "Hanya Admin yang dapat menjalankan setup tabel otomatis."
      });
      return;
    }
    const result = await setupNeonSchema(true);
    res.status(result.ok ? 200 : 400).json(result);
  });
  app.post("/api/neon/sync-partition", async (req, res) => {
    const authUser = await verifyFirebaseBearerToken(req);
    if (!authUser) {
      res.status(401).json({ ok: false, error: "Autentikasi diperlukan." });
      return;
    }
    const rawPartitions = Array.isArray(req.body?.partitions) ? req.body.partitions : [];
    const deletedPartitionIds = Array.isArray(req.body?.deletedPartitionIds) ? req.body.deletedPartitionIds.map((id) => String(id || "")).slice(0, 100) : [];
    if (rawPartitions.length === 0 && deletedPartitionIds.length === 0) {
      res.status(400).json({ ok: false, error: "Daftar partisi kosong." });
      return;
    }
    const neonReady = isNeonConfigured();
    const sbReady = isSupabaseServerConfigured();
    const normalizedForSb = rawPartitions.slice(0, 200).map((p) => ({
      partitionId: String(p?.partitionId || ""),
      panel: String(p?.panel || "sppg"),
      kind: String(p?.kind || "panel_base"),
      dateKey: p?.dateKey ? String(p.dateKey) : void 0,
      data: p?.data ?? {}
    }));
    const [result, sbRes] = await Promise.all([
      neonReady ? syncPartitionsToNeon(authUser.uid, rawPartitions.slice(0, 200), {
        email: authUser.email,
        displayName: typeof req.body?.displayName === "string" ? req.body.displayName : "",
        namaSPPG: typeof req.body?.namaSPPG === "string" ? req.body.namaSPPG : "",
        role: authUser.isAdmin || authUser.isMainAdmin ? "ADMIN" : "USER",
        deletedPartitionIds
      }) : Promise.resolve({
        ok: false,
        syncedCount: 0,
        projectedRows: 0,
        error: "DATABASE_URL belum diatur di server."
      }),
      sbReady ? pushPartitionsToSupabaseServer(
        authUser.uid,
        normalizedForSb,
        deletedPartitionIds,
        { reason: "unified_dual_sync", timeoutMs: 9e3 }
      ) : Promise.resolve({
        ok: false,
        syncedCount: 0,
        error: void 0
      })
    ]);
    const isFullSyncRequest = Boolean(req.body?.forceFullMirror || req.body?.isFullSnapshot);
    if (neonReady && result.ok && isFullSyncRequest) {
      serverUserNeonFullSynced.set(authUser.uid, true);
    } else if (neonReady && !result.ok) {
      serverUserNeonFullSynced.set(authUser.uid, false);
    }
    if (sbReady && sbRes.ok && isFullSyncRequest) {
      serverUserSupabaseFullSynced.set(authUser.uid, true);
    } else if (sbReady && !sbRes.ok) {
      serverUserSupabaseFullSynced.set(authUser.uid, false);
    }
    const anyOk = Boolean(result.ok || sbRes.ok);
    res.status(anyOk ? 200 : 400).json({
      ...result,
      ok: anyOk,
      neonServerConfigured: neonReady,
      neonOk: Boolean(result.ok),
      supabaseServerConfigured: sbReady,
      supabaseMirrorOk: sbReady ? Boolean(sbRes.ok) : false,
      supabaseMirrorCount: sbReady ? sbRes.syncedCount : 0,
      supabaseMirrorError: sbReady ? sbRes.error || null : null
    });
  });
  app.get("/api/neon/load-workspace", async (req, res) => {
    const authUser = await verifyFirebaseBearerToken(req);
    if (!authUser) {
      res.status(401).json({ ok: false, error: "Autentikasi diperlukan." });
      return;
    }
    const result = await loadWorkspaceFromNeon(authUser.uid);
    res.status(result.ok ? 200 : 400).json(result);
  });
  app.post("/api/neon/reset-user-data", async (req, res) => {
    const authUser = await verifyFirebaseBearerToken(req);
    if (!authUser) {
      res.status(401).json({ ok: false, error: "Autentikasi diperlukan." });
      return;
    }
    if (req.body?.confirmReset !== true) {
      res.status(400).json({
        ok: false,
        error: "Konfirmasi reset diperlukan sebelum menghapus data."
      });
      return;
    }
    const wantsAll = req.body?.scope === "all_users";
    if (wantsAll && !authUser.isAdmin && !authUser.isMainAdmin) {
      res.status(403).json({
        ok: false,
        error: "Hanya Admin yang dapat mereset data seluruh pengguna."
      });
      return;
    }
    const neonReady = isNeonConfigured();
    const sbReady = isSupabaseServerConfigured();
    const [result, sbReset] = await Promise.all([
      neonReady ? resetNeonUserData({
        userId: authUser.uid,
        resetAllUsers: wantsAll
      }) : Promise.resolve({ ok: true, clearedTables: 0, error: void 0 }),
      sbReady ? deleteUserStatesFromSupabaseServer(authUser.uid, wantsAll) : Promise.resolve({ ok: true, error: void 0 })
    ]);
    if (wantsAll) {
      serverUserNeonFullSynced.clear();
      serverUserSupabaseFullSynced.clear();
    } else {
      serverUserNeonFullSynced.delete(authUser.uid);
      serverUserSupabaseFullSynced.delete(authUser.uid);
    }
    const overallOk = Boolean(result.ok || sbReady && sbReset.ok);
    res.status(overallOk ? 200 : 400).json({
      ...result,
      ok: overallOk,
      supabaseResetOk: sbReady ? Boolean(sbReset.ok) : false,
      supabaseConfigured: sbReady
    });
  });
  app.get("/api/neon/comments", async (req, res) => {
    const authUser = await verifyFirebaseBearerToken(req);
    if (!authUser) {
      res.status(401).json({ ok: false, error: "Autentikasi diperlukan." });
      return;
    }
    const [neonRes, sbRes] = await Promise.all([
      isNeonConfigured() ? listNeonComments(authUser.uid) : Promise.resolve({ ok: false, comments: [] }),
      isSupabaseServerConfigured() ? pullCommentsFromSupabaseServer(authUser.uid) : Promise.resolve({ ok: false, comments: [] })
    ]);
    const byId = /* @__PURE__ */ new Map();
    for (const c of neonRes.comments || []) if (c?.id) byId.set(c.id, c);
    for (const c of sbRes.comments || []) if (c?.id && !byId.has(c.id)) byId.set(c.id, c);
    const merged = Array.from(byId.values()).sort((a, b) => Number(b.createdAtMs || 0) - Number(a.createdAtMs || 0)).slice(0, 50);
    const anyOk = Boolean(neonRes.ok || sbRes.ok);
    res.status(anyOk ? 200 : 400).json({
      ok: anyOk,
      comments: merged
    });
  });
  app.post("/api/neon/comments", async (req, res) => {
    const authUser = await verifyFirebaseBearerToken(req);
    if (!authUser) {
      res.status(401).json({ ok: false, error: "Autentikasi diperlukan." });
      return;
    }
    const commentId = typeof req.body?.id === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(req.body.id) ? req.body.id : `cmt_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    const cleanComment = String(req.body?.comment ?? "").trim().slice(0, 1e3);
    const authorName = typeof req.body?.authorName === "string" ? req.body.authorName.slice(0, 160) : "";
    const createdAtMs = Number.isFinite(Number(req.body?.createdAtMs)) ? Number(req.body.createdAtMs) : Date.now();
    const neonReady = isNeonConfigured();
    const sbReady = isSupabaseServerConfigured();
    const [result, sbSaved] = await Promise.all([
      neonReady ? insertNeonComment({
        id: commentId,
        userId: authUser.uid,
        comment: cleanComment,
        authorName,
        authorEmail: authUser.email,
        role: authUser.isAdmin || authUser.isMainAdmin ? "ADMIN" : "USER",
        createdAtMs
      }) : Promise.resolve({ ok: false, id: commentId, error: void 0 }),
      sbReady && cleanComment ? (async () => {
        const cur = await pullCommentsFromSupabaseServer(authUser.uid);
        const next = [
          {
            id: commentId,
            userId: authUser.uid,
            comment: cleanComment,
            authorName,
            authorEmail: authUser.email || "",
            createdAt: new Date(createdAtMs).toISOString(),
            createdAtMs
          },
          ...(cur.comments || []).filter((c) => c?.id !== commentId)
        ].slice(0, 50);
        return saveCommentsToSupabaseServer(authUser.uid, next);
      })() : Promise.resolve(false)
    ]);
    const anyOk = Boolean(result.ok || sbSaved);
    res.status(anyOk ? 200 : 400).json({
      ok: anyOk,
      id: result.id || commentId,
      neonOk: Boolean(result.ok),
      supabaseOk: Boolean(sbSaved)
    });
  });
  app.delete("/api/neon/comments/:id", async (req, res) => {
    const authUser = await verifyFirebaseBearerToken(req);
    if (!authUser) {
      res.status(401).json({ ok: false, error: "Autentikasi diperlukan." });
      return;
    }
    const commentId = String(req.params.id || "");
    const neonReady = isNeonConfigured();
    const sbReady = isSupabaseServerConfigured();
    const [result, sbDeleted] = await Promise.all([
      neonReady ? deleteNeonComment({
        userId: authUser.uid,
        commentId
      }) : Promise.resolve({ ok: false, error: void 0 }),
      sbReady && /^[a-zA-Z0-9_-]{1,64}$/.test(commentId) ? (async () => {
        const cur = await pullCommentsFromSupabaseServer(authUser.uid);
        const next = (cur.comments || []).filter((c) => c?.id !== commentId);
        return saveCommentsToSupabaseServer(authUser.uid, next);
      })() : Promise.resolve(false)
    ]);
    const anyOk = Boolean(result.ok || sbDeleted);
    res.status(anyOk ? 200 : 400).json({
      ok: anyOk,
      neonOk: Boolean(result.ok),
      supabaseOk: Boolean(sbDeleted)
    });
  });
  if (options?.serverless) {
    return app;
  }
  const isProduction = process.env.NODE_ENV === "production";
  let viteServer = null;
  let viteReadyError = null;
  let viteReadyPromise = null;
  if (!isProduction) {
    const disableHmr = process.env.DISABLE_HMR === "true";
    viteReadyPromise = (async () => {
      try {
        const { createServer: createViteServer } = await import("vite");
        const vite = await createViteServer({
          server: {
            middlewareMode: true,
            hmr: !disableHmr,
            ws: disableHmr ? false : void 0
          },
          appType: "spa"
        });
        viteServer = vite;
      } catch (err) {
        viteReadyError = err instanceof Error ? err : new Error(String(err));
        console.error("[SISPERMBG] Gagal inisialisasi Vite middleware:", viteReadyError);
      }
    })();
    app.use(async (req, res, next) => {
      if (req.path.startsWith("/api/")) {
        next();
        return;
      }
      if (!viteServer && viteReadyPromise) {
        await viteReadyPromise;
      }
      if (viteServer) {
        viteServer.middlewares(req, res, next);
        return;
      }
      res.status(500).send(viteReadyError?.message || "Vite dev middleware failed to initialize.");
    });
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      const indexFile = path.join(distDir, "index.html");
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send("Build output not found. Run npm run build first.");
      }
    });
  }
  const httpServer = app.listen(PORT, HOST, () => {
    console.log(`[SISPERMBG] Server aktif pada http://${HOST}:${PORT}`);
  });
  if (viteReadyPromise) {
    await viteReadyPromise;
    if (viteReadyError) {
      throw viteReadyError;
    }
  }
  const shutdownGracefully = async () => {
    for (const entry of sseClients) {
      try {
        entry.res.end();
      } catch {
      }
    }
    sseClients.clear();
    try {
      await viteServer?.close();
    } catch {
    }
    httpServer.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 1500).unref();
  };
  process.once("SIGTERM", shutdownGracefully);
  process.once("SIGINT", shutdownGracefully);
  return app;
}
var cachedServerlessAppPromise = null;
function getServerlessApp() {
  if (!cachedServerlessAppPromise) {
    cachedServerlessAppPromise = createApp({ serverless: true });
  }
  return cachedServerlessAppPromise;
}
if (!process.env.VERCEL && process.env.DISABLE_AUTO_LISTEN !== "true") {
  createApp({ serverless: false }).catch((err) => {
    console.error("[SISPERMBG] Gagal menjalankan server:", err);
    process.exit(1);
  });
}

// server/vercelHandler.ts
async function handler(req, res) {
  const app = await getServerlessApp();
  await new Promise((resolve, reject) => {
    res.once("finish", () => resolve());
    res.once("close", () => resolve());
    res.once("error", reject);
    app(req, res);
  });
}
export {
  handler as default
};
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
