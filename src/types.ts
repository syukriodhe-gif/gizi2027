/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type KopDocKey =
  | "profil"
  | "dashboard"
  | "penerima"
  | "menu"
  | "foodcost"
  | "nota"
  | "ikss"
  | "sop"
  | "cekgizi"
  | "arsip";

export interface UnifiedKopConfig {
  leftLogoWidth: number; // px, 32..120
  rightLogoWidth: number; // px, 32..120
  linkLeftLogo: boolean;
  linkRightLogo: boolean;
  linkedDocs: Record<KopDocKey, boolean>;
  autoPrintFormat: boolean; // Auto Arial + adaptive font + auto Portrait/Landscape
}

export const DEFAULT_UNIFIED_KOP_CONFIG: UnifiedKopConfig = {
  leftLogoWidth: 56,
  rightLogoWidth: 56,
  linkLeftLogo: true,
  linkRightLogo: true,
  linkedDocs: {
    profil: true,
    dashboard: true,
    penerima: true,
    menu: true,
    foodcost: true,
    nota: true,
    ikss: true,
    sop: true,
    cekgizi: true,
    arsip: true,
  },
  autoPrintFormat: true,
};

export type TtdSignerKey =
  | "kepala"
  | "ahliGizi"
  | "akuntan"
  | "yayasan"
  | "chef"
  | "asistenLapangan";

export interface TtdImageDimensions {
  height?: number; // px (32..140, default 64)
  maxWidth?: number; // px (80..260, default 170)
  scale?: number; // multiplier 0.6..2.0 (default 1)
  offsetY?: number; // px -16..16 (default 0)
}

export const DEFAULT_TTD_DIMENSIONS: Required<TtdImageDimensions> = {
  height: 64,
  maxWidth: 170,
  scale: 1,
  offsetY: 0,
};

export interface SPPGSignatureConfig {
  kotaTTD: string;
  showIdSppgFooter?: boolean;
  showKepala: boolean;
  showAhliGizi: boolean;
  showAkuntan: boolean;
  showYayasan: boolean;
  showChef?: boolean;
  showAsistenLapangan?: boolean;
  jabatanKepala: string;
  jabatanAhliGizi: string;
  jabatanAkuntan: string;
  jabatanYayasan: string;
  jabatanChef?: string;
  jabatanAsistenLapangan?: string;
  ttdImageKepala?: string;
  ttdImageAhliGizi?: string;
  ttdImageAkuntan?: string;
  ttdImageYayasan?: string;
  ttdImageChef?: string;
  ttdImageAsistenLapangan?: string;
  ttdSizes?: Partial<Record<TtdSignerKey, TtdImageDimensions>>;
  enabledDocs: Record<KopDocKey, boolean>;
}

export const DEFAULT_SIGNATURE_CONFIG: SPPGSignatureConfig = {
  kotaTTD: "",
  showIdSppgFooter: true,
  showKepala: true,
  showAhliGizi: true,
  showAkuntan: false,
  showYayasan: false,
  showChef: false,
  showAsistenLapangan: false,
  jabatanKepala: "Kepala Satuan Pelayanan Pemenuhan Gizi",
  jabatanAhliGizi: "Ahli Gizi / SPPI",
  jabatanAkuntan: "Akuntan SPPG",
  jabatanYayasan: "Ketua Yayasan",
  jabatanChef: "Juru Masak / Chef",
  jabatanAsistenLapangan: "Asisten Lapangan",
  ttdImageKepala: "",
  ttdImageAhliGizi: "",
  ttdImageAkuntan: "",
  ttdImageYayasan: "",
  ttdImageChef: "",
  ttdImageAsistenLapangan: "",
  ttdSizes: {},
  enabledDocs: {
    profil: true,
    dashboard: true,
    penerima: true,
    menu: true,
    foodcost: true,
    nota: true,
    ikss: true,
    sop: true,
    cekgizi: false,
    arsip: false,
  },
};

export interface SopOrganoleptikDishRow {
  id: string;
  namaHidangan: string;
  rasa: string;
  warna: string;
  aroma: string;
  tekstur: string;
  waktuUji: string;
  ket: string;
  manual?: boolean;
}

export interface SopOrganoleptikDayRecord {
  lampiranLabel?: string;
  kelompokSasaranLabel?: string;
  namaPemeriksa?: string;
  tempatPemeriksaan?: string;
  namaTempatPemeriksa?: string;
  tanggalLabel?: string;
  waktuJam?: string;
  zonaWaktu?: "WIB" | "WITA" | "WIT";
  jabatanPemeriksa?: string;
  signLocationDateLabel?: string;
  rows?: SopOrganoleptikDishRow[];
  kesimpulan?: "aman" | "tidak_aman" | "belum";
  blanko?: boolean;
  manualKesimpulan?: boolean;
  customRows?: boolean;
}

export interface SopSampelOfficerTeam {
  id: string;
  label: string;
  members: string[];
}

export interface SopSampelKloterItem {
  id?: string;
  tanggalLabel?: string;
  pengantaran?: string;
  namaPetugas?: string;
  namaMakanan?: string;
  parafChecked?: boolean;
}

export interface SopSampelRowRecord {
  tanggalLabel?: string;
  pengantaran?: string;
  namaPetugas?: string;
  namaMakanan?: string;
  parafChecked?: boolean;
  extraKloter?: SopSampelKloterItem[];
}

export interface SopPenyimpananRowRecord {
  kodeIdentitas?: string;
  jumlahSampel?: string;
  kondisi?: "OK" | "NOK" | "";
  namaPenanggungJawab?: string;
  masukTanggal?: string;
  masukJam?: string;
  keluarTanggal?: string;
  keluarJam?: string;
}

export interface SopSuhuDishRow {
  id: string;
  namaMakanan: string;
  suhu: string;
  manual?: boolean;
}

export interface SopSuhuDateRecord {
  tanggalLabel?: string;
  rows?: SopSuhuDishRow[];
  parafChecked?: boolean;
  customRows?: boolean;
}

export interface SopPemorsianRow {
  id: string;
  komponenMenu: string;
  standarGramasi: string;
  sampel1: string;
  sampel2: string;
  sampel3: string;
  rataRata: string;
  keterangan: string;
  manual?: boolean;
  manualRataRata?: boolean;
  manualKeterangan?: boolean;
}

export interface SopPemorsianDayRecord {
  lampiranLabel?: string;
  kelompokSasaranLabel?: string;
  namaSppg?: string;
  idSppg?: string;
  tanggalLabel?: string;
  siklusMenu?: string;
  pemeriksaPrefix?: string;
  jabatanPemeriksa?: string;
  namaPemeriksa?: string;
  rows?: SopPemorsianRow[];
  blanko?: boolean;
  customRows?: boolean;
}

export interface SopPendinginanRow {
  id: string;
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
  parafChecked?: boolean;
  manual?: boolean;
  manualQty?: boolean;
  manualTiming?: boolean;
}

export interface SopPendinginanDayRecord {
  kelompokSasaranLabel?: string;
  namaSppg?: string;
  tanggalLabel?: string;
  petugas?: string;
  verifikator?: string;
  juruMasakNama?: string;
  ahliGiziNama?: string;
  kepalaSppgNama?: string;
  rows?: SopPendinginanRow[];
  blanko?: boolean;
  customRows?: boolean;
}

export type SopSubTabId =
  | "organoleptik"
  | "pemorsian"
  | "sampel"
  | "penyimpanan"
  | "suhu_masak"
  | "pendinginan"
  | "suhu_ompreng";

export interface SopSampelPlanMetaOverride {
  lampiranLabel?: string;
  kelompokSasaranLabel?: string;
  nomorFull?: string;
  namaSppg?: string;
  idSppg?: string;
  periodeBulan?: string;
  tahun?: string;
}

export interface SopPenyimpananPlanMetaOverride {
  kelompokSasaranLabel?: string;
  bulanLabel?: string;
  tahunLabel?: string;
  sppgInfoLabel?: string;
  verifikatorJabatan?: string;
  verifikatorNama?: string;
}

export interface SopSuhuMetaOverride {
  bulanLabel?: string;
  kelompokSasaranLabel?: string;
  verifikatorJabatan?: string;
  verifikatorNama?: string;
}

export interface SopDataState {
  activeSubTab?: SopSubTabId;
  activeMonth?: string; // YYYY-MM
  dateMode?: "bulan_aktif" | "siklus";
  workDaysPerWeek?: 5 | 6 | 7;
  selectedPlanId?: string;
  selectedPlanIds?: string[];
  sasaranSelectionMode?: "kategori_pm" | "paket_menu";
  selectedCategoryIds?: string[];
  selectedSubTabs?: SopSubTabId[];
  showKop?: boolean;
  showDigitalTtd?: boolean;
  organoleptikSignatureMode?: "petugas" | "ttd_profil";
  organoleptikMeta?: {
    namaPemeriksa?: string;
    tempatPemeriksaan?: string;
    namaTempatPemeriksa?: string;
    waktuDefault?: string;
    zonaWaktu?: "WIB" | "WITA" | "WIT";
  };
  organoleptikByDate?: Record<string, SopOrganoleptikDayRecord>;
  pemorsianSignatureMode?: "pengawas_gizi" | "ttd_profil";
  pemorsianByDate?: Record<string, SopPemorsianDayRecord>;
  sampelNomorPrefix?: string;
  sampelTeams?: SopSampelOfficerTeam[];
  sampelMetaByPlan?: Record<string, SopSampelPlanMetaOverride>;
  sampelByDate?: Record<string, SopSampelRowRecord>;
  penyimpananDefaultJumlah?: string;
  penyimpananDefaultJamMasuk?: string;
  penyimpananDefaultJamKeluar?: string;
  penyimpananRetentionDays?: number;
  penyimpananSignatureMode?:
    | "verifikasi_gambar1"
    | "kotak_tabel"
    | "ttd_profil"
    | "kotak_verifikasi";
  penyimpananVerifikatorRole?: TtdSignerKey;
  penyimpananVerifikatorPrefix?: string;
  penyimpananMetaByPlan?: Record<string, SopPenyimpananPlanMetaOverride>;
  penyimpananByDate?: Record<string, SopPenyimpananRowRecord>;
  suhuSignatureMode?: "pengawas_gizi" | "ttd_profil";
  suhuVerifikatorRole?: TtdSignerKey;
  suhuRandomSeedNonce?: number;
  suhuMetaByKey?: Record<string, SopSuhuMetaOverride>;
  suhuMasakByDate?: Record<string, SopSuhuDateRecord>;
  suhuOmprengByDate?: Record<string, SopSuhuDateRecord>;
  pendinginanSignatureMode?: "tabel_3_kolom" | "ttd_profil";
  pendinginanByDate?: Record<string, SopPendinginanDayRecord>;
}

export interface IkssAkgOverride {
  label?: string;
  energi?: number;
  protein?: number;
  lemak?: number;
  kh?: number;
  serat?: number;
}

export interface IkssDailyPostMeta {
  posted: boolean;
  postedAt?: string;
  dateStr?: string;
  caption?: string;
  customMenuName?: string;
  updatedAt?: string;
}

export interface IkssIdentityOverride {
  namaLembaga?: string;
  idSPPG?: string;
  alamat?: string;
  kabKota?: string;
  provinsi?: string;
  namaAhliGizi?: string;
  noHpSPPI?: string;
}

export interface IkssDayOverride {
  tanggal?: string;
  dateStr?: string;
  namaMenu?: string;
  namaSppg?: string;
  idSppg?: string;
  energi?: number;
  protein?: number;
  lemak?: number;
  kh?: number;
  serat?: number;
  jumlahManfaat?: number;
  updatedAt?: string;
}

export interface IkssWorksheetConfig {
  id: string;
  title: string;
  sasaranIds: string[];
  foodCostTypes: string[];
  customDayCount?: number;
  akgOverride?: IkssAkgOverride;
}

export interface IkssDataState {
  selectedFoodCostTypes: string[];
  selectedSasaranIds: string[];
  customCategoryTitle?: string;
  customPeriodeLabel?: string;
  showKopOnIkss?: boolean;
  akgOverride?: IkssAkgOverride;
  /** Multi-worksheet configurations so users can view/print/archive several Kelompok Sasaran worksheets at once */
  worksheetConfigs?: IkssWorksheetConfig[];
  /** Optional IKSS-only overrides for SPPG identity block (defaults to SPPGProfile) */
  identityOverride?: IkssIdentityOverride;
  /** Manual per-day overrides for nutrition, PM count, menu name, date, and SPPG identity keyed by `${groupKey}__day_${hariKe}` */
  dayOverrides?: Record<string, IkssDayOverride>;
  /** Optional custom number of rows when user adds/adjusts rows manually */
  customDayCount?: number;
  /** Legacy inline photo map — automatically migrated into async IndexedDB + chunked cloud batches */
  photos: Record<string, string>;
  /** Lightweight per-day posting metadata keyed by `${groupKey}__day_${hariKe}` */
  dailyPosts?: Record<string, IkssDailyPostMeta>;
  /** Remember last active IKSS sub-tab */
  activeSubView?: "nilai_gizi" | "foto_menu";
  /** Optional 1-click auto-posting when uploading from camera/gallery */
  autoPostOnUpload?: boolean;
}

export type PanelLockKey =
  | "penerima"
  | "menu"
  | "foodcost"
  | "ikss"
  | "sop"
  | "notalogistik"
  | "schedule";

export type PanelLocksConfig = Partial<Record<PanelLockKey, boolean>>;

export const DEFAULT_PANEL_LOCKS: Record<PanelLockKey, boolean> = {
  penerima: false,
  menu: false,
  foodcost: false,
  ikss: false,
  sop: false,
  notalogistik: false,
  schedule: false,
};

export interface WorksheetChoiceItem {
  id: string;
  label: string;
  badge?: string;
  dotColor?: string;
  isActive?: boolean;
  targetDomId?: string;
}

export interface SPPGProfile {
  idSPPG?: string;
  namaLembaga: string;
  alamat: string;
  kabKota?: string;
  provinsi?: string;
  noHpSPPI?: string;
  namaKepala: string;
  namaAhliGizi: string;
  namaYayasan: string;
  ketuaYayasan: string;
  namaAkuntan: string;
  namaChef?: string;
  namaAsistenLapangan?: string;
  tahunAnggaran: string;
  periodeDates: string[]; // dynamic dates synchronized from Master Menu
  awalPeriodeBerikutnya: string;
  ttdConfig?: SPPGSignatureConfig;
  onboardingStep?: "sppg" | "penerima" | "done";
  onboardingCompleted?: boolean;
  sppgSavedAt?: string;
  pmSavedAt?: string;
  isLocked?: boolean;
  lockedAt?: string;
  panelLocks?: PanelLocksConfig;
  panelLockedAt?: Partial<Record<PanelLockKey, string>>;
  scheduleLockedDay?: number;
  lockedDatesByPanel?: Partial<Record<PanelLockKey, string[]>>;
}

export interface SekolahPM {
  id: string;
  namaSekolah: string;
  alamatDesa: string;
  porsiKecil: number; // TK/PAUD, SD 1-3
  porsiBesar: number; // SD 4-6, SMP, SMA
  alergi?: number;    // Jumlah siswa alergi
}

export interface TigaBPM {
  id: string;
  namaDesa: string;
  bumil: number;
  balita: number;
  busui: number;
  mpAsi?: number;    // PM PM-ASI
  alergi?: number;   // Jumlah PM 3B alergi
}

export type UraianKategoriPM =
  | "tk_paud_lb"
  | "sd_mi_slb"
  | "smp_mts_smplb"
  | "sma_smk_ma"
  | "pendidik"
  | "tenaga_kependidikan"
  | "posyandu_3b"
  | "sampel";

export interface UraianSasaranPM {
  id: string;
  nama: string; // Nama Sekolah, Nama Desa/Posyandu (3B), Tenaga Pendidikan, atau Sampel
  tipeUnit: "sekolah" | "tiga_b" | "tenaga" | "sampel";
  kategori: UraianKategoriPM;
  balitaTargetId?: "anak_balita" | "anak_balita_13_59" | "balita_6_11";
  bumil?: number; // Rincian Ibu Hamil (bagian dari Porsi Besar untuk unit 3B)
  busui?: number; // Rincian Ibu Menyusui (bagian dari Porsi Besar untuk unit 3B)
  porsiBesar: number;
  porsiKecil: number;
  alergiBesar: number;
  alergiKecil: number;
  sampelBesar: number;
  sampelKecil: number;
}

export interface KelompokSasaranPM {
  id: string;
  label: string;
  porsiKecil: number;
  porsiBesar: number;
  alergiKecil: number;
  alergiBesar: number;
}

export interface HariPM {
  hariKe: number;
  tanggal?: string;
  sasaran: KelompokSasaranPM[];
  uraian?: UraianSasaranPM[];
}

export interface MenuItem {
  namaMenu: string;
  karbohidrat: string;
  laukHewani: string;
  laukNabati: string;
  sayur: string;
  buah?: string;
  susu?: string;
  buahSusu: string;
  bahanList?: SandboxMenuCollectionItem[];
}

export type MasterMenuDurationType =
  | "1_hari"
  | "1_minggu"
  | "2_minggu"
  | "3_minggu"
  | "4_minggu"
  | "1_bulan";

export interface MasterMenuScheduleConfig {
  durationType: MasterMenuDurationType;
  startDate: string; // YYYY-MM-DD
  calendarMonth: string; // YYYY-MM (used when durationType === "1_bulan")
  workDaysPerWeek: 5 | 6 | 7;
  periodeDates?: string[];
  holidayDates?: string[];
}

export type MasterMenuDietType = "Standar" | "Alergi" | "Kering" | "MP-ASI";

export interface MasterMenuPlan {
  id: string;
  title: string;
  sasaranIds: string[];
  sasaranIdsByDate?: Record<string, string[]>;
  dietType: MasterMenuDietType;
  days: MenuItem[];
  daysByDate?: Record<string, MenuItem>;
}

export interface MasterMenu {
  usiaSekolah: MenuItem[];
  tigaB: MenuItem[];
  mpAsi: MenuItem[];
  usiaSekolahAlergi: MenuItem[];
  tigaBAlergi: MenuItem[];
  mpAsiAlergi: MenuItem[];
  scheduleConfig?: MasterMenuScheduleConfig;
  plans?: MasterMenuPlan[];
  activePlanId?: string;
  lastSentAt?: string;
}

export interface TKPIItem {
  id: string;
  no?: number;
  nama: string;
  sumber: string;
  kategori?: string;
  beratStandar?: number; // g
  bdd: number;       // %
  energi: number;    // kkal
  protein: number;   // g
  lemak: number;     // g
  kh: number;        // g
  serat: number;     // g
  abu: number;       // g
  ca: number;        // mg
  p: number;         // mg
  fe: number;        // mg
  na: number;        // mg
  k: number;         // mg
  cu: number;        // mg
  zn: number;        // mg
  retinol: number;   // mcg
  b_karoten: number; // mcg
  kartotal?: number; // mcg (KARTOTAL)
  thiamin: number;   // mg
  riboflavin: number;// mg
  niasin: number;    // mg
  vit_c: number;     // mg
  air?: number;      // g
  isCustom?: boolean;
}

export interface BahanMakananInput {
  id: string;
  tkpiId: string;
  nama?: string;
  beratBB: number; // gram
  urt: string;     // e.g. "1 gls", "1 ptg"
  hargaSatuan: number; // per Kg atau per Satuan
  bdd?: number;    // % (optional custom override)
  customSerat?: number; // g per porsi (optional manual Serat override)
  potong?: number | string; // potong per porsi
  ekor?: number | string;   // ekor per porsi
  buah?: number | string;   // buah per porsi
  butir?: number | string;  // butir per porsi
  formula?: "kg" | "potong" | "ekor" | "buah" | "butir"; // formula for total price calculation
  bufferBase?: "kg" | "potong" | "ekor" | "custom";
  bufferCustomVal?: string | number;
  jumlahBufferChoice?: string; // "auto" or format like "[kg|potong|ekor|custom]_[with|without]"
  jumlahBufferCustomVal?: string | number;
}

export interface FoodCostCategoryGroup {
  id: string;
  title: string;
  porsi: "besar" | "kecil";
  sasaranIds: string[];
}

export interface FoodCostCategoryEntry {
  id: string;
  title: string;
  porsi: "besar" | "kecil";
  sasaranIds: string[];
  bahanList: BahanMakananInput[];
  bufferPct?: number;
  customPmCount?: number;
  akgType?: string;
  akgMode?: string;
  nutrientModes?: Record<string, string>;
  customAkgValues?: Record<string, number>;
  kriteriaPm?: string;
  customMenuName?: string;
  masterMenuPlanId?: string;
}

export interface FoodCostDay {
  jenisMenu: "Basah" | "Alergi" | "Kering" | "MP-ASI" | "3B-Basah" | "3B-Alergi" | "3B-Kering";
  hariKe: number; // 1 to N
  namaMenu?: string;
  isCustomNamaMenu?: boolean;
  tanggal?: string;
  sasaranIds?: string[];
  masterMenuPlanId?: string;
  porsiBesarBahan: BahanMakananInput[];
  porsiKecilBahan: BahanMakananInput[];
  activeMode?: "porsi" | "kategori";
  categoryEntries?: FoodCostCategoryEntry[];
  bufferPct: number; // 2.5, 3, 5, or custom
  bumbuPct?: number; // default 10 or custom %
  customPmBesarCount?: number;
  customPmKecilCount?: number;
}

export interface CekGiziInput {
  id: string;
  namaMenu: string;
  tkpiId: string;
  berat: number; // gram (BB)
  urt: string;
  hargaSatuan?: number; // Rp per kg atau satuan
  bdd?: number; // % BDD (opsional)
}

export interface SandboxMenuCollectionItem {
  id: string;
  tkpiId: string;
  namaBahan: string;
  beratBB: number; // gram (Berat Bersih)
  urt: string;
  hargaSatuan?: number;
  bdd?: number;
  formula?: "kg" | "potong" | "ekor" | "buah" | "butir";
}

export interface SandboxMenuNutritionSummary {
  energi: number;
  protein: number;
  lemak: number;
  kh: number;
  serat: number;
  estHargaPorsi?: number;
}

export interface SandboxMenuCollection {
  id: string;
  namaMenu: string;
  sourceLabel?: string;
  masterMenuPlanId?: string;
  jenisMenu?: FoodCostDay["jenisMenu"];
  sasaranIds?: string[];
  rujukanAkgType?: string;
  items: SandboxMenuCollectionItem[];
  nutritionSummary?: SandboxMenuNutritionSummary;
  catatan?: string;
  savedAtIso: string;
  updatedAtIso: string;
}

export type StandarResepKategori =
  | "karbohidrat"
  | "protein_hewani"
  | "protein_nabati"
  | "sayur"
  | "buah"
  | "susu";

export interface StandarResepItem {
  id: string;
  tkpiId: string;
  namaBahan: string;
  beratBB: number; // gram (Berat Bersih)
  urt: string;
  hargaSatuan?: number;
  bdd?: number;
  formula?: "kg" | "potong" | "ekor" | "buah" | "butir";
}

export interface StandarResep {
  id: string;
  kategori: StandarResepKategori;
  kategoriList?: StandarResepKategori[];
  namaResep: string;
  targetPorsi?: "besar" | "kecil" | "umum";
  sasaranIds?: string[];
  items: StandarResepItem[];
  nutritionSummary?: SandboxMenuNutritionSummary;
  catatan?: string;
  savedAtIso: string;
  updatedAtIso: string;
}

export interface TargetAKG {
  label: string;
  energiMin: number;
  energiMax: number;
  proteinMin: number;
  lemakMin: number;
  khMin: number;
}

export interface SavedDocArchiveWorksheet {
  id?: string;
  title: string;
  subtitle?: string;
  subLabel?: string;
  sasaranLabel?: string;
  subType?: string;
  headers?: string[];
  columns?: string[];
  rows: Array<Array<string | number>>;
  summaryRows?: Array<Array<string | number>>;
  footerSummary?: string[];
  metaLines?: Array<{ label: string; value: string }>;
}

export interface SavedDocArchive {
  id: string;
  source: "ikss" | "sop";
  subType: string;
  title: string;
  periodeLabel: string;
  sppgName?: string;
  idSppg?: string;
  savedAt?: string;
  createdAt?: string;
  createdAtIso?: string;
  updatedAtMs?: number;
  isAutoArchive?: boolean;
  autoArchiveUpdatedAt?: string;
  worksheetCount?: number;
  sasaranSummary: string;
  worksheetConfigs?: IkssWorksheetConfig[];
  selectedPlanIds?: string[];
  selectedSubTabs?: SopSubTabId[];
  worksheets: SavedDocArchiveWorksheet[];
  restoreConfig?: {
    ikssDataPatch?: Partial<IkssDataState>;
    sopDataPatch?: Partial<SopDataState>;
  };
}
