"use client";

import React, { useEffect, useState } from "react";
import { DataCard } from "@/components/ui/DataCard";
import { DateFilterBar } from "@/components/ui/DateFilterBar";
import { formatRupiah, todayIsoDate } from "@/lib/format";
import { Trash2 } from "lucide-react";

interface TkpiItem {
  id: string;
  kodeBahan: string;
  namaBahan: string;
  hargaDefaultPerKg: string;
}

interface MenuPayload {
  id: string;
  tanggal: string;
  namaPaketMenu: string;
  items: Array<{
    id: string;
    namaHidangan: string;
    porsiTipe: string;
    ingredients: Array<{
      id: string;
      namaBahan: string;
      beratBersihG: string;
      beratKotorG: string;
      energiKkal: string;
      proteinG: string;
      lemakG: string;
      karbohidratG: string;
      biayaPorsi: string;
    }>;
  }>;
  summaries: Array<{
    id: string;
    porsiTipe: string;
    totalEnergiKkal: string;
    totalProteinG: string;
    totalLemakG: string;
    totalKarbohidratG: string;
    totalBiayaPerPorsi: string;
    statusAkg: string;
  }>;
}

export default function NilaiGiziPage() {
  const [tanggal, setTanggal] = useState(todayIsoDate());
  const [menus, setMenus] = useState<MenuPayload[]>([]);
  const [tkpiList, setTkpiList] = useState<TkpiItem[]>([]);
  const [selectedMenuItemId, setSelectedMenuItemId] = useState("");
  const [selectedTkpiId, setSelectedTkpiId] = useState("");
  const [beratBersihG, setBeratBersihG] = useState(100);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const loadData = (tgl: string) => {
    fetch(`/api/nilai-gizi?tanggal=${encodeURIComponent(tgl)}`, {
      cache: "no-store",
    })
      .then((r) => r.json())
      .then((json) => {
        const list: MenuPayload[] = json?.menus || [];
        setMenus(list);
        const firstItem = list[0]?.items?.[0];
        if (firstItem && !selectedMenuItemId) {
          setSelectedMenuItemId(firstItem.id);
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadData(tanggal);
  }, [tanggal]);

  useEffect(() => {
    fetch("/api/tkpi-2020", { cache: "no-store" })
      .then((r) => r.json())
      .then((json) => {
        const items: TkpiItem[] = json?.items || [];
        setTkpiList(items);
        if (items[0]) setSelectedTkpiId(items[0].id);
      })
      .catch(() => {});
  }, []);

  const handleAddIngredient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMenuItemId || !selectedTkpiId) {
      setNotice({ ok: false, text: "Pilih hidangan dan bahan TKPI terlebih dahulu." });
      return;
    }
    const tkpi = tkpiList.find((t) => t.id === selectedTkpiId);
    const res = await fetch("/api/nilai-gizi", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        menuItemId: selectedMenuItemId,
        tkpiItemId: selectedTkpiId,
        namaBahan: tkpi?.namaBahan || "Bahan",
        beratBersihG,
      }),
    });
    const json = await res.json();
    setNotice({
      ok: Boolean(json.ok),
      text: json.ok
        ? "Bahan berhasil dihitung dari TKPI 2020 & disimpan."
        : json.error || "Gagal menyimpan bahan.",
    });
    if (json.ok) loadData(tanggal);
  };

  const handleDelete = async (id: string) => {
    await fetch(`/api/nilai-gizi?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    loadData(tanggal);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-extrabold tracking-tight text-slate-900">
          Nilai Gizi &amp; Food Cost
        </h1>
        <p className="text-sm text-slate-500">
          Hitung otomatis energi, zat gizi makro, berat kotor, dan biaya per porsi dari TKPI 2020.
        </p>
      </div>

      <DateFilterBar value={tanggal} onChange={setTanggal} />

      {notice && (
        <div
          className={`rounded-xl border px-4 py-2.5 text-xs font-semibold ${
            notice.ok
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-rose-200 bg-rose-50 text-rose-900"
          }`}
        >
          {notice.text}
        </div>
      )}

      {menus.length === 0 ? (
        <DataCard title="Belum Ada Master Menu pada Tanggal Ini">
          <p className="text-xs text-slate-500">
            Silakan buat Master Menu terlebih dahulu pada tanggal {tanggal}.
          </p>
        </DataCard>
      ) : (
        <>
          <DataCard title="Tambah Bahan Baku (TKPI 2020)">
            <form
              onSubmit={handleAddIngredient}
              className="grid grid-cols-1 gap-3 md:grid-cols-12"
            >
              <select
                value={selectedMenuItemId}
                onChange={(e) => setSelectedMenuItemId(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs md:col-span-4"
              >
                <option value="">Pilih Hidangan</option>
                {menus.flatMap((m) =>
                  m.items.map((it) => (
                    <option key={it.id} value={it.id}>
                      {it.namaHidangan} ({it.porsiTipe})
                    </option>
                  ))
                )}
              </select>
              <select
                value={selectedTkpiId}
                onChange={(e) => setSelectedTkpiId(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs md:col-span-4"
              >
                {tkpiList.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.kodeBahan} — {t.namaBahan}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={1}
                value={beratBersihG}
                onChange={(e) => setBeratBersihG(Number(e.target.value) || 0)}
                placeholder="Gramasi bersih (g)"
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs md:col-span-2"
              />
              <button
                type="submit"
                className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 md:col-span-2"
              >
                Hitung &amp; Simpan
              </button>
            </form>
          </DataCard>

          {menus.map((menu) => (
            <DataCard
              key={menu.id}
              title={menu.namaPaketMenu}
              subtitle={`Tanggal ${menu.tanggal}`}
            >
              <div className="space-y-4">
                {menu.summaries.length > 0 && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {menu.summaries.map((sum) => (
                      <div
                        key={sum.id}
                        className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 text-xs tabular-nums"
                      >
                        <div className="flex items-center justify-between font-bold text-emerald-900">
                          <span className="uppercase">{sum.porsiTipe}</span>
                          <span>{sum.statusAkg}</span>
                        </div>
                        <div className="mt-1.5 space-y-0.5 text-slate-700">
                          <div>Energi: {Number(sum.totalEnergiKkal).toFixed(1)} kkal</div>
                          <div>
                            P: {Number(sum.totalProteinG).toFixed(1)}g · L:{" "}
                            {Number(sum.totalLemakG).toFixed(1)}g · KH:{" "}
                            {Number(sum.totalKarbohidratG).toFixed(1)}g
                          </div>
                          <div className="font-bold text-emerald-800">
                            Cost/porsi: {formatRupiah(sum.totalBiayaPerPorsi)}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs tabular-nums">
                    <thead className="border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="py-2 pr-3 font-bold">Hidangan</th>
                        <th className="py-2 pr-3 font-bold">Bahan</th>
                        <th className="py-2 pr-3 font-bold">Bersih</th>
                        <th className="py-2 pr-3 font-bold">Energi</th>
                        <th className="py-2 pr-3 font-bold">Protein</th>
                        <th className="py-2 pr-3 font-bold">Biaya/Porsi</th>
                        <th className="py-2 w-10"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {menu.items.flatMap((it) =>
                        it.ingredients.map((ing) => (
                          <tr key={ing.id}>
                            <td className="py-2 pr-3 text-slate-600">{it.namaHidangan}</td>
                            <td className="py-2 pr-3 font-semibold text-slate-900">
                              {ing.namaBahan}
                            </td>
                            <td className="py-2 pr-3">{ing.beratBersihG} g</td>
                            <td className="py-2 pr-3">{ing.energiKkal} kkal</td>
                            <td className="py-2 pr-3">{ing.proteinG} g</td>
                            <td className="py-2 pr-3">{formatRupiah(ing.biayaPorsi)}</td>
                            <td className="py-2">
                              <button
                                type="button"
                                onClick={() => handleDelete(ing.id)}
                                className="rounded p-1 text-rose-600 hover:bg-rose-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </DataCard>
          ))}
        </>
      )}
    </div>
  );
}
