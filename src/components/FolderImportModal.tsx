import { useState } from 'react';
import { Folder, FolderTree, Image as ImageIcon, Layers, X } from 'lucide-react';
import type { ChapterDividerStyle } from '../types/photobook';
import type { FolderHierarchyPlan } from '../engine/folderHierarchy';

export interface FolderImportConfirmOptions {
  albumTitle: string;
  mode: 'new-album' | 'add-to-current' | 'add-to-chapter';
  chapterDividerStyle: ChapterDividerStyle;
  sectionDividerStyle: ChapterDividerStyle;
}

interface FolderImportModalProps {
  plan: FolderHierarchyPlan;
  hasActiveProject: boolean;
  targetChapterTitle?: string | null;
  defaultMode: 'new-album' | 'add-to-current' | 'add-to-chapter';
  onCancel: () => void;
  onConfirm: (options: FolderImportConfirmOptions) => void;
}

export function FolderImportModal({
  plan,
  hasActiveProject,
  targetChapterTitle,
  defaultMode,
  onCancel,
  onConfirm,
}: FolderImportModalProps) {
  const [albumTitle, setAlbumTitle] = useState(plan.rootFolderName || 'Imported Album');
  const [mode, setMode] = useState<'new-album' | 'add-to-current' | 'add-to-chapter'>(
    hasActiveProject ? defaultMode : 'new-album'
  );
  const [chapterDividerStyle, setChapterDividerStyle] = useState<ChapterDividerStyle>('divider-page');
  const [sectionDividerStyle, setSectionDividerStyle] = useState<ChapterDividerStyle>('inline');

  const totalSections = plan.chapters.reduce((sum, ch) => sum + ch.sections.length, 0);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Import folder hierarchy"
      className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-[#111315]/50 p-4 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="animate-panel-in flex max-h-[88dvh] w-full max-w-xl flex-col overflow-hidden rounded-lg border border-[#E2E5EA] bg-white shadow-2xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-[#E2E5EA] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-[#EFF6FF] text-[#1D4ED8]">
              <FolderTree className="h-4 w-4" strokeWidth={1.75} />
            </div>
            <div>
              <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-[#111315]">
                Import folder structure
              </h2>
              <p className="font-mono text-[11px] text-[#666E7A] tabular-nums">
                {plan.chapters.length} chapter{plan.chapters.length === 1 ? '' : 's'}
                {totalSections > 0 ? ` · ${totalSections} section${totalSections === 1 ? '' : 's'}` : ''}
                {` · ${plan.totalImages} photo${plan.totalImages === 1 ? '' : 's'}`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancel folder import"
            className="rounded-md p-1.5 text-[#666E7A] hover:bg-[#F1F2F5] hover:text-[#111315]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="thin-scroll min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {hasActiveProject && (
            <div className="flex flex-wrap gap-1 rounded-md bg-[#F1F2F5] p-1">
              {targetChapterTitle && (
                <button
                  type="button"
                  onClick={() => setMode('add-to-chapter')}
                  className={`btn-press flex-1 whitespace-nowrap rounded px-2.5 py-1.5 text-[12px] font-medium ${
                    mode === 'add-to-chapter'
                      ? 'bg-white text-[#111315] shadow-xs'
                      : 'text-[#4B525C] hover:text-[#111315]'
                  }`}
                >
                  Add to {targetChapterTitle}
                </button>
              )}
              <button
                type="button"
                onClick={() => setMode('add-to-current')}
                className={`btn-press flex-1 whitespace-nowrap rounded px-2.5 py-1.5 text-[12px] font-medium ${
                  mode === 'add-to-current'
                    ? 'bg-white text-[#111315] shadow-xs'
                    : 'text-[#4B525C] hover:text-[#111315]'
                }`}
              >
                Split into chapters
              </button>
              <button
                type="button"
                onClick={() => setMode('new-album')}
                className={`btn-press flex-1 whitespace-nowrap rounded px-2.5 py-1.5 text-[12px] font-medium ${
                  mode === 'new-album'
                    ? 'bg-white text-[#111315] shadow-xs'
                    : 'text-[#4B525C] hover:text-[#111315]'
                }`}
              >
                New album
              </button>
            </div>
          )}

          {mode === 'add-to-chapter' && targetChapterTitle && (
            <p className="rounded-md border border-[#BFDBFE] bg-[#EFF6FF] px-3 py-2 text-[12px] text-[#1E3A8A]">
              All {plan.totalImages} photo{plan.totalImages === 1 ? '' : 's'} will be placed directly into <strong>{targetChapterTitle}</strong> without creating extra chapters.
            </p>
          )}

          {mode === 'new-album' && (
            <label className="block">
              <span className="text-[11px] font-medium text-[#4B525C]">Album title</span>
              <input
                type="text"
                value={albumTitle}
                onChange={(e) => setAlbumTitle(e.target.value)}
                placeholder="Album title"
                className="mt-1 w-full rounded-md border border-[#CBD0D8] px-3 py-2 text-[13px] font-medium text-[#111315] focus:border-[#1D4ED8] focus:outline-none"
              />
            </label>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="text-[11px] font-medium text-[#4B525C]">Chapter opening</span>
              <select
                value={chapterDividerStyle}
                onChange={(e) => setChapterDividerStyle(e.target.value as ChapterDividerStyle)}
                className="mt-1 w-full rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-2.5 py-1.5 text-[12px] text-[#111315]"
              >
                <option value="divider-page">Title page</option>
                <option value="inline">Inline heading</option>
                <option value="opening-spread">Opening hero photo</option>
                <option value="none">No heading</option>
              </select>
            </label>
            <label className="block">
              <span className="text-[11px] font-medium text-[#4B525C]">Section opening</span>
              <select
                value={sectionDividerStyle}
                onChange={(e) => setSectionDividerStyle(e.target.value as ChapterDividerStyle)}
                className="mt-1 w-full rounded-md border border-[#E2E5EA] bg-[#F7F8FA] px-2.5 py-1.5 text-[12px] text-[#111315]"
              >
                <option value="inline">Inline heading</option>
                <option value="divider-page">Title page</option>
                <option value="opening-spread">Opening hero photo</option>
                <option value="none">No heading</option>
              </select>
            </label>
          </div>

          {/* Detected folder hierarchy preview */}
          <div>
            <div className="mb-2 flex items-center justify-between text-[11px] font-medium text-[#4B525C]">
              <span>Detected structure (natural order)</span>
              <span className="font-mono text-[10px] text-[#666E7A] tabular-nums">
                {plan.totalFolders} folder{plan.totalFolders === 1 ? '' : 's'}
              </span>
            </div>
            <div className="rounded-md border border-[#E2E5EA] bg-[#F7F8FA] p-2.5">
              {plan.rootDirectItems.length > 0 && (
                <div className="mb-1.5 flex items-center justify-between rounded px-2 py-1 text-[12px] text-[#4B525C]">
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <ImageIcon className="h-3.5 w-3.5 shrink-0 text-[#666E7A]" />
                    Root photos (Overview)
                  </span>
                  <span className="font-mono text-[10px] text-[#666E7A] tabular-nums">
                    {plan.rootDirectItems.length}
                  </span>
                </div>
              )}

              <div className="space-y-1.5">
                {plan.chapters.map((ch) => (
                  <div key={ch.key} className="rounded-md border border-[#E2E5EA] bg-white px-2.5 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex min-w-0 items-center gap-1.5 text-[12px] font-semibold text-[#111315]">
                        <Layers className="h-3.5 w-3.5 shrink-0 text-[#1D4ED8]" strokeWidth={1.75} />
                        <span className="truncate">{ch.title}</span>
                      </span>
                      <span className="shrink-0 font-mono text-[10px] text-[#666E7A] tabular-nums">
                        {ch.totalImages} img
                      </span>
                    </div>

                    {(ch.directItems.length > 0 || ch.sections.length > 0) && (
                      <div className="mt-1.5 space-y-1 border-l border-[#E2E5EA] pl-3">
                        {ch.directItems.length > 0 && (
                          <div className="flex items-center justify-between text-[11px] text-[#666E7A]">
                            <span className="truncate">Direct photos</span>
                            <span className="font-mono text-[10px] tabular-nums">{ch.directItems.length}</span>
                          </div>
                        )}
                        {ch.sections.map((sec) => (
                          <div
                            key={sec.key}
                            className="flex items-center justify-between gap-2 text-[11px] text-[#4B525C]"
                            style={{ paddingLeft: sec.depth * 12 }}
                          >
                            <span className="inline-flex min-w-0 items-center gap-1.5">
                              <Folder className="h-3 w-3 shrink-0 text-[#666E7A]" strokeWidth={1.75} />
                              <span className="truncate">{sec.title}</span>
                            </span>
                            <span className="shrink-0 font-mono text-[10px] text-[#666E7A] tabular-nums">
                              {sec.items.length}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[#E2E5EA] bg-[#F7F8FA] px-5 py-3">
          <button
            type="button"
            onClick={onCancel}
            className="btn-press rounded-md border border-[#CBD0D8] bg-white px-3.5 py-1.5 text-[12px] font-medium text-[#111315] hover:bg-[#F1F2F5]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() =>
              onConfirm({
                albumTitle: albumTitle.trim() || plan.rootFolderName || 'Imported Album',
                mode,
                chapterDividerStyle,
                sectionDividerStyle,
              })
            }
            className="btn-press rounded-md bg-[#111315] px-4 py-1.5 text-[12px] font-medium text-white hover:bg-[#252930]"
          >
            {mode === 'new-album'
              ? 'Create album & organize'
              : mode === 'add-to-chapter' && targetChapterTitle
                ? `Add to ${targetChapterTitle}`
                : 'Import & organize'}
          </button>
        </div>
      </div>
    </div>
  );
}
