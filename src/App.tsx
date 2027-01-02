import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Columns2,
  Download,
  Eye,
  Folder,
  FolderPlus,
  Grid,
  GripVertical,
  Images,
  Info,
  Layers,
  Loader2,
  Lock,
  Menu,
  Merge,
  PanelLeft,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Share2,
  SlidersHorizontal,
  Square,
  Trash2,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import type {
  AlbumPage,
  AlbumProject,
  AlbumSettings,
  Chapter,
  ChapterSection,
  CoverConfig,
  DividerTemplateId,
  LayoutTelemetry,
  PageElement,
  PageFrameConfig,
  PageTextBandConfig,
  PhotoAsset,
  ProjectSummary,
  ToastItem,
  ViewMode,
} from './types/photobook';
import {
  FOLIO_FILE_EXTENSION,
  createStableId,
  deleteProjectById,
  expandFilesAndZips,
  exportFolioFile,
  generateArchitecturalTestDeck,
  importFolioFile,
  listProjectSummaries,
  loadAssetsByIds,
  loadProject,
  saveAssetMetadata,
  saveAssetsMetadataBulk,
  saveProject,
  type RawImportItem,
} from './engine/assetStorage';
import {
  createIdleProgressSnapshot,
  startIncrementalImport,
  type ImportSession,
} from './engine/importPipeline';
import {
  analyzeFolderHierarchy,
  getChapterAssociatedAssetIds,
  getSectionAssociatedAssetIds,
  materializeChaptersFromPlan,
  readFilesFromDataTransfer,
  type FolderHierarchyPlan,
} from './engine/folderHierarchy';
import type { LayoutWorkerResponse } from './engine/layout.worker';
import {
  adjustPagePhotoCount,
  applyVarietyLayoutsToAlbum,
  buildDividerPage,
  composeSinglePage,
  generateAlbumPages,
  getPageMargins,
  paginateAssetsWithDP,
  reapplyThemeToPage,
  rebuildDividerPageWithTemplate,
  regenerateSingleChapter,
  regenerateSinglePage,
  scalePageElementsToTrim,
  syncChapterTextIntoPages,
} from './engine/pagination';
import { snugBoxToImageAspect } from './engine/inspiredTemplates';
import {
  DEFAULT_ALBUM_SETTINGS,
  DIVIDER_TEMPLATES,
  VARIETY_STYLE_POOLS,
  createDefaultCover,
  type VarietyStylePoolId,
} from './engine/themes';
import { getEffectiveAssetDimensions, normalizeQuarterRotation } from './engine/exifParser';
import { hydrateCustomFonts, loadGoogleFont } from './engine/fontManager';
import { initNativePlatform, isNativePlatform, saveBinaryFile, shareBinaryFile } from './engine/platform';
import { useThemeMode } from './engine/themeMode';
import { AssetThumb } from './components/AssetThumb';
import { CoverWorkspace } from './components/CoverWorkspace';
import { PageFrameOverlay } from './components/PageFrameOverlay';
import { DashboardHome } from './components/DashboardHome';
import { ExportModal } from './components/ExportModal';
import { FolderImportModal, type FolderImportConfirmOptions } from './components/FolderImportModal';
import { FullscreenPreview } from './components/FullscreenPreview';
import { InspectorPanel } from './components/InspectorPanel';
import { LibraryView, type LibraryScope } from './components/LibraryView';
import { NewProjectWizard, type NewProjectWizardResult } from './components/NewProjectWizard';
import { PageCanvas } from './components/PageCanvas';
import { PhotoTray, type PhotoScopeMode } from './components/PhotoTray';
import { ProjectManagerModal } from './components/ProjectManagerModal';
import { ResizeHandle } from './components/ResizeHandle';
import { SettingsModal } from './components/SettingsModal';
import { ShortcutsModal } from './components/ShortcutsModal';
import { StudioMenuBar, type StudioMenuGroup } from './components/StudioMenuBar';
import { TutorialOverlay, getTutorialStepIndex, type TourContext } from './components/TutorialOverlay';
import { ImportProgressBar } from './components/ImportProgressBar';
import type { ImportProgressSnapshot } from './types/photobook';

const LAST_PROJECT_KEY = 'folio_last_project_id';
const PANEL_SIZES_KEY = 'folio_panel_sizes';
const TUTORIAL_DONE_KEY = 'folio_tutorial_completed';
const SCHEMA_VERSION = 2;

interface PanelSizes {
  leftWidth: number;
  rightWidth: number;
  trayHeight: number;
  libraryLeftWidth: number;
}

const DEFAULT_PANEL_SIZES: PanelSizes = {
  leftWidth: 240,
  rightWidth: 280,
  trayHeight: 122,
  libraryLeftWidth: 220,
};

function clampPanel(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(val)));
}

function loadInitialPanelSizes(): PanelSizes {
  try {
    const raw = window.localStorage.getItem(PANEL_SIZES_KEY);
    if (!raw) return { ...DEFAULT_PANEL_SIZES };
    const parsed = JSON.parse(raw) as Partial<PanelSizes>;
    return {
      leftWidth: typeof parsed.leftWidth === 'number' ? clampPanel(parsed.leftWidth, 180, 420) : DEFAULT_PANEL_SIZES.leftWidth,
      rightWidth: typeof parsed.rightWidth === 'number' ? clampPanel(parsed.rightWidth, 220, 460) : DEFAULT_PANEL_SIZES.rightWidth,
      trayHeight: typeof parsed.trayHeight === 'number' ? clampPanel(parsed.trayHeight, 96, 360) : DEFAULT_PANEL_SIZES.trayHeight,
      libraryLeftWidth:
        typeof parsed.libraryLeftWidth === 'number'
          ? clampPanel(parsed.libraryLeftWidth, 170, 380)
          : DEFAULT_PANEL_SIZES.libraryLeftWidth,
    };
  } catch {
    return { ...DEFAULT_PANEL_SIZES };
  }
}

function createEmptyProject(name = 'Untitled Monograph'): AlbumProject {
  const now = Date.now();
  return {
    schemaVersion: SCHEMA_VERSION,
    id: createStableId('proj'),
    revisionId: 1,
    name,
    createdAt: now,
    updatedAt: now,
    settings: { ...DEFAULT_ALBUM_SETTINGS },
    cover: createDefaultCover(name),
    chapters: [
      {
        id: createStableId('ch'),
        title: 'Chapter 1',
        description: '',
        dateLabel: '',
        location: '',
        assetIds: [],
        dividerStyle: 'inline',
        locked: false,
        collapsed: false,
      },
    ],
    pages: [],
    assetIds: [],
  };
}

export default function App() {
  const [booting, setBooting] = useState(true);
  const [screen, setScreen] = useState<'dashboard' | 'project'>('dashboard');
  const [project, setProject] = useState<AlbumProject | null>(null);
  const [projectSummaries, setProjectSummaries] = useState<ProjectSummary[]>([]);
  const [assets, setAssets] = useState<PhotoAsset[]>([]);

  // Undo / redo history stack (immutable project snapshots)
  const [past, setPast] = useState<AlbumProject[]>([]);
  const [future, setFuture] = useState<AlbumProject[]>([]);

  // Studio workspace mode (Editor first; Library is the resource manager; Cover is the connected cover workspace)
  const [workspace, setWorkspace] = useState<'library' | 'editor' | 'cover'>('editor');
  const [selectedAssetIds, setSelectedAssetIds] = useState<Set<string>>(new Set());
  const [libraryScope, setLibraryScope] = useState<LibraryScope>({ kind: 'all' });
  const [trayScopeMode, setTrayScopeMode] = useState<PhotoScopeMode>('auto');
  const [selectedChapterId, setSelectedChapterId] = useState<string | null>(null);
  const [selectedSectionId, setSelectedSectionId] = useState<string | null>(null);

  // Photo & element clipboard (Cut / Copy / Paste)
  const [clipboard, setClipboard] = useState<
    | {
        kind: 'assets';
        mode: 'cut' | 'copy';
        assetIds: string[];
        sourceChapterId: string | null;
        sourceSectionId: string | null;
      }
    | {
        kind: 'element';
        mode: 'cut' | 'copy';
        element: PageElement;
        sourcePageId: string;
      }
    | null
  >(null);

  // Pending hierarchical folder import preview
  const [pendingFolderImport, setPendingFolderImport] = useState<{
    rawItems: RawImportItem[];
    plan: FolderHierarchyPlan;
    skippedCount: number;
    defaultMode: 'new-album' | 'add-to-current' | 'add-to-chapter';
  } | null>(null);

  // Pending cross-chapter move/reflow confirmation
  const [pendingCrossChapterAction, setPendingCrossChapterAction] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => void;
  } | null>(null);

  // Inline rename state for chapters & sections in sidebar
  const [renamingTarget, setRenamingTarget] = useState<{
    kind: 'chapter' | 'section';
    chapterId: string;
    sectionId?: string;
    draft: string;
  } | null>(null);

  // Studio viewport state
  const [viewMode, setViewMode] = useState<ViewMode>('spread');
  const [activePageIndex, setActivePageIndex] = useState(0);
  const [selectedPageIds, setSelectedPageIds] = useState<Set<string>>(new Set());
  const lastSelectedPageIdxRef = useRef<number | null>(null);
  const [selectedElementId, setSelectedElementId] = useState<string | null>(null);
  const [croppingElementId, setCroppingElementId] = useState<string | null>(null);
  const [showGuides, setShowGuides] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [uiTheme, toggleUiTheme, setUiTheme] = useThemeMode();

  // Page & chapter drag-and-drop reordering state
  const [draggedPageId, setDraggedPageId] = useState<string | null>(null);
  const [dragOverPageId, setDragOverPageId] = useState<string | null>(null);
  const [draggedChapterId, setDraggedChapterId] = useState<string | null>(null);
  const [dragOverReorderChapterId, setDragOverReorderChapterId] = useState<string | null>(null);
  const [dragOverChapterId, setDragOverChapterId] = useState<string | null>(null);
  const [dragOverSectionKey, setDragOverSectionKey] = useState<string | null>(null);

  // Clear active crop mode whenever selection or page changes away
  useEffect(() => {
    if (croppingElementId && croppingElementId !== selectedElementId) {
      setCroppingElementId(null);
    }
  }, [selectedElementId, croppingElementId]);

  useEffect(() => {
    setCroppingElementId(null);
  }, [activePageIndex]);

  // Modals & overlays
  const [showWizard, setShowWizard] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const [showProjects, setShowProjects] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [mobilePanel, setMobilePanel] = useState<'none' | 'pages' | 'inspector' | 'menu'>('none');
  const [showTutorial, setShowTutorial] = useState(() => {
    try {
      return window.localStorage.getItem(TUTORIAL_DONE_KEY) !== 'true';
    } catch {
      return false;
    }
  });
  const [tutorialStepIdx, setTutorialStepIdx] = useState(0);

  // Resizable studio panels (persisted to localStorage)
  const [panelSizes, setPanelSizes] = useState<PanelSizes>(loadInitialPanelSizes);
  useEffect(() => {
    try {
      window.localStorage.setItem(PANEL_SIZES_KEY, JSON.stringify(panelSizes));
    } catch {
      // Ignore storage quota errors
    }
  }, [panelSizes]);

  const resizePanel = useCallback((key: keyof PanelSizes, deltaPx: number, min: number, max: number) => {
    setPanelSizes((prev) => ({
      ...prev,
      [key]: clampPanel(prev[key] + deltaPx, min, max),
    }));
  }, []);

  const resetPanel = useCallback((key: keyof PanelSizes) => {
    setPanelSizes((prev) => ({
      ...prev,
      [key]: DEFAULT_PANEL_SIZES[key],
    }));
  }, []);

  // Background tasks
  const [isImporting, setIsImporting] = useState(false);
  const [importProgress, setImportProgress] = useState('');
  const [importSnapshot, setImportSnapshot] = useState<ImportProgressSnapshot>(createIdleProgressSnapshot);
  const [isSolving, setIsSolving] = useState(false);
  const [isDraggingWindow, setIsDraggingWindow] = useState(false);
  const [lastTelemetry, setLastTelemetry] = useState<LayoutTelemetry | null>(null);

  // Toasts
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  // Refs for hidden file inputs & workers
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const zipInputRef = useRef<HTMLInputElement>(null);
  const folioInputRef = useRef<HTMLInputElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const activeImportRef = useRef<ImportSession | null>(null);
  const latestRevisionRef = useRef(0);
  const saveTimerRef = useRef<number | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [stageSize, setStageSize] = useState({ width: 900, height: 600 });

  const notify = useCallback(
    (kind: ToastItem['kind'], message: string, detail?: string, durationMs = 3800) => {
      const id = createStableId('toast');
      setToasts((prev) => [...prev.slice(-3), { id, kind, message, detail }]);
      if (kind !== 'loading') {
        window.setTimeout(() => {
          setToasts((prev) => prev.filter((t) => t.id !== id));
        }, durationMs);
      }
      return id;
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const handleCompleteTutorial = useCallback(() => {
    setShowTutorial(false);
    setTutorialStepIdx(0);
    try {
      window.localStorage.setItem(TUTORIAL_DONE_KEY, 'true');
    } catch {
      // Ignore storage errors
    }
    notify('success', 'Tutorial completed', 'Replay anytime from Help or the Dashboard.', 3200);
  }, [notify]);

  const handleSkipTutorial = useCallback(() => {
    setShowTutorial(false);
    setTutorialStepIdx(0);
    try {
      window.localStorage.setItem(TUTORIAL_DONE_KEY, 'true');
    } catch {
      // Ignore storage errors
    }
    notify('info', 'Tutorial skipped', 'Replay anytime from Help or the Dashboard.', 2800);
  }, [notify]);

  const handleStartTutorial = useCallback(() => {
    if (screen === 'project' && project) {
      setShowWizard(false);
      setWorkspace('editor');
      setTutorialStepIdx(getTutorialStepIndex('menu-bar'));
    } else {
      setTutorialStepIdx(0);
    }
    setShowTutorial(true);
  }, [screen, project]);

  const handleEnsureTutorialContext = useCallback(
    async (ctx: TourContext) => {
      if (ctx === 'dashboard') {
        setShowWizard(false);
        setScreen('dashboard');
        return;
      }
      if (ctx === 'wizard') {
        setShowWizard(true);
        return;
      }
      setShowWizard(false);
      if (!project) {
        const starter = createEmptyProject('My First Album');
        const ch = starter.chapters[0];
        const firstPage: AlbumPage = {
          id: createStableId('page'),
          chapterId: ch.id,
          kind: 'content',
          trimWidthMm: starter.settings.trimWidthMm,
          trimHeightMm: starter.settings.trimHeightMm,
          background: starter.settings.backgroundColor,
          elements: [],
          locked: false,
          layoutSeed: starter.settings.layoutSeed,
          layoutCost: null,
          coverageRatio: 0,
          templateId: 'manual',
          isAutoGenerated: false,
        };
        const ready: AlbumProject = { ...starter, pages: [firstPage] };
        try {
          await saveProject(ready);
          setProjectSummaries(await listProjectSummaries());
        } catch {
          // Non-fatal
        }
        setProject(ready);
        setAssets([]);
        setPast([]);
        setFuture([]);
        setActivePageIndex(0);
        setSelectedChapterId(ch.id);
        setSelectedSectionId(null);
        setLibraryScope({ kind: 'chapter', chapterId: ch.id });
        localStorage.setItem(LAST_PROJECT_KEY, ready.id);
      } else if (project.pages.length === 0) {
        const ch = project.chapters[0];
        const firstPage: AlbumPage = {
          id: createStableId('page'),
          chapterId: ch?.id ?? null,
          kind: 'content',
          trimWidthMm: project.settings.trimWidthMm,
          trimHeightMm: project.settings.trimHeightMm,
          background: project.settings.backgroundColor,
          elements: [],
          locked: false,
          layoutSeed: project.settings.layoutSeed,
          layoutCost: null,
          coverageRatio: 0,
          templateId: 'manual',
          isAutoGenerated: false,
        };
        setProject((prev) => (prev && prev.pages.length === 0 ? { ...prev, pages: [firstPage] } : prev));
        setActivePageIndex(0);
      }
      setScreen('project');
      setWorkspace(ctx === 'library' ? 'library' : 'editor');
    },
    [project]
  );

  // Measure canvas stage for crisp millimeter-to-pixel auto-fit scaling
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r) setStageSize({ width: r.width, height: r.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [booting, screen, workspace]);

  // Two-finger pinch-to-zoom on touch screens (Android & mobile browsers)
  useEffect(() => {
    const el = stageRef.current;
    if (!el || viewMode === 'overview') return;

    let initialDist = 0;
    let initialZoom = zoom;

    const getTouchDist = (t1: Touch, t2: Touch) => {
      const dx = t1.clientX - t2.clientX;
      const dy = t1.clientY - t2.clientY;
      return Math.hypot(dx, dy);
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        initialDist = getTouchDist(e.touches[0], e.touches[1]);
        initialZoom = zoom;
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && initialDist > 12) {
        e.preventDefault();
        const dist = getTouchDist(e.touches[0], e.touches[1]);
        const nextZoom = Math.max(0.45, Math.min(2.5, Number((initialZoom * (dist / initialDist)).toFixed(2))));
        setZoom(nextZoom);
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) {
        initialDist = 0;
      }
    };

    // Mouse-wheel zoom: Shift+Scroll or Ctrl/Cmd+Scroll (also handles trackpad pinch)
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey || e.shiftKey)) return;
      // On many OSes Shift+vertical wheel is remapped to deltaX
      const delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (delta === 0) return;
      e.preventDefault();
      const clampedDelta = Math.max(-120, Math.min(120, delta));
      const factor = Math.pow(0.9965, clampedDelta);
      setZoom((prev) => Math.max(0.45, Math.min(2.5, Number((prev * factor).toFixed(2)))));
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchEnd, { passive: true });
    el.addEventListener('wheel', onWheel, { passive: false });

    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
      el.removeEventListener('wheel', onWheel);
    };
  }, [viewMode, zoom, workspace, screen]);

  // Boot: load saved project list, hydrate custom fonts, configure native status bar, and open on Dashboard Home
  useEffect(() => {
    let active = true;
    const boot = async () => {
      try {
        void initNativePlatform();
        void hydrateCustomFonts();
        const summaries = await listProjectSummaries();
        if (!active) return;
        setProjectSummaries(summaries);
        const lastId = localStorage.getItem(LAST_PROJECT_KEY);
        if (lastId) {
          const loaded = await loadProject(lastId);
          if (loaded && active) {
            const loadedAssets = await loadAssetsByIds(loaded.assetIds);
            if (!active) return;
            setProject(loaded);
            setAssets(loadedAssets);
            latestRevisionRef.current = loaded.revisionId;
          }
        }
        setScreen('dashboard');
      } catch (err) {
        console.error(err);
        if (active) {
          notify('warning', 'Could not read saved albums', 'Browser storage may be unavailable.');
          setScreen('dashboard');
        }
      } finally {
        if (active) setBooting(false);
      }
    };
    void boot();
    return () => {
      active = false;
    };
  }, [notify]);

  // Ensure any Google Fonts used by the active album are dynamically loaded
  useEffect(() => {
    if (!project) return;
    const families = new Set<string>();
    if (project.settings.headingFont) families.add(project.settings.headingFont);
    if (project.settings.bodyFont) families.add(project.settings.bodyFont);
    for (const page of project.pages) {
      for (const el of page.elements) {
        if (el.type === 'text' && el.text?.fontFamily) {
          families.add(el.text.fontFamily);
        }
      }
    }
    for (const family of families) {
      void loadGoogleFont(family);
    }
  }, [project]);

  // Debounced transactional autosave
  useEffect(() => {
    if (!project || booting) return;
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      void saveProject(project)
        .then(() => listProjectSummaries().then(setProjectSummaries))
        .catch(() => {
          notify('error', 'Autosave failed', 'Browser storage quota may be full.');
        });
    }, 550);
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [project, booting, notify]);

  const assetMap = useMemo(() => {
    const map = new Map<string, PhotoAsset>();
    for (const a of assets) map.set(a.id, a);
    return map;
  }, [assets]);

  const usedAssetIds = useMemo(() => {
    const set = new Set<string>();
    if (!project) return set;
    for (const p of project.pages) {
      for (const el of p.elements) {
        if (el.type === 'photo' && el.assetId) set.add(el.assetId);
      }
    }
    return set;
  }, [project]);

  const commitProject = useCallback(
    (updater: (prev: AlbumProject) => AlbumProject, pushHistory = true) => {
      setProject((prev) => {
        if (!prev) return prev;
        const next = updater(prev);
        const stamped: AlbumProject = {
          ...next,
          revisionId: prev.revisionId + 1,
          updatedAt: Date.now(),
        };
        latestRevisionRef.current = stamped.revisionId;
        if (pushHistory) {
          setPast((p) => [...p.slice(-39), prev]);
          setFuture([]);
        }
        return stamped;
      });
    },
    []
  );

  const handleUndo = useCallback(() => {
    if (past.length === 0 || !project) return;
    const prev = past[past.length - 1];
    setPast((p) => p.slice(0, -1));
    setFuture((f) => [project, ...f.slice(0, 39)]);
    setProject(prev);
    latestRevisionRef.current = prev.revisionId;
    if (prev.assetIds.length !== project.assetIds.length || prev.assetIds.some((id, i) => id !== project.assetIds[i])) {
      void loadAssetsByIds(prev.assetIds).then(setAssets);
    }
    notify('info', 'Undid last change', undefined, 1600);
  }, [past, project, notify]);

  const handleRedo = useCallback(() => {
    if (future.length === 0 || !project) return;
    const next = future[0];
    setFuture((f) => f.slice(1));
    setPast((p) => [...p.slice(-39), project]);
    setProject(next);
    latestRevisionRef.current = next.revisionId;
    if (next.assetIds.length !== project.assetIds.length || next.assetIds.some((id, i) => id !== project.assetIds[i])) {
      void loadAssetsByIds(next.assetIds).then(setAssets);
    }
    notify('info', 'Redid change', undefined, 1600);
  }, [future, project, notify]);

  // Run adaptive DP pagination + GA slicing tree optimization in Web Worker with revision guard
  const runLayoutSolver = useCallback(
    (targetProject: AlbumProject, targetAssets: PhotoAsset[], bumpSeed = false) => {
      const nextSettings: AlbumSettings = bumpSeed
        ? { ...targetProject.settings, layoutSeed: targetProject.settings.layoutSeed + 7919 }
        : targetProject.settings;
      const rev = targetProject.revisionId + 1;
      latestRevisionRef.current = rev;
      setIsSolving(true);

      const applyResult = (pages: AlbumPage[], telemetry: LayoutTelemetry) => {
        if (latestRevisionRef.current !== rev) return; // Discard stale worker result
        setIsSolving(false);
        setLastTelemetry(telemetry);
        setProject((prev) =>
          prev
            ? {
                ...prev,
                revisionId: rev,
                settings: nextSettings,
                pages,
                updatedAt: Date.now(),
              }
            : prev
        );
        setActivePageIndex((idx) => Math.min(idx, Math.max(0, pages.length - 1)));
        if (telemetry.infeasibleReason) {
          notify('warning', telemetry.infeasibleReason, telemetry.suggestions[0], 6000);
        } else {
          notify(
            'success',
            `Composed ${telemetry.pagesGenerated} pages (${telemetry.photosPlaced} photos)`,
            `Coverage ${Math.round(telemetry.averageCoverage * 100)}% · Solved in ${telemetry.durationMs} ms`
          );
        }
      };

      // Terminate previous in-flight worker so cancellation is instant
      if (workerRef.current) {
        workerRef.current.terminate();
        workerRef.current = null;
      }

      try {
        const worker = new Worker(new URL('./engine/layout.worker.ts', import.meta.url), { type: 'module' });
        workerRef.current = worker;
        worker.onmessage = (ev: MessageEvent<LayoutWorkerResponse>) => {
          applyResult(ev.data.pages, ev.data.telemetry);
          worker.terminate();
          if (workerRef.current === worker) workerRef.current = null;
        };
        worker.onerror = () => {
          worker.terminate();
          workerRef.current = null;
          // Graceful main-thread fallback
          const map = new Map<string, PhotoAsset>();
          targetAssets.forEach((a) => map.set(a.id, a));
          const res = generateAlbumPages(targetProject.chapters, map, targetProject.pages, nextSettings);
          applyResult(res.pages, res.telemetry);
        };
        worker.postMessage({
          revisionId: rev,
          chapters: targetProject.chapters,
          assets: targetAssets,
          existingPages: targetProject.pages,
          settings: nextSettings,
        });
      } catch {
        const map = new Map<string, PhotoAsset>();
        targetAssets.forEach((a) => map.set(a.id, a));
        const res = generateAlbumPages(targetProject.chapters, map, targetProject.pages, nextSettings);
        applyResult(res.pages, res.telemetry);
      }
    },
    [notify]
  );

  // Clean up workers on unmount
  useEffect(() => {
    return () => {
      if (workerRef.current) workerRef.current.terminate();
      if (activeImportRef.current) activeImportRef.current.cancel();
    };
  }, []);

  const handleCancelImport = useCallback(() => {
    if (activeImportRef.current) {
      activeImportRef.current.cancel();
      activeImportRef.current = null;
    }
    setIsImporting(false);
    setImportProgress('');
    setImportSnapshot(createIdleProgressSnapshot());
    notify('info', 'Import cancelled', 'Already imported photos remain saved in your library.', 3000);
  }, [notify]);

  const patchAssetsInState = useCallback((patched: PhotoAsset[]) => {
    if (patched.length === 0) return;
    const patchMap = new Map(patched.map((a) => [a.id, a]));
    setAssets((prev) => {
      let changed = false;
      const next = prev.map((a) => {
        const upd = patchMap.get(a.id);
        if (upd) {
          changed = true;
          return upd;
        }
        return a;
      });
      return changed ? next : prev;
    });
  }, []);

  // Incremental 3-phase import pipeline:
  //   1) Metadata arrives in batches & appears immediately in Library/tray
  //   2) Layout places new assets ONCE after metadata finishes (no layout thrash per image)
  //   3) Web Workers generate thumbnails & check duplicates/quality in the background
  const ingestRawItems = useCallback(
    async (
      rawItems: Awaited<ReturnType<typeof expandFilesAndZips>>['items'],
      skippedCount = 0,
      targetScope?: { chapterId?: string | null; sectionId?: string | null }
    ) => {
      if (!project || rawItems.length === 0) {
        if (skippedCount > 0) notify('warning', `Skipped ${skippedCount} unsupported item(s)`);
        return;
      }

      if (activeImportRef.current) {
        activeImportRef.current.cancel();
        activeImportRef.current = null;
      }

      const baseProject = project;
      const baseAssets = assets;
      const preferredChapterId =
        targetScope?.chapterId ??
        (workspace === 'library' && libraryScope.chapterId ? libraryScope.chapterId : null) ??
        selectedChapterId ??
        baseProject.pages[activePageIndex]?.chapterId ??
        null;
      const preferredSectionId =
        targetScope?.sectionId !== undefined
          ? targetScope.sectionId
          : workspace === 'library' && libraryScope.kind === 'section'
            ? libraryScope.sectionId ?? null
            : selectedSectionId;

      setIsImporting(true);
      setImportProgress(`Importing metadata for ${rawItems.length} photo(s)...`);

      const session = startIncrementalImport(
        { kind: 'raw', items: rawItems, skippedCount },
        {
          existingAssets: baseAssets,
          callbacks: {
            onProgress: (snap) => {
              setImportSnapshot(snap);
              setImportProgress(snap.label);
            },
            onMetadataBatch: (batch) => {
              // Append progressively so photos appear in Library/tray immediately
              setAssets((prev) => {
                const seen = new Set(prev.map((a) => a.id));
                const fresh = batch.filter((a) => !seen.has(a.id));
                return fresh.length > 0 ? [...prev, ...fresh] : prev;
              });
            },
            onAssetsPatched: (patched) => {
              patchAssetsInState(patched);
            },
          },
        }
      );
      activeImportRef.current = session;
      setImportSnapshot(session.getSnapshot());

      // Wait ONLY for fast Phase 1 metadata before placing & creating pages!
      // Thumbnails, blur/exposure, and duplicate detection finish seamlessly in background.
      const metaAssets = await session.metadataPromise;
      if (session.getSnapshot().phase === 'cancelled' || metaAssets.length === 0) {
        setIsImporting(false);
        setImportProgress('');
        setImportSnapshot(createIdleProgressSnapshot());
        if (activeImportRef.current === session) activeImportRef.current = null;
        return;
      }

      const usableNew = metaAssets.filter(
        (a) => !a.qualityFlags.includes('corrupt') && !a.qualityFlags.includes('unsupported')
      );

      let nextPages = baseProject.pages.map((p) => ({ ...p, elements: [...p.elements] }));
      let nextChapters = baseProject.chapters.map((c) => ({
        ...c,
        assetIds: [...c.assetIds],
        sections: c.sections ? c.sections.map((s) => ({ ...s, assetIds: [...s.assetIds] })) : undefined,
      }));
      let targetActivePageIdx = activePageIndex;
      let autoPlacedPages = 0;
      const placedPageNumbers: number[] = [];

      const activeCh =
        nextChapters.find((c) => c.id === preferredChapterId) ??
        nextChapters[0] ??
        null;
      const activeSec =
        activeCh && preferredSectionId
          ? activeCh.sections?.find((s) => s.id === preferredSectionId) ?? null
          : null;

      if (activeCh && usableNew.length > 0) {
        const chSet = new Set(activeCh.assetIds);
        for (const a of usableNew) {
          if (!chSet.has(a.id)) {
            activeCh.assetIds.push(a.id);
            chSet.add(a.id);
          }
        }
        if (activeSec) {
          const secSet = new Set(activeSec.assetIds);
          for (const a of usableNew) {
            if (!secSet.has(a.id)) {
              activeSec.assetIds.push(a.id);
              secSet.add(a.id);
            }
          }
        }
      }

      // Single batched page placement after metadata completes
      if (usableNew.length > 0 && (nextPages.length > 0 || workspace === 'editor')) {
        const maxPerPage = Math.max(1, baseProject.settings.maxPhotosPerPage);
        const remaining = [...usableNew];
        const lookupMap = new Map<string, PhotoAsset>();
        for (const a of baseAssets) lookupMap.set(a.id, a);
        for (const a of metaAssets) lookupMap.set(a.id, a);

        for (let i = 0; i < nextPages.length && remaining.length > 0; i++) {
          const page = nextPages[i];
          if (page.locked || page.kind !== 'content') continue;
          if (activeCh && page.chapterId && page.chapterId !== activeCh.id) continue;
          if (activeSec && page.sectionId !== activeSec.id) continue;
          const existingPhotoEls = page.elements.filter((el) => el.type === 'photo' && el.assetId);
          if (existingPhotoEls.length >= maxPerPage) continue;

          const capacity = maxPerPage - existingPhotoEls.length;
          const batch = remaining.splice(0, capacity);
          const existingAssets = existingPhotoEls
            .map((el) => (el.assetId ? lookupMap.get(el.assetId) : undefined))
            .filter((x): x is PhotoAsset => Boolean(x));
          const mergedAssets = [...existingAssets, ...batch];
          const recomposed = composeSinglePage(
            mergedAssets,
            activeCh,
            i + 1,
            baseProject.settings,
            page.layoutSeed,
            null,
            Boolean(page.isChapterStart && activeCh?.dividerStyle === 'inline'),
            page.templateId === 'manual' ? null : page.templateId,
            page.id
          );
          nextPages[i] = {
            ...recomposed,
            chapterId: activeCh?.id ?? page.chapterId,
            sectionId: activeSec?.id ?? page.sectionId,
          };
          placedPageNumbers.push(i + 1);
        }

        if (remaining.length > 0) {
          const sampleMargins = getPageMargins(baseProject.settings, nextPages.length + 1);
          const { groups } = paginateAssetsWithDP(
            remaining,
            sampleMargins.usableWidthMm,
            sampleMargins.usableHeightMm,
            baseProject.settings
          );
          let insertAt = nextPages.length;
          if (activeCh) {
            let lastIdxForCh = -1;
            for (let i = 0; i < nextPages.length; i++) {
              if (nextPages[i].chapterId === activeCh.id) {
                if (!activeSec || nextPages[i].sectionId === activeSec.id) {
                  lastIdxForCh = i;
                }
              }
            }
            if (lastIdxForCh >= 0) insertAt = lastIdxForCh + 1;
          }
          const createdPages: AlbumPage[] = [];
          let prevSig: string | null = nextPages[insertAt - 1]?.templateId ?? null;
          groups.forEach((group, gIdx) => {
            const pageNum = insertAt + gIdx + 1;
            const createdPage = composeSinglePage(
              group,
              activeCh,
              pageNum,
              baseProject.settings,
              baseProject.settings.layoutSeed + pageNum * 31 + gIdx * 17,
              prevSig,
              false
            );
            prevSig = createdPage.templateId ?? null;
            createdPages.push({
              ...createdPage,
              chapterId: activeCh?.id ?? createdPage.chapterId,
              sectionId: activeSec?.id ?? undefined,
            });
            placedPageNumbers.push(pageNum);
            autoPlacedPages++;
          });
          nextPages.splice(insertAt, 0, ...createdPages);
          targetActivePageIdx = insertAt;
        } else if (placedPageNumbers.length > 0) {
          targetActivePageIdx = placedPageNumbers[0] - 1;
        }
      }

      const updatedProject: AlbumProject = {
        ...baseProject,
        revisionId: baseProject.revisionId + 1,
        assetIds: Array.from(new Set([...baseProject.assetIds, ...metaAssets.map((a) => a.id)])),
        chapters: nextChapters,
        pages: nextPages,
        cover: { ...baseProject.cover, coverAssetId: baseProject.cover.coverAssetId ?? usableNew[0]?.id ?? null },
        updatedAt: Date.now(),
      };

      setPast((p) => [...p.slice(-39), baseProject]);
      setFuture([]);
      setProject(updatedProject);
      setActivePageIndex(Math.max(0, Math.min(targetActivePageIdx, Math.max(0, nextPages.length - 1))));

      const targetLabel = activeSec
        ? `${activeCh?.title ?? 'Chapter'} › ${activeSec.title}`
        : activeCh?.title ?? 'album';

      const placementMsg =
        placedPageNumbers.length > 0
          ? autoPlacedPages > 0
            ? `Added into ${targetLabel} (${autoPlacedPages} new page${autoPlacedPages === 1 ? '' : 's'})`
            : `Placed into ${targetLabel}`
          : `Added into ${targetLabel}`;

      notify('info', `Added ${metaAssets.length} photo(s)`, `${placementMsg} · Thumbnails & analysis running in background`, 3600);

      // Let background thumbnail generation + duplicate detection finish without blocking UI
      const finalRes = await session.promise;
      if (activeImportRef.current === session) activeImportRef.current = null;
      setIsImporting(false);
      setImportProgress('');
      setImportSnapshot(createIdleProgressSnapshot());

      if (finalRes.snapshot.phase === 'done') {
        const details = [
          finalRes.snapshot.exactDuplicates > 0 ? `${finalRes.snapshot.exactDuplicates} duplicate(s) flagged` : null,
          finalRes.snapshot.similarPairs > 0 ? `${finalRes.snapshot.similarPairs} similar pair(s)` : null,
          finalRes.snapshot.cachedHits > 0 ? `${finalRes.snapshot.cachedHits} cached` : null,
          skippedCount + finalRes.snapshot.failed > 0 ? `${skippedCount + finalRes.snapshot.failed} unsupported` : null,
        ]
          .filter(Boolean)
          .join(' · ');
        notify(
          'success',
          `Finished preparing ${finalRes.assets.length} photo(s)`,
          details || `${(finalRes.snapshot.elapsedMs / 1000).toFixed(1)}s total`,
          4200
        );
      }
    },
    [project, assets, activePageIndex, workspace, libraryScope, selectedChapterId, selectedSectionId, notify, patchAssetsInState]
  );

  // Helper: attach user-selected asset IDs into chapters without auto-including unselected ones
  const assignAssetsToChapters = useCallback(
    (baseProject: AlbumProject, targetIds: string[], targetChapterId: string | 'by-folder'): Chapter[] => {
      const selectedSet = new Set(targetIds);
      const selectedObjects = assets.filter((a) => selectedSet.has(a.id));
      const nextChapters: Chapter[] = baseProject.chapters.map((c) => ({ ...c, assetIds: [...c.assetIds] }));

      if (targetChapterId !== 'by-folder') {
        const ch = nextChapters.find((c) => c.id === targetChapterId) ?? nextChapters[0];
        if (ch) {
          for (const id of targetIds) {
            if (!ch.assetIds.includes(id)) ch.assetIds.push(id);
          }
        }
        return nextChapters;
      }

      // Group by original folder name
      const byFolder = new Map<string, string[]>();
      for (const a of selectedObjects) {
        const fname = a.folderName || 'General';
        const arr = byFolder.get(fname) ?? [];
        arr.push(a.id);
        byFolder.set(fname, arr);
      }

      for (const [folderName, ids] of byFolder.entries()) {
        const existing = nextChapters.find((c) => c.title.toLowerCase() === folderName.toLowerCase());
        if (existing) {
          for (const id of ids) {
            if (!existing.assetIds.includes(id)) existing.assetIds.push(id);
          }
        } else if (
          nextChapters.length === 1 &&
          nextChapters[0].assetIds.length === 0 &&
          (nextChapters[0].title === 'Chapter I' || nextChapters[0].title === 'Chapter 1')
        ) {
          nextChapters[0].title = folderName;
          nextChapters[0].assetIds = ids;
        } else {
          nextChapters.push({
            id: createStableId('ch'),
            title: folderName,
            description: '',
            dateLabel: '',
            location: '',
            assetIds: ids,
            dividerStyle: 'inline',
            locked: false,
            collapsed: false,
          });
        }
      }
      return nextChapters;
    },
    [assets]
  );

  const handleQueueSelected = useCallback(
    (ids: string[], targetChapterId: string | 'by-folder') => {
      if (!project || ids.length === 0) return;
      const idSet = new Set(ids);
      const nextAssets = assets.map((a) => (idSet.has(a.id) ? { ...a, included: true } : a));
      setAssets(nextAssets);
      void saveAssetsMetadataBulk(nextAssets.filter((a) => idSet.has(a.id)));

      const nextChapters = assignAssetsToChapters(project, ids, targetChapterId);
      commitProject((prev) => ({
        ...prev,
        chapters: nextChapters,
        cover: { ...prev.cover, coverAssetId: prev.cover.coverAssetId ?? ids[0] },
      }));
      notify('success', `Queued ${ids.length} photo(s) for album`, 'Switch to Editor to drag them onto pages or compose.');
    },
    [project, assets, assignAssetsToChapters, commitProject, notify]
  );

  const handleComposeSelected = useCallback(
    (ids: string[], targetChapterId: string | 'by-folder') => {
      if (!project || ids.length === 0) return;
      const idSet = new Set(ids);
      const nextAssets = assets.map((a) => (idSet.has(a.id) ? { ...a, included: true } : a));
      setAssets(nextAssets);
      void saveAssetsMetadataBulk(nextAssets.filter((a) => idSet.has(a.id)));

      const nextChapters = assignAssetsToChapters(project, ids, targetChapterId);
      const updatedProject: AlbumProject = {
        ...project,
        revisionId: project.revisionId + 1,
        chapters: nextChapters,
        cover: { ...project.cover, coverAssetId: project.cover.coverAssetId ?? ids[0] },
        updatedAt: Date.now(),
      };
      setPast((p) => [...p.slice(-39), project]);
      setFuture([]);
      setProject(updatedProject);
      setWorkspace('editor');
      runLayoutSolver(updatedProject, nextAssets, false);
    },
    [project, assets, assignAssetsToChapters, runLayoutSolver]
  );

  const openFolderHierarchyPreview = useCallback(
    (
      rawItems: RawImportItem[],
      skippedCount: number,
      defaultMode: 'new-album' | 'add-to-current' | 'add-to-chapter'
    ) => {
      if (rawItems.length === 0) {
        notify('warning', skippedCount > 0 ? `Skipped ${skippedCount} unsupported item(s)` : 'No supported images found');
        return false;
      }
      const plan = analyzeFolderHierarchy(rawItems);
      if (plan.hasHierarchy) {
        setPendingFolderImport({
          rawItems,
          plan,
          skippedCount,
          defaultMode,
        });
        return true;
      }
      return false;
    },
    [notify]
  );

  const handleConfirmFolderImport = useCallback(
    async (options: FolderImportConfirmOptions) => {
      const pending = pendingFolderImport;
      if (!pending) return;
      setPendingFolderImport(null);

      // Add directly into the targeted chapter without creating separate chapters
      if (options.mode === 'add-to-chapter' && project) {
        await ingestRawItems(pending.rawItems, pending.skippedCount);
        return;
      }

      if (activeImportRef.current) {
        activeImportRef.current.cancel();
        activeImportRef.current = null;
      }

      const isNewAlbum = options.mode === 'new-album' || !project;
      const baseAssets = isNewAlbum ? [] : assets;
      setIsImporting(true);
      setImportProgress(`Scanning ${pending.rawItems.length} photos...`);

      try {
        const session = startIncrementalImport(
          { kind: 'raw', items: pending.rawItems, skippedCount: pending.skippedCount },
          {
            existingAssets: baseAssets,
            callbacks: {
              onProgress: (snap) => {
                setImportSnapshot(snap);
                setImportProgress(snap.label);
              },
              onMetadataBatch: (batch) => {
                if (!isNewAlbum) {
                  setAssets((prev) => {
                    const seen = new Set(prev.map((a) => a.id));
                    const fresh = batch.filter((a) => !seen.has(a.id));
                    return fresh.length > 0 ? [...prev, ...fresh] : prev;
                  });
                }
              },
              onAssetsPatched: (patched) => patchAssetsInState(patched),
            },
          }
        );
        activeImportRef.current = session;
        setImportSnapshot(session.getSnapshot());

        // Wait only for fast metadata pass before opening the organized album
        const metaAssets = await session.metadataPromise;
        if (session.getSnapshot().phase === 'cancelled') {
          setIsImporting(false);
          setImportProgress('');
          setImportSnapshot(createIdleProgressSnapshot());
          if (activeImportRef.current === session) activeImportRef.current = null;
          return;
        }

        const assetByRelPath = session.getAssetByRelPath();
        const assetById = new Map(metaAssets.map((a) => [a.id, a]));
        const newChapters = materializeChaptersFromPlan(pending.plan, assetByRelPath, {
          chapterDividerStyle: options.chapterDividerStyle,
          sectionDividerStyle: options.sectionDividerStyle,
        });
        const totalSections = newChapters.reduce((sum, c) => sum + (c.sections?.length ?? 0), 0);

        if (isNewAlbum) {
          const now = Date.now();
          const settings: AlbumSettings = { ...DEFAULT_ALBUM_SETTINGS };
          const baseCover = createDefaultCover(options.albumTitle);
          const layout = generateAlbumPages(newChapters, assetById, [], settings);
          const firstHero = metaAssets[0];

          const newProj: AlbumProject = {
            schemaVersion: SCHEMA_VERSION,
            id: createStableId('proj'),
            revisionId: 1,
            name: options.albumTitle,
            createdAt: now,
            updatedAt: now,
            settings,
            cover: {
              ...baseCover,
              title: options.albumTitle,
              coverAssetId: firstHero?.id ?? null,
            },
            chapters: newChapters,
            pages: layout.pages,
            assetIds: metaAssets.map((a) => a.id),
          };

          await saveProject(newProj);
          setAssets(metaAssets);
          setProject(newProj);
          setPast([]);
          setFuture([]);
          setActivePageIndex(0);
          setSelectedElementId(null);
          setSelectedAssetIds(new Set());
          setLibraryScope({ kind: 'all' });
          setTrayScopeMode('auto');
          setWorkspace('editor');
          setScreen('project');
          setLastTelemetry(layout.telemetry);
          localStorage.setItem(LAST_PROJECT_KEY, newProj.id);
          setProjectSummaries(await listProjectSummaries());

          notify(
            'success',
            `Created "${options.albumTitle}"`,
            `${newChapters.length} chapter(s)${totalSections > 0 ? `, ${totalSections} section(s)` : ''} · Thumbnails running in background`,
            4500
          );
        } else {
          const layout = generateAlbumPages(newChapters, assetById, [], project.settings);
          const mergedChapters = [...project.chapters, ...newChapters];
          const mergedPages = [...project.pages, ...layout.pages];
          const insertStart = project.pages.length;

          const nextProj: AlbumProject = {
            ...project,
            revisionId: project.revisionId + 1,
            assetIds: Array.from(new Set([...project.assetIds, ...metaAssets.map((a) => a.id)])),
            chapters: mergedChapters,
            pages: mergedPages,
            cover: {
              ...project.cover,
              coverAssetId: project.cover.coverAssetId ?? metaAssets[0]?.id ?? null,
            },
            updatedAt: Date.now(),
          };

          setPast((p) => [...p.slice(-39), project]);
          setFuture([]);
          setProject(nextProj);
          setActivePageIndex(Math.max(0, insertStart));
          setSelectedElementId(null);
          setWorkspace('editor');
          setLastTelemetry(layout.telemetry);

          notify(
            'success',
            `Organized ${metaAssets.length} photo(s) into ${newChapters.length} chapter(s)`,
            `${totalSections > 0 ? `${totalSections} section(s) · ` : ''}${layout.pages.length} new pages added`,
            4500
          );
        }

        await session.promise;
        if (activeImportRef.current === session) activeImportRef.current = null;
        setIsImporting(false);
        setImportProgress('');
        setImportSnapshot(createIdleProgressSnapshot());
      } catch (err) {
        setIsImporting(false);
        setImportProgress('');
        setImportSnapshot(createIdleProgressSnapshot());
        notify('error', 'Folder import failed', err instanceof Error ? err.message : 'Unexpected error');
      }
    },
    [pendingFolderImport, project, assets, ingestRawItems, notify, patchAssetsInState]
  );

  const handleFileListImport = useCallback(
    async (files: FileList | File[], forceHierarchyPreview = false, defaultMode: 'new-album' | 'add-to-current' = 'add-to-current') => {
      setIsImporting(true);
      setImportProgress('Reading selected files...');
      try {
        const { items, skipped } = await expandFilesAndZips(files, (msg) => setImportProgress(msg));
        setIsImporting(false);
        setImportProgress('');
        const hasSelectedTarget = Boolean(
          project && (selectedChapterId || (workspace === 'library' && libraryScope.chapterId))
        );
        // If user clicked a chapter and imports files (or folder without forcing split), keep them in that chapter
        if (project && defaultMode === 'add-to-current' && hasSelectedTarget && !forceHierarchyPreview) {
          await ingestRawItems(items, skipped.length);
          return;
        }
        if (forceHierarchyPreview || !project || analyzeFolderHierarchy(items).hasHierarchy) {
          const modalDefault: 'new-album' | 'add-to-current' | 'add-to-chapter' =
            defaultMode === 'add-to-current' && hasSelectedTarget ? 'add-to-chapter' : defaultMode;
          const opened = openFolderHierarchyPreview(items, skipped.length, modalDefault);
          if (opened) return;
        }
        await ingestRawItems(items, skipped.length);
      } catch (err) {
        setIsImporting(false);
        setImportProgress('');
        notify('error', 'Import failed', err instanceof Error ? err.message : 'Unexpected error');
      }
    },
    [project, workspace, libraryScope.chapterId, selectedChapterId, openFolderHierarchyPreview, ingestRawItems, notify]
  );

  const handleDataTransferImport = useCallback(
    async (dataTransfer: DataTransfer, defaultMode: 'new-album' | 'add-to-current' = 'add-to-current') => {
      setIsImporting(true);
      setImportProgress('Scanning dropped files and folders...');
      try {
        const rawItems = await readFilesFromDataTransfer(dataTransfer);
        setIsImporting(false);
        setImportProgress('');
        if (rawItems.length === 0) {
          // Might be a ZIP archive dropped directly
          if (dataTransfer.files?.length > 0) {
            await handleFileListImport(dataTransfer.files, false, defaultMode);
          }
          return;
        }
        const hasSelectedTarget = Boolean(
          project && (selectedChapterId || (workspace === 'library' && libraryScope.chapterId))
        );
        if (project && defaultMode === 'add-to-current' && hasSelectedTarget) {
          await ingestRawItems(rawItems, 0);
          return;
        }
        const plan = analyzeFolderHierarchy(rawItems);
        if (plan.hasHierarchy || !project) {
          const opened = openFolderHierarchyPreview(rawItems, 0, defaultMode);
          if (opened) return;
        }
        await ingestRawItems(rawItems, 0);
      } catch (err) {
        setIsImporting(false);
        setImportProgress('');
        notify('error', 'Drop import failed', err instanceof Error ? err.message : 'Unexpected error');
      }
    },
    [project, workspace, libraryScope.chapterId, selectedChapterId, openFolderHierarchyPreview, handleFileListImport, ingestRawItems, notify]
  );

  const handleLoadTestDeck = useCallback(async () => {
    setIsImporting(true);
    setImportProgress('Generating 12 high-resolution architectural test plates...');
    try {
      const items = await generateArchitecturalTestDeck();
      await ingestRawItems(items, 0);
    } catch (err) {
      setIsImporting(false);
      setImportProgress('');
      notify('error', 'Failed to generate test collection', err instanceof Error ? err.message : 'Error');
    }
  }, [ingestRawItems, notify]);

  // Element, Page & Chapter handlers
  const handleUpdateElement = useCallback(
    (pageId: string, elId: string, patch: Partial<PageElement>, commitHistory = false) => {
      const shouldAutoAdjust =
        commitHistory &&
        ('assetId' in patch || 'showCaption' in patch);
      if (commitHistory) {
        commitProject(
          (prev) => {
            const pIdx = prev.pages.findIndex((p) => p.id === pageId);
            const nextPages = prev.pages.map((p, idx) => {
              if (p.id !== pageId) return p;
              const updatedPage: AlbumPage = {
                ...p,
                elements: p.elements.map((el) =>
                  el.id === elId ? { ...el, ...patch, isAutoGenerated: false } : el
                ),
              };
              const targetEl = updatedPage.elements.find((e) => e.id === elId);
              if (
                shouldAutoAdjust &&
                targetEl?.type === 'photo' &&
                !updatedPage.locked &&
                updatedPage.kind === 'content' &&
                pIdx !== -1
              ) {
                const ch = prev.chapters.find((c) => c.id === updatedPage.chapterId) ?? null;
                return regenerateSinglePage(
                  updatedPage,
                  ch,
                  idx + 1,
                  assetMap,
                  prev.settings,
                  updatedPage.layoutSeed + 101
                );
              }
              return updatedPage;
            });
            return { ...prev, pages: nextPages };
          },
          true
        );
      } else {
        setProject((prev) =>
          prev
            ? {
                ...prev,
                pages: prev.pages.map((p) =>
                  p.id === pageId
                    ? {
                        ...p,
                        elements: p.elements.map((el) =>
                          el.id === elId ? { ...el, ...patch, isAutoGenerated: false } : el
                        ),
                      }
                    : p
                ),
              }
            : prev
        );
      }
    },
    [commitProject, assetMap]
  );

  const handleDeleteElement = useCallback(
    (pageId: string, elId: string) => {
      commitProject((prev) => ({
        ...prev,
        pages: prev.pages.map((p) =>
          p.id === pageId ? { ...p, elements: p.elements.filter((el) => el.id !== elId) } : p
        ),
      }));
      setSelectedElementId(null);
      notify('info', 'Element removed from page', 'Photo remains safely in tray.');
    },
    [commitProject, notify]
  );

  const handleUpdatePage = useCallback(
    (pageId: string, patch: Partial<AlbumPage>) => {
      commitProject((prev) => ({
        ...prev,
        pages: prev.pages.map((p) => (p.id === pageId ? { ...p, ...patch } : p)),
      }));
    },
    [commitProject]
  );

  const handleRegeneratePage = useCallback(
    (pageId: string, templateId?: string) => {
      if (!project) return;
      const idx = project.pages.findIndex((p) => p.id === pageId);
      if (idx === -1) return;
      const page = project.pages[idx];
      if (page.locked) {
        notify('warning', 'Page is locked', 'Unlock the page to regenerate its layout.');
        return;
      }
      const ch = project.chapters.find((c) => c.id === page.chapterId) ?? null;
      const rebuilt = regenerateSinglePage(
        page,
        ch,
        idx + 1,
        assetMap,
        project.settings,
        page.layoutSeed + 101,
        templateId
      );
      commitProject((prev) => ({
        ...prev,
        pages: prev.pages.map((p) => (p.id === pageId ? rebuilt : p)),
      }));
      notify('success', templateId ? `Applied "${templateId}" layout` : 'Auto-adjusted page layout');
    },
    [project, assetMap, commitProject, notify]
  );

  const handleAdjustPagePhotoCount = useCallback(
    (pageId: string, targetCount: number) => {
      if (!project) return;
      const result = adjustPagePhotoCount(
        project.pages,
        project.chapters,
        pageId,
        targetCount,
        assetMap,
        project.settings
      );
      if (result.direction === 'none') {
        if (result.reason) notify('info', result.reason);
        return;
      }

      const execute = () => {
        commitProject((prev) => {
          const res = adjustPagePhotoCount(
            prev.pages,
            prev.chapters,
            pageId,
            targetCount,
            assetMap,
            prev.settings
          );
          return res.direction === 'none' ? prev : { ...prev, pages: res.pages };
        });
        setSelectedElementId(null);
        setActivePageIndex(result.activePageIndex);
        if (result.direction === 'increase') {
          const removedNote = result.removedPages > 0 ? ` · removed ${result.removedPages} empty page${result.removedPages > 1 ? 's' : ''}` : '';
          notify(
            'success',
            `Now ${result.actualCount} photo${result.actualCount === 1 ? '' : 's'} on page`,
            `Pulled ${result.movedCount} from next page${removedNote}${result.clamped ? ' (max available)' : ''}`
          );
        } else {
          const dest = result.createdPage ? 'a new page' : 'next page';
          notify(
            'success',
            `Now ${result.actualCount} photo${result.actualCount === 1 ? '' : 's'} on page`,
            `Moved ${result.movedCount} to ${dest}${result.clamped ? ' (min 1 required)' : ''}`
          );
        }
      };

      if (result.crossChapterInfo) {
        const info = result.crossChapterInfo;
        const otherNames = info.targetChapterTitles.join(', ');
        const photoWord = info.count === 1 ? 'photo' : 'photos';
        setPendingCrossChapterAction({
          title: 'Move photos across chapters?',
          message:
            info.direction === 'increase'
              ? `This will pull ${info.count} ${photoWord} from "${otherNames}" into "${info.sourceChapterTitle}". Continue?`
              : `The next page belongs to "${otherNames}". This will move ${info.count} ${photoWord} from "${info.sourceChapterTitle}" into "${otherNames}". Continue?`,
          confirmLabel: info.direction === 'increase' ? 'Pull photos' : 'Move photos',
          onConfirm: execute,
        });
        return;
      }

      execute();
    },
    [project, assetMap, commitProject, notify]
  );

  const handleAddTextElement = useCallback(
    (pageId: string) => {
      const page = project?.pages.find((p) => p.id === pageId);
      if (!page || !project) return;
      const newId = createStableId('el');
      const el: PageElement = {
        id: newId,
        type: 'text',
        xMm: project.settings.marginOuterMm + 10,
        yMm: project.settings.marginTopMm + 10,
        widthMm: 90,
        heightMm: 22,
        rotationDeg: 0,
        fitMode: 'contain',
        crop: null,
        text: {
          content: 'Double-click to edit text',
          fontFamily: project.settings.headingFont,
          fontSizePt: 16,
          fontWeight: 400,
          italic: false,
          color: project.settings.textColor,
          align: 'left',
          lineHeight: 1.35,
        },
        style: {},
        zIndex: Math.max(50, page.elements.length + 50),
        locked: false,
        isAutoGenerated: false,
      };
      commitProject((prev) => ({
        ...prev,
        pages: prev.pages.map((p) => (p.id === pageId ? { ...p, elements: [...p.elements, el] } : p)),
      }));
      setSelectedElementId(newId);
    },
    [project, commitProject]
  );

  const handleDropAssetOnPage = useCallback(
    (pageId: string, assetId: string, xMm: number, yMm: number) => {
      const asset = assetMap.get(assetId);
      const page = project?.pages.find((p) => p.id === pageId);
      if (!asset || !page) return;
      if (page.locked) {
        notify('warning', 'Page is locked', 'Unlock to add photographs.');
        return;
      }
      const w = 75;
      const h = w / Math.max(0.25, Math.min(4, asset.aspectRatio));
      const newId = createStableId('el');
      const el: PageElement = {
        id: newId,
        type: 'photo',
        assetId: asset.id,
        xMm: Math.max(4, Math.min(page.trimWidthMm - w - 4, xMm - w / 2)),
        yMm: Math.max(4, Math.min(page.trimHeightMm - h - 4, yMm - h / 2)),
        widthMm: Number(w.toFixed(2)),
        heightMm: Number(h.toFixed(2)),
        rotationDeg: 0,
        fitMode: 'contain',
        crop: null,
        caption: asset.caption,
        title: asset.title,
        showCaption: false,
        style: { opacity: 1 },
        zIndex: page.elements.length + 1,
        locked: false,
        isAutoGenerated: false,
      };
      commitProject((prev) => ({
        ...prev,
        pages: prev.pages.map((p) => (p.id === pageId ? { ...p, elements: [...p.elements, el] } : p)),
        chapters: page.chapterId
          ? prev.chapters.map((ch) => {
              if (ch.id !== page.chapterId) return ch;
              if (page.sectionId && ch.sections?.length) {
                return {
                  ...ch,
                  sections: ch.sections.map((sec) =>
                    sec.id === page.sectionId && !sec.assetIds.includes(asset.id)
                      ? { ...sec, assetIds: [...sec.assetIds, asset.id] }
                      : sec
                  ),
                };
              }
              return ch.assetIds.includes(asset.id) ? ch : { ...ch, assetIds: [...ch.assetIds, asset.id] };
            })
          : prev.chapters,
      }));
      setSelectedElementId(newId);
      notify('success', `Placed ${asset.fileName}`, `Page ${project!.pages.indexOf(page) + 1}`);
    },
    [assetMap, project, commitProject, notify]
  );

  const handleAddBlankPage = useCallback(() => {
    if (!project) return;
    const ch = project.pages[activePageIndex]?.chapterId ?? project.chapters[0]?.id ?? null;
    const newPage: AlbumPage = {
      id: createStableId('page'),
      chapterId: ch,
      kind: 'content',
      trimWidthMm: project.settings.trimWidthMm,
      trimHeightMm: project.settings.trimHeightMm,
      background: project.settings.backgroundColor,
      elements: [],
      locked: false,
      layoutSeed: project.settings.layoutSeed,
      layoutCost: null,
      coverageRatio: 0,
      templateId: 'manual',
      isAutoGenerated: false,
    };
    commitProject((prev) => {
      const copy = [...prev.pages];
      copy.splice(Math.min(copy.length, activePageIndex + 1), 0, newPage);
      return { ...prev, pages: copy };
    });
    setActivePageIndex((i) => Math.min(project.pages.length, i + 1));
    notify('success', 'Added blank page');
  }, [project, activePageIndex, commitProject, notify]);

  const handleDuplicatePage = useCallback(
    (pageId: string) => {
      if (!project) return;
      const idx = project.pages.findIndex((p) => p.id === pageId);
      if (idx === -1) return;
      const src = project.pages[idx];
      const dup: AlbumPage = {
        ...src,
        id: createStableId('page'),
        locked: false,
        elements: src.elements.map((e) => ({ ...e, id: createStableId('el') })),
      };
      commitProject((prev) => {
        const copy = [...prev.pages];
        copy.splice(idx + 1, 0, dup);
        return { ...prev, pages: copy };
      });
      setActivePageIndex(idx + 1);
      notify('success', 'Duplicated page');
    },
    [project, commitProject, notify]
  );

  const handleDeletePage = useCallback(
    (pageId: string) => {
      if (!project) return;
      commitProject((prev) => ({
        ...prev,
        pages: prev.pages.filter((p) => p.id !== pageId),
      }));
      setSelectedElementId(null);
      setActivePageIndex((i) => Math.max(0, Math.min(i, project.pages.length - 2)));
      notify('info', 'Page deleted', 'Original photos remain in the tray.');
    },
    [project, commitProject, notify]
  );

  // Add a blank content page inside a specific chapter/section
  const handleAddPageToChapter = useCallback(
    (chapterId: string) => {
      if (!project) return;
      const ch = project.chapters.find((c) => c.id === chapterId);
      const newPage: AlbumPage = {
        id: createStableId('page'),
        chapterId,
        kind: 'content',
        trimWidthMm: project.settings.trimWidthMm,
        trimHeightMm: project.settings.trimHeightMm,
        background: ch?.backgroundOverride || project.settings.backgroundColor,
        elements: [],
        locked: false,
        layoutSeed: project.settings.layoutSeed,
        layoutCost: null,
        coverageRatio: 0,
        templateId: 'manual',
        isAutoGenerated: false,
      };
      let insertIdx = project.pages.length;
      for (let i = project.pages.length - 1; i >= 0; i--) {
        if (project.pages[i].chapterId === chapterId) {
          insertIdx = i + 1;
          break;
        }
      }
      commitProject((prev) => {
        const copy = [...prev.pages];
        copy.splice(insertIdx, 0, newPage);
        return { ...prev, pages: copy };
      });
      setActivePageIndex(insertIdx);
      setWorkspace('editor');
      if (viewMode === 'overview') setViewMode('spread');
      notify('success', `Added page to "${ch?.title ?? 'Chapter'}"`, `Page ${insertIdx + 1}`);
    },
    [project, viewMode, commitProject, notify]
  );

  // Reorder pages via drag-and-drop (also updates chapter if dragged into another section)
  const handleReorderPage = useCallback(
    (fromPageId: string, toPageId: string) => {
      if (!project || fromPageId === toPageId) return;
      const fromIdx = project.pages.findIndex((p) => p.id === fromPageId);
      const toIdx = project.pages.findIndex((p) => p.id === toPageId);
      if (fromIdx === -1 || toIdx === -1) return;
      const targetChapterId = project.pages[toIdx].chapterId;
      commitProject((prev) => {
        const copy = [...prev.pages];
        const [moved] = copy.splice(fromIdx, 1);
        const adjustedTo = copy.findIndex((p) => p.id === toPageId);
        const nextMoved = { ...moved, chapterId: targetChapterId };
        copy.splice(adjustedTo, 0, nextMoved);
        return { ...prev, pages: copy };
      });
      setActivePageIndex(toIdx);
      notify('info', `Moved page to position ${toIdx + 1}`, undefined, 1600);
    },
    [project, commitProject, notify]
  );

  // Drop a page onto a chapter or section header to reassign it and sync photo associations
  const handleMovePageToChapter = useCallback(
    (pageId: string, targetChapterId: string, targetSectionId: string | null = null) => {
      if (!project) return;
      const page = project.pages.find((p) => p.id === pageId);
      const ch = project.chapters.find((c) => c.id === targetChapterId);
      if (!page || !ch) return;
      const sec = targetSectionId ? ch.sections?.find((s) => s.id === targetSectionId) ?? null : null;
      const pagePhotoIds = page.elements
        .filter((el) => el.type === 'photo' && el.assetId)
        .map((el) => el.assetId!);

      commitProject((prev) => {
        const others = prev.pages.filter((p) => p.id !== pageId);
        let insertIdx = others.length;
        for (let i = others.length - 1; i >= 0; i--) {
          if (
            targetSectionId
              ? others[i].chapterId === targetChapterId && others[i].sectionId === targetSectionId
              : others[i].chapterId === targetChapterId
          ) {
            insertIdx = i + 1;
            break;
          }
        }
        const moved = { ...page, chapterId: targetChapterId, sectionId: targetSectionId };
        others.splice(insertIdx, 0, moved);

        const nextChapters = prev.chapters.map((c) => {
          if (c.id !== targetChapterId && c.id !== page.chapterId) return c;
          let updatedAssetIds = [...c.assetIds];
          let updatedSections = c.sections ? c.sections.map((s) => ({ ...s, assetIds: [...s.assetIds] })) : undefined;

          if (c.id === targetChapterId) {
            for (const aid of pagePhotoIds) {
              if (!updatedAssetIds.includes(aid)) updatedAssetIds.push(aid);
            }
            if (targetSectionId && updatedSections) {
              updatedSections = updatedSections.map((s) =>
                s.id === targetSectionId
                  ? { ...s, assetIds: Array.from(new Set([...s.assetIds, ...pagePhotoIds])) }
                  : s
              );
            }
          }
          return { ...c, assetIds: updatedAssetIds, sections: updatedSections };
        });

        return { ...prev, pages: others, chapters: nextChapters };
      });
      notify(
        'success',
        sec ? `Moved page to "${ch.title} › ${sec.title}"` : `Moved page to "${ch.title}"`,
        undefined,
        1800
      );
    },
    [project, commitProject, notify]
  );

  const handleMovePage = useCallback(
    (pageId: string, dir: -1 | 1) => {
      if (!project) return;
      const idx = project.pages.findIndex((p) => p.id === pageId);
      const nextIdx = idx + dir;
      if (idx === -1 || nextIdx < 0 || nextIdx >= project.pages.length) return;
      commitProject((prev) => {
        const copy = [...prev.pages];
        const [moved] = copy.splice(idx, 1);
        copy.splice(nextIdx, 0, moved);
        return { ...prev, pages: copy };
      });
      setActivePageIndex(nextIdx);
      notify('info', `Moved page to position ${nextIdx + 1}`, undefined, 1400);
    },
    [project, commitProject, notify]
  );

  // Reorder entire chapters via drag-and-drop and keep page sequence synced with chapter order
  const handleReorderChapter = useCallback(
    (fromChapterId: string, toChapterId: string) => {
      if (!project || fromChapterId === toChapterId) return;
      const fromIdx = project.chapters.findIndex((c) => c.id === fromChapterId);
      const toIdx = project.chapters.findIndex((c) => c.id === toChapterId);
      if (fromIdx === -1 || toIdx === -1) return;
      const movedTitle = project.chapters[fromIdx].title;
      const activePageId = project.pages[activePageIndex]?.id ?? null;

      commitProject((prev) => {
        const nextChapters = [...prev.chapters];
        const [moved] = nextChapters.splice(fromIdx, 1);
        const adjustedTo = nextChapters.findIndex((c) => c.id === toChapterId);
        nextChapters.splice(adjustedTo, 0, moved);

        // Regroup pages in the new chapter order while keeping internal order intact
        const buckets = new Map<string, AlbumPage[]>();
        const ungrouped: AlbumPage[] = [];
        for (const p of prev.pages) {
          if (p.chapterId && nextChapters.some((c) => c.id === p.chapterId)) {
            const list = buckets.get(p.chapterId) ?? [];
            list.push(p);
            buckets.set(p.chapterId, list);
          } else {
            ungrouped.push(p);
          }
        }
        const nextPages: AlbumPage[] = [...ungrouped];
        for (const c of nextChapters) {
          const list = buckets.get(c.id);
          if (list) nextPages.push(...list);
        }

        if (activePageId) {
          const nextIdx = nextPages.findIndex((p) => p.id === activePageId);
          if (nextIdx >= 0) setActivePageIndex(nextIdx);
        }

        return { ...prev, chapters: nextChapters, pages: nextPages };
      });
      notify('info', `Moved chapter "${movedTitle}"`, undefined, 1800);
    },
    [project, activePageIndex, commitProject, notify]
  );

  // Swap the photo contents between any two photo frames (same page or across a spread)
  const handleSwapPhotoElements = useCallback(
    (fromPageId: string, fromElId: string, toPageId: string, toElId: string) => {
      if (!project) return;
      if (fromPageId === toPageId && fromElId === toElId) return;
      const fromPage = project.pages.find((p) => p.id === fromPageId);
      const toPage = project.pages.find((p) => p.id === toPageId);
      const fromEl = fromPage?.elements.find((e) => e.id === fromElId);
      const toEl = toPage?.elements.find((e) => e.id === toElId);
      if (!fromEl || !toEl || fromEl.type !== 'photo' || toEl.type !== 'photo') return;
      if (fromPage?.locked || toPage?.locked || fromEl.locked || toEl.locked) return;

      commitProject((prev) => ({
        ...prev,
        pages: prev.pages.map((p) => {
          if (p.id !== fromPageId && p.id !== toPageId) return p;
          return {
            ...p,
            elements: p.elements.map((el) => {
              if (p.id === fromPageId && el.id === fromElId) {
                return {
                  ...el,
                  assetId: toEl.assetId,
                  title: toEl.title,
                  caption: toEl.caption,
                  showCaption: toEl.showCaption,
                  crop: null,
                  isAutoGenerated: false,
                };
              }
              if (p.id === toPageId && el.id === toElId) {
                return {
                  ...el,
                  assetId: fromEl.assetId,
                  title: fromEl.title,
                  caption: fromEl.caption,
                  showCaption: fromEl.showCaption,
                  crop: null,
                  isAutoGenerated: false,
                };
              }
              return el;
            }),
          };
        }),
      }));
      setCroppingElementId(null);
      notify('success', 'Swapped photos');
    },
    [project, commitProject, notify]
  );

  // Replace an existing photo frame's image directly when dragging from the Photo Tray
  const handleReplaceElementAsset = useCallback(
    (pageId: string, elId: string, assetId: string) => {
      if (!project) return;
      const asset = assets.find((a) => a.id === assetId);
      if (!asset) return;
      commitProject((prev) => ({
        ...prev,
        pages: prev.pages.map((p) => {
          if (p.id !== pageId) return p;
          return {
            ...p,
            elements: p.elements.map((el) => {
              if (el.id !== elId || el.type !== 'photo') return el;
              return {
                ...el,
                assetId: asset.id,
                title: asset.title || el.title,
                caption: asset.caption || el.caption,
                crop: null,
                isAutoGenerated: false,
              };
            }),
          };
        }),
      }));
      setCroppingElementId(null);
      notify('success', `Replaced photo with "${asset.fileName}"`);
    },
    [project, assets, commitProject, notify]
  );

  // Reassign a placed element from one page to another (or to a brand new page)
  const handleMoveElementToPage = useCallback(
    (fromPageId: string, elId: string, toPageId: string | '__new__') => {
      if (!project) return;
      const fromPage = project.pages.find((p) => p.id === fromPageId);
      const el = fromPage?.elements.find((x) => x.id === elId);
      if (!fromPage || !el) return;

      const execute = () => {
        let destPageId = toPageId;
        let destPageNumber = 0;

        commitProject((prev) => {
          const nextPages = prev.pages.map((p) =>
            p.id === fromPageId
              ? { ...p, elements: p.elements.filter((x) => x.id !== elId) }
              : { ...p, elements: [...p.elements] }
          );

          let destIdx = toPageId === '__new__' ? -1 : nextPages.findIndex((p) => p.id === toPageId);
          if (destIdx === -1) {
            const newPage: AlbumPage = {
              id: createStableId('page'),
              chapterId: fromPage.chapterId,
              kind: 'content',
              trimWidthMm: prev.settings.trimWidthMm,
              trimHeightMm: prev.settings.trimHeightMm,
              background: fromPage.background,
              elements: [],
              locked: false,
              layoutSeed: prev.settings.layoutSeed,
              layoutCost: null,
              coverageRatio: 0,
              templateId: 'manual',
              isAutoGenerated: false,
            };
            const fromIdx = nextPages.findIndex((p) => p.id === fromPageId);
            destIdx = fromIdx >= 0 ? fromIdx + 1 : nextPages.length;
            nextPages.splice(destIdx, 0, newPage);
          }

          const targetPage = nextPages[destIdx];
          destPageId = targetPage.id;
          destPageNumber = destIdx + 1;

          if (el.type === 'photo' && el.assetId) {
            const existingPhotoAssets = targetPage.elements
              .filter((x) => x.type === 'photo' && x.assetId)
              .map((x) => assetMap.get(x.assetId!))
              .filter((x): x is PhotoAsset => Boolean(x));
            const movedAsset = assetMap.get(el.assetId);
            if (movedAsset && targetPage.kind === 'content' && !targetPage.locked) {
              const recomposed = composeSinglePage(
                [...existingPhotoAssets, movedAsset],
                prev.chapters.find((c) => c.id === targetPage.chapterId) ?? null,
                destIdx + 1,
                prev.settings,
                targetPage.layoutSeed,
                null,
                false,
                targetPage.templateId === 'manual' ? null : targetPage.templateId,
                targetPage.id
              );
              // Preserve caption/title override from moved element
              recomposed.elements = recomposed.elements.map((item) =>
                item.type === 'photo' && item.assetId === el.assetId
                  ? { ...item, title: el.title, caption: el.caption, showCaption: el.showCaption, crop: el.crop, fitMode: el.fitMode }
                  : item
              );
              nextPages[destIdx] = recomposed;
            } else {
              nextPages[destIdx] = {
                ...targetPage,
                elements: [...targetPage.elements, { ...el, zIndex: targetPage.elements.length + 1 }],
              };
            }
          } else {
            nextPages[destIdx] = {
              ...targetPage,
              elements: [...targetPage.elements, { ...el, zIndex: targetPage.elements.length + 1 }],
            };
          }

          return { ...prev, pages: nextPages };
        });

        const targetIndex = destPageNumber > 0 ? destPageNumber - 1 : project.pages.findIndex((p) => p.id === destPageId);
        if (targetIndex >= 0) setActivePageIndex(targetIndex);
        setSelectedElementId(null);
        notify('success', `Moved item to Page ${destPageNumber || targetIndex + 1}`);
      };

      if (toPageId !== '__new__') {
        const destPage = project.pages.find((p) => p.id === toPageId);
        if (destPage && (destPage.chapterId ?? null) !== (fromPage.chapterId ?? null)) {
          const fromChTitle = fromPage.chapterId
            ? (project.chapters.find((c) => c.id === fromPage.chapterId)?.title || 'Untitled Chapter')
            : 'Unassigned';
          const destChTitle = destPage.chapterId
            ? (project.chapters.find((c) => c.id === destPage.chapterId)?.title || 'Untitled Chapter')
            : 'Unassigned';
          setPendingCrossChapterAction({
            title: 'Move item to another chapter?',
            message: `That page belongs to "${destChTitle}". Move this item from "${fromChTitle}" into "${destChTitle}"?`,
            confirmLabel: 'Move item',
            onConfirm: execute,
          });
          return;
        }
      }

      execute();
    },
    [project, assetMap, commitProject, notify]
  );

  // Send selected photo asset(s) from Library or Filmstrip to a specific page (or new page)
  const handleSendAssetsToPage = useCallback(
    (ids: string[], toPageId: string | '__new__') => {
      if (!project || ids.length === 0) return;
      const idSet = new Set(ids);
      const selectedPhotos = assets.filter((a) => idSet.has(a.id));
      if (selectedPhotos.length === 0) return;

      const updatedAssets = assets.map((a) => (idSet.has(a.id) ? { ...a, included: true } : a));
      setAssets(updatedAssets);
      void saveAssetsMetadataBulk(updatedAssets.filter((a) => idSet.has(a.id)));

      let destIdxOut = 0;
      commitProject((prev) => {
        const nextPages = prev.pages.map((p) => ({ ...p, elements: [...p.elements] }));
        let destIdx = toPageId === '__new__' ? -1 : nextPages.findIndex((p) => p.id === toPageId);
        if (destIdx === -1) {
          const chId = prev.pages[activePageIndex]?.chapterId ?? prev.chapters[0]?.id ?? null;
          const ch = prev.chapters.find((c) => c.id === chId) ?? null;
          const newPage: AlbumPage = {
            id: createStableId('page'),
            chapterId: chId,
            kind: 'content',
            trimWidthMm: prev.settings.trimWidthMm,
            trimHeightMm: prev.settings.trimHeightMm,
            background: ch?.backgroundOverride || prev.settings.backgroundColor,
            elements: [],
            locked: false,
            layoutSeed: prev.settings.layoutSeed,
            layoutCost: null,
            coverageRatio: 0,
            templateId: 'manual',
            isAutoGenerated: false,
          };
          destIdx = nextPages.length;
          nextPages.push(newPage);
        }
        destIdxOut = destIdx;
        const targetPage = nextPages[destIdx];
        const ch = prev.chapters.find((c) => c.id === targetPage.chapterId) ?? null;
        const existingPhotoAssets = targetPage.elements
          .filter((x) => x.type === 'photo' && x.assetId)
          .map((x) => updatedAssets.find((a) => a.id === x.assetId))
          .filter((x): x is PhotoAsset => Boolean(x));

        const recomposed = composeSinglePage(
          [...existingPhotoAssets, ...selectedPhotos],
          ch,
          destIdx + 1,
          prev.settings,
          targetPage.layoutSeed,
          null,
          false,
          targetPage.templateId === 'manual' ? null : targetPage.templateId,
          targetPage.id
        );
        nextPages[destIdx] = recomposed;

        const nextChapters = prev.chapters.map((c) =>
          c.id === targetPage.chapterId
            ? { ...c, assetIds: Array.from(new Set([...c.assetIds, ...ids])) }
            : c
        );
        return { ...prev, pages: nextPages, chapters: nextChapters };
      });

      setActivePageIndex(destIdxOut);
      setSelectedAssetIds(new Set());
      setWorkspace('editor');
      notify('success', `Placed ${selectedPhotos.length} photo(s) on Page ${destIdxOut + 1}`);
    },
    [project, assets, activePageIndex, commitProject, notify]
  );

  const handleUpdateAsset = useCallback(
    (assetId: string, patch: Partial<PhotoAsset>) => {
      setAssets((prev) =>
        prev.map((a) => {
          if (a.id !== assetId) return a;
          const next = { ...a, ...patch };
          void saveAssetMetadata(next);
          return next;
        })
      );
    },
    []
  );

  const handleRotateAsset = useCallback(
    (assetId: string, deltaDeg: -90 | 90, preferredPageId?: string) => {
      const target = assets.find((a) => a.id === assetId);
      if (!target) return;
      const nextRot = normalizeQuarterRotation((target.userRotationDeg ?? 0) + deltaDeg);
      const dims = getEffectiveAssetDimensions({
        widthPx: target.widthPx,
        heightPx: target.heightPx,
        exifOrientation: target.exifOrientation,
        userRotationDeg: nextRot,
      });
      const updatedAsset: PhotoAsset = {
        ...target,
        userRotationDeg: nextRot,
        orientedWidthPx: dims.width,
        orientedHeightPx: dims.height,
        aspectRatio: dims.aspectRatio,
      };
      setAssets((prev) => prev.map((a) => (a.id === assetId ? updatedAsset : a)));
      void saveAssetMetadata(updatedAsset);

      if (project) {
        const nextMap = new Map(assetMap);
        nextMap.set(assetId, updatedAsset);
        let adjustedCount = 0;
        commitProject((prev) => {
          const nextPages = prev.pages.map((p, idx) => {
            if (p.locked || p.kind !== 'content') return p;
            const containsAsset = p.elements.some((el) => el.type === 'photo' && el.assetId === assetId);
            if (!containsAsset && p.id !== preferredPageId) return p;
            const ch = prev.chapters.find((c) => c.id === p.chapterId) ?? null;
            adjustedCount++;
            return regenerateSinglePage(
              p,
              ch,
              idx + 1,
              nextMap,
              prev.settings,
              p.layoutSeed + 101
            );
          });
          return { ...prev, pages: nextPages };
        }, true);
        notify(
          'success',
          `Rotated ${deltaDeg < 0 ? '90° left' : '90° right'} (${nextRot}°)`,
          adjustedCount > 0 ? `Auto-adjusted ${adjustedCount} page${adjustedCount === 1 ? '' : 's'}` : undefined,
          2200
        );
      } else {
        notify('success', `Rotated ${deltaDeg < 0 ? '90° left' : '90° right'} (${nextRot}°)`, undefined, 1800);
      }
    },
    [assets, assetMap, project, commitProject, notify]
  );

  const handleDeleteAssets = useCallback(
    (ids: string[]) => {
      if (!project || ids.length === 0) return;
      const removeSet = new Set(ids);
      const removedCount = assets.filter((a) => removeSet.has(a.id)).length;
      if (removedCount === 0) return;

      // Remove from project index, chapters, placed page elements, and cover reference.
      // Original files on disk are never touched; IndexedDB blobs remain until project deletion so Ctrl+Z can restore them.
      commitProject((prev) => ({
        ...prev,
        assetIds: prev.assetIds.filter((id) => !removeSet.has(id)),
        chapters: prev.chapters.map((ch) => ({
          ...ch,
          assetIds: ch.assetIds.filter((id) => !removeSet.has(id)),
        })),
        pages: prev.pages.map((p) => ({
          ...p,
          elements: p.elements.filter((el) => !(el.type === 'photo' && el.assetId && removeSet.has(el.assetId))),
        })),
        cover:
          prev.cover.coverAssetId && removeSet.has(prev.cover.coverAssetId)
            ? { ...prev.cover, coverAssetId: null }
            : prev.cover,
      }));
      setAssets((prev) => prev.filter((a) => !removeSet.has(a.id)));
      setSelectedAssetIds((prev) => {
        const next = new Set(prev);
        for (const id of ids) next.delete(id);
        return next;
      });
      const activeEl = project.pages[activePageIndex]?.elements.find((el) => el.id === selectedElementId);
      if (activeEl?.assetId && removeSet.has(activeEl.assetId)) {
        setSelectedElementId(null);
      }
      notify(
        'info',
        `Removed ${removedCount} photo(s) from album`,
        'Original files untouched · Press Ctrl+Z to undo.',
        3000
      );
    },
    [project, assets, activePageIndex, selectedElementId, commitProject, notify]
  );

  const handleAutoSelectBest = useCallback(() => {
    const updated = assets.map((a) => {
      if (a.qualityFlags.includes('exact-duplicate') || a.qualityFlags.includes('corrupt')) {
        return { ...a, included: false };
      }
      if (a.qualityFlags.includes('blur') && (a.blurScore ?? 100) < 30) {
        return { ...a, included: false };
      }
      return a;
    });
    const excludedNow = updated.filter((a, i) => !a.included && assets[i].included).length;
    setAssets(updated);
    void saveAssetsMetadataBulk(updated);
    notify(
      'success',
      `Auto-curated collection`,
      excludedNow > 0 ? `Excluded ${excludedNow} duplicate or heavily blurred image(s). Reversible anytime.` : 'All images look sharp and unique.'
    );
  }, [assets, notify]);

  // Chapter actions
  const handleAddChapter = useCallback(() => {
    if (!project) return;
    const chapterNum = project.chapters.length + 1;
    const ch: Chapter = {
      id: createStableId('ch'),
      title: `Chapter ${chapterNum}`,
      description: 'Add a short introduction for this chapter.',
      dateLabel: '',
      location: '',
      assetIds: [],
      dividerStyle: 'divider-page',
      locked: false,
      collapsed: false,
      targetImageCount: null,
      targetPageCount: null,
    };
    const dividerPage = buildDividerPage(ch, project.settings);
    const insertIdx = project.pages.length;
    commitProject((prev) => ({
      ...prev,
      chapters: [...prev.chapters, ch],
      pages: [...prev.pages, dividerPage],
    }));
    setActivePageIndex(insertIdx);
    setSelectedElementId(null);
    setWorkspace('editor');
    if (viewMode === 'overview') setViewMode('spread');
    notify('success', `Added "${ch.title}" with title page`, `Page ${insertIdx + 1}`);
  }, [project, viewMode, commitProject, notify]);

  const handleUpdateChapter = useCallback(
    (chapterId: string, patch: Partial<Chapter>) => {
      commitProject((prev) => {
        const nextChapters = prev.chapters.map((c) => (c.id === chapterId ? { ...c, ...patch } : c));
        const updatedChapter = nextChapters.find((c) => c.id === chapterId);
        const shouldSyncPages =
          updatedChapter &&
          (patch.title !== undefined ||
            patch.description !== undefined ||
            patch.dateLabel !== undefined ||
            patch.location !== undefined);
        const nextPages = shouldSyncPages
          ? syncChapterTextIntoPages(prev.pages, updatedChapter, prev.settings, assetMap)
          : prev.pages;
        return {
          ...prev,
          chapters: nextChapters,
          pages: nextPages,
        };
      }, false);
    },
    [commitProject, assetMap]
  );

  const handleMoveChapter = useCallback(
    (chapterId: string, dir: -1 | 1) => {
      if (!project) return;
      const idx = project.chapters.findIndex((c) => c.id === chapterId);
      const nextIdx = idx + dir;
      if (idx === -1 || nextIdx < 0 || nextIdx >= project.chapters.length) return;
      const nextCh = [...project.chapters];
      const [moved] = nextCh.splice(idx, 1);
      nextCh.splice(nextIdx, 0, moved);
      const nextProj = { ...project, chapters: nextCh };
      commitProject(() => nextProj);
      runLayoutSolver(nextProj, assets, false);
    },
    [project, assets, commitProject, runLayoutSolver]
  );

  const handleMergeChapterUp = useCallback(
    (chapterId: string) => {
      if (!project) return;
      const idx = project.chapters.findIndex((c) => c.id === chapterId);
      if (idx <= 0) return;
      const target = project.chapters[idx - 1];
      const src = project.chapters[idx];
      const merged: Chapter = {
        ...target,
        assetIds: [...target.assetIds, ...src.assetIds],
      };
      const nextChapters = project.chapters.filter((c) => c.id !== src.id).map((c) => (c.id === target.id ? merged : c));
      const nextPages = project.pages.map((p) => (p.chapterId === src.id ? { ...p, chapterId: target.id } : p));
      const nextProj = { ...project, chapters: nextChapters, pages: nextPages };
      commitProject(() => nextProj);
      notify('success', `Merged "${src.title}" into "${target.title}"`);
    },
    [project, commitProject, notify]
  );

  const handleDeleteChapter = useCallback(
    (chapterId: string) => {
      if (!project || project.chapters.length <= 1) return;
      const target = project.chapters.find((c) => c.id === chapterId);
      if (!target) return;
      const fallback = project.chapters.find((c) => c.id !== chapterId)!;
      const targetAllIds = Array.from(getChapterAssociatedAssetIds(target));
      const nextChapters = project.chapters
        .filter((c) => c.id !== chapterId)
        .map((c) =>
          c.id === fallback.id
            ? { ...c, assetIds: Array.from(new Set([...c.assetIds, ...targetAllIds])) }
            : c
        );
      commitProject((prev) => ({
        ...prev,
        chapters: nextChapters,
        pages: prev.pages.filter((p) => p.chapterId !== chapterId),
      }));
      if (libraryScope.chapterId === chapterId) {
        setLibraryScope({ kind: 'all' });
      }
      if (selectedChapterId === chapterId) {
        setSelectedChapterId(fallback.id);
        setSelectedSectionId(null);
      }
      notify('info', `Removed "${target.title}"`, `Photos moved into "${fallback.title}".`);
    },
    [project, libraryScope.chapterId, selectedChapterId, commitProject, notify]
  );

  // Nested Section CRUD & Reorganization handlers
  const handleAddSectionToChapter = useCallback(
    (chapterId: string) => {
      if (!project) return;
      const ch = project.chapters.find((c) => c.id === chapterId);
      if (!ch) return;
      const existing = ch.sections ?? [];
      const newSec: ChapterSection = {
        id: createStableId('sec'),
        title: `Section ${existing.length + 1}`,
        description: '',
        assetIds: [],
        dividerStyle: 'inline',
        locked: false,
        collapsed: false,
        order: existing.length,
        parentSectionId: null,
        depth: 0,
      };
      const blankPage: AlbumPage = {
        id: createStableId('page'),
        chapterId,
        sectionId: newSec.id,
        kind: 'content',
        trimWidthMm: project.settings.trimWidthMm,
        trimHeightMm: project.settings.trimHeightMm,
        background: ch.backgroundOverride || project.settings.backgroundColor,
        elements: [],
        locked: false,
        layoutSeed: project.settings.layoutSeed,
        layoutCost: null,
        coverageRatio: 0,
        templateId: 'manual',
        isAutoGenerated: false,
      };
      let insertIdx = project.pages.length;
      for (let i = project.pages.length - 1; i >= 0; i--) {
        if (project.pages[i].chapterId === chapterId) {
          insertIdx = i + 1;
          break;
        }
      }
      commitProject((prev) => {
        const nextPages = [...prev.pages];
        nextPages.splice(insertIdx, 0, blankPage);
        return {
          ...prev,
          chapters: prev.chapters.map((c) =>
            c.id === chapterId ? { ...c, sections: [...(c.sections ?? []), newSec] } : c
          ),
          pages: nextPages,
        };
      });
      setActivePageIndex(insertIdx);
      setLibraryScope({ kind: 'section', chapterId, sectionId: newSec.id });
      notify('success', `Added section "${newSec.title}" to "${ch.title}"`);
    },
    [project, commitProject, notify]
  );

  const handleUpdateSection = useCallback(
    (chapterId: string, sectionId: string, patch: Partial<ChapterSection>) => {
      commitProject((prev) => {
        const nextChapters = prev.chapters.map((c) =>
          c.id === chapterId
            ? {
                ...c,
                sections: (c.sections ?? []).map((s) =>
                  s.id === sectionId ? { ...s, ...patch } : s
                ),
              }
            : c
        );
        const updatedChapter = nextChapters.find((c) => c.id === chapterId);
        const shouldSync =
          updatedChapter &&
          (patch.title !== undefined || patch.description !== undefined);
        return {
          ...prev,
          chapters: nextChapters,
          pages: shouldSync
            ? syncChapterTextIntoPages(prev.pages, updatedChapter, prev.settings, assetMap)
            : prev.pages,
        };
      }, false);
    },
    [commitProject, assetMap]
  );

  const handleAddPageToSection = useCallback(
    (chapterId: string, sectionId: string) => {
      if (!project) return;
      const ch = project.chapters.find((c) => c.id === chapterId);
      const sec = ch?.sections?.find((s) => s.id === sectionId);
      if (!ch || !sec) return;
      const newPage: AlbumPage = {
        id: createStableId('page'),
        chapterId,
        sectionId,
        kind: 'content',
        trimWidthMm: project.settings.trimWidthMm,
        trimHeightMm: project.settings.trimHeightMm,
        background: ch.backgroundOverride || project.settings.backgroundColor,
        elements: [],
        locked: false,
        layoutSeed: project.settings.layoutSeed,
        layoutCost: null,
        coverageRatio: 0,
        templateId: 'manual',
        isAutoGenerated: false,
      };
      let insertIdx = project.pages.length;
      for (let i = project.pages.length - 1; i >= 0; i--) {
        if (project.pages[i].chapterId === chapterId && project.pages[i].sectionId === sectionId) {
          insertIdx = i + 1;
          break;
        }
        if (project.pages[i].chapterId === chapterId && insertIdx === project.pages.length) {
          insertIdx = i + 1;
        }
      }
      commitProject((prev) => {
        const copy = [...prev.pages];
        copy.splice(insertIdx, 0, newPage);
        return { ...prev, pages: copy };
      });
      setActivePageIndex(insertIdx);
      setWorkspace('editor');
      if (viewMode === 'overview') setViewMode('spread');
      notify('success', `Added page to "${sec.title}"`, `Page ${insertIdx + 1}`);
    },
    [project, viewMode, commitProject, notify]
  );

  const handleMoveSection = useCallback(
    (chapterId: string, sectionId: string, dir: -1 | 1) => {
      if (!project) return;
      const ch = project.chapters.find((c) => c.id === chapterId);
      const secs = ch?.sections ?? [];
      const idx = secs.findIndex((s) => s.id === sectionId);
      const nextIdx = idx + dir;
      if (idx === -1 || nextIdx < 0 || nextIdx >= secs.length) return;
      const reordered = [...secs];
      const [moved] = reordered.splice(idx, 1);
      reordered.splice(nextIdx, 0, moved);
      const withOrder = reordered.map((s, i) => ({ ...s, order: i }));

      commitProject((prev) => {
        const nextChapters = prev.chapters.map((c) =>
          c.id === chapterId ? { ...c, sections: withOrder } : c
        );
        // Reorder pages belonging to this chapter's sections while keeping chapter dividers/direct pages first
        const secOrderMap = new Map(withOrder.map((s, i) => [s.id, i]));
        const nextPages = [...prev.pages];
        const chPageIndices: number[] = [];
        const chPages: AlbumPage[] = [];
        nextPages.forEach((p, i) => {
          if (p.chapterId === chapterId) {
            chPageIndices.push(i);
            chPages.push(p);
          }
        });
        chPages.sort((a, b) => {
          const oa = a.sectionId ? (secOrderMap.get(a.sectionId) ?? 999) + 1 : 0;
          const ob = b.sectionId ? (secOrderMap.get(b.sectionId) ?? 999) + 1 : 0;
          return oa - ob;
        });
        chPageIndices.forEach((pageIdx, i) => {
          nextPages[pageIdx] = chPages[i];
        });
        return { ...prev, chapters: nextChapters, pages: nextPages };
      });
      notify('info', `Reordered "${moved.title}"`, undefined, 1600);
    },
    [project, commitProject, notify]
  );

  const handleMergeSectionUp = useCallback(
    (chapterId: string, sectionId: string) => {
      if (!project) return;
      const ch = project.chapters.find((c) => c.id === chapterId);
      const secs = ch?.sections ?? [];
      const idx = secs.findIndex((s) => s.id === sectionId);
      if (idx <= 0) return;
      const target = secs[idx - 1];
      const src = secs[idx];
      const mergedAssetIds = Array.from(new Set([...target.assetIds, ...src.assetIds]));
      const nextSections = secs
        .filter((s) => s.id !== src.id)
        .map((s, i) => (s.id === target.id ? { ...s, assetIds: mergedAssetIds, order: i } : { ...s, order: i }));

      commitProject((prev) => ({
        ...prev,
        chapters: prev.chapters.map((c) =>
          c.id === chapterId ? { ...c, sections: nextSections } : c
        ),
        pages: prev.pages.map((p) =>
          p.chapterId === chapterId && p.sectionId === src.id ? { ...p, sectionId: target.id } : p
        ),
      }));
      if (libraryScope.sectionId === src.id) {
        setLibraryScope({ kind: 'section', chapterId, sectionId: target.id });
      }
      notify('success', `Merged "${src.title}" into "${target.title}"`);
    },
    [project, libraryScope.sectionId, commitProject, notify]
  );

  const handleDeleteSection = useCallback(
    (chapterId: string, sectionId: string) => {
      if (!project) return;
      const ch = project.chapters.find((c) => c.id === chapterId);
      const sec = ch?.sections?.find((s) => s.id === sectionId);
      if (!ch || !sec) return;

      commitProject((prev) => ({
        ...prev,
        chapters: prev.chapters.map((c) =>
          c.id === chapterId
            ? {
                ...c,
                assetIds: Array.from(new Set([...c.assetIds, ...sec.assetIds])),
                sections: (c.sections ?? [])
                  .filter((s) => s.id !== sectionId)
                  .map((s, i) => ({
                    ...s,
                    parentSectionId: s.parentSectionId === sectionId ? null : s.parentSectionId,
                    order: i,
                  })),
              }
            : c
        ),
        pages: prev.pages.map((p) =>
          p.chapterId === chapterId && p.sectionId === sectionId ? { ...p, sectionId: null } : p
        ),
      }));
      if (libraryScope.sectionId === sectionId) {
        setLibraryScope({ kind: 'chapter', chapterId });
      }
      notify('info', `Removed section "${sec.title}"`, `Photos kept inside "${ch.title}".`);
    },
    [project, libraryScope.sectionId, commitProject, notify]
  );

  const handleMoveSectionToChapter = useCallback(
    (fromChapterId: string, sectionId: string, toChapterId: string) => {
      if (!project || fromChapterId === toChapterId) return;
      const fromCh = project.chapters.find((c) => c.id === fromChapterId);
      const toCh = project.chapters.find((c) => c.id === toChapterId);
      const sec = fromCh?.sections?.find((s) => s.id === sectionId);
      if (!fromCh || !toCh || !sec) return;

      commitProject((prev) => ({
        ...prev,
        chapters: prev.chapters.map((c) => {
          if (c.id === fromChapterId) {
            const remSections = (c.sections ?? []).filter((s) => s.id !== sectionId);
            const stillInFrom = new Set<string>();
            for (const s of remSections) s.assetIds.forEach((id) => stillInFrom.add(id));
            return {
              ...c,
              sections: remSections.map((s, i) => ({ ...s, order: i })),
              assetIds: c.assetIds.filter((id) => !sec.assetIds.includes(id) || stillInFrom.has(id)),
            };
          }
          if (c.id === toChapterId) {
            const nextSecs = [
              ...(c.sections ?? []),
              { ...sec, parentSectionId: null, depth: 0, order: (c.sections ?? []).length },
            ];
            return {
              ...c,
              sections: nextSecs,
              assetIds: Array.from(new Set([...c.assetIds, ...sec.assetIds])),
            };
          }
          return c;
        }),
        pages: prev.pages.map((p) =>
          p.chapterId === fromChapterId && p.sectionId === sectionId
            ? { ...p, chapterId: toChapterId }
            : p
        ),
      }));
      if (libraryScope.sectionId === sectionId) {
        setLibraryScope({ kind: 'section', chapterId: toChapterId, sectionId });
      }
      notify('success', `Moved "${sec.title}" to "${toCh.title}"`);
    },
    [project, libraryScope.sectionId, commitProject, notify]
  );

  // Move or reuse photo asset IDs across chapters & sections WITHOUT duplicating underlying files
  const handleAssignAssetsToScope = useCallback(
    (
      ids: string[],
      targetChapterId: string,
      targetSectionId: string | null,
      mode: 'move' | 'reuse'
    ) => {
      if (!project || ids.length === 0) return;
      const targetCh = project.chapters.find((c) => c.id === targetChapterId);
      if (!targetCh) return;
      const targetSec = targetSectionId
        ? targetCh.sections?.find((s) => s.id === targetSectionId) ?? null
        : null;
      const idSet = new Set(ids);

      commitProject((prev) => ({
        ...prev,
        chapters: prev.chapters.map((c) => {
          let nextAssetIds = [...c.assetIds];
          let nextSections = c.sections ? c.sections.map((s) => ({ ...s, assetIds: [...s.assetIds] })) : undefined;

          if (mode === 'move') {
            nextAssetIds = nextAssetIds.filter((id) => !idSet.has(id));
            if (nextSections) {
              nextSections = nextSections.map((s) => ({
                ...s,
                assetIds: s.assetIds.filter((id) => !idSet.has(id)),
              }));
            }
          }

          if (c.id === targetChapterId) {
            nextAssetIds = Array.from(new Set([...nextAssetIds, ...ids]));
            if (targetSectionId && nextSections) {
              nextSections = nextSections.map((s) =>
                s.id === targetSectionId
                  ? { ...s, assetIds: Array.from(new Set([...s.assetIds, ...ids])) }
                  : s
              );
            }
          }
          return { ...c, assetIds: nextAssetIds, sections: nextSections };
        }),
      }));

      setSelectedAssetIds(new Set());
      const destLabel = targetSec ? `${targetCh.title} › ${targetSec.title}` : targetCh.title;
      notify(
        'success',
        mode === 'move'
          ? `Moved ${ids.length} photo(s) to ${destLabel}`
          : `Reused ${ids.length} photo(s) in ${destLabel}`,
        'No underlying image files were duplicated.'
      );
    },
    [project, commitProject, notify]
  );

  // Cut, Copy, and Paste photos (and canvas elements)
  const handleCutAssets = useCallback(
    (ids: string[]) => {
      if (!project || ids.length === 0) return;
      const sourceChapterId =
        workspace === 'library'
          ? libraryScope.chapterId ?? null
          : selectedChapterId ?? project.pages[activePageIndex]?.chapterId ?? project.chapters[0]?.id ?? null;
      const sourceSectionId =
        workspace === 'library' && libraryScope.kind === 'section'
          ? libraryScope.sectionId ?? null
          : selectedSectionId;
      setClipboard({
        kind: 'assets',
        mode: 'cut',
        assetIds: Array.from(new Set(ids)),
        sourceChapterId,
        sourceSectionId,
      });
      notify(
        'info',
        `Cut ${ids.length} photo${ids.length === 1 ? '' : 's'}`,
        'Select a chapter, section, or page and press Ctrl+V or Paste.'
      );
    },
    [project, workspace, libraryScope, selectedChapterId, selectedSectionId, activePageIndex, notify]
  );

  const handleCopyAssets = useCallback(
    (ids: string[]) => {
      if (!project || ids.length === 0) return;
      const sourceChapterId =
        workspace === 'library'
          ? libraryScope.chapterId ?? null
          : selectedChapterId ?? project.pages[activePageIndex]?.chapterId ?? project.chapters[0]?.id ?? null;
      const sourceSectionId =
        workspace === 'library' && libraryScope.kind === 'section'
          ? libraryScope.sectionId ?? null
          : selectedSectionId;
      setClipboard({
        kind: 'assets',
        mode: 'copy',
        assetIds: Array.from(new Set(ids)),
        sourceChapterId,
        sourceSectionId,
      });
      notify(
        'info',
        `Copied ${ids.length} photo${ids.length === 1 ? '' : 's'}`,
        'Select a chapter, section, or page and press Ctrl+V or Paste.'
      );
    },
    [project, workspace, libraryScope, selectedChapterId, selectedSectionId, activePageIndex, notify]
  );

  const handlePasteAssets = useCallback(() => {
    if (!project || !clipboard) return;

    if (clipboard.kind === 'element') {
      const targetPage = project.pages[activePageIndex];
      if (!targetPage || targetPage.locked) {
        notify('warning', 'Cannot paste element', targetPage?.locked ? 'Unlock the page first.' : 'No active page.');
        return;
      }
      const pastedEl: PageElement = {
        ...clipboard.element,
        id: createStableId('el'),
        xMm: Math.min(targetPage.trimWidthMm - clipboard.element.widthMm, clipboard.element.xMm + 6),
        yMm: Math.min(targetPage.trimHeightMm - clipboard.element.heightMm, clipboard.element.yMm + 6),
        locked: false,
      };
      commitProject((prev) => ({
        ...prev,
        pages: prev.pages.map((p) => {
          if (p.id === targetPage.id) return { ...p, elements: [...p.elements, pastedEl] };
          if (clipboard.mode === 'cut' && p.id === clipboard.sourcePageId) {
            return { ...p, elements: p.elements.filter((el) => el.id !== clipboard.element.id) };
          }
          return p;
        }),
      }));
      setSelectedElementId(pastedEl.id);
      if (clipboard.mode === 'cut') setClipboard(null);
      notify('success', clipboard.mode === 'cut' ? 'Moved element to page' : 'Pasted element');
      return;
    }

    const ids = clipboard.assetIds;
    if (ids.length === 0) return;
    const idSet = new Set(ids);

    const targetChapterId =
      (workspace === 'library' && libraryScope.chapterId ? libraryScope.chapterId : null) ??
      selectedChapterId ??
      project.pages[activePageIndex]?.chapterId ??
      project.chapters[0]?.id;
    if (!targetChapterId) return;
    const targetCh = project.chapters.find((c) => c.id === targetChapterId);
    if (!targetCh) return;
    const targetSecId =
      workspace === 'library' && libraryScope.kind === 'section'
        ? libraryScope.sectionId ?? null
        : selectedSectionId;
    const targetSec = targetSecId ? targetCh.sections?.find((s) => s.id === targetSecId) ?? null : null;

    commitProject((prev) => ({
      ...prev,
      chapters: prev.chapters.map((c) => {
        let nextAssetIds = [...c.assetIds];
        let nextSections = c.sections ? c.sections.map((s) => ({ ...s, assetIds: [...s.assetIds] })) : undefined;

        if (clipboard.mode === 'cut') {
          const isFromThisChapter = !clipboard.sourceChapterId || clipboard.sourceChapterId === c.id;
          if (isFromThisChapter && (!clipboard.sourceSectionId || c.id !== targetChapterId || clipboard.sourceSectionId !== targetSecId)) {
            if (clipboard.sourceSectionId && nextSections) {
              nextSections = nextSections.map((s) =>
                s.id === clipboard.sourceSectionId
                  ? { ...s, assetIds: s.assetIds.filter((id) => !idSet.has(id)) }
                  : s
              );
              if (c.id !== targetChapterId) {
                nextAssetIds = nextAssetIds.filter((id) => !idSet.has(id));
              }
            } else if (c.id !== targetChapterId || targetSecId) {
              nextAssetIds = nextAssetIds.filter((id) => !idSet.has(id));
              if (nextSections && c.id !== targetChapterId) {
                nextSections = nextSections.map((s) => ({
                  ...s,
                  assetIds: s.assetIds.filter((id) => !idSet.has(id)),
                }));
              }
            }
          }
        }

        if (c.id === targetChapterId) {
          nextAssetIds = Array.from(new Set([...nextAssetIds, ...ids]));
          if (targetSecId && nextSections) {
            nextSections = nextSections.map((s) =>
              s.id === targetSecId ? { ...s, assetIds: Array.from(new Set([...s.assetIds, ...ids])) } : s
            );
          }
        }
        return { ...c, assetIds: nextAssetIds, sections: nextSections };
      }),
    }));

    if (clipboard.mode === 'cut') setClipboard(null);
    const destLabel = targetSec ? `${targetCh.title} › ${targetSec.title}` : targetCh.title;
    notify(
      'success',
      clipboard.mode === 'cut'
        ? `Moved ${ids.length} photo${ids.length === 1 ? '' : 's'} to ${destLabel}`
        : `Pasted ${ids.length} photo${ids.length === 1 ? '' : 's'} into ${destLabel}`
    );
  }, [project, clipboard, workspace, libraryScope, selectedChapterId, selectedSectionId, activePageIndex, commitProject, notify]);

  const handleCommitInlineRename = useCallback(() => {
    if (!renamingTarget) return;
    const trimmed = renamingTarget.draft.trim();
    if (trimmed) {
      if (renamingTarget.kind === 'chapter') {
        handleUpdateChapter(renamingTarget.chapterId, { title: trimmed });
        notify('success', `Renamed chapter to "${trimmed}"`, undefined, 1600);
      } else if (renamingTarget.sectionId) {
        handleUpdateSection(renamingTarget.chapterId, renamingTarget.sectionId, { title: trimmed });
        notify('success', `Renamed section to "${trimmed}"`, undefined, 1600);
      }
    }
    setRenamingTarget(null);
  }, [renamingTarget, handleUpdateChapter, handleUpdateSection, notify]);

  const handleRegenerateChapter = useCallback(
    (chapterId: string) => {
      if (!project) return;
      const ch = project.chapters.find((c) => c.id === chapterId);
      if (!ch || ch.locked) {
        notify('warning', 'Chapter is locked');
        return;
      }
      const nextPages = regenerateSingleChapter(
        ch,
        project.pages,
        assetMap,
        project.settings,
        project.settings.layoutSeed + Math.floor(Math.random() * 5000 + 1)
      );
      commitProject((prev) => ({ ...prev, pages: nextPages }));
      notify('success', `Auto-adjusted chapter "${ch.title}"`);
    },
    [project, assetMap, commitProject, notify]
  );

  const handleAutoAdjustPages = useCallback(
    (pageIds: string[], scopeLabel: string) => {
      if (!project || pageIds.length === 0) return;
      const idSet = new Set(pageIds);
      let adjustedCount = 0;
      let skippedLocked = 0;
      commitProject((prev) => {
        const nextPages = prev.pages.map((p, idx) => {
          if (!idSet.has(p.id) || p.kind !== 'content') return p;
          if (p.locked) {
            skippedLocked++;
            return p;
          }
          const ch = prev.chapters.find((c) => c.id === p.chapterId) ?? null;
          adjustedCount++;
          return regenerateSinglePage(
            p,
            ch,
            idx + 1,
            assetMap,
            prev.settings,
            p.layoutSeed + 101
          );
        });
        return { ...prev, pages: nextPages };
      }, true);
      if (adjustedCount > 0) {
        notify(
          'success',
          `Auto-adjusted ${adjustedCount} ${scopeLabel}${adjustedCount === 1 ? '' : 's'}`,
          skippedLocked > 0 ? `Skipped ${skippedLocked} locked page(s)` : undefined,
          2600
        );
      } else {
        notify('warning', 'No unlocked content pages to adjust');
      }
    },
    [project, assetMap, commitProject, notify]
  );

  const handleSelectPageItem = useCallback(
    (idx: number, page: AlbumPage, e: React.MouseEvent, switchToSpread = false) => {
      if (e.shiftKey && lastSelectedPageIdxRef.current !== null && project) {
        const start = Math.min(lastSelectedPageIdxRef.current, idx);
        const end = Math.max(lastSelectedPageIdxRef.current, idx);
        setSelectedPageIds((prev) => {
          const next = new Set(prev);
          for (let i = start; i <= end; i++) {
            const p = project.pages[i];
            if (p) next.add(p.id);
          }
          return next;
        });
      } else if (e.ctrlKey || e.metaKey) {
        setSelectedPageIds((prev) => {
          const next = new Set(prev);
          if (next.has(page.id)) {
            next.delete(page.id);
          } else {
            next.add(page.id);
          }
          return next;
        });
      } else {
        setSelectedPageIds(new Set());
        if (switchToSpread) setViewMode('spread');
      }
      lastSelectedPageIdxRef.current = idx;
      setActivePageIndex(idx);
      setSelectedChapterId(page.chapterId ?? null);
      setSelectedSectionId(page.sectionId ?? null);
      setSelectedElementId(null);
    },
    [project]
  );

  const handleAutoAdjustScope = useCallback(
    (scope: 'page' | 'selected' | 'chapter' | 'section' | 'album' | 'rebuild') => {
      if (!project) return;
      const curPage = project.pages[activePageIndex] ?? null;
      if (scope === 'page') {
        if (curPage) handleRegeneratePage(curPage.id);
        return;
      }
      if (scope === 'selected') {
        const ids = Array.from(selectedPageIds);
        if (ids.length === 0) {
          notify('info', 'Select pages first', 'Ctrl+Click or Shift+Click pages in the rail or Overview.');
          return;
        }
        handleAutoAdjustPages(ids, 'selected page');
        return;
      }
      if (scope === 'section') {
        if (!curPage?.sectionId) return;
        const secIds = project.pages
          .filter((p) => p.chapterId === curPage.chapterId && p.sectionId === curPage.sectionId && p.kind === 'content')
          .map((p) => p.id);
        handleAutoAdjustPages(secIds, 'section page');
        return;
      }
      if (scope === 'chapter') {
        const chId = curPage?.chapterId ?? selectedChapterId;
        if (chId) handleRegenerateChapter(chId);
        return;
      }
      if (scope === 'album') {
        runLayoutSolver(project, assets, true);
        return;
      }
      if (scope === 'rebuild') {
        runLayoutSolver(project, assets, false);
      }
    },
    [
      project,
      activePageIndex,
      selectedPageIds,
      selectedChapterId,
      assets,
      handleRegeneratePage,
      handleRegenerateChapter,
      handleAutoAdjustPages,
      runLayoutSolver,
      notify,
    ]
  );

  // Settings & Cover (with real-time live updates)
  const handleLiveSettingsChange = useCallback((nextSettings: AlbumSettings) => {
    setProject((prev) => {
      if (!prev) return prev;
      const nextCover: CoverConfig = {
        ...prev.cover,
        frontPage: prev.cover.frontPage
          ? scalePageElementsToTrim(prev.cover.frontPage, nextSettings.trimWidthMm, nextSettings.trimHeightMm)
          : prev.cover.frontPage,
        backPage: prev.cover.backPage
          ? scalePageElementsToTrim(prev.cover.backPage, nextSettings.trimWidthMm, nextSettings.trimHeightMm)
          : prev.cover.backPage,
      };
      return {
        ...prev,
        settings: nextSettings,
        cover: nextCover,
        pages: prev.pages.map((p) => {
          const ch = prev.chapters.find((c) => c.id === p.chapterId) ?? null;
          return reapplyThemeToPage(p, ch, prev.settings, nextSettings);
        }),
      };
    });
  }, []);

  const handleApplySettings = useCallback(
    (nextSettings: AlbumSettings, rebuildLayout: boolean) => {
      if (!project) return;
      const nextCover: CoverConfig = {
        ...project.cover,
        frontPage: project.cover.frontPage
          ? scalePageElementsToTrim(project.cover.frontPage, nextSettings.trimWidthMm, nextSettings.trimHeightMm)
          : project.cover.frontPage,
        backPage: project.cover.backPage
          ? scalePageElementsToTrim(project.cover.backPage, nextSettings.trimWidthMm, nextSettings.trimHeightMm)
          : project.cover.backPage,
      };
      const updatedProj: AlbumProject = {
        ...project,
        settings: nextSettings,
        cover: nextCover,
        pages: project.pages.map((p) => {
          const ch = project.chapters.find((c) => c.id === p.chapterId) ?? null;
          return reapplyThemeToPage(p, ch, project.settings, nextSettings);
        }),
      };
      commitProject(() => updatedProj);
      setShowSettings(false);
      if (rebuildLayout && assets.length > 0) {
        runLayoutSolver(updatedProj, assets, false);
        notify('info', 'Rebuilding album layout', 'Keeping chapters, captions, and custom notes intact.');
      } else {
        notify('success', 'Updated album style', 'Individual page overrides were preserved.');
      }
    },
    [project, assets, commitProject, runLayoutSolver, notify]
  );

  const handleUpdateCover = useCallback(
    (patch: Partial<CoverConfig>, commit = true) => {
      commitProject((prev) => ({
        ...prev,
        cover: { ...prev.cover, ...patch },
        name: patch.title !== undefined && patch.title.trim() ? patch.title : prev.name,
      }), commit);
    },
    [commitProject]
  );

  const applyFrameStyleToPhotoElement = useCallback(
    (el: PageElement, style: PageElement['style']): PageElement => {
      const frameStyle: PageElement['style'] = {
        borderColor: style.borderColor,
        borderWidthMm: style.borderWidthMm,
        borderRadiusMm: style.borderRadiusMm,
        borderStyle: style.borderStyle,
        framePreset: style.framePreset,
        framePaddingMm: style.framePaddingMm,
        frameBackgroundColor: style.frameBackgroundColor,
        cornerOrnament: style.cornerOrnament,
        shadow: style.shadow,
        tapeColor: style.tapeColor,
        scallopedBorder: style.scallopedBorder,
      };
      const hasSnugFrame = Boolean(
        style.framePreset &&
          style.framePreset !== 'none' &&
          ((style.framePaddingMm ?? 0) > 0 ||
            (style.borderWidthMm ?? 0) > 0 ||
            style.scallopedBorder ||
            style.tapeColor)
      );
      if (hasSnugFrame && el.fitMode === 'contain' && el.assetId) {
        const asset = assetMap.get(el.assetId);
        if (asset) {
          const capReserve = el.showCaption ? el.captionHeightMm ?? 8 : 0;
          const fitted = snugBoxToImageAspect(
            {
              xMm: el.xMm,
              yMm: el.yMm,
              widthMm: el.widthMm,
              heightMm: Math.max(8, el.heightMm - capReserve),
            },
            asset.aspectRatio,
            style.framePaddingMm ?? 0
          );
          return {
            ...el,
            xMm: fitted.xMm,
            yMm: fitted.yMm,
            widthMm: fitted.widthMm,
            heightMm: Number((fitted.heightMm + capReserve).toFixed(3)),
            style: { ...el.style, ...frameStyle },
          };
        }
      }
      return { ...el, style: { ...el.style, ...frameStyle } };
    },
    [assetMap]
  );

  const handleApplyFrameToPage = useCallback(
    (pageId: string, style: PageElement['style']) => {
      commitProject((prev) => ({
        ...prev,
        pages: prev.pages.map((p) =>
          p.id === pageId
            ? {
                ...p,
                elements: p.elements.map((el) =>
                  el.type === 'photo' ? applyFrameStyleToPhotoElement(el, style) : el
                ),
              }
            : p
        ),
      }));
      notify('success', 'Photo frame applied to all photos on page');
    },
    [commitProject, applyFrameStyleToPhotoElement, notify]
  );

  const handleApplyFrameToAllPhotos = useCallback(
    (style: PageElement['style']) => {
      commitProject((prev) => ({
        ...prev,
        settings: { ...prev.settings, defaultPhotoFrame: style.framePreset ?? 'none' },
        pages: prev.pages.map((p) => ({
          ...p,
          elements: p.elements.map((el) =>
            el.type === 'photo' ? applyFrameStyleToPhotoElement(el, style) : el
          ),
        })),
      }));
      notify('success', 'Photo frame applied across entire album');
    },
    [commitProject, applyFrameStyleToPhotoElement, notify]
  );

  const handleApplyPageFrameToAll = useCallback(
    (frame: PageFrameConfig | null) => {
      commitProject((prev) => ({
        ...prev,
        settings: { ...prev.settings, pageFrame: frame },
        pages: prev.pages.map((p) => (p.locked ? p : { ...p, frame })),
      }));
      notify('success', frame ? 'Page border frame applied to all pages' : 'Page border frames cleared');
    },
    [commitProject, notify]
  );

  const handleTogglePageFullBleed = useCallback(
    (pageId: string, fullBleed: boolean, gapMm?: number) => {
      if (!project) return;
      const idx = project.pages.findIndex((p) => p.id === pageId);
      if (idx === -1) return;
      const page = project.pages[idx];
      if (page.locked) {
        notify('warning', 'Page is locked', 'Unlock the page to change layout mode.');
        return;
      }
      const ch = project.chapters.find((c) => c.id === page.chapterId) ?? null;
      const effectiveSettings = gapMm !== undefined ? { ...project.settings, photoGapMm: gapMm } : project.settings;
      const updatedPage: AlbumPage = { ...page, fullBleed };
      const rebuilt = regenerateSinglePage(
        updatedPage,
        ch,
        idx + 1,
        assetMap,
        { ...effectiveSettings, layoutDensity: fullBleed ? 'full-bleed' : effectiveSettings.layoutDensity === 'full-bleed' ? 'balanced' : effectiveSettings.layoutDensity },
        page.layoutSeed + 17,
        fullBleed ? 'auto' : page.templateId ?? 'auto'
      );
      commitProject((prev) => ({
        ...prev,
        settings: gapMm !== undefined ? { ...prev.settings, photoGapMm: gapMm } : prev.settings,
        pages: prev.pages.map((p) => (p.id === pageId ? { ...rebuilt, fullBleed } : p)),
      }));
      notify('success', fullBleed ? 'Full-bleed mode enabled on page' : 'Standard margin layout restored');
    },
    [project, assetMap, commitProject, notify]
  );

  const gatherChapterDividerAssets = useCallback(
    (proj: AlbumProject, chapter: Chapter, currentPage: AlbumPage): PhotoAsset[] => {
      const collected: PhotoAsset[] = [];
      const seen = new Set<string>();
      const pushAsset = (id: string | null | undefined) => {
        if (!id || seen.has(id)) return;
        const a = assetMap.get(id);
        if (a) {
          seen.add(id);
          collected.push(a);
        }
      };
      for (const el of currentPage.elements) {
        if (el.type === 'photo') pushAsset(el.assetId);
      }
      for (const p of proj.pages) {
        if (p.chapterId === chapter.id && p.kind === 'content') {
          for (const el of p.elements) {
            if (el.type === 'photo') pushAsset(el.assetId);
            if (collected.length >= 6) return collected;
          }
        }
      }
      for (const id of chapter.assetIds) {
        pushAsset(id);
        if (collected.length >= 6) break;
      }
      return collected;
    },
    [assetMap]
  );

  const handleApplyDividerTemplate = useCallback(
    (pageId: string, templateId: DividerTemplateId) => {
      if (!project) return;
      const page = project.pages.find((p) => p.id === pageId);
      if (!page || page.kind !== 'divider' || !page.chapterId) return;
      if (page.locked) {
        notify('warning', 'Page is locked', 'Unlock the page to change its template.');
        return;
      }
      const ch = project.chapters.find((c) => c.id === page.chapterId);
      if (!ch) return;
      const chapterAssets = gatherChapterDividerAssets(project, ch, page);
      const updatedChapter: Chapter = { ...ch, dividerTemplateId: templateId };
      const rebuilt = rebuildDividerPageWithTemplate(
        page,
        updatedChapter,
        chapterAssets,
        project.settings,
        templateId,
        true
      );
      commitProject((prev) => ({
        ...prev,
        chapters: prev.chapters.map((c) => (c.id === ch.id ? { ...c, dividerTemplateId: templateId } : c)),
        pages: prev.pages.map((p) => (p.id === pageId ? rebuilt : p)),
      }));
      const label = DIVIDER_TEMPLATES.find((t) => t.id === templateId)?.label ?? templateId;
      notify('success', `Chapter title set to "${label}"`);
    },
    [project, gatherChapterDividerAssets, commitProject, notify]
  );

  const handleApplyDividerTemplateToAll = useCallback(
    (templateId: DividerTemplateId) => {
      if (!project) return;
      const curPage = project.pages[activePageIndex];
      const curShowRule =
        curPage?.kind === 'divider'
          ? curPage.showDividerRule ?? project.settings.defaultShowDividerRule ?? true
          : project.settings.defaultShowDividerRule ?? true;
      let count = 0;
      commitProject((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          defaultDividerTemplateId: templateId,
          defaultShowDividerRule: curShowRule,
        },
        chapters: prev.chapters.map((c) => ({
          ...c,
          dividerTemplateId: templateId,
          showDividerRule: curShowRule,
        })),
        pages: prev.pages.map((p) => {
          if (p.kind !== 'divider' || p.sectionId || !p.chapterId || p.locked) return p;
          const ch = prev.chapters.find((c) => c.id === p.chapterId);
          if (!ch) return p;
          const chapterAssets = gatherChapterDividerAssets(prev, ch, p);
          count++;
          return rebuildDividerPageWithTemplate(
            p,
            { ...ch, dividerTemplateId: templateId, showDividerRule: curShowRule },
            chapterAssets,
            prev.settings,
            templateId,
            false,
            curShowRule
          );
        }),
      }));
      const label = DIVIDER_TEMPLATES.find((t) => t.id === templateId)?.label ?? templateId;
      notify('success', `Applied "${label}" to ${count} chapter title page${count === 1 ? '' : 's'}`);
    },
    [project, activePageIndex, gatherChapterDividerAssets, commitProject, notify]
  );

  const handleToggleDividerRule = useCallback(
    (pageId: string, showRule: boolean) => {
      if (!project) return;
      const page = project.pages.find((p) => p.id === pageId);
      if (!page || page.kind !== 'divider' || !page.chapterId || page.locked) return;
      const ch = project.chapters.find((c) => c.id === page.chapterId);
      if (!ch) return;
      const chapterAssets = gatherChapterDividerAssets(project, ch, page);
      const tplId = (page.dividerTemplateId ?? ch.dividerTemplateId ?? project.settings.defaultDividerTemplateId ?? 'minimal') as DividerTemplateId;
      const rebuilt = rebuildDividerPageWithTemplate(
        page,
        { ...ch, showDividerRule: showRule },
        chapterAssets,
        project.settings,
        tplId,
        true,
        showRule
      );
      commitProject((prev) => ({
        ...prev,
        chapters: prev.chapters.map((c) => (c.id === ch.id ? { ...c, showDividerRule: showRule } : c)),
        pages: prev.pages.map((p) => (p.id === pageId ? rebuilt : p)),
      }));
      notify('info', showRule ? 'Divider line shown' : 'Divider line removed');
    },
    [project, gatherChapterDividerAssets, commitProject, notify]
  );

  const handleUpdatePageTextBand = useCallback(
    (pageId: string, textBand: PageTextBandConfig) => {
      if (!project) return;
      const idx = project.pages.findIndex((p) => p.id === pageId);
      if (idx === -1) return;
      const page = project.pages[idx];
      if (page.locked || page.kind !== 'content') return;
      const ch = project.chapters.find((c) => c.id === page.chapterId) ?? null;
      const updatedPage: AlbumPage = { ...page, textBand };
      const rebuilt = regenerateSinglePage(
        updatedPage,
        ch,
        idx + 1,
        assetMap,
        project.settings,
        page.layoutSeed,
        page.templateId ?? 'auto'
      );
      const nextPage: AlbumPage = { ...rebuilt, textBand };
      commitProject(
        (prev) => ({
          ...prev,
          pages: prev.pages.map((p) => (p.id === pageId ? nextPage : p)),
        }),
        false
      );
    },
    [project, assetMap, commitProject]
  );

  const handleMixVarietyLayouts = useCallback(
    (scope: 'album' | 'chapter', poolId: VarietyStylePoolId) => {
      if (!project) return;
      const curChapterId = project.pages[activePageIndex]?.chapterId ?? null;
      const curChapter = curChapterId ? project.chapters.find((c) => c.id === curChapterId) ?? null : null;
      const chapterFilter = scope === 'chapter' ? curChapter?.id ?? null : null;
      if (scope === 'chapter' && (!chapterFilter || curChapter?.locked)) {
        notify('warning', 'Chapter unavailable', 'Select an unlocked chapter to mix its layouts.');
        return;
      }
      const seed = Date.now() % 1000000;
      const result = applyVarietyLayoutsToAlbum(
        project.pages,
        project.chapters,
        assetMap,
        project.settings,
        poolId,
        seed,
        chapterFilter
      );
      if (result.updatedCount === 0) {
        notify('info', 'No unlocked content pages to update');
        return;
      }
      commitProject((prev) => ({
        ...prev,
        pages: result.pages,
      }));
      const poolLabel = VARIETY_STYLE_POOLS[poolId].label;
      notify(
        'success',
        `Mixed ${result.updatedCount} page${result.updatedCount === 1 ? '' : 's'} with ${poolLabel}`
      );
    },
    [project, activePageIndex, assetMap, commitProject, notify]
  );

  const handleUpdateFullBleedBorder = useCallback(
    (gapMm: number, outerBorder: boolean, color: string) => {
      if (!project) return;
      const nextSettings: AlbumSettings = {
        ...project.settings,
        photoGapMm: gapMm,
        fullBleedOuterBorder: outerBorder,
        fullBleedBorderColor: color,
      };
      commitProject((prev) => ({
        ...prev,
        settings: nextSettings,
        pages: prev.pages.map((p, idx) => {
          if (!p.fullBleed || p.locked || p.kind !== 'content') return p;
          const ch = prev.chapters.find((c) => c.id === p.chapterId) ?? null;
          const rebuilt = regenerateSinglePage(p, ch, idx + 1, assetMap, nextSettings, p.layoutSeed, 'auto');
          return { ...rebuilt, fullBleed: true, background: color || prev.settings.backgroundColor };
        }),
      }), false);
    },
    [project, assetMap, commitProject]
  );

  const handleToggleAlbumFullBleed = useCallback(() => {
    if (!project) return;
    const enabling = project.settings.layoutDensity !== 'full-bleed';
    const nextSettings: AlbumSettings = {
      ...project.settings,
      layoutDensity: enabling ? 'full-bleed' : 'balanced',
      photoGapMm: enabling ? 0 : 4,
    };
    const updatedProj: AlbumProject = {
      ...project,
      settings: nextSettings,
    };
    commitProject(() => updatedProj);
    if (assets.length > 0) {
      runLayoutSolver(updatedProj, assets, false);
    }
    notify(
      'success',
      enabling ? 'Full-bleed mode enabled across album' : 'Balanced margin layout restored',
      enabling ? 'Zero whitespace — adjust border gap in Inspector or Layout settings.' : undefined
    );
  }, [project, assets, commitProject, runLayoutSolver, notify]);

  // Return to Dashboard Home (flushes autosave first)
  const handleReturnHome = useCallback(async () => {
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (project) {
      try {
        await saveProject(project);
      } catch {
        // Non-fatal
      }
    }
    setProjectSummaries(await listProjectSummaries());
    setSelectedElementId(null);
    setSelectedAssetIds(new Set());
    setScreen('dashboard');
  }, [project]);

  // Project Manager & Wizard operations
  const handleCreateProject = useCallback(
    async (name: string) => {
      const p = createEmptyProject(name);
      await saveProject(p);
      setProject(p);
      setAssets([]);
      setPast([]);
      setFuture([]);
      setActivePageIndex(0);
      setSelectedChapterId(p.chapters[0]?.id ?? null);
      setSelectedSectionId(null);
      setWorkspace('editor');
      setScreen('project');
      localStorage.setItem(LAST_PROJECT_KEY, p.id);
      setProjectSummaries(await listProjectSummaries());
      setShowProjects(false);
      notify('success', `Created album "${name}"`);
    },
    [notify]
  );

  const handleCreateFromWizard = useCallback(
    async (result: NewProjectWizardResult) => {
      const now = Date.now();
      const chapters: Chapter[] = (result.initialSections.length > 0
        ? result.initialSections
        : [{ title: 'Chapter 1', targetImageCount: null, targetPageCount: null, dividerStyle: 'divider-page' as const }]
      ).map((s) => ({
        id: createStableId('ch'),
        title: s.title.trim() || 'Untitled chapter',
        description: '',
        dateLabel: '',
        location: '',
        assetIds: [],
        dividerStyle: s.dividerStyle,
        dividerTemplateId: result.settings.defaultDividerTemplateId ?? 'minimal',
        showDividerRule: result.settings.defaultShowDividerRule ?? true,
        locked: false,
        collapsed: false,
        targetImageCount: s.targetImageCount,
        targetPageCount: s.targetPageCount,
      }));

      const initialPages: AlbumPage[] = [];
      for (const ch of chapters) {
        if (ch.dividerStyle === 'divider-page') {
          initialPages.push(buildDividerPage(ch, result.settings));
        }
      }

      const baseCover = createDefaultCover(result.name);
      const newProj: AlbumProject = {
        schemaVersion: SCHEMA_VERSION,
        id: createStableId('proj'),
        revisionId: 1,
        name: result.name,
        createdAt: now,
        updatedAt: now,
        settings: result.settings,
        cover: {
          ...baseCover,
          ...result.cover,
          title: result.cover.title ?? result.name,
          subtitle: result.cover.subtitle ?? result.subtitle,
          author: result.cover.author ?? result.author,
        },
        chapters,
        pages: initialPages,
        assetIds: [],
      };

      try {
        await saveProject(newProj);
      } catch (err) {
        notify(
          'error',
          'Could not save new album',
          err instanceof Error ? err.message : 'Browser storage rejected the project.'
        );
        return;
      }
      setProject(newProj);
      setAssets([]);
      setPast([]);
      setFuture([]);
      setActivePageIndex(0);
      setSelectedElementId(null);
      setSelectedAssetIds(new Set());
      setSelectedChapterId(newProj.chapters[0]?.id ?? null);
      setSelectedSectionId(null);
      setLibraryScope({ kind: 'chapter', chapterId: newProj.chapters[0]?.id });
      setShowWizard(false);
      setShowProjects(false);
      try {
        localStorage.setItem(LAST_PROJECT_KEY, newProj.id);
      } catch {
        // Non-fatal
      }
      try {
        setProjectSummaries(await listProjectSummaries());
      } catch {
        // Non-fatal
      }
      setScreen('project');
      setWorkspace('editor');

      if (result.importMode === 'files' && result.importedFiles.length > 0) {
        if (activeImportRef.current) {
          activeImportRef.current.cancel();
          activeImportRef.current = null;
        }
        // Adopt the session already analyzing in the background from the creation modal!
        const session =
          result.prewarmedSession ??
          startIncrementalImport({ kind: 'files', files: result.importedFiles });
        activeImportRef.current = session;
        setIsImporting(session.getSnapshot().active);
        setImportSnapshot(session.getSnapshot());
        setImportProgress(session.getSnapshot().label || 'Preparing imported photos...');

        session.setCallbacks({
          onProgress: (snap) => {
            setImportSnapshot(snap);
            setImportProgress(snap.label);
          },
          onMetadataBatch: (batch) => {
            setAssets((prev) => {
              const seen = new Set(prev.map((a) => a.id));
              const fresh = batch.filter((a) => !seen.has(a.id));
              return fresh.length > 0 ? [...prev, ...fresh] : prev;
            });
          },
          onAssetsPatched: (patched) => patchAssetsInState(patched),
        });

        try {
          const metaAssets = await session.metadataPromise;
          if (session.getSnapshot().phase === 'cancelled' || metaAssets.length === 0) {
            setIsImporting(false);
            setImportProgress('');
            setImportSnapshot(createIdleProgressSnapshot());
            if (activeImportRef.current === session) activeImportRef.current = null;
            if (metaAssets.length === 0) notify('warning', 'No supported images found in selected files');
            return;
          }

          const assetById = new Map(metaAssets.map((a) => [a.id, a]));
          const assetByRelPath = session.getAssetByRelPath();
          let nextChapters = newProj.chapters;
          if (result.splitSubfolders) {
            const plan = analyzeFolderHierarchy(session.getRawItems());
            if (plan.hasHierarchy) {
              nextChapters = materializeChaptersFromPlan(plan, assetByRelPath, {
                chapterDividerStyle: result.settings.defaultDividerStyle ?? 'divider-page',
                sectionDividerStyle: 'inline',
              });
            } else {
              nextChapters = newProj.chapters.map((c, idx) =>
                idx === 0 ? { ...c, assetIds: metaAssets.map((a) => a.id) } : c
              );
            }
          } else {
            nextChapters = newProj.chapters.map((c, idx) =>
              idx === 0 ? { ...c, assetIds: metaAssets.map((a) => a.id) } : c
            );
          }

          const layout = generateAlbumPages(nextChapters, assetById, [], result.settings);
          const populatedProj: AlbumProject = {
            ...newProj,
            revisionId: newProj.revisionId + 1,
            assetIds: metaAssets.map((a) => a.id),
            chapters: nextChapters,
            pages: layout.pages,
            cover: { ...newProj.cover, coverAssetId: metaAssets[0]?.id ?? null },
            updatedAt: Date.now(),
          };
          setAssets(session.getAssets());
          setProject(populatedProj);
          setSelectedChapterId(nextChapters[0]?.id ?? null);
          setLibraryScope({ kind: 'chapter', chapterId: nextChapters[0]?.id });
          setLastTelemetry(layout.telemetry);

          const finalRes = await session.promise;
          if (activeImportRef.current === session) activeImportRef.current = null;
          setIsImporting(false);
          setImportProgress('');
          setImportSnapshot(createIdleProgressSnapshot());
          if (finalRes.snapshot.phase === 'done') {
            notify(
              'success',
              `Created "${newProj.name}"`,
              `${finalRes.assets.length} photo(s) · ${layout.pages.length} page(s) composed${finalRes.snapshot.skipped > 0 ? ` · ${finalRes.snapshot.skipped} skipped` : ''}`,
              4500
            );
          }
        } catch (err) {
          setIsImporting(false);
          setImportProgress('');
          setImportSnapshot(createIdleProgressSnapshot());
          notify('error', 'Import failed', err instanceof Error ? err.message : 'Error');
        }
      } else if (result.startMode === 'sample') {
        setIsImporting(true);
        setImportProgress('Loading 12 sample architectural plates...');
        try {
          const items = await generateArchitecturalTestDeck();
          const session = startIncrementalImport(
            { kind: 'raw', items },
            {
              callbacks: {
                onProgress: (snap) => {
                  setImportSnapshot(snap);
                  setImportProgress(snap.label);
                },
                onMetadataBatch: (batch) => {
                  setAssets((prev) => [...prev, ...batch]);
                },
                onAssetsPatched: (patched) => patchAssetsInState(patched),
              },
            }
          );
          activeImportRef.current = session;
          const metaAssets = await session.metadataPromise;
          const firstChId = newProj.chapters[0]?.id;
          const populatedProj: AlbumProject = {
            ...newProj,
            revisionId: newProj.revisionId + 1,
            assetIds: metaAssets.map((a) => a.id),
            chapters: newProj.chapters.map((c, idx) =>
              idx === 0 || c.id === firstChId ? { ...c, assetIds: metaAssets.map((a) => a.id) } : c
            ),
            cover: { ...newProj.cover, coverAssetId: metaAssets[0]?.id ?? null },
          };
          setProject(populatedProj);
          runLayoutSolver(populatedProj, metaAssets, false);
          await session.promise;
          if (activeImportRef.current === session) activeImportRef.current = null;
          setIsImporting(false);
          setImportProgress('');
          setImportSnapshot(createIdleProgressSnapshot());
        } catch (err) {
          setIsImporting(false);
          setImportProgress('');
          setImportSnapshot(createIdleProgressSnapshot());
          notify('error', 'Sample plates failed to load', err instanceof Error ? err.message : 'Error');
        }
      } else {
        notify('success', `Created "${newProj.name}"`, `${chapters.length} chapter(s) ready`);
      }
    },
    [runLayoutSolver, notify, patchAssetsInState]
  );

  const handleCreateSampleProject = useCallback(async () => {
    const title = 'Northern Light Monograph';
    const settings: AlbumSettings = { ...DEFAULT_ALBUM_SETTINGS };
    const ch: Chapter = {
      id: createStableId('ch'),
      title: 'Coastal Studies',
      description: 'Concrete, limestone, and overcast light across northern sites.',
      dateLabel: 'Autumn 2026',
      location: 'Skagerrak Coast',
      assetIds: [],
      dividerStyle: 'divider-page',
      locked: false,
      collapsed: false,
      targetImageCount: 12,
      targetPageCount: 6,
    };
    const now = Date.now();
    const proj: AlbumProject = {
      schemaVersion: SCHEMA_VERSION,
      id: createStableId('proj'),
      revisionId: 1,
      name: title,
      createdAt: now,
      updatedAt: now,
      settings,
      cover: createDefaultCover(title),
      chapters: [ch],
      pages: [buildDividerPage(ch, settings)],
      assetIds: [],
    };
    await saveProject(proj);
    setProject(proj);
    setAssets([]);
    setPast([]);
    setFuture([]);
    setActivePageIndex(0);
    setWorkspace('editor');
    setScreen('project');
    localStorage.setItem(LAST_PROJECT_KEY, proj.id);

    setIsImporting(true);
    setImportProgress('Generating 12 sample plates...');
    try {
      const items = await generateArchitecturalTestDeck();
      const session = startIncrementalImport(
        { kind: 'raw', items },
        {
          callbacks: {
            onProgress: (snap) => {
              setImportSnapshot(snap);
              setImportProgress(snap.label);
            },
            onMetadataBatch: (batch) => {
              setAssets((prev) => [...prev, ...batch]);
            },
            onAssetsPatched: (patched) => patchAssetsInState(patched),
          },
        }
      );
      activeImportRef.current = session;
      const metaAssets = await session.metadataPromise;
      const populatedProj: AlbumProject = {
        ...proj,
        revisionId: proj.revisionId + 1,
        assetIds: metaAssets.map((a) => a.id),
        chapters: [{ ...ch, assetIds: metaAssets.map((a) => a.id) }],
        cover: { ...proj.cover, coverAssetId: metaAssets[0]?.id ?? null, author: 'Folio Studio' },
      };
      setProject(populatedProj);
      setProjectSummaries(await listProjectSummaries());
      runLayoutSolver(populatedProj, metaAssets, false);
      await session.promise;
      if (activeImportRef.current === session) activeImportRef.current = null;
      setIsImporting(false);
      setImportProgress('');
      setImportSnapshot(createIdleProgressSnapshot());
    } catch (err) {
      setIsImporting(false);
      setImportProgress('');
      setImportSnapshot(createIdleProgressSnapshot());
      notify('error', 'Failed to create sample album', err instanceof Error ? err.message : 'Error');
    }
  }, [runLayoutSolver, notify, patchAssetsInState]);

  const handleOpenProject = useCallback(
    async (id: string) => {
      const loaded = await loadProject(id);
      if (!loaded) return;
      const loadedAssets = await loadAssetsByIds(loaded.assetIds);
      setProject(loaded);
      setAssets(loadedAssets);
      setPast([]);
      setFuture([]);
      setActivePageIndex(0);
      setSelectedElementId(null);
      setSelectedAssetIds(new Set());
      setSelectedChapterId(loaded.chapters[0]?.id ?? null);
      setSelectedSectionId(null);
      setClipboard(null);
      setWorkspace('editor');
      setScreen('project');
      localStorage.setItem(LAST_PROJECT_KEY, loaded.id);
      setShowProjects(false);
      notify('success', `Opened "${loaded.name}"`);
    },
    [notify]
  );

  const handleDuplicateProject = useCallback(
    async (id: string) => {
      const src = await loadProject(id);
      if (!src) return;
      const dup: AlbumProject = {
        ...src,
        id: createStableId('proj'),
        name: `${src.name} (Copy)`,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      await saveProject(dup);
      setProjectSummaries(await listProjectSummaries());
      notify('success', `Duplicated "${src.name}"`);
    },
    [notify]
  );

  const handleRenameProject = useCallback(
    async (id: string, nextName: string) => {
      const trimmed = nextName.trim();
      if (!trimmed) return;
      const src = await loadProject(id);
      if (!src) return;
      if (src.name === trimmed) return;
      const updated: AlbumProject = {
        ...src,
        name: trimmed,
        updatedAt: Date.now(),
      };
      await saveProject(updated);
      setProjectSummaries(await listProjectSummaries());
      setProject((curr) => (curr && curr.id === id ? { ...curr, name: trimmed, updatedAt: updated.updatedAt } : curr));
      notify('success', `Renamed to "${trimmed}"`);
    },
    [notify]
  );

  const handleDeleteProject = useCallback(
    async (id: string) => {
      await deleteProjectById(id);
      const remaining = await listProjectSummaries();
      setProjectSummaries(remaining);
      if (project?.id === id) {
        if (remaining.length > 0 && screen === 'project') {
          await handleOpenProject(remaining[0].id);
        } else {
          setProject(null);
          setAssets([]);
          setSelectedChapterId(null);
          setSelectedSectionId(null);
          setClipboard(null);
          localStorage.removeItem(LAST_PROJECT_KEY);
          setScreen('dashboard');
        }
      }
      notify('info', 'Album deleted');
    },
    [project, screen, handleOpenProject, notify]
  );

  const handleExportFolio = useCallback(async (mode: 'save' | 'share' = 'save') => {
    if (!project) return;
    const tid = notify('loading', mode === 'share' ? 'Preparing .folio project to share...' : 'Saving .folio project file...');
    try {
      const blob = await exportFolioFile(project, assets);
      const fileName = `${project.name.replace(/[^a-z0-9-_]+/gi, '_').toLowerCase() || 'album'}${FOLIO_FILE_EXTENSION}`;
      dismissToast(tid);
      if (mode === 'share') {
        const outcome = await shareBinaryFile(blob, fileName, 'application/zip', fileName);
        notify('success', outcome === 'shared' ? `Shared ${fileName}` : `Saved ${fileName}`, 'Includes all pages, captions, settings, and original photos.');
      } else {
        const saved = await saveBinaryFile(blob, fileName);
        notify(
          'success',
          saved.savedTo === 'native' ? `Saved to Documents/Folio/${fileName}` : `Saved ${fileName}`,
          'Includes all pages, captions, settings, and original photos.'
        );
      }
    } catch (err) {
      dismissToast(tid);
      const msg = err instanceof Error ? err.message : 'Error';
      if (!/cancel|abort|dismiss/i.test(msg)) {
        notify('error', 'Failed to save .folio file', msg);
      }
    }
  }, [project, assets, notify, dismissToast]);

  const handleExportFolioById = useCallback(
    async (id: string) => {
      const tid = notify('loading', 'Saving .folio project file...');
      try {
        const target = await loadProject(id);
        if (!target) throw new Error('Album not found');
        const targetAssets = await loadAssetsByIds(target.assetIds);
        const blob = await exportFolioFile(target, targetAssets);
        const fileName = `${target.name.replace(/[^a-z0-9-_]+/gi, '_').toLowerCase() || 'album'}${FOLIO_FILE_EXTENSION}`;
        const saved = await saveBinaryFile(blob, fileName);
        dismissToast(tid);
        notify(
          'success',
          saved.savedTo === 'native' ? `Saved to Documents/Folio/${fileName}` : `Saved ${fileName}`
        );
      } catch (err) {
        dismissToast(tid);
        notify('error', 'Failed to save .folio file', err instanceof Error ? err.message : 'Error');
      }
    },
    [notify, dismissToast]
  );

  const handleImportFolio = useCallback(
    async (file: File) => {
      const tid = notify('loading', 'Opening .folio project file...');
      try {
        const res = await importFolioFile(file);
        setProject(res.project);
        setAssets(res.assets);
        setPast([]);
        setFuture([]);
        setActivePageIndex(0);
        setSelectedElementId(null);
        setSelectedAssetIds(new Set());
        setSelectedChapterId(res.project.chapters[0]?.id ?? null);
        setSelectedSectionId(null);
        setClipboard(null);
        setWorkspace('editor');
        setScreen('project');
        localStorage.setItem(LAST_PROJECT_KEY, res.project.id);
        setProjectSummaries(await listProjectSummaries());
        setShowProjects(false);
        dismissToast(tid);
        notify('success', `Opened "${res.project.name}"`, `${res.assets.length} original photo(s) restored.`);
      } catch (err) {
        dismissToast(tid);
        notify('error', 'Could not open .folio file', err instanceof Error ? err.message : 'Invalid file');
      }
    },
    [notify, dismissToast]
  );

  // Derived active page/chapter/section/element & context-aware Filmstrip assets
  const activePage = project?.pages[activePageIndex] ?? null;
  const activeChapter =
    (selectedChapterId ? project?.chapters.find((c) => c.id === selectedChapterId) : null) ??
    project?.chapters.find((c) => c.id === activePage?.chapterId) ??
    project?.chapters[0] ??
    null;
  const activeSection =
    (selectedSectionId && activeChapter?.sections?.find((s) => s.id === selectedSectionId)) ||
    (activePage?.sectionId ? activeChapter?.sections?.find((s) => s.id === activePage.sectionId) ?? null : null);
  const cutAssetIds = useMemo(
    () =>
      clipboard?.kind === 'assets' && clipboard.mode === 'cut'
        ? new Set(clipboard.assetIds)
        : new Set<string>(),
    [clipboard]
  );
  const assetClipboardCount = clipboard?.kind === 'assets' ? clipboard.assetIds.length : 0;
  const assetClipboardMode = clipboard?.kind === 'assets' ? clipboard.mode : null;
  const selectedElement = activePage?.elements.find((e) => e.id === selectedElementId) ?? null;
  const selectedAsset = selectedElement?.assetId ? assetMap.get(selectedElement.assetId) ?? null : null;

  const activeChapterAssetIds = useMemo(
    () => (activeChapter ? getChapterAssociatedAssetIds(activeChapter) : new Set<string>()),
    [activeChapter]
  );
  const activeSectionAssetIds = useMemo(
    () =>
      activeChapter && activeSection
        ? getSectionAssociatedAssetIds(activeChapter, activeSection.id)
        : new Set<string>(),
    [activeChapter, activeSection]
  );

  const hasMultiStructure = Boolean(
    project && (project.chapters.length > 1 || project.chapters.some((c) => (c.sections?.length ?? 0) > 0))
  );

  const effectiveTrayScopeMode: 'section' | 'chapter' | 'all' = useMemo(() => {
    if (trayScopeMode === 'section') return activeSection ? 'section' : activeChapter ? 'chapter' : 'all';
    if (trayScopeMode === 'chapter') return activeChapter ? 'chapter' : 'all';
    if (trayScopeMode === 'all') return 'all';
    // 'auto' — context-aware default
    if (activeSection) return 'section';
    if (hasMultiStructure && activeChapter) return 'chapter';
    return 'all';
  }, [trayScopeMode, activeSection, activeChapter, hasMultiStructure]);

  const trayScopedAssets = useMemo(() => {
    if (effectiveTrayScopeMode === 'section') {
      return assets.filter((a) => activeSectionAssetIds.has(a.id));
    }
    if (effectiveTrayScopeMode === 'chapter') {
      return assets.filter((a) => activeChapterAssetIds.has(a.id));
    }
    return assets;
  }, [effectiveTrayScopeMode, assets, activeSectionAssetIds, activeChapterAssetIds]);

  // Global keyboard shortcuts (placed after handlers & derived state to avoid TDZ)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(target?.isContentEditable);
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();

      // Escape always closes active modal first, even when focused in an input
      if (e.key === 'Escape') {
        if (pendingCrossChapterAction) {
          setPendingCrossChapterAction(null);
        } else if (pendingFolderImport) {
          setPendingFolderImport(null);
        } else if (renamingTarget) {
          setRenamingTarget(null);
        } else if (showPreview) {
          setShowPreview(false);
        } else if (showWizard) {
          setShowWizard(false);
        } else if (showShortcuts) {
          setShowShortcuts(false);
        } else if (showSettings) {
          setShowSettings(false);
        } else if (showExport) {
          setShowExport(false);
        } else if (showProjects) {
          setShowProjects(false);
        } else if (selectedElementId || selectedAssetIds.size > 0) {
          setSelectedElementId(null);
          setSelectedAssetIds(new Set());
          notify('info', 'Selection cleared', undefined, 1400);
        }
        return;
      }

      if (isTyping || screen !== 'project') return;

      // Shortcuts reference sheet (?)
      if (e.key === '?' || (e.shiftKey && e.key === '/')) {
        e.preventDefault();
        setShowShortcuts((v) => !v);
        return;
      }

      // Modifier shortcuts
      if (mod) {
        if (key === 's') {
          e.preventDefault();
          void handleExportFolio();
          return;
        }
        if (key === 'z') {
          e.preventDefault();
          if (e.shiftKey) handleRedo();
          else handleUndo();
          return;
        }
        if (key === 'y') {
          e.preventDefault();
          handleRedo();
          return;
        }
        if (key === 'a') {
          e.preventDefault();
          if (assets.length > 0) {
            setSelectedAssetIds(new Set(assets.map((a) => a.id)));
            notify('info', `Selected all ${assets.length} photo(s)`, 'Press Ctrl+D or Esc to clear.', 1800);
          }
          return;
        }
        if (key === 'x') {
          if (selectedAssetIds.size > 0) {
            e.preventDefault();
            handleCutAssets(Array.from(selectedAssetIds));
          } else if (selectedElement && activePage && !activePage.locked) {
            e.preventDefault();
            setClipboard({ kind: 'element', mode: 'cut', element: selectedElement, sourcePageId: activePage.id });
            notify('info', 'Cut element', 'Press Ctrl+V on any page to paste.', 1800);
          }
          return;
        }
        if (key === 'c') {
          if (selectedAssetIds.size > 0) {
            e.preventDefault();
            handleCopyAssets(Array.from(selectedAssetIds));
          } else if (selectedElement && activePage) {
            e.preventDefault();
            setClipboard({ kind: 'element', mode: 'copy', element: selectedElement, sourcePageId: activePage.id });
            notify('info', 'Copied element', 'Press Ctrl+V on any page to paste.', 1800);
          }
          return;
        }
        if (key === 'v' && clipboard) {
          e.preventDefault();
          handlePasteAssets();
          return;
        }
        if (key === 'd') {
          e.preventDefault();
          setSelectedAssetIds(new Set());
          setSelectedElementId(null);
          notify('info', 'Selection cleared', undefined, 1400);
          return;
        }
        if (key === 'i') {
          e.preventDefault();
          fileInputRef.current?.click();
          return;
        }
        if (key === 'e') {
          e.preventDefault();
          if (project && project.pages.length > 0) {
            setShowExport(true);
          } else {
            notify('warning', 'No pages to export yet', 'Compose pages in Editor first.');
          }
          return;
        }
        if (e.key === ',') {
          e.preventDefault();
          setShowSettings(true);
          return;
        }
        return;
      }

      // Ignore single-key shortcuts while any modal is open
      if (showPreview || showWizard || showShortcuts || showSettings || showExport || showProjects) return;

      // Workspace switch & full-screen preview
      if (e.key === '1') {
        setWorkspace('library');
        notify('info', 'Switched to Library', undefined, 1200);
        return;
      }
      if (e.key === '2') {
        setWorkspace('editor');
        notify('info', 'Switched to Editor', undefined, 1200);
        return;
      }
      if (e.key === '3') {
        setWorkspace('cover');
        notify('info', 'Switched to Cover Studio', undefined, 1200);
        return;
      }
      if (key === 'p' && project) {
        e.preventDefault();
        setShowPreview(true);
        return;
      }

      // Flagging photos (Favorite / Hero) works in both Library and Editor
      if (key === 'f' || key === 'h') {
        const targetIds =
          selectedAssetIds.size > 0
            ? Array.from(selectedAssetIds)
            : selectedAsset
              ? [selectedAsset.id]
              : [];
        if (targetIds.length === 0) return;
        e.preventDefault();
        const idSet = new Set(targetIds);
        const field = key === 'f' ? 'favorite' : 'isHero';
        const label = key === 'f' ? 'Favorite' : 'Hero';
        const shouldEnable = assets.some((a) => idSet.has(a.id) && !a[field]);
        const changed: PhotoAsset[] = [];
        setAssets((prev) =>
          prev.map((a) => {
            if (!idSet.has(a.id)) return a;
            const next = { ...a, [field]: shouldEnable };
            changed.push(next);
            return next;
          })
        );
        if (changed.length > 0) {
          void saveAssetsMetadataBulk(changed);
          notify(
            'success',
            `${shouldEnable ? 'Marked' : 'Unmarked'} ${changed.length} photo(s) as ${label}`,
            undefined,
            1600
          );
        }
        return;
      }

      // Delete selected photos in Library (Media Bin)
      if ((e.key === 'Delete' || e.key === 'Backspace') && workspace === 'library' && selectedAssetIds.size > 0) {
        e.preventDefault();
        handleDeleteAssets(Array.from(selectedAssetIds));
        return;
      }

      // Editor-specific shortcuts
      if (workspace !== 'editor' || !project) return;

      if (e.key === 'ArrowLeft') {
        if (project.pages.length === 0) return;
        e.preventDefault();
        const step = viewMode === 'spread' ? 2 : 1;
        setActivePageIndex((i) => Math.max(0, i - step));
      } else if (e.key === 'ArrowRight') {
        if (project.pages.length === 0) return;
        e.preventDefault();
        const step = viewMode === 'spread' ? 2 : 1;
        setActivePageIndex((i) => Math.min(project.pages.length - 1, i + step));
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        setZoom((z) => Math.min(2.2, Number((z + 0.15).toFixed(2))));
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        setZoom((z) => Math.max(0.4, Number((z - 0.15).toFixed(2))));
      } else if (e.key === '0') {
        e.preventDefault();
        setZoom(1);
        notify('info', 'Zoom reset to 100%', undefined, 1200);
      } else if (key === 'g') {
        e.preventDefault();
        setShowGuides((v) => {
          notify('info', !v ? 'Bleed & safe guides shown' : 'Guides hidden', undefined, 1300);
          return !v;
        });
      } else if (key === 'l' && activePage) {
        e.preventDefault();
        if (selectedElement) {
          const nextLock = !selectedElement.locked;
          handleUpdateElement(activePage.id, selectedElement.id, { locked: nextLock }, true);
          notify('info', nextLock ? 'Element locked' : 'Element unlocked', undefined, 1400);
        } else {
          const nextLock = !activePage.locked;
          handleUpdatePage(activePage.id, { locked: nextLock });
          notify('info', nextLock ? 'Page locked' : 'Page unlocked', undefined, 1400);
        }
      } else if (key === 'r' && activePage) {
        e.preventDefault();
        handleRegeneratePage(activePage.id);
      } else if (key === 't' && activePage) {
        e.preventDefault();
        if (activePage.locked) {
          notify('warning', 'Page is locked', 'Unlock the page to add text.');
        } else {
          handleAddTextElement(activePage.id);
          notify('success', 'Added text block', undefined, 1400);
        }
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedElementId && activePage) {
          if (activePage.locked) return;
          const el = activePage.elements.find((x) => x.id === selectedElementId);
          if (!el || el.locked) return;
          e.preventDefault();
          commitProject((prev) => ({
            ...prev,
            pages: prev.pages.map((p) =>
              p.id === activePage.id ? { ...p, elements: p.elements.filter((x) => x.id !== selectedElementId) } : p
            ),
          }));
          setSelectedElementId(null);
          notify('info', 'Removed element from page', undefined, 1600);
        } else if (selectedAssetIds.size > 0) {
          e.preventDefault();
          handleDeleteAssets(Array.from(selectedAssetIds));
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    screen,
    showPreview,
    showWizard,
    showShortcuts,
    showSettings,
    showExport,
    showProjects,
    pendingCrossChapterAction,
    pendingFolderImport,
    renamingTarget,
    selectedElementId,
    selectedAssetIds,
    selectedAsset,
    selectedElement,
    assets,
    project,
    workspace,
    viewMode,
    activePage,
    handleExportFolio,
    handleUndo,
    handleRedo,
    handleUpdateElement,
    handleUpdatePage,
    handleRegeneratePage,
    handleAddTextElement,
    handleDeleteAssets,
    handleCutAssets,
    handleCopyAssets,
    handlePasteAssets,
    clipboard,
    commitProject,
    notify,
  ]);

  // Dynamic scale calculation (mm -> px) fitting canvas stage crisply
  const scalePxPerMm = useMemo(() => {
    if (!project) return 2;
    const padX = 72;
    const padY = 64;
    const availW = Math.max(240, stageSize.width - padX);
    const availH = Math.max(200, stageSize.height - padY);
    const targetWmm = viewMode === 'spread' ? project.settings.trimWidthMm * 2 : project.settings.trimWidthMm;
    const targetHmm = project.settings.trimHeightMm;
    const baseScale = Math.min(availW / targetWmm, availH / targetHmm);
    return Math.max(0.6, Math.min(6, baseScale * zoom));
  }, [project, stageSize, viewMode, zoom]);

  // Spread pair indices (page 1 solo or 0-1 pairs cleanly)
  const spreadStartIdx = viewMode === 'spread' ? Math.floor(activePageIndex / 2) * 2 : activePageIndex;
  const leftSpreadPage = project?.pages[spreadStartIdx] ?? null;
  const rightSpreadPage = viewMode === 'spread' ? project?.pages[spreadStartIdx + 1] ?? null : null;

  const pageSelectOptions = useMemo(
    () =>
      (project?.pages ?? []).map((p, idx) => ({
        id: p.id,
        label: `Page ${idx + 1}${p.kind === 'divider' ? ' (Title)' : ''}`,
      })),
    [project?.pages]
  );

  // Build ordered sidebar groups strictly following project.pages so NO page can ever be hidden or skipped
  const sidebarRuns = useMemo(() => {
    if (!project) return { runs: [] as { key: string; chapter: Chapter; items: { page: AlbumPage; globalIdx: number }[]; isFirstForChapter: boolean }[], emptyChapters: [] as Chapter[] };
    const chapterById = new Map(project.chapters.map((c) => [c.id, c]));
    const fallbackChapter = project.chapters[0];
    const seenChapterIds = new Set<string>();
    const runs: { key: string; chapter: Chapter; items: { page: AlbumPage; globalIdx: number }[]; isFirstForChapter: boolean }[] = [];

    if (!fallbackChapter) return { runs, emptyChapters: [] };

    let lastResolved: Chapter = fallbackChapter;
    project.pages.forEach((page, globalIdx) => {
      const resolved = (page.chapterId && chapterById.get(page.chapterId)) || lastResolved;
      lastResolved = resolved;
      const lastRun = runs[runs.length - 1];
      if (lastRun && lastRun.chapter.id === resolved.id) {
        lastRun.items.push({ page, globalIdx });
      } else {
        const isFirst = !seenChapterIds.has(resolved.id);
        seenChapterIds.add(resolved.id);
        runs.push({
          key: `${resolved.id}-${globalIdx}`,
          chapter: resolved,
          items: [{ page, globalIdx }],
          isFirstForChapter: isFirst,
        });
      }
    });

    const emptyChapters = project.chapters.filter((c) => !seenChapterIds.has(c.id));
    return { runs, emptyChapters };
  }, [project]);

  // Grouped desktop-style menu bar definitions
  const menuGroups = useMemo<StudioMenuGroup[]>(() => {
    if (!project) return [];
    const curPage = project.pages[activePageIndex] ?? null;
    return [
      {
        id: 'file',
        label: 'File',
        items: [
          { id: 'new', label: 'New album...', onSelect: () => setShowWizard(true) },
          { id: 'open-mgr', label: 'Open / manage albums...', onSelect: () => setShowProjects(true) },
          { id: 'open-file', label: 'Open .folio file...', onSelect: () => folioInputRef.current?.click() },
          { id: 'save', label: 'Save .folio file', shortcut: 'Ctrl+S', onSelect: () => void handleExportFolio() },
          { id: 'imp-files', label: 'Import photos...', shortcut: 'Ctrl+I', separatorBefore: true, onSelect: () => fileInputRef.current?.click() },
          { id: 'imp-folder', label: 'Import folder...', onSelect: () => folderInputRef.current?.click() },
          { id: 'imp-zip', label: 'Import ZIP archive...', onSelect: () => zipInputRef.current?.click() },
          { id: 'export', label: 'Export PDF...', shortcut: 'Ctrl+E', separatorBefore: true, disabled: project.pages.length === 0, onSelect: () => setShowExport(true) },
          { id: 'home', label: 'Back to dashboard', separatorBefore: true, onSelect: () => void handleReturnHome() },
        ],
      },
      {
        id: 'edit',
        label: 'Edit',
        items: [
          { id: 'undo', label: 'Undo', shortcut: 'Ctrl+Z', disabled: past.length === 0, onSelect: handleUndo },
          { id: 'redo', label: 'Redo', shortcut: 'Ctrl+Shift+Z', disabled: future.length === 0, onSelect: handleRedo },
          { id: 'cut', label: 'Cut', shortcut: 'Ctrl+X', separatorBefore: true, disabled: selectedAssetIds.size === 0 && !selectedElement, onSelect: () => {
            if (selectedAssetIds.size > 0) handleCutAssets(Array.from(selectedAssetIds));
            else if (selectedElement && activePage && !activePage.locked) {
              setClipboard({ kind: 'element', mode: 'cut', element: selectedElement, sourcePageId: activePage.id });
              notify('info', 'Cut element', 'Press Ctrl+V on any page to paste.', 1800);
            }
          } },
          { id: 'copy', label: 'Copy', shortcut: 'Ctrl+C', disabled: selectedAssetIds.size === 0 && !selectedElement, onSelect: () => {
            if (selectedAssetIds.size > 0) handleCopyAssets(Array.from(selectedAssetIds));
            else if (selectedElement && activePage) {
              setClipboard({ kind: 'element', mode: 'copy', element: selectedElement, sourcePageId: activePage.id });
              notify('info', 'Copied element', 'Press Ctrl+V on any page to paste.', 1800);
            }
          } },
          { id: 'paste', label: clipboard?.kind === 'assets' ? `Paste (${clipboard.assetIds.length})` : 'Paste', shortcut: 'Ctrl+V', disabled: !clipboard, onSelect: handlePasteAssets },
          { id: 'add-text', label: 'Add text block', shortcut: 'T', separatorBefore: true, disabled: !curPage, onSelect: () => curPage && handleAddTextElement(curPage.id) },
          { id: 'sel-all', label: 'Select all photos', shortcut: 'Ctrl+A', disabled: assets.length === 0, onSelect: () => setSelectedAssetIds(new Set(assets.map((a) => a.id))) },
          { id: 'sel-clear', label: 'Clear selection', shortcut: 'Ctrl+D', disabled: selectedAssetIds.size === 0 && !selectedElementId, onSelect: () => { setSelectedAssetIds(new Set()); setSelectedElementId(null); } },
          { id: 'settings', label: 'Album settings...', shortcut: 'Ctrl+,', separatorBefore: true, onSelect: () => setShowSettings(true) },
        ],
      },
      {
        id: 'chapter',
        label: 'Chapter',
        items: [
          { id: 'new-ch', label: 'New chapter (with title page)', onSelect: handleAddChapter },
          { id: 'new-sec', label: 'Add section to current chapter', disabled: !activeChapter, onSelect: () => activeChapter && handleAddSectionToChapter(activeChapter.id) },
          { id: 'add-pg', label: 'Add blank page', onSelect: handleAddBlankPage },
          { id: 'dup-pg', label: 'Duplicate current page', separatorBefore: true, disabled: !curPage, onSelect: () => curPage && handleDuplicatePage(curPage.id) },
          { id: 'lock-pg', label: curPage?.locked ? 'Unlock current page' : 'Lock current page', disabled: !curPage, onSelect: () => curPage && handleUpdatePage(curPage.id, { locked: !curPage.locked }) },
          { id: 'del-pg', label: 'Delete current page', danger: true, disabled: !curPage, onSelect: () => curPage && handleDeletePage(curPage.id) },
          { id: 'cover', label: 'Cover workspace', shortcut: '3', separatorBefore: true, onSelect: () => setWorkspace('cover') },
        ],
      },
      {
        id: 'layout',
        label: 'Layout',
        items: [
          { id: 'auto-page', label: 'Auto-adjust current page', shortcut: 'R', disabled: !curPage || curPage.locked || curPage.kind === 'divider', onSelect: () => handleAutoAdjustScope('page') },
          { id: 'auto-selected', label: `Auto-adjust selected pages (${selectedPageIds.size})`, disabled: selectedPageIds.size === 0, onSelect: () => handleAutoAdjustScope('selected') },
          ...(curPage?.sectionId
            ? [{ id: 'auto-section', label: 'Auto-adjust current section', disabled: !activeChapter || activeChapter.locked, onSelect: () => handleAutoAdjustScope('section') }]
            : []),
          { id: 'auto-chapter', label: 'Auto-adjust current chapter', disabled: !activeChapter || activeChapter.locked, onSelect: () => handleAutoAdjustScope('chapter') },
          { id: 'auto-all', label: 'Auto-adjust entire album (unlocked)', separatorBefore: true, disabled: assets.length === 0 || isSolving, onSelect: () => handleAutoAdjustScope('album') },
          { id: 'rebuild', label: 'Rebuild entire album layout', disabled: assets.length === 0 || isSolving, onSelect: () => handleAutoAdjustScope('rebuild') },
          {
            id: 'full-bleed-mode',
            label: 'Full-bleed mode (no whitespace)',
            checked: project.settings.layoutDensity === 'full-bleed',
            separatorBefore: true,
            disabled: assets.length === 0 || isSolving,
            onSelect: handleToggleAlbumFullBleed,
          },
          {
            id: 'page-full-bleed',
            label: curPage?.fullBleed ? 'Restore standard margins on page' : 'Make current page full bleed',
            disabled: !curPage || curPage.locked || curPage.kind !== 'content',
            onSelect: () => curPage && handleTogglePageFullBleed(curPage.id, !curPage.fullBleed, project.settings.photoGapMm),
          },
          {
            id: 'mix-all',
            label: 'Mix varied layouts (all styles)',
            separatorBefore: true,
            disabled: assets.length === 0 || isSolving,
            onSelect: () => handleMixVarietyLayouts('album', 'all'),
          },
          {
            id: 'mix-editorial',
            label: 'Mix editorial & minimal layouts',
            disabled: assets.length === 0 || isSolving,
            onSelect: () => handleMixVarietyLayouts('album', 'editorial'),
          },
          {
            id: 'mix-scrapbook',
            label: 'Mix scrapbook & taped layouts',
            disabled: assets.length === 0 || isSolving,
            onSelect: () => handleMixVarietyLayouts('album', 'scrapbook'),
          },
          {
            id: 'mix-stamps',
            label: 'Mix postage & bold layouts',
            disabled: assets.length === 0 || isSolving,
            onSelect: () => handleMixVarietyLayouts('album', 'stamps'),
          },
          {
            id: 'mix-chapter',
            label: 'Mix current chapter layouts',
            disabled: !activeChapter || activeChapter.locked || assets.length === 0,
            onSelect: () => handleMixVarietyLayouts('chapter', 'all'),
          },
          { id: 'guides', label: 'Show bleed & safe guides', shortcut: 'G', checked: showGuides, separatorBefore: true, onSelect: () => setShowGuides((v) => !v) },
        ],
      },
      {
        id: 'view',
        label: 'View',
        items: [
          { id: 'ws-lib', label: 'Media library', shortcut: '1', checked: workspace === 'library', onSelect: () => setWorkspace('library') },
          { id: 'ws-editor', label: 'Editor workspace', shortcut: '2', checked: workspace === 'editor', onSelect: () => setWorkspace('editor') },
          { id: 'ws-cover', label: 'Cover workspace', shortcut: '3', checked: workspace === 'cover', onSelect: () => setWorkspace('cover') },
          { id: 'vm-single', label: 'Single page view', separatorBefore: true, checked: viewMode === 'single', onSelect: () => { setWorkspace('editor'); setViewMode('single'); } },
          { id: 'vm-spread', label: 'Spread view', checked: viewMode === 'spread', onSelect: () => { setWorkspace('editor'); setViewMode('spread'); } },
          { id: 'vm-over', label: 'Overview grid', checked: viewMode === 'overview', onSelect: () => { setWorkspace('editor'); setViewMode('overview'); } },
          { id: 'preview', label: 'Full-screen preview', shortcut: 'P', separatorBefore: true, onSelect: () => setShowPreview(true) },
          { id: 'zoom-in', label: 'Zoom in', shortcut: '+', separatorBefore: true, onSelect: () => setZoom((z) => Math.min(2.2, Number((z + 0.15).toFixed(2)))) },
          { id: 'zoom-out', label: 'Zoom out', shortcut: '−', onSelect: () => setZoom((z) => Math.max(0.5, Number((z - 0.15).toFixed(2)))) },
          { id: 'zoom-fit', label: 'Reset zoom (100%)', shortcut: '0', onSelect: () => setZoom(1) },
          {
            id: 'dark-theme',
            label: 'Dark theme',
            checked: uiTheme === 'dark',
            separatorBefore: true,
            onSelect: () => {
              const next = uiTheme === 'dark' ? 'light' : 'dark';
              setUiTheme(next);
              notify('info', `Switched to ${next} theme`, undefined, 1500);
            },
          },
        ],
      },
      {
        id: 'help',
        label: 'Help',
        items: [
          { id: 'tutorial', label: 'Interactive tutorial', onSelect: handleStartTutorial },
          { id: 'shortcuts', label: 'Keyboard shortcuts', shortcut: '?', onSelect: () => setShowShortcuts(true) },
          { id: 'sample', label: 'Load 12 sample photos', separatorBefore: true, onSelect: handleLoadTestDeck },
        ],
      },
    ];
  }, [
    project,
    activePageIndex,
    activePage,
    selectedElement,
    clipboard,
    past.length,
    future.length,
    assets,
    selectedAssetIds,
    selectedElementId,
    isSolving,
    showGuides,
    workspace,
    viewMode,
    handleExportFolio,
    handleReturnHome,
    handleUndo,
    handleRedo,
    handleCutAssets,
    handleCopyAssets,
    handlePasteAssets,
    handleAddTextElement,
    handleAddChapter,
    activeChapter,
    handleAddSectionToChapter,
    handleAddBlankPage,
    handleDuplicatePage,
    handleUpdatePage,
    handleDeletePage,
    handleRegeneratePage,
    handleToggleAlbumFullBleed,
    handleTogglePageFullBleed,
    handleMixVarietyLayouts,
    runLayoutSolver,
    handleLoadTestDeck,
    handleStartTutorial,
    uiTheme,
    setUiTheme,
    notify,
  ]);

  if (booting) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#F7F8FA]">
        <div className="flex items-center gap-2.5 text-[13px] font-medium text-[#4B525C]">
          <Loader2 className="h-4 w-4 animate-spin text-[#1D4ED8]" />
          Opening Folio
        </div>
      </div>
    );
  }

  if (screen === 'dashboard' || !project) {
    return (
      <div
        className="relative flex h-full w-full flex-col overflow-hidden bg-[#F7F8FA]"
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('Files')) {
            e.preventDefault();
            if (!isDraggingWindow) setIsDraggingWindow(true);
          }
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setIsDraggingWindow(false);
        }}
        onDrop={(e) => {
          if (e.dataTransfer.items?.length > 0 || e.dataTransfer.files?.length > 0) {
            e.preventDefault();
            setIsDraggingWindow(false);
            void handleDataTransferImport(e.dataTransfer, 'new-album');
          }
        }}
      >
        <DashboardHome
          summaries={projectSummaries}
          activeProjectId={project?.id ?? null}
          onNewProject={() => setShowWizard(true)}
          onOpenProject={(id) => void handleOpenProject(id)}
          onReturnToActive={() => {
            if (project) setScreen('project');
          }}
          onDuplicateProject={(id) => void handleDuplicateProject(id)}
          onRenameProject={(id, nextName) => void handleRenameProject(id, nextName)}
          onDeleteProject={(id) => void handleDeleteProject(id)}
          onExportFolioById={(id) => void handleExportFolioById(id)}
          onImportFolioFile={(file) => void handleImportFolio(file)}
          onImportFolderFiles={(files) => void handleFileListImport(files, true, 'new-album')}
          onCreateSampleProject={() => void handleCreateSampleProject()}
          onStartTutorial={handleStartTutorial}
          uiTheme={uiTheme}
          onToggleTheme={() => {
            const next = uiTheme === 'dark' ? 'light' : 'dark';
            toggleUiTheme();
            notify('info', `Switched to ${next} mode`, undefined, 1500);
          }}
        />

        {isDraggingWindow && (
          <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-[#111315]/25 backdrop-blur-[2px]">
            <div className="rounded-lg border-2 border-dashed border-[#1D4ED8] bg-white px-10 py-8 text-center shadow-xl">
              <Upload className="mx-auto h-7 w-7 text-[#1D4ED8]" strokeWidth={1.75} />
              <p className="mt-2 text-[16px] font-semibold text-[#111315]">Drop a photo folder to create an album</p>
              <p className="mt-1 text-[12px] text-[#4B525C]">Subfolders become chapters and sections automatically.</p>
            </div>
          </div>
        )}

        {pendingFolderImport && (
          <FolderImportModal
            plan={pendingFolderImport.plan}
            hasActiveProject={Boolean(project)}
            targetChapterTitle={activeChapter?.title ?? null}
            defaultMode={pendingFolderImport.defaultMode}
            onCancel={() => setPendingFolderImport(null)}
            onConfirm={(opts) => void handleConfirmFolderImport(opts)}
          />
        )}

        {showWizard && (
          <NewProjectWizard
            onClose={() => setShowWizard(false)}
            onCreate={(res) => void handleCreateFromWizard(res)}
            onNotify={(kind, msg, detail) => notify(kind, msg, detail)}
          />
        )}

        {showTutorial && (
          <TutorialOverlay
            stepIdx={tutorialStepIdx}
            onStepChange={setTutorialStepIdx}
            onEnsureContext={handleEnsureTutorialContext}
            onComplete={handleCompleteTutorial}
            onSkip={handleSkipTutorial}
          />
        )}

        {(isImporting || toasts.length > 0) && (
          <div aria-live="polite" className="pointer-events-none fixed bottom-6 right-5 z-50 flex flex-col items-end gap-2">
            {isImporting && importSnapshot.active ? (
              <ImportProgressBar snapshot={importSnapshot} onCancel={handleCancelImport} />
            ) : isImporting ? (
              <div className="pointer-events-auto flex items-center gap-2 rounded-lg border border-[#E2E5EA] bg-white/95 px-3.5 py-2 text-[12px] font-medium text-[#111315] shadow-lg backdrop-blur-sm">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1D4ED8]" />
                <span>{importProgress || 'Preparing album...'}</span>
              </div>
            ) : null}
            {toasts.map((t) => (
              <div
                key={t.id}
                className={`animate-toast-in pointer-events-auto flex max-w-sm items-start gap-2.5 rounded-md border px-3.5 py-2.5 text-[12px] shadow-lg ${
                  t.kind === 'error'
                    ? 'border-[#FECDCA] bg-[#FEF3F2] text-[#B42318]'
                    : t.kind === 'warning'
                      ? 'border-[#FEDF89] bg-[#FFFAEB] text-[#B54708]'
                      : 'border-[#E2E5EA] bg-white text-[#111315]'
                }`}
              >
                {t.kind === 'loading' ? (
                  <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-[#1D4ED8]" />
                ) : t.kind === 'success' ? (
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#067647]" />
                ) : t.kind === 'error' ? (
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B42318]" />
                ) : t.kind === 'warning' ? (
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B54708]" />
                ) : (
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#4B525C]" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="font-medium leading-snug">{t.message}</div>
                  {t.detail && <div className="mt-0.5 text-[11px] opacity-75">{t.detail}</div>}
                </div>
                {t.kind !== 'loading' && (
                  <button
                    type="button"
                    onClick={() => dismissToast(t.id)}
                    aria-label="Dismiss notification"
                    className="ml-1 shrink-0 rounded p-0.5 opacity-60 hover:opacity-100"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className="relative flex h-full w-full flex-col overflow-hidden bg-[#F7F8FA]"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          if (!isDraggingWindow) setIsDraggingWindow(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDraggingWindow(false);
      }}
      onDrop={(e) => {
        if (e.dataTransfer.items?.length > 0 || e.dataTransfer.files?.length > 0) {
          e.preventDefault();
          setIsDraggingWindow(false);
          void handleDataTransferImport(e.dataTransfer, 'add-to-current');
        }
      }}
    >
      {/* Hidden File Inputs */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*,.heic,.heif,.tif,.tiff,.zip"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) void handleFileListImport(e.target.files);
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
          if (e.target.files?.length) void handleFileListImport(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={zipInputRef}
        type="file"
        accept=".zip"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) void handleFileListImport(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={folioInputRef}
        type="file"
        accept=".folio,.zip"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleImportFolio(f);
          e.target.value = '';
        }}
      />

      {/* TOP STUDIO HEADER (clean grouped menu bar + workspace switch + Export) */}
      <header className="safe-top relative z-40 flex min-h-[48px] shrink-0 items-center justify-between gap-2 border-b border-[#E2E5EA] bg-white px-2.5 sm:gap-3 sm:px-4">
        {/* Zone 1: Home brand button, active album button, history controls */}
        <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => setMobilePanel('menu')}
            aria-label="Open studio menu"
            className="btn-press inline-flex shrink-0 items-center justify-center rounded-md p-1.5 text-[#111315] hover:bg-[#F1F2F5] lg:hidden"
          >
            <Menu className="h-4 w-4" strokeWidth={1.85} />
          </button>
          <button
            type="button"
            onClick={() => void handleReturnHome()}
            title="Back to albums dashboard"
            className="btn-press inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-1 text-[14px] font-semibold tracking-[-0.03em] text-[#111315] hover:bg-[#F1F2F5] sm:gap-1.5 sm:px-2 sm:text-[15px]"
          >
            <ChevronLeft className="h-3.5 w-3.5 text-[#666E7A]" strokeWidth={2} />
            Folio
          </button>
          <span className="hidden text-[#CBD0D8] sm:inline" aria-hidden="true">/</span>
          <button
            type="button"
            onClick={() => setShowProjects(true)}
            className="btn-press hidden max-w-[140px] truncate whitespace-nowrap rounded-md px-2 py-1 text-[13px] font-medium text-[#111315] hover:bg-[#F1F2F5] sm:inline-block sm:max-w-[200px]"
            title="Switch or manage albums"
          >
            {project.name}
          </button>

          <div data-tour="menu-bar" className="ml-1 hidden border-l border-[#E2E5EA] pl-2 lg:flex">
            <StudioMenuBar menus={menuGroups} />
          </div>
        </div>

        {/* Zone 2: Primary workspace switcher (fixed widths to prevent shifting) */}
        <nav aria-label="Workspace" data-tour="workspace-switcher" className="hidden items-center gap-0.5 rounded-md bg-[#F1F2F5] p-0.5 md:flex">
          <button
            type="button"
            data-tour="library-tab"
            onClick={() => setWorkspace('library')}
            aria-current={workspace === 'library' ? 'page' : undefined}
            className={`btn-press inline-flex min-w-[96px] items-center justify-center gap-1.5 whitespace-nowrap rounded px-3 py-1 text-[12px] font-medium ${
              workspace === 'library' ? 'bg-white text-[#111315] shadow-xs' : 'text-[#4B525C] hover:text-[#111315]'
            }`}
          >
            <Images className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
            <span>Library</span>
            <span className="min-w-[2ch] text-right font-mono text-[10px] opacity-65 tabular-nums">
              {assets.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setWorkspace('editor')}
            aria-current={workspace === 'editor' ? 'page' : undefined}
            className={`btn-press inline-flex min-w-[96px] items-center justify-center gap-1.5 whitespace-nowrap rounded px-3 py-1 text-[12px] font-medium ${
              workspace === 'editor' ? 'bg-white text-[#111315] shadow-xs' : 'text-[#4B525C] hover:text-[#111315]'
            }`}
          >
            <Columns2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
            <span>Editor</span>
            <span className="min-w-[2ch] text-right font-mono text-[10px] opacity-65 tabular-nums">
              {project.pages.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setWorkspace('cover')}
            aria-current={workspace === 'cover' ? 'page' : undefined}
            className={`btn-press inline-flex min-w-[88px] items-center justify-center gap-1.5 whitespace-nowrap rounded px-3 py-1 text-[12px] font-medium ${
              workspace === 'cover' ? 'bg-white text-[#111315] shadow-xs' : 'text-[#4B525C] hover:text-[#111315]'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
            <span>Cover</span>
          </button>
        </nav>

        {/* Zone 3: Focused primary actions */}
        <div data-tour="export-actions" className="flex shrink-0 items-center gap-1.5">
          {isSolving && (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1D4ED8]" aria-label="Optimizing layout" />
          )}
          <button
            type="button"
            onClick={() => setShowPreview(true)}
            aria-label="Full-screen preview"
            title="Full-screen preview (P)"
            className="btn-press inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-[#E2E5EA] bg-white px-2.5 py-1.5 text-[12px] font-medium text-[#111315] hover:bg-[#F1F2F5]"
          >
            <Play className="h-3.5 w-3.5 text-[#4B525C]" strokeWidth={1.75} />
            <span className="hidden sm:inline">Preview</span>
          </button>
          <button
            type="button"
            data-tour="export-btn"
            disabled={project.pages.length === 0}
            onClick={() => setShowExport(true)}
            className="btn-press inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-[#111315] px-3 py-1.5 text-[12px] font-medium text-white hover:bg-[#252930]"
          >
            <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
            Export PDF
          </button>
        </div>
      </header>

      {/* Mobile workspace toggle bar */}
      <div className="flex shrink-0 items-center justify-center border-b border-[#E2E5EA] bg-white px-4 py-1.5 md:hidden">
        <div className="flex w-full max-w-xs items-center gap-0.5 rounded-md bg-[#F1F2F5] p-0.5">
          <button
            type="button"
            onClick={() => setWorkspace('library')}
            className={`btn-press flex flex-1 items-center justify-center gap-1.5 rounded px-2 py-1 text-[12px] font-medium ${
              workspace === 'library' ? 'bg-white text-[#111315] shadow-xs' : 'text-[#4B525C]'
            }`}
          >
            <Images className="h-3.5 w-3.5" />
            Library
          </button>
          <button
            type="button"
            onClick={() => setWorkspace('editor')}
            className={`btn-press flex flex-1 items-center justify-center gap-1.5 rounded px-2 py-1 text-[12px] font-medium ${
              workspace === 'editor' ? 'bg-white text-[#111315] shadow-xs' : 'text-[#4B525C]'
            }`}
          >
            <Columns2 className="h-3.5 w-3.5" />
            Editor
          </button>
          <button
            type="button"
            onClick={() => setWorkspace('cover')}
            className={`btn-press flex flex-1 items-center justify-center gap-1.5 rounded px-2 py-1 text-[12px] font-medium ${
              workspace === 'cover' ? 'bg-white text-[#111315] shadow-xs' : 'text-[#4B525C]'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            Cover
          </button>
        </div>
      </div>

      {/* WORKSPACE BODY */}
      {workspace === 'library' ? (
        <div className="relative flex min-h-0 flex-1 overflow-hidden">
          {isDraggingWindow && (
            <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-[#111315]/25 backdrop-blur-[2px]">
              <div className="rounded-lg border-2 border-dashed border-[#1D4ED8] bg-white px-10 py-8 text-center shadow-xl">
                <Upload className="mx-auto h-7 w-7 text-[#1D4ED8]" strokeWidth={1.75} />
                <p className="mt-2 text-[16px] font-semibold tracking-[-0.01em] text-[#111315]">Drop files to import</p>
                <p className="mt-1 text-[12px] text-[#4B525C]">Photos are stored locally and stay off pages until you select them.</p>
              </div>
            </div>
          )}

          <LibraryView
            assets={assets}
            chapters={project.chapters}
            pages={pageSelectOptions}
            usedAssetIds={usedAssetIds}
            selectedIds={selectedAssetIds}
            scope={libraryScope}
            onChangeScope={setLibraryScope}
            onChangeSelection={setSelectedAssetIds}
            onImportFiles={() => fileInputRef.current?.click()}
            onImportFolder={() => folderInputRef.current?.click()}
            onImportZip={() => zipInputRef.current?.click()}
            onLoadTestDeck={handleLoadTestDeck}
            onUpdateAsset={handleUpdateAsset}
            onDeleteAssets={handleDeleteAssets}
            onComposeSelected={handleComposeSelected}
            onQueueSelected={handleQueueSelected}
            onAssignAssetsToScope={handleAssignAssetsToScope}
            onSendSelectedToPage={handleSendAssetsToPage}
            cutAssetIds={cutAssetIds}
            clipboardCount={assetClipboardCount}
            clipboardMode={assetClipboardMode}
            onCutAssets={handleCutAssets}
            onCopyAssets={handleCopyAssets}
            onPasteAssets={handlePasteAssets}
            onOpenEditor={() => setWorkspace('editor')}
            sidebarWidthPx={panelSizes.libraryLeftWidth}
            onResizeSidebar={(d) => resizePanel('libraryLeftWidth', d, 170, 380)}
            onResetSidebar={() => resetPanel('libraryLeftWidth')}
          />
        </div>
      ) : workspace === 'cover' ? (
        <CoverWorkspace
          project={project}
          assets={assets}
          assetMap={assetMap}
          onUpdateCover={handleUpdateCover}
          onOpenEditor={() => setWorkspace('editor')}
          onNotify={(kind, msg, detail) => notify(kind, msg, detail)}
        />
      ) : (
        <div className="relative flex min-h-0 flex-1 overflow-hidden">
          {mobilePanel !== 'none' && mobilePanel !== 'menu' && (
            <div
              aria-hidden="true"
              onClick={() => setMobilePanel('none')}
              className="fixed inset-0 z-30 bg-[#111315]/40 backdrop-blur-[1px] lg:hidden"
            />
          )}
          {/* LEFT SIDEBAR: CHAPTERS & REAL PAGE THUMBNAILS (collapsible drawer below lg) */}
          <aside
            aria-label="Chapters and pages"
            data-tour="chapters-sidebar"
            style={mobilePanel === 'pages' ? undefined : { width: panelSizes.leftWidth }}
            className={
              mobilePanel === 'pages'
                ? 'safe-top safe-bottom fixed inset-y-0 left-0 z-40 flex h-full w-[min(300px,86vw)] shrink-0 flex-col bg-white shadow-2xl lg:static lg:z-auto lg:shadow-none'
                : 'hidden h-full shrink-0 flex-col bg-white lg:flex'
            }
          >
            <div className="flex items-center justify-between gap-1 border-b border-[#E2E5EA] px-3 py-2.5">
              <span className="min-w-0 truncate text-[12px] font-semibold text-[#111315]">Chapters &amp; pages</span>
              <div className="flex shrink-0 items-center gap-0.5">
                {project.chapters.length > 0 && (() => {
                  const allCollapsed = project.chapters.every((c) => c.collapsed);
                  return (
                    <button
                      type="button"
                      onClick={() => {
                        const nextCollapsed = !allCollapsed;
                        commitProject(
                          (prev) => ({
                            ...prev,
                            chapters: prev.chapters.map((c) => ({ ...c, collapsed: nextCollapsed })),
                          }),
                          false
                        );
                        notify(
                          'info',
                          nextCollapsed ? 'All chapters minimized' : 'All chapters expanded'
                        );
                      }}
                      aria-label={allCollapsed ? 'Expand all chapters' : 'Minimize all chapters'}
                      title={allCollapsed ? 'Expand all chapters' : 'Minimize all chapters'}
                      className="btn-press rounded-md p-1.5 text-[#4B525C] hover:bg-[#F1F2F5] hover:text-[#111315]"
                    >
                      {allCollapsed ? (
                        <ChevronsUpDown className="h-3.5 w-3.5" strokeWidth={1.75} />
                      ) : (
                        <ChevronsDownUp className="h-3.5 w-3.5" strokeWidth={1.75} />
                      )}
                    </button>
                  );
                })()}
                <button
                  type="button"
                  onClick={handleAddChapter}
                  aria-label="New chapter with title page"
                  title="New chapter (with title page)"
                  className="btn-press inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-1 text-[11px] font-medium text-[#4B525C] hover:bg-[#F1F2F5] hover:text-[#111315]"
                >
                  <Layers className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Chapter
                </button>
                <button
                  type="button"
                  onClick={handleAddBlankPage}
                  aria-label="Add blank page"
                  title="Add blank page"
                  className="btn-press rounded-md p-1.5 text-[#4B525C] hover:bg-[#F1F2F5] hover:text-[#111315]"
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  onClick={() => setMobilePanel('none')}
                  aria-label="Close chapters panel"
                  className="btn-press rounded-md p-1.5 text-[#4B525C] hover:bg-[#F1F2F5] lg:hidden"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {selectedPageIds.size > 0 && (
              <div className="flex items-center justify-between gap-1.5 border-b border-[#DBEAFE] bg-[#EFF6FF] px-3 py-1.5 text-[11px]">
                <span className="font-medium text-[#1E3A8A] tabular-nums">
                  {selectedPageIds.size} selected
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleAutoAdjustScope('selected')}
                    className="btn-press inline-flex items-center gap-1 rounded bg-[#1D4ED8] px-2 py-0.5 text-[10.5px] font-medium text-white hover:bg-[#1E40AF]"
                  >
                    <RefreshCw className="h-2.5 w-2.5" strokeWidth={2} />
                    Adjust
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedPageIds(new Set())}
                    className="btn-press rounded px-1.5 py-0.5 text-[10.5px] font-medium text-[#1D4ED8] hover:bg-[#DBEAFE]"
                  >
                    Clear
                  </button>
                </div>
              </div>
            )}

            <div className="thin-scroll flex-1 space-y-2.5 overflow-y-auto p-2.5">
              {sidebarRuns.runs.map((run) => {
                const ch = run.chapter;
                const isChCollapsed = Boolean(ch.collapsed);
                const hasActivePageInRun = run.items.some((item) => item.globalIdx === activePageIndex);
                const cIdx = project.chapters.findIndex((c) => c.id === ch.id);
                const chSections = ch.sections ?? [];
                const allChPagesCount = project.pages.filter((p) => p.chapterId === ch.id).length;
                const placedInCh = project.pages
                  .filter((p) => p.chapterId === ch.id)
                  .reduce(
                    (acc, page) => acc + page.elements.filter((el) => el.type === 'photo' && el.assetId).length,
                    0
                  );
                const isChDropTarget = dragOverChapterId === ch.id && draggedPageId !== null;
                const imgTargetMet = ch.targetImageCount ? placedInCh >= ch.targetImageCount : null;
                const isRenamingCh =
                  renamingTarget?.kind === 'chapter' && renamingTarget.chapterId === ch.id;

                // Group contiguous items inside this chapter run by sectionId while preserving continuous album page order
                const sectionSubRuns: {
                  key: string;
                  section: ChapterSection | null;
                  items: { page: AlbumPage; globalIdx: number }[];
                }[] = [];
                for (const item of run.items) {
                  const sec = item.page.sectionId
                    ? chSections.find((s) => s.id === item.page.sectionId) ?? null
                    : null;
                  const last = sectionSubRuns[sectionSubRuns.length - 1];
                  if (last && (last.section?.id ?? null) === (sec?.id ?? null)) {
                    last.items.push(item);
                  } else {
                    sectionSubRuns.push({
                      key: `${sec?.id ?? 'direct'}-${item.globalIdx}`,
                      section: sec,
                      items: [item],
                    });
                  }
                }

                const emptySectionsInCh = run.isFirstForChapter
                  ? chSections.filter(
                      (s) => !project.pages.some((p) => p.chapterId === ch.id && p.sectionId === s.id)
                    )
                  : [];

                return (
                  <div key={run.key} className="space-y-1.5">
                    <div
                      onDragOver={(e) => {
                        if (draggedChapterId && draggedChapterId !== ch.id) {
                          e.preventDefault();
                          e.dataTransfer.dropEffect = 'move';
                          setDragOverReorderChapterId(ch.id);
                        } else if (draggedPageId) {
                          e.preventDefault();
                          setDragOverChapterId(ch.id);
                        }
                      }}
                      onDragLeave={() => {
                        if (dragOverChapterId === ch.id) setDragOverChapterId(null);
                        if (dragOverReorderChapterId === ch.id) setDragOverReorderChapterId(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const chId = e.dataTransfer.getData('application/x-folio-chapter') || draggedChapterId;
                        const pid = e.dataTransfer.getData('application/x-folio-page') || draggedPageId;
                        setDragOverChapterId(null);
                        setDragOverReorderChapterId(null);
                        setDraggedPageId(null);
                        setDraggedChapterId(null);
                        if (chId && chId !== ch.id) {
                          handleReorderChapter(chId, ch.id);
                        } else if (pid) {
                          handleMovePageToChapter(pid, ch.id, null);
                        }
                      }}
                      className={`group flex items-start justify-between gap-0.5 rounded-md border px-1 py-1.5 transition-colors ${
                        dragOverReorderChapterId === ch.id && draggedChapterId !== ch.id
                          ? 'border-t-2 border-[#1D4ED8] bg-[#EFF6FF]'
                          : isChDropTarget
                            ? 'border-[#1D4ED8] bg-[#EFF6FF]'
                            : activeChapter?.id === ch.id && !activeSection
                              ? 'border-[#BFDBFE] bg-[#EFF6FF]/60'
                              : isChCollapsed && hasActivePageInRun
                                ? 'border-[#DBEAFE] bg-[#F8FAFF]'
                                : 'border-transparent hover:bg-[#F7F8FA]'
                      } ${draggedChapterId === ch.id ? 'opacity-45' : ''}`}
                    >
                      <button
                        type="button"
                        draggable
                        onDragStart={(e) => {
                          setDraggedChapterId(ch.id);
                          e.dataTransfer.setData('application/x-folio-chapter', ch.id);
                          e.dataTransfer.effectAllowed = 'move';
                        }}
                        onDragEnd={() => {
                          setDraggedChapterId(null);
                          setDragOverReorderChapterId(null);
                        }}
                        aria-label={`Drag to reorder chapter ${ch.title}`}
                        title="Drag to reorder chapter"
                        className="mt-0.5 shrink-0 cursor-grab rounded p-0.5 text-[#666E7A]/60 hover:bg-[#E9EBEF] hover:text-[#111315] active:cursor-grabbing"
                      >
                        <GripVertical className="h-3.5 w-3.5" strokeWidth={1.75} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleUpdateChapter(ch.id, { collapsed: !isChCollapsed })}
                        aria-expanded={!isChCollapsed}
                        aria-label={isChCollapsed ? `Expand chapter ${ch.title}` : `Minimize chapter ${ch.title}`}
                        title={isChCollapsed ? `Expand "${ch.title}"` : `Minimize "${ch.title}"`}
                        className="btn-press mt-0.5 shrink-0 rounded p-0.5 text-[#666E7A] hover:bg-[#E9EBEF] hover:text-[#111315]"
                      >
                        {isChCollapsed ? (
                          <ChevronRight className="h-3.5 w-3.5" strokeWidth={2} />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" strokeWidth={2} />
                        )}
                      </button>
                      <div className="min-w-0 flex-1">
                        {isRenamingCh ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              handleCommitInlineRename();
                            }}
                            className="flex items-center gap-1"
                          >
                            <input
                              type="text"
                              autoFocus
                              value={renamingTarget.draft}
                              onChange={(e) =>
                                setRenamingTarget((prev) =>
                                  prev ? { ...prev, draft: e.target.value } : null
                                )
                              }
                              onBlur={handleCommitInlineRename}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') setRenamingTarget(null);
                              }}
                              className="w-full rounded border border-[#1D4ED8] bg-white px-1.5 py-0.5 text-[12px] font-semibold text-[#111315] outline-none"
                            />
                            <button
                              type="submit"
                              aria-label="Save chapter name"
                              className="shrink-0 rounded p-0.5 text-[#1D4ED8] hover:bg-[#EFF6FF]"
                            >
                              <Check className="h-3 w-3" />
                            </button>
                          </form>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedChapterId(ch.id);
                              setSelectedSectionId(null);
                              setLibraryScope({ kind: 'chapter', chapterId: ch.id });
                              const firstIdx = run.items[0]?.globalIdx;
                              if (firstIdx !== undefined) {
                                setActivePageIndex(firstIdx);
                                setSelectedElementId(null);
                              }
                            }}
                            className={`block w-full truncate text-left text-[12px] font-semibold hover:text-[#1D4ED8] ${
                              activeChapter?.id === ch.id && !activeSection ? 'text-[#1D4ED8]' : 'text-[#111315]'
                            }`}
                            title={`Select chapter "${ch.title}" — imported photos will go here`}
                          >
                            {ch.title}
                            {!run.isFirstForChapter && (
                              <span className="ml-1 font-normal text-[#666E7A]">(cont.)</span>
                            )}
                          </button>
                        )}
                        {run.isFirstForChapter && (
                          <div className="font-mono text-[10px] text-[#666E7A] tabular-nums">
                            {ch.targetImageCount ? (
                              <span className={imgTargetMet ? 'text-[#067647]' : 'text-[#B54708]'}>
                                {placedInCh}/{ch.targetImageCount} img
                              </span>
                            ) : (
                              <span>{placedInCh} img</span>
                            )}{' '}
                            ·{' '}
                            {ch.targetPageCount ? (
                              <span className={allChPagesCount >= ch.targetPageCount ? 'text-[#067647]' : 'text-[#B54708]'}>
                                {allChPagesCount}/{ch.targetPageCount} pg
                              </span>
                            ) : (
                              <span>{allChPagesCount} pg</span>
                            )}
                          </div>
                        )}
                      </div>
                      {run.isFirstForChapter && !isRenamingCh && (
                        <div className="flex shrink-0 items-center gap-0.5 pt-0.5 opacity-60 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                          <button
                            type="button"
                            onClick={() =>
                              setRenamingTarget({
                                kind: 'chapter',
                                chapterId: ch.id,
                                draft: ch.title,
                              })
                            }
                            aria-label={`Rename ${ch.title}`}
                            title="Rename chapter"
                            className="rounded p-1 hover:bg-[#E9EBEF]"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleAddSectionToChapter(ch.id)}
                            aria-label={`Add section to ${ch.title}`}
                            title="Add section"
                            className="rounded p-1 hover:bg-[#E9EBEF] hover:text-[#1D4ED8]"
                          >
                            <FolderPlus className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            disabled={ch.locked}
                            onClick={() => handleRegenerateChapter(ch.id)}
                            aria-label={`Auto-adjust chapter ${ch.title}`}
                            title="Auto-adjust chapter layout"
                            className="rounded p-1 hover:bg-[#E9EBEF] hover:text-[#1D4ED8] disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <RefreshCw className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleAddPageToChapter(ch.id)}
                            aria-label={`Add page to ${ch.title}`}
                            title="Add page to this chapter"
                            className="rounded p-1 hover:bg-[#E9EBEF] hover:text-[#1D4ED8]"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleUpdateChapter(ch.id, { locked: !ch.locked })}
                            aria-label={ch.locked ? `Unlock ${ch.title}` : `Lock ${ch.title}`}
                            title={ch.locked ? 'Unlock chapter' : 'Lock chapter'}
                            className="rounded p-1 hover:bg-[#E9EBEF]"
                          >
                            {ch.locked ? (
                              <Lock className="h-3 w-3 text-[#111315]" />
                            ) : (
                              <Unlock className="h-3 w-3 text-[#666E7A]" />
                            )}
                          </button>
                          {cIdx > 0 && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleMoveChapter(ch.id, -1)}
                                aria-label={`Move ${ch.title} up`}
                                title="Move up"
                                className="rounded p-1 hover:bg-[#E9EBEF]"
                              >
                                <ArrowUp className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleMergeChapterUp(ch.id)}
                                aria-label={`Merge ${ch.title} into previous chapter`}
                                title="Merge up"
                                className="rounded p-1 hover:bg-[#E9EBEF]"
                              >
                                <Merge className="h-3 w-3" />
                              </button>
                            </>
                          )}
                          {cIdx >= 0 && cIdx < project.chapters.length - 1 && (
                            <button
                              type="button"
                              onClick={() => handleMoveChapter(ch.id, 1)}
                              aria-label={`Move ${ch.title} down`}
                              title="Move down"
                              className="rounded p-1 hover:bg-[#E9EBEF]"
                            >
                              <ArrowDown className="h-3 w-3" />
                            </button>
                          )}
                          {project.chapters.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleDeleteChapter(ch.id)}
                              aria-label={`Remove ${ch.title}`}
                              title="Remove chapter"
                              className="rounded p-1 hover:bg-[#FEF3F2] hover:text-[#B42318]"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {!isChCollapsed && (
                    <div className="space-y-2">
                      {sectionSubRuns.map((sub) => {
                        const sec = sub.section;
                        const secIdx = sec ? chSections.findIndex((s) => s.id === sec.id) : -1;
                        const secKey = sec ? `${ch.id}::${sec.id}` : '';
                        const isSecDropTarget = sec && dragOverSectionKey === secKey && draggedPageId !== null;
                        const isRenamingSec =
                          sec &&
                          renamingTarget?.kind === 'section' &&
                          renamingTarget.chapterId === ch.id &&
                          renamingTarget.sectionId === sec.id;

                        return (
                          <div
                            key={sub.key}
                            className={sec ? 'ml-2 border-l border-[#E2E5EA] pl-1.5 space-y-1' : 'space-y-1'}
                          >
                            {sec && (
                              <div
                                onDragOver={(e) => {
                                  if (draggedPageId) {
                                    e.preventDefault();
                                    setDragOverSectionKey(secKey);
                                  }
                                }}
                                onDragLeave={() => {
                                  if (dragOverSectionKey === secKey) setDragOverSectionKey(null);
                                }}
                                onDrop={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  const pid =
                                    e.dataTransfer.getData('application/x-folio-page') || draggedPageId;
                                  setDragOverSectionKey(null);
                                  setDraggedPageId(null);
                                  if (pid) handleMovePageToChapter(pid, ch.id, sec.id);
                                }}
                                className={`group/sec flex items-center justify-between gap-1 rounded border px-1 py-1 transition-colors ${
                                  isSecDropTarget
                                    ? 'border-[#1D4ED8] bg-[#EFF6FF]'
                                    : 'border-transparent hover:bg-[#F7F8FA]'
                                }`}
                              >
                                {isRenamingSec ? (
                                  <form
                                    onSubmit={(e) => {
                                      e.preventDefault();
                                      handleCommitInlineRename();
                                    }}
                                    className="flex flex-1 items-center gap-1"
                                  >
                                    <input
                                      type="text"
                                      autoFocus
                                      value={renamingTarget.draft}
                                      onChange={(e) =>
                                        setRenamingTarget((prev) =>
                                          prev ? { ...prev, draft: e.target.value } : null
                                        )
                                      }
                                      onBlur={handleCommitInlineRename}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Escape') setRenamingTarget(null);
                                      }}
                                      className="w-full rounded border border-[#1D4ED8] bg-white px-1 py-0.5 text-[11px] font-medium text-[#111315] outline-none"
                                    />
                                  </form>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedChapterId(ch.id);
                                      setSelectedSectionId(sec.id);
                                      setLibraryScope({
                                        kind: 'section',
                                        chapterId: ch.id,
                                        sectionId: sec.id,
                                      });
                                      const firstIdx = sub.items[0]?.globalIdx;
                                      if (firstIdx !== undefined) {
                                        setActivePageIndex(firstIdx);
                                        setSelectedElementId(null);
                                      }
                                    }}
                                    className={`inline-flex min-w-0 flex-1 items-center gap-1 text-left text-[11px] font-medium hover:text-[#1D4ED8] ${
                                      activeSection?.id === sec.id ? 'text-[#1D4ED8]' : 'text-[#4B525C]'
                                    }`}
                                    title={`Select section "${sec.title}" — imported photos will go here`}
                                  >
                                    <Folder className="h-3 w-3 shrink-0 opacity-70" />
                                    <span className="truncate">{sec.title}</span>
                                  </button>
                                )}

                                {!isRenamingSec && (
                                  <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover/sec:opacity-100 focus-within:opacity-100">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setRenamingTarget({
                                          kind: 'section',
                                          chapterId: ch.id,
                                          sectionId: sec.id,
                                          draft: sec.title,
                                        })
                                      }
                                      aria-label={`Rename ${sec.title}`}
                                      title="Rename section"
                                      className="rounded p-0.5 hover:bg-[#E9EBEF]"
                                    >
                                      <Pencil className="h-2.5 w-2.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleAddPageToSection(ch.id, sec.id)}
                                      aria-label={`Add page to ${sec.title}`}
                                      title="Add page to section"
                                      className="rounded p-0.5 hover:bg-[#E9EBEF] hover:text-[#1D4ED8]"
                                    >
                                      <Plus className="h-2.5 w-2.5" />
                                    </button>
                                    {secIdx > 0 && (
                                      <>
                                        <button
                                          type="button"
                                          onClick={() => handleMoveSection(ch.id, sec.id, -1)}
                                          aria-label={`Move ${sec.title} up`}
                                          title="Move up"
                                          className="rounded p-0.5 hover:bg-[#E9EBEF]"
                                        >
                                          <ArrowUp className="h-2.5 w-2.5" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleMergeSectionUp(ch.id, sec.id)}
                                          aria-label={`Merge ${sec.title} up`}
                                          title="Merge with previous section"
                                          className="rounded p-0.5 hover:bg-[#E9EBEF]"
                                        >
                                          <Merge className="h-2.5 w-2.5" />
                                        </button>
                                      </>
                                    )}
                                    {secIdx >= 0 && secIdx < chSections.length - 1 && (
                                      <button
                                        type="button"
                                        onClick={() => handleMoveSection(ch.id, sec.id, 1)}
                                        aria-label={`Move ${sec.title} down`}
                                        title="Move down"
                                        className="rounded p-0.5 hover:bg-[#E9EBEF]"
                                      >
                                        <ArrowDown className="h-2.5 w-2.5" />
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteSection(ch.id, sec.id)}
                                      aria-label={`Remove ${sec.title}`}
                                      title="Remove section"
                                      className="rounded p-0.5 hover:bg-[#FEF3F2] hover:text-[#B42318]"
                                    >
                                      <Trash2 className="h-2.5 w-2.5" />
                                    </button>
                                  </div>
                                )}
                              </div>
                            )}

                            <div className="grid grid-cols-2 gap-2 px-1">
                                {sub.items.map(({ page, globalIdx }) => {
                                const isActive = globalIdx === activePageIndex;
                                const isMultiSelected = selectedPageIds.has(page.id);
                                const isDropTarget = dragOverPageId === page.id && draggedPageId !== page.id;
                                const ar = page.trimWidthMm / page.trimHeightMm;
                                return (
                                  <button
                                    key={page.id}
                                    type="button"
                                    draggable
                                    onDragStart={(e) => {
                                      setDraggedPageId(page.id);
                                      e.dataTransfer.setData('application/x-folio-page', page.id);
                                      e.dataTransfer.effectAllowed = 'move';
                                    }}
                                    onDragEnd={() => {
                                      setDraggedPageId(null);
                                      setDragOverPageId(null);
                                      setDragOverChapterId(null);
                                      setDragOverSectionKey(null);
                                    }}
                                    onDragOver={(e) => {
                                      if (draggedPageId && draggedPageId !== page.id) {
                                        e.preventDefault();
                                        setDragOverPageId(page.id);
                                      }
                                    }}
                                    onDragLeave={() => {
                                      if (dragOverPageId === page.id) setDragOverPageId(null);
                                    }}
                                    onDrop={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      const pid = e.dataTransfer.getData('application/x-folio-page') || draggedPageId;
                                      setDragOverPageId(null);
                                      setDraggedPageId(null);
                                      if (pid && pid !== page.id) handleReorderPage(pid, page.id);
                                    }}
                                    onClick={(e) => {
                                      handleSelectPageItem(globalIdx, page, e, viewMode === 'overview');
                                    }}
                                    aria-current={isActive ? 'page' : undefined}
                                    aria-pressed={isMultiSelected || undefined}
                                    title={`Page ${globalIdx + 1} · Drag to reorder · Ctrl/Shift+Click to multi-select`}
                                    className={`btn-press group flex flex-col items-start text-left ${
                                      draggedPageId === page.id ? 'opacity-45' : ''
                                    }`}
                                  >
                                    <div
                                      data-keep-paper
                                      className={`relative w-full overflow-hidden rounded-[2px] border transition-shadow ${
                                        isDropTarget
                                          ? 'border-[#1D4ED8] ring-2 ring-[#1D4ED8]'
                                          : isMultiSelected
                                            ? 'border-[#1D4ED8] ring-2 ring-[#1D4ED8]/60'
                                            : isActive
                                              ? 'border-[#1D4ED8] ring-2 ring-[#1D4ED8]/25'
                                              : 'border-[#D5D9E0] group-hover:border-[#9CA3AF]'
                                      }`}
                                      style={{ aspectRatio: ar, backgroundColor: page.background }}
                                    >
                                      {isMultiSelected && (
                                        <span className="pointer-events-none absolute left-0.5 top-0.5 z-10 flex h-3.5 w-3.5 items-center justify-center rounded-[2px] bg-[#1D4ED8] text-white">
                                          <Check className="h-2.5 w-2.5" strokeWidth={2.5} />
                                        </span>
                                      )}
                                      {page.elements.map((el) => {
                                        if (el.type === 'photo' && el.assetId) {
                                          const a = assetMap.get(el.assetId);
                                          return (
                                            <div
                                              key={el.id}
                                              className="pointer-events-none absolute overflow-hidden bg-[#ECEEF1]"
                                              style={{
                                                left: `${(el.xMm / page.trimWidthMm) * 100}%`,
                                                top: `${(el.yMm / page.trimHeightMm) * 100}%`,
                                                width: `${(el.widthMm / page.trimWidthMm) * 100}%`,
                                                height: `${(el.heightMm / page.trimHeightMm) * 100}%`,
                                              }}
                                            >
                                              {a && <AssetThumb asset={a} fit="cover" className="h-full w-full" />}
                                            </div>
                                          );
                                        }
                                        if (el.type === 'text') {
                                          return (
                                            <div
                                              key={el.id}
                                              className="pointer-events-none absolute bg-[#111315]/25"
                                              style={{
                                                left: `${(el.xMm / page.trimWidthMm) * 100}%`,
                                                top: `${(el.yMm / page.trimHeightMm) * 100}%`,
                                                width: `${(el.widthMm / page.trimWidthMm) * 100}%`,
                                                height: `${Math.max(2, (el.heightMm / page.trimHeightMm) * 100)}%`,
                                              }}
                                            />
                                          );
                                        }
                                        return null;
                                      })}
                                      {page.locked && (
                                        <Lock className="absolute right-0.5 top-0.5 h-2.5 w-2.5 text-[#111315]" />
                                      )}
                                    </div>
                                    <span
                                      className={`mt-1 font-mono text-[10px] tabular-nums ${
                                        isActive ? 'font-medium text-[#1D4ED8]' : 'text-[#666E7A]'
                                      }`}
                                    >
                                      {globalIdx + 1}
                                      {page.kind === 'divider' ? ' · Title' : ''}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}

                      {emptySectionsInCh.map((sec) => (
                        <div key={sec.id} className="ml-2 space-y-1 border-l border-[#E2E5EA] pl-2">
                          <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-[#4B525C]">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedChapterId(ch.id);
                                setSelectedSectionId(sec.id);
                                setLibraryScope({ kind: 'section', chapterId: ch.id, sectionId: sec.id });
                              }}
                              className={`inline-flex min-w-0 items-center gap-1 truncate hover:text-[#1D4ED8] ${
                                activeSection?.id === sec.id ? 'text-[#1D4ED8]' : ''
                              }`}
                            >
                              <Folder className="h-3 w-3 shrink-0 opacity-70" />
                              <span className="truncate">{sec.title}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteSection(ch.id, sec.id)}
                              aria-label={`Remove ${sec.title}`}
                              className="rounded p-0.5 text-[#666E7A] hover:bg-[#FEF3F2] hover:text-[#B42318]"
                            >
                              <Trash2 className="h-2.5 w-2.5" />
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleAddPageToSection(ch.id, sec.id)}
                            className="flex w-full items-center justify-center gap-1 rounded-[3px] border border-dashed border-[#CBD0D8] py-1 text-[10px] font-medium text-[#666E7A] hover:border-[#1D4ED8] hover:text-[#1D4ED8]"
                          >
                            <Plus className="h-2.5 w-2.5" />
                            Add page
                          </button>
                        </div>
                      ))}
                    </div>
                    )}
                  </div>
                );
              })}

              {/* Chapters with no pages yet */}
              {sidebarRuns.emptyChapters.map((ch) => {
                const isChCollapsed = Boolean(ch.collapsed);
                return (
                <div key={ch.id} className="space-y-1.5">
                  <div
                    className={`flex items-center justify-between gap-1 rounded-md border px-1.5 py-1 transition-colors ${
                      activeChapter?.id === ch.id && !activeSection
                        ? 'border-[#BFDBFE] bg-[#EFF6FF]/60'
                        : 'border-transparent hover:bg-[#F7F8FA]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleUpdateChapter(ch.id, { collapsed: !isChCollapsed })}
                      aria-expanded={!isChCollapsed}
                      aria-label={isChCollapsed ? `Expand chapter ${ch.title}` : `Minimize chapter ${ch.title}`}
                      title={isChCollapsed ? `Expand "${ch.title}"` : `Minimize "${ch.title}"`}
                      className="btn-press shrink-0 rounded p-0.5 text-[#666E7A] hover:bg-[#E9EBEF] hover:text-[#111315]"
                    >
                      {isChCollapsed ? (
                        <ChevronRight className="h-3.5 w-3.5" strokeWidth={2} />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" strokeWidth={2} />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedChapterId(ch.id);
                        setSelectedSectionId(null);
                        setLibraryScope({ kind: 'chapter', chapterId: ch.id });
                      }}
                      title={`Select chapter "${ch.title}" — imported photos will go here`}
                      className={`min-w-0 flex-1 truncate text-left text-[12px] font-semibold hover:text-[#1D4ED8] ${
                        activeChapter?.id === ch.id && !activeSection ? 'text-[#1D4ED8]' : 'text-[#111315]'
                      }`}
                    >
                      {ch.title}
                    </button>
                    {project.chapters.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleDeleteChapter(ch.id)}
                        aria-label={`Remove ${ch.title}`}
                        title="Remove chapter"
                        className="rounded p-1 text-[#666E7A] hover:bg-[#FEF3F2] hover:text-[#B42318]"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                  {!isChCollapsed && (
                  <button
                    type="button"
                    onClick={() => handleAddPageToChapter(ch.id)}
                    className="mx-1 flex w-[calc(100%-8px)] items-center justify-center gap-1 rounded-[3px] border border-dashed border-[#CBD0D8] py-2 text-[11px] font-medium text-[#666E7A] hover:border-[#1D4ED8] hover:text-[#1D4ED8]"
                  >
                    <Plus className="h-3 w-3" />
                    Add first page
                  </button>
                  )}
                </div>
                );
              })}
            </div>

            {lastTelemetry && (
              <div className="border-t border-[#E2E5EA] bg-[#F7F8FA] px-3.5 py-2 font-mono text-[10px] text-[#4B525C] tabular-nums">
                {project.pages.length} pages · {usedAssetIds.size}/{assets.length} placed
              </div>
            )}
          </aside>

          <div className="hidden lg:flex">
            <ResizeHandle
              direction="vertical"
              onDelta={(d) => resizePanel('leftWidth', d, 180, 420)}
              onReset={() => resetPanel('leftWidth')}
              ariaLabel="Resize Pages sidebar"
            />
          </div>

          {/* CENTER LIGHT-TABLE CANVAS STAGE */}
          <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
            <main
              ref={stageRef}
              data-tour="canvas-stage"
              className={`thin-scroll relative z-0 isolate flex min-w-0 flex-1 flex-col items-center justify-center overflow-auto ${
                showGuides ? 'light-table-grid' : 'bg-[#ECEEF1]'
              }`}
            >
              {isDraggingWindow && (
                <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-[#111315]/25 backdrop-blur-[2px]">
                  <div className="rounded-lg border-2 border-dashed border-[#1D4ED8] bg-white px-10 py-8 text-center shadow-xl">
                    <Upload className="mx-auto h-7 w-7 text-[#1D4ED8]" strokeWidth={1.75} />
                    <p className="mt-2 text-[16px] font-semibold text-[#111315]">Drop images, folders, or ZIP archives</p>
                    <p className="mt-1 text-[12px] text-[#4B525C]">Original files remain untouched and stored locally.</p>
                  </div>
                </div>
              )}



              {project.pages.length === 0 ? (
                <div className="flex max-w-md flex-col items-center px-6 text-center">
                  <div className="page-shadow mb-5 flex h-20 w-28 items-center justify-center rounded-[2px] border border-dashed border-[#9CA3AF] bg-white">
                    <Plus className="h-5 w-5 text-[#666E7A]" strokeWidth={1.5} />
                  </div>

                  <h1 className="text-balance text-[22px] font-semibold tracking-[-0.025em] text-[#111315]">
                    No pages on the timeline yet
                  </h1>
                  <p className="mt-2 text-[13px] leading-relaxed text-[#4B525C]">
                    Select photos in the Library to compose pages automatically, or add a blank page and drag photos from the filmstrip below.
                  </p>

                  <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setWorkspace('library')}
                      className="btn-press inline-flex items-center gap-2 rounded-md bg-[#111315] px-4 py-2 text-[12px] font-medium text-white hover:bg-[#252930]"
                    >
                      <Images className="h-3.5 w-3.5" strokeWidth={1.75} />
                      Open library ({assets.length})
                    </button>
                    <button
                      type="button"
                      onClick={handleAddBlankPage}
                      className="btn-press inline-flex items-center gap-2 rounded-md border border-[#CBD0D8] bg-white px-4 py-2 text-[12px] font-medium text-[#111315] hover:bg-[#F1F2F5]"
                    >
                      <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                      Add blank page
                    </button>
                  </div>
                </div>
              ) : viewMode === 'overview' ? (
                <div className="flex w-full max-w-6xl flex-col self-stretch p-6 lg:p-8">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[11px] text-[#4B525C] tabular-nums">
                      {selectedPageIds.size > 0
                        ? `${selectedPageIds.size} of ${project.pages.length} selected`
                        : `${project.pages.length} pages · Ctrl/Shift+Click to select multiple`}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {selectedPageIds.size > 0 ? (
                        <>
                          <button
                            type="button"
                            onClick={() => handleAutoAdjustScope('selected')}
                            className="btn-press inline-flex items-center gap-1.5 rounded-md bg-[#111315] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#252930]"
                          >
                            <RefreshCw className="h-3 w-3" strokeWidth={2} />
                            Auto-adjust selected ({selectedPageIds.size})
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedPageIds(new Set())}
                            className="btn-press rounded-md border border-[#E2E5EA] bg-white px-2.5 py-1 text-[11px] font-medium text-[#4B525C] hover:bg-[#F1F2F5]"
                          >
                            Clear
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedPageIds(
                                new Set(project.pages.filter((p) => p.kind === 'content' && !p.locked).map((p) => p.id))
                              )
                            }
                            className="btn-press rounded-md border border-[#E2E5EA] bg-white px-2.5 py-1 text-[11px] font-medium text-[#4B525C] hover:bg-[#F1F2F5]"
                          >
                            Select unlocked
                          </button>
                          <button
                            type="button"
                            disabled={assets.length === 0 || isSolving}
                            onClick={() => handleAutoAdjustScope('album')}
                            className="btn-press inline-flex items-center gap-1.5 rounded-md border border-[#E2E5EA] bg-white px-2.5 py-1 text-[11px] font-medium text-[#111315] hover:bg-[#F1F2F5] disabled:opacity-45"
                          >
                            <RefreshCw className="h-3 w-3" strokeWidth={1.75} />
                            Auto-adjust album
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="grid w-full grid-cols-2 gap-6 sm:grid-cols-3 lg:grid-cols-4">
                  {project.pages.map((page, idx) => {
                    const isDropTarget = dragOverPageId === page.id && draggedPageId !== page.id;
                    const isMultiSelected = selectedPageIds.has(page.id);
                    return (
                      <button
                        key={page.id}
                        type="button"
                        draggable
                        onDragStart={(e) => {
                          setDraggedPageId(page.id);
                          e.dataTransfer.setData('application/x-folio-page', page.id);
                          e.dataTransfer.effectAllowed = 'move';
                        }}
                        onDragEnd={() => {
                          setDraggedPageId(null);
                          setDragOverPageId(null);
                        }}
                        onDragOver={(e) => {
                          if (draggedPageId && draggedPageId !== page.id) {
                            e.preventDefault();
                            setDragOverPageId(page.id);
                          }
                        }}
                        onDragLeave={() => {
                          if (dragOverPageId === page.id) setDragOverPageId(null);
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          const pid = e.dataTransfer.getData('application/x-folio-page') || draggedPageId;
                          setDragOverPageId(null);
                          setDraggedPageId(null);
                          if (pid && pid !== page.id) handleReorderPage(pid, page.id);
                        }}
                        onClick={(e) => {
                          handleSelectPageItem(idx, page, e, true);
                        }}
                        aria-pressed={isMultiSelected || undefined}
                        title={`Page ${idx + 1} · Drag to reorder · Ctrl/Shift+Click to select`}
                        className={`btn-press group flex flex-col items-start text-left ${
                          draggedPageId === page.id ? 'opacity-45' : ''
                        }`}
                      >
                        <div
                          data-keep-paper
                          className={`page-shadow relative w-full overflow-hidden rounded-[2px] border transition-shadow ${
                            isDropTarget
                              ? 'border-[#1D4ED8] ring-2 ring-[#1D4ED8]'
                              : isMultiSelected
                                ? 'border-[#1D4ED8] ring-2 ring-[#1D4ED8]/65'
                                : idx === activePageIndex
                                  ? 'border-[#1D4ED8] ring-2 ring-[#1D4ED8]/25'
                                  : 'border-transparent group-hover:ring-1 group-hover:ring-[#9CA3AF]'
                          }`}
                          style={{
                            aspectRatio: page.trimWidthMm / page.trimHeightMm,
                            backgroundColor: page.background,
                          }}
                        >
                          {isMultiSelected && (
                            <span className="pointer-events-none absolute left-1 top-1 z-10 flex h-4 w-4 items-center justify-center rounded-[2px] bg-[#1D4ED8] text-white shadow-sm">
                              <Check className="h-3 w-3" strokeWidth={2.5} />
                            </span>
                          )}
                          {page.elements.map((el) => {
                            if (el.type === 'photo' && el.assetId) {
                              const a = assetMap.get(el.assetId);
                              if (!a) return null;
                              const thumbBorderPx = el.style.borderWidthMm && el.style.borderWidthMm > 0
                                ? Math.max(1, el.style.borderWidthMm * 0.55)
                                : 0;
                              const thumbPadPct = el.style.framePaddingMm ? Math.min(8, el.style.framePaddingMm * 0.4) : 0;
                              return (
                                <div
                                  key={el.id}
                                  className="pointer-events-none absolute overflow-hidden"
                                  style={{
                                    left: `${(el.xMm / page.trimWidthMm) * 100}%`,
                                    top: `${(el.yMm / page.trimHeightMm) * 100}%`,
                                    width: `${(el.widthMm / page.trimWidthMm) * 100}%`,
                                    height: `${(el.heightMm / page.trimHeightMm) * 100}%`,
                                    padding: thumbPadPct ? `${thumbPadPct}%` : undefined,
                                    backgroundColor:
                                      el.style.frameBackgroundColor && el.style.frameBackgroundColor !== 'transparent'
                                        ? el.style.frameBackgroundColor
                                        : undefined,
                                    border: thumbBorderPx
                                      ? `${thumbBorderPx}px ${el.style.borderStyle ?? 'solid'} ${el.style.borderColor || '#CBD0D8'}`
                                      : undefined,
                                  }}
                                >
                                  <AssetThumb
                                    asset={a}
                                    crop={el.crop}
                                    fit={el.crop || el.fitMode === 'cover' ? 'cover' : 'contain'}
                                    className="h-full w-full"
                                  />
                                </div>
                              );
                            }
                            if (el.type === 'text' && el.text) {
                              return (
                                <div
                                  key={el.id}
                                  className="pointer-events-none absolute overflow-hidden text-[6px] leading-tight"
                                  style={{
                                    left: `${(el.xMm / page.trimWidthMm) * 100}%`,
                                    top: `${(el.yMm / page.trimHeightMm) * 100}%`,
                                    width: `${(el.widthMm / page.trimWidthMm) * 100}%`,
                                    height: `${(el.heightMm / page.trimHeightMm) * 100}%`,
                                    color: el.text.color,
                                    fontFamily: `"${el.text.fontFamily}", sans-serif`,
                                  }}
                                >
                                  {el.text.content}
                                </div>
                              );
                            }
                            return null;
                          })}
                          <PageFrameOverlay
                            frame={page.frame}
                            widthMm={page.trimWidthMm}
                            heightMm={page.trimHeightMm}
                            scalePxPerMm={0.55}
                          />
                        </div>
                        <span className="mt-2 font-mono text-[11px] text-[#4B525C] tabular-nums">
                          Page {idx + 1}
                          {page.fullBleed ? ' · Bleed' : ''}
                          {page.kind === 'divider' ? ' · Title' : ''}
                          {page.locked ? ' · Locked' : ''}
                        </span>
                      </button>
                    );
                  })}
                  </div>
                </div>
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center p-6 sm:p-8">
                  <div className={`relative flex ${viewMode === 'spread' ? 'page-shadow-spread' : 'page-shadow'}`}>
                    {leftSpreadPage && (
                      <PageCanvas
                        page={leftSpreadPage}
                        pageNumber={spreadStartIdx + 1}
                        settings={project.settings}
                        assetMap={assetMap}
                        scalePxPerMm={scalePxPerMm}
                        showGuides={showGuides}
                        isActivePage={activePageIndex === spreadStartIdx}
                        selectedElementId={selectedElementId}
                        croppingElementId={croppingElementId}
                        onSetCroppingElementId={setCroppingElementId}
                        onSelectPage={() => setActivePageIndex(spreadStartIdx)}
                        onSelectElement={setSelectedElementId}
                        onUpdateElement={handleUpdateElement}
                        onDropAssetOnPage={(assetId, xMm, yMm) =>
                          handleDropAssetOnPage(leftSpreadPage.id, assetId, xMm, yMm)
                        }
                        onReplaceElementAsset={handleReplaceElementAsset}
                        onSwapPhotoElements={handleSwapPhotoElements}
                      />
                    )}
                    {viewMode === 'spread' && rightSpreadPage && (
                      <>
                        <div
                          className="spine-crease pointer-events-none absolute bottom-0 top-0 z-20 w-8"
                          style={{ left: '50%', transform: 'translateX(-50%)' }}
                        />
                        <PageCanvas
                          page={rightSpreadPage}
                          pageNumber={spreadStartIdx + 2}
                          settings={project.settings}
                          assetMap={assetMap}
                          scalePxPerMm={scalePxPerMm}
                          showGuides={showGuides}
                          isActivePage={activePageIndex === spreadStartIdx + 1}
                          selectedElementId={selectedElementId}
                          croppingElementId={croppingElementId}
                          onSetCroppingElementId={setCroppingElementId}
                          onSelectPage={() => setActivePageIndex(spreadStartIdx + 1)}
                          onSelectElement={setSelectedElementId}
                          onUpdateElement={handleUpdateElement}
                          onDropAssetOnPage={(assetId, xMm, yMm) =>
                            handleDropAssetOnPage(rightSpreadPage.id, assetId, xMm, yMm)
                          }
                          onReplaceElementAsset={handleReplaceElementAsset}
                          onSwapPhotoElements={handleSwapPhotoElements}
                        />
                      </>
                    )}
                  </div>
                </div>
              )}
            </main>

            {/* Docked Canvas Proof Toolbar */}
            {project.pages.length > 0 && (
              <div data-tour="canvas-toolbar" className="flex min-h-[42px] shrink-0 items-center justify-between gap-2 overflow-x-auto border-t border-[#E2E5EA] bg-white px-2.5 py-1 sm:px-4">
                {/* Left: Mobile panel toggles + View mode switcher */}
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setMobilePanel((p) => (p === 'pages' ? 'none' : 'pages'))}
                    aria-label="Toggle chapters and pages panel"
                    className={`btn-press inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-1 text-[11px] font-medium lg:hidden ${
                      mobilePanel === 'pages'
                        ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                        : 'border-[#E2E5EA] text-[#4B525C]'
                    }`}
                  >
                    <PanelLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span className="hidden sm:inline">Pages</span>
                  </button>
                  <div className="flex items-center gap-0.5 rounded-md bg-[#F1F2F5] p-0.5">
                    {(
                      [
                        ['single', 'Single', Square],
                        ['spread', 'Spread', Columns2],
                        ['overview', 'Overview', Grid],
                      ] as const
                    ).map(([id, label, Icon]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setViewMode(id)}
                        className={`btn-press inline-flex items-center gap-1 whitespace-nowrap rounded px-2 py-1 text-[11px] font-medium sm:gap-1.5 sm:px-2.5 ${
                          viewMode === id ? 'bg-white text-[#111315] shadow-xs' : 'text-[#4B525C] hover:text-[#111315]'
                        }`}
                      >
                        <Icon className="h-3 w-3" strokeWidth={1.75} />
                        <span className="hidden sm:inline">{label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Center: Page navigation */}
                <div className="flex shrink-0 items-center gap-1 sm:gap-2">
                  <button
                    type="button"
                    disabled={activePageIndex <= 0}
                    onClick={() => {
                      const step = viewMode === 'spread' ? 2 : 1;
                      setActivePageIndex((i) => Math.max(0, i - step));
                      setSelectedElementId(null);
                    }}
                    aria-label="Previous page"
                    className="btn-press rounded-md p-1 text-[#4B525C] hover:bg-[#F1F2F5] hover:text-[#111315]"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="min-w-[60px] text-center font-mono text-[11px] text-[#111315] tabular-nums sm:min-w-[84px]">
                    {viewMode === 'spread' && rightSpreadPage
                      ? `${spreadStartIdx + 1}–${spreadStartIdx + 2}/${project.pages.length}`
                      : `${activePageIndex + 1}/${project.pages.length}`}
                  </span>
                  <button
                    type="button"
                    disabled={
                      viewMode === 'spread'
                        ? spreadStartIdx + 2 >= project.pages.length
                        : activePageIndex + 1 >= project.pages.length
                    }
                    onClick={() => {
                      const step = viewMode === 'spread' ? 2 : 1;
                      setActivePageIndex((i) => Math.min(project.pages.length - 1, i + step));
                      setSelectedElementId(null);
                    }}
                    aria-label="Next page"
                    className="btn-press rounded-md p-1 text-[#4B525C] hover:bg-[#F1F2F5] hover:text-[#111315]"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>

                {/* Right: Guides, Zoom & Mobile Inspector toggle */}
                <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                  <button
                    type="button"
                    onClick={() => setShowGuides((v) => !v)}
                    aria-pressed={showGuides}
                    aria-label="Toggle layout guides"
                    className={`btn-press inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-1 text-[11px] font-medium sm:gap-1.5 sm:px-2.5 ${
                      showGuides
                        ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                        : 'border-[#E2E5EA] text-[#4B525C] hover:text-[#111315]'
                    }`}
                  >
                    <Eye className="h-3 w-3" strokeWidth={1.75} />
                    <span className="hidden sm:inline">Guides</span>
                  </button>

                  <div className="flex items-center gap-0.5 border-l border-[#E2E5EA] pl-1.5 sm:gap-1 sm:pl-2">
                    <button
                      type="button"
                      disabled={viewMode === 'overview'}
                      onClick={() => setZoom((z) => Math.max(0.45, Number((z - 0.15).toFixed(2))))}
                      className="btn-press rounded px-1.5 py-0.5 text-xs text-[#4B525C] hover:bg-[#F1F2F5]"
                      aria-label="Zoom out"
                    >
                      −
                    </button>
                    <button
                      type="button"
                      disabled={viewMode === 'overview'}
                      onClick={() => setZoom(1)}
                      className="w-9 text-center font-mono text-[10.5px] text-[#4B525C] tabular-nums hover:text-[#111315] sm:w-10 sm:text-[11px]"
                      title="Reset zoom (0) · Shift+Scroll or Ctrl+Scroll to zoom"
                    >
                      {Math.round(zoom * 100)}%
                    </button>
                    <button
                      type="button"
                      disabled={viewMode === 'overview'}
                      onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.15).toFixed(2))))}
                      className="btn-press rounded px-1.5 py-0.5 text-xs text-[#4B525C] hover:bg-[#F1F2F5]"
                      aria-label="Zoom in"
                    >
                      +
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setMobilePanel((p) => (p === 'inspector' ? 'none' : 'inspector'))}
                    aria-label="Toggle inspector panel"
                    className={`btn-press inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-1 text-[11px] font-medium md:hidden ${
                      mobilePanel === 'inspector'
                        ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                        : 'border-[#E2E5EA] text-[#4B525C]'
                    }`}
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span className="hidden sm:inline">Edit</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* RIGHT SIDEBAR: INSPECTOR (collapsible slide-over drawer on mobile) */}
          <div className="hidden md:flex">
            <ResizeHandle
              direction="vertical"
              onDelta={(d) => resizePanel('rightWidth', -d, 220, 460)}
              onReset={() => resetPanel('rightWidth')}
              ariaLabel="Resize Inspector panel"
            />
          </div>
          <div
            data-tour="inspector-panel"
            className={
              mobilePanel === 'inspector'
                ? 'safe-top safe-bottom fixed inset-y-0 right-0 z-40 flex h-full w-[min(340px,90vw)] flex-col bg-white shadow-2xl md:static md:z-auto md:w-auto md:shadow-none'
                : 'hidden md:flex'
            }
          >
            {mobilePanel === 'inspector' && (
              <div className="flex shrink-0 items-center justify-between border-b border-[#E2E5EA] px-4 py-2.5 md:hidden">
                <span className="text-[12px] font-semibold text-[#111315]">Inspector</span>
                <button
                  type="button"
                  onClick={() => setMobilePanel('none')}
                  aria-label="Close inspector panel"
                  className="btn-press rounded-md p-1.5 text-[#4B525C] hover:bg-[#F1F2F5]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}
            <InspectorPanel
              widthPx={panelSizes.rightWidth}
              settings={project.settings}
              allPages={project.pages}
              allChapters={project.chapters}
              activePage={activePage}
              activePageIndex={activePageIndex}
              activeChapter={activeChapter}
              selectedElement={selectedElement}
              selectedAsset={selectedAsset}
              allAssets={assets}
              onUpdateElement={handleUpdateElement}
              onDeleteElement={handleDeleteElement}
              onMoveElementToPage={handleMoveElementToPage}
              onUpdatePage={handleUpdatePage}
              onRegeneratePage={handleRegeneratePage}
              onAddTextElement={handleAddTextElement}
              onAddPageToChapter={handleAddPageToChapter}
              onMovePage={handleMovePage}
              onDeletePage={handleDeletePage}
              onDuplicatePage={handleDuplicatePage}
              onUpdateChapter={handleUpdateChapter}
              onRegenerateChapter={handleRegenerateChapter}
              onUpdateSection={handleUpdateSection}
              onAddPageToSection={handleAddPageToSection}
              onMoveSectionToChapter={handleMoveSectionToChapter}
              onUpdateAsset={handleUpdateAsset}
              onRotateAsset={handleRotateAsset}
              croppingElementId={croppingElementId}
              onSetCroppingElementId={setCroppingElementId}
              selectedPageCount={selectedPageIds.size}
              onAutoAdjustScope={handleAutoAdjustScope}
              onApplyFrameToPage={handleApplyFrameToPage}
              onApplyFrameToAllPhotos={handleApplyFrameToAllPhotos}
              onApplyPageFrameToAll={handleApplyPageFrameToAll}
              onTogglePageFullBleed={handleTogglePageFullBleed}
              onUpdateFullBleedBorder={handleUpdateFullBleedBorder}
              onAdjustPagePhotoCount={handleAdjustPagePhotoCount}
              onApplyDividerTemplate={handleApplyDividerTemplate}
              onApplyDividerTemplateToAll={handleApplyDividerTemplateToAll}
              onToggleDividerRule={handleToggleDividerRule}
              onUpdatePageTextBand={handleUpdatePageTextBand}
              onMixVarietyLayouts={handleMixVarietyLayouts}
              onNotify={(kind, msg, detail) => notify(kind, msg, detail)}
            />
          </div>
        </div>
      )}

      {/* BOTTOM PHOTO TRAY (Editor mode — context-aware) */}
      {workspace === 'editor' && (
        <PhotoTray
          assets={trayScopedAssets}
          totalAlbumAssetCount={assets.length}
          chapterAssetCount={activeChapterAssetIds.size}
          sectionAssetCount={activeSectionAssetIds.size}
          activeChapterTitle={activeChapter?.title ?? null}
          activeSectionTitle={activeSection?.title ?? null}
          scopeMode={effectiveTrayScopeMode}
          onChangeScopeMode={(mode) => setTrayScopeMode(mode)}
          pages={pageSelectOptions}
          chapters={project.chapters}
          usedAssetIds={usedAssetIds}
          selectedIds={selectedAssetIds}
          cutAssetIds={cutAssetIds}
          clipboardCount={assetClipboardCount}
          clipboardMode={assetClipboardMode}
          heightPx={panelSizes.trayHeight}
          onResizeHeight={(d) => resizePanel('trayHeight', d, 96, 360)}
          onResetHeight={() => resetPanel('trayHeight')}
          onChangeSelection={setSelectedAssetIds}
          onImportFiles={() => fileInputRef.current?.click()}
          onImportFolder={() => folderInputRef.current?.click()}
          onUpdateAsset={handleUpdateAsset}
          onDeleteAssets={handleDeleteAssets}
          onSendSelectedToPage={handleSendAssetsToPage}
          onAssignAssetsToScope={handleAssignAssetsToScope}
          onCutAssets={handleCutAssets}
          onCopyAssets={handleCopyAssets}
          onPasteAssets={handlePasteAssets}
          onPlaceAssetOnCurrentPage={(assetId) => {
            if (!activePage) {
              handleAddBlankPage();
              notify('info', 'Created blank page', 'Double-click again or drag photo onto the page.');
              return;
            }
            handleDropAssetOnPage(activePage.id, assetId, activePage.trimWidthMm / 2, activePage.trimHeightMm / 2);
          }}
          onPlaceSelectedOnCurrentPage={() => {
            const ids = Array.from(selectedAssetIds);
            if (ids.length === 0) return;
            if (!activePage) {
              handleComposeSelected(ids, 'by-folder');
              return;
            }
            const step = 12;
            ids.forEach((id, idx) => {
              handleDropAssetOnPage(
                activePage.id,
                id,
                activePage.trimWidthMm / 2 + (idx - (ids.length - 1) / 2) * step,
                activePage.trimHeightMm / 2 + (idx % 2) * 8
              );
            });
            setSelectedAssetIds(new Set());
          }}
        />
      )}

      {/* MOBILE STUDIO MENU DRAWER */}
      {mobilePanel === 'menu' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Studio menu"
          className="animate-fade-in fixed inset-0 z-50 flex lg:hidden"
        >
          <div
            aria-hidden="true"
            onClick={() => setMobilePanel('none')}
            className="fixed inset-0 bg-[#111315]/45 backdrop-blur-[1px]"
          />
          <nav className="safe-top safe-bottom relative z-10 flex h-full w-[min(300px,86vw)] flex-col bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#E2E5EA] px-4 py-3.5">
              <div className="min-w-0">
                <div className="truncate text-[14px] font-semibold text-[#111315]">{project.name}</div>
                <div className="font-mono text-[10px] text-[#666E7A] tabular-nums">
                  {project.pages.length} pages · {assets.length} photos
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobilePanel('none')}
                aria-label="Close studio menu"
                className="btn-press rounded-md p-1.5 text-[#4B525C] hover:bg-[#F1F2F5]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="thin-scroll flex-1 space-y-4 overflow-y-auto p-3">
              <div className="space-y-1">
                <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-[#666E7A]">
                  Import
                </div>
                <button
                  type="button"
                  onClick={() => { setMobilePanel('none'); fileInputRef.current?.click(); }}
                  className="btn-press flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[13px] font-medium text-[#111315] hover:bg-[#F1F2F5]"
                >
                  <Upload className="h-4 w-4 text-[#4B525C]" strokeWidth={1.75} />
                  Import photos
                </button>
                <button
                  type="button"
                  onClick={() => { setMobilePanel('none'); folderInputRef.current?.click(); }}
                  className="btn-press flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[13px] font-medium text-[#111315] hover:bg-[#F1F2F5]"
                >
                  <Folder className="h-4 w-4 text-[#4B525C]" strokeWidth={1.75} />
                  Import folder
                </button>
                <button
                  type="button"
                  onClick={() => { setMobilePanel('none'); zipInputRef.current?.click(); }}
                  className="btn-press flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[13px] font-medium text-[#111315] hover:bg-[#F1F2F5]"
                >
                  <FolderPlus className="h-4 w-4 text-[#4B525C]" strokeWidth={1.75} />
                  Import ZIP archive
                </button>
              </div>

              <div className="space-y-1 border-t border-[#E2E5EA] pt-3">
                <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-[#666E7A]">
                  Album &amp; design
                </div>
                <button
                  type="button"
                  onClick={() => { setMobilePanel('none'); setWorkspace('cover'); }}
                  className="btn-press flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[13px] font-medium text-[#111315] hover:bg-[#F1F2F5]"
                >
                  <BookOpen className="h-4 w-4 text-[#4B525C]" strokeWidth={1.75} />
                  Cover studio
                </button>
                <button
                  type="button"
                  onClick={() => { setMobilePanel('none'); setShowSettings(true); }}
                  className="btn-press flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[13px] font-medium text-[#111315] hover:bg-[#F1F2F5]"
                >
                  <SlidersHorizontal className="h-4 w-4 text-[#4B525C]" strokeWidth={1.75} />
                  Templates, fonts &amp; settings
                </button>
                <button
                  type="button"
                  onClick={() => { setMobilePanel('none'); setShowProjects(true); }}
                  className="btn-press flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[13px] font-medium text-[#111315] hover:bg-[#F1F2F5]"
                >
                  <Layers className="h-4 w-4 text-[#4B525C]" strokeWidth={1.75} />
                  Manage albums
                </button>
              </div>

              <div className="space-y-1 border-t border-[#E2E5EA] pt-3">
                <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-[#666E7A]">
                  Portable project
                </div>
                <button
                  type="button"
                  onClick={() => { setMobilePanel('none'); void handleExportFolio('save'); }}
                  className="btn-press flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[13px] font-medium text-[#111315] hover:bg-[#F1F2F5]"
                >
                  <Download className="h-4 w-4 text-[#4B525C]" strokeWidth={1.75} />
                  {isNativePlatform() ? 'Save .folio project' : 'Download .folio file'}
                </button>
                <button
                  type="button"
                  onClick={() => { setMobilePanel('none'); void handleExportFolio('share'); }}
                  className="btn-press flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[13px] font-medium text-[#111315] hover:bg-[#F1F2F5]"
                >
                  <Share2 className="h-4 w-4 text-[#4B525C]" strokeWidth={1.75} />
                  Share .folio project
                </button>
                <button
                  type="button"
                  onClick={() => { setMobilePanel('none'); folioInputRef.current?.click(); }}
                  className="btn-press flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[13px] font-medium text-[#111315] hover:bg-[#F1F2F5]"
                >
                  <Upload className="h-4 w-4 text-[#4B525C]" strokeWidth={1.75} />
                  Open .folio file
                </button>
              </div>

              <div className="space-y-1 border-t border-[#E2E5EA] pt-3">
                <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-[#666E7A]">
                  Help
                </div>
                <button
                  type="button"
                  onClick={() => { setMobilePanel('none'); handleStartTutorial(); }}
                  className="btn-press flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[13px] font-medium text-[#111315] hover:bg-[#F1F2F5]"
                >
                  <Play className="h-4 w-4 text-[#4B525C]" strokeWidth={1.75} />
                  Guided walkthrough
                </button>
                <button
                  type="button"
                  onClick={() => { setMobilePanel('none'); setShowShortcuts(true); }}
                  className="btn-press flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[13px] font-medium text-[#111315] hover:bg-[#F1F2F5]"
                >
                  <Info className="h-4 w-4 text-[#4B525C]" strokeWidth={1.75} />
                  Keyboard shortcuts
                </button>
              </div>
            </div>
          </nav>
        </div>
      )}

      {/* MODALS */}
      {showPreview && (
        <FullscreenPreview
          project={project}
          assetMap={assetMap}
          initialPageIndex={activePageIndex}
          onClose={() => setShowPreview(false)}
        />
      )}

      {showWizard && (
        <NewProjectWizard
          onClose={() => setShowWizard(false)}
          onCreate={(res) => void handleCreateFromWizard(res)}
          onNotify={(kind, msg, detail) => notify(kind, msg, detail)}
        />
      )}

      {showSettings && (
        <SettingsModal
          settings={project.settings}
          pageCount={project.pages.length}
          onClose={() => setShowSettings(false)}
          onLiveChange={handleLiveSettingsChange}
          onApply={handleApplySettings}
          onNotify={(kind, msg, detail) => notify(kind, msg, detail)}
          uiTheme={uiTheme}
          onChangeUiTheme={(mode) => {
            setUiTheme(mode);
            notify('info', `Switched to ${mode} theme`, undefined, 1500);
          }}
        />
      )}

      {showExport && (
        <ExportModal
          project={project}
          assetMap={assetMap}
          activePageIndex={activePageIndex}
          onClose={() => setShowExport(false)}
          onJumpToPage={(pageId) => {
            const idx = project.pages.findIndex((p) => p.id === pageId);
            if (idx >= 0) {
              setActivePageIndex(idx);
              setViewMode('spread');
            }
          }}
          onNotify={(kind, msg, detail) => notify(kind, msg, detail)}
        />
      )}

      {showProjects && (
        <ProjectManagerModal
          summaries={projectSummaries}
          currentProjectId={project.id}
          onClose={() => setShowProjects(false)}
          onCreateProject={handleCreateProject}
          onOpenWizard={() => {
            setShowProjects(false);
            setShowWizard(true);
          }}
          onOpenProject={handleOpenProject}
          onDuplicateProject={handleDuplicateProject}
          onDeleteProject={handleDeleteProject}
          onExportPortable={() => void handleExportFolio()}
          onImportPortable={(file) => void handleImportFolio(file)}
        />
      )}

      {pendingFolderImport && (
        <FolderImportModal
          plan={pendingFolderImport.plan}
          hasActiveProject={Boolean(project)}
          targetChapterTitle={activeChapter?.title ?? null}
          defaultMode={pendingFolderImport.defaultMode}
          onCancel={() => setPendingFolderImport(null)}
          onConfirm={(opts) => void handleConfirmFolderImport(opts)}
        />
      )}

      {showShortcuts && <ShortcutsModal onClose={() => setShowShortcuts(false)} />}

      {showTutorial && (
        <TutorialOverlay
          stepIdx={tutorialStepIdx}
          onStepChange={setTutorialStepIdx}
          onEnsureContext={handleEnsureTutorialContext}
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
        />
      )}

      {pendingCrossChapterAction && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cross-chapter-confirm-title"
          onClick={() => setPendingCrossChapterAction(null)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-[#E2E5EA] bg-white p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#FFFAEB] text-[#B54708]">
                <AlertTriangle className="h-4.5 w-4.5" strokeWidth={2} />
              </div>
              <div className="min-w-0 flex-1">
                <h2
                  id="cross-chapter-confirm-title"
                  className="text-[14px] font-semibold text-[#111315]"
                >
                  {pendingCrossChapterAction.title}
                </h2>
                <p className="mt-1.5 text-[12.5px] leading-relaxed text-[#4B525C]">
                  {pendingCrossChapterAction.message}
                </p>
              </div>
            </div>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setPendingCrossChapterAction(null);
                  notify('info', 'Move cancelled', undefined, 1600);
                }}
                className="btn-press rounded-md border border-[#CBD0D8] bg-white px-3.5 py-2 text-[12px] font-medium text-[#111315] hover:bg-[#F7F8FA]"
              >
                Cancel
              </button>
              <button
                type="button"
                autoFocus
                onClick={() => {
                  const action = pendingCrossChapterAction.onConfirm;
                  setPendingCrossChapterAction(null);
                  action();
                }}
                className="btn-press rounded-md bg-[#111315] px-3.5 py-2 text-[12px] font-medium text-white hover:bg-[#252930]"
              >
                {pendingCrossChapterAction.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* BOTTOM-RIGHT STATUS & TOAST STACK */}
      {(isImporting || isSolving || toasts.length > 0) && (
        <div
          aria-live="polite"
          className="pointer-events-none fixed bottom-16 right-5 z-50 flex flex-col items-end gap-2 sm:bottom-5"
        >
          {isImporting && importSnapshot.active ? (
            <ImportProgressBar snapshot={importSnapshot} onCancel={handleCancelImport} />
          ) : (isImporting || isSolving) ? (
            <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-[#E2E5EA] bg-white/95 px-3.5 py-1.5 text-[11px] font-medium text-[#111315] shadow-lg backdrop-blur-sm">
              <Loader2 className="h-3 w-3 animate-spin text-[#1D4ED8]" />
              <span>{isImporting ? importProgress || 'Processing photos...' : 'Optimizing page layouts...'}</span>
            </div>
          ) : null}
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`animate-toast-in pointer-events-auto flex max-w-sm items-start gap-2.5 rounded-md border px-3.5 py-2.5 text-[12px] shadow-lg ${
                t.kind === 'error'
                  ? 'border-[#FECDCA] bg-[#FEF3F2] text-[#B42318]'
                  : t.kind === 'warning'
                    ? 'border-[#FEDF89] bg-[#FFFAEB] text-[#B54708]'
                    : 'border-[#E2E5EA] bg-white text-[#111315]'
              }`}
            >
              {t.kind === 'loading' ? (
                <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-[#1D4ED8]" />
              ) : t.kind === 'success' ? (
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#067647]" />
              ) : t.kind === 'error' ? (
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B42318]" />
              ) : t.kind === 'warning' ? (
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B54708]" />
              ) : (
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#4B525C]" />
              )}
              <div className="min-w-0 flex-1">
                <div className="font-medium leading-snug">{t.message}</div>
                {t.detail && <div className="mt-0.5 text-[11px] opacity-75">{t.detail}</div>}
              </div>
              {t.kind !== 'loading' && (
                <button
                  type="button"
                  onClick={() => dismissToast(t.id)}
                  aria-label="Dismiss notification"
                  className="ml-1 shrink-0 rounded p-0.5 opacity-60 hover:opacity-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
