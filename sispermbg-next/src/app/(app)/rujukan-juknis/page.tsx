"use client";

import { useEffect, useState } from "react";
import { BookOpen } from "lucide-react";
import { DataCard } from "@/components/ui/DataCard";

interface JuknisStandard {
  id: string;
  nomorUrut: number;
  kelompokSasaran: string;
  labelSingkat: string;
  waktuMakan: string;
  energiMin: string | number;
  energiMax: string | number;
  proteinMin: string | number;
  proteinMax: string | number;
  lemakMin: string | number;
  lemakMax: string | number;
  karboMin: string | number;
  karboMax: string | number;
  seratMin: string | number;
  acuanAkgPct: string;
}

export default function RujukanJuknisPage() {
  const [standards, setStandards] = useState<JuknisStandard[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function fetchStandards() {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch("/api/rujukan-juknis");
        const data = await res.json();
        if (!active) return;
        if (!res.ok || !data.ok) {
          setError(data.error || "Gagal memuat data rujukan juknis.");
        } else {
          setStandards(data.standards || []);
        }
      } catch {
        if (active) setError("Tidak dapat terhubung ke server.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void fetchStandards();
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Rujukan Juknis</h1>
        <p className="mt-1 text-sm text-slate-500">
          Standar kecukupan energi dan zat gizi makro harian per kelompok sasaran berdasarkan acuan AKG Juknis.
        </p>
      </div>

      {error && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">
          {error}
        </div>
      )}

      <DataCard
        title="Tabel Standar AKG per Kelompok Sasaran"
        subtitle="Rentang minimum hingga maksimum yang digunakan sebagai validasi pada panel Nilai Gizi dan Sandbox Gizi."
      >
        {loading ? (
          <p className="py-8 text-center text-sm text-slate-500">Memuat standar juknis...</p>
        ) : standards.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <BookOpen className="h-8 w-8 text-slate-300" />
            <p className="text-sm font-medium text-slate-600">
              Data standar AKG belum tersedia.
            </p>
            <p className="text-xs text-slate-400">
              Jalankan seed awal database untuk memuat acuan standar juknis.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full min-w-[780px] text-left text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold w-12">No</th>
                  <th className="px-4 py-3 font-semibold">Kelompok Sasaran</th>
                  <th className="px-4 py-3 font-semibold">Waktu / Acuan</th>
                  <th className="px-4 py-3 font-semibold text-right">Energi (kkal)</th>
                  <th className="px-4 py-3 font-semibold text-right">Protein (g)</th>
                  <th className="px-4 py-3 font-semibold text-right">Lemak (g)</th>
                  <th className="px-4 py-3 font-semibold text-right">Karbohidrat (g)</th>
                  <th className="px-4 py-3 font-semibold text-right">Serat Min (g)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {standards.map((std) => (
                  <tr key={std.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 tabular-nums text-slate-500">{std.nomorUrut}</td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">{std.kelompokSasaran}</p>
                      <p className="text-[11px] text-slate-500">{std.labelSingkat}</p>
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      <p className="font-medium">{std.waktuMakan}</p>
                      <p className="text-[11px] text-slate-500">{std.acuanAkgPct}</p>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-slate-900">
                      {Number(std.energiMin).toFixed(0)} – {Number(std.energiMax).toFixed(0)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-800">
                      {Number(std.proteinMin).toFixed(1)} – {Number(std.proteinMax).toFixed(1)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-800">
                      {Number(std.lemakMin).toFixed(1)} – {Number(std.lemakMax).toFixed(1)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-800">
                      {Number(std.karboMin).toFixed(1)} – {Number(std.karboMax).toFixed(1)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-emerald-700 font-semibold">
                      {Number(std.seratMin).toFixed(1)}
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
