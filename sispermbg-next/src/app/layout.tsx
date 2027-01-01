import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({ subsets: ["latin"] });

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0f172a",
};

export const metadata: Metadata = {
  title: "SISPERMBG — Sistem Perencanaan Menu Bergizi SPPG",
  description:
    "Aplikasi full-stack Next.js + Neon PostgreSQL untuk perencanaan menu siklus, kecukupan gizi TKPI 2020, food cost, PO bahan baku, IKSS, Form SOP, dan arsip per tanggal.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id">
      <body className={inter.className}>{children}</body>
    </html>
  );
}
