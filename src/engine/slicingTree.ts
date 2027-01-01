import type { LayoutDensity, PhotoAsset } from '../types/photobook';

export type CutDirection = 'V' | 'H'; // V = side by side (shared height), H = stacked (shared width)

export interface SlicingLeaf {
  kind: 'leaf';
  photoIndex: number;
  assetId: string;
  aspectRatio: number; // orientedWidth / orientedHeight
  importance: number;
  orientedWidthPx: number;
  orientedHeightPx: number;
  captionReserveMm: number;
}

export interface SlicingBranch {
  kind: 'branch';
  cut: CutDirection;
  left: SlicingNode;
  right: SlicingNode;
}

export type SlicingNode = SlicingLeaf | SlicingBranch;

interface AffineNode {
  alpha: number;
  gamma: number;
  left?: AffineNode;
  right?: AffineNode;
}

export interface PlacedRect {
  photoIndex: number;
  assetId: string;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number; // Image box height (excludes caption reserve below)
  captionReserveMm: number;
  effectivePpi: number;
}

export interface SlicingResult {
  rects: PlacedRect[];
  usedWidthMm: number;
  usedHeightMm: number;
  coverageRatio: number;
  totalCost: number;
  sizeCost: number;
  emptySpaceCost: number;
  edgeWasteCost: number;
  balanceCost: number;
  readingOrderCost: number;
  lowResCost: number;
  repetitionCost: number;
  minDimMm: number;
  lowestPpi: number;
  signature: string;
}

export interface SolverOptions {
  usableWidthMm: number;
  usableHeightMm: number;
  gapMm: number;
  minPhotoSizeMm: number;
  targetPpi: number;
  warnPpi: number;
  seed: number;
  populationSize: number;
  iterations: number;
  previousPageSignature?: string | null;
  captionHeightPerPhotoMm?: number;
  enforceMinSizeHard?: boolean;
  density?: LayoutDensity;
  targetCoverageMin?: number;
  targetCoverageMax?: number;
  emptySpaceWeight?: number;
  edgeWasteWeight?: number;
  internalSlackWeight?: number;
  sizeWeight?: number;
  balanceWeight?: number;
  readingOrderWeight?: number;
}

export interface FastPageMetrics {
  cost: number;
  coverageRatio: number;
  minDimMm: number;
  lowestPpi: number;
  edgeWaste: number;
}

// Reproducible Mulberry32 PRNG
export function createSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeLeaves(assets: PhotoAsset[], captionHeightMm = 0): SlicingLeaf[] {
  return assets.map((a, idx) => {
    const safeAr = Number.isFinite(a.aspectRatio) && a.aspectRatio > 0.05 && a.aspectRatio < 20 ? a.aspectRatio : 1.5;
    const cap = captionHeightMm > 0 && (a.caption?.trim() || a.title?.trim()) ? captionHeightMm : 0;
    return {
      kind: 'leaf',
      photoIndex: idx,
      assetId: a.id,
      aspectRatio: safeAr,
      importance: Math.max(0.5, a.isHero ? Math.max(3, a.importance) : a.importance || 1),
      orientedWidthPx: Math.max(1, a.orientedWidthPx || 1200),
      orientedHeightPx: Math.max(1, a.orientedHeightPx || Math.round(1200 / safeAr)),
      captionReserveMm: cap,
    };
  });
}

// Exact bottom-up affine computation: width = alpha * height + gamma
function computeAffine(node: SlicingNode, gapMm: number): AffineNode {
  if (node.kind === 'leaf') {
    return { alpha: node.aspectRatio, gamma: 0 };
  }
  const L = computeAffine(node.left, gapMm);
  const R = computeAffine(node.right, gapMm);
  if (node.cut === 'V') {
    // Side-by-side children sharing height
    return {
      alpha: L.alpha + R.alpha,
      gamma: L.gamma + R.gamma + gapMm,
      left: L,
      right: R,
    };
  } else {
    // Stacked children sharing width
    const s = 1 / L.alpha + 1 / R.alpha;
    const alpha = 1 / s;
    const gamma = alpha * (L.gamma / L.alpha + R.gamma / R.alpha - gapMm);
    return { alpha, gamma, left: L, right: R };
  }
}

export function treeSignature(node: SlicingNode): string {
  if (node.kind === 'leaf') return `${node.photoIndex}`;
  return `${node.cut}(${treeSignature(node.left)},${treeSignature(node.right)})`;
}

// Evaluate a slicing tree in O(n) time, verifying all hard geometric constraints
export function evaluateSlicingTree(
  root: SlicingNode,
  options: SolverOptions
): SlicingResult | null {
  const {
    usableWidthMm: W,
    usableHeightMm: H,
    gapMm: g,
    minPhotoSizeMm,
    targetPpi,
    warnPpi,
    previousPageSignature,
    enforceMinSizeHard = true,
    density = 'balanced',
    targetCoverageMin = density === 'compact' ? 0.86 : density === 'spacious' ? 0.60 : 0.80,
    targetCoverageMax = density === 'compact' ? 0.96 : density === 'spacious' ? 0.78 : 0.92,
    emptySpaceWeight = density === 'compact' ? 6.2 : density === 'spacious' ? 2.2 : 4.8,
    edgeWasteWeight = density === 'compact' ? 5.5 : density === 'spacious' ? 1.6 : 4.2,
    internalSlackWeight = density === 'compact' ? 4.5 : density === 'spacious' ? 1.4 : 3.4,
    sizeWeight = density === 'compact' ? 0.6 : density === 'spacious' ? 1.5 : 0.85,
    balanceWeight = density === 'compact' ? 0.75 : density === 'spacious' ? 1.2 : 0.9,
    readingOrderWeight = density === 'compact' ? 0.25 : density === 'spacious' ? 0.75 : 0.35,
  } = options;

  if (!Number.isFinite(W) || !Number.isFinite(H) || W <= 2 || H <= 2) return null;

  const aff = computeAffine(root, g);
  if (!Number.isFinite(aff.alpha) || aff.alpha <= 0 || !Number.isFinite(aff.gamma)) return null;

  const heightFromWidth = (W - aff.gamma) / aff.alpha;
  const rootH = Math.min(H, heightFromWidth);
  const rootW = aff.alpha * rootH + aff.gamma;

  if (!Number.isFinite(rootH) || !Number.isFinite(rootW) || rootH <= 1 || rootW <= 1) return null;
  if (rootW > W + 0.05 || rootH > H + 0.05) return null;

  const rects: PlacedRect[] = [];
  const offsetX = Math.max(0, (W - rootW) / 2);
  const offsetY = Math.max(0, (H - rootH) / 2);

  let valid = true;

  const traverse = (
    node: SlicingNode,
    an: AffineNode,
    x: number,
    y: number,
    w: number,
    h: number
  ) => {
    if (!valid) return;
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0.5 || h <= 0.5) {
      valid = false;
      return;
    }

    if (node.kind === 'leaf') {
      const ppiW = node.orientedWidthPx / (w / 25.4);
      const ppiH = node.orientedHeightPx / (h / 25.4);
      const effectivePpi = Math.min(ppiW, ppiH);
      if (enforceMinSizeHard && (w < minPhotoSizeMm - 0.1 || h < minPhotoSizeMm - 0.1)) {
        valid = false;
        return;
      }
      // Verify aspect ratio preservation strictly
      const placedAr = w / h;
      if (Math.abs(placedAr - node.aspectRatio) / node.aspectRatio > 0.015) {
        valid = false;
        return;
      }
      rects.push({
        photoIndex: node.photoIndex,
        assetId: node.assetId,
        xMm: x,
        yMm: y,
        widthMm: w,
        heightMm: h,
        captionReserveMm: node.captionReserveMm,
        effectivePpi,
      });
      return;
    }

    if (!an.left || !an.right) {
      valid = false;
      return;
    }

    if (node.cut === 'V') {
      const lw = an.left.alpha * h + an.left.gamma;
      const rw = an.right.alpha * h + an.right.gamma;
      if (lw <= 0.5 || rw <= 0.5 || Math.abs(lw + rw + g - w) > 0.5) {
        valid = false;
        return;
      }
      traverse(node.left, an.left, x, y, lw, h);
      traverse(node.right, an.right, x + lw + g, y, rw, h);
    } else {
      const lh = (w - an.left.gamma) / an.left.alpha;
      const rh = (w - an.right.gamma) / an.right.alpha;
      if (lh <= 0.5 || rh <= 0.5 || Math.abs(lh + rh + g - h) > 0.5) {
        valid = false;
        return;
      }
      traverse(node.left, an.left, x, y, w, lh);
      traverse(node.right, an.right, x, y + lh + g, w, rh);
    }
  };

  traverse(root, aff, offsetX, offsetY, rootW, rootH);
  if (!valid || rects.length === 0) return null;

  // Verify boundary containment and zero overlap
  const eps = 0.25;
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    if (r.xMm < -eps || r.yMm < -eps || r.xMm + r.widthMm > W + eps || r.yMm + r.heightMm > H + eps) {
      return null;
    }
    for (let j = i + 1; j < rects.length; j++) {
      const o = rects[j];
      const overlapX = Math.min(r.xMm + r.widthMm, o.xMm + o.widthMm) - Math.max(r.xMm, o.xMm);
      const overlapY = Math.min(r.yMm + r.heightMm, o.yMm + o.heightMm) - Math.max(r.yMm, o.yMm);
      if (overlapX > eps && overlapY > eps) return null;
    }
  }

  // Gather leaf importances by index
  const leafByIdx = new Map<number, SlicingLeaf>();
  const collectLeaves = (n: SlicingNode) => {
    if (n.kind === 'leaf') leafByIdx.set(n.photoIndex, n);
    else {
      collectLeaves(n.left);
      collectLeaves(n.right);
    }
  };
  collectLeaves(root);

  const canvasArea = W * H;
  const totalImportance = Array.from(leafByIdx.values()).reduce((acc, l) => acc + l.importance, 0) || 1;
  let totalPhotoArea = 0;
  let sizeCost = 0;
  let lowResCost = 0;
  let wx = 0;
  let wy = 0;
  let minDimMm = Number.POSITIVE_INFINITY;
  let lowestPpi = Number.POSITIVE_INFINITY;

  for (const r of rects) {
    const area = r.widthMm * r.heightMm;
    totalPhotoArea += area;
    const minSide = Math.min(r.widthMm, r.heightMm);
    if (minSide < minDimMm) minDimMm = minSide;
    if (r.effectivePpi < lowestPpi) lowestPpi = r.effectivePpi;

    const cx = r.xMm + r.widthMm / 2;
    const cy = r.yMm + r.heightMm / 2;
    wx += cx * area;
    wy += cy * area;

    if (r.effectivePpi < targetPpi) {
      const ratio = Math.max(0, (targetPpi - r.effectivePpi) / targetPpi);
      lowResCost += r.effectivePpi < warnPpi ? ratio * ratio * 4.5 : ratio * ratio * 0.75;
    }
  }

  if (!Number.isFinite(minDimMm)) minDimMm = 0;
  if (!Number.isFinite(lowestPpi)) lowestPpi = 300;

  // Size distribution cost (allow natural portrait+landscape asymmetry while avoiding tiny thumbnails)
  for (const r of rects) {
    const area = r.widthMm * r.heightMm;
    const leaf = leafByIdx.get(r.photoIndex)!;
    const actualShare = area / Math.max(1, totalPhotoArea);
    const targetShare = leaf.importance / totalImportance;
    const diff = actualShare - targetShare;
    let p = diff * diff * 3.8;
    if (actualShare < targetShare * 0.42) {
      p += Math.pow(targetShare * 0.42 - actualShare, 2) * 32.0;
    }
    const minSide = Math.min(r.widthMm, r.heightMm);
    if (minSide < minPhotoSizeMm) {
      const deficit = (minPhotoSizeMm - minSide) / Math.max(1, minPhotoSizeMm);
      p += deficit * deficit * 18.0 + deficit * 4.0;
    }
    sizeCost += p;
  }

  // Coverage ratio against usable page area (excluding margins, headings, captions)
  const coverageRatio = Math.min(1, totalPhotoArea / Math.max(1, canvasArea));
  const emptySpaceCost = Math.pow(1 - coverageRatio, 1.18);

  // Target-band coverage shortfall (drives Balanced to 80–90% and Compact to 85–95%)
  const shortfall = Math.max(0, targetCoverageMin - coverageRatio);
  const shortfallCost = shortfall * shortfall * 14.0 + shortfall * 3.8;
  // Gentle overshoot penalty only in Spacious mode so gallery whitespace is preserved
  const overshoot = density === 'spacious' ? Math.max(0, coverageRatio - (targetCoverageMax + 0.08)) : 0;
  const overshootCost = overshoot * overshoot * 6.0;

  // Unused outer bands between the composition bounding box and usable page edges
  const sideBand = Math.max(0, (W - rootW) / W);
  const topBottomBand = Math.max(0, (H - rootH) / H);
  const largestBlankEdge = Math.max(sideBand, topBottomBand);
  const edgeWasteCost =
    sideBand * sideBand * 3.2 +
    topBottomBand * topBottomBand * 3.2 +
    largestBlankEdge * largestBlankEdge * 4.5 +
    (largestBlankEdge > 0.2 ? (largestBlankEdge - 0.2) * 3.0 : 0);

  // Dead space inside the composition's own bounding box (rootW x rootH)
  const internalSlackCost = Math.max(0, 1 - totalPhotoArea / Math.max(1, rootW * rootH));

  // Visual balance cost: area-weighted center distance from canvas center
  const centerX = wx / Math.max(1, totalPhotoArea);
  const centerY = wy / Math.max(1, totalPhotoArea);
  const normDx = (centerX - W / 2) / (W / 2);
  const normDy = (centerY - H / 2) / (H / 2);
  const balanceCost = normDx * normDx + normDy * normDy;

  // Reading order cost (top-to-bottom, left-to-right flow)
  const ordered = [...rects].sort((a, b) => a.photoIndex - b.photoIndex);
  let inversions = 0;
  let pairs = 0;
  for (let i = 0; i < ordered.length; i++) {
    for (let j = i + 1; j < ordered.length; j++) {
      pairs++;
      const a = ordered[i];
      const b = ordered[j];
      const acx = a.xMm + a.widthMm / 2;
      const acy = a.yMm + a.heightMm / 2;
      const bcx = b.xMm + b.widthMm / 2;
      const bcy = b.yMm + b.heightMm / 2;
      const rowDiff = Math.abs(acy - bcy);
      const sameRow = rowDiff < Math.min(a.heightMm, b.heightMm) * 0.45;
      if (sameRow ? bcx < acx - 1 : bcy < acy - 1) {
        inversions++;
      }
    }
  }
  const readingOrderCost = pairs > 0 ? inversions / pairs : 0;

  // Repetition cost vs previous page
  const sig = treeSignature(root);
  const shapeSig = sig.replace(/\d+/g, 'x');
  const prevShapeSig = previousPageSignature ? previousPageSignature.replace(/\d+/g, 'x') : null;
  const repetitionCost = prevShapeSig && shapeSig === prevShapeSig ? 0.35 : 0;

  // Weighted total cost (lower is better)
  const totalCost =
    sizeCost * sizeWeight +
    emptySpaceCost * emptySpaceWeight +
    shortfallCost +
    overshootCost +
    edgeWasteCost * edgeWasteWeight +
    internalSlackCost * internalSlackWeight +
    balanceCost * balanceWeight +
    readingOrderCost * readingOrderWeight +
    lowResCost * 1.8 +
    repetitionCost * 0.55;

  return {
    rects,
    usedWidthMm: rootW,
    usedHeightMm: rootH,
    coverageRatio,
    totalCost,
    sizeCost,
    emptySpaceCost,
    edgeWasteCost,
    balanceCost,
    readingOrderCost,
    lowResCost,
    repetitionCost,
    minDimMm,
    lowestPpi,
    signature: sig,
  };
}

// --- Tree Builders (Initial Population) ---
function buildBalancedTree(leaves: SlicingLeaf[], cut: CutDirection): SlicingNode {
  if (leaves.length === 1) return leaves[0];
  const mid = Math.floor(leaves.length / 2);
  const nextCut: CutDirection = cut === 'V' ? 'H' : 'V';
  return {
    kind: 'branch',
    cut,
    left: buildBalancedTree(leaves.slice(0, mid), nextCut),
    right: buildBalancedTree(leaves.slice(mid), nextCut),
  };
}

function buildChainTree(leaves: SlicingLeaf[], cut: CutDirection): SlicingNode {
  if (leaves.length === 1) return leaves[0];
  return {
    kind: 'branch',
    cut,
    left: leaves[0],
    right: buildChainTree(leaves.slice(1), cut),
  };
}

function buildHeroTree(leaves: SlicingLeaf[], cut: CutDirection, mirror = false): SlicingNode {
  if (leaves.length === 1) return leaves[0];
  // Put highest importance (or largest) photo on primary branch
  let heroIdx = 0;
  for (let i = 1; i < leaves.length; i++) {
    if (leaves[i].importance > leaves[heroIdx].importance) heroIdx = i;
  }
  const hero = leaves[heroIdx];
  const rest = leaves.filter((_, i) => i !== heroIdx);
  const secondaryCut: CutDirection = cut === 'V' ? 'H' : 'V';
  const restNode = rest.length === 1 ? rest[0] : buildBalancedTree(rest, secondaryCut);
  return {
    kind: 'branch',
    cut,
    left: mirror ? restNode : hero,
    right: mirror ? hero : restNode,
  };
}

// Portrait(s) alongside stacked landscapes (and mirrored)
function buildPortraitLandscapeSplitTree(
  leaves: SlicingLeaf[],
  portraitFirst: boolean
): SlicingNode | null {
  if (leaves.length < 2) return null;
  const portraits = leaves.filter((l) => l.aspectRatio < 0.94);
  const others = leaves.filter((l) => l.aspectRatio >= 0.94);
  if (portraits.length === 0 || others.length === 0) return null;
  const portraitNode = portraits.length === 1 ? portraits[0] : buildChainTree(portraits, portraits.length <= 2 ? 'V' : 'H');
  const landNode = others.length === 1 ? others[0] : buildChainTree(others, 'H');
  return {
    kind: 'branch',
    cut: 'V',
    left: portraitFirst ? portraitNode : landNode,
    right: portraitFirst ? landNode : portraitNode,
  };
}

// Full-width landscape hero above or below a row/grid of remaining photos
function buildFullWidthHeroTree(leaves: SlicingLeaf[], edge: 'top' | 'bottom'): SlicingNode | null {
  if (leaves.length < 2) return null;
  let widestIdx = 0;
  for (let i = 1; i < leaves.length; i++) {
    if (leaves[i].aspectRatio > leaves[widestIdx].aspectRatio) widestIdx = i;
  }
  if (leaves[widestIdx].aspectRatio < 1.1) return null;
  const wide = leaves[widestIdx];
  const rest = leaves.filter((_, i) => i !== widestIdx);
  const restNode =
    rest.length === 1
      ? rest[0]
      : rest.length <= 3
        ? buildChainTree(rest, 'V')
        : buildBalancedTree(rest, 'V');
  return {
    kind: 'branch',
    cut: 'H',
    left: edge === 'top' ? wide : restNode,
    right: edge === 'top' ? restNode : wide,
  };
}

// Asymmetric split (e.g. 1+2, 2+1, 2+3, 3+2)
function buildAsymmetricGridTree(
  leaves: SlicingLeaf[],
  cut: CutDirection,
  primaryCount: number
): SlicingNode {
  if (leaves.length <= 1) return leaves[0];
  const k = Math.max(1, Math.min(leaves.length - 1, primaryCount));
  const nextCut: CutDirection = cut === 'V' ? 'H' : 'V';
  const leftLeaves = leaves.slice(0, k);
  const rightLeaves = leaves.slice(k);
  return {
    kind: 'branch',
    cut,
    left: leftLeaves.length === 1 ? leftLeaves[0] : buildBalancedTree(leftLeaves, nextCut),
    right: rightLeaves.length === 1 ? rightLeaves[0] : buildBalancedTree(rightLeaves, nextCut),
  };
}

// Recursive greedy slicing tree picking cuts & splits matching targetW/targetH aspect ratio
function buildAspectMatchedTree(
  leaves: SlicingLeaf[],
  targetW: number,
  targetH: number,
  gapMm: number
): SlicingNode {
  const n = leaves.length;
  if (n === 1) return leaves[0];
  const targetAr = Math.max(0.2, targetW / Math.max(1, targetH));

  if (n === 2) {
    const a = leaves[0].aspectRatio;
    const b = leaves[1].aspectRatio;
    const arV = a + b;
    const arH = 1 / (1 / a + 1 / b);
    const errV = Math.abs(Math.log(Math.max(0.05, arV) / targetAr));
    const errH = Math.abs(Math.log(Math.max(0.05, arH) / targetAr));
    return {
      kind: 'branch',
      cut: errV <= errH ? 'V' : 'H',
      left: leaves[0],
      right: leaves[1],
    };
  }

  let bestErr = Number.POSITIVE_INFINITY;
  let bestCut: CutDirection = 'V';
  let bestSplit = Math.floor(n / 2);
  let bestLeftAr = 1;
  let bestRightAr = 1;

  for (let split = 1; split < n; split++) {
    const leftSum = leaves.slice(0, split).reduce((s, l) => s + l.aspectRatio, 0);
    const rightSum = leaves.slice(split).reduce((s, l) => s + l.aspectRatio, 0);
    const leftInvSum = leaves.slice(0, split).reduce((s, l) => s + 1 / l.aspectRatio, 0);
    const rightInvSum = leaves.slice(split).reduce((s, l) => s + 1 / l.aspectRatio, 0);

    // Approximate aspect ratios of sub-groups depending on cut orientation
    const estLeftV = split === 1 ? leftSum : Math.sqrt(leftSum / Math.max(0.05, leftInvSum));
    const estRightV = n - split === 1 ? rightSum : Math.sqrt(rightSum / Math.max(0.05, rightInvSum));
    const combV = estLeftV + estRightV;
    const errV = Math.abs(Math.log(Math.max(0.05, combV) / targetAr));

    const combH = 1 / (1 / Math.max(0.05, estLeftV) + 1 / Math.max(0.05, estRightV));
    const errH = Math.abs(Math.log(Math.max(0.05, combH) / targetAr));

    if (errV < bestErr) {
      bestErr = errV;
      bestCut = 'V';
      bestSplit = split;
      bestLeftAr = estLeftV;
      bestRightAr = estRightV;
    }
    if (errH < bestErr) {
      bestErr = errH;
      bestCut = 'H';
      bestSplit = split;
      bestLeftAr = estLeftV;
      bestRightAr = estRightV;
    }
  }

  let lw = targetW;
  let lh = targetH;
  let rw = targetW;
  let rh = targetH;
  if (bestCut === 'V') {
    const frac = bestLeftAr / Math.max(0.05, bestLeftAr + bestRightAr);
    lw = Math.max(10, (targetW - gapMm) * frac);
    rw = Math.max(10, (targetW - gapMm) * (1 - frac));
  } else {
    const invSum = 1 / Math.max(0.05, bestLeftAr) + 1 / Math.max(0.05, bestRightAr);
    const frac = (1 / Math.max(0.05, bestLeftAr)) / Math.max(0.05, invSum);
    lh = Math.max(10, (targetH - gapMm) * frac);
    rh = Math.max(10, (targetH - gapMm) * (1 - frac));
  }

  return {
    kind: 'branch',
    cut: bestCut,
    left: buildAspectMatchedTree(leaves.slice(0, bestSplit), lw, lh, gapMm),
    right: buildAspectMatchedTree(leaves.slice(bestSplit), rw, rh, gapMm),
  };
}

// Balanced horizontal shelf packing (each row shares height; rows stack to fill W)
function buildRowShelfTree(
  leaves: SlicingLeaf[],
  targetW: number,
  targetH: number,
  rowCount: number
): SlicingNode | null {
  if (leaves.length < rowCount || rowCount < 2) return null;
  const targetRowAr = (targetW / Math.max(1, targetH)) * rowCount;
  const rows: SlicingLeaf[][] = [];
  let cursor = 0;
  for (let r = 0; r < rowCount; r++) {
    const rowsLeft = rowCount - r;
    const minTake = 1;
    const maxTake = leaves.length - cursor - (rowsLeft - 1);
    if (rowsLeft === 1) {
      rows.push(leaves.slice(cursor));
      break;
    }
    let bestTake = minTake;
    let bestErr = Number.POSITIVE_INFINITY;
    let sumAr = 0;
    for (let t = 1; t <= maxTake; t++) {
      sumAr += leaves[cursor + t - 1].aspectRatio;
      const err = Math.abs(Math.log(Math.max(0.05, sumAr) / Math.max(0.05, targetRowAr)));
      if (err < bestErr) {
        bestErr = err;
        bestTake = t;
      }
    }
    rows.push(leaves.slice(cursor, cursor + bestTake));
    cursor += bestTake;
  }
  const rowNodes = rows
    .filter((row) => row.length > 0)
    .map((row) => (row.length === 1 ? row[0] : buildChainTree(row, 'V')));
  if (rowNodes.length === 0) return null;
  if (rowNodes.length === 1) return rowNodes[0];
  let acc: SlicingNode = rowNodes[rowNodes.length - 1];
  for (let i = rowNodes.length - 2; i >= 0; i--) {
    acc = { kind: 'branch', cut: 'H', left: rowNodes[i], right: acc };
  }
  return acc;
}

function buildRandomTree(leaves: SlicingLeaf[], rand: () => number): SlicingNode {
  if (leaves.length === 1) return leaves[0];
  const split = 1 + Math.floor(rand() * (leaves.length - 1));
  const cut: CutDirection = rand() > 0.5 ? 'V' : 'H';
  return {
    kind: 'branch',
    cut,
    left: buildRandomTree(leaves.slice(0, split), rand),
    right: buildRandomTree(leaves.slice(split), rand),
  };
}

function cloneTree(node: SlicingNode): SlicingNode {
  if (node.kind === 'leaf') return { ...node };
  return {
    kind: 'branch',
    cut: node.cut,
    left: cloneTree(node.left),
    right: cloneTree(node.right),
  };
}

function collectBranches(node: SlicingNode, out: SlicingBranch[] = []): SlicingBranch[] {
  if (node.kind === 'branch') {
    out.push(node);
    collectBranches(node.left, out);
    collectBranches(node.right, out);
  }
  return out;
}

function collectLeaves(node: SlicingNode, out: SlicingLeaf[] = []): SlicingLeaf[] {
  if (node.kind === 'leaf') out.push(node);
  else {
    collectLeaves(node.left, out);
    collectLeaves(node.right, out);
  }
  return out;
}

function mutateTree(node: SlicingNode, rand: () => number): SlicingNode {
  const copy = cloneTree(node);
  const branches = collectBranches(copy);
  if (branches.length === 0) return copy;

  const r = rand();
  if (r < 0.38) {
    // Flip a random cut direction H <-> V
    const b = branches[Math.floor(rand() * branches.length)];
    b.cut = b.cut === 'V' ? 'H' : 'V';
  } else if (r < 0.62) {
    // Swap left/right children of a branch
    const b = branches[Math.floor(rand() * branches.length)];
    const tmp = b.left;
    b.left = b.right;
    b.right = tmp;
  } else if (r < 0.84) {
    // Swap two leaves' positions (keeps all photos intact)
    const leaves = collectLeaves(copy);
    if (leaves.length >= 2) {
      const i = Math.floor(rand() * leaves.length);
      let j = Math.floor(rand() * leaves.length);
      if (i === j) j = (i + 1) % leaves.length;
      const tmp = { ...leaves[i] };
      Object.assign(leaves[i], leaves[j]);
      Object.assign(leaves[j], tmp);
    }
  } else {
    // Re-split an internal subtree for structural exploration
    const candidates = branches.filter((b) => collectLeaves(b).length >= 3);
    const target = candidates.length > 0 ? candidates[Math.floor(rand() * candidates.length)] : branches[0];
    const subLeaves = collectLeaves(target);
    if (subLeaves.length >= 2) {
      const rebuilt = buildRandomTree(subLeaves, rand);
      if (rebuilt.kind === 'branch') {
        target.cut = rebuilt.cut;
        target.left = rebuilt.left;
        target.right = rebuilt.right;
      }
    }
  }
  return copy;
}

function crossoverTrees(a: SlicingNode, b: SlicingNode, rand: () => number): SlicingNode {
  // Transfer cut structure from b onto a's leaf order so zero photos are ever dropped/duplicated
  const leavesA = collectLeaves(cloneTree(a));
  const target = cloneTree(b);
  let idx = 0;
  const assign = (n: SlicingNode): SlicingNode => {
    if (n.kind === 'leaf') return leavesA[idx++] ?? n;
    return {
      kind: 'branch',
      cut: rand() < 0.85 ? n.cut : n.cut === 'V' ? 'H' : 'V',
      left: assign(n.left),
      right: assign(n.right),
    };
  };
  return assign(target);
}

// Fast template-based tree override
export function buildTemplateTree(
  assets: PhotoAsset[],
  templateId: string,
  captionHeightMm = 0
): SlicingNode {
  const leaves = makeLeaves(assets, captionHeightMm);
  if (leaves.length === 1) return leaves[0];
  switch (templateId) {
    case 'rows':
      return buildChainTree(leaves, 'H');
    case 'columns':
      return buildChainTree(leaves, 'V');
    case 'hero-left':
      return buildHeroTree(leaves, 'V');
    case 'hero-top':
      return buildHeroTree(leaves, 'H');
    case 'portrait-stack':
      return (
        buildPortraitLandscapeSplitTree(leaves, true) ??
        buildHeroTree(leaves, 'V')
      );
    case 'full-top':
      return (
        buildFullWidthHeroTree(leaves, 'top') ??
        buildHeroTree(leaves, 'H')
      );
    case 'asymmetric':
      return buildAsymmetricGridTree(leaves, 'V', leaves.length >= 4 ? 1 : 2);
    case 'grid-h':
      return buildBalancedTree(leaves, 'H');
    case 'grid-v':
    default:
      return buildBalancedTree(leaves, 'V');
  }
}

// Gather diverse candidate slicing trees covering symmetric, asymmetric, hero, portrait+stack, and shelf layouts
function buildDiverseCandidateTrees(
  leaves: SlicingLeaf[],
  usableWidthMm: number,
  usableHeightMm: number,
  gapMm: number,
  includeExtras = true
): SlicingNode[] {
  const candidates: SlicingNode[] = [
    buildBalancedTree(leaves, 'V'),
    buildBalancedTree(leaves, 'H'),
    buildChainTree(leaves, 'V'),
    buildChainTree(leaves, 'H'),
    buildAspectMatchedTree(leaves, usableWidthMm, usableHeightMm, gapMm),
  ];

  if (leaves.length >= 2) {
    const pStackL = buildPortraitLandscapeSplitTree(leaves, true);
    const pStackR = buildPortraitLandscapeSplitTree(leaves, false);
    if (pStackL) candidates.push(pStackL);
    if (pStackR) candidates.push(pStackR);

    const fwTop = buildFullWidthHeroTree(leaves, 'top');
    const fwBottom = buildFullWidthHeroTree(leaves, 'bottom');
    if (fwTop) candidates.push(fwTop);
    if (fwBottom) candidates.push(fwBottom);

    candidates.push(buildHeroTree(leaves, 'V', false));
    candidates.push(buildHeroTree(leaves, 'H', false));
  }

  if (leaves.length >= 3) {
    candidates.push(buildAsymmetricGridTree(leaves, 'V', 1));
    candidates.push(buildAsymmetricGridTree(leaves, 'V', leaves.length - 1));
    candidates.push(buildAsymmetricGridTree(leaves, 'H', 1));
    candidates.push(buildAsymmetricGridTree(leaves, 'H', leaves.length - 1));

    const rows2 = buildRowShelfTree(leaves, usableWidthMm, usableHeightMm, 2);
    if (rows2) candidates.push(rows2);
    if (leaves.length >= 4) {
      candidates.push(buildAsymmetricGridTree(leaves, 'V', 2));
      candidates.push(buildAsymmetricGridTree(leaves, 'H', 2));
      const rows3 = buildRowShelfTree(leaves, usableWidthMm, usableHeightMm, 3);
      if (rows3) candidates.push(rows3);
    }
  }

  if (includeExtras && leaves.length >= 3) {
    const rev = [...leaves].reverse();
    candidates.push(buildBalancedTree(rev, 'V'));
    candidates.push(buildHeroTree(leaves, 'V', true));
    candidates.push(buildHeroTree(leaves, 'H', true));

    // Aspect-sorted variant pairs portraits together and landscapes together for dramatically higher fill
    const sortedAsc = [...leaves].sort((a, b) => a.aspectRatio - b.aspectRatio);
    candidates.push(buildAspectMatchedTree(sortedAsc, usableWidthMm, usableHeightMm, gapMm));
    const sortedDesc = [...sortedAsc].reverse();
    candidates.push(buildAspectMatchedTree(sortedDesc, usableWidthMm, usableHeightMm, gapMm));
    const rows2Sorted = buildRowShelfTree(sortedDesc, usableWidthMm, usableHeightMm, 2);
    if (rows2Sorted) candidates.push(rows2Sorted);
  }

  return candidates;
}

// Fast multi-layout metric estimator used by DP pagination & chapter redistribution
export function estimatePageMetricsFast(
  assets: PhotoAsset[],
  usableWidthMm: number,
  usableHeightMm: number,
  gapMm: number,
  minPhotoSizeMm: number,
  densityOptions?: Partial<SolverOptions>
): FastPageMetrics {
  const n = assets.length;
  if (n === 0) {
    return { cost: 9999, coverageRatio: 0, minDimMm: 0, lowestPpi: 0, edgeWaste: 1 };
  }

  const density = densityOptions?.density ?? 'balanced';
  const targetCoverageMin =
    densityOptions?.targetCoverageMin ??
    (density === 'compact' ? 0.86 : density === 'spacious' ? 0.60 : 0.80);
  const opts: SolverOptions = {
    usableWidthMm,
    usableHeightMm,
    gapMm,
    minPhotoSizeMm,
    targetPpi: densityOptions?.targetPpi ?? 300,
    warnPpi: densityOptions?.warnPpi ?? 180,
    seed: 1,
    populationSize: 4,
    iterations: 1,
    enforceMinSizeHard: false,
    density,
    targetCoverageMin,
    targetCoverageMax: densityOptions?.targetCoverageMax,
    emptySpaceWeight: densityOptions?.emptySpaceWeight,
    edgeWasteWeight: densityOptions?.edgeWasteWeight,
    internalSlackWeight: densityOptions?.internalSlackWeight,
    sizeWeight: densityOptions?.sizeWeight,
    balanceWeight: densityOptions?.balanceWeight,
    readingOrderWeight: densityOptions?.readingOrderWeight,
  };

  const leaves = makeLeaves(assets);
  if (n === 1) {
    const res = evaluateSlicingTree(leaves[0], opts);
    if (!res) return { cost: 80, coverageRatio: 0, minDimMm: 0, lowestPpi: 0, edgeWaste: 1 };
    const heroBonus = assets[0].isHero ? -3.5 : 0;
    const sizePenalty =
      res.minDimMm < minPhotoSizeMm ? (minPhotoSizeMm - res.minDimMm) * 0.9 : 0;
    return {
      cost: res.totalCost + heroBonus + sizePenalty,
      coverageRatio: res.coverageRatio,
      minDimMm: res.minDimMm,
      lowestPpi: res.lowestPpi,
      edgeWaste: res.edgeWasteCost,
    };
  }

  const candidates = buildDiverseCandidateTrees(leaves, usableWidthMm, usableHeightMm, gapMm, false);
  const seen = new Set<string>();
  let best: SlicingResult | null = null;
  let bestValid: SlicingResult | null = null;

  for (const tree of candidates) {
    const sig = treeSignature(tree);
    if (seen.has(sig)) continue;
    seen.add(sig);
    const res = evaluateSlicingTree(tree, opts);
    if (!res) continue;
    if (!best || res.totalCost < best.totalCost) best = res;
    if (res.minDimMm >= minPhotoSizeMm - 0.1 && (!bestValid || res.totalCost < bestValid.totalCost)) {
      bestValid = res;
    }
  }

  const chosen = bestValid ?? best;
  if (!chosen) {
    return { cost: 50, coverageRatio: 0, minDimMm: 0, lowestPpi: 0, edgeWaste: 1 };
  }

  const sizePenalty =
    chosen.minDimMm < minPhotoSizeMm
      ? (minPhotoSizeMm - chosen.minDimMm) * 1.4 + 2.5
      : 0;
  return {
    cost: chosen.totalCost + sizePenalty,
    coverageRatio: chosen.coverageRatio,
    minDimMm: chosen.minDimMm,
    lowestPpi: chosen.lowestPpi,
    edgeWaste: chosen.edgeWasteCost,
  };
}

// Fast heuristic estimate used inside DP pagination search
export function estimatePageCostFast(
  assets: PhotoAsset[],
  usableWidthMm: number,
  usableHeightMm: number,
  gapMm: number,
  minPhotoSizeMm: number,
  densityOptions?: Partial<SolverOptions>
): number {
  return estimatePageMetricsFast(
    assets,
    usableWidthMm,
    usableHeightMm,
    gapMm,
    minPhotoSizeMm,
    densityOptions
  ).cost;
}

// Layout cache keyed by asset IDs, dimensions, importance, canvas & solver settings
const layoutCache = new Map<string, SlicingResult>();

function makeCacheKey(assets: PhotoAsset[], options: SolverOptions): string {
  const photosKey = assets
    .map((a) => `${a.id}:${a.orientedWidthPx}x${a.orientedHeightPx}:${a.isHero ? 'H' : ''}${a.importance}`)
    .join('|');
  const dKey = `${options.density ?? 'balanced'}:${options.targetCoverageMin ?? ''}:${options.targetCoverageMax ?? ''}`;
  return `${photosKey}@${options.usableWidthMm.toFixed(1)}x${options.usableHeightMm.toFixed(1)}:g${options.gapMm}:m${options.minPhotoSizeMm}:s${options.seed}:i${options.iterations}:p${options.previousPageSignature ?? ''}:c${options.captionHeightPerPhotoMm ?? 0}:d${dKey}`;
}

export function clearLayoutCache(): void {
  layoutCache.clear();
}

// Main Genetic Algorithm Slicing Tree Solver
export function solveBestPageLayout(
  assets: PhotoAsset[],
  options: SolverOptions
): SlicingResult | null {
  if (assets.length === 0) return null;

  const cacheKey = makeCacheKey(assets, options);
  const cached = layoutCache.get(cacheKey);
  if (cached) return cached;

  const leaves = makeLeaves(assets, options.captionHeightPerPhotoMm ?? 0);

  if (leaves.length === 1) {
    const res =
      evaluateSlicingTree(leaves[0], options) ??
      evaluateSlicingTree(leaves[0], { ...options, enforceMinSizeHard: false });
    if (res) layoutCache.set(cacheKey, res);
    return res;
  }

  const rand = createSeededRandom(options.seed);
  const popSize = Math.max(12, Math.min(64, options.populationSize));
  const iterations = Math.max(1, Math.min(120, options.iterations));

  // Initial diverse population seeded with asymmetric, hero, portrait+stack, full-width, shelf, and aspect-matched trees
  const initialTrees = buildDiverseCandidateTrees(
    leaves,
    options.usableWidthMm,
    options.usableHeightMm,
    options.gapMm,
    true
  );

  while (initialTrees.length < popSize) {
    const shuffled = [...leaves];
    if (rand() < 0.45) {
      // Allow mild shuffling so mixed orientations pack tightly
      const swaps = rand() < 0.25 ? 2 : 1;
      for (let s = 0; s < swaps; s++) {
        const i = Math.floor(rand() * shuffled.length);
        const j = Math.floor(rand() * shuffled.length);
        if (i !== j) {
          const tmp = shuffled[i];
          shuffled[i] = shuffled[j];
          shuffled[j] = tmp;
        }
      }
    }
    initialTrees.push(buildRandomTree(shuffled, rand));
  }

  const scorePopulation = (trees: SlicingNode[], hard: boolean) => {
    const scored: { tree: SlicingNode; res: SlicingResult }[] = [];
    const seen = new Set<string>();
    for (const t of trees) {
      const sig = treeSignature(t);
      if (seen.has(sig)) continue;
      seen.add(sig);
      const res = evaluateSlicingTree(t, { ...options, enforceMinSizeHard: hard });
      if (res) scored.push({ tree: t, res });
    }
    scored.sort((a, b) => a.res.totalCost - b.res.totalCost);
    return scored;
  };

  let useHardMin = options.enforceMinSizeHard !== false;
  let population = scorePopulation(initialTrees, useHardMin);

  if (population.length === 0 && useHardMin) {
    // Graceful fallback while flagging smaller placements in preflight
    useHardMin = false;
    population = scorePopulation(initialTrees, false);
  }
  if (population.length === 0) return null;

  let best = population[0];

  for (let gen = 0; gen < iterations; gen++) {
    const eliteCount = Math.max(3, Math.floor(popSize * 0.22));
    const elites = population.slice(0, eliteCount);
    const nextGenTrees: SlicingNode[] = elites.map((e) => e.tree);

    while (nextGenTrees.length < popSize) {
      const p1 = elites[Math.floor(rand() * elites.length)].tree;
      if (rand() < 0.4 && elites.length >= 2) {
        const p2 = elites[Math.floor(rand() * elites.length)].tree;
        nextGenTrees.push(mutateTree(crossoverTrees(p1, p2, rand), rand));
      } else {
        nextGenTrees.push(mutateTree(p1, rand));
      }
    }

    const nextPop = scorePopulation(nextGenTrees, useHardMin);
    if (nextPop.length > 0) {
      population = nextPop;
      if (population[0].res.totalCost < best.res.totalCost) {
        best = population[0];
      }
    }
  }

  // Keep cache bounded for 8 GB laptops
  if (layoutCache.size > 2000) {
    layoutCache.clear();
  }
  layoutCache.set(cacheKey, best.res);
  return best.res;
}

// --- Zero-Whitespace Full-Bleed Mosaic Solver ---
// Partitions 100% of [0..W] x [0..H] edge-to-edge with optional uniform border gapMm.
// Uses aspect-aware proportional splits to minimize cropping across portrait & landscape mixes.
function computeNodeEstimatedAr(node: SlicingNode): number {
  if (node.kind === 'leaf') return node.aspectRatio;
  const la = computeNodeEstimatedAr(node.left);
  const ra = computeNodeEstimatedAr(node.right);
  if (node.cut === 'V') return la + ra;
  return 1 / (1 / Math.max(0.05, la) + 1 / Math.max(0.05, ra));
}

function layoutTreeFullBleed(
  root: SlicingNode,
  W: number,
  H: number,
  gapMm: number,
  minPhotoSizeMm: number,
  previousPageSignature?: string | null
): SlicingResult | null {
  if (W <= 2 || H <= 2) return null;
  const rects: PlacedRect[] = [];
  let cropCost = 0;
  let minDimMm = Number.POSITIVE_INFINITY;
  let lowestPpi = Number.POSITIVE_INFINITY;
  let valid = true;

  const walk = (node: SlicingNode, x: number, y: number, w: number, h: number) => {
    if (!valid) return;
    if (w <= 1 || h <= 1) {
      valid = false;
      return;
    }
    if (node.kind === 'leaf') {
      const slotAr = w / Math.max(0.5, h);
      const imgAr = Math.max(0.05, node.aspectRatio);
      const ratioErr = Math.abs(Math.log(slotAr / imgAr));
      // Strong penalty for extreme cropping (>2.2x aspect mismatch)
      cropCost += ratioErr * ratioErr * 6.5 + (ratioErr > 0.75 ? (ratioErr - 0.75) * 8.0 : 0);

      // Compute effective PPI after cover crop
      const cropW = imgAr > slotAr ? (slotAr / imgAr) : 1;
      const cropH = imgAr > slotAr ? 1 : (imgAr / slotAr);
      const ppiW = (node.orientedWidthPx * cropW) / (w / 25.4);
      const ppiH = (node.orientedHeightPx * cropH) / (h / 25.4);
      const effectivePpi = Math.min(ppiW, ppiH);

      const minSide = Math.min(w, h);
      if (minSide < minDimMm) minDimMm = minSide;
      if (effectivePpi < lowestPpi) lowestPpi = effectivePpi;
      if (minSide < minPhotoSizeMm * 0.5) {
        cropCost += ((minPhotoSizeMm * 0.5 - minSide) / Math.max(1, minPhotoSizeMm)) * 12;
      }

      rects.push({
        photoIndex: node.photoIndex,
        assetId: node.assetId,
        xMm: x,
        yMm: y,
        widthMm: w,
        heightMm: h,
        captionReserveMm: 0,
        effectivePpi,
      });
      return;
    }

    const la = computeNodeEstimatedAr(node.left);
    const ra = computeNodeEstimatedAr(node.right);

    if (node.cut === 'V') {
      const availW = w - gapMm;
      if (availW <= 2) {
        valid = false;
        return;
      }
      // Allocate width proportionally to estimated aspect ratio, clamped so no sliver emerges
      const rawFrac = la / Math.max(0.05, la + ra);
      const frac = Math.max(0.18, Math.min(0.82, rawFrac));
      const lw = availW * frac;
      const rw = availW - lw;
      walk(node.left, x, y, lw, h);
      walk(node.right, x + lw + gapMm, y, rw, h);
    } else {
      const availH = h - gapMm;
      if (availH <= 2) {
        valid = false;
        return;
      }
      // Stacked children share width, so height is proportional to 1 / aspectRatio
      const lInv = 1 / Math.max(0.05, la);
      const rInv = 1 / Math.max(0.05, ra);
      const rawFrac = lInv / Math.max(0.05, lInv + rInv);
      const frac = Math.max(0.18, Math.min(0.82, rawFrac));
      const lh = availH * frac;
      const rh = availH - lh;
      walk(node.left, x, y, w, lh);
      walk(node.right, x, y + lh + gapMm, w, rh);
    }
  };

  walk(root, 0, 0, W, H);
  if (!valid || rects.length === 0) return null;

  const sig = treeSignature(root);
  const shapeSig = sig.replace(/\d+/g, 'x');
  const prevShapeSig = previousPageSignature ? previousPageSignature.replace(/\d+/g, 'x') : null;
  const repetitionCost = prevShapeSig && shapeSig === prevShapeSig ? 0.35 : 0;

  return {
    rects,
    usedWidthMm: W,
    usedHeightMm: H,
    coverageRatio: 1.0,
    totalCost: cropCost + repetitionCost,
    sizeCost: 0,
    emptySpaceCost: 0,
    edgeWasteCost: 0,
    balanceCost: 0,
    readingOrderCost: 0,
    lowResCost: 0,
    repetitionCost,
    minDimMm: Number.isFinite(minDimMm) ? minDimMm : 0,
    lowestPpi: Number.isFinite(lowestPpi) ? lowestPpi : 300,
    signature: sig,
  };
}

export function solveFullBleedMosaicLayout(
  assets: PhotoAsset[],
  options: {
    usableWidthMm: number;
    usableHeightMm: number;
    gapMm: number;
    minPhotoSizeMm: number;
    seed: number;
    previousPageSignature?: string | null;
    templateOverride?: string | null;
  }
): SlicingResult | null {
  if (assets.length === 0) return null;
  const { usableWidthMm: W, usableHeightMm: H, gapMm, minPhotoSizeMm, seed, previousPageSignature, templateOverride } = options;
  const leaves = makeLeaves(assets, 0);

  if (leaves.length === 1) {
    return layoutTreeFullBleed(leaves[0], W, H, gapMm, minPhotoSizeMm, previousPageSignature);
  }

  if (templateOverride && templateOverride !== 'auto') {
    const tTree = buildTemplateTree(assets, templateOverride, 0);
    const tRes = layoutTreeFullBleed(tTree, W, H, gapMm, minPhotoSizeMm, previousPageSignature);
    if (tRes) return tRes;
  }

  const candidates = buildDiverseCandidateTrees(leaves, W, H, gapMm, true);
  const rand = createSeededRandom(seed);
  // Add a few aspect-aware random variations for larger pages
  for (let i = 0; i < 16; i++) {
    const shuffled = [...leaves];
    if (rand() < 0.5) {
      const a = Math.floor(rand() * shuffled.length);
      const b = Math.floor(rand() * shuffled.length);
      if (a !== b) {
        const tmp = shuffled[a];
        shuffled[a] = shuffled[b];
        shuffled[b] = tmp;
      }
    }
    candidates.push(buildRandomTree(shuffled, rand));
  }

  const seen = new Set<string>();
  let best: SlicingResult | null = null;
  for (const tree of candidates) {
    const sig = treeSignature(tree);
    if (seen.has(sig)) continue;
    seen.add(sig);
    const res = layoutTreeFullBleed(tree, W, H, gapMm, minPhotoSizeMm, previousPageSignature);
    if (!res) continue;
    if (!best || res.totalCost < best.totalCost) best = res;
  }

  // Brief local mutation polish to minimize cropping further
  if (best && leaves.length >= 3) {
    let baseTree = candidates[0];
    for (const c of candidates) {
      if (treeSignature(c) === best.signature) {
        baseTree = c;
        break;
      }
    }
    for (let step = 0; step < 30; step++) {
      const mutated = mutateTree(baseTree, rand);
      const res = layoutTreeFullBleed(mutated, W, H, gapMm, minPhotoSizeMm, previousPageSignature);
      if (res && res.totalCost < best.totalCost) {
        best = res;
        baseTree = mutated;
      }
    }
  }

  return best;
}
