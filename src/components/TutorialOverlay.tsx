import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, MousePointerClick, X } from 'lucide-react';

export type TourContext = 'dashboard' | 'wizard' | 'editor' | 'library';

export interface TutorialStep {
  id: string;
  section: string;
  title: string;
  description: string;
  selector?: string;
  /** Which view should be active so the real UI element is visible */
  requiredContext: TourContext;
  /** Optional interactive prompt asking the user to click the real element */
  clickPrompt?: string;
  /** If true, clicking the spotlighted element automatically advances the tour */
  advanceOnClick?: boolean;
  /** Optional selector to listen for click-to-advance if narrower than spotlight selector */
  clickSelector?: string;
}

const TUTORIAL_STEPS: TutorialStep[] = [
  {
    id: 'dashboard-new',
    section: 'Getting started',
    title: 'Click "New album" to begin',
    description:
      'All your albums live here and save automatically in your browser. Click the highlighted button to open the creation wizard.',
    selector: '[data-tour="new-album-btn"]',
    requiredContext: 'dashboard',
    clickPrompt: 'Click here',
    advanceOnClick: true,
  },
  {
    id: 'wizard-import',
    section: 'Creation wizard',
    title: 'Import your photos first',
    description:
      'When creating an album, Folio asks for your photos, folders, or ZIP archive first. Next you choose trim size, style, and chapters — starting with Chapter 1 by default. Click Next to explore the main workspace.',
    selector: '[data-tour="wizard-import-step"]',
    requiredContext: 'wizard',
  },
  {
    id: 'menu-bar',
    section: 'Main workspace',
    title: 'Top menu bar',
    description:
      'Access every command here: File (import, save/open .folio, export PDF), Edit (undo/redo, cut/copy/paste, settings), Chapter (add chapters, sections, pages, cover), Layout (auto-adjust, guides), View, and Help.',
    selector: '[data-tour="menu-bar"]',
    requiredContext: 'editor',
  },
  {
    id: 'chapters-sidebar',
    section: 'Main workspace',
    title: 'Chapters & pages sidebar',
    description:
      'New albums start with Chapter 1. Click any chapter or section to select it — photos you import while it is selected go straight into that chapter instead of creating a new one. Drag pages to reorder or use the icons to add sections and pages.',
    selector: '[data-tour="chapters-sidebar"]',
    requiredContext: 'editor',
  },
  {
    id: 'canvas-stage',
    section: 'Main workspace',
    title: 'Spread & page canvas',
    description:
      'Drag photos straight from the Filmstrip onto a page. Click any photo or text block to move, resize, edit, or lock it. Empty areas support drag-and-drop importing directly into your selected chapter.',
    selector: '[data-tour="canvas-stage"]',
    requiredContext: 'editor',
  },
  {
    id: 'canvas-toolbar',
    section: 'Main workspace',
    title: 'View, guides & zoom bar',
    description:
      'Switch between Single page, Spread, and Overview grid. Flip pages with arrows, toggle print bleed and safe margin Guides (G), and zoom in, out, or reset to 100% (0).',
    selector: '[data-tour="canvas-toolbar"]',
    requiredContext: 'editor',
  },
  {
    id: 'inspector-panel',
    section: 'Main workspace',
    title: 'Inspector panel',
    description:
      'Select nothing to customize the active page or chapter (layout templates, spacing, locking, regenerate). Select a photo or text block to adjust cropping, framing, captions, fonts, and alignment.',
    selector: '[data-tour="inspector-panel"]',
    requiredContext: 'editor',
  },
  {
    id: 'photo-tray',
    section: 'Main workspace',
    title: 'Filmstrip & photo actions',
    description:
      'Filter by Unplaced, Favorites, Hero, or Flags. Select photos to Cut (Ctrl+X), Copy (Ctrl+C), Paste (Ctrl+V), Move to another chapter/section, send To page, or double-click to place right on the current page.',
    selector: '[data-tour="photo-tray"]',
    requiredContext: 'editor',
  },
  {
    id: 'switch-library',
    section: 'Main workspace',
    title: 'Switch to the Library view',
    description:
      'Click Library in the top switcher (or press 1) to open the full contact sheet for organizing, filtering, and batch-moving photos across chapters and sections.',
    selector: '[data-tour="workspace-switcher"]',
    clickSelector: '[data-tour="library-tab"]',
    requiredContext: 'editor',
    clickPrompt: 'Click Library',
    advanceOnClick: true,
  },
  {
    id: 'library-toolbar',
    section: 'Library workspace',
    title: 'Organize, cut, copy & reuse',
    description:
      'Batch-select photos to Cut, Copy, Paste, Move to a chapter or section, or Reuse them in another chapter without duplicating underlying image files. Use Compose to generate balanced pages automatically.',
    selector: '[data-tour="library-toolbar"]',
    requiredContext: 'library',
  },
  {
    id: 'preview-export',
    section: 'Finish & export',
    title: 'Preview & export press-ready PDF',
    description:
      'Click Preview (P) to flip through your full-screen album, then Export PDF (Ctrl+E) for print-ready output with bleed, trim boxes, and preflight checks. Replay this walkthrough anytime from Help or the Dashboard.',
    selector: '[data-tour="export-actions"]',
    requiredContext: 'editor',
  },
];

interface TutorialOverlayProps {
  stepIdx: number;
  onStepChange: (nextIdx: number) => void;
  onEnsureContext: (context: TourContext) => void | Promise<void>;
  onComplete: () => void;
  onSkip: () => void;
}

export const TUTORIAL_STEP_COUNT = TUTORIAL_STEPS.length;

export function getTutorialStepIndex(stepId: string): number {
  const found = TUTORIAL_STEPS.findIndex((s) => s.id === stepId);
  return found >= 0 ? found : 0;
}

interface HighlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export function TutorialOverlay({
  stepIdx,
  onStepChange,
  onEnsureContext,
  onComplete,
  onSkip,
}: TutorialOverlayProps) {
  const [rect, setRect] = useState<HighlightRect | null>(null);
  const advanceTimerRef = useRef<number | null>(null);
  const safeIdx = Math.max(0, Math.min(TUTORIAL_STEPS.length - 1, stepIdx));
  const step = TUTORIAL_STEPS[safeIdx];
  const isFirst = safeIdx === 0;
  const isLast = safeIdx === TUTORIAL_STEPS.length - 1;

  const goToStep = useCallback(
    async (targetIdx: number) => {
      const clamped = Math.max(0, Math.min(TUTORIAL_STEPS.length - 1, targetIdx));
      const nextStep = TUTORIAL_STEPS[clamped];
      onStepChange(clamped);
      await onEnsureContext(nextStep.requiredContext);
    },
    [onEnsureContext, onStepChange]
  );

  // Ensure the initial step's required view is visible
  useEffect(() => {
    void onEnsureContext(TUTORIAL_STEPS[safeIdx].requiredContext);
    // Only when mounted
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-measure target rect whenever step changes, DOM updates, or window resizes
  useLayoutEffect(() => {
    const updateRect = () => {
      if (!step.selector) {
        setRect(null);
        return;
      }
      const el = document.querySelector(step.selector) as HTMLElement | null;
      if (!el) {
        setRect(null);
        return;
      }
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) {
        setRect(null);
        return;
      }
      const pad = 6;
      setRect({
        top: Math.max(2, r.top - pad),
        left: Math.max(2, r.left - pad),
        width: Math.min(window.innerWidth - 4, r.width + pad * 2),
        height: Math.min(window.innerHeight - 4, r.height + pad * 2),
      });
    };

    updateRect();
    // Re-check shortly after view/context switches mount new DOM nodes
    const t1 = window.setTimeout(updateRect, 80);
    const t2 = window.setTimeout(updateRect, 260);
    const t3 = window.setTimeout(updateRect, 550);

    window.addEventListener('resize', updateRect);
    window.addEventListener('scroll', updateRect, true);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      window.removeEventListener('resize', updateRect);
      window.removeEventListener('scroll', updateRect, true);
    };
  }, [step.selector, step.id]);

  // Listen for direct clicks on the highlighted element when advanceOnClick is enabled
  useEffect(() => {
    if (!step.advanceOnClick) return;
    const matchSelector = step.clickSelector || step.selector;
    if (!matchSelector) return;

    const onClickCapture = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('[data-tour-card="true"]')) return;
      if (target.closest(matchSelector)) {
        if (advanceTimerRef.current) window.clearTimeout(advanceTimerRef.current);
        advanceTimerRef.current = window.setTimeout(() => {
          if (isLast) onComplete();
          else onStepChange(Math.min(TUTORIAL_STEPS.length - 1, safeIdx + 1));
        }, 120);
      }
    };

    document.addEventListener('click', onClickCapture, true);
    return () => {
      document.removeEventListener('click', onClickCapture, true);
      if (advanceTimerRef.current) window.clearTimeout(advanceTimerRef.current);
    };
  }, [step, isLast, safeIdx, onComplete, onStepChange]);

  // For interactive click-through steps, render 4 dimmed backdrop panels around the hole
  // so the highlighted real button remains clickable!
  const allowClickThrough = Boolean(rect && step.advanceOnClick);

  // Keyboard navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onSkip();
      } else if (e.key === 'ArrowRight' && !allowClickThrough) {
        e.preventDefault();
        if (isLast) onComplete();
        else void goToStep(safeIdx + 1);
      } else if (e.key === 'ArrowLeft' && !allowClickThrough) {
        e.preventDefault();
        if (!isFirst) void goToStep(safeIdx - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [allowClickThrough, isFirst, isLast, safeIdx, goToStep, onComplete, onSkip]);

  // Compute safe popover position adjacent to the spotlighted element
  const cardW = Math.min(390, window.innerWidth - 24);
  const cardH = 236;
  let cardStyle: React.CSSProperties | undefined;

  if (rect) {
    const spaceBelow = window.innerHeight - (rect.top + rect.height);
    const spaceAbove = rect.top;
    const spaceRight = window.innerWidth - (rect.left + rect.width);
    const spaceLeft = rect.left;

    let top = window.innerHeight / 2 - cardH / 2;
    let left = window.innerWidth / 2 - cardW / 2;

    if (spaceBelow >= cardH + 18) {
      top = rect.top + rect.height + 14;
      left = Math.max(12, Math.min(window.innerWidth - cardW - 12, rect.left + rect.width / 2 - cardW / 2));
    } else if (spaceAbove >= cardH + 18) {
      top = Math.max(12, rect.top - cardH - 14);
      left = Math.max(12, Math.min(window.innerWidth - cardW - 12, rect.left + rect.width / 2 - cardW / 2));
    } else if (spaceRight >= cardW + 20) {
      left = rect.left + rect.width + 14;
      top = Math.max(12, Math.min(window.innerHeight - cardH - 12, rect.top + rect.height / 2 - cardH / 2));
    } else if (spaceLeft >= cardW + 20) {
      left = rect.left - cardW - 14;
      top = Math.max(12, Math.min(window.innerHeight - cardH - 12, rect.top + rect.height / 2 - cardH / 2));
    } else {
      top = Math.max(12, Math.min(window.innerHeight - cardH - 12, rect.top + 16));
      left = Math.max(12, Math.min(window.innerWidth - cardW - 12, window.innerWidth / 2 - cardW / 2));
    }

    cardStyle = { position: 'fixed', top, left, width: cardW };
  }

  const progressPct = ((safeIdx + 1) / TUTORIAL_STEPS.length) * 100;

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-label={`Walkthrough tutorial: ${step.title}`}
      className="pointer-events-none fixed inset-0 z-[70]"
    >
      {/* Dimmed backdrop */}
      {rect ? (
        allowClickThrough ? (
          <>
            <div
              aria-hidden="true"
              className="pointer-events-auto fixed left-0 right-0 top-0 bg-[#111315]/52 transition-all duration-200"
              style={{ height: rect.top }}
            />
            <div
              aria-hidden="true"
              className="pointer-events-auto fixed bottom-0 left-0 right-0 bg-[#111315]/52 transition-all duration-200"
              style={{ top: rect.top + rect.height }}
            />
            <div
              aria-hidden="true"
              className="pointer-events-auto fixed left-0 bg-[#111315]/52 transition-all duration-200"
              style={{ top: rect.top, height: rect.height, width: rect.left }}
            />
            <div
              aria-hidden="true"
              className="pointer-events-auto fixed right-0 bg-[#111315]/52 transition-all duration-200"
              style={{ top: rect.top, height: rect.height, left: rect.left + rect.width }}
            />
            <div
              aria-hidden="true"
              className="pointer-events-none fixed rounded-lg ring-2 ring-[#2563EB] ring-offset-2 ring-offset-transparent transition-all duration-200"
              style={{
                top: rect.top,
                left: rect.left,
                width: rect.width,
                height: rect.height,
              }}
            />
          </>
        ) : (
          <>
            <div
              aria-hidden="true"
              className="pointer-events-auto fixed inset-0 bg-transparent"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none fixed rounded-lg ring-2 ring-[#2563EB] transition-all duration-200"
              style={{
                top: rect.top,
                left: rect.left,
                width: rect.width,
                height: rect.height,
                boxShadow: '0 0 0 9999px rgba(17, 19, 21, 0.52)',
              }}
            />
          </>
        )
      ) : (
        <div
          aria-hidden="true"
          className="pointer-events-auto fixed inset-0 bg-[#111315]/55 backdrop-blur-[2px]"
        />
      )}

      {/* Tutorial Callout Card */}
      <div
        data-tour-card="true"
        className={`animate-panel-in pointer-events-auto fixed z-10 overflow-hidden rounded-lg border border-[#E2E5EA] bg-white shadow-2xl ${
          cardStyle ? '' : 'left-1/2 top-1/2 w-[min(430px,calc(100vw-24px))] -translate-x-1/2 -translate-y-1/2'
        }`}
        style={cardStyle}
      >
        <div className="h-[3px] w-full bg-[#ECEEF1]">
          <div
            className="h-full bg-[#1D4ED8] transition-all duration-200"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="p-4 sm:p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[10px] font-medium uppercase tracking-[0.06em] text-[#1D4ED8] tabular-nums">
                  {safeIdx + 1} / {TUTORIAL_STEPS.length} · {step.section}
                </span>
                {step.clickPrompt && rect && !allowClickThrough && (
                  <span className="inline-flex items-center gap-1 rounded bg-[#EFF6FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#1D4ED8]">
                    <MousePointerClick className="h-3 w-3" />
                    {step.clickPrompt}
                  </span>
                )}
              </div>
              <h2 className="mt-1 text-[15px] font-semibold tracking-[-0.02em] text-[#111315] sm:text-[16px]">
                {step.title}
              </h2>
            </div>
            <button
              type="button"
              onClick={onSkip}
              aria-label="Skip tutorial"
              title="Skip tutorial (Esc)"
              className="btn-press -mr-1 -mt-1 shrink-0 rounded-md p-1.5 text-[#666E7A] hover:bg-[#F1F2F5] hover:text-[#111315]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <p className="mt-2 text-[12.5px] leading-[1.55] text-[#4B525C] sm:text-[13px]">
            {step.description}
          </p>

          <div className="mt-4 flex items-center justify-between gap-3 border-t border-[#E2E5EA] pt-3.5">
            <button
              type="button"
              onClick={onSkip}
              className="btn-press whitespace-nowrap rounded-md px-2 py-1.5 text-[12px] font-medium text-[#666E7A] hover:bg-[#F1F2F5] hover:text-[#111315]"
            >
              Skip tutorial
            </button>

            {allowClickThrough ? (
              <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#1D4ED8]">
                <MousePointerClick className="h-3.5 w-3.5" strokeWidth={2} />
                {step.clickPrompt || 'Click highlighted button'}
              </span>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isFirst}
                  onClick={() => void goToStep(safeIdx - 1)}
                  className="btn-press inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-[#CBD0D8] bg-white px-3 py-1.5 text-[12px] font-medium text-[#111315] hover:bg-[#F1F2F5] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Back
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (isLast) onComplete();
                    else void goToStep(safeIdx + 1);
                  }}
                  className="btn-press inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-[#111315] px-3.5 py-1.5 text-[12px] font-medium text-white hover:bg-[#252930]"
                >
                  {isLast ? (
                    <>
                      <Check className="h-3.5 w-3.5" strokeWidth={2} />
                      Finish
                    </>
                  ) : (
                    <>
                      Next
                      <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
