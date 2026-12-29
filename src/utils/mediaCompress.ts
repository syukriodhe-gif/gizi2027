/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface CompressImageOptions {
  maxWidth: number;
  maxHeight: number;
  targetMaxChars: number;
  preserveTransparency?: boolean;
  jpegQualityStart?: number;
}

/**
 * Compresses an uploaded image File into a lightweight data URL so it fits safely
 * inside IndexedDB, localStorage, Firestore documents, and Supabase rows without
 * losing print clarity.
 */
export async function compressUploadedImage(
  file: File,
  options: CompressImageOptions
): Promise<string> {
  if (!file || !file.type.startsWith("image/")) {
    throw new Error("Format file tidak didukung. Pilih file gambar (JPG, PNG, WEBP).");
  }
  if (file.size > 30 * 1024 * 1024) {
    throw new Error("Ukuran file terlalu besar (maksimal 30 MB).");
  }

  // Keep tiny SVGs untouched unless too large (rasterize large SVGs safely)
  if (file.type === "image/svg+xml" && file.size <= 35_000) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
      reader.onerror = () => reject(new Error("Gagal membaca file SVG."));
      reader.readAsDataURL(file);
    });
  }

  const {
    maxWidth,
    maxHeight,
    targetMaxChars,
    preserveTransparency = false,
    jpegQualityStart = 0.84,
  } = options;

  let drawSource: CanvasImageSource | null = null;
  let bitmapToClose: ImageBitmap | null = null;
  let objectUrlToRevoke: string | null = null;
  let srcWidth = 0;
  let srcHeight = 0;

  try {
    if (typeof createImageBitmap === "function") {
      try {
        bitmapToClose = await createImageBitmap(file);
        srcWidth = bitmapToClose.width;
        srcHeight = bitmapToClose.height;
        drawSource = bitmapToClose;
      } catch {
        bitmapToClose = null;
      }
    }

    if (!drawSource) {
      objectUrlToRevoke = URL.createObjectURL(file);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.decoding = "async";
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("File gambar tidak dapat dibaca atau rusak."));
        el.src = objectUrlToRevoke!;
      });
      srcWidth = img.naturalWidth || img.width;
      srcHeight = img.naturalHeight || img.height;
      drawSource = img;
    }

    if (srcWidth <= 0 || srcHeight <= 0) {
      throw new Error("Dimensi gambar tidak valid.");
    }

    const scale = Math.min(1, maxWidth / srcWidth, maxHeight / srcHeight);
    let outW = Math.max(1, Math.round(srcWidth * scale));
    let outH = Math.max(1, Math.round(srcHeight * scale));

    const canvas = document.createElement("canvas");
    const render = (w: number, h: number, fillWhite: boolean) => {
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d", { alpha: !fillWhite });
      if (!ctx) {
        throw new Error("Browser tidak mendukung pemrosesan gambar kanvas.");
      }
      if (fillWhite) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, w, h);
      } else {
        ctx.clearRect(0, 0, w, h);
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(drawSource!, 0, 0, w, h);
    };

    if (preserveTransparency) {
      // Try WebP with alpha first (much smaller than PNG), then PNG fallback
      render(outW, outH, false);
      let result = canvas.toDataURL("image/png");
      if (result.length <= targetMaxChars) {
        return result;
      }
      const webpQualities = [0.88, 0.78, 0.68, 0.56];
      for (const q of webpQualities) {
        const candidate = canvas.toDataURL("image/webp", q);
        if (candidate.startsWith("data:image/webp")) {
          result = candidate;
          if (candidate.length <= targetMaxChars) return candidate;
        }
      }
      // Step down dimensions slightly while keeping crisp transparency
      if (result.length > targetMaxChars) {
        const shrink = Math.max(0.55, Math.sqrt(targetMaxChars / result.length) * 0.92);
        outW = Math.max(64, Math.round(outW * shrink));
        outH = Math.max(64, Math.round(outH * shrink));
        render(outW, outH, false);
        const smallerWebp = canvas.toDataURL("image/webp", 0.72);
        if (smallerWebp.startsWith("data:image/webp") && smallerWebp.length <= targetMaxChars * 1.15) {
          return smallerWebp;
        }
        const smallerPng = canvas.toDataURL("image/png");
        if (smallerPng.length <= targetMaxChars * 1.15) {
          return smallerPng;
        }
      }
    }

    render(outW, outH, true);
    const qualities = [jpegQualityStart, 0.74, 0.62, 0.5, 0.4];
    let out = canvas.toDataURL("image/jpeg", qualities[0]);
    for (let i = 1; i < qualities.length && out.length > targetMaxChars; i++) {
      out = canvas.toDataURL("image/jpeg", qualities[i]);
    }
    if (out.length > targetMaxChars) {
      const shrink = Math.max(0.5, Math.sqrt(targetMaxChars / out.length) * 0.92);
      outW = Math.max(80, Math.round(outW * shrink));
      outH = Math.max(80, Math.round(outH * shrink));
      render(outW, outH, true);
      out = canvas.toDataURL("image/jpeg", 0.62);
    }
    return out;
  } finally {
    if (bitmapToClose && typeof bitmapToClose.close === "function") {
      try {
        bitmapToClose.close();
      } catch {}
    }
    if (objectUrlToRevoke) {
      try {
        URL.revokeObjectURL(objectUrlToRevoke);
      } catch {}
    }
  }
}

export const compressLogoImage = (file: File) =>
  compressUploadedImage(file, {
    maxWidth: 420,
    maxHeight: 420,
    targetMaxChars: 90_000,
    preserveTransparency: true,
    jpegQualityStart: 0.85,
  });

export const compressCoverBackgroundImage = (file: File) =>
  compressUploadedImage(file, {
    maxWidth: 1200,
    maxHeight: 1600,
    targetMaxChars: 170_000,
    preserveTransparency: false,
    jpegQualityStart: 0.8,
  });
