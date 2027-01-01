import {
  date,
  index,
  integer,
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
import { sppgProfiles } from "./core";
import { juknisAkgStandards, tkpiItems } from "./referensi";

export const porsiTipeEnum = pgEnum("porsi_tipe", [
  "kecil",
  "besar",
  "gabungan",
]);

export const pmDailyLogs = pgTable(
  "pm_daily_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sppgId: uuid("sppg_id")
      .notNull()
      .references(() => sppgProfiles.id, { onDelete: "cascade" }),
    tanggal: date("tanggal").notNull(),
    hariKe: integer("hari_ke").notNull().default(1),
    totalKecil: integer("total_kecil").notNull().default(0),
    totalBesar: integer("total_besar").notNull().default(0),
    totalAlergi: integer("total_alergi").notNull().default(0),
    totalSampel: integer("total_sampel").notNull().default(0),
    totalPm: integer("total_pm").notNull().default(0),
    catatan: text("catatan").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex("uidx_pm_daily_sppg_tanggal").on(t.sppgId, t.tanggal),
    index("idx_pm_daily_tanggal").on(t.tanggal),
  ]
);

export const pmUnits = pgTable(
  "pm_units",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    pmLogId: uuid("pm_log_id")
      .notNull()
      .references(() => pmDailyLogs.id, { onDelete: "cascade" }),
    namaUnit: varchar("nama_unit", { length: 180 }).notNull(),
    tipeUnit: varchar("tipe_unit", { length: 40 }).notNull().default("sekolah"),
    kategoriSasaran: varchar("kategori_sasaran", { length: 120 }).notNull(),
    porsiKecil: integer("porsi_kecil").notNull().default(0),
    porsiBesar: integer("porsi_besar").notNull().default(0),
    alergiKecil: integer("alergi_kecil").notNull().default(0),
    alergiBesar: integer("alergi_besar").notNull().default(0),
    sampel: integer("sampel").notNull().default(0),
    total: integer("total").notNull().default(0),
  },
  (t) => [index("idx_pm_units_log_id").on(t.pmLogId)]
);

export const masterMenus = pgTable(
  "master_menus",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sppgId: uuid("sppg_id")
      .notNull()
      .references(() => sppgProfiles.id, { onDelete: "cascade" }),
    tanggal: date("tanggal").notNull(),
    hariKe: integer("hari_ke").notNull().default(1),
    namaPaketMenu: varchar("nama_paket_menu", { length: 200 }).notNull(),
    siklusLabel: varchar("siklus_label", { length: 80 }).notNull().default(""),
    isLocked: integer("is_locked").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex("uidx_master_menus_sppg_tanggal").on(t.sppgId, t.tanggal),
    index("idx_master_menus_tanggal").on(t.tanggal),
  ]
);

export const menuItems = pgTable(
  "menu_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    masterMenuId: uuid("master_menu_id")
      .notNull()
      .references(() => masterMenus.id, { onDelete: "cascade" }),
    sasaranId: uuid("sasaran_id").references(() => juknisAkgStandards.id, {
      onDelete: "set null",
    }),
    porsiTipe: porsiTipeEnum("porsi_tipe").notNull().default("besar"),
    kategoriHidangan: varchar("kategori_hidangan", { length: 80 })
      .notNull()
      .default("lauk_utama"),
    namaHidangan: varchar("nama_hidangan", { length: 200 }).notNull(),
    jumlahPm: integer("jumlah_pm").notNull().default(0),
    urutan: integer("urutan").notNull().default(1),
  },
  (t) => [
    index("idx_menu_items_master_menu_id").on(t.masterMenuId),
    index("idx_menu_items_sasaran_id").on(t.sasaranId),
  ]
);

export const menuItemIngredients = pgTable(
  "menu_item_ingredients",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    menuItemId: uuid("menu_item_id")
      .notNull()
      .references(() => menuItems.id, { onDelete: "cascade" }),
    tkpiItemId: uuid("tkpi_item_id").references(() => tkpiItems.id, {
      onDelete: "set null",
    }),
    namaBahan: varchar("nama_bahan", { length: 200 }).notNull(),
    beratBersihG: numeric("berat_bersih_g", { precision: 10, scale: 2 }).notNull(),
    beratKotorG: numeric("berat_kotor_g", { precision: 10, scale: 2 }).notNull(),
    hargaPerKg: numeric("harga_per_kg", { precision: 14, scale: 2 })
      .notNull()
      .default("0"),
    biayaPorsi: numeric("biaya_porsi", { precision: 14, scale: 2 })
      .notNull()
      .default("0"),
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
  },
  (t) => [
    index("idx_menu_ingredients_item_id").on(t.menuItemId),
    index("idx_menu_ingredients_tkpi_id").on(t.tkpiItemId),
  ]
);

export const menuNutritionSummaries = pgTable(
  "menu_nutrition_summaries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    masterMenuId: uuid("master_menu_id")
      .notNull()
      .references(() => masterMenus.id, { onDelete: "cascade" }),
    sasaranId: uuid("sasaran_id").references(() => juknisAkgStandards.id, {
      onDelete: "set null",
    }),
    porsiTipe: porsiTipeEnum("porsi_tipe").notNull().default("besar"),
    totalEnergiKkal: numeric("total_energi_kkal", { precision: 10, scale: 2 })
      .notNull()
      .default("0"),
    totalProteinG: numeric("total_protein_g", { precision: 10, scale: 2 })
      .notNull()
      .default("0"),
    totalLemakG: numeric("total_lemak_g", { precision: 10, scale: 2 })
      .notNull()
      .default("0"),
    totalKarbohidratG: numeric("total_karbohidrat_g", { precision: 10, scale: 2 })
      .notNull()
      .default("0"),
    totalSeratG: numeric("total_serat_g", { precision: 10, scale: 2 })
      .notNull()
      .default("0"),
    totalBiayaPerPorsi: numeric("total_biaya_per_porsi", {
      precision: 14,
      scale: 2,
    })
      .notNull()
      .default("0"),
    statusAkg: varchar("status_akg", { length: 40 })
      .notNull()
      .default("belum_dinilai"),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex("uidx_nutrition_summary_menu_sasaran_porsi").on(
      t.masterMenuId,
      t.sasaranId,
      t.porsiTipe
    ),
  ]
);

export const sandboxSimulations = pgTable(
  "sandbox_simulations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sppgId: uuid("sppg_id")
      .notNull()
      .references(() => sppgProfiles.id, { onDelete: "cascade" }),
    namaSimulasi: varchar("nama_simulasi", { length: 200 }).notNull(),
    sasaranId: uuid("sasaran_id").references(() => juknisAkgStandards.id, {
      onDelete: "set null",
    }),
    beratTotalG: numeric("berat_total_g", { precision: 10, scale: 2 })
      .notNull()
      .default("0"),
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
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [index("idx_sandbox_sppg_id").on(t.sppgId)]
);

export const sandboxIngredients = pgTable(
  "sandbox_ingredients",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    simulationId: uuid("simulation_id")
      .notNull()
      .references(() => sandboxSimulations.id, { onDelete: "cascade" }),
    tkpiItemId: uuid("tkpi_item_id").references(() => tkpiItems.id, {
      onDelete: "set null",
    }),
    namaBahan: varchar("nama_bahan", { length: 200 }).notNull(),
    gramasi: numeric("gramasi", { precision: 10, scale: 2 }).notNull(),
  },
  (t) => [index("idx_sandbox_ingredients_sim_id").on(t.simulationId)]
);

export const pmDailyLogsRelations = relations(pmDailyLogs, ({ one, many }) => ({
  sppg: one(sppgProfiles, {
    fields: [pmDailyLogs.sppgId],
    references: [sppgProfiles.id],
  }),
  units: many(pmUnits),
}));

export const pmUnitsRelations = relations(pmUnits, ({ one }) => ({
  dailyLog: one(pmDailyLogs, {
    fields: [pmUnits.pmLogId],
    references: [pmDailyLogs.id],
  }),
}));

export const masterMenusRelations = relations(masterMenus, ({ one, many }) => ({
  sppg: one(sppgProfiles, {
    fields: [masterMenus.sppgId],
    references: [sppgProfiles.id],
  }),
  items: many(menuItems),
  nutritionSummaries: many(menuNutritionSummaries),
}));

export const menuItemsRelations = relations(menuItems, ({ one, many }) => ({
  masterMenu: one(masterMenus, {
    fields: [menuItems.masterMenuId],
    references: [masterMenus.id],
  }),
  sasaran: one(juknisAkgStandards, {
    fields: [menuItems.sasaranId],
    references: [juknisAkgStandards.id],
  }),
  ingredients: many(menuItemIngredients),
}));

export const menuItemIngredientsRelations = relations(
  menuItemIngredients,
  ({ one }) => ({
    menuItem: one(menuItems, {
      fields: [menuItemIngredients.menuItemId],
      references: [menuItems.id],
    }),
    tkpiItem: one(tkpiItems, {
      fields: [menuItemIngredients.tkpiItemId],
      references: [tkpiItems.id],
    }),
  })
);

export const sandboxSimulationsRelations = relations(
  sandboxSimulations,
  ({ one, many }) => ({
    sppg: one(sppgProfiles, {
      fields: [sandboxSimulations.sppgId],
      references: [sppgProfiles.id],
    }),
    sasaran: one(juknisAkgStandards, {
      fields: [sandboxSimulations.sasaranId],
      references: [juknisAkgStandards.id],
    }),
    ingredients: many(sandboxIngredients),
  })
);
