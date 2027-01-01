import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { db, isDatabaseConfigured } from "@/db";
import { getActiveWorkspaceContext } from "@/lib/auth";
import {
  archiveDocuments,
  archiveEntries,
  foodCostEntries,
  ikssReports,
  masterMenus,
  menuItems,
  menuNutritionSummaries,
  pmDailyLogs,
  pmUnits,
  purchaseOrderItems,
  purchaseOrders,
  sopOrganoleptikItems,
  sopRecords,
} from "@/db/schema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ tanggal: string }> }
) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "DATABASE_URL belum diatur." },
      { status: 503 }
    );
  }

  const { tanggal } = await context.params;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal)) {
    return NextResponse.json(
      { ok: false, error: "Format tanggal harus YYYY-MM-DD." },
      { status: 400 }
    );
  }

  try {
    const ctx = await getActiveWorkspaceContext();

    const [entryRows, pmRows, menuRows, fcRows, poRows, ikssRows, sopRows] =
      await Promise.all([
        db
          .select()
          .from(archiveEntries)
          .where(
            and(
              eq(archiveEntries.sppgId, ctx.sppgId),
              eq(archiveEntries.tanggal, tanggal)
            )
          )
          .limit(1),
        db
          .select()
          .from(pmDailyLogs)
          .where(
            and(eq(pmDailyLogs.sppgId, ctx.sppgId), eq(pmDailyLogs.tanggal, tanggal))
          )
          .limit(1),
        db
          .select()
          .from(masterMenus)
          .where(
            and(eq(masterMenus.sppgId, ctx.sppgId), eq(masterMenus.tanggal, tanggal))
          )
          .limit(1),
        db
          .select()
          .from(foodCostEntries)
          .where(
            and(
              eq(foodCostEntries.sppgId, ctx.sppgId),
              eq(foodCostEntries.tanggal, tanggal)
            )
          ),
        db
          .select()
          .from(purchaseOrders)
          .where(
            and(
              eq(purchaseOrders.sppgId, ctx.sppgId),
              eq(purchaseOrders.tanggal, tanggal)
            )
          ),
        db
          .select()
          .from(ikssReports)
          .where(
            and(eq(ikssReports.sppgId, ctx.sppgId), eq(ikssReports.tanggal, tanggal))
          ),
        db
          .select()
          .from(sopRecords)
          .where(
            and(eq(sopRecords.sppgId, ctx.sppgId), eq(sopRecords.tanggal, tanggal))
          ),
      ]);

    const pmUnitsList = pmRows[0]
      ? await db.select().from(pmUnits).where(eq(pmUnits.pmLogId, pmRows[0].id))
      : [];

    const menuItemsList = menuRows[0]
      ? await db
          .select()
          .from(menuItems)
          .where(eq(menuItems.masterMenuId, menuRows[0].id))
      : [];

    const nutritionSummaries = menuRows[0]
      ? await db
          .select()
          .from(menuNutritionSummaries)
          .where(eq(menuNutritionSummaries.masterMenuId, menuRows[0].id))
      : [];

    const poWithItems = await Promise.all(
      poRows.map(async (po) => ({
        ...po,
        items: await db
          .select()
          .from(purchaseOrderItems)
          .where(eq(purchaseOrderItems.purchaseOrderId, po.id)),
      }))
    );

    const sopWithItems = await Promise.all(
      sopRows.map(async (s) => ({
        ...s,
        organoleptikItems: await db
          .select()
          .from(sopOrganoleptikItems)
          .where(eq(sopOrganoleptikItems.sopRecordId, s.id)),
      }))
    );

    const documents = entryRows[0]
      ? await db
          .select()
          .from(archiveDocuments)
          .where(eq(archiveDocuments.archiveEntryId, entryRows[0].id))
          .orderBy(desc(archiveDocuments.createdAt))
      : [];

    return NextResponse.json({
      ok: true,
      tanggal,
      entry: entryRows[0] || null,
      penerimaManfaat: pmRows[0] ? { ...pmRows[0], units: pmUnitsList } : null,
      masterMenu: menuRows[0] ? { ...menuRows[0], items: menuItemsList } : null,
      nilaiGizi: nutritionSummaries,
      foodCost: fcRows,
      purchaseOrders: poWithItems,
      ikssReports: ikssRows,
      sopRecords: sopWithItems,
      documents,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Gagal memuat detail arsip tanggal." },
      { status: 500 }
    );
  }
}
