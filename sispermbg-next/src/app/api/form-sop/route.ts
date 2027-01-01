import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, isDatabaseConfigured } from "@/db";
import { getActiveWorkspaceContext } from "@/lib/auth";
import { syncArchiveEntryForDate } from "@/lib/archive";
import { sopOrganoleptikItems, sopRecords } from "@/db/schema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const sopSchema = z.object({
  tanggal: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  planTitle: z.string().min(1).max(200),
  organoleptikPemeriksa: z.string().max(160).default(""),
  organoleptikKesimpulan: z.string().max(500).default(""),
  sampelPetugas: z.string().max(160).default(""),
  penyimpananKode: z.string().max(80).default(""),
  penyimpananKondisi: z.string().max(120).default(""),
  items: z
    .array(
      z.object({
        namaHidangan: z.string().min(1).max(200),
        rasa: z.string().max(40).default("Baik"),
        warna: z.string().max(40).default("Baik"),
        aroma: z.string().max(40).default("Baik"),
        tekstur: z.string().max(40).default("Baik"),
        waktuUji: z.string().max(40).default(""),
        keterangan: z.string().max(300).default(""),
      })
    )
    .default([]),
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

    const records = tanggal
      ? await db
          .select()
          .from(sopRecords)
          .where(
            and(eq(sopRecords.sppgId, ctx.sppgId), eq(sopRecords.tanggal, tanggal))
          )
          .orderBy(desc(sopRecords.tanggal))
      : await db
          .select()
          .from(sopRecords)
          .where(eq(sopRecords.sppgId, ctx.sppgId))
          .orderBy(desc(sopRecords.tanggal));

    const results = await Promise.all(
      records.map(async (r) => ({
        ...r,
        organoleptikItems: await db
          .select()
          .from(sopOrganoleptikItems)
          .where(eq(sopOrganoleptikItems.sopRecordId, r.id)),
      }))
    );

    return NextResponse.json({ ok: true, records: results });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Gagal memuat Form SOP." },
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
    const parsed = sopSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: "Data SOP tidak valid.", issues: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const ctx = await getActiveWorkspaceContext();
    const d = parsed.data;
    const [created] = await db
      .insert(sopRecords)
      .values({
        sppgId: ctx.sppgId,
        tanggal: d.tanggal,
        planTitle: d.planTitle,
        organoleptikPemeriksa: d.organoleptikPemeriksa,
        organoleptikKesimpulan: d.organoleptikKesimpulan,
        sampelPetugas: d.sampelPetugas,
        penyimpananKode: d.penyimpananKode,
        penyimpananKondisi: d.penyimpananKondisi,
      })
      .returning();

    if (d.items.length > 0) {
      await db.insert(sopOrganoleptikItems).values(
        d.items.map((it) => ({
          sopRecordId: created.id,
          namaHidangan: it.namaHidangan,
          rasa: it.rasa,
          warna: it.warna,
          aroma: it.aroma,
          tekstur: it.tekstur,
          waktuUji: it.waktuUji,
          keterangan: it.keterangan,
        }))
      );
    }

    await syncArchiveEntryForDate({
      sppgId: ctx.sppgId,
      tanggal: d.tanggal,
      userId: ctx.userId,
      source: "sop",
      judulDokumen: `Form SOP: ${d.planTitle}`,
      payload: {
        pemeriksa: d.organoleptikPemeriksa,
        kesimpulan: d.organoleptikKesimpulan,
        itemsCount: d.items.length,
      },
    });

    return NextResponse.json({ ok: true, record: created }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Gagal menyimpan Form SOP." },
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
  await db.delete(sopRecords).where(eq(sopRecords.id, id));
  return NextResponse.json({ ok: true });
}
