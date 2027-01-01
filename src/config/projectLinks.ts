/**
 * Explicit external project URLs for Folio.
 * Set these via Vite environment variables (see .env.example) or edit them directly
 * before publishing. Unconfigured links stay empty strings and never use invented URLs.
 */
export interface FolioProjectLinks {
  githubRepoUrl: string;
  githubReleasesUrl: string;
  websiteUrl: string;
  licenseName: string;
}

const env =
  typeof import.meta !== 'undefined' && import.meta.env
    ? import.meta.env
    : ({} as Record<string, string | undefined>);

export const FOLIO_LINKS: FolioProjectLinks = {
  githubRepoUrl: String(env.VITE_GITHUB_REPO_URL ?? '').trim(),
  githubReleasesUrl: String(env.VITE_GITHUB_RELEASES_URL ?? '').trim(),
  websiteUrl: String(env.VITE_WEBSITE_URL ?? '').trim(),
  licenseName: 'MIT License',
};

export function hasConfiguredUrl(url: string): boolean {
  return Boolean(url && /^https?:\/\//i.test(url.trim()));
}
