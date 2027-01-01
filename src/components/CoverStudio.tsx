import { useState } from 'react';
import { X } from 'lucide-react';
import type { AlbumProject, CoverConfig, PhotoAsset } from '../types/photobook';
import { calculateSpineWidthMm, getBindingSpec, getPaperSpec } from '../engine/themes';
import { AssetThumb } from './AssetThumb';

interface CoverStudioProps {
  project: AlbumProject;
  assets: PhotoAsset[];
  onClose: () => void;
  onUpdateCover: (patch: Partial<CoverConfig>) => void;
}

const CLOTH_PRESETS = [
  { bg: '#F3F4F6', ink: '#111315', label: 'Ash linen' },
  { bg: '#FFFFFF', ink: '#111315', label: 'Gallery white' },
  { bg: '#16181D', ink: '#F3F4F6', label: 'Charcoal cloth' },
  { bg: '#1E2A3A', ink: '#F3F4F6', label: 'Slate navy' },
  { bg: '#26342F', ink: '#F2F4F2', label: 'Deep pine' },
];

export function CoverStudio({ project, assets, onClose, onUpdateCover }: CoverStudioProps) {
  const [previewMode, setPreviewMode] = useState<'front' | 'back' | 'wraparound'>('wraparound');
  const [photoTarget, setPhotoTarget] = useState<'front' | 'back'>('front');
  const { cover, settings } = project;
  const spineMm = calculateSpineWidthMm(project.pages.length, settings);
  const paper = getPaperSpec(settings.paperType);
  const binding = getBindingSpec(settings.bindingType);
  const coverAsset = assets.find((a) => a.id === cover.coverAssetId) ?? null;
  const backAsset = assets.find((a) => a.id === cover.backCoverAssetId) ?? null;

  const frontAspect = settings.trimWidthMm / settings.trimHeightMm;
  const wrapWidthMm = settings.trimWidthMm * 2 + spineMm;
  const wrapAspect = wrapWidthMm / settings.trimHeightMm;

  const renderFrontFace = (compact = false) => {
    const padCls = compact ? 'p-4' : 'p-8';
    if (cover.layout === 'split') {
      return (
        <div className="grid h-full w-full grid-cols-2">
          <div className={`flex items-center justify-center bg-black/[0.05] ${compact ? 'p-2' : 'p-4'}`}>
            {coverAsset ? (
              <AssetThumb asset={coverAsset} fit="contain" className="max-h-full max-w-full" />
            ) : (
              <div className="flex h-full w-full items-center justify-center border border-dashed border-current/25 text-[10px] opacity-55">
                Photo
              </div>
            )}
          </div>
          <div className={`flex flex-col items-start justify-center text-left ${compact ? 'p-3' : 'p-6'}`}>
            <h3
              className={`font-medium leading-tight tracking-tight ${compact ? 'text-[11px]' : 'text-xl'}`}
              style={{ fontFamily: `"${settings.headingFont}", sans-serif` }}
            >
              {cover.title || project.name}
            </h3>
            {cover.subtitle && (
              <p
                className={`mt-1 opacity-75 ${compact ? 'text-[7px]' : 'text-xs'}`}
                style={{ fontFamily: `"${settings.bodyFont}", sans-serif` }}
              >
                {cover.subtitle}
              </p>
            )}
            {cover.author && (
              <p className={`mt-3 tracking-[0.14em] opacity-65 ${compact ? 'text-[6px]' : 'text-[10px]'}`}>
                {cover.author.toUpperCase()}
              </p>
            )}
          </div>
        </div>
      );
    }

    if (cover.layout === 'full-bleed-safe') {
      return (
        <div className="relative flex h-full w-full flex-col justify-end overflow-hidden text-center">
          {coverAsset ? (
            <AssetThumb asset={coverAsset} fit="cover" className="absolute inset-0 h-full w-full" />
          ) : (
            <div className="absolute inset-0 flex items-center justify-center bg-black/[0.06] text-[10px] opacity-55">
              Select cover photo
            </div>
          )}
          <div
            className={`relative z-10 w-full ${
              coverAsset ? 'bg-gradient-to-t from-black/80 via-black/40 to-transparent text-white' : ''
            } ${compact ? 'px-3 pb-3 pt-8' : 'px-6 pb-7 pt-14'}`}
          >
            <h3
              className={`font-medium leading-tight tracking-tight ${compact ? 'text-[12px]' : 'text-2xl'}`}
              style={{ fontFamily: `"${settings.headingFont}", sans-serif` }}
            >
              {cover.title || project.name}
            </h3>
            {cover.subtitle && (
              <p
                className={`mt-1 opacity-85 ${compact ? 'text-[7px]' : 'text-xs'}`}
                style={{ fontFamily: `"${settings.bodyFont}", sans-serif` }}
              >
                {cover.subtitle}
              </p>
            )}
            {cover.author && (
              <p className={`mt-2 tracking-[0.14em] opacity-75 ${compact ? 'text-[6px]' : 'text-[10px]'}`}>
                {cover.author.toUpperCase()}
              </p>
            )}
          </div>
        </div>
      );
    }

    return (
      <div className={`flex h-full w-full flex-col items-center justify-between text-center ${padCls}`}>
        {cover.layout !== 'typographic' && (
          <div className={`flex w-full flex-1 items-center justify-center overflow-hidden ${compact ? 'pb-2' : 'pb-5'}`}>
            {coverAsset ? (
              <AssetThumb asset={coverAsset} fit="contain" className="max-h-full max-w-full" />
            ) : (
              <div className="flex h-full w-full items-center justify-center border border-dashed border-current/25 text-[10px] opacity-60">
                Select cover photo
              </div>
            )}
          </div>
        )}
        <div className={`w-full ${cover.layout === 'typographic' ? 'my-auto' : ''}`}>
          <h3
            className={`text-balance font-medium leading-tight tracking-tight ${
              compact ? 'text-[12px]' : cover.layout === 'typographic' ? 'text-3xl' : 'text-2xl'
            }`}
            style={{ fontFamily: `"${settings.headingFont}", sans-serif` }}
          >
            {cover.title || project.name}
          </h3>
          {cover.subtitle && (
            <p
              className={`mt-1 opacity-75 ${compact ? 'text-[7px]' : 'text-xs'}`}
              style={{ fontFamily: `"${settings.bodyFont}", sans-serif` }}
            >
              {cover.subtitle}
            </p>
          )}
        </div>
        {cover.author && (
          <p className={`tracking-[0.14em] opacity-65 ${compact ? 'mt-1.5 text-[6px]' : 'mt-4 text-[10px]'}`}>
            {cover.author.toUpperCase()}
          </p>
        )}
      </div>
    );
  };

  const renderBackFace = (compact = false) => (
    <div className={`flex h-full w-full flex-col items-center justify-center text-center ${compact ? 'p-4' : 'p-10'}`}>
      {backAsset && (
        <div className={`flex w-full max-w-[52%] items-center justify-center overflow-hidden ${compact ? 'mb-2 max-h-[36%]' : 'mb-5 max-h-[40%]'}`}>
          <AssetThumb asset={backAsset} fit="contain" className="max-h-full max-w-full" />
        </div>
      )}
      {cover.backCoverTitle && (
        <h4
          className={`font-medium ${compact ? 'mb-1 text-[10px]' : 'mb-2 text-lg'}`}
          style={{ fontFamily: `"${settings.headingFont}", sans-serif` }}
        >
          {cover.backCoverTitle}
        </h4>
      )}
      <p
        className={`max-w-[82%] whitespace-pre-wrap leading-relaxed italic opacity-75 ${compact ? 'text-[8px]' : 'text-xs'}`}
        style={{ fontFamily: `"${settings.bodyFont}", sans-serif` }}
      >
        {cover.backBlurbs || 'Back cover colophon or editorial note.'}
      </p>
    </div>
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Cover designer"
      className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-[#111315]/45 p-4 backdrop-blur-[2px] sm:p-6"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="animate-panel-in flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-[#E2E5EA] bg-white shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E5EA] px-6 py-4">
          <div>
            <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-[#111315]">Cover and spine</h2>
            <p className="mt-0.5 text-[12px] text-[#666E7A] tabular-nums">
              {binding.label} · {paper.label} · Spine {spineMm.toFixed(2)} mm ({project.pages.length} pages)
            </p>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-0.5 rounded-md bg-[#F1F2F5] p-0.5">
              {(
                [
                  ['front', 'Front'],
                  ['back', 'Back'],
                  ['wraparound', 'Wraparound'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setPreviewMode(id);
                    if (id === 'front') setPhotoTarget('front');
                    if (id === 'back') setPhotoTarget('back');
                  }}
                  className={`btn-press min-w-[78px] whitespace-nowrap rounded px-3 py-1.5 text-[12px] font-medium ${
                    previewMode === id ? 'bg-white text-[#111315] shadow-xs' : 'text-[#4B525C] hover:text-[#111315]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close cover designer"
              className="btn-press rounded-md p-2 text-[#4B525C] hover:bg-[#F1F2F5] hover:text-[#111315]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[1fr_330px]">
          <div className="flex flex-col items-center justify-center bg-[#ECEEF1] p-6 sm:p-10">
            {previewMode === 'front' ? (
              <div
                data-keep-paper
                className="page-shadow overflow-hidden"
                style={{
                  aspectRatio: frontAspect,
                  width: '100%',
                  maxWidth: 420,
                  backgroundColor: cover.backgroundColor,
                  color: cover.textColor,
                }}
              >
                {renderFrontFace(false)}
              </div>
            ) : previewMode === 'back' ? (
              <div
                data-keep-paper
                className="page-shadow overflow-hidden"
                style={{
                  aspectRatio: frontAspect,
                  width: '100%',
                  maxWidth: 420,
                  backgroundColor: cover.backgroundColor,
                  color: cover.textColor,
                }}
              >
                {renderBackFace(false)}
              </div>
            ) : (
              <div className="w-full max-w-[680px]">
                <div
                  data-keep-paper
                  className="page-shadow-spread flex w-full overflow-hidden"
                  style={{
                    aspectRatio: wrapAspect,
                    backgroundColor: cover.backgroundColor,
                    color: cover.textColor,
                  }}
                >
                  <div className="flex-1 overflow-hidden border-r border-current/12">
                    {renderBackFace(true)}
                  </div>

                  <div
                    className="relative flex shrink-0 items-center justify-center border-r border-current/12 bg-black/[0.04]"
                    style={{ width: `${Math.max(4.5, (spineMm / wrapWidthMm) * 100)}%` }}
                  >
                    <span
                      className="whitespace-nowrap text-[8px] font-medium tracking-wider opacity-80"
                      style={{
                        writingMode: 'vertical-rl',
                        fontFamily: `"${settings.headingFont}", sans-serif`,
                      }}
                    >
                      {cover.spineText || cover.title}
                    </span>
                  </div>

                  <div className="flex-1 overflow-hidden">
                    {renderFrontFace(true)}
                  </div>
                </div>
                <div className="mt-3 flex justify-between font-mono text-[10px] text-[#4B525C] tabular-nums">
                  <span>Back · {settings.trimWidthMm} mm</span>
                  <span>Spine · {spineMm.toFixed(2)} mm</span>
                  <span>Front · {settings.trimWidthMm} mm</span>
                </div>
              </div>
            )}
          </div>

          <div className="thin-scroll space-y-5 overflow-y-auto border-l border-[#E2E5EA] bg-white p-5">
            <div className="space-y-3">
              <label className="block">
                <span className="text-[12px] font-medium text-[#4B525C]">Front title</span>
                <input
                  type="text"
                  value={cover.title}
                  onChange={(e) => onUpdateCover({ title: e.target.value })}
                  className="mt-1 w-full rounded-md border border-[#E2E5EA] px-3 py-1.5 text-[13px] text-[#111315] focus:border-[#1D4ED8] focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="text-[12px] font-medium text-[#4B525C]">Subtitle</span>
                <input
                  type="text"
                  value={cover.subtitle}
                  onChange={(e) => onUpdateCover({ subtitle: e.target.value })}
                  className="mt-1 w-full rounded-md border border-[#E2E5EA] px-3 py-1.5 text-[13px] text-[#111315] focus:border-[#1D4ED8] focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="text-[12px] font-medium text-[#4B525C]">Author or edition</span>
                <input
                  type="text"
                  value={cover.author}
                  onChange={(e) => onUpdateCover({ author: e.target.value })}
                  placeholder="Optional"
                  className="mt-1 w-full rounded-md border border-[#E2E5EA] px-3 py-1.5 text-[13px] text-[#111315] focus:border-[#1D4ED8] focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="text-[12px] font-medium text-[#4B525C]">Spine text</span>
                <input
                  type="text"
                  value={cover.spineText}
                  onChange={(e) => onUpdateCover({ spineText: e.target.value })}
                  className="mt-1 w-full rounded-md border border-[#E2E5EA] px-3 py-1.5 text-[13px] text-[#111315] focus:border-[#1D4ED8] focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="text-[12px] font-medium text-[#4B525C]">Back cover heading</span>
                <input
                  type="text"
                  value={cover.backCoverTitle ?? ''}
                  onChange={(e) => onUpdateCover({ backCoverTitle: e.target.value })}
                  placeholder="Optional"
                  className="mt-1 w-full rounded-md border border-[#E2E5EA] px-3 py-1.5 text-[13px] text-[#111315] focus:border-[#1D4ED8] focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="text-[12px] font-medium text-[#4B525C]">Back cover note</span>
                <textarea
                  rows={2}
                  value={cover.backBlurbs}
                  onChange={(e) => onUpdateCover({ backBlurbs: e.target.value })}
                  placeholder="Short dedication or colophon..."
                  className="mt-1 w-full resize-none rounded-md border border-[#E2E5EA] px-3 py-1.5 text-[13px] text-[#111315] focus:border-[#1D4ED8] focus:outline-none"
                />
              </label>
            </div>

            <div className="border-t border-[#E2E5EA] pt-4">
              <span className="text-[12px] font-medium text-[#4B525C]">Front layout style</span>
              <div className="mt-2 grid grid-cols-2 gap-1.5">
                {(['framed', 'full-bleed-safe', 'typographic', 'split'] as const).map((layout) => (
                  <button
                    key={layout}
                    type="button"
                    onClick={() => onUpdateCover({ layout })}
                    className={`btn-press rounded-md border px-2.5 py-1.5 text-[12px] font-medium capitalize ${
                      cover.layout === layout
                        ? 'border-[#111315] bg-[#111315] text-white'
                        : 'border-[#E2E5EA] text-[#4B525C] hover:border-[#CBD0D8] hover:text-[#111315]'
                    }`}
                  >
                    {layout === 'full-bleed-safe' ? 'Full bleed' : layout.replace(/-/g, ' ')}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3 border-t border-[#E2E5EA] pt-4">
              <span className="text-[12px] font-medium text-[#4B525C]">Cloth palette</span>
              <div className="flex items-center gap-2">
                {CLOTH_PRESETS.map((preset) => (
                  <button
                    key={preset.bg}
                    type="button"
                    title={preset.label}
                    aria-label={`Use ${preset.label}`}
                    onClick={() => onUpdateCover({ backgroundColor: preset.bg, textColor: preset.ink })}
                    className={`btn-press h-7 w-7 rounded-md border ${
                      cover.backgroundColor.toLowerCase() === preset.bg.toLowerCase()
                        ? 'border-[#1D4ED8] ring-2 ring-[#1D4ED8]/30'
                        : 'border-black/15'
                    }`}
                    style={{ backgroundColor: preset.bg }}
                  />
                ))}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-[11px] font-medium text-[#4B525C]">Cloth</span>
                  <div className="mt-1 flex items-center gap-2 rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-2 py-1">
                    <input
                      type="color"
                      value={cover.backgroundColor}
                      onChange={(e) => onUpdateCover({ backgroundColor: e.target.value })}
                      className="h-5 w-6 cursor-pointer border-0 bg-transparent p-0"
                    />
                    <span className="font-mono text-[11px] text-[#111315]">{cover.backgroundColor}</span>
                  </div>
                </label>
                <label className="block">
                  <span className="text-[11px] font-medium text-[#4B525C]">Ink</span>
                  <div className="mt-1 flex items-center gap-2 rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-2 py-1">
                    <input
                      type="color"
                      value={cover.textColor}
                      onChange={(e) => onUpdateCover({ textColor: e.target.value })}
                      className="h-5 w-6 cursor-pointer border-0 bg-transparent p-0"
                    />
                    <span className="font-mono text-[11px] text-[#111315]">{cover.textColor}</span>
                  </div>
                </label>
              </div>
            </div>

            <div className="border-t border-[#E2E5EA] pt-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-medium text-[#4B525C]">Cover photo</span>
                <div className="flex items-center gap-0.5 rounded bg-[#F1F2F5] p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setPhotoTarget('front')}
                    className={`rounded px-2 py-0.5 font-medium ${photoTarget === 'front' ? 'bg-white text-[#111315] shadow-xs' : 'text-[#666E7A]'}`}
                  >
                    Front
                  </button>
                  <button
                    type="button"
                    onClick={() => setPhotoTarget('back')}
                    className={`rounded px-2 py-0.5 font-medium ${photoTarget === 'back' ? 'bg-white text-[#111315] shadow-xs' : 'text-[#666E7A]'}`}
                  >
                    Back
                  </button>
                </div>
              </div>
              <div className="thin-scroll mt-2 grid max-h-40 grid-cols-4 gap-1.5 overflow-y-auto pr-1">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateCover(
                      photoTarget === 'front' ? { coverAssetId: null } : { backCoverAssetId: null }
                    )
                  }
                  className={`btn-press flex aspect-square items-center justify-center rounded-[4px] border text-[10px] font-medium ${
                    (photoTarget === 'front' ? cover.coverAssetId : cover.backCoverAssetId) === null
                      ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                      : 'border-[#E2E5EA] text-[#666E7A] hover:border-[#CBD0D8]'
                  }`}
                >
                  None
                </button>
                {assets
                  .filter((a) => !a.qualityFlags.includes('corrupt'))
                  .slice(0, 23)
                  .map((a) => {
                    const active =
                      (photoTarget === 'front' ? cover.coverAssetId : cover.backCoverAssetId) === a.id;
                    return (
                      <button
                        key={a.id}
                        type="button"
                        aria-label={`Use ${a.fileName} as ${photoTarget} cover`}
                        onClick={() =>
                          onUpdateCover(
                            photoTarget === 'front' ? { coverAssetId: a.id } : { backCoverAssetId: a.id }
                          )
                        }
                        className={`btn-press aspect-square overflow-hidden rounded-[4px] border ${
                          active
                            ? 'border-[#1D4ED8] ring-2 ring-[#1D4ED8]/30'
                            : 'border-[#E2E5EA] hover:border-[#CBD0D8]'
                        }`}
                      >
                        <AssetThumb asset={a} fit="cover" className="h-full w-full" />
                      </button>
                    );
                  })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
