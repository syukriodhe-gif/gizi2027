"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { DataCard } from "@/components/ui/DataCard";
import { formatIndonesianDate, formatRupiah } from "@/lib/format";
import {
  ArrowRight,
  Calendar,
  ClipboardCheck,
  ClipboardList,
  Database,
  FileText,
  Users,
  Utensils,
} from "lucide-react";

interface DashboardResponse {
  ok: boolean;
  error?: string;
  sppg?: { id: string; namaLembaga: string };
  summary?: {
    latestPm: number;
    totalPmDays: number;
    totalMasterMenus: number;
    totalFoodCost: number;
    totalPoCount: number;
    totalPoValue: number;
    totalIkssReports: number;
    totalSopRecords: number;
    totalTkpiItems: number;
  };
  recentDays?: Array<{
    id: string;
    tanggal: string;
    hariKe: number;
    ringkasan: string;
    totalPm: number;
    totalFoodCost: string;
    totalPo: string;
    modulTerisi: string[];
  }>;
}

export default function DashboardPage() {
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/dashboard", { cache: "no-store" })
      .then((res) => res.json())
      .then((json: DashboardResponse) => setData(json))
      .catch(() =>
        setData({ ok: false, error: "Gagal terhubung ke API Dashboard." })
      )
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
        Memuat ringkasan dashboard...
      </div>
    );
  }

  if (!data?.ok || !data.summary) {
    return (
      <DataCard title="Dashboard SISPERMBG">
        <div className="space-y-2 text-sm text-slate-700">
          <p className="font-semibold text-rose-700">
            {data?.error || "Database Neon belum terhubung."}
          </p>
          <p className="text-xs text-slate-500">
            Pastikan variabel <code className="font-mono">DATABASE_URL</code>{" "}
            sudah diatur dan jalankan <code className="font-mono">npm run setup:db</code>.
          </p>
        </div>
      </DataCard>
    );
  }

  const s = data.summary;
  const kpis = [
    { label: "PM Terbaru", value: s.latestPm.toLocaleString("id-ID"), icon: Users, href: "/penerima-manfaat" },
    { label: "Master Menu", value: `${s.totalMasterMenus} hari`, icon: Utensils, href: "/master-menu" },
    { label: "Total Food Cost", value: formatRupiah(s.totalFoodCost), icon: FileText, href: "/nilai-gizi" },
    { label: "PO Bahan Baku", value: `${s.totalPoCount} PO (${formatRupiah(s.totalPoValue)})`, icon: FileText, href: "/po-bahan" },
    { label: "Laporan IKSS", value: `${s.totalIkssReports} data`, icon: ClipboardList, href: "/ikss" },
    { label: "Rekaman SOP", value: `${s.totalSopRecords} data`, icon: ClipboardCheck, href: "/form-sop" },
    { label: "Katalog TKPI 2020", value: `${s.totalTkpiItems} bahan`, icon: Database, href: "/tkpi-2020" },
    { label: "Hari Update PM", value: `${s.totalPmDays} tanggal`, icon: Calendar, href: "/arsip" },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-slate-900">
            Dashboard Operasional
          </h1>
          <p className="text-sm text-slate-500">
            {data.sppg?.namaLembaga || "SPPG Aktif"}
          </p>
        </div>
        <Link
          href="/arsip"
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
        >
          Buka Arsip per Tanggal
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <Link
              key={kpi.label}
              href={kpi.href}
              className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs transition hover:border-emerald-300"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>{kpi.label}</span>
                <Icon className="h-4 w-4 text-emerald-600" />
              </div>
              <div className="mt-2 text-lg font-extrabold tabular-nums text-slate-900">
                {kpi.value}
              </div>
            </Link>
          );
        })}
      </div>

      <DataCard
        title="Aktivitas Tanggal Terbaru"
        subtitle="Klik tanggal untuk melihat seluruh isian panel & dokumen di halaman Arsip."
      >
        {!data.recentDays || data.recentDays.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
            Belum ada tanggal operasional tercatat. Mulai isi dari panel Update PM atau Master Menu.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs tabular-nums">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-4 font-bold">Tanggal</th>
                  <th className="py-2 pr-4 font-bold">Ringkasan</th>
                  <th className="py-2 pr-4 font-bold">PM</th>
                  <th className="py-2 pr-4 font-bold">Food Cost</th>
                  <th className="py-2 pr-4 font-bold">PO</th>
                  <th className="py-2 font-bold">Panel Terisi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.recentDays.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50">
                    <td className="py-2.5 pr-4 font-bold text-emerald-700">
                      <Link href={`/arsip?tanggal=${row.tanggal}`}>
                        {formatIndonesianDate(row.tanggal)}
                      </Link>
                    </td>
                    <td className="py-2.5 pr-4 text-slate-700">{row.ringkasan}</td>
                    <td className="py-2.5 pr-4 font-semibold">{row.totalPm}</td>
                    <td className="py-2.5 pr-4">{formatRupiah(row.totalFoodCost)}</td>
                    <td className="py-2.5 pr-4">{formatRupiah(row.totalPo)}</td>
                    <td className="py-2.5">
                      <div className="flex flex-wrap gap-1">
                        {(row.modulTerisi || []).map((mod) => (
                          <span
                            key={mod}
                            className="rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800"
                          >
                            {mod}
                          </span>
                        ))}
                      </div>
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
