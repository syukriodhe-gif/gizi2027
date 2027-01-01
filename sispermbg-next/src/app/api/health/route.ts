import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { db, isDatabaseConfigured } from "@/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const REQUIRED_TABLES = [
  "users",
  "sppg_profiles",
  "schema_seed_runs",
  "juknis_akg_standards",
  "tkpi_items",
  "pm_daily_logs",
  "pm_units",
  "master_menus",
  "menu_items",
  "menu_item_ingredients",
  "menu_nutrition_summaries",
  "sandbox_simulations",
  "sandbox_ingredients",
  "suppliers",
  "food_cost_entries",
  "purchase_orders",
  "purchase_order_items",
  "ikss_reports",
  "ikss_photos",
  "sop_records",
  "sop_organoleptik_items",
  "archive_entries",
  "archive_documents",
] as const;

export async function GET() {
  const startedAt = Date.now();

  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        database: "unconfigured",
        error: "Variabel DATABASE_URL belum diatur di server.",
      },
      { status: 503 }
    );
  }

  try {
    const timeRes = await db.execute<{ server_time: string }>(
      sql`SELECT NOW()::text AS server_time`
    );
    const tablesRes = await db.execute<{ table_name: string }>(
      sql`
        SELECT table_name
        FROM information_schema.tables
        WHERE table_schema = 'public'
      `
    );

    const existingTables = new Set(
      (tablesRes.rows || []).map((row) => String(row.table_name))
    );
    const missingTables = REQUIRED_TABLES.filter(
      (name) => !existingTables.has(name)
    );
    const latencyMs = Date.now() - startedAt;
    const healthy = missingTables.length === 0;

    return NextResponse.json(
      {
        ok: healthy,
        database: "connected",
        latencyMs,
        serverTime: String(timeRes.rows?.[0]?.server_time ?? ""),
        tables: {
          required: REQUIRED_TABLES.length,
          present: REQUIRED_TABLES.length - missingTables.length,
          missing: missingTables,
        },
      },
      { status: healthy ? 200 : 503 }
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Gagal memeriksa koneksi Neon.";
    return NextResponse.json(
      {
        ok: false,
        database: "error",
        latencyMs: Date.now() - startedAt,
        error: message,
      },
      { status: 503 }
    );
  }
}
