"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Archive, CalendarDays, FileText } from "lucide-react";
import { DataCard } from "@/components/ui/DataCard";
import { formatIndonesianDate, formatRupiah, formatShortDate } from "@/lib/format";

interface ArchiveDateRow {
  id: string;
  tanggal: string;
  ringkasan: string;
  modulTerisi: string[];
  updatedAt: string;
}

interface ArchiveDetailPayload {
  ok: boolean;
  tanggal: string;
  entry: ArchiveDateRow | null;
  penerimaManfaat: {
    id: string;
    tanggal: string;
    hariKe: number;
    totalPm: number;
    catatan: string;
    units: Array<{ id: string; namaUnit: string; jumlahPm: number; kelompok: string }>;
  } | null;
  masterMenu: {
    id: string;
    tanggal: string;
    namaMenu: string;
    waktuMakan: string;
    catatan: string;
    items: Array<{ id: string; kategori: string; namaHidangan: string; deskripsi: string }>;
  } | null;
  nilaiGizi: Array<{
    id: string;
    kelompokSasaran: string;
    energiKkal: string | number;
    proteinG: string | number;
    lemakG: string | number;
    karbohidratG: string | number;
    seratG: string | number;
    statusAkg: string;
  }>;
  foodCost: Array<{
    id: string;
    namaBahan: string;
    qty: string | number;
    satuan: string;
    hargaSatuan: string | number;
    subtotal: string | number;
  }>;
  purchaseOrders: Array<{
    id: string;
    nomorPo: string;
    judulLembar: string;
    status: string;
    totalBelanja: string | number;
    kepada: string;
    items: Array<{
      id: string;
      namaBahan: string;
      qty: string | number;
      satuan: string;
      subtotal: string | number;
    }>;
  }>;
  ikssReports: Array<{
    id: string;
    sheetTitle: string;
    namaMenu: string;
    jumlahPm: number;
    energiKkal: string | number;
    proteinG: string | number;
  }>;
  sopRecords: Array<{
    id: string;
    planTitle: string;
    organoleptikPemeriksa: string;
    organoleptikKesimpulan: string;
    sampelPetugas: string;
    penyimpananKode: string;
    organoleptikItems: Array<{
      id: string;
      namaHidangan: string;
      rasa: string;
      warna: string;
      aroma: string;
      tekstur: string;
    }>;
  }>;
  documents: Array<{
    id: string;
    source: string;
    judulDokumen: string;
    createdAt: string;
  }>;
}

const MODULE_LABELS: Record<string, string> = {
  pm: "PM",
  master_menu: "Master Menu",
  nilai_gizi: "Nilai Gizi",
  food_cost: "Food Cost",
  po_bahan: "PO Bahan",
  ikss: "IKSS",
  sop: "SOP",
};

function ArsipContent() {
  const searchParams = useSearchParams();
  const initialDate = searchParams.get("tanggal") || "";

  const [dates, setDates] = useState<ArchiveDateRow[]>([]);
  const [selectedDate, setSelectedDate] = useState<string>(initialDate);
  const [detail, setDetail] = useState<ArchiveDetailPayload | null>(null);
  const [loadingDates, setLoadingDates] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadDates = useCallback(async () => {
    setLoadingDates(true);
    setError(null);
    try {
      const res = await fetch("/api/arsip");
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || "Gagal memuat daftar tanggal arsip.");
        setDates([]);
      } else {
        const list: ArchiveDateRow[] = data.dates || [];
        setDates(list);
        if (!selectedDate && list.length > 0 && !initialDate) {
          setSelectedDate(list[0].tanggal);
        }
      }
    } catch {
      setError("Tidak dapat terhubung ke server.");
    } finally {
      setLoadingDates(false);
    }
  }, [initialDate, selectedDate]);

  useEffect(() => {
    void loadDates();
  }, [loadDates]);

  useEffect(() => {
    if (!selectedDate) {
      setDetail(null);
      return;
    }
    let active = true;
    async function fetchDetail() {
      setLoadingDetail(true);
      setError(null);
      try {
        const res = await fetch(`/api/arsip/${encodeURIComponent(selectedDate)}`);
        const data = await res.json();
        if (!active) return;
        if (!res.ok || !data.ok) {
          setError(data.error || "Gagal memuat detail arsip tanggal.");
          setDetail(null);
        } else {
          setDetail(data);
        }
      } catch {
        if (active) setError("Tidak dapat memuat detail arsip.");
      } finally {
        if (active) setLoadingDetail(false);
      }
    }
    void fetchDetail();
    return () => {
      active = false;
    };
  }, [selectedDate]);

  const totalFoodCost = detail
    ? detail.foodCost.reduce((sum, item) => sum + (Number(item.subtotal) || 0), 0)
    : 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Arsip</h1>
        <p className="mt-1 text-sm text-slate-500">
          Pusat arsip terpadu. Klik salah satu tanggal untuk melihat seluruh isian panel dan dokumen yang telah dibuat pada tanggal tersebut.
        </p>
      </div>

      {error && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">
          {error}
        </div>
      )}

      <DataCard
        title="Pilih Tanggal Arsip"
        subtitle={`${dates.length} tanggal memiliki dokumentasi tersimpan.`}
      >
        {loadingDates ? (
          <p className="py-6 text-center text-sm text-slate-500">Memuat daftar tanggal...</p>
        ) : dates.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-8 text-center">
            <Archive className="h-8 w-8 text-slate-300" />
            <p className="text-sm font-medium text-slate-600">Belum ada arsip tersimpan.</p>
            <p className="text-xs text-slate-400">
              Setiap kali Anda menyimpan data pada panel operasional, tanggal tersebut otomatis muncul di sini.
            </p>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {dates.map((row) => {
              const isSelected = selectedDate === row.tanggal;
              const modules = Array.isArray(row.modulTerisi) ? row.modulTerisi : [];
              return (
                <button
                  key={row.id}
                  type="button"
                  onClick={() => setSelectedDate(row.tanggal)}
                  className={`rounded-2xl border p-4 text-left transition ${
                    isSelected
                      ? "border-emerald-600 bg-emerald-50 ring-2 ring-emerald-200"
                      : "border-slate-200 bg-slate-50/60 hover:border-emerald-300 hover:bg-white"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <CalendarDays
                      className={`h-4 w-4 ${isSelected ? "text-emerald-700" : "text-slate-500"}`}
                    />
                    <span className="text-sm font-bold text-slate-900">
                      {formatShortDate(row.tanggal)}
                    </span>
                  </div>
                  <p className="mt-1 font-mono text-[11px] text-slate-500">{row.tanggal}</p>
                  {modules.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {modules.map((m) => (
                        <span
                          key={m}
                          className="rounded-md bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 border border-slate-200"
                        >
                          {MODULE_LABELS[m] || m}
                        </span>
                      ))}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </DataCard>

      {selectedDate && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 px-5 py-3.5">
            <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
              Ringkasan Lengkap Tanggal Terpilih
            </p>
            <h2 className="mt-0.5 text-lg font-bold text-slate-900">
              {formatIndonesianDate(selectedDate)}
            </h2>
          </div>

          {loadingDetail ? (
            <DataCard>
              <p className="py-10 text-center text-sm text-slate-500">
                Memuat semua isian panel untuk tanggal {selectedDate}...
              </p>
            </DataCard>
          ) : !detail ? null : (
            <div className="grid gap-4 lg:grid-cols-2">
              <DataCard title="Penerima Manfaat (PM)">
                {!detail.penerimaManfaat ? (
                  <p className="text-xs text-slate-400">Tidak ada data PM pada tanggal ini.</p>
                ) : (
                  <div className="space-y-2 text-xs">
                    <p className="font-semibold text-slate-900">
                      Hari ke-{detail.penerimaManfaat.hariKe} • Total:{" "}
                      <span className="tabular-nums text-emerald-700">
                        {detail.penerimaManfaat.totalPm} PM
                      </span>
                    </p>
                    {detail.penerimaManfaat.units.length > 0 && (
                      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                        {detail.penerimaManfaat.units.map((u) => (
                          <li key={u.id} className="flex justify-between px-3 py-2">
                            <span className="text-slate-700">
                              {u.namaUnit} ({u.kelompok})
                            </span>
                            <span className="font-semibold tabular-nums text-slate-900">
                              {u.jumlahPm}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {detail.penerimaManfaat.catatan && (
                      <p className="text-slate-500">Catatan: {detail.penerimaManfaat.catatan}</p>
                    )}
                  </div>
                )}
              </DataCard>

              <DataCard title="Master Menu">
                {!detail.masterMenu ? (
                  <p className="text-xs text-slate-400">Tidak ada Master Menu pada tanggal ini.</p>
                ) : (
                  <div className="space-y-2 text-xs">
                    <p className="font-bold text-slate-900">{detail.masterMenu.namaMenu}</p>
                    <p className="text-slate-500">Waktu: {detail.masterMenu.waktuMakan}</p>
                    {detail.masterMenu.items.length > 0 && (
                      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                        {detail.masterMenu.items.map((it) => (
                          <li key={it.id} className="px-3 py-2">
                            <span className="font-semibold text-slate-800">{it.kategori}:</span>{" "}
                            <span className="text-slate-700">{it.namaHidangan}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </DataCard>

              <DataCard title="Nilai Gizi">
                {detail.nilaiGizi.length === 0 ? (
                  <p className="text-xs text-slate-400">Belum ada ringkasan nilai gizi.</p>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-600">
                        <tr>
                          <th className="px-3 py-2 font-semibold">Kelompok</th>
                          <th className="px-3 py-2 font-semibold text-right">Energi</th>
                          <th className="px-3 py-2 font-semibold text-right">P / L / K</th>
                          <th className="px-3 py-2 font-semibold">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {detail.nilaiGizi.map((ng) => (
                          <tr key={ng.id}>
                            <td className="px-3 py-2 font-medium text-slate-900">
                              {ng.kelompokSasaran}
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums">
                              {Number(ng.energiKkal).toFixed(0)} kkal
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums text-slate-600">
                              {Number(ng.proteinG).toFixed(1)}/{Number(ng.lemakG).toFixed(1)}/
                              {Number(ng.karbohidratG).toFixed(1)}g
                            </td>
                            <td className="px-3 py-2 font-semibold text-emerald-700">
                              {ng.statusAkg}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </DataCard>

              <DataCard
                title="Food Cost"
                rightSlot={
                  detail.foodCost.length > 0 ? (
                    <span className="text-xs font-bold tabular-nums text-emerald-700">
                      {formatRupiah(totalFoodCost)}
                    </span>
                  ) : null
                }
              >
                {detail.foodCost.length === 0 ? (
                  <p className="text-xs text-slate-400">Tidak ada catatan food cost.</p>
                ) : (
                  <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 text-xs">
                    {detail.foodCost.map((fc) => (
                      <li key={fc.id} className="flex justify-between px-3 py-2">
                        <span className="text-slate-700">
                          {fc.namaBahan} ({Number(fc.qty)} {fc.satuan})
                        </span>
                        <span className="font-semibold tabular-nums text-slate-900">
                          {formatRupiah(fc.subtotal)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </DataCard>

              <DataCard title="PO Bahan Baku">
                {detail.purchaseOrders.length === 0 ? (
                  <p className="text-xs text-slate-400">Tidak ada PO pada tanggal ini.</p>
                ) : (
                  <div className="space-y-2.5 text-xs">
                    {detail.purchaseOrders.map((po) => (
                      <div key={po.id} className="rounded-xl border border-slate-200 p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-900">
                            {po.nomorPo} — {po.judulLembar}
                          </span>
                          <span className="font-semibold tabular-nums text-emerald-700">
                            {formatRupiah(po.totalBelanja)}
                          </span>
                        </div>
                        <p className="mt-0.5 text-slate-500">
                          Status: {po.status} • {po.items.length} item
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </DataCard>

              <DataCard title="Menu IKSS">
                {detail.ikssReports.length === 0 ? (
                  <p className="text-xs text-slate-400">Tidak ada laporan IKSS pada tanggal ini.</p>
                ) : (
                  <div className="space-y-2.5 text-xs">
                    {detail.ikssReports.map((r) => (
                      <div key={r.id} className="rounded-xl border border-slate-200 p-3">
                        <p className="font-bold text-slate-900">{r.sheetTitle}</p>
                        <p className="text-slate-700">{r.namaMenu}</p>
                        <p className="mt-0.5 tabular-nums text-slate-500">
                          {r.jumlahPm} PM • {Number(r.energiKkal).toFixed(0)} kkal • Protein{" "}
                          {Number(r.proteinG).toFixed(1)}g
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </DataCard>

              <DataCard title="Form SOP" className="lg:col-span-2">
                {detail.sopRecords.length === 0 ? (
                  <p className="text-xs text-slate-400">Tidak ada Form SOP pada tanggal ini.</p>
                ) : (
                  <div className="space-y-3 text-xs">
                    {detail.sopRecords.map((sop) => (
                      <div key={sop.id} className="rounded-xl border border-slate-200 p-3">
                        <p className="font-bold text-slate-900">{sop.planTitle}</p>
                        <p className="text-slate-500">
                          Pemeriksa: {sop.organoleptikPemeriksa || "-"} • Petugas Sampel:{" "}
                          {sop.sampelPetugas || "-"} • Kode: {sop.penyimpananKode || "-"}
                        </p>
                        {sop.organoleptikKesimpulan && (
                          <p className="mt-1 font-medium text-emerald-700">
                            Kesimpulan: {sop.organoleptikKesimpulan}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </DataCard>

              <DataCard title="Dokumen Snapshot" className="lg:col-span-2">
                {detail.documents.length === 0 ? (
                  <p className="text-xs text-slate-400">Belum ada riwayat snapshot dokumen.</p>
                ) : (
                  <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 text-xs">
                    {detail.documents.map((doc) => (
                      <li key={doc.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                        <div className="flex items-center gap-2">
                          <FileText className="h-4 w-4 text-emerald-600" />
                          <span className="font-medium text-slate-900">{doc.judulDokumen}</span>
                        </div>
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                          {MODULE_LABELS[doc.source] || doc.source}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </DataCard>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function ArsipPage() {
  return (
    <Suspense
      fallback={
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Memuat panel Arsip...
        </div>
      }
    >
      <ArsipContent />
    </Suspense>
  );
}
