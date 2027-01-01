"use client";

import { useCallback, useEffect, useState } from "react";
import { Image as ImageIcon, Save, Trash2 } from "lucide-react";
import { DataCard } from "@/components/ui/DataCard";
import { DateFilterBar } from "@/components/ui/DateFilterBar";
import { formatIndonesianDate, todayIsoDate } from "@/lib/format";

interface IkssPhoto {
  id: string;
  imageUrl: string;
  caption: string;
}

interface IkssReport {
  id: string;
  tanggal: string;
  hariKe: number;
  sheetTitle: string;
  namaMenu: string;
  jumlahPm: number;
  energiKkal: string | number;
  proteinG: string | number;
  lemakG: string | number;
  karbohidratG: string | number;
  seratG: string | number;
  photos: IkssPhoto[];
}

export default function IkssPage() {
  const [tanggalFilter, setTanggalFilter] = useState<string>("");
  const [reports, setReports] = useState<IkssReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const [tanggal, setTanggal] = useState<string>(todayIsoDate());
  const [hariKe, setHariKe] = useState<number>(1);
  const [sheetTitle, setSheetTitle] = useState<string>("Laporan Harian IKSS");
  const [namaMenu, setNamaMenu] = useState<string>("");
  const [jumlahPm, setJumlahPm] = useState<number>(0);
  const [energiKkal, setEnergiKkal] = useState<string>("0");
  const [proteinG, setProteinG] = useState<string>("0");
  const [lemakG, setLemakG] = useState<string>("0");
  const [karbohidratG, setKarbohidratG] = useState<string>("0");
  const [seratG, setSeratG] = useState<string>("0");
  const [photoUrl, setPhotoUrl] = useState<string>("");
  const [photoCaption, setPhotoCaption] = useState<string>("");

  const loadReports = useCallback(async (tgl: string) => {
    setLoading(true);
    setFeedback(null);
    try {
      const url = tgl ? `/api/ikss?tanggal=${encodeURIComponent(tgl)}` : "/api/ikss";
      const res = await fetch(url);
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setFeedback({ type: "err", text: data.error || "Gagal memuat data IKSS." });
        setReports([]);
      } else {
        setReports(data.reports || []);
      }
    } catch {
      setFeedback({ type: "err", text: "Tidak dapat terhubung ke server." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadReports(tanggalFilter);
  }, [tanggalFilter, loadReports]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setSaving(true);
    try {
      const res = await fetch("/api/ikss", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tanggal,
          hariKe: Number(hariKe) || 1,
          sheetTitle: sheetTitle.trim(),
          namaMenu: namaMenu.trim(),
          jumlahPm: Number(jumlahPm) || 0,
          energiKkal: Number(energiKkal) || 0,
          proteinG: Number(proteinG) || 0,
          lemakG: Number(lemakG) || 0,
          karbohidratG: Number(karbohidratG) || 0,
          seratG: Number(seratG) || 0,
          photoUrl: photoUrl.trim(),
          photoCaption: photoCaption.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setFeedback({ type: "err", text: data.error || "Gagal menyimpan laporan IKSS." });
      } else {
        setFeedback({ type: "ok", text: "Laporan IKSS berhasil disimpan dan tercatat di Arsip." });
        setNamaMenu("");
        setPhotoUrl("");
        setPhotoCaption("");
        await loadReports(tanggalFilter);
      }
    } catch {
      setFeedback({ type: "err", text: "Terjadi kesalahan saat menyimpan data IKSS." });
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    setFeedback(null);
    try {
      const res = await fetch(`/api/ikss?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setFeedback({ type: "err", text: data.error || "Gagal menghapus laporan IKSS." });
      } else {
        setReports((prev) => prev.filter((r) => r.id !== id));
        setFeedback({ type: "ok", text: "Laporan IKSS berhasil dihapus." });
      }
    } catch {
      setFeedback({ type: "err", text: "Gagal menghubungi server." });
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">IKSS</h1>
        <p className="mt-1 text-sm text-slate-500">
          Input laporan Informasi Kandungan Gizi &amp; Menu harian beserta dokumentasi foto penyajian. Tersimpan otomatis ke database dan muncul pada Arsip per tanggal.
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

      <DataCard title="Tambah Laporan IKSS" subtitle="Isi ringkasan gizi per porsi dan tautan foto bila tersedia.">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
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
            <label className="space-y-1">
              <span className="text-xs font-semibold text-slate-700">Hari Ke</span>
              <input
                type="number"
                min="1"
                value={hariKe}
                onChange={(e) => setHariKe(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="text-xs font-semibold text-slate-700">Judul Lembar</span>
              <input
                type="text"
                required
                value={sheetTitle}
                onChange={(e) => setSheetTitle(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
            </label>
            <label className="space-y-1 sm:col-span-2 lg:col-span-3">
              <span className="text-xs font-semibold text-slate-700">Nama Menu</span>
              <input
                type="text"
                required
                value={namaMenu}
                onChange={(e) => setNamaMenu(e.target.value)}
                placeholder="Contoh: Nasi Putih, Ayam Bakar, Tumis Buncis, Pisang"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-semibold text-slate-700">Jumlah PM</span>
              <input
                type="number"
                min="0"
                value={jumlahPm}
                onChange={(e) => setJumlahPm(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
            </label>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <label className="space-y-1">
              <span className="text-xs font-semibold text-slate-700">Energi (kkal)</span>
              <input
                type="number"
                step="0.01"
                min="0"
                value={energiKkal}
                onChange={(e) => setEnergiKkal(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-semibold text-slate-700">Protein (g)</span>
              <input
                type="number"
                step="0.01"
                min="0"
                value={proteinG}
                onChange={(e) => setProteinG(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-semibold text-slate-700">Lemak (g)</span>
              <input
                type="number"
                step="0.01"
                min="0"
                value={lemakG}
                onChange={(e) => setLemakG(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-semibold text-slate-700">Karbohidrat (g)</span>
              <input
                type="number"
                step="0.01"
                min="0"
                value={karbohidratG}
                onChange={(e) => setKarbohidratG(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-semibold text-slate-700">Serat (g)</span>
              <input
                type="number"
                step="0.01"
                min="0"
                value={seratG}
                onChange={(e) => setSeratG(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
            </label>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="text-xs font-semibold text-slate-700">URL Foto Menu (Opsional)</span>
              <input
                type="url"
                value={photoUrl}
                onChange={(e) => setPhotoUrl(e.target.value)}
                placeholder="https://..."
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-semibold text-slate-700">Keterangan Foto (Opsional)</span>
              <input
                type="text"
                value={photoCaption}
                onChange={(e) => setPhotoCaption(e.target.value)}
                placeholder="Foto penyajian porsi siang"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
            </label>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              {saving ? "Menyimpan..." : "Simpan Laporan IKSS"}
            </button>
          </div>
        </form>
      </DataCard>

      <DateFilterBar
        value={tanggalFilter}
        onChange={setTanggalFilter}
        label="Filter Tanggal IKSS"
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
              Total: {reports.length} laporan
            </span>
          )
        }
      />

      <DataCard title="Daftar Laporan IKSS" subtitle="Riwayat pelaporan kandungan gizi dan foto menu.">
        {loading ? (
          <p className="py-8 text-center text-sm text-slate-500">Memuat laporan IKSS...</p>
        ) : reports.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <ImageIcon className="h-8 w-8 text-slate-300" />
            <p className="text-sm font-medium text-slate-600">Belum ada laporan IKSS.</p>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {reports.map((report) => (
              <div
                key={report.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-slate-50/50 p-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                        Hari ke-{report.hariKe}
                      </span>
                      <h3 className="mt-1 text-sm font-bold text-slate-900">
                        {report.sheetTitle}
                      </h3>
                      <p className="text-xs text-slate-500">
                        {formatIndonesianDate(report.tanggal)} • {report.jumlahPm} PM
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDelete(report.id)}
                      className="rounded-xl border border-rose-200 bg-white p-2 text-rose-600 hover:bg-rose-50"
                      title="Hapus laporan"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  <p className="text-sm font-semibold text-slate-800">{report.namaMenu}</p>

                  <div className="grid grid-cols-5 gap-2 rounded-xl border border-slate-200 bg-white p-2.5 text-center text-xs">
                    <div>
                      <p className="text-[10px] text-slate-500">Energi</p>
                      <p className="font-bold tabular-nums text-slate-900">
                        {Number(report.energiKkal).toFixed(0)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] text-slate-500">Protein</p>
                      <p className="font-bold tabular-nums text-slate-900">
                        {Number(report.proteinG).toFixed(1)}g
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] text-slate-500">Lemak</p>
                      <p className="font-bold tabular-nums text-slate-900">
                        {Number(report.lemakG).toFixed(1)}g
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] text-slate-500">Karbo</p>
                      <p className="font-bold tabular-nums text-slate-900">
                        {Number(report.karbohidratG).toFixed(1)}g
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] text-slate-500">Serat</p>
                      <p className="font-bold tabular-nums text-slate-900">
                        {Number(report.seratG).toFixed(1)}g
                      </p>
                    </div>
                  </div>

                  {report.photos && report.photos.length > 0 && (
                    <div className="grid gap-2 sm:grid-cols-2">
                      {report.photos.map((photo) => (
                        <div
                          key={photo.id}
                          className="overflow-hidden rounded-xl border border-slate-200 bg-white"
                        >
                          <img
                            src={photo.imageUrl}
                            alt={photo.caption || report.namaMenu}
                            className="h-32 w-full object-cover"
                          />
                          {photo.caption && (
                            <p className="truncate px-2.5 py-1.5 text-[11px] text-slate-600">
                              {photo.caption}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </DataCard>
    </div>
  );
}
