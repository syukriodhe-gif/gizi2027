/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  getLiveMetricBoxForSection,
  HandbookCoverSectionId,
  HandbookCoverState,
  HandbookLogoCrop,
  LiveHandbookCoverStats,
  normalizeLogoCrop,
} from "./handbookCoverExport";
import { ensureOrganizationalDriveHierarchy, sanitizeDriveName } from "./googleDrive";

export const DEFAULT_POSTER_BG_PATH = "/assets/images/handbook_cover_bg.jpg";

async function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  if (!src || !src.trim()) return null;
  const trimmed = src.trim();

  let resolvedSrc = trimmed;
  try {
    if (trimmed.startsWith("/")) {
      const res = await fetch(trimmed);
      if (!res.ok) return null;
      const blob = await res.blob();
      resolvedSrc = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () =>
          resolve(typeof reader.result === "string" ? reader.result : "");
        reader.onerror = () => reject(new Error("read failed"));
        reader.readAsDataURL(blob);
      });
    }
  } catch {
    return null;
  }

  return await new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    if (!resolvedSrc.startsWith("data:")) {
      img.crossOrigin = "anonymous";
    }
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = resolvedSrc;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function fitFontSize(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  startSize: number,
  minSize: number,
  weight = "900",
  family = "Arial, sans-serif"
): number {
  let size = startSize;
  while (size > minSize) {
    ctx.font = `${weight} ${size}px ${family}`;
    if (ctx.measureText(text).width <= maxWidth) break;
    size -= 2;
  }
  return size;
}

function drawDefaultBgnSeal(ctx: CanvasRenderingContext2D, cx: number, cy: number, radius: number) {
  ctx.save();
  // Outer gold ring
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = "#F5F8FC";
  ctx.fill();
  ctx.lineWidth = radius * 0.055;
  ctx.strokeStyle = "#C69320";
  ctx.stroke();

  // Inner blue border ring
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.89, 0, Math.PI * 2);
  ctx.lineWidth = radius * 0.14;
  ctx.strokeStyle = "#0F3D73";
  ctx.stroke();

  // Inner sky-blue shield circle
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.72, 0, Math.PI * 2);
  ctx.fillStyle = "#DCEBFA";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#C69320";
  ctx.stroke();

  // Center stylized golden crest + leaf emblem
  ctx.fillStyle = "#D49B1A";
  ctx.beginPath();
  ctx.moveTo(cx, cy - radius * 0.42);
  ctx.lineTo(cx + radius * 0.25, cy - radius * 0.12);
  ctx.lineTo(cx + radius * 0.16, cy + radius * 0.22);
  ctx.lineTo(cx, cy + radius * 0.34);
  ctx.lineTo(cx - radius * 0.16, cy + radius * 0.22);
  ctx.lineTo(cx - radius * 0.25, cy - radius * 0.12);
  ctx.closePath();
  ctx.fill();

  // Shield red-white center
  ctx.fillStyle = "#B91C1C";
  ctx.fillRect(cx - radius * 0.09, cy - radius * 0.15, radius * 0.18, radius * 0.11);
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(cx - radius * 0.09, cy - radius * 0.04, radius * 0.18, radius * 0.11);

  // Two green nutrition leaves below crest
  ctx.fillStyle = "#15803D";
  ctx.beginPath();
  ctx.ellipse(cx - radius * 0.16, cy + radius * 0.34, radius * 0.15, radius * 0.07, -0.45, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(cx + radius * 0.16, cy + radius * 0.34, radius * 0.15, radius * 0.07, 0.45, 0, Math.PI * 2);
  ctx.fill();

  // Circular label text along top & bottom inside ring
  const topLabel = "BADAN GIZI NASIONAL";
  const botLabel = "REPUBLIK INDONESIA";
  ctx.fillStyle = "#FFFFFF";
  ctx.font = `900 ${Math.round(radius * 0.125)}px Arial, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const topSpan = Math.PI * 0.72;
  for (let i = 0; i < topLabel.length; i++) {
    const angle = -Math.PI / 2 - topSpan / 2 + (topSpan * i) / Math.max(1, topLabel.length - 1);
    ctx.save();
    ctx.translate(cx + Math.cos(angle) * radius * 0.89, cy + Math.sin(angle) * radius * 0.89);
    ctx.rotate(angle + Math.PI / 2);
    ctx.fillText(topLabel[i], 0, 0);
    ctx.restore();
  }

  const botSpan = Math.PI * 0.68;
  for (let i = 0; i < botLabel.length; i++) {
    const angle = Math.PI / 2 + botSpan / 2 - (botSpan * i) / Math.max(1, botLabel.length - 1);
    ctx.save();
    ctx.translate(cx + Math.cos(angle) * radius * 0.89, cy + Math.sin(angle) * radius * 0.89);
    ctx.rotate(angle - Math.PI / 2);
    ctx.fillText(botLabel[i], 0, 0);
    ctx.restore();
  }

  ctx.restore();
}

function drawLogoInCircle(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  crop: HandbookLogoCrop | undefined,
  cx: number,
  cy: number,
  radius: number
) {
  const c = normalizeLogoCrop(crop);
  const sx = Math.max(0, (c.left / 100) * img.width);
  const sy = Math.max(0, (c.top / 100) * img.height);
  const sw = Math.max(1, img.width * Math.max(0.05, 1 - (c.left + c.right) / 100));
  const sh = Math.max(1, img.height * Math.max(0.05, 1 - (c.top + c.bottom) / 100));

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();
  ctx.clip();

  const innerBox = radius * 1.72;
  const s = Math.min(innerBox / sw, innerBox / sh);
  const lw = sw * s;
  const lh = sh * s;
  ctx.drawImage(img, sx, sy, sw, sh, cx - lw / 2, cy - lh / 2, lw, lh);
  ctx.restore();

  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = "#C69320";
  ctx.stroke();
}

export async function renderHandbookPosterToPng(params: {
  state: HandbookCoverState;
  sectionId: HandbookCoverSectionId;
  leftLogo?: string;
  rightLogo?: string;
  leftLogoCrop?: HandbookLogoCrop;
  rightLogoCrop?: HandbookLogoCrop;
  orientation?: "portrait" | "landscape";
  stats: LiveHandbookCoverStats;
}): Promise<{ blob: Blob; bytes: Uint8Array; dataUrl: string }> {
  const {
    state,
    sectionId,
    leftLogo,
    rightLogo,
    leftLogoCrop,
    rightLogoCrop,
    orientation = "portrait",
    stats,
  } = params;
  const sec = state.sections[sectionId];

  const width = orientation === "landscape" ? 1754 : 1240;
  const height = orientation === "landscape" ? 1240 : 1754;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Browser canvas tidak tersedia.");
  }

  // White base
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, width, height);

  // Load background artwork (custom URL or generated BGN cover template)
  const bgSrc = (state.customBgUrl || "").trim() || DEFAULT_POSTER_BG_PATH;
  const bgImg = await loadImageElement(bgSrc);
  if (bgImg) {
    const scale = Math.max(width / bgImg.width, height / bgImg.height);
    const drawW = bgImg.width * scale;
    const drawH = bgImg.height * scale;
    const dx = (width - drawW) / 2;
    const dy = (height - drawH) / 2;
    ctx.drawImage(bgImg, dx, dy, drawW, drawH);
  }

  const isLand = orientation === "landscape";
  const cx = width / 2;

  // 1. Top center circular seals — 2 Logos Centered Side-by-Side (Logo BGN & Logo SPPG)
  const customLeftSrc = (state.customLeftLogoUrl || "").trim();
  const customRightSrc = (state.customLogoUrl || "").trim();
  const profileLeftSrc = (leftLogo || "").trim();
  const profileRightSrc = (rightLogo || "").trim();

  let leftImg = customLeftSrc ? await loadImageElement(customLeftSrc) : null;
  let effectiveLeftCrop: HandbookLogoCrop | undefined = undefined;
  if (!leftImg && profileLeftSrc) {
    leftImg = await loadImageElement(profileLeftSrc);
    effectiveLeftCrop = normalizeLogoCrop(leftLogoCrop);
  }

  let rightImg = customRightSrc ? await loadImageElement(customRightSrc) : null;
  let effectiveRightCrop: HandbookLogoCrop | undefined = undefined;
  if (!rightImg && profileRightSrc) {
    rightImg = await loadImageElement(profileRightSrc);
    effectiveRightCrop = normalizeLogoCrop(rightLogoCrop);
  }

  const logoY = isLand ? 84 : 132;
  if (leftImg && rightImg) {
    const dualRadius = isLand ? 52 : 76;
    const gap = isLand ? 22 : 28;
    const leftCx = cx - (dualRadius + gap / 2);
    const rightCx = cx + (dualRadius + gap / 2);
    drawLogoInCircle(ctx, leftImg, effectiveLeftCrop, leftCx, logoY, dualRadius);
    drawLogoInCircle(ctx, rightImg, effectiveRightCrop, rightCx, logoY, dualRadius);
  } else if (!leftImg && rightImg) {
    const dualRadius = isLand ? 52 : 76;
    const gap = isLand ? 22 : 28;
    const leftCx = cx - (dualRadius + gap / 2);
    const rightCx = cx + (dualRadius + gap / 2);
    drawDefaultBgnSeal(ctx, leftCx, logoY, dualRadius);
    drawLogoInCircle(ctx, rightImg, effectiveRightCrop, rightCx, logoY, dualRadius);
  } else if (leftImg && !rightImg) {
    const singleRadius = isLand ? 58 : 86;
    drawLogoInCircle(ctx, leftImg, effectiveLeftCrop, cx, logoY, singleRadius);
  } else {
    const singleRadius = isLand ? 58 : 88;
    drawDefaultBgnSeal(ctx, cx, logoY, singleRadius);
  }

  // 2. Top Kicker (e.g. "LAPORAN" / "HANDBOOK RESMI")
  const kickerY = isLand ? 176 : 268;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#082F68";
  const kickerText = (sec.kickerTop || "LAPORAN").toUpperCase();
  const kickerSize = fitFontSize(ctx, kickerText, width * 0.72, isLand ? 38 : 54, 24, "900");
  ctx.font = `900 ${kickerSize}px Arial, sans-serif`;
  ctx.fillText(kickerText, cx, kickerY);

  // 3. Main Giant Bold Navy Title (Editable Section / Handbook Title)
  const mainHeadline = (
    sectionId === "cover_utama" ? state.handbookTitle : sec.sectionTitle
  ).toUpperCase();
  const titleY = isLand ? 242 : 368;
  const titleSize = fitFontSize(ctx, mainHeadline, width * 0.86, isLand ? 68 : 102, 36, "900");
  ctx.font = `900 ${titleSize}px Arial, sans-serif`;
  ctx.fillStyle = "#062A61";
  ctx.fillText(mainHeadline, cx, titleY);

  // 4. Navy Ribbon Banner with Gold Border ("MAKAN BERGIZI GRATIS")
  const ribbonText = (state.ribbonText || "MAKAN BERGIZI GRATIS").toUpperCase();
  const ribbonW = isLand ? width * 0.68 : width * 0.86;
  const ribbonH = isLand ? 70 : 104;
  const ribbonX = cx - ribbonW / 2;
  const ribbonY = isLand ? 298 : 444;

  ctx.save();
  // Ribbon banner path with notched festive sides
  ctx.beginPath();
  ctx.moveTo(ribbonX + 26, ribbonY);
  ctx.lineTo(ribbonX + ribbonW - 26, ribbonY);
  ctx.quadraticCurveTo(ribbonX + ribbonW, ribbonY, ribbonX + ribbonW - 8, ribbonY + ribbonH * 0.35);
  ctx.lineTo(ribbonX + ribbonW - 2, ribbonY + ribbonH * 0.5);
  ctx.lineTo(ribbonX + ribbonW - 8, ribbonY + ribbonH * 0.65);
  ctx.quadraticCurveTo(ribbonX + ribbonW, ribbonY + ribbonH, ribbonX + ribbonW - 26, ribbonY + ribbonH);
  ctx.lineTo(ribbonX + 26, ribbonY + ribbonH);
  ctx.quadraticCurveTo(ribbonX, ribbonY + ribbonH, ribbonX + 8, ribbonY + ribbonH * 0.65);
  ctx.lineTo(ribbonX + 2, ribbonY + ribbonH * 0.5);
  ctx.lineTo(ribbonX + 8, ribbonY + ribbonH * 0.35);
  ctx.quadraticCurveTo(ribbonX, ribbonY, ribbonX + 26, ribbonY);
  ctx.closePath();

  const ribGrad = ctx.createLinearGradient(ribbonX, ribbonY, ribbonX + ribbonW, ribbonY);
  ribGrad.addColorStop(0, "#0A3A7E");
  ribGrad.addColorStop(0.5, "#0E4B9A");
  ribGrad.addColorStop(1, "#08316D");
  ctx.fillStyle = ribGrad;
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = "#FACC15";
  ctx.stroke();

  const ribFontSize = fitFontSize(ctx, ribbonText, ribbonW - 60, isLand ? 42 : 60, 22, "900");
  ctx.font = `900 ${ribFontSize}px Arial, sans-serif`;
  ctx.fillStyle = "#FFFFFF";
  ctx.fillText(ribbonText, cx, ribbonY + ribbonH / 2 + 2);
  ctx.restore();

  // 5. SPPG Institution Name
  const instY = isLand ? 404 : 592;
  const instText = state.institutionName || "SPPG Aktif";
  const instFontSize = fitFontSize(ctx, instText, width * 0.85, isLand ? 34 : 46, 20, "800");
  ctx.font = `800 ${instFontSize}px Arial, sans-serif`;
  ctx.fillStyle = "#082F68";
  ctx.fillText(instText, cx, instY);

  // 6. Yellow Paint-Brush Banner ("Bulan Oktober" / Period)
  const brushW = isLand ? 780 : 880;
  const brushH = isLand ? 68 : 96;
  const brushX = cx - brushW / 2;
  const brushY = isLand ? 434 : 636;
  ctx.save();
  ctx.fillStyle = "#FDE047";
  drawRoundedRect(ctx, brushX, brushY, brushW, brushH, 24);
  ctx.fill();

  // Brush edge highlights
  ctx.fillStyle = "#FACC15";
  drawRoundedRect(ctx, brushX + 18, brushY + brushH - 16, brushW - 36, 12, 6);
  ctx.fill();

  // Decorative blue splash marks left & right (matching screenshot!)
  ctx.fillStyle = "#0D47A1";
  [-1, 1].forEach((dir) => {
    const sx = cx + dir * (brushW / 2 + 22);
    const sy = brushY + brushH / 2;
    [-0.38, 0, 0.38].forEach((ang, idx) => {
      ctx.save();
      ctx.translate(sx, sy + (idx - 1) * 20);
      ctx.rotate(ang * dir);
      drawRoundedRect(ctx, dir > 0 ? 0 : -30, -4, 30, 8, 4);
      ctx.fill();
      ctx.restore();
    });
  });

  const periodText = state.periodLabel || "Bulan Berjalan";
  const periodSize = fitFontSize(
    ctx,
    periodText,
    brushW - 44,
    isLand ? 34 : 46,
    18,
    "italic 700",
    "Georgia, serif"
  );
  ctx.font = `italic 700 ${periodSize}px Georgia, serif`;
  ctx.fillStyle = "#082F68";
  ctx.fillText(periodText, cx, brushY + brushH / 2 + 2);
  ctx.restore();

  // 7. Two Angled Clipboard Illustration Cards (Left Blue + Right Green)
  const cardW = isLand ? 390 : 475;
  const cardH = isLand ? 340 : 450;
  const cardsCenterY = isLand ? 700 : 1035;
  const leftCardX = cx - (isLand ? 215 : 255);
  const rightCardX = cx + (isLand ? 215 : 255);

  // LEFT BLUE CLIPBOARD
  ctx.save();
  ctx.translate(leftCardX, cardsCenterY);
  ctx.rotate(-0.055);
  ctx.shadowColor = "rgba(15, 23, 42, 0.16)";
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 10;

  // Clipboard outer blue frame
  ctx.fillStyle = "#026AA7";
  drawRoundedRect(ctx, -cardW / 2, -cardH / 2, cardW, cardH, 24);
  ctx.fill();
  ctx.shadowColor = "transparent";

  // Top clip handle
  ctx.fillStyle = "#026AA7";
  drawRoundedRect(ctx, -78, -cardH / 2 - 22, 156, 40, 18);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, -cardH / 2 - 6, 10, 0, Math.PI * 2);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();

  // Inner white sheet
  ctx.fillStyle = "#FFFFFF";
  drawRoundedRect(ctx, -cardW / 2 + 18, -cardH / 2 + 26, cardW - 36, cardH - 44, 16);
  ctx.fill();

  // Blue circle icon badge + Clipboard Title
  const iconCx = -cardW / 2 + 78;
  const iconCy = -cardH / 2 + 86;
  ctx.beginPath();
  ctx.arc(iconCx, iconCy, 34, 0, Math.PI * 2);
  ctx.fillStyle = "#026AA7";
  ctx.fill();
  // Eye / checklist glyph inside circle
  ctx.strokeStyle = "#FFFFFF";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.ellipse(iconCx, iconCy, 20, 12, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(iconCx, iconCy, 6, 0, Math.PI * 2);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();

  ctx.textAlign = "left";
  ctx.fillStyle = "#082F68";
  const leftTitleWords = (sec.leftClipboardTitle || "Cheklis Uji").split(" ");
  const leftLine1 = leftTitleWords[0] || "";
  const leftLine2 = leftTitleWords.slice(1).join(" ");
  ctx.font = `900 ${isLand ? 20 : 25}px Arial, sans-serif`;
  ctx.fillText(leftLine1, iconCx + 48, iconCy - (leftLine2 ? 12 : 0));
  if (leftLine2) {
    const subSize = fitFontSize(ctx, leftLine2, cardW - 160, isLand ? 19 : 23, 14, "800");
    ctx.font = `800 ${subSize}px Arial, sans-serif`;
    ctx.fillText(leftLine2, iconCx + 48, iconCy + 16);
  }

  // Checklist rows with green checkmark squares
  const startRowY = -cardH / 2 + 158;
  const rowStep = isLand ? 46 : 62;
  sec.leftClipboardItems.forEach((item, idx) => {
    const ry = startRowY + idx * rowStep;
    // Green checkbox
    ctx.fillStyle = "#16803C";
    drawRoundedRect(ctx, -cardW / 2 + 54, ry - 15, 30, 30, 6);
    ctx.fill();
    // White check tick
    ctx.strokeStyle = "#FFFFFF";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-cardW / 2 + 61, ry);
    ctx.lineTo(-cardW / 2 + 67, ry + 7);
    ctx.lineTo(-cardW / 2 + 78, ry - 7);
    ctx.stroke();

    // Label
    ctx.fillStyle = "#0F172A";
    const itemSize = fitFontSize(ctx, item, cardW - 135, isLand ? 18 : 22, 13, "700");
    ctx.font = `700 ${itemSize}px Arial, sans-serif`;
    ctx.fillText(item, -cardW / 2 + 100, ry);

    // Subtle divider line
    ctx.strokeStyle = "#CBD5E1";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-cardW / 2 + 48, ry + rowStep * 0.48);
    ctx.lineTo(cardW / 2 - 42, ry + rowStep * 0.48);
    ctx.stroke();
  });
  ctx.restore();

  // RIGHT GREEN CLIPBOARD
  ctx.save();
  ctx.translate(rightCardX, cardsCenterY);
  ctx.rotate(0.05);
  ctx.shadowColor = "rgba(15, 23, 42, 0.16)";
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 10;

  ctx.fillStyle = "#168049";
  drawRoundedRect(ctx, -cardW / 2, -cardH / 2, cardW, cardH, 24);
  ctx.fill();
  ctx.shadowColor = "transparent";

  // Top clip handle
  ctx.fillStyle = "#168049";
  drawRoundedRect(ctx, -78, -cardH / 2 - 22, 156, 40, 18);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, -cardH / 2 - 6, 10, 0, Math.PI * 2);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();

  // Inner white sheet
  ctx.fillStyle = "#FFFFFF";
  drawRoundedRect(ctx, -cardW / 2 + 18, -cardH / 2 + 26, cardW - 36, cardH - 44, 16);
  ctx.fill();

  // Green circle badge + Title
  const gIconCx = -cardW / 2 + 78;
  const gIconCy = -cardH / 2 + 86;
  ctx.beginPath();
  ctx.arc(gIconCx, gIconCy, 34, 0, Math.PI * 2);
  ctx.fillStyle = "#168049";
  ctx.fill();
  // Bowl icon inside circle
  ctx.fillStyle = "#FFFFFF";
  ctx.beginPath();
  ctx.arc(gIconCx, gIconCy + 2, 18, 0, Math.PI);
  ctx.fill();
  ctx.fillRect(gIconCx - 10, gIconCy + 20, 20, 4);

  ctx.textAlign = "left";
  ctx.fillStyle = "#082F68";
  const rightWords = (sec.rightClipboardTitle || "Cheklis Sampel").split(" ");
  const rLine1 = rightWords[0] || "";
  const rLine2 = rightWords.slice(1).join(" ");
  ctx.font = `900 ${isLand ? 20 : 25}px Arial, sans-serif`;
  ctx.fillText(rLine1, gIconCx + 48, gIconCy - (rLine2 ? 12 : 0));
  if (rLine2) {
    const rSubSize = fitFontSize(ctx, rLine2, cardW - 160, isLand ? 19 : 23, 14, "800");
    ctx.font = `800 ${rSubSize}px Arial, sans-serif`;
    ctx.fillText(rLine2, gIconCx + 48, gIconCy + 16);
  }

  // Right Clipboard Grid Table
  const tblX = -cardW / 2 + 34;
  const tblY = -cardH / 2 + 144;
  const tblW = cardW - 68;
  const colWidths = [tblW * 0.28, tblW * 0.37, tblW * 0.35];
  const headerH = isLand ? 42 : 52;
  const rowH = isLand ? 28 : 38;

  // Header background
  ctx.fillStyle = "#DCEBFF";
  ctx.fillRect(tblX, tblY, tblW, headerH);
  ctx.strokeStyle = "#3B82F6";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(tblX, tblY, tblW, headerH + rowH * 4);

  let cxCursor = tblX;
  ctx.textAlign = "center";
  ctx.fillStyle = "#082F68";
  sec.rightClipboardCols.forEach((col, ci) => {
    const cw = colWidths[ci];
    if (ci > 0) {
      ctx.beginPath();
      ctx.moveTo(cxCursor, tblY);
      ctx.lineTo(cxCursor, tblY + headerH + rowH * 4);
      ctx.stroke();
    }
    const cSize = fitFontSize(ctx, col, cw - 12, isLand ? 13 : 16, 10, "800");
    ctx.font = `800 ${cSize}px Arial, sans-serif`;
    ctx.fillText(col, cxCursor + cw / 2, tblY + headerH / 2);
    cxCursor += cw;
  });

  // Grid horizontal rows + live summary rows for non-formulir sections
  const metrics = getLiveMetricBoxForSection(sectionId, stats, state.editionLabel);
  for (let r = 0; r < 4; r++) {
    const ry = tblY + headerH + r * rowH;
    ctx.beginPath();
    ctx.moveTo(tblX, ry);
    ctx.lineTo(tblX + tblW, ry);
    ctx.stroke();

    if (sectionId !== "formulir" && r < metrics.length) {
      const m = metrics[r];
      ctx.fillStyle = "#334155";
      ctx.font = `700 ${isLand ? 11 : 13}px Arial, sans-serif`;
      ctx.fillText(String(r + 1), tblX + colWidths[0] / 2, ry + rowH / 2);
      ctx.fillText(m.label.slice(0, 18), tblX + colWidths[0] + colWidths[1] / 2, ry + rowH / 2);
      ctx.fillStyle = "#0F3D73";
      ctx.font = `800 ${isLand ? 11 : 13}px Arial, sans-serif`;
      ctx.fillText(
        m.value.slice(0, 18),
        tblX + colWidths[0] + colWidths[1] + colWidths[2] / 2,
        ry + rowH / 2
      );
    }
  }
  ctx.restore();

  // Center overlapping Blue Check Seal between the two clipboards
  ctx.save();
  const sealY = cardsCenterY - (isLand ? 36 : 55);
  ctx.beginPath();
  ctx.arc(cx, sealY, isLand ? 34 : 44, 0, Math.PI * 2);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, sealY, isLand ? 28 : 37, 0, Math.PI * 2);
  ctx.fillStyle = "#0A4A99";
  ctx.fill();
  ctx.strokeStyle = "#FFFFFF";
  ctx.lineWidth = isLand ? 6 : 8;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(cx - 14, sealY + 1);
  ctx.lineTo(cx - 3, sealY + 12);
  ctx.lineTo(cx + 16, sealY - 10);
  ctx.stroke();
  ctx.restore();

  // 8. Bottom Right Slogan on Blue Wave ("Gizi Baik Generasi Hebat")
  if (state.sloganLine1 || state.sloganLine2) {
    ctx.save();
    const slX = width - (isLand ? 165 : 195);
    const slY = height - (isLand ? 78 : 118);
    ctx.translate(slX, slY);
    ctx.rotate(-0.11);
    ctx.textAlign = "center";
    ctx.fillStyle = "#FFFFFF";
    ctx.font = `italic 700 ${isLand ? 28 : 36}px Georgia, serif`;
    ctx.fillText(state.sloganLine1 || "Gizi Baik", 0, -20);
    ctx.fillText(state.sloganLine2 || "Generasi Hebat", 0, 22);

    // Yellow underline stroke
    ctx.strokeStyle = "#FDE047";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(-120, 48);
    ctx.quadraticCurveTo(0, 38, 125, 42);
    ctx.stroke();
    ctx.restore();
  }

  let blob: Blob;
  try {
    blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => {
        if (b) resolve(b);
        else reject(new Error("Gagal merender gambar cover PNG."));
      }, "image/png");
    });
  } catch {
    throw new Error(
      "Gambar eksternal memblokir CORS ekspor Canvas. Gunakan tombol Upload Gambar atau kosongkan URL kustom untuk menggunakan desain BGN bawaan."
    );
  }

  const bytes = new Uint8Array(await blob.arrayBuffer());
  const dataUrl = canvas.toDataURL("image/png");
  return { blob, bytes, dataUrl };
}

/**
 * Extracts selected Handbook Cover(s) directly to a native Google Doc saved in the user's
 * Google Drive folder and returns a clickable Google Docs edit/preview URL.
 */
export async function extractHandbookCoverToGoogleDocs(params: {
  accessToken: string;
  state: HandbookCoverState;
  sectionIds: HandbookCoverSectionId[];
  leftLogo?: string;
  rightLogo?: string;
  leftLogoCrop?: HandbookLogoCrop;
  rightLogoCrop?: HandbookLogoCrop;
  orientation?: "portrait" | "landscape";
  paperSize?: "A4" | "F4";
  stats: LiveHandbookCoverStats;
  userEmail?: string;
  sppgName?: string;
  userRole?: string;
}): Promise<{
  documentId: string;
  title: string;
  editUrl: string;
  previewUrl: string;
  folderLink?: string;
  hierarchyPath: string;
}> {
  const {
    accessToken,
    state,
    sectionIds,
    leftLogo,
    rightLogo,
    leftLogoCrop,
    rightLogoCrop,
    orientation = "portrait",
    paperSize = "A4",
    stats,
    userEmail,
    sppgName,
    userRole,
  } = params;

  const renderedPages: Array<{ id: HandbookCoverSectionId; title: string; dataUrl: string }> = [];
  for (const id of sectionIds) {
    const res = await renderHandbookPosterToPng({
      state,
      sectionId: id,
      leftLogo,
      rightLogo,
      leftLogoCrop,
      rightLogoCrop,
      orientation,
      stats,
    });
    renderedPages.push({
      id,
      title: state.sections[id]?.sectionTitle || id,
      dataUrl: res.dataUrl,
    });
  }

  const hierarchy = await ensureOrganizationalDriveHierarchy(accessToken, {
    sppgName: sppgName || state.institutionName || "SPPG Aktif",
    userEmail: userEmail || "Akun_Pengguna",
    userRole: userRole || "USER",
    periodLabel: state.periodLabel || "Periode Berjalan",
    folderCategory: "Cover Handbook SPPG",
  });

  const safeTitle = sanitizeDriveName(
    `${state.handbookTitle || "Cover_Handbook"}_${sectionIds.length > 1 ? "Bundel_8_Cover" : sectionIds[0]}`,
    "Cover_Handbook_SPPG"
  );

  const pageWidthStyle = orientation === "landscape" ? "297mm" : "210mm";
  const pageSizeCss = `${paperSize === "F4" ? "215mm 330mm" : "A4"} ${orientation}`;
  const htmlParts = [
    `<!DOCTYPE html><html><head><meta charset="utf-8"><style>@page{size:${pageSizeCss};margin:6mm;}body{font-family:Arial,sans-serif;margin:0;padding:0;}.cover-page{page-break-after:always;text-align:center;}.cover-page:last-child{page-break-after:auto;}.cover-page img{width:100%;max-width:${pageWidthStyle};height:auto;display:block;margin:0 auto;}</style></head><body>`,
    ...renderedPages.map(
      (p) =>
        `<div class="cover-page"><img src="${p.dataUrl}" alt="${p.title.replace(/"/g, "")}" /></div>`
    ),
    `</body></html>`,
  ].join("");

  const metadata = {
    name: safeTitle,
    mimeType: "application/vnd.google-apps.document",
    parents: [hierarchy.targetFolder.id],
  };

  const boundary = `sispermbg_cover_${Date.now()}_${Math.random().toString(16).slice(2)}`;
  const bodyStr =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: text/html; charset=UTF-8\r\n\r\n` +
    `${htmlParts}\r\n` +
    `--${boundary}--`;

  const uploadRes = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": `multipart/related; boundary=${boundary}`,
      },
      body: new Blob([bodyStr], { type: `multipart/related; boundary=${boundary}` }),
    }
  );

  if (!uploadRes.ok) {
    const errText = await uploadRes.text().catch(() => "");
    throw new Error(
      `Gagal membuat tautan Google Docs Cover (${uploadRes.status}): ${errText || "Periksa izin Google Docs & Drive."}`
    );
  }

  const created = (await uploadRes.json()) as {
    id: string;
    name: string;
    webViewLink?: string;
  };

  const editUrl =
    created.webViewLink ||
    `https://docs.google.com/document/d/${encodeURIComponent(created.id)}/edit`;
  const previewUrl = `https://docs.google.com/document/d/${encodeURIComponent(created.id)}/preview`;

  return {
    documentId: created.id,
    title: created.name || safeTitle,
    editUrl,
    previewUrl,
    folderLink: hierarchy.targetFolder.webViewLink,
    hierarchyPath: hierarchy.hierarchyPath,
  };
}
