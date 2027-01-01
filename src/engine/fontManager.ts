export type FontCategory = 'sans' | 'serif' | 'display' | 'handwriting' | 'mono';

export interface FontCatalogEntry {
  family: string;
  category: FontCategory;
  source: 'builtin' | 'google' | 'custom';
}

export interface StoredCustomFont {
  family: string;
  fileName: string;
  dataUrl: string;
  addedAt: number;
}

const CUSTOM_FONTS_KEY = 'folio_custom_fonts_v1';
const loadedGoogleFamilies = new Set<string>([
  'Plus Jakarta Sans',
  'Fraunces',
  'Cormorant Garamond',
  'Lora',
  'IBM Plex Mono',
]);
const registeredCustomFamilies = new Set<string>();
const fontListeners = new Set<() => void>();

export function subscribeFontChanges(cb: () => void): () => void {
  fontListeners.add(cb);
  return () => fontListeners.delete(cb);
}

function emitFontChange() {
  for (const cb of fontListeners) cb();
}

export const CURATED_GOOGLE_FONTS: FontCatalogEntry[] = [
  // Sans-serif
  { family: 'Plus Jakarta Sans', category: 'sans', source: 'builtin' },
  { family: 'Inter', category: 'sans', source: 'google' },
  { family: 'DM Sans', category: 'sans', source: 'google' },
  { family: 'Space Grotesk', category: 'sans', source: 'google' },
  { family: 'Outfit', category: 'sans', source: 'google' },
  { family: 'Bricolage Grotesque', category: 'sans', source: 'google' },
  { family: 'Nunito Sans', category: 'sans', source: 'google' },
  { family: 'Manrope', category: 'sans', source: 'google' },
  { family: 'Work Sans', category: 'sans', source: 'google' },
  { family: 'Poppins', category: 'sans', source: 'google' },
  { family: 'Montserrat', category: 'sans', source: 'google' },
  { family: 'Raleway', category: 'sans', source: 'google' },
  { family: 'Rubik', category: 'sans', source: 'google' },
  { family: 'Sora', category: 'sans', source: 'google' },
  { family: 'Figtree', category: 'sans', source: 'google' },

  // Serif
  { family: 'Fraunces', category: 'serif', source: 'builtin' },
  { family: 'Cormorant Garamond', category: 'serif', source: 'builtin' },
  { family: 'Lora', category: 'serif', source: 'builtin' },
  { family: 'Playfair Display', category: 'serif', source: 'google' },
  { family: 'DM Serif Display', category: 'serif', source: 'google' },
  { family: 'Instrument Serif', category: 'serif', source: 'google' },
  { family: 'Libre Baskerville', category: 'serif', source: 'google' },
  { family: 'Merriweather', category: 'serif', source: 'google' },
  { family: 'EB Garamond', category: 'serif', source: 'google' },
  { family: 'Bodoni Moda', category: 'serif', source: 'google' },
  { family: 'Cinzel', category: 'serif', source: 'google' },
  { family: 'Newsreader', category: 'serif', source: 'google' },
  { family: 'Spectral', category: 'serif', source: 'google' },
  { family: 'Crimson Pro', category: 'serif', source: 'google' },
  { family: 'Source Serif 4', category: 'serif', source: 'google' },

  // Display
  { family: 'Syne', category: 'display', source: 'google' },
  { family: 'Oswald', category: 'display', source: 'google' },
  { family: 'Abril Fatface', category: 'display', source: 'google' },
  { family: 'Bebas Neue', category: 'display', source: 'google' },
  { family: 'Archivo Black', category: 'display', source: 'google' },
  { family: 'Righteous', category: 'display', source: 'google' },
  { family: 'Unbounded', category: 'display', source: 'google' },
  { family: 'Young Serif', category: 'display', source: 'google' },
  { family: 'Gloock', category: 'display', source: 'google' },
  { family: 'Bungee', category: 'display', source: 'google' },
  { family: 'Shrikhand', category: 'display', source: 'google' },

  // Handwriting / Script
  { family: 'Caveat', category: 'handwriting', source: 'google' },
  { family: 'Pacifico', category: 'handwriting', source: 'google' },
  { family: 'Dancing Script', category: 'handwriting', source: 'google' },
  { family: 'Kalam', category: 'handwriting', source: 'google' },
  { family: 'Great Vibes', category: 'handwriting', source: 'google' },
  { family: 'Satisfy', category: 'handwriting', source: 'google' },
  { family: 'Permanent Marker', category: 'handwriting', source: 'google' },
  { family: 'Shadows Into Light', category: 'handwriting', source: 'google' },
  { family: 'Homemade Apple', category: 'handwriting', source: 'google' },
  { family: 'Reenie Beanie', category: 'handwriting', source: 'google' },

  // Monospace
  { family: 'IBM Plex Mono', category: 'mono', source: 'builtin' },
  { family: 'JetBrains Mono', category: 'mono', source: 'google' },
  { family: 'Space Mono', category: 'mono', source: 'google' },
  { family: 'Courier Prime', category: 'mono', source: 'google' },
  { family: 'DM Mono', category: 'mono', source: 'google' },
];

export function getCustomFonts(): StoredCustomFont[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_FONTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StoredCustomFont[]) : [];
  } catch {
    return [];
  }
}

function saveCustomFonts(list: StoredCustomFont[]): void {
  window.localStorage.setItem(CUSTOM_FONTS_KEY, JSON.stringify(list));
}

export async function loadGoogleFont(rawFamily: string): Promise<boolean> {
  const family = rawFamily.trim();
  if (!family) return false;
  if (registeredCustomFamilies.has(family) || loadedGoogleFamilies.has(family)) return true;

  const slug = encodeURIComponent(family).replace(/%20/g, '+');
  const linkId = `folio-gfont-${family.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

  return new Promise((resolve) => {
    let link = document.getElementById(linkId) as HTMLLinkElement | null;
    if (!link) {
      link = document.createElement('link');
      link.id = linkId;
      link.rel = 'stylesheet';
      link.href = `https://fonts.googleapis.com/css2?family=${slug}:ital,wght@0,400;0,500;0,600;0,700;1,400&display=swap`;
      link.onload = () => {
        loadedGoogleFamilies.add(family);
        if (document.fonts?.load) {
          void document.fonts.load(`16px "${family}"`).finally(() => {
            emitFontChange();
            resolve(true);
          });
        } else {
          emitFontChange();
          resolve(true);
        }
      };
      link.onerror = () => {
        // Fallback: try simpler request without italic/multiple weights for display fonts
        const fallbackHref = `https://fonts.googleapis.com/css2?family=${slug}&display=swap`;
        if (link && link.href !== fallbackHref) {
          link.onerror = () => resolve(false);
          link.href = fallbackHref;
        } else {
          resolve(false);
        }
      };
      document.head.appendChild(link);
    } else {
      loadedGoogleFamilies.add(family);
      resolve(true);
    }
  });
}

export function cleanFontNameFromFile(fileName: string): string {
  return fileName
    .replace(/\.(ttf|otf|woff2|woff)$/i, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || 'Custom Font';
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read font file'));
    reader.readAsDataURL(file);
  });
}

export async function importCustomFontFile(file: File, customName?: string): Promise<StoredCustomFont> {
  if (!/\.(ttf|otf|woff2|woff)$/i.test(file.name)) {
    throw new Error('Please choose a .ttf, .otf, .woff, or .woff2 font file.');
  }
  if (file.size > 4 * 1024 * 1024) {
    throw new Error('Font file must be under 4 MB to store locally.');
  }

  const family = (customName?.trim() || cleanFontNameFromFile(file.name)).replace(/['"]/g, '');
  const dataUrl = await readFileAsDataUrl(file);
  const face = new FontFace(family, `url("${dataUrl}")`);
  await face.load();
  document.fonts.add(face);
  registeredCustomFamilies.add(family);

  const entry: StoredCustomFont = {
    family,
    fileName: file.name,
    dataUrl,
    addedAt: Date.now(),
  };

  const existing = getCustomFonts().filter((f) => f.family.toLowerCase() !== family.toLowerCase());
  try {
    saveCustomFonts([entry, ...existing]);
  } catch {
    throw new Error('Browser storage is full. Font is loaded for this session only.');
  }

  emitFontChange();
  return entry;
}

export function removeCustomFont(family: string): void {
  const next = getCustomFonts().filter((f) => f.family !== family);
  try {
    saveCustomFonts(next);
  } catch {
    // Ignore storage error
  }
  registeredCustomFamilies.delete(family);
  emitFontChange();
}

export async function hydrateCustomFonts(): Promise<void> {
  const stored = getCustomFonts();
  for (const font of stored) {
    if (registeredCustomFamilies.has(font.family)) continue;
    try {
      const face = new FontFace(font.family, `url("${font.dataUrl}")`);
      await face.load();
      document.fonts.add(face);
      registeredCustomFamilies.add(font.family);
    } catch {
      // Skip unreadable stored font
    }
  }
  if (stored.length > 0) emitFontChange();
}

export function getAllAvailableFontNames(): string[] {
  const custom = getCustomFonts().map((f) => f.family);
  const catalog = CURATED_GOOGLE_FONTS.map((f) => f.family);
  return Array.from(new Set([...custom, ...catalog, ...Array.from(loadedGoogleFamilies)]));
}

export function isCustomFont(family: string): boolean {
  return getCustomFonts().some((f) => f.family === family);
}
