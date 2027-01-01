/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  getDocument,
  GlobalWorkerOptions,
  type PDFDocumentLoadingTask,
  type PDFDocumentProxy,
  type RenderTask,
} from "pdfjs-dist";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  FileText,
  Loader2,
  RotateCw,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { triggerPdfDownload } from "../lib/archivePdf";
import type { ArchivePaperOrientation } from "../lib/googleDocs";

let pdfWorkerConfigured = false;
function ensurePdfWorkerConfigured() {
  if (pdfWorkerConfigured) return;
  try {
    GlobalWorkerOptions.workerSrc = new URL(
      "pdfjs-dist/build/pdf.worker.min.mjs",
      import.meta.url
    ).toString();
    pdfWorkerConfigured = true;
  } catch (err) {
    console.warn("[PdfPreviewModal] PDF worker setup warning:", err);
  }
}

export interface PdfExportResult {
  blob: Blob;
  filename: string;
}

interface PdfPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  initialPaperSize: "A4" | "F4";
  initialOrientation: ArchivePaperOrientation;
  onPaperSizeChange?: (paperSize: "A4" | "F4") => void;
  onOrientationChange?: (orientation: ArchivePaperOrientation) => void;
  initialResult?: PdfExportResult | null;
  generatePdf: (
    paperSize: "A4" | "F4",
    orientation: ArchivePaperOrientation
  ) => Promise<PdfExportResult>;
  onDownloaded?: (
    result: PdfExportResult,
    paperSize: "A4" | "F4",
    orientation: ArchivePaperOrientation
  ) => void;
}

interface RenderedPdfPage {
  pageNumber: number;
  widthPx: number;
  heightPx: number;
  isLandscape: boolean;
  dataUrl: string;
}

export default function PdfPreviewModal({
  isOpen,
  onClose,
  title,
  initialPaperSize,
  initialOrientation,
  onPaperSizeChange,
  onOrientationChange,
  initialResult,
  generatePdf,
  onDownloaded,
}: PdfPreviewModalProps) {
  const [paperSize, setPaperSize] = useState<"A4" | "F4">(initialPaperSize);
  const [orientation, setOrientation] = useState<ArchivePaperOrientation>(initialOrientation);
  const [zoom, setZoom] = useState<number>(85);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [renderProgress, setRenderProgress] = useState<{ done: number; total: number } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeResult, setActiveResult] = useState<PdfExportResult | null>(initialResult ?? null);
  const [downloadedMsg, setDownloadedMsg] = useState<string | null>(null);
  const [pages, setPages] = useState<RenderedPdfPage[]>([]);
  const [totalPageCount, setTotalPageCount] = useState<number>(0);
  const [currentPageJump, setCurrentPageJump] = useState<number>(1);

  const renderRunIdRef = useRef<number>(0);
  const activeLoadingTaskRef = useRef<PDFDocumentLoadingTask | null>(null);
  const activePdfDocRef = useRef<PDFDocumentProxy | null>(null);
  const activeRenderTaskRef = useRef<RenderTask | null>(null);
  const scrollHostRef = useRef<HTMLDivElement | null>(null);
  const pageRefs = useRef<Record<number, HTMLDivElement | null>>({});

  const cleanupPdfResources = useCallback(async () => {
    try {
      activeRenderTaskRef.current?.cancel();
    } catch {
      // ignore cancellation error
    }
    activeRenderTaskRef.current = null;
    if (activePdfDocRef.current) {
      try {
        await activePdfDocRef.current.cleanup();
      } catch {
        // ignore cleanup error
      }
      activePdfDocRef.current = null;
    }
    if (activeLoadingTaskRef.current) {
      try {
        await activeLoadingTaskRef.current.destroy();
      } catch {
        // ignore destroy error
      }
      activeLoadingTaskRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setPaperSize(initialPaperSize);
    setOrientation(initialOrientation);
    setActiveResult(initialResult ?? null);
    setErrorMsg(null);
    setDownloadedMsg(null);
    setZoom(initialOrientation === "landscape" ? 75 : 85);
    setCurrentPageJump(1);
  }, [isOpen, initialPaperSize, initialOrientation, initialResult]);

  useEffect(() => {
    if (!isOpen) {
      renderRunIdRef.current += 1;
      void cleanupPdfResources();
      setPages([]);
      setTotalPageCount(0);
      setRenderProgress(null);
    }
    return () => {
      renderRunIdRef.current += 1;
      void cleanupPdfResources();
    };
  }, [isOpen, cleanupPdfResources]);

  const renderPdfBlobToPages = useCallback(
    async (res: PdfExportResult, runId: number) => {
      await cleanupPdfResources();
      if (renderRunIdRef.current !== runId) return;

      setPages([]);
      setTotalPageCount(0);
      setRenderProgress(null);

      const bytes = new Uint8Array(await res.blob.arrayBuffer());
      if (renderRunIdRef.current !== runId) return;

      ensurePdfWorkerConfigured();
      const loadingTask = getDocument({ data: bytes });
      activeLoadingTaskRef.current = loadingTask;
      const pdfDoc = await loadingTask.promise;
      if (renderRunIdRef.current !== runId) {
        await loadingTask.destroy();
        return;
      }
      activePdfDocRef.current = pdfDoc;

      const numPages = pdfDoc.numPages;
      setTotalPageCount(numPages);
      setRenderProgress({ done: 0, total: numPages });

      const dprScale = Math.min(window.devicePixelRatio || 1, 2) * 1.45;
      const accumulated: RenderedPdfPage[] = [];

      for (let pageNo = 1; pageNo <= numPages; pageNo++) {
        if (renderRunIdRef.current !== runId) return;

        const page = await pdfDoc.getPage(pageNo);
        if (renderRunIdRef.current !== runId) return;

        const baseViewport = page.getViewport({ scale: 1 });
        const renderViewport = page.getViewport({ scale: dprScale });

        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.floor(renderViewport.width));
        canvas.height = Math.max(1, Math.floor(renderViewport.height));

        const ctx = canvas.getContext("2d", { alpha: false });
        if (!ctx) {
          throw new Error("Gagal membuat kanvas pratinjau halaman PDF.");
        }
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        const task = page.render({
          canvas,
          canvasContext: ctx,
          viewport: renderViewport,
        });
        activeRenderTaskRef.current = task;
        await task.promise;
        activeRenderTaskRef.current = null;

        if (renderRunIdRef.current !== runId) return;

        const dataUrl = canvas.toDataURL("image/jpeg", 0.92);
        // Release intermediate canvas memory
        canvas.width = 0;
        canvas.height = 0;

        accumulated.push({
          pageNumber: pageNo,
          widthPx: Math.round(baseViewport.width * 1.3333),
          heightPx: Math.round(baseViewport.height * 1.3333),
          isLandscape: baseViewport.width > baseViewport.height,
          dataUrl,
        });

        // Update progressively every page for first 5 pages, then batches of 3 for smooth UX
        if (pageNo <= 5 || pageNo % 3 === 0 || pageNo === numPages) {
          setPages([...accumulated]);
          setRenderProgress({ done: pageNo, total: numPages });
        }

        page.cleanup();
      }
    },
    [cleanupPdfResources]
  );

  const regenerateAndRender = useCallback(
    async (
      nextPaper: "A4" | "F4",
      nextOrient: ArchivePaperOrientation,
      precomputed?: PdfExportResult | null
    ) => {
      const runId = ++renderRunIdRef.current;
      setIsGenerating(true);
      setErrorMsg(null);
      try {
        const res = precomputed ?? (await generatePdf(nextPaper, nextOrient));
        if (renderRunIdRef.current !== runId) return;
        setActiveResult(res);
        await renderPdfBlobToPages(res, runId);
      } catch (err: any) {
        if (renderRunIdRef.current !== runId) return;
        if (err?.name === "RenderingCancelledException") return;
        setErrorMsg(err?.message || "Gagal merender pratinjau dokumen PDF (.pdf).");
      } finally {
        if (renderRunIdRef.current === runId) {
          setIsGenerating(false);
          setRenderProgress(null);
        }
      }
    },
    [generatePdf, renderPdfBlobToPages]
  );

  useEffect(() => {
    if (!isOpen) return;
    void regenerateAndRender(initialPaperSize, initialOrientation, initialResult ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const handlePaperSwitch = (nextPaper: "A4" | "F4") => {
    if (nextPaper === paperSize || isGenerating) return;
    setPaperSize(nextPaper);
    onPaperSizeChange?.(nextPaper);
    setDownloadedMsg(null);
    void regenerateAndRender(nextPaper, orientation, null);
  };

  const handleOrientationSwitch = (nextOrient: ArchivePaperOrientation) => {
    if (nextOrient === orientation || isGenerating) return;
    setOrientation(nextOrient);
    onOrientationChange?.(nextOrient);
    setZoom(nextOrient === "landscape" ? 75 : 85);
    setDownloadedMsg(null);
    void regenerateAndRender(paperSize, nextOrient, null);
  };

  const scrollToPage = (pageNum: number) => {
    const clamped = Math.max(1, Math.min(totalPageCount || 1, pageNum));
    setCurrentPageJump(clamped);
    const el = pageRefs.current[clamped];
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const handleConfirmDownload = async () => {
    if (isGenerating) return;
    setErrorMsg(null);
    let target = activeResult;
    if (!target) {
      setIsGenerating(true);
      try {
        target = await generatePdf(paperSize, orientation);
        setActiveResult(target);
      } catch (err: any) {
        setErrorMsg(err?.message || "Gagal menyusun file PDF (.pdf).");
        setIsGenerating(false);
        return;
      }
      setIsGenerating(false);
    }
    triggerPdfDownload(target.blob, target.filename);
    setDownloadedMsg(`Berhasil mengunduh ${target.filename}`);
    onDownloaded?.(target, paperSize, orientation);
  };

  if (!isOpen) return null;

  const landscapeCount = pages.filter((p) => p.isLandscape).length;
  const portraitCount = pages.length - landscapeCount;

  return (
    <div
      className="fixed inset-0 z-[100000] bg-slate-950/75 backdrop-blur-xs flex flex-col p-2 sm:p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-label={`Pratinjau Dokumen PDF - ${title}`}
    >
      {/* Top Toolbar */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-lg px-4 py-3 flex flex-col xl:flex-row xl:items-center justify-between gap-3 shrink-0">
        {/* Left: Document title + page summary */}
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div className="p-2 bg-rose-50 text-rose-700 rounded-lg border border-rose-200 shrink-0">
            <Eye className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-extrabold text-slate-900 truncate">
              Tinjau Dokumen PDF — {title}
            </h3>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600 mt-0.5">
              <span className="font-mono tabular-nums font-semibold text-slate-800">
                {paperSize} {orientation === "landscape" ? "Lanskap" : "Potret"}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {isGenerating && totalPageCount === 0
                  ? "Menyusun berkas PDF..."
                  : renderProgress
                  ? `Merender ${renderProgress.done}/${renderProgress.total} Halaman...`
                  : `${totalPageCount || pages.length} Halaman`}
              </span>
              {!isGenerating && pages.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    Siap unduh (
                    {landscapeCount > 0 && portraitCount > 0
                      ? `${portraitCount} Potret, ${landscapeCount} Lanskap`
                      : "Sesuai hasil cetak PDF asli"}
                    )
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Center + Right Controls */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Quick Page Jump */}
          {totalPageCount > 1 && (
            <div className="inline-flex items-center gap-1 bg-slate-100 border border-slate-200 rounded-lg px-1.5 py-0.5">
              <button
                type="button"
                onClick={() => scrollToPage(currentPageJump - 1)}
                disabled={currentPageJump <= 1}
                className="p-1 rounded text-slate-600 hover:bg-white hover:text-slate-900 disabled:opacity-40 cursor-pointer"
                title="Halaman sebelumnya"
              >
                <ChevronUp className="w-3.5 h-3.5" />
              </button>
              <select
                value={currentPageJump}
                onChange={(e) => scrollToPage(Number(e.target.value))}
                className="bg-transparent text-xs font-mono tabular-nums font-bold text-slate-800 outline-none cursor-pointer px-1"
                aria-label="Pilih Halaman"
              >
                {Array.from({ length: totalPageCount }, (_, idx) => idx + 1).map((pNo) => (
                  <option key={pNo} value={pNo}>
                    Hal {pNo}/{totalPageCount}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => scrollToPage(currentPageJump + 1)}
                disabled={currentPageJump >= totalPageCount}
                className="p-1 rounded text-slate-600 hover:bg-white hover:text-slate-900 disabled:opacity-40 cursor-pointer"
                title="Halaman berikutnya"
              >
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Paper Size Toggle */}
          <div
            className="inline-flex items-center bg-slate-100 border border-slate-200 rounded-lg p-0.5"
            role="group"
            aria-label="Ukuran Kertas PDF"
          >
            {(["A4", "F4"] as const).map((sz) => (
              <button
                key={sz}
                type="button"
                disabled={isGenerating}
                onClick={() => handlePaperSwitch(sz)}
                className={`px-2.5 py-1 rounded-md text-xs font-bold transition cursor-pointer whitespace-nowrap disabled:opacity-60 ${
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
            aria-label="Orientasi Halaman PDF"
          >
            {(
              [
                { val: "portrait", label: "Potret" },
                { val: "landscape", label: "Lanskap" },
              ] as { val: ArchivePaperOrientation; label: string }[]
            ).map((opt) => (
              <button
                key={opt.val}
                type="button"
                disabled={isGenerating}
                onClick={() => handleOrientationSwitch(opt.val)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-bold transition cursor-pointer whitespace-nowrap disabled:opacity-60 ${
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

          {/* Confirm Download PDF */}
          <button
            type="button"
            disabled={isGenerating}
            onClick={handleConfirmDownload}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:bg-rose-400 text-white text-xs font-bold shadow-xs transition cursor-pointer whitespace-nowrap"
          >
            {isGenerating ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            <span>Unduh PDF (.pdf)</span>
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

      {/* Scrollable Multi-Page PDF Canvas */}
      <div
        ref={scrollHostRef}
        className="flex-1 mt-2 rounded-xl bg-slate-800/85 border border-slate-700 overflow-auto relative"
      >
        {isGenerating && pages.length === 0 && (
          <div className="absolute inset-0 z-10 bg-slate-900/55 backdrop-blur-[1px] flex flex-col items-center justify-center gap-2 text-white">
            <Loader2 className="w-7 h-7 animate-spin" />
            <p className="text-xs font-semibold">
              Menyusun dan merender pratinjau PDF ({paperSize}{" "}
              {orientation === "landscape" ? "Lanskap" : "Potret"})...
            </p>
          </div>
        )}

        <div className="min-h-full w-full py-5 px-3 sm:px-6 flex flex-col items-center gap-5">
          {pages.map((pg) => {
            const scaledWidth = Math.round((pg.widthPx * zoom) / 100);
            return (
              <div
                key={pg.pageNumber}
                ref={(el) => {
                  pageRefs.current[pg.pageNumber] = el;
                }}
                className="flex flex-col items-center gap-1.5 max-w-full"
              >
                <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-300">
                  <span>
                    Halaman {pg.pageNumber} dari {totalPageCount || pages.length}
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-slate-700/80 text-slate-200 text-[10px]">
                    {pg.isLandscape ? "Lanskap" : "Potret"}
                  </span>
                </div>
                <div
                  className="bg-white border border-slate-300 shadow-2xl overflow-hidden"
                  style={{ width: `${scaledWidth}px`, maxWidth: "100%" }}
                >
                  <img
                    src={pg.dataUrl}
                    alt={`Halaman PDF ${pg.pageNumber}`}
                    className="w-full h-auto block select-none"
                    draggable={false}
                  />
                </div>
              </div>
            );
          })}

          {isGenerating && pages.length > 0 && renderProgress && (
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900/80 border border-slate-700 text-xs font-semibold text-slate-200">
              <Loader2 className="w-4 h-4 animate-spin text-rose-400" />
              <span>
                Memuat halaman berikutnya ({renderProgress.done}/{renderProgress.total})...
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Footer Info */}
      <div className="mt-2 bg-white rounded-lg border border-slate-200 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 shrink-0">
        <span className="inline-flex items-center gap-1.5">
          <FileText className="w-3.5 h-3.5 text-rose-600" />
          Nama berkas:{" "}
          <strong className="font-mono text-slate-900">
            {activeResult?.filename || `${title.replace(/\s+/g, "_")}_${paperSize}.pdf`}
          </strong>
        </span>
        <span>
          Pratinjau menampilkan seluruh halaman asli hasil ekspor PDF (.pdf) termasuk halaman Food Cost lanskap otomatis sebelum diunduh.
        </span>
      </div>
    </div>
  );
}
