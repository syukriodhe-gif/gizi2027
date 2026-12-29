/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from "react";
import { AlertCircle, ArrowRight, CheckCircle2, ClipboardCheck } from "lucide-react";

export interface CompletenessCheckItem {
  id: string;
  label: string;
  detail: string;
  ready: boolean;
  targetTab: string;
}

interface CompletenessChecklistCardProps {
  items: CompletenessCheckItem[];
  onNavigateTab: (tabId: string) => void;
  title?: string;
}

export default function CompletenessChecklistCard({
  items,
  onNavigateTab,
  title = "Cek Kelengkapan Pra-Ekspor Dokumen",
}: CompletenessChecklistCardProps) {
  const readyCount = items.filter((it) => it.ready).length;
  const totalCount = items.length;
  const pct = totalCount > 0 ? Math.round((readyCount / totalCount) * 100) : 0;
  const allReady = readyCount === totalCount;

  return (
    <div
      className={`rounded-2xl border p-4 sm:p-5 no-print ${
        allReady
          ? "bg-emerald-50/50 border-emerald-200"
          : "bg-white border-slate-200 shadow-xs"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div className="flex items-center gap-2.5">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
              allReady ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"
            }`}
          >
            <ClipboardCheck className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-sm font-bold text-slate-900">{title}</h4>
            <p className="text-xs text-slate-600">
              {allReady
                ? "Semua komponen utama siap untuk dicetak atau diekspor ke PDF/Word/Docs."
                : `${totalCount - readyCount} item perlu dilengkapi agar dokumen resmi tampil utuh.`}
            </p>
          </div>
        </div>

        <span
          className={`text-xs font-extrabold tabular-nums px-2.5 py-1 rounded-lg ${
            allReady
              ? "bg-emerald-600 text-white"
              : "bg-slate-900 text-white"
          }`}
        >
          {readyCount}/{totalCount} Siap ({pct}%)
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
        {items.map((it) => (
          <button
            key={it.id}
            type="button"
            onClick={() => onNavigateTab(it.targetTab)}
            className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left transition cursor-pointer ${
              it.ready
                ? "bg-emerald-50/60 border-emerald-200 hover:bg-emerald-100/60"
                : "bg-amber-50/50 border-amber-200 hover:bg-amber-100/60"
            }`}
          >
            <div className="flex items-start gap-2 min-w-0">
              {it.ready ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              )}
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900 truncate">{it.label}</p>
                <p className="text-[11px] text-slate-600 truncate">{it.detail}</p>
              </div>
            </div>
            {!it.ready && <ArrowRight className="w-3.5 h-3.5 text-amber-700 shrink-0" />}
          </button>
        ))}
      </div>
    </div>
  );
}
