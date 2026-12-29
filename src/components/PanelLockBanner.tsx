/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from "react";
import { AlertCircle, CheckCircle2, Lock, ShieldCheck, Unlock, X } from "lucide-react";
import { PanelLockKey } from "../types";

interface PanelLockBannerProps {
  panelId: PanelLockKey;
  lockedTitle: string;
  lockedDescription: string;
  unlockedDescription: string;
  isLocked: boolean;
  onToggleLock?: (nextLocked: boolean) => Promise<void> | void;
}

export default function PanelLockBanner({
  panelId,
  lockedTitle,
  lockedDescription,
  unlockedDescription,
  isLocked,
  onToggleLock,
}: PanelLockBannerProps) {
  const [isUpdating, setIsUpdating] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "warning";
    text: string;
  } | null>(null);

  const showLocalFeedback = (type: "success" | "warning", text: string) => {
    setFeedback({ type, text });
    setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  };

  const handleToggle = async () => {
    if (!onToggleLock || isUpdating) return;
    const nextLocked = !isLocked;
    setIsUpdating(true);
    try {
      await onToggleLock(nextLocked);
      showLocalFeedback(
        nextLocked ? "success" : "warning",
        nextLocked
          ? `${lockedTitle} — terkunci & tersimpan cepat di perangkat berkapasitas besar; sinkronisasi cloud berjalan otomatis di latar belakang.`
          : "Kunci panel dibuka. Silakan lakukan perubahan, lalu klik Simpan & Kunci Konfirmasi kembali."
      );
    } finally {
      setIsUpdating(false);
    }
  };

  return (
    <div className="space-y-3 no-print">
      {feedback && (
        <div
          className={`p-3.5 rounded-2xl border flex items-center justify-between gap-3 text-xs font-semibold shadow-xs ${
            feedback.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-900"
              : "bg-amber-50 border-amber-200 text-amber-900"
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-1 hover:bg-black/5 rounded-lg transition cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div
        id={`panel-lock-status-banner-${panelId}`}
        className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
          isLocked
            ? "bg-emerald-50/90 border-emerald-300 text-emerald-950"
            : "bg-slate-50 border-slate-200 text-slate-800"
        }`}
      >
        <div className="flex items-start gap-3">
          <div
            className={`p-2 rounded-xl shrink-0 ${
              isLocked ? "bg-emerald-600 text-white" : "bg-amber-100 text-amber-700"
            }`}
          >
            {isLocked ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
          </div>
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-extrabold uppercase tracking-wide">
                {isLocked
                  ? lockedTitle
                  : "Mode Edit Terbuka — Data Belum Dikunci Konfirmasi"}
              </span>
              {isLocked && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-bold">
                  <ShieldCheck className="w-3 h-3" /> Aman dari Perubahan Otomatis
                </span>
              )}
            </div>
            <p className="text-xs opacity-80 leading-relaxed">
              {isLocked ? lockedDescription : unlockedDescription}
            </p>
          </div>
        </div>

        {onToggleLock && (
          <div className="flex items-center gap-2 shrink-0">
            {isLocked ? (
              <button
                type="button"
                id={`btn-unlock-panel-${panelId}`}
                disabled={isUpdating}
                onClick={handleToggle}
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-xs transition cursor-pointer whitespace-nowrap disabled:opacity-60"
              >
                <Unlock className="w-3.5 h-3.5" />
                <span>{isUpdating ? "Membuka..." : "Buka Kunci untuk Mengubah"}</span>
              </button>
            ) : (
              <button
                type="button"
                id={`btn-lock-panel-${panelId}`}
                disabled={isUpdating}
                onClick={handleToggle}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-xs transition cursor-pointer whitespace-nowrap disabled:opacity-60"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>{isUpdating ? "Mengunci..." : "Simpan & Kunci Konfirmasi"}</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
