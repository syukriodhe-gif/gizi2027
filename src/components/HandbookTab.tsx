import React, { useEffect, useMemo, useState } from "react";
import { compressCoverBackgroundImage, compressLogoImage } from "../utils/mediaCompress";
import {
  Award,
  Baby,
  Book,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Copy,
  DollarSign,
  Download,
  ExternalLink,
  FileText,
  GraduationCap,
  Image as ImageIcon,
  Info,
  Layers,
  Link2,
  Loader2,
  Pencil,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  Upload,
  Users,
  Utensils,
  X,
} from "lucide-react";
import {
  FoodCostDay,
  HariPM,
  IkssDataState,
  MasterMenu,
  SekolahPM,
  SopDataState,
  SPPGProfile,
  TigaBPM,
} from "../types";
import {
  createDefaultHandbookCoverState,
  generateHandbookCoverDocxBlob,
  getLiveMetricBoxForSection,
  HANDBOOK_COVER_ORDER,
  HANDBOOK_COVER_THEMES,
  HandbookCoverSectionId,
  HandbookCoverState,
  HandbookCoverTemplateStyle,
  HandbookCoverThemeId,
  HandbookLogoCrop,
  LiveHandbookCoverStats,
  normalizeLogoCrop,
} from "../lib/handbookCoverExport";
import {
  extractHandbookCoverToGoogleDocs,
  renderHandbookPosterToPng,
} from "../lib/handbookPosterCanvas";
import { connectGoogleDrive, DriveSessionInfo, getDriveSession } from "../lib/googleDrive";
import { JUKNIS_RUJUKAN_LIST } from "../tkpiData";
import WordPreviewModal, { WordDocxResult } from "./WordPreviewModal";
import type { WordOrientation, WordPaperSize } from "./WordDownloadControl";
import SaveLockStatusBar, { WorkspaceSaveSyncProps } from "./SaveLockStatusBar";

interface HandbookTabProps {
  profile?: SPPGProfile;
  kopLines?: [string, string, string, string];
  leftLogo?: string;
  rightLogo?: string;
  leftLogoCrop?: HandbookLogoCrop;
  rightLogoCrop?: HandbookLogoCrop;
  harianPM?: HariPM[];
  activeSekolahPM?: SekolahPM[];
  activeTigaBPM?: TigaBPM[];
  masterMenu?: MasterMenu;
  foodCostDays?: FoodCostDay[];
  ikssData?: IkssDataState;
  sopData?: SopDataState;
  paperSize?: "A4" | "F4";
  userEmail?: string | null;
  handbookCover?: HandbookCoverState | null;
  onHandbookCoverChange?: (next: HandbookCoverState) => void;
  saveSync?: WorkspaceSaveSyncProps;
}

interface HandbookGuideSection {
  id: string;
  title: string;
  category: "umum" | "panduan_fitur" | "gizi_standar";
  icon: React.ComponentType<{ className?: string }>;
  content: React.ReactNode;
}

const COVER_SECTION_ICONS: Record<
  HandbookCoverSectionId,
  React.ComponentType<{ className?: string }>
> = {
  cover_utama: Book,
  master_menu: Utensils,
  nilai_gizi: Award,
  food_cost: DollarSign,
  ikss: ShieldCheck,
  pm_peserta_didik: GraduationCap,
  pm_3b: Baby,
  formulir: ClipboardCheck,
};

const FALLBACK_SPPG_PROFILE: SPPGProfile = {
  idSPPG: "",
  namaLembaga: "SPPG Aktif",
  alamat: "",
  namaKepala: "",
  namaAhliGizi: "",
  namaYayasan: "",
  ketuaYayasan: "",
  namaAkuntan: "",
  tahunAnggaran: "2026",
  periodeDates: [],
  awalPeriodeBerikutnya: "",
};

async function readFileAsDataUrl(file: File, kind: "background" | "logo" = "logo"): Promise<string> {
  try {
    return kind === "background"
      ? await compressCoverBackgroundImage(file)
      : await compressLogoImage(file);
  } catch {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
      reader.onerror = () => reject(new Error("Gagal membaca berkas gambar."));
      reader.readAsDataURL(file);
    });
  }
}

export default function HandbookTab({
  profile = FALLBACK_SPPG_PROFILE,
  kopLines = [
    "BADAN GIZI NASIONAL",
    "SATUAN PELAYANAN PEMENUHAN GIZI",
    profile.namaLembaga || "SPPG AKTIF",
    profile.alamat || "",
  ],
  leftLogo = "",
  rightLogo = "",
  leftLogoCrop,
  rightLogoCrop,
  harianPM = [],
  activeSekolahPM = [],
  activeTigaBPM = [],
  masterMenu,
  foodCostDays = [],
  ikssData,
  sopData,
  paperSize = "A4",
  userEmail,
  handbookCover,
  onHandbookCoverChange,
  saveSync,
}: HandbookTabProps) {
  const storageKey = useMemo(() => {
    const cleanEmail = (userEmail || "default").trim().toLowerCase().replace(/[^a-z0-9._-]/g, "_");
    return `sisper_handbook_cover_v2_${cleanEmail}`;
  }, [userEmail]);

  const [coverState, setCoverState] = useState<HandbookCoverState>(() => {
    const defaults = createDefaultHandbookCoverState(profile);
    if (handbookCover && typeof handbookCover === "object") {
      return {
        ...defaults,
        ...handbookCover,
        sections: {
          ...defaults.sections,
          ...(handbookCover.sections || {}),
        },
      };
    }
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return defaults;
      const parsed = JSON.parse(raw) as Partial<HandbookCoverState>;
      return {
        ...defaults,
        ...parsed,
        sections: {
          ...defaults.sections,
          ...(parsed.sections || {}),
        },
      };
    } catch {
      return defaults;
    }
  });

  const lastExternalCoverSigRef = React.useRef<string>(
    handbookCover && typeof handbookCover === "object" ? JSON.stringify(handbookCover) : ""
  );
  const lastPushedCoverSigRef = React.useRef<string>("");
  const hasInitCoverOutboundRef = React.useRef<boolean>(false);
  const skipNextCoverPushRef = React.useRef<boolean>(false);

  useEffect(() => {
    if (!handbookCover || typeof handbookCover !== "object") return;
    const incomingSig = JSON.stringify(handbookCover);
    if (
      !incomingSig ||
      incomingSig === "{}" ||
      incomingSig === lastPushedCoverSigRef.current ||
      incomingSig === lastExternalCoverSigRef.current
    ) {
      return;
    }
    lastExternalCoverSigRef.current = incomingSig;
    skipNextCoverPushRef.current = true;
    const defaults = createDefaultHandbookCoverState(profile);
    setCoverState({
      ...defaults,
      ...handbookCover,
      sections: {
        ...defaults.sections,
        ...(handbookCover.sections || {}),
      },
    });
  }, [handbookCover]);

  useEffect(() => {
    const serialized = JSON.stringify(coverState);
    try {
      localStorage.setItem(storageKey, serialized);
    } catch {
      // ignore quota limits
    }
    if (!onHandbookCoverChange) return;
    if (!hasInitCoverOutboundRef.current) {
      hasInitCoverOutboundRef.current = true;
      lastPushedCoverSigRef.current = serialized;
      return;
    }
    if (skipNextCoverPushRef.current) {
      skipNextCoverPushRef.current = false;
      lastPushedCoverSigRef.current = serialized;
      return;
    }
    if (serialized === lastPushedCoverSigRef.current || serialized === lastExternalCoverSigRef.current) {
      return;
    }
    lastPushedCoverSigRef.current = serialized;
    onHandbookCoverChange(coverState);
  }, [storageKey, coverState, onHandbookCoverChange]);

  const [activeCoverId, setActiveCoverId] = useState<HandbookCoverSectionId | null>("cover_utama");
  const [activeGuideId, setActiveGuideId] = useState<string>("pengenalan");
  const [searchTerm, setSearchTerm] = useState<string>("");
  const [isEditingBannerTitle, setIsEditingBannerTitle] = useState<boolean>(false);
  const [coverPaperSize, setCoverPaperSize] = useState<"A4" | "F4">(paperSize);
  const [coverOrientation, setCoverOrientation] = useState<"portrait" | "landscape">("portrait");
  const [isExportingDocx, setIsExportingDocx] = useState<boolean>(false);
  const [isCoverPreviewOpen, setIsCoverPreviewOpen] = useState<boolean>(false);
  const [coverPreviewMode, setCoverPreviewMode] = useState<"single" | "all">("single");
  const [coverPreviewInitialResult, setCoverPreviewInitialResult] = useState<WordDocxResult | null>(null);
  const [isExportingPng, setIsExportingPng] = useState<boolean>(false);
  const [exportMessage, setExportMessage] = useState<{ type: "success" | "error"; text: string } | null>(
    null
  );

  // Poster preview data URL rendered dynamically from Canvas
  const [posterPreviewUrl, setPosterPreviewUrl] = useState<string>("");
  const [isRenderingPreview, setIsRenderingPreview] = useState<boolean>(false);

  // Google Docs Link extraction state (strictly in-memory token via getDriveSession)
  const [driveSession, setDriveSession] = useState<DriveSessionInfo | null>(() => getDriveSession());
  const [isConfirmDocsCoverOpen, setIsConfirmDocsCoverOpen] = useState<boolean>(false);
  const [docsUploadMode, setDocsUploadMode] = useState<"single" | "all">("single");
  const [isUploadingDocsCover, setIsUploadingDocsCover] = useState<boolean>(false);
  const [lastCoverDocsLink, setLastCoverDocsLink] = useState<{
    title: string;
    editUrl: string;
    previewUrl: string;
    folderLink?: string;
    hierarchyPath: string;
  } | null>(null);
  const [copiedLinkToast, setCopiedLinkToast] = useState<boolean>(false);

  useEffect(() => {
    setCoverPaperSize(paperSize);
  }, [paperSize]);

  useEffect(() => {
    const nextInst = profile.namaLembaga?.trim();
    const nextPrep = profile.namaAhliGizi?.trim() || profile.namaKepala?.trim();
    const nextPeriod = profile.tahunAnggaran?.trim()
      ? `Bulan Berjalan · TA ${profile.tahunAnggaran.trim()}`
      : "";
    setCoverState((prev) => {
      const needsInst =
        Boolean(nextInst) && (!prev.institutionName?.trim() || prev.institutionName === "SPPG Aktif");
      const needsPrep =
        Boolean(nextPrep) &&
        (!prev.preparedBy?.trim() || prev.preparedBy === "Tim Gizi & Operasional SPPG");
      const needsPeriod =
        Boolean(nextPeriod) && (!prev.periodLabel?.trim() || prev.periodLabel === "Bulan Berjalan");
      if (!needsInst && !needsPrep && !needsPeriod) return prev;
      return {
        ...prev,
        institutionName: needsInst ? nextInst! : prev.institutionName,
        preparedBy: needsPrep ? nextPrep! : prev.preparedBy,
        periodLabel: needsPeriod ? nextPeriod : prev.periodLabel,
      };
    });
  }, [profile.namaLembaga, profile.namaAhliGizi, profile.namaKepala, profile.tahunAnggaran]);

  const normalizedLeftCrop = useMemo(() => normalizeLogoCrop(leftLogoCrop), [leftLogoCrop]);
  const normalizedRightCrop = useMemo(() => normalizeLogoCrop(rightLogoCrop), [rightLogoCrop]);

  const liveStats: LiveHandbookCoverStats = useMemo(() => {
    const planDaysCount =
      masterMenu?.plans && masterMenu.plans.length > 0
        ? Math.max(...masterMenu.plans.map((p) => p.days?.length || 0))
        : masterMenu?.usiaSekolah?.length || 0;
    const cycleDaysCount = Math.max(harianPM.length, planDaysCount, foodCostDays.length);

    const menuPlansCount =
      masterMenu?.plans && masterMenu.plans.length > 0
        ? masterMenu.plans.reduce(
            (acc, p) =>
              acc +
              (p.days || []).filter(
                (m) => Boolean(m.namaMenu?.trim() || m.karbohidrat?.trim() || m.laukHewani?.trim())
              ).length,
            0
          )
        : (masterMenu?.usiaSekolah || []).filter(
            (m) => Boolean(m.namaMenu?.trim() || m.karbohidrat?.trim() || m.laukHewani?.trim())
          ).length;

    const foodCostCount = foodCostDays.reduce((acc, d) => {
      const catCount = d.categoryEntries?.length || 0;
      if (catCount > 0) return acc + catCount;
      const hasBesar = (d.porsiBesarBahan || []).length > 0 ? 1 : 0;
      const hasKecil = (d.porsiKecilBahan || []).length > 0 ? 1 : 0;
      return acc + hasBesar + hasKecil;
    }, 0);

    const pesertaDidikFromSekolah = activeSekolahPM.reduce(
      (sum, s) =>
        sum + (Number(s.porsiKecil) || 0) + (Number(s.porsiBesar) || 0) + (Number(s.alergi) || 0),
      0
    );
    const pesertaDidikFromHari =
      harianPM.length > 0
        ? Math.max(
            ...harianPM.map((h) => {
              const sList =
                h.uraian?.filter((u) => u.tipeUnit === "sekolah" || u.tipeUnit === "tenaga") || [];
              return sList.reduce(
                (s, u) =>
                  s +
                  (Number(u.porsiBesar) || 0) +
                  (Number(u.porsiKecil) || 0) +
                  (Number(u.alergiBesar) || 0) +
                  (Number(u.alergiKecil) || 0),
                0
              );
            })
          )
        : 0;
    const pesertaDidikTotal =
      pesertaDidikFromSekolah > 0 ? pesertaDidikFromSekolah : pesertaDidikFromHari;

    const tigaBFromMaster = activeTigaBPM.reduce(
      (sum, v) =>
        sum +
        (Number(v.bumil) || 0) +
        (Number(v.busui) || 0) +
        (Number(v.balita) || 0) +
        (Number(v.mpAsi) || 0) +
        (Number(v.alergi) || 0),
      0
    );
    const tigaBFromHari =
      harianPM.length > 0
        ? Math.max(
            ...harianPM.map((h) => {
              const bList = h.uraian?.filter((u) => u.tipeUnit === "tiga_b") || [];
              return bList.reduce(
                (s, u) =>
                  s +
                  (Number(u.porsiBesar) || 0) +
                  (Number(u.porsiKecil) || 0) +
                  (Number(u.alergiBesar) || 0) +
                  (Number(u.alergiKecil) || 0),
                0
              );
            })
          )
        : 0;
    const tigaBTotal = tigaBFromMaster > 0 ? tigaBFromMaster : tigaBFromHari;

    const ikssArchiveCount = Math.max(
      ikssData?.worksheetConfigs?.length || 0,
      Object.keys(ikssData?.dailyPosts || {}).length,
      ikssData ? 1 : 0
    );
    const sopRecordsCount =
      Object.keys(sopData?.organoleptikByDate || {}).length +
      Object.keys(sopData?.pemorsianByDate || {}).length +
      Object.keys(sopData?.sampelByDate || {}).length +
      Object.keys(sopData?.penyimpananByDate || {}).length +
      Object.keys(sopData?.suhuMasakByDate || {}).length +
      Object.keys(sopData?.pendinginanByDate || {}).length +
      Object.keys(sopData?.suhuOmprengByDate || {}).length;

    return {
      cycleDaysCount,
      menuPlansCount,
      foodCostCount,
      ikssArchiveCount,
      pesertaDidikTotal,
      pesertaDidikSchoolsCount: activeSekolahPM.length,
      tigaBTotal,
      tigaBVillagesCount: activeTigaBPM.length,
      sopRecordsCount,
    };
  }, [harianPM, masterMenu, foodCostDays, activeSekolahPM, activeTigaBPM, ikssData, sopData]);

  // Re-render poster preview whenever Poster BGN mode is active and inputs change
  useEffect(() => {
    if (!activeCoverId || coverState.templateStyle !== "poster_bgn") return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setIsRenderingPreview(true);
      try {
        const res = await renderHandbookPosterToPng({
          state: coverState,
          sectionId: activeCoverId,
          leftLogo,
          rightLogo,
          leftLogoCrop,
          rightLogoCrop,
          orientation: coverOrientation,
          stats: liveStats,
        });
        if (!cancelled) {
          setPosterPreviewUrl(res.dataUrl);
        }
      } catch {
        // ignore transient preview failures
      } finally {
        if (!cancelled) setIsRenderingPreview(false);
      }
    }, 120);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    activeCoverId,
    coverState,
    leftLogo,
    rightLogo,
    leftLogoCrop,
    rightLogoCrop,
    coverOrientation,
    liveStats,
  ]);

  const guideSections: HandbookGuideSection[] = useMemo(
    () => [
      {
        id: "pengenalan",
        title: "Pengenalan Sispber MBG",
        category: "umum",
        icon: Book,
        content: (
          <div className="space-y-4">
            <div className="p-4 bg-indigo-50 border border-indigo-100 rounded-xl flex items-start gap-3">
              <Award className="w-6 h-6 text-indigo-600 shrink-0 mt-0.5" />
              <div>
                <h4 className="font-extrabold text-slate-800 text-sm">
                  Sistem Informasi Perencanaan &amp; Pengendalian Anggaran (Sispber MBG)
                </h4>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Platform digital terintegrasi yang dirancang khusus untuk mendukung Satuan Pelayanan
                  Program Gizi (SPPG) seluruh Indonesia dalam merencanakan menu, menghitung kebutuhan gizi,
                  mengestimasi unit cost porsi, dan menghasilkan nota logistik pengadaan bahan pangan
                  kotor secara presisi 100% berdasarkan petunjuk teknis resmi.
                </p>
              </div>
            </div>

            <h4 className="font-extrabold text-slate-800 text-sm border-b border-slate-200 pb-1.5">
              Visi Utama Program
            </h4>
            <p className="text-xs text-slate-600 leading-relaxed">
              Menyediakan makanan bergizi seimbang secara rutin untuk meningkatkan kualitas kesehatan anak
              sekolah, balita, ibu hamil, dan ibu menyusui guna menekan angka stunting nasional serta
              mempersiapkan generasi unggul Indonesia Emas 2045.
            </p>

            <h4 className="font-extrabold text-slate-800 text-sm border-b border-slate-200 pb-1.5 mt-4">
              3 Pilar Utama Sispber
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="p-3 bg-white border border-slate-200 rounded-xl space-y-1 shadow-xs">
                <span className="text-[10px] font-bold text-indigo-600 uppercase">01. Perencanaan Gizi</span>
                <p className="text-xs font-bold text-slate-800">Sesuai AKG Kemenkes</p>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  Validasi kandungan makronutrien dan mikronutrien otomatis berdasarkan TKPI 2020.
                </p>
              </div>
              <div className="p-3 bg-white border border-slate-200 rounded-xl space-y-1 shadow-xs">
                <span className="text-[10px] font-bold text-indigo-600 uppercase">
                  02. Pengendalian Food Cost
                </span>
                <p className="text-xs font-bold text-slate-800">Efisiensi Anggaran</p>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  Estimasi biaya porsi bersih vs kotor, termasuk buffer penyusutan logistik secara transparan.
                </p>
              </div>
              <div className="p-3 bg-white border border-slate-200 rounded-xl space-y-1 shadow-xs">
                <span className="text-[10px] font-bold text-indigo-600 uppercase">03. Integrasi Logistik</span>
                <p className="text-xs font-bold text-slate-800">Otomatisasi Dokumen</p>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  Ekspor Nota Pesanan Logistik dalam hitungan detik untuk kebutuhan dapur per hari atau
                  gabungan.
                </p>
              </div>
            </div>
          </div>
        ),
      },
      {
        id: "juknis_standar",
        title: "Standar & Juknis Gizi",
        category: "gizi_standar",
        icon: BookOpen,
        content: (
          <div className="space-y-4">
            <p className="text-xs text-slate-600 leading-relaxed">
              Sesuai petunjuk teknis Badan Gizi Nasional No. 401.1/2025, setiap kelompok penerima manfaat
              memiliki target Angka Kecukupan Gizi (AKG) dan standar pemenuhan bahan makanan pokok yang
              telah disesuaikan:
            </p>

            <div className="overflow-x-auto border border-slate-400 rounded-xl shadow-xs">
              <table className="w-full text-center text-[11px] border-collapse">
                <thead>
                  <tr className="bg-[#92D050] text-slate-900 font-bold">
                    <th rowSpan={2} className="border border-slate-700 px-2 py-2 w-10">
                      No.
                    </th>
                    <th rowSpan={2} className="border border-slate-700 px-3 py-2 text-left min-w-[190px]">
                      Kelompok Sasaran
                    </th>
                    <th rowSpan={2} className="border border-slate-700 px-2.5 py-2">
                      Pendistribusian
                      <br />
                      MBG
                    </th>
                    <th rowSpan={2} className="border border-slate-700 px-2.5 py-2">
                      Rujukan %
                      <br />
                      AKG
                    </th>
                    <th colSpan={2} className="border border-slate-700 px-2 py-1.5">
                      Energi (kkal)
                    </th>
                    <th colSpan={2} className="border border-slate-700 px-2 py-1.5">
                      Protein (g)
                    </th>
                    <th colSpan={2} className="border border-slate-700 px-2 py-1.5">
                      Lemak (g)
                    </th>
                    <th colSpan={2} className="border border-slate-700 px-2 py-1.5">
                      KH (g)
                    </th>
                  </tr>
                  <tr className="bg-[#92D050] text-slate-900 font-bold">
                    <th className="border border-slate-700 px-2 py-1">Minimal</th>
                    <th className="border border-slate-700 px-2 py-1">Maximal</th>
                    <th className="border border-slate-700 px-2 py-1">Minimal</th>
                    <th className="border border-slate-700 px-2 py-1">Maximal</th>
                    <th className="border border-slate-700 px-2 py-1">Minimal</th>
                    <th className="border border-slate-700 px-2 py-1">Maximal</th>
                    <th className="border border-slate-700 px-2 py-1">Minimal</th>
                    <th className="border border-slate-700 px-2 py-1">Maximal</th>
                  </tr>
                </thead>
                <tbody className="bg-white text-slate-900 font-mono tabular-nums">
                  {JUKNIS_RUJUKAN_LIST.map((row) => {
                    const fmtNum = (n: number) => n.toLocaleString("id-ID", { maximumFractionDigits: 1 });
                    return (
                      <tr key={row.id} className="hover:bg-lime-50/60 transition-colors">
                        <td className="border border-slate-700 px-2 py-1.5 font-sans font-medium">
                          {row.no}
                        </td>
                        <td className="border border-slate-700 px-3 py-1.5 text-left font-sans font-semibold text-slate-900">
                          {row.kelompok}
                        </td>
                        <td className="border border-slate-700 px-2 py-1.5 font-sans">
                          {row.distribusi}
                        </td>
                        <td className="border border-slate-700 px-2 py-1.5 font-sans">
                          {row.rujukanAkg}
                        </td>
                        <td className="border border-slate-700 px-2 py-1.5">{fmtNum(row.energiMin)}</td>
                        <td className="border border-slate-700 px-2 py-1.5">{fmtNum(row.energiMax)}</td>
                        <td className="border border-slate-700 px-2 py-1.5">{fmtNum(row.proteinMin)}</td>
                        <td className="border border-slate-700 px-2 py-1.5">{fmtNum(row.proteinMax)}</td>
                        <td className="border border-slate-700 px-2 py-1.5">{fmtNum(row.lemakMin)}</td>
                        <td className="border border-slate-700 px-2 py-1.5">{fmtNum(row.lemakMax)}</td>
                        <td className="border border-slate-700 px-2 py-1.5">{fmtNum(row.khMin)}</td>
                        <td className="border border-slate-700 px-2 py-1.5">{fmtNum(row.khMax)}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="bg-[#92D050] text-slate-900 font-bold italic">
                    <td colSpan={12} className="border border-slate-700 px-3 py-2 text-center font-sans">
                      Perhitungan Standar Gizi MBG Mengikuti Peraturan Kementerian Kesehatan Nomor 28 Tahun 2019
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl space-y-1.5">
              <h5 className="text-xs font-extrabold text-amber-800 flex items-center gap-1.5">
                <Info className="w-4 h-4 text-amber-600" /> Catatan Penting Mengenai BDD &amp; Berat Kotor (BK)
              </h5>
              <p className="text-[11px] text-amber-700 leading-relaxed">
                Dapur SPPG memesan bahan pangan dalam bentuk kotor (misalnya ayam utuh dengan tulang, wortel
                dengan ujung kulit). Perhitungan logistik menggunakan rumus:{" "}
                <strong className="font-mono text-xs bg-white px-1.5 py-0.5 rounded border border-amber-200 mt-1 inline-block">
                  Berat Kotor (BK) = Berat Bersih (BB) / (BDD%)
                </strong>
                <br />
                Sispber secara otomatis menarik persentase BDD dari database TKPI 2020 Kemenkes namun tetap
                memberikan fleksibilitas kustomisasi di tabel Food Cost jika diperlukan.
              </p>
            </div>
          </div>
        ),
      },
      {
        id: "alur_aplikasi",
        title: "Panduan Fitur & Alur Kerja",
        category: "panduan_fitur",
        icon: ClipboardList,
        content: (
          <div className="space-y-4">
            <p className="text-xs text-slate-600 leading-relaxed">
              Untuk merancang anggaran harian SPPG secara terstruktur, ikuti langkah-langkah di bawah ini:
            </p>

            <div className="space-y-3">
              {[
                {
                  num: 1,
                  icon: Settings,
                  title: "Atur Profil & Tanggal Siklus",
                  desc: "Gunakan tab Profil SPPG untuk mendefinisikan identitas satuan pelayanan Anda, kapasitas produksi, dan tanggal mulai siklus menu.",
                },
                {
                  num: 2,
                  icon: Users,
                  title: "Tentukan Jumlah Penerima Manfaat",
                  desc: "Di tab Penerima Manfaat, masukkan jumlah penerima riil (Peserta Didik & Kelompok 3B) di wilayah Anda sebagai basis pengali kuantitas logistik harian.",
                },
                {
                  num: 3,
                  icon: Utensils,
                  title: "Periksa Master Menu 10 Hari Kerja",
                  desc: "Buka Master Menu untuk mengamati komponen karbohidrat, lauk hewani, lauk nabati, sayur, dan buah/susu untuk setiap hari beserta menu diet alergi.",
                },
                {
                  num: 4,
                  icon: DollarSign,
                  title: "Susun Anggaran pada Food Cost",
                  desc: "Di tab Food Cost, petakan bahan makanan ke basis data TKPI menggunakan tombol Salin ke Food Costing agar porsi, BB, BK, dan unit cost terhitung otomatis.",
                },
                {
                  num: 5,
                  icon: FileText,
                  title: "Nota Pesanan Logistik & Ekspor Terpusat di Arsip Dokumen",
                  desc: "Gabungkan arsip lengkap seluruh panel di tab Arsip Dokumen dan unduh langsung dokumen Word (.DOCX) atau ekstrak Google Docs dengan KOP pada setiap halaman.",
                },
              ].map((step) => {
                const StepIcon = step.icon;
                return (
                  <div
                    key={step.num}
                    className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 flex items-start gap-3"
                  >
                    <div className="w-6 h-6 rounded-full bg-indigo-600 text-[11px] font-black text-white flex items-center justify-center shrink-0 mt-0.5">
                      {step.num}
                    </div>
                    <div className="space-y-1">
                      <h5 className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                        <StepIcon className="w-3.5 h-3.5 text-indigo-600" />
                        {step.title}
                      </h5>
                      <p className="text-[11px] text-slate-600 leading-relaxed">{step.desc}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ),
      },
      {
        id: "panduan_sppg",
        title: "Profil & Penerima Manfaat",
        category: "panduan_fitur",
        icon: Users,
        content: (
          <div className="space-y-3">
            <h4 className="font-extrabold text-slate-800 text-sm">Penyusunan Kapasitas SPPG</h4>
            <p className="text-xs text-slate-600 leading-relaxed">
              Data profil SPPG mencakup nama penanggung jawab, kontak, alamat, serta detail rekening bank.
              Selain itu, tab ini juga mengelola <strong>Kapasitas Dapur Utama</strong> untuk mengukur
              efisiensi kerja.
            </p>
            <p className="text-xs text-slate-600 leading-relaxed">
              Jumlah Penerima Manfaat diatur secara terpisah untuk:
            </p>
            <ul className="list-disc pl-5 text-xs text-slate-600 space-y-1 leading-relaxed">
              <li>
                <strong>Usia Sekolah / Peserta Didik</strong>: Porsi Besar (Siswa SD Kelas Tinggi, SMP, SMA,
                Pendidik) dan Porsi Kecil (Siswa PAUD/TK, SD Kelas Rendah).
              </li>
              <li>
                <strong>Kelompok 3B (Bumil, Busui, Balita)</strong>: Porsi Besar untuk Ibu Hamil &amp;
                Menyusui, serta Porsi Kecil untuk Balita usia 6–11 &amp; 13–59 bulan.
              </li>
            </ul>
            <div className="p-3 bg-indigo-50 border border-indigo-100 rounded-xl mt-3">
              <span className="text-[10px] font-extrabold text-indigo-700 uppercase block">Kiat Cepat</span>
              <p className="text-xs text-indigo-900 font-medium leading-relaxed mt-0.5">
                Jika ada perubahan jumlah sasaran penerima manfaat di hari tertentu, Anda dapat menyesuaikan
                jumlah porsi sasaran khusus hari tersebut langsung pada input kustom di menu{" "}
                <strong>Food Cost</strong> tanpa mengubah basis data master profil.
              </p>
            </div>
          </div>
        ),
      },
      {
        id: "nutrisi_tkpi",
        title: "TKPI & Sandbox Gizi",
        category: "gizi_standar",
        icon: Search,
        content: (
          <div className="space-y-4">
            <p className="text-xs text-slate-600 leading-relaxed">
              Basis data pangan utama yang ditanamkan dalam aplikasi berasal dari{" "}
              <strong>Tabel Komposisi Pangan Indonesia (TKPI) Kemenkes RI</strong>.
            </p>

            <h4 className="font-extrabold text-slate-800 text-sm border-b border-slate-200 pb-1">
              Fitur Database TKPI 2020
            </h4>
            <p className="text-xs text-slate-600 leading-relaxed">
              Anda dapat melihat kandungan energi, protein, lemak, karbohidrat, besi (Fe), kalsium, vitamin A,
              vitamin C, dan serat untuk tiap 100g berat dapat dimakan (BDD) bahan makanan.
            </p>

            <h4 className="font-extrabold text-slate-800 text-sm border-b border-slate-200 pb-1">
              Kegunaan Sandbox Gizi
            </h4>
            <p className="text-xs text-slate-600 leading-relaxed">
              Sandbox Gizi adalah laboratorium uji coba menu bebas agar ahli gizi SPPG dapat merancang
              komposisi bahan dan porsi sebelum dipublikasikan ke Master Menu resmi.
            </p>
          </div>
        ),
      },
    ],
    []
  );

  const normalizedQuery = searchTerm.trim().toLowerCase();

  const filteredCovers = useMemo(() => {
    return HANDBOOK_COVER_ORDER.map((id) => coverState.sections[id]).filter((sec) => {
      if (!normalizedQuery) return true;
      return (
        sec.sidebarLabel.toLowerCase().includes(normalizedQuery) ||
        sec.sectionTitle.toLowerCase().includes(normalizedQuery) ||
        sec.sectionKicker.toLowerCase().includes(normalizedQuery) ||
        coverState.handbookTitle.toLowerCase().includes(normalizedQuery)
      );
    });
  }, [coverState, normalizedQuery]);

  const filteredGuides = useMemo(() => {
    return guideSections.filter((s) => {
      if (!normalizedQuery) return true;
      return s.title.toLowerCase().includes(normalizedQuery) || s.id.toLowerCase().includes(normalizedQuery);
    });
  }, [guideSections, normalizedQuery]);

  const activeCover = activeCoverId ? coverState.sections[activeCoverId] : null;
  const selectedGuide = guideSections.find((s) => s.id === activeGuideId) || guideSections[0];
  const activeTheme = HANDBOOK_COVER_THEMES[coverState.themeId] || HANDBOOK_COVER_THEMES.indigo_bgn;

  const updateActiveCoverField = <K extends keyof HandbookCoverState["sections"][HandbookCoverSectionId]>(
    field: K,
    value: HandbookCoverState["sections"][HandbookCoverSectionId][K]
  ) => {
    if (!activeCoverId) return;
    setCoverState((prev) => ({
      ...prev,
      sections: {
        ...prev.sections,
        [activeCoverId]: {
          ...prev.sections[activeCoverId],
          [field]: value,
        },
      },
    }));
  };

  const updateHighlightAt = (idx: 0 | 1 | 2, value: string) => {
    if (!activeCoverId) return;
    setCoverState((prev) => {
      const current = prev.sections[activeCoverId];
      const nextHighlights: [string, string, string] = [...current.highlights] as [
        string,
        string,
        string,
      ];
      nextHighlights[idx] = value;
      return {
        ...prev,
        sections: {
          ...prev.sections,
          [activeCoverId]: {
            ...current,
            highlights: nextHighlights,
          },
        },
      };
    });
  };

  const updateLeftClipboardItemAt = (idx: 0 | 1 | 2 | 3, value: string) => {
    if (!activeCoverId) return;
    setCoverState((prev) => {
      const current = prev.sections[activeCoverId];
      const nextItems = [...current.leftClipboardItems] as [string, string, string, string];
      nextItems[idx] = value;
      return {
        ...prev,
        sections: {
          ...prev.sections,
          [activeCoverId]: {
            ...current,
            leftClipboardItems: nextItems,
          },
        },
      };
    });
  };

  const updateRightClipboardColAt = (idx: 0 | 1 | 2, value: string) => {
    if (!activeCoverId) return;
    setCoverState((prev) => {
      const current = prev.sections[activeCoverId];
      const nextCols = [...current.rightClipboardCols] as [string, string, string];
      nextCols[idx] = value;
      return {
        ...prev,
        sections: {
          ...prev.sections,
          [activeCoverId]: {
            ...current,
            rightClipboardCols: nextCols,
          },
        },
      };
    });
  };

  const handleResetCoverDefaults = () => {
    setCoverState(createDefaultHandbookCoverState(profile));
    setExportMessage({
      type: "success",
      text: "Seluruh judul dan isi Cover Handbook dikembalikan ke pengaturan default.",
    });
  };

  const handleDownloadPosterPng = async () => {
    if (!activeCoverId) return;
    setExportMessage(null);
    setIsExportingPng(true);
    try {
      const { blob } = await renderHandbookPosterToPng({
        state: coverState,
        sectionId: activeCoverId,
        leftLogo,
        rightLogo,
        leftLogoCrop,
        rightLogoCrop,
        orientation: coverOrientation,
        stats: liveStats,
      });
      const safeTitle = (coverState.sections[activeCoverId].sectionTitle || activeCoverId)
        .replace(/[^a-zA-Z0-9_-]+/g, "_")
        .slice(0, 50);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `Cover_${safeTitle}_${coverOrientation === "landscape" ? "Lanskap" : "Potret"}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      setExportMessage({
        type: "success",
        text: `Gambar Cover PNG (${coverState.sections[activeCoverId].sectionTitle}) berhasil diunduh.`,
      });
    } catch (err: any) {
      setExportMessage({
        type: "error",
        text: err?.message || "Gagal mengunduh gambar cover PNG.",
      });
    } finally {
      setIsExportingPng(false);
    }
  };

  const buildCoverDocxForPreview = async (
    mode: "single" | "all",
    pSize: WordPaperSize,
    orient: WordOrientation
  ): Promise<WordDocxResult> => {
    const targetIds = mode === "all" ? HANDBOOK_COVER_ORDER : [activeCoverId || "cover_utama"];
    const posterPngs: Partial<Record<HandbookCoverSectionId, Uint8Array>> = {};

    if (coverState.templateStyle === "poster_bgn") {
      for (const id of targetIds) {
        const rendered = await renderHandbookPosterToPng({
          state: coverState,
          sectionId: id,
          leftLogo,
          rightLogo,
          leftLogoCrop,
          rightLogoCrop,
          orientation: orient,
          stats: liveStats,
        });
        posterPngs[id] = rendered.bytes;
      }
    }

    return await generateHandbookCoverDocxBlob({
      state: coverState,
      sectionIds: targetIds,
      profile,
      kopLines,
      leftLogo,
      rightLogo,
      leftLogoCrop,
      rightLogoCrop,
      paperSize: pSize,
      orientation: orient,
      stats: liveStats,
      posterPngs: coverState.templateStyle === "poster_bgn" ? posterPngs : undefined,
    });
  };

  const handleExportCoverDocx = async (mode: "single" | "all") => {
    setExportMessage(null);
    setIsExportingDocx(true);
    setCoverPreviewMode(mode);
    try {
      const result = await buildCoverDocxForPreview(mode, coverPaperSize, coverOrientation);
      setCoverPreviewInitialResult(result);
      setIsCoverPreviewOpen(true);
    } catch (err: any) {
      setExportMessage({
        type: "error",
        text: err?.message || "Gagal menyiapkan pratinjau file Word Cover Handbook.",
      });
    } finally {
      setIsExportingDocx(false);
    }
  };

  const handleOpenDocsCoverConfirm = async (mode: "single" | "all") => {
    setExportMessage(null);
    setDocsUploadMode(mode);
    if (!driveSession) {
      try {
        const session = await connectGoogleDrive(userEmail || undefined, {
          bindToUserEmail: true,
        });
        setDriveSession(session);
        setIsConfirmDocsCoverOpen(true);
      } catch (err: any) {
        setExportMessage({
          type: "error",
          text: err?.message || "Gagal menghubungkan Google Docs/Drive.",
        });
      }
      return;
    }
    setIsConfirmDocsCoverOpen(true);
  };

  const handleExecuteUploadCoverDocs = async () => {
    if (!driveSession) return;
    setIsUploadingDocsCover(true);
    setExportMessage(null);
    try {
      const targetIds =
        docsUploadMode === "all" ? HANDBOOK_COVER_ORDER : [activeCoverId || "cover_utama"];
      const res = await extractHandbookCoverToGoogleDocs({
        accessToken: driveSession.accessToken,
        state: coverState,
        sectionIds: targetIds,
        leftLogo,
        rightLogo,
        leftLogoCrop,
        rightLogoCrop,
        orientation: coverOrientation,
        paperSize: coverPaperSize,
        stats: liveStats,
        userEmail: driveSession.email || userEmail || undefined,
        sppgName: coverState.institutionName || profile.namaLembaga,
      });
      setLastCoverDocsLink(res);
      setIsConfirmDocsCoverOpen(false);
      setExportMessage({
        type: "success",
        text: `Cover berhasil dibuat di Google Docs (${res.hierarchyPath}).`,
      });
    } catch (err: any) {
      setExportMessage({
        type: "error",
        text: err?.message || "Gagal membuat link Google Docs Cover.",
      });
      setIsConfirmDocsCoverOpen(false);
    } finally {
      setIsUploadingDocsCover(false);
    }
  };

  const handleCopyCoverLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLinkToast(true);
      setTimeout(() => setCopiedLinkToast(false), 2500);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const livePreviewMetrics = activeCover
    ? getLiveMetricBoxForSection(activeCover.id, liveStats, coverState.editionLabel)
    : [];

  return (
    <div className="space-y-6" id="handbook-tab-container">
      {/* Top Banner — Editable Handbook Title & Instant Summary */}
      <div
        className={`bg-gradient-to-r ${activeTheme.previewGradient} p-6 rounded-2xl text-white shadow-md relative overflow-hidden`}
      >
        <div className="absolute right-0 top-0 bottom-0 opacity-10 flex items-center justify-center pointer-events-none pr-10">
          <Book className="w-48 h-48" />
        </div>
        <div className="max-w-3xl relative z-10 space-y-2">
          <div className="text-[11px] font-bold text-indigo-200 tracking-wide">
            Pusat Cover &amp; Dokumentasi · {coverState.editionLabel} · {coverState.periodLabel}
          </div>

          {isEditingBannerTitle ? (
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1">
              <input
                type="text"
                value={coverState.handbookTitle}
                onChange={(e) =>
                  setCoverState((prev) => ({ ...prev, handbookTitle: e.target.value }))
                }
                placeholder="Masukkan Judul Handbook..."
                className="w-full sm:flex-1 px-3.5 py-2 rounded-xl bg-white text-slate-900 font-black text-base md:text-lg focus:outline-none focus:ring-2 focus:ring-indigo-300"
              />
              <button
                type="button"
                onClick={() => setIsEditingBannerTitle(false)}
                className="px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-extrabold cursor-pointer shrink-0"
              >
                Simpan Judul
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-xl md:text-2xl font-black tracking-tight font-sans text-balance">
                {coverState.handbookTitle || "HANDBOOK OPERASIONAL SPPG"}
              </h2>
              <button
                type="button"
                onClick={() => setIsEditingBannerTitle(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/20 text-white text-xs font-bold transition cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
                Edit Judul Handbook
              </button>
            </div>
          )}

          <p className="text-xs text-slate-200/90 leading-relaxed max-w-2xl">
            {coverState.handbookSubtitle}
          </p>
        </div>
      </div>

      <SaveLockStatusBar
        saveSync={saveSync}
        variant="banner"
        className="no-print"
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Sidebar Navigation */}
        <div className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-5">
          <div className="space-y-1.5">
            <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
              Pencarian
            </h3>
            <div className="relative">
              <input
                type="text"
                placeholder="Cari cover bagian atau topik panduan..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full text-xs bg-slate-50 border border-slate-200 rounded-xl py-2.5 pl-3 pr-8 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white text-slate-800 placeholder:text-slate-400"
              />
              <Search className="w-4 h-4 text-slate-400 absolute right-2.5 top-3" />
            </div>
          </div>

          {/* Group 1: Cover Handbook & 7 Section Covers */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-indigo-700">
                Cover Handbook &amp; Bagian
              </h3>
              <span className="text-[11px] font-semibold text-slate-400">8 Halaman</span>
            </div>
            <div className="space-y-1.5">
              {filteredCovers.map((sec) => {
                const IconComp = COVER_SECTION_ICONS[sec.id] || Layers;
                const isSelected = activeCoverId === sec.id;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => setActiveCoverId(sec.id)}
                    className={`w-full text-left p-2.5 rounded-xl transition-all flex items-center justify-between group cursor-pointer ${
                      isSelected
                        ? "bg-indigo-600 text-white shadow-sm"
                        : "bg-slate-50 hover:bg-slate-100 text-slate-700 hover:text-slate-900 border border-slate-200/70"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <IconComp
                        className={`w-4 h-4 shrink-0 ${
                          isSelected ? "text-white" : "text-indigo-600"
                        }`}
                      />
                      <span className="text-xs font-extrabold truncate">{sec.sidebarLabel}</span>
                    </div>
                    <ChevronRight
                      className={`w-3.5 h-3.5 shrink-0 transition-transform ${
                        isSelected ? "text-white rotate-90" : "text-slate-400"
                      }`}
                    />
                  </button>
                );
              })}
            </div>
          </div>

          {/* Group 2: Technical Guide Topics */}
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
              Panduan Teknis Aplikasi
            </h3>
            <div className="space-y-1.5">
              {filteredGuides.map((sec) => {
                const IconComponent = sec.icon;
                const isSelected = activeCoverId === null && sec.id === activeGuideId;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => {
                      setActiveCoverId(null);
                      setActiveGuideId(sec.id);
                    }}
                    className={`w-full text-left p-2.5 rounded-xl transition-all flex items-center justify-between group cursor-pointer ${
                      isSelected
                        ? "bg-indigo-600 text-white shadow-sm"
                        : "bg-slate-50 hover:bg-slate-100 text-slate-700 hover:text-slate-900 border border-slate-200/70"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <IconComponent
                        className={`w-4 h-4 shrink-0 ${
                          isSelected ? "text-white" : "text-indigo-600"
                        }`}
                      />
                      <span className="text-xs font-extrabold truncate">{sec.title}</span>
                    </div>
                    <ChevronRight
                      className={`w-3.5 h-3.5 shrink-0 transition-transform ${
                        isSelected ? "text-white rotate-90" : "text-slate-400"
                      }`}
                    />
                  </button>
                );
              })}
              {filteredCovers.length === 0 && filteredGuides.length === 0 && (
                <p className="text-xs text-slate-400 text-center py-4">Topik tidak ditemukan.</p>
              )}
            </div>
          </div>

          <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
            <span className="text-[10px] font-extrabold text-slate-500 uppercase block">
              Butuh bantuan teknis?
            </span>
            <p className="text-[11px] text-slate-600 leading-relaxed">
              Jika menemui kendala dalam operasional, silakan hubungi tim IT BGN atau Pengawas SPPG
              Wilayah.
            </p>
            <a
              href="https://bgn.go.id"
              target="_blank"
              rel="noreferrer"
              className="text-[11px] text-indigo-600 font-bold hover:underline inline-flex items-center gap-1"
            >
              Kunjungi Situs Resmi BGN <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>

        {/* Right Workspace: Cover Designer & Preview OR Technical Guide */}
        <div className="lg:col-span-8 space-y-6">
          {activeCover ? (
            <>
              {/* Toolbar: Template Switcher & Export Options */}
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
                <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
                  <div>
                    <div className="text-[11px] font-bold text-indigo-600 uppercase tracking-wide">
                      Pembuat Cover Bergambar &amp; Tautan Google Docs
                    </div>
                    <h3 className="text-sm md:text-base font-extrabold text-slate-900">
                      {activeCover.sidebarLabel}
                    </h3>
                  </div>

                  {/* Template Style + Paper Controls */}
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center p-1 bg-slate-100 rounded-xl">
                      {(
                        [
                          { id: "poster_bgn", label: "Poster BGN Bergambar" },
                          { id: "indigo_card", label: "Kartu Indigo Resmi" },
                        ] as Array<{ id: HandbookCoverTemplateStyle; label: string }>
                      ).map((tpl) => (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() =>
                            setCoverState((prev) => ({ ...prev, templateStyle: tpl.id }))
                          }
                          className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer transition ${
                            coverState.templateStyle === tpl.id
                              ? "bg-indigo-600 text-white shadow-xs"
                              : "text-slate-600 hover:text-slate-900"
                          }`}
                        >
                          {tpl.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center p-1 bg-slate-100 rounded-xl">
                      {(["A4", "F4"] as const).map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => setCoverPaperSize(sz)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer transition ${
                            coverPaperSize === sz
                              ? "bg-white text-slate-900 shadow-xs"
                              : "text-slate-600 hover:text-slate-900"
                          }`}
                        >
                          {sz}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center p-1 bg-slate-100 rounded-xl">
                      <button
                        type="button"
                        onClick={() => setCoverOrientation("portrait")}
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer transition ${
                          coverOrientation === "portrait"
                            ? "bg-white text-slate-900 shadow-xs"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        Potret
                      </button>
                      <button
                        type="button"
                        onClick={() => setCoverOrientation("landscape")}
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer transition ${
                          coverOrientation === "landscape"
                            ? "bg-white text-slate-900 shadow-xs"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        Lanskap
                      </button>
                    </div>
                  </div>
                </div>

                {/* Primary Download & Google Docs Link Actions */}
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                  {coverState.templateStyle === "poster_bgn" && (
                    <button
                      type="button"
                      onClick={handleDownloadPosterPng}
                      disabled={isExportingPng}
                      className="px-3.5 py-2 bg-amber-400 hover:bg-amber-300 text-slate-950 rounded-xl text-xs font-black inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {isExportingPng ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ImageIcon className="w-3.5 h-3.5" />
                      )}
                      Unduh Gambar Cover (.PNG)
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleExportCoverDocx("single")}
                    disabled={isExportingDocx}
                    className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {isExportingDocx ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5" />
                    )}
                    Unduh Cover Ini (.DOCX)
                  </button>

                  <button
                    type="button"
                    onClick={() => handleExportCoverDocx("all")}
                    disabled={isExportingDocx}
                    className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {isExportingDocx ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Layers className="w-3.5 h-3.5" />
                    )}
                    Unduh Semua 8 Cover (.DOCX)
                  </button>

                  <button
                    type="button"
                    onClick={() => handleOpenDocsCoverConfirm("single")}
                    disabled={isUploadingDocsCover}
                    className="px-3.5 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    Buat Link Google Docs
                  </button>

                  <button
                    type="button"
                    onClick={() => handleOpenDocsCoverConfirm("all")}
                    disabled={isUploadingDocsCover}
                    className="px-3.5 py-2 bg-sky-50 hover:bg-sky-100 text-sky-900 border border-sky-200 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Link Google Docs (8 Cover)
                  </button>
                </div>

                {exportMessage && (
                  <div
                    className={`p-3 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 border ${
                      exportMessage.type === "success"
                        ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                        : "bg-rose-50 border-rose-200 text-rose-900"
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      {exportMessage.text}
                    </span>
                    <button
                      type="button"
                      onClick={() => setExportMessage(null)}
                      className="font-bold hover:underline cursor-pointer"
                    >
                      Tutup
                    </button>
                  </div>
                )}

                {lastCoverDocsLink && (
                  <div className="p-3.5 bg-sky-50 border border-sky-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <div className="space-y-0.5 min-w-0">
                      <div className="font-extrabold text-sky-950 truncate">
                        Tautan Google Docs Cover Siap: {lastCoverDocsLink.title}
                      </div>
                      <div className="text-[11px] text-sky-800 truncate">
                        Folder Drive: {lastCoverDocsLink.hierarchyPath}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <a
                        href={lastCoverDocsLink.editUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-1.5 bg-sky-600 hover:bg-sky-700 text-white font-bold rounded-lg inline-flex items-center gap-1"
                      >
                        Buka Google Docs <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                      <button
                        type="button"
                        onClick={() => handleCopyCoverLink(lastCoverDocsLink.editUrl)}
                        className="px-3 py-1.5 bg-white hover:bg-slate-50 border border-sky-300 text-sky-900 font-bold rounded-lg inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        {copiedLinkToast ? "Tersalin" : "Salin Link"}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Live Visual Cover Preview */}
              <div className="bg-slate-100/80 border border-slate-200 rounded-2xl p-4 md:p-6">
                {coverState.templateStyle === "poster_bgn" ? (
                  <div
                    className={`mx-auto bg-white border border-slate-300 shadow-lg rounded-xl overflow-hidden relative ${
                      coverOrientation === "landscape" ? "max-w-4xl" : "max-w-lg"
                    }`}
                  >
                    {isRenderingPreview && (
                      <div className="absolute top-3 right-3 z-20 px-2.5 py-1 bg-slate-900/75 text-white rounded-lg text-[10px] font-bold inline-flex items-center gap-1">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        Memperbarui Cover...
                      </div>
                    )}
                    {posterPreviewUrl ? (
                      <img
                        src={posterPreviewUrl}
                        alt={`Cover ${activeCover.sectionTitle}`}
                        className="w-full h-auto block"
                      />
                    ) : (
                      <div className="aspect-[3/4] flex flex-col items-center justify-center gap-2 text-slate-400 text-xs">
                        <Loader2 className="w-6 h-6 animate-spin text-indigo-600" />
                        <span>Menyiapkan gambar cover...</span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div
                    className={`mx-auto bg-white border border-slate-300 shadow-lg rounded-xl overflow-hidden flex flex-col justify-between transition-all ${
                      coverOrientation === "landscape"
                        ? "max-w-4xl min-h-[470px]"
                        : "max-w-2xl min-h-[680px]"
                    }`}
                  >
                    {/* Top Institutional Header Bar — 2 Centered Logos (BGN & SPPG) */}
                    <div className="px-6 py-4 border-b-2 border-slate-900 flex flex-col items-center justify-center gap-2 bg-white">
                      {(coverState.customLeftLogoUrl || leftLogo || coverState.customLogoUrl || rightLogo) && (
                        <div className="flex items-center justify-center gap-4">
                          {(coverState.customLeftLogoUrl || leftLogo) && (
                            <div className="w-12 h-12 shrink-0 flex items-center justify-center overflow-hidden rounded-full border border-amber-400/70 bg-white p-0.5">
                              <img
                                src={coverState.customLeftLogoUrl || leftLogo}
                                alt="Logo BGN"
                                className="w-full h-full object-contain"
                                style={
                                  !coverState.customLeftLogoUrl?.trim() && leftLogoCrop
                                    ? {
                                        clipPath: `inset(${normalizedLeftCrop.top}% ${normalizedLeftCrop.right}% ${normalizedLeftCrop.bottom}% ${normalizedLeftCrop.left}%)`,
                                      }
                                    : undefined
                                }
                              />
                            </div>
                          )}
                          {(coverState.customLogoUrl || rightLogo) && (
                            <div className="w-12 h-12 shrink-0 flex items-center justify-center overflow-hidden rounded-full border border-amber-400/70 bg-white p-0.5">
                              <img
                                src={coverState.customLogoUrl || rightLogo}
                                alt="Logo SPPG"
                                className="w-full h-full object-contain"
                                style={
                                  !coverState.customLogoUrl?.trim() && rightLogoCrop
                                    ? {
                                        clipPath: `inset(${normalizedRightCrop.top}% ${normalizedRightCrop.right}% ${normalizedRightCrop.bottom}% ${normalizedRightCrop.left}%)`,
                                      }
                                    : undefined
                                }
                              />
                            </div>
                          )}
                        </div>
                      )}
                      <div className="text-center space-y-0.5 min-w-0 max-w-full">
                        <div className="text-[11px] font-extrabold text-slate-700 uppercase tracking-wider truncate">
                          {kopLines[0] || "BADAN GIZI NASIONAL"}
                        </div>
                        <div className="text-xs font-black text-slate-950 uppercase tracking-wide truncate">
                          {kopLines[2] || coverState.institutionName || profile.namaLembaga}
                        </div>
                        <div className="text-[10px] text-slate-500 truncate">
                          {kopLines[3] || profile.alamat || coverState.editionLabel}
                        </div>
                      </div>
                    </div>

                    {/* Center Cover Body */}
                    <div className="p-6 md:p-8 space-y-5 flex-1 flex flex-col justify-center">
                      <div
                        className={`bg-gradient-to-br ${activeTheme.previewGradient} text-white rounded-2xl p-6 md:p-8 shadow-md relative overflow-hidden space-y-3`}
                      >
                        <div className="absolute right-0 top-0 bottom-0 opacity-10 flex items-center justify-center pointer-events-none pr-6">
                          {React.createElement(COVER_SECTION_ICONS[activeCover.id] || Book, {
                            className: "w-44 h-44",
                          })}
                        </div>

                        <div className="relative z-10 space-y-3">
                          <div className="text-[11px] font-bold text-indigo-200 tracking-wider uppercase">
                            {activeCover.sectionKicker} · {activeCover.documentCode}
                          </div>

                          <div className="text-xs md:text-sm font-extrabold text-indigo-100/90 uppercase tracking-wide">
                            {coverState.handbookTitle}
                          </div>

                          <h1 className="text-2xl md:text-3xl font-black tracking-tight text-white leading-tight text-balance">
                            {activeCover.sectionTitle}
                          </h1>

                          <p className="text-xs md:text-sm text-slate-200 leading-relaxed max-w-2xl">
                            {activeCover.subtitle}
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        {activeCover.highlights.map((highlight, idx) => {
                          const metric = livePreviewMetrics[idx] || {
                            label: "Standar Acuan",
                            value: coverState.editionLabel,
                          };
                          return (
                            <div
                              key={idx}
                              className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1"
                            >
                              <div className="text-[10px] font-extrabold text-indigo-700 uppercase tracking-wide">
                                {metric.label}
                              </div>
                              <div className="text-xs font-black text-slate-900 tabular-nums">
                                {metric.value}
                              </div>
                              <p className="text-[11px] text-slate-600 leading-snug">{highlight}</p>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Bottom Institutional Identity Block */}
                    <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-3 text-[11px]">
                      <div>
                        <span className="text-slate-400 font-semibold block">Satuan Pelayanan</span>
                        <strong className="text-slate-900 font-bold">
                          {coverState.institutionName || profile.namaLembaga}
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-400 font-semibold block">Periode &amp; Regulasi</span>
                        <strong className="text-slate-900 font-bold">
                          {coverState.periodLabel} · {coverState.editionLabel}
                        </strong>
                      </div>
                      <div className="sm:text-right">
                        <span className="text-slate-400 font-semibold block">Penanggung Jawab</span>
                        <strong className="text-slate-900 font-bold">
                          {coverState.preparedBy || profile.namaAhliGizi || "-"}
                        </strong>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Editable Cover Fields & Custom Link Panel */}
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div>
                    <h4 className="text-sm font-extrabold text-slate-900">
                      Edit Teks Cover, Cheklis &amp; Link Gambar Kustom
                    </h4>
                    <p className="text-xs text-slate-500">
                      Perubahan langsung tersimpan otomatis pada gambar PNG, Word (.DOCX), dan Google Docs.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleResetCoverDefaults}
                    className="px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reset Default
                  </button>
                </div>

                {/* Global Header & Ribbon Fields */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700 block">
                      Judul Handbook Utama (Cover Utama &amp; Banner)
                    </label>
                    <input
                      type="text"
                      value={coverState.handbookTitle}
                      onChange={(e) =>
                        setCoverState((prev) => ({ ...prev, handbookTitle: e.target.value }))
                      }
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700 block">
                      Teks Pita Biru-Emas (Sub-Judul Utama)
                    </label>
                    <input
                      type="text"
                      value={coverState.ribbonText}
                      onChange={(e) =>
                        setCoverState((prev) => ({ ...prev, ribbonText: e.target.value }))
                      }
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700 block">
                      Nama Satuan Pelayanan / SPPG
                    </label>
                    <input
                      type="text"
                      value={coverState.institutionName}
                      onChange={(e) =>
                        setCoverState((prev) => ({ ...prev, institutionName: e.target.value }))
                      }
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700 block">
                      Bulan / Periode (Pita Kuas Kuning)
                    </label>
                    <input
                      type="text"
                      value={coverState.periodLabel}
                      onChange={(e) =>
                        setCoverState((prev) => ({ ...prev, periodLabel: e.target.value }))
                      }
                      placeholder="Contoh: Bulan Oktober"
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700 block">
                      Slogan Bawah Baris 1 &amp; 2 (Pada Gelombang Biru)
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={coverState.sloganLine1}
                        onChange={(e) =>
                          setCoverState((prev) => ({ ...prev, sloganLine1: e.target.value }))
                        }
                        placeholder="Gizi Baik"
                        className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                      <input
                        type="text"
                        value={coverState.sloganLine2}
                        onChange={(e) =>
                          setCoverState((prev) => ({ ...prev, sloganLine2: e.target.value }))
                        }
                        placeholder="Generasi Hebat"
                        className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700 block">
                      Penanggung Jawab &amp; Edisi Juknis
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={coverState.preparedBy}
                        onChange={(e) =>
                          setCoverState((prev) => ({ ...prev, preparedBy: e.target.value }))
                        }
                        placeholder="Ahli Gizi / Pengawas"
                        className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                      <input
                        type="text"
                        value={coverState.editionLabel}
                        onChange={(e) =>
                          setCoverState((prev) => ({ ...prev, editionLabel: e.target.value }))
                        }
                        placeholder="Juknis BGN No. 401.1/2025"
                        className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  </div>
                </div>

                {/* Section Specific Title & Clipboards */}
                <div className="pt-3 border-t border-slate-100 grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700 block">
                      Judul Kecil Atas (contoh: LAPORAN)
                    </label>
                    <input
                      type="text"
                      value={activeCover.kickerTop}
                      onChange={(e) => updateActiveCoverField("kickerTop", e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700 block">
                      Judul Besar Cover Bagian ({activeCover.sidebarLabel})
                    </label>
                    <input
                      type="text"
                      value={activeCover.sectionTitle}
                      onChange={(e) => updateActiveCoverField("sectionTitle", e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-black text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  {coverState.templateStyle === "poster_bgn" ? (
                    <>
                      <div className="p-3 bg-sky-50/70 border border-sky-200 rounded-xl space-y-2">
                        <div className="text-xs font-extrabold text-sky-950">
                          Papan Cheklis Kiri (Biru)
                        </div>
                        <input
                          type="text"
                          value={activeCover.leftClipboardTitle}
                          onChange={(e) =>
                            updateActiveCoverField("leftClipboardTitle", e.target.value)
                          }
                          placeholder="Judul Papan Kiri"
                          className="w-full px-2.5 py-1.5 bg-white border border-sky-200 rounded-lg text-xs font-bold text-slate-900"
                        />
                        <div className="grid grid-cols-2 gap-1.5">
                          {([0, 1, 2, 3] as const).map((idx) => (
                            <input
                              key={idx}
                              type="text"
                              value={activeCover.leftClipboardItems[idx]}
                              onChange={(e) => updateLeftClipboardItemAt(idx, e.target.value)}
                              className="w-full px-2.5 py-1 bg-white border border-sky-200 rounded-lg text-[11px] text-slate-800"
                            />
                          ))}
                        </div>
                      </div>

                      <div className="p-3 bg-emerald-50/70 border border-emerald-200 rounded-xl space-y-2">
                        <div className="text-xs font-extrabold text-emerald-950">
                          Papan Cheklis Kanan (Hijau)
                        </div>
                        <input
                          type="text"
                          value={activeCover.rightClipboardTitle}
                          onChange={(e) =>
                            updateActiveCoverField("rightClipboardTitle", e.target.value)
                          }
                          placeholder="Judul Papan Kanan"
                          className="w-full px-2.5 py-1.5 bg-white border border-emerald-200 rounded-lg text-xs font-bold text-slate-900"
                        />
                        <div className="grid grid-cols-3 gap-1.5">
                          {([0, 1, 2] as const).map((idx) => (
                            <input
                              key={idx}
                              type="text"
                              value={activeCover.rightClipboardCols[idx]}
                              onChange={(e) => updateRightClipboardColAt(idx, e.target.value)}
                              className="w-full px-2 py-1 bg-white border border-emerald-200 rounded-lg text-[11px] text-slate-800"
                            />
                          ))}
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="md:col-span-2 space-y-1">
                        <label className="text-xs font-bold text-slate-700 block">
                          Keterangan / Ringkasan Isi Cover
                        </label>
                        <textarea
                          rows={2}
                          value={activeCover.subtitle}
                          onChange={(e) => updateActiveCoverField("subtitle", e.target.value)}
                          className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>

                      {([0, 1, 2] as const).map((idx) => (
                        <div key={idx} className="space-y-1">
                          <label className="text-xs font-bold text-slate-700 block">
                            Poin Pilar {idx + 1} pada Cover
                          </label>
                          <input
                            type="text"
                            value={activeCover.highlights[idx]}
                            onChange={(e) => updateHighlightAt(idx, e.target.value)}
                            className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                        </div>
                      ))}

                      <div className="space-y-1">
                        <label className="text-xs font-bold text-slate-700 block">
                          Tema Warna Cover
                        </label>
                        <select
                          value={coverState.themeId}
                          onChange={(e) =>
                            setCoverState((prev) => ({
                              ...prev,
                              themeId: e.target.value as HandbookCoverThemeId,
                            }))
                          }
                          className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-bold text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                        >
                          {Object.values(HANDBOOK_COVER_THEMES).map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </>
                  )}
                </div>

                {/* Custom Background & Synced Dual Logos (Profil KOP Kiri BGN & Kanan SPPG) */}
                <div className="pt-3 border-t border-slate-100 space-y-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-700 block">
                      Link / Upload Gambar Latar Cover Kustom (Opsional)
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="url"
                        value={coverState.customBgUrl}
                        onChange={(e) =>
                          setCoverState((prev) => ({ ...prev, customBgUrl: e.target.value }))
                        }
                        placeholder="Kosongkan untuk pakai desain BGN bawaan, atau tempel URL..."
                        className="flex-1 px-3 py-1.5 border border-slate-300 rounded-xl text-xs text-slate-900"
                      />
                      <label className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold inline-flex items-center gap-1 cursor-pointer shrink-0">
                        <Upload className="w-3.5 h-3.5" />
                        Upload
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={async (e) => {
                            const f = e.target.files?.[0];
                            e.target.value = "";
                            if (!f) return;
                            const url = await readFileAsDataUrl(f, "background");
                            setCoverState((prev) => ({ ...prev, customBgUrl: url }));
                          }}
                        />
                      </label>
                      {coverState.customBgUrl && (
                        <button
                          type="button"
                          onClick={() => setCoverState((prev) => ({ ...prev, customBgUrl: "" }))}
                          className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                          title="Kembalikan latar BGN bawaan"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-extrabold text-slate-800">
                          Logo Cover Rata Tengah (2 Logo: BGN &amp; SPPG)
                        </div>
                        <p className="text-[11px] text-slate-500">
                          Otomatis mengikuti Logo Kiri (BGN) dan Logo Kanan (SPPG) dari menu Profil SPPG, dan ditampilkan rata tengah berdampingan di atas cover.
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-[11px] font-bold text-slate-700">
                            Logo 1 / Kiri (BGN — Profil SPPG)
                          </label>
                          <span className="text-[10px] font-semibold text-indigo-700">
                            {coverState.customLeftLogoUrl
                              ? "Kustom Cover"
                              : leftLogo
                              ? "Tersinkron dari Profil"
                              : "Belum diunggah di Profil"}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          {(coverState.customLeftLogoUrl || leftLogo) && (
                            <img
                              src={coverState.customLeftLogoUrl || leftLogo}
                              alt="Preview Logo Kiri"
                              className="w-8 h-8 rounded-full border border-slate-300 bg-white object-contain p-0.5 shrink-0"
                            />
                          )}
                          <input
                            type="url"
                            value={coverState.customLeftLogoUrl || ""}
                            onChange={(e) =>
                              setCoverState((prev) => ({
                                ...prev,
                                customLeftLogoUrl: e.target.value,
                              }))
                            }
                            placeholder="Kosongkan agar otomatis ikut Logo Kiri Profil..."
                            className="flex-1 px-2.5 py-1.5 bg-white border border-slate-300 rounded-xl text-xs text-slate-900 min-w-0"
                          />
                          <label className="px-2.5 py-1.5 bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 rounded-xl text-xs font-bold inline-flex items-center gap-1 cursor-pointer shrink-0">
                            <Upload className="w-3.5 h-3.5" />
                            Upload
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={async (e) => {
                                const f = e.target.files?.[0];
                                e.target.value = "";
                                if (!f) return;
                                const url = await readFileAsDataUrl(f, "logo");
                                setCoverState((prev) => ({ ...prev, customLeftLogoUrl: url }));
                              }}
                            />
                          </label>
                          {coverState.customLeftLogoUrl && (
                            <button
                              type="button"
                              onClick={() =>
                                setCoverState((prev) => ({ ...prev, customLeftLogoUrl: "" }))
                              }
                              className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer shrink-0"
                              title="Ikuti Logo Kiri Profil"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-[11px] font-bold text-slate-700">
                            Logo 2 / Kanan (SPPG — Profil SPPG)
                          </label>
                          <span className="text-[10px] font-semibold text-indigo-700">
                            {coverState.customLogoUrl
                              ? "Kustom Cover"
                              : rightLogo
                              ? "Tersinkron dari Profil"
                              : "Belum diunggah di Profil"}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          {(coverState.customLogoUrl || rightLogo) && (
                            <img
                              src={coverState.customLogoUrl || rightLogo}
                              alt="Preview Logo Kanan"
                              className="w-8 h-8 rounded-full border border-slate-300 bg-white object-contain p-0.5 shrink-0"
                            />
                          )}
                          <input
                            type="url"
                            value={coverState.customLogoUrl}
                            onChange={(e) =>
                              setCoverState((prev) => ({ ...prev, customLogoUrl: e.target.value }))
                            }
                            placeholder="Kosongkan agar otomatis ikut Logo Kanan Profil..."
                            className="flex-1 px-2.5 py-1.5 bg-white border border-slate-300 rounded-xl text-xs text-slate-900 min-w-0"
                          />
                          <label className="px-2.5 py-1.5 bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 rounded-xl text-xs font-bold inline-flex items-center gap-1 cursor-pointer shrink-0">
                            <Upload className="w-3.5 h-3.5" />
                            Upload
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={async (e) => {
                                const f = e.target.files?.[0];
                                e.target.value = "";
                                if (!f) return;
                                const url = await readFileAsDataUrl(f, "logo");
                                setCoverState((prev) => ({ ...prev, customLogoUrl: url }));
                              }}
                            />
                          </label>
                          {coverState.customLogoUrl && (
                            <button
                              type="button"
                              onClick={() =>
                                setCoverState((prev) => ({ ...prev, customLogoUrl: "" }))
                              }
                              className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer shrink-0"
                              title="Ikuti Logo Kanan Profil"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-4">
              <div className="flex items-center gap-2.5 border-b border-slate-200 pb-4">
                <div className="p-2 bg-indigo-50 text-indigo-600 rounded-lg">
                  {React.createElement(selectedGuide.icon, { className: "w-5 h-5" })}
                </div>
                <div>
                  <span className="text-[10px] font-extrabold text-indigo-600 uppercase tracking-wider block">
                    {selectedGuide.category === "umum"
                      ? "Informasi Umum"
                      : selectedGuide.category === "panduan_fitur"
                      ? "Panduan Operasional Fitur"
                      : "Petunjuk Standar Gizi"}
                  </span>
                  <h3 className="text-base font-extrabold text-slate-800">{selectedGuide.title}</h3>
                </div>
              </div>

              <div className="text-slate-700 leading-relaxed font-sans text-xs">
                {selectedGuide.content}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Explicit In-App Confirmation Modal for Uploading Cover to Google Docs */}
      {isConfirmDocsCoverOpen && driveSession && (
        <div className="fixed inset-0 z-[99999] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-lg rounded-2xl shadow-2xl border border-slate-200 overflow-hidden p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between">
              <h4 className="font-extrabold text-sm text-slate-900 flex items-center gap-2">
                <Link2 className="w-4 h-4 text-sky-600" />
                Konfirmasi Buat Tautan Google Docs Cover
              </h4>
              <button
                type="button"
                disabled={isUploadingDocsCover}
                onClick={() => setIsConfirmDocsCoverOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-1.5 text-slate-600">
              <p>
                Cover handbook ({docsUploadMode === "all" ? "8 halaman lengkap" : activeCover?.sidebarLabel})
                akan dibuat di Google Docs akun <strong>{driveSession.email}</strong> dalam folder{" "}
                <strong>Arsip SISPERMBG / {coverState.institutionName} / Cover Handbook SPPG</strong>.
              </p>
              <p>
                Ukuran kertas: <strong>{coverPaperSize}</strong> (
                {coverOrientation === "landscape" ? "Lanskap" : "Potret"}).
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isUploadingDocsCover}
                onClick={() => setIsConfirmDocsCoverOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 font-bold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isUploadingDocsCover}
                onClick={handleExecuteUploadCoverDocs}
                className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold cursor-pointer inline-flex items-center gap-1.5"
              >
                {isUploadingDocsCover ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Membuat Tautan...
                  </>
                ) : (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    Ya, Buat Link Google Docs
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
      <WordPreviewModal
        isOpen={isCoverPreviewOpen}
        onClose={() => setIsCoverPreviewOpen(false)}
        title={
          coverPreviewMode === "all"
            ? "Bundel 8 Cover Handbook SPPG"
            : `Cover ${coverState.sections[activeCoverId || "cover_utama"]?.sectionTitle || "Handbook"}`
        }
        initialPaperSize={coverPaperSize}
        initialOrientation={coverOrientation}
        onPaperSizeChange={setCoverPaperSize}
        onOrientationChange={setCoverOrientation}
        initialResult={coverPreviewInitialResult}
        generateDocx={(pSize, orient) => buildCoverDocxForPreview(coverPreviewMode, pSize, orient)}
        onDownloaded={(res) => {
          setExportMessage({
            type: "success",
            text:
              coverPreviewMode === "all"
                ? `Berhasil mengunduh bundel lengkap 8 halaman Cover Handbook (.DOCX): ${res.filename}`
                : `Berhasil mengunduh Cover Handbook (.DOCX): ${res.filename}`,
          });
        }}
      />
    </div>
  );
}
