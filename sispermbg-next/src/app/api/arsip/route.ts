import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { db, isDatabaseConfigured } from "@/db";
import { getActiveWorkspaceContext } from "@/lib/auth";
import { archiveEntries } from "@/db/schema";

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
    const dates = await db
      .select()
      .from(archiveEntries)
      .where(eq(archiveEntries.sppgId, ctx.sppgId))
      .orderBy(desc(archiveEntries.tanggal));

    return NextResponse.json({ ok: true, dates });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Gagal memuat daftar tanggal arsip." },
      { status: 500 }
    );
  }
}
