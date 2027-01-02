import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeftRight, Check, Crop, Lock, RotateCcw } from 'lucide-react';
import type { AlbumPage, AlbumSettings, CropRect, PageElement, PhotoAsset } from '../types/photobook';
import { computeElementEffectivePpi } from '../engine/pdfExport';
import {
  getCropZoomFactor,
  getDefaultCoverCrop,
  getFocalPointFromCrop,
  panCropRect,
  setCropZoom,
  setFocalPointCrop,
} from '../engine/cropMath';
import { AssetThumb } from './AssetThumb';
import { PageFrameOverlay, PhotoCornerOrnaments, PostageStampBorder, WashiTapeStrip } from './PageFrameOverlay';

interface SnapGuide {
  axis: 'x' | 'y';
  posMm: number;
}

interface PageCanvasProps {
  page: AlbumPage;
  pageNumber: number;
  settings: AlbumSettings;
  assetMap: Map<string, PhotoAsset>;
  scalePxPerMm: number;
  showGuides: boolean;
  isActivePage: boolean;
  selectedElementId: string | null;
  croppingElementId?: string | null;
  onSetCroppingElementId?: (elId: string | null) => void;
  onSelectPage: () => void;
  onSelectElement: (elId: string | null) => void;
  onUpdateElement: (pageId: string, elId: string, patch: Partial<PageElement>, commitHistory?: boolean) => void;
  onDropAssetOnPage?: (assetId: string, xMm: number, yMm: number) => void;
  onReplaceElementAsset?: (pageId: string, elId: string, assetId: string) => void;
  onSwapPhotoElements?: (fromPageId: string, fromElId: string, toPageId: string, toElId: string) => void;
  onDoubleClickText?: (el: PageElement) => void;
}

export function PageCanvas({
  page,
  pageNumber,
  settings,
  assetMap,
  scalePxPerMm,
  showGuides,
  isActivePage,
  selectedElementId,
  croppingElementId = null,
  onSetCroppingElementId,
  onSelectPage,
  onSelectElement,
  onUpdateElement,
  onDropAssetOnPage,
  onReplaceElementAsset,
  onSwapPhotoElements,
  onDoubleClickText,
}: PageCanvasProps) {
  const pageRef = useRef<HTMLDivElement>(null);
  const [snapGuides, setSnapGuides] = useState<SnapGuide[]>([]);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [localCropId, setLocalCropId] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [swapHoverElId, setSwapHoverElId] = useState<string | null>(null);
  const [replaceHoverElId, setReplaceHoverElId] = useState<string | null>(null);

  const activeCropId = onSetCroppingElementId ? croppingElementId : localCropId;
  const setActiveCropId = (id: string | null) => {
    if (onSetCroppingElementId) onSetCroppingElementId(id);
    else setLocalCropId(id);
  };

  // Exit crop mode on Escape or Enter
  useEffect(() => {
    if (!activeCropId || !isActivePage) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter') {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        e.preventDefault();
        setActiveCropId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeCropId, isActivePage]);

  const wPx = page.trimWidthMm * scalePxPerMm;
  const hPx = page.trimHeightMm * scalePxPerMm;
  const bleedPx = showGuides ? settings.bleedMm * scalePxPerMm : 0;

  const isRightPage = pageNumber % 2 === 1;
  const leftMarginMm = isRightPage ? settings.marginInnerMm : settings.marginOuterMm;
  const rightMarginMm = isRightPage ? settings.marginOuterMm : settings.marginInnerMm;

  const handleElementPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    el: PageElement,
    mode: 'move' | 'resize-se' | 'resize-sw' | 'resize-ne' | 'resize-nw'
  ) => {
    // Allow multi-touch pinch gestures on the canvas stage to pass through untouched
    if (!e.isPrimary) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (editingTextId === el.id) return;
    e.stopPropagation();
    onSelectPage();
    onSelectElement(el.id);

    if (el.locked || page.locked) return;

    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);

    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const startX = el.xMm;
    const startY = el.yMm;
    const startW = el.widthMm;
    const startH = el.heightMm;
    const aspect = startW / Math.max(1, startH);

    const snapXTargets = [
      page.trimWidthMm / 2,
      leftMarginMm,
      page.trimWidthMm - rightMarginMm,
      settings.safeZoneMm,
      page.trimWidthMm - settings.safeZoneMm,
    ];
    const snapYTargets = [
      page.trimHeightMm / 2,
      settings.marginTopMm,
      page.trimHeightMm - settings.marginBottomMm,
      settings.safeZoneMm,
      page.trimHeightMm - settings.safeZoneMm,
    ];
    for (const sib of page.elements) {
      if (sib.id === el.id) continue;
      snapXTargets.push(sib.xMm, sib.xMm + sib.widthMm, sib.xMm + sib.widthMm / 2);
      snapYTargets.push(sib.yMm, sib.yMm + sib.heightMm, sib.yMm + sib.heightMm / 2);
    }

    const snapTol = 2.0;
    let moved = false;
    let lastPatch: Partial<PageElement> | null = null;

    const onMove = (ev: PointerEvent) => {
      const dxMm = (ev.clientX - startClientX) / scalePxPerMm;
      const dyMm = (ev.clientY - startClientY) / scalePxPerMm;
      if (Math.abs(dxMm) > 0.25 || Math.abs(dyMm) > 0.25) moved = true;

      const activeGuides: SnapGuide[] = [];

      if (mode === 'move') {
        let nx = startX + dxMm;
        let ny = startY + dyMm;

        if (!ev.altKey) {
          for (const t of snapXTargets) {
            if (Math.abs(nx - t) < snapTol) {
              nx = t;
              activeGuides.push({ axis: 'x', posMm: t });
              break;
            }
            if (Math.abs(nx + startW - t) < snapTol) {
              nx = t - startW;
              activeGuides.push({ axis: 'x', posMm: t });
              break;
            }
            if (Math.abs(nx + startW / 2 - t) < snapTol) {
              nx = t - startW / 2;
              activeGuides.push({ axis: 'x', posMm: t });
              break;
            }
          }
          for (const t of snapYTargets) {
            if (Math.abs(ny - t) < snapTol) {
              ny = t;
              activeGuides.push({ axis: 'y', posMm: t });
              break;
            }
            if (Math.abs(ny + startH - t) < snapTol) {
              ny = t - startH;
              activeGuides.push({ axis: 'y', posMm: t });
              break;
            }
            if (Math.abs(ny + startH / 2 - t) < snapTol) {
              ny = t - startH / 2;
              activeGuides.push({ axis: 'y', posMm: t });
              break;
            }
          }
        }

        lastPatch = {
          xMm: Number(nx.toFixed(2)),
          yMm: Number(ny.toFixed(2)),
        };
      } else {
        const lockAspect = el.type === 'photo' && !ev.shiftKey;
        let nw = startW;
        let nh = startH;
        let nx = startX;
        let ny = startY;

        if (mode === 'resize-se') {
          nw = Math.max(12, startW + dxMm);
          nh = lockAspect ? nw / aspect : Math.max(8, startH + dyMm);
        } else if (mode === 'resize-sw') {
          nw = Math.max(12, startW - dxMm);
          nh = lockAspect ? nw / aspect : Math.max(8, startH + dyMm);
          nx = startX + (startW - nw);
        } else if (mode === 'resize-ne') {
          nw = Math.max(12, startW + dxMm);
          nh = lockAspect ? nw / aspect : Math.max(8, startH - dyMm);
          ny = startY + (startH - nh);
        } else if (mode === 'resize-nw') {
          nw = Math.max(12, startW - dxMm);
          nh = lockAspect ? nw / aspect : Math.max(8, startH - dyMm);
          nx = startX + (startW - nw);
          ny = startY + (startH - nh);
        }

        lastPatch = {
          xMm: Number(nx.toFixed(2)),
          yMm: Number(ny.toFixed(2)),
          widthMm: Number(nw.toFixed(2)),
          heightMm: Number(nh.toFixed(2)),
        };
      }

      setSnapGuides(activeGuides);
      if (lastPatch) {
        onUpdateElement(page.id, el.id, lastPatch, false);
      }
    };

    const onUp = () => {
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerup', onUp);
      target.removeEventListener('pointercancel', onUp);
      setSnapGuides([]);
      if (moved && lastPatch) {
        onUpdateElement(page.id, el.id, lastPatch, true);
      }
    };

    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerup', onUp);
    target.addEventListener('pointercancel', onUp);
  };

  const handleCropPanPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    el: PageElement,
    asset: PhotoAsset
  ) => {
    if (!e.isPrimary) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.stopPropagation();
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);

    const frameW = Math.max(10, el.widthMm * scalePxPerMm);
    const frameH = Math.max(10, el.heightMm * scalePxPerMm);
    const slotAr = el.widthMm / Math.max(1, el.heightMm);
    const startCrop: CropRect = el.crop ?? getDefaultCoverCrop(asset.aspectRatio, slotAr);
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    let moved = false;
    let lastCrop = startCrop;

    // Initialize crop immediately so user sees cover framing even before drag threshold
    if (!el.crop) {
      onUpdateElement(page.id, el.id, { crop: startCrop, fitMode: 'cover' }, false);
    }

    const onMove = (ev: PointerEvent) => {
      const dxPx = ev.clientX - startClientX;
      const dyPx = ev.clientY - startClientY;
      if (Math.abs(dxPx) > 1 || Math.abs(dyPx) > 1) moved = true;
      // Moving pointer right drags image right -> crop window shifts left
      const dxImg = -(dxPx / frameW) * startCrop.w;
      const dyImg = -(dyPx / frameH) * startCrop.h;
      lastCrop = panCropRect(startCrop, dxImg, dyImg);
      onUpdateElement(page.id, el.id, { crop: lastCrop, fitMode: 'cover' }, false);
    };

    const onUp = () => {
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerup', onUp);
      target.removeEventListener('pointercancel', onUp);
      if (moved) {
        onUpdateElement(page.id, el.id, { crop: lastCrop, fitMode: 'cover' }, true);
      }
    };

    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerup', onUp);
    target.addEventListener('pointercancel', onUp);
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (e.dataTransfer.types.includes('application/x-folio-asset')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      setDragOver(true);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const assetId = e.dataTransfer.getData('application/x-folio-asset');
    if (!assetId || !onDropAssetOnPage || !pageRef.current) return;
    const rect = pageRef.current.getBoundingClientRect();
    const xMm = (e.clientX - rect.left) / scalePxPerMm;
    const yMm = (e.clientY - rect.top) / scalePxPerMm;
    onDropAssetOnPage(assetId, xMm, yMm);
  };

  const sortedElements = [...page.elements].sort((a, b) => {
    const za = a.type === 'text' ? Math.max(50, a.zIndex) : a.zIndex;
    const zb = b.type === 'text' ? Math.max(50, b.zIndex) : b.zIndex;
    return za - zb;
  });

  return (
    <div
      className="relative isolate shrink-0 select-none"
      style={{
        width: wPx + bleedPx * 2,
        height: hPx + bleedPx * 2,
        padding: bleedPx,
      }}
    >
      {/* Bleed boundary */}
      {showGuides && bleedPx > 0 && (
        <div
          data-keep-paper
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundColor: page.background,
            outline: '1px dashed rgba(180, 35, 24, 0.5)',
            outlineOffset: '-1px',
          }}
        />
      )}

      {/* Main Trim Page */}
      <div
        ref={pageRef}
        data-keep-paper
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            onSelectPage();
            onSelectElement(null);
            setEditingTextId(null);
            setActiveCropId(null);
          }
        }}
        onDragOver={handleDragOver}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
        className={`relative overflow-hidden ${isActivePage ? 'ring-1 ring-[#1D4ED8]/30' : ''}`}
        style={{
          width: wPx,
          height: hPx,
          backgroundColor: page.background,
          outline: dragOver ? '2px solid #1D4ED8' : showGuides ? '1px solid rgba(17, 19, 21, 0.2)' : 'none',
          outlineOffset: '-1px',
        }}
      >
        {/* Safe zone & margin guides */}
        {showGuides && (
          <>
            <div
              className="pointer-events-none absolute border border-dashed"
              style={{
                left: settings.safeZoneMm * scalePxPerMm,
                top: settings.safeZoneMm * scalePxPerMm,
                right: settings.safeZoneMm * scalePxPerMm,
                bottom: settings.safeZoneMm * scalePxPerMm,
                borderColor: 'rgba(29, 78, 216, 0.35)',
              }}
            />
            <div
              className="pointer-events-none absolute border border-dotted"
              style={{
                left: leftMarginMm * scalePxPerMm,
                top: settings.marginTopMm * scalePxPerMm,
                right: rightMarginMm * scalePxPerMm,
                bottom: settings.marginBottomMm * scalePxPerMm,
                borderColor: 'rgba(17, 19, 21, 0.22)',
              }}
            />
          </>
        )}

        {/* Elements */}
        {sortedElements.map((el) => {
          const isSelected = selectedElementId === el.id && isActivePage;
          const x = el.xMm * scalePxPerMm;
          const y = el.yMm * scalePxPerMm;
          const w = el.widthMm * scalePxPerMm;
          const h = el.heightMm * scalePxPerMm;

          if (el.type === 'divider-line') {
            return (
              <div
                key={el.id}
                role="group"
                aria-label="Divider line"
                onPointerDown={(e) => handleElementPointerDown(e, el, 'move')}
                style={{
                  position: 'absolute',
                  left: x,
                  top: y,
                  width: Math.max(2, w),
                  height: Math.max(1, h),
                  backgroundColor: el.style.backgroundColor || settings.accentColor,
                  opacity: el.style.opacity ?? 1,
                  zIndex: el.zIndex,
                  outline: isSelected ? '1.5px solid #1D4ED8' : undefined,
                  outlineOffset: 3,
                }}
              />
            );
          }

          if (el.type === 'text' && el.text) {
            const fontPx = Math.max(6, ((el.text.fontSizePt * 25.4) / 72) * scalePxPerMm);
            const isEditing = editingTextId === el.id;

            return (
              <div
                key={el.id}
                role="group"
                aria-label="Text block"
                onPointerDown={(e) => handleElementPointerDown(e, el, 'move')}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  if (!el.locked && !page.locked) {
                    setEditingTextId(el.id);
                    onDoubleClickText?.(el);
                  }
                }}
                className={`group ${el.style.badgeShape === 'circle' ? 'flex flex-col items-center justify-center rounded-full shadow-lg' : el.style.backgroundColor ? 'flex flex-col justify-center' : ''}`}
                style={{
                  position: 'absolute',
                  left: x,
                  top: y,
                  width: w,
                  height: h,
                  zIndex: Math.max(50, el.zIndex),
                  opacity: el.style.opacity ?? 1,
                  backgroundColor: el.style.backgroundColor || undefined,
                  borderRadius: el.style.badgeShape === 'circle' ? '9999px' : (el.style.borderRadiusMm ? el.style.borderRadiusMm * scalePxPerMm : undefined),
                  border: el.style.borderWidthMm && el.style.borderWidthMm > 0
                    ? `${Math.max(1, el.style.borderWidthMm * scalePxPerMm)}px ${el.style.borderStyle ?? 'solid'} ${el.style.borderColor || '#CBD0D8'}`
                    : undefined,
                  padding: el.style.framePaddingMm ? Math.max(2, el.style.framePaddingMm * scalePxPerMm) : undefined,
                  transform: el.rotationDeg ? `rotate(${el.rotationDeg}deg)` : undefined,
                  cursor: el.locked || page.locked ? 'default' : 'move',
                  touchAction: isSelected && !el.locked && !page.locked ? 'none' : undefined,
                  outline: isSelected ? '1.5px solid #1D4ED8' : undefined,
                }}
              >
                {isEditing ? (
                  <textarea
                    autoFocus
                    value={el.text.content}
                    onChange={(e) =>
                      onUpdateElement(
                        page.id,
                        el.id,
                        { text: { ...el.text!, content: e.target.value } },
                        false
                      )
                    }
                    onBlur={() => {
                      setEditingTextId(null);
                      onUpdateElement(page.id, el.id, { text: { ...el.text! } }, true);
                    }}
                    className={`w-full resize-none bg-transparent outline-none ${el.style.badgeShape === 'circle' || el.style.backgroundColor ? '' : 'h-full'}`}
                    style={{
                      fontFamily: `"${el.text.fontFamily}", sans-serif`,
                      fontSize: fontPx,
                      fontWeight: el.text.fontWeight,
                      fontStyle: el.text.italic ? 'italic' : 'normal',
                      color: el.text.color,
                      textAlign: el.text.align,
                      lineHeight: el.text.lineHeight,
                      letterSpacing: el.text.letterSpacingEm ? `${el.text.letterSpacingEm}em` : undefined,
                    }}
                  />
                ) : (
                  <div
                    className={`w-full whitespace-pre-wrap break-words ${el.style.badgeShape === 'circle' || el.style.backgroundColor ? '' : 'h-full'}`}
                    style={{
                      fontFamily: `"${el.text.fontFamily}", sans-serif`,
                      fontSize: fontPx,
                      fontWeight: el.text.fontWeight,
                      fontStyle: el.text.italic ? 'italic' : 'normal',
                      color: el.text.color,
                      textAlign: el.text.align,
                      lineHeight: el.text.lineHeight,
                      letterSpacing: el.text.letterSpacingEm ? `${el.text.letterSpacingEm}em` : undefined,
                    }}
                  >
                    {el.text.content}
                  </div>
                )}

                {isSelected && !el.locked && !page.locked && (
                  <div
                    onPointerDown={(e) => handleElementPointerDown(e, el, 'resize-se')}
                    style={{ touchAction: 'none' }}
                    className="absolute -bottom-3 -right-3 flex h-7 w-7 cursor-nwse-resize items-center justify-center sm:-bottom-2 sm:-right-2 sm:h-4 sm:w-4"
                  >
                    <span className="h-3 w-3 rounded-[1px] border-[1.5px] border-[#1D4ED8] bg-white shadow-xs sm:h-2.5 sm:w-2.5" />
                  </div>
                )}
              </div>
            );
          }

          // Photo element
          const asset = el.assetId ? assetMap.get(el.assetId) : undefined;
          const ppi = computeElementEffectivePpi(el, asset);
          const lowPpi = ppi !== null && ppi < settings.warnPpi;

          const hasCaption = Boolean(el.showCaption && (el.caption?.trim() || el.title?.trim()));
          const captionText = el.caption?.trim() || el.title?.trim() || '';
          const captionFontPx = Math.max(6.5, ((7.8 * 25.4) / 72) * scalePxPerMm);
          const isCropping = activeCropId === el.id && isActivePage && Boolean(asset) && !el.locked && !page.locked;
          const isSwapTarget = swapHoverElId === el.id;
          const isReplaceTarget = replaceHoverElId === el.id;
          const radiusPx = el.style.borderRadiusMm ? el.style.borderRadiusMm * scalePxPerMm : 0;
          const rawBorderPx = el.style.borderWidthMm && el.style.borderWidthMm > 0
            ? Math.max(1, el.style.borderWidthMm * scalePxPerMm)
            : 0;
          const borderStyle = el.style.borderStyle ?? 'solid';
          const borderPx = borderStyle === 'double' && rawBorderPx > 0
            ? Math.max(3, rawBorderPx)
            : rawBorderPx;
          const framePadPx = el.style.framePaddingMm ? Math.max(0, el.style.framePaddingMm * scalePxPerMm) : 0;
          const frameBg = el.style.frameBackgroundColor && el.style.frameBackgroundColor !== 'transparent'
            ? el.style.frameBackgroundColor
            : undefined;
          const hasShadow = Boolean(el.style.shadow);
          const hasCorners = Boolean(el.style.cornerOrnament);
          const innerRadiusPx = Math.max(0, radiusPx - framePadPx * 0.4);
          const slotAr = el.widthMm / Math.max(1, el.heightMm);
          const currentCrop = asset ? (el.crop ?? getDefaultCoverCrop(asset.aspectRatio, slotAr)) : null;
          const currentZoom = asset ? getCropZoomFactor(el.crop, asset.aspectRatio, slotAr) : 1;
          const focal = getFocalPointFromCrop(currentCrop);

          return (
            <div
              key={el.id}
              role="group"
              aria-label={asset ? `Photo ${asset.fileName}` : 'Missing photo'}
              onPointerDown={(e) => {
                if (isCropping && asset) {
                  handleCropPanPointerDown(e, el, asset);
                } else {
                  handleElementPointerDown(e, el, 'move');
                }
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                if (!el.locked && !page.locked && asset) {
                  onSelectPage();
                  onSelectElement(el.id);
                  if (!el.crop) {
                    const initCrop = getDefaultCoverCrop(asset.aspectRatio, slotAr);
                    onUpdateElement(page.id, el.id, { crop: initCrop, fitMode: 'cover' }, false);
                  }
                  setActiveCropId(el.id);
                }
              }}
              onWheel={(e) => {
                if (!isCropping || !asset || !currentCrop) return;
                e.preventDefault();
                e.stopPropagation();
                const step = e.deltaY < 0 ? 0.14 : -0.14;
                const nextZoom = Math.max(1, Math.min(4, currentZoom + step));
                const nextCrop = setCropZoom(currentCrop, nextZoom, asset.aspectRatio, slotAr, focal);
                onUpdateElement(page.id, el.id, { crop: nextCrop, fitMode: 'cover' }, true);
              }}
              onDragOver={(e) => {
                if (el.locked || page.locked) return;
                if (e.dataTransfer.types.includes('application/x-folio-swap-element')) {
                  e.preventDefault();
                  e.stopPropagation();
                  e.dataTransfer.dropEffect = 'move';
                  setSwapHoverElId(el.id);
                } else if (e.dataTransfer.types.includes('application/x-folio-asset') && onReplaceElementAsset) {
                  e.preventDefault();
                  e.stopPropagation();
                  e.dataTransfer.dropEffect = 'copy';
                  setReplaceHoverElId(el.id);
                }
              }}
              onDragLeave={(e) => {
                if (e.currentTarget.contains(e.relatedTarget as Node)) return;
                if (swapHoverElId === el.id) setSwapHoverElId(null);
                if (replaceHoverElId === el.id) setReplaceHoverElId(null);
              }}
              onDrop={(e) => {
                const swapRaw = e.dataTransfer.getData('application/x-folio-swap-element');
                const assetId = e.dataTransfer.getData('application/x-folio-asset');
                setSwapHoverElId(null);
                setReplaceHoverElId(null);
                if (swapRaw && onSwapPhotoElements) {
                  e.preventDefault();
                  e.stopPropagation();
                  try {
                    const parsed = JSON.parse(swapRaw) as { pageId: string; elementId: string };
                    if (parsed.pageId !== page.id || parsed.elementId !== el.id) {
                      onSwapPhotoElements(parsed.pageId, parsed.elementId, page.id, el.id);
                    }
                  } catch {
                    // ignore invalid payload
                  }
                  return;
                }
                if (assetId && onReplaceElementAsset && !el.locked && !page.locked) {
                  e.preventDefault();
                  e.stopPropagation();
                  onReplaceElementAsset(page.id, el.id, assetId);
                }
              }}
              className="group flex flex-col"
              style={{
                position: 'absolute',
                left: x,
                top: y,
                width: w,
                height: h,
                zIndex: isCropping ? Math.max(90, el.zIndex) : el.zIndex,
                opacity: el.style.opacity ?? 1,
                transform: el.rotationDeg ? `rotate(${el.rotationDeg}deg)` : undefined,
                cursor: el.locked || page.locked ? 'default' : isCropping ? 'grab' : 'move',
                touchAction: (isSelected || isCropping) && !el.locked && !page.locked ? 'none' : undefined,
                outline: isSwapTarget || isReplaceTarget
                  ? '2.5px solid #1D4ED8'
                  : isCropping
                    ? '2px solid #1D4ED8'
                    : isSelected
                      ? '1.5px solid #1D4ED8'
                      : lowPpi && showGuides
                        ? '1px solid rgba(181, 71, 8, 0.75)'
                        : undefined,
                outlineOffset: isSwapTarget || isReplaceTarget ? 2 : 0,
              }}
            >
              {asset ? (
                <div
                  className="relative flex min-h-0 flex-1"
                  style={{
                    padding: framePadPx || undefined,
                    backgroundColor: frameBg,
                    borderRadius: radiusPx || undefined,
                    border: borderPx
                      ? `${borderPx}px ${borderStyle} ${el.style.borderColor || '#CBD0D8'}`
                      : undefined,
                    boxShadow: hasShadow
                      ? '0 8px 22px rgba(17, 19, 21, 0.16), 0 2px 6px rgba(17, 19, 21, 0.08)'
                      : undefined,
                  }}
                >
                  <div
                    className="relative min-h-0 flex-1 overflow-hidden"
                    style={{
                      borderRadius: innerRadiusPx || undefined,
                    }}
                  >
                    <AssetThumb
                      asset={asset}
                      crop={el.crop}
                      fit={el.crop || el.fitMode === 'cover' ? 'cover' : 'contain'}
                      className="h-full w-full"
                      priority
                    />

                    {/* Crop mode rule-of-thirds overlay + focal point crosshair */}
                    {isCropping && currentCrop && (
                      <>
                        <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
                          <div className="border-b border-r border-white/55" />
                          <div className="border-b border-r border-white/55" />
                          <div className="border-b border-white/55" />
                          <div className="border-b border-r border-white/55" />
                          <div className="border-b border-r border-white/55" />
                          <div className="border-b border-white/55" />
                          <div className="border-r border-white/55" />
                          <div className="border-r border-white/55" />
                          <div />
                        </div>
                        <div
                          className="pointer-events-none absolute h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-[#1D4ED8]/80 shadow-md"
                          style={{ left: '50%', top: '50%' }}
                          title="Focal center (drag image to frame)"
                        >
                          <span className="absolute left-1/2 top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white" />
                        </div>
                      </>
                    )}

                    {/* Drop target hint overlays */}
                    {(isSwapTarget || isReplaceTarget) && (
                      <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#1D4ED8]/35 text-[11px] font-semibold text-white backdrop-blur-[1px]">
                        <span className="rounded bg-[#1D4ED8] px-2 py-0.5 shadow-sm">
                          {isSwapTarget ? 'Drop to swap' : 'Drop to replace'}
                        </span>
                      </div>
                    )}
                  </div>

                  {hasCorners && (
                    <PhotoCornerOrnaments
                      color={el.style.borderColor && el.style.borderColor !== '#CBD0D8' ? el.style.borderColor : '#23201B'}
                      sizePx={Math.max(7, 3.8 * scalePxPerMm)}
                    />
                  )}
                  {el.style.scallopedBorder && (
                    <PostageStampBorder
                      pageBgColor={page.background}
                      widthPx={w}
                      heightPx={hasCaption ? Math.max(12, h - (el.captionHeightMm ?? 8) * scalePxPerMm) : h}
                      scalePxPerMm={scalePxPerMm}
                    />
                  )}
                  {el.style.tapeColor && (
                    <WashiTapeStrip color={el.style.tapeColor} widthPx={w} />
                  )}
                </div>
              ) : (
                <div className="flex min-h-0 flex-1 items-center justify-center bg-[#ECEEF1] text-[10px] text-[#666E7A]">
                  Missing
                </div>
              )}

              {/* Inline multi-line caption / description contained inside element bounds */}
              {hasCaption && (
                <div
                  className="pointer-events-none shrink-0 whitespace-pre-wrap break-words leading-snug"
                  style={{
                    paddingTop: Math.max(2, 1.3 * scalePxPerMm),
                    maxHeight: Math.max(18, h * 0.34),
                    overflow: 'hidden',
                    fontFamily: `"${settings.bodyFont}", sans-serif`,
                    fontSize: captionFontPx,
                    fontStyle: 'italic',
                    color: settings.textColor,
                    opacity: 0.8,
                  }}
                >
                  {captionText}
                </div>
              )}

              {/* Hover/Selected Swap + Crop micro-toolbar */}
              {!isCropping && !el.locked && !page.locked && asset && (
                <div
                  className={`absolute left-1 top-1 z-20 flex items-center gap-1 transition-opacity ${
                    isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                  }`}
                >
                  {onSwapPhotoElements && (
                    <button
                      type="button"
                      draggable
                      onPointerDown={(e) => e.stopPropagation()}
                      onDragStart={(e) => {
                        e.stopPropagation();
                        e.dataTransfer.setData(
                          'application/x-folio-swap-element',
                          JSON.stringify({ pageId: page.id, elementId: el.id })
                        );
                        e.dataTransfer.effectAllowed = 'move';
                      }}
                      title="Drag onto another photo frame to swap"
                      aria-label="Drag to swap photo"
                      className="flex h-6 items-center gap-1 rounded-[3px] bg-[#1E222A]/90 px-1.5 text-[9.5px] font-medium text-white shadow-sm hover:bg-[#1D4ED8]"
                    >
                      <ArrowLeftRight className="h-2.5 w-2.5" strokeWidth={2.2} />
                      <span className="hidden sm:inline">Swap</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectPage();
                      onSelectElement(el.id);
                      if (!el.crop) {
                        const initCrop = getDefaultCoverCrop(asset.aspectRatio, slotAr);
                        onUpdateElement(page.id, el.id, { crop: initCrop, fitMode: 'cover' }, false);
                      }
                      setActiveCropId(el.id);
                    }}
                    title="Crop, pan & zoom inside frame (double-click)"
                    aria-label="Crop photo"
                    className="flex h-6 items-center gap-1 rounded-[3px] bg-[#1E222A]/90 px-1.5 text-[9.5px] font-medium text-white shadow-sm hover:bg-[#1D4ED8]"
                  >
                    <Crop className="h-2.5 w-2.5" strokeWidth={2.2} />
                  </button>
                </div>
              )}

              {/* Floating Crop Bar */}
              {isCropping && asset && currentCrop && (
                <div
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => e.stopPropagation()}
                  className={`absolute left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-md border border-white/15 bg-[#1E222A] px-2.5 py-1.5 text-[11px] text-white shadow-xl ${
                    y + h + 46 > hPx ? '-top-11' : '-bottom-11'
                  }`}
                >
                  <span className="font-mono text-[10px] text-white/75 tabular-nums">
                    {Math.round(currentZoom * 100)}%
                  </span>
                  <input
                    type="range"
                    min={1}
                    max={4}
                    step={0.05}
                    aria-label="Crop zoom"
                    value={currentZoom}
                    onChange={(e) => {
                      const z = Number(e.target.value);
                      const next = setCropZoom(currentCrop, z, asset.aspectRatio, slotAr, focal);
                      onUpdateElement(page.id, el.id, { crop: next, fitMode: 'cover' }, false);
                    }}
                    onPointerUp={() => {
                      onUpdateElement(page.id, el.id, { crop: currentCrop, fitMode: 'cover' }, true);
                    }}
                    className="h-1.5 w-20 accent-[#60A5FA]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const reset = setFocalPointCrop(getDefaultCoverCrop(asset.aspectRatio, slotAr), 0.5, 0.5);
                      onUpdateElement(page.id, el.id, { crop: reset, fitMode: 'cover' }, true);
                    }}
                    title="Reset crop"
                    aria-label="Reset crop"
                    className="rounded p-1 text-white/80 hover:bg-white/15 hover:text-white"
                  >
                    <RotateCcw className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveCropId(null)}
                    className="inline-flex items-center gap-1 rounded bg-[#1D4ED8] px-2 py-0.5 text-[10.5px] font-medium text-white hover:bg-[#2563EB]"
                  >
                    <Check className="h-3 w-3" />
                    Done
                  </button>
                </div>
              )}

              {/* Locked indicator when selected */}
              {el.locked && (isSelected || showGuides) && (
                <div className="pointer-events-none absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-[2px] bg-[#111315]/85 text-white">
                  <Lock className="h-2.5 w-2.5" strokeWidth={2} />
                </div>
              )}

              {/* Low PPI warning */}
              {lowPpi && (isSelected || showGuides) && ppi !== null && (
                <div className="pointer-events-none absolute bottom-1 left-1 inline-flex items-center gap-1 rounded-[2px] bg-[#B54708]/95 px-1.5 py-0.5 font-mono text-[9px] text-white tabular-nums">
                  <AlertTriangle className="h-2.5 w-2.5" strokeWidth={2} />
                  {Math.round(ppi)} PPI
                </div>
              )}

              {/* Selection corner handles (hidden during crop mode) */}
              {isSelected && !isCropping && !el.locked && !page.locked && (
                <>
                  <div
                    onPointerDown={(e) => handleElementPointerDown(e, el, 'resize-nw')}
                    style={{ touchAction: 'none' }}
                    className="absolute -left-3.5 -top-3.5 flex h-7 w-7 cursor-nwse-resize items-center justify-center sm:-left-2 sm:-top-2 sm:h-4 sm:w-4"
                  >
                    <span className="h-3 w-3 rounded-[1px] border-[1.5px] border-[#1D4ED8] bg-white shadow-xs sm:h-2.5 sm:w-2.5" />
                  </div>
                  <div
                    onPointerDown={(e) => handleElementPointerDown(e, el, 'resize-ne')}
                    style={{ touchAction: 'none' }}
                    className="absolute -right-3.5 -top-3.5 flex h-7 w-7 cursor-nesw-resize items-center justify-center sm:-right-2 sm:-top-2 sm:h-4 sm:w-4"
                  >
                    <span className="h-3 w-3 rounded-[1px] border-[1.5px] border-[#1D4ED8] bg-white shadow-xs sm:h-2.5 sm:w-2.5" />
                  </div>
                  <div
                    onPointerDown={(e) => handleElementPointerDown(e, el, 'resize-sw')}
                    style={{ touchAction: 'none' }}
                    className="absolute -bottom-3.5 -left-3.5 flex h-7 w-7 cursor-nesw-resize items-center justify-center sm:-bottom-2 sm:-left-2 sm:h-4 sm:w-4"
                  >
                    <span className="h-3 w-3 rounded-[1px] border-[1.5px] border-[#1D4ED8] bg-white shadow-xs sm:h-2.5 sm:w-2.5" />
                  </div>
                  <div
                    onPointerDown={(e) => handleElementPointerDown(e, el, 'resize-se')}
                    style={{ touchAction: 'none' }}
                    className="absolute -bottom-3.5 -right-3.5 flex h-7 w-7 cursor-nwse-resize items-center justify-center sm:-bottom-2 sm:-right-2 sm:h-4 sm:w-4"
                  >
                    <span className="h-3 w-3 rounded-[1px] border-[1.5px] border-[#1D4ED8] bg-white shadow-xs sm:h-2.5 sm:w-2.5" />
                  </div>
                </>
              )}
            </div>
          );
        })}

        {/* Decorative Page Border Frame */}
        <PageFrameOverlay
          frame={page.frame}
          widthMm={page.trimWidthMm}
          heightMm={page.trimHeightMm}
          scalePxPerMm={scalePxPerMm}
        />

        {/* Active Snap Guides */}
        {snapGuides.map((g, i) =>
          g.axis === 'x' ? (
            <div
              key={i}
              className="pointer-events-none absolute bottom-0 top-0 w-px bg-[#1D4ED8]"
              style={{ left: g.posMm * scalePxPerMm, zIndex: 999 }}
            />
          ) : (
            <div
              key={i}
              className="pointer-events-none absolute left-0 right-0 h-px bg-[#1D4ED8]"
              style={{ top: g.posMm * scalePxPerMm, zIndex: 999 }}
            />
          )
        )}

        {/* Page Number */}
        {settings.showPageNumbers && page.kind === 'content' && !page.fullBleed && (
          <div
            className="pointer-events-none absolute font-mono tabular-nums"
            style={{
              bottom: Math.max(6, settings.marginBottomMm * 0.42) * scalePxPerMm,
              right: isRightPage ? settings.marginOuterMm * scalePxPerMm : undefined,
              left: !isRightPage ? settings.marginOuterMm * scalePxPerMm : undefined,
              fontSize: Math.max(7, ((7.5 * 25.4) / 72) * scalePxPerMm),
              color: settings.textColor,
              opacity: 0.5,
            }}
          >
            {pageNumber}
          </div>
        )}

        {/* Locked page mark */}
        {page.locked && (
          <div className="pointer-events-none absolute right-2 top-2 inline-flex items-center gap-1 rounded-[2px] bg-[#111315]/85 px-1.5 py-0.5 text-[10px] font-medium text-white">
            <Lock className="h-2.5 w-2.5" strokeWidth={2} />
            Locked
          </div>
        )}
      </div>
    </div>
  );
}
