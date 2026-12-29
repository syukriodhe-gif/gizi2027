/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  AlignmentType,
  BorderStyle,
  Document,
  ImageRun,
  Packer,
  PageBreak,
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
import { SPPGProfile } from "../types";

export type HandbookCoverSectionId =
  | "cover_utama"
  | "master_menu"
  | "nilai_gizi"
  | "food_cost"
  | "ikss"
  | "pm_peserta_didik"
  | "pm_3b"
  | "formulir";

export type HandbookCoverTemplateStyle = "poster_bgn" | "indigo_card";

export type HandbookCoverThemeId =
  | "indigo_bgn"
  | "emerald_gizi"
  | "navy_executive"
  | "slate_formal";

export interface HandbookCoverThemeMeta {
  id: HandbookCoverThemeId;
  label: string;
  primaryHex: string;
  secondaryHex: string;
  accentHex: string;
  softBgHex: string;
  previewGradient: string;
}

export const HANDBOOK_COVER_THEMES: Record<HandbookCoverThemeId, HandbookCoverThemeMeta> = {
  indigo_bgn: {
    id: "indigo_bgn",
    label: "Indigo BGN (Resmi)",
    primaryHex: "1E1B4B",
    secondaryHex: "312E81",
    accentHex: "4F46E5",
    softBgHex: "EEF2FF",
    previewGradient: "from-indigo-900 via-indigo-950 to-slate-950",
  },
  emerald_gizi: {
    id: "emerald_gizi",
    label: "Zamrud Gizi Nusantara",
    primaryHex: "064E3B",
    secondaryHex: "065F46",
    accentHex: "059669",
    softBgHex: "ECFDF5",
    previewGradient: "from-emerald-900 via-teal-950 to-slate-950",
  },
  navy_executive: {
    id: "navy_executive",
    label: "Biru Samudra Eksekutif",
    primaryHex: "0F172A",
    secondaryHex: "1E3A8A",
    accentHex: "0284C7",
    softBgHex: "F0F9FF",
    previewGradient: "from-slate-900 via-blue-950 to-slate-950",
  },
  slate_formal: {
    id: "slate_formal",
    label: "Slate Klasik Resmi",
    primaryHex: "1E293B",
    secondaryHex: "334155",
    accentHex: "475569",
    softBgHex: "F8FAFC",
    previewGradient: "from-slate-800 via-slate-900 to-zinc-950",
  },
};

export interface HandbookCoverItemConfig {
  id: HandbookCoverSectionId;
  sidebarLabel: string;
  kickerTop: string;
  sectionKicker: string;
  sectionTitle: string;
  subtitle: string;
  highlights: [string, string, string];
  leftClipboardTitle: string;
  leftClipboardItems: [string, string, string, string];
  rightClipboardTitle: string;
  rightClipboardCols: [string, string, string];
  documentCode: string;
}

export interface HandbookCoverState {
  templateStyle: HandbookCoverTemplateStyle;
  handbookTitle: string;
  ribbonText: string;
  handbookSubtitle: string;
  periodLabel: string;
  editionLabel: string;
  institutionName: string;
  preparedBy: string;
  sloganLine1: string;
  sloganLine2: string;
  customBgUrl: string;
  customLeftLogoUrl: string;
  customLogoUrl: string;
  themeId: HandbookCoverThemeId;
  sections: Record<HandbookCoverSectionId, HandbookCoverItemConfig>;
}

export const HANDBOOK_COVER_ORDER: HandbookCoverSectionId[] = [
  "cover_utama",
  "master_menu",
  "nilai_gizi",
  "food_cost",
  "ikss",
  "pm_peserta_didik",
  "pm_3b",
  "formulir",
];

export function createDefaultHandbookCoverState(profile?: Partial<SPPGProfile>): HandbookCoverState {
  const sppgName = profile?.namaLembaga?.trim() || "SPPG Aktif";
  const preparedBy =
    profile?.namaAhliGizi?.trim() || profile?.namaKepala?.trim() || "Tim Gizi & Operasional SPPG";

  return {
    templateStyle: "poster_bgn",
    handbookTitle: "HANDBOOK OPERASIONAL SPPG",
    ribbonText: "MAKAN BERGIZI GRATIS",
    handbookSubtitle:
      "Kompilasi Standar Menu, Analisis Nilai Gizi, Pengendalian Food Cost, IKSS, Rekapitulasi Penerima Manfaat & Formulir SOP",
    periodLabel: profile?.tahunAnggaran?.trim()
      ? `Bulan Berjalan · TA ${profile.tahunAnggaran.trim()}`
      : "Bulan Berjalan",
    editionLabel: "Juknis BGN No. 401.1/2025",
    institutionName: sppgName,
    preparedBy,
    sloganLine1: "Gizi Baik",
    sloganLine2: "Generasi Hebat",
    customBgUrl: "",
    customLeftLogoUrl: "",
    customLogoUrl: "",
    themeId: "indigo_bgn",
    sections: {
      cover_utama: {
        id: "cover_utama",
        sidebarLabel: "Cover Utama Handbook",
        kickerTop: "HANDBOOK RESMI",
        sectionKicker: "SAMPUL UTAMA DOKUMEN",
        sectionTitle: "HANDBOOK OPERASIONAL SPPG",
        subtitle:
          "Bundel dokumentasi terpadu Program Makan Bergizi Gratis (MBG) mencakup Master Menu, Nilai Gizi, Food Cost, IKSS, Penerima Manfaat Peserta Didik, 3B, dan Formulir Kerja.",
        highlights: [
          "01. Master Menu & Nilai Gizi",
          "02. Food Cost & Evaluasi IKSS",
          "03. PM Peserta Didik, 3B & Formulir",
        ],
        leftClipboardTitle: "Cakupan Modul Utama",
        leftClipboardItems: [
          "Master Menu Siklus",
          "Analisis Nilai Gizi",
          "Food Cost & RAB",
          "Evaluasi Mutu IKSS",
        ],
        rightClipboardTitle: "Data Sasaran & SOP",
        rightClipboardCols: ["Bagian", "Sasaran / Modul", "Status"],
        documentCode: "DOK-HB-00",
      },
      master_menu: {
        id: "master_menu",
        sidebarLabel: "01. Cover Master Menu",
        kickerTop: "DOKUMEN PERENCANAAN",
        sectionKicker: "BAGIAN I · PERENCANAAN MENU",
        sectionTitle: "MASTER MENU",
        subtitle:
          "Susunan menu seimbang harian per kelompok sasaran (Peserta Didik Porsi Besar/Kecil, Kelompok 3B, dan Menu Diet Alergi) beserta jadwal kalender siklus SPPG.",
        highlights: [
          "Siklus Menu Terjadwal per Tanggal",
          "Menu Standar, Kering & Diet Alergi",
          "Tersinkronisasi Otomatis ke Food Cost",
        ],
        leftClipboardTitle: "Komponen Menu Harian",
        leftClipboardItems: [
          "Karbohidrat Pokok",
          "Lauk Hewani & Nabati",
          "Sayuran Segar",
          "Buah & Susu / Alergi",
        ],
        rightClipboardTitle: "Jadwal Siklus Menu",
        rightClipboardCols: ["Hari / Tgl", "Kelompok Sasaran", "Nama Menu"],
        documentCode: "DOK-HB-01",
      },
      nilai_gizi: {
        id: "nilai_gizi",
        sidebarLabel: "02. Cover Nilai Gizi",
        kickerTop: "LAPORAN ANALISIS",
        sectionKicker: "BAGIAN II · VALIDASI GIZI TKPI 2020",
        sectionTitle: "NILAI GIZI MENU",
        subtitle:
          "Perhitungan detail kandungan Energi (kkal), Protein, Lemak, Karbohidrat, dan Serat per porsi berdasarkan Tabel Komposisi Pangan Indonesia (TKPI) serta standar AKG Kemenkes.",
        highlights: [
          "Validasi Makro & Mikronutrien Harian",
          "Rujukan BDD & Berat Bersih per Porsi",
          "Kesesuaian Standar AKG per Sasaran",
        ],
        leftClipboardTitle: "Parameter Zat Gizi",
        leftClipboardItems: [
          "Energi (kkal)",
          "Protein (gram)",
          "Lemak Total (gram)",
          "Karbohidrat & Serat",
        ],
        rightClipboardTitle: "Rekap Kecukupan AKG",
        rightClipboardCols: ["Kategori", "Energi / Prot", "Status AKG"],
        documentCode: "DOK-HB-02",
      },
      food_cost: {
        id: "food_cost",
        sidebarLabel: "03. Cover Food Cost",
        kickerTop: "LAPORAN ANGGARAN",
        sectionKicker: "BAGIAN III · PENGENDALIAN BIAYA",
        sectionTitle: "FOOD COST & RAB",
        subtitle:
          "Rincian kebutuhan Berat Bersih (BB), Berat Kotor (BK), faktor penyusutan/buffer, alokasi bumbu, serta perbandingan realisasi unit cost terhadap pagu RAB Porsi Besar dan Porsi Kecil.",
        highlights: [
          "Kontrol Pagu RAB vs Realisasi Porsi",
          "Perhitungan BB, BK & Buffer Logistik",
          "Dasar Penyusunan Nota Pesanan Bahan",
        ],
        leftClipboardTitle: "Komponen Food Cost",
        leftClipboardItems: [
          "Berat Bersih & Kotor",
          "Buffer Penyusutan",
          "Alokasi Bumbu Dapur",
          "Unit Cost vs Pagu RAB",
        ],
        rightClipboardTitle: "Realisasi Harian RAB",
        rightClipboardCols: ["Tanggal", "Porsi K/B", "Total Biaya"],
        documentCode: "DOK-HB-03",
      },
      ikss: {
        id: "ikss",
        sidebarLabel: "04. Cover IKSS",
        kickerTop: "LAPORAN MUTU",
        sectionKicker: "BAGIAN IV · PENJAMINAN MUTU",
        sectionTitle: "PENGAWASAN IKSS",
        subtitle:
          "Rekapitulasi evaluasi pemenuhan indikator mutu gizi, variasi menu, higiene sanitasi dapur, keamanan pangan siap saji, serta arsip lembar kerja IKSS periodik.",
        highlights: [
          "Indikator Kelayakan Menu & Mutu Gizi",
          "Kontrol Keamanan Pangan & Sanitasi",
          "Arsip Lembar Evaluasi Terstruktur",
        ],
        leftClipboardTitle: "Cheklis Evaluasi IKSS",
        leftClipboardItems: [
          "Kesesuaian Porsi Gizi",
          "Kebersihan Dapur SPPG",
          "Higiene Penjamah",
          "Dokumentasi Foto Menu",
        ],
        rightClipboardTitle: "Rekap Lembar IKSS",
        rightClipboardCols: ["Tanggal", "Sasaran", "Keterangan"],
        documentCode: "DOK-HB-04",
      },
      pm_peserta_didik: {
        id: "pm_peserta_didik",
        sidebarLabel: "05. Cover PM Peserta Didik",
        kickerTop: "REKAP SASARAN",
        sectionKicker: "BAGIAN V · SEKOLAH & PENDIDIK",
        sectionTitle: "MANFAAT PESERTA DIDIK",
        subtitle:
          "Data rekapitulasi jumlah penerima manfaat jenjang TK/PAUD/LB, SD/MI/SLB Kelas 1–3 & 4–6, SMP/MTs, SMA/SMK/MA, Pendidik, Tenaga Kependidikan, serta catatan alergi.",
        highlights: [
          "Rincian Porsi Kecil (PAUD/TK/SD 1-3)",
          "Rincian Porsi Besar (SD 4-6/SMP/SMA)",
          "Rekap Pendidik, Tendik & Alergi Sekolah",
        ],
        leftClipboardTitle: "Sasaran Pendidikan",
        leftClipboardItems: [
          "TK / PAUD / LB",
          "SD / MI Kelas 1–6",
          "SMP / SMA / SMK",
          "Pendidik & Alergi",
        ],
        rightClipboardTitle: "Data Sekolah Terdaftar",
        rightClipboardCols: ["Sekolah", "Kecil / Besar", "Alergi"],
        documentCode: "DOK-HB-05",
      },
      pm_3b: {
        id: "pm_3b",
        sidebarLabel: "06. Cover PM 3B",
        kickerTop: "REKAP SASARAN",
        sectionKicker: "BAGIAN VI · POSYANDU & DESA",
        sectionTitle: "MANFAAT KELOMPOK 3B",
        subtitle:
          "Pendataan sasaran prioritas kelompok 3B (Ibu Hamil, Ibu Menyusui, serta Anak Balita usia 6–11 bulan dan 13–59 bulan) per Posyandu/Desa beserta kebutuhan porsi khusus dan alergi.",
        highlights: [
          "Ibu Hamil & Ibu Menyusui (Porsi Besar)",
          "Balita 6-11 Bln & 13-59 Bln (Porsi Kecil)",
          "Monitoring Posyandu/Desa & Alergi 3B",
        ],
        leftClipboardTitle: "Sasaran Kelompok 3B",
        leftClipboardItems: [
          "Ibu Hamil (Bumil)",
          "Ibu Menyusui (Busui)",
          "Balita 6–11 Bulan",
          "Balita 13–59 Bulan",
        ],
        rightClipboardTitle: "Data Desa & Posyandu",
        rightClipboardCols: ["Desa/Posyandu", "Bumil/Busui", "Balita"],
        documentCode: "DOK-HB-06",
      },
      formulir: {
        id: "formulir",
        sidebarLabel: "07. Cover Formulir-Formulir",
        kickerTop: "LAPORAN",
        sectionKicker: "BAGIAN VII · FORMULIR & LAMPIRAN SOP",
        sectionTitle: "PENGAWAS GIZI",
        subtitle:
          "Kumpulan formulir kendali harian SPPG meliputi Cheklis Uji Organoleptik, Cheklis Sampel Makanan, Monitoring Penyimpanan Chiller, serta Nota Pesanan Logistik.",
        highlights: [
          "Formulir Uji Organoleptik & Sampel",
          "Checklist SOP Higiene, Suhu & Distribusi",
          "Nota Pesanan Logistik & Tanda Terima",
        ],
        leftClipboardTitle: "Cheklis Uji Organoleptik",
        leftClipboardItems: ["Warna", "Aroma", "Rasa", "Tekstur"],
        rightClipboardTitle: "Cheklis Sampel Makanan",
        rightClipboardCols: ["Tanggal", "Pengantaran Batch", "Nama Makanan"],
        documentCode: "DOK-HB-07",
      },
    },
  };
}

export interface HandbookLogoCrop {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export function normalizeLogoCrop(crop?: unknown): HandbookLogoCrop {
  const raw = crop && typeof crop === "object" ? (crop as Record<string, unknown>) : {};
  const clamp = (v: unknown): number =>
    typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(45, v)) : 0;
  return {
    top: clamp(raw.top),
    bottom: clamp(raw.bottom),
    left: clamp(raw.left),
    right: clamp(raw.right),
  };
}

async function loadCoverImagePngBytes(
  src?: string,
  crop?: HandbookLogoCrop,
  targetBox = 58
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

    return await new Promise<{ bytes: Uint8Array; width: number; height: number } | null>((resolve) => {
      const img = new Image();
      if (!resolvedSrc.startsWith("data:")) {
        img.crossOrigin = "anonymous";
      }
      img.onload = () => {
        try {
          const c = normalizeLogoCrop(crop);
          const sx = Math.max(0, (c.left / 100) * img.width);
          const sy = Math.max(0, (c.top / 100) * img.height);
          const sw = Math.max(1, img.width * Math.max(0.05, 1 - (c.left + c.right) / 100));
          const sh = Math.max(1, img.height * Math.max(0.05, 1 - (c.top + c.bottom) / 100));

          const maxDim = 240;
          const canvasRatio = Math.min(maxDim / sw, maxDim / sh, 1);
          const w = Math.max(1, Math.round(sw * canvasRatio));
          const h = Math.max(1, Math.round(sh * canvasRatio));
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            resolve(null);
            return;
          }
          ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);

          const fitRatio = Math.min(targetBox / sw, targetBox / sh);
          const dispW = Math.max(16, Math.round(sw * fitRatio));
          const dispH = Math.max(16, Math.round(sh * fitRatio));

          canvas.toBlob(async (pngBlob) => {
            if (!pngBlob) {
              resolve(null);
              return;
            }
            const buf = await pngBlob.arrayBuffer();
            resolve({ bytes: new Uint8Array(buf), width: dispW, height: dispH });
          }, "image/png");
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = resolvedSrc;
    });
  } catch {
    return null;
  }
}

const NONE_BORDER = {
  style: BorderStyle.NONE,
  size: 0,
  color: "FFFFFF",
};

const NO_BORDERS = {
  top: NONE_BORDER,
  bottom: NONE_BORDER,
  left: NONE_BORDER,
  right: NONE_BORDER,
};

export interface LiveHandbookCoverStats {
  cycleDaysCount: number;
  menuPlansCount: number;
  foodCostCount: number;
  ikssArchiveCount: number;
  pesertaDidikTotal: number;
  pesertaDidikSchoolsCount: number;
  tigaBTotal: number;
  tigaBVillagesCount: number;
  sopRecordsCount: number;
}

export function getLiveMetricBoxForSection(
  sectionId: HandbookCoverSectionId,
  stats: LiveHandbookCoverStats,
  editionLabel: string
): Array<{ label: string; value: string }> {
  switch (sectionId) {
    case "cover_utama":
      return [
        { label: "Total Siklus Hari", value: `${stats.cycleDaysCount} Hari Kerja` },
        { label: "PM Peserta Didik", value: `${stats.pesertaDidikTotal.toLocaleString("id-ID")} Jiwa` },
        { label: "PM Kelompok 3B", value: `${stats.tigaBTotal.toLocaleString("id-ID")} Jiwa` },
      ];
    case "master_menu":
      return [
        { label: "Hari Siklus Aktif", value: `${stats.cycleDaysCount} Hari` },
        { label: "Paket Menu Terisi", value: `${stats.menuPlansCount} Paket` },
        { label: "Cakupan Sasaran", value: "Standar & Alergi" },
      ];
    case "nilai_gizi":
      return [
        { label: "Basis Pangan", value: "TKPI 2020 Kemenkes" },
        { label: "Menu Dianalisis", value: `${stats.menuPlansCount} Paket` },
        { label: "Acuan Mutu", value: editionLabel || "AKG BGN 401.1/2025" },
      ];
    case "food_cost":
      return [
        { label: "Lembar Food Cost", value: `${stats.foodCostCount} Tabel` },
        { label: "Siklus Anggaran", value: `${stats.cycleDaysCount} Hari` },
        { label: "Komponen", value: "BB · BK · Buffer · RAB" },
      ];
    case "ikss":
      return [
        { label: "Arsip Lembar IKSS", value: `${stats.ikssArchiveCount} Dokumen` },
        { label: "Cakupan Evaluasi", value: "Gizi & Higiene Sanitasi" },
        { label: "Standar Acuan", value: "Juknis BGN 2025" },
      ];
    case "pm_peserta_didik":
      return [
        { label: "Total Peserta Didik", value: `${stats.pesertaDidikTotal.toLocaleString("id-ID")} Jiwa` },
        { label: "Satuan Sekolah", value: `${stats.pesertaDidikSchoolsCount} Sekolah` },
        { label: "Klasifikasi Porsi", value: "Kecil · Besar · Alergi" },
      ];
    case "pm_3b":
      return [
        { label: "Total Sasaran 3B", value: `${stats.tigaBTotal.toLocaleString("id-ID")} Jiwa` },
        { label: "Desa / Posyandu", value: `${stats.tigaBVillagesCount} Wilayah` },
        { label: "Kelompok Prioritas", value: "Bumil · Busui · Balita" },
      ];
    case "formulir":
      return [
        { label: "Catatan SOP Aktif", value: `${stats.sopRecordsCount} Entri` },
        { label: "Lampiran Kendali", value: "Organoleptik · Chiller" },
        { label: "Formulir Logistik", value: "Nota & Sampel Pangan" },
      ];
  }
}

export async function generateHandbookCoverDocxBlob(params: {
  state: HandbookCoverState;
  sectionIds: HandbookCoverSectionId[];
  profile: SPPGProfile;
  kopLines: [string, string, string, string];
  leftLogo?: string;
  rightLogo?: string;
  leftLogoCrop?: HandbookLogoCrop;
  rightLogoCrop?: HandbookLogoCrop;
  paperSize?: "A4" | "F4";
  orientation?: "portrait" | "landscape";
  stats: LiveHandbookCoverStats;
  posterPngs?: Partial<Record<HandbookCoverSectionId, Uint8Array>>;
}): Promise<{ blob: Blob; filename: string }> {
  const {
    state,
    sectionIds,
    profile,
    kopLines,
    leftLogo,
    rightLogo,
    leftLogoCrop,
    rightLogoCrop,
    paperSize = "A4",
    orientation = "portrait",
    stats,
    posterPngs,
  } = params;

  const theme = HANDBOOK_COVER_THEMES[state.themeId] || HANDBOOK_COVER_THEMES.indigo_bgn;
  const customLeft = (state.customLeftLogoUrl || "").trim();
  const customRight = (state.customLogoUrl || "").trim();
  const profileLeft = (leftLogo || "").trim();
  const profileRight = (rightLogo || "").trim();

  let leftPng = customLeft
    ? await loadCoverImagePngBytes(customLeft, undefined, 58)
    : null;
  if (!leftPng && profileLeft) {
    leftPng = await loadCoverImagePngBytes(profileLeft, leftLogoCrop, 58);
  }

  let rightPng = customRight
    ? await loadCoverImagePngBytes(customRight, undefined, 58)
    : null;
  if (!rightPng && profileRight) {
    rightPng = await loadCoverImagePngBytes(profileRight, rightLogoCrop, 58);
  }

  const baseWidthTwips = paperSize === "F4" ? 12189 : 11906;
  const baseHeightTwips = paperSize === "F4" ? 18709 : 16838;
  const isPosterMode = state.templateStyle === "poster_bgn" && posterPngs;
  const marginSide = isPosterMode ? 280 : 780;
  const marginTopBottom = isPosterMode ? 260 : 720;
  const effectivePageWidth = orientation === "landscape" ? baseHeightTwips : baseWidthTwips;
  const contentWidth = effectivePageWidth - marginSide * 2;

  const children: Array<Paragraph | Table> = [];

  sectionIds.forEach((secId, index) => {
    const sec = state.sections[secId];
    if (!sec) return;
    if (index > 0) {
      children.push(new Paragraph({ children: [new PageBreak()] }));
    }

    const posterBytes = posterPngs?.[secId];
    if (state.templateStyle === "poster_bgn" && posterBytes) {
      // Embed full-page high-resolution BGN Poster Cover graphic into Word page
      const imgWidthPx = orientation === "landscape" ? 960 : 740;
      const imgHeightPx = orientation === "landscape" ? 680 : 1046;
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 0, after: 0 },
          children: [
            new ImageRun({
              data: posterBytes,
              transformation: { width: imgWidthPx, height: imgHeightPx },
              type: "png",
            }),
          ],
        })
      );
      return;
    }

    const metrics = getLiveMetricBoxForSection(secId, stats, state.editionLabel);

    // 1. Top Institutional Header — 2 Logos Centered Side-by-Side Above KOP Text
    const logoRuns: ImageRun[] = [];
    if (leftPng) {
      logoRuns.push(
        new ImageRun({
          data: leftPng.bytes,
          transformation: { width: leftPng.width, height: leftPng.height },
          type: "png",
        })
      );
    }
    if (rightPng) {
      logoRuns.push(
        new ImageRun({
          data: rightPng.bytes,
          transformation: { width: rightPng.width, height: rightPng.height },
          type: "png",
        })
      );
    }

    if (logoRuns.length > 0) {
      const childrenRuns: Array<ImageRun | TextRun> = [];
      logoRuns.forEach((run, rIdx) => {
        if (rIdx > 0) {
          childrenRuns.push(new TextRun({ text: "    ", font: "Arial", size: 20 }));
        }
        childrenRuns.push(run);
      });
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 0, after: 80 },
          children: childrenRuns,
        })
      );
    }

    children.push(
      new Table({
        width: { size: contentWidth, type: WidthType.DXA },
        layout: TableLayoutType.FIXED,
        columnWidths: [contentWidth],
        rows: [
          new TableRow({
            cantSplit: true,
            children: [
              new TableCell({
                width: { size: contentWidth, type: WidthType.DXA },
                borders: {
                  top: NONE_BORDER,
                  left: NONE_BORDER,
                  right: NONE_BORDER,
                  bottom: { style: BorderStyle.DOUBLE, size: 8, color: "0F172A" },
                },
                verticalAlign: VerticalAlign.CENTER,
                margins: { top: 20, bottom: 80, left: 80, right: 80 },
                children: [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    spacing: { after: 20 },
                    children: [
                      new TextRun({
                        text: (kopLines[0] || "BADAN GIZI NASIONAL").toUpperCase(),
                        font: "Arial",
                        size: 20,
                        bold: true,
                        color: "1E293B",
                      }),
                    ],
                  }),
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    spacing: { after: 20 },
                    children: [
                      new TextRun({
                        text: (
                          kopLines[2] ||
                          state.institutionName ||
                          profile.namaLembaga ||
                          "SPPG"
                        ).toUpperCase(),
                        font: "Arial",
                        size: 22,
                        bold: true,
                        color: theme.primaryHex,
                      }),
                    ],
                  }),
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    spacing: { after: 0 },
                    children: [
                      new TextRun({
                        text: kopLines[3] || profile.alamat || state.editionLabel,
                        font: "Arial",
                        size: 16,
                        color: "475569",
                      }),
                    ],
                  }),
                ],
              }),
            ],
          }),
        ],
      })
    );

    children.push(new Paragraph({ spacing: { before: 140, after: 140 }, children: [] }));

    // 2. Hero Cover Banner Card
    children.push(
      new Table({
        width: { size: contentWidth, type: WidthType.DXA },
        layout: TableLayoutType.FIXED,
        columnWidths: [contentWidth],
        rows: [
          new TableRow({
            cantSplit: true,
            children: [
              new TableCell({
                width: { size: contentWidth, type: WidthType.DXA },
                shading: { fill: theme.primaryHex, type: ShadingType.CLEAR, color: "auto" },
                borders: {
                  top: { style: BorderStyle.SINGLE, size: 12, color: theme.accentHex },
                  bottom: { style: BorderStyle.SINGLE, size: 12, color: theme.accentHex },
                  left: { style: BorderStyle.SINGLE, size: 12, color: theme.accentHex },
                  right: { style: BorderStyle.SINGLE, size: 12, color: theme.accentHex },
                },
                margins: { top: 420, bottom: 420, left: 380, right: 380 },
                children: [
                  new Paragraph({
                    spacing: { after: 120 },
                    children: [
                      new TextRun({
                        text: `${sec.sectionKicker}  ·  ${sec.documentCode}`,
                        font: "Arial",
                        size: 19,
                        bold: true,
                        color: "A5B4FC",
                      }),
                    ],
                  }),
                  new Paragraph({
                    spacing: { after: 120 },
                    children: [
                      new TextRun({
                        text: state.handbookTitle.toUpperCase(),
                        font: "Arial",
                        size: 26,
                        bold: true,
                        color: "E0E7FF",
                      }),
                    ],
                  }),
                  new Paragraph({
                    spacing: { after: 180 },
                    children: [
                      new TextRun({
                        text: sec.sectionTitle.toUpperCase(),
                        font: "Arial",
                        size: 40,
                        bold: true,
                        color: "FFFFFF",
                      }),
                    ],
                  }),
                  new Paragraph({
                    spacing: { after: 0, line: 300 },
                    children: [
                      new TextRun({
                        text: sec.subtitle,
                        font: "Arial",
                        size: 21,
                        color: "CBD5E1",
                      }),
                    ],
                  }),
                ],
              }),
            ],
          }),
        ],
      })
    );

    children.push(new Paragraph({ spacing: { before: 180, after: 180 }, children: [] }));

    // 3. Three Pillar Cards
    const pillarW = Math.floor(contentWidth / 3);
    const pillarCols = [pillarW, pillarW, contentWidth - pillarW * 2];
    children.push(
      new Table({
        width: { size: contentWidth, type: WidthType.DXA },
        layout: TableLayoutType.FIXED,
        columnWidths: pillarCols,
        rows: [
          new TableRow({
            cantSplit: true,
            children: sec.highlights.map((itemText, idx) => {
              const metric = metrics[idx] || { label: "Referensi", value: state.editionLabel };
              return new TableCell({
                width: { size: pillarCols[idx], type: WidthType.DXA },
                shading: { fill: "F8FAFC", type: ShadingType.CLEAR, color: "auto" },
                borders: {
                  top: { style: BorderStyle.SINGLE, size: 6, color: "CBD5E1" },
                  bottom: { style: BorderStyle.SINGLE, size: 6, color: "CBD5E1" },
                  left: { style: BorderStyle.SINGLE, size: 6, color: "CBD5E1" },
                  right: { style: BorderStyle.SINGLE, size: 6, color: "CBD5E1" },
                },
                margins: { top: 180, bottom: 180, left: 160, right: 160 },
                children: [
                  new Paragraph({
                    spacing: { after: 60 },
                    children: [
                      new TextRun({
                        text: metric.label.toUpperCase(),
                        font: "Arial",
                        size: 16,
                        bold: true,
                        color: theme.accentHex,
                      }),
                    ],
                  }),
                  new Paragraph({
                    spacing: { after: 60 },
                    children: [
                      new TextRun({
                        text: metric.value,
                        font: "Arial",
                        size: 22,
                        bold: true,
                        color: "0F172A",
                      }),
                    ],
                  }),
                  new Paragraph({
                    spacing: { after: 0 },
                    children: [
                      new TextRun({
                        text: itemText,
                        font: "Arial",
                        size: 18,
                        color: "475569",
                      }),
                    ],
                  }),
                ],
              });
            }),
          }),
        ],
      })
    );

    children.push(new Paragraph({ spacing: { before: 220, after: 220 }, children: [] }));

    // 4. Institutional Metadata Box
    const metaLabelW = Math.round(contentWidth * 0.32);
    const metaValueW = contentWidth - metaLabelW;
    const metaRows: Array<[string, string]> = [
      ["Satuan Pelayanan / SPPG", state.institutionName || profile.namaLembaga || "-"],
      ["ID SPPG & Wilayah", `${profile.idSPPG || "-"} · ${profile.alamat || "-"}`],
      ["Periode / Tahun Anggaran", state.periodLabel],
      ["Rujukan Regulasi", state.editionLabel],
      ["Disusun / Penanggung Jawab", state.preparedBy || profile.namaAhliGizi || "-"],
    ];

    children.push(
      new Table({
        width: { size: contentWidth, type: WidthType.DXA },
        layout: TableLayoutType.FIXED,
        columnWidths: [metaLabelW, metaValueW],
        rows: metaRows.map(([lbl, val], rIdx) => {
          return new TableRow({
            cantSplit: true,
            children: [
              new TableCell({
                width: { size: metaLabelW, type: WidthType.DXA },
                shading: {
                  fill: rIdx % 2 === 0 ? theme.softBgHex : "FFFFFF",
                  type: ShadingType.CLEAR,
                  color: "auto",
                },
                borders: {
                  top: { style: BorderStyle.SINGLE, size: 4, color: "CBD5E1" },
                  bottom: { style: BorderStyle.SINGLE, size: 4, color: "CBD5E1" },
                  left: { style: BorderStyle.SINGLE, size: 4, color: "CBD5E1" },
                  right: { style: BorderStyle.SINGLE, size: 4, color: "CBD5E1" },
                },
                margins: { top: 100, bottom: 100, left: 140, right: 140 },
                children: [
                  new Paragraph({
                    spacing: { after: 0 },
                    children: [
                      new TextRun({
                        text: lbl,
                        font: "Arial",
                        size: 18,
                        bold: true,
                        color: "334155",
                      }),
                    ],
                  }),
                ],
              }),
              new TableCell({
                width: { size: metaValueW, type: WidthType.DXA },
                shading: {
                  fill: rIdx % 2 === 0 ? theme.softBgHex : "FFFFFF",
                  type: ShadingType.CLEAR,
                  color: "auto",
                },
                borders: {
                  top: { style: BorderStyle.SINGLE, size: 4, color: "CBD5E1" },
                  bottom: { style: BorderStyle.SINGLE, size: 4, color: "CBD5E1" },
                  left: { style: BorderStyle.SINGLE, size: 4, color: "CBD5E1" },
                  right: { style: BorderStyle.SINGLE, size: 4, color: "CBD5E1" },
                },
                margins: { top: 100, bottom: 100, left: 140, right: 140 },
                children: [
                  new Paragraph({
                    spacing: { after: 0 },
                    children: [
                      new TextRun({
                        text: val,
                        font: "Arial",
                        size: 18,
                        bold: rIdx === 0,
                        color: "0F172A",
                      }),
                    ],
                  }),
                ],
              }),
            ],
          });
        }),
      })
    );
  });

  const doc = new Document({
    creator: "SISPERMBG",
    title: state.handbookTitle,
    description: state.handbookSubtitle,
    sections: [
      {
        properties: {
          page: {
            size: {
              width: baseWidthTwips,
              height: baseHeightTwips,
              orientation:
                orientation === "landscape"
                  ? PageOrientation.LANDSCAPE
                  : PageOrientation.PORTRAIT,
            },
            margin: {
              top: marginTopBottom,
              bottom: marginTopBottom,
              left: marginSide,
              right: marginSide,
            },
          },
        },
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  const safeSlug = (state.handbookTitle || "Cover_Handbook_SISPERMBG")
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60);
  const suffix = sectionIds.length > 1 ? "Bundel_8_Cover" : sectionIds[0];
  return {
    blob,
    filename: `${safeSlug}_${suffix}_${paperSize}_${orientation === "landscape" ? "Lanskap" : "Potret"}.docx`,
  };
}
