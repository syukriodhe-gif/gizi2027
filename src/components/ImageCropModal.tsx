/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from "react";
import { Check, Crop, Move, RotateCw, X, ZoomIn, ZoomOut } from "lucide-react";

interface ImageCropModalProps {
  isOpen: boolean;
  imageSrc: string;
  title: string;
  mode: "logo" | "photo";
  onClose: () => void;
  onSave: (croppedDataUrl: string) => void;
}

type AspectPreset = {
  id: string;
  label: string;
  ratio: number; // width / height
  circlePreview?: boolean;
};

const LOGO_PRESETS: AspectPreset[] = [
  { id: "1:1", label: "Kotak 1:1", ratio: 1 },
  { id: "circle", label: "Bulat", ratio: 1, circlePreview: true },
  { id: "4:3", label: "Lebar 4:3", ratio: 4 / 3 },
];

const PHOTO_PRESETS: AspectPreset[] = [
  { id: "4:3", label: "4:3 (Standar)", ratio: 4 / 3 },
  { id: "16:9", label: "16:9 (Lanskap)", ratio: 16 / 9 },
  { id: "1:1", label: "1:1 (Kotak)", ratio: 1 },
];

export default function ImageCropModal({
  isOpen,
  imageSrc,
  title,
  mode,
  onClose,
  onSave,
}: ImageCropModalProps) {
  const presets = mode === "logo" ? LOGO_PRESETS : PHOTO_PRESETS;
  const [selectedPresetId, setSelectedPresetId] = useState(presets[0].id);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [rotationDeg, setRotationDeg] = useState(0);
  const [imgDims, setImgDims] = useState<{ w: number; h: number } | null>(null);
  const [saving, setSaving] = useState(false);

  const dragRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });

  const activePreset = presets.find((p) => p.id === selectedPresetId) || presets[0];

  useEffect(() => {
    if (!isOpen || !imageSrc) return;
    setSelectedPresetId(presets[0].id);
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    setRotationDeg(0);
    setSaving(false);

    const img = new Image();
    img.onload = () => {
      setImgDims({ w: Math.max(1, img.naturalWidth || img.width), h: Math.max(1, img.naturalHeight || img.height) });
    };
    img.src = imageSrc;
  }, [isOpen, imageSrc, mode]);

  if (!isOpen || !imageSrc) return null;

  const frameWidth = activePreset.ratio >= 1 ? 300 : Math.round(300 * activePreset.ratio);
  const frameHeight = Math.round(frameWidth / activePreset.ratio);

  const isSwapped = rotationDeg % 180 !== 0;
  const natW = imgDims ? (isSwapped ? imgDims.h : imgDims.w) : 1;
  const natH = imgDims ? (isSwapped ? imgDims.w : imgDims.h) : 1;

  // Base scale covers the crop frame so there are no empty gaps by default
  const baseScale = imgDims
    ? Math.max(frameWidth / natW, frameHeight / natH)
    : 1;
  const displayScale = baseScale * zoom;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: offset.x,
      origY: offset.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    e.preventDefault();
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    setOffset({
      x: Math.max(-frameWidth, Math.min(frameWidth, dragRef.current.origX + dx)),
      y: Math.max(-frameHeight, Math.min(frameHeight, dragRef.current.origY + dy)),
    });
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
  };

  const handleApplyCrop = async () => {
    if (!imgDims) return;
    setSaving(true);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("Gagal memuat gambar."));
        el.src = imageSrc;
      });

      const outWidth = mode === "logo" ? 384 : 640;
      const outHeight = Math.max(1, Math.round(outWidth / activePreset.ratio));
      const ratioToOut = outWidth / frameWidth;

      const canvas = document.createElement("canvas");
      canvas.width = outWidth;
      canvas.height = outHeight;
      const ctx = canvas.getContext("2d", { alpha: mode === "logo" });
      if (!ctx) throw new Error("Canvas tidak didukung browser.");

      if (mode === "logo") {
        ctx.clearRect(0, 0, outWidth, outHeight);
      } else {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, outWidth, outHeight);
      }

      ctx.save();
      ctx.translate(outWidth / 2 + offset.x * ratioToOut, outHeight / 2 + offset.y * ratioToOut);
      ctx.rotate((rotationDeg * Math.PI) / 180);
      const drawW = imgDims.w * displayScale * ratioToOut;
      const drawH = imgDims.h * displayScale * ratioToOut;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
      ctx.restore();

      let outUrl = "";
      if (mode === "logo") {
        const webp = canvas.toDataURL("image/webp", 0.86);
        outUrl = webp.startsWith("data:image/webp") && webp.length <= 95_000
          ? webp
          : canvas.toDataURL("image/png");
        if (outUrl.length > 95_000) {
          const whiteBg = document.createElement("canvas");
          whiteBg.width = outWidth;
          whiteBg.height = outHeight;
          const wctx = whiteBg.getContext("2d", { alpha: false });
          if (wctx) {
            wctx.fillStyle = "#ffffff";
            wctx.fillRect(0, 0, outWidth, outHeight);
            wctx.drawImage(canvas, 0, 0);
            outUrl = whiteBg.toDataURL("image/jpeg", 0.84);
          }
        }
      } else {
        const qualities = [0.82, 0.72, 0.6];
        outUrl = canvas.toDataURL("image/jpeg", qualities[0]);
        for (let i = 1; i < qualities.length && outUrl.length > 82_000; i++) {
          outUrl = canvas.toDataURL("image/jpeg", qualities[i]);
        }
      }

      onSave(outUrl);
      onClose();
    } catch {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[92] flex items-center justify-center bg-slate-900/65 backdrop-blur-xs p-3 sm:p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-slate-200 bg-slate-50/70">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
              <Crop className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">{title}</h3>
              <p className="text-[11px] text-slate-500 flex items-center gap-1">
                <Move className="w-3 h-3" />
                Seret gambar untuk mengatur posisi &amp; geser slider untuk perbesar.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Presets */}
        <div className="px-4 sm:px-5 py-2.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-white">
          <div className="flex flex-wrap items-center gap-1.5">
            {presets.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setSelectedPresetId(p.id);
                  setOffset({ x: 0, y: 0 });
                }}
                className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer transition ${
                  selectedPresetId === p.id
                    ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setRotationDeg((d) => (d + 90) % 360)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-semibold cursor-pointer"
            title="Putar 90°"
          >
            <RotateCw className="w-3.5 h-3.5" />
            <span>Putar 90°</span>
          </button>
        </div>

        {/* Crop Viewport */}
        <div className="p-5 bg-slate-900/5 flex flex-col items-center gap-4">
          <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            style={{ width: frameWidth, height: frameHeight }}
            className={`relative overflow-hidden border-2 border-emerald-500 shadow-md select-none touch-none cursor-grab active:cursor-grabbing ${
              mode === "logo"
                ? "bg-[repeating-conic-gradient(#e2e8f0_0%_25%,#ffffff_0%_50%)_50%/16px_16px]"
                : "bg-slate-200"
            } ${activePreset.circlePreview ? "rounded-full" : "rounded-xl"}`}
          >
            {imgDims && (
              <img
                src={imageSrc}
                alt="Pratinjau potong"
                draggable={false}
                style={{
                  position: "absolute",
                  left: "50%",
                  top: "50%",
                  width: imgDims.w * displayScale,
                  height: imgDims.h * displayScale,
                  maxWidth: "none",
                  transform: `translate(-50%, -50%) translate(${offset.x}px, ${offset.y}px) rotate(${rotationDeg}deg)`,
                }}
                className="pointer-events-none select-none"
              />
            )}
          </div>

          {/* Zoom Slider */}
          <div className="w-full max-w-xs flex items-center gap-2.5">
            <ZoomOut className="w-4 h-4 text-slate-500 shrink-0" />
            <input
              type="range"
              min={0.6}
              max={3}
              step={0.05}
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              className="flex-1 accent-emerald-600 cursor-pointer"
            />
            <ZoomIn className="w-4 h-4 text-slate-500 shrink-0" />
            <span className="text-[11px] font-mono tabular-nums text-slate-600 w-10 text-right">
              {Math.round(zoom * 100)}%
            </span>
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3 border-t border-slate-200 bg-white flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setOffset({ x: 0, y: 0 });
              setRotationDeg(0);
            }}
            className="text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
          >
            Reset Posisi
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleApplyCrop}
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition cursor-pointer disabled:opacity-50"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{saving ? "Memproses..." : "Terapkan & Simpan"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
