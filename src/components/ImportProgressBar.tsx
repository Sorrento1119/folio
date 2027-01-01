import { useState } from 'react';
import { ChevronDown, ChevronUp, Loader2, X } from 'lucide-react';
import type { ImportProgressSnapshot } from '../types/photobook';

interface ImportProgressBarProps {
  snapshot: ImportProgressSnapshot;
  onCancel: () => void;
  className?: string;
}

export function ImportProgressBar({ snapshot, onCancel, className = '' }: ImportProgressBarProps) {
  const [collapsed, setCollapsed] = useState(false);

  if (!snapshot.active) return null;

  const total = Math.max(1, snapshot.total);
  const doneCount =
    snapshot.phase === 'thumbnails' || snapshot.phase === 'duplicates'
      ? snapshot.thumbnailsDone
      : snapshot.metadataDone;
  const pct =
    snapshot.phase === 'expanding'
      ? 4
      : snapshot.phase === 'duplicates'
        ? 96
        : Math.max(4, Math.min(99, Math.round((doneCount / total) * 100)));

  const phaseTitle =
    snapshot.phase === 'expanding'
      ? 'Scanning files'
      : snapshot.phase === 'metadata'
        ? 'Importing metadata'
        : snapshot.phase === 'thumbnails'
          ? 'Preparing thumbnails'
          : 'Checking duplicates';

  const remaining =
    snapshot.phase === 'expanding'
      ? snapshot.total
      : Math.max(0, total - doneCount);

  if (collapsed) {
    return (
      <div
        role="status"
        aria-live="polite"
        className={`pointer-events-auto inline-flex items-center gap-1 rounded-full border border-[#E2E5EA] bg-white/95 p-1 pr-1.5 text-[11px] text-[#111315] shadow-lg backdrop-blur-sm ${className}`}
      >
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          aria-label={`Expand import progress (${pct}%, ${remaining} remaining)`}
          title="Show import details"
          className="btn-press inline-flex items-center gap-2 rounded-full px-2.5 py-1 hover:bg-[#F1F2F5]"
        >
          <Loader2 className="h-3 w-3 shrink-0 animate-spin text-[#1D4ED8]" />
          <span className="font-mono font-semibold tabular-nums">{pct}%</span>
          <span className="hidden font-mono text-[#666E7A] tabular-nums sm:inline">
            {remaining} left
          </span>
          <ChevronUp className="h-3 w-3 shrink-0 text-[#666E7A]" />
        </button>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className={`pointer-events-auto flex w-[min(320px,calc(100vw-2rem))] flex-col gap-1.5 rounded-lg border border-[#E2E5EA] bg-white/95 px-3.5 py-2.5 text-[12px] text-[#111315] shadow-lg backdrop-blur-sm ${className}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#1D4ED8]" />
          <span className="truncate font-medium">{phaseTitle}</span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            aria-label="Hide import progress to compact badge"
            title="Minimize"
            className="btn-press inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] font-medium text-[#4B525C] hover:bg-[#F1F2F5] hover:text-[#111315]"
          >
            <ChevronDown className="h-3.5 w-3.5" />
            Hide
          </button>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancel import"
            className="btn-press inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] font-medium text-[#B42318] hover:bg-[#FEF3F2]"
          >
            <X className="h-3 w-3" />
            Cancel
          </button>
        </div>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#ECEEF1]">
        <div
          className="h-full rounded-full bg-[#1D4ED8] transition-[width] duration-150 ease-out"
          style={{ width: `${pct}%` }}
        />
      </div>
      <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-[#666E7A] tabular-nums">
        <span>
          {snapshot.phase === 'expanding'
            ? snapshot.label || 'Inspecting archive...'
            : `${doneCount}/${snapshot.total} · ${remaining} left`}
        </span>
        <span>{pct}%</span>
      </div>
    </div>
  );
}
