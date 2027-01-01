import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import JSZip from 'jszip';
import type { AlbumProject, PhotoAsset, ProjectSummary, QualityFlag } from '../types/photobook';
import { getOrientedDimensions, parseImageHeaderFromBlob } from './exifParser';

const DB_NAME = 'folio-photobook-db';
const DB_VERSION = 1;
const THUMB_VERSION = 'v2';
export const THUMB_MAX_DIM = 420;
const MAX_ZIP_FILES = 2000;
const MAX_ZIP_SINGLE_BYTES = 120 * 1024 * 1024; // 120 MB
const MAX_ZIP_TOTAL_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB
const MAX_DECODED_PIXELS = 80_000_000; // 80 MP guard

export function isLowMemoryDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return isMobile || (typeof mem === 'number' && mem <= 4);
}

interface FolioDB extends DBSchema {
  projects: {
    key: string;
    value: AlbumProject;
  };
  assets: {
    key: string;
    value: PhotoAsset;
  };
  blobs: {
    key: string;
    value: { id: string; blob: Blob; contentHash: string; updatedAt: number };
  };
  thumbnails: {
    key: string; // `${hash}:${THUMB_MAX_DIM}:${THUMB_VERSION}`
    value: { key: string; blob: Blob; updatedAt: number };
  };
}

let dbPromise: Promise<IDBPDatabase<FolioDB>> | null = null;

function getDb(): Promise<IDBPDatabase<FolioDB>> {
  if (!dbPromise) {
    dbPromise = openDB<FolioDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('projects')) {
          db.createObjectStore('projects', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('assets')) {
          db.createObjectStore('assets', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('blobs')) {
          db.createObjectStore('blobs', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('thumbnails')) {
          db.createObjectStore('thumbnails', { keyPath: 'key' });
        }
      },
    });
  }
  return dbPromise;
}

export function createStableId(prefix: string): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', buffer);
  const bytes = new Uint8Array(hash);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export async function computeQuickHash(blob: Blob): Promise<string> {
  const headSize = Math.min(blob.size, 65536);
  const tailStart = Math.max(headSize, blob.size - 65536);
  const [head, tail] = await Promise.all([
    blob.slice(0, headSize).arrayBuffer(),
    tailStart < blob.size ? blob.slice(tailStart).arrayBuffer() : Promise.resolve(new ArrayBuffer(0)),
  ]);
  const sizeBytes = new TextEncoder().encode(String(blob.size) + ':');
  const combined = new Uint8Array(sizeBytes.byteLength + head.byteLength + tail.byteLength);
  combined.set(sizeBytes, 0);
  combined.set(new Uint8Array(head), sizeBytes.byteLength);
  combined.set(new Uint8Array(tail), sizeBytes.byteLength + head.byteLength);
  return sha256Hex(combined.buffer);
}

export async function computeFullContentHash(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  return sha256Hex(buf);
}

export function thumbnailCacheKey(hash: string): string {
  return `${hash}:${THUMB_MAX_DIM}:${THUMB_VERSION}`;
}

interface ImageAnalysisResult {
  thumbnailBlob: Blob | null;
  widthPx: number;
  heightPx: number;
  perceptualHash: string | null;
  blurScore: number | null;
  exposureMean: number | null;
  exposureScore: number | null;
  qualityFlags: QualityFlag[];
}

function computeDHashFromGray(gray: Uint8Array, w: number, h: number): string {
  // 9x8 difference hash -> 64 bits hex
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

// Fast 32-bit SWAR popcount for zero-allocation Hamming distance
function popcount32(v: number): number {
  v = v - ((v >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

export function hammingDistanceHex(a: string | null, b: string | null): number {
  if (!a || !b || a.length !== b.length) return 64;
  if (a.length === 16) {
    const hiA = parseInt(a.slice(0, 8), 16) >>> 0;
    const loA = parseInt(a.slice(8, 16), 16) >>> 0;
    const hiB = parseInt(b.slice(0, 8), 16) >>> 0;
    const loB = parseInt(b.slice(8, 16), 16) >>> 0;
    return popcount32(hiA ^ hiB) + popcount32(loA ^ loB);
  }
  let dist = 0;
  for (let i = 0; i < a.length; i++) {
    let x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (x > 0) {
      dist += x & 1;
      x >>= 1;
    }
  }
  return dist;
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
      const lap =
        gray[idx - w] + gray[idx + w] + gray[idx - 1] + gray[idx + 1] - 4 * gray[idx];
      sum += lap;
      sumSq += lap * lap;
      count++;
    }
  }
  if (count === 0) return 100;
  const mean = sum / count;
  return Math.max(0, sumSq / count - mean * mean);
}

export async function analyzeAndCreateThumbnail(blob: Blob, widthHint: number, heightHint: number): Promise<ImageAnalysisResult> {
  if (widthHint > 0 && heightHint > 0 && widthHint * heightHint > MAX_DECODED_PIXELS) {
    return {
      thumbnailBlob: null,
      widthPx: widthHint,
      heightPx: heightHint,
      perceptualHash: null,
      blurScore: null,
      exposureMean: null,
      exposureScore: null,
      qualityFlags: ['corrupt'],
    };
  }

  let resizeOpts: { resizeWidth?: number; resizeHeight?: number; resizeQuality?: 'medium' } = {};
  if (widthHint > 0 && heightHint > 0 && Math.max(widthHint, heightHint) > THUMB_MAX_DIM) {
    resizeOpts =
      widthHint >= heightHint
        ? { resizeWidth: THUMB_MAX_DIM, resizeQuality: 'medium' }
        : { resizeHeight: THUMB_MAX_DIM, resizeQuality: 'medium' };
  }

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image', ...resizeOpts });
  } catch {
    try {
      bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
    } catch {
      try {
        bitmap = await createImageBitmap(blob);
      } catch {
        return {
          thumbnailBlob: null,
          widthPx: widthHint,
          heightPx: heightHint,
          perceptualHash: null,
          blurScore: null,
          exposureMean: null,
          exposureScore: null,
          qualityFlags: ['unsupported'],
        };
      }
    }
  }

  const bw = bitmap.width;
  const bh = bitmap.height;
  const w = widthHint > 0 && bw <= THUMB_MAX_DIM + 2 ? widthHint : bw;
  const h = heightHint > 0 && bh <= THUMB_MAX_DIM + 2 ? heightHint : bh;
  const scale = Math.min(1, THUMB_MAX_DIM / Math.max(bw, bh));
  const tw = Math.max(1, Math.round(bw * scale));
  const th = Math.max(1, Math.round(bh * scale));

  // Single-pass draw from bitmap into compact thumbnail canvas, then close full bitmap immediately
  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = tw;
  thumbCanvas.height = th;
  const tctx = thumbCanvas.getContext('2d');
  if (tctx) {
    tctx.drawImage(bitmap, 0, 0, tw, th);
  }
  bitmap.close();

  let thumbnailBlob: Blob | null = null;
  if (tctx) {
    thumbnailBlob = await new Promise<Blob | null>((resolve) =>
      thumbCanvas.toBlob((b) => resolve(b), 'image/webp', 0.78)
    );
    if (!thumbnailBlob) {
      thumbnailBlob = await new Promise<Blob | null>((resolve) =>
        thumbCanvas.toBlob((b) => resolve(b), 'image/jpeg', 0.8)
      );
    }
  }

  // Perceptual dHash (9x8) derived from compact thumbCanvas
  const hashCanvas = document.createElement('canvas');
  hashCanvas.width = 9;
  hashCanvas.height = 8;
  const hctx = hashCanvas.getContext('2d', { willReadFrequently: true });
  let perceptualHash: string | null = null;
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

  // Blur & exposure analysis on compact 128px-max buffer derived from thumbCanvas
  const aScale = Math.min(1, 128 / Math.max(tw, th));
  const aw = Math.max(8, Math.round(tw * aScale));
  const ah = Math.max(8, Math.round(th * aScale));
  const aCanvas = document.createElement('canvas');
  aCanvas.width = aw;
  aCanvas.height = ah;
  const actx = aCanvas.getContext('2d', { willReadFrequently: true });
  let blurScore: number | null = null;
  let exposureMean: number | null = null;
  let exposureScore: number | null = null;
  const flags: QualityFlag[] = [];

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

    if (blurScore < 45) flags.push('blur');
    if (mean < 48 || clippedLow / totalPx > 0.48) flags.push('underexposed');
    if (mean > 218 || clippedHigh / totalPx > 0.48) flags.push('overexposed');
  }

  return {
    thumbnailBlob,
    widthPx: w,
    heightPx: h,
    perceptualHash,
    blurScore,
    exposureMean,
    exposureScore,
    qualityFlags: flags,
  };
}

// LRU-bounded Blob URL caches for flat RAM usage on desktop and Android
const thumbUrlCache = new Map<string, string>();
const originalUrlCache = new Map<string, string>();
const thumbnailListeners = new Map<string, Set<(url: string) => void>>();
const MAX_THUMB_CACHE_URLS = () => (isLowMemoryDevice() ? 220 : 550);
const MAX_ORIGINAL_CACHE_URLS = () => (isLowMemoryDevice() ? 10 : 28);

function touchLru(map: Map<string, string>, key: string, url: string, max: number): void {
  if (map.has(key)) {
    map.delete(key);
  }
  map.set(key, url);
  while (map.size > max) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    const oldUrl = map.get(oldestKey);
    if (oldUrl) URL.revokeObjectURL(oldUrl);
    map.delete(oldestKey);
  }
}

export function subscribeThumbnailReady(cacheKey: string, cb: (url: string) => void): () => void {
  let set = thumbnailListeners.get(cacheKey);
  if (!set) {
    set = new Set();
    thumbnailListeners.set(cacheKey, set);
  }
  set.add(cb);
  return () => {
    const cur = thumbnailListeners.get(cacheKey);
    if (!cur) return;
    cur.delete(cb);
    if (cur.size === 0) thumbnailListeners.delete(cacheKey);
  };
}

export function registerThumbnailBlobInCache(cacheKey: string, blob: Blob): string {
  const existing = thumbUrlCache.get(cacheKey);
  if (existing) {
    const listeners = thumbnailListeners.get(cacheKey);
    if (listeners) listeners.forEach((cb) => cb(existing));
    return existing;
  }
  const url = URL.createObjectURL(blob);
  touchLru(thumbUrlCache, cacheKey, url, MAX_THUMB_CACHE_URLS());
  const listeners = thumbnailListeners.get(cacheKey);
  if (listeners) listeners.forEach((cb) => cb(url));
  return url;
}

export function getCachedThumbnailUrlSync(cacheKey: string): string | null {
  const url = thumbUrlCache.get(cacheKey);
  if (!url) return null;
  thumbUrlCache.delete(cacheKey);
  thumbUrlCache.set(cacheKey, url);
  return url;
}

export function revokeAssetUrls(assetId?: string): void {
  if (assetId) {
    const o = originalUrlCache.get(assetId);
    if (o) {
      URL.revokeObjectURL(o);
      originalUrlCache.delete(assetId);
    }
    return;
  }
  for (const url of thumbUrlCache.values()) URL.revokeObjectURL(url);
  for (const url of originalUrlCache.values()) URL.revokeObjectURL(url);
  thumbUrlCache.clear();
  originalUrlCache.clear();
}

export async function getThumbnailUrlByKey(cacheKey: string): Promise<string | null> {
  if (!cacheKey) return null;
  const existing = getCachedThumbnailUrlSync(cacheKey);
  if (existing) return existing;
  try {
    const db = await getDb();
    const record = await db.get('thumbnails', cacheKey);
    if (!record) return null;
    const url = URL.createObjectURL(record.blob);
    touchLru(thumbUrlCache, cacheKey, url, MAX_THUMB_CACHE_URLS());
    return url;
  } catch {
    return null;
  }
}

export async function getThumbnailUrl(hashOrKey: string): Promise<string | null> {
  if (!hashOrKey) return null;
  const key = hashOrKey.includes(`:${THUMB_MAX_DIM}:`) ? hashOrKey : thumbnailCacheKey(hashOrKey);
  const hit = await getThumbnailUrlByKey(key);
  if (hit) return hit;
  // Backward compatibility with v1 thumbnails stored before optimization
  if (!hashOrKey.includes(':')) {
    const legacy = await getThumbnailUrlByKey(`${hashOrKey}:${THUMB_MAX_DIM}:v1`);
    if (legacy) return legacy;
  }
  return null;
}

export async function getExistingThumbnailKeySet(keys: string[]): Promise<Set<string>> {
  const found = new Set<string>();
  if (keys.length === 0) return found;
  try {
    const db = await getDb();
    const tx = db.transaction('thumbnails', 'readonly');
    await Promise.all(
      keys.map(async (k) => {
        const existingKey = await tx.store.getKey(k);
        if (existingKey !== undefined) found.add(k);
      })
    );
    await tx.done;
  } catch {
    // Non-fatal cache miss
  }
  return found;
}

export async function getOriginalBlob(assetId: string): Promise<Blob | null> {
  try {
    const db = await getDb();
    const rec = await db.get('blobs', assetId);
    return rec?.blob ?? null;
  } catch {
    return null;
  }
}

export async function getOriginalUrl(assetId: string): Promise<string | null> {
  const existing = originalUrlCache.get(assetId);
  if (existing) {
    touchLru(originalUrlCache, assetId, existing, MAX_ORIGINAL_CACHE_URLS());
    return existing;
  }
  const blob = await getOriginalBlob(assetId);
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  touchLru(originalUrlCache, assetId, url, MAX_ORIGINAL_CACHE_URLS());
  return url;
}

export async function storeAsset(asset: PhotoAsset, originalBlob: Blob, thumbnailBlob: Blob | null): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(['assets', 'blobs', 'thumbnails'], 'readwrite');
  const now = Date.now();
  await tx.objectStore('assets').put(asset);
  await tx.objectStore('blobs').put({
    id: asset.id,
    blob: originalBlob,
    contentHash: asset.contentHash,
    updatedAt: now,
  });
  if (thumbnailBlob) {
    const key = asset.thumbnailCacheKey || thumbnailCacheKey(asset.contentHash || asset.quickHash);
    await tx.objectStore('thumbnails').put({
      key,
      blob: thumbnailBlob,
      updatedAt: now,
    });
  }
  await tx.done;
}

export async function storeAssetsAndBlobsBatch(
  entries: { asset: PhotoAsset; blob: Blob }[]
): Promise<void> {
  if (entries.length === 0) return;
  const db = await getDb();
  const tx = db.transaction(['assets', 'blobs'], 'readwrite');
  const now = Date.now();
  const assetStore = tx.objectStore('assets');
  const blobStore = tx.objectStore('blobs');
  for (const e of entries) {
    void assetStore.put(e.asset);
    void blobStore.put({
      id: e.asset.id,
      blob: e.blob,
      contentHash: e.asset.contentHash,
      updatedAt: now,
    });
  }
  await tx.done;
}

export async function storeThumbnailsAndMetadataBatch(
  thumbs: { key: string; blob: Blob }[],
  assets: PhotoAsset[]
): Promise<void> {
  if (thumbs.length === 0 && assets.length === 0) return;
  const db = await getDb();
  const stores: ('thumbnails' | 'assets')[] = [];
  if (thumbs.length > 0) stores.push('thumbnails');
  if (assets.length > 0) stores.push('assets');
  const tx = db.transaction(stores, 'readwrite');
  const now = Date.now();
  if (thumbs.length > 0) {
    const tStore = tx.objectStore('thumbnails');
    for (const t of thumbs) {
      void tStore.put({ key: t.key, blob: t.blob, updatedAt: now });
    }
  }
  if (assets.length > 0) {
    const aStore = tx.objectStore('assets');
    for (const a of assets) {
      void aStore.put(a);
    }
  }
  await tx.done;
}

export async function saveAssetMetadata(asset: PhotoAsset): Promise<void> {
  const db = await getDb();
  await db.put('assets', asset);
}

export async function saveAssetsMetadataBulk(assets: PhotoAsset[]): Promise<void> {
  if (assets.length === 0) return;
  const db = await getDb();
  const tx = db.transaction('assets', 'readwrite');
  for (const a of assets) void tx.store.put(a);
  await tx.done;
}

export async function loadAssetsByIds(ids: string[]): Promise<PhotoAsset[]> {
  if (ids.length === 0) return [];
  const db = await getDb();
  const tx = db.transaction('assets', 'readonly');
  const raw = await Promise.all(ids.map((id) => tx.store.get(id)));
  await tx.done;
  return raw.filter((a): a is PhotoAsset => Boolean(a));
}

export async function saveProject(project: AlbumProject): Promise<void> {
  const db = await getDb();
  await db.put('projects', project);
}

export async function loadProject(projectId: string): Promise<AlbumProject | null> {
  const db = await getDb();
  return (await db.get('projects', projectId)) ?? null;
}

export async function listProjectSummaries(): Promise<ProjectSummary[]> {
  const db = await getDb();
  const all = await db.getAll('projects');
  return all
    .map((p) => ({
      id: p.id,
      name: p.name,
      updatedAt: p.updatedAt,
      createdAt: p.createdAt,
      pageCount: p.pages.length,
      photoCount: p.assetIds.length,
      formatPreset: p.settings.formatPreset,
      trimWidthMm: p.settings.trimWidthMm,
      trimHeightMm: p.settings.trimHeightMm,
      themeId: p.settings.themeId,
      coverAssetId: p.cover.coverAssetId,
      coverTitle: p.cover.title,
      coverBg: p.cover.backgroundColor,
      coverText: p.cover.textColor,
      headingFont: p.settings.headingFont,
      backgroundColor: p.settings.backgroundColor,
      accentColor: p.settings.accentColor,
    }))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function deleteProjectById(projectId: string): Promise<void> {
  const db = await getDb();
  await db.delete('projects', projectId);
}

export function isValidImageFileName(name: string): boolean {
  const lower = name.toLowerCase();
  if (lower.startsWith('._') || lower.includes('__macosx')) return false;
  return /\.(jpe?g|png|webp|heic|heif|tiff?|gif|bmp)$/i.test(lower);
}

function isSafeZipPath(path: string): boolean {
  if (!path || path.includes('\0')) return false;
  const normalized = path.replace(/\\/g, '/');
  if (normalized.startsWith('/') || normalized.includes('../')) return false;
  if (/^[a-zA-Z]:/.test(normalized)) return false;
  return true;
}

export interface RawImportItem {
  blob: Blob;
  fileName: string;
  relativePath: string;
  folderName: string;
  lastModified?: number;
}

export async function expandFilesAndZips(
  files: FileList | File[],
  onStatus?: (msg: string) => void
): Promise<{ items: RawImportItem[]; skipped: { name: string; reason: string }[] }> {
  const items: RawImportItem[] = [];
  const skipped: { name: string; reason: string }[] = [];

  for (const file of Array.from(files)) {
    const lower = file.name.toLowerCase();
    const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    const parts = rel.replace(/\\/g, '/').split('/').filter(Boolean);
    const folder = parts.length > 1 ? parts[parts.length - 2] : '';

    if (lower.endsWith('.zip')) {
      onStatus?.(`Inspecting archive ${file.name}...`);
      try {
        const zip = await JSZip.loadAsync(file);
        const entries = Object.values(zip.files).filter((e) => !e.dir);
        if (entries.length > MAX_ZIP_FILES) {
          skipped.push({ name: file.name, reason: `Archive exceeds ${MAX_ZIP_FILES} file safety limit` });
          continue;
        }
        let totalExtracted = 0;
        for (const entry of entries) {
          if (!isSafeZipPath(entry.name)) {
            skipped.push({ name: entry.name, reason: 'Unsafe ZIP path blocked' });
            continue;
          }
          if (!isValidImageFileName(entry.name)) continue;
          const blob = await entry.async('blob');
          if (blob.size > MAX_ZIP_SINGLE_BYTES) {
            skipped.push({ name: entry.name, reason: 'File exceeds single-item limit (120 MB)' });
            continue;
          }
          totalExtracted += blob.size;
          if (totalExtracted > MAX_ZIP_TOTAL_BYTES) {
            skipped.push({ name: file.name, reason: 'Archive exceeds 2 GB extraction guard' });
            break;
          }
          const eParts = entry.name.replace(/\\/g, '/').split('/').filter(Boolean);
          const fName = eParts[eParts.length - 1] || entry.name;
          const fFolder = eParts.length > 1 ? eParts[eParts.length - 2] : file.name.replace(/\.zip$/i, '');
          items.push({
            blob,
            fileName: fName,
            relativePath: entry.name,
            folderName: fFolder,
            lastModified: entry.date?.getTime(),
          });
        }
      } catch {
        skipped.push({ name: file.name, reason: 'Corrupt or unreadable ZIP archive' });
      }
      continue;
    }

    if (!isValidImageFileName(file.name) && !file.type.startsWith('image/')) {
      skipped.push({ name: file.name, reason: 'Unsupported file format' });
      continue;
    }

    items.push({
      blob: file,
      fileName: file.name,
      relativePath: rel,
      folderName: folder,
      lastModified: file.lastModified,
    });
  }

  return { items, skipped };
}

export async function processAndStorePhotoItem(item: RawImportItem): Promise<PhotoAsset> {
  const header = await parseImageHeaderFromBlob(item.blob, item.fileName);
  const quickHash = await computeQuickHash(item.blob);
  const contentHash = await computeFullContentHash(item.blob);
  const analysis = await analyzeAndCreateThumbnail(item.blob, header.orientedWidthPx, header.orientedHeightPx);

  let widthPx = header.widthPx;
  let heightPx = header.heightPx;
  let orientedWidthPx = header.orientedWidthPx;
  let orientedHeightPx = header.orientedHeightPx;

  // Fallback to decoded dimensions if header parser didn't capture them (e.g. unusual WebP/HEIC)
  if ((widthPx === 0 || heightPx === 0) && analysis.widthPx > 0 && analysis.heightPx > 0) {
    orientedWidthPx = analysis.widthPx;
    orientedHeightPx = analysis.heightPx;
    const raw = getOrientedDimensions(analysis.widthPx, analysis.heightPx, header.exifOrientation);
    widthPx = raw.width;
    heightPx = raw.height;
  }

  const qualityFlags = [...analysis.qualityFlags];
  let errorMessage: string | undefined;

  if (orientedWidthPx <= 0 || orientedHeightPx <= 0) {
    if (!qualityFlags.includes('corrupt')) qualityFlags.push('corrupt');
    errorMessage =
      header.format === 'heic'
        ? 'HEIC cannot be decoded in this browser without conversion.'
        : 'Could not determine image dimensions.';
  }

  const dateProvenance = header.captureTimestamp
    ? 'exif'
    : item.lastModified && item.lastModified > 0
      ? 'file'
      : 'unknown';

  const asset: PhotoAsset = {
    id: createStableId('asset'),
    contentHash,
    quickHash,
    perceptualHash: analysis.perceptualHash,
    fileName: item.fileName,
    relativePath: item.relativePath,
    folderName: item.folderName || 'General',
    mimeType: header.mimeType,
    format: header.format,
    fileSizeBytes: item.blob.size,
    widthPx,
    heightPx,
    exifOrientation: header.exifOrientation,
    orientedWidthPx,
    orientedHeightPx,
    aspectRatio: orientedWidthPx > 0 && orientedHeightPx > 0 ? orientedWidthPx / orientedHeightPx : 1,
    captureTimestamp: header.captureTimestamp ?? (item.lastModified && item.lastModified > 0 ? item.lastModified : null),
    dateProvenance,
    gps: header.gps,
    cameraModel: header.cameraModel,
    iso: header.iso,
    focalLengthMm: header.focalLengthMm,
    aperture: header.aperture,
    hasIccProfile: header.hasIccProfile,
    iccProfileName: header.iccProfileName,
    hasAlpha: header.hasAlpha,
    blurScore: analysis.blurScore,
    exposureMean: analysis.exposureMean,
    exposureScore: analysis.exposureScore,
    qualityFlags,
    duplicateGroupId: null,
    similarGroupId: null,
    favorite: false,
    isHero: false,
    importance: 1,
    included: !qualityFlags.includes('corrupt') && !qualityFlags.includes('unsupported'),
    caption: '',
    title: item.fileName.replace(/\.[^/.]+$/, '').replace(/[-_]+/g, ' '),
    importedAt: Date.now(),
    errorMessage,
  };

  await storeAsset(asset, item.blob, analysis.thumbnailBlob);
  return asset;
}

export function detectDuplicatesAndSimilar(assets: PhotoAsset[]): {
  updated: PhotoAsset[];
  exactDuplicateCount: number;
  similarPairCount: number;
} {
  const n = assets.length;
  // Prefilter exact duplicates by fileSize + quickHash, then confirm with contentHash (or quickHash fallback)
  const preBuckets = new Map<string, PhotoAsset[]>();
  const cloned: PhotoAsset[] = assets.map((a) => ({
    ...a,
    qualityFlags: a.qualityFlags.filter((f) => f !== 'exact-duplicate' && f !== 'similar'),
    duplicateGroupId: null,
    similarGroupId: null,
  }));

  for (const a of cloned) {
    const key = `${a.fileSizeBytes}:${a.quickHash}`;
    const list = preBuckets.get(key);
    if (list) list.push(a);
    else preBuckets.set(key, [a]);
  }

  let exactDuplicateCount = 0;
  for (const group of preBuckets.values()) {
    if (group.length < 2) continue;
    const byFull = new Map<string, PhotoAsset[]>();
    for (const a of group) {
      const fullKey = a.contentHash || a.quickHash;
      const sub = byFull.get(fullKey);
      if (sub) sub.push(a);
      else byFull.set(fullKey, [a]);
    }
    for (const [hash, dupes] of byFull.entries()) {
      if (dupes.length < 2) continue;
      const gid = `dup_${hash.slice(0, 10)}`;
      for (let i = 0; i < dupes.length; i++) {
        dupes[i].duplicateGroupId = gid;
        if (i > 0) {
          dupes[i].qualityFlags.push('exact-duplicate');
          exactDuplicateCount++;
        }
      }
    }
  }

  // Perceptual similarity with pre-parsed 64-bit hashes (2 x Uint32) + SWAR popcount
  const hi = new Uint32Array(n);
  const lo = new Uint32Array(n);
  const valid = new Uint8Array(n);
  const keys = new Array<string>(n);

  for (let i = 0; i < n; i++) {
    const a = cloned[i];
    keys[i] = a.contentHash || a.quickHash;
    if (a.perceptualHash && a.perceptualHash.length === 16 && !a.qualityFlags.includes('corrupt')) {
      hi[i] = parseInt(a.perceptualHash.slice(0, 8), 16) >>> 0;
      lo[i] = parseInt(a.perceptualHash.slice(8, 16), 16) >>> 0;
      valid[i] = 1;
    }
  }

  let similarPairCount = 0;
  let simGroupIdx = 1;
  for (let i = 0; i < n; i++) {
    if (!valid[i]) continue;
    const a = cloned[i];
    const hiA = hi[i];
    const loA = lo[i];
    const keyA = keys[i];
    for (let j = i + 1; j < n; j++) {
      if (!valid[j] || keys[j] === keyA) continue;
      const dist = popcount32(hiA ^ hi[j]) + popcount32(loA ^ lo[j]);
      if (dist <= 6) {
        const b = cloned[j];
        const gid = a.similarGroupId || b.similarGroupId || `sim_${simGroupIdx++}`;
        a.similarGroupId = gid;
        b.similarGroupId = gid;
        if (!b.qualityFlags.includes('similar')) b.qualityFlags.push('similar');
        if (!a.qualityFlags.includes('similar')) a.qualityFlags.push('similar');
        similarPairCount++;
      }
    }
  }

  return { updated: cloned, exactDuplicateCount, similarPairCount };
}

export const FOLIO_FILE_EXTENSION = '.folio';

export async function exportFolioFile(
  project: AlbumProject,
  assets: PhotoAsset[],
  onProgress?: (label: string) => void
): Promise<Blob> {
  const zip = new JSZip();
  const manifest = {
    format: 'folio-project',
    formatVersion: 2,
    schemaVersion: project.schemaVersion,
    exportedAt: new Date().toISOString(),
    project,
    assets,
  };
  zip.file('manifest.json', JSON.stringify(manifest, null, 2));
  zip.file('project.json', JSON.stringify(manifest, null, 2));
  const assetsFolder = zip.folder('assets');
  for (let i = 0; i < assets.length; i++) {
    const a = assets[i];
    onProgress?.(`Packing original ${i + 1} of ${assets.length}...`);
    const blob = await getOriginalBlob(a.id);
    if (blob && assetsFolder) {
      assetsFolder.file(`${a.id}.${a.format === 'jpeg' ? 'jpg' : a.format}`, blob);
    }
  }
  onProgress?.('Writing .folio project package...');
  return zip.generateAsync({ type: 'blob', compression: 'STORE' }); // STORE preserves exact bytes without re-encoding
}

export async function importFolioFile(
  file: File,
  onProgress?: (label: string) => void
): Promise<{ project: AlbumProject; assets: PhotoAsset[] }> {
  onProgress?.('Reading .folio project file...');
  const zip = await JSZip.loadAsync(file);
  const manifestFile = zip.file('manifest.json') ?? zip.file('project.json');
  if (!manifestFile) throw new Error('Invalid .folio file: missing manifest.json');
  const raw = JSON.parse(await manifestFile.async('string')) as {
    format?: string;
    project: AlbumProject;
    assets: PhotoAsset[];
  };
  if (!raw?.project?.id || !Array.isArray(raw.assets)) {
    throw new Error('Invalid .folio project schema.');
  }

  const importedAssets: PhotoAsset[] = [];
  for (let i = 0; i < raw.assets.length; i++) {
    const asset = raw.assets[i];
    onProgress?.(`Restoring asset ${i + 1} of ${raw.assets.length}...`);
    const ext = asset.format === 'jpeg' ? 'jpg' : asset.format;
    const entry = zip.file(`assets/${asset.id}.${ext}`);
    if (entry) {
      const blob = await entry.async('blob');
      const analysis = await analyzeAndCreateThumbnail(blob, asset.orientedWidthPx, asset.orientedHeightPx);
      await storeAsset(asset, blob, analysis.thumbnailBlob);
      importedAssets.push(asset);
    } else {
      importedAssets.push(asset);
    }
  }

  // Generate a new project ID only if we want to avoid overwriting an existing project silently
  const existing = await loadProject(raw.project.id);
  const restoredProject: AlbumProject = {
    ...raw.project,
    id: existing ? createStableId('proj') : raw.project.id,
    updatedAt: Date.now(),
  };
  await saveProject(restoredProject);
  return { project: restoredProject, assets: importedAssets };
}

export async function exportPortableProjectZip(
  project: AlbumProject,
  assets: PhotoAsset[],
  onProgress?: (label: string) => void
): Promise<Blob> {
  return exportFolioFile(project, assets, onProgress);
}

export async function importPortableProjectZip(
  file: File,
  onProgress?: (label: string) => void
): Promise<{ project: AlbumProject; assets: PhotoAsset[] }> {
  return importFolioFile(file, onProgress);
}

// Procedural high-res architectural/editorial JPEG test deck for verifying varied aspect ratios & lossless PDF embedding
export async function generateArchitecturalTestDeck(): Promise<RawImportItem[]> {
  const specs = [
    { name: '01_Courtyard_Dawn.jpg', w: 2400, h: 1600, folder: 'Arrival', palette: ['#26313A', '#7A8D94', '#DDD7C8'], title: 'Courtyard at First Light', dateOffsetDays: 0 },
    { name: '02_West_Colonnade.jpg', w: 1600, h: 2400, folder: 'Arrival', palette: ['#3A322C', '#968270', '#EAE4D8'], title: 'West Colonnade Study', dateOffsetDays: 0 },
    { name: '03_Limestone_Steps.jpg', w: 2000, h: 2000, folder: 'Arrival', palette: ['#4C4942', '#A8A294', '#F1EFE9'], title: 'Limestone Steps', dateOffsetDays: 1 },
    { name: '04_Horizon_Panorama.jpg', w: 3200, h: 1100, folder: 'Coastline', palette: ['#1B3442', '#5A8499', '#E6E9E8'], title: 'Coastal Horizon', dateOffsetDays: 2 },
    { name: '05_Salt_Flats.jpg', w: 2400, h: 1600, folder: 'Coastline', palette: ['#6D6A62', '#B7B2A6', '#F4F2ED'], title: 'Low Tide Salt Flats', dateOffsetDays: 2 },
    { name: '06_Basalt_Cliff.jpg', w: 1500, h: 2250, folder: 'Coastline', palette: ['#1F2022', '#595A5E', '#D5D2CA'], title: 'Basalt Sea Stack', dateOffsetDays: 3 },
    { name: '07_Morning_Drift.jpg', w: 2400, h: 1800, folder: 'Coastline', palette: ['#2D403D', '#76918B', '#E7E9E2'], title: 'Harbor Mist', dateOffsetDays: 3 },
    { name: '08_Glass_Pavilion.jpg', w: 2560, h: 1600, folder: 'Interior Light', palette: ['#342B24', '#8A6E55', '#E8DFD2'], title: 'Timber & Glass Pavilion', dateOffsetDays: 4 },
    { name: '09_Atrium_Shadow.jpg', w: 1800, h: 2400, folder: 'Interior Light', palette: ['#1E1D1B', '#67625A', '#EAE6DC'], title: 'Noon Atrium Shadow', dateOffsetDays: 4 },
    { name: '10_Ceramic_Vessel.jpg', w: 2000, h: 2000, folder: 'Interior Light', palette: ['#5A4435', '#B0927A', '#F3ECE2'], title: 'Wheel-Thrown Study', dateOffsetDays: 5 },
    { name: '11_Dusk_Terrace.jpg', w: 2800, h: 1400, folder: 'Interior Light', palette: ['#221F26', '#7F5A50', '#DFC8B4'], title: 'Dusk Over the Valley', dateOffsetDays: 5 },
    { name: '12_Reading_Room.jpg', w: 2400, h: 1600, folder: 'Interior Light', palette: ['#2B2620', '#7C6D58', '#EDE6D8'], title: 'Evening Reading Room', dateOffsetDays: 6 },
  ];

  const baseDate = new Date('2026-09-12T07:30:00Z').getTime();
  const items: RawImportItem[] = [];

  for (let i = 0; i < specs.length; i++) {
    const s = specs[i];
    const canvas = document.createElement('canvas');
    canvas.width = s.w;
    canvas.height = s.h;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const grad = ctx.createLinearGradient(0, 0, s.w * 0.4, s.h);
      grad.addColorStop(0, s.palette[2]);
      grad.addColorStop(0.54, s.palette[1]);
      grad.addColorStop(1, s.palette[0]);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, s.w, s.h);

      // Subtle architectural light planes
      ctx.save();
      ctx.globalAlpha = 0.22;
      ctx.fillStyle = s.palette[0];
      if (i % 3 === 0) {
        ctx.fillRect(s.w * 0.08, s.h * 0.56, s.w * 0.84, s.h * 0.34);
        ctx.globalAlpha = 0.16;
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(s.w * 0.72, s.h * 0.32, Math.min(s.w, s.h) * 0.24, 0, Math.PI * 2);
        ctx.fill();
      } else if (i % 3 === 1) {
        for (let k = 0; k < 5; k++) {
          ctx.fillRect(s.w * (0.1 + k * 0.17), s.h * 0.12, s.w * 0.085, s.h * 0.76);
        }
      } else {
        ctx.beginPath();
        ctx.moveTo(0, s.h * 0.72);
        ctx.lineTo(s.w * 0.55, s.h * 0.34);
        ctx.lineTo(s.w, s.h * 0.62);
        ctx.lineTo(s.w, s.h);
        ctx.lineTo(0, s.h);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // Delicate film-frame index caption in lower corner
      const fontSize = Math.max(24, Math.round(Math.min(s.w, s.h) * 0.024));
      ctx.fillStyle = 'rgba(255,255,255,0.72)';
      ctx.font = `500 ${fontSize}px Georgia, serif`;
      ctx.fillText(`Plate ${String(i + 1).padStart(2, '0')}  ·  ${s.title}`, fontSize * 1.6, s.h - fontSize * 1.5);
      ctx.font = `400 ${Math.round(fontSize * 0.68)}px monospace`;
      ctx.fillStyle = 'rgba(255,255,255,0.52)';
      ctx.fillText(`${s.w} × ${s.h} px`, s.w - fontSize * 6.5, s.h - fontSize * 1.5);
    }

    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Canvas JPEG encode failed'))),
        'image/jpeg',
        0.94
      )
    );
    items.push({
      blob,
      fileName: s.name,
      relativePath: `${s.folder}/${s.name}`,
      folderName: s.folder,
      lastModified: baseDate + s.dateOffsetDays * 86_400_000 + i * 3_600_000,
    });
  }
  return items;
}
