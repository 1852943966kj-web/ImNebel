import {
  resolveChartViewport,
  type ChartViewport,
  type ChartViewportGeometryStrategy,
  type ChartViewportInput,
  type ChartViewportMode,
  type ChartViewportTextMeasurements,
} from './chartViewport';
import { measureText as measureZrenderText } from 'zrender/lib/contain/text.js';

export const CHART_FONT_FAMILY = 'SimSun, "宋体", STSong, serif';
export const MINIMUM_CHART_FONT_SIZE = 11;

export type ChartAdaptiveMode = ChartViewportMode;
export type ChartGeometryStrategy = ChartViewportGeometryStrategy;

export type ResolveChartGeometryInput = {
  chartType: string;
  fontFamily?: string;
  measureText?: (text: string, fontSize: number, fontFamily: string) => number;
  logicalSize?: { width?: unknown; height?: unknown };
  renderScale?: number;
  categories?: readonly unknown[];
  totalSeriesCount?: number;
  barSeriesCount?: number;
  axisFontSize?: unknown;
  dataLabelFontSize?: unknown;
  titleFontSize?: unknown;
  legendRequested?: boolean;
  longestValueLabelWidth?: number;
  categoryGapPercent?: unknown;
  seriesGapPercent?: unknown;
  widthMode?: 'auto' | 'fixed';
  fixedWidth?: unknown;
  viewportInput?: Partial<Omit<ChartViewportInput, 'chartType' | 'logicalSize' | 'renderScale' | 'seriesCount' | 'geometryStrategy'>>;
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
    renderScale: number;
    categories: string[];
    sourceCategoryCount: number;
    totalSeriesCount: number;
    barSeriesCount: number;
    axisFontSize: number;
    dataLabelFontSize: number;
    titleFontSize: number;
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
};

const MAX_LOGICAL_SIZE = 100_000;
const MAX_SERIES_COUNT = 1_000;
const MAX_CATEGORY_COUNT = 50_000;

function finite(value: unknown, fallback: number): number {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function finitePositive(value: unknown, fallback: number): number {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : fallback;
}

function normalizedLogicalFontSize(value: unknown, scale: number, fallback: number): number {
  return Math.max(finitePositive(value, fallback), MINIMUM_CHART_FONT_SIZE / scale);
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
  if (width < 96 || height < 64) return 'micro';
  if (width < 280 || height < 150) return 'compact';
  return 'regular';
}

type NormalizedChartGeometryInput = ChartGeometry['normalizedInput'];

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
  const widths = categories.map((value) => (
    Math.max(0, finite(measureText(String(value ?? ''), fontSize, fontFamily), 0))
  ));
  const cappedWidths = widths.map((width) => Math.min(width, fontSize * 8));
  return {
    widths,
    cappedWidths,
    longestWidth: Math.max(fontSize, ...widths),
    percentile80: percentile(cappedWidths, 0.8),
  };
}

function measureViewportText(
  labels: string[] | undefined,
  fontSize: number,
  measureText: (text: string, fontSize: number, fontFamily: string) => number,
  fontFamily: string,
): ChartViewportTextMeasurements {
  const normalizedLabels = (labels || []).map((label) => String(label || ''));
  return {
    fontSize,
    labelWidths: normalizedLabels.map((label) => (
      Math.max(0, finite(measureText(label, fontSize, fontFamily), 0))
    )),
    characterWidths: normalizedLabels.map((label) => (
      [...label].map((character) => (
        Math.max(0, finite(measureText(character, fontSize, fontFamily), 0))
      ))
    )),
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
  return {
    chartType: String(input.chartType || 'bar'),
    fontFamily: String(input.fontFamily || CHART_FONT_FAMILY),
    logicalSize: {
      width: Math.min(MAX_LOGICAL_SIZE, finitePositive(input.logicalSize?.width, 360)),
      height: Math.min(MAX_LOGICAL_SIZE, finitePositive(input.logicalSize?.height, 240)),
    },
    renderScale: clamp(finite(input.renderScale, 1), 0.05, 4),
    categories,
    sourceCategoryCount: categories.length,
    totalSeriesCount: Math.min(MAX_SERIES_COUNT, Math.max(1, nonNegativeInteger(input.totalSeriesCount, 1))),
    barSeriesCount: Math.min(MAX_SERIES_COUNT, nonNegativeInteger(input.barSeriesCount, 0)),
    axisFontSize: normalizedLogicalFontSize(input.axisFontSize, clamp(finite(input.renderScale, 1), 0.05, 4), MINIMUM_CHART_FONT_SIZE),
    dataLabelFontSize: normalizedLogicalFontSize(input.dataLabelFontSize, clamp(finite(input.renderScale, 1), 0.05, 4), MINIMUM_CHART_FONT_SIZE),
    titleFontSize: normalizedLogicalFontSize(input.titleFontSize, clamp(finite(input.renderScale, 1), 0.05, 4), 13),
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
    renderScale: input.renderScale,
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
      labelHeight: input.axisFontSize,
    },
  };
}

function resolveStrategy(
  input: NormalizedChartGeometryInput,
  categoryMetrics: CategoryMetrics,
  plotSize?: { width: number; height: number },
  explicitRightLabels = false,
): ChartGeometryStrategy {
  const scale = input.renderScale;
  const width = Math.max(0, finite(plotSize?.width, input.logicalSize.width) * scale);
  const height = Math.max(0, finite(plotSize?.height, input.logicalSize.height) * scale);
  const canvasWidth = input.logicalSize.width * scale;
  const mode = resolveMode(width, height);
  const categoryAxis = input.chartType === 'horizontalBar' ? 'y' : 'x';
  const totalSeriesCount = input.totalSeriesCount;
  const barSeriesCount = input.barSeriesCount;
  const visualAxisFontSize = input.axisFontSize * scale;
  const visualDataLabelFontSize = input.dataLabelFontSize * scale;
  const horizontalCategoryBand = Math.min(canvasWidth * 0.31, 220);
  const horizontalCategoryTextWidth = Math.max(
    visualAxisFontSize * 2,
    horizontalCategoryBand - (mode === 'regular' ? 14 : 8),
  );
  const horizontalCategoryLineCount = Math.max(
    1,
    Math.ceil(categoryMetrics.longestWidth * scale / Math.max(1, horizontalCategoryTextWidth)),
  );
  const horizontalCategoryTextHeight = horizontalCategoryLineCount * visualAxisFontSize * 1.18;
  const horizontalValueTextWidth = Math.max(visualDataLabelFontSize * 2, canvasWidth * 0.35);
  const horizontalValueLineCount = Math.max(
    1,
    Math.ceil(input.longestValueLabelWidth * scale / Math.max(1, horizontalValueTextWidth)),
  );
  const horizontalLabelLaneGap = Math.max(0.6, visualDataLabelFontSize * 0.1);
  const horizontalLabelBlockHeight = visualDataLabelFontSize * horizontalValueLineCount;
  const horizontalLabelLanesHeight = totalSeriesCount * horizontalLabelBlockHeight
    + Math.max(0, totalSeriesCount - 1) * horizontalLabelLaneGap;
  const minimumCategorySpan = categoryAxis === 'x'
    ? clamp(
        Math.ceil(Math.max(categoryMetrics.percentile80, input.longestValueLabelWidth) * scale) + 8,
        48,
        96,
      )
    : Math.max(
        Math.ceil(MINIMUM_CHART_FONT_SIZE * 1.35),
        ...(explicitRightLabels ? [] : [
          Math.ceil(horizontalCategoryTextHeight),
          Math.ceil(horizontalLabelLanesHeight),
        ]),
        (4 * barSeriesCount
          + 4 * (input.seriesGapPercent / 100) * Math.max(0, barSeriesCount - 1))
          / Math.max(0.01, 1 - input.categoryGapPercent / 100),
      );
  const legendVisible = input.legendRequested && totalSeriesCount > 1;
  return {
    mode,
    text: {
      axisFontSize: input.axisFontSize,
      labelFontSize: input.dataLabelFontSize,
      titleFontSize: input.titleFontSize,
      minimumVisualFontSize: MINIMUM_CHART_FONT_SIZE,
    },
    axis: { valueSplitNumber: mode === 'regular' ? 5 : mode === 'compact' ? 3 : 2, showNames: mode === 'regular', reserveOutsideLabels: mode !== 'micro' },
    legend: { visible: legendVisible, position: legendVisible ? 'bottom' : 'none', mode: legendVisible ? 'scroll' : 'plain' },
    bar: { autoWidth: true, targetOccupancy: mode === 'regular' ? 0.68 : mode === 'compact' ? 0.78 : 0.82, minimumWidth: 4 },
    navigator: { categoryAxis, orientation: categoryAxis === 'x' ? 'horizontal' : 'vertical', minimumCategorySpan },
    minimumVisibleCategories: 1,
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
  const categoryMetrics = measureCategoryMetrics(
    normalizedInput.categories,
    normalizedInput.axisFontSize,
    input.measureText ?? measureChartText,
    normalizedInput.fontFamily,
  );
  let strategy = resolveStrategy(normalizedInput, categoryMetrics, undefined, explicitRightLabels);
  const defaults = defaultViewportInput(normalizedInput, categoryMetrics);
  const categoryNavigation = viewportInput.categoryNavigation || defaults.categoryNavigation;
  const spatialInput: ChartViewportInput = {
    ...defaults,
    ...viewportInput,
    chartType: normalizedInput.chartType,
    seriesCount: normalizedInput.totalSeriesCount,
    logicalSize: normalizedInput.logicalSize,
    renderScale: normalizedInput.renderScale,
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
        MINIMUM_CHART_FONT_SIZE / normalizedInput.renderScale,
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
      longestValueLabelWidth: Math.max(0, finite(categoryNavigation?.longestValueLabelWidth, normalizedInput.longestValueLabelWidth)),
      labelHeight: Math.max(0, finite(categoryNavigation?.labelHeight, strategy.text.axisFontSize)),
    },
    geometryStrategy: strategy,
  };
  const measureText = input.measureText ?? measureChartText;
  const visualAxisFontSize = Math.max(MINIMUM_CHART_FONT_SIZE, strategy.text.axisFontSize * normalizedInput.renderScale);
  const visualDataLabelFontSize = Math.max(MINIMUM_CHART_FONT_SIZE, strategy.text.labelFontSize * normalizedInput.renderScale);
  spatialInput.axes.x.measurements = measureViewportText(
    spatialInput.axes.x.labels,
    visualAxisFontSize,
    measureText,
    normalizedInput.fontFamily,
  );
  spatialInput.axes.yLeft.measurements = measureViewportText(
    spatialInput.axes.yLeft.labels,
    visualAxisFontSize,
    measureText,
    normalizedInput.fontFamily,
  );
  if (spatialInput.axes.yRight) {
    spatialInput.axes.yRight.measurements = measureViewportText(
      spatialInput.axes.yRight.labels,
      visualAxisFontSize,
      measureText,
      normalizedInput.fontFamily,
    );
  }
  spatialInput.dataLabels.measurements = measureViewportText(
    spatialInput.dataLabels.labels,
    visualDataLabelFontSize,
    measureText,
    normalizedInput.fontFamily,
  );
  let viewport = resolveChartViewport(spatialInput);
  const measuredStrategy = resolveStrategy(
    normalizedInput,
    categoryMetrics,
    { width: viewport.safePlot.width, height: viewport.safePlot.height },
    explicitRightLabels,
  );
  const modeDowngraded = strategy.mode === 'regular'
    ? measuredStrategy.mode !== 'regular'
    : strategy.mode === 'compact' && measuredStrategy.mode === 'micro';
  if (modeDowngraded) {
    strategy = measuredStrategy;
    viewport = resolveChartViewport({
      ...spatialInput,
      legend: { ...spatialInput.legend, visible: strategy.legend.visible, position: strategy.legend.position },
      geometryStrategy: strategy,
    });
  }
  const visibleCategoryCount = Math.max(1, viewport.navigator.visibleCount || normalizedInput.sourceCategoryCount);
  const categorySlotSpan = (normalizedInput.chartType === 'horizontalBar' ? viewport.safePlot.height : viewport.safePlot.width)
    / visibleCategoryCount;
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
  };
}
