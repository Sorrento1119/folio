import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  Copy,
  Download,
  ExternalLink,
  FolderOpen,
  FolderUp,
  HelpCircle,
  LayoutGrid,
  List,
  Menu,
  Moon,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { PhotoAsset, ProjectSummary } from '../types/photobook';
import { loadAssetsByIds } from '../engine/assetStorage';
import { FOLIO_LINKS, hasConfiguredUrl } from '../config/projectLinks';
import { AssetThumb } from './AssetThumb';
import { FolioLogo } from './FolioLogo';

interface DashboardHomeProps {
  summaries: ProjectSummary[];
  activeProjectId: string | null;
  onNewProject: () => void;
  onOpenProject: (id: string) => void;
  onReturnToActive: () => void;
  onRenameProject: (id: string, nextName: string) => void;
  onDuplicateProject: (id: string) => void;
  onDeleteProject: (id: string) => void;
  onExportFolioById: (id: string) => void;
  onImportFolioFile: (file: File) => void;
  onImportFolderFiles?: (files: FileList) => void;
  onCreateSampleProject: () => void;
  onStartTutorial?: () => void;
  uiTheme?: 'light' | 'dark';
  onToggleTheme?: () => void;
}

type SidebarSection = 'recents' | 'all' | 'formats';
type SortMode = 'updated' | 'name' | 'pages' | 'photos';
type ViewLayout = 'grid' | 'list';

const FORMAT_STARTERS = [
  { id: 'A4-landscape', title: 'A4 Landscape', size: '297 × 210 mm', ratio: '297 / 210', desc: 'Classic wide monograph spread' },
  { id: 'A4-portrait', title: 'A4 Portrait', size: '210 × 297 mm', ratio: '210 / 297', desc: 'Tall editorial photo magazine' },
  { id: 'A5-portrait', title: 'A5 Portrait', size: '148 × 210 mm', ratio: '148 / 210', desc: 'Compact zine or journal format' },
  { id: 'square-210', title: 'Square 21', size: '210 × 210 mm', ratio: '1 / 1', desc: 'Balanced square archival album' },
] as const;

function formatModifiedDate(ts: number): string {
  const diffMs = Date.now() - ts;
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function ProjectCoverPreview({
  summary,
  compact = false,
}: {
  summary: ProjectSummary;
  compact?: boolean;
}) {
  const [asset, setAsset] = useState<PhotoAsset | null>(null);

  useEffect(() => {
    let active = true;
    if (!summary.coverAssetId) {
      setAsset(null);
      return;
    }
    void loadAssetsByIds([summary.coverAssetId]).then((res) => {
      if (active) setAsset(res[0] ?? null);
    });
    return () => {
      active = false;
    };
  }, [summary.coverAssetId]);

  const w = summary.trimWidthMm || 297;
  const h = summary.trimHeightMm || 210;
  const ar = Math.max(0.68, Math.min(1.55, w / Math.max(1, h)));
  const bg = summary.coverBg || '#FFFFFF';
  const ink = summary.coverText || '#111315';

  if (compact) {
    return (
      <div
        className="flex h-9 w-12 shrink-0 items-center justify-center overflow-hidden rounded-[3px] border border-[#E2E5EA] bg-[#ECEEF1] p-1"
      >
        <div
          className="flex max-h-full max-w-full items-center justify-center overflow-hidden rounded-[1px]"
          style={{
            aspectRatio: ar,
            height: ar >= 1 ? 'auto' : '100%',
            width: ar >= 1 ? '100%' : 'auto',
            backgroundColor: bg,
            color: ink,
          }}
        >
          {asset ? (
            <AssetThumb asset={asset} fit="cover" className="h-full w-full" />
          ) : (
            <BookOpen className="h-3 w-3 opacity-40" strokeWidth={1.5} />
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex aspect-[4/3] w-full items-center justify-center rounded-[4px] bg-[#ECEEF1] p-5">
      <div
        className="page-shadow flex max-h-full max-w-full flex-col items-center justify-between overflow-hidden rounded-[2px] p-3 text-center transition-transform duration-150 group-hover:-translate-y-0.5"
        style={{
          aspectRatio: ar,
          height: ar >= 1 ? 'auto' : '100%',
          width: ar >= 1 ? '86%' : 'auto',
          backgroundColor: bg,
          color: ink,
        }}
      >
        {asset ? (
          <div className="flex w-full flex-1 items-center justify-center overflow-hidden pb-1.5">
            <AssetThumb asset={asset} fit="contain" className="max-h-full max-w-full" />
          </div>
        ) : (
          <div className="flex w-full flex-1 items-center justify-center pb-1">
            <BookOpen className="h-5 w-5 opacity-25" strokeWidth={1.5} />
          </div>
        )}
        <div className="w-full truncate px-1">
          <div
            className="truncate text-[10.5px] font-medium leading-tight tracking-[-0.01em]"
            style={{ fontFamily: `"${summary.headingFont || 'Plus Jakarta Sans'}", sans-serif` }}
          >
            {summary.coverTitle || summary.name}
          </div>
        </div>
      </div>
    </div>
  );
}

export function DashboardHome({
  summaries,
  activeProjectId,
  onNewProject,
  onOpenProject,
  onReturnToActive,
  onRenameProject,
  onDuplicateProject,
  onDeleteProject,
  onExportFolioById,
  onImportFolioFile,
  onImportFolderFiles,
  onCreateSampleProject,
  onStartTutorial,
  uiTheme = 'light',
  onToggleTheme,
}: DashboardHomeProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const [section, setSection] = useState<SidebarSection>('recents');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortMode>('updated');
  const [layout, setLayout] = useState<ViewLayout>('grid');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Inline rename state
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  // In-app delete confirmation modal (never window.confirm)
  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState<ProjectSummary | null>(null);

  const filteredSummaries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = q
      ? summaries.filter(
          (s) =>
            s.name.toLowerCase().includes(q) ||
            (s.coverTitle && s.coverTitle.toLowerCase().includes(q)) ||
            s.formatPreset.toLowerCase().includes(q)
        )
      : [...summaries];

    list.sort((a, b) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name);
      if (sortBy === 'pages') return b.pageCount - a.pageCount || b.updatedAt - a.updatedAt;
      if (sortBy === 'photos') return b.photoCount - a.photoCount || b.updatedAt - a.updatedAt;
      return b.updatedAt - a.updatedAt;
    });
    return list;
  }, [summaries, searchQuery, sortBy]);

  const startRename = (s: ProjectSummary) => {
    setRenamingId(s.id);
    setRenameDraft(s.name);
  };

  const commitRename = () => {
    if (!renamingId) return;
    const trimmed = renameDraft.trim();
    const orig = summaries.find((s) => s.id === renamingId);
    if (trimmed && orig && trimmed !== orig.name) {
      onRenameProject(renamingId, trimmed);
    }
    setRenamingId(null);
    setRenameDraft('');
  };

  const headingTitle =
    section === 'recents'
      ? 'Recents'
      : section === 'all'
        ? 'All albums'
        : 'Starter formats';

  const hasGithub = hasConfiguredUrl(FOLIO_LINKS.githubRepoUrl);
  const hasWebsite = hasConfiguredUrl(FOLIO_LINKS.websiteUrl);

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white">
      <div className="flex h-[50px] shrink-0 items-center justify-between border-b border-[#E2E5EA] px-4">
        <div className="flex items-center gap-2 text-[#111315]">
          <FolioLogo className="h-5 w-5" />
          <span className="whitespace-nowrap text-[15px] font-semibold tracking-[-0.025em]">
            Folio
          </span>
        </div>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          aria-label="Close navigation"
          className="rounded-md p-1 text-[#4B525C] hover:bg-[#F1F2F5] md:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="p-3">
        <label className="relative flex items-center">
          <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[#666E7A]" strokeWidth={1.75} />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              if (section === 'formats' && e.target.value.trim()) setSection('all');
            }}
            placeholder="Search albums..."
            aria-label="Search local albums"
            className="w-full rounded-md border border-[#E2E5EA] bg-[#F7F8FA] py-1.5 pl-8 pr-2.5 text-[12px] text-[#111315] placeholder:text-[#666E7A] focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
          />
        </label>
      </div>

      <nav aria-label="Dashboard sections" className="flex-1 space-y-0.5 px-2.5">
        <button
          type="button"
          onClick={() => {
            setSection('recents');
            setSortBy('updated');
            setMobileNavOpen(false);
          }}
          className={`btn-press flex w-full items-center justify-between rounded-md px-2.5 py-2 text-[12.5px] font-medium ${
            section === 'recents'
              ? 'bg-[#EFF6FF] text-[#1D4ED8]'
              : 'text-[#4B525C] hover:bg-[#F1F2F5] hover:text-[#111315]'
          }`}
        >
          <span className="truncate">Recents</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setSection('all');
            setMobileNavOpen(false);
          }}
          className={`btn-press flex w-full items-center justify-between rounded-md px-2.5 py-2 text-[12.5px] font-medium ${
            section === 'all'
              ? 'bg-[#EFF6FF] text-[#1D4ED8]'
              : 'text-[#4B525C] hover:bg-[#F1F2F5] hover:text-[#111315]'
          }`}
        >
          <span className="truncate">All albums</span>
          <span className="font-mono text-[11px] opacity-75 tabular-nums">{summaries.length}</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setSection('formats');
            setMobileNavOpen(false);
          }}
          className={`btn-press flex w-full items-center justify-between rounded-md px-2.5 py-2 text-[12.5px] font-medium ${
            section === 'formats'
              ? 'bg-[#EFF6FF] text-[#1D4ED8]'
              : 'text-[#4B525C] hover:bg-[#F1F2F5] hover:text-[#111315]'
          }`}
        >
          <span className="truncate">Starter formats</span>
        </button>

        <div className="my-3 border-t border-[#E2E5EA]" />

        <button
          type="button"
          onClick={() => {
            setMobileNavOpen(false);
            onNewProject();
          }}
          className="btn-press flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-[12px] font-medium text-[#4B525C] hover:bg-[#F1F2F5] hover:text-[#111315]"
        >
          <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
          New album
        </button>
        {onImportFolderFiles && (
          <button
            type="button"
            onClick={() => {
              setMobileNavOpen(false);
              folderInputRef.current?.click();
            }}
            className="btn-press flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-[12px] font-medium text-[#4B525C] hover:bg-[#F1F2F5] hover:text-[#111315]"
          >
            <FolderUp className="h-3.5 w-3.5" strokeWidth={1.75} />
            Import photo folder
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            setMobileNavOpen(false);
            fileInputRef.current?.click();
          }}
          className="btn-press flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-[12px] font-medium text-[#4B525C] hover:bg-[#F1F2F5] hover:text-[#111315]"
        >
          <FolderOpen className="h-3.5 w-3.5" strokeWidth={1.75} />
          Open .folio archive
        </button>
      </nav>

      <div className="space-y-1 border-t border-[#E2E5EA] p-2.5">
        {onToggleTheme && (
          <button
            type="button"
            onClick={onToggleTheme}
            aria-pressed={uiTheme === 'dark'}
            className="btn-press flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-[12px] font-medium text-[#4B525C] hover:bg-[#F1F2F5] hover:text-[#111315]"
          >
            <span className="flex items-center gap-2">
              {uiTheme === 'dark' ? (
                <Sun className="h-3.5 w-3.5" strokeWidth={1.75} />
              ) : (
                <Moon className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
              <span>{uiTheme === 'dark' ? 'Dark theme' : 'Light theme'}</span>
            </span>
          </button>
        )}
        {onStartTutorial && (
          <button
            type="button"
            onClick={() => {
              setMobileNavOpen(false);
              onStartTutorial();
            }}
            className="btn-press flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-[12px] font-medium text-[#4B525C] hover:bg-[#F1F2F5] hover:text-[#111315]"
          >
            <HelpCircle className="h-3.5 w-3.5" strokeWidth={1.75} />
            Tutorial
          </button>
        )}
        {hasWebsite && (
          <a
            href={FOLIO_LINKS.websiteUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-[12px] font-medium text-[#4B525C] hover:bg-[#F1F2F5] hover:text-[#111315]"
          >
            <span>Website</span>
            <ExternalLink className="h-3 w-3 opacity-60" strokeWidth={1.75} />
          </a>
        )}
        {hasGithub && (
          <a
            href={FOLIO_LINKS.githubRepoUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-[12px] font-medium text-[#4B525C] hover:bg-[#F1F2F5] hover:text-[#111315]"
          >
            <span>GitHub</span>
            <ExternalLink className="h-3 w-3 opacity-60" strokeWidth={1.75} />
          </a>
        )}
        <p className="px-2.5 pt-2 text-[10.5px] text-[#666E7A]">
          Stored locally · Offline ready
        </p>
      </div>
    </div>
  );

  return (
    <div className="flex h-full w-full overflow-hidden bg-[#F7F8FA]">
      <input
        ref={fileInputRef}
        type="file"
        accept=".folio,.zip"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onImportFolioFile(file);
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
          if (e.target.files?.length && onImportFolderFiles) {
            onImportFolderFiles(e.target.files);
          }
          e.target.value = '';
        }}
      />

      {/* Desktop Left Sidebar */}
      <aside aria-label="Workspace sidebar" className="hidden h-full w-[228px] shrink-0 border-r border-[#E2E5EA] md:block">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileNavOpen && (
        <>
          <div
            onClick={() => setMobileNavOpen(false)}
            className="fixed inset-0 z-30 bg-[#111315]/35 backdrop-blur-[1px] md:hidden"
          />
          <aside className="fixed inset-y-0 left-0 z-40 h-full w-[248px] max-w-[82vw] border-r border-[#E2E5EA] shadow-xl md:hidden">
            {sidebarContent}
          </aside>
        </>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex h-[50px] shrink-0 items-center justify-between gap-4 border-b border-[#E2E5EA] bg-white px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation"
              className="btn-press rounded-md p-1.5 text-[#4B525C] hover:bg-[#F1F2F5] md:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <h1 className="truncate text-[14px] font-semibold text-[#111315]">{headingTitle}</h1>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {activeProjectId && (
              <button
                type="button"
                onClick={onReturnToActive}
                className="btn-press hidden items-center gap-1.5 whitespace-nowrap rounded-md border border-[#CBD0D8] bg-white px-3 py-1.5 text-[12px] font-medium text-[#111315] hover:bg-[#F1F2F5] sm:inline-flex"
              >
                Resume active
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            )}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="btn-press hidden items-center gap-1.5 whitespace-nowrap rounded-md border border-[#E2E5EA] bg-white px-3 py-1.5 text-[12px] font-medium text-[#4B525C] hover:border-[#CBD0D8] hover:text-[#111315] sm:inline-flex"
            >
              <FolderOpen className="h-3.5 w-3.5" strokeWidth={1.75} />
              Open .folio
            </button>
            <button
              type="button"
              data-tour="new-album-btn"
              onClick={onNewProject}
              className="btn-press inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-[#111315] px-3.5 py-1.5 text-[12px] font-medium text-white hover:bg-[#252930]"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={2} />
              New album
            </button>
          </div>
        </header>

        <main className="thin-scroll min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-8">
          <div className="mx-auto w-full max-w-[1160px] space-y-8">
            {/* Quick Action Cards (FigCraft / FilmCraft inspired) */}
            {section === 'recents' && (
              <section aria-label="Quick actions" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <button
                  type="button"
                  onClick={onNewProject}
                  className="btn-press group flex items-start gap-3 rounded-md border border-[#E2E5EA] bg-white p-3.5 text-left transition-colors hover:border-[#CBD0D8] hover:bg-[#FAFBFC]"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-[#111315] text-white">
                    <Plus className="h-4 w-4" strokeWidth={2} />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-[13px] font-semibold text-[#111315]">New album</span>
                    <span className="mt-0.5 block text-[11.5px] leading-snug text-[#666E7A]">
                      Size, margins &amp; theme setup
                    </span>
                  </span>
                </button>

                {onImportFolderFiles && (
                  <button
                    type="button"
                    onClick={() => folderInputRef.current?.click()}
                    className="btn-press group flex items-start gap-3 rounded-md border border-[#E2E5EA] bg-white p-3.5 text-left transition-colors hover:border-[#CBD0D8] hover:bg-[#FAFBFC]"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-[#EFF6FF] text-[#1D4ED8]">
                      <FolderUp className="h-4 w-4" strokeWidth={1.85} />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] font-semibold text-[#111315]">Import folder</span>
                      <span className="mt-0.5 block text-[11.5px] leading-snug text-[#666E7A]">
                        Subfolders become chapters
                      </span>
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="btn-press group flex items-start gap-3 rounded-md border border-[#E2E5EA] bg-white p-3.5 text-left transition-colors hover:border-[#CBD0D8] hover:bg-[#FAFBFC]"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-[#F1F2F5] text-[#111315]">
                    <FolderOpen className="h-4 w-4" strokeWidth={1.85} />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-[13px] font-semibold text-[#111315]">Open .folio file</span>
                    <span className="mt-0.5 block text-[11.5px] leading-snug text-[#666E7A]">
                      Restore a local project archive
                    </span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={onCreateSampleProject}
                  className="btn-press group flex items-start gap-3 rounded-md border border-[#E2E5EA] bg-white p-3.5 text-left transition-colors hover:border-[#CBD0D8] hover:bg-[#FAFBFC]"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-[#F1F2F5] text-[#4B525C]">
                    <Sparkles className="h-4 w-4" strokeWidth={1.85} />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-[13px] font-semibold text-[#111315]">Sample album</span>
                    <span className="mt-0.5 block text-[11.5px] leading-snug text-[#666E7A]">
                      Open 12 archival plates
                    </span>
                  </span>
                </button>
              </section>
            )}

            {/* Starter Formats View */}
            {section === 'formats' ? (
              <section className="space-y-4">
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <div>
                    <h2 className="text-[15px] font-semibold text-[#111315]">Choose a print format</h2>
                    <p className="mt-0.5 text-[12.5px] text-[#666E7A]">
                      Launch the album setup wizard or start from the included 12-plate sample book.
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {FORMAT_STARTERS.map((fmt) => (
                    <button
                      key={fmt.id}
                      type="button"
                      onClick={onNewProject}
                      className="btn-press group flex flex-col rounded-md border border-[#E2E5EA] bg-white p-4 text-left transition-colors hover:border-[#1D4ED8]"
                    >
                      <div className="flex aspect-[4/3] w-full items-center justify-center rounded-[4px] bg-[#ECEEF1] p-5">
                        <div
                          className="page-shadow max-h-full max-w-full rounded-[1px] bg-white transition-transform duration-150 group-hover:-translate-y-0.5"
                          style={{
                            aspectRatio: fmt.ratio,
                            height: fmt.id === 'A4-landscape' ? 'auto' : '100%',
                            width: fmt.id === 'A4-landscape' ? '82%' : 'auto',
                          }}
                        />
                      </div>
                      <span className="mt-3 text-[13px] font-semibold text-[#111315]">{fmt.title}</span>
                      <span className="mt-0.5 font-mono text-[11px] text-[#666E7A] tabular-nums">{fmt.size}</span>
                      <span className="mt-1 text-[11.5px] text-[#4B525C]">{fmt.desc}</span>
                    </button>
                  ))}
                </div>
              </section>
            ) : (
              /* Recent / All Albums Library */
              <section aria-label="Local albums" className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-baseline gap-2">
                    <h2 className="text-[14px] font-semibold text-[#111315]">
                      {section === 'recents' ? 'Recent albums' : 'Saved albums'}
                    </h2>
                    <span className="font-mono text-[11.5px] text-[#666E7A] tabular-nums">
                      {filteredSummaries.length}
                    </span>
                  </div>

                  {summaries.length > 0 && (
                    <div className="flex items-center gap-2">
                      <select
                        value={sortBy}
                        onChange={(e) => setSortBy(e.target.value as SortMode)}
                        aria-label="Sort albums"
                        className="rounded-md border border-[#E2E5EA] bg-white px-2.5 py-1.5 text-[12px] text-[#111315] focus:border-[#1D4ED8] focus:outline-none"
                      >
                        <option value="updated">Last modified</option>
                        <option value="name">Name</option>
                        <option value="pages">Page count</option>
                        <option value="photos">Photo count</option>
                      </select>

                      <div className="flex items-center gap-0.5 rounded-md border border-[#E2E5EA] bg-white p-0.5">
                        <button
                          type="button"
                          onClick={() => setLayout('grid')}
                          aria-label="Grid view"
                          aria-pressed={layout === 'grid'}
                          className={`rounded p-1.5 ${
                            layout === 'grid'
                              ? 'bg-[#F1F2F5] text-[#111315]'
                              : 'text-[#666E7A] hover:text-[#111315]'
                          }`}
                        >
                          <LayoutGrid className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setLayout('list')}
                          aria-label="List view"
                          aria-pressed={layout === 'list'}
                          className={`rounded p-1.5 ${
                            layout === 'list'
                              ? 'bg-[#F1F2F5] text-[#111315]'
                              : 'text-[#666E7A] hover:text-[#111315]'
                          }`}
                        >
                          <List className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {summaries.length === 0 ? (
                  /* Clean desktop drop zone (PhotoCraft inspired — no marketing copy bloat) */
                  <div className="flex flex-col items-center justify-center rounded-md border border-dashed border-[#CBD0D8] bg-white px-6 py-16 text-center">
                    <div className="flex h-11 w-11 items-center justify-center rounded-md bg-[#F1F2F5] text-[#4B525C]">
                      <Upload className="h-5 w-5" strokeWidth={1.65} />
                    </div>
                    <p className="mt-4 text-[14px] font-semibold text-[#111315]">
                      No local albums yet
                    </p>
                    <p className="mt-1 max-w-[38ch] text-[12.5px] text-[#666E7A]">
                      Drop a photo folder or .folio archive anywhere in this window, or create a new album.
                    </p>
                    <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={onNewProject}
                        className="btn-press inline-flex items-center gap-1.5 rounded-md bg-[#111315] px-4 py-2 text-[12px] font-medium text-white hover:bg-[#252930]"
                      >
                        <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                        Create new album
                      </button>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="btn-press inline-flex items-center gap-1.5 rounded-md border border-[#CBD0D8] bg-white px-4 py-2 text-[12px] font-medium text-[#111315] hover:bg-[#F1F2F5]"
                      >
                        <FolderOpen className="h-3.5 w-3.5 text-[#4B525C]" strokeWidth={1.75} />
                        Open .folio
                      </button>
                    </div>
                  </div>
                ) : filteredSummaries.length === 0 ? (
                  <div className="rounded-md border border-[#E2E5EA] bg-white px-6 py-12 text-center">
                    <p className="text-[13px] font-medium text-[#111315]">No albums match "{searchQuery}"</p>
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="btn-press mt-2 text-[12px] font-medium text-[#1D4ED8] hover:underline"
                    >
                      Clear search
                    </button>
                  </div>
                ) : layout === 'grid' ? (
                  <div className="grid grid-cols-1 gap-x-5 gap-y-7 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {filteredSummaries.map((s) => {
                      const isCurrent = s.id === activeProjectId;
                      const isRenaming = renamingId === s.id;
                      return (
                        <article key={s.id} className="group flex flex-col">
                          <div className="relative">
                            <button
                              type="button"
                              onClick={() => onOpenProject(s.id)}
                              className={`block w-full overflow-hidden rounded-[4px] border text-left transition-colors ${
                                isCurrent
                                  ? 'border-[#1D4ED8] ring-2 ring-[#1D4ED8]/20'
                                  : 'border-[#E2E5EA] hover:border-[#9CA3AF]'
                              }`}
                            >
                              <ProjectCoverPreview summary={s} />
                            </button>

                            <div className="absolute right-2 top-2 flex items-center gap-0.5 rounded-[4px] border border-[#E2E5EA] bg-white/95 p-0.5 opacity-0 shadow-xs transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                              <button
                                type="button"
                                onClick={() => startRename(s)}
                                aria-label={`Rename ${s.name}`}
                                title="Rename album"
                                className="rounded p-1.5 text-[#4B525C] hover:bg-[#F1F2F5] hover:text-[#111315]"
                              >
                                <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                              </button>
                              <button
                                type="button"
                                onClick={() => onExportFolioById(s.id)}
                                aria-label={`Export ${s.name} as .folio file`}
                                title="Export .folio"
                                className="rounded p-1.5 text-[#4B525C] hover:bg-[#F1F2F5] hover:text-[#111315]"
                              >
                                <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
                              </button>
                              <button
                                type="button"
                                onClick={() => onDuplicateProject(s.id)}
                                aria-label={`Duplicate ${s.name}`}
                                title="Duplicate album"
                                className="rounded p-1.5 text-[#4B525C] hover:bg-[#F1F2F5] hover:text-[#111315]"
                              >
                                <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteTarget(s)}
                                aria-label={`Delete ${s.name}`}
                                title="Delete album"
                                className="rounded p-1.5 text-[#4B525C] hover:bg-[#FEF3F2] hover:text-[#B42318]"
                              >
                                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                              </button>
                            </div>
                          </div>

                          <div className="mt-2.5 flex items-center justify-between gap-2">
                            {isRenaming ? (
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  commitRename();
                                }}
                                className="flex min-w-0 flex-1 items-center gap-1"
                              >
                                <input
                                  type="text"
                                  autoFocus
                                  value={renameDraft}
                                  onChange={(e) => setRenameDraft(e.target.value)}
                                  onBlur={commitRename}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Escape') {
                                      setRenamingId(null);
                                      setRenameDraft('');
                                    }
                                  }}
                                  aria-label="New album name"
                                  className="min-w-0 flex-1 rounded border border-[#1D4ED8] bg-white px-1.5 py-0.5 text-[13px] font-semibold text-[#111315] outline-none"
                                />
                                <button
                                  type="submit"
                                  aria-label="Save name"
                                  className="rounded p-1 text-[#1D4ED8] hover:bg-[#EFF6FF]"
                                >
                                  <Check className="h-3.5 w-3.5" />
                                </button>
                              </form>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => onOpenProject(s.id)}
                                  className="truncate text-left text-[13.5px] font-semibold text-[#111315] hover:text-[#1D4ED8]"
                                >
                                  {s.name}
                                </button>
                                {isCurrent && (
                                  <span className="shrink-0 text-[11px] font-medium text-[#1D4ED8]">
                                    Active
                                  </span>
                                )}
                              </>
                            )}
                          </div>
                          <p className="mt-0.5 text-[11.5px] text-[#666E7A] tabular-nums">
                            {s.trimWidthMm || 297}×{s.trimHeightMm || 210} mm · {s.pageCount} pgs · {s.photoCount} photos
                          </p>
                          <p className="mt-0.5 text-[11px] text-[#666E7A] tabular-nums">
                            Modified {formatModifiedDate(s.updatedAt)}
                          </p>
                        </article>
                      );
                    })}
                  </div>
                ) : (
                  /* Compact Desktop List View */
                  <div className="overflow-x-auto rounded-md border border-[#E2E5EA] bg-white">
                    <table className="w-full min-w-[620px] border-collapse text-left text-[12.5px]">
                      <thead>
                        <tr className="border-b border-[#E2E5EA] bg-[#F7F8FA] text-[11px] font-medium text-[#666E7A]">
                          <th className="px-3.5 py-2.5">Album</th>
                          <th className="px-3 py-2.5">Format</th>
                          <th className="px-3 py-2.5 text-right">Pages</th>
                          <th className="px-3 py-2.5 text-right">Photos</th>
                          <th className="px-3 py-2.5 text-right">Modified</th>
                          <th className="px-3.5 py-2.5 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E5EA]">
                        {filteredSummaries.map((s) => {
                          const isCurrent = s.id === activeProjectId;
                          const isRenaming = renamingId === s.id;
                          return (
                            <tr key={s.id} className="group hover:bg-[#F7F8FA]">
                              <td className="px-3.5 py-2.5">
                                <div className="flex items-center gap-3">
                                  <button
                                    type="button"
                                    onClick={() => onOpenProject(s.id)}
                                    aria-label={`Open ${s.name}`}
                                    className="shrink-0"
                                  >
                                    <ProjectCoverPreview summary={s} compact />
                                  </button>
                                  {isRenaming ? (
                                    <form
                                      onSubmit={(e) => {
                                        e.preventDefault();
                                        commitRename();
                                      }}
                                      className="flex min-w-0 flex-1 items-center gap-1"
                                    >
                                      <input
                                        type="text"
                                        autoFocus
                                        value={renameDraft}
                                        onChange={(e) => setRenameDraft(e.target.value)}
                                        onBlur={commitRename}
                                        onKeyDown={(e) => {
                                          if (e.key === 'Escape') {
                                            setRenamingId(null);
                                            setRenameDraft('');
                                          }
                                        }}
                                        aria-label="New album name"
                                        className="w-full max-w-[260px] rounded border border-[#1D4ED8] bg-white px-2 py-0.5 text-[12.5px] font-medium text-[#111315] outline-none"
                                      />
                                    </form>
                                  ) : (
                                    <div className="min-w-0">
                                      <button
                                        type="button"
                                        onClick={() => onOpenProject(s.id)}
                                        className="truncate font-semibold text-[#111315] hover:text-[#1D4ED8]"
                                      >
                                        {s.name}
                                      </button>
                                      {isCurrent && (
                                        <span className="ml-2 text-[11px] font-medium text-[#1D4ED8]">
                                          Active
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </td>
                              <td className="px-3 py-2.5 font-mono text-[11.5px] text-[#4B525C] tabular-nums">
                                {s.trimWidthMm || 297}×{s.trimHeightMm || 210} mm
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono text-[11.5px] text-[#4B525C] tabular-nums">
                                {s.pageCount}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono text-[11.5px] text-[#4B525C] tabular-nums">
                                {s.photoCount}
                              </td>
                              <td className="px-3 py-2.5 text-right text-[11.5px] text-[#666E7A] tabular-nums">
                                {formatModifiedDate(s.updatedAt)}
                              </td>
                              <td className="px-3.5 py-2.5 text-right">
                                <div className="inline-flex items-center gap-0.5">
                                  <button
                                    type="button"
                                    onClick={() => startRename(s)}
                                    aria-label={`Rename ${s.name}`}
                                    title="Rename"
                                    className="rounded p-1.5 text-[#4B525C] hover:bg-[#E9EBEF] hover:text-[#111315]"
                                  >
                                    <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onExportFolioById(s.id)}
                                    aria-label={`Export ${s.name}`}
                                    title="Export .folio"
                                    className="rounded p-1.5 text-[#4B525C] hover:bg-[#E9EBEF] hover:text-[#111315]"
                                  >
                                    <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onDuplicateProject(s.id)}
                                    aria-label={`Duplicate ${s.name}`}
                                    title="Duplicate"
                                    className="rounded p-1.5 text-[#4B525C] hover:bg-[#E9EBEF] hover:text-[#111315]"
                                  >
                                    <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteTarget(s)}
                                    aria-label={`Delete ${s.name}`}
                                    title="Delete"
                                    className="rounded p-1.5 text-[#4B525C] hover:bg-[#FEF3F2] hover:text-[#B42318]"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}
          </div>
        </main>
      </div>

      {/* Delete Confirmation Modal */}
      {confirmDeleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-album-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#111315]/40 p-4 backdrop-blur-[1px]"
          onClick={() => setConfirmDeleteTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="animate-panel-in w-full max-w-[400px] rounded-md border border-[#E2E5EA] bg-white p-5 shadow-xl"
          >
            <h2 id="delete-album-title" className="text-[15px] font-semibold text-[#111315]">
              Delete album?
            </h2>
            <p className="mt-2 text-[13px] leading-relaxed text-[#4B525C]">
              "{confirmDeleteTarget.name}" will be permanently removed from local storage on this device. Export a .folio archive first if you want a backup.
            </p>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteTarget(null)}
                className="btn-press rounded-md border border-[#CBD0D8] bg-white px-3.5 py-1.5 text-[12px] font-medium text-[#111315] hover:bg-[#F1F2F5]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = confirmDeleteTarget.id;
                  setConfirmDeleteTarget(null);
                  onDeleteProject(id);
                }}
                className="btn-press rounded-md bg-[#B42318] px-3.5 py-1.5 text-[12px] font-medium text-white hover:bg-[#912018]"
              >
                Delete album
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
