import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, isDatabaseConfigured } from "@/db";
import { getActiveWorkspaceContext } from "@/lib/auth";
import { syncArchiveEntryForDate } from "@/lib/archive";
import { calculateFromTkpi, evaluateAkgStatus } from "@/lib/nutrition";
import {
  foodCostEntries,
  juknisAkgStandards,
  masterMenus,
  menuItemIngredients,
  menuItems,
  menuNutritionSummaries,
  tkpiItems,
} from "@/db/schema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const addIngredientSchema = z.object({
  menuItemId: z.string().uuid(),
  tkpiItemId: z.string().uuid().optional().nullable(),
  namaBahan: z.string().min(1).max(200),
  beratBersihG: z.coerce.number().positive().max(10000),
  hargaPerKg: z.coerce.number().min(0).optional(),
  bumbuPct: z.coerce.number().min(0).max(100).default(10),
});

export async function GET(req: NextRequest) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "DATABASE_URL belum diatur." },
      { status: 503 }
    );
  }
  try {
    const ctx = await getActiveWorkspaceContext();
    const tanggal = req.nextUrl.searchParams.get("tanggal");

    const menus = tanggal
      ? await db
          .select()
          .from(masterMenus)
          .where(
            and(eq(masterMenus.sppgId, ctx.sppgId), eq(masterMenus.tanggal, tanggal))
          )
      : await db
          .select()
          .from(masterMenus)
          .where(eq(masterMenus.sppgId, ctx.sppgId))
          .orderBy(desc(masterMenus.tanggal))
          .limit(10);

    const payload = await Promise.all(
      menus.map(async (menu) => {
        const items = await db
          .select()
          .from(menuItems)
          .where(eq(menuItems.masterMenuId, menu.id));
        const itemsWithIngredients = await Promise.all(
          items.map(async (it) => ({
            ...it,
            ingredients: await db
              .select()
              .from(menuItemIngredients)
              .where(eq(menuItemIngredients.menuItemId, it.id)),
          }))
        );
        const summaries = await db
          .select()
          .from(menuNutritionSummaries)
          .where(eq(menuNutritionSummaries.masterMenuId, menu.id));
        return { ...menu, items: itemsWithIngredients, summaries };
      })
    );

    return NextResponse.json({ ok: true, menus: payload });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Gagal memuat nilai gizi." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "DATABASE_URL belum diatur." },
      { status: 503 }
    );
  }
  try {
    const body = await req.json();
    const parsed = addIngredientSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: "Input bahan tidak valid.", issues: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const ctx = await getActiveWorkspaceContext();
    const { menuItemId, tkpiItemId, namaBahan, beratBersihG, hargaPerKg, bumbuPct } =
      parsed.data;

    const [item] = await db
      .select()
      .from(menuItems)
      .where(eq(menuItems.id, menuItemId))
      .limit(1);
    if (!item) {
      return NextResponse.json(
        { ok: false, error: "Hidangan tidak ditemukan." },
        { status: 404 }
      );
    }

    const [menu] = await db
      .select()
      .from(masterMenus)
      .where(
        and(eq(masterMenus.id, item.masterMenuId), eq(masterMenus.sppgId, ctx.sppgId))
      )
      .limit(1);
    if (!menu) {
      return NextResponse.json(
        { ok: false, error: "Akses menu ditolak." },
        { status: 403 }
      );
    }

    const [tkpi] = tkpiItemId
      ? await db
          .select()
          .from(tkpiItems)
          .where(eq(tkpiItems.id, tkpiItemId))
          .limit(1)
      : [];

    const calc = calculateFromTkpi(
      tkpi
        ? {
            bddPct: Number(tkpi.bddPct),
            energiKkal: Number(tkpi.energiKkal),
            proteinG: Number(tkpi.proteinG),
            lemakG: Number(tkpi.lemakG),
            karbohidratG: Number(tkpi.karbohidratG),
            seratG: Number(tkpi.seratG),
            hargaDefaultPerKg: Number(tkpi.hargaDefaultPerKg),
          }
        : {
            bddPct: 100,
            energiKkal: 0,
            proteinG: 0,
            lemakG: 0,
            karbohidratG: 0,
            seratG: 0,
            hargaDefaultPerKg: 0,
          },
      beratBersihG,
      hargaPerKg
    );

    const [inserted] = await db
      .insert(menuItemIngredients)
      .values({
        menuItemId,
        tkpiItemId: tkpi?.id || null,
        namaBahan: namaBahan || tkpi?.namaBahan || "Bahan",
        beratBersihG: String(calc.beratBersihG),
        beratKotorG: String(calc.beratKotorG),
        hargaPerKg: String(hargaPerKg ?? tkpi?.hargaDefaultPerKg ?? 0),
        biayaPorsi: String(calc.biayaPorsi),
        energiKkal: String(calc.energiKkal),
        proteinG: String(calc.proteinG),
        lemakG: String(calc.lemakG),
        karbohidratG: String(calc.karbohidratG),
        seratG: String(calc.seratG),
      })
      .returning();

    // Recalculate summary for this masterMenu + sasaran + porsiTipe
    const allItems = await db
      .select()
      .from(menuItems)
      .where(
        and(
          eq(menuItems.masterMenuId, menu.id),
          eq(menuItems.porsiTipe, item.porsiTipe)
        )
      );

    let totalEnergi = 0;
    let totalProtein = 0;
    let totalLemak = 0;
    let totalKarbo = 0;
    let totalSerat = 0;
    let totalBiaya = 0;

    for (const mi of allItems) {
      const ings = await db
        .select()
        .from(menuItemIngredients)
        .where(eq(menuItemIngredients.menuItemId, mi.id));
      for (const ing of ings) {
        totalEnergi += Number(ing.energiKkal);
        totalProtein += Number(ing.proteinG);
        totalLemak += Number(ing.lemakG);
        totalKarbo += Number(ing.karbohidratG);
        totalSerat += Number(ing.seratG);
        totalBiaya += Number(ing.biayaPorsi);
      }
    }

    const [std] = item.sasaranId
      ? await db
          .select()
          .from(juknisAkgStandards)
          .where(eq(juknisAkgStandards.id, item.sasaranId))
          .limit(1)
      : [];

    const statusAkg = evaluateAkgStatus(
      {
        energiKkal: totalEnergi,
        proteinG: totalProtein,
        lemakG: totalLemak,
        karbohidratG: totalKarbo,
      },
      std
        ? {
            energiMin: Number(std.energiMin),
            energiMax: Number(std.energiMax),
            proteinMin: Number(std.proteinMin),
            proteinMax: Number(std.proteinMax),
            lemakMin: Number(std.lemakMin),
            lemakMax: Number(std.lemakMax),
            karbohidratMin: Number(std.karbohidratMin),
            karbohidratMax: Number(std.karbohidratMax),
          }
        : null
    );

    const existingSummary = await db
      .select({ id: menuNutritionSummaries.id })
      .from(menuNutritionSummaries)
      .where(
        and(
          eq(menuNutritionSummaries.masterMenuId, menu.id),
          eq(menuNutritionSummaries.porsiTipe, item.porsiTipe)
        )
      )
      .limit(1);

    if (existingSummary[0]) {
      await db
        .update(menuNutritionSummaries)
        .set({
          totalEnergiKkal: totalEnergi.toFixed(2),
          totalProteinG: totalProtein.toFixed(2),
          totalLemakG: totalLemak.toFixed(2),
          totalKarbohidratG: totalKarbo.toFixed(2),
          totalSeratG: totalSerat.toFixed(2),
          totalBiayaPerPorsi: totalBiaya.toFixed(2),
          statusAkg,
          updatedAt: new Date(),
        })
        .where(eq(menuNutritionSummaries.id, existingSummary[0].id));
    } else {
      await db.insert(menuNutritionSummaries).values({
        masterMenuId: menu.id,
        sasaranId: item.sasaranId || null,
        porsiTipe: item.porsiTipe,
        totalEnergiKkal: totalEnergi.toFixed(2),
        totalProteinG: totalProtein.toFixed(2),
        totalLemakG: totalLemak.toFixed(2),
        totalKarbohidratG: totalKarbo.toFixed(2),
        totalSeratG: totalSerat.toFixed(2),
        totalBiayaPerPorsi: totalBiaya.toFixed(2),
        statusAkg,
      });
    }

    const porsiTotal = Math.max(1, item.jumlahPm || 1);
    const totalBiayaAkhir = totalBiaya * porsiTotal * (1 + bumbuPct / 100);
    await db.insert(foodCostEntries).values({
      sppgId: ctx.sppgId,
      masterMenuId: menu.id,
      tanggal: menu.tanggal,
      kelompokBahan: item.namaHidangan,
      totalPorsi: String(porsiTotal),
      totalBiayaBahan: (totalBiaya * porsiTotal).toFixed(2),
      biayaBumbuPersen: bumbuPct.toFixed(2),
      totalBiayaAkhir: totalBiayaAkhir.toFixed(2),
    });

    await syncArchiveEntryForDate({
      sppgId: ctx.sppgId,
      tanggal: menu.tanggal,
      userId: ctx.userId,
    });

    return NextResponse.json({
      ok: true,
      ingredient: inserted,
      summary: {
        totalEnergiKkal: totalEnergi,
        totalProteinG: totalProtein,
        totalLemakG: totalLemak,
        totalKarbohidratG: totalKarbo,
        totalSeratG: totalSerat,
        totalBiayaPerPorsi: totalBiaya,
        statusAkg,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Gagal menyimpan bahan." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "DATABASE_URL belum diatur." },
      { status: 503 }
    );
  }
  try {
    const id = req.nextUrl.searchParams.get("id");
    if (!id) {
      return NextResponse.json({ ok: false, error: "ID bahan wajib diisi." }, { status: 400 });
    }
    await db.delete(menuItemIngredients).where(eq(menuItemIngredients.id, id));
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Gagal menghapus bahan." },
      { status: 500 }
    );
  }
}
