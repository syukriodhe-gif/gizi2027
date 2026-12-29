/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from "react";
import { Calendar, CheckCircle2, Lock, Save, Settings2, Unlock, X } from "lucide-react";
import SaveLockStatusBar, { WorkspaceSaveSyncProps } from "./SaveLockStatusBar";
import {
  findCurrentPlanningDay,
  formatIndonesianDate,
  getDateLockKey,
  getTodayLocalIso,
  isDateLockedInList,
} from "../utils/menuSchedule";

interface UniformWorkingDayPanelProps {
  dates: string[];
  totalDays?: number;
  selectedDay: number;
  onSelectDay?: (dayNum: number) => void;
  /** Optional multi-select mode (used by PO Bahan) */
  multiSelect?: boolean;
  selectedDays?: number[];
  onToggleMultiDay?: (dayNum: number) => void;
  onSelectAllMultiDays?: () => void;
  onClearMultiDays?: () => void;
  /** Per-panel per-date lock keys & toggle handler */
  lockedDateKeys?: string[];
  filledDayNumbers?: number[];
  panelLabel?: string;
  onToggleDateLock?: (
    dayNum: number,
    dateKey: string,
    nextLocked: boolean
  ) => Promise<void> | void;
  /** Legacy compatibility props (optional) */
  isScheduleLocked?: boolean;
  lockedMaxDay?: number;
  onActiveDayChange?: (dayNum: number) => void;
  onToggleScheduleLock?: (nextLocked: boolean) => Promise<void> | void;
  /** Optional callback to open centralized Konfirmasi Tanggal Perencanaan */
  onOpenGlobalScheduleConfig?: () => void;
  /** Optional panel-specific extra controls */
  rightExtra?: React.ReactNode;
  todayIso?: string;
  panelIdPrefix?: string;
  saveSync?: WorkspaceSaveSyncProps;
}

export default function UniformWorkingDayPanel({
  dates,
  totalDays: totalDaysProp,
  selectedDay,
  onSelectDay,
  multiSelect = false,
  selectedDays = [],
  onToggleMultiDay,
  onSelectAllMultiDays,
  onClearMultiDays,
  lockedDateKeys = [],
  filledDayNumbers,
  panelLabel = "Lembar Kerja",
  onToggleDateLock,
  onActiveDayChange,
  onOpenGlobalScheduleConfig,
  rightExtra,
  todayIso: todayIsoProp,
  panelIdPrefix = "uniform-day",
  saveSync,
}: UniformWorkingDayPanelProps) {
  const [lockFeedback, setLockFeedback] = useState<{
    type: "locked" | "unlocked";
    message: string;
  } | null>(null);
  const [isSavingLock, setIsSavingLock] = useState(false);

  const todayIso = todayIsoProp || getTodayLocalIso();
  const effectiveTotalDays = Math.max(
    totalDaysProp || 0,
    Array.isArray(dates) ? dates.length : 0,
    1
  );

  const todayExactIndex = Array.isArray(dates)
    ? dates.findIndex((d) => d === todayIso)
    : -1;
  const currentPlanningDay = findCurrentPlanningDay(dates, todayIso);

  const activeDay = Math.min(Math.max(1, selectedDay || 1), effectiveTotalDays);
  const activeDateStr = dates?.[activeDay - 1] || "";
  const formattedActiveDate = activeDateStr
    ? formatIndonesianDate(activeDateStr)
    : `Hari Kerja Ke-${activeDay}`;

  const activeDateKey = getDateLockKey(dates, activeDay);
  const isActiveDayLocked = isDateLockedInList(lockedDateKeys, dates, activeDay);
  const lockedCount = Array.from({ length: effectiveTotalDays }).filter((_, idx) =>
    isDateLockedInList(lockedDateKeys, dates, idx + 1)
  ).length;

  const handleSaveAndToggleLock = async () => {
    if (!onToggleDateLock || isSavingLock) return;
    const nextLocked = !isActiveDayLocked;
    setIsSavingLock(true);
    try {
      await onToggleDateLock(activeDay, activeDateKey, nextLocked);
      setLockFeedback(
        nextLocked
          ? {
              type: "locked",
              message: `Hari ${activeDay} (${formattedActiveDate}) pada ${panelLabel} telah disimpan & dikunci. Data inputan pada tanggal ini dilindungi dari perubahan.`,
            }
          : {
              type: "unlocked",
              message: `Kunci tanggal Hari ${activeDay} (${formattedActiveDate}) pada ${panelLabel} dibuka. Data pada tanggal ini dapat diubah kembali.`,
            }
      );
    } finally {
      setIsSavingLock(false);
    }
  };

  return (
    <div
      id={`${panelIdPrefix}-panel`}
      className="bg-white p-3 sm:p-4 rounded-xl sm:rounded-2xl border border-slate-200/80 shadow-xs space-y-2.5 sm:space-y-3 no-print"
    >
      {/* Top Header Row: Day count, active planning readout, Save & Lock Worksheet CTA */}
      <div className="flex items-center justify-between gap-2.5 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 uppercase tracking-wider">
            <Calendar className="w-4 h-4 text-slate-400 shrink-0" />
            <span>PILIH HARI KERJA ({effectiveTotalDays} HARI TERJADWAL)</span>
          </div>

          {todayExactIndex >= 0 ? (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-lg">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span>
                Berada di Perencanaan: Hari {todayExactIndex + 1} ·{" "}
                {formatIndonesianDate(todayIso)}
              </span>
            </span>
          ) : dates.length > 0 ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-lg">
              <span>Rujukan Hari: Hari {currentPlanningDay}</span>
            </span>
          ) : null}

          {lockedCount > 0 && (
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-lg tabular-nums">
              <Lock className="w-3 h-3 text-emerald-600 shrink-0" />
              <span>
                {lockedCount}/{effectiveTotalDays} Tgl Terkunci
              </span>
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {saveSync && (
            <SaveLockStatusBar
              saveSync={saveSync}
              lockInfo={{
                isLocked: isActiveDayLocked,
                lockedCount,
                totalCount: effectiveTotalDays,
                label: isActiveDayLocked ? `H-${activeDay} Terkunci` : "Mode Edit Terbuka",
              }}
              variant="compact"
            />
          )}

          {rightExtra}

          {multiSelect ? (
            <div className="flex items-center gap-1.5 flex-wrap">
              {onSelectAllMultiDays && (
                <button
                  type="button"
                  onClick={onSelectAllMultiDays}
                  className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 text-[11px] font-bold transition cursor-pointer"
                >
                  Pilih Semua
                </button>
              )}
              {onClearMultiDays && (
                <button
                  type="button"
                  onClick={onClearMultiDays}
                  className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[11px] font-bold transition cursor-pointer"
                >
                  Kosongkan
                </button>
              )}
              <span className="text-xs font-bold text-indigo-700 bg-indigo-50 border border-indigo-100 px-2.5 py-1 rounded-lg tabular-nums">
                Aktif: {selectedDays.length}/{effectiveTotalDays} Hari Dipilih
              </span>
            </div>
          ) : (
            <span className="text-xs font-bold text-indigo-700 bg-indigo-50 border border-indigo-100 px-2.5 py-1 rounded-lg tabular-nums">
              Aktif: Hari {activeDay} · {formattedActiveDate}
            </span>
          )}

          {onOpenGlobalScheduleConfig && (
            <button
              type="button"
              onClick={onOpenGlobalScheduleConfig}
              title="Lihat dan atur jadwal tanggal perencanaan"
              className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-700 text-[11px] font-bold inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
            >
              <Settings2 className="w-3.5 h-3.5 text-slate-600" />
              <span>Atur Tanggal</span>
            </button>
          )}

          {/* Image 3 button converted into "Simpan & Kunci Lembar Kerja" per active date across all panels */}
          <button
            type="button"
            id={`${panelIdPrefix}-btn-save-lock-day`}
            disabled={!onToggleDateLock || isSavingLock}
            onClick={handleSaveAndToggleLock}
            title={
              isActiveDayLocked
                ? `Tanggal Hari ${activeDay} terkunci. Klik untuk membuka kunci lembar kerja Hari ${activeDay}.`
                : `Simpan semua perubahan dan kunci inputan Hari ${activeDay} (${formattedActiveDate}) pada ${panelLabel}.`
            }
            className={`px-3 py-1.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 border transition cursor-pointer whitespace-nowrap disabled:opacity-60 ${
              isActiveDayLocked
                ? "bg-emerald-50 hover:bg-amber-50 border-emerald-500 hover:border-amber-400 text-emerald-800 hover:text-amber-900"
                : "bg-emerald-600 hover:bg-emerald-700 border-emerald-600 text-white shadow-xs"
            }`}
          >
            {isActiveDayLocked ? (
              <>
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {isSavingLock
                    ? "Membuka..."
                    : `Terkunci (H-${activeDay}) · Buka Kunci`}
                </span>
              </>
            ) : (
              <>
                <Save className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {isSavingLock ? "Menyimpan..." : "Simpan & Kunci Lembar Kerja"}
                </span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Inline protection status when active date is locked */}
      {isActiveDayLocked && (
        <div className="px-3.5 py-2 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-950 text-xs font-semibold flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
            <span>
              <strong>Data Hari {activeDay} ({formattedActiveDate}) Terkunci:</strong>{" "}
              Seluruh inputan pada tanggal ini dilindungi dari perubahan. Klik{" "}
              <strong>Terkunci (H-{activeDay}) · Buka Kunci</strong> jika ingin mengedit kembali, atau pilih tanggal lain yang belum dikunci.
            </span>
          </div>
          {onToggleDateLock && (
            <button
              type="button"
              disabled={isSavingLock}
              onClick={handleSaveAndToggleLock}
              className="px-2.5 py-1 rounded-lg bg-white hover:bg-amber-50 border border-emerald-400 text-emerald-900 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Unlock className="w-3 h-3" />
              Buka Kunci H-{activeDay}
            </button>
          )}
        </div>
      )}

      {/* Transient feedback banner after locking/unlocking */}
      {lockFeedback && !isActiveDayLocked && (
        <div className="px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs font-semibold flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Unlock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
            <span>{lockFeedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setLockFeedback(null)}
            className="p-1 text-amber-700 hover:text-amber-950 cursor-pointer"
            aria-label="Tutup pemberitahuan"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Uniform Day Cards Grid: each date can be individually locked/unlocked and clicked freely */}
      <div className="flex flex-wrap gap-2">
        {Array.from({ length: effectiveTotalDays }).map((_, i) => {
          const dayNum = i + 1;
          const isDayLocked = isDateLockedInList(lockedDateKeys, dates, dayNum);
          const isDayFilled = filledDayNumbers ? filledDayNumbers.includes(dayNum) : false;
          const isSelected = multiSelect
            ? selectedDays.includes(dayNum)
            : activeDay === dayNum;
          const dateStr = dates?.[i] || "";
          const isTodayCard = Boolean(dateStr && dateStr === todayIso);

          return (
            <button
              key={dayNum}
              id={`${panelIdPrefix}-btn-day-${dayNum}`}
              type="button"
              title={
                isDayLocked
                  ? `Hari ${dayNum} (${formatIndonesianDate(dateStr)}) sudah disimpan & dikunci`
                  : isDayFilled
                  ? `Hari ${dayNum} (${formatIndonesianDate(dateStr)}) sudah ada data terisi (belum dikunci)`
                  : `Pilih Hari ${dayNum} (${formatIndonesianDate(dateStr)})`
              }
              onClick={() => {
                setLockFeedback(null);
                if (multiSelect) {
                  onToggleMultiDay?.(dayNum);
                  onSelectDay?.(dayNum);
                } else {
                  onSelectDay?.(dayNum);
                }
                onActiveDayChange?.(dayNum);
              }}
              className={`relative px-3 py-2 rounded-xl text-left border transition cursor-pointer min-w-[118px] ${
                isSelected
                  ? "bg-indigo-600 text-white border-indigo-600 shadow-xs"
                  : isDayLocked
                  ? "bg-emerald-50/70 hover:bg-emerald-100/70 text-emerald-950 border-emerald-400"
                  : isTodayCard
                  ? "bg-sky-50/70 hover:bg-sky-100/70 text-slate-900 border-sky-300"
                  : "bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200"
              }`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <span
                  className={`text-[10px] font-extrabold uppercase tracking-wide ${
                    isSelected
                      ? "text-indigo-100"
                      : isDayLocked
                      ? "text-emerald-700"
                      : isTodayCard
                      ? "text-sky-700"
                      : "text-slate-500"
                  }`}
                >
                  HARI {dayNum}
                </span>

                <div className="flex items-center gap-1 shrink-0">
                  {isDayFilled && !isDayLocked && (
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        isSelected ? "bg-emerald-300" : "bg-indigo-500"
                      }`}
                      title="Tanggal terisi"
                    />
                  )}
                  {isDayLocked && (
                    <span
                      className={`inline-flex items-center gap-0.5 text-[9px] font-extrabold px-1 py-0.5 rounded ${
                        isSelected
                          ? "bg-emerald-500/30 text-emerald-100"
                          : "bg-emerald-100 text-emerald-800"
                      }`}
                    >
                      <Lock className="w-2.5 h-2.5 shrink-0" />
                    </span>
                  )}
                </div>
              </div>
              <span
                className={`text-[11px] font-semibold block mt-0.5 whitespace-nowrap ${
                  isSelected ? "text-white" : "text-slate-600"
                }`}
              >
                {dateStr ? formatIndonesianDate(dateStr) : `Hari Kerja ${dayNum}`}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
