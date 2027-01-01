import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  archiveDocuments,
  archiveEntries,
  foodCostEntries,
  ikssReports,
  masterMenus,
  pmDailyLogs,
  purchaseOrders,
  sopRecords,
} from "@/db/schema";

export async function syncArchiveEntryForDate(params: {
  sppgId: string;
  tanggal: string;
  userId?: string;
  source?:
    | "pm"
    | "master_menu"
    | "nilai_gizi"
    | "food_cost"
    | "po_bahan"
    | "ikss"
    | "sop"
    | "lainnya";
  judulDokumen?: string;
  payload?: Record<string, unknown>;
}) {
  const { sppgId, tanggal } = params;

  const [pmRow, menuRow, fcAgg, poAgg, ikssCount, sopCount] = await Promise.all([
    db
      .select({
        totalPm: pmDailyLogs.totalPm,
        hariKe: pmDailyLogs.hariKe,
      })
      .from(pmDailyLogs)
      .where(and(eq(pmDailyLogs.sppgId, sppgId), eq(pmDailyLogs.tanggal, tanggal)))
      .limit(1),
    db
      .select({
        namaPaketMenu: masterMenus.namaPaketMenu,
        hariKe: masterMenus.hariKe,
      })
      .from(masterMenus)
      .where(and(eq(masterMenus.sppgId, sppgId), eq(masterMenus.tanggal, tanggal)))
      .limit(1),
    db
      .select({
        total: sql<string>`COALESCE(SUM(${foodCostEntries.totalBiayaAkhir}), 0)::text`,
        count: sql<number>`COUNT(*)::int`,
      })
      .from(foodCostEntries)
      .where(
        and(eq(foodCostEntries.sppgId, sppgId), eq(foodCostEntries.tanggal, tanggal))
      ),
    db
      .select({
        total: sql<string>`COALESCE(SUM(${purchaseOrders.totalBelanja}), 0)::text`,
        count: sql<number>`COUNT(*)::int`,
      })
      .from(purchaseOrders)
      .where(
        and(eq(purchaseOrders.sppgId, sppgId), eq(purchaseOrders.tanggal, tanggal))
      ),
    db
      .select({ count: sql<number>`COUNT(*)::int` })
      .from(ikssReports)
      .where(and(eq(ikssReports.sppgId, sppgId), eq(ikssReports.tanggal, tanggal))),
    db
      .select({ count: sql<number>`COUNT(*)::int` })
      .from(sopRecords)
      .where(and(eq(sopRecords.sppgId, sppgId), eq(sopRecords.tanggal, tanggal))),
  ]);

  const modulTerisi: string[] = [];
  if (pmRow.length > 0) modulTerisi.push("PM");
  if (menuRow.length > 0) modulTerisi.push("Menu");
  if ((fcAgg[0]?.count ?? 0) > 0) modulTerisi.push("Food Cost");
  if ((poAgg[0]?.count ?? 0) > 0) modulTerisi.push("PO");
  if ((ikssCount[0]?.count ?? 0) > 0) modulTerisi.push("IKSS");
  if ((sopCount[0]?.count ?? 0) > 0) modulTerisi.push("SOP");

  const hariKe = menuRow[0]?.hariKe || pmRow[0]?.hariKe || 1;
  const ringkasan = menuRow[0]?.namaPaketMenu
    ? `Menu: ${menuRow[0].namaPaketMenu}`
    : `Tercatat ${modulTerisi.length} panel pada ${tanggal}`;

  await db
    .insert(archiveEntries)
    .values({
      sppgId,
      tanggal,
      hariKe,
      ringkasan,
      totalPm: pmRow[0]?.totalPm ?? 0,
      totalFoodCost: String(fcAgg[0]?.total ?? "0"),
      totalPo: String(poAgg[0]?.total ?? "0"),
      modulTerisi,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [archiveEntries.sppgId, archiveEntries.tanggal],
      set: {
        hariKe,
        ringkasan,
        totalPm: pmRow[0]?.totalPm ?? 0,
        totalFoodCost: String(fcAgg[0]?.total ?? "0"),
        totalPo: String(poAgg[0]?.total ?? "0"),
        modulTerisi,
        updatedAt: new Date(),
      },
    });

  if (params.source && params.judulDokumen && params.payload) {
    const [entry] = await db
      .select({ id: archiveEntries.id })
      .from(archiveEntries)
      .where(
        and(eq(archiveEntries.sppgId, sppgId), eq(archiveEntries.tanggal, tanggal))
      )
      .limit(1);

    if (entry) {
      await db.insert(archiveDocuments).values({
        archiveEntryId: entry.id,
        createdByUserId: params.userId || null,
        source: params.source,
        judulDokumen: params.judulDokumen,
        format: "snapshot",
        payload: params.payload,
      });
    }
  }
}
