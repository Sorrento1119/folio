import { useEffect, useMemo, useState } from 'react';
import { Moon, Sun, Type, X } from 'lucide-react';
import type { AlbumSettings, BindingType, CurrencyCode, LayoutDensity, PageFrameStyle, PaperType, PhotoFramePresetId, ThemeId } from '../types/photobook';
import {
  ARCHIVAL_PALETTES,
  BINDING_SPECS,
  CURRENCY_SPECS,
  LAYOUT_DENSITY_PRESETS,
  PAGE_FORMAT_PRESETS,
  PAGE_FRAME_PRESETS,
  PAPER_SPECS,
  PHOTO_FRAME_PRESETS,
  THEME_CATEGORIES,
  THEME_PRESETS,
  estimatePrintCost,
  formatMoney,
  getBindingSpec,
  getCurrencySpec,
  getDefaultBindingCost,
  getDefaultPaperCost,
  getFormatPreset,
  getPaperSpec,
  getThemePreset,
  type ThemeCategory,
} from '../engine/themes';
import {
  getAllAvailableFontNames,
  loadGoogleFont,
  subscribeFontChanges,
} from '../engine/fontManager';
import { FontPickerModal } from './FontPicker';

const PAGE_LAYOUT_TEMPLATES = [
  { id: 'auto', label: 'Adaptive', desc: 'Maximizes fit & balance' },
  { id: 'portrait-stack', label: 'Portrait + stack', desc: 'Portrait beside stacked' },
  { id: 'grid-v', label: 'Split vertical', desc: 'Side-by-side columns' },
  { id: 'grid-h', label: 'Split horizontal', desc: 'Stacked bands' },
  { id: 'hero-left', label: 'Hero left', desc: 'Feature plate left' },
  { id: 'hero-top', label: 'Hero top', desc: 'Wide plate on top' },
  { id: 'rows', label: 'Rows', desc: 'Horizontal rhythm' },
  { id: 'columns', label: 'Columns', desc: 'Vertical rhythm' },
] as const;

interface SettingsModalProps {
  settings: AlbumSettings;
  pageCount: number;
  onClose: () => void;
  onLiveChange?: (next: AlbumSettings) => void;
  onApply: (next: AlbumSettings, rebuildLayout: boolean) => void;
  onNotify?: (kind: 'success' | 'error' | 'info', msg: string, detail?: string) => void;
  uiTheme?: 'light' | 'dark';
  onChangeUiTheme?: (mode: 'light' | 'dark') => void;
}

export function SettingsModal({
  settings,
  pageCount,
  onClose,
  onLiveChange,
  onApply,
  onNotify,
  uiTheme = 'light',
  onChangeUiTheme,
}: SettingsModalProps) {
  const [initial] = useState<AlbumSettings>(() => ({ ...settings }));
  const [draft, setDraft] = useState<AlbumSettings>(() => ({ ...settings }));
  const [tab, setTab] = useState<'format' | 'theme' | 'layout' | 'print' | 'appearance'>('format');
  const [presetFilter, setPresetFilter] = useState<'all' | ThemeCategory>('all');
  const [fontPickerTarget, setFontPickerTarget] = useState<'heading' | 'body' | null>(null);
  const [availableFonts, setAvailableFonts] = useState<string[]>(() => getAllAvailableFontNames());

  useEffect(() => {
    return subscribeFontChanges(() => setAvailableFonts(getAllAvailableFontNames()));
  }, []);

  const filteredPresets = useMemo(
    () =>
      presetFilter === 'all'
        ? THEME_PRESETS
        : THEME_PRESETS.filter((t) => t.category === presetFilter),
    [presetFilter]
  );

  useEffect(() => {
    if (tab !== 'theme') return;
    for (const t of filteredPresets) {
      void loadGoogleFont(t.headingFont);
    }
    void loadGoogleFont(draft.headingFont);
    void loadGoogleFont(draft.bodyFont);
  }, [tab, filteredPresets, draft.headingFont, draft.bodyFont]);

  const cost = estimatePrintCost(pageCount, draft);
  const patch = (p: Partial<AlbumSettings>) => {
    setDraft((prev) => {
      const next = { ...prev, ...p };
      onLiveChange?.(next);
      return next;
    });
  };

  const applyTheme = (themeId: ThemeId) => {
    const t = getThemePreset(themeId);
    void loadGoogleFont(t.headingFont);
    void loadGoogleFont(t.bodyFont);
    patch({
      themeId,
      backgroundColor: t.backgroundColor,
      textColor: t.textColor,
      accentColor: t.accentColor,
      headingFont: t.headingFont,
      bodyFont: t.bodyFont,
      marginTopMm: t.marginTopMm,
      marginBottomMm: t.marginBottomMm,
      marginOuterMm: t.marginOuterMm,
      marginInnerMm: t.marginInnerMm,
      photoGapMm: t.photoGapMm,
      showPageNumbers: t.showPageNumbers,
      defaultPhotoFrame: t.defaultPhotoFrame ?? 'none',
      defaultTemplateId: t.defaultTemplateId ?? 'auto',
      defaultDividerTemplateId: t.defaultDividerTemplateId ?? 'minimal',
      defaultShowDividerRule: t.defaultShowDividerRule ?? true,
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Album settings"
      className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-[#111315]/45 p-3 backdrop-blur-[2px] sm:p-5"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="animate-panel-in flex max-h-[calc(100dvh-1.5rem)] w-full max-w-3xl flex-col overflow-hidden rounded-lg border border-[#E2E5EA] bg-white shadow-2xl">
        <div className="flex shrink-0 items-center justify-between border-b border-[#E2E5EA] px-5 py-3.5 sm:px-6">
          <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-[#111315]">Album settings</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="btn-press rounded-md p-2 text-[#4B525C] hover:bg-[#F1F2F5] hover:text-[#111315]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Clean underline tabs */}
        <div className="flex shrink-0 gap-5 overflow-x-auto border-b border-[#E2E5EA] px-5 sm:px-6">
          {(
            [
              { id: 'format', label: 'Format & margins' },
              { id: 'theme', label: 'Style & template' },
              { id: 'layout', label: 'Layout engine' },
              { id: 'print', label: 'Paper & cost' },
              ...(onChangeUiTheme ? [{ id: 'appearance' as const, label: 'Appearance' }] : []),
            ] as const
          ).map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`btn-press relative whitespace-nowrap py-3 text-[12px] font-medium ${
                  active ? 'text-[#111315]' : 'text-[#666E7A] hover:text-[#111315]'
                }`}
              >
                {item.label}
                {active && <span className="absolute inset-x-0 bottom-0 h-[2px] bg-[#111315]" />}
              </button>
            );
          })}
        </div>

        <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">
          {tab === 'format' && (
            <div className="space-y-6">
              <div>
                <h3 className="text-[12px] font-semibold text-[#111315]">Page dimensions</h3>
                <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {PAGE_FORMAT_PRESETS.map((preset) => {
                    const active = draft.formatPreset === preset.id;
                    const w = preset.id === 'custom' ? draft.trimWidthMm : preset.widthMm;
                    const h = preset.id === 'custom' ? draft.trimHeightMm : preset.heightMm;
                    const ratio = Math.max(0.55, Math.min(1.65, w / Math.max(1, h)));
                    const iconH = ratio >= 1 ? 22 / ratio : 22;
                    const iconW = ratio >= 1 ? 22 : 22 * ratio;

                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() =>
                          patch({
                            formatPreset: preset.id,
                            trimWidthMm: preset.id === 'custom' ? draft.trimWidthMm : preset.widthMm,
                            trimHeightMm: preset.id === 'custom' ? draft.trimHeightMm : preset.heightMm,
                          })
                        }
                        className={`btn-press flex items-center gap-3 rounded-md border px-3 py-2.5 text-left ${
                          active
                            ? 'border-[#1D4ED8] bg-[#EFF6FF]/60 ring-1 ring-[#1D4ED8]/20'
                            : 'border-[#E2E5EA] hover:border-[#CBD0D8]'
                        }`}
                      >
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center" aria-hidden="true">
                          <span
                            className={`rounded-[1px] border ${
                              active ? 'border-[#1D4ED8] bg-white' : 'border-[#9CA3AF] bg-[#F7F8FA]'
                            }`}
                            style={{ width: iconW, height: iconH }}
                          />
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate text-[12px] font-medium text-[#111315]">{preset.label}</span>
                          <span className="block font-mono text-[10px] text-[#666E7A] tabular-nums">
                            {w} × {h} mm
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
                {draft.formatPreset === 'custom' && (
                  <div className="mt-3 grid grid-cols-2 gap-3">
                    <label className="block text-[12px] font-medium text-[#4B525C]">
                      Trim width (mm)
                      <input
                        type="number"
                        min={100}
                        max={450}
                        value={draft.trimWidthMm}
                        onChange={(e) => patch({ trimWidthMm: Number(e.target.value) || getFormatPreset('custom').widthMm })}
                        className="mt-1 w-full rounded-md border border-[#E2E5EA] px-3 py-1.5 font-mono text-[13px] text-[#111315]"
                      />
                    </label>
                    <label className="block text-[12px] font-medium text-[#4B525C]">
                      Trim height (mm)
                      <input
                        type="number"
                        min={100}
                        max={450}
                        value={draft.trimHeightMm}
                        onChange={(e) => patch({ trimHeightMm: Number(e.target.value) || getFormatPreset('custom').heightMm })}
                        className="mt-1 w-full rounded-md border border-[#E2E5EA] px-3 py-1.5 font-mono text-[13px] text-[#111315]"
                      />
                    </label>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-4 border-t border-[#E2E5EA] pt-5 sm:grid-cols-4">
                {(
                  [
                    ['marginTopMm', 'Top margin (mm)'],
                    ['marginBottomMm', 'Bottom margin (mm)'],
                    ['marginOuterMm', 'Outer margin (mm)'],
                    ['marginInnerMm', 'Binding gutter (mm)'],
                    ['photoGapMm', 'Photo gap (mm)'],
                    ['bleedMm', 'Outer bleed (mm)'],
                    ['insideBleedMm', 'Inside bleed (mm)'],
                    ['safeZoneMm', 'Safe zone (mm)'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="block text-[11px] font-medium text-[#4B525C]">
                    {label}
                    <input
                      type="number"
                      min={0}
                      max={60}
                      step={0.5}
                      value={draft[key]}
                      onChange={(e) => patch({ [key]: Math.max(0, Number(e.target.value)) })}
                      className="mt-1 w-full rounded-md border border-[#E2E5EA] px-2.5 py-1.5 font-mono text-[12px] text-[#111315] tabular-nums"
                    />
                  </label>
                ))}
              </div>
            </div>
          )}

          {tab === 'theme' && (
            <div className="space-y-5">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold text-[#111315]">
                    Themes ({filteredPresets.length})
                  </span>
                  <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Theme category">
                    {[{ id: 'all' as const, shortLabel: 'All' }, ...THEME_CATEGORIES].map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        role="tab"
                        aria-selected={presetFilter === cat.id}
                        onClick={() => setPresetFilter(cat.id)}
                        className={`btn-press rounded-md px-2 py-1 text-[11px] font-medium ${
                          presetFilter === cat.id
                            ? 'bg-[#111315] text-white'
                            : 'bg-[#F1F2F5] text-[#4B525C] hover:text-[#111315]'
                        }`}
                      >
                        {cat.shortLabel}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="mt-3 space-y-4">
                  {(presetFilter === 'all'
                    ? THEME_CATEGORIES.map((cat) => ({
                        id: cat.id,
                        label: cat.label,
                        items: filteredPresets.filter((t) => t.category === cat.id),
                      })).filter((g) => g.items.length > 0)
                    : [
                        {
                          id: presetFilter,
                          label: THEME_CATEGORIES.find((c) => c.id === presetFilter)?.label ?? presetFilter,
                          items: filteredPresets,
                        },
                      ]
                  ).map((group) => (
                    <div key={group.id}>
                      {presetFilter === 'all' && (
                        <div className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#666E7A]">
                          {group.label}
                        </div>
                      )}
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                        {group.items.map((t) => {
                          const active =
                            draft.backgroundColor.toLowerCase() === t.backgroundColor.toLowerCase() &&
                            draft.textColor.toLowerCase() === t.textColor.toLowerCase() &&
                            draft.accentColor.toLowerCase() === t.accentColor.toLowerCase() &&
                            draft.headingFont === t.headingFont &&
                            draft.bodyFont === t.bodyFont;
                          const frameTag =
                            t.defaultPhotoFrame === 'blue-tape' || t.defaultPhotoFrame === 'washi-polaroid'
                              ? 'tape'
                              : t.defaultPhotoFrame === 'postage-stamp'
                                ? 'stamp'
                                : null;
                          return (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => applyTheme(t.id)}
                              className={`btn-press flex flex-col items-start gap-2 rounded-md border p-2.5 text-left transition-colors ${
                                active
                                  ? 'border-[#1D4ED8] bg-[#EFF6FF]/60 ring-1 ring-[#1D4ED8]/20'
                                  : 'border-[#E2E5EA] hover:border-[#CBD0D8] hover:bg-[#F7F8FA]'
                              }`}
                            >
                              <div className="flex w-full items-center gap-1.5">
                                <span
                                  className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-[3px] border text-[12px] font-medium"
                                  style={{
                                    backgroundColor: t.backgroundColor,
                                    color: t.textColor,
                                    fontFamily: `"${t.headingFont}", sans-serif`,
                                    borderColor: frameTag === 'stamp' ? '#FAF3E0' : 'rgba(0,0,0,0.15)',
                                    borderStyle: frameTag === 'stamp' ? 'dashed' : 'solid',
                                    borderWidth: frameTag === 'stamp' ? 2 : 1,
                                  }}
                                >
                                  {frameTag === 'tape' && (
                                    <span
                                      aria-hidden="true"
                                      className="absolute -top-[3px] left-1/2 h-[4px] w-4 -translate-x-1/2 rounded-[1px]"
                                      style={{
                                        backgroundColor: t.defaultPhotoFrame === 'blue-tape' ? '#7FA3CC' : '#B89F8D',
                                      }}
                                    />
                                  )}
                                  Aa
                                </span>
                                <span
                                  className="h-8 flex-1 rounded-[3px] border border-black/15"
                                  style={{ backgroundColor: t.coverBg }}
                                />
                                <span
                                  className="h-8 w-3 rounded-[3px]"
                                  style={{ backgroundColor: t.accentColor }}
                                />
                              </div>
                              <div className="min-w-0 w-full">
                                <span className="block truncate text-[12px] font-semibold text-[#111315]">
                                  {t.name}
                                </span>
                                <span className="block truncate text-[10px] text-[#666E7A]">
                                  {t.headingFont}
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="border-t border-[#E2E5EA] pt-4">
                <span className="text-[12px] font-semibold text-[#111315]">Colors</span>
                <div className="mt-2 grid grid-cols-3 gap-3">
                  <label className="block text-[12px] font-medium text-[#4B525C]">
                    Paper background
                    <span className="mt-1 flex items-center gap-2 rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-2 py-1.5">
                      <input
                        type="color"
                        value={draft.backgroundColor}
                        onChange={(e) => patch({ backgroundColor: e.target.value })}
                        className="h-5 w-6 cursor-pointer border-0 bg-transparent p-0"
                      />
                      <span className="font-mono text-[11px] text-[#111315]">
                        {draft.backgroundColor.toUpperCase()}
                      </span>
                    </span>
                  </label>
                  <label className="block text-[12px] font-medium text-[#4B525C]">
                    Text ink
                    <span className="mt-1 flex items-center gap-2 rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-2 py-1.5">
                      <input
                        type="color"
                        value={draft.textColor}
                        onChange={(e) => patch({ textColor: e.target.value })}
                        className="h-5 w-6 cursor-pointer border-0 bg-transparent p-0"
                      />
                      <span className="font-mono text-[11px] text-[#111315]">
                        {draft.textColor.toUpperCase()}
                      </span>
                    </span>
                  </label>
                  <label className="block text-[12px] font-medium text-[#4B525C]">
                    Accent color
                    <span className="mt-1 flex items-center gap-2 rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-2 py-1.5">
                      <input
                        type="color"
                        value={draft.accentColor}
                        onChange={(e) => patch({ accentColor: e.target.value })}
                        className="h-5 w-6 cursor-pointer border-0 bg-transparent p-0"
                      />
                      <span className="font-mono text-[11px] text-[#111315]">
                        {draft.accentColor.toUpperCase()}
                      </span>
                    </span>
                  </label>
                </div>

                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {ARCHIVAL_PALETTES.map((pal) => {
                    const active =
                      draft.backgroundColor.toLowerCase() === pal.backgroundColor.toLowerCase() &&
                      draft.textColor.toLowerCase() === pal.textColor.toLowerCase();
                    return (
                      <button
                        key={pal.id}
                        type="button"
                        onClick={() =>
                          patch({
                            backgroundColor: pal.backgroundColor,
                            textColor: pal.textColor,
                            accentColor: pal.accentColor,
                          })
                        }
                        className={`btn-press inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium ${
                          active
                            ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                            : 'border-[#E2E5EA] bg-white text-[#4B525C] hover:border-[#CBD0D8]'
                        }`}
                      >
                        <span className="flex h-3 w-5 overflow-hidden rounded-[2px] border border-black/15">
                          <span className="flex-1" style={{ backgroundColor: pal.backgroundColor }} />
                          <span className="flex-1" style={{ backgroundColor: pal.textColor }} />
                        </span>
                        {pal.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 border-t border-[#E2E5EA] pt-4 sm:grid-cols-2">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="settings-heading-font" className="text-[12px] font-medium text-[#4B525C]">
                      Heading font
                    </label>
                    <button
                      type="button"
                      onClick={() => setFontPickerTarget('heading')}
                      className="btn-press inline-flex items-center gap-1 text-[11px] font-medium text-[#1D4ED8] hover:underline"
                    >
                      <Type className="h-3 w-3" />
                      Google Fonts / import
                    </button>
                  </div>
                  <select
                    id="settings-heading-font"
                    value={draft.headingFont}
                    onChange={(e) => {
                      void loadGoogleFont(e.target.value);
                      patch({ headingFont: e.target.value });
                    }}
                    className="mt-1 w-full rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-2.5 py-2 text-[12px] text-[#111315]"
                  >
                    {!availableFonts.includes(draft.headingFont) && (
                      <option value={draft.headingFont}>{draft.headingFont}</option>
                    )}
                    {availableFonts.map((fontName) => (
                      <option key={fontName} value={fontName}>
                        {fontName}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="settings-body-font" className="text-[12px] font-medium text-[#4B525C]">
                      Body &amp; caption font
                    </label>
                    <button
                      type="button"
                      onClick={() => setFontPickerTarget('body')}
                      className="btn-press inline-flex items-center gap-1 text-[11px] font-medium text-[#1D4ED8] hover:underline"
                    >
                      <Type className="h-3 w-3" />
                      Google Fonts / import
                    </button>
                  </div>
                  <select
                    id="settings-body-font"
                    value={draft.bodyFont}
                    onChange={(e) => {
                      void loadGoogleFont(e.target.value);
                      patch({ bodyFont: e.target.value });
                    }}
                    className="mt-1 w-full rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-2.5 py-2 text-[12px] text-[#111315]"
                  >
                    {!availableFonts.includes(draft.bodyFont) && (
                      <option value={draft.bodyFont}>{draft.bodyFont}</option>
                    )}
                    {availableFonts.map((fontName) => (
                      <option key={fontName} value={fontName}>
                        {fontName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="border-t border-[#E2E5EA] pt-4">
                <span className="text-[12px] font-semibold text-[#111315]">
                  Default page layout rhythm
                </span>
                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {PAGE_LAYOUT_TEMPLATES.map((tpl) => {
                    const active = (draft.defaultTemplateId ?? 'auto') === tpl.id;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => patch({ defaultTemplateId: tpl.id })}
                        className={`btn-press flex flex-col rounded-md border px-2.5 py-2 text-left ${
                          active
                            ? 'border-[#1D4ED8] bg-[#EFF6FF]/60 ring-1 ring-[#1D4ED8]/20'
                            : 'border-[#E2E5EA] hover:border-[#CBD0D8]'
                        }`}
                      >
                        <span className="text-[12px] font-semibold text-[#111315]">{tpl.label}</span>
                        <span className="mt-0.5 text-[10px] text-[#666E7A]">{tpl.desc}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-4 border-t border-[#E2E5EA] pt-4">
                <div>
                  <span className="text-[12px] font-semibold text-[#111315]">Default page border frame</span>
                  <div className="mt-2 grid grid-cols-4 gap-1.5 sm:grid-cols-7">
                    {PAGE_FRAME_PRESETS.map((pf) => {
                      const active = (draft.pageFrame?.style ?? 'none') === pf.id;
                      return (
                        <button
                          key={pf.id}
                          type="button"
                          onClick={() =>
                            patch({
                              pageFrame:
                                pf.id === 'none'
                                  ? null
                                  : {
                                      style: pf.id as PageFrameStyle,
                                      color: draft.pageFrame?.color ?? draft.textColor,
                                      widthMm: pf.widthMm,
                                      insetMm: pf.insetMm,
                                      radiusMm: pf.radiusMm,
                                    },
                            })
                          }
                          className={`btn-press rounded-md border px-2 py-1.5 text-[11px] font-medium ${
                            active
                              ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                              : 'border-[#E2E5EA] text-[#4B525C] hover:border-[#CBD0D8]'
                          }`}
                        >
                          {pf.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <span className="text-[12px] font-semibold text-[#111315]">Default photo frame</span>
                  <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-5">
                    {PHOTO_FRAME_PRESETS.map((pf) => {
                      const active = (draft.defaultPhotoFrame ?? 'none') === pf.id;
                      return (
                        <button
                          key={pf.id}
                          type="button"
                          onClick={() => patch({ defaultPhotoFrame: pf.id as PhotoFramePresetId })}
                          className={`btn-press rounded-md border px-2 py-1.5 text-[11px] font-medium ${
                            active
                              ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                              : 'border-[#E2E5EA] text-[#4B525C] hover:border-[#CBD0D8]'
                          }`}
                        >
                          {pf.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-6 border-t border-[#E2E5EA] pt-4 text-[12px] text-[#111315]">
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={draft.showPageNumbers}
                    onChange={(e) => patch({ showPageNumbers: e.target.checked })}
                    className="accent-[#111315]"
                  />
                  Show page numbers
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={draft.showCaptions}
                    onChange={(e) => patch({ showCaptions: e.target.checked })}
                    className="accent-[#111315]"
                  />
                  Reserve space for photo captions
                </label>
              </div>
            </div>
          )}

          {tab === 'layout' && (
            <div className="space-y-5">
              <div>
                <span className="text-[12px] font-medium text-[#4B525C]">Layout density</span>
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  {(['spacious', 'balanced', 'compact', 'full-bleed'] as LayoutDensity[]).map((id) => {
                    const preset = LAYOUT_DENSITY_PRESETS[id];
                    const active = (draft.layoutDensity ?? 'balanced') === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => {
                          patch({
                            layoutDensity: id,
                            photoGapMm: preset.photoGapMm,
                            minPhotosPerPage: preset.minPhotosPerPage,
                            maxPhotosPerPage: preset.maxPhotosPerPage,
                            minPhotoSizeMm: preset.minPhotoSizeMm,
                          });
                          onNotify?.('info', `${preset.label} layout preset selected`, `Target coverage ${preset.targetLabel}`);
                        }}
                        className={`btn-press flex flex-col rounded-md border px-3 py-2.5 text-left ${
                          active
                            ? 'border-[#1D4ED8] bg-[#EFF6FF]/70 ring-1 ring-[#1D4ED8]/20'
                            : 'border-[#E2E5EA] hover:border-[#CBD0D8]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[12px] font-semibold text-[#111315]">{preset.label}</span>
                          <span className={`font-mono text-[10.5px] font-medium tabular-nums ${active ? 'text-[#1D4ED8]' : 'text-[#666E7A]'}`}>
                            {preset.targetLabel}
                          </span>
                        </div>
                        <span className="mt-1 text-[10.5px] leading-snug text-[#666E7A]">
                          {preset.description}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {draft.layoutDensity === 'full-bleed' && (
                  <div className="mt-3 flex flex-wrap items-center gap-4 rounded-md border border-[#E2E5EA] bg-[#F7F8FA] p-3">
                    <label className="flex items-center gap-2 text-[11px] font-medium text-[#4B525C]">
                      <span>Border gap</span>
                      <input
                        type="range"
                        min={0}
                        max={8}
                        step={0.5}
                        value={draft.photoGapMm}
                        onChange={(e) => patch({ photoGapMm: Number(e.target.value) })}
                        className="w-24 accent-[#1D4ED8]"
                      />
                      <span className="w-10 font-mono text-[#111315] tabular-nums">{draft.photoGapMm.toFixed(1)} mm</span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-[#111315]">
                      <input
                        type="checkbox"
                        checked={Boolean(draft.fullBleedOuterBorder)}
                        onChange={(e) => patch({ fullBleedOuterBorder: e.target.checked })}
                        className="accent-[#1D4ED8]"
                      />
                      Outer edge border
                    </label>
                    <label className="flex items-center gap-1.5 text-[11px] font-medium text-[#4B525C]">
                      <span>Color</span>
                      <input
                        type="color"
                        aria-label="Full bleed border color"
                        value={draft.fullBleedBorderColor || '#FFFFFF'}
                        onChange={(e) => patch({ fullBleedBorderColor: e.target.value })}
                        className="h-6 w-8 cursor-pointer rounded border border-[#E2E5EA] p-0.5"
                      />
                    </label>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-4 border-t border-[#E2E5EA] pt-4 sm:grid-cols-3">
                <label className="block text-[12px] font-medium text-[#4B525C]">
                  Min photos / page
                  <input
                    type="number"
                    min={1}
                    max={6}
                    value={draft.minPhotosPerPage}
                    onChange={(e) => patch({ minPhotosPerPage: Math.max(1, Math.min(6, Number(e.target.value))) })}
                    className="mt-1 w-full rounded-md border border-[#E2E5EA] px-2.5 py-1.5 font-mono text-[12px] text-[#111315]"
                  />
                </label>
                <label className="block text-[12px] font-medium text-[#4B525C]">
                  Max photos / page
                  <input
                    type="number"
                    min={1}
                    max={8}
                    value={draft.maxPhotosPerPage}
                    onChange={(e) => patch({ maxPhotosPerPage: Math.max(draft.minPhotosPerPage, Math.min(8, Number(e.target.value))) })}
                    className="mt-1 w-full rounded-md border border-[#E2E5EA] px-2.5 py-1.5 font-mono text-[12px] text-[#111315]"
                  />
                </label>
                <label className="block text-[12px] font-medium text-[#4B525C]">
                  Min photo size (mm)
                  <input
                    type="number"
                    min={15}
                    max={120}
                    value={draft.minPhotoSizeMm}
                    onChange={(e) => patch({ minPhotoSizeMm: Math.max(15, Number(e.target.value)) })}
                    className="mt-1 w-full rounded-md border border-[#E2E5EA] px-2.5 py-1.5 font-mono text-[12px] text-[#111315]"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 gap-4 border-t border-[#E2E5EA] pt-4 sm:grid-cols-2">
                <div>
                  <span className="text-[12px] font-medium text-[#4B525C]">Page count mode</span>
                  <div className="mt-1.5 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => patch({ targetPageCount: 'auto' })}
                      className={`btn-press rounded-md border px-3 py-1.5 text-[12px] font-medium ${
                        draft.targetPageCount === 'auto'
                          ? 'border-[#111315] bg-[#111315] text-white'
                          : 'border-[#E2E5EA] text-[#4B525C]'
                      }`}
                    >
                      Automatic
                    </button>
                    <button
                      type="button"
                      onClick={() => patch({ targetPageCount: Math.max(2, pageCount || 12) })}
                      className={`btn-press rounded-md border px-3 py-1.5 text-[12px] font-medium ${
                        draft.targetPageCount !== 'auto'
                          ? 'border-[#111315] bg-[#111315] text-white'
                          : 'border-[#E2E5EA] text-[#4B525C]'
                      }`}
                    >
                      Fixed
                    </button>
                    {draft.targetPageCount !== 'auto' && (
                      <input
                        type="number"
                        min={1}
                        max={400}
                        value={draft.targetPageCount}
                        onChange={(e) => patch({ targetPageCount: Math.max(1, Number(e.target.value)) })}
                        className="w-20 rounded-md border border-[#E2E5EA] px-2 py-1.5 font-mono text-[12px] text-[#111315]"
                      />
                    )}
                  </div>
                </div>

                <label className="block text-[12px] font-medium text-[#4B525C]">
                  Layout seed
                  <input
                    type="number"
                    value={draft.layoutSeed}
                    onChange={(e) => patch({ layoutSeed: Number(e.target.value) || 1 })}
                    className="mt-1.5 w-full rounded-md border border-[#E2E5EA] px-2.5 py-1.5 font-mono text-[12px] text-[#111315]"
                  />
                </label>

                <label className="block text-[12px] font-medium text-[#4B525C]">
                  Optimizer iterations
                  <input
                    type="number"
                    min={5}
                    max={100}
                    value={draft.gaIterations}
                    onChange={(e) => patch({ gaIterations: Math.max(5, Math.min(100, Number(e.target.value))) })}
                    className="mt-1.5 w-full rounded-md border border-[#E2E5EA] px-2.5 py-1.5 font-mono text-[12px] text-[#111315]"
                  />
                </label>

                <label className="block text-[12px] font-medium text-[#4B525C]">
                  Low-resolution warning (PPI)
                  <input
                    type="number"
                    min={72}
                    max={300}
                    value={draft.warnPpi}
                    onChange={(e) => patch({ warnPpi: Math.max(72, Math.min(300, Number(e.target.value))) })}
                    className="mt-1.5 w-full rounded-md border border-[#E2E5EA] px-2.5 py-1.5 font-mono text-[12px] text-[#111315]"
                  />
                </label>
              </div>

              <label className="flex cursor-pointer items-center gap-2 border-t border-[#E2E5EA] pt-4 text-[12px] text-[#111315]">
                <input
                  type="checkbox"
                  checked={draft.autoSortByDate}
                  onChange={(e) => patch({ autoSortByDate: e.target.checked })}
                  className="accent-[#111315]"
                />
                Sort photos chronologically inside chapters during layout generation
              </label>
            </div>
          )}

          {tab === 'print' && (() => {
            const activeCurrency: CurrencyCode = draft.pricing?.currency ?? 'INR';
            const currencySpec = getCurrencySpec(activeCurrency);
            const paperCostPerPage =
              draft.pricing?.paperCostPerPage ?? getDefaultPaperCost(draft.paperType, activeCurrency);
            const bindingBaseCost =
              draft.pricing?.bindingBaseCost ?? getDefaultBindingCost(draft.bindingType, activeCurrency);
            const extraFlatCost = draft.pricing?.extraFlatCost ?? 0;
            const scaleByPageSize = draft.pricing?.scaleByPageSize ?? true;

            const patchPricing = (nextPricing: Partial<NonNullable<AlbumSettings['pricing']>>) => {
              patch({
                pricing: {
                  currency: activeCurrency,
                  paperCostPerPage,
                  bindingBaseCost,
                  extraFlatCost,
                  scaleByPageSize,
                  ...nextPricing,
                },
              });
            };

            return (
              <div className="space-y-5">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <label className="block text-[12px] font-medium text-[#4B525C]">
                    Paper stock
                    <select
                      value={draft.paperType}
                      onChange={(e) => {
                        const paperType = e.target.value as PaperType;
                        patch({
                          paperType,
                          paperThicknessMm: getPaperSpec(paperType).sheetThicknessMm,
                          pricing: {
                            currency: activeCurrency,
                            paperCostPerPage: getDefaultPaperCost(paperType, activeCurrency),
                            bindingBaseCost,
                            extraFlatCost,
                            scaleByPageSize,
                          },
                        });
                      }}
                      className="mt-1 w-full rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-3 py-2 text-[12px] text-[#111315]"
                    >
                      {PAPER_SPECS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label} ({p.sheetThicknessMm} mm/sheet)
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block text-[12px] font-medium text-[#4B525C]">
                    Binding construction
                    <select
                      value={draft.bindingType}
                      onChange={(e) => {
                        const bindingType = e.target.value as BindingType;
                        patch({
                          bindingType,
                          coverBoardThicknessMm: getBindingSpec(bindingType).boardThicknessMm,
                          pricing: {
                            currency: activeCurrency,
                            paperCostPerPage,
                            bindingBaseCost: getDefaultBindingCost(bindingType, activeCurrency),
                            extraFlatCost,
                            scaleByPageSize,
                          },
                        });
                      }}
                      className="mt-1 w-full rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-3 py-2 text-[12px] text-[#111315]"
                    >
                      {BINDING_SPECS.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block text-[12px] font-medium text-[#4B525C]">
                    Sheet thickness (mm)
                    <input
                      type="number"
                      min={0.05}
                      max={1.2}
                      step={0.01}
                      value={draft.paperThicknessMm}
                      onChange={(e) => patch({ paperThicknessMm: Math.max(0.05, Number(e.target.value)) })}
                      className="mt-1 w-full rounded-md border border-[#E2E5EA] px-3 py-1.5 font-mono text-[12px] text-[#111315] tabular-nums"
                    />
                  </label>

                  <label className="block text-[12px] font-medium text-[#4B525C]">
                    Currency
                    <select
                      value={activeCurrency}
                      onChange={(e) => {
                        const nextCurrency = e.target.value as CurrencyCode;
                        patch({
                          pricing: {
                            currency: nextCurrency,
                            paperCostPerPage: getDefaultPaperCost(draft.paperType, nextCurrency),
                            bindingBaseCost: getDefaultBindingCost(draft.bindingType, nextCurrency),
                            extraFlatCost: 0,
                            scaleByPageSize,
                          },
                        });
                      }}
                      className="mt-1 w-full rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-3 py-2 text-[12px] text-[#111315]"
                    >
                      {CURRENCY_SPECS.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                {/* Simple editable print rates */}
                <div className="border-t border-[#E2E5EA] pt-4">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <span className="text-[12px] font-semibold text-[#111315]">Your print rates</span>
                    <button
                      type="button"
                      onClick={() =>
                        patchPricing({
                          paperCostPerPage: getDefaultPaperCost(draft.paperType, activeCurrency),
                          bindingBaseCost: getDefaultBindingCost(draft.bindingType, activeCurrency),
                          extraFlatCost: 0,
                          scaleByPageSize: true,
                        })
                      }
                      className="btn-press text-[11px] font-medium text-[#1D4ED8] hover:underline"
                    >
                      Reset defaults
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <label className="block text-[12px] font-medium text-[#4B525C]">
                      Paper cost / page ({currencySpec.symbol})
                      <input
                        type="number"
                        min={0}
                        step={activeCurrency === 'INR' ? 1 : 0.05}
                        value={paperCostPerPage}
                        onChange={(e) =>
                          patchPricing({ paperCostPerPage: Math.max(0, Number(e.target.value) || 0) })
                        }
                        className="mt-1 w-full rounded-md border border-[#E2E5EA] px-3 py-1.5 font-mono text-[12px] text-[#111315] tabular-nums"
                      />
                    </label>
                    <label className="block text-[12px] font-medium text-[#4B525C]">
                      Binding &amp; cover ({currencySpec.symbol})
                      <input
                        type="number"
                        min={0}
                        step={activeCurrency === 'INR' ? 10 : 1}
                        value={bindingBaseCost}
                        onChange={(e) =>
                          patchPricing({ bindingBaseCost: Math.max(0, Number(e.target.value) || 0) })
                        }
                        className="mt-1 w-full rounded-md border border-[#E2E5EA] px-3 py-1.5 font-mono text-[12px] text-[#111315] tabular-nums"
                      />
                    </label>
                    <label className="block text-[12px] font-medium text-[#4B525C]">
                      Shipping / extra ({currencySpec.symbol})
                      <input
                        type="number"
                        min={0}
                        step={activeCurrency === 'INR' ? 10 : 1}
                        value={extraFlatCost}
                        onChange={(e) =>
                          patchPricing({ extraFlatCost: Math.max(0, Number(e.target.value) || 0) })
                        }
                        className="mt-1 w-full rounded-md border border-[#E2E5EA] px-3 py-1.5 font-mono text-[12px] text-[#111315] tabular-nums"
                      />
                    </label>
                  </div>
                  <label className="mt-3 flex cursor-pointer items-center gap-2 text-[12px] text-[#4B525C]">
                    <input
                      type="checkbox"
                      checked={scaleByPageSize}
                      onChange={(e) => patchPricing({ scaleByPageSize: e.target.checked })}
                      className="accent-[#111315]"
                    />
                    Scale paper rate by page area relative to A4 ({cost.sizeMultiplier.toFixed(2)}×)
                  </label>
                </div>

                <div className="rounded-md bg-[#F7F8FA] p-5">
                  <div className="flex items-baseline justify-between">
                    <span className="text-[12px] font-medium text-[#4B525C]">Total print cost</span>
                    <span className="font-mono text-2xl font-semibold tracking-tight text-[#111315] tabular-nums">
                      {formatMoney(cost.totalCost, cost.currency)}
                    </span>
                  </div>
                  <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-[#E2E5EA] pt-3.5 text-[12px] sm:grid-cols-4">
                    <div>
                      <dt className="text-[11px] text-[#666E7A]">Billable pages</dt>
                      <dd className="mt-0.5 font-mono font-medium text-[#111315] tabular-nums">{cost.pageCount}</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-[#666E7A]">Sheets</dt>
                      <dd className="mt-0.5 font-mono font-medium text-[#111315] tabular-nums">{cost.sheetCount}</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-[#666E7A]">Spine width</dt>
                      <dd className="mt-0.5 font-mono font-medium text-[#111315] tabular-nums">{cost.spineWidthMm.toFixed(2)} mm</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-[#666E7A]">Binding + paper</dt>
                      <dd className="mt-0.5 font-mono font-medium text-[#111315] tabular-nums">
                        {formatMoney(cost.bindingCost, cost.currency)} + {formatMoney(cost.paperCost, cost.currency)}
                      </dd>
                    </div>
                  </dl>
                </div>
              </div>
            );
          })()}

          {tab === 'appearance' && onChangeUiTheme && (
            <div className="space-y-4">
              <div>
                <h3 className="text-[12px] font-semibold text-[#111315]">Workspace theme</h3>
                <p className="mt-1 text-[12px] text-[#666E7A]">
                  Changes the studio interface only. Book pages, covers, and exported PDFs keep their true paper colors.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {(
                  [
                    { id: 'light' as const, label: 'Light studio', desc: 'Bright archival workspace', Icon: Sun },
                    { id: 'dark' as const, label: 'Dark studio', desc: 'Low-glare editing chrome', Icon: Moon },
                  ] as const
                ).map(({ id, label, desc, Icon }) => {
                  const active = uiTheme === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onChangeUiTheme(id)}
                      aria-pressed={active}
                      className={`btn-press flex items-start gap-3 rounded-lg border p-4 text-left transition-colors ${
                        active
                          ? 'border-[#1D4ED8] bg-[#EFF6FF] ring-1 ring-[#1D4ED8]/25'
                          : 'border-[#E2E5EA] bg-white hover:border-[#CBD0D8]'
                      }`}
                    >
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md ${
                          id === 'dark'
                            ? 'bg-[#1B1F27] text-[#93C5FD] ring-1 ring-white/10'
                            : 'bg-[#F1F2F5] text-[#111315] ring-1 ring-black/5'
                        }`}
                      >
                        <Icon className="h-4 w-4" strokeWidth={1.8} />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[13px] font-semibold text-[#111315]">{label}</span>
                        <span className="mt-0.5 block text-[11.5px] text-[#666E7A]">{desc}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="relative z-10 flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-[#E2E5EA] bg-[#F7F8FA] px-5 py-3 sm:px-6">
          <button
            type="button"
            onClick={() => {
              onLiveChange?.(initial);
              onClose();
            }}
            className="btn-press rounded-md border border-[#E2E5EA] bg-white px-3.5 py-2 text-[12px] font-medium text-[#4B525C] hover:text-[#111315]"
          >
            Revert
          </button>
          <button
            type="button"
            onClick={() => onApply(draft, false)}
            className="btn-press rounded-md border border-[#CBD0D8] bg-white px-3.5 py-2 text-[12px] font-medium text-[#111315] hover:bg-[#F1F2F5]"
          >
            Apply style
          </button>
          <button
            type="button"
            onClick={() => onApply(draft, true)}
            className="btn-press rounded-md bg-[#111315] px-4 py-2 text-[12px] font-medium text-white hover:bg-[#252930]"
          >
            Rebuild layout
          </button>
        </div>
      </div>

      {fontPickerTarget && (
        <FontPickerModal
          label={fontPickerTarget === 'heading' ? 'Choose heading font' : 'Choose body & caption font'}
          value={fontPickerTarget === 'heading' ? draft.headingFont : draft.bodyFont}
          onChange={(fontFamily) => {
            if (fontPickerTarget === 'heading') patch({ headingFont: fontFamily });
            else patch({ bodyFont: fontFamily });
          }}
          onClose={() => setFontPickerTarget(null)}
          onNotify={onNotify}
        />
      )}
    </div>
  );
}
