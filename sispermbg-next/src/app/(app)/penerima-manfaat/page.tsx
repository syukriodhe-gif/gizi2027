"use client";

import React, { useEffect, useState } from "react";
import { DataCard } from "@/components/ui/DataCard";
import { DateFilterBar } from "@/components/ui/DateFilterBar";
import { todayIsoDate } from "@/lib/format";
import { Plus, Trash2 } from "lucide-react";

interface PmUnitRow {
  namaUnit: string;
  tipeUnit: string;
  kategoriSasaran: string;
  porsiKecil: number;
  porsiBesar: number;
  alergiKecil: number;
  alergiBesar: number;
  sampel: number;
}

const EMPTY_UNIT: PmUnitRow = {
  namaUnit: "",
  tipeUnit: "sekolah",
  kategoriSasaran: "Siswa SD/MI/SLB Kelas 4-6",
  porsiKecil: 0,
  porsiBesar: 0,
  alergiKecil: 0,
  alergiBesar: 0,
  sampel: 0,
};

export default function PenerimaManfaatPage() {
  const [tanggal, setTanggal] = useState(todayIsoDate());
  const [hariKe, setHariKe] = useState(1);
  const [catatan, setCatatan] = useState("");
  const [units, setUnits] = useState<PmUnitRow[]>([{ ...EMPTY_UNIT }]);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    fetch(`/api/penerima-manfaat?tanggal=${encodeURIComponent(tanggal)}`, {
      cache: "no-store",
    })
      .then((r) => r.json())
      .then((json) => {
        const log = json?.logs?.[0];
        if (log) {
          setHariKe(log.hariKe || 1);
          setCatatan(log.catatan || "");
          setUnits(
            log.units?.length > 0
              ? log.units.map((u: PmUnitRow) => ({
                  namaUnit: u.namaUnit,
                  tipeUnit: u.tipeUnit,
                  kategoriSasaran: u.kategoriSasaran,
                  porsiKecil: Number(u.porsiKecil) || 0,
                  porsiBesar: Number(u.porsiBesar) || 0,
                  alergiKecil: Number(u.alergiKecil) || 0,
                  alergiBesar: Number(u.alergiBesar) || 0,
                  sampel: Number(u.sampel) || 0,
                }))
              : [{ ...EMPTY_UNIT }]
          );
        } else {
          setUnits([{ ...EMPTY_UNIT }]);
          setCatatan("");
        }
      })
      .catch(() => {});
  }, [tanggal]);

  const totalPm = units.reduce(
    (sum, u) =>
      sum +
      u.porsiKecil +
      u.porsiBesar +
      u.alergiKecil +
      u.alergiBesar +
      u.sampel,
    0
  );

  const handleSave = async () => {
    setSaving(true);
    setNotice(null);
    try {
      const validUnits = units.filter((u) => u.namaUnit.trim().length > 0);
      const res = await fetch("/api/penerima-manfaat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tanggal, hariKe, catatan, units: validUnits }),
      });
      const json = await res.json();
      setNotice({
        ok: Boolean(json.ok),
        text: json.ok
          ? `Data PM (${totalPm} penerima) tersimpan & disinkronkan ke Arsip.`
          : json.error || "Gagal menyimpan data PM.",
      });
    } catch {
      setNotice({ ok: false, text: "Gagal menghubungi server." });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-extrabold tracking-tight text-slate-900">
          Update PM (Penerima Manfaat)
        </h1>
        <p className="text-sm text-slate-500">
          Input jumlah penerima manfaat harian per sekolah / posyandu 3B.
        </p>
      </div>

      <DateFilterBar
        value={tanggal}
        onChange={setTanggal}
        rightSlot={
          <div className="flex items-center gap-3">
            <span className="text-xs font-bold text-emerald-700 tabular-nums">
              Total: {totalPm.toLocaleString("id-ID")} PM
            </span>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {saving ? "Menyimpan..." : "Simpan Data PM"}
            </button>
          </div>
        }
      />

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

      <DataCard
        title="Daftar Unit Penerima Manfaat"
        rightSlot={
          <button
            type="button"
            onClick={() => setUnits((prev) => [...prev, { ...EMPTY_UNIT }])}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
          >
            <Plus className="h-3.5 w-3.5" />
            Tambah Unit
          </button>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-xs tabular-nums">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr>
                <th className="py-2 pr-2 font-bold">Nama Sekolah / Unit</th>
                <th className="py-2 pr-2 font-bold">Sasaran</th>
                <th className="py-2 pr-2 font-bold w-20">Kecil</th>
                <th className="py-2 pr-2 font-bold w-20">Besar</th>
                <th className="py-2 pr-2 font-bold w-20">Alergi K</th>
                <th className="py-2 pr-2 font-bold w-20">Alergi B</th>
                <th className="py-2 pr-2 font-bold w-20">Sampel</th>
                <th className="py-2 w-10"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {units.map((u, idx) => (
                <tr key={idx}>
                  <td className="py-2 pr-2">
                    <input
                      type="text"
                      placeholder="SDN 1 Sawerigadi"
                      value={u.namaUnit}
                      onChange={(e) => {
                        const next = [...units];
                        next[idx] = { ...u, namaUnit: e.target.value };
                        setUnits(next);
                      }}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                    />
                  </td>
                  <td className="py-2 pr-2">
                    <input
                      type="text"
                      value={u.kategoriSasaran}
                      onChange={(e) => {
                        const next = [...units];
                        next[idx] = { ...u, kategoriSasaran: e.target.value };
                        setUnits(next);
                      }}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                    />
                  </td>
                  {(
                    [
                      "porsiKecil",
                      "porsiBesar",
                      "alergiKecil",
                      "alergiBesar",
                      "sampel",
                    ] as const
                  ).map((field) => (
                    <td key={field} className="py-2 pr-2">
                      <input
                        type="number"
                        min={0}
                        value={u[field]}
                        onChange={(e) => {
                          const next = [...units];
                          next[idx] = {
                            ...u,
                            [field]: Number(e.target.value) || 0,
                          };
                          setUnits(next);
                        }}
                        className="w-full rounded-lg border border-slate-300 px-2 py-1.5"
                      />
                    </td>
                  ))}
                  <td className="py-2">
                    <button
                      type="button"
                      onClick={() =>
                        setUnits((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50"
                      aria-label="Hapus unit"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </DataCard>
    </div>
  );
}
