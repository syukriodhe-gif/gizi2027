export interface TkpiNutritionBase {
  bddPct: number;
  energiKkal: number;
  proteinG: number;
  lemakG: number;
  karbohidratG: number;
  seratG: number;
  hargaDefaultPerKg: number;
}

export interface CalculatedIngredientNutrition {
  beratBersihG: number;
  beratKotorG: number;
  energiKkal: number;
  proteinG: number;
  lemakG: number;
  karbohidratG: number;
  seratG: number;
  biayaPorsi: number;
}

export function calculateFromTkpi(
  base: TkpiNutritionBase,
  beratBersihG: number,
  overrideHargaPerKg?: number
): CalculatedIngredientNutrition {
  const safeWeight = Math.max(0, Number(beratBersihG) || 0);
  const bddRatio = Math.max(1, Math.min(100, Number(base.bddPct) || 100)) / 100;
  const factor = safeWeight / 100;
  const beratKotorG = safeWeight / bddRatio;
  const pricePerKg =
    overrideHargaPerKg !== undefined && Number.isFinite(overrideHargaPerKg)
      ? Math.max(0, overrideHargaPerKg)
      : Math.max(0, Number(base.hargaDefaultPerKg) || 0);
  const biayaPorsi = (beratKotorG / 1000) * pricePerKg;

  return {
    beratBersihG: Number(safeWeight.toFixed(2)),
    beratKotorG: Number(beratKotorG.toFixed(2)),
    energiKkal: Number((Number(base.energiKkal) * factor).toFixed(2)),
    proteinG: Number((Number(base.proteinG) * factor).toFixed(2)),
    lemakG: Number((Number(base.lemakG) * factor).toFixed(2)),
    karbohidratG: Number((Number(base.karbohidratG) * factor).toFixed(2)),
    seratG: Number((Number(base.seratG) * factor).toFixed(2)),
    biayaPorsi: Number(biayaPorsi.toFixed(2)),
  };
}

export interface AkgRange {
  energiMin: number;
  energiMax: number;
  proteinMin: number;
  proteinMax: number;
  lemakMin: number;
  lemakMax: number;
  karbohidratMin: number;
  karbohidratMax: number;
}

export type AkgStatus = "ideal" | "kurang" | "lebih" | "belum_dinilai";

export function evaluateAkgStatus(
  totals: {
    energiKkal: number;
    proteinG: number;
    lemakG: number;
    karbohidratG: number;
  },
  range: AkgRange | null
): AkgStatus {
  if (!range) return "belum_dinilai";
  if (totals.energiKkal <= 0) return "belum_dinilai";

  const checks: Array<{ val: number; min: number; max: number }> = [
    { val: totals.energiKkal, min: range.energiMin, max: range.energiMax },
    { val: totals.proteinG, min: range.proteinMin, max: range.proteinMax },
    { val: totals.lemakG, min: range.lemakMin, max: range.lemakMax },
    { val: totals.karbohidratG, min: range.karbohidratMin, max: range.karbohidratMax },
  ];

  const hasLow = checks.some((c) => c.val < c.min);
  const hasHigh = checks.some((c) => c.val > c.max);

  if (!hasLow && !hasHigh) return "ideal";
  if (hasLow) return "kurang";
  return "lebih";
}
