import {
  boolean,
  index,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";

export const userRoleEnum = pgEnum("user_role", ["USER", "ADMIN"]);
export const approvalStatusEnum = pgEnum("approval_status", [
  "menunggu",
  "aktif",
  "diblokir",
]);

export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    email: varchar("email", { length: 191 }).notNull(),
    displayName: varchar("display_name", { length: 160 }).notNull().default(""),
    role: userRoleEnum("role").notNull().default("USER"),
    approvalStatus: approvalStatusEnum("approval_status")
      .notNull()
      .default("menunggu"),
    note: text("note").notNull().default(""),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    approvedBy: varchar("approved_by", { length: 191 }).notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex("uidx_users_email").on(t.email),
    index("idx_users_approval_status").on(t.approvalStatus),
  ]
);

export const sppgProfiles = pgTable(
  "sppg_profiles",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerUserId: uuid("owner_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    idSppg: varchar("id_sppg", { length: 64 }).notNull().default(""),
    namaLembaga: varchar("nama_lembaga", { length: 200 }).notNull(),
    alamat: text("alamat").notNull().default(""),
    kabKota: varchar("kab_kota", { length: 120 }).notNull().default(""),
    provinsi: varchar("provinsi", { length: 120 }).notNull().default(""),
    namaKepala: varchar("nama_kepala", { length: 160 }).notNull().default(""),
    namaAhliGizi: varchar("nama_ahli_gizi", { length: 160 }).notNull().default(""),
    noTelepon: varchar("no_telepon", { length: 40 }).notNull().default(""),
    kopConfig: jsonb("kop_config")
      .$type<{
        baris1: string;
        baris2: string;
        baris3: string;
        baris4: string;
      }>()
      .notNull()
      .default({ baris1: "", baris2: "", baris3: "", baris4: "" }),
    signatureConfig: jsonb("signature_config")
      .$type<Record<string, string>>()
      .notNull()
      .default({}),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex("uidx_sppg_profiles_owner").on(t.ownerUserId),
    index("idx_sppg_profiles_id_sppg").on(t.idSppg),
  ]
);

export const schemaSeedRuns = pgTable(
  "schema_seed_runs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    seedKey: varchar("seed_key", { length: 120 }).notNull(),
    description: text("description").notNull().default(""),
    executedAt: timestamp("executed_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [uniqueIndex("uidx_schema_seed_runs_key").on(t.seedKey)]
);

export const usersRelations = relations(users, ({ one }) => ({
  sppgProfile: one(sppgProfiles, {
    fields: [users.id],
    references: [sppgProfiles.ownerUserId],
  }),
}));

export const sppgProfilesRelations = relations(sppgProfiles, ({ one }) => ({
  owner: one(users, {
    fields: [sppgProfiles.ownerUserId],
    references: [users.id],
  }),
}));
