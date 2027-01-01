import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, isDatabaseConfigured } from "@/db";
import { getActiveWorkspaceContext } from "@/lib/auth";
import { sppgProfiles } from "@/db/schema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const profileSchema = z.object({
  idSppg: z.string().max(64).default(""),
  namaLembaga: z.string().min(2).max(200),
  alamat: z.string().max(1000).default(""),
  kabKota: z.string().max(120).default(""),
  provinsi: z.string().max(120).default(""),
  namaKepala: z.string().max(160).default(""),
  namaAhliGizi: z.string().max(160).default(""),
  noTelepon: z.string().max(40).default(""),
  kopConfig: z
    .object({
      baris1: z.string().max(200).default(""),
      baris2: z.string().max(200).default(""),
      baris3: z.string().max(200).default(""),
      baris4: z.string().max(200).default(""),
    })
    .default({ baris1: "", baris2: "", baris3: "", baris4: "" }),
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
    const [profile] = await db
      .select()
      .from(sppgProfiles)
      .where(eq(sppgProfiles.id, ctx.sppgId))
      .limit(1);
    return NextResponse.json({ ok: true, profile: profile || null });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Gagal memuat profil SPPG." },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "DATABASE_URL belum diatur." },
      { status: 503 }
    );
  }
  try {
    const body = await req.json();
    const parsed = profileSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: "Validasi gagal.", issues: parsed.error.flatten() },
        { status: 400 }
      );
    }
    const ctx = await getActiveWorkspaceContext();
    const [updated] = await db
      .update(sppgProfiles)
      .set({
        idSppg: parsed.data.idSppg,
        namaLembaga: parsed.data.namaLembaga,
        alamat: parsed.data.alamat,
        kabKota: parsed.data.kabKota,
        provinsi: parsed.data.provinsi,
        namaKepala: parsed.data.namaKepala,
        namaAhliGizi: parsed.data.namaAhliGizi,
        noTelepon: parsed.data.noTelepon,
        kopConfig: parsed.data.kopConfig,
        updatedAt: new Date(),
      })
      .where(eq(sppgProfiles.id, ctx.sppgId))
      .returning();

    return NextResponse.json({ ok: true, profile: updated });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Gagal menyimpan profil SPPG." },
      { status: 500 }
    );
  }
}
