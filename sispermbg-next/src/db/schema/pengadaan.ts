import {
  date,
  index,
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
import { masterMenus } from "./operasional";
import { tkpiItems } from "./referensi";

export const poStatusEnum = pgEnum("po_status", [
  "draft",
  "diajukan",
  "disetujui",
  "selesai",
]);

export const poKindEnum = pgEnum("po_kind", [
  "otomatis",
  "bahan_baku",
  "bumbu",
  "custom",
]);

export const suppliers = pgTable(
  "suppliers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sppgId: uuid("sppg_id")
      .notNull()
      .references(() => sppgProfiles.id, { onDelete: "cascade" }),
    namaSupplier: varchar("nama_supplier", { length: 180 }).notNull(),
    kontak: varchar("kontak", { length: 80 }).notNull().default(""),
    alamat: text("alamat").notNull().default(""),
    kategori: varchar("kategori", { length: 80 }).notNull().default("umum"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [index("idx_suppliers_sppg_id").on(t.sppgId)]
);

export const foodCostEntries = pgTable(
  "food_cost_entries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sppgId: uuid("sppg_id")
      .notNull()
      .references(() => sppgProfiles.id, { onDelete: "cascade" }),
    masterMenuId: uuid("master_menu_id").references(() => masterMenus.id, {
      onDelete: "set null",
    }),
    tanggal: date("tanggal").notNull(),
    kelompokBahan: varchar("kelompok_bahan", { length: 120 }).notNull(),
    totalPorsi: numeric("total_porsi", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    totalBiayaBahan: numeric("total_biaya_bahan", { precision: 16, scale: 2 })
      .notNull()
      .default("0"),
    biayaBumbuPersen: numeric("biaya_bumbu_persen", { precision: 5, scale: 2 })
      .notNull()
      .default("10"),
    totalBiayaAkhir: numeric("total_biaya_akhir", { precision: 16, scale: 2 })
      .notNull()
      .default("0"),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index("idx_food_cost_sppg_tanggal").on(t.sppgId, t.tanggal),
    index("idx_food_cost_master_menu_id").on(t.masterMenuId),
  ]
);

export const purchaseOrders = pgTable(
  "purchase_orders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sppgId: uuid("sppg_id")
      .notNull()
      .references(() => sppgProfiles.id, { onDelete: "cascade" }),
    supplierId: uuid("supplier_id").references(() => suppliers.id, {
      onDelete: "set null",
    }),
    nomorPo: varchar("nomor_po", { length: 80 }).notNull(),
    tanggal: date("tanggal").notNull(),
    jenis: poKindEnum("jenis").notNull().default("bahan_baku"),
    judulLembar: varchar("judul_lembar", { length: 200 }).notNull(),
    kepada: varchar("kepada", { length: 200 }).notNull().default(""),
    status: poStatusEnum("status").notNull().default("draft"),
    totalBelanja: numeric("total_belanja", { precision: 16, scale: 2 })
      .notNull()
      .default("0"),
    catatan: text("catatan").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex("uidx_po_sppg_nomor").on(t.sppgId, t.nomorPo),
    index("idx_po_sppg_tanggal").on(t.sppgId, t.tanggal),
    index("idx_po_status").on(t.status),
  ]
);

export const purchaseOrderItems = pgTable(
  "purchase_order_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    purchaseOrderId: uuid("purchase_order_id")
      .notNull()
      .references(() => purchaseOrders.id, { onDelete: "cascade" }),
    tkpiItemId: uuid("tkpi_item_id").references(() => tkpiItems.id, {
      onDelete: "set null",
    }),
    namaBahan: varchar("nama_bahan", { length: 200 }).notNull(),
    satuan: varchar("satuan", { length: 40 }).notNull().default("Kg"),
    qty: numeric("qty", { precision: 12, scale: 3 }).notNull().default("0"),
    hargaSatuan: numeric("harga_satuan", { precision: 14, scale: 2 })
      .notNull()
      .default("0"),
    subtotal: numeric("subtotal", { precision: 16, scale: 2 })
      .notNull()
      .default("0"),
    keterangan: varchar("keterangan", { length: 255 }).notNull().default(""),
  },
  (t) => [index("idx_po_items_order_id").on(t.purchaseOrderId)]
);

export const purchaseOrdersRelations = relations(
  purchaseOrders,
  ({ one, many }) => ({
    sppg: one(sppgProfiles, {
      fields: [purchaseOrders.sppgId],
      references: [sppgProfiles.id],
    }),
    supplier: one(suppliers, {
      fields: [purchaseOrders.supplierId],
      references: [suppliers.id],
    }),
    items: many(purchaseOrderItems),
  })
);

export const purchaseOrderItemsRelations = relations(
  purchaseOrderItems,
  ({ one }) => ({
    purchaseOrder: one(purchaseOrders, {
      fields: [purchaseOrderItems.purchaseOrderId],
      references: [purchaseOrders.id],
    }),
    tkpiItem: one(tkpiItems, {
      fields: [purchaseOrderItems.tkpiItemId],
      references: [tkpiItems.id],
    }),
  })
);
