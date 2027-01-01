import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowLeft,
  BookOpen,
  Crop,
  Grid,
  Lock,
  Minus,
  Plus,
  RotateCcw,
  Trash2,
  Type,
  Unlock,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  AlbumPage,
  AlbumProject,
  BorderLineStyle,
  CoverConfig,
  CoverSpineConfig,
  PageElement,
  PageFrameConfig,
  PageFrameStyle,
  PhotoAsset,
  PhotoFramePresetId,
} from '../types/photobook';
import { createStableId } from '../engine/assetStorage';
import {
  COVER_TEMPLATES,
  buildBackCoverPage,
  buildFrontCoverPage,
  ensureCoverPages,
  syncCoverMetaFromPages,
} from '../engine/coverTemplates';
import {
  ARCHIVAL_PALETTES,
  PAGE_FRAME_PRESETS,
  PHOTO_FRAME_PRESETS,
  calculateSpineWidthMm,
} from '../engine/themes';
import {
  getAllAvailableFontNames,
  loadGoogleFont,
  subscribeFontChanges,
} from '../engine/fontManager';
import { getDefaultCoverCrop } from '../engine/cropMath';
import { PageCanvas } from './PageCanvas';
import { AssetThumb } from './AssetThumb';
import { FontPickerModal } from './FontPicker';

type CoverSideView = 'wraparound' | 'front' | 'back' | 'spine';

interface CoverWorkspaceProps {
  project: AlbumProject;
  assets: PhotoAsset[];
  assetMap: Map<string, PhotoAsset>;
  onUpdateCover: (nextCover: CoverConfig, commit?: boolean) => void;
  onOpenEditor: () => void;
  onNotify: (kind: 'success' | 'error' | 'info', message: string, detail?: string) => void;
}

export function CoverWorkspace({
  project,
  assets,
  assetMap,
  onUpdateCover,
  onOpenEditor,
  onNotify,
}: CoverWorkspaceProps) {
  const { settings, cover } = project;
  const stageRef = useRef<HTMLDivElement>(null);
  const [stageSize, setStageSize] = useState({ width: 920, height: 560 });
  const [view, setView] = useState<CoverSideView>('wraparound');
  const [activeSide, setActiveSide] = useState<'front' | 'back'>('front');
  const [selectedElId, setSelectedElId] = useState<string | null>(null);
  const [croppingElId, setCroppingElId] = useState<string | null>(null);
  const [showGuides, setShowGuides] = useState(true);
  const [zoomMul, setZoomMul] = useState(1);
  const [availableFonts, setAvailableFonts] = useState<string[]>(() => getAllAvailableFontNames());
  const [fontPickerTarget, setFontPickerTarget] = useState<'element' | 'spine' | null>(null);

  useEffect(() => subscribeFontChanges(() => setAvailableFonts(getAllAvailableFontNames())), []);

  // Ensure editable cover pages exist in-memory (persisted on first edit)
  const initialized = useMemo(
    () => ensureCoverPages(cover, settings, assets),
    [cover, settings, assets]
  );
  const frontPage = initialized.frontPage;
  const backPage = initialized.backPage;
  const spine = initialized.spine;

  const spineWidthMm = calculateSpineWidthMm(project.pages.length, settings);
  const activePage = activeSide === 'front' ? frontPage : backPage;
  const selectedElement = useMemo(
    () => activePage.elements.find((el) => el.id === selectedElId) ?? null,
    [activePage, selectedElId]
  );
  const selectedAsset = selectedElement?.assetId ? assetMap.get(selectedElement.assetId) ?? null : null;

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r && r.width > 0 && r.height > 0) {
        setStageSize({ width: r.width, height: r.height });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Delete key removes selected cover element
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedElId && !croppingElId) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        e.preventDefault();
        handleDeleteElement(activeSide, selectedElId);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedElId, croppingElId, activeSide, frontPage, backPage]);

  const commitPages = (
    nextFront: AlbumPage,
    nextBack: AlbumPage,
    nextSpine: CoverSpineConfig,
    extraCoverPatch?: Partial<CoverConfig>,
    commit = true
  ) => {
    const base = extraCoverPatch ? { ...cover, ...extraCoverPatch } : cover;
    const synced = syncCoverMetaFromPages(base, nextFront, nextBack, nextSpine);
    onUpdateCover(synced, commit);
  };

  const handleUpdatePageElement = (
    side: 'front' | 'back',
    elId: string,
    patch: Partial<PageElement>,
    commit = true
  ) => {
    const target = side === 'front' ? frontPage : backPage;
    const nextPage: AlbumPage = {
      ...target,
      elements: target.elements.map((el) => (el.id === elId ? { ...el, ...patch } : el)),
    };
    if (side === 'front') commitPages(nextPage, backPage, spine, undefined, commit);
    else commitPages(frontPage, nextPage, spine, undefined, commit);
  };

  const handleDeleteElement = (side: 'front' | 'back', elId: string) => {
    const target = side === 'front' ? frontPage : backPage;
    const nextPage: AlbumPage = {
      ...target,
      elements: target.elements.filter((el) => el.id !== elId),
    };
    setSelectedElId(null);
    setCroppingElId(null);
    if (side === 'front') commitPages(nextPage, backPage, spine);
    else commitPages(frontPage, nextPage, spine);
    onNotify('info', 'Element removed from cover');
  };

  const handleAddText = () => {
    const targetSide = view === 'back' ? 'back' : view === 'front' ? 'front' : activeSide;
    const target = targetSide === 'front' ? frontPage : backPage;
    const el: PageElement = {
      id: createStableId('el'),
      type: 'text',
      xMm: target.trimWidthMm * 0.2,
      yMm: target.trimHeightMm * 0.44,
      widthMm: target.trimWidthMm * 0.6,
      heightMm: 18,
      rotationDeg: 0,
      fitMode: 'contain',
      crop: null,
      text: {
        content: 'New Cover Text',
        fontFamily: settings.headingFont,
        fontSizePt: 22,
        fontWeight: 500,
        italic: false,
        color: cover.textColor || settings.textColor,
        align: 'center',
        lineHeight: 1.2,
      },
      style: { opacity: 1 },
      zIndex: Math.max(55, ...target.elements.map((e) => e.zIndex)) + 1,
      locked: false,
      isAutoGenerated: false,
    };
    const nextPage = { ...target, elements: [...target.elements, el] };
    setActiveSide(targetSide);
    setSelectedElId(el.id);
    if (targetSide === 'front') commitPages(nextPage, backPage, spine);
    else commitPages(frontPage, nextPage, spine);
    onNotify('success', `Text added to ${targetSide} cover`);
  };

  const handleAddDivider = () => {
    const targetSide = view === 'back' ? 'back' : view === 'front' ? 'front' : activeSide;
    const target = targetSide === 'front' ? frontPage : backPage;
    const el: PageElement = {
      id: createStableId('el'),
      type: 'divider-line',
      xMm: target.trimWidthMm / 2 - 20,
      yMm: target.trimHeightMm * 0.5,
      widthMm: 40,
      heightMm: 0.6,
      rotationDeg: 0,
      fitMode: 'contain',
      crop: null,
      style: { backgroundColor: cover.textColor || settings.accentColor, opacity: 0.7 },
      zIndex: Math.max(52, ...target.elements.map((e) => e.zIndex)) + 1,
      locked: false,
      isAutoGenerated: false,
    };
    const nextPage = { ...target, elements: [...target.elements, el] };
    setActiveSide(targetSide);
    setSelectedElId(el.id);
    if (targetSide === 'front') commitPages(nextPage, backPage, spine);
    else commitPages(frontPage, nextPage, spine);
    onNotify('success', `Divider added to ${targetSide} cover`);
  };

  const handleDropOrPlaceAsset = (
    side: 'front' | 'back',
    assetId: string,
    xMm?: number,
    yMm?: number
  ) => {
    const asset = assetMap.get(assetId);
    if (!asset) return;
    const target = side === 'front' ? frontPage : backPage;
    const boxW = Math.min(target.trimWidthMm * 0.48, 110);
    const boxH = Math.min(target.trimHeightMm * 0.56, boxW / Math.max(0.4, asset.aspectRatio));
    const px = xMm !== undefined ? xMm - boxW / 2 : (target.trimWidthMm - boxW) / 2;
    const py = yMm !== undefined ? yMm - boxH / 2 : (target.trimHeightMm - boxH) / 2;
    const el: PageElement = {
      id: createStableId('el'),
      type: 'photo',
      assetId,
      xMm: Number(Math.max(0, Math.min(target.trimWidthMm - 12, px)).toFixed(2)),
      yMm: Number(Math.max(0, Math.min(target.trimHeightMm - 12, py)).toFixed(2)),
      widthMm: Number(boxW.toFixed(2)),
      heightMm: Number(boxH.toFixed(2)),
      rotationDeg: 0,
      fitMode: 'cover',
      crop: getDefaultCoverCrop(asset.aspectRatio, boxW / Math.max(1, boxH)),
      showCaption: false,
      style: { opacity: 1 },
      zIndex: Math.max(1, ...target.elements.filter((e) => e.type === 'photo').map((e) => e.zIndex), 0) + 1,
      locked: false,
      isAutoGenerated: false,
    };
    const nextPage = { ...target, elements: [...target.elements, el] };
    setActiveSide(side);
    setSelectedElId(el.id);
    if (side === 'front') commitPages(nextPage, backPage, spine);
    else commitPages(frontPage, nextPage, spine);
    onNotify('success', `Photo placed on ${side} cover`, asset.fileName);
  };

  const handleReplaceElementAsset = (side: 'front' | 'back', elId: string, assetId: string) => {
    const asset = assetMap.get(assetId);
    if (!asset) return;
    const target = side === 'front' ? frontPage : backPage;
    const el = target.elements.find((item) => item.id === elId);
    if (!el) return;
    const slotAr = el.widthMm / Math.max(1, el.heightMm);
    handleUpdatePageElement(side, elId, {
      assetId,
      crop: getDefaultCoverCrop(asset.aspectRatio, slotAr),
      fitMode: 'cover',
    });
    onNotify('info', 'Cover photo replaced', asset.fileName);
  };

  const handleApplyTemplate = (layout: CoverConfig['layout']) => {
    const nextFront = buildFrontCoverPage({ ...cover, layout }, settings, layout, assets);
    setActiveSide('front');
    setSelectedElId(null);
    setCroppingElId(null);
    commitPages(nextFront, backPage, spine, { layout });
    const tpl = COVER_TEMPLATES.find((t) => t.id === layout);
    onNotify('success', `${tpl?.label ?? layout} cover template applied`);
  };

  const handleResetBackCover = () => {
    const nextBack = buildBackCoverPage(cover, settings);
    setActiveSide('back');
    setSelectedElId(null);
    commitPages(frontPage, nextBack, spine);
    onNotify('info', 'Back cover reset to album metadata');
  };

  // Proportional mm -> px scale for current view
  const padX = 56;
  const padY = 56;
  const availW = Math.max(200, stageSize.width - padX);
  const availH = Math.max(200, stageSize.height - padY);
  const contentWmm =
    view === 'wraparound'
      ? backPage.trimWidthMm + spineWidthMm + frontPage.trimWidthMm
      : view === 'spine'
        ? Math.max(spineWidthMm * 3, 28)
        : activePage.trimWidthMm;
  const contentHmm = view === 'spine' ? settings.trimHeightMm : activePage.trimHeightMm;
  const fitScale = Math.min(availW / Math.max(1, contentWmm), availH / Math.max(1, contentHmm));
  const scalePxPerMm = Math.max(0.55, Math.min(5.5, fitScale * zoomMul));

  const sortedTrayAssets = useMemo(() => {
    return [...assets]
      .filter((a) => !a.qualityFlags.includes('corrupt'))
      .sort((a, b) => Number(b.isHero) - Number(a.isHero) || Number(b.favorite) - Number(a.favorite))
      .slice(0, 80);
  }, [assets]);

  const applyCoverFrame = (frame: PageFrameConfig | null, bothSides = true) => {
    const nextFront = bothSides || activeSide === 'front' ? { ...frontPage, frame } : frontPage;
    const nextBack = bothSides || activeSide === 'back' ? { ...backPage, frame } : backPage;
    commitPages(nextFront, nextBack, spine, { frame });
    onNotify('info', frame ? `Cover frame updated (${frame.style})` : 'Cover frame removed');
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-[#F1F2F5]">
      {/* Sub-toolbar */}
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-[#E2E5EA] bg-white px-3 sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={onOpenEditor}
            className="btn-press inline-flex items-center gap-1.5 rounded-md border border-[#E2E5EA] px-2.5 py-1 text-[11.5px] font-medium text-[#111315] hover:bg-[#F1F2F5]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Pages</span>
          </button>

          <div className="flex items-center gap-0.5 rounded-md bg-[#F1F2F5] p-0.5" role="tablist" aria-label="Cover view">
            {(
              [
                { id: 'wraparound', label: 'Wraparound' },
                { id: 'front', label: 'Front' },
                { id: 'back', label: 'Back' },
                { id: 'spine', label: 'Spine' },
              ] as const
            ).map((item) => {
              const active = view === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setView(item.id);
                    if (item.id === 'front' || item.id === 'back') {
                      setActiveSide(item.id);
                      setSelectedElId(null);
                      setCroppingElId(null);
                    }
                  }}
                  className={`btn-press rounded px-2.5 py-1 text-[11px] font-medium ${
                    active ? 'bg-white text-[#111315] shadow-xs' : 'text-[#4B525C] hover:text-[#111315]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {view !== 'spine' && (
            <>
              <button
                type="button"
                onClick={handleAddText}
                className="btn-press inline-flex items-center gap-1.5 rounded-md border border-[#E2E5EA] px-2.5 py-1 text-[11px] font-medium text-[#111315] hover:bg-[#F1F2F5]"
              >
                <Type className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Text</span>
              </button>
              <button
                type="button"
                onClick={handleAddDivider}
                className="btn-press inline-flex items-center gap-1.5 rounded-md border border-[#E2E5EA] px-2.5 py-1 text-[11px] font-medium text-[#111315] hover:bg-[#F1F2F5]"
              >
                <Minus className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Divider</span>
              </button>
              <button
                type="button"
                onClick={() => setShowGuides((v) => !v)}
                aria-pressed={showGuides}
                title="Toggle trim & safe guides"
                className={`btn-press inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium ${
                  showGuides ? 'border-[#1D4ED8]/40 bg-[#EFF6FF] text-[#1D4ED8]' : 'border-[#E2E5EA] text-[#4B525C]'
                }`}
              >
                <Grid className="h-3.5 w-3.5" />
              </button>
            </>
          )}
          <div className="hidden items-center gap-0.5 border-l border-[#E2E5EA] pl-1.5 sm:flex">
            <button
              type="button"
              onClick={() => setZoomMul((z) => Math.max(0.5, Number((z - 0.15).toFixed(2))))}
              aria-label="Zoom out"
              className="btn-press rounded p-1 text-[#4B525C] hover:bg-[#F1F2F5]"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoomMul(1)}
              className="min-w-[42px] rounded px-1 py-0.5 font-mono text-[10.5px] text-[#4B525C] tabular-nums hover:bg-[#F1F2F5]"
            >
              {Math.round(zoomMul * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoomMul((z) => Math.min(2.4, Number((z + 0.15).toFixed(2))))}
              aria-label="Zoom in"
              className="btn-press rounded p-1 text-[#4B525C] hover:bg-[#F1F2F5]"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Main Workspace Area */}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* Stage */}
        <div
          ref={stageRef}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setSelectedElId(null);
              setCroppingElId(null);
            }
          }}
          className="thin-scroll flex min-h-0 flex-1 items-center justify-center overflow-auto p-6"
        >
          {view === 'wraparound' && (
            <div className="flex flex-col items-center gap-2.5">
              <div className="flex items-stretch shadow-2xl">
                {/* Back cover */}
                <div className="relative">
                  <PageCanvas
                    page={backPage}
                    pageNumber={2}
                    settings={{ ...settings, showPageNumbers: false, bleedMm: 0 }}
                    assetMap={assetMap}
                    scalePxPerMm={scalePxPerMm}
                    showGuides={showGuides}
                    isActivePage={activeSide === 'back'}
                    selectedElementId={activeSide === 'back' ? selectedElId : null}
                    croppingElementId={activeSide === 'back' ? croppingElId : null}
                    onSetCroppingElementId={setCroppingElId}
                    onSelectPage={() => setActiveSide('back')}
                    onSelectElement={(id) => {
                      setActiveSide('back');
                      setSelectedElId(id);
                    }}
                    onUpdateElement={(_pid, elId, patch, commit) => handleUpdatePageElement('back', elId, patch, commit)}
                    onDropAssetOnPage={(assetId, x, y) => handleDropOrPlaceAsset('back', assetId, x, y)}
                    onReplaceElementAsset={(_pid, elId, assetId) => handleReplaceElementAsset('back', elId, assetId)}
                  />
                </div>

                {/* Spine strip */}
                <button
                  type="button"
                  data-keep-paper
                  onClick={() => {
                    setView('spine');
                    setSelectedElId(null);
                  }}
                  title={`Spine · ${spineWidthMm.toFixed(1)} mm — click to focus`}
                  className="relative flex shrink-0 items-center justify-center overflow-hidden border-x border-black/20"
                  style={{
                    width: Math.max(12, spineWidthMm * scalePxPerMm),
                    height: frontPage.trimHeightMm * scalePxPerMm,
                    backgroundColor: spine.backgroundColor || cover.backgroundColor,
                    color: spine.color || cover.textColor,
                  }}
                >
                  <span
                    className="whitespace-nowrap"
                    style={{
                      fontFamily: `"${spine.fontFamily}", sans-serif`,
                      fontSize: Math.max(6, Math.min(spineWidthMm * 0.52, spine.fontSizePt * 0.352778) * scalePxPerMm),
                      writingMode: 'vertical-rl',
                      transform: spine.direction === 'bottom-up' ? 'rotate(180deg)' : undefined,
                      letterSpacing: '0.06em',
                    }}
                  >
                    {spine.text}
                  </span>
                </button>

                {/* Front cover */}
                <div className="relative">
                  <PageCanvas
                    page={frontPage}
                    pageNumber={1}
                    settings={{ ...settings, showPageNumbers: false, bleedMm: 0 }}
                    assetMap={assetMap}
                    scalePxPerMm={scalePxPerMm}
                    showGuides={showGuides}
                    isActivePage={activeSide === 'front'}
                    selectedElementId={activeSide === 'front' ? selectedElId : null}
                    croppingElementId={activeSide === 'front' ? croppingElId : null}
                    onSetCroppingElementId={setCroppingElId}
                    onSelectPage={() => setActiveSide('front')}
                    onSelectElement={(id) => {
                      setActiveSide('front');
                      setSelectedElId(id);
                    }}
                    onUpdateElement={(_pid, elId, patch, commit) => handleUpdatePageElement('front', elId, patch, commit)}
                    onDropAssetOnPage={(assetId, x, y) => handleDropOrPlaceAsset('front', assetId, x, y)}
                    onReplaceElementAsset={(_pid, elId, assetId) => handleReplaceElementAsset('front', elId, assetId)}
                  />
                </div>
              </div>
              <div className="flex w-full justify-between px-1 font-mono text-[10px] text-[#666E7A] tabular-nums">
                <span>Back ({backPage.trimWidthMm} mm)</span>
                <span>Spine {spineWidthMm.toFixed(1)} mm · {project.pages.length} pp</span>
                <span>Front ({frontPage.trimWidthMm} mm)</span>
              </div>
            </div>
          )}

          {view === 'front' && (
            <div className="shadow-2xl">
              <PageCanvas
                page={frontPage}
                pageNumber={1}
                settings={{ ...settings, showPageNumbers: false }}
                assetMap={assetMap}
                scalePxPerMm={scalePxPerMm}
                showGuides={showGuides}
                isActivePage
                selectedElementId={selectedElId}
                croppingElementId={croppingElId}
                onSetCroppingElementId={setCroppingElId}
                onSelectPage={() => setActiveSide('front')}
                onSelectElement={setSelectedElId}
                onUpdateElement={(_pid, elId, patch, commit) => handleUpdatePageElement('front', elId, patch, commit)}
                onDropAssetOnPage={(assetId, x, y) => handleDropOrPlaceAsset('front', assetId, x, y)}
                onReplaceElementAsset={(_pid, elId, assetId) => handleReplaceElementAsset('front', elId, assetId)}
              />
            </div>
          )}

          {view === 'back' && (
            <div className="shadow-2xl">
              <PageCanvas
                page={backPage}
                pageNumber={2}
                settings={{ ...settings, showPageNumbers: false }}
                assetMap={assetMap}
                scalePxPerMm={scalePxPerMm}
                showGuides={showGuides}
                isActivePage
                selectedElementId={selectedElId}
                croppingElementId={croppingElId}
                onSetCroppingElementId={setCroppingElId}
                onSelectPage={() => setActiveSide('back')}
                onSelectElement={setSelectedElId}
                onUpdateElement={(_pid, elId, patch, commit) => handleUpdatePageElement('back', elId, patch, commit)}
                onDropAssetOnPage={(assetId, x, y) => handleDropOrPlaceAsset('back', assetId, x, y)}
                onReplaceElementAsset={(_pid, elId, assetId) => handleReplaceElementAsset('back', elId, assetId)}
              />
            </div>
          )}

          {view === 'spine' && (
            <div className="flex flex-col items-center gap-3">
              <div
                data-keep-paper
                className="flex items-center justify-center border border-black/15 shadow-2xl"
                style={{
                  width: Math.max(46, spineWidthMm * scalePxPerMm * 2.4),
                  height: settings.trimHeightMm * scalePxPerMm,
                  backgroundColor: spine.backgroundColor || cover.backgroundColor,
                  color: spine.color || cover.textColor,
                }}
              >
                <span
                  className="whitespace-nowrap"
                  style={{
                    fontFamily: `"${spine.fontFamily}", sans-serif`,
                    fontSize: Math.max(10, spine.fontSizePt * 0.352778 * scalePxPerMm * 1.4),
                    writingMode: 'vertical-rl',
                    transform: spine.direction === 'bottom-up' ? 'rotate(180deg)' : undefined,
                    letterSpacing: '0.07em',
                  }}
                >
                  {spine.text || 'Untitled'}
                </span>
              </div>
              <span className="font-mono text-[11px] text-[#4B525C] tabular-nums">
                {spineWidthMm.toFixed(1)} × {settings.trimHeightMm} mm · calculated from {project.pages.length} pages
              </span>
            </div>
          )}
        </div>

        {/* Right Cover Inspector */}
        <aside
          aria-label="Cover Inspector"
          className="thin-scroll h-[42dvh] w-full shrink-0 overflow-y-auto border-t border-[#E2E5EA] bg-white lg:h-auto lg:w-[300px] lg:border-l lg:border-t-0"
        >
          {selectedElement ? (
            <div className="divide-y divide-[#E2E5EA]">
              <div className="flex items-center justify-between px-4 py-3">
                <span className="text-[12px] font-semibold text-[#111315]">
                  {activeSide === 'front' ? 'Front' : 'Back'} ·{' '}
                  {selectedElement.type === 'photo' ? 'Photo' : selectedElement.type === 'text' ? 'Text' : 'Divider'}
                </span>
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => handleUpdatePageElement(activeSide, selectedElement.id, { locked: !selectedElement.locked })}
                    aria-label={selectedElement.locked ? 'Unlock element' : 'Lock element'}
                    className={`btn-press rounded-md p-1.5 ${selectedElement.locked ? 'bg-[#111315] text-white' : 'text-[#4B525C] hover:bg-[#F1F2F5]'}`}
                  >
                    {selectedElement.locked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteElement(activeSide, selectedElement.id)}
                    aria-label="Delete cover element"
                    className="btn-press rounded-md p-1.5 text-[#4B525C] hover:bg-[#FEF3F2] hover:text-[#B42318]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Geometry */}
              <div className="space-y-3 p-4">
                <div className="grid grid-cols-2 gap-2">
                  {(['xMm', 'yMm', 'widthMm', 'heightMm'] as const).map((key) => (
                    <label key={key} className="flex items-center gap-2 rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-2 py-1.5">
                      <span className="font-mono text-[10px] text-[#666E7A]">
                        {key === 'xMm' ? 'X' : key === 'yMm' ? 'Y' : key === 'widthMm' ? 'W' : 'H'}
                      </span>
                      <input
                        type="number"
                        step={0.5}
                        value={Number(selectedElement[key].toFixed(1))}
                        onChange={(e) =>
                          handleUpdatePageElement(activeSide, selectedElement.id, { [key]: Number(e.target.value) || 0 })
                        }
                        className="w-full bg-transparent font-mono text-[11.5px] text-[#111315] tabular-nums outline-none"
                      />
                    </label>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block text-[10.5px] text-[#4B525C]">
                    Tilt ({selectedElement.rotationDeg}°)
                    <input
                      type="range"
                      min={-15}
                      max={15}
                      step={0.5}
                      value={selectedElement.rotationDeg}
                      onChange={(e) => handleUpdatePageElement(activeSide, selectedElement.id, { rotationDeg: Number(e.target.value) })}
                      className="mt-1 w-full accent-[#111315]"
                    />
                  </label>
                  <label className="block text-[10.5px] text-[#4B525C]">
                    Opacity ({Math.round((selectedElement.style.opacity ?? 1) * 100)}%)
                    <input
                      type="range"
                      min={0.1}
                      max={1}
                      step={0.05}
                      value={selectedElement.style.opacity ?? 1}
                      onChange={(e) =>
                        handleUpdatePageElement(activeSide, selectedElement.id, {
                          style: { ...selectedElement.style, opacity: Number(e.target.value) },
                        })
                      }
                      className="mt-1 w-full accent-[#111315]"
                    />
                  </label>
                </div>
              </div>

              {selectedElement.type === 'divider-line' && (
                <div className="space-y-3 p-4">
                  <label className="flex items-center justify-between text-[11px] font-medium text-[#4B525C]">
                    Line color
                    <input
                      type="color"
                      value={selectedElement.style.backgroundColor || cover.textColor}
                      onChange={(e) =>
                        handleUpdatePageElement(activeSide, selectedElement.id, {
                          style: { ...selectedElement.style, backgroundColor: e.target.value },
                        })
                      }
                      className="h-7 w-10 cursor-pointer rounded border border-[#E2E5EA] p-0.5"
                    />
                  </label>
                </div>
              )}

              {selectedElement.type === 'photo' && selectedAsset && (
                <div className="space-y-3 p-4">
                  <div className="flex items-center gap-1 rounded-md bg-[#F1F2F5] p-0.5">
                    {(['cover', 'contain'] as const).map((fit) => (
                      <button
                        key={fit}
                        type="button"
                        onClick={() =>
                          handleUpdatePageElement(
                            activeSide,
                            selectedElement.id,
                            fit === 'contain' ? { fitMode: fit, crop: null } : { fitMode: fit }
                          )
                        }
                        className={`btn-press flex-1 rounded py-1 text-[11px] font-medium capitalize ${
                          selectedElement.fitMode === fit ? 'bg-white text-[#111315] shadow-xs' : 'text-[#4B525C]'
                        }`}
                      >
                        {fit}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const slotAr = selectedElement.widthMm / Math.max(1, selectedElement.heightMm);
                      if (!selectedElement.crop) {
                        handleUpdatePageElement(
                          activeSide,
                          selectedElement.id,
                          { crop: getDefaultCoverCrop(selectedAsset.aspectRatio, slotAr), fitMode: 'cover' },
                          false
                        );
                      }
                      setCroppingElId(croppingElId === selectedElement.id ? null : selectedElement.id);
                    }}
                    className={`btn-press flex w-full items-center justify-center gap-1.5 rounded-md border py-1.5 text-[11px] font-medium ${
                      croppingElId === selectedElement.id
                        ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                        : 'border-[#CBD0D8] bg-white text-[#111315] hover:bg-[#F7F8FA]'
                    }`}
                  >
                    <Crop className="h-3.5 w-3.5" />
                    {croppingElId === selectedElement.id ? 'Done cropping' : 'Crop & pan on canvas'}
                  </button>

                  {/* Frame presets */}
                  <div className="space-y-2 border-t border-[#E2E5EA] pt-3">
                    <span className="text-[11px] font-semibold text-[#111315]">Frame design</span>
                    <div className="grid grid-cols-2 gap-1.5">
                      {PHOTO_FRAME_PRESETS.map((preset) => {
                        const active = (selectedElement.style.framePreset ?? 'none') === preset.id;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() =>
                              handleUpdatePageElement(activeSide, selectedElement.id, {
                                style: {
                                  ...selectedElement.style,
                                  ...preset.style,
                                  framePreset: preset.id as PhotoFramePresetId,
                                },
                              })
                            }
                            className={`btn-press rounded-md border px-2 py-1 text-[10.5px] font-medium ${
                              active
                                ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                                : 'border-[#E2E5EA] bg-[#F7F8FA] text-[#4B525C] hover:border-[#CBD0D8]'
                            }`}
                          >
                            {preset.label}
                          </button>
                        );
                      })}
                    </div>
                    <div className="grid grid-cols-[1fr_1fr_auto] gap-1.5">
                      <label className="block text-[10px] text-[#666E7A]">
                        Width
                        <input
                          type="number"
                          min={0}
                          max={8}
                          step={0.2}
                          value={selectedElement.style.borderWidthMm ?? 0}
                          onChange={(e) =>
                            handleUpdatePageElement(activeSide, selectedElement.id, {
                              style: {
                                ...selectedElement.style,
                                borderWidthMm: Math.max(0, Number(e.target.value) || 0),
                                borderColor: selectedElement.style.borderColor || '#111315',
                              },
                            })
                          }
                          className="mt-0.5 w-full rounded border border-[#E2E5EA] px-1.5 py-1 font-mono text-[11px]"
                        />
                      </label>
                      <label className="block text-[10px] text-[#666E7A]">
                        Line
                        <select
                          value={selectedElement.style.borderStyle ?? 'solid'}
                          onChange={(e) =>
                            handleUpdatePageElement(activeSide, selectedElement.id, {
                              style: { ...selectedElement.style, borderStyle: e.target.value as BorderLineStyle },
                            })
                          }
                          className="mt-0.5 w-full rounded border border-[#E2E5EA] bg-[#F7F8FA] px-1 py-1 text-[10.5px]"
                        >
                          <option value="solid">Solid</option>
                          <option value="double">Double</option>
                          <option value="dashed">Dashed</option>
                          <option value="dotted">Dotted</option>
                        </select>
                      </label>
                      <label className="block text-[10px] text-[#666E7A]">
                        Color
                        <input
                          type="color"
                          value={selectedElement.style.borderColor || '#111315'}
                          onChange={(e) =>
                            handleUpdatePageElement(activeSide, selectedElement.id, {
                              style: { ...selectedElement.style, borderColor: e.target.value },
                            })
                          }
                          className="mt-0.5 h-[28px] w-8 cursor-pointer rounded border border-[#E2E5EA] p-0.5"
                        />
                      </label>
                    </div>
                  </div>
                </div>
              )}

              {selectedElement.type === 'text' && selectedElement.text && (
                <div className="space-y-3 p-4">
                  <label className="block text-[11px] font-medium text-[#4B525C]">
                    Text
                    <textarea
                      rows={3}
                      value={selectedElement.text.content}
                      onChange={(e) =>
                        handleUpdatePageElement(activeSide, selectedElement.id, {
                          text: { ...selectedElement.text!, content: e.target.value },
                        })
                      }
                      className="mt-1 w-full resize-none rounded-md border border-[#E2E5EA] px-2.5 py-1.5 text-[12px] text-[#111315]"
                    />
                  </label>
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-medium text-[#4B525C]">Font</span>
                      <button
                        type="button"
                        onClick={() => setFontPickerTarget('element')}
                        className="text-[10.5px] font-medium text-[#1D4ED8] hover:underline"
                      >
                        Browse
                      </button>
                    </div>
                    <select
                      value={selectedElement.text.fontFamily}
                      onChange={(e) => {
                        void loadGoogleFont(e.target.value);
                        handleUpdatePageElement(activeSide, selectedElement.id, {
                          text: { ...selectedElement.text!, fontFamily: e.target.value },
                        });
                      }}
                      className="mt-1 w-full rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-2 py-1.5 text-[12px]"
                    >
                      {!availableFonts.includes(selectedElement.text.fontFamily) && (
                        <option value={selectedElement.text.fontFamily}>{selectedElement.text.fontFamily}</option>
                      )}
                      {availableFonts.map((f) => (
                        <option key={f} value={f}>{f}</option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block text-[11px] text-[#4B525C]">
                      Size (pt)
                      <input
                        type="number"
                        min={6}
                        max={96}
                        value={selectedElement.text.fontSizePt}
                        onChange={(e) =>
                          handleUpdatePageElement(activeSide, selectedElement.id, {
                            text: { ...selectedElement.text!, fontSizePt: Number(e.target.value) || 16 },
                          })
                        }
                        className="mt-1 w-full rounded border border-[#E2E5EA] px-2 py-1 font-mono text-[12px]"
                      />
                    </label>
                    <label className="block text-[11px] text-[#4B525C]">
                      Color
                      <input
                        type="color"
                        value={selectedElement.text.color}
                        onChange={(e) =>
                          handleUpdatePageElement(activeSide, selectedElement.id, {
                            text: { ...selectedElement.text!, color: e.target.value },
                          })
                        }
                        className="mt-1 h-[30px] w-full cursor-pointer rounded border border-[#E2E5EA] p-0.5"
                      />
                    </label>
                  </div>
                  <div className="flex items-center gap-1">
                    {([['left', AlignLeft], ['center', AlignCenter], ['right', AlignRight]] as const).map(([align, Icon]) => (
                      <button
                        key={align}
                        type="button"
                        aria-label={`Align ${align}`}
                        onClick={() =>
                          handleUpdatePageElement(activeSide, selectedElement.id, {
                            text: { ...selectedElement.text!, align },
                          })
                        }
                        className={`btn-press flex flex-1 items-center justify-center rounded border py-1.5 ${
                          selectedElement.text!.align === align
                            ? 'border-[#111315] bg-[#111315] text-white'
                            : 'border-[#E2E5EA] text-[#4B525C]'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                      </button>
                    ))}
                    <button
                      type="button"
                      aria-label="Toggle italic"
                      onClick={() =>
                        handleUpdatePageElement(activeSide, selectedElement.id, {
                          text: { ...selectedElement.text!, italic: !selectedElement.text!.italic },
                        })
                      }
                      className={`btn-press rounded border px-3 py-1 font-serif text-xs italic ${
                        selectedElement.text.italic ? 'border-[#111315] bg-[#111315] text-white' : 'border-[#E2E5EA] text-[#4B525C]'
                      }`}
                    >
                      I
                    </button>
                  </div>
                </div>
              )}

              <div className="flex gap-1.5 p-4">
                <button
                  type="button"
                  onClick={() =>
                    handleUpdatePageElement(activeSide, selectedElement.id, { zIndex: selectedElement.zIndex + 1 })
                  }
                  className="btn-press flex-1 rounded-md border border-[#E2E5EA] py-1.5 text-[11px] font-medium text-[#4B525C] hover:text-[#111315]"
                >
                  Bring forward
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handleUpdatePageElement(activeSide, selectedElement.id, { zIndex: Math.max(0, selectedElement.zIndex - 1) })
                  }
                  className="btn-press flex-1 rounded-md border border-[#E2E5EA] py-1.5 text-[11px] font-medium text-[#4B525C] hover:text-[#111315]"
                >
                  Send back
                </button>
              </div>
            </div>
          ) : (
            <div className="divide-y divide-[#E2E5EA]">
              <div className="flex items-center justify-between px-4 py-3">
                <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#111315]">
                  <BookOpen className="h-3.5 w-3.5" />
                  Cover design
                </span>
                <span className="font-mono text-[10px] text-[#666E7A] capitalize">{view === 'spine' ? 'spine' : activeSide}</span>
              </div>

              {/* Front templates */}
              <div className="space-y-2.5 p-4">
                <span className="text-[11px] font-semibold text-[#111315]">Front cover templates</span>
                <div className="grid grid-cols-2 gap-1.5">
                  {COVER_TEMPLATES.map((tpl) => {
                    const active = cover.layout === tpl.id;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => handleApplyTemplate(tpl.id)}
                        className={`btn-press rounded-md border px-2 py-1.5 text-left ${
                          active
                            ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                            : 'border-[#E2E5EA] bg-[#F7F8FA] text-[#111315] hover:border-[#CBD0D8]'
                        }`}
                      >
                        <span className="block text-[11px] font-semibold">{tpl.label}</span>
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={handleResetBackCover}
                  className="btn-press inline-flex items-center gap-1.5 text-[10.5px] font-medium text-[#4B525C] hover:text-[#111315]"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset back cover from metadata
                </button>
              </div>

              {/* Surface color */}
              <div className="space-y-2.5 p-4">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-[#111315]">
                    {activeSide === 'front' ? 'Front' : 'Back'} background
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const bg = activePage.background;
                      commitPages({ ...frontPage, background: bg }, { ...backPage, background: bg }, { ...spine, backgroundColor: bg }, { backgroundColor: bg });
                      onNotify('info', 'Cover color synced to front, spine & back');
                    }}
                    className="text-[10.5px] font-medium text-[#1D4ED8] hover:underline"
                  >
                    Sync all
                  </button>
                </div>
                <div className="flex items-center gap-2 rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-2 py-1.5">
                  <input
                    type="color"
                    value={activePage.background}
                    onChange={(e) => {
                      const bg = e.target.value;
                      if (activeSide === 'front') commitPages({ ...frontPage, background: bg }, backPage, spine, { backgroundColor: bg });
                      else commitPages(frontPage, { ...backPage, background: bg }, spine);
                    }}
                    className="h-5 w-7 cursor-pointer rounded border border-black/10 p-0"
                  />
                  <span className="font-mono text-[11px] text-[#111315]">{activePage.background.toUpperCase()}</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {ARCHIVAL_PALETTES.map((pal) => (
                    <button
                      key={pal.id}
                      type="button"
                      title={pal.label}
                      onClick={() => {
                        const nextFront = { ...frontPage, background: pal.coverBg };
                        const nextBack = { ...backPage, background: pal.coverBg };
                        const nextSpine = { ...spine, backgroundColor: pal.coverBg, color: pal.coverText };
                        commitPages(nextFront, nextBack, nextSpine, { backgroundColor: pal.coverBg, textColor: pal.coverText });
                        onNotify('info', `${pal.label} cloth color applied`);
                      }}
                      className="btn-press h-5 w-5 rounded-[3px] border border-black/15"
                      style={{ backgroundColor: pal.coverBg }}
                    />
                  ))}
                </div>
              </div>

              {/* Cover Border Frame */}
              <div className="space-y-2.5 p-4">
                <span className="text-[11px] font-semibold text-[#111315]">Cover border frame</span>
                <div className="grid grid-cols-3 gap-1">
                  {PAGE_FRAME_PRESETS.map((pf) => {
                    const active = (frontPage.frame?.style ?? 'none') === pf.id;
                    return (
                      <button
                        key={pf.id}
                        type="button"
                        onClick={() =>
                          applyCoverFrame(
                            pf.id === 'none'
                              ? null
                              : {
                                  style: pf.id as PageFrameStyle,
                                  color: frontPage.frame?.color ?? cover.textColor,
                                  widthMm: pf.widthMm,
                                  insetMm: pf.insetMm,
                                  radiusMm: pf.radiusMm,
                                },
                            true
                          )
                        }
                        className={`btn-press rounded-md border px-1.5 py-1 text-[10.5px] font-medium ${
                          active
                            ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                            : 'border-[#E2E5EA] bg-[#F7F8FA] text-[#4B525C] hover:border-[#CBD0D8]'
                        }`}
                      >
                        {pf.label}
                      </button>
                    );
                  })}
                </div>
                {frontPage.frame && frontPage.frame.style !== 'none' && (
                  <div className="grid grid-cols-[1fr_1fr_auto] gap-1.5">
                    <label className="block text-[10px] text-[#666E7A]">
                      Width
                      <input
                        type="number"
                        min={0.2}
                        max={16}
                        step={0.2}
                        value={frontPage.frame.widthMm}
                        onChange={(e) =>
                          applyCoverFrame({
                            ...frontPage.frame!,
                            widthMm: Math.max(0.2, Math.min(16, Number(e.target.value) || 0.5)),
                          })
                        }
                        className="mt-0.5 w-full rounded border border-[#E2E5EA] px-1.5 py-1 font-mono text-[11px]"
                      />
                    </label>
                    <label className="block text-[10px] text-[#666E7A]">
                      Inset
                      <input
                        type="number"
                        min={0}
                        max={30}
                        step={0.5}
                        value={frontPage.frame.insetMm}
                        onChange={(e) =>
                          applyCoverFrame({
                            ...frontPage.frame!,
                            insetMm: Math.max(0, Math.min(30, Number(e.target.value) || 0)),
                          })
                        }
                        className="mt-0.5 w-full rounded border border-[#E2E5EA] px-1.5 py-1 font-mono text-[11px]"
                      />
                    </label>
                    <label className="block text-[10px] text-[#666E7A]">
                      Color
                      <input
                        type="color"
                        value={frontPage.frame.color}
                        onChange={(e) => applyCoverFrame({ ...frontPage.frame!, color: e.target.value })}
                        className="mt-0.5 h-[28px] w-8 cursor-pointer rounded border border-[#E2E5EA] p-0.5"
                      />
                    </label>
                  </div>
                )}
              </div>

              {/* Spine controls */}
              <div className="space-y-2.5 p-4">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-[#111315]">Spine</span>
                  <span className="font-mono text-[10px] text-[#666E7A] tabular-nums">{spineWidthMm.toFixed(1)} mm</span>
                </div>
                <input
                  type="text"
                  aria-label="Spine text"
                  value={spine.text}
                  placeholder="Spine title"
                  onChange={(e) => commitPages(frontPage, backPage, { ...spine, text: e.target.value })}
                  className="w-full rounded-md border border-[#E2E5EA] px-2.5 py-1.5 text-[12px] text-[#111315]"
                />
                <div className="flex items-center justify-between">
                  <span className="text-[10.5px] text-[#4B525C]">Font</span>
                  <button
                    type="button"
                    onClick={() => setFontPickerTarget('spine')}
                    className="text-[10.5px] font-medium text-[#1D4ED8] hover:underline"
                  >
                    Browse
                  </button>
                </div>
                <select
                  value={spine.fontFamily}
                  onChange={(e) => {
                    void loadGoogleFont(e.target.value);
                    commitPages(frontPage, backPage, { ...spine, fontFamily: e.target.value });
                  }}
                  className="w-full rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-2 py-1.5 text-[11.5px]"
                >
                  {!availableFonts.includes(spine.fontFamily) && (
                    <option value={spine.fontFamily}>{spine.fontFamily}</option>
                  )}
                  {availableFonts.map((f) => (
                    <option key={f} value={f}>{f}</option>
                  ))}
                </select>
                <div className="grid grid-cols-3 gap-1.5">
                  <label className="block text-[10px] text-[#666E7A]">
                    Size (pt)
                    <input
                      type="number"
                      min={5}
                      max={20}
                      value={spine.fontSizePt}
                      onChange={(e) =>
                        commitPages(frontPage, backPage, { ...spine, fontSizePt: Math.max(5, Math.min(20, Number(e.target.value) || 9)) })
                      }
                      className="mt-0.5 w-full rounded border border-[#E2E5EA] px-1.5 py-1 font-mono text-[11px]"
                    />
                  </label>
                  <label className="block text-[10px] text-[#666E7A]">
                    Ink
                    <input
                      type="color"
                      value={spine.color}
                      onChange={(e) => commitPages(frontPage, backPage, { ...spine, color: e.target.value })}
                      className="mt-0.5 h-[28px] w-full cursor-pointer rounded border border-[#E2E5EA] p-0.5"
                    />
                  </label>
                  <label className="block text-[10px] text-[#666E7A]">
                    BG
                    <input
                      type="color"
                      value={spine.backgroundColor}
                      onChange={(e) => commitPages(frontPage, backPage, { ...spine, backgroundColor: e.target.value })}
                      className="mt-0.5 h-[28px] w-full cursor-pointer rounded border border-[#E2E5EA] p-0.5"
                    />
                  </label>
                </div>
                <div className="flex gap-1 rounded-md bg-[#F1F2F5] p-0.5">
                  {([
                    ['top-down', 'Top → Bottom'],
                    ['bottom-up', 'Bottom → Top'],
                  ] as const).map(([dir, label]) => (
                    <button
                      key={dir}
                      type="button"
                      onClick={() => commitPages(frontPage, backPage, { ...spine, direction: dir })}
                      className={`btn-press flex-1 rounded py-1 text-[10.5px] font-medium ${
                        spine.direction === dir ? 'bg-white text-[#111315] shadow-xs' : 'text-[#4B525C]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Album Metadata sync */}
              <div className="space-y-2 p-4">
                <span className="text-[11px] font-semibold text-[#111315]">Edition details</span>
                <input
                  type="text"
                  value={cover.title}
                  placeholder="Title"
                  onChange={(e) => onUpdateCover({ ...cover, title: e.target.value, frontPage, backPage, spine }, true)}
                  className="w-full rounded-md border border-[#E2E5EA] px-2.5 py-1.5 text-[12px]"
                />
                <input
                  type="text"
                  value={cover.subtitle}
                  placeholder="Subtitle"
                  onChange={(e) => onUpdateCover({ ...cover, subtitle: e.target.value, frontPage, backPage, spine }, true)}
                  className="w-full rounded-md border border-[#E2E5EA] px-2.5 py-1.5 text-[12px]"
                />
                <input
                  type="text"
                  value={cover.author}
                  placeholder="Author / photographer"
                  onChange={(e) => onUpdateCover({ ...cover, author: e.target.value, frontPage, backPage, spine }, true)}
                  className="w-full rounded-md border border-[#E2E5EA] px-2.5 py-1.5 text-[12px]"
                />
              </div>
            </div>
          )}
        </aside>
      </div>

      {/* Bottom Album Photo Tray */}
      <div className="flex h-[86px] shrink-0 items-center gap-2 border-t border-[#E2E5EA] bg-white px-3">
        <span className="shrink-0 text-[10.5px] font-medium text-[#666E7A]">
          Photos
        </span>
        <div className="tray-scroll flex min-w-0 flex-1 items-center gap-2 overflow-x-auto py-1">
          {sortedTrayAssets.length === 0 ? (
            <span className="text-[11px] text-[#666E7A]">No photos in album yet.</span>
          ) : (
            sortedTrayAssets.map((asset) => (
              <button
                key={asset.id}
                type="button"
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData('application/x-folio-asset', asset.id);
                  e.dataTransfer.effectAllowed = 'copy';
                }}
                onClick={() => handleDropOrPlaceAsset(view === 'back' ? 'back' : activeSide, asset.id)}
                title={`Click or drag to add "${asset.fileName}"`}
                className="btn-press relative h-14 w-14 shrink-0 overflow-hidden rounded border border-[#E2E5EA] bg-[#F7F8FA] hover:border-[#1D4ED8]"
              >
                <AssetThumb asset={asset} fit="cover" className="h-full w-full" />
              </button>
            ))
          )}
        </div>
        <button
          type="button"
          onClick={() => {
            const pick = sortedTrayAssets[0];
            if (pick) handleDropOrPlaceAsset(view === 'back' ? 'back' : activeSide, pick.id);
            else onNotify('info', 'Add photos in Library first');
          }}
          className="btn-press inline-flex shrink-0 items-center gap-1 rounded-md border border-[#E2E5EA] px-2.5 py-1.5 text-[11px] font-medium text-[#111315] hover:bg-[#F1F2F5]"
        >
          <Plus className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Add photo</span>
        </button>
      </div>

      {fontPickerTarget && (
        <FontPickerModal
          label={fontPickerTarget === 'spine' ? 'Choose spine font' : 'Choose cover text font'}
          value={fontPickerTarget === 'spine' ? spine.fontFamily : selectedElement?.text?.fontFamily || settings.headingFont}
          onChange={(fontFamily) => {
            void loadGoogleFont(fontFamily);
            if (fontPickerTarget === 'spine') {
              commitPages(frontPage, backPage, { ...spine, fontFamily });
            } else if (selectedElement?.type === 'text' && selectedElement.text) {
              handleUpdatePageElement(activeSide, selectedElement.id, {
                text: { ...selectedElement.text, fontFamily },
              });
            }
          }}
          onClose={() => setFontPickerTarget(null)}
          onNotify={onNotify}
        />
      )}
    </div>
  );
}
