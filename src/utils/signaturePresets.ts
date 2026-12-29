/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  DEFAULT_SIGNATURE_CONFIG,
  KopDocKey,
  SPPGProfile,
  TtdImageDimensions,
  TtdSignerKey,
} from "../types";
import { getActiveSigners, getSignerByKey, resolveSignatureConfig } from "../components/AutoSignatureBlock";

export type SignatureDocPresetKey =
  | "none"
  | "penerima"
  | "master_menu"
  | "nilai_gizi"
  | "food_cost"
  | "nota_pesanan"
  | "ikss"
  | "sop_organoleptik"
  | "sop_sampel"
  | "sop_chiller"
  | "sop_suhu"
  | "sop_pemorsian"
  | "sop_pendinginan"
  | "custom_profile";

export interface ResolvedSignerColumn {
  key: TtdSignerKey;
  /** Line above prefix (typically `<Kota>, <Tanggal>` or `<Tanggal>`), empty string if none */
  dateTopLine: string;
  /** e.g. "Dibuat Oleh,", "Diperiksa Oleh,", "Mengetahui,", "Disusun oleh," */
  prefix: string;
  /** Secondary line under prefix (e.g. "Petugas Pemeriksaan" for Organoleptik) */
  middleLine?: string;
  /** Role / Jabatan printed bold */
  role: string;
  /** Signer name printed bold & underlined */
  name: string;
  ttdImage?: string;
  dimensions: Required<TtdImageDimensions>;
}

export interface ResolvedPresetSignature {
  align: "none" | "grid" | "right_card";
  cols: ResolvedSignerColumn[];
}

export function mapKopDocKeyToPreset(docKey: KopDocKey): SignatureDocPresetKey {
  switch (docKey) {
    case "penerima":
      return "penerima";
    case "menu":
      return "master_menu";
    case "foodcost":
      return "food_cost";
    case "nota":
      return "nota_pesanan";
    case "ikss":
      return "ikss";
    case "sop":
      return "sop_sampel";
    default:
      return "custom_profile";
  }
}

function pickRoleLabel(
  configured: string | undefined,
  genericDefaults: string[],
  pdfDefault: string
): string {
  const trimmed = (configured || "").trim();
  if (!trimmed) return pdfDefault;
  const lower = trimmed.toLowerCase();
  if (genericDefaults.some((d) => d.toLowerCase() === lower)) {
    return pdfDefault;
  }
  return trimmed;
}

export function formatSignatureDateLine(
  kotaTTD: string | undefined,
  dateText: string,
  includeKota = true
): string {
  const cleanDate = (dateText || "").trim();
  const cleanKota = includeKota ? (kotaTTD || "").trim() : "";
  if (cleanKota && cleanDate) return `${cleanKota}, ${cleanDate}`;
  return cleanDate || cleanKota || "";
}

/**
 * Resolves exact canonical signature columns matching LAPORAN PENGAWAS GIZI.pdf
 * while preserving user profile names, kotaTTD, custom non-generic role titles, and uploaded TTD PNGs.
 */
export function resolvePresetSigners(
  profile: SPPGProfile,
  presetKey: SignatureDocPresetKey,
  dateText?: string,
  options?: {
    subLinesOverride?: string[];
  }
): ResolvedPresetSignature {
  if (presetKey === "none") {
    return { align: "none", cols: [] };
  }

  const cfg = resolveSignatureConfig(profile);
  const effectiveDate =
    (dateText || "").trim() ||
    new Date().toLocaleDateString("id-ID", {
      day: "2-digit",
      month: "long",
      year: "numeric",
    });

  const asist = getSignerByKey(profile, "asistenLapangan");
  const gizi = getSignerByKey(profile, "ahliGizi");
  const chef = getSignerByKey(profile, "chef");
  const akuntan = getSignerByKey(profile, "akuntan");
  const kepala = getSignerByKey(profile, "kepala");

  const roleAsisten = pickRoleLabel(
    cfg.jabatanAsistenLapangan,
    ["Asisten Lapangan"],
    "Asisten Lapangan"
  );
  const roleGizi = pickRoleLabel(
    cfg.jabatanAhliGizi,
    ["Ahli Gizi / SPPI", "Ahli Gizi", "Pengawas Gizi"],
    "Pengawas Gizi"
  );
  const roleChef = pickRoleLabel(
    cfg.jabatanChef,
    ["Juru Masak / Chef", "Cheff/Juru Masak", "Chef / Juru Masak"],
    "Cheff/Juru Masak"
  );
  const roleAkuntan = pickRoleLabel(
    cfg.jabatanAkuntan,
    ["Akuntan SPPG", "Pengawas Keuangan"],
    "Pengawas Keuangan"
  );
  const roleKepalaShort = pickRoleLabel(
    cfg.jabatanKepala,
    [DEFAULT_SIGNATURE_CONFIG.jabatanKepala, "Kepala SPPG"],
    "Kepala SPPG"
  );
  const roleKepalaFull = pickRoleLabel(
    cfg.jabatanKepala,
    [DEFAULT_SIGNATURE_CONFIG.jabatanKepala, "Kepala SPPG"],
    "Kepala Satuan Pelayanan Pemenuhan Gizi"
  );

  // Strip weekday prefix if user passed "Selasa, 01 Desember 2026" or "Selasa, 01 Desember 2026 s/d Kamis, 10 Desember 2026"
  const stripWeekdays = (raw: string): string =>
    raw
      .split(/\s+s\/d\s+/i)
      .map((part) => part.replace(/^[A-Za-zÀ-ÿ']+,\s*/, "").trim())
      .filter(Boolean)
      .join(" s/d ");

  const dateNoDay = stripWeekdays(effectiveDate);
  // Date lines matching PDF: Kota prefix when configured, otherwise clean date
  const dateWithKota = formatSignatureDateLine(
    cfg.kotaTTD,
    cfg.kotaTTD ? dateNoDay || effectiveDate : effectiveDate,
    true
  );
  const organoleptikDateLine = cfg.kotaTTD
    ? formatSignatureDateLine(cfg.kotaTTD, dateNoDay || effectiveDate, true)
    : effectiveDate;

  switch (presetKey) {
    case "penerima":
      return {
        align: "grid",
        cols: [
          {
            key: "asistenLapangan",
            dateTopLine: "",
            prefix: "Dibuat Oleh,",
            role: roleAsisten,
            name: asist.nama,
            ttdImage: asist.ttdImage,
            dimensions: asist.dimensions,
          },
          {
            key: "ahliGizi",
            dateTopLine: "",
            prefix: "Diperiksa Oleh,",
            role: roleGizi,
            name: gizi.nama,
            ttdImage: gizi.ttdImage,
            dimensions: gizi.dimensions,
          },
          {
            key: "kepala",
            dateTopLine: "",
            prefix: "Mengetahui,",
            role: roleKepalaShort,
            name: kepala.nama,
            ttdImage: kepala.ttdImage,
            dimensions: kepala.dimensions,
          },
        ],
      };

    case "master_menu":
      return {
        align: "grid",
        cols: [
          {
            key: "chef",
            dateTopLine: "",
            prefix: "Dibuat Oleh,",
            role: roleChef,
            name: chef.nama,
            ttdImage: chef.ttdImage,
            dimensions: chef.dimensions,
          },
          {
            key: "ahliGizi",
            dateTopLine: "",
            prefix: "Diperiksa Oleh,",
            role: roleGizi,
            name: gizi.nama,
            ttdImage: gizi.ttdImage,
            dimensions: gizi.dimensions,
          },
          {
            key: "kepala",
            dateTopLine: "",
            prefix: "Mengetahui,",
            role: roleKepalaShort,
            name: kepala.nama,
            ttdImage: kepala.ttdImage,
            dimensions: kepala.dimensions,
          },
        ],
      };

    case "nilai_gizi":
    case "ikss":
      return {
        align: "grid",
        cols: [
          {
            key: "ahliGizi",
            dateTopLine: "",
            prefix: "Dibuat Oleh,",
            role: roleGizi,
            name: gizi.nama,
            ttdImage: gizi.ttdImage,
            dimensions: gizi.dimensions,
          },
          {
            key: "kepala",
            dateTopLine: dateWithKota,
            prefix: "Mengetahui,",
            role: roleKepalaFull,
            name: kepala.nama,
            ttdImage: kepala.ttdImage,
            dimensions: kepala.dimensions,
          },
        ],
      };

    case "food_cost":
      return {
        align: "grid",
        cols: [
          {
            key: "ahliGizi",
            dateTopLine: "",
            prefix: "Dibuat Oleh,",
            role: roleGizi,
            name: gizi.nama,
            ttdImage: gizi.ttdImage,
            dimensions: gizi.dimensions,
          },
          {
            key: "akuntan",
            dateTopLine: "",
            prefix: "Diperiksa Oleh,",
            role: roleAkuntan,
            name: akuntan.nama,
            ttdImage: akuntan.ttdImage,
            dimensions: akuntan.dimensions,
          },
          {
            key: "kepala",
            dateTopLine: dateWithKota,
            prefix: "Mengetahui,",
            role: roleKepalaFull,
            name: kepala.nama,
            ttdImage: kepala.ttdImage,
            dimensions: kepala.dimensions,
          },
        ],
      };

    case "nota_pesanan":
      return {
        align: "grid",
        cols: [
          {
            key: "ahliGizi",
            dateTopLine: "",
            prefix: "Dibuat Oleh,",
            role: roleGizi,
            name: gizi.nama,
            ttdImage: gizi.ttdImage,
            dimensions: gizi.dimensions,
          },
          {
            key: "akuntan",
            dateTopLine: dateWithKota,
            prefix: "Diperiksa Oleh,",
            role: roleAkuntan,
            name: akuntan.nama,
            ttdImage: akuntan.ttdImage,
            dimensions: akuntan.dimensions,
          },
        ],
      };

    case "sop_organoleptik":
      return {
        align: "right_card",
        cols: [
          {
            key: "ahliGizi",
            dateTopLine: organoleptikDateLine,
            prefix: "Mengetahui",
            middleLine: "Petugas Pemeriksaan",
            role: roleGizi,
            name: gizi.nama,
            ttdImage: gizi.ttdImage,
            dimensions: gizi.dimensions,
          },
        ],
      };

    case "sop_sampel":
      return {
        align: "grid",
        cols: [
          {
            key: "asistenLapangan",
            dateTopLine: "",
            prefix: "Dibuat Oleh,",
            role: roleAsisten,
            name: asist.nama,
            ttdImage: asist.ttdImage,
            dimensions: asist.dimensions,
          },
          {
            key: "ahliGizi",
            dateTopLine: "",
            prefix: "Diperiksa Oleh,",
            role: roleGizi,
            name: gizi.nama,
            ttdImage: gizi.ttdImage,
            dimensions: gizi.dimensions,
          },
          {
            key: "kepala",
            dateTopLine: "",
            prefix: "Mengetahui,",
            role: roleKepalaShort,
            name: kepala.nama,
            ttdImage: kepala.ttdImage,
            dimensions: kepala.dimensions,
          },
        ],
      };

    case "sop_chiller":
      return {
        align: "right_card",
        cols: [
          {
            key: "ahliGizi",
            dateTopLine: "",
            prefix: "Disusun oleh,",
            role: roleGizi,
            name: gizi.nama,
            ttdImage: gizi.ttdImage,
            dimensions: gizi.dimensions,
          },
        ],
      };

    case "sop_suhu":
      return {
        align: "right_card",
        cols: [
          {
            key: "ahliGizi",
            dateTopLine: "",
            prefix: options?.subLinesOverride?.[0] || "",
            role: roleGizi,
            name: gizi.nama,
            ttdImage: gizi.ttdImage,
            dimensions: gizi.dimensions,
          },
        ],
      };

    case "sop_pemorsian":
      return {
        align: "right_card",
        cols: [
          {
            key: "ahliGizi",
            dateTopLine: "",
            prefix: "Yang Memeriksa,",
            role: "Pengawas Gizi",
            name: gizi.nama,
            ttdImage: gizi.ttdImage,
            dimensions: gizi.dimensions,
          },
        ],
      };

    case "sop_pendinginan":
      return {
        align: "grid",
        cols: [
          {
            key: "chef",
            dateTopLine: "",
            prefix: "Dibuat Oleh,",
            role: "Juru Masak",
            name: chef.nama,
            ttdImage: chef.ttdImage,
            dimensions: chef.dimensions,
          },
          {
            key: "ahliGizi",
            dateTopLine: "",
            prefix: "Diperiksa Oleh,",
            role: "Ahli Gizi",
            name: gizi.nama,
            ttdImage: gizi.ttdImage,
            dimensions: gizi.dimensions,
          },
          {
            key: "kepala",
            dateTopLine: dateWithKota,
            prefix: "Mengetahui,",
            role: "Kepala SPPG / Verifikator",
            name: kepala.nama,
            ttdImage: kepala.ttdImage,
            dimensions: kepala.dimensions,
          },
        ],
      };

    case "custom_profile":
    default: {
      const signers = getActiveSigners(profile);
      if (signers.length === 0) return { align: "none", cols: [] };
      return {
        align: "grid",
        cols: signers.map((s, idx) => ({
          key: s.key,
          dateTopLine: idx === signers.length - 1 ? dateWithKota : "",
          prefix: s.prefix,
          role: s.jabatan,
          name: s.nama,
          ttdImage: s.ttdImage,
          dimensions: s.dimensions,
        })),
      };
    }
  }
}
