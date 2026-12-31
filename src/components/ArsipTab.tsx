/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertCircle,
  Archive,
  ArrowUpRight,
  Award,
  BookOpen,
  Calendar,
  CalendarRange,
  Check,
  CheckCircle2,
  ChefHat,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Clock,
  CloudUpload,
  Database,
  DollarSign,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderTree,
  Loader2,
  Package,
  Printer,
  RectangleHorizontal,
  RectangleVertical,
  Save,
  Search,
  ShieldCheck,
  ShoppingCart,
  Trash2,
  Upload,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import {
  DEFAULT_UNIFIED_KOP_CONFIG,
  FoodCostDay,
  HariPM,
  IkssDataState,
  MasterMenu,
  SavedDocArchive,
  SekolahPM,
  SopDataState,
  SPPGProfile,
  TigaBPM,
  TKPIItem,
  UnifiedKopConfig,
} from "../types";
import { JUKNIS_RUJUKAN_LIST } from "../tkpiData";
import { formatRupiah } from "../utils/calc";
import {
  formatIndonesianDate,
  formatIndonesianMonthYear,
} from "../utils/menuSchedule";
import {
  ArchiveCategory,
  buildArchivePdfFilename,
  DailyArchiveEntry,
  generateArchivePdfBlob,
  generateCompleteArchivePdfBlob,
} from "../lib/archivePdf";
import {
  ArchivePaperOrientation,
  buildSevenFolderArchiveBundle,
  CompleteArchiveDayEntry,
  computeLiveHandbookStatsFromBundle,
  extractArchiveToGoogleDocs,
  filterSavedArchivesByDateRange,
  formatArchiveRangeLabel,
  formatCoverPeriodLabel,
  GoogleDocsExtractionResult,
  loadStoredHandbookCoverState,
  normalizeDateRange,
  STANDARDIZED_ARCHIVE_FOLDERS,
  StandardizedFolderId,
} from "../lib/googleDocs";
import { HandbookLogoCrop } from "../lib/handbookCoverExport";
import { renderHandbookPosterToPng } from "../lib/handbookPosterCanvas";
import { generateArchiveDocxBlob } from "../lib/wordExport";
import { useAuth } from "../context/AuthContext";
import {
  cancelGoogleDriveConnect,
  clearDriveSession,
  connectGoogleDrive,
  DRIVE_OAUTH_AUDIENCE_URL,
  DriveAuthErrorCode,
  DriveConnectionError,
  DriveSessionInfo,
  DriveUploadResult,
  ensureOrganizationalDriveHierarchy,
  findOrCreateDriveFolder,
  getDriveSession,
  isValidDriveShareEmail,
  sanitizeDriveName,
  uploadPdfToDriveFolder,
} from "../lib/googleDrive";
import {
  downloadJsonBackupFile,
  isValidSignatureImageSrc,
  parseBackupJsonFile,
  readScopedWorkspaceStorage,
  SingleUserBackupEnvelope,
  TTD_IMAGE_KEYS,
  UserWorkspaceSnapshot,
  WORKSPACE_SCHEMA_VERSION,
  writeScopedWorkspaceStorage,
} from "../lib/workspaceBackup";
import { loadIkssPhotosFromCloud, loadIkssPhotosLocal } from "../utils/ikssPhotoStore";
import ArsipExportPreviewModal from "./ArsipExportPreviewModal";
import PdfPreviewModal, { PdfExportResult } from "./PdfPreviewModal";
import WordPreviewModal, { WordDocxResult } from "./WordPreviewModal";
import type { WordOrientation, WordPaperSize } from "./WordDownloadControl";
import type { WorkspaceSaveSyncProps } from "./SaveLockStatusBar";
import CompletenessChecklistCard, { CompletenessCheckItem } from "./CompletenessChecklistCard";

interface ArsipTabProps {
  profile: SPPGProfile;
  harianPM: HariPM[];
  masterMenu: MasterMenu;
  foodCostDays: FoodCostDay[];
  tkpiList: TKPIItem[];
  pmSettings: any;
  savedPeriods: any[];
  setSavedPeriods?: (updated: any[]) => void;
  loadPeriod?: (period: any) => void;
  activeSekolahPM?: SekolahPM[];
  activeTigaBPM?: TigaBPM[];
  cekGiziItems?: any[];
  ikssData?: IkssDataState;
  sopData?: SopDataState;
  kopLines: [string, string, string, string];
  leftLogo?: string;
  rightLogo?: string;
  leftLogoCrop?: HandbookLogoCrop;
  rightLogoCrop?: HandbookLogoCrop;
  kopConfig?: UnifiedKopConfig;
  paperSize?: "A4" | "F4";
  bumbuPct?: number;
  userEmail?: string | null;
  userUid?: string | null;
  userName?: string;
  userRole?: string;
  userApproved?: boolean;
  sppgName?: string;
  isDemo?: boolean;
  docArchives?: SavedDocArchive[];
  setDocArchives?: React.Dispatch<React.SetStateAction<SavedDocArchive[]>>;
  onOpenDocArchive?: (archive: SavedDocArchive) => void;
  currentWorkspaceSnapshot?: UserWorkspaceSnapshot;
  onRestoreWorkspace?: (
    incoming: Partial<UserWorkspaceSnapshot>,
    mode?: "merge" | "replace"
  ) => void;
  saveSync?: WorkspaceSaveSyncProps;
  onNavigateTab?: (tabId: string) => void;
}

interface DriveArchiveLogItem {
  id: string;
  sentAt: string;
  driveEmail: string;
  monthLabel: string;
  folderName: string;
  folderLink?: string;
  fileCount: number;
  files: Array<{ name: string; webViewLink?: string; menuFolder: string }>;
}

const getFullMonthBounds = (yyyyMm: string): { start: string; end: string } => {
  const parts = yyyyMm.split("-").map(Number);
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { start: "", end: "" };
  }
  const [year, month] = parts;
  const lastDay = new Date(year, month, 0).getDate();
  return {
    start: `${year}-${String(month).padStart(2, "0")}-01`,
    end: `${year}-${String(month).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`,
  };
};

const addDaysToIsoDate = (dateStr: string, offsetDays: number): string => {
  const parts = dateStr.split("-").map(Number);
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return dateStr;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + offsetDays));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

const folderIcon = (id: StandardizedFolderId, className = "w-4 h-4") => {
  switch (id) {
    case "cover_handbook":
      return <BookOpen className={className} />;
    case "rujukan_akg":
      return <Award className={className} />;
    case "penerima_manfaat":
      return <Users className={className} />;
    case "master_menu":
      return <ChefHat className={className} />;
    case "nilai_gizi":
      return <Activity className={className} />;
    case "food_cost":
      return <DollarSign className={className} />;
    case "nota_pesanan":
      return <ShoppingCart className={className} />;
    case "ikss":
      return <FileSpreadsheet className={className} />;
    case "form_sop":
      return <ShieldCheck className={className} />;
  }
};

const FOLDER_ACCENTS: Record<
  StandardizedFolderId,
  { card: string; badge: string; iconBg: string }
> = {
  cover_handbook: {
    card: "border-indigo-300 hover:border-indigo-500",
    badge: "bg-indigo-50 text-indigo-800 border-indigo-200",
    iconBg: "bg-indigo-100 text-indigo-800",
  },
  rujukan_akg: {
    card: "border-rose-200 hover:border-rose-400",
    badge: "bg-rose-50 text-rose-700 border-rose-200",
    iconBg: "bg-rose-100 text-rose-700",
  },
  penerima_manfaat: {
    card: "border-cyan-200 hover:border-cyan-400",
    badge: "bg-cyan-50 text-cyan-700 border-cyan-200",
    iconBg: "bg-cyan-100 text-cyan-700",
  },
  master_menu: {
    card: "border-emerald-200 hover:border-emerald-400",
    badge: "bg-emerald-50 text-emerald-700 border-emerald-200",
    iconBg: "bg-emerald-100 text-emerald-700",
  },
  nilai_gizi: {
    card: "border-violet-200 hover:border-violet-400",
    badge: "bg-violet-50 text-violet-700 border-violet-200",
    iconBg: "bg-violet-100 text-violet-700",
  },
  food_cost: {
    card: "border-amber-200 hover:border-amber-400",
    badge: "bg-amber-50 text-amber-700 border-amber-200",
    iconBg: "bg-amber-100 text-amber-700",
  },
  nota_pesanan: {
    card: "border-indigo-200 hover:border-indigo-400",
    badge: "bg-indigo-50 text-indigo-700 border-indigo-200",
    iconBg: "bg-indigo-100 text-indigo-700",
  },
  ikss: {
    card: "border-teal-200 hover:border-teal-400",
    badge: "bg-teal-50 text-teal-700 border-teal-200",
    iconBg: "bg-teal-100 text-teal-700",
  },
  form_sop: {
    card: "border-sky-200 hover:border-sky-400",
    badge: "bg-sky-50 text-sky-700 border-sky-200",
    iconBg: "bg-sky-100 text-sky-700",
  },
};

export default function ArsipTab({
  profile,
  harianPM,
  masterMenu,
  foodCostDays,
  tkpiList,
  pmSettings,
  savedPeriods = [],
  setSavedPeriods,
  loadPeriod,
  activeSekolahPM = [],
  activeTigaBPM = [],
  cekGiziItems = [],
  ikssData,
  sopData,
  kopLines,
  leftLogo = "/assets/images/app_logo_sppg.png",
  rightLogo = "",
  leftLogoCrop,
  rightLogoCrop,
  kopConfig = DEFAULT_UNIFIED_KOP_CONFIG,
  paperSize = "A4",
  bumbuPct = 10,
  userEmail,
  userUid,
  userName,
  userRole = "USER",
  userApproved = true,
  sppgName,
  isDemo = false,
  docArchives = [],
  setDocArchives,
  onOpenDocArchive,
  currentWorkspaceSnapshot,
  onRestoreWorkspace,
  saveSync,
  onNavigateTab,
}: ArsipTabProps) {
  const [hydratedIkssPhotos, setHydratedIkssPhotos] = useState<Record<string, string>>(() => ({
    ...(ikssData?.photos || {}),
  }));

  useEffect(() => {
    let cancelled = false;
    const scope = userUid || "local";
    const hydratePhotos = async () => {
      const localPhotos = await loadIkssPhotosLocal(scope);
      const legacy = ikssData?.photos && typeof ikssData.photos === "object" ? ikssData.photos : {};
      let merged: Record<string, string> = { ...legacy, ...localPhotos };
      if (!cancelled) setHydratedIkssPhotos(merged);
      if (userUid && userUid !== "local") {
        const cloudPhotos = await loadIkssPhotosFromCloud(userUid);
        if (!cancelled && cloudPhotos && Object.keys(cloudPhotos).length > 0) {
          merged = { ...cloudPhotos, ...merged };
          setHydratedIkssPhotos(merged);
        }
      }
    };
    hydratePhotos();
    return () => {
      cancelled = true;
    };
  }, [userUid, ikssData?.photos, ikssData?.dailyPosts]);

  const bundle = useMemo(
    () =>
      buildSevenFolderArchiveBundle({
        profile,
        harianPM,
        masterMenu,
        foodCostDays,
        tkpiList,
        pmSettings,
        savedPeriods,
        activeSekolahPM,
        activeTigaBPM,
        cekGiziItems,
        ikssData,
        ikssPhotos: hydratedIkssPhotos,
        sopData,
        docArchives,
        bumbuPct,
        userUid,
      }),
    [
      profile,
      harianPM,
      masterMenu,
      foodCostDays,
      tkpiList,
      pmSettings,
      savedPeriods,
      activeSekolahPM,
      activeTigaBPM,
      cekGiziItems,
      ikssData,
      hydratedIkssPhotos,
      sopData,
      docArchives,
      bumbuPct,
      userUid,
    ]
  );

  const availableMonths = useMemo(() => {
    const map = new Map<string, { monthKey: string; count: number; totalPM: number }>();
    bundle.days.forEach((d) => {
      const cur = map.get(d.monthKey) || { monthKey: d.monthKey, count: 0, totalPM: 0 };
      cur.count += 1;
      cur.totalPM += d.pm.totalPM;
      map.set(d.monthKey, cur);
    });
    return Array.from(map.values()).sort((a, b) => b.monthKey.localeCompare(a.monthKey));
  }, [bundle.days]);

  const activeMonthKey = profile?.periodeDates?.[0]?.slice(0, 7) || "";
  const defaultMonth =
    (activeMonthKey && availableMonths.some((m) => m.monthKey === activeMonthKey)
      ? activeMonthKey
      : activeMonthKey ||
        availableMonths[0]?.monthKey ||
        masterMenu?.scheduleConfig?.calendarMonth ||
        "2026-07");
  const initialBounds = getFullMonthBounds(defaultMonth);

  // Standardized 9-section explorer + Date range state (Harian, 1 Minggu, 2 Minggu, 4 Minggu, 1 Bulan Penuh, Rentang, Semua)
  const [activeFolder, setActiveFolder] = useState<"all" | StandardizedFolderId>("all");
  const [dateFilterMode, setDateFilterMode] = useState<
    "tunggal" | "minggu_1" | "minggu_2" | "minggu_4" | "bulan_penuh" | "rentang" | "semua"
  >("bulan_penuh");
  const [selectedMonth, setSelectedMonth] = useState<string>(defaultMonth);
  const [startDate, setStartDate] = useState<string>(initialBounds.start);
  const [endDate, setEndDate] = useState<string>(initialBounds.end);
  const [singleDate, setSingleDate] = useState<string>(
    () => profile?.periodeDates?.[0] || bundle.days[0]?.dateStr || initialBounds.start
  );
  const [weekAnchorDate, setWeekAnchorDate] = useState<string>(
    () => profile?.periodeDates?.[0] || bundle.days[0]?.dateStr || initialBounds.start
  );
  const prevActiveMonthRef = useRef<string>(activeMonthKey);
  useEffect(() => {
    if (activeMonthKey && activeMonthKey !== prevActiveMonthRef.current) {
      prevActiveMonthRef.current = activeMonthKey;
      const bounds = getFullMonthBounds(activeMonthKey);
      const nextAnchor = profile?.periodeDates?.[0] || bounds.start;
      setSelectedMonth(activeMonthKey);
      setStartDate(bounds.start);
      setEndDate(bounds.end);
      setSingleDate(nextAnchor);
      setWeekAnchorDate(nextAnchor);
    }
  }, [activeMonthKey, profile?.periodeDates]);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [expandedDayIds, setExpandedDayIds] = useState<Record<string, boolean>>({});
  const [snapshotMessage, setSnapshotMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Saved snapshots & docArchives management
  const [confirmPeriodAction, setConfirmPeriodAction] = useState<{
    kind: "load" | "delete";
    period: any;
  } | null>(null);
  const [showSavedHistory, setShowSavedHistory] = useState<boolean>(true);
  const [confirmDeleteDocArchive, setConfirmDeleteDocArchive] = useState<SavedDocArchive | null>(null);
  const [expandedDocArchiveIds, setExpandedDocArchiveIds] = useState<Record<string, boolean>>({});
  const backupFileInputRef = useRef<HTMLInputElement | null>(null);
  const [pendingUserRestore, setPendingUserRestore] = useState<{
    envelope: SingleUserBackupEnvelope;
    fileName: string;
  } | null>(null);

  // Resolved organizational session metadata (no token persisted)
  const resolvedUserEmail = (userEmail || "").trim();
  const resolvedUserRole = (userRole || "USER").trim().toUpperCase();
  const resolvedSppgName = (sppgName || profile.namaLembaga || "SPPG Aktif").trim() || "SPPG Aktif";
  const orgPrefsStorageKey = `sisper_drive_org_prefs_${(resolvedUserEmail || "guest")
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, "_")}`;

  const { user: activeAuthUser } = useAuth();
  // Google Workspace OAuth (Strictly In-Memory accessToken via googleDrive.ts — requests Drive + Docs scopes)
  const [driveSession, setDriveSession] = useState<DriveSessionInfo | null>(() => getDriveSession());
  const [isConnectingDrive, setIsConnectingDrive] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [driveErrorCode, setDriveErrorCode] = useState<DriveAuthErrorCode | null>(null);

  useEffect(() => {
    if (!activeAuthUser) {
      clearDriveSession();
      setDriveSession(null);
    } else {
      setDriveSession(getDriveSession());
    }
  }, [activeAuthUser?.uid]);

  // Unified Export Layout & Preview State (PDF + Word .DOCX + Google Docs)
  const [exportPaperSize, setExportPaperSize] = useState<"A4" | "F4">(paperSize);
  const [exportOrientation, setExportOrientation] = useState<ArchivePaperOrientation>("portrait");
  const [includeDashboardSummary, setIncludeDashboardSummary] = useState<boolean>(false);
  const [isPreviewModalOpen, setIsPreviewModalOpen] = useState<boolean>(false);
  const [isPdfPreviewOpen, setIsPdfPreviewOpen] = useState<boolean>(false);
  const [pdfPreviewInitialResult, setPdfPreviewInitialResult] = useState<PdfExportResult | null>(null);
  const [isWordPreviewOpen, setIsWordPreviewOpen] = useState<boolean>(false);
  const [wordPreviewInitialResult, setWordPreviewInitialResult] = useState<WordDocxResult | null>(null);
  const [isExportingWord, setIsExportingWord] = useState<boolean>(false);
  const [isExportingPdf, setIsExportingPdf] = useState<boolean>(false);
  const [wordDownloadMessage, setWordDownloadMessage] = useState<string | null>(null);
  const [coverExplorerPosterUrl, setCoverExplorerPosterUrl] = useState<string>("");

  useEffect(() => {
    setExportPaperSize(paperSize);
  }, [paperSize]);

  // Organizational Drive Hierarchy & Access Permission Config (non-sensitive prefs only)
  const [enableFolderSharing, setEnableFolderSharing] = useState<boolean>(() => {
    try {
      const raw = localStorage.getItem(orgPrefsStorageKey);
      return raw ? Boolean(JSON.parse(raw).enableFolderSharing) : false;
    } catch {
      return false;
    }
  });
  const [shareWithEmail, setShareWithEmail] = useState<string>(() => {
    try {
      const raw = localStorage.getItem(orgPrefsStorageKey);
      return raw ? String(JSON.parse(raw).shareWithEmail || "") : "";
    } catch {
      return "";
    }
  });
  const [shareRole, setShareRole] = useState<"reader" | "writer">(() => {
    try {
      const raw = localStorage.getItem(orgPrefsStorageKey);
      return raw && JSON.parse(raw).shareRole === "writer" ? "writer" : "reader";
    } catch {
      return "reader";
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(
        orgPrefsStorageKey,
        JSON.stringify({ enableFolderSharing, shareWithEmail, shareRole })
      );
    } catch {
      // ignore quota errors
    }
  }, [orgPrefsStorageKey, enableFolderSharing, shareWithEmail, shareRole]);

  // Google Docs Extract & Print State
  const [docsSectionSelection, setDocsSectionSelection] = useState<StandardizedFolderId[]>(
    STANDARDIZED_ARCHIVE_FOLDERS.map((f) => f.id)
  );
  const [customDocTitle, setCustomDocTitle] = useState<string>("");
  const [isConfirmDocsModalOpen, setIsConfirmDocsModalOpen] = useState<boolean>(false);
  const [isExtractingDocs, setIsExtractingDocs] = useState<boolean>(false);
  const [lastExtractedDoc, setLastExtractedDoc] = useState<GoogleDocsExtractionResult | null>(null);
  const [docsHistory, setDocsHistory] = useState<GoogleDocsExtractionResult[]>(() => {
    try {
      const raw = readScopedWorkspaceStorage("sisper_google_docs_history", userUid);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  // Optional Batch PDF Drive Upload State
  const [showDrivePdfBatch, setShowDrivePdfBatch] = useState<boolean>(false);
  const [selectedPdfMap, setSelectedPdfMap] = useState<Record<string, boolean>>({});
  const [separateByMenuFolder, setSeparateByMenuFolder] = useState<boolean>(true);
  const [isConfirmPdfModalOpen, setIsConfirmPdfModalOpen] = useState<boolean>(false);
  const [isUploadingToDrive, setIsUploadingToDrive] = useState<boolean>(false);
  const [uploadProgress, setUploadProgress] = useState<{
    done: number;
    total: number;
    currentLabel: string;
  } | null>(null);
  const [lastUploadResults, setLastUploadResults] = useState<{
    rootFolderName: string;
    monthFolderLink?: string;
    menuFolders: Array<{ menuName: string; webViewLink?: string; files: DriveUploadResult[] }>;
  } | null>(null);
  const [driveLogs, setDriveLogs] = useState<DriveArchiveLogItem[]>(() => {
    try {
      const raw = readScopedWorkspaceStorage("sisper_drive_archive_logs", userUid);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const handleSelectFullMonth = (monthKey: string) => {
    setSelectedMonth(monthKey);
    setDateFilterMode("bulan_penuh");
    const bounds = getFullMonthBounds(monthKey);
    setStartDate(bounds.start);
    setEndDate(bounds.end);
  };

  const handleSelectSingleDate = (dateStr: string) => {
    setDateFilterMode("tunggal");
    setSingleDate(dateStr);
    setStartDate(dateStr);
    setEndDate(dateStr);
    const matching = bundle.days.find((d) => d.dateStr === dateStr);
    if (matching) {
      setExpandedDayIds((prev) => ({
        ...prev,
        [`pm_${matching.id}`]: true,
        [`menu_${matching.id}`]: true,
        [`gizi_${matching.id}`]: true,
        [`fc_${matching.id}`]: true,
        [`nota_${matching.id}`]: true,
        [`ikss_${matching.id}`]: true,
        [`sop_${matching.id}`]: true,
      }));
    }
  };

  const sortedAllDates = useMemo(
    () =>
      [...bundle.days].sort(
        (a, b) => a.dateStr.localeCompare(b.dateStr) || a.hariKe - b.hariKe
      ),
    [bundle.days]
  );

  const selectedDateEntry = useMemo(() => {
    if (dateFilterMode !== "tunggal" || !singleDate) return null;
    return sortedAllDates.find((d) => d.dateStr === singleDate) || null;
  }, [dateFilterMode, singleDate, sortedAllDates]);

  const jumpToFolderDetail = (folderId: StandardizedFolderId) => {
    setActiveFolder(folderId);
    const el = document.getElementById("arsip-folder-detail-section");
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const handleSelectWeekDuration = (
    mode: "minggu_1" | "minggu_2" | "minggu_4",
    customAnchor?: string
  ) => {
    const anchor =
      customAnchor ||
      weekAnchorDate ||
      singleDate ||
      bundle.days[0]?.dateStr ||
      initialBounds.start;
    const spanDays = mode === "minggu_1" ? 6 : mode === "minggu_2" ? 13 : 27;
    const computedEnd = anchor ? addDaysToIsoDate(anchor, spanDays) : endDate;
    setDateFilterMode(mode);
    if (anchor) {
      setWeekAnchorDate(anchor);
      setStartDate(anchor);
      setEndDate(computedEnd);
    }
  };

  const handleSelectAllDates = () => {
    setDateFilterMode("semua");
    if (bundle.days.length > 0) {
      setStartDate(bundle.days[0].dateStr);
      setEndDate(bundle.days[bundle.days.length - 1].dateStr);
    }
  };

  const effectiveRange = useMemo(() => {
    if (dateFilterMode === "tunggal" && singleDate) {
      return normalizeDateRange(singleDate, singleDate);
    }
    if (
      dateFilterMode === "minggu_1" ||
      dateFilterMode === "minggu_2" ||
      dateFilterMode === "minggu_4" ||
      dateFilterMode === "rentang"
    ) {
      return normalizeDateRange(startDate, endDate);
    }
    if (dateFilterMode === "bulan_penuh" && selectedMonth) {
      const bounds = getFullMonthBounds(selectedMonth);
      return normalizeDateRange(bounds.start, bounds.end);
    }
    return normalizeDateRange(
      bundle.days[0]?.dateStr || "",
      bundle.days[bundle.days.length - 1]?.dateStr || ""
    );
  }, [dateFilterMode, singleDate, selectedMonth, startDate, endDate, bundle.days]);

  const filteredSavedIkssArchives = useMemo(
    () =>
      dateFilterMode === "semua"
        ? bundle.savedIkssArchives
        : filterSavedArchivesByDateRange(
            bundle.savedIkssArchives,
            effectiveRange.start,
            effectiveRange.end
          ),
    [dateFilterMode, bundle.savedIkssArchives, effectiveRange.start, effectiveRange.end]
  );

  const filteredSavedSopArchives = useMemo(
    () =>
      dateFilterMode === "semua"
        ? bundle.savedSopArchives
        : filterSavedArchivesByDateRange(
            bundle.savedSopArchives,
            effectiveRange.start,
            effectiveRange.end
          ),
    [dateFilterMode, bundle.savedSopArchives, effectiveRange.start, effectiveRange.end]
  );

  const filteredDays = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return bundle.days
      .filter((day) => {
        if (dateFilterMode !== "semua") {
          if (effectiveRange.start && day.dateStr < effectiveRange.start) return false;
          if (effectiveRange.end && day.dateStr > effectiveRange.end) return false;
        }
        if (!q) return true;
        return (
          day.primaryMenuName.toLowerCase().includes(q) ||
          day.dateStr.toLowerCase().includes(q) ||
          formatIndonesianDate(day.dateStr).toLowerCase().includes(q) ||
          day.menus.some(
            (m) =>
              m.namaMenu.toLowerCase().includes(q) ||
              m.sasaranLabel.toLowerCase().includes(q)
          ) ||
          day.pmUraian.some((u) => u.nama.toLowerCase().includes(q)) ||
          day.notaItems.some((n) => n.nama.toLowerCase().includes(q)) ||
          (day.notaSheets || []).some(
            (s) =>
              s.title.toLowerCase().includes(q) ||
              s.items.some((it) => it.nama.toLowerCase().includes(q))
          ) ||
          day.ikssRows.some(
            (r) =>
              r.sheetTitle.toLowerCase().includes(q) ||
              r.namaMenu.toLowerCase().includes(q)
          ) ||
          day.sopRecords.some(
            (s) =>
              s.planTitle.toLowerCase().includes(q) ||
              s.organoleptikPemeriksa.toLowerCase().includes(q) ||
              s.sampelMakanan.toLowerCase().includes(q)
          )
        );
      })
      .sort((a, b) => a.dateStr.localeCompare(b.dateStr) || a.hariKe - b.hariKe);
  }, [bundle.days, dateFilterMode, effectiveRange, searchQuery]);

  // Folder item metrics computed dynamically from filteredDays
  const folderStats = useMemo(() => {
    const pmDays = filteredDays.filter((d) => d.pm.totalPM > 0 || d.pmUraian.length > 0).length;
    const pmTotal = filteredDays.reduce((acc, d) => acc + d.pm.totalPM, 0);
    const menuItemsCount = filteredDays.reduce((acc, d) => acc + d.menus.length, 0);
    const nilaiGiziCount =
      filteredDays.reduce((acc, d) => acc + d.nilaiGizi.length, 0) + bundle.cekGiziRows.length;
    const foodCostCount = filteredDays.reduce((acc, d) => acc + d.foodCosts.length, 0);
    const foodCostTotal = filteredDays.reduce(
      (acc, d) => acc + d.foodCosts.reduce((s, fc) => s + fc.actualTotal, 0),
      0
    );
    const notaDaysCount = filteredDays.filter(
      (d) =>
        (d.notaSheets && d.notaSheets.some((s) => s.items.length > 0)) ||
        d.notaItems.length > 0
    ).length;
    const notaSheetsCount = filteredDays.reduce(
      (acc, d) =>
        acc +
        (d.notaSheets
          ? d.notaSheets.filter((s) => s.items.length > 0).length
          : d.notaItems.length > 0
          ? 1
          : 0),
      0
    );
    const notaTotal = filteredDays.reduce((acc, d) => acc + d.notaTotalBelanja, 0);
    const ikssRowCount = filteredDays.reduce((a, d) => a + d.ikssRows.length, 0);
    const ikssPhotoCount = filteredDays.reduce((a, d) => a + (d.ikssPhotos?.length || 0), 0);
    const ikssCount = ikssRowCount + ikssPhotoCount + filteredSavedIkssArchives.length;
    const sopCount =
      filteredDays.reduce((acc, d) => acc + d.sopRecords.length, 0) + filteredSavedSopArchives.length;

    return {
      cover_handbook: {
        count: 1,
        label: `${profile?.namaLembaga || "SPPG Aktif"} · Sampul Poster`,
      },
      rujukan_akg: {
        count: JUKNIS_RUJUKAN_LIST.length,
        label: `${JUKNIS_RUJUKAN_LIST.length} Kelompok Sasaran AKG`,
      },
      penerima_manfaat: {
        count: pmDays,
        label: `${pmTotal.toLocaleString("id-ID")} Total PM (${pmDays} Tgl)`,
      },
      master_menu: {
        count: menuItemsCount,
        label: `${menuItemsCount} Paket Menu Terisi`,
      },
      nilai_gizi: {
        count: nilaiGiziCount,
        label: `${nilaiGiziCount} Kategori Nilai Gizi`,
      },
      food_cost: {
        count: foodCostCount,
        label: `${foodCostCount} Tabel (${formatRupiah(foodCostTotal)})`,
      },
      nota_pesanan: {
        count: notaSheetsCount || notaDaysCount,
        label: `${notaDaysCount} Tgl · ${notaSheetsCount} Sheet (${formatRupiah(notaTotal)})`,
      },
      ikss: {
        count: ikssCount,
        label: `${ikssRowCount} Rekap • ${ikssPhotoCount} Foto • ${filteredSavedIkssArchives.length} Arsip`,
      },
      form_sop: {
        count: sopCount,
        label: `${filteredDays.reduce((a, d) => a + d.sopRecords.length, 0)} Catatan • ${filteredSavedSopArchives.length} Arsip`,
      },
    };
  }, [filteredDays, bundle, filteredSavedIkssArchives.length, filteredSavedSopArchives.length, profile?.namaLembaga]);

  const resolvedCoverState = useMemo(() => {
    const base = loadStoredHandbookCoverState(profile, resolvedUserEmail || undefined);
    return {
      ...base,
      periodLabel: formatCoverPeriodLabel(
        effectiveRange.start,
        effectiveRange.end,
        base.periodLabel
      ),
    };
  }, [profile, resolvedUserEmail, effectiveRange.start, effectiveRange.end]);

  useEffect(() => {
    let cancelled = false;
    if (activeFolder !== "all" && activeFolder !== "cover_handbook") return;
    const stats = computeLiveHandbookStatsFromBundle(bundle, filteredDays, {
      startDate: effectiveRange.start,
      endDate: effectiveRange.end,
    });
    renderHandbookPosterToPng({
      state: resolvedCoverState,
      sectionId: "cover_utama",
      leftLogo,
      rightLogo,
      leftLogoCrop,
      rightLogoCrop,
      orientation: exportOrientation,
      stats,
    })
      .then((res) => {
        if (!cancelled) setCoverExplorerPosterUrl(res.dataUrl);
      })
      .catch(() => {
        if (!cancelled) setCoverExplorerPosterUrl("");
      });
    return () => {
      cancelled = true;
    };
  }, [
    activeFolder,
    bundle,
    filteredDays,
    effectiveRange.start,
    effectiveRange.end,
    resolvedCoverState,
    leftLogo,
    rightLogo,
    leftLogoCrop,
    rightLogoCrop,
    exportOrientation,
  ]);

  const toggleDayExpand = (dayId: string) => {
    setExpandedDayIds((prev) => ({ ...prev, [dayId]: !prev[dayId] }));
  };

  const toggleDocsSection = (id: StandardizedFolderId) => {
    setDocsSectionSelection((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSnapshotMonthToArchive = () => {
    if (!setSavedPeriods) {
      setSnapshotMessage({ type: "error", text: "Fitur penyimpanan arsip belum tersedia." });
      return;
    }
    const labelMonth =
      dateFilterMode === "bulan_penuh" && selectedMonth
        ? formatIndonesianMonthYear(selectedMonth)
        : effectiveRange.start && effectiveRange.end
        ? `${effectiveRange.start} s/d ${effectiveRange.end}`
        : "Siklus Perencanaan Aktif";
    const label = `Arsip ${labelMonth} (${new Date().toLocaleDateString("id-ID")})`;
    const nowTime =
      new Date().toLocaleString("id-ID", {
        day: "numeric",
        month: "long",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }) + " WIB";

    const newRecord = {
      id: `arsip_month_${Date.now()}`,
      namaPeriode: label,
      createdAt: nowTime,
      profile: JSON.parse(JSON.stringify(profile)),
      sekolahPM: JSON.parse(JSON.stringify(activeSekolahPM)),
      tigaBPM: JSON.parse(JSON.stringify(activeTigaBPM)),
      harianPM: JSON.parse(JSON.stringify(harianPM)),
      masterMenu: JSON.parse(JSON.stringify(masterMenu)),
      foodCostDays: JSON.parse(JSON.stringify(foodCostDays)),
    };

    setSavedPeriods([newRecord, ...savedPeriods]);
    setSnapshotMessage({
      type: "success",
      text: `Berhasil menyimpan snapshot "${label}" ke Riwayat Arsip Dokumen Cloud.`,
    });
    setTimeout(() => setSnapshotMessage(null), 5000);
  };

  const handleDownloadPersonalBackup = () => {
    const fallbackWorkspace: UserWorkspaceSnapshot = {
      schemaVersion: WORKSPACE_SCHEMA_VERSION,
      uid: userUid || "local",
      email: resolvedUserEmail || "",
      updatedAtMs: Date.now(),
      updatedAtIso: new Date().toISOString(),
      profile,
      sekolah: activeSekolahPM,
      tigab: activeTigaBPM,
      harianPM,
      menu: masterMenu,
      foodCost: foodCostDays,
      tkpi: tkpiList,
      kopLine1: kopLines[0],
      kopLine2: kopLines[1],
      kopLine3: kopLines[2],
      kopLine4: kopLines[3],
      kopLeftLogo: leftLogo,
      kopRightLogo: rightLogo,
      paperSize,
      cekGiziItems,
      savedPeriods,
      docArchives,
      pmSettings,
      kopConfig,
      bumbuPct,
      ikssData,
      sopData,
    };
    const envelope: SingleUserBackupEnvelope = {
      format: "sispermbg_user_backup_v1",
      schemaVersion: WORKSPACE_SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      exportedBy: resolvedUserEmail || userName || "Pengguna",
      user: {
        uid: userUid || "local",
        email: resolvedUserEmail || "",
        namaLengkap: userName || profile.namaKepala || "",
        namaSPPG: resolvedSppgName,
        peran: resolvedUserRole,
      },
      workspace: currentWorkspaceSnapshot || fallbackWorkspace,
    };
    const slug = sanitizeDriveName(resolvedUserEmail || resolvedSppgName || "pengguna")
      .replace(/\s+/g, "_")
      .slice(0, 40);
    const todayStr = new Date().toISOString().slice(0, 10);
    downloadJsonBackupFile(envelope, `SISPERMBG_Backup_${slug}_${todayStr}.json`);
    setSnapshotMessage({
      type: "success",
      text: "Cadangan penuh (.JSON) seluruh input & arsip akun Anda berhasil diunduh.",
    });
    setTimeout(() => setSnapshotMessage(null), 5000);
  };

  const handleSelectBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseBackupJsonFile(text);
      if (!("envelope" in parsed)) {
        setSnapshotMessage({ type: "error", text: parsed.error });
        return;
      }
      if (parsed.kind === "single_user") {
        setPendingUserRestore({ envelope: parsed.envelope, fileName: file.name });
        return;
      }
      // Handle all-users archive uploaded in personal view by finding matching email/uid
      const lowerEmail = resolvedUserEmail.toLowerCase();
      const matched =
        parsed.envelope.users.find(
          (entry) =>
            (lowerEmail && String(entry.email || "").toLowerCase() === lowerEmail) ||
            (userUid && entry.uid === userUid)
        ) || (parsed.envelope.users.length === 1 ? parsed.envelope.users[0] : null);

      if (!matched) {
        setSnapshotMessage({
          type: "error",
          text: `Berkas berisi ${parsed.envelope.users.length} akun pengguna. Gunakan Panel Admin untuk memulihkan backup semua pengguna, atau unggah file backup akun (${resolvedUserEmail || "Anda"}).`,
        });
        return;
      }
      setPendingUserRestore({
        fileName: file.name,
        envelope: {
          format: "sispermbg_user_backup_v1",
          schemaVersion: parsed.envelope.schemaVersion,
          exportedAt: parsed.envelope.exportedAt,
          exportedBy: parsed.envelope.exportedBy,
          user: {
            uid: matched.uid,
            email: matched.email,
            namaLengkap: matched.namaLengkap,
            namaSPPG: matched.namaSPPG,
            profesi: matched.profesi,
            peran: matched.peran,
          },
          workspace: matched.workspace,
        },
      });
    } catch (err: any) {
      setSnapshotMessage({
        type: "error",
        text: err?.message || "Gagal membaca file backup JSON.",
      });
    }
  };

  const handleConfirmUserRestore = (mode: "merge" | "replace") => {
    if (!pendingUserRestore || !onRestoreWorkspace) return;
    onRestoreWorkspace(pendingUserRestore.envelope.workspace, mode);
    setPendingUserRestore(null);
    setSnapshotMessage({
      type: "success",
      text:
        mode === "merge"
          ? "Backup berhasil digabung secara aman tanpa menghapus data yang sudah Anda selesaikan."
          : "Lembar kerja dipulihkan dari file backup (data sebelumnya diamankan di Arsip Otomatis).",
    });
    setTimeout(() => setSnapshotMessage(null), 6000);
  };

  const defaultExportTitle = useMemo(() => {
    if (effectiveRange.start && effectiveRange.end) {
      return effectiveRange.start === effectiveRange.end
        ? `Laporan SISPERMBG - ${effectiveRange.start}`
        : `Laporan SISPERMBG - ${effectiveRange.start} sd ${effectiveRange.end}`;
    }
    return "Laporan Lengkap SISPERMBG";
  }, [effectiveRange]);

  const hierarchyPreviewPath = useMemo(() => {
    const activeEmail = driveSession?.email || resolvedUserEmail || "Email Pengguna";
    const periodLabel =
      effectiveRange.start && effectiveRange.end
        ? `${effectiveRange.start} sd ${effectiveRange.end}`
        : "Periode Aktif";
    return `Arsip SISPERMBG / ${resolvedSppgName} / ${resolvedUserRole} - ${activeEmail} / ${periodLabel}`;
  }, [driveSession?.email, resolvedUserEmail, resolvedUserRole, resolvedSppgName, effectiveRange]);

  const handleConnectDrive = async (skipLoginHint = false) => {
    setDriveError(null);
    setDriveErrorCode(null);
    setIsConnectingDrive(true);
    try {
      const session = await connectGoogleDrive(resolvedUserEmail || undefined, {
        skipLoginHint,
        bindToUserEmail: !skipLoginHint,
      });
      setDriveSession(session);
      return session;
    } catch (err: any) {
      if (err instanceof DriveConnectionError) {
        setDriveErrorCode(err.code);
        setDriveError(err.message);
      } else {
        setDriveErrorCode("unknown");
        setDriveError(err?.message || "Gagal menghubungkan Google Drive & Docs.");
      }
      return null;
    } finally {
      setIsConnectingDrive(false);
    }
  };

  const handleCancelConnectDrive = () => {
    cancelGoogleDriveConnect();
    setIsConnectingDrive(false);
  };

  const handleDisconnectDrive = () => {
    clearDriveSession();
    setDriveSession(null);
    setDriveError(null);
    setDriveErrorCode(null);
  };

  const handleOpenPreviewModal = () => {
    setDriveError(null);
    setWordDownloadMessage(null);
    if (docsSectionSelection.length === 0) {
      setDriveError("Pilih minimal 1 folder laporan sebelum membuka pratinjau ekspor.");
      return;
    }
    if (!customDocTitle.trim()) {
      setCustomDocTitle(defaultExportTitle);
    }
    setIsPreviewModalOpen(true);
  };

  const buildArchiveDocxForExport = async (
    pSize: WordPaperSize,
    orient: WordOrientation
  ): Promise<WordDocxResult> => {
    if (docsSectionSelection.length === 0) {
      throw new Error("Pilih minimal 1 folder laporan sebelum mengunduh dokumen Word (.docx).");
    }
    return await generateArchiveDocxBlob({
      bundle,
      filteredDays,
      selectedFolders: docsSectionSelection,
      startDate: effectiveRange.start,
      endDate: effectiveRange.end,
      profile,
      kopLines,
      leftLogo,
      rightLogo,
      leftLogoCrop,
      rightLogoCrop,
      kopConfig,
      paperSize: pSize,
      orientation: orient,
      includeDashboardSummary,
      pmSettings,
      documentTitle: customDocTitle.trim() || defaultExportTitle,
      userEmail: driveSession?.email || resolvedUserEmail || undefined,
    });
  };

  const buildArchivePdfForExport = async (
    pSize: "A4" | "F4",
    orient: ArchivePaperOrientation
  ): Promise<PdfExportResult> => {
    if (docsSectionSelection.length === 0) {
      throw new Error("Pilih minimal 1 bagian laporan sebelum membuat dokumen PDF.");
    }
    return await generateCompleteArchivePdfBlob({
      bundle,
      filteredDays,
      selectedFolders: docsSectionSelection,
      startDate: effectiveRange.start,
      endDate: effectiveRange.end,
      profile,
      kopLines,
      leftLogo,
      rightLogo,
      leftLogoCrop,
      rightLogoCrop,
      kopConfig,
      paperSize: pSize,
      orientation: orient,
      includeDashboardSummary,
      pmSettings,
      documentTitle: customDocTitle.trim() || defaultExportTitle,
      userEmail: driveSession?.email || resolvedUserEmail || undefined,
    });
  };

  const handleOpenPdfPreviewFromToolbar = async () => {
    setDriveError(null);
    setWordDownloadMessage(null);
    if (docsSectionSelection.length === 0) {
      setDriveError("Pilih minimal 1 bagian laporan sebelum meninjau dan mengunduh PDF lengkap.");
      return;
    }
    setIsExportingPdf(true);
    try {
      const res = await buildArchivePdfForExport(exportPaperSize, exportOrientation);
      setPdfPreviewInitialResult(res);
      setIsPdfPreviewOpen(true);
    } catch (err: any) {
      setDriveError(err?.message || "Gagal menyiapkan pratinjau dokumen PDF lengkap.");
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleOpenWordPreviewFromToolbar = async () => {
    setDriveError(null);
    setWordDownloadMessage(null);
    if (docsSectionSelection.length === 0) {
      setDriveError("Pilih minimal 1 folder laporan sebelum mengunduh dokumen Word (.docx).");
      return;
    }
    setIsExportingWord(true);
    try {
      const res = await buildArchiveDocxForExport(exportPaperSize, exportOrientation);
      setWordPreviewInitialResult(res);
      setIsWordPreviewOpen(true);
    } catch (err: any) {
      setDriveError(err?.message || "Gagal menyiapkan pratinjau dokumen Word (.docx).");
    } finally {
      setIsExportingWord(false);
    }
  };

  const handleDownloadWordDocx = async () => {
    setDriveError(null);
    setWordDownloadMessage(null);
    if (docsSectionSelection.length === 0) {
      setDriveError("Pilih minimal 1 folder laporan sebelum mengunduh dokumen Word (.docx).");
      return;
    }
    setIsExportingWord(true);
    try {
      const { blob, filename } = await buildArchiveDocxForExport(exportPaperSize, exportOrientation);

      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 1500);

      setWordDownloadMessage(
        `Dokumen Word (${filename}) berhasil dibuat (${exportPaperSize} ${
          exportOrientation === "landscape" ? "Lanskap" : "Potret"
        }) lengkap dengan KOP di setiap halaman.`
      );
    } catch (err: any) {
      setDriveError(err?.message || "Gagal membuat dokumen Word (.docx).");
    } finally {
      setIsExportingWord(false);
    }
  };

  const handleOpenDocsConfirm = () => {
    setDriveError(null);
    if (!driveSession) {
      setDriveError(
        "Silakan hubungkan akun Google (Drive & Docs) terlebih dahulu untuk mengekstrak & mencetak laporan via Google Docs."
      );
      return;
    }
    if (docsSectionSelection.length === 0) {
      setDriveError("Pilih minimal 1 folder laporan sebelum mengekstrak ke Google Docs.");
      return;
    }
    if (!customDocTitle.trim()) {
      setCustomDocTitle(defaultExportTitle);
    }
    setIsConfirmDocsModalOpen(true);
  };

  const handleExtractGoogleDocsEntry = async () => {
    setDriveError(null);
    if (docsSectionSelection.length === 0) {
      setDriveError("Pilih minimal 1 folder laporan sebelum mengekstrak ke Google Docs.");
      return;
    }
    if (!driveSession) {
      const session = await handleConnectDrive(false);
      if (!session) return;
    }
    if (!customDocTitle.trim()) {
      setCustomDocTitle(defaultExportTitle);
    }
    setIsConfirmDocsModalOpen(true);
  };

  const handleExecuteExtractGoogleDocs = async () => {
    if (!driveSession) return;
    setIsExtractingDocs(true);
    setDriveError(null);

    try {
      const validatedShareEmail =
        enableFolderSharing && isValidDriveShareEmail(shareWithEmail)
          ? shareWithEmail.trim().toLowerCase()
          : undefined;

      const result = await extractArchiveToGoogleDocs({
        accessToken: driveSession.accessToken,
        bundle,
        filteredDays,
        selectedFolders: docsSectionSelection,
        startDate: effectiveRange.start,
        endDate: effectiveRange.end,
        profile,
        kopLines,
        leftLogo,
        rightLogo,
        leftLogoCrop,
        rightLogoCrop,
        kopConfig,
        paperSize: exportPaperSize,
        orientation: exportOrientation,
        includeDashboardSummary,
        pmSettings,
        documentTitle: customDocTitle.trim() || defaultExportTitle,
        organizationConfig: {
          sppgName: resolvedSppgName,
          userEmail: driveSession.email || resolvedUserEmail || undefined,
          userRole: resolvedUserRole,
          shareWithEmail: validatedShareEmail,
          shareRole,
        },
      });

      setLastExtractedDoc(result);
      const nextHistory = [result, ...docsHistory.filter((h) => h.documentId !== result.documentId)].slice(
        0,
        20
      );
      setDocsHistory(nextHistory);
      try {
        writeScopedWorkspaceStorage("sisper_google_docs_history", JSON.stringify(nextHistory), userUid);
      } catch {
        // ignore quota limits
      }
      setIsConfirmDocsModalOpen(false);
      setIsPreviewModalOpen(false);
    } catch (err: any) {
      setDriveError(err?.message || "Gagal mengekstrak dokumen ke Google Docs.");
      setIsConfirmDocsModalOpen(false);
    } finally {
      setIsExtractingDocs(false);
    }
  };

  // Optional Batch PDF Drive upload helpers
  const pdfDailyEntries: DailyArchiveEntry[] = useMemo(
    () =>
      filteredDays.map((d) => ({
        id: d.id,
        monthKey: d.monthKey,
        dateStr: d.dateStr,
        hariKe: d.hariKe,
        primaryMenuName: d.primaryMenuName,
        sourceLabel: d.sourceLabel,
        pm: d.pm,
        menus: d.menus,
        foodCosts: d.foodCosts,
        notaItems: d.notaItems,
        notaTotalBelanja: d.notaTotalBelanja,
      })),
    [filteredDays]
  );

  const selectedPdfTasks = useMemo(() => {
    const tasks: Array<{
      key: string;
      entry: DailyArchiveEntry;
      category: ArchiveCategory;
      fileName: string;
      menuFolderName: string;
    }> = [];
    pdfDailyEntries.forEach((entry) => {
      (["jumlah_pm", "menu", "food_cost", "nota_pesanan"] as ArchiveCategory[]).forEach((cat) => {
        const key = `${entry.id}::${cat}`;
        if (selectedPdfMap[key]) {
          tasks.push({
            key,
            entry,
            category: cat,
            fileName: buildArchivePdfFilename(entry, cat),
            menuFolderName: sanitizeDriveName(
              entry.primaryMenuName || `Menu Hari ${entry.hariKe}`,
              `Menu Hari ${entry.hariKe}`
            ),
          });
        }
      });
    });
    return tasks;
  }, [pdfDailyEntries, selectedPdfMap]);

  const handleExecuteDrivePdfUpload = async () => {
    if (!driveSession || selectedPdfTasks.length === 0) return;
    setIsUploadingToDrive(true);
    setDriveError(null);
    setLastUploadResults(null);
    setUploadProgress({
      done: 0,
      total: selectedPdfTasks.length,
      currentLabel: "Menyiapkan folder di Google Drive...",
    });

    try {
      const token = driveSession.accessToken;
      const monthLabel =
        selectedMonth && dateFilterMode === "bulan_penuh"
          ? formatIndonesianMonthYear(selectedMonth)
          : `${effectiveRange.start || "Semua"} sd ${effectiveRange.end || "Semua"}`;
      const monthFolderName = `Arsip ${monthLabel}`;
      const validatedShareEmail =
        enableFolderSharing && isValidDriveShareEmail(shareWithEmail)
          ? shareWithEmail.trim().toLowerCase()
          : undefined;
      const hierarchy = await ensureOrganizationalDriveHierarchy(token, {
        sppgName: resolvedSppgName,
        userEmail: driveSession.email || resolvedUserEmail || "Akun_Pengguna",
        userRole: resolvedUserRole,
        periodLabel: monthFolderName,
        folderCategory: "Arsip PDF Harian",
        shareWithEmail: validatedShareEmail,
        shareRole,
      });
      const monthFolder = hierarchy.targetFolder;

      const menuFolderCache: Record<string, { id: string; name: string; webViewLink?: string }> = {};
      const folderUploadsMap: Record<
        string,
        { menuName: string; webViewLink?: string; files: DriveUploadResult[] }
      > = {};

      for (let idx = 0; idx < selectedPdfTasks.length; idx++) {
        const task = selectedPdfTasks[idx];
        setUploadProgress({
          done: idx,
          total: selectedPdfTasks.length,
          currentLabel: `Mengunggah PDF: ${task.fileName}`,
        });

        let targetFolder = monthFolder;
        if (separateByMenuFolder) {
          if (!menuFolderCache[task.menuFolderName]) {
            menuFolderCache[task.menuFolderName] = await findOrCreateDriveFolder(
              token,
              task.menuFolderName,
              monthFolder.id
            );
          }
          targetFolder = menuFolderCache[task.menuFolderName];
        }

        const pdfBlob = generateArchivePdfBlob({
          entry: task.entry,
          category: task.category,
          profile,
          kopLines,
          leftLogo,
          rightLogo,
          kopConfig,
          paperSize: exportPaperSize,
        });

        const uploaded = await uploadPdfToDriveFolder(token, targetFolder.id, task.fileName, pdfBlob);
        const groupKey = targetFolder.name;
        if (!folderUploadsMap[groupKey]) {
          folderUploadsMap[groupKey] = {
            menuName: groupKey,
            webViewLink: targetFolder.webViewLink,
            files: [],
          };
        }
        folderUploadsMap[groupKey].files.push({
          ...uploaded,
          folderWebViewLink: targetFolder.webViewLink,
        });
      }

      const menuFoldersArr = Object.values(folderUploadsMap);
      setLastUploadResults({
        rootFolderName: hierarchy.hierarchyPath,
        monthFolderLink: monthFolder.webViewLink,
        menuFolders: menuFoldersArr,
      });

      const logItem: DriveArchiveLogItem = {
        id: `log_${Date.now()}`,
        sentAt: new Date().toLocaleString("id-ID"),
        driveEmail: driveSession.email,
        monthLabel,
        folderName: hierarchy.hierarchyPath,
        folderLink: monthFolder.webViewLink,
        fileCount: selectedPdfTasks.length,
        files: menuFoldersArr.flatMap((mf) =>
          mf.files.map((f) => ({ name: f.name, webViewLink: f.webViewLink, menuFolder: mf.menuName }))
        ),
      };
      const nextLogs = [logItem, ...driveLogs].slice(0, 20);
      setDriveLogs(nextLogs);
      try {
        writeScopedWorkspaceStorage("sisper_drive_archive_logs", JSON.stringify(nextLogs), userUid);
      } catch {
        // ignore quota limits
      }
      setIsConfirmPdfModalOpen(false);
    } catch (err: any) {
      setDriveError(err?.message || "Gagal mengunggah arsip PDF ke Google Drive.");
      setIsConfirmPdfModalOpen(false);
    } finally {
      setIsUploadingToDrive(false);
    }
  };

  const executeConfirmedPeriodAction = () => {
    if (!confirmPeriodAction) return;
    if (confirmPeriodAction.kind === "load" && loadPeriod) {
      loadPeriod(confirmPeriodAction.period);
      setSnapshotMessage({
        type: "success",
        text: `Berhasil membuka arsip "${confirmPeriodAction.period.namaPeriode}" ke lembar kerja aktif.`,
      });
    } else if (confirmPeriodAction.kind === "delete" && setSavedPeriods) {
      setSavedPeriods(savedPeriods.filter((p) => p.id !== confirmPeriodAction.period.id));
      setSnapshotMessage({
        type: "success",
        text: `Arsip "${confirmPeriodAction.period.namaPeriode}" telah dihapus dari riwayat cloud.`,
      });
    }
    setConfirmPeriodAction(null);
  };

  const foldersToDisplay = useMemo(
    () =>
      activeFolder === "all"
        ? STANDARDIZED_ARCHIVE_FOLDERS
        : STANDARDIZED_ARCHIVE_FOLDERS.filter((f) => f.id === activeFolder),
    [activeFolder]
  );

  const rangeBadgeLabel = formatArchiveRangeLabel(effectiveRange.start, effectiveRange.end);

  const completenessItems = useMemo<CompletenessCheckItem[]>(() => {
    const profileFields = [
      Boolean(profile?.namaLembaga?.trim()),
      Boolean(profile?.alamat?.trim()),
      Boolean(profile?.namaKepala?.trim()),
      Boolean(profile?.namaAhliGizi?.trim()),
    ];
    const filledProfileCount = profileFields.filter(Boolean).length;

    const ttdCount = TTD_IMAGE_KEYS.filter((k) =>
      isValidSignatureImageSrc((profile?.ttdConfig as unknown as Record<string, unknown> | undefined)?.[k])
    ).length;

    const hasLeftLogo = Boolean(leftLogo && leftLogo.trim().length > 0);
    const hasRightLogo = Boolean(rightLogo && rightLogo.trim().length > 0);
    const logoCount = (hasLeftLogo ? 1 : 0) + (hasRightLogo ? 1 : 0);

    const pmDayCount = (harianPM || []).filter((d) =>
      Array.isArray(d.sasaran)
        ? d.sasaran.some(
            (s) =>
              (Number(s.porsiKecil) || 0) +
                (Number(s.porsiBesar) || 0) +
                (Number(s.alergiKecil) || 0) +
                (Number(s.alergiBesar) || 0) >
              0
          )
        : false
    ).length;

    const menuDayCount =
      (masterMenu?.plans || []).reduce(
        (acc, p) =>
          acc +
          (p.days || []).filter(
            (m) =>
              Boolean(m?.namaMenu?.trim()) ||
              Boolean(m?.karbohidrat?.trim()) ||
              Boolean(m?.laukHewani?.trim())
          ).length,
        0
      ) +
      (masterMenu?.usiaSekolah || []).filter((m) => Boolean(m?.namaMenu?.trim())).length;

    const fcDayCount = (foodCostDays || []).filter(
      (d) =>
        (d.porsiBesarBahan?.length || 0) > 0 ||
        (d.porsiKecilBahan?.length || 0) > 0 ||
        (d.categoryEntries?.length || 0) > 0
    ).length;

    const photoCount = Object.values(hydratedIkssPhotos || {}).filter(
      (v) => typeof v === "string" && v.trim().length > 0
    ).length;

    return [
      {
        id: "profile",
        label: "Profil SPPG",
        detail:
          filledProfileCount === 4
            ? "Nama, alamat, Kepala & Ahli Gizi lengkap"
            : `${filledProfileCount}/4 identitas utama terisi`,
        ready: filledProfileCount === 4,
        targetTab: "sppg",
      },
      {
        id: "ttd",
        label: "TTD Digital",
        detail: ttdCount > 0 ? `${ttdCount} tanda tangan terunggah` : "Belum ada TTD digital",
        ready: ttdCount > 0,
        targetTab: "sppg",
      },
      {
        id: "logo",
        label: "Logo KOP Surat",
        detail: logoCount > 0 ? `${logoCount} logo KOP terpasang` : "Belum ada logo KOP",
        ready: logoCount > 0,
        targetTab: "sppg",
      },
      {
        id: "pm",
        label: "Penerima Manfaat",
        detail: pmDayCount > 0 ? `${pmDayCount} hari terisi PM` : "Belum ada data PM harian",
        ready: pmDayCount > 0,
        targetTab: "penerima",
      },
      {
        id: "menu_fc",
        label: "Menu & Food Cost",
        detail:
          menuDayCount > 0 && fcDayCount > 0
            ? `${menuDayCount} entri menu · ${fcDayCount} hari FC`
            : menuDayCount > 0
              ? `${menuDayCount} entri menu · Food Cost kosong`
              : "Belum ada menu & rincian FC",
        ready: menuDayCount > 0 && fcDayCount > 0,
        targetTab: menuDayCount === 0 ? "menu" : "foodcost",
      },
      {
        id: "ikss_foto",
        label: "Foto Makanan IKSS",
        detail: photoCount > 0 ? `${photoCount} foto dokumentasi tersimpan` : "Belum ada foto makanan",
        ready: photoCount > 0,
        targetTab: "ikss",
      },
    ];
  }, [profile, leftLogo, rightLogo, harianPM, masterMenu, foodCostDays, hydratedIkssPhotos]);

  return (
    <div id="arsip-dokumen-tab" className="space-y-4 sm:space-y-6 font-sans">
      {/* HEADER */}
      <div className="bg-white rounded-xl sm:rounded-2xl border border-slate-200 p-3 sm:p-5 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-3 sm:gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
              <Archive className="w-5 h-5 text-indigo-600" />
              Arsip Dokumen Terpadu &amp; Ekstrak Cetak Google Docs
            </h2>
            {isDemo && (
              <span className="px-2.5 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-md text-[10px] font-extrabold uppercase tracking-wider">
                Mode Demo Aktif
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 max-w-4xl">
            Susunan laporan lengkap terstandar seluruh lembar kerja (<strong>1. Cover Handbook</strong> →{" "}
            <strong>2. Rujukan AKG</strong> → <strong>3. Penerima Manfaat</strong> →{" "}
            <strong>4. Master Menu</strong> → <strong>5. Nilai Gizi</strong> →{" "}
            <strong>6. Food Cost</strong> → <strong>7. PO Bahan Baku</strong> →{" "}
            <strong>8. Menu IKSS &amp; Foto</strong> → <strong>9. Semua Form SOP</strong>) untuk laporan{" "}
            <strong>Harian, 1 Minggu, 2 Minggu, 4 Minggu, hingga 1 Bulan Penuh</strong> siap unduh{" "}
            <strong>PDF</strong>, <strong>Word (.docx)</strong>, dan <strong>Google Docs</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <input
            ref={backupFileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleSelectBackupFile}
            className="hidden"
          />
          <button
            type="button"
            onClick={handleDownloadPersonalBackup}
            title="Unduh cadangan penuh seluruh panel & arsip (.JSON)"
            className="px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shadow-xs"
          >
            <Database className="w-4 h-4 text-indigo-600" />
            Backup (.JSON)
          </button>
          {onRestoreWorkspace && (
            <button
              type="button"
              onClick={() => backupFileInputRef.current?.click()}
              title="Pulihkan atau gabungkan cadangan dari file .JSON secara aman"
              className="px-3.5 py-2 bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-300 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shadow-xs"
            >
              <Upload className="w-4 h-4 text-emerald-600" />
              Pulihkan (.JSON)
            </button>
          )}
          <button
            type="button"
            onClick={handleSnapshotMonthToArchive}
            className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shadow-xs"
          >
            <Save className="w-4 h-4 text-emerald-400" />
            Simpan Snapshot Cloud
          </button>
        </div>
      </div>

      <CompletenessChecklistCard
        items={completenessItems}
        onNavigateTab={(tabId) => {
          onNavigateTab?.(tabId);
        }}
      />

      {snapshotMessage && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-3 ${
            snapshotMessage.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-900"
              : "bg-rose-50 border-rose-200 text-rose-900"
          }`}
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {snapshotMessage.text}
          </span>
          <button
            type="button"
            onClick={() => setSnapshotMessage(null)}
            className="font-bold hover:underline cursor-pointer"
          >
            Tutup
          </button>
        </div>
      )}

      {/* CENTRALIZED WORD (.DOCX) & GOOGLE DOCS EXTRACTION HUB */}
      <div className="bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-white rounded-xl sm:rounded-2xl p-3 sm:p-5 shadow-md space-y-3 sm:space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <FileText className="w-5 h-5 text-sky-400" />
              <h3 className="font-extrabold text-sm md:text-base">
                Ekspor Otomatis Word (.DOCX) &amp; Google Docs (Presisi Dasbor + KOP Setiap Halaman)
              </h3>
            </div>

            {/* Auto-recognized approved session badge */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/35 text-emerald-200 text-[11px] font-bold">
                <UserCheck className="w-3.5 h-3.5 text-emerald-400" />
                {userApproved ? "Sesi Terverifikasi Admin" : "Sesi Aktif"}:{" "}
                <strong className="text-white">{userName || resolvedUserEmail || "Pengguna"}</strong>
                {resolvedUserEmail ? ` (${resolvedUserEmail})` : ""} • Peran:{" "}
                <strong className="text-emerald-300">{resolvedUserRole}</strong> • {resolvedSppgName}
              </span>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed max-w-3xl">
              Tarik seluruh data panel &amp; ringkasan <strong>Analisis Gizi vs Cost Dasbor</strong> ke dokumen{" "}
              <strong>Word (.docx)</strong> atau <strong>Google Docs</strong> terhubung ke email masing-masing
              dengan pratinjau ukuran kertas (A4/F4), orientasi (Potret/Lanskap), serta KOP surat di setiap halaman.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {driveSession ? (
              <div className="flex flex-wrap items-center gap-2">
                <div className="px-3 py-2 bg-emerald-500/15 border border-emerald-400/40 rounded-xl text-xs flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  <span className="text-emerald-200 font-bold">
                    Google Docs Terhubung: {driveSession.email}
                  </span>
                </div>
                {resolvedUserEmail &&
                  driveSession.email.toLowerCase() !== resolvedUserEmail.toLowerCase() && (
                    <button
                      type="button"
                      onClick={() => handleConnectDrive(false)}
                      disabled={isConnectingDrive}
                      className="px-3 py-2 bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 rounded-xl text-xs font-bold border border-sky-400/35 transition cursor-pointer disabled:opacity-60"
                    >
                      Pakai Email ({resolvedUserEmail})
                    </button>
                  )}
                <button
                  type="button"
                  onClick={() => handleConnectDrive(true)}
                  disabled={isConnectingDrive}
                  className="px-3 py-2 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-bold border border-white/15 transition cursor-pointer disabled:opacity-60"
                >
                  {isConnectingDrive ? "Menghubungkan..." : "Ganti Email"}
                </button>
                <button
                  type="button"
                  onClick={handleDisconnectDrive}
                  disabled={isConnectingDrive}
                  className="px-3 py-2 bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 rounded-xl text-xs font-bold border border-rose-400/30 transition cursor-pointer"
                >
                  Putuskan
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleConnectDrive(false)}
                  disabled={isConnectingDrive}
                  className="inline-flex items-center gap-2.5 bg-white hover:bg-slate-50 text-[#1F1F1F] border border-[#747775] px-4 py-2 rounded-xl text-xs font-bold shadow-sm transition cursor-pointer disabled:opacity-60"
                >
                  {isConnectingDrive ? (
                    <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                  ) : (
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
                      />
                    </svg>
                  )}
                  <span>
                    {isConnectingDrive
                      ? "Menghubungkan..."
                      : resolvedUserEmail && !resolvedUserEmail.endsWith("@sispermbg.id")
                      ? `Hubungkan Google Docs (${resolvedUserEmail})`
                      : "Hubungkan Google Docs (Email Anda)"}
                  </span>
                </button>
                {resolvedUserEmail && !isConnectingDrive && (
                  <button
                    type="button"
                    onClick={() => handleConnectDrive(true)}
                    className="px-3 py-2 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-bold border border-white/15 transition cursor-pointer"
                  >
                    Pilih Email Lain
                  </button>
                )}
                {isConnectingDrive && (
                  <button
                    type="button"
                    onClick={handleCancelConnectDrive}
                    className="px-3 py-2 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-bold border border-white/20 transition cursor-pointer"
                  >
                    Batal
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Paper Size, Orientation, Dashboard Precision Toggle & Export Actions */}
        <div className="bg-white/5 border border-white/10 rounded-xl p-3.5 space-y-3">
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              {/* Paper Size Toggle */}
              <div className="flex items-center bg-slate-950/60 border border-white/15 rounded-xl p-1">
                <button
                  type="button"
                  onClick={() => setExportPaperSize("A4")}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition ${
                    exportPaperSize === "A4"
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-300 hover:text-white"
                  }`}
                >
                  Kertas A4
                </button>
                <button
                  type="button"
                  onClick={() => setExportPaperSize("F4")}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition ${
                    exportPaperSize === "F4"
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-300 hover:text-white"
                  }`}
                >
                  Kertas F4
                </button>
              </div>

              {/* Orientation Toggle */}
              <div className="flex items-center bg-slate-950/60 border border-white/15 rounded-xl p-1">
                <button
                  type="button"
                  onClick={() => setExportOrientation("portrait")}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer inline-flex items-center gap-1 transition ${
                    exportOrientation === "portrait"
                      ? "bg-sky-400 text-slate-950 shadow-xs"
                      : "text-slate-300 hover:text-white"
                  }`}
                >
                  <RectangleVertical className="w-3.5 h-3.5" />
                  Potret
                </button>
                <button
                  type="button"
                  onClick={() => setExportOrientation("landscape")}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer inline-flex items-center gap-1 transition ${
                    exportOrientation === "landscape"
                      ? "bg-sky-400 text-slate-950 shadow-xs"
                      : "text-slate-300 hover:text-white"
                  }`}
                >
                  <RectangleHorizontal className="w-3.5 h-3.5" />
                  Lanskap
                </button>
              </div>

              {/* Include Dashboard Table Toggle */}
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-950/50 border border-white/10 text-[11px] font-bold text-slate-200 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeDashboardSummary}
                  onChange={(e) => setIncludeDashboardSummary(e.target.checked)}
                  className="w-3.5 h-3.5 accent-emerald-400 rounded cursor-pointer"
                />
                <span>Sertakan Tabel Dasbor (Gizi vs Cost)</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setDocsSectionSelection(STANDARDIZED_ARCHIVE_FOLDERS.map((f) => f.id))}
                className="px-2.5 py-1.5 bg-white/10 hover:bg-white/20 text-white rounded-xl text-[11px] font-bold transition cursor-pointer"
              >
                Pilih Semua 9 Bagian
              </button>

              <button
                type="button"
                onClick={handleOpenPreviewModal}
                className="px-3.5 py-1.5 bg-white/15 hover:bg-white/25 text-white border border-white/20 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5 text-amber-300" />
                Pratinjau Kertas ({exportPaperSize} • {exportOrientation === "landscape" ? "Lanskap" : "Potret"})
              </button>

              <button
                type="button"
                onClick={handleOpenPdfPreviewFromToolbar}
                disabled={isExportingPdf}
                className="px-4 py-1.5 bg-rose-500 hover:bg-rose-400 text-white rounded-xl text-xs font-black inline-flex items-center gap-1.5 transition cursor-pointer shadow-sm disabled:opacity-50"
              >
                {isExportingPdf ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Eye className="w-3.5 h-3.5" />
                )}
                {isExportingPdf ? "Menyiapkan Pratinjau..." : "Tinjau & Unduh PDF (.PDF)"}
              </button>

              <button
                type="button"
                onClick={handleOpenWordPreviewFromToolbar}
                disabled={isExportingWord}
                className="px-4 py-1.5 bg-emerald-400 hover:bg-emerald-300 text-slate-950 rounded-xl text-xs font-black inline-flex items-center gap-1.5 transition cursor-pointer shadow-sm disabled:opacity-50"
              >
                {isExportingWord ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                {isExportingWord ? "Menyiapkan Pratinjau..." : "Tinjau & Unduh Word (.DOCX)"}
              </button>

              <button
                type="button"
                onClick={handleExtractGoogleDocsEntry}
                disabled={isExtractingDocs || isConnectingDrive}
                className="px-4 py-1.5 bg-sky-400 hover:bg-sky-300 text-slate-950 rounded-xl text-xs font-black inline-flex items-center gap-1.5 transition cursor-pointer shadow-sm disabled:opacity-50"
              >
                {isExtractingDocs ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Printer className="w-3.5 h-3.5" />
                )}
                {driveSession ? "Ekstrak Google Docs" : "Hubungkan & Ekstrak Google Docs"}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px] text-slate-300">
            <span>
              Susunan Bagian Laporan ({docsSectionSelection.length}/{STANDARDIZED_ARCHIVE_FOLDERS.length} Bagian Aktif) —{" "}
              <strong className="text-sky-300">
                {rangeBadgeLabel} ({filteredDays.length} Hari)
              </strong>
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-9 gap-2">
            {STANDARDIZED_ARCHIVE_FOLDERS.map((f) => {
              const checked = docsSectionSelection.includes(f.id);
              return (
                <label
                  key={f.id}
                  className={`p-2 rounded-lg border text-[11px] font-bold flex items-center gap-2 cursor-pointer transition select-none ${
                    checked
                      ? "bg-sky-500/20 border-sky-400 text-white"
                      : "bg-white/5 border-white/10 text-slate-400 hover:bg-white/10"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleDocsSection(f.id)}
                    className="w-3.5 h-3.5 accent-sky-400 rounded cursor-pointer shrink-0"
                  />
                  <span className="truncate">{f.title}</span>
                </label>
              );
            })}
          </div>

          {/* Organizational Drive Hierarchy & Folder Access Permissions */}
          <div className="pt-2 border-t border-white/10 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-[11px]">
            <div className="flex items-start gap-2 text-slate-200 min-w-0">
              <FolderTree className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <span className="text-slate-400 font-semibold">Hierarki Folder Drive Organisasi: </span>
                <span className="font-bold text-amber-200 break-all">{hierarchyPreviewPath}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <label className="inline-flex items-center gap-1.5 text-slate-200 font-bold cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={enableFolderSharing}
                  onChange={(e) => setEnableFolderSharing(e.target.checked)}
                  className="w-3.5 h-3.5 accent-amber-400 rounded cursor-pointer"
                />
                <span>Bagikan Akses Folder SPPG ke Email:</span>
              </label>

              {enableFolderSharing && (
                <>
                  <input
                    type="email"
                    value={shareWithEmail}
                    onChange={(e) => setShareWithEmail(e.target.value)}
                    placeholder="admin.sppg@gmail.com"
                    className="px-2.5 py-1 rounded-lg bg-slate-950/70 border border-white/20 text-white placeholder:text-slate-400 text-[11px] w-48 focus:outline-none focus:border-amber-400"
                  />
                  <select
                    value={shareRole}
                    onChange={(e) => setShareRole(e.target.value === "writer" ? "writer" : "reader")}
                    className="px-2 py-1 rounded-lg bg-slate-950/70 border border-white/20 text-white text-[11px] font-bold cursor-pointer"
                  >
                    <option value="reader">Lihat Saja (Reader)</option>
                    <option value="writer">Edit &amp; Kelola (Writer)</option>
                  </select>
                </>
              )}
            </div>
          </div>
        </div>

        {wordDownloadMessage && (
          <div className="bg-emerald-500/15 border border-emerald-400/50 rounded-xl p-3.5 flex items-center justify-between gap-3 text-xs">
            <span className="flex items-center gap-2 text-emerald-200 font-bold">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              {wordDownloadMessage}
            </span>
            <button
              type="button"
              onClick={() => setWordDownloadMessage(null)}
              className="text-emerald-200 font-bold hover:underline cursor-pointer shrink-0"
            >
              Tutup
            </button>
          </div>
        )}

        {driveError && (
          <div className="bg-rose-500/15 border border-rose-400/40 text-rose-100 rounded-xl p-3.5 text-xs space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <span className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
                <span className="leading-relaxed">{driveError}</span>
              </span>
              <button
                type="button"
                onClick={() => {
                  setDriveError(null);
                  setDriveErrorCode(null);
                }}
                className="text-rose-200 font-bold hover:underline shrink-0 cursor-pointer"
              >
                Tutup
              </button>
            </div>

            {(driveErrorCode === "testing_access_denied" ||
              driveErrorCode === "popup_closed" ||
              driveErrorCode === "popup_timeout") && (
              <div className="bg-slate-950/60 border border-white/10 rounded-lg p-3 space-y-2 text-[11px] text-slate-200">
                <div className="font-bold text-amber-300">
                  Panduan Mengatasi Error 403 / Otorisasi Google Workspace:
                </div>
                <ol className="list-decimal list-inside space-y-1 text-slate-300 leading-relaxed">
                  <li>
                    Buka{" "}
                    <a
                      href={DRIVE_OAUTH_AUDIENCE_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-emerald-300 font-bold underline inline-flex items-center gap-0.5"
                    >
                      Google Auth Platform → Audience <ExternalLink className="w-3 h-3" />
                    </a>{" "}
                    dan pastikan email Anda terdaftar di Test users atau klik Publish App.
                  </li>
                </ol>
                <button
                  type="button"
                  onClick={() => handleConnectDrive(true)}
                  disabled={isConnectingDrive}
                  className="px-3 py-1.5 bg-white text-slate-900 hover:bg-slate-100 rounded-lg font-bold text-[11px] cursor-pointer"
                >
                  Pilih Akun Google Lain
                </button>
              </div>
            )}
          </div>
        )}

        {/* Prominent Link Banner After Extraction */}
        {lastExtractedDoc && (
          <div className="bg-emerald-500/15 border border-emerald-400/50 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-emerald-200 font-extrabold text-xs">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Dokumen Google Docs Berhasil Diekstrak: {lastExtractedDoc.title}</span>
              </div>
              <p className="text-[11px] text-emerald-100/80">
                Lokasi Folder:{" "}
                <strong>{lastExtractedDoc.hierarchyPath || `Arsip SISPERMBG / ${lastExtractedDoc.folderName}`}</strong>{" "}
                • {lastExtractedDoc.includedSections.length} Bagian • {lastExtractedDoc.dayCount} Hari •{" "}
                {lastExtractedDoc.paperSize || exportPaperSize}{" "}
                {(lastExtractedDoc.orientation || exportOrientation) === "landscape" ? "Lanskap" : "Potret"}
              </p>
              {lastExtractedDoc.permissionResult && (
                <p className="text-[11px] text-amber-200 font-semibold">
                  {lastExtractedDoc.permissionResult.applied
                    ? `Hak akses folder (${lastExtractedDoc.permissionResult.role}) berhasil diberikan ke ${lastExtractedDoc.permissionResult.targetEmail}.`
                    : lastExtractedDoc.permissionResult.warning ||
                      `Penerapan izin folder ke ${lastExtractedDoc.permissionResult.targetEmail} dilewati.`}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <a
                href={lastExtractedDoc.editUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2 bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-black rounded-xl text-xs inline-flex items-center gap-1.5 shadow-sm transition"
              >
                <FileText className="w-4 h-4" />
                Buka Google Docs (Rapikan &amp; Cetak)
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
              <a
                href={lastExtractedDoc.printPreviewUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-2 bg-white/15 hover:bg-white/25 text-white font-bold rounded-xl text-xs inline-flex items-center gap-1.5 transition"
              >
                Pratinjau Docs <ExternalLink className="w-3.5 h-3.5" />
              </a>
              {(lastExtractedDoc.userFolderLink || lastExtractedDoc.folderWebViewLink) && (
                <a
                  href={lastExtractedDoc.userFolderLink || lastExtractedDoc.folderWebViewLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-2 bg-white/10 hover:bg-white/20 text-slate-100 font-bold rounded-xl text-xs inline-flex items-center gap-1.5 transition"
                >
                  Folder Drive <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          </div>
        )}
      </div>

      {/* DATE RANGE, WEEKLY PRESETS & FULL-MONTH FILTER BAR */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          {/* Date Mode Selector */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-extrabold text-slate-600 flex items-center gap-1.5">
              <CalendarRange className="w-4 h-4 text-indigo-600" />
              Periode Laporan:
            </span>
            <button
              type="button"
              onClick={() => handleSelectSingleDate(singleDate || bundle.days[0]?.dateStr || "")}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                dateFilterMode === "tunggal"
                  ? "bg-indigo-600 text-white shadow-xs"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              Harian
            </button>
            <button
              type="button"
              onClick={() => handleSelectWeekDuration("minggu_1")}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                dateFilterMode === "minggu_1"
                  ? "bg-indigo-600 text-white shadow-xs"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              1 Minggu
            </button>
            <button
              type="button"
              onClick={() => handleSelectWeekDuration("minggu_2")}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                dateFilterMode === "minggu_2"
                  ? "bg-indigo-600 text-white shadow-xs"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              2 Minggu
            </button>
            <button
              type="button"
              onClick={() => handleSelectWeekDuration("minggu_4")}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                dateFilterMode === "minggu_4"
                  ? "bg-indigo-600 text-white shadow-xs"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              4 Minggu
            </button>
            <button
              type="button"
              onClick={() => handleSelectFullMonth(selectedMonth)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                dateFilterMode === "bulan_penuh"
                  ? "bg-indigo-600 text-white shadow-xs"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              1 Bulan Penuh
            </button>
            <button
              type="button"
              onClick={() => setDateFilterMode("rentang")}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                dateFilterMode === "rentang"
                  ? "bg-indigo-600 text-white shadow-xs"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              Rentang Mulai – Selesai
            </button>
            <button
              type="button"
              onClick={handleSelectAllDates}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                dateFilterMode === "semua"
                  ? "bg-slate-900 text-white shadow-xs"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              Semua Tanggal Terisi ({bundle.days.length})
            </button>
          </div>

          {/* Search box */}
          <div className="relative w-full xl:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari menu, unit, bahan, atau tanggal..."
              className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
            />
          </div>
        </div>

        {/* Specific Date Inputs Based on Mode */}
        <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100 text-xs">
          {dateFilterMode === "bulan_penuh" && (
            <>
              <div className="flex items-center gap-2">
                <label className="font-bold text-slate-600">Pilih Bulan:</label>
                <input
                  type="month"
                  value={selectedMonth}
                  onChange={(e) => handleSelectFullMonth(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white font-bold text-slate-800"
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {availableMonths.map((m) => (
                  <button
                    key={m.monthKey}
                    type="button"
                    onClick={() => handleSelectFullMonth(m.monthKey)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                      selectedMonth === m.monthKey
                        ? "bg-indigo-100 text-indigo-800 border border-indigo-300"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {formatIndonesianMonthYear(m.monthKey)} ({m.count} Tgl)
                  </button>
                ))}
              </div>
              <span className="text-[11px] font-semibold text-indigo-700 bg-indigo-50 px-2.5 py-1 rounded-lg">
                Rentang Bulan Penuh: {effectiveRange.start} s/d {effectiveRange.end}
              </span>
            </>
          )}

          {(dateFilterMode === "minggu_1" ||
            dateFilterMode === "minggu_2" ||
            dateFilterMode === "minggu_4") && (
            <>
              <div className="flex items-center gap-2">
                <label className="font-bold text-slate-600">Mulai Dari Tanggal:</label>
                <input
                  type="date"
                  value={weekAnchorDate}
                  onChange={(e) => handleSelectWeekDuration(dateFilterMode, e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white font-bold text-slate-800"
                />
              </div>
              {selectedMonth && (
                <div className="flex flex-wrap gap-1.5">
                  {(dateFilterMode === "minggu_1"
                    ? [
                        { label: "Pekan 1 (01–07)", day: "01" },
                        { label: "Pekan 2 (08–14)", day: "08" },
                        { label: "Pekan 3 (15–21)", day: "15" },
                        { label: "Pekan 4 (22–28)", day: "22" },
                      ]
                    : dateFilterMode === "minggu_2"
                    ? [
                        { label: "Pekan 1–2 (01–14)", day: "01" },
                        { label: "Pekan 3–4 (15–28)", day: "15" },
                      ]
                    : [{ label: "4 Pekan Penuh (01–28)", day: "01" }]
                  ).map((wk) => {
                    const anchor = `${selectedMonth}-${wk.day}`;
                    const active = weekAnchorDate === anchor;
                    return (
                      <button
                        key={wk.label}
                        type="button"
                        onClick={() => handleSelectWeekDuration(dateFilterMode, anchor)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                          active
                            ? "bg-indigo-600 text-white"
                            : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                        }`}
                      >
                        {wk.label}
                      </button>
                    );
                  })}
                </div>
              )}
              <span className="text-[11px] font-semibold text-indigo-700 bg-indigo-50 px-2.5 py-1 rounded-lg">
                {dateFilterMode === "minggu_1"
                  ? "Laporan 1 Minggu"
                  : dateFilterMode === "minggu_2"
                  ? "Laporan 2 Minggu"
                  : "Laporan 4 Minggu"}
                : {effectiveRange.start} s/d {effectiveRange.end}
              </span>
            </>
          )}

          {dateFilterMode === "rentang" && (
            <>
              <div className="flex items-center gap-2">
                <label className="font-bold text-slate-600">Tanggal Mulai:</label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white font-bold text-slate-800"
                />
              </div>
              <div className="flex items-center gap-2">
                <label className="font-bold text-slate-600">Tanggal Selesai:</label>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white font-bold text-slate-800"
                />
              </div>
            </>
          )}

          {dateFilterMode === "tunggal" && (
            <>
              <div className="flex items-center gap-2">
                <label className="font-bold text-slate-600">Tanggal Harian:</label>
                <input
                  type="date"
                  value={singleDate}
                  onChange={(e) => handleSelectSingleDate(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white font-bold text-slate-800"
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {bundle.days.slice(0, 12).map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => handleSelectSingleDate(d.dateStr)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                      singleDate === d.dateStr
                        ? "bg-indigo-600 text-white"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                    }`}
                  >
                    {d.dateStr}
                  </button>
                ))}
              </div>
            </>
          )}

          <span className="ml-auto text-[11px] font-bold text-slate-500">
            Menampilkan <span className="text-slate-900">{filteredDays.length}</span> Tanggal Perencanaan
          </span>
        </div>
      </div>

      {/* PANEL ARSIP KHUSUS BERBASIS TANGGAL (KLIK TANGGAL -> TAMPILKAN SEMUA ISIAN & DOKUMEN) */}
      <div className="bg-white rounded-2xl border border-indigo-200/80 p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-indigo-600" />
              Arsip Berdasarkan Tanggal ({sortedAllDates.length} Tanggal Tersedia)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Klik salah satu tanggal yang telah dibuat untuk langsung menampilkan seluruh isian panel dan dokumen pada tanggal tersebut.
            </p>
          </div>
          {dateFilterMode === "tunggal" && (
            <button
              type="button"
              onClick={handleSelectAllDates}
              className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition cursor-pointer"
            >
              Tampilkan Semua Tanggal
            </button>
          )}
        </div>

        {sortedAllDates.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-5 text-center text-xs text-slate-500">
            Belum ada tanggal perencanaan yang tercatat. Buat data di panel Master Menu, Penerima Manfaat, Food Cost, PO Bahan, IKSS, atau Form SOP untuk mulai melihat arsip per tanggal di sini.
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2.5">
            {sortedAllDates.map((d) => {
              const isSelected = dateFilterMode === "tunggal" && singleDate === d.dateStr;
              const hasPM = d.pm.totalPM > 0 || d.pmUraian.length > 0;
              const hasMenu = d.menus.length > 0;
              const hasGizi = d.nilaiGizi.length > 0;
              const hasFC = d.foodCosts.length > 0;
              const hasNota = d.notaItems.length > 0 || (d.notaSheets?.length || 0) > 0;
              const hasIkss = d.ikssRows.length > 0 || (d.ikssPhotos?.length || 0) > 0;
              const hasSop = d.sopRecords.length > 0;
              const filledModules = [
                hasPM ? "PM" : null,
                hasMenu ? "Menu" : null,
                hasGizi ? "Gizi" : null,
                hasFC ? "FC" : null,
                hasNota ? "PO" : null,
                hasIkss ? "IKSS" : null,
                hasSop ? "SOP" : null,
              ].filter(Boolean) as string[];

              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => {
                    handleSelectSingleDate(d.dateStr);
                    setActiveFolder("all");
                  }}
                  className={`text-left p-3 rounded-xl border transition cursor-pointer flex flex-col justify-between gap-2 ${
                    isSelected
                      ? "bg-indigo-600 text-white border-indigo-600 shadow-sm ring-2 ring-indigo-300"
                      : "bg-slate-50/70 hover:bg-indigo-50/60 border-slate-200 hover:border-indigo-300 text-slate-800"
                  }`}
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={`text-[10px] font-bold uppercase tracking-wide ${
                          isSelected ? "text-indigo-100" : "text-indigo-600"
                        }`}
                      >
                        Hari Ke-{d.hariKe}
                      </span>
                      <span
                        className={`text-[10px] font-bold tabular-nums px-1.5 py-0.5 rounded-md ${
                          isSelected
                            ? "bg-white/20 text-white"
                            : "bg-white border border-slate-200 text-slate-600"
                        }`}
                      >
                        {filledModules.length}/7
                      </span>
                    </div>
                    <div className="text-xs font-extrabold leading-tight">
                      {formatIndonesianDate(d.dateStr) || d.dateStr}
                    </div>
                    <div
                      className={`text-[10px] truncate ${
                        isSelected ? "text-indigo-100" : "text-slate-500"
                      }`}
                    >
                      {d.primaryMenuName || "Belum ada nama menu"}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {filledModules.length > 0 ? (
                      filledModules.map((mod) => (
                        <span
                          key={mod}
                          className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${
                            isSelected
                              ? "bg-white/20 text-white"
                              : "bg-white border border-slate-200 text-slate-700"
                          }`}
                        >
                          {mod}
                        </span>
                      ))
                    ) : (
                      <span
                        className={`text-[9px] italic ${
                          isSelected ? "text-indigo-100" : "text-slate-400"
                        }`}
                      >
                        Belum terisi
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* RINGKASAN LENGKAP SEMUA PANEL & DOKUMEN UNTUK TANGGAL TERPILIH */}
        {selectedDateEntry && (
          <div className="pt-3 border-t border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-100 text-indigo-800 text-xs font-extrabold">
                  <Calendar className="w-3.5 h-3.5" />
                  {formatIndonesianDate(selectedDateEntry.dateStr) || selectedDateEntry.dateStr}
                </span>
                <span className="text-xs font-bold text-slate-700">
                  · Semua Isian Panel &amp; Dokumen (Hari Ke-{selectedDateEntry.hariKe})
                </span>
              </div>
              <button
                type="button"
                onClick={() => setActiveFolder("all")}
                className="text-xs font-bold text-indigo-600 hover:text-indigo-800 cursor-pointer"
              >
                Tampilkan Semua Tabel Detail ↓
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
              {[
                {
                  id: "penerima_manfaat" as StandardizedFolderId,
                  label: "Penerima Manfaat",
                  metric: `${selectedDateEntry.pm.totalPM.toLocaleString("id-ID")} PM`,
                  sub: `${selectedDateEntry.pmUraian.length} unit/sekolah · Alergi: ${selectedDateEntry.pm.totalAlergi}`,
                  filled: selectedDateEntry.pm.totalPM > 0 || selectedDateEntry.pmUraian.length > 0,
                },
                {
                  id: "master_menu" as StandardizedFolderId,
                  label: "Master Menu",
                  metric: `${selectedDateEntry.menus.length} menu`,
                  sub: selectedDateEntry.primaryMenuName || "Belum ada menu terisi",
                  filled: selectedDateEntry.menus.length > 0,
                },
                {
                  id: "nilai_gizi" as StandardizedFolderId,
                  label: "Nilai Gizi",
                  metric: `${selectedDateEntry.nilaiGizi.length} baris`,
                  sub:
                    selectedDateEntry.nilaiGizi[0]
                      ? `${Math.round(selectedDateEntry.nilaiGizi[0].energi)} kkal · P ${selectedDateEntry.nilaiGizi[0].protein.toFixed(1)} g`
                      : "Belum dihitung",
                  filled: selectedDateEntry.nilaiGizi.length > 0,
                },
                {
                  id: "food_cost" as StandardizedFolderId,
                  label: "Food Cost",
                  metric: formatRupiah(
                    selectedDateEntry.foodCosts.reduce((s, f) => s + (f.totalBiaya || 0), 0)
                  ),
                  sub: `${selectedDateEntry.foodCosts.length} kelompok bahan`,
                  filled: selectedDateEntry.foodCosts.length > 0,
                },
                {
                  id: "nota_pesanan" as StandardizedFolderId,
                  label: "PO Bahan / Nota",
                  metric: formatRupiah(selectedDateEntry.notaTotalBelanja || 0),
                  sub: `${selectedDateEntry.notaItems.length} item · ${selectedDateEntry.notaSheets?.length || 0} lembar`,
                  filled:
                    selectedDateEntry.notaItems.length > 0 ||
                    (selectedDateEntry.notaSheets?.length || 0) > 0,
                },
                {
                  id: "ikss" as StandardizedFolderId,
                  label: "Menu IKSS & Foto",
                  metric: `${selectedDateEntry.ikssRows.length} baris`,
                  sub: `${selectedDateEntry.ikssPhotos?.length || 0} foto · ${filteredSavedIkssArchives.length} dok tersimpan`,
                  filled:
                    selectedDateEntry.ikssRows.length > 0 ||
                    (selectedDateEntry.ikssPhotos?.length || 0) > 0 ||
                    filteredSavedIkssArchives.length > 0,
                },
                {
                  id: "form_sop" as StandardizedFolderId,
                  label: "Form SOP",
                  metric: `${selectedDateEntry.sopRecords.length} rekaman`,
                  sub: `${filteredSavedSopArchives.length} dok tersimpan`,
                  filled:
                    selectedDateEntry.sopRecords.length > 0 ||
                    filteredSavedSopArchives.length > 0,
                },
              ].map((card) => (
                <div
                  key={card.id}
                  className={`rounded-xl border p-3 flex flex-col justify-between gap-2 ${
                    card.filled
                      ? "bg-emerald-50/40 border-emerald-200"
                      : "bg-slate-50/60 border-slate-200"
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[11px] font-bold text-slate-700">
                        {card.label}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${
                          card.filled
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-slate-200 text-slate-600"
                        }`}
                      >
                        {card.filled ? "Terisi" : "Kosong"}
                      </span>
                    </div>
                    <div className="text-sm font-extrabold text-slate-900 tabular-nums">
                      {card.metric}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">{card.sub}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => jumpToFolderDetail(card.id)}
                    className="self-start inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 hover:text-indigo-800 cursor-pointer"
                  >
                    <Eye className="w-3 h-3" />
                    Lihat Detail
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 9 STANDARDIZED ARCHIVE FOLDERS GRID */}
      <div id="arsip-folder-detail-section" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <Folder className="w-4 h-4 text-indigo-600" />
            Susunan Folder Dokumen Seluruh Panel (Urutan Resmi 1 – 9)
          </h3>
          <button
            type="button"
            onClick={() => setActiveFolder("all")}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
              activeFolder === "all"
                ? "bg-slate-900 text-white"
                : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
            }`}
          >
            Tampilkan Semua 9 Bagian
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3">
          {STANDARDIZED_ARCHIVE_FOLDERS.map((folder) => {
            const isActive = activeFolder === folder.id;
            const accent = FOLDER_ACCENTS[folder.id];
            const stat = folderStats[folder.id];

            return (
              <button
                key={folder.id}
                type="button"
                onClick={() => setActiveFolder(isActive ? "all" : folder.id)}
                className={`text-left p-3.5 rounded-2xl border bg-white transition cursor-pointer flex flex-col justify-between gap-2.5 shadow-2xs ${
                  isActive ? "ring-2 ring-indigo-600 border-indigo-600" : accent.card
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className={`p-2 rounded-xl ${accent.iconBg}`}>
                    {folderIcon(folder.id, "w-4 h-4")}
                  </div>
                  <span className={`px-2 py-0.5 rounded-md border text-[10px] font-extrabold ${accent.badge}`}>
                    {stat.count} Data
                  </span>
                </div>
                <div>
                  <div className="font-extrabold text-xs text-slate-900">{folder.title}</div>
                  <div className="text-[10px] text-slate-500 mt-0.5 line-clamp-2">{stat.label}</div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* FOLDER CONTENT ACCORDING TO DATE SELECTION */}
      <div className="space-y-5">
        {foldersToDisplay.map((folder) => {
          const accent = FOLDER_ACCENTS[folder.id];
          return (
            <div
              key={folder.id}
              className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden"
            >
              <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className={`p-2 rounded-xl ${accent.iconBg}`}>
                    {folderIcon(folder.id, "w-4 h-4")}
                  </div>
                  <div>
                    <h4 className="font-extrabold text-sm text-slate-900">{folder.title}</h4>
                    <p className="text-[11px] text-slate-500">{folder.description}</p>
                  </div>
                </div>
                <span className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold ${accent.badge}`}>
                  {folderStats[folder.id].label}
                </span>
              </div>

              <div className="p-4 space-y-4">
                {filteredDays.length === 0 &&
                folder.id !== "cover_handbook" &&
                folder.id !== "rujukan_akg" &&
                !(folder.id === "nilai_gizi" && bundle.cekGiziRows.length > 0) &&
                !(folder.id === "ikss" && filteredSavedIkssArchives.length > 0) &&
                !(folder.id === "form_sop" && filteredSavedSopArchives.length > 0) ? (
                  <p className="text-xs text-slate-400 italic text-center py-4">
                    Belum ada data pada rentang tanggal ({rangeBadgeLabel}).
                  </p>
                ) : (
                  <>
                    {/* 1. COVER HANDBOOK */}
                    {folder.id === "cover_handbook" && (
                      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                        <div className="lg:col-span-4 flex justify-center bg-slate-50 border border-slate-200 rounded-xl p-3">
                          {coverExplorerPosterUrl ? (
                            <img
                              src={coverExplorerPosterUrl}
                              alt="Cover Handbook SPPG"
                              className="max-h-72 w-auto object-contain rounded-lg shadow-sm border border-slate-200"
                            />
                          ) : (
                            <div className="py-12 text-xs text-slate-400 italic">
                              Menyiapkan pratinjau Cover Handbook...
                            </div>
                          )}
                        </div>
                        <div className="lg:col-span-8 overflow-x-auto">
                          <table className="w-full text-xs text-left border-collapse">
                            <tbody>
                              <tr>
                                <th className="p-2.5 border border-slate-200 bg-slate-50 w-1/3 font-bold text-slate-700">
                                  Judul Handbook
                                </th>
                                <td className="p-2.5 border border-slate-200 font-extrabold text-slate-900">
                                  {resolvedCoverState.handbookTitle} — {resolvedCoverState.ribbonText}
                                </td>
                              </tr>
                              <tr>
                                <th className="p-2.5 border border-slate-200 bg-slate-50 font-bold text-slate-700">
                                  Satuan Pelayanan (SPPG)
                                </th>
                                <td className="p-2.5 border border-slate-200">
                                  {resolvedCoverState.institutionName || profile.namaLembaga || "-"}
                                </td>
                              </tr>
                              <tr>
                                <th className="p-2.5 border border-slate-200 bg-slate-50 font-bold text-slate-700">
                                  Periode Laporan &amp; Edisi
                                </th>
                                <td className="p-2.5 border border-slate-200">
                                  {rangeBadgeLabel} · {resolvedCoverState.editionLabel}
                                </td>
                              </tr>
                              <tr>
                                <th className="p-2.5 border border-slate-200 bg-slate-50 font-bold text-slate-700">
                                  Disusun / Penanggung Jawab
                                </th>
                                <td className="p-2.5 border border-slate-200">
                                  {resolvedCoverState.preparedBy || profile.namaAhliGizi || "-"}
                                </td>
                              </tr>
                              <tr>
                                <th className="p-2.5 border border-slate-200 bg-slate-50 font-bold text-slate-700">
                                  Keterangan
                                </th>
                                <td className="p-2.5 border border-slate-200 text-slate-600">
                                  {resolvedCoverState.handbookSubtitle}
                                </td>
                              </tr>
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {/* 2. RUJUKAN AKG */}
                    {folder.id === "rujukan_akg" && (
                      <div className="overflow-x-auto">
                        <table className="w-full text-[11px] text-left border-collapse tabular-nums">
                          <thead className="bg-slate-100 text-slate-700">
                            <tr>
                              <th className="p-2 border border-slate-200 text-center w-10">No</th>
                              <th className="p-2 border border-slate-200">Kelompok Sasaran</th>
                              <th className="p-2 border border-slate-200 text-center">Distribusi</th>
                              <th className="p-2 border border-slate-200 text-center">% AKG</th>
                              <th className="p-2 border border-slate-200 text-center">Energi (kkal)</th>
                              <th className="p-2 border border-slate-200 text-center">Protein (g)</th>
                              <th className="p-2 border border-slate-200 text-center">Lemak (g)</th>
                              <th className="p-2 border border-slate-200 text-center">Karbohidrat (g)</th>
                            </tr>
                          </thead>
                          <tbody>
                            {JUKNIS_RUJUKAN_LIST.map((r) => (
                              <tr key={r.no} className="hover:bg-slate-50">
                                <td className="p-2 border border-slate-200 text-center font-bold">
                                  {r.no}
                                </td>
                                <td className="p-2 border border-slate-200 font-semibold text-slate-900">
                                  {r.kelompok}
                                </td>
                                <td className="p-2 border border-slate-200 text-center">{r.distribusi}</td>
                                <td className="p-2 border border-slate-200 text-center">{r.rujukanAkg}</td>
                                <td className="p-2 border border-slate-200 text-center font-bold text-rose-700">
                                  {r.energiMin} - {r.energiMax}
                                </td>
                                <td className="p-2 border border-slate-200 text-center">
                                  {r.proteinMin} - {r.proteinMax}
                                </td>
                                <td className="p-2 border border-slate-200 text-center">
                                  {r.lemakMin} - {r.lemakMax}
                                </td>
                                <td className="p-2 border border-slate-200 text-center">
                                  {r.khMin} - {r.khMax}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {/* 3. PENERIMA MANFAAT */}
                    {folder.id === "penerima_manfaat" &&
                      filteredDays.map((day) => {
                        const isOpen = expandedDayIds[`pm_${day.id}`] ?? filteredDays.length <= 3;
                        return (
                          <div key={day.id} className="border border-slate-200 rounded-xl overflow-hidden">
                            <button
                              type="button"
                              onClick={() => toggleDayExpand(`pm_${day.id}`)}
                              className="w-full px-4 py-2.5 bg-cyan-50/50 hover:bg-cyan-50 flex flex-wrap items-center justify-between gap-2 text-left cursor-pointer"
                            >
                              <div className="flex items-center gap-2 text-xs font-extrabold text-slate-900">
                                {isOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                                <span className="px-2 py-0.5 bg-cyan-600 text-white rounded-md text-[11px]">
                                  {formatIndonesianDate(day.dateStr) || day.dateStr}
                                </span>
                                <span className="tabular-nums">Hari Ke-{day.hariKe}</span>
                                <span className="text-slate-500 font-semibold">· {day.sourceLabel}</span>
                              </div>
                              <div className="flex flex-wrap gap-3 text-[11px] font-bold text-slate-700 tabular-nums">
                                <span>Total: {day.pm.totalPM.toLocaleString("id-ID")} PM</span>
                                <span>Kecil: {day.pm.totalKecil.toLocaleString("id-ID")}</span>
                                <span>Besar: {day.pm.totalBesar.toLocaleString("id-ID")}</span>
                                <span className="text-amber-700">Alergi: {day.pm.totalAlergi.toLocaleString("id-ID")}</span>
                              </div>
                            </button>

                            {isOpen && (
                              <div className="p-3.5 space-y-3 bg-white">
                                {day.pmUraian.length > 0 && (
                                  <div className="space-y-1.5">
                                    <div className="text-[11px] font-extrabold text-cyan-800">
                                      Tabel 1 — Rincian Input (Sekolah, 3B, Pendidik/Tenaga Pendidikan, Sampel)
                                    </div>
                                    <div className="overflow-x-auto">
                                      <table className="w-full text-[11px] text-left border-collapse tabular-nums">
                                        <thead className="bg-slate-100 text-slate-700">
                                          <tr>
                                            <th className="p-2 border border-slate-200">Nama Unit</th>
                                            <th className="p-2 border border-slate-200">Kategori</th>
                                            <th className="p-2 border border-slate-200 text-center">Besar</th>
                                            <th className="p-2 border border-slate-200 text-center">Kecil</th>
                                            <th className="p-2 border border-slate-200 text-center">Alergi</th>
                                            <th className="p-2 border border-slate-200 text-center">Sampel</th>
                                            <th className="p-2 border border-slate-200 text-center">Total</th>
                                          </tr>
                                        </thead>
                                        <tbody>
                                          {day.pmUraian.map((u, idx) => (
                                            <tr key={idx} className="hover:bg-slate-50">
                                              <td className="p-2 border border-slate-200 font-semibold">{u.nama}</td>
                                              <td className="p-2 border border-slate-200">{u.kategori}</td>
                                              <td className="p-2 border border-slate-200 text-center">{u.porsiBesar}</td>
                                              <td className="p-2 border border-slate-200 text-center">{u.porsiKecil}</td>
                                              <td className="p-2 border border-slate-200 text-center">
                                                {u.alergiBesar + u.alergiKecil}
                                              </td>
                                              <td className="p-2 border border-slate-200 text-center">{u.sampel}</td>
                                              <td className="p-2 border border-slate-200 text-center font-bold">{u.total}</td>
                                            </tr>
                                          ))}
                                        </tbody>
                                        <tfoot className="bg-cyan-50/70 font-bold text-cyan-900">
                                          <tr>
                                            <td colSpan={2} className="p-2 border border-slate-200 text-right">
                                              Subtotal Tabel 1 ({day.pmUraian.length} Unit)
                                            </td>
                                            <td className="p-2 border border-slate-200 text-center">
                                              {day.pmUraian.reduce((s, u) => s + u.porsiBesar, 0)}
                                            </td>
                                            <td className="p-2 border border-slate-200 text-center">
                                              {day.pmUraian.reduce((s, u) => s + u.porsiKecil, 0)}
                                            </td>
                                            <td className="p-2 border border-slate-200 text-center">
                                              {day.pmUraian.reduce((s, u) => s + u.alergiBesar + u.alergiKecil, 0)}
                                            </td>
                                            <td className="p-2 border border-slate-200 text-center">
                                              {day.pmUraian.reduce((s, u) => s + u.sampel, 0)}
                                            </td>
                                            <td className="p-2 border border-slate-200 text-center">
                                              {day.pmUraian.reduce((s, u) => s + u.total, 0)}
                                            </td>
                                          </tr>
                                        </tfoot>
                                      </table>
                                    </div>
                                  </div>
                                )}

                                <div className="space-y-1.5">
                                  <div className="text-[11px] font-extrabold text-cyan-800">
                                    Tabel 2 — Rekapitulasi Kelompok Sasaran
                                  </div>
                                  <div className="overflow-x-auto">
                                    <table className="w-full text-[11px] text-left border-collapse tabular-nums">
                                      <thead className="bg-slate-100 text-slate-700">
                                        <tr>
                                          <th className="p-2 border border-slate-200">Kelompok Sasaran</th>
                                          <th className="p-2 border border-slate-200 text-center">Porsi Kecil</th>
                                          <th className="p-2 border border-slate-200 text-center">Porsi Besar</th>
                                          <th className="p-2 border border-slate-200 text-center">Alergi</th>
                                          <th className="p-2 border border-slate-200 text-center">Total</th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {day.pm.rows.map((r, idx) => (
                                          <tr key={idx} className="hover:bg-slate-50">
                                            <td className="p-2 border border-slate-200 font-semibold">{r.label}</td>
                                            <td className="p-2 border border-slate-200 text-center">{r.porsiKecil}</td>
                                            <td className="p-2 border border-slate-200 text-center">{r.porsiBesar}</td>
                                            <td className="p-2 border border-slate-200 text-center">
                                              {r.alergiKecil + r.alergiBesar}
                                            </td>
                                            <td className="p-2 border border-slate-200 text-center font-bold">{r.total}</td>
                                          </tr>
                                        ))}
                                      </tbody>
                                      <tfoot className="bg-cyan-50/70 font-bold text-cyan-900">
                                        <tr>
                                          <td className="p-2 border border-slate-200 text-right">
                                            Total Keseluruhan PM
                                          </td>
                                          <td className="p-2 border border-slate-200 text-center">{day.pm.totalKecil}</td>
                                          <td className="p-2 border border-slate-200 text-center">{day.pm.totalBesar}</td>
                                          <td className="p-2 border border-slate-200 text-center">{day.pm.totalAlergi}</td>
                                          <td className="p-2 border border-slate-200 text-center">{day.pm.totalPM}</td>
                                        </tr>
                                      </tfoot>
                                    </table>
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}

                    {/* 2. MASTER MENU */}
                    {folder.id === "master_menu" &&
                      filteredDays.map((day) => (
                        <div key={day.id} className="border border-slate-200 rounded-xl p-3.5 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="text-xs font-extrabold text-emerald-900 flex items-center gap-2">
                              <span className="px-2 py-0.5 bg-emerald-600 text-white rounded-md text-[11px]">
                                {formatIndonesianDate(day.dateStr) || day.dateStr}
                              </span>
                              <span className="tabular-nums">Hari Ke-{day.hariKe}</span>
                            </div>
                            <span className="text-[11px] font-bold text-slate-600 tabular-nums">
                              {day.menus.length} Paket Menu Terisi
                            </span>
                          </div>
                          {day.menus.length === 0 ? (
                            <p className="text-xs text-slate-400 italic">Belum ada menu terisi pada tanggal ini.</p>
                          ) : (
                            <div className="overflow-x-auto">
                              <table className="w-full text-[11px] text-left border-collapse">
                                <thead className="bg-slate-100 text-slate-700">
                                  <tr>
                                    <th className="p-2 border border-slate-200">Paket &amp; Kategori Tanggal</th>
                                    <th className="p-2 border border-slate-200">Nama Menu</th>
                                    <th className="p-2 border border-slate-200">Pokok</th>
                                    <th className="p-2 border border-slate-200">Lauk Hewani</th>
                                    <th className="p-2 border border-slate-200">Lauk Nabati</th>
                                    <th className="p-2 border border-slate-200">Sayur</th>
                                    <th className="p-2 border border-slate-200">Buah / Susu</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {day.menus.map((m, idx) => (
                                    <tr key={idx} className="hover:bg-slate-50">
                                      <td className="p-2 border border-slate-200">
                                        <div className="font-semibold text-slate-900">{m.planTitle}</div>
                                        <div className="text-[10px] text-slate-500">
                                          {m.dietType} · {m.sasaranLabel}
                                        </div>
                                      </td>
                                      <td className="p-2 border border-slate-200 font-bold text-slate-900">
                                        {m.namaMenu || "-"}
                                      </td>
                                      <td className="p-2 border border-slate-200">{m.karbohidrat || "-"}</td>
                                      <td className="p-2 border border-slate-200">{m.laukHewani || "-"}</td>
                                      <td className="p-2 border border-slate-200">{m.laukNabati || "-"}</td>
                                      <td className="p-2 border border-slate-200">{m.sayur || "-"}</td>
                                      <td className="p-2 border border-slate-200">
                                        {[m.buah, m.susu].filter(Boolean).join(" / ") || "-"}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>
                      ))}

                    {/* 3. NILAI GIZI */}
                    {folder.id === "nilai_gizi" && (
                      <div className="space-y-3">
                        {filteredDays.map((day) =>
                          day.nilaiGizi.length === 0 ? null : (
                            <div key={day.id} className="border border-slate-200 rounded-xl p-3.5 space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="text-xs font-extrabold text-violet-900 flex items-center gap-2">
                                  <span className="px-2 py-0.5 bg-violet-600 text-white rounded-md text-[11px]">
                                    {formatIndonesianDate(day.dateStr) || day.dateStr}
                                  </span>
                                  <span className="tabular-nums">Hari Ke-{day.hariKe}</span>
                                </div>
                                <span className="text-[11px] font-bold text-slate-500 tabular-nums">
                                  {day.nilaiGizi.length} Entri Kategori
                                </span>
                              </div>
                              <div className="overflow-x-auto">
                                <table className="w-full text-[11px] text-left border-collapse tabular-nums">
                                  <thead className="bg-slate-100 text-slate-700">
                                    <tr>
                                      <th className="p-2 border border-slate-200">Kategori Menu</th>
                                      <th className="p-2 border border-slate-200">Porsi</th>
                                      <th className="p-2 border border-slate-200">Nama Menu</th>
                                      <th className="p-2 border border-slate-200 text-center">PM</th>
                                      <th className="p-2 border border-slate-200 text-right">Energi (kkal)</th>
                                      <th className="p-2 border border-slate-200 text-right">Protein (g)</th>
                                      <th className="p-2 border border-slate-200 text-right">Lemak (g)</th>
                                      <th className="p-2 border border-slate-200 text-right">KH (g)</th>
                                      <th className="p-2 border border-slate-200 text-right">Serat (g)</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {day.nilaiGizi.map((ng, idx) => (
                                      <tr key={idx} className="hover:bg-slate-50">
                                        <td className="p-2 border border-slate-200 font-semibold">{ng.kategori}</td>
                                        <td className="p-2 border border-slate-200">{ng.porsi}</td>
                                        <td className="p-2 border border-slate-200 font-medium text-slate-900">
                                          {ng.namaMenu}
                                        </td>
                                        <td className="p-2 border border-slate-200 text-center">{ng.jumlahPM}</td>
                                        <td className="p-2 border border-slate-200 text-right font-bold">
                                          {ng.energi.toFixed(1)}
                                        </td>
                                        <td className="p-2 border border-slate-200 text-right">
                                          {ng.protein.toFixed(1)}
                                        </td>
                                        <td className="p-2 border border-slate-200 text-right">
                                          {ng.lemak.toFixed(1)}
                                        </td>
                                        <td className="p-2 border border-slate-200 text-right">{ng.kh.toFixed(1)}</td>
                                        <td className="p-2 border border-slate-200 text-right">
                                          {ng.serat.toFixed(1)}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          )
                        )}

                        {bundle.cekGiziRows.length > 0 && (
                          <div className="border border-violet-200 bg-violet-50/30 rounded-xl p-3.5 space-y-2">
                            <div className="text-xs font-extrabold text-violet-900">
                              Nilai Gizi — Cek Gizi Sandbox Mandiri
                            </div>
                            <div className="overflow-x-auto">
                              <table className="w-full text-[11px] text-left border-collapse bg-white tabular-nums">
                                <thead className="bg-slate-100 text-slate-700">
                                  <tr>
                                    <th className="p-2 border border-slate-200">Nama Menu</th>
                                    <th className="p-2 border border-slate-200 text-center">Bahan</th>
                                    <th className="p-2 border border-slate-200 text-right">Berat (g)</th>
                                    <th className="p-2 border border-slate-200 text-right">Energi (kkal)</th>
                                    <th className="p-2 border border-slate-200 text-right">Protein (g)</th>
                                    <th className="p-2 border border-slate-200 text-right">Lemak (g)</th>
                                    <th className="p-2 border border-slate-200 text-right">KH (g)</th>
                                    <th className="p-2 border border-slate-200 text-right">Serat (g)</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {bundle.cekGiziRows.map((cg, idx) => (
                                    <tr key={idx}>
                                      <td className="p-2 border border-slate-200 font-bold">{cg.namaMenu}</td>
                                      <td className="p-2 border border-slate-200 text-center">{cg.bahanCount}</td>
                                      <td className="p-2 border border-slate-200 text-right">{cg.beratTotal}</td>
                                      <td className="p-2 border border-slate-200 text-right font-bold">
                                        {cg.energi.toFixed(1)}
                                      </td>
                                      <td className="p-2 border border-slate-200 text-right">{cg.protein.toFixed(1)}</td>
                                      <td className="p-2 border border-slate-200 text-right">{cg.lemak.toFixed(1)}</td>
                                      <td className="p-2 border border-slate-200 text-right">{cg.kh.toFixed(1)}</td>
                                      <td className="p-2 border border-slate-200 text-right">{cg.serat.toFixed(1)}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* 4. FOOD COST */}
                    {folder.id === "food_cost" &&
                      filteredDays.map((day) =>
                        day.foodCosts.length === 0 ? null : (
                          <div key={day.id} className="border border-slate-200 rounded-xl p-3.5 space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="text-xs font-extrabold text-amber-900 flex items-center gap-2">
                                <span className="px-2 py-0.5 bg-amber-600 text-white rounded-md text-[11px]">
                                  {formatIndonesianDate(day.dateStr) || day.dateStr}
                                </span>
                                <span className="tabular-nums">Hari Ke-{day.hariKe}</span>
                              </div>
                              <span className="text-[11px] font-bold text-slate-600 tabular-nums">
                                {day.foodCosts.length} Lembar Kerja Kategori · Total:{" "}
                                {formatRupiah(day.foodCosts.reduce((s, f) => s + f.actualTotal, 0))}
                              </span>
                            </div>

                            {day.foodCosts.map((fc, idx) => {
                              const renderFcTable = (
                                subTitle: string,
                                items: typeof fc.bahanBesar,
                                badgeTone: string
                              ) => {
                                if (!items || items.length === 0) return null;
                                const subTotalHarga = items.reduce((s, it) => s + it.hargaTotal, 0);
                                return (
                                  <div className="space-y-1.5">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <span className={`text-[11px] font-extrabold ${badgeTone}`}>
                                        {subTitle} ({items.length} item)
                                      </span>
                                      <span className="text-[11px] font-bold text-slate-700 tabular-nums">
                                        Subtotal Bahan: {formatRupiah(subTotalHarga)}
                                      </span>
                                    </div>
                                    <div className="overflow-x-auto bg-white rounded-lg border border-slate-200">
                                      <table className="w-full text-[11px] text-left border-collapse tabular-nums">
                                        <thead className="bg-slate-100 text-slate-700">
                                          <tr>
                                            <th className="p-1.5 border-b border-r border-slate-200 w-8 text-center">
                                              No
                                            </th>
                                            <th className="p-1.5 border-b border-r border-slate-200">Nama Bahan</th>
                                            <th className="p-1.5 border-b border-r border-slate-200 text-center">
                                              BB (g)
                                            </th>
                                            <th className="p-1.5 border-b border-r border-slate-200 text-center">URT</th>
                                            <th className="p-1.5 border-b border-r border-slate-200 text-right">
                                              Keb (Kg)
                                            </th>
                                            <th className="p-1.5 border-b border-r border-slate-200 text-right">
                                              Jml+Buf
                                            </th>
                                            <th className="p-1.5 border-b border-r border-slate-200 text-right">
                                              Harga Satuan
                                            </th>
                                            <th className="p-1.5 border-b border-slate-200 text-right">Total Harga</th>
                                          </tr>
                                        </thead>
                                        <tbody>
                                          {items.map((b, bi) => (
                                            <tr key={bi} className="hover:bg-slate-50 border-b border-slate-100 last:border-b-0">
                                              <td className="p-1.5 border-r border-slate-200 text-center text-slate-500">
                                                {bi + 1}
                                              </td>
                                              <td className="p-1.5 border-r border-slate-200 font-semibold text-slate-900">
                                                {b.nama}
                                              </td>
                                              <td className="p-1.5 border-r border-slate-200 text-center">
                                                {b.beratBB}
                                              </td>
                                              <td className="p-1.5 border-r border-slate-200 text-center">
                                                {b.urt || "-"}
                                              </td>
                                              <td className="p-1.5 border-r border-slate-200 text-right">
                                                {b.kebutuhanKg.toFixed(2)}
                                              </td>
                                              <td className="p-1.5 border-r border-slate-200 text-right">
                                                {b.jumlahBuffer.toFixed(1)}
                                              </td>
                                              <td className="p-1.5 border-r border-slate-200 text-right">
                                                {formatRupiah(b.hargaSatuan)}
                                              </td>
                                              <td className="p-1.5 text-right font-bold text-slate-900">
                                                {formatRupiah(b.hargaTotal)}
                                              </td>
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    </div>
                                  </div>
                                );
                              };

                              return (
                                <div
                                  key={idx}
                                  className="border border-amber-200/80 rounded-xl p-3 bg-amber-50/20 space-y-3"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-amber-200/70">
                                    <div>
                                      <div className="text-xs font-extrabold text-slate-900">
                                        [{fc.jenisMenu}] {fc.namaMenu || day.primaryMenuName}
                                      </div>
                                      <div className="text-[11px] text-slate-600 tabular-nums mt-0.5">
                                        PM Kecil: {fc.pmKecil} ({formatRupiah(fc.costPerPorsiKecil)}/porsi) · PM Besar:{" "}
                                        {fc.pmBesar} ({formatRupiah(fc.costPerPorsiBesar)}/porsi) · Buffer{" "}
                                        {fc.bufferPct}% · Bumbu {fc.bumbuPct ?? 10}%
                                      </div>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold tabular-nums">
                                      <span className="text-slate-600">RAB: {formatRupiah(fc.rabTotal)}</span>
                                      <span className="text-emerald-700">
                                        Realisasi: {formatRupiah(fc.actualTotal)}
                                      </span>
                                    </div>
                                  </div>

                                  {renderFcTable("Rincian Bahan Porsi Besar", fc.bahanBesar, "text-indigo-700")}
                                  {renderFcTable("Rincian Bahan Porsi Kecil", fc.bahanKecil, "text-purple-700")}
                                </div>
                              );
                            })}
                          </div>
                        )
                      )}

                    {/* 5. PO BAHAN BAKU */}
                    {folder.id === "nota_pesanan" &&
                      filteredDays.map((day) => {
                        const rawSheets =
                          day.notaSheets && day.notaSheets.length > 0
                            ? day.notaSheets
                            : day.notaItems.length > 0
                            ? [
                                {
                                  sheetId: "sheet_otomatis",
                                  title: "PO Bahan Baku Keseluruhan",
                                  kind: "otomatis" as const,
                                  subtitle: day.primaryMenuName,
                                  kepada: "",
                                  items: day.notaItems,
                                  totalBelanja: day.notaTotalBelanja,
                                },
                              ]
                            : [];
                        const sheets = rawSheets.filter((s) => s.items.length > 0);
                        if (sheets.length === 0) return null;

                        return (
                          <div key={day.id} className="border border-slate-200 rounded-xl p-3.5 space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
                              <div className="text-xs font-extrabold text-indigo-900 flex items-center gap-2">
                                <span className="px-2 py-0.5 bg-indigo-600 text-white rounded-md text-[11px]">
                                  {formatIndonesianDate(day.dateStr) || day.dateStr}
                                </span>
                                <span className="tabular-nums">Hari Ke-{day.hariKe}</span>
                                <span className="text-slate-500 font-semibold">· {day.primaryMenuName}</span>
                              </div>
                              <span className="text-xs font-extrabold text-indigo-700 tabular-nums">
                                {sheets.length} Lembar PO · Total Harian: {formatRupiah(day.notaTotalBelanja)}
                              </span>
                            </div>

                            <div className="space-y-3">
                              {sheets.map((sheet) => (
                                <div key={sheet.sheetId} className="space-y-1.5">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="text-[11px] font-extrabold text-slate-800">
                                      {sheet.title}
                                      {sheet.kepada ? (
                                        <span className="font-normal text-slate-500"> · Kepada: {sheet.kepada}</span>
                                      ) : null}
                                    </div>
                                    <span className="text-[11px] font-bold text-indigo-700 tabular-nums">
                                      {sheet.items.length} item · {formatRupiah(sheet.totalBelanja)}
                                    </span>
                                  </div>
                                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                                    <table className="w-full text-[11px] text-left border-collapse tabular-nums">
                                      <thead className="bg-slate-100 text-slate-700">
                                        <tr>
                                          <th className="p-2 border-b border-r border-slate-200 w-10 text-center">No</th>
                                          <th className="p-2 border-b border-r border-slate-200">Uraian Bahan Makanan</th>
                                          <th className="p-2 border-b border-r border-slate-200 text-center">Jumlah</th>
                                          <th className="p-2 border-b border-r border-slate-200 text-center">Satuan</th>
                                          <th className="p-2 border-b border-r border-slate-200 text-right">
                                            Harga Satuan
                                          </th>
                                          <th className="p-2 border-b border-slate-200 text-right">Total</th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {sheet.items.map((n, idx) => (
                                          <tr
                                            key={idx}
                                            className="hover:bg-slate-50 border-b border-slate-100 last:border-b-0"
                                          >
                                            <td className="p-2 border-r border-slate-200 text-center text-slate-500">
                                              {idx + 1}
                                            </td>
                                            <td className="p-2 border-r border-slate-200 font-semibold text-slate-900">
                                              {n.nama}
                                            </td>
                                            <td className="p-2 border-r border-slate-200 text-center">{n.jumlah}</td>
                                            <td className="p-2 border-r border-slate-200 text-center">{n.satuan}</td>
                                            <td className="p-2 border-r border-slate-200 text-right">
                                              {formatRupiah(n.hargaSatuan)}
                                            </td>
                                            <td className="p-2 text-right font-bold text-slate-900">
                                              {formatRupiah(n.total)}
                                            </td>
                                          </tr>
                                        ))}
                                      </tbody>
                                      <tfoot className="bg-indigo-50/70 font-bold text-indigo-900">
                                        <tr>
                                          <td colSpan={5} className="p-2 border-t border-slate-200 text-right">
                                            Total {sheet.title}
                                          </td>
                                          <td className="p-2 border-t border-slate-200 text-right">
                                            {formatRupiah(sheet.totalBelanja)}
                                          </td>
                                        </tr>
                                      </tfoot>
                                    </table>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        );
                      })}

                    {/* 6. SEMUA MENU IKSS & IKSS FOTO MENU */}
                    {folder.id === "ikss" && (() => {
                      const allIkssRows = filteredDays
                        .flatMap((d) =>
                          (d.ikssRows || []).map((r) => ({ ...r, dateStr: r.dateStr || d.dateStr }))
                        )
                        .sort((a, b) => a.dateStr.localeCompare(b.dateStr) || a.hariKe - b.hariKe);
                      const allIkssPhotos = filteredDays
                        .flatMap((d) =>
                          (d.ikssPhotos || []).map((p) => ({ ...p, dateStr: p.dateStr || d.dateStr }))
                        )
                        .sort((a, b) => a.dateStr.localeCompare(b.dateStr) || a.hariKe - b.hariKe);
                      const activeNutri = allIkssRows.filter(
                        (r) => r.energi > 0 || r.protein > 0 || r.lemak > 0 || r.kh > 0 || r.serat > 0
                      );
                      const avgDiv = activeNutri.length || allIkssRows.length || 1;
                      const avgE = activeNutri.reduce((s, r) => s + r.energi, 0) / avgDiv;
                      const avgP = activeNutri.reduce((s, r) => s + r.protein, 0) / avgDiv;
                      const avgL = activeNutri.reduce((s, r) => s + r.lemak, 0) / avgDiv;
                      const avgK = activeNutri.reduce((s, r) => s + r.kh, 0) / avgDiv;
                      const avgS = activeNutri.reduce((s, r) => s + r.serat, 0) / avgDiv;
                      const avgPM =
                        allIkssRows.length > 0
                          ? Math.round(allIkssRows.reduce((s, r) => s + r.jumlahPM, 0) / allIkssRows.length)
                          : 0;

                      return (
                        <div className="space-y-4">
                          {allIkssRows.length > 0 && (
                            <div className="overflow-x-auto border border-slate-200 rounded-xl">
                              <table className="w-full text-[11px] text-left border-collapse tabular-nums">
                                <thead className="bg-slate-100 text-slate-700">
                                  <tr>
                                    <th className="p-2 border border-slate-200 text-center w-10">No</th>
                                    <th className="p-2 border border-slate-200">Hari, Tanggal</th>
                                    <th className="p-2 border border-slate-200">Kategori IKSS</th>
                                    <th className="p-2 border border-slate-200">Nama Menu</th>
                                    <th className="p-2 border border-slate-200 text-right">Energi (kkal)</th>
                                    <th className="p-2 border border-slate-200 text-right">Protein (g)</th>
                                    <th className="p-2 border border-slate-200 text-right">Lemak (g)</th>
                                    <th className="p-2 border border-slate-200 text-right">Karbohidrat (g)</th>
                                    <th className="p-2 border border-slate-200 text-right">Serat (g)</th>
                                    <th className="p-2 border border-slate-200 text-center">PM</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {allIkssRows.map((r, idx) => (
                                    <tr key={`${r.dateStr}_${r.hariKe}_${idx}`} className="hover:bg-slate-50">
                                      <td className="p-2 border border-slate-200 text-center">{idx + 1}</td>
                                      <td className="p-2 border border-slate-200 whitespace-nowrap font-medium">
                                        {formatIndonesianDate(r.dateStr) || r.dateStr}
                                      </td>
                                      <td className="p-2 border border-slate-200 font-semibold text-teal-900">
                                        {r.sheetTitle}
                                      </td>
                                      <td className="p-2 border border-slate-200">{r.namaMenu}</td>
                                      <td className="p-2 border border-slate-200 text-right font-bold">
                                        {r.energi.toFixed(1)}
                                      </td>
                                      <td className="p-2 border border-slate-200 text-right">{r.protein.toFixed(1)}</td>
                                      <td className="p-2 border border-slate-200 text-right">{r.lemak.toFixed(1)}</td>
                                      <td className="p-2 border border-slate-200 text-right">{r.kh.toFixed(1)}</td>
                                      <td className="p-2 border border-slate-200 text-right">{r.serat.toFixed(1)}</td>
                                      <td className="p-2 border border-slate-200 text-center">{r.jumlahPM}</td>
                                    </tr>
                                  ))}
                                </tbody>
                                <tfoot className="bg-teal-50/80 font-bold text-teal-900">
                                  <tr>
                                    <td colSpan={4} className="p-2 border border-slate-200 text-right">
                                      Nilai Rata-Rata IKSS ({allIkssRows.length} Entri)
                                    </td>
                                    <td className="p-2 border border-slate-200 text-right">{avgE.toFixed(1)}</td>
                                    <td className="p-2 border border-slate-200 text-right">{avgP.toFixed(1)}</td>
                                    <td className="p-2 border border-slate-200 text-right">{avgL.toFixed(1)}</td>
                                    <td className="p-2 border border-slate-200 text-right">{avgK.toFixed(1)}</td>
                                    <td className="p-2 border border-slate-200 text-right">{avgS.toFixed(1)}</td>
                                    <td className="p-2 border border-slate-200 text-center">{avgPM}</td>
                                  </tr>
                                </tfoot>
                              </table>
                            </div>
                          )}

                          {allIkssPhotos.length > 0 && (
                            <div className="space-y-2 pt-1">
                              <div className="text-xs font-extrabold text-teal-900">
                                IKSS Foto Menu — Dokumentasi Menu Harian ({allIkssPhotos.length} Entri Urut Tanggal)
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                                {allIkssPhotos.map((p, pIdx) => (
                                  <div
                                    key={`${p.dateStr}_${p.worksheetId || pIdx}_${pIdx}`}
                                    className="rounded-xl border border-teal-200/80 bg-teal-50/20 overflow-hidden flex flex-col"
                                  >
                                    {p.imageUrl ? (
                                      <img
                                        src={p.imageUrl}
                                        alt={p.namaMenu}
                                        className="w-full h-36 object-cover bg-slate-100 border-b border-teal-100"
                                      />
                                    ) : (
                                      <div className="w-full h-24 bg-slate-100 border-b border-teal-100 flex items-center justify-center text-[11px] text-slate-400 italic">
                                        Belum ada file foto
                                      </div>
                                    )}
                                    <div className="p-2.5 space-y-1 text-[11px]">
                                      <div className="flex items-center justify-between gap-1.5">
                                        <span className="px-1.5 py-0.5 bg-teal-700 text-white rounded text-[10px] font-bold">
                                          {formatIndonesianDate(p.dateStr) || p.dateStr}
                                        </span>
                                        <span
                                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                            p.posted
                                              ? "bg-emerald-100 text-emerald-800"
                                              : "bg-slate-100 text-slate-600"
                                          }`}
                                        >
                                          {p.posted ? "Sudah Posting" : "Draft"}
                                        </span>
                                      </div>
                                      <div className="font-extrabold text-slate-900 truncate">{p.namaMenu}</div>
                                      <div className="text-[10px] text-slate-500 font-semibold truncate">
                                        {p.sheetTitle} • {p.jumlahPM} PM
                                      </div>
                                      {p.caption && (
                                        <div className="text-[10px] text-slate-600 line-clamp-2">{p.caption}</div>
                                      )}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {filteredSavedIkssArchives.map((arc) => (
                            <SavedDocCard
                              key={arc.id}
                              arc={arc}
                              isExpanded={Boolean(expandedDocArchiveIds[arc.id])}
                              onToggle={() =>
                                setExpandedDocArchiveIds((prev) => ({ ...prev, [arc.id]: !prev[arc.id] }))
                              }
                              onOpenDocArchive={onOpenDocArchive}
                              onDelete={setDocArchives ? () => setConfirmDeleteDocArchive(arc) : undefined}
                            />
                          ))}
                        </div>
                      );
                    })()}

                    {/* 7. SEMUA FORM SOP */}
                    {folder.id === "form_sop" && (
                      <div className="space-y-3">
                        {filteredDays.map((day) =>
                          day.sopRecords.length === 0 ? null : (
                            <div key={day.id} className="border border-slate-200 rounded-xl p-3.5 space-y-3">
                              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
                                <div className="text-xs font-extrabold text-sky-900 flex items-center gap-2">
                                  <span className="px-2 py-0.5 bg-sky-600 text-white rounded-md text-[11px]">
                                    {formatIndonesianDate(day.dateStr) || day.dateStr}
                                  </span>
                                  <span className="tabular-nums">Hari Ke-{day.hariKe}</span>
                                </div>
                                <span className="text-[11px] font-bold text-slate-600 tabular-nums">
                                  {day.sopRecords.length} Paket Form SOP
                                </span>
                              </div>

                              <div className="space-y-3">
                                {day.sopRecords.map((s, idx) => (
                                  <div
                                    key={`${day.id}_${s.planTitle}_${idx}`}
                                    className="rounded-xl border border-sky-200/80 bg-sky-50/20 p-3 space-y-2.5 text-[11px]"
                                  >
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <span className="font-extrabold text-xs text-slate-900">{s.planTitle}</span>
                                      <span className="text-slate-600 font-semibold">
                                        Kesimpulan Organoleptik:{" "}
                                        <strong className="text-sky-900">{s.organoleptikKesimpulan}</strong>
                                      </span>
                                    </div>

                                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 bg-white p-2.5 rounded-lg border border-slate-200">
                                      <div>
                                        <div className="font-bold text-sky-800 mb-0.5">Uji Organoleptik (Lampiran 3)</div>
                                        <div className="text-slate-700">Pemeriksa: {s.organoleptikPemeriksa}</div>
                                        {s.organoleptikWaktu && (
                                          <div className="text-slate-500">Waktu: {s.organoleptikWaktu}</div>
                                        )}
                                        {s.organoleptikTempat && (
                                          <div className="text-slate-500">Tempat: {s.organoleptikTempat}</div>
                                        )}
                                      </div>
                                      <div>
                                        <div className="font-bold text-sky-800 mb-0.5">Checklist Sampel (Lampiran 2)</div>
                                        {s.sampelKloters && s.sampelKloters.length > 0 ? (
                                          <div className="space-y-1">
                                            {s.sampelKloters.map((k, kIdx) => (
                                              <div key={kIdx} className="text-slate-600 border-b border-slate-100 last:border-b-0 pb-0.5">
                                                <strong className="text-slate-800">{k.pengantaran}:</strong> {k.namaMakanan} · {k.namaPetugas} ({k.paraf ? "Paraf: Sudah" : "Paraf: Belum"})
                                              </div>
                                            ))}
                                          </div>
                                        ) : (
                                          <>
                                            <div className="text-slate-700">Menu: {s.sampelMakanan}</div>
                                            <div className="text-slate-600">
                                              Petugas: {s.sampelPetugas} · Antar: {s.sampelPengantaran}
                                            </div>
                                            <div className="text-slate-600">
                                              Paraf: {s.sampelParaf ? "Sudah" : "Belum"}
                                            </div>
                                          </>
                                        )}
                                      </div>
                                      <div>
                                        <div className="font-bold text-sky-800 mb-0.5">Penyimpanan Chiller</div>
                                        <div className="text-slate-700">
                                          Kode: {s.penyimpananKode} ({s.penyimpananJumlah})
                                        </div>
                                        <div className="text-slate-600">Kondisi: {s.penyimpananKondisi}</div>
                                        <div className="text-slate-600 tabular-nums">
                                          Masuk: {s.penyimpananMasuk} · Keluar: {s.penyimpananKeluar}
                                        </div>
                                      </div>
                                    </div>

                                    {s.organoleptikDishes.length > 0 && (
                                      <div className="overflow-x-auto bg-white rounded-lg border border-slate-200">
                                        <table className="w-full text-[11px] text-left border-collapse">
                                          <thead className="bg-slate-100 text-slate-700">
                                            <tr>
                                              <th className="p-1.5 border-b border-r border-slate-200 w-8 text-center">
                                                No
                                              </th>
                                              <th className="p-1.5 border-b border-r border-slate-200">
                                                Nama Hidangan / Komponen
                                              </th>
                                              <th className="p-1.5 border-b border-r border-slate-200">Rasa</th>
                                              <th className="p-1.5 border-b border-r border-slate-200">Warna</th>
                                              <th className="p-1.5 border-b border-r border-slate-200">Aroma</th>
                                              <th className="p-1.5 border-b border-r border-slate-200">Tekstur</th>
                                              <th className="p-1.5 border-b border-r border-slate-200">Waktu Uji</th>
                                              <th className="p-1.5 border-b border-slate-200">Ket</th>
                                            </tr>
                                          </thead>
                                          <tbody>
                                            {s.organoleptikDishes.map((dish, di) => (
                                              <tr
                                                key={di}
                                                className="hover:bg-slate-50 border-b border-slate-100 last:border-b-0"
                                              >
                                                <td className="p-1.5 border-r border-slate-200 text-center text-slate-500">
                                                  {di + 1}
                                                </td>
                                                <td className="p-1.5 border-r border-slate-200 font-semibold text-slate-900">
                                                  {dish.namaHidangan || "-"}
                                                </td>
                                                <td className="p-1.5 border-r border-slate-200">{dish.rasa || "-"}</td>
                                                <td className="p-1.5 border-r border-slate-200">{dish.warna || "-"}</td>
                                                <td className="p-1.5 border-r border-slate-200">{dish.aroma || "-"}</td>
                                                <td className="p-1.5 border-r border-slate-200">{dish.tekstur || "-"}</td>
                                                <td className="p-1.5 border-r border-slate-200 tabular-nums">
                                                  {dish.waktuUji || "-"}
                                                </td>
                                                <td className="p-1.5">{dish.ket || "-"}</td>
                                              </tr>
                                            ))}
                                          </tbody>
                                        </table>
                                      </div>
                                    )}

                                    {(s.suhuMasakDishes?.length > 0 || s.suhuOmprengDishes?.length > 0) && (
                                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 bg-white p-2.5 rounded-lg border border-slate-200">
                                        {s.suhuMasakDishes?.length > 0 && (
                                          <div className="space-y-1">
                                            <div className="font-bold text-sky-800 flex items-center justify-between">
                                              <span>Suhu Makanan Masak (70–85 °C)</span>
                                              <span className="text-[10px] text-slate-500">
                                                Paraf: {s.suhuMasakParaf ? "Sudah" : "-"}
                                              </span>
                                            </div>
                                            <div className="space-y-0.5 text-[10.5px]">
                                              {s.suhuMasakDishes.map((tm, ti) => (
                                                <div
                                                  key={ti}
                                                  className="flex items-center justify-between border-b border-slate-100 last:border-b-0 py-0.5"
                                                >
                                                  <span className="text-slate-700 font-medium">{tm.namaMakanan}</span>
                                                  <span className="font-bold tabular-nums text-slate-900">
                                                    {tm.suhuC ? `${tm.suhuC} °C` : "-"}
                                                  </span>
                                                </div>
                                              ))}
                                            </div>
                                          </div>
                                        )}
                                        {s.suhuOmprengDishes?.length > 0 && (
                                          <div className="space-y-1">
                                            <div className="font-bold text-sky-800 flex items-center justify-between">
                                              <span>Suhu Masuk Ompreng (&lt; 60 °C)</span>
                                              <span className="text-[10px] text-slate-500">
                                                Paraf: {s.suhuOmprengParaf ? "Sudah" : "-"}
                                              </span>
                                            </div>
                                            <div className="space-y-0.5 text-[10.5px]">
                                              {s.suhuOmprengDishes.map((to, ti) => (
                                                <div
                                                  key={ti}
                                                  className="flex items-center justify-between border-b border-slate-100 last:border-b-0 py-0.5"
                                                >
                                                  <span className="text-slate-700 font-medium">{to.namaMakanan}</span>
                                                  <span className="font-bold tabular-nums text-slate-900">
                                                    {to.suhuC ? `${to.suhuC} °C` : "-"}
                                                  </span>
                                                </div>
                                              ))}
                                            </div>
                                          </div>
                                        )}
                                      </div>
                                    )}

                                    {(s.pemorsianRows?.length || 0) > 0 && (
                                      <div className="overflow-x-auto bg-white rounded-lg border border-slate-200 p-2 space-y-1.5">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                          <span className="font-bold text-emerald-800">
                                            Checklist Pemorsian &amp; Berat Porsi MBG (Lampiran 2)
                                          </span>
                                          <span className="text-[10px] text-slate-500">
                                            {s.pemorsianSiklusMenu || "-"}
                                          </span>
                                        </div>
                                        <table className="w-full text-[11px] text-left border-collapse">
                                          <thead className="bg-slate-100 text-slate-700">
                                            <tr>
                                              <th className="p-1.5 border-b border-r border-slate-200">Komponen Menu</th>
                                              <th className="p-1.5 border-b border-r border-slate-200 text-center">Standar Gramasi</th>
                                              <th className="p-1.5 border-b border-r border-slate-200 text-center">Sampel 1</th>
                                              <th className="p-1.5 border-b border-r border-slate-200 text-center">Sampel 2</th>
                                              <th className="p-1.5 border-b border-r border-slate-200 text-center">Sampel 3</th>
                                              <th className="p-1.5 border-b border-r border-slate-200 text-center">Rata-Rata</th>
                                              <th className="p-1.5 border-b border-slate-200 text-center">Keterangan</th>
                                            </tr>
                                          </thead>
                                          <tbody>
                                            {(s.pemorsianRows || []).map((pr, pi) => (
                                              <tr
                                                key={pr.id || pi}
                                                className="hover:bg-slate-50 border-b border-slate-100 last:border-b-0"
                                              >
                                                <td className="p-1.5 border-r border-slate-200 font-semibold text-slate-900">
                                                  {pr.komponenMenu || "-"}
                                                </td>
                                                <td className="p-1.5 border-r border-slate-200 text-center tabular-nums">
                                                  {pr.standarGramasi || "-"}
                                                </td>
                                                <td className="p-1.5 border-r border-slate-200 text-center tabular-nums">
                                                  {pr.sampel1 || "-"}
                                                </td>
                                                <td className="p-1.5 border-r border-slate-200 text-center tabular-nums">
                                                  {pr.sampel2 || "-"}
                                                </td>
                                                <td className="p-1.5 border-r border-slate-200 text-center tabular-nums">
                                                  {pr.sampel3 || "-"}
                                                </td>
                                                <td className="p-1.5 border-r border-slate-200 text-center font-bold tabular-nums text-emerald-900">
                                                  {pr.rataRata || "-"}
                                                </td>
                                                <td className="p-1.5 text-center">{pr.keterangan || "-"}</td>
                                              </tr>
                                            ))}
                                          </tbody>
                                        </table>
                                      </div>
                                    )}

                                    {(s.pendinginanRows?.length || 0) > 0 && (
                                      <div className="overflow-x-auto bg-white rounded-lg border border-slate-200 p-2 space-y-1.5">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                          <span className="font-bold text-cyan-800">
                                            Pencatatan Suhu &amp; Waktu Pendinginan Makanan
                                          </span>
                                          <span className="text-[10px] text-slate-500">
                                            Petugas: {s.pendinginanPetugas || "-"} · Verifikator: {s.pendinginanVerifikator || "-"}
                                          </span>
                                        </div>
                                        <table className="w-full text-[10.5px] text-left border-collapse">
                                          <thead className="bg-slate-100 text-slate-700">
                                            <tr>
                                              <th className="p-1.5 border-b border-r border-slate-200 text-center">No</th>
                                              <th className="p-1.5 border-b border-r border-slate-200 text-center">Tahap</th>
                                              <th className="p-1.5 border-b border-r border-slate-200">Jenis Menu</th>
                                              <th className="p-1.5 border-b border-r border-slate-200">Nama Menu / Olahan</th>
                                              <th className="p-1.5 border-b border-r border-slate-200 text-center">Produksi</th>
                                              <th className="p-1.5 border-b border-r border-slate-200 text-center">Mulai</th>
                                              <th className="p-1.5 border-b border-r border-slate-200 text-center">Selesai</th>
                                              <th className="p-1.5 border-b border-r border-slate-200 text-center">Durasi</th>
                                              <th className="p-1.5 border-b border-r border-slate-200 text-center">Ruang</th>
                                              <th className="p-1.5 border-b border-r border-slate-200">Keterangan</th>
                                              <th className="p-1.5 border-b border-slate-200 text-center">Paraf</th>
                                            </tr>
                                          </thead>
                                          <tbody>
                                            {(s.pendinginanRows || []).map((dr, di) => (
                                              <tr
                                                key={dr.id || di}
                                                className="hover:bg-slate-50 border-b border-slate-100 last:border-b-0"
                                              >
                                                <td className="p-1.5 border-r border-slate-200 text-center text-slate-500">
                                                  {di + 1}
                                                </td>
                                                <td className="p-1.5 border-r border-slate-200 text-center font-bold text-cyan-900">
                                                  {dr.tahap || "-"}
                                                </td>
                                                <td className="p-1.5 border-r border-slate-200">
                                                  {dr.jenisMenu || "-"}
                                                </td>
                                                <td className="p-1.5 border-r border-slate-200 font-semibold text-slate-900">
                                                  {dr.namaMenuOlahan || "-"}
                                                </td>
                                                <td className="p-1.5 border-r border-slate-200 text-center tabular-nums">
                                                  {dr.jumlahProduksi || "-"}
                                                </td>
                                                <td className="p-1.5 border-r border-slate-200 text-center tabular-nums">
                                                  {dr.mulaiPukul ? `${dr.mulaiPukul} (${dr.mulaiSuhu || "-"} °C)` : "-"}
                                                </td>
                                                <td className="p-1.5 border-r border-slate-200 text-center tabular-nums">
                                                  {dr.selesaiPukul ? `${dr.selesaiPukul} (${dr.selesaiSuhu || "-"} °C)` : "-"}
                                                </td>
                                                <td className="p-1.5 border-r border-slate-200 text-center font-bold tabular-nums">
                                                  {dr.durasiMenit ? `${dr.durasiMenit} mnt` : "-"}
                                                </td>
                                                <td className="p-1.5 border-r border-slate-200 text-center tabular-nums">
                                                  {dr.suhuRuang ? `${dr.suhuRuang} °C` : "-"}
                                                </td>
                                                <td className="p-1.5 border-r border-slate-200">
                                                  {dr.keterangan || "-"}
                                                </td>
                                                <td className="p-1.5 text-center font-bold text-emerald-700">
                                                  {dr.parafChecked ? "✓" : "-"}
                                                </td>
                                              </tr>
                                            ))}
                                          </tbody>
                                        </table>
                                      </div>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </div>
                          )
                        )}

                        {filteredSavedSopArchives.map((arc) => (
                          <SavedDocCard
                            key={arc.id}
                            arc={arc}
                            isExpanded={Boolean(expandedDocArchiveIds[arc.id])}
                            onToggle={() =>
                              setExpandedDocArchiveIds((prev) => ({ ...prev, [arc.id]: !prev[arc.id] }))
                            }
                            onOpenDocArchive={onOpenDocArchive}
                            onDelete={setDocArchives ? () => setConfirmDeleteDocArchive(arc) : undefined}
                          />
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* GOOGLE DOCS EXTRACTION HISTORY */}
      {docsHistory.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
          <h4 className="font-extrabold text-sm text-slate-800 flex items-center gap-2">
            <FileText className="w-4 h-4 text-sky-600" />
            Riwayat Tautan Ekstrak Google Docs (Buka untuk Rapikan Format &amp; Cetak)
          </h4>
          <div className="space-y-2">
            {docsHistory.map((item) => (
              <div
                key={item.documentId}
                className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div>
                  <div className="font-bold text-slate-900">{item.title}</div>
                  <div className="text-[11px] text-slate-500">
                    Diekstrak: {item.createdAt} • {item.includedSections.length} Seksi • {item.dayCount} Hari Data
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <a
                    href={item.editUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1.5 bg-sky-600 hover:bg-sky-700 text-white rounded-lg font-bold inline-flex items-center gap-1"
                  >
                    Buka Google Docs <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                  {item.folderWebViewLink && (
                    <a
                      href={item.folderWebViewLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 rounded-lg font-bold inline-flex items-center gap-1"
                    >
                      Folder Drive <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* OPTIONAL BATCH GOOGLE DRIVE PDF ARCHIVER */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setShowDrivePdfBatch((v) => !v)}
            className="flex items-center gap-2 text-left cursor-pointer"
          >
            <CloudUpload className="w-4 h-4 text-emerald-600" />
            <div>
              <h4 className="font-extrabold text-sm text-slate-900 flex items-center gap-1.5">
                Kirim Salinan PDF Harian ke Google Drive (Opsional)
                {showDrivePdfBatch ? (
                  <ChevronDown className="w-4 h-4 text-slate-400" />
                ) : (
                  <ChevronRight className="w-4 h-4 text-slate-400" />
                )}
              </h4>
              <p className="text-[11px] text-slate-500">
                Cadangkan file PDF terpisah per hari/menu ke folder Google Drive Anda.
              </p>
            </div>
          </button>
          <span className="px-2.5 py-1 bg-slate-100 text-slate-700 rounded-lg text-xs font-bold">
            {selectedPdfTasks.length} Berkas Terpilih
          </span>
        </div>

        {showDrivePdfBatch && (
          <div className="pt-3 border-t border-slate-100 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={separateByMenuFolder}
                  onChange={(e) => setSeparateByMenuFolder(e.target.checked)}
                  className="w-4 h-4 accent-emerald-600 rounded"
                />
                Pisahkan subfolder otomatis per Nama Menu
              </label>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const next: Record<string, boolean> = {};
                    pdfDailyEntries.forEach((e) => {
                      (["jumlah_pm", "menu", "food_cost", "nota_pesanan"] as ArchiveCategory[]).forEach(
                        (cat) => {
                          next[`${e.id}::${cat}`] = true;
                        }
                      );
                    });
                    setSelectedPdfMap(next);
                  }}
                  className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-bold cursor-pointer"
                >
                  Pilih Semua ({pdfDailyEntries.length} Tgl)
                </button>
                {selectedPdfTasks.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedPdfMap({})}
                    className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-lg font-bold cursor-pointer"
                  >
                    Bersihkan Pilihan
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (!driveSession) {
                      setDriveError("Hubungkan akun Google terlebih dahulu.");
                      return;
                    }
                    if (selectedPdfTasks.length === 0) {
                      setDriveError("Pilih minimal 1 berkas tanggal untuk dikirim ke Drive.");
                      return;
                    }
                    setIsConfirmPdfModalOpen(true);
                  }}
                  disabled={isUploadingToDrive}
                  className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <CloudUpload className="w-3.5 h-3.5" />
                  Kirim PDF ke Drive ({selectedPdfTasks.length})
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
              {pdfDailyEntries.map((entry) => {
                const cats: ArchiveCategory[] = ["jumlah_pm", "menu", "food_cost", "nota_pesanan"];
                const allSel = cats.every((c) => selectedPdfMap[`${entry.id}::${c}`]);
                return (
                  <div key={entry.id} className="p-2.5 rounded-xl border border-slate-200 bg-slate-50/50 space-y-1.5 text-xs">
                    <label className="flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={allSel}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setSelectedPdfMap((prev) => {
                            const next = { ...prev };
                            cats.forEach((c) => {
                              next[`${entry.id}::${c}`] = checked;
                            });
                            return next;
                          });
                        }}
                        className="w-4 h-4 accent-indigo-600 rounded"
                      />
                      <span className="truncate">
                        {formatIndonesianDate(entry.dateStr) || entry.dateStr} — {entry.primaryMenuName}
                      </span>
                    </label>
                  </div>
                );
              })}
            </div>

            {uploadProgress && isUploadingToDrive && (
              <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 text-xs font-bold text-blue-800 flex items-center justify-between">
                <span className="flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  {uploadProgress.currentLabel}
                </span>
                <span>
                  {uploadProgress.done}/{uploadProgress.total}
                </span>
              </div>
            )}

            {lastUploadResults && (
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 text-xs flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-emerald-800">
                  Berhasil dikirim ke {lastUploadResults.rootFolderName}
                </span>
                {lastUploadResults.monthFolderLink && (
                  <a
                    href={lastUploadResults.monthFolderLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1 bg-emerald-600 text-white rounded-lg font-bold inline-flex items-center gap-1"
                  >
                    Buka Folder Drive <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* SAVED PERIODS CLOUD SNAPSHOT HISTORY */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setShowSavedHistory((v) => !v)}
            className="flex items-center gap-2.5 text-left cursor-pointer"
          >
            <div className="p-2 bg-emerald-50 rounded-xl text-emerald-600 shrink-0">
              <Clock className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                Daftar Riwayat Snapshot Perencanaan Cloud
                {showSavedHistory ? (
                  <ChevronDown className="w-4 h-4 text-slate-400" />
                ) : (
                  <ChevronRight className="w-4 h-4 text-slate-400" />
                )}
              </h3>
              <p className="text-xs text-slate-500">
                Snapshot perencanaan siklus yang dapat dipulihkan kembali ke lembar kerja aktif.
              </p>
            </div>
          </button>
          <span className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 text-xs font-bold tabular-nums">
            {savedPeriods.length} Arsip Tersimpan
          </span>
        </div>

        {showSavedHistory && (
          <div className="space-y-2.5">
            {savedPeriods.length === 0 ? (
              <div className="p-6 text-center rounded-xl border border-dashed border-slate-200 bg-slate-50/50 text-xs text-slate-500">
                Belum ada riwayat snapshot tersimpan. Klik <strong>Simpan Snapshot Cloud</strong> untuk menyimpan cadangan siklus aktif.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {savedPeriods.map((period: any) => {
                  const totalSchools = period.sekolahPM?.length || 0;
                  const totalVillages = period.tigaBPM?.length || 0;
                  const dates: string[] = period.profile?.periodeDates || [];
                  const firstDate = dates[0] ? formatIndonesianDate(dates[0]) : "-";
                  const lastDate = dates[dates.length - 1]
                    ? formatIndonesianDate(dates[dates.length - 1])
                    : "-";
                  const isAuto = Boolean(period.isAutoArchive);
                  const changedMods: string[] = Array.isArray(period.changedModules)
                    ? period.changedModules
                    : [];
                  return (
                    <div
                      key={period.id}
                      className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        isAuto
                          ? "border-emerald-200 hover:border-emerald-300 bg-emerald-50/35"
                          : "border-slate-200 hover:border-slate-300 bg-slate-50/40"
                      }`}
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {isAuto ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 border border-emerald-200 text-[10px] font-extrabold uppercase tracking-wider">
                              <ShieldCheck className="w-3 h-3" />
                              Arsip Otomatis
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200 text-[10px] font-bold uppercase tracking-wider">
                              Snapshot Manual
                            </span>
                          )}
                        </div>
                        <h4 className="font-bold text-slate-900 text-xs truncate">
                          {period.namaPeriode}
                        </h4>
                        <p className="text-[11px] text-slate-500 flex items-center gap-1">
                          <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                          <span>Diarsipkan: {period.createdAt}</span>
                        </p>
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          <span className="inline-flex items-center gap-1 bg-white border border-slate-200 text-slate-600 text-[10px] font-semibold px-2 py-0.5 rounded-md tabular-nums">
                            <Users className="w-3 h-3 text-slate-400" />
                            {totalSchools} Sekolah • {totalVillages} Desa
                          </span>
                          <span className="inline-flex items-center gap-1 bg-indigo-50 text-indigo-700 text-[10px] font-semibold px-2 py-0.5 rounded-md">
                            <Calendar className="w-3 h-3 text-indigo-400" />
                            {firstDate} s/d {lastDate}
                          </span>
                          {changedMods.slice(0, 4).map((mod) => (
                            <span
                              key={mod}
                              className="inline-flex items-center bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-semibold px-2 py-0.5 rounded-md"
                            >
                              {mod}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                        {setSavedPeriods && (
                          <button
                            type="button"
                            onClick={() => setConfirmPeriodAction({ kind: "delete", period })}
                            title="Hapus Arsip"
                            className="p-2 text-rose-500 hover:bg-rose-50 rounded-xl transition cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                        {loadPeriod && (
                          <button
                            type="button"
                            onClick={() => setConfirmPeriodAction({ kind: "load", period })}
                            className="py-1.5 px-3 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition cursor-pointer inline-flex items-center gap-1.5"
                          >
                            <FolderOpen className="w-3.5 h-3.5" />
                            <span>Buka Arsip</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* CONFIRMATION MODAL: EXTRACT TO GOOGLE DOCS */}
      {isConfirmDocsModalOpen && driveSession && (
        <div className="fixed inset-0 z-[99999] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-2xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]">
            <div className="p-5 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <FileText className="w-5 h-5 text-sky-400" />
                <div>
                  <h3 className="font-extrabold text-sm">
                    Konfirmasi Ekstrak Laporan ke Google Docs
                  </h3>
                  <p className="text-[11px] text-slate-300">
                    Dokumen akan dibuat di Google Docs dengan susunan resmi 9 bagian &amp; format KOP/tabel konsisten.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isExtractingDocs}
                onClick={() => setIsConfirmDocsModalOpen(false)}
                className="p-1 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              <div className="bg-sky-50 border border-sky-200 rounded-xl p-3 space-y-1.5">
                <div className="font-bold text-sky-950">
                  Akun Google Tujuan: <span className="underline">{driveSession.email}</span>
                </div>
                <div className="text-sky-900">
                  Rentang Data: <strong>{rangeBadgeLabel}</strong> ({filteredDays.length} Hari) • Kertas:{" "}
                  <strong>
                    {exportPaperSize} ({exportOrientation === "landscape" ? "Lanskap" : "Potret"})
                  </strong>
                  {includeDashboardSummary ? " • Termasuk Tabel Dasbor (Gizi vs Cost)" : ""}
                </div>
                <div className="text-sky-900 break-all">
                  Lokasi Folder Drive Organisasi: <strong>{hierarchyPreviewPath}</strong>
                </div>
                {enableFolderSharing && isValidDriveShareEmail(shareWithEmail) && (
                  <div className="text-amber-800 font-semibold pt-0.5">
                    Izin Akses Folder ({shareRole === "writer" ? "Editor / Writer" : "Lihat / Reader"}) akan
                    diberikan ke: <strong>{shareWithEmail.trim().toLowerCase()}</strong>
                  </div>
                )}
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-700 block">Nama Dokumen Google Docs:</label>
                <input
                  type="text"
                  value={customDocTitle}
                  onChange={(e) => setCustomDocTitle(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-bold text-slate-900"
                />
              </div>

              <div className="space-y-1.5">
                <div className="font-bold text-slate-700">
                  Urutan Konsisten Bagian Laporan yang Diekstrak:
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {STANDARDIZED_ARCHIVE_FOLDERS.filter((f) => docsSectionSelection.includes(f.id)).map((f) => (
                    <span
                      key={f.id}
                      className="px-2.5 py-1 bg-indigo-50 border border-indigo-200 text-indigo-900 rounded-lg font-bold"
                    >
                      {f.title}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={isExtractingDocs}
                onClick={() => setIsConfirmDocsModalOpen(false)}
                className="px-4 py-2 bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 rounded-xl text-xs font-bold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isExtractingDocs}
                onClick={handleExecuteExtractGoogleDocs}
                className="px-5 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-xl text-xs font-black flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
              >
                {isExtractingDocs ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Membuat Google Docs...
                  </>
                ) : (
                  <>
                    <Check className="w-4 h-4" />
                    Ekstrak &amp; Buat Tautan Google Docs
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CONFIRMATION MODAL: BATCH PDF DRIVE */}
      {isConfirmPdfModalOpen && driveSession && (
        <div className="fixed inset-0 z-[99999] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-lg rounded-2xl shadow-2xl border border-slate-200 overflow-hidden p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between">
              <h4 className="font-extrabold text-sm text-slate-900 flex items-center gap-2">
                <FolderPlus className="w-4 h-4 text-emerald-600" />
                Konfirmasi Kirim {selectedPdfTasks.length} PDF ke Google Drive
              </h4>
              <button
                type="button"
                onClick={() => setIsConfirmPdfModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-1.5 text-slate-600">
              <p>
                Semua berkas PDF harian yang dipilih akan dikirim ke akun{" "}
                <strong>{driveSession.email}</strong> mengikuti hierarki organisasi:
              </p>
              <p className="font-bold text-slate-800 break-all">{hierarchyPreviewPath}</p>
              {enableFolderSharing && isValidDriveShareEmail(shareWithEmail) && (
                <p className="text-amber-700 font-semibold">
                  Hak akses folder ({shareRole}) akan dibagikan ke {shareWithEmail.trim().toLowerCase()}.
                </p>
              )}
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isUploadingToDrive}
                onClick={() => setIsConfirmPdfModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 font-bold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isUploadingToDrive}
                onClick={handleExecuteDrivePdfUpload}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer inline-flex items-center gap-1.5"
              >
                {isUploadingToDrive ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                Ya, Kirim PDF ke Drive
              </button>
            </div>
          </div>
        </div>
      )}

      {/* IN-APP CONFIRMATION MODAL FOR DELETING SAVED IKSS / SOP ARCHIVE */}
      {confirmDeleteDocArchive && (
        <div className="fixed inset-0 z-[99999] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="text-base font-bold text-slate-900">Hapus Arsip Lembar Kerja?</h4>
                <p className="text-xs text-slate-500 mt-1">
                  Arsip &ldquo;{confirmDeleteDocArchive.title}&rdquo; akan dihapus permanen dari Menu Arsip.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfirmDeleteDocArchive(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteDocArchive(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-bold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  if (setDocArchives && confirmDeleteDocArchive) {
                    setDocArchives((prev) =>
                      prev.filter((item) => item.id !== confirmDeleteDocArchive.id)
                    );
                    setSnapshotMessage({
                      type: "success",
                      text: `Arsip "${confirmDeleteDocArchive.title}" telah dihapus.`,
                    });
                  }
                  setConfirmDeleteDocArchive(null);
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                Ya, Hapus Permanen
              </button>
            </div>
          </div>
        </div>
      )}

      {/* IN-APP CONFIRMATION MODAL FOR OPENING OR DELETING SAVED ARCHIVE */}
      {confirmPeriodAction && (
        <div className="fixed inset-0 z-[99999] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="text-base font-bold text-slate-900">
                  {confirmPeriodAction.kind === "load"
                    ? "Buka Arsip Perencanaan?"
                    : "Hapus Arsip Permanen?"}
                </h4>
                <p className="text-xs text-slate-500 mt-1">
                  {confirmPeriodAction.kind === "load"
                    ? `Lembar kerja aktif akan memuat arsip "${confirmPeriodAction.period.namaPeriode}". Pastikan perencanaan aktif saat ini sudah tersimpan jika masih diperlukan.`
                    : `Arsip "${confirmPeriodAction.period.namaPeriode}" akan dihapus permanen dari daftar arsip cloud.`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfirmPeriodAction(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmPeriodAction(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-bold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={executeConfirmedPeriodAction}
                className={`px-4 py-2 rounded-xl text-white text-xs font-bold cursor-pointer ${
                  confirmPeriodAction.kind === "load"
                    ? "bg-emerald-600 hover:bg-emerald-700"
                    : "bg-rose-600 hover:bg-rose-700"
                }`}
              >
                {confirmPeriodAction.kind === "load" ? "Ya, Buka Arsip" : "Ya, Hapus Permanen"}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* IN-APP CONFIRMATION MODAL: RESTORE PERSONAL JSON BACKUP */}
      {pendingUserRestore && (
        <div className="fixed inset-0 z-[99999] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-lg w-full overflow-hidden">
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-emerald-400" />
                <h4 className="text-sm font-extrabold">Pulihkan Backup Data (.JSON)</h4>
              </div>
              <button
                type="button"
                onClick={() => setPendingUserRestore(null)}
                className="p-1 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs text-slate-600 leading-relaxed">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1">
                <div>
                  Berkas: <strong className="text-slate-900">{pendingUserRestore.fileName}</strong>
                </div>
                <div>
                  Sumber Akun:{" "}
                  <strong className="text-slate-900">
                    {pendingUserRestore.envelope.user?.email ||
                      pendingUserRestore.envelope.workspace?.profile?.namaLembaga ||
                      "Cadangan Lokal"}
                  </strong>
                </div>
                <div>
                  Diekspor:{" "}
                  <strong className="text-slate-900">
                    {new Date(pendingUserRestore.envelope.exportedAt).toLocaleString("id-ID")}
                  </strong>
                </div>
              </div>
              <p>
                Pilih cara pemulihan. Mode <strong className="text-emerald-700">Gabung Aman</strong> melindungi
                seluruh input yang sudah selesai diisi di lembar kerja saat ini dan hanya melengkapi bagian yang kosong.
              </p>
            </div>
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingUserRestore(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => handleConfirmUserRestore("replace")}
                className="px-3.5 py-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-bold cursor-pointer"
              >
                Ganti Total (Arsipkan Dulu)
              </button>
              <button
                type="button"
                onClick={() => handleConfirmUserRestore("merge")}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1.5"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                Gabung Aman (Lindungi Data)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PAGINATED PAPER EXPORT PREVIEW MODAL (WORD & GOOGLE DOCS) */}
      <ArsipExportPreviewModal
        isOpen={isPreviewModalOpen}
        onClose={() => setIsPreviewModalOpen(false)}
        bundle={bundle}
        filteredDays={filteredDays}
        selectedFolders={docsSectionSelection}
        startDate={effectiveRange.start}
        endDate={effectiveRange.end}
        profile={profile}
        kopLines={kopLines}
        leftLogo={leftLogo}
        rightLogo={rightLogo}
        leftLogoCrop={leftLogoCrop}
        rightLogoCrop={rightLogoCrop}
        kopConfig={kopConfig}
        pmSettings={pmSettings}
        paperSize={exportPaperSize}
        setPaperSize={setExportPaperSize}
        orientation={exportOrientation}
        setOrientation={setExportOrientation}
        includeDashboardSummary={includeDashboardSummary}
        setIncludeDashboardSummary={setIncludeDashboardSummary}
        documentTitle={customDocTitle || defaultExportTitle}
        setDocumentTitle={setCustomDocTitle}
        onDownloadPdf={handleOpenPdfPreviewFromToolbar}
        isExportingPdf={isExportingPdf}
        onDownloadWord={handleDownloadWordDocx}
        isExportingWord={isExportingWord}
        onExtractGoogleDocs={handleExtractGoogleDocsEntry}
        isExtractingDocs={isExtractingDocs || isConnectingDrive}
        driveSession={driveSession}
        boundUserEmail={resolvedUserEmail || null}
        hierarchyPreviewPath={hierarchyPreviewPath}
      />

      <PdfPreviewModal
        isOpen={isPdfPreviewOpen}
        onClose={() => setIsPdfPreviewOpen(false)}
        title={customDocTitle.trim() || defaultExportTitle}
        initialPaperSize={exportPaperSize}
        initialOrientation={exportOrientation}
        onPaperSizeChange={setExportPaperSize}
        onOrientationChange={setExportOrientation}
        initialResult={pdfPreviewInitialResult}
        generatePdf={buildArchivePdfForExport}
        onDownloaded={(res, pSize, orient) => {
          setWordDownloadMessage(
            `Dokumen PDF Lengkap (${res.filename}) berhasil diunduh (${pSize} ${
              orient === "landscape" ? "Lanskap" : "Potret"
            }) tersusun rapi sesuai lembar kerja.`
          );
        }}
      />

      <WordPreviewModal
        isOpen={isWordPreviewOpen}
        onClose={() => setIsWordPreviewOpen(false)}
        title={customDocTitle.trim() || defaultExportTitle}
        initialPaperSize={exportPaperSize}
        initialOrientation={exportOrientation}
        onPaperSizeChange={setExportPaperSize}
        onOrientationChange={setExportOrientation}
        initialResult={wordPreviewInitialResult}
        generateDocx={buildArchiveDocxForExport}
        onDownloaded={(res, pSize, orient) => {
          setWordDownloadMessage(
            `Dokumen Word (${res.filename}) berhasil diunduh (${pSize} ${
              orient === "landscape" ? "Lanskap" : "Potret"
            }) lengkap dengan KOP di setiap halaman.`
          );
        }}
      />
    </div>
  );
}

interface SavedDocCardProps {
  arc: SavedDocArchive;
  isExpanded: boolean;
  onToggle: () => void;
  onOpenDocArchive?: (archive: SavedDocArchive) => void;
  onDelete?: () => void;
}

const SavedDocCard: React.FC<SavedDocCardProps> = ({
  arc,
  isExpanded,
  onToggle,
  onOpenDocArchive,
  onDelete,
}) => {
  const isIkss = arc.source === "ikss";
  return (
    <div
      className={`rounded-xl border overflow-hidden ${
        arc.isAutoArchive ? "border-emerald-200 bg-emerald-50/35" : "border-slate-200 bg-slate-50/50"
      }`}
    >
      <div className="p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 bg-white">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider border ${
                isIkss
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : "bg-cyan-50 text-cyan-700 border-cyan-200"
              }`}
            >
              {isIkss ? "Arsip IKSS" : "Arsip SOP"}
            </span>
            {arc.isAutoArchive && (
              <span className="px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider bg-emerald-100 text-emerald-800 border border-emerald-200 inline-flex items-center gap-1">
                <ShieldCheck className="w-3 h-3" />
                Arsip Otomatis
              </span>
            )}
            <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
              {(arc.worksheets || []).length} Lembar Kerja
            </span>
            {arc.periodeLabel && (
              <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-slate-100 text-slate-700">
                {arc.periodeLabel}
              </span>
            )}
          </div>
          <h5 className="font-bold text-slate-900 text-xs truncate">{arc.title}</h5>
          <div className="text-[11px] text-slate-500">
            Sasaran: {arc.sasaranSummary || "Umum"}
            {arc.autoArchiveUpdatedAt || arc.savedAt
              ? ` • Disimpan: ${arc.autoArchiveUpdatedAt || arc.savedAt}`
              : ""}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onToggle}
            className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            {isExpanded ? "Tutup Tabel" : "Lihat Tabel"}
          </button>
          {onOpenDocArchive && (
            <button
              type="button"
              onClick={() => onOpenDocArchive(arc)}
              className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <ArrowUpRight className="w-3.5 h-3.5" />
              Buka ke Lembar Kerja
            </button>
          )}
          {onDelete && (
            <button
              type="button"
              onClick={onDelete}
              title="Hapus Arsip"
              className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-xl cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {isExpanded && (
        <div className="p-3.5 border-t border-slate-200 bg-slate-50/70 space-y-3">
          {(arc.worksheets || []).map((ws, wsIdx) => {
            const cols = ws.columns || ws.headers || [];
            return (
              <div key={ws.id || wsIdx} className="bg-white rounded-xl border border-slate-200 p-3 space-y-2">
                <div className="text-xs font-extrabold text-slate-900">{ws.title}</div>
                <div className="overflow-x-auto">
                  <table className="w-full text-[11px] text-left border-collapse">
                    {cols.length > 0 && (
                      <thead className="bg-slate-100 text-slate-800">
                        <tr>
                          {cols.map((col, ci) => (
                            <th key={ci} className="p-1.5 border border-slate-300 font-bold">
                              {col}
                            </th>
                          ))}
                        </tr>
                      </thead>
                    )}
                    <tbody>
                      {(ws.rows || []).map((row, ri) => (
                        <tr key={ri}>
                          {row.map((cell, ci) => (
                            <td key={ci} className="p-1.5 border border-slate-200 text-slate-700">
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
      )}
    </div>
  );
}
