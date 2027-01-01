"use client";

import { useCallback, useEffect, useState } from "react";
import { ClipboardCheck, Plus, Save, Trash2 } from "lucide-react";
import { DataCard } from "@/components/ui/DataCard";
import { DateFilterBar } from "@/components/ui/DateFilterBar";
import { formatIndonesianDate, todayIsoDate } from "@/lib/format";

interface OrganoleptikItem {
  id?: string;
  namaHidangan: string;
  rasa: string;
  warna: string;
  aroma: string;
  tekstur: string;
  waktuUji: string;
  keterangan: string;
}

interface SopRecord {
  id: string;
  tanggal: string;
  planTitle: string;
  organoleptikPemeriksa: string;
  organoleptikKesimpulan: string;
  sampelPetugas: string;
  penyimpananKode: string;
  penyimpananKondisi: string;
  organoleptikItems: OrganoleptikItem[];
}

function createEmptyOrganoleptik(): OrganoleptikItem {
  return {
    namaHidangan: "",
    rasa: "Baik",
    warna: "Baik",
    aroma: "Baik",
    tekstur: "Baik",
    waktuUji: "07:00",
    keterangan: "",
  };
}

export default function FormSopPage() {
  const [tanggalFilter, setTanggalFilter] = useState<string>("");
  const [records, setRecords] = useState<SopRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const [tanggal, setTanggal] = useState<string>(todayIsoDate());
  const [planTitle, setPlanTitle] = useState<string>("Pemeriksaan Organoleptik & Sampel");
  const [organoleptikPemeriksa, setOrganoleptikPemeriksa] = useState<string>("");
  const [organoleptikKesimpulan, setOrganoleptikKesimpulan] = useState<string>("Layak konsumsi dan distribusi.");
  const [sampelPetugas, setSampelPetugas] = useState<string>("");
  const [penyimpananKode, setPenyimpananKode] = useState<string>("");
  const [penyimpananKondisi, setPenyimpananKondisi] = useState<string>("Chiller 4°C - Tersegel");
  const [items, setItems] = useState<OrganoleptikItem[]>([createEmptyOrganoleptik()]);

  const loadRecords = useCallback(async (tgl: string) => {
    setLoading(true);
    setFeedback(null);
    try {
      const url = tgl ? `/api/form-sop?tanggal=${encodeURIComponent(tgl)}` : "/api/form-sop";
      const res = await fetch(url);
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setFeedback({ type: "err", text: data.error || "Gagal memuat Form SOP." });
        setRecords([]);
      } else {
        setRecords(data.records || []);
      }
    } catch {
      setFeedback({ type: "err", text: "Tidak dapat terhubung ke server." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRecords(tanggalFilter);
  }, [tanggalFilter, loadRecords]);

  function updateItem(index: number, patch: Partial<OrganoleptikItem>) {
    setItems((prev) => prev.map((it, idx) => (idx === index ? { ...it, ...patch } : it)));
  }

  function addItemRow() {
    setItems((prev) => [...prev, createEmptyOrganoleptik()]);
  }

  function removeItemRow(index: number) {
    setItems((prev) => (prev.length > 1 ? prev.filter((_, idx) => idx !== index) : prev));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setSaving(true);
    try {
      const cleanItems = items
        .filter((it) => it.namaHidangan.trim().length > 0)
        .map((it) => ({
          namaHidangan: it.namaHidangan.trim(),
          rasa: it.rasa.trim() || "Baik",
          warna: it.warna.trim() || "Baik",
          aroma: it.aroma.trim() || "Baik",
          tekstur: it.tekstur.trim() || "Baik",
          waktuUji: it.waktuUji.trim(),
          keterangan: it.keterangan.trim(),
        }));

      const res = await fetch("/api/form-sop", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tanggal,
          planTitle: planTitle.trim(),
          organoleptikPemeriksa: organoleptikPemeriksa.trim(),
          organoleptikKesimpulan: organoleptikKesimpulan.trim(),
          sampelPetugas: sampelPetugas.trim(),
          penyimpananKode: penyimpananKode.trim(),
          penyimpananKondisi: penyimpananKondisi.trim(),
          items: cleanItems,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setFeedback({ type: "err", text: data.error || "Gagal menyimpan Form SOP." });
      } else {
        setFeedback({ type: "ok", text: "Form SOP berhasil disimpan dan tercatat di Arsip." });
        setPenyimpananKode("");
        setItems([createEmptyOrganoleptik()]);
        await loadRecords(tanggalFilter);
      }
    } catch {
      setFeedback({ type: "err", text: "Terjadi kesalahan saat menyimpan Form SOP." });
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    setFeedback(null);
    try {
      const res = await fetch(`/api/form-sop?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setFeedback({ type: "err", text: data.error || "Gagal menghapus Form SOP." });
      } else {
        setRecords((prev) => prev.filter((r) => r.id !== id));
        setFeedback({ type: "ok", text: "Form SOP berhasil dihapus." });
      }
    } catch {
      setFeedback({ type: "err", text: "Gagal menghubungi server." });
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Form SOP</h1>
        <p className="mt-1 text-sm text-slate-500">
          Catat hasil uji organoleptik, petugas sampel, dan penyimpanan makanan. Semua catatan SOP tersimpan ke Neon dan dirangkum otomatis di panel Arsip.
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

      <DataCard title="Input Form SOP Baru" subtitle="Lengkapi identitas pemeriksaan dan daftar hidangan yang diuji.">
        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <label className="space-y-1">
              <span className="text-xs font-semibold text-slate-700">Tanggal</span>
              <input
                type="date"
                required
                value={tanggal}
                onChange={(e) => setTanggal(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="text-xs font-semibold text-slate-700">Judul Rencana / SOP</span>
              <input
                type="text"
                required
                value={planTitle}
                onChange={(e) => setPlanTitle(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-semibold text-slate-700">Pemeriksa Organoleptik</span>
              <input
                type="text"
                value={organoleptikPemeriksa}
                onChange={(e) => setOrganoleptikPemeriksa(e.target.value)}
                placeholder="Nama ahli gizi / pemeriksa"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-semibold text-slate-700">Petugas Sampel</span>
              <input
                type="text"
                value={sampelPetugas}
                onChange={(e) => setSampelPetugas(e.target.value)}
                placeholder="Nama petugas"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-semibold text-slate-700">Kode Penyimpanan</span>
              <input
                type="text"
                value={penyimpananKode}
                onChange={(e) => setPenyimpananKode(e.target.value)}
                placeholder="Contoh: SMP-01"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-semibold text-slate-700">Kondisi Penyimpanan</span>
              <input
                type="text"
                value={penyimpananKondisi}
                onChange={(e) => setPenyimpananKondisi(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="text-xs font-semibold text-slate-700">Kesimpulan</span>
              <input
                type="text"
                value={organoleptikKesimpulan}
                onChange={(e) => setOrganoleptikKesimpulan(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
            </label>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600">
                Uji Organoleptik per Hidangan ({items.length})
              </h3>
              <button
                type="button"
                onClick={addItemRow}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
              >
                <Plus className="h-3.5 w-3.5" />
                Tambah Hidangan
              </button>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[780px] text-left text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold">Nama Hidangan</th>
                    <th className="px-3 py-2.5 font-semibold w-24">Rasa</th>
                    <th className="px-3 py-2.5 font-semibold w-24">Warna</th>
                    <th className="px-3 py-2.5 font-semibold w-24">Aroma</th>
                    <th className="px-3 py-2.5 font-semibold w-24">Tekstur</th>
                    <th className="px-3 py-2.5 font-semibold w-24">Waktu</th>
                    <th className="px-3 py-2.5 font-semibold">Keterangan</th>
                    <th className="px-3 py-2.5 w-10" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {items.map((item, idx) => (
                    <tr key={idx}>
                      <td className="p-2">
                        <input
                          type="text"
                          value={item.namaHidangan}
                          onChange={(e) => updateItem(idx, { namaHidangan: e.target.value })}
                          placeholder="Contoh: Ayam Kecap"
                          className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs focus:border-emerald-600 focus:outline-none"
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="text"
                          value={item.rasa}
                          onChange={(e) => updateItem(idx, { rasa: e.target.value })}
                          className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs focus:border-emerald-600 focus:outline-none"
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="text"
                          value={item.warna}
                          onChange={(e) => updateItem(idx, { warna: e.target.value })}
                          className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs focus:border-emerald-600 focus:outline-none"
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="text"
                          value={item.aroma}
                          onChange={(e) => updateItem(idx, { aroma: e.target.value })}
                          className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs focus:border-emerald-600 focus:outline-none"
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="text"
                          value={item.tekstur}
                          onChange={(e) => updateItem(idx, { tekstur: e.target.value })}
                          className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs focus:border-emerald-600 focus:outline-none"
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="text"
                          value={item.waktuUji}
                          onChange={(e) => updateItem(idx, { waktuUji: e.target.value })}
                          className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs tabular-nums focus:border-emerald-600 focus:outline-none"
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="text"
                          value={item.keterangan}
                          onChange={(e) => updateItem(idx, { keterangan: e.target.value })}
                          placeholder="Layak"
                          className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs focus:border-emerald-600 focus:outline-none"
                        />
                      </td>
                      <td className="p-2 text-center">
                        <button
                          type="button"
                          onClick={() => removeItemRow(idx)}
                          disabled={items.length === 1}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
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
              {saving ? "Menyimpan..." : "Simpan Form SOP"}
            </button>
          </div>
        </form>
      </DataCard>

      <DateFilterBar
        value={tanggalFilter}
        onChange={setTanggalFilter}
        label="Filter Tanggal SOP"
        rightSlot={
          tanggalFilter ? (
            <button
              type="button"
              onClick={() => setTanggalFilter("")}
              className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              Semua Tanggal
            </button>
          ) : (
            <span className="text-xs font-medium text-slate-500">
              Total: {records.length} catatan
            </span>
          )
        }
      />

      <DataCard title="Riwayat Form SOP" subtitle="Dokumentasi organoleptik dan sampel makanan.">
        {loading ? (
          <p className="py-8 text-center text-sm text-slate-500">Memuat Form SOP...</p>
        ) : records.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <ClipboardCheck className="h-8 w-8 text-slate-300" />
            <p className="text-sm font-medium text-slate-600">Belum ada Form SOP.</p>
          </div>
        ) : (
          <div className="space-y-4">
            {records.map((rec) => (
              <div
                key={rec.id}
                className="rounded-2xl border border-slate-200 bg-slate-50/50 p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">{rec.planTitle}</h3>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {formatIndonesianDate(rec.tanggal)}
                      {rec.organoleptikPemeriksa ? ` • Pemeriksa: ${rec.organoleptikPemeriksa}` : ""}
                      {rec.sampelPetugas ? ` • Sampel: ${rec.sampelPetugas}` : ""}
                    </p>
                    <p className="mt-1 text-xs text-slate-700">
                      Penyimpanan: {rec.penyimpananKode || "-"} ({rec.penyimpananKondisi || "-"})
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDelete(rec.id)}
                    className="rounded-xl border border-rose-200 bg-white p-2 text-rose-600 hover:bg-rose-50"
                    title="Hapus Form SOP"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                {rec.organoleptikItems && rec.organoleptikItems.length > 0 && (
                  <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200 bg-white">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-600">
                        <tr>
                          <th className="px-3 py-2 font-semibold">Hidangan</th>
                          <th className="px-3 py-2 font-semibold">Rasa</th>
                          <th className="px-3 py-2 font-semibold">Warna</th>
                          <th className="px-3 py-2 font-semibold">Aroma</th>
                          <th className="px-3 py-2 font-semibold">Tekstur</th>
                          <th className="px-3 py-2 font-semibold">Waktu</th>
                          <th className="px-3 py-2 font-semibold">Keterangan</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {rec.organoleptikItems.map((it, idx) => (
                          <tr key={it.id || idx}>
                            <td className="px-3 py-2 font-medium text-slate-900">
                              {it.namaHidangan}
                            </td>
                            <td className="px-3 py-2 text-slate-700">{it.rasa}</td>
                            <td className="px-3 py-2 text-slate-700">{it.warna}</td>
                            <td className="px-3 py-2 text-slate-700">{it.aroma}</td>
                            <td className="px-3 py-2 text-slate-700">{it.tekstur}</td>
                            <td className="px-3 py-2 tabular-nums text-slate-700">
                              {it.waktuUji || "-"}
                            </td>
                            <td className="px-3 py-2 text-slate-500">{it.keterangan || "-"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {rec.organoleptikKesimpulan && (
                  <p className="mt-2.5 text-xs font-medium text-emerald-800">
                    Kesimpulan: {rec.organoleptikKesimpulan}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </DataCard>
    </div>
  );
}
