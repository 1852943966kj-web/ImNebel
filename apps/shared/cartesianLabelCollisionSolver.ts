export type LabelPoint = { x: number; y: number };
export type LabelBounds = { x: number; y: number; width: number; height: number };

export type CartesianLabelCandidateName =
  | 'preferred'
  | 'outside-end'
  | 'inside-end'
  | 'top'
  | 'bottom'
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right'
  | 'left'
  | 'right';

export type CartesianLabelNode = {
  id: string;
  seriesIndex: number;
  sourceDataIndex: number;
  categoryIndex: number;
  markType: 'bar' | 'line';
  anchor: LabelPoint;
  markBounds: LabelBounds;
  preferredBounds: LabelBounds;
  plotBounds: LabelBounds;
  categoryBounds: LabelBounds;
  fontSize: number;
  collisionPadding?: number;
  color: string;
  insideTextColor: string;
  markColor: string;
};

export type CartesianLabelCandidate = {
  name: CartesianLabelCandidateName;
  bounds: LabelBounds;
  directionPenalty: number;
};

export type CartesianLabelPlacement = {
  id: string;
  bounds: LabelBounds;
  candidate: CartesianLabelCandidateName;
  displacedByCollision: boolean;
  guide: null | { points: Array<[number, number]>; color: string };
};

export type CartesianLabelCollisionResult = {
  complete: boolean;
  overlapCount: number;
  unresolvedOverlapArea: number;
  guideCount: number;
  guideCrossingCount: number;
  placements: CartesianLabelPlacement[];
  signature: string;
};

export type CartesianLabelWindowCapacity = {
  visibleCount: number;
  currentWindow: CartesianLabelCollisionResult;
  nextLargerWindowComplete: boolean | null;
};

type SearchPlacement = CartesianLabelPlacement & {
  node: CartesianLabelNode;
  directionPenalty: number;
};

type SearchState = {
  placements: SearchPlacement[];
  overlapArea: number;
  guideCrossings: number;
  foreignMarkOverlapArea: number;
  displacementDistance: number;
  guideLength: number;
  directionPenalty: number;
  stableTieBreak: string;
};

const BEAM_WIDTH = 32;
const EXHAUSTIVE_STATE_LIMIT = 512;
const EPSILON = 1e-6;
const WINDOW_CAPACITY_CACHE_LIMIT = 64;
const windowCapacityCache = new Map<string, CartesianLabelWindowCapacity>();
const globalWindowCapacityCache = new Map<string, Pick<
  CartesianLabelWindowCapacity,
  'visibleCount' | 'nextLargerWindowComplete'
>>();

function cacheWindowCapacity(key: string, result: CartesianLabelWindowCapacity): void {
  windowCapacityCache.delete(key);
  windowCapacityCache.set(key, result);
  while (windowCapacityCache.size > WINDOW_CAPACITY_CACHE_LIMIT) {
    const oldestKey = windowCapacityCache.keys().next().value;
    if (typeof oldestKey !== 'string') break;
    windowCapacityCache.delete(oldestKey);
  }
}

function cacheGlobalWindowCapacity(
  key: string,
  result: Pick<CartesianLabelWindowCapacity, 'visibleCount' | 'nextLargerWindowComplete'>,
): void {
  globalWindowCapacityCache.delete(key);
  globalWindowCapacityCache.set(key, result);
  while (globalWindowCapacityCache.size > WINDOW_CAPACITY_CACHE_LIMIT) {
    const oldestKey = globalWindowCapacityCache.keys().next().value;
    if (typeof oldestKey !== 'string') break;
    globalWindowCapacityCache.delete(oldestKey);
  }
}

function finite(value: unknown, fallback = 0): number {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function compareCartesianLabelNodes(left: CartesianLabelNode, right: CartesianLabelNode): number {
  return finite(left.categoryIndex) - finite(right.categoryIndex)
    || finite(left.seriesIndex) - finite(right.seriesIndex)
    || finite(left.sourceDataIndex) - finite(right.sourceDataIndex)
    || left.id.localeCompare(right.id);
}

function normalizedBounds(bounds: LabelBounds): LabelBounds {
  return {
    x: finite(bounds.x),
    y: finite(bounds.y),
    width: Math.max(0, finite(bounds.width)),
    height: Math.max(0, finite(bounds.height)),
  };
}

function boundsCenter(bounds: LabelBounds): LabelPoint {
  return {
    x: bounds.x + bounds.width / 2,
    y: bounds.y + bounds.height / 2,
  };
}

function expandedBounds(bounds: LabelBounds, padding: number): LabelBounds {
  const safe = Math.max(0, finite(padding));
  return {
    x: bounds.x - safe,
    y: bounds.y - safe,
    width: bounds.width + safe * 2,
    height: bounds.height + safe * 2,
  };
}

function insetBounds(bounds: LabelBounds, padding: number): LabelBounds {
  const safe = Math.max(0, finite(padding));
  return {
    x: bounds.x + safe,
    y: bounds.y + safe,
    width: Math.max(0, bounds.width - safe * 2),
    height: Math.max(0, bounds.height - safe * 2),
  };
}

function unionBounds(left: LabelBounds, right: LabelBounds): LabelBounds {
  const x = Math.min(left.x, right.x);
  const y = Math.min(left.y, right.y);
  const rightEdge = Math.max(left.x + left.width, right.x + right.width);
  const bottomEdge = Math.max(left.y + left.height, right.y + right.height);
  return { x, y, width: rightEdge - x, height: bottomEdge - y };
}

function containsBounds(container: LabelBounds, candidate: LabelBounds, tolerance = EPSILON): boolean {
  return candidate.x >= container.x - tolerance
    && candidate.y >= container.y - tolerance
    && candidate.x + candidate.width <= container.x + container.width + tolerance
    && candidate.y + candidate.height <= container.y + container.height + tolerance;
}

function boundsOverlap(left: LabelBounds, right: LabelBounds, tolerance = EPSILON): boolean {
  const width = Math.min(left.x + left.width, right.x + right.width) - Math.max(left.x, right.x);
  const height = Math.min(left.y + left.height, right.y + right.height) - Math.max(left.y, right.y);
  return width > tolerance && height > tolerance;
}

function overlapArea(left: LabelBounds, right: LabelBounds): number {
  const width = Math.min(left.x + left.width, right.x + right.width) - Math.max(left.x, right.x);
  const height = Math.min(left.y + left.height, right.y + right.height) - Math.max(left.y, right.y);
  return Math.max(0, width) * Math.max(0, height);
}

function distance(left: LabelPoint, right: LabelPoint): number {
  return Math.hypot(left.x - right.x, left.y - right.y);
}

function clamp(value: number, minimum: number, maximum: number): number {
  if (minimum > maximum) return (minimum + maximum) / 2;
  return Math.max(minimum, Math.min(maximum, value));
}

function clampedBounds(bounds: LabelBounds, plot: LabelBounds): LabelBounds {
  return {
    ...bounds,
    x: clamp(bounds.x, plot.x, plot.x + plot.width - bounds.width),
    y: clamp(bounds.y, plot.y, plot.y + plot.height - bounds.height),
  };
}

type ParsedColor = {
  red: number;
  green: number;
  blue: number;
  alpha: number;
};

function parseColor(color: string): ParsedColor | null {
  const value = String(color || '').trim().toLowerCase();
  const short = /^#([0-9a-f]{3})$/i.exec(value);
  if (short) {
    const [red, green, blue] = short[1]
      .split('')
      .map((item) => Number.parseInt(`${item}${item}`, 16));
    return { red, green, blue, alpha: 1 };
  }
  const hex = /^#([0-9a-f]{6})$/i.exec(value);
  if (hex) {
    const [red, green, blue] = [0, 2, 4]
      .map((index) => Number.parseInt(hex[1].slice(index, index + 2), 16));
    return { red, green, blue, alpha: 1 };
  }
  const rgb = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i.exec(value);
  if (rgb) {
    return {
      red: finite(rgb[1]),
      green: finite(rgb[2]),
      blue: finite(rgb[3]),
      alpha: clamp(rgb[4] === undefined ? 1 : finite(rgb[4]), 0, 1),
    };
  }
  return null;
}

function relativeLuminance(color: string): number | null {
  const parsed = parseColor(color);
  if (!parsed || parsed.alpha < 1 - EPSILON) return null;
  const channels = [parsed.red, parsed.green, parsed.blue].map((channel) => {
    const normalized = clamp(channel, 0, 255) / 255;
    return normalized <= 0.03928
      ? normalized / 12.92
      : ((normalized + 0.055) / 1.055) ** 2.4;
  });
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

function contrastRatio(foreground: string, background: string): number {
  const left = relativeLuminance(foreground);
  const right = relativeLuminance(background);
  if (left === null || right === null) return 0;
  return (Math.max(left, right) + 0.05) / (Math.min(left, right) + 0.05);
}

function candidateKey(candidate: CartesianLabelCandidate): string {
  const { bounds } = candidate;
  return [
    candidate.name,
    bounds.x.toFixed(3),
    bounds.y.toFixed(3),
    bounds.width.toFixed(3),
    bounds.height.toFixed(3),
  ].join(':');
}

export function cartesianLabelId(seriesIndex: number, sourceDataIndex: number): string {
  return `s${Math.max(0, Math.trunc(finite(seriesIndex)))}:d${Math.max(0, Math.trunc(finite(sourceDataIndex)))}`;
}

export function buildCartesianLabelCandidates(
  node: CartesianLabelNode,
  options: { maximumVerticalSteps?: number } = {},
): CartesianLabelCandidate[] {
  const preferred = normalizedBounds(node.preferredBounds);
  const mark = normalizedBounds(node.markBounds);
  const plot = normalizedBounds(node.plotBounds);
  const width = preferred.width;
  const height = preferred.height;
  const gapX = Math.max(EPSILON, finite(node.fontSize, 11) * 0.45);
  const gapY = Math.max(EPSILON, finite(node.fontSize, 11) * 0.45);
  const raw: CartesianLabelCandidate[] = [];
  const push = (
    name: CartesianLabelCandidateName,
    x: number,
    y: number,
    directionPenalty: number,
  ) => {
    raw.push({ name, bounds: { x, y, width, height }, directionPenalty });
  };

  push('preferred', preferred.x, preferred.y, 0);
  if (width <= plot.width + EPSILON) {
    push('left', plot.x, preferred.y, 2);
    push('right', plot.x + plot.width - width, preferred.y, 2);
  }
  const center = boundsCenter(preferred);
  const horizontalStep = width + gapX;
  const verticalStep = height + gapY;
  const plotVerticalSteps = Math.max(1, Math.ceil(plot.height / verticalStep));
  const requestedVerticalSteps = Math.trunc(finite(options.maximumVerticalSteps, plotVerticalSteps));
  const maximumVerticalSteps = Math.max(1, Math.min(plotVerticalSteps, requestedVerticalSteps));
  for (let step = 1; step <= maximumVerticalSteps; step += 1) {
    const upwardY = preferred.y - verticalStep * step;
    const downwardY = preferred.y + verticalStep * step;
    const upwardFits = upwardY >= plot.y - EPSILON;
    const downwardFits = downwardY + height <= plot.y + plot.height + EPSILON;
    if (upwardFits) push('top', preferred.x, upwardY, step);
    if (downwardFits) push('bottom', preferred.x, downwardY, step);
    if (!upwardFits && !downwardFits) break;
  }
  push('top-left', preferred.x - horizontalStep, preferred.y, 2);
  push('top-right', preferred.x + horizontalStep, preferred.y, 2);
  push('bottom-left', preferred.x - horizontalStep, preferred.y + verticalStep, 3);
  push('bottom-right', preferred.x + horizontalStep, preferred.y + verticalStep, 3);
  push('left', preferred.x - horizontalStep, preferred.y + verticalStep * 2, 4);
  push('right', preferred.x + horizontalStep, preferred.y + verticalStep * 2, 4);

  if (node.markType === 'bar') {
    const insidePadding = Math.max(EPSILON, finite(node.fontSize, 11) * 0.25);
    const markBottom = mark.y + mark.height;
    const valueEndAtBottom = Math.abs(node.anchor.y - markBottom) < Math.abs(node.anchor.y - mark.y);
    const insideBounds = {
      x: mark.x + (mark.width - width) / 2,
      y: valueEndAtBottom
        ? markBottom - insidePadding - height
        : mark.y + insidePadding,
      width,
      height,
    };
    if (
      containsBounds(insetBounds(mark, insidePadding), insideBounds)
      && contrastRatio(node.insideTextColor, node.markColor) >= 4.5
    ) {
      raw.splice(1, 0, { name: 'inside-end', bounds: insideBounds, directionPenalty: 1 });
    }
    const outsideBounds = {
      x: center.x - width / 2,
      y: valueEndAtBottom ? markBottom + gapY : mark.y - gapY - height,
      width,
      height,
    };
    raw.splice(1, 0, { name: 'outside-end', bounds: outsideBounds, directionPenalty: 1 });
  }

  const seen = new Set<string>();
  const candidates = raw
    .filter((candidate) => containsBounds(plot, candidate.bounds))
    .filter((candidate) => {
      const key = candidateKey(candidate);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  if (candidates.length > 0) return candidates;
  return [{
    name: 'preferred',
    bounds: clampedBounds(preferred, plot),
    directionPenalty: 10,
  }];
}

function collisionPadding(node: CartesianLabelNode): number {
  const explicit = Number(node.collisionPadding);
  if (Number.isFinite(explicit) && explicit >= 0) return explicit;
  return Math.max(EPSILON, finite(node.fontSize, 11) * 0.18);
}

function associationEnvelope(node: CartesianLabelNode): LabelBounds {
  const source = unionBounds(normalizedBounds(node.markBounds), normalizedBounds(node.preferredBounds));
  const horizontalPadding = Math.max(EPSILON, finite(node.fontSize, 11) * 0.35);
  const verticalPadding = Math.max(EPSILON, finite(node.fontSize, 11) * 0.5);
  return {
    x: source.x - horizontalPadding,
    y: source.y - verticalPadding,
    width: source.width + horizontalPadding * 2,
    height: source.height + verticalPadding * 2,
  };
}

function boundsIntersectOrTouch(left: LabelBounds, right: LabelBounds): boolean {
  return left.x <= right.x + right.width + EPSILON
    && left.x + left.width >= right.x - EPSILON
    && left.y <= right.y + right.height + EPSILON
    && left.y + left.height >= right.y - EPSILON;
}

function pointToBoundsDistance(point: LabelPoint, bounds: LabelBounds): number {
  const x = clamp(point.x, bounds.x, bounds.x + bounds.width);
  const y = clamp(point.y, bounds.y, bounds.y + bounds.height);
  return Math.hypot(point.x - x, point.y - y);
}

function guideLabelSideMidpoint(
  bounds: LabelBounds,
  sourceBounds: LabelBounds,
): [number, number] {
  const centerX = bounds.x + bounds.width / 2;
  const centerY = bounds.y + bounds.height / 2;
  const candidates: Array<[number, number]> = [
    [centerX, bounds.y],
    [bounds.x + bounds.width, centerY],
    [centerX, bounds.y + bounds.height],
    [bounds.x, centerY],
  ];
  const normalizedSourceBounds = normalizedBounds(sourceBounds);
  return candidates
    .map((point, stableIndex) => ({
      point,
      stableIndex,
      distance: pointToBoundsDistance({ x: point[0], y: point[1] }, normalizedSourceBounds),
    }))
    .sort((left, right) => left.distance - right.distance || left.stableIndex - right.stableIndex)[0].point;
}

function nativeGuideLabelPoint(node: CartesianLabelNode, bounds: LabelBounds): [number, number] {
  return guideLabelSideMidpoint(bounds, node.markBounds);
}

type GuideRoute = {
  guide: CartesianLabelPlacement['guide'];
  labelIntersections: number;
  guideIntersections: number;
  length: number;
};

function buildGuide(
  node: CartesianLabelNode,
  bounds: LabelBounds,
  displacedByCollision: boolean,
  obstacles: LabelBounds[] = [],
  existingGuides: Array<CartesianLabelPlacement['guide']> = [],
): GuideRoute {
  if (!displacedByCollision || boundsIntersectOrTouch(bounds, associationEnvelope(node))) {
    return { guide: null, labelIntersections: 0, guideIntersections: 0, length: 0 };
  }
  const start: [number, number] = [node.anchor.x, node.anchor.y];
  const makeGuide = (points: Array<[number, number]>): NonNullable<CartesianLabelPlacement['guide']> => {
    const compact = points.filter((point, index) => (
      index === 0 || !samePoint(
        { x: point[0], y: point[1] },
        { x: points[index - 1][0], y: points[index - 1][1] },
      )
    ));
    return { points: compact, color: node.color };
  };
  const labelPoint = nativeGuideLabelPoint(node, bounds);
  const direct = makeGuide([start, labelPoint]);
  const directLabelIntersections = obstacles.filter((obstacle) => (
    guideIntersectsBounds(direct, obstacle)
  )).length;
  const directGuideIntersections = existingGuides.filter((existing) => (
    guidesCross(direct, existing)
  )).length;
  const directLength = guideSegments(direct).reduce(
    (total, [segmentStart, segmentEnd]) => total + distance(segmentStart, segmentEnd),
    0,
  );
  if (directLabelIntersections === 0 && directGuideIntersections === 0) {
    return {
      guide: direct,
      labelIntersections: 0,
      guideIntersections: 0,
      length: directLength,
    };
  }
  const plot = normalizedBounds(node.plotBounds);
  const targetCenter = boundsCenter(bounds);
  const predominantlyVertical = Math.abs(targetCenter.y - node.anchor.y)
    >= Math.abs(targetCenter.x - node.anchor.x);
  const elbows: LabelPoint[] = predominantlyVertical
    ? [
        { x: plot.x, y: node.anchor.y },
        { x: plot.x + plot.width, y: node.anchor.y },
      ]
    : [
        { x: node.anchor.x, y: plot.y },
        { x: node.anchor.x, y: plot.y + plot.height },
      ];
  const routes = elbows.map((elbow) => makeGuide([
      start,
      [elbow.x, elbow.y],
      guideLabelSideMidpoint(bounds, { x: elbow.x, y: elbow.y, width: 0, height: 0 }),
    ]));
  return [
    {
      guide: direct,
      labelIntersections: directLabelIntersections,
      guideIntersections: directGuideIntersections,
      length: directLength,
      stableIndex: 0,
    },
    ...routes
    .map((guide, stableIndex) => ({
      guide,
      labelIntersections: obstacles.filter((obstacle) => guideIntersectsBounds(guide, obstacle)).length,
      guideIntersections: existingGuides.filter((existing) => guidesCross(guide, existing)).length,
      length: guideSegments(guide).reduce(
        (total, [segmentStart, segmentEnd]) => total + distance(segmentStart, segmentEnd),
        0,
      ),
      stableIndex: stableIndex + 1,
    })),
  ]
    .sort((left, right) => (
      left.labelIntersections - right.labelIntersections
      || left.guideIntersections - right.guideIntersections
      || left.length - right.length
      || left.stableIndex - right.stableIndex
    ))[0];
}

function orientation(left: LabelPoint, middle: LabelPoint, right: LabelPoint): number {
  return (middle.y - left.y) * (right.x - middle.x) - (middle.x - left.x) * (right.y - middle.y);
}

function samePoint(left: LabelPoint, right: LabelPoint): boolean {
  return Math.abs(left.x - right.x) <= EPSILON && Math.abs(left.y - right.y) <= EPSILON;
}

function pointOnSegment(point: LabelPoint, start: LabelPoint, end: LabelPoint): boolean {
  return point.x <= Math.max(start.x, end.x) + EPSILON
    && point.x >= Math.min(start.x, end.x) - EPSILON
    && point.y <= Math.max(start.y, end.y) + EPSILON
    && point.y >= Math.min(start.y, end.y) - EPSILON
    && Math.abs(orientation(start, point, end)) <= EPSILON;
}

function segmentsCross(
  leftStart: LabelPoint,
  leftEnd: LabelPoint,
  rightStart: LabelPoint,
  rightEnd: LabelPoint,
): boolean {
  if (
    Math.max(leftStart.x, leftEnd.x) < Math.min(rightStart.x, rightEnd.x) - EPSILON
    || Math.min(leftStart.x, leftEnd.x) > Math.max(rightStart.x, rightEnd.x) + EPSILON
    || Math.max(leftStart.y, leftEnd.y) < Math.min(rightStart.y, rightEnd.y) - EPSILON
    || Math.min(leftStart.y, leftEnd.y) > Math.max(rightStart.y, rightEnd.y) + EPSILON
  ) return false;
  if (
    samePoint(leftStart, rightStart)
    || samePoint(leftStart, rightEnd)
    || samePoint(leftEnd, rightStart)
    || samePoint(leftEnd, rightEnd)
  ) return false;
  const first = orientation(leftStart, leftEnd, rightStart);
  const second = orientation(leftStart, leftEnd, rightEnd);
  const third = orientation(rightStart, rightEnd, leftStart);
  const fourth = orientation(rightStart, rightEnd, leftEnd);
  if ((first > 0) !== (second > 0) && (third > 0) !== (fourth > 0)) return true;
  return (Math.abs(first) <= EPSILON && pointOnSegment(rightStart, leftStart, leftEnd))
    || (Math.abs(second) <= EPSILON && pointOnSegment(rightEnd, leftStart, leftEnd))
    || (Math.abs(third) <= EPSILON && pointOnSegment(leftStart, rightStart, rightEnd))
    || (Math.abs(fourth) <= EPSILON && pointOnSegment(leftEnd, rightStart, rightEnd));
}

function guideSegments(guide: CartesianLabelPlacement['guide']): Array<[LabelPoint, LabelPoint]> {
  if (!guide || guide.points.length < 2) return [];
  return guide.points.slice(1).map((point, index) => ([
    { x: guide.points[index][0], y: guide.points[index][1] },
    { x: point[0], y: point[1] },
  ]));
}

function guidesCross(
  left: CartesianLabelPlacement['guide'],
  right: CartesianLabelPlacement['guide'],
): boolean {
  return guideSegments(left).some(([leftStart, leftEnd]) => (
    guideSegments(right).some(([rightStart, rightEnd]) => (
      segmentsCross(leftStart, leftEnd, rightStart, rightEnd)
    ))
  ));
}

function segmentIntersectsBounds(start: LabelPoint, end: LabelPoint, bounds: LabelBounds): boolean {
  if (
    Math.max(start.x, end.x) < bounds.x - EPSILON
    || Math.min(start.x, end.x) > bounds.x + bounds.width + EPSILON
    || Math.max(start.y, end.y) < bounds.y - EPSILON
    || Math.min(start.y, end.y) > bounds.y + bounds.height + EPSILON
  ) return false;
  if (
    start.x > bounds.x && start.x < bounds.x + bounds.width
    && start.y > bounds.y && start.y < bounds.y + bounds.height
  ) return true;
  const topLeft = { x: bounds.x, y: bounds.y };
  const topRight = { x: bounds.x + bounds.width, y: bounds.y };
  const bottomRight = { x: bounds.x + bounds.width, y: bounds.y + bounds.height };
  const bottomLeft = { x: bounds.x, y: bounds.y + bounds.height };
  return segmentsCross(start, end, topLeft, topRight)
    || segmentsCross(start, end, topRight, bottomRight)
    || segmentsCross(start, end, bottomRight, bottomLeft)
    || segmentsCross(start, end, bottomLeft, topLeft);
}

function guideIntersectsBounds(
  guide: CartesianLabelPlacement['guide'],
  bounds: LabelBounds,
): boolean {
  return guideSegments(guide).some(([start, end]) => segmentIntersectsBounds(start, end, bounds));
}

function foreignMarkOverlapArea(
  node: CartesianLabelNode,
  bounds: LabelBounds,
  allNodes: CartesianLabelNode[],
): number {
  return allNodes
    .filter((item) => item.id !== node.id)
    .reduce((total, item) => total + overlapArea(bounds, item.markBounds), 0);
}

function guideObstacleBounds(node: CartesianLabelNode, bounds: LabelBounds): LabelBounds {
  const plot = normalizedBounds(node.plotBounds);
  const targetCenter = boundsCenter(bounds);
  const predominantlyVertical = Math.abs(targetCenter.y - node.anchor.y)
    >= Math.abs(targetCenter.x - node.anchor.x);
  if (predominantlyVertical) {
    const y = Math.min(node.anchor.y, bounds.y);
    return {
      x: plot.x,
      y,
      width: plot.width,
      height: Math.max(node.anchor.y, bounds.y + bounds.height) - y,
    };
  }
  const x = Math.min(node.anchor.x, bounds.x);
  return {
    x,
    y: plot.y,
    width: Math.max(node.anchor.x, bounds.x + bounds.width) - x,
    height: plot.height,
  };
}

function compareStates(left: SearchState, right: SearchState): number {
  const numbers: Array<keyof SearchState> = [
    'overlapArea',
    'guideCrossings',
    'foreignMarkOverlapArea',
    'displacementDistance',
    'guideLength',
    'directionPenalty',
  ];
  for (const key of numbers) {
    const difference = Number(left[key]) - Number(right[key]);
    if (Math.abs(difference) > EPSILON) return difference;
  }
  return left.stableTieBreak.localeCompare(right.stableTieBreak);
}

function collisionComponents(nodes: CartesianLabelNode[]): CartesianLabelNode[][] {
  const adjacency = new Map<string, Set<string>>();
  nodes.forEach((node) => adjacency.set(node.id, new Set()));
  for (let leftIndex = 0; leftIndex < nodes.length; leftIndex += 1) {
    const left = nodes[leftIndex];
    for (let rightIndex = leftIndex + 1; rightIndex < nodes.length; rightIndex += 1) {
      const right = nodes[rightIndex];
      const padding = Math.max(collisionPadding(left), collisionPadding(right));
      const preferredCollision = boundsOverlap(
        expandedBounds(left.preferredBounds, padding),
        expandedBounds(right.preferredBounds, padding),
        0,
      );
      if (!preferredCollision) continue;
      adjacency.get(left.id)?.add(right.id);
      adjacency.get(right.id)?.add(left.id);
    }
  }

  const nodesById = new Map(nodes.map((node) => [node.id, node]));
  const visited = new Set<string>();
  const components: CartesianLabelNode[][] = [];
  for (const node of nodes) {
    if (visited.has(node.id)) continue;
    const stack = [node.id];
    const component: CartesianLabelNode[] = [];
    while (stack.length) {
      const id = stack.pop();
      if (!id || visited.has(id)) continue;
      visited.add(id);
      const resolved = nodesById.get(id);
      if (resolved) component.push(resolved);
      adjacency.get(id)?.forEach((neighbor) => {
        if (!visited.has(neighbor)) stack.push(neighbor);
      });
    }
    components.push(component.sort(compareCartesianLabelNodes));
  }
  return components.sort((left, right) => compareCartesianLabelNodes(left[0], right[0]));
}

function searchComponent(
  component: CartesianLabelNode[],
  allNodes: CartesianLabelNode[],
  preferNaturalBarCandidates: boolean,
  categoryNodeCounts: Map<number, number>,
): SearchState | undefined {
  const componentIds = new Set(component.map((node) => node.id));
  const candidatesByNodeId = new Map(component.map((node) => {
    const allCandidates = buildCartesianLabelCandidates(node, {
      maximumVerticalSteps: Math.max(1, (categoryNodeCounts.get(node.categoryIndex) ?? 1) - 1),
    });
    const candidates = preferNaturalBarCandidates
      && node.markType === 'bar'
      && allCandidates.some((candidate) => candidate.name === 'inside-end')
      ? allCandidates.filter((candidate) => candidate.name !== 'top' && candidate.name !== 'bottom')
      : allCandidates;
    return [node.id, candidates] as const;
  }));
  const candidateSpaceSize = [...candidatesByNodeId.values()].reduce(
    (size, candidates) => Math.min(
      EXHAUSTIVE_STATE_LIMIT + 1,
      size * Math.max(1, candidates.length),
    ),
    1,
  );
  const stateLimit = candidateSpaceSize <= EXHAUSTIVE_STATE_LIMIT
    ? candidateSpaceSize
    : BEAM_WIDTH;
  const fixedLabels = allNodes
    .filter((node) => !componentIds.has(node.id))
    .map((node) => ({ node, bounds: normalizedBounds(node.preferredBounds) }));
  let states: SearchState[] = [{
    placements: [],
    overlapArea: 0,
    guideCrossings: 0,
    foreignMarkOverlapArea: 0,
    displacementDistance: 0,
    guideLength: 0,
    directionPenalty: 0,
    stableTieBreak: '',
  }];

  for (const node of component) {
    const candidates = candidatesByNodeId.get(node.id) || [];
    const preferredCenter = boundsCenter(normalizedBounds(node.preferredBounds));
    const candidateDetails = candidates.map((candidate) => {
      const obstacleBounds = guideObstacleBounds(node, candidate.bounds);
      return {
        candidate,
        foreignMarkOverlapArea: foreignMarkOverlapArea(node, candidate.bounds, allNodes),
        displacementDistance: distance(preferredCenter, boundsCenter(candidate.bounds)),
        guideFixedLabels: fixedLabels.filter((fixed) => (
          boundsOverlap(obstacleBounds, fixed.bounds, 0)
        )),
      };
    });
    const nextStates: SearchState[] = [];
    for (const state of states) {
      for (const detail of candidateDetails) {
        const { candidate } = detail;
        const placedLabels = state.placements.map((item) => ({ node: item.node, bounds: item.bounds }));
        const collisionOccupied = placedLabels;
        const guideOccupied = [
          ...detail.guideFixedLabels,
          ...placedLabels,
        ];
        const candidateOverlapArea = collisionOccupied.reduce((total, item) => {
          const pairPadding = Math.max(collisionPadding(node), collisionPadding(item.node));
          return total + overlapArea(
            expandedBounds(candidate.bounds, pairPadding),
            expandedBounds(item.bounds, pairPadding),
          );
        }, 0);
        const displacedByCollision = candidate.name !== 'preferred';
        const routeGuide = candidateOverlapArea <= EPSILON;
        const guideRoute = buildGuide(
          node,
          candidate.bounds,
          displacedByCollision,
          routeGuide ? guideOccupied.map((item) => item.bounds) : [],
          routeGuide ? state.placements.map((item) => item.guide) : [],
        );
        const guide = guideRoute.guide;
        const existingGuidesThroughCandidate = state.placements.filter((item) => (
          guideIntersectsBounds(item.guide, candidate.bounds)
        )).length;
        const placement: SearchPlacement = {
          id: node.id,
          node,
          bounds: candidate.bounds,
          candidate: candidate.name,
          displacedByCollision,
          guide,
          directionPenalty: candidate.directionPenalty,
        };
        nextStates.push({
          placements: [...state.placements, placement],
          overlapArea: state.overlapArea + candidateOverlapArea,
          guideCrossings: state.guideCrossings
            + guideRoute.guideIntersections
            + guideRoute.labelIntersections
            + existingGuidesThroughCandidate,
          foreignMarkOverlapArea: state.foreignMarkOverlapArea + detail.foreignMarkOverlapArea,
          displacementDistance: state.displacementDistance + detail.displacementDistance,
          guideLength: state.guideLength + guideRoute.length,
          directionPenalty: state.directionPenalty + candidate.directionPenalty,
          stableTieBreak: `${state.stableTieBreak}|${candidate.name}`,
        });
      }
    }
    states = nextStates.sort(compareStates).slice(0, stateLimit);
  }
  return states.sort(compareStates)[0];
}

function solveComponent(
  component: CartesianLabelNode[],
  allNodes: CartesianLabelNode[],
): SearchPlacement[] {
  const categoryNodeCounts = component.reduce((counts, node) => {
    counts.set(node.categoryIndex, (counts.get(node.categoryIndex) ?? 0) + 1);
    return counts;
  }, new Map<number, number>());
  const hasReadableInsideBarCandidate = component.some((node) => (
    node.markType === 'bar'
    && buildCartesianLabelCandidates(node, {
      maximumVerticalSteps: Math.max(1, (categoryNodeCounts.get(node.categoryIndex) ?? 1) - 1),
    }).some((candidate) => candidate.name === 'inside-end')
  ));
  const natural = searchComponent(
    component,
    allNodes,
    hasReadableInsideBarCandidate,
    categoryNodeCounts,
  );
  if (
    !hasReadableInsideBarCandidate
    || (natural && natural.overlapArea <= EPSILON && natural.guideCrossings === 0)
  ) return natural?.placements || [];
  return searchComponent(component, allNodes, false, categoryNodeCounts)?.placements || [];
}

function round(value: number): number {
  return Number(finite(value).toFixed(3));
}

function roundedBounds(bounds: LabelBounds): LabelBounds {
  return {
    x: round(bounds.x),
    y: round(bounds.y),
    width: round(bounds.width),
    height: round(bounds.height),
  };
}

function roundedGuide(guide: CartesianLabelPlacement['guide']): CartesianLabelPlacement['guide'] {
  if (!guide) return null;
  return {
    color: guide.color,
    points: guide.points.map((point) => [round(point[0]), round(point[1])]),
  };
}

function placementsConflict(left: SearchPlacement, right: SearchPlacement): boolean {
  const padding = Math.max(collisionPadding(left.node), collisionPadding(right.node));
  return boundsOverlap(
    expandedBounds(left.bounds, padding),
    expandedBounds(right.bounds, padding),
    0,
  )
    || guidesCross(left.guide, right.guide)
    || guideIntersectsBounds(left.guide, right.bounds)
    || guideIntersectsBounds(right.guide, left.bounds);
}

function preferredPlacement(node: CartesianLabelNode): SearchPlacement {
  return {
    id: node.id,
    node,
    bounds: node.preferredBounds,
    candidate: 'preferred',
    displacedByCollision: false,
    guide: null,
    directionPenalty: 0,
  };
}

function solveCollisionGroups(nodes: CartesianLabelNode[]): SearchPlacement[] {
  let groups = collisionComponents(nodes);
  let placements: SearchPlacement[] = [];
  for (let iteration = 0; iteration < Math.max(1, nodes.length); iteration += 1) {
    placements = groups.flatMap((group) => {
      return group.length > 1
        ? solveComponent(group, nodes)
        : [preferredPlacement(group[0])];
    });

    const groupIndexByNodeId = new Map<string, number>();
    groups.forEach((group, groupIndex) => {
      group.forEach((node) => groupIndexByNodeId.set(node.id, groupIndex));
    });
    const parents = groups.map((_, index) => index);
    const find = (index: number): number => {
      let root = index;
      while (parents[root] !== root) root = parents[root];
      while (parents[index] !== index) {
        const next = parents[index];
        parents[index] = root;
        index = next;
      }
      return root;
    };
    let merged = false;
    for (let leftIndex = 0; leftIndex < placements.length; leftIndex += 1) {
      for (let rightIndex = leftIndex + 1; rightIndex < placements.length; rightIndex += 1) {
        const left = placements[leftIndex];
        const right = placements[rightIndex];
        const leftGroup = groupIndexByNodeId.get(left.id);
        const rightGroup = groupIndexByNodeId.get(right.id);
        if (leftGroup === undefined || rightGroup === undefined || leftGroup === rightGroup) continue;
        if (!placementsConflict(left, right)) continue;
        const leftRoot = find(leftGroup);
        const rightRoot = find(rightGroup);
        if (leftRoot === rightRoot) continue;
        parents[rightRoot] = leftRoot;
        merged = true;
      }
    }
    if (!merged) break;
    const mergedGroups = new Map<number, CartesianLabelNode[]>();
    groups.forEach((group, groupIndex) => {
      const root = find(groupIndex);
      mergedGroups.set(root, [...(mergedGroups.get(root) || []), ...group]);
    });
    groups = [...mergedGroups.values()]
      .map((group) => group.sort(compareCartesianLabelNodes))
      .sort((left, right) => compareCartesianLabelNodes(left[0], right[0]));
  }
  return placements;
}

export function resolveCartesianLabelCollisions(input: {
  nodes: CartesianLabelNode[];
}): CartesianLabelCollisionResult {
  const nodes = [...input.nodes]
    .map((node) => ({
      ...node,
      markBounds: normalizedBounds(node.markBounds),
      preferredBounds: normalizedBounds(node.preferredBounds),
      plotBounds: normalizedBounds(node.plotBounds),
      categoryBounds: normalizedBounds(node.categoryBounds),
    }))
    .sort(compareCartesianLabelNodes);
  const placements = solveCollisionGroups(nodes);

  const sorted = placements.sort((left, right) => left.id.localeCompare(right.id));
  let unresolvedOverlapArea = 0;
  let overlapCount = 0;
  for (let leftIndex = 0; leftIndex < sorted.length; leftIndex += 1) {
    for (let rightIndex = leftIndex + 1; rightIndex < sorted.length; rightIndex += 1) {
      const left = sorted[leftIndex];
      const right = sorted[rightIndex];
      const padding = Math.max(collisionPadding(left.node), collisionPadding(right.node));
      const area = overlapArea(
        expandedBounds(left.bounds, padding),
        expandedBounds(right.bounds, padding),
      );
      if (area <= EPSILON) continue;
      unresolvedOverlapArea += area;
      overlapCount += 1;
    }
  }
  let guideCrossingCount = 0;
  for (let leftIndex = 0; leftIndex < sorted.length; leftIndex += 1) {
    for (let rightIndex = leftIndex + 1; rightIndex < sorted.length; rightIndex += 1) {
      const left = sorted[leftIndex];
      const right = sorted[rightIndex];
      if (guidesCross(left.guide, right.guide)) guideCrossingCount += 1;
      if (guideIntersectsBounds(left.guide, right.bounds)) guideCrossingCount += 1;
      if (guideIntersectsBounds(right.guide, left.bounds)) guideCrossingCount += 1;
    }
  }

  const publicPlacements: CartesianLabelPlacement[] = sorted.map((item) => ({
    id: item.id,
    bounds: roundedBounds(item.bounds),
    candidate: item.candidate,
    displacedByCollision: item.displacedByCollision,
    guide: roundedGuide(item.guide),
  }));
  const signature = JSON.stringify(publicPlacements.map((item) => ({
    id: item.id,
    candidate: item.candidate,
    displacedByCollision: item.displacedByCollision,
    bounds: item.bounds,
    guide: item.guide,
  })));
  const guideCount = publicPlacements.filter((item) => item.guide).length;
  const allInsidePlot = sorted.every((item) => containsBounds(item.node.plotBounds, item.bounds));
  return {
    complete: overlapCount === 0
      && guideCrossingCount === 0
      && allInsidePlot,
    overlapCount,
    unresolvedOverlapArea: round(unresolvedOverlapArea),
    guideCount,
    guideCrossingCount,
    placements: publicPlacements,
    signature,
  };
}

function capacityWindow(input: {
  categoryCount: number;
  visibleCount: number;
  requestedWindow?: { startValue: number; endValue: number } | null;
}): { startValue: number; endValue: number } {
  const categoryCount = Math.max(0, Math.trunc(finite(input.categoryCount)));
  if (categoryCount === 0) return { startValue: 0, endValue: -1 };
  const visibleCount = Math.min(
    categoryCount,
    Math.max(1, Math.trunc(finite(input.visibleCount, 1))),
  );
  const maximumStart = categoryCount - visibleCount;
  const requested = input.requestedWindow;
  if (!requested) return { startValue: 0, endValue: visibleCount - 1 };
  const requestedStart = Math.max(
    0,
    Math.min(categoryCount - 1, Math.trunc(finite(requested.startValue))),
  );
  const requestedEnd = Math.max(
    requestedStart,
    Math.min(categoryCount - 1, Math.trunc(finite(requested.endValue, requestedStart))),
  );
  let startValue = requestedStart === 0
    ? 0
    : requestedEnd === categoryCount - 1
      ? maximumStart
      : Math.round((requestedStart + requestedEnd - visibleCount + 1) / 2);
  startValue = Math.max(0, Math.min(maximumStart, startValue));
  return { startValue, endValue: startValue + visibleCount - 1 };
}

export function resolveCartesianLabelWindowCapacity(input: {
  categoryCount: number;
  initialMaximumVisibleCount: number;
  requestedWindow?: { startValue: number; endValue: number } | null;
  buildNodes: (window: { startValue: number; endValue: number }) => CartesianLabelNode[];
  cacheSignature?: string;
}): CartesianLabelWindowCapacity {
  const categoryCount = Math.max(0, Math.trunc(finite(input.categoryCount)));
  const maximumVisibleCount = categoryCount > 0
    ? Math.min(
        categoryCount,
        Math.max(1, Math.trunc(finite(input.initialMaximumVisibleCount, 1))),
      )
    : 0;
  const requestedStart = input.requestedWindow?.startValue;
  const requestedEnd = input.requestedWindow?.endValue;
  const immutableSignature = String(input.cacheSignature ?? '').trim();
  const globalCacheKey = immutableSignature
    ? JSON.stringify([immutableSignature, categoryCount, maximumVisibleCount])
    : null;
  const cacheKey = immutableSignature
    ? JSON.stringify([
        immutableSignature,
        categoryCount,
        maximumVisibleCount,
        Number.isFinite(Number(requestedStart)) ? Math.trunc(Number(requestedStart)) : null,
        Number.isFinite(Number(requestedEnd)) ? Math.trunc(Number(requestedEnd)) : null,
      ])
    : null;
  if (cacheKey) {
    const cached = windowCapacityCache.get(cacheKey);
    if (cached) {
      windowCapacityCache.delete(cacheKey);
      windowCapacityCache.set(cacheKey, cached);
      return cached;
    }
  }
  const empty = resolveCartesianLabelCollisions({ nodes: [] });
  if (categoryCount === 0) {
    const result = {
      visibleCount: 0,
      currentWindow: empty,
      nextLargerWindowComplete: null,
    };
    if (cacheKey) cacheWindowCapacity(cacheKey, result);
    return result;
  }
  if (globalCacheKey) {
    const cachedGlobal = globalWindowCapacityCache.get(globalCacheKey);
    if (cachedGlobal) {
      globalWindowCapacityCache.delete(globalCacheKey);
      globalWindowCapacityCache.set(globalCacheKey, cachedGlobal);
      const currentWindowRange = capacityWindow({
        categoryCount,
        visibleCount: cachedGlobal.visibleCount,
        requestedWindow: input.requestedWindow,
      });
      const result = {
        ...cachedGlobal,
        currentWindow: resolveCartesianLabelCollisions({ nodes: input.buildNodes(currentWindowRange) }),
      };
      if (cacheKey) cacheWindowCapacity(cacheKey, result);
      return result;
    }
  }

  const isComplete = (result: CartesianLabelCollisionResult) => (
    result.complete && result.overlapCount === 0 && result.guideCrossingCount === 0
  );
  const windowNodes = new Map<string, CartesianLabelNode[]>();
  const windowResults = new Map<string, CartesianLabelCollisionResult>();
  type CanonicalWindowNode = { node: CartesianLabelNode; categoryPartition: number };
  const geometryFeasibility: Array<{ nodes: CanonicalWindowNode[]; complete: boolean }> = [];
  const equivalentNumber = (left: number, right: number) => left === right;
  const equivalentBounds = (left: LabelBounds, right: LabelBounds) => (
    equivalentNumber(left.x, right.x)
    && equivalentNumber(left.y, right.y)
    && equivalentNumber(left.width, right.width)
    && equivalentNumber(left.height, right.height)
  );
  const canonicalWindowGeometry = (nodes: CartesianLabelNode[]): CanonicalWindowNode[] => {
    const categoryPartitions = new Map<number, number>();
    return [...nodes]
      .sort(compareCartesianLabelNodes)
      .map((node) => {
        let categoryPartition = categoryPartitions.get(node.categoryIndex);
        if (categoryPartition === undefined) {
          categoryPartition = categoryPartitions.size;
          categoryPartitions.set(node.categoryIndex, categoryPartition);
        }
        return { node, categoryPartition };
      });
  };
  const equivalentWindowGeometry = (left: CanonicalWindowNode[], right: CanonicalWindowNode[]) => (
    left.length === right.length
    && left.every((entry, index) => {
      const otherEntry = right[index];
      const node = entry.node;
      const other = otherEntry?.node;
      return Boolean(other && otherEntry)
        && entry.categoryPartition === otherEntry?.categoryPartition
        && node.seriesIndex === other.seriesIndex
        && node.markType === other.markType
        && equivalentNumber(node.anchor.x, other.anchor.x)
        && equivalentNumber(node.anchor.y, other.anchor.y)
        && equivalentBounds(node.markBounds, other.markBounds)
        && equivalentBounds(node.preferredBounds, other.preferredBounds)
        && equivalentBounds(node.plotBounds, other.plotBounds)
        && equivalentBounds(node.categoryBounds, other.categoryBounds)
        && equivalentNumber(node.fontSize, other.fontSize)
        && node.color === other.color
        && node.insideTextColor === other.insideTextColor
        && node.markColor === other.markColor;
    })
  );
  const priorGeometryFeasibility = (nodes: CartesianLabelNode[]) => {
    const canonicalNodes = canonicalWindowGeometry(nodes);
    return {
      canonicalNodes,
      prior: geometryFeasibility.find((item) => equivalentWindowGeometry(item.nodes, canonicalNodes)),
    };
  };
  const keyForWindow = (window: { startValue: number; endValue: number }) => (
    `${window.startValue}:${window.endValue}`
  );
  const nodesForWindow = (window: { startValue: number; endValue: number }) => {
    const key = keyForWindow(window);
    const prior = windowNodes.get(key);
    if (prior) return prior;
    const nodes = input.buildNodes(window);
    windowNodes.set(key, nodes);
    return nodes;
  };
  const solveWindow = (window: { startValue: number; endValue: number }) => {
    const key = keyForWindow(window);
    const prior = windowResults.get(key);
    if (prior) return prior;
    const nodes = nodesForWindow(window);
    const solved = resolveCartesianLabelCollisions({ nodes });
    windowResults.set(key, solved);
    const geometry = priorGeometryFeasibility(nodes);
    if (!geometry.prior) {
      geometryFeasibility.push({ nodes: geometry.canonicalNodes, complete: isComplete(solved) });
    }
    return solved;
  };
  const windowComplete = (window: { startValue: number; endValue: number }) => {
    const priorResult = windowResults.get(keyForWindow(window));
    if (priorResult) return isComplete(priorResult);
    const nodes = nodesForWindow(window);
    const priorFeasibility = priorGeometryFeasibility(nodes).prior;
    if (priorFeasibility) return priorFeasibility.complete;
    return isComplete(solveWindow(window));
  };
  const feasibility = new Map<number, {
    allWindowsComplete: boolean;
    currentWindow: CartesianLabelCollisionResult;
  }>();
  const solve = (visibleCount: number) => {
    const normalizedVisibleCount = Math.max(1, Math.min(categoryCount, visibleCount));
    const prior = feasibility.get(normalizedVisibleCount);
    if (prior) return prior;
    const currentWindowRange = capacityWindow({
      categoryCount,
      visibleCount: normalizedVisibleCount,
      requestedWindow: input.requestedWindow,
    });
    const currentWindow = solveWindow(currentWindowRange);
    let allWindowsComplete = isComplete(currentWindow);
    if (allWindowsComplete) {
      const maximumStart = categoryCount - normalizedVisibleCount;
      for (let startValue = 0; startValue <= maximumStart; startValue += 1) {
        if (startValue === currentWindowRange.startValue) continue;
        const complete = windowComplete({
          startValue,
          endValue: startValue + normalizedVisibleCount - 1,
        });
        if (!complete) {
          allWindowsComplete = false;
          break;
        }
      }
    }
    const solved = { allWindowsComplete, currentWindow };
    feasibility.set(normalizedVisibleCount, solved);
    return solved;
  };

  const maximumWindow = capacityWindow({
    categoryCount,
    visibleCount: maximumVisibleCount,
    requestedWindow: input.requestedWindow,
  });
  const maximumWindowNodes = nodesForWindow(maximumWindow);
  const representativePlotWidth = maximumWindowNodes.reduce(
    (width, node) => Math.max(width, normalizedBounds(node.plotBounds).width),
    0,
  );
  const maximumLabelFootprint = maximumWindowNodes.reduce(
    (width, node) => Math.max(
      width,
      normalizedBounds(node.preferredBounds).width + collisionPadding(node) * 2,
    ),
    0,
  );
  const geometryProbe = representativePlotWidth > 0 && maximumLabelFootprint > 0
    ? Math.max(
        1,
        Math.min(maximumVisibleCount, Math.floor(representativePlotWidth / maximumLabelFootprint)),
      )
    : maximumVisibleCount;
  let largestComplete = 0;
  let low = 1;
  let high = maximumVisibleCount;
  const probeComplete = solve(geometryProbe).allWindowsComplete;
  if (probeComplete) {
    largestComplete = geometryProbe;
    low = geometryProbe + 1;
    if (
      geometryProbe < maximumVisibleCount
      && !solve(geometryProbe + 1).allWindowsComplete
    ) {
      high = geometryProbe;
    }
  } else {
    high = geometryProbe - 1;
  }
  if (largestComplete < maximumVisibleCount) {
    while (low <= high) {
      const visibleCount = Math.floor((low + high) / 2);
      if (solve(visibleCount).allWindowsComplete) {
        largestComplete = visibleCount;
        low = visibleCount + 1;
      } else {
        high = visibleCount - 1;
      }
    }
  }
  const visibleCount = largestComplete || 1;
  const currentWindow = solve(visibleCount).currentWindow;
  const nextLargerWindowComplete = visibleCount >= categoryCount
    ? null
    : solve(visibleCount + 1).allWindowsComplete;
  const result = { visibleCount, currentWindow, nextLargerWindowComplete };
  if (globalCacheKey) {
    cacheGlobalWindowCapacity(globalCacheKey, { visibleCount, nextLargerWindowComplete });
  }
  if (cacheKey) cacheWindowCapacity(cacheKey, result);
  return result;
}
