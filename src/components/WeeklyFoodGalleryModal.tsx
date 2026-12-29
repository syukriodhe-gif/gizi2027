/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from "react";
import {
  Camera,
  CheckCircle2,
  CloudOff,
  Crop,
  RefreshCw,
  RotateCw,
  Upload,
  X,
} from "lucide-react";

export interface WeeklyGalleryItem {
  hariKe: number;
  dateStr: string;
  label: string;
  menuTitle: string;
  photoSrc: string;
  posted: boolean;
}

interface WeeklyFoodGalleryModalProps {
  isOpen: boolean;
  title: string;
  items: WeeklyGalleryItem[];
  syncState: "idle" | "saving" | "synced" | "local_only";
  onClose: () => void;
  onRetrySync: () => void;
  onUploadFile: (hariKe: number, file: File) => void;
  onOpenCrop: (hariKe: number, photoSrc: string) => void;
  onRotate: (hariKe: number) => void;
  onPreview: (hariKe: number) => void;
}

export default function WeeklyFoodGalleryModal({
  isOpen,
  title,
  items,
  syncState,
  onClose,
  onRetrySync,
  onUploadFile,
  onOpenCrop,
  onRotate,
  onPreview,
}: WeeklyFoodGalleryModalProps) {
  if (!isOpen) return null;

  const uploadedCount = items.filter((it) => Boolean(it.photoSrc)).length;
  const totalCount = items.length;
  const pct = totalCount > 0 ? Math.round((uploadedCount / totalCount) * 100) : 0;

  // Group into chunks of 6 days (1 operational week per row section)
  const weeks: WeeklyGalleryItem[][] = [];
  for (let i = 0; i < items.length; i += 6) {
    weeks.push(items.slice(i, i + 6));
  }

  return (
    <div className="fixed inset-0 z-[88] flex items-center justify-center bg-slate-900/65 backdrop-blur-xs p-3 sm:p-5">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-5xl max-h-[88vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-4 border-b border-slate-200 bg-slate-50/80 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0">
              <Camera className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                Galeri Foto Makanan per Minggu — {title}
              </h3>
              <div className="flex flex-wrap items-center gap-2 mt-0.5 text-xs text-slate-600">
                <span className="font-semibold tabular-nums">
                  {uploadedCount}/{totalCount} hari terfoto ({pct}%)
                </span>
                {syncState === "synced" && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[10px] font-semibold text-emerald-700">
                    <CheckCircle2 className="w-3 h-3" />
                    Tersinkron Cloud
                  </span>
                )}
                {syncState === "local_only" && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-[10px] font-semibold text-amber-800">
                    <CloudOff className="w-3 h-3" />
                    Tersimpan Lokal
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onRetrySync}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncState === "saving" ? "animate-spin" : ""}`} />
              <span>Sinkron Ulang</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6 bg-slate-50/40">
          {weeks.map((weekItems, wIdx) => {
            const wDone = weekItems.filter((it) => Boolean(it.photoSrc)).length;
            return (
              <div key={wIdx} className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                    Minggu Ke-{wIdx + 1} (Hari {weekItems[0]?.hariKe}–{weekItems[weekItems.length - 1]?.hariKe})
                  </h4>
                  <span
                    className={`text-[11px] font-bold tabular-nums px-2 py-0.5 rounded-md ${
                      wDone === weekItems.length
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    {wDone}/{weekItems.length} Lengkap
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                  {weekItems.map((it) => (
                    <div
                      key={it.hariKe}
                      className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-xs flex flex-col"
                    >
                      <div className="aspect-[4/3] bg-slate-100 relative group overflow-hidden">
                        {it.photoSrc ? (
                          <>
                            <img
                              src={it.photoSrc}
                              alt={`Hari ${it.hariKe}`}
                              onClick={() => onPreview(it.hariKe)}
                              className="w-full h-full object-cover cursor-pointer transition-transform group-hover:scale-105"
                            />
                            <div className="absolute top-1.5 right-1.5 flex items-center gap-1 opacity-95 sm:opacity-0 sm:group-hover:opacity-100 transition">
                              <button
                                type="button"
                                onClick={() => onOpenCrop(it.hariKe, it.photoSrc)}
                                className="p-1 rounded-md bg-slate-900/75 hover:bg-slate-900 text-white cursor-pointer"
                                title="Potong & Perbesar"
                              >
                                <Crop className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onRotate(it.hariKe)}
                                className="p-1 rounded-md bg-slate-900/75 hover:bg-slate-900 text-white cursor-pointer"
                                title="Putar 90°"
                              >
                                <RotateCw className="w-3 h-3" />
                              </button>
                            </div>
                          </>
                        ) : (
                          <label className="w-full h-full flex flex-col items-center justify-center gap-1 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50/50 cursor-pointer transition">
                            <Upload className="w-5 h-5" />
                            <span className="text-[10px] font-semibold">Unggah</span>
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                e.target.value = "";
                                if (f) onUploadFile(it.hariKe, f);
                              }}
                            />
                          </label>
                        )}
                      </div>

                      <div className="p-2 flex-1 flex flex-col justify-between gap-1">
                        <div>
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[11px] font-extrabold text-slate-900">
                              H-{it.hariKe}
                            </span>
                            {it.photoSrc && (
                              <span
                                className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${
                                  it.posted
                                    ? "bg-emerald-50 text-emerald-700"
                                    : "bg-amber-50 text-amber-700"
                                }`}
                              >
                                {it.posted ? "Post" : "Draft"}
                              </span>
                            )}
                          </div>
                          <p className="text-[10px] text-slate-500 truncate" title={it.menuTitle}>
                            {it.label || it.dateStr}
                          </p>
                          <p className="text-[10px] font-medium text-slate-700 truncate" title={it.menuTitle}>
                            {it.menuTitle || "Belum ada nama menu"}
                          </p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
