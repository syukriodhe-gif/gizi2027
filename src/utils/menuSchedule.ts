/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  HariPM,
  KelompokSasaranPM,
  MasterMenu,
  MasterMenuDietType,
  MasterMenuDurationType,
  MasterMenuPlan,
  MasterMenuScheduleConfig,
  MenuItem,
} from "../types";

export interface SasaranKategoriDef {
  id: string;
  label: string;
  shortLabel: string;
  group: "sekolah" | "tigaB" | "mpAsi" | "sampel";
  isAlergi?: boolean;
}

// 13 Kelompok Sasaran sesuai Gambar 2 & Juknis BGN (termasuk Sampel)
export const SASARAN_KATEGORI_LIST: SasaranKategoriDef[] = [
  { id: "tk_paud_lb", label: "Siswa TK/PAUD/LB", shortLabel: "TK/PAUD/LB", group: "sekolah" },
  { id: "sd_kelas_1_3", label: "Siswa SD/MI/SLB Kelas 1-3", shortLabel: "1-3 SD", group: "sekolah" },
  { id: "sd_kelas_4_6", label: "Siswa SD/MI/SLB Kelas 4-6", shortLabel: "4-6 SD", group: "sekolah" },
  { id: "smp_mts_smplb", label: "Siswa SMP/MTS/SMPLB", shortLabel: "SMP/MTS", group: "sekolah" },
  { id: "sma_smk_ma", label: "Siswa SMA/SMK/MK/MASMALB", shortLabel: "SMA/SMK/MA", group: "sekolah" },
  { id: "pendidik", label: "Pendidik", shortLabel: "Pendidik", group: "sekolah" },
  { id: "tenaga_kependidikan", label: "Tenaga Pendidikan", shortLabel: "Tenaga Pendidikan", group: "sekolah" },
  { id: "anak_balita", label: "Anak Balita", shortLabel: "Anak Balita", group: "tigaB" },
  { id: "anak_balita_13_59", label: "Anak Balita Usia 13-59 Bulan", shortLabel: "Balita 13-59 Bln", group: "tigaB" },
  { id: "balita_6_11", label: "Balita 6-11 Bulan", shortLabel: "Balita 6-11 Bln", group: "mpAsi" },
  { id: "ibu_hamil", label: "Ibu Hamil", shortLabel: "Ibu Hamil", group: "tigaB" },
  { id: "ibu_menyusui", label: "Ibu Menyusui", shortLabel: "Ibu Menyusui", group: "tigaB" },
  { id: "sampel", label: "Sampel", shortLabel: "Sampel", group: "sampel" },
];

export const isAlergiSasaranId = (id: string): boolean => id.startsWith("alergi_");

export const stripAlergiPrefix = (id: string): string => id.replace(/^alergi_/, "");

// 12 Kelompok Sasaran Kategori Diet/Alergi (mengambil jumlah dari kolom Diet/Alergi Tabel 2 PM)
export const ALERGI_KATEGORI_LIST: SasaranKategoriDef[] = SASARAN_KATEGORI_LIST.map((s) => ({
  id: `alergi_${s.id}`,
  label: `Alergi · ${s.label}`,
  shortLabel: `Alergi ${s.shortLabel}`,
  group: s.group,
  isAlergi: true,
}));

export const ALL_KATEGORI_WITH_ALERGI: SasaranKategoriDef[] = [
  ...SASARAN_KATEGORI_LIST,
  ...ALERGI_KATEGORI_LIST,
];

export const SEKOLAH_SASARAN_IDS = SASARAN_KATEGORI_LIST.filter((s) => s.group === "sekolah").map((s) => s.id);
export const TIGAB_SASARAN_IDS = SASARAN_KATEGORI_LIST.filter((s) => s.group === "tigaB").map((s) => s.id);
export const MPASI_SASARAN_IDS = SASARAN_KATEGORI_LIST.filter((s) => s.group === "mpAsi").map((s) => s.id);

export const DEFAULT_KECIL_SASARAN_IDS = [
  "tk_paud_lb",
  "sd_kelas_1_3",
  "anak_balita",
  "anak_balita_13_59",
  "balita_6_11",
];

export function resolveCategoryPorsiDefault(
  sId: string,
  kecilIds: string[] = DEFAULT_KECIL_SASARAN_IDS,
  besarIds?: string[]
): "besar" | "kecil" {
  const baseId = stripAlergiPrefix(sId);
  const inKecil = kecilIds.includes(baseId);
  const inBesar = besarIds ? besarIds.includes(baseId) : !DEFAULT_KECIL_SASARAN_IDS.includes(baseId);
  if (inKecil && !inBesar) return "kecil";
  if (inBesar && !inKecil) return "besar";
  if (DEFAULT_KECIL_SASARAN_IDS.includes(baseId)) return "kecil";
  return "besar";
}

/**
 * Resolves exact PM count from Tabel 2 Penerima Manfaat (`harianPM[day].sasaran`)
 * for both standard categories ("Tanpa Alergi") and Alergi categories (`alergi_<id>`).
 */
export function resolveSasaranPmFromTable2(
  sasaranList: KelompokSasaranPM[] | undefined,
  sId: string,
  porsi?: "besar" | "kecil",
  forceAlergi?: boolean,
  sharedPortionIds?: string[]
): number {
  if (!Array.isArray(sasaranList) || sasaranList.length === 0) return 0;
  const isAlergi = isAlergiSasaranId(sId);
  const baseId = stripAlergiPrefix(sId);
  const sasItem = sasaranList.find((item) => item.id === baseId);
  if (!sasItem) return 0;

  const isShared =
    baseId === "sampel" ||
    (Array.isArray(sharedPortionIds) && sharedPortionIds.includes(baseId));

  if (isAlergi) {
    if (porsi && isShared) {
      return porsi === "besar"
        ? Number(sasItem.alergiBesar) || 0
        : Number(sasItem.alergiKecil) || 0;
    }
    return (Number(sasItem.alergiKecil) || 0) + (Number(sasItem.alergiBesar) || 0);
  }

  if (forceAlergi) {
    const cAlergi =
      porsi && isShared
        ? porsi === "besar"
          ? Number(sasItem.alergiBesar) || 0
          : Number(sasItem.alergiKecil) || 0
        : (Number(sasItem.alergiKecil) || 0) + (Number(sasItem.alergiBesar) || 0);
    return cAlergi;
  }

  if (porsi && isShared) {
    return porsi === "besar"
      ? Number(sasItem.porsiBesar) || 0
      : Number(sasItem.porsiKecil) || 0;
  }
  return (Number(sasItem.porsiKecil) || 0) + (Number(sasItem.porsiBesar) || 0);
}

const hasAnyPmRowPositive = (sasaranList: KelompokSasaranPM[] | undefined): boolean =>
  Array.isArray(sasaranList) &&
  sasaranList.some(
    (s) =>
      (Number(s.porsiKecil) || 0) +
        (Number(s.porsiBesar) || 0) +
        (Number(s.alergiKecil) || 0) +
        (Number(s.alergiBesar) || 0) >
      0
  );

/**
 * Resolves the effective Tabel 2 sasaran list for a given planning day.
 * Uses the exact day if it has any inputted PM > 0; otherwise falls back to the
 * first populated day in `harianPM` (or `[]` when no PM has been inputted anywhere).
 */
export function resolveEffectivePmSasaranList(
  harianPM: HariPM[] | undefined,
  dayNum: number = 1
): KelompokSasaranPM[] {
  if (!Array.isArray(harianPM) || harianPM.length === 0) return [];
  const exact = harianPM.find((h) => h.hariKe === dayNum);
  if (exact && hasAnyPmRowPositive(exact.sasaran)) {
    return exact.sasaran;
  }
  const populatedDay = harianPM.find((h) => hasAnyPmRowPositive(h.sasaran));
  return populatedDay?.sasaran || [];
}

/**
 * Returns strictly the category definitions (Standar & Diet Alergi) whose
 * beneficiary count in Tabel 2 Penerima Manfaat (`sasaranList`) is > 0.
 */
export function getInputtedCategoriesFromPM(
  sasaranList: KelompokSasaranPM[] | undefined
): SasaranKategoriDef[] {
  if (!Array.isArray(sasaranList) || sasaranList.length === 0) return [];
  const rowMap = new Map<string, KelompokSasaranPM>();
  sasaranList.forEach((row) => {
    if (row && row.id) rowMap.set(row.id, row);
  });

  const stdResult: SasaranKategoriDef[] = [];
  const algResult: SasaranKategoriDef[] = [];
  const knownIds = new Set<string>();

  SASARAN_KATEGORI_LIST.forEach((def) => {
    knownIds.add(def.id);
    const row = rowMap.get(def.id);
    if (!row) return;
    const stdCount = (Number(row.porsiKecil) || 0) + (Number(row.porsiBesar) || 0);
    const algCount = (Number(row.alergiKecil) || 0) + (Number(row.alergiBesar) || 0);
    const label = row.label?.trim() || def.label;
    if (stdCount > 0) {
      stdResult.push({ ...def, label });
    }
    if (algCount > 0) {
      algResult.push({
        id: `alergi_${def.id}`,
        label: `Alergi · ${label}`,
        shortLabel: `Alergi ${def.shortLabel}`,
        group: def.group,
        isAlergi: true,
      });
    }
  });

  sasaranList.forEach((row) => {
    if (!row || !row.id || knownIds.has(row.id)) return;
    const stdCount = (Number(row.porsiKecil) || 0) + (Number(row.porsiBesar) || 0);
    const algCount = (Number(row.alergiKecil) || 0) + (Number(row.alergiBesar) || 0);
    const label = row.label?.trim() || row.id;
    if (stdCount > 0) {
      stdResult.push({
        id: row.id,
        label,
        shortLabel: label,
        group: "sekolah",
      });
    }
    if (algCount > 0) {
      algResult.push({
        id: `alergi_${row.id}`,
        label: `Alergi · ${label}`,
        shortLabel: `Alergi ${label}`,
        group: "sekolah",
        isAlergi: true,
      });
    }
  });

  return [...stdResult, ...algResult];
}

/**
 * Union of all Standar & Diet Alergi categories that have PM > 0 on at least one day.
 */
export function getInputtedCategoriesAcrossAllDaysPM(
  harianPM: HariPM[] | undefined
): SasaranKategoriDef[] {
  if (!Array.isArray(harianPM) || harianPM.length === 0) return [];
  const mergedMap = new Map<string, SasaranKategoriDef>();
  const stdList: SasaranKategoriDef[] = [];
  const algList: SasaranKategoriDef[] = [];

  harianPM.forEach((day) => {
    getInputtedCategoriesFromPM(day?.sasaran).forEach((cat) => {
      if (!mergedMap.has(cat.id)) {
        mergedMap.set(cat.id, cat);
        if (cat.isAlergi) algList.push(cat);
        else stdList.push(cat);
      }
    });
  });

  return [...stdList, ...algList];
}

/**
 * Union of base category definitions (`SASARAN_KATEGORI_LIST` + any custom rows)
 * that have any Standar or Alergi PM > 0 on at least one day in `harianPM`.
 */
export function getInputtedBaseCategoriesAcrossAllDaysPM(
  harianPM: HariPM[] | undefined
): SasaranKategoriDef[] {
  if (!Array.isArray(harianPM) || harianPM.length === 0) return [];
  const positiveBaseIds = new Set<string>();
  const labelMap = new Map<string, string>();

  harianPM.forEach((day) => {
    (day?.sasaran || []).forEach((row) => {
      if (!row || !row.id) return;
      const total =
        (Number(row.porsiKecil) || 0) +
        (Number(row.porsiBesar) || 0) +
        (Number(row.alergiKecil) || 0) +
        (Number(row.alergiBesar) || 0);
      if (total > 0) {
        positiveBaseIds.add(row.id);
        if (row.label?.trim() && !labelMap.has(row.id)) {
          labelMap.set(row.id, row.label.trim());
        }
      }
    });
  });

  const known = new Set<string>();
  const result: SasaranKategoriDef[] = [];
  SASARAN_KATEGORI_LIST.forEach((def) => {
    known.add(def.id);
    if (positiveBaseIds.has(def.id)) {
      result.push({ ...def, label: labelMap.get(def.id) || def.label });
    }
  });
  positiveBaseIds.forEach((id) => {
    if (!known.has(id)) {
      const label = labelMap.get(id) || id;
      result.push({ id, label, shortLabel: label, group: "sekolah" });
    }
  });

  return result;
}


export function getTodayLocalIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
    now.getDate()
  ).padStart(2, "0")}`;
}

export function getDefaultScheduleConfig(): MasterMenuScheduleConfig {
  const todayIso = getTodayLocalIso();
  return {
    durationType: "2_minggu",
    startDate: todayIso,
    calendarMonth: todayIso.slice(0, 7),
    workDaysPerWeek: 5,
  };
}

export const DEFAULT_SCHEDULE_CONFIG: MasterMenuScheduleConfig = getDefaultScheduleConfig();

export function createEmptyMenuItem(): MenuItem {
  return {
    namaMenu: "",
    karbohidrat: "",
    laukHewani: "",
    laukNabati: "",
    sayur: "",
    buah: "",
    susu: "",
    buahSusu: "",
  };
}

export interface ParsedCommaMenuComponents {
  karbohidrat: string;
  laukHewani: string;
  laukNabati: string;
  sayur: string;
  buah: string;
  susu: string;
  buahSusu: string;
}

/**
 * Splits a comma-separated menu string ("Nasi Putih, Ikan Goreng, Tahu Kecap, Sayur Asem, Semangka, Susu UHT")
 * sequentially into the 6 Master Menu component fields:
 * 0: Makanan Pokok (karbohidrat)
 * 1: Lauk Hewani (laukHewani)
 * 2: Lauk Nabati (laukNabati)
 * 3: Sayuran (sayur)
 * 4: Buah (buah)
 * 5+: Susu (susu)
 */
export function parseCommaMenuComponents(rawNamaMenu: string): ParsedCommaMenuComponents {
  const parts = (rawNamaMenu || "").split(",").map((p) => p.trim());
  const karbohidrat = parts[0] || "";
  const laukHewani = parts[1] || "";
  const laukNabati = parts[2] || "";
  const sayur = parts[3] || "";
  const buah = parts[4] || "";
  const susu =
    parts.length > 6
      ? parts
          .slice(5)
          .filter(Boolean)
          .join(", ")
      : parts[5] || "";
  const buahSusu = [buah, susu].filter(Boolean).join(" + ");
  return {
    karbohidrat,
    laukHewani,
    laukNabati,
    sayur,
    buah,
    susu,
    buahSusu,
  };
}

export function normalizeMenuItem(item?: Partial<MenuItem>): MenuItem {
  const base = createEmptyMenuItem();
  if (!item) return base;

  let karbohidrat = item.karbohidrat || "";
  let laukHewani = item.laukHewani || "";
  let laukNabati = item.laukNabati || "";
  let sayur = item.sayur || "";
  let buah = item.buah ?? "";
  let susu = item.susu ?? "";
  let rawBuahSusu = (item.buahSusu || "").trim();

  // Backfill buah / susu from legacy combined buahSusu if needed
  if (!buah && !susu && rawBuahSusu) {
    const parts = rawBuahSusu.split("+").map((p) => p.trim()).filter(Boolean);
    const susuParts: string[] = [];
    const buahParts: string[] = [];
    parts.forEach((p) => {
      if (/susu|asi|formula|uht/i.test(p)) {
        susuParts.push(p);
      } else {
        buahParts.push(p);
      }
    });
    buah = buahParts.join(" + ");
    susu = susuParts.join(" + ");
  }

  // If namaMenu already contains comma-separated segments and all 6 component fields are empty, auto-populate them
  const allComponentsEmpty =
    !karbohidrat.trim() &&
    !laukHewani.trim() &&
    !laukNabati.trim() &&
    !sayur.trim() &&
    !buah.trim() &&
    !susu.trim();
  if (allComponentsEmpty && (item.namaMenu || "").includes(",")) {
    const parsed = parseCommaMenuComponents(item.namaMenu || "");
    karbohidrat = parsed.karbohidrat;
    laukHewani = parsed.laukHewani;
    laukNabati = parsed.laukNabati;
    sayur = parsed.sayur;
    buah = parsed.buah;
    susu = parsed.susu;
    rawBuahSusu = parsed.buahSusu;
  }

  const combinedBuahSusu =
    rawBuahSusu || [buah.trim(), susu.trim()].filter(Boolean).join(" + ");

  return {
    namaMenu: item.namaMenu || "",
    karbohidrat,
    laukHewani,
    laukNabati,
    sayur,
    buah,
    susu,
    buahSusu: combinedBuahSusu,
    ...(Array.isArray(item.bahanList) && item.bahanList.length > 0
      ? { bahanList: item.bahanList }
      : {}),
  };
}

export function composeMenuName(item?: Partial<MenuItem>): string {
  if (!item) return "";
  const explicit = (item.namaMenu || "").trim();
  if (explicit) return explicit;

  const parts = [
    item.karbohidrat,
    item.laukHewani,
    item.laukNabati,
    item.sayur,
    item.buah,
    item.susu,
  ]
    .map((p) => (p || "").trim())
    .filter((p) => p && p !== "-");

  if (parts.length === 0 && item.buahSusu) {
    return item.buahSusu.trim();
  }
  return parts.join(" + ");
}

// Parse YYYY-MM-DD strictly in local time to prevent timezone date shifting
export function parseLocalDate(dateStr: string): Date | null {
  if (!dateStr) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (match) {
    const y = Number(match[1]);
    const m = Number(match[2]) - 1;
    const d = Number(match[3]);
    const dt = new Date(y, m, d);
    if (!isNaN(dt.getTime())) return dt;
  }
  const fallback = new Date(dateStr);
  return isNaN(fallback.getTime()) ? null : fallback;
}

export function toYyyyMmDd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatIndonesianDate(dateStr: string): string {
  if (!dateStr) return "";
  const d = parseLocalDate(dateStr);
  if (!d) return dateStr;
  const days = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jum'at", "Sabtu"];
  const months = [
    "Januari",
    "Februari",
    "Maret",
    "April",
    "Mei",
    "Juni",
    "Juli",
    "Agustus",
    "September",
    "Oktober",
    "November",
    "Desember",
  ];
  return `${days[d.getDay()]}, ${String(d.getDate()).padStart(2, "0")} ${months[d.getMonth()]} ${d.getFullYear()}`;
}

export function formatIndonesianMonthYear(ym: string): string {
  const m = /^(\d{4})-(\d{2})/.exec((ym || "").trim());
  if (!m) return ym;
  const months = [
    "Januari",
    "Februari",
    "Maret",
    "April",
    "Mei",
    "Juni",
    "Juli",
    "Agustus",
    "September",
    "Oktober",
    "November",
    "Desember",
  ];
  const monthIdx = Math.max(0, Math.min(11, Number(m[2]) - 1));
  return `${months[monthIdx]} ${m[1]}`;
}

export function isWorkDay(date: Date, workDaysPerWeek: 5 | 6 | 7): boolean {
  const dow = date.getDay(); // 0=Sun, 6=Sat
  if (workDaysPerWeek === 5) return dow !== 0 && dow !== 6;
  if (workDaysPerWeek === 6) return dow !== 0;
  return true;
}

export function generateBaseScheduleDates(config: MasterMenuScheduleConfig): string[] {
  const workDaysPerWeek = config.workDaysPerWeek || 5;

  if (config.durationType === "1_bulan") {
    const ym = config.calendarMonth || (config.startDate ? config.startDate.slice(0, 7) : "2026-11");
    const match = /^(\d{4})-(\d{2})/.exec(ym);
    if (!match) return [];
    const year = Number(match[1]);
    const monthIdx = Number(match[2]) - 1;
    const lastDay = new Date(year, monthIdx + 1, 0).getDate();
    const dates: string[] = [];
    for (let day = 1; day <= lastDay; day++) {
      const dt = new Date(year, monthIdx, day);
      if (isWorkDay(dt, workDaysPerWeek)) {
        dates.push(toYyyyMmDd(dt));
      }
    }
    return dates;
  }

  const startDt = parseLocalDate(config.startDate) || new Date();
  if (config.durationType === "1_hari") {
    return [toYyyyMmDd(startDt)];
  }

  const weekCountMap: Record<MasterMenuDurationType, number> = {
    "1_hari": 0,
    "1_minggu": 1,
    "2_minggu": 2,
    "3_minggu": 3,
    "4_minggu": 4,
    "1_bulan": 4,
  };
  const targetCount = weekCountMap[config.durationType] * workDaysPerWeek;
  const dates: string[] = [];
  const cursor = new Date(startDt.getFullYear(), startDt.getMonth(), startDt.getDate());
  let guard = 0;
  while (dates.length < targetCount && guard < 120) {
    if (isWorkDay(cursor, workDaysPerWeek)) {
      dates.push(toYyyyMmDd(cursor));
    }
    cursor.setDate(cursor.getDate() + 1);
    guard++;
  }
  return dates;
}

export function generateScheduleDates(config: MasterMenuScheduleConfig): string[] {
  const baseDates = generateBaseScheduleDates(config);
  const holidaySet = new Set(
    (config.holidayDates || [])
      .map((d) => (typeof d === "string" ? d.trim() : ""))
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
  );
  if (holidaySet.size === 0) return baseDates;
  const activeDates = baseDates.filter((d) => !holidaySet.has(d));
  return activeDates.length > 0 ? activeDates : baseDates;
}

export function computeNextPeriodStart(dates: string[], workDaysPerWeek: 5 | 6 | 7 = 5): string {
  if (!dates || dates.length === 0) return "";
  const last = parseLocalDate(dates[dates.length - 1]);
  if (!last) return "";
  const next = new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1);
  if (workDaysPerWeek < 7) {
    let guard = 0;
    while (next.getDay() !== 1 && guard < 8) {
      next.setDate(next.getDate() + 1);
      guard++;
    }
  }
  return toYyyyMmDd(next);
}

export interface MasterMenuWeekBlock {
  weekNumber: number;
  days: {
    dayIndex: number; // 0-based index across the whole period
    menuNumber: number; // 1-based MENU X
    dateStr: string;
  }[];
}

// Group planned dates into calendar week blocks (Monday-Sunday) so weeks align like Gambar 1
export function groupDatesIntoWeeks(dates: string[]): MasterMenuWeekBlock[] {
  if (!dates || dates.length === 0) return [];
  if (dates.length === 1) {
    return [{ weekNumber: 1, days: [{ dayIndex: 0, menuNumber: 1, dateStr: dates[0] }] }];
  }

  const blocks: MasterMenuWeekBlock[] = [];
  let currentBlock: MasterMenuWeekBlock | null = null;
  let lastWeekKey = "";

  dates.forEach((dateStr, idx) => {
    const dt = parseLocalDate(dateStr);
    if (!dt) {
      // Fallback chunking by 5
      const wIdx = Math.floor(idx / 5);
      if (!blocks[wIdx]) blocks[wIdx] = { weekNumber: wIdx + 1, days: [] };
      blocks[wIdx].days.push({ dayIndex: idx, menuNumber: idx + 1, dateStr });
      return;
    }

    // Compute Monday of the date's week as grouping key
    const dow = dt.getDay(); // 0=Sun..6=Sat
    const diffToMon = dow === 0 ? -6 : 1 - dow;
    const monday = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + diffToMon);
    const weekKey = toYyyyMmDd(monday);

    if (!currentBlock || weekKey !== lastWeekKey) {
      currentBlock = {
        weekNumber: blocks.length + 1,
        days: [],
      };
      blocks.push(currentBlock);
      lastWeekKey = weekKey;
    }

    currentBlock.days.push({
      dayIndex: idx,
      menuNumber: idx + 1,
      dateStr,
    });
  });

  return blocks;
}

export function buildCategoryLabelFromIds(sasaranIds: string[]): string {
  if (!sasaranIds || sasaranIds.length === 0) return "BELUM ADA KATEGORI";
  if (sasaranIds.length === ALL_KATEGORI_WITH_ALERGI.length) {
    return "SEMUA KATEGORI (STANDAR & ALERGI)";
  }
  if (
    sasaranIds.length === SASARAN_KATEGORI_LIST.length &&
    SASARAN_KATEGORI_LIST.every((s) => sasaranIds.includes(s.id))
  ) {
    return "SEMUA KATEGORI SASARAN";
  }
  if (
    sasaranIds.length === ALERGI_KATEGORI_LIST.length &&
    ALERGI_KATEGORI_LIST.every((s) => sasaranIds.includes(s.id))
  ) {
    return "SEMUA KATEGORI DIET ALERGI";
  }

  const selectedDefs = ALL_KATEGORI_WITH_ALERGI.filter((s) => sasaranIds.includes(s.id));
  if (selectedDefs.length === 0) return "KATEGORI KUSTOM";
  if (selectedDefs.length <= 3) {
    return selectedDefs.map((s) => s.shortLabel).join(", ");
  }
  return `${selectedDefs.slice(0, 2).map((s) => s.shortLabel).join(", ")} +${selectedDefs.length - 2} Lainnya`;
}

export function hasMenuItemContent(item?: Partial<MenuItem>): boolean {
  if (!item) return false;
  if (Array.isArray(item.bahanList) && item.bahanList.length > 0) return true;
  return [
    item.namaMenu,
    item.karbohidrat,
    item.laukHewani,
    item.laukNabati,
    item.sayur,
    item.buah,
    item.susu,
    item.buahSusu,
  ].some((v) => {
    const t = (v || "").trim();
    return Boolean(t && t !== "-");
  });
}

export function resolvePlannedDates(
  profileDates?: string[],
  scheduleConfig?: MasterMenuScheduleConfig
): string[] {
  const holidaySet = new Set(
    (scheduleConfig?.holidayDates || [])
      .map((d) => (typeof d === "string" ? d.trim() : ""))
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
  );

  const filterHolidays = (list: string[]): string[] => {
    if (holidaySet.size === 0) return list;
    const filtered = list.filter((d) => !holidaySet.has(d));
    return filtered.length > 0 ? filtered : list;
  };

  const cleanSchedule = (scheduleConfig?.periodeDates || [])
    .map((d) => (typeof d === "string" ? d.trim() : ""))
    .filter((d) => /^\d{4}-\d{2}-\d{2}/.test(d));
  if (cleanSchedule.length > 0) return filterHolidays(cleanSchedule);

  const cleanProfile = (profileDates || [])
    .map((d) => (typeof d === "string" ? d.trim() : ""))
    .filter((d) => /^\d{4}-\d{2}-\d{2}/.test(d));
  if (cleanProfile.length > 0) return filterHolidays(cleanProfile);

  if (scheduleConfig) return generateScheduleDates(scheduleConfig);
  return [];
}

export function resizeMenuDays(days: MenuItem[], targetCount: number): MenuItem[] {
  const safeCount = Math.max(1, targetCount);
  const result: MenuItem[] = [];
  for (let i = 0; i < safeCount; i++) {
    result.push(normalizeMenuItem(days[i]));
  }
  return result;
}

export function ensureMasterMenuPlans(menu: MasterMenu, defaultDates?: string[]): MasterMenu {
  const fallbackConfig = getDefaultScheduleConfig();
  const cleanDefaultDates = (defaultDates || [])
    .map((d) => (typeof d === "string" ? d.trim() : ""))
    .filter((d) => /^\d{4}-\d{2}-\d{2}/.test(d));

  const existingConfig = menu.scheduleConfig || {
    ...fallbackConfig,
    startDate: cleanDefaultDates[0] || fallbackConfig.startDate,
    calendarMonth: (cleanDefaultDates[0] || fallbackConfig.startDate).slice(0, 7),
    durationType:
      cleanDefaultDates.length === 1
        ? "1_hari"
        : cleanDefaultDates.length > 0 && cleanDefaultDates.length <= 7
          ? "1_minggu"
          : cleanDefaultDates.length > 0 && cleanDefaultDates.length <= 14
            ? "2_minggu"
            : cleanDefaultDates.length > 0 && cleanDefaultDates.length <= 21
              ? "3_minggu"
              : "4_minggu",
    periodeDates: cleanDefaultDates.length > 0 ? [...cleanDefaultDates] : undefined,
  };

  const resolvedDates = resolvePlannedDates(cleanDefaultDates, existingConfig);
  const dayCount = Math.max(resolvedDates.length, 10);

  const normalizePlanWithDates = (p: MasterMenuPlan): MasterMenuPlan => {
    const nextDaysByDate: Record<string, MenuItem> = {};
    if (p.daysByDate) {
      Object.keys(p.daysByDate).forEach((k) => {
        const norm = normalizeMenuItem(p.daysByDate![k]);
        if (hasMenuItemContent(norm)) {
          nextDaysByDate[k] = norm;
        }
      });
    }

    const rawDays = (p.days || []).map((d) => normalizeMenuItem(d));
    resolvedDates.forEach((dStr, idx) => {
      if (!/^\d{4}-\d{2}-\d{2}/.test(dStr)) return;
      const slotItem = rawDays[idx];
      if (hasMenuItemContent(slotItem) && !nextDaysByDate[dStr]) {
        nextDaysByDate[dStr] = slotItem;
      } else if (!hasMenuItemContent(slotItem) && nextDaysByDate[dStr] && !p.daysByDate) {
        rawDays[idx] = normalizeMenuItem(nextDaysByDate[dStr]);
      }
    });

    return {
      ...p,
      sasaranIds: Array.isArray(p.sasaranIds)
        ? p.sasaranIds.filter((id): id is string => typeof id === "string")
        : [],
      sasaranIdsByDate: p.sasaranIdsByDate ? { ...p.sasaranIdsByDate } : undefined,
      daysByDate: Object.keys(nextDaysByDate).length > 0 ? nextDaysByDate : p.daysByDate,
      days: rawDays,
    };
  };

  if (menu.plans && menu.plans.length > 0) {
    const normalizedPlans = menu.plans.map(normalizePlanWithDates);
    return {
      ...menu,
      scheduleConfig: { ...existingConfig, periodeDates: resolvedDates },
      plans: normalizedPlans,
      activePlanId: menu.activePlanId || normalizedPlans[0].id,
    };
  }

  const plans: MasterMenuPlan[] = [
    {
      id: "plan_sekolah_standar",
      title: "Usia Sekolah & Pendidik",
      sasaranIds: [...SEKOLAH_SASARAN_IDS],
      dietType: "Standar",
      days: resizeMenuDays(menu.usiaSekolah || [], dayCount),
    },
    {
      id: "plan_tigab_standar",
      title: "3B (Balita, Bumil & Busui)",
      sasaranIds: ["anak_balita", "anak_balita_13_59", "ibu_hamil", "ibu_menyusui"],
      dietType: "Standar",
      days: resizeMenuDays(menu.tigaB || [], dayCount),
    },
    {
      id: "plan_mpasi",
      title: "Balita 6-11 Bulan (MP-ASI)",
      sasaranIds: ["balita_6_11"],
      dietType: "MP-ASI",
      days: resizeMenuDays(menu.mpAsi || [], dayCount),
    },
    {
      id: "plan_sekolah_alergi",
      title: "Usia Sekolah (Diet Alergi)",
      sasaranIds: [...SEKOLAH_SASARAN_IDS],
      dietType: "Alergi",
      days: resizeMenuDays(menu.usiaSekolahAlergi || [], dayCount),
    },
  ].map(normalizePlanWithDates);

  return {
    ...menu,
    scheduleConfig: { ...existingConfig, periodeDates: resolvedDates },
    plans,
    activePlanId: plans[0].id,
  };
}

export function remapMasterMenuToDates(
  menu: MasterMenu,
  prevDates: string[],
  nextDates: string[],
  nextScheduleConfig?: Partial<MasterMenuScheduleConfig>
): MasterMenu {
  const ensured = ensureMasterMenuPlans(menu, prevDates);
  const cleanPrev = prevDates.map((d) => (typeof d === "string" ? d.trim() : ""));
  const cleanNext = nextDates.map((d) => (typeof d === "string" ? d.trim() : ""));
  const targetCount = Math.max(cleanNext.length, 1);

  const updatedPlans = (ensured.plans || []).map((plan) => {
    const nextDaysByDate: Record<string, MenuItem> = {};
    if (plan.daysByDate) {
      Object.keys(plan.daysByDate).forEach((k) => {
        const norm = normalizeMenuItem(plan.daysByDate![k]);
        if (hasMenuItemContent(norm)) {
          nextDaysByDate[k] = norm;
        }
      });
    }

    // Snapshot every slot from cleanPrev onto its date key before remapping
    cleanPrev.forEach((dKey, idx) => {
      if (!/^\d{4}-\d{2}-\d{2}/.test(dKey)) return;
      const item = normalizeMenuItem(plan.days?.[idx]);
      if (hasMenuItemContent(item)) {
        nextDaysByDate[dKey] = item;
      } else {
        delete nextDaysByDate[dKey];
      }
    });

    // Rebuild days aligned strictly with cleanNext dates
    const rebuiltDays: MenuItem[] = [];
    for (let i = 0; i < targetCount; i++) {
      const targetDate = cleanNext[i] || "";
      if (/^\d{4}-\d{2}-\d{2}/.test(targetDate) && nextDaysByDate[targetDate]) {
        rebuiltDays.push(normalizeMenuItem(nextDaysByDate[targetDate]));
      } else {
        rebuiltDays.push(createEmptyMenuItem());
      }
    }

    return {
      ...plan,
      daysByDate: nextDaysByDate,
      days: rebuiltDays,
    };
  });

  const baseConfig = ensured.scheduleConfig || getDefaultScheduleConfig();
  return syncMasterMenuToLegacy({
    ...ensured,
    scheduleConfig: {
      ...baseConfig,
      ...(nextScheduleConfig || {}),
      periodeDates: [...cleanNext],
    },
    plans: updatedPlans,
  });
}

// Keep legacy arrays synchronized from the modern multi-category plans
export function syncMasterMenuToLegacy(menu: MasterMenu): MasterMenu {
  const plans = Array.isArray(menu.plans) ? menu.plans.filter(Boolean) : [];
  if (plans.length === 0) return menu;

  const getIds = (p: MasterMenuPlan): string[] =>
    Array.isArray(p.sasaranIds) ? p.sasaranIds : [];

  const findPlanFor = (sasaranSubset: string[], diet: MasterMenuDietType): MasterMenuPlan | undefined => {
    return (
      plans.find(
        (p) =>
          p.dietType === diet &&
          getIds(p).some((id) => sasaranSubset.includes(stripAlergiPrefix(id)))
      ) ||
      (diet === "Alergi"
        ? plans.find((p) =>
            getIds(p).some(
              (id) => isAlergiSasaranId(id) && sasaranSubset.includes(stripAlergiPrefix(id))
            )
          )
        : undefined) ||
      plans.find((p) => getIds(p).some((id) => sasaranSubset.includes(stripAlergiPrefix(id))))
    );
  };

  const sekolahStd = findPlanFor(SEKOLAH_SASARAN_IDS, "Standar");
  const tigaBStd = findPlanFor(["anak_balita", "anak_balita_13_59", "ibu_hamil", "ibu_menyusui"], "Standar");
  const mpAsiStd = findPlanFor(MPASI_SASARAN_IDS, "MP-ASI") || findPlanFor(MPASI_SASARAN_IDS, "Standar");
  const sekolahAlg = findPlanFor(SEKOLAH_SASARAN_IDS, "Alergi");
  const tigaBAlg = findPlanFor(["anak_balita", "anak_balita_13_59", "ibu_hamil", "ibu_menyusui"], "Alergi");
  const mpAsiAlg = findPlanFor(MPASI_SASARAN_IDS, "Alergi");

  const normalizeDays = (arr: MenuItem[] | undefined, fallback: MenuItem[]): MenuItem[] => {
    const src = arr && arr.length > 0 ? arr : fallback;
    return src.map((d) => {
      const norm = normalizeMenuItem(d);
      return {
        ...norm,
        namaMenu: composeMenuName(norm),
      };
    });
  };

  return {
    ...menu,
    usiaSekolah: normalizeDays(sekolahStd?.days, menu.usiaSekolah || []),
    tigaB: normalizeDays(tigaBStd?.days, menu.tigaB || []),
    mpAsi: normalizeDays(mpAsiStd?.days, menu.mpAsi || []),
    usiaSekolahAlergi: normalizeDays(sekolahAlg?.days, menu.usiaSekolahAlergi || []),
    tigaBAlergi: normalizeDays(tigaBAlg?.days, menu.tigaBAlergi || []),
    mpAsiAlergi: normalizeDays(mpAsiAlg?.days, menu.mpAsiAlergi || []),
  };
}

export const SCHEDULE_DURATION_OPTIONS: {
  value: MasterMenuDurationType;
  label: string;
  hint: string;
}[] = [
  { value: "1_minggu", label: "1 Minggu", hint: "1 Pekan" },
  { value: "2_minggu", label: "2 Minggu", hint: "2 Pekan" },
  { value: "3_minggu", label: "3 Minggu", hint: "3 Pekan" },
  { value: "4_minggu", label: "4 Minggu", hint: "4 Pekan" },
  { value: "1_bulan", label: "1 Bulan Penuh", hint: "Maks. 1 Bulan" },
];

/**
 * Automatically determines which 1-based planning day index (1..dates.length)
 * corresponds to today's active running date ("sedang berada di perencanaan").
 */
export function findCurrentPlanningDay(
  dates: string[] | undefined,
  referenceIso?: string
): number {
  if (!Array.isArray(dates) || dates.length === 0) return 1;
  const target = referenceIso && /^\d{4}-\d{2}-\d{2}$/.test(referenceIso)
    ? referenceIso
    : getTodayLocalIso();

  const exactIdx = dates.findIndex((d) => d === target);
  if (exactIdx >= 0) return exactIdx + 1;

  const valid = dates
    .map((d, idx) => ({ d, day: idx + 1 }))
    .filter((item) => /^\d{4}-\d{2}-\d{2}$/.test(item.d));
  if (valid.length === 0) return 1;

  if (target <= valid[0].d) return valid[0].day;
  if (target >= valid[valid.length - 1].d) return valid[valid.length - 1].day;

  const upcoming = valid.find((item) => item.d >= target);
  return upcoming ? upcoming.day : 1;
}

export function getDurationBadgeLabel(durationType: MasterMenuDurationType, totalDays: number): string {
  switch (durationType) {
    case "1_hari":
      return "1 HARI";
    case "1_minggu":
      return `${totalDays} HARI (1 MINGGU)`;
    case "2_minggu":
      return `${totalDays} HARI (2 MINGGU)`;
    case "3_minggu":
      return `${totalDays} HARI (3 MINGGU)`;
    case "4_minggu":
      return `${totalDays} HARI`;
    case "1_bulan":
      return `${totalDays} HARI (1 BULAN PENUH)`;
    default:
      return `${totalDays} HARI`;
  }
}

export function getDateLockKey(dates: string[] | undefined, dayNum: number): string {
  const raw = dates?.[dayNum - 1]?.trim();
  return raw && raw.length > 0 ? raw : `day_${dayNum}`;
}

export function isDateLockedInList(
  lockedKeys: string[] | undefined,
  dates: string[] | undefined,
  dayNum: number
): boolean {
  if (!Array.isArray(lockedKeys) || lockedKeys.length === 0) return false;
  const key = getDateLockKey(dates, dayNum);
  return lockedKeys.includes(key) || lockedKeys.includes(`day_${dayNum}`);
}

export function getPlanSasaranIdsForDate(
  plan: MasterMenuPlan | undefined,
  dates: string[] | undefined,
  dayNum: number
): string[] {
  if (!plan) return [];
  const key = getDateLockKey(dates, dayNum);
  const byDate = plan.sasaranIdsByDate;
  if (byDate) {
    if (Array.isArray(byDate[key])) return byDate[key];
    const fallbackDayKey = `day_${dayNum}`;
    if (Array.isArray(byDate[fallbackDayKey])) return byDate[fallbackDayKey];
  }
  return Array.isArray(plan.sasaranIds) ? plan.sasaranIds : [];
}

export function snapshotLockedPlanDates(
  plan: MasterMenuPlan,
  dates: string[] | undefined,
  totalDays: number,
  lockedKeys?: string[]
): Record<string, string[]> {
  const nextMap: Record<string, string[]> = { ...(plan.sasaranIdsByDate || {}) };
  if (Array.isArray(lockedKeys) && lockedKeys.length > 0) {
    for (let d = 1; d <= Math.max(1, totalDays); d++) {
      if (isDateLockedInList(lockedKeys, dates, d)) {
        const key = getDateLockKey(dates, d);
        if (!Array.isArray(nextMap[key])) {
          nextMap[key] = [...getPlanSasaranIdsForDate(plan, dates, d)];
        }
      }
    }
  }
  return nextMap;
}

export function setPlanSasaranIdsForDate(
  plan: MasterMenuPlan,
  dates: string[] | undefined,
  dayNum: number,
  nextIds: string[],
  totalDays = 31,
  lockedKeys?: string[]
): MasterMenuPlan {
  if (isDateLockedInList(lockedKeys, dates, dayNum)) {
    return plan;
  }
  const nextMap = snapshotLockedPlanDates(plan, dates, totalDays, lockedKeys);
  const key = getDateLockKey(dates, dayNum);
  nextMap[key] = [...nextIds];
  return {
    ...plan,
    sasaranIdsByDate: nextMap,
  };
}

export function applyPlanSasaranIdsToAllUnlockedDates(
  plans: MasterMenuPlan[],
  dates: string[] | undefined,
  sourceDayNum: number,
  totalDays: number,
  lockedKeys?: string[]
): { plans: MasterMenuPlan[]; appliedDaysCount: number; skippedLockedCount: number } {
  const safeTotal = Math.max(1, totalDays);
  let appliedDaysCount = 0;
  let skippedLockedCount = 0;

  for (let d = 1; d <= safeTotal; d++) {
    if (isDateLockedInList(lockedKeys, dates, d)) {
      skippedLockedCount++;
    } else {
      appliedDaysCount++;
    }
  }

  const nextPlans = plans.map((plan) => {
    const sourceIds = [...getPlanSasaranIdsForDate(plan, dates, sourceDayNum)];
    const nextMap = snapshotLockedPlanDates(plan, dates, safeTotal, lockedKeys);

    for (let d = 1; d <= safeTotal; d++) {
      if (!isDateLockedInList(lockedKeys, dates, d)) {
        const key = getDateLockKey(dates, d);
        nextMap[key] = [...sourceIds];
      }
    }

    return {
      ...plan,
      sasaranIds: [...sourceIds],
      sasaranIdsByDate: nextMap,
    };
  });

  return { plans: nextPlans, appliedDaysCount, skippedLockedCount };
}

// ============================================================================
// CENTRALIZED ACTIVE PERIOD DATE VALIDATION (GLOBAL SCHEDULE CONTROL BAR)
// ============================================================================

const MONTH_TOKEN_MAP: Record<string, number> = {
  jan: 1,
  januari: 1,
  january: 1,
  feb: 2,
  februari: 2,
  february: 2,
  peb: 2,
  pebruari: 2,
  mar: 3,
  maret: 3,
  march: 3,
  apr: 4,
  april: 4,
  mei: 5,
  may: 5,
  jun: 6,
  juni: 6,
  june: 6,
  jul: 7,
  juli: 7,
  july: 7,
  agu: 8,
  ags: 8,
  agustus: 8,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  okt: 10,
  oktober: 10,
  oct: 10,
  october: 10,
  nov: 11,
  nop: 11,
  november: 11,
  nopember: 11,
  des: 12,
  desember: 12,
  dec: 12,
  december: 12,
};

function buildVerifiedIsoDate(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return null;
  }
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const dt = new Date(year, month - 1, day);
  if (
    dt.getFullYear() !== year ||
    dt.getMonth() !== month - 1 ||
    dt.getDate() !== day
  ) {
    return null;
  }
  return toYyyyMmDd(dt);
}

/**
 * Parses common manual date strings into canonical `YYYY-MM-DD`:
 * - ISO: `2026-12-01`
 * - ID/numeric slash or dash: `01/12/2026`, `1/12/2026`, `01-12-2026`
 * - Indonesian text (with/without weekday): `Selasa, 01 Desember 2026`, `01 Des 2026`
 */
export function parseFlexibleDateInput(raw: string): string | null {
  const cleaned = (raw || "").trim();
  if (!cleaned) return null;

  // 1. YYYY-MM-DD (or YYYY/MM/DD)
  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(cleaned);
  if (isoMatch) {
    return buildVerifiedIsoDate(
      Number(isoMatch[1]),
      Number(isoMatch[2]),
      Number(isoMatch[3])
    );
  }

  // 2. DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(cleaned);
  if (dmyMatch) {
    return buildVerifiedIsoDate(
      Number(dmyMatch[3]),
      Number(dmyMatch[2]),
      Number(dmyMatch[1])
    );
  }

  // 3. Indonesian / English month text, optionally prefixed by weekday + comma
  const withoutWeekday = cleaned
    .replace(/^[A-Za-z'\u2019.\-\s]+,\s*/, "")
    .trim();
  const textMatch = /^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/.exec(withoutWeekday);
  if (textMatch) {
    const day = Number(textMatch[1]);
    const monthToken = textMatch[2].toLowerCase();
    const year = Number(textMatch[3]);
    const monthNum =
      MONTH_TOKEN_MAP[monthToken] ?? MONTH_TOKEN_MAP[monthToken.slice(0, 3)];
    if (monthNum) {
      return buildVerifiedIsoDate(year, monthNum, day);
    }
  }

  return null;
}

export function addDaysToIso(isoDate: string, daysToAdd: number): string {
  const dt = parseLocalDate(isoDate);
  if (!dt) return isoDate;
  const next = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + daysToAdd);
  return toYyyyMmDd(next);
}

export interface ActiveScheduleBounds {
  minDate: string;
  maxDate: string;
  minMonth: string;
  maxMonth: string;
  validDateSet: Set<string>;
  activeMonthsSet: Set<string>;
  periodLabel: string;
  totalDays: number;
}

export function getActiveScheduleBounds(
  plannedDates?: string[],
  scheduleConfig?: MasterMenuScheduleConfig
): ActiveScheduleBounds {
  const rawList =
    Array.isArray(plannedDates) && plannedDates.length > 0
      ? plannedDates
      : scheduleConfig
        ? generateScheduleDates(scheduleConfig)
        : [];

  const validDates = rawList
    .map((d) => (typeof d === "string" ? parseFlexibleDateInput(d) || "" : ""))
    .filter((d): d is string => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();

  const fallbackDate =
    (scheduleConfig?.startDate && parseFlexibleDateInput(scheduleConfig.startDate)) ||
    getTodayLocalIso();

  const minDate = validDates[0] || fallbackDate;
  const maxDate = validDates[validDates.length - 1] || minDate;
  const minMonth = minDate.slice(0, 7);
  const maxMonth = maxDate.slice(0, 7);

  const activeMonthsSet = new Set<string>([minMonth, maxMonth]);
  validDates.forEach((d) => activeMonthsSet.add(d.slice(0, 7)));

  const periodLabel =
    minDate === maxDate
      ? formatIndonesianDate(minDate)
      : `${formatIndonesianDate(minDate)} s.d. ${formatIndonesianDate(maxDate)}`;

  return {
    minDate,
    maxDate,
    minMonth,
    maxMonth,
    validDateSet: new Set(validDates),
    activeMonthsSet,
    periodLabel,
    totalDays: validDates.length || rawList.length,
  };
}

export interface DatePeriodValidationResult {
  valid: boolean;
  isoDate: string | null;
  error?: string;
}

export function validateDateAgainstActivePeriod(
  rawInput: string,
  plannedDates?: string[],
  scheduleConfig?: MasterMenuScheduleConfig,
  options?: {
    allowEmpty?: boolean;
    extraMaxDays?: number;
    minOverrideIso?: string | null;
    fieldLabel?: string;
  }
): DatePeriodValidationResult {
  const fieldLabel = options?.fieldLabel || "Tanggal";
  const trimmed = (rawInput || "").trim();

  if (!trimmed) {
    if (options?.allowEmpty) {
      return { valid: true, isoDate: null };
    }
    return {
      valid: false,
      isoDate: null,
      error: `${fieldLabel} tidak boleh kosong.`,
    };
  }

  const isoDate = parseFlexibleDateInput(trimmed);
  if (!isoDate) {
    return {
      valid: false,
      isoDate: null,
      error: `Format ${fieldLabel} "${trimmed}" tidak valid. Gunakan format tanggal kalender yang valid (mis. DD/MM/YYYY, YYYY-MM-DD, atau 01 Desember 2026).`,
    };
  }

  const bounds = getActiveScheduleBounds(plannedDates, scheduleConfig);
  const effectiveMax =
    options?.extraMaxDays && options.extraMaxDays > 0
      ? addDaysToIso(bounds.maxDate, options.extraMaxDays)
      : bounds.maxDate;

  if (isoDate < bounds.minDate || isoDate > effectiveMax) {
    const maxDisplay =
      options?.extraMaxDays && options.extraMaxDays > 0
        ? `${formatIndonesianDate(bounds.minDate)} s.d. ${formatIndonesianDate(effectiveMax)}`
        : bounds.periodLabel;
    return {
      valid: false,
      isoDate,
      error: `${fieldLabel} (${formatIndonesianDate(isoDate)}) berada di luar periode perencanaan aktif Global Schedule Control Bar (${maxDisplay}).`,
    };
  }

  if (options?.minOverrideIso && isoDate < options.minOverrideIso) {
    return {
      valid: false,
      isoDate,
      error: `${fieldLabel} (${formatIndonesianDate(isoDate)}) tidak boleh lebih awal dari tanggal masuk (${formatIndonesianDate(options.minOverrideIso)}).`,
    };
  }

  if (
    !options?.extraMaxDays &&
    Array.isArray(scheduleConfig?.holidayDates) &&
    scheduleConfig.holidayDates.includes(isoDate)
  ) {
    return {
      valid: false,
      isoDate,
      error: `${fieldLabel} (${formatIndonesianDate(isoDate)}) ditandai LIBUR pada Konfirmasi Tanggal.`,
    };
  }

  return { valid: true, isoDate };
}

export function validateMonthAgainstActivePeriod(
  monthInput: string,
  plannedDates?: string[],
  scheduleConfig?: MasterMenuScheduleConfig,
  fieldLabel = "Bulan Aktif"
): { valid: boolean; month: string | null; error?: string } {
  const trimmed = (monthInput || "").trim();
  const match = /^(\d{4})-(\d{2})$/.exec(trimmed);
  if (!match) {
    return {
      valid: false,
      month: null,
      error: `Format ${fieldLabel} tidak valid.`,
    };
  }
  const mNum = Number(match[2]);
  if (mNum < 1 || mNum > 12) {
    return {
      valid: false,
      month: null,
      error: `${fieldLabel} tidak valid.`,
    };
  }

  const bounds = getActiveScheduleBounds(plannedDates, scheduleConfig);
  if (trimmed < bounds.minMonth || trimmed > bounds.maxMonth) {
    return {
      valid: false,
      month: trimmed,
      error: `${fieldLabel} (${formatIndonesianMonthYear(trimmed)}) berada di luar periode perencanaan aktif Global Schedule Control Bar (${bounds.periodLabel}).`,
    };
  }

  return { valid: true, month: trimmed };
}


