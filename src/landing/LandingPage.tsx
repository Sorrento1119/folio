import { useState } from 'react';
import { ArrowUpRight, BookOpen, Download, ExternalLink, Lock, Menu, X } from 'lucide-react';
import { FolioLogo } from '../components/FolioLogo';
import { FOLIO_LINKS, hasConfiguredUrl } from '../config/projectLinks';
import heroSpreadImg from '../assets/images/folio_hero_spread_1798800134203.jpg';
import deskPrintImg from '../assets/images/folio_desk_print_1798800135197.jpg';
import paperDetailImg from '../assets/images/folio_paper_detail_1798800135950.jpg';

const CAPABILITIES = [
  {
    index: '01',
    title: 'Adaptive layout engine',
    description:
      'Recursive slicing trees evaluate asymmetric grids, portrait-beside-stacked landscapes, full-width banners, and balanced rows to fill each page cleanly while preserving aspect ratios and minimum print sizes.',
    detail: 'Spacious, Balanced, and Compact density targets',
  },
  {
    index: '02',
    title: 'Lossless print-ready PDF export',
    description:
      'Original JPEG bytes and lossless PNG frames embed straight into press-ready PDFs with exact millimeter trim, bleed, safe zones, mirror binding gutters, and preflight PPI checks.',
    detail: 'A4, A5, Square 21×21, 30×30, and custom trims',
  },
  {
    index: '03',
    title: 'Progressive bulk photo import',
    description:
      'Drop hundreds of photos or nested folders. Metadata loads incrementally, lightweight thumbnails build in Web Workers, and chapters mirror your folder structure automatically.',
    detail: 'Original files stay untouched in local storage',
  },
  {
    index: '04',
    title: 'Portable .folio project archives',
    description:
      'Every album saves locally with zero lock-in. Duplicate, rename, reorganize chapters, or export a self-contained .folio file to back up or continue editing on another machine.',
    detail: 'Works offline without a server or account',
  },
] as const;

const PRIVACY_ITEMS = [
  {
    heading: 'No accounts or sign-in',
    body: 'Launch directly into your local project dashboard. There are no subscriptions, paywalls, or cloud workspaces.',
  },
  {
    heading: 'Zero photo uploads',
    body: 'Images are decoded, analyzed, laid out, and exported entirely on your device using browser-local IndexedDB storage.',
  },
  {
    heading: 'Full-resolution preservation',
    body: 'Thumbnails are generated separately for smooth scrolling and never overwrite or downscale your source photographs.',
  },
  {
    heading: 'Open-source transparency',
    body: 'Built with TypeScript, React, pdf-lib, and Capacitor. Inspect, modify, or build both the app and this website from source.',
  },
] as const;

function GitHubMark({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" />
    </svg>
  );
}

export function LandingPage() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [linkConfigModal, setLinkConfigModal] = useState<'releases' | 'repo' | null>(null);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  const repoReady = hasConfiguredUrl(FOLIO_LINKS.githubRepoUrl);
  const releasesReady = hasConfiguredUrl(FOLIO_LINKS.githubReleasesUrl);

  const renderDownloadButton = (variant: 'primary' | 'header') => {
    const className =
      variant === 'header'
        ? 'inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md bg-[#111315] px-3.5 py-1.5 text-[12.5px] font-medium text-white transition-colors hover:bg-[#252930]'
        : 'inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-md bg-[#111315] px-5 py-2.5 text-[13.5px] font-medium text-white transition-colors hover:bg-[#252930]';

    if (releasesReady) {
      return (
        <a
          href={FOLIO_LINKS.githubReleasesUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={className}
        >
          <Download className="h-4 w-4" strokeWidth={1.85} />
          {variant === 'header' ? 'Download' : 'Download releases'}
        </a>
      );
    }

    return (
      <button
        type="button"
        onClick={() => setLinkConfigModal('releases')}
        className={className}
      >
        <Download className="h-4 w-4" strokeWidth={1.85} />
        {variant === 'header' ? 'Download' : 'Download releases'}
      </button>
    );
  };

  const renderGitHubButton = (className: string, label = 'View on GitHub') => {
    if (repoReady) {
      return (
        <a
          href={FOLIO_LINKS.githubRepoUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={className}
        >
          <GitHubMark className="h-4 w-4" />
          {label}
        </a>
      );
    }

    return (
      <button
        type="button"
        onClick={() => setLinkConfigModal('repo')}
        className={className}
      >
        <GitHubMark className="h-4 w-4" />
        {label}
      </button>
    );
  };

  return (
    <div className="min-h-screen bg-white text-[#111315]">
      {/* Top Bar Contract: Brand — 4 single-line links — 1 primary action */}
      <header className="sticky top-0 z-30 border-b border-[#E2E5EA] bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex h-[58px] w-full max-w-[1240px] items-center justify-between gap-8 px-6">
          <a
            href="#top"
            className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap text-[16px] font-semibold tracking-[-0.025em] text-[#111315]"
          >
            <FolioLogo className="h-5 w-5" />
            Folio
          </a>

          <nav aria-label="Primary" className="hidden items-center gap-7 text-[13.5px] font-medium text-[#4B525C] md:flex">
            <a href="#features" className="shrink-0 whitespace-nowrap transition-colors hover:text-[#111315]">
              Features
            </a>
            <a href="#craft" className="shrink-0 whitespace-nowrap transition-colors hover:text-[#111315]">
              Print craft
            </a>
            <a href="#privacy" className="shrink-0 whitespace-nowrap transition-colors hover:text-[#111315]">
              Offline &amp; privacy
            </a>
            <a href="#downloads" className="shrink-0 whitespace-nowrap transition-colors hover:text-[#111315]">
              Downloads
            </a>
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            {renderDownloadButton('header')}
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
              className="rounded-md p-2 text-[#4B525C] hover:bg-[#F1F2F5] md:hidden"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <nav
            aria-label="Mobile navigation"
            className="border-t border-[#E2E5EA] bg-white px-6 py-3 md:hidden"
          >
            <div className="flex flex-col gap-1 text-[14px] font-medium text-[#4B525C]">
              <a href="#features" onClick={() => setMobileMenuOpen(false)} className="rounded-md px-2 py-2 hover:bg-[#F7F8FA] hover:text-[#111315]">
                Features
              </a>
              <a href="#craft" onClick={() => setMobileMenuOpen(false)} className="rounded-md px-2 py-2 hover:bg-[#F7F8FA] hover:text-[#111315]">
                Print craft
              </a>
              <a href="#privacy" onClick={() => setMobileMenuOpen(false)} className="rounded-md px-2 py-2 hover:bg-[#F7F8FA] hover:text-[#111315]">
                Offline &amp; privacy
              </a>
              <a href="#downloads" onClick={() => setMobileMenuOpen(false)} className="rounded-md px-2 py-2 hover:bg-[#F7F8FA] hover:text-[#111315]">
                Downloads
              </a>
            </div>
          </nav>
        )}
      </header>

      <main id="top">
        {/* Hero Section */}
        <section className="mx-auto w-full max-w-[1240px] px-6 pb-20 pt-14 md:pb-24 md:pt-20">
          <div className="max-w-[760px]">
            <h1 className="text-balance text-[clamp(2.25rem,4.4vw,3.65rem)] font-semibold leading-[1.06] tracking-[-0.03em] text-[#111315]">
              Open-source photobook studio built for local originals
            </h1>
            <p className="mt-5 max-w-[58ch] text-[16px] leading-[1.65] text-[#4B525C]">
              Compose chapters, adaptive spreads, and press-ready PDFs completely offline. Your photographs stay on your device at full resolution — with no accounts, subscriptions, or cloud uploads.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              {renderDownloadButton('primary')}
              {renderGitHubButton(
                'inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-md border border-[#CBD0D8] bg-white px-5 py-2.5 text-[13.5px] font-medium text-[#111315] transition-colors hover:bg-[#F7F8FA]'
              )}
            </div>

            <p className="mt-5 text-[12.5px] text-[#666E7A]">
              {FOLIO_LINKS.licenseName} · Offline-first · Desktop &amp; Android builds
            </p>
          </div>

          <figure className="mt-12 md:mt-14">
            <div className="overflow-hidden rounded-md border border-[#E2E5EA] bg-[#ECEEF1]">
              {!brokenImages.hero ? (
                <img
                  src={heroSpreadImg}
                  alt="Open archival hardcover photobook spread resting on a neutral studio table"
                  referrerPolicy="no-referrer"
                  onError={() => setBrokenImages((s) => ({ ...s, hero: true }))}
                  className="aspect-[16/9] w-full object-cover"
                />
              ) : (
                <div className="flex aspect-[16/9] w-full flex-col items-center justify-center gap-2 bg-[#ECEEF1] text-[#666E7A]">
                  <BookOpen className="h-8 w-8 opacity-40" strokeWidth={1.5} />
                  <span className="text-[13px]">Archival spread studio preview</span>
                </div>
              )}
            </div>
            <figcaption className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#666E7A]">
              <span>Full-resolution local composition with mirror binding gutters</span>
              <span className="font-mono text-[11.5px] tabular-nums">A4 Landscape · 297 × 210 mm · 3 mm bleed</span>
            </figcaption>
          </figure>
        </section>

        {/* Core Capabilities */}
        <section id="features" className="border-t border-[#E2E5EA] bg-[#F7F8FA]">
          <div className="mx-auto w-full max-w-[1240px] px-6 py-20 md:py-24">
            <div className="grid grid-cols-1 gap-10 lg:grid-cols-[320px_1fr] lg:gap-16">
              <div>
                <h2 className="text-balance text-[28px] font-semibold leading-[1.15] tracking-[-0.025em] text-[#111315]">
                  Built around real print geometry
                </h2>
                <p className="mt-3 text-[14.5px] leading-[1.65] text-[#4B525C]">
                  Every page preview, fullscreen inspection, and exported PDF shares the exact same millimeter coordinates.
                </p>
              </div>

              <div className="divide-y divide-[#E2E5EA] border-y border-[#E2E5EA]">
                {CAPABILITIES.map((cap) => (
                  <div
                    key={cap.index}
                    className="grid grid-cols-1 gap-3 py-6 sm:grid-cols-[44px_1fr] sm:gap-5"
                  >
                    <span className="font-mono text-[12.5px] font-medium text-[#666E7A] tabular-nums">
                      {cap.index}
                    </span>
                    <div>
                      <h3 className="text-[16.5px] font-semibold text-[#111315]">
                        {cap.title}
                      </h3>
                      <p className="mt-1.5 max-w-[62ch] text-[14.5px] leading-[1.6] text-[#4B525C]">
                        {cap.description}
                      </p>
                      <p className="mt-2 text-[12.5px] text-[#666E7A]">
                        {cap.detail}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Visual Showcase / Print Craft */}
        <section id="craft" className="border-t border-[#E2E5EA] bg-white">
          <div className="mx-auto w-full max-w-[1240px] px-6 py-20 md:py-24">
            <div className="max-w-[560px]">
              <h2 className="text-balance text-[28px] font-semibold leading-[1.15] tracking-[-0.025em] text-[#111315]">
                From photo folder to finished book
              </h2>
              <p className="mt-3 text-[14.5px] leading-[1.65] text-[#4B525C]">
                Organize images into chapters and collapsible sections, rotate non-destructively, inspect exact PPI warnings, and estimate print costs in your preferred currency.
              </p>
            </div>

            <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2">
              <figure>
                <div className="overflow-hidden rounded-md border border-[#E2E5EA] bg-[#ECEEF1]">
                  {!brokenImages.desk ? (
                    <img
                      src={deskPrintImg}
                      alt="Printed linen A4 landscape hardcover and open A5 portrait photography zine beside a steel ruler"
                      referrerPolicy="no-referrer"
                      onError={() => setBrokenImages((s) => ({ ...s, desk: true }))}
                      className="aspect-[4/3] w-full object-cover"
                    />
                  ) : (
                    <div className="flex aspect-[4/3] w-full items-center justify-center bg-[#ECEEF1] text-[13px] text-[#666E7A]">
                      Multiple print formats
                    </div>
                  )}
                </div>
                <figcaption className="mt-3 text-[13px] text-[#4B525C]">
                  <span className="font-semibold text-[#111315]">Exact trim presets.</span>{' '}
                  Switch cleanly between A4 landscape, A4 portrait, A5 zine, square portfolios, and custom millimeter dimensions.
                </figcaption>
              </figure>

              <figure>
                <div className="overflow-hidden rounded-md border border-[#E2E5EA] bg-[#ECEEF1]">
                  {!brokenImages.paper ? (
                    <img
                      src={paperDetailImg}
                      alt="Close-up of thick matte archival photobook pages and stitched spine binding"
                      referrerPolicy="no-referrer"
                      onError={() => setBrokenImages((s) => ({ ...s, paper: true }))}
                      className="aspect-[4/3] w-full object-cover"
                    />
                  ) : (
                    <div className="flex aspect-[4/3] w-full items-center justify-center bg-[#ECEEF1] text-[13px] text-[#666E7A]">
                      Spine and paper calibration
                    </div>
                  )}
                </div>
                <figcaption className="mt-3 text-[13px] text-[#4B525C]">
                  <span className="font-semibold text-[#111315]">Physical binding math.</span>{' '}
                  Spine width and wraparound cover exports adapt automatically to paper stock weight, page count, and binding type.
                </figcaption>
              </figure>
            </div>
          </div>
        </section>

        {/* Offline & Privacy-First Section */}
        <section id="privacy" className="border-t border-[#E2E5EA] bg-[#F7F8FA]">
          <div className="mx-auto w-full max-w-[1240px] px-6 py-20 md:py-24">
            <div className="flex items-center gap-2 text-[13px] font-medium text-[#1D4ED8]">
              <Lock className="h-3.5 w-3.5" strokeWidth={2} />
              <span>Local-first by design</span>
            </div>
            <h2 className="mt-3 max-w-[600px] text-balance text-[28px] font-semibold leading-[1.15] tracking-[-0.025em] text-[#111315]">
              Your photographs never leave your machine
            </h2>

            <div className="mt-10 grid grid-cols-1 gap-x-12 gap-y-8 sm:grid-cols-2">
              {PRIVACY_ITEMS.map((item) => (
                <div key={item.heading} className="border-t border-[#E2E5EA] pt-5">
                  <h3 className="text-[15.5px] font-semibold text-[#111315]">{item.heading}</h3>
                  <p className="mt-1.5 text-[14px] leading-[1.6] text-[#4B525C]">{item.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Downloads CTA Section */}
        <section id="downloads" className="border-t border-[#E2E5EA] bg-white">
          <div className="mx-auto flex w-full max-w-[1240px] flex-col items-start justify-between gap-8 px-6 py-20 md:flex-row md:items-center md:py-24">
            <div className="max-w-[560px]">
              <h2 className="text-balance text-[28px] font-semibold leading-[1.15] tracking-[-0.025em] text-[#111315]">
                Download Folio
              </h2>
              <p className="mt-2.5 text-[14.5px] leading-[1.65] text-[#4B525C]">
                Install the latest build from GitHub Releases or inspect the complete source repository. Both the application and this website build as independent targets.
              </p>
              {(!repoReady || !releasesReady) && (
                <p className="mt-3 text-[12.5px] text-[#666E7A]">
                  External URLs are not configured in this build yet. Set{' '}
                  <code className="rounded bg-[#F1F2F5] px-1.5 py-0.5 font-mono text-[11.5px] text-[#111315]">
                    VITE_GITHUB_REPO_URL
                  </code>{' '}
                  and{' '}
                  <code className="rounded bg-[#F1F2F5] px-1.5 py-0.5 font-mono text-[11.5px] text-[#111315]">
                    VITE_GITHUB_RELEASES_URL
                  </code>{' '}
                  before publishing.
                </p>
              )}
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-3">
              {renderDownloadButton('primary')}
              {renderGitHubButton(
                'inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-md border border-[#CBD0D8] bg-white px-5 py-2.5 text-[13.5px] font-medium text-[#111315] transition-colors hover:bg-[#F7F8FA]'
              )}
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-[#E2E5EA] bg-[#F7F8FA]">
        <div className="mx-auto flex w-full max-w-[1240px] flex-col items-start justify-between gap-4 px-6 py-8 text-[12.5px] text-[#666E7A] sm:flex-row sm:items-center">
          <div className="flex items-center gap-2 text-[#111315]">
            <FolioLogo className="h-4 w-4" />
            <span className="font-semibold">Folio</span>
            <span className="text-[#666E7A]">· {FOLIO_LINKS.licenseName}</span>
          </div>

          <div className="flex flex-wrap items-center gap-5">
            <a href="#features" className="hover:text-[#111315]">Features</a>
            <a href="#craft" className="hover:text-[#111315]">Print craft</a>
            <a href="#privacy" className="hover:text-[#111315]">Privacy</a>
            {repoReady ? (
              <a
                href={FOLIO_LINKS.githubRepoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 hover:text-[#111315]"
              >
                GitHub
                <ArrowUpRight className="h-3 w-3" />
              </a>
            ) : (
              <button type="button" onClick={() => setLinkConfigModal('repo')} className="hover:text-[#111315]">
                GitHub
              </button>
            )}
          </div>
        </div>
      </footer>

      {/* Explicit Configuration Notice Modal when GitHub URLs are not set */}
      {linkConfigModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="config-link-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#111315]/40 p-4 backdrop-blur-[1px]"
          onClick={() => setLinkConfigModal(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[440px] rounded-md border border-[#E2E5EA] bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-4">
              <h2 id="config-link-title" className="text-[16px] font-semibold text-[#111315]">
                {linkConfigModal === 'releases'
                  ? 'Releases URL not configured'
                  : 'GitHub repository URL not configured'}
              </h2>
              <button
                type="button"
                onClick={() => setLinkConfigModal(null)}
                aria-label="Close notice"
                className="rounded-md p-1 text-[#666E7A] hover:bg-[#F1F2F5] hover:text-[#111315]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2.5 text-[13.5px] leading-relaxed text-[#4B525C]">
              To avoid linking to an invented address, this site keeps external repository links as explicit settings. Add your real URL in{' '}
              <code className="rounded bg-[#F1F2F5] px-1.5 py-0.5 font-mono text-[12px] text-[#111315]">
                src/config/projectLinks.ts
              </code>{' '}
              or via environment variables:
            </p>
            <pre className="mt-3 overflow-x-auto rounded-md border border-[#E2E5EA] bg-[#F7F8FA] p-3 font-mono text-[11.5px] leading-relaxed text-[#111315]">
{`VITE_GITHUB_REPO_URL=https://github.com/ORG/REPO
VITE_GITHUB_RELEASES_URL=https://github.com/ORG/REPO/releases`}
            </pre>
            <div className="mt-5 flex items-center justify-end gap-2">
              {import.meta.env.DEV && (
                <a
                  href="/"
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#CBD0D8] bg-white px-3.5 py-1.5 text-[12px] font-medium text-[#111315] hover:bg-[#F1F2F5]"
                >
                  Open dev app
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
              <button
                type="button"
                onClick={() => setLinkConfigModal(null)}
                className="rounded-md bg-[#111315] px-4 py-1.5 text-[12px] font-medium text-white hover:bg-[#252930]"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
