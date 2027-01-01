import type { ImportProgressSnapshot, PhotoAsset, QualityFlag } from '../types/photobook';
import {
  THUMB_MAX_DIM,
  analyzeAndCreateThumbnail,
  computeFullContentHash,
  computeQuickHash,
  createStableId,
  detectDuplicatesAndSimilar,
  expandFilesAndZips,
  getExistingThumbnailKeySet,
  isLowMemoryDevice,
  registerThumbnailBlobInCache,
  saveAssetsMetadataBulk,
  storeAssetsAndBlobsBatch,
  storeThumbnailsAndMetadataBatch,
  thumbnailCacheKey,
  type RawImportItem,
} from './assetStorage';
import { getOrientedDimensions, parseImageHeaderFromBlob } from './exifParser';
import type {
  AnalyzeJobResponse,
  DuplicateJobItem,
  DuplicateJobResponse,
  ImageWorkerRequest,
  ImageWorkerResponse,
} from './imageAnalysis.worker';

const METADATA_BATCH_SIZE = 28;
const THUMB_FLUSH_BATCH_SIZE = 18;
const THUMB_FLUSH_INTERVAL_MS = 350;
const PROGRESS_THROTTLE_MS = 100;

export function getRecommendedWorkerCount(): number {
  if (isLowMemoryDevice()) return 2;
  if (typeof navigator !== 'undefined' && typeof navigator.hardwareConcurrency === 'number') {
    return Math.max(2, Math.min(3, Math.floor(navigator.hardwareConcurrency / 2) || 2));
  }
  return 2;
}

// Global priority callback registry so AssetThumb can promote visible photos
// into whatever import session is currently active.
const activePriorityHandlers = new Set<(assetId: string) => void>();

export function requestThumbnailPriority(assetId: string): void {
  if (!assetId || activePriorityHandlers.size === 0) return;
  for (const fn of activePriorityHandlers) {
    fn(assetId);
  }
}

interface PendingThumbTask {
  assetId: string;
  blob: Blob;
  cacheKey: string;
  widthHint: number;
  heightHint: number;
  exifOrientation: number;
  priority: number; // Higher = processed sooner
  needThumbnail: boolean;
}

class ImageWorkerPool {
  private workers: Worker[] = [];
  private idle: Worker[] = [];
  private pending = new Map<
    string,
    {
      worker: Worker;
      resolve: (res: ImageWorkerResponse) => void;
      reject: (err: Error) => void;
    }
  >();
  private queue: {
    req: ImageWorkerRequest;
    priority: number;
    resolve: (res: ImageWorkerResponse) => void;
    reject: (err: Error) => void;
  }[] = [];
  private supported = true;
  private disposed = false;

  constructor(private readonly maxWorkers: number) {
    try {
      if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') {
        this.supported = false;
      }
    } catch {
      this.supported = false;
    }
  }

  get canUseWorkers(): boolean {
    return this.supported && !this.disposed;
  }

  private ensureWorker(): Worker | null {
    if (!this.canUseWorkers) return null;
    if (this.idle.length > 0) return this.idle.pop()!;
    if (this.workers.length >= this.maxWorkers) return null;
    try {
      const worker = new Worker(new URL('./imageAnalysis.worker.ts', import.meta.url), {
        type: 'module',
      });
      worker.onmessage = (ev: MessageEvent<ImageWorkerResponse>) => {
        const jobId = ev.data.jobId;
        const entry = this.pending.get(jobId);
        if (entry) {
          this.pending.delete(jobId);
          this.idle.push(entry.worker);
          entry.resolve(ev.data);
          this.pump();
        }
      };
      worker.onerror = (err) => {
        // Reject jobs running on this worker and disable pool if worker script fails
        for (const [jobId, entry] of Array.from(this.pending.entries())) {
          if (entry.worker === worker) {
            this.pending.delete(jobId);
            entry.reject(new Error(err.message || 'Worker error'));
          }
        }
        worker.terminate();
        this.workers = this.workers.filter((w) => w !== worker);
        this.idle = this.idle.filter((w) => w !== worker);
        if (this.workers.length === 0) {
          this.supported = false;
        }
        this.pump();
      };
      this.workers.push(worker);
      return worker;
    } catch {
      this.supported = false;
      return null;
    }
  }

  private pump(): void {
    if (this.disposed || this.queue.length === 0) return;
    // Keep highest-priority tasks at the front
    while (this.queue.length > 0) {
      const worker = this.ensureWorker();
      if (!worker) break;
      // Pick highest priority task (linear scan is tiny relative to decode cost)
      let bestIdx = 0;
      for (let i = 1; i < this.queue.length; i++) {
        if (this.queue[i].priority > this.queue[bestIdx].priority) {
          bestIdx = i;
        }
      }
      const next = this.queue.splice(bestIdx, 1)[0];
      this.pending.set(next.req.jobId, {
        worker,
        resolve: next.resolve,
        reject: next.reject,
      });
      worker.postMessage(next.req);
    }
  }

  promoteAsset(assetId: string): void {
    for (const q of this.queue) {
      if (q.req.type === 'analyze' && q.req.assetId === assetId) {
        q.priority = 1000;
      }
    }
  }

  submitAnalyze(req: Omit<Extract<ImageWorkerRequest, { type: 'analyze' }>, 'jobId'>, priority = 0): Promise<AnalyzeJobResponse> {
    if (this.disposed) return Promise.reject(new Error('Worker pool cancelled'));
    const fullReq: ImageWorkerRequest = { ...req, jobId: createStableId('job') };
    return new Promise<AnalyzeJobResponse>((resolve, reject) => {
      this.queue.push({
        req: fullReq,
        priority,
        resolve: (res) => resolve(res as AnalyzeJobResponse),
        reject,
      });
      this.pump();
    });
  }

  submitDuplicates(items: DuplicateJobItem[]): Promise<DuplicateJobResponse> {
    if (this.disposed) return Promise.reject(new Error('Worker pool cancelled'));
    const fullReq: ImageWorkerRequest = {
      type: 'duplicates',
      jobId: createStableId('dupjob'),
      items,
    };
    return new Promise<DuplicateJobResponse>((resolve, reject) => {
      this.queue.push({
        req: fullReq,
        priority: 500,
        resolve: (res) => resolve(res as DuplicateJobResponse),
        reject,
      });
      this.pump();
    });
  }

  dispose(): void {
    this.disposed = true;
    for (const q of this.queue) {
      q.reject(new Error('Import cancelled'));
    }
    this.queue = [];
    for (const entry of this.pending.values()) {
      entry.reject(new Error('Import cancelled'));
    }
    this.pending.clear();
    for (const w of this.workers) {
      w.terminate();
    }
    this.workers = [];
    this.idle = [];
  }
}

export interface ImportPipelineCallbacks {
  onProgress?: (snapshot: ImportProgressSnapshot) => void;
  onMetadataBatch?: (batch: PhotoAsset[]) => void;
  onAssetsPatched?: (patched: PhotoAsset[]) => void;
  onComplete?: (summary: {
    assets: PhotoAsset[];
    assetByRelPath: Map<string, PhotoAsset>;
    snapshot: ImportProgressSnapshot;
  }) => void;
}

export interface ImportSession {
  readonly id: string;
  readonly promise: Promise<{
    assets: PhotoAsset[];
    assetByRelPath: Map<string, PhotoAsset>;
    snapshot: ImportProgressSnapshot;
  }>;
  readonly metadataPromise: Promise<PhotoAsset[]>;
  getSnapshot: () => ImportProgressSnapshot;
  getAssets: () => PhotoAsset[];
  getRawItems: () => RawImportItem[];
  getAssetByRelPath: () => Map<string, PhotoAsset>;
  setCallbacks: (cb: ImportPipelineCallbacks) => void;
  prioritizeAsset: (assetId: string) => void;
  cancel: () => void;
}

export function createIdleProgressSnapshot(): ImportProgressSnapshot {
  return {
    active: false,
    phase: 'idle',
    total: 0,
    metadataDone: 0,
    thumbnailsDone: 0,
    failed: 0,
    skipped: 0,
    cachedHits: 0,
    remaining: 0,
    exactDuplicates: 0,
    similarPairs: 0,
    elapsedMs: 0,
    label: '',
  };
}

/**
 * Starts a 3-phase incremental import session:
 *  Phase 1: Fast header metadata + quickHash + batched IDB original/metadata write
 *           (displays photos progressively without waiting for the entire batch)
 *  Phase 2: Bounded Web Worker pool for thumbnails + dHash + blur/exposure analysis
 *           (prioritizes visible photos, checks IDB thumbnail cache before decoding)
 *  Phase 3: Background exact-duplicate (SHA-256 on colliding quickHash buckets only)
 *           and fast 32-bit popcount perceptual similarity check
 */
export function startIncrementalImport(
  source:
    | { kind: 'raw'; items: RawImportItem[]; skippedCount?: number }
    | { kind: 'files'; files: FileList | File[] },
  options: {
    existingAssets?: PhotoAsset[];
    callbacks?: ImportPipelineCallbacks;
    concurrency?: number;
  } = {}
): ImportSession {
  const id = createStableId('imp');
  const startTime = performance.now();
  const maxWorkers = options.concurrency ?? getRecommendedWorkerCount();
  const pool = new ImageWorkerPool(maxWorkers);
  let cancelled = false;
  let callbacks: ImportPipelineCallbacks = options.callbacks ?? {};
  let lastProgressEmit = 0;

  let snapshot: ImportProgressSnapshot = {
    active: true,
    phase: source.kind === 'files' ? 'expanding' : 'metadata',
    total: source.kind === 'raw' ? source.items.length : source.files.length,
    metadataDone: 0,
    thumbnailsDone: 0,
    failed: 0,
    skipped: source.kind === 'raw' ? source.skippedCount ?? 0 : 0,
    cachedHits: 0,
    remaining: source.kind === 'raw' ? source.items.length : source.files.length,
    exactDuplicates: 0,
    similarPairs: 0,
    elapsedMs: 0,
    label: source.kind === 'files' ? 'Scanning selected files...' : 'Reading photo metadata...',
  };

  let rawItemsRef: RawImportItem[] = source.kind === 'raw' ? source.items : [];
  const assetById = new Map<string, PhotoAsset>();
  const indexByAssetId = new Map<string, number>();
  const assetByRelPath = new Map<string, PhotoAsset>();
  const orderedAssets: PhotoAsset[] = [];
  const blobByAssetId = new Map<string, Blob>();
  const pendingThumbTasks = new Map<string, PendingThumbTask>();

  const emitProgress = (force = false) => {
    const now = performance.now();
    snapshot.elapsedMs = Math.round(now - startTime);
    if (!force && now - lastProgressEmit < PROGRESS_THROTTLE_MS) return;
    lastProgressEmit = now;
    callbacks.onProgress?.({ ...snapshot });
  };

  const prioritizeAsset = (assetId: string) => {
    const task = pendingThumbTasks.get(assetId);
    if (task) task.priority = 1000;
    pool.promoteAsset(assetId);
  };

  activePriorityHandlers.add(prioritizeAsset);

  const cancel = () => {
    if (cancelled) return;
    cancelled = true;
    pool.dispose();
    activePriorityHandlers.delete(prioritizeAsset);
    blobByAssetId.clear();
    pendingThumbTasks.clear();
    snapshot = {
      ...snapshot,
      active: false,
      phase: 'cancelled',
      remaining: Math.max(0, snapshot.total - snapshot.thumbnailsDone),
      label: `Cancelled (${snapshot.metadataDone} saved, ${snapshot.thumbnailsDone} ready)`,
    };
    emitProgress(true);
  };

  let resolveMetadata!: (assets: PhotoAsset[]) => void;
  const metadataPromise = new Promise<PhotoAsset[]>((resolve) => {
    resolveMetadata = resolve;
  });

  const run = async (): Promise<{
    assets: PhotoAsset[];
    assetByRelPath: Map<string, PhotoAsset>;
    snapshot: ImportProgressSnapshot;
  }> => {
    emitProgress(true);

    try {
      // Optional Phase 0: expand files / ZIP archives
      if (source.kind === 'files') {
        const expanded = await expandFilesAndZips(source.files, (msg) => {
          snapshot.label = msg;
          emitProgress();
        });
        if (cancelled) {
          resolveMetadata([]);
          return { assets: orderedAssets, assetByRelPath, snapshot };
        }
        rawItemsRef = expanded.items;
        snapshot.skipped = expanded.skipped.length;
        snapshot.total = rawItemsRef.length;
        snapshot.remaining = rawItemsRef.length;
        snapshot.phase = 'metadata';
        snapshot.label = `Reading metadata for ${rawItemsRef.length} photo(s)...`;
        emitProgress(true);
      }

      if (rawItemsRef.length === 0) {
        snapshot.active = false;
        snapshot.phase = 'done';
        snapshot.remaining = 0;
        snapshot.label = 'No supported images found';
        activePriorityHandlers.delete(prioritizeAsset);
        emitProgress(true);
        resolveMetadata([]);
        const done = { assets: orderedAssets, assetByRelPath, snapshot: { ...snapshot } };
        callbacks.onComplete?.(done);
        return done;
      }

      // Phase 1: Fast header metadata + quickHash + batched IDB persistence
      const thumbKeysToCheck: string[] = [];
      const itemMetaDrafts: { item: RawImportItem; asset: PhotoAsset }[] = [];
      let batchBuffer: { asset: PhotoAsset; blob: Blob }[] = [];

      const flushMetaBatch = async () => {
        if (batchBuffer.length === 0) return;
        const toWrite = batchBuffer;
        batchBuffer = [];
        await storeAssetsAndBlobsBatch(toWrite);
        const batchAssets = toWrite.map((e) => e.asset);
        callbacks.onMetadataBatch?.(batchAssets);
      };

      const HEADER_CONCURRENCY = isLowMemoryDevice() ? 4 : 8;
      let cursor = 0;

      const parseOneHeader = async (item: RawImportItem): Promise<void> => {
        if (cancelled) return;
        try {
          const [header, quickHash] = await Promise.all([
            parseImageHeaderFromBlob(item.blob, item.fileName),
            computeQuickHash(item.blob),
          ]);
          if (cancelled) return;

          const cacheKey = thumbnailCacheKey(quickHash);
          thumbKeysToCheck.push(cacheKey);

          const dateProvenance = header.captureTimestamp
            ? 'exif'
            : item.lastModified && item.lastModified > 0
              ? 'file'
              : 'unknown';

          const qualityFlags: QualityFlag[] = [];
          const asset: PhotoAsset = {
            id: createStableId('asset'),
            contentHash: '', // Deferred: only hashed on colliding quickHash buckets
            quickHash,
            perceptualHash: null,
            fileName: item.fileName,
            relativePath: item.relativePath,
            folderName: item.folderName || 'General',
            mimeType: header.mimeType,
            format: header.format,
            fileSizeBytes: item.blob.size,
            widthPx: header.widthPx,
            heightPx: header.heightPx,
            exifOrientation: header.exifOrientation,
            orientedWidthPx: header.orientedWidthPx,
            orientedHeightPx: header.orientedHeightPx,
            aspectRatio:
              header.orientedWidthPx > 0 && header.orientedHeightPx > 0
                ? header.orientedWidthPx / header.orientedHeightPx
                : 1,
            captureTimestamp:
              header.captureTimestamp ?? (item.lastModified && item.lastModified > 0 ? item.lastModified : null),
            dateProvenance,
            gps: header.gps,
            cameraModel: header.cameraModel,
            iso: header.iso,
            focalLengthMm: header.focalLengthMm,
            aperture: header.aperture,
            hasIccProfile: header.hasIccProfile,
            iccProfileName: header.iccProfileName,
            hasAlpha: header.hasAlpha,
            blurScore: null,
            exposureMean: null,
            exposureScore: null,
            qualityFlags,
            duplicateGroupId: null,
            similarGroupId: null,
            favorite: false,
            isHero: false,
            importance: 1,
            included: true,
            caption: '',
            title: item.fileName.replace(/\.[^/.]+$/, '').replace(/[-_]+/g, ' '),
            importedAt: Date.now(),
            thumbnailCacheKey: cacheKey,
            thumbnailReady: false,
            analysisReady: false,
          };

          itemMetaDrafts.push({ item, asset });
          assetById.set(asset.id, asset);
          indexByAssetId.set(asset.id, orderedAssets.length);
          assetByRelPath.set(item.relativePath, asset);
          orderedAssets.push(asset);
          blobByAssetId.set(asset.id, item.blob);
          batchBuffer.push({ asset, blob: item.blob });
          snapshot.metadataDone++;
          snapshot.remaining = Math.max(0, snapshot.total - snapshot.metadataDone);
          snapshot.label = `Loading metadata ${snapshot.metadataDone} of ${snapshot.total}`;

          if (batchBuffer.length >= METADATA_BATCH_SIZE) {
            await flushMetaBatch();
          }
          emitProgress();
        } catch {
          snapshot.failed++;
          snapshot.metadataDone++;
          snapshot.remaining = Math.max(0, snapshot.total - snapshot.metadataDone);
          emitProgress();
        }
      };

      const headerWorkers = Array.from(
        { length: Math.min(HEADER_CONCURRENCY, rawItemsRef.length) },
        async () => {
          while (!cancelled) {
            const idx = cursor++;
            if (idx >= rawItemsRef.length) break;
            await parseOneHeader(rawItemsRef[idx]);
          }
        }
      );
      await Promise.all(headerWorkers);
      if (cancelled) {
        resolveMetadata(orderedAssets);
        return { assets: orderedAssets, assetByRelPath, snapshot };
      }
      await flushMetaBatch();
      resolveMetadata([...orderedAssets]);

      // Check IndexedDB thumbnail cache once in a single read transaction
      const cachedThumbKeys = await getExistingThumbnailKeySet(thumbKeysToCheck);
      if (cancelled) return { assets: orderedAssets, assetByRelPath, snapshot };

      // Phase 2: Bounded Web Worker thumbnail + quality analysis pool
      snapshot.phase = 'thumbnails';
      snapshot.remaining = Math.max(0, orderedAssets.length - snapshot.thumbnailsDone);
      snapshot.label = `Generating thumbnails (0 of ${orderedAssets.length})`;
      emitProgress(true);

      let thumbWriteQueue: { key: string; blob: Blob }[] = [];
      let metaPatchQueue: PhotoAsset[] = [];
      let flushTimer: number | null = null;

      const flushThumbAndMeta = async (force = false) => {
        if (flushTimer !== null) {
          window.clearTimeout(flushTimer);
          flushTimer = null;
        }
        if (!force && thumbWriteQueue.length < THUMB_FLUSH_BATCH_SIZE && metaPatchQueue.length < THUMB_FLUSH_BATCH_SIZE) {
          flushTimer = window.setTimeout(() => {
            void flushThumbAndMeta(true);
          }, THUMB_FLUSH_INTERVAL_MS);
          return;
        }
        const tBatch = thumbWriteQueue;
        const mBatch = metaPatchQueue;
        thumbWriteQueue = [];
        metaPatchQueue = [];
        if (tBatch.length === 0 && mBatch.length === 0) return;
        await storeThumbnailsAndMetadataBatch(tBatch, mBatch);
        if (mBatch.length > 0 && !cancelled) {
          callbacks.onAssetsPatched?.(mBatch);
        }
      };

      const tasks: PendingThumbTask[] = orderedAssets.map((asset, idx) => {
        const key = asset.thumbnailCacheKey || thumbnailCacheKey(asset.quickHash);
        const alreadyCached = cachedThumbKeys.has(key);
        if (alreadyCached) snapshot.cachedHits++;
        // Give first screenful higher initial priority so top photos pop in immediately
        const initialPriority = idx < 24 ? 100 - idx : 0;
        const task: PendingThumbTask = {
          assetId: asset.id,
          blob: blobByAssetId.get(asset.id)!,
          cacheKey: key,
          widthHint: asset.orientedWidthPx,
          heightHint: asset.orientedHeightPx,
          exifOrientation: asset.exifOrientation,
          priority: initialPriority,
          needThumbnail: !alreadyCached,
        };
        pendingThumbTasks.set(asset.id, task);
        return task;
      });

      const analyzeTasks = tasks.map(async (task) => {
        if (cancelled) return;
        let res: AnalyzeJobResponse;
        if (pool.canUseWorkers) {
          try {
            res = await pool.submitAnalyze(
              {
                type: 'analyze',
                assetId: task.assetId,
                blob: task.blob,
                thumbMaxDim: THUMB_MAX_DIM,
                widthHint: task.widthHint,
                heightHint: task.heightHint,
                needThumbnail: task.needThumbnail,
              },
              task.priority
            );
          } catch {
            if (cancelled) return;
            const fallback = await analyzeAndCreateThumbnail(task.blob, task.widthHint, task.heightHint);
            res = {
              type: 'analyze',
              jobId: '',
              assetId: task.assetId,
              ...fallback,
            };
          }
        } else {
          const fallback = await analyzeAndCreateThumbnail(task.blob, task.widthHint, task.heightHint);
          res = {
            type: 'analyze',
            jobId: '',
            assetId: task.assetId,
            ...fallback,
          };
        }

        if (cancelled) return;
        pendingThumbTasks.delete(task.assetId);
        // Release raw Blob reference promptly to keep JS heap flat on large batches
        blobByAssetId.delete(task.assetId);

        const prev = assetById.get(task.assetId);
        if (!prev) return;

        let widthPx = prev.widthPx;
        let heightPx = prev.heightPx;
        let orientedWidthPx = prev.orientedWidthPx;
        let orientedHeightPx = prev.orientedHeightPx;
        if ((widthPx === 0 || heightPx === 0) && res.widthPx > 0 && res.heightPx > 0) {
          orientedWidthPx = res.widthPx;
          orientedHeightPx = res.heightPx;
          const raw = getOrientedDimensions(res.widthPx, res.heightPx, prev.exifOrientation);
          widthPx = raw.width;
          heightPx = raw.height;
        }

        const qualityFlags = [...res.qualityFlags];
        let errorMessage = prev.errorMessage;
        if (orientedWidthPx <= 0 || orientedHeightPx <= 0) {
          if (!qualityFlags.includes('corrupt')) qualityFlags.push('corrupt');
          errorMessage =
            prev.format === 'heic'
              ? 'HEIC cannot be decoded in this browser without conversion.'
              : 'Could not determine image dimensions.';
        }

        const updatedAsset: PhotoAsset = {
          ...prev,
          widthPx,
          heightPx,
          orientedWidthPx,
          orientedHeightPx,
          aspectRatio: orientedWidthPx > 0 && orientedHeightPx > 0 ? orientedWidthPx / orientedHeightPx : prev.aspectRatio,
          perceptualHash: res.perceptualHash,
          blurScore: res.blurScore,
          exposureMean: res.exposureMean,
          exposureScore: res.exposureScore,
          qualityFlags,
          included: !qualityFlags.includes('corrupt') && !qualityFlags.includes('unsupported'),
          errorMessage,
          thumbnailReady: Boolean(res.thumbnailBlob) || !task.needThumbnail,
          analysisReady: true,
        };

        assetById.set(updatedAsset.id, updatedAsset);
        const relIdx = indexByAssetId.get(updatedAsset.id);
        if (relIdx !== undefined) orderedAssets[relIdx] = updatedAsset;
        assetByRelPath.set(updatedAsset.relativePath, updatedAsset);

        if (res.thumbnailBlob) {
          registerThumbnailBlobInCache(task.cacheKey, res.thumbnailBlob);
          thumbWriteQueue.push({ key: task.cacheKey, blob: res.thumbnailBlob });
        }
        metaPatchQueue.push(updatedAsset);

        snapshot.thumbnailsDone++;
        snapshot.remaining = Math.max(0, orderedAssets.length - snapshot.thumbnailsDone);
        snapshot.label = `Preparing thumbnails ${snapshot.thumbnailsDone} of ${orderedAssets.length}`;
        emitProgress();
        await flushThumbAndMeta(false);
      });

      // Keep main-thread fallback concurrency strictly bounded as well
      if (pool.canUseWorkers) {
        await Promise.all(analyzeTasks);
      } else {
        let idx = 0;
        const limit = Math.max(1, maxWorkers);
        const runners = Array.from({ length: Math.min(limit, tasks.length) }, async () => {
          while (!cancelled) {
            const cur = idx++;
            if (cur >= analyzeTasks.length) break;
            await analyzeTasks[cur];
          }
        });
        await Promise.all(runners);
      }

      if (cancelled) return { assets: orderedAssets, assetByRelPath, snapshot };
      await flushThumbAndMeta(true);

      // Phase 3: Background duplicate & perceptual similarity check
      // Exact duplicate SHA-256 is computed ONLY on colliding (fileSize:quickHash) buckets!
      snapshot.phase = 'duplicates';
      snapshot.label = 'Checking duplicates and quality in background...';
      emitProgress(true);

      const allCombined: PhotoAsset[] = [...(options.existingAssets ?? []), ...orderedAssets];
      const buckets = new Map<string, PhotoAsset[]>();
      for (const a of allCombined) {
        const key = `${a.fileSizeBytes}:${a.quickHash}`;
        const list = buckets.get(key);
        if (list) list.push(a);
        else buckets.set(key, [a]);
      }

      // Compute full SHA-256 only for colliding quickHash buckets to guarantee exactness without RAM waste
      const rawByRel = new Map(rawItemsRef.map((it) => [it.relativePath, it.blob]));
      for (const group of buckets.values()) {
        if (group.length < 2 || cancelled) continue;
        for (const a of group) {
          if (!a.contentHash) {
            const blob = rawByRel.get(a.relativePath);
            if (blob) {
              try {
                a.contentHash = await computeFullContentHash(blob);
              } catch {
                a.contentHash = a.quickHash;
              }
            } else {
              a.contentHash = a.quickHash;
            }
          }
        }
      }
      if (cancelled) return { assets: orderedAssets, assetByRelPath, snapshot };

      const dupItems: DuplicateJobItem[] = allCombined.map((a) => ({
        id: a.id,
        fileSizeBytes: a.fileSizeBytes,
        quickHash: a.quickHash,
        contentHash: a.contentHash,
        perceptualHash: a.perceptualHash,
        corrupt: a.qualityFlags.includes('corrupt'),
      }));

      let changedAssets: PhotoAsset[] = [];
      let exactDupes = 0;
      let simPairs = 0;

      if (pool.canUseWorkers) {
        try {
          const dupRes: DuplicateJobResponse = await pool.submitDuplicates(dupItems);
          exactDupes = dupRes.exactDuplicateCount;
          simPairs = dupRes.similarPairCount;
          const patchById = new Map(dupRes.patches.map((p) => [p.id, p]));
          for (const a of allCombined) {
            const patch = patchById.get(a.id);
            if (!patch) continue;
            const prevFlags = a.qualityFlags;
            const baseFlags: QualityFlag[] = prevFlags.filter((f) => f !== 'exact-duplicate' && f !== 'similar');
            if (patch.isExactDuplicate) baseFlags.push('exact-duplicate');
            if (patch.isSimilar) baseFlags.push('similar');
            const changed =
              a.duplicateGroupId !== patch.duplicateGroupId ||
              a.similarGroupId !== patch.similarGroupId ||
              baseFlags.length !== prevFlags.length ||
              baseFlags.some((f, i) => f !== prevFlags[i]);
            if (changed) {
              const nextAsset: PhotoAsset = {
                ...a,
                duplicateGroupId: patch.duplicateGroupId,
                similarGroupId: patch.similarGroupId,
                qualityFlags: baseFlags,
              };
              changedAssets.push(nextAsset);
              if (assetById.has(nextAsset.id)) {
                assetById.set(nextAsset.id, nextAsset);
                assetByRelPath.set(nextAsset.relativePath, nextAsset);
              }
            }
          }
        } catch {
          const res = detectDuplicatesAndSimilar(allCombined);
          exactDupes = res.exactDuplicateCount;
          simPairs = res.similarPairCount;
          changedAssets = res.updated.filter((a) => assetById.has(a.id));
        }
      } else {
        const res = detectDuplicatesAndSimilar(allCombined);
        exactDupes = res.exactDuplicateCount;
        simPairs = res.similarPairCount;
        changedAssets = res.updated;
      }

      if (cancelled) return { assets: orderedAssets, assetByRelPath, snapshot };

      if (changedAssets.length > 0) {
        await saveAssetsMetadataBulk(changedAssets);
        // Sync orderedAssets with updated flags
        const changedMap = new Map(changedAssets.map((a) => [a.id, a]));
        for (let i = 0; i < orderedAssets.length; i++) {
          const upd = changedMap.get(orderedAssets[i].id);
          if (upd) orderedAssets[i] = upd;
        }
        callbacks.onAssetsPatched?.(changedAssets);
      }

      snapshot.exactDuplicates = exactDupes;
      snapshot.similarPairs = simPairs;
      snapshot.active = false;
      snapshot.phase = 'done';
      snapshot.remaining = 0;
      snapshot.label = `Imported ${orderedAssets.length} photo(s)`;
      emitProgress(true);

      const finalResult = {
        assets: [...orderedAssets],
        assetByRelPath,
        snapshot: { ...snapshot },
      };
      callbacks.onComplete?.(finalResult);
      return finalResult;
    } catch (err) {
      snapshot.active = false;
      snapshot.phase = 'error';
      snapshot.label = err instanceof Error ? err.message : 'Import failed';
      emitProgress(true);
      resolveMetadata(orderedAssets);
      return { assets: orderedAssets, assetByRelPath, snapshot: { ...snapshot } };
    } finally {
      pool.dispose();
      activePriorityHandlers.delete(prioritizeAsset);
      blobByAssetId.clear();
      pendingThumbTasks.clear();
    }
  };

  const promise = run();

  return {
    id,
    promise,
    metadataPromise,
    getSnapshot: () => ({ ...snapshot }),
    getAssets: () => [...orderedAssets],
    getRawItems: () => rawItemsRef,
    getAssetByRelPath: () => new Map(assetByRelPath),
    setCallbacks: (cb: ImportPipelineCallbacks) => {
      callbacks = cb;
      if (snapshot.active) emitProgress(true);
    },
    prioritizeAsset,
    cancel,
  };
}
