import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Columns2,
  Grid,
  Maximize2,
  Minimize2,
  Square,
  X,
} from 'lucide-react';
import type { AlbumPage, AlbumProject, PhotoAsset } from '../types/photobook';
import { AssetThumb } from './AssetThumb';
import { PageFrameOverlay, PhotoCornerOrnaments, PostageStampBorder, WashiTapeStrip } from './PageFrameOverlay';

interface FullscreenPreviewProps {
  project: AlbumProject;
  assetMap: Map<string, PhotoAsset>;
  initialPageIndex?: number;
  onClose: () => void;
}

type PreviewSlide =
  | { kind: 'front-cover'; label: string }
  | { kind: 'back-cover'; label: string }
  | { kind: 'single'; page: AlbumPage; pageNumber: number; label: string }
  | { kind: 'spread'; left: AlbumPage; right: AlbumPage | null; leftNumber: number; label: string };

export function FullscreenPreview({
  project,
  assetMap,
  initialPageIndex = 0,
  onClose,
}: FullscreenPreviewProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({ width: 1200, height: 760 });
  const [viewMode, setViewMode] = useState<'spread' | 'single'>('spread');
  const [showFilmstrip, setShowFilmstrip] = useState(false);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);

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

  const slides = useMemo<PreviewSlide[]>(() => {
    const out: PreviewSlide[] = [{ kind: 'front-cover', label: 'Front cover' }];
    const pages = project.pages;
    if (viewMode === 'spread') {
      for (let i = 0; i < pages.length; i += 2) {
        const left = pages[i];
        const right = pages[i + 1] ?? null;
        out.push({
          kind: 'spread',
          left,
          right,
          leftNumber: i + 1,
          label: right ? `Pages ${i + 1}–${i + 2}` : `Page ${i + 1}`,
        });
      }
    } else {
      pages.forEach((p, idx) => {
        out.push({ kind: 'single', page: p, pageNumber: idx + 1, label: `Page ${idx + 1}` });
      });
    }
    out.push({ kind: 'back-cover', label: 'Back cover' });
    return out;
  }, [project.pages, viewMode]);

  const [slideIdx, setSlideIdx] = useState(() => {
    if (project.pages.length === 0) return 0;
    return viewMode === 'spread' ? Math.floor(initialPageIndex / 2) + 1 : initialPageIndex + 1;
  });

  useEffect(() => {
    setSlideIdx((i) => Math.max(0, Math.min(slides.length - 1, i)));
  }, [slides.length]);

  useEffect(() => {
    const onFsChange = () => setIsNativeFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (document.fullscreenElement) {
          void document.exitFullscreen().catch(() => {});
        }
        onClose();
      } else if (e.key === 'ArrowRight' || e.key === ' ') {
        e.preventDefault();
        setSlideIdx((i) => Math.min(slides.length - 1, i + 1));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setSlideIdx((i) => Math.max(0, i - 1));
      } else if (e.key === 'Home') {
        e.preventDefault();
        setSlideIdx(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        setSlideIdx(slides.length - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, slides.length]);

  const toggleNativeFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (rootRef.current?.requestFullscreen) {
        await rootRef.current.requestFullscreen();
      }
    } catch {
      // Fallback stays full-viewport CSS overlay
    }
  };

  const slide = slides[slideIdx] ?? slides[0];
  const { settings, cover } = project;
  const frontAsset = cover.coverAssetId ? assetMap.get(cover.coverAssetId) ?? null : null;
  const backAsset = cover.backCoverAssetId ? assetMap.get(cover.backCoverAssetId) ?? null : null;

  // Compute exact mm -> px scale from actual page trim dimensions so Fullscreen Preview
  // matches PageCanvas and exported PDF proportions identically (e.g. A5 portrait stays true A5 portrait).
  const activeTrimW =
    slide.kind === 'single'
      ? slide.page.trimWidthMm
      : slide.kind === 'spread'
        ? slide.left.trimWidthMm
        : settings.trimWidthMm;
  const activeTrimH =
    slide.kind === 'single'
      ? slide.page.trimHeightMm
      : slide.kind === 'spread'
        ? slide.left.trimHeightMm
        : settings.trimHeightMm;
  const rightTrimW = slide.kind === 'spread' ? (slide.right?.trimWidthMm ?? activeTrimW) : 0;
  const targetWmm = slide.kind === 'spread' ? activeTrimW + rightTrimW : activeTrimW;
  const targetHmm = activeTrimH;
  const padX = stageSize.width < 640 ? 92 : 144;
  const padY = stageSize.height < 640 ? 40 : 64;
  const availW = Math.max(180, stageSize.width - padX);
  const availH = Math.max(180, stageSize.height - padY);
  const scalePxPerMm = Math.max(0.4, Math.min(8, Math.min(availW / Math.max(1, targetWmm), availH / Math.max(1, targetHmm))));

  const singleWPx = Math.round(activeTrimW * scalePxPerMm);
  const singleHPx = Math.round(activeTrimH * scalePxPerMm);
  const rightWPx = Math.round(rightTrimW * scalePxPerMm);

  const renderPage = (page: AlbumPage, pageNumber: number, pageScale: number) => {
    const isRightPage = pageNumber % 2 === 1;
    const captionFontPx = Math.max(6.5, ((7.8 * 25.4) / 72) * pageScale);
    return (
      <div
        data-keep-paper
        className="relative h-full w-full overflow-hidden"
        style={{ backgroundColor: page.background }}
      >
        {[...page.elements]
          .sort((a, b) => {
            const za = a.type === 'text' ? Math.max(50, a.zIndex) : a.zIndex;
            const zb = b.type === 'text' ? Math.max(50, b.zIndex) : b.zIndex;
            return za - zb;
          })
          .map((el) => {
            const leftPx = el.xMm * pageScale;
            const topPx = el.yMm * pageScale;
            const widthPx = el.widthMm * pageScale;
            const heightPx = el.heightMm * pageScale;

            if (el.type === 'divider-line') {
              return (
                <div
                  key={el.id}
                  style={{
                    position: 'absolute',
                    left: leftPx,
                    top: topPx,
                    width: Math.max(2, widthPx),
                    height: Math.max(1, heightPx),
                    backgroundColor: el.style.backgroundColor || settings.accentColor,
                    opacity: el.style.opacity ?? 1,
                    zIndex: el.zIndex,
                  }}
                />
              );
            }

            if (el.type === 'text' && el.text) {
              const fontPx = Math.max(4, ((el.text.fontSizePt * 25.4) / 72) * pageScale);
              const isCircle = el.style.badgeShape === 'circle';
              const hasBg = Boolean(el.style.backgroundColor);
              return (
                <div
                  key={el.id}
                  className={`whitespace-pre-wrap break-words ${isCircle ? 'flex flex-col items-center justify-center rounded-full shadow-lg' : hasBg ? 'flex flex-col justify-center' : ''}`}
                  style={{
                    position: 'absolute',
                    left: leftPx,
                    top: topPx,
                    width: widthPx,
                    height: heightPx,
                    zIndex: Math.max(50, el.zIndex),
                    opacity: el.style.opacity ?? 1,
                    backgroundColor: el.style.backgroundColor || undefined,
                    borderRadius: isCircle ? '9999px' : (el.style.borderRadiusMm ? el.style.borderRadiusMm * pageScale : undefined),
                    padding: el.style.framePaddingMm ? Math.max(2, el.style.framePaddingMm * pageScale) : undefined,
                    transform: el.rotationDeg ? `rotate(${el.rotationDeg}deg)` : undefined,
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
              );
            }

            if (el.type === 'photo' && el.assetId) {
              const asset = assetMap.get(el.assetId);
              if (!asset) return null;
              const hasCaption = Boolean(el.showCaption && (el.caption?.trim() || el.title?.trim()));
              const captionText = el.caption?.trim() || el.title?.trim() || '';
              const radiusPx = el.style.borderRadiusMm ? el.style.borderRadiusMm * pageScale : 0;
              const rawBorderPx = el.style.borderWidthMm && el.style.borderWidthMm > 0
                ? Math.max(1, el.style.borderWidthMm * pageScale)
                : 0;
              const borderStyle = el.style.borderStyle ?? 'solid';
              const borderPx = borderStyle === 'double' && rawBorderPx > 0
                ? Math.max(3, rawBorderPx)
                : rawBorderPx;
              const framePadPx = el.style.framePaddingMm ? Math.max(0, el.style.framePaddingMm * pageScale) : 0;
              const frameBg = el.style.frameBackgroundColor && el.style.frameBackgroundColor !== 'transparent'
                ? el.style.frameBackgroundColor
                : undefined;
              const hasShadow = Boolean(el.style.shadow);
              const hasCorners = Boolean(el.style.cornerOrnament);
              const innerRadiusPx = Math.max(0, radiusPx - framePadPx * 0.4);
              return (
                <div
                  key={el.id}
                  className="flex flex-col"
                  style={{
                    position: 'absolute',
                    left: leftPx,
                    top: topPx,
                    width: widthPx,
                    height: heightPx,
                    zIndex: el.zIndex,
                    opacity: el.style.opacity ?? 1,
                    transform: el.rotationDeg ? `rotate(${el.rotationDeg}deg)` : undefined,
                  }}
                >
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
                      className="min-h-0 flex-1 overflow-hidden"
                      style={{ borderRadius: innerRadiusPx || undefined }}
                    >
                      <AssetThumb
                        asset={asset}
                        crop={el.crop}
                        fit={el.crop || el.fitMode === 'cover' ? 'cover' : 'contain'}
                        className="h-full w-full"
                        priority
                      />
                    </div>
                    {hasCorners && (
                      <PhotoCornerOrnaments
                        color={el.style.borderColor && el.style.borderColor !== '#CBD0D8' ? el.style.borderColor : '#23201B'}
                        sizePx={Math.max(7, 3.8 * pageScale)}
                      />
                    )}
                    {el.style.scallopedBorder && (
                      <PostageStampBorder
                        pageBgColor={page.background}
                        widthPx={widthPx}
                        heightPx={hasCaption ? Math.max(12, heightPx - (el.captionHeightMm ?? 8) * pageScale) : heightPx}
                        scalePxPerMm={pageScale}
                      />
                    )}
                    {el.style.tapeColor && (
                      <WashiTapeStrip color={el.style.tapeColor} widthPx={widthPx} />
                    )}
                  </div>
                  {hasCaption && (
                    <div
                      className="shrink-0 overflow-hidden whitespace-pre-wrap break-words leading-snug"
                      style={{
                        paddingTop: Math.max(2, 1.3 * pageScale),
                        maxHeight: Math.max(18, heightPx * 0.34),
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
                </div>
              );
            }
            return null;
          })}

        <PageFrameOverlay
          frame={page.frame}
          widthMm={page.trimWidthMm}
          heightMm={page.trimHeightMm}
          scalePxPerMm={pageScale}
        />

        {settings.showPageNumbers && page.kind === 'content' && !page.fullBleed && (
          <span
            className="pointer-events-none absolute font-mono tabular-nums"
            style={{
              bottom: Math.max(6, settings.marginBottomMm * 0.42) * pageScale,
              right: isRightPage ? settings.marginOuterMm * pageScale : undefined,
              left: !isRightPage ? settings.marginOuterMm * pageScale : undefined,
              fontSize: Math.max(7, ((8.5 * 25.4) / 72) * pageScale),
              color: settings.textColor,
              opacity: 0.5,
            }}
          >
            {pageNumber}
          </span>
        )}
      </div>
    );
  };

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label="Full-screen album preview"
      className="animate-fade-in fixed inset-0 z-50 flex flex-col bg-[#0F1115] text-white"
    >
      {/* Top Bar */}
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-white/10 px-5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="truncate text-[13px] font-semibold tracking-[-0.01em]">{project.name}</span>
          <span className="text-white/25" aria-hidden="true">·</span>
          <span className="min-w-[92px] font-mono text-[11px] text-white/65 tabular-nums">
            {slide.label}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-0.5 rounded-md bg-white/10 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('single')}
              className={`inline-flex min-w-[72px] items-center justify-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-medium ${
                viewMode === 'single' ? 'bg-white text-[#111315]' : 'text-white/75 hover:text-white'
              }`}
            >
              <Square className="h-3 w-3" strokeWidth={1.75} />
              Single
            </button>
            <button
              type="button"
              onClick={() => setViewMode('spread')}
              className={`inline-flex min-w-[72px] items-center justify-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-medium ${
                viewMode === 'spread' ? 'bg-white text-[#111315]' : 'text-white/75 hover:text-white'
              }`}
            >
              <Columns2 className="h-3 w-3" strokeWidth={1.75} />
              Spread
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowFilmstrip((v) => !v)}
            aria-pressed={showFilmstrip}
            title="Toggle page strip"
            className={`rounded-md p-1.5 ${showFilmstrip ? 'bg-white/20 text-white' : 'text-white/70 hover:bg-white/10 hover:text-white'}`}
          >
            <Grid className="h-4 w-4" strokeWidth={1.75} />
          </button>

          <button
            type="button"
            onClick={() => void toggleNativeFullscreen()}
            title={isNativeFullscreen ? 'Exit fullscreen' : 'Enter browser fullscreen'}
            className="rounded-md p-1.5 text-white/70 hover:bg-white/10 hover:text-white"
          >
            {isNativeFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            className="inline-flex items-center gap-1.5 rounded-md bg-white/10 px-2.5 py-1.5 text-[12px] font-medium text-white hover:bg-white/20"
          >
            <X className="h-3.5 w-3.5" />
            Close
          </button>
        </div>
      </div>

      {/* Main Gallery Stage */}
      <div ref={stageRef} className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-6 sm:p-10">
        <button
          type="button"
          disabled={slideIdx <= 0}
          onClick={() => setSlideIdx((i) => Math.max(0, i - 1))}
          aria-label="Previous slide"
          className="btn-press absolute left-4 z-20 flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 disabled:opacity-20"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>

        {slide.kind === 'front-cover' && (
          cover.frontPage ? (
            <div
              className="shrink-0 overflow-hidden shadow-2xl"
              style={{
                width: singleWPx,
                height: singleHPx,
              }}
            >
              {renderPage(
                cover.frontPage,
                1,
                Math.min(
                  singleWPx / Math.max(1, cover.frontPage.trimWidthMm),
                  singleHPx / Math.max(1, cover.frontPage.trimHeightMm)
                )
              )}
            </div>
          ) : (
          <div
            data-keep-paper
            className="relative flex shrink-0 flex-col items-center justify-between overflow-hidden shadow-2xl"
            style={{
              width: singleWPx,
              height: singleHPx,
              backgroundColor: cover.backgroundColor,
              color: cover.textColor,
              containerType: 'inline-size',
            }}
          >
            {cover.layout === 'split' ? (
              <div className="grid h-full w-full grid-cols-2">
                <div className="flex items-center justify-center bg-black/[0.06] p-4">
                  {frontAsset && <AssetThumb asset={frontAsset} fit="contain" className="max-h-full max-w-full" />}
                </div>
                <div className="flex flex-col items-start justify-center p-8 text-left">
                  <h2
                    className="text-[clamp(18px,6cqw,42px)] font-medium leading-tight"
                    style={{ fontFamily: `"${settings.headingFont}", sans-serif` }}
                  >
                    {cover.title || project.name}
                  </h2>
                  {cover.subtitle && (
                    <p
                      className="mt-2 text-[clamp(10px,2.4cqw,16px)] opacity-75"
                      style={{ fontFamily: `"${settings.bodyFont}", sans-serif` }}
                    >
                      {cover.subtitle}
                    </p>
                  )}
                  {cover.author && (
                    <p className="mt-6 text-[clamp(8px,1.8cqw,12px)] tracking-[0.14em] opacity-65">
                      {cover.author.toUpperCase()}
                    </p>
                  )}
                </div>
              </div>
            ) : cover.layout === 'full-bleed-safe' && frontAsset ? (
              <>
                <AssetThumb asset={frontAsset} fit="cover" className="absolute inset-0 h-full w-full" />
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent p-10 text-center text-white">
                  <h2
                    className="text-[clamp(20px,6.5cqw,46px)] font-medium leading-tight"
                    style={{ fontFamily: `"${settings.headingFont}", sans-serif` }}
                  >
                    {cover.title || project.name}
                  </h2>
                  {cover.subtitle && (
                    <p
                      className="mt-2 text-[clamp(10px,2.5cqw,16px)] opacity-85"
                      style={{ fontFamily: `"${settings.bodyFont}", sans-serif` }}
                    >
                      {cover.subtitle}
                    </p>
                  )}
                  {cover.author && (
                    <p className="mt-3 text-[clamp(8px,1.8cqw,12px)] tracking-[0.14em] opacity-75">
                      {cover.author.toUpperCase()}
                    </p>
                  )}
                </div>
              </>
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-between p-[9%] text-center">
                {cover.layout !== 'typographic' && frontAsset && (
                  <div className="flex w-full flex-1 items-center justify-center overflow-hidden pb-6">
                    <AssetThumb asset={frontAsset} fit="contain" className="max-h-full max-w-full" />
                  </div>
                )}
                <div className={cover.layout === 'typographic' ? 'my-auto' : ''}>
                  <h2
                    className="text-[clamp(20px,6.2cqw,44px)] font-medium leading-tight"
                    style={{ fontFamily: `"${settings.headingFont}", sans-serif` }}
                  >
                    {cover.title || project.name}
                  </h2>
                  {cover.subtitle && (
                    <p
                      className="mt-2 text-[clamp(10px,2.4cqw,16px)] opacity-75"
                      style={{ fontFamily: `"${settings.bodyFont}", sans-serif` }}
                    >
                      {cover.subtitle}
                    </p>
                  )}
                </div>
                {cover.author && (
                  <p className="mt-4 text-[clamp(8px,1.8cqw,12px)] tracking-[0.14em] opacity-65">
                    {cover.author.toUpperCase()}
                  </p>
                )}
              </div>
            )}
          </div>
          )
        )}

        {slide.kind === 'back-cover' && (
          cover.backPage ? (
            <div
              className="shrink-0 overflow-hidden shadow-2xl"
              style={{
                width: singleWPx,
                height: singleHPx,
              }}
            >
              {renderPage(
                cover.backPage,
                2,
                Math.min(
                  singleWPx / Math.max(1, cover.backPage.trimWidthMm),
                  singleHPx / Math.max(1, cover.backPage.trimHeightMm)
                )
              )}
            </div>
          ) : (
          <div
            data-keep-paper
            className="flex shrink-0 flex-col items-center justify-center overflow-hidden p-[10%] text-center shadow-2xl"
            style={{
              width: singleWPx,
              height: singleHPx,
              backgroundColor: cover.backgroundColor,
              color: cover.textColor,
              containerType: 'inline-size',
            }}
          >
            {backAsset && (
              <div className="mb-6 flex max-h-[38%] w-full max-w-[56%] items-center justify-center overflow-hidden">
                <AssetThumb asset={backAsset} fit="contain" className="max-h-full max-w-full" />
              </div>
            )}
            {cover.backCoverTitle && (
              <h3
                className="mb-2 text-[clamp(14px,3.6cqw,26px)] font-medium"
                style={{ fontFamily: `"${settings.headingFont}", sans-serif` }}
              >
                {cover.backCoverTitle}
              </h3>
            )}
            <p
              className="max-w-[75%] whitespace-pre-wrap text-[clamp(10px,2.2cqw,15px)] leading-relaxed italic opacity-78"
              style={{ fontFamily: `"${settings.bodyFont}", sans-serif` }}
            >
              {cover.backBlurbs || project.name}
            </p>
          </div>
          )
        )}

        {slide.kind === 'single' && (
          <div
            className="shrink-0 overflow-hidden shadow-2xl"
            style={{
              width: singleWPx,
              height: singleHPx,
            }}
          >
            {renderPage(slide.page, slide.pageNumber, scalePxPerMm)}
          </div>
        )}

        {slide.kind === 'spread' && (
          <div
            className="relative flex shrink-0 overflow-hidden shadow-2xl"
            style={{
              width: singleWPx + rightWPx,
              height: singleHPx,
            }}
          >
            <div className="relative h-full shrink-0" style={{ width: singleWPx }}>
              {renderPage(slide.left, slide.leftNumber, scalePxPerMm)}
            </div>
            <div
              className="spine-crease pointer-events-none absolute inset-y-0 z-10 w-10"
              style={{ left: singleWPx, transform: 'translateX(-50%)' }}
            />
            <div className="relative h-full shrink-0" style={{ width: rightWPx }}>
              {slide.right ? (
                renderPage(slide.right, slide.leftNumber + 1, scalePxPerMm)
              ) : (
                <div className="h-full w-full bg-[#E5E7EB]/20" />
              )}
            </div>
          </div>
        )}

        <button
          type="button"
          disabled={slideIdx >= slides.length - 1}
          onClick={() => setSlideIdx((i) => Math.min(slides.length - 1, i + 1))}
          aria-label="Next slide"
          className="btn-press absolute right-4 z-20 flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 disabled:opacity-20"
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>

      {/* Optional thumbnail scrubber */}
      {showFilmstrip && (
        <div className="tray-scroll flex shrink-0 items-center gap-2 overflow-x-auto border-t border-white/10 bg-[#14171D] px-5 py-2.5">
          {slides.map((s, idx) => (
            <button
              key={`${s.kind}-${idx}`}
              type="button"
              onClick={() => setSlideIdx(idx)}
              className={`shrink-0 rounded px-2.5 py-1.5 font-mono text-[10px] tabular-nums transition-colors ${
                idx === slideIdx ? 'bg-white text-[#111315] font-medium' : 'bg-white/10 text-white/75 hover:bg-white/20'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      )}

      {/* Fixed Bottom Navigation */}
      <div className="flex h-11 shrink-0 items-center justify-center gap-4 border-t border-white/10 bg-[#0F1115] px-5">
        <span className="font-mono text-[11px] text-white/60 tabular-nums">
          {slideIdx + 1} / {slides.length}
        </span>
      </div>
    </div>
  );
}
