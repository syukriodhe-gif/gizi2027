import { NextResponse } from "next/server";
import { asc } from "drizzle-orm";
import { db, isDatabaseConfigured } from "@/db";
import { juknisAkgStandards } from "@/db/schema";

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
    const standards = await db
      .select()
      .from(juknisAkgStandards)
      .orderBy(asc(juknisAkgStandards.nomorUrut));
    return NextResponse.json({ ok: true, standards });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Gagal memuat rujukan juknis." },
      { status: 500 }
    );
  }
}
