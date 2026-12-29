/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { TKPIItem } from "./types";
import tkpi2020Raw from "./data/tkpi2020.json";

export const INITIAL_TKPI_DATABASE: TKPIItem[] = tkpi2020Raw as TKPIItem[];

export interface AkgLimitConfig {
  id: string;
  no: number;
  kelompok: string;
  label: string;
  distribusi: string;
  rujukanAkg: string;
  energiMin: number;
  energiMax: number;
  proteinMin: number;
  proteinMax: number;
  lemakMin: number;
  lemakMax: number;
  khMin: number;
  khMax: number;
}

export const JUKNIS_RUJUKAN_LIST: AkgLimitConfig[] = [
  {
    id: "tk_paud",
    no: 1,
    kelompok: "Siswa TK/PAUD/LB",
    label: "1. Siswa TK/PAUD/LB (Pagi · 20-25% AKG)",
    distribusi: "Pagi",
    rujukanAkg: "20-25%",
    energiMin: 280,
    energiMax: 350,
    proteinMin: 5,
    proteinMax: 6.3,
    lemakMin: 10,
    lemakMax: 12.5,
    khMin: 44,
    khMax: 55,
  },
  {
    id: "sd_kecil",
    no: 2,
    kelompok: "Siswa SD/MI/SLB Kelas 1-3",
    label: "2. Siswa SD/MI/SLB Kelas 1-3 (Pagi · 20-25% AKG)",
    distribusi: "Pagi",
    rujukanAkg: "20-25%",
    energiMin: 330,
    energiMax: 413,
    proteinMin: 8,
    proteinMax: 10,
    lemakMin: 11,
    lemakMax: 13.8,
    khMin: 50,
    khMax: 62.5,
  },
  {
    id: "sd_besar",
    no: 3,
    kelompok: "Siswa SD/MI/SLB Kelas 4-6",
    label: "3. Siswa SD/MI/SLB Kelas 4-6 (Siang · 30-35% AKG)",
    distribusi: "Siang",
    rujukanAkg: "30-35%",
    energiMin: 585,
    energiMax: 683,
    proteinMin: 15.8,
    proteinMax: 18.4,
    lemakMin: 19.5,
    lemakMax: 22.8,
    khMin: 87,
    khMax: 101.5,
  },
  {
    id: "smp",
    no: 4,
    kelompok: "Siswa SMP/MTS/SMPLB",
    label: "4. Siswa SMP/MTS/SMPLB (Siang · 30-35% AKG)",
    distribusi: "Siang",
    rujukanAkg: "30-35%",
    energiMin: 668,
    energiMax: 779,
    proteinMin: 20.3,
    proteinMax: 23.6,
    lemakMin: 22.5,
    lemakMax: 26.3,
    khMin: 97.7,
    khMax: 113.8,
  },
  {
    id: "sma",
    no: 5,
    kelompok: "Siswa SMA/SMK/MK/MASMALB",
    label: "5. Siswa SMA/SMK/MK/MASMALB (Siang · 30-35% AKG)",
    distribusi: "Siang",
    rujukanAkg: "30-35%",
    energiMin: 713,
    energiMax: 831,
    proteinMin: 21,
    proteinMax: 24.5,
    lemakMin: 22.5,
    lemakMax: 26.3,
    khMin: 105,
    khMax: 122.5,
  },
  {
    id: "pendidik",
    no: 6,
    kelompok: "Pendidik",
    label: "6. Pendidik (Siang · 30-35% AKG)",
    distribusi: "Siang",
    rujukanAkg: "30-35%",
    energiMin: 713,
    energiMax: 831,
    proteinMin: 21,
    proteinMax: 24.5,
    lemakMin: 22.5,
    lemakMax: 26.3,
    khMin: 105,
    khMax: 122.5,
  },
  {
    id: "tenaga_pendidikan",
    no: 7,
    kelompok: "Tenaga Pendidikan",
    label: "7. Tenaga Pendidikan (Siang · 30-35% AKG)",
    distribusi: "Siang",
    rujukanAkg: "30-35%",
    energiMin: 713,
    energiMax: 831,
    proteinMin: 21,
    proteinMax: 24.5,
    lemakMin: 22.5,
    lemakMax: 26.3,
    khMin: 105,
    khMax: 122.5,
  },
  {
    id: "anak_balita",
    no: 8,
    kelompok: "Anak Balita",
    label: "8. Anak Balita (Siang · 30-35% AKG)",
    distribusi: "Siang",
    rujukanAkg: "30-35%",
    energiMin: 405,
    energiMax: 473,
    proteinMin: 6,
    proteinMax: 7,
    lemakMin: 13.5,
    lemakMax: 15.8,
    khMin: 64.5,
    khMax: 75.3,
  },
  {
    id: "balita",
    no: 9,
    kelompok: "Anak Balita Usia 13-59 Bulan",
    label: "9. Anak Balita Usia 13-59 Bulan (Siang · 20-25% AKG)",
    distribusi: "Siang",
    rujukanAkg: "20-25%",
    energiMin: 270,
    energiMax: 338,
    proteinMin: 4,
    proteinMax: 5,
    lemakMin: 9,
    lemakMax: 11.3,
    khMin: 43,
    khMax: 53.8,
  },
  {
    id: "balita_6_11",
    no: 10,
    kelompok: "Balita 6-11 Bulan",
    label: "10. Balita 6-11 Bulan (Siang · 30-35% AKG)",
    distribusi: "Siang",
    rujukanAkg: "30-35%",
    energiMin: 240,
    energiMax: 280,
    proteinMin: 4.5,
    proteinMax: 5.2,
    lemakMin: 10.5,
    lemakMax: 12.2,
    khMin: 31.5,
    khMax: 36.7,
  },
  {
    id: "bumil",
    no: 11,
    kelompok: "Ibu Hamil",
    label: "11. Ibu Hamil (Siang · 30-35% AKG)",
    distribusi: "Siang",
    rujukanAkg: "30-35%",
    energiMin: 753,
    energiMax: 879,
    proteinMin: 22.1,
    proteinMax: 25.8,
    lemakMin: 20.2,
    lemakMax: 23.6,
    khMin: 118.5,
    khMax: 138.3,
  },
  {
    id: "busui",
    no: 12,
    kelompok: "Ibu Menyusui",
    label: "12. Ibu Menyusui (Siang · 30-35% AKG)",
    distribusi: "Siang",
    rujukanAkg: "30-35%",
    energiMin: 782,
    energiMax: 912,
    proteinMin: 26.3,
    proteinMax: 30.6,
    lemakMin: 20.2,
    lemakMax: 23.5,
    khMin: 123,
    khMax: 143.5,
  },
];

export const TARGET_AKG_LIMITS: Record<string, AkgLimitConfig> = JUKNIS_RUJUKAN_LIST.reduce(
  (acc, row) => {
    acc[row.id] = row;
    return acc;
  },
  {} as Record<string, AkgLimitConfig>
);

const LEGACY_AKG_ALIAS: Record<string, string> = {
  sma_pendidik: "sma",
  tk_paud_lb: "tk_paud",
  sd_kelas_1_3: "sd_kecil",
  sd_kelas_4_6: "sd_besar",
  smp_mts_smplb: "smp",
  sma_smk_ma: "sma",
  tenaga_kependidikan: "tenaga_pendidikan",
  anak_balita_13_59: "balita",
  ibu_hamil: "bumil",
  ibu_menyusui: "busui",
};

export function resolveAkgConfig(type: string): AkgLimitConfig | undefined {
  if (!type || type === "custom") return undefined;
  if (TARGET_AKG_LIMITS[type]) return TARGET_AKG_LIMITS[type];
  const alias = LEGACY_AKG_ALIAS[type];
  return alias ? TARGET_AKG_LIMITS[alias] : undefined;
}

export type AkgCoreNutrientKey = "energi" | "protein" | "lemak" | "kh";

/**
 * Picks a random AKG reference inside [min, max] whose resulting % need (actual / ref * 100)
 * falls inside [90%, 110%], or picks the nearest bound if the full [min, max] range is outside 90%-110%.
 */
export function pickOptimalRandomAkgValue(
  actual: number,
  min: number,
  max: number,
  decimals: number = 1,
  rng: () => number = Math.random
): number {
  const factor = Math.pow(10, decimals);
  const clamp = (n: number) => Math.min(max, Math.max(min, Math.round(n * factor) / factor));

  if (!Number.isFinite(actual) || actual <= 0) {
    return clamp(min + rng() * (max - min));
  }

  // Solve 0.90 <= actual / R <= 1.10  =>  actual / 1.10 <= R <= actual / 0.90
  const idealLow = Math.max(min, actual / 1.1);
  const idealHigh = Math.min(max, actual / 0.9);

  if (idealLow <= idealHigh) {
    const gridLow = Math.ceil(idealLow * factor - 1e-9);
    const gridHigh = Math.floor(idealHigh * factor + 1e-9);
    if (gridLow <= gridHigh) {
      const steps = gridHigh - gridLow + 1;
      const idx = Math.min(steps - 1, Math.floor(rng() * steps));
      return clamp((gridLow + idx) / factor);
    }
    const candA = clamp(Math.floor(idealLow * factor) / factor);
    const candB = clamp(Math.ceil(idealHigh * factor) / factor);
    const dist = (v: number) => {
      const p = (actual / v) * 100;
      return p < 90 ? 90 - p : p > 110 ? p - 110 : 0;
    };
    return dist(candA) <= dist(candB) ? candA : candB;
  }

  // No R in [min, max] puts pct inside [90%, 110%] -> choose the closest boundary
  const pctAtMin = (actual / min) * 100;
  return pctAtMin < 90 ? min : max;
}

/**
 * Checks whether an existing reference value is still valid inside [min, max] and (when reachable) inside 90%-110%.
 */
export function isAkgValueOptimalForActual(
  existing: number | undefined,
  actual: number,
  min: number,
  max: number
): boolean {
  if (typeof existing !== "number" || !Number.isFinite(existing) || existing <= 0) return false;
  if (existing < min - 0.05 || existing > max + 0.05) return false;
  if (!Number.isFinite(actual) || actual <= 0) return true;

  const idealLow = Math.max(min, actual / 1.1);
  const idealHigh = Math.min(max, actual / 0.9);
  if (idealLow <= idealHigh) {
    const pct = (actual / existing) * 100;
    return pct >= 89.2 && pct <= 110.8;
  }
  const pctAtMin = (actual / min) * 100;
  const bestBound = pctAtMin < 90 ? min : max;
  return Math.abs(existing - bestBound) < 0.06;
}
