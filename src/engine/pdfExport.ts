import {
  PDFDocument,
  StandardFonts,
  appendBezierCurve,
  clip,
  closePath,
  degrees,
  endPath,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  setLineWidth,
  setStrokingColor,
  stroke,
  type PDFFont,
  type PDFImage,
  type PDFPage,
} from 'pdf-lib';
import type {
  AlbumPage,
  AlbumProject,
  ExportMode,
  ExportScope,
  PageElement,
  PhotoAsset,
  PreflightIssue,
  PreflightReport,
} from '../types/photobook';
import { getOriginalBlob } from './assetStorage';
import { normalizeQuarterRotation } from './exifParser';
import { calculateSpineWidthMm, mmToPt } from './themes';

function hexToRgb(hex: string) {
  const clean = (hex || '#191816').replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean.padEnd(6, '0');
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  return rgb(
    Number.isFinite(r) ? r : 0,
    Number.isFinite(g) ? g : 0,
    Number.isFinite(b) ? b : 0
  );
}

export function computeElementEffectivePpi(el: PageElement, asset: PhotoAsset | undefined): number | null {
  if (!asset || el.type !== 'photo' || el.widthMm <= 0 || el.heightMm <= 0) return null;
  let pxW = asset.orientedWidthPx;
  let pxH = asset.orientedHeightPx;
  if (el.crop) {
    pxW = pxW * Math.max(0.01, el.crop.w);
    pxH = pxH * Math.max(0.01, el.crop.h);
  }
  const ppiW = pxW / (el.widthMm / 25.4);
  const ppiH = pxH / (el.heightMm / 25.4);
  return Math.min(ppiW, ppiH);
}

export function runPreflightValidation(
  project: AlbumProject,
  assetMap: Map<string, PhotoAsset>
): PreflightReport {
  const issues: PreflightIssue[] = [];
  const settings = project.settings;
  const usedAssetIds = new Set<string>();
  let totalEmbeddedBytes = 0;
  let directJpegCount = 0;
  let losslessPngCount = 0;
  let convertedCount = 0;
  let lowestPpi: number | null = null;
  let ppiSum = 0;
  let ppiCount = 0;

  project.pages.forEach((page, pIdx) => {
    const pageNum = pIdx + 1;
    const isRightPage = pageNum % 2 === 1;
    const safeLeft = settings.safeZoneMm;
    const safeRight = settings.trimWidthMm - settings.safeZoneMm;
    const safeTop = settings.safeZoneMm;
    const safeBottom = settings.trimHeightMm - settings.safeZoneMm;

    // Check overlaps between photo elements on the same page
    const photos = page.elements.filter((e) => e.type === 'photo');
    for (let i = 0; i < photos.length; i++) {
      for (let j = i + 1; j < photos.length; j++) {
        const a = photos[i];
        const b = photos[j];
        const ox = Math.min(a.xMm + a.widthMm, b.xMm + b.widthMm) - Math.max(a.xMm, b.xMm);
        const oy = Math.min(a.yMm + a.heightMm, b.yMm + b.heightMm) - Math.max(a.yMm, b.yMm);
        if (ox > 0.5 && oy > 0.5) {
          issues.push({
            id: `ov_${page.id}_${i}_${j}`,
            severity: 'warning',
            code: 'OVERLAP',
            message: `Two photographs overlap by ${ox.toFixed(1)} × ${oy.toFixed(1)} mm on page ${pageNum}.`,
            pageId: page.id,
            pageNumber: pageNum,
            elementId: a.id,
          });
        }
      }
    }

    for (const el of page.elements) {
      // Bounds check against trim and safe zone
      if (
        el.xMm < -0.5 ||
        el.yMm < -0.5 ||
        el.xMm + el.widthMm > page.trimWidthMm + 0.5 ||
        el.yMm + el.heightMm > page.trimHeightMm + 0.5
      ) {
        issues.push({
          id: `trim_${el.id}`,
          severity: 'warning',
          code: 'OUT_OF_TRIM',
          message: `Element extends beyond trim boundary on page ${pageNum}.`,
          pageId: page.id,
          pageNumber: pageNum,
          elementId: el.id,
        });
      } else if (
        el.type === 'text' &&
        (el.xMm < safeLeft - 0.5 ||
          el.yMm < safeTop - 0.5 ||
          el.xMm + el.widthMm > safeRight + 0.5 ||
          el.yMm + el.heightMm > safeBottom + 0.5)
      ) {
        issues.push({
          id: `safe_${el.id}`,
          severity: 'warning',
          code: 'OUT_OF_SAFE_ZONE',
          message: `Text sits close to trim edge (outside ${settings.safeZoneMm} mm safe zone) on page ${pageNum}.`,
          pageId: page.id,
          pageNumber: pageNum,
          elementId: el.id,
        });
      }

      if (el.type === 'photo' && el.assetId) {
        const asset = assetMap.get(el.assetId);
        if (!asset) {
          issues.push({
            id: `miss_${el.id}`,
            severity: 'error',
            code: 'MISSING_ASSET',
            message: `Missing original asset reference on page ${pageNum}.`,
            pageId: page.id,
            pageNumber: pageNum,
            elementId: el.id,
            assetId: el.assetId,
          });
          continue;
        }
        usedAssetIds.add(asset.id);
        totalEmbeddedBytes += asset.fileSizeBytes;
        if (asset.format === 'jpeg') directJpegCount++;
        else if (asset.format === 'png') losslessPngCount++;
        else convertedCount++;

        const ppi = computeElementEffectivePpi(el, asset);
        if (ppi !== null) {
          ppiSum += ppi;
          ppiCount++;
          if (lowestPpi === null || ppi < lowestPpi) lowestPpi = ppi;
          if (ppi < settings.warnPpi) {
            issues.push({
              id: `ppi_${el.id}`,
              severity: ppi < 120 ? 'error' : 'warning',
              code: 'LOW_PPI',
              message: `"${asset.fileName}" prints at ${Math.round(ppi)} PPI on page ${pageNum} (target ${settings.targetPpi} PPI).`,
              pageId: page.id,
              pageNumber: pageNum,
              elementId: el.id,
              assetId: asset.id,
              metric: `${Math.round(ppi)} PPI`,
            });
          }
        }

        if (el.crop || el.fitMode === 'cover') {
          issues.push({
            id: `crop_${el.id}`,
            severity: 'info',
            code: 'CROPPED_PHOTO',
            message: `"${asset.fileName}" uses intentional cropping on page ${pageNum}.`,
            pageId: page.id,
            pageNumber: pageNum,
            elementId: el.id,
            assetId: asset.id,
          });
        }

        if (asset.format === 'webp' || asset.format === 'heic' || asset.format === 'tiff' || asset.format === 'gif' || asset.format === 'bmp') {
          issues.push({
            id: `fmt_${el.id}`,
            severity: asset.format === 'heic' ? 'error' : 'info',
            code: 'FORMAT_CONVERTED',
            message:
              asset.format === 'heic'
                ? `"${asset.fileName}" is HEIC and must be converted to JPEG/PNG before PDF embedding.`
                : `"${asset.fileName}" (${asset.format.toUpperCase()}) will be converted losslessly to PNG for PDF 1.7 embedding.`,
            pageId: page.id,
            pageNumber: pageNum,
            elementId: el.id,
            assetId: asset.id,
          });
        }

        if (!asset.hasIccProfile) {
          // Only report once per project as quiet info below
        }
      }
    }
    void isRightPage;
  });

  // Check unused included photos
  const unusedCount = project.assetIds.filter((id) => {
    const a = assetMap.get(id);
    return a && a.included && !usedAssetIds.has(id) && project.cover.coverAssetId !== id;
  }).length;

  if (unusedCount > 0) {
    issues.push({
      id: 'unused_summary',
      severity: 'info',
      code: 'UNUSED_PHOTOS',
      message: `${unusedCount} included photo${unusedCount === 1 ? ' is' : 's are'} currently sitting in the unused tray.`,
      metric: `${unusedCount} unused`,
    });
  }

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  const infoCount = issues.filter((i) => i.severity === 'info').length;
  const sheetCount = Math.max(1, Math.ceil(project.pages.length / 2));
  const spineWidthMm = calculateSpineWidthMm(project.pages.length, settings);

  return {
    checkedAt: Date.now(),
    isPrintReady: errorCount === 0,
    errorCount,
    warningCount,
    infoCount,
    issues,
    totalEmbeddedBytes,
    directJpegCount,
    losslessPngCount,
    convertedCount,
    lowestPpi: lowestPpi !== null ? Math.round(lowestPpi) : null,
    averagePpi: ppiCount > 0 ? Math.round(ppiSum / ppiCount) : null,
    pageCount: project.pages.length,
    sheetCount,
    spineWidthMm,
  };
}

function exifUnmirroredCwDeg(exifOrientation: number): 0 | 90 | 180 | 270 {
  if (exifOrientation === 6) return 90;
  if (exifOrientation === 3) return 180;
  if (exifOrientation === 8) return 270;
  return 0;
}

function getPdfRotationForAsset(
  asset: PhotoAsset,
  crop: PageElement['crop'],
  mode: ExportMode
): 0 | 90 | 180 | 270 {
  if (!crop && mode !== 'sharing' && asset.format === 'jpeg' && [1, 3, 6, 8].includes(asset.exifOrientation)) {
    return normalizeQuarterRotation(exifUnmirroredCwDeg(asset.exifOrientation) + (asset.userRotationDeg ?? 0));
  }
  return 0;
}

function drawRotatedCanvas(
  ctx: CanvasRenderingContext2D,
  source: ImageBitmap | HTMLCanvasElement,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
  rotDeg: 0 | 90 | 180 | 270
) {
  if (rotDeg === 0) {
    ctx.drawImage(source, 0, 0, srcW, srcH, 0, 0, dstW, dstH);
    return;
  }
  ctx.save();
  if (rotDeg === 90) {
    ctx.translate(dstH, 0);
    ctx.rotate(Math.PI / 2);
  } else if (rotDeg === 180) {
    ctx.translate(dstW, dstH);
    ctx.rotate(Math.PI);
  } else if (rotDeg === 270) {
    ctx.translate(0, dstW);
    ctx.rotate(-Math.PI / 2);
  }
  ctx.drawImage(source, 0, 0, srcW, srcH, 0, 0, dstW, dstH);
  ctx.restore();
}

function drawImageWithQuarterRotation(
  pdfPage: PDFPage,
  img: PDFImage,
  xPt: number,
  yBottomPt: number,
  wPt: number,
  hPt: number,
  totalCwDeg: 0 | 90 | 180 | 270,
  opacity = 1,
  extraTiltDeg = 0
) {
  if (totalCwDeg === 90) {
    pdfPage.drawImage(img, {
      x: xPt,
      y: yBottomPt + hPt,
      width: hPt,
      height: wPt,
      rotate: degrees(-90 - extraTiltDeg),
      opacity,
    });
  } else if (totalCwDeg === 270) {
    pdfPage.drawImage(img, {
      x: xPt + wPt,
      y: yBottomPt,
      width: hPt,
      height: wPt,
      rotate: degrees(90 - extraTiltDeg),
      opacity,
    });
  } else if (totalCwDeg === 180) {
    pdfPage.drawImage(img, {
      x: xPt + wPt,
      y: yBottomPt + hPt,
      width: wPt,
      height: hPt,
      rotate: degrees(180 - extraTiltDeg),
      opacity,
    });
  } else {
    pdfPage.drawImage(img, {
      x: xPt,
      y: yBottomPt,
      width: wPt,
      height: hPt,
      rotate: extraTiltDeg ? degrees(-extraTiltDeg) : undefined,
      opacity,
    });
  }
}

// Convert non-PDF-native image blob to lossless PNG (or opt-in sharing JPEG)
async function convertBlobForPdf(
  blob: Blob,
  mode: ExportMode,
  bgHex: string,
  userRotDeg: 0 | 90 | 180 | 270 = 0,
  maxSharingPx = 1600
): Promise<{ bytes: Uint8Array; kind: 'png' | 'jpeg' }> {
  const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  let w = bitmap.width;
  let h = bitmap.height;

  if (mode === 'sharing' && Math.max(w, h) > maxSharingPx) {
    const scale = maxSharingPx / Math.max(w, h);
    w = Math.max(1, Math.round(w * scale));
    h = Math.max(1, Math.round(h * scale));
  }

  const swap = userRotDeg === 90 || userRotDeg === 270;
  const canvas = document.createElement('canvas');
  canvas.width = swap ? h : w;
  canvas.height = swap ? w : h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    throw new Error('Could not initialize offscreen canvas for image conversion.');
  }
  if (mode === 'sharing') {
    ctx.fillStyle = bgHex || '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  drawRotatedCanvas(ctx, bitmap, bitmap.width, bitmap.height, w, h, userRotDeg);
  bitmap.close();

  const targetMime = mode === 'sharing' ? 'image/jpeg' : 'image/png';
  const quality = mode === 'sharing' ? 0.8 : undefined;
  const outBlob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Image conversion returned empty blob.'))),
      targetMime,
      quality
    )
  );
  return {
    bytes: new Uint8Array(await outBlob.arrayBuffer()),
    kind: mode === 'sharing' ? 'jpeg' : 'png',
  };
}

async function cropBlobLosslesslyToPng(
  blob: Blob,
  crop: { x: number; y: number; w: number; h: number },
  mode: ExportMode,
  userRotDeg: 0 | 90 | 180 | 270 = 0
): Promise<{ bytes: Uint8Array; kind: 'png' | 'jpeg' }> {
  const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  const baseSwap = userRotDeg === 90 || userRotDeg === 270;
  const fullW = baseSwap ? bitmap.height : bitmap.width;
  const fullH = baseSwap ? bitmap.width : bitmap.height;

  let source: ImageBitmap | HTMLCanvasElement = bitmap;
  let rotCanvas: HTMLCanvasElement | null = null;
  if (userRotDeg !== 0) {
    rotCanvas = document.createElement('canvas');
    rotCanvas.width = fullW;
    rotCanvas.height = fullH;
    const rctx = rotCanvas.getContext('2d');
    if (!rctx) {
      bitmap.close();
      throw new Error('Failed to rotate image on canvas.');
    }
    drawRotatedCanvas(rctx, bitmap, bitmap.width, bitmap.height, bitmap.width, bitmap.height, userRotDeg);
    bitmap.close();
    source = rotCanvas;
  }

  const sx = Math.max(0, Math.round(crop.x * fullW));
  const sy = Math.max(0, Math.round(crop.y * fullH));
  const sw = Math.max(1, Math.min(fullW - sx, Math.round(crop.w * fullW)));
  const sh = Math.max(1, Math.min(fullH - sy, Math.round(crop.h * fullH)));

  const canvas = document.createElement('canvas');
  canvas.width = sw;
  canvas.height = sh;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    if (!rotCanvas) bitmap.close();
    throw new Error('Failed to crop image on canvas.');
  }
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, sw, sh);
  if (!rotCanvas) bitmap.close();

  const mime = mode === 'sharing' ? 'image/jpeg' : 'image/png';
  const outBlob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Crop export failed.'))), mime, mode === 'sharing' ? 0.8 : undefined)
  );
  return {
    bytes: new Uint8Array(await outBlob.arrayBuffer()),
    kind: mode === 'sharing' ? 'jpeg' : 'png',
  };
}

function wrapTextLines(text: string, font: PDFFont, fontSizePt: number, maxWidthPt: number): string[] {
  const paragraphs = text.split('\n');
  const lines: string[] = [];
  for (const para of paragraphs) {
    if (!para.trim()) {
      lines.push('');
      continue;
    }
    const words = para.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, fontSizePt) <= maxWidthPt || !current) {
        current = candidate;
      } else {
        lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

function sanitizePdfText(str: string): string {
  // Standard PDF WinAnsi encoding safety fallback
  return str
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2013/g, '-')
    .replace(/\u2014/g, '--')
    .replace(/\u2026/g, '...')
    .replace(/\u00b7/g, '·')
    .replace(/[^\x20-\xFF]/g, '');
}

interface ExportFontSet {
  serif: PDFFont;
  serifBold: PDFFont;
  serifItalic: PDFFont;
  sans: PDFFont;
  sansBold: PDFFont;
  sansItalic: PDFFont;
}

function pickFont(fonts: ExportFontSet, family: string, weight: number, italic: boolean): PDFFont {
  const isSerif = /fraunces|cormorant|lora|serif|garamond|playfair/i.test(family);
  if (isSerif) {
    if (italic) return fonts.serifItalic;
    return weight >= 600 ? fonts.serifBold : fonts.serif;
  }
  if (italic) return fonts.sansItalic;
  return weight >= 600 ? fonts.sansBold : fonts.sans;
}

export interface PdfExportResult {
  bytes: Uint8Array;
  fileName: string;
  pageCount: number;
  directJpegEmbedded: number;
  losslessPngEmbedded: number;
  convertedImages: number;
  byteExactVerified: boolean;
}

export async function exportAlbumToPdf(
  project: AlbumProject,
  assetMap: Map<string, PhotoAsset>,
  mode: ExportMode,
  scope: ExportScope,
  onProgress?: (pct: number, label: string) => void
): Promise<PdfExportResult> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(project.cover.title || project.name);
  pdfDoc.setAuthor(project.cover.author || 'Folio Photobook');
  pdfDoc.setCreator('Folio Automatic Photobook Creator');
  pdfDoc.setProducer('Folio Local-First PDF Engine');
  pdfDoc.setCreationDate(new Date());

  const fonts: ExportFontSet = {
    serif: await pdfDoc.embedFont(StandardFonts.TimesRoman),
    serifBold: await pdfDoc.embedFont(StandardFonts.TimesRomanBold),
    serifItalic: await pdfDoc.embedFont(StandardFonts.TimesRomanItalic),
    sans: await pdfDoc.embedFont(StandardFonts.Helvetica),
    sansBold: await pdfDoc.embedFont(StandardFonts.HelveticaBold),
    sansItalic: await pdfDoc.embedFont(StandardFonts.HelveticaOblique),
  };

  const settings = project.settings;
  const embeddedCache = new Map<string, PDFImage>();
  let directJpegEmbedded = 0;
  let losslessPngEmbedded = 0;
  let convertedImages = 0;

  const getPdfImage = async (asset: PhotoAsset, crop: PageElement['crop'], bgHex: string): Promise<PDFImage | null> => {
    const userRot = normalizeQuarterRotation(asset.userRotationDeg ?? 0);
    const cacheKey = `${asset.id}:${mode}:${userRot}:${crop ? `${crop.x.toFixed(3)},${crop.y.toFixed(3)},${crop.w.toFixed(3)},${crop.h.toFixed(3)}` : 'full'}`;
    const cached = embeddedCache.get(cacheKey);
    if (cached) return cached;

    const blob = await getOriginalBlob(asset.id);
    if (!blob) return null;

    let img: PDFImage;
    if (crop) {
      const converted = await cropBlobLosslesslyToPng(blob, crop, mode, userRot);
      img = converted.kind === 'jpeg' ? await pdfDoc.embedJpg(converted.bytes) : await pdfDoc.embedPng(converted.bytes);
      convertedImages++;
    } else if (mode === 'sharing') {
      const converted = await convertBlobForPdf(blob, 'sharing', bgHex, userRot);
      img = await pdfDoc.embedJpg(converted.bytes);
      convertedImages++;
    } else if (asset.format === 'jpeg' && [1, 3, 6, 8].includes(asset.exifOrientation)) {
      // DIRECT VERBATIM JPEG BYTE STREAM EMBEDDING (zero re-encoding; EXIF + user 90° turns applied via PDF transform)
      const rawBytes = new Uint8Array(await blob.arrayBuffer());
      img = await pdfDoc.embedJpg(rawBytes);
      directJpegEmbedded++;
    } else if (asset.format === 'png' && asset.exifOrientation === 1 && userRot === 0) {
      // Direct lossless PNG embedding
      const rawBytes = new Uint8Array(await blob.arrayBuffer());
      img = await pdfDoc.embedPng(rawBytes);
      losslessPngEmbedded++;
    } else {
      // WebP / TIFF / GIF / BMP / HEIC / mirrored EXIF / rotated PNG fallback conversion to lossless PNG
      const converted = await convertBlobForPdf(blob, mode, bgHex, userRot);
      img = converted.kind === 'jpeg' ? await pdfDoc.embedJpg(converted.bytes) : await pdfDoc.embedPng(converted.bytes);
      convertedImages++;
    }

    embeddedCache.set(cacheKey, img);
    return img;
  };

  const renderPageElements = async (
    pdfPage: PDFPage,
    page: AlbumPage,
    originXMm: number,
    originYMm: number, // Distance from PDF top to page TRIM top
    mediaHeightMm: number,
    pageNumberLabel?: number
  ) => {
    const sorted = [...page.elements].sort((a, b) => {
      const za = a.type === 'text' ? Math.max(50, a.zIndex) : a.zIndex;
      const zb = b.type === 'text' ? Math.max(50, b.zIndex) : b.zIndex;
      return za - zb;
    });
    for (const el of sorted) {
      const xPt = mmToPt(originXMm + el.xMm);
      const yTopMm = originYMm + el.yMm;
      const wPt = mmToPt(el.widthMm);
      const hPt = mmToPt(el.heightMm);
      const yBottomPt = mmToPt(mediaHeightMm - (yTopMm + el.heightMm));

      if (el.type === 'divider-line') {
        pdfPage.drawRectangle({
          x: xPt,
          y: yBottomPt,
          width: wPt,
          height: Math.max(0.5, hPt),
          color: hexToRgb(el.style.backgroundColor || settings.accentColor),
          opacity: el.style.opacity ?? 1,
        });
      } else if (el.type === 'text' && el.text) {
        const font = pickFont(fonts, el.text.fontFamily, el.text.fontWeight, el.text.italic);
        const fontSize = el.text.fontSizePt;
        const lineH = fontSize * el.text.lineHeight;
        const safeContent = sanitizePdfText(el.text.content);
        const lines = wrapTextLines(safeContent, font, fontSize, wPt);
        const textColor = hexToRgb(el.text.color);

        lines.forEach((line, idx) => {
          const lineW = font.widthOfTextAtSize(line, fontSize);
          let lineX = xPt;
          if (el.text!.align === 'center') lineX = xPt + (wPt - lineW) / 2;
          else if (el.text!.align === 'right') lineX = xPt + wPt - lineW;
          const lineY = mmToPt(mediaHeightMm - yTopMm) - fontSize - idx * lineH;
          if (lineY >= yBottomPt - lineH) {
            pdfPage.drawText(line, {
              x: lineX,
              y: lineY,
              size: fontSize,
              font,
              color: textColor,
              opacity: el.style.opacity ?? 1,
            });
          }
        });
      } else if (el.type === 'photo' && el.assetId) {
        const asset = assetMap.get(el.assetId);
        if (!asset) continue;
        const img = await getPdfImage(asset, el.crop, page.background);
        if (!img) continue;

        // Reserve bottom space inside the photo's bounding slot if a caption is visible
        const hasCaption = Boolean(el.showCaption && (el.caption?.trim() || el.title?.trim()));
        const capFont = hasCaption ? pickFont(fonts, settings.bodyFont, 400, true) : null;
        const capSize = 8;
        const capLineH = capSize * 1.3;
        const capLines =
          hasCaption && capFont
            ? wrapTextLines(sanitizePdfText(el.caption?.trim() || el.title?.trim() || ''), capFont, capSize, wPt).slice(0, 3)
            : [];
        const rawCapReservePt = capLines.length > 0 ? capLines.length * capLineH + mmToPt(2.0) : 0;
        const capReservePt = Math.min(rawCapReservePt, hPt * 0.34);
        const photoAreaHPt = Math.max(10, hPt - capReservePt);
        const photoAreaYBottomPt = yBottomPt + capReservePt;
        const photoAreaHMm = Math.max(3, el.heightMm - capReservePt * (25.4 / 72));

        // Compute combined lossless PDF rotation (EXIF + user 90° left/right) and effective aspect ratio
        const totalCwDeg = getPdfRotationForAsset(asset, el.crop, mode);
        const swapAr = totalCwDeg === 90 || totalCwDeg === 270;
        const effectiveImgAr = swapAr ? img.height / img.width : img.width / img.height;
        const slotAr = el.widthMm / photoAreaHMm;
        let drawW = wPt;
        let drawH = photoAreaHPt;
        let drawX = xPt;
        let drawY = photoAreaYBottomPt;
        if (!el.crop && el.fitMode === 'contain' && Math.abs(effectiveImgAr - slotAr) / Math.max(effectiveImgAr, slotAr) > 0.01) {
          if (effectiveImgAr > slotAr) {
            drawH = wPt / effectiveImgAr;
            drawY = photoAreaYBottomPt + (photoAreaHPt - drawH) / 2;
          } else {
            drawW = photoAreaHPt * effectiveImgAr;
            drawX = xPt + (wPt - drawW) / 2;
          }
        }
        const borderRadiusPt = el.style.borderRadiusMm
          ? Math.max(0, Math.min(Math.min(wPt, photoAreaHPt) / 2, mmToPt(el.style.borderRadiusMm)))
          : 0;
        const borderWidthPt = el.style.borderWidthMm && el.style.borderWidthMm > 0 ? mmToPt(el.style.borderWidthMm) : 0;

        const pushRoundedRectPath = (x: number, y: number, w: number, h: number, r: number) => {
          const k = 0.5522847498;
          const kr = r * k;
          pdfPage.pushOperators(
            moveTo(x + r, y),
            lineTo(x + w - r, y),
            appendBezierCurve(x + w - r + kr, y, x + w, y + r - kr, x + w, y + r),
            lineTo(x + w, y + h - r),
            appendBezierCurve(x + w, y + h - r + kr, x + w - r + kr, y + h, x + w - r, y + h),
            lineTo(x + r, y + h),
            appendBezierCurve(x + r - kr, y + h, x, y + h - r + kr, x, y + h - r),
            lineTo(x, y + r),
            appendBezierCurve(x, y + r - kr, x + r - kr, y, x + r, y),
            closePath()
          );
        };

        if (borderRadiusPt > 0.25) {
          pdfPage.pushOperators(pushGraphicsState());
          pushRoundedRectPath(xPt, photoAreaYBottomPt, wPt, photoAreaHPt, borderRadiusPt);
          pdfPage.pushOperators(clip(), endPath());
        }

        drawImageWithQuarterRotation(
          pdfPage,
          img,
          drawX,
          drawY,
          drawW,
          drawH,
          totalCwDeg,
          el.style.opacity ?? 1,
          el.rotationDeg || 0
        );

        if (borderRadiusPt > 0.25) {
          pdfPage.pushOperators(popGraphicsState());
        }

        // Optional border around photo area (vector rounded path when radius > 0)
        if (borderWidthPt > 0) {
          if (borderRadiusPt > 0.25) {
            pdfPage.pushOperators(pushGraphicsState());
            pdfPage.pushOperators(setStrokingColor(hexToRgb(el.style.borderColor || '#D4D0C8')));
            pdfPage.pushOperators(setLineWidth(borderWidthPt));
            pushRoundedRectPath(xPt, photoAreaYBottomPt, wPt, photoAreaHPt, borderRadiusPt);
            pdfPage.pushOperators(stroke());
            pdfPage.pushOperators(popGraphicsState());
          } else {
            pdfPage.drawRectangle({
              x: xPt,
              y: photoAreaYBottomPt,
              width: wPt,
              height: photoAreaHPt,
              borderColor: hexToRgb(el.style.borderColor || '#D4D0C8'),
              borderWidth: borderWidthPt,
            });
          }
        }

        // Optional caption rendered inside reserved bottom band of element bounds
        if (capLines.length > 0 && capFont) {
          capLines.forEach((line, lIdx) => {
            const capY = photoAreaYBottomPt - mmToPt(1.3) - capSize - lIdx * capLineH;
            if (capY >= yBottomPt - 1) {
              pdfPage.drawText(line, {
                x: xPt,
                y: capY,
                size: capSize,
                font: capFont,
                color: hexToRgb(settings.textColor),
                opacity: 0.78,
              });
            }
          });
        }
      }
    }

    // Optional page number (outside photo area, inside safe footer margin)
    if (settings.showPageNumbers && pageNumberLabel && page.kind === 'content') {
      const label = String(pageNumberLabel);
      const isRight = pageNumberLabel % 2 === 1;
      const numFont = fonts.sans;
      const numSize = 8;
      const numW = numFont.widthOfTextAtSize(label, numSize);
      const xNum = isRight
        ? mmToPt(originXMm + page.trimWidthMm - settings.marginOuterMm) - numW
        : mmToPt(originXMm + settings.marginOuterMm);
      const yNum = mmToPt(mediaHeightMm - (originYMm + page.trimHeightMm - Math.max(7, settings.marginBottomMm * 0.45)));
      pdfPage.drawText(label, {
        x: xNum,
        y: yNum,
        size: numSize,
        font: numFont,
        color: hexToRgb(settings.textColor),
        opacity: 0.52,
      });
    }
  };

  const renderCoverFront = async (pdfPage: PDFPage, ox: number, oy: number, wMm: number, hMm: number, mediaH: number) => {
    const cover = project.cover;
    const titleFont = pickFont(fonts, settings.headingFont, 500, false);
    const bodyFont = pickFont(fonts, settings.bodyFont, 400, false);
    const textColor = hexToRgb(cover.textColor);
    const titleStr = sanitizePdfText(cover.title || project.name);
    const pad = cover.layout === 'full-bleed-safe' ? 0 : 24;

    if (cover.layout === 'split') {
      if (cover.coverAssetId) {
        const asset = assetMap.get(cover.coverAssetId);
        if (asset) {
          const img = await getPdfImage(asset, null, cover.backgroundColor);
          if (img) {
            const totalCwDeg = getPdfRotationForAsset(asset, null, mode);
            const ar = totalCwDeg === 90 || totalCwDeg === 270 ? img.height / img.width : img.width / img.height;
            const halfW = wMm * 0.5;
            let iw = halfW;
            let ih = iw / ar;
            if (ih > hMm) {
              ih = hMm;
              iw = ih * ar;
            }
            const ix = ox + (halfW - iw) / 2;
            const iyTop = oy + (hMm - ih) / 2;
            drawImageWithQuarterRotation(pdfPage, img, mmToPt(ix), mmToPt(mediaH - (iyTop + ih)), mmToPt(iw), mmToPt(ih), totalCwDeg);
          }
        }
      }
      const rx = ox + wMm * 0.5 + 14;
      const maxTw = mmToPt(wMm * 0.5 - 24);
      const tLines = wrapTextLines(titleStr, titleFont, 24, maxTw);
      tLines.forEach((l, idx) => {
        pdfPage.drawText(l, {
          x: mmToPt(rx),
          y: mmToPt(mediaH - (oy + hMm * 0.42)) - idx * 28,
          size: 24,
          font: titleFont,
          color: textColor,
        });
      });
      if (cover.subtitle) {
        const sLines = wrapTextLines(sanitizePdfText(cover.subtitle), bodyFont, 10.5, maxTw);
        sLines.forEach((l, idx) => {
          pdfPage.drawText(l, {
            x: mmToPt(rx),
            y: mmToPt(mediaH - (oy + hMm * 0.52)) - tLines.length * 10 - idx * 14,
            size: 10.5,
            font: bodyFont,
            color: textColor,
            opacity: 0.75,
          });
        });
      }
      if (cover.author) {
        pdfPage.drawText(sanitizePdfText(cover.author).toUpperCase(), {
          x: mmToPt(rx),
          y: mmToPt(mediaH - (oy + hMm - 18)),
          size: 8.5,
          font: bodyFont,
          color: textColor,
          opacity: 0.65,
        });
      }
      return;
    }

    if (cover.layout !== 'typographic' && cover.coverAssetId) {
      const asset = assetMap.get(cover.coverAssetId);
      if (asset) {
        const img = await getPdfImage(asset, null, cover.backgroundColor);
        if (img) {
          const totalCwDeg = getPdfRotationForAsset(asset, null, mode);
          const ar = totalCwDeg === 90 || totalCwDeg === 270 ? img.height / img.width : img.width / img.height;
          if (cover.layout === 'full-bleed-safe') {
            const slotAr = wMm / hMm;
            let iw = wMm;
            let ih = hMm;
            if (ar > slotAr) {
              iw = hMm * ar;
            } else {
              ih = wMm / ar;
            }
            const ix = ox + (wMm - iw) / 2;
            const iyTop = oy + (hMm - ih) / 2;
            drawImageWithQuarterRotation(pdfPage, img, mmToPt(ix), mmToPt(mediaH - (iyTop + ih)), mmToPt(iw), mmToPt(ih), totalCwDeg);
            pdfPage.drawRectangle({
              x: mmToPt(ox),
              y: mmToPt(mediaH - (oy + hMm)),
              width: mmToPt(wMm),
              height: mmToPt(hMm * 0.36),
              color: rgb(0, 0, 0),
              opacity: 0.45,
            });
          } else {
            const maxImgW = wMm - pad * 2;
            const maxImgH = hMm * 0.56;
            let iw = maxImgW;
            let ih = iw / ar;
            if (ih > maxImgH) {
              ih = maxImgH;
              iw = ih * ar;
            }
            const ix = ox + (wMm - iw) / 2;
            const iyTop = oy + pad;
            drawImageWithQuarterRotation(pdfPage, img, mmToPt(ix), mmToPt(mediaH - (iyTop + ih)), mmToPt(iw), mmToPt(ih), totalCwDeg);
          }
        }
      }
    }

    const useLightOverlay = cover.layout === 'full-bleed-safe' && Boolean(cover.coverAssetId);
    const activeInk = useLightOverlay ? rgb(1, 1, 1) : textColor;
    const titleSize = cover.layout === 'typographic' ? 36 : 28;
    const tw = titleFont.widthOfTextAtSize(titleStr, titleSize);
    const titleY =
      cover.layout === 'typographic' || !cover.coverAssetId
        ? mediaH - (oy + hMm * 0.46)
        : cover.layout === 'full-bleed-safe'
          ? mediaH - (oy + hMm * 0.8)
          : mediaH - (oy + hMm * 0.77);

    pdfPage.drawText(titleStr, {
      x: mmToPt(ox + wMm / 2) - tw / 2,
      y: mmToPt(titleY),
      size: titleSize,
      font: titleFont,
      color: activeInk,
    });

    if (cover.subtitle) {
      const subStr = sanitizePdfText(cover.subtitle);
      const subSize = 11;
      const sw = bodyFont.widthOfTextAtSize(subStr, subSize);
      pdfPage.drawText(subStr, {
        x: mmToPt(ox + wMm / 2) - sw / 2,
        y: mmToPt(titleY) - 22,
        size: subSize,
        font: bodyFont,
        color: activeInk,
        opacity: 0.78,
      });
    }

    if (cover.author) {
      const aStr = sanitizePdfText(cover.author).toUpperCase();
      const aSize = 9;
      const aw = bodyFont.widthOfTextAtSize(aStr, aSize);
      pdfPage.drawText(aStr, {
        x: mmToPt(ox + wMm / 2) - aw / 2,
        y: mmToPt(mediaH - (oy + hMm - 18)),
        size: aSize,
        font: bodyFont,
        color: activeInk,
        opacity: 0.7,
      });
    }
  };

  const renderCoverBack = async (pdfPage: PDFPage, ox: number, oy: number, wMm: number, hMm: number, mediaH: number) => {
    const cover = project.cover;
    const titleFont = pickFont(fonts, settings.headingFont, 500, false);
    const bodyFont = pickFont(fonts, settings.bodyFont, 400, true);
    const textColor = hexToRgb(cover.textColor);
    let cursorTopMm = oy + hMm * 0.36;

    if (cover.backCoverAssetId) {
      const asset = assetMap.get(cover.backCoverAssetId);
      if (asset) {
        const img = await getPdfImage(asset, null, cover.backgroundColor);
        if (img) {
          const totalCwDeg = getPdfRotationForAsset(asset, null, mode);
          const ar = totalCwDeg === 90 || totalCwDeg === 270 ? img.height / img.width : img.width / img.height;
          const maxW = wMm * 0.42;
          const maxH = hMm * 0.32;
          let iw = maxW;
          let ih = iw / ar;
          if (ih > maxH) {
            ih = maxH;
            iw = ih * ar;
          }
          const ix = ox + (wMm - iw) / 2;
          const iyTop = oy + hMm * 0.24;
          drawImageWithQuarterRotation(pdfPage, img, mmToPt(ix), mmToPt(mediaH - (iyTop + ih)), mmToPt(iw), mmToPt(ih), totalCwDeg);
          cursorTopMm = iyTop + ih + 10;
        }
      }
    }

    if (cover.backCoverTitle) {
      const bt = sanitizePdfText(cover.backCoverTitle);
      const bw = titleFont.widthOfTextAtSize(bt, 16);
      pdfPage.drawText(bt, {
        x: mmToPt(ox + wMm / 2) - bw / 2,
        y: mmToPt(mediaH - cursorTopMm),
        size: 16,
        font: titleFont,
        color: textColor,
      });
      cursorTopMm += 10;
    }

    if (cover.backBlurbs) {
      const lines = wrapTextLines(sanitizePdfText(cover.backBlurbs), bodyFont, 10.5, mmToPt(wMm - 56));
      lines.forEach((l, i) => {
        const lw = bodyFont.widthOfTextAtSize(l, 10.5);
        pdfPage.drawText(l, {
          x: mmToPt(ox + wMm / 2) - lw / 2,
          y: mmToPt(mediaH - cursorTopMm) - i * 15,
          size: 10.5,
          font: bodyFont,
          color: textColor,
          opacity: 0.78,
        });
      });
    }
  };

  // Export Scope Dispatch
  const bleed = Math.max(0, settings.bleedMm);
  const insideBleed = Math.max(0, settings.insideBleedMm);

  if (scope === 'cover-front' || scope === 'cover-back') {
    const wMm = settings.trimWidthMm;
    const hMm = settings.trimHeightMm;
    const mediaW = wMm + bleed * 2;
    const mediaH = hMm + bleed * 2;
    const page = pdfDoc.addPage([mmToPt(mediaW), mmToPt(mediaH)]);
    page.setMediaBox(0, 0, mmToPt(mediaW), mmToPt(mediaH));
    page.setBleedBox(0, 0, mmToPt(mediaW), mmToPt(mediaH));
    page.setTrimBox(mmToPt(bleed), mmToPt(bleed), mmToPt(wMm), mmToPt(hMm));
    page.drawRectangle({ x: 0, y: 0, width: mmToPt(mediaW), height: mmToPt(mediaH), color: hexToRgb(project.cover.backgroundColor) });
    if (scope === 'cover-front') {
      await renderCoverFront(page, bleed, bleed, wMm, hMm, mediaH);
    } else {
      await renderCoverBack(page, bleed, bleed, wMm, hMm, mediaH);
    }
  } else if (scope === 'cover-wraparound') {
    const spineMm = calculateSpineWidthMm(project.pages.length, settings);
    const wrapBleed = settings.bindingType === 'softcover' ? bleed : Math.max(bleed, 15);
    const wMm = settings.trimWidthMm;
    const hMm = settings.trimHeightMm;
    const totalTrimW = wMm * 2 + spineMm;
    const mediaW = totalTrimW + wrapBleed * 2;
    const mediaH = hMm + wrapBleed * 2;

    const page = pdfDoc.addPage([mmToPt(mediaW), mmToPt(mediaH)]);
    page.setMediaBox(0, 0, mmToPt(mediaW), mmToPt(mediaH));
    page.setBleedBox(0, 0, mmToPt(mediaW), mmToPt(mediaH));
    page.setTrimBox(mmToPt(wrapBleed), mmToPt(wrapBleed), mmToPt(totalTrimW), mmToPt(hMm));
    page.drawRectangle({ x: 0, y: 0, width: mmToPt(mediaW), height: mmToPt(mediaH), color: hexToRgb(project.cover.backgroundColor) });

    // Spine text rotated along spine
    const spineText = sanitizePdfText(project.cover.spineText || project.cover.title || project.name);
    if (spineMm >= 6 && spineText) {
      const f = pickFont(fonts, settings.headingFont, 500, false);
      const sz = Math.min(11, spineMm * 0.55);
      const tw = f.widthOfTextAtSize(spineText, sz);
      page.drawText(spineText, {
        x: mmToPt(wrapBleed + wMm + spineMm / 2) + sz * 0.35,
        y: mmToPt(mediaH / 2) + tw / 2,
        size: sz,
        font: f,
        color: hexToRgb(project.cover.textColor),
        rotate: degrees(-90),
      });
    }

    // Back cover left side
    await renderCoverBack(page, wrapBleed, wrapBleed, wMm, hMm, mediaH);

    // Front cover right side
    await renderCoverFront(page, wrapBleed + wMm + spineMm, wrapBleed, wMm, hMm, mediaH);
  } else if (scope === 'spreads') {
    const pages = project.pages;
    const totalSpreads = Math.ceil(pages.length / 2);
    for (let s = 0; s < totalSpreads; s++) {
      onProgress?.(Math.round(((s + 1) / Math.max(1, totalSpreads)) * 90), `Rendering spread ${s + 1} of ${totalSpreads}...`);
      const leftPage = pages[s * 2];
      const rightPage = pages[s * 2 + 1];
      const wMm = settings.trimWidthMm;
      const hMm = settings.trimHeightMm;
      const mediaW = wMm * 2 + bleed * 2;
      const mediaH = hMm + bleed * 2;

      const pdfPage = pdfDoc.addPage([mmToPt(mediaW), mmToPt(mediaH)]);
      pdfPage.setMediaBox(0, 0, mmToPt(mediaW), mmToPt(mediaH));
      pdfPage.setBleedBox(0, 0, mmToPt(mediaW), mmToPt(mediaH));
      pdfPage.setTrimBox(mmToPt(bleed), mmToPt(bleed), mmToPt(wMm * 2), mmToPt(hMm));

      if (leftPage) {
        pdfPage.drawRectangle({ x: 0, y: 0, width: mmToPt(bleed + wMm), height: mmToPt(mediaH), color: hexToRgb(leftPage.background) });
        await renderPageElements(pdfPage, leftPage, bleed, bleed, mediaH, s * 2 + 1);
      }
      if (rightPage) {
        pdfPage.drawRectangle({ x: mmToPt(bleed + wMm), y: 0, width: mmToPt(wMm + bleed), height: mmToPt(mediaH), color: hexToRgb(rightPage.background) });
        await renderPageElements(pdfPage, rightPage, bleed + wMm, bleed, mediaH, s * 2 + 2);
      }
    }
  } else {
    // Individual interior pages (optionally bundled with cover)
    if (scope === 'all-bundle') {
      const wMm = settings.trimWidthMm;
      const hMm = settings.trimHeightMm;
      const mediaW = wMm + bleed * 2;
      const mediaH = hMm + bleed * 2;
      const coverPage = pdfDoc.addPage([mmToPt(mediaW), mmToPt(mediaH)]);
      coverPage.setMediaBox(0, 0, mmToPt(mediaW), mmToPt(mediaH));
      coverPage.setBleedBox(0, 0, mmToPt(mediaW), mmToPt(mediaH));
      coverPage.setTrimBox(mmToPt(bleed), mmToPt(bleed), mmToPt(wMm), mmToPt(hMm));
      coverPage.drawRectangle({ x: 0, y: 0, width: mmToPt(mediaW), height: mmToPt(mediaH), color: hexToRgb(project.cover.backgroundColor) });
      await renderCoverFront(coverPage, bleed, bleed, wMm, hMm, mediaH);
    }

    for (let i = 0; i < project.pages.length; i++) {
      const page = project.pages[i];
      onProgress?.(
        Math.round(((i + 1) / Math.max(1, project.pages.length)) * 90),
        `Embedding page ${i + 1} of ${project.pages.length}...`
      );
      const isRightPage = (i + 1) % 2 === 1;
      const leftBleed = isRightPage ? insideBleed : bleed;
      const rightBleed = isRightPage ? bleed : insideBleed;
      const mediaW = page.trimWidthMm + leftBleed + rightBleed;
      const mediaH = page.trimHeightMm + bleed * 2;

      const pdfPage = pdfDoc.addPage([mmToPt(mediaW), mmToPt(mediaH)]);
      pdfPage.setMediaBox(0, 0, mmToPt(mediaW), mmToPt(mediaH));
      pdfPage.setBleedBox(0, 0, mmToPt(mediaW), mmToPt(mediaH));
      pdfPage.setTrimBox(mmToPt(leftBleed), mmToPt(bleed), mmToPt(page.trimWidthMm), mmToPt(page.trimHeightMm));

      // Extend background cleanly into bleed without enlarging or cropping photographs
      pdfPage.drawRectangle({
        x: 0,
        y: 0,
        width: mmToPt(mediaW),
        height: mmToPt(mediaH),
        color: hexToRgb(page.background),
      });

      await renderPageElements(pdfPage, page, leftBleed, bleed, mediaH, i + 1);
    }
  }

  onProgress?.(96, 'Finalizing PDF stream...');
  const bytes = await pdfDoc.save({ useObjectStreams: false });
  const safeName = (project.name || 'photobook').replace(/[^a-z0-9-_]+/gi, '_').toLowerCase();
  const suffix = scope === 'interior' ? '' : `_${scope}`;
  const modeTag = mode === 'original' ? '_original' : mode === 'sharing' ? '_sharing' : '_print';

  return {
    bytes,
    fileName: `${safeName}${suffix}${modeTag}.pdf`,
    pageCount: pdfDoc.getPageCount(),
    directJpegEmbedded,
    losslessPngEmbedded,
    convertedImages,
    byteExactVerified: mode === 'original' && convertedImages === 0,
  };
}

// Export single page as crisp PNG or JPEG raster image (explicit opt-in)
export async function exportSinglePageAsImage(
  page: AlbumPage,
  pageNumber: number,
  project: AlbumProject,
  assetMap: Map<string, PhotoAsset>,
  format: 'png' | 'jpeg',
  dpi = 150
): Promise<Blob> {
  const pxPerMm = dpi / 25.4;
  const wPx = Math.round(page.trimWidthMm * pxPerMm);
  const hPx = Math.round(page.trimHeightMm * pxPerMm);

  const canvas = document.createElement('canvas');
  canvas.width = wPx;
  canvas.height = hPx;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable.');

  ctx.fillStyle = page.background;
  ctx.fillRect(0, 0, wPx, hPx);

  const sorted = [...page.elements].sort((a, b) => a.zIndex - b.zIndex);
  for (const el of sorted) {
    const x = el.xMm * pxPerMm;
    const y = el.yMm * pxPerMm;
    const w = el.widthMm * pxPerMm;
    const h = el.heightMm * pxPerMm;

    if (el.type === 'divider-line') {
      ctx.save();
      ctx.globalAlpha = el.style.opacity ?? 1;
      ctx.fillStyle = el.style.backgroundColor || project.settings.accentColor;
      ctx.fillRect(x, y, w, Math.max(1, h));
      ctx.restore();
    } else if (el.type === 'photo' && el.assetId) {
      const asset = assetMap.get(el.assetId);
      if (!asset) continue;
      const blob = await getOriginalBlob(asset.id);
      if (!blob) continue;
      const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
      ctx.save();
      ctx.translate(x + w / 2, y + h / 2);
      if (el.rotationDeg) ctx.rotate((el.rotationDeg * Math.PI) / 180);
      ctx.globalAlpha = el.style.opacity ?? 1;
      if (el.crop) {
        const sx = el.crop.x * bitmap.width;
        const sy = el.crop.y * bitmap.height;
        const sw = el.crop.w * bitmap.width;
        const sh = el.crop.h * bitmap.height;
        ctx.drawImage(bitmap, sx, sy, sw, sh, -w / 2, -h / 2, w, h);
      } else {
        ctx.drawImage(bitmap, -w / 2, -h / 2, w, h);
      }
      ctx.restore();
      bitmap.close();
    } else if (el.type === 'text' && el.text) {
      ctx.save();
      ctx.globalAlpha = el.style.opacity ?? 1;
      ctx.fillStyle = el.text.color;
      const pxSize = (el.text.fontSizePt * 25.4 / 72) * pxPerMm;
      ctx.font = `${el.text.italic ? 'italic ' : ''}${el.text.fontWeight} ${pxSize}px "${el.text.fontFamily}", sans-serif`;
      ctx.textAlign = el.text.align;
      ctx.textBaseline = 'top';
      const anchorX = el.text.align === 'center' ? x + w / 2 : el.text.align === 'right' ? x + w : x;
      const lines = el.text.content.split('\n');
      lines.forEach((line, idx) => {
        ctx.fillText(line, anchorX, y + idx * pxSize * el.text!.lineHeight, w);
      });
      ctx.restore();
    }
  }

  if (project.settings.showPageNumbers && page.kind === 'content') {
    const isRight = pageNumber % 2 === 1;
    const pxSize = (8 * 25.4 / 72) * pxPerMm;
    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = project.settings.textColor;
    ctx.font = `400 ${pxSize}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = isRight ? 'right' : 'left';
    const xPos = isRight ? (page.trimWidthMm - project.settings.marginOuterMm) * pxPerMm : project.settings.marginOuterMm * pxPerMm;
    const yPos = (page.trimHeightMm - Math.max(7, project.settings.marginBottomMm * 0.45)) * pxPerMm;
    ctx.fillText(String(pageNumber), xPos, yPos);
    ctx.restore();
  }

  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Image export failed.'))),
      format === 'jpeg' ? 'image/jpeg' : 'image/png',
      format === 'jpeg' ? 0.94 : undefined
    )
  );
}
