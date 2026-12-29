/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Download,
  FileText,
  FolderTree,
  Loader2,
  Monitor,
  RectangleHorizontal,
  RectangleVertical,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  DEFAULT_UNIFIED_KOP_CONFIG,
  SPPGProfile,
  UnifiedKopConfig,
} from "../types";
import { JUKNIS_RUJUKAN_LIST } from "../tkpiData";
import { formatRupiah } from "../utils/calc";
import { formatIndonesianDate } from "../utils/menuSchedule";
import { HandbookLogoCrop } from "../lib/handbookCoverExport";
import { renderHandbookPosterToPng } from "../lib/handbookPosterCanvas";
import { ArchiveFoodCostSection } from "../lib/archivePdf";
import {
  ArchivePaperOrientation,
  buildDashboardExportRows,
  CompleteArchiveDayEntry,
  computeLiveHandbookStatsFromBundle,
  filterSavedArchivesByDateRange,
  formatArchiveRangeLabel,
  formatCoverPeriodLabel,
  loadStoredHandbookCoverState,
  normalizeDateRange,
  resolveSopPeriodMeta,
  SevenFolderArchiveBundle,
  STANDARDIZED_ARCHIVE_FOLDERS,
  StandardizedFolderId,
} from "../lib/googleDocs";
import { DriveSessionInfo } from "../lib/googleDrive";
import { resolvePresetSigners, SignatureDocPresetKey } from "../utils/signaturePresets";

interface ArsipExportPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  bundle: SevenFolderArchiveBundle;
  filteredDays: CompleteArchiveDayEntry[];
  selectedFolders: StandardizedFolderId[];
  startDate: string;
  endDate: string;
  profile: SPPGProfile;
  kopLines: [string, string, string, string];
  leftLogo?: string;
  rightLogo?: string;
  leftLogoCrop?: HandbookLogoCrop;
  rightLogoCrop?: HandbookLogoCrop;
  kopConfig?: UnifiedKopConfig;
  pmSettings?: any;
  paperSize: "A4" | "F4";
  setPaperSize: (size: "A4" | "F4") => void;
  orientation: ArchivePaperOrientation;
  setOrientation: (o: ArchivePaperOrientation) => void;
  includeDashboardSummary: boolean;
  setIncludeDashboardSummary: (v: boolean) => void;
  documentTitle: string;
  setDocumentTitle: (v: string) => void;
  onDownloadPdf?: () => void;
  isExportingPdf?: boolean;
  onDownloadWord: () => void;
  isExportingWord: boolean;
  onExtractGoogleDocs: () => void;
  isExtractingDocs: boolean;
  driveSession: DriveSessionInfo | null;
  boundUserEmail?: string | null;
  hierarchyPreviewPath: string;
}

export default function ArsipExportPreviewModal({
  isOpen,
  onClose,
  bundle,
  filteredDays,
  selectedFolders,
  startDate,
  endDate,
  profile,
  kopLines,
  leftLogo = "/assets/images/app_logo_sppg.png",
  rightLogo = "",
  leftLogoCrop,
  rightLogoCrop,
  kopConfig = DEFAULT_UNIFIED_KOP_CONFIG,
  pmSettings,
  paperSize,
  setPaperSize,
  orientation,
  setOrientation,
  includeDashboardSummary,
  setIncludeDashboardSummary,
  documentTitle,
  setDocumentTitle,
  onDownloadPdf,
  isExportingPdf = false,
  onDownloadWord,
  isExportingWord,
  onExtractGoogleDocs,
  isExtractingDocs,
  driveSession,
  boundUserEmail,
  hierarchyPreviewPath,
}: ArsipExportPreviewModalProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [coverPosterDataUrl, setCoverPosterDataUrl] = useState<string>("");

  const orderedFolders = useMemo(() => {
    const canonical = STANDARDIZED_ARCHIVE_FOLDERS.map((f) => f.id);
    return canonical.filter((id) => selectedFolders.includes(id));
  }, [selectedFolders]);

  // Strict chronological ascending ordering by input dateStr, then hariKe
  const chronologicalDays = useMemo(() => {
    return [...filteredDays].sort(
      (a, b) => a.dateStr.localeCompare(b.dateStr) || a.hariKe - b.hariKe
    );
  }, [filteredDays]);

  const dashRows = useMemo(
    () => buildDashboardExportRows({ filteredDays: chronologicalDays, pmSettings }),
    [chronologicalDays, pmSettings]
  );

  const normRange = useMemo(() => normalizeDateRange(startDate, endDate), [startDate, endDate]);
  const rangeLabel = formatArchiveRangeLabel(normRange.start, normRange.end);

  const filteredSavedIkssArchives = useMemo(
    () =>
      filterSavedArchivesByDateRange(
        bundle.savedIkssArchives,
        normRange.start,
        normRange.end
      ),
    [bundle.savedIkssArchives, normRange.start, normRange.end]
  );

  const filteredSavedSopArchives = useMemo(
    () =>
      filterSavedArchivesByDateRange(
        bundle.savedSopArchives,
        normRange.start,
        normRange.end
      ),
    [bundle.savedSopArchives, normRange.start, normRange.end]
  );

  const activeUserEmail = boundUserEmail || driveSession?.email || undefined;
  const resolvedCoverState = useMemo(() => {
    const base = loadStoredHandbookCoverState(profile, activeUserEmail);
    return {
      ...base,
      periodLabel: formatCoverPeriodLabel(
        normRange.start,
        normRange.end,
        base.periodLabel
      ),
    };
  }, [profile, activeUserEmail, normRange.start, normRange.end]);

  useEffect(() => {
    let cancelled = false;
    if (!isOpen || !orderedFolders.includes("cover_handbook")) {
      return;
    }
    const stats = computeLiveHandbookStatsFromBundle(bundle, chronologicalDays, {
      startDate: normRange.start,
      endDate: normRange.end,
    });
    renderHandbookPosterToPng({
      state: resolvedCoverState,
      sectionId: "cover_utama",
      leftLogo,
      rightLogo,
      leftLogoCrop,
      rightLogoCrop,
      orientation,
      stats,
    })
      .then((res) => {
        if (!cancelled) setCoverPosterDataUrl(res.dataUrl);
      })
      .catch(() => {
        if (!cancelled) setCoverPosterDataUrl("");
      });
    return () => {
      cancelled = true;
    };
  }, [
    isOpen,
    orderedFolders,
    bundle,
    chronologicalDays,
    normRange.start,
    normRange.end,
    resolvedCoverState,
    leftLogo,
    rightLogo,
    leftLogoCrop,
    rightLogoCrop,
    orientation,
  ]);

  if (!isOpen) return null;

  const isLandscape = orientation === "landscape";

  const jumpToSheet = (sheetKey: string) => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const target = container.querySelector<HTMLElement>(`[data-preview-sheet="${sheetKey}"]`);
    if (target) {
      target.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const renderKopBlock = () => {
    const showLeft = (kopConfig.linkLeftLogo ?? true) && Boolean(leftLogo);
    const showRight = (kopConfig.linkRightLogo ?? true) && Boolean(rightLogo);
    return (
      <div className="border-b-[3px] border-slate-900 pb-2.5 mb-3 flex items-center justify-between gap-3">
        <div className="w-16 shrink-0 flex items-center justify-center">
          {showLeft && (
            <img
              src={leftLogo}
              alt="Logo Kiri"
              className="w-12 h-12 object-contain"
              referrerPolicy="no-referrer"
            />
          )}
        </div>
        <div className="flex-1 text-center leading-tight">
          <div className="text-[12px] font-extrabold text-slate-900 uppercase">
            {kopLines[0] || "BADAN GIZI NASIONAL"}
          </div>
          <div className="text-[11px] font-extrabold text-slate-900 uppercase">
            {kopLines[1] || "SATUAN PELAYANAN PEMENUHAN GIZI"}
          </div>
          <div className="text-[11.5px] font-extrabold text-[#112461] uppercase">
            {kopLines[2] || profile.namaLembaga || "SPPG"}
          </div>
          {(kopLines[3] || profile.alamat) && (
            <div className="text-[9px] italic text-slate-600 mt-0.5">
              {kopLines[3] || profile.alamat}
            </div>
          )}
        </div>
        <div className="w-16 shrink-0 flex items-center justify-center">
          {showRight && (
            <img
              src={rightLogo}
              alt="Logo Kanan"
              className="w-12 h-12 object-contain"
              referrerPolicy="no-referrer"
            />
          )}
        </div>
      </div>
    );
  };

  const renderSignatureBlock = (
    presetKey: SignatureDocPresetKey = "custom_profile",
    dateLabel?: string
  ) => {
    const resolved = resolvePresetSigners(profile, presetKey, dateLabel || rangeLabel);
    if (resolved.align === "none" || resolved.cols.length === 0) return null;

    if (resolved.align === "right_card") {
      const c = resolved.cols[0];
      return (
        <div className="pt-5 mt-4 flex justify-end text-[10px] text-slate-900">
          <div className="w-60 text-center space-y-0.5">
            {c.dateTopLine ? <div>{c.dateTopLine}</div> : null}
            {c.prefix ? <div>{c.prefix}</div> : null}
            {c.middleLine ? <div>{c.middleLine}</div> : null}
            <div className="font-bold">{c.role}</div>
            <div className="h-12 flex items-center justify-center">
              {c.ttdImage ? (
                <img
                  src={c.ttdImage}
                  alt={`TTD ${c.name}`}
                  className="max-h-11 max-w-[120px] object-contain"
                  referrerPolicy="no-referrer"
                />
              ) : null}
            </div>
            <div className="font-bold underline uppercase">{c.name}</div>
          </div>
        </div>
      );
    }

    const hasAnyDateTop = resolved.cols.some((c) => Boolean(c.dateTopLine));
    return (
      <div
        className="grid gap-3 pt-5 mt-4 text-center text-[10px] text-slate-900"
        style={{ gridTemplateColumns: `repeat(${Math.min(resolved.cols.length, 4)}, minmax(0, 1fr))` }}
      >
        {resolved.cols.map((c, idx) => (
          <div key={`${c.key}_${idx}`} className="space-y-0.5">
            {hasAnyDateTop ? (
              <div className="min-h-[14px]">{c.dateTopLine || "\u00A0"}</div>
            ) : null}
            <div>{c.prefix || "\u00A0"}</div>
            {c.middleLine ? <div>{c.middleLine}</div> : null}
            <div className="font-bold">{c.role}</div>
            <div className="h-12 flex items-center justify-center">
              {c.ttdImage ? (
                <img
                  src={c.ttdImage}
                  alt={`TTD ${c.name}`}
                  className="max-h-11 max-w-[120px] object-contain"
                  referrerPolicy="no-referrer"
                />
              ) : null}
            </div>
            <div className="font-bold underline uppercase">{c.name}</div>
          </div>
        ))}
      </div>
    );
  };

  const renderSavedArchiveTables = (archives: SevenFolderArchiveBundle["savedIkssArchives"], labelPrefix: string) => {
    if (!archives || archives.length === 0) return null;
    return (
      <div className="space-y-3 pt-2 border-t border-slate-200">
        {archives.map((arc) => (
          <div key={arc.id} className="space-y-2">
            <div className="text-[10px] font-extrabold text-[#112461]">
              {labelPrefix}: {arc.title} ({arc.periodeLabel || "-"})
            </div>
            {(arc.worksheets || []).map((ws, wi) => {
              const cols = ws.columns || ws.headers || [];
              return (
                <div key={`${arc.id}_${ws.id || wi}`} className="space-y-1">
                  <div className="text-[9px] font-bold text-slate-700">{ws.title}</div>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-[8.5px]">
                      {cols.length > 0 && (
                        <thead className="bg-slate-200 font-bold">
                          <tr>
                            {cols.map((c, ci) => (
                              <th key={ci} className="border border-slate-400 p-1 text-left">
                                {c}
                              </th>
                            ))}
                          </tr>
                        </thead>
                      )}
                      <tbody>
                        {(ws.rows || []).map((row, ri) => (
                          <tr key={ri} className={ri % 2 === 1 ? "bg-slate-50" : ""}>
                            {row.map((cell, ci) => (
                              <td key={ci} className="border border-slate-300 p-1">
                                {cell === null || cell === undefined || cell === "" ? "-" : String(cell)}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    );
  };

  // Build ordered preview sheets (Cover = standalone poster; Food Cost = automatic Landscape; Form SOP = cleanly grouped)
  const previewSheets: Array<{
    key: string;
    shortLabel: string;
    label: string;
    hideKopHeader?: boolean;
    hideFooter?: boolean;
    landscape?: boolean;
    content: React.ReactNode;
  }> = [];

  // Sheet 1 (if selected): 1. Cover Handbook — Standalone pure poster (NO KOP, NO metadata table, NO TTD)
  if (orderedFolders.includes("cover_handbook")) {
    const sec = resolvedCoverState.sections.cover_utama;
    previewSheets.push({
      key: "cover_handbook",
      shortLabel: "1. Cover",
      label: "1. Cover Handbook",
      hideKopHeader: true,
      hideFooter: true,
      content: (
        <div className="flex flex-col items-center justify-center py-2">
          {coverPosterDataUrl ? (
            <img
              src={coverPosterDataUrl}
              alt="Cover Handbook SPPG"
              className="w-full max-h-[960px] object-contain"
            />
          ) : (
            <div className="w-full py-28 px-8 text-center border-2 border-[#112461] bg-[#F8FAFC] rounded-sm space-y-3">
              <div className="text-[11px] font-bold uppercase tracking-widest text-slate-600">
                {resolvedCoverState.institutionName || profile.namaLembaga || "SATUAN PELAYANAN PEMENUHAN GIZI"}
              </div>
              <div className="text-[22px] font-black text-[#112461]">
                {resolvedCoverState.handbookTitle || "HANDBOOK OPERASIONAL SPPG"}
              </div>
              <div className="text-[12px] text-slate-600">
                {sec?.subtitle || resolvedCoverState.handbookSubtitle || "Standar Pelaksanaan Pemenuhan Gizi"}
              </div>
              <div className="pt-2 text-[11px] font-bold text-slate-800">
                {rangeLabel} • {resolvedCoverState.editionLabel || "Juknis BGN No. 401.1/2025"}
              </div>
            </div>
          )}
        </div>
      ),
    });
  }

  // Optional Sheet: Dashboard Summary (only shown when explicitly toggled on)
  if (includeDashboardSummary && dashRows.length > 0) {
    previewSheets.push({
      key: "cover_dashboard",
      shortLabel: "Dasbor Gizi",
      label: "Ringkasan Laporan & Dasbor Gizi vs Cost",
    content: (
      <div className="space-y-3">
        <div className="bg-[#112461] text-white px-3 py-2">
          <div className="text-[11px] font-extrabold">
            LAPORAN TERPADU ARSIP DOKUMEN SPPG (SISPERMBG)
          </div>
          <div className="text-[9px] text-slate-200">
            Periode: {rangeLabel} • {chronologicalDays.length} Hari Terurut Tanggal • Format: {paperSize} (
            {isLandscape ? "Lanskap" : "Potret"})
          </div>
        </div>

        <table className="w-full border-collapse text-[10px]">
          <tbody>
            <tr>
              <td className="border border-slate-300 p-1.5 font-bold bg-slate-50 w-1/3">
                Nama Lembaga SPPG
              </td>
              <td className="border border-slate-300 p-1.5">
                {profile.namaLembaga || "-"}
                {profile.idSPPG ? ` (ID: ${profile.idSPPG})` : ""}
              </td>
            </tr>
            <tr>
              <td className="border border-slate-300 p-1.5 font-bold bg-slate-50">
                Akun Pengguna / Pengelola
              </td>
              <td className="border border-slate-300 p-1.5">
                {boundUserEmail || driveSession?.email || profile.namaAhliGizi || "-"}
              </td>
            </tr>
            <tr>
              <td className="border border-slate-300 p-1.5 font-bold bg-slate-50">
                Susunan Bagian Laporan (Urut Lembar Kerja)
              </td>
              <td className="border border-slate-300 p-1.5">
                {orderedFolders
                  .map((id) => STANDARDIZED_ARCHIVE_FOLDERS.find((f) => f.id === id)?.title || id)
                  .join(" → ")}
              </td>
            </tr>
          </tbody>
        </table>

        {includeDashboardSummary && dashRows.length > 0 && (
          <div className="space-y-1.5">
            <div className="bg-[#112461] text-white px-3 py-1.5">
              <div className="text-[10.5px] font-extrabold">
                RINGKASAN DASBOR — ANALISIS KANDUNGAN GIZI VS COST
              </div>
              <div className="text-[8.5px] text-slate-200">
                Presisi kolom &amp; urutan tanggal persis tampilan Dasbor Utama
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[9px] tabular-nums">
                <thead className="bg-slate-200 text-slate-900 font-bold">
                  <tr>
                    <th className="border border-slate-400 p-1 text-center">Hari</th>
                    <th className="border border-slate-400 p-1 text-left">Tanggal</th>
                    <th className="border border-slate-400 p-1 text-left">Nama Menu</th>
                    <th className="border border-slate-400 p-1 text-right">BB (g)</th>
                    <th className="border border-slate-400 p-1 text-right">Energi</th>
                    <th className="border border-slate-400 p-1 text-right">Prot</th>
                    <th className="border border-slate-400 p-1 text-right">Lemak</th>
                    <th className="border border-slate-400 p-1 text-right">KH</th>
                    <th className="border border-slate-400 p-1 text-right">Serat</th>
                    <th className="border border-slate-400 p-1 text-right">Porsi Kecil</th>
                    <th className="border border-slate-400 p-1 text-right">Porsi Besar</th>
                    <th className="border border-slate-400 p-1 text-right">RAB Harian</th>
                    <th className="border border-slate-400 p-1 text-center">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {dashRows.map((r, idx) => (
                    <tr key={`${r.dateStr}_${r.dayNum}_${idx}`} className={idx % 2 === 1 ? "bg-slate-50" : ""}>
                      <td className="border border-slate-300 p-1 text-center font-bold text-indigo-700">
                        H-{r.dayNum}
                      </td>
                      <td className="border border-slate-300 p-1 whitespace-nowrap">
                        {formatIndonesianDate(r.dateStr) || r.dateStr}
                      </td>
                      <td className="border border-slate-300 p-1 font-bold">{r.menuName}</td>
                      <td className="border border-slate-300 p-1 text-right">
                        {r.beratBersih > 0 ? `${r.beratBersih.toFixed(1)}g` : "-"}
                      </td>
                      <td className="border border-slate-300 p-1 text-right">
                        {r.energi > 0 ? r.energi.toFixed(0) : "-"}
                      </td>
                      <td className="border border-slate-300 p-1 text-right">
                        {r.protein > 0 ? `${r.protein.toFixed(1)}g` : "-"}
                      </td>
                      <td className="border border-slate-300 p-1 text-right">
                        {r.lemak > 0 ? `${r.lemak.toFixed(1)}g` : "-"}
                      </td>
                      <td className="border border-slate-300 p-1 text-right">
                        {r.kh > 0 ? `${r.kh.toFixed(1)}g` : "-"}
                      </td>
                      <td className="border border-slate-300 p-1 text-right">
                        {r.serat > 0 ? `${r.serat.toFixed(1)}g` : "-"}
                      </td>
                      <td className="border border-slate-300 p-1 text-right text-cyan-800">
                        {r.costKecil > 0 ? formatRupiah(r.costKecil) : "-"}
                      </td>
                      <td className="border border-slate-300 p-1 text-right text-amber-800">
                        {r.costBesar > 0 ? formatRupiah(r.costBesar) : "-"}
                      </td>
                      <td className="border border-slate-300 p-1 text-right font-bold">
                        {formatRupiah(r.rabHarian)}
                      </td>
                      <td
                        className={`border border-slate-300 p-1 text-center font-bold ${
                          r.statusAnggaran === "OVER BUDGET"
                            ? "bg-rose-50 text-rose-700"
                            : r.statusAnggaran === "UNDER BUDGET"
                            ? "bg-emerald-50 text-emerald-700"
                            : "text-slate-500"
                        }`}
                      >
                        {r.statusAnggaran}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    ),
    });
  }

  // Subsequent Sheets: One sheet preview per canonical folder selected (2 -> 9, strict date order, full worksheet tables)
  orderedFolders.forEach((folderId) => {
    if (folderId === "cover_handbook") return;
    const meta = STANDARDIZED_ARCHIVE_FOLDERS.find((f) => f.id === folderId);

    // 2. RUJUKAN AKG
    if (folderId === "rujukan_akg") {
      previewSheets.push({
        key: folderId,
        shortLabel: "2. AKG",
        label: meta?.title || "2. Rujukan AKG",
        content: (
          <div className="space-y-3">
            <div className="bg-[#112461] text-white px-3 py-2">
              <div className="text-[11px] font-extrabold">
                BAGIAN 2 — RUJUKAN ANGKA KECUKUPAN GIZI (AKG)
              </div>
              <div className="text-[9px] text-slate-200">
                Standar Baku Juknis BGN No. 401.1/2025 &amp; Permenkes RI • 12 Kelompok Sasaran • {rangeLabel}
              </div>
            </div>
            <table className="w-full border-collapse text-[8.5px] tabular-nums">
              <thead className="bg-slate-200 font-bold">
                <tr>
                  <th className="border border-slate-400 p-1 text-center w-7">No</th>
                  <th className="border border-slate-400 p-1 text-left">Kelompok Sasaran</th>
                  <th className="border border-slate-400 p-1 text-center">Distribusi</th>
                  <th className="border border-slate-400 p-1 text-center">% AKG</th>
                  <th className="border border-slate-400 p-1 text-center">Energi (kkal)</th>
                  <th className="border border-slate-400 p-1 text-center">Protein (g)</th>
                  <th className="border border-slate-400 p-1 text-center">Lemak (g)</th>
                  <th className="border border-slate-400 p-1 text-center">Karbohidrat (g)</th>
                </tr>
              </thead>
              <tbody>
                {JUKNIS_RUJUKAN_LIST.map((r, idx) => (
                  <tr key={r.no} className={idx % 2 === 1 ? "bg-slate-50" : ""}>
                    <td className="border border-slate-300 p-1 text-center font-bold">{r.no}</td>
                    <td className="border border-slate-300 p-1 font-bold">{r.kelompok}</td>
                    <td className="border border-slate-300 p-1 text-center">{r.distribusi}</td>
                    <td className="border border-slate-300 p-1 text-center">{r.rujukanAkg}</td>
                    <td className="border border-slate-300 p-1 text-center font-bold">
                      {r.energiMin} - {r.energiMax}
                    </td>
                    <td className="border border-slate-300 p-1 text-center">
                      {r.proteinMin} - {r.proteinMax}
                    </td>
                    <td className="border border-slate-300 p-1 text-center">
                      {r.lemakMin} - {r.lemakMax}
                    </td>
                    <td className="border border-slate-300 p-1 text-center">
                      {r.khMin} - {r.khMax}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ),
      });
    }

    // 3. PENERIMA MANFAAT
    if (folderId === "penerima_manfaat") {
      previewSheets.push({
        key: folderId,
        shortLabel: "3. PM",
        label: meta?.title || "3. Penerima Manfaat",
        content: (
          <div className="space-y-4">
            <div className="bg-[#112461] text-white px-3 py-2">
              <div className="text-[11px] font-extrabold">BAGIAN 3 — PENERIMA MANFAAT (PM)</div>
              <div className="text-[9px] text-slate-200">
                Format Lembar Kerja Tabel 1 (Rincian Input Unit) &amp; Tabel 2 (Rekapitulasi Sasaran) Urut Tanggal • {rangeLabel}
              </div>
            </div>
            {chronologicalDays.length === 0 ? (
              <p className="text-[10px] text-slate-500">Tidak ada data Penerima Manfaat pada rentang tanggal terpilih.</p>
            ) : (
              chronologicalDays.map((day, dIdx) => {
                return (
                  <div
                    key={`${day.id}_${dIdx}`}
                    className={`space-y-2 ${dIdx > 0 ? "pt-3 border-t border-dashed border-slate-300" : ""}`}
                  >
                    <div className="bg-cyan-50 border border-cyan-200 px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[10px]">
                      <span className="font-extrabold text-[#112461]">
                        {formatIndonesianDate(day.dateStr) || day.dateStr} (Hari Ke-{day.hariKe})
                      </span>
                      <span className="font-bold text-cyan-900 tabular-nums">
                        Total: {day.pm.totalPM.toLocaleString("id-ID")} PM (Kecil: {day.pm.totalKecil} | Besar: {day.pm.totalBesar} | Alergi: {day.pm.totalAlergi})
                      </span>
                    </div>

                    {day.pmUraian.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[9px] font-bold text-cyan-900">
                          A. Tabel 1 — Rincian Input Unit (Sekolah, 3B, Pendidik/Tenaga Pendidikan, Sampel)
                        </div>
                        <table className="w-full border-collapse text-[8.5px] tabular-nums">
                          <thead className="bg-slate-200 font-bold">
                            <tr>
                              <th className="border border-slate-400 p-1 text-center w-7">No</th>
                              <th className="border border-slate-400 p-1 text-left">Nama Unit / Sekolah / Desa / Sampel</th>
                              <th className="border border-slate-400 p-1 text-center">Besar</th>
                              <th className="border border-slate-400 p-1 text-center">Kecil</th>
                              <th className="border border-slate-400 p-1 text-center">Alergi</th>
                              <th className="border border-slate-400 p-1 text-center">Sampel</th>
                              <th className="border border-slate-400 p-1 text-center">Total</th>
                            </tr>
                          </thead>
                          <tbody>
                            {day.pmUraian.map((u, idx) => (
                              <tr key={idx} className={idx % 2 === 1 ? "bg-slate-50" : ""}>
                                <td className="border border-slate-300 p-1 text-center">{idx + 1}</td>
                                <td className="border border-slate-300 p-1 font-bold">{u.nama}</td>
                                <td className="border border-slate-300 p-1 text-center">{u.porsiBesar}</td>
                                <td className="border border-slate-300 p-1 text-center">{u.porsiKecil}</td>
                                <td className="border border-slate-300 p-1 text-center">
                                  {u.alergiBesar + u.alergiKecil}
                                </td>
                                <td className="border border-slate-300 p-1 text-center">{u.sampel}</td>
                                <td className="border border-slate-300 p-1 text-center font-bold">{u.total}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    <div className="space-y-1">
                      <div className="text-[9px] font-bold text-cyan-900">
                        B. Tabel 2 — Rekapitulasi Kelompok Sasaran Penerima Manfaat
                      </div>
                      <table className="w-full border-collapse text-[8.5px] tabular-nums">
                        <thead className="bg-slate-200 font-bold">
                          <tr>
                            <th className="border border-slate-400 p-1 text-center w-7">No</th>
                            <th className="border border-slate-400 p-1 text-left">Kelompok Sasaran</th>
                            <th className="border border-slate-400 p-1 text-center">Porsi Kecil</th>
                            <th className="border border-slate-400 p-1 text-center">Porsi Besar</th>
                            <th className="border border-slate-400 p-1 text-center">Alergi</th>
                            <th className="border border-slate-400 p-1 text-center">Total PM</th>
                          </tr>
                        </thead>
                        <tbody>
                          {day.pm.rows.map((r, idx) => (
                            <tr key={idx} className={idx % 2 === 1 ? "bg-slate-50" : ""}>
                              <td className="border border-slate-300 p-1 text-center">{idx + 1}</td>
                              <td className="border border-slate-300 p-1 font-medium">{r.label}</td>
                              <td className="border border-slate-300 p-1 text-center">{r.porsiKecil}</td>
                              <td className="border border-slate-300 p-1 text-center">{r.porsiBesar}</td>
                              <td className="border border-slate-300 p-1 text-center">
                                {r.alergiKecil + r.alergiBesar}
                              </td>
                              <td className="border border-slate-300 p-1 text-center font-bold">{r.total}</td>
                            </tr>
                          ))}
                          <tr className="bg-cyan-50 font-bold text-cyan-950">
                            <td colSpan={2} className="border border-slate-300 p-1 text-right">
                              Total Keseluruhan PM ({formatIndonesianDate(day.dateStr) || day.dateStr})
                            </td>
                            <td className="border border-slate-300 p-1 text-center">{day.pm.totalKecil}</td>
                            <td className="border border-slate-300 p-1 text-center">{day.pm.totalBesar}</td>
                            <td className="border border-slate-300 p-1 text-center">{day.pm.totalAlergi}</td>
                            <td className="border border-slate-300 p-1 text-center">{day.pm.totalPM}</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })
            )}
            {renderSignatureBlock("penerima")}
          </div>
        ),
      });
    }

    // 4. MASTER MENU
    if (folderId === "master_menu") {
      const filledDays = chronologicalDays.filter((d) => d.menus.length > 0);
      previewSheets.push({
        key: folderId,
        shortLabel: "4. Menu",
        label: meta?.title || "4. Master Menu",
        content: (
          <div className="space-y-3">
            <div className="bg-[#112461] text-white px-3 py-2">
              <div className="text-[11px] font-extrabold">BAGIAN 4 — MASTER MENU (URUT TANGGAL)</div>
              <div className="text-[9px] text-slate-200">
                Paket menu harian terisi lengkap komponen Pokok, Lauk Hewani, Nabati, Sayur &amp; Buah/Susu • {rangeLabel}
              </div>
            </div>
            {filledDays.length === 0 ? (
              <p className="text-[10px] text-slate-500">Belum ada Master Menu yang terisi pada rentang tanggal ini.</p>
            ) : (
              filledDays.map((day, dIdx) => (
                <div key={`${day.id}_${dIdx}`} className="space-y-1">
                  <div className="text-[10px] font-extrabold text-[#112461] bg-emerald-50 border border-emerald-200 px-2.5 py-1">
                    {formatIndonesianDate(day.dateStr) || day.dateStr} (Hari Ke-{day.hariKe}) — {day.menus.length} Paket Menu
                  </div>
                  <table className="w-full border-collapse text-[8.5px]">
                    <thead className="bg-slate-200 font-bold">
                      <tr>
                        <th className="border border-slate-400 p-1 text-center w-7">No</th>
                        <th className="border border-slate-400 p-1 text-left">Paket / Kategori Sasaran</th>
                        <th className="border border-slate-400 p-1 text-left">Nama Menu</th>
                        <th className="border border-slate-400 p-1 text-left">Pokok</th>
                        <th className="border border-slate-400 p-1 text-left">L. Hewani</th>
                        <th className="border border-slate-400 p-1 text-left">L. Nabati</th>
                        <th className="border border-slate-400 p-1 text-left">Sayur</th>
                        <th className="border border-slate-400 p-1 text-left">Buah / Susu</th>
                      </tr>
                    </thead>
                    <tbody>
                      {day.menus.map((m, idx) => (
                        <tr key={idx} className={idx % 2 === 1 ? "bg-slate-50" : ""}>
                          <td className="border border-slate-300 p-1 text-center">{idx + 1}</td>
                          <td className="border border-slate-300 p-1">
                            <div className="font-bold">{m.planTitle}</div>
                            <div className="text-[7.5px] text-slate-500">
                              {m.dietType} • {m.sasaranLabel}
                            </div>
                          </td>
                          <td className="border border-slate-300 p-1 font-bold">{m.namaMenu || "-"}</td>
                          <td className="border border-slate-300 p-1">{m.karbohidrat || "-"}</td>
                          <td className="border border-slate-300 p-1">{m.laukHewani || "-"}</td>
                          <td className="border border-slate-300 p-1">{m.laukNabati || "-"}</td>
                          <td className="border border-slate-300 p-1">{m.sayur || "-"}</td>
                          <td className="border border-slate-300 p-1">
                            {[m.buah, m.susu].filter(Boolean).join(" / ") || "-"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))
            )}
            {renderSignatureBlock("master_menu")}
          </div>
        ),
      });
    }

    // 5. NILAI GIZI
    if (folderId === "nilai_gizi") {
      const daysWithGizi = chronologicalDays.filter((d) => d.nilaiGizi.length > 0);
      previewSheets.push({
        key: folderId,
        shortLabel: "5. Gizi",
        label: meta?.title || "5. Nilai Gizi",
        content: (
          <div className="space-y-3">
            <div className="bg-[#112461] text-white px-3 py-2">
              <div className="text-[11px] font-extrabold">BAGIAN 5 — NILAI GIZI (SEMUA KATEGORI URUT TANGGAL)</div>
              <div className="text-[9px] text-slate-200">{rangeLabel}</div>
            </div>
            {daysWithGizi.length === 0 && bundle.cekGiziRows.length === 0 ? (
              <p className="text-[10px] text-slate-500">Belum ada data Nilai Gizi pada rentang tanggal ini.</p>
            ) : (
              <>
                {daysWithGizi.map((day, dIdx) => (
                  <div key={`${day.id}_${dIdx}`} className="space-y-1">
                    <div className="text-[10px] font-extrabold text-[#112461] bg-violet-50 border border-violet-200 px-2.5 py-1">
                      {formatIndonesianDate(day.dateStr) || day.dateStr} (Hari Ke-{day.hariKe}) — {day.nilaiGizi.length} Kategori
                    </div>
                    <table className="w-full border-collapse text-[8.5px] tabular-nums">
                      <thead className="bg-slate-200 font-bold">
                        <tr>
                          <th className="border border-slate-400 p-1 text-center w-7">No</th>
                          <th className="border border-slate-400 p-1 text-left">Kategori Menu / Sasaran</th>
                          <th className="border border-slate-400 p-1 text-left">Porsi</th>
                          <th className="border border-slate-400 p-1 text-left">Nama Menu</th>
                          <th className="border border-slate-400 p-1 text-center">PM</th>
                          <th className="border border-slate-400 p-1 text-right">Energi (kkal)</th>
                          <th className="border border-slate-400 p-1 text-right">Prot (g)</th>
                          <th className="border border-slate-400 p-1 text-right">Lmk (g)</th>
                          <th className="border border-slate-400 p-1 text-right">KH (g)</th>
                          <th className="border border-slate-400 p-1 text-right">Serat (g)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {day.nilaiGizi.map((ng, idx) => (
                          <tr key={idx} className={idx % 2 === 1 ? "bg-slate-50" : ""}>
                            <td className="border border-slate-300 p-1 text-center">{idx + 1}</td>
                            <td className="border border-slate-300 p-1 font-bold">{ng.kategori}</td>
                            <td className="border border-slate-300 p-1">{ng.porsi}</td>
                            <td className="border border-slate-300 p-1">{ng.namaMenu}</td>
                            <td className="border border-slate-300 p-1 text-center">{ng.jumlahPM}</td>
                            <td className="border border-slate-300 p-1 text-right font-bold">
                              {ng.energi.toFixed(1)}
                            </td>
                            <td className="border border-slate-300 p-1 text-right">{ng.protein.toFixed(1)}</td>
                            <td className="border border-slate-300 p-1 text-right">{ng.lemak.toFixed(1)}</td>
                            <td className="border border-slate-300 p-1 text-right">{ng.kh.toFixed(1)}</td>
                            <td className="border border-slate-300 p-1 text-right">{ng.serat.toFixed(1)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))}

                {bundle.cekGiziRows.length > 0 && (
                  <div className="space-y-1 pt-2 border-t border-slate-200">
                    <div className="text-[10px] font-extrabold text-violet-900">
                      Rekap Sandbox Cek Gizi Mandiri
                    </div>
                    <table className="w-full border-collapse text-[8.5px] tabular-nums">
                      <thead className="bg-slate-200 font-bold">
                        <tr>
                          <th className="border border-slate-400 p-1 text-center w-7">No</th>
                          <th className="border border-slate-400 p-1 text-left">Nama Menu (Cek Gizi)</th>
                          <th className="border border-slate-400 p-1 text-center">Bahan</th>
                          <th className="border border-slate-400 p-1 text-right">Berat (g)</th>
                          <th className="border border-slate-400 p-1 text-right">Energi (kkal)</th>
                          <th className="border border-slate-400 p-1 text-right">Prot (g)</th>
                          <th className="border border-slate-400 p-1 text-right">Lmk (g)</th>
                          <th className="border border-slate-400 p-1 text-right">KH (g)</th>
                          <th className="border border-slate-400 p-1 text-right">Serat (g)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {bundle.cekGiziRows.map((cg, idx) => (
                          <tr key={idx} className={idx % 2 === 1 ? "bg-slate-50" : ""}>
                            <td className="border border-slate-300 p-1 text-center">{idx + 1}</td>
                            <td className="border border-slate-300 p-1 font-bold">{cg.namaMenu}</td>
                            <td className="border border-slate-300 p-1 text-center">{cg.bahanCount}</td>
                            <td className="border border-slate-300 p-1 text-right">{cg.beratTotal.toFixed(0)}</td>
                            <td className="border border-slate-300 p-1 text-right font-bold">
                              {cg.energi.toFixed(1)}
                            </td>
                            <td className="border border-slate-300 p-1 text-right">{cg.protein.toFixed(1)}</td>
                            <td className="border border-slate-300 p-1 text-right">{cg.lemak.toFixed(1)}</td>
                            <td className="border border-slate-300 p-1 text-right">{cg.kh.toFixed(1)}</td>
                            <td className="border border-slate-300 p-1 text-right">{cg.serat.toFixed(1)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
            {renderSignatureBlock("nilai_gizi")}
          </div>
        ),
      });
    }

    // 6. FOOD COST (AUTOMATIC LANDSCAPE + 21-COLUMN GREEN-HEADED TABLE + 3-COL TTD)
    if (folderId === "food_cost") {
      const daysWithFc = chronologicalDays.filter((d) => d.foodCosts.length > 0);
      const renderFc21ColTable = (
        fc: ArchiveFoodCostSection,
        subLabel: string,
        tbl: {
          label: string;
          pmCount: number;
          targetPrice: number;
          costPerPorsi: number;
          totalBahanCost: number;
          bumbuCost: number;
          subtotalCost: number;
          akgLabel?: string;
          akgTargets?: { energi: number; protein: number; lemak: number; kh: number; serat: number };
          items: ArchiveFoodCostSection["bahanBesar"];
        }
      ) => {
        const planningMode = fc.planningMode || "with_bumbu_10";
        const activeBumbuPct = fc.bumbuPct ?? 10;
        const headerPotong = fc.headerPotong || "Potong";
        const headerEkor = fc.headerEkor || "Ekor";
        const kriteria = (fc.kriteriaPm || tbl.label).toUpperCase();
        const menuName = fc.namaMenu || "-";
        const isOver = tbl.pmCount > 0 && tbl.costPerPorsi > tbl.targetPrice;
        const items = tbl.items || [];

        const sumEnergi = items.reduce((s, b) => s + (Number(b.energi) || 0), 0);
        const sumProtein = items.reduce((s, b) => s + (Number(b.protein) || 0), 0);
        const sumLemak = items.reduce((s, b) => s + (Number(b.lemak) || 0), 0);
        const sumKH = items.reduce((s, b) => s + (Number(b.kh) || 0), 0);
        const sumSerat = items.reduce((s, b) => s + (Number(b.serat) || 0), 0);

        const tEn = tbl.akgTargets?.energi || 0;
        const tPr = tbl.akgTargets?.protein || 0;
        const tLm = tbl.akgTargets?.lemak || 0;
        const tKh = tbl.akgTargets?.kh || 0;
        const tSr = tbl.akgTargets?.serat || 0;
        const tTargets = [tEn, tPr, tLm, tKh, tSr];
        const pcts = [
          tEn > 0 ? (sumEnergi / tEn) * 100 : 0,
          tPr > 0 ? (sumProtein / tPr) * 100 : 0,
          tLm > 0 ? (sumLemak / tLm) * 100 : 0,
          tKh > 0 ? (sumKH / tKh) * 100 : 0,
          tSr > 0 ? (sumSerat / tSr) * 100 : 0,
        ];

        return (
          <div key={subLabel} className="space-y-1">
            <div className="text-[9.5px] font-extrabold text-[#112461]">
              {subLabel} ({fc.jenisMenu})
            </div>
            <div className={`text-[8px] ${isOver ? "text-red-700" : "text-slate-700"}`}>
              Menu: <strong>{menuName}</strong> | Jumlah: <strong>{tbl.pmCount} PM</strong> | Plafon:{" "}
              <strong>{formatRupiah(tbl.targetPrice)}</strong>/porsi | Aktual:{" "}
              <strong>{formatRupiah(Math.round(tbl.costPerPorsi))}</strong>/porsi
              {isOver ? " (OVER BUDGET)" : ""}
              {tbl.akgLabel ? ` | AKG: ${tbl.akgLabel}` : ""}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[7.5px] tabular-nums">
                <thead>
                  <tr className="bg-[#92D050] text-black font-bold text-center">
                    <th rowSpan={2} className="border border-slate-500 p-1 min-w-[58px]">KRITERIA PM</th>
                    <th rowSpan={2} className="border border-slate-500 p-1 min-w-[90px]">MENU</th>
                    <th rowSpan={2} className="border border-slate-500 p-1 min-w-[110px]">BAHAN MAKANAN</th>
                    <th rowSpan={2} className="border border-slate-500 p-1">BERAT (BB)</th>
                    <th rowSpan={2} className="border border-slate-500 p-1">URT</th>
                    <th colSpan={5} className="border border-slate-500 p-1 bg-[#76933C]">
                      KOMPOSISI ZAT GIZI MAKANAN
                    </th>
                    <th rowSpan={2} className="border border-slate-500 p-1">BDD (%)</th>
                    <th rowSpan={2} className="border border-slate-500 p-1">BK (g)</th>
                    <th rowSpan={2} className="border border-slate-500 p-1 min-w-[46px]">Jumlah Manfaat</th>
                    <th rowSpan={2} className="border border-slate-500 p-1">Gram (g)</th>
                    <th rowSpan={2} className="border border-slate-500 p-1">Kg (kg)</th>
                    <th rowSpan={2} className="border border-slate-500 p-1">{headerPotong}</th>
                    <th rowSpan={2} className="border border-slate-500 p-1">{headerEkor}</th>
                    <th rowSpan={2} className="border border-slate-500 p-1">Buffer ({fc.bufferPct}%)</th>
                    <th rowSpan={2} className="border border-slate-500 p-1">Jumlah+Buffer</th>
                    <th rowSpan={2} className="border border-slate-500 p-1">Harga Satuan</th>
                    <th rowSpan={2} className="border border-slate-500 p-1">Harga Total</th>
                  </tr>
                  <tr className="bg-[#D8E4BC] text-black font-bold text-center">
                    <th className="border border-slate-500 p-0.5">ENERGI (Kal)</th>
                    <th className="border border-slate-500 p-0.5">Protein (g)</th>
                    <th className="border border-slate-500 p-0.5">LEMAK (g)</th>
                    <th className="border border-slate-500 p-0.5">KH (g)</th>
                    <th className="border border-slate-500 p-0.5">SERAT (g)</th>
                  </tr>
                </thead>
                <tbody>
                  {items.length === 0 ? (
                    <tr>
                      <td className="border border-slate-400 p-1.5 bg-[#E2EFDA] font-bold text-center align-middle whitespace-normal break-words">{kriteria}</td>
                      <td className="border border-slate-400 p-1.5 bg-[#F2F2F2] font-bold text-center align-middle whitespace-normal break-words">{menuName}</td>
                      <td colSpan={10} className="border border-slate-400 p-1 text-slate-500 italic">
                        Belum ada komponen bahan makanan yang diinput untuk kategori ini.
                      </td>
                      <td className="border border-slate-400 p-1.5 bg-[#FFF2CC] font-bold text-center align-middle">{tbl.pmCount}</td>
                      <td colSpan={8} className="border border-slate-400 p-1 text-center text-slate-400">-</td>
                    </tr>
                  ) : (
                    items.map((b, idx) => {
                      const en = Number(b.energi) || 0;
                      const pr = Number(b.protein) || 0;
                      const lm = Number(b.lemak) || 0;
                      const kh = Number(b.kh) || 0;
                      const sr = Number(b.serat) || 0;
                      const bdd = Number(b.bdd ?? 100);
                      const bk = Number(b.beratKotor ?? b.beratBB);
                      const gram = Number(b.totalKebutuhanGram ?? b.kebutuhanKg * 1000);
                      const bufNum = typeof b.buah === "number" ? b.buah : Number(b.buah);

                      return (
                        <tr key={idx} className="text-center">
                          {idx === 0 && (
                            <>
                              <td rowSpan={items.length} className="border border-slate-400 p-1.5 bg-[#E2EFDA] font-bold text-center align-middle whitespace-normal break-words">
                                {kriteria}
                              </td>
                              <td rowSpan={items.length} className="border border-slate-400 p-1.5 bg-[#F2F2F2] font-bold text-center align-middle whitespace-normal break-words leading-snug">
                                {menuName}
                              </td>
                            </>
                          )}
                          <td className="border border-slate-400 p-1 font-bold text-left">{b.nama || "-"}</td>
                          <td className="border border-slate-400 p-1 font-bold">{b.beratBB ?? 0}</td>
                          <td className="border border-slate-400 p-1">{b.urt || "-"}</td>
                          <td className="border border-slate-400 p-1">{en.toFixed(1)}</td>
                          <td className="border border-slate-400 p-1">{pr.toFixed(1)}</td>
                          <td className="border border-slate-400 p-1">{lm.toFixed(1)}</td>
                          <td className="border border-slate-400 p-1">{kh.toFixed(1)}</td>
                          <td className="border border-slate-400 p-1">{sr.toFixed(1)}</td>
                          <td className="border border-slate-400 p-1">{bdd}%</td>
                          <td className="border border-slate-400 p-1 font-bold">{bk.toFixed(1)}</td>
                          {idx === 0 && (
                            <td rowSpan={items.length} className="border border-slate-400 p-1.5 bg-[#FFF2CC] font-bold text-center align-middle">
                              {tbl.pmCount}
                            </td>
                          )}
                          <td className="border border-slate-400 p-1">{gram.toFixed(1)}</td>
                          <td className="border border-slate-400 p-1 font-bold">{b.kebutuhanKg.toFixed(1)}</td>
                          <td className="border border-slate-400 p-1">{b.potong ? String(b.potong) : "-"}</td>
                          <td className="border border-slate-400 p-1">{b.ekor ? String(b.ekor) : "-"}</td>
                          <td className="border border-slate-400 p-1">
                            {!isNaN(bufNum) && b.buah !== "" && b.buah !== undefined ? bufNum.toFixed(1) : "-"}
                          </td>
                          <td className="border border-slate-400 p-1 font-bold">
                            {typeof b.jumlahBuffer === "number" && b.jumlahBuffer >= 0 ? b.jumlahBuffer.toFixed(1) : "-"}
                          </td>
                          <td className="border border-slate-400 p-1 text-right">{formatRupiah(b.hargaSatuan)}</td>
                          <td className="border border-slate-400 p-1 text-right font-bold">{formatRupiah(b.hargaTotal)}</td>
                        </tr>
                      );
                    })
                  )}

                  {/* Summary Row 1: KANDUNGAN GIZI + JUMLAH */}
                  <tr className="font-bold text-center">
                    <td colSpan={5} className="border border-slate-500 p-1 bg-[#92D050]">KANDUNGAN GIZI</td>
                    <td className="border border-slate-500 p-1 bg-[#92D050]">{sumEnergi.toFixed(1)}</td>
                    <td className="border border-slate-500 p-1 bg-[#92D050]">{sumProtein.toFixed(1)}</td>
                    <td className="border border-slate-500 p-1 bg-[#92D050]">{sumLemak.toFixed(1)}</td>
                    <td className="border border-slate-500 p-1 bg-[#92D050]">{sumKH.toFixed(1)}</td>
                    <td className="border border-slate-500 p-1 bg-[#92D050]">{sumSerat.toFixed(1)}</td>
                    <td colSpan={10} className="border border-slate-500 p-1 bg-[#BFBFBF] text-right">JUMLAH</td>
                    <td className="border border-slate-500 p-1 bg-[#BFBFBF] text-right">{formatRupiah(tbl.totalBahanCost)}</td>
                  </tr>

                  {/* Summary Row 2: KEBUTUHAN RUJUKAN AKG + BUMBU / HARGA PER PORSI */}
                  <tr className="font-bold text-center">
                    <td colSpan={5} className="border border-slate-500 p-1 bg-[#92D050]">
                      KEBUTUHAN RUJUKAN AKG {tbl.label}
                    </td>
                    {tTargets.map((tv, i) => (
                      <td key={i} className="border border-slate-500 p-1 bg-[#92D050]">
                        {tv > 0 ? tv.toFixed(1) : "-"}
                      </td>
                    ))}
                    {planningMode === "all_ingredients" ? (
                      <>
                        <td colSpan={10} className="border border-slate-500 p-1 bg-[#A9D08E] text-right">
                          HARGA PER PORSI
                        </td>
                        <td
                          className={`border border-slate-500 p-1 text-right ${
                            tbl.costPerPorsi > tbl.targetPrice ? "bg-[#FF0000] text-white" : "bg-[#00B050] text-black"
                          }`}
                        >
                          {formatRupiah(tbl.costPerPorsi)}
                        </td>
                      </>
                    ) : (
                      <>
                        <td colSpan={10} className="border border-slate-500 p-1 bg-[#FFFF00] text-right">
                          BUMBU {activeBumbuPct}%
                        </td>
                        <td className="border border-slate-500 p-1 bg-[#FFFF00] text-right">
                          {formatRupiah(tbl.bumbuCost)}
                        </td>
                      </>
                    )}
                  </tr>

                  {/* Summary Row 3: KEBUTUHAN 90-110% + JUMLAH+BUMBU */}
                  <tr className="font-bold text-center">
                    <td colSpan={5} className="border border-slate-500 p-1 bg-[#92D050]">KEBUTUHAN 90-110%</td>
                    {pcts.map((pv, i) => {
                      const active = tTargets[i] > 0 && !isNaN(pv) && isFinite(pv);
                      const isOk = active && pv >= 90 && pv <= 110;
                      const cls = active
                        ? isOk
                          ? "bg-[#00B050] text-black"
                          : "bg-[#FF0000] text-white"
                        : "bg-[#E2EFDA] text-slate-600";
                      return (
                        <td key={i} className={`border border-slate-500 p-1 ${cls}`}>
                          {active ? `${pv.toFixed(0)}%` : "-"}
                        </td>
                      );
                    })}
                    {planningMode === "all_ingredients" ? (
                      <td colSpan={11} className="border border-slate-400 p-1 bg-slate-50" />
                    ) : (
                      <>
                        <td colSpan={10} className="border border-slate-500 p-1 bg-[#F8CBAD] text-right">
                          JUMLAH+BUMBU {activeBumbuPct}%
                        </td>
                        <td className="border border-slate-500 p-1 bg-[#F8CBAD] text-right">
                          {formatRupiah(tbl.subtotalCost)}
                        </td>
                      </>
                    )}
                  </tr>

                  {/* Summary Row 4 (with_bumbu_10): HARGA PER PORSI */}
                  {planningMode === "with_bumbu_10" && (
                    <tr className="font-bold">
                      <td colSpan={10} className="border border-slate-400 p-1 bg-slate-50" />
                      <td colSpan={10} className="border border-slate-500 p-1 bg-[#A9D08E] text-right">
                        HARGA PER PORSI
                      </td>
                      <td
                        className={`border border-slate-500 p-1 text-right ${
                          tbl.costPerPorsi > tbl.targetPrice ? "bg-[#FF0000] text-white" : "bg-[#00B050] text-black"
                        }`}
                      >
                        {formatRupiah(tbl.costPerPorsi)}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        );
      };

      previewSheets.push({
        key: folderId,
        shortLabel: "6. Cost (Lanskap)",
        label: meta?.title || "6. Food Cost (Otomatis Lanskap)",
        landscape: true,
        content: (
          <div className="space-y-4">
            <div className="bg-[#112461] text-white px-3 py-2 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-[11px] font-extrabold">BAGIAN 6 — FOOD COST (PORSI BESAR &amp; PORSI KECIL)</div>
                <div className="text-[9px] text-slate-200">
                  Format Lanskap Otomatis 21 Kolom lengkap (Zat Gizi, BDD, BK, Gram, Kg, Potong/Ekor, Buffer, Harga) • {rangeLabel}
                </div>
              </div>
              <span className="px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-300/40 text-emerald-100 text-[9px] font-bold">
                Otomatis Lanskap
              </span>
            </div>
            {daysWithFc.length === 0 ? (
              <p className="text-[10px] text-slate-500">Belum ada data Food Cost pada rentang tanggal ini.</p>
            ) : (
              daysWithFc.map((day, dIdx) => {
                const dayDateStr = formatIndonesianDate(day.dateStr) || day.dateStr;
                const totalRab = day.foodCosts.reduce((s, f) => s + (f.rabTotal || 0), 0);
                const totalAct = day.foodCosts.reduce((s, f) => s + (f.actualTotal || 0), 0);
                const totalBumbu = day.foodCosts.reduce(
                  (s, f) => s + (f.bumbuBesar || 0) + (f.bumbuKecil || 0),
                  0
                );
                const totalPmBesar = day.foodCosts.reduce((s, f) => s + (f.pmBesar || 0), 0);
                const totalPmKecil = day.foodCosts.reduce((s, f) => s + (f.pmKecil || 0), 0);
                const sisa = totalRab - totalAct;
                const firstBumbu = day.foodCosts[0]?.bumbuPct ?? 10;
                let subCounter = 0;

                return (
                  <div
                    key={`${day.id}_${dIdx}`}
                    className={`space-y-2.5 ${dIdx > 0 ? "pt-4 border-t-2 border-dashed border-slate-300" : ""}`}
                  >
                    <div className="text-[10px] font-extrabold text-[#112461] bg-amber-50 border border-amber-200 px-2.5 py-1 flex flex-wrap items-center justify-between gap-2">
                      <span>
                        {dayDateStr} (Hari Ke-{day.hariKe}) — Menu: {day.primaryMenuName}
                      </span>
                      <span className="tabular-nums">
                        {day.foodCosts.length} Kategori • Realisasi: {formatRupiah(totalAct)}
                      </span>
                    </div>

                    {/* 5-Column Daily KPI Summary Table */}
                    <table className="w-full border-collapse text-[8.5px] tabular-nums">
                      <thead className="bg-slate-200 font-bold">
                        <tr>
                          <th className="border border-slate-400 p-1 text-center">Total PM Aktif</th>
                          <th className="border border-slate-400 p-1 text-right">Total RAB Harian</th>
                          <th className="border border-slate-400 p-1 text-right">Realisasi Belanja</th>
                          <th className="border border-slate-400 p-1 text-right">Alokasi Bumbu ({firstBumbu}%)</th>
                          <th className="border border-slate-400 p-1 text-right">Sisa / Selisih Anggaran</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td className="border border-slate-300 p-1 text-center font-bold">
                            Besar: {totalPmBesar} | Kecil: {totalPmKecil}
                          </td>
                          <td className="border border-slate-300 p-1 text-right font-bold">{formatRupiah(totalRab)}</td>
                          <td className="border border-slate-300 p-1 text-right font-bold text-[#112461]">
                            {formatRupiah(totalAct)}
                          </td>
                          <td className="border border-slate-300 p-1 text-right">{formatRupiah(totalBumbu)}</td>
                          <td
                            className={`border border-slate-300 p-1 text-right font-bold ${
                              sisa < 0 ? "text-red-700" : "text-emerald-700"
                            }`}
                          >
                            {formatRupiah(sisa)}
                          </td>
                        </tr>
                      </tbody>
                    </table>

                    {day.foodCosts.map((fc, fi) => {
                      const mode = fc.planningMode || "with_bumbu_10";
                      const bPct = fc.bumbuPct ?? 10;
                      const blocks: React.ReactNode[] = [];

                      if (fc.pmKecil > 0 || fc.bahanKecil.length > 0) {
                        subCounter += 1;
                        const rawSum = fc.bahanKecil.reduce((s, b) => s + (b.hargaTotal || 0), 0);
                        const totalBahan = fc.totalBahanKecil ?? rawSum;
                        const bumbu =
                          fc.bumbuKecil ?? (mode === "with_bumbu_10" ? Math.round(totalBahan * (bPct / 100)) : 0);
                        const sub = fc.subtotalKecil ?? (mode === "with_bumbu_10" ? totalBahan + bumbu : totalBahan);
                        blocks.push(
                          renderFc21ColTable(fc, `${subCounter}. PORSI KECIL`, {
                            label: "PORSI KECIL",
                            pmCount: fc.pmKecil,
                            targetPrice: fc.plafonKecil ?? 8000,
                            costPerPorsi: fc.costPerPorsiKecil || (fc.pmKecil > 0 ? sub / fc.pmKecil : 0),
                            totalBahanCost: totalBahan,
                            bumbuCost: bumbu,
                            subtotalCost: sub,
                            akgLabel: fc.akgLabelKecil,
                            akgTargets: fc.akgTargetsKecil,
                            items: fc.bahanKecil,
                          })
                        );
                      }

                      if (fc.pmBesar > 0 || fc.bahanBesar.length > 0) {
                        subCounter += 1;
                        const rawSum = fc.bahanBesar.reduce((s, b) => s + (b.hargaTotal || 0), 0);
                        const totalBahan = fc.totalBahanBesar ?? rawSum;
                        const bumbu =
                          fc.bumbuBesar ?? (mode === "with_bumbu_10" ? Math.round(totalBahan * (bPct / 100)) : 0);
                        const sub = fc.subtotalBesar ?? (mode === "with_bumbu_10" ? totalBahan + bumbu : totalBahan);
                        blocks.push(
                          renderFc21ColTable(fc, `${subCounter}. PORSI BESAR`, {
                            label: "PORSI BESAR",
                            pmCount: fc.pmBesar,
                            targetPrice: fc.plafonBesar ?? 10000,
                            costPerPorsi: fc.costPerPorsiBesar || (fc.pmBesar > 0 ? sub / fc.pmBesar : 0),
                            totalBahanCost: totalBahan,
                            bumbuCost: bumbu,
                            subtotalCost: sub,
                            akgLabel: fc.akgLabelBesar,
                            akgTargets: fc.akgTargetsBesar,
                            items: fc.bahanBesar,
                          })
                        );
                      }

                      return (
                        <div key={fi} className="space-y-3 border border-slate-200 p-2 rounded-xs">
                          {blocks}
                        </div>
                      );
                    })}

                    {renderSignatureBlock("food_cost", dayDateStr)}
                  </div>
                );
              })
            )}
          </div>
        ),
      });
    }

    // 7. PO BAHAN BAKU
    if (folderId === "nota_pesanan") {
      const daysWithNota = chronologicalDays.filter(
        (d) =>
          (d.notaSheets && d.notaSheets.some((s) => s.items.length > 0)) ||
          d.notaItems.length > 0
      );
      previewSheets.push({
        key: folderId,
        shortLabel: "7. PO Bahan",
        label: meta?.title || "7. PO Bahan Baku",
        content: (
          <div className="space-y-4">
            <div className="bg-[#112461] text-white px-3 py-2">
              <div className="text-[11px] font-extrabold">BAGIAN 7 — PO BAHAN BAKU KESELURUHAN</div>
              <div className="text-[9px] text-slate-200">
                Seluruh sheet PO (Nota Otomatis, Bahan Baku Utama, Bumbu &amp; Kustom) berurutan per tanggal • {rangeLabel}
              </div>
            </div>
            {daysWithNota.length === 0 ? (
              <p className="text-[10px] text-slate-500">Belum ada data PO Bahan Baku pada rentang tanggal ini.</p>
            ) : (
              daysWithNota.map((day, dIdx) => {
                const sheets =
                  day.notaSheets && day.notaSheets.length > 0
                    ? day.notaSheets.filter((s) => s.items.length > 0)
                    : [
                        {
                          sheetId: "sheet_otomatis",
                          title: "PO Bahan Baku Keseluruhan",
                          kind: "otomatis" as const,
                          subtitle: day.primaryMenuName,
                          kepada: "Penyedia Logistik Bahan Makanan",
                          items: day.notaItems,
                          totalBelanja: day.notaTotalBelanja,
                        },
                      ];
                const grandTotal =
                  day.notaTotalBelanja > 0
                    ? day.notaTotalBelanja
                    : sheets.reduce((s, sh) => s + sh.totalBelanja, 0);

                return (
                  <div
                    key={`${day.id}_${dIdx}`}
                    className={`space-y-2 ${dIdx > 0 ? "pt-3 border-t border-dashed border-slate-300" : ""}`}
                  >
                    <div className="text-[10px] font-extrabold text-[#112461] bg-indigo-50 border border-indigo-200 px-2.5 py-1 flex flex-wrap items-center justify-between gap-2">
                      <span>
                        {formatIndonesianDate(day.dateStr) || day.dateStr} (Hari Ke-{day.hariKe}) — {day.primaryMenuName}
                      </span>
                      <span className="tabular-nums">
                        {sheets.length} Lembar PO • Total Harian: {formatRupiah(grandTotal)}
                      </span>
                    </div>

                    {sheets.map((sh, sIdx) => (
                      <div key={`${sh.sheetId}_${sIdx}`} className="space-y-1">
                        <div className="text-[9px] font-bold text-slate-800 flex items-center justify-between">
                          <span>
                            {sh.title}
                            {sh.kepada ? ` • Kepada: ${sh.kepada}` : ""}
                          </span>
                          <span className="text-indigo-800 tabular-nums">{sh.items.length} Item</span>
                        </div>
                        <table className="w-full border-collapse text-[8.5px] tabular-nums">
                          <thead className="bg-[#92D050] text-black font-bold">
                            <tr>
                              <th className="border border-slate-500 p-1 text-center w-7">No.</th>
                              <th className="border border-slate-500 p-1 text-left">Uraian Jenis Bahan Makanan</th>
                              <th className="border border-slate-500 p-1 text-center">Jumlah</th>
                              <th className="border border-slate-500 p-1 text-center">Satuan</th>
                              <th className="border border-slate-500 p-1 text-right">Harga</th>
                              <th className="border border-slate-500 p-1 text-right">Total</th>
                            </tr>
                          </thead>
                          <tbody>
                            {sh.items.map((n, idx) => (
                              <tr key={idx} className={idx % 2 === 1 ? "bg-slate-50" : ""}>
                                <td className="border border-slate-300 p-1 text-center">{idx + 1}</td>
                                <td className="border border-slate-300 p-1 font-bold">{n.nama}</td>
                                <td className="border border-slate-300 p-1 text-center">
                                  {Number.isInteger(n.jumlah) ? String(n.jumlah) : Number(n.jumlah.toFixed(1)).toString()}
                                </td>
                                <td className="border border-slate-300 p-1 text-center">{n.satuan}</td>
                                <td className="border border-slate-300 p-1 text-right">
                                  {formatRupiah(n.hargaSatuan)}
                                </td>
                                <td className="border border-slate-300 p-1 text-right font-bold">
                                  {formatRupiah(n.total)}
                                </td>
                              </tr>
                            ))}
                            <tr className="bg-emerald-50 font-bold text-emerald-900">
                              <td colSpan={5} className="border border-slate-300 p-1 text-right">
                                TOTAL BELANJA KESELURUHAN
                              </td>
                              <td className="border border-slate-300 p-1 text-right">
                                {formatRupiah(sh.totalBelanja)}
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                    ))}
                  </div>
                );
              })
            )}
            {renderSignatureBlock("nota_pesanan")}
          </div>
        ),
      });
    }

    // 6. MENU IKSS & IKSS FOTO MENU
    if (folderId === "ikss") {
      const allIkss = chronologicalDays
        .flatMap((d) =>
          (d.ikssRows || []).map((r) => ({ ...r, dateStr: r.dateStr || d.dateStr }))
        )
        .sort((a, b) => a.dateStr.localeCompare(b.dateStr) || a.hariKe - b.hariKe);
      const allIkssPhotos = chronologicalDays
        .flatMap((d) =>
          (d.ikssPhotos || []).map((p) => ({ ...p, dateStr: p.dateStr || d.dateStr }))
        )
        .sort((a, b) => a.dateStr.localeCompare(b.dateStr) || a.hariKe - b.hariKe);

      const activeNutri = allIkss.filter(
        (r) => r.energi > 0 || r.protein > 0 || r.lemak > 0 || r.kh > 0 || r.serat > 0
      );
      const avgCount = activeNutri.length || allIkss.length || 1;
      const avgEnergi = activeNutri.reduce((s, r) => s + r.energi, 0) / avgCount;
      const avgProtein = activeNutri.reduce((s, r) => s + r.protein, 0) / avgCount;
      const avgLemak = activeNutri.reduce((s, r) => s + r.lemak, 0) / avgCount;
      const avgKh = activeNutri.reduce((s, r) => s + r.kh, 0) / avgCount;
      const avgSerat = activeNutri.reduce((s, r) => s + r.serat, 0) / avgCount;
      const avgPM =
        allIkss.length > 0
          ? Math.round(allIkss.reduce((s, r) => s + r.jumlahPM, 0) / allIkss.length)
          : 0;

      previewSheets.push({
        key: folderId,
        shortLabel: "8. IKSS & Foto",
        label: meta?.title || "8. Semua Menu IKSS & Foto Menu",
        content: (
          <div className="space-y-4">
            <div className="bg-[#112461] text-white px-3 py-2">
              <div className="text-[11px] font-extrabold">
                BAGIAN 8 — SEMUA MENU IKSS &amp; IKSS FOTO MENU
              </div>
              <div className="text-[9px] text-slate-200">
                Rekap nilai gizi seluruh kategori IKSS &amp; dokumentasi foto menu harian urut tanggal • {rangeLabel}
              </div>
            </div>
            {allIkss.length === 0 &&
            allIkssPhotos.length === 0 &&
            filteredSavedIkssArchives.length === 0 ? (
              <p className="text-[10px] text-slate-500">Belum ada data, foto menu, atau lembar kerja IKSS pada rentang tanggal terpilih.</p>
            ) : (
              <>
                {allIkss.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[10px] font-extrabold text-[#112461]">
                      8A. Rekap Harian Menu &amp; Nilai Gizi Lengkap Semua Kategori IKSS ({allIkss.length} Entri)
                    </div>
                    <table className="w-full border-collapse text-[8.5px] tabular-nums">
                      <thead className="bg-slate-200 font-bold">
                        <tr>
                          <th className="border border-slate-400 p-1 text-center w-6">No</th>
                          <th className="border border-slate-400 p-1 text-left">Hari, Tanggal</th>
                          <th className="border border-slate-400 p-1 text-left">Kategori</th>
                          <th className="border border-slate-400 p-1 text-left">Nama Menu</th>
                          <th className="border border-slate-400 p-1 text-right">Energi (kkal)</th>
                          <th className="border border-slate-400 p-1 text-right">Protein (g)</th>
                          <th className="border border-slate-400 p-1 text-right">Lemak (g)</th>
                          <th className="border border-slate-400 p-1 text-right">KH (g)</th>
                          <th className="border border-slate-400 p-1 text-right">Serat (g)</th>
                          <th className="border border-slate-400 p-1 text-center">PM</th>
                        </tr>
                      </thead>
                      <tbody>
                        {allIkss.map((r, idx) => (
                          <tr key={`${r.dateStr}_${r.hariKe}_${idx}`} className={idx % 2 === 1 ? "bg-slate-50" : ""}>
                            <td className="border border-slate-300 p-1 text-center">{idx + 1}</td>
                            <td className="border border-slate-300 p-1 whitespace-nowrap">
                              {formatIndonesianDate(r.dateStr) || r.dateStr}
                            </td>
                            <td className="border border-slate-300 p-1 font-bold">{r.sheetTitle}</td>
                            <td className="border border-slate-300 p-1">{r.namaMenu}</td>
                            <td className="border border-slate-300 p-1 text-right font-bold">
                              {r.energi.toFixed(1)}
                            </td>
                            <td className="border border-slate-300 p-1 text-right">
                              {r.protein.toFixed(1)}
                            </td>
                            <td className="border border-slate-300 p-1 text-right">
                              {r.lemak.toFixed(1)}
                            </td>
                            <td className="border border-slate-300 p-1 text-right">
                              {r.kh.toFixed(1)}
                            </td>
                            <td className="border border-slate-300 p-1 text-right">
                              {r.serat.toFixed(1)}
                            </td>
                            <td className="border border-slate-300 p-1 text-center">{r.jumlahPM}</td>
                          </tr>
                        ))}
                        <tr className="bg-emerald-50 font-bold text-emerald-900">
                          <td colSpan={4} className="border border-slate-300 p-1 text-right">
                            Nilai Rata-Rata IKSS
                          </td>
                          <td className="border border-slate-300 p-1 text-right">
                            {avgEnergi.toFixed(1)}
                          </td>
                          <td className="border border-slate-300 p-1 text-right">
                            {avgProtein.toFixed(1)}
                          </td>
                          <td className="border border-slate-300 p-1 text-right">
                            {avgLemak.toFixed(1)}
                          </td>
                          <td className="border border-slate-300 p-1 text-right">
                            {avgKh.toFixed(1)}
                          </td>
                          <td className="border border-slate-300 p-1 text-right">
                            {avgSerat.toFixed(1)}
                          </td>
                          <td className="border border-slate-300 p-1 text-center">{avgPM}</td>
                        </tr>
                      </tbody>
                    </table>
                    {renderSignatureBlock("ikss")}
                  </div>
                )}

                {allIkssPhotos.length > 0 && (
                  <div className="space-y-1.5 pt-2 border-t border-slate-200">
                    <div className="text-[10px] font-extrabold text-[#112461]">
                      8B. IKSS Foto Menu — Dokumentasi Menu Harian ({allIkssPhotos.length} Entri Urut Tanggal)
                    </div>
                    <table className="w-full border-collapse text-[8.5px]">
                      <thead className="bg-slate-200 font-bold">
                        <tr>
                          <th className="border border-slate-400 p-1 text-center w-6">No</th>
                          <th className="border border-slate-400 p-1 text-left w-[18%]">Hari, Tanggal</th>
                          <th className="border border-slate-400 p-1 text-left w-[17%]">Kategori Sasaran</th>
                          <th className="border border-slate-400 p-1 text-left w-[21%]">Nama Menu</th>
                          <th className="border border-slate-400 p-1 text-center w-[24%]">Foto Menu</th>
                          <th className="border border-slate-400 p-1 text-left w-[20%]">Status &amp; Keterangan</th>
                        </tr>
                      </thead>
                      <tbody>
                        {allIkssPhotos.map((p, idx) => (
                          <tr
                            key={`${p.dateStr}_${p.worksheetId || idx}_${idx}`}
                            className={idx % 2 === 1 ? "bg-slate-50" : ""}
                          >
                            <td className="border border-slate-300 p-1 text-center">{idx + 1}</td>
                            <td className="border border-slate-300 p-1">
                              <div className="font-bold">
                                {formatIndonesianDate(p.dateStr) || p.dateStr}
                              </div>
                              <div className="text-[7.5px] text-slate-500">
                                Hari Ke-{p.hariKe} ({p.jumlahPM} PM)
                              </div>
                            </td>
                            <td className="border border-slate-300 p-1 font-bold">{p.sheetTitle}</td>
                            <td className="border border-slate-300 p-1">{p.namaMenu}</td>
                            <td className="border border-slate-300 p-1 text-center">
                              {p.imageUrl ? (
                                <img
                                  src={p.imageUrl}
                                  alt={p.namaMenu}
                                  className="w-28 h-20 object-cover mx-auto rounded-xs border border-slate-300"
                                />
                              ) : (
                                <span className="text-slate-400 italic">Belum ada file gambar</span>
                              )}
                            </td>
                            <td className="border border-slate-300 p-1">
                              <div className="font-bold text-teal-900">
                                {p.posted ? "Sudah Posting" : "Terunggah / Draft"}
                              </div>
                              {p.caption && <div className="text-slate-600 mt-0.5">{p.caption}</div>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {renderSignatureBlock("ikss")}
                  </div>
                )}

                {renderSavedArchiveTables(filteredSavedIkssArchives, "Arsip Lembar Kerja IKSS")}
              </>
            )}
            {allIkss.length === 0 && allIkssPhotos.length === 0 && renderSignatureBlock("ikss")}
          </div>
        ),
      });
    }

    // 9. SEMUA FORM SOP (9A–9E — No orphan banner page, clean per-plan grouping, blank rows omitted, per-form TTDs)
    if (folderId === "form_sop") {

      const allSop = chronologicalDays
        .flatMap((d) =>
          (d.sopRecords || []).map((s) => ({ ...s, dateStr: s.dateStr || d.dateStr }))
        )
        .sort((a, b) => a.dateStr.localeCompare(b.dateStr) || a.planTitle.localeCompare(b.planTitle));

      const uniquePlans: string[] = Array.from(
        new Set(allSop.map((s) => String(s.planTitle || "PESERTA DIDIK")))
      );
      const organoRecords = allSop.filter(
        (s) => s.organoleptikDishes && s.organoleptikDishes.some((d) => d.namaHidangan && d.namaHidangan.trim() !== "")
      );

      // 9A. Lampiran 3 — Checklist Uji Organoleptik (Borderless colon metadata + 2-row merged header)
      if (organoRecords.length > 0) {
        previewSheets.push({
          key: "form_sop_9a",
          shortLabel: "9A. Organoleptik",
          label: "9A. Lampiran 3 — Checklist Uji Organoleptik",
          content: (
            <div className="space-y-5">
              {organoRecords.map((s, idx) => {
                const dateFormatted = formatIndonesianDate(s.dateStr) || s.dateStr;
                const dishes = (s.organoleptikDishes || []).filter((d) => d.namaHidangan?.trim());
                const tempatInstansi = s.organoleptikTempat || profile.namaLembaga || "-";
                const namaRuang = s.organoleptikNamaTempat || "Ruang Ahli Gizi";
                return (
                  <div
                    key={`org_${s.dateStr}_${s.planTitle}_${idx}`}
                    className={`space-y-2 ${idx > 0 ? "pt-4 border-t-2 border-dashed border-slate-300" : ""}`}
                  >
                    <div className="text-[9.5px] font-bold text-slate-800">Lampiran 3.</div>
                    <div className="text-center">
                      <div className="text-[12px] font-black text-slate-900">CHECKLIST UJI ORGANOLEPTIK</div>
                      <div className="text-[10px] font-extrabold text-slate-800">
                        {(s.planTitle || "PESERTA DIDIK").toUpperCase()}
                      </div>
                    </div>

                    <div className="grid grid-cols-[150px_10px_1fr] gap-y-0.5 text-[8.5px] text-slate-900">
                      <div className="font-bold">Nama Pemeriksa</div>
                      <div className="font-bold">:</div>
                      <div>{s.organoleptikPemeriksa || profile.namaAhliGizi || "-"}</div>
                      <div className="font-bold">Tempat Pemeriksaan</div>
                      <div className="font-bold">:</div>
                      <div>{tempatInstansi}</div>
                      <div className="font-bold">Nama Tempat Pemeriksa</div>
                      <div className="font-bold">:</div>
                      <div>{namaRuang}</div>
                      <div className="font-bold">Hari/Tanggal Pemeriksa</div>
                      <div className="font-bold">:</div>
                      <div>{dateFormatted}</div>
                      <div className="font-bold">Waktu Pemeriksa</div>
                      <div className="font-bold">:</div>
                      <div>{s.organoleptikWaktu || "-"}</div>
                    </div>

                    <table className="w-full border-collapse text-[8.5px]">
                      <thead className="bg-slate-200 font-bold">
                        <tr>
                          <th rowSpan={2} className="border border-slate-400 p-1 text-center w-6 align-middle">No</th>
                          <th rowSpan={2} className="border border-slate-400 p-1 text-left align-middle">Nama Hidangan</th>
                          <th colSpan={4} className="border border-slate-400 p-1 text-center align-middle">
                            <div>Hasil Pemeriksaan</div>
                            <div className="text-[7px] font-normal">(diberi skor 1-5)</div>
                          </th>
                          <th rowSpan={2} className="border border-slate-400 p-1 text-center w-[21%] align-middle">
                            Sebelum Pengantaran/ Tiba di Lokasi/ Sebelum Dikonsumsi
                          </th>
                          <th rowSpan={2} className="border border-slate-400 p-1 text-center align-middle">Ket</th>
                        </tr>
                        <tr>
                          <th className="border border-slate-400 p-1 text-center">Rasa</th>
                          <th className="border border-slate-400 p-1 text-center">Warna</th>
                          <th className="border border-slate-400 p-1 text-center">Aroma</th>
                          <th className="border border-slate-400 p-1 text-center">Tekstur</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dishes.map((d, di) => (
                          <tr key={di} className={di % 2 === 1 ? "bg-slate-50" : ""}>
                            <td className="border border-slate-300 p-1 text-center">{di + 1}</td>
                            <td className="border border-slate-300 p-1 font-bold">{d.namaHidangan}</td>
                            <td className="border border-slate-300 p-1 text-center font-bold">{d.rasa ?? "5"}</td>
                            <td className="border border-slate-300 p-1 text-center font-bold">{d.warna ?? "5"}</td>
                            <td className="border border-slate-300 p-1 text-center font-bold">{d.aroma ?? "5"}</td>
                            <td className="border border-slate-300 p-1 text-center font-bold">{d.tekstur ?? "5"}</td>
                            <td className="border border-slate-300 p-1 text-center">{d.waktuUji ?? "Sebelum Pengantaran"}</td>
                            <td className="border border-slate-300 p-1">{d.ket ?? ""}</td>
                          </tr>
                        ))}
                        <tr className="bg-slate-100 font-bold">
                          <td colSpan={6} className="border border-slate-300 p-1 text-center">
                            Kesimpulan Menu MBG
                          </td>
                          <td colSpan={2} className="border border-slate-300 p-1 text-center">
                            {s.organoleptikKesimpulan || "Aman dikonsumsi"}
                          </td>
                        </tr>
                      </tbody>
                    </table>

                    <div className="text-[8px] text-slate-700 leading-snug space-y-0.5">
                      <div className="font-bold underline">Catatan :</div>
                      <div>
                        1. Pilih salah satu waktu untuk pengisian hasil pelaksanaan uji organoleptik (Sebelum Pengantaran/Saat Tiba di Lokasi/Sebelum Dikonsumsi).
                      </div>
                      <div>
                        2. Form dibawa oleh supir untuk diberikan ke penanggung jawab program MBG dan diambil kembali bersamaan dengan pengambilan ompreng MBG dan dibawa kembali ke SPPG.
                      </div>
                      <div className="italic">
                        Keterangan Skor : Sangat Baik : 5 | BAIK : 4 | Cukup : 3 | Kurang : 2 | Tidak Baik : 1
                      </div>
                    </div>

                    {renderSignatureBlock("sop_organoleptik", dateFormatted)}
                  </div>
                );
              })}
            </div>
          ),
        });
      }

      // 9B. Lampiran 2 — Checklist Sampel Makanan (grouped per plan + borderless metadata + 3-col TTD)
      const sampelPlanGroups = uniquePlans
        .map((planTitle) => {
          const rows = allSop
            .filter((s) => (s.planTitle || "PESERTA DIDIK") === planTitle)
            .flatMap((s) => {
              const kloters =
                s.sampelKloters && s.sampelKloters.length > 0
                  ? s.sampelKloters
                  : [
                      {
                        pengantaran: s.sampelPengantaran || "",
                        namaPetugas: s.sampelPetugas || "",
                        namaMakanan: s.sampelMakanan || "",
                        paraf: s.sampelParaf,
                      },
                    ];
              return kloters
                .filter((k) => (k.namaMakanan && k.namaMakanan.trim()) || (k.namaPetugas && k.namaPetugas.trim()))
                .map((k, kIdx) => ({ dateStr: s.dateStr, kloterIdx: kIdx, ...k }));
            });
          return { planTitle, rows };
        })
        .filter((g) => g.rows.length > 0);

      if (sampelPlanGroups.length > 0) {
        previewSheets.push({
          key: "form_sop_9b",
          shortLabel: "9B. Sampel",
          label: "9B. Lampiran 2 — Checklist Sampel Makanan",
          content: (
            <div className="space-y-5">
              {sampelPlanGroups.map((g, gIdx) => {
                const { monthName, romanMonth, year } = resolveSopPeriodMeta(
                  normRange.start,
                  normRange.end,
                  g.rows.map((r) => r.dateStr)
                );
                return (
                  <div
                    key={`smp_grp_${g.planTitle}_${gIdx}`}
                    className={`space-y-2 ${gIdx > 0 ? "pt-4 border-t-2 border-dashed border-slate-300" : ""}`}
                  >
                    <div className="flex items-center justify-between text-[9.5px] font-bold text-slate-800">
                      <span>Lampiran 2.</span>
                      <span>{g.planTitle.toUpperCase()}</span>
                    </div>
                    <div className="text-center">
                      <div className="text-[12px] font-black text-slate-900">CHECKLIST SAMPEL MAKANAN</div>
                      <div className="text-[9px] font-bold text-slate-700">
                        No : ..... / SOP / SM / {romanMonth} / {year}
                      </div>
                    </div>
                    <div className="grid grid-cols-[140px_10px_1fr] gap-y-0.5 text-[8.5px] text-slate-900">
                      <div className="font-bold">Nama SPPG</div>
                      <div className="font-bold">:</div>
                      <div>{profile.namaLembaga || "-"}</div>
                      <div className="font-bold">ID SPPG</div>
                      <div className="font-bold">:</div>
                      <div>{profile.idSPPG || "-"}</div>
                      <div className="font-bold">Kelompok Sasaran</div>
                      <div className="font-bold">:</div>
                      <div>{g.planTitle}</div>
                      <div className="font-bold">Periode (Bulan)</div>
                      <div className="font-bold">:</div>
                      <div>{monthName}</div>
                      <div className="font-bold">Tahun</div>
                      <div className="font-bold">:</div>
                      <div>{year}</div>
                    </div>
                    <table className="w-full border-collapse text-[8.5px]">
                      <thead className="bg-slate-200 font-bold">
                        <tr>
                          <th className="border border-slate-400 p-1 text-left w-[20%]">Tanggal</th>
                          <th className="border border-slate-400 p-1 text-center w-[13%]">Pengantaran</th>
                          <th className="border border-slate-400 p-1 text-left w-[21%]">Nama Petugas</th>
                          <th className="border border-slate-400 p-1 text-left w-[32%]">Nama Makanan</th>
                          <th className="border border-slate-400 p-1 text-center w-[14%]">Paraf (Pengawas Gizi/Ka SPPG)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {g.rows.map((row, idx) => (
                          <tr key={`smp_${row.dateStr}_${idx}`} className={idx % 2 === 1 ? "bg-slate-50" : ""}>
                            <td className="border border-slate-300 p-1 font-bold whitespace-nowrap">
                              {formatIndonesianDate(row.dateStr) || row.dateStr}
                            </td>
                            <td className="border border-slate-300 p-1 text-center font-bold">
                              {row.pengantaran || `Ke - ${row.kloterIdx + 1}`}
                            </td>
                            <td className="border border-slate-300 p-1">{row.namaPetugas || "-"}</td>
                            <td className="border border-slate-300 p-1">{row.namaMakanan || "-"}</td>
                            <td className="border border-slate-300 p-1 text-center font-bold">
                              {row.paraf ? "Sudah" : ""}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {renderSignatureBlock("sop_sampel")}
                  </div>
                );
              })}
            </div>
          ),
        });
      }

      // 9C. Form Penyimpanan Sampel Makanan (Chiller) (9-col 2-row merged header + OK/NOK checkmarks)
      const chillerPlanGroups = uniquePlans
        .map((planTitle) => {
          const rows = allSop.filter(
            (s) =>
              (s.planTitle || "PESERTA DIDIK") === planTitle &&
              ((s.penyimpananKode && s.penyimpananKode.trim()) ||
                (s.sampelMakanan && s.sampelMakanan.trim()) ||
                (s.penyimpananMasuk && s.penyimpananMasuk.trim()))
          );
          return { planTitle, rows };
        })
        .filter((g) => g.rows.length > 0);

      if (chillerPlanGroups.length > 0) {
        previewSheets.push({
          key: "form_sop_9c",
          shortLabel: "9C. Chiller",
          label: "9C. Form Penyimpanan Sampel Makanan (Chiller)",
          content: (
            <div className="space-y-5">
              {chillerPlanGroups.map((g, gIdx) => {
                const { monthName, year } = resolveSopPeriodMeta(
                  normRange.start,
                  normRange.end,
                  g.rows.map((r) => r.dateStr)
                );
                return (
                  <div
                    key={`chl_grp_${g.planTitle}_${gIdx}`}
                    className={`space-y-2 ${gIdx > 0 ? "pt-4 border-t-2 border-dashed border-slate-300" : ""}`}
                  >
                    <div className="text-center">
                      <div className="text-[12px] font-black text-slate-900">
                        FORM PENYIMPANAN SAMPEL MAKANAN (CHILLER)
                      </div>
                      <div className="text-[10px] font-extrabold text-slate-800">{g.planTitle.toUpperCase()}</div>
                    </div>
                    <div className="flex items-center justify-between text-[8.5px] font-bold text-slate-800">
                      <span>Bulan: {monthName} &nbsp;&nbsp; Tahun: {year}</span>
                      <span>SPPG {profile.namaLembaga || "-"} / ID SPPG : {profile.idSPPG || "-"}</span>
                    </div>
                    <table className="w-full border-collapse text-[8.5px] tabular-nums">
                      <thead className="bg-slate-200 font-bold">
                        <tr>
                          <th rowSpan={2} className="border border-slate-400 p-1 text-left w-[24%] align-middle">Kode Identitas Makanan</th>
                          <th rowSpan={2} className="border border-slate-400 p-1 text-center w-[9%] align-middle">Jumlah Sampel</th>
                          <th colSpan={2} className="border border-slate-400 p-1 text-center align-middle">Kondisi Sampel</th>
                          <th rowSpan={2} className="border border-slate-400 p-1 text-left w-[17%] align-middle">Nama Penanggung Jawab</th>
                          <th colSpan={2} className="border border-slate-400 p-1 text-center align-middle">Masuk Chiler</th>
                          <th colSpan={2} className="border border-slate-400 p-1 text-center align-middle">Keluar Chiler</th>
                        </tr>
                        <tr>
                          <th className="border border-slate-400 p-1 text-center w-[5%]">OK</th>
                          <th className="border border-slate-400 p-1 text-center w-[5%]">NOK</th>
                          <th className="border border-slate-400 p-1 text-center w-[12%]">Tanggal</th>
                          <th className="border border-slate-400 p-1 text-center w-[8%]">Jam</th>
                          <th className="border border-slate-400 p-1 text-center w-[12%]">Tanggal</th>
                          <th className="border border-slate-400 p-1 text-center w-[8%]">Jam</th>
                        </tr>
                      </thead>
                      <tbody>
                        {g.rows.map((s, idx) => {
                          const isOk = s.penyimpananKondisi !== "NOK";
                          const isNok = s.penyimpananKondisi === "NOK";
                          const mParts = (s.penyimpananMasuk || "").split(" ");
                          const kParts = (s.penyimpananKeluar || "").split(" ");
                          const mTgl = s.penyimpananMasukTanggal || mParts[0] || "-";
                          const mJam = s.penyimpananMasukJam || mParts[1] || "-";
                          const kTgl = s.penyimpananKeluarTanggal || kParts[0] || "-";
                          const kJam = s.penyimpananKeluarJam || kParts[1] || "-";
                          return (
                            <tr key={`chiller_${s.dateStr}_${idx}`} className={idx % 2 === 1 ? "bg-slate-50" : ""}>
                              <td className="border border-slate-300 p-1 font-bold">{s.penyimpananKode || "-"}</td>
                              <td className="border border-slate-300 p-1 text-center">{s.penyimpananJumlah || "1 Porsi"}</td>
                              <td className="border border-slate-300 p-1 text-center font-bold text-emerald-700">{isOk ? "✓" : ""}</td>
                              <td className="border border-slate-300 p-1 text-center font-bold text-red-700">{isNok ? "✓" : ""}</td>
                              <td className="border border-slate-300 p-1">
                                {profile.namaAhliGizi || s.organoleptikPemeriksa || "-"}
                              </td>
                              <td className="border border-slate-300 p-1 text-center">{mTgl}</td>
                              <td className="border border-slate-300 p-1 text-center">{mJam}</td>
                              <td className="border border-slate-300 p-1 text-center">{kTgl}</td>
                              <td className="border border-slate-300 p-1 text-center">{kJam}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                    {renderSignatureBlock("sop_chiller")}
                  </div>
                );
              })}
            </div>
          ),
        });
      }

      // 9D. Laporan Suhu Makanan Masak (grouped per plan, vertical rowSpan per date + 1-col Pengawas Gizi)
      const suhuMasakGroups = uniquePlans
        .map((planTitle) => {
          const dayRecords = allSop
            .filter((s) => (s.planTitle || "PESERTA DIDIK") === planTitle)
            .map((s) => ({
              dateStr: s.dateStr,
              paraf: Boolean(s.suhuMasakParaf),
              dishes: (s.suhuMasakDishes || []).filter((d) => d.namaMakanan && d.namaMakanan.trim()),
            }))
            .filter((rec) => rec.dishes.length > 0);
          return { planTitle, dayRecords };
        })
        .filter((g) => g.dayRecords.length > 0);

      if (suhuMasakGroups.length > 0) {
        previewSheets.push({
          key: "form_sop_9d",
          shortLabel: "9D. Suhu Masak",
          label: "9D. Laporan Suhu Makanan Masak",
          content: (
            <div className="space-y-5">
              {suhuMasakGroups.map((g, gIdx) => {
                const { monthYearDisplay } = resolveSopPeriodMeta(
                  normRange.start,
                  normRange.end,
                  g.dayRecords.map((r) => r.dateStr)
                );
                return (
                  <div
                    key={`smk_grp_${g.planTitle}_${gIdx}`}
                    className={`space-y-2 ${gIdx > 0 ? "pt-4 border-t-2 border-dashed border-slate-300" : ""}`}
                  >
                    <div className="text-center text-[12px] font-black italic text-slate-900">
                      LAPORAN SUHU MAKANAN MASAK
                    </div>
                    <div className="flex items-center justify-between text-[9px] font-bold text-[#112461]">
                      <span>Bulan : {monthYearDisplay}</span>
                      <span>Kelompok Sasaran: {g.planTitle}</span>
                    </div>
                    <table className="w-full border-collapse text-[8.5px] tabular-nums">
                      <thead className="bg-slate-200 font-bold">
                        <tr>
                          <th className="border border-slate-400 p-1 text-left w-[24%]">Tanggal</th>
                          <th className="border border-slate-400 p-1 text-left w-[46%]">Nama Makanan</th>
                          <th className="border border-slate-400 p-1 text-center w-[18%]">Suhu Makanan (°C)</th>
                          <th className="border border-slate-400 p-1 text-center w-[12%]">Paraf</th>
                        </tr>
                      </thead>
                      <tbody>
                        {g.dayRecords.map((rec, rIdx) => {
                          const dateLbl = formatIndonesianDate(rec.dateStr) || rec.dateStr;
                          const zebra = rIdx % 2 === 1 ? "bg-slate-50" : "";
                          return rec.dishes.map((dish, dIdx) => (
                            <tr key={`smk_${rec.dateStr}_${rIdx}_${dIdx}`} className={zebra}>
                              {dIdx === 0 && (
                                <td rowSpan={rec.dishes.length} className="border border-slate-300 p-1 font-bold whitespace-nowrap align-middle">
                                  {dateLbl}
                                </td>
                              )}
                              <td className="border border-slate-300 p-1">{dish.namaMakanan}</td>
                              <td className="border border-slate-300 p-1 text-center font-bold">
                                {dish.suhuC ? dish.suhuC : ""}
                              </td>
                              {dIdx === 0 && (
                                <td rowSpan={rec.dishes.length} className="border border-slate-300 p-1 text-center font-bold align-middle">
                                  {rec.paraf ? "Sudah" : ""}
                                </td>
                              )}
                            </tr>
                          ));
                        })}
                      </tbody>
                    </table>
                    {renderSignatureBlock("sop_suhu")}
                  </div>
                );
              })}
            </div>
          ),
        });
      }

      // 9E. Laporan Suhu Makanan Masuk Ompreng (grouped per plan, vertical rowSpan per date + 1-col Pengawas Gizi)
      const suhuOmprengGroups = uniquePlans
        .map((planTitle) => {
          const dayRecords = allSop
            .filter((s) => (s.planTitle || "PESERTA DIDIK") === planTitle)
            .map((s) => ({
              dateStr: s.dateStr,
              paraf: Boolean(s.suhuOmprengParaf),
              dishes: (s.suhuOmprengDishes || []).filter((d) => d.namaMakanan && d.namaMakanan.trim()),
            }))
            .filter((rec) => rec.dishes.length > 0);
          return { planTitle, dayRecords };
        })
        .filter((g) => g.dayRecords.length > 0);

      if (suhuOmprengGroups.length > 0) {
        previewSheets.push({
          key: "form_sop_9e",
          shortLabel: "9E. Ompreng",
          label: "9E. Laporan Suhu Makanan Masuk Ompreng",
          content: (
            <div className="space-y-5">
              {suhuOmprengGroups.map((g, gIdx) => {
                const { monthYearDisplay } = resolveSopPeriodMeta(
                  normRange.start,
                  normRange.end,
                  g.dayRecords.map((r) => r.dateStr)
                );
                return (
                  <div
                    key={`som_grp_${g.planTitle}_${gIdx}`}
                    className={`space-y-2 ${gIdx > 0 ? "pt-4 border-t-2 border-dashed border-slate-300" : ""}`}
                  >
                    <div className="text-center text-[12px] font-black italic text-slate-900">
                      LAPORAN SUHU MAKANAN MASUK OMPRENG
                    </div>
                    <div className="flex items-center justify-between text-[9px] font-bold text-[#112461]">
                      <span>Bulan : {monthYearDisplay}</span>
                      <span>Kelompok Sasaran: {g.planTitle}</span>
                    </div>
                    <table className="w-full border-collapse text-[8.5px] tabular-nums">
                      <thead className="bg-slate-200 font-bold">
                        <tr>
                          <th className="border border-slate-400 p-1 text-left w-[24%]">Tanggal</th>
                          <th className="border border-slate-400 p-1 text-left w-[46%]">Nama Makanan</th>
                          <th className="border border-slate-400 p-1 text-center w-[18%]">Suhu Makanan (°C)</th>
                          <th className="border border-slate-400 p-1 text-center w-[12%]">Paraf</th>
                        </tr>
                      </thead>
                      <tbody>
                        {g.dayRecords.map((rec, rIdx) => {
                          const dateLbl = formatIndonesianDate(rec.dateStr) || rec.dateStr;
                          const zebra = rIdx % 2 === 1 ? "bg-slate-50" : "";
                          return rec.dishes.map((dish, dIdx) => (
                            <tr key={`som_${rec.dateStr}_${rIdx}_${dIdx}`} className={zebra}>
                              {dIdx === 0 && (
                                <td rowSpan={rec.dishes.length} className="border border-slate-300 p-1 font-bold whitespace-nowrap align-middle">
                                  {dateLbl}
                                </td>
                              )}
                              <td className="border border-slate-300 p-1">{dish.namaMakanan}</td>
                              <td className="border border-slate-300 p-1 text-center font-bold">
                                {dish.suhuC ? dish.suhuC : ""}
                              </td>
                              {dIdx === 0 && (
                                <td rowSpan={rec.dishes.length} className="border border-slate-300 p-1 text-center font-bold align-middle">
                                  {rec.paraf ? "Sudah" : ""}
                                </td>
                              )}
                            </tr>
                          ));
                        })}
                      </tbody>
                    </table>
                    {renderSignatureBlock("sop_suhu")}
                  </div>
                );
              })}
            </div>
          ),
        });
      }

      if (
        organoRecords.length === 0 &&
        sampelPlanGroups.length === 0 &&
        chillerPlanGroups.length === 0 &&
        suhuMasakGroups.length === 0 &&
        suhuOmprengGroups.length === 0
      ) {
        previewSheets.push({
          key: folderId,
          shortLabel: "9. Form SOP",
          label: meta?.title || "9. Semua Form SOP",
          content: (
            <div className="space-y-4">
              <div className="bg-[#112461] text-white px-3 py-2">
                <div className="text-[11px] font-extrabold">
                  BAGIAN 9 — SEMUA FORM SOP (5 FORMULIR LENGKAP)
                </div>
                <div className="text-[9px] text-slate-200">
                  Uji Organoleptik, Sampel Makanan, Penyimpanan Chiller, Suhu Makanan Masak &amp; Suhu Masuk Ompreng • {rangeLabel}
                </div>
              </div>
              {filteredSavedSopArchives.length === 0 ? (
                <p className="text-[10px] text-slate-500">Belum ada data atau lembar kerja Form SOP pada rentang tanggal terpilih.</p>
              ) : (
                renderSavedArchiveTables(filteredSavedSopArchives, "Arsip Lembar Kerja SOP")
              )}
            </div>
          ),
        });
      }
    }
  });

  return (
    <div className="fixed inset-0 z-[99999] bg-slate-950/75 backdrop-blur-xs flex flex-col">
      {/* Top Control Header */}
      <div className="bg-slate-900 text-white px-4 md:px-6 py-3.5 border-b border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3 shrink-0">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <Monitor className="w-4 h-4 text-sky-400" />
            <h3 className="font-extrabold text-sm">
              Pratinjau Dokumen Siap Cetak (PDF, Word .DOCX &amp; Google Docs)
            </h3>
            <span className="px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-[10px] font-bold">
              KOP Surat Otomatis di Setiap Halaman
            </span>
          </div>
          <p className="text-[11px] text-slate-300 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1">
              <FolderTree className="w-3.5 h-3.5 text-amber-300" />
              Hierarki Drive: <strong className="text-white">{hierarchyPreviewPath}</strong>
            </span>
          </p>
        </div>

        {/* Paper Size, Orientation & Export Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Paper Size */}
          <div className="inline-flex rounded-xl bg-slate-800 p-1 border border-slate-700 text-[11px] font-bold">
            {(["A4", "F4"] as const).map((sz) => (
              <button
                key={sz}
                type="button"
                onClick={() => setPaperSize(sz)}
                className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                  paperSize === sz ? "bg-indigo-500 text-white" : "text-slate-300 hover:text-white"
                }`}
              >
                {sz}
              </button>
            ))}
          </div>

          {/* Orientation */}
          <div className="inline-flex rounded-xl bg-slate-800 p-1 border border-slate-700 text-[11px] font-bold">
            <button
              type="button"
              onClick={() => setOrientation("portrait")}
              className={`px-2.5 py-1 rounded-lg inline-flex items-center gap-1 transition cursor-pointer ${
                orientation === "portrait"
                  ? "bg-sky-500 text-slate-950"
                  : "text-slate-300 hover:text-white"
              }`}
            >
              <RectangleVertical className="w-3.5 h-3.5" />
              Potret
            </button>
            <button
              type="button"
              onClick={() => setOrientation("landscape")}
              className={`px-2.5 py-1 rounded-lg inline-flex items-center gap-1 transition cursor-pointer ${
                orientation === "landscape"
                  ? "bg-sky-500 text-slate-950"
                  : "text-slate-300 hover:text-white"
              }`}
            >
              <RectangleHorizontal className="w-3.5 h-3.5" />
              Lanskap
            </button>
          </div>

          {onDownloadPdf && (
            <button
              type="button"
              onClick={onDownloadPdf}
              disabled={isExportingPdf || orderedFolders.length === 0}
              className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-black inline-flex items-center gap-1.5 shadow-sm transition cursor-pointer disabled:opacity-50"
            >
              {isExportingPdf ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              {isExportingPdf ? "Menyiapkan Pratinjau..." : "Tinjau & Unduh PDF (.PDF)"}
            </button>
          )}

          <button
            type="button"
            onClick={onDownloadWord}
            disabled={isExportingWord || orderedFolders.length === 0}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-black inline-flex items-center gap-1.5 shadow-sm transition cursor-pointer disabled:opacity-50"
          >
            {isExportingWord ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            Unduh Word (.DOCX)
          </button>

          <button
            type="button"
            onClick={onExtractGoogleDocs}
            disabled={isExtractingDocs || orderedFolders.length === 0}
            className="px-4 py-2 bg-emerald-400 hover:bg-emerald-300 text-slate-950 rounded-xl text-xs font-black inline-flex items-center gap-1.5 shadow-sm transition cursor-pointer disabled:opacity-50"
          >
            {isExtractingDocs ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <FileText className="w-4 h-4" />
            )}
            Ekstrak Google Docs
          </button>

          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Sub-bar: Document Name + Dashboard Table Toggle + Bound Account Info + Quick Section Jump Bar */}
      <div className="bg-slate-800/95 text-slate-200 px-4 md:px-6 py-2.5 border-b border-slate-700 space-y-2 text-xs shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[260px]">
            <label className="font-bold text-slate-300 shrink-0">Nama File:</label>
            <input
              type="text"
              value={documentTitle}
              onChange={(e) => setDocumentTitle(e.target.value)}
              className="px-3 py-1 bg-slate-900 border border-slate-600 rounded-lg text-xs font-bold text-white flex-1 max-w-md"
            />
            <label className="inline-flex items-center gap-2 font-bold text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={includeDashboardSummary}
                onChange={(e) => setIncludeDashboardSummary(e.target.checked)}
                className="w-4 h-4 accent-sky-400 rounded cursor-pointer"
              />
              Sertakan Tabel Dasbor (Gizi vs Cost)
            </label>
          </div>

          <div className="flex items-center gap-2 text-[11px]">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            <span>
              Akun Terkait:{" "}
              <strong className="text-white">
                {driveSession?.email || boundUserEmail || "Belum terhubung"}
              </strong>
            </span>
          </div>
        </div>

        {/* Section Jump Pills */}
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="text-slate-400 font-semibold mr-1">Lompat ke Bagian:</span>
          {previewSheets.map((sh) => (
            <button
              key={`jump_${sh.key}`}
              type="button"
              onClick={() => jumpToSheet(sh.key)}
              className="px-2.5 py-0.5 rounded-md bg-slate-900/90 hover:bg-indigo-600 border border-slate-700 text-slate-200 hover:text-white font-bold transition cursor-pointer"
            >
              {sh.shortLabel}
            </button>
          ))}
        </div>
      </div>

      {/* Scrollable Paginated Sheets */}
      <div
        ref={scrollContainerRef}
        className="flex-1 overflow-y-auto bg-slate-700/60 p-4 md:p-8 space-y-6"
      >
        {previewSheets.map((sheet, idx) => {
          const sheetIsLand = Boolean(sheet.landscape || isLandscape);
          const sheetContainerClass = sheetIsLand
            ? "w-full max-w-[1060px] min-h-[680px]"
            : "w-full max-w-[770px] min-h-[1040px]";
          return (
            <div key={sheet.key} data-preview-sheet={sheet.key} className="space-y-1.5 scroll-mt-4">
              <div className="max-w-[1060px] mx-auto flex items-center justify-between text-[11px] font-bold text-slate-200 px-1">
                <span>
                  Bagian {idx + 1} dari {previewSheets.length} — {sheet.label}
                </span>
                <span className="text-slate-300">
                  {paperSize} {sheetIsLand ? "Lanskap (297×210 mm)" : "Potret (210×297 mm)"}
                </span>
              </div>

              <div
                className={`${sheetContainerClass} mx-auto bg-white text-slate-900 shadow-2xl border border-slate-300 rounded-sm p-6 md:p-8 flex flex-col justify-between font-sans`}
              >
                <div>
                  {!sheet.hideKopHeader && renderKopBlock()}
                  {sheet.content}
                </div>

                {!sheet.hideFooter && (
                  <div className="mt-6 pt-2 border-t border-slate-300 flex items-center justify-between text-[9px] text-slate-500">
                    <span>
                      {profile.namaLembaga || "SPPG"}
                      {profile.idSPPG ? ` (ID: ${profile.idSPPG})` : ""} • Arsip Resmi SISPERMBG
                    </span>
                    <span className="font-bold text-slate-700">
                      Bagian {idx + 1} dari {previewSheets.length}
                    </span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
