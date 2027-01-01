"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  Archive,
  BookOpen,
  Building2,
  ClipboardCheck,
  ClipboardList,
  Database,
  FileText,
  FlaskConical,
  LayoutDashboard,
  Users,
  Utensils,
} from "lucide-react";

export const NAV_GROUPS = [
  {
    title: "Utama & Operasional",
    items: [
      { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
      { href: "/profil-sppg", label: "Profil SPPG", icon: Building2 },
      { href: "/penerima-manfaat", label: "Update PM", icon: Users },
      { href: "/master-menu", label: "Master Menu", icon: Utensils },
      { href: "/nilai-gizi", label: "Nilai Gizi & Cost", icon: Activity },
      { href: "/sandbox-gizi", label: "Sandbox Gizi", icon: FlaskConical },
      { href: "/po-bahan", label: "PO Bahan Baku", icon: FileText },
    ],
  },
  {
    title: "Mutu, SOP & Arsip",
    items: [
      { href: "/ikss", label: "IKSS", icon: ClipboardList },
      { href: "/form-sop", label: "Form SOP", icon: ClipboardCheck },
      { href: "/arsip", label: "Arsip", icon: Archive },
    ],
  },
  {
    title: "Referensi Standar",
    items: [
      { href: "/rujukan-juknis", label: "Rujukan Juknis", icon: BookOpen },
      { href: "/tkpi-2020", label: "TKPI 2020", icon: Database },
    ],
  },
] as const;

interface SidebarNavProps {
  onNavigate?: () => void;
}

export function SidebarNav({ onNavigate }: SidebarNavProps) {
  const pathname = usePathname();

  return (
    <nav className="flex flex-1 flex-col gap-5 overflow-y-auto px-3 py-4">
      {NAV_GROUPS.map((group) => (
        <div key={group.title} className="space-y-1">
          <div className="px-3 text-[11px] font-bold uppercase tracking-wider text-slate-400">
            {group.title}
          </div>
          {group.items.map((item) => {
            const Icon = item.icon;
            const active =
              pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigate}
                className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                  active
                    ? "bg-emerald-600 text-white shadow-xs"
                    : "text-slate-700 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    active ? "text-white" : "text-slate-500"
                  }`}
                />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
