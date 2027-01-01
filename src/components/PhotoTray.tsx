import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ClipboardPaste,
  Copy,
  FolderUp,
  Heart,
  ImagePlus,
  Plus,
  Scissors,
  Star,
  Trash2,
} from 'lucide-react';
import type { Chapter, PhotoAsset } from '../types/photobook';
import { AssetThumb } from './AssetThumb';
import { ResizeHandle } from './ResizeHandle';

type TrayFilter = 'all' | 'queued' | 'unused' | 'favorites' | 'hero' | 'issues';

export type PhotoScopeMode = 'auto' | 'section' | 'chapter' | 'all';

interface PhotoTrayProps {
  assets: PhotoAsset[];
  totalAlbumAssetCount?: number;
  chapterAssetCount?: number;
  sectionAssetCount?: number;
  activeChapterTitle?: string | null;
  activeSectionTitle?: string | null;
  scopeMode?: PhotoScopeMode;
  onChangeScopeMode?: (mode: PhotoScopeMode) => void;
  pages?: { id: string; label: string }[];
  chapters?: Chapter[];
  usedAssetIds: Set<string>;
  selectedIds: Set<string>;
  cutAssetIds?: Set<string>;
  clipboardCount?: number;
  clipboardMode?: 'cut' | 'copy' | null;
  heightPx: number;
  onResizeHeight: (deltaPx: number) => void;
  onResetHeight: () => void;
  onChangeSelection: (next: Set<string>) => void;
  onImportFiles: () => void;
  onImportFolder: () => void;
  onUpdateAsset: (assetId: string, patch: Partial<PhotoAsset>) => void;
  onDeleteAssets: (ids: string[]) => void;
  onPlaceAssetOnCurrentPage: (assetId: string) => void;
  onPlaceSelectedOnCurrentPage: () => void;
  onSendSelectedToPage?: (ids: string[], pageId: string | '__new__') => void;
  onAssignAssetsToScope?: (
    ids: string[],
    targetChapterId: string,
    targetSectionId: string | null,
    mode: 'move' | 'reuse'
  ) => void;
  onCutAssets?: (ids: string[]) => void;
  onCopyAssets?: (ids: string[]) => void;
  onPasteAssets?: () => void;
}

export function PhotoTray({
  assets,
  totalAlbumAssetCount,
  chapterAssetCount,
  sectionAssetCount,
  activeChapterTitle,
  activeSectionTitle,
  scopeMode = 'all',
  onChangeScopeMode,
  pages = [],
  chapters = [],
  usedAssetIds,
  selectedIds,
  cutAssetIds,
  clipboardCount = 0,
  clipboardMode = null,
  heightPx,
  onResizeHeight,
  onResetHeight,
  onChangeSelection,
  onImportFiles,
  onImportFolder,
  onUpdateAsset,
  onDeleteAssets,
  onPlaceAssetOnCurrentPage,
  onPlaceSelectedOnCurrentPage,
  onSendSelectedToPage,
  onAssignAssetsToScope,
  onCutAssets,
  onCopyAssets,
  onPasteAssets,
}: PhotoTrayProps) {
  const [expanded, setExpanded] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );
  const [filter, setFilter] = useState<TrayFilter>('all');
  const [sortBy, setSortBy] = useState<'date' | 'name' | 'sharpness'>('date');
  const [targetPage, setTargetPage] = useState<string>('');
  const [targetScope, setTargetScope] = useState<string>('');
  const stripRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const lastIdxRef = useRef<number | null>(null);

  const counts = useMemo(() => {
    let queued = 0;
    let unused = 0;
    let favorites = 0;
    let hero = 0;
    let issues = 0;
    for (const a of assets) {
      if (a.included) queued++;
      if (!usedAssetIds.has(a.id)) unused++;
      if (a.favorite) favorites++;
      if (a.isHero) hero++;
      if (a.qualityFlags.length > 0) issues++;
    }
    return { all: assets.length, queued, unused, favorites, hero, issues };
  }, [assets, usedAssetIds]);

  const filtered = useMemo(() => {
    let list = assets;
    if (filter === 'queued') list = assets.filter((a) => a.included);
    else if (filter === 'unused') list = assets.filter((a) => !usedAssetIds.has(a.id));
    else if (filter === 'favorites') list = assets.filter((a) => a.favorite);
    else if (filter === 'hero') list = assets.filter((a) => a.isHero);
    else if (filter === 'issues') list = assets.filter((a) => a.qualityFlags.length > 0);

    return [...list].sort((a, b) => {
      if (sortBy === 'sharpness') return (b.blurScore ?? 0) - (a.blurScore ?? 0);
      if (sortBy === 'name') return a.fileName.localeCompare(b.fileName, undefined, { numeric: true });
      return (a.captureTimestamp ?? 0) - (b.captureTimestamp ?? 0);
    });
  }, [assets, filter, sortBy, usedAssetIds]);

  const updateScrollButtons = useCallback(() => {
    const el = stripRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    updateScrollButtons();
    const el = stripRef.current;
    if (!el) return;
    const ro = new ResizeObserver(updateScrollButtons);
    ro.observe(el);
    return () => ro.disconnect();
  }, [expanded, filtered.length, updateScrollButtons]);

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const el = stripRef.current;
    if (!el) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && el.scrollWidth > el.clientWidth) {
      el.scrollLeft += e.deltaY;
      e.preventDefault();
      updateScrollButtons();
    }
  };

  const scrollByDirection = (dir: -1 | 1) => {
    const el = stripRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(260, el.clientWidth * 0.65), behavior: 'smooth' });
  };

  const toggleSelect = (idx: number, assetId: string, shiftKey: boolean) => {
    const next = new Set(selectedIds);
    if (shiftKey && lastIdxRef.current !== null) {
      const start = Math.min(lastIdxRef.current, idx);
      const end = Math.max(lastIdxRef.current, idx);
      for (let i = start; i <= end; i++) next.add(filtered[i].id);
    } else if (next.has(assetId)) {
      next.delete(assetId);
    } else {
      next.add(assetId);
    }
    lastIdxRef.current = idx;
    onChangeSelection(next);
  };

  const assignTargets = useMemo(() => {
    const opts: { value: string; label: string; chapterId: string; sectionId: string | null }[] = [];
    for (const ch of chapters) {
      opts.push({ value: `ch:${ch.id}`, label: ch.title, chapterId: ch.id, sectionId: null });
      for (const sec of ch.sections ?? []) {
        opts.push({
          value: `sec:${ch.id}:${sec.id}`,
          label: `${ch.title} › ${sec.title}`,
          chapterId: ch.id,
          sectionId: sec.id,
        });
      }
    }
    return opts;
  }, [chapters]);

  const thumbH = Math.max(58, Math.min(230, heightPx - 28));

  return (
    <section aria-label="Photo Tray" data-tour="photo-tray" className="w-full shrink-0 bg-white">
      <ResizeHandle
        direction="horizontal"
        onDelta={(d) => onResizeHeight(-d)}
        onReset={onResetHeight}
        ariaLabel="Resize Photo Tray height"
      />
      {/* Tray toolbar */}
      <div className="flex min-h-10 min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-3 py-1.5 sm:px-4">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1.5">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            className="btn-press inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[12px] font-semibold text-[#111315]"
          >
            {expanded ? <ChevronDown className="h-3.5 w-3.5 text-[#4B525C]" /> : <ChevronUp className="h-3.5 w-3.5 text-[#4B525C]" />}
            Filmstrip
          </button>

          {onChangeScopeMode && (activeChapterTitle || activeSectionTitle) && (
            <div
              role="group"
              aria-label="Photo tray scope"
              className="flex min-w-0 flex-wrap items-center gap-0.5 rounded-md border border-[#E2E5EA] bg-[#F7F8FA] p-0.5"
            >
              {activeSectionTitle && (
                <button
                  type="button"
                  onClick={() => onChangeScopeMode('section')}
                  title={`Show only photos in section "${activeSectionTitle}"`}
                  className={`btn-press max-w-[160px] truncate whitespace-nowrap rounded px-2 py-0.5 text-[11px] font-medium tabular-nums ${
                    scopeMode === 'section'
                      ? 'bg-[#1D4ED8] text-white'
                      : 'text-[#4B525C] hover:text-[#111315]'
                  }`}
                >
                  {activeSectionTitle}{' '}
                  <span className="font-mono text-[10px] opacity-75">{sectionAssetCount ?? 0}</span>
                </button>
              )}
              {activeChapterTitle && (
                <button
                  type="button"
                  onClick={() => onChangeScopeMode('chapter')}
                  title={`Show only photos in chapter "${activeChapterTitle}"`}
                  className={`btn-press max-w-[160px] truncate whitespace-nowrap rounded px-2 py-0.5 text-[11px] font-medium tabular-nums ${
                    scopeMode === 'chapter'
                      ? 'bg-[#1D4ED8] text-white'
                      : 'text-[#4B525C] hover:text-[#111315]'
                  }`}
                >
                  {activeChapterTitle}{' '}
                  <span className="font-mono text-[10px] opacity-75">{chapterAssetCount ?? 0}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onChangeScopeMode('all')}
                title="Show all imported photos in album"
                className={`btn-press whitespace-nowrap rounded px-2 py-0.5 text-[11px] font-medium tabular-nums ${
                  scopeMode === 'all'
                    ? 'bg-[#111315] text-white'
                    : 'text-[#4B525C] hover:text-[#111315]'
                }`}
              >
                All Photos{' '}
                <span className="font-mono text-[10px] opacity-75">{totalAlbumAssetCount ?? assets.length}</span>
              </button>
            </div>
          )}

          <div
            role="group"
            aria-label="Filter filmstrip photos"
            className="flex flex-wrap items-center gap-0.5 rounded-md bg-[#F1F2F5] p-0.5"
          >
            {(
              [
                ['all', 'All'],
                ['queued', 'Queued'],
                ['unused', 'Unplaced'],
                ['favorites', 'Favorites'],
                ['hero', 'Hero'],
                ['issues', 'Flags'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setFilter(id);
                  if (!expanded) setExpanded(true);
                }}
                aria-pressed={filter === id}
                className={`btn-press whitespace-nowrap rounded px-2 py-0.5 text-[11px] font-medium tabular-nums ${
                  filter === id ? 'bg-white text-[#111315] shadow-xs' : 'text-[#4B525C] hover:text-[#111315]'
                }`}
              >
                {label} <span className="font-mono text-[10px] opacity-65">{counts[id]}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={() => {
              if (selectedIds.size >= filtered.length) {
                onChangeSelection(new Set());
              } else {
                onChangeSelection(new Set(filtered.map((a) => a.id)));
              }
            }}
            className="btn-press whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-medium text-[#4B525C] hover:bg-[#F1F2F5] hover:text-[#111315] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {filtered.length > 0 && selectedIds.size >= filtered.length ? 'Deselect' : 'Select all'}
          </button>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'date' | 'name' | 'sharpness')}
            aria-label="Sort photos"
            className="rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-2 py-1 text-[11px] text-[#4B525C]"
          >
            <option value="date">Date</option>
            <option value="name">Name</option>
            <option value="sharpness">Sharpness</option>
          </select>

          <button
            type="button"
            onClick={onImportFiles}
            className="btn-press inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-[#E2E5EA] px-2.5 py-1 text-[11px] font-medium text-[#111315] hover:bg-[#F1F2F5]"
          >
            <ImagePlus className="h-3 w-3" strokeWidth={1.75} />
            Import
          </button>
          <button
            type="button"
            onClick={onImportFolder}
            className="btn-press hidden items-center gap-1 whitespace-nowrap rounded-md border border-[#E2E5EA] px-2.5 py-1 text-[11px] font-medium text-[#111315] hover:bg-[#F1F2F5] sm:inline-flex"
          >
            <FolderUp className="h-3 w-3" strokeWidth={1.75} />
            Folder
          </button>
        </div>
      </div>

      {/* Contextual selection & clipboard actions */}
      {(selectedIds.size > 0 || (onPasteAssets && clipboardCount > 0)) && (
        <div
          role="region"
          aria-label="Selected photo actions"
          className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-[#DBEAFE] bg-[#EFF6FF] px-3 py-1.5 sm:px-4"
        >
          <div className="flex items-center gap-2 text-[11px] font-medium text-[#1E3A8A] tabular-nums">
            {selectedIds.size > 0 ? (
              <>
                <span>{selectedIds.size} selected</span>
                <button
                  type="button"
                  onClick={() => onChangeSelection(new Set())}
                  className="btn-press rounded px-1.5 py-0.5 text-[11px] font-medium text-[#1D4ED8] hover:bg-[#DBEAFE]"
                >
                  Clear
                </button>
              </>
            ) : (
              <span>
                {clipboardCount} photo{clipboardCount === 1 ? '' : 's'}{' '}
                {clipboardMode === 'cut' ? 'cut' : 'copied'}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {selectedIds.size > 0 && onCutAssets && (
              <button
                type="button"
                onClick={() => onCutAssets(Array.from(selectedIds))}
                title="Cut selected photos (Ctrl+X)"
                aria-label="Cut selected photos"
                className="btn-press inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-[#BFDBFE] bg-white px-2 py-1 text-[11px] font-medium text-[#111315] hover:bg-[#F8FAFC]"
              >
                <Scissors className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                Cut
              </button>
            )}
            {selectedIds.size > 0 && onCopyAssets && (
              <button
                type="button"
                onClick={() => onCopyAssets(Array.from(selectedIds))}
                title="Copy selected photos (Ctrl+C)"
                aria-label="Copy selected photos"
                className="btn-press inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-[#BFDBFE] bg-white px-2 py-1 text-[11px] font-medium text-[#111315] hover:bg-[#F8FAFC]"
              >
                <Copy className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                Copy
              </button>
            )}
            {onPasteAssets && clipboardCount > 0 && (
              <button
                type="button"
                onClick={onPasteAssets}
                title={`Paste ${clipboardCount} ${clipboardMode === 'cut' ? 'cut' : 'copied'} photo(s) here (Ctrl+V)`}
                className="btn-press inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-[#1D4ED8] bg-[#1D4ED8] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#1E40AF] tabular-nums"
              >
                <ClipboardPaste className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                Paste {clipboardCount}
              </button>
            )}
            {selectedIds.size > 0 && onAssignAssetsToScope && assignTargets.length > 0 && (
              <select
                value={targetScope}
                onChange={(e) => {
                  const val = e.target.value;
                  setTargetScope('');
                  const opt = assignTargets.find((o) => o.value === val);
                  if (opt) onAssignAssetsToScope(Array.from(selectedIds), opt.chapterId, opt.sectionId, 'move');
                }}
                aria-label="Move selected photos to chapter or section"
                className="max-w-[160px] rounded-md border border-[#BFDBFE] bg-white px-2 py-1 text-[11px] text-[#111315]"
              >
                <option value="">Move to...</option>
                {assignTargets.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            )}
            {selectedIds.size > 0 && onSendSelectedToPage && (
              <select
                value={targetPage}
                onChange={(e) => {
                  const val = e.target.value;
                  setTargetPage('');
                  if (val) onSendSelectedToPage(Array.from(selectedIds), val);
                }}
                aria-label="Send selected photos to page"
                className="max-w-[130px] rounded-md border border-[#BFDBFE] bg-white px-2 py-1 text-[11px] text-[#111315]"
              >
                <option value="">To page...</option>
                {pages.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
                <option value="__new__">+ New page</option>
              </select>
            )}
            {selectedIds.size > 0 && (
              <>
                <button
                  type="button"
                  onClick={onPlaceSelectedOnCurrentPage}
                  className="btn-press inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-md bg-[#111315] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#252930] tabular-nums"
                >
                  <Plus className="h-3 w-3 shrink-0" strokeWidth={2} />
                  Place {selectedIds.size}
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteAssets(Array.from(selectedIds))}
                  title="Remove selected photos from album"
                  className="btn-press inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-md border border-[#FECDCA] bg-white px-2 py-1 text-[11px] font-medium text-[#B42318] hover:bg-[#FEF3F2]"
                >
                  <Trash2 className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                  Remove
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Scrollable Horizontal Filmstrip */}
      {expanded && (
        <div className="relative w-full min-w-0 border-t border-[#E2E5EA] bg-[#F7F8FA]">
          {canScrollLeft && (
            <button
              type="button"
              onClick={() => scrollByDirection(-1)}
              aria-label="Scroll photos left"
              className="btn-press absolute bottom-2 left-1.5 top-2 z-20 flex w-7 items-center justify-center rounded-md border border-[#E2E5EA] bg-white/95 text-[#111315] shadow-sm hover:bg-white"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
          )}

          {canScrollRight && (
            <button
              type="button"
              onClick={() => scrollByDirection(1)}
              aria-label="Scroll photos right"
              className="btn-press absolute bottom-2 right-1.5 top-2 z-20 flex w-7 items-center justify-center rounded-md border border-[#E2E5EA] bg-white/95 text-[#111315] shadow-sm hover:bg-white"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          )}

          <div
            ref={stripRef}
            onWheel={handleWheel}
            onScroll={updateScrollButtons}
            className="tray-scroll flex w-full min-w-0 flex-nowrap items-center gap-2.5 overflow-x-auto overflow-y-hidden px-4 py-2.5 pr-10"
            style={{ height: heightPx }}
          >
            {filtered.length === 0 ? (
              <p className="whitespace-nowrap text-xs text-[#666E7A]">
                {assets.length === 0
                  ? 'Import photos or folders to populate the filmstrip.'
                  : 'No photos match this filter.'}
              </p>
            ) : (
              filtered.map((a, idx) => {
                const isUsed = usedAssetIds.has(a.id);
                const isSelected = selectedIds.has(a.id);
                const isCut = cutAssetIds?.has(a.id) ?? false;
                const hasWarn = a.qualityFlags.length > 0;
                return (
                  <div
                    key={a.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData('application/x-folio-asset', a.id);
                      e.dataTransfer.effectAllowed = 'copy';
                    }}
                    className={`group relative shrink-0 overflow-hidden rounded-[3px] bg-white transition-all ${
                      isCut ? 'opacity-50 ring-2 ring-dashed ring-[#B54708]' : ''
                    } ${
                      !isCut && isSelected
                        ? 'ring-2 ring-[#1D4ED8] ring-offset-1 ring-offset-[#F7F8FA]'
                        : !isCut && isUsed
                          ? 'ring-1 ring-[#D5D9E0]'
                          : !isCut
                            ? 'ring-1 ring-[#94A3B8]'
                            : ''
                    }`}
                    style={{
                      height: thumbH,
                      width: Math.max(66, Math.min(260, thumbH * Math.max(0.7, Math.min(1.65, a.aspectRatio)))),
                    }}
                  >
                    <button
                      type="button"
                      onClick={(e) => toggleSelect(idx, a.id, e.shiftKey)}
                      onDoubleClick={() => onPlaceAssetOnCurrentPage(a.id)}
                      aria-pressed={isSelected}
                      aria-label={`${a.fileName} (${isUsed ? 'placed' : 'unplaced'}). Click to select or double-click to place on page.`}
                      title={`${a.fileName} · Click to select, drag to page, double-click to place`}
                      className="block h-full w-full cursor-grab active:cursor-grabbing"
                    >
                      <AssetThumb asset={a} fit="cover" className="pointer-events-none h-full w-full" />
                    </button>

                    {/* Top hover quick actions (siblings to button, never nested) */}
                    <div
                      className={`absolute inset-x-0 top-0 flex items-center justify-between bg-gradient-to-b from-black/60 to-transparent p-1 transition-opacity ${
                        isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`flex h-4 w-4 items-center justify-center rounded-[2px] text-white ${
                          isSelected ? 'bg-[#1D4ED8]' : 'bg-white/30'
                        }`}
                      >
                        <Check className="h-2.5 w-2.5" strokeWidth={2.5} />
                      </span>
                      <div className="flex gap-0.5">
                        <button
                          type="button"
                          onClick={() => onUpdateAsset(a.id, { favorite: !a.favorite })}
                          aria-label={a.favorite ? `Unmark ${a.fileName} favorite` : `Mark ${a.fileName} favorite`}
                          title="Favorite"
                          className="flex h-5 w-5 items-center justify-center rounded-[2px] bg-black/50 text-white hover:bg-black/75"
                        >
                          <Heart className={`h-2.5 w-2.5 ${a.favorite ? 'fill-[#F43F5E] text-[#F43F5E]' : ''}`} />
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdateAsset(a.id, { isHero: !a.isHero, importance: !a.isHero ? 4 : 1 })}
                          aria-label={a.isHero ? `Unmark ${a.fileName} hero` : `Mark ${a.fileName} hero`}
                          title="Hero shot"
                          className="flex h-5 w-5 items-center justify-center rounded-[2px] bg-black/50 text-white hover:bg-black/75"
                        >
                          <Star className={`h-2.5 w-2.5 ${a.isHero ? 'fill-[#60A5FA] text-[#60A5FA]' : ''}`} />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteAssets([a.id])}
                          aria-label={`Remove ${a.fileName}`}
                          title="Remove from album"
                          className="flex h-5 w-5 items-center justify-center rounded-[2px] bg-black/50 text-white hover:bg-[#B42318]"
                        >
                          <Trash2 className="h-2.5 w-2.5" />
                        </button>
                      </div>
                    </div>

                    {/* Subtle measured bottom scrim label */}
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/75 to-transparent px-1.5 py-0.5 text-[9px] font-medium text-white">
                      <span className="truncate">
                        {hasWarn ? (
                          <span className="inline-flex items-center gap-0.5 text-[#FDE68A]">
                            <AlertTriangle className="h-2.5 w-2.5" />
                            {a.qualityFlags[0].replace('-', ' ')}
                          </span>
                        ) : a.isHero ? (
                          'Hero'
                        ) : isUsed ? (
                          'Placed'
                        ) : (
                          'Unplaced'
                        )}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </section>
  );
}
