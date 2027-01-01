import { NextResponse } from "next/server";
import { desc, eq, sql } from "drizzle-orm";
import { db, isDatabaseConfigured } from "@/db";
import { getActiveWorkspaceContext } from "@/lib/auth";
import {
  archiveEntries,
  foodCostEntries,
  ikssReports,
  masterMenus,
  pmDailyLogs,
  purchaseOrders,
  sopRecords,
  tkpiItems,
} from "@/db/schema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "DATABASE_URL belum diatur." },
      { status: 503 }
    );
  }

  try {
    const ctx = await getActiveWorkspaceContext();

    const [
      pmAgg,
      menuAgg,
      fcAgg,
      poAgg,
      ikssAgg,
      sopAgg,
      tkpiAgg,
      recentDays,
    ] = await Promise.all([
      db
        .select({
          totalDays: sql<number>`COUNT(*)::int`,
          latestPm: sql<number>`COALESCE((SELECT total_pm FROM pm_daily_logs WHERE sppg_id = ${ctx.sppgId} ORDER BY tanggal DESC LIMIT 1), 0)::int`,
        })
        .from(pmDailyLogs)
        .where(eq(pmDailyLogs.sppgId, ctx.sppgId)),
      db
        .select({ count: sql<number>`COUNT(*)::int` })
        .from(masterMenus)
        .where(eq(masterMenus.sppgId, ctx.sppgId)),
      db
        .select({
          total: sql<string>`COALESCE(SUM(${foodCostEntries.totalBiayaAkhir}), 0)::text`,
        })
        .from(foodCostEntries)
        .where(eq(foodCostEntries.sppgId, ctx.sppgId)),
      db
        .select({
          count: sql<number>`COUNT(*)::int`,
          total: sql<string>`COALESCE(SUM(${purchaseOrders.totalBelanja}), 0)::text`,
        })
        .from(purchaseOrders)
        .where(eq(purchaseOrders.sppgId, ctx.sppgId)),
      db
        .select({ count: sql<number>`COUNT(*)::int` })
        .from(ikssReports)
        .where(eq(ikssReports.sppgId, ctx.sppgId)),
      db
        .select({ count: sql<number>`COUNT(*)::int` })
        .from(sopRecords)
        .where(eq(sopRecords.sppgId, ctx.sppgId)),
      db.select({ count: sql<number>`COUNT(*)::int` }).from(tkpiItems),
      db
        .select()
        .from(archiveEntries)
        .where(eq(archiveEntries.sppgId, ctx.sppgId))
        .orderBy(desc(archiveEntries.tanggal))
        .limit(7),
    ]);

    return NextResponse.json({
      ok: true,
      sppg: {
        id: ctx.sppgId,
        namaLembaga: ctx.namaLembaga,
      },
      summary: {
        latestPm: pmAgg[0]?.latestPm ?? 0,
        totalPmDays: pmAgg[0]?.totalDays ?? 0,
        totalMasterMenus: menuAgg[0]?.count ?? 0,
        totalFoodCost: Number(fcAgg[0]?.total ?? 0),
        totalPoCount: poAgg[0]?.count ?? 0,
        totalPoValue: Number(poAgg[0]?.total ?? 0),
        totalIkssReports: ikssAgg[0]?.count ?? 0,
        totalSopRecords: sopAgg[0]?.count ?? 0,
        totalTkpiItems: tkpiAgg[0]?.count ?? 0,
      },
      recentDays,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Gagal memuat dashboard." },
      { status: 500 }
    );
  }
}
