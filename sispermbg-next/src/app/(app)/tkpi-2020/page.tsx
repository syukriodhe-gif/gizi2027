"use client";

import { useCallback, useEffect, useState } from "react";
import { Database, Plus, Search, Trash2 } from "lucide-react";
import { DataCard } from "@/components/ui/DataCard";
import { formatRupiah } from "@/lib/format";

interface TkpiItem {
  id: string;
  kodeBahan: string;
  namaBahan: string;
  kategori: string;
  bddPct: string | number;
  energiKkal: string | number;
  proteinG: string | number;
  lemakG: string | number;
  karbohidratG: string | number;
  seratG: string | number;
  hargaDefaultPerKg: string | number;
}

export default function Tkpi2020Page() {
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<TkpiItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const [kodeBahan, setKodeBahan] = useState("");
  const [namaBahan, setNamaBahan] = useState("");
  const [kategori, setKategori] = useState("Lauk Hewani");
  const [bddPct, setBddPct] = useState("100");
  const [energiKkal, setEnergiKkal] = useState("0");
  const [proteinG, setProteinG] = useState("0");
  const [lemakG, setLemakG] = useState("0");
  const [karbohidratG, setKarbohidratG] = useState("0");
  const [seratG, setSeratG] = useState("0");
  const [hargaDefaultPerKg, setHargaDefaultPerKg] = useState("0");

  const loadItems = useCallback(async (search: string) => {
    setLoading(true);
    try {
      const url = search.trim()
        ? `/api/tkpi-2020?q=${encodeURIComponent(search.trim())}`
        : "/api/tkpi-2020";
      const res = await fetch(url);
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setFeedback({ type: "err", text: data.error || "Gagal memuat katalog TKPI 2020." });
        setItems([]);
      } else {
        setItems(data.items || []);
      }
    } catch {
      setFeedback({ type: "err", text: "Tidak dapat terhubung ke server." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadItems(query);
    }, 200);
    return () => clearTimeout(timer);
  }, [query, loadItems]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setSaving(true);
    try {
      const res = await fetch("/api/tkpi-2020", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kodeBahan: kodeBahan.trim(),
          namaBahan: namaBahan.trim(),
          kategori: kategori.trim(),
          bddPct: Number(bddPct) || 100,
          energiKkal: Number(energiKkal) || 0,
          proteinG: Number(proteinG) || 0,
          lemakG: Number(lemakG) || 0,
          karbohidratG: Number(karbohidratG) || 0,
          seratG: Number(seratG) || 0,
          hargaDefaultPerKg: Number(hargaDefaultPerKg) || 0,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setFeedback({ type: "err", text: data.error || "Gagal menambah bahan TKPI." });
      } else {
        setFeedback({ type: "ok", text: `Bahan "${namaBahan}" berhasil ditambahkan ke TKPI 2020.` });
        setKodeBahan("");
        setNamaBahan("");
        setEnergiKkal("0");
        setProteinG("0");
        setLemakG("0");
        setKarbohidratG("0");
        setSeratG("0");
        setHargaDefaultPerKg("0");
        await loadItems(query);
      }
    } catch {
      setFeedback({ type: "err", text: "Terjadi kesalahan saat menyimpan bahan TKPI." });
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    setFeedback(null);
    try {
      const res = await fetch(`/api/tkpi-2020?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setFeedback({ type: "err", text: data.error || "Gagal menghapus bahan TKPI." });
      } else {
        setItems((prev) => prev.filter((item) => item.id !== id));
        setFeedback({ type: "ok", text: "Bahan TKPI berhasil dihapus." });
      }
    } catch {
      setFeedback({ type: "err", text: "Gagal menghubungi server." });
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">TKPI 2020</h1>
        <p className="mt-1 text-sm text-slate-500">
          Katalog referensi Tabel Komposisi Pangan Indonesia per 100 gram bagian dapat dimakan (BDD) beserta harga default per kg.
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

      <DataCard title="Tambah Bahan Pangan TKPI" subtitle="Nilai gizi diinput per 100 gram bahan dapat dimakan.">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="space-y-1">
              <span className="text-xs font-semibold text-slate-700">Kode Bahan</span>
              <input
                type="text"
                required
                value={kodeBahan}
                onChange={(e) => setKodeBahan(e.target.value)}
                placeholder="Contoh: A009"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm uppercase text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="text-xs font-semibold text-slate-700">Nama Bahan</span>
              <input
                type="text"
                required
                value={namaBahan}
                onChange={(e) => setNamaBahan(e.target.value)}
                placeholder="Contoh: Ikan Kembung Segar"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-semibold text-slate-700">Kategori</span>
              <select
                value={kategori}
                onChange={(e) => setKategori(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
              >
                <option value="Makanan Pokok">Makanan Pokok</option>
                <option value="Lauk Hewani">Lauk Hewani</option>
                <option value="Lauk Nabati">Lauk Nabati</option>
                <option value="Sayuran">Sayuran</option>
                <option value="Buah">Buah</option>
                <option value="Bumbu & Minyak">Bumbu &amp; Minyak</option>
                <option value="Susu & Lainnya">Susu &amp; Lainnya</option>
              </select>
            </label>
          </div>

          <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-7">
            <label className="space-y-1">
              <span className="text-xs font-semibold text-slate-700">BDD (%)</span>
              <input
                type="number"
                step="0.1"
                min="1"
                max="100"
                value={bddPct}
                onChange={(e) => setBddPct(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm tabular-nums focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-semibold text-slate-700">Energi</span>
              <input
                type="number"
                step="0.1"
                min="0"
                value={energiKkal}
                onChange={(e) => setEnergiKkal(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm tabular-nums focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-semibold text-slate-700">Protein (g)</span>
              <input
                type="number"
                step="0.1"
                min="0"
                value={proteinG}
                onChange={(e) => setProteinG(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm tabular-nums focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-semibold text-slate-700">Lemak (g)</span>
              <input
                type="number"
                step="0.1"
                min="0"
                value={lemakG}
                onChange={(e) => setLemakG(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm tabular-nums focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-semibold text-slate-700">Karbo (g)</span>
              <input
                type="number"
                step="0.1"
                min="0"
                value={karbohidratG}
                onChange={(e) => setKarbohidratG(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm tabular-nums focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-semibold text-slate-700">Serat (g)</span>
              <input
                type="number"
                step="0.1"
                min="0"
                value={seratG}
                onChange={(e) => setSeratG(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm tabular-nums focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-semibold text-slate-700">Harga / Kg</span>
              <input
                type="number"
                step="100"
                min="0"
                value={hargaDefaultPerKg}
                onChange={(e) => setHargaDefaultPerKg(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm tabular-nums focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
            </label>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              <Plus className="h-4 w-4" />
              {saving ? "Menyimpan..." : "Tambah Bahan"}
            </button>
          </div>
        </form>
      </DataCard>

      <DataCard
        title="Katalog Bahan TKPI 2020"
        subtitle={`Menampilkan ${items.length} item referensi bahan pangan.`}
        rightSlot={
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari nama, kode, atau kategori..."
              className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2 pl-9 pr-3 text-xs text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
            />
          </div>
        }
      >
        {loading ? (
          <p className="py-8 text-center text-sm text-slate-500">Memuat katalog TKPI...</p>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <Database className="h-8 w-8 text-slate-300" />
            <p className="text-sm font-medium text-slate-600">Tidak ada bahan ditemukan.</p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full min-w-[820px] text-left text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-3 font-semibold w-24">Kode</th>
                  <th className="px-3 py-3 font-semibold">Nama Bahan</th>
                  <th className="px-3 py-3 font-semibold">Kategori</th>
                  <th className="px-3 py-3 font-semibold text-right">BDD</th>
                  <th className="px-3 py-3 font-semibold text-right">Energi</th>
                  <th className="px-3 py-3 font-semibold text-right">Protein</th>
                  <th className="px-3 py-3 font-semibold text-right">Lemak</th>
                  <th className="px-3 py-3 font-semibold text-right">Karbo</th>
                  <th className="px-3 py-3 font-semibold text-right">Serat</th>
                  <th className="px-3 py-3 font-semibold text-right">Harga/Kg</th>
                  <th className="px-3 py-3 w-12" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {items.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70">
                    <td className="px-3 py-2.5 font-mono text-[11px] font-semibold text-slate-600">
                      {item.kodeBahan}
                    </td>
                    <td className="px-3 py-2.5 font-semibold text-slate-900">{item.namaBahan}</td>
                    <td className="px-3 py-2.5 text-slate-600">{item.kategori}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">
                      {Number(item.bddPct).toFixed(0)}%
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-slate-900">
                      {Number(item.energiKkal).toFixed(0)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">
                      {Number(item.proteinG).toFixed(1)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">
                      {Number(item.lemakG).toFixed(1)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">
                      {Number(item.karbohidratG).toFixed(1)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">
                      {Number(item.seratG).toFixed(1)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-emerald-700">
                      {formatRupiah(item.hargaDefaultPerKg)}
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      <button
                        type="button"
                        onClick={() => handleDelete(item.id)}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        title="Hapus bahan"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </DataCard>
    </div>
  );
}
