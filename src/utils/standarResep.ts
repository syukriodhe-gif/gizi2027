/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  BahanMakananInput,
  SandboxMenuNutritionSummary,
  StandarResepItem,
  StandarResepKategori,
  TKPIItem,
} from "../types";

export interface StandarResepCategoryMeta {
  id: StandarResepKategori;
  label: string;
  shortLabel: string;
  badgeClass: string;
  dotClass: string;
  placeholder: string;
}

export const STANDAR_RESEP_CATEGORIES: StandarResepCategoryMeta[] = [
  {
    id: "karbohidrat",
    label: "Sumber Karbohidrat",
    shortLabel: "Karbohidrat",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
    dotClass: "bg-amber-500",
    placeholder: "Misal: Nasi Putih Standar / Kentang Rebus",
  },
  {
    id: "protein_hewani",
    label: "Protein Hewani",
    shortLabel: "P. Hewani",
    badgeClass: "bg-rose-50 text-rose-800 border-rose-200",
    dotClass: "bg-rose-500",
    placeholder: "Misal: Ayam Kecap / Telur Balado",
  },
  {
    id: "protein_nabati",
    label: "Protein Nabati",
    shortLabel: "P. Nabati",
    badgeClass: "bg-indigo-50 text-indigo-800 border-indigo-200",
    dotClass: "bg-indigo-500",
    placeholder: "Misal: Tempe Orek / Tahu Kukus",
  },
  {
    id: "sayur",
    label: "Sayur",
    shortLabel: "Sayur",
    badgeClass: "bg-emerald-50 text-emerald-800 border-emerald-200",
    dotClass: "bg-emerald-500",
    placeholder: "Misal: Sayur Bening Bayam / Tumis Wortel Buncis",
  },
  {
    id: "buah",
    label: "Buah",
    shortLabel: "Buah",
    badgeClass: "bg-orange-50 text-orange-800 border-orange-200",
    dotClass: "bg-orange-500",
    placeholder: "Misal: Pisang Ambon / Semangka Potong",
  },
  {
    id: "susu",
    label: "Susu",
    shortLabel: "Susu",
    badgeClass: "bg-sky-50 text-sky-800 border-sky-200",
    dotClass: "bg-sky-500",
    placeholder: "Misal: Susu UHT Full Cream 125 ml",
  },
];

export function getStandarResepCategoryMeta(
  kategori?: StandarResepKategori
): StandarResepCategoryMeta {
  return (
    STANDAR_RESEP_CATEGORIES.find((c) => c.id === kategori) ||
    STANDAR_RESEP_CATEGORIES[0]
  );
}

const VALID_KATEGORI_SET = new Set<StandarResepKategori>(
  STANDAR_RESEP_CATEGORIES.map((c) => c.id)
);

export function getStandarResepCategories(resep: {
  kategori?: StandarResepKategori;
  kategoriList?: StandarResepKategori[];
}): StandarResepKategori[] {
  const fromList = Array.isArray(resep.kategoriList)
    ? Array.from(
        new Set(resep.kategoriList.filter((k) => VALID_KATEGORI_SET.has(k)))
      )
    : [];
  if (fromList.length > 0) return fromList;
  if (resep.kategori && VALID_KATEGORI_SET.has(resep.kategori)) {
    return [resep.kategori];
  }
  return ["karbohidrat"];
}

export function standarResepMatchesCategory(
  resep: {
    kategori?: StandarResepKategori;
    kategoriList?: StandarResepKategori[];
  },
  filterKat: "semua" | StandarResepKategori
): boolean {
  if (filterKat === "semua") return true;
  return getStandarResepCategories(resep).includes(filterKat);
}

export function formatStandarResepCategoryLabels(resep: {
  kategori?: StandarResepKategori;
  kategoriList?: StandarResepKategori[];
}): string {
  return getStandarResepCategories(resep)
    .map((k) => getStandarResepCategoryMeta(k).label)
    .join(" · ");
}

export function computeResepNutritionSummary(
  items: StandarResepItem[],
  tkpiMap: Map<string, TKPIItem>
): SandboxMenuNutritionSummary {
  let energi = 0;
  let protein = 0;
  let lemak = 0;
  let kh = 0;
  let serat = 0;
  let estHargaPorsi = 0;

  (items || []).forEach((item) => {
    const berat = Number(item.beratBB) || 0;
    const harga = Number(item.hargaSatuan) || 0;
    if (berat > 0 && harga > 0) {
      estHargaPorsi += (berat / 1000) * harga;
    }
    const tkpi = tkpiMap.get(item.tkpiId);
    if (!tkpi) return;
    const factor = berat / 100;
    energi += (Number(tkpi.energi) || 0) * factor;
    protein += (Number(tkpi.protein) || 0) * factor;
    lemak += (Number(tkpi.lemak) || 0) * factor;
    kh += (Number(tkpi.kh) || 0) * factor;
    serat += (Number(tkpi.serat) || 0) * factor;
  });

  return {
    energi: Number(energi.toFixed(1)),
    protein: Number(protein.toFixed(1)),
    lemak: Number(lemak.toFixed(1)),
    kh: Number(kh.toFixed(1)),
    serat: Number(serat.toFixed(1)),
    estHargaPorsi: Math.round(estHargaPorsi),
  };
}

export function standarResepItemsToBahanMakanan(
  items: StandarResepItem[],
  tkpiMap: Map<string, TKPIItem>,
  prefix: string
): BahanMakananInput[] {
  const stamp = Date.now();
  return (items || []).map((item, idx) => {
    const tkpi = tkpiMap.get(item.tkpiId);
    return {
      id: `${prefix}_${stamp}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      tkpiId: item.tkpiId,
      nama: item.namaBahan || tkpi?.nama || "",
      beratBB: Number(item.beratBB) || 0,
      urt: item.urt || "1 porsi",
      hargaSatuan: Number(item.hargaSatuan) || 0,
      bdd: item.bdd ?? tkpi?.bdd ?? 100,
      formula: item.formula || "kg",
    };
  });
}
