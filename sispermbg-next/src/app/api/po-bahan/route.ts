import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, isDatabaseConfigured } from "@/db";
import { getActiveWorkspaceContext } from "@/lib/auth";
import { syncArchiveEntryForDate } from "@/lib/archive";
import { purchaseOrderItems, purchaseOrders } from "@/db/schema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const poItemSchema = z.object({
  tkpiItemId: z.string().uuid().optional().nullable(),
  namaBahan: z.string().min(1).max(200),
  satuan: z.string().max(40).default("Kg"),
  qty: z.coerce.number().min(0),
  hargaSatuan: z.coerce.number().min(0),
  keterangan: z.string().max(255).default(""),
});

const createPoSchema = z.object({
  nomorPo: z.string().min(1).max(80),
  tanggal: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  jenis: z.enum(["otomatis", "bahan_baku", "bumbu", "custom"]).default("bahan_baku"),
  judulLembar: z.string().min(1).max(200),
  kepada: z.string().max(200).default(""),
  status: z.enum(["draft", "diajukan", "disetujui", "selesai"]).default("draft"),
  catatan: z.string().max(1000).default(""),
  items: z.array(poItemSchema).min(1),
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

    const orders = tanggal
      ? await db
          .select()
          .from(purchaseOrders)
          .where(
            and(
              eq(purchaseOrders.sppgId, ctx.sppgId),
              eq(purchaseOrders.tanggal, tanggal)
            )
          )
          .orderBy(desc(purchaseOrders.tanggal))
      : await db
          .select()
          .from(purchaseOrders)
          .where(eq(purchaseOrders.sppgId, ctx.sppgId))
          .orderBy(desc(purchaseOrders.tanggal));

    const results = await Promise.all(
      orders.map(async (po) => ({
        ...po,
        items: await db
          .select()
          .from(purchaseOrderItems)
          .where(eq(purchaseOrderItems.purchaseOrderId, po.id)),
      }))
    );

    return NextResponse.json({ ok: true, orders: results });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Gagal memuat PO Bahan Baku." },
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
    const parsed = createPoSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: "Data PO tidak valid.", issues: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const ctx = await getActiveWorkspaceContext();
    const computedItems = parsed.data.items.map((item) => ({
      ...item,
      subtotal: Number((item.qty * item.hargaSatuan).toFixed(2)),
    }));
    const totalBelanja = computedItems.reduce((acc, it) => acc + it.subtotal, 0);

    const [created] = await db
      .insert(purchaseOrders)
      .values({
        sppgId: ctx.sppgId,
        nomorPo: parsed.data.nomorPo,
        tanggal: parsed.data.tanggal,
        jenis: parsed.data.jenis,
        judulLembar: parsed.data.judulLembar,
        kepada: parsed.data.kepada,
        status: parsed.data.status,
        totalBelanja: totalBelanja.toFixed(2),
        catatan: parsed.data.catatan,
      })
      .returning();

    await db.insert(purchaseOrderItems).values(
      computedItems.map((it) => ({
        purchaseOrderId: created.id,
        tkpiItemId: it.tkpiItemId || null,
        namaBahan: it.namaBahan,
        satuan: it.satuan,
        qty: it.qty.toFixed(3),
        hargaSatuan: it.hargaSatuan.toFixed(2),
        subtotal: it.subtotal.toFixed(2),
        keterangan: it.keterangan,
      }))
    );

    await syncArchiveEntryForDate({
      sppgId: ctx.sppgId,
      tanggal: parsed.data.tanggal,
      userId: ctx.userId,
      source: "po_bahan",
      judulDokumen: `PO ${parsed.data.nomorPo} — ${parsed.data.judulLembar}`,
      payload: { nomorPo: parsed.data.nomorPo, totalBelanja, itemCount: computedItems.length },
    });

    return NextResponse.json(
      { ok: true, order: { ...created, items: computedItems } },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Gagal menyimpan PO." },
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
  await db.delete(purchaseOrders).where(eq(purchaseOrders.id, id));
  return NextResponse.json({ ok: true });
}
