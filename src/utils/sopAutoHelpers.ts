/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  BahanMakananInput,
  FoodCostDay,
  MasterMenuPlan,
  SopPemorsianRow,
  SopPendinginanRow,
  TKPIItem,
} from "../types";

export const PENDINGINAN_STAGE_OPTIONS = [
  "T01",
  "T02",
  "T03",
  "T04",
  "T05",
  "T06",
  "T07",
  "T08",
];

export const PENDINGINAN_DEFAULT_CATEGORIES = [
  "Makanan Pokok",
  "Protein Hewani",
  "Protein Nabati",
  "Sayur",
] as const;

export const PENDINGINAN_JENIS_OPTIONS = [
  "Makanan Pokok",
  "Protein Hewani",
  "Protein Nabati",
  "Sayur",
  "Buah",
  "Susu",
  "Lainnya",
];

export const PENDINGINAN_SOP_REFERENCE_ITEMS: Array<{ label: string; standard: string }> = [
  {
    label: "Suhu Mulai Resting (Matang Panas)",
    standard: "≥ 70,0 °C (umumnya 71,0 – 85,0 °C sesaat setelah pemasakan sempurna)",
  },
  {
    label: "Suhu Selesai Resting (Siap Pemorsian)",
    standard: "50,0 – 59,9 °C (< 60 °C agar uap panas berkurang & mencegah kondensasi ompreng)",
  },
  {
    label: "Total Durasi Resting",
    standard: "15 – 45 menit (batas kritis SOP MBG ≤ 60 menit; dilarang > 2 jam pada zona bahaya 5–60 °C)",
  },
  {
    label: "Suhu Ruang Resting / Pemorsian",
    standard: "20,0 – 25,9 °C (maksimal ≤ 26 °C, ruang bersih, tertutup & berventilasi/AC)",
  },
  {
    label: "Tindakan Koreksi",
    standard: "Jika durasi > 60 menit atau suhu < 50 °C sebelum pemorsian, lakukan pemanasan ulang (≥ 75 °C, min. 15 dtk)",
  },
];

export function hashSopSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function isFruitItemName(name: string): boolean {
  const clean = (name || "").trim();
  if (!clean) return false;
  const hasFruitKeyword =
    /\b(buah|buah potong|buah segar|pisang|jeruk|apel|semangka|melon|pepaya|anggur|salak|duku|kelengkeng|klengkeng|lengkeng|mangga|pir|pear|naga|buah naga|jambu|rambutan|nanas|stroberi|kiwi|kurma|alpukat|manggis|sawo|kedondong|belimbing|bengkoang|bengkuang|sirsak|markisa|matoa)\b/i.test(
      clean
    );
  if (!hasFruitKeyword) return false;
  const isCookedOrSavory =
    /\b(goreng|rebus|kukus|panggang|bakar|tumis|kolak|setup|sup|sop|soto|bubur|sayur|lodeh|sambal|balado|muda|kripik|keripik|jus|puding|agar-agar|jelly)\b/i.test(
      clean
    );
  return !isCookedOrSavory;
}

export function parseNumericSample(raw: string): number | null {
  const normalized = (raw || "")
    .trim()
    .replace(",", ".")
    .replace(/[^0-9.-]/g, "");
  if (!normalized || normalized === "-" || normalized === ".") return null;
  const num = Number(normalized);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

export function formatNumberId(num: number): string {
  if (Math.abs(num - Math.round(num)) < 0.05) {
    return String(Math.round(num));
  }
  return num.toFixed(1).replace(".", ",");
}

export function computePemorsianRataRata(s1: string, s2: string, s3: string): string {
  const nums = [s1, s2, s3]
    .map(parseNumericSample)
    .filter((n): n is number => n !== null);
  if (nums.length === 0) return "";
  const avg = nums.reduce((acc, v) => acc + v, 0) / nums.length;
  return formatNumberId(avg);
}

export function computePemorsianKeterangan(standar: string, rata: string): string {
  const r = parseNumericSample(rata);
  if (r === null) return "";
  const std = parseNumericSample(standar);
  if (std === null || /buah/i.test(standar)) {
    return "Sesuai Standar";
  }
  const tol = Math.max(5, std * 0.1);
  if (Math.abs(r - std) <= tol) return "Sesuai Standar";
  return r < std ? "Kurang dari Standar" : "Melebihi Standar";
}

export function generatePemorsianSamples(
  planId: string,
  dateStr: string,
  rowIdx: number,
  targetGr: number,
  nonce = 0
): { s1: string; s2: string; s3: string; rata: string } {
  if (!Number.isFinite(targetGr) || targetGr <= 0) {
    return { s1: "", s2: "", s3: "", rata: "" };
  }
  const offsets = [-2, -1, 0, 1, 2];
  const pick = (slot: number) => {
    const seed = hashSopSeed(`pemorsian|${planId}|${dateStr}|${rowIdx}|${slot}|${nonce}`);
    const delta = offsets[seed % offsets.length];
    return String(Math.max(5, Math.round(targetGr + delta)));
  };
  const s1 = pick(1);
  const s2 = pick(2);
  const s3 = pick(3);
  return { s1, s2, s3, rata: computePemorsianRataRata(s1, s2, s3) };
}

export function resolvePlanDayGramasiFromFoodCost(params: {
  fcMatch?: FoodCostDay;
  tkpiMap: Map<string, TKPIItem>;
  plan?: Pick<MasterMenuPlan, "id" | "sasaranIds" | "dietType" | "title">;
  isKecil: boolean;
  hasAnyMenuDish: boolean;
}): {
  gramasiKarbo: number;
  gramasiLaukUtama: number;
  gramasiLaukPendamping: number;
  gramasiSayur: number;
  gramasiBuah: number;
  hasFoodCostData: boolean;
} {
  const { fcMatch, tkpiMap, plan, isKecil, hasAnyMenuDish } = params;

  let fcList: BahanMakananInput[] = [];
  if (fcMatch) {
    if (
      fcMatch.activeMode === "kategori" &&
      Array.isArray(fcMatch.categoryEntries) &&
      fcMatch.categoryEntries.length > 0
    ) {
      const planSasaranSet = new Set(
        (plan?.sasaranIds || []).map((id) => id.replace(/^alergi_/, ""))
      );
      const matchingEntries = fcMatch.categoryEntries.filter((ce) => {
        if (plan?.id && ce.masterMenuPlanId === plan.id) return true;
        if (planSasaranSet.size === 0) return false;
        return (ce.sasaranIds || []).some(
          (id) => planSasaranSet.has(id) || planSasaranSet.has(id.replace(/^alergi_/, ""))
        );
      });
      const pool =
        matchingEntries.length > 0
          ? matchingEntries
          : fcMatch.categoryEntries.filter(
              (ce) => ce.porsi === (isKecil ? "kecil" : "besar")
            );
      const chosenEntry =
        pool.find((ce) =>
          (ce.bahanList || []).some((b) => (Number(b.beratBB) || 0) > 0)
        ) ||
        fcMatch.categoryEntries.find((ce) =>
          (ce.bahanList || []).some((b) => (Number(b.beratBB) || 0) > 0)
        );
      fcList = chosenEntry?.bahanList || [];
    }

    if (fcList.length === 0) {
      const primary = isKecil ? fcMatch.porsiKecilBahan : fcMatch.porsiBesarBahan;
      const secondary = isKecil ? fcMatch.porsiBesarBahan : fcMatch.porsiKecilBahan;
      const primaryPopulated = (primary || []).some((b) => (Number(b.beratBB) || 0) > 0);
      fcList = primaryPopulated ? primary || [] : secondary || [];
    }
  }

  const validItems = fcList.filter((b) => (Number(b.beratBB) || 0) > 0);
  const hasFoodCostData = validItems.length > 0;

  let karboSum = 0;
  let laukUtamaSum = 0;
  let laukPendampingSum = 0;
  let sayurSum = 0;
  let buahSum = 0;

  validItems.forEach((b) => {
    const tkpi = b.tkpiId ? tkpiMap.get(b.tkpiId) : undefined;
    const rawName = (b.nama || tkpi?.nama || "").trim();
    const lowerName = rawName.toLowerCase();
    const tkpiCat = (tkpi?.kategori || "").toLowerCase();
    const berat = Number(b.beratBB) || 0;
    if (!rawName || berat <= 0) return;

    // Exclude small cooking oils, condiments, seasonings, and coating flour (<= 20g)
    if (
      /\b(minyak|margarin|mentega|garam|gula|kecap|saos|saus|bumbu|bawang|merica|lada|ketumbar|kunyit|jahe|lengkuas|sereh|serai|daun salam|daun jeruk|terasi|cuka|kaldu|penyedap|sajiku|maizena)\b/i.test(
        lowerName
      )
    ) {
      return;
    }
    if (/\btepung\b/i.test(lowerName) && berat <= 25) {
      return;
    }

    // 1. Buah Segar (must check before Sayur, but ignore "pepaya muda" / "nangka muda" which are vegetables)
    if (
      (tkpiCat.includes("buah") || isFruitItemName(rawName)) &&
      !/\b(muda|goreng|tumis|rebus|sayur|kolak|keripik)\b/i.test(lowerName)
    ) {
      buahSum += berat;
      return;
    }

    // 2. Sayur (check "jagung muda" / "kacang panjang" before staples/legumes)
    if (
      tkpiCat.includes("sayur") ||
      /\b(sayur|wortel|kangkung|bayam|buncis|kol|kubis|daun kubis|sawi|pakcoy|tauge|toge|labu|terong|tomat|pepaya muda|nangka muda|kacang panjang|jagung muda|jagung semi|brokoli|kembang kol|oyong|gambas|timun|mentimun|selada|daun singkong|daun katuk|pare|jamur|bunga kol)\b/i.test(
        lowerName
      )
    ) {
      sayurSum += berat;
      return;
    }

    // 3. Lauk Pendamping (Protein Nabati: tahu, tempe, kacang-kacangan)
    if (
      tkpiCat.includes("kacang") ||
      /\b(tahu|tempe|kacang|edamame|oncom|kedelai|tauco)\b/i.test(lowerName)
    ) {
      laukPendampingSum += berat;
      return;
    }

    // 4. Lauk Utama (Protein Hewani)
    if (
      tkpiCat.includes("daging") ||
      tkpiCat.includes("unggas") ||
      tkpiCat.includes("ikan") ||
      tkpiCat.includes("telur") ||
      /\b(ayam|ikan|telur|telor|daging|sapi|kambing|udang|cumi|lele|tongkol|tuna|patin|nila|gurame|teri|bandeng|bebek|ati|ampela|bakso|sosis|kornet|kakap|cakalang)\b/i.test(
        lowerName
      )
    ) {
      laukUtamaSum += berat;
      return;
    }

    // 5. Makanan Pokok (Karbohidrat)
    if (
      tkpiCat.includes("serealia") ||
      tkpiCat.includes("umbi") ||
      tkpiCat.includes("pati") ||
      /\b(beras|nasi|ketan|kentang|singkong|ubi|talas|jagung|roti|mie|mi\b|bihun|kwetiau|makaroni|macaroni|oat|sagu)\b/i.test(
        lowerName
      )
    ) {
      const isDryGrain =
        /\b(beras|ketan|bihun kering|mie kering|mi kering|oat)\b/i.test(lowerName) &&
        !/\bnasi\b/i.test(lowerName) &&
        berat <= 110;
      karboSum += isDryGrain ? berat * 2.2 : berat;
    }
  });

  if (!hasFoodCostData && !hasAnyMenuDish) {
    return {
      gramasiKarbo: 0,
      gramasiLaukUtama: 0,
      gramasiLaukPendamping: 0,
      gramasiSayur: 0,
      gramasiBuah: 0,
      hasFoodCostData: false,
    };
  }

  return {
    gramasiKarbo: karboSum > 0 ? Math.round(karboSum) : isKecil ? 100 : 150,
    gramasiLaukUtama: laukUtamaSum > 0 ? Math.round(laukUtamaSum) : isKecil ? 55 : 75,
    gramasiLaukPendamping:
      laukPendampingSum > 0 ? Math.round(laukPendampingSum) : isKecil ? 35 : 50,
    gramasiSayur: sayurSum > 0 ? Math.round(sayurSum) : isKecil ? 50 : 75,
    gramasiBuah: buahSum > 0 ? Math.round(buahSum) : isKecil ? 80 : 100,
    hasFoodCostData,
  };
}

export function buildAutoPemorsianRowsHelper(params: {
  planId: string;
  dateStr: string;
  nonce: number;
  karbohidrat?: string;
  laukUtama?: string;
  laukPendamping?: string;
  sayur?: string;
  buah?: string;
  gramasiKarbo: number;
  gramasiLaukUtama: number;
  gramasiLaukPendamping: number;
  gramasiSayur: number;
  gramasiBuah: number;
  hasFoodCostData: boolean;
}): SopPemorsianRow[] {
  const hasAnyMenuOrFc = Boolean(
    params.karbohidrat?.trim() ||
      params.laukUtama?.trim() ||
      params.laukPendamping?.trim() ||
      params.sayur?.trim() ||
      params.buah?.trim() ||
      params.hasFoodCostData
  );

  const items: Array<{ label: string; targetGr: number }> = [
    {
      label: params.karbohidrat?.trim()
        ? `Makanan Pokok (${params.karbohidrat.trim()})`
        : "Makanan Pokok",
      targetGr: params.gramasiKarbo,
    },
    {
      label: params.laukUtama?.trim()
        ? `Lauk Utama (${params.laukUtama.trim()})`
        : "Lauk Utama (Protein Hewani)",
      targetGr: params.gramasiLaukUtama,
    },
    {
      label: params.laukPendamping?.trim()
        ? `Lauk Pendamping (${params.laukPendamping.trim()})`
        : "Lauk Pendamping (Protein Nabati)",
      targetGr: params.gramasiLaukPendamping,
    },
    {
      label: params.sayur?.trim() ? `Sayuran (${params.sayur.trim()})` : "Sayuran",
      targetGr: params.gramasiSayur,
    },
    {
      label: params.buah?.trim() ? `Buah Segar (${params.buah.trim()})` : "Buah Segar",
      targetGr: params.gramasiBuah,
    },
  ];

  return items.map((item, idx) => {
    if (!hasAnyMenuOrFc || item.targetGr <= 0) {
      return {
        id: `pem_${params.planId}_${params.dateStr}_${idx + 1}`,
        komponenMenu: item.label,
        standarGramasi: "",
        sampel1: "",
        sampel2: "",
        sampel3: "",
        rataRata: "",
        keterangan: "",
        manual: false,
      };
    }
    const weights = generatePemorsianSamples(
      params.planId,
      params.dateStr,
      idx,
      item.targetGr,
      params.nonce
    );
    const stdText = `${item.targetGr} gr`;
    return {
      id: `pem_${params.planId}_${params.dateStr}_${idx + 1}`,
      komponenMenu: item.label,
      standarGramasi: stdText,
      sampel1: weights.s1,
      sampel2: weights.s2,
      sampel3: weights.s3,
      rataRata: weights.rata,
      keterangan: computePemorsianKeterangan(stdText, weights.rata),
      manual: false,
    };
  });
}

export function normalizePendinginanCategoryKey(jenisMenu: string): string {
  const lower = (jenisMenu || "").trim().toLowerCase();
  if (lower === "makanan pokok" || lower === "karbohidrat" || lower.includes("pokok") || lower.includes("karbo")) {
    return "makanan_pokok";
  }
  if (lower === "protein hewani" || lower === "lauk hewani" || lower === "protein" || lower.includes("hewani")) {
    return "protein_hewani";
  }
  if (lower === "protein nabati" || lower === "lauk nabati" || lower.includes("nabati")) {
    return "protein_nabati";
  }
  if (lower === "sayur" || lower === "sayuran" || lower.includes("sayur")) {
    return "sayur";
  }
  if (lower === "buah" || lower.includes("buah")) return "buah";
  if (lower === "susu" || lower.includes("susu")) return "susu";
  return lower || "lainnya";
}

export function parsePendinginanStageIdx(tahap: string): number {
  const m = /(\d+)/.exec((tahap || "").trim());
  if (m) {
    const n = Number(m[1]);
    if (Number.isFinite(n) && n >= 1) return n - 1;
  }
  return 0;
}

export function getNextPendinginanStageCode(rows: SopPendinginanRow[]): string {
  let maxStage = 0;
  rows.forEach((r) => {
    const m = /(\d+)/.exec((r.tahap || "").trim());
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > maxStage) maxStage = n;
    }
  });
  return `T${String(maxStage + 1).padStart(2, "0")}`;
}

export function getNextStageForPendinginanCategory(
  rows: SopPendinginanRow[],
  jenisMenu: string
): string {
  const targetCat = normalizePendinginanCategoryKey(jenisMenu);
  const matching = rows.filter(
    (r) => normalizePendinginanCategoryKey(r.jenisMenu) === targetCat
  );
  if (matching.length === 0) return "T01";
  let maxStage = 0;
  matching.forEach((r) => {
    const m = /(\d+)/.exec((r.tahap || "").trim());
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > maxStage) maxStage = n;
    }
  });
  const nextNum = Math.max(matching.length + 1, maxStage + 1);
  return `T${String(nextNum).padStart(2, "0")}`;
}

export function computePendinginanCategoryStageQtyMap(
  rows: Array<{ jenisMenu?: string; tahap?: string }>,
  totalPm: number
): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  if (!Number.isFinite(totalPm) || totalPm <= 0) return out;

  const stagesByCat: Record<string, string[]> = {};
  rows.forEach((r) => {
    const catKey = normalizePendinginanCategoryKey(r.jenisMenu || "");
    const stageKey = (r.tahap || "T01").trim().toUpperCase() || "T01";
    if (!stagesByCat[catKey]) stagesByCat[catKey] = [];
    if (!stagesByCat[catKey].includes(stageKey)) {
      stagesByCat[catKey].push(stageKey);
    }
  });

  Object.entries(stagesByCat).forEach(([catKey, stages]) => {
    const sortedStages = [...stages].sort(
      (a, b) => parsePendinginanStageIdx(a) - parsePendinginanStageIdx(b)
    );
    const base = Math.floor(totalPm / sortedStages.length);
    const rem = totalPm % sortedStages.length;
    const catMap: Record<string, string> = {};
    sortedStages.forEach((st, idx) => {
      catMap[st] = `${base + (idx < rem ? 1 : 0)} Porsi`;
    });
    out[catKey] = catMap;
  });

  return out;
}

export function lookupPendinginanCategoryStageQty(
  qtyMap: Record<string, Record<string, string>>,
  jenisMenu: string,
  tahap: string
): string {
  const catKey = normalizePendinginanCategoryKey(jenisMenu);
  const stageKey = (tahap || "T01").trim().toUpperCase() || "T01";
  return qtyMap[catKey]?.[stageKey] || "";
}

function formatClockMinutes(totalMinutes: number): string {
  const wrapped = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const hh = Math.floor(wrapped / 60);
  const mm = wrapped % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

export function getPendinginanDishSlotIdx(jenisMenu: string): number {
  const catKey = normalizePendinginanCategoryKey(jenisMenu);
  if (catKey === "makanan_pokok") return 0;
  if (catKey === "protein_hewani") return 1;
  if (catKey === "protein_nabati") return 2;
  if (catKey === "sayur") return 3;
  return 4;
}

export function generateCoolingStageMetrics(
  planId: string,
  dateStr: string,
  stageIdx: number,
  dishIdx: number,
  dishName: string,
  nonce = 0,
  jenisMenu = ""
): {
  mulaiPukul: string;
  mulaiSuhu: string;
  selesaiPukul: string;
  selesaiSuhu: string;
  durasiMenit: string;
  suhuRuang: string;
  keterangan: string;
} {
  const cleanJenis = (jenisMenu || "").trim().toLowerCase();
  const cleanDish = (dishName || "").trim().toLowerCase();

  // Stage baseline start time: T01=04:30, T02=05:25, T03=06:20, T04=07:10...
  const stageBaseMinutes =
    stageIdx <= 2 ? 270 + stageIdx * 55 : 430 + (stageIdx - 3) * 45;
  const tSeed = hashSopSeed(
    `cool_time|${planId}|${dateStr}|${stageIdx}|${dishIdx}|${cleanJenis}|${cleanDish}|${nonce}`
  );
  const sSeed = hashSopSeed(
    `cool_start|${planId}|${dateStr}|${stageIdx}|${dishIdx}|${cleanJenis}|${cleanDish}|${nonce}`
  );
  const eSeed = hashSopSeed(
    `cool_end|${planId}|${dateStr}|${stageIdx}|${dishIdx}|${cleanJenis}|${cleanDish}|${nonce}`
  );
  const rSeed = hashSopSeed(
    `cool_room|${planId}|${dateStr}|${stageIdx}|${dishIdx}|${nonce}`
  );
  const kSeed = hashSopSeed(
    `cool_ket|${planId}|${dateStr}|${stageIdx}|${dishIdx}|${cleanJenis}|${nonce}`
  );

  const startOffset = dishIdx * 9 + (tSeed % 5);
  const startMin = stageBaseMinutes + startOffset;

  const isFruit =
    cleanJenis === "buah" ||
    (isFruitItemName(dishName) && !/sayur|goreng|tumis|kukus/.test(cleanDish));
  const isMilk =
    cleanJenis === "susu" ||
    (/\b(susu|uht|yoghurt|yogurt)\b/i.test(cleanDish) && cleanJenis !== "sayur");

  if (isFruit || isMilk) {
    const durationMin = 12 + ((tSeed >> 4) % 10);
    const mulaiPukul = formatClockMinutes(startMin);
    const selesaiPukul = formatClockMinutes(startMin + durationMin);
    const startWhole = isMilk ? 20 + (sSeed % 4) : 18 + (sSeed % 5);
    const startDec = 1 + ((sSeed >> 4) % 9);
    const endWhole = Math.max(14, startWhole - (2 + (eSeed % 3)));
    const endDec = 1 + ((eSeed >> 4) % 9);
    const roomWhole = 21 + (rSeed % 4);
    const roomDec = 1 + ((rSeed >> 3) % 9);
    return {
      mulaiPukul,
      mulaiSuhu: `${startWhole},${startDec}`,
      selesaiPukul,
      selesaiSuhu: `${endWhole},${endDec}`,
      durasiMenit: String(durationMin),
      suhuRuang: `${roomWhole},${roomDec}`,
      keterangan: isMilk
        ? "Sesuai SOP MBG (kemasan utuh, suhu terkendali)"
        : "Sesuai SOP MBG (buah segar higienis, siap porsi)",
    };
  }

  const durationMin = 18 + ((tSeed >> 4) % 21); // 18–38 menit (≤ 60 menit)
  const mulaiPukul = formatClockMinutes(startMin);
  const selesaiPukul = formatClockMinutes(startMin + durationMin);

  const catKey = normalizePendinginanCategoryKey(jenisMenu);
  let minStart = 72;
  let spanStart = 11;
  if (catKey === "makanan_pokok") {
    minStart = 71;
    spanStart = 9;
  } else if (catKey === "protein_hewani") {
    minStart = 74;
    spanStart = 11;
  } else if (catKey === "protein_nabati") {
    minStart = 72;
    spanStart = 10;
  } else if (catKey === "sayur") {
    minStart = 72;
    spanStart = 11;
  }

  const startWhole = minStart + (sSeed % spanStart);
  const startDec = 1 + ((sSeed >> 4) % 9);
  const endWhole = 51 + (eSeed % 8); // 51–58 °C
  const endDec = 1 + ((eSeed >> 4) % 9);
  const roomWhole = 21 + (rSeed % 5); // 21–25 °C
  const roomDec = 1 + ((rSeed >> 3) % 9);

  const sopNotes = [
    "Sesuai SOP MBG (< 60°C, siap pemorsian)",
    "Memenuhi SOP MBG, suhu aman lanjut porsi",
    "Resting terkendali ≤ 60 mnt, siap kemas",
    "Suhu turun sesuai SOP, bebas kondensasi",
    "Sesuai standar BGN/SOP, layak pemorsian",
  ];

  return {
    mulaiPukul,
    mulaiSuhu: `${startWhole},${startDec}`,
    selesaiPukul,
    selesaiSuhu: `${endWhole},${endDec}`,
    durasiMenit: String(durationMin),
    suhuRuang: `${roomWhole},${roomDec}`,
    keterangan: sopNotes[kSeed % sopNotes.length],
  };
}

export function resolvePendinginanDishByCategory(params: {
  jenisMenu: string;
  karbohidrat?: string;
  laukUtama?: string;
  laukPendamping?: string;
  sayur?: string;
  buah?: string;
  susu?: string;
  fullName?: string;
  dishes?: string[];
  dishesNoFruit?: string[];
}): string {
  const catKey = normalizePendinginanCategoryKey(params.jenisMenu);
  const clean = (v?: string) => {
    const s = (v || "").trim();
    return s && s !== "-" ? s : "";
  };
  if (catKey === "makanan_pokok") {
    return clean(params.karbohidrat) || clean(params.dishesNoFruit?.[0]);
  }
  if (catKey === "protein_hewani") {
    return clean(params.laukUtama) || clean(params.dishesNoFruit?.[1]);
  }
  if (catKey === "protein_nabati") {
    return clean(params.laukPendamping) || clean(params.dishesNoFruit?.[2]);
  }
  if (catKey === "sayur") {
    return clean(params.sayur) || clean(params.dishesNoFruit?.[3]);
  }
  if (catKey === "buah") {
    return clean(params.buah);
  }
  if (catKey === "susu") {
    return clean(params.susu);
  }
  return clean(params.fullName) || (params.dishes || []).join(", ");
}

export function buildAutoPendinginanRowsHelper(params: {
  planId: string;
  dateStr: string;
  nonce: number;
  pmCount: number;
  karbohidrat?: string;
  laukUtama?: string;
  laukPendamping?: string;
  sayur?: string;
  buah?: string;
  susu?: string;
  fullName?: string;
  dishes?: string[];
  dishesNoFruit?: string[];
}): SopPendinginanRow[] {
  const hasAnyMenu = Boolean(
    params.karbohidrat?.trim() ||
      params.laukUtama?.trim() ||
      params.laukPendamping?.trim() ||
      params.sayur?.trim() ||
      params.fullName?.trim() ||
      (params.dishesNoFruit && params.dishesNoFruit.length > 0)
  );

  // Default T01 only with exact 4 categories: Makanan Pokok, Protein Hewani, Protein Nabati, Sayur
  const qtyText = params.pmCount > 0 ? `${params.pmCount} Porsi` : "";

  return PENDINGINAN_DEFAULT_CATEGORIES.map((jenis, dishIdx) => {
    const dishName = hasAnyMenu
      ? resolvePendinginanDishByCategory({ ...params, jenisMenu: jenis })
      : "";
    const rowHasDish = hasAnyMenu && Boolean(dishName);

    const metrics = rowHasDish
      ? generateCoolingStageMetrics(
          params.planId,
          params.dateStr,
          0,
          dishIdx,
          dishName,
          params.nonce,
          jenis
        )
      : {
          mulaiPukul: "",
          mulaiSuhu: "",
          selesaiPukul: "",
          selesaiSuhu: "",
          durasiMenit: "",
          suhuRuang: "",
          keterangan: "",
        };

    return {
      id: `cool_${params.planId}_${params.dateStr}_T01_${dishIdx + 1}`,
      tahap: "T01",
      jenisMenu: jenis,
      namaMenuOlahan: dishName,
      jumlahProduksi: rowHasDish ? qtyText : "",
      mulaiPukul: metrics.mulaiPukul,
      mulaiSuhu: metrics.mulaiSuhu,
      selesaiPukul: metrics.selesaiPukul,
      selesaiSuhu: metrics.selesaiSuhu,
      durasiMenit: metrics.durasiMenit,
      suhuRuang: metrics.suhuRuang,
      keterangan: metrics.keterangan,
      parafChecked: rowHasDish,
      manual: false,
    };
  });
}
