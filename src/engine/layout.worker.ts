import type { AlbumPage, AlbumSettings, Chapter, LayoutTelemetry, PhotoAsset } from '../types/photobook';
import { generateAlbumPages } from './pagination';

export interface LayoutWorkerRequest {
  revisionId: number;
  chapters: Chapter[];
  assets: PhotoAsset[];
  existingPages: AlbumPage[];
  settings: AlbumSettings;
}

export interface LayoutWorkerResponse {
  revisionId: number;
  pages: AlbumPage[];
  telemetry: LayoutTelemetry;
  error?: string;
}

self.onmessage = (event: MessageEvent<LayoutWorkerRequest>) => {
  const { revisionId, chapters, assets, existingPages, settings } = event.data;
  try {
    const assetMap = new Map<string, PhotoAsset>();
    for (const a of assets) assetMap.set(a.id, a);
    const result = generateAlbumPages(chapters, assetMap, existingPages, settings);
    const response: LayoutWorkerResponse = {
      revisionId,
      pages: result.pages,
      telemetry: result.telemetry,
    };
    self.postMessage(response);
  } catch (err) {
    const response: LayoutWorkerResponse = {
      revisionId,
      pages: existingPages,
      telemetry: {
        durationMs: 0,
        pagesGenerated: existingPages.length,
        photosPlaced: 0,
        photosExcluded: 0,
        averageCoverage: 0,
        averageCost: 0,
        infeasibleReason: err instanceof Error ? err.message : 'Unexpected layout solver error.',
        suggestions: ['Try reducing photos per page or using automatic page count.'],
      },
      error: err instanceof Error ? err.message : 'Worker error',
    };
    self.postMessage(response);
  }
};
