import { useRef, useState } from 'react';
import { Copy, Download, FolderOpen, Plus, Trash2, Upload, X } from 'lucide-react';
import type { ProjectSummary } from '../types/photobook';

interface ProjectManagerModalProps {
  summaries: ProjectSummary[];
  currentProjectId: string;
  onClose: () => void;
  onCreateProject: (name: string) => void;
  onOpenWizard?: () => void;
  onOpenProject: (id: string) => void;
  onDuplicateProject: (id: string) => void;
  onDeleteProject: (id: string) => void;
  onExportPortable: () => void;
  onImportPortable: (file: File) => void;
}

export function ProjectManagerModal({
  summaries,
  currentProjectId,
  onClose,
  onCreateProject,
  onOpenWizard,
  onOpenProject,
  onDuplicateProject,
  onDeleteProject,
  onExportPortable,
  onImportPortable,
}: ProjectManagerModalProps) {
  const [newName, setNewName] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    onCreateProject(trimmed);
    setNewName('');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Local albums"
      className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-[#111315]/45 p-4 backdrop-blur-[2px] sm:p-6"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="animate-panel-in flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-[#E2E5EA] bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#E2E5EA] px-6 py-4">
          <div>
            <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-[#111315]">Albums</h2>
            <p className="mt-0.5 text-[12px] text-[#666E7A]">Stored locally in your browser and autosaved as you edit.</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close album manager"
            className="btn-press rounded-md p-2 text-[#4B525C] hover:bg-[#F1F2F5] hover:text-[#111315]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="thin-scroll flex-1 space-y-5 overflow-y-auto p-6">
          <form onSubmit={handleCreate} className="flex flex-wrap gap-2">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="New album title"
              className="min-w-[180px] flex-1 rounded-md border border-[#E2E5EA] px-3 py-2 text-[13px] text-[#111315] focus:border-[#1D4ED8] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!newName.trim()}
              className="btn-press inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-[#111315] px-4 py-2 text-[12px] font-medium text-white hover:bg-[#252930]"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={2} />
              Quick create
            </button>
            {onOpenWizard && (
              <button
                type="button"
                onClick={onOpenWizard}
                className="btn-press inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-[#CBD0D8] bg-white px-3.5 py-2 text-[12px] font-medium text-[#111315] hover:bg-[#F1F2F5]"
              >
                New album wizard
              </button>
            )}
          </form>

          <div className="divide-y divide-[#E2E5EA] border-y border-[#E2E5EA]">
            {summaries.map((s) => {
              const isCurrent = s.id === currentProjectId;
              return (
                <div key={s.id} className="flex items-center justify-between gap-4 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-[13px] font-semibold text-[#111315]">{s.name}</span>
                      {isCurrent && (
                        <>
                          <span className="text-[#CBD0D8]" aria-hidden="true">·</span>
                          <span className="text-[11px] font-medium text-[#1D4ED8]">Active</span>
                        </>
                      )}
                    </div>
                    <p className="mt-0.5 font-mono text-[11px] text-[#666E7A] tabular-nums">
                      {s.photoCount} photos · {s.pageCount} pages · {s.formatPreset} ·{' '}
                      {new Date(s.updatedAt).toLocaleDateString()}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {!isCurrent && (
                      <button
                        type="button"
                        onClick={() => onOpenProject(s.id)}
                        className="btn-press inline-flex items-center gap-1 rounded-md border border-[#E2E5EA] px-2.5 py-1 text-[12px] font-medium text-[#111315] hover:bg-[#F1F2F5]"
                      >
                        <FolderOpen className="h-3 w-3" />
                        Open
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onDuplicateProject(s.id)}
                      aria-label={`Duplicate ${s.name}`}
                      title="Duplicate album"
                      className="btn-press rounded-md p-1.5 text-[#4B525C] hover:bg-[#F1F2F5] hover:text-[#111315]"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    {summaries.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onDeleteProject(s.id)}
                        aria-label={`Delete ${s.name}`}
                        title="Delete album"
                        className="btn-press rounded-md p-1.5 text-[#4B525C] hover:bg-[#FEF3F2] hover:text-[#B42318]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-[#F7F8FA] p-4">
            <div>
              <h3 className="text-[12px] font-semibold text-[#111315]">Project file (.folio)</h3>
              <p className="mt-0.5 text-[12px] text-[#4B525C]">
                Save or open the complete album with original photos, layouts, captions, and cover settings in one .folio file.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onExportPortable}
                className="btn-press inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-[#E2E5EA] bg-white px-3 py-1.5 text-[12px] font-medium text-[#111315] hover:bg-[#F1F2F5]"
              >
                <Download className="h-3.5 w-3.5" />
                Save .folio
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="btn-press inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-[#E2E5EA] bg-white px-3 py-1.5 text-[12px] font-medium text-[#111315] hover:bg-[#F1F2F5]"
              >
                <Upload className="h-3.5 w-3.5" />
                Open .folio
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".folio,.zip"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onImportPortable(file);
                  e.target.value = '';
                }}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
