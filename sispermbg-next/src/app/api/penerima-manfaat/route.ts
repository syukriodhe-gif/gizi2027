import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, isDatabaseConfigured } from "@/db";
import { getActiveWorkspaceContext } from "@/lib/auth";
import { syncArchiveEntryForDate } from "@/lib/archive";
import { pmDailyLogs, pmUnits } from "@/db/schema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const pmUnitSchema = z.object({
  namaUnit: z.string().min(1).max(180),
  tipeUnit: z.string().max(40).default("sekolah"),
  kategoriSasaran: z.string().min(1).max(120),
  porsiKecil: z.coerce.number().int().min(0).default(0),
  porsiBesar: z.coerce.number().int().min(0).default(0),
  alergiKecil: z.coerce.number().int().min(0).default(0),
  alergiBesar: z.coerce.number().int().min(0).default(0),
  sampel: z.coerce.number().int().min(0).default(0),
});

const pmSaveSchema = z.object({
  tanggal: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  hariKe: z.coerce.number().int().min(1).max(366).default(1),
  catatan: z.string().max(1000).default(""),
  units: z.array(pmUnitSchema).default([]),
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

    const logs = tanggal
      ? await db
          .select()
          .from(pmDailyLogs)
          .where(
            and(eq(pmDailyLogs.sppgId, ctx.sppgId), eq(pmDailyLogs.tanggal, tanggal))
          )
          .orderBy(desc(pmDailyLogs.tanggal))
      : await db
          .select()
          .from(pmDailyLogs)
          .where(eq(pmDailyLogs.sppgId, ctx.sppgId))
          .orderBy(desc(pmDailyLogs.tanggal));

    const results = await Promise.all(
      logs.map(async (log) => ({
        ...log,
        units: await db.select().from(pmUnits).where(eq(pmUnits.pmLogId, log.id)),
      }))
    );

    return NextResponse.json({ ok: true, logs: results });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Gagal memuat data PM." },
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
    const parsed = pmSaveSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: "Input data PM tidak valid.", issues: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const ctx = await getActiveWorkspaceContext();
    const { tanggal, hariKe, catatan, units } = parsed.data;

    let totalKecil = 0;
    let totalBesar = 0;
    let totalAlergi = 0;
    let totalSampel = 0;

    const computedUnits = units.map((u) => {
      const unitTotal =
        u.porsiKecil + u.porsiBesar + u.alergiKecil + u.alergiBesar + u.sampel;
      totalKecil += u.porsiKecil;
      totalBesar += u.porsiBesar;
      totalAlergi += u.alergiKecil + u.alergiBesar;
      totalSampel += u.sampel;
      return { ...u, total: unitTotal };
    });

    const totalPm = totalKecil + totalBesar + totalAlergi + totalSampel;

    await db
      .insert(pmDailyLogs)
      .values({
        sppgId: ctx.sppgId,
        tanggal,
        hariKe,
        totalKecil,
        totalBesar,
        totalAlergi,
        totalSampel,
        totalPm,
        catatan,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [pmDailyLogs.sppgId, pmDailyLogs.tanggal],
        set: {
          hariKe,
          totalKecil,
          totalBesar,
          totalAlergi,
          totalSampel,
          totalPm,
          catatan,
          updatedAt: new Date(),
        },
      });

    const [savedLog] = await db
      .select()
      .from(pmDailyLogs)
      .where(
        and(eq(pmDailyLogs.sppgId, ctx.sppgId), eq(pmDailyLogs.tanggal, tanggal))
      )
      .limit(1);

    await db.delete(pmUnits).where(eq(pmUnits.pmLogId, savedLog.id));
    if (computedUnits.length > 0) {
      await db.insert(pmUnits).values(
        computedUnits.map((u) => ({
          pmLogId: savedLog.id,
          namaUnit: u.namaUnit,
          tipeUnit: u.tipeUnit,
          kategoriSasaran: u.kategoriSasaran,
          porsiKecil: u.porsiKecil,
          porsiBesar: u.porsiBesar,
          alergiKecil: u.alergiKecil,
          alergiBesar: u.alergiBesar,
          sampel: u.sampel,
          total: u.total,
        }))
      );
    }

    await syncArchiveEntryForDate({
      sppgId: ctx.sppgId,
      tanggal,
      userId: ctx.userId,
      source: "pm",
      judulDokumen: `Update PM (${tanggal})`,
      payload: { totalPm, totalKecil, totalBesar, totalAlergi, totalSampel, unitsCount: computedUnits.length },
    });

    return NextResponse.json({
      ok: true,
      log: { ...savedLog, units: computedUnits },
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Gagal menyimpan data PM." },
      { status: 500 }
    );
  }
}
