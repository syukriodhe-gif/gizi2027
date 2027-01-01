import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, isDatabaseConfigured } from "@/db";
import { getActiveWorkspaceContext } from "@/lib/auth";
import { syncArchiveEntryForDate } from "@/lib/archive";
import { masterMenus, menuItems } from "@/db/schema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const menuItemSchema = z.object({
  sasaranId: z.string().uuid().nullable().optional(),
  porsiTipe: z.enum(["kecil", "besar", "gabungan"]).default("besar"),
  kategoriHidangan: z.string().max(80).default("lauk_utama"),
  namaHidangan: z.string().min(1).max(200),
  jumlahPm: z.coerce.number().int().min(0).default(0),
});

const masterMenuSaveSchema = z.object({
  tanggal: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  hariKe: z.coerce.number().int().min(1).max(366).default(1),
  namaPaketMenu: z.string().min(1).max(200),
  siklusLabel: z.string().max(80).default(""),
  items: z.array(menuItemSchema).default([]),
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
          .orderBy(desc(masterMenus.tanggal))
      : await db
          .select()
          .from(masterMenus)
          .where(eq(masterMenus.sppgId, ctx.sppgId))
          .orderBy(desc(masterMenus.tanggal));

    const results = await Promise.all(
      menus.map(async (menu) => ({
        ...menu,
        items: await db
          .select()
          .from(menuItems)
          .where(eq(menuItems.masterMenuId, menu.id)),
      }))
    );

    return NextResponse.json({ ok: true, menus: results });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Gagal memuat Master Menu." },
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
    const parsed = masterMenuSaveSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: "Input Master Menu tidak valid.", issues: parsed.error.flatten() },
        { status: 400 }
      );
    }
    const ctx = await getActiveWorkspaceContext();
    const { tanggal, hariKe, namaPaketMenu, siklusLabel, items } = parsed.data;

    await db
      .insert(masterMenus)
      .values({
        sppgId: ctx.sppgId,
        tanggal,
        hariKe,
        namaPaketMenu,
        siklusLabel,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [masterMenus.sppgId, masterMenus.tanggal],
        set: {
          hariKe,
          namaPaketMenu,
          siklusLabel,
          updatedAt: new Date(),
        },
      });

    const [savedMenu] = await db
      .select()
      .from(masterMenus)
      .where(
        and(eq(masterMenus.sppgId, ctx.sppgId), eq(masterMenus.tanggal, tanggal))
      )
      .limit(1);

    await db.delete(menuItems).where(eq(menuItems.masterMenuId, savedMenu.id));
    const insertedItems =
      items.length > 0
        ? await db
            .insert(menuItems)
            .values(
              items.map((item, idx) => ({
                masterMenuId: savedMenu.id,
                sasaranId: item.sasaranId || null,
                porsiTipe: item.porsiTipe,
                kategoriHidangan: item.kategoriHidangan,
                namaHidangan: item.namaHidangan,
                jumlahPm: item.jumlahPm,
                urutan: idx + 1,
              }))
            )
            .returning()
        : [];

    await syncArchiveEntryForDate({
      sppgId: ctx.sppgId,
      tanggal,
      userId: ctx.userId,
      source: "master_menu",
      judulDokumen: `Master Menu: ${namaPaketMenu}`,
      payload: { namaPaketMenu, siklusLabel, itemsCount: insertedItems.length },
    });

    return NextResponse.json({
      ok: true,
      menu: { ...savedMenu, items: insertedItems },
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Gagal menyimpan Master Menu." },
      { status: 500 }
    );
  }
}
