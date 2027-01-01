"use client";

import React, { useEffect, useState } from "react";
import { DataCard } from "@/components/ui/DataCard";
import { DateFilterBar } from "@/components/ui/DateFilterBar";
import { todayIsoDate } from "@/lib/format";
import { Plus, Trash2 } from "lucide-react";

interface MenuItemInput {
  porsiTipe: "kecil" | "besar" | "gabungan";
  kategoriHidangan: string;
  namaHidangan: string;
  jumlahPm: number;
}

export default function MasterMenuPage() {
  const [tanggal, setTanggal] = useState(todayIsoDate());
  const [hariKe, setHariKe] = useState(1);
  const [namaPaketMenu, setNamaPaketMenu] = useState("");
  const [siklusLabel, setSiklusLabel] = useState("Siklus 1");
  const [items, setItems] = useState<MenuItemInput[]>([
    { porsiTipe: "besar", kategoriHidangan: "pokok", namaHidangan: "", jumlahPm: 0 },
  ]);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    fetch(`/api/master-menu?tanggal=${encodeURIComponent(tanggal)}`, {
      cache: "no-store",
    })
      .then((r) => r.json())
      .then((json) => {
        const menu = json?.menus?.[0];
        if (menu) {
          setHariKe(menu.hariKe || 1);
          setNamaPaketMenu(menu.namaPaketMenu || "");
          setSiklusLabel(menu.siklusLabel || "Siklus 1");
          setItems(
            menu.items?.length > 0
              ? menu.items.map((it: MenuItemInput) => ({
                  porsiTipe: it.porsiTipe || "besar",
                  kategoriHidangan: it.kategoriHidangan || "lauk_utama",
                  namaHidangan: it.namaHidangan || "",
                  jumlahPm: Number(it.jumlahPm) || 0,
                }))
              : [{ porsiTipe: "besar", kategoriHidangan: "pokok", namaHidangan: "", jumlahPm: 0 }]
          );
        } else {
          setNamaPaketMenu("");
          setItems([{ porsiTipe: "besar", kategoriHidangan: "pokok", namaHidangan: "", jumlahPm: 0 }]);
        }
      })
      .catch(() => {});
  }, [tanggal]);

  const handleSave = async () => {
    if (!namaPaketMenu.trim()) {
      setNotice({ ok: false, text: "Nama paket menu wajib diisi." });
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      const validItems = items.filter((it) => it.namaHidangan.trim().length > 0);
      const res = await fetch("/api/master-menu", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tanggal,
          hariKe,
          namaPaketMenu,
          siklusLabel,
          items: validItems,
        }),
      });
      const json = await res.json();
      setNotice({
        ok: Boolean(json.ok),
        text: json.ok
          ? "Master Menu tersimpan ke Neon & disinkronkan ke Arsip."
          : json.error || "Gagal menyimpan Master Menu.",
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
          Master Menu
        </h1>
        <p className="text-sm text-slate-500">
          Susun paket menu siklus harian beserta rincian hidangan.
        </p>
      </div>

      <DateFilterBar
        value={tanggal}
        onChange={setTanggal}
        rightSlot={
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {saving ? "Menyimpan..." : "Simpan Master Menu"}
          </button>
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

      <DataCard title="Header Paket Menu">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-bold text-slate-700">
              Nama Paket Menu
            </label>
            <input
              type="text"
              placeholder="Nasi Ayam Kecap, Tempe Goreng, Sayur Bening, Pisang"
              value={namaPaketMenu}
              onChange={(e) => setNamaPaketMenu(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">
              Siklus
            </label>
            <input
              type="text"
              value={siklusLabel}
              onChange={(e) => setSiklusLabel(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
        </div>
      </DataCard>

      <DataCard
        title="Daftar Hidangan"
        rightSlot={
          <button
            type="button"
            onClick={() =>
              setItems((prev) => [
                ...prev,
                { porsiTipe: "besar", kategoriHidangan: "lauk_utama", namaHidangan: "", jumlahPm: 0 },
              ])
            }
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
          >
            <Plus className="h-3.5 w-3.5" />
            Tambah Hidangan
          </button>
        }
      >
        <div className="space-y-3">
          {items.map((it, idx) => (
            <div
              key={idx}
              className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 p-3 md:grid-cols-12"
            >
              <select
                value={it.porsiTipe}
                onChange={(e) => {
                  const next = [...items];
                  next[idx] = {
                    ...it,
                    porsiTipe: e.target.value as MenuItemInput["porsiTipe"],
                  };
                  setItems(next);
                }}
                className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs md:col-span-2"
              >
                <option value="kecil">Porsi Kecil</option>
                <option value="besar">Porsi Besar</option>
                <option value="gabungan">Gabungan</option>
              </select>
              <input
                type="text"
                placeholder="Kategori (pokok/lauk/sayur/buah)"
                value={it.kategoriHidangan}
                onChange={(e) => {
                  const next = [...items];
                  next[idx] = { ...it, kategoriHidangan: e.target.value };
                  setItems(next);
                }}
                className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs md:col-span-3"
              />
              <input
                type="text"
                placeholder="Nama hidangan"
                value={it.namaHidangan}
                onChange={(e) => {
                  const next = [...items];
                  next[idx] = { ...it, namaHidangan: e.target.value };
                  setItems(next);
                }}
                className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs md:col-span-4"
              />
              <input
                type="number"
                min={0}
                placeholder="Jumlah PM"
                value={it.jumlahPm}
                onChange={(e) => {
                  const next = [...items];
                  next[idx] = { ...it, jumlahPm: Number(e.target.value) || 0 };
                  setItems(next);
                }}
                className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs md:col-span-2"
              />
              <button
                type="button"
                onClick={() =>
                  setItems((prev) => prev.filter((_, i) => i !== idx))
                }
                className="flex items-center justify-center rounded-lg p-2 text-rose-600 hover:bg-rose-50 md:col-span-1"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      </DataCard>
    </div>
  );
}
