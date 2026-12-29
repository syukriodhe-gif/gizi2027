/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  DEFAULT_UNIFIED_KOP_CONFIG,
  FoodCostDay,
  HariPM,
  IkssDataState,
  MasterMenu,
  SavedDocArchive,
  SekolahPM,
  SopDataState,
  SopPemorsianRow,
  SopPendinginanRow,
  SPPGProfile,
  TigaBPM,
  TKPIItem,
  UnifiedKopConfig,
} from "../types";
import {
  buildAutoPemorsianRowsHelper,
  buildAutoPendinginanRowsHelper,
  computePemorsianKeterangan,
  computePemorsianRataRata,
  computePendinginanCategoryStageQtyMap,
  generateCoolingStageMetrics,
  getPendinginanDishSlotIdx,
  lookupPendinginanCategoryStageQty,
  parsePendinginanStageIdx,
  PENDINGINAN_SOP_REFERENCE_ITEMS,
  resolvePendinginanDishByCategory,
  resolvePlanDayGramasiFromFoodCost,
} from "../utils/sopAutoHelpers";
import { calculateDay, createTkpiMap, formatRupiah } from "../utils/calc";
import {
  SASARAN_KATEGORI_LIST,
  buildCategoryLabelFromIds,
  composeMenuName,
  ensureMasterMenuPlans,
  formatIndonesianDate,
  getDateLockKey,
  getPlanSasaranIdsForDate,
  isAlergiSasaranId,
  normalizeMenuItem,
  resolvePlannedDates,
  resolveSasaranPmFromTable2,
  stripAlergiPrefix,
} from "../utils/menuSchedule";
import {
  ArchiveFoodCostSection,
  ArchiveMenuPlanRecord,
  ArchiveNotaItemRecord,
  ArchivePMRecord,
} from "./archivePdf";
import {
  ensureOrganizationalDriveHierarchy,
  findOrCreateDriveFolder,
  sanitizeDriveName,
} from "./googleDrive";
import { JUKNIS_RUJUKAN_LIST, pickOptimalRandomAkgValue, resolveAkgConfig } from "../tkpiData";
import {
  createDefaultHandbookCoverState,
  HandbookCoverState,
  HandbookLogoCrop,
  LiveHandbookCoverStats,
} from "./handbookCoverExport";
import { renderHandbookPosterToPng } from "./handbookPosterCanvas";
import { readScopedWorkspaceStorage } from "./workspaceBackup";
import { resolvePresetSigners, SignatureDocPresetKey } from "../utils/signaturePresets";

export type StandardizedFolderId =
  | "cover_handbook"
  | "rujukan_akg"
  | "penerima_manfaat"
  | "master_menu"
  | "nilai_gizi"
  | "food_cost"
  | "nota_pesanan"
  | "ikss"
  | "form_sop";

export interface StandardizedFolderMeta {
  id: StandardizedFolderId;
  order: number;
  title: string;
  shortTitle: string;
  description: string;
}

/**
 * Canonical 9-section ordering enforced across Arsip Dokumen, PDF, Word, and Google Docs reports:
 * 1. Cover Handbook -> 2. Rujukan AKG -> 3. Penerima Manfaat -> 4. Master Menu ->
 * 5. Nilai Gizi -> 6. Food Cost -> 7. PO Bahan Baku -> 8. Menu IKSS & Foto Menu -> 9. Semua Form SOP
 */
export const STANDARDIZED_ARCHIVE_FOLDERS: StandardizedFolderMeta[] = [
  {
    id: "cover_handbook",
    order: 1,
    title: "1. Cover Handbook",
    shortTitle: "Cover Handbook",
    description: "Sampul resmi Handbook Operasional SPPG beserta ringkasan identitas & metrik periode.",
  },
  {
    id: "rujukan_akg",
    order: 2,
    title: "2. Rujukan AKG",
    shortTitle: "Rujukan AKG",
    description: "Tabel rujukan Angka Kecukupan Gizi (AKG) resmi Juknis BGN No. 401.1/2025 & Permenkes.",
  },
  {
    id: "penerima_manfaat",
    order: 3,
    title: "3. Penerima Manfaat",
    shortTitle: "Penerima Manfaat",
    description: "Data Penerima Manfaat per tanggal (Tabel 1 Rincian Unit & Tabel 2 Rekapitulasi Sasaran).",
  },
  {
    id: "master_menu",
    order: 4,
    title: "4. Master Menu",
    shortTitle: "Master Menu",
    description: "Master Menu yang telah dibuat per tanggal & pilihan kategori sasaran pada tanggal tersebut.",
  },
  {
    id: "nilai_gizi",
    order: 5,
    title: "5. Nilai Gizi",
    shortTitle: "Nilai Gizi",
    description: "Rekap nilai gizi seluruh kategori & lembar kerja yang telah dikerjakan per tanggal.",
  },
  {
    id: "food_cost",
    order: 6,
    title: "6. Food Cost",
    shortTitle: "Food Cost",
    description: "Lembar kerja Nilai Gizi & Food Cost yang telah dikerjakan per tanggal & kategori (termasuk tabel kustom).",
  },
  {
    id: "nota_pesanan",
    order: 7,
    title: "7. PO Bahan Baku",
    shortTitle: "PO Bahan Baku",
    description: "PO Bahan Baku keseluruhan (Nota Otomatis, Bahan Baku Utama, Bumbu & sheet kustom) per tanggal.",
  },
  {
    id: "ikss",
    order: 8,
    title: "8. Semua Menu IKSS & Foto Menu",
    shortTitle: "IKSS & Foto Menu",
    description: "Semua lembar kerja IKSS beserta nilai gizi lengkap dan dokumentasi IKSS Foto Menu per tanggal.",
  },
  {
    id: "form_sop",
    order: 9,
    title: "9. Semua Form SOP",
    shortTitle: "Form SOP",
    description: "Semua 7 paket Form SOP (Organoleptik, Checklist Pemorsian, Sampel multi-kloter, Penyimpanan Chiller, Suhu Masak, Suhu & Waktu Pendinginan & Suhu Masuk Ompreng).",
  },
];

export interface ArchiveUraianPMItem {
  nama: string;
  tipeUnit: string;
  kategori: string;
  porsiBesar: number;
  porsiKecil: number;
  alergiBesar: number;
  alergiKecil: number;
  sampel: number;
  total: number;
}

export interface ArchiveNilaiGiziRow {
  kategori: string;
  porsi: "Porsi Besar" | "Porsi Kecil" | "Gabungan";
  namaMenu: string;
  jumlahPM: number;
  energi: number;
  protein: number;
  lemak: number;
  kh: number;
  serat: number;
}

export interface ArchiveIkssDayRow {
  worksheetId?: string;
  sheetTitle: string;
  hariKe: number;
  dateStr: string;
  namaMenu: string;
  jumlahPM: number;
  energi: number;
  protein: number;
  lemak: number;
  kh: number;
  serat: number;
}

export interface ArchiveIkssPhotoRecord {
  worksheetId?: string;
  sheetTitle: string;
  hariKe: number;
  dateStr: string;
  namaMenu: string;
  jumlahPM: number;
  imageUrl: string;
  caption: string;
  posted: boolean;
  postedAt?: string;
}

export interface ArchiveSopSampelKloter {
  pengantaran: string;
  namaPetugas: string;
  namaMakanan: string;
  paraf: boolean;
}

export interface ArchiveSopDaySummary {
  dateStr: string;
  planTitle: string;
  organoleptikLampiran?: string;
  organoleptikKelompokSasaran?: string;
  organoleptikTanggalLabel?: string;
  organoleptikPemeriksa: string;
  organoleptikWaktu?: string;
  organoleptikTempat?: string;
  organoleptikNamaTempat?: string;
  organoleptikKesimpulan: string;
  organoleptikDishes: Array<{
    namaHidangan: string;
    rasa: string;
    warna: string;
    aroma: string;
    tekstur: string;
    waktuUji: string;
    ket: string;
  }>;
  sampelPetugas: string;
  sampelPengantaran: string;
  sampelMakanan: string;
  sampelParaf: boolean;
  sampelKloters?: ArchiveSopSampelKloter[];
  penyimpananKode: string;
  penyimpananJumlah: string;
  penyimpananKondisi: string;
  penyimpananMasuk: string;
  penyimpananKeluar: string;
  penyimpananMasukTanggal?: string;
  penyimpananMasukJam?: string;
  penyimpananKeluarTanggal?: string;
  penyimpananKeluarJam?: string;
  suhuMasakDishes?: Array<{ namaMakanan: string; suhuC: string }>;
  suhuMasakParaf?: boolean;
  suhuOmprengDishes?: Array<{ namaMakanan: string; suhuC: string }>;
  suhuOmprengParaf?: boolean;
  pemorsianLampiran?: string;
  pemorsianKelompokSasaran?: string;
  pemorsianTanggalLabel?: string;
  pemorsianPemeriksaPrefix?: string;
  pemorsianNamaSppg?: string;
  pemorsianIdSppg?: string;
  pemorsianSiklusMenu?: string;
  pemorsianPemeriksa?: string;
  pemorsianRows?: SopPemorsianRow[];
  pendinginanKelompokSasaran?: string;
  pendinginanTanggalLabel?: string;
  pendinginanNamaSppg?: string;
  pendinginanPetugas?: string;
  pendinginanVerifikator?: string;
  pendinginanPmCount?: number;
  pendinginanRows?: SopPendinginanRow[];
}

export interface ArchiveNotaSheetSummary {
  sheetId: string;
  title: string;
  kind: "otomatis" | "bahan_baku" | "bumbu" | "custom";
  subtitle: string;
  kepada: string;
  items: ArchiveNotaItemRecord[];
  totalBelanja: number;
}

export interface CompleteArchiveDayEntry {
  id: string;
  monthKey: string;
  dateStr: string;
  hariKe: number;
  sourceLabel: string;
  primaryMenuName: string;
  pm: ArchivePMRecord;
  pmUraian: ArchiveUraianPMItem[];
  menus: ArchiveMenuPlanRecord[]; // Only filled menus
  nilaiGizi: ArchiveNilaiGiziRow[];
  foodCosts: ArchiveFoodCostSection[];
  notaItems: ArchiveNotaItemRecord[];
  notaTotalBelanja: number;
  notaSheets?: ArchiveNotaSheetSummary[];
  ikssRows: ArchiveIkssDayRow[];
  ikssPhotos?: ArchiveIkssPhotoRecord[];
  sopRecords: ArchiveSopDaySummary[];
}

export interface SevenFolderArchiveBundle {
  days: CompleteArchiveDayEntry[];
  cekGiziRows: Array<{
    namaMenu: string;
    bahanCount: number;
    beratTotal: number;
    energi: number;
    protein: number;
    lemak: number;
    kh: number;
    serat: number;
  }>;
  savedIkssArchives: SavedDocArchive[];
  savedSopArchives: SavedDocArchive[];
}

const DEFAULT_BESAR_IDS = [
  "sd_kelas_4_6",
  "smp_mts_smplb",
  "sma_smk_ma",
  "pendidik",
  "tenaga_kependidikan",
  "ibu_hamil",
  "ibu_menyusui",
];

const DEFAULT_KECIL_IDS = [
  "tk_paud_lb",
  "sd_kelas_1_3",
  "anak_balita",
  "anak_balita_13_59",
  "balita_6_11",
];

const guessSatuanNota = (name: string): string => {
  const lower = (name || "").toLowerCase();
  if (lower.includes("minyak")) return "Liter";
  if (lower.includes("susu") && !lower.includes("bubuk")) return "Liter";
  if (lower.includes("kecap") || lower.includes("saus") || lower.includes("tiram")) return "Pcs";
  if (lower.includes("telur")) return "Butir";
  if (lower.includes("tahu") || lower.includes("tempe")) return "Pcs";
  if (
    lower.includes("garam") ||
    lower.includes("royco") ||
    lower.includes("masako") ||
    lower.includes("bumbu")
  ) {
    return "Bks";
  }
  return "Kg";
};

function resolveUraianRows(
  dayPM: HariPM | undefined,
  fallbackSekolah: SekolahPM[] = [],
  fallbackTigaB: TigaBPM[] = []
): ArchiveUraianPMItem[] {
  if (dayPM?.uraian && dayPM.uraian.length > 0) {
    return dayPM.uraian
      .filter((u) => {
        const tot =
          (Number(u.porsiBesar) || 0) +
          (Number(u.porsiKecil) || 0) +
          (Number(u.alergiBesar) || 0) +
          (Number(u.alergiKecil) || 0) +
          (Number(u.sampelBesar) || 0) +
          (Number(u.sampelKecil) || 0);
        return Boolean(u.nama?.trim()) || tot > 0;
      })
      .map((u) => {
        const pb = Number(u.porsiBesar) || 0;
        const pk = Number(u.porsiKecil) || 0;
        const ab = Number(u.alergiBesar) || 0;
        const ak = Number(u.alergiKecil) || 0;
        const sb = Number(u.sampelBesar) || 0;
        const sk = Number(u.sampelKecil) || 0;
        return {
          nama: u.nama || "-",
          tipeUnit: u.tipeUnit || "sekolah",
          kategori: u.kategori || "-",
          porsiBesar: pb,
          porsiKecil: pk,
          alergiBesar: ab,
          alergiKecil: ak,
          sampel: sb + sk,
          total: pb + pk,
        };
      });
  }

  const out: ArchiveUraianPMItem[] = [];
  fallbackSekolah.forEach((s) => {
    const pb = Number(s.porsiBesar) || 0;
    const pk = Number(s.porsiKecil) || 0;
    if (s.namaSekolah || pb + pk > 0) {
      out.push({
        nama: s.namaSekolah || "Sekolah",
        tipeUnit: "sekolah",
        kategori: s.alamatDesa || "Sekolah",
        porsiBesar: pb,
        porsiKecil: pk,
        alergiBesar: 0,
        alergiKecil: Number(s.alergi) || 0,
        sampel: 0,
        total: pb + pk,
      });
    }
  });
  fallbackTigaB.forEach((t) => {
    const pb = (Number(t.bumil) || 0) + (Number(t.busui) || 0);
    const pk = (Number(t.balita) || 0) + (Number(t.mpAsi) || 0);
    if (t.namaDesa || pb + pk > 0) {
      out.push({
        nama: t.namaDesa || "Desa / Posyandu 3B",
        tipeUnit: "tiga_b",
        kategori: "3B (Bumil/Busui/Balita)",
        porsiBesar: pb,
        porsiKecil: pk,
        alergiBesar: 0,
        alergiKecil: Number(t.alergi) || 0,
        sampel: 0,
        total: pb + pk,
      });
    }
  });
  return out;
}

const BUMBU_KEYWORDS_FOR_ARCHIVE = [
  "bawang merah",
  "bawang putih",
  "bawang bombay",
  "bawang daun",
  "daun bawang",
  "kemiri",
  "ketumbar",
  "merica",
  "lada",
  "kunyit",
  "jahe",
  "lengkuas",
  "laos",
  "kencur",
  "serai",
  "sereh",
  "daun salam",
  "daun jeruk",
  "daun pandan",
  "daun kunyit",
  "seledri",
  "garam",
  "gula merah",
  "gula pasir",
  "gula aren",
  "gula jawa",
  "kecap",
  "saus",
  "saos",
  "kaldu",
  "penyedap",
  "royco",
  "masako",
  "totole",
  "micin",
  "msg",
  "terasi",
  "asam jawa",
  "asam kandis",
  "cuka",
  "kapulaga",
  "cengkeh",
  "kayu manis",
  "pala",
  "jinten",
  "jintan",
  "peka",
  "bunga lawang",
  "wijen",
  "ketumbar bubuk",
  "bumbu",
  "rempah",
  "cabai",
  "cabe",
  "paprika bubuk",
  "oregano",
  "margarin",
  "mentega",
  "minyak wijen",
];

function isBumbuIngredientName(nama: string): boolean {
  const lower = (nama || "").toLowerCase().trim();
  if (!lower) return false;
  return BUMBU_KEYWORDS_FOR_ARCHIVE.some((kw) => lower.includes(kw));
}

function buildOneDaySource(params: {
  dayNum: number;
  dateStr: string;
  resolvedDates: string[];
  sourceLabel: string;
  sourcePrefix: string;
  harianPM: HariPM[];
  masterMenu: MasterMenu;
  normMenuPlans: NonNullable<MasterMenu["plans"]>;
  foodCostDays: FoodCostDay[];
  tkpiMap: Map<string, TKPIItem>;
  pmSettings: any;
  fallbackSekolah: SekolahPM[];
  fallbackTigaB: TigaBPM[];
  ikssData?: IkssDataState;
  ikssPhotos?: Record<string, string>;
  sopData?: SopDataState;
  useLocalNotaOverrides: boolean;
  defaultBumbuPct: number;
  userUid?: string;
  profile?: SPPGProfile;
}): CompleteArchiveDayEntry {
  const {
    dayNum,
    dateStr,
    resolvedDates,
    sourceLabel,
    sourcePrefix,
    harianPM,
    normMenuPlans,
    foodCostDays,
    tkpiMap,
    pmSettings,
    fallbackSekolah,
    fallbackTigaB,
    ikssData,
    ikssPhotos: hydratedIkssPhotos,
    sopData,
    useLocalNotaOverrides,
    defaultBumbuPct,
    userUid,
    profile,
  } = params;

  const monthKey = /^\d{4}-\d{2}/.test(dateStr) ? dateStr.slice(0, 7) : "2026-07";
  const dayPM =
    harianPM.find((h) => h.hariKe === dayNum) ||
    harianPM[dayNum - 1] ||
    harianPM[0] || { hariKe: dayNum, sasaran: [] };

  // 1. Penerima Manfaat (Tabel 2 + Tabel 1 Uraian)
  let totalKecil = 0;
  let totalBesar = 0;
  let totalAlergi = 0;
  const pmRows = (dayPM.sasaran || []).map((s) => {
    const pk = Number(s.porsiKecil) || 0;
    const pb = Number(s.porsiBesar) || 0;
    const ak = Number(s.alergiKecil) || 0;
    const ab = Number(s.alergiBesar) || 0;
    totalKecil += pk;
    totalBesar += pb;
    totalAlergi += ak + ab;
    return {
      label: s.label,
      porsiKecil: pk,
      porsiBesar: pb,
      alergiKecil: ak,
      alergiBesar: ab,
      total: pk + pb,
    };
  });
  const pm: ArchivePMRecord = {
    totalPM: totalKecil + totalBesar,
    totalKecil,
    totalBesar,
    totalAlergi,
    rows: pmRows,
  };
  const pmUraian = resolveUraianRows(dayPM, fallbackSekolah, fallbackTigaB);

  // 2. Master Menu (Hanya yang sudah dibuat pada tanggal ini, lengkap dengan pilihan kategori per tanggal)
  const dayIdx = dayNum - 1;
  const isCleanDateStr = /^\d{4}-\d{2}-\d{2}/.test((dateStr || "").trim());
  const allMenus: ArchiveMenuPlanRecord[] = normMenuPlans
    .map((plan): ArchiveMenuPlanRecord | null => {
      const dateSpecificItem = isCleanDateStr ? plan.daysByDate?.[dateStr] : undefined;
      const planDays = plan.days || [];
      const cycleFallback =
        planDays.length > 0 ? planDays[dayIdx < planDays.length ? dayIdx : dayIdx % planDays.length] : undefined;
      const rawItem =
        dateSpecificItem &&
        Boolean(
          dateSpecificItem.namaMenu?.trim() ||
            dateSpecificItem.karbohidrat?.trim() ||
            dateSpecificItem.laukHewani?.trim() ||
            dateSpecificItem.laukNabati?.trim() ||
            dateSpecificItem.sayur?.trim() ||
            dateSpecificItem.buah?.trim() ||
            dateSpecificItem.susu?.trim()
        )
          ? dateSpecificItem
          : cycleFallback;
      const item = rawItem ? normalizeMenuItem(rawItem) : undefined;
      const composed = composeMenuName(item);
      const hasAnyField = Boolean(
        composed.trim() ||
          item?.karbohidrat?.trim() ||
          item?.laukHewani?.trim() ||
          item?.laukNabati?.trim() ||
          item?.sayur?.trim() ||
          item?.buah?.trim() ||
          item?.susu?.trim()
      );
      if (!hasAnyField) return null;
      const daySasaranIds = getPlanSasaranIdsForDate(plan, resolvedDates, dayNum);
      return {
        planTitle: plan.title || "Paket Menu",
        dietType: plan.dietType || "Standar",
        sasaranLabel: buildCategoryLabelFromIds(daySasaranIds) || "Belum dipilih",
        namaMenu: composed,
        karbohidrat: item?.karbohidrat || "",
        laukHewani: item?.laukHewani || "",
        laukNabati: item?.laukNabati || "",
        sayur: item?.sayur || "",
        buah: item?.buah || "",
        susu: item?.susu || "",
      };
    })
    .filter((x): x is ArchiveMenuPlanRecord => x !== null);

  // 3, 4, 5. Nilai Gizi (semua kategori dibuat) + Food Cost + PO Bahan Baku
  const besarSasaranIds: string[] = pmSettings?.porsiBesarSasaranIds || DEFAULT_BESAR_IDS;
  const kecilSasaranIds: string[] = pmSettings?.porsiKecilSasaranIds || DEFAULT_KECIL_IDS;
  const sharedIds = [
    "sampel",
    ...besarSasaranIds.filter((id) => kecilSasaranIds.includes(id)),
  ];
  const porsiBesarHarga = Number(pmSettings?.porsiBesarHarga) || 10000;
  const porsiKecilHarga = Number(pmSettings?.porsiKecilHarga) || 8000;

  const planningMode: "with_bumbu_10" | "all_ingredients" =
    useLocalNotaOverrides &&
    readScopedWorkspaceStorage("sisper_planning_mode", userUid) === "all_ingredients"
      ? "all_ingredients"
      : "with_bumbu_10";

  const matchingFC = foodCostDays.filter((d) =>
    dateStr && d.tanggal ? d.tanggal === dateStr : d.hariKe === dayNum
  );
  const seenKey = new Set<string>();
  const uniqueFC = matchingFC.filter((fc) => {
    const k = `${fc.tanggal || dayNum}_${fc.hariKe}_${fc.jenisMenu}_${fc.masterMenuPlanId || ""}`;
    if (seenKey.has(k)) return false;
    seenKey.add(k);
    return true;
  });

  const notaAgg: Record<string, ArchiveNotaItemRecord> = {};
  const foodCosts: ArchiveFoodCostSection[] = [];
  const nilaiGizi: ArchiveNilaiGiziRow[] = [];

  const parseNumericExpr = (val: unknown): number => {
    if (typeof val === "number") return isFinite(val) ? val : 0;
    const str = String(val ?? "").trim();
    if (!str) return 0;
    const num = parseFloat(str);
    return !isNaN(num) && isFinite(num) ? num : 0;
  };

  const resolveNotaItemUnit = (it: ReturnType<typeof calculateDay>["porsiBesarItems"][number], rawName: string): string => {
    const jChoice = (it as any).jumlahBufferChoice || "auto";
    let unit = "Kg";
    if (jChoice === "auto") {
      const selectedBase = it.bufferBase || "auto";
      if (selectedBase === "kg") unit = "Kg";
      else if (selectedBase === "potong") unit = "Potong";
      else if (selectedBase === "ekor") unit = "Ekor";
      else if (selectedBase === "custom") unit = "Custom";
      else if (parseNumericExpr(it.potong) > 0) unit = "Potong";
      else if (parseNumericExpr(it.ekor) > 0) unit = "Ekor";
      else unit = "Kg";
    } else {
      const baseType = String(jChoice).split("_")[0];
      if (baseType === "kg") unit = "Kg";
      else if (baseType === "potong") unit = "Potong";
      else if (baseType === "ekor") unit = "Ekor";
      else if (baseType === "custom") unit = "Custom";
    }
    if (unit === "Custom") return guessSatuanNota(rawName);
    return unit;
  };

  const aggregateNotaItems = (items: ReturnType<typeof calculateDay>["porsiBesarItems"]) => {
    items.forEach((it) => {
      const rawName = (it.nama || "").trim();
      if (!rawName || rawName.toLowerCase() === "ketik bahan...") return;
      const qty = Number(it.butir || 0) > 0 ? Number(it.butir) : Number(it.totalKebutuhanKg || 0);
      if (qty <= 0) return;

      const tkpiKey = (it as any).tkpiId && (it as any).tkpiId !== "unknown" ? String((it as any).tkpiId) : "";
      const key = tkpiKey || rawName.toLowerCase();
      const satuan = resolveNotaItemUnit(it, rawName);

      if (!notaAgg[key]) {
        notaAgg[key] = {
          nama: rawName,
          jumlah: Number(qty.toFixed(1)),
          satuan,
          hargaSatuan: it.hargaSatuan || 0,
          total: Number((qty * (it.hargaSatuan || 0)).toFixed(0)),
        };
      } else {
        notaAgg[key].jumlah = Number((notaAgg[key].jumlah + qty).toFixed(1));
        if ((it.hargaSatuan || 0) > notaAgg[key].hargaSatuan) {
          notaAgg[key].hargaSatuan = it.hargaSatuan || 0;
        }
        notaAgg[key].total = Number((notaAgg[key].jumlah * notaAgg[key].hargaSatuan).toFixed(0));
      }
    });
  };

  let autoAkgCache: Record<string, { energi?: number; protein?: number; lemak?: number; kh?: number }> = {};
  let storedBesarAkgType = "sd_besar";
  let storedKecilAkgType = "sd_kecil";
  let headerPotong = "Potong";
  let headerEkor = "Ekor";
  if (useLocalNotaOverrides) {
    try {
      const rawCache = readScopedWorkspaceStorage("sppg_auto_akg_cache", userUid);
      if (rawCache) {
        const parsed = JSON.parse(rawCache);
        if (parsed && typeof parsed === "object") autoAkgCache = parsed;
      }
    } catch {
      /* ignore */
    }
    storedBesarAkgType =
      readScopedWorkspaceStorage("sppg_besar_akg_type", userUid) || "sd_besar";
    storedKecilAkgType =
      readScopedWorkspaceStorage("sppg_kecil_akg_type", userUid) || "sd_kecil";
    headerPotong = readScopedWorkspaceStorage("fc_header_potong", userUid) || "Potong";
    headerEkor = readScopedWorkspaceStorage("fc_header_ekor", userUid) || "Ekor";
  }

  const computeAkgSummary = (
    cacheKeyPrefix: string,
    akgTypeId: string,
    items: ReturnType<typeof calculateDay>["porsiBesarItems"],
    customAkgValues?: Record<string, number>
  ) => {
    const cfg = resolveAkgConfig(akgTypeId);
    const label =
      akgTypeId === "custom" ? "Kustom" : cfg?.label || akgTypeId || "";
    const cached = autoAkgCache[`${cacheKeyPrefix}:${akgTypeId}`] || {};
    const sumField = (k: "energi" | "protein" | "lemak" | "kh") =>
      items.reduce((acc, b) => acc + (Number(b[k]) || 0), 0);

    const resolveNutrient = (
      k: "energi" | "protein" | "lemak" | "kh",
      minVal?: number,
      maxVal?: number
    ) => {
      if (akgTypeId === "custom" && customAkgValues && customAkgValues[k] !== undefined) {
        return Number(customAkgValues[k]) || 0;
      }
      if (typeof cached[k] === "number" && cached[k]! > 0) return cached[k]!;
      if (minVal !== undefined && maxVal !== undefined) {
        return pickOptimalRandomAkgValue(sumField(k), minVal, maxVal, 1, () => 0.5);
      }
      return 0;
    };

    return {
      label,
      targets: {
        energi: resolveNutrient("energi", cfg?.energiMin, cfg?.energiMax),
        protein: resolveNutrient("protein", cfg?.proteinMin, cfg?.proteinMax),
        lemak: resolveNutrient("lemak", cfg?.lemakMin, cfg?.lemakMax),
        kh: resolveNutrient("kh", cfg?.khMin, cfg?.khMax),
        serat: Number(customAkgValues?.serat) || 0,
      },
    };
  };

  const mapBahan = (items: ReturnType<typeof calculateDay>["porsiBesarItems"]) =>
    items
      .filter((it) => it.nama && it.nama.trim() !== "" && it.nama.trim().toLowerCase() !== "ketik bahan...")
      .map((it) => ({
        nama: it.nama,
        beratBB: it.beratBB,
        urt: it.urt || "-",
        energi: it.energi || 0,
        protein: it.protein || 0,
        lemak: it.lemak || 0,
        kh: it.kh || 0,
        serat: it.serat || 0,
        bdd: it.bdd ?? 100,
        beratKotor: it.beratKotor || 0,
        totalKebutuhanGram: it.totalKebutuhanGram || 0,
        kebutuhanKg: it.totalKebutuhanKg || 0,
        potong: it.potong ?? "",
        ekor: it.ekor ?? "",
        buah: it.buah ?? "",
        jumlahBuffer: Number(it.butir || 0),
        hargaSatuan: it.hargaSatuan || 0,
        hargaTotal: it.hargaTotal || 0,
      }));

  // Helper to resolve Master Menu name for a Food Cost category entry on this date
  const resolveMenuNameForCategory = (
    sasaranIds: string[],
    masterMenuPlanId?: string,
    customMenuName?: string,
    fallbackFcName?: string
  ): string => {
    if (customMenuName !== undefined && customMenuName.trim() !== "") {
      return customMenuName.trim();
    }
    const cleanIds = sasaranIds || [];
    const entryIsAlergi = cleanIds.some((id) => isAlergiSasaranId(id));
    const baseSet = new Set(cleanIds.map((id) => stripAlergiPrefix(id)));
    let bestPlan: NonNullable<MasterMenu["plans"]>[number] | undefined;
    let bestScore = 0;

    normMenuPlans.forEach((plan) => {
      const planDateIds = getPlanSasaranIdsForDate(plan, resolvedDates, dayNum);
      const exactMatches = planDateIds.filter((id) => cleanIds.includes(id)).length;
      const baseMatches = planDateIds.filter((id) => baseSet.has(stripAlergiPrefix(id))).length;
      if (exactMatches === 0 && baseMatches === 0) return;

      let score = exactMatches * 120 + baseMatches * 35 + 100;
      if (entryIsAlergi && plan.dietType === "Alergi") score += 70;
      if (!entryIsAlergi && plan.dietType !== "Alergi") score += 40;
      if (masterMenuPlanId && plan.id === masterMenuPlanId) score += 45;
      const dayItem = plan.days?.[dayIdx] ? normalizeMenuItem(plan.days[dayIdx]) : undefined;
      if (dayItem && composeMenuName(dayItem)) score += 30;
      if (score > bestScore) {
        bestScore = score;
        bestPlan = plan;
      }
    });

    if (bestPlan?.days?.[dayIdx]) {
      const composed = composeMenuName(normalizeMenuItem(bestPlan.days[dayIdx])).trim();
      if (composed) return composed;
    }
    return (fallbackFcName || "").trim() || "-";
  };

  const hasPopulatedBahanList = (list?: Array<{ nama?: string; tkpiId?: string; beratBB?: number }>) =>
    Boolean(
      list &&
        list.some(
          (b) =>
            (Number(b.beratBB) || 0) > 0 ||
            Boolean(b.tkpiId && b.tkpiId.trim()) ||
            Boolean(b.nama && b.nama.trim() && b.nama.trim().toLowerCase() !== "ketik bahan...")
        )
    );

  uniqueFC.forEach((fc) => {
    const isAlergi = fc.jenisMenu.includes("Alergi");
    const effectiveBumbuPct = fc.bumbuPct !== undefined ? fc.bumbuPct : defaultBumbuPct;

    if (
      fc.activeMode === "kategori" &&
      Array.isArray(fc.categoryEntries) &&
      fc.categoryEntries.length > 0
    ) {
      const fcSampelCount = fc.categoryEntries.filter((e) =>
        (e.sasaranIds || []).includes("sampel")
      ).length;
      const fcAlergiSampelCount = fc.categoryEntries.filter((e) =>
        (e.sasaranIds || []).includes("alergi_sampel")
      ).length;
      const sampelRow = dayPM.sasaran?.find((s) => s.id === "sampel");

      fc.categoryEntries.forEach((ce) => {
        const hasCeBahan = hasPopulatedBahanList(ce.bahanList);
        if (!hasCeBahan && !(ce.customMenuName && ce.customMenuName.trim())) return;

        let entryPm = 0;
        if (ce.customPmCount !== undefined) {
          entryPm = Math.max(0, Number(ce.customPmCount) || 0);
        } else {
          entryPm = (ce.sasaranIds || []).reduce((sum, sId) => {
            if (sId === "sampel" && fcSampelCount <= 1) {
              if (isAlergi) {
                const algSum =
                  (Number(sampelRow?.alergiBesar) || 0) + (Number(sampelRow?.alergiKecil) || 0);
                if (algSum > 0) return sum + algSum;
              }
              return (
                sum +
                (Number(sampelRow?.porsiBesar) || 0) +
                (Number(sampelRow?.porsiKecil) || 0)
              );
            }
            if (sId === "alergi_sampel" && fcAlergiSampelCount <= 1) {
              return (
                sum +
                (Number(sampelRow?.alergiBesar) || 0) +
                (Number(sampelRow?.alergiKecil) || 0)
              );
            }
            return sum + resolveSasaranPmFromTable2(dayPM.sasaran, sId, ce.porsi, isAlergi, sharedIds);
          }, 0);
        }

        const entryBuf = ce.bufferPct ?? fc.bufferPct ?? 2.5;
        const calcCat =
          ce.porsi === "besar"
            ? calculateDay(ce.bahanList || [], [], entryPm, 0, entryBuf, tkpiMap, effectiveBumbuPct)
            : calculateDay([], ce.bahanList || [], 0, entryPm, entryBuf, tkpiMap, effectiveBumbuPct);

        const hargaPorsi = ce.porsi === "besar" ? porsiBesarHarga : porsiKecilHarga;
        const rabTotal = entryPm * hargaPorsi;
        const actualTotal =
          ce.porsi === "besar"
            ? planningMode === "with_bumbu_10"
              ? calcCat.subtotalBesarCost
              : calcCat.totalBesarBahanCost
            : planningMode === "with_bumbu_10"
            ? calcCat.subtotalKecilCost
            : calcCat.totalKecilBahanCost;
        const costPerPorsiBesar =
          ce.porsi === "besar" && entryPm > 0 ? actualTotal / entryPm : calcCat.costPerPorsiBesar;
        const costPerPorsiKecil =
          ce.porsi === "kecil" && entryPm > 0 ? actualTotal / entryPm : calcCat.costPerPorsiKecil;
        const nut = ce.porsi === "besar" ? calcCat.nutrisiPorsiBesar : calcCat.nutrisiPorsiKecil;
        const resolvedMenu = resolveMenuNameForCategory(
          ce.sasaranIds || [],
          ce.masterMenuPlanId || fc.masterMenuPlanId,
          ce.customMenuName,
          fc.namaMenu
        );

        nilaiGizi.push({
          kategori: `${fc.jenisMenu} · ${ce.title}`,
          porsi: ce.porsi === "besar" ? "Porsi Besar" : "Porsi Kecil",
          namaMenu: resolvedMenu,
          jumlahPM: entryPm,
          energi: nut?.energi || 0,
          protein: nut?.protein || 0,
          lemak: nut?.lemak || 0,
          kh: nut?.kh || 0,
          serat: nut?.serat || 0,
        });

        const akgInfo = computeAkgSummary(
          `cat_${ce.id}`,
          ce.akgType || (ce.porsi === "besar" ? storedBesarAkgType : storedKecilAkgType),
          ce.porsi === "besar" ? calcCat.porsiBesarItems : calcCat.porsiKecilItems,
          ce.customAkgValues
        );

        foodCosts.push({
          jenisMenu: `${fc.jenisMenu} · ${ce.title}`,
          namaMenu: resolvedMenu === "-" ? "" : resolvedMenu,
          bufferPct: entryBuf,
          bumbuPct: effectiveBumbuPct,
          planningMode,
          kriteriaPm: ce.kriteriaPm || ce.title,
          headerPotong,
          headerEkor,
          plafonBesar: porsiBesarHarga,
          plafonKecil: porsiKecilHarga,
          totalBahanBesar: ce.porsi === "besar" ? calcCat.totalBesarBahanCost : 0,
          bumbuBesar: ce.porsi === "besar" ? calcCat.bumbuBesarCost : 0,
          subtotalBesar: ce.porsi === "besar" ? actualTotal : 0,
          totalBahanKecil: ce.porsi === "kecil" ? calcCat.totalKecilBahanCost : 0,
          bumbuKecil: ce.porsi === "kecil" ? calcCat.bumbuKecilCost : 0,
          subtotalKecil: ce.porsi === "kecil" ? actualTotal : 0,
          akgLabelBesar: ce.porsi === "besar" ? akgInfo.label : undefined,
          akgLabelKecil: ce.porsi === "kecil" ? akgInfo.label : undefined,
          akgTargetsBesar: ce.porsi === "besar" ? akgInfo.targets : undefined,
          akgTargetsKecil: ce.porsi === "kecil" ? akgInfo.targets : undefined,
          pmKecil: ce.porsi === "kecil" ? calcCat.jumlahPMKecil : 0,
          pmBesar: ce.porsi === "besar" ? calcCat.jumlahPMBesar : 0,
          rabTotal,
          actualTotal,
          costPerPorsiKecil: ce.porsi === "kecil" ? costPerPorsiKecil : 0,
          costPerPorsiBesar: ce.porsi === "besar" ? costPerPorsiBesar : 0,
          energiBesar: ce.porsi === "besar" ? calcCat.nutrisiPorsiBesar?.energi || 0 : 0,
          proteinBesar: ce.porsi === "besar" ? calcCat.nutrisiPorsiBesar?.protein || 0 : 0,
          energiKecil: ce.porsi === "kecil" ? calcCat.nutrisiPorsiKecil?.energi || 0 : 0,
          proteinKecil: ce.porsi === "kecil" ? calcCat.nutrisiPorsiKecil?.protein || 0 : 0,
          bahanBesar: ce.porsi === "besar" ? mapBahan(calcCat.porsiBesarItems) : [],
          bahanKecil: ce.porsi === "kecil" ? mapBahan(calcCat.porsiKecilItems) : [],
        });

        aggregateNotaItems([...calcCat.porsiBesarItems, ...calcCat.porsiKecilItems]);
      });
      return;
    }

    const hasBesarBahan = hasPopulatedBahanList(fc.porsiBesarBahan);
    const hasKecilBahan = hasPopulatedBahanList(fc.porsiKecilBahan);
    if (!hasBesarBahan && !hasKecilBahan && !(fc.namaMenu && fc.namaMenu.trim())) return;

    let pmBesar = 0;
    let pmKecil = 0;
    besarSasaranIds.forEach((sId) => {
      pmBesar += resolveSasaranPmFromTable2(dayPM.sasaran, sId, "besar", isAlergi, sharedIds);
    });
    kecilSasaranIds.forEach((sId) => {
      pmKecil += resolveSasaranPmFromTable2(dayPM.sasaran, sId, "kecil", isAlergi, sharedIds);
    });
    if (fc.customPmBesarCount !== undefined) pmBesar = fc.customPmBesarCount;
    if (fc.customPmKecilCount !== undefined) pmKecil = fc.customPmKecilCount;

    const calc = calculateDay(
      fc.porsiBesarBahan || [],
      fc.porsiKecilBahan || [],
      pmBesar,
      pmKecil,
      fc.bufferPct ?? 2.5,
      tkpiMap,
      effectiveBumbuPct
    );

    if (hasBesarBahan) {
      nilaiGizi.push({
        kategori: fc.jenisMenu,
        porsi: "Porsi Besar",
        namaMenu: fc.namaMenu || "-",
        jumlahPM: calc.jumlahPMBesar,
        energi: calc.nutrisiPorsiBesar?.energi || 0,
        protein: calc.nutrisiPorsiBesar?.protein || 0,
        lemak: calc.nutrisiPorsiBesar?.lemak || 0,
        kh: calc.nutrisiPorsiBesar?.kh || 0,
        serat: calc.nutrisiPorsiBesar?.serat || 0,
      });
    }
    if (hasKecilBahan) {
      nilaiGizi.push({
        kategori: fc.jenisMenu,
        porsi: "Porsi Kecil",
        namaMenu: fc.namaMenu || "-",
        jumlahPM: calc.jumlahPMKecil,
        energi: calc.nutrisiPorsiKecil?.energi || 0,
        protein: calc.nutrisiPorsiKecil?.protein || 0,
        lemak: calc.nutrisiPorsiKecil?.lemak || 0,
        kh: calc.nutrisiPorsiKecil?.kh || 0,
        serat: calc.nutrisiPorsiKecil?.serat || 0,
      });
    }

    const rabTotal = pmBesar * porsiBesarHarga + pmKecil * porsiKecilHarga;
    const actualBesar =
      planningMode === "with_bumbu_10" ? calc.subtotalBesarCost : calc.totalBesarBahanCost;
    const actualKecil =
      planningMode === "with_bumbu_10" ? calc.subtotalKecilCost : calc.totalKecilBahanCost;
    const actualTotal = actualBesar + actualKecil;

    const akgBesarInfo = computeAkgSummary("porsi_besar", storedBesarAkgType, calc.porsiBesarItems);
    const akgKecilInfo = computeAkgSummary("porsi_kecil", storedKecilAkgType, calc.porsiKecilItems);

    foodCosts.push({
      jenisMenu: fc.jenisMenu,
      namaMenu: fc.namaMenu || "",
      bufferPct: fc.bufferPct ?? 2.5,
      bumbuPct: effectiveBumbuPct,
      planningMode,
      headerPotong,
      headerEkor,
      plafonBesar: porsiBesarHarga,
      plafonKecil: porsiKecilHarga,
      totalBahanBesar: calc.totalBesarBahanCost,
      bumbuBesar: calc.bumbuBesarCost,
      subtotalBesar: actualBesar,
      totalBahanKecil: calc.totalKecilBahanCost,
      bumbuKecil: calc.bumbuKecilCost,
      subtotalKecil: actualKecil,
      akgLabelBesar: akgBesarInfo.label,
      akgLabelKecil: akgKecilInfo.label,
      akgTargetsBesar: akgBesarInfo.targets,
      akgTargetsKecil: akgKecilInfo.targets,
      pmKecil: calc.jumlahPMKecil,
      pmBesar: calc.jumlahPMBesar,
      rabTotal,
      actualTotal,
      costPerPorsiKecil: calc.jumlahPMKecil > 0 ? actualKecil / calc.jumlahPMKecil : calc.costPerPorsiKecil,
      costPerPorsiBesar: calc.jumlahPMBesar > 0 ? actualBesar / calc.jumlahPMBesar : calc.costPerPorsiBesar,
      energiBesar: calc.nutrisiPorsiBesar?.energi || 0,
      proteinBesar: calc.nutrisiPorsiBesar?.protein || 0,
      energiKecil: calc.nutrisiPorsiKecil?.energi || 0,
      proteinKecil: calc.nutrisiPorsiKecil?.protein || 0,
      bahanBesar: mapBahan(calc.porsiBesarItems),
      bahanKecil: mapBahan(calc.porsiKecilItems),
    });

    aggregateNotaItems([...calc.porsiBesarItems, ...calc.porsiKecilItems]);
  });

  // Include Custom Food Cost tables (sppg_custom_fc_tables_v1) matching this date
  let customFcTables: any[] = [];
  if (useLocalNotaOverrides) {
    try {
      const rawCustomFc = readScopedWorkspaceStorage("sppg_custom_fc_tables_v1", userUid);
      if (rawCustomFc) {
        const parsed = JSON.parse(rawCustomFc);
        if (Array.isArray(parsed)) customFcTables = parsed;
      }
    } catch {
      customFcTables = [];
    }
  }

  customFcTables.forEach((tbl: any) => {
    if (!hasPopulatedBahanList(tbl.bahanList)) return;
    if (tbl.tanggal && tbl.tanggal !== dateStr) return;
    if (!tbl.tanggal && tbl.hariKe !== undefined && Number(tbl.hariKe) !== dayNum) return;

    const pCount = Math.max(0, Number(tbl.pmCount) || 0);
    const buf = tbl.bufferPct ?? 2.5;
    const calcCustom =
      tbl.porsi === "besar"
        ? calculateDay(tbl.bahanList || [], [], pCount, 0, buf, tkpiMap, defaultBumbuPct)
        : calculateDay([], tbl.bahanList || [], 0, pCount, buf, tkpiMap, defaultBumbuPct);
    const nut = tbl.porsi === "besar" ? calcCustom.nutrisiPorsiBesar : calcCustom.nutrisiPorsiKecil;
    const actualTotal =
      tbl.porsi === "besar"
        ? planningMode === "with_bumbu_10"
          ? calcCustom.subtotalBesarCost
          : calcCustom.totalBesarBahanCost
        : planningMode === "with_bumbu_10"
        ? calcCustom.subtotalKecilCost
        : calcCustom.totalKecilBahanCost;
    const plafon = Number(tbl.plafon) || (tbl.porsi === "besar" ? porsiBesarHarga : porsiKecilHarga);
    const tblTitle = String(tbl.title || "Tabel Kustom").trim();
    const tblMenu = String(tbl.namaMenu || tblTitle).trim();

    nilaiGizi.push({
      kategori: `Kustom · ${tblTitle}`,
      porsi: tbl.porsi === "besar" ? "Porsi Besar" : "Porsi Kecil",
      namaMenu: tblMenu,
      jumlahPM: pCount,
      energi: nut?.energi || 0,
      protein: nut?.protein || 0,
      lemak: nut?.lemak || 0,
      kh: nut?.kh || 0,
      serat: nut?.serat || 0,
    });

    const customAkgInfo = computeAkgSummary(
      `custom_${tbl.id || tblTitle}`,
      tbl.akgType || (tbl.porsi === "besar" ? storedBesarAkgType : storedKecilAkgType),
      tbl.porsi === "besar" ? calcCustom.porsiBesarItems : calcCustom.porsiKecilItems,
      tbl.customAkgValues
    );

    foodCosts.push({
      jenisMenu: `Kustom · ${tblTitle}`,
      namaMenu: tblMenu,
      bufferPct: buf,
      bumbuPct: defaultBumbuPct,
      planningMode,
      kriteriaPm: tbl.kriteriaPm || tblTitle,
      headerPotong,
      headerEkor,
      plafonBesar: plafon,
      plafonKecil: plafon,
      totalBahanBesar: tbl.porsi === "besar" ? calcCustom.totalBesarBahanCost : 0,
      bumbuBesar: tbl.porsi === "besar" ? calcCustom.bumbuBesarCost : 0,
      subtotalBesar: tbl.porsi === "besar" ? actualTotal : 0,
      totalBahanKecil: tbl.porsi === "kecil" ? calcCustom.totalKecilBahanCost : 0,
      bumbuKecil: tbl.porsi === "kecil" ? calcCustom.bumbuKecilCost : 0,
      subtotalKecil: tbl.porsi === "kecil" ? actualTotal : 0,
      akgLabelBesar: tbl.porsi === "besar" ? customAkgInfo.label : undefined,
      akgLabelKecil: tbl.porsi === "kecil" ? customAkgInfo.label : undefined,
      akgTargetsBesar: tbl.porsi === "besar" ? customAkgInfo.targets : undefined,
      akgTargetsKecil: tbl.porsi === "kecil" ? customAkgInfo.targets : undefined,
      pmKecil: tbl.porsi === "kecil" ? pCount : 0,
      pmBesar: tbl.porsi === "besar" ? pCount : 0,
      rabTotal: pCount * plafon,
      actualTotal,
      costPerPorsiKecil: tbl.porsi === "kecil" && pCount > 0 ? actualTotal / pCount : 0,
      costPerPorsiBesar: tbl.porsi === "besar" && pCount > 0 ? actualTotal / pCount : 0,
      energiBesar: tbl.porsi === "besar" ? nut?.energi || 0 : 0,
      proteinBesar: tbl.porsi === "besar" ? nut?.protein || 0 : 0,
      energiKecil: tbl.porsi === "kecil" ? nut?.energi || 0 : 0,
      proteinKecil: tbl.porsi === "kecil" ? nut?.protein || 0 : 0,
      bahanBesar: tbl.porsi === "besar" ? mapBahan(calcCustom.porsiBesarItems) : [],
      bahanKecil: tbl.porsi === "kecil" ? mapBahan(calcCustom.porsiKecilItems) : [],
    });

    aggregateNotaItems([...calcCustom.porsiBesarItems, ...calcCustom.porsiKecilItems]);
  });

  // 5. PO Bahan Baku Keseluruhan (semua sheet PO: Nota Otomatis, Bahan Baku Utama, Bumbu & sheet kustom)
  const rawAggList: ArchiveNotaItemRecord[] = Object.values(notaAgg);
  const DEFAULT_PO_SHEETS: Array<{
    id: string;
    title: string;
    kind: "otomatis" | "bahan_baku" | "bumbu" | "custom";
    kepada: string;
    subtitle: string;
  }> = [
    {
      id: "sheet_otomatis",
      title: "Nota Otomatis (Semua Bahan)",
      kind: "otomatis",
      kepada: "Penyedia Logistik Bahan Makanan",
      subtitle: "PO BAHAN BAKU — OTOMATIS GABUNGAN",
    },
    {
      id: "sheet_bahan_baku",
      title: "Nota Bahan Baku Utama",
      kind: "bahan_baku",
      kepada: "Supplier Bahan Pokok & Lauk",
      subtitle: "PO BAHAN BAKU UTAMA",
    },
    {
      id: "sheet_bumbu",
      title: "Nota Bahan Baku Bumbu",
      kind: "bumbu",
      kepada: "Supplier Bumbu & Pelengkap",
      subtitle: "PO BAHAN BAKU BUMBU",
    },
  ];

  let poSheetsMeta = DEFAULT_PO_SHEETS;
  let autoModeFix = true;
  if (useLocalNotaOverrides) {
    try {
      const savedMeta = readScopedWorkspaceStorage("sisper_nota_sheets_meta_v2", userUid);
      if (savedMeta) {
        const parsed = JSON.parse(savedMeta);
        if (Array.isArray(parsed) && parsed.length > 0) {
          poSheetsMeta = parsed;
        }
      }
      const savedAutoFix = readScopedWorkspaceStorage("sisper_nota_auto_mode_fix", userUid);
      if (savedAutoFix !== null) autoModeFix = savedAutoFix === "true";
    } catch {
      poSheetsMeta = DEFAULT_PO_SHEETS;
    }
  }

  const dateLockKey = getDateLockKey(resolvedDates, dayNum);
  const parseSavedNotaRows = (rawJson: string | null): ArchiveNotaItemRecord[] | null => {
    if (!rawJson) return null;
    try {
      const parsed = JSON.parse(rawJson);
      if (!Array.isArray(parsed)) return null;
      return parsed
        .filter((row: any) => row && row.nama && String(row.nama).trim() !== "")
        .map((row: any) => {
          const jml = Number(row.jumlah) || 0;
          const hrg = Number(row.hargaSatuan) || 0;
          return {
            nama: String(row.nama).trim(),
            jumlah: jml,
            satuan: row.satuan || "Kg",
            hargaSatuan: hrg,
            total: Math.round(jml * hrg),
          };
        });
    } catch {
      return null;
    }
  };

  const readSheetSavedItems = (sheetId: string): ArchiveNotaItemRecord[] | null => {
    const primaryKey =
      sheetId === "sheet_otomatis"
        ? `sisper_nota_items_harian_${dateLockKey}`
        : `sisper_nota_sheet_${sheetId}_harian_${dateLockKey}`;
    const legacyKey =
      sheetId === "sheet_otomatis"
        ? `sisper_nota_items_harian_${dayNum}`
        : `sisper_nota_sheet_${sheetId}_harian_${dayNum}`;
    return (
      parseSavedNotaRows(readScopedWorkspaceStorage(primaryKey, userUid)) ??
      (primaryKey !== legacyKey
        ? parseSavedNotaRows(readScopedWorkspaceStorage(legacyKey, userUid))
        : null)
    );
  };

  const resolvedBahanBakuItems: ArchiveNotaItemRecord[] =
    (useLocalNotaOverrides ? readSheetSavedItems("sheet_bahan_baku") : null) ??
    rawAggList.filter((it) => !isBumbuIngredientName(it.nama));

  const resolvedBumbuItems: ArchiveNotaItemRecord[] =
    (useLocalNotaOverrides ? readSheetSavedItems("sheet_bumbu") : null) ??
    rawAggList.filter((it) => isBumbuIngredientName(it.nama));

  const notaSheets: ArchiveNotaSheetSummary[] = poSheetsMeta
    .map((sheet) => {
      let sheetItems: ArchiveNotaItemRecord[] | null = null;
      const shouldForceAuto = sheet.kind === "otomatis" && autoModeFix;

      if (shouldForceAuto) {
        sheetItems = [...resolvedBahanBakuItems, ...resolvedBumbuItems];
      } else if (sheet.kind === "bahan_baku") {
        sheetItems = resolvedBahanBakuItems;
      } else if (sheet.kind === "bumbu") {
        sheetItems = resolvedBumbuItems;
      } else {
        if (useLocalNotaOverrides && (rawAggList.length > 0 || sheet.kind === "custom")) {
          sheetItems = readSheetSavedItems(sheet.id);
        }
        if (sheetItems === null) {
          sheetItems = sheet.kind === "otomatis" ? [...resolvedBahanBakuItems, ...resolvedBumbuItems] : [];
        }
      }

      const totalBelanja = sheetItems.reduce((acc, it) => acc + (it.total || 0), 0);
      return {
        sheetId: sheet.id,
        title: sheet.title,
        kind: sheet.kind,
        subtitle: sheet.subtitle || sheet.title,
        kepada: sheet.kepada || "Penyedia Logistik Bahan Makanan",
        items: sheetItems,
        totalBelanja,
      };
    })
    .filter((s) => s.items.length > 0);

  const autoSheet = notaSheets.find((s) => s.kind === "otomatis");
  const notaItems: ArchiveNotaItemRecord[] =
    autoSheet && autoSheet.items.length > 0
      ? autoSheet.items
      : notaSheets.flatMap((s) => s.items);
  const notaTotalBelanja = notaItems.reduce((acc, it) => acc + (it.total || 0), 0);

  // 6. IKSS summary rows & IKSS Foto Menu for this day (mirrored identically from IkssMenuTab computation)
  const ikssRows: ArchiveIkssDayRow[] = [];
  const ikssPhotos: ArchiveIkssPhotoRecord[] = [];
  const mergedPhotoMap: Record<string, string> = {
    ...(ikssData?.photos || {}),
    ...(hydratedIkssPhotos || {}),
  };
  const IKSS_DEFAULT_FC_TYPES = ["Basah", "3B-Basah"];
  const IKSS_DEFAULT_SASARAN_IDS = ["anak_balita", "anak_balita_13_59"];
  const IKSS_PORSI_KECIL_IDS = new Set([
    "tk_paud_lb",
    "sd_kelas_1_3",
    "anak_balita",
    "anak_balita_13_59",
    "balita_6_11",
  ]);
  const IKSS_PORSI_BESAR_IDS = new Set([
    "sd_kelas_4_6",
    "smp_mts_smplb",
    "sma_smk_ma",
    "pendidik",
    "tenaga_kependidikan",
    "ibu_hamil",
    "ibu_menyusui",
  ]);
  const IKSS_QUICK_PRESETS: Array<{ title: string; sasaranIds: string[] }> = [
    { title: "BALITA 12-23 BULAN/BALITA", sasaranIds: ["anak_balita", "anak_balita_13_59"] },
    {
      title: "PAUD/TK, SD 1-3 & BALITA (PORSI KECIL)",
      sasaranIds: ["tk_paud_lb", "sd_kelas_1_3", "anak_balita", "anak_balita_13_59"],
    },
    {
      title: "SD 4-6, SMP, SMA/SMK & PENDIDIK (PORSI BESAR)",
      sasaranIds: [
        "sd_kelas_4_6",
        "smp_mts_smplb",
        "sma_smk_ma",
        "pendidik",
        "tenaga_kependidikan",
      ],
    },
    { title: "IBU HAMIL & IBU MENYUSUI (3B)", sasaranIds: ["ibu_hamil", "ibu_menyusui"] },
    { title: "BALITA 6-11 BULAN (MP-ASI)", sasaranIds: ["balita_6_11"] },
    { title: "SEMUA KATEGORI PENERIMA MANFAAT", sasaranIds: SASARAN_KATEGORI_LIST.map((s) => s.id) },
  ];

  const inferIkssFcTypes = (sIds: string[]): string[] => {
    const types = new Set<string>();
    if (sIds.includes("balita_6_11")) {
      types.add("MP-ASI");
      types.add("3B-Basah");
    }
    if (sIds.some((id) => ["anak_balita", "anak_balita_13_59", "ibu_hamil", "ibu_menyusui"].includes(id))) {
      types.add("3B-Basah");
      types.add("Basah");
    }
    if (
      sIds.some((id) =>
        [
          "tk_paud_lb",
          "sd_kelas_1_3",
          "sd_kelas_4_6",
          "smp_mts_smplb",
          "sma_smk_ma",
          "pendidik",
          "tenaga_kependidikan",
        ].includes(id)
      )
    ) {
      types.add("Basah");
    }
    if (types.size === 0) types.add("Basah");
    return Array.from(types);
  };

  const worksheetConfigs =
    ikssData?.worksheetConfigs && ikssData.worksheetConfigs.length > 0
      ? ikssData.worksheetConfigs.map((ws) => ({
          ...ws,
          sasaranIds:
            ws.sasaranIds && ws.sasaranIds.length > 0 ? ws.sasaranIds : IKSS_DEFAULT_SASARAN_IDS,
          foodCostTypes:
            ws.foodCostTypes && ws.foodCostTypes.length > 0
              ? ws.foodCostTypes
              : inferIkssFcTypes(ws.sasaranIds || IKSS_DEFAULT_SASARAN_IDS),
        }))
      : [
          {
            id: "default",
            title: ikssData?.customCategoryTitle || "",
            sasaranIds:
              ikssData?.selectedSasaranIds && ikssData.selectedSasaranIds.length > 0
                ? ikssData.selectedSasaranIds
                : IKSS_DEFAULT_SASARAN_IDS,
            foodCostTypes:
              ikssData?.selectedFoodCostTypes && ikssData.selectedFoodCostTypes.length > 0
                ? ikssData.selectedFoodCostTypes
                : IKSS_DEFAULT_FC_TYPES,
          },
        ];

  worksheetConfigs.forEach((ws) => {
    const wsSasaranIds = ws.sasaranIds;
    const wsFcTypes = ws.foodCostTypes;
    const wsSasaranSet = new Set(wsSasaranIds);
    const wsFcTypeSet = new Set(wsFcTypes);
    const sortedGroup = [...wsSasaranIds].sort().join("_");
    const photoGroupKey = sortedGroup || "default";
    const cleanDateStr = (dateStr || "").trim();
    const isIsoDate = /^\d{4}-\d{2}-\d{2}/.test(cleanDateStr);
    const legacyPhotoKey = `${photoGroupKey}__day_${dayNum}`;
    const photoKey = isIsoDate ? `${photoGroupKey}__date_${cleanDateStr}` : legacyPhotoKey;
    const wsIdDayKey = `${ws.id}__day_${dayNum}`;
    const fallbackDayKey = `day_${dayNum}`;

    const legacyMeta = ikssData?.dailyPosts?.[legacyPhotoKey];
    const wsIdMeta = ikssData?.dailyPosts?.[wsIdDayKey];
    const fallbackDayMeta = ikssData?.dailyPosts?.[fallbackDayKey];
    const canUseLegacy = !cleanDateStr || !legacyMeta?.dateStr || legacyMeta.dateStr === cleanDateStr;
    const canUseWsId = !cleanDateStr || !wsIdMeta?.dateStr || wsIdMeta.dateStr === cleanDateStr;
    const canUseFallbackDay =
      !cleanDateStr || !fallbackDayMeta?.dateStr || fallbackDayMeta.dateStr === cleanDateStr;

    const ov =
      ikssData?.dayOverrides?.[photoKey] ||
      (canUseLegacy ? ikssData?.dayOverrides?.[legacyPhotoKey] : undefined) ||
      (canUseWsId ? ikssData?.dayOverrides?.[wsIdDayKey] : undefined);
    const meta =
      ikssData?.dailyPosts?.[photoKey] ||
      (canUseLegacy ? legacyMeta : undefined) ||
      (canUseWsId ? wsIdMeta : undefined) ||
      (canUseFallbackDay ? fallbackDayMeta : undefined);
    const resolvedPhotoUrl =
      mergedPhotoMap[photoKey] ||
      (canUseLegacy ? mergedPhotoMap[legacyPhotoKey] : "") ||
      (canUseWsId ? mergedPhotoMap[wsIdDayKey] : "") ||
      (canUseFallbackDay ? mergedPhotoMap[fallbackDayKey] : "") ||
      "";

    const matchedPreset = IKSS_QUICK_PRESETS.find(
      (p) =>
        p.sasaranIds.length === wsSasaranIds.length &&
        p.sasaranIds.every((id) => wsSasaranSet.has(id))
    );
    const autoCategoryTitle = matchedPreset
      ? matchedPreset.title
      : (() => {
          const labels = SASARAN_KATEGORI_LIST.filter((s) => wsSasaranSet.has(s.id)).map((s) =>
            s.shortLabel.toUpperCase()
          );
          if (labels.length === 0) {
            return buildCategoryLabelFromIds(wsSasaranIds).toUpperCase() || "SEMUA KATEGORI";
          }
          if (labels.length <= 3) return labels.join(" / ");
          return `${labels.slice(0, 3).join(", ")} +${labels.length - 3} LAINNYA`;
        })();
    const displayCategoryTitle = (ws.title?.trim() || autoCategoryTitle).toUpperCase();

    const hasNonAlergiFc = wsFcTypes.some((t) => !t.toLowerCase().includes("alergi"));
    const hasAlergiFc = wsFcTypes.some((t) => t.toLowerCase().includes("alergi"));
    const hasMpAsiFc =
      wsFcTypes.some((t) => t === "MP-ASI") || wsSasaranSet.has("balita_6_11");
    const hasStandarFc = wsFcTypes.some(
      (t) =>
        t === "Basah" ||
        t === "Kering" ||
        t === "3B-Basah" ||
        t === "3B-Kering" ||
        t.startsWith("custom:")
    );

    let pmKecilCount = 0;
    let pmBesarCount = 0;
    if (dayPM?.sasaran) {
      dayPM.sasaran.forEach((sas) => {
        if (!wsSasaranSet.has(sas.id)) return;
        const pK = Number(sas.porsiKecil) || 0;
        const pB = Number(sas.porsiBesar) || 0;
        const aK = Number(sas.alergiKecil) || 0;
        const aB = Number(sas.alergiBesar) || 0;
        if (hasAlergiFc && !hasNonAlergiFc) {
          pmKecilCount += aK;
          pmBesarCount += aB;
        } else if (hasNonAlergiFc && !hasAlergiFc) {
          pmKecilCount += pK;
          pmBesarCount += pB;
        } else {
          pmKecilCount += pK + aK;
          pmBesarCount += pB + aB;
        }
      });
    }

    const dietCompatiblePlans = normMenuPlans.filter((plan) => {
      if (plan.dietType === "Alergi") return hasAlergiFc;
      if (plan.dietType === "MP-ASI") return hasMpAsiFc;
      return hasStandarFc || (!hasAlergiFc && !hasMpAsiFc);
    });

    const matchingPlans = dietCompatiblePlans.filter((plan) => {
      if (wsSasaranIds.length === 0) return true;
      const planDateIds = getPlanSasaranIdsForDate(plan, resolvedDates, dayNum);
      return planDateIds.some(
        (id) => wsSasaranSet.has(stripAlergiPrefix(id)) || wsSasaranSet.has(id)
      );
    });

    const masterMenuNames: string[] = [];
    const collectMasterMenuNames = (targetPlans: typeof normMenuPlans) => {
      targetPlans.forEach((plan) => {
        const dayItem = plan.days?.[dayIdx] ? normalizeMenuItem(plan.days[dayIdx]) : undefined;
        if (!dayItem) return;
        const composed = composeMenuName(dayItem).trim();
        if (composed && !masterMenuNames.includes(composed)) {
          masterMenuNames.push(composed);
        }
      });
    };

    collectMasterMenuNames(matchingPlans);
    if (masterMenuNames.length === 0 && worksheetConfigs.length === 1) {
      collectMasterMenuNames(dietCompatiblePlans);
      if (masterMenuNames.length === 0) {
        collectMasterMenuNames(normMenuPlans);
      }
    }
    const autoNamaMenu = masterMenuNames.join(" | ");

    const hasKecilSelected = wsSasaranIds.some((id) => IKSS_PORSI_KECIL_IDS.has(id));
    const hasBesarSelected = wsSasaranIds.some((id) => IKSS_PORSI_BESAR_IDS.has(id));
    const matchedFcDays = uniqueFC.filter((fc) => wsFcTypeSet.has(fc.jenisMenu));

    const nutriSamples: Array<{
      energi: number;
      protein: number;
      lemak: number;
      kh: number;
      serat: number;
      weight: number;
    }> = [];

    matchedFcDays.forEach((fc) => {
      const fcBumbuPct = fc.bumbuPct ?? defaultBumbuPct;
      if (
        fc.activeMode === "kategori" &&
        Array.isArray(fc.categoryEntries) &&
        fc.categoryEntries.length > 0
      ) {
        const isAlergi = fc.jenisMenu.toLowerCase().includes("alergi");
        const matchingEntries = fc.categoryEntries.filter((ce) =>
          (ce.sasaranIds || []).some((id) =>
            isAlergi
              ? wsSasaranSet.has(id) || wsSasaranSet.has(stripAlergiPrefix(id))
              : wsSasaranSet.has(id)
          )
        );
        const targetEntries = matchingEntries.length > 0 ? matchingEntries : fc.categoryEntries;

        targetEntries.forEach((ce) => {
          const hasCeBahan = (ce.bahanList || []).some(
            (b) => (Number(b.beratBB) || 0) > 0 && (b.nama?.trim() || b.tkpiId)
          );
          if (!hasCeBahan) return;

          let cePm = 0;
          if (ce.customPmCount !== undefined) {
            cePm = Math.max(0, Number(ce.customPmCount) || 0);
          } else if (dayPM?.sasaran) {
            cePm = (ce.sasaranIds || []).reduce(
              (sum, sId) =>
                sum + resolveSasaranPmFromTable2(dayPM.sasaran, sId, ce.porsi, isAlergi, sharedIds),
              0
            );
          }

          const calcCat =
            ce.porsi === "besar"
              ? calculateDay(
                  ce.bahanList || [],
                  [],
                  Math.max(cePm, 1),
                  0,
                  ce.bufferPct ?? fc.bufferPct ?? 2.5,
                  tkpiMap,
                  fcBumbuPct
                )
              : calculateDay(
                  [],
                  ce.bahanList || [],
                  0,
                  Math.max(cePm, 1),
                  ce.bufferPct ?? fc.bufferPct ?? 2.5,
                  tkpiMap,
                  fcBumbuPct
                );
          const nutCat = ce.porsi === "besar" ? calcCat.nutrisiPorsiBesar : calcCat.nutrisiPorsiKecil;
          nutriSamples.push({
            energi: Number(nutCat.energi) || 0,
            protein: Number(nutCat.protein) || 0,
            lemak: Number(nutCat.lemak) || 0,
            kh: Number(nutCat.kh) || 0,
            serat: Number(nutCat.serat) || 0,
            weight: Math.max(cePm, 1),
          });
        });
        return;
      }

      const hasBesarBahan = (fc.porsiBesarBahan || []).some(
        (b) => (Number(b.beratBB) || 0) > 0 && (b.nama?.trim() || b.tkpiId)
      );
      const hasKecilBahan = (fc.porsiKecilBahan || []).some(
        (b) => (Number(b.beratBB) || 0) > 0 && (b.nama?.trim() || b.tkpiId)
      );
      if (!hasBesarBahan && !hasKecilBahan) return;

      const calc = calculateDay(
        fc.porsiBesarBahan || [],
        fc.porsiKecilBahan || [],
        Math.max(pmBesarCount, 1),
        Math.max(pmKecilCount, 1),
        fc.bufferPct ?? 2.5,
        tkpiMap,
        fcBumbuPct
      );
      const nKecil = calc.nutrisiPorsiKecil;
      const nBesar = calc.nutrisiPorsiBesar;
      const toSample = (n: Record<string, number>, weight: number) => ({
        energi: Number(n.energi) || 0,
        protein: Number(n.protein) || 0,
        lemak: Number(n.lemak) || 0,
        kh: Number(n.kh) || 0,
        serat: Number(n.serat) || 0,
        weight,
      });

      if (hasKecilSelected && hasBesarSelected) {
        if (hasKecilBahan && hasBesarBahan) {
          const wK = pmKecilCount > 0 ? pmKecilCount : 1;
          const wB = pmBesarCount > 0 ? pmBesarCount : 1;
          const totalW = wK + wB;
          nutriSamples.push({
            energi:
              ((Number(nKecil.energi) || 0) * wK + (Number(nBesar.energi) || 0) * wB) / totalW,
            protein:
              ((Number(nKecil.protein) || 0) * wK + (Number(nBesar.protein) || 0) * wB) / totalW,
            lemak:
              ((Number(nKecil.lemak) || 0) * wK + (Number(nBesar.lemak) || 0) * wB) / totalW,
            kh: ((Number(nKecil.kh) || 0) * wK + (Number(nBesar.kh) || 0) * wB) / totalW,
            serat: ((Number(nKecil.serat) || 0) * wK + (Number(nBesar.serat) || 0) * wB) / totalW,
            weight: totalW,
          });
        } else if (hasKecilBahan) {
          nutriSamples.push(toSample(nKecil, Math.max(pmKecilCount, 1)));
        } else if (hasBesarBahan) {
          nutriSamples.push(toSample(nBesar, Math.max(pmBesarCount, 1)));
        }
      } else if (hasKecilSelected && hasKecilBahan) {
        nutriSamples.push(toSample(nKecil, Math.max(pmKecilCount, 1)));
      } else if (hasBesarSelected && hasBesarBahan) {
        nutriSamples.push(toSample(nBesar, Math.max(pmBesarCount, 1)));
      }
    });

    customFcTables.forEach((tbl: any) => {
      if (!wsFcTypeSet.has(`custom:${tbl.id}`)) return;
      if (!hasPopulatedBahanList(tbl.bahanList)) return;
      if (tbl.tanggal && tbl.tanggal !== dateStr) return;
      if (!tbl.tanggal && tbl.hariKe !== undefined && Number(tbl.hariKe) !== dayNum) return;

      const calc =
        tbl.porsi === "besar"
          ? calculateDay(
              tbl.bahanList,
              [],
              Math.max(tbl.pmCount || 1, 1),
              0,
              tbl.bufferPct ?? 2.5,
              tkpiMap,
              defaultBumbuPct
            )
          : calculateDay(
              [],
              tbl.bahanList,
              0,
              Math.max(tbl.pmCount || 1, 1),
              tbl.bufferPct ?? 2.5,
              tkpiMap,
              defaultBumbuPct
            );
      const nut = tbl.porsi === "besar" ? calc.nutrisiPorsiBesar : calc.nutrisiPorsiKecil;
      const eVal = Number(nut.energi) || 0;
      const pVal = Number(nut.protein) || 0;
      if (eVal > 0 || pVal > 0) {
        nutriSamples.push({
          energi: eVal,
          protein: pVal,
          lemak: Number(nut.lemak) || 0,
          kh: Number(nut.kh) || 0,
          serat: Number(nut.serat) || 0,
          weight: Math.max(tbl.pmCount || 1, 1),
        });
      }
    });

    const sumW = nutriSamples.reduce((a, b) => a + b.weight, 0) || nutriSamples.length;
    const autoNut =
      nutriSamples.length > 0
        ? {
            energi: nutriSamples.reduce((a, b) => a + b.energi * b.weight, 0) / sumW,
            protein: nutriSamples.reduce((a, b) => a + b.protein * b.weight, 0) / sumW,
            lemak: nutriSamples.reduce((a, b) => a + b.lemak * b.weight, 0) / sumW,
            kh: nutriSamples.reduce((a, b) => a + b.kh * b.weight, 0) / sumW,
            serat: nutriSamples.reduce((a, b) => a + b.serat * b.weight, 0) / sumW,
          }
        : { energi: 0, protein: 0, lemak: 0, kh: 0, serat: 0 };

    const energi = ov?.energi !== undefined ? ov.energi : autoNut.energi;
    const protein = ov?.protein !== undefined ? ov.protein : autoNut.protein;
    const lemak = ov?.lemak !== undefined ? ov.lemak : autoNut.lemak;
    const kh = ov?.kh !== undefined ? ov.kh : autoNut.kh;
    const serat = ov?.serat !== undefined ? ov.serat : autoNut.serat;

    const pmCount =
      ov?.jumlahManfaat !== undefined
        ? ov.jumlahManfaat
        : pmKecilCount + pmBesarCount > 0
        ? pmKecilCount + pmBesarCount
        : pm.totalPM;

    const isCleanIsoDate = /^\d{4}-\d{2}-\d{2}/.test((dateStr || "").trim());
    const fcMenuFallback =
      matchedFcDays.find(
        (fc) =>
          fc.namaMenu &&
          fc.namaMenu.trim() !== "" &&
          fc.namaMenu.trim() !== "-" &&
          (!isCleanIsoDate || !fc.tanggal || fc.tanggal === dateStr)
      )?.namaMenu ||
      foodCosts.find(
        (fc) => fc.namaMenu && fc.namaMenu.trim() !== "" && fc.namaMenu.trim() !== "-"
      )?.namaMenu ||
      "";
    const menuLabel =
      (ov?.namaMenu && ov.namaMenu.trim()) ||
      (meta?.customMenuName && meta.customMenuName.trim()) ||
      autoNamaMenu ||
      fcMenuFallback ||
      (allMenus[0]?.namaMenu && allMenus[0].namaMenu !== "-" ? allMenus[0].namaMenu : "") ||
      "";

    const hasIkssContent =
      Boolean(ov) ||
      Boolean(meta?.customMenuName?.trim()) ||
      Boolean(menuLabel) ||
      energi > 0 ||
      protein > 0 ||
      lemak > 0 ||
      kh > 0 ||
      serat > 0;

    const resolvedDate = ov?.tanggal?.trim() || dateStr;
    if (hasIkssContent) {
      ikssRows.push({
        worksheetId: ws.id,
        sheetTitle: displayCategoryTitle,
        hariKe: dayNum,
        dateStr: resolvedDate,
        namaMenu: menuLabel || "-",
        jumlahPM: pmCount,
        energi,
        protein,
        lemak,
        kh,
        serat,
      });
    }

    if (resolvedPhotoUrl || meta?.posted || meta?.caption?.trim()) {
      ikssPhotos.push({
        worksheetId: ws.id,
        sheetTitle: displayCategoryTitle,
        hariKe: dayNum,
        dateStr: resolvedDate,
        namaMenu: menuLabel || "-",
        jumlahPM: pmCount,
        imageUrl: resolvedPhotoUrl,
        caption: meta?.caption?.trim() || "",
        posted: Boolean(meta?.posted),
        postedAt: meta?.postedAt,
      });
    }
  });

  // 7. Form SOP records matching dateStr across ALL plans & any scoped keys on this date (with FormSopTab auto-fill parity)
  const sopRecords: ArchiveSopDaySummary[] = [];
  if (sopData || allMenus.length > 0) {
    const hashSopSeed = (input: string): number => {
      let h = 2166136261;
      for (let i = 0; i < input.length; i++) {
        h ^= input.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      return h >>> 0;
    };
    const isFruitSop = (name: string): boolean => {
      const clean = (name || "").trim();
      if (!clean) return false;
      const hasFruit =
        /\b(buah|buah potong|buah segar|pisang|jeruk|apel|semangka|melon|pepaya|anggur|salak|duku|kelengkeng|klengkeng|lengkeng|mangga|pir|pear|naga|buah naga|jambu|rambutan|nanas|stroberi|kiwi|kurma|alpukat|manggis|sawo|kedondong|belimbing|bengkoang|bengkuang|sirsak|markisa|matoa)\b/i.test(
          clean
        );
      if (!hasFruit) return false;
      const isCooked =
        /\b(goreng|rebus|kukus|panggang|bakar|tumis|kolak|setup|sup|sop|soto|bubur|sayur|lodeh|sambal|balado|muda|kripik|keripik|jus|puding|agar-agar|jelly)\b/i.test(
          clean
        );
      return !isCooked;
    };
    const genAutoTempSop = (
      kind: "suhu_masak" | "suhu_ompreng",
      planId: string,
      targetDate: string,
      dishIdx: number,
      dishName: string,
      nonce = 0
    ): string => {
      const clean = (dishName || "").trim();
      if (!clean || isFruitSop(clean)) return "";
      const lower = clean.toLowerCase();
      const isColdDrink =
        /\b(susu|uht|yoghurt|yogurt|yakult|jus|puding|agar-agar|jelly)\b/i.test(lower) &&
        !/\b(goreng|rebus|kukus|panggang|bakar|tumis|kolak|setup|sup|sop|soto|bubur|santan)\b/i.test(
          lower
        );
      const seed = hashSopSeed(`${kind}|${planId}|${targetDate}|${dishIdx}|${lower}|${nonce}`);
      const decSeed = hashSopSeed(
        `dec|${kind}|${planId}|${targetDate}|${dishIdx}|${lower}|${nonce}`
      );
      const tenth = 1 + (decSeed % 9);
      if (isColdDrink) {
        const min = kind === "suhu_masak" ? 23 : 21;
        const max = kind === "suhu_masak" ? 27 : 25;
        return `${min + (seed % (max - min + 1))},${tenth}`;
      }
      const isSoup = /\b(sup|sop|soto|sayur|bening|kuah|lodeh|asem|asam|bakso|bubur)\b/i.test(lower);
      const isProtein =
        /\b(ayam|ikan|telur|telor|daging|rendang|semur|goreng|bakar|panggang|tempe|tahu|bacem|pepes|nugget|rolade|perkedel|katsu|karage|teriyaki|bbq|balado)\b/i.test(
          lower
        );
      const isStaple = /\b(nasi|beras|kentang|mie|bihun|kwetiau|lontong|ketupat|jagung|ubi)\b/i.test(
        lower
      );
      let min = kind === "suhu_masak" ? 70 : 49;
      let max = kind === "suhu_masak" ? 84 : 59;
      if (isSoup) {
        min = kind === "suhu_masak" ? 75 : 53;
        max = kind === "suhu_masak" ? 84 : 59;
      } else if (isProtein) {
        min = kind === "suhu_masak" ? 72 : 51;
        max = kind === "suhu_masak" ? 83 : 58;
      } else if (isStaple) {
        min = kind === "suhu_masak" ? 70 : 50;
        max = kind === "suhu_masak" ? 79 : 57;
      }
      return `${min + (seed % (max - min + 1))},${tenth}`;
    };
    const formatShortSop = (iso: string): string => {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((iso || "").trim());
      return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
    };
    const addDaysSop = (iso: string, delta: number): string => {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((iso || "").trim());
      if (!m) return iso;
      const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + delta);
      return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(
        dt.getDate()
      ).padStart(2, "0")}`;
    };

    const defaultTeams =
      sopData?.sampelTeams && sopData.sampelTeams.length > 0
        ? sopData.sampelTeams
        : [
            { id: "team_1", label: "Tim 1", members: ["Petugas 1", "Petugas 2", "Petugas 3"] },
            { id: "team_2", label: "Tim 2", members: ["Petugas A", "Petugas B", "Petugas C"] },
          ];
    const suhuNonce = sopData?.suhuRandomSeedNonce ?? 0;
    const retentionDays = sopData?.penyimpananRetentionDays ?? 2;
    const defaultJumlahSampel = sopData?.penyimpananDefaultJumlah ?? "1 Porsi";
    const defaultJamMasuk = sopData?.penyimpananDefaultJamMasuk ?? "07:30";
    const defaultJamKeluar = sopData?.penyimpananDefaultJamKeluar ?? "07:30";
    const defaultSuhuParaf = Boolean(
      sopData?.showDigitalTtd !== false && profile?.ttdConfig?.ttdImageAhliGizi
    );

    const candidatePlans: Array<{
      id: string;
      title: string;
      dietType?: string;
      menuName?: string;
      hariKe: number;
      components: string[];
      dishesNoFruit: string[];
      fruits: string[];
      karbohidrat: string;
      laukUtama: string;
      laukPendamping: string;
      sayur: string;
      buah: string;
      susu: string;
      pmCount: number;
      gramasiKarbo: number;
      gramasiLaukUtama: number;
      gramasiLaukPendamping: number;
      gramasiSayur: number;
      gramasiBuah: number;
      hasFoodCostData: boolean;
    }> =
      normMenuPlans.length > 0
        ? normMenuPlans.map((p) => {
            const pDays = p.days || [];
            const hariKePlan = pDays.length > 0 ? (dayIdx % pDays.length) + 1 : dayNum;
            const dateItem = isCleanDateStr ? p.daysByDate?.[dateStr] : undefined;
            const hasDateItem = Boolean(
              dateItem &&
                (dateItem.namaMenu?.trim() ||
                  dateItem.karbohidrat?.trim() ||
                  dateItem.laukHewani?.trim() ||
                  dateItem.laukNabati?.trim() ||
                  dateItem.sayur?.trim() ||
                  dateItem.buah?.trim() ||
                  dateItem.susu?.trim())
            );
            const fallbackCycle =
              pDays.length > 0 ? pDays[dayIdx % pDays.length] : undefined;
            const dItem = hasDateItem
              ? normalizeMenuItem(dateItem)
              : fallbackCycle
              ? normalizeMenuItem(fallbackCycle)
              : undefined;
            let cName = composeMenuName(dItem).trim();
            let comps = [
              dItem?.karbohidrat,
              dItem?.laukHewani,
              dItem?.laukNabati,
              dItem?.sayur,
              dItem?.buah,
              dItem?.susu,
            ]
              .map((v) => (v || "").trim())
              .filter((v) => v && v !== "-");
            const dishesNoFruit = [
              dItem?.karbohidrat,
              dItem?.laukHewani,
              dItem?.laukNabati,
              dItem?.sayur,
              dItem?.susu,
            ]
              .map((v) => (v || "").trim())
              .filter((v) => v && v !== "-" && !isFruitSop(v));
            const fruits = (dItem?.buah || "").trim() ? [(dItem?.buah || "").trim().toLowerCase()] : [];

            const isAlgPlan = (p.dietType || "").toLowerCase().includes("alergi");
            const isMpPlan =
              (p.dietType || "").toLowerCase().includes("mp-asi") ||
              (p.dietType || "").toLowerCase().includes("balita") ||
              (p.title || "").toLowerCase().includes("balita");
            const isKeringPlan = (p.dietType || "").toLowerCase().includes("kering");
            const is3bPlan =
              (p.title || "").toLowerCase().includes("3b") ||
              (p.sasaranIds || []).some((id) => /^(bumil|busui|balita|anak_balita|posyandu)/.test(id));
            const fcMatch =
              uniqueFC.find((fc) => fc.masterMenuPlanId === p.id) ||
              (isAlgPlan ? uniqueFC.find((fc) => fc.jenisMenu.includes("Alergi")) : undefined) ||
              (isMpPlan ? uniqueFC.find((fc) => fc.jenisMenu === "MP-ASI") : undefined) ||
              (isKeringPlan ? uniqueFC.find((fc) => fc.jenisMenu.includes("Kering")) : undefined) ||
              (is3bPlan ? uniqueFC.find((fc) => fc.jenisMenu.startsWith("3B")) : undefined) ||
              uniqueFC.find((fc) => fc.jenisMenu === "Basah") ||
              uniqueFC[0];

            // Fallback to Food Cost matching this plan/date if Master Menu dishes are empty
            if ((comps.length === 0 || !cName) && fcMatch) {
              if (!cName && fcMatch.namaMenu?.trim()) cName = fcMatch.namaMenu.trim();
              if (comps.length === 0) {
                if (fcMatch.namaMenu?.trim()) {
                  comps = fcMatch.namaMenu
                    .split(/\+|,/)
                    .map((s) => s.trim())
                    .filter(Boolean);
                } else {
                  comps = (fcMatch.porsiBesarBahan || fcMatch.porsiKecilBahan || [])
                    .map((b) => (b.nama || "").trim())
                    .filter((n) => n && n.toLowerCase() !== "ketik bahan...")
                    .slice(0, 6);
                  if (!cName && comps.length > 0) cName = comps.join(", ");
                }
                comps.forEach((cn) => {
                  if (isFruitSop(cn)) fruits.push(cn.toLowerCase());
                  else dishesNoFruit.push(cn);
                });
              }
            }

            const cleanOrEmpty = (val?: string) => {
              const s = (val || "").trim();
              return s && s !== "-" ? s : "";
            };
            const karbohidrat = cleanOrEmpty(dItem?.karbohidrat) || cleanOrEmpty(dishesNoFruit[0]);
            const laukUtama = cleanOrEmpty(dItem?.laukHewani) || cleanOrEmpty(dishesNoFruit[1]);
            const laukPendamping = cleanOrEmpty(dItem?.laukNabati) || cleanOrEmpty(dishesNoFruit[2]);
            const sayur = cleanOrEmpty(dItem?.sayur) || cleanOrEmpty(dishesNoFruit[3]);
            const buah = cleanOrEmpty(dItem?.buah) || comps.find((d) => isFruitSop(d)) || "";
            const susu = cleanOrEmpty(dItem?.susu) || "";

            const planDateIds = getPlanSasaranIdsForDate(p, resolvedDates, dayNum);
            const isKecil =
              isMpPlan ||
              /kecil|paud|tk\b|sd\s*1\s*[-–]\s*3|balita/i.test(`${p.title || ""} ${p.dietType || ""}`) ||
              (planDateIds.length > 0 &&
                planDateIds.every((id) =>
                  /^(tk_paud|sd_1_3|balita|anak_balita|alergi_tk|alergi_sd_1_3|alergi_balita)/.test(id)
                ));

            const hasAnyMenuDish = Boolean(
              karbohidrat || laukUtama || laukPendamping || sayur || buah || susu || cName
            );

            const gramasi = resolvePlanDayGramasiFromFoodCost({
              fcMatch,
              tkpiMap,
              plan: p,
              isKecil,
              hasAnyMenuDish,
            });

            let pmCount = 0;
            if (Array.isArray(dayPM.sasaran) && dayPM.sasaran.length > 0) {
              const planIdSet = new Set(planDateIds);
              dayPM.sasaran.forEach((c) => {
                const canonical = isAlgPlan ? `alergi_${c.id}` : c.id;
                if (planIdSet.has(c.id) || planIdSet.has(canonical)) {
                  pmCount += isAlgPlan
                    ? (c.alergiKecil || 0) + (c.alergiBesar || 0)
                    : (c.porsiKecil || 0) + (c.porsiBesar || 0);
                }
              });
              if (pmCount === 0 && normMenuPlans.length === 1) {
                dayPM.sasaran.forEach((c) => {
                  pmCount += isAlgPlan
                    ? (c.alergiKecil || 0) + (c.alergiBesar || 0)
                    : (c.porsiKecil || 0) + (c.porsiBesar || 0);
                });
              }
            }

            return {
              id: p.id,
              title: p.title || "Paket Menu",
              dietType: p.dietType,
              menuName: cName,
              hariKe: hariKePlan,
              components: comps,
              dishesNoFruit,
              fruits,
              karbohidrat,
              laukUtama,
              laukPendamping,
              sayur,
              buah,
              susu,
              pmCount,
              ...gramasi,
            };
          })
        : [
            {
              id: "default",
              title: "Menu Utama",
              menuName: allMenus[0]?.namaMenu,
              hariKe: dayNum,
              components: allMenus[0]
                ? [
                    allMenus[0].karbohidrat,
                    allMenus[0].laukHewani,
                    allMenus[0].laukNabati,
                    allMenus[0].sayur,
                    allMenus[0].buah,
                    allMenus[0].susu,
                  ]
                    .map((v) => (v || "").trim())
                    .filter(Boolean)
                : [],
              dishesNoFruit: allMenus[0]
                ? [
                    allMenus[0].karbohidrat,
                    allMenus[0].laukHewani,
                    allMenus[0].laukNabati,
                    allMenus[0].sayur,
                    allMenus[0].susu,
                  ]
                    .map((v) => (v || "").trim())
                    .filter((v) => Boolean(v) && !isFruitSop(v))
                : [],
              fruits: allMenus[0]?.buah ? [allMenus[0].buah.trim().toLowerCase()] : [],
              karbohidrat: allMenus[0]?.karbohidrat || "",
              laukUtama: allMenus[0]?.laukHewani || "",
              laukPendamping: allMenus[0]?.laukNabati || "",
              sayur: allMenus[0]?.sayur || "",
              buah: allMenus[0]?.buah || "",
              susu: allMenus[0]?.susu || "",
              pmCount: (dayPM.sasaran || []).reduce(
                (sum, s) =>
                  sum +
                  (Number(s.porsiKecil) || 0) +
                  (Number(s.porsiBesar) || 0) +
                  (Number(s.alergiKecil) || 0) +
                  (Number(s.alergiBesar) || 0),
                0
              ),
              gramasiKarbo: allMenus[0]?.karbohidrat ? 150 : 0,
              gramasiLaukUtama: allMenus[0]?.laukHewani ? 75 : 0,
              gramasiLaukPendamping: allMenus[0]?.laukNabati ? 50 : 0,
              gramasiSayur: allMenus[0]?.sayur ? 75 : 0,
              gramasiBuah: allMenus[0]?.buah ? 100 : 0,
              hasFoodCostData: false,
            },
          ];

    const seenPlanIds = new Set(candidatePlans.map((p) => p.id));
    if (sopData) {
      [
        sopData.organoleptikByDate,
        sopData.sampelByDate,
        sopData.penyimpananByDate,
        sopData.suhuMasakByDate,
        sopData.suhuOmprengByDate,
        sopData.pemorsianByDate,
        sopData.pendinginanByDate,
      ].forEach((dict) => {
        if (!dict) return;
        Object.keys(dict).forEach((k) => {
          const suffix = `__${dateStr}`;
          if (k.endsWith(suffix)) {
            const pid = k.slice(0, -suffix.length);
            if (pid && !seenPlanIds.has(pid)) {
              seenPlanIds.add(pid);
              candidatePlans.push({
                id: pid,
                title: pid,
                hariKe: dayNum,
                components: [],
                dishesNoFruit: [],
                fruits: [],
                karbohidrat: "",
                laukUtama: "",
                laukPendamping: "",
                sayur: "",
                buah: "",
                susu: "",
                pmCount: 0,
                gramasiKarbo: 0,
                gramasiLaukUtama: 0,
                gramasiLaukPendamping: 0,
                gramasiSayur: 0,
                gramasiBuah: 0,
                hasFoodCostData: false,
              });
            }
          }
        });
      });
    }

    candidatePlans.forEach((plan, pIdx) => {
      const sKey = `${plan.id}__${dateStr}`;
      const org =
        sopData?.organoleptikByDate?.[sKey] ??
        (pIdx === 0 ? sopData?.organoleptikByDate?.[dateStr] : undefined);
      const smp =
        sopData?.sampelByDate?.[sKey] ??
        (pIdx === 0 ? sopData?.sampelByDate?.[dateStr] : undefined);
      const pny =
        sopData?.penyimpananByDate?.[sKey] ??
        (pIdx === 0 ? sopData?.penyimpananByDate?.[dateStr] : undefined);
      const smk =
        sopData?.suhuMasakByDate?.[sKey] ??
        (pIdx === 0 ? sopData?.suhuMasakByDate?.[dateStr] : undefined);
      const som =
        sopData?.suhuOmprengByDate?.[sKey] ??
        (pIdx === 0 ? sopData?.suhuOmprengByDate?.[dateStr] : undefined);
      const pem =
        sopData?.pemorsianByDate?.[sKey] ??
        (pIdx === 0 ? sopData?.pemorsianByDate?.[dateStr] : undefined);
      const pend =
        sopData?.pendinginanByDate?.[sKey] ??
        (pIdx === 0 ? sopData?.pendinginanByDate?.[dateStr] : undefined);

      const hasAnyMenuOrSaved =
        Boolean(org || smp || pny || smk || som || pem || pend) ||
        plan.components.length > 0 ||
        Boolean(plan.menuName?.trim());

      if (hasAnyMenuOrSaved) {
        const autoOrgRows = plan.components.map((dishName) => ({
          namaHidangan: dishName,
          rasa: org?.blanko ? "" : "5",
          warna: org?.blanko ? "" : "5",
          aroma: org?.blanko ? "" : "5",
          tekstur: org?.blanko ? "" : "5",
          waktuUji: org?.blanko ? "" : "Sebelum Pengantaran",
          ket: org?.blanko ? "" : "Sangat Baik",
        }));

        let dishes: ArchiveSopDaySummary["organoleptikDishes"] = autoOrgRows;
        if (org?.rows && org.rows.length > 0) {
          const targetLen = org.customRows
            ? org.rows.length
            : Math.max(org.rows.length, autoOrgRows.length);
          dishes = Array.from({ length: targetLen }, (_, rIdx) => {
            const sr = org.rows[rIdx];
            const ar = autoOrgRows[rIdx];
            if (!sr) return ar || { namaHidangan: "", rasa: "5", warna: "5", aroma: "5", tekstur: "5", waktuUji: "Sebelum Pengantaran", ket: "Sangat Baik" };
            if (sr.manual) {
              return {
                namaHidangan: sr.namaHidangan || ar?.namaHidangan || "",
                rasa: sr.rasa ?? "",
                warna: sr.warna ?? "",
                aroma: sr.aroma ?? "",
                tekstur: sr.tekstur ?? "",
                waktuUji: sr.waktuUji ?? "",
                ket: sr.ket ?? "",
              };
            }
            const hasScore = Boolean(sr.rasa?.trim() || sr.warna?.trim() || sr.aroma?.trim() || sr.tekstur?.trim() || sr.waktuUji?.trim() || sr.ket?.trim());
            return {
              namaHidangan: sr.namaHidangan || ar?.namaHidangan || "",
              rasa: hasScore ? sr.rasa ?? "" : ar?.rasa || "5",
              warna: hasScore ? sr.warna ?? "" : ar?.warna || "5",
              aroma: hasScore ? sr.aroma ?? "" : ar?.aroma || "5",
              tekstur: hasScore ? sr.tekstur ?? "" : ar?.tekstur || "5",
              waktuUji: hasScore ? sr.waktuUji ?? "" : ar?.waktuUji || "Sebelum Pengantaran",
              ket: hasScore ? sr.ket ?? "" : ar?.ket || "Sangat Baik",
            };
          }).filter((d) => d.namaHidangan.trim() !== "");
        }

        const fallbackMenu = plan.menuName || allMenus[0]?.namaMenu || "-";
        const defaultTeam = defaultTeams[(dayIdx + pIdx) % defaultTeams.length];
        const defaultTeamStr = defaultTeam
          ? defaultTeam.members
              .map((m) => m.trim())
              .filter(Boolean)
              .map((m, mi) => `${mi + 1}. ${m}`)
              .join("\n")
          : "-";

        const extraKloters = smp?.extraKloter || [];
        const allKloters = [
          {
            pengantaran: smp?.pengantaran || "Ke - 1",
            namaPetugas: smp?.namaPetugas ?? defaultTeamStr,
            namaMakanan: smp?.namaMakanan ?? fallbackMenu,
            parafChecked: smp?.parafChecked ?? false,
          },
          ...extraKloters,
        ];
        const hasMultiKloter = extraKloters.length > 0;

        const orgKes =
          org?.blanko || org?.manualKesimpulan
            ? org?.kesimpulan ?? "belum"
            : org?.kesimpulan && org.kesimpulan !== "belum"
            ? org.kesimpulan
            : "aman";

        const codeDateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
        const autoKode = codeDateMatch
          ? `SM-${codeDateMatch[3]}${codeDateMatch[2]}${codeDateMatch[1].slice(-2)}${fallbackMenu && fallbackMenu !== "-" ? ` · ${fallbackMenu}` : ""}`
          : `SM-${dateStr}`;
        const autoKeluarDate = addDaysSop(dateStr, retentionDays);

        const buildSuhuDishes = (kind: "suhu_masak" | "suhu_ompreng", saved?: { rows?: any[]; customRows?: boolean }) => {
          const baseLen = Math.max(plan.components.length, saved?.rows?.length || 0);
          const count = saved?.customRows ? (saved.rows?.length || 0) : baseLen;
          const out: Array<{ namaMakanan: string; suhuC: string }> = [];
          for (let di = 0; di < count; di++) {
            const sr = saved?.rows?.[di];
            const autoName = plan.components[di] || "";
            if (sr?.manual) {
              const nm = (sr.namaMakanan || autoName).trim();
              if (nm) out.push({ namaMakanan: nm, suhuC: sr.suhu ?? "" });
            } else {
              const nm = (autoName || sr?.namaMakanan || "").trim();
              if (!nm) continue;
              const isFruit = plan.fruits.includes(nm.toLowerCase()) || isFruitSop(nm);
              const suhuC = isFruit ? "" : genAutoTempSop(kind, plan.id, dateStr, di, nm, suhuNonce);
              out.push({ namaMakanan: nm, suhuC });
            }
          }
          return out;
        };

        // Build Form 9F: Pemorsian rows
        const baseAutoPemRows = buildAutoPemorsianRowsHelper({
          planId: plan.id,
          dateStr,
          nonce: suhuNonce,
          karbohidrat: plan.karbohidrat,
          laukUtama: plan.laukUtama,
          laukPendamping: plan.laukPendamping,
          sayur: plan.sayur,
          buah: plan.buah,
          gramasiKarbo: plan.gramasiKarbo,
          gramasiLaukUtama: plan.gramasiLaukUtama,
          gramasiLaukPendamping: plan.gramasiLaukPendamping,
          gramasiSayur: plan.gramasiSayur,
          gramasiBuah: plan.gramasiBuah,
          hasFoodCostData: plan.hasFoodCostData,
        });
        let resolvedPemRows: SopPemorsianRow[];
        if (pem?.rows && pem.rows.length > 0) {
          if (pem.blanko) {
            resolvedPemRows = pem.rows;
          } else {
            const targetPemLen = pem.customRows
              ? pem.rows.length
              : Math.max(pem.rows.length, baseAutoPemRows.length);
            resolvedPemRows = Array.from({ length: targetPemLen }, (_, rIdx) => {
              const sr = pem.rows?.[rIdx];
              const ar = baseAutoPemRows[rIdx];
              if (!sr) return ar || baseAutoPemRows[0];
              if (sr.manual) {
                const avg = sr.manualRataRata
                  ? sr.rataRata ?? ""
                  : sr.rataRata?.trim() ||
                    computePemorsianRataRata(sr.sampel1, sr.sampel2, sr.sampel3);
                return {
                  ...sr,
                  rataRata: avg,
                  keterangan: sr.manualKeterangan
                    ? sr.keterangan ?? ""
                    : sr.keterangan?.trim() || computePemorsianKeterangan(sr.standarGramasi, avg),
                };
              }
              return ar || sr;
            });
          }
        } else {
          resolvedPemRows = baseAutoPemRows;
        }
        const hasPopulatedPemRows = Boolean(
          pem?.blanko ||
            resolvedPemRows.some(
              (r) =>
                (r.standarGramasi && r.standarGramasi.trim() && r.standarGramasi !== "... gr") ||
                Boolean(r.sampel1?.trim() || r.sampel2?.trim() || r.sampel3?.trim() || r.rataRata?.trim())
            )
        );

        // Build Form 9G: Pendinginan rows
        const baseAutoPendRows = buildAutoPendinginanRowsHelper({
          planId: plan.id,
          dateStr,
          nonce: suhuNonce,
          pmCount: plan.pmCount,
          karbohidrat: plan.karbohidrat,
          laukUtama: plan.laukUtama,
          laukPendamping: plan.laukPendamping,
          sayur: plan.sayur,
          buah: plan.buah,
          susu: plan.susu,
          fullName: plan.menuName,
          dishes: plan.components,
          dishesNoFruit: plan.dishesNoFruit,
        });
        const hasMenuForPendDay = Boolean(
          plan.karbohidrat ||
            plan.laukUtama ||
            plan.laukPendamping ||
            plan.sayur ||
            plan.menuName?.trim() ||
            plan.dishesNoFruit.length > 0
        );
        let resolvedPendRows: SopPendinginanRow[];
        if (pend?.rows && pend.rows.length > 0) {
          if (pend.blanko) {
            resolvedPendRows = pend.rows;
          } else {
            const hasUserEdits = Boolean(pend.customRows || pend.rows.some((r) => r.manual));
            if (!hasUserEdits) {
              resolvedPendRows = baseAutoPendRows;
            } else {
              const catQtyMap = computePendinginanCategoryStageQtyMap(pend.rows, plan.pmCount);
              resolvedPendRows = pend.rows.map((sr, rIdx) => {
                const stageKey = (sr.tahap || "T01").trim().toUpperCase();
                const resolvedDish =
                  sr.manual && sr.namaMenuOlahan !== undefined
                    ? sr.namaMenuOlahan
                    : hasMenuForPendDay
                    ? sr.namaMenuOlahan?.trim() ||
                      resolvePendinginanDishByCategory({
                        jenisMenu: sr.jenisMenu || "",
                        karbohidrat: plan.karbohidrat,
                        laukUtama: plan.laukUtama,
                        laukPendamping: plan.laukPendamping,
                        sayur: plan.sayur,
                        buah: plan.buah,
                        susu: plan.susu,
                        fullName: plan.menuName,
                        dishes: plan.components,
                        dishesNoFruit: plan.dishesNoFruit,
                      })
                    : sr.namaMenuOlahan?.trim() || "";
                const autoCatQty =
                  hasMenuForPendDay && resolvedDish
                    ? lookupPendinginanCategoryStageQty(catQtyMap, sr.jenisMenu || "", stageKey)
                    : "";
                if (!sr.manual) {
                  const ar = baseAutoPendRows[rIdx];
                  if (!ar) return sr;
                  return {
                    ...ar,
                    jumlahProduksi: autoCatQty || ar.jumlahProduksi,
                  };
                }
                const resolvedQty = sr.manualQty
                  ? sr.jumlahProduksi ?? ""
                  : sr.jumlahProduksi?.trim() || autoCatQty;
                const hasAnyTimingTemp = Boolean(
                  sr.mulaiPukul?.trim() ||
                    sr.mulaiSuhu?.trim() ||
                    sr.selesaiPukul?.trim() ||
                    sr.selesaiSuhu?.trim()
                );
                if (!sr.manualTiming && !hasAnyTimingTemp && resolvedDish) {
                  const metrics = generateCoolingStageMetrics(
                    plan.id,
                    dateStr,
                    parsePendinginanStageIdx(stageKey),
                    getPendinginanDishSlotIdx(sr.jenisMenu || "") + rIdx,
                    resolvedDish,
                    suhuNonce,
                    sr.jenisMenu || ""
                  );
                  return {
                    ...sr,
                    namaMenuOlahan: resolvedDish,
                    jumlahProduksi: resolvedQty,
                    mulaiPukul: metrics.mulaiPukul,
                    mulaiSuhu: metrics.mulaiSuhu,
                    selesaiPukul: metrics.selesaiPukul,
                    selesaiSuhu: metrics.selesaiSuhu,
                    durasiMenit: metrics.durasiMenit,
                    suhuRuang: sr.suhuRuang?.trim() || metrics.suhuRuang,
                    keterangan: sr.keterangan?.trim() || metrics.keterangan,
                  };
                }
                return {
                  ...sr,
                  namaMenuOlahan: resolvedDish,
                  jumlahProduksi: resolvedQty,
                };
              });
            }
          }
        } else {
          resolvedPendRows = baseAutoPendRows;
        }
        const hasPopulatedPendRows = Boolean(
          pend?.blanko ||
            resolvedPendRows.some((r) =>
              Boolean(
                r.namaMenuOlahan?.trim() ||
                  r.mulaiPukul?.trim() ||
                  r.mulaiSuhu?.trim() ||
                  r.selesaiPukul?.trim() ||
                  r.selesaiSuhu?.trim()
              )
            )
        );

        const defaultLokasi = [profile?.namaLembaga, profile?.alamat]
          .map((x) => (x || "").trim())
          .filter(Boolean)
          .join(" / ");
        const defaultSiklus =
          plan.menuName && plan.menuName !== "-"
            ? `Hari Ke-${plan.hariKe}: ${plan.menuName}`
            : `Hari Ke-${plan.hariKe}`;

        const masukTgl = pny?.masukTanggal || formatShortSop(dateStr);
        const masukJm = pny?.masukJam || defaultJamMasuk;
        const keluarTgl = pny?.keluarTanggal || formatShortSop(autoKeluarDate);
        const keluarJm = pny?.keluarJam || defaultJamKeluar;

        sopRecords.push({
          dateStr,
          planTitle: plan.title || "Paket Menu",
          organoleptikLampiran: org?.lampiranLabel,
          organoleptikKelompokSasaran: org?.kelompokSasaranLabel,
          organoleptikTanggalLabel: org?.tanggalLabel,
          organoleptikPemeriksa:
            org?.namaPemeriksa || sopData?.organoleptikMeta?.namaPemeriksa || profile?.namaAhliGizi || "-",
          organoleptikWaktu:
            [org?.waktuJam || sopData?.organoleptikMeta?.waktuDefault || "07:00", org?.zonaWaktu || sopData?.organoleptikMeta?.zonaWaktu || "WITA"]
              .filter(Boolean)
              .join(" ") || "-",
          organoleptikTempat:
            org?.tempatPemeriksaan || sopData?.organoleptikMeta?.tempatPemeriksaan || profile?.namaLembaga || "-",
          organoleptikNamaTempat:
            org?.namaTempatPemeriksa || sopData?.organoleptikMeta?.namaTempatPemeriksa || "Ruang Ahli Gizi",
          organoleptikKesimpulan:
            orgKes === "aman"
              ? "Aman dikonsumsi"
              : orgKes === "tidak_aman"
              ? "Tidak Aman dikonsumsi"
              : "Belum Disimpulkan",
          organoleptikDishes: dishes,
          sampelPetugas: hasMultiKloter
            ? allKloters
                .map((k, kIdx) => `Kloter ${kIdx + 1}: ${(k.namaPetugas || "-").replace(/\n/g, ", ")}`)
                .join(" | ")
            : allKloters[0]?.namaPetugas || "-",
          sampelPengantaran: hasMultiKloter
            ? allKloters
                .map((k, kIdx) => `Kloter ${kIdx + 1}: ${k.pengantaran || "-"}`)
                .join(" | ")
            : allKloters[0]?.pengantaran || "Ke - 1",
          sampelMakanan: hasMultiKloter
            ? allKloters
                .map((k, kIdx) => `Kloter ${kIdx + 1}: ${k.namaMakanan || fallbackMenu}`)
                .join(" | ")
            : allKloters[0]?.namaMakanan || fallbackMenu,
          sampelParaf: hasMultiKloter
            ? allKloters.every((k) => Boolean(k.parafChecked))
            : Boolean(allKloters[0]?.parafChecked),
          sampelKloters: allKloters.map((k, kIdx) => ({
            pengantaran: k.pengantaran || `Ke - ${kIdx + 1}`,
            namaPetugas: k.namaPetugas || "-",
            namaMakanan: k.namaMakanan || fallbackMenu,
            paraf: Boolean(k.parafChecked),
          })),
          penyimpananKode: pny?.kodeIdentitas || autoKode,
          penyimpananJumlah: pny?.jumlahSampel || defaultJumlahSampel,
          penyimpananKondisi: pny?.kondisi === "NOK" ? "NOK" : "OK",
          penyimpananMasukTanggal: masukTgl,
          penyimpananMasukJam: masukJm,
          penyimpananKeluarTanggal: keluarTgl,
          penyimpananKeluarJam: keluarJm,
          penyimpananMasuk: [masukTgl, masukJm].filter(Boolean).join(" ") || "-",
          penyimpananKeluar: [keluarTgl, keluarJm].filter(Boolean).join(" ") || "-",
          suhuMasakDishes: buildSuhuDishes("suhu_masak", smk),
          suhuMasakParaf: smk?.parafChecked ?? defaultSuhuParaf,
          suhuOmprengDishes: buildSuhuDishes("suhu_ompreng", som),
          suhuOmprengParaf: som?.parafChecked ?? defaultSuhuParaf,
          pemorsianLampiran: pem?.lampiranLabel,
          pemorsianKelompokSasaran: pem?.kelompokSasaranLabel,
          pemorsianTanggalLabel: pem?.tanggalLabel,
          pemorsianPemeriksaPrefix: pem?.pemeriksaPrefix,
          pemorsianNamaSppg: pem?.namaSppg || defaultLokasi || "-",
          pemorsianIdSppg: pem?.idSppg || profile?.idSPPG || "-",
          pemorsianSiklusMenu: pem?.siklusMenu || defaultSiklus,
          pemorsianPemeriksa: pem?.namaPemeriksa || profile?.namaAhliGizi || "-",
          pemorsianRows: hasPopulatedPemRows ? resolvedPemRows : [],
          pendinginanKelompokSasaran: pend?.kelompokSasaranLabel,
          pendinginanTanggalLabel: pend?.tanggalLabel,
          pendinginanNamaSppg: pend?.namaSppg || profile?.namaLembaga || "-",
          pendinginanPetugas: pend?.petugas || profile?.namaAhliGizi || "-",
          pendinginanVerifikator: pend?.verifikator || profile?.namaKepala || "-",
          pendinginanPmCount: plan.pmCount,
          pendinginanRows: hasPopulatedPendRows ? resolvedPendRows : [],
        });
      }
    });
  }

  const firstNonEmptyMenu =
    allMenus[0]?.namaMenu ||
    foodCosts.find((fc) => fc.namaMenu && fc.namaMenu.trim() !== "")?.namaMenu ||
    `Menu Hari Ke-${dayNum}`;

  return {
    id: `${sourcePrefix}_${dateStr}_day_${dayNum}`,
    monthKey,
    dateStr,
    hariKe: dayNum,
    sourceLabel,
    primaryMenuName: firstNonEmptyMenu,
    pm,
    pmUraian,
    menus: allMenus,
    nilaiGizi,
    foodCosts,
    notaItems,
    notaTotalBelanja,
    notaSheets,
    ikssRows,
    ikssPhotos,
    sopRecords,
  };
}

export function buildSevenFolderArchiveBundle(params: {
  profile: SPPGProfile;
  harianPM: HariPM[];
  masterMenu: MasterMenu;
  foodCostDays: FoodCostDay[];
  tkpiList: TKPIItem[];
  pmSettings: any;
  savedPeriods: any[];
  activeSekolahPM?: SekolahPM[];
  activeTigaBPM?: TigaBPM[];
  cekGiziItems?: any[];
  ikssData?: IkssDataState;
  ikssPhotos?: Record<string, string>;
  sopData?: SopDataState;
  docArchives?: SavedDocArchive[];
  bumbuPct?: number;
  userUid?: string | null;
}): SevenFolderArchiveBundle {
  const tkpiMap = createTkpiMap(params.tkpiList);
  const byDateKey = new Map<string, CompleteArchiveDayEntry>();
  const scopedUid = params.userUid || undefined;

  const processSource = (
    srcProfile: SPPGProfile,
    srcHarianPM: HariPM[],
    srcMenu: MasterMenu,
    srcFoodCost: FoodCostDay[],
    srcLabel: string,
    srcPrefix: string,
    srcSekolah: SekolahPM[],
    srcTigaB: TigaBPM[],
    useLocalOverrides: boolean
  ) => {
    const configuredDates = resolvePlannedDates(
      srcProfile?.periodeDates,
      srcMenu?.scheduleConfig
    );
    const normMenu = ensureMasterMenuPlans(srcMenu, configuredDates);
    const resolvedDates = resolvePlannedDates(
      srcProfile?.periodeDates,
      normMenu.scheduleConfig
    );

    const dayCount = Math.max(resolvedDates.length, 1);
    const fallbackMonth = normMenu.scheduleConfig?.calendarMonth || "2026-07";
    const coveredDates = new Set<string>();

    for (let i = 0; i < dayCount; i++) {
      const dayNum = i + 1;
      const rawDate = (resolvedDates[i] || "").trim();
      const fcDateMatch =
        srcFoodCost.find((d) => d.hariKe === dayNum && d.tanggal?.trim())?.tanggal?.trim() || "";
      const dateStr =
        rawDate ||
        fcDateMatch ||
        `${fallbackMonth}-${String(Math.min(dayNum, 28)).padStart(2, "0")}`;
      coveredDates.add(dateStr);

      const entry = buildOneDaySource({
        dayNum,
        dateStr,
        resolvedDates,
        sourceLabel: srcLabel,
        sourcePrefix: srcPrefix,
        harianPM: srcHarianPM,
        masterMenu: normMenu,
        normMenuPlans: normMenu.plans || [],
        foodCostDays: srcFoodCost,
        tkpiMap,
        pmSettings: params.pmSettings,
        fallbackSekolah: srcSekolah,
        fallbackTigaB: srcTigaB,
        ikssData: useLocalOverrides ? params.ikssData : undefined,
        ikssPhotos: useLocalOverrides ? params.ikssPhotos : undefined,
        sopData: useLocalOverrides ? params.sopData : undefined,
        useLocalNotaOverrides: useLocalOverrides,
        defaultBumbuPct: params.bumbuPct ?? 10,
        userUid: useLocalOverrides ? scopedUid : undefined,
        profile: srcProfile,
      });
      byDateKey.set(`${entry.dateStr}_${entry.hariKe}`, entry);
    }

    // Collect any extra ISO dates that have user-entered data (Food Cost, IKSS, SOP, Custom FC) outside planned resolvedDates
    if (useLocalOverrides) {
      const extraIsoDates = new Set<string>();
      const pushIso = (d?: string) => {
        const clean = String(d || "").trim();
        if (/^\d{4}-\d{2}-\d{2}$/.test(clean) && !coveredDates.has(clean)) {
          extraIsoDates.add(clean);
        }
      };
      srcFoodCost.forEach((fc) => pushIso(fc.tanggal));
      const sopRef = params.sopData;
      if (sopRef) {
        [
          sopRef.organoleptikByDate,
          sopRef.sampelByDate,
          sopRef.penyimpananByDate,
          sopRef.suhuMasakByDate,
          sopRef.suhuOmprengByDate,
        ].forEach((bucket) => {
          if (!bucket || typeof bucket !== "object") return;
          Object.keys(bucket).forEach((k) => {
            const isoPart = k.split("__")[0];
            pushIso(isoPart);
          });
        });
      }
      const ikssRef = params.ikssData;
      if (ikssRef) {
        Object.values(ikssRef.dayOverrides || {}).forEach((ov) => {
          pushIso(ov?.dateStr);
          pushIso(ov?.tanggal);
        });
        Object.values(ikssRef.dailyPosts || {}).forEach((post) => {
          pushIso(post?.dateStr);
        });
      }
      try {
        const rawCustomFc = readScopedWorkspaceStorage("sppg_custom_fc_tables_v1", scopedUid);
        if (rawCustomFc) {
          const parsedFc = JSON.parse(rawCustomFc);
          if (Array.isArray(parsedFc)) {
            parsedFc.forEach((t: any) => pushIso(t?.tanggal));
          }
        }
      } catch {}

      Array.from(extraIsoDates)
        .sort()
        .forEach((extraDate, eIdx) => {
          const fallbackIdx = dayCount + eIdx + 1;
          const entry = buildOneDaySource({
            dayNum: fallbackIdx,
            dateStr: extraDate,
            resolvedDates,
            sourceLabel: srcLabel,
            sourcePrefix: srcPrefix,
            harianPM: srcHarianPM,
            masterMenu: normMenu,
            normMenuPlans: normMenu.plans || [],
            foodCostDays: srcFoodCost,
            tkpiMap,
            pmSettings: params.pmSettings,
            fallbackSekolah: srcSekolah,
            fallbackTigaB: srcTigaB,
            ikssData: params.ikssData,
            ikssPhotos: params.ikssPhotos,
            sopData: params.sopData,
            useLocalNotaOverrides: true,
            defaultBumbuPct: params.bumbuPct ?? 10,
            userUid: scopedUid,
            profile: srcProfile,
          });
          byDateKey.set(`${entry.dateStr}_${entry.hariKe}`, entry);
        });
    }
  };

  (params.savedPeriods || []).forEach((period: any) => {
    if (!period || !period.profile) return;
    processSource(
      period.profile,
      period.harianPM || [],
      period.masterMenu || params.masterMenu,
      period.foodCostDays || [],
      period.namaPeriode || "Arsip Periode Tersimpan",
      period.id || "saved",
      period.sekolahPM || [],
      period.tigaBPM || [],
      false
    );
  });

  processSource(
    params.profile,
    params.harianPM,
    params.masterMenu,
    params.foodCostDays,
    "Perencanaan Aktif",
    "active",
    params.activeSekolahPM || [],
    params.activeTigaBPM || [],
    true
  );

  const days = Array.from(byDateKey.values()).sort((a, b) => {
    const cmp = a.dateStr.localeCompare(b.dateStr);
    return cmp !== 0 ? cmp : a.hariKe - b.hariKe;
  });

  // Cek Gizi Sandbox grouped by namaMenu
  const cekGiziGrouped = new Map<
    string,
    {
      namaMenu: string;
      bahanCount: number;
      beratTotal: number;
      energi: number;
      protein: number;
      lemak: number;
      kh: number;
      serat: number;
    }
  >();

  (params.cekGiziItems || []).forEach((item: any) => {
    const tk = item.tkpiId ? tkpiMap.get(item.tkpiId) : undefined;
    const menuName = (item.namaMenu || "Menu Cek Gizi").trim() || "Menu Cek Gizi";
    const berat = Number(item.berat) || 0;
    const bdd = tk?.bdd ? tk.bdd / 100 : 1;
    const factor = (berat * bdd) / 100;
    const cur = cekGiziGrouped.get(menuName) || {
      namaMenu: menuName,
      bahanCount: 0,
      beratTotal: 0,
      energi: 0,
      protein: 0,
      lemak: 0,
      kh: 0,
      serat: 0,
    };
    cur.bahanCount += 1;
    cur.beratTotal += berat;
    if (tk) {
      cur.energi += (Number(tk.energi) || 0) * factor;
      cur.protein += (Number(tk.protein) || 0) * factor;
      cur.lemak += (Number(tk.lemak) || 0) * factor;
      cur.kh += (Number(tk.kh) || 0) * factor;
      cur.serat += (Number(tk.serat) || 0) * factor;
    }
    cekGiziGrouped.set(menuName, cur);
  });

  const savedIkssArchives = (params.docArchives || []).filter(
    (a) => a.source === "ikss" && (Array.isArray(a.worksheets) && a.worksheets.length > 0)
  );
  const savedSopArchives = (params.docArchives || []).filter(
    (a) => a.source === "sop" && (Array.isArray(a.worksheets) && a.worksheets.length > 0)
  );

  return {
    days,
    cekGiziRows: Array.from(cekGiziGrouped.values()),
    savedIkssArchives,
    savedSopArchives,
  };
}

// =========================================================================
// DASHBOARD PRECISION TABLE DATA & UNIFIED GOOGLE DOCS EXTRACTION
// =========================================================================

export interface DashboardExportRow {
  dayNum: number;
  dateStr: string;
  menuName: string;
  totalPM: number;
  pmBesar: number;
  pmKecil: number;
  pmAlergi: number;
  beratBersih: number;
  energi: number;
  protein: number;
  lemak: number;
  kh: number;
  serat: number;
  costKecil: number;
  costBesar: number;
  rabHarian: number;
  statusAnggaran: "UNDER BUDGET" | "OVER BUDGET" | "N/A";
}

export function buildDashboardExportRows(params: {
  filteredDays: CompleteArchiveDayEntry[];
  pmSettings?: any;
}): DashboardExportRow[] {
  const { filteredDays, pmSettings } = params;
  const targetBesar = Number(pmSettings?.porsiBesarHarga) || 10000;
  const targetKecil = Number(pmSettings?.porsiKecilHarga) || 8000;

  return filteredDays.map((day) => {
    const besarNg = day.nilaiGizi.find((ng) => ng.porsi === "Porsi Besar") || day.nilaiGizi[0];
    const kecilNg = day.nilaiGizi.find((ng) => ng.porsi === "Porsi Kecil");
    const beratBersih = day.foodCosts.reduce((sum, fc) => {
      const items = fc.bahanBesar.length > 0 ? fc.bahanBesar : fc.bahanKecil;
      return sum + items.reduce((s, it) => s + (Number(it.beratBB) || 0), 0);
    }, 0);

    const validBesarCosts = day.foodCosts.map((f) => f.costPerPorsiBesar).filter((v) => v > 0);
    const validKecilCosts = day.foodCosts.map((f) => f.costPerPorsiKecil).filter((v) => v > 0);
    const costBesar =
      validBesarCosts.length > 0
        ? validBesarCosts.reduce((a, b) => a + b, 0) / validBesarCosts.length
        : 0;
    const costKecil =
      validKecilCosts.length > 0
        ? validKecilCosts.reduce((a, b) => a + b, 0) / validKecilCosts.length
        : 0;

    const actualRab = day.foodCosts.reduce((s, f) => s + (f.actualTotal || 0), 0);
    const fallbackRab = day.pm.totalBesar * targetBesar + day.pm.totalKecil * targetKecil;
    const rabHarian = actualRab > 0 ? actualRab : fallbackRab;

    const isBesarOver = costBesar > 0 && costBesar > targetBesar;
    const isKecilOver = costKecil > 0 && costKecil > targetKecil;
    const isAnyValid = costBesar > 0 || costKecil > 0;
    const statusAnggaran: DashboardExportRow["statusAnggaran"] = !isAnyValid
      ? "N/A"
      : isBesarOver || isKecilOver
      ? "OVER BUDGET"
      : "UNDER BUDGET";

    return {
      dayNum: day.hariKe,
      dateStr: day.dateStr,
      menuName: day.primaryMenuName || `Menu Hari ${day.hariKe}`,
      totalPM: day.pm.totalPM,
      pmBesar: day.pm.totalBesar,
      pmKecil: day.pm.totalKecil,
      pmAlergi: day.pm.totalAlergi,
      beratBersih,
      energi: besarNg?.energi || kecilNg?.energi || 0,
      protein: besarNg?.protein || kecilNg?.protein || 0,
      lemak: besarNg?.lemak || kecilNg?.lemak || 0,
      kh: besarNg?.kh || kecilNg?.kh || 0,
      serat: besarNg?.serat || kecilNg?.serat || 0,
      costKecil,
      costBesar,
      rabHarian,
      statusAnggaran,
    };
  });
}

export type ArchivePaperOrientation = "portrait" | "landscape";

export function loadStoredHandbookCoverState(
  profile: SPPGProfile,
  userEmail?: string | null
): HandbookCoverState {
  const defaults = createDefaultHandbookCoverState(profile);
  const cleanEmail = (userEmail || "guest").trim().toLowerCase().replace(/[^a-z0-9._-]/g, "_");
  const storageKey = `sisper_handbook_cover_v2_${cleanEmail}`;
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(storageKey) : null;
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<HandbookCoverState>;
    return {
      ...defaults,
      ...parsed,
      institutionName:
        profile.namaLembaga?.trim() && (!parsed.institutionName || parsed.institutionName === "SPPG Aktif")
          ? profile.namaLembaga.trim()
          : parsed.institutionName || defaults.institutionName,
      preparedBy:
        (profile.namaAhliGizi?.trim() || profile.namaKepala?.trim()) &&
        (!parsed.preparedBy || parsed.preparedBy === "Tim Gizi & Operasional SPPG")
          ? profile.namaAhliGizi?.trim() || profile.namaKepala?.trim() || defaults.preparedBy
          : parsed.preparedBy || defaults.preparedBy,
      sections: {
        ...defaults.sections,
        ...(parsed.sections || {}),
      },
    };
  } catch {
    return defaults;
  }
}

const ARCHIVE_MONTHS_ID = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];
const ARCHIVE_ROMANS_ID = [
  "I",
  "II",
  "III",
  "IV",
  "V",
  "VI",
  "VII",
  "VIII",
  "IX",
  "X",
  "XI",
  "XII",
];

export function normalizeDateRange(
  startDate?: string,
  endDate?: string
): { start: string; end: string } {
  const s = (startDate || "").trim();
  const e = (endDate || "").trim();
  if (s && e && s > e) {
    return { start: e, end: s };
  }
  return { start: s || e, end: e || s };
}

export function formatArchiveRangeLabel(startDate?: string, endDate?: string): string {
  const { start, end } = normalizeDateRange(startDate, endDate);
  if (!start && !end) return "Seluruh Periode";
  if (start === end) return formatIndonesianDate(start) || start;
  return `${formatIndonesianDate(start) || start} s/d ${formatIndonesianDate(end) || end}`;
}

export function formatCoverPeriodLabel(
  startDate?: string,
  endDate?: string,
  fallback = "Periode Aktif"
): string {
  const { start, end } = normalizeDateRange(startDate, endDate);
  if (!start && !end) return fallback || "Periode Aktif";

  const parseIsoParts = (iso: string) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    if (!m) return null;
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    if (month < 1 || month > 12) return null;
    return {
      year,
      month,
      day,
      dayStr: String(day).padStart(2, "0"),
      monthName: ARCHIVE_MONTHS_ID[month - 1],
    };
  };

  const pStart = parseIsoParts(start);
  const pEnd = parseIsoParts(end || start);
  if (!pStart || !pEnd) {
    return formatArchiveRangeLabel(start, end) || fallback;
  }

  if (start === end) {
    return `${pStart.dayStr} ${pStart.monthName} ${pStart.year}`;
  }

  if (pStart.year === pEnd.year && pStart.month === pEnd.month) {
    const lastDayOfMonth = new Date(pStart.year, pStart.month, 0).getDate();
    if (pStart.day === 1 && pEnd.day === lastDayOfMonth) {
      return `Bulan ${pStart.monthName} ${pStart.year}`;
    }
    return `${pStart.dayStr} s/d ${pEnd.dayStr} ${pStart.monthName} ${pStart.year}`;
  }

  if (pStart.year === pEnd.year) {
    return `${pStart.dayStr} ${pStart.monthName} s/d ${pEnd.dayStr} ${pEnd.monthName} ${pEnd.year}`;
  }

  return `${pStart.dayStr} ${pStart.monthName} ${pStart.year} s/d ${pEnd.dayStr} ${pEnd.monthName} ${pEnd.year}`;
}

export function resolveSopPeriodMeta(
  startDate?: string,
  endDate?: string,
  rowDates?: Array<string | undefined>
): {
  monthName: string;
  romanMonth: string;
  year: string;
  monthYearDisplay: string;
} {
  const validRowDates = (rowDates || [])
    .map((d) => String(d || "").trim())
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();
  const norm = normalizeDateRange(startDate, endDate);
  const effStart = norm.start || validRowDates[0] || "";
  const effEnd = norm.end || validRowDates[validRowDates.length - 1] || effStart;

  const parseYmd = (iso: string) => {
    const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(iso);
    if (!m) return null;
    const year = Number(m[1]);
    const month = Math.max(1, Math.min(12, Number(m[2])));
    const day = m[3] ? Number(m[3]) : undefined;
    return {
      year,
      month,
      day,
      dayStr: day !== undefined ? String(day).padStart(2, "0") : "",
      monthName: ARCHIVE_MONTHS_ID[month - 1],
      romanMonth: ARCHIVE_ROMANS_ID[month - 1],
    };
  };

  const pS = parseYmd(effStart);
  const pE = parseYmd(effEnd);
  if (!pS || !pE) {
    const now = new Date();
    const mIdx = now.getMonth();
    const yr = String(now.getFullYear());
    return {
      monthName: ARCHIVE_MONTHS_ID[mIdx],
      romanMonth: ARCHIVE_ROMANS_ID[mIdx],
      year: yr,
      monthYearDisplay: `${ARCHIVE_MONTHS_ID[mIdx]} ${yr}`,
    };
  }

  if (pS.year === pE.year && pS.month === pE.month) {
    const yr = String(pS.year);
    const lastDay = new Date(pS.year, pS.month, 0).getDate();
    if (effStart === effEnd && pS.dayStr) {
      return {
        monthName: `${pS.dayStr} ${pS.monthName}`,
        romanMonth: pS.romanMonth,
        year: yr,
        monthYearDisplay: `${pS.dayStr} ${pS.monthName} ${yr}`,
      };
    }
    if (pS.day === 1 && pE.day === lastDay) {
      return {
        monthName: pS.monthName,
        romanMonth: pS.romanMonth,
        year: yr,
        monthYearDisplay: `${pS.monthName} ${yr}`,
      };
    }
    if (pS.dayStr && pE.dayStr) {
      return {
        monthName: `${pS.dayStr} - ${pE.dayStr} ${pS.monthName}`,
        romanMonth: pS.romanMonth,
        year: yr,
        monthYearDisplay: `${pS.dayStr} - ${pE.dayStr} ${pS.monthName} ${yr}`,
      };
    }
    return {
      monthName: pS.monthName,
      romanMonth: pS.romanMonth,
      year: yr,
      monthYearDisplay: `${pS.monthName} ${yr}`,
    };
  }

  if (pS.year === pE.year) {
    const yr = String(pS.year);
    const rom = pS.romanMonth === pE.romanMonth ? pS.romanMonth : `${pS.romanMonth}-${pE.romanMonth}`;
    const span =
      pS.dayStr && pE.dayStr
        ? `${pS.dayStr} ${pS.monthName} - ${pE.dayStr} ${pE.monthName}`
        : `${pS.monthName} - ${pE.monthName}`;
    return {
      monthName: span,
      romanMonth: rom,
      year: yr,
      monthYearDisplay: `${span} ${yr}`,
    };
  }

  const spanFull = `${pS.dayStr ? pS.dayStr + " " : ""}${pS.monthName} ${pS.year} - ${
    pE.dayStr ? pE.dayStr + " " : ""
  }${pE.monthName} ${pE.year}`;
  return {
    monthName: spanFull,
    romanMonth: `${pS.romanMonth}-${pE.romanMonth}`,
    year: `${pS.year}/${pE.year}`,
    monthYearDisplay: spanFull,
  };
}

function extractIsoDatesFromText(text: string): string[] {
  const out: string[] = [];
  if (!text) return out;
  const isoMatches = text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g);
  for (const m of isoMatches) {
    out.push(`${m[1]}-${m[2]}-${m[3]}`);
  }
  const dmyMatches = text.matchAll(/\b(\d{2})\/(\d{2})\/(\d{4})\b/g);
  for (const m of dmyMatches) {
    out.push(`${m[3]}-${m[2]}-${m[1]}`);
  }
  const idMonthsRegex = new RegExp(
    `\\b(\\d{1,2})\\s+(${ARCHIVE_MONTHS_ID.join("|")})\\s+(\\d{4})\\b`,
    "gi"
  );
  for (const m of text.matchAll(idMonthsRegex)) {
    const mIdx = ARCHIVE_MONTHS_ID.findIndex(
      (mn) => mn.toLowerCase() === String(m[2]).toLowerCase()
    );
    if (mIdx >= 0) {
      out.push(`${m[3]}-${String(mIdx + 1).padStart(2, "0")}-${String(m[1]).padStart(2, "0")}`);
    }
  }
  return out;
}

export function filterSavedArchivesByDateRange(
  archives: SavedDocArchive[],
  startDate?: string,
  endDate?: string
): SavedDocArchive[] {
  const { start, end } = normalizeDateRange(startDate, endDate);
  if (!start && !end) return archives;
  return archives.filter((arch) => {
    const foundDates = new Set<string>();
    extractIsoDatesFromText(arch.periodeLabel || "").forEach((d) => foundDates.add(d));
    (arch.worksheets || []).forEach((ws: any) => {
      extractIsoDatesFromText(ws?.title || "").forEach((d) => foundDates.add(d));
      extractIsoDatesFromText(ws?.subtitle || "").forEach((d) => foundDates.add(d));
      (ws?.rows || []).forEach((row: any) => {
        if (Array.isArray(row)) {
          row.forEach((cell) => extractIsoDatesFromText(String(cell ?? "")).forEach((d) => foundDates.add(d)));
        }
      });
    });
    if (foundDates.size === 0) return true;
    return Array.from(foundDates).some(
      (d) => (!start || d >= start) && (!end || d <= end)
    );
  });
}

export function computeLiveHandbookStatsFromBundle(
  bundle: SevenFolderArchiveBundle,
  targetDays?: CompleteArchiveDayEntry[],
  dateRange?: { startDate?: string; endDate?: string }
): LiveHandbookCoverStats {
  const days = targetDays !== undefined ? targetDays : bundle.days;
  const cycleDaysCount = days.length;
  const menuPlansCount = days.reduce((s, d) => s + d.menus.length, 0);
  const foodCostCount = days.reduce((s, d) => s + d.foodCosts.length, 0);
  const filteredIkssArchives = dateRange
    ? filterSavedArchivesByDateRange(bundle.savedIkssArchives, dateRange.startDate, dateRange.endDate)
    : bundle.savedIkssArchives;
  const filteredSopArchives = dateRange
    ? filterSavedArchivesByDateRange(bundle.savedSopArchives, dateRange.startDate, dateRange.endDate)
    : bundle.savedSopArchives;
  const ikssArchiveCount = Math.max(
    filteredIkssArchives.length,
    days.reduce((s, d) => s + d.ikssRows.length, 0)
  );
  const sopRecordsCount =
    days.reduce((s, d) => s + d.sopRecords.length, 0) + filteredSopArchives.length;

  let pesertaDidikTotal = 0;
  let tigaBTotal = 0;
  const schoolUnits = new Set<string>();
  const tigaBUnits = new Set<string>();

  if (days.length > 0) {
    const sampleDay = days[0];
    sampleDay.pmUraian.forEach((u) => {
      if (u.tipeUnit === "tiga_b") {
        tigaBUnits.add(u.nama);
        tigaBTotal += u.porsiBesar + u.porsiKecil + u.alergiBesar + u.alergiKecil;
      } else if (u.tipeUnit === "sekolah" || u.tipeUnit === "tenaga") {
        schoolUnits.add(u.nama);
        pesertaDidikTotal += u.porsiBesar + u.porsiKecil + u.alergiBesar + u.alergiKecil;
      }
    });
    if (pesertaDidikTotal === 0 && sampleDay.pm.totalPM > 0) {
      pesertaDidikTotal = sampleDay.pm.totalPM;
    }
  }

  return {
    cycleDaysCount,
    menuPlansCount,
    foodCostCount,
    ikssArchiveCount,
    pesertaDidikTotal,
    pesertaDidikSchoolsCount: schoolUnits.size,
    tigaBTotal,
    tigaBVillagesCount: tigaBUnits.size,
    sopRecordsCount,
  };
}

export interface ExtractGoogleDocsParams {
  accessToken: string;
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
  organizationConfig?: {
    sppgName?: string;
    userEmail?: string;
    userRole?: string;
    shareWithEmail?: string;
    shareRole?: "reader" | "writer";
  };
}

export interface GoogleDocsExtractionResult {
  documentId: string;
  title: string;
  editUrl: string;
  printPreviewUrl: string;
  folderId: string;
  folderName: string;
  folderWebViewLink?: string;
  hierarchyPath?: string;
  orgFolderLink?: string;
  userFolderLink?: string;
  permissionResult?: {
    applied: boolean;
    targetEmail?: string;
    role?: "reader" | "writer";
    warning?: string;
  };
  paperSize?: "A4" | "F4";
  orientation?: ArchivePaperOrientation;
  includedSections: StandardizedFolderId[];
  dayCount: number;
  createdAt: string;
}

const esc = (val: unknown): string =>
  String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

export async function resolveLogoAsDataUri(src?: string): Promise<string> {
  if (!src || !src.trim()) return "";
  if (src.startsWith("data:image/")) return src;
  if (src.startsWith("/")) {
    try {
      const res = await fetch(src);
      if (!res.ok) return "";
      const blob = await res.blob();
      return await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(typeof reader.result === "string" ? reader.result : "");
        reader.onerror = () => resolve("");
        reader.readAsDataURL(blob);
      });
    } catch {
      return "";
    }
  }
  return src;
}

function buildKopHtmlBlock(params: {
  kopLines: [string, string, string, string];
  profile: SPPGProfile;
  leftLogoSrc: string;
  rightLogoSrc: string;
  kopConfig: UnifiedKopConfig;
}): string {
  const { kopLines, profile, leftLogoSrc, rightLogoSrc, kopConfig } = params;
  const showLeft = (kopConfig.linkLeftLogo ?? true) && Boolean(leftLogoSrc);
  const showRight = (kopConfig.linkRightLogo ?? true) && Boolean(rightLogoSrc);
  const leftW = Math.min(72, Math.max(40, kopConfig.leftLogoWidth || 56));
  const rightW = Math.min(72, Math.max(40, kopConfig.rightLogoWidth || 56));

  return `
    <table style="width: 100%; border-collapse: collapse; border: none; border-bottom: 2.5px solid #0f172a; margin-bottom: 10pt;">
      <tr>
        <td style="width: 75pt; text-align: center; vertical-align: middle; border: none; padding: 4pt;">
          ${showLeft ? `<img src="${esc(leftLogoSrc)}" width="${leftW}" style="max-width: ${leftW}px; height: auto;" />` : ""}
        </td>
        <td style="text-align: center; vertical-align: middle; border: none; padding: 4pt 6pt;">
          <div style="font-family: Arial, sans-serif; font-size: 12pt; font-weight: bold; color: #0f172a; text-transform: uppercase;">${esc(kopLines[0] || "BADAN GIZI NASIONAL")}</div>
          <div style="font-family: Arial, sans-serif; font-size: 10.5pt; font-weight: bold; color: #0f172a; text-transform: uppercase;">${esc(kopLines[1] || "SATUAN PELAYANAN PEMENUHAN GIZI")}</div>
          <div style="font-family: Arial, sans-serif; font-size: 11pt; font-weight: bold; color: #0f172a; text-transform: uppercase;">${esc(kopLines[2] || profile.namaLembaga || "SPPG")}</div>
          <div style="font-family: Arial, sans-serif; font-size: 8.5pt; font-style: italic; color: #475569; margin-top: 2pt;">${esc(kopLines[3] || profile.alamat || "")}</div>
        </td>
        <td style="width: 75pt; text-align: center; vertical-align: middle; border: none; padding: 4pt;">
          ${showRight ? `<img src="${esc(rightLogoSrc)}" width="${rightW}" style="max-width: ${rightW}px; height: auto;" />` : ""}
        </td>
      </tr>
    </table>
  `;
}

function buildSectionBanner(title: string, subtitle?: string): string {
  return `
    <div style="background-color: #112461; color: #ffffff; padding: 6pt 10pt; margin-top: 8pt; margin-bottom: 8pt; font-family: Arial, sans-serif;">
      <div style="font-size: 11pt; font-weight: bold; color: #ffffff;">${esc(title)}</div>
      ${subtitle ? `<div style="font-size: 8.5pt; color: #e2e8f0; margin-top: 2pt;">${esc(subtitle)}</div>` : ""}
    </div>
  `;
}

function buildSignatureBlockHtml(
  profile: SPPGProfile,
  docDateLabel: string,
  presetKey: SignatureDocPresetKey = "custom_profile"
): string {
  const resolved = resolvePresetSigners(profile, presetKey, docDateLabel);
  if (resolved.align === "none" || resolved.cols.length === 0) return "";

  const hasDateTop = resolved.cols.some((c) => Boolean(c.dateTopLine));
  const hasMiddle = resolved.cols.some((c) => Boolean(c.middleLine));

  const renderColInner = (c: (typeof resolved.cols)[number]) => `
    ${hasDateTop ? `<div style="min-height: 12pt;">${c.dateTopLine ? esc(c.dateTopLine) : "&nbsp;"}</div>` : ""}
    <div>${c.prefix ? esc(c.prefix) : "&nbsp;"}</div>
    ${hasMiddle ? `<div style="min-height: 11pt;">${c.middleLine ? esc(c.middleLine) : "&nbsp;"}</div>` : ""}
    <div style="font-weight: bold; margin-top: 2pt;">${esc(c.role)}</div>
    <div style="height: 38pt; display: flex; align-items: center; justify-content: center;">
      ${
        c.ttdImage
          ? `<img src="${esc(c.ttdImage)}" style="max-height: 36pt; max-width: 96pt; width: auto; height: auto;" />`
          : "&nbsp;"
      }
    </div>
    <div style="font-weight: bold; text-decoration: underline;">${esc(c.name || "(....................................)")}</div>
  `;

  if (resolved.align === "right_card") {
    return `
      <table style="width: 100%; border-collapse: collapse; border: none; margin-top: 14pt; margin-bottom: 6pt;">
        <tr>
          <td style="width: 55%; border: none;">&nbsp;</td>
          <td style="width: 45%; text-align: center; vertical-align: top; border: none; padding: 4pt; font-family: Arial, sans-serif; font-size: 8.5pt; color: #0f172a;">
            ${renderColInner(resolved.cols[0])}
          </td>
        </tr>
      </table>
    `;
  }

  const colPct = Math.floor(100 / resolved.cols.length);
  return `
    <table style="width: 100%; border-collapse: collapse; border: none; margin-top: 14pt; margin-bottom: 6pt;">
      <tr>
        ${resolved.cols
          .map(
            (c) => `
          <td style="width: ${colPct}%; text-align: center; vertical-align: top; border: none; padding: 4pt; font-family: Arial, sans-serif; font-size: 8.5pt; color: #0f172a;">
            ${renderColInner(c)}
          </td>
        `
          )
          .join("")}
      </tr>
    </table>
  `;
}

const TH_STYLE =
  "border: 1px solid #94a3b8; background-color: #e2e8f0; color: #0f172a; font-family: Arial, sans-serif; font-size: 8pt; font-weight: bold; padding: 4pt 5pt; text-align: left;";
const TD_STYLE =
  "border: 1px solid #cbd5e1; color: #1e293b; font-family: Arial, sans-serif; font-size: 8pt; padding: 3.5pt 5pt; vertical-align: top;";

function buildGoogleDocsFoodCost21ColHtml(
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
): string {
  const planningMode = fc.planningMode || "with_bumbu_10";
  const activeBumbuPct = fc.bumbuPct ?? 10;
  const headerPotong = fc.headerPotong || "Potong";
  const headerEkor = fc.headerEkor || "Ekor";
  const kriteria = (fc.kriteriaPm || tbl.label).toUpperCase();
  const menuName = fc.namaMenu || "-";
  const isOver = tbl.pmCount > 0 && tbl.costPerPorsi > tbl.targetPrice;

  const fcTh =
    "border: 1px solid #64748b; background-color: #92D050; color: #000000; font-family: Arial, sans-serif; font-size: 6.5pt; font-weight: bold; padding: 2.5pt 2pt; text-align: center; vertical-align: middle;";
  const fcThSub =
    "border: 1px solid #64748b; background-color: #D8E4BC; color: #000000; font-family: Arial, sans-serif; font-size: 6.2pt; font-weight: bold; padding: 2pt; text-align: center; vertical-align: middle;";
  const fcTd =
    "border: 1px solid #94a3b8; color: #0f172a; font-family: Arial, sans-serif; font-size: 6.5pt; padding: 2pt 2.5pt; text-align: center; vertical-align: middle;";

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
  const perPorsiColor = tbl.costPerPorsi > tbl.targetPrice ? "#FF0000" : "#00B050";

  const bodyRowsHtml =
    items.length === 0
      ? `<tr>
          <td style="${fcTd} background-color:#E2EFDA; font-weight:bold;">${esc(kriteria)}</td>
          <td style="${fcTd} background-color:#F2F2F2; font-weight:bold;">${esc(menuName)}</td>
          <td colspan="10" style="${fcTd} text-align:left; color:#64748b; font-style:italic;">Belum ada komponen bahan makanan yang diinput untuk kategori ini.</td>
          <td style="${fcTd} background-color:#FFF2CC; font-weight:bold;">${tbl.pmCount}</td>
          <td colspan="8" style="${fcTd} color:#64748b;">-</td>
        </tr>`
      : items
          .map((b, idx) => {
            const en = Number(b.energi) || 0;
            const pr = Number(b.protein) || 0;
            const lm = Number(b.lemak) || 0;
            const kh = Number(b.kh) || 0;
            const sr = Number(b.serat) || 0;
            const bdd = Number(b.bdd ?? 100);
            const bk = Number(b.beratKotor ?? b.beratBB);
            const gram = Number(b.totalKebutuhanGram ?? b.kebutuhanKg * 1000);
            const bufNum = typeof b.buah === "number" ? b.buah : Number(b.buah);

            return `<tr>
              ${
                idx === 0
                  ? `<td rowspan="${items.length}" style="${fcTd} background-color:#E2EFDA; font-weight:bold;">${esc(kriteria)}</td>
                     <td rowspan="${items.length}" style="${fcTd} background-color:#F2F2F2; font-weight:bold;">${esc(menuName)}</td>`
                  : ""
              }
              <td style="${fcTd} font-weight:bold;">${esc(b.nama || "-")}</td>
              <td style="${fcTd} font-weight:bold;">${b.beratBB ?? 0}</td>
              <td style="${fcTd}">${esc(b.urt || "-")}</td>
              <td style="${fcTd}">${en.toFixed(1)}</td>
              <td style="${fcTd}">${pr.toFixed(1)}</td>
              <td style="${fcTd}">${lm.toFixed(1)}</td>
              <td style="${fcTd}">${kh.toFixed(1)}</td>
              <td style="${fcTd}">${sr.toFixed(1)}</td>
              <td style="${fcTd}">${bdd}%</td>
              <td style="${fcTd} font-weight:bold;">${bk.toFixed(1)}</td>
              ${
                idx === 0
                  ? `<td rowspan="${items.length}" style="${fcTd} background-color:#FFF2CC; font-weight:bold;">${tbl.pmCount}</td>`
                  : ""
              }
              <td style="${fcTd}">${gram.toFixed(1)}</td>
              <td style="${fcTd} font-weight:bold;">${b.kebutuhanKg.toFixed(1)}</td>
              <td style="${fcTd}">${b.potong ? esc(String(b.potong)) : "-"}</td>
              <td style="${fcTd}">${b.ekor ? esc(String(b.ekor)) : "-"}</td>
              <td style="${fcTd}">${!isNaN(bufNum) && b.buah !== "" && b.buah !== undefined ? bufNum.toFixed(1) : "-"}</td>
              <td style="${fcTd} font-weight:bold;">${typeof b.jumlahBuffer === "number" && b.jumlahBuffer >= 0 ? b.jumlahBuffer.toFixed(1) : "-"}</td>
              <td style="${fcTd} text-align:right;">${esc(formatRupiah(b.hargaSatuan))}</td>
              <td style="${fcTd} text-align:right; font-weight:bold;">${esc(formatRupiah(b.hargaTotal))}</td>
            </tr>`;
          })
          .join("");

  return `
    <div style="font-size: 9pt; font-weight: bold; color: #112461; margin: 6pt 0 2pt 0;">${esc(subLabel)} (${esc(fc.jenisMenu)})</div>
    <div style="font-size: 7.5pt; color: ${isOver ? "#B91C1C" : "#334155"}; margin-bottom: 3pt;">
      Menu: <b>${esc(menuName)}</b> | Jumlah: <b>${tbl.pmCount} PM</b> | Plafon: <b>${esc(formatRupiah(tbl.targetPrice))}</b>/porsi | Aktual: <b>${esc(formatRupiah(Math.round(tbl.costPerPorsi)))}</b>/porsi${isOver ? " (OVER BUDGET)" : ""}${tbl.akgLabel ? ` | AKG: ${esc(tbl.akgLabel)}` : ""}
    </div>
    <table style="width:100%; border-collapse:collapse; margin-bottom:8pt;">
      <thead>
        <tr>
          <th rowspan="2" style="${fcTh}">KRITERIA PM</th>
          <th rowspan="2" style="${fcTh}">MENU</th>
          <th rowspan="2" style="${fcTh}">BAHAN MAKANAN</th>
          <th rowspan="2" style="${fcTh}">BERAT (BB)</th>
          <th rowspan="2" style="${fcTh}">URT</th>
          <th colspan="5" style="${fcTh} background-color:#76933C;">KOMPOSISI ZAT GIZI MAKANAN</th>
          <th rowspan="2" style="${fcTh}">BDD (%)</th>
          <th rowspan="2" style="${fcTh}">BK (g)</th>
          <th rowspan="2" style="${fcTh}">Jumlah Manfaat</th>
          <th rowspan="2" style="${fcTh}">Gram (g)</th>
          <th rowspan="2" style="${fcTh}">Kg (kg)</th>
          <th rowspan="2" style="${fcTh}">${esc(headerPotong)}</th>
          <th rowspan="2" style="${fcTh}">${esc(headerEkor)}</th>
          <th rowspan="2" style="${fcTh}">Buffer (${fc.bufferPct}%)</th>
          <th rowspan="2" style="${fcTh}">Jumlah+Buffer</th>
          <th rowspan="2" style="${fcTh}">Harga Satuan</th>
          <th rowspan="2" style="${fcTh}">Harga Total</th>
        </tr>
        <tr>
          <th style="${fcThSub}">ENERGI (Kal)</th>
          <th style="${fcThSub}">Protein (g)</th>
          <th style="${fcThSub}">LEMAK (g)</th>
          <th style="${fcThSub}">KH (g)</th>
          <th style="${fcThSub}">SERAT (g)</th>
        </tr>
      </thead>
      <tbody>
        ${bodyRowsHtml}
        <tr>
          <td colspan="5" style="${fcTd} background-color:#92D050; font-weight:bold;">KANDUNGAN GIZI</td>
          <td style="${fcTd} background-color:#92D050; font-weight:bold;">${sumEnergi.toFixed(1)}</td>
          <td style="${fcTd} background-color:#92D050; font-weight:bold;">${sumProtein.toFixed(1)}</td>
          <td style="${fcTd} background-color:#92D050; font-weight:bold;">${sumLemak.toFixed(1)}</td>
          <td style="${fcTd} background-color:#92D050; font-weight:bold;">${sumKH.toFixed(1)}</td>
          <td style="${fcTd} background-color:#92D050; font-weight:bold;">${sumSerat.toFixed(1)}</td>
          <td colspan="10" style="${fcTd} background-color:#BFBFBF; font-weight:bold; text-align:right;">JUMLAH</td>
          <td style="${fcTd} background-color:#BFBFBF; font-weight:bold; text-align:right;">${esc(formatRupiah(tbl.totalBahanCost))}</td>
        </tr>
        <tr>
          <td colspan="5" style="${fcTd} background-color:#92D050; font-weight:bold;">KEBUTUHAN RUJUKAN AKG ${esc(tbl.label)}</td>
          ${tTargets.map((tv) => `<td style="${fcTd} background-color:#92D050; font-weight:bold;">${tv > 0 ? tv.toFixed(1) : "-"}</td>`).join("")}
          ${
            planningMode === "all_ingredients"
              ? `<td colspan="10" style="${fcTd} background-color:#A9D08E; font-weight:bold; text-align:right;">HARGA PER PORSI</td>
                 <td style="${fcTd} background-color:${perPorsiColor}; font-weight:bold; text-align:right;">${esc(formatRupiah(tbl.costPerPorsi))}</td>`
              : `<td colspan="10" style="${fcTd} background-color:#FFFF00; font-weight:bold; text-align:right;">BUMBU ${activeBumbuPct}%</td>
                 <td style="${fcTd} background-color:#FFFF00; font-weight:bold; text-align:right;">${esc(formatRupiah(tbl.bumbuCost))}</td>`
          }
        </tr>
        <tr>
          <td colspan="5" style="${fcTd} background-color:#92D050; font-weight:bold;">KEBUTUHAN 90-110%</td>
          ${pcts
            .map((pv, i) => {
              const active = tTargets[i] > 0 && !isNaN(pv) && isFinite(pv);
              const isOk = active && pv >= 90 && pv <= 110;
              const bg = active ? (isOk ? "#00B050" : "#FF0000") : "#E2EFDA";
              return `<td style="${fcTd} background-color:${bg}; font-weight:bold;">${active ? `${pv.toFixed(0)}%` : "-"}</td>`;
            })
            .join("")}
          ${
            planningMode === "all_ingredients"
              ? `<td colspan="11" style="${fcTd} background-color:#F8FAFC;"></td>`
              : `<td colspan="10" style="${fcTd} background-color:#F8CBAD; font-weight:bold; text-align:right;">JUMLAH+BUMBU ${activeBumbuPct}%</td>
                 <td style="${fcTd} background-color:#F8CBAD; font-weight:bold; text-align:right;">${esc(formatRupiah(tbl.subtotalCost))}</td>`
          }
        </tr>
        ${
          planningMode === "with_bumbu_10"
            ? `<tr>
                <td colspan="10" style="${fcTd} background-color:#F8FAFC;"></td>
                <td colspan="10" style="${fcTd} background-color:#A9D08E; font-weight:bold; text-align:right;">HARGA PER PORSI</td>
                <td style="${fcTd} background-color:${perPorsiColor}; font-weight:bold; text-align:right;">${esc(formatRupiah(tbl.costPerPorsi))}</td>
              </tr>`
            : ""
        }
      </tbody>
    </table>
  `;
}

function buildUnifiedGoogleDocsHtml(params: {
  bundle: SevenFolderArchiveBundle;
  filteredDays: CompleteArchiveDayEntry[];
  orderedFolders: StandardizedFolderId[];
  startDate: string;
  endDate: string;
  profile: SPPGProfile;
  kopLines: [string, string, string, string];
  leftLogoSrc: string;
  rightLogoSrc: string;
  kopConfig: UnifiedKopConfig;
  paperSize: "A4" | "F4";
  orientation: ArchivePaperOrientation;
  includeDashboardSummary: boolean;
  pmSettings?: any;
  userEmail?: string;
  coverPosterDataUri?: string;
  coverState?: HandbookCoverState;
}): string {
  const {
    bundle,
    filteredDays,
    orderedFolders,
    startDate,
    endDate,
    profile,
    kopLines,
    leftLogoSrc,
    rightLogoSrc,
    kopConfig,
    paperSize,
    orientation,
    includeDashboardSummary,
    pmSettings,
    userEmail,
    coverPosterDataUri,
    coverState,
  } = params;

  const normRange = normalizeDateRange(startDate, endDate);
  const rangeLabel = formatArchiveRangeLabel(normRange.start, normRange.end);
  const scopedBundle: SevenFolderArchiveBundle = {
    ...bundle,
    savedIkssArchives: filterSavedArchivesByDateRange(
      bundle.savedIkssArchives,
      normRange.start,
      normRange.end
    ),
    savedSopArchives: filterSavedArchivesByDateRange(
      bundle.savedSopArchives,
      normRange.start,
      normRange.end
    ),
  };

  const kopHtml = buildKopHtmlBlock({ kopLines, profile, leftLogoSrc, rightLogoSrc, kopConfig });
  const parts: string[] = [];

  const cssPageSize =
    paperSize === "F4"
      ? orientation === "landscape"
        ? "330mm 215mm"
        : "215mm 330mm"
      : orientation === "landscape"
      ? "A4 landscape"
      : "A4 portrait";

  const fcLandscapeCssSize = paperSize === "F4" ? "330mm 215mm" : "A4 landscape";

  parts.push(`
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="UTF-8" />
      <style>
        @page { size: ${cssPageSize}; margin: 12mm 11mm; }
        @page foodcostLandscape { size: ${fcLandscapeCssSize}; margin: 10mm 9mm; }
        body { font-family: Arial, Helvetica, sans-serif; font-size: 9pt; color: #0f172a; margin: 0; padding: 0; }
        h2 { font-family: Arial, sans-serif; font-size: 11pt; color: #112461; margin: 10pt 0 4pt 0; }
        h3 { font-family: Arial, sans-serif; font-size: 9.5pt; color: #1e293b; margin: 8pt 0 3pt 0; }
        table { width: 100%; border-collapse: collapse; margin-bottom: 8pt; }
        thead { display: table-header-group; }
        tr { page-break-inside: avoid; break-inside: avoid; }
        .page-break { page-break-before: always; break-before: page; }
        .cover-poster-page { page-break-after: always; break-after: page; text-align: center; padding: 4pt 0; }
        .fc-landscape-page { page: foodcostLandscape; page-break-before: always; break-before: page; page-break-after: always; break-after: page; }
      </style>
    </head>
    <body>
  `);

  let hasEmittedFirstBlock = false;
  const pushPageBreak = () => {
    if (hasEmittedFirstBlock) {
      parts.push(`<div class="page-break"></div>`);
    }
    hasEmittedFirstBlock = true;
  };

  // Optional Dashboard Summary Page (only when toggled ON)
  if (includeDashboardSummary && filteredDays.length > 0) {
    hasEmittedFirstBlock = true;
    const dashRows = buildDashboardExportRows({ filteredDays, pmSettings });
    const totalPmAll = dashRows.reduce((s, r) => s + r.totalPM, 0);
    const totalRabAll = dashRows.reduce((s, r) => s + r.rabHarian, 0);

    parts.push(kopHtml);
    parts.push(
      buildSectionBanner(
        "RINGKASAN DASBOR — ANALISIS KANDUNGAN GIZI VS COST",
        `Periode: ${rangeLabel} • Total PM: ${totalPmAll.toLocaleString("id-ID")} Porsi • Estimasi RAB: ${formatRupiah(totalRabAll)}`
      )
    );
    parts.push(`
      <table>
        <thead>
          <tr>
            <th style="${TH_STYLE} width: 5%; text-align:center;">Hari</th>
            <th style="${TH_STYLE} width: 11%;">Tanggal</th>
            <th style="${TH_STYLE} width: 18%;">Nama Menu</th>
            <th style="${TH_STYLE} width: 7%; text-align:right;">BB (g)</th>
            <th style="${TH_STYLE} width: 7%; text-align:right;">Energi</th>
            <th style="${TH_STYLE} width: 6%; text-align:right;">Prot</th>
            <th style="${TH_STYLE} width: 6%; text-align:right;">Lemak</th>
            <th style="${TH_STYLE} width: 6%; text-align:right;">KH</th>
            <th style="${TH_STYLE} width: 6%; text-align:right;">Serat</th>
            <th style="${TH_STYLE} width: 9%; text-align:right;">Porsi Kecil</th>
            <th style="${TH_STYLE} width: 9%; text-align:right;">Porsi Besar</th>
            <th style="${TH_STYLE} width: 10%; text-align:right;">RAB Harian</th>
            <th style="${TH_STYLE} width: 10%; text-align:center;">Status</th>
          </tr>
        </thead>
        <tbody>
          ${dashRows
            .map((r, idx) => {
              const statusBg =
                r.statusAnggaran === "OVER BUDGET"
                  ? "background-color:#fef2f2; color:#b91c1c; font-weight:bold;"
                  : r.statusAnggaran === "UNDER BUDGET"
                  ? "background-color:#ecfdf5; color:#047857; font-weight:bold;"
                  : "color:#64748b;";
              return `
                <tr style="${idx % 2 === 1 ? "background-color:#f8fafc;" : ""}">
                  <td style="${TD_STYLE} text-align:center; font-weight:bold;">H-${r.dayNum}</td>
                  <td style="${TD_STYLE}">${esc(formatIndonesianDate(r.dateStr) || r.dateStr)}</td>
                  <td style="${TD_STYLE} font-weight:bold;">${esc(r.menuName)}</td>
                  <td style="${TD_STYLE} text-align:right;">${r.beratBersih > 0 ? `${r.beratBersih.toFixed(1)}g` : "-"}</td>
                  <td style="${TD_STYLE} text-align:right;">${r.energi > 0 ? r.energi.toFixed(0) : "-"}</td>
                  <td style="${TD_STYLE} text-align:right;">${r.protein > 0 ? `${r.protein.toFixed(1)}g` : "-"}</td>
                  <td style="${TD_STYLE} text-align:right;">${r.lemak > 0 ? `${r.lemak.toFixed(1)}g` : "-"}</td>
                  <td style="${TD_STYLE} text-align:right;">${r.kh > 0 ? `${r.kh.toFixed(1)}g` : "-"}</td>
                  <td style="${TD_STYLE} text-align:right;">${r.serat > 0 ? `${r.serat.toFixed(1)}g` : "-"}</td>
                  <td style="${TD_STYLE} text-align:right;">${r.costKecil > 0 ? esc(formatRupiah(r.costKecil)) : "-"}</td>
                  <td style="${TD_STYLE} text-align:right;">${r.costBesar > 0 ? esc(formatRupiah(r.costBesar)) : "-"}</td>
                  <td style="${TD_STYLE} text-align:right; font-weight:bold;">${esc(formatRupiah(r.rabHarian))}</td>
                  <td style="${TD_STYLE} text-align:center; ${statusBg}">${esc(r.statusAnggaran)}</td>
                </tr>`;
            })
            .join("")}
        </tbody>
      </table>
    `);
  }

  orderedFolders.forEach((folderId) => {
    // 1. COVER HANDBOOK (Pure standalone poster — NO KOP, NO metadata table, NO TTD)
    if (folderId === "cover_handbook") {
      if (hasEmittedFirstBlock) parts.push(`<div class="page-break"></div>`);
      hasEmittedFirstBlock = true;
      const resolvedCover = coverState || loadStoredHandbookCoverState(profile, userEmail);
      if (coverPosterDataUri) {
        parts.push(
          `<div class="cover-poster-page"><img src="${esc(coverPosterDataUri)}" style="max-width: ${
            orientation === "landscape" ? "265mm" : "182mm"
          }; max-height: ${orientation === "landscape" ? "178mm" : "262mm"}; width: auto; height: auto;" /></div>`
        );
      } else {
        parts.push(
          `<div class="cover-poster-page" style="padding-top: 60mm;">
            <div style="font-size: 20pt; font-weight: bold; color: #112461;">${esc(resolvedCover.handbookTitle || "HANDBOOK OPERASIONAL SPPG")}</div>
            <div style="font-size: 13pt; font-weight: bold; color: #0f172a; margin-top: 8pt;">${esc(resolvedCover.institutionName || profile.namaLembaga || "SPPG")}</div>
            <div style="font-size: 10pt; color: #475569; margin-top: 6pt;">${esc(rangeLabel)}</div>
          </div>`
        );
      }
      return;
    }

    // 2. RUJUKAN AKG (NO TTD)
    if (folderId === "rujukan_akg") {
      pushPageBreak();
      parts.push(kopHtml);
      parts.push(
        buildSectionBanner(
          "BAGIAN 2 — RUJUKAN ANGKA KECUKUPAN GIZI (AKG)",
          `Standar Baku Juknis BGN No. 401.1/2025 & Permenkes RI • 12 Kelompok Sasaran • ${rangeLabel}`
        )
      );
      parts.push(`
        <table>
          <thead>
            <tr>
              <th style="${TH_STYLE} width: 5%; text-align:center;">No</th>
              <th style="${TH_STYLE} width: 27%;">Kelompok Sasaran</th>
              <th style="${TH_STYLE} width: 10%; text-align:center;">Distribusi</th>
              <th style="${TH_STYLE} width: 10%; text-align:center;">% AKG</th>
              <th style="${TH_STYLE} width: 12%; text-align:center;">Energi (kkal)</th>
              <th style="${TH_STYLE} width: 12%; text-align:center;">Protein (g)</th>
              <th style="${TH_STYLE} width: 12%; text-align:center;">Lemak (g)</th>
              <th style="${TH_STYLE} width: 12%; text-align:center;">Karbohidrat (g)</th>
            </tr>
          </thead>
          <tbody>
            ${JUKNIS_RUJUKAN_LIST.map(
              (r, idx) => `
              <tr style="${idx % 2 === 1 ? "background-color:#f8fafc;" : ""}">
                <td style="${TD_STYLE} text-align:center; font-weight:bold;">${r.no}</td>
                <td style="${TD_STYLE} font-weight:bold;">${esc(r.kelompok)}</td>
                <td style="${TD_STYLE} text-align:center;">${esc(r.distribusi)}</td>
                <td style="${TD_STYLE} text-align:center;">${esc(r.rujukanAkg)}</td>
                <td style="${TD_STYLE} text-align:center; font-weight:bold;">${r.energiMin} - ${r.energiMax}</td>
                <td style="${TD_STYLE} text-align:center;">${r.proteinMin} - ${r.proteinMax}</td>
                <td style="${TD_STYLE} text-align:center;">${r.lemakMin} - ${r.lemakMax}</td>
                <td style="${TD_STYLE} text-align:center;">${r.khMin} - ${r.khMax}</td>
              </tr>`
            ).join("")}
          </tbody>
        </table>
      `);
      return;
    }

    // 3. PENERIMA MANFAAT (3-col TTD: Asisten Lapangan | Pengawas Gizi | Kepala SPPG)
    if (folderId === "penerima_manfaat") {
      pushPageBreak();
      parts.push(kopHtml);
      parts.push(
        buildSectionBanner(
          "BAGIAN 3 — PENERIMA MANFAAT (PM)",
          `Seluruh data Tabel 1 (Unit Sekolah/3B/Tenaga Pendidikan/Sampel) & Tabel 2 (Rekapitulasi Sasaran) • ${rangeLabel}`
        )
      );

      if (filteredDays.length === 0) {
        parts.push(`<p style="font-size:9pt; color:#64748b;">Tidak ada data Penerima Manfaat pada rentang tanggal terpilih.</p>`);
      } else {
        filteredDays.forEach((day, dIdx) => {
          if (dIdx > 0) parts.push(`<div style="margin-top: 10pt; border-top: 1px dashed #cbd5e1; padding-top: 6pt;"></div>`);
          parts.push(
            `<h3>Tanggal: ${esc(formatIndonesianDate(day.dateStr) || day.dateStr)} (Hari Ke-${day.hariKe}) — Total ${day.pm.totalPM} PM (Kecil: ${day.pm.totalKecil} | Besar: ${day.pm.totalBesar} | Alergi: ${day.pm.totalAlergi})</h3>`
          );

          if (day.pmUraian.length > 0) {
            parts.push(`
              <div style="font-size: 8.5pt; font-weight: bold; margin: 4pt 0 2pt 0;">A. Tabel 1 — Rincian Input Unit</div>
              <table>
                <thead>
                  <tr>
                    <th style="${TH_STYLE} width: 6%; text-align:center;">No</th>
                    <th style="${TH_STYLE} width: 48%;">Nama Unit / Sekolah / Desa / Sampel</th>
                    <th style="${TH_STYLE} width: 9%; text-align:center;">Besar</th>
                    <th style="${TH_STYLE} width: 9%; text-align:center;">Kecil</th>
                    <th style="${TH_STYLE} width: 10%; text-align:center;">Alergi</th>
                    <th style="${TH_STYLE} width: 9%; text-align:center;">Sampel</th>
                    <th style="${TH_STYLE} width: 9%; text-align:center;">Total</th>
                  </tr>
                </thead>
                <tbody>
                  ${day.pmUraian
                    .map(
                      (u, idx) => `
                    <tr style="${idx % 2 === 1 ? "background-color:#f8fafc;" : ""}">
                      <td style="${TD_STYLE} text-align:center;">${idx + 1}</td>
                      <td style="${TD_STYLE} font-weight:bold;">${esc(u.nama)}</td>
                      <td style="${TD_STYLE} text-align:center;">${u.porsiBesar}</td>
                      <td style="${TD_STYLE} text-align:center;">${u.porsiKecil}</td>
                      <td style="${TD_STYLE} text-align:center;">${u.alergiBesar + u.alergiKecil}</td>
                      <td style="${TD_STYLE} text-align:center;">${u.sampel}</td>
                      <td style="${TD_STYLE} text-align:center; font-weight:bold;">${u.total}</td>
                    </tr>`
                    )
                    .join("")}
                </tbody>
              </table>
            `);
          }

          parts.push(`
            <div style="font-size: 8.5pt; font-weight: bold; margin: 4pt 0 2pt 0;">B. Tabel 2 — Rekapitulasi Kelompok Sasaran Penerima Manfaat</div>
            <table>
              <thead>
                <tr>
                  <th style="${TH_STYLE} width: 7%; text-align:center;">No</th>
                  <th style="${TH_STYLE} width: 45%;">Kelompok Sasaran</th>
                  <th style="${TH_STYLE} width: 12%; text-align:center;">Porsi Kecil</th>
                  <th style="${TH_STYLE} width: 12%; text-align:center;">Porsi Besar</th>
                  <th style="${TH_STYLE} width: 12%; text-align:center;">Alergi</th>
                  <th style="${TH_STYLE} width: 12%; text-align:center;">Total PM</th>
                </tr>
              </thead>
              <tbody>
                ${day.pm.rows
                  .map(
                    (r, idx) => `
                  <tr style="${idx % 2 === 1 ? "background-color:#f8fafc;" : ""}">
                    <td style="${TD_STYLE} text-align:center;">${idx + 1}</td>
                    <td style="${TD_STYLE}">${esc(r.label)}</td>
                    <td style="${TD_STYLE} text-align:center;">${r.porsiKecil}</td>
                    <td style="${TD_STYLE} text-align:center;">${r.porsiBesar}</td>
                    <td style="${TD_STYLE} text-align:center;">${r.alergiKecil + r.alergiBesar}</td>
                    <td style="${TD_STYLE} text-align:center; font-weight:bold;">${r.total}</td>
                  </tr>`
                  )
                  .join("")}
              </tbody>
            </table>
          `);
        });
      }
      parts.push(buildSignatureBlockHtml(profile, rangeLabel, "penerima"));
      return;
    }

    // 4. MASTER MENU (3-col TTD: Cheff/Juru Masak | Pengawas Gizi | Kepala SPPG)
    if (folderId === "master_menu") {
      pushPageBreak();
      parts.push(kopHtml);
      parts.push(
        buildSectionBanner(
          "BAGIAN 4 — MASTER MENU",
          `Daftar menu harian terisi beserta komponen Karbohidrat, Lauk Hewani, Nabati, Sayur & Buah/Susu • ${rangeLabel}`
        )
      );

      const filledDays = filteredDays.filter((d) => d.menus.length > 0);
      if (filledDays.length === 0) {
        parts.push(`<p style="font-size:9pt; color:#64748b;">Belum ada Master Menu yang terisi pada rentang tanggal terpilih.</p>`);
      } else {
        filledDays.forEach((day) => {
          parts.push(`<h3>${esc(formatIndonesianDate(day.dateStr) || day.dateStr)} (Hari Ke-${day.hariKe})</h3>`);
          parts.push(`
            <table>
              <thead>
                <tr>
                  <th style="${TH_STYLE} width: 5%; text-align:center;">No</th>
                  <th style="${TH_STYLE} width: 17%;">Paket / Kategori</th>
                  <th style="${TH_STYLE} width: 20%;">Nama Menu</th>
                  <th style="${TH_STYLE} width: 11%;">Pokok</th>
                  <th style="${TH_STYLE} width: 12%;">L. Hewani</th>
                  <th style="${TH_STYLE} width: 12%;">L. Nabati</th>
                  <th style="${TH_STYLE} width: 11%;">Sayur</th>
                  <th style="${TH_STYLE} width: 12%;">Buah / Susu</th>
                </tr>
              </thead>
              <tbody>
                ${day.menus
                  .map(
                    (m, idx) => `
                  <tr style="${idx % 2 === 1 ? "background-color:#f8fafc;" : ""}">
                    <td style="${TD_STYLE} text-align:center;">${idx + 1}</td>
                    <td style="${TD_STYLE}"><b>${esc(m.planTitle)}</b><br/><span style="font-size:7pt; color:#64748b;">${esc(m.dietType)} • ${esc(m.sasaranLabel)}</span></td>
                    <td style="${TD_STYLE} font-weight:bold;">${esc(m.namaMenu || "-")}</td>
                    <td style="${TD_STYLE}">${esc(m.karbohidrat || "-")}</td>
                    <td style="${TD_STYLE}">${esc(m.laukHewani || "-")}</td>
                    <td style="${TD_STYLE}">${esc(m.laukNabati || "-")}</td>
                    <td style="${TD_STYLE}">${esc(m.sayur || "-")}</td>
                    <td style="${TD_STYLE}">${esc([m.buah, m.susu].filter(Boolean).join(" / ") || "-")}</td>
                  </tr>`
                  )
                  .join("")}
              </tbody>
            </table>
          `);
        });
      }
      parts.push(buildSignatureBlockHtml(profile, rangeLabel, "master_menu"));
      return;
    }

    // 5. NILAI GIZI (2-col TTD: Pengawas Gizi | <date> Kepala Satuan Pelayanan Pemenuhan Gizi)
    if (folderId === "nilai_gizi") {
      pushPageBreak();
      parts.push(kopHtml);
      parts.push(
        buildSectionBanner(
          "BAGIAN 5 — NILAI GIZI",
          `Analisis kandungan energi, protein, lemak, karbohidrat, dan serat seluruh kategori menu • ${rangeLabel}`
        )
      );

      const daysWithGizi = filteredDays.filter((d) => d.nilaiGizi.length > 0);
      if (daysWithGizi.length === 0 && bundle.cekGiziRows.length === 0) {
        parts.push(`<p style="font-size:9pt; color:#64748b;">Belum ada data Nilai Gizi yang terbentuk pada rentang tanggal terpilih.</p>`);
      } else {
        daysWithGizi.forEach((day) => {
          parts.push(`<h3>${esc(formatIndonesianDate(day.dateStr) || day.dateStr)} (Hari Ke-${day.hariKe})</h3>`);
          parts.push(`
            <table>
              <thead>
                <tr>
                  <th style="${TH_STYLE} width: 5%; text-align:center;">No</th>
                  <th style="${TH_STYLE} width: 24%;">Kategori Menu / Sasaran</th>
                  <th style="${TH_STYLE} width: 12%;">Porsi</th>
                  <th style="${TH_STYLE} width: 21%;">Nama Menu</th>
                  <th style="${TH_STYLE} width: 8%; text-align:center;">PM</th>
                  <th style="${TH_STYLE} width: 8%; text-align:right;">Energi (kkal)</th>
                  <th style="${TH_STYLE} width: 6%; text-align:right;">Prot (g)</th>
                  <th style="${TH_STYLE} width: 6%; text-align:right;">Lmk (g)</th>
                  <th style="${TH_STYLE} width: 5%; text-align:right;">KH (g)</th>
                  <th style="${TH_STYLE} width: 5%; text-align:right;">Serat (g)</th>
                </tr>
              </thead>
              <tbody>
                ${day.nilaiGizi
                  .map(
                    (ng, idx) => `
                  <tr style="${idx % 2 === 1 ? "background-color:#f8fafc;" : ""}">
                    <td style="${TD_STYLE} text-align:center;">${idx + 1}</td>
                    <td style="${TD_STYLE} font-weight:bold;">${esc(ng.kategori)}</td>
                    <td style="${TD_STYLE}">${esc(ng.porsi)}</td>
                    <td style="${TD_STYLE}">${esc(ng.namaMenu)}</td>
                    <td style="${TD_STYLE} text-align:center;">${ng.jumlahPM}</td>
                    <td style="${TD_STYLE} text-align:right; font-weight:bold;">${ng.energi.toFixed(1)}</td>
                    <td style="${TD_STYLE} text-align:right;">${ng.protein.toFixed(1)}</td>
                    <td style="${TD_STYLE} text-align:right;">${ng.lemak.toFixed(1)}</td>
                    <td style="${TD_STYLE} text-align:right;">${ng.kh.toFixed(1)}</td>
                    <td style="${TD_STYLE} text-align:right;">${ng.serat.toFixed(1)}</td>
                  </tr>`
                  )
                  .join("")}
              </tbody>
            </table>
          `);
        });

        if (bundle.cekGiziRows.length > 0) {
          parts.push(`<h3>Rekap Sandbox Cek Gizi Mandiri</h3>`);
          parts.push(`
            <table>
              <thead>
                <tr>
                  <th style="${TH_STYLE} width: 6%; text-align:center;">No</th>
                  <th style="${TH_STYLE} width: 34%;">Nama Menu (Cek Gizi)</th>
                  <th style="${TH_STYLE} width: 10%; text-align:center;">Bahan</th>
                  <th style="${TH_STYLE} width: 10%; text-align:right;">Berat (g)</th>
                  <th style="${TH_STYLE} width: 10%; text-align:right;">Energi (kkal)</th>
                  <th style="${TH_STYLE} width: 8%; text-align:right;">Prot (g)</th>
                  <th style="${TH_STYLE} width: 8%; text-align:right;">Lmk (g)</th>
                  <th style="${TH_STYLE} width: 7%; text-align:right;">KH (g)</th>
                  <th style="${TH_STYLE} width: 7%; text-align:right;">Serat (g)</th>
                </tr>
              </thead>
              <tbody>
                ${bundle.cekGiziRows
                  .map(
                    (cg, idx) => `
                  <tr style="${idx % 2 === 1 ? "background-color:#f8fafc;" : ""}">
                    <td style="${TD_STYLE} text-align:center;">${idx + 1}</td>
                    <td style="${TD_STYLE} font-weight:bold;">${esc(cg.namaMenu)}</td>
                    <td style="${TD_STYLE} text-align:center;">${cg.bahanCount}</td>
                    <td style="${TD_STYLE} text-align:right;">${cg.beratTotal.toFixed(0)}</td>
                    <td style="${TD_STYLE} text-align:right; font-weight:bold;">${cg.energi.toFixed(1)}</td>
                    <td style="${TD_STYLE} text-align:right;">${cg.protein.toFixed(1)}</td>
                    <td style="${TD_STYLE} text-align:right;">${cg.lemak.toFixed(1)}</td>
                    <td style="${TD_STYLE} text-align:right;">${cg.kh.toFixed(1)}</td>
                    <td style="${TD_STYLE} text-align:right;">${cg.serat.toFixed(1)}</td>
                  </tr>`
                  )
                  .join("")}
              </tbody>
            </table>
          `);
        }
      }
      parts.push(buildSignatureBlockHtml(profile, rangeLabel, "nilai_gizi"));
      return;
    }

    // 6. FOOD COST (AUTOMATIC LANDSCAPE + 21-col green table + 3-col TTD)
    if (folderId === "food_cost") {
      hasEmittedFirstBlock = true;
      parts.push(`<div class="fc-landscape-page">`);
      parts.push(kopHtml);

      const daysWithFc = filteredDays.filter((d) => d.foodCosts.length > 0);
      if (daysWithFc.length === 0) {
        parts.push(
          buildSectionBanner("ANALISIS & KALKULATOR FOOD COST SPPG", `Periode ${rangeLabel}`)
        );
        parts.push(`<p style="font-size:9pt; color:#64748b;">Belum ada data Food Cost pada rentang tanggal terpilih.</p>`);
        parts.push(buildSignatureBlockHtml(profile, rangeLabel, "food_cost"));
      } else {
        daysWithFc.forEach((day, dIdx) => {
          if (dIdx > 0) parts.push(`<div class="page-break"></div>${kopHtml}`);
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

          parts.push(
            buildSectionBanner(
              `ANALISIS & KALKULATOR FOOD COST SPPG — HARI KE-${day.hariKe}`,
              `${dayDateStr} • Mode: ${modeTxt}`
            )
          );

          parts.push(`
            <table>
              <thead>
                <tr>
                  <th style="${TH_STYLE} width: 22%; text-align:center;">Total PM Aktif</th>
                  <th style="${TH_STYLE} width: 20%; text-align:right;">Total RAB Harian</th>
                  <th style="${TH_STYLE} width: 20%; text-align:right;">Realisasi Belanja</th>
                  <th style="${TH_STYLE} width: 18%; text-align:right;">Alokasi Bumbu (${firstBumbu}%)</th>
                  <th style="${TH_STYLE} width: 20%; text-align:right;">Sisa / Selisih Anggaran</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td style="${TD_STYLE} text-align:center; font-weight:bold;">Besar: ${totalPmBesar} | Kecil: ${totalPmKecil}</td>
                  <td style="${TD_STYLE} text-align:right; font-weight:bold;">${esc(formatRupiah(totalRab))}</td>
                  <td style="${TD_STYLE} text-align:right; font-weight:bold; color:#112461;">${esc(formatRupiah(totalAct))}</td>
                  <td style="${TD_STYLE} text-align:right;">${esc(formatRupiah(totalBumbu))}</td>
                  <td style="${TD_STYLE} text-align:right; font-weight:bold; color:${sisa < 0 ? "#B91C1C" : "#047857"};">${esc(formatRupiah(sisa))}</td>
                </tr>
              </tbody>
            </table>
          `);

          let subCounter = 0;
          day.foodCosts.forEach((fc) => {
            const mode = fc.planningMode || "with_bumbu_10";
            const bPct = fc.bumbuPct ?? 10;

            if (fc.pmKecil > 0 || fc.bahanKecil.length > 0) {
              subCounter += 1;
              const rawSum = fc.bahanKecil.reduce((s, b) => s + (b.hargaTotal || 0), 0);
              const totalBahan = fc.totalBahanKecil ?? rawSum;
              const bumbu = fc.bumbuKecil ?? (mode === "with_bumbu_10" ? Math.round(totalBahan * (bPct / 100)) : 0);
              const sub = fc.subtotalKecil ?? (mode === "with_bumbu_10" ? totalBahan + bumbu : totalBahan);
              parts.push(
                buildGoogleDocsFoodCost21ColHtml(fc, `${subCounter}. PORSI KECIL`, {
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
              const bumbu = fc.bumbuBesar ?? (mode === "with_bumbu_10" ? Math.round(totalBahan * (bPct / 100)) : 0);
              const sub = fc.subtotalBesar ?? (mode === "with_bumbu_10" ? totalBahan + bumbu : totalBahan);
              parts.push(
                buildGoogleDocsFoodCost21ColHtml(fc, `${subCounter}. PORSI BESAR`, {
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
          });

          parts.push(buildSignatureBlockHtml(profile, dayDateStr, "food_cost"));
        });
      }

      parts.push(`</div>`);
      return;
    }

    // 7. NOTA PESANAN BAHAN MAKANAN (2-col TTD: Pengawas Gizi | <date> Pengawas Keuangan)
    if (folderId === "nota_pesanan") {
      pushPageBreak();
      parts.push(kopHtml);
      parts.push(
        buildSectionBanner(
          "NOTA PESANAN BAHAN MAKANAN",
          `Daftar rincian pesanan logistik (Nota Otomatis, Bahan Baku Utama & Bumbu) • ${rangeLabel}`
        )
      );

      const daysWithNota = filteredDays.filter(
        (d) => d.notaItems.length > 0 || (d.notaSheets && d.notaSheets.some((s) => s.items.length > 0))
      );
      if (daysWithNota.length === 0) {
        parts.push(`<p style="font-size:9pt; color:#64748b;">Belum ada Nota Pesanan Bahan Makanan pada rentang tanggal terpilih.</p>`);
      } else {
        daysWithNota.forEach((day) => {
          parts.push(`<h3>${esc(formatIndonesianDate(day.dateStr) || day.dateStr)} (Hari Ke-${day.hariKe}) — Menu: ${esc(day.primaryMenuName)}</h3>`);
          const sheetsToRender =
            day.notaSheets && day.notaSheets.length > 0
              ? day.notaSheets.filter((s) => s.items.length > 0)
              : [
                  {
                    sheetId: "sheet_otomatis",
                    title: "DAFTAR RINCIAN PESANAN LOGISTIK",
                    kind: "otomatis" as const,
                    subtitle: "NOTA PESANAN",
                    kepada: "Penyedia Logistik",
                    items: day.notaItems,
                    totalBelanja: day.notaTotalBelanja,
                  },
                ];

          sheetsToRender.forEach((sh) => {
            const GREEN_TH = `border: 1px solid #475569; padding: 3pt 4pt; font-size: 8pt; font-weight: bold; background-color: #92D050; color: #000000; text-align: center; vertical-align: middle;`;
            const formatCleanQty = (val: number) =>
              Number.isInteger(val) ? String(val) : Number(val.toFixed(1)).toString();
            parts.push(`<div style="font-size:8.5pt; font-weight:bold; color:#1e3a8a; margin:4pt 0 2pt 0;">${esc(sh.title)} (${sh.items.length} Item — Total: ${esc(formatRupiah(sh.totalBelanja))})</div>`);
            parts.push(`
              <table>
                <thead>
                  <tr>
                    <th style="${GREEN_TH} width: 6%;">No.</th>
                    <th style="${GREEN_TH} width: 40%; text-align:left;">Uraian Jenis Bahan Makanan</th>
                    <th style="${GREEN_TH} width: 12%;">Jumlah</th>
                    <th style="${GREEN_TH} width: 12%;">Satuan</th>
                    <th style="${GREEN_TH} width: 15%; text-align:right;">Harga</th>
                    <th style="${GREEN_TH} width: 15%; text-align:right;">Total</th>
                  </tr>
                </thead>
                <tbody>
                  ${sh.items
                    .map(
                      (n, idx) => `
                    <tr style="${idx % 2 === 1 ? "background-color:#f8fafc;" : ""}">
                      <td style="${TD_STYLE} text-align:center;">${idx + 1}</td>
                      <td style="${TD_STYLE} font-weight:bold;">${esc(n.nama)}</td>
                      <td style="${TD_STYLE} text-align:center;">${formatCleanQty(n.jumlah)}</td>
                      <td style="${TD_STYLE} text-align:center;">${esc(n.satuan)}</td>
                      <td style="${TD_STYLE} text-align:right;">${esc(formatRupiah(n.hargaSatuan))}</td>
                      <td style="${TD_STYLE} text-align:right; font-weight:bold;">${esc(formatRupiah(n.total))}</td>
                    </tr>`
                    )
                    .join("")}
                  <tr style="background-color:#ecfdf5;">
                    <td colspan="5" style="${TD_STYLE} font-weight:bold; text-align:right; color:#065f46;">TOTAL BELANJA KESELURUHAN</td>
                    <td style="${TD_STYLE} font-weight:bold; text-align:right; color:#065f46;">${esc(formatRupiah(sh.totalBelanja))}</td>
                  </tr>
                </tbody>
              </table>
            `);
          });
        });
      }
      parts.push(buildSignatureBlockHtml(profile, rangeLabel, "nota_pesanan"));
      return;
    }

    // 8. MENU IKSS & FOTO MENU (8A + TTD, then 8B + TTD)
    if (folderId === "ikss") {
      pushPageBreak();
      parts.push(kopHtml);
      parts.push(
        buildSectionBanner(
          "BAGIAN 8 — SEMUA MENU IKSS & FOTO MENU",
          `Semua lembar kerja & kategori IKSS beserta nilai gizi lengkap dan dokumentasi IKSS Foto Menu berurutan per tanggal • ${rangeLabel}`
        )
      );

      const allIkssRows = filteredDays
        .flatMap((d) => (d.ikssRows || []).map((r) => ({ ...r, dateStr: r.dateStr || d.dateStr })))
        .sort((a, b) => a.dateStr.localeCompare(b.dateStr) || a.hariKe - b.hariKe);
      const allIkssPhotos = filteredDays
        .flatMap((d) => (d.ikssPhotos || []).map((p) => ({ ...p, dateStr: p.dateStr || d.dateStr })))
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
        const avgPM = Math.round(allIkssRows.reduce((s, r) => s + r.jumlahPM, 0) / allIkssRows.length);

        parts.push(`<h3>8A. Data Harian & Nilai Gizi Lengkap IKSS</h3>`);
        parts.push(`
          <table>
            <thead>
              <tr>
                <th style="${TH_STYLE} width: 4%; text-align:center;">No</th>
                <th style="${TH_STYLE} width: 16%;">Hari, Tanggal</th>
                <th style="${TH_STYLE} width: 16%;">Kategori</th>
                <th style="${TH_STYLE} width: 24%;">Nama Menu</th>
                <th style="${TH_STYLE} width: 7%; text-align:right;">Energi (kkal)</th>
                <th style="${TH_STYLE} width: 7%; text-align:right;">Protein (g)</th>
                <th style="${TH_STYLE} width: 7%; text-align:right;">Lemak (g)</th>
                <th style="${TH_STYLE} width: 7%; text-align:right;">Karbohidrat (g)</th>
                <th style="${TH_STYLE} width: 6%; text-align:right;">Serat (g)</th>
                <th style="${TH_STYLE} width: 6%; text-align:center;">PM</th>
              </tr>
            </thead>
            <tbody>
              ${allIkssRows
                .map(
                  (r, idx) => `
                <tr style="${idx % 2 === 1 ? "background-color:#f8fafc;" : ""}">
                  <td style="${TD_STYLE} text-align:center;">${idx + 1}</td>
                  <td style="${TD_STYLE}">${esc(formatIndonesianDate(r.dateStr) || r.dateStr)}</td>
                  <td style="${TD_STYLE} font-weight:bold;">${esc(r.sheetTitle)}</td>
                  <td style="${TD_STYLE}">${esc(r.namaMenu)}</td>
                  <td style="${TD_STYLE} text-align:right; font-weight:bold;">${r.energi.toFixed(1)}</td>
                  <td style="${TD_STYLE} text-align:right;">${r.protein.toFixed(1)}</td>
                  <td style="${TD_STYLE} text-align:right;">${r.lemak.toFixed(1)}</td>
                  <td style="${TD_STYLE} text-align:right;">${r.kh.toFixed(1)}</td>
                  <td style="${TD_STYLE} text-align:right;">${r.serat.toFixed(1)}</td>
                  <td style="${TD_STYLE} text-align:center;">${r.jumlahPM}</td>
                </tr>`
                )
                .join("")}
              <tr style="background-color:#ecfdf5; font-weight:bold;">
                <td colspan="4" style="${TD_STYLE} text-align:right; font-weight:bold;">Nilai Rata-Rata IKSS</td>
                <td style="${TD_STYLE} text-align:right; font-weight:bold;">${avgEnergi.toFixed(1)}</td>
                <td style="${TD_STYLE} text-align:right; font-weight:bold;">${avgProtein.toFixed(1)}</td>
                <td style="${TD_STYLE} text-align:right; font-weight:bold;">${avgLemak.toFixed(1)}</td>
                <td style="${TD_STYLE} text-align:right; font-weight:bold;">${avgKh.toFixed(1)}</td>
                <td style="${TD_STYLE} text-align:right; font-weight:bold;">${avgSerat.toFixed(1)}</td>
                <td style="${TD_STYLE} text-align:center; font-weight:bold;">${avgPM}</td>
              </tr>
            </tbody>
          </table>
        `);
        parts.push(buildSignatureBlockHtml(profile, rangeLabel, "ikss"));
      }

      if (allIkssPhotos.length > 0) {
        if (allIkssRows.length > 0) {
          parts.push(`<div class="page-break"></div>`);
          parts.push(kopHtml);
        }
        parts.push(`<h3>8B. IKSS Foto Menu — Dokumentasi Menu Harian</h3>`);
        parts.push(`
          <table>
            <thead>
              <tr>
                <th style="${TH_STYLE} width: 5%; text-align:center;">No</th>
                <th style="${TH_STYLE} width: 17%;">Hari, Tanggal</th>
                <th style="${TH_STYLE} width: 16%;">Kategori Sasaran</th>
                <th style="${TH_STYLE} width: 22%;">Nama Menu</th>
                <th style="${TH_STYLE} width: 22%; text-align:center;">Foto Menu</th>
                <th style="${TH_STYLE} width: 18%;">Status &amp; Keterangan</th>
              </tr>
            </thead>
            <tbody>
              ${allIkssPhotos
                .map(
                  (p, idx) => `
                <tr style="${idx % 2 === 1 ? "background-color:#f8fafc;" : ""}">
                  <td style="${TD_STYLE} text-align:center;">${idx + 1}</td>
                  <td style="${TD_STYLE} font-weight:bold;">${esc(formatIndonesianDate(p.dateStr) || p.dateStr)}<br/><span style="font-size:7pt; color:#64748b;">Hari Ke-${p.hariKe} (${p.jumlahPM} PM)</span></td>
                  <td style="${TD_STYLE} font-weight:bold;">${esc(p.sheetTitle)}</td>
                  <td style="${TD_STYLE}">${esc(p.namaMenu)}</td>
                  <td style="${TD_STYLE} text-align:center;">${
                    p.imageUrl
                      ? `<img src="${esc(p.imageUrl)}" width="110" style="max-width:110px; max-height:80px; object-fit:cover; border-radius:4px;" />`
                      : `<span style="color:#64748b; font-style:italic;">Belum ada gambar</span>`
                  }</td>
                  <td style="${TD_STYLE}"><b>${p.posted ? "Sudah Posting" : "Draft / Terunggah"}</b>${
                    p.caption ? `<br/>${esc(p.caption)}` : ""
                  }</td>
                </tr>`
                )
                .join("")}
            </tbody>
          </table>
        `);
        parts.push(buildSignatureBlockHtml(profile, rangeLabel, "ikss"));
      }

      if (allIkssRows.length === 0 && allIkssPhotos.length === 0 && scopedBundle.savedIkssArchives.length === 0) {
        parts.push(`<p style="font-size:9pt; color:#64748b;">Belum ada data atau lembar kerja IKSS pada rentang tanggal terpilih.</p>`);
        parts.push(buildSignatureBlockHtml(profile, rangeLabel, "ikss"));
      }
      return;
    }

    // 9. SEMUA FORM SOP (9A–9E — No orphan banner page, clean per-plan grouping, blank rows omitted, per-form TTDs)
    if (folderId === "form_sop") {
      const buildBorderlessMetaHtml = (rows: Array<{ label: string; value: string }>) => `
        <table style="width:100%; border-collapse:collapse; margin-bottom:6pt; border:none;">
          <tbody>
            ${rows
              .map(
                (r) => `
              <tr>
                <td style="border:none; padding:1.5pt 4pt 1.5pt 0; width:28%; font-size:9pt; font-weight:bold; color:#0f172a;">${esc(r.label)}</td>
                <td style="border:none; padding:1.5pt 4pt; width:2%; font-size:9pt; font-weight:bold; color:#0f172a;">:</td>
                <td style="border:none; padding:1.5pt 0; width:70%; font-size:9pt; color:#0f172a;">${esc(r.value)}</td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>`;

      const allSop = filteredDays
        .flatMap((d) => (d.sopRecords || []).map((s) => ({ ...s, dateStr: s.dateStr || d.dateStr })))
        .sort((a, b) => a.dateStr.localeCompare(b.dateStr) || a.planTitle.localeCompare(b.planTitle));

      const uniquePlans = Array.from(new Set(allSop.map((s) => s.planTitle || "PESERTA DIDIK")));
      const organoRecords = allSop.filter(
        (s) => s.organoleptikDishes && s.organoleptikDishes.some((d) => d.namaHidangan && d.namaHidangan.trim() !== "")
      );

      let emittedSopSub = false;
      const startSopFormPage = () => {
        if (emittedSopSub || hasEmittedFirstBlock) {
          parts.push(`<div class="page-break"></div>`);
        }
        hasEmittedFirstBlock = true;
        emittedSopSub = true;
        parts.push(kopHtml);
      };

      // 9A. CHECKLIST UJI ORGANOLEPTIK (Borderless colon meta + 2-row merged header)
      organoRecords.forEach((s) => {
        startSopFormPage();
        const dateFormatted = s.organoleptikTanggalLabel || formatIndonesianDate(s.dateStr) || s.dateStr;
        const dishes = (s.organoleptikDishes || []).filter((d) => d.namaHidangan?.trim());
        const tempatInstansi = s.organoleptikTempat || profile.namaLembaga || "-";
        const namaRuang = s.organoleptikNamaTempat || "Ruang Ahli Gizi";
        parts.push(`<div style="font-size:9pt; font-weight:bold; margin-bottom:2pt;">${esc(s.organoleptikLampiran || "Lampiran 3.")}</div>`);
        parts.push(`<div style="text-align:center; font-size:11.5pt; font-weight:bold;">CHECKLIST UJI ORGANOLEPTIK</div>`);
        parts.push(`<div style="text-align:center; font-size:10pt; font-weight:bold; margin-bottom:6pt;">${esc((s.organoleptikKelompokSasaran || s.planTitle || "PESERTA DIDIK").toUpperCase())}</div>`);
        parts.push(
          buildBorderlessMetaHtml([
            { label: "Nama Pemeriksa", value: s.organoleptikPemeriksa || profile.namaAhliGizi || "-" },
            { label: "Tempat Pemeriksaan", value: tempatInstansi },
            { label: "Nama Tempat Pemeriksa", value: namaRuang },
            { label: "Hari/Tanggal Pemeriksa", value: dateFormatted },
            { label: "Waktu Pemeriksa", value: s.organoleptikWaktu || "-" },
          ])
        );
        parts.push(`
          <table>
            <thead>
              <tr>
                <th rowspan="2" style="${TH_STYLE} width: 5%; text-align:center; vertical-align:middle;">No</th>
                <th rowspan="2" style="${TH_STYLE} width: 27%; vertical-align:middle;">Nama Hidangan</th>
                <th colspan="4" style="${TH_STYLE} text-align:center; vertical-align:middle;">Hasil Pemeriksaan<br/><span style="font-weight:normal; font-size:7pt;">(diberi skor 1-5)</span></th>
                <th rowspan="2" style="${TH_STYLE} width: 21%; text-align:center; vertical-align:middle;">Sebelum Pengantaran/ Tiba di Lokasi/ Sebelum Dikonsumsi</th>
                <th rowspan="2" style="${TH_STYLE} width: 14%; text-align:center; vertical-align:middle;">Ket</th>
              </tr>
              <tr>
                <th style="${TH_STYLE} width: 8%; text-align:center;">Rasa</th>
                <th style="${TH_STYLE} width: 8%; text-align:center;">Warna</th>
                <th style="${TH_STYLE} width: 8%; text-align:center;">Aroma</th>
                <th style="${TH_STYLE} width: 9%; text-align:center;">Tekstur</th>
              </tr>
            </thead>
            <tbody>
              ${dishes
                .map(
                  (d, di) => `
                <tr style="${di % 2 === 1 ? "background-color:#f8fafc;" : ""}">
                  <td style="${TD_STYLE} text-align:center;">${di + 1}</td>
                  <td style="${TD_STYLE} font-weight:bold;">${esc(d.namaHidangan)}</td>
                  <td style="${TD_STYLE} text-align:center; font-weight:bold;">${esc(d.rasa ?? "5")}</td>
                  <td style="${TD_STYLE} text-align:center; font-weight:bold;">${esc(d.warna ?? "5")}</td>
                  <td style="${TD_STYLE} text-align:center; font-weight:bold;">${esc(d.aroma ?? "5")}</td>
                  <td style="${TD_STYLE} text-align:center; font-weight:bold;">${esc(d.tekstur ?? "5")}</td>
                  <td style="${TD_STYLE} text-align:center;">${esc(d.waktuUji ?? "Sebelum Pengantaran")}</td>
                  <td style="${TD_STYLE}">${esc(d.ket ?? "")}</td>
                </tr>`
                )
                .join("")}
              <tr style="background-color:#f1f5f9; font-weight:bold;">
                <td colspan="6" style="${TD_STYLE} text-align:center; font-weight:bold;">Kesimpulan Menu MBG</td>
                <td colspan="2" style="${TD_STYLE} text-align:center; font-weight:bold;">${esc(s.organoleptikKesimpulan || "Aman dikonsumsi")}</td>
              </tr>
            </tbody>
          </table>
          <div style="font-size: 8pt; margin-top: 4pt;">
            <b><u>Catatan :</u></b><br/>
            1. Pilih salah satu waktu untuk pengisian hasil pelaksanaan uji organoleptik (Sebelum Pengantaran/Saat Tiba di Lokasi/Sebelum Dikonsumsi).<br/>
            2. Form dibawa oleh supir untuk diberikan ke penanggung jawab program MBG dan diambil kembali bersamaan dengan pengambilan ompreng MBG dan dibawa kembali ke SPPG.<br/>
            <i>Keterangan Skor : Sangat Baik : 5 | BAIK : 4 | Cukup : 3 | Kurang : 2 | Tidak Baik : 1</i>
          </div>
        `);
        parts.push(buildSignatureBlockHtml(profile, dateFormatted, "sop_organoleptik"));
      });

      // 9B. CHECKLIST SAMPEL MAKANAN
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
        startSopFormPage();
        parts.push(`
          <table style="width:100%; border-collapse:collapse; margin-bottom:2pt; border:none;">
            <tr>
              <td style="border:none; padding:0; font-size:9pt; font-weight:bold; text-align:left;">Lampiran 2.</td>
              <td style="border:none; padding:0; font-size:9pt; font-weight:bold; text-align:right;">${esc(planTitle.toUpperCase())}</td>
            </tr>
          </table>
        `);
        parts.push(`<div style="text-align:center; font-size:11.5pt; font-weight:bold;">CHECKLIST SAMPEL MAKANAN</div>`);
        parts.push(`<div style="text-align:center; font-size:9pt; font-weight:bold; margin-bottom:6pt;">No : ..... / SOP / SM / ${esc(romanMonth)} / ${esc(year)}</div>`);
        parts.push(
          buildBorderlessMetaHtml([
            { label: "Nama SPPG", value: profile.namaLembaga || "-" },
            { label: "ID SPPG", value: profile.idSPPG || "-" },
            { label: "Kelompok Sasaran", value: planTitle },
            { label: "Periode (Bulan)", value: monthName },
            { label: "Tahun", value: year },
          ])
        );
        parts.push(`
          <table>
            <thead>
              <tr>
                <th style="${TH_STYLE} width: 20%;">Tanggal</th>
                <th style="${TH_STYLE} width: 13%; text-align:center;">Pengantaran</th>
                <th style="${TH_STYLE} width: 21%;">Nama Petugas</th>
                <th style="${TH_STYLE} width: 32%;">Nama Makanan</th>
                <th style="${TH_STYLE} width: 14%; text-align:center;">Paraf (Pengawas Gizi/Ka SPPG)</th>
              </tr>
            </thead>
            <tbody>
              ${planRows
                .map(
                  (row, idx) => `
                <tr style="${idx % 2 === 1 ? "background-color:#f8fafc;" : ""}">
                  <td style="${TD_STYLE} font-weight:bold;">${esc(formatIndonesianDate(row.dateStr) || row.dateStr)}</td>
                  <td style="${TD_STYLE} text-align:center;">${esc(row.pengantaran || `Ke - ${row.kloterIdx + 1}`)}</td>
                  <td style="${TD_STYLE}">${esc(row.namaPetugas || "-")}</td>
                  <td style="${TD_STYLE}">${esc(row.namaMakanan || "-")}</td>
                  <td style="${TD_STYLE} text-align:center; font-weight:bold;">${row.paraf ? "Sudah" : ""}</td>
                </tr>`
                )
                .join("")}
            </tbody>
          </table>
        `);
        parts.push(buildSignatureBlockHtml(profile, rangeLabel, "sop_sampel"));
      });

      // 9C. FORM PENYIMPANAN SAMPEL MAKANAN (CHILLER) — 9-col 2-row merged header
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
        startSopFormPage();
        parts.push(`<div style="text-align:center; font-size:11.5pt; font-weight:bold;">FORM PENYIMPANAN SAMPEL MAKANAN (CHILLER)</div>`);
        parts.push(`<div style="text-align:center; font-size:10pt; font-weight:bold; margin-bottom:4pt;">${esc(planTitle.toUpperCase())}</div>`);
        parts.push(`
          <table style="width:100%; border-collapse:collapse; margin-bottom:4pt; border:none;">
            <tr>
              <td style="border:none; padding:1pt 0; font-size:8.5pt; font-weight:bold; text-align:left;">Bulan: ${esc(monthName)} &nbsp;&nbsp; Tahun: ${esc(year)}</td>
              <td style="border:none; padding:1pt 0; font-size:8.5pt; font-weight:bold; text-align:right;">SPPG ${esc(profile.namaLembaga || "-")} / ID SPPG : ${esc(profile.idSPPG || "-")}</td>
            </tr>
          </table>
        `);
        parts.push(`
          <table>
            <thead>
              <tr>
                <th rowspan="2" style="${TH_STYLE} width: 24%; vertical-align:middle;">Kode Identitas Makanan</th>
                <th rowspan="2" style="${TH_STYLE} width: 9%; text-align:center; vertical-align:middle;">Jumlah Sampel</th>
                <th colspan="2" style="${TH_STYLE} text-align:center; vertical-align:middle;">Kondisi Sampel</th>
                <th rowspan="2" style="${TH_STYLE} width: 17%; vertical-align:middle;">Nama Penanggung Jawab</th>
                <th colspan="2" style="${TH_STYLE} text-align:center; vertical-align:middle;">Masuk Chiler</th>
                <th colspan="2" style="${TH_STYLE} text-align:center; vertical-align:middle;">Keluar Chiler</th>
              </tr>
              <tr>
                <th style="${TH_STYLE} width: 5%; text-align:center;">OK</th>
                <th style="${TH_STYLE} width: 5%; text-align:center;">NOK</th>
                <th style="${TH_STYLE} width: 12%; text-align:center;">Tanggal</th>
                <th style="${TH_STYLE} width: 8%; text-align:center;">Jam</th>
                <th style="${TH_STYLE} width: 12%; text-align:center;">Tanggal</th>
                <th style="${TH_STYLE} width: 8%; text-align:center;">Jam</th>
              </tr>
            </thead>
            <tbody>
              ${chillerRows
                .map((s, idx) => {
                  const isOk = s.penyimpananKondisi !== "NOK";
                  const isNok = s.penyimpananKondisi === "NOK";
                  const mParts = (s.penyimpananMasuk || "").split(" ");
                  const kParts = (s.penyimpananKeluar || "").split(" ");
                  const mTgl = s.penyimpananMasukTanggal || mParts[0] || "-";
                  const mJam = s.penyimpananMasukJam || mParts[1] || "-";
                  const kTgl = s.penyimpananKeluarTanggal || kParts[0] || "-";
                  const kJam = s.penyimpananKeluarJam || kParts[1] || "-";
                  return `
                <tr style="${idx % 2 === 1 ? "background-color:#f8fafc;" : ""}">
                  <td style="${TD_STYLE} font-weight:bold;">${esc(s.penyimpananKode || "-")}</td>
                  <td style="${TD_STYLE} text-align:center;">${esc(s.penyimpananJumlah || "1 Porsi")}</td>
                  <td style="${TD_STYLE} text-align:center; font-weight:bold; color:#047857;">${isOk ? "✓" : ""}</td>
                  <td style="${TD_STYLE} text-align:center; font-weight:bold; color:#b91c1c;">${isNok ? "✓" : ""}</td>
                  <td style="${TD_STYLE}">${esc(profile.namaAhliGizi || s.organoleptikPemeriksa || "-")}</td>
                  <td style="${TD_STYLE} text-align:center;">${esc(mTgl)}</td>
                  <td style="${TD_STYLE} text-align:center;">${esc(mJam)}</td>
                  <td style="${TD_STYLE} text-align:center;">${esc(kTgl)}</td>
                  <td style="${TD_STYLE} text-align:center;">${esc(kJam)}</td>
                </tr>`;
                })
                .join("")}
            </tbody>
          </table>
        `);
        parts.push(buildSignatureBlockHtml(profile, rangeLabel, "sop_chiller"));
      });

      const buildGroupedSuhuTableHtml = (
        records: Array<{ dateStr: string; paraf: boolean; dishes: Array<{ namaMakanan: string; suhuC: string }> }>
      ) => {
        const bodyHtml = records
          .map((rec, gIdx) => {
            const rSpan = rec.dishes.length;
            const dateLabel = formatIndonesianDate(rec.dateStr) || rec.dateStr;
            const bg = gIdx % 2 === 1 ? "background-color:#f8fafc;" : "";
            return rec.dishes
              .map(
                (dish, dIdx) => `
              <tr style="${bg}">
                ${dIdx === 0 ? `<td rowspan="${rSpan}" style="${TD_STYLE} font-weight:bold; vertical-align:middle;">${esc(dateLabel)}</td>` : ""}
                <td style="${TD_STYLE}">${esc(dish.namaMakanan)}</td>
                <td style="${TD_STYLE} text-align:center; font-weight:bold;">${dish.suhuC ? esc(dish.suhuC) : ""}</td>
                ${dIdx === 0 ? `<td rowspan="${rSpan}" style="${TD_STYLE} text-align:center; font-weight:bold; vertical-align:middle;">${rec.paraf ? "Sudah" : ""}</td>` : ""}
              </tr>`
              )
              .join("");
          })
          .join("");
        return `
          <table>
            <thead>
              <tr>
                <th style="${TH_STYLE} width: 24%;">Tanggal</th>
                <th style="${TH_STYLE} width: 46%;">Nama Makanan</th>
                <th style="${TH_STYLE} width: 18%; text-align:center;">Suhu Makanan (°C)</th>
                <th style="${TH_STYLE} width: 12%; text-align:center;">Paraf</th>
              </tr>
            </thead>
            <tbody>${bodyHtml}</tbody>
          </table>`;
      };

      // 9D. LAPORAN SUHU MAKANAN MASAK (Vertical rowSpan per Tanggal)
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
        startSopFormPage();
        parts.push(`<div style="text-align:center; font-size:11.5pt; font-weight:bold; font-style:italic; margin-bottom:4pt;">LAPORAN SUHU MAKANAN MASAK</div>`);
        parts.push(`
          <table style="width:100%; border-collapse:collapse; margin-bottom:4pt; border:none;">
            <tr>
              <td style="border:none; padding:1pt 0; font-size:9pt; font-weight:bold; text-align:left;">Bulan : ${esc(monthYearDisplay)}</td>
              <td style="border:none; padding:1pt 0; font-size:9pt; font-weight:bold; text-align:right;">Kelompok Sasaran: ${esc(planTitle)}</td>
            </tr>
          </table>
        `);
        parts.push(buildGroupedSuhuTableHtml(dayGroups9d));
        parts.push(buildSignatureBlockHtml(profile, rangeLabel, "sop_suhu"));
      });

      // 9E. LAPORAN SUHU MAKANAN MASUK OMPRENG (Vertical rowSpan per Tanggal)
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
        startSopFormPage();
        parts.push(`<div style="text-align:center; font-size:11.5pt; font-weight:bold; font-style:italic; margin-bottom:4pt;">LAPORAN SUHU MAKANAN MASUK OMPRENG</div>`);
        parts.push(`
          <table style="width:100%; border-collapse:collapse; margin-bottom:4pt; border:none;">
            <tr>
              <td style="border:none; padding:1pt 0; font-size:9pt; font-weight:bold; text-align:left;">Bulan : ${esc(monthYearDisplay)}</td>
              <td style="border:none; padding:1pt 0; font-size:9pt; font-weight:bold; text-align:right;">Kelompok Sasaran: ${esc(planTitle)}</td>
            </tr>
          </table>
        `);
        parts.push(buildGroupedSuhuTableHtml(dayGroups9e));
        parts.push(buildSignatureBlockHtml(profile, rangeLabel, "sop_suhu"));
      });

      // 9F. FORMULIR CHECKLIST PEMORSIAN DAN BERAT PORSI MBG (LAMPIRAN 2)
      allSop
        .filter((s) => (s.pemorsianRows || []).length > 0)
        .forEach((s) => {
          const pemRows = s.pemorsianRows || [];
          const dateFormatted = s.pemorsianTanggalLabel || formatIndonesianDate(s.dateStr) || s.dateStr;
          startSopFormPage();
          parts.push(`
            <table style="width:100%; border-collapse:collapse; margin-bottom:2pt; border:none;">
              <tr>
                <td style="border:none; padding:0; font-size:9pt; font-weight:bold;">${esc(s.pemorsianLampiran || "Lampiran 2.")}</td>
                <td style="border:none; padding:0; font-size:8.5pt; font-weight:bold; text-align:right;">${esc(s.pemorsianKelompokSasaran || `KELOMPOK SASARAN: ${(s.planTitle || "PESERTA DIDIK").toUpperCase()}`)}</td>
              </tr>
            </table>
          `);
          parts.push(`<div style="text-align:center; font-size:11.5pt; font-weight:bold;">FORMULIR CHECKLIST PEMORSIAN DAN BERAT PORSI MBG</div>`);
          parts.push(`<div style="text-align:center; font-size:9pt; font-style:italic; margin-bottom:6pt;">Satuan Pelayanan Pemenuhan Gizi (SPPG)</div>`);
          parts.push(
            buildBorderlessMetaHtml([
              { label: "Nama SPPG / Lokasi", value: s.pemorsianNamaSppg || profile.namaLembaga || "-" },
              { label: "ID SPPG", value: s.pemorsianIdSppg || profile.idSPPG || "-" },
              { label: "Hari / Tanggal", value: dateFormatted },
              { label: "Siklus Menu Hari Ini", value: s.pemorsianSiklusMenu || "-" },
            ])
          );
          parts.push(`
            <table>
              <thead>
                <tr>
                  <th style="${TH_STYLE} width: 22%;">Komponen Menu</th>
                  <th style="${TH_STYLE} width: 13%; text-align:center;">Standar Gramasi (gr)</th>
                  <th style="${TH_STYLE} width: 10%; text-align:center;">Sampel 1 (gr)</th>
                  <th style="${TH_STYLE} width: 10%; text-align:center;">Sampel 2 (gr)</th>
                  <th style="${TH_STYLE} width: 10%; text-align:center;">Sampel 3 (gr)</th>
                  <th style="${TH_STYLE} width: 12%; text-align:center;">Rata-Rata (gr)</th>
                  <th style="${TH_STYLE} width: 23%; text-align:center;">Keterangan / Kesesuaian</th>
                </tr>
              </thead>
              <tbody>
                ${pemRows
                  .map(
                    (r, idx) => `
                  <tr style="${idx % 2 === 1 ? "background-color:#f8fafc;" : ""}">
                    <td style="${TD_STYLE} font-weight:bold;">${esc(r.komponenMenu || "-")}</td>
                    <td style="${TD_STYLE} text-align:center;">${esc(r.standarGramasi || "")}</td>
                    <td style="${TD_STYLE} text-align:center;">${esc(r.sampel1 || "")}</td>
                    <td style="${TD_STYLE} text-align:center;">${esc(r.sampel2 || "")}</td>
                    <td style="${TD_STYLE} text-align:center;">${esc(r.sampel3 || "")}</td>
                    <td style="${TD_STYLE} text-align:center; font-weight:bold;">${esc(r.rataRata || "")}</td>
                    <td style="${TD_STYLE} text-align:center;">${esc(r.keterangan || "")}</td>
                  </tr>`
                  )
                  .join("")}
              </tbody>
            </table>
          `);
          parts.push(buildSignatureBlockHtml(profile, dateFormatted, "sop_pemorsian"));
        });

      // 9G. FORMULIR PENCATATAN SUHU DAN WAKTU PENDINGINAN MAKANAN
      allSop
        .filter((s) => (s.pendinginanRows || []).length > 0)
        .forEach((s) => {
          const pendRows = s.pendinginanRows || [];
          const dateFormatted = s.pendinginanTanggalLabel || formatIndonesianDate(s.dateStr) || s.dateStr;
          startSopFormPage();
          parts.push(`<div style="text-align:center; font-size:11pt; font-weight:bold;">FORMULIR PENCATATAN SUHU DAN WAKTU PENDINGINAN MAKANAN</div>`);
          parts.push(
            `<div style="text-align:center; font-size:8.5pt; font-weight:bold; color:#334155; margin-bottom:6pt;">${esc(
              s.pendinginanKelompokSasaran ||
                `Kelompok Sasaran: ${s.planTitle || "PESERTA DIDIK"}${
                  s.pendinginanPmCount && s.pendinginanPmCount > 0
                    ? ` · Target Produksi PM: ${s.pendinginanPmCount.toLocaleString("id-ID")} Porsi`
                    : ""
                }`
            )}</div>`
          );
          parts.push(`
            <table style="width:100%; border-collapse:collapse; margin-bottom:6pt;">
              <tr>
                <td style="${TD_STYLE} width:22%; font-weight:bold; background-color:#f8fafc;">Nama SPPG</td>
                <td style="${TD_STYLE}">: ${esc(s.pendinginanNamaSppg || profile.namaLembaga || "-")}</td>
              </tr>
              <tr>
                <td style="${TD_STYLE} width:22%; font-weight:bold; background-color:#f8fafc;">Tanggal Produksi</td>
                <td style="${TD_STYLE} font-weight:bold;">: ${esc(dateFormatted)}</td>
              </tr>
              <tr>
                <td style="${TD_STYLE} width:22%; font-weight:bold; background-color:#f8fafc;">Petugas</td>
                <td style="${TD_STYLE}">: ${esc(s.pendinginanPetugas || "-")}</td>
              </tr>
              <tr>
                <td style="${TD_STYLE} width:22%; font-weight:bold; background-color:#f8fafc;">Verifikator</td>
                <td style="${TD_STYLE}">: ${esc(s.pendinginanVerifikator || "-")}</td>
              </tr>
            </table>
          `);
          parts.push(
            `<p style="font-size:7.5pt; line-height:1.35; margin:0 0 5pt 0;"><strong>Petunjuk pengisian:</strong> Catat setiap tahap pengolahan secara terpisah. Satu baris = satu komponen menu dalam satu tahap. Suhu dicatat menggunakan termometer probe yang telah dikalibrasi. “Waktu mulai resting” adalah saat makanan selesai dimasak dan dipindahkan ke wadah resting; “waktu selesai resting” adalah saat komponen siap dilakukan pemorsian.</p>`
          );
          parts.push(`
            <table>
              <thead>
                <tr>
                  <th rowspan="2" style="${TH_STYLE} width:4%; text-align:center; vertical-align:middle;">No.</th>
                  <th rowspan="2" style="${TH_STYLE} width:5%; text-align:center; vertical-align:middle;">Tahap</th>
                  <th rowspan="2" style="${TH_STYLE} width:10%; vertical-align:middle;">Jenis Menu</th>
                  <th rowspan="2" style="${TH_STYLE} width:15%; vertical-align:middle;">Nama Menu / Olahan</th>
                  <th rowspan="2" style="${TH_STYLE} width:8%; text-align:center; vertical-align:middle;">Jumlah Produksi</th>
                  <th colspan="2" style="${TH_STYLE} text-align:center; vertical-align:middle;">Mulai Resting</th>
                  <th colspan="2" style="${TH_STYLE} text-align:center; vertical-align:middle;">Selesai Resting</th>
                  <th rowspan="2" style="${TH_STYLE} width:8%; text-align:center; vertical-align:middle;">Total Durasi (menit)</th>
                  <th rowspan="2" style="${TH_STYLE} width:6%; text-align:center; vertical-align:middle;">Suhu Ruang (°C)</th>
                  <th rowspan="2" style="${TH_STYLE} width:13%; vertical-align:middle;">Keterangan / Koreksi</th>
                  <th rowspan="2" style="${TH_STYLE} width:6%; text-align:center; vertical-align:middle;">Paraf</th>
                </tr>
                <tr>
                  <th style="${TH_STYLE} width:6%; text-align:center;">Pukul</th>
                  <th style="${TH_STYLE} width:6.5%; text-align:center;">Suhu (°C)</th>
                  <th style="${TH_STYLE} width:6%; text-align:center;">Pukul</th>
                  <th style="${TH_STYLE} width:6.5%; text-align:center;">Suhu (°C)</th>
                </tr>
              </thead>
              <tbody>
                ${pendRows
                  .map(
                    (r, idx) => `
                  <tr style="${idx % 2 === 1 ? "background-color:#f8fafc;" : ""}">
                    <td style="${TD_STYLE} text-align:center;">${idx + 1}</td>
                    <td style="${TD_STYLE} text-align:center; font-weight:bold;">${esc(r.tahap || "")}</td>
                    <td style="${TD_STYLE}">${esc(r.jenisMenu || "")}</td>
                    <td style="${TD_STYLE} font-weight:bold;">${esc(r.namaMenuOlahan || "")}</td>
                    <td style="${TD_STYLE} text-align:center;">${esc(r.jumlahProduksi || "")}</td>
                    <td style="${TD_STYLE} text-align:center;">${esc(r.mulaiPukul || "")}</td>
                    <td style="${TD_STYLE} text-align:center;">${esc(r.mulaiSuhu || "")}</td>
                    <td style="${TD_STYLE} text-align:center;">${esc(r.selesaiPukul || "")}</td>
                    <td style="${TD_STYLE} text-align:center;">${esc(r.selesaiSuhu || "")}</td>
                    <td style="${TD_STYLE} text-align:center; font-weight:bold;">${esc(r.durasiMenit || "")}</td>
                    <td style="${TD_STYLE} text-align:center;">${esc(r.suhuRuang || "")}</td>
                    <td style="${TD_STYLE}">${esc(r.keterangan || "")}</td>
                    <td style="${TD_STYLE} text-align:center; font-weight:bold; color:#047857;">${r.parafChecked ? "✓" : ""}</td>
                  </tr>`
                  )
                  .join("")}
              </tbody>
            </table>
          `);
          parts.push(
            `<p style="font-size:7.5pt; line-height:1.35; margin:4pt 0;"><strong>Catatan penting:</strong> Formulir ini merekam proses per tahap. Nomor tahap harus konsisten dengan identifikasi tahap pada proses memasak, pemorsian, dan pencatatan pengiriman agar keterlacakan (traceability) terjaga.</p>`
          );
          parts.push(`
            <div style="border:1px solid #cbd5e1; background-color:#f8fafc; padding:5pt 7pt; font-size:7pt; line-height:1.35; margin-bottom:6pt;">
              <div style="font-weight:bold; color:#0f172a; margin-bottom:2pt;">RUJUKAN STANDAR SOP PENDINGINAN MAKANAN (PROGRAM MBG / BGN &amp; PERMENKES JASABOGA)</div>
              ${PENDINGINAN_SOP_REFERENCE_ITEMS.map(
                (ref) => `<div><strong>${esc(ref.label)}:</strong> ${esc(ref.standard)}</div>`
              ).join("")}
            </div>
          `);
          parts.push(buildSignatureBlockHtml(profile, dateFormatted, "sop_pendinginan"));
        });

      if (!emittedSopSub && scopedBundle.savedSopArchives.length === 0) {
        startSopFormPage();
        parts.push(
          buildSectionBanner(
            "BAGIAN 9 — SEMUA FORM SOP (7 FORMULIR LENGKAP)",
            `Uji Organoleptik, Checklist Pemorsian, Sampel Makanan, Penyimpanan Chiller, Suhu Masak, Suhu & Pendinginan & Suhu Masuk Ompreng • ${rangeLabel}`
          )
        );
        parts.push(`<p style="font-size:9pt; color:#64748b;">Belum ada data atau lembar kerja Form SOP pada rentang tanggal terpilih.</p>`);
      }
    }
  });

  parts.push(`</body></html>`);
  return parts.join("\n");
}

/**
 * Extracts selected archive folders/dates into an editable, cleanly formatted Google Doc
 * saved in Google Drive following organizational hierarchy, applies uniform page size,
 * orientation, margins, and repeating KOP Surat header via Google Docs API, and returns
 * a direct clickable Google Docs link.
 */
export async function extractArchiveToGoogleDocs(
  params: ExtractGoogleDocsParams
): Promise<GoogleDocsExtractionResult> {
  const {
    accessToken,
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
    organizationConfig,
  } = params;

  const canonicalOrder = STANDARDIZED_ARCHIVE_FOLDERS.map((f) => f.id);
  const orderedFolders = canonicalOrder.filter((id) => selectedFolders.includes(id));
  if (orderedFolders.length === 0) {
    throw new Error("Pilih minimal 1 folder bagian laporan sebelum mengekstrak ke Google Docs.");
  }

  const [leftLogoSrc, rightLogoSrc] = await Promise.all([
    resolveLogoAsDataUri(leftLogo),
    resolveLogoAsDataUri(rightLogo),
  ]);

  const normRange = normalizeDateRange(startDate, endDate);
  const sortedDays = [...filteredDays].sort(
    (a, b) => a.dateStr.localeCompare(b.dateStr) || a.hariKe - b.hariKe
  );

  let coverPosterDataUri: string | undefined;
  const rawCoverState = orderedFolders.includes("cover_handbook")
    ? loadStoredHandbookCoverState(profile, organizationConfig?.userEmail)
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
      const liveStats = computeLiveHandbookStatsFromBundle(bundle, sortedDays, {
        startDate: normRange.start,
        endDate: normRange.end,
      });
      const rendered = await renderHandbookPosterToPng({
        state: coverState,
        sectionId: "cover_utama",
        leftLogo: leftLogoSrc || leftLogo,
        rightLogo: rightLogoSrc || rightLogo,
        leftLogoCrop,
        rightLogoCrop,
        orientation,
        stats: liveStats,
      });
      coverPosterDataUri = rendered.dataUrl;
    } catch {
      coverPosterDataUri = undefined;
    }
  }

  const html = buildUnifiedGoogleDocsHtml({
    bundle,
    filteredDays: sortedDays,
    orderedFolders,
    startDate: normRange.start,
    endDate: normRange.end,
    profile,
    kopLines,
    leftLogoSrc,
    rightLogoSrc,
    kopConfig,
    paperSize,
    orientation,
    includeDashboardSummary,
    pmSettings,
    userEmail: organizationConfig?.userEmail,
    coverPosterDataUri,
    coverState,
  });

  // Resolve target folder via organizational Drive hierarchy when provided
  const periodLabel =
    normRange.start && normRange.end
      ? normRange.start === normRange.end
        ? normRange.start
        : `${normRange.start} sd ${normRange.end}`
      : "Periode Aktif";

  let targetFolder: { id: string; name: string; webViewLink?: string };
  let hierarchyPath = "";
  let orgFolderLink: string | undefined;
  let userFolderLink: string | undefined;
  let permissionResult: GoogleDocsExtractionResult["permissionResult"];

  if (organizationConfig?.sppgName || organizationConfig?.userEmail) {
    const hierarchy = await ensureOrganizationalDriveHierarchy(accessToken, {
      sppgName: organizationConfig.sppgName || profile.namaLembaga || "SPPG Aktif",
      userEmail: organizationConfig.userEmail || "Akun_Pengguna",
      userRole: organizationConfig.userRole || "USER",
      periodLabel,
      folderCategory: "Laporan Google Docs",
      shareWithEmail: organizationConfig.shareWithEmail,
      shareRole: organizationConfig.shareRole,
    });
    targetFolder = hierarchy.targetFolder;
    hierarchyPath = hierarchy.hierarchyPath;
    orgFolderLink = hierarchy.orgFolder.webViewLink;
    userFolderLink = hierarchy.userFolder.webViewLink;
    permissionResult = hierarchy.permissionResult;
  } else {
    const rootFolder = await findOrCreateDriveFolder(accessToken, "Arsip SISPERMBG");
    const rangeFolderName = `Laporan Google Docs (${periodLabel})`;
    targetFolder = await findOrCreateDriveFolder(accessToken, rangeFolderName, rootFolder.id);
    hierarchyPath = `Arsip SISPERMBG / ${targetFolder.name}`;
  }

  const safeTitle = sanitizeDriveName(
    documentTitle ||
      `Laporan_SISPERMBG_${startDate || "Semua"}_sd_${endDate || "Semua"}`,
    "Laporan_SISPERMBG"
  );

  // Convert HTML -> native Google Docs document via Drive v3 multipart upload
  const metadata = {
    name: safeTitle,
    mimeType: "application/vnd.google-apps.document",
    parents: [targetFolder.id],
  };

  const boundary = `sispermbg_gdoc_${Date.now()}_${Math.random().toString(16).slice(2)}`;
  const bodyStr =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: text/html; charset=UTF-8\r\n\r\n` +
    `${html}\r\n` +
    `--${boundary}--`;

  const uploadRes = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": `multipart/related; boundary=${boundary}`,
      },
      body: new Blob([bodyStr], { type: `multipart/related; boundary=${boundary}` }),
    }
  );

  if (!uploadRes.ok) {
    let errText = "";
    try {
      const errJson = await uploadRes.json();
      errText = errJson?.error?.message || JSON.stringify(errJson);
    } catch {
      errText = await uploadRes.text();
    }
    throw new Error(
      `Gagal membuat Google Docs (${uploadRes.status}): ${errText}. Pastikan akun Google telah menyetujui izin Google Drive & Google Docs.`
    );
  }

  const created = (await uploadRes.json()) as {
    id: string;
    name: string;
    webViewLink?: string;
  };

  // Apply uniform paper size, orientation (portrait/landscape), margins, and repeating KOP Surat header
  try {
    const baseWidthPt = paperSize === "F4" ? 609.45 : 595.28; // 215mm vs 210mm
    const baseHeightPt = paperSize === "F4" ? 935.43 : 841.89; // 330mm vs 297mm
    const pageWidthPt = orientation === "landscape" ? baseHeightPt : baseWidthPt;
    const pageHeightPt = orientation === "landscape" ? baseWidthPt : baseHeightPt;

    const docsEndpoint = `https://docs.googleapis.com/v1/documents/${encodeURIComponent(created.id)}:batchUpdate`;

    const styleRes = await fetch(docsEndpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        requests: [
          {
            updateDocumentStyle: {
              documentStyle: {
                pageSize: {
                  width: { magnitude: pageWidthPt, unit: "PT" },
                  height: { magnitude: pageHeightPt, unit: "PT" },
                },
                marginTop: { magnitude: 72, unit: "PT" },
                marginBottom: { magnitude: 40, unit: "PT" },
                marginLeft: { magnitude: 36, unit: "PT" },
                marginRight: { magnitude: 36, unit: "PT" },
                marginHeader: { magnitude: 18, unit: "PT" },
                marginFooter: { magnitude: 18, unit: "PT" },
                useFirstPageHeaderFooter: true,
              },
              fields:
                "pageSize,marginTop,marginBottom,marginLeft,marginRight,marginHeader,marginFooter,useFirstPageHeaderFooter",
            },
          },
          {
            createHeader: {
              type: "DEFAULT",
              sectionBreakLocation: { index: 0 },
            },
          },
          {
            createFooter: {
              type: "DEFAULT",
              sectionBreakLocation: { index: 0 },
            },
          },
        ],
      }),
    });

    if (styleRes.ok) {
      const styleJson = await styleRes.json().catch(() => null);
      const headerId = styleJson?.replies?.[1]?.createHeader?.headerId;
      const footerId = styleJson?.replies?.[2]?.createFooter?.footerId;

      const headerRequests: any[] = [];
      if (headerId) {
        const line1 = (kopLines[0] || "BADAN GIZI NASIONAL").toUpperCase();
        const line2 = (kopLines[1] || "SATUAN PELAYANAN PEMENUHAN GIZI").toUpperCase();
        const line3 = (kopLines[2] || profile.namaLembaga || "SPPG").toUpperCase();
        const line4 = kopLines[3] || profile.alamat || "";
        const headerText = `${line1}\n${line2}\n${line3}${line4 ? `\n${line4}` : ""}`;
        const line1End = line1.length + 1;
        const line2End = line1End + line2.length + 1;
        const line3End = line2End + line3.length;
        const totalLen = headerText.length;

        headerRequests.push(
          {
            insertText: {
              location: { segmentId: headerId, index: 0 },
              text: headerText,
            },
          },
          {
            updateParagraphStyle: {
              range: { segmentId: headerId, startIndex: 0, endIndex: totalLen },
              paragraphStyle: {
                alignment: "CENTER",
                lineSpacing: 105,
                spaceAbove: { magnitude: 0, unit: "PT" },
                spaceBelow: { magnitude: 0, unit: "PT" },
              },
              fields: "alignment,lineSpacing,spaceAbove,spaceBelow",
            },
          },
          {
            updateTextStyle: {
              range: { segmentId: headerId, startIndex: 0, endIndex: line3End },
              textStyle: {
                bold: true,
                fontSize: { magnitude: 9.5, unit: "PT" },
                weightedFontFamily: { fontFamily: "Arial" },
                foregroundColor: {
                  color: { rgbColor: { red: 0.06, green: 0.09, blue: 0.16 } },
                },
              },
              fields: "bold,fontSize,weightedFontFamily,foregroundColor",
            },
          }
        );

        if (line4) {
          headerRequests.push({
            updateTextStyle: {
              range: { segmentId: headerId, startIndex: line3End + 1, endIndex: totalLen },
              textStyle: {
                italic: true,
                fontSize: { magnitude: 7.5, unit: "PT" },
                weightedFontFamily: { fontFamily: "Arial" },
                foregroundColor: {
                  color: { rgbColor: { red: 0.28, green: 0.33, blue: 0.41 } },
                },
              },
              fields: "italic,fontSize,weightedFontFamily,foregroundColor",
            },
          });
        }

        // Bottom rule under the last header paragraph
        headerRequests.push({
          updateParagraphStyle: {
            range: {
              segmentId: headerId,
              startIndex: line4 ? line3End + 1 : line2End,
              endIndex: totalLen,
            },
            paragraphStyle: {
              spaceBelow: { magnitude: 4, unit: "PT" },
              borderBottom: {
                color: { color: { rgbColor: { red: 0.06, green: 0.09, blue: 0.16 } } },
                width: { magnitude: 1.5, unit: "PT" },
                padding: { magnitude: 3, unit: "PT" },
                dashStyle: "SOLID",
              },
            },
            fields: "spaceBelow,borderBottom",
          },
        });
      }

      if (footerId) {
        const footerText = `${profile.namaLembaga || "SPPG"}${
          profile.idSPPG ? ` (ID: ${profile.idSPPG})` : ""
        } • Arsip Resmi SISPERMBG • ${paperSize} ${
          orientation === "landscape" ? "Lanskap" : "Potret"
        }`;
        headerRequests.push(
          {
            insertText: {
              location: { segmentId: footerId, index: 0 },
              text: footerText,
            },
          },
          {
            updateParagraphStyle: {
              range: { segmentId: footerId, startIndex: 0, endIndex: footerText.length },
              paragraphStyle: { alignment: "CENTER" },
              fields: "alignment",
            },
          },
          {
            updateTextStyle: {
              range: { segmentId: footerId, startIndex: 0, endIndex: footerText.length },
              textStyle: {
                fontSize: { magnitude: 7.5, unit: "PT" },
                weightedFontFamily: { fontFamily: "Arial" },
                foregroundColor: {
                  color: { rgbColor: { red: 0.39, green: 0.45, blue: 0.55 } },
                },
              },
              fields: "fontSize,weightedFontFamily,foregroundColor",
            },
          }
        );
      }

      if (headerRequests.length > 0) {
        await fetch(docsEndpoint, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ requests: headerRequests }),
        }).catch(() => {});
      }
    } else if (styleRes.status === 403) {
      console.warn("Google Docs batchUpdate style returned 403; continuing with created Google Doc.");
    }
  } catch {
    // Non-fatal style/header refinement
  }

  const editUrl =
    created.webViewLink ||
    `https://docs.google.com/document/d/${encodeURIComponent(created.id)}/edit`;
  const printPreviewUrl = `https://docs.google.com/document/d/${encodeURIComponent(created.id)}/preview`;

  return {
    documentId: created.id,
    title: created.name || safeTitle,
    editUrl,
    printPreviewUrl,
    folderId: targetFolder.id,
    folderName: targetFolder.name,
    folderWebViewLink: targetFolder.webViewLink,
    hierarchyPath,
    orgFolderLink,
    userFolderLink,
    permissionResult,
    paperSize,
    orientation,
    includedSections: orderedFolders,
    dayCount: filteredDays.length,
    createdAt: new Date().toLocaleString("id-ID"),
  };
}
