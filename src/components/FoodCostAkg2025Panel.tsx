/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { AkgCoreNutrientKey, AkgLimitConfig, resolveAkgConfig } from "../tkpiData";

export interface Akg2025TableInput {
  id: string;
  domId: string;
  title: string;
  porsi: "besar" | "kecil";
  pmCount: number;
  ingredientCount: number;
  akgType: string;
  sums: {
    energi: number;
    protein: number;
    lemak: number;
    kh: number;
    serat: number;
  };
  customTargets?: Partial<Record<AkgCoreNutrientKey, number>>;
}

interface FoodCostAkg2025PanelProps {
  tables: Akg2025TableInput[];
  dayLabel: string;
  dateLabel?: string;
}

type NutrientStatus = "ideal" | "near_low" | "near_high" | "low" | "high" | "no_ref";
type TableStatus = "ideal" | "near" | "adjust" | "empty" | "no_ref";

const NUTRIENT_META: Array<{
  key: AkgCoreNutrientKey;
  label: string;
  unit: string;
  decimals: number;
}> = [
  { key: "energi", label: "Energi", unit: "kkal", decimals: 0 },
  { key: "protein", label: "Protein", unit: "g", decimals: 1 },
  { key: "lemak", label: "Lemak", unit: "g", decimals: 1 },
  { key: "kh", label: "Karbohidrat", unit: "g", decimals: 1 },
];

const fmtNum = (val: number, decimals: number) =>
  Number.isFinite(val)
    ? val.toLocaleString("id-ID", {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      })
    : "0";

const getRangeBounds = (
  config: AkgLimitConfig | undefined,
  customTargets: Partial<Record<AkgCoreNutrientKey, number>> | undefined,
  key: AkgCoreNutrientKey
): { min: number; max: number } | null => {
  if (config) {
    if (key === "energi") return { min: config.energiMin, max: config.energiMax };
    if (key === "protein") return { min: config.proteinMin, max: config.proteinMax };
    if (key === "lemak") return { min: config.lemakMin, max: config.lemakMax };
    return { min: config.khMin, max: config.khMax };
  }
  const cVal = Number(customTargets?.[key]) || 0;
  if (cVal > 0) {
    return { min: cVal * 0.9, max: cVal * 1.1 };
  }
  return null;
};

const evaluateNutrient = (
  actual: number,
  bounds: { min: number; max: number } | null
): {
  status: NutrientStatus;
  pctOfMid: number;
  deltaFromBound: number;
  barMax: number;
} => {
  if (!bounds || bounds.max <= 0) {
    return { status: "no_ref", pctOfMid: 0, deltaFromBound: 0, barMax: Math.max(actual, 1) };
  }
  const mid = (bounds.min + bounds.max) / 2;
  const pctOfMid = mid > 0 ? (actual / mid) * 100 : 0;
  const barMax = Math.max(bounds.max * 1.35, actual * 1.08, 1);

  if (actual >= bounds.min - 0.05 && actual <= bounds.max + 0.05) {
    return { status: "ideal", pctOfMid, deltaFromBound: 0, barMax };
  }
  if (actual < bounds.min) {
    const gap = bounds.min - actual;
    const isNear = actual >= bounds.min * 0.88;
    return {
      status: isNear ? "near_low" : "low",
      pctOfMid,
      deltaFromBound: -gap,
      barMax,
    };
  }
  const excess = actual - bounds.max;
  const isNear = actual <= bounds.max * 1.12;
  return {
    status: isNear ? "near_high" : "high",
    pctOfMid,
    deltaFromBound: excess,
    barMax,
  };
};

export default function FoodCostAkg2025Panel({
  tables,
  dayLabel,
  dateLabel,
}: FoodCostAkg2025PanelProps) {
  const [isExpanded, setIsExpanded] = useState(true);

  const evaluatedTables = useMemo(() => {
    return tables.map((table) => {
      const config = resolveAkgConfig(table.akgType);
      const nutrients = NUTRIENT_META.map((meta) => {
        const actual = Number(table.sums[meta.key]) || 0;
        const bounds = getRangeBounds(config, table.customTargets, meta.key);
        const evalRes = evaluateNutrient(actual, bounds);
        return {
          ...meta,
          actual,
          bounds,
          ...evalRes,
        };
      });

      const hasIngredients = table.ingredientCount > 0;
      const hasAnyRef = nutrients.some((n) => n.bounds !== null);

      let tableStatus: TableStatus = "empty";
      if (!hasIngredients) {
        tableStatus = "empty";
      } else if (!hasAnyRef) {
        tableStatus = "no_ref";
      } else {
        const idealCount = nutrients.filter((n) => n.status === "ideal").length;
        const severeCount = nutrients.filter(
          (n) => n.status === "low" || n.status === "high"
        ).length;
        if (idealCount === nutrients.length) {
          tableStatus = "ideal";
        } else if (severeCount === 0) {
          tableStatus = "near";
        } else {
          tableStatus = "adjust";
        }
      }

      const idealCount = nutrients.filter((n) => n.status === "ideal").length;
      const recommendations = hasIngredients
        ? nutrients
            .filter((n) => n.status !== "ideal" && n.status !== "no_ref")
            .map((n) =>
              n.deltaFromBound < 0
                ? `+${fmtNum(Math.abs(n.deltaFromBound), n.decimals)} ${n.unit} ${n.label.toLowerCase()}`
                : `−${fmtNum(Math.abs(n.deltaFromBound), n.decimals)} ${n.unit} ${n.label.toLowerCase()}`
            )
        : [];

      return {
        ...table,
        config,
        nutrients,
        tableStatus,
        idealCount,
        recommendations,
      };
    });
  }, [tables]);

  if (evaluatedTables.length === 0) return null;

  const activeWithIngredients = evaluatedTables.filter((t) => t.tableStatus !== "empty");
  const allIdealCount = evaluatedTables.filter((t) => t.tableStatus === "ideal").length;
  const adjustCount = evaluatedTables.filter((t) => t.tableStatus === "adjust").length;
  const nearCount = evaluatedTables.filter((t) => t.tableStatus === "near").length;

  const scrollToTable = (domId: string) => {
    const el = document.getElementById(domId);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  return (
    <div
      id="fc-akg-2025-panel"
      className="no-print bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden"
    >
      {/* Header */}
      <div className="px-4 py-3 sm:px-5 bg-slate-50/80 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
              activeWithIngredients.length === 0
                ? "bg-slate-200/80 text-slate-600"
                : allIdealCount === evaluatedTables.length
                  ? "bg-emerald-100 text-emerald-700"
                  : adjustCount > 0
                    ? "bg-rose-100 text-rose-700"
                    : "bg-amber-100 text-amber-700"
            }`}
          >
            <Activity className="w-4.5 h-4.5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-xs sm:text-sm font-black text-slate-900 tracking-tight">
                Indikator Kecukupan Zat Gizi Harian · Standar AKG 2025
              </h3>
              <span className="text-[10px] font-bold text-slate-500 bg-white border border-slate-200 px-2 py-0.5 rounded-md">
                Juknis BGN No. 401.1/2025
              </span>
            </div>
            <p className="text-[11px] text-slate-500 font-medium truncate">
              Validasi real-time {dayLabel}
              {dateLabel ? ` (${dateLabel})` : ""} · otomatis berubah saat berat atau bahan diedit
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {activeWithIngredients.length === 0 ? (
            <span className="px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-600">
              Menunggu Input Bahan
            </span>
          ) : allIdealCount === evaluatedTables.length ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-extrabold">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {allIdealCount}/{evaluatedTables.length} Tabel Ideal AKG 2025
            </span>
          ) : (
            <div className="flex items-center gap-1.5">
              {allIdealCount > 0 && (
                <span className="px-2 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-[10px] font-extrabold text-emerald-700 tabular-nums">
                  {allIdealCount} Ideal
                </span>
              )}
              {nearCount > 0 && (
                <span className="px-2 py-1 rounded-lg bg-amber-50 border border-amber-200 text-[10px] font-extrabold text-amber-800 tabular-nums">
                  {nearCount} Mendekati
                </span>
              )}
              {adjustCount > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-50 border border-rose-200 text-[10px] font-extrabold text-rose-700 tabular-nums">
                  <AlertTriangle className="w-3 h-3" />
                  {adjustCount} Perlu Koreksi
                </span>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => setIsExpanded((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-[11px] font-bold cursor-pointer transition"
          >
            {isExpanded ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Ciutkan</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Detail</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Body */}
      {isExpanded && (
        <div
          className={`p-3.5 sm:p-4 grid gap-3.5 ${
            evaluatedTables.length === 1 ? "grid-cols-1" : "grid-cols-1 xl:grid-cols-2"
          }`}
        >
          {evaluatedTables.map((t) => {
            const borderCls =
              t.tableStatus === "ideal"
                ? "border-emerald-200 bg-emerald-50/25"
                : t.tableStatus === "near"
                  ? "border-amber-200 bg-amber-50/25"
                  : t.tableStatus === "adjust"
                    ? "border-rose-200 bg-rose-50/20"
                    : "border-slate-200 bg-slate-50/40";

            const badge =
              t.tableStatus === "ideal"
                ? {
                    cls: "bg-emerald-100 text-emerald-800 border-emerald-200",
                    label: "Sesuai AKG 2025",
                  }
                : t.tableStatus === "near"
                  ? {
                      cls: "bg-amber-100 text-amber-900 border-amber-200",
                      label: "Mendekati Target",
                    }
                  : t.tableStatus === "adjust"
                    ? {
                        cls: "bg-rose-100 text-rose-800 border-rose-200",
                        label: "Perlu Penyesuaian",
                      }
                    : t.tableStatus === "no_ref"
                      ? {
                          cls: "bg-slate-100 text-slate-700 border-slate-200",
                          label: "Rujukan Kustom",
                        }
                      : {
                          cls: "bg-slate-100 text-slate-500 border-slate-200",
                          label: "Belum Ada Bahan",
                        };

            return (
              <div
                key={t.id}
                onClick={() => scrollToTable(t.domId)}
                className={`rounded-xl border p-3.5 space-y-3 transition cursor-pointer hover:shadow-xs ${borderCls}`}
                title="Klik untuk lompat langsung ke tabel bahan baku ini"
              >
                {/* Card Top */}
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="text-xs font-black text-slate-900 uppercase tracking-tight">
                        {t.title}
                      </h4>
                      <span className="text-[10px] font-mono font-bold text-slate-500">
                        {t.pmCount} PM · {t.ingredientCount} bahan
                      </span>
                    </div>
                    <p className="text-[11px] font-semibold text-slate-600 mt-0.5 truncate">
                      {t.config
                        ? `Acuan: ${t.config.kelompok} (${t.config.rujukanAkg} AKG · ${t.config.distribusi})`
                        : t.akgType === "custom"
                          ? "Acuan: Target AKG Kustom Manual (±10%)"
                          : `Acuan: ${t.akgType}`}
                    </p>
                  </div>

                  <span
                    className={`px-2 py-0.5 rounded-md border text-[10px] font-extrabold shrink-0 ${badge.cls}`}
                  >
                    {badge.label}
                  </span>
                </div>

                {/* 4 Core Nutrient Bars */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2.5">
                  {t.nutrients.map((n) => {
                    const hasBounds = Boolean(n.bounds);
                    const minPct = hasBounds ? Math.min(100, (n.bounds!.min / n.barMax) * 100) : 0;
                    const maxPct = hasBounds ? Math.min(100, (n.bounds!.max / n.barMax) * 100) : 100;
                    const valPct = hasBounds ? Math.min(100, (n.actual / n.barMax) * 100) : 0;

                    const fillCls =
                      n.status === "ideal"
                        ? "bg-emerald-500"
                        : n.status === "near_low" || n.status === "near_high"
                          ? "bg-amber-500"
                          : n.status === "low" || n.status === "high"
                            ? "bg-rose-500"
                            : "bg-slate-400";

                    const textCls =
                      n.status === "ideal"
                        ? "text-emerald-700"
                        : n.status === "near_low" || n.status === "near_high"
                          ? "text-amber-800"
                          : n.status === "low" || n.status === "high"
                            ? "text-rose-700"
                            : "text-slate-600";

                    return (
                      <div key={n.key} className="space-y-1">
                        <div className="flex items-baseline justify-between gap-2 text-[11px]">
                          <span className="font-bold text-slate-700">{n.label}</span>
                          <div className="flex items-baseline gap-1 font-mono tabular-nums">
                            <span className={`font-black ${t.ingredientCount === 0 ? "text-slate-400" : textCls}`}>
                              {fmtNum(n.actual, n.decimals)}
                            </span>
                            <span className="text-[10px] text-slate-400">
                              {hasBounds
                                ? `/ ${fmtNum(n.bounds!.min, n.decimals)}–${fmtNum(n.bounds!.max, n.decimals)} ${n.unit}`
                                : n.unit}
                            </span>
                          </div>
                        </div>

                        {/* Range Bar with Shaded AKG 2025 Target Zone */}
                        <div className="relative h-2 w-full rounded-full bg-slate-200/80 overflow-hidden">
                          {hasBounds && (
                            <div
                              className="absolute top-0 bottom-0 bg-emerald-200/80 border-x border-emerald-400/70"
                              style={{
                                left: `${minPct}%`,
                                width: `${Math.max(4, maxPct - minPct)}%`,
                              }}
                              title={`Rentang ideal AKG 2025: ${fmtNum(n.bounds!.min, n.decimals)}–${fmtNum(n.bounds!.max, n.decimals)} ${n.unit}`}
                            />
                          )}
                          {t.ingredientCount > 0 && (
                            <div
                              className={`absolute top-0 bottom-0 left-0 rounded-full transition-all duration-300 opacity-90 ${fillCls}`}
                              style={{ width: `${Math.max(2, valPct)}%` }}
                            />
                          )}
                        </div>

                        <div className="flex items-center justify-between text-[10px]">
                          <span className="text-slate-500 font-medium tabular-nums">
                            {hasBounds && t.ingredientCount > 0
                              ? `${Math.round(n.pctOfMid)}% titik tengah AKG`
                              : "Rentang ideal bertanda hijau"}
                          </span>
                          {t.ingredientCount > 0 && hasBounds && (
                            <span className={`inline-flex items-center gap-0.5 font-bold tabular-nums ${textCls}`}>
                              {n.status === "ideal" ? (
                                <>
                                  <CheckCircle2 className="w-2.5 h-2.5" />
                                  Ideal
                                </>
                              ) : n.deltaFromBound < 0 ? (
                                <>
                                  <TrendingDown className="w-2.5 h-2.5" />
                                  Kurang {fmtNum(Math.abs(n.deltaFromBound), n.decimals)} {n.unit}
                                </>
                              ) : (
                                <>
                                  <TrendingUp className="w-2.5 h-2.5" />
                                  Lebih {fmtNum(Math.abs(n.deltaFromBound), n.decimals)} {n.unit}
                                </>
                              )}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Footer hint / fiber summary */}
                <div className="pt-2 border-t border-slate-200/70 flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
                  <span className="font-mono font-semibold text-slate-600">
                    Serat: <strong className="text-slate-800">{fmtNum(t.sums.serat, 1)} g</strong>/porsi
                  </span>
                  {t.ingredientCount === 0 ? (
                    <span className="text-slate-500 italic">
                      Tambahkan bahan baku di tabel untuk mulai memvalidasi AKG 2025.
                    </span>
                  ) : t.recommendations.length === 0 ? (
                    <span className="font-bold text-emerald-700">
                      Seluruh zat gizi makro utama sudah berada dalam rentang AKG 2025.
                    </span>
                  ) : (
                    <span className="font-semibold text-slate-700">
                      Saran koreksi: <strong className={t.tableStatus === "adjust" ? "text-rose-700" : "text-amber-800"}>{t.recommendations.join(" · ")}</strong>
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
