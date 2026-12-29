/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { jsPDF } from "jspdf";
import {
  DEFAULT_SIGNATURE_CONFIG,
  DEFAULT_UNIFIED_KOP_CONFIG,
  SPPGProfile,
  UnifiedKopConfig,
} from "../types";
import { JUKNIS_RUJUKAN_LIST } from "../tkpiData";
import { formatIndonesianDate } from "../utils/menuSchedule";
import { formatRupiah } from "../utils/calc";
import { PENDINGINAN_SOP_REFERENCE_ITEMS } from "../utils/sopAutoHelpers";
import { resolvePresetSigners, SignatureDocPresetKey } from "../utils/signaturePresets";
import { HandbookLogoCrop } from "./handbookCoverExport";
import { renderHandbookPosterToPng } from "./handbookPosterCanvas";
import type {
  ArchivePaperOrientation,
  CompleteArchiveDayEntry,
  SevenFolderArchiveBundle,
  StandardizedFolderId,
} from "./googleDocs";
import {
  buildDashboardExportRows,
  computeLiveHandbookStatsFromBundle,
  filterSavedArchivesByDateRange,
  formatArchiveRangeLabel,
  formatCoverPeriodLabel,
  loadStoredHandbookCoverState,
  normalizeDateRange,
  resolveSopPeriodMeta,
  STANDARDIZED_ARCHIVE_FOLDERS,
} from "./googleDocs";

export type ArchiveCategory = "jumlah_pm" | "menu" | "food_cost" | "nota_pesanan";

export interface ArchivePMRecord {
  totalPM: number;
  totalKecil: number;
  totalBesar: number;
  totalAlergi: number;
  rows: Array<{
    label: string;
    porsiKecil: number;
    porsiBesar: number;
    alergiKecil: number;
    alergiBesar: number;
    total: number;
  }>;
}

export interface ArchiveMenuPlanRecord {
  planTitle: string;
  dietType: string;
  sasaranLabel: string;
  namaMenu: string;
  karbohidrat: string;
  laukHewani: string;
  laukNabati: string;
  sayur: string;
  buah: string;
  susu: string;
}

export interface ArchiveFoodCostSection {
  jenisMenu: string;
  namaMenu: string;
  bufferPct: number;
  bumbuPct?: number;
  pmKecil: number;
  pmBesar: number;
  rabTotal: number;
  actualTotal: number;
  costPerPorsiKecil: number;
  costPerPorsiBesar: number;
  energiBesar: number;
  proteinBesar: number;
  energiKecil: number;
  proteinKecil: number;
  planningMode?: "with_bumbu_10" | "all_ingredients";
  kriteriaPm?: string;
  headerPotong?: string;
  headerEkor?: string;
  plafonBesar?: number;
  plafonKecil?: number;
  totalBahanBesar?: number;
  bumbuBesar?: number;
  subtotalBesar?: number;
  totalBahanKecil?: number;
  bumbuKecil?: number;
  subtotalKecil?: number;
  akgLabelBesar?: string;
  akgLabelKecil?: string;
  akgTargetsBesar?: {
    energi: number;
    protein: number;
    lemak: number;
    kh: number;
    serat: number;
  };
  akgTargetsKecil?: {
    energi: number;
    protein: number;
    lemak: number;
    kh: number;
    serat: number;
  };
  bahanBesar: Array<{
    nama: string;
    beratBB: number;
    urt: string;
    energi?: number;
    protein?: number;
    lemak?: number;
    kh?: number;
    serat?: number;
    bdd?: number;
    beratKotor?: number;
    totalKebutuhanGram?: number;
    kebutuhanKg: number;
    potong?: number | string;
    ekor?: number | string;
    buah?: number | string;
    jumlahBuffer: number;
    hargaSatuan: number;
    hargaTotal: number;
  }>;
  bahanKecil: Array<{
    nama: string;
    beratBB: number;
    urt: string;
    energi?: number;
    protein?: number;
    lemak?: number;
    kh?: number;
    serat?: number;
    bdd?: number;
    beratKotor?: number;
    totalKebutuhanGram?: number;
    kebutuhanKg: number;
    potong?: number | string;
    ekor?: number | string;
    buah?: number | string;
    jumlahBuffer: number;
    hargaSatuan: number;
    hargaTotal: number;
  }>;
}

export interface ArchiveNotaItemRecord {
  nama: string;
  jumlah: number;
  satuan: string;
  hargaSatuan: number;
  total: number;
}

export interface DailyArchiveEntry {
  id: string;
  monthKey: string; // YYYY-MM
  dateStr: string; // YYYY-MM-DD
  hariKe: number;
  primaryMenuName: string;
  sourceLabel: string; // "Perencanaan Aktif" or saved period name
  pm: ArchivePMRecord;
  menus: ArchiveMenuPlanRecord[];
  foodCosts: ArchiveFoodCostSection[];
  notaItems: ArchiveNotaItemRecord[];
  notaTotalBelanja: number;
}

export interface ArchivePdfOptions {
  entry: DailyArchiveEntry;
  category: ArchiveCategory;
  profile: SPPGProfile;
  kopLines: [string, string, string, string];
  leftLogo?: string;
  rightLogo?: string;
  kopConfig?: UnifiedKopConfig;
  paperSize?: "A4" | "F4";
}

const CATEGORY_TITLES: Record<ArchiveCategory, string> = {
  jumlah_pm: "ARSIP JUMLAH PENERIMA MANFAAT (PM)",
  menu: "ARSIP PERENCANAAN MASTER MENU HARIAN",
  food_cost: "ARSIP KALKULASI FOOD COST & KECUKUPAN GIZI",
  nota_pesanan: "ARSIP NOTA PESANAN LOGISTIK BAHAN MAKANAN",
};

const CATEGORY_FILENAME_PREFIX: Record<ArchiveCategory, string> = {
  jumlah_pm: "Jumlah_PM",
  menu: "Master_Menu",
  food_cost: "Food_Cost",
  nota_pesanan: "Nota_Pesanan",
};

export function buildArchivePdfFilename(entry: DailyArchiveEntry, category: ArchiveCategory): string {
  const safeMenu = (entry.primaryMenuName || `Menu_Hari_${entry.hariKe}`)
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, "_")
    .slice(0, 48);
  const safeDate = entry.dateStr || `Hari_${entry.hariKe}`;
  return `${CATEGORY_FILENAME_PREFIX[category]}_${safeDate}_${safeMenu}.pdf`;
}

function tryAddDataImage(
  pdf: jsPDF,
  src: string | undefined,
  x: number,
  y: number,
  widthMm: number,
  heightMm: number
) {
  if (!src || !src.startsWith("data:image/")) return;
  try {
    const isJpeg = src.includes("image/jpeg") || src.includes("image/jpg");
    const isWebp = src.includes("image/webp");
    const fmt = isJpeg ? "JPEG" : isWebp ? "WEBP" : "PNG";
    pdf.addImage(src, fmt, x, y, widthMm, heightMm);
  } catch {
    // Skip invalid or unsupported embedded logo image gracefully
  }
}

interface KopDrawAssets {
  leftLogo?: string;
  rightLogo?: string;
  kopConfig?: UnifiedKopConfig;
}

function drawKopHeader(
  pdf: jsPDF,
  kopLines: [string, string, string, string],
  profile: SPPGProfile,
  subtitle: string,
  assets?: KopDrawAssets
): number {
  const pageWidth = pdf.internal.pageSize.getWidth();
  const centerX = pageWidth / 2;
  let y = 13;

  const isLinkedDoc = assets?.kopConfig ? assets.kopConfig.linkedDocs?.arsip !== false : true;
  const showLeftLogo = isLinkedDoc && (assets?.kopConfig?.linkLeftLogo ?? true) && !!assets?.leftLogo;
  const showRightLogo = isLinkedDoc && (assets?.kopConfig?.linkRightLogo ?? true) && !!assets?.rightLogo;

  const leftMm = Math.min(24, Math.max(11, ((assets?.kopConfig?.leftLogoWidth || 56) / 56) * 16));
  const rightMm = Math.min(24, Math.max(11, ((assets?.kopConfig?.rightLogoWidth || 56) / 56) * 16));

  if (showLeftLogo) {
    tryAddDataImage(pdf, assets?.leftLogo, 14, 10, leftMm, leftMm);
  }
  if (showRightLogo) {
    tryAddDataImage(pdf, assets?.rightLogo, pageWidth - 14 - rightMm, 10, rightMm, rightMm);
  }

  const textPadding = Math.max(showLeftLogo ? leftMm + 4 : 0, showRightLogo ? rightMm + 4 : 0);
  const maxTextWidth = Math.max(80, pageWidth - 28 - textPadding * 2);

  pdf.setTextColor(15, 23, 42);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(12);
  pdf.text((kopLines[0] || "BADAN GIZI NASIONAL").toUpperCase(), centerX, y, { align: "center" });
  y += 5;

  pdf.setFontSize(10.5);
  pdf.text((kopLines[1] || "SATUAN PELAYANAN PEMENUHAN GIZI").toUpperCase(), centerX, y, { align: "center" });
  y += 5;

  pdf.setFontSize(11);
  pdf.text((kopLines[2] || profile.namaLembaga || "SPPG").toUpperCase(), centerX, y, { align: "center" });
  y += 4.5;

  pdf.setFont("helvetica", "italic");
  pdf.setFontSize(8.5);
  pdf.setTextColor(71, 85, 105);
  const line4 = kopLines[3] || `Alamat: ${profile.alamat || "-"}`;
  const wrappedKop4 = pdf.splitTextToSize(line4, maxTextWidth);
  pdf.text(wrappedKop4, centerX, y, { align: "center" });
  y = Math.max(y + wrappedKop4.length * 3.8 + 2, showLeftLogo || showRightLogo ? 10 + Math.max(leftMm, rightMm) + 2 : 0);

  pdf.setDrawColor(15, 23, 42);
  pdf.setLineWidth(0.7);
  pdf.line(14, y, pageWidth - 14, y);
  pdf.setLineWidth(0.2);
  pdf.line(14, y + 1.2, pageWidth - 14, y + 1.2);
  y += 6.5;

  // Document Banner
  pdf.setFillColor(17, 36, 97);
  pdf.roundedRect(14, y, pageWidth - 28, 8.5, 1.5, 1.5, "F");
  pdf.setTextColor(255, 255, 255);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(10);
  pdf.text(subtitle, centerX, y + 5.7, { align: "center" });
  y += 12.5;

  return y;
}

function drawMetaBox(pdf: jsPDF, entry: DailyArchiveEntry, profile: SPPGProfile, startY: number): number {
  const pageWidth = pdf.internal.pageSize.getWidth();
  const boxWidth = pageWidth - 28;
  const formattedDate = formatIndonesianDate(entry.dateStr) || entry.dateStr;

  pdf.setFillColor(248, 250, 252);
  pdf.setDrawColor(203, 213, 225);
  pdf.roundedRect(14, startY, boxWidth, 18.5, 1.5, 1.5, "FD");

  pdf.setTextColor(30, 41, 59);
  pdf.setFontSize(8.5);

  pdf.setFont("helvetica", "bold");
  pdf.text("Tanggal Perencanaan :", 18, startY + 5.5);
  pdf.setFont("helvetica", "normal");
  pdf.text(`${formattedDate} (Hari Ke-${entry.hariKe})`, 56, startY + 5.5);

  pdf.setFont("helvetica", "bold");
  pdf.text("Nama Menu Utama :", 18, startY + 11);
  pdf.setFont("helvetica", "normal");
  const menuText = pdf.splitTextToSize(entry.primaryMenuName || `Menu Hari Ke-${entry.hariKe}`, boxWidth - 46);
  pdf.text(menuText[0] || "-", 56, startY + 11);

  pdf.setFont("helvetica", "bold");
  pdf.text("SPPG / Sumber Arsip :", 18, startY + 16);
  pdf.setFont("helvetica", "normal");
  const idPart = profile.idSPPG ? ` [ID: ${profile.idSPPG}]` : "";
  pdf.text(`${profile.namaLembaga || "-"}${idPart}  •  ${entry.sourceLabel}`, 56, startY + 16);

  return startY + 23;
}

function addSameOrientationPage(pdf: jsPDF): void {
  const pw = pdf.internal.pageSize.getWidth();
  const ph = pdf.internal.pageSize.getHeight();
  const minDim = Math.min(pw, ph);
  const maxDim = Math.max(pw, ph);
  pdf.addPage([minDim, maxDim], pw > ph ? "landscape" : "portrait");
}

function ensurePageSpace(
  pdf: jsPDF,
  currentY: number,
  neededHeight: number,
  kopLines: [string, string, string, string],
  profile: SPPGProfile,
  subtitle: string,
  assets?: KopDrawAssets
): number {
  const pageHeight = pdf.internal.pageSize.getHeight();
  if (currentY + neededHeight <= pageHeight - 16) {
    return currentY;
  }
  addSameOrientationPage(pdf);
  return drawKopHeader(pdf, kopLines, profile, subtitle, assets);
}

function drawSimpleTable(
  pdf: jsPDF,
  startY: number,
  rawColumns: Array<{ label: string; width: number; align?: "left" | "center" | "right" }>,
  rows: Array<string[]>,
  kopLines: [string, string, string, string],
  profile: SPPGProfile,
  subtitle: string,
  assets?: KopDrawAssets,
  tableOpts?: {
    headerFill?: [number, number, number];
    headerTextColor?: [number, number, number];
  }
): number {
  let y = startY;
  const startX = 14;
  const targetWidth = pdf.internal.pageSize.getWidth() - 28;
  const rawTotal = rawColumns.reduce((acc, c) => acc + c.width, 0) || targetWidth;
  const scaleFactor = targetWidth / rawTotal;
  const columns = rawColumns.map((c) => ({ ...c, width: c.width * scaleFactor }));
  const totalWidth = columns.reduce((acc, c) => acc + c.width, 0);

  const [hr, hg, hb] = tableOpts?.headerFill || [226, 232, 240];
  const [tr, tg, tb] = tableOpts?.headerTextColor || [15, 23, 42];

  const drawHeaderRow = (curY: number) => {
    pdf.setFillColor(hr, hg, hb);
    pdf.setDrawColor(148, 163, 184);
    pdf.rect(startX, curY, totalWidth, 7, "FD");
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(8);
    pdf.setTextColor(tr, tg, tb);

    let x = startX;
    columns.forEach((col) => {
      if (col.align === "right") {
        pdf.text(col.label, x + col.width - 2, curY + 4.7, { align: "right" });
      } else if (col.align === "center") {
        pdf.text(col.label, x + col.width / 2, curY + 4.7, { align: "center" });
      } else {
        pdf.text(col.label, x + 2, curY + 4.7);
      }
      pdf.line(x, curY, x, curY + 7);
      x += col.width;
    });
    pdf.line(startX + totalWidth, curY, startX + totalWidth, curY + 7);
    return curY + 7;
  };

  y = ensurePageSpace(pdf, y, 16, kopLines, profile, subtitle, assets);
  y = drawHeaderRow(y);

  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(8);

  rows.forEach((row, rIdx) => {
    const cellLines = row.map((cell, cIdx) =>
      pdf.splitTextToSize(String(cell ?? "-"), Math.max(columns[cIdx].width - 3.5, 6))
    );
    const maxLines = Math.max(1, ...cellLines.map((l) => l.length));
    const rowHeight = Math.max(6, maxLines * 3.6 + 2.5);

    if (y + rowHeight > pdf.internal.pageSize.getHeight() - 16) {
      addSameOrientationPage(pdf);
      y = drawKopHeader(pdf, kopLines, profile, subtitle, assets);
      y = drawHeaderRow(y);
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(8);
    }

    if (rIdx % 2 === 1) {
      pdf.setFillColor(248, 250, 252);
      pdf.rect(startX, y, totalWidth, rowHeight, "F");
    }
    pdf.setDrawColor(203, 213, 225);
    pdf.rect(startX, y, totalWidth, rowHeight, "S");

    let x = startX;
    pdf.setTextColor(30, 41, 59);
    columns.forEach((col, cIdx) => {
      const lines = cellLines[cIdx];
      lines.forEach((ln: string, lineIdx: number) => {
        const textY = y + 4.1 + lineIdx * 3.6;
        if (col.align === "right") {
          pdf.text(ln, x + col.width - 2, textY, { align: "right" });
        } else if (col.align === "center") {
          pdf.text(ln, x + col.width / 2, textY, { align: "center" });
        } else {
          pdf.text(ln, x + 2, textY);
        }
      });
      pdf.line(x, y, x, y + rowHeight);
      x += col.width;
    });
    pdf.line(startX + totalWidth, y, startX + totalWidth, y + rowHeight);
    y += rowHeight;
  });

  return y + 4;
}

function drawSignatureFooter(pdf: jsPDF, profile: SPPGProfile, startY: number): void {
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  let y = startY + 6;
  if (y + 28 > pageHeight - 10) {
    pdf.addPage();
    y = 22;
  }

  pdf.setTextColor(30, 41, 59);
  pdf.setFontSize(8.5);
  pdf.setFont("helvetica", "normal");
  pdf.text("Mengetahui,", 26, y);
  pdf.text("Disusun Oleh,", pageWidth - 68, y);

  pdf.setFont("helvetica", "bold");
  pdf.text("Kepala Satuan Pelayanan (SPPG)", 26, y + 4.5);
  pdf.text("Ahli Gizi / Nutritionist", pageWidth - 68, y + 4.5);

  pdf.text(profile.namaKepala || "(....................................)", 26, y + 20);
  pdf.text(profile.namaAhliGizi || "(....................................)", pageWidth - 68, y + 20);

  pdf.setFont("helvetica", "italic");
  pdf.setFontSize(7);
  pdf.setTextColor(100, 116, 139);
  pdf.text(
    `Diarsipkan secara otomatis oleh SISPERMBG pada ${new Date().toLocaleString("id-ID")}`,
    14,
    pageHeight - 8
  );
}

export function generateArchivePdfBlob(options: ArchivePdfOptions): Blob {
  const { entry, category, profile, kopLines, leftLogo, rightLogo, kopConfig, paperSize = "A4" } = options;
  const assets: KopDrawAssets = { leftLogo, rightLogo, kopConfig };

  // Wide multi-column worksheets automatically switch to Landscape; compact reports stay Portrait
  const orientation: "portrait" | "landscape" =
    category === "menu" || category === "food_cost" ? "landscape" : "portrait";
  const format: "a4" | [number, number] = paperSize === "F4" ? [215, 330] : "a4";

  const pdf = new jsPDF({ orientation, unit: "mm", format });
  const title = CATEGORY_TITLES[category];

  let y = drawKopHeader(pdf, kopLines, profile, title, assets);
  y = drawMetaBox(pdf, entry, profile, y);

  if (category === "jumlah_pm") {
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(9.5);
    pdf.setTextColor(15, 23, 42);
    pdf.text(
      `Ringkasan Penerima Manfaat: Total ${entry.pm.totalPM} PM (Porsi Kecil: ${entry.pm.totalKecil} | Porsi Besar: ${entry.pm.totalBesar} | Alergi: ${entry.pm.totalAlergi})`,
      14,
      y
    );
    y += 5;

    const rows =
      entry.pm.rows.length > 0
        ? entry.pm.rows.map((r, idx) => [
            String(idx + 1),
            r.label,
            String(r.porsiKecil),
            String(r.porsiBesar),
            String(r.alergiKecil + r.alergiBesar),
            String(r.total),
          ])
        : [["-", "Belum ada data kelompok sasaran", "0", "0", "0", "0"]];

    y = drawSimpleTable(
      pdf,
      y,
      [
        { label: "No", width: 10, align: "center" },
        { label: "Kelompok Sasaran Penerima Manfaat", width: 88, align: "left" },
        { label: "Porsi Kecil", width: 22, align: "center" },
        { label: "Porsi Besar", width: 22, align: "center" },
        { label: "Alergi", width: 18, align: "center" },
        { label: "Total PM", width: 22, align: "center" },
      ],
      rows,
      kopLines,
      profile,
      title,
      assets
    );
  } else if (category === "menu") {
    const rows =
      entry.menus.length > 0
        ? entry.menus.map((m, idx) => [
            String(idx + 1),
            `${m.planTitle} (${m.dietType})\n${m.sasaranLabel}`,
            m.namaMenu || "-",
            m.karbohidrat || "-",
            m.laukHewani || "-",
            m.laukNabati || "-",
            m.sayur || "-",
            [m.buah, m.susu].filter(Boolean).join(" / ") || "-",
          ])
        : [["-", "-", "Belum ada susunan menu pada tanggal ini", "-", "-", "-", "-", "-"]];

    y = drawSimpleTable(
      pdf,
      y,
      [
        { label: "No", width: 10, align: "center" },
        { label: "Kategori / Kelompok", width: 42, align: "left" },
        { label: "Nama Menu", width: 42, align: "left" },
        { label: "Pokok", width: 32, align: "left" },
        { label: "L. Hewani", width: 36, align: "left" },
        { label: "L. Nabati", width: 34, align: "left" },
        { label: "Sayur", width: 36, align: "left" },
        { label: "Buah / Susu", width: 36, align: "left" },
      ],
      rows,
      kopLines,
      profile,
      title,
      assets
    );
  } else if (category === "food_cost") {
    if (entry.foodCosts.length === 0) {
      pdf.setFont("helvetica", "italic");
      pdf.setFontSize(9);
      pdf.text("Belum ada data Food Cost pada tanggal perencanaan ini.", 14, y + 4);
      y += 12;
    } else {
      entry.foodCosts.forEach((fc) => {
        y = ensurePageSpace(pdf, y, 24, kopLines, profile, title, assets);
        pdf.setFillColor(238, 242, 255);
        pdf.roundedRect(14, y, pdf.internal.pageSize.getWidth() - 28, 12, 1.5, 1.5, "F");
        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(8.5);
        pdf.setTextColor(30, 58, 138);
        const bumbuTag = fc.bumbuPct !== undefined ? `  |  Bumbu: ${fc.bumbuPct}%` : "";
        pdf.text(
          `Kategori: ${fc.jenisMenu}  |  Menu: ${fc.namaMenu || entry.primaryMenuName}  |  Susut/Rusak: ${fc.bufferPct}%${bumbuTag}`,
          17,
          y + 4.8
        );
        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(8);
        pdf.setTextColor(51, 65, 85);
        pdf.text(
          `PM Besar: ${fc.pmBesar} (${formatRupiah(fc.costPerPorsiBesar)}/porsi)  |  PM Kecil: ${fc.pmKecil} (${formatRupiah(fc.costPerPorsiKecil)}/porsi)  |  RAB: ${formatRupiah(fc.rabTotal)}  |  Realisasi: ${formatRupiah(fc.actualTotal)}`,
          17,
          y + 9.5
        );
        y += 15;

        const renderPorsiSection = (
          label: string,
          items: ArchiveFoodCostSection["bahanBesar"],
          energi: number,
          protein: number
        ) => {
          y = ensurePageSpace(pdf, y, 14, kopLines, profile, title, assets);
          pdf.setFont("helvetica", "bold");
          pdf.setFontSize(8.5);
          pdf.setTextColor(15, 23, 42);
          pdf.text(
            `${label} (Energi: ${energi.toFixed(0)} kkal | Protein: ${protein.toFixed(1)} g)`,
            14,
            y
          );
          y += 3;

          const rows =
            items.length > 0
              ? items.map((b, i) => [
                  String(i + 1),
                  b.nama || "-",
                  `${b.beratBB} g`,
                  b.urt || "-",
                  `${b.kebutuhanKg.toFixed(2)} Kg`,
                  `${b.jumlahBuffer.toFixed(1)}`,
                  formatRupiah(b.hargaSatuan),
                  formatRupiah(b.hargaTotal),
                ])
              : [["-", "Tidak ada bahan", "-", "-", "-", "-", "-", "-"]];

          y = drawSimpleTable(
            pdf,
            y,
            [
              { label: "No", width: 12, align: "center" },
              { label: "Nama Bahan", width: 78, align: "left" },
              { label: "BB", width: 22, align: "center" },
              { label: "URT", width: 32, align: "center" },
              { label: "Keb. Kg", width: 28, align: "right" },
              { label: "Jml+Buf", width: 28, align: "right" },
              { label: "Harga", width: 34, align: "right" },
              { label: "Total", width: 35, align: "right" },
            ],
            rows,
            kopLines,
            profile,
            title,
            assets
          );
        };

        if (fc.bahanBesar.length > 0 || fc.pmBesar > 0) {
          renderPorsiSection("Porsi Besar", fc.bahanBesar, fc.energiBesar, fc.proteinBesar);
        }
        if (fc.bahanKecil.length > 0 || fc.pmKecil > 0) {
          renderPorsiSection("Porsi Kecil", fc.bahanKecil, fc.energiKecil, fc.proteinKecil);
        }
      });
    }
  } else if (category === "nota_pesanan") {
    const rows =
      entry.notaItems.length > 0
        ? entry.notaItems.map((n, idx) => [
            String(idx + 1),
            n.nama,
            String(n.jumlah),
            n.satuan || "Kg",
            formatRupiah(n.hargaSatuan),
            formatRupiah(n.total),
          ])
        : [["-", "Belum ada item pesanan bahan makanan pada tanggal ini", "-", "-", "-", "-"]];

    y = drawSimpleTable(
      pdf,
      y,
      [
        { label: "No", width: 12, align: "center" },
        { label: "Uraian Jenis Bahan Makanan", width: 76, align: "left" },
        { label: "Jumlah", width: 20, align: "center" },
        { label: "Satuan", width: 20, align: "center" },
        { label: "Harga Satuan", width: 26, align: "right" },
        { label: "Total Harga", width: 28, align: "right" },
      ],
      rows,
      kopLines,
      profile,
      title,
      assets
    );

    y = ensurePageSpace(pdf, y, 12, kopLines, profile, title, assets);
    pdf.setFillColor(236, 253, 245);
    pdf.setDrawColor(16, 185, 129);
    pdf.roundedRect(14, y, pdf.internal.pageSize.getWidth() - 28, 9, 1.5, 1.5, "FD");
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(9.5);
    pdf.setTextColor(6, 95, 70);
    pdf.text("TOTAL BELANJA NOTA PESANAN:", 18, y + 6);
    pdf.text(formatRupiah(entry.notaTotalBelanja), pdf.internal.pageSize.getWidth() - 18, y + 6, {
      align: "right",
    });
    y += 12;
  }

  drawSignatureFooter(pdf, profile, y);
  return pdf.output("blob");
}

// =========================================================================
// COMPLETE MULTI-SECTION ARCHIVE PDF EXPORTER (HARIAN / MINGGUAN / BULANAN)
// =========================================================================

export interface CompleteArchivePdfParams {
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

export function triggerPdfDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function pdfSafe(val: unknown): string {
  return String(val ?? "")
    .replace(/\u2022/g, "|")
    .replace(/\u00b7/g, "-")
    .replace(/\u2192/g, "->")
    .replace(/\u2264/g, "<=")
    .replace(/\u2265/g, ">=")
    .replace(/\u2713|\u2714/g, "Sudah")
    .replace(/\u2013|\u2014/g, "-")
    .replace(/\u201c|\u201d/g, '"')
    .replace(/\u2018|\u2019/g, "'")
    .replace(/[^\x09\x0A\x0D\x20-\xFF]/g, "");
}

interface ResolvedPdfImage {
  dataUrl: string;
  width: number;
  height: number;
}

async function resolvePdfImage(
  src: string | undefined,
  cache: Map<string, ResolvedPdfImage | null>
): Promise<ResolvedPdfImage | null> {
  if (!src || !src.trim()) return null;
  const key = src.trim();
  if (cache.has(key)) return cache.get(key) || null;

  try {
    let workingSrc = key;
    if (key.startsWith("/")) {
      const res = await fetch(key);
      if (!res.ok) {
        cache.set(key, null);
        return null;
      }
      const blob = await res.blob();
      workingSrc = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(typeof reader.result === "string" ? reader.result : "");
        reader.onerror = () => reject(new Error("read failed"));
        reader.readAsDataURL(blob);
      });
    }

    const loaded = await new Promise<ResolvedPdfImage | null>((resolve) => {
      const img = new Image();
      if (!workingSrc.startsWith("data:")) {
        img.crossOrigin = "anonymous";
      }
      img.onload = () => {
        try {
          const w = img.naturalWidth || img.width || 240;
          const h = img.naturalHeight || img.height || 180;
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            resolve(null);
            return;
          }
          ctx.drawImage(img, 0, 0, w, h);
          const pngDataUrl = canvas.toDataURL("image/png");
          resolve({ dataUrl: pngDataUrl, width: w, height: h });
        } catch {
          if (workingSrc.startsWith("data:image/png") || workingSrc.startsWith("data:image/jpeg")) {
            resolve({
              dataUrl: workingSrc,
              width: img.naturalWidth || 240,
              height: img.naturalHeight || 180,
            });
          } else {
            resolve(null);
          }
        }
      };
      img.onerror = () => resolve(null);
      img.src = workingSrc;
    });

    cache.set(key, loaded);
    return loaded;
  } catch {
    cache.set(key, null);
    return null;
  }
}

export async function generateCompleteArchivePdfBlob(
  params: CompleteArchivePdfParams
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
    throw new Error("Pilih minimal 1 bagian laporan sebelum mengunduh PDF.");
  }

  const orderedDays = [...filteredDays].sort(
    (a, b) => a.dateStr.localeCompare(b.dateStr) || a.hariKe - b.hariKe
  );

  const normRange = normalizeDateRange(startDate, endDate);
  const rangeLabel = pdfSafe(formatArchiveRangeLabel(normRange.start, normRange.end));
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

  const imgCache = new Map<string, ResolvedPdfImage | null>();
  const [resolvedLeftLogo, resolvedRightLogo] = await Promise.all([
    resolvePdfImage(leftLogo, imgCache),
    resolvePdfImage(rightLogo, imgCache),
  ]);

  const assets: KopDrawAssets = {
    leftLogo: resolvedLeftLogo?.dataUrl,
    rightLogo: resolvedRightLogo?.dataUrl,
    kopConfig,
  };

  // Pre-resolve signature images & IKSS photos & Cover Poster
  const ttd = profile.ttdConfig || DEFAULT_SIGNATURE_CONFIG;
  const sigSrcs = [
    ttd.ttdImageKepala,
    ttd.ttdImageAhliGizi,
    ttd.ttdImageAkuntan,
    ttd.ttdImageYayasan,
    ttd.ttdImageChef,
    ttd.ttdImageAsistenLapangan,
  ].filter(Boolean) as string[];

  const ikssPhotoSrcs = orderedFolders.includes("ikss")
    ? orderedDays.flatMap((d) => (d.ikssPhotos || []).map((p) => p.imageUrl)).filter(Boolean)
    : [];

  await Promise.all([
    ...sigSrcs.map((s) => resolvePdfImage(s, imgCache)),
    ...ikssPhotoSrcs.map((s) => resolvePdfImage(s, imgCache)),
  ]);

  let coverPoster: ResolvedPdfImage | null = null;
  const rawCoverState = orderedFolders.includes("cover_handbook")
    ? loadStoredHandbookCoverState(profile, userEmail)
    : undefined;
  const coverState = rawCoverState
    ? {
        ...rawCoverState,
        periodLabel: formatCoverPeriodLabel(
          normRange.start,
          normRange.end,
          rawCoverState.periodLabel
        ),
      }
    : undefined;
  if (coverState) {
    try {
      const liveStats = computeLiveHandbookStatsFromBundle(bundle, orderedDays, {
        startDate: normRange.start,
        endDate: normRange.end,
      });
      const rendered = await renderHandbookPosterToPng({
        state: coverState,
        sectionId: "cover_utama",
        leftLogo: resolvedLeftLogo?.dataUrl || leftLogo,
        rightLogo: resolvedRightLogo?.dataUrl || rightLogo,
        leftLogoCrop,
        rightLogoCrop,
        orientation,
        stats: liveStats,
      });
      coverPoster = await resolvePdfImage(rendered.dataUrl, imgCache);
    } catch {
      coverPoster = null;
    }
  }

  const format: "a4" | [number, number] = paperSize === "F4" ? [215, 330] : "a4";
  const initialOrient: "portrait" | "landscape" =
    orderedFolders[0] === "food_cost" && !includeDashboardSummary ? "landscape" : orientation;
  const pdf = new jsPDF({ orientation: initialOrient, unit: "mm", format });

  const getW = () => pdf.internal.pageSize.getWidth();
  const getH = () => pdf.internal.pageSize.getHeight();
  const getContentW = () => getW() - 28;

  let hasStartedAnyPage = false;
  let coverPageNumber: number | null = null;

  const startSectionPage = (targetOrient: "portrait" | "landscape" = orientation) => {
    if (!hasStartedAnyPage) {
      hasStartedAnyPage = true;
      const curIsLand = getW() > getH();
      if ((targetOrient === "landscape") !== curIsLand) {
        pdf.addPage(format, targetOrient);
      }
      return;
    }
    pdf.addPage(format, targetOrient);
  };

  const drawBanner = (yPos: number, title: string, subtitle?: string): number => {
    const cw = getContentW();
    const h = subtitle ? 11.5 : 8.5;
    pdf.setFillColor(17, 36, 97);
    pdf.roundedRect(14, yPos, cw, h, 1.5, 1.5, "F");
    pdf.setTextColor(255, 255, 255);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(9.5);
    pdf.text(pdfSafe(title), 17, yPos + 5);
    if (subtitle) {
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(7.5);
      pdf.setTextColor(226, 232, 240);
      pdf.text(pdfSafe(subtitle), 17, yPos + 9.2);
    }
    return yPos + h + 3.5;
  };

  const drawSectionHeader = (bannerTitle: string, bannerSub?: string): number => {
    let curY = drawKopHeader(pdf, kopLines, profile, pdfSafe(bannerTitle), assets);
    if (bannerSub) {
      pdf.setFont("helvetica", "italic");
      pdf.setFontSize(8);
      pdf.setTextColor(71, 85, 105);
      pdf.text(pdfSafe(bannerSub), 14, curY - 1);
      curY += 3.5;
    }
    return curY;
  };

  const drawPresetSignature = (
    startY: number,
    sectionBanner: string,
    presetKey: SignatureDocPresetKey,
    dateLabel?: string
  ): number => {
    const resolved = resolvePresetSigners(profile, presetKey, dateLabel || rangeLabel);
    if (resolved.align === "none" || resolved.cols.length === 0) return startY;

    const hasDateTop = resolved.cols.some((c) => Boolean(c.dateTopLine));
    const hasMiddle = resolved.cols.some((c) => Boolean(c.middleLine));
    const hasSigImg = resolved.cols.some((c) => Boolean(c.ttdImage && imgCache.get(c.ttdImage)));
    const neededH = 12 + (hasDateTop ? 4 : 0) + (hasMiddle ? 4 : 0) + (hasSigImg ? 15 : 13);

    const yPos = ensurePageSpace(pdf, startY + 4, neededH, kopLines, profile, sectionBanner, assets);
    const curW = getW();
    const curContentW = getContentW();

    const drawSingleSignerColumn = (
      col: (typeof resolved.cols)[number],
      cx: number,
      maxColW: number
    ) => {
      let cy = yPos;
      pdf.setTextColor(15, 23, 42);
      pdf.setFontSize(7.5);

      if (hasDateTop) {
        pdf.setFont("helvetica", "normal");
        if (col.dateTopLine) {
          pdf.text(pdfSafe(col.dateTopLine), cx, cy, { align: "center", maxWidth: maxColW });
        }
        cy += 3.8;
      }

      if (col.prefix) {
        pdf.setFont("helvetica", "normal");
        pdf.text(pdfSafe(col.prefix), cx, cy, { align: "center", maxWidth: maxColW });
      }
      cy += 3.8;

      if (hasMiddle) {
        if (col.middleLine) {
          pdf.setFont("helvetica", "normal");
          pdf.text(pdfSafe(col.middleLine), cx, cy, { align: "center", maxWidth: maxColW });
        }
        cy += 3.8;
      }

      pdf.setFont("helvetica", "bold");
      const roleLines = pdf.splitTextToSize(pdfSafe(col.role), maxColW);
      pdf.text(roleLines.slice(0, 2), cx, cy, { align: "center" });
      const roleBottom = cy + Math.max(1, Math.min(2, roleLines.length)) * 3.5;

      const sigImg = col.ttdImage ? imgCache.get(col.ttdImage) : null;
      const sigSpaceH = hasSigImg ? 13 : 11;
      if (sigImg) {
        const aspect = sigImg.width / Math.max(sigImg.height, 1);
        const hMm = 10.5;
        const wMm = Math.min(26, hMm * aspect);
        tryAddDataImage(pdf, sigImg.dataUrl, cx - wMm / 2, roleBottom + 0.8, wMm, hMm);
      }

      const nameY = roleBottom + sigSpaceH;
      pdf.setFont("helvetica", "bold");
      const nameStr = pdfSafe(col.name || "(....................)");
      pdf.text(nameStr, cx, nameY, { align: "center", maxWidth: maxColW });
      const nameW = Math.min(maxColW - 4, Math.max(24, pdf.getTextWidth(nameStr)));
      pdf.setDrawColor(15, 23, 42);
      pdf.setLineWidth(0.25);
      pdf.line(cx - nameW / 2, nameY + 1, cx + nameW / 2, nameY + 1);
    };

    if (resolved.align === "right_card") {
      const boxW = Math.min(72, curContentW * 0.45);
      const cx = curW - 14 - boxW / 2;
      drawSingleSignerColumn(resolved.cols[0], cx, boxW);
    } else {
      const colW = curContentW / resolved.cols.length;
      resolved.cols.forEach((c, idx) => {
        const cx = 14 + colW * idx + colW / 2;
        drawSingleSignerColumn(c, cx, colW - 4);
      });
    }

    return yPos + neededH + 2;
  };

  const drawFoodCost21ColPdfTable = (
    startY: number,
    fc: ArchiveFoodCostSection,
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
    },
    sectionBanner: string
  ): number => {
    let yPos = ensurePageSpace(pdf, startY, 36, kopLines, profile, sectionBanner, assets);
    const cw = getContentW();
    const startX = 14;
    const planningMode = fc.planningMode || "with_bumbu_10";
    const activeBumbuPct = fc.bumbuPct ?? 10;
    const headerPotong = fc.headerPotong || "Potong";
    const headerEkor = fc.headerEkor || "Ekor";
    const kriteria = pdfSafe((fc.kriteriaPm || tbl.label).toUpperCase());
    const menuName = pdfSafe(fc.namaMenu || "-");
    const isOver = tbl.pmCount > 0 && tbl.costPerPorsi > tbl.targetPrice;

    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(8.5);
    pdf.setTextColor(17, 36, 97);
    const subHeaderText = pdfSafe(
      `${tbl.label} (${fc.jenisMenu}) - Menu: ${menuName} | ${tbl.pmCount} PM | Plafon: ${formatRupiah(tbl.targetPrice)} | Aktual: ${formatRupiah(Math.round(tbl.costPerPorsi))}${isOver ? " [OVER BUDGET]" : ""}`
    );
    const subHeaderLines: string[] = pdf.splitTextToSize(subHeaderText, cw);
    subHeaderLines.forEach((ln, li) => {
      pdf.text(ln.trimEnd(), startX, yPos + li * 3.6);
    });
    yPos += subHeaderLines.length * 3.6 - 0.8;

    const pctsRaw = [
      5.8, 8.2, 10.5, 3.6, 3.9, 3.6, 3.6, 3.6, 3.5, 3.5, 3.5, 3.6, 4.2, 4.2, 3.9, 3.9, 3.9, 4.3, 4.7, 6.2, 7.8,
    ];
    const colWidths = pctsRaw.map((p) => (p / 100) * cw);
    const colX: number[] = [];
    let accX = startX;
    colWidths.forEach((w) => {
      colX.push(accX);
      accX += w;
    });

    const sumSpanW = (from: number, count: number) =>
      colWidths.slice(from, from + count).reduce((a, b) => a + b, 0);

    const fillHex = (hex: string): [number, number, number] => {
      const h = hex.replace("#", "");
      return [
        parseInt(h.slice(0, 2), 16),
        parseInt(h.slice(2, 4), 16),
        parseInt(h.slice(4, 6), 16),
      ];
    };

    const drawCellBox = (
      x: number,
      y: number,
      w: number,
      h: number,
      text: string,
      opts?: {
        fill?: string;
        textColor?: [number, number, number];
        bold?: boolean;
        fontSize?: number;
        align?: "left" | "center" | "right";
        maxLines?: number;
      }
    ) => {
      if (opts?.fill) {
        const [r, g, b] = fillHex(opts.fill);
        pdf.setFillColor(r, g, b);
        pdf.setDrawColor(100, 116, 139);
        pdf.rect(x, y, w, h, "FD");
      } else {
        pdf.setDrawColor(148, 163, 184);
        pdf.rect(x, y, w, h, "S");
      }
      if (!text) return;
      const fs = opts?.fontSize ?? 5.6;
      pdf.setFont("helvetica", opts?.bold ? "bold" : "normal");
      pdf.setFontSize(fs);
      const tc = opts?.textColor || [15, 23, 42];
      pdf.setTextColor(tc[0], tc[1], tc[2]);
      const rawLines: string[] = pdf.splitTextToSize(text, Math.max(w - 1.4, 4));
      const lines = (opts?.maxLines ? rawLines.slice(0, opts.maxLines) : rawLines).map((l) => l.trimEnd());
      const ptToMm = 0.352778;
      const capH = fs * ptToMm * 0.72;
      const lineH = fs * ptToMm * 1.26;
      const firstBaseline = y + Math.max(capH + 0.65, h / 2 - ((lines.length - 1) * lineH) / 2 + capH * 0.41);
      const al = opts?.align || "center";
      const tx = al === "right" ? x + w - 0.85 : al === "left" ? x + 0.85 : x + w / 2;
      lines.forEach((ln: string, li: number) => {
        pdf.text(ln, tx, firstBaseline + li * lineH, { align: al });
      });
    };

    const draw21Header = (curY: number): number => {
      const h1 = 5.5;
      const h2 = 5.5;
      const totalH = h1 + h2;
      const singleCols: Array<{ idx: number; label: string }> = [
        { idx: 0, label: "KRITERIA\nPM" },
        { idx: 1, label: "MENU" },
        { idx: 2, label: "BAHAN\nMAKANAN" },
        { idx: 3, label: "BERAT\n(BB)" },
        { idx: 4, label: "URT" },
        { idx: 10, label: "BDD\n(%)" },
        { idx: 11, label: "BK\n(g)" },
        { idx: 12, label: "Jumlah\nManfaat" },
        { idx: 13, label: "Gram\n(g)" },
        { idx: 14, label: "Kg\n(kg)" },
        { idx: 15, label: pdfSafe(headerPotong) },
        { idx: 16, label: pdfSafe(headerEkor) },
        { idx: 17, label: `Buffer\n(${fc.bufferPct}%)` },
        { idx: 18, label: "Jumlah+\nBuffer" },
        { idx: 19, label: "Harga\nSatuan" },
        { idx: 20, label: "Harga\nTotal" },
      ];
      singleCols.forEach((c) => {
        drawCellBox(colX[c.idx], curY, colWidths[c.idx], totalH, c.label, {
          fill: "92D050",
          bold: true,
          fontSize: 5.4,
        });
      });
      drawCellBox(colX[5], curY, sumSpanW(5, 5), h1, "KOMPOSISI ZAT GIZI MAKANAN", {
        fill: "76933C",
        bold: true,
        fontSize: 5.6,
      });
      ["ENERGI\n(Kal)", "Protein\n(g)", "LEMAK\n(g)", "KH\n(g)", "SERAT\n(g)"].forEach((lbl, sIdx) => {
        drawCellBox(colX[5 + sIdx], curY + h1, colWidths[5 + sIdx], h2, lbl, {
          fill: "D8E4BC",
          bold: true,
          fontSize: 5.2,
        });
      });
      return curY + totalH;
    };

    const mergedFs = 5.6;
    const mergedLineH = mergedFs * 0.352778 * 1.26;
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(mergedFs);
    const kriteriaLines: string[] = pdf.splitTextToSize(kriteria, Math.max(colWidths[0] - 1.4, 4));
    const menuLines: string[] = pdf.splitTextToSize(menuName, Math.max(colWidths[1] - 1.4, 4));
    const pmLines: string[] = pdf.splitTextToSize(String(tbl.pmCount), Math.max(colWidths[12] - 1.4, 4));
    const minMergedH = Math.max(
      6.0,
      kriteriaLines.length * mergedLineH + 2.6,
      menuLines.length * mergedLineH + 2.6,
      pmLines.length * mergedLineH + 2.6
    );

    yPos = draw21Header(yPos);

    const items = tbl.items || [];
    if (items.length === 0) {
      const rh = Math.max(6.2, minMergedH);
      if (yPos + rh > getH() - 16) {
        addSameOrientationPage(pdf);
        yPos = drawKopHeader(pdf, kopLines, profile, sectionBanner, assets);
        yPos = draw21Header(yPos);
      }
      drawCellBox(colX[0], yPos, colWidths[0], rh, kriteria, {
        fill: "E2EFDA",
        bold: true,
        fontSize: mergedFs,
        align: "center",
      });
      drawCellBox(colX[1], yPos, colWidths[1], rh, menuName, {
        fill: "F2F2F2",
        bold: true,
        fontSize: mergedFs,
        align: "center",
      });
      drawCellBox(colX[2], yPos, sumSpanW(2, 10), rh, "Belum ada bahan makanan diinput.", {
        align: "left",
        fontSize: 5.6,
        textColor: [100, 116, 139],
      });
      drawCellBox(colX[12], yPos, colWidths[12], rh, String(tbl.pmCount), {
        fill: "FFF2CC",
        bold: true,
        fontSize: 6.0,
        align: "center",
      });
      drawCellBox(colX[13], yPos, sumSpanW(13, 8), rh, "-", { textColor: [100, 116, 139] });
      yPos += rh;
    } else {
      const rowLineH = 5.5 * 0.352778 * 1.26;
      const preparedRows = items.map((b) => {
        const namaStr = pdfSafe(b.nama || "-");
        const urtStr = pdfSafe(b.urt || "-");
        const potongStr = b.potong ? pdfSafe(String(b.potong)) : "-";
        const ekorStr = b.ekor ? pdfSafe(String(b.ekor)) : "-";
        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(5.5);
        const nameLines = pdf.splitTextToSize(namaStr, Math.max(colWidths[2] - 1.4, 4));
        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(5.5);
        const urtLines = pdf.splitTextToSize(urtStr, Math.max(colWidths[4] - 1.4, 4));
        const potLines = pdf.splitTextToSize(potongStr, Math.max(colWidths[15] - 1.4, 4));
        const ekorLines = pdf.splitTextToSize(ekorStr, Math.max(colWidths[16] - 1.4, 4));
        const maxRowLines = Math.max(1, nameLines.length, urtLines.length, potLines.length, ekorLines.length);
        const rh = Math.max(5.5, maxRowLines * rowLineH + 2.3);
        return { b, rh };
      });

      let rowIdx = 0;
      while (rowIdx < preparedRows.length) {
        let availH = getH() - 16 - yPos;
        if (preparedRows[rowIdx].rh > availH) {
          addSameOrientationPage(pdf);
          yPos = drawKopHeader(pdf, kopLines, profile, sectionBanner, assets);
          yPos = draw21Header(yPos);
          availH = getH() - 16 - yPos;
        }

        const chunk: typeof preparedRows = [];
        let chunkRawH = 0;
        while (rowIdx < preparedRows.length) {
          const nextRow = preparedRows[rowIdx];
          if (chunk.length > 0 && chunkRawH + nextRow.rh > availH) break;
          chunk.push(nextRow);
          chunkRawH += nextRow.rh;
          rowIdx += 1;
        }

        const targetChunkH =
          chunkRawH < minMergedH && minMergedH <= availH ? minMergedH : chunkRawH;
        const extraPerRow =
          chunk.length > 0 && targetChunkH > chunkRawH
            ? (targetChunkH - chunkRawH) / chunk.length
            : 0;

        const chunkStartY = yPos;
        chunk.forEach(({ b, rh: baseRh }) => {
          const rh = baseRh + extraPerRow;
          const en = Number(b.energi) || 0;
          const pr = Number(b.protein) || 0;
          const lm = Number(b.lemak) || 0;
          const kh = Number(b.kh) || 0;
          const sr = Number(b.serat) || 0;
          const bdd = Number(b.bdd ?? 100);
          const bk = Number(b.beratKotor ?? b.beratBB);
          const gram = Number(b.totalKebutuhanGram ?? b.kebutuhanKg * 1000);
          const bufNum = typeof b.buah === "number" ? b.buah : Number(b.buah);

          drawCellBox(colX[2], yPos, colWidths[2], rh, pdfSafe(b.nama || "-"), {
            bold: true,
            align: "left",
            fontSize: 5.5,
          });
          drawCellBox(colX[3], yPos, colWidths[3], rh, String(b.beratBB ?? 0), { bold: true });
          drawCellBox(colX[4], yPos, colWidths[4], rh, pdfSafe(b.urt || "-"));
          drawCellBox(colX[5], yPos, colWidths[5], rh, en.toFixed(1));
          drawCellBox(colX[6], yPos, colWidths[6], rh, pr.toFixed(1));
          drawCellBox(colX[7], yPos, colWidths[7], rh, lm.toFixed(1));
          drawCellBox(colX[8], yPos, colWidths[8], rh, kh.toFixed(1));
          drawCellBox(colX[9], yPos, colWidths[9], rh, sr.toFixed(1));
          drawCellBox(colX[10], yPos, colWidths[10], rh, `${bdd}%`);
          drawCellBox(colX[11], yPos, colWidths[11], rh, bk.toFixed(1), { bold: true });
          drawCellBox(colX[13], yPos, colWidths[13], rh, gram.toFixed(1));
          drawCellBox(colX[14], yPos, colWidths[14], rh, b.kebutuhanKg.toFixed(1), { bold: true });
          drawCellBox(colX[15], yPos, colWidths[15], rh, b.potong ? pdfSafe(String(b.potong)) : "-");
          drawCellBox(colX[16], yPos, colWidths[16], rh, b.ekor ? pdfSafe(String(b.ekor)) : "-");
          drawCellBox(
            colX[17],
            yPos,
            colWidths[17],
            rh,
            !isNaN(bufNum) && b.buah !== "" && b.buah !== undefined ? bufNum.toFixed(1) : "-"
          );
          drawCellBox(
            colX[18],
            yPos,
            colWidths[18],
            rh,
            typeof b.jumlahBuffer === "number" && b.jumlahBuffer >= 0 ? b.jumlahBuffer.toFixed(1) : "-",
            { bold: true }
          );
          drawCellBox(colX[19], yPos, colWidths[19], rh, pdfSafe(formatRupiah(b.hargaSatuan)), {
            align: "right",
          });
          drawCellBox(colX[20], yPos, colWidths[20], rh, pdfSafe(formatRupiah(b.hargaTotal)), {
            bold: true,
            align: "right",
          });
          yPos += rh;
        });

        const chunkTotalH = yPos - chunkStartY;
        drawCellBox(colX[0], chunkStartY, colWidths[0], chunkTotalH, kriteria, {
          fill: "E2EFDA",
          bold: true,
          fontSize: mergedFs,
          align: "center",
        });
        drawCellBox(colX[1], chunkStartY, colWidths[1], chunkTotalH, menuName, {
          fill: "F2F2F2",
          bold: true,
          fontSize: mergedFs,
          align: "center",
        });
        drawCellBox(colX[12], chunkStartY, colWidths[12], chunkTotalH, String(tbl.pmCount), {
          fill: "FFF2CC",
          bold: true,
          fontSize: 6.0,
          align: "center",
        });
      }
    }

    // Footer summary rows (4 rows for with_bumbu_10, 3 for all_ingredients)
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
    const perPorsiColor = tbl.costPerPorsi > tbl.targetPrice ? "DC2626" : "16A34A";
    const footerRowsCount = planningMode === "with_bumbu_10" ? 4 : 3;
    const fh = 5.5;

    if (yPos + footerRowsCount * fh > getH() - 16) {
      addSameOrientationPage(pdf);
      yPos = drawKopHeader(pdf, kopLines, profile, sectionBanner, assets);
      yPos = draw21Header(yPos);
    }

    // Row F1: KANDUNGAN GIZI | sums | JUMLAH | totalBahanCost
    drawCellBox(colX[0], yPos, sumSpanW(0, 5), fh, "KANDUNGAN GIZI", { fill: "92D050", bold: true, fontSize: 5.5 });
    [sumEnergi, sumProtein, sumLemak, sumKH, sumSerat].forEach((val, gi) => {
      drawCellBox(colX[5 + gi], yPos, colWidths[5 + gi], fh, val.toFixed(1), { fill: "92D050", bold: true });
    });
    drawCellBox(colX[10], yPos, sumSpanW(10, 10), fh, "JUMLAH", { fill: "BFBFBF", bold: true, align: "right" });
    drawCellBox(colX[20], yPos, colWidths[20], fh, pdfSafe(formatRupiah(tbl.totalBahanCost)), {
      fill: "BFBFBF",
      bold: true,
      align: "right",
    });
    yPos += fh;

    // Row F2: KEBUTUHAN RUJUKAN AKG | targets | BUMBU or HARGA PER PORSI
    drawCellBox(colX[0], yPos, sumSpanW(0, 5), fh, pdfSafe(`KEBUTUHAN RUJUKAN AKG ${tbl.label}`), {
      fill: "92D050",
      bold: true,
      fontSize: 5.3,
    });
    tTargets.forEach((tv, gi) => {
      drawCellBox(colX[5 + gi], yPos, colWidths[5 + gi], fh, tv > 0 ? tv.toFixed(1) : "-", {
        fill: "92D050",
        bold: true,
      });
    });
    if (planningMode === "all_ingredients") {
      drawCellBox(colX[10], yPos, sumSpanW(10, 10), fh, "HARGA PER PORSI", {
        fill: "A9D08E",
        bold: true,
        align: "right",
      });
      drawCellBox(colX[20], yPos, colWidths[20], fh, pdfSafe(formatRupiah(tbl.costPerPorsi)), {
        fill: perPorsiColor,
        textColor: [255, 255, 255],
        bold: true,
        align: "right",
      });
    } else {
      drawCellBox(colX[10], yPos, sumSpanW(10, 10), fh, `BUMBU ${activeBumbuPct}%`, {
        fill: "FFFF00",
        bold: true,
        align: "right",
      });
      drawCellBox(colX[20], yPos, colWidths[20], fh, pdfSafe(formatRupiah(tbl.bumbuCost)), {
        fill: "FFFF00",
        bold: true,
        align: "right",
      });
    }
    yPos += fh;

    // Row F3: KEBUTUHAN 90-110% | pcts | JUMLAH+BUMBU %
    drawCellBox(colX[0], yPos, sumSpanW(0, 5), fh, "KEBUTUHAN 90-110%", {
      fill: "92D050",
      bold: true,
      fontSize: 5.4,
    });
    pcts.forEach((pv, gi) => {
      const active = tTargets[gi] > 0 && !isNaN(pv) && isFinite(pv);
      const isOk = active && pv >= 90 && pv <= 110;
      drawCellBox(colX[5 + gi], yPos, colWidths[5 + gi], fh, active ? `${pv.toFixed(0)}%` : "-", {
        fill: active ? (isOk ? "16A34A" : "DC2626") : "E2EFDA",
        textColor: active ? [255, 255, 255] : [15, 23, 42],
        bold: true,
      });
    });
    if (planningMode === "all_ingredients") {
      drawCellBox(colX[10], yPos, sumSpanW(10, 11), fh, "", { fill: "F8FAFC" });
    } else {
      drawCellBox(colX[10], yPos, sumSpanW(10, 10), fh, `JUMLAH+BUMBU ${activeBumbuPct}%`, {
        fill: "F8CBAD",
        bold: true,
        align: "right",
      });
      drawCellBox(colX[20], yPos, colWidths[20], fh, pdfSafe(formatRupiah(tbl.subtotalCost)), {
        fill: "F8CBAD",
        bold: true,
        align: "right",
      });
    }
    yPos += fh;

    // Row F4: HARGA PER PORSI (with_bumbu_10)
    if (planningMode === "with_bumbu_10") {
      drawCellBox(colX[0], yPos, sumSpanW(0, 10), fh, "", { fill: "F8FAFC" });
      drawCellBox(colX[10], yPos, sumSpanW(10, 10), fh, "HARGA PER PORSI", {
        fill: "A9D08E",
        bold: true,
        align: "right",
      });
      drawCellBox(colX[20], yPos, colWidths[20], fh, pdfSafe(formatRupiah(tbl.costPerPorsi)), {
        fill: perPorsiColor,
        textColor: [255, 255, 255],
        bold: true,
        align: "right",
      });
      yPos += fh;
    }

    return yPos + 5;
  };

  // 1. COVER HANDBOOK (Pure standalone poster only — NO KOP header, NO extra summary table, NO TTD)
  if (orderedFolders.includes("cover_handbook")) {
    startSectionPage(orientation);
    coverPageNumber = pdf.getNumberOfPages();
    const pw = getW();
    const ph = getH();
    if (coverPoster) {
      const margin = 6;
      const availW = pw - margin * 2;
      const availH = ph - margin * 2;
      const scale = Math.min(availW / coverPoster.width, availH / coverPoster.height);
      const drawW = coverPoster.width * scale;
      const drawH = coverPoster.height * scale;
      const x = (pw - drawW) / 2;
      const y = (ph - drawH) / 2;
      tryAddDataImage(pdf, coverPoster.dataUrl, x, y, drawW, drawH);
    } else {
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(18);
      pdf.setTextColor(17, 36, 97);
      pdf.text(pdfSafe(coverState?.handbookTitle || "HANDBOOK OPERASIONAL SPPG"), pw / 2, ph * 0.42, {
        align: "center",
      });
      pdf.setFontSize(12);
      pdf.setTextColor(51, 65, 85);
      pdf.text(pdfSafe(coverState?.institutionName || profile.namaLembaga || "SPPG"), pw / 2, ph * 0.5, {
        align: "center",
      });
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(10);
      pdf.text(rangeLabel, pw / 2, ph * 0.56, { align: "center" });
    }
  }

  // OPTIONAL DASHBOARD SUMMARY PAGE (ONLY when explicitly enabled)
  if (includeDashboardSummary && orderedDays.length > 0) {
    startSectionPage(orientation);
    const dashTitle = "RINGKASAN DASBOR - ANALISIS KANDUNGAN GIZI VS COST";
    let y = drawSectionHeader(
      "LAPORAN TERPADU ARSIP DOKUMEN SPPG (SISPERMBG)",
      `Periode: ${rangeLabel} | ${orderedDays.length} Hari | Kertas: ${paperSize} (${orientation === "landscape" ? "Lanskap" : "Potret"})`
    );

    const dashRows = buildDashboardExportRows({ filteredDays: orderedDays, pmSettings });
    const totalPmAll = dashRows.reduce((s, r) => s + r.totalPM, 0);
    const totalRabAll = dashRows.reduce((s, r) => s + r.rabHarian, 0);

    y = drawBanner(
      y,
      dashTitle,
      `Total PM Periode: ${totalPmAll.toLocaleString("id-ID")} Porsi | Estimasi Total RAB: ${formatRupiah(totalRabAll)}`
    );

    drawSimpleTable(
      pdf,
      y,
      [
        { label: "Hari", width: 11, align: "center" },
        { label: "Tanggal", width: 24, align: "left" },
        { label: "Nama Menu", width: 34, align: "left" },
        { label: "BB", width: 13, align: "right" },
        { label: "Energi", width: 13, align: "right" },
        { label: "Prot", width: 12, align: "right" },
        { label: "Lmk", width: 12, align: "right" },
        { label: "KH", width: 12, align: "right" },
        { label: "P. Kecil", width: 18, align: "right" },
        { label: "P. Besar", width: 18, align: "right" },
        { label: "RAB Harian", width: 22, align: "right" },
        { label: "Status", width: 19, align: "center" },
      ],
      dashRows.map((r) => [
        `H-${r.dayNum}`,
        pdfSafe(formatIndonesianDate(r.dateStr) || r.dateStr),
        pdfSafe(r.menuName),
        r.beratBersih > 0 ? `${r.beratBersih.toFixed(0)}g` : "-",
        r.energi > 0 ? r.energi.toFixed(0) : "-",
        r.protein > 0 ? `${r.protein.toFixed(1)}` : "-",
        r.lemak > 0 ? `${r.lemak.toFixed(1)}` : "-",
        r.kh > 0 ? `${r.kh.toFixed(1)}` : "-",
        r.costKecil > 0 ? pdfSafe(formatRupiah(r.costKecil)) : "-",
        r.costBesar > 0 ? pdfSafe(formatRupiah(r.costBesar)) : "-",
        pdfSafe(formatRupiah(r.rabHarian)),
        pdfSafe(r.statusAnggaran),
      ]),
      kopLines,
      profile,
      dashTitle,
      assets
    );
  }

  // ITERATE REMAINING CANONICAL SECTIONS (2 -> 9)
  for (const folderId of orderedFolders) {
    if (folderId === "cover_handbook") continue;

    // 2. RUJUKAN AKG (NO TTD)
    if (folderId === "rujukan_akg") {
      startSectionPage(orientation);
      const title = "BAGIAN 2 - RUJUKAN ANGKA KECUKUPAN GIZI (AKG)";
      const sy = drawSectionHeader(title, `Standar Baku Juknis BGN No. 401.1/2025 & Permenkes RI | 12 Kelompok Sasaran | ${rangeLabel}`);
      drawSimpleTable(
        pdf,
        sy,
        [
          { label: "No", width: 10, align: "center" },
          { label: "Kelompok Sasaran", width: 54, align: "left" },
          { label: "Distribusi", width: 20, align: "center" },
          { label: "% AKG", width: 18, align: "center" },
          { label: "Energi (kkal)", width: 24, align: "center" },
          { label: "Protein (g)", width: 22, align: "center" },
          { label: "Lemak (g)", width: 22, align: "center" },
          { label: "Karbohidrat (g)", width: 26, align: "center" },
        ],
        JUKNIS_RUJUKAN_LIST.map((r) => [
          String(r.no),
          pdfSafe(r.kelompok),
          pdfSafe(r.distribusi),
          pdfSafe(r.rujukanAkg),
          `${r.energiMin} - ${r.energiMax}`,
          `${r.proteinMin} - ${r.proteinMax}`,
          `${r.lemakMin} - ${r.lemakMax}`,
          `${r.khMin} - ${r.khMax}`,
        ]),
        kopLines,
        profile,
        title,
        assets
      );
    }

    // 3. PENERIMA MANFAAT (3-col TTD: Asisten Lapangan | Pengawas Gizi | Kepala SPPG)
    if (folderId === "penerima_manfaat") {
      startSectionPage(orientation);
      const title = "BAGIAN 3 - PENERIMA MANFAAT (PM)";
      let sy = drawSectionHeader(title, `Tabel 1 Rincian Unit & Tabel 2 Rekapitulasi Sasaran | ${rangeLabel}`);
      if (orderedDays.length === 0) {
        pdf.setFont("helvetica", "italic");
        pdf.setFontSize(9);
        pdf.setTextColor(100, 116, 139);
        pdf.text("Belum ada data Penerima Manfaat pada rentang tanggal terpilih.", 14, sy + 4);
      } else {
        orderedDays.forEach((day) => {
          sy = ensurePageSpace(pdf, sy, 24, kopLines, profile, title, assets);
          sy = drawBanner(
            sy,
            `${formatIndonesianDate(day.dateStr) || day.dateStr} (Hari Ke-${day.hariKe})`,
            `Total: ${day.pm.totalPM} PM | Porsi Kecil: ${day.pm.totalKecil} | Porsi Besar: ${day.pm.totalBesar} | Alergi: ${day.pm.totalAlergi}`
          );
          if (day.pmUraian.length > 0) {
            pdf.setFont("helvetica", "bold");
            pdf.setFontSize(8.5);
            pdf.setTextColor(15, 23, 42);
            pdf.text("A. Tabel 1 - Rincian Input Unit", 14, sy);
            sy += 3;
            sy = drawSimpleTable(
              pdf,
              sy,
              [
                { label: "No", width: 10, align: "center" },
                { label: "Nama Unit / Sekolah / Desa / Sampel", width: 88, align: "left" },
                { label: "Besar", width: 18, align: "center" },
                { label: "Kecil", width: 18, align: "center" },
                { label: "Alergi", width: 18, align: "center" },
                { label: "Sampel", width: 18, align: "center" },
                { label: "Total", width: 20, align: "center" },
              ],
              day.pmUraian.map((u, idx) => [
                String(idx + 1),
                pdfSafe(u.nama),
                String(u.porsiBesar),
                String(u.porsiKecil),
                String(u.alergiBesar + u.alergiKecil),
                String(u.sampel),
                String(u.total),
              ]),
              kopLines,
              profile,
              title,
              assets
            );
          }

          sy = ensurePageSpace(pdf, sy, 18, kopLines, profile, title, assets);
          pdf.setFont("helvetica", "bold");
          pdf.setFontSize(8.5);
          pdf.setTextColor(15, 23, 42);
          pdf.text("B. Tabel 2 - Rekapitulasi Kelompok Sasaran Penerima Manfaat", 14, sy);
          sy += 3;
          sy = drawSimpleTable(
            pdf,
            sy,
            [
              { label: "No", width: 10, align: "center" },
              { label: "Kelompok Sasaran", width: 88, align: "left" },
              { label: "Porsi Kecil", width: 24, align: "center" },
              { label: "Porsi Besar", width: 24, align: "center" },
              { label: "Alergi", width: 22, align: "center" },
              { label: "Total PM", width: 24, align: "center" },
            ],
            day.pm.rows.map((r, idx) => [
              String(idx + 1),
              pdfSafe(r.label),
              String(r.porsiKecil),
              String(r.porsiBesar),
              String(r.alergiKecil + r.alergiBesar),
              String(r.total),
            ]),
            kopLines,
            profile,
            title,
            assets
          );
        });
      }
      drawPresetSignature(sy, title, "penerima", rangeLabel);
    }

    // 4. MASTER MENU (3-col TTD: Cheff/Juru Masak | Pengawas Gizi | Kepala SPPG)
    if (folderId === "master_menu") {
      startSectionPage(orientation);
      const title = "BAGIAN 4 - MASTER MENU HARIAN";
      let sy = drawSectionHeader(title, `Susunan Menu Terisi & Komponen Hidangan | ${rangeLabel}`);
      const filledDays = orderedDays.filter((d) => d.menus.length > 0);
      if (filledDays.length === 0) {
        pdf.setFont("helvetica", "italic");
        pdf.setFontSize(9);
        pdf.setTextColor(100, 116, 139);
        pdf.text("Belum ada Master Menu yang terisi pada rentang tanggal terpilih.", 14, sy + 4);
      } else {
        filledDays.forEach((day) => {
          sy = ensurePageSpace(pdf, sy, 22, kopLines, profile, title, assets);
          pdf.setFont("helvetica", "bold");
          pdf.setFontSize(9);
          pdf.setTextColor(17, 36, 97);
          pdf.text(pdfSafe(`${formatIndonesianDate(day.dateStr) || day.dateStr} (Hari Ke-${day.hariKe})`), 14, sy);
          sy += 3.5;
          sy = drawSimpleTable(
            pdf,
            sy,
            [
              { label: "No", width: 10, align: "center" },
              { label: "Paket / Kategori", width: 34, align: "left" },
              { label: "Nama Menu", width: 38, align: "left" },
              { label: "Pokok", width: 22, align: "left" },
              { label: "L. Hewani", width: 24, align: "left" },
              { label: "L. Nabati", width: 22, align: "left" },
              { label: "Sayur", width: 24, align: "left" },
              { label: "Buah / Susu", width: 24, align: "left" },
            ],
            day.menus.map((m, idx) => [
              String(idx + 1),
              pdfSafe(`${m.planTitle} (${m.dietType} - ${m.sasaranLabel})`),
              pdfSafe(m.namaMenu || "-"),
              pdfSafe(m.karbohidrat || "-"),
              pdfSafe(m.laukHewani || "-"),
              pdfSafe(m.laukNabati || "-"),
              pdfSafe(m.sayur || "-"),
              pdfSafe([m.buah, m.susu].filter(Boolean).join(" / ") || "-"),
            ]),
            kopLines,
            profile,
            title,
            assets
          );
        });
      }
      drawPresetSignature(sy, title, "master_menu", rangeLabel);
    }

    // 5. NILAI GIZI (2-col TTD: Pengawas Gizi | <date> Kepala Satuan Pelayanan Pemenuhan Gizi)
    if (folderId === "nilai_gizi") {
      startSectionPage(orientation);
      const title = "BAGIAN 5 - REKAP NILAI GIZI";
      let sy = drawSectionHeader(title, `Analisis Kandungan Energi, Protein, Lemak, Karbohidrat & Serat | ${rangeLabel}`);
      const daysWithGizi = orderedDays.filter((d) => d.nilaiGizi.length > 0);
      if (daysWithGizi.length === 0 && bundle.cekGiziRows.length === 0) {
        pdf.setFont("helvetica", "italic");
        pdf.setFontSize(9);
        pdf.setTextColor(100, 116, 139);
        pdf.text("Belum ada data Nilai Gizi pada rentang tanggal terpilih.", 14, sy + 4);
      } else {
        daysWithGizi.forEach((day) => {
          sy = ensurePageSpace(pdf, sy, 22, kopLines, profile, title, assets);
          pdf.setFont("helvetica", "bold");
          pdf.setFontSize(9);
          pdf.setTextColor(17, 36, 97);
          pdf.text(pdfSafe(`${formatIndonesianDate(day.dateStr) || day.dateStr} (Hari Ke-${day.hariKe})`), 14, sy);
          sy += 3.5;
          sy = drawSimpleTable(
            pdf,
            sy,
            [
              { label: "No", width: 10, align: "center" },
              { label: "Kategori Sasaran", width: 42, align: "left" },
              { label: "Porsi", width: 22, align: "left" },
              { label: "Nama Menu", width: 38, align: "left" },
              { label: "PM", width: 14, align: "center" },
              { label: "Energi", width: 16, align: "right" },
              { label: "Prot", width: 14, align: "right" },
              { label: "Lmk", width: 14, align: "right" },
              { label: "KH", width: 14, align: "right" },
              { label: "Serat", width: 14, align: "right" },
            ],
            day.nilaiGizi.map((ng, idx) => [
              String(idx + 1),
              pdfSafe(ng.kategori),
              pdfSafe(ng.porsi),
              pdfSafe(ng.namaMenu),
              String(ng.jumlahPM),
              ng.energi.toFixed(1),
              ng.protein.toFixed(1),
              ng.lemak.toFixed(1),
              ng.kh.toFixed(1),
              ng.serat.toFixed(1),
            ]),
            kopLines,
            profile,
            title,
            assets
          );
        });

        if (bundle.cekGiziRows.length > 0) {
          sy = ensurePageSpace(pdf, sy, 20, kopLines, profile, title, assets);
          pdf.setFont("helvetica", "bold");
          pdf.setFontSize(9);
          pdf.setTextColor(17, 36, 97);
          pdf.text("Rekap Sandbox Cek Gizi Mandiri", 14, sy);
          sy += 3.5;
          sy = drawSimpleTable(
            pdf,
            sy,
            [
              { label: "No", width: 10, align: "center" },
              { label: "Nama Menu", width: 62, align: "left" },
              { label: "Bahan", width: 16, align: "center" },
              { label: "Berat (g)", width: 20, align: "right" },
              { label: "Energi", width: 20, align: "right" },
              { label: "Prot", width: 16, align: "right" },
              { label: "Lmk", width: 16, align: "right" },
              { label: "KH", width: 16, align: "right" },
              { label: "Serat", width: 16, align: "right" },
            ],
            bundle.cekGiziRows.map((cg, idx) => [
              String(idx + 1),
              pdfSafe(cg.namaMenu),
              String(cg.bahanCount),
              cg.beratTotal.toFixed(0),
              cg.energi.toFixed(1),
              cg.protein.toFixed(1),
              cg.lemak.toFixed(1),
              cg.kh.toFixed(1),
              cg.serat.toFixed(1),
            ]),
            kopLines,
            profile,
            title,
            assets
          );
        }
      }
      drawPresetSignature(sy, title, "nilai_gizi", rangeLabel);
    }

    // 6. FOOD COST (AUTOMATIC LANDSCAPE + Full 21-col Green Tables + 3-col TTD)
    if (folderId === "food_cost") {
      const daysWithFc = orderedDays.filter((d) => d.foodCosts.length > 0);
      if (daysWithFc.length === 0) {
        startSectionPage("landscape");
        const title = "ANALISIS & KALKULATOR FOOD COST SPPG";
        const sy = drawSectionHeader(title, `Periode ${rangeLabel}`);
        pdf.setFont("helvetica", "italic");
        pdf.setFontSize(9);
        pdf.setTextColor(100, 116, 139);
        pdf.text("Belum ada data Food Cost pada rentang tanggal terpilih.", 14, sy + 4);
        drawPresetSignature(sy + 10, title, "food_cost", rangeLabel);
      } else {
        daysWithFc.forEach((day) => {
          startSectionPage("landscape");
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
          const fcTitle = `ANALISIS & KALKULATOR FOOD COST SPPG - HARI KE-${day.hariKe}`;

          let sy = drawSectionHeader(fcTitle, `${dayDateStr} | Mode: ${modeTxt}`);
          sy = drawSimpleTable(
            pdf,
            sy,
            [
              { label: "Total PM Aktif", width: 52, align: "center" },
              { label: "Total RAB Harian", width: 52, align: "right" },
              { label: "Realisasi Belanja", width: 52, align: "right" },
              { label: `Alokasi Bumbu (${firstBumbu}%)`, width: 48, align: "right" },
              { label: "Sisa / Selisih Anggaran", width: 52, align: "right" },
            ],
            [
              [
                `Besar: ${totalPmBesar} | Kecil: ${totalPmKecil}`,
                pdfSafe(formatRupiah(totalRab)),
                pdfSafe(formatRupiah(totalAct)),
                pdfSafe(formatRupiah(totalBumbu)),
                pdfSafe(formatRupiah(sisa)),
              ],
            ],
            kopLines,
            profile,
            fcTitle,
            assets
          );

          let subIdx = 0;
          day.foodCosts.forEach((fc) => {
            const mode = fc.planningMode || "with_bumbu_10";
            const bPct = fc.bumbuPct ?? 10;

            if (fc.pmKecil > 0 || fc.bahanKecil.length > 0) {
              subIdx += 1;
              const rawSum = fc.bahanKecil.reduce((s, b) => s + (b.hargaTotal || 0), 0);
              const totalBahan = fc.totalBahanKecil ?? rawSum;
              const bumbu = fc.bumbuKecil ?? (mode === "with_bumbu_10" ? Math.round(totalBahan * (bPct / 100)) : 0);
              const sub = fc.subtotalKecil ?? (mode === "with_bumbu_10" ? totalBahan + bumbu : totalBahan);
              sy = drawFoodCost21ColPdfTable(
                sy,
                fc,
                {
                  label: `${subIdx}. PORSI KECIL`,
                  pmCount: fc.pmKecil,
                  targetPrice: fc.plafonKecil ?? 8000,
                  costPerPorsi: fc.costPerPorsiKecil || (fc.pmKecil > 0 ? sub / fc.pmKecil : 0),
                  totalBahanCost: totalBahan,
                  bumbuCost: bumbu,
                  subtotalCost: sub,
                  akgLabel: fc.akgLabelKecil,
                  akgTargets: fc.akgTargetsKecil,
                  items: fc.bahanKecil,
                },
                fcTitle
              );
            }

            if (fc.pmBesar > 0 || fc.bahanBesar.length > 0) {
              subIdx += 1;
              const rawSum = fc.bahanBesar.reduce((s, b) => s + (b.hargaTotal || 0), 0);
              const totalBahan = fc.totalBahanBesar ?? rawSum;
              const bumbu = fc.bumbuBesar ?? (mode === "with_bumbu_10" ? Math.round(totalBahan * (bPct / 100)) : 0);
              const sub = fc.subtotalBesar ?? (mode === "with_bumbu_10" ? totalBahan + bumbu : totalBahan);
              sy = drawFoodCost21ColPdfTable(
                sy,
                fc,
                {
                  label: `${subIdx}. PORSI BESAR`,
                  pmCount: fc.pmBesar,
                  targetPrice: fc.plafonBesar ?? 10000,
                  costPerPorsi: fc.costPerPorsiBesar || (fc.pmBesar > 0 ? sub / fc.pmBesar : 0),
                  totalBahanCost: totalBahan,
                  bumbuCost: bumbu,
                  subtotalCost: sub,
                  akgLabel: fc.akgLabelBesar,
                  akgTargets: fc.akgTargetsBesar,
                  items: fc.bahanBesar,
                },
                fcTitle
              );
            }
          });

          drawPresetSignature(sy, fcTitle, "food_cost", dayDateStr);
        });
      }
    }

    // 7. NOTA PESANAN BAHAN MAKANAN (2-col TTD: Pengawas Gizi | <date> Pengawas Keuangan)
    if (folderId === "nota_pesanan") {
      startSectionPage(orientation);
      const title = "NOTA PESANAN BAHAN MAKANAN";
      let sy = drawSectionHeader(title, `Nota Otomatis, Bahan Baku Utama, Bumbu & Sheet Kustom | ${rangeLabel}`);
      const daysWithNota = orderedDays.filter(
        (d) => (d.notaSheets && d.notaSheets.some((s) => s.items.length > 0)) || d.notaItems.length > 0
      );
      if (daysWithNota.length === 0) {
        pdf.setFont("helvetica", "italic");
        pdf.setFontSize(9);
        pdf.setTextColor(100, 116, 139);
        pdf.text("Belum ada Nota Pesanan Bahan Makanan pada rentang tanggal terpilih.", 14, sy + 4);
      } else {
        daysWithNota.forEach((day) => {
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
          sy = ensurePageSpace(pdf, sy, 20, kopLines, profile, title, assets);
          pdf.setFont("helvetica", "bold");
          pdf.setFontSize(9);
          pdf.setTextColor(17, 36, 97);
          pdf.text(pdfSafe(`${formatIndonesianDate(day.dateStr) || day.dateStr} (Hari Ke-${day.hariKe}) - ${day.primaryMenuName}`), 14, sy);
          sy += 4;

          sheets.forEach((sh) => {
            sy = ensurePageSpace(pdf, sy, 16, kopLines, profile, title, assets);
            pdf.setFont("helvetica", "bold");
            pdf.setFontSize(8);
            pdf.setTextColor(30, 58, 138);
            pdf.text(pdfSafe(`${sh.title} (${sh.items.length} Item - Total: ${formatRupiah(sh.totalBelanja)})`), 14, sy);
            sy += 3;
            sy = drawSimpleTable(
              pdf,
              sy,
              [
                { label: "No.", width: 10, align: "center" },
                { label: "Uraian Jenis Bahan Makanan", width: 78, align: "left" },
                { label: "Jumlah", width: 20, align: "center" },
                { label: "Satuan", width: 20, align: "center" },
                { label: "Harga", width: 28, align: "right" },
                { label: "Total", width: 32, align: "right" },
              ],
              [
                ...sh.items.map((it, idx) => [
                  String(idx + 1),
                  pdfSafe(it.nama),
                  Number.isInteger(it.jumlah)
                    ? String(it.jumlah)
                    : Number(it.jumlah.toFixed(1)).toString(),
                  pdfSafe(it.satuan),
                  pdfSafe(formatRupiah(it.hargaSatuan)),
                  pdfSafe(formatRupiah(it.total)),
                ]),
                ["-", "TOTAL BELANJA KESELURUHAN", "-", "-", "-", pdfSafe(formatRupiah(sh.totalBelanja))],
              ],
              kopLines,
              profile,
              title,
              assets,
              { headerFill: [146, 208, 80], headerTextColor: [0, 0, 0] }
            );
          });
        });
      }
      drawPresetSignature(sy, title, "nota_pesanan", rangeLabel);
    }

    // 8. MENU IKSS & FOTO MENU (8A + TTD, then 8B + TTD)
    if (folderId === "ikss") {
      startSectionPage(orientation);
      const title = "BAGIAN 8 - SEMUA MENU IKSS & FOTO MENU";
      let sy = drawSectionHeader(title, `Rekap Nilai Gizi IKSS, Foto Dokumentasi Menu & Arsip Tersimpan | ${rangeLabel}`);

      const allIkssRows = orderedDays
        .flatMap((d) => (d.ikssRows || []).map((e) => ({ ...e, dateStr: e.dateStr || d.dateStr })))
        .sort((a, b) => a.dateStr.localeCompare(b.dateStr) || a.hariKe - b.hariKe);
      const allIkssPhotos = orderedDays
        .flatMap((d) => (d.ikssPhotos || []).map((p) => ({ ...p, dateStr: p.dateStr || d.dateStr })))
        .sort((a, b) => a.dateStr.localeCompare(b.dateStr) || a.hariKe - b.hariKe);

      if (allIkssRows.length === 0 && allIkssPhotos.length === 0 && filteredSavedIkssArchives.length === 0) {
        pdf.setFont("helvetica", "italic");
        pdf.setFontSize(9);
        pdf.setTextColor(100, 116, 139);
        pdf.text("Belum ada data atau lembar kerja IKSS pada rentang tanggal terpilih.", 14, sy + 4);
        drawPresetSignature(sy + 8, title, "ikss", rangeLabel);
      } else {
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
          const avgPM = Math.round(allIkssRows.reduce((s, r) => s + r.jumlahPM, 0) / allIkssRows.length);

          pdf.setFont("helvetica", "bold");
          pdf.setFontSize(9);
          pdf.setTextColor(17, 36, 97);
          pdf.text("8A. Data Harian & Nilai Gizi Lengkap IKSS", 14, sy);
          sy += 3.5;

          sy = drawSimpleTable(
            pdf,
            sy,
            [
              { label: "No", width: 9, align: "center" },
              { label: "Hari, Tanggal", width: 28, align: "left" },
              { label: "Kategori", width: 28, align: "left" },
              { label: "Nama Menu", width: 45, align: "left" },
              { label: "Energi", width: 15, align: "right" },
              { label: "Prot", width: 14, align: "right" },
              { label: "Lmk", width: 14, align: "right" },
              { label: "KH", width: 14, align: "right" },
              { label: "Serat", width: 13, align: "right" },
              { label: "PM", width: 12, align: "center" },
            ],
            [
              ...allIkssRows.map((r, idx) => [
                String(idx + 1),
                pdfSafe(formatIndonesianDate(r.dateStr) || r.dateStr),
                pdfSafe(r.sheetTitle),
                pdfSafe(r.namaMenu),
                r.energi.toFixed(1),
                r.protein.toFixed(1),
                r.lemak.toFixed(1),
                r.kh.toFixed(1),
                r.serat.toFixed(1),
                String(r.jumlahPM),
              ]),
              [
                "-",
                "Nilai Rata-Rata IKSS",
                "-",
                "-",
                avgEnergi.toFixed(1),
                avgProtein.toFixed(1),
                avgLemak.toFixed(1),
                avgKh.toFixed(1),
                avgSerat.toFixed(1),
                String(avgPM),
              ],
            ],
            kopLines,
            profile,
            title,
            assets
          );
          sy = drawPresetSignature(sy, title, "ikss", rangeLabel);
        }

        if (allIkssPhotos.length > 0) {
          if (allIkssRows.length > 0) {
            startSectionPage(orientation);
            sy = drawSectionHeader("BAGIAN 8B - IKSS FOTO MENU HARIAN", `Dokumentasi Foto Menu Harian | ${rangeLabel}`);
          } else {
            pdf.setFont("helvetica", "bold");
            pdf.setFontSize(9);
            pdf.setTextColor(17, 36, 97);
            pdf.text("8B. IKSS Foto Menu - Dokumentasi Menu Harian", 14, sy);
            sy += 4;
          }

          const cwNow = getContentW();
          const colsPerRow = orientation === "landscape" ? 3 : 2;
          const cardGap = 4;
          const cardW = (cwNow - cardGap * (colsPerRow - 1)) / colsPerRow;
          const cardH = 44;

          for (let i = 0; i < allIkssPhotos.length; i += colsPerRow) {
            sy = ensurePageSpace(pdf, sy, cardH + 4, kopLines, profile, "BAGIAN 8B - IKSS FOTO MENU HARIAN", assets);
            const rowItems = allIkssPhotos.slice(i, i + colsPerRow);
            rowItems.forEach((p, cIdx) => {
              const cx = 14 + cIdx * (cardW + cardGap);
              pdf.setFillColor(248, 250, 252);
              pdf.setDrawColor(203, 213, 225);
              pdf.roundedRect(cx, sy, cardW, cardH, 1.5, 1.5, "FD");

              const imgData = p.imageUrl ? imgCache.get(p.imageUrl) : null;
              if (imgData) {
                const imgBoxW = 32;
                const imgBoxH = 24;
                const aspect = imgData.width / Math.max(imgData.height, 1);
                let dw = imgBoxW;
                let dh = dw / aspect;
                if (dh > imgBoxH) {
                  dh = imgBoxH;
                  dw = dh * aspect;
                }
                tryAddDataImage(pdf, imgData.dataUrl, cx + 2.5 + (imgBoxW - dw) / 2, sy + 3 + (imgBoxH - dh) / 2, dw, dh);
              } else {
                pdf.setDrawColor(226, 232, 240);
                pdf.rect(cx + 2.5, sy + 3, 32, 24);
                pdf.setFont("helvetica", "italic");
                pdf.setFontSize(6.5);
                pdf.setTextColor(148, 163, 184);
                pdf.text("Belum ada foto", cx + 18.5, sy + 16, { align: "center" });
              }

              const tx = cx + 37;
              const tw = cardW - 39.5;
              pdf.setTextColor(15, 23, 42);
              pdf.setFont("helvetica", "bold");
              pdf.setFontSize(7.5);
              pdf.text(pdfSafe(formatIndonesianDate(p.dateStr) || p.dateStr), tx, sy + 6, { maxWidth: tw });
              pdf.setFont("helvetica", "bold");
              pdf.setFontSize(7);
              pdf.setTextColor(15, 118, 110);
              pdf.text(pdfSafe(p.sheetTitle), tx, sy + 10.5, { maxWidth: tw });
              pdf.setFont("helvetica", "normal");
              pdf.setFontSize(7);
              pdf.setTextColor(51, 65, 85);
              const menuLines = pdf.splitTextToSize(pdfSafe(p.namaMenu || "-"), tw);
              pdf.text(menuLines.slice(0, 3), tx, sy + 15);
              pdf.setFont("helvetica", "italic");
              pdf.setFontSize(6.5);
              pdf.setTextColor(100, 116, 139);
              pdf.text(
                pdfSafe(`${p.posted ? "Sudah Posting" : "Terunggah"} | ${p.jumlahPM} PM`),
                cx + 2.5,
                sy + 32.5,
                { maxWidth: cardW - 5 }
              );
              if (p.caption) {
                pdf.text(pdfSafe(p.caption), cx + 2.5, sy + 37, { maxWidth: cardW - 5 });
              }
            });
            sy += cardH + 3.5;
          }
          drawPresetSignature(sy, "BAGIAN 8B - IKSS FOTO MENU HARIAN", "ikss", rangeLabel);
        }
      }
    }

    // 9. SEMUA FORM SOP (9A–9E — No orphan banner page, clean grouping, blank rows omitted, per-form TTDs)
    if (folderId === "form_sop") {

      const drawBorderlessMetaRows = (
        startY: number,
        rows: Array<{ label: string; value: string }>,
        formTitle: string
      ): number => {
        let curY = startY;
        const valW = Math.max(60, getContentW() - 52);
        rows.forEach((r) => {
          const valLines = pdf.splitTextToSize(pdfSafe(r.value || "-"), valW);
          const rowH = Math.max(4.4, valLines.length * 3.8);
          curY = ensurePageSpace(pdf, curY, rowH + 2, kopLines, profile, formTitle, assets);
          pdf.setTextColor(15, 23, 42);
          pdf.setFontSize(8.5);
          pdf.setFont("helvetica", "bold");
          pdf.text(pdfSafe(r.label), 14, curY);
          pdf.text(":", 60, curY);
          pdf.setFont("helvetica", "normal");
          pdf.text(valLines, 63, curY);
          curY += rowH;
        });
        return curY + 2;
      };

      const drawPdfCellBox = (
        x: number,
        y: number,
        w: number,
        h: number,
        text: string,
        opts?: {
          fill?: [number, number, number];
          textColor?: [number, number, number];
          bold?: boolean;
          fontSize?: number;
          align?: "left" | "center" | "right";
        }
      ) => {
        if (opts?.fill) {
          pdf.setFillColor(opts.fill[0], opts.fill[1], opts.fill[2]);
          pdf.setDrawColor(100, 116, 139);
          pdf.rect(x, y, w, h, "FD");
        } else {
          pdf.setDrawColor(148, 163, 184);
          pdf.rect(x, y, w, h, "S");
        }
        if (!text) return;
        const fs = opts?.fontSize ?? 7.5;
        pdf.setFont("helvetica", opts?.bold ? "bold" : "normal");
        pdf.setFontSize(fs);
        const tc = opts?.textColor || [15, 23, 42];
        pdf.setTextColor(tc[0], tc[1], tc[2]);
        const lines = pdf.splitTextToSize(text, Math.max(w - 2.4, 5)).slice(0, 4);
        const lineH = fs * 0.43;
        const blockH = lines.length * lineH;
        const topY = y + Math.max(2.6, (h - blockH) / 2 + lineH * 0.72);
        const al = opts?.align || "center";
        const tx = al === "right" ? x + w - 1.5 : al === "left" ? x + 1.5 : x + w / 2;
        lines.forEach((ln: string, li: number) => {
          pdf.text(ln, tx, topY + li * lineH, { align: al });
        });
      };

      const drawVectorCheckmark = (
        cx: number,
        cy: number,
        rgb: [number, number, number]
      ) => {
        pdf.setDrawColor(rgb[0], rgb[1], rgb[2]);
        pdf.setLineWidth(0.5);
        pdf.line(cx - 1.4, cy + 0.1, cx - 0.3, cy + 1.2);
        pdf.line(cx - 0.3, cy + 1.2, cx + 1.6, cy - 1.2);
        pdf.setLineWidth(0.2);
      };

      const allSop = orderedDays
        .flatMap((d) => (d.sopRecords || []).map((s) => ({ ...s, dateStr: s.dateStr || d.dateStr })))
        .sort((a, b) => a.dateStr.localeCompare(b.dateStr) || a.planTitle.localeCompare(b.planTitle));

      const uniquePlans = Array.from(new Set(allSop.map((s) => s.planTitle || "PESERTA DIDIK")));
      const organoRecords = allSop.filter(
        (s) =>
          s.organoleptikDishes &&
          s.organoleptikDishes.some((d) => d.namaHidangan && d.namaHidangan.trim() !== "")
      );

      let emittedSopPage = false;

      // 9A. Lampiran 3 — Checklist Uji Organoleptik (Borderless metadata + 2-row merged header + Pengawas Gizi right-aligned)
      organoRecords.forEach((s) => {
        emittedSopPage = true;
        startSectionPage(orientation);
        const dateFormatted = s.organoleptikTanggalLabel || formatIndonesianDate(s.dateStr) || s.dateStr;
        const formTitle = "CHECKLIST UJI ORGANOLEPTIK";
        let sy = drawKopHeader(pdf, kopLines, profile, formTitle, assets);

        const cw = getContentW();
        const pw = getW();
        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(8.5);
        pdf.setTextColor(15, 23, 42);
        pdf.text(pdfSafe(s.organoleptikLampiran || "Lampiran 3."), 14, sy);
        sy += 4.5;
        pdf.setFontSize(11);
        pdf.text(formTitle, pw / 2, sy, { align: "center" });
        sy += 4.5;
        pdf.setFontSize(9.5);
        pdf.text(pdfSafe((s.organoleptikKelompokSasaran || s.planTitle || "PESERTA DIDIK").toUpperCase()), pw / 2, sy, { align: "center" });
        sy += 5.5;

        const tempatInstansi = s.organoleptikTempat || profile.namaLembaga || "-";
        const namaRuang = s.organoleptikNamaTempat || "Ruang Ahli Gizi";
        sy = drawBorderlessMetaRows(
          sy,
          [
            { label: "Nama Pemeriksa", value: s.organoleptikPemeriksa || profile.namaAhliGizi || "-" },
            { label: "Tempat Pemeriksaan", value: tempatInstansi },
            { label: "Nama Tempat Pemeriksa", value: namaRuang },
            { label: "Hari / Tanggal Pemeriksa", value: dateFormatted },
            { label: "Waktu Pemeriksa", value: s.organoleptikWaktu || "-" },
          ],
          formTitle
        );

        const colPcts9a = [5.5, 26.5, 7.5, 7.5, 7.5, 8.5, 23, 14];
        const colW9a = colPcts9a.map((p) => (p / 100) * cw);
        const colX9a: number[] = [];
        let acc9a = 14;
        colW9a.forEach((w) => {
          colX9a.push(acc9a);
          acc9a += w;
        });

        const draw9aHeader = (curY: number): number => {
          const h1 = 6.5;
          const h2 = 5.5;
          const totalH = h1 + h2;
          const hdrFill: [number, number, number] = [226, 232, 240];
          drawPdfCellBox(colX9a[0], curY, colW9a[0], totalH, "No", { fill: hdrFill, bold: true, fontSize: 7.5 });
          drawPdfCellBox(colX9a[1], curY, colW9a[1], totalH, "Nama Hidangan", { fill: hdrFill, bold: true, fontSize: 7.5, align: "left" });
          const midSpanW = colW9a[2] + colW9a[3] + colW9a[4] + colW9a[5];
          drawPdfCellBox(colX9a[2], curY, midSpanW, h1, "Hasil Pemeriksaan\n(diberi skor 1-5)", { fill: hdrFill, bold: true, fontSize: 7 });
          ["Rasa", "Warna", "Aroma", "Tekstur"].forEach((lbl, si) => {
            drawPdfCellBox(colX9a[2 + si], curY + h1, colW9a[2 + si], h2, lbl, { fill: hdrFill, bold: true, fontSize: 7 });
          });
          drawPdfCellBox(
            colX9a[6],
            curY,
            colW9a[6],
            totalH,
            "Sebelum Pengantaran/\nTiba di Lokasi/\nSebelum Dikonsumsi",
            { fill: hdrFill, bold: true, fontSize: 6.4 }
          );
          drawPdfCellBox(colX9a[7], curY, colW9a[7], totalH, "Ket", { fill: hdrFill, bold: true, fontSize: 7.5 });
          return curY + totalH;
        };

        sy = ensurePageSpace(pdf, sy, 20, kopLines, profile, formTitle, assets);
        sy = draw9aHeader(sy);

        const dishes = (s.organoleptikDishes || []).filter((d) => d.namaHidangan?.trim());
        dishes.forEach((dish, di) => {
          const nameLines = pdf.splitTextToSize(pdfSafe(dish.namaHidangan || "-"), Math.max(colW9a[1] - 3, 12));
          const ketLines = pdf.splitTextToSize(pdfSafe(dish.ket ?? ""), Math.max(colW9a[7] - 3, 10));
          const maxL = Math.max(1, nameLines.length, ketLines.length);
          const rh = Math.max(6.2, maxL * 3.5 + 2.5);
          if (sy + rh > getH() - 16) {
            addSameOrientationPage(pdf);
            sy = drawKopHeader(pdf, kopLines, profile, formTitle, assets);
            sy = draw9aHeader(sy);
          }
          const zebra: [number, number, number] | undefined = di % 2 === 1 ? [248, 250, 252] : undefined;
          drawPdfCellBox(colX9a[0], sy, colW9a[0], rh, String(di + 1), { fill: zebra, fontSize: 7.5 });
          drawPdfCellBox(colX9a[1], sy, colW9a[1], rh, pdfSafe(dish.namaHidangan || "-"), { fill: zebra, bold: true, align: "left", fontSize: 7.5 });
          drawPdfCellBox(colX9a[2], sy, colW9a[2], rh, pdfSafe(dish.rasa ?? "5"), { fill: zebra, bold: true, fontSize: 7.5 });
          drawPdfCellBox(colX9a[3], sy, colW9a[3], rh, pdfSafe(dish.warna ?? "5"), { fill: zebra, bold: true, fontSize: 7.5 });
          drawPdfCellBox(colX9a[4], sy, colW9a[4], rh, pdfSafe(dish.aroma ?? "5"), { fill: zebra, bold: true, fontSize: 7.5 });
          drawPdfCellBox(colX9a[5], sy, colW9a[5], rh, pdfSafe(dish.tekstur ?? "5"), { fill: zebra, bold: true, fontSize: 7.5 });
          drawPdfCellBox(colX9a[6], sy, colW9a[6], rh, pdfSafe(dish.waktuUji ?? "Sebelum Pengantaran"), { fill: zebra, fontSize: 7.2 });
          drawPdfCellBox(colX9a[7], sy, colW9a[7], rh, pdfSafe(dish.ket ?? ""), { fill: zebra, align: "left", fontSize: 7.2 });
          sy += rh;
        });

        const fH9a = 6.8;
        if (sy + fH9a > getH() - 16) {
          addSameOrientationPage(pdf);
          sy = drawKopHeader(pdf, kopLines, profile, formTitle, assets);
          sy = draw9aHeader(sy);
        }
        const spanLeftW = colW9a.slice(0, 6).reduce((a, b) => a + b, 0);
        const spanRightW = colW9a[6] + colW9a[7];
        drawPdfCellBox(colX9a[0], sy, spanLeftW, fH9a, "Kesimpulan Menu MBG", {
          fill: [241, 245, 249],
          bold: true,
          fontSize: 7.5,
        });
        drawPdfCellBox(colX9a[6], sy, spanRightW, fH9a, pdfSafe(s.organoleptikKesimpulan || "Aman dikonsumsi"), {
          fill: [241, 245, 249],
          bold: true,
          fontSize: 7.5,
        });
        sy += fH9a + 4;

        sy = ensurePageSpace(pdf, sy, 18, kopLines, profile, formTitle, assets);
        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(7.5);
        pdf.setTextColor(15, 23, 42);
        pdf.text("Catatan :", 14, sy);
        sy += 3.5;
        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(7);
        pdf.text(
          "1. Pilih salah satu waktu untuk pengisian hasil pelaksanaan uji organoleptik (Sebelum Pengantaran/Saat Tiba di Lokasi/Sebelum Dikonsumsi).",
          14,
          sy,
          { maxWidth: cw }
        );
        sy += 4.5;
        pdf.text(
          "2. Form dibawa oleh supir untuk diberikan ke penanggung jawab program MBG dan diambil kembali bersamaan dengan pengambilan ompreng MBG dan dibawa kembali ke SPPG.",
          14,
          sy,
          { maxWidth: cw }
        );
        sy += 4.5;
        pdf.setFont("helvetica", "italic");
        pdf.text(
          "Keterangan Skor : Sangat Baik : 5 | BAIK : 4 | Cukup : 3 | Kurang : 2 | Tidak Baik : 1.",
          14,
          sy,
          { maxWidth: cw }
        );
        sy += 4;

        drawPresetSignature(sy, formTitle, "sop_organoleptik", dateFormatted);
      });

      // 9B. Lampiran 2 — Checklist Sampel Makanan (Split Lampiran 2 / Plan + No SOP + 5 borderless meta rows + 3-col TTD)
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
        emittedSopPage = true;
        startSectionPage(orientation);
        const formTitle = `CHECKLIST SAMPEL MAKANAN - ${planTitle.toUpperCase()}`;
        let sy = drawKopHeader(pdf, kopLines, profile, "CHECKLIST SAMPEL MAKANAN", assets);
        const pw = getW();

        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(8.5);
        pdf.setTextColor(15, 23, 42);
        pdf.text("Lampiran 2.", 14, sy);
        pdf.text(pdfSafe(planTitle.toUpperCase()), pw - 14, sy, { align: "right" });
        sy += 5;

        pdf.setFontSize(11);
        pdf.text("CHECKLIST SAMPEL MAKANAN", pw / 2, sy, { align: "center" });
        sy += 4.2;
        pdf.setFontSize(8.5);
        pdf.text(`No : ..... / SOP / SM / ${romanMonth} / ${year}`, pw / 2, sy, { align: "center" });
        sy += 5.5;

        sy = drawBorderlessMetaRows(
          sy,
          [
            { label: "Nama SPPG", value: profile.namaLembaga || "-" },
            { label: "ID SPPG", value: profile.idSPPG || "-" },
            { label: "Kelompok Sasaran", value: planTitle },
            { label: "Periode (Bulan)", value: monthName },
            { label: "Tahun", value: year },
          ],
          formTitle
        );

        sy = drawSimpleTable(
          pdf,
          sy,
          [
            { label: "Tanggal", width: 38, align: "left" },
            { label: "Pengantaran", width: 24, align: "center" },
            { label: "Nama Petugas", width: 40, align: "left" },
            { label: "Nama Makanan", width: 58, align: "left" },
            { label: "Paraf (Ka/Gizi)", width: 28, align: "center" },
          ],
          planRows.map((row) => [
            pdfSafe(formatIndonesianDate(row.dateStr) || row.dateStr),
            pdfSafe(row.pengantaran || `Ke - ${row.kloterIdx + 1}`),
            pdfSafe(row.namaPetugas || "-"),
            pdfSafe(row.namaMakanan || "-"),
            row.paraf ? "Sudah" : "",
          ]),
          kopLines,
          profile,
          formTitle,
          assets
        );
        drawPresetSignature(sy, formTitle, "sop_sampel", rangeLabel);
      });

      // 9C. Form Penyimpanan Sampel Makanan (Chiller) (9-col 2-row merged header + OK/NOK vector checkmarks)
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
        emittedSopPage = true;
        startSectionPage(orientation);
        const formTitle = "FORM PENYIMPANAN SAMPEL MAKANAN (CHILLER)";
        let sy = drawKopHeader(pdf, kopLines, profile, formTitle, assets);
        const cw = getContentW();
        const pw = getW();

        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(11);
        pdf.setTextColor(15, 23, 42);
        pdf.text(formTitle, pw / 2, sy, { align: "center" });
        sy += 4.5;
        pdf.setFontSize(9.5);
        pdf.text(pdfSafe(planTitle.toUpperCase()), pw / 2, sy, { align: "center" });
        sy += 5;
        pdf.setFontSize(8);
        pdf.text(pdfSafe(`Bulan: ${monthName}   Tahun: ${year}`), 14, sy);
        pdf.text(pdfSafe(`SPPG ${profile.namaLembaga || "-"} / ID SPPG : ${profile.idSPPG || "-"}`), pw - 14, sy, { align: "right" });
        sy += 3.5;

        const colPcts9c = [24, 9, 5, 5, 17, 12, 8, 12, 8];
        const colW9c = colPcts9c.map((p) => (p / 100) * cw);
        const colX9c: number[] = [];
        let acc9c = 14;
        colW9c.forEach((w) => {
          colX9c.push(acc9c);
          acc9c += w;
        });

        const draw9cHeader = (curY: number): number => {
          const h1 = 5.5;
          const h2 = 5.5;
          const totalH = h1 + h2;
          const hdrFill: [number, number, number] = [226, 232, 240];
          drawPdfCellBox(colX9c[0], curY, colW9c[0], totalH, "Kode Identitas Makanan", { fill: hdrFill, bold: true, fontSize: 7, align: "left" });
          drawPdfCellBox(colX9c[1], curY, colW9c[1], totalH, "Jumlah\nSampel", { fill: hdrFill, bold: true, fontSize: 6.8 });
          drawPdfCellBox(colX9c[2], curY, colW9c[2] + colW9c[3], h1, "Kondisi Sampel", { fill: hdrFill, bold: true, fontSize: 6.8 });
          drawPdfCellBox(colX9c[2], curY + h1, colW9c[2], h2, "OK", { fill: hdrFill, bold: true, fontSize: 6.8 });
          drawPdfCellBox(colX9c[3], curY + h1, colW9c[3], h2, "NOK", { fill: hdrFill, bold: true, fontSize: 6.8 });
          drawPdfCellBox(colX9c[4], curY, colW9c[4], totalH, "Nama Penanggung\nJawab", { fill: hdrFill, bold: true, fontSize: 6.8, align: "left" });
          drawPdfCellBox(colX9c[5], curY, colW9c[5] + colW9c[6], h1, "Masuk Chiler", { fill: hdrFill, bold: true, fontSize: 6.8 });
          drawPdfCellBox(colX9c[5], curY + h1, colW9c[5], h2, "Tanggal", { fill: hdrFill, bold: true, fontSize: 6.8 });
          drawPdfCellBox(colX9c[6], curY + h1, colW9c[6], h2, "Jam", { fill: hdrFill, bold: true, fontSize: 6.8 });
          drawPdfCellBox(colX9c[7], curY, colW9c[7] + colW9c[8], h1, "Keluar Chiler", { fill: hdrFill, bold: true, fontSize: 6.8 });
          drawPdfCellBox(colX9c[7], curY + h1, colW9c[7], h2, "Tanggal", { fill: hdrFill, bold: true, fontSize: 6.8 });
          drawPdfCellBox(colX9c[8], curY + h1, colW9c[8], h2, "Jam", { fill: hdrFill, bold: true, fontSize: 6.8 });
          return curY + totalH;
        };

        sy = ensurePageSpace(pdf, sy, 20, kopLines, profile, formTitle, assets);
        sy = draw9cHeader(sy);

        chillerRows.forEach((s, idx) => {
          const isOk = s.penyimpananKondisi !== "NOK";
          const isNok = s.penyimpananKondisi === "NOK";
          const mParts = (s.penyimpananMasuk || "").split(" ");
          const kParts = (s.penyimpananKeluar || "").split(" ");
          const mTgl = s.penyimpananMasukTanggal || mParts[0] || "-";
          const mJam = s.penyimpananMasukJam || mParts[1] || "-";
          const kTgl = s.penyimpananKeluarTanggal || kParts[0] || "-";
          const kJam = s.penyimpananKeluarJam || kParts[1] || "-";
          const kodeLines = pdf.splitTextToSize(pdfSafe(s.penyimpananKode || "-"), Math.max(colW9c[0] - 2.5, 10));
          const pjText = pdfSafe(profile.namaAhliGizi || s.organoleptikPemeriksa || "-");
          const pjLines = pdf.splitTextToSize(pjText, Math.max(colW9c[4] - 2.5, 10));
          const rh = Math.max(6.4, Math.max(kodeLines.length, pjLines.length) * 3.4 + 2.4);

          if (sy + rh > getH() - 16) {
            addSameOrientationPage(pdf);
            sy = drawKopHeader(pdf, kopLines, profile, formTitle, assets);
            sy = draw9cHeader(sy);
          }
          const zebra: [number, number, number] | undefined = idx % 2 === 1 ? [248, 250, 252] : undefined;
          drawPdfCellBox(colX9c[0], sy, colW9c[0], rh, pdfSafe(s.penyimpananKode || "-"), { fill: zebra, bold: true, align: "left", fontSize: 7 });
          drawPdfCellBox(colX9c[1], sy, colW9c[1], rh, pdfSafe(s.penyimpananJumlah || "1 Porsi"), { fill: zebra, fontSize: 7 });
          drawPdfCellBox(colX9c[2], sy, colW9c[2], rh, "", { fill: zebra });
          drawPdfCellBox(colX9c[3], sy, colW9c[3], rh, "", { fill: zebra });
          if (isOk) drawVectorCheckmark(colX9c[2] + colW9c[2] / 2, sy + rh / 2, [4, 120, 87]);
          if (isNok) drawVectorCheckmark(colX9c[3] + colW9c[3] / 2, sy + rh / 2, [185, 28, 28]);
          drawPdfCellBox(colX9c[4], sy, colW9c[4], rh, pjText, { fill: zebra, align: "left", fontSize: 7 });
          drawPdfCellBox(colX9c[5], sy, colW9c[5], rh, pdfSafe(mTgl), { fill: zebra, fontSize: 6.8 });
          drawPdfCellBox(colX9c[6], sy, colW9c[6], rh, pdfSafe(mJam), { fill: zebra, fontSize: 6.8 });
          drawPdfCellBox(colX9c[7], sy, colW9c[7], rh, pdfSafe(kTgl), { fill: zebra, fontSize: 6.8 });
          drawPdfCellBox(colX9c[8], sy, colW9c[8], rh, pdfSafe(kJam), { fill: zebra, fontSize: 6.8 });
          sy += rh;
        });

        drawPresetSignature(sy + 2, formTitle, "sop_chiller", rangeLabel);
      });

      const drawGroupedSuhuPdfTable = (
        startY: number,
        dayRecords: Array<{ dateStr: string; paraf: boolean; dishes: Array<{ namaMakanan: string; suhuC: string }> }>,
        formTitle: string
      ): number => {
        let curY = startY;
        const cw = getContentW();
        const colW = [0.24 * cw, 0.46 * cw, 0.18 * cw, 0.12 * cw];
        const colX = [14, 14 + colW[0], 14 + colW[0] + colW[1], 14 + colW[0] + colW[1] + colW[2]];
        const hdrFill: [number, number, number] = [226, 232, 240];

        const drawSuhuHeader = (yPos: number): number => {
          const hh = 7;
          drawPdfCellBox(colX[0], yPos, colW[0], hh, "Tanggal", { fill: hdrFill, bold: true, align: "left", fontSize: 8 });
          drawPdfCellBox(colX[1], yPos, colW[1], hh, "Nama Makanan", { fill: hdrFill, bold: true, align: "left", fontSize: 8 });
          drawPdfCellBox(colX[2], yPos, colW[2], hh, "Suhu Makanan (°C)", { fill: hdrFill, bold: true, align: "center", fontSize: 8 });
          drawPdfCellBox(colX[3], yPos, colW[3], hh, "Paraf", { fill: hdrFill, bold: true, align: "center", fontSize: 8 });
          return yPos + hh;
        };

        curY = ensurePageSpace(pdf, curY, 20, kopLines, profile, formTitle, assets);
        curY = drawSuhuHeader(curY);

        dayRecords.forEach((rec, rIdx) => {
          const dateLbl = pdfSafe(formatIndonesianDate(rec.dateStr) || rec.dateStr);
          const zebra: [number, number, number] | undefined = rIdx % 2 === 1 ? [248, 250, 252] : undefined;
          const rowHeights = rec.dishes.map((d) => {
            const lines = pdf.splitTextToSize(pdfSafe(d.namaMakanan), Math.max(colW[1] - 3, 12));
            return Math.max(6.2, lines.length * 3.5 + 2.5);
          });
          const totalGroupH = rowHeights.reduce((a, b) => a + b, 0);

          if (curY + totalGroupH > getH() - 16 && totalGroupH < getH() - 48) {
            addSameOrientationPage(pdf);
            curY = drawKopHeader(pdf, kopLines, profile, formTitle, assets);
            curY = drawSuhuHeader(curY);
          }

          let sliceStart = 0;
          while (sliceStart < rec.dishes.length) {
            let sliceH = 0;
            let sliceEnd = sliceStart;
            while (sliceEnd < rec.dishes.length) {
              const nextH = rowHeights[sliceEnd];
              if (sliceEnd > sliceStart && curY + sliceH + nextH > getH() - 16) break;
              sliceH += nextH;
              sliceEnd++;
              if (curY + sliceH > getH() - 16) break;
            }
            if (curY + sliceH > getH() - 16) {
              addSameOrientationPage(pdf);
              curY = drawKopHeader(pdf, kopLines, profile, formTitle, assets);
              curY = drawSuhuHeader(curY);
              continue;
            }

            drawPdfCellBox(colX[0], curY, colW[0], sliceH, dateLbl, { fill: zebra, bold: true, align: "left", fontSize: 7.5 });
            drawPdfCellBox(colX[3], curY, colW[3], sliceH, rec.paraf ? "Sudah" : "", { fill: zebra, bold: true, align: "center", fontSize: 7.5 });

            let dishY = curY;
            for (let di = sliceStart; di < sliceEnd; di++) {
              const dish = rec.dishes[di];
              const rh = rowHeights[di];
              drawPdfCellBox(colX[1], dishY, colW[1], rh, pdfSafe(dish.namaMakanan), { fill: zebra, align: "left", fontSize: 7.5 });
              drawPdfCellBox(colX[2], dishY, colW[2], rh, dish.suhuC ? pdfSafe(dish.suhuC) : "", { fill: zebra, bold: true, align: "center", fontSize: 7.5 });
              dishY += rh;
            }

            curY += sliceH;
            sliceStart = sliceEnd;
            if (sliceStart < rec.dishes.length) {
              addSameOrientationPage(pdf);
              curY = drawKopHeader(pdf, kopLines, profile, formTitle, assets);
              curY = drawSuhuHeader(curY);
            }
          }
        });

        return curY + 3;
      };

      // 9D. Laporan Suhu Makanan Masak (Grouped per plan, vertical rowSpan per Tanggal, Pengawas Gizi TTD)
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
        emittedSopPage = true;
        startSectionPage(orientation);
        const formTitle = "LAPORAN SUHU MAKANAN MASAK";
        let sy = drawKopHeader(pdf, kopLines, profile, formTitle, assets);
        const pw = getW();

        pdf.setFont("helvetica", "bolditalic");
        pdf.setFontSize(11);
        pdf.setTextColor(15, 23, 42);
        pdf.text(formTitle, pw / 2, sy, { align: "center" });
        sy += 5;
        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(8.5);
        pdf.setTextColor(17, 36, 97);
        pdf.text(pdfSafe(`Bulan : ${monthYearDisplay}`), 14, sy);
        pdf.text(pdfSafe(`Kelompok Sasaran: ${planTitle}`), pw - 14, sy, { align: "right" });
        sy += 3.5;

        sy = drawGroupedSuhuPdfTable(sy, dayGroups9d, formTitle);
        drawPresetSignature(sy, formTitle, "sop_suhu", rangeLabel);
      });

      // 9E. Laporan Suhu Makanan Masuk Ompreng (Grouped per plan, vertical rowSpan per Tanggal, Pengawas Gizi TTD)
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
        emittedSopPage = true;
        startSectionPage(orientation);
        const formTitle = "LAPORAN SUHU MAKANAN MASUK OMPRENG";
        let sy = drawKopHeader(pdf, kopLines, profile, formTitle, assets);
        const pw = getW();

        pdf.setFont("helvetica", "bolditalic");
        pdf.setFontSize(11);
        pdf.setTextColor(15, 23, 42);
        pdf.text(formTitle, pw / 2, sy, { align: "center" });
        sy += 5;
        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(8.5);
        pdf.setTextColor(17, 36, 97);
        pdf.text(pdfSafe(`Bulan : ${monthYearDisplay}`), 14, sy);
        pdf.text(pdfSafe(`Kelompok Sasaran: ${planTitle}`), pw - 14, sy, { align: "right" });
        sy += 3.5;

        sy = drawGroupedSuhuPdfTable(sy, dayGroups9e, formTitle);
        drawPresetSignature(sy, formTitle, "sop_suhu", rangeLabel);
      });

      // 9F. Lampiran 2 — Formulir Checklist Pemorsian dan Berat Porsi MBG
      allSop
        .filter((s) => (s.pemorsianRows || []).length > 0)
        .forEach((s) => {
          const pemRows = s.pemorsianRows || [];
          const dateFormatted = s.pemorsianTanggalLabel || formatIndonesianDate(s.dateStr) || s.dateStr;
          emittedSopPage = true;
          startSectionPage(orientation);
          const formTitle = "FORMULIR CHECKLIST PEMORSIAN DAN BERAT PORSI MBG";
          let sy = drawKopHeader(pdf, kopLines, profile, formTitle, assets);
          const pw = getW();

          pdf.setFont("helvetica", "bold");
          pdf.setFontSize(8.5);
          pdf.setTextColor(15, 23, 42);
          pdf.text(pdfSafe(s.pemorsianLampiran || "Lampiran 2."), 14, sy);
          pdf.text(
            pdfSafe(
              s.pemorsianKelompokSasaran ||
                `KELOMPOK SASARAN: ${(s.planTitle || "PESERTA DIDIK").toUpperCase()}`
            ),
            pw - 14,
            sy,
            { align: "right" }
          );
          sy += 5;

          pdf.setFontSize(11);
          pdf.text(formTitle, pw / 2, sy, { align: "center" });
          sy += 4.2;
          pdf.setFont("helvetica", "italic");
          pdf.setFontSize(8.5);
          pdf.text("Satuan Pelayanan Pemenuhan Gizi (SPPG)", pw / 2, sy, { align: "center" });
          sy += 5.5;

          sy = drawBorderlessMetaRows(
            sy,
            [
              { label: "Nama SPPG / Lokasi", value: s.pemorsianNamaSppg || profile.namaLembaga || "-" },
              { label: "ID SPPG", value: s.pemorsianIdSppg || profile.idSPPG || "-" },
              { label: "Hari / Tanggal", value: dateFormatted },
              { label: "Siklus Menu Hari Ini", value: s.pemorsianSiklusMenu || "-" },
            ],
            formTitle
          );

          const cw9f = getContentW();
          const colPcts9f = [24, 13, 10, 10, 10, 11, 22];
          const colW9f = colPcts9f.map((p) => (p / 100) * cw9f);
          sy = drawSimpleTable(
            pdf,
            sy,
            [
              { label: "Komponen Menu", width: colW9f[0], align: "left" },
              { label: "Standar Gramasi (gr)", width: colW9f[1], align: "center" },
              { label: "Sampel 1 (gr)", width: colW9f[2], align: "center" },
              { label: "Sampel 2 (gr)", width: colW9f[3], align: "center" },
              { label: "Sampel 3 (gr)", width: colW9f[4], align: "center" },
              { label: "Rata-Rata (gr)", width: colW9f[5], align: "center" },
              { label: "Keterangan / Kesesuaian", width: colW9f[6], align: "center" },
            ],
            pemRows.map((r) => [
              pdfSafe(r.komponenMenu || "-"),
              pdfSafe(r.standarGramasi || ""),
              pdfSafe(r.sampel1 || ""),
              pdfSafe(r.sampel2 || ""),
              pdfSafe(r.sampel3 || ""),
              pdfSafe(r.rataRata || ""),
              pdfSafe(r.keterangan || ""),
            ]),
            kopLines,
            profile,
            formTitle,
            assets
          );
          drawPresetSignature(sy, formTitle, "sop_pemorsian", dateFormatted);
        });

      // 9G. Formulir Pencatatan Suhu dan Waktu Pendinginan Makanan (Otomatis Lanskap agar 13 kolom terbaca jelas)
      allSop
        .filter((s) => (s.pendinginanRows || []).length > 0)
        .forEach((s) => {
          const pendRows = s.pendinginanRows || [];
          const dateFormatted = s.pendinginanTanggalLabel || formatIndonesianDate(s.dateStr) || s.dateStr;
          emittedSopPage = true;
          startSectionPage("landscape");
          const formTitle = "FORMULIR PENCATATAN SUHU DAN WAKTU PENDINGINAN MAKANAN";
          let sy = drawKopHeader(pdf, kopLines, profile, formTitle, assets);
          const cw = getContentW();
          const pw = getW();

          pdf.setFont("helvetica", "bold");
          pdf.setFontSize(10.5);
          pdf.setTextColor(15, 23, 42);
          pdf.text(formTitle, pw / 2, sy, { align: "center" });
          sy += 4.3;
          pdf.setFontSize(8.5);
          pdf.setTextColor(51, 65, 85);
          pdf.text(
            pdfSafe(
              s.pendinginanKelompokSasaran ||
                `Kelompok Sasaran: ${s.planTitle || "PESERTA DIDIK"}${
                  s.pendinginanPmCount && s.pendinginanPmCount > 0
                    ? ` · Target Produksi PM: ${s.pendinginanPmCount.toLocaleString("id-ID")} Porsi`
                    : ""
                }`
            ),
            pw / 2,
            sy,
            { align: "center" }
          );
          sy += 4.5;

          const metaCol1 = Math.min(48, cw * 0.2);
          const metaCol2 = cw - metaCol1;
          const metaPairs: Array<[string, string, boolean?]> = [
            ["Nama SPPG", s.pendinginanNamaSppg || profile.namaLembaga || "-"],
            ["Tanggal Produksi", dateFormatted, true],
            ["Petugas", s.pendinginanPetugas || "-"],
            ["Verifikator", s.pendinginanVerifikator || "-"],
          ];
          metaPairs.forEach(([lbl, val, isBoldVal]) => {
            drawPdfCellBox(14, sy, metaCol1, 5.2, pdfSafe(lbl), {
              fill: [248, 250, 252],
              bold: true,
              align: "left",
              fontSize: 7.5,
            });
            drawPdfCellBox(14 + metaCol1, sy, metaCol2, 5.2, pdfSafe(`: ${val}`), {
              bold: Boolean(isBoldVal),
              align: "left",
              fontSize: 7.5,
            });
            sy += 5.2;
          });

          sy += 2;
          pdf.setFont("helvetica", "normal");
          pdf.setFontSize(6.8);
          pdf.setTextColor(30, 41, 59);
          const petunjuk = pdfSafe(
            'Petunjuk pengisian: Catat setiap tahap pengolahan secara terpisah. Satu baris = satu komponen menu dalam satu tahap. Suhu dicatat menggunakan termometer probe yang telah dikalibrasi. "Waktu mulai resting" adalah saat makanan selesai dimasak dan dipindahkan ke wadah resting; "waktu selesai resting" adalah saat komponen siap dilakukan pemorsian.'
          );
          const pLines = pdf.splitTextToSize(petunjuk, cw);
          pdf.text(pLines, 14, sy);
          sy += pLines.length * 3.1 + 1.5;

          const colPcts9g = [4, 5, 9, 15, 8, 6, 7, 6, 7, 8, 6, 13, 6];
          const colW9g = colPcts9g.map((p) => (p / 100) * cw);
          const colX9g: number[] = [];
          let acc9g = 14;
          colW9g.forEach((wCol) => {
            colX9g.push(acc9g);
            acc9g += wCol;
          });

          const draw9gHeader = (curY: number): number => {
            const h1 = 5.6;
            const h2 = 6.2;
            const totalH = h1 + h2;
            const hdrFill: [number, number, number] = [217, 217, 217];
            drawPdfCellBox(colX9g[0], curY, colW9g[0], totalH, "No.", { fill: hdrFill, bold: true, fontSize: 6.5 });
            drawPdfCellBox(colX9g[1], curY, colW9g[1], totalH, "Tahap", { fill: hdrFill, bold: true, fontSize: 6.5 });
            drawPdfCellBox(colX9g[2], curY, colW9g[2], totalH, "Jenis\nMenu", { fill: hdrFill, bold: true, fontSize: 6.5 });
            drawPdfCellBox(colX9g[3], curY, colW9g[3], totalH, "Nama Menu / Olahan", { fill: hdrFill, bold: true, fontSize: 6.5, align: "left" });
            drawPdfCellBox(colX9g[4], curY, colW9g[4], totalH, "Jumlah\nProduksi", { fill: hdrFill, bold: true, fontSize: 6.3 });
            drawPdfCellBox(colX9g[5], curY, colW9g[5] + colW9g[6], h1, "Mulai Resting", { fill: hdrFill, bold: true, fontSize: 6.5 });
            drawPdfCellBox(colX9g[5], curY + h1, colW9g[5], h2, "Pukul", { fill: hdrFill, bold: true, fontSize: 6.2 });
            drawPdfCellBox(colX9g[6], curY + h1, colW9g[6], h2, "Suhu\n(°C)", { fill: hdrFill, bold: true, fontSize: 6.2 });
            drawPdfCellBox(colX9g[7], curY, colW9g[7] + colW9g[8], h1, "Selesai Resting", { fill: hdrFill, bold: true, fontSize: 6.5 });
            drawPdfCellBox(colX9g[7], curY + h1, colW9g[7], h2, "Pukul", { fill: hdrFill, bold: true, fontSize: 6.2 });
            drawPdfCellBox(colX9g[8], curY + h1, colW9g[8], h2, "Suhu\n(°C)", { fill: hdrFill, bold: true, fontSize: 6.2 });
            drawPdfCellBox(colX9g[9], curY, colW9g[9], totalH, "Total Durasi\n(menit)", { fill: hdrFill, bold: true, fontSize: 6.2 });
            drawPdfCellBox(colX9g[10], curY, colW9g[10], totalH, "Suhu\nRuang (°C)", { fill: hdrFill, bold: true, fontSize: 6.2 });
            drawPdfCellBox(colX9g[11], curY, colW9g[11], totalH, "Keterangan /\nTindakan Koreksi", { fill: hdrFill, bold: true, fontSize: 6.3, align: "left" });
            drawPdfCellBox(colX9g[12], curY, colW9g[12], totalH, "Paraf", { fill: hdrFill, bold: true, fontSize: 6.5 });
            return curY + totalH;
          };

          sy = ensurePageSpace(pdf, sy, 20, kopLines, profile, formTitle, assets);
          sy = draw9gHeader(sy);

          pendRows.forEach((r, rIdx) => {
            const menuLines = pdf.splitTextToSize(pdfSafe(r.namaMenuOlahan || ""), Math.max(colW9g[3] - 2.4, 12));
            const ketLines = pdf.splitTextToSize(pdfSafe(r.keterangan || ""), Math.max(colW9g[11] - 2.4, 12));
            const maxLines = Math.max(1, menuLines.length, ketLines.length);
            const rh = Math.max(5.8, maxLines * 3.1 + 2.2);
            if (sy + rh > getH() - 16) {
              addSameOrientationPage(pdf);
              sy = drawKopHeader(pdf, kopLines, profile, formTitle, assets);
              sy = draw9gHeader(sy);
            }
            const zebra: [number, number, number] | undefined = rIdx % 2 === 1 ? [248, 250, 252] : undefined;
            drawPdfCellBox(colX9g[0], sy, colW9g[0], rh, String(rIdx + 1), { fill: zebra, fontSize: 6.8 });
            drawPdfCellBox(colX9g[1], sy, colW9g[1], rh, pdfSafe(r.tahap || ""), { fill: zebra, bold: true, fontSize: 6.8 });
            drawPdfCellBox(colX9g[2], sy, colW9g[2], rh, pdfSafe(r.jenisMenu || ""), { fill: zebra, align: "left", fontSize: 6.6 });
            drawPdfCellBox(colX9g[3], sy, colW9g[3], rh, pdfSafe(r.namaMenuOlahan || ""), { fill: zebra, bold: true, align: "left", fontSize: 6.8 });
            drawPdfCellBox(colX9g[4], sy, colW9g[4], rh, pdfSafe(r.jumlahProduksi || ""), { fill: zebra, fontSize: 6.6 });
            drawPdfCellBox(colX9g[5], sy, colW9g[5], rh, pdfSafe(r.mulaiPukul || ""), { fill: zebra, fontSize: 6.8 });
            drawPdfCellBox(colX9g[6], sy, colW9g[6], rh, pdfSafe(r.mulaiSuhu || ""), { fill: zebra, fontSize: 6.8 });
            drawPdfCellBox(colX9g[7], sy, colW9g[7], rh, pdfSafe(r.selesaiPukul || ""), { fill: zebra, fontSize: 6.8 });
            drawPdfCellBox(colX9g[8], sy, colW9g[8], rh, pdfSafe(r.selesaiSuhu || ""), { fill: zebra, fontSize: 6.8 });
            drawPdfCellBox(colX9g[9], sy, colW9g[9], rh, pdfSafe(r.durasiMenit || ""), { fill: zebra, bold: true, fontSize: 6.8 });
            drawPdfCellBox(colX9g[10], sy, colW9g[10], rh, pdfSafe(r.suhuRuang || ""), { fill: zebra, fontSize: 6.8 });
            drawPdfCellBox(colX9g[11], sy, colW9g[11], rh, pdfSafe(r.keterangan || ""), { fill: zebra, align: "left", fontSize: 6.4 });
            drawPdfCellBox(colX9g[12], sy, colW9g[12], rh, "", { fill: zebra });
            if (r.parafChecked) {
              drawVectorCheckmark(colX9g[12] + colW9g[12] / 2, sy + rh / 2, [4, 120, 87]);
            }
            sy += rh;
          });

          sy += 2.5;
          sy = ensurePageSpace(pdf, sy, 28, kopLines, profile, formTitle, assets);
          pdf.setFont("helvetica", "normal");
          pdf.setFontSize(6.6);
          pdf.setTextColor(30, 41, 59);
          const traceNote = pdfSafe(
            "Catatan penting: Formulir ini merekam proses per tahap. Nomor tahap harus konsisten dengan identifikasi tahap pada proses memasak, pemorsian, dan pencatatan pengiriman agar keterlacakan (traceability) terjaga."
          );
          const traceLines = pdf.splitTextToSize(traceNote, cw);
          pdf.text(traceLines, 14, sy);
          sy += traceLines.length * 3.0 + 1.5;

          const refBoxH = 4.2 + PENDINGINAN_SOP_REFERENCE_ITEMS.length * 3.1;
          sy = ensurePageSpace(pdf, sy, refBoxH + 2, kopLines, profile, formTitle, assets);
          pdf.setFillColor(248, 250, 252);
          pdf.setDrawColor(203, 213, 225);
          pdf.rect(14, sy, cw, refBoxH, "FD");
          pdf.setFont("helvetica", "bold");
          pdf.setFontSize(6.4);
          pdf.setTextColor(15, 23, 42);
          pdf.text(
            "RUJUKAN STANDAR SOP PENDINGINAN MAKANAN (PROGRAM MBG / BGN & PERMENKES JASABOGA)",
            16,
            sy + 3.4
          );
          let refY = sy + 6.5;
          PENDINGINAN_SOP_REFERENCE_ITEMS.forEach((ref) => {
            pdf.setFont("helvetica", "normal");
            pdf.setFontSize(6.2);
            pdf.text(pdfSafe(`${ref.label}: ${ref.standard}`), 16, refY, { maxWidth: cw - 4 });
            refY += 3.1;
          });
          sy += refBoxH + 2;

          drawPresetSignature(sy, formTitle, "sop_pendinginan", dateFormatted);
        });

      if (!emittedSopPage && filteredSavedSopArchives.length === 0) {
        startSectionPage(orientation);
        const title = "BAGIAN 9 - SEMUA FORM SOP (7 FORMULIR LENGKAP)";
        const sy = drawSectionHeader(title, `Periode ${rangeLabel}`);
        pdf.setFont("helvetica", "italic");
        pdf.setFontSize(9);
        pdf.setTextColor(100, 116, 139);
        pdf.text("Belum ada data atau lembar kerja Form SOP pada rentang tanggal terpilih.", 14, sy + 4);
      }
    }
  }

  // Add running footers with dynamic dimensions across all non-poster pages
  const totalPages = pdf.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    if (coverPageNumber === p) continue;
    pdf.setPage(p);
    const pw = getW();
    const ph = getH();
    const pageOrientLabel = pw > ph ? "Lanskap" : "Potret";
    pdf.setFont("helvetica", "italic");
    pdf.setFontSize(7);
    pdf.setTextColor(100, 116, 139);
    pdf.text(
      pdfSafe(
        `${profile.namaLembaga || "SPPG"}${profile.idSPPG ? ` (ID: ${profile.idSPPG})` : ""} | Arsip Resmi SISPERMBG | ${paperSize} ${pageOrientLabel}`
      ),
      14,
      ph - 7
    );
    pdf.text(`Halaman ${p} dari ${totalPages}`, pw - 14, ph - 7, { align: "right" });
  }

  const blob = pdf.output("blob");
  const rawName =
    (documentTitle || `Laporan_Lengkap_SISPERMBG_${normRange.start || "Semua"}_sd_${normRange.end || "Semua"}`)
      .replace(/[\\/:*?"<>|]+/g, "_")
      .replace(/\s+/g, "_")
      .slice(0, 80) + `_${paperSize}_${orientation === "landscape" ? "Lanskap" : "Potret"}.pdf`;

  return { blob, filename: rawName };
}
