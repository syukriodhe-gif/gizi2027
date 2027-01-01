import { NextRequest, NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, isDatabaseConfigured } from "@/db";
import { getActiveWorkspaceContext } from "@/lib/auth";
import { calculateFromTkpi } from "@/lib/nutrition";
import { sandboxIngredients, sandboxSimulations, tkpiItems } from "@/db/schema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createSimulationSchema = z.object({
  namaSimulasi: z.string().min(1).max(200),
  sasaranId: z.string().uuid().optional().nullable(),
  ingredients: z
    .array(
      z.object({
        tkpiItemId: z.string().uuid(),
        gramasi: z.coerce.number().positive().max(10000),
      })
    )
    .min(1),
});

export async function GET() {
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "DATABASE_URL belum diatur." },
      { status: 503 }
    );
  }
  try {
    const ctx = await getActiveWorkspaceContext();
    const simulations = await db
      .select()
      .from(sandboxSimulations)
      .where(eq(sandboxSimulations.sppgId, ctx.sppgId))
      .orderBy(desc(sandboxSimulations.createdAt));

    const results = await Promise.all(
      simulations.map(async (sim) => ({
        ...sim,
        ingredients: await db
          .select()
          .from(sandboxIngredients)
          .where(eq(sandboxIngredients.simulationId, sim.id)),
      }))
    );

    return NextResponse.json({ ok: true, simulations: results });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Gagal memuat simulasi." },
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
    const parsed = createSimulationSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: "Data simulasi tidak valid.", issues: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const ctx = await getActiveWorkspaceContext();
    let beratTotal = 0;
    let energi = 0;
    let protein = 0;
    let lemak = 0;
    let karbo = 0;
    let serat = 0;

    const resolvedItems: Array<{
      tkpiItemId: string;
      namaBahan: string;
      gramasi: string;
    }> = [];

    for (const ing of parsed.data.ingredients) {
      const [tkpi] = await db
        .select()
        .from(tkpiItems)
        .where(eq(tkpiItems.id, ing.tkpiItemId))
        .limit(1);
      if (!tkpi) continue;

      const calc = calculateFromTkpi(
        {
          bddPct: Number(tkpi.bddPct),
          energiKkal: Number(tkpi.energiKkal),
          proteinG: Number(tkpi.proteinG),
          lemakG: Number(tkpi.lemakG),
          karbohidratG: Number(tkpi.karbohidratG),
          seratG: Number(tkpi.seratG),
          hargaDefaultPerKg: Number(tkpi.hargaDefaultPerKg),
        },
        ing.gramasi
      );
      beratTotal += calc.beratBersihG;
      energi += calc.energiKkal;
      protein += calc.proteinG;
      lemak += calc.lemakG;
      karbo += calc.karbohidratG;
      serat += calc.seratG;

      resolvedItems.push({
        tkpiItemId: tkpi.id,
        namaBahan: tkpi.namaBahan,
        gramasi: calc.beratBersihG.toFixed(2),
      });
    }

    const [created] = await db
      .insert(sandboxSimulations)
      .values({
        sppgId: ctx.sppgId,
        namaSimulasi: parsed.data.namaSimulasi,
        sasaranId: parsed.data.sasaranId || null,
        beratTotalG: beratTotal.toFixed(2),
        energiKkal: energi.toFixed(2),
        proteinG: protein.toFixed(2),
        lemakG: lemak.toFixed(2),
        karbohidratG: karbo.toFixed(2),
        seratG: serat.toFixed(2),
      })
      .returning();

    if (resolvedItems.length > 0) {
      await db.insert(sandboxIngredients).values(
        resolvedItems.map((ri) => ({
          simulationId: created.id,
          tkpiItemId: ri.tkpiItemId,
          namaBahan: ri.namaBahan,
          gramasi: ri.gramasi,
        }))
      );
    }

    return NextResponse.json(
      { ok: true, simulation: { ...created, ingredients: resolvedItems } },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Gagal menyimpan simulasi." },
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
  const id = req.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ ok: false, error: "ID wajib diisi." }, { status: 400 });
  }
  await db.delete(sandboxSimulations).where(eq(sandboxSimulations.id, id));
  return NextResponse.json({ ok: true });
}
