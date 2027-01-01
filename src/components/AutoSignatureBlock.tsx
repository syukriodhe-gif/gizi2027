/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from "react";
import {
  DEFAULT_SIGNATURE_CONFIG,
  DEFAULT_TTD_DIMENSIONS,
  KopDocKey,
  SPPGProfile,
  SPPGSignatureConfig,
  TtdImageDimensions,
  TtdSignerKey,
} from "../types";
import {
  mapKopDocKeyToPreset,
  resolvePresetSigners,
  SignatureDocPresetKey,
} from "../utils/signaturePresets";

export function resolveSignatureConfig(profile?: SPPGProfile): SPPGSignatureConfig {
  const cfg = profile?.ttdConfig;
  return {
    ...DEFAULT_SIGNATURE_CONFIG,
    ...(cfg || {}),
    showIdSppgFooter: cfg?.showIdSppgFooter ?? true,
    showChef: cfg?.showChef ?? false,
    showAsistenLapangan: cfg?.showAsistenLapangan ?? false,
    jabatanChef: cfg?.jabatanChef || DEFAULT_SIGNATURE_CONFIG.jabatanChef || "Juru Masak / Chef",
    jabatanAsistenLapangan:
      cfg?.jabatanAsistenLapangan ||
      DEFAULT_SIGNATURE_CONFIG.jabatanAsistenLapangan ||
      "Asisten Lapangan",
    kotaTTD: (cfg?.kotaTTD ?? profile?.kabKota ?? "").trim(),
    ttdSizes: {
      ...(DEFAULT_SIGNATURE_CONFIG.ttdSizes || {}),
      ...(cfg?.ttdSizes || {}),
    },
    enabledDocs: {
      ...DEFAULT_SIGNATURE_CONFIG.enabledDocs,
      ...(cfg?.enabledDocs || {}),
    },
  };
}

export function resolveTtdDimensions(
  cfg: SPPGSignatureConfig,
  key: TtdSignerKey
): Required<TtdImageDimensions> {
  const raw = cfg.ttdSizes?.[key] || {};
  const height = Math.min(140, Math.max(32, Number(raw.height) || DEFAULT_TTD_DIMENSIONS.height));
  const maxWidth = Math.min(
    260,
    Math.max(80, Number(raw.maxWidth) || DEFAULT_TTD_DIMENSIONS.maxWidth)
  );
  const scale = Math.min(2, Math.max(0.6, Number(raw.scale) || DEFAULT_TTD_DIMENSIONS.scale));
  const offsetY = Math.min(16, Math.max(-16, Number(raw.offsetY) || 0));
  return { height, maxWidth, scale, offsetY };
}

export interface SignerEntry {
  key: TtdSignerKey;
  prefix: string;
  jabatan: string;
  nama: string;
  ttdImage?: string;
  dimensions: Required<TtdImageDimensions>;
}

export function getSignerByKey(profile: SPPGProfile, key: TtdSignerKey): SignerEntry {
  const cfg = resolveSignatureConfig(profile);
  switch (key) {
    case "yayasan":
      return {
        key: "yayasan",
        prefix: "Menyetujui,",
        jabatan: cfg.jabatanYayasan || "Ketua Yayasan",
        nama: profile.ketuaYayasan || "........................................",
        ttdImage: cfg.ttdImageYayasan || "",
        dimensions: resolveTtdDimensions(cfg, "yayasan"),
      };
    case "akuntan":
      return {
        key: "akuntan",
        prefix: "Diperiksa oleh,",
        jabatan: cfg.jabatanAkuntan || "Akuntan SPPG",
        nama: profile.namaAkuntan || "........................................",
        ttdImage: cfg.ttdImageAkuntan || "",
        dimensions: resolveTtdDimensions(cfg, "akuntan"),
      };
    case "chef":
      return {
        key: "chef",
        prefix: "Disiapkan oleh,",
        jabatan: cfg.jabatanChef || "Juru Masak / Chef",
        nama: profile.namaChef || "........................................",
        ttdImage: cfg.ttdImageChef || "",
        dimensions: resolveTtdDimensions(cfg, "chef"),
      };
    case "asistenLapangan":
      return {
        key: "asistenLapangan",
        prefix: "Dilaksanakan oleh,",
        jabatan: cfg.jabatanAsistenLapangan || "Asisten Lapangan",
        nama: profile.namaAsistenLapangan || "........................................",
        ttdImage: cfg.ttdImageAsistenLapangan || "",
        dimensions: resolveTtdDimensions(cfg, "asistenLapangan"),
      };
    case "kepala":
      return {
        key: "kepala",
        prefix: "Mengetahui,",
        jabatan: cfg.jabatanKepala || "Kepala Satuan Pelayanan Pemenuhan Gizi",
        nama: profile.namaKepala || "........................................",
        ttdImage: cfg.ttdImageKepala || "",
        dimensions: resolveTtdDimensions(cfg, "kepala"),
      };
    case "ahliGizi":
    default:
      return {
        key: "ahliGizi",
        prefix: "Disusun oleh,",
        jabatan: cfg.jabatanAhliGizi || "Pengawas Gizi",
        nama: profile.namaAhliGizi || "........................................",
        ttdImage: cfg.ttdImageAhliGizi || "",
        dimensions: resolveTtdDimensions(cfg, "ahliGizi"),
      };
  }
}

export function getActiveSigners(profile: SPPGProfile): SignerEntry[] {
  const cfg = resolveSignatureConfig(profile);
  const signers: SignerEntry[] = [];

  if (cfg.showYayasan) signers.push(getSignerByKey(profile, "yayasan"));
  if (cfg.showAkuntan) signers.push(getSignerByKey(profile, "akuntan"));
  if (cfg.showChef) signers.push(getSignerByKey(profile, "chef"));
  if (cfg.showAsistenLapangan) signers.push(getSignerByKey(profile, "asistenLapangan"));
  if (cfg.showAhliGizi) {
    signers.push({
      ...getSignerByKey(profile, "ahliGizi"),
      jabatan: cfg.jabatanAhliGizi || "Ahli Gizi / SPPI",
    });
  }
  if (cfg.showKepala) signers.push(getSignerByKey(profile, "kepala"));

  return signers;
}

export function SignatureImagePreview({
  src,
  alt,
  dimensions,
  align = "center",
}: {
  src?: string;
  alt: string;
  dimensions: Required<TtdImageDimensions>;
  align?: "center" | "left";
}) {
  const slotHeight = Math.max(60, Math.round(dimensions.height * Math.max(1, dimensions.scale) + 8));
  return (
    <div
      className={`flex items-center my-0.5 overflow-visible ${
        align === "left" ? "justify-start" : "justify-center"
      }`}
      style={{ minHeight: `${slotHeight}px` }}
    >
      {src ? (
        <img
          src={src}
          alt={alt}
          className="object-contain select-none"
          style={{
            height: `${dimensions.height}px`,
            maxWidth: `${dimensions.maxWidth}px`,
            transform: `translateY(${dimensions.offsetY}px) scale(${dimensions.scale})`,
            transformOrigin: align === "left" ? "left center" : "center center",
          }}
          referrerPolicy="no-referrer"
        />
      ) : null}
    </div>
  );
}

export function IdSppgFooterStrip({
  profile,
  forceShow = false,
  className = "",
}: {
  profile: SPPGProfile;
  forceShow?: boolean;
  className?: string;
}) {
  const cfg = resolveSignatureConfig(profile);
  if (!forceShow && cfg.showIdSppgFooter === false) return null;

  const idSppg = (profile.idSPPG || "").trim();
  const lembaga = (profile.namaLembaga || "").trim();
  const wilayah = [profile.kabKota, profile.provinsi]
    .map((s) => (s || "").trim())
    .filter(Boolean)
    .join(", ");
  const tahun = (profile.tahunAnggaran || "").trim();

  return (
    <div
      className={`mt-5 pt-2 border-t border-slate-300 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[10px] text-slate-700 print:text-black ${className}`}
      style={{ fontFamily: "Arial, Helvetica, sans-serif" }}
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <span className="font-bold text-slate-900 print:text-black tabular-nums">
          ID SPPG: {idSppg || "Belum Diisi"}
        </span>
        {lembaga && (
          <>
            <span aria-hidden="true">·</span>
            <span className="font-semibold">{lembaga}</span>
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
        {wilayah && <span>{wilayah}</span>}
        {wilayah && tahun && <span aria-hidden="true">·</span>}
        {tahun && <span>TA {tahun}</span>}
      </div>
    </div>
  );
}

interface AutoSignatureBlockProps {
  profile: SPPGProfile;
  docKey: KopDocKey;
  presetKey?: SignatureDocPresetKey;
  subLinesOverride?: string[];
  dateText?: string;
  forceShow?: boolean;
  showDigitalTtd?: boolean;
  hideIdSppgFooter?: boolean;
  className?: string;
}

export default function AutoSignatureBlock({
  profile,
  docKey,
  presetKey,
  subLinesOverride,
  dateText,
  forceShow = false,
  showDigitalTtd = true,
  hideIdSppgFooter = false,
  className = "",
}: AutoSignatureBlockProps) {
  const cfg = resolveSignatureConfig(profile);
  const isTtdEnabled = forceShow || cfg.enabledDocs?.[docKey] !== false;
  const showFooter = !hideIdSppgFooter && cfg.showIdSppgFooter !== false;

  const formattedDate =
    dateText ||
    new Date().toLocaleDateString("id-ID", {
      day: "2-digit",
      month: "long",
      year: "numeric",
    });

  const activePreset = presetKey ?? mapKopDocKeyToPreset(docKey);
  const resolved = isTtdEnabled
    ? resolvePresetSigners(profile, activePreset, formattedDate, { subLinesOverride })
    : { align: "none" as const, cols: [] };

  const signers = resolved.cols;
  if (signers.length === 0 && !showFooter) return null;

  const gridColsClass =
    signers.length === 1
      ? "flex justify-end"
      : signers.length === 2
      ? "grid grid-cols-2 gap-8"
      : signers.length === 3
      ? "grid grid-cols-1 sm:grid-cols-3 print:grid-cols-3 gap-4"
      : signers.length === 4
      ? "grid grid-cols-2 sm:grid-cols-4 gap-3"
      : "grid grid-cols-2 sm:grid-cols-3 gap-x-5 gap-y-6";

  const isRightLeftAlign =
    resolved.align === "right_card" &&
    (activePreset === "sop_organoleptik" || activePreset === "sop_suhu");

  return (
    <div
      className={`mt-6 pt-3 print:break-inside-avoid break-inside-avoid text-black ${className}`}
      style={{ fontFamily: "Arial, Helvetica, sans-serif" }}
    >
      {resolved.align === "right_card" && signers.length > 0 && (
        <div className="flex justify-end pr-6">
          {(() => {
            const col = signers[0];
            return (
              <div
                className={`${
                  isRightLeftAlign ? "text-left" : "text-center"
                } text-[11px] leading-snug min-w-[16rem] w-fit max-w-full`}
              >
                {col.dateTopLine && <p>{col.dateTopLine}</p>}
                {activePreset === "sop_suhu" ? (
                  <>
                    <p className="font-bold">{col.role}</p>
                    {col.prefix && <p className="font-bold">{col.prefix}</p>}
                  </>
                ) : (
                  <>
                    {col.prefix && <p className={col.dateTopLine ? "mt-0.5" : ""}>{col.prefix}</p>}
                    {col.middleLine && <p>{col.middleLine}</p>}
                    <p className="font-bold">{col.role}</p>
                  </>
                )}
                <SignatureImagePreview
                  src={showDigitalTtd ? col.ttdImage : ""}
                  alt={`TTD ${col.name}`}
                  dimensions={col.dimensions}
                  align={isRightLeftAlign ? "left" : "center"}
                />
                <p
                  className={`font-bold ${
                    activePreset === "sop_suhu" ? "" : "underline"
                  } tracking-normal text-slate-950 whitespace-nowrap`}
                >
                  {col.name}
                </p>
              </div>
            );
          })()}
        </div>
      )}

      {resolved.align === "grid" && signers.length > 0 && (
        <div className={gridColsClass}>
          {signers.map((col, idx) => {
            const len = (col.name || "").trim().length;
            const colCols = signers.length >= 4 ? 4 : signers.length;
            const nameFontSize =
              colCols <= 1
                ? "11px"
                : colCols === 2
                ? len > 42
                  ? "9.5px"
                  : "11px"
                : colCols === 3
                ? len > 34
                  ? "9px"
                  : len > 26
                  ? "10px"
                  : "11px"
                : len > 30
                ? "8.5px"
                : len > 22
                ? "9.5px"
                : "10.5px";
            return (
              <div
                key={`${col.key}_${idx}`}
                className={`text-center text-[11px] leading-snug ${
                  signers.length === 1 ? "min-w-[18rem] w-fit max-w-full" : "w-full min-w-0"
                }`}
              >
                <p className="min-h-[16px] text-slate-800">
                  {col.dateTopLine || "\u00A0"}
                </p>
                <p className="mt-0.5">{col.prefix}</p>
                <p className="font-bold min-h-[28px] flex items-start justify-center">
                  {col.role}
                </p>
                <SignatureImagePreview
                  src={showDigitalTtd ? col.ttdImage : ""}
                  alt={`TTD ${col.name}`}
                  dimensions={col.dimensions}
                />
                <p
                  className="font-bold underline tracking-normal text-slate-950 whitespace-nowrap"
                  style={{ fontSize: nameFontSize }}
                >
                  {col.name}
                </p>
              </div>
            );
          })}
        </div>
      )}

      {showFooter && <IdSppgFooterStrip profile={profile} />}
    </div>
  );
}
