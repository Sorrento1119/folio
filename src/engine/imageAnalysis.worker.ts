/// <reference lib="webworker" />
import type { QualityFlag } from '../types/photobook';

const MAX_DECODED_PIXELS = 80_000_000;

export interface AnalyzeJobRequest {
  type: 'analyze';
  jobId: string;
  assetId: string;
  blob: Blob;
  thumbMaxDim: number;
  widthHint: number;
  heightHint: number;
  needThumbnail: boolean;
}

export interface DuplicateJobItem {
  id: string;
  fileSizeBytes: number;
  quickHash: string;
  contentHash: string;
  perceptualHash: string | null;
  corrupt: boolean;
}

export interface DuplicateJobRequest {
  type: 'duplicates';
  jobId: string;
  items: DuplicateJobItem[];
}

export type ImageWorkerRequest = AnalyzeJobRequest | DuplicateJobRequest;

export interface AnalyzeJobResponse {
  type: 'analyze';
  jobId: string;
  assetId: string;
  thumbnailBlob: Blob | null;
  widthPx: number;
  heightPx: number;
  perceptualHash: string | null;
  blurScore: number | null;
  exposureMean: number | null;
  exposureScore: number | null;
  qualityFlags: QualityFlag[];
}

export interface DuplicatePatch {
  id: string;
  duplicateGroupId: string | null;
  similarGroupId: string | null;
  isExactDuplicate: boolean;
  isSimilar: boolean;
}

export interface DuplicateJobResponse {
  type: 'duplicates';
  jobId: string;
  patches: DuplicatePatch[];
  exactDuplicateCount: number;
  similarPairCount: number;
}

export type ImageWorkerResponse = AnalyzeJobResponse | DuplicateJobResponse;

function computeDHashFromGray(gray: Uint8Array, w: number, h: number): string {
  let hex = '';
  let nibble = 0;
  let bitCount = 0;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w - 1; x++) {
      nibble = (nibble << 1) | (gray[row + x] < gray[row + x + 1] ? 1 : 0);
      bitCount++;
      if (bitCount === 4) {
        hex += nibble.toString(16);
        nibble = 0;
        bitCount = 0;
      }
    }
  }
  return hex;
}

function computeLaplacianVariance(gray: Float32Array, w: number, h: number): number {
  if (w < 4 || h < 4) return 100;
  let sum = 0;
  let sumSq = 0;
  let count = 0;
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const idx = row + x;
      const lap = gray[idx - w] + gray[idx + w] + gray[idx - 1] + gray[idx + 1] - 4 * gray[idx];
      sum += lap;
      sumSq += lap * lap;
      count++;
    }
  }
  if (count === 0) return 100;
  const mean = sum / count;
  return Math.max(0, sumSq / count - mean * mean);
}

// Fast 32-bit SWAR popcount (no string parsing or loops)
function popcount32(v: number): number {
  v = v - ((v >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

function runDuplicateDetection(req: DuplicateJobRequest): DuplicateJobResponse {
  const n = req.items.length;
  const patches: DuplicatePatch[] = req.items.map((it) => ({
    id: it.id,
    duplicateGroupId: null,
    similarGroupId: null,
    isExactDuplicate: false,
    isSimilar: false,
  }));

  // Prefilter exact duplicates by size:quickHash, then confirm with contentHash (or quickHash fallback)
  const preBuckets = new Map<string, number[]>();
  for (let i = 0; i < n; i++) {
    const it = req.items[i];
    const key = `${it.fileSizeBytes}:${it.quickHash}`;
    const list = preBuckets.get(key);
    if (list) list.push(i);
    else preBuckets.set(key, [i]);
  }

  let exactDuplicateCount = 0;
  for (const indices of preBuckets.values()) {
    if (indices.length < 2) continue;
    const byFull = new Map<string, number[]>();
    for (const idx of indices) {
      const it = req.items[idx];
      const fullKey = it.contentHash || it.quickHash;
      const sub = byFull.get(fullKey);
      if (sub) sub.push(idx);
      else byFull.set(fullKey, [idx]);
    }
    for (const [hash, dupes] of byFull.entries()) {
      if (dupes.length < 2) continue;
      const gid = `dup_${hash.slice(0, 10)}`;
      for (let i = 0; i < dupes.length; i++) {
        const p = patches[dupes[i]];
        p.duplicateGroupId = gid;
        if (i > 0) {
          p.isExactDuplicate = true;
          exactDuplicateCount++;
        }
      }
    }
  }

  // Pre-parse 64-bit hex hashes into hi/lo uint32 arrays for blazing-fast O(N^2) popcount
  const hi = new Uint32Array(n);
  const lo = new Uint32Array(n);
  const valid = new Uint8Array(n);
  const contentKeys = new Array<string>(n);

  for (let i = 0; i < n; i++) {
    const it = req.items[i];
    contentKeys[i] = it.contentHash || it.quickHash;
    if (it.corrupt || !it.perceptualHash || it.perceptualHash.length !== 16) continue;
    hi[i] = parseInt(it.perceptualHash.slice(0, 8), 16) >>> 0;
    lo[i] = parseInt(it.perceptualHash.slice(8, 16), 16) >>> 0;
    valid[i] = 1;
  }

  let similarPairCount = 0;
  let simGroupIdx = 1;
  for (let i = 0; i < n; i++) {
    if (!valid[i]) continue;
    const hiA = hi[i];
    const loA = lo[i];
    const keyA = contentKeys[i];
    for (let j = i + 1; j < n; j++) {
      if (!valid[j]) continue;
      if (keyA === contentKeys[j]) continue;
      const dist = popcount32(hiA ^ hi[j]) + popcount32(loA ^ lo[j]);
      if (dist <= 6) {
        const pa = patches[i];
        const pb = patches[j];
        const gid = pa.similarGroupId || pb.similarGroupId || `sim_${simGroupIdx++}`;
        pa.similarGroupId = gid;
        pb.similarGroupId = gid;
        pa.isSimilar = true;
        pb.isSimilar = true;
        similarPairCount++;
      }
    }
  }

  return {
    type: 'duplicates',
    jobId: req.jobId,
    patches,
    exactDuplicateCount,
    similarPairCount,
  };
}

async function decodeCompactBitmap(
  blob: Blob,
  widthHint: number,
  heightHint: number,
  maxDim: number
): Promise<ImageBitmap | null> {
  // Compute target resize dimensions when header dims are known so the decoder
  // downsamples during decode instead of allocating a full 24-48MP RGBA buffer.
  let resizeOpts: { resizeWidth?: number; resizeHeight?: number; resizeQuality?: 'medium' } = {};
  if (widthHint > 0 && heightHint > 0 && Math.max(widthHint, heightHint) > maxDim) {
    if (widthHint >= heightHint) {
      resizeOpts = { resizeWidth: maxDim, resizeQuality: 'medium' };
    } else {
      resizeOpts = { resizeHeight: maxDim, resizeQuality: 'medium' };
    }
  }

  try {
    return await createImageBitmap(blob, {
      imageOrientation: 'from-image',
      ...resizeOpts,
    });
  } catch {
    try {
      return await createImageBitmap(blob, { imageOrientation: 'from-image' });
    } catch {
      try {
        return await createImageBitmap(blob);
      } catch {
        return null;
      }
    }
  }
}

async function analyzeImage(req: AnalyzeJobRequest): Promise<AnalyzeJobResponse> {
  if (req.widthHint > 0 && req.heightHint > 0 && req.widthHint * req.heightHint > MAX_DECODED_PIXELS) {
    return {
      type: 'analyze',
      jobId: req.jobId,
      assetId: req.assetId,
      thumbnailBlob: null,
      widthPx: req.widthHint,
      heightPx: req.heightHint,
      perceptualHash: null,
      blurScore: null,
      exposureMean: null,
      exposureScore: null,
      qualityFlags: ['corrupt'],
    };
  }

  const targetMax = req.needThumbnail ? req.thumbMaxDim : 128;
  const bitmap = await decodeCompactBitmap(req.blob, req.widthHint, req.heightHint, targetMax);
  if (!bitmap) {
    return {
      type: 'analyze',
      jobId: req.jobId,
      assetId: req.assetId,
      thumbnailBlob: null,
      widthPx: req.widthHint,
      heightPx: req.heightHint,
      perceptualHash: null,
      blurScore: null,
      exposureMean: null,
      exposureScore: null,
      qualityFlags: ['unsupported'],
    };
  }

  const bw = bitmap.width;
  const bh = bitmap.height;
  // Preserve real dimensions from hint if we used decoder-side downsampling
  const reportedW = req.widthHint > 0 && bw <= targetMax + 2 ? req.widthHint : bw;
  const reportedH = req.heightHint > 0 && bh <= targetMax + 2 ? req.heightHint : bh;

  const scale = Math.min(1, targetMax / Math.max(bw, bh));
  const tw = Math.max(1, Math.round(bw * scale));
  const th = Math.max(1, Math.round(bh * scale));

  // Single-pass draw from ImageBitmap into compact OffscreenCanvas, then close ImageBitmap immediately
  const thumbCanvas = new OffscreenCanvas(tw, th);
  const tctx = thumbCanvas.getContext('2d');
  if (tctx) {
    tctx.drawImage(bitmap, 0, 0, tw, th);
  }
  bitmap.close();

  // Encode compact thumbnail directly inside the worker
  let thumbnailBlob: Blob | null = null;
  if (req.needThumbnail && tctx) {
    try {
      thumbnailBlob = await thumbCanvas.convertToBlob({ type: 'image/webp', quality: 0.78 });
    } catch {
      try {
        thumbnailBlob = await thumbCanvas.convertToBlob({ type: 'image/jpeg', quality: 0.8 });
      } catch {
        thumbnailBlob = null;
      }
    }
  }

  // Compute 9x8 dHash from the already-downscaled thumbCanvas (never touches full-res image!)
  let perceptualHash: string | null = null;
  const hashCanvas = new OffscreenCanvas(9, 8);
  const hctx = hashCanvas.getContext('2d', { willReadFrequently: true });
  if (hctx) {
    hctx.drawImage(thumbCanvas, 0, 0, 9, 8);
    const data = hctx.getImageData(0, 0, 9, 8).data;
    const gray = new Uint8Array(72);
    for (let i = 0; i < 72; i++) {
      const p = i * 4;
      gray[i] = (data[p] * 77 + data[p + 1] * 150 + data[p + 2] * 29) >> 8;
    }
    perceptualHash = computeDHashFromGray(gray, 9, 8);
  }

  // Blur & exposure analysis on 128px max buffer derived from thumbCanvas
  const aScale = Math.min(1, 128 / Math.max(tw, th));
  const aw = Math.max(8, Math.round(tw * aScale));
  const ah = Math.max(8, Math.round(th * aScale));
  const aCanvas = new OffscreenCanvas(aw, ah);
  const actx = aCanvas.getContext('2d', { willReadFrequently: true });

  let blurScore: number | null = null;
  let exposureMean: number | null = null;
  let exposureScore: number | null = null;
  const qualityFlags: QualityFlag[] = [];

  if (actx) {
    actx.drawImage(thumbCanvas, 0, 0, aw, ah);
    const data = actx.getImageData(0, 0, aw, ah).data;
    const totalPx = aw * ah;
    const gray = new Float32Array(totalPx);
    let lumSum = 0;
    let clippedHigh = 0;
    let clippedLow = 0;
    for (let i = 0; i < totalPx; i++) {
      const p = i * 4;
      const l = data[p] * 0.299 + data[p + 1] * 0.587 + data[p + 2] * 0.114;
      gray[i] = l;
      lumSum += l;
      if (l > 248) clippedHigh++;
      if (l < 8) clippedLow++;
    }
    const mean = lumSum / totalPx;
    exposureMean = Math.round(mean);
    const distFromMid = Math.abs(mean - 126) / 126;
    const clipPenalty = (clippedHigh + clippedLow) / totalPx;
    exposureScore = Math.max(0, Math.min(100, Math.round((1 - distFromMid * 0.65 - clipPenalty * 0.7) * 100)));
    blurScore = Math.round(computeLaplacianVariance(gray, aw, ah));

    if (blurScore < 45) qualityFlags.push('blur');
    if (mean < 48 || clippedLow / totalPx > 0.48) qualityFlags.push('underexposed');
    if (mean > 218 || clippedHigh / totalPx > 0.48) qualityFlags.push('overexposed');
  }

  return {
    type: 'analyze',
    jobId: req.jobId,
    assetId: req.assetId,
    thumbnailBlob,
    widthPx: reportedW,
    heightPx: reportedH,
    perceptualHash,
    blurScore,
    exposureMean,
    exposureScore,
    qualityFlags,
  };
}

self.onmessage = async (event: MessageEvent<ImageWorkerRequest>) => {
  const msg = event.data;
  if (msg.type === 'duplicates') {
    const res = runDuplicateDetection(msg);
    self.postMessage(res);
    return;
  }
  const res = await analyzeImage(msg);
  self.postMessage(res);
};
