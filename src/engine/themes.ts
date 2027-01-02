import type {
  AlbumSettings,
  BindingType,
  CoverConfig,
  DividerTemplateId,
  LayoutDensity,
  PageFormatPresetId,
  PaperType,
  PhotoFramePresetId,
  ThemeId,
} from '../types/photobook';

export interface PageFormatPreset {
  id: PageFormatPresetId;
  label: string;
  shortLabel: string;
  widthMm: number;
  heightMm: number;
  description: string;
}

export const PAGE_FORMAT_PRESETS: PageFormatPreset[] = [
  {
    id: 'A4-landscape',
    label: 'A4 Landscape',
    shortLabel: 'A4 L',
    widthMm: 297,
    heightMm: 210,
    description: '297 × 210 mm · Classic monograph spread',
  },
  {
    id: 'A4-portrait',
    label: 'A4 Portrait',
    shortLabel: 'A4 P',
    widthMm: 210,
    heightMm: 297,
    description: '210 × 297 mm · Tall editorial magazine',
  },
  {
    id: 'A5-landscape',
    label: 'A5 Landscape',
    shortLabel: 'A5 L',
    widthMm: 210,
    heightMm: 148,
    description: '210 × 148 mm · Compact travel edition',
  },
  {
    id: 'A5-portrait',
    label: 'A5 Portrait',
    shortLabel: 'A5 P',
    widthMm: 148,
    heightMm: 210,
    description: '148 × 210 mm · Intimate zine format',
  },
  {
    id: 'square-210',
    label: 'Square 21',
    shortLabel: '21×21',
    widthMm: 210,
    heightMm: 210,
    description: '210 × 210 mm · Balanced square album',
  },
  {
    id: 'square-300',
    label: 'Square 30',
    shortLabel: '30×30',
    widthMm: 300,
    heightMm: 300,
    description: '300 × 300 mm · Large gallery portfolio',
  },
  {
    id: 'custom',
    label: 'Custom Size',
    shortLabel: 'Custom',
    widthMm: 280,
    heightMm: 210,
    description: 'Specify custom trim width and height',
  },
];

export type ThemeCategory = 'classic' | 'scrapbook' | 'editorial' | 'colorful' | 'dark';

export const THEME_CATEGORIES: Array<{ id: ThemeCategory; label: string; shortLabel: string }> = [
  { id: 'scrapbook', label: 'Scrapbook & Taped', shortLabel: 'Scrapbook' },
  { id: 'editorial', label: 'Editorial & Stamps', shortLabel: 'Editorial' },
  { id: 'classic', label: 'Classic & Minimal', shortLabel: 'Classic' },
  { id: 'colorful', label: 'Bold & Colorful', shortLabel: 'Colorful' },
  { id: 'dark', label: 'Dark & Moody', shortLabel: 'Dark' },
];

export interface ThemePreset {
  id: ThemeId;
  name: string;
  category: ThemeCategory;
  description: string;
  backgroundColor: string;
  textColor: string;
  accentColor: string;
  headingFont: string;
  bodyFont: string;
  marginTopMm: number;
  marginBottomMm: number;
  marginOuterMm: number;
  marginInnerMm: number;
  photoGapMm: number;
  showPageNumbers: boolean;
  coverBg: string;
  coverText: string;
  coverLayout: CoverConfig['layout'];
  defaultPhotoFrame?: PhotoFramePresetId;
  defaultTemplateId?: string;
  defaultDividerTemplateId?: DividerTemplateId;
  defaultShowDividerRule?: boolean;
}

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'minimal',
    name: 'Plain White',
    category: 'classic',
    description: 'Plain white paper, pure black ink, clean adaptable layout.',
    backgroundColor: '#FFFFFF',
    textColor: '#000000',
    accentColor: '#000000',
    headingFont: 'Plus Jakarta Sans',
    bodyFont: 'Plus Jakarta Sans',
    marginTopMm: 18,
    marginBottomMm: 20,
    marginOuterMm: 18,
    marginInnerMm: 22,
    photoGapMm: 6,
    showPageNumbers: true,
    coverBg: '#FFFFFF',
    coverText: '#000000',
    coverLayout: 'framed',
  },
  {
    id: 'classic',
    name: 'Classic',
    category: 'classic',
    description: 'Warm archival ivory with timeless book serif headings.',
    backgroundColor: '#FBF9F4',
    textColor: '#23201B',
    accentColor: '#785A32',
    headingFont: 'Fraunces',
    bodyFont: 'Lora',
    marginTopMm: 22,
    marginBottomMm: 24,
    marginOuterMm: 22,
    marginInnerMm: 26,
    photoGapMm: 8,
    showPageNumbers: true,
    coverBg: '#EFECE4',
    coverText: '#23201B',
    coverLayout: 'framed',
  },
  {
    id: 'editorial',
    name: 'Editorial',
    category: 'editorial',
    description: 'High-contrast gallery layout with Cormorant display type.',
    backgroundColor: '#FFFFFF',
    textColor: '#111110',
    accentColor: '#9A3412',
    headingFont: 'Cormorant Garamond',
    bodyFont: 'Plus Jakarta Sans',
    marginTopMm: 16,
    marginBottomMm: 20,
    marginOuterMm: 16,
    marginInnerMm: 22,
    photoGapMm: 5,
    showPageNumbers: true,
    coverBg: '#FFFFFF',
    coverText: '#111110',
    coverLayout: 'split',
  },
  {
    id: 'cinematic',
    name: 'Cinematic',
    category: 'dark',
    description: 'Deep matte charcoal spreads designed for dramatic frames.',
    backgroundColor: '#161618',
    textColor: '#F2F0EB',
    accentColor: '#D4A359',
    headingFont: 'Fraunces',
    bodyFont: 'Plus Jakarta Sans',
    marginTopMm: 14,
    marginBottomMm: 16,
    marginOuterMm: 14,
    marginInnerMm: 20,
    photoGapMm: 4,
    showPageNumbers: false,
    coverBg: '#111113',
    coverText: '#F2F0EB',
    coverLayout: 'full-bleed-safe',
  },
  {
    id: 'travel-journal',
    name: 'Travel Journal',
    category: 'editorial',
    description: 'Alabaster cotton stock, generous margins, poetic captions.',
    backgroundColor: '#F6F3EC',
    textColor: '#262420',
    accentColor: '#365B4B',
    headingFont: 'Lora',
    bodyFont: 'Plus Jakarta Sans',
    marginTopMm: 20,
    marginBottomMm: 24,
    marginOuterMm: 20,
    marginInnerMm: 24,
    photoGapMm: 7,
    showPageNumbers: true,
    coverBg: '#273831',
    coverText: '#F6F3EC',
    coverLayout: 'typographic',
  },
  {
    id: 'terracotta',
    name: 'Terracotta Sun',
    category: 'colorful',
    description: 'Warm clay blush paper with bold burnt sienna accents.',
    backgroundColor: '#FDF3EB',
    textColor: '#2B1810',
    accentColor: '#C84B31',
    headingFont: 'Playfair Display',
    bodyFont: 'DM Sans',
    marginTopMm: 18,
    marginBottomMm: 22,
    marginOuterMm: 18,
    marginInnerMm: 22,
    photoGapMm: 6,
    showPageNumbers: true,
    coverBg: '#C84B31',
    coverText: '#FDF3EB',
    coverLayout: 'framed',
  },
  {
    id: 'cobalt-zine',
    name: 'Cobalt Zine',
    category: 'colorful',
    description: 'Electric cobalt cover paired with crisp modern neo-grotesque type.',
    backgroundColor: '#F2F6FF',
    textColor: '#0F172A',
    accentColor: '#1D4ED8',
    headingFont: 'Space Grotesk',
    bodyFont: 'Inter',
    marginTopMm: 14,
    marginBottomMm: 18,
    marginOuterMm: 14,
    marginInnerMm: 20,
    photoGapMm: 4,
    showPageNumbers: true,
    coverBg: '#1D4ED8',
    coverText: '#FFFFFF',
    coverLayout: 'split',
  },
  {
    id: 'botanical',
    name: 'Botanical Sage',
    category: 'colorful',
    description: 'Soft sage mist spreads with deep forest green covers.',
    backgroundColor: '#EEF4EE',
    textColor: '#14281D',
    accentColor: '#2D6A4F',
    headingFont: 'Fraunces',
    bodyFont: 'Nunito Sans',
    marginTopMm: 20,
    marginBottomMm: 22,
    marginOuterMm: 20,
    marginInnerMm: 24,
    photoGapMm: 7,
    showPageNumbers: true,
    coverBg: '#1B4332',
    coverText: '#E8F3E8',
    coverLayout: 'framed',
  },
  {
    id: 'sunset-coral',
    name: 'Sunset Coral',
    category: 'colorful',
    description: 'Peach cream pages with expressive Syne headings and rose accents.',
    backgroundColor: '#FFF3EE',
    textColor: '#321325',
    accentColor: '#E11D48',
    headingFont: 'Syne',
    bodyFont: 'DM Sans',
    marginTopMm: 16,
    marginBottomMm: 20,
    marginOuterMm: 16,
    marginInnerMm: 20,
    photoGapMm: 5,
    showPageNumbers: true,
    coverBg: '#BE123C',
    coverText: '#FFF3EE',
    coverLayout: 'typographic',
  },
  {
    id: 'marigold',
    name: 'Marigold Summer',
    category: 'colorful',
    description: 'Sunny butter-cream stock with amber gold cover and bold serifs.',
    backgroundColor: '#FFFBEB',
    textColor: '#1E293B',
    accentColor: '#D97706',
    headingFont: 'DM Serif Display',
    bodyFont: 'Plus Jakarta Sans',
    marginTopMm: 18,
    marginBottomMm: 22,
    marginOuterMm: 18,
    marginInnerMm: 22,
    photoGapMm: 6,
    showPageNumbers: true,
    coverBg: '#F59E0B',
    coverText: '#1E293B',
    coverLayout: 'split',
  },
  {
    id: 'lavender-dusk',
    name: 'Lavender Dusk',
    category: 'colorful',
    description: 'Soft lilac spreads paired with deep indigo ink and royal plum cover.',
    backgroundColor: '#F5F3FF',
    textColor: '#1E1B4B',
    accentColor: '#7C3AED',
    headingFont: 'Bricolage Grotesque',
    bodyFont: 'Inter',
    marginTopMm: 18,
    marginBottomMm: 20,
    marginOuterMm: 18,
    marginInnerMm: 22,
    photoGapMm: 5,
    showPageNumbers: true,
    coverBg: '#4C1D95',
    coverText: '#F5F3FF',
    coverLayout: 'framed',
  },
  {
    id: 'espresso-retro',
    name: 'Retro Polaroid',
    category: 'scrapbook',
    description: 'Nostalgic warm cream, mustard cover, and typewriter captions.',
    backgroundColor: '#FAF3E0',
    textColor: '#2C1A12',
    accentColor: '#0F766E',
    headingFont: 'Libre Baskerville',
    bodyFont: 'IBM Plex Mono',
    marginTopMm: 20,
    marginBottomMm: 26,
    marginOuterMm: 20,
    marginInnerMm: 24,
    photoGapMm: 8,
    showPageNumbers: true,
    coverBg: '#E0A458',
    coverText: '#2C1A12',
    coverLayout: 'framed',
    defaultPhotoFrame: 'polaroid',
    defaultTemplateId: 'polaroid-scatter',
    defaultDividerTemplateId: 'minimal',
    defaultShowDividerRule: false,
  },
  {
    id: 'ocean-editorial',
    name: 'Ocean Editorial',
    category: 'editorial',
    description: 'Airy seafoam pages with deep cerulean covers and tall serif display.',
    backgroundColor: '#F0FDFA',
    textColor: '#042F2E',
    accentColor: '#0284C7',
    headingFont: 'Instrument Serif',
    bodyFont: 'Plus Jakarta Sans',
    marginTopMm: 16,
    marginBottomMm: 20,
    marginOuterMm: 16,
    marginInnerMm: 22,
    photoGapMm: 5,
    showPageNumbers: true,
    coverBg: '#0E7490',
    coverText: '#F0FDFA',
    coverLayout: 'full-bleed-safe',
  },
  {
    id: 'noir-magenta',
    name: 'Neon Noir',
    category: 'dark',
    description: 'Midnight obsidian pages with punchy electric magenta accents.',
    backgroundColor: '#0E0D15',
    textColor: '#F8FAFC',
    accentColor: '#EC4899',
    headingFont: 'Oswald',
    bodyFont: 'Space Grotesk',
    marginTopMm: 14,
    marginBottomMm: 16,
    marginOuterMm: 14,
    marginInnerMm: 18,
    photoGapMm: 4,
    showPageNumbers: false,
    coverBg: '#1B1130',
    coverText: '#F9A8D4',
    coverLayout: 'full-bleed-safe',
  },
  {
    id: 'washi-scrapbook',
    name: 'Washi Scrapbook',
    category: 'scrapbook',
    description: 'Warm parchment pages with kraft-taped Polaroid frames.',
    backgroundColor: '#EDE6DC',
    textColor: '#2C221A',
    accentColor: '#8E6A4E',
    headingFont: 'Caveat',
    bodyFont: 'Lora',
    marginTopMm: 16,
    marginBottomMm: 18,
    marginOuterMm: 16,
    marginInnerMm: 20,
    photoGapMm: 8,
    showPageNumbers: true,
    coverBg: '#D8CBBA',
    coverText: '#2C221A',
    coverLayout: 'framed',
    defaultPhotoFrame: 'washi-polaroid',
    defaultTemplateId: 'taped-gallery',
    defaultDividerTemplateId: 'editorial-left',
    defaultShowDividerRule: false,
  },
  {
    id: 'cobalt-taped',
    name: 'Cobalt Taped',
    category: 'scrapbook',
    description: 'Deep blueprint cobalt paper with sky-blue masking tape prints.',
    backgroundColor: '#1D3F73',
    textColor: '#F5F2EB',
    accentColor: '#93C5FD',
    headingFont: 'Playfair Display',
    bodyFont: 'Inter',
    marginTopMm: 16,
    marginBottomMm: 18,
    marginOuterMm: 16,
    marginInnerMm: 20,
    photoGapMm: 8,
    showPageNumbers: true,
    coverBg: '#16315B',
    coverText: '#F5F2EB',
    coverLayout: 'framed',
    defaultPhotoFrame: 'blue-tape',
    defaultTemplateId: 'taped-gallery',
    defaultDividerTemplateId: 'minimal',
    defaultShowDividerRule: false,
  },
  {
    id: 'slate-polaroid',
    name: 'Slate Polaroid',
    category: 'scrapbook',
    description: 'Soft misty slate spreads with tilted Polaroid memories.',
    backgroundColor: '#C9D6DF',
    textColor: '#1E293B',
    accentColor: '#475569',
    headingFont: 'Caveat',
    bodyFont: 'Plus Jakarta Sans',
    marginTopMm: 16,
    marginBottomMm: 18,
    marginOuterMm: 16,
    marginInnerMm: 20,
    photoGapMm: 8,
    showPageNumbers: true,
    coverBg: '#9CB2C2',
    coverText: '#1E293B',
    coverLayout: 'typographic',
    defaultPhotoFrame: 'polaroid',
    defaultTemplateId: 'polaroid-scatter',
    defaultDividerTemplateId: 'minimal',
    defaultShowDividerRule: false,
  },
  {
    id: 'postage-terracotta',
    name: 'Postage Stamp',
    category: 'editorial',
    description: 'Rich terracotta pages with perforated cream stamp borders.',
    backgroundColor: '#8C2D1F',
    textColor: '#FAF3E0',
    accentColor: '#E9C46A',
    headingFont: 'Oswald',
    bodyFont: 'DM Sans',
    marginTopMm: 16,
    marginBottomMm: 18,
    marginOuterMm: 16,
    marginInnerMm: 20,
    photoGapMm: 8,
    showPageNumbers: true,
    coverBg: '#7A2519',
    coverText: '#FAF3E0',
    coverLayout: 'split',
    defaultPhotoFrame: 'postage-stamp',
    defaultTemplateId: 'stamp-grid',
    defaultDividerTemplateId: 'stamp-editorial',
    defaultShowDividerRule: false,
  },
  {
    id: 'vintage-postcard',
    name: 'Vintage Postcard',
    category: 'editorial',
    description: 'Aged kraft paper with deckled matte postcard frames.',
    backgroundColor: '#C8B39A',
    textColor: '#231D18',
    accentColor: '#6B4C35',
    headingFont: 'DM Serif Display',
    bodyFont: 'Lora',
    marginTopMm: 16,
    marginBottomMm: 18,
    marginOuterMm: 16,
    marginInnerMm: 20,
    photoGapMm: 7,
    showPageNumbers: true,
    coverBg: '#B3997B',
    coverText: '#231D18',
    coverLayout: 'framed',
    defaultPhotoFrame: 'vintage-card',
    defaultTemplateId: 'magazine-title-slot',
    defaultDividerTemplateId: 'framed-card',
    defaultShowDividerRule: false,
  },
  {
    id: 'travel-collage',
    name: 'Travel Collage',
    category: 'editorial',
    description: 'Crisp gallery pages with forest accents and circle-badge openers.',
    backgroundColor: '#FFFFFF',
    textColor: '#111315',
    accentColor: '#2E6F4E',
    headingFont: 'Oswald',
    bodyFont: 'Plus Jakarta Sans',
    marginTopMm: 14,
    marginBottomMm: 16,
    marginOuterMm: 14,
    marginInnerMm: 18,
    photoGapMm: 4,
    showPageNumbers: true,
    coverBg: '#2E6F4E',
    coverText: '#FFFFFF',
    coverLayout: 'typographic',
    defaultPhotoFrame: 'none',
    defaultTemplateId: 'circle-collage',
    defaultDividerTemplateId: 'circle-grid',
    defaultShowDividerRule: false,
  },
];

export interface CurrencySpec {
  code: 'INR' | 'USD' | 'EUR' | 'GBP';
  symbol: string;
  label: string;
  rateFromInr: number;
}

export const CURRENCY_SPECS: CurrencySpec[] = [
  { code: 'INR', symbol: '₹', label: 'INR (₹)', rateFromInr: 1 },
  { code: 'USD', symbol: '$', label: 'USD ($)', rateFromInr: 1 / 84 },
  { code: 'EUR', symbol: '€', label: 'EUR (€)', rateFromInr: 1 / 91 },
  { code: 'GBP', symbol: '£', label: 'GBP (£)', rateFromInr: 1 / 106 },
];

export function getCurrencySpec(code: 'INR' | 'USD' | 'EUR' | 'GBP' = 'INR'): CurrencySpec {
  return CURRENCY_SPECS.find((c) => c.code === code) ?? CURRENCY_SPECS[0];
}

export function formatMoney(amount: number, code: 'INR' | 'USD' | 'EUR' | 'GBP' = 'INR'): string {
  const spec = getCurrencySpec(code);
  const rounded = code === 'INR' ? Math.round(amount) : Number(amount.toFixed(2));
  try {
    return new Intl.NumberFormat(code === 'INR' ? 'en-IN' : 'en-US', {
      style: 'currency',
      currency: code,
      maximumFractionDigits: code === 'INR' ? 0 : 2,
    }).format(rounded);
  } catch {
    return `${spec.symbol}${rounded}`;
  }
}

export interface PaperSpec {
  id: PaperType;
  label: string;
  gsm: number;
  sheetThicknessMm: number; // Thickness per sheet (2 pages)
  costPerPageInr: number;
  costPerPageUsd: number;
}

export const PAPER_SPECS: PaperSpec[] = [
  { id: 'matte-150', label: 'Matte Uncoated 150 gsm', gsm: 150, sheetThicknessMm: 0.17, costPerPageInr: 18, costPerPageUsd: 0.35 },
  { id: 'silk-170', label: 'Silk Semi-Gloss 170 gsm', gsm: 170, sheetThicknessMm: 0.14, costPerPageInr: 24, costPerPageUsd: 0.42 },
  { id: 'archival-200', label: 'Archival Matte 200 gsm', gsm: 200, sheetThicknessMm: 0.22, costPerPageInr: 32, costPerPageUsd: 0.58 },
  { id: 'cotton-240', label: 'Cotton Rag 240 gsm', gsm: 240, sheetThicknessMm: 0.31, costPerPageInr: 55, costPerPageUsd: 0.95 },
];

export interface BindingSpec {
  id: BindingType;
  label: string;
  baseCostInr: number;
  baseCostUsd: number;
  boardThicknessMm: number;
  wrapMarginMm: number;
}

export const BINDING_SPECS: BindingSpec[] = [
  { id: 'softcover', label: 'Perfect-Bound Softcover', baseCostInr: 450, baseCostUsd: 8.5, boardThicknessMm: 0.4, wrapMarginMm: 0 },
  { id: 'hardcover', label: 'Casebound Hardcover', baseCostInr: 950, baseCostUsd: 18.0, boardThicknessMm: 2.5, wrapMarginMm: 15 },
  { id: 'layflat', label: 'Flush-Mount Layflat', baseCostInr: 1650, baseCostUsd: 28.0, boardThicknessMm: 3.0, wrapMarginMm: 15 },
];

export function getDefaultPaperCost(paperType: PaperType, currency: 'INR' | 'USD' | 'EUR' | 'GBP'): number {
  const paper = getPaperSpec(paperType);
  if (currency === 'INR') return paper.costPerPageInr;
  if (currency === 'USD') return paper.costPerPageUsd;
  const spec = getCurrencySpec(currency);
  return Number((paper.costPerPageInr * spec.rateFromInr).toFixed(2));
}

export function getDefaultBindingCost(bindingType: BindingType, currency: 'INR' | 'USD' | 'EUR' | 'GBP'): number {
  const binding = getBindingSpec(bindingType);
  if (currency === 'INR') return binding.baseCostInr;
  if (currency === 'USD') return binding.baseCostUsd;
  const spec = getCurrencySpec(currency);
  return Number((binding.baseCostInr * spec.rateFromInr).toFixed(2));
}

export interface LayoutDensityPreset {
  id: LayoutDensity;
  label: string;
  targetLabel: string;
  description: string;
  targetCoverageMin: number;
  targetCoverageMax: number;
  photoGapMm: number;
  minPhotosPerPage: number;
  maxPhotosPerPage: number;
  minPhotoSizeMm: number;
  emptySpaceWeight: number;
  edgeWasteWeight: number;
  internalSlackWeight: number;
  sizeWeight: number;
  balanceWeight: number;
  readingOrderWeight: number;
  varianceWeight: number;
}

export const LAYOUT_DENSITY_PRESETS: Record<LayoutDensity, LayoutDensityPreset> = {
  spacious: {
    id: 'spacious',
    label: 'Spacious',
    targetLabel: '60–75%',
    description: 'Generous gallery breathing room with calmer grids.',
    targetCoverageMin: 0.60,
    targetCoverageMax: 0.78,
    photoGapMm: 7,
    minPhotosPerPage: 1,
    maxPhotosPerPage: 4,
    minPhotoSizeMm: 40,
    emptySpaceWeight: 2.2,
    edgeWasteWeight: 1.6,
    internalSlackWeight: 1.4,
    sizeWeight: 1.5,
    balanceWeight: 1.2,
    readingOrderWeight: 0.75,
    varianceWeight: 1.0,
  },
  balanced: {
    id: 'balanced',
    label: 'Balanced',
    targetLabel: '80–90%',
    description: 'High page coverage with clean margins and varied grids.',
    targetCoverageMin: 0.80,
    targetCoverageMax: 0.92,
    photoGapMm: 4,
    minPhotosPerPage: 1,
    maxPhotosPerPage: 5,
    minPhotoSizeMm: 32,
    emptySpaceWeight: 4.8,
    edgeWasteWeight: 4.2,
    internalSlackWeight: 3.4,
    sizeWeight: 0.85,
    balanceWeight: 0.9,
    readingOrderWeight: 0.35,
    varianceWeight: 2.2,
  },
  compact: {
    id: 'compact',
    label: 'Compact',
    targetLabel: '85–95%',
    description: 'Tightly packed compositions maximizing every page.',
    targetCoverageMin: 0.86,
    targetCoverageMax: 0.96,
    photoGapMm: 2.5,
    minPhotosPerPage: 2,
    maxPhotosPerPage: 6,
    minPhotoSizeMm: 28,
    emptySpaceWeight: 6.2,
    edgeWasteWeight: 5.5,
    internalSlackWeight: 4.5,
    sizeWeight: 0.6,
    balanceWeight: 0.75,
    readingOrderWeight: 0.25,
    varianceWeight: 2.8,
  },
  'full-bleed': {
    id: 'full-bleed',
    label: 'Full Bleed',
    targetLabel: '100%',
    description: 'Edge-to-edge photos with zero whitespace and optional borders.',
    targetCoverageMin: 0.99,
    targetCoverageMax: 1.0,
    photoGapMm: 0,
    minPhotosPerPage: 1,
    maxPhotosPerPage: 6,
    minPhotoSizeMm: 28,
    emptySpaceWeight: 10.0,
    edgeWasteWeight: 10.0,
    internalSlackWeight: 10.0,
    sizeWeight: 0.5,
    balanceWeight: 0.5,
    readingOrderWeight: 0.2,
    varianceWeight: 1.0,
  },
};

export interface PhotoFramePreset {
  id: string;
  label: string;
  style: {
    borderWidthMm: number;
    borderColor: string;
    borderStyle: 'solid' | 'double' | 'dashed' | 'dotted';
    borderRadiusMm: number;
    framePaddingMm: number;
    frameBackgroundColor: string;
    shadow: boolean;
    cornerOrnament: boolean;
    tapeColor?: string;
    scallopedBorder?: boolean;
  };
}

export const PHOTO_FRAME_PRESETS: PhotoFramePreset[] = [
  {
    id: 'none',
    label: 'None',
    style: {
      borderWidthMm: 0,
      borderColor: '#CBD0D8',
      borderStyle: 'solid',
      borderRadiusMm: 0,
      framePaddingMm: 0,
      frameBackgroundColor: 'transparent',
      shadow: false,
      cornerOrnament: false,
    },
  },
  {
    id: 'thin',
    label: 'Hairline',
    style: {
      borderWidthMm: 0.5,
      borderColor: '#111315',
      borderStyle: 'solid',
      borderRadiusMm: 0,
      framePaddingMm: 0,
      frameBackgroundColor: 'transparent',
      shadow: false,
      cornerOrnament: false,
    },
  },
  {
    id: 'bold',
    label: 'Gallery',
    style: {
      borderWidthMm: 1.6,
      borderColor: '#111315',
      borderStyle: 'solid',
      borderRadiusMm: 0,
      framePaddingMm: 0,
      frameBackgroundColor: 'transparent',
      shadow: false,
      cornerOrnament: false,
    },
  },
  {
    id: 'double',
    label: 'Double',
    style: {
      borderWidthMm: 1.6,
      borderColor: '#23201B',
      borderStyle: 'double',
      borderRadiusMm: 0,
      framePaddingMm: 0,
      frameBackgroundColor: 'transparent',
      shadow: false,
      cornerOrnament: false,
    },
  },
  {
    id: 'dashed',
    label: 'Stitch',
    style: {
      borderWidthMm: 0.8,
      borderColor: '#4B525C',
      borderStyle: 'dashed',
      borderRadiusMm: 0,
      framePaddingMm: 0,
      frameBackgroundColor: 'transparent',
      shadow: false,
      cornerOrnament: false,
    },
  },
  {
    id: 'mat',
    label: 'Archival Mat',
    style: {
      borderWidthMm: 0.4,
      borderColor: '#CBD0D8',
      borderStyle: 'solid',
      borderRadiusMm: 0,
      framePaddingMm: 4,
      frameBackgroundColor: '#FFFFFF',
      shadow: true,
      cornerOrnament: false,
    },
  },
  {
    id: 'polaroid',
    label: 'Print Border',
    style: {
      borderWidthMm: 0.35,
      borderColor: '#E2E5EA',
      borderStyle: 'solid',
      borderRadiusMm: 0.5,
      framePaddingMm: 3.5,
      frameBackgroundColor: '#FAF9F6',
      shadow: true,
      cornerOrnament: false,
    },
  },
  {
    id: 'shadow',
    label: 'Float',
    style: {
      borderWidthMm: 0,
      borderColor: '#CBD0D8',
      borderStyle: 'solid',
      borderRadiusMm: 1,
      framePaddingMm: 0,
      frameBackgroundColor: 'transparent',
      shadow: true,
      cornerOrnament: false,
    },
  },
  {
    id: 'rounded',
    label: 'Soft',
    style: {
      borderWidthMm: 0,
      borderColor: '#CBD0D8',
      borderStyle: 'solid',
      borderRadiusMm: 5,
      framePaddingMm: 0,
      frameBackgroundColor: 'transparent',
      shadow: false,
      cornerOrnament: false,
    },
  },
  {
    id: 'corners',
    label: 'Photo Corners',
    style: {
      borderWidthMm: 0.3,
      borderColor: '#D4D0C8',
      borderStyle: 'solid',
      borderRadiusMm: 0,
      framePaddingMm: 1.5,
      frameBackgroundColor: '#FFFFFF',
      shadow: false,
      cornerOrnament: true,
    },
  },
  {
    id: 'washi-polaroid',
    label: 'Washi Tape',
    style: {
      borderWidthMm: 0.25,
      borderColor: '#E5E0D5',
      borderStyle: 'solid',
      borderRadiusMm: 0.5,
      framePaddingMm: 4,
      frameBackgroundColor: '#FAF8F4',
      shadow: true,
      cornerOrnament: false,
      tapeColor: '#B89F8D',
    },
  },
  {
    id: 'blue-tape',
    label: 'Blue Tape',
    style: {
      borderWidthMm: 0.25,
      borderColor: '#DCE2EC',
      borderStyle: 'solid',
      borderRadiusMm: 0.5,
      framePaddingMm: 3.5,
      frameBackgroundColor: '#F8F7F2',
      shadow: true,
      cornerOrnament: false,
      tapeColor: '#7FA3CC',
    },
  },
  {
    id: 'postage-stamp',
    label: 'Postage Stamp',
    style: {
      borderWidthMm: 0,
      borderColor: '#FAF6EE',
      borderStyle: 'solid',
      borderRadiusMm: 0,
      framePaddingMm: 4.5,
      frameBackgroundColor: '#FAF6EE',
      shadow: true,
      cornerOrnament: false,
      scallopedBorder: true,
    },
  },
  {
    id: 'vintage-card',
    label: 'Vintage Card',
    style: {
      borderWidthMm: 0.5,
      borderColor: '#C9C0B1',
      borderStyle: 'solid',
      borderRadiusMm: 0.5,
      framePaddingMm: 5.5,
      frameBackgroundColor: '#F5F0E6',
      shadow: true,
      cornerOrnament: false,
    },
  },
];

export const DIVIDER_TEMPLATES = [
  { id: 'minimal', label: 'Minimal', desc: 'Centered serif title & hairline rule' },
  { id: 'editorial-left', label: 'Editorial', desc: 'Left-aligned bold chapter opener' },
  { id: 'framed-card', label: 'Framed', desc: 'Classic double-bordered archival plaque' },
  { id: 'split-band', label: 'Color Band', desc: 'Accent header band & clean subtitle' },
  { id: 'stamp-editorial', label: 'Stamp Hero', desc: 'Display title paired with stamp photo' },
  { id: 'circle-grid', label: 'Circle Grid', desc: '2×2 collage with center title badge' },
] as const;

export const PAGE_BACKGROUND_SWATCHES = [
  { label: 'White', hex: '#FFFFFF' },
  { label: 'Ivory', hex: '#FBF9F4' },
  { label: 'Kraft', hex: '#C8B39A' },
  { label: 'Slate Blue', hex: '#C9D6DF' },
  { label: 'Cobalt', hex: '#1D3F73' },
  { label: 'Terracotta', hex: '#8C2D1F' },
  { label: 'Forest', hex: '#274237' },
  { label: 'Charcoal', hex: '#1E2024' },
] as const;

export const VARIETY_STYLE_POOLS = {
  all: {
    label: 'All styles',
    templates: [
      'auto',
      'portrait-stack',
      'hero-left',
      'hero-top',
      'grid-v',
      'rows',
      'editorial-title-frame',
      'taped-gallery',
      'polaroid-scatter',
      'photostrip',
      'stamp-grid',
      'circle-collage',
      'magazine-title-slot',
    ],
  },
  editorial: {
    label: 'Editorial & Minimal',
    templates: [
      'auto',
      'portrait-stack',
      'hero-left',
      'hero-top',
      'grid-v',
      'grid-h',
      'editorial-title-frame',
      'circle-collage',
      'magazine-title-slot',
    ],
  },
  scrapbook: {
    label: 'Scrapbook & Taped',
    templates: ['taped-gallery', 'polaroid-scatter', 'photostrip', 'hero-left'],
  },
  stamps: {
    label: 'Postage & Bold',
    templates: ['stamp-grid', 'circle-collage', 'editorial-title-frame', 'magazine-title-slot'],
  },
} as const;
export type VarietyStylePoolId = keyof typeof VARIETY_STYLE_POOLS;

export const PAGE_FRAME_PRESETS = [
  { id: 'none', label: 'None', widthMm: 0, insetMm: 8, radiusMm: 0 },
  { id: 'single', label: 'Single', widthMm: 0.5, insetMm: 8, radiusMm: 0 },
  { id: 'double', label: 'Double', widthMm: 0.5, insetMm: 8, radiusMm: 0 },
  { id: 'dashed', label: 'Dashed', widthMm: 0.6, insetMm: 8, radiusMm: 0 },
  { id: 'corners', label: 'Corners', widthMm: 0.8, insetMm: 8, radiusMm: 0 },
  { id: 'ornate', label: 'Ornate', widthMm: 0.6, insetMm: 9, radiusMm: 0 },
  { id: 'thick-mat', label: 'Mat Border', widthMm: 4, insetMm: 0, radiusMm: 0 },
] as const;

export function getPhotoFramePreset(id?: string): PhotoFramePreset {
  return PHOTO_FRAME_PRESETS.find((p) => p.id === id) ?? PHOTO_FRAME_PRESETS[0];
}

export function getLayoutDensityPreset(density?: LayoutDensity): LayoutDensityPreset {
  return LAYOUT_DENSITY_PRESETS[density ?? 'balanced'] ?? LAYOUT_DENSITY_PRESETS.balanced;
}

export const DEFAULT_ALBUM_SETTINGS: AlbumSettings = {
  formatPreset: 'A4-landscape',
  trimWidthMm: 297,
  trimHeightMm: 210,
  bleedMm: 3,
  insideBleedMm: 0,
  marginTopMm: 18,
  marginBottomMm: 20,
  marginOuterMm: 18,
  marginInnerMm: 22,
  photoGapMm: 4,
  safeZoneMm: 5,
  minPhotoSizeMm: 32,
  targetPpi: 300,
  warnPpi: 180,
  minPhotosPerPage: 1,
  maxPhotosPerPage: 5,
  targetPageCount: 'auto',
  mixChapters: false,
  showPageNumbers: true,
  showCaptions: false,
  paperType: 'archival-200',
  paperThicknessMm: 0.22,
  bindingType: 'hardcover',
  coverBoardThicknessMm: 2.5,
  themeId: 'minimal',
  backgroundColor: '#FFFFFF',
  textColor: '#000000',
  accentColor: '#000000',
  headingFont: 'Plus Jakarta Sans',
  bodyFont: 'Plus Jakarta Sans',
  layoutSeed: 20260418,
  gaIterations: 42,
  gaPopulationSize: 28,
  autoSortByDate: true,
  defaultTemplateId: 'auto',
  defaultDividerStyle: 'divider-page',
  layoutDensity: 'balanced',
  pageFrame: null,
  defaultPhotoFrame: 'none',
  fullBleedOuterBorder: false,
  fullBleedBorderColor: '#FFFFFF',
  pricing: {
    currency: 'INR',
    paperCostPerPage: 32,
    bindingBaseCost: 950,
    extraFlatCost: 0,
    scaleByPageSize: true,
  },
};

export const FONT_OPTIONS = [
  { id: 'Plus Jakarta Sans', label: 'Plus Jakarta Sans', category: 'Neo-grotesque sans', sample: 'Clean contemporary studio typography' },
  { id: 'Inter', label: 'Inter', category: 'Clean sans', sample: 'Crisp balanced editorial sans' },
  { id: 'DM Sans', label: 'DM Sans', category: 'Geometric sans', sample: 'Modern friendly layout sans' },
  { id: 'Space Grotesk', label: 'Space Grotesk', category: 'Contemporary sans', sample: 'Distinctive zine & design headlines' },
  { id: 'Bricolage Grotesque', label: 'Bricolage Grotesque', category: 'Expressive sans', sample: 'Playful characterful editorial voice' },
  { id: 'Outfit', label: 'Outfit', category: 'Geometric sans', sample: 'Airy rounded display headings' },
  { id: 'Nunito Sans', label: 'Nunito Sans', category: 'Warm sans', sample: 'Approachable travel & family captions' },
  { id: 'Fraunces', label: 'Fraunces', category: 'Editorial soft serif', sample: 'Warm optical serif for monographs' },
  { id: 'Cormorant Garamond', label: 'Cormorant Garamond', category: 'High-contrast serif', sample: 'Classic fine-art exhibition headlines' },
  { id: 'Playfair Display', label: 'Playfair Display', category: 'Luxury serif', sample: 'Refined editorial title contrast' },
  { id: 'DM Serif Display', label: 'DM Serif Display', category: 'Display serif', sample: 'Bold cover & chapter opener serif' },
  { id: 'Instrument Serif', label: 'Instrument Serif', category: 'Tall serif', sample: 'Architectural modern magazine look' },
  { id: 'Libre Baskerville', label: 'Libre Baskerville', category: 'Book serif', sample: 'Classic readable photobook prose' },
  { id: 'Lora', label: 'Lora', category: 'Calligraphic book serif', sample: 'Balanced reading comfort for captions' },
  { id: 'Merriweather', label: 'Merriweather', category: 'Sturdy serif', sample: 'Strong legibility on matte stock' },
  { id: 'Syne', label: 'Syne', category: 'Art display', sample: 'Unmistakable contemporary poster feel' },
  { id: 'Oswald', label: 'Oswald', category: 'Condensed display', sample: 'High-impact vertical chapter titles' },
  { id: 'Abril Fatface', label: 'Abril Fatface', category: 'Bold display', sample: 'Dramatic fashion & magazine covers' },
  { id: 'Caveat', label: 'Caveat', category: 'Handwriting', sample: 'Personal scrapbook & travel notes' },
  { id: 'IBM Plex Mono', label: 'IBM Plex Mono', category: 'Monospace', sample: 'Technical metadata & plate numbers' },
] as const;

export const ARCHIVAL_PALETTES = [
  { id: 'gallery', label: 'Plain White', backgroundColor: '#FFFFFF', textColor: '#000000', accentColor: '#000000', coverBg: '#FFFFFF', coverText: '#000000' },
  { id: 'ivory', label: 'Archival Ivory', backgroundColor: '#FBF9F4', textColor: '#23201B', accentColor: '#785A32', coverBg: '#EFECE4', coverText: '#23201B' },
  { id: 'terracotta', label: 'Terracotta', backgroundColor: '#FDF3EB', textColor: '#2B1810', accentColor: '#C84B31', coverBg: '#C84B31', coverText: '#FDF3EB' },
  { id: 'cobalt', label: 'Cobalt', backgroundColor: '#F2F6FF', textColor: '#0F172A', accentColor: '#1D4ED8', coverBg: '#1D4ED8', coverText: '#FFFFFF' },
  { id: 'sage', label: 'Botanical Sage', backgroundColor: '#EEF4EE', textColor: '#14281D', accentColor: '#2D6A4F', coverBg: '#1B4332', coverText: '#E8F3E8' },
  { id: 'coral', label: 'Sunset Coral', backgroundColor: '#FFF3EE', textColor: '#321325', accentColor: '#E11D48', coverBg: '#BE123C', coverText: '#FFF3EE' },
  { id: 'marigold', label: 'Marigold', backgroundColor: '#FFFBEB', textColor: '#1E293B', accentColor: '#D97706', coverBg: '#F59E0B', coverText: '#1E293B' },
  { id: 'lavender', label: 'Lavender', backgroundColor: '#F5F3FF', textColor: '#1E1B4B', accentColor: '#7C3AED', coverBg: '#4C1D95', coverText: '#F5F3FF' },
  { id: 'ocean', label: 'Ocean', backgroundColor: '#F0FDFA', textColor: '#042F2E', accentColor: '#0284C7', coverBg: '#0E7490', coverText: '#F0FDFA' },
  { id: 'retro', label: 'Retro Cream', backgroundColor: '#FAF3E0', textColor: '#2C1A12', accentColor: '#0F766E', coverBg: '#E0A458', coverText: '#2C1A12' },
  { id: 'slate', label: 'Charcoal', backgroundColor: '#16181D', textColor: '#F3F4F6', accentColor: '#60A5FA', coverBg: '#111317', coverText: '#F3F4F6' },
  { id: 'noir', label: 'Neon Noir', backgroundColor: '#0E0D15', textColor: '#F8FAFC', accentColor: '#EC4899', coverBg: '#1B1130', coverText: '#F9A8D4' },
] as const;

export function createDefaultCover(title = 'Untitled Monograph'): CoverConfig {
  return {
    title,
    subtitle: 'A curated photographic edition',
    author: '',
    spineText: title,
    backBlurbs: '',
    backCoverTitle: '',
    backCoverAssetId: null,
    coverAssetId: null,
    backgroundColor: '#FFFFFF',
    textColor: '#000000',
    layout: 'framed',
  };
}

export function getThemePreset(id: ThemeId): ThemePreset {
  return THEME_PRESETS.find((t) => t.id === id) ?? THEME_PRESETS[0];
}

export function getFormatPreset(id: PageFormatPresetId): PageFormatPreset {
  return PAGE_FORMAT_PRESETS.find((p) => p.id === id) ?? PAGE_FORMAT_PRESETS[0];
}

export function getPaperSpec(id: PaperType): PaperSpec {
  return PAPER_SPECS.find((p) => p.id === id) ?? PAPER_SPECS[2];
}

export function getBindingSpec(id: BindingType): BindingSpec {
  return BINDING_SPECS.find((b) => b.id === id) ?? BINDING_SPECS[1];
}

export function calculateSpineWidthMm(pageCount: number, settings: AlbumSettings): number {
  const sheetCount = Math.max(1, Math.ceil(pageCount / 2));
  const binding = getBindingSpec(settings.bindingType);
  const paper = getPaperSpec(settings.paperType);
  const effectivePaperThickness = settings.paperThicknessMm || paper.sheetThicknessMm;
  const textBlockMm = sheetCount * effectivePaperThickness;
  // Add cover board & hinge allowance for casebound / layflat
  const coverAllowance = settings.bindingType === 'softcover' ? 0.8 : binding.boardThicknessMm * 1.4 + 2.0;
  return Number(Math.max(4, textBlockMm + coverAllowance).toFixed(2));
}

export interface CostEstimate {
  currency: 'INR' | 'USD' | 'EUR' | 'GBP';
  pageCount: number;
  sheetCount: number;
  bindingCost: number;
  paperCost: number;
  extraCost: number;
  totalCost: number;
  spineWidthMm: number;
  sizeMultiplier: number;
}

export function estimatePrintCost(pageCount: number, settings: AlbumSettings): CostEstimate {
  const billablePages = Math.max(2, pageCount % 2 === 0 ? pageCount : pageCount + 1);
  const sheetCount = billablePages / 2;
  const currency = settings.pricing?.currency ?? 'INR';
  const paperCostPerPage =
    settings.pricing?.paperCostPerPage ?? getDefaultPaperCost(settings.paperType, currency);
  const bindingBaseCost =
    settings.pricing?.bindingBaseCost ?? getDefaultBindingCost(settings.bindingType, currency);
  const extraCost = Math.max(0, settings.pricing?.extraFlatCost ?? 0);
  const scaleBySize = settings.pricing?.scaleByPageSize ?? true;

  const areaMm2 = settings.trimWidthMm * settings.trimHeightMm;
  const a4Area = 297 * 210;
  const rawMult = Math.max(0.75, Math.min(2.2, areaMm2 / a4Area));
  const sizeMultiplier = scaleBySize ? rawMult : 1;

  const bindingCost = Number((bindingBaseCost * (scaleBySize ? 0.85 + 0.15 * sizeMultiplier : 1)).toFixed(2));
  const paperCost = Number((billablePages * paperCostPerPage * sizeMultiplier).toFixed(2));
  const totalCost = Number((bindingCost + paperCost + extraCost).toFixed(2));
  const spineWidthMm = calculateSpineWidthMm(billablePages, settings);

  return {
    currency,
    pageCount: billablePages,
    sheetCount,
    bindingCost,
    paperCost,
    extraCost,
    totalCost,
    spineWidthMm,
    sizeMultiplier,
  };
}

export function mmToPt(mm: number): number {
  return (mm * 72) / 25.4;
}

export function ptToMm(pt: number): number {
  return (pt * 25.4) / 72;
}
