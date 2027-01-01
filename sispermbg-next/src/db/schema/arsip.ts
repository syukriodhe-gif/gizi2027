import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import { sppgProfiles, users } from "./core";

export const archiveDocSourceEnum = pgEnum("archive_doc_source", [
  "pm",
  "master_menu",
  "nilai_gizi",
  "food_cost",
  "po_bahan",
  "ikss",
  "sop",
  "lainnya",
]);

export const ikssReports = pgTable(
  "ikss_reports",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sppgId: uuid("sppg_id")
      .notNull()
      .references(() => sppgProfiles.id, { onDelete: "cascade" }),
    tanggal: date("tanggal").notNull(),
    hariKe: integer("hari_ke").notNull().default(1),
    sheetTitle: varchar("sheet_title", { length: 180 }).notNull(),
    namaMenu: varchar("nama_menu", { length: 200 }).notNull(),
    jumlahPm: integer("jumlah_pm").notNull().default(0),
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
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [index("idx_ikss_sppg_tanggal").on(t.sppgId, t.tanggal)]
);

export const ikssPhotos = pgTable(
  "ikss_photos",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ikssReportId: uuid("ikss_report_id")
      .notNull()
      .references(() => ikssReports.id, { onDelete: "cascade" }),
    imageUrl: text("image_url").notNull(),
    caption: varchar("caption", { length: 255 }).notNull().default(""),
    posted: boolean("posted").notNull().default(false),
    postedAt: timestamp("posted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [index("idx_ikss_photos_report_id").on(t.ikssReportId)]
);

export const sopRecords = pgTable(
  "sop_records",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sppgId: uuid("sppg_id")
      .notNull()
      .references(() => sppgProfiles.id, { onDelete: "cascade" }),
    tanggal: date("tanggal").notNull(),
    planTitle: varchar("plan_title", { length: 200 }).notNull(),
    organoleptikPemeriksa: varchar("organoleptik_pemeriksa", { length: 160 })
      .notNull()
      .default(""),
    organoleptikKesimpulan: text("organoleptik_kesimpulan").notNull().default(""),
    sampelPetugas: varchar("sampel_petugas", { length: 160 }).notNull().default(""),
    penyimpananKode: varchar("penyimpanan_kode", { length: 80 }).notNull().default(""),
    penyimpananKondisi: varchar("penyimpanan_kondisi", { length: 120 })
      .notNull()
      .default(""),
    suhuMasakPayload: jsonb("suhu_masak_payload")
      .$type<Array<{ namaMakanan: string; suhuC: string }>>()
      .notNull()
      .default([]),
    suhuOmprengPayload: jsonb("suhu_ompreng_payload")
      .$type<Array<{ namaMakanan: string; suhuC: string }>>()
      .notNull()
      .default([]),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [index("idx_sop_sppg_tanggal").on(t.sppgId, t.tanggal)]
);

export const sopOrganoleptikItems = pgTable(
  "sop_organoleptik_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sopRecordId: uuid("sop_record_id")
      .notNull()
      .references(() => sopRecords.id, { onDelete: "cascade" }),
    namaHidangan: varchar("nama_hidangan", { length: 200 }).notNull(),
    rasa: varchar("rasa", { length: 40 }).notNull().default("Baik"),
    warna: varchar("warna", { length: 40 }).notNull().default("Baik"),
    aroma: varchar("aroma", { length: 40 }).notNull().default("Baik"),
    tekstur: varchar("tekstur", { length: 40 }).notNull().default("Baik"),
    waktuUji: varchar("waktu_uji", { length: 40 }).notNull().default(""),
    keterangan: text("keterangan").notNull().default(""),
  },
  (t) => [index("idx_sop_organoleptik_record_id").on(t.sopRecordId)]
);

export const archiveEntries = pgTable(
  "archive_entries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sppgId: uuid("sppg_id")
      .notNull()
      .references(() => sppgProfiles.id, { onDelete: "cascade" }),
    tanggal: date("tanggal").notNull(),
    hariKe: integer("hari_ke").notNull().default(1),
    ringkasan: text("ringkasan").notNull().default(""),
    totalPm: integer("total_pm").notNull().default(0),
    totalFoodCost: numeric("total_food_cost", { precision: 16, scale: 2 })
      .notNull()
      .default("0"),
    totalPo: numeric("total_po", { precision: 16, scale: 2 })
      .notNull()
      .default("0"),
    modulTerisi: jsonb("modul_terisi").$type<string[]>().notNull().default([]),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex("uidx_archive_entries_sppg_tanggal").on(t.sppgId, t.tanggal),
    index("idx_archive_entries_tanggal").on(t.tanggal),
  ]
);

export const archiveDocuments = pgTable(
  "archive_documents",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    archiveEntryId: uuid("archive_entry_id")
      .notNull()
      .references(() => archiveEntries.id, { onDelete: "cascade" }),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    source: archiveDocSourceEnum("source").notNull().default("lainnya"),
    judulDokumen: varchar("judul_dokumen", { length: 220 }).notNull(),
    format: varchar("format", { length: 24 }).notNull().default("snapshot"),
    payload: jsonb("payload")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    fileUrl: text("file_url").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index("idx_archive_docs_entry_id").on(t.archiveEntryId),
    index("idx_archive_docs_source").on(t.source),
  ]
);

export const ikssReportsRelations = relations(ikssReports, ({ one, many }) => ({
  sppg: one(sppgProfiles, {
    fields: [ikssReports.sppgId],
    references: [sppgProfiles.id],
  }),
  photos: many(ikssPhotos),
}));

export const sopRecordsRelations = relations(sopRecords, ({ one, many }) => ({
  sppg: one(sppgProfiles, {
    fields: [sopRecords.sppgId],
    references: [sppgProfiles.id],
  }),
  organoleptikItems: many(sopOrganoleptikItems),
}));

export const archiveEntriesRelations = relations(
  archiveEntries,
  ({ one, many }) => ({
    sppg: one(sppgProfiles, {
      fields: [archiveEntries.sppgId],
      references: [sppgProfiles.id],
    }),
    documents: many(archiveDocuments),
  })
);
