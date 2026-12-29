/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Calendar,
  CalendarOff,
  CalendarPlus,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Lock,
  RotateCcw,
  X,
} from "lucide-react";
import {
  MasterMenuDurationType,
  MasterMenuScheduleConfig,
} from "../types";
import {
  SCHEDULE_DURATION_OPTIONS,
  computeNextPeriodStart,
  findCurrentPlanningDay,
  formatIndonesianDate,
  generateBaseScheduleDates,
  generateScheduleDates,
  getDurationBadgeLabel,
  groupDatesIntoWeeks,
  isDateLockedInList,
} from "../utils/menuSchedule";

interface GlobalScheduleControlBarProps {
  scheduleConfig: MasterMenuScheduleConfig;
  plannedDates: string[];
  todayIso: string;
  isScheduleLocked?: boolean;
  lockedFoodCostKeys?: string[];
  lockedAllPanelKeys?: string[];
  filledFoodCostDays?: number[];
  activeTabLabel?: string;
  activeTabFilledCount?: number;
  activeTabLockedCount?: number;
  isOpen: boolean;
  onToggleOpen: () => void;
  onApplySchedule: (
    nextConfig: MasterMenuScheduleConfig,
    explicitDates?: string[],
    opts?: { showToast?: boolean; closeAfter?: boolean; isNewPlan?: boolean }
  ) => void;
}

export function GlobalScheduleTriggerButton({
  scheduleConfig,
  plannedDates,
  todayIso,
  activeTabLabel = "Lembar Kerja",
  activeTabFilledCount = 0,
  activeTabLockedCount = 0,
  isOpen,
  onToggleOpen,
}: Pick<
  GlobalScheduleControlBarProps,
  | "scheduleConfig"
  | "plannedDates"
  | "todayIso"
  | "activeTabLabel"
  | "activeTabFilledCount"
  | "activeTabLockedCount"
  | "isOpen"
  | "onToggleOpen"
>) {
  const totalDays = Math.max(plannedDates.length, 1);
  const currentPlanningDay = findCurrentPlanningDay(plannedDates, todayIso);
  const isTodayInPlan = plannedDates.includes(todayIso);
  const activeDateStr = isTodayInPlan
    ? todayIso
    : plannedDates[currentPlanningDay - 1] || plannedDates[0] || todayIso;

  const holidayCount = useMemo(() => {
    const baseDates = generateBaseScheduleDates(scheduleConfig);
    const minD = baseDates[0] || plannedDates[0] || "";
    const maxD = baseDates[baseDates.length - 1] || plannedDates[plannedDates.length - 1] || "";
    const baseSet = new Set(baseDates);
    return (scheduleConfig.holidayDates || []).filter(
      (h) =>
        Boolean(h) &&
        !plannedDates.includes(h) &&
        (baseSet.has(h) || (minD && maxD && h >= minD && h <= maxD))
    ).length;
  }, [scheduleConfig, plannedDates]);

  const compactDateLabel = (() => {
    const full = formatIndonesianDate(activeDateStr);
    const match = /(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/.exec(full);
    if (!match) return full;
    return `${match[1]} ${match[2].slice(0, 3)} ${match[3]}`;
  })();

  const allFilled = activeTabFilledCount >= totalDays && totalDays > 0;
  const hasLocked = activeTabLockedCount > 0;

  return (
    <button
      id="btn-global-schedule-trigger"
      type="button"
      onClick={onToggleOpen}
      title={`Atur minggu perencanaan, tandai tanggal libur, atau buat perencanaan baru (${activeTabLabel})`}
      className={`w-full xl:w-auto max-w-full min-w-0 inline-flex items-center justify-between xl:justify-start gap-1.5 sm:gap-2 rounded-xl xl:rounded-lg px-3 xl:px-2.5 py-2 xl:py-1 min-h-[42px] xl:min-h-0 border text-[11px] transition cursor-pointer xl:whitespace-nowrap xl:shrink-0 ${
        isOpen
          ? "bg-indigo-50 border-indigo-400 text-indigo-900"
          : hasLocked || allFilled
          ? "bg-emerald-50/80 hover:bg-emerald-100/80 border-emerald-300 text-emerald-950"
          : "bg-white xl:bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700 shadow-2xs xl:shadow-none"
      }`}
    >
      <span className="flex items-center gap-1.5 min-w-0 flex-1 xl:flex-initial">
        <Calendar className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
        <span className="font-bold text-emerald-800 shrink-0 hidden sm:inline">Konfirmasi Tanggal</span>
        <span className="font-bold text-emerald-800 shrink-0 sm:hidden">Tanggal</span>
        <span className="text-slate-300 shrink-0" aria-hidden="true">·</span>
        <span className="font-semibold text-slate-800 tabular-nums truncate">
          {isTodayInPlan ? `Hari ${currentPlanningDay}/${totalDays}` : `${totalDays} Hari`} · {compactDateLabel}
        </span>
        {holidayCount > 0 && (
          <>
            <span className="text-slate-300 hidden sm:inline shrink-0" aria-hidden="true">·</span>
            <span className="font-bold text-rose-700 tabular-nums hidden sm:inline shrink-0">{holidayCount} Libur</span>
          </>
        )}
        <span className="text-slate-300 shrink-0" aria-hidden="true">·</span>
        <span
          id="global-schedule-date-status"
          className={`inline-flex items-center gap-1 font-extrabold tabular-nums shrink-0 ${
            allFilled || hasLocked ? "text-emerald-700" : "text-amber-700"
          }`}
        >
          {hasLocked && <Lock className="w-3 h-3 text-emerald-600 shrink-0" />}
          {!hasLocked && allFilled && (
            <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
          )}
          <span className="hidden sm:inline">
            {activeTabLabel}: {activeTabFilledCount}/{totalDays} Tgl Terisi
            {hasLocked ? ` · ${activeTabLockedCount} Terkunci` : ""}
          </span>
          <span className="sm:hidden">
            {activeTabFilledCount}/{totalDays}
          </span>
        </span>
      </span>
      {isOpen ? (
        <ChevronUp className="w-4 h-4 xl:w-3.5 xl:h-3.5 text-slate-500 shrink-0" />
      ) : (
        <ChevronDown className="w-4 h-4 xl:w-3.5 xl:h-3.5 text-slate-500 shrink-0" />
      )}
    </button>
  );
}

export default function GlobalScheduleControlBar({
  scheduleConfig,
  plannedDates,
  todayIso,
  lockedFoodCostKeys = [],
  lockedAllPanelKeys = [],
  filledFoodCostDays = [],
  isOpen,
  onToggleOpen,
  onApplySchedule,
}: GlobalScheduleControlBarProps) {
  const effectiveLockedKeys = useMemo(
    () => Array.from(new Set([...lockedFoodCostKeys, ...lockedAllPanelKeys])),
    [lockedFoodCostKeys, lockedAllPanelKeys]
  );

  const suggestedNextStart = useMemo(
    () =>
      computeNextPeriodStart(plannedDates, scheduleConfig.workDaysPerWeek) ||
      todayIso,
    [plannedDates, scheduleConfig.workDaysPerWeek, todayIso]
  );

  const [showNewPlanForm, setShowNewPlanForm] = useState<boolean>(false);
  const [newPlanDuration, setNewPlanDuration] = useState<MasterMenuDurationType>(
    scheduleConfig.durationType === "1_hari" ? "1_minggu" : scheduleConfig.durationType
  );
  const [newPlanStartDate, setNewPlanStartDate] = useState<string>(suggestedNextStart);
  const [newPlanMonth, setNewPlanMonth] = useState<string>(suggestedNextStart.slice(0, 7));
  const [scheduleNotice, setScheduleNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!showNewPlanForm) {
      setNewPlanStartDate(suggestedNextStart);
      setNewPlanMonth(suggestedNextStart.slice(0, 7));
      setNewPlanDuration(
        scheduleConfig.durationType === "1_hari" ? "1_minggu" : scheduleConfig.durationType
      );
    }
  }, [suggestedNextStart, scheduleConfig.durationType, showNewPlanForm]);

  const baseDates = useMemo(
    () => generateBaseScheduleDates(scheduleConfig),
    [scheduleConfig]
  );

  const holidayList = useMemo<string[]>(
    () =>
      Array.from(
        new Set<string>(
          (scheduleConfig.holidayDates || [])
            .map((d) => (typeof d === "string" ? d.trim() : ""))
            .filter((d): d is string => /^\d{4}-\d{2}-\d{2}$/.test(d))
        )
      ),
    [scheduleConfig.holidayDates]
  );

  const holidaySet = useMemo<Set<string>>(() => new Set<string>(holidayList), [holidayList]);

  // Merge active dates + holiday dates belonging to the current planning window
  const gridDates = useMemo<string[]>(() => {
    const windowMin = baseDates[0] || plannedDates[0] || "";
    const windowMax = baseDates[baseDates.length - 1] || plannedDates[plannedDates.length - 1] || "";
    const baseSet = new Set<string>(baseDates);
    const inWindowHolidays = holidayList.filter(
      (h) =>
        !plannedDates.includes(h) &&
        (baseSet.has(h) || (windowMin && windowMax && h >= windowMin && h <= windowMax))
    );
    return Array.from(new Set<string>([...plannedDates, ...inWindowHolidays])).sort();
  }, [baseDates, plannedDates, holidayList]);

  const holidayCount = gridDates.filter((d) => !plannedDates.includes(d) && holidaySet.has(d)).length;
  const totalDays = Math.max(plannedDates.length, 1);
  const weekBlocks = useMemo(() => groupDatesIntoWeeks(plannedDates), [plannedDates]);
  const todayExactIdx = plannedDates.findIndex((d) => d === todayIso);
  const currentPlanningDay = findCurrentPlanningDay(plannedDates, todayIso);

  if (!isOpen) return null;

  const handleSelectDuration = (durationType: MasterMenuDurationType) => {
    setScheduleNotice(null);
    const calendarMonth =
      scheduleConfig.calendarMonth ||
      (scheduleConfig.startDate ? scheduleConfig.startDate.slice(0, 7) : todayIso.slice(0, 7));
    onApplySchedule({
      ...scheduleConfig,
      durationType,
      calendarMonth,
    });
  };

  const handleStartDateChange = (newStartDate: string) => {
    if (!newStartDate) return;
    setScheduleNotice(null);
    onApplySchedule({
      ...scheduleConfig,
      startDate: newStartDate,
      calendarMonth: newStartDate.slice(0, 7),
    });
  };

  const handleCalendarMonthChange = (newMonth: string) => {
    if (!newMonth) return;
    setScheduleNotice(null);
    onApplySchedule({
      ...scheduleConfig,
      calendarMonth: newMonth,
      startDate: `${newMonth}-01`,
    });
  };

  const handleWorkDaysChange = (workDaysPerWeek: 5 | 6 | 7) => {
    setScheduleNotice(null);
    onApplySchedule({
      ...scheduleConfig,
      workDaysPerWeek,
    });
  };

  const handleSingleDateChange = (plannedIdx: number, val: string) => {
    const dayNum = plannedIdx + 1;
    if (isDateLockedInList(effectiveLockedKeys, plannedDates, dayNum) || !val) return;
    setScheduleNotice(null);
    const updatedDates = [...plannedDates];
    updatedDates[plannedIdx] = val;
    const nextHolidays = (scheduleConfig.holidayDates || []).filter((h) => h !== val);
    onApplySchedule(
      {
        ...scheduleConfig,
        holidayDates: nextHolidays,
      },
      updatedDates
    );
  };

  const handleToggleHoliday = (dateStr: string) => {
    const isCurrentlyHoliday = !plannedDates.includes(dateStr) && holidaySet.has(dateStr);

    if (isCurrentlyHoliday) {
      const nextHolidays = (scheduleConfig.holidayDates || []).filter((d) => d !== dateStr);
      const nextActive = Array.from(new Set([...plannedDates, dateStr])).sort();
      setScheduleNotice(null);
      onApplySchedule(
        {
          ...scheduleConfig,
          holidayDates: nextHolidays,
        },
        nextActive
      );
      return;
    }

    const plannedIdx = plannedDates.indexOf(dateStr);
    const dayNum = plannedIdx + 1;
    if (plannedIdx >= 0 && isDateLockedInList(effectiveLockedKeys, plannedDates, dayNum)) {
      setScheduleNotice(
        `Hari ${dayNum} (${formatIndonesianDate(dateStr)}) sudah terkunci sehingga tidak dapat ditandai libur.`
      );
      return;
    }

    if (plannedDates.length <= 1) {
      setScheduleNotice("Minimal 1 tanggal aktif harus tersedia agar lembar kerja tetap tampil.");
      return;
    }

    const nextHolidays = Array.from(
      new Set([...(scheduleConfig.holidayDates || []), dateStr])
    ).sort();
    const nextActive = plannedDates.filter((d) => d !== dateStr);
    setScheduleNotice(null);
    onApplySchedule(
      {
        ...scheduleConfig,
        holidayDates: nextHolidays,
      },
      nextActive
    );
  };

  const handleCreateNewPlan = () => {
    const startIso =
      newPlanDuration === "1_bulan"
        ? `${newPlanMonth || todayIso.slice(0, 7)}-01`
        : newPlanStartDate || suggestedNextStart;
    const calMonth =
      newPlanDuration === "1_bulan"
        ? newPlanMonth || startIso.slice(0, 7)
        : startIso.slice(0, 7);

    const nextCfg: MasterMenuScheduleConfig = {
      durationType: newPlanDuration,
      startDate: startIso,
      calendarMonth: calMonth,
      workDaysPerWeek: scheduleConfig.workDaysPerWeek || 5,
      holidayDates: [],
    };
    const nextDates = generateScheduleDates(nextCfg);
    setShowNewPlanForm(false);
    setScheduleNotice(null);
    onApplySchedule(nextCfg, nextDates, {
      showToast: true,
      closeAfter: true,
      isNewPlan: true,
    });
  };

  const filledFcCount = filledFoodCostDays.length;
  const lockedFcCount = plannedDates.filter((_, idx) =>
    isDateLockedInList(lockedFoodCostKeys, plannedDates, idx + 1)
  ).length;

  return (
    <div
      id="global-schedule-confirmation-panel"
      className="bg-slate-50/95 border border-slate-200 xl:border-x-0 xl:border-t-0 xl:border-b rounded-xl xl:rounded-none px-2 sm:px-3 xl:px-6 py-2.5 sm:py-3 xl:py-4 no-print"
    >
      <div className="max-w-7xl mx-auto bg-white rounded-xl sm:rounded-2xl border border-slate-200 p-3 sm:p-4 xl:p-5 space-y-3 sm:space-y-4 shadow-sm">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-slate-900">
              <Calendar className="w-5 h-5 text-emerald-700 shrink-0" />
              <h2 className="text-base font-bold tracking-tight">
                Kontrol Perencanaan Tanggal Semua Lembar Kerja ({totalDays} Hari Aktif)
              </h2>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200 tabular-nums">
                Food Cost: {filledFcCount}/{totalDays} Tgl Terisi
              </span>
              {holidayCount > 0 && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-800 border border-rose-200 tabular-nums">
                  {holidayCount} Tgl Libur
                </span>
              )}
              {lockedFcCount > 0 && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-300 tabular-nums">
                  <Lock className="w-3 h-3 text-emerald-600" />
                  {lockedFcCount} Terkunci
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500">
              Pilih durasi minggu terlebih dahulu lalu tandai <strong className="text-rose-700">Libur</strong> pada tanggal tidak beroperasi agar tidak tampil di seluruh lembar kerja.
            </p>
          </div>

          <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
            <button
              id="btn-open-new-planning"
              type="button"
              onClick={() => setShowNewPlanForm((prev) => !prev)}
              className={`px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                showNewPlanForm
                  ? "bg-slate-200 text-slate-800 hover:bg-slate-300"
                  : scheduleConfig.durationType === "1_bulan"
                  ? "bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs"
                  : "bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs"
              }`}
            >
              <CalendarPlus className="w-4 h-4 shrink-0" />
              <span>{showNewPlanForm ? "Tutup Form Baru" : "+ Buat Perencanaan Baru"}</span>
            </button>
            <button
              type="button"
              onClick={onToggleOpen}
              className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer shrink-0"
              title="Tutup panel perencanaan tanggal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Simple Inline New Plan Panel */}
        {showNewPlanForm && (
          <div
            id="panel-new-planning-form"
            className="p-4 rounded-xl bg-emerald-50/80 border border-emerald-200 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-extrabold text-emerald-950 uppercase tracking-wide">
                  Buat Perencanaan Baru (Semua Lembar Kerja Baru)
                </h3>
                <p className="text-[11px] text-emerald-900/80 mt-0.5">
                  Pilih minggu &amp; tanggal mulai baru. Tanggal yang terlewatkan otomatis dikosongkan dan data periode lama tetap tersimpan aman di Arsip.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
              <div className="lg:col-span-6 space-y-1">
                <label className="text-[11px] font-bold text-emerald-950 block">
                  1. Pilih Durasi Minggu (Maks. 1 Bulan)
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 bg-white p-1 rounded-xl border border-emerald-200">
                  {SCHEDULE_DURATION_OPTIONS.map((opt) => {
                    const isActive = newPlanDuration === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setNewPlanDuration(opt.value)}
                        className={`px-2 py-1.5 rounded-lg text-xs font-bold transition text-center cursor-pointer whitespace-nowrap ${
                          isActive
                            ? "bg-emerald-600 text-white shadow-xs"
                            : "text-slate-700 hover:bg-emerald-50"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="lg:col-span-3 space-y-1">
                <label className="text-[11px] font-bold text-emerald-950 block">
                  {newPlanDuration === "1_bulan"
                    ? "2. Pilih Bulan Baru"
                    : "2. Pilih Tanggal Mulai Baru"}
                </label>
                {newPlanDuration === "1_bulan" ? (
                  <input
                    id="input-new-plan-month"
                    type="month"
                    value={newPlanMonth}
                    onChange={(e) => setNewPlanMonth(e.target.value)}
                    className="w-full px-3 py-1.5 bg-white border border-emerald-300 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                  />
                ) : (
                  <input
                    id="input-new-plan-start-date"
                    type="date"
                    value={newPlanStartDate}
                    onChange={(e) => setNewPlanStartDate(e.target.value)}
                    className="w-full px-3 py-1.5 bg-white border border-emerald-300 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                  />
                )}
              </div>

              <div className="lg:col-span-3 flex items-center gap-2">
                <button
                  id="btn-confirm-new-planning"
                  type="button"
                  onClick={handleCreateNewPlan}
                  className="flex-1 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold cursor-pointer transition whitespace-nowrap"
                >
                  Mulai Lembar Baru
                </button>
                <button
                  type="button"
                  onClick={() => setShowNewPlanForm(false)}
                  className="px-3 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  Batal
                </button>
              </div>
            </div>
          </div>
        )}

        {/* STEP 1: Choose Week Duration First (1 Minggu .. 1 Bulan Penuh) */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 items-end bg-slate-50/80 p-3.5 rounded-xl border border-slate-200/80">
          <div className="xl:col-span-6 space-y-1">
            <label className="text-[11px] font-bold text-slate-700 block">
              Langkah 1 · Pilih Durasi Minggu Perencanaan (Maks. 1 Bulan)
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 bg-white p-1 rounded-xl border border-slate-200">
              {SCHEDULE_DURATION_OPTIONS.map((opt) => {
                const isActive = scheduleConfig.durationType === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    id={`btn-global-duration-${opt.value}`}
                    onClick={() => handleSelectDuration(opt.value)}
                    className={`px-2 py-1.5 rounded-lg text-xs font-bold transition text-center cursor-pointer whitespace-nowrap ${
                      isActive
                        ? "bg-indigo-600 text-white shadow-xs"
                        : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="xl:col-span-3 space-y-1">
            <label className="text-[11px] font-bold text-slate-700 block">
              {scheduleConfig.durationType === "1_bulan"
                ? "Pilih Bulan Kalender"
                : "Tanggal Mulai Perencanaan"}
            </label>
            {scheduleConfig.durationType === "1_bulan" ? (
              <input
                type="month"
                id="input-global-schedule-month"
                value={scheduleConfig.calendarMonth || scheduleConfig.startDate.slice(0, 7)}
                onChange={(e) => handleCalendarMonthChange(e.target.value)}
                className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
              />
            ) : (
              <input
                type="date"
                id="input-global-schedule-start-date"
                value={scheduleConfig.startDate}
                onChange={(e) => handleStartDateChange(e.target.value)}
                className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
              />
            )}
          </div>

          <div className="xl:col-span-3 space-y-1">
            <label className="text-[11px] font-bold text-slate-700 block">
              Hari Operasional per Minggu
            </label>
            <select
              id="select-global-schedule-workdays"
              value={scheduleConfig.workDaysPerWeek}
              onChange={(e) => handleWorkDaysChange(Number(e.target.value) as 5 | 6 | 7)}
              className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
            >
              <option value={5}>5 Hari (Senin – Jum&apos;at)</option>
              <option value={6}>6 Hari (Senin – Sabtu)</option>
              <option value={7}>7 Hari (Semua Hari)</option>
            </select>
          </div>

          {scheduleConfig.durationType === "1_bulan" && (
            <div className="xl:col-span-12 flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-indigo-800 font-medium">
              <span>
                Batas maksimal 1 perencanaan adalah <strong>1 Bulan Penuh</strong>. Untuk melanjutkan ke tanggal berikutnya (atau melewati tanggal kosong), gunakan <strong>+ Buat Perencanaan Baru</strong>.
              </span>
            </div>
          )}
        </div>

        {/* Inline Feedback Notice */}
        {scheduleNotice && (
          <div
            role="alert"
            className="px-3.5 py-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-semibold flex items-center justify-between gap-2"
          >
            <span className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{scheduleNotice}</span>
            </span>
            <button
              type="button"
              onClick={() => setScheduleNotice(null)}
              className="p-1 text-rose-700 hover:text-rose-950 cursor-pointer"
              aria-label="Tutup pemberitahuan"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* STEP 2: Per-Date Grid with Clickable Holiday ("Libur") Toggle */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-700">
              Langkah 2 · Atur Tanggal &amp; Klik Libur ({totalDays} Hari Aktif{holidayCount > 0 ? ` · ${holidayCount} Libur Disembunyikan` : ""})
            </span>
            <button
              type="button"
              onClick={() => {
                setScheduleNotice(null);
                const cleanCfg: MasterMenuScheduleConfig = {
                  ...scheduleConfig,
                  holidayDates: [],
                };
                onApplySchedule(cleanCfg, generateBaseScheduleDates(cleanCfg));
              }}
              className="text-xs font-semibold text-indigo-600 hover:underline cursor-pointer"
            >
              Reset Tanggal &amp; Hapus Libur
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-7 gap-2">
            {gridDates.map((dStr) => {
              const plannedIdx = plannedDates.indexOf(dStr);
              const isHoliday = plannedIdx < 0 && holidaySet.has(dStr);

              if (isHoliday) {
                return (
                  <div
                    key={dStr}
                    className="p-2 rounded-xl border border-rose-200 bg-rose-50/70 space-y-1.5 transition"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[10px] font-extrabold text-rose-700 font-mono inline-flex items-center gap-1">
                        <CalendarOff className="w-3 h-3" />
                        LIBUR
                      </span>
                      <button
                        type="button"
                        onClick={() => handleToggleHoliday(dStr)}
                        title="Aktifkan kembali tanggal ini di semua lembar kerja"
                        className="px-1.5 py-0.5 rounded bg-white hover:bg-emerald-50 border border-emerald-300 text-emerald-700 text-[10px] font-bold inline-flex items-center gap-0.5 cursor-pointer"
                      >
                        <RotateCcw className="w-2.5 h-2.5" />
                        Aktifkan
                      </button>
                    </div>
                    <div className="px-1.5 py-1 rounded bg-white/70 border border-rose-200/80 text-[11px] font-mono text-rose-700 line-through">
                      {dStr}
                    </div>
                    <span className="text-[10px] text-rose-700/90 font-medium block truncate">
                      {formatIndonesianDate(dStr)}
                    </span>
                  </div>
                );
              }

              const dayNum = plannedIdx + 1;
              const isLockedDay = isDateLockedInList(effectiveLockedKeys, plannedDates, dayNum);
              const isFilledDay = filledFoodCostDays.includes(dayNum);
              const isTodayDay = dStr === todayIso;
              const cannotMarkHoliday = isLockedDay || plannedDates.length <= 1;

              return (
                <div
                  key={dStr}
                  className={`p-2 rounded-xl border space-y-1 transition ${
                    isLockedDay
                      ? "bg-emerald-50/70 border-emerald-300"
                      : isTodayDay
                      ? "bg-indigo-50/60 border-indigo-300"
                      : "bg-slate-50 border-slate-200"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1">
                      <span className="text-[10px] font-extrabold text-slate-700 font-mono">
                        HARI {dayNum}
                      </span>
                      {isFilledDay && (
                        <span
                          className="w-1.5 h-1.5 rounded-full bg-indigo-600"
                          title="Data Food Cost terisi"
                        />
                      )}
                      {isLockedDay && (
                        <Lock
                          className="w-3 h-3 text-emerald-700"
                          aria-label="Tanggal terkunci"
                        />
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={cannotMarkHoliday}
                      onClick={() => handleToggleHoliday(dStr)}
                      title={
                        isLockedDay
                          ? "Tanggal terkunci tidak dapat diliburkan"
                          : plannedDates.length <= 1
                          ? "Minimal 1 tanggal aktif harus tersedia"
                          : "Tandai tanggal ini libur (sembunyikan dari semua lembar kerja)"
                      }
                      className="px-1.5 py-0.5 rounded bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-300 text-slate-600 hover:text-rose-700 disabled:opacity-40 disabled:cursor-not-allowed text-[10px] font-bold cursor-pointer transition"
                    >
                      Libur
                    </button>
                  </div>
                  <input
                    type="date"
                    disabled={isLockedDay}
                    value={dStr}
                    onChange={(e) => handleSingleDateChange(plannedIdx, e.target.value)}
                    className="w-full bg-white disabled:bg-slate-100 disabled:text-slate-500 border border-slate-200 rounded px-1.5 py-1 text-[11px] font-mono text-slate-800"
                  />
                  <span className="text-[10px] text-slate-500 font-medium block truncate">
                    {formatIndonesianDate(dStr)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer metadata */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-slate-700">
              {getDurationBadgeLabel(scheduleConfig.durationType, totalDays)}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {formatIndonesianDate(plannedDates[0])} s.d.{" "}
              {formatIndonesianDate(plannedDates[plannedDates.length - 1])}
            </span>
            <span aria-hidden="true">·</span>
            <span>{weekBlocks.length} Blok Minggu</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {todayExactIdx >= 0 ? (
              <span className="inline-flex items-center gap-1.5 text-emerald-700 font-bold">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                Berada di Perencanaan: Hari {todayExactIdx + 1} ({formatIndonesianDate(todayIso)})
              </span>
            ) : (
              <span className="text-slate-600 font-medium">
                Rujukan Hari: Hari {currentPlanningDay} · Hari ini: {formatIndonesianDate(todayIso)}
              </span>
            )}
            {plannedDates[0] !== todayIso && (
              <button
                type="button"
                onClick={() => handleStartDateChange(todayIso)}
                className="px-2 py-0.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-extrabold transition cursor-pointer whitespace-nowrap"
              >
                Mulai Hari Ini
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
