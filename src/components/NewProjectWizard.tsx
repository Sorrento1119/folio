import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  FileArchive,
  FolderUp,
  ImagePlus,
  Loader2,
  Sparkles,
  Trash2,
  Type,
  Upload,
  X,
} from 'lucide-react';
import type {
  AlbumSettings,
  BindingType,
  ChapterDividerStyle,
  CoverConfig,
  ImportProgressSnapshot,
  PaperType,
  ThemeId,
} from '../types/photobook';
import {
  startIncrementalImport,
  type ImportSession,
} from '../engine/importPipeline';
import {
  ARCHIVAL_PALETTES,
  BINDING_SPECS,
  DEFAULT_ALBUM_SETTINGS,
  PAGE_FORMAT_PRESETS,
  PAPER_SPECS,
  THEME_CATEGORIES,
  THEME_PRESETS,
  getBindingSpec,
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

export interface NewProjectWizardResult {
  name: string;
  author: string;
  subtitle: string;
  settings: AlbumSettings;
  cover: Partial<CoverConfig>;
  initialSections: {
    title: string;
    targetImageCount: number | null;
    targetPageCount: number | null;
    dividerStyle: ChapterDividerStyle;
  }[];
  startMode: 'blank' | 'sample';
  importMode: 'blank' | 'sample' | 'files';
  importedFiles: File[];
  splitSubfolders: boolean;
  prewarmedSession?: ImportSession | null;
}

interface NewProjectWizardProps {
  onClose: () => void;
  onCreate: (result: NewProjectWizardResult) => void | Promise<void>;
  onNotify?: (kind: 'success' | 'error' | 'info', msg: string, detail?: string) => void;
}

const STEPS = [
  { id: 0, label: 'Import' },
  { id: 1, label: 'Size & info' },
  { id: 2, label: 'Style & template' },
  { id: 3, label: 'Chapters' },
] as const;

const PAGE_LAYOUT_TEMPLATES = [
  { id: 'auto', label: 'Adaptive', desc: 'Balances ratios automatically' },
  { id: 'grid-v', label: 'Split vertical', desc: 'Side-by-side columns' },
  { id: 'grid-h', label: 'Split horizontal', desc: 'Stacked gallery bands' },
  { id: 'hero-left', label: 'Hero left', desc: 'Feature plate beside details' },
  { id: 'hero-top', label: 'Hero top', desc: 'Wide plate above row' },
  { id: 'rows', label: 'Rows', desc: 'Horizontal rhythm' },
  { id: 'columns', label: 'Columns', desc: 'Vertical rhythm' },
  { id: 'taped-gallery', label: 'Taped gallery', desc: 'Snug prints with tape' },
  { id: 'polaroid-scatter', label: 'Polaroid scatter', desc: 'Tilted instant prints' },
  { id: 'stamp-grid', label: 'Postage stamps', desc: 'Perforated stamp borders' },
  { id: 'photostrip', label: 'Photostrip', desc: 'Snug stacked strip + side' },
  { id: 'editorial-title-frame', label: 'Title + photo', desc: 'Heading, photo, and note' },
  { id: 'circle-collage', label: 'Circle grid', desc: '2×2 collage + center badge' },
  { id: 'magazine-title-slot', label: 'Magazine slot', desc: 'Collage with title slot' },
] as const;

const SECTION_OPENING_OPTIONS = [
  ['divider-page', 'Title page'],
  ['inline', 'Inline heading'],
  ['opening-spread', 'Hero opener'],
  ['none', 'Photos only'],
] as const;

export function NewProjectWizard({ onClose, onCreate, onNotify }: NewProjectWizardProps) {
  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [subtitle, setSubtitle] = useState('A curated photographic edition');
  const [author, setAuthor] = useState('');
  const [settings, setSettings] = useState<AlbumSettings>({
    ...DEFAULT_ALBUM_SETTINGS,
    backgroundColor: '#FFFFFF',
    textColor: '#000000',
    accentColor: '#000000',
    defaultTemplateId: 'auto',
    defaultDividerStyle: 'divider-page',
  });
  const [coverBg, setCoverBg] = useState('#FFFFFF');
  const [coverText, setCoverText] = useState('#000000');
  const [coverLayout, setCoverLayout] = useState<CoverConfig['layout']>('framed');
  const [startMode, setStartMode] = useState<'blank' | 'sample'>('blank');
  const [importMode, setImportMode] = useState<'blank' | 'sample' | 'files'>('blank');
  const [importedFiles, setImportedFiles] = useState<File[]>([]);
  const [splitSubfolders, setSplitSubfolders] = useState(false);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [sectionCount, setSectionCount] = useState(1);
  const [imagesPerSection, setImagesPerSection] = useState(8);
  const [pagesPerSection, setPagesPerSection] = useState(4);
  const [isCreating, setIsCreating] = useState(false);
  const [presetFilter, setPresetFilter] = useState<'all' | ThemeCategory>('all');
  const [fontPickerTarget, setFontPickerTarget] = useState<'heading' | 'body' | null>(null);
  const [availableFonts, setAvailableFonts] = useState<string[]>(() => getAllAvailableFontNames());
  const filesInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const zipInputRef = useRef<HTMLInputElement>(null);
  const prewarmSessionRef = useRef<ImportSession | null>(null);
  const handedOffRef = useRef(false);
  const [prewarmProgress, setPrewarmProgress] = useState<ImportProgressSnapshot | null>(null);

  useEffect(() => {
    return () => {
      // Cancel background session only if wizard closes without creating the album
      if (!handedOffRef.current && prewarmSessionRef.current) {
        prewarmSessionRef.current.cancel();
        prewarmSessionRef.current = null;
      }
    };
  }, []);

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

  // Preload visible preset heading/body fonts on Style & template step
  useEffect(() => {
    if (step !== 2) return;
    for (const preset of filteredPresets) {
      void loadGoogleFont(preset.headingFont);
    }
    void loadGoogleFont(settings.headingFont);
    void loadGoogleFont(settings.bodyFont);
  }, [step, filteredPresets, settings.headingFont, settings.bodyFont]);

  const addSelectedFiles = (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;
    let mergedList: File[] = [];
    setImportedFiles((prev) => {
      const seen = new Set(prev.map((f) => `${f.name}-${f.size}-${(f as File & { webkitRelativePath?: string }).webkitRelativePath || ''}`));
      const merged = [...prev];
      for (const f of incoming) {
        const key = `${f.name}-${f.size}-${(f as File & { webkitRelativePath?: string }).webkitRelativePath || ''}`;
        if (!seen.has(key)) {
          seen.add(key);
          merged.push(f);
        }
      }
      mergedList = merged;
      return merged;
    });
    setImportMode('files');
    setStartMode('blank');
    if (!name.trim()) {
      const firstRel = (incoming[0] as File & { webkitRelativePath?: string }).webkitRelativePath || '';
      const rootFolder = firstRel.includes('/') ? firstRel.split('/')[0] : '';
      if (rootFolder) setName(rootFolder);
    }

    // Start analyzing & generating thumbnails in the background immediately
    // while the user completes the remaining wizard steps!
    window.setTimeout(() => {
      const filesToWarm = mergedList.length > 0 ? mergedList : incoming;
      if (prewarmSessionRef.current) {
        prewarmSessionRef.current.cancel();
        prewarmSessionRef.current = null;
      }
      const session = startIncrementalImport(
        { kind: 'files', files: filesToWarm },
        {
          callbacks: {
            onProgress: (snap) => setPrewarmProgress(snap),
          },
        }
      );
      prewarmSessionRef.current = session;
      setPrewarmProgress(session.getSnapshot());
    }, 0);
  };

  const hasSubfolders = importedFiles.some((f) => {
    const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath || '';
    return rel.split('/').filter(Boolean).length >= 3;
  });

  const patchSettings = (p: Partial<AlbumSettings>) =>
    setSettings((prev) => ({ ...prev, ...p }));

  const applyThemePreset = (themeId: ThemeId) => {
    const t = getThemePreset(themeId);
    void loadGoogleFont(t.headingFont);
    void loadGoogleFont(t.bodyFont);
    patchSettings({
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
    setCoverBg(t.coverBg);
    setCoverText(t.coverText);
    setCoverLayout(t.coverLayout);
  };

  const isPresetExactMatch = (themeId: ThemeId) => {
    const t = getThemePreset(themeId);
    return (
      settings.backgroundColor.toLowerCase() === t.backgroundColor.toLowerCase() &&
      settings.textColor.toLowerCase() === t.textColor.toLowerCase() &&
      settings.accentColor.toLowerCase() === t.accentColor.toLowerCase() &&
      settings.headingFont === t.headingFont &&
      settings.bodyFont === t.bodyFont &&
      coverBg.toLowerCase() === t.coverBg.toLowerCase() &&
      coverText.toLowerCase() === t.coverText.toLowerCase() &&
      coverLayout === t.coverLayout
    );
  };

  const handleFinish = async () => {
    if (isCreating) return;
    setIsCreating(true);
    try {
      const finalName = name.trim() || 'Untitled Monograph';
      const dividerStyle = settings.defaultDividerStyle ?? 'divider-page';
      const count = Math.max(1, Math.min(8, sectionCount));
      const initialSections = Array.from({ length: count }, (_, idx) => ({
        title: `Chapter ${idx + 1}`,
        targetImageCount: imagesPerSection > 0 ? imagesPerSection : null,
        targetPageCount: pagesPerSection > 0 ? pagesPerSection : null,
        dividerStyle,
      }));

      const sessionToHandoff = importMode === 'files' ? prewarmSessionRef.current : null;
      if (sessionToHandoff) {
        handedOffRef.current = true;
      } else if (prewarmSessionRef.current) {
        prewarmSessionRef.current.cancel();
        prewarmSessionRef.current = null;
      }

      await onCreate({
        name: finalName,
        author: author.trim(),
        subtitle: subtitle.trim(),
        settings,
        cover: {
          title: finalName,
          subtitle: subtitle.trim(),
          author: author.trim(),
          spineText: finalName,
          backgroundColor: coverBg,
          textColor: coverText,
          layout: coverLayout,
        },
        initialSections,
        startMode: importMode === 'sample' ? 'sample' : 'blank',
        importMode,
        importedFiles: importMode === 'files' ? importedFiles : [],
        splitSubfolders: importMode === 'files' && hasSubfolders && splitSubfolders,
        prewarmedSession: sessionToHandoff,
      });
    } finally {
      setIsCreating(false);
    }
  };

  const previewTitle = name.trim() || 'Untitled Monograph';
  const ar = Math.max(
    0.65,
    Math.min(1.5, settings.trimWidthMm / Math.max(1, settings.trimHeightMm))
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="New album setup wizard"
      className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-[#111315]/50 p-3 backdrop-blur-[2px] sm:p-5"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isCreating) onClose();
      }}
    >
      <div
        data-tour="wizard-import-step"
        className="animate-panel-in flex h-full max-h-[min(740px,calc(100dvh-1.5rem))] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-[#E2E5EA] bg-white shadow-2xl"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-[#E2E5EA] px-5 py-3.5 sm:px-6">
          <div className="min-w-0">
            <h2 className="text-[16px] font-semibold tracking-[-0.02em] text-[#111315] sm:text-[17px]">
              Create new album
            </h2>
            <p className="mt-0.5 truncate text-[12px] text-[#666E7A]">
              Pick a starting style, then freely adjust colors, fonts, and layout anytime.
            </p>
          </div>
          <button
            type="button"
            disabled={isCreating}
            onClick={onClose}
            aria-label="Cancel new album wizard"
            className="btn-press ml-3 shrink-0 rounded-md p-2 text-[#4B525C] hover:bg-[#F1F2F5] hover:text-[#111315] disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Step bar */}
        <nav
          aria-label="Setup steps"
          className="grid shrink-0 grid-cols-4 border-b border-[#E2E5EA] bg-[#F7F8FA]"
        >
          {STEPS.map((s) => {
            const active = s.id === step;
            const done = s.id < step;
            return (
              <button
                key={s.id}
                type="button"
                disabled={isCreating}
                onClick={() => setStep(s.id)}
                className={`relative flex items-center justify-center gap-2 whitespace-nowrap px-2 py-2.5 text-[12px] font-medium transition-colors sm:py-3 ${
                  active
                    ? 'bg-white text-[#111315]'
                    : done
                      ? 'text-[#1D4ED8] hover:bg-white/60'
                      : 'text-[#666E7A] hover:text-[#111315]'
                }`}
              >
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-[10px] tabular-nums ${
                    active
                      ? 'bg-[#111315] text-white'
                      : done
                        ? 'bg-[#EFF6FF] text-[#1D4ED8]'
                        : 'bg-[#E9EBEF] text-[#666E7A]'
                  }`}
                >
                  {done ? <Check className="h-3 w-3" strokeWidth={2.5} /> : s.id + 1}
                </span>
                <span className="truncate">{s.label}</span>
                {active && <span className="absolute inset-x-0 bottom-0 h-[2px] bg-[#111315]" />}
              </button>
            );
          })}
        </nav>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-hidden lg:grid lg:grid-cols-[minmax(0,1fr)_300px] lg:grid-rows-[minmax(0,1fr)]">
          <div className="thin-scroll h-full min-h-0 overflow-y-auto px-5 py-4 sm:px-6 sm:py-5">
            {step === 0 && (
              <div className="space-y-5">
                <input
                  ref={filesInputRef}
                  type="file"
                  multiple
                  accept="image/*,.heic,.heif,.tif,.tiff,.zip"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files?.length) addSelectedFiles(e.target.files);
                    e.target.value = '';
                  }}
                />
                <input
                  ref={folderInputRef}
                  type="file"
                  multiple
                  webkitdirectory=""
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files?.length) addSelectedFiles(e.target.files);
                    e.target.value = '';
                  }}
                />
                <input
                  ref={zipInputRef}
                  type="file"
                  accept=".zip"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files?.length) addSelectedFiles(e.target.files);
                    e.target.value = '';
                  }}
                />

                <div>
                  <h3 className="text-[13px] font-semibold text-[#111315]">
                    Start by importing your photos
                  </h3>
                  <p className="mt-1 text-[12px] text-[#666E7A]">
                    Select images, a folder, or a ZIP archive first — or skip ahead and add photos later into Chapter 1.
                  </p>
                </div>

                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDraggingFiles(true);
                  }}
                  onDragLeave={(e) => {
                    if (e.currentTarget === e.target) setIsDraggingFiles(false);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDraggingFiles(false);
                    if (e.dataTransfer.files?.length) addSelectedFiles(e.dataTransfer.files);
                  }}
                  className={`flex flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-8 text-center transition-colors ${
                    isDraggingFiles
                      ? 'border-[#1D4ED8] bg-[#EFF6FF]'
                      : 'border-[#CBD0D8] bg-[#F7F8FA]'
                  }`}
                >
                  <Upload className="h-6 w-6 text-[#1D4ED8]" strokeWidth={1.75} />
                  <p className="mt-2 text-[13px] font-semibold text-[#111315]">
                    Drop photos, a folder, or ZIP archive here
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#666E7A]">
                    Original files stay untouched and stored locally in your browser.
                  </p>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => filesInputRef.current?.click()}
                      className="btn-press inline-flex items-center gap-1.5 rounded-md bg-[#111315] px-3.5 py-2 text-[12px] font-medium text-white hover:bg-[#252930]"
                    >
                      <ImagePlus className="h-3.5 w-3.5" strokeWidth={1.75} />
                      Choose photos
                    </button>
                    <button
                      type="button"
                      onClick={() => folderInputRef.current?.click()}
                      className="btn-press inline-flex items-center gap-1.5 rounded-md border border-[#CBD0D8] bg-white px-3.5 py-2 text-[12px] font-medium text-[#111315] hover:bg-[#F1F2F5]"
                    >
                      <FolderUp className="h-3.5 w-3.5 text-[#4B525C]" strokeWidth={1.75} />
                      Import folder
                    </button>
                    <button
                      type="button"
                      onClick={() => zipInputRef.current?.click()}
                      className="btn-press inline-flex items-center gap-1.5 rounded-md border border-[#CBD0D8] bg-white px-3.5 py-2 text-[12px] font-medium text-[#111315] hover:bg-[#F1F2F5]"
                    >
                      <FileArchive className="h-3.5 w-3.5 text-[#4B525C]" strokeWidth={1.75} />
                      Import ZIP
                    </button>
                  </div>
                </div>

                {importedFiles.length > 0 && importMode === 'files' && (
                  <div className="rounded-md border border-[#E2E5EA] bg-white p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-[12px] font-semibold text-[#111315] tabular-nums">
                          {importedFiles.length} file{importedFiles.length === 1 ? '' : 's'} queued for import
                        </span>
                        <p className="mt-0.5 truncate font-mono text-[10px] text-[#666E7A]">
                          {importedFiles
                            .slice(0, 4)
                            .map((f) => f.name)
                            .join(', ')}
                          {importedFiles.length > 4 ? ` +${importedFiles.length - 4} more` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (prewarmSessionRef.current) {
                            prewarmSessionRef.current.cancel();
                            prewarmSessionRef.current = null;
                          }
                          setPrewarmProgress(null);
                          setImportedFiles([]);
                          setImportMode('blank');
                        }}
                        className="btn-press inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[#B42318] hover:bg-[#FEF3F2]"
                      >
                        <Trash2 className="h-3 w-3" />
                        Clear
                      </button>
                    </div>
                    {prewarmProgress && (prewarmProgress.active || prewarmProgress.phase === 'done' || prewarmProgress.phase === 'cancelled') && (
                      <div className="mt-2.5 border-t border-[#E2E5EA] pt-2.5">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="inline-flex items-center gap-1.5 font-medium text-[#111315]">
                            {prewarmProgress.active && <Loader2 className="h-3 w-3 animate-spin text-[#1D4ED8]" />}
                            {prewarmProgress.phase === 'done'
                              ? `Ready · ${prewarmProgress.thumbnailsDone} analyzed in background`
                              : prewarmProgress.phase === 'cancelled'
                                ? prewarmProgress.label
                                : prewarmProgress.label}
                          </span>
                          {prewarmProgress.active && (
                            <button
                              type="button"
                              onClick={() => prewarmSessionRef.current?.cancel()}
                              className="btn-press text-[11px] font-medium text-[#B42318] hover:underline"
                            >
                              Cancel
                            </button>
                          )}
                        </div>
                        {prewarmProgress.total > 0 && prewarmProgress.active && (
                          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#ECEEF1]">
                            <div
                              className="h-full rounded-full bg-[#1D4ED8] transition-[width] duration-150"
                              style={{
                                width: `${Math.max(
                                  4,
                                  Math.min(
                                    99,
                                    Math.round(
                                      ((prewarmProgress.phase === 'thumbnails' || prewarmProgress.phase === 'duplicates'
                                        ? prewarmProgress.thumbnailsDone
                                        : prewarmProgress.metadataDone) /
                                        Math.max(1, prewarmProgress.total)) *
                                        100
                                    )
                                  )
                                )}%`,
                              }}
                            />
                          </div>
                        )}
                      </div>
                    )}
                    {hasSubfolders && (
                      <label className="mt-3 flex cursor-pointer items-center gap-2 border-t border-[#E2E5EA] pt-2.5 text-[12px] text-[#111315]">
                        <input
                          type="checkbox"
                          checked={splitSubfolders}
                          onChange={(e) => setSplitSubfolders(e.target.checked)}
                          className="accent-[#1D4ED8]"
                        />
                        Create separate chapters from subfolders (otherwise all photos go into Chapter 1)
                      </label>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => {
                      setImportMode('blank');
                      setStartMode('blank');
                    }}
                    className={`btn-press flex flex-col rounded-md border p-3.5 text-left ${
                      importMode === 'blank'
                        ? 'border-[#1D4ED8] bg-[#EFF6FF]/60 ring-1 ring-[#1D4ED8]/20'
                        : 'border-[#E2E5EA] hover:border-[#CBD0D8]'
                    }`}
                  >
                    <span className="text-[13px] font-semibold text-[#111315]">Start empty</span>
                    <span className="mt-0.5 text-[12px] text-[#4B525C]">
                      Begins with Chapter 1 ready for your own photos.
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setImportMode('sample');
                      setStartMode('sample');
                    }}
                    className={`btn-press flex flex-col rounded-md border p-3.5 text-left ${
                      importMode === 'sample'
                        ? 'border-[#1D4ED8] bg-[#EFF6FF]/60 ring-1 ring-[#1D4ED8]/20'
                        : 'border-[#E2E5EA] hover:border-[#CBD0D8]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#111315]">
                      <Sparkles className="h-3.5 w-3.5 text-[#1D4ED8]" strokeWidth={1.75} />
                      Include 12 sample plates
                    </span>
                    <span className="mt-0.5 text-[12px] text-[#4B525C]">
                      Populates spreads immediately so you can test layout &amp; PDF export.
                    </span>
                  </button>
                </div>
              </div>
            )}

            {step === 1 && (
              <div className="space-y-5">
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <label className="block sm:col-span-2">
                    <span className="text-[12px] font-medium text-[#4B525C]">Album title</span>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g., Kyoto Autumn 2026"
                      className="mt-1 w-full rounded-md border border-[#CBD0D8] px-3 py-2 text-[14px] text-[#111315] focus:border-[#1D4ED8] focus:outline-none"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[12px] font-medium text-[#4B525C]">Subtitle</span>
                    <input
                      type="text"
                      value={subtitle}
                      onChange={(e) => setSubtitle(e.target.value)}
                      className="mt-1 w-full rounded-md border border-[#E2E5EA] px-3 py-2 text-[13px] text-[#111315] focus:border-[#1D4ED8] focus:outline-none"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[12px] font-medium text-[#4B525C]">Author or studio</span>
                    <input
                      type="text"
                      value={author}
                      onChange={(e) => setAuthor(e.target.value)}
                      placeholder="Optional"
                      className="mt-1 w-full rounded-md border border-[#E2E5EA] px-3 py-2 text-[13px] text-[#111315] focus:border-[#1D4ED8] focus:outline-none"
                    />
                  </label>
                </div>

                <div>
                  <span className="text-[12px] font-semibold text-[#111315]">
                    Trim size &amp; format
                  </span>
                  <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {PAGE_FORMAT_PRESETS.map((preset) => {
                      const active = settings.formatPreset === preset.id;
                      const w = preset.id === 'custom' ? settings.trimWidthMm : preset.widthMm;
                      const h = preset.id === 'custom' ? settings.trimHeightMm : preset.heightMm;
                      const ratio = Math.max(0.55, Math.min(1.65, w / Math.max(1, h)));
                      const iconH = ratio >= 1 ? 20 / ratio : 20;
                      const iconW = ratio >= 1 ? 20 : 20 * ratio;

                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() =>
                            patchSettings({
                              formatPreset: preset.id,
                              trimWidthMm:
                                preset.id === 'custom' ? settings.trimWidthMm : preset.widthMm,
                              trimHeightMm:
                                preset.id === 'custom' ? settings.trimHeightMm : preset.heightMm,
                            })
                          }
                          className={`btn-press flex items-center gap-2.5 rounded-md border px-2.5 py-2 text-left ${
                            active
                              ? 'border-[#1D4ED8] bg-[#EFF6FF]/60 ring-1 ring-[#1D4ED8]/20'
                              : 'border-[#E2E5EA] hover:border-[#CBD0D8]'
                          }`}
                        >
                          <span
                            className="flex h-6 w-6 shrink-0 items-center justify-center"
                            aria-hidden="true"
                          >
                            <span
                              className={`rounded-[1px] border ${
                                active ? 'border-[#1D4ED8] bg-white' : 'border-[#9CA3AF] bg-[#F7F8FA]'
                              }`}
                              style={{ width: iconW, height: iconH }}
                            />
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate text-[12px] font-medium text-[#111315]">
                              {preset.label}
                            </span>
                            <span className="block font-mono text-[10px] text-[#666E7A] tabular-nums">
                              {w} × {h} mm
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {settings.formatPreset === 'custom' && (
                    <div className="mt-3 grid grid-cols-3 gap-3">
                      <label className="block text-[12px] font-medium text-[#4B525C]">
                        Width (mm)
                        <input
                          type="number"
                          min={100}
                          max={450}
                          value={settings.trimWidthMm}
                          onChange={(e) =>
                            patchSettings({
                              trimWidthMm:
                                Number(e.target.value) || getFormatPreset('custom').widthMm,
                            })
                          }
                          className="mt-1 w-full rounded-md border border-[#E2E5EA] px-2.5 py-1.5 font-mono text-[12px] tabular-nums"
                        />
                      </label>
                      <label className="block text-[12px] font-medium text-[#4B525C]">
                        Height (mm)
                        <input
                          type="number"
                          min={100}
                          max={450}
                          value={settings.trimHeightMm}
                          onChange={(e) =>
                            patchSettings({
                              trimHeightMm:
                                Number(e.target.value) || getFormatPreset('custom').heightMm,
                            })
                          }
                          className="mt-1 w-full rounded-md border border-[#E2E5EA] px-2.5 py-1.5 font-mono text-[12px] tabular-nums"
                        />
                      </label>
                      <label className="block text-[12px] font-medium text-[#4B525C]">
                        Bleed (mm)
                        <input
                          type="number"
                          min={0}
                          max={15}
                          step={0.5}
                          value={settings.bleedMm}
                          onChange={(e) =>
                            patchSettings({ bleedMm: Math.max(0, Number(e.target.value)) })
                          }
                          className="mt-1 w-full rounded-md border border-[#E2E5EA] px-2.5 py-1.5 font-mono text-[12px] tabular-nums"
                        />
                      </label>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3.5 border-t border-[#E2E5EA] pt-4 sm:grid-cols-2">
                  <label className="block text-[12px] font-medium text-[#4B525C]">
                    Binding
                    <select
                      value={settings.bindingType}
                      onChange={(e) => {
                        const bindingType = e.target.value as BindingType;
                        patchSettings({
                          bindingType,
                          coverBoardThicknessMm: getBindingSpec(bindingType).boardThicknessMm,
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
                    Paper stock
                    <select
                      value={settings.paperType}
                      onChange={(e) => {
                        const paperType = e.target.value as PaperType;
                        patchSettings({
                          paperType,
                          paperThicknessMm: getPaperSpec(paperType).sheetThicknessMm,
                        });
                      }}
                      className="mt-1 w-full rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-3 py-2 text-[12px] text-[#111315]"
                    >
                      {PAPER_SPECS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="space-y-5">
                {/* Compact mobile swatch preview strip */}
                <div className="flex items-center gap-3 rounded-md border border-[#E2E5EA] bg-[#F7F8FA] p-2.5 lg:hidden">
                  <div
                    className="flex h-11 w-14 shrink-0 flex-col items-center justify-center rounded-[2px] border border-black/15 px-1 text-center"
                    style={{ backgroundColor: coverBg, color: coverText }}
                  >
                    <span
                      className="truncate text-[8px] font-medium leading-none"
                      style={{ fontFamily: `"${settings.headingFont}", sans-serif` }}
                    >
                      Cover
                    </span>
                  </div>
                  <div
                    className="grid h-11 flex-1 grid-cols-2 overflow-hidden rounded-[2px] border border-black/15"
                    style={{ backgroundColor: settings.backgroundColor, color: settings.textColor }}
                  >
                    <div className="flex flex-col items-center justify-center border-r border-black/10 px-2">
                      <span
                        className="text-[9px] font-medium leading-none"
                        style={{ fontFamily: `"${settings.headingFont}", sans-serif` }}
                      >
                        Chapter 1
                      </span>
                      <span
                        className="mt-1 h-[1px] w-5"
                        style={{ backgroundColor: settings.accentColor }}
                      />
                    </div>
                    <div className="flex items-center justify-center px-2">
                      <span
                        className="truncate text-[8px] opacity-80"
                        style={{ fontFamily: `"${settings.bodyFont}", sans-serif` }}
                      >
                        Caption text
                      </span>
                    </div>
                  </div>
                </div>

                {/* Starting presets (grouped by category) */}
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
                            const active = isPresetExactMatch(t.id);
                            const frameTag =
                              t.defaultPhotoFrame === 'blue-tape' || t.defaultPhotoFrame === 'washi-polaroid'
                                ? 'tape'
                                : t.defaultPhotoFrame === 'postage-stamp'
                                  ? 'stamp'
                                  : t.defaultPhotoFrame === 'polaroid' || t.defaultPhotoFrame === 'vintage-card'
                                    ? 'polaroid'
                                    : null;
                            return (
                              <button
                                key={t.id}
                                type="button"
                                onClick={() => applyThemePreset(t.id)}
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

                {/* Freely editable colors */}
                <div className="border-t border-[#E2E5EA] pt-4">
                  <span className="text-[12px] font-semibold text-[#111315]">Colors</span>
                  <div className="mt-2 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
                    <label className="block text-[11px] font-medium text-[#4B525C]">
                      Page paper
                      <span className="mt-1 flex items-center gap-1.5 rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-2 py-1.5">
                        <input
                          type="color"
                          value={settings.backgroundColor}
                          onChange={(e) => patchSettings({ backgroundColor: e.target.value })}
                          className="h-5 w-5 shrink-0 cursor-pointer border-0 bg-transparent p-0"
                        />
                        <span className="truncate font-mono text-[10px] text-[#111315]">
                          {settings.backgroundColor.toUpperCase()}
                        </span>
                      </span>
                    </label>
                    <label className="block text-[11px] font-medium text-[#4B525C]">
                      Text ink
                      <span className="mt-1 flex items-center gap-1.5 rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-2 py-1.5">
                        <input
                          type="color"
                          value={settings.textColor}
                          onChange={(e) => patchSettings({ textColor: e.target.value })}
                          className="h-5 w-5 shrink-0 cursor-pointer border-0 bg-transparent p-0"
                        />
                        <span className="truncate font-mono text-[10px] text-[#111315]">
                          {settings.textColor.toUpperCase()}
                        </span>
                      </span>
                    </label>
                    <label className="block text-[11px] font-medium text-[#4B525C]">
                      Accent
                      <span className="mt-1 flex items-center gap-1.5 rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-2 py-1.5">
                        <input
                          type="color"
                          value={settings.accentColor}
                          onChange={(e) => patchSettings({ accentColor: e.target.value })}
                          className="h-5 w-5 shrink-0 cursor-pointer border-0 bg-transparent p-0"
                        />
                        <span className="truncate font-mono text-[10px] text-[#111315]">
                          {settings.accentColor.toUpperCase()}
                        </span>
                      </span>
                    </label>
                    <label className="block text-[11px] font-medium text-[#4B525C]">
                      Cover bg
                      <span className="mt-1 flex items-center gap-1.5 rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-2 py-1.5">
                        <input
                          type="color"
                          value={coverBg}
                          onChange={(e) => setCoverBg(e.target.value)}
                          className="h-5 w-5 shrink-0 cursor-pointer border-0 bg-transparent p-0"
                        />
                        <span className="truncate font-mono text-[10px] text-[#111315]">
                          {coverBg.toUpperCase()}
                        </span>
                      </span>
                    </label>
                    <label className="block text-[11px] font-medium text-[#4B525C]">
                      Cover text
                      <span className="mt-1 flex items-center gap-1.5 rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-2 py-1.5">
                        <input
                          type="color"
                          value={coverText}
                          onChange={(e) => setCoverText(e.target.value)}
                          className="h-5 w-5 shrink-0 cursor-pointer border-0 bg-transparent p-0"
                        />
                        <span className="truncate font-mono text-[10px] text-[#111315]">
                          {coverText.toUpperCase()}
                        </span>
                      </span>
                    </label>
                  </div>

                  {/* Quick palette swatches */}
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {ARCHIVAL_PALETTES.map((pal) => {
                      const active =
                        settings.backgroundColor.toLowerCase() ===
                          pal.backgroundColor.toLowerCase() &&
                        settings.textColor.toLowerCase() === pal.textColor.toLowerCase() &&
                        coverBg.toLowerCase() === pal.coverBg.toLowerCase();
                      return (
                        <button
                          key={pal.id}
                          type="button"
                          onClick={() => {
                            patchSettings({
                              backgroundColor: pal.backgroundColor,
                              textColor: pal.textColor,
                              accentColor: pal.accentColor,
                            });
                            setCoverBg(pal.coverBg);
                            setCoverText(pal.coverText);
                          }}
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

                {/* Typography & cover layout */}
                <div className="grid grid-cols-1 gap-3 border-t border-[#E2E5EA] pt-4 sm:grid-cols-3">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="wizard-heading-font" className="text-[12px] font-medium text-[#4B525C]">
                        Heading font
                      </label>
                      <button
                        type="button"
                        onClick={() => setFontPickerTarget('heading')}
                        className="btn-press inline-flex items-center gap-1 text-[11px] font-medium text-[#1D4ED8] hover:underline"
                      >
                        <Type className="h-3 w-3" />
                        Browse / import
                      </button>
                    </div>
                    <select
                      id="wizard-heading-font"
                      value={settings.headingFont}
                      onChange={(e) => {
                        void loadGoogleFont(e.target.value);
                        patchSettings({ headingFont: e.target.value });
                      }}
                      className="mt-1 w-full rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-2.5 py-2 text-[12px] text-[#111315]"
                    >
                      {!availableFonts.includes(settings.headingFont) && (
                        <option value={settings.headingFont}>{settings.headingFont}</option>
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
                      <label htmlFor="wizard-body-font" className="text-[12px] font-medium text-[#4B525C]">
                        Body &amp; caption font
                      </label>
                      <button
                        type="button"
                        onClick={() => setFontPickerTarget('body')}
                        className="btn-press inline-flex items-center gap-1 text-[11px] font-medium text-[#1D4ED8] hover:underline"
                      >
                        <Type className="h-3 w-3" />
                        Browse / import
                      </button>
                    </div>
                    <select
                      id="wizard-body-font"
                      value={settings.bodyFont}
                      onChange={(e) => {
                        void loadGoogleFont(e.target.value);
                        patchSettings({ bodyFont: e.target.value });
                      }}
                      className="mt-1 w-full rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-2.5 py-2 text-[12px] text-[#111315]"
                    >
                      {!availableFonts.includes(settings.bodyFont) && (
                        <option value={settings.bodyFont}>{settings.bodyFont}</option>
                      )}
                      {availableFonts.map((fontName) => (
                        <option key={fontName} value={fontName}>
                          {fontName}
                        </option>
                      ))}
                    </select>
                  </div>
                  <label className="block text-[12px] font-medium text-[#4B525C]">
                    Cover layout
                    <select
                      value={coverLayout}
                      onChange={(e) => setCoverLayout(e.target.value as CoverConfig['layout'])}
                      className="mt-1 w-full rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-2.5 py-2 text-[12px] text-[#111315]"
                    >
                      <option value="framed">Framed</option>
                      <option value="full-bleed-safe">Full bleed</option>
                      <option value="typographic">Typographic</option>
                      <option value="split">Split</option>
                    </select>
                  </label>
                </div>

                {/* Page layout rhythm */}
                <div className="border-t border-[#E2E5EA] pt-4">
                  <span className="text-[12px] font-semibold text-[#111315]">
                    Default page layout
                  </span>
                  <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {PAGE_LAYOUT_TEMPLATES.map((tpl) => {
                      const active = (settings.defaultTemplateId ?? 'auto') === tpl.id;
                      return (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => patchSettings({ defaultTemplateId: tpl.id })}
                          className={`btn-press flex flex-col rounded-md border px-2.5 py-2 text-left ${
                            active
                              ? 'border-[#1D4ED8] bg-[#EFF6FF]/60 ring-1 ring-[#1D4ED8]/20'
                              : 'border-[#E2E5EA] hover:border-[#CBD0D8]'
                          }`}
                        >
                          <span className="text-[12px] font-semibold text-[#111315]">
                            {tpl.label}
                          </span>
                          <span className="mt-0.5 text-[10px] leading-tight text-[#666E7A]">
                            {tpl.desc}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Section opening & toggles */}
                <div className="grid grid-cols-1 gap-4 border-t border-[#E2E5EA] pt-4 sm:grid-cols-[1fr_auto] sm:items-end">
                  <div>
                    <span className="text-[12px] font-semibold text-[#111315]">
                      Chapter opening page
                    </span>
                    <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                      {SECTION_OPENING_OPTIONS.map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => patchSettings({ defaultDividerStyle: id })}
                          className={`btn-press whitespace-nowrap rounded-md border px-2.5 py-1.5 text-[11px] font-medium ${
                            (settings.defaultDividerStyle ?? 'divider-page') === id
                              ? 'border-[#111315] bg-[#111315] text-white'
                              : 'border-[#E2E5EA] text-[#4B525C] hover:border-[#CBD0D8]'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-4 pb-1 text-[12px] text-[#111315]">
                    <label className="flex cursor-pointer items-center gap-2 whitespace-nowrap">
                      <input
                        type="checkbox"
                        checked={settings.showPageNumbers}
                        onChange={(e) => patchSettings({ showPageNumbers: e.target.checked })}
                        className="accent-[#111315]"
                      />
                      Page numbers
                    </label>
                    <label className="flex cursor-pointer items-center gap-2 whitespace-nowrap">
                      <input
                        type="checkbox"
                        checked={settings.showCaptions}
                        onChange={(e) => patchSettings({ showCaptions: e.target.checked })}
                        className="accent-[#111315]"
                      />
                      Caption space
                    </label>
                  </div>
                </div>
              </div>
            )}

            {step === 3 && (
              <div className="space-y-5">
                <div>
                  <span className="text-[12px] font-semibold text-[#111315]">
                    Initial chapters &amp; image plan
                  </span>
                  <p className="mt-1 text-[12px] text-[#666E7A]">
                    Starts with Chapter 1 by default. Click any chapter in the sidebar later to import directly into it.
                  </p>
                  <div className="mt-3.5 grid grid-cols-1 gap-3.5 sm:grid-cols-3">
                    <label className="block text-[12px] font-medium text-[#4B525C]">
                      Number of chapters
                      <input
                        type="number"
                        min={1}
                        max={8}
                        value={sectionCount}
                        onChange={(e) =>
                          setSectionCount(Math.max(1, Math.min(8, Number(e.target.value) || 1)))
                        }
                        className="mt-1.5 w-full rounded-md border border-[#E2E5EA] px-3 py-2 font-mono text-[13px] tabular-nums"
                      />
                    </label>
                    <label className="block text-[12px] font-medium text-[#4B525C]">
                      Target images / chapter
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={imagesPerSection}
                        onChange={(e) =>
                          setImagesPerSection(Math.max(0, Number(e.target.value) || 0))
                        }
                        className="mt-1.5 w-full rounded-md border border-[#E2E5EA] px-3 py-2 font-mono text-[13px] tabular-nums"
                      />
                    </label>
                    <label className="block text-[12px] font-medium text-[#4B525C]">
                      Target pages / chapter
                      <input
                        type="number"
                        min={0}
                        max={60}
                        value={pagesPerSection}
                        onChange={(e) =>
                          setPagesPerSection(Math.max(0, Number(e.target.value) || 0))
                        }
                        className="mt-1.5 w-full rounded-md border border-[#E2E5EA] px-3 py-2 font-mono text-[13px] tabular-nums"
                      />
                    </label>
                  </div>
                </div>

                <dl className="grid grid-cols-2 gap-3 rounded-md bg-[#F7F8FA] p-4 text-[12px] sm:grid-cols-5">
                  <div>
                    <dt className="text-[11px] text-[#666E7A]">Starting photos</dt>
                    <dd className="mt-0.5 truncate font-medium text-[#111315] tabular-nums">
                      {importMode === 'files'
                        ? `${importedFiles.length} file${importedFiles.length === 1 ? '' : 's'}`
                        : importMode === 'sample'
                          ? '12 sample plates'
                          : 'Empty'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[#666E7A]">Format</dt>
                    <dd className="mt-0.5 font-mono font-medium text-[#111315] tabular-nums">
                      {settings.trimWidthMm}×{settings.trimHeightMm} mm
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[#666E7A]">Paper / Ink</dt>
                    <dd className="mt-0.5 flex items-center gap-1.5 font-mono text-[11px] font-medium text-[#111315]">
                      <span
                        className="inline-block h-3 w-3 rounded-[2px] border border-black/20"
                        style={{ backgroundColor: settings.backgroundColor }}
                      />
                      <span
                        className="inline-block h-3 w-3 rounded-[2px] border border-black/20"
                        style={{ backgroundColor: settings.textColor }}
                      />
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[#666E7A]">Heading font</dt>
                    <dd className="mt-0.5 truncate font-medium text-[#111315]">
                      {settings.headingFont}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[#666E7A]">Default layout</dt>
                    <dd className="mt-0.5 truncate font-medium text-[#111315]">
                      {PAGE_LAYOUT_TEMPLATES.find(
                        (t) => t.id === (settings.defaultTemplateId ?? 'auto')
                      )?.label ?? 'Adaptive'}
                    </dd>
                  </div>
                </dl>
              </div>
            )}
          </div>

          {/* Right Live Preview (desktop) */}
          <div className="thin-scroll hidden h-full min-h-0 flex-col items-center overflow-y-auto border-l border-[#E2E5EA] bg-[#ECEEF1] p-5 lg:flex">
            <div className="my-auto flex w-full flex-col items-center gap-5">
              {/* Live Cover Preview */}
              <div className="flex w-full flex-col items-center">
                <div
                  className="page-shadow flex w-full max-w-[216px] flex-col items-center justify-between border border-black/10 p-4 text-center transition-colors duration-150"
                  style={{
                    aspectRatio: ar,
                    backgroundColor: coverBg,
                    color: coverText,
                  }}
                >
                  {coverLayout !== 'typographic' && (
                    <div className="mb-2.5 w-full flex-1 bg-black/[0.08]" />
                  )}
                  <div className={coverLayout === 'typographic' ? 'my-auto' : ''}>
                    <div
                      className="text-[13px] font-medium leading-tight"
                      style={{ fontFamily: `"${settings.headingFont}", sans-serif` }}
                    >
                      {previewTitle}
                    </div>
                    {subtitle && (
                      <div
                        className="mt-1 text-[9px] opacity-75"
                        style={{ fontFamily: `"${settings.bodyFont}", sans-serif` }}
                      >
                        {subtitle}
                      </div>
                    )}
                  </div>
                  {author && (
                    <div className="mt-1.5 text-[7.5px] tracking-[0.14em] opacity-65">
                      {author.toUpperCase()}
                    </div>
                  )}
                </div>
                <span className="mt-1.5 font-mono text-[10px] text-[#4B525C] tabular-nums">
                  Cover · {settings.trimWidthMm} × {settings.trimHeightMm} mm
                </span>
              </div>

              {/* Live Interior Spread Preview */}
              <div className="flex w-full flex-col items-center">
                <div
                  className="page-shadow-spread grid w-full grid-cols-2 overflow-hidden border border-black/10 transition-colors duration-150"
                  style={{
                    aspectRatio: ar * 2,
                    backgroundColor: settings.backgroundColor,
                    color: settings.textColor,
                  }}
                >
                  <div className="flex flex-col items-center justify-center border-r border-black/10 p-2.5 text-center">
                    <div
                      className="text-[10px] font-medium"
                      style={{ fontFamily: `"${settings.headingFont}", sans-serif` }}
                    >
                      Chapter 1
                    </div>
                    <div
                      className="my-1.5 h-[1px] w-6"
                      style={{ backgroundColor: settings.accentColor }}
                    />
                    <div
                      className="text-[7px] italic opacity-75"
                      style={{ fontFamily: `"${settings.bodyFont}", sans-serif` }}
                    >
                      Opening description
                    </div>
                  </div>
                  <div className="relative grid grid-cols-[1.2fr_1fr] gap-1.5 p-2.5">
                    <div className="bg-black/[0.08]" />
                    <div className="grid grid-rows-2 gap-1.5">
                      <div className="bg-black/[0.06]" />
                      <div className="bg-black/[0.1]" />
                    </div>
                    {settings.showPageNumbers && (
                      <span className="absolute bottom-1 right-1.5 font-mono text-[6px] opacity-55">
                        2
                      </span>
                    )}
                  </div>
                </div>
                <span className="mt-1.5 font-mono text-[10px] text-[#4B525C]">
                  {settings.headingFont.split(' ')[0]} / {settings.bodyFont.split(' ')[0]}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Fixed footer */}
        <div className="relative z-10 flex shrink-0 items-center justify-between border-t border-[#E2E5EA] bg-[#F7F8FA] px-5 py-3 sm:px-6">
          <button
            type="button"
            disabled={isCreating}
            onClick={step === 0 ? onClose : () => setStep((s) => Math.max(0, s - 1))}
            className="btn-press inline-flex min-w-[88px] items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-[#CBD0D8] bg-white px-3.5 py-2 text-[12px] font-medium text-[#111315] hover:bg-[#F1F2F5] disabled:opacity-50"
          >
            {step > 0 && <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} />}
            {step === 0 ? 'Cancel' : 'Back'}
          </button>

          <span className="font-mono text-[11px] text-[#666E7A] tabular-nums">
            Step {step + 1} of {STEPS.length}
          </span>

          {step < STEPS.length - 1 ? (
            <button
              type="button"
              onClick={() => setStep((s) => Math.min(STEPS.length - 1, s + 1))}
              className="btn-press inline-flex min-w-[116px] items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-[#111315] px-4 py-2 text-[12px] font-medium text-white hover:bg-[#252930]"
            >
              Next
              <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          ) : (
            <button
              type="button"
              disabled={isCreating}
              onClick={() => void handleFinish()}
              className="btn-press inline-flex min-w-[128px] items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-[#111315] px-4 py-2 text-[12px] font-medium text-white hover:bg-[#252930] disabled:opacity-60"
            >
              {isCreating ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Creating...
                </>
              ) : (
                <>
                  <Check className="h-3.5 w-3.5" strokeWidth={2} />
                  Create album
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {fontPickerTarget && (
        <FontPickerModal
          label={fontPickerTarget === 'heading' ? 'Choose heading font' : 'Choose body & caption font'}
          value={fontPickerTarget === 'heading' ? settings.headingFont : settings.bodyFont}
          onChange={(fontFamily) => {
            if (fontPickerTarget === 'heading') patchSettings({ headingFont: fontFamily });
            else patchSettings({ bodyFont: fontFamily });
          }}
          onClose={() => setFontPickerTarget(null)}
          onNotify={onNotify}
        />
      )}
    </div>
  );
}
