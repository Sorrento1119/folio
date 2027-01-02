import type {
  AlbumPage,
  AlbumSettings,
  Chapter,
  ChapterSection,
  DividerTemplateId,
  LayoutTelemetry,
  PageElement,
  PageTextBandConfig,
  PhotoAsset,
} from '../types/photobook';
import { createStableId } from './assetStorage';
import {
  buildTemplateTree,
  estimatePageMetricsFast,
  evaluateSlicingTree,
  solveBestPageLayout,
  solveFullBleedMosaicLayout,
  type FastPageMetrics,
  type SolverOptions,
} from './slicingTree';
import { getLayoutDensityPreset, getPhotoFramePreset, type VarietyStylePoolId } from './themes';
import { getDefaultCoverCrop } from './cropMath';
import {
  INSPIRED_PAGE_TEMPLATES,
  buildDividerElementsForTemplate,
  buildInspiredPageLayout,
  pickVarietyTemplate,
  snugBoxToImageAspect,
} from './inspiredTemplates';

function getDensitySolverOptions(settings: AlbumSettings): Partial<SolverOptions> {
  const preset = getLayoutDensityPreset(settings.layoutDensity);
  return {
    density: preset.id,
    targetCoverageMin: preset.targetCoverageMin,
    targetCoverageMax: preset.targetCoverageMax,
    emptySpaceWeight: preset.emptySpaceWeight,
    edgeWasteWeight: preset.edgeWasteWeight,
    internalSlackWeight: preset.internalSlackWeight,
    sizeWeight: preset.sizeWeight,
    balanceWeight: preset.balanceWeight,
    readingOrderWeight: preset.readingOrderWeight,
    targetPpi: settings.targetPpi,
    warnPpi: settings.warnPpi,
  };
}

// Text-aware height estimator (conservative line wrap calculation in mm)
export function estimateWrappedTextHeightMm(
  text: string,
  widthMm: number,
  fontSizePt: number,
  lineHeight = 1.35
): number {
  if (!text.trim()) return 0;
  const charWidthMm = (fontSizePt * 0.352778) * 0.56;
  const charsPerLine = Math.max(8, Math.floor(widthMm / Math.max(0.5, charWidthMm)));
  const paragraphs = text.split('\n');
  let totalLines = 0;
  for (const p of paragraphs) {
    if (!p.trim()) {
      totalLines += 0.6;
      continue;
    }
    totalLines += Math.max(1, Math.ceil(p.length / charsPerLine));
  }
  return totalLines * fontSizePt * 0.352778 * lineHeight;
}

export function getPageMargins(settings: AlbumSettings, pageNumber: number, forceFullBleed = false) {
  const isFullBleed = forceFullBleed || settings.layoutDensity === 'full-bleed';
  if (isFullBleed) {
    const edge = settings.fullBleedOuterBorder ? Math.max(0, settings.photoGapMm) : 0;
    return {
      topMm: edge,
      bottomMm: edge,
      leftMm: edge,
      rightMm: edge,
      usableWidthMm: Math.max(20, settings.trimWidthMm - edge * 2),
      usableHeightMm: Math.max(20, settings.trimHeightMm - edge * 2),
    };
  }
  // Mirror binding gutter on left (even) vs right (odd) pages
  const isRightPage = pageNumber % 2 === 1;
  const leftMm = isRightPage ? settings.marginInnerMm : settings.marginOuterMm;
  const rightMm = isRightPage ? settings.marginOuterMm : settings.marginInnerMm;
  return {
    topMm: settings.marginTopMm,
    bottomMm: settings.marginBottomMm,
    leftMm,
    rightMm,
    usableWidthMm: Math.max(20, settings.trimWidthMm - leftMm - rightMm),
    usableHeightMm: Math.max(20, settings.trimHeightMm - settings.marginTopMm - settings.marginBottomMm),
  };
}

function sortAssetsForChapter(assets: PhotoAsset[], autoSortByDate: boolean): PhotoAsset[] {
  if (!autoSortByDate) return assets;
  return [...assets].sort((a, b) => {
    const ta = a.captureTimestamp ?? Number.MAX_SAFE_INTEGER;
    const tb = b.captureTimestamp ?? Number.MAX_SAFE_INTEGER;
    if (ta !== tb) return ta - tb;
    return a.fileName.localeCompare(b.fileName, undefined, { numeric: true });
  });
}

// Compute cohesive chapter/album-wide sequence score (penalizes alternating crowded & sparse pages)
function scoreGroupSequence(
  metrics: FastPageMetrics[],
  groups: PhotoAsset[][],
  targetCoverageMin: number,
  varianceWeight: number
): number {
  if (metrics.length === 0) return 0;
  let totalCost = 0;
  const nonHeroCovs: number[] = [];
  let underfilled = 0;
  for (let i = 0; i < metrics.length; i++) {
    const m = metrics[i];
    const isHeroSolo = groups[i].length === 1 && groups[i][0].isHero;
    totalCost += m.cost;
    if (!isHeroSolo) {
      nonHeroCovs.push(m.coverageRatio);
      if (m.coverageRatio < targetCoverageMin - 0.08) {
        const deficit = targetCoverageMin - 0.08 - m.coverageRatio;
        underfilled += deficit * 4.5 + 0.35;
      }
    }
  }
  if (nonHeroCovs.length <= 1) return totalCost + underfilled * varianceWeight * 0.5;

  const mean = nonHeroCovs.reduce((s, c) => s + c, 0) / nonHeroCovs.length;
  let varianceSum = 0;
  for (const c of nonHeroCovs) {
    const d = c - mean;
    varianceSum += d * d;
  }
  const stdDev = Math.sqrt(varianceSum / nonHeroCovs.length);

  let adjJump = 0;
  for (let i = 1; i < nonHeroCovs.length; i++) {
    const jump = Math.abs(nonHeroCovs[i] - nonHeroCovs[i - 1]);
    if (jump > 0.14) adjJump += (jump - 0.14) * 2.5;
  }

  return totalCost + (stdDev * 3.8 + adjJump * 1.4 + underfilled) * varianceWeight;
}

// Dynamic Programming Multi-Page Pagination
// DP[p][i] = min cost to place first i photos across p pages
export function paginateAssetsWithDP(
  assets: PhotoAsset[],
  usableWidthMm: number,
  usableHeightMm: number,
  settings: AlbumSettings,
  exactPageTarget?: number | null
): { groups: PhotoAsset[][]; infeasibleReason: string | null; suggestions: string[] } {
  const n = assets.length;
  if (n === 0) return { groups: [], infeasibleReason: null, suggestions: [] };

  const preset = getLayoutDensityPreset(settings.layoutDensity);
  const densityOpts = getDensitySolverOptions(settings);
  const minK = Math.max(1, settings.minPhotosPerPage);
  const maxK = Math.max(minK, settings.maxPhotosPerPage);

  // Determine feasible page range
  const minPagesPossible = Math.ceil(n / maxK);
  const maxPagesPossible = Math.ceil(n / minK);

  if (exactPageTarget !== undefined && exactPageTarget !== null) {
    if (exactPageTarget < minPagesPossible) {
      return {
        groups: fallbackEvenChunk(assets, minPagesPossible),
        infeasibleReason: `Cannot fit ${n} photos into ${exactPageTarget} pages with at most ${maxK} photos per page.`,
        suggestions: [
          `Increase page count to at least ${minPagesPossible} pages.`,
          `Raise max photos per page to ${Math.ceil(n / Math.max(1, exactPageTarget))}.`,
          `Exclude some photos or reduce minimum photo size (${settings.minPhotoSizeMm} mm).`,
        ],
      };
    }
    if (exactPageTarget > maxPagesPossible) {
      return {
        groups: fallbackEvenChunk(assets, maxPagesPossible),
        infeasibleReason: `${n} photos cannot fill ${exactPageTarget} pages with at least ${minK} photo(s) per page.`,
        suggestions: [
          `Lower page count to at most ${maxPagesPossible} pages.`,
          `Import additional photographs to fill the requested count.`,
        ],
      };
    }
  }

  const evalSlice = (slice: PhotoAsset[]): FastPageMetrics =>
    estimatePageMetricsFast(
      slice,
      usableWidthMm,
      usableHeightMm,
      settings.photoGapMm,
      settings.minPhotoSizeMm,
      densityOpts
    );

  // Segment metrics memoization
  const segCache = new Map<string, FastPageMetrics>();
  const getSegMetrics = (start: number, end: number): FastPageMetrics => {
    const key = `${start}:${end}`;
    const c = segCache.get(key);
    if (c !== undefined) return c;
    const val = evalSlice(assets.slice(start, end));
    segCache.set(key, val);
    return val;
  };

  // Wide enough search window so DP picks dynamic photo counts rather than rigid fixed chunks
  const targetP =
    exactPageTarget ??
    Math.max(
      minPagesPossible,
      Math.min(maxPagesPossible, Math.round(n / Math.max(1, preset.id === 'compact' ? maxK * 0.72 : preset.id === 'spacious' ? (minK + maxK) * 0.48 : maxK * 0.62)))
    );

  const searchMinP = exactPageTarget ? exactPageTarget : minPagesPossible;
  const searchMaxP = exactPageTarget
    ? exactPageTarget
    : Math.min(maxPagesPossible, Math.max(minPagesPossible + 5, targetP + 4, Math.ceil(n / 1.5)));

  // Cap huge chapters to keep DP snappy on mobile/Android
  const effectiveMaxP = n > 120 && !exactPageTarget
    ? Math.min(searchMaxP, minPagesPossible + Math.max(8, Math.ceil(n * 0.14)))
    : searchMaxP;

  // Build DP table up to effectiveMaxP
  const INF = 1e9;
  const dp: number[][] = Array.from({ length: effectiveMaxP + 1 }, () => new Array(n + 1).fill(INF));
  const parent: number[][] = Array.from({ length: effectiveMaxP + 1 }, () => new Array(n + 1).fill(-1));
  dp[0][0] = 0;

  for (let p = 1; p <= effectiveMaxP; p++) {
    for (let i = 1; i <= n; i++) {
      for (let k = minK; k <= maxK && k <= i; k++) {
        if (dp[p - 1][i - k] >= INF) continue;
        const slice = assets.slice(i - k, i);
        const seg = getSegMetrics(i - k, i);
        const heroBonus =
          k === 1 && slice[0].isHero ? -0.55 : k > 2 && slice.some((a) => a.isHero) ? 0.5 : 0;
        // Mild per-page overhead so equal coverage prefers fewer, fuller pages (no sparse sprawl)
        const pageOverhead = preset.id === 'spacious' ? 0.12 : preset.id === 'compact' ? 0.65 : 0.42;
        const cost = dp[p - 1][i - k] + seg.cost + heroBonus + pageOverhead;
        if (cost < dp[p][i]) {
          dp[p][i] = cost;
          parent[p][i] = k;
        }
      }
    }
  }

  const backtrack = (pCount: number): PhotoAsset[][] => {
    const out: PhotoAsset[][] = [];
    let curI = n;
    let curP = pCount;
    while (curP > 0 && curI > 0) {
      const k = parent[curP][curI];
      if (k <= 0) break;
      out.unshift(assets.slice(curI - k, curI));
      curI -= k;
      curP--;
    }
    return out;
  };

  // Pick best page count evaluating album-wide coverage variance & underfill balance
  let bestP = searchMinP;
  let bestSeqScore = INF;
  for (let p = searchMinP; p <= effectiveMaxP; p++) {
    if (dp[p][n] >= INF) continue;
    const candidateGroups = backtrack(p);
    if (candidateGroups.length === 0) continue;
    const candidateMetrics = candidateGroups.map((g) => evalSlice(g));
    const seqScore = scoreGroupSequence(
      candidateMetrics,
      candidateGroups,
      preset.targetCoverageMin,
      preset.varianceWeight
    );
    if (seqScore < bestSeqScore) {
      bestSeqScore = seqScore;
      bestP = p;
    }
  }

  if (bestSeqScore >= INF) {
    return {
      groups: fallbackEvenChunk(assets, Math.max(1, targetP)),
      infeasibleReason: `Could not partition ${n} photos within current density constraints.`,
      suggestions: ['Try setting page count to Auto or widening photos-per-page limits.'],
    };
  }

  let groups = backtrack(bestP);

  // Local boundary rebalancing + underfilled-page redistribution within same chapter/section
  groups = redistributeUnderfilledGroups(
    groups,
    usableWidthMm,
    usableHeightMm,
    settings,
    Boolean(exactPageTarget)
  );

  return { groups, infeasibleReason: null, suggestions: [] };
}

// Re-evaluate adjacent pairs and redistribute or merge underfilled pages while protecting min size & PPI
function redistributeUnderfilledGroups(
  inputGroups: PhotoAsset[][],
  usableWidthMm: number,
  usableHeightMm: number,
  settings: AlbumSettings,
  preservePageCount: boolean
): PhotoAsset[][] {
  if (inputGroups.length < 2) return inputGroups;

  const preset = getLayoutDensityPreset(settings.layoutDensity);
  const densityOpts = getDensitySolverOptions(settings);
  const minK = Math.max(1, settings.minPhotosPerPage);
  const maxK = Math.max(minK, settings.maxPhotosPerPage);
  const minDimLimit = settings.minPhotoSizeMm - 0.1;
  const groups = inputGroups.map((g) => [...g]);

  const evalG = (g: PhotoAsset[]): FastPageMetrics =>
    estimatePageMetricsFast(
      g,
      usableWidthMm,
      usableHeightMm,
      settings.photoGapMm,
      settings.minPhotoSizeMm,
      densityOpts
    );

  // Pass 1: Optimize split point between every adjacent pair (a, b) considering combined cost & coverage jump
  let improved = true;
  let passes = 0;
  while (improved && passes < 4 && groups.length >= 2) {
    improved = false;
    passes++;
    for (let i = 0; i < groups.length - 1; i++) {
      const a = groups[i];
      const b = groups[i + 1];
      const combined = [...a, ...b];
      const curA = evalG(a);
      const curB = evalG(b);
      const curJump = Math.abs(curA.coverageRatio - curB.coverageRatio);
      const curPairScore = curA.cost + curB.cost + curJump * preset.varianceWeight * 1.4;

      let bestSplit = a.length;
      let bestPairScore = curPairScore;

      for (let split = minK; split <= combined.length - minK; split++) {
        const rightLen = combined.length - split;
        if (split > maxK || rightLen > maxK || split === a.length) continue;
        const na = combined.slice(0, split);
        const nb = combined.slice(split);
        const mA = evalG(na);
        const mB = evalG(nb);
        // Never trade down into tiny photos or severe low-res if current pair respects limits
        const currentOk = curA.minDimMm >= minDimLimit && curB.minDimMm >= minDimLimit;
        if (currentOk && (mA.minDimMm < minDimLimit || mB.minDimMm < minDimLimit)) continue;
        const jump = Math.abs(mA.coverageRatio - mB.coverageRatio);
        const pairScore = mA.cost + mB.cost + jump * preset.varianceWeight * 1.4;
        if (pairScore < bestPairScore - 0.08) {
          bestPairScore = pairScore;
          bestSplit = split;
        }
      }

      if (bestSplit !== a.length) {
        groups[i] = combined.slice(0, bestSplit);
        groups[i + 1] = combined.slice(bestSplit);
        improved = true;
      }
    }
  }

  // Pass 2: Merge genuinely underfilled non-hero pages with an adjacent page when safe
  if (!preservePageCount && groups.length >= 2) {
    let mergedAny = true;
    let mergeRounds = 0;
    while (mergedAny && mergeRounds < 4 && groups.length >= 2) {
      mergedAny = false;
      mergeRounds++;
      for (let i = 0; i < groups.length; i++) {
        const g = groups[i];
        if (g.length === 1 && g[0].isHero) continue;
        const m = evalG(g);
        const isLastOrphan = i === groups.length - 1 && g.length <= 2 && m.coverageRatio < preset.targetCoverageMin - 0.04;
        const isUnderfilled = m.coverageRatio < preset.targetCoverageMin - 0.06 || isLastOrphan;
        if (!isUnderfilled) continue;

        let bestTarget = -1;
        let bestGain = 0;
        for (const nbIdx of [i - 1, i + 1]) {
          if (nbIdx < 0 || nbIdx >= groups.length) continue;
          const nb = groups[nbIdx];
          if (nb.length === 1 && nb[0].isHero) continue;
          const merged = nbIdx < i ? [...nb, ...g] : [...g, ...nb];
          // Allow maxK normally, or maxK+1 only for rescue merges that keep physical dimensions & PPI safe
          const allowedMax = isLastOrphan || m.coverageRatio < preset.targetCoverageMin - 0.16 ? maxK + 1 : maxK;
          if (merged.length > allowedMax) continue;

          const mNb = evalG(nb);
          const mMerged = evalG(merged);
          if (mMerged.minDimMm < minDimLimit) continue;
          if (mMerged.lowestPpi < settings.warnPpi && Math.min(m.lowestPpi, mNb.lowestPpi) >= settings.warnPpi) continue;

          const beforeScore = m.cost + mNb.cost + (preset.id === 'spacious' ? 0.15 : 0.45);
          const improvesCov = mMerged.coverageRatio > Math.min(m.coverageRatio, mNb.coverageRatio) + 0.04;
          const gain = beforeScore - mMerged.cost;
          if ((gain > 0.05 || (isLastOrphan && mMerged.coverageRatio >= preset.targetCoverageMin - 0.08 && gain > -0.6)) && improvesCov) {
            if (gain > bestGain || bestTarget === -1) {
              bestGain = gain;
              bestTarget = nbIdx;
            }
          }
        }

        if (bestTarget !== -1) {
          const leftIdx = Math.min(i, bestTarget);
          const rightIdx = Math.max(i, bestTarget);
          groups.splice(leftIdx, 2, [...groups[leftIdx], ...groups[rightIdx]]);
          mergedAny = true;
          break;
        }
      }
    }
  }

  return groups;
}

function fallbackEvenChunk(assets: PhotoAsset[], numPages: number): PhotoAsset[][] {
  const groups: PhotoAsset[][] = [];
  const p = Math.max(1, numPages);
  const base = Math.floor(assets.length / p);
  let rem = assets.length % p;
  let idx = 0;
  for (let i = 0; i < p; i++) {
    const size = base + (rem > 0 ? 1 : 0);
    if (rem > 0) rem--;
    if (size > 0) groups.push(assets.slice(idx, idx + size));
    idx += size;
  }
  return groups;
}

export function buildDividerPage(
  chapter: Chapter,
  settings: AlbumSettings,
  existingPageId?: string,
  templateId?: DividerTemplateId,
  chapterAssets: PhotoAsset[] = [],
  bgOverride?: string,
  showDividerRule?: boolean
): AlbumPage {
  const effectiveTemplate: DividerTemplateId =
    templateId ?? chapter.dividerTemplateId ?? settings.defaultDividerTemplateId ?? 'minimal';
  const effectiveShowRule =
    showDividerRule ?? chapter.showDividerRule ?? settings.defaultShowDividerRule ?? true;
  const built = buildDividerElementsForTemplate(
    chapter,
    settings,
    effectiveTemplate,
    chapterAssets,
    bgOverride,
    effectiveShowRule
  );
  const bg = bgOverride || chapter.backgroundOverride || built.suggestedBg || settings.backgroundColor;
  const pageId = existingPageId ?? createStableId('page');

  return {
    id: pageId,
    chapterId: chapter.id,
    kind: 'divider',
    trimWidthMm: settings.trimWidthMm,
    trimHeightMm: settings.trimHeightMm,
    background: bg,
    frame: built.suggestedFrame ?? null,
    dividerTemplateId: effectiveTemplate,
    showDividerRule: effectiveShowRule,
    elements: built.elements,
    locked: chapter.locked,
    layoutSeed: settings.layoutSeed,
    layoutCost: 0,
    coverageRatio: 0,
    templateId: `divider:${effectiveTemplate}`,
    isChapterStart: true,
    isAutoGenerated: true,
  };
}

export function rebuildDividerPageWithTemplate(
  page: AlbumPage,
  chapter: Chapter,
  chapterAssets: PhotoAsset[],
  settings: AlbumSettings,
  templateId: DividerTemplateId,
  keepCustomBg = true,
  showDividerRule?: boolean
): AlbumPage {
  const bgOverride = keepCustomBg ? page.background : undefined;
  const effectiveShowRule =
    showDividerRule ?? page.showDividerRule ?? chapter.showDividerRule ?? settings.defaultShowDividerRule ?? true;
  const rebuilt = buildDividerPage(
    chapter,
    settings,
    page.id,
    templateId,
    chapterAssets,
    bgOverride,
    effectiveShowRule
  );
  return {
    ...rebuilt,
    background:
      templateId === 'stamp-editorial' && !chapter.backgroundOverride && page.background === settings.backgroundColor
        ? '#8C2D1F'
        : page.background,
    frame: templateId === 'framed-card' ? rebuilt.frame : page.frame ?? null,
    showDividerRule: effectiveShowRule,
    locked: page.locked,
  };
}

export function buildSectionDividerPage(
  chapter: Chapter,
  section: ChapterSection,
  settings: AlbumSettings,
  existingPageId?: string
): AlbumPage {
  const bg = chapter.backgroundOverride || settings.backgroundColor;
  const pageId = existingPageId ?? createStableId('page');
  const marginX = Math.max(settings.marginOuterMm, settings.marginInnerMm) + 10;
  const contentW = settings.trimWidthMm - marginX * 2;
  const centerY = settings.trimHeightMm * 0.44;
  const elements: PageElement[] = [];

  elements.push({
    id: createStableId('el'),
    type: 'text',
    xMm: marginX,
    yMm: centerY - 12,
    widthMm: contentW,
    heightMm: 8,
    rotationDeg: 0,
    fitMode: 'contain',
    crop: null,
    text: {
      content: chapter.title,
      fontFamily: settings.bodyFont,
      fontSizePt: 9,
      fontWeight: 500,
      italic: false,
      color: settings.accentColor,
      align: 'center',
      lineHeight: 1.3,
      letterSpacingEm: 0.08,
    },
    style: {},
    zIndex: 51,
    locked: false,
    isAutoGenerated: true,
  });

  elements.push({
    id: createStableId('el'),
    type: 'text',
    xMm: marginX,
    yMm: centerY,
    widthMm: contentW,
    heightMm: 22,
    rotationDeg: 0,
    fitMode: 'contain',
    crop: null,
    text: {
      content: section.title || 'Untitled Section',
      fontFamily: settings.headingFont,
      fontSizePt: 26,
      fontWeight: 500,
      italic: false,
      color: settings.textColor,
      align: 'center',
      lineHeight: 1.18,
    },
    style: {},
    zIndex: 52,
    locked: false,
    isAutoGenerated: true,
  });

  const showSecRule = chapter.showDividerRule ?? settings.defaultShowDividerRule ?? true;
  if (showSecRule) {
    elements.push({
      id: createStableId('el'),
      type: 'divider-line',
      xMm: settings.trimWidthMm / 2 - 10,
      yMm: centerY + 24,
      widthMm: 20,
      heightMm: 0.35,
      rotationDeg: 0,
      fitMode: 'contain',
      crop: null,
      style: { backgroundColor: settings.accentColor, opacity: 0.45 },
      zIndex: 53,
      locked: false,
      isAutoGenerated: true,
    });
  }

  if (section.description) {
    const descH = Math.max(10, estimateWrappedTextHeightMm(section.description, contentW * 0.7, 10.5, 1.5));
    elements.push({
      id: createStableId('el'),
      type: 'text',
      xMm: settings.trimWidthMm / 2 - contentW * 0.35,
      yMm: centerY + 30,
      widthMm: contentW * 0.7,
      heightMm: descH + 4,
      rotationDeg: 0,
      fitMode: 'contain',
      crop: null,
      text: {
        content: section.description,
        fontFamily: settings.bodyFont,
        fontSizePt: 10.5,
        fontWeight: 400,
        italic: true,
        color: settings.textColor,
        align: 'center',
        lineHeight: 1.5,
      },
      style: { opacity: 0.78 },
      zIndex: 54,
      locked: false,
      isAutoGenerated: true,
    });
  }

  return {
    id: pageId,
    chapterId: chapter.id,
    sectionId: section.id,
    kind: 'divider',
    trimWidthMm: settings.trimWidthMm,
    trimHeightMm: settings.trimHeightMm,
    background: bg,
    elements,
    locked: section.locked || chapter.locked,
    layoutSeed: settings.layoutSeed,
    layoutCost: 0,
    coverageRatio: 0,
    templateId: 'divider',
    isChapterStart: true,
    isAutoGenerated: true,
  };
}

export function composeSinglePage(
  group: PhotoAsset[],
  chapter: Chapter | null,
  pageNumber: number,
  settings: AlbumSettings,
  seed: number,
  previousSig: string | null,
  includeInlineHeading: boolean,
  templateOverride?: string | null,
  existingPageId?: string,
  section?: ChapterSection | null,
  forceFullBleed?: boolean,
  textBand?: PageTextBandConfig | null
): AlbumPage {
  const isFullBleed = forceFullBleed ?? settings.layoutDensity === 'full-bleed';
  const margins = getPageMargins(settings, pageNumber, isFullBleed);
  const bg = isFullBleed
    ? (settings.fullBleedBorderColor || settings.backgroundColor)
    : (chapter?.backgroundOverride || settings.backgroundColor);
  const elements: PageElement[] = [];
  const effectiveTemplate = templateOverride ?? settings.defaultTemplateId ?? 'auto';
  const defaultFrameId = settings.defaultPhotoFrame && settings.defaultPhotoFrame !== 'none'
    ? settings.defaultPhotoFrame
    : undefined;
  const defaultFrameStyle = defaultFrameId ? getPhotoFramePreset(defaultFrameId).style : null;

  if (INSPIRED_PAGE_TEMPLATES.has(effectiveTemplate) && group.length > 0) {
    let bandTop = 0;
    let bandBottom = 0;
    if (textBand && textBand.placement !== 'none') {
      const showTop = textBand.placement === 'top' || textBand.placement === 'both';
      const showBottom = textBand.placement === 'bottom' || textBand.placement === 'both';
      if (showTop && textBand.title.trim()) bandTop = 18;
      if (showBottom && (textBand.description.trim() || (!showTop && textBand.title.trim()))) bandBottom = 20;
    }
    const inspiredEls = buildInspiredPageLayout(
      effectiveTemplate,
      group,
      {
        leftMm: margins.leftMm,
        topMm: margins.topMm + bandTop,
        widthMm: margins.usableWidthMm,
        heightMm: Math.max(30, margins.usableHeightMm - bandTop - bandBottom),
      },
      settings.trimWidthMm,
      settings.trimHeightMm,
      settings,
      seed,
      chapter,
      textBand
    );
    if (effectiveTemplate !== 'editorial-title-frame' && textBand && textBand.placement !== 'none') {
      const showTop = textBand.placement === 'top' || textBand.placement === 'both';
      const showBottom = textBand.placement === 'bottom' || textBand.placement === 'both';
      if (showTop && textBand.title.trim()) {
        inspiredEls.push({
          id: createStableId('el'),
          type: 'text',
          xMm: margins.leftMm,
          yMm: Math.max(6, margins.topMm * 0.55),
          widthMm: margins.usableWidthMm,
          heightMm: 12,
          rotationDeg: 0,
          fitMode: 'contain',
          crop: null,
          text: {
            content: textBand.title.trim(),
            fontFamily: settings.headingFont,
            fontSizePt: 18,
            fontWeight: 600,
            italic: false,
            color: settings.textColor,
            align: textBand.align,
            lineHeight: 1.2,
          },
          style: {},
          zIndex: 62,
          locked: false,
          isAutoGenerated: true,
        });
      }
      if (showBottom && (textBand.description.trim() || (!showTop && textBand.title.trim()))) {
        const text = showTop ? textBand.description.trim() : [textBand.title.trim(), textBand.description.trim()].filter(Boolean).join('\n');
        inspiredEls.push({
          id: createStableId('el'),
          type: 'text',
          xMm: margins.leftMm,
          yMm: settings.trimHeightMm - Math.max(18, settings.marginBottomMm + 2),
          widthMm: margins.usableWidthMm,
          heightMm: 16,
          rotationDeg: 0,
          fitMode: 'contain',
          crop: null,
          text: {
            content: text,
            fontFamily: settings.bodyFont,
            fontSizePt: 9.5,
            fontWeight: 400,
            italic: false,
            color: settings.textColor,
            align: textBand.align,
            lineHeight: 1.45,
          },
          style: { opacity: 0.8 },
          zIndex: 63,
          locked: false,
          isAutoGenerated: true,
        });
      }
    }
    return {
      id: existingPageId ?? createStableId('page'),
      chapterId: chapter?.id ?? null,
      sectionId: section?.id ?? null,
      kind: 'content',
      trimWidthMm: settings.trimWidthMm,
      trimHeightMm: settings.trimHeightMm,
      background: chapter?.backgroundOverride || settings.backgroundColor,
      frame: settings.pageFrame ?? null,
      fullBleed: false,
      textBand: textBand ?? null,
      elements: inspiredEls,
      locked: false,
      layoutSeed: seed,
      layoutCost: 0.1,
      coverageRatio: 0.88,
      templateId: effectiveTemplate,
      isChapterStart: includeInlineHeading,
      isAutoGenerated: true,
    };
  }

  if (isFullBleed) {
    const mosaic = solveFullBleedMosaicLayout(group, {
      usableWidthMm: margins.usableWidthMm,
      usableHeightMm: margins.usableHeightMm,
      gapMm: Math.max(0, settings.photoGapMm),
      minPhotoSizeMm: settings.minPhotoSizeMm,
      seed,
      previousPageSignature: previousSig,
      templateOverride: effectiveTemplate,
    });

    if (mosaic) {
      mosaic.rects.forEach((rect, idx) => {
        const asset = group[rect.photoIndex] ?? group[idx];
        if (!asset) return;
        const slotAr = rect.widthMm / Math.max(0.5, rect.heightMm);
        const imgAr = Number.isFinite(asset.aspectRatio) && asset.aspectRatio > 0.05 ? asset.aspectRatio : 1.5;
        const crop = getDefaultCoverCrop(imgAr, slotAr);
        elements.push({
          id: createStableId('el'),
          type: 'photo',
          assetId: asset.id,
          xMm: Number((margins.leftMm + rect.xMm).toFixed(3)),
          yMm: Number((margins.topMm + rect.yMm).toFixed(3)),
          widthMm: Number(rect.widthMm.toFixed(3)),
          heightMm: Number(rect.heightMm.toFixed(3)),
          rotationDeg: 0,
          fitMode: 'cover',
          crop,
          caption: asset.caption || '',
          title: asset.title || '',
          showCaption: false,
          captionHeightMm: 0,
          style: defaultFrameStyle && defaultFrameId
            ? { ...defaultFrameStyle, framePreset: defaultFrameId, opacity: 1 }
            : { borderRadiusMm: 0, opacity: 1 },
          zIndex: idx + 1,
          locked: false,
          isAutoGenerated: true,
        });
      });
    }

    return {
      id: existingPageId ?? createStableId('page'),
      chapterId: chapter?.id ?? null,
      sectionId: section?.id ?? null,
      kind: 'content',
      trimWidthMm: settings.trimWidthMm,
      trimHeightMm: settings.trimHeightMm,
      background: bg,
      frame: settings.pageFrame ?? null,
      fullBleed: true,
      elements,
      locked: false,
      layoutSeed: seed,
      layoutCost: mosaic?.totalCost ?? null,
      coverageRatio: 1.0,
      templateId: effectiveTemplate,
      isChapterStart: includeInlineHeading,
      isAutoGenerated: true,
    };
  }

  let reservedTopMm = 0;

  if (includeInlineHeading && (section || chapter)) {
    const headingText = section ? section.title : chapter!.title;
    const headingSize = section ? 15 : 18;
    const titleH = Math.max(9, estimateWrappedTextHeightMm(headingText, margins.usableWidthMm, headingSize, 1.2));
    elements.push({
      id: createStableId('el'),
      type: 'text',
      xMm: margins.leftMm,
      yMm: margins.topMm,
      widthMm: margins.usableWidthMm,
      heightMm: titleH,
      rotationDeg: 0,
      fitMode: 'contain',
      crop: null,
      text: {
        content: headingText,
        fontFamily: settings.headingFont,
        fontSizePt: headingSize,
        fontWeight: 500,
        italic: false,
        color: settings.textColor,
        align: 'left',
        lineHeight: 1.2,
      },
      style: {},
      zIndex: 55,
      locked: false,
      isAutoGenerated: true,
    });
    reservedTopMm += titleH + 2;

    const meta = section
      ? [chapter?.title, section.description].filter(Boolean).join(' · ')
      : [chapter?.dateLabel, chapter?.location].filter(Boolean).join(' · ');
    if (meta) {
      elements.push({
        id: createStableId('el'),
        type: 'text',
        xMm: margins.leftMm,
        yMm: margins.topMm + reservedTopMm - 1,
        widthMm: margins.usableWidthMm,
        heightMm: 6,
        rotationDeg: 0,
        fitMode: 'contain',
        crop: null,
        text: {
          content: meta,
          fontFamily: settings.bodyFont,
          fontSizePt: 8.5,
          fontWeight: 400,
          italic: false,
          color: settings.accentColor,
          align: 'left',
          lineHeight: 1.3,
        },
        style: { opacity: 0.85 },
        zIndex: 56,
        locked: false,
        isAutoGenerated: true,
      });
      reservedTopMm += 6;
    }

    reservedTopMm += 5; // Breath between heading and photos
  }

  let reservedBottomMm = 0;
  if (textBand && textBand.placement !== 'none' && !isFullBleed) {
    const showTop = textBand.placement === 'top' || textBand.placement === 'both';
    const showBottom = textBand.placement === 'bottom' || textBand.placement === 'both';
    if (showTop && textBand.title.trim()) {
      const th = Math.max(10, estimateWrappedTextHeightMm(textBand.title, margins.usableWidthMm, 17, 1.2));
      elements.push({
        id: createStableId('el'),
        type: 'text',
        xMm: margins.leftMm,
        yMm: margins.topMm + reservedTopMm,
        widthMm: margins.usableWidthMm,
        heightMm: th,
        rotationDeg: 0,
        fitMode: 'contain',
        crop: null,
        text: {
          content: textBand.title.trim(),
          fontFamily: settings.headingFont,
          fontSizePt: 17,
          fontWeight: 600,
          italic: false,
          color: settings.textColor,
          align: textBand.align,
          lineHeight: 1.2,
        },
        style: {},
        zIndex: 60,
        locked: false,
        isAutoGenerated: true,
      });
      reservedTopMm += th + (textBand.description.trim() && !showBottom ? 2 : 5);
      if (!showBottom && textBand.description.trim()) {
        const dh = Math.max(7, estimateWrappedTextHeightMm(textBand.description, margins.usableWidthMm, 9.5, 1.4));
        elements.push({
          id: createStableId('el'),
          type: 'text',
          xMm: margins.leftMm,
          yMm: margins.topMm + reservedTopMm,
          widthMm: margins.usableWidthMm,
          heightMm: dh,
          rotationDeg: 0,
          fitMode: 'contain',
          crop: null,
          text: {
            content: textBand.description.trim(),
            fontFamily: settings.bodyFont,
            fontSizePt: 9.5,
            fontWeight: 400,
            italic: false,
            color: settings.textColor,
            align: textBand.align,
            lineHeight: 1.4,
          },
          style: { opacity: 0.78 },
          zIndex: 61,
          locked: false,
          isAutoGenerated: true,
        });
        reservedTopMm += dh + 4;
      }
    }
    if (showBottom && (textBand.description.trim() || (!showTop && textBand.title.trim()))) {
      const bottomText = showTop
        ? textBand.description.trim()
        : [textBand.title.trim(), textBand.description.trim()].filter(Boolean).join('\n');
      const bh = Math.max(10, estimateWrappedTextHeightMm(bottomText, margins.usableWidthMm * 0.9, 9.5, 1.45));
      reservedBottomMm = Math.min(34, bh + 5);
      elements.push({
        id: createStableId('el'),
        type: 'text',
        xMm: margins.leftMm + margins.usableWidthMm * 0.05,
        yMm: settings.trimHeightMm - margins.bottomMm - bh,
        widthMm: margins.usableWidthMm * 0.9,
        heightMm: bh,
        rotationDeg: 0,
        fitMode: 'contain',
        crop: null,
        text: {
          content: bottomText,
          fontFamily: settings.bodyFont,
          fontSizePt: 9.5,
          fontWeight: 400,
          italic: false,
          color: settings.textColor,
          align: textBand.align,
          lineHeight: 1.45,
        },
        style: { opacity: 0.8 },
        zIndex: 62,
        locked: false,
        isAutoGenerated: true,
      });
    }
  }

  const hasAnyCaption =
    settings.showCaptions ||
    group.some((a) => Boolean((a.caption && a.caption.trim()) || (a.title && a.title.trim())));
  const maxCaptionReserve = hasAnyCaption
    ? Math.min(
        18,
        Math.max(
          settings.showCaptions ? 9 : 0,
          ...group.map((a) => {
            const text = (a.caption || a.title || '').trim();
            if (!text) return 0;
            const estW = Math.max(45, margins.usableWidthMm / Math.max(1, Math.min(2, group.length)));
            return estimateWrappedTextHeightMm(text, estW, 8, 1.35) + 3.5;
          })
        )
      )
    : 0;
  const captionReserveMm = maxCaptionReserve;
  const imgAreaTop = margins.topMm + reservedTopMm;
  const imgAreaHeight = Math.max(20, margins.usableHeightMm - reservedTopMm - reservedBottomMm);

  const solverOptions: SolverOptions = {
    usableWidthMm: margins.usableWidthMm,
    usableHeightMm: imgAreaHeight,
    gapMm: settings.photoGapMm,
    minPhotoSizeMm: settings.minPhotoSizeMm,
    targetPpi: settings.targetPpi,
    warnPpi: settings.warnPpi,
    seed,
    populationSize: settings.gaPopulationSize,
    iterations: settings.gaIterations,
    previousPageSignature: previousSig,
    captionHeightPerPhotoMm: captionReserveMm,
    ...getDensitySolverOptions(settings),
  };

  let solved = null;
  if (effectiveTemplate && effectiveTemplate !== 'auto') {
    const tTree = buildTemplateTree(group, effectiveTemplate, captionReserveMm);
    solved =
      evaluateSlicingTree(tTree, solverOptions) ??
      evaluateSlicingTree(tTree, { ...solverOptions, enforceMinSizeHard: false });
  }
  if (!solved) {
    solved = solveBestPageLayout(group, solverOptions);
  }

  if (solved) {
    const hasSnugFrame = Boolean(
      defaultFrameStyle &&
        (defaultFrameStyle.framePaddingMm > 0 ||
          defaultFrameStyle.borderWidthMm > 0 ||
          defaultFrameStyle.scallopedBorder ||
          defaultFrameStyle.tapeColor)
    );
    const framePad = defaultFrameStyle?.framePaddingMm ?? 0;

    solved.rects.forEach((rect, idx) => {
      const asset = group[rect.photoIndex] ?? group[idx];
      if (!asset) return;
      const showCap = settings.showCaptions && Boolean(asset.caption || asset.title);
      const capReserve = showCap ? captionReserveMm : 0;
      const rawBox = {
        xMm: margins.leftMm + rect.xMm,
        yMm: imgAreaTop + rect.yMm,
        widthMm: rect.widthMm,
        heightMm: Math.max(8, rect.heightMm - capReserve),
      };
      const fitted = hasSnugFrame
        ? snugBoxToImageAspect(rawBox, asset.aspectRatio, framePad)
        : rawBox;
      elements.push({
        id: createStableId('el'),
        type: 'photo',
        assetId: asset.id,
        xMm: Number(fitted.xMm.toFixed(3)),
        yMm: Number(fitted.yMm.toFixed(3)),
        widthMm: Number(fitted.widthMm.toFixed(3)),
        heightMm: Number((fitted.heightMm + capReserve).toFixed(3)),
        rotationDeg: 0,
        fitMode: 'contain', // No unintended cropping by default!
        crop: null,
        caption: asset.caption || '',
        title: asset.title || '',
        showCaption: showCap,
        captionHeightMm: captionReserveMm,
        style: defaultFrameStyle && defaultFrameId
          ? { ...defaultFrameStyle, framePreset: defaultFrameId, opacity: 1 }
          : { borderRadiusMm: 0, opacity: 1 },
        zIndex: idx + 1,
        locked: false,
        isAutoGenerated: true,
      });
    });
  }

  return {
    id: existingPageId ?? createStableId('page'),
    chapterId: chapter?.id ?? null,
    sectionId: section?.id ?? null,
    kind: 'content',
    trimWidthMm: settings.trimWidthMm,
    trimHeightMm: settings.trimHeightMm,
    background: bg,
    frame: settings.pageFrame ?? null,
    fullBleed: false,
    textBand: textBand ?? null,
    elements,
    locked: false,
    layoutSeed: seed,
    layoutCost: solved?.totalCost ?? null,
    coverageRatio: solved?.coverageRatio ?? null,
    templateId: effectiveTemplate,
    isChapterStart: includeInlineHeading,
    isAutoGenerated: true,
  };
}

// Proportionally scale all elements on a page when trim dimensions change
export function scalePageElementsToTrim(
  page: AlbumPage,
  newWidthMm: number,
  newHeightMm: number
): AlbumPage {
  if (
    Math.abs(page.trimWidthMm - newWidthMm) < 0.01 &&
    Math.abs(page.trimHeightMm - newHeightMm) < 0.01
  ) {
    return page;
  }
  const sx = newWidthMm / Math.max(1, page.trimWidthMm);
  const sy = newHeightMm / Math.max(1, page.trimHeightMm);
  const uniform = Math.min(sx, sy);

  const elements = page.elements.map((el) => {
    if (el.type === 'photo') {
      return {
        ...el,
        xMm: Number((el.xMm * sx).toFixed(3)),
        yMm: Number((el.yMm * sy).toFixed(3)),
        widthMm: Number(Math.max(8, el.widthMm * uniform).toFixed(3)),
        heightMm: Number(Math.max(8, el.heightMm * uniform).toFixed(3)),
      };
    }
    return {
      ...el,
      xMm: Number((el.xMm * sx).toFixed(3)),
      yMm: Number((el.yMm * sy).toFixed(3)),
      widthMm: Number(Math.max(10, el.widthMm * sx).toFixed(3)),
      heightMm: Number(Math.max(4, el.heightMm * sy).toFixed(3)),
    };
  });

  return {
    ...page,
    trimWidthMm: newWidthMm,
    trimHeightMm: newHeightMm,
    elements,
  };
}

// Apply updated global style/dimensions while preserving individual page and element overrides
export function reapplyThemeToPage(
  page: AlbumPage,
  chapter: Chapter | null,
  prevSettings: AlbumSettings,
  nextSettings: AlbumSettings
): AlbumPage {
  const matchesPrevBg =
    page.background.toLowerCase() === prevSettings.backgroundColor.toLowerCase();
  const nextBg = matchesPrevBg ? nextSettings.backgroundColor : page.background;

  if (page.kind === 'divider' && chapter) {
    if (page.locked) {
      return {
        ...scalePageElementsToTrim(page, nextSettings.trimWidthMm, nextSettings.trimHeightMm),
        background: nextBg,
      };
    }
    const rebuilt = buildDividerPage(chapter, nextSettings, page.id);
    return {
      ...rebuilt,
      background: nextBg,
      locked: page.locked,
    };
  }

  const scaled = scalePageElementsToTrim(page, nextSettings.trimWidthMm, nextSettings.trimHeightMm);
  const nextElements = scaled.elements.map((el) => {
    if (el.type === 'text' && el.text && el.isAutoGenerated) {
      const matchesPrevTextColor =
        el.text.color.toLowerCase() === prevSettings.textColor.toLowerCase();
      const matchesPrevAccent =
        el.text.color.toLowerCase() === prevSettings.accentColor.toLowerCase();
      const matchesPrevHeading = el.text.fontFamily === prevSettings.headingFont;
      const matchesPrevBody = el.text.fontFamily === prevSettings.bodyFont;
      return {
        ...el,
        text: {
          ...el.text,
          color: matchesPrevTextColor
            ? nextSettings.textColor
            : matchesPrevAccent
              ? nextSettings.accentColor
              : el.text.color,
          fontFamily: matchesPrevHeading
            ? nextSettings.headingFont
            : matchesPrevBody
              ? nextSettings.bodyFont
              : el.text.fontFamily,
        },
      };
    }
    if (el.type === 'photo' && el.isAutoGenerated && nextSettings.showCaptions !== prevSettings.showCaptions) {
      return {
        ...el,
        showCaption: nextSettings.showCaptions && Boolean(el.caption || el.title),
      };
    }
    return el;
  });

  return {
    ...scaled,
    background: nextBg,
    elements: nextElements,
  };
}

// Build complete album respecting chapters, per-photo overrides, manual text blocks, and locks
export function generateAlbumPages(
  chapters: Chapter[],
  assetMap: Map<string, PhotoAsset>,
  existingPages: AlbumPage[],
  settings: AlbumSettings
): { pages: AlbumPage[]; telemetry: LayoutTelemetry } {
  const start = performance.now();
  const nextPages: AlbumPage[] = [];
  let photosPlaced = 0;
  let photosExcluded = 0;
  let infeasibleReason: string | null = null;
  const suggestions: string[] = [];

  // Preserve locked pages indexed by chapterId
  const lockedByChapter = new Map<string, AlbumPage[]>();
  const lockedGlobalAssetIds = new Set<string>();
  const placedOnOtherChapterPages = new Map<string, string>(); // assetId -> chapterId

  for (const p of existingPages) {
    if (p.locked && p.chapterId) {
      const arr = lockedByChapter.get(p.chapterId) ?? [];
      arr.push(scalePageElementsToTrim(p, settings.trimWidthMm, settings.trimHeightMm));
      lockedByChapter.set(p.chapterId, arr);
      for (const el of p.elements) {
        if (el.type === 'photo' && el.assetId) lockedGlobalAssetIds.add(el.assetId);
      }
    }
    if (p.chapterId && p.kind === 'content') {
      for (const el of p.elements) {
        if (el.type === 'photo' && el.assetId && !placedOnOtherChapterPages.has(el.assetId)) {
          placedOnOtherChapterPages.set(el.assetId, p.chapterId);
        }
      }
    }
  }

  // Harvest existing per-photo overrides (captions, titles, crops, fitMode, style) and manual text blocks per chapter
  const photoOverrides = new Map<string, Partial<PageElement>>();
  const manualTextByChapter = new Map<string, PageElement[]>();
  const chapterPageAssetOrder = new Map<string, string[]>();
  const dividerBgByChapter = new Map<string, string>();

  for (const p of existingPages) {
    const chId = p.chapterId;
    if (p.kind === 'divider' && chId && p.background) {
      dividerBgByChapter.set(chId, p.background);
    }
    if (!chId || p.locked || p.kind !== 'content') continue;

    const orderList = chapterPageAssetOrder.get(chId) ?? [];
    for (const el of p.elements) {
      if (el.type === 'photo' && el.assetId) {
        if (!orderList.includes(el.assetId)) orderList.push(el.assetId);
        if (!photoOverrides.has(el.assetId)) {
          photoOverrides.set(el.assetId, {
            caption: el.caption,
            title: el.title,
            showCaption: el.showCaption,
            crop: el.crop,
            fitMode: el.fitMode,
            rotationDeg: el.rotationDeg,
            style: el.style,
          });
        }
      } else if (el.type === 'text' && !el.isAutoGenerated && el.text?.content.trim()) {
        const scaledPage = scalePageElementsToTrim(p, settings.trimWidthMm, settings.trimHeightMm);
        const scaledEl = scaledPage.elements.find((se) => se.id === el.id) ?? el;
        const list = manualTextByChapter.get(chId) ?? [];
        list.push(scaledEl);
        manualTextByChapter.set(chId, list);
      }
    }
    chapterPageAssetOrder.set(chId, orderList);
  }

  let runningPageNumber = 1;
  let previousSig: string | null = null;

  // Gather the authoritative list of assets belonging to each chapter (actual current page membership first)
  const chapterAssetsById = new Map<string, PhotoAsset[]>();
  for (const ch of chapters) {
    const idsFromPages = chapterPageAssetOrder.get(ch.id) ?? [];
    const seen = new Set<string>(idsFromPages);
    const mergedIds = [...idsFromPages];
    for (const id of ch.assetIds) {
      if (seen.has(id)) continue;
      // If user dragged this photo onto another chapter's page, keep it with that chapter instead
      const ownerCh = placedOnOtherChapterPages.get(id);
      if (ownerCh && ownerCh !== ch.id) continue;
      seen.add(id);
      mergedIds.push(id);
    }
    const list = mergedIds
      .map((id) => assetMap.get(id))
      .filter((a): a is PhotoAsset => Boolean(a));
    chapterAssetsById.set(ch.id, list);
  }

  // Handle fixed targetPageCount distributed proportionally across unlocked chapters
  const unlockedChapters = chapters.filter((c) => !c.locked);
  const totalUnlockedIncluded = unlockedChapters.reduce((sum, ch) => {
    const list = chapterAssetsById.get(ch.id) ?? [];
    return sum + list.filter((a) => a.included && !a.qualityFlags.includes('corrupt')).length;
  }, 0);

  let dividerCount = 0;
  for (const ch of chapters) {
    if (!ch.locked && ch.dividerStyle === 'divider-page') dividerCount++;
  }
  const lockedPageCount = existingPages.filter((p) => p.locked).length;
  const fixedContentBudget =
    settings.targetPageCount === 'auto'
      ? null
      : Math.max(1, settings.targetPageCount - lockedPageCount - dividerCount);

  const applyOverridesToPage = (page: AlbumPage): AlbumPage => {
    const nextElements = page.elements.map((el) => {
      if (el.type === 'photo' && el.assetId) {
        const ov = photoOverrides.get(el.assetId);
        if (ov) {
          return {
            ...el,
            caption: ov.caption !== undefined ? ov.caption : el.caption,
            title: ov.title !== undefined ? ov.title : el.title,
            showCaption:
              ov.showCaption !== undefined
                ? ov.showCaption
                : settings.showCaptions && Boolean(ov.caption || ov.title || el.caption || el.title),
            crop: ov.crop !== undefined ? ov.crop : el.crop,
            fitMode: ov.fitMode ?? el.fitMode,
            rotationDeg: ov.rotationDeg ?? el.rotationDeg,
            style: ov.style ? { ...el.style, ...ov.style } : el.style,
          };
        }
      }
      return el;
    });
    return { ...page, elements: nextElements };
  };

  for (let cIdx = 0; cIdx < chapters.length; cIdx++) {
    const ch = chapters[cIdx];

    if (ch.locked) {
      const existingChPages = existingPages.filter((p) => p.chapterId === ch.id);
      for (const p of existingChPages) {
        nextPages.push(scalePageElementsToTrim(p, settings.trimWidthMm, settings.trimHeightMm));
        photosPlaced += p.elements.filter((e) => e.type === 'photo').length;
        runningPageNumber++;
      }
      continue;
    }

    const chapterAssetsRaw = chapterAssetsById.get(ch.id) ?? [];
    const included = chapterAssetsRaw.filter((a) => a.included && !a.qualityFlags.includes('corrupt'));
    photosExcluded += chapterAssetsRaw.length - included.length;

    const sortedAssets = sortAssetsForChapter(included, settings.autoSortByDate);

    // Exclude assets that already sit on locked pages in this chapter (or any locked page)
    const lockedChPages = lockedByChapter.get(ch.id) ?? [];
    const assetsToPaginate = sortedAssets.filter((a) => !lockedGlobalAssetIds.has(a.id));

    const sections = ch.sections ?? [];
    const hasSections = sections.length > 0;

    if (ch.dividerStyle === 'divider-page') {
      const existingDivider = existingPages.find(
        (p) => p.chapterId === ch.id && !p.sectionId && p.kind === 'divider' && !p.locked
      );
      const divider = buildDividerPage(ch, settings, existingDivider?.id);
      const customBg = dividerBgByChapter.get(ch.id);
      if (customBg && existingDivider && customBg !== settings.backgroundColor && ch.backgroundOverride) {
        divider.background = customBg;
      }
      nextPages.push(divider);
      runningPageNumber++;
    }

    for (const lp of lockedChPages) {
      nextPages.push(lp);
      photosPlaced += lp.elements.filter((e) => e.type === 'photo').length;
      runningPageNumber++;
    }

    const chapterManualTexts = manualTextByChapter.get(ch.id) ?? [];
    const chapterCreatedStartIdx = nextPages.length;

    // Hierarchical path: when chapter has nested sections, preserve exact section order & headings
    if (hasSections) {
      const sectionAssetIdSet = new Set<string>();
      for (const sec of sections) {
        for (const id of sec.assetIds) sectionAssetIdSet.add(id);
      }

      // Direct chapter photos (not assigned to any section)
      const directAssets = assetsToPaginate.filter((a) => !sectionAssetIdSet.has(a.id));
      if (directAssets.length > 0) {
        const margins = getPageMargins(settings, runningPageNumber);
        const dp = paginateAssetsWithDP(
          directAssets,
          margins.usableWidthMm,
          margins.usableHeightMm,
          settings,
          null
        );
        for (let gIdx = 0; gIdx < dp.groups.length; gIdx++) {
          const group = dp.groups[gIdx];
          const includeInlineHeading = gIdx === 0 && ch.dividerStyle === 'inline';
          const page = applyOverridesToPage(
            composeSinglePage(
              group,
              ch,
              runningPageNumber,
              settings,
              settings.layoutSeed + runningPageNumber * 131 + cIdx * 17,
              previousSig,
              includeInlineHeading
            )
          );
          previousSig = page.elements
            .filter((e) => e.type === 'photo')
            .map((e) => Math.round(e.widthMm))
            .join(',');
          nextPages.push(page);
          photosPlaced += group.length;
          runningPageNumber++;
        }
      }

      // Render each section in order (depth-first as stored)
      for (let sIdx = 0; sIdx < sections.length; sIdx++) {
        const sec = sections[sIdx];
        if (sec.locked) {
          const existingSecPages = existingPages.filter(
            (p) => p.chapterId === ch.id && p.sectionId === sec.id
          );
          for (const p of existingSecPages) {
            nextPages.push(scalePageElementsToTrim(p, settings.trimWidthMm, settings.trimHeightMm));
            photosPlaced += p.elements.filter((e) => e.type === 'photo').length;
            runningPageNumber++;
          }
          continue;
        }

        const secAssetsRaw = sec.assetIds
          .map((id) => assetMap.get(id))
          .filter((a): a is PhotoAsset => Boolean(a));
        const secIncluded = secAssetsRaw.filter(
          (a) => a.included && !a.qualityFlags.includes('corrupt') && !lockedGlobalAssetIds.has(a.id)
        );
        const secSorted = sortAssetsForChapter(secIncluded, settings.autoSortByDate);

        if (sec.dividerStyle === 'divider-page' && (secSorted.length > 0 || sec.description)) {
          const existingSecDivider = existingPages.find(
            (p) => p.chapterId === ch.id && p.sectionId === sec.id && p.kind === 'divider' && !p.locked
          );
          nextPages.push(buildSectionDividerPage(ch, sec, settings, existingSecDivider?.id));
          runningPageNumber++;
        }

        if (secSorted.length === 0) continue;

        let secRemaining = secSorted;
        if (sec.dividerStyle === 'opening-spread' && secRemaining.length > 0) {
          const heroIdx = Math.max(0, secRemaining.findIndex((a) => a.isHero));
          const hero = secRemaining[heroIdx];
          secRemaining = secRemaining.filter((_, i) => i !== heroIdx);
          const openingPage = applyOverridesToPage(
            composeSinglePage(
              [hero],
              ch,
              runningPageNumber,
              settings,
              settings.layoutSeed + runningPageNumber * 97 + sIdx * 29,
              previousSig,
              true,
              null,
              undefined,
              sec
            )
          );
          nextPages.push(openingPage);
          photosPlaced += 1;
          runningPageNumber++;
        }

        if (secRemaining.length > 0) {
          const margins = getPageMargins(settings, runningPageNumber);
          const dp = paginateAssetsWithDP(
            secRemaining,
            margins.usableWidthMm,
            margins.usableHeightMm,
            settings,
            null
          );
          if (dp.infeasibleReason) {
            infeasibleReason = dp.infeasibleReason;
            suggestions.push(...dp.suggestions);
          }
          for (let gIdx = 0; gIdx < dp.groups.length; gIdx++) {
            const group = dp.groups[gIdx];
            const includeInlineHeading = gIdx === 0 && sec.dividerStyle === 'inline';
            const page = applyOverridesToPage(
              composeSinglePage(
                group,
                ch,
                runningPageNumber,
                settings,
                settings.layoutSeed + runningPageNumber * 131 + cIdx * 17 + sIdx * 13,
                previousSig,
                includeInlineHeading,
                null,
                undefined,
                sec
              )
            );
            previousSig = page.elements
              .filter((e) => e.type === 'photo')
              .map((e) => Math.round(e.widthMm))
              .join(',');
            nextPages.push(page);
            photosPlaced += group.length;
            runningPageNumber++;
          }
        }
      }

      if (chapterManualTexts.length > 0 && nextPages.length > chapterCreatedStartIdx) {
        const firstContentPage = nextPages[chapterCreatedStartIdx];
        nextPages[chapterCreatedStartIdx] = {
          ...firstContentPage,
          elements: [...firstContentPage.elements, ...chapterManualTexts],
        };
      }
      continue;
    }

    if (assetsToPaginate.length === 0) {
      // If chapter has manual text blocks even without photos, keep them on a blank content page
      if (chapterManualTexts.length > 0) {
        nextPages.push({
          id: createStableId('page'),
          chapterId: ch.id,
          sectionId: null,
          kind: 'content',
          trimWidthMm: settings.trimWidthMm,
          trimHeightMm: settings.trimHeightMm,
          background: ch.backgroundOverride || settings.backgroundColor,
          elements: chapterManualTexts,
          locked: false,
          layoutSeed: settings.layoutSeed,
          layoutCost: null,
          coverageRatio: 0,
          templateId: settings.defaultTemplateId ?? 'auto',
          isAutoGenerated: false,
        });
        runningPageNumber++;
      }
      continue;
    }

    // Optional opening spread hero photo
    let remaining = assetsToPaginate;
    if (ch.dividerStyle === 'opening-spread' && remaining.length > 0) {
      const heroIdx = Math.max(0, remaining.findIndex((a) => a.isHero));
      const hero = remaining[heroIdx];
      remaining = remaining.filter((_, i) => i !== heroIdx);
      const openingPage = applyOverridesToPage(
        composeSinglePage(
          [hero],
          ch,
          runningPageNumber,
          settings,
          settings.layoutSeed + runningPageNumber * 97 + cIdx * 31,
          previousSig,
          true
        )
      );
      nextPages.push(openingPage);
      photosPlaced += 1;
      runningPageNumber++;
    }

    if (remaining.length > 0) {
      const margins = getPageMargins(settings, runningPageNumber);
      let chapterTargetPages: number | null = null;
      if (fixedContentBudget !== null && totalUnlockedIncluded > 0) {
        const ratio = included.length / totalUnlockedIncluded;
        chapterTargetPages = Math.max(1, Math.round(fixedContentBudget * ratio));
      }

      const dp = paginateAssetsWithDP(
        remaining,
        margins.usableWidthMm,
        margins.usableHeightMm,
        settings,
        chapterTargetPages
      );

      if (dp.infeasibleReason) {
        infeasibleReason = dp.infeasibleReason;
        suggestions.push(...dp.suggestions);
      }

      for (let gIdx = 0; gIdx < dp.groups.length; gIdx++) {
        const group = dp.groups[gIdx];
        const includeInlineHeading = gIdx === 0 && ch.dividerStyle === 'inline';
        const page = applyOverridesToPage(
          composeSinglePage(
            group,
            ch,
            runningPageNumber,
            settings,
            settings.layoutSeed + runningPageNumber * 131 + cIdx * 17,
            previousSig,
            includeInlineHeading
          )
        );
        previousSig = page.elements
          .filter((e) => e.type === 'photo')
          .map((e) => Math.round(e.widthMm))
          .join(',');
        nextPages.push(page);
        photosPlaced += group.length;
        runningPageNumber++;
      }
    }

    // Restore any manual text blocks added to this chapter onto its first unlocked content page
    if (chapterManualTexts.length > 0 && nextPages.length > chapterCreatedStartIdx) {
      const firstContentPage = nextPages[chapterCreatedStartIdx];
      nextPages[chapterCreatedStartIdx] = {
        ...firstContentPage,
        elements: [...firstContentPage.elements, ...chapterManualTexts],
      };
    }
  }

  const contentPages = nextPages.filter((p) => p.kind === 'content' && p.coverageRatio !== null);
  const averageCoverage =
    contentPages.length > 0
      ? contentPages.reduce((s, p) => s + (p.coverageRatio ?? 0), 0) / contentPages.length
      : 0;
  const averageCost =
    contentPages.length > 0
      ? contentPages.reduce((s, p) => s + (p.layoutCost ?? 0), 0) / contentPages.length
      : 0;

  return {
    pages: nextPages,
    telemetry: {
      durationMs: Math.round((performance.now() - start) * 10) / 10,
      pagesGenerated: nextPages.length,
      photosPlaced,
      photosExcluded,
      averageCoverage,
      averageCost,
      infeasibleReason,
      suggestions: Array.from(new Set(suggestions)),
    },
  };
}

// Regenerate a single chapter independently while keeping all other pages untouched
export function regenerateSingleChapter(
  chapter: Chapter,
  allPages: AlbumPage[],
  assetMap: Map<string, PhotoAsset>,
  settings: AlbumSettings,
  newSeed: number
): AlbumPage[] {
  if (chapter.locked) return allPages;
  const firstIdx = allPages.findIndex((p) => p.chapterId === chapter.id);
  const updatedSettings = { ...settings, layoutSeed: newSeed };
  const generated = generateAlbumPages([chapter], assetMap, allPages.filter((p) => p.chapterId === chapter.id), updatedSettings);

  if (firstIdx === -1) {
    return [...allPages, ...generated.pages];
  }
  const before = allPages.slice(0, firstIdx).filter((p) => p.chapterId !== chapter.id);
  const after = allPages.slice(firstIdx).filter((p) => p.chapterId !== chapter.id);
  return [...before, ...generated.pages, ...after];
}

// Regenerate a single page while preserving locked elements, per-photo overrides, and manual text
export function regenerateSinglePage(
  page: AlbumPage,
  chapter: Chapter | null,
  pageNumber: number,
  assetMap: Map<string, PhotoAsset>,
  settings: AlbumSettings,
  newSeed: number,
  templateOverride?: string | null
): AlbumPage {
  if (page.locked) return page;
  const photoElements = page.elements.filter((e) => e.type === 'photo' && e.assetId);
  const lockedElements = page.elements.filter((e) => e.locked);
  const manualTextElements = page.elements.filter((e) => e.type === 'text' && !e.isAutoGenerated && !e.locked);
  const overrides = new Map<string, Partial<PageElement>>();
  for (const el of photoElements) {
    if (el.assetId) {
      overrides.set(el.assetId, {
        caption: el.caption,
        title: el.title,
        showCaption: el.showCaption,
        crop: el.crop,
        fitMode: el.fitMode,
        rotationDeg: el.rotationDeg,
        style: el.style,
      });
    }
  }
  const unlockedPhotos = photoElements
    .filter((e) => !e.locked)
    .map((e) => {
      const base = assetMap.get(e.assetId!);
      if (!base) return null;
      const ov = overrides.get(e.assetId!);
      if (ov?.showCaption && (ov.caption || ov.title)) {
        return {
          ...base,
          caption: ov.caption ?? base.caption,
          title: ov.title ?? base.title,
        };
      }
      return base;
    })
    .filter((a): a is PhotoAsset => Boolean(a));

  if (unlockedPhotos.length === 0) return page;

  const anyVisibleCaption =
    settings.showCaptions ||
    photoElements.some((el) => el.showCaption && Boolean(el.caption?.trim() || el.title?.trim()));
  const pageSettings = anyVisibleCaption ? { ...settings, showCaptions: true } : settings;

  const section = page.sectionId ? chapter?.sections?.find((s) => s.id === page.sectionId) ?? null : null;
  const includeInline = section
    ? Boolean(page.isChapterStart && section.dividerStyle === 'inline')
    : Boolean(page.isChapterStart && chapter?.dividerStyle === 'inline');

  const rebuilt = composeSinglePage(
    unlockedPhotos,
    chapter,
    pageNumber,
    pageSettings,
    newSeed,
    null,
    includeInline,
    templateOverride ?? page.templateId,
    page.id,
    section,
    page.fullBleed,
    page.textBand ?? null
  );

  // Preserve custom per-page background, textBand & page frame if user customized them individually
  rebuilt.background = page.background;
  rebuilt.frame = page.frame ?? rebuilt.frame;
  rebuilt.textBand = page.textBand ?? rebuilt.textBand;

  // Restore per-photo overrides (for full-bleed pages, keep freshly matched cover crop unless user zoomed manually)
  rebuilt.elements = rebuilt.elements.map((el) => {
    if (el.type === 'photo' && el.assetId) {
      const ov = overrides.get(el.assetId);
      if (ov) {
        return {
          ...el,
          caption: ov.caption !== undefined ? ov.caption : el.caption,
          title: ov.title !== undefined ? ov.title : el.title,
          showCaption: rebuilt.fullBleed ? false : (ov.showCaption !== undefined ? ov.showCaption : el.showCaption),
          crop: rebuilt.fullBleed ? el.crop : (ov.crop !== undefined ? ov.crop : el.crop),
          fitMode: rebuilt.fullBleed ? 'cover' : (ov.fitMode ?? el.fitMode),
          rotationDeg: ov.rotationDeg ?? el.rotationDeg,
          style: ov.style ? { ...el.style, ...ov.style } : el.style,
        };
      }
    }
    return el;
  });

  // Merge preserved manual text (always stacked above photos) & locked elements on top
  if (manualTextElements.length > 0) {
    const elevated = manualTextElements.map((t) => ({
      ...t,
      zIndex: Math.max(50, t.zIndex),
    }));
    rebuilt.elements = [...rebuilt.elements, ...elevated];
  }
  if (lockedElements.length > 0) {
    const nonPhotoAuto = rebuilt.elements.filter((e) => e.type !== 'text' || !lockedElements.some((l) => l.id === e.id));
    rebuilt.elements = [...nonPhotoAuto, ...lockedElements];
  }
  return rebuilt;
}

// Immediately reflect edited chapter/section title, subtitle, location, or description on divider & heading pages
export function syncChapterTextIntoPages(
  pages: AlbumPage[],
  chapter: Chapter,
  settings: AlbumSettings,
  assetMap?: Map<string, PhotoAsset>
): AlbumPage[] {
  return pages.map((page) => {
    if (page.chapterId !== chapter.id) return page;
    const sec = page.sectionId ? chapter.sections?.find((s) => s.id === page.sectionId) ?? null : null;

    if (sec) {
      if (page.kind === 'divider') {
        const rebuilt = buildSectionDividerPage(chapter, sec, settings, page.id);
        return { ...rebuilt, locked: page.locked, background: page.background, frame: page.frame ?? rebuilt.frame };
      }
      if (page.isChapterStart && sec.dividerStyle === 'inline') {
        let updatedHeading = false;
        let updatedMeta = false;
        const nextEls = page.elements.map((el) => {
          if (el.type === 'text' && el.isAutoGenerated && el.text) {
            if (!updatedHeading) {
              updatedHeading = true;
              return { ...el, text: { ...el.text, content: sec.title } };
            }
            if (!updatedMeta) {
              updatedMeta = true;
              const meta = [chapter.title, sec.description].filter(Boolean).join(' · ');
              return { ...el, text: { ...el.text, content: meta } };
            }
          }
          return el;
        });
        return { ...page, elements: nextEls };
      }
      return page;
    }

    if (page.kind === 'divider') {
      const existingAssets: PhotoAsset[] = [];
      if (assetMap) {
        for (const el of page.elements) {
          if (el.type === 'photo' && el.assetId) {
            const a = assetMap.get(el.assetId);
            if (a && !existingAssets.some((x) => x.id === a.id)) existingAssets.push(a);
          }
        }
        if (existingAssets.length === 0) {
          for (const id of chapter.assetIds) {
            const a = assetMap.get(id);
            if (a && !existingAssets.some((x) => x.id === a.id)) existingAssets.push(a);
            if (existingAssets.length >= 4) break;
          }
        }
      }
      const tplId = page.dividerTemplateId ?? chapter.dividerTemplateId ?? settings.defaultDividerTemplateId ?? 'minimal';
      const showRule = page.showDividerRule ?? chapter.showDividerRule ?? settings.defaultShowDividerRule ?? true;
      const rebuilt = buildDividerPage(chapter, settings, page.id, tplId, existingAssets, page.background, showRule);
      return {
        ...rebuilt,
        locked: page.locked,
        background: page.background,
        frame: page.frame ?? rebuilt.frame,
        showDividerRule: showRule,
      };
    }
    if (page.isChapterStart && chapter.dividerStyle === 'inline') {
      let updatedHeading = false;
      const nextEls = page.elements.map((el) => {
        if (el.type === 'text' && el.isAutoGenerated && !updatedHeading && el.text) {
          updatedHeading = true;
          return { ...el, text: { ...el.text, content: chapter.title } };
        }
        return el;
      });
      return { ...page, elements: nextEls };
    }
    return page;
  });
}

function sortPhotoElementsReadingOrder(elements: PageElement[]): PageElement[] {
  return [...elements].sort((a, b) => {
    const rowDiff = Math.round(a.yMm / 12) - Math.round(b.yMm / 12);
    if (rowDiff !== 0) return rowDiff;
    if (Math.abs(a.xMm - b.xMm) > 0.5) return a.xMm - b.xMm;
    return a.zIndex - b.zIndex;
  });
}

function harvestElementOverrides(elements: PageElement[]): Map<string, Partial<PageElement>> {
  const map = new Map<string, Partial<PageElement>>();
  for (const el of elements) {
    if (el.type === 'photo' && el.assetId) {
      map.set(el.assetId, {
        caption: el.caption,
        title: el.title,
        showCaption: el.showCaption,
        crop: el.crop,
        fitMode: el.fitMode,
        rotationDeg: el.rotationDeg,
        style: el.style,
      });
    }
  }
  return map;
}

function recomposePageWithPhotoList(
  page: AlbumPage,
  unlockedPhotoEls: PageElement[],
  overrides: Map<string, Partial<PageElement>>,
  chapter: Chapter | null,
  pageNumber: number,
  assetMap: Map<string, PhotoAsset>,
  settings: AlbumSettings
): AlbumPage {
  const lockedElements = page.elements.filter((e) => e.locked);
  const manualTextElements = page.elements.filter((e) => e.type === 'text' && !e.isAutoGenerated && !e.locked);

  const assets: PhotoAsset[] = [];
  for (const el of unlockedPhotoEls) {
    if (!el.assetId) continue;
    const base = assetMap.get(el.assetId);
    if (!base) continue;
    const ov = overrides.get(el.assetId);
    if (ov?.showCaption && (ov.caption || ov.title)) {
      assets.push({
        ...base,
        caption: ov.caption ?? base.caption,
        title: ov.title ?? base.title,
      });
    } else {
      assets.push(base);
    }
  }

  if (assets.length === 0) {
    const autoText = page.elements.filter((e) => e.type === 'text' && e.isAutoGenerated && !e.locked);
    return {
      ...page,
      elements: [...autoText, ...manualTextElements, ...lockedElements],
      coverageRatio: 0,
      layoutCost: null,
    };
  }

  const anyVisibleCaption =
    settings.showCaptions ||
    unlockedPhotoEls.some((el) => {
      const ov = el.assetId ? overrides.get(el.assetId) : undefined;
      return Boolean((ov?.showCaption ?? el.showCaption) && (ov?.caption?.trim() || ov?.title?.trim() || el.caption?.trim() || el.title?.trim()));
    });

  const isFullBleed = Boolean(page.fullBleed);
  const pageSettings: AlbumSettings = {
    ...settings,
    showCaptions: isFullBleed ? false : anyVisibleCaption,
    layoutDensity: isFullBleed
      ? 'full-bleed'
      : settings.layoutDensity === 'full-bleed'
        ? 'balanced'
        : settings.layoutDensity,
  };

  const section = page.sectionId ? chapter?.sections?.find((s) => s.id === page.sectionId) ?? null : null;
  const includeInline = section
    ? Boolean(page.isChapterStart && section.dividerStyle === 'inline')
    : Boolean(page.isChapterStart && chapter?.dividerStyle === 'inline');

  const rebuilt = composeSinglePage(
    assets,
    chapter,
    pageNumber,
    pageSettings,
    page.layoutSeed + 37,
    null,
    includeInline,
    'auto',
    page.id,
    section,
    isFullBleed
  );

  rebuilt.background = page.background;
  rebuilt.frame = page.frame ?? rebuilt.frame;
  rebuilt.fullBleed = isFullBleed;

  rebuilt.elements = rebuilt.elements.map((el) => {
    if (el.type === 'photo' && el.assetId) {
      const ov = overrides.get(el.assetId);
      if (ov) {
        return {
          ...el,
          caption: ov.caption !== undefined ? ov.caption : el.caption,
          title: ov.title !== undefined ? ov.title : el.title,
          showCaption: isFullBleed ? false : (ov.showCaption !== undefined ? ov.showCaption : el.showCaption),
          crop: isFullBleed ? el.crop : (ov.crop !== undefined ? ov.crop : el.crop),
          fitMode: isFullBleed ? 'cover' : (ov.fitMode ?? el.fitMode),
          rotationDeg: ov.rotationDeg ?? el.rotationDeg,
          style: ov.style ? { ...el.style, ...ov.style } : el.style,
        };
      }
    }
    return el;
  });

  if (manualTextElements.length > 0) {
    rebuilt.elements = [
      ...rebuilt.elements,
      ...manualTextElements.map((t) => ({ ...t, zIndex: Math.max(50, t.zIndex) })),
    ];
  }
  if (lockedElements.length > 0) {
    const nonPhotoAuto = rebuilt.elements.filter((e) => e.type !== 'text' || !lockedElements.some((l) => l.id === e.id));
    rebuilt.elements = [...nonPhotoAuto, ...lockedElements];
  }

  return rebuilt;
}

export interface CrossChapterMoveInfo {
  direction: 'increase' | 'decrease';
  sourceChapterTitle: string;
  targetChapterTitles: string[];
  count: number;
}

export interface AdjustPagePhotoCountResult {
  pages: AlbumPage[];
  activePageIndex: number;
  actualCount: number;
  movedCount: number;
  direction: 'increase' | 'decrease' | 'none';
  createdPage: boolean;
  removedPages: number;
  clamped: boolean;
  reason?: string;
  crossChapterInfo?: CrossChapterMoveInfo;
}

export function adjustPagePhotoCount(
  pages: AlbumPage[],
  chapters: Chapter[],
  pageId: string,
  requestedCount: number,
  assetMap: Map<string, PhotoAsset>,
  settings: AlbumSettings
): AdjustPagePhotoCountResult {
  const pageIdx = pages.findIndex((p) => p.id === pageId);
  if (pageIdx === -1) {
    return {
      pages,
      activePageIndex: 0,
      actualCount: 0,
      movedCount: 0,
      direction: 'none',
      createdPage: false,
      removedPages: 0,
      clamped: false,
      reason: 'Page not found.',
    };
  }

  const page = pages[pageIdx];
  if (page.locked || page.kind !== 'content') {
    const count = page.elements.filter((e) => e.type === 'photo' && e.assetId).length;
    return {
      pages,
      activePageIndex: pageIdx,
      actualCount: count,
      movedCount: 0,
      direction: 'none',
      createdPage: false,
      removedPages: 0,
      clamped: false,
      reason: page.locked ? 'Page is locked.' : 'Only content pages can adjust photo count.',
    };
  }

  const lockedPhotos = page.elements.filter((e) => e.type === 'photo' && e.assetId && e.locked);
  const currentUnlocked = sortPhotoElementsReadingOrder(
    page.elements.filter((e) => e.type === 'photo' && e.assetId && !e.locked)
  );
  const currentTotal = lockedPhotos.length + currentUnlocked.length;
  const minAllowed = Math.max(1, lockedPhotos.length);

  // Harvest overrides across all unlocked content pages so moved photos keep styles/captions/crops
  const allOverrides = new Map<string, Partial<PageElement>>();
  for (const p of pages) {
    if (p.kind !== 'content') continue;
    const ovs = harvestElementOverrides(p.elements);
    ovs.forEach((v, k) => allOverrides.set(k, v));
  }

  const chapterMap = new Map(chapters.map((c) => [c.id, c]));
  const desired = Math.max(minAllowed, Math.floor(requestedCount));
  const clampedLow = requestedCount < minAllowed;

  if (desired === currentTotal) {
    return {
      pages,
      activePageIndex: pageIdx,
      actualCount: currentTotal,
      movedCount: 0,
      direction: 'none',
      createdPage: false,
      removedPages: 0,
      clamped: clampedLow,
      reason: clampedLow ? `A page needs at least ${minAllowed} photo(s).` : undefined,
    };
  }

  const nextPages = [...pages];

  // INCREASE: pull from front of next unlocked content page(s)
  if (desired > currentTotal) {
    let need = desired - currentTotal;
    const pulled: PageElement[] = [];
    const removeIds = new Set<string>();
    const crossedChapterTitles = new Set<string>();
    let removedPages = 0;

    for (let i = pageIdx + 1; i < nextPages.length && need > 0; i++) {
      const donor = nextPages[i];
      if (donor.kind !== 'content' || donor.locked) continue;

      const donorUnlocked = sortPhotoElementsReadingOrder(
        donor.elements.filter((e) => e.type === 'photo' && e.assetId && !e.locked)
      );
      if (donorUnlocked.length === 0) continue;

      const takeCount = Math.min(need, donorUnlocked.length);
      const taken = donorUnlocked.slice(0, takeCount);
      const remaining = donorUnlocked.slice(takeCount);
      pulled.push(...taken);
      need -= takeCount;

      if ((donor.chapterId ?? null) !== (page.chapterId ?? null)) {
        const donorChTitle = donor.chapterId ? (chapterMap.get(donor.chapterId)?.title || 'Untitled Chapter') : 'Unassigned';
        crossedChapterTitles.add(donorChTitle);
      }

      const hasOtherContent =
        remaining.length > 0 ||
        donor.elements.some((e) => e.locked) ||
        donor.elements.some((e) => e.type === 'text' && !e.isAutoGenerated);

      if (!hasOtherContent) {
        removeIds.add(donor.id);
        removedPages++;
      } else {
        const donorChapter = donor.chapterId ? chapterMap.get(donor.chapterId) ?? null : null;
        nextPages[i] = recomposePageWithPhotoList(
          donor,
          remaining,
          allOverrides,
          donorChapter,
          i + 1,
          assetMap,
          settings
        );
      }
    }

    if (pulled.length === 0) {
      return {
        pages,
        activePageIndex: pageIdx,
        actualCount: currentTotal,
        movedCount: 0,
        direction: 'none',
        createdPage: false,
        removedPages: 0,
        clamped: true,
        reason: 'No photos available on following pages.',
      };
    }

    const updatedCurrentList = [...currentUnlocked, ...pulled];
    const ch = page.chapterId ? chapterMap.get(page.chapterId) ?? null : null;
    nextPages[pageIdx] = recomposePageWithPhotoList(
      page,
      updatedCurrentList,
      allOverrides,
      ch,
      pageIdx + 1,
      assetMap,
      settings
    );

    const finalPages = removeIds.size > 0 ? nextPages.filter((p) => !removeIds.has(p.id)) : nextPages;
    const finalIdx = finalPages.findIndex((p) => p.id === page.id);
    const sourceChapterTitle = ch?.title || 'Unassigned';
    return {
      pages: finalPages,
      activePageIndex: finalIdx >= 0 ? finalIdx : pageIdx,
      actualCount: lockedPhotos.length + updatedCurrentList.length,
      movedCount: pulled.length,
      direction: 'increase',
      createdPage: false,
      removedPages,
      clamped: need > 0,
      reason: need > 0 ? 'Pulled all available photos from following pages.' : undefined,
      crossChapterInfo:
        crossedChapterTitles.size > 0
          ? {
              direction: 'increase',
              sourceChapterTitle,
              targetChapterTitles: Array.from(crossedChapterTitles),
              count: pulled.length,
            }
          : undefined,
    };
  }

  // DECREASE: push last unlocked photo(s) to the front of the next unlocked content page (or create one)
  const removeCount = Math.min(currentTotal - desired, currentUnlocked.length);
  if (removeCount <= 0) {
    return {
      pages,
      activePageIndex: pageIdx,
      actualCount: currentTotal,
      movedCount: 0,
      direction: 'none',
      createdPage: false,
      removedPages: 0,
      clamped: true,
      reason: 'Locked photos cannot be moved off this page.',
    };
  }

  const keptOnCurrent = currentUnlocked.slice(0, currentUnlocked.length - removeCount);
  const pushedOut = currentUnlocked.slice(currentUnlocked.length - removeCount);
  const ch = page.chapterId ? chapterMap.get(page.chapterId) ?? null : null;

  nextPages[pageIdx] = recomposePageWithPhotoList(
    page,
    keptOnCurrent,
    allOverrides,
    ch,
    pageIdx + 1,
    assetMap,
    settings
  );

  // Find next unlocked content page
  let nextContentIdx = -1;
  for (let i = pageIdx + 1; i < nextPages.length; i++) {
    if (nextPages[i].kind === 'content' && !nextPages[i].locked) {
      nextContentIdx = i;
      break;
    }
  }

  let createdPage = false;
  let crossChapterInfo: CrossChapterMoveInfo | undefined;
  if (nextContentIdx !== -1) {
    const dest = nextPages[nextContentIdx];
    const destUnlocked = sortPhotoElementsReadingOrder(
      dest.elements.filter((e) => e.type === 'photo' && e.assetId && !e.locked)
    );
    const destChapter = dest.chapterId ? chapterMap.get(dest.chapterId) ?? null : null;
    if ((dest.chapterId ?? null) !== (page.chapterId ?? null)) {
      crossChapterInfo = {
        direction: 'decrease',
        sourceChapterTitle: ch?.title || 'Unassigned',
        targetChapterTitles: [destChapter?.title || 'Unassigned'],
        count: removeCount,
      };
    }
    nextPages[nextContentIdx] = recomposePageWithPhotoList(
      dest,
      [...pushedOut, ...destUnlocked],
      allOverrides,
      destChapter,
      nextContentIdx + 1,
      assetMap,
      settings
    );
  } else {
    createdPage = true;
    const insertIdx = pageIdx + 1;
    const blankDest: AlbumPage = {
      id: createStableId('page'),
      chapterId: page.chapterId,
      sectionId: page.sectionId ?? null,
      kind: 'content',
      trimWidthMm: settings.trimWidthMm,
      trimHeightMm: settings.trimHeightMm,
      background: page.background,
      frame: page.frame ?? settings.pageFrame ?? null,
      fullBleed: Boolean(page.fullBleed),
      elements: [],
      locked: false,
      layoutSeed: page.layoutSeed + 53,
      layoutCost: null,
      coverageRatio: 0,
      templateId: 'auto',
      isAutoGenerated: true,
    };
    const newPage = recomposePageWithPhotoList(
      blankDest,
      pushedOut,
      allOverrides,
      ch,
      insertIdx + 1,
      assetMap,
      settings
    );
    nextPages.splice(insertIdx, 0, newPage);
  }

  return {
    pages: nextPages,
    activePageIndex: pageIdx,
    actualCount: lockedPhotos.length + keptOnCurrent.length,
    movedCount: removeCount,
    direction: 'decrease',
    createdPage,
    removedPages: 0,
    clamped: clampedLow,
    reason: clampedLow ? `A page needs at least ${minAllowed} photo(s).` : undefined,
    crossChapterInfo,
  };
}

export function applyVarietyLayoutsToAlbum(
  pages: AlbumPage[],
  chapters: Chapter[],
  assetMap: Map<string, PhotoAsset>,
  settings: AlbumSettings,
  poolId: VarietyStylePoolId,
  seed: number,
  chapterIdFilter?: string | null
): { pages: AlbumPage[]; updatedCount: number } {
  const chapterMap = new Map(chapters.map((c) => [c.id, c]));
  let prevTemplate: string | null = null;
  let updatedCount = 0;
  const nextPages = pages.map((page, idx) => {
    if (page.kind !== 'content' || page.locked) return page;
    if (chapterIdFilter && page.chapterId !== chapterIdFilter) return page;
    const photoCount = page.elements.filter((e) => e.type === 'photo' && e.assetId).length;
    if (photoCount === 0) return page;
    const chosen = pickVarietyTemplate(poolId, seed, idx, prevTemplate, photoCount);
    prevTemplate = chosen;
    const ch = page.chapterId ? chapterMap.get(page.chapterId) ?? null : null;
    const rebuilt = regenerateSinglePage(
      page,
      ch,
      idx + 1,
      assetMap,
      { ...settings, layoutDensity: settings.layoutDensity === 'full-bleed' ? 'balanced' : settings.layoutDensity },
      seed + idx * 137,
      chosen
    );
    updatedCount++;
    return {
      ...rebuilt,
      fullBleed: false,
      background: page.background,
    };
  });
  return { pages: nextPages, updatedCount };
}


