"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Menu, X } from "lucide-react";
import { SidebarNav } from "./SidebarNav";

interface AppShellProps {
  children: React.ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="flex min-h-dvh bg-slate-50 text-slate-900 overflow-x-clip">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-slate-200 bg-white lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col">
        <div className="flex h-16 items-center gap-2.5 border-b border-slate-200 px-5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-600 text-xs font-black text-white">
            SP
          </div>
          <div className="min-w-0">
            <div className="truncate text-sm font-extrabold tracking-tight text-slate-900">
              SISPERMBG
            </div>
            <div className="truncate text-[11px] font-medium text-slate-500">
              Neon PostgreSQL · SPPG
            </div>
          </div>
        </div>
        <SidebarNav />
      </aside>

      {/* Mobile & Tablet Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <button
            type="button"
            aria-label="Tutup navigasi"
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col bg-white shadow-xl pt-safe pb-safe">
            <div className="flex h-14 items-center justify-between border-b border-slate-200 px-4">
              <span className="text-sm font-extrabold text-slate-900">
                SISPERMBG
              </span>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Tutup menu"
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <SidebarNav onNavigate={() => setMobileOpen(false)} />
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 pt-safe backdrop-blur-sm">
          <div className="flex h-14 items-center justify-between gap-2 px-3 sm:px-5 lg:h-16 lg:px-8">
            <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label="Buka menu"
                className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden"
              >
                <Menu className="h-5 w-5" />
              </button>
              <Link
                href="/dashboard"
                className="truncate text-sm font-bold text-slate-900 lg:text-base"
              >
                Sistem Perencanaan Menu Bergizi
              </Link>
            </div>
            <Link
              href="/arsip"
              className="shrink-0 whitespace-nowrap rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              Arsip
            </Link>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl 2xl:max-w-[1600px] flex-1 space-y-5 p-3 sm:p-5 lg:p-8 pb-[calc(4.5rem+env(safe-area-inset-bottom,0px))] lg:pb-8">
          {children}
        </main>

        {/* Phone bottom quick navigation bar */}
        <nav
          aria-label="Navigasi cepat mobile"
          className="fixed bottom-0 left-0 right-0 z-30 grid grid-cols-4 border-t border-slate-200 bg-white/95 pb-safe backdrop-blur-sm md:hidden"
        >
          <Link
            href="/dashboard"
            className="flex min-h-[52px] items-center justify-center text-[11px] font-bold text-slate-700 hover:bg-slate-50"
          >
            Dasbor
          </Link>
          <Link
            href="/master-menu"
            className="flex min-h-[52px] items-center justify-center text-[11px] font-bold text-slate-700 hover:bg-slate-50"
          >
            Menu
          </Link>
          <Link
            href="/ikss"
            className="flex min-h-[52px] items-center justify-center text-[11px] font-bold text-slate-700 hover:bg-slate-50"
          >
            IKSS
          </Link>
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="flex min-h-[52px] items-center justify-center text-[11px] font-bold text-emerald-700 hover:bg-emerald-50"
          >
            Semua
          </button>
        </nav>
      </div>
    </div>
  );
}
