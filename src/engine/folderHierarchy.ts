import type {
  Chapter,
  ChapterDividerStyle,
  ChapterSection,
  PhotoAsset,
} from '../types/photobook';
import { createStableId, isValidImageFileName, type RawImportItem } from './assetStorage';

export interface FolderSectionPlan {
  key: string;
  title: string;
  relativePath: string;
  depth: number;
  parentKey: string | null;
  items: RawImportItem[];
}

export interface FolderChapterPlan {
  key: string;
  title: string;
  relativePath: string;
  directItems: RawImportItem[];
  sections: FolderSectionPlan[];
  totalImages: number;
}

export interface FolderHierarchyPlan {
  rootFolderName: string | null;
  hasHierarchy: boolean;
  rootDirectItems: RawImportItem[];
  chapters: FolderChapterPlan[];
  totalImages: number;
  totalFolders: number;
}

const naturalCollator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

export function naturalCompare(a: string, b: string): number {
  return naturalCollator.compare(a, b);
}

function cleanFolderTitle(name: string): string {
  return name.trim().replace(/\s+/g, ' ') || 'Untitled';
}

function normalizeParts(relativePath: string): string[] {
  return relativePath
    .replace(/\\/g, '/')
    .split('/')
    .map((p) => p.trim())
    .filter((p) => p && p !== '.' && p !== '..' && p.toLowerCase() !== '__macosx');
}

function shouldIgnoreEntryName(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    lower === '.ds_store' ||
    lower === 'thumbs.db' ||
    lower === 'desktop.ini' ||
    lower.startsWith('._') ||
    lower === '__macosx'
  );
}

/**
 * Recursively extracts files with full relative paths from a DataTransfer object
 * (supports dragging a root folder like "Delhi Trip/" directly onto the app).
 */
export async function readFilesFromDataTransfer(
  dataTransfer: DataTransfer
): Promise<RawImportItem[]> {
  const items = Array.from(dataTransfer.items || []);
  const entries = items
    .map((it) => {
      const withEntry = it as DataTransferItem & { webkitGetAsEntry?: () => FileSystemEntry | null };
      return withEntry.webkitGetAsEntry ? withEntry.webkitGetAsEntry() : null;
    })
    .filter((e): e is FileSystemEntry => Boolean(e));

  if (entries.length === 0) {
    // Fallback to plain FileList
    const out: RawImportItem[] = [];
    for (const file of Array.from(dataTransfer.files || [])) {
      if (shouldIgnoreEntryName(file.name)) continue;
      if (!isValidImageFileName(file.name) && !file.type.startsWith('image/')) continue;
      const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
      const parts = normalizeParts(rel);
      out.push({
        blob: file,
        fileName: file.name,
        relativePath: parts.join('/'),
        folderName: parts.length > 1 ? parts[parts.length - 2] : '',
        lastModified: file.lastModified,
      });
    }
    return out;
  }

  const results: RawImportItem[] = [];

  const readFileEntry = (fileEntry: FileSystemFileEntry, prefixPath: string): Promise<void> =>
    new Promise((resolve) => {
      fileEntry.file(
        (file) => {
          if (!shouldIgnoreEntryName(file.name) && (isValidImageFileName(file.name) || file.type.startsWith('image/'))) {
            const rel = prefixPath ? `${prefixPath}/${file.name}` : file.name;
            const parts = normalizeParts(rel);
            results.push({
              blob: file,
              fileName: file.name,
              relativePath: parts.join('/'),
              folderName: parts.length > 1 ? parts[parts.length - 2] : '',
              lastModified: file.lastModified,
            });
          }
          resolve();
        },
        () => resolve()
      );
    });

  const readDirEntry = async (dirEntry: FileSystemDirectoryEntry, prefixPath: string): Promise<void> => {
    if (shouldIgnoreEntryName(dirEntry.name)) return;
    const reader = dirEntry.createReader();
    const readBatch = (): Promise<FileSystemEntry[]> =>
      new Promise((resolve) => {
        reader.readEntries(
          (batch) => resolve(batch),
          () => resolve([])
        );
      });

    const nextPrefix = prefixPath ? `${prefixPath}/${dirEntry.name}` : dirEntry.name;
    let batch = await readBatch();
    while (batch.length > 0) {
      for (const child of batch) {
        if (child.isFile) {
          await readFileEntry(child as FileSystemFileEntry, nextPrefix);
        } else if (child.isDirectory) {
          await readDirEntry(child as FileSystemDirectoryEntry, nextPrefix);
        }
      }
      batch = await readBatch();
    }
  };

  for (const entry of entries) {
    if (entry.isFile) {
      await readFileEntry(entry as FileSystemFileEntry, '');
    } else if (entry.isDirectory) {
      await readDirEntry(entry as FileSystemDirectoryEntry, '');
    }
  }

  return results;
}

/**
 * Analyzes a flat list of imported items (with relativePath) and reconstructs
 * the directory tree:
 *   Root folder -> Default album title
 *   1st-level subfolders -> Chapters
 *   2nd+ level subfolders -> Sections / subsections
 */
export function analyzeFolderHierarchy(rawItems: RawImportItem[]): FolderHierarchyPlan {
  if (rawItems.length === 0) {
    return {
      rootFolderName: null,
      hasHierarchy: false,
      rootDirectItems: [],
      chapters: [],
      totalImages: 0,
      totalFolders: 0,
    };
  }

  const parsed = rawItems.map((item) => {
    const parts = normalizeParts(item.relativePath || item.fileName);
    const dirs = parts.length > 1 ? parts.slice(0, -1) : [];
    const fileName = parts[parts.length - 1] || item.fileName;
    return { item: { ...item, fileName, relativePath: parts.join('/') }, dirs, fileName };
  });

  // Determine whether every item shares a common top-level root folder (e.g. "Delhi Trip/")
  const itemsWithDirs = parsed.filter((p) => p.dirs.length > 0);
  let rootFolderName: string | null = null;
  let stripDepth = 0;

  if (itemsWithDirs.length > 0) {
    const firstRoots = new Set(itemsWithDirs.map((p) => p.dirs[0]));
    const allShareRoot = firstRoots.size === 1 && itemsWithDirs.length === parsed.length;
    if (allShareRoot) {
      rootFolderName = cleanFolderTitle(itemsWithDirs[0].dirs[0]);
      stripDepth = 1;
    }
  }

  const rootDirectItems: RawImportItem[] = [];
  const chapterMap = new Map<
    string,
    {
      title: string;
      relativePath: string;
      directItems: RawImportItem[];
      sectionMap: Map<string, FolderSectionPlan>;
    }
  >();

  const uniqueFolderPaths = new Set<string>();

  for (const entry of parsed) {
    const relDirs = entry.dirs.slice(stripDepth);
    if (entry.dirs.length > 0) {
      for (let d = 1; d <= entry.dirs.length; d++) {
        uniqueFolderPaths.add(entry.dirs.slice(0, d).join('/'));
      }
    }

    if (relDirs.length === 0) {
      rootDirectItems.push(entry.item);
      continue;
    }

    const chapterTitle = cleanFolderTitle(relDirs[0]);
    const chapterKey = chapterTitle.toLowerCase();
    const chapterPath = rootFolderName ? `${rootFolderName}/${relDirs[0]}` : relDirs[0];

    let ch = chapterMap.get(chapterKey);
    if (!ch) {
      ch = {
        title: chapterTitle,
        relativePath: chapterPath,
        directItems: [],
        sectionMap: new Map(),
      };
      chapterMap.set(chapterKey, ch);
    }

    if (relDirs.length === 1) {
      ch.directItems.push(entry.item);
      continue;
    }

    // Create section chain for depth 0, 1, 2, ... (2nd-level subfolders and deeper)
    const sectionDirs = relDirs.slice(1);
    let parentKey: string | null = null;
    for (let sIdx = 0; sIdx < sectionDirs.length; sIdx++) {
      const slice = sectionDirs.slice(0, sIdx + 1);
      const secKey = slice.map((x) => x.toLowerCase()).join('/');
      if (!ch.sectionMap.has(secKey)) {
        const secPath = `${chapterPath}/${slice.join('/')}`;
        ch.sectionMap.set(secKey, {
          key: secKey,
          title: cleanFolderTitle(sectionDirs[sIdx]),
          relativePath: secPath,
          depth: sIdx,
          parentKey,
          items: [],
        });
      }
      parentKey = secKey;
      if (sIdx === sectionDirs.length - 1) {
        ch.sectionMap.get(secKey)!.items.push(entry.item);
      }
    }
  }

  // Sort chapters & sections naturally (Day 1, Day 2, ... Day 10; depth-first tree order for sections)
  const sortedChapters: FolderChapterPlan[] = Array.from(chapterMap.values())
    .sort((a, b) => naturalCompare(a.title, b.title))
    .map((ch) => {
      const allSections = Array.from(ch.sectionMap.values());
      const childrenByParent = new Map<string, FolderSectionPlan[]>();
      for (const sec of allSections) {
        const pk = sec.parentKey ?? '__root__';
        const list = childrenByParent.get(pk) ?? [];
        list.push(sec);
        childrenByParent.set(pk, list);
      }
      for (const list of childrenByParent.values()) {
        list.sort((a, b) => naturalCompare(a.title, b.title));
      }
      const orderedSections: FolderSectionPlan[] = [];
      const visit = (pk: string) => {
        const kids = childrenByParent.get(pk) ?? [];
        for (const kid of kids) {
          kid.items.sort((a, b) => naturalCompare(a.fileName, b.fileName));
          orderedSections.push(kid);
          visit(kid.key);
        }
      };
      visit('__root__');

      ch.directItems.sort((a, b) => naturalCompare(a.fileName, b.fileName));
      const totalImages =
        ch.directItems.length + orderedSections.reduce((sum, s) => sum + s.items.length, 0);

      return {
        key: ch.title.toLowerCase(),
        title: ch.title,
        relativePath: ch.relativePath,
        directItems: ch.directItems,
        sections: orderedSections,
        totalImages,
      };
    });

  rootDirectItems.sort((a, b) => naturalCompare(a.fileName, b.fileName));

  // Has hierarchy if there are subfolders (chapters) OR nested sections
  const hasHierarchy = sortedChapters.length > 0;

  return {
    rootFolderName,
    hasHierarchy,
    rootDirectItems,
    chapters: sortedChapters,
    totalImages: rawItems.length,
    totalFolders: uniqueFolderPaths.size,
  };
}

/**
 * Helper to collect all photo asset IDs associated with a chapter
 * (both direct chapter assets and all assets inside its sections).
 */
export function getChapterAssociatedAssetIds(chapter: Chapter): Set<string> {
  const set = new Set<string>(chapter.assetIds);
  if (chapter.sections) {
    for (const sec of chapter.sections) {
      for (const id of sec.assetIds) set.add(id);
    }
  }
  return set;
}

/**
 * Helper to collect all photo asset IDs associated with a section
 * (including any nested child subsections).
 */
export function getSectionAssociatedAssetIds(
  chapter: Chapter,
  sectionId: string
): Set<string> {
  const set = new Set<string>();
  const sections = chapter.sections ?? [];
  const collect = (id: string) => {
    const sec = sections.find((s) => s.id === id);
    if (!sec) return;
    for (const aid of sec.assetIds) set.add(aid);
    for (const child of sections) {
      if (child.parentSectionId === id) collect(child.id);
    }
  };
  collect(sectionId);
  return set;
}

/**
 * Builds Chapter & nested ChapterSection objects from an analyzed FolderHierarchyPlan
 * using already-ingested PhotoAssets (matched by relativePath).
 */
export function materializeChaptersFromPlan(
  plan: FolderHierarchyPlan,
  assetByRelPath: Map<string, PhotoAsset>,
  options: {
    chapterDividerStyle?: ChapterDividerStyle;
    sectionDividerStyle?: ChapterDividerStyle;
  } = {}
): Chapter[] {
  const chStyle: ChapterDividerStyle = options.chapterDividerStyle ?? 'divider-page';
  const secStyle: ChapterDividerStyle = options.sectionDividerStyle ?? 'inline';
  const result: Chapter[] = [];

  if (plan.rootDirectItems.length > 0) {
    const ids = plan.rootDirectItems
      .map((it) => assetByRelPath.get(it.relativePath)?.id)
      .filter((id): id is string => Boolean(id));
    if (ids.length > 0) {
      result.push({
        id: createStableId('ch'),
        title: plan.rootFolderName ? `${plan.rootFolderName} Overview` : 'Overview',
        description: '',
        dateLabel: '',
        location: '',
        assetIds: ids,
        sections: [],
        sourcePath: plan.rootFolderName ?? undefined,
        dividerStyle: chStyle,
        locked: false,
        collapsed: false,
      });
    }
  }

  for (const chPlan of plan.chapters) {
    const directIds = chPlan.directItems
      .map((it) => assetByRelPath.get(it.relativePath)?.id)
      .filter((id): id is string => Boolean(id));

    const sectionIdByKey = new Map<string, string>();
    const sections: ChapterSection[] = [];
    const allChapterAssetIds = new Set<string>(directIds);

    chPlan.sections.forEach((secPlan, idx) => {
      const secId = createStableId('sec');
      sectionIdByKey.set(secPlan.key, secId);
      const secAssetIds = secPlan.items
        .map((it) => assetByRelPath.get(it.relativePath)?.id)
        .filter((id): id is string => Boolean(id));
      for (const id of secAssetIds) allChapterAssetIds.add(id);

      sections.push({
        id: secId,
        title: secPlan.title,
        description: '',
        assetIds: secAssetIds,
        dividerStyle: secStyle,
        locked: false,
        collapsed: false,
        order: idx,
        parentSectionId: secPlan.parentKey ? sectionIdByKey.get(secPlan.parentKey) ?? null : null,
        depth: secPlan.depth,
        sourcePath: secPlan.relativePath,
      });
    });

    result.push({
      id: createStableId('ch'),
      title: chPlan.title,
      description: '',
      dateLabel: '',
      location: '',
      assetIds: Array.from(allChapterAssetIds),
      sections,
      sourcePath: chPlan.relativePath,
      dividerStyle: chStyle,
      locked: false,
      collapsed: false,
    });
  }

  return result;
}
