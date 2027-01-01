import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Loader2, Search, Trash2, Type, Upload, X } from 'lucide-react';
import {
  CURATED_GOOGLE_FONTS,
  getCustomFonts,
  importCustomFontFile,
  loadGoogleFont,
  removeCustomFont,
  subscribeFontChanges,
  type FontCategory,
  type StoredCustomFont,
} from '../engine/fontManager';

interface FontPickerProps {
  value: string;
  label?: string;
  onChange: (fontFamily: string) => void;
  onClose?: () => void;
  /** Optional inline trigger mode — if omitted, renders the full modal picker directly */
  inline?: boolean;
  onNotify?: (kind: 'success' | 'error' | 'info', msg: string, detail?: string) => void;
}

const CATEGORIES: { id: 'all' | FontCategory; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'sans', label: 'Sans' },
  { id: 'serif', label: 'Serif' },
  { id: 'display', label: 'Display' },
  { id: 'handwriting', label: 'Script' },
  { id: 'mono', label: 'Mono' },
];

export function FontPickerModal({
  value,
  label = 'Choose font',
  onChange,
  onClose,
  onNotify,
}: Omit<FontPickerProps, 'inline'>) {
  const [tab, setTab] = useState<'google' | 'custom'>('google');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'all' | FontCategory>('all');
  const [customFonts, setCustomFonts] = useState<StoredCustomFont[]>(() => getCustomFonts());
  const [customFontName, setCustomFontName] = useState('');
  const [loadingFont, setLoadingFont] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [manualGoogleName, setManualGoogleName] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return subscribeFontChanges(() => setCustomFonts(getCustomFonts()));
  }, []);

  const filteredGoogle = useMemo(() => {
    const q = query.trim().toLowerCase();
    return CURATED_GOOGLE_FONTS.filter((f) => {
      if (category !== 'all' && f.category !== category) return false;
      if (q && !f.family.toLowerCase().includes(q) && !f.category.includes(q)) return false;
      return true;
    });
  }, [query, category]);

  // Preload visible curated Google Fonts gently for true live previews
  useEffect(() => {
    if (tab !== 'google') return;
    const sample = filteredGoogle.slice(0, 14);
    for (const f of sample) {
      void loadGoogleFont(f.family);
    }
  }, [tab, filteredGoogle]);

  const handleSelectGoogle = async (family: string) => {
    setErrorMsg(null);
    setLoadingFont(family);
    try {
      const ok = await loadGoogleFont(family);
      if (!ok) {
        setErrorMsg(`Could not load "${family}" from Google Fonts. Check the exact spelling or your connection.`);
        onNotify?.('error', `Could not load "${family}"`);
        return;
      }
      onChange(family);
      onNotify?.('success', `Font set to "${family}"`);
      onClose?.();
    } finally {
      setLoadingFont(null);
    }
  };

  const handleImportFile = async (file: File) => {
    setErrorMsg(null);
    setImporting(true);
    try {
      const entry = await importCustomFontFile(file, customFontName);
      setCustomFontName('');
      setCustomFonts(getCustomFonts());
      onChange(entry.family);
      onNotify?.('success', `Imported font "${entry.family}"`, file.name);
      onClose?.();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to import font';
      setErrorMsg(msg);
      onNotify?.('error', 'Font import failed', msg);
    } finally {
      setImporting(false);
    }
  };

  const handleDeleteCustom = (family: string) => {
    removeCustomFont(family);
    setCustomFonts(getCustomFonts());
    onNotify?.('info', `Removed custom font "${family}"`);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={label}
      className="animate-fade-in fixed inset-0 z-[80] flex items-center justify-center bg-[#111315]/50 p-4 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="animate-panel-in flex h-[min(620px,calc(100dvh-2rem))] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-[#E2E5EA] bg-white shadow-2xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-[#E2E5EA] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-[#EFF6FF] text-[#1D4ED8]">
              <Type className="h-4 w-4" strokeWidth={1.75} />
            </div>
            <div>
              <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-[#111315]">
                {label}
              </h2>
              <p className="text-[11px] text-[#666E7A]">
                Pick any Google Font or import your own .ttf, .otf, .woff, or .woff2 file.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close font picker"
            className="btn-press rounded-md p-1.5 text-[#666E7A] hover:bg-[#F1F2F5] hover:text-[#111315]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex shrink-0 items-center gap-5 border-b border-[#E2E5EA] px-5">
          <button
            type="button"
            onClick={() => setTab('google')}
            className={`btn-press relative py-2.5 text-[12px] font-medium ${
              tab === 'google' ? 'text-[#111315]' : 'text-[#666E7A] hover:text-[#111315]'
            }`}
          >
            Google Fonts
            {tab === 'google' && <span className="absolute inset-x-0 bottom-0 h-[2px] bg-[#111315]" />}
          </button>
          <button
            type="button"
            onClick={() => setTab('custom')}
            className={`btn-press relative py-2.5 text-[12px] font-medium tabular-nums ${
              tab === 'custom' ? 'text-[#111315]' : 'text-[#666E7A] hover:text-[#111315]'
            }`}
          >
            Imported fonts ({customFonts.length})
            {tab === 'custom' && <span className="absolute inset-x-0 bottom-0 h-[2px] bg-[#111315]" />}
          </button>
        </div>

        {errorMsg && (
          <div className="shrink-0 border-b border-[#FECDCA] bg-[#FEF3F2] px-5 py-2 text-[12px] text-[#B42318]">
            {errorMsg}
          </div>
        )}

        {tab === 'google' ? (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {/* Search + manual Google Font loader */}
            <div className="shrink-0 space-y-2.5 border-b border-[#E2E5EA] bg-[#F7F8FA] px-5 py-3">
              <div className="flex flex-wrap gap-2">
                <div className="relative min-w-[180px] flex-1">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#666E7A]" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search curated fonts..."
                    className="w-full rounded-md border border-[#E2E5EA] bg-white py-1.5 pl-8 pr-3 text-[12px] text-[#111315] focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (manualGoogleName.trim()) void handleSelectGoogle(manualGoogleName.trim());
                  }}
                  className="flex shrink-0 items-center gap-1.5"
                >
                  <input
                    type="text"
                    value={manualGoogleName}
                    onChange={(e) => setManualGoogleName(e.target.value)}
                    placeholder="Any Google Font name"
                    className="w-[168px] rounded-md border border-[#E2E5EA] bg-white px-2.5 py-1.5 text-[12px] text-[#111315] focus:border-[#1D4ED8] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!manualGoogleName.trim() || loadingFont !== null}
                    className="btn-press inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-[#111315] px-3 py-1.5 text-[12px] font-medium text-white hover:bg-[#252930] disabled:opacity-45"
                  >
                    {loadingFont === manualGoogleName.trim() ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      'Load'
                    )}
                  </button>
                </form>
              </div>

              <div className="flex flex-wrap gap-1">
                {CATEGORIES.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCategory(c.id)}
                    className={`btn-press rounded-md px-2.5 py-1 text-[11px] font-medium ${
                      category === c.id
                        ? 'bg-[#111315] text-white'
                        : 'bg-white text-[#4B525C] hover:bg-[#E9EBEF] hover:text-[#111315]'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Font list */}
            <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-5 py-3">
              {filteredGoogle.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
                  <p className="text-[12px] text-[#666E7A]">
                    No curated match for &ldquo;{query}&rdquo;.
                  </p>
                  {query.trim() && (
                    <button
                      type="button"
                      onClick={() => void handleSelectGoogle(query.trim())}
                      className="btn-press rounded-md bg-[#1D4ED8] px-3 py-1.5 text-[12px] font-medium text-white hover:bg-[#1E40AF]"
                    >
                      Load &ldquo;{query.trim()}&rdquo; from Google Fonts
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {filteredGoogle.map((f) => {
                    const active = f.family.toLowerCase() === value.toLowerCase();
                    const isLoading = loadingFont === f.family;
                    return (
                      <button
                        key={f.family}
                        type="button"
                        onClick={() => void handleSelectGoogle(f.family)}
                        className={`btn-press flex items-center justify-between gap-2 rounded-md border px-3 py-2.5 text-left transition-colors ${
                          active
                            ? 'border-[#1D4ED8] bg-[#EFF6FF]/70 ring-1 ring-[#1D4ED8]/20'
                            : 'border-[#E2E5EA] bg-white hover:border-[#CBD0D8] hover:bg-[#F7F8FA]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div
                            className="truncate text-[16px] leading-tight text-[#111315]"
                            style={{ fontFamily: `"${f.family}", sans-serif` }}
                          >
                            {f.family}
                          </div>
                          <div className="mt-0.5 text-[10px] capitalize text-[#666E7A]">
                            {f.category}
                          </div>
                        </div>
                        {isLoading ? (
                          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#1D4ED8]" />
                        ) : active ? (
                          <Check className="h-4 w-4 shrink-0 text-[#1D4ED8]" strokeWidth={2.5} />
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="thin-scroll min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5">
            <input
              ref={fileInputRef}
              type="file"
              accept=".ttf,.otf,.woff,.woff2"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleImportFile(file);
                e.target.value = '';
              }}
            />

            <div className="rounded-lg border-2 border-dashed border-[#CBD0D8] bg-[#F7F8FA] p-6 text-center">
              <Upload className="mx-auto h-6 w-6 text-[#1D4ED8]" strokeWidth={1.75} />
              <p className="mt-2 text-[13px] font-semibold text-[#111315]">
                Import a custom font file
              </p>
              <p className="mt-0.5 text-[11px] text-[#666E7A]">
                Supports .ttf, .otf, .woff, and .woff2 (up to 4 MB). Stored locally in your browser.
              </p>
              <div className="mx-auto mt-4 flex max-w-sm flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  value={customFontName}
                  onChange={(e) => setCustomFontName(e.target.value)}
                  placeholder="Optional font name"
                  className="flex-1 rounded-md border border-[#CBD0D8] bg-white px-3 py-1.5 text-[12px] text-[#111315] focus:border-[#1D4ED8] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={importing}
                  onClick={() => fileInputRef.current?.click()}
                  className="btn-press inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-[#111315] px-4 py-1.5 text-[12px] font-medium text-white hover:bg-[#252930] disabled:opacity-50"
                >
                  {importing ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Importing...
                    </>
                  ) : (
                    <>
                      <Upload className="h-3.5 w-3.5" strokeWidth={1.75} />
                      Choose font file
                    </>
                  )}
                </button>
              </div>
            </div>

            <div>
              <h3 className="mb-2 text-[12px] font-semibold text-[#111315]">
                Your imported fonts
              </h3>
              {customFonts.length === 0 ? (
                <p className="text-[12px] text-[#666E7A]">
                  No custom fonts imported yet.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {customFonts.map((f) => {
                    const active = f.family.toLowerCase() === value.toLowerCase();
                    return (
                      <div
                        key={f.family}
                        className={`flex items-center justify-between gap-2 rounded-md border px-3 py-2 ${
                          active
                            ? 'border-[#1D4ED8] bg-[#EFF6FF]/60'
                            : 'border-[#E2E5EA] bg-white'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onChange(f.family);
                            onNotify?.('success', `Font set to "${f.family}"`);
                            onClose?.();
                          }}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div
                            className="truncate text-[16px] leading-tight text-[#111315]"
                            style={{ fontFamily: `"${f.family}", sans-serif` }}
                          >
                            {f.family}
                          </div>
                          <div className="truncate font-mono text-[10px] text-[#666E7A]">
                            {f.fileName}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteCustom(f.family)}
                          aria-label={`Remove ${f.family}`}
                          title="Remove imported font"
                          className="btn-press shrink-0 rounded-md p-1.5 text-[#666E7A] hover:bg-[#FEF3F2] hover:text-[#B42318]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
