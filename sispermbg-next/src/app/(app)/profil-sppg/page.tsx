"use client";

import React, { useEffect, useState } from "react";
import { DataCard } from "@/components/ui/DataCard";

interface KopConfig {
  baris1: string;
  baris2: string;
  baris3: string;
  baris4: string;
}

interface ProfileForm {
  idSppg: string;
  namaLembaga: string;
  alamat: string;
  kabKota: string;
  provinsi: string;
  namaKepala: string;
  namaAhliGizi: string;
  noTelepon: string;
  kopConfig: KopConfig;
}

const EMPTY_FORM: ProfileForm = {
  idSppg: "",
  namaLembaga: "",
  alamat: "",
  kabKota: "",
  provinsi: "",
  namaKepala: "",
  namaAhliGizi: "",
  noTelepon: "",
  kopConfig: { baris1: "", baris2: "", baris3: "", baris4: "" },
};

export default function ProfilSppgPage() {
  const [form, setForm] = useState<ProfileForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    fetch("/api/profil-sppg", { cache: "no-store" })
      .then((res) => res.json())
      .then((json) => {
        if (json?.ok && json.profile) {
          setForm({
            idSppg: json.profile.idSppg || "",
            namaLembaga: json.profile.namaLembaga || "",
            alamat: json.profile.alamat || "",
            kabKota: json.profile.kabKota || "",
            provinsi: json.profile.provinsi || "",
            namaKepala: json.profile.namaKepala || "",
            namaAhliGizi: json.profile.namaAhliGizi || "",
            noTelepon: json.profile.noTelepon || "",
            kopConfig: json.profile.kopConfig || EMPTY_FORM.kopConfig,
          });
        }
      })
      .catch(() => setNotice({ ok: false, text: "Gagal memuat profil SPPG." }));
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      const res = await fetch("/api/profil-sppg", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const json = await res.json();
      if (json.ok) {
        setNotice({ ok: true, text: "Profil SPPG berhasil disimpan ke Neon." });
      } else {
        setNotice({ ok: false, text: json.error || "Gagal menyimpan profil." });
      }
    } catch {
      setNotice({ ok: false, text: "Terjadi kesalahan jaringan." });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-extrabold tracking-tight text-slate-900">
          Profil SPPG
        </h1>
        <p className="text-sm text-slate-500">
          Identitas satuan pelayanan, pejabat penandatangan, dan konfigurasi KOP dokumen.
        </p>
      </div>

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

      <form onSubmit={handleSubmit} className="space-y-6">
        <DataCard title="Identitas Lembaga">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">
                ID SPPG
              </label>
              <input
                type="text"
                value={form.idSppg}
                onChange={(e) => setForm({ ...form, idSppg: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">
                Nama Lembaga SPPG
              </label>
              <input
                type="text"
                required
                value={form.namaLembaga}
                onChange={(e) => setForm({ ...form, namaLembaga: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div className="md:col-span-2">
              <label className="mb-1 block text-xs font-bold text-slate-700">
                Alamat Lengkap
              </label>
              <textarea
                rows={2}
                value={form.alamat}
                onChange={(e) => setForm({ ...form, alamat: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">
                Kabupaten / Kota
              </label>
              <input
                type="text"
                value={form.kabKota}
                onChange={(e) => setForm({ ...form, kabKota: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">
                Provinsi
              </label>
              <input
                type="text"
                value={form.provinsi}
                onChange={(e) => setForm({ ...form, provinsi: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">
                Nama Kepala SPPG
              </label>
              <input
                type="text"
                value={form.namaKepala}
                onChange={(e) => setForm({ ...form, namaKepala: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">
                Nama Ahli Gizi
              </label>
              <input
                type="text"
                value={form.namaAhliGizi}
                onChange={(e) => setForm({ ...form, namaAhliGizi: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
          </div>
        </DataCard>

        <DataCard title="Konfigurasi KOP Surat">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {(["baris1", "baris2", "baris3", "baris4"] as const).map((key, i) => (
              <div key={key}>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  Baris KOP {i + 1}
                </label>
                <input
                  type="text"
                  value={form.kopConfig[key]}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      kopConfig: { ...form.kopConfig, [key]: e.target.value },
                    })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
            ))}
          </div>
        </DataCard>

        <button
          type="submit"
          disabled={saving}
          className="rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
        >
          {saving ? "Menyimpan..." : "Simpan Profil SPPG"}
        </button>
      </form>
    </div>
  );
}
