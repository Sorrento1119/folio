import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  Copy,
  Eye,
  Folder,
  FolderUp,
  Heart,
  ImagePlus,
  Layers,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { Chapter, PhotoAsset } from '../types/photobook';
import { getChapterAssociatedAssetIds, getSectionAssociatedAssetIds } from '../engine/folderHierarchy';
import { AssetThumb } from './AssetThumb';
import { ResizeHandle } from './ResizeHandle';

type LibraryFilter = 'all' | 'unplaced' | 'queued' | 'placed' | 'favorites' | 'hero' | 'issues';

export interface LibraryScope {
  kind: 'all' | 'chapter' | 'section';
  chapterId?: string;
  sectionId?: string;
}

interface LibraryViewProps {
  assets: PhotoAsset[];
  chapters: Chapter[];
  pages?: { id: string; label: string }[];
  usedAssetIds: Set<string>;
  selectedIds: Set<string>;
  scope: LibraryScope;
  onChangeScope: (next: LibraryScope) => void;
  sidebarWidthPx: number;
  onResizeSidebar: (deltaPx: number) => void;
  onResetSidebar: () => void;
  onChangeSelection: (next: Set<string>) => void;
  onImportFiles: () => void;
  onImportFolder: () => void;
  onImportZip: () => void;
  onLoadTestDeck: () => void;
  onUpdateAsset: (assetId: string, patch: Partial<PhotoAsset>) => void;
  onDeleteAssets: (ids: string[]) => void;
  onComposeSelected: (ids: string[], targetChapterId: string | 'by-folder') => void;
  onQueueSelected: (ids: string[], targetChapterId: string | 'by-folder') => void;
  onAssignAssetsToScope?: (
    ids: string[],
    targetChapterId: string,
    targetSectionId: string | null,
    mode: 'move' | 'reuse'
  ) => void;
  onSendSelectedToPage?: (ids: string[], pageId: string | '__new__') => void;
  cutAssetIds?: Set<string>;
  clipboardCount?: number;
  clipboardMode?: 'cut' | 'copy' | null;
  onCutAssets?: (ids: string[]) => void;
  onCopyAssets?: (ids: string[]) => void;
  onPasteAssets?: () => void;
  onOpenEditor: () => void;
}

export function LibraryView({
  assets,
  chapters,
  pages = [],
  usedAssetIds,
  selectedIds,
  scope,
  onChangeScope,
  sidebarWidthPx,
  onResizeSidebar,
  onResetSidebar,
  onChangeSelection,
  onImportFiles,
  onImportFolder,
  onImportZip,
  onLoadTestDeck,
  onUpdateAsset,
  onDeleteAssets,
  onComposeSelected,
  onQueueSelected,
  onAssignAssetsToScope,
  onSendSelectedToPage,
  cutAssetIds,
  clipboardCount = 0,
  clipboardMode = null,
  onCutAssets,
  onCopyAssets,
  onPasteAssets,
  onOpenEditor,
}: LibraryViewProps) {
  const [filter, setFilter] = useState<LibraryFilter>('all');
  const [expandedChapters, setExpandedChapters] = useState<Record<string, boolean>>({});
  const [sortBy, setSortBy] = useState<'date' | 'name' | 'sharpness' | 'size'>('date');
  const [targetChapter, setTargetChapter] = useState<string>('by-folder');
  const [targetAssign, setTargetAssign] = useState<string>('');
  const [targetReuse, setTargetReuse] = useState<string>('');
  const [targetPage, setTargetPage] = useState<string>('');
  const [previewAssetId, setPreviewAssetId] = useState<string | null>(null);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const lastClickedIdxRef = useRef<number | null>(null);

  const chapterAssetSets = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const ch of chapters) {
      map.set(ch.id, getChapterAssociatedAssetIds(ch));
    }
    return map;
  }, [chapters]);

  const scopedAssets = useMemo(() => {
    if (scope.kind === 'all') return assets;
    const ch = chapters.find((c) => c.id === scope.chapterId);
    if (!ch) return assets;
    if (scope.kind === 'section' && scope.sectionId) {
      const secSet = getSectionAssociatedAssetIds(ch, scope.sectionId);
      return assets.filter((a) => secSet.has(a.id));
    }
    const chSet = chapterAssetSets.get(ch.id) ?? new Set<string>();
    return assets.filter((a) => chSet.has(a.id));
  }, [assets, chapters, scope, chapterAssetSets]);

  const activeScopeChapter =
    scope.kind !== 'all' ? chapters.find((c) => c.id === scope.chapterId) ?? null : null;
  const activeScopeSection =
    scope.kind === 'section' && activeScopeChapter && scope.sectionId
      ? activeScopeChapter.sections?.find((s) => s.id === scope.sectionId) ?? null
      : null;

  // Count how many chapters/sections reference each asset ID (to surface shared/reused photos)
  const membershipCountByAsset = useMemo(() => {
    const counts = new Map<string, number>();
    for (const ch of chapters) {
      const secs = ch.sections ?? [];
      if (secs.length > 0) {
        const covered = new Set<string>();
        for (const s of secs) {
          for (const id of s.assetIds) {
            counts.set(id, (counts.get(id) ?? 0) + 1);
            covered.add(id);
          }
        }
        for (const id of ch.assetIds) {
          if (!covered.has(id)) counts.set(id, (counts.get(id) ?? 0) + 1);
        }
      } else {
        for (const id of ch.assetIds) {
          counts.set(id, (counts.get(id) ?? 0) + 1);
        }
      }
    }
    return counts;
  }, [chapters]);

  const counts = useMemo(() => {
    let unplaced = 0;
    let queued = 0;
    let placed = 0;
    let favorites = 0;
    let hero = 0;
    let issues = 0;
    for (const a of scopedAssets) {
      const isPlaced = usedAssetIds.has(a.id);
      if (isPlaced) placed++;
      else unplaced++;
      if (a.included) queued++;
      if (a.favorite) favorites++;
      if (a.isHero) hero++;
      if (a.qualityFlags.length > 0) issues++;
    }
    return { all: scopedAssets.length, unplaced, queued, placed, favorites, hero, issues };
  }, [scopedAssets, usedAssetIds]);

  const visible = useMemo(() => {
    let list = scopedAssets;
    if (filter === 'unplaced') list = list.filter((a) => !usedAssetIds.has(a.id));
    else if (filter === 'queued') list = list.filter((a) => a.included);
    else if (filter === 'placed') list = list.filter((a) => usedAssetIds.has(a.id));
    else if (filter === 'favorites') list = list.filter((a) => a.favorite);
    else if (filter === 'hero') list = list.filter((a) => a.isHero);
    else if (filter === 'issues') list = list.filter((a) => a.qualityFlags.length > 0);

    return [...list].sort((a, b) => {
      if (sortBy === 'sharpness') return (b.blurScore ?? 0) - (a.blurScore ?? 0);
      if (sortBy === 'name') return a.fileName.localeCompare(b.fileName, undefined, { numeric: true });
      if (sortBy === 'size') return b.fileSizeBytes - a.fileSizeBytes;
      return (a.captureTimestamp ?? 0) - (b.captureTimestamp ?? 0);
    });
  }, [scopedAssets, filter, sortBy, usedAssetIds]);

  const assignTargets = useMemo(() => {
    const opts: { value: string; label: string; chapterId: string; sectionId: string | null }[] = [];
    for (const ch of chapters) {
      opts.push({ value: `${ch.id}::`, label: ch.title, chapterId: ch.id, sectionId: null });
      for (const sec of ch.sections ?? []) {
        opts.push({
          value: `${ch.id}::${sec.id}`,
          label: `${ch.title} › ${sec.title}`,
          chapterId: ch.id,
          sectionId: sec.id,
        });
      }
    }
    return opts;
  }, [chapters]);

  const toggleSelect = (idx: number, assetId: string, shiftKey: boolean) => {
    const next = new Set(selectedIds);
    if (shiftKey && lastClickedIdxRef.current !== null) {
      const start = Math.min(lastClickedIdxRef.current, idx);
      const end = Math.max(lastClickedIdxRef.current, idx);
      for (let i = start; i <= end; i++) {
        next.add(visible[i].id);
      }
    } else if (next.has(assetId)) {
      next.delete(assetId);
    } else {
      next.add(assetId);
    }
    lastClickedIdxRef.current = idx;
    onChangeSelection(next);
  };

  const selectAllVisible = () => {
    const next = new Set(selectedIds);
    for (const a of visible) next.add(a.id);
    onChangeSelection(next);
  };

  const selectSharpUnique = () => {
    const next = new Set<string>();
    for (const a of visible) {
      if (a.qualityFlags.includes('corrupt') || a.qualityFlags.includes('exact-duplicate') || a.qualityFlags.includes('unsupported')) {
        continue;
      }
      if (a.qualityFlags.includes('blur') && (a.blurScore ?? 100) < 30) continue;
      next.add(a.id);
    }
    onChangeSelection(next);
  };

  const selectedList = Array.from(selectedIds).filter((id) => assets.some((a) => a.id === id));

  const previewIndex = previewAssetId ? visible.findIndex((a) => a.id === previewAssetId) : -1;
  const previewAsset = previewIndex >= 0 ? visible[previewIndex] : null;

  if (assets.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center bg-[#F7F8FA] px-6 py-10">
        <div className="flex w-full max-w-lg flex-col items-center rounded-lg border border-dashed border-[#CBD0D8] bg-white px-8 py-12 text-center">
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-md bg-[#F1F2F5] text-[#4B525C]">
            <ImagePlus className="h-5 w-5" strokeWidth={1.75} />
          </div>
          <h2 className="text-[16px] font-semibold tracking-[-0.01em] text-[#111315]">
            Media library is empty
          </h2>
          <p className="mt-1.5 max-w-[40ch] text-[13px] leading-relaxed text-[#666E7A]">
            Import photos, folders, or ZIP archives to organize, preview, and place them onto your album pages.
          </p>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={onImportFiles}
              className="btn-press inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-[#111315] px-3.5 py-2 text-[12px] font-medium text-white hover:bg-[#252930]"
            >
              <ImagePlus className="h-3.5 w-3.5" strokeWidth={1.75} />
              Import photos
            </button>
            <button
              type="button"
              onClick={onImportFolder}
              className="btn-press inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-[#CBD0D8] bg-white px-3.5 py-2 text-[12px] font-medium text-[#111315] hover:bg-[#F1F2F5]"
            >
              <FolderUp className="h-3.5 w-3.5 text-[#4B525C]" strokeWidth={1.75} />
              Import folder
            </button>
            <button
              type="button"
              onClick={onImportZip}
              className="btn-press inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-[#E2E5EA] bg-white px-3.5 py-2 text-[12px] font-medium text-[#4B525C] hover:border-[#CBD0D8] hover:text-[#111315]"
            >
              <Upload className="h-3.5 w-3.5" strokeWidth={1.75} />
              Import ZIP
            </button>
          </div>

          <div className="mt-5 flex items-center gap-4 border-t border-[#E2E5EA] pt-4 text-[12px]">
            <button
              type="button"
              onClick={onLoadTestDeck}
              className="btn-press inline-flex items-center gap-1 font-medium text-[#1D4ED8] hover:text-[#1E40AF]"
            >
              Load 12 sample photos
            </button>
            <span className="text-[#CBD0D8]" aria-hidden="true">·</span>
            <button
              type="button"
              onClick={onOpenEditor}
              className="btn-press inline-flex items-center gap-1 font-medium text-[#4B525C] hover:text-[#111315]"
            >
              Back to editor
              <ArrowRight className="h-3 w-3" strokeWidth={2} />
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex min-h-0 flex-1 overflow-hidden bg-[#F7F8FA]">
      {mobileFiltersOpen && (
        <div
          aria-hidden="true"
          onClick={() => setMobileFiltersOpen(false)}
          className="fixed inset-0 z-30 bg-[#111315]/40 backdrop-blur-[1px] md:hidden"
        />
      )}
      {/* Left Filter / Folder Bin Sidebar (collapsible drawer on mobile) */}
      <aside
        className={
          mobileFiltersOpen
            ? 'safe-top safe-bottom fixed inset-y-0 left-0 z-40 flex w-[min(300px,86vw)] shrink-0 flex-col bg-white shadow-2xl md:static md:z-auto md:shadow-none'
            : 'hidden shrink-0 flex-col bg-white md:flex'
        }
        style={mobileFiltersOpen ? undefined : { width: sidebarWidthPx }}
      >
        <div className="flex items-center justify-between border-b border-[#E2E5EA] px-4 py-3.5">
          <div>
            <h2 className="text-[13px] font-semibold tracking-[-0.01em] text-[#111315]">Media Bin</h2>
            <p className="mt-0.5 font-mono text-[11px] text-[#666E7A] tabular-nums">
              {assets.length} total · {counts.placed} placed
            </p>
          </div>
          <button
            type="button"
            onClick={() => setMobileFiltersOpen(false)}
            aria-label="Close media filters"
            className="btn-press rounded-md p-1.5 text-[#4B525C] hover:bg-[#F1F2F5] md:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav aria-label="Library scope and filters" className="thin-scroll flex-1 space-y-5 overflow-y-auto px-2.5 py-3">
          {/* Context-aware Album Scope Tree */}
          <div className="space-y-0.5">
            <div className="px-2.5 pb-1.5 text-[11px] font-medium text-[#666E7A]">Scope</div>
            <button
              type="button"
              onClick={() => onChangeScope({ kind: 'all' })}
              className={`btn-press flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-[12px] ${
                scope.kind === 'all'
                  ? 'bg-[#111315] font-medium text-white'
                  : 'text-[#4B525C] hover:bg-[#F1F2F5] hover:text-[#111315]'
              }`}
            >
              <span className="truncate">All Photos</span>
              <span className="font-mono text-[11px] opacity-70 tabular-nums">{assets.length}</span>
            </button>

            <div className="mt-1 space-y-0.5 pt-1">
              {chapters.map((ch) => {
                const secs = ch.sections ?? [];
                const chCount = (chapterAssetSets.get(ch.id) ?? new Set()).size;
                const isChActive = scope.kind === 'chapter' && scope.chapterId === ch.id;
                const isExpanded = expandedChapters[ch.id] ?? true;

                return (
                  <div key={ch.id} className="space-y-0.5">
                    <div className="flex items-center gap-0.5">
                      {secs.length > 0 ? (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedChapters((prev) => ({ ...prev, [ch.id]: !isExpanded }))
                          }
                          aria-label={isExpanded ? `Collapse ${ch.title}` : `Expand ${ch.title}`}
                          className="shrink-0 rounded p-1 text-[#666E7A] hover:bg-[#F1F2F5] hover:text-[#111315]"
                        >
                          {isExpanded ? (
                            <ChevronDown className="h-3 w-3" />
                          ) : (
                            <ChevronRight className="h-3 w-3" />
                          )}
                        </button>
                      ) : (
                        <span className="w-5 shrink-0" aria-hidden="true" />
                      )}
                      <button
                        type="button"
                        onClick={() => onChangeScope({ kind: 'chapter', chapterId: ch.id })}
                        className={`btn-press flex min-w-0 flex-1 items-center justify-between gap-1 rounded-md px-2 py-1.5 text-[12px] ${
                          isChActive
                            ? 'bg-[#1D4ED8] font-medium text-white'
                            : 'text-[#111315] hover:bg-[#F1F2F5]'
                        }`}
                      >
                        <span className="inline-flex min-w-0 items-center gap-1.5">
                          <Layers className="h-3 w-3 shrink-0 opacity-75" strokeWidth={1.75} />
                          <span className="truncate">{ch.title}</span>
                        </span>
                        <span className="shrink-0 font-mono text-[10px] opacity-70 tabular-nums">
                          {chCount}
                        </span>
                      </button>
                    </div>

                    {secs.length > 0 && isExpanded && (
                      <div className="ml-5 space-y-0.5 border-l border-[#E2E5EA] pl-1.5">
                        {secs.map((sec) => {
                          const secCount = getSectionAssociatedAssetIds(ch, sec.id).size;
                          const isSecActive =
                            scope.kind === 'section' &&
                            scope.chapterId === ch.id &&
                            scope.sectionId === sec.id;
                          return (
                            <button
                              key={sec.id}
                              type="button"
                              onClick={() =>
                                onChangeScope({
                                  kind: 'section',
                                  chapterId: ch.id,
                                  sectionId: sec.id,
                                })
                              }
                              style={{ paddingLeft: 8 + (sec.depth ?? 0) * 10 }}
                              className={`btn-press flex w-full items-center justify-between gap-1 rounded-md py-1 pr-2 text-[11px] ${
                                isSecActive
                                  ? 'bg-[#1D4ED8] font-medium text-white'
                                  : 'text-[#4B525C] hover:bg-[#F1F2F5] hover:text-[#111315]'
                              }`}
                            >
                              <span className="inline-flex min-w-0 items-center gap-1.5">
                                <Folder className="h-3 w-3 shrink-0 opacity-70" strokeWidth={1.75} />
                                <span className="truncate">{sec.title}</span>
                              </span>
                              <span className="shrink-0 font-mono text-[10px] opacity-70 tabular-nums">
                                {secCount}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="space-y-0.5 border-t border-[#E2E5EA] pt-4">
            <div className="px-2.5 pb-1.5 text-[11px] font-medium text-[#666E7A]">Filter</div>
            {(
              [
                ['all', 'In scope'],
                ['unplaced', 'Not on pages'],
                ['queued', 'Queued'],
                ['placed', 'On pages'],
                ['favorites', 'Favorites'],
                ['hero', 'Hero shots'],
                ['issues', 'Quality flags'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setFilter(id)}
                className={`btn-press flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-[12px] ${
                  filter === id
                    ? 'bg-[#ECEEF1] font-medium text-[#111315]'
                    : 'text-[#4B525C] hover:bg-[#F1F2F5] hover:text-[#111315]'
                }`}
              >
                <span className="truncate">{label}</span>
                <span className="font-mono text-[11px] opacity-70 tabular-nums">{counts[id]}</span>
              </button>
            ))}
          </div>
        </nav>

        <div className="space-y-1.5 border-t border-[#E2E5EA] p-3">
          <button
            type="button"
            onClick={onImportFiles}
            className="btn-press flex w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-[#CBD0D8] bg-white py-2 text-[12px] font-medium text-[#111315] hover:bg-[#F1F2F5]"
          >
            <ImagePlus className="h-3.5 w-3.5" strokeWidth={1.75} />
            Import photos
          </button>
          <button
            type="button"
            onClick={onImportFolder}
            className="btn-press flex w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-[#E2E5EA] bg-white py-2 text-[12px] font-medium text-[#4B525C] hover:border-[#CBD0D8] hover:text-[#111315]"
          >
            <FolderUp className="h-3.5 w-3.5" strokeWidth={1.75} />
            Import folder
          </button>
        </div>
      </aside>

      <div className="hidden md:flex">
        <ResizeHandle
          direction="vertical"
          onDelta={onResizeSidebar}
          onReset={onResetSidebar}
          ariaLabel="Resize Media Bin sidebar"
        />
      </div>

      {/* Main Contact Sheet Area */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Active Context Scope Header (when scoped to chapter/section) */}
        {activeScopeChapter && (
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#E2E5EA] bg-[#EFF6FF]/60 px-5 py-1.5 text-[12px]">
            <div className="flex min-w-0 items-center gap-1.5 text-[#111315]">
              <button
                type="button"
                onClick={() => onChangeScope({ kind: 'all' })}
                className="shrink-0 font-medium text-[#4B525C] hover:text-[#111315]"
              >
                All Photos
              </button>
              <span className="text-[#9CA3AF]">›</span>
              <button
                type="button"
                onClick={() =>
                  onChangeScope({ kind: 'chapter', chapterId: activeScopeChapter.id })
                }
                className={`truncate ${
                  activeScopeSection
                    ? 'font-medium text-[#4B525C] hover:text-[#111315]'
                    : 'font-semibold text-[#1D4ED8]'
                }`}
              >
                {activeScopeChapter.title}
              </button>
              {activeScopeSection && (
                <>
                  <span className="text-[#9CA3AF]">›</span>
                  <span className="truncate font-semibold text-[#1D4ED8]">
                    {activeScopeSection.title}
                  </span>
                </>
              )}
              <span className="ml-1 shrink-0 font-mono text-[10px] text-[#666E7A] tabular-nums">
                ({scopedAssets.length})
              </span>
            </div>
            <button
              type="button"
              onClick={() => onChangeScope({ kind: 'all' })}
              className="btn-press shrink-0 whitespace-nowrap rounded px-2 py-0.5 text-[11px] font-medium text-[#1D4ED8] hover:bg-white"
            >
              Show all photos
            </button>
          </div>
        )}

        {/* Library Action Bar (stable fixed slots — no shifting on selection) */}
        <div data-tour="library-toolbar" className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#E2E5EA] bg-white px-3 py-2.5 sm:gap-3 sm:px-5">
          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
            <button
              type="button"
              onClick={() => setMobileFiltersOpen(true)}
              aria-label="Open chapters and filters"
              className="btn-press inline-flex items-center gap-1.5 rounded-md border border-[#CBD0D8] bg-white px-2.5 py-1 text-[12px] font-medium text-[#111315] hover:bg-[#F1F2F5] md:hidden"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-[#4B525C]" strokeWidth={1.75} />
              Filters
            </button>
            <span className="min-w-[78px] whitespace-nowrap text-[12px] font-semibold text-[#111315] tabular-nums sm:min-w-[92px]">
              {selectedList.length > 0 ? `${selectedList.length} selected` : `${visible.length} shown`}
            </span>
            <span className="text-[#CBD0D8]" aria-hidden="true">·</span>
            <button
              type="button"
              onClick={selectAllVisible}
              className="btn-press min-w-[62px] whitespace-nowrap text-left text-[12px] font-medium text-[#4B525C] hover:text-[#111315]"
            >
              Select all
            </button>
            <button
              type="button"
              onClick={selectSharpUnique}
              className="btn-press inline-flex items-center gap-1 whitespace-nowrap text-[12px] font-medium text-[#4B525C] hover:text-[#111315]"
            >
              <Sparkles className="h-3 w-3" strokeWidth={1.75} />
              Sharp only
            </button>
            <button
              type="button"
              disabled={selectedList.length === 0}
              onClick={() => onChangeSelection(new Set())}
              className="btn-press min-w-[44px] whitespace-nowrap rounded-md px-1.5 py-1 text-[12px] font-medium text-[#666E7A] hover:bg-[#F1F2F5] hover:text-[#111315]"
            >
              Clear
            </button>
            {onCutAssets && (
              <button
                type="button"
                disabled={selectedList.length === 0}
                onClick={() => onCutAssets(selectedList)}
                title="Cut selected photos (Ctrl+X)"
                className="btn-press inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-[#E2E5EA] px-2 py-1 text-[12px] font-medium text-[#4B525C] hover:bg-[#F1F2F5] hover:text-[#111315] disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Scissors className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                Cut
              </button>
            )}
            {onCopyAssets && (
              <button
                type="button"
                disabled={selectedList.length === 0}
                onClick={() => onCopyAssets(selectedList)}
                title="Copy selected photos (Ctrl+C)"
                className="btn-press inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-[#E2E5EA] px-2 py-1 text-[12px] font-medium text-[#4B525C] hover:bg-[#F1F2F5] hover:text-[#111315] disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Copy className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                Copy
              </button>
            )}
            {onPasteAssets && clipboardCount > 0 && (
              <button
                type="button"
                onClick={onPasteAssets}
                title={`Paste ${clipboardCount} ${clipboardMode === 'cut' ? 'cut' : 'copied'} photo(s) into this view (Ctrl+V)`}
                className="btn-press inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-[#BFDBFE] bg-[#EFF6FF] px-2.5 py-1 text-[12px] font-medium text-[#1D4ED8] hover:bg-[#DBEAFE] tabular-nums"
              >
                <ClipboardPaste className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                Paste ({clipboardCount})
              </button>
            )}
            <button
              type="button"
              disabled={selectedList.length === 0}
              onClick={() => onDeleteAssets(selectedList)}
              title="Remove selected photos from album (original files untouched)"
              className="btn-press inline-flex min-w-[82px] items-center justify-center gap-1 whitespace-nowrap rounded-md px-2 py-1 text-[12px] font-medium text-[#B42318] hover:bg-[#FEF3F2] tabular-nums"
            >
              <Trash2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
              Remove
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'date' | 'name' | 'sharpness' | 'size')}
              aria-label="Sort library"
              className="rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-2.5 py-1.5 text-[12px] text-[#4B525C] hover:border-[#CBD0D8]"
            >
              <option value="date">Sort by date</option>
              <option value="name">Sort by name</option>
              <option value="sharpness">Sort by sharpness</option>
              <option value="size">Sort by size</option>
            </select>

            <select
              value={targetChapter}
              onChange={(e) => setTargetChapter(e.target.value)}
              aria-label="Destination chapter"
              className="max-w-[155px] rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-2.5 py-1.5 text-[12px] text-[#4B525C] hover:border-[#CBD0D8]"
            >
              <option value="by-folder">Group by folder</option>
              {chapters.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  Chapter: {ch.title}
                </option>
              ))}
            </select>

            {onAssignAssetsToScope && assignTargets.length > 0 && (
              <>
                <select
                  value={targetAssign}
                  disabled={selectedList.length === 0}
                  onChange={(e) => {
                    const val = e.target.value;
                    setTargetAssign('');
                    if (!val) return;
                    const opt = assignTargets.find((o) => o.value === val);
                    if (opt) {
                      onAssignAssetsToScope(selectedList, opt.chapterId, opt.sectionId, 'move');
                    }
                  }}
                  aria-label="Move selected photos to chapter or section"
                  className="w-[128px] rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-2 py-1.5 text-[12px] text-[#4B525C] hover:border-[#CBD0D8] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <option value="">Move to...</option>
                  {assignTargets.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <select
                  value={targetReuse}
                  disabled={selectedList.length === 0}
                  onChange={(e) => {
                    const val = e.target.value;
                    setTargetReuse('');
                    if (!val) return;
                    const opt = assignTargets.find((o) => o.value === val);
                    if (opt) {
                      onAssignAssetsToScope(selectedList, opt.chapterId, opt.sectionId, 'reuse');
                    }
                  }}
                  aria-label="Reuse selected photos in another chapter or section"
                  className="w-[122px] rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-2 py-1.5 text-[12px] text-[#4B525C] hover:border-[#CBD0D8] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <option value="">Reuse in...</option>
                  {assignTargets.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </>
            )}

            {onSendSelectedToPage && (
              <select
                value={targetPage}
                disabled={selectedList.length === 0}
                onChange={(e) => {
                  const val = e.target.value;
                  setTargetPage('');
                  if (val) onSendSelectedToPage(selectedList, val);
                }}
                aria-label="Send selected photos to page"
                className="w-[126px] rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-2 py-1.5 text-[12px] text-[#4B525C] hover:border-[#CBD0D8] disabled:cursor-not-allowed disabled:opacity-45"
              >
                <option value="">Send to page...</option>
                {pages.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
                <option value="__new__">+ New page</option>
              </select>
            )}

            <button
              type="button"
              disabled={selectedList.length === 0}
              onClick={() => onQueueSelected(selectedList, targetChapter)}
              className="btn-press min-w-[68px] whitespace-nowrap rounded-md border border-[#CBD0D8] bg-white px-3 py-1.5 text-center text-[12px] font-medium text-[#111315] hover:bg-[#F1F2F5]"
            >
              Queue
            </button>

            <button
              type="button"
              disabled={selectedList.length === 0}
              onClick={() => onComposeSelected(selectedList, targetChapter)}
              className="btn-press inline-flex min-w-[104px] items-center justify-center whitespace-nowrap rounded-md bg-[#111315] px-3 py-1.5 text-[12px] font-medium text-white hover:bg-[#252930] tabular-nums"
            >
              {selectedList.length > 0 ? `Compose (${selectedList.length})` : 'Compose'}
            </button>

            <button
              type="button"
              onClick={onOpenEditor}
              className="btn-press inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2.5 py-1.5 text-[12px] font-medium text-[#4B525C] hover:bg-[#F1F2F5] hover:text-[#111315]"
            >
              Open editor
              <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          </div>
        </div>

        {/* Contact Sheet Grid */}
        <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-7">
          {visible.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
              <p className="text-sm text-[#666E7A]">
                {scopedAssets.length === 0 && scope.kind !== 'all'
                  ? 'No photos assigned to this chapter or section yet.'
                  : 'No photos match this filter.'}
              </p>
              <button
                type="button"
                onClick={() => {
                  setFilter('all');
                  onChangeScope({ kind: 'all' });
                }}
                className="btn-press text-xs font-medium text-[#1D4ED8] hover:underline"
              >
                Show all photos
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-x-5 gap-y-7 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
              {visible.map((a, idx) => {
                const isSelected = selectedIds.has(a.id);
                const isCut = cutAssetIds?.has(a.id) ?? false;
                const isPlaced = usedAssetIds.has(a.id);
                const hasWarn = a.qualityFlags.length > 0;
                return (
                  <div key={a.id} className={`group flex flex-col ${isCut ? 'opacity-55' : ''}`}>
                    <div className="relative">
                      <button
                        type="button"
                        onClick={(e) => toggleSelect(idx, a.id, e.shiftKey)}
                        aria-pressed={isSelected}
                        aria-label={`${isSelected ? 'Deselect' : 'Select'} ${a.fileName}`}
                        className={`relative block aspect-[4/3] w-full overflow-hidden rounded-[4px] bg-[#ECEEF1] p-2 transition-shadow ${
                          isCut
                            ? 'ring-2 ring-dashed ring-[#B54708]'
                            : isSelected
                              ? 'ring-2 ring-[#1D4ED8] ring-offset-2 ring-offset-[#F7F8FA]'
                              : 'hover:ring-1 hover:ring-[#9CA3AF]'
                        }`}
                      >
                        <AssetThumb asset={a} fit="contain" className="h-full w-full" />

                        {/* Selection checkmark */}
                        <span
                          aria-hidden="true"
                          className={`absolute left-2 top-2 flex h-5 w-5 items-center justify-center rounded-[3px] border transition-colors ${
                            isSelected
                              ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                              : 'border-black/25 bg-white/90 text-transparent group-hover:border-[#4B525C]'
                          }`}
                        >
                          <Check className="h-3 w-3" strokeWidth={2.5} />
                        </span>
                      </button>

                      {/* Quick hover/focus actions (sibling buttons so no nested buttons) */}
                      <div
                        className={`absolute right-2 top-2 flex items-center gap-0.5 rounded-[4px] bg-white/95 p-0.5 shadow-sm transition-opacity ${
                          a.favorite || a.isHero ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setPreviewAssetId(a.id)}
                          aria-label={`Preview ${a.fileName}`}
                          title="Preview photo"
                          className="rounded p-1 text-[#4B525C] hover:bg-[#F1F2F5] hover:text-[#111315]"
                        >
                          <Eye className="h-3 w-3" strokeWidth={1.75} />
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdateAsset(a.id, { favorite: !a.favorite })}
                          aria-label={a.favorite ? `Unmark ${a.fileName} as favorite` : `Mark ${a.fileName} as favorite`}
                          title="Favorite (F)"
                          className="rounded p-1 hover:bg-[#F1F2F5]"
                        >
                          <Heart
                            className={`h-3 w-3 ${a.favorite ? 'fill-[#B42318] text-[#B42318]' : 'text-[#4B525C]'}`}
                            strokeWidth={1.75}
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdateAsset(a.id, { isHero: !a.isHero, importance: !a.isHero ? 4 : 1 })}
                          aria-label={a.isHero ? `Unmark ${a.fileName} as hero` : `Mark ${a.fileName} as hero`}
                          title="Hero shot (H)"
                          className="rounded p-1 hover:bg-[#F1F2F5]"
                        >
                          <Star
                            className={`h-3 w-3 ${a.isHero ? 'fill-[#1D4ED8] text-[#1D4ED8]' : 'text-[#4B525C]'}`}
                            strokeWidth={1.75}
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteAssets([a.id])}
                          aria-label={`Remove ${a.fileName}`}
                          title="Remove from album"
                          className="rounded p-1 text-[#4B525C] hover:bg-[#FEF3F2] hover:text-[#B42318]"
                        >
                          <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                        </button>
                      </div>
                    </div>

                    {/* Unboxed clean metadata below print */}
                    <div className="mt-2 flex items-baseline justify-between gap-2">
                      <span className="truncate text-[12px] font-medium text-[#111315]" title={a.fileName}>
                        {a.fileName}
                      </span>
                      {(isPlaced || a.included) && (
                        <span className={`shrink-0 text-[11px] font-medium ${isPlaced ? 'text-[#067647]' : 'text-[#1D4ED8]'}`}>
                          {isPlaced ? 'Placed' : 'Queued'}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 font-mono text-[10px] text-[#666E7A] tabular-nums">
                      <span>{a.orientedWidthPx}×{a.orientedHeightPx}</span>
                      <span aria-hidden="true">·</span>
                      <span>{a.format.toUpperCase()}</span>
                      {(membershipCountByAsset.get(a.id) ?? 0) > 1 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-sans text-[10px] font-medium text-[#1D4ED8]">
                            Shared ({membershipCountByAsset.get(a.id)})
                          </span>
                        </>
                      )}
                      {hasWarn && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-0.5 font-sans text-[10px] font-medium text-[#B54708]">
                            <AlertTriangle className="h-2.5 w-2.5" strokeWidth={2} />
                            {a.qualityFlags[0].replace('-', ' ')}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Full-size resource preview modal */}
      {previewAsset && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Preview ${previewAsset.fileName}`}
          className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-[#111315]/80 p-4 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPreviewAssetId(null);
          }}
        >
          <div className="animate-panel-in flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-lg bg-white shadow-2xl">
            <div className="flex shrink-0 items-center justify-between border-b border-[#E2E5EA] px-5 py-3">
              <div className="min-w-0">
                <div className="truncate text-[13px] font-semibold text-[#111315]">
                  {previewAsset.fileName}
                </div>
                <div className="font-mono text-[10px] text-[#666E7A] tabular-nums">
                  {previewAsset.orientedWidthPx} × {previewAsset.orientedHeightPx} px · {previewAsset.format.toUpperCase()}
                </div>
              </div>
              <div className="ml-3 flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => onUpdateAsset(previewAsset.id, { favorite: !previewAsset.favorite })}
                  aria-label="Toggle favorite"
                  className="rounded-md p-2 text-[#4B525C] hover:bg-[#F1F2F5]"
                >
                  <Heart
                    className={`h-4 w-4 ${previewAsset.favorite ? 'fill-[#B42318] text-[#B42318]' : ''}`}
                  />
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateAsset(previewAsset.id, { isHero: !previewAsset.isHero })}
                  aria-label="Toggle hero"
                  className="rounded-md p-2 text-[#4B525C] hover:bg-[#F1F2F5]"
                >
                  <Star
                    className={`h-4 w-4 ${previewAsset.isHero ? 'fill-[#1D4ED8] text-[#1D4ED8]' : ''}`}
                  />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onDeleteAssets([previewAsset.id]);
                    setPreviewAssetId(null);
                  }}
                  aria-label="Remove from library"
                  className="rounded-md p-2 text-[#B42318] hover:bg-[#FEF3F2]"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewAssetId(null)}
                  aria-label="Close preview"
                  className="ml-1 rounded-md p-2 text-[#4B525C] hover:bg-[#F1F2F5] hover:text-[#111315]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="relative flex min-h-0 flex-1 items-center justify-center bg-[#ECEEF1] p-6">
              <AssetThumb
                asset={previewAsset}
                fit="contain"
                className="max-h-[65dvh] max-w-full rounded-[2px] shadow-md"
              />
              {visible.length > 1 && (
                <>
                  <button
                    type="button"
                    aria-label="Previous photo"
                    onClick={() => {
                      const prevIdx = (previewIndex - 1 + visible.length) % visible.length;
                      setPreviewAssetId(visible[prevIdx].id);
                    }}
                    className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full bg-white/95 p-2 text-[#111315] shadow-md hover:bg-white"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Next photo"
                    onClick={() => {
                      const nextIdx = (previewIndex + 1) % visible.length;
                      setPreviewAssetId(visible[nextIdx].id);
                    }}
                    className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-white/95 p-2 text-[#111315] shadow-md hover:bg-white"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </>
              )}
            </div>

            {(previewAsset.caption || previewAsset.title) && (
              <div className="shrink-0 border-t border-[#E2E5EA] bg-white px-5 py-3 text-[12px] text-[#4B525C]">
                {previewAsset.title && (
                  <span className="font-semibold text-[#111315]">{previewAsset.title} — </span>
                )}
                {previewAsset.caption}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
