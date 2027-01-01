"use client";

import React, { useEffect, useState } from "react";
import { DataCard } from "@/components/ui/DataCard";
import { Trash2 } from "lucide-react";

interface TkpiItem {
  id: string;
  kodeBahan: string;
  namaBahan: string;
}

interface Simulation {
  id: string;
  namaSimulasi: string;
  beratTotalG: string;
  energiKkal: string;
  proteinG: string;
  lemakG: string;
  karbohidratG: string;
  seratG: string;
}

export default function SandboxGiziPage() {
  const [tkpiList, setTkpiList] = useState<TkpiItem[]>([]);
  const [simulations, setSimulations] = useState<Simulation[]>([]);
  const [namaSimulasi, setNamaSimulasi] = useState("");
  const [selectedTkpiId, setSelectedTkpiId] = useState("");
  const [gramasi, setGramasi] = useState(100);
  const [draft, setDraft] = useState<Array<{ tkpiItemId: string; namaBahan: string; gramasi: number }>>([]);

  const loadSimulations = () => {
    fetch("/api/sandbox-gizi", { cache: "no-store" })
      .then((r) => r.json())
      .then((json) => setSimulations(json?.simulations || []))
      .catch(() => {});
  };

  useEffect(() => {
    loadSimulations();
    fetch("/api/tkpi-2020", { cache: "no-store" })
      .then((r) => r.json())
      .then((json) => {
        const items: TkpiItem[] = json?.items || [];
        setTkpiList(items);
        if (items[0]) setSelectedTkpiId(items[0].id);
      })
      .catch(() => {});
  }, []);

  const addDraftItem = () => {
    const found = tkpiList.find((t) => t.id === selectedTkpiId);
    if (!found || gramasi <= 0) return;
    setDraft((prev) => [
      ...prev,
      { tkpiItemId: found.id, namaBahan: found.namaBahan, gramasi },
    ]);
  };

  const handleSave = async () => {
    if (!namaSimulasi.trim() || draft.length === 0) return;
    const res = await fetch("/api/sandbox-gizi", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        namaSimulasi,
        ingredients: draft.map((d) => ({
          tkpiItemId: d.tkpiItemId,
          gramasi: d.gramasi,
        })),
      }),
    });
    if (res.ok) {
      setNamaSimulasi("");
      setDraft([]);
      loadSimulations();
    }
  };

  const handleDelete = async (id: string) => {
    await fetch(`/api/sandbox-gizi?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    loadSimulations();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-extrabold tracking-tight text-slate-900">
          Sandbox Gizi
        </h1>
        <p className="text-sm text-slate-500">
          Simulasi kombinasi bahan TKPI 2020 sebelum diterapkan ke Master Menu.
        </p>
      </div>

      <DataCard title="Buat Simulasi Baru">
        <div className="space-y-4">
          <input
            type="text"
            placeholder="Nama simulasi (mis. Eksperimen Ayam Teriyaki)"
            value={namaSimulasi}
            onChange={(e) => setNamaSimulasi(e.target.value)}
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
          />
          <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
            <select
              value={selectedTkpiId}
              onChange={(e) => setSelectedTkpiId(e.target.value)}
              className="rounded-xl border border-slate-300 px-3 py-2 text-xs md:col-span-6"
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
              value={gramasi}
              onChange={(e) => setGramasi(Number(e.target.value) || 0)}
              className="rounded-xl border border-slate-300 px-3 py-2 text-xs md:col-span-3"
            />
            <button
              type="button"
              onClick={addDraftItem}
              className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-100 md:col-span-3"
            >
              Tambah ke Simulasi
            </button>
          </div>
          {draft.length > 0 && (
            <div className="space-y-2 rounded-xl bg-slate-50 p-3 text-xs">
              {draft.map((d, i) => (
                <div key={i} className="flex items-center justify-between">
                  <span className="font-semibold">{d.namaBahan}</span>
                  <span className="tabular-nums">{d.gramasi} g</span>
                </div>
              ))}
              <button
                type="button"
                onClick={handleSave}
                className="mt-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
              >
                Simpan Simulasi ke Neon
              </button>
            </div>
          )}
        </div>
      </DataCard>

      <DataCard title="Simulasi Tersimpan">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {simulations.map((sim) => (
            <div
              key={sim.id}
              className="rounded-xl border border-slate-200 p-4 text-xs tabular-nums"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-slate-900">{sim.namaSimulasi}</h3>
                <button
                  type="button"
                  onClick={() => handleDelete(sim.id)}
                  className="rounded p-1 text-rose-600 hover:bg-rose-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-1 text-slate-600">
                <span>Berat: {sim.beratTotalG} g</span>
                <span>Energi: {sim.energiKkal} kkal</span>
                <span>Protein: {sim.proteinG} g</span>
                <span>Lemak: {sim.lemakG} g</span>
                <span>Karbohidrat: {sim.karbohidratG} g</span>
                <span>Serat: {sim.seratG} g</span>
              </div>
            </div>
          ))}
        </div>
      </DataCard>
    </div>
  );
}
