import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  AlignCenter,
  AlignLeft,
  AlignRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Crop,
  Lock,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Shuffle,
  Star,
  Trash2,
  Type,
  Unlock,
} from 'lucide-react';
import type {
  AlbumPage,
  AlbumSettings,
  BorderLineStyle,
  Chapter,
  ChapterSection,
  DividerTemplateId,
  PageElement,
  PageFrameConfig,
  PageFrameStyle,
  PageTextBandConfig,
  PhotoAsset,
  PhotoFramePresetId,
} from '../types/photobook';
import { computeElementEffectivePpi } from '../engine/pdfExport';
import {
  getAllAvailableFontNames,
  loadGoogleFont,
  subscribeFontChanges,
} from '../engine/fontManager';
import { FontPickerModal } from './FontPicker';
import {
  DIVIDER_TEMPLATES,
  PAGE_BACKGROUND_SWATCHES,
  PAGE_FRAME_PRESETS,
  PHOTO_FRAME_PRESETS,
  VARIETY_STYLE_POOLS,
  getLayoutDensityPreset,
  getPhotoFramePreset,
  type VarietyStylePoolId,
} from '../engine/themes';
import {
  getCropZoomFactor,
  getDefaultCoverCrop,
  getFocalPointFromCrop,
  setCropZoom,
  setFocalPointCrop,
} from '../engine/cropMath';
import { snugBoxToImageAspect } from '../engine/inspiredTemplates';
import { AssetThumb } from './AssetThumb';

interface InspectorPanelProps {
  settings: AlbumSettings;
  allPages: AlbumPage[];
  allChapters: Chapter[];
  activePage: AlbumPage | null;
  activePageIndex: number;
  activeChapter: Chapter | null;
  selectedElement: PageElement | null;
  selectedAsset: PhotoAsset | null;
  allAssets: PhotoAsset[];
  widthPx: number;
  onUpdateElement: (pageId: string, elId: string, patch: Partial<PageElement>, commit?: boolean) => void;
  onDeleteElement: (pageId: string, elId: string) => void;
  onMoveElementToPage: (fromPageId: string, elId: string, toPageId: string | '__new__') => void;
  onUpdatePage: (pageId: string, patch: Partial<AlbumPage>) => void;
  onRegeneratePage: (pageId: string, templateId?: string) => void;
  onAddTextElement: (pageId: string) => void;
  onAddPageToChapter: (chapterId: string) => void;
  onMovePage: (pageId: string, dir: -1 | 1) => void;
  onDeletePage: (pageId: string) => void;
  onDuplicatePage: (pageId: string) => void;
  onUpdateChapter: (chapterId: string, patch: Partial<Chapter>) => void;
  onRegenerateChapter: (chapterId: string) => void;
  onUpdateSection?: (chapterId: string, sectionId: string, patch: Partial<ChapterSection>) => void;
  onAddPageToSection?: (chapterId: string, sectionId: string) => void;
  onMoveSectionToChapter?: (fromChapterId: string, sectionId: string, toChapterId: string) => void;
  onUpdateAsset: (assetId: string, patch: Partial<PhotoAsset>) => void;
  onRotateAsset?: (assetId: string, deltaDeg: -90 | 90, pageId?: string) => void;
  croppingElementId?: string | null;
  onSetCroppingElementId?: (elId: string | null) => void;
  selectedPageCount?: number;
  onAutoAdjustScope?: (scope: 'page' | 'selected' | 'chapter' | 'section' | 'album' | 'rebuild') => void;
  onApplyFrameToPage?: (pageId: string, style: PageElement['style']) => void;
  onApplyFrameToAllPhotos?: (style: PageElement['style']) => void;
  onApplyPageFrameToAll?: (frame: PageFrameConfig | null) => void;
  onTogglePageFullBleed?: (pageId: string, fullBleed: boolean, gapMm?: number) => void;
  onUpdateFullBleedBorder?: (gapMm: number, outerBorder: boolean, color: string) => void;
  onAdjustPagePhotoCount?: (pageId: string, targetCount: number) => void;
  onApplyDividerTemplate?: (pageId: string, templateId: DividerTemplateId) => void;
  onApplyDividerTemplateToAll?: (templateId: DividerTemplateId) => void;
  onToggleDividerRule?: (pageId: string, showRule: boolean) => void;
  onUpdatePageTextBand?: (pageId: string, textBand: PageTextBandConfig) => void;
  onMixVarietyLayouts?: (scope: 'album' | 'chapter', poolId: VarietyStylePoolId) => void;
  onNotify?: (kind: 'success' | 'error' | 'info', msg: string, detail?: string) => void;
}

const TEMPLATE_OPTIONS = [
  { id: 'auto', label: 'Adaptive' },
  { id: 'portrait-stack', label: 'Portrait+stack' },
  { id: 'grid-v', label: 'Split V' },
  { id: 'grid-h', label: 'Split H' },
  { id: 'hero-left', label: 'Hero left' },
  { id: 'hero-top', label: 'Hero top' },
  { id: 'rows', label: 'Rows' },
  { id: 'columns', label: 'Columns' },
  { id: 'editorial-title-frame', label: 'Title + Photo' },
  { id: 'polaroid-scatter', label: 'Polaroid' },
  { id: 'taped-gallery', label: 'Taped' },
  { id: 'photostrip', label: 'Photostrip' },
  { id: 'stamp-grid', label: 'Stamps' },
  { id: 'circle-collage', label: 'Circle Grid' },
  { id: 'magazine-title-slot', label: 'Magazine' },
];

function TemplateGlyph({ id, active }: { id: string; active: boolean }) {
  const block = active ? 'bg-[#1D4ED8]/75' : 'bg-[#9CA3AF]/65';
  const blockMuted = active ? 'bg-[#1D4ED8]/40' : 'bg-[#9CA3AF]/38';
  const wrap = 'grid h-5 w-7 shrink-0 gap-[1.5px] rounded-[2px] border border-black/10 bg-white p-[2px]';

  if (id === 'grid-v') {
    return (
      <span className={`${wrap} grid-cols-2`} aria-hidden="true">
        <span className={block} />
        <span className={blockMuted} />
      </span>
    );
  }
  if (id === 'grid-h') {
    return (
      <span className={`${wrap} grid-rows-2`} aria-hidden="true">
        <span className={block} />
        <span className={blockMuted} />
      </span>
    );
  }
  if (id === 'hero-left') {
    return (
      <span className={`${wrap} grid-cols-[1.4fr_1fr]`} aria-hidden="true">
        <span className={block} />
        <span className="grid grid-rows-2 gap-[1.5px]">
          <span className={blockMuted} />
          <span className={blockMuted} />
        </span>
      </span>
    );
  }
  if (id === 'portrait-stack') {
    return (
      <span className={`${wrap} grid-cols-[0.85fr_1.45fr]`} aria-hidden="true">
        <span className={block} />
        <span className="grid grid-rows-2 gap-[1.5px]">
          <span className={blockMuted} />
          <span className={blockMuted} />
        </span>
      </span>
    );
  }
  if (id === 'hero-top') {
    return (
      <span className={`${wrap} grid-rows-[1.35fr_1fr]`} aria-hidden="true">
        <span className={block} />
        <span className="grid grid-cols-2 gap-[1.5px]">
          <span className={blockMuted} />
          <span className={blockMuted} />
        </span>
      </span>
    );
  }
  if (id === 'rows') {
    return (
      <span className={`${wrap} grid-rows-3`} aria-hidden="true">
        <span className={block} />
        <span className={blockMuted} />
        <span className={block} />
      </span>
    );
  }
  if (id === 'columns') {
    return (
      <span className={`${wrap} grid-cols-3`} aria-hidden="true">
        <span className={block} />
        <span className={blockMuted} />
        <span className={block} />
      </span>
    );
  }
  if (id === 'editorial-title-frame') {
    return (
      <span className={`${wrap} grid-rows-[0.45fr_1.4fr_0.45fr]`} aria-hidden="true">
        <span className="mx-1 rounded-[1px] bg-[#111315]/35" />
        <span className={block} />
        <span className="mx-1.5 rounded-[1px] bg-[#111315]/20" />
      </span>
    );
  }
  if (id === 'polaroid-scatter') {
    return (
      <span className="relative flex h-5 w-7 shrink-0 items-center justify-center overflow-hidden rounded-[2px] border border-black/10 bg-[#EDE6DC]" aria-hidden="true">
        <span className="absolute left-[3px] top-[3px] h-[11px] w-[10px] -rotate-6 border border-white bg-[#78716C]/70" />
        <span className="absolute bottom-[2px] right-[3px] h-[11px] w-[10px] rotate-6 border border-white bg-[#1D4ED8]/60" />
      </span>
    );
  }
  if (id === 'taped-gallery') {
    return (
      <span className="relative grid h-5 w-7 shrink-0 grid-cols-2 gap-[2px] rounded-[2px] border border-black/10 bg-[#1D3F73]/15 p-[2.5px]" aria-hidden="true">
        <span className="relative border border-white bg-[#475569]/70">
          <span className="absolute -top-[1.5px] left-1/2 h-[2px] w-[5px] -translate-x-1/2 bg-[#93C5FD]" />
        </span>
        <span className="relative border border-white bg-[#1D4ED8]/55">
          <span className="absolute -top-[1.5px] left-1/2 h-[2px] w-[5px] -translate-x-1/2 bg-[#93C5FD]" />
        </span>
      </span>
    );
  }
  if (id === 'photostrip') {
    return (
      <span className={`${wrap} grid-cols-[0.6fr_1.4fr]`} aria-hidden="true">
        <span className="grid grid-rows-3 gap-[1px]">
          <span className={block} />
          <span className={blockMuted} />
          <span className={block} />
        </span>
        <span className={blockMuted} />
      </span>
    );
  }
  if (id === 'stamp-grid') {
    return (
      <span className="grid h-5 w-7 shrink-0 grid-cols-2 gap-[2px] rounded-[2px] border border-black/10 bg-[#8C2D1F]/80 p-[2.5px]" aria-hidden="true">
        <span className="border border-dashed border-[#FAF3E0] bg-[#FAF3E0]/55" />
        <span className="border border-dashed border-[#FAF3E0] bg-[#FAF3E0]/85" />
      </span>
    );
  }
  if (id === 'circle-collage') {
    return (
      <span className="relative grid h-5 w-7 shrink-0 grid-cols-2 grid-rows-2 gap-[1px] rounded-[2px] border border-black/10 bg-white p-[1.5px]" aria-hidden="true">
        <span className={block} />
        <span className={blockMuted} />
        <span className={blockMuted} />
        <span className={block} />
        <span className="absolute left-1/2 top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-black/15 bg-white" />
      </span>
    );
  }
  if (id === 'magazine-title-slot') {
    return (
      <span className={`${wrap} grid-rows-[0.8fr_1.2fr]`} aria-hidden="true">
        <span className="grid grid-cols-[1.2fr_0.8fr] gap-[1.5px]">
          <span className={block} />
          <span className={blockMuted} />
        </span>
        <span className="grid grid-cols-[0.7fr_1.3fr] gap-[1.5px]">
          <span className="rounded-[1px] bg-[#111315]/30" />
          <span className={blockMuted} />
        </span>
      </span>
    );
  }
  return (
    <span className={`${wrap} grid-cols-[1fr_1.2fr]`} aria-hidden="true">
      <span className="grid grid-rows-[1.4fr_1fr] gap-[1.5px]">
        <span className={block} />
        <span className={blockMuted} />
      </span>
      <span className="grid grid-rows-[1fr_1.4fr] gap-[1.5px]">
        <span className={blockMuted} />
        <span className={block} />
      </span>
    </span>
  );
}

export function InspectorPanel({
  settings,
  allPages,
  allChapters,
  activePage,
  activePageIndex,
  activeChapter,
  selectedElement,
  selectedAsset,
  allAssets,
  widthPx,
  onUpdateElement,
  onDeleteElement,
  onMoveElementToPage,
  onUpdatePage,
  onRegeneratePage,
  onAddTextElement,
  onAddPageToChapter,
  onMovePage,
  onDeletePage,
  onDuplicatePage,
  onUpdateChapter,
  onRegenerateChapter,
  onUpdateSection,
  onAddPageToSection,
  onMoveSectionToChapter,
  onUpdateAsset,
  onRotateAsset,
  croppingElementId = null,
  onSetCroppingElementId,
  selectedPageCount = 0,
  onAutoAdjustScope,
  onApplyFrameToPage,
  onApplyFrameToAllPhotos,
  onApplyPageFrameToAll,
  onTogglePageFullBleed,
  onUpdateFullBleedBorder,
  onAdjustPagePhotoCount,
  onApplyDividerTemplate,
  onApplyDividerTemplateToAll,
  onToggleDividerRule,
  onUpdatePageTextBand,
  onMixVarietyLayouts,
  onNotify,
}: InspectorPanelProps) {
  const [availableFonts, setAvailableFonts] = useState<string[]>(() => getAllAvailableFontNames());
  const [showFontPicker, setShowFontPicker] = useState(false);
  const [showAutoMenu, setShowAutoMenu] = useState(false);
  const [varietyPool, setVarietyPool] = useState<VarietyStylePoolId>('all');

  const activePhotoCount = activePage
    ? activePage.elements.filter((e) => e.type === 'photo' && e.assetId).length
    : 0;
  const activeLockedPhotoCount = activePage
    ? activePage.elements.filter((e) => e.type === 'photo' && e.assetId && e.locked).length
    : 0;
  const minPagePhotoCount = Math.max(1, activeLockedPhotoCount);
  const followingAvailablePhotos = activePage
    ? allPages
        .slice(activePageIndex + 1)
        .reduce(
          (sum, p) =>
            p.kind === 'content' && !p.locked
              ? sum + p.elements.filter((e) => e.type === 'photo' && e.assetId && !e.locked).length
              : sum,
          0
        )
    : 0;
  const maxPagePhotoCount = activePhotoCount + followingAvailablePhotos;
  const [photoCountDraft, setPhotoCountDraft] = useState<string>(String(activePhotoCount));

  useEffect(() => {
    setPhotoCountDraft(String(activePhotoCount));
  }, [activePage?.id, activePhotoCount]);

  const commitPhotoCountDraft = (raw: string) => {
    if (!activePage || !onAdjustPagePhotoCount) return;
    const parsed = parseInt(raw.trim(), 10);
    if (!Number.isFinite(parsed)) {
      setPhotoCountDraft(String(activePhotoCount));
      return;
    }
    const next = Math.max(0, parsed);
    if (next === activePhotoCount) {
      setPhotoCountDraft(String(activePhotoCount));
      return;
    }
    onAdjustPagePhotoCount(activePage.id, next);
  };

  useEffect(() => {
    return subscribeFontChanges(() => setAvailableFonts(getAllAvailableFontNames()));
  }, []);

  useEffect(() => {
    if (!showAutoMenu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowAutoMenu(false);
    };
    const onClick = () => setShowAutoMenu(false);
    window.addEventListener('keydown', onKey);
    window.addEventListener('click', onClick);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('click', onClick);
    };
  }, [showAutoMenu]);

  if (!activePage) {
    return (
      <aside
        className="flex h-full w-full shrink-0 flex-col bg-white p-5 md:w-[var(--inspector-w)]"
        style={{ '--inspector-w': `${widthPx}px` } as React.CSSProperties}
      >
        <h2 className="text-[12px] font-semibold text-[#111315]">Inspector</h2>
        <p className="mt-2 text-[12px] leading-relaxed text-[#666E7A]">
          Select a page or element to edit geometry, print resolution, layout templates, and chapter typography.
        </p>
      </aside>
    );
  }

  const ppi = selectedElement ? computeElementEffectivePpi(selectedElement, selectedAsset ?? undefined) : null;
  const lowPpi = ppi !== null && ppi < settings.warnPpi;

  return (
    <aside
      aria-label="Inspector"
      className="thin-scroll flex h-full w-full shrink-0 flex-col overflow-y-auto bg-white md:w-[var(--inspector-w)]"
      style={{ '--inspector-w': `${widthPx}px` } as React.CSSProperties}
    >
      {selectedElement ? (
        <div className="divide-y divide-[#E2E5EA]">
          <div className="flex items-center justify-between px-4 py-3">
            <span className="text-[12px] font-semibold text-[#111315]">
              {selectedElement.type === 'photo'
                ? 'Photograph'
                : selectedElement.type === 'text'
                  ? 'Text block'
                  : 'Divider rule'}
            </span>
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() =>
                  onUpdateElement(activePage.id, selectedElement.id, { locked: !selectedElement.locked }, true)
                }
                aria-label={selectedElement.locked ? 'Unlock element' : 'Lock element'}
                title={selectedElement.locked ? 'Unlock element' : 'Lock element against regeneration'}
                className={`btn-press rounded-md p-1.5 ${
                  selectedElement.locked ? 'bg-[#111315] text-white' : 'text-[#4B525C] hover:bg-[#F1F2F5]'
                }`}
              >
                {selectedElement.locked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => onDeleteElement(activePage.id, selectedElement.id)}
                aria-label="Remove element from page"
                title="Remove from page"
                className="btn-press rounded-md p-1.5 text-[#4B525C] hover:bg-[#FEF3F2] hover:text-[#B42318]"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Geometry */}
          <div className="space-y-3.5 p-4">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-[#4B525C]">Geometry (mm)</span>
              {ppi !== null && (
                <span
                  className={`inline-flex items-center gap-1 font-mono text-[11px] font-medium tabular-nums ${
                    lowPpi ? 'text-[#B54708]' : 'text-[#067647]'
                  }`}
                >
                  {lowPpi ? (
                    <AlertTriangle className="h-3 w-3" strokeWidth={2} />
                  ) : (
                    <CheckCircle2 className="h-3 w-3" strokeWidth={2} />
                  )}
                  {Math.round(ppi)} PPI
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ['xMm', 'X'],
                  ['yMm', 'Y'],
                  ['widthMm', 'W'],
                  ['heightMm', 'H'],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="flex items-center gap-2 rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-2.5 py-1.5 focus-within:border-[#1D4ED8] focus-within:bg-white"
                >
                  <span className="w-3 font-mono text-[10px] font-medium text-[#666E7A]">{label}</span>
                  <input
                    type="number"
                    step={0.5}
                    disabled={selectedElement.locked || activePage.locked}
                    value={Number(selectedElement[key].toFixed(1))}
                    onChange={(e) =>
                      onUpdateElement(
                        activePage.id,
                        selectedElement.id,
                        { [key]: Number(e.target.value) || 0 },
                        true
                      )
                    }
                    className="w-full bg-transparent font-mono text-[12px] text-[#111315] tabular-nums outline-none"
                  />
                </label>
              ))}
            </div>
            <label className="block">
              <div className="flex items-center justify-between text-[11px] text-[#4B525C]">
                <span>Tilt</span>
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[#111315] tabular-nums">{selectedElement.rotationDeg}°</span>
                  {selectedElement.rotationDeg !== 0 && !selectedElement.locked && !activePage.locked && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateElement(activePage.id, selectedElement.id, { rotationDeg: 0 }, true)
                      }
                      title="Reset tilt to 0°"
                      className="btn-press rounded px-1 text-[10px] font-medium text-[#1D4ED8] hover:bg-[#EFF6FF]"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>
              <input
                type="range"
                min={-15}
                max={15}
                step={0.5}
                disabled={selectedElement.locked || activePage.locked}
                value={selectedElement.rotationDeg}
                onChange={(e) =>
                  onUpdateElement(activePage.id, selectedElement.id, { rotationDeg: Number(e.target.value) }, true)
                }
                className="mt-1.5 w-full accent-[#111315]"
              />
            </label>
            <label className="block">
              <div className="flex justify-between text-[11px] text-[#4B525C]">
                <span>Opacity</span>
                <span className="font-mono text-[#111315] tabular-nums">
                  {Math.round((selectedElement.style.opacity ?? 1) * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={selectedElement.style.opacity ?? 1}
                onChange={(e) =>
                  onUpdateElement(
                    activePage.id,
                    selectedElement.id,
                    { style: { ...selectedElement.style, opacity: Number(e.target.value) } },
                    true
                  )
                }
                className="mt-1.5 w-full accent-[#111315]"
              />
            </label>
          </div>

          {/* Photo controls */}
          {selectedElement.type === 'photo' && selectedAsset && (
            <div className="space-y-3.5 p-4">
              <div className="flex items-baseline justify-between gap-2 text-[11px]">
                <span className="truncate font-medium text-[#111315]" title={selectedAsset.fileName}>
                  {selectedAsset.fileName}
                </span>
                <span className="shrink-0 font-mono text-[#666E7A] tabular-nums">
                  {selectedAsset.orientedWidthPx}×{selectedAsset.orientedHeightPx}
                </span>
              </div>

              {/* 90° Rotate left/right (non-destructive, auto-adjusts page) */}
              {onRotateAsset && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-[#4B525C]">
                    <span>Rotate image</span>
                    <span className="font-mono text-[#111315] tabular-nums">
                      {selectedAsset.userRotationDeg ?? 0}°
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      disabled={activePage.locked || selectedElement.locked}
                      onClick={() => onRotateAsset(selectedAsset.id, -90, activePage.id)}
                      aria-label="Rotate image 90 degrees left"
                      title="Rotate 90° left and auto-adjust page"
                      className="btn-press inline-flex items-center justify-center gap-1.5 rounded-md border border-[#E2E5EA] bg-[#F7F8FA] py-1.5 text-[11px] font-medium text-[#111315] hover:border-[#CBD0D8] hover:bg-white disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
                      90° Left
                    </button>
                    <button
                      type="button"
                      disabled={activePage.locked || selectedElement.locked}
                      onClick={() => onRotateAsset(selectedAsset.id, 90, activePage.id)}
                      aria-label="Rotate image 90 degrees right"
                      title="Rotate 90° right and auto-adjust page"
                      className="btn-press inline-flex items-center justify-center gap-1.5 rounded-md border border-[#E2E5EA] bg-[#F7F8FA] py-1.5 text-[11px] font-medium text-[#111315] hover:border-[#CBD0D8] hover:bg-white disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <RotateCw className="h-3.5 w-3.5" strokeWidth={1.75} />
                      90° Right
                    </button>
                  </div>
                </div>
              )}

              {/* Segmented Fit Toggle */}
              <div className="flex items-center gap-0.5 rounded-md bg-[#F1F2F5] p-0.5">
                {(['contain', 'cover'] as const).map((fitMode) => (
                  <button
                    key={fitMode}
                    type="button"
                    onClick={() =>
                      onUpdateElement(
                        activePage.id,
                        selectedElement.id,
                        fitMode === 'contain' ? { fitMode, crop: null } : { fitMode },
                        true
                      )
                    }
                    className={`btn-press flex-1 rounded px-2 py-1 text-[11px] font-medium capitalize ${
                      selectedElement.fitMode === fitMode
                        ? 'bg-white text-[#111315] shadow-xs'
                        : 'text-[#4B525C] hover:text-[#111315]'
                    }`}
                  >
                    {fitMode}
                  </button>
                ))}
              </div>

              {/* Crop, Zoom & Focal Point Frame Controls */}
              {(() => {
                const slotAr = selectedElement.widthMm / Math.max(1, selectedElement.heightMm);
                const activeCrop =
                  selectedElement.crop ?? getDefaultCoverCrop(selectedAsset.aspectRatio, slotAr);
                const zoom = getCropZoomFactor(selectedElement.crop, selectedAsset.aspectRatio, slotAr);
                const focal = getFocalPointFromCrop(activeCrop);
                const isCropping = croppingElementId === selectedElement.id;
                const locked = activePage.locked || selectedElement.locked;

                const updateFocalFromPointer = (
                  e: React.PointerEvent<HTMLDivElement>,
                  commit: boolean
                ) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const fx = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
                  const fy = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
                  const next = setFocalPointCrop(activeCrop, fx, fy);
                  onUpdateElement(activePage.id, selectedElement.id, { crop: next, fitMode: 'cover' }, commit);
                };

                return (
                  <div className="space-y-2.5 rounded-md border border-[#E2E5EA] bg-[#F7F8FA] p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-[#111315]">Crop &amp; focal point</span>
                      {(selectedElement.crop || zoom > 1.01) && !locked && (
                        <button
                          type="button"
                          onClick={() => {
                            onUpdateElement(
                              activePage.id,
                              selectedElement.id,
                              { crop: null, fitMode: 'contain' },
                              true
                            );
                            onSetCroppingElementId?.(null);
                          }}
                          className="text-[10.5px] font-medium text-[#1D4ED8] hover:underline"
                        >
                          Reset crop
                        </button>
                      )}
                    </div>

                    {onSetCroppingElementId && (
                      <button
                        type="button"
                        disabled={locked}
                        onClick={() => {
                          if (!isCropping && !selectedElement.crop) {
                            onUpdateElement(
                              activePage.id,
                              selectedElement.id,
                              { crop: activeCrop, fitMode: 'cover' },
                              false
                            );
                          }
                          onSetCroppingElementId(isCropping ? null : selectedElement.id);
                        }}
                        className={`btn-press flex w-full items-center justify-center gap-1.5 rounded-md border py-1.5 text-[11px] font-medium ${
                          isCropping
                            ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                            : 'border-[#CBD0D8] bg-white text-[#111315] hover:bg-[#F1F2F5]'
                        }`}
                      >
                        <Crop className="h-3.5 w-3.5" strokeWidth={1.8} />
                        {isCropping ? 'Done cropping' : 'Crop & pan on canvas'}
                      </button>
                    )}

                    {/* Mini Focal Point Pad */}
                    {!locked && (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[10.5px] text-[#666E7A]">
                          <span>Drag to aim focal point</span>
                          <span className="font-mono tabular-nums">
                            {Math.round(focal.fx * 100)}%, {Math.round(focal.fy * 100)}%
                          </span>
                        </div>
                        <div
                          role="application"
                          aria-label="Focal point selector"
                          onPointerDown={(e) => {
                            e.currentTarget.setPointerCapture(e.pointerId);
                            updateFocalFromPointer(e, false);
                          }}
                          onPointerMove={(e) => {
                            if (e.buttons !== 1) return;
                            updateFocalFromPointer(e, false);
                          }}
                          onPointerUp={(e) => {
                            updateFocalFromPointer(e, true);
                          }}
                          className="relative mx-auto w-full cursor-crosshair overflow-hidden rounded border border-[#CBD0D8] bg-[#ECEEF1]"
                          style={{ aspectRatio: Math.max(0.5, Math.min(2.4, selectedAsset.aspectRatio)), maxHeight: 112 }}
                        >
                          <AssetThumb asset={selectedAsset} fit="cover" className="pointer-events-none h-full w-full opacity-75" priority />
                          {/* Visible crop window rectangle */}
                          <div
                            className="pointer-events-none absolute border-[1.5px] border-white shadow-[0_0_0_999px_rgba(17,19,21,0.42)]"
                            style={{
                              left: `${activeCrop.x * 100}%`,
                              top: `${activeCrop.y * 100}%`,
                              width: `${activeCrop.w * 100}%`,
                              height: `${activeCrop.h * 100}%`,
                            }}
                          />
                          {/* Focal dot */}
                          <span
                            className="pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-[#1D4ED8] shadow"
                            style={{ left: `${focal.fx * 100}%`, top: `${focal.fy * 100}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {/* Frame Zoom Slider */}
                    <label className="block">
                      <div className="flex items-center justify-between text-[11px] text-[#4B525C]">
                        <span>Zoom</span>
                        <span className="font-mono text-[#111315] tabular-nums">{Math.round(zoom * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={4}
                        step={0.05}
                        disabled={locked}
                        value={zoom}
                        onChange={(e) => {
                          const z = Number(e.target.value);
                          const next = setCropZoom(activeCrop, z, selectedAsset.aspectRatio, slotAr, focal);
                          onUpdateElement(
                            activePage.id,
                            selectedElement.id,
                            { crop: next, fitMode: 'cover' },
                            false
                          );
                        }}
                        onPointerUp={() => {
                          onUpdateElement(
                            activePage.id,
                            selectedElement.id,
                            { crop: activeCrop, fitMode: 'cover' },
                            true
                          );
                        }}
                        className="mt-1 w-full accent-[#1D4ED8]"
                      />
                    </label>
                  </div>
                );
              })()}

              <button
                type="button"
                onClick={() =>
                  onUpdateAsset(selectedAsset.id, {
                    isHero: !selectedAsset.isHero,
                    importance: !selectedAsset.isHero ? 4 : 1,
                  })
                }
                className={`btn-press flex w-full items-center justify-center gap-1.5 rounded-md border py-1.5 text-[11px] font-medium ${
                  selectedAsset.isHero
                    ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                    : 'border-[#E2E5EA] text-[#4B525C] hover:border-[#CBD0D8] hover:text-[#111315]'
                }`}
              >
                <Star className={`h-3 w-3 ${selectedAsset.isHero ? 'fill-current' : ''}`} />
                {selectedAsset.isHero ? 'Marked as hero shot' : 'Mark as hero shot'}
              </button>

              <label className="block">
                <span className="text-[11px] font-medium text-[#4B525C]">Photo title</span>
                <input
                  type="text"
                  value={selectedElement.title ?? ''}
                  placeholder="Optional title"
                  onChange={(e) => {
                    onUpdateElement(
                      activePage.id,
                      selectedElement.id,
                      { title: e.target.value },
                      false
                    );
                    onUpdateAsset(selectedAsset.id, { title: e.target.value });
                  }}
                  className="mt-1 w-full rounded-md border border-[#E2E5EA] px-2.5 py-1.5 text-[12px] text-[#111315] focus:border-[#1D4ED8] focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="text-[11px] font-medium text-[#4B525C]">Caption / description</span>
                <textarea
                  rows={3}
                  value={selectedElement.caption ?? ''}
                  placeholder="Add description or text below photo..."
                  onChange={(e) => {
                    onUpdateElement(
                      activePage.id,
                      selectedElement.id,
                      { caption: e.target.value, showCaption: Boolean(e.target.value.trim()) },
                      false
                    );
                    onUpdateAsset(selectedAsset.id, { caption: e.target.value });
                  }}
                  className="mt-1 w-full resize-none rounded-md border border-[#E2E5EA] px-2.5 py-1.5 text-[12px] text-[#111315] focus:border-[#1D4ED8] focus:outline-none"
                />
              </label>

              <label className="flex cursor-pointer items-center gap-2 text-[11px] text-[#4B525C]">
                <input
                  type="checkbox"
                  checked={Boolean(selectedElement.showCaption)}
                  onChange={(e) =>
                    onUpdateElement(activePage.id, selectedElement.id, { showCaption: e.target.checked }, true)
                  }
                  className="accent-[#111315]"
                />
                Show caption on page
              </label>

              <label className="block border-t border-[#E2E5EA] pt-3">
                <span className="text-[11px] font-medium text-[#4B525C]">Move photo to page</span>
                <select
                  value={activePage.id}
                  onChange={(e) => {
                    const target = e.target.value;
                    if (target !== activePage.id) {
                      onMoveElementToPage(activePage.id, selectedElement.id, target);
                    }
                  }}
                  className="mt-1 w-full rounded-md border border-[#CBD0D8] bg-[#F7F8FA] px-2.5 py-1.5 text-[12px] font-medium text-[#111315]"
                >
                  {allPages.map((p, idx) => (
                    <option key={p.id} value={p.id}>
                      Page {idx + 1}{p.id === activePage.id ? ' (current)' : p.kind === 'divider' ? ' (chapter title)' : ''}
                    </option>
                  ))}
                  <option value="__new__">+ Move to new page</option>
                </select>
              </label>

              <label className="block">
                <span className="text-[11px] font-medium text-[#4B525C]">Replace photo</span>
                <select
                  value={selectedElement.assetId || ''}
                  onChange={(e) =>
                    onUpdateElement(activePage.id, selectedElement.id, { assetId: e.target.value }, true)
                  }
                  className="mt-1 w-full rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-2.5 py-1.5 text-[11px] text-[#111315]"
                >
                  {allAssets.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.fileName}
                    </option>
                  ))}
                </select>
              </label>

              {/* Frame Design & Border Presets */}
              <div className="space-y-3 border-t border-[#E2E5EA] pt-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-[#111315]">Frame design</span>
                  {(selectedElement.style.framePreset && selectedElement.style.framePreset !== 'none') && (
                    <button
                      type="button"
                      disabled={activePage.locked || selectedElement.locked}
                      onClick={() => {
                        const none = getPhotoFramePreset('none').style;
                        onUpdateElement(
                          activePage.id,
                          selectedElement.id,
                          { style: { ...selectedElement.style, ...none, framePreset: 'none' } },
                          true
                        );
                        onNotify?.('info', 'Photo frame removed');
                      }}
                      className="text-[10.5px] font-medium text-[#1D4ED8] hover:underline"
                    >
                      Clear
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  {PHOTO_FRAME_PRESETS.map((preset) => {
                    const active = (selectedElement.style.framePreset ?? 'none') === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        disabled={activePage.locked || selectedElement.locked}
                        onClick={() => {
                          const nextStyle: PageElement['style'] = {
                            ...selectedElement.style,
                            tapeColor: undefined,
                            scallopedBorder: undefined,
                            ...preset.style,
                            framePreset: preset.id as PhotoFramePresetId,
                          };
                          const hasSnugFrame = Boolean(
                            preset.id !== 'none' &&
                              (preset.style.framePaddingMm > 0 ||
                                preset.style.borderWidthMm > 0 ||
                                preset.style.scallopedBorder ||
                                preset.style.tapeColor)
                          );
                          let rectPatch: Partial<PageElement> = {};
                          if (hasSnugFrame && selectedElement.fitMode === 'contain' && selectedAsset) {
                            const capReserve = selectedElement.showCaption ? selectedElement.captionHeightMm ?? 8 : 0;
                            const fitted = snugBoxToImageAspect(
                              {
                                xMm: selectedElement.xMm,
                                yMm: selectedElement.yMm,
                                widthMm: selectedElement.widthMm,
                                heightMm: Math.max(8, selectedElement.heightMm - capReserve),
                              },
                              selectedAsset.aspectRatio,
                              preset.style.framePaddingMm ?? 0
                            );
                            rectPatch = {
                              xMm: fitted.xMm,
                              yMm: fitted.yMm,
                              widthMm: fitted.widthMm,
                              heightMm: Number((fitted.heightMm + capReserve).toFixed(3)),
                            };
                          }
                          onUpdateElement(
                            activePage.id,
                            selectedElement.id,
                            {
                              ...rectPatch,
                              style: nextStyle,
                            },
                            true
                          );
                          onNotify?.('info', `${preset.label} frame applied`);
                        }}
                        className={`btn-press flex items-center gap-2 rounded-md border px-2 py-1.5 text-left text-[10.5px] font-medium disabled:opacity-45 ${
                          active
                            ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                            : 'border-[#E2E5EA] bg-[#F7F8FA] text-[#4B525C] hover:border-[#CBD0D8] hover:text-[#111315]'
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className="relative h-4 w-5 shrink-0 rounded-[1px]"
                          style={{
                            backgroundColor:
                              preset.style.frameBackgroundColor && preset.style.frameBackgroundColor !== 'transparent'
                                ? preset.style.frameBackgroundColor
                                : '#E5E7EB',
                            border: preset.style.scallopedBorder
                              ? '1.5px dashed #B45309'
                              : preset.style.borderWidthMm > 0
                                ? `${preset.style.borderStyle === 'double' ? 3 : 1.5}px ${preset.style.borderStyle} ${preset.style.borderColor}`
                                : '1px solid #CBD0D8',
                            borderRadius: preset.style.borderRadiusMm > 0 ? 3 : 1,
                            boxShadow: preset.style.shadow ? '0 2px 4px rgba(0,0,0,0.22)' : undefined,
                          }}
                        >
                          {preset.style.tapeColor && (
                            <span
                              className="absolute -top-[2px] left-1/2 h-[3px] w-2.5 -translate-x-1/2 rounded-[0.5px]"
                              style={{ backgroundColor: preset.style.tapeColor }}
                            />
                          )}
                        </span>
                        <span className="truncate">{preset.label}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-[1fr_1fr_auto] gap-2">
                  <label className="block">
                    <span className="text-[10.5px] font-medium text-[#4B525C]">Width (mm)</span>
                    <input
                      type="number"
                      min={0}
                      max={8}
                      step={0.2}
                      disabled={activePage.locked || selectedElement.locked}
                      value={selectedElement.style.borderWidthMm ?? 0}
                      onChange={(e) =>
                        onUpdateElement(
                          activePage.id,
                          selectedElement.id,
                          {
                            style: {
                              ...selectedElement.style,
                              borderWidthMm: Math.max(0, Math.min(8, Number(e.target.value) || 0)),
                              borderColor: selectedElement.style.borderColor || '#111315',
                            },
                          },
                          true
                        )
                      }
                      className="mt-1 w-full rounded-md border border-[#E2E5EA] px-2 py-1.5 font-mono text-[11.5px] text-[#111315] tabular-nums"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[10.5px] font-medium text-[#4B525C]">Line</span>
                    <select
                      aria-label="Border line style"
                      disabled={activePage.locked || selectedElement.locked}
                      value={selectedElement.style.borderStyle ?? 'solid'}
                      onChange={(e) =>
                        onUpdateElement(
                          activePage.id,
                          selectedElement.id,
                          {
                            style: {
                              ...selectedElement.style,
                              borderStyle: e.target.value as BorderLineStyle,
                            },
                          },
                          true
                        )
                      }
                      className="mt-1 w-full rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-1.5 py-1.5 text-[11px] text-[#111315]"
                    >
                      <option value="solid">Solid</option>
                      <option value="double">Double</option>
                      <option value="dashed">Dashed</option>
                      <option value="dotted">Dotted</option>
                    </select>
                  </label>
                  <label className="block">
                    <span className="text-[10.5px] font-medium text-[#4B525C]">Color</span>
                    <input
                      type="color"
                      aria-label="Frame border color"
                      disabled={activePage.locked || selectedElement.locked}
                      value={selectedElement.style.borderColor || '#CBD0D8'}
                      onChange={(e) =>
                        onUpdateElement(
                          activePage.id,
                          selectedElement.id,
                          {
                            style: {
                              ...selectedElement.style,
                              borderColor: e.target.value,
                            },
                          },
                          true
                        )
                      }
                      className="mt-1 h-[32px] w-9 cursor-pointer rounded-md border border-[#E2E5EA] p-0.5"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-[1fr_auto] gap-2">
                  <label className="block">
                    <div className="flex items-center justify-between text-[10.5px] text-[#4B525C]">
                      <span>Mat padding</span>
                      <span className="font-mono text-[#111315] tabular-nums">
                        {(selectedElement.style.framePaddingMm ?? 0).toFixed(1)} mm
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={14}
                      step={0.5}
                      disabled={activePage.locked || selectedElement.locked}
                      value={selectedElement.style.framePaddingMm ?? 0}
                      onChange={(e) =>
                        onUpdateElement(
                          activePage.id,
                          selectedElement.id,
                          {
                            style: {
                              ...selectedElement.style,
                              framePaddingMm: Number(e.target.value),
                              frameBackgroundColor:
                                selectedElement.style.frameBackgroundColor &&
                                selectedElement.style.frameBackgroundColor !== 'transparent'
                                  ? selectedElement.style.frameBackgroundColor
                                  : '#FFFFFF',
                            },
                          },
                          true
                        )
                      }
                      className="mt-1.5 w-full accent-[#111315]"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[10.5px] font-medium text-[#4B525C]">Mat</span>
                    <input
                      type="color"
                      aria-label="Mat background color"
                      disabled={activePage.locked || selectedElement.locked}
                      value={
                        selectedElement.style.frameBackgroundColor &&
                        selectedElement.style.frameBackgroundColor !== 'transparent'
                          ? selectedElement.style.frameBackgroundColor
                          : '#FFFFFF'
                      }
                      onChange={(e) =>
                        onUpdateElement(
                          activePage.id,
                          selectedElement.id,
                          {
                            style: {
                              ...selectedElement.style,
                              frameBackgroundColor: e.target.value,
                            },
                          },
                          true
                        )
                      }
                      className="mt-1 h-[30px] w-9 cursor-pointer rounded-md border border-[#E2E5EA] p-0.5"
                    />
                  </label>
                </div>

                <label className="block">
                  <div className="flex items-center justify-between text-[10.5px] text-[#4B525C]">
                    <span>Corner radius</span>
                    <span className="font-mono text-[#111315] tabular-nums">
                      {(selectedElement.style.borderRadiusMm ?? 0).toFixed(1)} mm
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={20}
                    step={0.5}
                    disabled={activePage.locked || selectedElement.locked}
                    value={selectedElement.style.borderRadiusMm ?? 0}
                    onChange={(e) =>
                      onUpdateElement(
                        activePage.id,
                        selectedElement.id,
                        {
                          style: {
                            ...selectedElement.style,
                            borderRadiusMm: Number(e.target.value),
                          },
                        },
                        true
                      )
                    }
                    className="mt-1.5 w-full accent-[#111315]"
                  />
                </label>

                <div className="flex flex-wrap gap-3 text-[11px] text-[#4B525C]">
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      disabled={activePage.locked || selectedElement.locked}
                      checked={Boolean(selectedElement.style.shadow)}
                      onChange={(e) =>
                        onUpdateElement(
                          activePage.id,
                          selectedElement.id,
                          { style: { ...selectedElement.style, shadow: e.target.checked } },
                          true
                        )
                      }
                      className="accent-[#111315]"
                    />
                    Shadow
                  </label>
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      disabled={activePage.locked || selectedElement.locked}
                      checked={Boolean(selectedElement.style.cornerOrnament)}
                      onChange={(e) =>
                        onUpdateElement(
                          activePage.id,
                          selectedElement.id,
                          { style: { ...selectedElement.style, cornerOrnament: e.target.checked } },
                          true
                        )
                      }
                      className="accent-[#111315]"
                    />
                    Photo corners
                  </label>
                </div>

                {(onApplyFrameToPage || onApplyFrameToAllPhotos) && (
                  <div className="grid grid-cols-2 gap-1.5 pt-1">
                    {onApplyFrameToPage && (
                      <button
                        type="button"
                        onClick={() => onApplyFrameToPage(activePage.id, selectedElement.style)}
                        className="btn-press rounded-md border border-[#E2E5EA] bg-[#F7F8FA] py-1.5 text-[10.5px] font-medium text-[#111315] hover:border-[#CBD0D8] hover:bg-white"
                      >
                        Apply to page
                      </button>
                    )}
                    {onApplyFrameToAllPhotos && (
                      <button
                        type="button"
                        onClick={() => onApplyFrameToAllPhotos(selectedElement.style)}
                        className="btn-press rounded-md border border-[#E2E5EA] bg-[#F7F8FA] py-1.5 text-[10.5px] font-medium text-[#111315] hover:border-[#CBD0D8] hover:bg-white"
                      >
                        Apply to all
                      </button>
                    )}
                  </div>
                )}
              </div>

              <dl className="space-y-1.5 border-t border-[#E2E5EA] pt-3 text-[11px]">
                <div className="flex justify-between">
                  <dt className="text-[#666E7A]">Format</dt>
                  <dd className="font-mono text-[#111315]">{selectedAsset.format.toUpperCase()}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[#666E7A]">Orientation</dt>
                  <dd className="font-mono text-[#111315]">EXIF {selectedAsset.exifOrientation}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[#666E7A]">Date source</dt>
                  <dd className="capitalize text-[#111315]">{selectedAsset.dateProvenance}</dd>
                </div>
                {selectedAsset.blurScore !== null && (
                  <div className="flex justify-between">
                    <dt className="text-[#666E7A]">Sharpness</dt>
                    <dd className="font-mono text-[#111315] tabular-nums">{selectedAsset.blurScore}</dd>
                  </div>
                )}
              </dl>
            </div>
          )}

          {/* Text controls */}
          {selectedElement.type === 'text' && selectedElement.text && (
            <div className="space-y-3.5 p-4">
              <label className="block">
                <span className="text-[11px] font-medium text-[#4B525C]">Content</span>
                <textarea
                  rows={3}
                  value={selectedElement.text.content}
                  onChange={(e) =>
                    onUpdateElement(
                      activePage.id,
                      selectedElement.id,
                      { text: { ...selectedElement.text!, content: e.target.value } },
                      true
                    )
                  }
                  className="mt-1 w-full resize-none rounded-md border border-[#E2E5EA] px-2.5 py-1.5 text-[12px] text-[#111315] focus:border-[#1D4ED8] focus:outline-none"
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block text-[11px] font-medium text-[#4B525C]">
                  Size (pt)
                  <input
                    type="number"
                    min={6}
                    max={96}
                    value={selectedElement.text.fontSizePt}
                    onChange={(e) =>
                      onUpdateElement(
                        activePage.id,
                        selectedElement.id,
                        { text: { ...selectedElement.text!, fontSizePt: Number(e.target.value) || 12 } },
                        true
                      )
                    }
                    className="mt-1 w-full rounded-md border border-[#E2E5EA] px-2.5 py-1.5 font-mono text-[12px] text-[#111315]"
                  />
                </label>
                <label className="block text-[11px] font-medium text-[#4B525C]">
                  Color
                  <input
                    type="color"
                    value={selectedElement.text.color}
                    onChange={(e) =>
                      onUpdateElement(
                        activePage.id,
                        selectedElement.id,
                        { text: { ...selectedElement.text!, color: e.target.value } },
                        true
                      )
                    }
                    className="mt-1 h-[32px] w-full cursor-pointer rounded-md border border-[#E2E5EA] bg-white p-0.5"
                  />
                </label>
              </div>
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="inspector-font-family" className="text-[11px] font-medium text-[#4B525C]">
                    Font family
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowFontPicker(true)}
                    className="btn-press inline-flex items-center gap-1 text-[10.5px] font-medium text-[#1D4ED8] hover:underline"
                  >
                    <Type className="h-3 w-3" />
                    Browse / import
                  </button>
                </div>
                <select
                  id="inspector-font-family"
                  value={selectedElement.text.fontFamily}
                  onChange={(e) => {
                    void loadGoogleFont(e.target.value);
                    onUpdateElement(
                      activePage.id,
                      selectedElement.id,
                      { text: { ...selectedElement.text!, fontFamily: e.target.value } },
                      true
                    );
                  }}
                  className="mt-1 w-full rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-2.5 py-1.5 text-[12px] text-[#111315]"
                >
                  {!availableFonts.includes(selectedElement.text.fontFamily) && (
                    <option value={selectedElement.text.fontFamily}>
                      {selectedElement.text.fontFamily}
                    </option>
                  )}
                  {availableFonts.map((fontName) => (
                    <option key={fontName} value={fontName}>
                      {fontName}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-1">
                {(
                  [
                    ['left', AlignLeft],
                    ['center', AlignCenter],
                    ['right', AlignRight],
                  ] as const
                ).map(([align, Icon]) => (
                  <button
                    key={align}
                    type="button"
                    aria-label={`Align ${align}`}
                    onClick={() =>
                      onUpdateElement(
                        activePage.id,
                        selectedElement.id,
                        { text: { ...selectedElement.text!, align } },
                        true
                      )
                    }
                    className={`btn-press flex flex-1 items-center justify-center rounded-md border py-1.5 ${
                      selectedElement.text!.align === align
                        ? 'border-[#111315] bg-[#111315] text-white'
                        : 'border-[#E2E5EA] text-[#4B525C] hover:border-[#CBD0D8]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </button>
                ))}
                <button
                  type="button"
                  aria-label="Toggle italic"
                  onClick={() =>
                    onUpdateElement(
                      activePage.id,
                      selectedElement.id,
                      { text: { ...selectedElement.text!, italic: !selectedElement.text!.italic } },
                      true
                    )
                  }
                  className={`btn-press rounded-md border px-3 py-1.5 font-serif text-xs italic ${
                    selectedElement.text.italic
                      ? 'border-[#111315] bg-[#111315] text-white'
                      : 'border-[#E2E5EA] text-[#4B525C] hover:border-[#CBD0D8]'
                  }`}
                >
                  I
                </button>
              </div>
            </div>
          )}

          {/* Layer order */}
          <div className="flex gap-1.5 p-4">
            <button
              type="button"
              onClick={() =>
                onUpdateElement(activePage.id, selectedElement.id, { zIndex: selectedElement.zIndex + 1 }, true)
              }
              className="btn-press flex-1 rounded-md border border-[#E2E5EA] py-1.5 text-[11px] font-medium text-[#4B525C] hover:border-[#CBD0D8] hover:text-[#111315]"
            >
              Bring forward
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdateElement(
                  activePage.id,
                  selectedElement.id,
                  { zIndex: Math.max(0, selectedElement.zIndex - 1) },
                  true
                )
              }
              className="btn-press flex-1 rounded-md border border-[#E2E5EA] py-1.5 text-[11px] font-medium text-[#4B525C] hover:border-[#CBD0D8] hover:text-[#111315]"
            >
              Send back
            </button>
          </div>
        </div>
      ) : (
        /* PAGE & CHAPTER INSPECTOR */
        <div className="divide-y divide-[#E2E5EA]">
          <div className="flex items-center justify-between px-4 py-3">
            <span className="truncate text-[12px] font-semibold text-[#111315] tabular-nums">
              Page {activePageIndex + 1} · {activePage.kind === 'divider' ? (activePage.sectionId ? 'Section title' : 'Chapter title') : 'Content'}
            </span>
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => onUpdatePage(activePage.id, { locked: !activePage.locked })}
                aria-label={activePage.locked ? 'Unlock page' : 'Lock page'}
                title={activePage.locked ? 'Unlock page' : 'Lock page against repagination'}
                className={`btn-press rounded-md p-1.5 ${
                  activePage.locked ? 'bg-[#111315] text-white' : 'text-[#4B525C] hover:bg-[#F1F2F5]'
                }`}
              >
                {activePage.locked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => onDuplicatePage(activePage.id)}
                aria-label="Duplicate page"
                title="Duplicate page"
                className="btn-press rounded-md p-1.5 text-[#4B525C] hover:bg-[#F1F2F5]"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onDeletePage(activePage.id)}
                aria-label="Delete page"
                title="Delete page"
                className="btn-press rounded-md p-1.5 text-[#4B525C] hover:bg-[#FEF3F2] hover:text-[#B42318]"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="space-y-4 p-4">
            <div className="relative flex gap-1.5">
              <div className="flex min-w-0 flex-1">
                <button
                  type="button"
                  disabled={selectedPageCount > 1 ? false : (activePage.locked || activePage.kind === 'divider')}
                  onClick={() => {
                    if (selectedPageCount > 1 && onAutoAdjustScope) {
                      onAutoAdjustScope('selected');
                    } else {
                      onRegeneratePage(activePage.id);
                    }
                  }}
                  className={`btn-press inline-flex min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap bg-[#111315] py-2 text-[12px] font-medium text-white hover:bg-[#252930] disabled:cursor-not-allowed disabled:opacity-45 ${
                    onAutoAdjustScope ? 'rounded-l-md px-2.5' : 'rounded-md'
                  }`}
                >
                  <RefreshCw className="h-3 w-3 shrink-0" strokeWidth={2} />
                  <span className="truncate">
                    {selectedPageCount > 1 ? `Auto-adjust (${selectedPageCount})` : 'Auto-adjust'}
                  </span>
                </button>
                {onAutoAdjustScope && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowAutoMenu((v) => !v);
                    }}
                    aria-label="More auto-adjust options"
                    aria-expanded={showAutoMenu}
                    aria-haspopup="menu"
                    title="Auto-adjust scope options"
                    className={`btn-press inline-flex shrink-0 items-center justify-center rounded-r-md border-l border-white/20 px-2 py-2 text-white ${
                      selectedPageCount <= 1 && (activePage.locked || activePage.kind === 'divider')
                        ? 'bg-[#111315] opacity-75 hover:opacity-100'
                        : 'bg-[#111315] hover:bg-[#252930]'
                    }`}
                  >
                    <ChevronDown className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => onAddTextElement(activePage.id)}
                aria-label="Add text block"
                title="Add text block (T)"
                className="btn-press inline-flex items-center justify-center rounded-md border border-[#E2E5EA] px-2.5 py-2 text-[#111315] hover:bg-[#F1F2F5]"
              >
                <Type className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>

              {showAutoMenu && onAutoAdjustScope && (
                <div
                  role="menu"
                  onClick={(e) => e.stopPropagation()}
                  className="absolute left-0 right-10 top-full z-40 mt-1 rounded-md border border-[#E2E5EA] bg-white py-1 text-[12px] text-[#111315] shadow-xl"
                >
                  <button
                    type="button"
                    role="menuitem"
                    disabled={activePage.locked || activePage.kind === 'divider'}
                    onClick={() => {
                      setShowAutoMenu(false);
                      onAutoAdjustScope('page');
                    }}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left hover:bg-[#F1F2F5] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <span>Current page</span>
                    <span className="font-mono text-[10px] text-[#666E7A]">R</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={selectedPageCount === 0}
                    onClick={() => {
                      setShowAutoMenu(false);
                      onAutoAdjustScope('selected');
                    }}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left hover:bg-[#F1F2F5] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <span>Selected pages</span>
                    <span className="font-mono text-[10px] text-[#666E7A] tabular-nums">{selectedPageCount}</span>
                  </button>
                  {activeChapter && activePage.sectionId && (
                    <button
                      type="button"
                      role="menuitem"
                      disabled={activeChapter.locked}
                      onClick={() => {
                        setShowAutoMenu(false);
                        onAutoAdjustScope('section');
                      }}
                      className="flex w-full items-center justify-between px-3 py-1.5 text-left hover:bg-[#F1F2F5] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <span className="truncate">Current section</span>
                    </button>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!activeChapter || activeChapter.locked}
                    onClick={() => {
                      setShowAutoMenu(false);
                      onAutoAdjustScope('chapter');
                    }}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left hover:bg-[#F1F2F5] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <span className="truncate">Current chapter</span>
                  </button>
                  <div className="my-1 border-t border-[#E2E5EA]" />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowAutoMenu(false);
                      onAutoAdjustScope('album');
                    }}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left hover:bg-[#F1F2F5]"
                  >
                    <span>Entire album (unlocked)</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowAutoMenu(false);
                      onAutoAdjustScope('rebuild');
                    }}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[#1D4ED8] hover:bg-[#EFF6FF]"
                  >
                    <span>Rebuild entire album</span>
                  </button>
                </div>
              )}
            </div>

            {activePage.kind === 'content' && onAdjustPagePhotoCount && (
              <div className="flex items-center justify-between gap-2 rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-2.5 py-2">
                <label
                  htmlFor="inspector-page-photo-count"
                  className="text-[11px] font-medium text-[#4B525C]"
                >
                  Photos on page
                </label>
                <div className="inline-flex items-center overflow-hidden rounded-md border border-[#CBD0D8] bg-white">
                  <button
                    type="button"
                    aria-label="Decrease photos on page"
                    title="Move last photo to next page"
                    disabled={activePage.locked || activePhotoCount <= minPagePhotoCount}
                    onClick={() => onAdjustPagePhotoCount(activePage.id, activePhotoCount - 1)}
                    className="btn-press flex h-7 w-7 items-center justify-center border-r border-[#E2E5EA] text-[#4B525C] hover:bg-[#F1F2F5] hover:text-[#111315] disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    <ChevronDown className="h-3.5 w-3.5" strokeWidth={2} />
                  </button>
                  <input
                    id="inspector-page-photo-count"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    aria-label="Number of photos on page"
                    disabled={activePage.locked || (followingAvailablePhotos === 0 && activePhotoCount <= minPagePhotoCount)}
                    value={photoCountDraft}
                    onFocus={(e) => e.currentTarget.select()}
                    onChange={(e) => {
                      const cleaned = e.target.value.replace(/[^0-9]/g, '');
                      setPhotoCountDraft(cleaned);
                    }}
                    onBlur={() => commitPhotoCountDraft(photoCountDraft)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitPhotoCountDraft(photoCountDraft);
                        e.currentTarget.blur();
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        setPhotoCountDraft(String(activePhotoCount));
                        e.currentTarget.blur();
                      } else if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        if (!activePage.locked && activePhotoCount < maxPagePhotoCount) {
                          onAdjustPagePhotoCount(activePage.id, activePhotoCount + 1);
                        }
                      } else if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        if (!activePage.locked && activePhotoCount > minPagePhotoCount) {
                          onAdjustPagePhotoCount(activePage.id, activePhotoCount - 1);
                        }
                      }
                    }}
                    className="h-7 w-10 bg-white text-center font-mono text-[12px] font-semibold text-[#111315] tabular-nums focus:bg-[#EFF6FF] focus:outline-none disabled:cursor-not-allowed disabled:opacity-45"
                  />
                  <button
                    type="button"
                    aria-label="Increase photos on page"
                    title="Pull photo from next page"
                    disabled={activePage.locked || followingAvailablePhotos === 0}
                    onClick={() => onAdjustPagePhotoCount(activePage.id, activePhotoCount + 1)}
                    className="btn-press flex h-7 w-7 items-center justify-center border-l border-[#E2E5EA] text-[#4B525C] hover:bg-[#F1F2F5] hover:text-[#111315] disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    <ChevronUp className="h-3.5 w-3.5" strokeWidth={2} />
                  </button>
                </div>
              </div>
            )}

            {activePage.kind === 'divider' && !activePage.sectionId && activeChapter && onApplyDividerTemplate && (
              <div className="space-y-2.5 rounded-md border border-[#E2E5EA] bg-[#F7F8FA] p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[#111315]">Chapter title template</span>
                  {onApplyDividerTemplateToAll && (
                    <button
                      type="button"
                      onClick={() =>
                        onApplyDividerTemplateToAll(
                          (activePage.dividerTemplateId ?? activeChapter.dividerTemplateId ?? 'minimal') as DividerTemplateId
                        )
                      }
                      className="text-[10.5px] font-medium text-[#1D4ED8] hover:underline"
                    >
                      Apply to all
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {DIVIDER_TEMPLATES.map((tpl) => {
                    const active = (activePage.dividerTemplateId ?? activeChapter.dividerTemplateId ?? 'minimal') === tpl.id;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        disabled={activePage.locked}
                        title={tpl.desc}
                        onClick={() => onApplyDividerTemplate(activePage.id, tpl.id as DividerTemplateId)}
                        className={`btn-press rounded-md border px-2 py-1.5 text-left text-[10.5px] font-medium disabled:opacity-45 ${
                          active
                            ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                            : 'border-[#E2E5EA] bg-white text-[#4B525C] hover:border-[#CBD0D8] hover:text-[#111315]'
                        }`}
                      >
                        <div className="truncate font-semibold">{tpl.label}</div>
                      </button>
                    );
                  })}
                </div>
                {onToggleDividerRule && (() => {
                  const curTpl = (activePage.dividerTemplateId ?? activeChapter.dividerTemplateId ?? 'minimal') as DividerTemplateId;
                  const supportsRule = curTpl === 'minimal' || curTpl === 'editorial-left' || curTpl === 'framed-card';
                  if (!supportsRule) return null;
                  const ruleOn = activePage.showDividerRule ?? activeChapter.showDividerRule ?? settings.defaultShowDividerRule ?? true;
                  return (
                    <label className="flex cursor-pointer items-center justify-between border-t border-[#E2E5EA] pt-2 text-[11px] font-medium text-[#4B525C]">
                      <span>Centered divider line</span>
                      <input
                        type="checkbox"
                        checked={ruleOn}
                        disabled={activePage.locked}
                        onChange={(e) => onToggleDividerRule(activePage.id, e.target.checked)}
                        className="accent-[#1D4ED8]"
                      />
                    </label>
                  );
                })()}
              </div>
            )}

            {activePage.kind === 'content' && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-[#4B525C]">Arrangement</span>
                  <button
                    type="button"
                    disabled={activePage.locked}
                    onClick={() => onRegeneratePage(activePage.id, 'auto')}
                    title="Regenerate this page with a fresh layout"
                    className="btn-press inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-medium text-[#1D4ED8] hover:bg-[#EFF6FF] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <RefreshCw className="h-2.5 w-2.5" strokeWidth={2} />
                    Regenerate
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {TEMPLATE_OPTIONS.map((t) => {
                    const active = (activePage.templateId ?? 'auto') === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        disabled={activePage.locked}
                        onClick={() => onRegeneratePage(activePage.id, t.id)}
                        className={`btn-press flex items-center gap-2 rounded-md border px-2 py-1.5 text-[11px] font-medium disabled:opacity-45 ${
                          active
                            ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                            : 'border-[#E2E5EA] bg-[#F7F8FA] text-[#4B525C] hover:border-[#CBD0D8] hover:text-[#111315]'
                        }`}
                      >
                        <TemplateGlyph id={t.id} active={active} />
                        <span className="truncate">{t.label}</span>
                      </button>
                    );
                  })}
                </div>

                {onMixVarietyLayouts && (
                  <div className="space-y-1.5 rounded-md border border-[#E2E5EA] bg-[#F7F8FA] p-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10.5px] font-medium text-[#4B525C]">Mix layouts</span>
                      <select
                        aria-label="Layout variety style pool"
                        value={varietyPool}
                        onChange={(e) => setVarietyPool(e.target.value as VarietyStylePoolId)}
                        className="rounded border border-[#CBD0D8] bg-white px-1.5 py-0.5 text-[10.5px] text-[#111315]"
                      >
                        {Object.entries(VARIETY_STYLE_POOLS).map(([id, pool]) => (
                          <option key={id} value={id}>{pool.label}</option>
                        ))}
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => onMixVarietyLayouts('album', varietyPool)}
                        className="btn-press inline-flex items-center justify-center gap-1 rounded-md border border-[#1D4ED8]/30 bg-white px-2 py-1 text-[10.5px] font-medium text-[#1D4ED8] hover:bg-[#EFF6FF]"
                      >
                        <Shuffle className="h-3 w-3" strokeWidth={2} />
                        Mix album
                      </button>
                      <button
                        type="button"
                        disabled={!activeChapter || activeChapter.locked}
                        onClick={() => onMixVarietyLayouts('chapter', varietyPool)}
                        className="btn-press inline-flex items-center justify-center gap-1 rounded-md border border-[#E2E5EA] bg-white px-2 py-1 text-[10.5px] font-medium text-[#4B525C] hover:border-[#CBD0D8] hover:text-[#111315] disabled:opacity-45"
                      >
                        <Shuffle className="h-3 w-3" strokeWidth={2} />
                        Mix chapter
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {activePage.kind === 'content' && onUpdatePageTextBand && (() => {
              const band: PageTextBandConfig = activePage.textBand ?? {
                placement: 'none',
                title: '',
                description: '',
                align: 'center',
              };
              const updateBand = (patch: Partial<PageTextBandConfig>) => {
                onUpdatePageTextBand(activePage.id, { ...band, ...patch });
              };
              return (
                <div className="space-y-2 border-t border-[#E2E5EA] pt-3">
                  <span className="text-[11px] font-medium text-[#4B525C]">Header / footer text</span>
                  <div className="grid grid-cols-4 gap-0.5 rounded-md bg-[#F1F2F5] p-0.5">
                    {(['none', 'top', 'bottom', 'both'] as const).map((pos) => (
                      <button
                        key={pos}
                        type="button"
                        disabled={activePage.locked}
                        onClick={() => updateBand({ placement: pos })}
                        className={`btn-press rounded px-1.5 py-1 text-[10.5px] font-medium capitalize disabled:opacity-45 ${
                          band.placement === pos
                            ? 'bg-white text-[#111315] shadow-xs'
                            : 'text-[#4B525C] hover:text-[#111315]'
                        }`}
                      >
                        {pos}
                      </button>
                    ))}
                  </div>
                  {band.placement !== 'none' && (
                    <div className="space-y-2 rounded-md border border-[#E2E5EA] bg-[#F7F8FA] p-2">
                      {(band.placement === 'top' || band.placement === 'both') && (
                        <label className="block text-[10.5px] font-medium text-[#4B525C]">
                          Title
                          <input
                            type="text"
                            disabled={activePage.locked}
                            value={band.title}
                            placeholder="Page heading"
                            onChange={(e) => updateBand({ title: e.target.value })}
                            className="mt-1 w-full rounded border border-[#CBD0D8] bg-white px-2 py-1 text-[11.5px] text-[#111315] focus:border-[#1D4ED8] focus:outline-none"
                          />
                        </label>
                      )}
                      {(band.placement === 'bottom' || band.placement === 'both') && (
                        <label className="block text-[10.5px] font-medium text-[#4B525C]">
                          Description
                          <textarea
                            rows={2}
                            disabled={activePage.locked}
                            value={band.description}
                            placeholder="Short note or caption"
                            onChange={(e) => updateBand({ description: e.target.value })}
                            className="mt-1 w-full resize-none rounded border border-[#CBD0D8] bg-white px-2 py-1 text-[11.5px] text-[#111315] focus:border-[#1D4ED8] focus:outline-none"
                          />
                        </label>
                      )}
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10.5px] text-[#666E7A]">Alignment</span>
                        <div className="flex gap-0.5 rounded bg-white p-0.5 border border-[#E2E5EA]">
                          {(['left', 'center', 'right'] as const).map((al) => (
                            <button
                              key={al}
                              type="button"
                              aria-label={`Align ${al}`}
                              disabled={activePage.locked}
                              onClick={() => updateBand({ align: al })}
                              className={`btn-press rounded p-1 ${
                                band.align === al ? 'bg-[#EFF6FF] text-[#1D4ED8]' : 'text-[#666E7A] hover:text-[#111315]'
                              }`}
                            >
                              {al === 'left' ? <AlignLeft className="h-3 w-3" /> : al === 'center' ? <AlignCenter className="h-3 w-3" /> : <AlignRight className="h-3 w-3" />}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {activePage.kind === 'content' && onTogglePageFullBleed && (
              <div className="space-y-2.5 border-t border-[#E2E5EA] pt-3">
                <span className="text-[11px] font-medium text-[#4B525C]">Page layout mode</span>
                <div className="flex items-center gap-0.5 rounded-md bg-[#F1F2F5] p-0.5">
                  <button
                    type="button"
                    disabled={activePage.locked}
                    onClick={() => onTogglePageFullBleed(activePage.id, false)}
                    className={`btn-press flex-1 rounded px-2 py-1 text-[11px] font-medium ${
                      !activePage.fullBleed
                        ? 'bg-white text-[#111315] shadow-xs'
                        : 'text-[#4B525C] hover:text-[#111315]'
                    }`}
                  >
                    Standard
                  </button>
                  <button
                    type="button"
                    disabled={activePage.locked}
                    onClick={() => onTogglePageFullBleed(activePage.id, true, settings.photoGapMm)}
                    className={`btn-press flex-1 rounded px-2 py-1 text-[11px] font-medium ${
                      activePage.fullBleed
                        ? 'bg-[#1D4ED8] text-white shadow-xs'
                        : 'text-[#4B525C] hover:text-[#111315]'
                    }`}
                  >
                    Full bleed
                  </button>
                </div>
                {activePage.fullBleed && (
                  <div className="space-y-2 rounded-md border border-[#E2E5EA] bg-[#F7F8FA] p-2.5">
                    <label className="block">
                      <div className="flex items-center justify-between text-[10.5px] text-[#4B525C]">
                        <span>Border gap</span>
                        <span className="font-mono text-[#111315] tabular-nums">{settings.photoGapMm.toFixed(1)} mm</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={8}
                        step={0.5}
                        value={settings.photoGapMm}
                        onChange={(e) => {
                          const g = Number(e.target.value);
                          onUpdateFullBleedBorder?.(g, Boolean(settings.fullBleedOuterBorder), settings.fullBleedBorderColor || '#FFFFFF');
                        }}
                        className="mt-1 w-full accent-[#1D4ED8]"
                      />
                    </label>
                    <div className="flex items-center justify-between gap-2">
                      <label className="flex cursor-pointer items-center gap-1.5 text-[10.5px] font-medium text-[#111315]">
                        <input
                          type="checkbox"
                          checked={Boolean(settings.fullBleedOuterBorder)}
                          onChange={(e) =>
                            onUpdateFullBleedBorder?.(settings.photoGapMm, e.target.checked, settings.fullBleedBorderColor || '#FFFFFF')
                          }
                          className="accent-[#1D4ED8]"
                        />
                        Outer border
                      </label>
                      <input
                        type="color"
                        aria-label="Full bleed border color"
                        value={settings.fullBleedBorderColor || '#FFFFFF'}
                        onChange={(e) =>
                          onUpdateFullBleedBorder?.(settings.photoGapMm, Boolean(settings.fullBleedOuterBorder), e.target.value)
                        }
                        className="h-6 w-8 cursor-pointer rounded border border-[#E2E5EA] p-0.5"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Decorative Page Border Frame */}
            <div className="space-y-2.5 border-t border-[#E2E5EA] pt-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-[#4B525C]">Page border frame</span>
                {onApplyPageFrameToAll && (
                  <button
                    type="button"
                    onClick={() => onApplyPageFrameToAll(activePage.frame ?? null)}
                    className="text-[10.5px] font-medium text-[#1D4ED8] hover:underline"
                  >
                    Apply to all
                  </button>
                )}
              </div>
              <div className="grid grid-cols-3 gap-1">
                {PAGE_FRAME_PRESETS.map((pf) => {
                  const active = (activePage.frame?.style ?? 'none') === pf.id;
                  return (
                    <button
                      key={pf.id}
                      type="button"
                      disabled={activePage.locked}
                      onClick={() => {
                        const nextFrame: PageFrameConfig | null =
                          pf.id === 'none'
                            ? null
                            : {
                                style: pf.id as PageFrameStyle,
                                color: activePage.frame?.color ?? settings.textColor,
                                widthMm: pf.widthMm,
                                insetMm: pf.insetMm,
                                radiusMm: pf.radiusMm,
                              };
                        onUpdatePage(activePage.id, { frame: nextFrame });
                        onNotify?.('info', nextFrame ? `${pf.label} page frame applied` : 'Page frame removed');
                      }}
                      className={`btn-press rounded-md border px-1.5 py-1 text-[10.5px] font-medium disabled:opacity-45 ${
                        active
                          ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                          : 'border-[#E2E5EA] bg-[#F7F8FA] text-[#4B525C] hover:border-[#CBD0D8] hover:text-[#111315]'
                      }`}
                    >
                      {pf.label}
                    </button>
                  );
                })}
              </div>
              {activePage.frame && activePage.frame.style !== 'none' && (
                <div className="grid grid-cols-[1fr_1fr_auto] gap-1.5">
                  <label className="block">
                    <span className="text-[10px] text-[#666E7A]">Width</span>
                    <input
                      type="number"
                      min={0.2}
                      max={16}
                      step={0.2}
                      value={activePage.frame.widthMm}
                      onChange={(e) =>
                        onUpdatePage(activePage.id, {
                          frame: { ...activePage.frame!, widthMm: Math.max(0.2, Math.min(16, Number(e.target.value) || 0.5)) },
                        })
                      }
                      className="mt-0.5 w-full rounded border border-[#E2E5EA] px-1.5 py-1 font-mono text-[11px] tabular-nums"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[10px] text-[#666E7A]">Inset</span>
                    <input
                      type="number"
                      min={0}
                      max={30}
                      step={0.5}
                      value={activePage.frame.insetMm}
                      onChange={(e) =>
                        onUpdatePage(activePage.id, {
                          frame: { ...activePage.frame!, insetMm: Math.max(0, Math.min(30, Number(e.target.value) || 0)) },
                        })
                      }
                      className="mt-0.5 w-full rounded border border-[#E2E5EA] px-1.5 py-1 font-mono text-[11px] tabular-nums"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[10px] text-[#666E7A]">Color</span>
                    <input
                      type="color"
                      aria-label="Page frame color"
                      value={activePage.frame.color}
                      onChange={(e) =>
                        onUpdatePage(activePage.id, {
                          frame: { ...activePage.frame!, color: e.target.value },
                        })
                      }
                      className="mt-0.5 h-[28px] w-8 cursor-pointer rounded border border-[#E2E5EA] p-0.5"
                    />
                  </label>
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="block">
                <span className="text-[11px] font-medium text-[#4B525C]">Page background</span>
                <div className="mt-1.5 flex items-center gap-2 rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-2 py-1.5">
                  <input
                    type="color"
                    value={activePage.background}
                    onChange={(e) => onUpdatePage(activePage.id, { background: e.target.value })}
                    className="h-5 w-7 cursor-pointer rounded border border-black/10 bg-white p-0"
                  />
                  <span className="font-mono text-[11px] text-[#111315]">{activePage.background}</span>
                  {activePage.background !== settings.backgroundColor && (
                    <button
                      type="button"
                      onClick={() => onUpdatePage(activePage.id, { background: settings.backgroundColor })}
                      aria-label="Reset page background"
                      title="Reset to theme background"
                      className="btn-press ml-auto rounded p-1 text-[#666E7A] hover:text-[#111315]"
                    >
                      <RotateCcw className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </label>
              <div className="grid grid-cols-8 gap-1">
                {PAGE_BACKGROUND_SWATCHES.map((sw) => {
                  const isActive = activePage.background.toLowerCase() === sw.hex.toLowerCase();
                  return (
                    <button
                      key={sw.hex}
                      type="button"
                      title={sw.label}
                      aria-label={`Set page background to ${sw.label}`}
                      onClick={() => {
                        onUpdatePage(activePage.id, { background: sw.hex });
                        onNotify?.('info', `Background set to ${sw.label}`);
                      }}
                      className={`btn-press h-5 rounded border transition-transform ${
                        isActive ? 'scale-105 border-[#1D4ED8] ring-1 ring-[#1D4ED8]' : 'border-black/15 hover:scale-105'
                      }`}
                      style={{ backgroundColor: sw.hex }}
                    />
                  );
                })}
              </div>
            </div>

            <label className="block">
              <span className="text-[11px] font-medium text-[#4B525C]">Chapter</span>
              <select
                value={activePage.chapterId || ''}
                onChange={(e) =>
                  onUpdatePage(activePage.id, {
                    chapterId: e.target.value || null,
                    sectionId: null,
                  })
                }
                className="mt-1 w-full rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-2.5 py-1.5 text-[12px] text-[#111315]"
              >
                {allChapters.map((c) => (
                  <option key={c.id} value={c.id}>{c.title}</option>
                ))}
              </select>
            </label>

            {activeChapter && (activeChapter.sections?.length ?? 0) > 0 && (
              <label className="block">
                <span className="text-[11px] font-medium text-[#4B525C]">Section</span>
                <select
                  value={activePage.sectionId || ''}
                  onChange={(e) =>
                    onUpdatePage(activePage.id, {
                      sectionId: e.target.value || null,
                    })
                  }
                  className="mt-1 w-full rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-2.5 py-1.5 text-[12px] text-[#111315]"
                >
                  <option value="">(Chapter level — no section)</option>
                  {(activeChapter.sections ?? []).map((sec) => (
                    <option key={sec.id} value={sec.id}>
                      {sec.depth ? `${'— '.repeat(sec.depth)}${sec.title}` : sec.title}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={activePageIndex <= 0}
                onClick={() => onMovePage(activePage.id, -1)}
                className="btn-press flex-1 rounded-md border border-[#E2E5EA] py-1.5 text-[11px] font-medium text-[#4B525C] hover:border-[#CBD0D8] hover:text-[#111315]"
              >
                Move earlier
              </button>
              <button
                type="button"
                disabled={activePageIndex >= allPages.length - 1}
                onClick={() => onMovePage(activePage.id, 1)}
                className="btn-press flex-1 rounded-md border border-[#E2E5EA] py-1.5 text-[11px] font-medium text-[#4B525C] hover:border-[#CBD0D8] hover:text-[#111315]"
              >
                Move later
              </button>
            </div>

            {activePage.coverageRatio !== null && activePage.kind === 'content' && (() => {
              const preset = getLayoutDensityPreset(settings.layoutDensity);
              const covPct = Math.round(activePage.coverageRatio * 100);
              const inTarget = activePage.coverageRatio >= preset.targetCoverageMin - 0.03;
              return (
                <dl className="grid grid-cols-2 gap-3 border-t border-[#E2E5EA] pt-3 text-[11px]">
                  <div>
                    <dt className="text-[#666E7A]">Coverage</dt>
                    <dd
                      className={`mt-0.5 font-mono text-[12px] font-medium tabular-nums ${
                        inTarget ? 'text-[#067647]' : 'text-[#B54708]'
                      }`}
                    >
                      {covPct}%
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#666E7A]">Balance cost</dt>
                    <dd className="mt-0.5 font-mono text-[12px] font-medium text-[#111315] tabular-nums">
                      {activePage.layoutCost?.toFixed(2) ?? '-'}
                    </dd>
                  </div>
                </dl>
              );
            })()}
          </div>

          {activeChapter && activePage.sectionId && (() => {
            const activeSec = (activeChapter.sections ?? []).find((s) => s.id === activePage.sectionId);
            if (!activeSec || !onUpdateSection) return null;
            return (
              <div className="space-y-3 p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold text-[#111315]">Section details</span>
                  {onAddPageToSection && (
                    <button
                      type="button"
                      onClick={() => onAddPageToSection(activeChapter.id, activeSec.id)}
                      className="btn-press rounded px-2 py-1 text-[11px] font-medium text-[#111315] hover:bg-[#F1F2F5]"
                    >
                      + Page
                    </button>
                  )}
                </div>
                <label className="block text-[11px] font-medium text-[#4B525C]">
                  Section title
                  <input
                    type="text"
                    value={activeSec.title}
                    onChange={(e) =>
                      onUpdateSection(activeChapter.id, activeSec.id, { title: e.target.value })
                    }
                    className="mt-1 w-full rounded-md border border-[#E2E5EA] px-2.5 py-1.5 text-[12px] text-[#111315] focus:border-[#1D4ED8] focus:outline-none"
                  />
                </label>
                <label className="block text-[11px] font-medium text-[#4B525C]">
                  Opening style
                  <select
                    value={activeSec.dividerStyle}
                    onChange={(e) =>
                      onUpdateSection(activeChapter.id, activeSec.id, {
                        dividerStyle: e.target.value as Chapter['dividerStyle'],
                      })
                    }
                    className="mt-1 w-full rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-2.5 py-1.5 text-[12px] text-[#111315]"
                  >
                    <option value="inline">Inline heading</option>
                    <option value="divider-page">Title &amp; description page</option>
                    <option value="opening-spread">Opening photo</option>
                    <option value="none">No heading</option>
                  </select>
                </label>
                <label className="block text-[11px] font-medium text-[#4B525C]">
                  Description
                  <textarea
                    rows={2}
                    value={activeSec.description}
                    placeholder="Optional section notes..."
                    onChange={(e) =>
                      onUpdateSection(activeChapter.id, activeSec.id, { description: e.target.value })
                    }
                    className="mt-1 w-full resize-none rounded-md border border-[#E2E5EA] px-2.5 py-1.5 text-[12px] text-[#111315] focus:border-[#1D4ED8] focus:outline-none"
                  />
                </label>
                {onMoveSectionToChapter && allChapters.length > 1 && (
                  <label className="block text-[11px] font-medium text-[#4B525C]">
                    Move section to chapter
                    <select
                      value={activeChapter.id}
                      onChange={(e) => {
                        if (e.target.value && e.target.value !== activeChapter.id) {
                          onMoveSectionToChapter(activeChapter.id, activeSec.id, e.target.value);
                        }
                      }}
                      className="mt-1 w-full rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-2.5 py-1.5 text-[12px] text-[#111315]"
                    >
                      {allChapters.map((c) => (
                        <option key={c.id} value={c.id}>{c.title}</option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            );
          })()}

          {activeChapter && (() => {
            const chapterPages = allPages.filter((p) => p.chapterId === activeChapter.id);
            const chapterPhotoCount = chapterPages.reduce(
              (sum, p) => sum + p.elements.filter((e) => e.type === 'photo').length,
              0
            );
            const targetImgs = activeChapter.targetImageCount ?? null;
            const targetPgs = activeChapter.targetPageCount ?? null;
            const imgsMet = targetImgs !== null && targetImgs > 0 && chapterPhotoCount >= targetImgs;
            const pgsMet = targetPgs !== null && targetPgs > 0 && chapterPages.length >= targetPgs;

            return (
              <div className="space-y-3 p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold text-[#111315]">Chapter details</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onAddPageToChapter(activeChapter.id)}
                      className="btn-press rounded px-2 py-1 text-[11px] font-medium text-[#111315] hover:bg-[#F1F2F5]"
                    >
                      + Page
                    </button>
                    <button
                      type="button"
                      disabled={activeChapter.locked}
                      onClick={() => onRegenerateChapter(activeChapter.id)}
                      className="btn-press inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-[#1D4ED8] hover:bg-[#EFF6FF]"
                    >
                      <RefreshCw className="h-3 w-3" strokeWidth={2} />
                      Rebuild
                    </button>
                  </div>
                </div>
                <label className="block text-[11px] font-medium text-[#4B525C]">
                  Title
                  <input
                    type="text"
                    value={activeChapter.title}
                    onChange={(e) => onUpdateChapter(activeChapter.id, { title: e.target.value })}
                    className="mt-1 w-full rounded-md border border-[#E2E5EA] px-2.5 py-1.5 text-[12px] text-[#111315] focus:border-[#1D4ED8] focus:outline-none"
                  />
                </label>
                <label className="block text-[11px] font-medium text-[#4B525C]">
                  Date or subtitle
                  <input
                    type="text"
                    value={activeChapter.dateLabel}
                    placeholder="September 2026"
                    onChange={(e) => onUpdateChapter(activeChapter.id, { dateLabel: e.target.value })}
                    className="mt-1 w-full rounded-md border border-[#E2E5EA] px-2.5 py-1.5 text-[12px] text-[#111315] focus:border-[#1D4ED8] focus:outline-none"
                  />
                </label>
                <label className="block text-[11px] font-medium text-[#4B525C]">
                  Location
                  <input
                    type="text"
                    value={activeChapter.location}
                    placeholder="Bergen, Norway"
                    onChange={(e) => onUpdateChapter(activeChapter.id, { location: e.target.value })}
                    className="mt-1 w-full rounded-md border border-[#E2E5EA] px-2.5 py-1.5 text-[12px] text-[#111315] focus:border-[#1D4ED8] focus:outline-none"
                  />
                </label>
                <label className="block text-[11px] font-medium text-[#4B525C]">
                  Opening style
                  <select
                    value={activeChapter.dividerStyle}
                    onChange={(e) =>
                      onUpdateChapter(activeChapter.id, {
                        dividerStyle: e.target.value as Chapter['dividerStyle'],
                      })
                    }
                    className="mt-1 w-full rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-2.5 py-1.5 text-[12px] text-[#111315]"
                  >
                    <option value="divider-page">Title & description page</option>
                    <option value="inline">Inline heading</option>
                    <option value="opening-spread">Opening photo</option>
                    <option value="none">No heading</option>
                  </select>
                </label>
                <label className="block text-[11px] font-medium text-[#4B525C]">
                  Description
                  <textarea
                    rows={2}
                    value={activeChapter.description}
                    placeholder="Optional chapter introduction..."
                    onChange={(e) => onUpdateChapter(activeChapter.id, { description: e.target.value })}
                    className="mt-1 w-full resize-none rounded-md border border-[#E2E5EA] px-2.5 py-1.5 text-[12px] text-[#111315] focus:border-[#1D4ED8] focus:outline-none"
                  />
                </label>

                <div className="grid grid-cols-2 gap-2 border-t border-[#E2E5EA] pt-3">
                  <label className="block text-[11px] font-medium text-[#4B525C]">
                    Need images
                    <input
                      type="number"
                      min={0}
                      max={200}
                      value={targetImgs ?? ''}
                      placeholder="Any"
                      onChange={(e) =>
                        onUpdateChapter(activeChapter.id, {
                          targetImageCount: e.target.value === '' ? null : Math.max(0, Number(e.target.value)),
                        })
                      }
                      className="mt-1 w-full rounded-md border border-[#E2E5EA] px-2 py-1 font-mono text-[12px] text-[#111315] tabular-nums"
                    />
                  </label>
                  <label className="block text-[11px] font-medium text-[#4B525C]">
                    Target pages
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={targetPgs ?? ''}
                      placeholder="Auto"
                      onChange={(e) =>
                        onUpdateChapter(activeChapter.id, {
                          targetPageCount: e.target.value === '' ? null : Math.max(0, Number(e.target.value)),
                        })
                      }
                      className="mt-1 w-full rounded-md border border-[#E2E5EA] px-2 py-1 font-mono text-[12px] text-[#111315] tabular-nums"
                    />
                  </label>
                </div>
                {(targetImgs !== null || targetPgs !== null) && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] tabular-nums">
                    {targetImgs !== null && (
                      <span className={`inline-flex items-center gap-1 ${imgsMet ? 'text-[#067647]' : 'text-[#B54708]'}`}>
                        {imgsMet ? <CheckCircle2 className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
                        {chapterPhotoCount}/{targetImgs} imgs
                      </span>
                    )}
                    {targetPgs !== null && (
                      <span className={`inline-flex items-center gap-1 ${pgsMet ? 'text-[#067647]' : 'text-[#4B525C]'}`}>
                        {pgsMet ? <CheckCircle2 className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
                        {chapterPages.length}/{targetPgs} pgs
                      </span>
                    )}
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      )}
      {showFontPicker && selectedElement?.type === 'text' && selectedElement.text && (
        <FontPickerModal
          label="Choose text block font"
          value={selectedElement.text.fontFamily}
          onChange={(fontFamily) =>
            onUpdateElement(
              activePage.id,
              selectedElement.id,
              { text: { ...selectedElement.text!, fontFamily } },
              true
            )
          }
          onClose={() => setShowFontPicker(false)}
          onNotify={onNotify}
        />
      )}
    </aside>
  );
}
