/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  ImageRun,
  ISectionOptions,
  Packer,
  PageBreak,
  PageNumber,
  PageOrientation,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from "docx";
import {
  DEFAULT_SIGNATURE_CONFIG,
  DEFAULT_UNIFIED_KOP_CONFIG,
  KelompokSasaranPM,
  MasterMenuPlan,
  SPPGProfile,
  UnifiedKopConfig,
  UraianSasaranPM,
} from "../types";
import { CalcIngredientResult, formatRupiah } from "../utils/calc";
import { composeMenuName, formatIndonesianDate, normalizeMenuItem } from "../utils/menuSchedule";
import { JUKNIS_RUJUKAN_LIST } from "../tkpiData";
import { PENDINGINAN_SOP_REFERENCE_ITEMS } from "../utils/sopAutoHelpers";
import { HandbookLogoCrop } from "./handbookCoverExport";
import { renderHandbookPosterToPng } from "./handbookPosterCanvas";
import { resolvePresetSigners, SignatureDocPresetKey } from "../utils/signaturePresets";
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
} from "./googleDocs";

export interface ExportWordDocxParams {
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
  paperSize?: "A4" | "F4";
  orientation?: ArchivePaperOrientation;
  includeDashboardSummary?: boolean;
  pmSettings?: any;
  documentTitle?: string;
  userEmail?: string;
}

export interface PanelWordHeaderContext {
  profile?: SPPGProfile;
  kopLines: [string, string, string, string];
  leftLogo?: string;
  rightLogo?: string;
  kopConfig?: UnifiedKopConfig;
  paperSize?: "A4" | "F4";
  orientation?: ArchivePaperOrientation;
}

export function triggerDocxDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function sanitizeFilename(raw: string, paperSize: "A4" | "F4", orientation: ArchivePaperOrientation): string {
  return (
    raw
      .replace(/[\\/:*?"<>|]+/g, "_")
      .replace(/\s+/g, "_")
      .replace(/_+/g, "_")
      .slice(0, 85) +
    `_${paperSize}_${orientation === "landscape" ? "Lanskap" : "Potret"}.docx`
  );
}

function getPaperGeometry(
  paperSize: "A4" | "F4",
  orientation: ArchivePaperOrientation,
  kopLines?: [string, string, string, string]
) {
  const baseWidthTwips = paperSize === "F4" ? 12189 : 11906; // 215mm vs 210mm
  const baseHeightTwips = paperSize === "F4" ? 18709 : 16838; // 330mm vs 297mm
  const marginSideTwips = orientation === "landscape" ? 540 : 620;
  const contentWidthTwips =
    (orientation === "landscape" ? baseHeightTwips : baseWidthTwips) - marginSideTwips * 2;

  // Estimate KOP center column height so body never overlaps KOP header on any paper/orientation
  let extraKopLines = 0;
  if (kopLines) {
    const centerW = Math.max(3000, contentWidthTwips - 2700);
    const charsPerLineNormal = Math.max(28, Math.floor(centerW / 120));
    const charsPerLineSmall = Math.max(34, Math.floor(centerW / 95));
    [0, 1, 2].forEach((idx) => {
      const len = (kopLines[idx] || "").trim().length;
      if (len > charsPerLineNormal) {
        extraKopLines += Math.ceil(len / charsPerLineNormal) - 1;
      }
    });
    const addrLen = (kopLines[3] || "").trim().length;
    if (addrLen > charsPerLineSmall) {
      extraKopLines += Math.ceil(addrLen / charsPerLineSmall) - 1;
    }
  }

  const marginTopTwips = Math.max(2020, 1920 + extraKopLines * 220);
  const marginBottomTwips = 960;
  return {
    baseWidthTwips,
    baseHeightTwips,
    marginSideTwips,
    marginTopTwips,
    marginBottomTwips,
    contentWidthTwips,
  };
}

const BORDER_LIGHT = {
  style: BorderStyle.SINGLE,
  size: 4,
  color: "94A3B8",
};

const BORDER_DARK = {
  style: BorderStyle.SINGLE,
  size: 6,
  color: "0F172A",
};

const BORDER_NONE = {
  style: BorderStyle.NONE,
  size: 0,
  color: "FFFFFF",
};

const NO_CELL_BORDERS = {
  top: BORDER_NONE,
  bottom: BORDER_NONE,
  left: BORDER_NONE,
  right: BORDER_NONE,
};

const DATA_CELL_BORDERS = {
  top: BORDER_LIGHT,
  bottom: BORDER_LIGHT,
  left: BORDER_LIGHT,
  right: BORDER_LIGHT,
};

const GRID_CELL_BORDERS = {
  top: BORDER_DARK,
  bottom: BORDER_DARK,
  left: BORDER_DARK,
  right: BORDER_DARK,
};

async function loadImagePngWithSize(
  src?: string,
  maxDim = 240
): Promise<{ bytes: Uint8Array; width: number; height: number } | null> {
  if (!src || !src.trim() || typeof document === "undefined") return null;
  try {
    let resolvedSrc = src.trim();
    if (resolvedSrc.startsWith("/")) {
      const res = await fetch(resolvedSrc);
      if (!res.ok) return null;
      const blob = await res.blob();
      resolvedSrc = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () =>
          resolve(typeof reader.result === "string" ? reader.result : "");
        reader.onerror = () => reject(new Error("read failed"));
        reader.readAsDataURL(blob);
      });
    }
    if (!resolvedSrc) return null;

    return await new Promise<{ bytes: Uint8Array; width: number; height: number } | null>(
      (resolve) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => {
          try {
            const ratio = Math.min(
              maxDim / Math.max(img.width, 1),
              maxDim / Math.max(img.height, 1),
              1
            );
            const w = Math.max(1, Math.round(img.width * ratio));
            const h = Math.max(1, Math.round(img.height * ratio));
            const canvas = document.createElement("canvas");
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext("2d");
            if (!ctx) {
              resolve(null);
              return;
            }
            ctx.drawImage(img, 0, 0, w, h);
            canvas.toBlob(async (pngBlob) => {
              if (!pngBlob) {
                resolve(null);
                return;
              }
              const buf = await pngBlob.arrayBuffer();
              resolve({ bytes: new Uint8Array(buf), width: w, height: h });
            }, "image/png");
          } catch {
            resolve(null);
          }
        };
        img.onerror = () => resolve(null);
        img.src = resolvedSrc;
      }
    );
  } catch {
    return null;
  }
}

async function loadImageAsPngBytes(src?: string): Promise<Uint8Array | null> {
  const loaded = await loadImagePngWithSize(src, 220);
  return loaded ? loaded.bytes : null;
}

type LoadedPngAsset = { bytes: Uint8Array; width: number; height: number } | null;

function computeScaledImageDims(
  asset: LoadedPngAsset,
  targetHeightPx = 46,
  maxWidthPx = 140
): { width: number; height: number } {
  if (!asset || asset.width <= 0 || asset.height <= 0) {
    return { width: targetHeightPx, height: targetHeightPx };
  }
  const aspect = asset.width / asset.height;
  let h = Math.max(24, targetHeightPx);
  let w = Math.round(h * aspect);
  if (w > maxWidthPx) {
    w = maxWidthPx;
    h = Math.max(20, Math.round(w / aspect));
  }
  return { width: Math.max(18, w), height: Math.max(18, h) };
}

function makeTextRun(
  text: string,
  opts?: {
    bold?: boolean;
    italics?: boolean;
    sizePt?: number;
    color?: string;
    underline?: boolean;
  }
): TextRun {
  const sizePt = opts?.sizePt ?? 12;
  return new TextRun({
    text: text ?? "",
    font: "Arial",
    size: Math.round(sizePt * 2),
    bold: opts?.bold,
    italics: opts?.italics,
    color: opts?.color ?? "0F172A",
    underline: opts?.underline ? {} : undefined,
  });
}

function makePara(
  text: string,
  opts?: {
    bold?: boolean;
    italics?: boolean;
    sizePt?: number;
    color?: string;
    align?: (typeof AlignmentType)[keyof typeof AlignmentType];
    spaceBefore?: number;
    spaceAfter?: number;
    underline?: boolean;
  }
): Paragraph {
  const sizePt = opts?.sizePt ?? 12;
  return new Paragraph({
    alignment: opts?.align ?? AlignmentType.LEFT,
    spacing: {
      before: opts?.spaceBefore ?? 0,
      after: opts?.spaceAfter ?? 60,
      line: Math.round(Math.max(240, sizePt * 23)),
    },
    children: [makeTextRun(text, { ...opts, sizePt })],
  });
}

function makeSectionBanner(title: string, subtitle: string, totalWidthTwips: number, fill = "112461", titleColor = "FFFFFF", subtitleColor = "E2E8F0"): Table {
  return new Table({
    width: { size: totalWidthTwips, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    columnWidths: [totalWidthTwips],
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: totalWidthTwips, type: WidthType.DXA },
            shading: { fill, type: ShadingType.CLEAR, color: "auto" },
            borders: fill === "00B050" || fill === "E6FF00" ? GRID_CELL_BORDERS : NO_CELL_BORDERS,
            margins: { top: 90, bottom: 90, left: 140, right: 140 },
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: subtitle ? 30 : 0, line: 260 },
                children: [makeTextRun(title, { bold: true, sizePt: 12, color: titleColor })],
              }),
              ...(subtitle
                ? [
                    new Paragraph({
                      alignment: AlignmentType.CENTER,
                      spacing: { before: 0, after: 0, line: 220 },
                      children: [makeTextRun(subtitle, { sizePt: 9.5, color: subtitleColor })],
                    }),
                  ]
                : []),
            ],
          }),
        ],
      }),
    ],
  });
}

/**
 * Computes exact DXA column widths summing cleanly to `totalWidthTwips`.
 */
function distributeColumnWidths(pcts: number[], totalWidthTwips: number): number[] {
  const count = Math.max(1, pcts.length);
  const minW = Math.min(240, Math.floor(totalWidthTwips / count));
  const totalPct = pcts.reduce((s, p) => s + p, 0) || 100;
  const widths = pcts.map((p) => Math.max(minW, Math.round((p / totalPct) * totalWidthTwips)));
  let diff = totalWidthTwips - widths.reduce((a, b) => a + b, 0);

  // Adjust cleanly across largest eligible columns so sum(widths) === totalWidthTwips strictly
  while (diff !== 0) {
    const step = diff > 0 ? 1 : -1;
    let targetIdx = -1;
    let bestW = -1;
    for (let i = 0; i < widths.length; i++) {
      if (step < 0 && widths[i] <= minW) continue;
      if (widths[i] > bestW) {
        bestW = widths[i];
        targetIdx = i;
      }
    }
    if (targetIdx === -1) {
      targetIdx = 0;
      widths[0] += diff;
      break;
    }
    const delta =
      step > 0
        ? diff
        : Math.max(diff, -(widths[targetIdx] - minW));
    widths[targetIdx] += delta;
    diff -= delta;
  }
  return widths;
}

const ADAPTIVE_FONT_STEPS = [12, 11.5, 11, 10.5, 10, 9.5, 9, 8.5, 8, 7.5, 7, 6.5, 6, 5.5];

export interface AdaptiveCellMeasure {
  text: string;
  colStart: number;
  colSpan: number;
  bold?: boolean;
}

/**
 * Automatically selects the largest uniform font size (from 12pt down to 5.5pt)
 * where every token in every cell fits inside its column width cleanly without
 * mid-word/mid-number breaking, table overflow, or cramped overlapping rows.
 */
export function computeAdaptiveTableFontPt(params: {
  colWidthsTwips: number[];
  cells: AdaptiveCellMeasure[];
  preferredPt?: number;
}): number {
  const { colWidthsTwips, cells, preferredPt = 12 } = params;
  const isUltraDense = colWidthsTwips.length >= 12;
  const candidates = ADAPTIVE_FONT_STEPS.filter((s) => s <= preferredPt + 0.01);
  if (candidates.length === 0) return 5.5;

  for (const pt of candidates) {
    const padH = isUltraDense
      ? Math.max(14, Math.round(pt * 3.0))
      : Math.max(22, Math.round(pt * 4.5));
    let fitsAll = true;

    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      const raw = (cell.text ?? "").trim();
      if (!raw || raw === "-") continue;

      let spanW = 0;
      for (let k = 0; k < Math.max(1, cell.colSpan); k++) {
        spanW += colWidthsTwips[cell.colStart + k] ?? 0;
      }
      const usableW = Math.max(70, spanW - padH * 2);

      // Tokenize on whitespace and newlines
      const tokens = raw
        .split(/[\s\n]+/)
        .filter(Boolean)
        .map((t) => (t.length > 24 ? t.slice(0, 24) : t));

      const isMostlyUpper = raw === raw.toUpperCase() && /[A-Z]/.test(raw);
      const charWidthTwips =
        pt * (cell.bold ? (isMostlyUpper ? 13.0 : 12.2) : 10.9);

      for (const token of tokens) {
        const tokenW = token.length * charWidthTwips;
        if (tokenW > usableW * 1.02) {
          if (token.includes("/") && !/^\d/.test(token)) {
            const subs = token.split("/").filter(Boolean);
            const subTooWide = subs.some(
              (sub) => (sub.length + 1) * charWidthTwips > usableW * 1.02
            );
            if (subTooWide) {
              fitsAll = false;
              break;
            }
          } else {
            fitsAll = false;
            break;
          }
        }
      }
      if (!fitsAll) break;

      // Prevent excessive line wrapping (> 5 lines) on dense columns
      const totalCharsW = raw.length * charWidthTwips;
      const estimatedLines = Math.ceil(totalCharsW / Math.max(1, usableW));
      if (estimatedLines > 5 && colWidthsTwips.length >= 8 && pt > 7.0) {
        fitsAll = false;
        break;
      }
    }

    if (fitsAll) {
      return pt;
    }
  }

  return isUltraDense ? 5.5 : 6.5;
}

interface ColDef {
  label: string;
  pct: number;
  align?: (typeof AlignmentType)[keyof typeof AlignmentType];
}

interface CellSpec {
  text: string;
  bold?: boolean;
  color?: string;
  fill?: string;
  align?: (typeof AlignmentType)[keyof typeof AlignmentType];
  sizePt?: number;
}

function buildPrecisionTable(params: {
  columns: ColDef[];
  rows: CellSpec[][];
  totalWidthTwips: number;
  fontSizePt?: number;
  headerFill?: string;
  headerColor?: string;
  footerRow?: Array<{
    text: string;
    colSpan?: number;
    align?: (typeof AlignmentType)[keyof typeof AlignmentType];
    fill?: string;
    color?: string;
    bold?: boolean;
  }>;
}): Table {
  const {
    columns,
    rows,
    totalWidthTwips,
    fontSizePt = 12,
    footerRow,
    headerFill = "E2E8F0",
    headerColor = "0F172A",
  } = params;
  const colWidths = distributeColumnWidths(
    columns.map((c) => c.pct),
    totalWidthTwips
  );

  // Measure every cell uniformly so font starts at preferred (12pt) and scales down evenly if tight
  const measureCells: AdaptiveCellMeasure[] = [];
  columns.forEach((col, idx) => {
    measureCells.push({ text: col.label, colStart: idx, colSpan: 1, bold: true });
  });
  rows.forEach((rowCells) => {
    rowCells.forEach((cell, cIdx) => {
      measureCells.push({ text: cell.text || "-", colStart: cIdx, colSpan: 1, bold: cell.bold });
    });
  });
  if (footerRow) {
    let cur = 0;
    footerRow.forEach((fc) => {
      const span = fc.colSpan ?? 1;
      measureCells.push({ text: fc.text || "", colStart: cur, colSpan: span, bold: fc.bold ?? true });
      cur += span;
    });
  }

  const uniformPt = computeAdaptiveTableFontPt({
    colWidthsTwips: colWidths,
    cells: measureCells,
    preferredPt: fontSizePt,
  });

  const isUltraDense = colWidths.length >= 12;
  const padH = isUltraDense
    ? Math.max(14, Math.round(uniformPt * 3.2))
    : Math.max(24, Math.round(uniformPt * 4.8));
  const padV = Math.max(32, Math.round(uniformPt * 5.2));
  const lineSpacing = Math.round(Math.max(200, uniformPt * 24));

  const headerRow = new TableRow({
    tableHeader: true,
    cantSplit: true,
    children: columns.map(
      (col, idx) =>
        new TableCell({
          width: { size: colWidths[idx], type: WidthType.DXA },
          shading: { fill: headerFill, type: ShadingType.CLEAR, color: "auto" },
          borders: DATA_CELL_BORDERS,
          verticalAlign: VerticalAlign.CENTER,
          margins: { top: padV + 10, bottom: padV + 10, left: padH, right: padH },
          children: [
            new Paragraph({
              alignment: col.align ?? AlignmentType.LEFT,
              spacing: { before: 0, after: 0, line: lineSpacing },
              children: [makeTextRun(col.label, { bold: true, sizePt: uniformPt, color: headerColor })],
            }),
          ],
        })
    ),
  });

  const bodyRows = rows.map((rowCells, rIdx) => {
    const zebraFill = rIdx % 2 === 1 ? "F8FAFC" : undefined;
    return new TableRow({
      cantSplit: true,
      children: rowCells.map((cell, cIdx) => {
        const colAlign = cell.align ?? columns[cIdx]?.align ?? AlignmentType.LEFT;
        const fill = cell.fill ?? zebraFill;
        return new TableCell({
          width: { size: colWidths[cIdx] ?? colWidths[0], type: WidthType.DXA },
          shading: fill ? { fill, type: ShadingType.CLEAR, color: "auto" } : undefined,
          borders: DATA_CELL_BORDERS,
          verticalAlign: VerticalAlign.CENTER,
          margins: { top: padV, bottom: padV, left: padH, right: padH },
          children: [
            new Paragraph({
              alignment: colAlign,
              spacing: { before: 0, after: 0, line: lineSpacing },
              children: [
                makeTextRun(cell.text || "-", {
                  bold: cell.bold,
                  sizePt: uniformPt,
                  color: cell.color ?? "1E293B",
                }),
              ],
            }),
          ],
        });
      }),
    });
  });

  const allRows = [headerRow, ...bodyRows];

  if (footerRow && footerRow.length > 0) {
    let cursor = 0;
    allRows.push(
      new TableRow({
        cantSplit: true,
        children: footerRow.map((fc) => {
          const span = fc.colSpan ?? 1;
          let w = 0;
          for (let i = 0; i < span; i++) {
            w += colWidths[cursor + i] ?? 0;
          }
          cursor += span;
          return new TableCell({
            columnSpan: span > 1 ? span : undefined,
            width: { size: Math.max(260, w), type: WidthType.DXA },
            shading: { fill: fc.fill ?? "ECFDF5", type: ShadingType.CLEAR, color: "auto" },
            borders: DATA_CELL_BORDERS,
            verticalAlign: VerticalAlign.CENTER,
            margins: { top: padV + 10, bottom: padV + 10, left: padH, right: padH },
            children: [
              new Paragraph({
                alignment: fc.align ?? AlignmentType.RIGHT,
                spacing: { before: 0, after: 0, line: lineSpacing },
                children: [
                  makeTextRun(fc.text, {
                    bold: fc.bold ?? true,
                    sizePt: uniformPt,
                    color: fc.color ?? "065F46",
                  }),
                ],
              }),
            ],
          });
        }),
      })
    );
  }

  return new Table({
    width: { size: totalWidthTwips, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    columnWidths: colWidths,
    rows: allRows,
  });
}

export interface AdvancedCellSpec {
  text: string;
  colSpan?: number;
  rowSpan?: number;
  fill?: string;
  color?: string;
  bold?: boolean;
  italics?: boolean;
  align?: (typeof AlignmentType)[keyof typeof AlignmentType];
  vAlign?: typeof VerticalAlign.TOP | typeof VerticalAlign.CENTER | typeof VerticalAlign.BOTTOM;
}

export interface AdvancedRowSpec {
  isHeader?: boolean;
  cells: AdvancedCellSpec[];
}

/**
 * Builds complex grouped tables (supporting multi-row rowSpan/colSpan headers & body merges)
 * with exact DXA widths and uniform auto-scaling font sizing starting from 12pt.
 */
function buildAdvancedTable(params: {
  columnPcts: number[];
  rows: AdvancedRowSpec[];
  totalWidthTwips: number;
  preferredFontPt?: number;
  useDarkBorders?: boolean;
}): Table {
  const { columnPcts, rows, totalWidthTwips, preferredFontPt = 12, useDarkBorders = true } = params;
  const colWidths = distributeColumnWidths(columnPcts, totalWidthTwips);
  const leafCount = colWidths.length;

  // Track rowSpan occupancy across rows so every cell gets its true column index & DXA span width
  const occupied: boolean[][] = Array.from({ length: rows.length }, () =>
    Array(leafCount).fill(false)
  );
  const cellPlacements: Array<Array<{ spec: AdvancedCellSpec; colStart: number; colSpan: number; rowSpan: number; widthTwips: number }>> = [];
  const measureCells: AdaptiveCellMeasure[] = [];

  for (let r = 0; r < rows.length; r++) {
    const placedInRow: Array<{
      spec: AdvancedCellSpec;
      colStart: number;
      colSpan: number;
      rowSpan: number;
      widthTwips: number;
    }> = [];
    let colCursor = 0;

    for (const cell of rows[r].cells) {
      while (colCursor < leafCount && occupied[r][colCursor]) {
        colCursor++;
      }
      const colSpan = Math.max(1, Math.min(cell.colSpan ?? 1, leafCount - colCursor));
      const rowSpan = Math.max(1, cell.rowSpan ?? 1);

      let w = 0;
      for (let dc = 0; dc < colSpan; dc++) {
        w += colWidths[colCursor + dc] ?? 0;
      }

      for (let dr = 0; dr < rowSpan; dr++) {
        if (r + dr < rows.length) {
          for (let dc = 0; dc < colSpan; dc++) {
            if (colCursor + dc < leafCount) {
              occupied[r + dr][colCursor + dc] = true;
            }
          }
        }
      }

      placedInRow.push({
        spec: cell,
        colStart: colCursor,
        colSpan,
        rowSpan,
        widthTwips: Math.max(260, w),
      });

      measureCells.push({
        text: cell.text,
        colStart: colCursor,
        colSpan,
        bold: cell.bold ?? rows[r].isHeader,
      });

      colCursor += colSpan;
    }

    cellPlacements.push(placedInRow);
  }

  const uniformPt = computeAdaptiveTableFontPt({
    colWidthsTwips: colWidths,
    cells: measureCells,
    preferredPt: preferredFontPt,
  });

  const isUltraDense = colWidths.length >= 12;
  const padH = isUltraDense
    ? Math.max(14, Math.round(uniformPt * 3.0))
    : Math.max(22, Math.round(uniformPt * 4.5));
  const padV = Math.max(30, Math.round(uniformPt * 5.0));
  const lineSpacing = Math.round(Math.max(195, uniformPt * 24));
  const borders = useDarkBorders ? GRID_CELL_BORDERS : DATA_CELL_BORDERS;

  const docRows = cellPlacements.map((rowPlaced, rIdx) => {
    const isHdr = Boolean(rows[rIdx].isHeader);
    return new TableRow({
      tableHeader: isHdr,
      cantSplit: true,
      children: rowPlaced.map(({ spec, colSpan, rowSpan, widthTwips }) => {
        const lines = String(spec.text ?? "").split("\n");
        return new TableCell({
          columnSpan: colSpan > 1 ? colSpan : undefined,
          rowSpan: rowSpan > 1 ? rowSpan : undefined,
          width: { size: widthTwips, type: WidthType.DXA },
          shading: spec.fill ? { fill: spec.fill, type: ShadingType.CLEAR, color: "auto" } : undefined,
          borders,
          verticalAlign: spec.vAlign ?? VerticalAlign.CENTER,
          margins: { top: padV, bottom: padV, left: padH, right: padH },
          children: lines.map(
            (ln) =>
              new Paragraph({
                alignment: spec.align ?? AlignmentType.CENTER,
                spacing: { before: 0, after: 0, line: lineSpacing },
                children: [
                  makeTextRun(ln, {
                    bold: spec.bold ?? isHdr,
                    italics: spec.italics,
                    sizePt: uniformPt,
                    color: spec.color ?? "0F172A",
                  }),
                ],
              })
          ),
        });
      }),
    });
  });

  return new Table({
    width: { size: totalWidthTwips, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    columnWidths: colWidths,
    rows: docRows,
  });
}

function buildKopHeader(params: {
  kopLines: [string, string, string, string];
  profile: SPPGProfile;
  leftBytes: Uint8Array | null;
  rightBytes: Uint8Array | null;
  kopConfig: UnifiedKopConfig;
  totalWidthTwips: number;
}): Header {
  const { kopLines, profile, leftBytes, rightBytes, kopConfig, totalWidthTwips } = params;
  const showLeft = (kopConfig.linkLeftLogo ?? true) && Boolean(leftBytes);
  const showRight = (kopConfig.linkRightLogo ?? true) && Boolean(rightBytes);
  const leftW = Math.min(60, Math.max(38, kopConfig.leftLogoWidth || 50));
  const rightW = Math.min(60, Math.max(38, kopConfig.rightLogoWidth || 50));
  const logoColW = 1350;
  const centerColW = totalWidthTwips - logoColW * 2;

  const kopBottomRule = { style: BorderStyle.DOUBLE, size: 12, color: "0F172A" };
  const kopCellBorders = {
    top: BORDER_NONE,
    left: BORDER_NONE,
    right: BORDER_NONE,
    bottom: kopBottomRule,
  };

  const kopTable = new Table({
    width: { size: totalWidthTwips, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    columnWidths: [logoColW, centerColW, logoColW],
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: logoColW, type: WidthType.DXA },
            borders: kopCellBorders,
            verticalAlign: VerticalAlign.CENTER,
            margins: { top: 20, bottom: 70, left: 20, right: 20 },
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 0 },
                children:
                  showLeft && leftBytes
                    ? [
                        new ImageRun({
                          type: "png",
                          data: leftBytes,
                          transformation: { width: leftW, height: leftW },
                        }),
                      ]
                    : [],
              }),
            ],
          }),
          new TableCell({
            width: { size: centerColW, type: WidthType.DXA },
            borders: kopCellBorders,
            verticalAlign: VerticalAlign.CENTER,
            margins: { top: 20, bottom: 70, left: 60, right: 60 },
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 15 },
                children: [
                  makeTextRun((kopLines[0] || "BADAN GIZI NASIONAL").toUpperCase(), {
                    bold: true,
                    sizePt: 11,
                    color: "0F172A",
                  }),
                ],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 15 },
                children: [
                  makeTextRun((kopLines[1] || "SATUAN PELAYANAN PEMENUHAN GIZI").toUpperCase(), {
                    bold: true,
                    sizePt: 10,
                    color: "0F172A",
                  }),
                ],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 20 },
                children: [
                  makeTextRun((kopLines[2] || profile.namaLembaga || "SPPG").toUpperCase(), {
                    bold: true,
                    sizePt: 10.5,
                    color: "112461",
                  }),
                ],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 0 },
                children: [
                  makeTextRun(kopLines[3] || profile.alamat || "", {
                    italics: true,
                    sizePt: 8.5,
                    color: "475569",
                  }),
                ],
              }),
            ],
          }),
          new TableCell({
            width: { size: logoColW, type: WidthType.DXA },
            borders: kopCellBorders,
            verticalAlign: VerticalAlign.CENTER,
            margins: { top: 20, bottom: 70, left: 20, right: 20 },
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 0 },
                children:
                  showRight && rightBytes
                    ? [
                        new ImageRun({
                          type: "png",
                          data: rightBytes,
                          transformation: { width: rightW, height: rightW },
                        }),
                      ]
                    : [],
              }),
            ],
          }),
        ],
      }),
    ],
  });

  return new Header({
    children: [kopTable, makePara("", { sizePt: 8, spaceAfter: 40 })],
  });
}

function buildDocFooter(params: {
  profile: SPPGProfile;
  paperSize: "A4" | "F4";
  orientation: ArchivePaperOrientation;
  totalWidthTwips: number;
  labelPrefix?: string;
}): Footer {
  const { profile, paperSize, orientation, totalWidthTwips, labelPrefix = "Dokumen Resmi SISPERMBG" } = params;
  const leftW = Math.round(totalWidthTwips * 0.65);
  const rightW = totalWidthTwips - leftW;
  const topRule = { style: BorderStyle.SINGLE, size: 4, color: "CBD5E1" };
  const borders = { top: topRule, bottom: BORDER_NONE, left: BORDER_NONE, right: BORDER_NONE };

  return new Footer({
    children: [
      new Table({
        width: { size: totalWidthTwips, type: WidthType.DXA },
        layout: TableLayoutType.FIXED,
        columnWidths: [leftW, rightW],
        rows: [
          new TableRow({
            children: [
              new TableCell({
                width: { size: leftW, type: WidthType.DXA },
                borders,
                margins: { top: 60, bottom: 0, left: 0, right: 40 },
                children: [
                  new Paragraph({
                    alignment: AlignmentType.LEFT,
                    children: [
                      makeTextRun(
                        `${profile.namaLembaga || "SPPG"}${
                          profile.idSPPG ? ` (ID: ${profile.idSPPG})` : ""
                        } • ${labelPrefix} (${paperSize} ${
                          orientation === "landscape" ? "Lanskap" : "Potret"
                        })`,
                        { sizePt: 8, color: "64748B" }
                      ),
                    ],
                  }),
                ],
              }),
              new TableCell({
                width: { size: rightW, type: WidthType.DXA },
                borders,
                margins: { top: 60, bottom: 0, left: 40, right: 0 },
                children: [
                  new Paragraph({
                    alignment: AlignmentType.RIGHT,
                    children: [
                      makeTextRun("Halaman ", { sizePt: 8, color: "64748B" }),
                      new TextRun({
                        children: [PageNumber.CURRENT],
                        font: "Arial",
                        size: 16,
                        bold: true,
                        color: "0F172A",
                      }),
                      makeTextRun(" dari ", { sizePt: 8, color: "64748B" }),
                      new TextRun({
                        children: [PageNumber.TOTAL_PAGES],
                        font: "Arial",
                        size: 16,
                        bold: true,
                        color: "0F172A",
                      }),
                    ],
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });
}

function computeSingleLineFontPt(
  text: string,
  usableWidthTwips: number,
  preferredPt = 10.5,
  minPt = 6.0
): number {
  const clean = (text ?? "").trim();
  if (!clean) return preferredPt;
  const isAllUpper = clean === clean.toUpperCase() && /[A-Z]/.test(clean);
  const steps = [11, 10.5, 10, 9.5, 9, 8.5, 8, 7.5, 7, 6.5, 6].filter(
    (s) => s <= preferredPt + 0.01 && s >= minPt - 0.01
  );
  if (steps.length === 0) return minPt;
  for (const pt of steps) {
    const charW = pt * (isAllUpper ? 13.4 : 11.6);
    if (clean.length * charW <= usableWidthTwips) {
      return pt;
    }
  }
  return steps[steps.length - 1];
}

async function preloadSignatureImages(
  profile?: SPPGProfile
): Promise<Record<string, LoadedPngAsset>> {
  const sigCache: Record<string, LoadedPngAsset> = {};
  const ttdCfg = profile?.ttdConfig;
  if (!ttdCfg) return sigCache;
  const candidateUrls = new Set<string>();
  if (ttdCfg.ttdImageKepala) candidateUrls.add(ttdCfg.ttdImageKepala);
  if (ttdCfg.ttdImageAhliGizi) candidateUrls.add(ttdCfg.ttdImageAhliGizi);
  if (ttdCfg.ttdImageAkuntan) candidateUrls.add(ttdCfg.ttdImageAkuntan);
  if (ttdCfg.ttdImageYayasan) candidateUrls.add(ttdCfg.ttdImageYayasan);
  if (ttdCfg.ttdImageChef) candidateUrls.add(ttdCfg.ttdImageChef);
  if (ttdCfg.ttdImageAsistenLapangan) candidateUrls.add(ttdCfg.ttdImageAsistenLapangan);
  const urlList = Array.from(candidateUrls);
  const loaded = await Promise.all(urlList.map((u) => loadImagePngWithSize(u)));
  urlList.forEach((u, idx) => {
    if (loaded[idx]) sigCache[u] = loaded[idx];
  });
  return sigCache;
}

function buildSignatureTable(
  profile: SPPGProfile,
  docDateLabel: string,
  totalWidthTwips: number,
  sigImages?: Record<string, LoadedPngAsset>,
  presetKey?: SignatureDocPresetKey
): Table | null {
  if (presetKey) {
    const resolved = resolvePresetSigners(profile, presetKey, docDateLabel);
    if (resolved.align === "none" || resolved.cols.length === 0) return null;
    if (resolved.align === "right_card") {
      const col = resolved.cols[0];
      const ttdAsset = sigImages && col.ttdImage ? sigImages[col.ttdImage] ?? null : null;
      const linesBefore: Array<{ text: string; bold?: boolean }> = [];
      if (col.dateTopLine) linesBefore.push({ text: col.dateTopLine });
      if (presetKey === "sop_suhu") {
        linesBefore.push({ text: col.role, bold: true });
        if (col.prefix) linesBefore.push({ text: col.prefix, bold: true });
      } else {
        if (col.prefix) linesBefore.push({ text: col.prefix });
        if (col.middleLine) linesBefore.push({ text: col.middleLine });
        linesBefore.push({ text: col.role, bold: true });
      }
      return buildRightAlignedSignCard({
        totalWidthTwips,
        boxed: false,
        linesBeforeImg: linesBefore,
        ttdAsset,
        ttdDims: col.dimensions,
        nameLine: col.name,
        textAlign:
          presetKey === "sop_organoleptik" || presetKey === "sop_suhu"
            ? AlignmentType.LEFT
            : AlignmentType.CENTER,
        underlineName: presetKey !== "sop_suhu",
      });
    }

    const pCols = resolved.cols;
    const pWeights = pCols.map((c) =>
      Math.min(48, Math.max(18, Math.max(c.name.length, c.role.length, c.dateTopLine.length, 16)))
    );
    const pWidths =
      pCols.length === 1
        ? [totalWidthTwips]
        : distributeColumnWidths(pWeights, totalWidthTwips);
    const pTtdPt = computeAdaptiveTableFontPt({
      colWidthsTwips: pWidths,
      cells: pCols.flatMap((c, idx) => [
        { text: c.dateTopLine || c.prefix, colStart: idx, colSpan: 1, bold: false },
        { text: c.role, colStart: idx, colSpan: 1, bold: true },
      ]),
      preferredPt: 10.5,
    });

    return new Table({
      width: { size: totalWidthTwips, type: WidthType.DXA },
      layout: TableLayoutType.FIXED,
      columnWidths: pWidths,
      rows: [
        new TableRow({
          cantSplit: true,
          children: pCols.map((c, idx) => {
            const usableColW = Math.max(800, pWidths[idx] - 90);
            const namePt = computeSingleLineFontPt(c.name, usableColW, pTtdPt, 6.0);
            const loadedImg = sigImages && c.ttdImage ? sigImages[c.ttdImage] : null;
            const imgChildren: Paragraph[] = loadedImg
              ? [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    spacing: { before: 40, after: 40 },
                    children: [
                      new ImageRun({
                        type: "png",
                        data: loadedImg.bytes,
                        transformation: computeScaledImageDims(
                          loadedImg,
                          Math.round((c.dimensions?.height || 52) * (c.dimensions?.scale || 1) * 0.85),
                          Math.min(130, Math.round((c.dimensions?.maxWidth || 160) * 0.85))
                        ),
                      }),
                    ],
                  }),
                ]
              : [];

            return new TableCell({
              width: { size: pWidths[idx], type: WidthType.DXA },
              borders: NO_CELL_BORDERS,
              verticalAlign: VerticalAlign.TOP,
              margins: { top: 180, bottom: 40, left: 40, right: 40 },
              children: [
                makePara(c.dateTopLine || " ", {
                  align: AlignmentType.CENTER,
                  sizePt: pTtdPt,
                  spaceAfter: 10,
                }),
                makePara(c.prefix, {
                  align: AlignmentType.CENTER,
                  sizePt: pTtdPt,
                  spaceAfter: 10,
                }),
                makePara(c.role, {
                  align: AlignmentType.CENTER,
                  bold: true,
                  sizePt: pTtdPt,
                  spaceAfter: loadedImg ? 20 : 460,
                }),
                ...imgChildren,
                makePara(c.name, {
                  align: AlignmentType.CENTER,
                  bold: true,
                  underline: true,
                  sizePt: namePt,
                  spaceAfter: 0,
                }),
              ],
            });
          }),
        }),
      ],
    });
  }

  const ttd = profile?.ttdConfig || DEFAULT_SIGNATURE_CONFIG;
  const cols: Array<{
    key: string;
    headerTop: string;
    role: string;
    name: string;
    imgSrc?: string;
    dims?: { height?: number; maxWidth?: number; scale?: number };
  }> = [];
  if (ttd.showKepala) {
    cols.push({
      key: "kepala",
      headerTop: "Mengetahui,",
      role: ttd.jabatanKepala || "Kepala SPPG",
      name: profile?.namaKepala || "(....................................)",
      imgSrc: ttd.ttdImageKepala,
      dims: ttd.ttdSizes?.kepala,
    });
  }
  if (ttd.showAhliGizi) {
    cols.push({
      key: "ahliGizi",
      headerTop: `${ttd.kotaTTD ? `${ttd.kotaTTD}, ` : ""}${docDateLabel}`,
      role: ttd.jabatanAhliGizi || "Pengawas Gizi",
      name: profile?.namaAhliGizi || "(....................................)",
      imgSrc: ttd.ttdImageAhliGizi,
      dims: ttd.ttdSizes?.ahliGizi,
    });
  }
  if (ttd.showAkuntan) {
    cols.push({
      key: "akuntan",
      headerTop: "Diperiksa Oleh,",
      role: ttd.jabatanAkuntan || "Pengawas Keuangan",
      name: profile?.namaAkuntan || "(....................................)",
      imgSrc: ttd.ttdImageAkuntan,
      dims: ttd.ttdSizes?.akuntan,
    });
  }
  if (ttd.showYayasan) {
    cols.push({
      key: "yayasan",
      headerTop: "Menyetujui,",
      role: ttd.jabatanYayasan || "Ketua Yayasan",
      name: profile?.ketuaYayasan || "(....................................)",
      imgSrc: ttd.ttdImageYayasan,
      dims: ttd.ttdSizes?.yayasan,
    });
  }
  if (ttd.showChef) {
    cols.push({
      key: "chef",
      headerTop: "Disiapkan oleh,",
      role: ttd.jabatanChef || "Cheff/Juru Masak",
      name: profile?.namaChef || "(....................................)",
      imgSrc: ttd.ttdImageChef,
      dims: ttd.ttdSizes?.chef,
    });
  }
  if (ttd.showAsistenLapangan) {
    cols.push({
      key: "asistenLapangan",
      headerTop: "Dilaksanakan oleh,",
      role: ttd.jabatanAsistenLapangan || "Asisten Lapangan",
      name: profile?.namaAsistenLapangan || "(....................................)",
      imgSrc: ttd.ttdImageAsistenLapangan,
      dims: ttd.ttdSizes?.asistenLapangan,
    });
  }

  if (cols.length === 0) return null;
  const colWeights = cols.map((c) => {
    const longest = Math.max(c.name.length, c.role.length, c.headerTop.length, 16);
    return Math.min(48, Math.max(18, longest));
  });
  const widths =
    cols.length === 1
      ? [totalWidthTwips]
      : distributeColumnWidths(colWeights, totalWidthTwips);

  // Uniform font sizing starting from 11pt for headers/roles, plus dedicated 1-line check for names
  const ttdPt = computeAdaptiveTableFontPt({
    colWidthsTwips: widths,
    cells: cols.flatMap((c, idx) => [
      { text: c.headerTop, colStart: idx, colSpan: 1, bold: false },
      { text: c.role, colStart: idx, colSpan: 1, bold: true },
    ]),
    preferredPt: 11,
  });

  return new Table({
    width: { size: totalWidthTwips, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    columnWidths: widths,
    rows: [
      new TableRow({
        cantSplit: true,
        children: cols.map((c, idx) => {
          const usableColW = Math.max(800, widths[idx] - 90);
          const namePt = computeSingleLineFontPt(c.name, usableColW, ttdPt, 6.0);
          const loadedImg = sigImages && c.imgSrc ? sigImages[c.imgSrc] : null;
          const imgChildren: Paragraph[] = loadedImg
            ? [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 40, after: 40 },
                  children: [
                    new ImageRun({
                      type: "png",
                      data: loadedImg.bytes,
                      transformation: computeScaledImageDims(
                        loadedImg,
                        Math.round((c.dims?.height || 52) * (c.dims?.scale || 1) * 0.85),
                        Math.min(130, Math.round((c.dims?.maxWidth || 160) * 0.85))
                      ),
                    }),
                  ],
                }),
              ]
            : [];

          return new TableCell({
            width: { size: widths[idx], type: WidthType.DXA },
            borders: NO_CELL_BORDERS,
            verticalAlign: VerticalAlign.TOP,
            margins: { top: 180, bottom: 40, left: 40, right: 40 },
            children: [
              makePara(c.headerTop, { align: AlignmentType.CENTER, sizePt: ttdPt, spaceAfter: 10 }),
              makePara(c.role, {
                align: AlignmentType.CENTER,
                bold: true,
                sizePt: ttdPt,
                spaceAfter: loadedImg ? 20 : 460,
              }),
              ...imgChildren,
              makePara(c.name, {
                align: AlignmentType.CENTER,
                bold: true,
                underline: true,
                sizePt: namePt,
                spaceAfter: 0,
              }),
            ],
          });
        }),
      }),
    ],
  });
}

async function finalizePanelDocument(params: {
  title: string;
  description: string;
  footerPrefix: string;
  children: Array<Paragraph | Table>;
  profile: SPPGProfile;
  kopLines: [string, string, string, string];
  leftLogo?: string;
  rightLogo?: string;
  kopConfig?: UnifiedKopConfig;
  includeKop?: boolean;
  paperSize: "A4" | "F4";
  orientation: ArchivePaperOrientation;
  filenameRaw: string;
}): Promise<{ blob: Blob; filename: string }> {
  const {
    title,
    description,
    footerPrefix,
    children,
    profile,
    kopLines,
    leftLogo,
    rightLogo,
    kopConfig = DEFAULT_UNIFIED_KOP_CONFIG,
    includeKop = true,
    paperSize,
    orientation,
    filenameRaw,
  } = params;

  const geom = getPaperGeometry(paperSize, orientation, includeKop ? kopLines : undefined);
  const [leftBytes, rightBytes] = includeKop
    ? await Promise.all([loadImageAsPngBytes(leftLogo), loadImageAsPngBytes(rightLogo)])
    : [null, null];

  const header = includeKop
    ? buildKopHeader({
        kopLines,
        profile,
        leftBytes,
        rightBytes,
        kopConfig,
        totalWidthTwips: geom.contentWidthTwips,
      })
    : undefined;

  const footer = buildDocFooter({
    profile,
    paperSize,
    orientation,
    totalWidthTwips: geom.contentWidthTwips,
    labelPrefix: footerPrefix,
  });

  const doc = new Document({
    creator: profile.namaLembaga || "SISPERMBG",
    title,
    description,
    sections: [
      {
        properties: {
          page: {
            size: {
              width: geom.baseWidthTwips,
              height: geom.baseHeightTwips,
              orientation:
                orientation === "landscape"
                  ? PageOrientation.LANDSCAPE
                  : PageOrientation.PORTRAIT,
            },
            margin: {
              top: includeKop ? geom.marginTopTwips : 680,
              bottom: geom.marginBottomTwips,
              left: geom.marginSideTwips,
              right: geom.marginSideTwips,
              header: 260,
              footer: 260,
            },
          },
        },
        ...(header ? { headers: { default: header } } : {}),
        footers: { default: footer },
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  return {
    blob,
    filename: sanitizeFilename(filenameRaw, paperSize, orientation),
  };
}

/* ============================================================================
 * 1. PANEL PENERIMA MANFAAT -> WORD (.DOCX)
 * ========================================================================== */
export interface ExportPMWordParams extends PanelWordHeaderContext {
  selectedDay: number;
  dateLabel: string;
  totalDays: number;
  uraianList: UraianSasaranPM[];
  showSampelColInTable1: boolean;
  uraianTotals: {
    pb: number;
    pk: number;
    ab: number;
    ak: number;
    sb: number;
    sk: number;
    grandTotal: number;
  };
  sasaranList: KelompokSasaranPM[];
  totals: {
    porsiBesar: number;
    porsiKecil: number;
    alergiBesar: number;
    alergiKecil: number;
    totalPM: number;
    rabPorsiBesar: number;
    rabPorsiKecil: number;
    rabAlergiBesar: number;
    rabAlergiKecil: number;
    totalRABHarian: number;
    rabSampel: number;
  };
  hargaBesar: number;
  hargaKecil: number;
}

export async function generatePenerimaManfaatDocxBlob(
  params: ExportPMWordParams
): Promise<{ blob: Blob; filename: string }> {
  const {
    selectedDay,
    dateLabel,
    totalDays,
    uraianList,
    showSampelColInTable1,
    uraianTotals,
    sasaranList,
    totals,
    hargaBesar,
    hargaKecil,
    profile = {} as SPPGProfile,
    kopLines,
    leftLogo,
    rightLogo,
    kopConfig,
    paperSize = "A4",
    orientation = "portrait",
  } = params;

  const geom = getPaperGeometry(paperSize, orientation, kopLines);
  const w = geom.contentWidthTwips;
  const children: Array<Paragraph | Table> = [];

  children.push(
    makeSectionBanner(
      `LAPORAN PENERIMA MANFAAT (PM) — HARI KE-${selectedDay}`,
      `${dateLabel} • Siklus ${totalDays} Hari • Kertas ${paperSize} (${orientation === "landscape" ? "Lanskap" : "Potret"})`,
      w
    )
  );
  children.push(makePara("", { sizePt: 8, spaceAfter: 60 }));

  // Ringkasan Harian
  children.push(
    buildPrecisionTable({
      totalWidthTwips: w,
      fontSizePt: 12,
      columns: [
        { label: "Total PM Harian", pct: 20, align: AlignmentType.CENTER },
        { label: "Porsi Besar", pct: 16, align: AlignmentType.CENTER },
        { label: "Porsi Kecil", pct: 16, align: AlignmentType.CENTER },
        { label: "Diet / Alergi", pct: 18, align: AlignmentType.CENTER },
        { label: "Estimasi RAB Harian", pct: 30, align: AlignmentType.RIGHT },
      ],
      rows: [
        [
          { text: `${totals.totalPM.toLocaleString("id-ID")} Porsi`, bold: true, color: "112461" },
          { text: totals.porsiBesar.toLocaleString("id-ID") },
          { text: totals.porsiKecil.toLocaleString("id-ID") },
          { text: (totals.alergiBesar + totals.alergiKecil).toLocaleString("id-ID"), color: "C2410C" },
          { text: formatRupiah(totals.totalRABHarian), bold: true, color: "047857" },
        ],
      ],
    })
  );

  // TABEL 1 — URAIAN KELOMPOK SASARAN
  children.push(
    makePara(
      `TABEL 1. URAIAN KELOMPOK SASARAN PENERIMA MANFAAT (HARI KE-${selectedDay})`,
      { bold: true, sizePt: 12, color: "0F172A", spaceBefore: 140, spaceAfter: 40 }
    )
  );

  const t1Pcts = showSampelColInTable1
    ? [5, 29, 9, 9, 9, 9, 9, 9, 12]
    : [6, 36, 11, 11, 11, 11, 14];

  const t1Rows: AdvancedRowSpec[] = [
    {
      isHeader: true,
      cells: [
        { text: "DATA PENERIMA KELOMPOK SASARAN", colSpan: 2, fill: "1B9E4B", color: "000000" },
        { text: "JUMLAH PENERIMA MANFAAT", colSpan: showSampelColInTable1 ? 6 : 4, fill: "1B9E4B", color: "000000" },
        { text: "TOTAL PENERIMA MANFAAT", rowSpan: 3, fill: "1B9E4B", color: "000000" },
      ],
    },
    {
      isHeader: true,
      cells: [
        { text: "No.", rowSpan: 2, fill: "1B9E4B", color: "000000" },
        { text: "Kelompok Sasaran", rowSpan: 2, fill: "1B9E4B", color: "000000" },
        { text: "Tanpa Alergi", colSpan: 2, fill: "1B9E4B", color: "000000" },
        { text: "Diet/Alergi", colSpan: 2, fill: "FF6B00", color: "000000" },
        ...(showSampelColInTable1
          ? [{ text: "Sampel", colSpan: 2, fill: "93C5FD", color: "000000" }]
          : []),
      ],
    },
    {
      isHeader: true,
      cells: [
        { text: "Porsi Besar", fill: "1B9E4B", color: "000000" },
        { text: "Porsi Kecil", fill: "1B9E4B", color: "000000" },
        { text: "Porsi Besar", fill: "FF6B00", color: "000000" },
        { text: "Porsi Kecil", fill: "FF6B00", color: "000000" },
        ...(showSampelColInTable1
          ? [
              { text: "Porsi Besar", fill: "93C5FD", color: "000000" },
              { text: "Porsi Kecil", fill: "93C5FD", color: "000000" },
            ]
          : []),
      ],
    },
  ];

  if (uraianList.length === 0) {
    t1Rows.push({
      cells: [
        {
          text: `Belum ada daftar Sekolah / 3B / Sampel pada Hari Ke-${selectedDay}.`,
          colSpan: showSampelColInTable1 ? 9 : 7,
          italics: true,
          color: "64748B",
        },
      ],
    });
  } else {
    uraianList.forEach((u, idx) => {
      const rowTotal =
        (Number(u.porsiBesar) || 0) +
        (Number(u.porsiKecil) || 0) +
        (Number(u.alergiBesar) || 0) +
        (Number(u.alergiKecil) || 0) +
        (Number(u.sampelBesar) || 0) +
        (Number(u.sampelKecil) || 0);
      t1Rows.push({
        cells: [
          { text: String(idx + 1), align: AlignmentType.CENTER },
          { text: u.nama || "-", align: AlignmentType.LEFT },
          { text: u.porsiBesar > 0 ? String(u.porsiBesar) : "", align: AlignmentType.CENTER },
          { text: u.porsiKecil > 0 ? String(u.porsiKecil) : "", align: AlignmentType.CENTER },
          { text: u.alergiBesar > 0 ? String(u.alergiBesar) : "", align: AlignmentType.CENTER },
          { text: u.alergiKecil > 0 ? String(u.alergiKecil) : "", align: AlignmentType.CENTER },
          ...(showSampelColInTable1
            ? [
                { text: u.sampelBesar > 0 ? String(u.sampelBesar) : "", align: AlignmentType.CENTER },
                { text: u.sampelKecil > 0 ? String(u.sampelKecil) : "", align: AlignmentType.CENTER },
              ]
            : []),
          { text: rowTotal > 0 ? String(rowTotal) : "", bold: true, align: AlignmentType.CENTER },
        ],
      });
    });
  }

  t1Rows.push({
    cells: [
      { text: "Sub. Total", colSpan: 2, bold: true, fill: "A3A3A3", color: "000000" },
      { text: String(uraianTotals.pb), bold: true, fill: "A3A3A3", color: "000000" },
      { text: String(uraianTotals.pk), bold: true, fill: "A3A3A3", color: "000000" },
      { text: String(uraianTotals.ab), bold: true, fill: "A3A3A3", color: "000000" },
      { text: String(uraianTotals.ak), bold: true, fill: "A3A3A3", color: "000000" },
      ...(showSampelColInTable1
        ? [
            { text: String(uraianTotals.sb), bold: true, fill: "A3A3A3", color: "000000" },
            { text: String(uraianTotals.sk), bold: true, fill: "A3A3A3", color: "000000" },
          ]
        : []),
      { text: String(uraianTotals.grandTotal), bold: true, fill: "A3A3A3", color: "000000" },
    ],
  });

  children.push(
    buildAdvancedTable({
      columnPcts: t1Pcts,
      rows: t1Rows,
      totalWidthTwips: w,
      preferredFontPt: 12,
    })
  );

  // TABEL 2 — REKAPITULASI KESELURUHAN
  children.push(
    makePara(
      `TABEL 2. REKAPITULASI KELOMPOK SASARAN PENERIMA MANFAAT (HARI KE-${selectedDay})`,
      { bold: true, sizePt: 12, color: "0F172A", spaceBefore: 160, spaceAfter: 40 }
    )
  );

  const t2Pcts = [6, 34, 12, 12, 12, 12, 12];
  const t2Rows: AdvancedRowSpec[] = [
    {
      isHeader: true,
      cells: [{ text: dateLabel, colSpan: 7, fill: "E6FF00", color: "000000" }],
    },
    {
      isHeader: true,
      cells: [
        { text: "DATA PENERIMA KELOMPOK SASARAN", colSpan: 2, fill: "1B9E4B", color: "000000" },
        { text: "JUMLAH PENERIMA MANFAAT", colSpan: 4, fill: "1B9E4B", color: "000000" },
        { text: "TOTAL PENERIMA MANFAAT", rowSpan: 3, fill: "1B9E4B", color: "000000" },
      ],
    },
    {
      isHeader: true,
      cells: [
        { text: "No.", rowSpan: 2, fill: "1B9E4B", color: "000000" },
        { text: "Kelompok Sasaran", rowSpan: 2, fill: "1B9E4B", color: "000000" },
        { text: "Tanpa Alergi", colSpan: 2, fill: "1B9E4B", color: "000000" },
        { text: "Diet/Alergi", colSpan: 2, fill: "FF6B00", color: "000000" },
      ],
    },
    {
      isHeader: true,
      cells: [
        { text: "Porsi Besar", fill: "1B9E4B", color: "000000" },
        { text: "Porsi Kecil", fill: "1B9E4B", color: "000000" },
        { text: "Porsi Besar", fill: "FF6B00", color: "000000" },
        { text: "Porsi Kecil", fill: "FF6B00", color: "000000" },
      ],
    },
  ];

  sasaranList.forEach((s, idx) => {
    const rTot =
      (Number(s.porsiBesar) || 0) +
      (Number(s.porsiKecil) || 0) +
      (Number(s.alergiBesar) || 0) +
      (Number(s.alergiKecil) || 0);
    t2Rows.push({
      cells: [
        { text: String(idx + 1), align: AlignmentType.CENTER },
        { text: s.label, align: AlignmentType.LEFT, bold: s.id === "sampel" },
        { text: s.porsiBesar > 0 ? String(s.porsiBesar) : "", align: AlignmentType.CENTER },
        { text: s.porsiKecil > 0 ? String(s.porsiKecil) : "", align: AlignmentType.CENTER },
        { text: s.alergiBesar > 0 ? String(s.alergiBesar) : "", align: AlignmentType.CENTER },
        { text: s.alergiKecil > 0 ? String(s.alergiKecil) : "", align: AlignmentType.CENTER },
        { text: rTot > 0 ? String(rTot) : "", bold: true, align: AlignmentType.CENTER },
      ],
    });
  });

  t2Rows.push({
    cells: [
      { text: "Sub. Total", colSpan: 2, bold: true, fill: "FFFF00", color: "000000" },
      { text: String(totals.porsiBesar), bold: true, fill: "1B9E4B", color: "000000" },
      { text: String(totals.porsiKecil), bold: true, fill: "1B9E4B", color: "000000" },
      { text: String(totals.alergiBesar), bold: true, fill: "FF6B00", color: "000000" },
      { text: String(totals.alergiKecil), bold: true, fill: "FF6B00", color: "000000" },
      { text: String(totals.totalPM), bold: true, fill: "FFFF00", color: "000000" },
    ],
  });

  t2Rows.push({
    cells: [
      {
        text: `ESTIMASI RAB HARIAN (H-${selectedDay})\nBesar ${formatRupiah(hargaBesar)}/porsi · Kecil ${formatRupiah(hargaKecil)}/porsi (Sampel: ${formatRupiah(totals.rabSampel)})`,
        colSpan: 2,
        bold: true,
        align: AlignmentType.LEFT,
        fill: "ECFDF5",
        color: "064E3B",
      },
      { text: formatRupiah(totals.rabPorsiBesar), bold: true, fill: "ECFDF5", color: "065F46" },
      { text: formatRupiah(totals.rabPorsiKecil), bold: true, fill: "ECFDF5", color: "065F46" },
      { text: formatRupiah(totals.rabAlergiBesar), bold: true, fill: "FFF7ED", color: "9A3412" },
      { text: formatRupiah(totals.rabAlergiKecil), bold: true, fill: "FFF7ED", color: "9A3412" },
      { text: formatRupiah(totals.totalRABHarian), bold: true, fill: "D1FAE5", color: "064E3B" },
    ],
  });

  children.push(
    buildAdvancedTable({
      columnPcts: t2Pcts,
      rows: t2Rows,
      totalWidthTwips: w,
      preferredFontPt: 12,
    })
  );

  const sigCache = await preloadSignatureImages(profile);
  const sig = buildSignatureTable(profile, dateLabel, w, sigCache, "penerima");
  if (sig) children.push(sig);

  return finalizePanelDocument({
    title: `Penerima Manfaat Hari Ke-${selectedDay}`,
    description: `Laporan Penerima Manfaat SPPG ${profile.namaLembaga || ""} Hari Ke-${selectedDay}`,
    footerPrefix: "Penerima Manfaat SISPERMBG",
    children,
    profile,
    kopLines,
    leftLogo,
    rightLogo,
    kopConfig,
    paperSize,
    orientation,
    filenameRaw: `Penerima_Manfaat_Hari_${selectedDay}`,
  });
}

/* ============================================================================
 * 2. PANEL MASTER MENU -> WORD (.DOCX)
 * ========================================================================== */
export interface ExportMasterMenuWordParams extends PanelWordHeaderContext {
  plans: MasterMenuPlan[];
  weekBlocks: Array<{
    weekNumber: number;
    days: Array<{ dayIndex: number; dateStr: string; menuNumber: number }>;
  }>;
  plannedDates: string[];
  durationLabel: string;
  workDaysPerWeek: number;
  planTotals: Record<string, number>;
}

export async function generateMasterMenuDocxBlob(
  params: ExportMasterMenuWordParams
): Promise<{ blob: Blob; filename: string }> {
  const {
    plans,
    weekBlocks,
    plannedDates,
    durationLabel,
    workDaysPerWeek,
    planTotals,
    profile = {} as SPPGProfile,
    kopLines,
    leftLogo,
    rightLogo,
    kopConfig,
    paperSize = "A4",
    orientation = "landscape",
  } = params;

  const geom = getPaperGeometry(paperSize, orientation, kopLines);
  const w = geom.contentWidthTwips;
  const children: Array<Paragraph | Table> = [];

  const firstDate = plannedDates[0] ? formatIndonesianDate(plannedDates[0]) : "-";
  const lastDate = plannedDates[plannedDates.length - 1]
    ? formatIndonesianDate(plannedDates[plannedDates.length - 1])
    : "-";
  const rangeLabel = firstDate === lastDate ? firstDate : `${firstDate} s/d ${lastDate}`;

  children.push(
    makeSectionBanner(
      "MASTER MENU PERENCANAAN HARIAN SPPG",
      `${durationLabel} • ${plannedDates.length} Hari (${workDaysPerWeek} Hari/Minggu) • ${rangeLabel}`,
      w
    )
  );
  children.push(makePara("", { sizePt: 8, spaceAfter: 40 }));

  const COMPONENT_ROWS: Array<{ key: "karbohidrat" | "laukHewani" | "laukNabati" | "sayur" | "buah" | "susu"; label: string }> = [
    { key: "karbohidrat", label: "Makanan Pokok" },
    { key: "laukHewani", label: "Lauk Hewani" },
    { key: "laukNabati", label: "Lauk Nabati" },
    { key: "sayur", label: "Sayuran" },
    { key: "buah", label: "Buah" },
    { key: "susu", label: "Susu" },
  ];

  plans.forEach((plan, planIdx) => {
    if (planIdx > 0) {
      children.push(new Paragraph({ children: [new PageBreak()] }));
    }

    const planPm = planTotals[plan.id] ?? 0;
    const dietBadge = plan.dietType && plan.dietType !== "Standar" ? ` (${plan.dietType.toUpperCase()})` : "";
    const bannerTitle = `MASTER MENU ${(plan.title || "PAKET MENU").toUpperCase()}${dietBadge}`;

    children.push(
      makeSectionBanner(
        bannerTitle,
        `Paket ${planIdx + 1} • ${plan.sasaranIds.length} Kelompok Sasaran • ${planPm.toLocaleString("id-ID")} PM`,
        w,
        "00B050",
        "000000",
        "064E3B"
      )
    );
    children.push(makePara("", { sizePt: 8, spaceAfter: 30 }));

    weekBlocks.forEach((week) => {
      const dayCount = Math.max(week.days.length, 1);
      const dayPct = Number((82 / dayCount).toFixed(2));
      const colPcts = [18, ...week.days.map(() => dayPct)];

      const rows: AdvancedRowSpec[] = [
        {
          isHeader: true,
          cells: [
            { text: "Kelompok Bahan Makanan", fill: "FFFF00", color: "000000" },
            ...week.days.map((d) => ({
              text: formatIndonesianDate(d.dateStr) || `Hari ${d.menuNumber}`,
              fill: "FFFF00",
              color: "000000",
            })),
          ],
        },
        ...COMPONENT_ROWS.map((comp) => ({
          cells: [
            { text: comp.label, bold: true, align: AlignmentType.LEFT, fill: "FFFFFF", color: "000000" },
            ...week.days.map((d) => {
              const item = normalizeMenuItem(plan.days?.[d.dayIndex]);
              return {
                text: item[comp.key] || "-",
                align: AlignmentType.CENTER,
                fill: "FFFFFF",
                color: "0F172A",
              };
            }),
          ],
        })),
        {
          cells: [
            { text: "Nama Menu Lengkap", bold: true, align: AlignmentType.LEFT, fill: "ECFDF5", color: "065F46" },
            ...week.days.map((d) => {
              const item = normalizeMenuItem(plan.days?.[d.dayIndex]);
              return {
                text: composeMenuName(item) || "-",
                bold: true,
                align: AlignmentType.CENTER,
                fill: "ECFDF5",
                color: "065F46",
              };
            }),
          ],
        },
        {
          cells: [
            { text: `Minggu Ke-${week.weekNumber}`, bold: true, fill: "00B050", color: "000000" },
            ...week.days.map((d) => ({
              text: `MENU ${d.menuNumber}`,
              bold: true,
              fill: "00B050",
              color: "000000",
            })),
          ],
        },
      ];

      children.push(
        buildAdvancedTable({
          columnPcts: colPcts,
          rows,
          totalWidthTwips: w,
          preferredFontPt: 12,
        })
      );
      children.push(makePara("", { sizePt: 8, spaceAfter: 60 }));
    });
  });

  const sigCache = await preloadSignatureImages(profile);
  const sig = buildSignatureTable(profile, rangeLabel, w, sigCache, "master_menu");
  if (sig) children.push(sig);

  return finalizePanelDocument({
    title: `Master Menu SPPG (${durationLabel})`,
    description: `Master Menu Perencanaan ${profile.namaLembaga || ""} - ${rangeLabel}`,
    footerPrefix: "Master Menu SISPERMBG",
    children,
    profile,
    kopLines,
    leftLogo,
    rightLogo,
    kopConfig,
    paperSize,
    orientation,
    filenameRaw: `Master_Menu_${plannedDates.length}_Hari`,
  });
}

/* ============================================================================
 * 3. PANEL FOOD COST -> WORD (.DOCX)
 * ========================================================================== */
export interface FoodCostTableExportBlock {
  title: string;
  porsi: "besar" | "kecil";
  dietLabel: string;
  kriteriaPm: string;
  menuName: string;
  pmCount: number;
  targetPrice: number;
  calculatedCostPerPorsi: number;
  totalBahanCost: number;
  bumbuCost: number;
  subtotalCost: number;
  bufferPct: number;
  headerPotong: string;
  headerEkor: string;
  items: CalcIngredientResult[];
  akgTargets: { energi: number; protein: number; lemak: number; kh: number; serat: number };
  akgLabel?: string;
}

export interface ExportFoodCostWordParams extends PanelWordHeaderContext {
  selectedDay: number;
  dateLabel: string;
  selectedGroupLabel: string;
  selectedType: string;
  planningMode: "with_bumbu_10" | "all_ingredients";
  activeBumbuPct: number;
  summary: {
    pmKecil: number;
    pmBesar: number;
    totalRAB: number;
    totalActualCost: number;
    totalBumbu10Nominal: number;
    sisaEfisiensiAnggaran: number;
  };
  tables: FoodCostTableExportBlock[];
}

export async function generateFoodCostDocxBlob(
  params: ExportFoodCostWordParams
): Promise<{ blob: Blob; filename: string }> {
  const {
    selectedDay,
    dateLabel,
    selectedGroupLabel,
    selectedType,
    planningMode,
    activeBumbuPct,
    summary,
    tables,
    profile = {} as SPPGProfile,
    kopLines,
    leftLogo,
    rightLogo,
    kopConfig,
    paperSize = "A4",
    orientation = "landscape",
  } = params;

  const geom = getPaperGeometry(paperSize, orientation, kopLines);
  const w = geom.contentWidthTwips;
  const children: Array<Paragraph | Table> = [];

  children.push(
    makeSectionBanner(
      `ANALISIS & KALKULATOR FOOD COST SPPG — HARI KE-${selectedDay}`,
      `${dateLabel} • Kelompok: ${selectedGroupLabel} (${selectedType}) • Mode: ${
        planningMode === "with_bumbu_10" ? `Bumbu +${activeBumbuPct}%` : "Semua Bahan Baku"
      }`,
      w
    )
  );
  children.push(makePara("", { sizePt: 8, spaceAfter: 50 }));

  children.push(
    buildPrecisionTable({
      totalWidthTwips: w,
      fontSizePt: 12,
      columns: [
        { label: "Total PM Aktif", pct: 22, align: AlignmentType.CENTER },
        { label: "Total RAB Harian", pct: 20, align: AlignmentType.RIGHT },
        { label: "Realisasi Belanja", pct: 20, align: AlignmentType.RIGHT },
        { label: `Alokasi Bumbu (${activeBumbuPct}%)`, pct: 18, align: AlignmentType.RIGHT },
        { label: "Sisa / Selisih Anggaran", pct: 20, align: AlignmentType.RIGHT },
      ],
      rows: [
        [
          { text: `Besar: ${summary.pmBesar} | Kecil: ${summary.pmKecil}`, bold: true },
          { text: formatRupiah(summary.totalRAB), bold: true },
          { text: formatRupiah(summary.totalActualCost), bold: true, color: "112461" },
          { text: formatRupiah(summary.totalBumbu10Nominal) },
          {
            text: formatRupiah(summary.sisaEfisiensiAnggaran),
            bold: true,
            color: summary.sisaEfisiensiAnggaran < 0 ? "B91C1C" : "047857",
          },
        ],
      ],
    })
  );

  // 21 Columns matching FoodCostTab HTML structure (normalized strictly to 100%)
  const FC_COL_PCTS = [
    5.4, // 1: Kriteria PM
    5.8, // 2: Menu
    9.8, // 3: Bahan Makanan
    3.6, // 4: Berat BB
    3.5, // 5: URT
    3.7, // 6: Energi
    3.7, // 7: Protein
    3.7, // 8: Lemak
    3.5, // 9: KH
    3.5, // 10: Serat
    3.5, // 11: BDD
    3.6, // 12: BK
    4.1, // 13: Jml Manfaat
    4.2, // 14: Gram
    4.1, // 15: Kg
    3.9, // 16: Potong
    3.9, // 17: Ekor
    4.3, // 18: Buffer
    4.7, // 19: Jml+Buffer
    7.2, // 20: Harga Satuan
    10.3, // 21: Harga Total
  ];

  tables.forEach((tbl, tIdx) => {
    if (tIdx > 0) {
      children.push(makePara("", { sizePt: 8, spaceAfter: 80 }));
    }

    const isOver = tbl.pmCount > 0 && tbl.calculatedCostPerPorsi > tbl.targetPrice;
    children.push(
      makePara(
        `${tIdx + 1}. ${tbl.title.toUpperCase()} (${tbl.porsi === "besar" ? "PORSI BESAR" : "PORSI KECIL"}${tbl.dietLabel ? ` · ${tbl.dietLabel}` : ""})`,
        { bold: true, sizePt: 12, color: "112461", spaceBefore: 120, spaceAfter: 25 }
      )
    );
    children.push(
      makePara(
        `Menu: ${tbl.menuName || "-"} | Jumlah: ${tbl.pmCount} PM | Plafon: ${formatRupiah(tbl.targetPrice)}/porsi | Aktual: ${formatRupiah(Math.round(tbl.calculatedCostPerPorsi))}/porsi${
          isOver ? " (OVER BUDGET)" : ""
        }${tbl.akgLabel ? ` | AKG: ${tbl.akgLabel}` : ""}`,
        { sizePt: 10, color: isOver ? "B91C1C" : "334155", spaceAfter: 40 }
      )
    );

    const rows: AdvancedRowSpec[] = [
      {
        isHeader: true,
        cells: [
          { text: "KRITERIA PM", rowSpan: 2, fill: "92D050", color: "000000" },
          { text: "MENU", rowSpan: 2, fill: "92D050", color: "000000" },
          { text: "BAHAN MAKANAN", rowSpan: 2, fill: "92D050", color: "000000" },
          { text: "BERAT\n(BB)", rowSpan: 2, fill: "92D050", color: "000000" },
          { text: "URT", rowSpan: 2, fill: "92D050", color: "000000" },
          { text: "KOMPOSISI ZAT GIZI MAKANAN", colSpan: 5, fill: "76933C", color: "000000" },
          { text: "BDD\n(%)", rowSpan: 2, fill: "92D050", color: "000000" },
          { text: "BK\n(g)", rowSpan: 2, fill: "92D050", color: "000000" },
          { text: "Jumlah\nManfaat", rowSpan: 2, fill: "92D050", color: "000000" },
          { text: "Gram\n(g)", rowSpan: 2, fill: "92D050", color: "000000" },
          { text: "Kg\n(kg)", rowSpan: 2, fill: "92D050", color: "000000" },
          { text: tbl.headerPotong || "Potong", rowSpan: 2, fill: "92D050", color: "000000" },
          { text: tbl.headerEkor || "Ekor", rowSpan: 2, fill: "92D050", color: "000000" },
          { text: `Buffer\n(${tbl.bufferPct}%)`, rowSpan: 2, fill: "92D050", color: "000000" },
          { text: "Jumlah+\nBuffer", rowSpan: 2, fill: "92D050", color: "000000" },
          { text: "Harga\nSatuan", rowSpan: 2, fill: "92D050", color: "000000" },
          { text: "Harga\nTotal", rowSpan: 2, fill: "92D050", color: "000000" },
        ],
      },
      {
        isHeader: true,
        cells: [
          { text: "ENERGI\n(Kal)", fill: "D8E4BC", color: "000000" },
          { text: "Protein\n(g)", fill: "D8E4BC", color: "000000" },
          { text: "LEMAK\n(g)", fill: "D8E4BC", color: "000000" },
          { text: "KH\n(g)", fill: "D8E4BC", color: "000000" },
          { text: "SERAT\n(g)", fill: "D8E4BC", color: "000000" },
        ],
      },
    ];

    if (!tbl.items || tbl.items.length === 0) {
      rows.push({
        cells: [
          { text: tbl.kriteriaPm || tbl.title, bold: true, fill: "E2EFDA" },
          { text: tbl.menuName || "", bold: true, fill: "F2F2F2" },
          {
            text: "Belum ada komponen bahan makanan yang diinput untuk kategori ini.",
            colSpan: 10,
            italics: true,
            color: "64748B",
          },
          { text: String(tbl.pmCount), bold: true, fill: "FFF2CC" },
          { text: "-", colSpan: 8, color: "64748B" },
        ],
      });
    } else {
      tbl.items.forEach((b, idx) => {
        const rowCells: AdvancedCellSpec[] = [];
        if (idx === 0) {
          rowCells.push({
            text: (tbl.kriteriaPm || tbl.title).toUpperCase(),
            rowSpan: tbl.items.length,
            bold: true,
            fill: "E2EFDA",
            color: "0F172A",
          });
          rowCells.push({
            text: tbl.menuName || "",
            rowSpan: tbl.items.length,
            bold: true,
            fill: "F2F2F2",
            color: "0F172A",
          });
        }
        rowCells.push(
          { text: b.nama || "-", bold: true, align: AlignmentType.CENTER },
          { text: String(b.beratBB ?? 0), bold: true },
          { text: b.urt || "-" },
          { text: b.energi.toFixed(1) },
          { text: b.protein.toFixed(1) },
          { text: b.lemak.toFixed(1) },
          { text: b.kh.toFixed(1) },
          { text: b.serat.toFixed(1) },
          { text: `${b.bdd}%` },
          { text: b.beratKotor.toFixed(1), bold: true }
        );
        if (idx === 0) {
          rowCells.push({
            text: String(tbl.pmCount),
            rowSpan: tbl.items.length,
            bold: true,
            fill: "FFF2CC",
            color: "0F172A",
          });
        }
        rowCells.push(
          { text: b.totalKebutuhanGram.toFixed(1) },
          { text: b.totalKebutuhanKg.toFixed(1), bold: true },
          { text: b.potong ? String(b.potong) : "-" },
          { text: b.ekor ? String(b.ekor) : "-" },
          { text: typeof b.buah === "number" && b.buah >= 0 ? b.buah.toFixed(1) : "-" },
          { text: typeof b.butir === "number" && b.butir >= 0 ? b.butir.toFixed(1) : "-", bold: true },
          { text: formatRupiah(b.hargaSatuan), align: AlignmentType.RIGHT },
          { text: formatRupiah(b.hargaTotal), bold: true, align: AlignmentType.RIGHT }
        );
        rows.push({ cells: rowCells });
      });
    }

    const sumEnergi = tbl.items.reduce((s, b) => s + b.energi, 0);
    const sumProtein = tbl.items.reduce((s, b) => s + b.protein, 0);
    const sumLemak = tbl.items.reduce((s, b) => s + b.lemak, 0);
    const sumKH = tbl.items.reduce((s, b) => s + b.kh, 0);
    const sumSerat = tbl.items.reduce((s, b) => s + b.serat, 0);

    const tEn = tbl.akgTargets.energi || 0;
    const tPr = tbl.akgTargets.protein || 0;
    const tLm = tbl.akgTargets.lemak || 0;
    const tKh = tbl.akgTargets.kh || 0;
    const tSr = tbl.akgTargets.serat || 0;

    const pcts = [
      tEn > 0 ? (sumEnergi / tEn) * 100 : 0,
      tPr > 0 ? (sumProtein / tPr) * 100 : 0,
      tLm > 0 ? (sumLemak / tLm) * 100 : 0,
      tKh > 0 ? (sumKH / tKh) * 100 : 0,
      tSr > 0 ? (sumSerat / tSr) * 100 : 0,
    ];
    const tTargets = [tEn, tPr, tLm, tKh, tSr];

    const perPorsiColor = tbl.calculatedCostPerPorsi > tbl.targetPrice ? "FF0000" : "00B050";

    // Footer Row 1: KANDUNGAN GIZI + JUMLAH
    rows.push({
      cells: [
        { text: "KANDUNGAN GIZI", colSpan: 5, bold: true, fill: "92D050", color: "000000" },
        { text: sumEnergi.toFixed(1), bold: true, fill: "92D050", color: "000000" },
        { text: sumProtein.toFixed(1), bold: true, fill: "92D050", color: "000000" },
        { text: sumLemak.toFixed(1), bold: true, fill: "92D050", color: "000000" },
        { text: sumKH.toFixed(1), bold: true, fill: "92D050", color: "000000" },
        { text: sumSerat.toFixed(1), bold: true, fill: "92D050", color: "000000" },
        { text: "JUMLAH", colSpan: 10, bold: true, align: AlignmentType.RIGHT, fill: "BFBFBF", color: "000000" },
        { text: formatRupiah(tbl.totalBahanCost), bold: true, align: AlignmentType.RIGHT, fill: "BFBFBF", color: "000000" },
      ],
    });

    // Footer Row 2: KEBUTUHAN RUJUKAN AKG + BUMBU / HARGA PER PORSI
    rows.push({
      cells: [
        {
          text: `KEBUTUHAN RUJUKAN AKG PORSI ${tbl.porsi === "besar" ? "BESAR" : "KECIL"}`,
          colSpan: 5,
          bold: true,
          fill: "92D050",
          color: "000000",
        },
        ...tTargets.map((tv) => ({
          text: tv > 0 ? tv.toFixed(1) : "-",
          bold: true,
          fill: "92D050",
          color: "000000",
        })),
        ...(planningMode === "all_ingredients"
          ? [
              { text: "HARGA PER PORSI", colSpan: 10, bold: true, align: AlignmentType.RIGHT, fill: "A9D08E", color: "000000" },
              { text: formatRupiah(tbl.calculatedCostPerPorsi), bold: true, align: AlignmentType.RIGHT, fill: perPorsiColor, color: "000000" },
            ]
          : [
              { text: `BUMBU ${activeBumbuPct}%`, colSpan: 10, bold: true, align: AlignmentType.RIGHT, fill: "FFFF00", color: "000000" },
              { text: formatRupiah(tbl.bumbuCost), bold: true, align: AlignmentType.RIGHT, fill: "FFFF00", color: "000000" },
            ]),
      ],
    });

    // Footer Row 3: KEBUTUHAN 90-110% + JUMLAH+BUMBU %
    rows.push({
      cells: [
        { text: "KEBUTUHAN 90-110%", colSpan: 5, bold: true, fill: "92D050", color: "000000" },
        ...pcts.map((pv, i) => {
          const active = tTargets[i] > 0 && !isNaN(pv) && isFinite(pv);
          const isOk = active && pv >= 90 && pv <= 110;
          return {
            text: active ? `${pv.toFixed(0)}%` : "-",
            bold: true,
            fill: active ? (isOk ? "00B050" : "FF0000") : "E2EFDA",
            color: active ? "000000" : "64748B",
          };
        }),
        ...(planningMode === "all_ingredients"
          ? [{ text: "", colSpan: 11, fill: "F8FAFC" }]
          : [
              { text: `JUMLAH+BUMBU ${activeBumbuPct}%`, colSpan: 10, bold: true, align: AlignmentType.RIGHT, fill: "F8CBAD", color: "000000" },
              { text: formatRupiah(tbl.subtotalCost), bold: true, align: AlignmentType.RIGHT, fill: "F8CBAD", color: "000000" },
            ]),
      ],
    });

    // Footer Row 4: HARGA PER PORSI (when bumbu included)
    if (planningMode === "with_bumbu_10") {
      rows.push({
        cells: [
          { text: "", colSpan: 10, fill: "F8FAFC" },
          { text: "HARGA PER PORSI", colSpan: 10, bold: true, align: AlignmentType.RIGHT, fill: "A9D08E", color: "000000" },
          { text: formatRupiah(tbl.calculatedCostPerPorsi), bold: true, align: AlignmentType.RIGHT, fill: perPorsiColor, color: "000000" },
        ],
      });
    }

    children.push(
      buildAdvancedTable({
        columnPcts: FC_COL_PCTS,
        rows,
        totalWidthTwips: w,
        preferredFontPt: 12,
      })
    );
  });

  const sigCache = await preloadSignatureImages(profile);
  const sig = buildSignatureTable(profile, dateLabel, w, sigCache, "food_cost");
  if (sig) children.push(sig);

  return finalizePanelDocument({
    title: `Food Cost Hari Ke-${selectedDay} (${selectedGroupLabel} - ${selectedType})`,
    description: `Laporan Analisis Biaya & Gizi Food Cost SPPG ${profile.namaLembaga || ""}`,
    footerPrefix: "Food Cost SISPERMBG",
    children,
    profile,
    kopLines,
    leftLogo,
    rightLogo,
    kopConfig,
    paperSize,
    orientation,
    filenameRaw: `Food_Cost_Hari_${selectedDay}_${selectedGroupLabel}_${selectedType}`,
  });
}

/* ============================================================================
 * 4. PANEL GABUNGAN FOOD COST / NOTA PESANAN LOGISTIK -> WORD (.DOCX)
 * ========================================================================== */
export interface ExportNotaPesananWordParams extends PanelWordHeaderContext {
  sheetTitle: string;
  sheetSubtitle: string;
  dari: string;
  kepada: string;
  alamat: string;
  tanggal: string;
  modeLabel: string;
  summary: {
    totalRAB: number;
    totalActualCost: number;
    totalBumbu10Nominal: number;
    totalBelanja: number;
    totalPMKecil: number;
    totalPMBesar: number;
    bumbuPct: number;
  };
  items: Array<{
    nama: string;
    jumlah: number | string;
    satuan: string;
    hargaSatuan: number;
    total: number;
  }>;
}

export async function generateNotaPesananDocxBlob(
  params: ExportNotaPesananWordParams
): Promise<{ blob: Blob; filename: string }> {
  const {
    sheetTitle,
    sheetSubtitle,
    dari,
    kepada,
    alamat,
    tanggal,
    modeLabel,
    summary,
    items,
    profile = {} as SPPGProfile,
    kopLines,
    leftLogo,
    rightLogo,
    kopConfig,
    paperSize = "A4",
    orientation = "portrait",
  } = params;

  const geom = getPaperGeometry(paperSize, orientation, kopLines);
  const w = geom.contentWidthTwips;
  const children: Array<Paragraph | Table> = [];

  children.push(
    makeSectionBanner(
      (sheetSubtitle || sheetTitle || "NOTA PESANAN BAHAN MAKANAN").toUpperCase(),
      `${modeLabel} • ${tanggal || "-"} • Kertas ${paperSize} (${orientation === "landscape" ? "Lanskap" : "Potret"})`,
      w
    )
  );
  children.push(makePara("", { sizePt: 8, spaceAfter: 50 }));

  // Metadata Pengiriman
  children.push(
    buildPrecisionTable({
      totalWidthTwips: w,
      fontSizePt: 12,
      columns: [
        { label: "Dari", pct: 18 },
        { label: dari || "-", pct: 32 },
        { label: "Tanggal", pct: 18 },
        { label: tanggal || "-", pct: 32 },
      ],
      rows: [
        [
          { text: "Kepada", bold: true },
          { text: kepada || "-" },
          { text: "Mode Pesanan", bold: true },
          { text: modeLabel },
        ],
        [
          { text: "Alamat", bold: true },
          { text: alamat || "-" },
          { text: "Total PM", bold: true },
          { text: `Besar: ${summary.totalPMBesar} | Kecil: ${summary.totalPMKecil}` },
        ],
      ],
    })
  );

  children.push(makePara("", { sizePt: 8, spaceAfter: 50 }));

  // Ringkasan RAB vs Realisasi
  children.push(
    buildPrecisionTable({
      totalWidthTwips: w,
      fontSizePt: 12,
      columns: [
        { label: "RAB Periode Ini", pct: 25, align: AlignmentType.RIGHT },
        { label: "Realisasi Food Cost", pct: 25, align: AlignmentType.RIGHT },
        { label: `Alokasi Bumbu (${summary.bumbuPct}%)`, pct: 25, align: AlignmentType.RIGHT },
        { label: "Total Nota Pesanan", pct: 25, align: AlignmentType.RIGHT },
      ],
      rows: [
        [
          { text: formatRupiah(summary.totalRAB), bold: true },
          { text: formatRupiah(summary.totalActualCost), bold: true },
          { text: formatRupiah(summary.totalBumbu10Nominal) },
          { text: formatRupiah(summary.totalBelanja), bold: true, color: "047857" },
        ],
      ],
    })
  );

  children.push(
    makePara(`DAFTAR RINCIAN PESANAN LOGISTIK (${sheetTitle})`, {
      bold: true,
      sizePt: 12,
      color: "0F172A",
      spaceBefore: 120,
      spaceAfter: 40,
    })
  );

  const filledItems = items.filter((it) => (it.nama || "").trim() !== "");
  const rowsToRender = filledItems;

  const notaRows: AdvancedRowSpec[] = [
    {
      isHeader: true,
      cells: [
        { text: "No.", fill: "92D050", color: "000000" },
        { text: "Uraian Jenis Bahan Makanan", fill: "92D050", color: "000000" },
        { text: "Jumlah", fill: "92D050", color: "000000" },
        { text: "Satuan", fill: "92D050", color: "000000" },
        { text: "Harga", fill: "92D050", color: "000000" },
        { text: "Total", fill: "92D050", color: "000000" },
      ],
    },
    ...(rowsToRender.length === 0
      ? [
          {
            cells: [
              {
                text: "Belum ada item bahan makanan pada lembar nota ini.",
                colSpan: 6,
                italics: true,
                color: "64748B",
              },
            ],
          },
        ]
      : rowsToRender.map((it, idx) => ({
          cells: [
            { text: String(idx + 1), align: AlignmentType.CENTER },
            { text: it.nama || "-", align: AlignmentType.LEFT, bold: true },
            { text: String(it.jumlah || 0), align: AlignmentType.CENTER },
            { text: it.satuan || "-", align: AlignmentType.CENTER },
            { text: formatRupiah(it.hargaSatuan || 0), align: AlignmentType.RIGHT },
            { text: formatRupiah(it.total || 0), bold: true, align: AlignmentType.RIGHT },
          ],
        }))),
    {
      cells: [
        {
          text: "TOTAL BELANJA KESELURUHAN",
          colSpan: 5,
          bold: true,
          align: AlignmentType.RIGHT,
          fill: "ECFDF5",
          color: "065F46",
        },
        {
          text: formatRupiah(summary.totalBelanja),
          bold: true,
          align: AlignmentType.RIGHT,
          fill: "D1FAE5",
          color: "064E3B",
        },
      ],
    },
  ];

  children.push(
    buildAdvancedTable({
      columnPcts: [6, 38, 11, 11, 16, 18],
      rows: notaRows,
      totalWidthTwips: w,
      preferredFontPt: 12,
    })
  );

  const sigCache = await preloadSignatureImages(profile);
  const sig = buildSignatureTable(profile, tanggal || "-", w, sigCache, "nota_pesanan");
  if (sig) children.push(sig);

  return finalizePanelDocument({
    title: `${sheetTitle} (${modeLabel})`,
    description: `Nota Pesanan Logistik ${profile.namaLembaga || ""} - ${tanggal || ""}`,
    footerPrefix: "Nota Pesanan Logistik SISPERMBG",
    children,
    profile,
    kopLines,
    leftLogo,
    rightLogo,
    kopConfig,
    paperSize,
    orientation,
    filenameRaw: `${sheetTitle}_${modeLabel}`,
  });
}

/* ============================================================================
 * 5. PANEL SANDBOX GIZI (CEK GIZI) -> WORD (.DOCX)
 * ========================================================================== */
export interface SandboxGiziWordNutrientRow {
  label: string;
  shortLabel?: string;
  unit: string;
  actual: number;
  target?: number | null;
  targetDisplay?: string;
  percent?: number | null;
  statusLabel?: string;
}

export interface SandboxGiziWordItemRow {
  namaMenu: string;
  namaBahan: string;
  berat: number;
  urt: string;
  nutrientValues?: number[];
}

export interface SandboxGiziWordCategorySection {
  categoryTitle: string;
  menuName: string;
  rujukanLabel: string;
  items: SandboxGiziWordItemRow[];
  nutrients: SandboxGiziWordNutrientRow[];
}

export interface ExportSandboxGiziWordParams extends PanelWordHeaderContext {
  items: SandboxGiziWordItemRow[];
  rujukanLabel: string;
  nutrients: SandboxGiziWordNutrientRow[];
  tanggalLabel?: string;
  documentHeading?: string;
  filenameRawOverride?: string;
  sections?: SandboxGiziWordCategorySection[];
}

export async function generateSandboxGiziDocxBlob(
  params: ExportSandboxGiziWordParams
): Promise<{ blob: Blob; filename: string }> {
  const {
    items,
    rujukanLabel,
    nutrients,
    tanggalLabel,
    documentHeading,
    filenameRawOverride,
    sections,
    profile = {} as SPPGProfile,
    kopLines,
    leftLogo,
    rightLogo,
    kopConfig,
    paperSize = "A4",
    orientation = "landscape",
  } = params;

  const geom = getPaperGeometry(paperSize, orientation, kopLines);
  const w = geom.contentWidthTwips;
  const children: Array<Paragraph | Table> = [];

  const renderTkpiNutritionBlock = (
    blockItems: SandboxGiziWordItemRow[],
    blockNutrients: SandboxGiziWordNutrientRow[],
    blockRujukan: string
  ) => {
    const totalBerat = blockItems.reduce((s, it) => s + (Number(it.berat) || 0), 0);
    const hasMatrix =
      blockNutrients.length > 0 &&
      blockItems.every((it) => Array.isArray(it.nutrientValues) && it.nutrientValues.length === blockNutrients.length);

    if (hasMatrix) {
      const nutrientCount = blockNutrients.length;
      const fixedNoPct = 2.6;
      const fixedNamePct = 15.0;
      const fixedBbPct = 4.4;
      const fixedUrtPct = 5.2;
      const remainingPct = Math.max(40, 100 - (fixedNoPct + fixedNamePct + fixedBbPct + fixedUrtPct));
      const eachNutPct = Number((remainingPct / nutrientCount).toFixed(2));

      const columns = [
        { label: "No", pct: fixedNoPct, align: AlignmentType.CENTER },
        { label: "Nama Bahan (TKPI)", pct: fixedNamePct },
        { label: "BB (g)", pct: fixedBbPct, align: AlignmentType.RIGHT },
        { label: "URT", pct: fixedUrtPct, align: AlignmentType.CENTER },
        ...blockNutrients.map((n) => ({
          label: `${n.shortLabel || n.label}\n(${n.unit})`,
          pct: eachNutPct,
          align: AlignmentType.RIGHT,
        })),
      ];

      const fmtVal = (val: number, unit: string) =>
        unit === "kkal" || unit === "mcg" ? val.toFixed(0) : val.toFixed(1);

      const dataRows =
        blockItems.length === 0
          ? [
              [
                { text: "-", align: AlignmentType.CENTER },
                { text: "Belum ada uraian bahan makanan." },
                { text: "0", align: AlignmentType.RIGHT },
                { text: "-", align: AlignmentType.CENTER },
                ...blockNutrients.map(() => ({ text: "", align: AlignmentType.RIGHT })),
              ],
            ]
          : blockItems.map((it, idx) => [
              { text: String(idx + 1), align: AlignmentType.CENTER },
              { text: it.namaBahan || "-", bold: true },
              { text: String(it.berat || 0), align: AlignmentType.RIGHT },
              { text: it.urt || "-", align: AlignmentType.CENTER },
              ...blockNutrients.map((n, nIdx) => ({
                text: fmtVal(Number(it.nutrientValues?.[nIdx] || 0), n.unit),
                align: AlignmentType.RIGHT,
              })),
            ]);

      const totalRow = [
        { text: "TOTAL / REALISASI", colSpan: 2, bold: true, align: AlignmentType.RIGHT, fill: "ECFDF5", color: "065F46" },
        { text: totalBerat.toFixed(1), bold: true, align: AlignmentType.RIGHT, fill: "ECFDF5", color: "065F46" },
        { text: "", fill: "ECFDF5" },
        ...blockNutrients.map((n) => ({
          text: fmtVal(n.actual, n.unit),
          bold: true,
          align: AlignmentType.RIGHT,
          fill: "ECFDF5",
          color: "065F46",
        })),
      ];

      const rujukanRow = [
        { text: `RUJUKAN (${blockRujukan})`, colSpan: 4, bold: true, align: AlignmentType.RIGHT, fill: "F8FAFC", color: "334155" },
        ...blockNutrients.map((n) => {
          const txt = n.targetDisplay
            ? n.targetDisplay
            : typeof n.target === "number" && n.target > 0
              ? n.target.toFixed(1)
              : "";
          return { text: txt, align: AlignmentType.RIGHT, fill: "F8FAFC", color: "334155" };
        }),
      ];

      const percentRow = [
        { text: "% CAPAIAN", colSpan: 4, bold: true, align: AlignmentType.RIGHT, fill: "F8FAFC", color: "475569" },
        ...blockNutrients.map((n) => {
          const hasTarget = (typeof n.target === "number" && n.target > 0) || Boolean(n.targetDisplay);
          const txt =
            hasTarget && typeof n.percent === "number" && n.percent > 0
              ? `${n.percent.toFixed(0)}%`
              : "";
          return { text: txt, bold: Boolean(txt), align: AlignmentType.RIGHT, fill: "F8FAFC", color: "334155" };
        }),
      ];

      const statusRow = [
        { text: "STATUS", colSpan: 4, bold: true, align: AlignmentType.RIGHT, fill: "F1F5F9", color: "334155" },
        ...blockNutrients.map((n) => {
          const hasTarget = (typeof n.target === "number" && n.target > 0) || Boolean(n.targetDisplay);
          const st = hasTarget ? (n.statusLabel || "").replace(/\s*\([^)]*\)/g, "") : "";
          const isSesuai = st.includes("SESUAI");
          const isLebih = st.includes("LEBIH");
          const isKurang = st.includes("KURANG");
          return {
            text: st,
            bold: Boolean(st),
            align: AlignmentType.CENTER,
            fill: isSesuai ? "ECFDF5" : isLebih ? "FEF2F2" : isKurang ? "FFFBEB" : "F1F5F9",
            color: isSesuai ? "047857" : isLebih ? "B91C1C" : isKurang ? "B45309" : "64748B",
          };
        }),
      ];

      children.push(
        buildPrecisionTable({
          totalWidthTwips: w,
          fontSizePt: orientation === "landscape" ? 7 : 6,
          columns,
          rows: [...dataRows, totalRow, rujukanRow, percentRow, statusRow],
        })
      );
      return;
    }

    // Fallback compact two-table view if matrix values were not provided
    children.push(
      buildPrecisionTable({
        totalWidthTwips: w,
        fontSizePt: 10,
        columns: [
          { label: "No", pct: 7, align: AlignmentType.CENTER },
          { label: "Nama Menu", pct: 28 },
          { label: "Uraian Bahan Makanan (TKPI)", pct: 37 },
          { label: "BB (g)", pct: 14, align: AlignmentType.RIGHT },
          { label: "URT", pct: 14, align: AlignmentType.CENTER },
        ],
        rows:
          blockItems.length === 0
            ? [[{ text: "-", align: AlignmentType.CENTER }, { text: "Belum ada komponen bahan." }, { text: "-" }, { text: "0" }, { text: "-" }]]
            : blockItems.map((it, idx) => [
                { text: String(idx + 1), align: AlignmentType.CENTER },
                { text: it.namaMenu || "-", bold: true },
                { text: it.namaBahan || "-" },
                { text: String(it.berat || 0), align: AlignmentType.RIGHT },
                { text: it.urt || "-", align: AlignmentType.CENTER },
              ]),
        footerRow: [
          { text: "Total Berat Bahan (BB)", colSpan: 3, align: AlignmentType.RIGHT },
          { text: `${totalBerat.toFixed(1)} g`, align: AlignmentType.RIGHT },
          { text: "" },
        ],
      })
    );
    children.push(
      buildPrecisionTable({
        totalWidthTwips: w,
        fontSizePt: 10,
        columns: [
          { label: "No", pct: 7, align: AlignmentType.CENTER },
          { label: "Zat Gizi", pct: 25 },
          { label: "Satuan", pct: 10, align: AlignmentType.CENTER },
          { label: "Realisasi", pct: 15, align: AlignmentType.RIGHT },
          { label: "Target AKG", pct: 15, align: AlignmentType.RIGHT },
          { label: "% Capaian", pct: 12, align: AlignmentType.RIGHT },
          { label: "Status Gizi", pct: 16, align: AlignmentType.CENTER },
        ],
        rows: blockNutrients.map((n, idx) => {
          const hasTarget =
            (typeof n.target === "number" && n.target > 0) || Boolean(n.targetDisplay);
          const statusText = hasTarget ? n.statusLabel || "" : "";
          const targetCellText = n.targetDisplay
            ? n.targetDisplay
            : typeof n.target === "number" && n.target > 0
              ? n.target.toFixed(2)
              : "";
          const percentCellText =
            hasTarget && typeof n.percent === "number" && n.percent > 0
              ? `${n.percent.toFixed(1)}%`
              : "";
          return [
            { text: String(idx + 1), align: AlignmentType.CENTER },
            { text: n.label, bold: true },
            { text: n.unit, align: AlignmentType.CENTER },
            { text: n.actual.toFixed(2), bold: true, align: AlignmentType.RIGHT },
            { text: targetCellText, align: AlignmentType.RIGHT },
            { text: percentCellText, bold: Boolean(percentCellText), align: AlignmentType.RIGHT },
            { text: statusText, bold: Boolean(statusText), align: AlignmentType.CENTER },
          ];
        }),
      })
    );
  };

  if (sections && sections.length > 0) {
    children.push(
      makeSectionBanner(
        documentHeading || "LAPORAN NILAI GIZI PER KATEGORI (FORMAT TABEL TKPI)",
        `${tanggalLabel ? `Tanggal: ${tanggalLabel} • ` : ""}${sections.length} Kategori Food Cost • Kertas ${paperSize} (${orientation === "landscape" ? "Lanskap" : "Potret"})`,
        w
      )
    );
    sections.forEach((sec, sIdx) => {
      children.push(
        makePara(
          `${sIdx + 1}. KATEGORI: ${sec.categoryTitle.toUpperCase()}${sec.menuName ? ` — ${sec.menuName}` : ""}`,
          {
            bold: true,
            sizePt: 11,
            color: "1E293B",
            spaceBefore: sIdx === 0 ? 110 : 180,
            spaceAfter: 20,
          }
        )
      );
      children.push(
        makePara(`Rujukan AKG: ${sec.rujukanLabel}`, {
          sizePt: 9,
          color: "475569",
          spaceBefore: 0,
          spaceAfter: 40,
        })
      );
      renderTkpiNutritionBlock(sec.items, sec.nutrients, sec.rujukanLabel);
    });
  } else {
    children.push(
      makeSectionBanner(
        documentHeading || "ANALISIS NILAI GIZI (FORMAT TABEL TKPI)",
        `${tanggalLabel ? `Tanggal: ${tanggalLabel} • ` : ""}Rujukan AKG: ${rujukanLabel} • ${items.length} Komponen Bahan • Kertas ${paperSize} (${orientation === "landscape" ? "Lanskap" : "Potret"})`,
        w
      )
    );
    renderTkpiNutritionBlock(items, nutrients, rujukanLabel);
  }

  const dateToday = tanggalLabel || formatIndonesianDate(new Date().toISOString().slice(0, 10)) || "-";
  const sig = buildSignatureTable(profile, dateToday, w);
  if (sig) children.push(sig);

  return finalizePanelDocument({
    title: documentHeading || `Analisis Sandbox Gizi (${rujukanLabel})`,
    description: `Analisis Kandungan Gizi Mandiri SPPG ${profile.namaLembaga || ""}`,
    footerPrefix: "Sandbox Gizi SISPERMBG",
    children,
    profile,
    kopLines,
    leftLogo,
    rightLogo,
    kopConfig,
    paperSize,
    orientation,
    filenameRaw: filenameRawOverride || `Sandbox_Gizi_${rujukanLabel}`,
  });
}

/* ============================================================================
 * 5B. PANEL FORM SOP -> WORD (.DOCX)
 * ========================================================================== */
export interface FormSopWordOrganoSheet {
  type: "organoleptik";
  lampiranLabel?: string;
  kelompokSasaranLabel?: string;
  planTitle: string;
  dietType: string;
  formattedDate: string;
  signDateText: string;
  signLocationDateLabel?: string;
  kotaText: string;
  namaPemeriksa: string;
  tempatPemeriksaan: string;
  namaTempatPemeriksa: string;
  waktuJam: string;
  zonaWaktu: string;
  kesimpulan: "aman" | "tidak_aman" | "belum";
  rows: Array<{
    namaHidangan: string;
    rasa: string;
    warna: string;
    aroma: string;
    tekstur: string;
    waktuUji: string;
    ket: string;
  }>;
  sigMode: "petugas" | "ttd_profil";
  petugasJabatan: string;
  petugasTtdImage?: string;
  petugasTtdDims?: { height?: number; maxWidth?: number; scale?: number };
}

export interface FormSopWordSampelSheet {
  type: "sampel";
  lampiranLabel?: string;
  kelompokSasaranLabel?: string;
  namaSppgOverride?: string;
  idSppgOverride?: string;
  nomorFullOverride?: string;
  planTitle: string;
  dietType: string;
  nomorPrefix: string;
  activeMonthRoman: string;
  activeMonthName: string;
  activeYear: string;
  rows: Array<{
    tanggalLabel: string;
    pengantaran: string;
    namaPetugas: string;
    namaMakanan: string;
    parafChecked: boolean;
  }>;
  parafTtdImage?: string;
}

export interface FormSopWordPenyimpananSheet {
  type: "penyimpanan";
  kelompokSasaranLabel?: string;
  sppgInfoLabel?: string;
  planTitle: string;
  dietType: string;
  activeMonthName: string;
  activeYear: string;
  rows: Array<{
    kodeIdentitas: string;
    jumlahSampel: string;
    kondisi: "OK" | "NOK" | "";
    namaPenanggungJawab: string;
    masukTanggal: string;
    masukJam: string;
    keluarTanggal: string;
    keluarJam: string;
  }>;
  sigMode: "verifikasi_gambar1" | "kotak_tabel" | "ttd_profil";
  verifikatorPrefix: string;
  verifikatorJabatan: string;
  verifikatorNama: string;
  verifikatorTtdImage?: string;
  verifikatorTtdDims?: { height?: number; maxWidth?: number; scale?: number };
}

export interface FormSopWordSuhuSheet {
  type: "suhu_masak" | "suhu_ompreng";
  bulanLabel?: string;
  kelompokSasaranLabel?: string;
  planTitle: string;
  dietType: string;
  activeMonthName: string;
  activeYear: string;
  groups: Array<{
    tanggalLabel: string;
    parafChecked: boolean;
    rows: Array<{
      namaMakanan: string;
      suhu: string;
    }>;
  }>;
  parafTtdImage?: string;
  sigMode: "pengawas_gizi" | "ttd_profil";
  verifikatorJabatan: string;
  verifikatorNama: string;
  verifikatorTtdImage?: string;
  verifikatorTtdDims?: { height?: number; maxWidth?: number; scale?: number };
}

export interface FormSopWordPemorsianSheet {
  type: "pemorsian";
  lampiranLabel?: string;
  kelompokSasaranLabel?: string;
  planTitle: string;
  dietType: string;
  formattedDate: string;
  signDateText: string;
  namaSppg: string;
  idSppg: string;
  siklusMenu: string;
  pemeriksaPrefix?: string;
  namaPemeriksa: string;
  rows: Array<{
    komponenMenu: string;
    standarGramasi: string;
    sampel1: string;
    sampel2: string;
    sampel3: string;
    rataRata: string;
    keterangan: string;
  }>;
  sigMode: "pengawas_gizi" | "ttd_profil";
  petugasJabatan: string;
  petugasTtdImage?: string;
  petugasTtdDims?: { height?: number; maxWidth?: number; scale?: number };
}

export interface FormSopWordPendinginanSheet {
  type: "pendinginan";
  kelompokSasaranLabel?: string;
  planTitle: string;
  dietType: string;
  targetPmCount?: number;
  formattedDate: string;
  namaSppg: string;
  petugas: string;
  verifikator: string;
  sopReferences?: Array<{ label: string; standard: string }>;
  rows: Array<{
    tahap: string;
    jenisMenu: string;
    namaMenuOlahan: string;
    jumlahProduksi: string;
    mulaiPukul: string;
    mulaiSuhu: string;
    selesaiPukul: string;
    selesaiSuhu: string;
    durasiMenit: string;
    suhuRuang: string;
    keterangan: string;
    parafChecked: boolean;
  }>;
  parafTtdImage?: string;
  sigMode: "tabel_3_kolom" | "ttd_profil";
  juruMasakNama: string;
  juruMasakTtdImage?: string;
  juruMasakTtdDims?: { height?: number; maxWidth?: number; scale?: number };
  ahliGiziNama: string;
  ahliGiziTtdImage?: string;
  ahliGiziTtdDims?: { height?: number; maxWidth?: number; scale?: number };
  kepalaSppgNama: string;
  kepalaSppgTtdImage?: string;
  kepalaSppgTtdDims?: { height?: number; maxWidth?: number; scale?: number };
}

export type FormSopWordSheet =
  | FormSopWordOrganoSheet
  | FormSopWordPemorsianSheet
  | FormSopWordSampelSheet
  | FormSopWordPenyimpananSheet
  | FormSopWordSuhuSheet
  | FormSopWordPendinginanSheet;

export interface ExportFormSopWordParams extends PanelWordHeaderContext {
  sheets: FormSopWordSheet[];
  includeKop: boolean;
  showDigitalTtd: boolean;
  filenameRaw: string;
}

function buildSopMetadataRowsTable(
  entries: Array<{ label: string; value: string; boldValue?: boolean }>,
  totalWidthTwips: number
): Table {
  const w1 = Math.round(totalWidthTwips * 0.27);
  const w2 = Math.round(totalWidthTwips * 0.03);
  const w3 = totalWidthTwips - w1 - w2;
  return new Table({
    width: { size: totalWidthTwips, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    columnWidths: [w1, w2, w3],
    rows: entries.map(
      (item) =>
        new TableRow({
          cantSplit: true,
          children: [
            new TableCell({
              width: { size: w1, type: WidthType.DXA },
              borders: NO_CELL_BORDERS,
              margins: { top: 20, bottom: 20, left: 0, right: 30 },
              children: [makePara(item.label, { sizePt: 10, spaceAfter: 0 })],
            }),
            new TableCell({
              width: { size: w2, type: WidthType.DXA },
              borders: NO_CELL_BORDERS,
              margins: { top: 20, bottom: 20, left: 0, right: 0 },
              children: [makePara(":", { sizePt: 10, align: AlignmentType.CENTER, spaceAfter: 0 })],
            }),
            new TableCell({
              width: { size: w3, type: WidthType.DXA },
              borders: NO_CELL_BORDERS,
              margins: { top: 20, bottom: 20, left: 30, right: 0 },
              children: [
                makePara(item.value || "-", {
                  sizePt: 10,
                  bold: item.boldValue,
                  spaceAfter: 0,
                }),
              ],
            }),
          ],
        })
    ),
  });
}

function buildRightAlignedSignCard(params: {
  totalWidthTwips: number;
  boxed: boolean;
  linesBeforeImg: Array<{ text: string; bold?: boolean }>;
  ttdAsset: LoadedPngAsset;
  ttdDims?: { height?: number; maxWidth?: number; scale?: number };
  nameLine: string;
  lineAfterName?: string;
  textAlign?: (typeof AlignmentType)[keyof typeof AlignmentType];
  underlineName?: boolean;
}): Table {
  const {
    totalWidthTwips,
    boxed,
    linesBeforeImg,
    ttdAsset,
    ttdDims,
    nameLine,
    lineAfterName,
    textAlign = AlignmentType.CENTER,
    underlineName = true,
  } = params;
  const maxLineChars = Math.max(
    nameLine.trim().length,
    (lineAfterName || "").trim().length,
    ...linesBeforeImg.map((l) => l.text.trim().length),
    18
  );
  const desiredBoxW = Math.round(maxLineChars * 126) + (boxed ? 320 : 260);
  const boxW = Math.min(Math.round(totalWidthTwips * 0.62), Math.max(3300, desiredBoxW));
  const spacerW = Math.max(800, totalWidthTwips - boxW);
  const namePt = computeSingleLineFontPt(nameLine, boxW - (boxed ? 200 : 140), 10, 6.5);

  if (boxed) {
    const innerBox = new Table({
      width: { size: boxW, type: WidthType.DXA },
      layout: TableLayoutType.FIXED,
      columnWidths: [boxW],
      rows: [
        new TableRow({
          cantSplit: true,
          children: [
            new TableCell({
              width: { size: boxW, type: WidthType.DXA },
              borders: GRID_CELL_BORDERS,
              margins: { top: 50, bottom: 50, left: 90, right: 90 },
              children: [
                makePara(linesBeforeImg[0]?.text || "Diverifikasi Oleh,", {
                  sizePt: 10,
                  align: AlignmentType.CENTER,
                  spaceAfter: 0,
                }),
              ],
            }),
          ],
        }),
        new TableRow({
          cantSplit: true,
          children: [
            new TableCell({
              width: { size: boxW, type: WidthType.DXA },
              borders: GRID_CELL_BORDERS,
              verticalAlign: VerticalAlign.CENTER,
              margins: { top: 70, bottom: 70, left: 90, right: 90 },
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 20, after: ttdAsset ? 20 : 420 },
                  children: ttdAsset
                    ? [
                        new ImageRun({
                          type: "png",
                          data: ttdAsset.bytes,
                          transformation: computeScaledImageDims(
                            ttdAsset,
                            Math.round((ttdDims?.height || 52) * (ttdDims?.scale || 1) * 0.85),
                            Math.min(140, Math.round((ttdDims?.maxWidth || 170) * 0.85))
                          ),
                        }),
                      ]
                    : [makeTextRun("", { sizePt: 10 })],
                }),
              ],
            }),
          ],
        }),
        new TableRow({
          cantSplit: true,
          children: [
            new TableCell({
              width: { size: boxW, type: WidthType.DXA },
              borders: GRID_CELL_BORDERS,
              margins: { top: 50, bottom: 50, left: 80, right: 80 },
              children: [
                makePara(nameLine, {
                  sizePt: namePt,
                  bold: true,
                  align: AlignmentType.CENTER,
                  spaceAfter: 0,
                }),
              ],
            }),
          ],
        }),
        ...(lineAfterName
          ? [
              new TableRow({
                cantSplit: true,
                children: [
                  new TableCell({
                    width: { size: boxW, type: WidthType.DXA },
                    borders: GRID_CELL_BORDERS,
                    margins: { top: 50, bottom: 50, left: 90, right: 90 },
                    children: [
                      makePara(lineAfterName, {
                        sizePt: 10,
                        bold: true,
                        align: AlignmentType.CENTER,
                        spaceAfter: 0,
                      }),
                    ],
                  }),
                ],
              }),
            ]
          : []),
      ],
    });

    return new Table({
      width: { size: totalWidthTwips, type: WidthType.DXA },
      layout: TableLayoutType.FIXED,
      columnWidths: [spacerW, boxW],
      rows: [
        new TableRow({
          cantSplit: true,
          children: [
            new TableCell({
              width: { size: spacerW, type: WidthType.DXA },
              borders: NO_CELL_BORDERS,
              children: [makePara("", { sizePt: 8, spaceAfter: 0 })],
            }),
            new TableCell({
              width: { size: boxW, type: WidthType.DXA },
              borders: NO_CELL_BORDERS,
              margins: { top: 120, bottom: 20, left: 0, right: 0 },
              children: [innerBox],
            }),
          ],
        }),
      ],
    });
  }

  return new Table({
    width: { size: totalWidthTwips, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    columnWidths: [spacerW, boxW],
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: spacerW, type: WidthType.DXA },
            borders: NO_CELL_BORDERS,
            children: [makePara("", { sizePt: 8, spaceAfter: 0 })],
          }),
          new TableCell({
            width: { size: boxW, type: WidthType.DXA },
            borders: NO_CELL_BORDERS,
            margins: { top: 140, bottom: 20, left: 40, right: 40 },
            children: [
              ...linesBeforeImg.map((ln, lIdx) =>
                makePara(ln.text, {
                  sizePt: 10,
                  bold: ln.bold,
                  align: textAlign,
                  spaceAfter: lIdx === linesBeforeImg.length - 1 ? 30 : 15,
                })
              ),
              new Paragraph({
                alignment: textAlign,
                spacing: { before: 30, after: ttdAsset ? 30 : 420 },
                children: ttdAsset
                  ? [
                      new ImageRun({
                        type: "png",
                        data: ttdAsset.bytes,
                        transformation: computeScaledImageDims(
                          ttdAsset,
                          Math.round((ttdDims?.height || 52) * (ttdDims?.scale || 1) * 0.85),
                          Math.min(140, Math.round((ttdDims?.maxWidth || 170) * 0.85))
                        ),
                      }),
                    ]
                  : [makeTextRun("", { sizePt: 10 })],
              }),
              makePara(nameLine, {
                sizePt: namePt,
                bold: true,
                underline: underlineName,
                align: textAlign,
                spaceAfter: 0,
              }),
            ],
          }),
        ],
      }),
    ],
  });
}

export async function generateFormSopDocxBlob(
  params: ExportFormSopWordParams
): Promise<{ blob: Blob; filename: string }> {
  const {
    sheets,
    includeKop = true,
    showDigitalTtd = true,
    filenameRaw,
    profile = {} as SPPGProfile,
    kopLines,
    leftLogo,
    rightLogo,
    kopConfig,
    paperSize = "A4",
    orientation = "portrait",
  } = params;

  if (!sheets || sheets.length === 0) {
    throw new Error("Belum ada lembar kerja Form SOP yang dipilih untuk dipratinjau.");
  }

  const geom = getPaperGeometry(paperSize, orientation, includeKop ? kopLines : undefined);
  const w = geom.contentWidthTwips;

  // Preload all unique digital signature PNGs when showDigitalTtd is active
  const sigCache: Record<string, LoadedPngAsset> = {};
  if (showDigitalTtd) {
    const ttdCfg = profile?.ttdConfig;
    const candidateUrls = new Set<string>();
    if (ttdCfg?.ttdImageKepala) candidateUrls.add(ttdCfg.ttdImageKepala);
    if (ttdCfg?.ttdImageAhliGizi) candidateUrls.add(ttdCfg.ttdImageAhliGizi);
    if (ttdCfg?.ttdImageAkuntan) candidateUrls.add(ttdCfg.ttdImageAkuntan);
    if (ttdCfg?.ttdImageYayasan) candidateUrls.add(ttdCfg.ttdImageYayasan);
    if (ttdCfg?.ttdImageChef) candidateUrls.add(ttdCfg.ttdImageChef);
    if (ttdCfg?.ttdImageAsistenLapangan) candidateUrls.add(ttdCfg.ttdImageAsistenLapangan);
    sheets.forEach((s) => {
      if (s.type === "organoleptik" && s.petugasTtdImage) candidateUrls.add(s.petugasTtdImage);
      if (s.type === "pemorsian" && s.petugasTtdImage) candidateUrls.add(s.petugasTtdImage);
      if (s.type === "sampel" && s.parafTtdImage) candidateUrls.add(s.parafTtdImage);
      if (s.type === "penyimpanan" && s.verifikatorTtdImage) candidateUrls.add(s.verifikatorTtdImage);
      if (s.type === "suhu_masak" || s.type === "suhu_ompreng") {
        if (s.parafTtdImage) candidateUrls.add(s.parafTtdImage);
        if (s.verifikatorTtdImage) candidateUrls.add(s.verifikatorTtdImage);
      }
      if (s.type === "pendinginan") {
        if (s.parafTtdImage) candidateUrls.add(s.parafTtdImage);
        if (s.juruMasakTtdImage) candidateUrls.add(s.juruMasakTtdImage);
        if (s.ahliGiziTtdImage) candidateUrls.add(s.ahliGiziTtdImage);
        if (s.kepalaSppgTtdImage) candidateUrls.add(s.kepalaSppgTtdImage);
      }
    });
    await Promise.all(
      Array.from(candidateUrls).map(async (url) => {
        sigCache[url] = await loadImagePngWithSize(url, 240);
      })
    );
  }

  const children: Array<Paragraph | Table> = [];

  sheets.forEach((sheet, sheetIdx) => {
    if (sheetIdx > 0) {
      children.push(new Paragraph({ children: [new PageBreak()] }));
    }

    if (sheet.type === "organoleptik") {
      const halfLeft = Math.round(w * 0.35);
      const halfRight = w - halfLeft;
      children.push(
        new Table({
          width: { size: w, type: WidthType.DXA },
          layout: TableLayoutType.FIXED,
          columnWidths: [halfLeft, halfRight],
          rows: [
            new TableRow({
              cantSplit: true,
              children: [
                new TableCell({
                  width: { size: halfLeft, type: WidthType.DXA },
                  borders: NO_CELL_BORDERS,
                  children: [makePara(sheet.lampiranLabel ?? "Lampiran 3.", { bold: true, sizePt: 10, spaceAfter: 0 })],
                }),
                new TableCell({
                  width: { size: halfRight, type: WidthType.DXA },
                  borders: NO_CELL_BORDERS,
                  children: [
                    makePara(
                      sheet.kelompokSasaranLabel ??
                        `KELOMPOK SASARAN: ${(sheet.planTitle || "").toUpperCase()} (${(sheet.dietType || "").toUpperCase()})`,
                      { bold: true, sizePt: 9.5, align: AlignmentType.RIGHT, spaceAfter: 0 }
                    ),
                  ],
                }),
              ],
            }),
          ],
        })
      );

      children.push(
        makePara("CHECKLIST UJI ORGANOLEPTIK", {
          bold: true,
          sizePt: 12,
          align: AlignmentType.CENTER,
          spaceBefore: 40,
          spaceAfter: 100,
        })
      );

      children.push(
        buildSopMetadataRowsTable(
          [
            { label: "Nama Pemeriksa", value: sheet.namaPemeriksa || "-" },
            { label: "Tempat Pemeriksaan", value: sheet.tempatPemeriksaan || "-" },
            { label: "Nama Tempat Pemeriksa", value: sheet.namaTempatPemeriksa || "-" },
            { label: "Hari/Tanggal Pemeriksa", value: sheet.formattedDate || "-", boldValue: true },
            {
              label: "Waktu Pemeriksa",
              value: `${sheet.waktuJam?.trim() ? sheet.waktuJam : "-"} ${sheet.zonaWaktu || "WITA"}`,
            },
          ],
          w
        )
      );

      children.push(makePara("", { sizePt: 6, spaceAfter: 40 }));

      const kesimpulanLabel =
        sheet.kesimpulan === "aman"
          ? "Aman dikonsumsi"
          : sheet.kesimpulan === "tidak_aman"
          ? "Tidak aman dikonsumsi"
          : "Aman/Tidak aman dikonsumsi";

      const organoRows: AdvancedRowSpec[] = [
        {
          isHeader: true,
          cells: [
            { text: "No", rowSpan: 2, fill: "F1F5F9" },
            { text: "Nama Hidangan", rowSpan: 2, fill: "F1F5F9" },
            { text: "Hasil Pemeriksaan\n(diberi skor 1-5)", colSpan: 4, fill: "F1F5F9" },
            {
              text: "Sebelum Pengantaran/\nTiba di Lokasi/\nSebelum Dikonsumsi",
              rowSpan: 2,
              fill: "F1F5F9",
            },
            { text: "Ket", rowSpan: 2, fill: "F1F5F9" },
          ],
        },
        {
          isHeader: true,
          cells: [
            { text: "Rasa", fill: "F1F5F9", bold: false },
            { text: "Warna", fill: "F1F5F9", bold: false },
            { text: "Aroma", fill: "F1F5F9", bold: false },
            { text: "Tekstur", fill: "F1F5F9", bold: false },
          ],
        },
        ...sheet.rows.map((r, rIdx) => ({
          cells: [
            { text: String(rIdx + 1), align: AlignmentType.CENTER },
            { text: r.namaHidangan || "", align: AlignmentType.LEFT },
            { text: r.rasa || "", align: AlignmentType.CENTER, bold: Boolean(r.rasa) },
            { text: r.warna || "", align: AlignmentType.CENTER, bold: Boolean(r.warna) },
            { text: r.aroma || "", align: AlignmentType.CENTER, bold: Boolean(r.aroma) },
            { text: r.tekstur || "", align: AlignmentType.CENTER, bold: Boolean(r.tekstur) },
            { text: r.waktuUji || "", align: AlignmentType.CENTER },
            { text: r.ket || "", align: AlignmentType.CENTER },
          ],
        })),
        {
          cells: [
            { text: "" },
            { text: "Kesimpulan Menu MBG", colSpan: 5, bold: true, align: AlignmentType.CENTER },
            { text: kesimpulanLabel, colSpan: 2, bold: true, align: AlignmentType.CENTER },
          ],
        },
      ];

      children.push(
        buildAdvancedTable({
          columnPcts: [6, 27, 7, 7, 7, 7, 25, 14],
          rows: organoRows,
          totalWidthTwips: w,
          preferredFontPt: 10.5,
          useDarkBorders: true,
        })
      );

      children.push(
        makePara("Catatan :", {
          bold: true,
          sizePt: 9.5,
          spaceBefore: 100,
          spaceAfter: 20,
        })
      );
      children.push(
        makePara(
          "1. Pilih salah satu waktu untuk pengisian hasil pelaksanaan uji organoleptik (Sebelum Pengantaran/Saat Tiba di Lokasi/Sebelum Dikonsumsi)",
          { sizePt: 9, spaceAfter: 15 }
        )
      );
      children.push(
        makePara(
          "2. Form dibawa oleh supir untuk diberikan ke penanggung jawab program MBG dan diambil kembali bersamaan dengan pengambilan ompreng MBG dan dibawa kembali ke SPPG.",
          { sizePt: 9, spaceAfter: 60 }
        )
      );
      children.push(
        makePara("Keterangan Skor :", {
          bold: true,
          underline: true,
          sizePt: 9.5,
          spaceAfter: 20,
        })
      );
      children.push(
        makePara(
          "Sangat Baik : 5   |   BAIK : 4   |   Cukup : 3   |   Kurang : 2   |   Tidak Baik : 1",
          { sizePt: 9, spaceAfter: 80 }
        )
      );

      if (sheet.sigMode === "petugas") {
        const ttdAsset =
          showDigitalTtd && sheet.petugasTtdImage ? sigCache[sheet.petugasTtdImage] ?? null : null;
        children.push(
          buildRightAlignedSignCard({
            totalWidthTwips: w,
            boxed: false,
            linesBeforeImg: [
              {
                text:
                  sheet.signLocationDateLabel ??
                  (sheet.kotaText
                    ? `${sheet.kotaText}, ${sheet.signDateText}`
                    : sheet.signDateText),
              },
              { text: "Mengetahui" },
              { text: "Petugas Pemeriksaan" },
              {
                text:
                  sheet.petugasJabatan && sheet.petugasJabatan !== "Ahli Gizi / SPPI"
                    ? sheet.petugasJabatan
                    : "Pengawas Gizi",
                bold: true,
              },
            ],
            ttdAsset,
            ttdDims: sheet.petugasTtdDims,
            nameLine:
              sheet.namaPemeriksa ||
              profile.namaAhliGizi ||
              "........................................",
            textAlign: AlignmentType.LEFT,
          })
        );
      } else {
        const sig = buildSignatureTable(
          profile,
          sheet.signDateText,
          w,
          showDigitalTtd ? sigCache : undefined,
          "sop_organoleptik"
        );
        if (sig) children.push(sig);
      }
      return;
    }

    if (sheet.type === "pemorsian") {
      const halfLeft = Math.round(w * 0.35);
      const halfRight = w - halfLeft;
      children.push(
        new Table({
          width: { size: w, type: WidthType.DXA },
          layout: TableLayoutType.FIXED,
          columnWidths: [halfLeft, halfRight],
          rows: [
            new TableRow({
              cantSplit: true,
              children: [
                new TableCell({
                  width: { size: halfLeft, type: WidthType.DXA },
                  borders: NO_CELL_BORDERS,
                  children: [makePara(sheet.lampiranLabel ?? "Lampiran 2.", { bold: true, sizePt: 10, spaceAfter: 0 })],
                }),
                new TableCell({
                  width: { size: halfRight, type: WidthType.DXA },
                  borders: NO_CELL_BORDERS,
                  children: [
                    makePara(
                      sheet.kelompokSasaranLabel ??
                        `KELOMPOK SASARAN: ${(sheet.planTitle || "").toUpperCase()} (${(sheet.dietType || "").toUpperCase()})`,
                      { bold: true, sizePt: 9.5, align: AlignmentType.RIGHT, spaceAfter: 0 }
                    ),
                  ],
                }),
              ],
            }),
          ],
        })
      );

      children.push(
        makePara("FORMULIR CHECKLIST PEMORSIAN DAN BERAT PORSI MBG", {
          bold: true,
          sizePt: 12,
          align: AlignmentType.CENTER,
          spaceBefore: 40,
          spaceAfter: 15,
        })
      );
      children.push(
        makePara("Satuan Pelayanan Pemenuhan Gizi (SPPG)", {
          italics: true,
          sizePt: 10,
          align: AlignmentType.CENTER,
          spaceBefore: 0,
          spaceAfter: 100,
        })
      );

      children.push(
        buildSopMetadataRowsTable(
          [
            { label: "Nama SPPG / Lokasi", value: sheet.namaSppg || "-" },
            { label: "ID SPPG", value: sheet.idSppg || "-" },
            { label: "Hari / Tanggal", value: sheet.formattedDate || "-", boldValue: true },
            { label: "Siklus Menu Hari Ini", value: sheet.siklusMenu || "-" },
          ],
          w
        )
      );

      children.push(makePara("", { sizePt: 6, spaceAfter: 40 }));

      const pemorsianRows: AdvancedRowSpec[] = [
        {
          isHeader: true,
          cells: [
            { text: "Komponen Menu", fill: "F1F5F9" },
            { text: "Standar Gramasi\n(gr)", fill: "F1F5F9" },
            { text: "Sampel 1\n(gr)", fill: "F1F5F9" },
            { text: "Sampel 2\n(gr)", fill: "F1F5F9" },
            { text: "Sampel 3\n(gr)", fill: "F1F5F9" },
            { text: "Rata-Rata\n(gr)", fill: "F1F5F9" },
            { text: "Keterangan /\nKesesuaian", fill: "F1F5F9" },
          ],
        },
        ...sheet.rows.map((r) => ({
          cells: [
            { text: r.komponenMenu || "", align: AlignmentType.LEFT },
            { text: r.standarGramasi || "", align: AlignmentType.CENTER },
            { text: r.sampel1 || "", align: AlignmentType.CENTER },
            { text: r.sampel2 || "", align: AlignmentType.CENTER },
            { text: r.sampel3 || "", align: AlignmentType.CENTER },
            { text: r.rataRata || "", align: AlignmentType.CENTER, bold: Boolean(r.rataRata) },
            { text: r.keterangan || "", align: AlignmentType.CENTER },
          ],
        })),
      ];

      children.push(
        buildAdvancedTable({
          columnPcts: [22, 13, 10, 10, 10, 12, 23],
          rows: pemorsianRows,
          totalWidthTwips: w,
          preferredFontPt: 10.5,
          useDarkBorders: true,
        })
      );

      if (sheet.sigMode === "ttd_profil") {
        const sig = buildSignatureTable(
          profile,
          sheet.signDateText,
          w,
          showDigitalTtd ? sigCache : undefined,
          "sop_pemorsian"
        );
        if (sig) children.push(sig);
      } else {
        const ttdAsset =
          showDigitalTtd && sheet.petugasTtdImage ? sigCache[sheet.petugasTtdImage] ?? null : null;
        children.push(
          buildRightAlignedSignCard({
            totalWidthTwips: w,
            boxed: false,
            linesBeforeImg: [
              { text: sheet.pemeriksaPrefix ?? "Yang Memeriksa," },
              {
                text:
                  sheet.petugasJabatan && sheet.petugasJabatan !== "Ahli Gizi / SPPI"
                    ? sheet.petugasJabatan
                    : "Pengawas Gizi",
                bold: true,
              },
            ],
            ttdAsset,
            ttdDims: sheet.petugasTtdDims,
            nameLine:
              sheet.namaPemeriksa ||
              profile.namaAhliGizi ||
              "........................................",
            textAlign: AlignmentType.CENTER,
            underlineName: false,
          })
        );
      }
      return;
    }

    if (sheet.type === "pendinginan") {
      children.push(
        makePara("FORMULIR PENCATATAN SUHU DAN WAKTU PENDINGINAN MAKANAN", {
          bold: true,
          sizePt: 11.5,
          align: AlignmentType.CENTER,
          spaceBefore: 20,
          spaceAfter: 20,
        })
      );
      children.push(
        makePara(
          sheet.kelompokSasaranLabel ??
            `Kelompok Sasaran: ${sheet.planTitle} (${sheet.dietType})${
              sheet.targetPmCount && sheet.targetPmCount > 0
                ? ` · Target Produksi PM: ${sheet.targetPmCount.toLocaleString("id-ID")} Porsi`
                : ""
            }`,
          {
            bold: true,
            sizePt: 9.5,
            color: "334155",
            align: AlignmentType.CENTER,
            spaceAfter: 80,
          }
        )
      );

      const metaCol1 = Math.round(w * 0.19);
      const metaCol2 = w - metaCol1;
      const metaEntries: Array<[string, string, boolean?]> = [
        ["Nama SPPG", sheet.namaSppg || "-"],
        ["Tanggal Produksi", sheet.formattedDate || "-", true],
        ["Petugas", sheet.petugas || "-"],
        ["Verifikator", sheet.verifikator || "-"],
      ];
      children.push(
        new Table({
          width: { size: w, type: WidthType.DXA },
          layout: TableLayoutType.FIXED,
          columnWidths: [metaCol1, metaCol2],
          rows: metaEntries.map(
            ([label, val, isBoldVal]) =>
              new TableRow({
                cantSplit: true,
                children: [
                  new TableCell({
                    width: { size: metaCol1, type: WidthType.DXA },
                    borders: GRID_CELL_BORDERS,
                    verticalAlign: VerticalAlign.CENTER,
                    margins: { top: 45, bottom: 45, left: 90, right: 90 },
                    children: [makePara(label, { bold: true, sizePt: 9.5, spaceAfter: 0 })],
                  }),
                  new TableCell({
                    width: { size: metaCol2, type: WidthType.DXA },
                    borders: GRID_CELL_BORDERS,
                    verticalAlign: VerticalAlign.CENTER,
                    margins: { top: 45, bottom: 45, left: 90, right: 90 },
                    children: [
                      makePara(`:  ${val}`, {
                        bold: Boolean(isBoldVal),
                        sizePt: 9.5,
                        spaceAfter: 0,
                      }),
                    ],
                  }),
                ],
              })
          ),
        })
      );

      children.push(
        new Paragraph({
          spacing: { before: 80, after: 70, line: 230 },
          children: [
            makeTextRun("Petunjuk pengisian:", { bold: true, sizePt: 8.5 }),
            makeTextRun(
              " Catat setiap tahap pengolahan secara terpisah. Satu baris = satu komponen menu dalam satu tahap. Suhu dicatat menggunakan termometer probe yang telah dikalibrasi. “Waktu mulai resting” adalah saat makanan selesai dimasak dan dipindahkan ke wadah resting; “waktu selesai resting” adalah saat komponen siap dilakukan pemorsian.",
              { sizePt: 8.5 }
            ),
          ],
        })
      );

      const colWidths = distributeColumnWidths([4, 5, 9, 15, 8, 6, 7, 6, 7, 8, 6, 12, 7], w);
      const measureCells: AdaptiveCellMeasure[] = [
        { text: "No.", colStart: 0, colSpan: 1, bold: true },
        { text: "Tahap", colStart: 1, colSpan: 1, bold: true },
        { text: "Jenis Menu", colStart: 2, colSpan: 1, bold: true },
        { text: "Nama Menu / Olahan", colStart: 3, colSpan: 1, bold: true },
        { text: "Jumlah Produksi", colStart: 4, colSpan: 1, bold: true },
        { text: "Mulai Resting", colStart: 5, colSpan: 2, bold: true },
        { text: "Pukul", colStart: 5, colSpan: 1, bold: true },
        { text: "Suhu Makanan (°C)", colStart: 6, colSpan: 1, bold: true },
        { text: "Selesai Resting", colStart: 7, colSpan: 2, bold: true },
        { text: "Pukul", colStart: 7, colSpan: 1, bold: true },
        { text: "Suhu Makanan (°C)", colStart: 8, colSpan: 1, bold: true },
        { text: "Total Durasi Resting (menit)", colStart: 9, colSpan: 1, bold: true },
        { text: "Suhu Ruang (°C)", colStart: 10, colSpan: 1, bold: true },
        { text: "Keterangan / Tindakan Koreksi", colStart: 11, colSpan: 1, bold: true },
        { text: "Paraf", colStart: 12, colSpan: 1, bold: true },
      ];
      sheet.rows.forEach((r, rIdx) => {
        measureCells.push(
          { text: String(rIdx + 1), colStart: 0, colSpan: 1 },
          { text: r.tahap, colStart: 1, colSpan: 1 },
          { text: r.jenisMenu, colStart: 2, colSpan: 1 },
          { text: r.namaMenuOlahan, colStart: 3, colSpan: 1 },
          { text: r.jumlahProduksi, colStart: 4, colSpan: 1 },
          { text: r.mulaiPukul, colStart: 5, colSpan: 1 },
          { text: r.mulaiSuhu, colStart: 6, colSpan: 1 },
          { text: r.selesaiPukul, colStart: 7, colSpan: 1 },
          { text: r.selesaiSuhu, colStart: 8, colSpan: 1 },
          { text: r.durasiMenit, colStart: 9, colSpan: 1 },
          { text: r.suhuRuang, colStart: 10, colSpan: 1 },
          { text: r.keterangan, colStart: 11, colSpan: 1 }
        );
      });

      const uniformPt = computeAdaptiveTableFontPt({
        colWidthsTwips: colWidths,
        cells: measureCells,
        preferredPt: 9.5,
      });
      const lineSpacing = Math.round(Math.max(185, uniformPt * 23));
      const padH = Math.max(16, Math.round(uniformPt * 3.0));
      const padV = Math.max(26, Math.round(uniformPt * 4.5));
      const parafAsset =
        showDigitalTtd && sheet.parafTtdImage ? sigCache[sheet.parafTtdImage] ?? null : null;

      const makeHeaderCell = (
        text: string,
        widthTwips: number,
        opts?: { rowSpan?: number; colSpan?: number }
      ) =>
        new TableCell({
          rowSpan: opts?.rowSpan,
          columnSpan: opts?.colSpan,
          width: { size: widthTwips, type: WidthType.DXA },
          borders: GRID_CELL_BORDERS,
          shading: { fill: "D9D9D9", type: ShadingType.CLEAR, color: "auto" },
          verticalAlign: VerticalAlign.CENTER,
          margins: { top: padV + 8, bottom: padV + 8, left: padH, right: padH },
          children: text.split("\n").map(
            (ln) =>
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 0, line: lineSpacing },
                children: [makeTextRun(ln, { bold: true, sizePt: uniformPt, color: "0F172A" })],
              })
          ),
        });

      const hdrRow1 = new TableRow({
        tableHeader: true,
        cantSplit: true,
        children: [
          makeHeaderCell("No.", colWidths[0], { rowSpan: 2 }),
          makeHeaderCell("Tahap", colWidths[1], { rowSpan: 2 }),
          makeHeaderCell("Jenis Menu", colWidths[2], { rowSpan: 2 }),
          makeHeaderCell("Nama Menu / Olahan", colWidths[3], { rowSpan: 2 }),
          makeHeaderCell("Jumlah\nProduksi", colWidths[4], { rowSpan: 2 }),
          makeHeaderCell("Mulai Resting", colWidths[5] + colWidths[6], { colSpan: 2 }),
          makeHeaderCell("Selesai Resting", colWidths[7] + colWidths[8], { colSpan: 2 }),
          makeHeaderCell("Total Durasi\nResting\n(menit)", colWidths[9], { rowSpan: 2 }),
          makeHeaderCell("Suhu\nRuang\n(°C)", colWidths[10], { rowSpan: 2 }),
          makeHeaderCell("Keterangan /\nTindakan Koreksi", colWidths[11], { rowSpan: 2 }),
          makeHeaderCell("Paraf", colWidths[12], { rowSpan: 2 }),
        ],
      });

      const hdrRow2 = new TableRow({
        tableHeader: true,
        cantSplit: true,
        children: [
          makeHeaderCell("Pukul", colWidths[5]),
          makeHeaderCell("Suhu\nMakanan\n(°C)", colWidths[6]),
          makeHeaderCell("Pukul", colWidths[7]),
          makeHeaderCell("Suhu\nMakanan\n(°C)", colWidths[8]),
        ],
      });

      const bodyRows = sheet.rows.map(
        (r, rIdx) =>
          new TableRow({
            cantSplit: true,
            children: [
              [String(rIdx + 1), AlignmentType.CENTER],
              [r.tahap || "", AlignmentType.CENTER],
              [r.jenisMenu || "", AlignmentType.LEFT],
              [r.namaMenuOlahan || "", AlignmentType.LEFT],
              [r.jumlahProduksi || "", AlignmentType.CENTER],
              [r.mulaiPukul || "", AlignmentType.CENTER],
              [r.mulaiSuhu || "", AlignmentType.CENTER],
              [r.selesaiPukul || "", AlignmentType.CENTER],
              [r.selesaiSuhu || "", AlignmentType.CENTER],
              [r.durasiMenit || "", AlignmentType.CENTER],
              [r.suhuRuang || "", AlignmentType.CENTER],
              [r.keterangan || "", AlignmentType.LEFT],
            ].map(([val, align], cIdx) =>
              new TableCell({
                width: { size: colWidths[cIdx], type: WidthType.DXA },
                borders: GRID_CELL_BORDERS,
                verticalAlign: VerticalAlign.CENTER,
                margins: { top: padV, bottom: padV, left: padH, right: padH },
                children: [
                  new Paragraph({
                    alignment: align as (typeof AlignmentType)[keyof typeof AlignmentType],
                    spacing: { before: 0, after: 0, line: lineSpacing },
                    children: [
                      makeTextRun(String(val), {
                        sizePt: uniformPt,
                        bold: cIdx === 9 && Boolean(val),
                        color: "0F172A",
                      }),
                    ],
                  }),
                ],
              })
            ).concat(
              new TableCell({
                width: { size: colWidths[12], type: WidthType.DXA },
                borders: GRID_CELL_BORDERS,
                verticalAlign: VerticalAlign.CENTER,
                margins: { top: padV, bottom: padV, left: padH, right: padH },
                children: [
                  r.parafChecked
                    ? parafAsset
                      ? new Paragraph({
                          alignment: AlignmentType.CENTER,
                          spacing: { before: 8, after: 8 },
                          children: [
                            new ImageRun({
                              type: "png",
                              data: parafAsset.bytes,
                              transformation: computeScaledImageDims(parafAsset, 26, 62),
                            }),
                          ],
                        })
                      : makePara("✓", {
                          bold: true,
                          color: "047857",
                          align: AlignmentType.CENTER,
                          sizePt: uniformPt + 1,
                          spaceAfter: 0,
                        })
                    : makePara("", {
                        align: AlignmentType.CENTER,
                        sizePt: uniformPt,
                        spaceAfter: 0,
                      }),
                ],
              })
            ),
          })
      );

      children.push(
        new Table({
          width: { size: w, type: WidthType.DXA },
          layout: TableLayoutType.FIXED,
          columnWidths: colWidths,
          rows: [hdrRow1, hdrRow2, ...bodyRows],
        })
      );

      children.push(
        new Paragraph({
          spacing: { before: 80, after: 80, line: 230 },
          children: [
            makeTextRun("Catatan penting:", { bold: true, sizePt: 8.5 }),
            makeTextRun(
              " Formulir ini merekam proses per tahap. Nomor tahap harus konsisten dengan identifikasi tahap pada proses memasak, pemorsian, dan pencatatan pengiriman agar keterlacakan (traceability) terjaga.",
              { sizePt: 8.5 }
            ),
          ],
        })
      );

      if (sheet.sopReferences && sheet.sopReferences.length > 0) {
        children.push(
          new Table({
            width: { size: w, type: WidthType.DXA },
            layout: TableLayoutType.FIXED,
            columnWidths: [w],
            rows: [
              new TableRow({
                cantSplit: true,
                children: [
                  new TableCell({
                    width: { size: w, type: WidthType.DXA },
                    borders: GRID_CELL_BORDERS,
                    shading: { fill: "F8FAFC", type: ShadingType.CLEAR, color: "auto" },
                    margins: { top: 60, bottom: 60, left: 100, right: 100 },
                    children: [
                      makePara(
                        "RUJUKAN STANDAR SOP PENDINGINAN MAKANAN (PROGRAM MBG / BGN & PERMENKES JASABOGA)",
                        { bold: true, sizePt: 8, color: "0F172A", spaceAfter: 40 }
                      ),
                      ...sheet.sopReferences.map(
                        (ref) =>
                          new Paragraph({
                            spacing: { before: 0, after: 20, line: 210 },
                            children: [
                              makeTextRun(`${ref.label}: `, { bold: true, sizePt: 8, color: "0F172A" }),
                              makeTextRun(ref.standard, { sizePt: 8, color: "1E293B" }),
                            ],
                          })
                      ),
                    ],
                  }),
                ],
              }),
            ],
          })
        );
        children.push(makePara("", { sizePt: 4, spaceAfter: 60 }));
      }

      if (sheet.sigMode === "ttd_profil") {
        const sig = buildSignatureTable(
          profile,
          sheet.formattedDate,
          w,
          showDigitalTtd ? sigCache : undefined,
          "sop_pendinginan"
        );
        if (sig) children.push(sig);
      } else {
        const sigCols = distributeColumnWidths([33.3, 33.4, 33.3], w);
        const signEntries = [
          {
            role: "Juru Masak",
            name: sheet.juruMasakNama || "........................................",
            ttdUrl: sheet.juruMasakTtdImage,
            dims: sheet.juruMasakTtdDims,
          },
          {
            role: "Ahli Gizi",
            name: sheet.ahliGiziNama || "........................................",
            ttdUrl: sheet.ahliGiziTtdImage,
            dims: sheet.ahliGiziTtdDims,
          },
          {
            role: "Kepala SPPG / Verifikator",
            name: sheet.kepalaSppgNama || "........................................",
            ttdUrl: sheet.kepalaSppgTtdImage,
            dims: sheet.kepalaSppgTtdDims,
          },
        ];
        children.push(
          new Table({
            width: { size: w, type: WidthType.DXA },
            layout: TableLayoutType.FIXED,
            columnWidths: sigCols,
            rows: [
              new TableRow({
                cantSplit: true,
                children: signEntries.map((entry, idx) =>
                  new TableCell({
                    width: { size: sigCols[idx], type: WidthType.DXA },
                    borders: GRID_CELL_BORDERS,
                    shading: { fill: "D9D9D9", type: ShadingType.CLEAR, color: "auto" },
                    verticalAlign: VerticalAlign.CENTER,
                    margins: { top: 60, bottom: 60, left: 80, right: 80 },
                    children: [
                      makePara(entry.role, {
                        bold: true,
                        sizePt: 9.5,
                        align: AlignmentType.CENTER,
                        spaceAfter: 0,
                      }),
                    ],
                  })
                ),
              }),
              new TableRow({
                cantSplit: true,
                children: signEntries.map((entry, idx) => {
                  const asset = showDigitalTtd && entry.ttdUrl ? sigCache[entry.ttdUrl] ?? null : null;
                  const namePt = computeSingleLineFontPt(entry.name, sigCols[idx] - 180, 9.5, 6.5);
                  return new TableCell({
                    width: { size: sigCols[idx], type: WidthType.DXA },
                    borders: GRID_CELL_BORDERS,
                    verticalAlign: VerticalAlign.BOTTOM,
                    margins: { top: 80, bottom: 70, left: 80, right: 80 },
                    children: [
                      new Paragraph({
                        alignment: AlignmentType.CENTER,
                        spacing: { before: 30, after: asset ? 40 : 480 },
                        children: asset
                          ? [
                              new ImageRun({
                                type: "png",
                                data: asset.bytes,
                                transformation: computeScaledImageDims(
                                  asset,
                                  Math.round((entry.dims?.height || 48) * (entry.dims?.scale || 1) * 0.85),
                                  Math.min(130, Math.round((entry.dims?.maxWidth || 160) * 0.85))
                                ),
                              }),
                            ]
                          : [makeTextRun("", { sizePt: 9.5 })],
                      }),
                      makePara(entry.name, {
                        bold: true,
                        underline: true,
                        sizePt: namePt,
                        align: AlignmentType.CENTER,
                        spaceAfter: 15,
                      }),
                      makePara(sheet.formattedDate || "-", {
                        sizePt: 8.5,
                        align: AlignmentType.CENTER,
                        spaceAfter: 0,
                      }),
                    ],
                  });
                }),
              }),
            ],
          })
        );
      }
      return;
    }

    if (sheet.type === "sampel") {
      const halfLeft = Math.round(w * 0.35);
      const halfRight = w - halfLeft;
      children.push(
        new Table({
          width: { size: w, type: WidthType.DXA },
          layout: TableLayoutType.FIXED,
          columnWidths: [halfLeft, halfRight],
          rows: [
            new TableRow({
              cantSplit: true,
              children: [
                new TableCell({
                  width: { size: halfLeft, type: WidthType.DXA },
                  borders: NO_CELL_BORDERS,
                  children: [makePara(sheet.lampiranLabel ?? "Lampiran 2.", { bold: true, sizePt: 10, spaceAfter: 0 })],
                }),
                new TableCell({
                  width: { size: halfRight, type: WidthType.DXA },
                  borders: NO_CELL_BORDERS,
                  children: [
                    makePara(
                      sheet.kelompokSasaranLabel ??
                        `KELOMPOK SASARAN: ${(sheet.planTitle || "").toUpperCase()} (${(sheet.dietType || "").toUpperCase()})`,
                      { bold: true, sizePt: 9.5, align: AlignmentType.RIGHT, spaceAfter: 0 }
                    ),
                  ],
                }),
              ],
            }),
          ],
        })
      );

      children.push(
        makePara("CHECKLIST SAMPEL MAKANAN", {
          bold: true,
          sizePt: 12,
          align: AlignmentType.CENTER,
          spaceBefore: 40,
          spaceAfter: 20,
        })
      );
      children.push(
        makePara(
          sheet.nomorFullOverride ??
            `No : ${sheet.nomorPrefix?.trim() || "....."} / SOP / SM / ${sheet.activeMonthRoman} / ${sheet.activeYear}`,
          {
            sizePt: 10,
            align: AlignmentType.CENTER,
            spaceAfter: 100,
          }
        )
      );

      children.push(
        buildSopMetadataRowsTable(
          [
            { label: "Nama SPPG", value: sheet.namaSppgOverride ?? (profile.namaLembaga || "-"), boldValue: true },
            { label: "ID SPPG", value: sheet.idSppgOverride ?? (profile.idSPPG || "-"), boldValue: true },
            {
              label: "Kelompok Sasaran",
              value: sheet.kelompokSasaranLabel ?? `${sheet.planTitle} (${sheet.dietType})`,
              boldValue: true,
            },
            { label: "Periode (Bulan)", value: sheet.activeMonthName, boldValue: true },
            { label: "Tahun", value: sheet.activeYear, boldValue: true },
          ],
          w
        )
      );

      children.push(makePara("", { sizePt: 6, spaceAfter: 40 }));

      const colWidths = distributeColumnWidths([19, 14, 24, 29, 14], w);
      const measureCells: AdaptiveCellMeasure[] = [
        { text: "Tanggal", colStart: 0, colSpan: 1, bold: true },
        { text: "Pengantaran", colStart: 1, colSpan: 1, bold: true },
        { text: "Nama Petugas", colStart: 2, colSpan: 1, bold: true },
        { text: "Nama Makanan", colStart: 3, colSpan: 1, bold: true },
        { text: "Paraf (Pengawas Gizi/Ka SPPG)", colStart: 4, colSpan: 1, bold: true },
      ];
      sheet.rows.forEach((r) => {
        measureCells.push(
          { text: r.tanggalLabel, colStart: 0, colSpan: 1 },
          { text: r.pengantaran, colStart: 1, colSpan: 1 },
          { text: r.namaPetugas, colStart: 2, colSpan: 1 },
          { text: r.namaMakanan, colStart: 3, colSpan: 1 }
        );
      });
      const uniformPt = computeAdaptiveTableFontPt({
        colWidthsTwips: colWidths,
        cells: measureCells,
        preferredPt: 10,
      });
      const lineSpacing = Math.round(Math.max(195, uniformPt * 24));
      const padH = Math.max(22, Math.round(uniformPt * 4.5));
      const padV = Math.max(32, Math.round(uniformPt * 5.0));
      const parafAsset =
        showDigitalTtd && sheet.parafTtdImage ? sigCache[sheet.parafTtdImage] ?? null : null;

      const sampelHeaderRow = new TableRow({
        tableHeader: true,
        cantSplit: true,
        children: [
          "Tanggal",
          "Pengantaran",
          "Nama Petugas",
          "Nama Makanan",
          "Paraf (Pengawas Gizi/Ka SPPG)",
        ].map(
          (lbl, cIdx) =>
            new TableCell({
              width: { size: colWidths[cIdx], type: WidthType.DXA },
              borders: GRID_CELL_BORDERS,
              shading: { fill: "F1F5F9", type: ShadingType.CLEAR, color: "auto" },
              verticalAlign: VerticalAlign.CENTER,
              margins: { top: padV + 10, bottom: padV + 10, left: padH, right: padH },
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 0, after: 0, line: lineSpacing },
                  children: [makeTextRun(lbl, { bold: true, sizePt: uniformPt, color: "0F172A" })],
                }),
              ],
            })
        ),
      });

      const sampelBodyRows =
        sheet.rows.length === 0
          ? [
              new TableRow({
                cantSplit: true,
                children: colWidths.map(
                  (cw, idx) =>
                    new TableCell({
                      width: { size: cw, type: WidthType.DXA },
                      borders: GRID_CELL_BORDERS,
                      margins: { top: padV, bottom: padV, left: padH, right: padH },
                      children: [
                        makePara(idx === 0 ? "Belum ada tanggal operasional" : "", {
                          sizePt: uniformPt,
                        }),
                      ],
                    })
                ),
              }),
            ]
          : sheet.rows.map(
              (r) =>
                new TableRow({
                  cantSplit: true,
                  children: [
                    new TableCell({
                      width: { size: colWidths[0], type: WidthType.DXA },
                      borders: GRID_CELL_BORDERS,
                      verticalAlign: VerticalAlign.TOP,
                      margins: { top: padV, bottom: padV, left: padH, right: padH },
                      children: [makePara(r.tanggalLabel || "-", { sizePt: uniformPt, spaceAfter: 0 })],
                    }),
                    new TableCell({
                      width: { size: colWidths[1], type: WidthType.DXA },
                      borders: GRID_CELL_BORDERS,
                      verticalAlign: VerticalAlign.TOP,
                      margins: { top: padV, bottom: padV, left: padH, right: padH },
                      children: String(r.pengantaran || "")
                        .split("\n")
                        .map((ln) => makePara(ln, { sizePt: uniformPt, spaceAfter: 0 })),
                    }),
                    new TableCell({
                      width: { size: colWidths[2], type: WidthType.DXA },
                      borders: GRID_CELL_BORDERS,
                      verticalAlign: VerticalAlign.TOP,
                      margins: { top: padV, bottom: padV, left: padH, right: padH },
                      children: String(r.namaPetugas || "")
                        .split("\n")
                        .map((ln) => makePara(ln, { sizePt: uniformPt, spaceAfter: 0 })),
                    }),
                    new TableCell({
                      width: { size: colWidths[3], type: WidthType.DXA },
                      borders: GRID_CELL_BORDERS,
                      verticalAlign: VerticalAlign.TOP,
                      margins: { top: padV, bottom: padV, left: padH, right: padH },
                      children: String(r.namaMakanan || "")
                        .split("\n")
                        .map((ln) => makePara(ln, { sizePt: uniformPt, spaceAfter: 0 })),
                    }),
                    new TableCell({
                      width: { size: colWidths[4], type: WidthType.DXA },
                      borders: GRID_CELL_BORDERS,
                      verticalAlign: VerticalAlign.CENTER,
                      margins: { top: padV, bottom: padV, left: padH, right: padH },
                      children: [
                        r.parafChecked
                          ? parafAsset
                            ? new Paragraph({
                                alignment: AlignmentType.CENTER,
                                spacing: { before: 10, after: 10 },
                                children: [
                                  new ImageRun({
                                    type: "png",
                                    data: parafAsset.bytes,
                                    transformation: computeScaledImageDims(parafAsset, 28, 70),
                                  }),
                                ],
                              })
                            : makePara("✓", {
                                bold: true,
                                color: "047857",
                                align: AlignmentType.CENTER,
                                sizePt: uniformPt + 1,
                                spaceAfter: 0,
                              })
                          : makePara("", { align: AlignmentType.CENTER, sizePt: uniformPt, spaceAfter: 0 }),
                      ],
                    }),
                  ],
                })
            );

      children.push(
        new Table({
          width: { size: w, type: WidthType.DXA },
          layout: TableLayoutType.FIXED,
          columnWidths: colWidths,
          rows: [sampelHeaderRow, ...sampelBodyRows],
        })
      );

      const sig = buildSignatureTable(
        profile,
        `${sheet.activeMonthName} ${sheet.activeYear}`,
        w,
        showDigitalTtd ? sigCache : undefined,
        "sop_sampel"
      );
      if (sig) children.push(sig);
      return;
    }

    if (sheet.type === "suhu_masak" || sheet.type === "suhu_ompreng") {
      const titleText =
        sheet.type === "suhu_masak"
          ? "LAPORAN SUHU MAKANAN MASAK"
          : "LAPORAN SUHU MAKANAN MASUK OMPRENG";

      children.push(
        makePara(titleText, {
          bold: true,
          italics: true,
          sizePt: 12,
          align: AlignmentType.CENTER,
          spaceBefore: 20,
          spaceAfter: 60,
        })
      );

      const sLeft = Math.round(w * 0.45);
      const sRight = w - sLeft;
      children.push(
        new Table({
          width: { size: w, type: WidthType.DXA },
          layout: TableLayoutType.FIXED,
          columnWidths: [sLeft, sRight],
          rows: [
            new TableRow({
              cantSplit: true,
              children: [
                new TableCell({
                  width: { size: sLeft, type: WidthType.DXA },
                  borders: NO_CELL_BORDERS,
                  children: [
                    makePara(
                      sheet.bulanLabel
                        ? `Bulan : ${sheet.bulanLabel}`
                        : `Bulan : ${sheet.activeMonthName} ${sheet.activeYear}`,
                      {
                        sizePt: 10.5,
                        bold: true,
                        spaceAfter: 40,
                      }
                    ),
                  ],
                }),
                new TableCell({
                  width: { size: sRight, type: WidthType.DXA },
                  borders: NO_CELL_BORDERS,
                  children: [
                    makePara(
                      sheet.kelompokSasaranLabel ??
                        `Kelompok Sasaran: ${sheet.planTitle} (${sheet.dietType})`,
                      {
                        bold: true,
                        sizePt: 9.5,
                        color: "334155",
                        align: AlignmentType.RIGHT,
                        spaceAfter: 40,
                      }
                    ),
                  ],
                }),
              ],
            }),
          ],
        })
      );

      const colWidths = distributeColumnWidths([21, 44, 17, 18], w);
      const measureCells: AdaptiveCellMeasure[] = [
        { text: "Tanggal", colStart: 0, colSpan: 1, bold: true },
        { text: "Nama Makanan", colStart: 1, colSpan: 1, bold: true },
        { text: "Suhu Makanan (°C)", colStart: 2, colSpan: 1, bold: true },
        { text: "Paraf", colStart: 3, colSpan: 1, bold: true },
      ];
      sheet.groups.forEach((g) => {
        measureCells.push({ text: g.tanggalLabel, colStart: 0, colSpan: 1 });
        g.rows.forEach((r) => {
          measureCells.push(
            { text: r.namaMakanan, colStart: 1, colSpan: 1 },
            { text: r.suhu, colStart: 2, colSpan: 1 }
          );
        });
      });

      const uniformPt = computeAdaptiveTableFontPt({
        colWidthsTwips: colWidths,
        cells: measureCells,
        preferredPt: 10.5,
      });
      const lineSpacing = Math.round(Math.max(195, uniformPt * 24));
      const padH = Math.max(24, Math.round(uniformPt * 4.5));
      const padV = Math.max(30, Math.round(uniformPt * 5.0));
      const parafAsset =
        showDigitalTtd && sheet.parafTtdImage ? sigCache[sheet.parafTtdImage] ?? null : null;

      const suhuHeaderRow = new TableRow({
        tableHeader: true,
        cantSplit: true,
        children: ["Tanggal", "Nama Makanan", "Suhu Makanan\n(°C)", "Paraf"].map(
          (lbl, cIdx) =>
            new TableCell({
              width: { size: colWidths[cIdx], type: WidthType.DXA },
              borders: GRID_CELL_BORDERS,
              shading: { fill: "D9D9D9", type: ShadingType.CLEAR, color: "auto" },
              verticalAlign: VerticalAlign.CENTER,
              margins: { top: padV + 12, bottom: padV + 12, left: padH, right: padH },
              children: lbl.split("\n").map(
                (ln) =>
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    spacing: { before: 0, after: 0, line: lineSpacing },
                    children: [makeTextRun(ln, { bold: true, sizePt: uniformPt, color: "0F172A" })],
                  })
              ),
            })
        ),
      });

      const suhuBodyRows: TableRow[] = [];
      if (sheet.groups.length === 0) {
        suhuBodyRows.push(
          new TableRow({
            cantSplit: true,
            children: colWidths.map(
              (cw, idx) =>
                new TableCell({
                  width: { size: cw, type: WidthType.DXA },
                  borders: GRID_CELL_BORDERS,
                  margins: { top: padV, bottom: padV, left: padH, right: padH },
                  children: [
                    makePara(idx === 0 ? "Belum ada tanggal operasional" : "", {
                      sizePt: uniformPt,
                    }),
                  ],
                })
            ),
          })
        );
      } else {
        sheet.groups.forEach((grp) => {
          const spanCount = Math.max(1, grp.rows.length);
          const groupRows =
            grp.rows.length > 0 ? grp.rows : [{ namaMakanan: "", suhu: "" }];
          groupRows.forEach((r, rIdx) => {
            const cells: TableCell[] = [];
            if (rIdx === 0) {
              cells.push(
                new TableCell({
                  rowSpan: spanCount > 1 ? spanCount : undefined,
                  width: { size: colWidths[0], type: WidthType.DXA },
                  borders: GRID_CELL_BORDERS,
                  verticalAlign: VerticalAlign.CENTER,
                  margins: { top: padV, bottom: padV, left: padH, right: padH },
                  children: [
                    makePara(grp.tanggalLabel || "-", {
                      sizePt: uniformPt,
                      align: AlignmentType.CENTER,
                      spaceAfter: 0,
                    }),
                  ],
                })
              );
            }
            cells.push(
              new TableCell({
                width: { size: colWidths[1], type: WidthType.DXA },
                borders: GRID_CELL_BORDERS,
                verticalAlign: VerticalAlign.CENTER,
                margins: { top: padV, bottom: padV, left: padH, right: padH },
                children: [
                  makePara(r.namaMakanan || "", {
                    sizePt: uniformPt,
                    align: AlignmentType.LEFT,
                    spaceAfter: 0,
                  }),
                ],
              }),
              new TableCell({
                width: { size: colWidths[2], type: WidthType.DXA },
                borders: GRID_CELL_BORDERS,
                verticalAlign: VerticalAlign.CENTER,
                margins: { top: padV, bottom: padV, left: padH, right: padH },
                children: [
                  makePara(r.suhu || "", {
                    sizePt: uniformPt,
                    align: AlignmentType.CENTER,
                    spaceAfter: 0,
                  }),
                ],
              })
            );
            if (rIdx === 0) {
              cells.push(
                new TableCell({
                  rowSpan: spanCount > 1 ? spanCount : undefined,
                  width: { size: colWidths[3], type: WidthType.DXA },
                  borders: GRID_CELL_BORDERS,
                  verticalAlign: VerticalAlign.CENTER,
                  margins: { top: padV, bottom: padV, left: padH, right: padH },
                  children: [
                    grp.parafChecked
                      ? parafAsset
                        ? new Paragraph({
                            alignment: AlignmentType.CENTER,
                            spacing: { before: 10, after: 10 },
                            children: [
                              new ImageRun({
                                type: "png",
                                data: parafAsset.bytes,
                                transformation: computeScaledImageDims(parafAsset, 36, 85),
                              }),
                            ],
                          })
                        : makePara("✓", {
                            bold: true,
                            color: "047857",
                            align: AlignmentType.CENTER,
                            sizePt: uniformPt + 1,
                            spaceAfter: 0,
                          })
                      : makePara("", {
                          align: AlignmentType.CENTER,
                          sizePt: uniformPt,
                          spaceAfter: 0,
                        }),
                  ],
                })
              );
            }
            suhuBodyRows.push(
              new TableRow({
                cantSplit: true,
                children: cells,
              })
            );
          });
        });
      }

      children.push(
        new Table({
          width: { size: w, type: WidthType.DXA },
          layout: TableLayoutType.FIXED,
          columnWidths: colWidths,
          rows: [suhuHeaderRow, ...suhuBodyRows],
        })
      );

      if (sheet.sigMode === "ttd_profil") {
        const sig = buildSignatureTable(
          profile,
          `${sheet.activeMonthName} ${sheet.activeYear}`,
          w,
          showDigitalTtd ? sigCache : undefined,
          "sop_suhu"
        );
        if (sig) children.push(sig);
      } else {
        const ttdAsset =
          showDigitalTtd && sheet.verifikatorTtdImage
            ? sigCache[sheet.verifikatorTtdImage] ?? null
            : null;
        children.push(
          buildRightAlignedSignCard({
            totalWidthTwips: w,
            boxed: false,
            linesBeforeImg: [
              {
                text:
                  sheet.verifikatorJabatan && sheet.verifikatorJabatan !== "Ahli Gizi / SPPI"
                    ? sheet.verifikatorJabatan
                    : "Pengawas Gizi",
                bold: true,
              },
            ],
            ttdAsset,
            ttdDims: sheet.verifikatorTtdDims,
            nameLine: sheet.verifikatorNama || "........................................",
            textAlign: AlignmentType.LEFT,
            underlineName: false,
          })
        );
      }
      return;
    }

    if (sheet.type !== "penyimpanan") return;

    // 3. FORM PENYIMPANAN SAMPEL MAKANAN (CHILLER)
    children.push(
      makePara("FORM PENYIMPANAN SAMPEL MAKANAN (CHILLER)", {
        bold: true,
        sizePt: 12,
        align: AlignmentType.CENTER,
        spaceBefore: 20,
        spaceAfter: 20,
      })
    );
    children.push(
      makePara(
        sheet.kelompokSasaranLabel ?? `Kelompok Sasaran: ${sheet.planTitle} (${sheet.dietType})`,
        {
          bold: true,
          sizePt: 10,
          color: "334155",
          align: AlignmentType.CENTER,
          spaceAfter: 80,
        }
      )
    );

    const subLeft = Math.round(w * 0.5);
    const subRight = w - subLeft;
    children.push(
      new Table({
        width: { size: w, type: WidthType.DXA },
        layout: TableLayoutType.FIXED,
        columnWidths: [subLeft, subRight],
        rows: [
          new TableRow({
            cantSplit: true,
            children: [
              new TableCell({
                width: { size: subLeft, type: WidthType.DXA },
                borders: NO_CELL_BORDERS,
                children: [
                  makePara(`Bulan: ${sheet.activeMonthName}      Tahun: ${sheet.activeYear}`, {
                    bold: true,
                    italics: true,
                    sizePt: 10.5,
                    spaceAfter: 40,
                  }),
                ],
              }),
              new TableCell({
                width: { size: subRight, type: WidthType.DXA },
                borders: NO_CELL_BORDERS,
                children: [
                  makePara(
                    sheet.sppgInfoLabel ??
                      `${profile.namaLembaga || "-"} · ID SPPG: ${profile.idSPPG || "-"}`,
                    {
                      bold: true,
                      sizePt: 9.5,
                      align: AlignmentType.RIGHT,
                      spaceAfter: 40,
                    }
                  ),
                ],
              }),
            ],
          }),
        ],
      })
    );

    const chillerRows: AdvancedRowSpec[] = [
      {
        isHeader: true,
        cells: [
          { text: "Kode Identitas Makanan", rowSpan: 2, fill: "D9D9D9" },
          { text: "Jumlah\nSampel", rowSpan: 2, fill: "D9D9D9" },
          { text: "Kondisi Sampel", colSpan: 2, fill: "D9D9D9" },
          { text: "Nama Penanggung Jawab", rowSpan: 2, fill: "D9D9D9" },
          { text: "Masuk Chiler", colSpan: 2, fill: "D9D9D9" },
          { text: "Keluar Chiler", colSpan: 2, fill: "D9D9D9" },
        ],
      },
      {
        isHeader: true,
        cells: [
          { text: "OK", fill: "D9D9D9" },
          { text: "NOK", fill: "D9D9D9" },
          { text: "Tanggal", fill: "D9D9D9" },
          { text: "Jam", fill: "D9D9D9" },
          { text: "Tanggal", fill: "D9D9D9" },
          { text: "Jam", fill: "D9D9D9" },
        ],
      },
      ...(sheet.rows.length === 0
        ? [
            {
              cells: [
                { text: "Belum ada data penyimpanan sampel.", colSpan: 9, align: AlignmentType.CENTER },
              ],
            },
          ]
        : sheet.rows.map((r) => ({
            cells: [
              { text: r.kodeIdentitas || "", align: AlignmentType.LEFT },
              { text: r.jumlahSampel || "", align: AlignmentType.CENTER },
              {
                text: r.kondisi === "OK" ? "✓" : "",
                align: AlignmentType.CENTER,
                bold: true,
                color: "047857",
              },
              {
                text: r.kondisi === "NOK" ? "✓" : "",
                align: AlignmentType.CENTER,
                bold: true,
                color: "B91C1C",
              },
              { text: r.namaPenanggungJawab || "", align: AlignmentType.LEFT },
              { text: r.masukTanggal || "", align: AlignmentType.CENTER },
              { text: r.masukJam || "", align: AlignmentType.CENTER },
              { text: r.keluarTanggal || "", align: AlignmentType.CENTER },
              { text: r.keluarJam || "", align: AlignmentType.CENTER },
            ],
          }))),
    ];

    children.push(
      buildAdvancedTable({
        columnPcts: [25, 10, 5, 5, 21, 10, 7, 10, 7],
        rows: chillerRows,
        totalWidthTwips: w,
        preferredFontPt: 10.5,
        useDarkBorders: true,
      })
    );

    if (sheet.sigMode === "ttd_profil") {
      const sig = buildSignatureTable(
        profile,
        `${sheet.activeMonthName} ${sheet.activeYear}`,
        w,
        showDigitalTtd ? sigCache : undefined,
        "sop_chiller"
      );
      if (sig) children.push(sig);
    } else {
      const ttdAsset =
        showDigitalTtd && sheet.verifikatorTtdImage
          ? sigCache[sheet.verifikatorTtdImage] ?? null
          : null;
      const roleLabel =
        sheet.verifikatorJabatan && sheet.verifikatorJabatan !== "Ahli Gizi / SPPI"
          ? sheet.verifikatorJabatan
          : "Pengawas Gizi";
      children.push(
        buildRightAlignedSignCard({
          totalWidthTwips: w,
          boxed: sheet.sigMode === "kotak_tabel",
          linesBeforeImg:
            sheet.sigMode === "kotak_tabel"
              ? [{ text: sheet.verifikatorPrefix || "Diverifikasi Oleh," }]
              : [
                  { text: sheet.verifikatorPrefix || "Disusun oleh," },
                  { text: roleLabel, bold: true },
                ],
          ttdAsset,
          ttdDims: sheet.verifikatorTtdDims,
          nameLine: sheet.verifikatorNama || "........................................",
          lineAfterName: sheet.sigMode === "kotak_tabel" ? roleLabel : undefined,
        })
      );
    }
  });

  return finalizePanelDocument({
    title: "Form SOP Pengisian Operasional SPPG",
    description: `Form SOP SPPG ${profile.namaLembaga || ""} (${sheets.length} lembar kerja)`,
    footerPrefix: "Form SOP SISPERMBG",
    children,
    profile,
    kopLines,
    leftLogo,
    rightLogo,
    kopConfig,
    includeKop,
    paperSize,
    orientation,
    filenameRaw: filenameRaw || "Form_SOP_SPPG",
  });
}

/* ============================================================================
 * 5B. MENU IKSS (NILAI GIZI & FOTO MENU MAKANAN) -> WORD (.DOCX)
 * ========================================================================== */
export interface IkssWordNilaiGiziRow {
  formattedDate: string;
  namaMenu: string;
  energi: string;
  protein: string;
  lemak: string;
  kh: string;
  serat: string;
  jumlahManfaat: number;
}

export interface IkssWordFotoRow {
  hariKe: number;
  namaSppg: string;
  idSppg: string;
  formattedDate: string;
  namaMenu: string;
  caption?: string;
  photoSrc?: string;
}

export interface IkssWordWorksheet {
  displayCategoryTitle: string;
  dailyRows: IkssWordNilaiGiziRow[];
  summary: {
    activeNutriDays: number;
    activePmDays: number;
    totalEnergi: string;
    totalProtein: string;
    totalLemak: string;
    totalKh: string;
    totalSerat: string;
    totalManfaat: number;
    avgEnergi: string;
    avgProtein: string;
    avgLemak: string;
    avgKh: string;
    avgSerat: string;
    avgManfaat: number;
    pctEnergi: number;
    pctProtein: number;
    pctLemak: number;
    pctKh: number;
    pctSerat: number;
  };
  effectiveAkg: {
    label: string;
    energi: number;
    protein: number;
    lemak: number;
    kh: number;
    serat: number;
  };
  fotoRows: IkssWordFotoRow[];
}

export interface ExportIkssWordParams extends PanelWordHeaderContext {
  subView: "nilai_gizi" | "foto_menu";
  includeKop?: boolean;
  periodeLabel: string;
  identity: {
    namaLembaga: string;
    idSPPG: string;
    alamat: string;
    kabKota: string;
    provinsi: string;
    namaAhliGizi: string;
    noHpSPPI: string;
  };
  worksheets: IkssWordWorksheet[];
  filenameRaw?: string;
}

function buildIkssIdentityTable(
  identity: ExportIkssWordParams["identity"],
  periodeLabel: string,
  totalWidthTwips: number
): Table {
  const colWidths = distributeColumnWidths([24, 3, 73], totalWidthTwips);
  const rowsData: Array<{ label: string; value: string }> = [
    { label: "Nama SPPG", value: (identity.namaLembaga || "-").toUpperCase() },
    { label: "ID SPPG", value: (identity.idSPPG || "-").toUpperCase() },
    { label: "Alamat", value: identity.alamat || "-" },
    { label: "Kab/Kota", value: (identity.kabKota || "-").toUpperCase() },
    { label: "Provinsi", value: (identity.provinsi || "-").toUpperCase() },
    { label: "Nama SPPI/AG", value: identity.namaAhliGizi || "-" },
    { label: "Nomor Handphone", value: identity.noHpSPPI || "-" },
    { label: "Periode/Bulan", value: (periodeLabel || "-").toUpperCase() },
  ];

  const fontPt = computeAdaptiveTableFontPt({
    colWidthsTwips: colWidths,
    cells: rowsData.flatMap((r) => [
      { text: r.label, colStart: 0, colSpan: 1, bold: true },
      { text: ":", colStart: 1, colSpan: 1, bold: true },
      { text: r.value, colStart: 2, colSpan: 1, bold: true },
    ]),
    preferredPt: 10.5,
  });

  const makeBoxBorders = (isFirst: boolean, isLast: boolean, colIdx: number) => ({
    top: isFirst ? BORDER_DARK : BORDER_NONE,
    bottom: isLast ? BORDER_DARK : BORDER_NONE,
    left: colIdx === 0 ? BORDER_DARK : BORDER_NONE,
    right: colIdx === 2 ? BORDER_DARK : BORDER_NONE,
  });

  return new Table({
    width: { size: totalWidthTwips, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    columnWidths: colWidths,
    rows: rowsData.map((r, rIdx) => {
      const isFirst = rIdx === 0;
      const isLast = rIdx === rowsData.length - 1;
      const padTop = isFirst ? 55 : 22;
      const padBottom = isLast ? 55 : 22;
      return new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: colWidths[0], type: WidthType.DXA },
            borders: makeBoxBorders(isFirst, isLast, 0),
            margins: { top: padTop, bottom: padBottom, left: 90, right: 30 },
            children: [
              makePara(r.label, {
                bold: true,
                sizePt: fontPt,
                color: "000000",
                spaceAfter: 0,
              }),
            ],
          }),
          new TableCell({
            width: { size: colWidths[1], type: WidthType.DXA },
            borders: makeBoxBorders(isFirst, isLast, 1),
            margins: { top: padTop, bottom: padBottom, left: 20, right: 20 },
            children: [
              makePara(":", {
                bold: true,
                sizePt: fontPt,
                color: "000000",
                align: AlignmentType.CENTER,
                spaceAfter: 0,
              }),
            ],
          }),
          new TableCell({
            width: { size: colWidths[2], type: WidthType.DXA },
            borders: makeBoxBorders(isFirst, isLast, 2),
            margins: { top: padTop, bottom: padBottom, left: 40, right: 90 },
            children: [
              makePara(r.value, {
                bold: true,
                sizePt: fontPt,
                color: "000000",
                spaceAfter: 0,
              }),
            ],
          }),
        ],
      });
    }),
  });
}

export async function generateIkssDocxBlob(
  params: ExportIkssWordParams
): Promise<{ blob: Blob; filename: string }> {
  const {
    subView,
    includeKop = false,
    periodeLabel,
    identity,
    worksheets,
    filenameRaw,
    profile = {} as SPPGProfile,
    kopLines,
    leftLogo,
    rightLogo,
    kopConfig,
    paperSize = "A4",
    orientation = "portrait",
  } = params;

  if (!worksheets || worksheets.length === 0) {
    throw new Error("Belum ada lembar kerja Menu IKSS yang tersedia untuk dipratinjau.");
  }

  const geom = getPaperGeometry(paperSize, orientation, includeKop ? kopLines : undefined);
  const w = geom.contentWidthTwips;

  // Preload digital signature images if IKSS signature is enabled
  const sigCache: Record<string, LoadedPngAsset> = {};
  const ttdCfg = profile?.ttdConfig;
  const ikssTtdEnabled = ttdCfg?.enabledDocs?.ikss !== false;
  if (ikssTtdEnabled && ttdCfg) {
    const candidateUrls = new Set<string>();
    if (ttdCfg.ttdImageKepala) candidateUrls.add(ttdCfg.ttdImageKepala);
    if (ttdCfg.ttdImageAhliGizi) candidateUrls.add(ttdCfg.ttdImageAhliGizi);
    if (ttdCfg.ttdImageAkuntan) candidateUrls.add(ttdCfg.ttdImageAkuntan);
    if (ttdCfg.ttdImageYayasan) candidateUrls.add(ttdCfg.ttdImageYayasan);
    if (ttdCfg.ttdImageChef) candidateUrls.add(ttdCfg.ttdImageChef);
    if (ttdCfg.ttdImageAsistenLapangan) candidateUrls.add(ttdCfg.ttdImageAsistenLapangan);
    await Promise.all(
      Array.from(candidateUrls).map(async (url) => {
        sigCache[url] = await loadImagePngWithSize(url, 240);
      })
    );
  }

  // Preload all unique menu photo thumbnails when exporting Foto Menu
  const photoAssetMap: Record<string, LoadedPngAsset> = {};
  if (subView === "foto_menu") {
    const photoUrls = new Set<string>();
    worksheets.forEach((ws) => {
      ws.fotoRows.forEach((r) => {
        if (r.photoSrc && r.photoSrc.trim()) {
          photoUrls.add(r.photoSrc);
        }
      });
    });
    await Promise.all(
      Array.from(photoUrls).map(async (url) => {
        photoAssetMap[url] = await loadImagePngWithSize(url, 360);
      })
    );
  }

  const children: Array<Paragraph | Table> = [];

  worksheets.forEach((ws, wsIdx) => {
    if (wsIdx > 0) {
      children.push(new Paragraph({ children: [new PageBreak()] }));
    }

    const bannerTitle =
      subView === "nilai_gizi"
        ? `REKAPAN NILAI GIZI ${ws.displayCategoryTitle}`
        : `REKAPAN MENU ${ws.displayCategoryTitle}`;

    children.push(
      makeSectionBanner(
        bannerTitle.toUpperCase(),
        "",
        w,
        "00B050",
        "000000",
        "000000"
      )
    );

    children.push(buildIkssIdentityTable(identity, periodeLabel, w));

    if (subView === "nilai_gizi") {
      const hasNutri = ws.summary.activeNutriDays > 0;
      const makePctCell = (pctVal: number): AdvancedCellSpec => {
        if (!hasNutri) {
          return {
            text: "-",
            fill: "FFFFFF",
            color: "64748B",
            bold: true,
            align: AlignmentType.CENTER,
          };
        }
        const isGood = pctVal >= 90 && pctVal <= 110;
        return {
          text: pctVal > 0 ? `${pctVal}%` : "0%",
          fill: isGood ? "00B050" : "FF0000",
          color: "000000",
          bold: true,
          align: AlignmentType.CENTER,
        };
      };

      const tableRows: AdvancedRowSpec[] = [
        {
          isHeader: true,
          cells: [
            { text: "Hari / Tanggal", rowSpan: 2, fill: "8EA9DB", color: "000000" },
            { text: "Nama Menu", rowSpan: 2, fill: "8EA9DB", color: "000000" },
            {
              text: `Data Nilai Gizi ${ws.displayCategoryTitle}`,
              colSpan: 5,
              fill: "8EA9DB",
              color: "000000",
            },
            { text: "Jumlah\nManfaat", rowSpan: 2, fill: "00B050", color: "000000" },
          ],
        },
        {
          isHeader: true,
          cells: [
            { text: "Energi\n(kkal)", fill: "8EA9DB", color: "000000" },
            { text: "Protein\n(gram)", fill: "8EA9DB", color: "000000" },
            { text: "Lemak\n(gram)", fill: "8EA9DB", color: "000000" },
            { text: "Karbohidrat\n(gram)", fill: "8EA9DB", color: "000000" },
            { text: "Serat\n(gram)", fill: "8EA9DB", color: "000000" },
          ],
        },
        ...ws.dailyRows.map((r) => ({
          cells: [
            { text: r.formattedDate || "-", align: AlignmentType.LEFT, bold: false, color: "000000" },
            { text: r.namaMenu || "-", align: AlignmentType.LEFT, bold: false, color: "000000" },
            { text: r.energi || "-", align: AlignmentType.CENTER, bold: false, color: "000000" },
            { text: r.protein || "-", align: AlignmentType.CENTER, bold: false, color: "000000" },
            { text: r.lemak || "-", align: AlignmentType.CENTER, bold: false, color: "000000" },
            { text: r.kh || "-", align: AlignmentType.CENTER, bold: false, color: "000000" },
            { text: r.serat || "-", align: AlignmentType.CENTER, bold: false, color: "000000" },
            {
              text: String(r.jumlahManfaat ?? 0),
              align: AlignmentType.CENTER,
              bold: false,
              color: "000000",
            },
          ],
        })),
        {
          cells: [
            {
              text: "Total Nilai Gizi",
              colSpan: 2,
              fill: "00B050",
              color: "000000",
              bold: true,
              align: AlignmentType.LEFT,
            },
            { text: ws.summary.totalEnergi, fill: "00B050", color: "000000", bold: true },
            { text: ws.summary.totalProtein, fill: "00B050", color: "000000", bold: true },
            { text: ws.summary.totalLemak, fill: "00B050", color: "000000", bold: true },
            { text: ws.summary.totalKh, fill: "00B050", color: "000000", bold: true },
            { text: ws.summary.totalSerat, fill: "00B050", color: "000000", bold: true },
            { text: String(ws.summary.totalManfaat), fill: "FFFFFF", color: "000000", bold: true },
          ],
        },
        {
          cells: [
            {
              text: "Jumlah Hari",
              colSpan: 2,
              fill: "00B050",
              color: "000000",
              bold: true,
              align: AlignmentType.LEFT,
            },
            { text: `${ws.summary.activeNutriDays} Hari`, fill: "00B050", color: "000000", bold: true },
            { text: `${ws.summary.activeNutriDays} Hari`, fill: "00B050", color: "000000", bold: true },
            { text: `${ws.summary.activeNutriDays} Hari`, fill: "00B050", color: "000000", bold: true },
            { text: `${ws.summary.activeNutriDays} Hari`, fill: "00B050", color: "000000", bold: true },
            { text: `${ws.summary.activeNutriDays} Hari`, fill: "00B050", color: "000000", bold: true },
            { text: `${ws.summary.activePmDays} Hari`, fill: "00B050", color: "000000", bold: true },
          ],
        },
        {
          cells: [
            {
              text: "Nilai Rata-Rata",
              colSpan: 2,
              fill: "FFFF00",
              color: "000000",
              bold: true,
              align: AlignmentType.LEFT,
            },
            { text: ws.summary.avgEnergi, fill: "FFFF00", color: "000000", bold: true },
            { text: ws.summary.avgProtein, fill: "FFFF00", color: "000000", bold: true },
            { text: ws.summary.avgLemak, fill: "FFFF00", color: "000000", bold: true },
            { text: ws.summary.avgKh, fill: "FFFF00", color: "000000", bold: true },
            { text: ws.summary.avgSerat, fill: "FFFF00", color: "000000", bold: true },
            {
              text: `${ws.summary.avgManfaat} Orang`,
              rowSpan: 3,
              fill: "FFFF00",
              color: "000000",
              bold: true,
            },
          ],
        },
        {
          cells: [
            {
              text: ws.effectiveAkg.label,
              colSpan: 2,
              fill: "00B050",
              color: "000000",
              bold: true,
              align: AlignmentType.LEFT,
            },
            { text: String(ws.effectiveAkg.energi), fill: "00B050", color: "000000", bold: true },
            { text: String(ws.effectiveAkg.protein), fill: "00B050", color: "000000", bold: true },
            { text: String(ws.effectiveAkg.lemak), fill: "00B050", color: "000000", bold: true },
            { text: String(ws.effectiveAkg.kh), fill: "00B050", color: "000000", bold: true },
            { text: String(ws.effectiveAkg.serat), fill: "00B050", color: "000000", bold: true },
          ],
        },
        {
          cells: [
            {
              text: "% Kebutuhan 90-110%",
              colSpan: 2,
              fill: "00B050",
              color: "000000",
              bold: true,
              align: AlignmentType.LEFT,
            },
            makePctCell(ws.summary.pctEnergi),
            makePctCell(ws.summary.pctProtein),
            makePctCell(ws.summary.pctLemak),
            makePctCell(ws.summary.pctKh),
            makePctCell(ws.summary.pctSerat),
          ],
        },
      ];

      children.push(
        buildAdvancedTable({
          columnPcts: [16, 26, 9, 9, 9, 10, 9, 12],
          rows: tableRows,
          totalWidthTwips: w,
          preferredFontPt: 10.5,
          useDarkBorders: true,
        })
      );
    } else {
      // SUB-VIEW B: FOTO MENU MAKANAN
      const colWidths = distributeColumnWidths([6, 20, 10, 15, 25, 24], w);
      const measureCells: AdaptiveCellMeasure[] = [
        { text: "Hari Ke", colStart: 0, colSpan: 1, bold: true },
        { text: "IDENTITAS SPPG", colStart: 1, colSpan: 2, bold: true },
        { text: "Nama SPPG", colStart: 1, colSpan: 1, bold: true },
        { text: "ID SPPG", colStart: 2, colSpan: 1, bold: true },
        { text: "Hari / Tanggal", colStart: 3, colSpan: 1, bold: true },
        { text: "Nama Menu", colStart: 4, colSpan: 1, bold: true },
        { text: "FOTO MENU", colStart: 5, colSpan: 1, bold: true },
      ];
      ws.fotoRows.forEach((r) => {
        measureCells.push(
          { text: String(r.hariKe), colStart: 0, colSpan: 1 },
          { text: r.namaSppg || "-", colStart: 1, colSpan: 1 },
          { text: r.idSppg || "-", colStart: 2, colSpan: 1 },
          { text: r.formattedDate || "-", colStart: 3, colSpan: 1 },
          { text: r.namaMenu || "-", colStart: 4, colSpan: 1 }
        );
      });

      const uniformPt = computeAdaptiveTableFontPt({
        colWidthsTwips: colWidths,
        cells: measureCells,
        preferredPt: 10.5,
      });
      const padH = Math.max(24, Math.round(uniformPt * 4.5));
      const padV = Math.max(36, Math.round(uniformPt * 5.0));
      const lineSpacing = Math.round(Math.max(195, uniformPt * 24));

      const fotoHeaderRow1 = new TableRow({
        tableHeader: true,
        cantSplit: true,
        children: [
          new TableCell({
            rowSpan: 2,
            width: { size: colWidths[0], type: WidthType.DXA },
            shading: { fill: "E54D3D", type: ShadingType.CLEAR, color: "auto" },
            borders: GRID_CELL_BORDERS,
            verticalAlign: VerticalAlign.CENTER,
            margins: { top: padV, bottom: padV, left: padH, right: padH },
            children: [
              makePara("Hari", { bold: true, sizePt: uniformPt, color: "000000", align: AlignmentType.CENTER, spaceAfter: 0 }),
              makePara("Ke", { bold: true, sizePt: uniformPt, color: "000000", align: AlignmentType.CENTER, spaceAfter: 0 }),
            ],
          }),
          new TableCell({
            columnSpan: 2,
            width: { size: colWidths[1] + colWidths[2], type: WidthType.DXA },
            shading: { fill: "E54D3D", type: ShadingType.CLEAR, color: "auto" },
            borders: GRID_CELL_BORDERS,
            verticalAlign: VerticalAlign.CENTER,
            margins: { top: padV, bottom: padV, left: padH, right: padH },
            children: [
              makePara("IDENTITAS SPPG", {
                bold: true,
                sizePt: uniformPt,
                color: "000000",
                align: AlignmentType.CENTER,
                spaceAfter: 0,
              }),
            ],
          }),
          new TableCell({
            rowSpan: 2,
            width: { size: colWidths[3], type: WidthType.DXA },
            shading: { fill: "8EA9DB", type: ShadingType.CLEAR, color: "auto" },
            borders: GRID_CELL_BORDERS,
            verticalAlign: VerticalAlign.CENTER,
            margins: { top: padV, bottom: padV, left: padH, right: padH },
            children: [
              makePara("Hari / Tanggal", {
                bold: true,
                sizePt: uniformPt,
                color: "000000",
                align: AlignmentType.CENTER,
                spaceAfter: 0,
              }),
            ],
          }),
          new TableCell({
            rowSpan: 2,
            width: { size: colWidths[4], type: WidthType.DXA },
            shading: { fill: "8EA9DB", type: ShadingType.CLEAR, color: "auto" },
            borders: GRID_CELL_BORDERS,
            verticalAlign: VerticalAlign.CENTER,
            margins: { top: padV, bottom: padV, left: padH, right: padH },
            children: [
              makePara("Nama Menu", {
                bold: true,
                sizePt: uniformPt,
                color: "000000",
                align: AlignmentType.CENTER,
                spaceAfter: 0,
              }),
            ],
          }),
          new TableCell({
            rowSpan: 2,
            width: { size: colWidths[5], type: WidthType.DXA },
            shading: { fill: "8EA9DB", type: ShadingType.CLEAR, color: "auto" },
            borders: GRID_CELL_BORDERS,
            verticalAlign: VerticalAlign.CENTER,
            margins: { top: padV, bottom: padV, left: padH, right: padH },
            children: [
              makePara("FOTO MENU", {
                bold: true,
                sizePt: uniformPt,
                color: "000000",
                align: AlignmentType.CENTER,
                spaceAfter: 0,
              }),
            ],
          }),
        ],
      });

      const fotoHeaderRow2 = new TableRow({
        tableHeader: true,
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: colWidths[1], type: WidthType.DXA },
            shading: { fill: "E54D3D", type: ShadingType.CLEAR, color: "auto" },
            borders: GRID_CELL_BORDERS,
            verticalAlign: VerticalAlign.CENTER,
            margins: { top: padV, bottom: padV, left: padH, right: padH },
            children: [
              makePara("Nama SPPG", {
                bold: true,
                sizePt: uniformPt,
                color: "000000",
                align: AlignmentType.CENTER,
                spaceAfter: 0,
              }),
            ],
          }),
          new TableCell({
            width: { size: colWidths[2], type: WidthType.DXA },
            shading: { fill: "E54D3D", type: ShadingType.CLEAR, color: "auto" },
            borders: GRID_CELL_BORDERS,
            verticalAlign: VerticalAlign.CENTER,
            margins: { top: padV, bottom: padV, left: padH, right: padH },
            children: [
              makePara("ID SPPG", {
                bold: true,
                sizePt: uniformPt,
                color: "000000",
                align: AlignmentType.CENTER,
                spaceAfter: 0,
              }),
            ],
          }),
        ],
      });

      const maxPhotoWidthPx = Math.max(92, Math.floor((colWidths[5] - padH * 2) / 15) - 6);
      const targetPhotoHeightPx = Math.min(92, Math.round(maxPhotoWidthPx * 0.65));

      const fotoBodyRows = ws.fotoRows.map((r) => {
        const asset = r.photoSrc ? photoAssetMap[r.photoSrc] ?? null : null;
        const menuChildren: Paragraph[] = [
          new Paragraph({
            alignment: AlignmentType.LEFT,
            spacing: { before: 0, after: r.caption?.trim() ? 30 : 0, line: lineSpacing },
            children: [
              makeTextRun(r.namaMenu || "-", {
                sizePt: uniformPt,
                color: "000000",
              }),
            ],
          }),
        ];
        if (r.caption && r.caption.trim()) {
          menuChildren.push(
            new Paragraph({
              alignment: AlignmentType.LEFT,
              spacing: { before: 0, after: 0, line: lineSpacing },
              children: [
                makeTextRun(r.caption.trim(), {
                  italics: true,
                  sizePt: Math.max(7.5, uniformPt - 1),
                  color: "475569",
                }),
              ],
            })
          );
        }

        return new TableRow({
          cantSplit: true,
          children: [
            new TableCell({
              width: { size: colWidths[0], type: WidthType.DXA },
              borders: GRID_CELL_BORDERS,
              verticalAlign: VerticalAlign.CENTER,
              margins: { top: padV, bottom: padV, left: padH, right: padH },
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 0, after: 0, line: lineSpacing },
                  children: [
                    makeTextRun(String(r.hariKe), { sizePt: uniformPt, color: "000000" }),
                  ],
                }),
              ],
            }),
            new TableCell({
              width: { size: colWidths[1], type: WidthType.DXA },
              borders: GRID_CELL_BORDERS,
              verticalAlign: VerticalAlign.CENTER,
              margins: { top: padV, bottom: padV, left: padH, right: padH },
              children: [
                new Paragraph({
                  alignment: AlignmentType.LEFT,
                  spacing: { before: 0, after: 0, line: lineSpacing },
                  children: [
                    makeTextRun((r.namaSppg || "-").toUpperCase(), {
                      sizePt: uniformPt,
                      color: "000000",
                    }),
                  ],
                }),
              ],
            }),
            new TableCell({
              width: { size: colWidths[2], type: WidthType.DXA },
              borders: GRID_CELL_BORDERS,
              verticalAlign: VerticalAlign.CENTER,
              margins: { top: padV, bottom: padV, left: padH, right: padH },
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 0, after: 0, line: lineSpacing },
                  children: [
                    makeTextRun((r.idSppg || "-").toUpperCase(), {
                      sizePt: uniformPt,
                      color: "000000",
                    }),
                  ],
                }),
              ],
            }),
            new TableCell({
              width: { size: colWidths[3], type: WidthType.DXA },
              borders: GRID_CELL_BORDERS,
              verticalAlign: VerticalAlign.CENTER,
              margins: { top: padV, bottom: padV, left: padH, right: padH },
              children: [
                new Paragraph({
                  alignment: AlignmentType.LEFT,
                  spacing: { before: 0, after: 0, line: lineSpacing },
                  children: [
                    makeTextRun(r.formattedDate || "-", {
                      sizePt: uniformPt,
                      color: "000000",
                    }),
                  ],
                }),
              ],
            }),
            new TableCell({
              width: { size: colWidths[4], type: WidthType.DXA },
              borders: GRID_CELL_BORDERS,
              verticalAlign: VerticalAlign.CENTER,
              margins: { top: padV, bottom: padV, left: padH, right: padH },
              children: menuChildren,
            }),
            new TableCell({
              width: { size: colWidths[5], type: WidthType.DXA },
              borders: GRID_CELL_BORDERS,
              verticalAlign: VerticalAlign.CENTER,
              margins: { top: 45, bottom: 45, left: 45, right: 45 },
              children: [
                asset
                  ? new Paragraph({
                      alignment: AlignmentType.CENTER,
                      spacing: { before: 15, after: 15 },
                      children: [
                        new ImageRun({
                          type: "png",
                          data: asset.bytes,
                          transformation: computeScaledImageDims(
                            asset,
                            targetPhotoHeightPx,
                            maxPhotoWidthPx
                          ),
                        }),
                      ],
                    })
                  : makePara("Belum ada foto", {
                      italics: true,
                      sizePt: Math.max(8, uniformPt - 1),
                      color: "64748B",
                      align: AlignmentType.CENTER,
                      spaceAfter: 0,
                    }),
              ],
            }),
          ],
        });
      });

      children.push(
        new Table({
          width: { size: w, type: WidthType.DXA },
          layout: TableLayoutType.FIXED,
          columnWidths: colWidths,
          rows: [fotoHeaderRow1, fotoHeaderRow2, ...fotoBodyRows],
        })
      );
    }

    if (ikssTtdEnabled) {
      const sigDateText = new Date().toLocaleDateString("id-ID", {
        day: "2-digit",
        month: "long",
        year: "numeric",
      });
      const sig = buildSignatureTable(profile, sigDateText, w, sigCache, "ikss");
      if (sig) children.push(sig);
    }
  });

  return finalizePanelDocument({
    title:
      subView === "nilai_gizi"
        ? "Rekapan Nilai Gizi — Menu IKSS"
        : "Rekapan Foto Menu Makanan — Menu IKSS",
    description: `Dokumen Menu IKSS SPPG ${identity.namaLembaga || ""} (${worksheets.length} lembar kerja)`,
    footerPrefix: "Menu IKSS SISPERMBG",
    children,
    profile,
    kopLines,
    leftLogo,
    rightLogo,
    kopConfig,
    includeKop,
    paperSize,
    orientation,
    filenameRaw:
      filenameRaw ||
      (subView === "nilai_gizi" ? "IKSS_Nilai_Gizi" : "IKSS_Foto_Menu"),
  });
}

/* ============================================================================
 * 6. ARCHIVE BUNDLE -> WORD (.DOCX) (KEPT & UPGRADED WITH ADAPTIVE 12PT)
 * ========================================================================== */
function buildArchiveFoodCostWordTables(params: {
  fc: SevenFolderArchiveBundle["days"][number]["foodCosts"][number];
  tableIndexStart: number;
  contentWidthTwips: number;
}): { nodes: Array<Paragraph | Table>; nextIndex: number } {
  const { fc, tableIndexStart, contentWidthTwips } = params;
  const nodes: Array<Paragraph | Table> = [];
  let tIdx = tableIndexStart;

  const FC_COL_PCTS = [
    5.4, 5.8, 9.8, 3.6, 3.5, 3.7, 3.7, 3.7, 3.5, 3.5, 3.5, 3.6, 4.1, 4.2, 4.1, 3.9, 3.9, 4.3, 4.7, 7.2, 10.3,
  ];
  const planningMode = fc.planningMode || "with_bumbu_10";
  const activeBumbuPct = fc.bumbuPct ?? 10;
  const headerPotong = fc.headerPotong || "Potong";
  const headerEkor = fc.headerEkor || "Ekor";

  const subTables: Array<{
    porsi: "kecil" | "besar";
    label: string;
    pmCount: number;
    targetPrice: number;
    costPerPorsi: number;
    totalBahanCost: number;
    bumbuCost: number;
    subtotalCost: number;
    akgLabel?: string;
    akgTargets?: { energi: number; protein: number; lemak: number; kh: number; serat: number };
    items: typeof fc.bahanBesar;
  }> = [];

  if (fc.pmKecil > 0 || fc.bahanKecil.length > 0) {
    const rawSum = fc.bahanKecil.reduce((s, b) => s + (b.hargaTotal || 0), 0);
    const totalBahan = fc.totalBahanKecil ?? rawSum;
    const bumbu = fc.bumbuKecil ?? (planningMode === "with_bumbu_10" ? Math.round(totalBahan * (activeBumbuPct / 100)) : 0);
    const sub = fc.subtotalKecil ?? (planningMode === "with_bumbu_10" ? totalBahan + bumbu : totalBahan);
    subTables.push({
      porsi: "kecil",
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
    });
  }

  if (fc.pmBesar > 0 || fc.bahanBesar.length > 0) {
    const rawSum = fc.bahanBesar.reduce((s, b) => s + (b.hargaTotal || 0), 0);
    const totalBahan = fc.totalBahanBesar ?? rawSum;
    const bumbu = fc.bumbuBesar ?? (planningMode === "with_bumbu_10" ? Math.round(totalBahan * (activeBumbuPct / 100)) : 0);
    const sub = fc.subtotalBesar ?? (planningMode === "with_bumbu_10" ? totalBahan + bumbu : totalBahan);
    subTables.push({
      porsi: "besar",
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
    });
  }

  subTables.forEach((tbl) => {
    tIdx += 1;
    const isOver = tbl.pmCount > 0 && tbl.costPerPorsi > tbl.targetPrice;
    const kriteria = (fc.kriteriaPm || tbl.label).toUpperCase();
    nodes.push(
      makePara(`${tIdx}. ${tbl.label} (${tbl.label} · ${fc.jenisMenu})`, {
        bold: true,
        sizePt: 11,
        color: "112461",
        spaceBefore: tIdx > 1 ? 100 : 40,
        spaceAfter: 20,
      })
    );
    nodes.push(
      makePara(
        `Menu: ${fc.namaMenu || "-"} | Jumlah: ${tbl.pmCount} PM | Plafon: ${formatRupiah(tbl.targetPrice)}/porsi | Aktual: ${formatRupiah(Math.round(tbl.costPerPorsi))}/porsi${
          isOver ? " (OVER BUDGET)" : ""
        }${tbl.akgLabel ? ` | AKG: ${tbl.akgLabel}` : ""}`,
        { sizePt: 9.5, color: isOver ? "B91C1C" : "334155", spaceAfter: 35 }
      )
    );

    const rows: AdvancedRowSpec[] = [
      {
        isHeader: true,
        cells: [
          { text: "KRITERIA PM", rowSpan: 2, fill: "92D050", color: "000000" },
          { text: "MENU", rowSpan: 2, fill: "92D050", color: "000000" },
          { text: "BAHAN MAKANAN", rowSpan: 2, fill: "92D050", color: "000000" },
          { text: "BERAT\n(BB)", rowSpan: 2, fill: "92D050", color: "000000" },
          { text: "URT", rowSpan: 2, fill: "92D050", color: "000000" },
          { text: "KOMPOSISI ZAT GIZI MAKANAN", colSpan: 5, fill: "76933C", color: "000000" },
          { text: "BDD\n(%)", rowSpan: 2, fill: "92D050", color: "000000" },
          { text: "BK\n(g)", rowSpan: 2, fill: "92D050", color: "000000" },
          { text: "Jumlah\nManfaat", rowSpan: 2, fill: "92D050", color: "000000" },
          { text: "Gram\n(g)", rowSpan: 2, fill: "92D050", color: "000000" },
          { text: "Kg\n(kg)", rowSpan: 2, fill: "92D050", color: "000000" },
          { text: headerPotong, rowSpan: 2, fill: "92D050", color: "000000" },
          { text: headerEkor, rowSpan: 2, fill: "92D050", color: "000000" },
          { text: `Buffer\n(${fc.bufferPct}%)`, rowSpan: 2, fill: "92D050", color: "000000" },
          { text: "Jumlah+\nBuffer", rowSpan: 2, fill: "92D050", color: "000000" },
          { text: "Harga\nSatuan", rowSpan: 2, fill: "92D050", color: "000000" },
          { text: "Harga\nTotal", rowSpan: 2, fill: "92D050", color: "000000" },
        ],
      },
      {
        isHeader: true,
        cells: [
          { text: "ENERGI\n(Kal)", fill: "D8E4BC", color: "000000" },
          { text: "Protein\n(g)", fill: "D8E4BC", color: "000000" },
          { text: "LEMAK\n(g)", fill: "D8E4BC", color: "000000" },
          { text: "KH\n(g)", fill: "D8E4BC", color: "000000" },
          { text: "SERAT\n(g)", fill: "D8E4BC", color: "000000" },
        ],
      },
    ];

    if (!tbl.items || tbl.items.length === 0) {
      rows.push({
        cells: [
          { text: kriteria, bold: true, fill: "E2EFDA" },
          { text: fc.namaMenu || "", bold: true, fill: "F2F2F2" },
          {
            text: "Belum ada komponen bahan makanan yang diinput untuk kategori ini.",
            colSpan: 10,
            italics: true,
            color: "64748B",
          },
          { text: String(tbl.pmCount), bold: true, fill: "FFF2CC" },
          { text: "-", colSpan: 8, color: "64748B" },
        ],
      });
    } else {
      tbl.items.forEach((b, idx) => {
        const rowCells: AdvancedCellSpec[] = [];
        if (idx === 0) {
          rowCells.push({
            text: kriteria,
            rowSpan: tbl.items.length,
            bold: true,
            fill: "E2EFDA",
            color: "0F172A",
          });
          rowCells.push({
            text: fc.namaMenu || "",
            rowSpan: tbl.items.length,
            bold: true,
            fill: "F2F2F2",
            color: "0F172A",
          });
        }
        const en = Number(b.energi) || 0;
        const pr = Number(b.protein) || 0;
        const lm = Number(b.lemak) || 0;
        const kh = Number(b.kh) || 0;
        const sr = Number(b.serat) || 0;
        const bdd = Number(b.bdd ?? 100);
        const bk = Number(b.beratKotor ?? b.beratBB);
        const gram = Number(b.totalKebutuhanGram ?? b.kebutuhanKg * 1000);
        const bufNum = typeof b.buah === "number" ? b.buah : Number(b.buah);

        rowCells.push(
          { text: b.nama || "-", bold: true, align: AlignmentType.CENTER },
          { text: String(b.beratBB ?? 0), bold: true },
          { text: b.urt || "-" },
          { text: en.toFixed(1) },
          { text: pr.toFixed(1) },
          { text: lm.toFixed(1) },
          { text: kh.toFixed(1) },
          { text: sr.toFixed(1) },
          { text: `${bdd}%` },
          { text: bk.toFixed(1), bold: true }
        );
        if (idx === 0) {
          rowCells.push({
            text: String(tbl.pmCount),
            rowSpan: tbl.items.length,
            bold: true,
            fill: "FFF2CC",
            color: "0F172A",
          });
        }
        rowCells.push(
          { text: gram.toFixed(1) },
          { text: b.kebutuhanKg.toFixed(1), bold: true },
          { text: b.potong ? String(b.potong) : "-" },
          { text: b.ekor ? String(b.ekor) : "-" },
          { text: !isNaN(bufNum) && b.buah !== "" && b.buah !== undefined ? bufNum.toFixed(1) : "-" },
          { text: typeof b.jumlahBuffer === "number" && b.jumlahBuffer >= 0 ? b.jumlahBuffer.toFixed(1) : "-", bold: true },
          { text: formatRupiah(b.hargaSatuan), align: AlignmentType.RIGHT },
          { text: formatRupiah(b.hargaTotal), bold: true, align: AlignmentType.RIGHT }
        );
        rows.push({ cells: rowCells });
      });
    }

    const sumEnergi = tbl.items.reduce((s, b) => s + (Number(b.energi) || 0), 0);
    const sumProtein = tbl.items.reduce((s, b) => s + (Number(b.protein) || 0), 0);
    const sumLemak = tbl.items.reduce((s, b) => s + (Number(b.lemak) || 0), 0);
    const sumKH = tbl.items.reduce((s, b) => s + (Number(b.kh) || 0), 0);
    const sumSerat = tbl.items.reduce((s, b) => s + (Number(b.serat) || 0), 0);

    const tEn = tbl.akgTargets?.energi || 0;
    const tPr = tbl.akgTargets?.protein || 0;
    const tLm = tbl.akgTargets?.lemak || 0;
    const tKh = tbl.akgTargets?.kh || 0;
    const tSr = tbl.akgTargets?.serat || 0;

    const pcts = [
      tEn > 0 ? (sumEnergi / tEn) * 100 : 0,
      tPr > 0 ? (sumProtein / tPr) * 100 : 0,
      tLm > 0 ? (sumLemak / tLm) * 100 : 0,
      tKh > 0 ? (sumKH / tKh) * 100 : 0,
      tSr > 0 ? (sumSerat / tSr) * 100 : 0,
    ];
    const tTargets = [tEn, tPr, tLm, tKh, tSr];
    const perPorsiColor = tbl.costPerPorsi > tbl.targetPrice ? "FF0000" : "00B050";

    rows.push({
      cells: [
        { text: "KANDUNGAN GIZI", colSpan: 5, bold: true, fill: "92D050", color: "000000" },
        { text: sumEnergi.toFixed(1), bold: true, fill: "92D050", color: "000000" },
        { text: sumProtein.toFixed(1), bold: true, fill: "92D050", color: "000000" },
        { text: sumLemak.toFixed(1), bold: true, fill: "92D050", color: "000000" },
        { text: sumKH.toFixed(1), bold: true, fill: "92D050", color: "000000" },
        { text: sumSerat.toFixed(1), bold: true, fill: "92D050", color: "000000" },
        { text: "JUMLAH", colSpan: 10, bold: true, align: AlignmentType.RIGHT, fill: "BFBFBF", color: "000000" },
        { text: formatRupiah(tbl.totalBahanCost), bold: true, align: AlignmentType.RIGHT, fill: "BFBFBF", color: "000000" },
      ],
    });

    rows.push({
      cells: [
        {
          text: `KEBUTUHAN RUJUKAN AKG ${tbl.label}`,
          colSpan: 5,
          bold: true,
          fill: "92D050",
          color: "000000",
        },
        ...tTargets.map((tv) => ({
          text: tv > 0 ? tv.toFixed(1) : "-",
          bold: true,
          fill: "92D050",
          color: "000000",
        })),
        ...(planningMode === "all_ingredients"
          ? [
              { text: "HARGA PER PORSI", colSpan: 10, bold: true, align: AlignmentType.RIGHT, fill: "A9D08E", color: "000000" },
              { text: formatRupiah(tbl.costPerPorsi), bold: true, align: AlignmentType.RIGHT, fill: perPorsiColor, color: "000000" },
            ]
          : [
              { text: `BUMBU ${activeBumbuPct}%`, colSpan: 10, bold: true, align: AlignmentType.RIGHT, fill: "FFFF00", color: "000000" },
              { text: formatRupiah(tbl.bumbuCost), bold: true, align: AlignmentType.RIGHT, fill: "FFFF00", color: "000000" },
            ]),
      ],
    });

    rows.push({
      cells: [
        { text: "KEBUTUHAN 90-110%", colSpan: 5, bold: true, fill: "92D050", color: "000000" },
        ...pcts.map((pv, i) => {
          const active = tTargets[i] > 0 && !isNaN(pv) && isFinite(pv);
          const isOk = active && pv >= 90 && pv <= 110;
          return {
            text: active ? `${pv.toFixed(0)}%` : "-",
            bold: true,
            fill: active ? (isOk ? "00B050" : "FF0000") : "E2EFDA",
            color: active ? "000000" : "64748B",
          };
        }),
        ...(planningMode === "all_ingredients"
          ? [{ text: "", colSpan: 11, fill: "F8FAFC" }]
          : [
              { text: `JUMLAH+BUMBU ${activeBumbuPct}%`, colSpan: 10, bold: true, align: AlignmentType.RIGHT, fill: "F8CBAD", color: "000000" },
              { text: formatRupiah(tbl.subtotalCost), bold: true, align: AlignmentType.RIGHT, fill: "F8CBAD", color: "000000" },
            ]),
      ],
    });

    if (planningMode === "with_bumbu_10") {
      rows.push({
        cells: [
          { text: "", colSpan: 10, fill: "F8FAFC" },
          { text: "HARGA PER PORSI", colSpan: 10, bold: true, align: AlignmentType.RIGHT, fill: "A9D08E", color: "000000" },
          { text: formatRupiah(tbl.costPerPorsi), bold: true, align: AlignmentType.RIGHT, fill: perPorsiColor, color: "000000" },
        ],
      });
    }

    nodes.push(
      buildAdvancedTable({
        columnPcts: FC_COL_PCTS,
        rows,
        totalWidthTwips: contentWidthTwips,
        preferredFontPt: 11,
      })
    );
  });

  return { nodes, nextIndex: tIdx };
}

export async function generateArchiveDocxBlob(
  params: ExportWordDocxParams
): Promise<{ blob: Blob; filename: string }> {
  const {
    bundle,
    filteredDays,
    selectedFolders,
    startDate,
    endDate,
    profile,
    kopLines,
    leftLogo,
    rightLogo,
    leftLogoCrop,
    rightLogoCrop,
    kopConfig = DEFAULT_UNIFIED_KOP_CONFIG,
    paperSize = "A4",
    orientation = "portrait",
    includeDashboardSummary = false,
    pmSettings,
    documentTitle,
    userEmail,
  } = params;

  const canonicalOrder = STANDARDIZED_ARCHIVE_FOLDERS.map((f) => f.id);
  const orderedFolders = canonicalOrder.filter((id) => selectedFolders.includes(id));
  if (orderedFolders.length === 0) {
    throw new Error("Pilih minimal 1 folder bagian laporan sebelum mengunduh Word (.docx).");
  }

  const stdGeom = getPaperGeometry(paperSize, orientation, kopLines);
  const fcLandscapeGeom = getPaperGeometry(paperSize, "landscape", kopLines);
  const contentWidthTwips = stdGeom.contentWidthTwips;
  const fcContentWidthTwips = fcLandscapeGeom.contentWidthTwips;

  const [leftBytes, rightBytes, sigCache] = await Promise.all([
    loadImageAsPngBytes(leftLogo),
    loadImageAsPngBytes(rightLogo),
    preloadSignatureImages(profile),
  ]);

  const orderedDays = [...filteredDays].sort(
    (a, b) => a.dateStr.localeCompare(b.dateStr) || a.hariKe - b.hariKe
  );

  const normRange = normalizeDateRange(startDate, endDate);
  const rangeLabel = formatArchiveRangeLabel(normRange.start, normRange.end);
  const filteredSavedIkssArchives = filterSavedArchivesByDateRange(
    bundle.savedIkssArchives,
    normRange.start,
    normRange.end
  );
  const filteredSavedSopArchives = filterSavedArchivesByDateRange(
    bundle.savedSopArchives,
    normRange.start,
    normRange.end
  );

  const sections: ISectionOptions[] = [];

  const pushDocSection = (
    geomObj: ReturnType<typeof getPaperGeometry>,
    orient: ArchivePaperOrientation,
    sectionChildren: Array<Paragraph | Table>,
    withHeaderFooter: boolean
  ) => {
    if (sectionChildren.length === 0) return;
    if (!withHeaderFooter) {
      sections.push({
        properties: {
          page: {
            size: {
              width: geomObj.baseWidthTwips,
              height: geomObj.baseHeightTwips,
              orientation:
                orient === "landscape"
                  ? PageOrientation.LANDSCAPE
                  : PageOrientation.PORTRAIT,
            },
            margin: {
              top: 180,
              bottom: 180,
              left: 180,
              right: 180,
              header: 0,
              footer: 0,
            },
          },
        },
        children: sectionChildren,
      });
      return;
    }

    const secHeader = buildKopHeader({
      kopLines,
      profile,
      leftBytes,
      rightBytes,
      kopConfig,
      totalWidthTwips: geomObj.contentWidthTwips,
    });
    const secFooter = buildDocFooter({
      profile,
      paperSize,
      orientation: orient,
      totalWidthTwips: geomObj.contentWidthTwips,
      labelPrefix: "Arsip Resmi SISPERMBG",
    });
    sections.push({
      properties: {
        page: {
          size: {
            width: geomObj.baseWidthTwips,
            height: geomObj.baseHeightTwips,
            orientation:
              orient === "landscape"
                ? PageOrientation.LANDSCAPE
                : PageOrientation.PORTRAIT,
          },
          margin: {
            top: geomObj.marginTopTwips,
            bottom: geomObj.marginBottomTwips,
            left: geomObj.marginSideTwips,
            right: geomObj.marginSideTwips,
            header: 260,
            footer: 260,
          },
        },
      },
      headers: { default: secHeader },
      footers: { default: secFooter },
      children: sectionChildren,
    });
  };

  // 1. COVER HANDBOOK (Standalone pure poster page without KOP header or summary table)
  if (orderedFolders.includes("cover_handbook")) {
    const coverState = loadStoredHandbookCoverState(profile, userEmail);
    const liveStats = computeLiveHandbookStatsFromBundle(bundle, orderedDays, {
      startDate: normRange.start,
      endDate: normRange.end,
    });
    const resolvedCover = {
      ...coverState,
      periodLabel: formatCoverPeriodLabel(
        normRange.start,
        normRange.end,
        coverState.periodLabel
      ),
    };
    let coverPosterBytes: Uint8Array | null = null;
    try {
      const poster = await renderHandbookPosterToPng({
        state: resolvedCover,
        sectionId: "cover_utama",
        leftLogo,
        rightLogo,
        leftLogoCrop,
        rightLogoCrop,
        orientation,
        stats: liveStats,
      });
      coverPosterBytes = poster.bytes;
    } catch {
      coverPosterBytes = null;
    }

    if (coverPosterBytes) {
      const imgWidthPx = orientation === "landscape" ? 1020 : 720;
      const imgHeightPx = orientation === "landscape" ? 720 : 1018;
      pushDocSection(
        stdGeom,
        orientation,
        [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 0, after: 0 },
            children: [
              new ImageRun({
                data: coverPosterBytes,
                transformation: { width: imgWidthPx, height: imgHeightPx },
                type: "png",
              }),
            ],
          }),
        ],
        false
      );
    } else {
      pushDocSection(
        stdGeom,
        orientation,
        [
          makeSectionBanner(
            resolvedCover.handbookTitle || "HANDBOOK OPERASIONAL SPPG",
            `${resolvedCover.institutionName || profile.namaLembaga || ""} • ${rangeLabel}`,
            contentWidthTwips
          ),
        ],
        false
      );
    }
  }

  let stdChildren: Array<Paragraph | Table> = [];
  const startStdSubSection = () => {
    if (stdChildren.length > 0) {
      stdChildren.push(new Paragraph({ children: [new PageBreak()] }));
    }
  };
  const flushStdSection = () => {
    if (stdChildren.length > 0) {
      pushDocSection(stdGeom, orientation, stdChildren, true);
      stdChildren = [];
    }
  };

  // Optional Dashboard Summary (only if explicitly enabled)
  if (includeDashboardSummary && orderedDays.length > 0) {
    const dashRows = buildDashboardExportRows({ filteredDays: orderedDays, pmSettings });
    const totalPmAll = dashRows.reduce((s, r) => s + r.totalPM, 0);
    const totalRabAll = dashRows.reduce((s, r) => s + r.rabHarian, 0);

    stdChildren.push(
      makeSectionBanner(
        "RINGKASAN DASBOR — ANALISIS KANDUNGAN GIZI VS COST",
        `Total PM Periode: ${totalPmAll.toLocaleString("id-ID")} Porsi • Estimasi Total RAB: ${formatRupiah(
          totalRabAll
        )} • ${rangeLabel}`,
        contentWidthTwips
      )
    );
    stdChildren.push(makePara("", { sizePt: 8, spaceAfter: 60 }));
    stdChildren.push(
      buildPrecisionTable({
        totalWidthTwips: contentWidthTwips,
        fontSizePt: 11,
        columns: [
          { label: "Hari", pct: 5, align: AlignmentType.CENTER },
          { label: "Tanggal", pct: 11 },
          { label: "Nama Menu", pct: 16 },
          { label: "BB (g)", pct: 6, align: AlignmentType.RIGHT },
          { label: "Energi", pct: 6, align: AlignmentType.RIGHT },
          { label: "Prot", pct: 5, align: AlignmentType.RIGHT },
          { label: "Lemak", pct: 5, align: AlignmentType.RIGHT },
          { label: "KH", pct: 5, align: AlignmentType.RIGHT },
          { label: "Serat", pct: 5, align: AlignmentType.RIGHT },
          { label: "Porsi Kecil", pct: 9, align: AlignmentType.RIGHT },
          { label: "Porsi Besar", pct: 9, align: AlignmentType.RIGHT },
          { label: "RAB Harian", pct: 9, align: AlignmentType.RIGHT },
          { label: "Status", pct: 9, align: AlignmentType.CENTER },
        ],
        rows: dashRows.map((r) => [
          { text: `H-${r.dayNum}`, bold: true, color: "4338CA", align: AlignmentType.CENTER },
          { text: formatIndonesianDate(r.dateStr) || r.dateStr },
          { text: r.menuName, bold: true },
          { text: r.beratBersih > 0 ? `${r.beratBersih.toFixed(1)}g` : "-", align: AlignmentType.RIGHT },
          { text: r.energi > 0 ? r.energi.toFixed(0) : "-", align: AlignmentType.RIGHT },
          { text: r.protein > 0 ? `${r.protein.toFixed(1)}g` : "-", align: AlignmentType.RIGHT },
          { text: r.lemak > 0 ? `${r.lemak.toFixed(1)}g` : "-", align: AlignmentType.RIGHT },
          { text: r.kh > 0 ? `${r.kh.toFixed(1)}g` : "-", align: AlignmentType.RIGHT },
          { text: r.serat > 0 ? `${r.serat.toFixed(1)}g` : "-", align: AlignmentType.RIGHT },
          { text: r.costKecil > 0 ? formatRupiah(r.costKecil) : "-", color: "0E7490", align: AlignmentType.RIGHT },
          { text: r.costBesar > 0 ? formatRupiah(r.costBesar) : "-", color: "B45309", align: AlignmentType.RIGHT },
          { text: formatRupiah(r.rabHarian), bold: true, color: "1E1B4B", align: AlignmentType.RIGHT },
          {
            text: r.statusAnggaran,
            bold: r.statusAnggaran !== "N/A",
            align: AlignmentType.CENTER,
            fill:
              r.statusAnggaran === "OVER BUDGET"
                ? "FEF2F2"
                : r.statusAnggaran === "UNDER BUDGET"
                ? "ECFDF5"
                : undefined,
            color:
              r.statusAnggaran === "OVER BUDGET"
                ? "B91C1C"
                : r.statusAnggaran === "UNDER BUDGET"
                ? "047857"
                : "64748B",
          },
        ]),
      })
    );
  }

  for (const folderId of orderedFolders) {
    if (folderId === "cover_handbook") continue;

    // 2. RUJUKAN AKG (NO signature block)
    if (folderId === "rujukan_akg") {
      startStdSubSection();
      stdChildren.push(
        makeSectionBanner(
          "RUJUKAN ANGKA KECUKUPAN GIZI (AKG)",
          `Standar Baku Juknis BGN No. 401.1/2025 & Permenkes RI • 12 Kelompok Sasaran • ${rangeLabel}`,
          contentWidthTwips
        )
      );
      stdChildren.push(makePara("", { sizePt: 6, spaceAfter: 40 }));
      stdChildren.push(
        buildPrecisionTable({
          totalWidthTwips: contentWidthTwips,
          fontSizePt: 11,
          columns: [
            { label: "No", pct: 5, align: AlignmentType.CENTER },
            { label: "Kelompok Sasaran", pct: 27 },
            { label: "Distribusi", pct: 10, align: AlignmentType.CENTER },
            { label: "% AKG", pct: 10, align: AlignmentType.CENTER },
            { label: "Energi (kkal)", pct: 12, align: AlignmentType.CENTER },
            { label: "Protein (g)", pct: 12, align: AlignmentType.CENTER },
            { label: "Lemak (g)", pct: 12, align: AlignmentType.CENTER },
            { label: "Karbohidrat (g)", pct: 12, align: AlignmentType.CENTER },
          ],
          rows: JUKNIS_RUJUKAN_LIST.map((r) => [
            { text: String(r.no), align: AlignmentType.CENTER, bold: true },
            { text: r.kelompok, bold: true },
            { text: r.distribusi, align: AlignmentType.CENTER },
            { text: r.rujukanAkg, align: AlignmentType.CENTER },
            { text: `${r.energiMin} - ${r.energiMax}`, bold: true, align: AlignmentType.CENTER },
            { text: `${r.proteinMin} - ${r.proteinMax}`, align: AlignmentType.CENTER },
            { text: `${r.lemakMin} - ${r.lemakMax}`, align: AlignmentType.CENTER },
            { text: `${r.khMin} - ${r.khMax}`, align: AlignmentType.CENTER },
          ]),
        })
      );
    }

    // 3. PENERIMA MANFAAT (3-col TTD: Asisten Lapangan | Pengawas Gizi | Kepala SPPG)
    if (folderId === "penerima_manfaat") {
      startStdSubSection();
      stdChildren.push(
        makeSectionBanner(
          "PENERIMA MANFAAT (PM)",
          `Seluruh data Tabel 1 (Unit Sekolah/3B/Tenaga Pendidikan/Sampel) & Tabel 2 (Rekapitulasi Sasaran) • ${rangeLabel}`,
          contentWidthTwips
        )
      );

      if (orderedDays.length === 0) {
        stdChildren.push(makePara("Tidak ada data Penerima Manfaat pada rentang tanggal terpilih.", { sizePt: 11, color: "64748B" }));
      } else {
        orderedDays.forEach((day, dIdx) => {
          if (orderedDays.length > 1) {
            stdChildren.push(
              makePara(
                `Tanggal: ${formatIndonesianDate(day.dateStr) || day.dateStr} (Hari Ke-${day.hariKe}) — Total ${day.pm.totalPM} PM`,
                { bold: true, sizePt: 10.5, color: "112461", spaceBefore: dIdx > 0 ? 100 : 60, spaceAfter: 30 }
              )
            );
          }

          if (day.pmUraian.length > 0) {
            stdChildren.push(
              makePara("A. Tabel 1 — Rincian Input Unit (Sekolah, 3B, Pendidik/Tenaga Pendidikan, Sampel)", {
                bold: true,
                sizePt: 10.5,
                spaceBefore: 60,
                spaceAfter: 30,
              })
            );
            stdChildren.push(
              buildPrecisionTable({
                totalWidthTwips: contentWidthTwips,
                fontSizePt: 11,
                columns: [
                  { label: "No", pct: 6, align: AlignmentType.CENTER },
                  { label: "Nama Unit / Sekolah / Desa / Sampel", pct: 48 },
                  { label: "Besar", pct: 9, align: AlignmentType.CENTER },
                  { label: "Kecil", pct: 9, align: AlignmentType.CENTER },
                  { label: "Alergi", pct: 10, align: AlignmentType.CENTER },
                  { label: "Sampel", pct: 9, align: AlignmentType.CENTER },
                  { label: "Total", pct: 9, align: AlignmentType.CENTER },
                ],
                rows: day.pmUraian.map((u, idx) => [
                  { text: String(idx + 1), align: AlignmentType.CENTER },
                  { text: u.nama, bold: true },
                  { text: String(u.porsiBesar), align: AlignmentType.CENTER },
                  { text: String(u.porsiKecil), align: AlignmentType.CENTER },
                  { text: String(u.alergiBesar + u.alergiKecil), align: AlignmentType.CENTER },
                  { text: String(u.sampel), align: AlignmentType.CENTER },
                  { text: String(u.total), bold: true, align: AlignmentType.CENTER },
                ]),
              })
            );
          }

          stdChildren.push(
            makePara("B. Tabel 2 — Rekapitulasi Kelompok Sasaran Penerima Manfaat", {
              bold: true,
              sizePt: 10.5,
              spaceBefore: 80,
              spaceAfter: 30,
            })
          );
          stdChildren.push(
            buildPrecisionTable({
              totalWidthTwips: contentWidthTwips,
              fontSizePt: 11,
              columns: [
                { label: "No", pct: 7, align: AlignmentType.CENTER },
                { label: "Kelompok Sasaran", pct: 45 },
                { label: "Porsi Kecil", pct: 12, align: AlignmentType.CENTER },
                { label: "Porsi Besar", pct: 12, align: AlignmentType.CENTER },
                { label: "Alergi", pct: 12, align: AlignmentType.CENTER },
                { label: "Total PM", pct: 12, align: AlignmentType.CENTER },
              ],
              rows: day.pm.rows.map((r, idx) => [
                { text: String(idx + 1), align: AlignmentType.CENTER },
                { text: r.label },
                { text: String(r.porsiKecil), align: AlignmentType.CENTER },
                { text: String(r.porsiBesar), align: AlignmentType.CENTER },
                { text: String(r.alergiKecil + r.alergiBesar), align: AlignmentType.CENTER },
                { text: String(r.total), bold: true, align: AlignmentType.CENTER },
              ]),
            })
          );
        });
      }
      const sig = buildSignatureTable(profile, rangeLabel, contentWidthTwips, sigCache, "penerima");
      if (sig) stdChildren.push(sig);
    }

    // 4. MASTER MENU (3-col TTD: Cheff/Juru Masak | Pengawas Gizi | Kepala SPPG)
    if (folderId === "master_menu") {
      startStdSubSection();
      stdChildren.push(
        makeSectionBanner(
          "MASTER MENU",
          `Daftar menu harian terisi beserta komponen Karbohidrat, Lauk Hewani, Nabati, Sayur & Buah/Susu • ${rangeLabel}`,
          contentWidthTwips
        )
      );

      const filledDays = orderedDays.filter((d) => d.menus.length > 0);
      if (filledDays.length === 0) {
        stdChildren.push(makePara("Belum ada Master Menu yang terisi pada rentang tanggal terpilih.", { sizePt: 11, color: "64748B" }));
      } else {
        filledDays.forEach((day, dIdx) => {
          if (filledDays.length > 1) {
            stdChildren.push(
              makePara(`${formatIndonesianDate(day.dateStr) || day.dateStr} (Hari Ke-${day.hariKe})`, {
                bold: true,
                sizePt: 10.5,
                color: "112461",
                spaceBefore: dIdx > 0 ? 90 : 50,
                spaceAfter: 30,
              })
            );
          } else {
            stdChildren.push(makePara("", { sizePt: 6, spaceAfter: 30 }));
          }
          stdChildren.push(
            buildPrecisionTable({
              totalWidthTwips: contentWidthTwips,
              fontSizePt: 11,
              columns: [
                { label: "No", pct: 5, align: AlignmentType.CENTER },
                { label: "Paket / Kategori", pct: 18 },
                { label: "Nama Menu", pct: 20 },
                { label: "Pokok", pct: 11 },
                { label: "L. Hewani", pct: 12 },
                { label: "L. Nabati", pct: 12 },
                { label: "Sayur", pct: 11 },
                { label: "Buah / Susu", pct: 11 },
              ],
              rows: day.menus.map((m, idx) => [
                { text: String(idx + 1), align: AlignmentType.CENTER },
                { text: `${m.planTitle} (${m.dietType} • ${m.sasaranLabel})`, bold: true },
                { text: m.namaMenu || "-", bold: true },
                { text: m.karbohidrat || "-" },
                { text: m.laukHewani || "-" },
                { text: m.laukNabati || "-" },
                { text: m.sayur || "-" },
                { text: [m.buah, m.susu].filter(Boolean).join(" / ") || "-" },
              ]),
            })
          );
        });
      }
      const sig = buildSignatureTable(profile, rangeLabel, contentWidthTwips, sigCache, "master_menu");
      if (sig) stdChildren.push(sig);
    }

    // 5. NILAI GIZI (2-col TTD: Pengawas Gizi | <date> Kepala Satuan Pelayanan Pemenuhan Gizi)
    if (folderId === "nilai_gizi") {
      startStdSubSection();
      stdChildren.push(
        makeSectionBanner(
          "NILAI GIZI (SEMUA KATEGORI YANG TELAH DIBUAT)",
          `Analisis kandungan energi, protein, lemak, karbohidrat, dan serat seluruh kategori menu • ${rangeLabel}`,
          contentWidthTwips
        )
      );

      const daysWithGizi = orderedDays.filter((d) => d.nilaiGizi.length > 0);
      if (daysWithGizi.length === 0 && bundle.cekGiziRows.length === 0) {
        stdChildren.push(makePara("Belum ada data Nilai Gizi yang terbentuk pada rentang tanggal terpilih.", { sizePt: 11, color: "64748B" }));
      } else {
        daysWithGizi.forEach((day) => {
          stdChildren.push(
            makePara(`${formatIndonesianDate(day.dateStr) || day.dateStr} (Hari Ke-${day.hariKe})`, {
              bold: true,
              sizePt: 10.5,
              color: "112461",
              spaceBefore: 70,
              spaceAfter: 30,
            })
          );
          stdChildren.push(
            buildPrecisionTable({
              totalWidthTwips: contentWidthTwips,
              fontSizePt: 11,
              columns: [
                { label: "No", pct: 5, align: AlignmentType.CENTER },
                { label: "Kategori Menu / Sasaran", pct: 23 },
                { label: "Porsi", pct: 12 },
                { label: "Nama Menu", pct: 21 },
                { label: "PM", pct: 7, align: AlignmentType.CENTER },
                { label: "Energi (kkal)", pct: 8, align: AlignmentType.RIGHT },
                { label: "Prot (g)", pct: 6, align: AlignmentType.RIGHT },
                { label: "Lmk (g)", pct: 6, align: AlignmentType.RIGHT },
                { label: "KH (g)", pct: 6, align: AlignmentType.RIGHT },
                { label: "Serat (g)", pct: 6, align: AlignmentType.RIGHT },
              ],
              rows: day.nilaiGizi.map((ng, idx) => [
                { text: String(idx + 1), align: AlignmentType.CENTER },
                { text: ng.kategori, bold: true },
                { text: ng.porsi },
                { text: ng.namaMenu },
                { text: String(ng.jumlahPM), align: AlignmentType.CENTER },
                { text: ng.energi.toFixed(1), bold: true, align: AlignmentType.RIGHT },
                { text: ng.protein.toFixed(1), align: AlignmentType.RIGHT },
                { text: ng.lemak.toFixed(1), align: AlignmentType.RIGHT },
                { text: ng.kh.toFixed(1), align: AlignmentType.RIGHT },
                { text: ng.serat.toFixed(1), align: AlignmentType.RIGHT },
              ]),
            })
          );
        });

        if (bundle.cekGiziRows.length > 0) {
          stdChildren.push(
            makePara("Rekap Sandbox Cek Gizi Mandiri", {
              bold: true,
              sizePt: 10.5,
              color: "112461",
              spaceBefore: 80,
              spaceAfter: 30,
            })
          );
          stdChildren.push(
            buildPrecisionTable({
              totalWidthTwips: contentWidthTwips,
              fontSizePt: 11,
              columns: [
                { label: "No", pct: 6, align: AlignmentType.CENTER },
                { label: "Nama Menu (Cek Gizi)", pct: 34 },
                { label: "Bahan", pct: 10, align: AlignmentType.CENTER },
                { label: "Berat (g)", pct: 10, align: AlignmentType.RIGHT },
                { label: "Energi (kkal)", pct: 10, align: AlignmentType.RIGHT },
                { label: "Prot (g)", pct: 8, align: AlignmentType.RIGHT },
                { label: "Lmk (g)", pct: 8, align: AlignmentType.RIGHT },
                { label: "KH (g)", pct: 7, align: AlignmentType.RIGHT },
                { label: "Serat (g)", pct: 7, align: AlignmentType.RIGHT },
              ],
              rows: bundle.cekGiziRows.map((cg, idx) => [
                { text: String(idx + 1), align: AlignmentType.CENTER },
                { text: cg.namaMenu, bold: true },
                { text: String(cg.bahanCount), align: AlignmentType.CENTER },
                { text: cg.beratTotal.toFixed(0), align: AlignmentType.RIGHT },
                { text: cg.energi.toFixed(1), bold: true, align: AlignmentType.RIGHT },
                { text: cg.protein.toFixed(1), align: AlignmentType.RIGHT },
                { text: cg.lemak.toFixed(1), align: AlignmentType.RIGHT },
                { text: cg.kh.toFixed(1), align: AlignmentType.RIGHT },
                { text: cg.serat.toFixed(1), align: AlignmentType.RIGHT },
              ]),
            })
          );
        }
      }
      const sig = buildSignatureTable(profile, rangeLabel, contentWidthTwips, sigCache, "nilai_gizi");
      if (sig) stdChildren.push(sig);
    }

    // 6. FOOD COST (AUTOMATIC LANDSCAPE SECTION + Full 21-column green table + 3-col TTD)
    if (folderId === "food_cost") {
      flushStdSection();
      const fcChildren: Array<Paragraph | Table> = [];
      const daysWithFc = orderedDays.filter((d) => d.foodCosts.length > 0);

      if (daysWithFc.length === 0) {
        fcChildren.push(
          makeSectionBanner(
            "ANALISIS & KALKULATOR FOOD COST SPPG",
            `Rincian kalkulasi bahan makanan, porsi, buffer susut, bumbu, RAB vs Realisasi • ${rangeLabel}`,
            fcContentWidthTwips
          )
        );
        fcChildren.push(makePara("Belum ada data Food Cost pada rentang tanggal terpilih.", { sizePt: 11, color: "64748B", spaceBefore: 60 }));
        const sig = buildSignatureTable(profile, rangeLabel, fcContentWidthTwips, sigCache, "food_cost");
        if (sig) fcChildren.push(sig);
      } else {
        daysWithFc.forEach((day, dIdx) => {
          if (dIdx > 0) {
            fcChildren.push(new Paragraph({ children: [new PageBreak()] }));
          }
          const dayDateStr = formatIndonesianDate(day.dateStr) || day.dateStr;
          const totalPmBesar = day.pm.totalBesar || day.foodCosts.reduce((s, f) => s + f.pmBesar, 0);
          const totalPmKecil = day.pm.totalKecil || day.foodCosts.reduce((s, f) => s + f.pmKecil, 0);
          const totalRab = day.foodCosts.reduce((s, f) => s + (f.rabTotal || 0), 0);
          const totalAct = day.foodCosts.reduce((s, f) => s + (f.actualTotal || 0), 0);
          const totalBumbu = day.foodCosts.reduce(
            (s, f) => s + (f.bumbuBesar || 0) + (f.bumbuKecil || 0),
            0
          );
          const sisa = totalRab - totalAct;
          const firstBumbu = day.foodCosts[0]?.bumbuPct ?? 10;
          const modeTxt =
            day.foodCosts[0]?.planningMode === "all_ingredients"
              ? "Semua Bahan Baku"
              : `Bumbu +${firstBumbu}%`;

          fcChildren.push(
            makeSectionBanner(
              `ANALISIS & KALKULATOR FOOD COST SPPG — HARI KE-${day.hariKe}`,
              `${dayDateStr} • Mode: ${modeTxt}`,
              fcContentWidthTwips
            )
          );
          fcChildren.push(makePara("", { sizePt: 6, spaceAfter: 30 }));
          fcChildren.push(
            buildPrecisionTable({
              totalWidthTwips: fcContentWidthTwips,
              fontSizePt: 11,
              columns: [
                { label: "Total PM Aktif", pct: 22, align: AlignmentType.CENTER },
                { label: "Total RAB Harian", pct: 20, align: AlignmentType.RIGHT },
                { label: "Realisasi Belanja", pct: 20, align: AlignmentType.RIGHT },
                { label: `Alokasi Bumbu (${firstBumbu}%)`, pct: 18, align: AlignmentType.RIGHT },
                { label: "Sisa / Selisih Anggaran", pct: 20, align: AlignmentType.RIGHT },
              ],
              rows: [
                [
                  { text: `Besar: ${totalPmBesar} | Kecil: ${totalPmKecil}`, bold: true },
                  { text: formatRupiah(totalRab), bold: true },
                  { text: formatRupiah(totalAct), bold: true, color: "112461" },
                  { text: formatRupiah(totalBumbu) },
                  {
                    text: formatRupiah(sisa),
                    bold: true,
                    color: sisa < 0 ? "B91C1C" : "047857",
                  },
                ],
              ],
            })
          );

          let tCounter = 0;
          day.foodCosts.forEach((fc) => {
            const built = buildArchiveFoodCostWordTables({
              fc,
              tableIndexStart: tCounter,
              contentWidthTwips: fcContentWidthTwips,
            });
            fcChildren.push(...built.nodes);
            tCounter = built.nextIndex;
          });

          const sig = buildSignatureTable(profile, dayDateStr, fcContentWidthTwips, sigCache, "food_cost");
          if (sig) fcChildren.push(sig);
        });
      }

      pushDocSection(fcLandscapeGeom, "landscape", fcChildren, true);
    }

    // 7. NOTA PESANAN BAHAN MAKANAN (2-col TTD: Pengawas Gizi | <date> Pengawas Keuangan)
    if (folderId === "nota_pesanan") {
      startStdSubSection();
      const daysWithNota = orderedDays.filter(
        (d) =>
          (d.notaSheets && d.notaSheets.some((s) => s.items.length > 0)) ||
          d.notaItems.length > 0
      );

      stdChildren.push(
        makeSectionBanner(
          "NOTA PESANAN BAHAN MAKANAN",
          `Daftar rincian pesanan logistik (Nota Otomatis, Bahan Baku Utama & Bumbu) • ${rangeLabel}`,
          contentWidthTwips
        )
      );

      if (daysWithNota.length === 0) {
        stdChildren.push(
          makePara("Belum ada Nota Pesanan Bahan Makanan pada rentang tanggal terpilih.", {
            sizePt: 11,
            color: "64748B",
          })
        );
      } else {
        daysWithNota.forEach((day, dIdx) => {
          const sheets =
            day.notaSheets && day.notaSheets.length > 0
              ? day.notaSheets.filter((s) => s.items.length > 0)
              : [
                  {
                    sheetId: "sheet_otomatis",
                    title: "DAFTAR RINCIAN PESANAN LOGISTIK",
                    kind: "otomatis" as const,
                    subtitle: day.primaryMenuName,
                    kepada: "",
                    items: day.notaItems,
                    totalBelanja: day.notaTotalBelanja,
                  },
                ];

          if (daysWithNota.length > 1) {
            stdChildren.push(
              makePara(
                `Harian (Hari Ke-${day.hariKe}) • ${formatIndonesianDate(day.dateStr) || day.dateStr}`,
                {
                  bold: true,
                  sizePt: 10.5,
                  color: "112461",
                  spaceBefore: dIdx > 0 ? 90 : 50,
                  spaceAfter: 30,
                }
              )
            );
          }

          sheets.forEach((sh) => {
            stdChildren.push(
              makePara(
                `DAFTAR RINCIAN PESANAN LOGISTIK${sh.title && sh.kind !== "otomatis" ? ` — ${sh.title}` : ""}${sh.kepada ? ` • Kepada: ${sh.kepada}` : ""}`,
                {
                  bold: true,
                  sizePt: 10.5,
                  color: "0F172A",
                  spaceBefore: 60,
                  spaceAfter: 30,
                }
              )
            );
            stdChildren.push(
              buildPrecisionTable({
                totalWidthTwips: contentWidthTwips,
                fontSizePt: 11,
                headerFill: "92D050",
                headerColor: "000000",
                columns: [
                  { label: "No.", pct: 7, align: AlignmentType.CENTER },
                  { label: "Uraian Jenis Bahan Makanan", pct: 41 },
                  { label: "Jumlah", pct: 11, align: AlignmentType.CENTER },
                  { label: "Satuan", pct: 11, align: AlignmentType.CENTER },
                  { label: "Harga", pct: 15, align: AlignmentType.RIGHT },
                  { label: "Total", pct: 15, align: AlignmentType.RIGHT },
                ],
                rows: sh.items.map((it, idx) => [
                  { text: String(idx + 1), align: AlignmentType.CENTER },
                  { text: it.nama, bold: true },
                  {
                    text: Number.isInteger(it.jumlah)
                      ? String(it.jumlah)
                      : Number(it.jumlah.toFixed(1)).toString(),
                    align: AlignmentType.CENTER,
                  },
                  { text: it.satuan, align: AlignmentType.CENTER },
                  { text: formatRupiah(it.hargaSatuan), align: AlignmentType.RIGHT },
                  { text: formatRupiah(it.total), bold: true, align: AlignmentType.RIGHT },
                ]),
                footerRow: [
                  { text: "TOTAL BELANJA KESELURUHAN", colSpan: 5, align: AlignmentType.RIGHT },
                  { text: formatRupiah(sh.totalBelanja), align: AlignmentType.RIGHT },
                ],
              })
            );
          });
        });
      }
      const sig = buildSignatureTable(profile, rangeLabel, contentWidthTwips, sigCache, "nota_pesanan");
      if (sig) stdChildren.push(sig);
    }

    // 8. MENU IKSS & FOTO MENU (8A + TTD, then 8B + TTD)
    if (folderId === "ikss") {
      startStdSubSection();
      stdChildren.push(
        makeSectionBanner(
          "SEMUA MENU IKSS & FOTO MENU",
          `Semua lembar kerja & kategori IKSS beserta nilai gizi lengkap dan dokumentasi IKSS Foto Menu berurutan per tanggal • ${rangeLabel}`,
          contentWidthTwips
        )
      );

      const allIkssRows = orderedDays
        .flatMap((d) =>
          (d.ikssRows || []).map((e) => ({ ...e, dateStr: e.dateStr || d.dateStr }))
        )
        .sort((a, b) => a.dateStr.localeCompare(b.dateStr) || a.hariKe - b.hariKe);

      const allIkssPhotos = orderedDays
        .flatMap((d) =>
          (d.ikssPhotos || []).map((p) => ({ ...p, dateStr: p.dateStr || d.dateStr }))
        )
        .sort((a, b) => a.dateStr.localeCompare(b.dateStr) || a.hariKe - b.hariKe);

      if (allIkssRows.length > 0) {
        const activeNutri = allIkssRows.filter(
          (r) => r.energi > 0 || r.protein > 0 || r.lemak > 0 || r.kh > 0 || r.serat > 0
        );
        const avgCount = activeNutri.length || allIkssRows.length;
        const avgEnergi = activeNutri.reduce((s, r) => s + r.energi, 0) / avgCount;
        const avgProtein = activeNutri.reduce((s, r) => s + r.protein, 0) / avgCount;
        const avgLemak = activeNutri.reduce((s, r) => s + r.lemak, 0) / avgCount;
        const avgKh = activeNutri.reduce((s, r) => s + r.kh, 0) / avgCount;
        const avgSerat = activeNutri.reduce((s, r) => s + r.serat, 0) / avgCount;
        const avgPM = Math.round(
          allIkssRows.reduce((s, r) => s + r.jumlahPM, 0) / allIkssRows.length
        );

        stdChildren.push(
          makePara("A. Data Harian & Nilai Gizi Lengkap IKSS", {
            bold: true,
            sizePt: 11,
            color: "112461",
            spaceBefore: 70,
            spaceAfter: 35,
          })
        );
        stdChildren.push(
          buildPrecisionTable({
            totalWidthTwips: contentWidthTwips,
            fontSizePt: 11,
            columns: [
              { label: "No", pct: 4, align: AlignmentType.CENTER },
              { label: "Hari, Tanggal", pct: 16 },
              { label: "Kategori", pct: 16 },
              { label: "Nama Menu", pct: 23 },
              { label: "Energi (kkal)", pct: 7, align: AlignmentType.RIGHT },
              { label: "Protein (g)", pct: 7, align: AlignmentType.RIGHT },
              { label: "Lemak (g)", pct: 7, align: AlignmentType.RIGHT },
              { label: "KH (g)", pct: 7, align: AlignmentType.RIGHT },
              { label: "Serat (g)", pct: 7, align: AlignmentType.RIGHT },
              { label: "PM", pct: 6, align: AlignmentType.CENTER },
            ],
            rows: [
              ...allIkssRows.map((r, idx) => [
                { text: String(idx + 1), align: AlignmentType.CENTER },
                { text: formatIndonesianDate(r.dateStr) || r.dateStr },
                { text: r.sheetTitle, bold: true },
                { text: r.namaMenu },
                { text: r.energi.toFixed(1), bold: true, align: AlignmentType.RIGHT },
                { text: r.protein.toFixed(1), align: AlignmentType.RIGHT },
                { text: r.lemak.toFixed(1), align: AlignmentType.RIGHT },
                { text: r.kh.toFixed(1), align: AlignmentType.RIGHT },
                { text: r.serat.toFixed(1), align: AlignmentType.RIGHT },
                { text: String(r.jumlahPM), align: AlignmentType.CENTER },
              ]),
              [
                { text: "-", align: AlignmentType.CENTER },
                { text: "Nilai Rata-Rata IKSS", bold: true },
                { text: "-", bold: true },
                { text: "-", bold: true },
                { text: avgEnergi.toFixed(1), bold: true, align: AlignmentType.RIGHT },
                { text: avgProtein.toFixed(1), bold: true, align: AlignmentType.RIGHT },
                { text: avgLemak.toFixed(1), bold: true, align: AlignmentType.RIGHT },
                { text: avgKh.toFixed(1), bold: true, align: AlignmentType.RIGHT },
                { text: avgSerat.toFixed(1), bold: true, align: AlignmentType.RIGHT },
                { text: String(avgPM), bold: true, align: AlignmentType.CENTER },
              ],
            ],
          })
        );
        const sig8A = buildSignatureTable(profile, rangeLabel, contentWidthTwips, sigCache, "ikss");
        if (sig8A) stdChildren.push(sig8A);
      }

      if (allIkssPhotos.length > 0) {
        if (allIkssRows.length > 0) {
          stdChildren.push(new Paragraph({ children: [new PageBreak()] }));
        }
        stdChildren.push(
          makePara("B. IKSS Foto Menu — Dokumentasi Menu Harian", {
            bold: true,
            sizePt: 11,
            color: "112461",
            spaceBefore: 40,
            spaceAfter: 35,
          })
        );

        const photoByteList = await Promise.all(
          allIkssPhotos.map((p) => (p.imageUrl ? loadImageAsPngBytes(p.imageUrl) : Promise.resolve(null)))
        );
        const photoColWidths = distributeColumnWidths([6, 18, 18, 22, 20, 16], contentWidthTwips);

        stdChildren.push(
          new Table({
            width: { size: contentWidthTwips, type: WidthType.DXA },
            layout: TableLayoutType.FIXED,
            columnWidths: photoColWidths,
            rows: [
              new TableRow({
                tableHeader: true,
                cantSplit: true,
                children: [
                  "No",
                  "Hari, Tanggal",
                  "Kategori Sasaran",
                  "Nama Menu",
                  "Foto Menu",
                  "Status & Ket",
                ].map(
                  (lbl, cIdx) =>
                    new TableCell({
                      width: { size: photoColWidths[cIdx], type: WidthType.DXA },
                      shading: { fill: "E2E8F0", type: ShadingType.CLEAR, color: "auto" },
                      borders: DATA_CELL_BORDERS,
                      verticalAlign: VerticalAlign.CENTER,
                      margins: { top: 60, bottom: 60, left: 60, right: 60 },
                      children: [
                        new Paragraph({
                          alignment: cIdx === 0 || cIdx === 4 ? AlignmentType.CENTER : AlignmentType.LEFT,
                          spacing: { before: 0, after: 0 },
                          children: [makeTextRun(lbl, { bold: true, sizePt: 9.5, color: "0F172A" })],
                        }),
                      ],
                    })
                ),
              }),
              ...allIkssPhotos.map((p, idx) => {
                const imgBytes = photoByteList[idx];
                const fill = idx % 2 === 1 ? "F8FAFC" : undefined;
                return new TableRow({
                  cantSplit: true,
                  children: [
                    new TableCell({
                      width: { size: photoColWidths[0], type: WidthType.DXA },
                      shading: fill ? { fill, type: ShadingType.CLEAR, color: "auto" } : undefined,
                      borders: DATA_CELL_BORDERS,
                      verticalAlign: VerticalAlign.CENTER,
                      margins: { top: 50, bottom: 50, left: 45, right: 45 },
                      children: [
                        new Paragraph({
                          alignment: AlignmentType.CENTER,
                          children: [makeTextRun(String(idx + 1), { sizePt: 9 })],
                        }),
                      ],
                    }),
                    new TableCell({
                      width: { size: photoColWidths[1], type: WidthType.DXA },
                      shading: fill ? { fill, type: ShadingType.CLEAR, color: "auto" } : undefined,
                      borders: DATA_CELL_BORDERS,
                      verticalAlign: VerticalAlign.CENTER,
                      margins: { top: 50, bottom: 50, left: 55, right: 55 },
                      children: [
                        new Paragraph({
                          children: [
                            makeTextRun(formatIndonesianDate(p.dateStr) || p.dateStr, {
                              bold: true,
                              sizePt: 9,
                            }),
                          ],
                        }),
                        new Paragraph({
                          children: [
                            makeTextRun(`Hari Ke-${p.hariKe} (${p.jumlahPM} PM)`, {
                              sizePt: 8,
                              color: "64748B",
                            }),
                          ],
                        }),
                      ],
                    }),
                    new TableCell({
                      width: { size: photoColWidths[2], type: WidthType.DXA },
                      shading: fill ? { fill, type: ShadingType.CLEAR, color: "auto" } : undefined,
                      borders: DATA_CELL_BORDERS,
                      verticalAlign: VerticalAlign.CENTER,
                      margins: { top: 50, bottom: 50, left: 55, right: 55 },
                      children: [
                        new Paragraph({
                          children: [makeTextRun(p.sheetTitle, { bold: true, sizePt: 9 })],
                        }),
                      ],
                    }),
                    new TableCell({
                      width: { size: photoColWidths[3], type: WidthType.DXA },
                      shading: fill ? { fill, type: ShadingType.CLEAR, color: "auto" } : undefined,
                      borders: DATA_CELL_BORDERS,
                      verticalAlign: VerticalAlign.CENTER,
                      margins: { top: 50, bottom: 50, left: 55, right: 55 },
                      children: [
                        new Paragraph({
                          children: [makeTextRun(p.namaMenu || "-", { sizePt: 9 })],
                        }),
                      ],
                    }),
                    new TableCell({
                      width: { size: photoColWidths[4], type: WidthType.DXA },
                      shading: fill ? { fill, type: ShadingType.CLEAR, color: "auto" } : undefined,
                      borders: DATA_CELL_BORDERS,
                      verticalAlign: VerticalAlign.CENTER,
                      margins: { top: 50, bottom: 50, left: 45, right: 45 },
                      children: [
                        imgBytes
                          ? new Paragraph({
                              alignment: AlignmentType.CENTER,
                              children: [
                                new ImageRun({
                                  data: imgBytes,
                                  transformation: { width: 92, height: 68 },
                                  type: "png",
                                }),
                              ],
                            })
                          : new Paragraph({
                              alignment: AlignmentType.CENTER,
                              children: [
                                makeTextRun("Belum ada gambar", {
                                  italics: true,
                                  sizePt: 8.5,
                                  color: "64748B",
                                }),
                              ],
                            }),
                      ],
                    }),
                    new TableCell({
                      width: { size: photoColWidths[5], type: WidthType.DXA },
                      shading: fill ? { fill, type: ShadingType.CLEAR, color: "auto" } : undefined,
                      borders: DATA_CELL_BORDERS,
                      verticalAlign: VerticalAlign.CENTER,
                      margins: { top: 50, bottom: 50, left: 55, right: 55 },
                      children: [
                        new Paragraph({
                          children: [
                            makeTextRun(p.posted ? "Sudah Posting" : "Terunggah / Draft", {
                              bold: true,
                              sizePt: 8.5,
                              color: p.posted ? "047857" : "334155",
                            }),
                          ],
                        }),
                        ...(p.caption
                          ? [
                              new Paragraph({
                                children: [makeTextRun(p.caption, { sizePt: 8, color: "475569" })],
                              }),
                            ]
                          : []),
                      ],
                    }),
                  ],
                });
              }),
            ],
          })
        );
        const sig8B = buildSignatureTable(profile, rangeLabel, contentWidthTwips, sigCache, "ikss");
        if (sig8B) stdChildren.push(sig8B);
      }

      if (allIkssRows.length === 0 && allIkssPhotos.length === 0 && filteredSavedIkssArchives.length === 0) {
        stdChildren.push(makePara("Belum ada data atau lembar kerja IKSS pada rentang tanggal terpilih.", { sizePt: 11, color: "64748B" }));
        const sigFallback = buildSignatureTable(profile, rangeLabel, contentWidthTwips, sigCache, "ikss");
        if (sigFallback) stdChildren.push(sigFallback);
      }
    }

    // 9. SEMUA FORM SOP (5 Formulir Lengkap: 9A Organoleptik, 9B Sampel, 9C Chiller, 9D Suhu Masak, 9E Suhu Ompreng)
    if (folderId === "form_sop") {
      const buildSplitRowTable = (leftText: string, rightText: string, leftRatio = 0.45, sizePt = 9.5) => {
        const wLeft = Math.round(contentWidthTwips * leftRatio);
        const wRight = contentWidthTwips - wLeft;
        return new Table({
          width: { size: contentWidthTwips, type: WidthType.DXA },
          layout: TableLayoutType.FIXED,
          columnWidths: [wLeft, wRight],
          rows: [
            new TableRow({
              cantSplit: true,
              children: [
                new TableCell({
                  width: { size: wLeft, type: WidthType.DXA },
                  borders: NO_CELL_BORDERS,
                  children: [makePara(leftText, { bold: true, sizePt, spaceAfter: 30 })],
                }),
                new TableCell({
                  width: { size: wRight, type: WidthType.DXA },
                  borders: NO_CELL_BORDERS,
                  children: [makePara(rightText, { bold: true, sizePt, align: AlignmentType.RIGHT, spaceAfter: 30 })],
                }),
              ],
            }),
          ],
        });
      };

      const allSop = orderedDays
        .flatMap((d) =>
          (d.sopRecords || []).map((s) => ({ ...s, dateStr: s.dateStr || d.dateStr }))
        )
        .sort((a, b) => a.dateStr.localeCompare(b.dateStr) || a.planTitle.localeCompare(b.planTitle));

      const uniquePlans = Array.from(new Set(allSop.map((s) => s.planTitle || "PESERTA DIDIK")));
      const organoRecords = allSop.filter(
        (s) =>
          s.organoleptikDishes &&
          s.organoleptikDishes.some((d) => d.namaHidangan && d.namaHidangan.trim() !== "")
      );

      let sopSubStarted = false;
      const startSopSubSheet = () => {
        if (sopSubStarted) {
          stdChildren.push(new Paragraph({ children: [new PageBreak()] }));
        } else {
          startStdSubSection();
        }
        sopSubStarted = true;
      };

      // 9A. CHECKLIST UJI ORGANOLEPTIK (Borderless colon metadata + 2-row merged header + Pengawas Gizi right-aligned)
      organoRecords.forEach((s) => {
        startSopSubSheet();
        const dateFormatted = s.organoleptikTanggalLabel || formatIndonesianDate(s.dateStr) || s.dateStr;
        const tempatInstansi = s.organoleptikTempat || profile.namaLembaga || "-";
        const namaRuang = s.organoleptikNamaTempat || "Ruang Ahli Gizi";
        stdChildren.push(makePara(s.organoleptikLampiran || "Lampiran 3.", { bold: true, sizePt: 10, spaceAfter: 10 }));
        stdChildren.push(
          makePara("CHECKLIST UJI ORGANOLEPTIK", {
            bold: true,
            sizePt: 12,
            align: AlignmentType.CENTER,
            spaceAfter: 15,
          })
        );
        stdChildren.push(
          makePara((s.organoleptikKelompokSasaran || s.planTitle || "PESERTA DIDIK").toUpperCase(), {
            bold: true,
            sizePt: 10.5,
            align: AlignmentType.CENTER,
            spaceAfter: 50,
          })
        );
        stdChildren.push(
          buildSopMetadataRowsTable(
            [
              { label: "Nama Pemeriksa", value: s.organoleptikPemeriksa || profile.namaAhliGizi || "-" },
              { label: "Tempat Pemeriksaan", value: tempatInstansi },
              { label: "Nama Tempat Pemeriksa", value: namaRuang },
              { label: "Hari/Tanggal Pemeriksa", value: dateFormatted, boldValue: true },
              { label: "Waktu Pemeriksa", value: s.organoleptikWaktu || "-" },
            ],
            contentWidthTwips
          )
        );
        stdChildren.push(makePara("", { sizePt: 6, spaceAfter: 30 }));
        const dishes = (s.organoleptikDishes || []).filter((d) => d.namaHidangan?.trim());
        const organoRows: AdvancedRowSpec[] = [
          {
            isHeader: true,
            cells: [
              { text: "No", rowSpan: 2, fill: "E2E8F0" },
              { text: "Nama Hidangan", rowSpan: 2, fill: "E2E8F0", align: AlignmentType.LEFT },
              { text: "Hasil Pemeriksaan\n(diberi skor 1-5)", colSpan: 4, fill: "E2E8F0" },
              {
                text: "Sebelum Pengantaran/\nTiba di Lokasi/\nSebelum Dikonsumsi",
                rowSpan: 2,
                fill: "E2E8F0",
              },
              { text: "Ket", rowSpan: 2, fill: "E2E8F0" },
            ],
          },
          {
            isHeader: true,
            cells: [
              { text: "Rasa", fill: "E2E8F0" },
              { text: "Warna", fill: "E2E8F0" },
              { text: "Aroma", fill: "E2E8F0" },
              { text: "Tekstur", fill: "E2E8F0" },
            ],
          },
          ...dishes.map((dish, di) => ({
            cells: [
              { text: String(di + 1), align: AlignmentType.CENTER },
              { text: dish.namaHidangan || "-", bold: true, align: AlignmentType.LEFT },
              { text: dish.rasa ?? "5", align: AlignmentType.CENTER, bold: true },
              { text: dish.warna ?? "5", align: AlignmentType.CENTER, bold: true },
              { text: dish.aroma ?? "5", align: AlignmentType.CENTER, bold: true },
              { text: dish.tekstur ?? "5", align: AlignmentType.CENTER, bold: true },
              { text: dish.waktuUji ?? "Sebelum Pengantaran", align: AlignmentType.CENTER },
              { text: dish.ket ?? "", align: AlignmentType.LEFT },
            ],
          })),
          {
            cells: [
              { text: "" },
              { text: "Kesimpulan Menu MBG", colSpan: 5, bold: true, align: AlignmentType.CENTER, fill: "F1F5F9" },
              {
                text: s.organoleptikKesimpulan || "Aman dikonsumsi",
                colSpan: 2,
                bold: true,
                align: AlignmentType.CENTER,
                fill: "F1F5F9",
              },
            ],
          },
        ];
        stdChildren.push(
          buildAdvancedTable({
            columnPcts: [6, 27, 7, 7, 7, 7, 25, 14],
            rows: organoRows,
            totalWidthTwips: contentWidthTwips,
            preferredFontPt: 10.5,
            useDarkBorders: true,
          })
        );
        stdChildren.push(makePara("Catatan :", { bold: true, underline: true, sizePt: 9.5, spaceBefore: 40, spaceAfter: 10 }));
        stdChildren.push(makePara("1. Pilih salah satu waktu untuk pengisian hasil pelaksanaan uji organoleptik (Sebelum Pengantaran/Saat Tiba di Lokasi/Sebelum Dikonsumsi)", { sizePt: 8.5, spaceAfter: 10 }));
        stdChildren.push(makePara("2. Form dibawa oleh supir untuk diberikan ke penanggung jawab program MBG dan diambil kembali bersamaan dengan pengambilan ompreng MBG dan dibawa kembali ke SPPG.", { sizePt: 8.5, spaceAfter: 30 }));
        stdChildren.push(makePara("Keterangan Skor : Sangat Baik : 5  |  BAIK : 4  |  Cukup : 3  |  Kurang : 2  |  Tidak Baik : 1", { sizePt: 8.5, spaceAfter: 40 }));

        const sigOrg = buildSignatureTable(profile, dateFormatted, contentWidthTwips, sigCache, "sop_organoleptik");
        if (sigOrg) stdChildren.push(sigOrg);
      });

      // 9B. CHECKLIST SAMPEL MAKANAN (Split Lampiran 2 / Plan Title + No SOP + 5-row borderless metadata + 3-col TTD)
      uniquePlans.forEach((planTitle) => {
        const planRows = allSop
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
        if (planRows.length === 0) return;

        const { monthName, romanMonth, year } = resolveSopPeriodMeta(
          normRange.start,
          normRange.end,
          planRows.map((r) => r.dateStr)
        );
        startSopSubSheet();
        stdChildren.push(buildSplitRowTable("Lampiran 2.", planTitle.toUpperCase(), 0.35, 9.5));
        stdChildren.push(makePara("CHECKLIST SAMPEL MAKANAN", { bold: true, sizePt: 12, align: AlignmentType.CENTER, spaceAfter: 15 }));
        stdChildren.push(makePara(`No : ..... / SOP / SM / ${romanMonth} / ${year}`, { bold: true, sizePt: 9.5, align: AlignmentType.CENTER, spaceAfter: 40 }));
        stdChildren.push(
          buildSopMetadataRowsTable(
            [
              { label: "Nama SPPG", value: profile.namaLembaga || "-", boldValue: true },
              { label: "ID SPPG", value: profile.idSPPG || "-", boldValue: true },
              { label: "Kelompok Sasaran", value: planTitle, boldValue: true },
              { label: "Periode (Bulan)", value: monthName, boldValue: true },
              { label: "Tahun", value: year, boldValue: true },
            ],
            contentWidthTwips
          )
        );
        stdChildren.push(makePara("", { sizePt: 6, spaceAfter: 30 }));
        stdChildren.push(
          buildPrecisionTable({
            totalWidthTwips: contentWidthTwips,
            fontSizePt: 10.5,
            columns: [
              { label: "Tanggal", pct: 20 },
              { label: "Pengantaran", pct: 13, align: AlignmentType.CENTER },
              { label: "Nama Petugas", pct: 20 },
              { label: "Nama Makanan", pct: 33 },
              { label: "Paraf\n(Pengawas Gizi/Ka SPPG)", pct: 14, align: AlignmentType.CENTER },
            ],
            rows: planRows.map((r) => [
              { text: formatIndonesianDate(r.dateStr) || r.dateStr, bold: true },
              { text: r.pengantaran || `Ke - ${r.kloterIdx + 1}`, align: AlignmentType.CENTER },
              { text: r.namaPetugas || "-" },
              { text: r.namaMakanan || "-" },
              { text: r.paraf ? "Sudah" : "", align: AlignmentType.CENTER, bold: true },
            ]),
          })
        );
        const sigSampel = buildSignatureTable(profile, rangeLabel, contentWidthTwips, sigCache, "sop_sampel");
        if (sigSampel) stdChildren.push(sigSampel);
      });

      // 9C. FORM PENYIMPANAN SAMPEL MAKANAN (CHILLER) (Split header + 9-col 2-row merged header + OK/NOK checkmarks)
      uniquePlans.forEach((planTitle) => {
        const chillerRows = allSop.filter(
          (s) =>
            (s.planTitle || "PESERTA DIDIK") === planTitle &&
            ((s.penyimpananKode && s.penyimpananKode.trim()) ||
              (s.sampelMakanan && s.sampelMakanan.trim()) ||
              (s.penyimpananMasuk && s.penyimpananMasuk.trim()))
        );
        if (chillerRows.length === 0) return;

        const { monthName, year } = resolveSopPeriodMeta(
          normRange.start,
          normRange.end,
          chillerRows.map((r) => r.dateStr)
        );
        startSopSubSheet();
        stdChildren.push(makePara("FORM PENYIMPANAN SAMPEL MAKANAN (CHILLER)", { bold: true, sizePt: 12, align: AlignmentType.CENTER, spaceAfter: 15 }));
        stdChildren.push(makePara(planTitle.toUpperCase(), { bold: true, sizePt: 10.5, align: AlignmentType.CENTER, spaceAfter: 30 }));
        stdChildren.push(
          buildSplitRowTable(
            `Bulan: ${monthName}   Tahun: ${year}`,
            `SPPG ${profile.namaLembaga || "-"} / ID SPPG : ${profile.idSPPG || "-"}`,
            0.42,
            9
          )
        );
        const chillerAdvRows: AdvancedRowSpec[] = [
          {
            isHeader: true,
            cells: [
              { text: "Kode Identitas Makanan", rowSpan: 2, fill: "E2E8F0", align: AlignmentType.LEFT },
              { text: "Jumlah Sampel", rowSpan: 2, fill: "E2E8F0" },
              { text: "Kondisi Sampel", colSpan: 2, fill: "E2E8F0" },
              { text: "Nama Penanggung Jawab", rowSpan: 2, fill: "E2E8F0", align: AlignmentType.LEFT },
              { text: "Masuk Chiler", colSpan: 2, fill: "E2E8F0" },
              { text: "Keluar Chiler", colSpan: 2, fill: "E2E8F0" },
            ],
          },
          {
            isHeader: true,
            cells: [
              { text: "OK", fill: "E2E8F0" },
              { text: "NOK", fill: "E2E8F0" },
              { text: "Tanggal", fill: "E2E8F0" },
              { text: "Jam", fill: "E2E8F0" },
              { text: "Tanggal", fill: "E2E8F0" },
              { text: "Jam", fill: "E2E8F0" },
            ],
          },
          ...chillerRows.map((s) => {
            const isOk = s.penyimpananKondisi !== "NOK";
            const isNok = s.penyimpananKondisi === "NOK";
            const mParts = (s.penyimpananMasuk || "").split(" ");
            const kParts = (s.penyimpananKeluar || "").split(" ");
            const mTgl = s.penyimpananMasukTanggal || mParts[0] || "-";
            const mJam = s.penyimpananMasukJam || mParts[1] || "-";
            const kTgl = s.penyimpananKeluarTanggal || kParts[0] || "-";
            const kJam = s.penyimpananKeluarJam || kParts[1] || "-";
            return {
              cells: [
                { text: s.penyimpananKode || "-", bold: true, align: AlignmentType.LEFT },
                { text: s.penyimpananJumlah || "1 Porsi", align: AlignmentType.CENTER },
                { text: isOk ? "✓" : "", bold: true, color: "047857", align: AlignmentType.CENTER },
                { text: isNok ? "✓" : "", bold: true, color: "B91C1C", align: AlignmentType.CENTER },
                { text: profile.namaAhliGizi || s.organoleptikPemeriksa || "-", align: AlignmentType.LEFT },
                { text: mTgl, align: AlignmentType.CENTER },
                { text: mJam, align: AlignmentType.CENTER },
                { text: kTgl, align: AlignmentType.CENTER },
                { text: kJam, align: AlignmentType.CENTER },
              ],
            };
          }),
        ];
        stdChildren.push(
          buildAdvancedTable({
            columnPcts: [24, 9, 5, 5, 17, 12, 8, 12, 8],
            rows: chillerAdvRows,
            totalWidthTwips: contentWidthTwips,
            preferredFontPt: 9.5,
            useDarkBorders: true,
          })
        );
        const sigChiller = buildSignatureTable(profile, rangeLabel, contentWidthTwips, sigCache, "sop_chiller");
        if (sigChiller) stdChildren.push(sigChiller);
      });

      const buildGroupedSuhuAdvancedTable = (
        dayRecords: Array<{ dateStr: string; paraf: boolean; dishes: Array<{ namaMakanan: string; suhuC: string }> }>
      ) => {
        const advRows: AdvancedRowSpec[] = [
          {
            isHeader: true,
            cells: [
              { text: "Tanggal", fill: "E2E8F0", align: AlignmentType.LEFT },
              { text: "Nama Makanan", fill: "E2E8F0", align: AlignmentType.LEFT },
              { text: "Suhu Makanan (°C)", fill: "E2E8F0", align: AlignmentType.CENTER },
              { text: "Paraf", fill: "E2E8F0", align: AlignmentType.CENTER },
            ],
          },
        ];
        dayRecords.forEach((rec, rIdx) => {
          const dateLbl = formatIndonesianDate(rec.dateStr) || rec.dateStr;
          const zebra = rIdx % 2 === 1 ? "F8FAFC" : undefined;
          rec.dishes.forEach((dish, dIdx) => {
            const rowCells: AdvancedCellSpec[] = [];
            if (dIdx === 0) {
              rowCells.push({
                text: dateLbl,
                rowSpan: rec.dishes.length,
                bold: true,
                align: AlignmentType.LEFT,
                fill: zebra,
              });
            }
            rowCells.push(
              { text: dish.namaMakanan, align: AlignmentType.LEFT, fill: zebra },
              { text: dish.suhuC ? dish.suhuC : "", bold: true, align: AlignmentType.CENTER, fill: zebra }
            );
            if (dIdx === 0) {
              rowCells.push({
                text: rec.paraf ? "Sudah" : "",
                rowSpan: rec.dishes.length,
                bold: true,
                align: AlignmentType.CENTER,
                fill: zebra,
              });
            }
            advRows.push({ cells: rowCells });
          });
        });
        return buildAdvancedTable({
          columnPcts: [24, 46, 18, 12],
          rows: advRows,
          totalWidthTwips: contentWidthTwips,
          preferredFontPt: 10.5,
          useDarkBorders: true,
        });
      };

      // 9D. LAPORAN SUHU MAKANAN MASAK (Grouped per Plan, vertical rowSpan per Tanggal, Pengawas Gizi TTD)
      uniquePlans.forEach((planTitle) => {
        const dayGroups9d = allSop
          .filter((s) => (s.planTitle || "PESERTA DIDIK") === planTitle)
          .map((s) => ({
            dateStr: s.dateStr,
            paraf: Boolean(s.suhuMasakParaf),
            dishes: (s.suhuMasakDishes || []).filter((d) => d.namaMakanan && d.namaMakanan.trim()),
          }))
          .filter((g) => g.dishes.length > 0);
        if (dayGroups9d.length === 0) return;

        const { monthYearDisplay } = resolveSopPeriodMeta(
          normRange.start,
          normRange.end,
          dayGroups9d.map((r) => r.dateStr)
        );
        startSopSubSheet();
        stdChildren.push(makePara("LAPORAN SUHU MAKANAN MASAK", { bold: true, italics: true, sizePt: 12, align: AlignmentType.CENTER, spaceAfter: 20 }));
        stdChildren.push(buildSplitRowTable(`Bulan : ${monthYearDisplay}`, `Kelompok Sasaran: ${planTitle}`, 0.42, 9.5));
        stdChildren.push(buildGroupedSuhuAdvancedTable(dayGroups9d));
        const sigSuhu = buildSignatureTable(profile, rangeLabel, contentWidthTwips, sigCache, "sop_suhu");
        if (sigSuhu) stdChildren.push(sigSuhu);
      });

      // 9E. LAPORAN SUHU MAKANAN MASUK OMPRENG (Grouped per Plan, vertical rowSpan per Tanggal, Pengawas Gizi TTD)
      uniquePlans.forEach((planTitle) => {
        const dayGroups9e = allSop
          .filter((s) => (s.planTitle || "PESERTA DIDIK") === planTitle)
          .map((s) => ({
            dateStr: s.dateStr,
            paraf: Boolean(s.suhuOmprengParaf),
            dishes: (s.suhuOmprengDishes || []).filter((d) => d.namaMakanan && d.namaMakanan.trim()),
          }))
          .filter((g) => g.dishes.length > 0);
        if (dayGroups9e.length === 0) return;

        const { monthYearDisplay } = resolveSopPeriodMeta(
          normRange.start,
          normRange.end,
          dayGroups9e.map((r) => r.dateStr)
        );
        startSopSubSheet();
        stdChildren.push(makePara("LAPORAN SUHU MAKANAN MASUK OMPRENG", { bold: true, italics: true, sizePt: 12, align: AlignmentType.CENTER, spaceAfter: 20 }));
        stdChildren.push(buildSplitRowTable(`Bulan : ${monthYearDisplay}`, `Kelompok Sasaran: ${planTitle}`, 0.42, 9.5));
        stdChildren.push(buildGroupedSuhuAdvancedTable(dayGroups9e));
        const sigOmpreng = buildSignatureTable(profile, rangeLabel, contentWidthTwips, sigCache, "sop_suhu");
        if (sigOmpreng) stdChildren.push(sigOmpreng);
      });

      // 9F. FORMULIR CHECKLIST PEMORSIAN DAN BERAT PORSI MBG (LAMPIRAN 2)
      allSop
        .filter((s) => (s.pemorsianRows || []).length > 0)
        .forEach((s) => {
          const pemRows = s.pemorsianRows || [];
          const dateFormatted = s.pemorsianTanggalLabel || formatIndonesianDate(s.dateStr) || s.dateStr;
          startSopSubSheet();
          stdChildren.push(
            buildSplitRowTable(
              s.pemorsianLampiran || "Lampiran 2.",
              s.pemorsianKelompokSasaran || `KELOMPOK SASARAN: ${(s.planTitle || "PESERTA DIDIK").toUpperCase()}`,
              0.35,
              9.5
            )
          );
          stdChildren.push(
            makePara("FORMULIR CHECKLIST PEMORSIAN DAN BERAT PORSI MBG", {
              bold: true,
              sizePt: 12,
              align: AlignmentType.CENTER,
              spaceBefore: 30,
              spaceAfter: 15,
            })
          );
          stdChildren.push(
            makePara("Satuan Pelayanan Pemenuhan Gizi (SPPG)", {
              italics: true,
              sizePt: 10,
              align: AlignmentType.CENTER,
              spaceAfter: 80,
            })
          );
          stdChildren.push(
            buildSopMetadataRowsTable(
              [
                { label: "Nama SPPG / Lokasi", value: s.pemorsianNamaSppg || profile.namaLembaga || "-" },
                { label: "ID SPPG", value: s.pemorsianIdSppg || profile.idSPPG || "-" },
                { label: "Hari / Tanggal", value: dateFormatted, boldValue: true },
                { label: "Siklus Menu Hari Ini", value: s.pemorsianSiklusMenu || "-" },
              ],
              contentWidthTwips
            )
          );
          stdChildren.push(makePara("", { sizePt: 6, spaceAfter: 30 }));
          const pemAdvRows: AdvancedRowSpec[] = [
            {
              isHeader: true,
              cells: [
                { text: "Komponen Menu", fill: "F1F5F9", align: AlignmentType.LEFT },
                { text: "Standar Gramasi\n(gr)", fill: "F1F5F9" },
                { text: "Sampel 1\n(gr)", fill: "F1F5F9" },
                { text: "Sampel 2\n(gr)", fill: "F1F5F9" },
                { text: "Sampel 3\n(gr)", fill: "F1F5F9" },
                { text: "Rata-Rata\n(gr)", fill: "F1F5F9" },
                { text: "Keterangan /\nKesesuaian", fill: "F1F5F9" },
              ],
            },
            ...pemRows.map((r) => ({
              cells: [
                { text: r.komponenMenu || "", align: AlignmentType.LEFT },
                { text: r.standarGramasi || "", align: AlignmentType.CENTER },
                { text: r.sampel1 || "", align: AlignmentType.CENTER },
                { text: r.sampel2 || "", align: AlignmentType.CENTER },
                { text: r.sampel3 || "", align: AlignmentType.CENTER },
                { text: r.rataRata || "", align: AlignmentType.CENTER, bold: Boolean(r.rataRata) },
                { text: r.keterangan || "", align: AlignmentType.CENTER },
              ],
            })),
          ];
          stdChildren.push(
            buildAdvancedTable({
              columnPcts: [22, 13, 10, 10, 10, 12, 23],
              rows: pemAdvRows,
              totalWidthTwips: contentWidthTwips,
              preferredFontPt: 10.5,
              useDarkBorders: true,
            })
          );
          const sigPem = buildSignatureTable(profile, dateFormatted, contentWidthTwips, sigCache, "sop_pemorsian");
          if (sigPem) stdChildren.push(sigPem);
        });

      // 9G. FORMULIR PENCATATAN SUHU DAN WAKTU PENDINGINAN MAKANAN (Otomatis Lanskap agar 13 kolom terbaca jelas)
      const pendRecords = allSop.filter((s) => (s.pendinginanRows || []).length > 0);
      if (pendRecords.length > 0) {
        flushStdSection();
        sopSubStarted = true;
        const pendChildren: Array<Paragraph | Table> = [];
        const pw = fcContentWidthTwips;
        const colWidths = distributeColumnWidths([4, 5, 9, 15, 8, 6, 7, 6, 7, 8, 6, 12, 7], pw);

        pendRecords.forEach((s, recIdx) => {
          if (recIdx > 0) {
            pendChildren.push(new Paragraph({ children: [new PageBreak()] }));
          }
          const pendRows = s.pendinginanRows || [];
          const dateFormatted = s.pendinginanTanggalLabel || formatIndonesianDate(s.dateStr) || s.dateStr;

          pendChildren.push(
            makePara("FORMULIR PENCATATAN SUHU DAN WAKTU PENDINGINAN MAKANAN", {
              bold: true,
              sizePt: 11.5,
              align: AlignmentType.CENTER,
              spaceBefore: 20,
              spaceAfter: 20,
            })
          );
          pendChildren.push(
            makePara(
              s.pendinginanKelompokSasaran ||
                `Kelompok Sasaran: ${s.planTitle || "PESERTA DIDIK"}${
                  s.pendinginanPmCount && s.pendinginanPmCount > 0
                    ? ` · Target Produksi PM: ${s.pendinginanPmCount.toLocaleString("id-ID")} Porsi`
                    : ""
                }`,
              {
                bold: true,
                sizePt: 9.5,
                color: "334155",
                align: AlignmentType.CENTER,
                spaceAfter: 70,
              }
            )
          );

          const metaCol1 = Math.round(pw * 0.19);
          const metaCol2 = pw - metaCol1;
          const metaEntries: Array<[string, string, boolean?]> = [
            ["Nama SPPG", s.pendinginanNamaSppg || profile.namaLembaga || "-"],
            ["Tanggal Produksi", dateFormatted, true],
            ["Petugas", s.pendinginanPetugas || "-"],
            ["Verifikator", s.pendinginanVerifikator || "-"],
          ];
          pendChildren.push(
            new Table({
              width: { size: pw, type: WidthType.DXA },
              layout: TableLayoutType.FIXED,
              columnWidths: [metaCol1, metaCol2],
              rows: metaEntries.map(
                ([label, val, isBoldVal]) =>
                  new TableRow({
                    cantSplit: true,
                    children: [
                      new TableCell({
                        width: { size: metaCol1, type: WidthType.DXA },
                        borders: GRID_CELL_BORDERS,
                        verticalAlign: VerticalAlign.CENTER,
                        margins: { top: 40, bottom: 40, left: 90, right: 90 },
                        children: [makePara(label, { bold: true, sizePt: 9.5, spaceAfter: 0 })],
                      }),
                      new TableCell({
                        width: { size: metaCol2, type: WidthType.DXA },
                        borders: GRID_CELL_BORDERS,
                        verticalAlign: VerticalAlign.CENTER,
                        margins: { top: 40, bottom: 40, left: 90, right: 90 },
                        children: [
                          makePara(`:  ${val}`, {
                            bold: Boolean(isBoldVal),
                            sizePt: 9.5,
                            spaceAfter: 0,
                          }),
                        ],
                      }),
                    ],
                  })
              ),
            })
          );

          pendChildren.push(
            new Paragraph({
              spacing: { before: 70, after: 60, line: 225 },
              children: [
                makeTextRun("Petunjuk pengisian:", { bold: true, sizePt: 8.5 }),
                makeTextRun(
                  " Catat setiap tahap pengolahan secara terpisah. Satu baris = satu komponen menu dalam satu tahap. Suhu dicatat menggunakan termometer probe yang telah dikalibrasi. “Waktu mulai resting” adalah saat makanan selesai dimasak dan dipindahkan ke wadah resting; “waktu selesai resting” adalah saat komponen siap dilakukan pemorsian.",
                  { sizePt: 8.5 }
                ),
              ],
            })
          );

          const measureCells: AdaptiveCellMeasure[] = [
            { text: "No.", colStart: 0, colSpan: 1, bold: true },
            { text: "Tahap", colStart: 1, colSpan: 1, bold: true },
            { text: "Jenis Menu", colStart: 2, colSpan: 1, bold: true },
            { text: "Nama Menu / Olahan", colStart: 3, colSpan: 1, bold: true },
            { text: "Jumlah Produksi", colStart: 4, colSpan: 1, bold: true },
            { text: "Mulai Resting", colStart: 5, colSpan: 2, bold: true },
            { text: "Pukul", colStart: 5, colSpan: 1, bold: true },
            { text: "Suhu Makanan (°C)", colStart: 6, colSpan: 1, bold: true },
            { text: "Selesai Resting", colStart: 7, colSpan: 2, bold: true },
            { text: "Pukul", colStart: 7, colSpan: 1, bold: true },
            { text: "Suhu Makanan (°C)", colStart: 8, colSpan: 1, bold: true },
            { text: "Total Durasi Resting (menit)", colStart: 9, colSpan: 1, bold: true },
            { text: "Suhu Ruang (°C)", colStart: 10, colSpan: 1, bold: true },
            { text: "Keterangan / Tindakan Koreksi", colStart: 11, colSpan: 1, bold: true },
            { text: "Paraf", colStart: 12, colSpan: 1, bold: true },
          ];
          pendRows.forEach((r, rIdx) => {
            measureCells.push(
              { text: String(rIdx + 1), colStart: 0, colSpan: 1 },
              { text: r.tahap, colStart: 1, colSpan: 1 },
              { text: r.jenisMenu, colStart: 2, colSpan: 1 },
              { text: r.namaMenuOlahan, colStart: 3, colSpan: 1 },
              { text: r.jumlahProduksi, colStart: 4, colSpan: 1 },
              { text: r.mulaiPukul, colStart: 5, colSpan: 1 },
              { text: r.mulaiSuhu, colStart: 6, colSpan: 1 },
              { text: r.selesaiPukul, colStart: 7, colSpan: 1 },
              { text: r.selesaiSuhu, colStart: 8, colSpan: 1 },
              { text: r.durasiMenit, colStart: 9, colSpan: 1 },
              { text: r.suhuRuang, colStart: 10, colSpan: 1 },
              { text: r.keterangan, colStart: 11, colSpan: 1 }
            );
          });

          const uniformPt = computeAdaptiveTableFontPt({
            colWidthsTwips: colWidths,
            cells: measureCells,
            preferredPt: 9.5,
          });
          const lineSpacing = Math.round(Math.max(185, uniformPt * 23));
          const padH = Math.max(16, Math.round(uniformPt * 3.0));
          const padV = Math.max(26, Math.round(uniformPt * 4.5));

          const makeHeaderCell = (
            text: string,
            widthTwips: number,
            opts?: { rowSpan?: number; colSpan?: number }
          ) =>
            new TableCell({
              rowSpan: opts?.rowSpan,
              columnSpan: opts?.colSpan,
              width: { size: widthTwips, type: WidthType.DXA },
              borders: GRID_CELL_BORDERS,
              shading: { fill: "D9D9D9", type: ShadingType.CLEAR, color: "auto" },
              verticalAlign: VerticalAlign.CENTER,
              margins: { top: padV + 8, bottom: padV + 8, left: padH, right: padH },
              children: text.split("\n").map(
                (ln) =>
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    spacing: { before: 0, after: 0, line: lineSpacing },
                    children: [makeTextRun(ln, { bold: true, sizePt: uniformPt, color: "0F172A" })],
                  })
              ),
            });

          const hdrRow1 = new TableRow({
            tableHeader: true,
            cantSplit: true,
            children: [
              makeHeaderCell("No.", colWidths[0], { rowSpan: 2 }),
              makeHeaderCell("Tahap", colWidths[1], { rowSpan: 2 }),
              makeHeaderCell("Jenis Menu", colWidths[2], { rowSpan: 2 }),
              makeHeaderCell("Nama Menu / Olahan", colWidths[3], { rowSpan: 2 }),
              makeHeaderCell("Jumlah\nProduksi", colWidths[4], { rowSpan: 2 }),
              makeHeaderCell("Mulai Resting", colWidths[5] + colWidths[6], { colSpan: 2 }),
              makeHeaderCell("Selesai Resting", colWidths[7] + colWidths[8], { colSpan: 2 }),
              makeHeaderCell("Total Durasi\nResting\n(menit)", colWidths[9], { rowSpan: 2 }),
              makeHeaderCell("Suhu\nRuang\n(°C)", colWidths[10], { rowSpan: 2 }),
              makeHeaderCell("Keterangan /\nTindakan Koreksi", colWidths[11], { rowSpan: 2 }),
              makeHeaderCell("Paraf", colWidths[12], { rowSpan: 2 }),
            ],
          });

          const hdrRow2 = new TableRow({
            tableHeader: true,
            cantSplit: true,
            children: [
              makeHeaderCell("Pukul", colWidths[5]),
              makeHeaderCell("Suhu\nMakanan\n(°C)", colWidths[6]),
              makeHeaderCell("Pukul", colWidths[7]),
              makeHeaderCell("Suhu\nMakanan\n(°C)", colWidths[8]),
            ],
          });

          const bodyRows = pendRows.map(
            (r, rIdx) =>
              new TableRow({
                cantSplit: true,
                children: [
                  [String(rIdx + 1), AlignmentType.CENTER],
                  [r.tahap || "", AlignmentType.CENTER],
                  [r.jenisMenu || "", AlignmentType.LEFT],
                  [r.namaMenuOlahan || "", AlignmentType.LEFT],
                  [r.jumlahProduksi || "", AlignmentType.CENTER],
                  [r.mulaiPukul || "", AlignmentType.CENTER],
                  [r.mulaiSuhu || "", AlignmentType.CENTER],
                  [r.selesaiPukul || "", AlignmentType.CENTER],
                  [r.selesaiSuhu || "", AlignmentType.CENTER],
                  [r.durasiMenit || "", AlignmentType.CENTER],
                  [r.suhuRuang || "", AlignmentType.CENTER],
                  [r.keterangan || "", AlignmentType.LEFT],
                ]
                  .map(([val, align], cIdx) =>
                    new TableCell({
                      width: { size: colWidths[cIdx], type: WidthType.DXA },
                      borders: GRID_CELL_BORDERS,
                      verticalAlign: VerticalAlign.CENTER,
                      margins: { top: padV, bottom: padV, left: padH, right: padH },
                      children: [
                        new Paragraph({
                          alignment: align as (typeof AlignmentType)[keyof typeof AlignmentType],
                          spacing: { before: 0, after: 0, line: lineSpacing },
                          children: [
                            makeTextRun(String(val), {
                              sizePt: uniformPt,
                              bold: cIdx === 9 && Boolean(val),
                              color: "0F172A",
                            }),
                          ],
                        }),
                      ],
                    })
                  )
                  .concat(
                    new TableCell({
                      width: { size: colWidths[12], type: WidthType.DXA },
                      borders: GRID_CELL_BORDERS,
                      verticalAlign: VerticalAlign.CENTER,
                      margins: { top: padV, bottom: padV, left: padH, right: padH },
                      children: [
                        makePara(r.parafChecked ? "✓" : "", {
                          bold: true,
                          color: "047857",
                          align: AlignmentType.CENTER,
                          sizePt: uniformPt + 1,
                          spaceAfter: 0,
                        }),
                      ],
                    })
                  ),
              })
          );

          pendChildren.push(
            new Table({
              width: { size: pw, type: WidthType.DXA },
              layout: TableLayoutType.FIXED,
              columnWidths: colWidths,
              rows: [hdrRow1, hdrRow2, ...bodyRows],
            })
          );

          pendChildren.push(
            new Paragraph({
              spacing: { before: 80, after: 70, line: 225 },
              children: [
                makeTextRun("Catatan penting:", { bold: true, sizePt: 8.5 }),
                makeTextRun(
                  " Formulir ini merekam proses per tahap. Nomor tahap harus konsisten dengan identifikasi tahap pada proses memasak, pemorsian, dan pencatatan pengiriman agar keterlacakan (traceability) terjaga.",
                  { sizePt: 8.5 }
                ),
              ],
            })
          );

          pendChildren.push(
            new Table({
              width: { size: pw, type: WidthType.DXA },
              layout: TableLayoutType.FIXED,
              columnWidths: [pw],
              rows: [
                new TableRow({
                  cantSplit: true,
                  children: [
                    new TableCell({
                      width: { size: pw, type: WidthType.DXA },
                      borders: GRID_CELL_BORDERS,
                      shading: { fill: "F8FAFC", type: ShadingType.CLEAR, color: "auto" },
                      margins: { top: 60, bottom: 60, left: 100, right: 100 },
                      children: [
                        makePara(
                          "RUJUKAN STANDAR SOP PENDINGINAN MAKANAN (PROGRAM MBG / BGN & PERMENKES JASABOGA)",
                          { bold: true, sizePt: 8, color: "0F172A", spaceAfter: 40 }
                        ),
                        ...PENDINGINAN_SOP_REFERENCE_ITEMS.map(
                          (ref) =>
                            new Paragraph({
                              spacing: { before: 0, after: 20, line: 210 },
                              children: [
                                makeTextRun(`${ref.label}: `, { bold: true, sizePt: 8, color: "0F172A" }),
                                makeTextRun(ref.standard, { sizePt: 8, color: "1E293B" }),
                              ],
                            })
                        ),
                      ],
                    }),
                  ],
                }),
              ],
            })
          );

          const sigPend = buildSignatureTable(profile, dateFormatted, pw, sigCache, "sop_pendinginan");
          if (sigPend) pendChildren.push(sigPend);
        });

        pushDocSection(fcLandscapeGeom, "landscape", pendChildren, true);
      }

      if (!sopSubStarted && filteredSavedSopArchives.length === 0) {
        startStdSubSection();
        stdChildren.push(
          makeSectionBanner(
            "SEMUA FORM SOP (7 FORMULIR LENGKAP)",
            `Uji Organoleptik, Checklist Pemorsian, Sampel Makanan, Penyimpanan Chiller, Suhu Masak, Suhu & Pendinginan & Suhu Masuk Ompreng • ${rangeLabel}`,
            contentWidthTwips
          )
        );
        stdChildren.push(makePara("Belum ada data atau lembar kerja Form SOP pada rentang tanggal terpilih.", { sizePt: 11, color: "64748B", spaceBefore: 60 }));
      }
    }
  }

  flushStdSection();

  if (sections.length === 0) {
    pushDocSection(stdGeom, orientation, [makePara("Tidak ada konten laporan.", { sizePt: 11 })], true);
  }

  const doc = new Document({
    creator: profile.namaLembaga || "SISPERMBG",
    title: documentTitle || `Laporan Terpadu SISPERMBG (${rangeLabel})`,
    description: `Arsip Dokumen SPPG ${profile.namaLembaga || ""} - ${rangeLabel}`,
    sections,
  });

  const blob = await Packer.toBlob(doc);
  const rawName =
    (documentTitle || `Laporan_SISPERMBG_${normRange.start || "Semua"}_sd_${normRange.end || "Semua"}`)
      .replace(/[\\/:*?"<>|]+/g, "_")
      .replace(/\s+/g, "_")
      .slice(0, 80) + `_${paperSize}_${orientation === "landscape" ? "Lanskap" : "Potret"}.docx`;

  return { blob, filename: rawName };
}
