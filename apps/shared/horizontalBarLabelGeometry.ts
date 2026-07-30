import type { ChartRenderedMeasurement, Rect, RgbaSample } from './chartRenderedMeasurement';

export type HorizontalBarLabelPlacement = 'outside-end' | 'inside-end' | 'safe-rail';

export type HorizontalBarLabelDecision = {
  items: Array<{
    key: string;
    seriesId: string;
    rawIndex: number;
    text: string;
    placement: HorizontalBarLabelPlacement;
    rect: Rect;
    color: string;
    minimumContrast: number;
  }>;
  rail: {
    visible: boolean;
    rect: Rect;
    scrollX: boolean;
    scrollY: boolean;
    contentWidth: number;
    contentHeight: number;
    backgroundColor: string;
  };
};

export type HorizontalBarRenderedLabelInput = Pick<
  ChartRenderedMeasurement,
  'plotRect' | 'marks' | 'labels' | 'surfaceHostSamples'
> & {
  themeTextCandidates?: string[];
  minimumFontSize?: number;
};

const DEFAULT_TEXT_CANDIDATES = ['#1f2329', '#ffffff', '#000000'];
const MINIMUM_CHART_FONT_SIZE = 11;
const MINIMUM_CONTRAST = 4.5;
const DEFAULT_DISTANCE = 4;
const TRANSPARENT_RAIL_BACKGROUND = 'transparent';
const OWNED_RAIL_BACKGROUNDS = ['#ffffff', '#1f2329'];

function finite(value: unknown, fallback = 0): number {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function normalizedRect(source: Rect): Rect {
  return {
    x: finite(source.x),
    y: finite(source.y),
    width: Math.max(0, finite(source.width)),
    height: Math.max(0, finite(source.height)),
  };
}

function rectRight(rect: Rect): number {
  return rect.x + rect.width;
}

function rectBottom(rect: Rect): number {
  return rect.y + rect.height;
}

function rectFits(rect: Rect, host: Rect): boolean {
  return rect.x >= host.x
    && rect.y >= host.y
    && rectRight(rect) <= rectRight(host)
    && rectBottom(rect) <= rectBottom(host);
}

function intersects(left: Rect, right: Rect): boolean {
  return Math.max(left.x, right.x) < Math.min(rectRight(left), rectRight(right))
    && Math.max(left.y, right.y) < Math.min(rectBottom(left), rectBottom(right));
}

function parseHex(value: string): { r: number; g: number; b: number } | null {
  const match = String(value || '').trim().match(/^#([0-9a-f]{6})$/i);
  if (!match) return null;
  const [r, g, b] = match[1].match(/.{2}/g)?.map((channel) => Number.parseInt(channel, 16)) || [];
  return [r, g, b].every(Number.isFinite) ? { r, g, b } : null;
}

function sampleRgb(sample: RgbaSample): { r: number; g: number; b: number } | null {
  if (sample.status !== 'sampled') return null;
  const alpha = Math.max(0, Math.min(1, finite(sample.a, 1)));
  return {
    r: finite(sample.r) * alpha + 255 * (1 - alpha),
    g: finite(sample.g) * alpha + 255 * (1 - alpha),
    b: finite(sample.b) * alpha + 255 * (1 - alpha),
  };
}

function relativeLuminance(color: { r: number; g: number; b: number }): number {
  const [r, g, b] = [color.r, color.g, color.b].map((channel) => {
    const value = Math.max(0, Math.min(255, channel)) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return r * 0.2126 + g * 0.7152 + b * 0.0722;
}

function contrastRatio(foreground: { r: number; g: number; b: number }, background: { r: number; g: number; b: number }): number {
  const first = relativeLuminance(foreground);
  const second = relativeLuminance(background);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

function chooseTextColor(samples: RgbaSample[], candidates: string[]): { color: string; minimumContrast: number; known: boolean } {
  const backgrounds = samples.map(sampleRgb).filter((sample): sample is { r: number; g: number; b: number } => Boolean(sample));
  if (backgrounds.length !== samples.length || backgrounds.length === 0) {
    return { color: candidates[0] || '#1f2329', minimumContrast: 0, known: false };
  }
  let best = candidates[0] || '#1f2329';
  let bestMinimum = -Infinity;
  for (const candidate of candidates) {
    const foreground = parseHex(candidate);
    if (!foreground) continue;
    const minimum = Math.min(...backgrounds.map((background) => contrastRatio(foreground, background)));
    if (minimum > bestMinimum) {
      best = candidate;
      bestMinimum = minimum;
    }
  }
  return { color: best, minimumContrast: Math.max(0, bestMinimum), known: true };
}

function chooseOwnedRailTextColor(candidates: string[]): { color: string; backgroundColor: string; minimumContrast: number } {
  let best = {
    color: '#1f2329',
    backgroundColor: '#ffffff',
    minimumContrast: contrastRatio({ r: 31, g: 35, b: 41 }, { r: 255, g: 255, b: 255 }),
  };
  for (const backgroundCandidate of OWNED_RAIL_BACKGROUNDS) {
    const background = parseHex(backgroundCandidate);
    if (!background) continue;
    for (const candidate of candidates) {
      const foreground = parseHex(candidate);
      if (!foreground) continue;
      const contrast = contrastRatio(foreground, background);
      if (contrast > best.minimumContrast) {
        best = { color: candidate, backgroundColor: backgroundCandidate, minimumContrast: contrast };
      }
    }
  }
  return best;
}

function labelSize(label: HorizontalBarRenderedLabelInput['labels'][number], minimumFontSize: number): { width: number; height: number } {
  const fontSize = Math.max(minimumFontSize, finite(label.fontSize, minimumFontSize));
  return {
    width: Math.max(fontSize, finite(label.measuredWidth, fontSize)),
    height: Math.max(fontSize, finite(label.measuredHeight, fontSize)),
  };
}

function centeredY(mark: Rect, height: number): number {
  return mark.y + mark.height / 2 - height / 2;
}

function markValue(mark: HorizontalBarRenderedLabelInput['marks'][number]): number | null {
  const numeric = finite((mark as { value?: unknown }).value, Number.NaN);
  return Number.isFinite(numeric) ? numeric : null;
}

function isNegativeBar(mark: HorizontalBarRenderedLabelInput['marks'][number]): boolean {
  const value = markValue(mark);
  return value !== null && value < 0;
}

function outsideEndRect(barRect: Rect, size: { width: number; height: number }, negative: boolean): Rect {
  return {
    x: negative ? barRect.x - DEFAULT_DISTANCE - size.width : rectRight(barRect) + DEFAULT_DISTANCE,
    y: centeredY(barRect, size.height),
    width: size.width,
    height: size.height,
  };
}

function insideEndRect(barRect: Rect, size: { width: number; height: number }, negative: boolean): Rect {
  return {
    x: negative ? barRect.x + DEFAULT_DISTANCE : rectRight(barRect) - DEFAULT_DISTANCE - size.width,
    y: centeredY(barRect, size.height),
    width: size.width,
    height: size.height,
  };
}

function collidesWithAcceptedLabels(
  rect: Rect,
  items: HorizontalBarLabelDecision['items'],
): boolean {
  return items.some((item) => item.placement !== 'safe-rail' && intersects(rect, item.rect));
}

function emptyDecision(plotRect: Rect): HorizontalBarLabelDecision {
  return {
    items: [],
    rail: {
      visible: false,
      rect: normalizedRect(plotRect),
      scrollX: false,
      scrollY: false,
      contentWidth: 0,
      contentHeight: 0,
      backgroundColor: TRANSPARENT_RAIL_BACKGROUND,
    },
  };
}

export function resolveHorizontalBarRenderedLabels(
  input: HorizontalBarRenderedLabelInput,
): HorizontalBarLabelDecision {
  const plot = normalizedRect(input.plotRect);
  const minimumFontSize = Math.max(MINIMUM_CHART_FONT_SIZE, finite(input.minimumFontSize, MINIMUM_CHART_FONT_SIZE));
  const candidates = input.themeTextCandidates?.length ? input.themeTextCandidates : DEFAULT_TEXT_CANDIDATES;
  const marksByKey = new Map(input.marks.map((mark) => [`${mark.seriesId}:${mark.rawIndex}`, mark]));
  if (input.labels.length === 0 || input.marks.length === 0) return emptyDecision(plot);

  const maximumBarRight = Math.max(plot.x, ...input.marks.map((mark) => rectRight(normalizedRect(mark.barRect))));
  const railGap = Math.max(DEFAULT_DISTANCE, minimumFontSize * 0.35);
  const availableRailWidth = Math.max(0, rectRight(plot) - Math.min(rectRight(plot), maximumBarRight + railGap));
  const targetRailWidth = Math.max(minimumFontSize * 3.6, plot.width * 0.34);
  const railItems: Array<{
    label: HorizontalBarRenderedLabelInput['labels'][number];
    mark: HorizontalBarRenderedLabelInput['marks'][number];
    size: { width: number; height: number };
  }> = [];
  const labelCandidates = new Map<string, {
    label: HorizontalBarRenderedLabelInput['labels'][number];
    mark: HorizontalBarRenderedLabelInput['marks'][number];
    size: { width: number; height: number };
  }>();
  const items: HorizontalBarLabelDecision['items'] = [];

  for (const label of input.labels) {
    const key = `${label.seriesId}:${label.rawIndex}`;
    const mark = marksByKey.get(key);
    if (!mark) continue;
    const barRect = normalizedRect(mark.barRect);
    const size = labelSize(label, minimumFontSize);
    labelCandidates.set(key, { label, mark, size });
    const negative = isNegativeBar(mark);
    const outsideRect = outsideEndRect(barRect, size, negative);
    const outsideColor = chooseTextColor(input.surfaceHostSamples, candidates);
    if (
      rectFits(outsideRect, plot)
      && outsideColor.known
      && outsideColor.minimumContrast >= MINIMUM_CONTRAST
      && !input.marks.some((candidate) => intersects(outsideRect, normalizedRect(candidate.barRect)))
      && !collidesWithAcceptedLabels(outsideRect, items)
    ) {
      items.push({
        key,
        seriesId: label.seriesId,
        rawIndex: label.rawIndex,
        text: label.text,
        placement: 'outside-end',
        rect: outsideRect,
        color: outsideColor.color,
        minimumContrast: outsideColor.minimumContrast,
      });
      continue;
    }

    const insideRect = insideEndRect(barRect, size, negative);
    const insideColor = chooseTextColor(mark.barHostSamples, candidates);
    if (
      rectFits(insideRect, barRect)
      && insideColor.known
      && insideColor.minimumContrast >= MINIMUM_CONTRAST
      && !collidesWithAcceptedLabels(insideRect, items)
    ) {
      items.push({
        key,
        seriesId: label.seriesId,
        rawIndex: label.rawIndex,
        text: label.text,
        placement: 'inside-end',
        rect: insideRect,
        color: insideColor.color,
        minimumContrast: insideColor.minimumContrast,
      });
      continue;
    }

    railItems.push({ label, mark, size });
  }

  const resolveRailRect = (): Rect => {
    const maximumLabelWidth = Math.max(minimumFontSize, ...railItems.map((item) => item.size.width));
    const minimumReadableWidth = Math.min(plot.width, Math.max(44, minimumFontSize * 4));
    const readableContentWidth = Math.min(maximumLabelWidth, Math.max(targetRailWidth, plot.width * 0.5));
    const desiredRailWidth = Math.max(minimumReadableWidth, readableContentWidth);
    const railWidth = Math.min(
      plot.width,
      availableRailWidth >= minimumReadableWidth
        ? Math.min(availableRailWidth, desiredRailWidth)
        : desiredRailWidth,
    );
    return {
      x: rectRight(plot) - railWidth,
      y: plot.y,
      width: railWidth,
      height: plot.height,
    };
  };

  let railRect = resolveRailRect();
  if (railItems.length > 0) {
    let movedToRail = true;
    while (movedToRail) {
      movedToRail = false;
      for (let index = items.length - 1; index >= 0; index -= 1) {
        const item = items[index];
        if (!intersects(item.rect, railRect)) continue;
        const candidate = labelCandidates.get(item.key);
        if (!candidate) continue;
        railItems.push(candidate);
        items.splice(index, 1);
        movedToRail = true;
      }
      if (movedToRail) railRect = resolveRailRect();
    }
  }

  const railOverlaysMarks = railItems.length > 0
    && input.marks.some((mark) => intersects(railRect, normalizedRect(mark.barRect)));
  const measuredRailColor = chooseTextColor(input.surfaceHostSamples, candidates);
  const railColor = !railOverlaysMarks
    && measuredRailColor.known
    && measuredRailColor.minimumContrast >= MINIMUM_CONTRAST
    ? {
        color: measuredRailColor.color,
        backgroundColor: TRANSPARENT_RAIL_BACKGROUND,
        minimumContrast: measuredRailColor.minimumContrast,
      }
    : chooseOwnedRailTextColor(candidates);

  const inputOrder = new Map(input.labels.map((label, index) => [`${label.seriesId}:${label.rawIndex}`, index]));
  railItems.sort((left, right) => (
    (inputOrder.get(`${left.label.seriesId}:${left.label.rawIndex}`) ?? 0)
      - (inputOrder.get(`${right.label.seriesId}:${right.label.rawIndex}`) ?? 0)
  ));

  const railStep = Math.max(minimumFontSize * 2.2, ...railItems.map((item) => item.size.height + 2), minimumFontSize);
  railItems.forEach((item, index) => {
    const key = `${item.label.seriesId}:${item.label.rawIndex}`;
    items.push({
      key,
      seriesId: item.label.seriesId,
      rawIndex: item.label.rawIndex,
      text: item.label.text,
      placement: 'safe-rail',
      rect: {
        x: railRect.x,
        y: railRect.y + index * railStep,
        width: item.size.width,
        height: item.size.height,
      },
      color: railColor.color,
      minimumContrast: railColor.minimumContrast,
    });
  });

  const railContentWidth = Math.max(0, ...railItems.map((item) => item.size.width));
  const railContentHeight = railItems.length > 0
    ? railStep * Math.max(0, railItems.length - 1) + Math.max(...railItems.map((item) => item.size.height))
    : 0;
  return {
    items,
    rail: {
      visible: railItems.length > 0,
      rect: railRect,
      scrollX: railContentWidth > railRect.width + 0.5,
      scrollY: railContentHeight > railRect.height + 0.5,
      contentWidth: railContentWidth,
      contentHeight: railContentHeight,
      backgroundColor: railColor.backgroundColor,
    },
  };
}
