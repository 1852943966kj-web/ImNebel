import {
  resolveChartViewport,
  type ChartViewport,
  type ChartViewportGeometryStrategy,
  type ChartViewportInput,
  type ChartViewportMode,
  type ChartViewportTextMeasurements,
} from './chartViewport';
import { resolveCategoryValueLabelPacking } from './categoryNavigator';
import {
  CATEGORY_AXIS_MAX_CROSS_RATIO,
  resolveCategoryAxisLayout,
} from './categoryAxisLayout';
export { resolveCategoryAxisLayout } from './categoryAxisLayout';
import type { ChartRenderedMeasurement, Rect } from './chartRenderedMeasurement';
import {
  resolveHorizontalBarRenderedLabels,
  type HorizontalBarLabelDecision,
} from './horizontalBarLabelGeometry';
import { measureText as measureZrenderText } from 'zrender/lib/contain/text.js';
import { collectGraphemes } from 'unicode-segmenter/grapheme';
import {
  CHART_FONT_FAMILY,
  CHART_TYPOGRAPHY,
  resolveChartTypography,
  type ChartTypographyScale,
} from './chartTypography';
export { CHART_FONT_FAMILY } from './chartTypography';

export const MINIMUM_CHART_FONT_SIZE = CHART_TYPOGRAPHY.compact.minimumVisual;
const MINIMUM_CHART_DATA_LABEL_FONT_SIZE = MINIMUM_CHART_FONT_SIZE;
const MINIMUM_BAR_WIDTH = 4;

export type ChartAdaptiveMode = ChartViewportMode;
export type ChartGeometryStrategy = ChartViewportGeometryStrategy;

export type ResolveChartGeometryInput = {
  chartType: string;
  typography?: ChartTypographyScale;
  fontFamily?: string;
  measureText?: (text: string, fontSize: number, fontFamily: string) => number;
  logicalSize?: { width?: unknown; height?: unknown };
  categories?: readonly unknown[];
  totalSeriesCount?: number;
  barSeriesCount?: number;
  legendRequested?: boolean;
  longestValueLabelWidth?: number;
  categoryGapPercent?: unknown;
  seriesGapPercent?: unknown;
  widthMode?: 'auto' | 'fixed';
  fixedWidth?: unknown;
  viewportInput?: Partial<Omit<ChartViewportInput, 'chartType' | 'logicalSize' | 'renderScale' | 'seriesCount' | 'geometryStrategy'>>;
  rendered?: ChartRenderedMeasurement;
  session?: ChartGeometrySessionState;
  themeTextCandidates?: string[];
};

export type ChartGeometrySessionState = {
  generation: string;
  railRemeasureCount: number;
};

export type BarGroupGeometry = {
  categoryGap: number;
  seriesGap: number;
  groupSpan: number;
  availableGroupSpan: number;
  barWidth: number;
  barMaxWidth: number;
  minimumWidthFeasible: boolean;
  categoryGapPercent: number;
  seriesGapPercent: number;
  minimumSlotSpan: number;
};

export type ChartGeometry = {
  normalizedInput: {
    chartType: string;
    fontFamily: string;
    logicalSize: { width: number; height: number };
    categories: string[];
    sourceCategoryCount: number;
    totalSeriesCount: number;
    barSeriesCount: number;
    axisFontSize: number;
    dataLabelFontSize: number;
    titleFontSize: number;
    typography: ChartTypographyScale;
    legendRequested: boolean;
    longestValueLabelWidth: number;
    categoryGapPercent: number;
    seriesGapPercent: number;
    widthMode: 'auto' | 'fixed';
    fixedWidth?: number;
  };
  strategy: ChartGeometryStrategy;
  viewport: ChartViewport;
  navigator: ChartViewport['navigator'];
  legend: ChartGeometryStrategy['legend'];
  bar: BarGroupGeometry;
  signature: string;
  phase: 'initial' | 'final';
  plot: Rect;
  labels: HorizontalBarLabelDecision;
  requiresRemeasure: boolean;
  session: ChartGeometrySessionState;
};

const MAX_LOGICAL_SIZE = 100_000;
const MAX_SERIES_COUNT = 1_000;
const MAX_CATEGORY_COUNT = 50_000;
const MINIMUM_VISUAL_LEGEND_WIDTH = 260;
const COMPACT_VISUAL_LEGEND_BAND = 20;
const REGULAR_VISUAL_LEGEND_BAND = 24;
const HORIZONTAL_NAVIGATOR_VISUAL_BAND = 20;

function finite(value: unknown, fallback: number): number {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function finitePositive(value: unknown, fallback: number): number {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : fallback;
}

function nonNegativeInteger(value: unknown, fallback = 0): number {
  return Math.max(0, Math.trunc(finite(value, fallback)));
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function normalizedPercent(value: unknown, maximum: number, fallback: number): number {
  const numeric = Number.parseFloat(String(value ?? ''));
  return Number.isFinite(numeric) ? clamp(numeric, 0, maximum) : fallback;
}

function measureChartText(
  value: unknown,
  fontSize = MINIMUM_CHART_FONT_SIZE,
  fontFamily = CHART_FONT_FAMILY,
): number {
  return measureZrenderText(String(value ?? ''), `${fontSize}px ${fontFamily}`).width;
}

function percentile(values: number[], fraction: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * fraction))];
}

function resolveMode(width: number, height: number): ChartAdaptiveMode {
  if ((width <= 100 && height <= 100) || width < 96 || height < 64) return 'micro';
  if (width < 280 || height < 150) return 'compact';
  return 'regular';
}

function minimumBarGroupSlotSpan(input: NormalizedChartGeometryInput): number {
  const barSeriesCount = Math.max(1, input.barSeriesCount);
  const gapRatio = input.seriesGapPercent / 100;
  const occupiedRatio = Math.max(0.01, 1 - input.categoryGapPercent / 100);
  return (
    MINIMUM_BAR_WIDTH * barSeriesCount
    + MINIMUM_BAR_WIDTH * gapRatio * Math.max(0, barSeriesCount - 1)
  ) / occupiedRatio;
}

function minimumWrappedColumnCategorySpan(
  input: NormalizedChartGeometryInput,
  categoryMetrics: CategoryMetrics,
  visualAxisFontSize: number,
): number {
  const padding = Math.max(6, visualAxisFontSize * 0.55);
  const readableFloor = visualAxisFontSize * 2.2;
  const textBasis = Math.min(
    visualAxisFontSize * 8,
    categoryMetrics.percentile80,
  );
  const twoLineReadableSpan = textBasis / 2 + padding;
  const textSlotSpan = clamp(
    Math.ceil(Math.max(readableFloor, twoLineReadableSpan)),
    Math.ceil(readableFloor),
    input.totalSeriesCount > 1 ? 96 : 84,
  );
  return Math.max(textSlotSpan, minimumBarGroupSlotSpan(input));
}

type NormalizedChartGeometryInput = ChartGeometry['normalizedInput'];

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (!value || typeof value !== 'object') return JSON.stringify(value);
  return `{${Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => typeof item !== 'function')
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`)
    .join(',')}}`;
}

export type CategoryMetrics = {
  widths: number[];
  cappedWidths: number[];
  longestWidth: number;
  percentile80: number;
};

export function measureCategoryMetrics(
  categories: readonly unknown[],
  fontSize: number,
  measureText: (category: string, fontSize: number, fontFamily: string) => number = measureChartText,
  fontFamily = CHART_FONT_FAMILY,
): CategoryMetrics {
  const labels = categories.map((value) => String(value ?? ''));
  const widths = labels.map((label) => (
    measureForcedLineWidth(label, fontSize, measureText, fontFamily)
  ));
  const cappedWidths = labels.map((label, index) => {
    const longestForcedLineLength = Math.max(
      0,
      ...splitForcedLines(label).map((line) => splitGraphemes(line).length),
    );
    return longestForcedLineLength <= 32
      ? widths[index]
      : Math.min(widths[index], fontSize * 8);
  });
  return {
    widths,
    cappedWidths,
    longestWidth: Math.max(fontSize, ...widths),
    percentile80: percentile(cappedWidths, 0.8),
  };
}

type TextMeasure = (text: string, fontSize: number, fontFamily: string) => number;

const MAX_CACHED_TEXT_MEASUREMENTS = 4096;
const textMeasurementCaches = new WeakMap<TextMeasure, Map<string, number>>();
type GraphemeSegmenter = {
  segment: (text: string) => Iterable<{ segment: string }>;
};
const SegmenterConstructor = typeof Intl === 'undefined'
  ? undefined
  : (Intl as unknown as {
      Segmenter?: new (
        locales?: unknown,
        options?: { granularity: 'grapheme' },
      ) => GraphemeSegmenter;
    }).Segmenter;
const graphemeSegmenter = SegmenterConstructor
  ? new SegmenterConstructor(undefined, { granularity: 'grapheme' })
  : null;

function splitForcedLines(text: string): string[] {
  return text.split(/\r\n|\r|\n/);
}

function splitGraphemes(text: string): string[] {
  if (!text) return [];
  return graphemeSegmenter
    ? [...graphemeSegmenter.segment(text)].map((part) => part.segment)
    : collectGraphemes(text);
}

function cachedTextWidth(
  text: string,
  fontSize: number,
  measureText: TextMeasure,
  fontFamily: string,
): number {
  if (!text) return 0;
  let cache = textMeasurementCaches.get(measureText);
  if (!cache) {
    cache = new Map<string, number>();
    textMeasurementCaches.set(measureText, cache);
  }
  const key = `${fontSize}\u0000${fontFamily}\u0000${text}`;
  const cached = cache.get(key);
  if (cached !== undefined) {
    cache.delete(key);
    cache.set(key, cached);
    return cached;
  }
  const width = Math.max(0, finite(measureText(text, fontSize, fontFamily), 0));
  if (cache.size >= MAX_CACHED_TEXT_MEASUREMENTS) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) cache.delete(oldestKey);
  }
  cache.set(key, width);
  return width;
}

function measureForcedLineWidth(
  text: string,
  fontSize: number,
  measureText: TextMeasure,
  fontFamily: string,
): number {
  return Math.max(
    0,
    ...splitForcedLines(text).map((line) => (
      cachedTextWidth(line, fontSize, measureText, fontFamily)
    )),
  );
}

function measureViewportText(
  labels: string[] | undefined,
  fontSize: number,
  measureText: TextMeasure,
  fontFamily: string,
  sampleGroupCount = 1,
  knownLabelWidths?: readonly number[],
): ChartViewportTextMeasurements {
  const normalizedLabels = (labels || []).map((label) => String(label || ''));
  const groupCount = Math.max(
    1,
    Math.min(normalizedLabels.length || 1, Math.trunc(sampleGroupCount) || 1),
  );
  const groupSize = Math.max(1, Math.ceil(normalizedLabels.length / groupCount));
  const groupedLabels = Array.from({ length: groupCount }, () => new Map<string, number>());
  normalizedLabels.forEach((label, labelIndex) => {
    const groupIndex = Math.min(groupCount - 1, Math.floor(labelIndex / groupSize));
    const knownWidth = knownLabelWidths?.[labelIndex];
    groupedLabels[groupIndex].set(
      label,
      Math.max(
        groupedLabels[groupIndex].get(label) || 0,
        Number.isFinite(knownWidth) ? Math.max(0, Number(knownWidth)) : 0,
      ),
    );
  });
  const samples = Array.from({ length: groupCount }, () => ({
    lineGraphemeWidths: [] as number[][],
  }));
  let maximumLabelWidth = 0;
  groupedLabels.forEach((uniqueLabels, groupIndex) => {
    const envelope = samples[groupIndex].lineGraphemeWidths;
    uniqueLabels.forEach((knownWidth, label) => {
      const forcedLines = splitForcedLines(label);
      forcedLines.forEach((line, lineIndex) => {
        const graphemeWidths = splitGraphemes(line).map((grapheme) => (
          cachedTextWidth(grapheme, fontSize, measureText, fontFamily)
        ));
        const envelopeLine = envelope[lineIndex] || [];
        graphemeWidths.forEach((width, graphemeIndex) => {
          envelopeLine[graphemeIndex] = Math.max(envelopeLine[graphemeIndex] || 0, width);
        });
        envelope[lineIndex] = envelopeLine;
        maximumLabelWidth = Math.max(
          maximumLabelWidth,
          knownWidth > 0
            ? knownWidth
            : cachedTextWidth(line, fontSize, measureText, fontFamily),
        );
      });
    });
  });
  samples.forEach((sample) => {
    if (sample.lineGraphemeWidths.length === 0) sample.lineGraphemeWidths.push([]);
  });
  return {
    fontSize,
    maximumLabelWidth,
    measuredLabelCount: normalizedLabels.length,
    samples,
  };
}

function emptyLabelDecision(plotRect: Rect): HorizontalBarLabelDecision {
  return {
    items: [],
    rail: {
      visible: false,
      rect: plotRect,
      scrollX: false,
      scrollY: false,
      contentWidth: 0,
      contentHeight: 0,
      backgroundColor: 'transparent',
    },
  };
}

function plotRectFromViewport(viewport: ChartViewport): Rect {
  return {
    x: viewport.safePlot.left,
    y: viewport.safePlot.top,
    width: viewport.safePlot.width,
    height: viewport.safePlot.height,
  };
}

function normalizeInput(input: ResolveChartGeometryInput): NormalizedChartGeometryInput {
  const rawCategories = Array.isArray(input.categories)
    ? input.categories.map((category) => String(category ?? ''))
    : [];
  const categories = rawCategories.slice(0, MAX_CATEGORY_COUNT);
  const rawFixedWidth = Number(input.fixedWidth);
  const fixedWidth = Number.isFinite(rawFixedWidth) ? clamp(rawFixedWidth, 8, 96) : undefined;
  const widthMode = input.widthMode === 'fixed' && fixedWidth !== undefined ? 'fixed' : 'auto';
  const logicalSize = {
    width: Math.min(MAX_LOGICAL_SIZE, finitePositive(input.logicalSize?.width, 360)),
    height: Math.min(MAX_LOGICAL_SIZE, finitePositive(input.logicalSize?.height, 240)),
  };
  const typography = input.typography
    ? { ...input.typography }
    : resolveChartTypography(logicalSize);
  return {
    chartType: String(input.chartType || 'bar'),
    fontFamily: CHART_FONT_FAMILY,
    logicalSize,
    categories,
    sourceCategoryCount: categories.length,
    totalSeriesCount: Math.min(MAX_SERIES_COUNT, Math.max(1, nonNegativeInteger(input.totalSeriesCount, 1))),
    barSeriesCount: Math.min(MAX_SERIES_COUNT, nonNegativeInteger(input.barSeriesCount, 0)),
    axisFontSize: typography.axis,
    dataLabelFontSize: typography.dataLabel,
    titleFontSize: typography.title,
    typography,
    legendRequested: input.legendRequested === true,
    longestValueLabelWidth: Math.max(0, finite(input.longestValueLabelWidth, 0)),
    categoryGapPercent: normalizedPercent(input.categoryGapPercent, 80, 20),
    seriesGapPercent: normalizedPercent(input.seriesGapPercent, 100, 30),
    widthMode,
    ...(widthMode === 'fixed' ? { fixedWidth } : {}),
  };
}

function defaultViewportInput(
  input: NormalizedChartGeometryInput,
  categoryMetrics: CategoryMetrics,
): Omit<ChartViewportInput, 'geometryStrategy'> {
  const categoryAxis = input.chartType === 'horizontalBar' ? 'y' : 'x';
  const categories = input.categories;
  return {
    chartType: input.chartType,
    seriesCount: input.totalSeriesCount,
    logicalSize: input.logicalSize,
    renderScale: 1,
    title: { visible: false, height: 0 },
    legend: { visible: true, position: 'bottom', height: 24 },
    axes: {
      x: { visible: true, type: categoryAxis === 'x' ? 'category' : 'value', labels: categoryAxis === 'x' ? categories : ['0'], fontSize: input.axisFontSize },
      yLeft: { visible: true, type: categoryAxis === 'y' ? 'category' : 'value', labels: categoryAxis === 'y' ? categories : ['0'], fontSize: input.axisFontSize },
    },
    dataLabels: { visible: false, placement: 'above', labels: [], fontSize: input.dataLabelFontSize, laneCount: 1 },
    categoryNavigation: {
      categoryCount: categories.length,
      seriesCount: input.totalSeriesCount,
      longestCategoryWidth: categoryMetrics.longestWidth,
      longestValueLabelWidth: input.longestValueLabelWidth,
      labelHeight: Math.max(MINIMUM_CHART_FONT_SIZE, input.axisFontSize),
    },
  };
}

function resolveStrategy(
  input: NormalizedChartGeometryInput,
  categoryMetrics: CategoryMetrics,
  plotSize?: { width: number; height: number; categoryAxisCrossSpan?: number },
  explicitRightLabels = false,
  hasDualValueAxes = false,
  dataLabelsVisible = false,
): ChartGeometryStrategy {
  const width = Math.max(0, finite(plotSize?.width, input.logicalSize.width));
  const height = Math.max(0, finite(plotSize?.height, input.logicalSize.height));
  const canvasWidth = input.logicalSize.width;
  const canvasHeight = input.logicalSize.height;
  const mode = resolveMode(width, height);
  const categoryAxis = input.chartType === 'horizontalBar' ? 'y' : 'x';
  const totalSeriesCount = input.totalSeriesCount;
  const barSeriesCount = input.barSeriesCount;
  const visualAxisFontSize = input.axisFontSize;
  const visualDataLabelFontSize = input.dataLabelFontSize;
  const visualValueLabelWidth = input.longestValueLabelWidth;
  const visualLegendBand = canvasHeight < 190
    ? COMPACT_VISUAL_LEGEND_BAND
    : REGULAR_VISUAL_LEGEND_BAND;
  const measuredLabelScale = dataLabelsVisible
    && categoryAxis === 'x'
    && visualValueLabelWidth > width * 0.96
    ? Math.max(
        MINIMUM_CHART_DATA_LABEL_FONT_SIZE / Math.max(1, visualDataLabelFontSize),
        (width * 0.96) / visualValueLabelWidth,
      )
    : 1;
  const adaptiveVisualDataLabelFontSize = visualDataLabelFontSize * Math.min(1, measuredLabelScale);
  const minimumMarkSpan = minimumBarGroupSlotSpan(input);
  const requestedCategoryAxisCrossSpan = Number(plotSize?.categoryAxisCrossSpan);
  const availableCategoryAxisCrossSpan = Number.isFinite(requestedCategoryAxisCrossSpan)
    && requestedCategoryAxisCrossSpan > 0
    ? requestedCategoryAxisCrossSpan
    : canvasHeight * CATEGORY_AXIS_MAX_CROSS_RATIO;
  const categoryLabel = categoryAxis === 'x'
      ? resolveCategoryAxisLayout({
        plotLength: width,
        categoryCount: input.sourceCategoryCount,
        fontSize: visualAxisFontSize,
        measuredWidths: categoryMetrics.widths,
        minimumMarkSpan,
        availableCrossSpan: Math.max(
          visualAxisFontSize * 2.36,
          availableCategoryAxisCrossSpan,
        ),
      })
    : {
        rotation: 0 as const,
        maxLines: 2 as const,
        overflow: 'breakAll' as const,
        minimumSlotSpan: Math.max(
          minimumMarkSpan,
          visualAxisFontSize * 1.25,
          explicitRightLabels ? visualDataLabelFontSize * 1.2 : 0,
        ),
        visibleCount: input.sourceCategoryCount,
        navigatorRequired: false,
      };
  const labelPacking = resolveCategoryValueLabelPacking({
    plotWidth: width,
    plotHeight: height,
    labelWidth: visualValueLabelWidth * Math.min(1, measuredLabelScale),
    labelHeight: adaptiveVisualDataLabelFontSize,
    seriesCount: totalSeriesCount,
    visible: dataLabelsVisible && categoryAxis === 'x',
  });
  const minimumCategorySpan = Math.max(
    categoryLabel.minimumSlotSpan,
    labelPacking.minimumSlotSpan,
  );
  const likelyNeedsHorizontalNavigator = categoryAxis === 'x'
    && input.sourceCategoryCount * Math.max(1, minimumCategorySpan) > Math.max(1, canvasWidth);
  const horizontalNavigatorBand = likelyNeedsHorizontalNavigator
    ? HORIZONTAL_NAVIGATOR_VISUAL_BAND + (mode === 'regular' ? 8 : 7)
    : 0;
  const xAxisMinimumBand = categoryAxis === 'x'
    ? Math.max(
        visualAxisFontSize * 1.18 + (mode === 'regular' ? 5 : 4),
        MINIMUM_CHART_FONT_SIZE + 4,
      )
    : 0;
  const edgeBudget = Math.max(2, Math.min(mode === 'regular' ? 8 : 4, canvasWidth * 0.1, canvasHeight * 0.1));
  const minimumPlotHeightWithLegend = Math.max(
    64,
    visualAxisFontSize * 4.2,
    visualDataLabelFontSize * 3.6,
  );
  const compactLegendFitsHeight = canvasHeight
    >= edgeBudget
      + visualLegendBand
      + xAxisMinimumBand
      + horizontalNavigatorBand
      + minimumPlotHeightWithLegend;
  const visualLegendFits = categoryAxis !== 'x'
    || (
      canvasWidth >= MINIMUM_VISUAL_LEGEND_WIDTH
      && compactLegendFitsHeight
    );
  const legendVisible = input.legendRequested && totalSeriesCount > 1 && visualLegendFits;
  const compactDualAxisBudget = categoryAxis === 'x'
    && input.chartType === 'combo'
    && hasDualValueAxes
    && totalSeriesCount > 1
    && input.sourceCategoryCount <= 6
    && input.logicalSize.width <= 640
    && input.logicalSize.height <= 240;
  const reserveOutsideValueAxisLabels = mode !== 'micro' && !compactDualAxisBudget;
  return {
    mode,
    text: {
      axisFontSize: input.axisFontSize,
      labelFontSize: adaptiveVisualDataLabelFontSize,
      titleFontSize: input.titleFontSize,
      minimumVisualFontSize: input.typography.minimumVisual,
    },
    axis: {
      valueSplitNumber: mode === 'regular' ? 5 : mode === 'compact' ? 3 : 2,
      showNames: mode === 'regular' && reserveOutsideValueAxisLabels,
      reserveOutsideLabels: reserveOutsideValueAxisLabels,
      categoryLabel: {
        rotation: categoryLabel.rotation,
        maxLines: categoryLabel.maxLines,
        overflow: categoryLabel.overflow,
      },
    },
    legend: { visible: legendVisible, position: legendVisible ? 'bottom' : 'none', mode: legendVisible ? 'scroll' : 'plain' },
    bar: { autoWidth: true, targetOccupancy: mode === 'regular' ? 0.68 : mode === 'compact' ? 0.78 : 0.82, minimumWidth: MINIMUM_BAR_WIDTH },
    navigator: { categoryAxis, orientation: categoryAxis === 'x' ? 'horizontal' : 'vertical', minimumCategorySpan },
    minimumVisibleCategories: canvasWidth >= 200 && canvasHeight >= 150 && input.sourceCategoryCount >= 2 ? 2 : 1,
    preserveAllSeries: true,
  };
}

export function resolveBarGroupGeometry(input: {
  categorySlotSpan: unknown;
  barSeriesCount: unknown;
  categoryGapPercent?: unknown;
  seriesGapPercent?: unknown;
  widthMode?: unknown;
  fixedWidth?: unknown;
  minimumWidth?: unknown;
  minimumSlotSpan?: unknown;
}): BarGroupGeometry {
  const categorySlotSpan = Math.max(0, finite(input.categorySlotSpan, 0));
  const barSeriesCount = Math.max(1, nonNegativeInteger(input.barSeriesCount, 1));
  const categoryGapPercent = normalizedPercent(input.categoryGapPercent, 80, 20);
  const requestedSeriesGapPercent = normalizedPercent(input.seriesGapPercent, 100, 30);
  const seriesGapPercent = barSeriesCount === 1 ? 0 : requestedSeriesGapPercent;
  const categoryGap = categorySlotSpan * (categoryGapPercent / 100);
  const availableGroupSpan = Math.max(0, categorySlotSpan - categoryGap);
  const gapRatio = seriesGapPercent / 100;
  const automaticBarWidth = availableGroupSpan / (barSeriesCount + (barSeriesCount - 1) * gapRatio);
  const rawFixedWidth = Number(input.fixedWidth);
  const fixedWidth = Number.isFinite(rawFixedWidth) ? clamp(rawFixedWidth, 8, 96) : undefined;
  const minimumWidth = clamp(finite(input.minimumWidth, 4), 0, 96);
  const minimumWidthFeasible = automaticBarWidth >= minimumWidth;
  const barWidth = input.widthMode === 'fixed' && fixedWidth !== undefined
    ? Math.min(fixedWidth, automaticBarWidth)
    : automaticBarWidth;
  const seriesGap = barSeriesCount === 1 ? 0 : barWidth * gapRatio;
  const groupSpan = barWidth * barSeriesCount + seriesGap * (barSeriesCount - 1);
  return {
    categoryGap,
    seriesGap,
    groupSpan,
    availableGroupSpan,
    barWidth,
    barMaxWidth: barWidth,
    minimumWidthFeasible,
    categoryGapPercent,
    seriesGapPercent,
    minimumSlotSpan: Math.max(0, finite(input.minimumSlotSpan, categorySlotSpan)),
  };
}

export function resolveChartGeometry(input: ResolveChartGeometryInput): ChartGeometry {
  const normalizedInput = normalizeInput(input);
  const viewportInput = input.viewportInput || {};
  const explicitRightLabels = viewportInput.dataLabels?.placement === 'right';
  const hasDualValueAxes = Boolean(
    viewportInput.axes?.yRight?.visible
      && viewportInput.axes.yRight.type === 'value',
  );
  const visualAxisFontSize = normalizedInput.axisFontSize;
  const visualDataLabelFontSize = normalizedInput.dataLabelFontSize;
  const categoryMetrics = measureCategoryMetrics(
    normalizedInput.categories,
    visualAxisFontSize,
    input.measureText ?? measureChartText,
    normalizedInput.fontFamily,
  );
  const dataLabelsVisible = viewportInput.dataLabels?.visible === true;
  let strategy = resolveStrategy(
    normalizedInput,
    categoryMetrics,
    undefined,
    explicitRightLabels,
    hasDualValueAxes,
    dataLabelsVisible,
  );
  const defaults = defaultViewportInput(normalizedInput, categoryMetrics);
  const categoryNavigation = viewportInput.categoryNavigation || defaults.categoryNavigation;
  const spatialInput: ChartViewportInput = {
    ...defaults,
    ...viewportInput,
    chartType: normalizedInput.chartType,
    seriesCount: normalizedInput.totalSeriesCount,
    logicalSize: normalizedInput.logicalSize,
    renderScale: 1,
    legend: {
      ...defaults.legend,
      ...viewportInput.legend,
      visible: strategy.legend.visible,
      position: strategy.legend.position,
    },
    axes: {
      ...defaults.axes,
      ...viewportInput.axes,
      x: { ...defaults.axes.x, ...viewportInput.axes?.x, fontSize: strategy.text.axisFontSize },
      yLeft: { ...defaults.axes.yLeft, ...viewportInput.axes?.yLeft, fontSize: strategy.text.axisFontSize },
      ...(viewportInput.axes?.yRight
        ? { yRight: { ...viewportInput.axes.yRight, fontSize: strategy.text.axisFontSize } }
        : {}),
    },
    dataLabels: {
      ...defaults.dataLabels,
      ...viewportInput.dataLabels,
      fontSize: strategy.text.labelFontSize,
      minimumFontSize: Math.max(
        normalizedInput.typography.minimumVisual,
        Math.min(
          strategy.text.labelFontSize,
          finitePositive(viewportInput.dataLabels?.minimumFontSize, strategy.text.labelFontSize),
        ),
      ),
    },
    categoryNavigation: {
      categoryCount: normalizedInput.sourceCategoryCount,
      seriesCount: Math.max(1, nonNegativeInteger(categoryNavigation?.seriesCount, normalizedInput.totalSeriesCount)),
      longestCategoryWidth: Math.max(0, finite(categoryNavigation?.longestCategoryWidth, categoryMetrics.longestWidth)),
      longestValueLabelWidth: Math.max(
        0,
        finite(
          categoryNavigation?.longestValueLabelWidth,
          normalizedInput.longestValueLabelWidth,
        ),
      ),
      labelHeight: Math.max(0, finite(categoryNavigation?.labelHeight, visualAxisFontSize)),
      maximumVisibleCount: Number.isFinite(Number(categoryNavigation?.maximumVisibleCount))
        ? Math.max(1, nonNegativeInteger(categoryNavigation?.maximumVisibleCount, 1))
        : undefined,
    },
    geometryStrategy: strategy,
  };
  const measureText = input.measureText ?? measureChartText;
  if (spatialInput.axes.x.visible) {
    spatialInput.axes.x.measurements = measureViewportText(
      spatialInput.axes.x.labels,
      visualAxisFontSize,
      measureText,
      normalizedInput.fontFamily,
      1,
      !explicitRightLabels && spatialInput.axes.x.type === 'category'
        ? categoryMetrics.widths
        : undefined,
    );
  }
  if (spatialInput.axes.yLeft.visible) {
    spatialInput.axes.yLeft.measurements = measureViewportText(
      spatialInput.axes.yLeft.labels,
      visualAxisFontSize,
      measureText,
      normalizedInput.fontFamily,
      1,
      explicitRightLabels && spatialInput.axes.yLeft.type === 'category'
        ? categoryMetrics.widths
        : undefined,
    );
  }
  if (spatialInput.axes.yRight?.visible) {
    spatialInput.axes.yRight.measurements = measureViewportText(
      spatialInput.axes.yRight.labels,
      visualAxisFontSize,
      measureText,
      normalizedInput.fontFamily,
    );
  }
  if (spatialInput.dataLabels.visible && spatialInput.dataLabels.placement === 'right') {
    spatialInput.dataLabels.measurements = measureViewportText(
      spatialInput.dataLabels.labels,
      visualDataLabelFontSize,
      measureText,
      normalizedInput.fontFamily,
      spatialInput.dataLabels.laneCount,
    );
  }
  let viewport = resolveChartViewport(spatialInput);
  let legendLockedHidden = !strategy.legend.visible;
  for (let pass = 0; pass < 2; pass += 1) {
    const categoryAxisCrossSpan = normalizedInput.chartType === 'horizontalBar'
      ? undefined
      : viewport.axes.x.crossSpanBudget;
    const measuredStrategy = resolveStrategy(
      normalizedInput,
      categoryMetrics,
      {
        width: viewport.safePlot.width,
        height: viewport.safePlot.height,
        categoryAxisCrossSpan,
      },
      explicitRightLabels,
      hasDualValueAxes,
      dataLabelsVisible,
    );
    legendLockedHidden ||= !measuredStrategy.legend.visible;
    strategy = {
      ...strategy,
      text: {
        ...strategy.text,
        labelFontSize: measuredStrategy.text.labelFontSize,
      },
      axis: {
        ...strategy.axis,
        categoryLabel: measuredStrategy.axis.categoryLabel,
      },
      legend: legendLockedHidden
        ? { visible: false, position: 'none', mode: 'plain' }
        : measuredStrategy.legend,
      navigator: {
        ...strategy.navigator,
        minimumCategorySpan: measuredStrategy.navigator.minimumCategorySpan,
      },
    };
    viewport = resolveChartViewport({
      ...spatialInput,
      legend: { ...spatialInput.legend, visible: strategy.legend.visible, position: strategy.legend.position },
      geometryStrategy: strategy,
    });
  }
  const visibleCategoryCount = Math.max(1, viewport.navigator.visibleCount || normalizedInput.sourceCategoryCount);
  const categorySlotSpan = (normalizedInput.chartType === 'horizontalBar' ? viewport.safePlot.height : viewport.safePlot.width)
    / visibleCategoryCount;
  const plot = input.rendered?.plotRect ? input.rendered.plotRect : plotRectFromViewport(viewport);
  const labels = input.rendered && normalizedInput.chartType === 'horizontalBar'
    ? resolveHorizontalBarRenderedLabels({
        plotRect: input.rendered.plotRect,
        marks: input.rendered.marks,
        labels: input.rendered.labels,
        surfaceHostSamples: input.rendered.surfaceHostSamples,
        themeTextCandidates: input.themeTextCandidates,
        minimumFontSize: MINIMUM_CHART_FONT_SIZE,
      })
    : emptyLabelDecision(plot);
  const phase = input.rendered ? 'final' : 'initial';
  const generation = input.rendered?.generation || input.session?.generation || 'initial';
  const railRemeasureCount = phase === 'final' && labels.rail.visible
    ? Math.min(
        1,
        input.session?.generation === generation
          ? Math.max(0, nonNegativeInteger(input.session.railRemeasureCount, 0))
          : 1,
      )
    : 0;
  const session: ChartGeometrySessionState = { generation, railRemeasureCount };
  const signature = stableJson({
    normalizedInput,
    phase,
    plot,
    rendered: input.rendered
      ? {
          visibleWindow: input.rendered.visibleWindow,
          marks: input.rendered.marks,
          labels: input.rendered.labels,
          surfaceHostSamples: input.rendered.surfaceHostSamples,
        }
      : null,
    labels,
  });
  return {
    normalizedInput,
    strategy,
    viewport,
    navigator: viewport.navigator,
    legend: strategy.legend,
    bar: resolveBarGroupGeometry({
      categorySlotSpan,
      barSeriesCount: normalizedInput.barSeriesCount,
      categoryGapPercent: normalizedInput.categoryGapPercent,
      seriesGapPercent: normalizedInput.seriesGapPercent,
      widthMode: normalizedInput.widthMode,
      fixedWidth: normalizedInput.fixedWidth,
      minimumWidth: strategy.bar.minimumWidth,
      minimumSlotSpan: strategy.navigator.minimumCategorySpan,
    }),
    signature,
    phase,
    plot,
    labels,
    requiresRemeasure: phase === 'initial' && normalizedInput.chartType === 'horizontalBar',
    session,
  };
}
