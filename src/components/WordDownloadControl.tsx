/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from "react";
import { FileText, Loader2, AlertCircle, Eye } from "lucide-react";
import WordPreviewModal, { WordDocxResult } from "./WordPreviewModal";

export type WordPaperSize = "A4" | "F4";
export type WordOrientation = "portrait" | "landscape";

interface WordDownloadControlProps {
  paperSize?: WordPaperSize;
  onPaperSizeChange?: (val: WordPaperSize) => void;
  defaultOrientation?: WordOrientation;
  onDownload: (
    paperSize: WordPaperSize,
    orientation: WordOrientation
  ) => Promise<WordDocxResult | void>;
  previewTitle?: string;
  buttonLabel?: string;
  compact?: boolean;
  className?: string;
}

export default function WordDownloadControl({
  paperSize: controlledPaperSize,
  onPaperSizeChange,
  defaultOrientation = "portrait",
  onDownload,
  previewTitle = "Lembar Kerja SPPG",
  buttonLabel = "Tinjau & Unduh Word (.docx)",
  compact = false,
  className = "",
}: WordDownloadControlProps) {
  const [localPaperSize, setLocalPaperSize] = useState<WordPaperSize>(controlledPaperSize || "A4");
  const [orientation, setOrientation] = useState<WordOrientation>(defaultOrientation);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState<boolean>(false);
  const [initialPreviewResult, setInitialPreviewResult] = useState<WordDocxResult | null>(null);

  const activePaperSize = controlledPaperSize || localPaperSize;

  const handlePaperClick = (next: WordPaperSize) => {
    setLocalPaperSize(next);
    if (onPaperSizeChange) onPaperSizeChange(next);
  };

  const handleDownloadClick = async () => {
    if (isLoading) return;
    setErrorMsg(null);
    setIsLoading(true);
    try {
      const result = await onDownload(activePaperSize, orientation);
      if (result && result.blob) {
        setInitialPreviewResult(result);
        setPreviewOpen(true);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "Gagal membuat dokumen Word (.docx).");
    } finally {
      setIsLoading(false);
    }
  };

  const generateForModal = async (
    nextPaper: WordPaperSize,
    nextOrient: WordOrientation
  ): Promise<WordDocxResult> => {
    const res = await onDownload(nextPaper, nextOrient);
    if (!res || !res.blob) {
      throw new Error("Dokumen Word tidak tersedia untuk pratinjau.");
    }
    return res;
  };

  return (
    <div className={`inline-flex flex-col items-end gap-1 ${className}`}>
      <div className="inline-flex flex-wrap items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl p-1">
        {/* Paper Size Selector: A4 / F4 */}
        <div
          className="inline-flex items-center bg-white border border-slate-200 rounded-lg p-0.5"
          role="group"
          aria-label="Pilih ukuran kertas Word"
        >
          {(["A4", "F4"] as WordPaperSize[]).map((size) => {
            const active = activePaperSize === size;
            return (
              <button
                key={size}
                type="button"
                onClick={() => handlePaperClick(size)}
                className={`px-2 py-1 rounded-md text-[11px] font-bold transition cursor-pointer ${
                  active
                    ? "bg-indigo-600 text-white shadow-2xs"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
                title={`Ukuran Kertas ${size}`}
              >
                {size}
              </button>
            );
          })}
        </div>

        {/* Orientation Selector: Potret / Lanskap */}
        <div
          className="inline-flex items-center bg-white border border-slate-200 rounded-lg p-0.5"
          role="group"
          aria-label="Pilih orientasi halaman Word"
        >
          {(
            [
              { val: "portrait", label: "Potret" },
              { val: "landscape", label: "Lanskap" },
            ] as { val: WordOrientation; label: string }[]
          ).map((opt) => {
            const active = orientation === opt.val;
            return (
              <button
                key={opt.val}
                type="button"
                onClick={() => setOrientation(opt.val)}
                className={`px-2 py-1 rounded-md text-[11px] font-bold transition cursor-pointer ${
                  active
                    ? "bg-slate-800 text-white shadow-2xs"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
                title={`Orientasi ${opt.label}`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Preview & Download Word Button */}
        <button
          type="button"
          onClick={handleDownloadClick}
          disabled={isLoading}
          className={`inline-flex items-center gap-1.5 rounded-lg font-bold text-white transition cursor-pointer whitespace-nowrap shadow-xs ${
            compact ? "px-2.5 py-1.5 text-[11px]" : "px-3 py-1.5 text-xs"
          } ${
            isLoading
              ? "bg-blue-400 cursor-not-allowed"
              : "bg-blue-600 hover:bg-blue-700"
          }`}
          title={`Tinjau lalu unduh lembar kerja Word (.docx) format ${activePaperSize} ${
            orientation === "landscape" ? "Lanskap" : "Potret"
          }`}
        >
          {isLoading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <span className="inline-flex items-center gap-1">
              <Eye className="w-3.5 h-3.5" />
              <FileText className="w-3.5 h-3.5" />
            </span>
          )}
          <span>{isLoading ? "Menyiapkan Pratinjau..." : buttonLabel}</span>
        </button>
      </div>

      {errorMsg && (
        <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2 py-1">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <WordPreviewModal
        isOpen={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title={previewTitle}
        initialPaperSize={activePaperSize}
        initialOrientation={orientation}
        onPaperSizeChange={handlePaperClick}
        onOrientationChange={setOrientation}
        initialResult={initialPreviewResult}
        generateDocx={generateForModal}
      />
    </div>
  );
}
