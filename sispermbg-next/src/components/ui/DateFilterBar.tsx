"use client";

import React from "react";
import { Calendar } from "lucide-react";

interface DateFilterBarProps {
  value: string;
  onChange: (value: string) => void;
  label?: string;
  rightSlot?: React.ReactNode;
}

export function DateFilterBar({
  value,
  onChange,
  label = "Tanggal Perencanaan",
  rightSlot,
}: DateFilterBarProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-2xs">
      <div className="flex flex-wrap items-center gap-2.5">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700">
          <Calendar className="h-4 w-4 text-emerald-600" />
          {label}
        </span>
        <input
          type="date"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
        />
      </div>
      {rightSlot}
    </div>
  );
}
