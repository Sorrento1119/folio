import type { CropRect } from '../types/photobook';

const MIN_CROP_SIZE = 0.08;

/**
 * Clamp a normalized crop rectangle into [0..1] x [0..1] preserving valid bounds.
 */
export function clampCropRect(crop: CropRect): CropRect {
  const w = Math.max(MIN_CROP_SIZE, Math.min(1, crop.w));
  const h = Math.max(MIN_CROP_SIZE, Math.min(1, crop.h));
  const x = Math.max(0, Math.min(1 - w, crop.x));
  const y = Math.max(0, Math.min(1 - h, crop.y));
  return {
    x: Number(x.toFixed(5)),
    y: Number(y.toFixed(5)),
    w: Number(w.toFixed(5)),
    h: Number(h.toFixed(5)),
  };
}

/**
 * Compute the default centered crop rect that fills `slotAr` with an image of aspect `imgAr`.
 */
export function getDefaultCoverCrop(imgAr: number, slotAr: number): CropRect {
  const safeImg = Math.max(0.05, imgAr || 1);
  const safeSlot = Math.max(0.05, slotAr || 1);
  if (safeImg > safeSlot) {
    // Image is wider than frame — crop left/right
    const w = Math.max(MIN_CROP_SIZE, Math.min(1, safeSlot / safeImg));
    return clampCropRect({ x: (1 - w) / 2, y: 0, w, h: 1 });
  }
  // Image is taller than frame — crop top/bottom
  const h = Math.max(MIN_CROP_SIZE, Math.min(1, safeImg / safeSlot));
  return clampCropRect({ x: 0, y: (1 - h) / 2, w: 1, h });
}

/**
 * Returns the maximum crop rect for `slotAr` inside `imgAr` (zoom = 1x).
 */
export function getBaseCropScale(imgAr: number, slotAr: number): { maxW: number; maxH: number } {
  const base = getDefaultCoverCrop(imgAr, slotAr);
  return { maxW: base.w, maxH: base.h };
}

/**
 * Compute the current zoom factor (>= 1) relative to the base cover crop.
 */
export function getCropZoomFactor(crop: CropRect | null, imgAr: number, slotAr: number): number {
  if (!crop) return 1;
  const { maxW, maxH } = getBaseCropScale(imgAr, slotAr);
  const zx = maxW / Math.max(0.01, crop.w);
  const zy = maxH / Math.max(0.01, crop.h);
  return Math.max(1, Math.min(5, Math.min(zx, zy)));
}

/**
 * Return a new crop rect zoomed to `targetZoom` (1..4) around the current center (or focal point).
 */
export function setCropZoom(
  crop: CropRect | null,
  targetZoom: number,
  imgAr: number,
  slotAr: number,
  focal?: { fx: number; fy: number }
): CropRect {
  const base = getDefaultCoverCrop(imgAr, slotAr);
  const current = crop ? clampCropRect(crop) : base;
  const z = Math.max(1, Math.min(4, targetZoom));
  const nextW = Math.max(MIN_CROP_SIZE, base.w / z);
  const nextH = Math.max(MIN_CROP_SIZE, base.h / z);
  const fx = focal ? focal.fx : current.x + current.w / 2;
  const fy = focal ? focal.fy : current.y + current.h / 2;
  return clampCropRect({
    x: fx - nextW / 2,
    y: fy - nextH / 2,
    w: nextW,
    h: nextH,
  });
}

/**
 * Pan a crop rect by normalized delta fractions of the FULL image dimensions.
 */
export function panCropRect(crop: CropRect, dxImgFrac: number, dyImgFrac: number): CropRect {
  return clampCropRect({
    x: crop.x + dxImgFrac,
    y: crop.y + dyImgFrac,
    w: crop.w,
    h: crop.h,
  });
}

/**
 * Move the crop rect's center to a focal point (0..1, 0..1) in normalized image space.
 */
export function setFocalPointCrop(crop: CropRect, fx: number, fy: number): CropRect {
  return clampCropRect({
    x: fx - crop.w / 2,
    y: fy - crop.h / 2,
    w: crop.w,
    h: crop.h,
  });
}

export function getFocalPointFromCrop(crop: CropRect | null): { fx: number; fy: number } {
  if (!crop) return { fx: 0.5, fy: 0.5 };
  return {
    fx: Math.max(0, Math.min(1, crop.x + crop.w / 2)),
    fy: Math.max(0, Math.min(1, crop.y + crop.h / 2)),
  };
}

/**
 * Compute CSS positioning percentages so a cropped region fills a `position: relative; overflow: hidden` box
 * identically to PDF export's `sx, sy, sw, sh` source rectangle.
 */
export function cropRectToBoxStyle(crop: CropRect): {
  left: string;
  top: string;
  width: string;
  height: string;
} {
  const safe = clampCropRect(crop);
  return {
    left: `${(-safe.x / safe.w) * 100}%`,
    top: `${(-safe.y / safe.h) * 100}%`,
    width: `${(1 / safe.w) * 100}%`,
    height: `${(1 / safe.h) * 100}%`,
  };
}
