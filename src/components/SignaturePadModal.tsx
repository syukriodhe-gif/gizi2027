/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from "react";
import { Check, Eraser, PenTool, RotateCcw, Undo2, X } from "lucide-react";

interface SignaturePadModalProps {
  isOpen: boolean;
  roleLabel: string;
  onClose: () => void;
  onSave: (dataUrl: string) => void;
}

type StrokePoint = { x: number; y: number };
type Stroke = {
  color: string;
  width: number;
  points: StrokePoint[];
};

const INK_COLORS = [
  { id: "black", label: "Hitam", hex: "#0f172a" },
  { id: "navy", label: "Biru Tua", hex: "#1e3a8a" },
];

export default function SignaturePadModal({
  isOpen,
  roleLabel,
  onClose,
  onSave,
}: SignaturePadModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const strokesRef = useRef<Stroke[]>([]);
  const activeStrokeRef = useRef<Stroke | null>(null);
  const isDrawingRef = useRef(false);

  const [inkColor, setInkColor] = useState("#0f172a");
  const [lineWidth, setLineWidth] = useState(3);
  const [hasInk, setHasInk] = useState(false);

  const redrawCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const drawStroke = (s: Stroke) => {
      if (s.points.length === 0) return;
      ctx.save();
      ctx.strokeStyle = s.color;
      ctx.fillStyle = s.color;
      ctx.lineWidth = s.width;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      if (s.points.length === 1) {
        ctx.beginPath();
        ctx.arc(s.points[0].x, s.points[0].y, s.width / 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(s.points[0].x, s.points[0].y);
        for (let i = 1; i < s.points.length; i++) {
          const prev = s.points[i - 1];
          const curr = s.points[i];
          const midX = (prev.x + curr.x) / 2;
          const midY = (prev.y + curr.y) / 2;
          ctx.quadraticCurveTo(prev.x, prev.y, midX, midY);
        }
        const last = s.points[s.points.length - 1];
        ctx.lineTo(last.x, last.y);
        ctx.stroke();
      }
      ctx.restore();
    };

    strokesRef.current.forEach(drawStroke);
    if (activeStrokeRef.current) drawStroke(activeStrokeRef.current);
  };

  useEffect(() => {
    if (!isOpen) return;
    strokesRef.current = [];
    activeStrokeRef.current = null;
    isDrawingRef.current = false;
    setHasInk(false);
    const timer = window.setTimeout(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(320, Math.round(rect.width * dpr));
      canvas.height = Math.max(180, Math.round(rect.height * dpr));
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      redrawCanvas();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [isOpen]);

  if (!isOpen) return null;

  const getPointerPos = (e: React.PointerEvent<HTMLCanvasElement>): StrokePoint => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    isDrawingRef.current = true;
    const pt = getPointerPos(e);
    activeStrokeRef.current = {
      color: inkColor,
      width: lineWidth,
      points: [pt],
    };
    setHasInk(true);
    redrawCanvas();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current || !activeStrokeRef.current) return;
    e.preventDefault();
    const pt = getPointerPos(e);
    activeStrokeRef.current.points.push(pt);
    redrawCanvas();
  };

  const finishStroke = () => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    if (activeStrokeRef.current && activeStrokeRef.current.points.length > 0) {
      strokesRef.current.push(activeStrokeRef.current);
    }
    activeStrokeRef.current = null;
    setHasInk(strokesRef.current.length > 0);
    redrawCanvas();
  };

  const handleUndo = () => {
    strokesRef.current.pop();
    setHasInk(strokesRef.current.length > 0);
    redrawCanvas();
  };

  const handleClear = () => {
    strokesRef.current = [];
    activeStrokeRef.current = null;
    setHasInk(false);
    redrawCanvas();
  };

  const handleSave = () => {
    const canvas = canvasRef.current;
    if (!canvas || strokesRef.current.length === 0) return;

    // Trim transparent margin directly for crisp PDF/Word placement
    const out = canvas.toDataURL("image/png");
    onSave(out);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-slate-200 bg-slate-50/70">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0">
              <PenTool className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Papan Gambar TTD — {roleLabel}
              </h3>
              <p className="text-[11px] text-slate-500">
                Gunakan jari, stylus, atau mouse di area kotak. Otomatis dirapikan &amp; transparan.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition cursor-pointer"
            title="Tutup"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Toolbar */}
        <div className="px-4 sm:px-5 py-2.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-white">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold text-slate-500">Tinta:</span>
            {INK_COLORS.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setInkColor(c.hex)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer transition ${
                  inkColor === c.hex
                    ? "border-indigo-500 bg-indigo-50 text-indigo-900"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                <span
                  className="w-3 h-3 rounded-full border border-slate-300"
                  style={{ backgroundColor: c.hex }}
                />
                {c.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            {[
              { label: "Tipis", val: 2 },
              { label: "Sedang", val: 3 },
              { label: "Tebal", val: 4.5 },
            ].map((sz) => (
              <button
                key={sz.label}
                type="button"
                onClick={() => setLineWidth(sz.val)}
                className={`px-2 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer transition ${
                  lineWidth === sz.val
                    ? "border-slate-900 bg-slate-900 text-white"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                {sz.label}
              </button>
            ))}
          </div>
        </div>

        {/* Drawing Pad */}
        <div className="p-4 sm:p-5 bg-slate-50/60">
          <div className="relative rounded-xl border-2 border-dashed border-slate-300 bg-white overflow-hidden shadow-inner">
            <canvas
              ref={canvasRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={finishStroke}
              onPointerCancel={finishStroke}
              onPointerLeave={finishStroke}
              className="w-full h-56 sm:h-64 block touch-none cursor-crosshair"
            />
            {!hasInk && (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-slate-400">
                <PenTool className="w-6 h-6 mb-1.5 opacity-40" />
                <span className="text-xs font-medium">Goreskan tanda tangan Anda di sini</span>
              </div>
            )}
            <div className="pointer-events-none absolute left-6 right-6 bottom-8 border-b border-slate-200" />
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleUndo}
                disabled={!hasInk}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span>Urungkan</span>
              </button>
              <button
                type="button"
                onClick={handleClear}
                disabled={!hasInk}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 hover:border-rose-200 text-slate-700 hover:text-rose-700 text-xs font-semibold transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Eraser className="w-3.5 h-3.5" />
                <span>Bersihkan</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Batal</span>
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={!hasInk}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xs transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Pakai &amp; Simpan TTD</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
