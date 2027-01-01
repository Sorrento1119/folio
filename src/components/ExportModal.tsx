import { useMemo, useState } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Download, FileImage, Info, Share2, X } from 'lucide-react';
import type { AlbumProject, ExportMode, ExportScope, PhotoAsset } from '../types/photobook';
import { exportAlbumToPdf, exportSinglePageAsImage, runPreflightValidation } from '../engine/pdfExport';
import { canShareFiles, isNativePlatform, saveBinaryFile, shareBinaryFile } from '../engine/platform';

interface ExportModalProps {
  project: AlbumProject;
  assetMap: Map<string, PhotoAsset>;
  activePageIndex: number;
  onClose: () => void;
  onJumpToPage: (pageId: string) => void;
  onNotify: (kind: 'success' | 'error' | 'info', msg: string, detail?: string) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function ExportModal({
  project,
  assetMap,
  activePageIndex,
  onClose,
  onJumpToPage,
  onNotify,
}: ExportModalProps) {
  const [mode, setMode] = useState<ExportMode>('original');
  const [scope, setScope] = useState<ExportScope>('interior');
  const [exporting, setExporting] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');

  const report = useMemo(() => runPreflightValidation(project, assetMap), [project, assetMap]);

  const handleExportPdf = async (action: 'save' | 'share' = 'save') => {
    setExporting(true);
    setProgressPct(5);
    setProgressLabel('Initializing PDF document...');
    try {
      const res = await exportAlbumToPdf(project, assetMap, mode, scope, (pct, label) => {
        setProgressPct(pct);
        setProgressLabel(label);
      });
      const blob = new Blob([res.bytes.slice()], { type: 'application/pdf' });

      const summary = [
        `${res.pageCount} pages`,
        res.directJpegEmbedded > 0 ? `${res.directJpegEmbedded} byte-exact JPEG` : null,
        res.losslessPngEmbedded > 0 ? `${res.losslessPngEmbedded} lossless PNG` : null,
        res.convertedImages > 0 ? `${res.convertedImages} converted` : null,
        formatBytes(res.bytes.byteLength),
      ]
        .filter(Boolean)
        .join(' · ');

      if (action === 'share') {
        const outcome = await shareBinaryFile(blob, res.fileName, 'application/pdf', res.fileName);
        onNotify(
          'success',
          outcome === 'shared' ? `Shared ${res.fileName}` : `Saved ${res.fileName}`,
          summary
        );
      } else {
        const saved = await saveBinaryFile(blob, res.fileName);
        onNotify(
          'success',
          saved.savedTo === 'native' ? `Saved to Documents/Folio/${saved.fileName}` : `Exported ${res.fileName}`,
          summary
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unexpected error';
      // User dismissing the native share sheet is not an error
      if (!/cancel|abort|dismiss/i.test(msg)) {
        onNotify('error', action === 'share' ? 'PDF share failed' : 'PDF export failed', msg);
      }
    } finally {
      setExporting(false);
      setProgressPct(0);
      setProgressLabel('');
    }
  };

  const handleExportCurrentImage = async (fmt: 'png' | 'jpeg') => {
    const page = project.pages[activePageIndex];
    if (!page) return;
    setExporting(true);
    setProgressLabel(`Rendering page ${activePageIndex + 1} as ${fmt.toUpperCase()}...`);
    setProgressPct(50);
    try {
      const blob = await exportSinglePageAsImage(page, activePageIndex + 1, project, assetMap, fmt, 180);
      const safe = (project.name || 'photobook').replace(/[^a-z0-9-_]+/gi, '_').toLowerCase();
      const fileName = `${safe}_page_${String(activePageIndex + 1).padStart(2, '0')}.${fmt}`;
      const saved = await saveBinaryFile(blob, fileName);
      onNotify(
        'success',
        saved.savedTo === 'native' ? `Saved to Documents/Folio/${saved.fileName}` : `Exported page ${activePageIndex + 1} as ${fmt.toUpperCase()}`,
        formatBytes(blob.size)
      );
    } catch (err) {
      onNotify('error', 'Page image export failed', err instanceof Error ? err.message : 'Error');
    } finally {
      setExporting(false);
      setProgressPct(0);
      setProgressLabel('');
    }
  };

  const showShare = canShareFiles() || isNativePlatform();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Export and preflight"
      className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-[#111315]/45 p-2.5 backdrop-blur-[2px] sm:p-6"
      onClick={(e) => !exporting && e.target === e.currentTarget && onClose()}
    >
      <div className="animate-panel-in flex max-h-[94dvh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-[#E2E5EA] bg-white shadow-2xl">
        <div className="flex shrink-0 items-center justify-between border-b border-[#E2E5EA] px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="min-w-0">
            <h2 className="text-[16px] font-semibold tracking-[-0.02em] text-[#111315] sm:text-[17px]">Export and preflight</h2>
            <p className="mt-0.5 truncate font-mono text-[11px] text-[#666E7A] tabular-nums">
              {project.settings.trimWidthMm} × {project.settings.trimHeightMm} mm · {project.settings.bleedMm} mm bleed · Spine {report.spineWidthMm.toFixed(2)} mm
            </p>
          </div>
          <button
            type="button"
            disabled={exporting}
            onClick={onClose}
            aria-label="Close export dialog"
            className="btn-press ml-2 shrink-0 rounded-md p-2 text-[#4B525C] hover:bg-[#F1F2F5] hover:text-[#111315]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="thin-scroll grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-[1fr_340px] lg:overflow-hidden">
          <div className="thin-scroll space-y-6 p-4 sm:p-6 lg:overflow-y-auto">
            <div>
              <h3 className="text-[12px] font-semibold text-[#111315]">Quality mode</h3>
              <div className="mt-2.5 space-y-2">
                {(
                  [
                    {
                      id: 'original' as const,
                      title: 'Original quality',
                      desc: 'Direct JPEG and lossless PNG embedding. Zero re-encoding or resizing.',
                    },
                    {
                      id: 'professional' as const,
                      title: 'Print proof',
                      desc: '300 PPI checks with MediaBox, TrimBox, BleedBox, and mirrored gutters.',
                    },
                    {
                      id: 'sharing' as const,
                      title: 'Compact sharing',
                      desc: 'Downsamples images to 1600 px long edge (JPEG 80) for screen review.',
                    },
                  ] as const
                ).map((item) => {
                  const active = mode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setMode(item.id)}
                      className={`btn-press flex w-full flex-col rounded-md border px-4 py-3 text-left ${
                        active
                          ? 'border-[#1D4ED8] bg-[#EFF6FF]/60 ring-1 ring-[#1D4ED8]/20'
                          : 'border-[#E2E5EA] hover:border-[#CBD0D8]'
                      }`}
                    >
                      <span className="text-[13px] font-semibold text-[#111315]">{item.title}</span>
                      <span className="mt-0.5 text-[12px] text-[#4B525C]">{item.desc}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <h3 className="text-[12px] font-semibold text-[#111315]">Export scope</h3>
              <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {(
                  [
                    { id: 'interior', label: 'Interior pages' },
                    { id: 'spreads', label: 'Double spreads' },
                    { id: 'cover-front', label: 'Front cover' },
                    { id: 'cover-back', label: 'Back cover' },
                    { id: 'cover-wraparound', label: 'Wraparound cover' },
                    { id: 'all-bundle', label: 'Cover + interior' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setScope(opt.id)}
                    className={`btn-press rounded-md border px-3 py-2 text-[12px] font-medium ${
                      scope === opt.id
                        ? 'border-[#111315] bg-[#111315] text-white'
                        : 'border-[#E2E5EA] text-[#4B525C] hover:border-[#CBD0D8] hover:text-[#111315]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {project.pages[activePageIndex] && (
              <div className="border-t border-[#E2E5EA] pt-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-[12px] font-semibold text-[#111315]">Current page image</h3>
                    <p className="mt-0.5 text-[12px] text-[#666E7A]">
                      Export page {activePageIndex + 1} standalone at 180 PPI.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={exporting}
                      onClick={() => handleExportCurrentImage('png')}
                      className="btn-press inline-flex items-center gap-1.5 rounded-md border border-[#E2E5EA] px-3 py-1.5 text-[12px] font-medium text-[#111315] hover:bg-[#F1F2F5]"
                    >
                      <FileImage className="h-3.5 w-3.5" strokeWidth={1.75} />
                      PNG
                    </button>
                    <button
                      type="button"
                      disabled={exporting}
                      onClick={() => handleExportCurrentImage('jpeg')}
                      className="btn-press inline-flex items-center gap-1.5 rounded-md border border-[#E2E5EA] px-3 py-1.5 text-[12px] font-medium text-[#111315] hover:bg-[#F1F2F5]"
                    >
                      <FileImage className="h-3.5 w-3.5" strokeWidth={1.75} />
                      JPEG
                    </button>
                  </div>
                </div>
              </div>
            )}

            {exporting && (
              <div className="space-y-2 border-t border-[#E2E5EA] pt-4" aria-live="polite">
                <div className="flex justify-between text-[12px] text-[#4B525C]">
                  <span>{progressLabel}</span>
                  <span className="font-mono text-[#111315] tabular-nums">{progressPct}%</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#ECEEF1]">
                  <div
                    className="h-full bg-[#1D4ED8] transition-[width] duration-150"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>
            )}
          </div>

          <div className="thin-scroll flex flex-col border-t border-[#E2E5EA] bg-[#F7F8FA] p-4 sm:p-5 lg:border-l lg:border-t-0">
            <div className="flex items-center gap-2">
              {report.isPrintReady ? (
                <CheckCircle2 className="h-4 w-4 text-[#067647]" strokeWidth={2} />
              ) : (
                <AlertCircle className="h-4 w-4 text-[#B42318]" strokeWidth={2} />
              )}
              <h3 className="text-[13px] font-semibold text-[#111315]">
                {report.isPrintReady ? 'Ready for export' : `${report.errorCount} issue(s) to fix`}
              </h3>
            </div>

            <dl className="mt-4 grid grid-cols-2 gap-y-3 border-y border-[#E2E5EA] py-3.5 text-[12px]">
              <div>
                <dt className="text-[11px] text-[#666E7A]">Direct JPEG</dt>
                <dd className="mt-0.5 font-mono font-medium text-[#111315] tabular-nums">{report.directJpegCount}</dd>
              </div>
              <div>
                <dt className="text-[11px] text-[#666E7A]">Lossless PNG</dt>
                <dd className="mt-0.5 font-mono font-medium text-[#111315] tabular-nums">{report.losslessPngCount}</dd>
              </div>
              <div>
                <dt className="text-[11px] text-[#666E7A]">Lowest / Avg PPI</dt>
                <dd className="mt-0.5 font-mono font-medium text-[#111315] tabular-nums">
                  {report.lowestPpi ?? '-'} / {report.averagePpi ?? '-'}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-[#666E7A]">Source payload</dt>
                <dd className="mt-0.5 font-mono font-medium text-[#111315] tabular-nums">
                  {formatBytes(report.totalEmbeddedBytes)}
                </dd>
              </div>
            </dl>

            <div className="thin-scroll mt-4 flex-1 space-y-2 overflow-y-auto pr-1">
              {report.issues.length === 0 ? (
                <p className="text-[12px] leading-relaxed text-[#4B525C]">
                  No overlaps, missing files, or resolution warnings across {report.pageCount} pages.
                </p>
              ) : (
                report.issues.map((issue) => (
                  <button
                    key={issue.id}
                    type="button"
                    onClick={() => {
                      if (issue.pageId) {
                        onJumpToPage(issue.pageId);
                        onClose();
                      }
                    }}
                    className="btn-press flex w-full items-start gap-2 rounded-md border border-[#E2E5EA] bg-white px-3 py-2 text-left hover:border-[#CBD0D8]"
                  >
                    {issue.severity === 'error' ? (
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B42318]" />
                    ) : issue.severity === 'warning' ? (
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B54708]" />
                    ) : (
                      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#4B525C]" />
                    )}
                    <span className="min-w-0 flex-1 text-[12px] leading-snug text-[#111315]">{issue.message}</span>
                  </button>
                ))
              )}
            </div>

            <div className="mt-4 flex flex-col gap-2 sm:flex-row lg:flex-col">
              <button
                type="button"
                disabled={exporting || project.pages.length === 0}
                onClick={() => void handleExportPdf('save')}
                className="btn-press inline-flex w-full items-center justify-center gap-2 rounded-md bg-[#111315] px-4 py-2.5 text-[13px] font-medium text-white hover:bg-[#252930]"
              >
                <Download className="h-4 w-4" strokeWidth={1.75} />
                {exporting ? 'Exporting PDF...' : isNativePlatform() ? 'Save PDF' : 'Export PDF'}
              </button>
              {showShare && (
                <button
                  type="button"
                  disabled={exporting || project.pages.length === 0}
                  onClick={() => void handleExportPdf('share')}
                  className="btn-press inline-flex w-full items-center justify-center gap-2 rounded-md border border-[#CBD0D8] bg-white px-4 py-2.5 text-[13px] font-medium text-[#111315] hover:bg-[#F1F2F5]"
                >
                  <Share2 className="h-4 w-4 text-[#4B525C]" strokeWidth={1.75} />
                  Share PDF
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
