/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState, useCallback } from "react";
import { renderAsync } from "docx-preview";
import {
  X,
  FileText,
  Download,
  ZoomIn,
  ZoomOut,
  RotateCw,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Eye,
} from "lucide-react";
import { triggerDocxDownload } from "../lib/wordExport";
import type { WordOrientation, WordPaperSize } from "./WordDownloadControl";

export interface WordDocxResult {
  blob: Blob;
  filename: string;
}

interface WordPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  initialPaperSize: WordPaperSize;
  initialOrientation: WordOrientation;
  onPaperSizeChange?: (paperSize: WordPaperSize) => void;
  onOrientationChange?: (orientation: WordOrientation) => void;
  initialResult?: WordDocxResult | null;
  generateDocx: (
    paperSize: WordPaperSize,
    orientation: WordOrientation
  ) => Promise<WordDocxResult>;
  onDownloaded?: (result: WordDocxResult, paperSize: WordPaperSize, orientation: WordOrientation) => void;
}

interface LayoutAuditResult {
  pageCount: number;
  tableCount: number;
  overflowTableCount: number;
  headerOverlapCount: number;
}

export default function WordPreviewModal({
  isOpen,
  onClose,
  title,
  initialPaperSize,
  initialOrientation,
  onPaperSizeChange,
  onOrientationChange,
  initialResult,
  generateDocx,
  onDownloaded,
}: WordPreviewModalProps) {
  const [paperSize, setPaperSize] = useState<WordPaperSize>(initialPaperSize);
  const [orientation, setOrientation] = useState<WordOrientation>(initialOrientation);
  const [zoom, setZoom] = useState<number>(85);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeResult, setActiveResult] = useState<WordDocxResult | null>(initialResult ?? null);
  const [downloadedMsg, setDownloadedMsg] = useState<string | null>(null);
  const [audit, setAudit] = useState<LayoutAuditResult>({
    pageCount: 0,
    tableCount: 0,
    overflowTableCount: 0,
    headerOverlapCount: 0,
  });

  const containerRef = useRef<HTMLDivElement | null>(null);
  const renderRunIdRef = useRef<number>(0);

  useEffect(() => {
    if (!isOpen) return;
    setPaperSize(initialPaperSize);
    setOrientation(initialOrientation);
    setActiveResult(initialResult ?? null);
    setErrorMsg(null);
    setDownloadedMsg(null);
    setZoom(initialOrientation === "landscape" ? 75 : 85);
  }, [isOpen, initialPaperSize, initialOrientation, initialResult]);

  const auditRenderedPages = useCallback((hostEl: HTMLElement) => {
    const pages = Array.from(hostEl.querySelectorAll("section.sppg-docx-sheet")) as HTMLElement[];
    const fallbackPages =
      pages.length > 0
        ? pages
        : (Array.from(hostEl.querySelectorAll("section")) as HTMLElement[]);

    let tableCount = 0;
    let overflowTableCount = 0;
    let headerOverlapCount = 0;

    fallbackPages.forEach((sec) => {
      const secStyle = window.getComputedStyle(sec);
      const padLeft = parseFloat(secStyle.paddingLeft || "0") || 0;
      const padRight = parseFloat(secStyle.paddingRight || "0") || 0;
      const secRect = sec.getBoundingClientRect();
      const contentLeft = secRect.left + padLeft;
      const contentRight = secRect.right - padRight;

      const tables = Array.from(sec.querySelectorAll("table")) as HTMLElement[];
      tables.forEach((tbl) => {
        if (tbl.closest("header")) return;
        tableCount += 1;
        const tblRect = tbl.getBoundingClientRect();
        if (tblRect.right > contentRight + 4 || tblRect.left < contentLeft - 4) {
          overflowTableCount += 1;
        }
      });

      const headerEl = sec.querySelector("header") as HTMLElement | null;
      const firstBodyChild = sec.querySelector(
        "article > *:first-child, .sppg-docx-sheet-content > *:first-child"
      ) as HTMLElement | null;
      if (headerEl && firstBodyChild) {
        const hdrRect = headerEl.getBoundingClientRect();
        const bodyRect = firstBodyChild.getBoundingClientRect();
        if (hdrRect.bottom > bodyRect.top + 2) {
          headerOverlapCount += 1;
        }
      }
    });

    setAudit({
      pageCount: fallbackPages.length || 1,
      tableCount,
      overflowTableCount,
      headerOverlapCount,
    });
  }, []);

  const renderBlobToCanvas = useCallback(
    async (res: WordDocxResult, runId: number) => {
      const host = containerRef.current;
      if (!host) return;
      host.innerHTML = "";
      await renderAsync(res.blob, host, undefined, {
        className: "sppg-docx-sheet",
        inWrapper: true,
        ignoreWidth: false,
        ignoreHeight: false,
        ignoreFonts: false,
        breakPages: true,
        renderHeaders: true,
        renderFooters: true,
        renderFootnotes: true,
        renderEndnotes: true,
        ignoreLastRenderedPageBreak: false,
        useBase64URL: true,
      });

      if (renderRunIdRef.current !== runId) return;
      requestAnimationFrame(() => {
        if (renderRunIdRef.current !== runId || !containerRef.current) return;
        auditRenderedPages(containerRef.current);
      });
    },
    [auditRenderedPages]
  );

  // Render initialResult when modal opens, or regenerate on paperSize/orientation switch
  const regenerateAndRender = useCallback(
    async (nextPaper: WordPaperSize, nextOrient: WordOrientation, precomputed?: WordDocxResult | null) => {
      const runId = ++renderRunIdRef.current;
      setIsGenerating(true);
      setErrorMsg(null);
      try {
        const res = precomputed ?? (await generateDocx(nextPaper, nextOrient));
        if (renderRunIdRef.current !== runId) return;
        setActiveResult(res);
        await renderBlobToCanvas(res, runId);
      } catch (err: any) {
        if (renderRunIdRef.current !== runId) return;
        setErrorMsg(err?.message || "Gagal merender pratinjau dokumen Word (.docx).");
      } finally {
        if (renderRunIdRef.current === runId) {
          setIsGenerating(false);
        }
      }
    },
    [generateDocx, renderBlobToCanvas]
  );

  useEffect(() => {
    if (!isOpen) return;
    regenerateAndRender(initialPaperSize, initialOrientation, initialResult ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const handlePaperSwitch = (nextPaper: WordPaperSize) => {
    if (nextPaper === paperSize || isGenerating) return;
    setPaperSize(nextPaper);
    onPaperSizeChange?.(nextPaper);
    setDownloadedMsg(null);
    regenerateAndRender(nextPaper, orientation, null);
  };

  const handleOrientationSwitch = (nextOrient: WordOrientation) => {
    if (nextOrient === orientation || isGenerating) return;
    setOrientation(nextOrient);
    onOrientationChange?.(nextOrient);
    setZoom(nextOrient === "landscape" ? 75 : 85);
    setDownloadedMsg(null);
    regenerateAndRender(paperSize, nextOrient, null);
  };

  const handleConfirmDownload = async () => {
    if (isGenerating) return;
    setErrorMsg(null);
    let target = activeResult;
    if (!target) {
      setIsGenerating(true);
      try {
        target = await generateDocx(paperSize, orientation);
        setActiveResult(target);
      } catch (err: any) {
        setErrorMsg(err?.message || "Gagal menyusun file Word (.docx).");
        setIsGenerating(false);
        return;
      }
      setIsGenerating(false);
    }
    triggerDocxDownload(target.blob, target.filename);
    setDownloadedMsg(`Berhasil mengunduh ${target.filename}`);
    onDownloaded?.(target, paperSize, orientation);
  };

  if (!isOpen) return null;

  const isLayoutClean =
    audit.overflowTableCount === 0 && audit.headerOverlapCount === 0;

  return (
    <div
      className="fixed inset-0 z-[9999] bg-slate-950/75 backdrop-blur-xs flex flex-col p-2 sm:p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-label={`Pratinjau Dokumen Word - ${title}`}
    >
      {/* Scoped CSS for faithful multi-page .docx rendering */}
      <style>{`
        .sppg-docx-host .sppg-docx-sheet-wrapper {
          background: transparent !important;
          padding: 18px 12px !important;
          display: flex !important;
          flex-direction: column !important;
          align-items: center !important;
          gap: 20px !important;
        }
        .sppg-docx-host section.sppg-docx-sheet {
          background: #ffffff !important;
          box-shadow: 0 14px 34px -10px rgba(15, 23, 42, 0.35) !important;
          border: 1px solid #cbd5e1 !important;
          margin-bottom: 0 !important;
          box-sizing: border-box !important;
          overflow: hidden !important;
        }
        .sppg-docx-host table {
          border-collapse: collapse !important;
          max-width: 100% !important;
          table-layout: fixed !important;
        }
        .sppg-docx-host td,
        .sppg-docx-host th {
          word-break: break-word !important;
          overflow-wrap: anywhere !important;
          box-sizing: border-box !important;
        }
        .sppg-docx-host p {
          margin-block-start: 0;
          margin-block-end: 0;
        }
      `}</style>

      {/* Top Toolbar */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-lg px-4 py-3 flex flex-col xl:flex-row xl:items-center justify-between gap-3 shrink-0">
        {/* Left: Document title + layout audit summary */}
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div className="p-2 bg-slate-100 text-slate-800 rounded-lg border border-slate-200 shrink-0">
            <Eye className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-extrabold text-slate-900 truncate">
              Tinjau Dokumen Word — {title}
            </h3>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600 mt-0.5">
              <span className="font-mono tabular-nums font-semibold text-slate-800">
                {paperSize} {orientation === "landscape" ? "Lanskap" : "Potret"}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {isGenerating ? "Memeriksa halaman..." : `${audit.pageCount} Halaman`}
              </span>
              {!isGenerating && (
                <>
                  <span aria-hidden="true">·</span>
                  {isLayoutClean ? (
                    <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      Presisi dalam batas margin (tanpa tumpang tindih)
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-amber-700 font-semibold">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      {audit.overflowTableCount > 0
                        ? `${audit.overflowTableCount} tabel padat mendekati batas margin`
                        : "Periksa jarak header pada halaman"}
                      {orientation === "portrait" && audit.overflowTableCount > 0 && (
                        <button
                          type="button"
                          onClick={() => handleOrientationSwitch("landscape")}
                          className="ml-1 underline text-indigo-700 hover:text-indigo-900 font-bold cursor-pointer"
                        >
                          Ubah ke Lanskap
                        </button>
                      )}
                    </span>
                  )}
                </>
              )}
            </div>
          </div>
        </div>

        {/* Center + Right Controls */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Paper Size Toggle */}
          <div
            className="inline-flex items-center bg-slate-100 border border-slate-200 rounded-lg p-0.5"
            role="group"
            aria-label="Ukuran Kertas"
          >
            {(["A4", "F4"] as WordPaperSize[]).map((sz) => (
              <button
                key={sz}
                type="button"
                disabled={isGenerating}
                onClick={() => handlePaperSwitch(sz)}
                className={`px-2.5 py-1 rounded-md text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                  paperSize === sz
                    ? "bg-white text-slate-900 shadow-2xs border border-slate-200"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {sz}
              </button>
            ))}
          </div>

          {/* Orientation Toggle */}
          <div
            className="inline-flex items-center bg-slate-100 border border-slate-200 rounded-lg p-0.5"
            role="group"
            aria-label="Orientasi Halaman"
          >
            {(
              [
                { val: "portrait", label: "Potret" },
                { val: "landscape", label: "Lanskap" },
              ] as { val: WordOrientation; label: string }[]
            ).map((opt) => (
              <button
                key={opt.val}
                type="button"
                disabled={isGenerating}
                onClick={() => handleOrientationSwitch(opt.val)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                  orientation === opt.val
                    ? "bg-white text-slate-900 shadow-2xs border border-slate-200"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <RotateCw className="w-3 h-3" />
                {opt.label}
              </button>
            ))}
          </div>

          {/* Zoom Controls */}
          <div className="inline-flex items-center gap-1 bg-slate-100 border border-slate-200 rounded-lg p-0.5">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(50, z - 10))}
              className="p-1.5 rounded-md text-slate-600 hover:bg-white hover:text-slate-900 transition cursor-pointer"
              title="Perkecil tampilan"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="px-1.5 text-xs font-mono tabular-nums font-bold text-slate-800 min-w-[44px] text-center">
              {zoom}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(140, z + 10))}
              className="p-1.5 rounded-md text-slate-600 hover:bg-white hover:text-slate-900 transition cursor-pointer"
              title="Perbesar tampilan"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            {[75, 90, 100].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setZoom(preset)}
                className={`px-1.5 py-1 rounded text-[11px] font-mono tabular-nums font-semibold transition cursor-pointer ${
                  zoom === preset
                    ? "bg-slate-800 text-white"
                    : "text-slate-600 hover:bg-white"
                }`}
              >
                {preset}%
              </button>
            ))}
          </div>

          {/* Confirm Download Word */}
          <button
            type="button"
            disabled={isGenerating}
            onClick={handleConfirmDownload}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white text-xs font-bold shadow-xs transition cursor-pointer whitespace-nowrap"
          >
            {isGenerating ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            <span>Unduh Word (.docx)</span>
          </button>

          {/* Close Button */}
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg border border-slate-200 text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition cursor-pointer"
            title="Tutup pratinjau"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {errorMsg && (
        <div className="mt-2 px-4 py-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2 shrink-0">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
      {!errorMsg && downloadedMsg && (
        <div className="mt-2 px-4 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center justify-between gap-2 shrink-0">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {downloadedMsg}
          </span>
          <button
            type="button"
            onClick={() => setDownloadedMsg(null)}
            className="text-emerald-700 hover:text-emerald-950 font-bold cursor-pointer"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Scrollable Multi-Page Document Canvas */}
      <div className="flex-1 mt-2 rounded-xl bg-slate-800/80 border border-slate-700 overflow-auto relative">
        {isGenerating && (
          <div className="absolute inset-0 z-10 bg-slate-900/50 backdrop-blur-[1px] flex flex-col items-center justify-center gap-2 text-white">
            <Loader2 className="w-7 h-7 animate-spin" />
            <p className="text-xs font-semibold">
              Menyusun seluruh halaman dokumen Word ({paperSize} {orientation === "landscape" ? "Lanskap" : "Potret"})...
            </p>
          </div>
        )}

        <div
          className="sppg-docx-host min-h-full w-full flex justify-center"
          style={{ zoom: `${zoom}%` }}
        >
          <div ref={containerRef} className="w-full" />
        </div>
      </div>

      {/* Bottom Footer Info */}
      <div className="mt-2 bg-white rounded-lg border border-slate-200 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 shrink-0">
        <span className="inline-flex items-center gap-1.5">
          <FileText className="w-3.5 h-3.5 text-slate-500" />
          Nama berkas:{" "}
          <strong className="font-mono text-slate-900">
            {activeResult?.filename || `${title.replace(/\s+/g, "_")}_${paperSize}.docx`}
          </strong>
        </span>
        <span>
          Pratinjau menampilkan seluruh halaman asli hasil ekspor Word (.docx) lengkap dengan KOP Surat dan TTD sebelum diunduh.
        </span>
      </div>
    </div>
  );
}
