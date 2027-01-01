CREATE TYPE "public"."approval_status" AS ENUM('menunggu', 'aktif', 'diblokir');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('USER', 'ADMIN');--> statement-breakpoint
CREATE TYPE "public"."porsi_tipe" AS ENUM('kecil', 'besar', 'gabungan');--> statement-breakpoint
CREATE TYPE "public"."po_kind" AS ENUM('otomatis', 'bahan_baku', 'bumbu', 'custom');--> statement-breakpoint
CREATE TYPE "public"."po_status" AS ENUM('draft', 'diajukan', 'disetujui', 'selesai');--> statement-breakpoint
CREATE TYPE "public"."archive_doc_source" AS ENUM('pm', 'master_menu', 'nilai_gizi', 'food_cost', 'po_bahan', 'ikss', 'sop', 'lainnya');--> statement-breakpoint
CREATE TABLE "schema_seed_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seed_key" varchar(120) NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"executed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sppg_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_user_id" uuid NOT NULL,
	"id_sppg" varchar(64) DEFAULT '' NOT NULL,
	"nama_lembaga" varchar(200) NOT NULL,
	"alamat" text DEFAULT '' NOT NULL,
	"kab_kota" varchar(120) DEFAULT '' NOT NULL,
	"provinsi" varchar(120) DEFAULT '' NOT NULL,
	"nama_kepala" varchar(160) DEFAULT '' NOT NULL,
	"nama_ahli_gizi" varchar(160) DEFAULT '' NOT NULL,
	"no_telepon" varchar(40) DEFAULT '' NOT NULL,
	"kop_config" jsonb DEFAULT '{"baris1":"","baris2":"","baris3":"","baris4":""}'::jsonb NOT NULL,
	"signature_config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" varchar(191) NOT NULL,
	"display_name" varchar(160) DEFAULT '' NOT NULL,
	"role" "user_role" DEFAULT 'USER' NOT NULL,
	"approval_status" "approval_status" DEFAULT 'menunggu' NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"last_login_at" timestamp with time zone,
	"approved_at" timestamp with time zone,
	"approved_by" varchar(191) DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "juknis_akg_standards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(64) NOT NULL,
	"nomor_urut" integer NOT NULL,
	"kelompok_sasaran" varchar(160) NOT NULL,
	"distribusi" varchar(80) NOT NULL,
	"rujukan_akg_pct" varchar(40) NOT NULL,
	"energi_min" numeric(8, 2) NOT NULL,
	"energi_max" numeric(8, 2) NOT NULL,
	"protein_min" numeric(8, 2) NOT NULL,
	"protein_max" numeric(8, 2) NOT NULL,
	"lemak_min" numeric(8, 2) NOT NULL,
	"lemak_max" numeric(8, 2) NOT NULL,
	"karbohidrat_min" numeric(8, 2) NOT NULL,
	"karbohidrat_max" numeric(8, 2) NOT NULL,
	"serat_min" numeric(8, 2) DEFAULT '0' NOT NULL,
	"catatan" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tkpi_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kode_bahan" varchar(40) NOT NULL,
	"nama_bahan" varchar(200) NOT NULL,
	"kategori" varchar(100) NOT NULL,
	"bdd_pct" numeric(6, 2) DEFAULT '100' NOT NULL,
	"energi_kkal" numeric(10, 2) DEFAULT '0' NOT NULL,
	"protein_g" numeric(10, 2) DEFAULT '0' NOT NULL,
	"lemak_g" numeric(10, 2) DEFAULT '0' NOT NULL,
	"karbohidrat_g" numeric(10, 2) DEFAULT '0' NOT NULL,
	"serat_g" numeric(10, 2) DEFAULT '0' NOT NULL,
	"kalsium_mg" numeric(10, 2) DEFAULT '0' NOT NULL,
	"besi_mg" numeric(10, 2) DEFAULT '0' NOT NULL,
	"harga_default_per_kg" numeric(14, 2) DEFAULT '0' NOT NULL,
	"sumber" varchar(60) DEFAULT 'TKPI 2020' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "master_menus" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sppg_id" uuid NOT NULL,
	"tanggal" date NOT NULL,
	"hari_ke" integer DEFAULT 1 NOT NULL,
	"nama_paket_menu" varchar(200) NOT NULL,
	"siklus_label" varchar(80) DEFAULT '' NOT NULL,
	"is_locked" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "menu_item_ingredients" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"menu_item_id" uuid NOT NULL,
	"tkpi_item_id" uuid,
	"nama_bahan" varchar(200) NOT NULL,
	"berat_bersih_g" numeric(10, 2) NOT NULL,
	"berat_kotor_g" numeric(10, 2) NOT NULL,
	"harga_per_kg" numeric(14, 2) DEFAULT '0' NOT NULL,
	"biaya_porsi" numeric(14, 2) DEFAULT '0' NOT NULL,
	"energi_kkal" numeric(10, 2) DEFAULT '0' NOT NULL,
	"protein_g" numeric(10, 2) DEFAULT '0' NOT NULL,
	"lemak_g" numeric(10, 2) DEFAULT '0' NOT NULL,
	"karbohidrat_g" numeric(10, 2) DEFAULT '0' NOT NULL,
	"serat_g" numeric(10, 2) DEFAULT '0' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "menu_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"master_menu_id" uuid NOT NULL,
	"sasaran_id" uuid,
	"porsi_tipe" "porsi_tipe" DEFAULT 'besar' NOT NULL,
	"kategori_hidangan" varchar(80) DEFAULT 'lauk_utama' NOT NULL,
	"nama_hidangan" varchar(200) NOT NULL,
	"jumlah_pm" integer DEFAULT 0 NOT NULL,
	"urutan" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "menu_nutrition_summaries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"master_menu_id" uuid NOT NULL,
	"sasaran_id" uuid,
	"porsi_tipe" "porsi_tipe" DEFAULT 'besar' NOT NULL,
	"total_energi_kkal" numeric(10, 2) DEFAULT '0' NOT NULL,
	"total_protein_g" numeric(10, 2) DEFAULT '0' NOT NULL,
	"total_lemak_g" numeric(10, 2) DEFAULT '0' NOT NULL,
	"total_karbohidrat_g" numeric(10, 2) DEFAULT '0' NOT NULL,
	"total_serat_g" numeric(10, 2) DEFAULT '0' NOT NULL,
	"total_biaya_per_porsi" numeric(14, 2) DEFAULT '0' NOT NULL,
	"status_akg" varchar(40) DEFAULT 'belum_dinilai' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pm_daily_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sppg_id" uuid NOT NULL,
	"tanggal" date NOT NULL,
	"hari_ke" integer DEFAULT 1 NOT NULL,
	"total_kecil" integer DEFAULT 0 NOT NULL,
	"total_besar" integer DEFAULT 0 NOT NULL,
	"total_alergi" integer DEFAULT 0 NOT NULL,
	"total_sampel" integer DEFAULT 0 NOT NULL,
	"total_pm" integer DEFAULT 0 NOT NULL,
	"catatan" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pm_units" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pm_log_id" uuid NOT NULL,
	"nama_unit" varchar(180) NOT NULL,
	"tipe_unit" varchar(40) DEFAULT 'sekolah' NOT NULL,
	"kategori_sasaran" varchar(120) NOT NULL,
	"porsi_kecil" integer DEFAULT 0 NOT NULL,
	"porsi_besar" integer DEFAULT 0 NOT NULL,
	"alergi_kecil" integer DEFAULT 0 NOT NULL,
	"alergi_besar" integer DEFAULT 0 NOT NULL,
	"sampel" integer DEFAULT 0 NOT NULL,
	"total" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sandbox_ingredients" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"simulation_id" uuid NOT NULL,
	"tkpi_item_id" uuid,
	"nama_bahan" varchar(200) NOT NULL,
	"gramasi" numeric(10, 2) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sandbox_simulations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sppg_id" uuid NOT NULL,
	"nama_simulasi" varchar(200) NOT NULL,
	"sasaran_id" uuid,
	"berat_total_g" numeric(10, 2) DEFAULT '0' NOT NULL,
	"energi_kkal" numeric(10, 2) DEFAULT '0' NOT NULL,
	"protein_g" numeric(10, 2) DEFAULT '0' NOT NULL,
	"lemak_g" numeric(10, 2) DEFAULT '0' NOT NULL,
	"karbohidrat_g" numeric(10, 2) DEFAULT '0' NOT NULL,
	"serat_g" numeric(10, 2) DEFAULT '0' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "food_cost_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sppg_id" uuid NOT NULL,
	"master_menu_id" uuid,
	"tanggal" date NOT NULL,
	"kelompok_bahan" varchar(120) NOT NULL,
	"total_porsi" numeric(12, 2) DEFAULT '0' NOT NULL,
	"total_biaya_bahan" numeric(16, 2) DEFAULT '0' NOT NULL,
	"biaya_bumbu_persen" numeric(5, 2) DEFAULT '10' NOT NULL,
	"total_biaya_akhir" numeric(16, 2) DEFAULT '0' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "purchase_order_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"purchase_order_id" uuid NOT NULL,
	"tkpi_item_id" uuid,
	"nama_bahan" varchar(200) NOT NULL,
	"satuan" varchar(40) DEFAULT 'Kg' NOT NULL,
	"qty" numeric(12, 3) DEFAULT '0' NOT NULL,
	"harga_satuan" numeric(14, 2) DEFAULT '0' NOT NULL,
	"subtotal" numeric(16, 2) DEFAULT '0' NOT NULL,
	"keterangan" varchar(255) DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "purchase_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sppg_id" uuid NOT NULL,
	"supplier_id" uuid,
	"nomor_po" varchar(80) NOT NULL,
	"tanggal" date NOT NULL,
	"jenis" "po_kind" DEFAULT 'bahan_baku' NOT NULL,
	"judul_lembar" varchar(200) NOT NULL,
	"kepada" varchar(200) DEFAULT '' NOT NULL,
	"status" "po_status" DEFAULT 'draft' NOT NULL,
	"total_belanja" numeric(16, 2) DEFAULT '0' NOT NULL,
	"catatan" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "suppliers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sppg_id" uuid NOT NULL,
	"nama_supplier" varchar(180) NOT NULL,
	"kontak" varchar(80) DEFAULT '' NOT NULL,
	"alamat" text DEFAULT '' NOT NULL,
	"kategori" varchar(80) DEFAULT 'umum' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "archive_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"archive_entry_id" uuid NOT NULL,
	"created_by_user_id" uuid,
	"source" "archive_doc_source" DEFAULT 'lainnya' NOT NULL,
	"judul_dokumen" varchar(220) NOT NULL,
	"format" varchar(24) DEFAULT 'snapshot' NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"file_url" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "archive_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sppg_id" uuid NOT NULL,
	"tanggal" date NOT NULL,
	"hari_ke" integer DEFAULT 1 NOT NULL,
	"ringkasan" text DEFAULT '' NOT NULL,
	"total_pm" integer DEFAULT 0 NOT NULL,
	"total_food_cost" numeric(16, 2) DEFAULT '0' NOT NULL,
	"total_po" numeric(16, 2) DEFAULT '0' NOT NULL,
	"modul_terisi" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ikss_photos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"ikss_report_id" uuid NOT NULL,
	"image_url" text NOT NULL,
	"caption" varchar(255) DEFAULT '' NOT NULL,
	"posted" boolean DEFAULT false NOT NULL,
	"posted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ikss_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sppg_id" uuid NOT NULL,
	"tanggal" date NOT NULL,
	"hari_ke" integer DEFAULT 1 NOT NULL,
	"sheet_title" varchar(180) NOT NULL,
	"nama_menu" varchar(200) NOT NULL,
	"jumlah_pm" integer DEFAULT 0 NOT NULL,
	"energi_kkal" numeric(10, 2) DEFAULT '0' NOT NULL,
	"protein_g" numeric(10, 2) DEFAULT '0' NOT NULL,
	"lemak_g" numeric(10, 2) DEFAULT '0' NOT NULL,
	"karbohidrat_g" numeric(10, 2) DEFAULT '0' NOT NULL,
	"serat_g" numeric(10, 2) DEFAULT '0' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sop_organoleptik_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sop_record_id" uuid NOT NULL,
	"nama_hidangan" varchar(200) NOT NULL,
	"rasa" varchar(40) DEFAULT 'Baik' NOT NULL,
	"warna" varchar(40) DEFAULT 'Baik' NOT NULL,
	"aroma" varchar(40) DEFAULT 'Baik' NOT NULL,
	"tekstur" varchar(40) DEFAULT 'Baik' NOT NULL,
	"waktu_uji" varchar(40) DEFAULT '' NOT NULL,
	"keterangan" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sop_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sppg_id" uuid NOT NULL,
	"tanggal" date NOT NULL,
	"plan_title" varchar(200) NOT NULL,
	"organoleptik_pemeriksa" varchar(160) DEFAULT '' NOT NULL,
	"organoleptik_kesimpulan" text DEFAULT '' NOT NULL,
	"sampel_petugas" varchar(160) DEFAULT '' NOT NULL,
	"penyimpanan_kode" varchar(80) DEFAULT '' NOT NULL,
	"penyimpanan_kondisi" varchar(120) DEFAULT '' NOT NULL,
	"suhu_masak_payload" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"suhu_ompreng_payload" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sppg_profiles" ADD CONSTRAINT "sppg_profiles_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "master_menus" ADD CONSTRAINT "master_menus_sppg_id_sppg_profiles_id_fk" FOREIGN KEY ("sppg_id") REFERENCES "public"."sppg_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_item_ingredients" ADD CONSTRAINT "menu_item_ingredients_menu_item_id_menu_items_id_fk" FOREIGN KEY ("menu_item_id") REFERENCES "public"."menu_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_item_ingredients" ADD CONSTRAINT "menu_item_ingredients_tkpi_item_id_tkpi_items_id_fk" FOREIGN KEY ("tkpi_item_id") REFERENCES "public"."tkpi_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_items" ADD CONSTRAINT "menu_items_master_menu_id_master_menus_id_fk" FOREIGN KEY ("master_menu_id") REFERENCES "public"."master_menus"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_items" ADD CONSTRAINT "menu_items_sasaran_id_juknis_akg_standards_id_fk" FOREIGN KEY ("sasaran_id") REFERENCES "public"."juknis_akg_standards"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_nutrition_summaries" ADD CONSTRAINT "menu_nutrition_summaries_master_menu_id_master_menus_id_fk" FOREIGN KEY ("master_menu_id") REFERENCES "public"."master_menus"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_nutrition_summaries" ADD CONSTRAINT "menu_nutrition_summaries_sasaran_id_juknis_akg_standards_id_fk" FOREIGN KEY ("sasaran_id") REFERENCES "public"."juknis_akg_standards"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pm_daily_logs" ADD CONSTRAINT "pm_daily_logs_sppg_id_sppg_profiles_id_fk" FOREIGN KEY ("sppg_id") REFERENCES "public"."sppg_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pm_units" ADD CONSTRAINT "pm_units_pm_log_id_pm_daily_logs_id_fk" FOREIGN KEY ("pm_log_id") REFERENCES "public"."pm_daily_logs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sandbox_ingredients" ADD CONSTRAINT "sandbox_ingredients_simulation_id_sandbox_simulations_id_fk" FOREIGN KEY ("simulation_id") REFERENCES "public"."sandbox_simulations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sandbox_ingredients" ADD CONSTRAINT "sandbox_ingredients_tkpi_item_id_tkpi_items_id_fk" FOREIGN KEY ("tkpi_item_id") REFERENCES "public"."tkpi_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sandbox_simulations" ADD CONSTRAINT "sandbox_simulations_sppg_id_sppg_profiles_id_fk" FOREIGN KEY ("sppg_id") REFERENCES "public"."sppg_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sandbox_simulations" ADD CONSTRAINT "sandbox_simulations_sasaran_id_juknis_akg_standards_id_fk" FOREIGN KEY ("sasaran_id") REFERENCES "public"."juknis_akg_standards"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "food_cost_entries" ADD CONSTRAINT "food_cost_entries_sppg_id_sppg_profiles_id_fk" FOREIGN KEY ("sppg_id") REFERENCES "public"."sppg_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "food_cost_entries" ADD CONSTRAINT "food_cost_entries_master_menu_id_master_menus_id_fk" FOREIGN KEY ("master_menu_id") REFERENCES "public"."master_menus"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_items" ADD CONSTRAINT "purchase_order_items_purchase_order_id_purchase_orders_id_fk" FOREIGN KEY ("purchase_order_id") REFERENCES "public"."purchase_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_items" ADD CONSTRAINT "purchase_order_items_tkpi_item_id_tkpi_items_id_fk" FOREIGN KEY ("tkpi_item_id") REFERENCES "public"."tkpi_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_sppg_id_sppg_profiles_id_fk" FOREIGN KEY ("sppg_id") REFERENCES "public"."sppg_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_sppg_id_sppg_profiles_id_fk" FOREIGN KEY ("sppg_id") REFERENCES "public"."sppg_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "archive_documents" ADD CONSTRAINT "archive_documents_archive_entry_id_archive_entries_id_fk" FOREIGN KEY ("archive_entry_id") REFERENCES "public"."archive_entries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "archive_documents" ADD CONSTRAINT "archive_documents_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "archive_entries" ADD CONSTRAINT "archive_entries_sppg_id_sppg_profiles_id_fk" FOREIGN KEY ("sppg_id") REFERENCES "public"."sppg_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ikss_photos" ADD CONSTRAINT "ikss_photos_ikss_report_id_ikss_reports_id_fk" FOREIGN KEY ("ikss_report_id") REFERENCES "public"."ikss_reports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ikss_reports" ADD CONSTRAINT "ikss_reports_sppg_id_sppg_profiles_id_fk" FOREIGN KEY ("sppg_id") REFERENCES "public"."sppg_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sop_organoleptik_items" ADD CONSTRAINT "sop_organoleptik_items_sop_record_id_sop_records_id_fk" FOREIGN KEY ("sop_record_id") REFERENCES "public"."sop_records"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sop_records" ADD CONSTRAINT "sop_records_sppg_id_sppg_profiles_id_fk" FOREIGN KEY ("sppg_id") REFERENCES "public"."sppg_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uidx_schema_seed_runs_key" ON "schema_seed_runs" USING btree ("seed_key");--> statement-breakpoint
CREATE UNIQUE INDEX "uidx_sppg_profiles_owner" ON "sppg_profiles" USING btree ("owner_user_id");--> statement-breakpoint
CREATE INDEX "idx_sppg_profiles_id_sppg" ON "sppg_profiles" USING btree ("id_sppg");--> statement-breakpoint
CREATE UNIQUE INDEX "uidx_users_email" ON "users" USING btree ("email");--> statement-breakpoint
CREATE INDEX "idx_users_approval_status" ON "users" USING btree ("approval_status");--> statement-breakpoint
CREATE UNIQUE INDEX "uidx_juknis_code" ON "juknis_akg_standards" USING btree ("code");--> statement-breakpoint
CREATE INDEX "idx_juknis_nomor" ON "juknis_akg_standards" USING btree ("nomor_urut");--> statement-breakpoint
CREATE UNIQUE INDEX "uidx_tkpi_kode_bahan" ON "tkpi_items" USING btree ("kode_bahan");--> statement-breakpoint
CREATE INDEX "idx_tkpi_nama_bahan" ON "tkpi_items" USING btree ("nama_bahan");--> statement-breakpoint
CREATE INDEX "idx_tkpi_kategori" ON "tkpi_items" USING btree ("kategori");--> statement-breakpoint
CREATE UNIQUE INDEX "uidx_master_menus_sppg_tanggal" ON "master_menus" USING btree ("sppg_id","tanggal");--> statement-breakpoint
CREATE INDEX "idx_master_menus_tanggal" ON "master_menus" USING btree ("tanggal");--> statement-breakpoint
CREATE INDEX "idx_menu_ingredients_item_id" ON "menu_item_ingredients" USING btree ("menu_item_id");--> statement-breakpoint
CREATE INDEX "idx_menu_ingredients_tkpi_id" ON "menu_item_ingredients" USING btree ("tkpi_item_id");--> statement-breakpoint
CREATE INDEX "idx_menu_items_master_menu_id" ON "menu_items" USING btree ("master_menu_id");--> statement-breakpoint
CREATE INDEX "idx_menu_items_sasaran_id" ON "menu_items" USING btree ("sasaran_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uidx_nutrition_summary_menu_sasaran_porsi" ON "menu_nutrition_summaries" USING btree ("master_menu_id","sasaran_id","porsi_tipe");--> statement-breakpoint
CREATE UNIQUE INDEX "uidx_pm_daily_sppg_tanggal" ON "pm_daily_logs" USING btree ("sppg_id","tanggal");--> statement-breakpoint
CREATE INDEX "idx_pm_daily_tanggal" ON "pm_daily_logs" USING btree ("tanggal");--> statement-breakpoint
CREATE INDEX "idx_pm_units_log_id" ON "pm_units" USING btree ("pm_log_id");--> statement-breakpoint
CREATE INDEX "idx_sandbox_ingredients_sim_id" ON "sandbox_ingredients" USING btree ("simulation_id");--> statement-breakpoint
CREATE INDEX "idx_sandbox_sppg_id" ON "sandbox_simulations" USING btree ("sppg_id");--> statement-breakpoint
CREATE INDEX "idx_food_cost_sppg_tanggal" ON "food_cost_entries" USING btree ("sppg_id","tanggal");--> statement-breakpoint
CREATE INDEX "idx_food_cost_master_menu_id" ON "food_cost_entries" USING btree ("master_menu_id");--> statement-breakpoint
CREATE INDEX "idx_po_items_order_id" ON "purchase_order_items" USING btree ("purchase_order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uidx_po_sppg_nomor" ON "purchase_orders" USING btree ("sppg_id","nomor_po");--> statement-breakpoint
CREATE INDEX "idx_po_sppg_tanggal" ON "purchase_orders" USING btree ("sppg_id","tanggal");--> statement-breakpoint
CREATE INDEX "idx_po_status" ON "purchase_orders" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_suppliers_sppg_id" ON "suppliers" USING btree ("sppg_id");--> statement-breakpoint
CREATE INDEX "idx_archive_docs_entry_id" ON "archive_documents" USING btree ("archive_entry_id");--> statement-breakpoint
CREATE INDEX "idx_archive_docs_source" ON "archive_documents" USING btree ("source");--> statement-breakpoint
CREATE UNIQUE INDEX "uidx_archive_entries_sppg_tanggal" ON "archive_entries" USING btree ("sppg_id","tanggal");--> statement-breakpoint
CREATE INDEX "idx_archive_entries_tanggal" ON "archive_entries" USING btree ("tanggal");--> statement-breakpoint
CREATE INDEX "idx_ikss_photos_report_id" ON "ikss_photos" USING btree ("ikss_report_id");--> statement-breakpoint
CREATE INDEX "idx_ikss_sppg_tanggal" ON "ikss_reports" USING btree ("sppg_id","tanggal");--> statement-breakpoint
CREATE INDEX "idx_sop_organoleptik_record_id" ON "sop_organoleptik_items" USING btree ("sop_record_id");--> statement-breakpoint
CREATE INDEX "idx_sop_sppg_tanggal" ON "sop_records" USING btree ("sppg_id","tanggal");