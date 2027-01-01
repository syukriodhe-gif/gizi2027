import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, isDatabaseConfigured } from "@/db";
import { getActiveWorkspaceContext } from "@/lib/auth";
import { syncArchiveEntryForDate } from "@/lib/archive";
import { ikssPhotos, ikssReports } from "@/db/schema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ikssSchema = z.object({
  tanggal: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  hariKe: z.coerce.number().int().min(1).default(1),
  sheetTitle: z.string().min(1).max(180),
  namaMenu: z.string().min(1).max(200),
  jumlahPm: z.coerce.number().int().min(0).default(0),
  energiKkal: z.coerce.number().min(0).default(0),
  proteinG: z.coerce.number().min(0).default(0),
  lemakG: z.coerce.number().min(0).default(0),
  karbohidratG: z.coerce.number().min(0).default(0),
  seratG: z.coerce.number().min(0).default(0),
  photoUrl: z.string().url().optional().or(z.literal("")),
  photoCaption: z.string().max(255).optional().default(""),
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

    const reports = tanggal
      ? await db
          .select()
          .from(ikssReports)
          .where(
            and(eq(ikssReports.sppgId, ctx.sppgId), eq(ikssReports.tanggal, tanggal))
          )
          .orderBy(desc(ikssReports.tanggal))
      : await db
          .select()
          .from(ikssReports)
          .where(eq(ikssReports.sppgId, ctx.sppgId))
          .orderBy(desc(ikssReports.tanggal));

    const results = await Promise.all(
      reports.map(async (r) => ({
        ...r,
        photos: await db
          .select()
          .from(ikssPhotos)
          .where(eq(ikssPhotos.ikssReportId, r.id)),
      }))
    );

    return NextResponse.json({ ok: true, reports: results });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Gagal memuat IKSS." },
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
    const parsed = ikssSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: "Data IKSS tidak valid.", issues: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const ctx = await getActiveWorkspaceContext();
    const d = parsed.data;
    const [report] = await db
      .insert(ikssReports)
      .values({
        sppgId: ctx.sppgId,
        tanggal: d.tanggal,
        hariKe: d.hariKe,
        sheetTitle: d.sheetTitle,
        namaMenu: d.namaMenu,
        jumlahPm: d.jumlahPm,
        energiKkal: d.energiKkal.toFixed(2),
        proteinG: d.proteinG.toFixed(2),
        lemakG: d.lemakG.toFixed(2),
        karbohidratG: d.karbohidratG.toFixed(2),
        seratG: d.seratG.toFixed(2),
      })
      .returning();

    if (d.photoUrl) {
      await db.insert(ikssPhotos).values({
        ikssReportId: report.id,
        imageUrl: d.photoUrl,
        caption: d.photoCaption || d.namaMenu,
        posted: true,
        postedAt: new Date(),
      });
    }

    await syncArchiveEntryForDate({
      sppgId: ctx.sppgId,
      tanggal: d.tanggal,
      userId: ctx.userId,
      source: "ikss",
      judulDokumen: `IKSS: ${d.sheetTitle} — ${d.namaMenu}`,
      payload: {
        namaMenu: d.namaMenu,
        jumlahPm: d.jumlahPm,
        energiKkal: d.energiKkal,
      },
    });

    return NextResponse.json({ ok: true, report }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Gagal menyimpan IKSS." },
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
  await db.delete(ikssReports).where(eq(ikssReports.id, id));
  return NextResponse.json({ ok: true });
}
