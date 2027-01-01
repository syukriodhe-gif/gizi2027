"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus, Save, ShoppingCart, Trash2 } from "lucide-react";
import { DataCard } from "@/components/ui/DataCard";
import { DateFilterBar } from "@/components/ui/DateFilterBar";
import { formatIndonesianDate, formatRupiah, todayIsoDate } from "@/lib/format";

interface PoLineItem {
  id?: string;
  namaBahan: string;
  satuan: string;
  qty: string | number;
  hargaSatuan: string | number;
  subtotal?: string | number;
  keterangan: string;
}

interface PurchaseOrderRecord {
  id: string;
  nomorPo: string;
  tanggal: string;
  jenis: "otomatis" | "bahan_baku" | "bumbu" | "custom";
  judulLembar: string;
  kepada: string;
  status: "draft" | "diajukan" | "disetujui" | "selesai";
  totalBelanja: string | number;
  catatan: string;
  items: PoLineItem[];
}

const STATUS_STYLE: Record<PurchaseOrderRecord["status"], string> = {
  draft: "bg-slate-100 text-slate-700",
  diajukan: "bg-amber-100 text-amber-800",
  disetujui: "bg-sky-100 text-sky-800",
  selesai: "bg-emerald-100 text-emerald-800",
};

const JENIS_LABEL: Record<PurchaseOrderRecord["jenis"], string> = {
  otomatis: "Otomatis",
  bahan_baku: "Bahan Baku",
  bumbu: "Bumbu & Pelengkap",
  custom: "Khusus",
};

function createEmptyItem(): PoLineItem {
  return { namaBahan: "", satuan: "Kg", qty: 1, hargaSatuan: 0, keterangan: "" };
}

export default function PoBahanPage() {
  const [tanggalFilter, setTanggalFilter] = useState<string>("");
  const [orders, setOrders] = useState<PurchaseOrderRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const [tanggal, setTanggal] = useState<string>(todayIsoDate());
  const [nomorPo, setNomorPo] = useState<string>(`PO/${new Date().getFullYear()}/001`);
  const [jenis, setJenis] = useState<PurchaseOrderRecord["jenis"]>("bahan_baku");
  const [judulLembar, setJudulLembar] = useState<string>("Pengadaan Bahan Baku Harian");
  const [kepada, setKepada] = useState<string>("");
  const [status, setStatus] = useState<PurchaseOrderRecord["status"]>("draft");
  const [catatan, setCatatan] = useState<string>("");
  const [items, setItems] = useState<PoLineItem[]>([createEmptyItem()]);

  const loadOrders = useCallback(async (tgl: string) => {
    setLoading(true);
    setFeedback(null);
    try {
      const url = tgl ? `/api/po-bahan?tanggal=${encodeURIComponent(tgl)}` : "/api/po-bahan";
      const res = await fetch(url);
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setFeedback({ type: "err", text: data.error || "Gagal memuat PO Bahan Baku." });
        setOrders([]);
      } else {
        setOrders(data.orders || []);
      }
    } catch {
      setFeedback({ type: "err", text: "Tidak dapat terhubung ke server." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOrders(tanggalFilter);
  }, [tanggalFilter, loadOrders]);

  const draftTotal = items.reduce(
    (sum, item) => sum + (Number(item.qty) || 0) * (Number(item.hargaSatuan) || 0),
    0
  );

  function updateItem(index: number, patch: Partial<PoLineItem>) {
    setItems((prev) => prev.map((it, idx) => (idx === index ? { ...it, ...patch } : it)));
  }

  function addItemRow() {
    setItems((prev) => [...prev, createEmptyItem()]);
  }

  function removeItemRow(index: number) {
    setItems((prev) => (prev.length > 1 ? prev.filter((_, idx) => idx !== index) : prev));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);

    const validItems = items
      .filter((it) => it.namaBahan.trim().length > 0)
      .map((it) => ({
        namaBahan: it.namaBahan.trim(),
        satuan: it.satuan.trim() || "Kg",
        qty: Number(it.qty) || 0,
        hargaSatuan: Number(it.hargaSatuan) || 0,
        keterangan: it.keterangan.trim(),
      }));

    if (validItems.length === 0) {
      setFeedback({ type: "err", text: "Tambahkan minimal satu baris bahan baku." });
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/po-bahan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nomorPo: nomorPo.trim(),
          tanggal,
          jenis,
          judulLembar: judulLembar.trim(),
          kepada: kepada.trim(),
          status,
          catatan: catatan.trim(),
          items: validItems,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setFeedback({ type: "err", text: data.error || "Gagal menyimpan PO Bahan Baku." });
      } else {
        setFeedback({ type: "ok", text: `PO ${nomorPo} berhasil disimpan dan tercatat di Arsip.` });
        setKepada("");
        setCatatan("");
        setItems([createEmptyItem()]);
        await loadOrders(tanggalFilter);
      }
    } catch {
      setFeedback({ type: "err", text: "Terjadi kesalahan saat menyimpan PO." });
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    setFeedback(null);
    try {
      const res = await fetch(`/api/po-bahan?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setFeedback({ type: "err", text: data.error || "Gagal menghapus PO." });
      } else {
        setOrders((prev) => prev.filter((po) => po.id !== id));
        setFeedback({ type: "ok", text: "PO berhasil dihapus." });
      }
    } catch {
      setFeedback({ type: "err", text: "Gagal menghubungi server saat menghapus PO." });
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">PO Bahan Baku</h1>
        <p className="mt-1 text-sm text-slate-500">
          Buat surat pesanan pembelian bahan baku dan bumbu harian. Setiap PO tersimpan ke database Neon dan tercatat otomatis pada panel Arsip.
        </p>
      </div>

      {feedback && (
        <div
          className={`rounded-2xl border px-4 py-3 text-sm font-medium ${
            feedback.type === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-800"
          }`}
        >
          {feedback.text}
        </div>
      )}

      <DataCard
        title="Buat PO Baru"
        subtitle="Isi informasi header pesanan dan daftar item bahan baku."
        rightSlot={
          <div className="text-right">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Estimasi Total
            </p>
            <p className="text-base font-bold tabular-nums text-emerald-700">
              {formatRupiah(draftTotal)}
            </p>
          </div>
        }
      >
        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <label className="space-y-1">
              <span className="text-xs font-semibold text-slate-700">Nomor PO</span>
              <input
                type="text"
                required
                value={nomorPo}
                onChange={(e) => setNomorPo(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-semibold text-slate-700">Tanggal PO</span>
              <input
                type="date"
                required
                value={tanggal}
                onChange={(e) => setTanggal(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-semibold text-slate-700">Jenis Pengadaan</span>
              <select
                value={jenis}
                onChange={(e) => setJenis(e.target.value as PurchaseOrderRecord["jenis"])}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
              >
                <option value="bahan_baku">Bahan Baku</option>
                <option value="bumbu">Bumbu &amp; Pelengkap</option>
                <option value="otomatis">Otomatis</option>
                <option value="custom">Khusus</option>
              </select>
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="text-xs font-semibold text-slate-700">Judul Lembar PO</span>
              <input
                type="text"
                required
                value={judulLembar}
                onChange={(e) => setJudulLembar(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-semibold text-slate-700">Status</span>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as PurchaseOrderRecord["status"])}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
              >
                <option value="draft">Draft</option>
                <option value="diajukan">Diajukan</option>
                <option value="disetujui">Disetujui</option>
                <option value="selesai">Selesai</option>
              </select>
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="text-xs font-semibold text-slate-700">Kepada / Pemasok</span>
              <input
                type="text"
                value={kepada}
                onChange={(e) => setKepada(e.target.value)}
                placeholder="Nama supplier atau koperasi"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-semibold text-slate-700">Catatan</span>
              <input
                type="text"
                value={catatan}
                onChange={(e) => setCatatan(e.target.value)}
                placeholder="Opsional"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
            </label>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600">
                Rincian Bahan ({items.length})
              </h3>
              <button
                type="button"
                onClick={addItemRow}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
              >
                <Plus className="h-3.5 w-3.5" />
                Tambah Baris
              </button>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[700px] text-left text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold">Nama Bahan</th>
                    <th className="px-3 py-2.5 font-semibold w-24">Satuan</th>
                    <th className="px-3 py-2.5 font-semibold w-24">Qty</th>
                    <th className="px-3 py-2.5 font-semibold w-36">Harga Satuan</th>
                    <th className="px-3 py-2.5 font-semibold w-32 text-right">Subtotal</th>
                    <th className="px-3 py-2.5 font-semibold">Keterangan</th>
                    <th className="px-3 py-2.5 w-12" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {items.map((item, idx) => {
                    const sub = (Number(item.qty) || 0) * (Number(item.hargaSatuan) || 0);
                    return (
                      <tr key={idx}>
                        <td className="p-2">
                          <input
                            type="text"
                            required={idx === 0}
                            value={item.namaBahan}
                            onChange={(e) => updateItem(idx, { namaBahan: e.target.value })}
                            placeholder="Contoh: Beras Medium"
                            className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs focus:border-emerald-600 focus:outline-none"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="text"
                            value={item.satuan}
                            onChange={(e) => updateItem(idx, { satuan: e.target.value })}
                            className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs focus:border-emerald-600 focus:outline-none"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={item.qty}
                            onChange={(e) => updateItem(idx, { qty: e.target.value })}
                            className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs tabular-nums focus:border-emerald-600 focus:outline-none"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            step="100"
                            min="0"
                            value={item.hargaSatuan}
                            onChange={(e) => updateItem(idx, { hargaSatuan: e.target.value })}
                            className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs tabular-nums focus:border-emerald-600 focus:outline-none"
                          />
                        </td>
                        <td className="px-3 py-2 text-right font-semibold tabular-nums text-slate-800">
                          {formatRupiah(sub)}
                        </td>
                        <td className="p-2">
                          <input
                            type="text"
                            value={item.keterangan}
                            onChange={(e) => updateItem(idx, { keterangan: e.target.value })}
                            placeholder="Segar / grade A"
                            className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs focus:border-emerald-600 focus:outline-none"
                          />
                        </td>
                        <td className="p-2 text-center">
                          <button
                            type="button"
                            onClick={() => removeItemRow(idx)}
                            disabled={items.length === 1}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"
                            title="Hapus baris"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              {saving ? "Menyimpan..." : "Simpan PO"}
            </button>
          </div>
        </form>
      </DataCard>

      <DateFilterBar
        value={tanggalFilter}
        onChange={setTanggalFilter}
        label="Filter Tanggal PO"
        rightSlot={
          tanggalFilter ? (
            <button
              type="button"
              onClick={() => setTanggalFilter("")}
              className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              Tampilkan Semua Tanggal
            </button>
          ) : (
            <span className="text-xs font-medium text-slate-500">
              Total: {orders.length} PO
            </span>
          )
        }
      />

      <DataCard
        title="Daftar PO Bahan Baku"
        subtitle="Riwayat pengadaan bahan baku tersimpan."
      >
        {loading ? (
          <p className="py-8 text-center text-sm text-slate-500">Memuat daftar PO...</p>
        ) : orders.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <ShoppingCart className="h-8 w-8 text-slate-300" />
            <p className="text-sm font-medium text-slate-600">Belum ada PO Bahan Baku.</p>
            <p className="text-xs text-slate-400">
              Gunakan formulir di atas untuk menambahkan surat pesanan baru.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {orders.map((po) => (
              <div
                key={po.id}
                className="rounded-2xl border border-slate-200 bg-slate-50/50 p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-900">{po.nomorPo}</span>
                      <span
                        className={`rounded-md px-2 py-0.5 text-[11px] font-semibold capitalize ${STATUS_STYLE[po.status]}`}
                      >
                        {po.status}
                      </span>
                      <span className="rounded-md bg-slate-200/70 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                        {JENIS_LABEL[po.jenis]}
                      </span>
                    </div>
                    <p className="mt-1 text-sm font-semibold text-slate-800">{po.judulLembar}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {formatIndonesianDate(po.tanggal)}
                      {po.kepada ? ` • Kepada: ${po.kepada}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <p className="text-[11px] font-medium text-slate-500">Total Belanja</p>
                      <p className="text-base font-bold tabular-nums text-emerald-700">
                        {formatRupiah(po.totalBelanja)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDelete(po.id)}
                      className="rounded-xl border border-rose-200 bg-white p-2 text-rose-600 hover:bg-rose-50"
                      title="Hapus PO"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {po.items && po.items.length > 0 && (
                  <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200 bg-white">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-600">
                        <tr>
                          <th className="px-3 py-2 font-semibold">Bahan</th>
                          <th className="px-3 py-2 font-semibold">Qty</th>
                          <th className="px-3 py-2 font-semibold text-right">Harga</th>
                          <th className="px-3 py-2 font-semibold text-right">Subtotal</th>
                          <th className="px-3 py-2 font-semibold">Keterangan</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {po.items.map((it, idx) => (
                          <tr key={it.id || idx}>
                            <td className="px-3 py-2 font-medium text-slate-900">{it.namaBahan}</td>
                            <td className="px-3 py-2 tabular-nums text-slate-700">
                              {Number(it.qty)} {it.satuan}
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums text-slate-700">
                              {formatRupiah(it.hargaSatuan)}
                            </td>
                            <td className="px-3 py-2 text-right font-semibold tabular-nums text-slate-900">
                              {formatRupiah(
                                it.subtotal ?? Number(it.qty) * Number(it.hargaSatuan)
                              )}
                            </td>
                            <td className="px-3 py-2 text-slate-500">{it.keterangan || "-"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {po.catatan && (
                  <p className="mt-2 text-xs text-slate-600">Catatan: {po.catatan}</p>
                )}
              </div>
            ))}
          </div>
        )}
      </DataCard>
    </div>
  );
}
