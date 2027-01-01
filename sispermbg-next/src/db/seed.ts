import * as dotenv from "dotenv";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-http";
import { neon } from "@neondatabase/serverless";
import * as schema from "./schema";

dotenv.config({ path: ".env.local" });
dotenv.config();

const INITIAL_SEED_KEY = "initial_master_v1";

const DEFAULT_JUKNIS_STANDARDS = [
  {
    code: "paud_tk_ra",
    nomorUrut: 1,
    kelompokSasaran: "Peserta Didik PAUD / TK / RA",
    distribusi: "Pagi",
    rujukanAkgPct: "20-25%",
    energiMin: "280.00",
    energiMax: "350.00",
    proteinMin: "7.00",
    proteinMax: "10.00",
    lemakMin: "9.00",
    lemakMax: "12.00",
    karbohidratMin: "42.00",
    karbohidratMax: "55.00",
    seratMin: "4.00",
    catatan: "Acuan standar porsi kecil PAUD/TK/RA.",
  },
  {
    code: "sd_kelas_1_3",
    nomorUrut: 2,
    kelompokSasaran: "Siswa SD/MI/SLB Kelas 1-3",
    distribusi: "Pagi",
    rujukanAkgPct: "20-25%",
    energiMin: "330.00",
    energiMax: "413.00",
    proteinMin: "8.00",
    proteinMax: "10.00",
    lemakMin: "11.00",
    lemakMax: "13.80",
    karbohidratMin: "50.00",
    karbohidratMax: "62.50",
    seratMin: "4.50",
    catatan: "Acuan standar porsi kecil SD kelas rendah.",
  },
  {
    code: "sd_kelas_4_6",
    nomorUrut: 3,
    kelompokSasaran: "Siswa SD/MI/SLB Kelas 4-6",
    distribusi: "Siang",
    rujukanAkgPct: "30-35%",
    energiMin: "585.00",
    energiMax: "683.00",
    proteinMin: "15.80",
    proteinMax: "18.40",
    lemakMin: "19.50",
    lemakMax: "22.80",
    karbohidratMin: "87.00",
    karbohidratMax: "101.50",
    seratMin: "6.00",
    catatan: "Acuan standar porsi besar SD kelas tinggi.",
  },
  {
    code: "smp_mts_smplb",
    nomorUrut: 4,
    kelompokSasaran: "Siswa SMP/MTs/SMPLB",
    distribusi: "Siang",
    rujukanAkgPct: "30-35%",
    energiMin: "630.00",
    energiMax: "735.00",
    proteinMin: "18.00",
    proteinMax: "21.00",
    lemakMin: "21.00",
    lemakMax: "24.50",
    karbohidratMin: "90.00",
    karbohidratMax: "108.00",
    seratMin: "6.50",
    catatan: "Acuan standar porsi besar SMP/MTs.",
  },
  {
    code: "sma_smk_ma",
    nomorUrut: 5,
    kelompokSasaran: "Siswa SMA/SMK/MA",
    distribusi: "Siang",
    rujukanAkgPct: "30-35%",
    energiMin: "675.00",
    energiMax: "788.00",
    proteinMin: "20.00",
    proteinMax: "23.50",
    lemakMin: "22.50",
    lemakMax: "26.25",
    karbohidratMin: "97.50",
    karbohidratMax: "113.75",
    seratMin: "7.00",
    catatan: "Acuan standar porsi besar SMA/SMK/MA.",
  },
  {
    code: "ibu_hamil_menyusui",
    nomorUrut: 6,
    kelompokSasaran: "Ibu Hamil & Ibu Menyusui (3B)",
    distribusi: "Siang",
    rujukanAkgPct: "30-35%",
    energiMin: "660.00",
    energiMax: "770.00",
    proteinMin: "21.00",
    proteinMax: "24.50",
    lemakMin: "22.00",
    lemakMax: "25.50",
    karbohidratMin: "94.00",
    karbohidratMax: "110.00",
    seratMin: "7.50",
    catatan: "Acuan tambahan kelompok 3B.",
  },
];

const DEFAULT_TKPI_ITEMS = [
  {
    kodeBahan: "TP001",
    namaBahan: "Beras giling putih",
    kategori: "Serealia",
    bddPct: "100.00",
    energiKkal: "357.00",
    proteinG: "8.40",
    lemakG: "1.70",
    karbohidratG: "77.10",
    seratG: "0.20",
    kalsiumMg: "147.00",
    besiMg: "1.80",
    hargaDefaultPerKg: "15000.00",
  },
  {
    kodeBahan: "TP002",
    namaBahan: "Daging ayam ras segar",
    kategori: "Daging & Unggas",
    bddPct: "58.00",
    energiKkal: "298.00",
    proteinG: "18.20",
    lemakG: "25.00",
    karbohidratG: "0.00",
    seratG: "0.00",
    kalsiumMg: "14.00",
    besiMg: "1.50",
    hargaDefaultPerKg: "38000.00",
  },
  {
    kodeBahan: "TP003",
    namaBahan: "Telur ayam ras segar",
    kategori: "Telur",
    bddPct: "89.00",
    energiKkal: "154.00",
    proteinG: "12.40",
    lemakG: "10.80",
    karbohidratG: "0.70",
    seratG: "0.00",
    kalsiumMg: "86.00",
    besiMg: "3.00",
    hargaDefaultPerKg: "29000.00",
  },
  {
    kodeBahan: "TP004",
    namaBahan: "Tempe kedelai murni",
    kategori: "Kacang-kacangan",
    bddPct: "100.00",
    energiKkal: "201.00",
    proteinG: "20.80",
    lemakG: "8.80",
    karbohidratG: "13.50",
    seratG: "1.40",
    kalsiumMg: "155.00",
    besiMg: "4.00",
    hargaDefaultPerKg: "16000.00",
  },
  {
    kodeBahan: "TP005",
    namaBahan: "Tahu putih segar",
    kategori: "Kacang-kacangan",
    bddPct: "100.00",
    energiKkal: "80.00",
    proteinG: "10.90",
    lemakG: "4.70",
    karbohidratG: "0.80",
    seratG: "0.10",
    kalsiumMg: "223.00",
    besiMg: "3.40",
    hargaDefaultPerKg: "12000.00",
  },
  {
    kodeBahan: "TP006",
    namaBahan: "Wortel segar",
    kategori: "Sayuran",
    bddPct: "80.00",
    energiKkal: "36.00",
    proteinG: "1.00",
    lemakG: "0.60",
    karbohidratG: "7.90",
    seratG: "1.00",
    kalsiumMg: "45.00",
    besiMg: "1.00",
    hargaDefaultPerKg: "14000.00",
  },
  {
    kodeBahan: "TP007",
    namaBahan: "Bayam segar",
    kategori: "Sayuran",
    bddPct: "71.00",
    energiKkal: "16.00",
    proteinG: "0.90",
    lemakG: "0.40",
    karbohidratG: "2.90",
    seratG: "0.70",
    kalsiumMg: "166.00",
    besiMg: "3.50",
    hargaDefaultPerKg: "10000.00",
  },
  {
    kodeBahan: "TP008",
    namaBahan: "Pisang ambon segar",
    kategori: "Buah",
    bddPct: "75.00",
    energiKkal: "108.00",
    proteinG: "1.00",
    lemakG: "0.80",
    karbohidratG: "24.30",
    seratG: "1.90",
    kalsiumMg: "20.00",
    besiMg: "0.20",
    hargaDefaultPerKg: "18000.00",
  },
  {
    kodeBahan: "TP009",
    namaBahan: "Ikan kembung segar",
    kategori: "Ikan & Hasil Laut",
    bddPct: "80.00",
    energiKkal: "125.00",
    proteinG: "21.30",
    lemakG: "3.40",
    karbohidratG: "2.20",
    seratG: "0.00",
    kalsiumMg: "136.00",
    besiMg: "0.80",
    hargaDefaultPerKg: "35000.00",
  },
  {
    kodeBahan: "TP010",
    namaBahan: "Minyak kelapa sawit",
    kategori: "Minyak & Lemak",
    bddPct: "100.00",
    energiKkal: "884.00",
    proteinG: "0.00",
    lemakG: "100.00",
    karbohidratG: "0.00",
    seratG: "0.00",
    kalsiumMg: "0.00",
    besiMg: "0.00",
    hargaDefaultPerKg: "19000.00",
  },
];

export async function runIdempotentSeed(connectionString: string): Promise<{
  skipped: boolean;
  seedKey: string;
}> {
  const sql = neon(connectionString);
  const db = drizzle(sql, { schema });

  const existing = await db
    .select({ id: schema.schemaSeedRuns.id })
    .from(schema.schemaSeedRuns)
    .where(eq(schema.schemaSeedRuns.seedKey, INITIAL_SEED_KEY))
    .limit(1);

  if (existing.length > 0) {
    console.log(`[seed] Dilewati: ${INITIAL_SEED_KEY} sudah pernah dijalankan.`);
    return { skipped: true, seedKey: INITIAL_SEED_KEY };
  }

  await db
    .insert(schema.juknisAkgStandards)
    .values(DEFAULT_JUKNIS_STANDARDS)
    .onConflictDoNothing({ target: schema.juknisAkgStandards.code });

  await db
    .insert(schema.tkpiItems)
    .values(DEFAULT_TKPI_ITEMS)
    .onConflictDoNothing({ target: schema.tkpiItems.kodeBahan });

  const ownerEmail = (process.env.DEFAULT_OWNER_EMAIL || "admin@sppg.local")
    .trim()
    .toLowerCase();
  const sppgName =
    process.env.DEFAULT_SPPG_NAME?.trim() || "SPPG Muna Barat Sawerigadi Ondoke";

  await db
    .insert(schema.users)
    .values({
      email: ownerEmail,
      displayName: "Administrator Utama SPPG",
      role: "ADMIN",
      approvalStatus: "aktif",
      approvedAt: new Date(),
      approvedBy: "system_seed",
      note: "Akun awal dari seed idempoten.",
    })
    .onConflictDoNothing({ target: schema.users.email });

  const [owner] = await db
    .select()
    .from(schema.users)
    .where(eq(schema.users.email, ownerEmail))
    .limit(1);

  if (owner) {
    await db
      .insert(schema.sppgProfiles)
      .values({
        ownerUserId: owner.id,
        idSppg: "SPPG-001",
        namaLembaga: sppgName,
        kabKota: "Muna Barat",
        provinsi: "Sulawesi Tenggara",
        kopConfig: {
          baris1: "BADAN GIZI NASIONAL REPUBLIK INDONESIA",
          baris2: "SATUAN PELAYANAN PEMENUHAN GIZI (SPPG)",
          baris3: sppgName.toUpperCase(),
          baris4: "Muna Barat, Sulawesi Tenggara",
        },
      })
      .onConflictDoNothing({ target: schema.sppgProfiles.ownerUserId });
  }

  await db
    .insert(schema.schemaSeedRuns)
    .values({
      seedKey: INITIAL_SEED_KEY,
      description:
        "Seed awal standar AKG Juknis, katalog dasar TKPI 2020, akun admin & profil SPPG awal.",
    })
    .onConflictDoNothing({ target: schema.schemaSeedRuns.seedKey });

  console.log(`[seed] Berhasil menjalankan ${INITIAL_SEED_KEY}.`);
  return { skipped: false, seedKey: INITIAL_SEED_KEY };
}

const isDirectExecution =
  typeof process !== "undefined" &&
  process.argv[1]?.toLowerCase().endsWith("seed.ts");

if (isDirectExecution) {
  const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL || "";
  if (!url) {
    console.error("[seed] DATABASE_URL_UNPOOLED atau DATABASE_URL belum diatur.");
    process.exit(1);
  }
  runIdempotentSeed(url)
    .then(() => process.exit(0))
    .catch((err) => {
      console.error("[seed] Gagal menjalankan seed:", err);
      process.exit(1);
    });
}
