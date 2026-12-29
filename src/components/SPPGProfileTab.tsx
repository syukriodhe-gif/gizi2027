/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from "react";
import {
  SPPGProfile,
  UnifiedKopConfig,
  DEFAULT_UNIFIED_KOP_CONFIG,
  DEFAULT_SIGNATURE_CONFIG,
  DEFAULT_TTD_DIMENSIONS,
  SPPGSignatureConfig,
  TtdImageDimensions,
  TtdSignerKey,
  KopDocKey,
} from "../types";
import {
  Building,
  Trash2,
  AlertCircle,
  CheckCircle2,
  ImagePlus,
  Link2,
  RotateCcw,
  RefreshCw,
  FileText,
  Sliders,
  PenTool,
  Upload,
  X,
  ArrowRight,
  Save,
  Lock,
  Unlock,
  ShieldCheck,
  Wand2,
  Crop,
  CloudOff,
} from "lucide-react";
import AutoSignatureBlock, {
  resolveSignatureConfig,
  resolveTtdDimensions,
  SignatureImagePreview,
} from "./AutoSignatureBlock";
import { KopSuratRenderHeader } from "./KopSuratConfigSection";
import SaveLockStatusBar, { WorkspaceSaveSyncProps } from "./SaveLockStatusBar";
import { compressLogoImage } from "../utils/mediaCompress";
import SignaturePadModal from "./SignaturePadModal";
import ImageCropModal from "./ImageCropModal";
import { NOTIF_MESSAGES, type NoticeTone } from "../lib/notifications";

const REQUIRED_SPPG_FIELDS: Array<{
  key: keyof SPPGProfile;
  label: string;
  inputId: string;
}> = [
  { key: "idSPPG", label: "ID SPPG", inputId: "input-id-sppg" },
  { key: "namaLembaga", label: "Nama Lembaga / SPPG", inputId: "input-nama-lembaga" },
  { key: "alamat", label: "Alamat Lengkap", inputId: "input-alamat" },
  { key: "kabKota", label: "Kabupaten / Kota", inputId: "input-kab-kota" },
  { key: "provinsi", label: "Provinsi", inputId: "input-provinsi" },
  { key: "noHpSPPI", label: "Nomor Handphone (SPPI / AG)", inputId: "input-no-hp-sppi" },
  { key: "namaKepala", label: "Nama Kepala SPPG", inputId: "input-kepala" },
  { key: "namaAhliGizi", label: "Nama Ahli Gizi / SPPI", inputId: "input-ahli-gizi" },
  { key: "namaYayasan", label: "Nama Yayasan", inputId: "input-yayasan" },
  { key: "ketuaYayasan", label: "Ketua Yayasan", inputId: "input-ketua-yayasan" },
  { key: "namaAkuntan", label: "Nama Akuntan", inputId: "input-nama-akuntan" },
  { key: "tahunAnggaran", label: "Tahun Anggaran", inputId: "input-tahun-anggaran" },
];

interface SPPGProfileTabProps {
  profile: SPPGProfile;
  onChange: (updated: SPPGProfile) => void;
  isOnboardingStep?: boolean;
  onSaveProfile?: (
    updated: SPPGProfile,
    options?: { continueToPm?: boolean }
  ) => Promise<void | boolean> | void;
  onImmediateProfileFlush?: (updated: SPPGProfile) => Promise<void> | void;
  kopLine1?: string;
  setKopLine1?: (val: string) => void;
  kopLine2?: string;
  setKopLine2?: (val: string) => void;
  kopLine3?: string;
  setKopLine3?: (val: string) => void;
  kopLine4?: string;
  setKopLine4?: (val: string) => void;
  leftLogo?: string;
  setLeftLogo?: (val: string) => void;
  rightLogo?: string;
  setRightLogo?: (val: string) => void;
  kopConfig?: UnifiedKopConfig;
  setKopConfig?: (val: UnifiedKopConfig) => void;
  paperSize?: "A4" | "F4";
  setPaperSize?: (val: "A4" | "F4") => void;
  saveSync?: WorkspaceSaveSyncProps;
}

const DOC_SYNC_OPTIONS: Array<{ key: KopDocKey; label: string }> = [
  { key: "profil", label: "Profil SPPG" },
  { key: "dashboard", label: "Dashboard & Output" },
  { key: "penerima", label: "Penerima Manfaat" },
  { key: "menu", label: "Master Menu" },
  { key: "foodcost", label: "Food Cost" },
  { key: "nota", label: "Nota Pesanan Logistik" },
  { key: "ikss", label: "Menu IKSS" },
  { key: "sop", label: "Form SOP" },
  { key: "cekgizi", label: "Cek Gizi" },
  { key: "arsip", label: "Arsip Dokumen" },
];

const TTD_DOC_OPTIONS: Array<{ key: KopDocKey; label: string }> = [
  { key: "profil", label: "Profil SPPG" },
  { key: "menu", label: "Master Menu" },
  { key: "foodcost", label: "Food Cost" },
  { key: "nota", label: "Nota Pesanan Logistik" },
  { key: "sop", label: "Form SOP" },
  { key: "ikss", label: "Menu IKSS" },
  { key: "penerima", label: "Penerima Manfaat" },
  { key: "dashboard", label: "Dashboard & Output" },
  { key: "cekgizi", label: "Sandbox / Cek Gizi" },
];

type TtdImageFieldKey =
  | "ttdImageKepala"
  | "ttdImageAhliGizi"
  | "ttdImageAkuntan"
  | "ttdImageYayasan"
  | "ttdImageChef"
  | "ttdImageAsistenLapangan";

interface SignatureProcessOptions {
  removeWhiteBg?: boolean;
  trimMargin?: boolean;
}

/** Process an uploaded file or data URL into a crisp trimmed PNG (<= ~45KB) */
async function processSignatureSource(
  source: File | string,
  options: SignatureProcessOptions = {}
): Promise<string> {
  const { removeWhiteBg = true, trimMargin = true } = options;
  const loadSrc = (): Promise<string> => {
    if (typeof source === "string") return Promise.resolve(source);
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Gagal membaca file gambar TTD."));
      reader.onload = () => {
        const res = typeof reader.result === "string" ? reader.result : "";
        if (!res) reject(new Error("File TTD tidak valid."));
        else resolve(res);
      };
      reader.readAsDataURL(source);
    });
  };

  const src = await loadSrc();
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onerror = () => reject(new Error("Format gambar TTD tidak didukung."));
    img.onload = () => {
      const srcW = Math.max(1, img.width);
      const srcH = Math.max(1, img.height);
      const workCap = 900;
      const preScale = Math.min(1, workCap / srcW, workCap / srcH);
      const w0 = Math.max(1, Math.round(srcW * preScale));
      const h0 = Math.max(1, Math.round(srcH * preScale));

      const rawCanvas = document.createElement("canvas");
      rawCanvas.width = w0;
      rawCanvas.height = h0;
      const rawCtx = rawCanvas.getContext("2d");
      if (!rawCtx) {
        resolve(src);
        return;
      }
      rawCtx.clearRect(0, 0, w0, h0);
      rawCtx.drawImage(img, 0, 0, w0, h0);

      const imgData = rawCtx.getImageData(0, 0, w0, h0);
      const pixels = imgData.data;

      if (removeWhiteBg) {
        for (let i = 0; i < pixels.length; i += 4) {
          const r = pixels[i];
          const g = pixels[i + 1];
          const b = pixels[i + 2];
          const a = pixels[i + 3];
          if (a === 0) continue;
          const maxC = Math.max(r, g, b);
          const minC = Math.min(r, g, b);
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          const sat = maxC - minC;
          if (lum > 236 && sat < 28) {
            pixels[i + 3] = 0;
          } else if (lum > 210 && sat < 26) {
            // Soft feather near bright paper edge
            const alphaFactor = Math.max(0, Math.min(1, (236 - lum) / 26));
            pixels[i + 3] = Math.round(a * alphaFactor);
          }
        }
        rawCtx.putImageData(imgData, 0, 0);
      }

      let minX = 0;
      let minY = 0;
      let maxX = w0 - 1;
      let maxY = h0 - 1;

      if (trimMargin) {
        let found = false;
        let tMinX = w0;
        let tMinY = h0;
        let tMaxX = 0;
        let tMaxY = 0;
        for (let y = 0; y < h0; y++) {
          for (let x = 0; x < w0; x++) {
            const idx = (y * w0 + x) * 4;
            const a = pixels[idx + 3];
            if (a <= 16) continue;
            const lum =
              0.299 * pixels[idx] + 0.587 * pixels[idx + 1] + 0.114 * pixels[idx + 2];
            if (!removeWhiteBg && lum > 246) continue;
            found = true;
            if (x < tMinX) tMinX = x;
            if (x > tMaxX) tMaxX = x;
            if (y < tMinY) tMinY = y;
            if (y > tMaxY) tMaxY = y;
          }
        }
        if (found) {
          const pad = 6;
          minX = Math.max(0, tMinX - pad);
          minY = Math.max(0, tMinY - pad);
          maxX = Math.min(w0 - 1, tMaxX + pad);
          maxY = Math.min(h0 - 1, tMaxY + pad);
        }
      }

      const cropW = Math.max(1, maxX - minX + 1);
      const cropH = Math.max(1, maxY - minY + 1);
      const outMaxW = 480;
      const outMaxH = 220;
      const outScale = Math.min(1, outMaxW / cropW, outMaxH / cropH);
      const outW = Math.max(1, Math.round(cropW * outScale));
      const outH = Math.max(1, Math.round(cropH * outScale));

      const outCanvas = document.createElement("canvas");
      outCanvas.width = outW;
      outCanvas.height = outH;
      const outCtx = outCanvas.getContext("2d");
      if (!outCtx) {
        resolve(src);
        return;
      }
      outCtx.clearRect(0, 0, outW, outH);
      outCtx.drawImage(rawCanvas, minX, minY, cropW, cropH, 0, 0, outW, outH);

      let out = outCanvas.toDataURL("image/png");
      if (out.length > 52000) {
        outCtx.fillStyle = "#ffffff";
        outCtx.globalCompositeOperation = "destination-over";
        outCtx.fillRect(0, 0, outW, outH);
        out = outCanvas.toDataURL("image/jpeg", 0.8);
      }
      resolve(out);
    };
    img.src = src;
  });
}

export default function SPPGProfileTab({
  profile,
  onChange,
  isOnboardingStep = false,
  onSaveProfile,
  onImmediateProfileFlush,
  kopLine1 = "BADAN GIZI NASIONAL",
  setKopLine1,
  kopLine2 = "SATUAN PELAYANAN PEMENUHAN GIZI",
  setKopLine2,
  kopLine3 = "SPPG MUNA BARAT SAWERIGADI ONDOKE",
  setKopLine3,
  kopLine4 = "Alamat : Jl. Poros Sawerigadi No. 12, Ondoke, Muna Barat, Sulawesi Tenggara",
  setKopLine4,
  leftLogo = "",
  setLeftLogo,
  rightLogo = "",
  setRightLogo,
  kopConfig = DEFAULT_UNIFIED_KOP_CONFIG,
  setKopConfig,
  paperSize = "A4",
  setPaperSize,
  saveSync,
}: SPPGProfileTabProps) {
  const [feedbackBanner, setFeedbackBanner] = useState<{
    type: "success" | "warning" | NoticeTone;
    text: string;
  } | null>(null);
  const [kopSubSection, setKopSubSection] = useState<"kop" | "ttd">("kop");
  const [showLeftWidthSlider, setShowLeftWidthSlider] = useState(false);
  const [showRightWidthSlider, setShowRightWidthSlider] = useState(false);
  const [showMissingHighlight, setShowMissingHighlight] = useState(false);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [autoCleanWhiteBg, setAutoCleanWhiteBg] = useState(true);
  const [expandedTtdAdjust, setExpandedTtdAdjust] = useState<Partial<Record<TtdSignerKey, boolean>>>({});
  const [signaturePadTarget, setSignaturePadTarget] = useState<{
    fieldKey: TtdImageFieldKey;
    signerKey: TtdSignerKey;
    roleLabel: string;
  } | null>(null);
  const [cropLogoTarget, setCropLogoTarget] = useState<"left" | "right" | null>(null);

  const mediaSyncStatus = saveSync?.commitState?.status || "idle";
  const isMediaSynced =
    mediaSyncStatus === "saved" || saveSync?.supabaseSync?.phase === "synced";
  const isMediaSyncing =
    mediaSyncStatus === "saving" ||
    Boolean(saveSync?.isSyncing) ||
    saveSync?.supabaseSync?.phase === "syncing";
  const isMediaLocalOnly =
    mediaSyncStatus === "error" ||
    mediaSyncStatus === "local_fast_saved" ||
    mediaSyncStatus === "local_pending" ||
    mediaSyncStatus === "backup_saved" ||
    Boolean(saveSync && (saveSync.pendingKeysCount || 0) > 0);
  const handleRetryMediaSync = () => {
    if (onImmediateProfileFlush) {
      void onImmediateProfileFlush(profile);
    } else if (saveSync?.onSaveNow) {
      void saveSync.onSaveNow();
    }
  };

  const isLocked = Boolean(profile.isLocked);
  const missingFields = REQUIRED_SPPG_FIELDS.filter(
    (f) => !String(profile[f.key] || "").trim()
  );
  const filledFieldCount = REQUIRED_SPPG_FIELDS.length - missingFields.length;
  const isAllProfileFilled = missingFields.length === 0;
  const isFieldMissing = (key: keyof SPPGProfile) =>
    showMissingHighlight && !String(profile[key] || "").trim();

  const showToast = (type: "success" | "warning" | NoticeTone, text: string, durationMs = 4500) => {
    setFeedbackBanner({ type, text });
    if (durationMs > 0) {
      setTimeout(() => {
        setFeedbackBanner((prev) => (prev?.text === text ? null : prev));
      }, durationMs);
    }
  };

  const handleChange = (field: keyof SPPGProfile, value: any) => {
    if (isLocked) return;
    onChange({ ...profile, [field]: value });
  };

  const handleUnlockProfile = async () => {
    const unlocked: SPPGProfile = {
      ...profile,
      isLocked: false,
    };
    onChange(unlocked);
    if (onSaveProfile) {
      setIsSavingProfile(true);
      try {
        await onSaveProfile(unlocked, { continueToPm: false });
      } finally {
        setIsSavingProfile(false);
      }
    }
    showToast(
      "warning",
      "Kunci profil dibuka. Silakan ubah data SPPG atau KOP Surat, lalu klik Simpan & Kunci Konfirmasi kembali."
    );
  };

  const handleSaveAndProceed = async (
    continueToPm: boolean,
    opts?: { lockAfterSave?: boolean }
  ) => {
    if (!isAllProfileFilled) {
      setShowMissingHighlight(true);
      const firstMissing = missingFields[0];
      showToast(
        "warning",
        `Mohon lengkapi semua kolom Profil SPPG (${missingFields.length} kolom belum terisi: ${missingFields
          .slice(0, 3)
          .map((m) => m.label)
          .join(", ")}${missingFields.length > 3 ? ", ..." : ""}).`
      );
      if (firstMissing) {
        const el = document.getElementById(firstMissing.inputId);
        el?.scrollIntoView({ behavior: "smooth", block: "center" });
        setTimeout(() => el?.focus(), 250);
      }
      return;
    }

    setShowMissingHighlight(false);
    setIsSavingProfile(true);
    showToast("info", NOTIF_MESSAGES.PROFILE_MENU_SAVING, 0);
    try {
      const shouldLock = opts?.lockAfterSave === true;
      const nextProfile: SPPGProfile = shouldLock
        ? {
            ...profile,
            isLocked: true,
            lockedAt: new Date().toISOString(),
          }
        : { ...profile };

      if (shouldLock) {
        onChange(nextProfile);
      }

      if (setKopLine3 && !kopLine3.trim() && nextProfile.namaLembaga?.trim()) {
        setKopLine3(nextProfile.namaLembaga.trim().toUpperCase());
      }
      if (setKopLine4 && !kopLine4.trim() && nextProfile.alamat?.trim()) {
        setKopLine4(`Alamat : ${nextProfile.alamat.trim()}`);
      }
      let saveOk: boolean | void = true;
      if (onSaveProfile) {
        saveOk = await onSaveProfile(nextProfile, { continueToPm });
      }
      if (saveOk === false) {
        showToast("error", NOTIF_MESSAGES.PROFILE_MENU_ERROR);
      } else if (!continueToPm) {
        showToast("success", NOTIF_MESSAGES.PROFILE_MENU_SUCCESS);
      }
    } catch {
      showToast("error", NOTIF_MESSAGES.PROFILE_MENU_ERROR);
    } finally {
      setIsSavingProfile(false);
    }
  };

  const ttdConfig = resolveSignatureConfig(profile);

  const updateTtdConfig = (
    patch: Partial<SPPGSignatureConfig>,
    opts?: { flushNow?: boolean }
  ) => {
    if (isLocked) return;
    const next: SPPGSignatureConfig = {
      ...ttdConfig,
      ...patch,
      ttdSizes: {
        ...(ttdConfig.ttdSizes || {}),
        ...(patch.ttdSizes || {}),
      },
      enabledDocs: {
        ...DEFAULT_SIGNATURE_CONFIG.enabledDocs,
        ...(ttdConfig.enabledDocs || {}),
        ...(patch.enabledDocs || {}),
      },
    };
    const nextProfile: SPPGProfile = { ...profile, ttdConfig: next };
    onChange(nextProfile);
    if (opts?.flushNow && onImmediateProfileFlush) {
      void onImmediateProfileFlush(nextProfile);
    }
  };

  const updateSignerDimensions = (
    signerKey: TtdSignerKey,
    patch: Partial<TtdImageDimensions>
  ) => {
    if (isLocked) return;
    const prevDims = resolveTtdDimensions(ttdConfig, signerKey);
    updateTtdConfig({
      ttdSizes: {
        ...(ttdConfig.ttdSizes || {}),
        [signerKey]: {
          ...prevDims,
          ...patch,
        },
      },
    });
  };

  const toggleTtdDoc = (key: KopDocKey) => {
    if (isLocked) return;
    const current = ttdConfig.enabledDocs?.[key] !== false;
    updateTtdConfig({
      enabledDocs: {
        ...ttdConfig.enabledDocs,
        [key]: !current,
      },
    });
  };

  const handleSignatureImageUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    fieldKey: TtdImageFieldKey,
    signerKey: TtdSignerKey,
    roleLabel: string
  ) => {
    if (isLocked) {
      e.target.value = "";
      return;
    }
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const processed = await processSignatureSource(file, {
        removeWhiteBg: autoCleanWhiteBg,
        trimMargin: true,
      });
      updateTtdConfig({ [fieldKey]: processed }, { flushNow: true });
      setExpandedTtdAdjust((prev) => ({ ...prev, [signerKey]: true }));
      showToast(
        "success",
        `Gambar TTD ${roleLabel} berhasil diunggah, dirapikan & langsung disimpan otomatis.`
      );
    } catch (err: any) {
      showToast("warning", err?.message || "Gagal memproses gambar TTD.");
    } finally {
      e.target.value = "";
    }
  };

  const handleCleanExistingSignatureBg = async (
    fieldKey: TtdImageFieldKey,
    signerKey: TtdSignerKey,
    roleLabel: string
  ) => {
    if (isLocked) return;
    const currentSrc = ttdConfig[fieldKey];
    if (!currentSrc) return;
    try {
      const processed = await processSignatureSource(currentSrc, {
        removeWhiteBg: true,
        trimMargin: true,
      });
      updateTtdConfig({ [fieldKey]: processed }, { flushNow: true });
      setExpandedTtdAdjust((prev) => ({ ...prev, [signerKey]: true }));
      showToast("success", `Latar putih & margin TTD ${roleLabel} dirapikan & disimpan otomatis.`);
    } catch (err: any) {
      showToast("warning", err?.message || "Gagal merapikan gambar TTD.");
    }
  };

  const updateKopConfig = (patch: Partial<UnifiedKopConfig>) => {
    if (isLocked || !setKopConfig) return;
    setKopConfig({
      ...kopConfig,
      ...patch,
      linkedDocs: {
        ...DEFAULT_UNIFIED_KOP_CONFIG.linkedDocs,
        ...(kopConfig.linkedDocs || {}),
        ...(patch.linkedDocs || {}),
      },
    });
  };

  const toggleDocSync = (key: KopDocKey) => {
    if (isLocked || !setKopConfig) return;
    const current = kopConfig.linkedDocs?.[key] !== false;
    updateKopConfig({
      linkedDocs: {
        ...DEFAULT_UNIFIED_KOP_CONFIG.linkedDocs,
        ...(kopConfig.linkedDocs || {}),
        [key]: !current,
      },
    });
  };

  const handleLogoFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
    side: "left" | "right"
  ) => {
    if (isLocked) {
      e.target.value = "";
      return;
    }
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const compressed = await compressLogoImage(file);
      if (side === "left" && setLeftLogo) {
        setLeftLogo(compressed);
        showToast(
          "success",
          "Logo Kiri dikompres otomatis, disimpan & langsung diterapkan ke seluruh lembar kerja."
        );
      } else if (side === "right" && setRightLogo) {
        setRightLogo(compressed);
        showToast(
          "success",
          "Logo Kanan dikompres otomatis, disimpan & dihubungkan ke kop dokumen."
        );
      }
    } catch (err: any) {
      showToast("warning", err?.message || "Gagal memproses file logo.");
    }
  };

  const handleSyncKopFromProfile = () => {
    if (isLocked) return;
    if (setKopLine3 && profile.namaLembaga?.trim()) {
      setKopLine3(profile.namaLembaga.trim().toUpperCase());
    }
    if (setKopLine4 && profile.alamat?.trim()) {
      setKopLine4(`Alamat : ${profile.alamat.trim()}`);
    }
    showToast(
      "success",
      "Baris KOP disinkronkan dari Nama Lembaga & Alamat Profil SPPG."
    );
  };

  const previewLeftPx = Math.min(120, Math.max(32, Number(kopConfig.leftLogoWidth) || 56));
  const previewRightPx = Math.min(120, Math.max(32, Number(kopConfig.rightLogoWidth) || 56));
  const previewShowLeft = kopConfig.linkLeftLogo && !!leftLogo;
  const previewShowRight = kopConfig.linkRightLogo && !!rightLogo;

  const signerItems: Array<{
    signerKey: TtdSignerKey;
    flagKey:
      | "showKepala"
      | "showAhliGizi"
      | "showAkuntan"
      | "showYayasan"
      | "showChef"
      | "showAsistenLapangan";
    roleKey:
      | "jabatanKepala"
      | "jabatanAhliGizi"
      | "jabatanAkuntan"
      | "jabatanYayasan"
      | "jabatanChef"
      | "jabatanAsistenLapangan";
    imageKey: TtdImageFieldKey;
    personField:
      | "namaKepala"
      | "namaAhliGizi"
      | "namaAkuntan"
      | "ketuaYayasan"
      | "namaChef"
      | "namaAsistenLapangan";
    prefixLabel: string;
    label: string;
    personName: string;
    placeholder: string;
    namePlaceholder: string;
  }> = [
    {
      signerKey: "kepala",
      flagKey: "showKepala",
      roleKey: "jabatanKepala",
      imageKey: "ttdImageKepala",
      personField: "namaKepala",
      prefixLabel: "Mengetahui,",
      label: "Kepala SPPG",
      personName: profile.namaKepala,
      placeholder: "Kepala Satuan Pelayanan Pemenuhan Gizi",
      namePlaceholder: "Nama Kepala SPPG",
    },
    {
      signerKey: "ahliGizi",
      flagKey: "showAhliGizi",
      roleKey: "jabatanAhliGizi",
      imageKey: "ttdImageAhliGizi",
      personField: "namaAhliGizi",
      prefixLabel: "Disusun oleh,",
      label: "Ahli Gizi / SPPI",
      personName: profile.namaAhliGizi,
      placeholder: "Pengawas Gizi / Ahli Gizi",
      namePlaceholder: "Nama Ahli Gizi / SPPI",
    },
    {
      signerKey: "akuntan",
      flagKey: "showAkuntan",
      roleKey: "jabatanAkuntan",
      imageKey: "ttdImageAkuntan",
      personField: "namaAkuntan",
      prefixLabel: "Diperiksa oleh,",
      label: "Akuntan SPPG",
      personName: profile.namaAkuntan,
      placeholder: "Akuntan SPPG",
      namePlaceholder: "Nama Akuntan SPPG",
    },
    {
      signerKey: "yayasan",
      flagKey: "showYayasan",
      roleKey: "jabatanYayasan",
      imageKey: "ttdImageYayasan",
      personField: "ketuaYayasan",
      prefixLabel: "Menyetujui,",
      label: "Ketua Yayasan",
      personName: profile.ketuaYayasan,
      placeholder: "Ketua Yayasan",
      namePlaceholder: "Nama Ketua Yayasan",
    },
    {
      signerKey: "chef",
      flagKey: "showChef",
      roleKey: "jabatanChef",
      imageKey: "ttdImageChef",
      personField: "namaChef",
      prefixLabel: "Disiapkan oleh,",
      label: "Juru Masak / Chef",
      personName: profile.namaChef || "",
      placeholder: "Juru Masak / Chef",
      namePlaceholder: "Nama Juru Masak / Chef",
    },
    {
      signerKey: "asistenLapangan",
      flagKey: "showAsistenLapangan",
      roleKey: "jabatanAsistenLapangan",
      imageKey: "ttdImageAsistenLapangan",
      personField: "namaAsistenLapangan",
      prefixLabel: "Dilaksanakan oleh,",
      label: "Asisten Lapangan",
      personName: profile.namaAsistenLapangan || "",
      placeholder: "Asisten Lapangan",
      namePlaceholder: "Nama Asisten Lapangan",
    },
  ];

  return (
    <div id="sppg-profile-container" className="space-y-6 font-sans">
      {/* Guided First-Login Onboarding Step 1 Banner */}
      {isOnboardingStep && (
        <div
          id="sppg-onboarding-banner"
          className="bg-gradient-to-r from-indigo-700 via-blue-700 to-emerald-700 rounded-2xl p-5 text-white shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4 no-print"
        >
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-wider text-indigo-100">
              <span>Langkah 1 dari 2 · Pengaturan Awal Akun SPPG</span>
              <span>·</span>
              <span className="font-mono">
                {filledFieldCount}/{REQUIRED_SPPG_FIELDS.length} Kolom Terisi
              </span>
            </div>
            <h2 className="text-lg font-extrabold tracking-tight">
              Lengkapi Seluruh Profil SPPG Anda Terlebih Dahulu
            </h2>
            <p className="text-xs text-indigo-100 leading-relaxed max-w-2xl">
              Isi seluruh 12 kolom Informasi Lembaga SPPG di bawah ini (ID SPPG, Nama Lembaga, Alamat, Kab/Kota, Provinsi, No. HP, Kepala SPPG, Ahli Gizi, Yayasan, Ketua Yayasan, Akuntan, Tahun Anggaran). Setelah lengkap, klik tombol <strong>Simpan Profil &amp; Lanjut Update PM</strong> untuk langsung diarahkan ke menu Penerima Manfaat.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              id="btn-onboarding-save-sppg-top"
              disabled={isSavingProfile}
              onClick={() => handleSaveAndProceed(true)}
              className={`px-4 py-2.5 rounded-xl text-xs font-extrabold flex items-center gap-2 transition cursor-pointer whitespace-nowrap shadow-sm ${
                isAllProfileFilled
                  ? "bg-emerald-400 hover:bg-emerald-300 text-slate-950"
                  : "bg-white/20 hover:bg-white/30 text-white border border-white/30"
              }`}
            >
              <Save className="w-4 h-4" />
              <span>
                {isSavingProfile
                  ? "Menyimpan..."
                  : isAllProfileFilled
                    ? "Simpan Profil & Lanjut Update PM"
                    : `Lengkapi (${filledFieldCount}/${REQUIRED_SPPG_FIELDS.length})`}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Global Non-blocking Status Banner */}
      {feedbackBanner && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-3 no-print ${
            feedbackBanner.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : feedbackBanner.type === "error"
              ? "bg-rose-50 border-rose-200 text-rose-800"
              : feedbackBanner.type === "info"
              ? "bg-sky-50 border-sky-200 text-sky-800"
              : "bg-amber-50 border-amber-200 text-amber-800"
          }`}
        >
          <div className="flex items-center gap-2">
            {feedbackBanner.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : feedbackBanner.type === "error" ? (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            ) : feedbackBanner.type === "info" ? (
              <RefreshCw className="w-4 h-4 text-sky-600 animate-spin shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            )}
            <span>{feedbackBanner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedbackBanner(null)}
            className="p-1 hover:bg-black/5 rounded-lg transition cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Confirmation Lock Status Banner */}
      <div
        id="sppg-lock-status-banner"
        className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print ${
          isLocked
            ? "bg-emerald-50/90 border-emerald-300 text-emerald-950"
            : "bg-slate-50 border-slate-200 text-slate-800"
        }`}
      >
        <div className="flex items-start gap-3">
          <div
            className={`p-2 rounded-xl shrink-0 ${
              isLocked ? "bg-emerald-600 text-white" : "bg-amber-100 text-amber-700"
            }`}
          >
            {isLocked ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
          </div>
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-extrabold uppercase tracking-wide">
                {isLocked
                  ? "Konfirmasi Profil SPPG & Penerapan KOP/TTD Terkunci"
                  : "Mode Edit Terbuka — Data Belum Dikunci Konfirmasi"}
              </span>
              {isLocked && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-bold">
                  <ShieldCheck className="w-3 h-3" /> Aman dari Perubahan Otomatis
                </span>
              )}
            </div>
            <p className="text-xs opacity-80 leading-relaxed">
              {isLocked
                ? "Seluruh identitas SPPG, logo, KOP Surat, dan pengaturan TTD telah dikunci konfirmasi agar tidak berubah sendiri. Klik Buka Kunci jika ingin melakukan perubahan."
                : "Setelah selesai mengubah profil SPPG, logo, atau KOP Surat, klik Simpan & Kunci Konfirmasi agar seluruh penerapannya tidak berubah sendiri."}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {isLocked ? (
            <button
              type="button"
              id="btn-unlock-sppg-profile"
              disabled={isSavingProfile}
              onClick={handleUnlockProfile}
              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-xs transition cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              <Unlock className="w-3.5 h-3.5" />
              <span>Buka Kunci untuk Mengubah</span>
            </button>
          ) : (
            <button
              type="button"
              id="btn-lock-sppg-profile-top"
              disabled={isSavingProfile}
              onClick={() => handleSaveAndProceed(false, { lockAfterSave: true })}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-xs transition cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>{isSavingProfile ? "Mengunci..." : "Simpan & Kunci Konfirmasi"}</span>
            </button>
          )}
        </div>
      </div>

      <SaveLockStatusBar
        saveSync={saveSync}
        lockInfo={{
          isLocked,
          label: isLocked ? "Profil & KOP Terkunci" : "Mode Edit Terbuka",
        }}
        variant="banner"
        className="no-print"
      />

      {/* 1. INFORMASI LEMBAGA SPPG (OTOMATIS SINKRON KE SEMUA LEMBAR KERJA, IKSS, & FORM SOP) */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs no-print">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-5">
          <div>
            <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
              <Building className="w-5 h-5 text-indigo-600" />
              Informasi Lembaga SPPG
              {isLocked && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                  <Lock className="w-3 h-3" /> Terkunci
                </span>
              )}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Identitas di bawah ini terisi otomatis ke seluruh lembar kerja cetak, Master Menu, Food Cost, Nota Pesanan, Menu IKSS, Form SOP, serta footer ID SPPG dan blok TTD.
            </p>
          </div>
          <span
            className={`text-xs font-bold tabular-nums px-3 py-1 rounded-lg border shrink-0 self-start sm:self-auto ${
              isAllProfileFilled
                ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                : "bg-amber-50 border-amber-200 text-amber-800"
            }`}
          >
            {filledFieldCount}/{REQUIRED_SPPG_FIELDS.length} Data Terisi
          </span>
        </div>

        <fieldset disabled={isLocked} className={isLocked ? "opacity-80" : ""}>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider block">
              ID SPPG
            </label>
            <input
              id="input-id-sppg"
              type="text"
              value={profile.idSPPG || ""}
              onChange={(e) => handleChange("idSPPG", e.target.value)}
              className={`w-full px-3.5 py-2.5 border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-800 font-semibold tabular-nums placeholder:text-slate-400 ${
                isFieldMissing("idSPPG") ? "border-amber-400 bg-amber-50/50 ring-1 ring-amber-300" : "border-slate-200"
              }`}
              placeholder="Contoh: AT9ENIQ6"
            />
          </div>

          <div className="space-y-1.5 lg:col-span-2">
            <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider block">
              Nama Lembaga / SPPG
            </label>
            <input
              id="input-nama-lembaga"
              type="text"
              value={profile.namaLembaga}
              onChange={(e) => handleChange("namaLembaga", e.target.value)}
              className={`w-full px-3.5 py-2.5 border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-800 font-medium placeholder:text-slate-400 ${
                isFieldMissing("namaLembaga") ? "border-amber-400 bg-amber-50/50 ring-1 ring-amber-300" : "border-slate-200"
              }`}
              placeholder="SPPG Muna Barat Sawerigadi Ondoke"
            />
          </div>

          <div className="space-y-1.5 md:col-span-2 lg:col-span-3">
            <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider block">
              Alamat Lengkap
            </label>
            <input
              id="input-alamat"
              type="text"
              value={profile.alamat}
              onChange={(e) => handleChange("alamat", e.target.value)}
              className={`w-full px-3.5 py-2.5 border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-800 font-medium placeholder:text-slate-400 ${
                isFieldMissing("alamat") ? "border-amber-400 bg-amber-50/50 ring-1 ring-amber-300" : "border-slate-200"
              }`}
              placeholder="Jl. Poros Sawerigadi No. 12, Ondoke, Muna Barat, Sulawesi Tenggara"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider block">
              Kabupaten / Kota
            </label>
            <input
              id="input-kab-kota"
              type="text"
              value={profile.kabKota || ""}
              onChange={(e) => handleChange("kabKota", e.target.value)}
              className={`w-full px-3.5 py-2.5 border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-800 font-medium placeholder:text-slate-400 ${
                isFieldMissing("kabKota") ? "border-amber-400 bg-amber-50/50 ring-1 ring-amber-300" : "border-slate-200"
              }`}
              placeholder="Contoh: MUNA BARAT"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider block">
              Provinsi
            </label>
            <input
              id="input-provinsi"
              type="text"
              value={profile.provinsi || ""}
              onChange={(e) => handleChange("provinsi", e.target.value)}
              className={`w-full px-3.5 py-2.5 border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-800 font-medium placeholder:text-slate-400 ${
                isFieldMissing("provinsi") ? "border-amber-400 bg-amber-50/50 ring-1 ring-amber-300" : "border-slate-200"
              }`}
              placeholder="Contoh: SULAWESI TENGGARA"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider block">
              Nomor Handphone (SPPI / AG)
            </label>
            <input
              id="input-no-hp-sppi"
              type="text"
              value={profile.noHpSPPI || ""}
              onChange={(e) => handleChange("noHpSPPI", e.target.value)}
              className={`w-full px-3.5 py-2.5 border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-800 font-medium placeholder:text-slate-400 tabular-nums ${
                isFieldMissing("noHpSPPI") ? "border-amber-400 bg-amber-50/50 ring-1 ring-amber-300" : "border-slate-200"
              }`}
              placeholder="Contoh: 082271095251"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider block">
              Nama Kepala SPPG
            </label>
            <input
              id="input-kepala"
              type="text"
              value={profile.namaKepala}
              onChange={(e) => handleChange("namaKepala", e.target.value)}
              className={`w-full px-3.5 py-2.5 border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-800 font-medium placeholder:text-slate-400 ${
                isFieldMissing("namaKepala") ? "border-amber-400 bg-amber-50/50 ring-1 ring-amber-300" : "border-slate-200 bg-slate-50/60"
              }`}
              placeholder="JABARNUR SALIM, S. H."
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider block">
              Nama Ahli Gizi / SPPI
            </label>
            <input
              id="input-ahli-gizi"
              type="text"
              value={profile.namaAhliGizi}
              onChange={(e) => handleChange("namaAhliGizi", e.target.value)}
              className={`w-full px-3.5 py-2.5 border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-800 font-medium placeholder:text-slate-400 ${
                isFieldMissing("namaAhliGizi") ? "border-amber-400 bg-amber-50/50 ring-1 ring-amber-300" : "border-slate-200 bg-slate-50/60"
              }`}
              placeholder="LA ODE MUHAMMAD SUKRI YUSUF, S.Tr.Gz"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider block">
              Nama Yayasan
            </label>
            <input
              id="input-yayasan"
              type="text"
              value={profile.namaYayasan}
              onChange={(e) => handleChange("namaYayasan", e.target.value)}
              className={`w-full px-3.5 py-2.5 border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-800 font-medium placeholder:text-slate-400 ${
                isFieldMissing("namaYayasan") ? "border-amber-400 bg-amber-50/50 ring-1 ring-amber-300" : "border-slate-200 bg-slate-50/60"
              }`}
              placeholder="LAWOROKU"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider block">
              Ketua Yayasan
            </label>
            <input
              id="input-ketua-yayasan"
              type="text"
              value={profile.ketuaYayasan}
              onChange={(e) => handleChange("ketuaYayasan", e.target.value)}
              className={`w-full px-3.5 py-2.5 border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-800 font-medium placeholder:text-slate-400 ${
                isFieldMissing("ketuaYayasan") ? "border-amber-400 bg-amber-50/50 ring-1 ring-amber-300" : "border-slate-200 bg-slate-50/60"
              }`}
              placeholder="ALI SAMDIN"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider block">
              Nama Akuntan
            </label>
            <input
              id="input-nama-akuntan"
              type="text"
              value={profile.namaAkuntan}
              onChange={(e) => handleChange("namaAkuntan", e.target.value)}
              className={`w-full px-3.5 py-2.5 border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-800 font-medium placeholder:text-slate-400 ${
                isFieldMissing("namaAkuntan") ? "border-amber-400 bg-amber-50/50 ring-1 ring-amber-300" : "border-slate-200 bg-slate-50/60"
              }`}
              placeholder="NUR ANISSA SA'BAN RINDO, S.Ak"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider block">
              Nama Juru Masak / Chef
            </label>
            <input
              id="input-nama-chef"
              type="text"
              value={profile.namaChef || ""}
              onChange={(e) => handleChange("namaChef", e.target.value)}
              className="w-full px-3.5 py-2.5 border border-slate-200 bg-slate-50/60 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-800 font-medium placeholder:text-slate-400"
              placeholder="Contoh: LA ODE RAHMAT (Juru Masak / Chef)"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider block">
              Nama Asisten Lapangan
            </label>
            <input
              id="input-asisten-lapangan"
              type="text"
              value={profile.namaAsistenLapangan || ""}
              onChange={(e) => handleChange("namaAsistenLapangan", e.target.value)}
              className="w-full px-3.5 py-2.5 border border-slate-200 bg-slate-50/60 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-800 font-medium placeholder:text-slate-400"
              placeholder="Contoh: WA ODE SITI AMINAH (Asisten Lapangan)"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider block">
              Tahun Anggaran
            </label>
            <input
              id="input-tahun-anggaran"
              type="text"
              value={profile.tahunAnggaran}
              onChange={(e) => handleChange("tahunAnggaran", e.target.value)}
              className={`w-full px-3.5 py-2.5 border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-800 font-medium placeholder:text-slate-400 tabular-nums ${
                isFieldMissing("tahunAnggaran")
                  ? "border-amber-400 bg-amber-50/50 ring-1 ring-amber-300"
                  : "border-slate-200"
              }`}
              placeholder="2026"
            />
          </div>
        </div>

        </fieldset>

        {/* Save & Lock Confirmation Action Bar right below Informasi Lembaga SPPG */}
        <div className="mt-6 pt-5 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-slate-600">
            {isLocked ? (
              <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                <Lock className="w-4 h-4 text-emerald-600 shrink-0" />
                Profil SPPG &amp; KOP/TTD terkunci konfirmasi. Klik Buka Kunci untuk mengubah.
              </span>
            ) : isAllProfileFilled ? (
              <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                Semua 12 kolom Profil SPPG sudah lengkap dan siap disimpan &amp; dikunci konfirmasi.
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 font-medium text-amber-700">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                Masih ada <strong>{missingFields.length}</strong> kolom Profil SPPG yang belum diisi.
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isLocked ? (
              <button
                type="button"
                id="btn-unlock-sppg-profile-bottom"
                disabled={isSavingProfile}
                onClick={handleUnlockProfile}
                className="px-5 py-2.5 rounded-xl text-xs font-extrabold bg-amber-500 hover:bg-amber-600 text-white flex items-center gap-2 transition cursor-pointer whitespace-nowrap shadow-xs disabled:opacity-60"
              >
                <Unlock className="w-4 h-4" />
                <span>Buka Kunci untuk Mengubah</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  id="btn-save-lock-sppg-profile"
                  disabled={isSavingProfile}
                  onClick={() => handleSaveAndProceed(Boolean(isOnboardingStep), { lockAfterSave: true })}
                  className={`px-5 py-2.5 rounded-xl text-xs font-extrabold flex items-center gap-2 transition cursor-pointer whitespace-nowrap shadow-xs ${
                    isAllProfileFilled
                      ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                      : "bg-indigo-600 hover:bg-indigo-700 text-white"
                  }`}
                >
                  <Lock className="w-4 h-4" />
                  <span>
                    {isSavingProfile
                      ? "Menyimpan..."
                      : isOnboardingStep
                        ? "Simpan, Kunci & Lanjut Update PM"
                        : "Simpan & Kunci Konfirmasi"}
                  </span>
                  {isOnboardingStep && <ArrowRight className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  id="btn-save-sppg-profile"
                  disabled={isSavingProfile}
                  onClick={() => handleSaveAndProceed(false, { lockAfterSave: false })}
                  className="px-4 py-2.5 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-800 flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Simpan Sementara</span>
                </button>
              </>
            )}
            {!isOnboardingStep && onSaveProfile && !isLocked && (
              <button
                type="button"
                disabled={isSavingProfile}
                onClick={() => handleSaveAndProceed(true, { lockAfterSave: true })}
                className="px-4 py-2.5 rounded-xl text-xs font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
              >
                <span>Kunci &amp; Buka Penerima Manfaat</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 2. KONFIGURASI TERPUSAT KOP SURAT, LOGO, TTD & ID SPPG */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-5 no-print">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <h3 className="text-base sm:text-lg font-bold text-slate-900">
              Konfigurasi KOP Surat, Tanda Tangan (TTD) &amp; ID SPPG Terpusat
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              Atur Logo, 4 baris KOP Surat, pejabat TTD, gambar TTD digital, dan footer ID SPPG untuk diterapkan otomatis ke seluruh lembar kerja cetak.
            </p>
          </div>

          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl shrink-0 self-start md:self-auto">
            <button
              type="button"
              onClick={() => setKopSubSection("kop")}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                kopSubSection === "kop"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Logo &amp; Teks KOP Surat
            </button>
            <button
              type="button"
              onClick={() => setKopSubSection("ttd")}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5 ${
                kopSubSection === "ttd"
                  ? "bg-white text-indigo-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <PenTool className="w-3.5 h-3.5" />
              TTD &amp; ID SPPG Lembar Kerja
            </button>
          </div>
        </div>

        <fieldset disabled={isLocked} className={isLocked ? "opacity-80 space-y-5" : "space-y-5"}>
        {kopSubSection === "kop" ? (
          <div className="space-y-5">
            {/* Side-by-Side Logo Controls */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Logo Kiri */}
              <div className="p-4 sm:p-5 rounded-xl border border-slate-200 bg-white space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">Logo Kiri (Utama BGN)</h4>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Khusus KOP dokumen cetak; tidak mengubah logo header aplikasi
                    </p>
                  </div>
                  <span className="text-xs font-bold text-slate-600 tabular-nums shrink-0">
                    {previewLeftPx}px
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-4">
                  <div className="w-20 h-20 rounded-xl border border-dashed border-slate-300 bg-slate-50/50 flex items-center justify-center p-1.5 shrink-0 overflow-hidden">
                    {leftLogo ? (
                      <img
                        src={leftLogo}
                        alt="Logo Kiri"
                        className="max-w-full max-h-full object-contain"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <span className="text-[11px] font-bold text-slate-400 tracking-wider">KIRI</span>
                    )}
                  </div>

                  <div className="flex-1 min-w-[200px] space-y-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-emerald-500 bg-emerald-50/40 hover:bg-emerald-50 text-emerald-800 text-xs font-bold transition cursor-pointer whitespace-nowrap">
                        <ImagePlus className="w-4 h-4 text-emerald-600" />
                        <span>Unggah Logo Kiri</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => handleLogoFileChange(e, "left")}
                          className="hidden"
                        />
                      </label>

                      <button
                        type="button"
                        onClick={() => setShowLeftWidthSlider((v) => !v)}
                        className="px-2.5 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600 text-xs font-semibold transition cursor-pointer inline-flex items-center gap-1 whitespace-nowrap"
                        title="Atur lebar logo kiri"
                      >
                        <Sliders className="w-3.5 h-3.5" />
                        <span>Lebar</span>
                      </button>

                      {leftLogo && (
                        <button
                          type="button"
                          onClick={() => setCropLogoTarget("left")}
                          className="px-2.5 py-2 rounded-xl border border-slate-200 hover:bg-emerald-50 hover:border-emerald-300 text-slate-700 hover:text-emerald-800 text-xs font-semibold transition cursor-pointer inline-flex items-center gap-1 whitespace-nowrap"
                          title="Potong & perbesar logo kiri"
                        >
                          <Crop className="w-3.5 h-3.5" />
                          <span>Potong</span>
                        </button>
                      )}

                      {setLeftLogo && leftLogo && (
                        <button
                          type="button"
                          onClick={() => {
                            setLeftLogo("");
                            updateKopConfig({ leftLogoWidth: 56 });
                          }}
                          className="px-2.5 py-2 rounded-xl text-slate-500 hover:text-rose-600 hover:bg-rose-50 text-xs font-semibold transition cursor-pointer inline-flex items-center gap-1 whitespace-nowrap"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Hapus</span>
                        </button>
                      )}
                    </div>

                    {showLeftWidthSlider && (
                      <div className="flex items-center gap-3 pt-1">
                        <span className="text-[11px] font-semibold text-slate-500 tabular-nums">32px</span>
                        <input
                          type="range"
                          min={32}
                          max={120}
                          step={2}
                          value={previewLeftPx}
                          onChange={(e) =>
                            updateKopConfig({ leftLogoWidth: Number(e.target.value) })
                          }
                          className="flex-1 accent-emerald-600 cursor-pointer"
                        />
                        <span className="text-[11px] font-semibold text-slate-500 tabular-nums">120px</span>
                      </div>
                    )}

                    <label className="inline-flex items-center gap-2 text-xs text-slate-700 font-medium cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={kopConfig.linkLeftLogo}
                        onChange={(e) => updateKopConfig({ linkLeftLogo: e.target.checked })}
                        className="w-4 h-4 rounded border-slate-300 accent-emerald-600 cursor-pointer"
                      />
                      <Link2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>Hubungkan otomatis ke dokumen terpilih</span>
                    </label>
                  </div>
                </div>
              </div>

              {/* Logo Kanan */}
              <div className="p-4 sm:p-5 rounded-xl border border-slate-200 bg-white space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">Logo Kanan (SPPG / Daerah)</h4>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Opsional di sisi kanan kop dokumen pilihan
                    </p>
                  </div>
                  <span className="text-xs font-bold text-slate-600 tabular-nums shrink-0">
                    {previewRightPx}px
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-4">
                  <div className="w-20 h-20 rounded-xl border border-dashed border-slate-300 bg-slate-50/50 flex items-center justify-center p-1.5 shrink-0 overflow-hidden">
                    {rightLogo ? (
                      <img
                        src={rightLogo}
                        alt="Logo Kanan"
                        className="max-w-full max-h-full object-contain"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <span className="text-[11px] font-bold text-slate-400 tracking-wider">KANAN</span>
                    )}
                  </div>

                  <div className="flex-1 min-w-[200px] space-y-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold transition cursor-pointer whitespace-nowrap">
                        <ImagePlus className="w-4 h-4 text-emerald-600" />
                        <span>Unggah Logo Kanan</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => handleLogoFileChange(e, "right")}
                          className="hidden"
                        />
                      </label>

                      <button
                        type="button"
                        onClick={() => setShowRightWidthSlider((v) => !v)}
                        className="px-2.5 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600 text-xs font-semibold transition cursor-pointer inline-flex items-center gap-1 whitespace-nowrap"
                        title="Atur lebar logo kanan"
                      >
                        <Sliders className="w-3.5 h-3.5" />
                        <span>Lebar</span>
                      </button>

                      {rightLogo && (
                        <button
                          type="button"
                          onClick={() => setCropLogoTarget("right")}
                          className="px-2.5 py-2 rounded-xl border border-slate-200 hover:bg-emerald-50 hover:border-emerald-300 text-slate-700 hover:text-emerald-800 text-xs font-semibold transition cursor-pointer inline-flex items-center gap-1 whitespace-nowrap"
                          title="Potong & perbesar logo kanan"
                        >
                          <Crop className="w-3.5 h-3.5" />
                          <span>Potong</span>
                        </button>
                      )}

                      {rightLogo && setRightLogo && (
                        <button
                          type="button"
                          onClick={() => {
                            setRightLogo("");
                            showToast("success", "Logo Kanan telah dihapus.");
                          }}
                          className="px-2.5 py-2 rounded-xl text-rose-600 hover:bg-rose-50 text-xs font-semibold transition cursor-pointer inline-flex items-center gap-1 whitespace-nowrap"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Hapus</span>
                        </button>
                      )}
                    </div>

                    {showRightWidthSlider && (
                      <div className="flex items-center gap-3 pt-1">
                        <span className="text-[11px] font-semibold text-slate-500 tabular-nums">32px</span>
                        <input
                          type="range"
                          min={32}
                          max={120}
                          step={2}
                          value={previewRightPx}
                          onChange={(e) =>
                            updateKopConfig({ rightLogoWidth: Number(e.target.value) })
                          }
                          className="flex-1 accent-emerald-600 cursor-pointer"
                        />
                        <span className="text-[11px] font-semibold text-slate-500 tabular-nums">120px</span>
                      </div>
                    )}

                    <label className="inline-flex items-center gap-2 text-xs text-slate-700 font-medium cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={kopConfig.linkRightLogo}
                        onChange={(e) => updateKopConfig({ linkRightLogo: e.target.checked })}
                        className="w-4 h-4 rounded border-slate-300 accent-emerald-600 cursor-pointer"
                      />
                      <Link2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>Hubungkan otomatis ke dokumen terpilih</span>
                    </label>
                  </div>
                </div>
              </div>
            </div>

            {/* 4-Line KOP Text Editor */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                  Teks KOP Surat Serentak (4 Baris)
                </span>
                <button
                  type="button"
                  onClick={handleSyncKopFromProfile}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold transition cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Sinkronkan dari Profil SPPG</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={kopLine1}
                  onChange={(e) => setKopLine1 && setKopLine1(e.target.value)}
                  placeholder="BADAN GIZI NASIONAL"
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 bg-slate-50/50 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
                <input
                  type="text"
                  value={kopLine2}
                  onChange={(e) => setKopLine2 && setKopLine2(e.target.value)}
                  placeholder="SATUAN PELAYANAN PEMENUHAN GIZI"
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 bg-slate-50/50 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
                <input
                  type="text"
                  value={kopLine3}
                  onChange={(e) => setKopLine3 && setKopLine3(e.target.value)}
                  placeholder="SPPG MUNA BARAT SAWERIGADI ONDOKE"
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 bg-slate-50/50 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
                <input
                  type="text"
                  value={kopLine4}
                  onChange={(e) => setKopLine4 && setKopLine4(e.target.value)}
                  placeholder="Alamat : Jl. Poros Sawerigadi No. 12, Ondoke, Muna Barat, Sulawesi Tenggara"
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-medium text-slate-700 bg-slate-50/50 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
              </div>
            </div>

            {/* Document Selection Checkboxes + Paper Size */}
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                  Lembar Kerja yang Mengikuti KOP &amp; Logo Serentak
                </span>
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-slate-500 font-semibold flex items-center gap-1">
                    <FileText className="w-3.5 h-3.5" /> Kertas Standar:
                  </span>
                  <button
                    type="button"
                    onClick={() => setPaperSize && setPaperSize("A4")}
                    className={`px-2.5 py-1 rounded-lg font-bold transition cursor-pointer whitespace-nowrap ${
                      paperSize === "A4"
                        ? "bg-indigo-600 text-white"
                        : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    A4
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaperSize && setPaperSize("F4")}
                    className={`px-2.5 py-1 rounded-lg font-bold transition cursor-pointer whitespace-nowrap ${
                      paperSize === "F4"
                        ? "bg-indigo-600 text-white"
                        : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    F4 / Folio
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 pt-0.5">
                {DOC_SYNC_OPTIONS.map((doc) => {
                  const checked = kopConfig.linkedDocs?.[doc.key] !== false;
                  return (
                    <label
                      key={doc.key}
                      className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition select-none whitespace-nowrap ${
                        checked
                          ? "bg-white border-emerald-300 text-emerald-900"
                          : "bg-slate-100/70 border-slate-200 text-slate-500"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleDocSync(doc.key)}
                        className="w-3.5 h-3.5 accent-emerald-600 cursor-pointer"
                      />
                      <span>{doc.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* PRATINJAU KOP SURAT BERSAMA */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <span className="font-bold uppercase tracking-wider">
                  Pratinjau KOP Surat Bersama
                </span>
                <span>
                  Format Cetak Arial · Auto Potret / Lansekap · Tersinkron Cloud
                </span>
              </div>

              <div
                className="rounded-xl border border-slate-900 bg-white px-5 py-4"
                style={{ fontFamily: "Arial, Helvetica, sans-serif" }}
              >
                <div className="flex items-center justify-between gap-4">
                  <div
                    className="flex items-center justify-center shrink-0"
                    style={{
                      width: `${Math.max(
                        previewShowLeft ? previewLeftPx + 8 : 0,
                        previewShowRight ? previewRightPx + 8 : 64
                      )}px`,
                    }}
                  >
                    {previewShowLeft && (
                      <img
                        src={leftLogo}
                        alt="Pratinjau Logo Kiri"
                        style={{ width: `${previewLeftPx}px`, height: `${previewLeftPx}px` }}
                        className="object-contain"
                        referrerPolicy="no-referrer"
                      />
                    )}
                  </div>

                  <div className="flex-1 text-center leading-snug">
                    <p className="text-sm sm:text-base font-bold uppercase text-slate-950 tracking-wide">
                      {kopLine1 || "BADAN GIZI NASIONAL"}
                    </p>
                    <p className="text-xs sm:text-sm font-bold uppercase text-slate-900">
                      {kopLine2 || "SATUAN PELAYANAN PEMENUHAN GIZI"}
                    </p>
                    <p className="text-xs sm:text-sm font-bold uppercase text-slate-950">
                      {kopLine3 || profile.namaLembaga || "SPPG MUNA BARAT SAWERIGADI ONDOKE"}
                    </p>
                    <p className="text-[11px] sm:text-xs italic underline underline-offset-2 text-slate-800 mt-1">
                      {kopLine4 ||
                        `Alamat : ${
                          profile.alamat ||
                          "Jl. Poros Sawerigadi No. 12, Ondoke, Muna Barat, Sulawesi Tenggara"
                        }`}
                    </p>
                  </div>

                  <div
                    className="flex items-center justify-center shrink-0"
                    style={{
                      width: `${Math.max(
                        previewShowLeft ? previewLeftPx + 8 : 0,
                        previewShowRight ? previewRightPx + 8 : 64
                      )}px`,
                    }}
                  >
                    {previewShowRight && (
                      <img
                        src={rightLogo}
                        alt="Pratinjau Logo Kanan"
                        style={{ width: `${previewRightPx}px`, height: `${previewRightPx}px` }}
                        className="object-contain"
                        referrerPolicy="no-referrer"
                      />
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* INTEGRATED TTD & ID SPPG CONFIGURATION INSIDE KOP SURAT PANEL */
          <div className="space-y-5">
            {/* Kota TTD + ID SPPG Footer Toggle */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider block">
                  Kota / Tempat Tanda Tangan
                </label>
                <input
                  type="text"
                  value={ttdConfig.kotaTTD}
                  onChange={(e) => updateTtdConfig({ kotaTTD: e.target.value })}
                  placeholder={profile.kabKota || "Contoh: Muna Barat"}
                  className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-sm text-slate-800 font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
              </div>

              <div className="flex items-end">
                <label className="w-full flex items-start gap-3 p-3 rounded-xl border border-slate-200 bg-slate-50/70 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={ttdConfig.showIdSppgFooter !== false}
                    onChange={(e) =>
                      updateTtdConfig({ showIdSppgFooter: e.target.checked })
                    }
                    className="w-4 h-4 mt-0.5 accent-indigo-600 rounded cursor-pointer shrink-0"
                  />
                  <div className="text-xs leading-snug">
                    <span className="font-bold text-slate-800 block">
                      Tampilkan ID SPPG di Bagian Bawah Setiap Lembar Kerja
                    </span>
                    <span className="text-slate-500 tabular-nums">
                      ID Aktif: {profile.idSPPG?.trim() || "Belum diisi (isi pada Informasi Lembaga di atas)"}
                    </span>
                  </div>
                </label>
              </div>
            </div>

            {/* Upload Processing Option */}
            <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-indigo-50/60 border border-indigo-200/80 text-xs">
              <label className="inline-flex items-center gap-2 font-semibold text-slate-800 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoCleanWhiteBg}
                  onChange={(e) => setAutoCleanWhiteBg(e.target.checked)}
                  className="w-4 h-4 accent-indigo-600 rounded cursor-pointer"
                />
                <span>Hapus latar putih &amp; rapikan margin kosong otomatis saat unggah scan TTD</span>
              </label>
              <span className="text-[11px] text-slate-600">
                Atur tinggi, lebar, skala &amp; posisi di setiap kartu TTD agar rapi di lembar cetak
              </span>
            </div>

            {/* Signers Grid with Optional Digital TTD Upload & Resize Controls */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {signerItems.map((item) => {
                const checked = Boolean(ttdConfig[item.flagKey]);
                const ttdImg = ttdConfig[item.imageKey] || "";
                const dims = resolveTtdDimensions(ttdConfig, item.signerKey);
                const isAdjustOpen =
                  expandedTtdAdjust[item.signerKey] !== undefined
                    ? Boolean(expandedTtdAdjust[item.signerKey])
                    : Boolean(ttdImg);
                return (
                  <div
                    key={item.flagKey}
                    className={`p-4 rounded-xl border transition space-y-3 ${
                      checked
                        ? "bg-white border-indigo-200"
                        : "bg-slate-50/70 border-slate-200/80 opacity-85"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            updateTtdConfig({ [item.flagKey]: e.target.checked })
                          }
                          className="w-4 h-4 accent-indigo-600 rounded cursor-pointer"
                        />
                        <span>{item.label}</span>
                      </label>
                      <span className="text-[11px] font-semibold text-slate-500 truncate max-w-[200px]">
                        {item.personName || "Nama belum diisi"}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 block">
                          Jabatan di Lembar TTD
                        </span>
                        <input
                          type="text"
                          value={ttdConfig[item.roleKey] ?? ""}
                          onChange={(e) =>
                            updateTtdConfig({ [item.roleKey]: e.target.value })
                          }
                          placeholder={item.placeholder}
                          className="w-full px-3 py-1.5 border border-slate-200 rounded-lg text-xs text-slate-800 font-medium bg-slate-50/40 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                        />
                      </div>
                      <div className="space-y-1">
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 block">
                          Nama Pejabat (Identitas SPPG)
                        </span>
                        <input
                          type="text"
                          value={item.personName || ""}
                          onChange={(e) => handleChange(item.personField, e.target.value)}
                          placeholder={item.namePlaceholder}
                          className="w-full px-3 py-1.5 border border-slate-200 rounded-lg text-xs text-slate-800 font-semibold bg-slate-50/40 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                        />
                      </div>
                    </div>

                    {/* Digital Signature Upload + Size Controls */}
                    <div className="pt-2 border-t border-slate-100 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50/50 hover:bg-indigo-50 text-indigo-800 text-[11px] font-bold cursor-pointer whitespace-nowrap">
                            <Upload className="w-3 h-3 text-indigo-600" />
                            <span>{ttdImg ? "Ganti Scan TTD" : "Unggah Scan TTD"}</span>
                            <input
                              type="file"
                              accept="image/*"
                              onChange={(e) =>
                                handleSignatureImageUpload(
                                  e,
                                  item.imageKey,
                                  item.signerKey,
                                  item.label
                                )
                              }
                              className="hidden"
                            />
                          </label>

                          <button
                            type="button"
                            onClick={() =>
                              setSignaturePadTarget({
                                fieldKey: item.imageKey,
                                signerKey: item.signerKey,
                                roleLabel: item.label,
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-[11px] font-bold transition cursor-pointer whitespace-nowrap"
                            title="Gambar tanda tangan langsung di layar"
                          >
                            <PenTool className="w-3 h-3 text-slate-700" />
                            <span>Gambar TTD</span>
                          </button>

                          {ttdImg && (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedTtdAdjust((prev) => ({
                                    ...prev,
                                    [item.signerKey]: !isAdjustOpen,
                                  }))
                                }
                                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition cursor-pointer whitespace-nowrap ${
                                  isAdjustOpen
                                    ? "bg-slate-900 border-slate-900 text-white"
                                    : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                                }`}
                              >
                                <Sliders className="w-3 h-3" />
                                <span>Atur Ukuran</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handleCleanExistingSignatureBg(
                                    item.imageKey,
                                    item.signerKey,
                                    item.label
                                  )
                                }
                                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-emerald-50 hover:border-emerald-300 text-slate-700 hover:text-emerald-800 text-[11px] font-semibold transition cursor-pointer whitespace-nowrap"
                                title="Hapus latar belakang putih & potong ruang kosong di tepi gambar"
                              >
                                <Wand2 className="w-3 h-3" />
                                <span>Rapikan Latar</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => updateTtdConfig({ [item.imageKey]: "" }, { flushNow: true })}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                                title="Hapus gambar TTD"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>

                        {ttdImg && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {isMediaSynced ? (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[10px] font-semibold text-emerald-700">
                                <CheckCircle2 className="w-2.5 h-2.5" />
                                Cloud OK
                              </span>
                            ) : isMediaSyncing ? (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-[10px] font-semibold text-indigo-700">
                                <RefreshCw className="w-2.5 h-2.5 animate-spin" />
                                Sinkron...
                              </span>
                            ) : isMediaLocalOnly ? (
                              <button
                                type="button"
                                onClick={handleRetryMediaSync}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-50 border border-amber-300 text-[10px] font-semibold text-amber-800 hover:bg-amber-100 cursor-pointer"
                                title="Klik untuk mencoba sinkronisasi ulang TTD ke cloud"
                              >
                                <CloudOff className="w-2.5 h-2.5" />
                                Lokal · Coba Ulang
                              </button>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[10px] font-semibold text-emerald-700">
                                <CheckCircle2 className="w-2.5 h-2.5" />
                                Tersimpan
                              </span>
                            )}
                            <span className="text-[10px] font-mono tabular-nums text-slate-500">
                              {dims.height}px · {Math.round(dims.scale * 100)}%
                            </span>
                          </div>
                        )}
                      </div>

                      {ttdImg && isAdjustOpen ? (
                        <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 space-y-3">
                          {/* Live Proportional Preview matching printed signature layout */}
                          <div className="bg-white rounded-lg border border-slate-200 px-3 py-3 text-center text-[11px] leading-snug text-black">
                            <p>{item.prefixLabel}</p>
                            <p className="font-bold">
                              {ttdConfig[item.roleKey] || item.placeholder}
                            </p>
                            <SignatureImagePreview
                              src={ttdImg}
                              alt={`Pratinjau TTD ${item.label}`}
                              dimensions={dims}
                            />
                            <p className="font-bold underline tracking-normal text-slate-950 whitespace-nowrap">
                              {item.personName || "........................................"}
                            </p>
                          </div>

                          {/* Presets */}
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                              Preset Ukuran TTD
                            </span>
                            <div className="flex flex-wrap items-center gap-1">
                              {[
                                { label: "Kecil", h: 48, w: 130, s: 0.9 },
                                { label: "Sedang", h: 64, w: 170, s: 1.0 },
                                { label: "Besar", h: 88, w: 210, s: 1.15 },
                                { label: "Sangat Besar", h: 112, w: 240, s: 1.25 },
                              ].map((preset) => (
                                <button
                                  key={preset.label}
                                  type="button"
                                  onClick={() =>
                                    updateSignerDimensions(item.signerKey, {
                                      height: preset.h,
                                      maxWidth: preset.w,
                                      scale: preset.s,
                                    })
                                  }
                                  className="px-2 py-0.5 rounded-md border border-slate-200 bg-white hover:bg-indigo-50 hover:border-indigo-300 text-[10px] font-semibold text-slate-700 cursor-pointer whitespace-nowrap"
                                >
                                  {preset.label}
                                </button>
                              ))}
                              <button
                                type="button"
                                onClick={() =>
                                  updateSignerDimensions(item.signerKey, {
                                    ...DEFAULT_TTD_DIMENSIONS,
                                  })
                                }
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-[10px] font-semibold text-slate-600 cursor-pointer whitespace-nowrap"
                              >
                                <RotateCcw className="w-2.5 h-2.5" />
                                <span>Reset</span>
                              </button>
                            </div>
                          </div>

                          {/* Precision Sliders */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 text-[11px]">
                            <label className="space-y-1">
                              <div className="flex justify-between text-slate-600 font-semibold">
                                <span>Tinggi TTD</span>
                                <span className="tabular-nums font-mono">{dims.height}px</span>
                              </div>
                              <input
                                type="range"
                                min={32}
                                max={136}
                                step={2}
                                value={dims.height}
                                onChange={(e) =>
                                  updateSignerDimensions(item.signerKey, {
                                    height: Number(e.target.value),
                                  })
                                }
                                className="w-full accent-indigo-600 cursor-pointer"
                              />
                            </label>

                            <label className="space-y-1">
                              <div className="flex justify-between text-slate-600 font-semibold">
                                <span>Lebar Maksimal</span>
                                <span className="tabular-nums font-mono">{dims.maxWidth}px</span>
                              </div>
                              <input
                                type="range"
                                min={80}
                                max={250}
                                step={4}
                                value={dims.maxWidth}
                                onChange={(e) =>
                                  updateSignerDimensions(item.signerKey, {
                                    maxWidth: Number(e.target.value),
                                  })
                                }
                                className="w-full accent-indigo-600 cursor-pointer"
                              />
                            </label>

                            <label className="space-y-1">
                              <div className="flex justify-between text-slate-600 font-semibold">
                                <span>Zoom / Skala</span>
                                <span className="tabular-nums font-mono">
                                  {Math.round(dims.scale * 100)}%
                                </span>
                              </div>
                              <input
                                type="range"
                                min={0.6}
                                max={1.8}
                                step={0.05}
                                value={dims.scale}
                                onChange={(e) =>
                                  updateSignerDimensions(item.signerKey, {
                                    scale: Number(e.target.value),
                                  })
                                }
                                className="w-full accent-indigo-600 cursor-pointer"
                              />
                            </label>

                            <label className="space-y-1">
                              <div className="flex justify-between text-slate-600 font-semibold">
                                <span>Geser Vertikal</span>
                                <span className="tabular-nums font-mono">
                                  {dims.offsetY > 0 ? `+${dims.offsetY}` : dims.offsetY}px
                                </span>
                              </div>
                              <input
                                type="range"
                                min={-14}
                                max={14}
                                step={1}
                                value={dims.offsetY}
                                onChange={(e) =>
                                  updateSignerDimensions(item.signerKey, {
                                    offsetY: Number(e.target.value),
                                  })
                                }
                                className="w-full accent-indigo-600 cursor-pointer"
                              />
                            </label>
                          </div>
                        </div>
                      ) : (
                        <div className="w-28 h-12 rounded-lg border border-dashed border-slate-300 bg-slate-50 flex items-center justify-center overflow-hidden px-2">
                          {ttdImg ? (
                            <img
                              src={ttdImg}
                              alt={`TTD ${item.label}`}
                              className="max-h-full max-w-full object-contain"
                              referrerPolicy="no-referrer"
                            />
                          ) : (
                            <span className="text-[10px] text-slate-400">TTD Basah / Belum diunggah</span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Which Worksheets Receive Auto TTD & ID SPPG */}
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2.5">
              <span className="text-xs font-bold text-slate-700 uppercase tracking-wider block">
                Lembar Kerja yang Menampilkan Blok TTD &amp; ID SPPG Otomatis
              </span>
              <div className="flex flex-wrap gap-2">
                {TTD_DOC_OPTIONS.map((doc) => {
                  const checked = ttdConfig.enabledDocs?.[doc.key] !== false;
                  return (
                    <label
                      key={doc.key}
                      className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition select-none whitespace-nowrap ${
                        checked
                          ? "bg-white border-indigo-300 text-indigo-900"
                          : "bg-slate-100/70 border-slate-200 text-slate-500"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleTtdDoc(doc.key)}
                        className="w-3.5 h-3.5 accent-indigo-600 cursor-pointer"
                      />
                      <span>{doc.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>
        )}
        </fieldset>
      </div>

      {/* 3. LEMBAR IDENTITAS RESMI PROFIL SPPG + TTD & ID SPPG OTOMATIS (SIAP CETAK) */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3 no-print">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              Lembar Identitas, KOP, TTD &amp; ID SPPG (Profil SPPG)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Tampilan bagian bawah lembar kerja yang terhubung otomatis dengan Profil SPPG, Master Menu, Food Cost, Nota Pesanan, Menu IKSS, Form SOP, dan Arsip Dokumen.
            </p>
          </div>
        </div>

        <div
          id="print-area-profil-sppg"
          className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 text-slate-950"
          style={{ fontFamily: "Arial, Helvetica, sans-serif" }}
        >
          <KopSuratRenderHeader
            kopLine1={kopLine1}
            kopLine2={kopLine2}
            kopLine3={kopLine3}
            kopLine4={kopLine4}
            leftLogo={leftLogo}
            rightLogo={rightLogo}
            kopConfig={kopConfig}
            docKey="profil"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-1.5 text-xs mt-3 mb-2">
            <div className="flex gap-2">
              <span className="w-36 shrink-0 font-semibold text-slate-600">ID SPPG</span>
              <span className="font-bold text-slate-950 tabular-nums">: {profile.idSPPG || "-"}</span>
            </div>
            <div className="flex gap-2">
              <span className="w-36 shrink-0 font-semibold text-slate-600">Tahun Anggaran</span>
              <span className="font-bold text-slate-950 tabular-nums">: {profile.tahunAnggaran || "-"}</span>
            </div>
            <div className="flex gap-2">
              <span className="w-36 shrink-0 font-semibold text-slate-600">Nama Lembaga</span>
              <span className="font-bold text-slate-950">: {profile.namaLembaga || "-"}</span>
            </div>
            <div className="flex gap-2">
              <span className="w-36 shrink-0 font-semibold text-slate-600">Kab/Kota &amp; Provinsi</span>
              <span className="text-slate-900">
                : {[profile.kabKota, profile.provinsi].filter(Boolean).join(", ") || "-"}
              </span>
            </div>
            <div className="flex gap-2">
              <span className="w-36 shrink-0 font-semibold text-slate-600">Kepala SPPG</span>
              <span className="text-slate-900">: {profile.namaKepala || "-"}</span>
            </div>
            <div className="flex gap-2">
              <span className="w-36 shrink-0 font-semibold text-slate-600">Ahli Gizi / SPPI</span>
              <span className="text-slate-900">: {profile.namaAhliGizi || "-"}</span>
            </div>
            <div className="flex gap-2">
              <span className="w-36 shrink-0 font-semibold text-slate-600">Akuntan SPPG</span>
              <span className="text-slate-900">: {profile.namaAkuntan || "-"}</span>
            </div>
            <div className="flex gap-2">
              <span className="w-36 shrink-0 font-semibold text-slate-600">Yayasan / Ketua</span>
              <span className="text-slate-900">
                : {[profile.namaYayasan, profile.ketuaYayasan].filter(Boolean).join(" / ") || "-"}
              </span>
            </div>
            <div className="flex gap-2">
              <span className="w-36 shrink-0 font-semibold text-slate-600">Juru Masak / Chef</span>
              <span className="text-slate-900">: {profile.namaChef || "-"}</span>
            </div>
            <div className="flex gap-2">
              <span className="w-36 shrink-0 font-semibold text-slate-600">Asisten Lapangan</span>
              <span className="text-slate-900">: {profile.namaAsistenLapangan || "-"}</span>
            </div>
          </div>

          <AutoSignatureBlock profile={profile} docKey="profil" />
        </div>
      </div>
      <SignaturePadModal
        isOpen={Boolean(signaturePadTarget)}
        roleLabel={signaturePadTarget?.roleLabel || ""}
        onClose={() => setSignaturePadTarget(null)}
        onSave={async (rawDataUrl) => {
          if (!signaturePadTarget) return;
          const target = signaturePadTarget;
          try {
            const processed = await processSignatureSource(rawDataUrl, {
              removeWhiteBg: false,
              trimMargin: true,
            });
            updateTtdConfig({ [target.fieldKey]: processed }, { flushNow: true });
            setExpandedTtdAdjust((prev) => ({ ...prev, [target.signerKey]: true }));
            showToast(
              "success",
              `TTD ${target.roleLabel} berhasil digambar, dirapikan & langsung disimpan otomatis.`
            );
          } catch (err: any) {
            showToast("warning", err?.message || "Gagal menyimpan gambar TTD.");
          }
        }}
      />

      <ImageCropModal
        isOpen={Boolean(cropLogoTarget)}
        imageSrc={cropLogoTarget === "left" ? leftLogo : cropLogoTarget === "right" ? rightLogo : ""}
        title={cropLogoTarget === "left" ? "Potong & Perbesar Logo Kiri" : "Potong & Perbesar Logo Kanan"}
        mode="logo"
        onClose={() => setCropLogoTarget(null)}
        onSave={(croppedUrl) => {
          if (cropLogoTarget === "left" && setLeftLogo) {
            setLeftLogo(croppedUrl);
            showToast("success", "Logo Kiri berhasil dipotong & langsung disimpan otomatis.");
          } else if (cropLogoTarget === "right" && setRightLogo) {
            setRightLogo(croppedUrl);
            showToast("success", "Logo Kanan berhasil dipotong & langsung disimpan otomatis.");
          }
        }}
      />
    </div>
  );
}
