import { NextRequest, NextResponse } from "next/server";
import { asc, eq, ilike, or } from "drizzle-orm";
import { z } from "zod";
import { db, isDatabaseConfigured } from "@/db";
import { tkpiItems } from "@/db/schema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const tkpiCreateSchema = z.object({
  kodeBahan: z.string().min(1).max(40),
  namaBahan: z.string().min(1).max(200),
  kategori: z.string().min(1).max(100),
  bddPct: z.coerce.number().min(1).max(100).default(100),
  energiKkal: z.coerce.number().min(0).default(0),
  proteinG: z.coerce.number().min(0).default(0),
  lemakG: z.coerce.number().min(0).default(0),
  karbohidratG: z.coerce.number().min(0).default(0),
  seratG: z.coerce.number().min(0).default(0),
  hargaDefaultPerKg: z.coerce.number().min(0).default(0),
});

export async function GET(req: NextRequest) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "DATABASE_URL belum diatur." },
      { status: 503 }
    );
  }
  try {
    const q = (req.nextUrl.searchParams.get("q") || "").trim();
    const items = q
      ? await db
          .select()
          .from(tkpiItems)
          .where(
            or(
              ilike(tkpiItems.namaBahan, `%${q}%`),
              ilike(tkpiItems.kodeBahan, `%${q}%`),
              ilike(tkpiItems.kategori, `%${q}%`)
            )
          )
          .orderBy(asc(tkpiItems.namaBahan))
      : await db.select().from(tkpiItems).orderBy(asc(tkpiItems.namaBahan));

    return NextResponse.json({ ok: true, items });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Gagal memuat TKPI 2020." },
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
    const parsed = tkpiCreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: "Input bahan TKPI tidak valid.", issues: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const [created] = await db
      .insert(tkpiItems)
      .values({
        kodeBahan: d.kodeBahan.toUpperCase(),
        namaBahan: d.namaBahan,
        kategori: d.kategori,
        bddPct: d.bddPct.toFixed(2),
        energiKkal: d.energiKkal.toFixed(2),
        proteinG: d.proteinG.toFixed(2),
        lemakG: d.lemakG.toFixed(2),
        karbohidratG: d.karbohidratG.toFixed(2),
        seratG: d.seratG.toFixed(2),
        hargaDefaultPerKg: d.hargaDefaultPerKg.toFixed(2),
      })
      .returning();

    return NextResponse.json({ ok: true, item: created }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Gagal menambah bahan TKPI." },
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
  await db.delete(tkpiItems).where(eq(tkpiItems.id, id));
  return NextResponse.json({ ok: true });
}
