import {
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

export const juknisAkgStandards = pgTable(
  "juknis_akg_standards",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    code: varchar("code", { length: 64 }).notNull(),
    nomorUrut: integer("nomor_urut").notNull(),
    kelompokSasaran: varchar("kelompok_sasaran", { length: 160 }).notNull(),
    distribusi: varchar("distribusi", { length: 80 }).notNull(),
    rujukanAkgPct: varchar("rujukan_akg_pct", { length: 40 }).notNull(),
    energiMin: numeric("energi_min", { precision: 8, scale: 2 }).notNull(),
    energiMax: numeric("energi_max", { precision: 8, scale: 2 }).notNull(),
    proteinMin: numeric("protein_min", { precision: 8, scale: 2 }).notNull(),
    proteinMax: numeric("protein_max", { precision: 8, scale: 2 }).notNull(),
    lemakMin: numeric("lemak_min", { precision: 8, scale: 2 }).notNull(),
    lemakMax: numeric("lemak_max", { precision: 8, scale: 2 }).notNull(),
    karbohidratMin: numeric("karbohidrat_min", { precision: 8, scale: 2 }).notNull(),
    karbohidratMax: numeric("karbohidrat_max", { precision: 8, scale: 2 }).notNull(),
    seratMin: numeric("serat_min", { precision: 8, scale: 2 })
      .notNull()
      .default("0"),
    catatan: text("catatan").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex("uidx_juknis_code").on(t.code),
    index("idx_juknis_nomor").on(t.nomorUrut),
  ]
);

export const tkpiItems = pgTable(
  "tkpi_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    kodeBahan: varchar("kode_bahan", { length: 40 }).notNull(),
    namaBahan: varchar("nama_bahan", { length: 200 }).notNull(),
    kategori: varchar("kategori", { length: 100 }).notNull(),
    bddPct: numeric("bdd_pct", { precision: 6, scale: 2 })
      .notNull()
      .default("100"),
    energiKkal: numeric("energi_kkal", { precision: 10, scale: 2 })
      .notNull()
      .default("0"),
    proteinG: numeric("protein_g", { precision: 10, scale: 2 })
      .notNull()
      .default("0"),
    lemakG: numeric("lemak_g", { precision: 10, scale: 2 })
      .notNull()
      .default("0"),
    karbohidratG: numeric("karbohidrat_g", { precision: 10, scale: 2 })
      .notNull()
      .default("0"),
    seratG: numeric("serat_g", { precision: 10, scale: 2 })
      .notNull()
      .default("0"),
    kalsiumMg: numeric("kalsium_mg", { precision: 10, scale: 2 })
      .notNull()
      .default("0"),
    besiMg: numeric("besi_mg", { precision: 10, scale: 2 })
      .notNull()
      .default("0"),
    hargaDefaultPerKg: numeric("harga_default_per_kg", { precision: 14, scale: 2 })
      .notNull()
      .default("0"),
    sumber: varchar("sumber", { length: 60 }).notNull().default("TKPI 2020"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex("uidx_tkpi_kode_bahan").on(t.kodeBahan),
    index("idx_tkpi_nama_bahan").on(t.namaBahan),
    index("idx_tkpi_kategori").on(t.kategori),
  ]
);
