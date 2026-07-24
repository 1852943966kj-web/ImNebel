import { resolveChartViewport, type ChartViewport, type ChartViewportInput } from './chartViewport';

export const CHART_FONT_FAMILY = 'SimSun, "宋体", STSong, serif';
export const MINIMUM_CHART_FONT_SIZE = 11;

export type ChartAdaptiveMode = 'regular' | 'compact' | 'micro';

export type ChartGeometryStrategy = {
  mode: ChartAdaptiveMode;
  text: { axisFontSize: number; labelFontSize: number; titleFontSize: number };
  axis: { valueSplitNumber: number; showNames: boolean; reserveOutsideLabels: boolean };
  legend: { visible: boolean; position: 'bottom' | 'none'; mode: 'plain' | 'scroll' };
  bar: { autoWidth: true; targetOccupancy: number; minimumWidth: number };
  navigator: {
    categoryAxis: 'x' | 'y';
    orientation: 'horizontal' | 'vertical';
    minimumCategorySpan: number;
  };
  minimumVisibleCategories: number;
  preserveAllSeries: true;
};

export type ResolveChartGeometryInput = {
  chartType: string;
  logicalSize: { width: number; height: number };
  renderScale?: number;
  categories?: readonly unknown[];
  totalSeriesCount?: number;
  barSeriesCount?: number;
  longestValueLabelWidth?: number;
  viewportInput?: Omit<ChartViewportInput, 'chartType' | 'logicalSize' | 'renderScale' | 'seriesCount' | 'geometryStrategy'>;
};

export type BarGroupGeometry = {
  categoryGap: number;
  seriesGap: number;
  groupSpan: number;
  barMaxWidth: number;
  minimumSlotSpan: number;
};

export type ChartGeometry = {
  input: ResolveChartGeometryInput;
  strategy: ChartGeometryStrategy;
  viewport: ChartViewport;
  navigator: ChartViewport['navigator'];
  legend: ChartGeometryStrategy['legend'];
  bar: BarGroupGeometry;
};

function finite(value: unknown, fallback: number): number {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function nonNegativeInteger(value: unknown, fallback = 0): number {
  return Math.max(0, Math.trunc(finite(value, fallback)));
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function estimateTextWidth(value: unknown, fontSize = MINIMUM_CHART_FONT_SIZE): number {
  return [...String(value ?? '')].reduce((width, character) => (
    width + (/^[\x00-\xff]$/.test(character) ? fontSize * 0.62 : fontSize)
  ), 0);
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

function defaultViewportInput(input: ResolveChartGeometryInput): ChartViewportInput {
  const categoryAxis = input.chartType === 'horizontalBar' ? 'y' : 'x';
  const categories = (input.categories || []).map((category) => String(category ?? ''));
  return {
    chartType: input.chartType,
    seriesCount: Math.max(1, nonNegativeInteger(input.totalSeriesCount, 1)),
    logicalSize: input.logicalSize,
    renderScale: finite(input.renderScale, 1),
    title: { visible: false, height: 0 },
    legend: { visible: true, position: 'bottom', height: 24 },
    axes: {
      x: { visible: true, type: categoryAxis === 'x' ? 'category' : 'value', labels: categoryAxis === 'x' ? categories : ['0'], fontSize: MINIMUM_CHART_FONT_SIZE },
      yLeft: { visible: true, type: categoryAxis === 'y' ? 'category' : 'value', labels: categoryAxis === 'y' ? categories : ['0'], fontSize: MINIMUM_CHART_FONT_SIZE },
    },
    dataLabels: { visible: false, placement: 'above', labels: [], fontSize: MINIMUM_CHART_FONT_SIZE, laneCount: 1 },
    categoryNavigation: {
      categoryCount: categories.length,
      seriesCount: Math.max(1, nonNegativeInteger(input.totalSeriesCount, 1)),
      longestCategoryWidth: Math.max(MINIMUM_CHART_FONT_SIZE, ...categories.map((category) => estimateTextWidth(category))),
      longestValueLabelWidth: Math.max(0, finite(input.longestValueLabelWidth, 0)),
      labelHeight: MINIMUM_CHART_FONT_SIZE,
    },
  };
}

function resolveStrategy(
  input: ResolveChartGeometryInput,
  plotSize?: { width: number; height: number },
): ChartGeometryStrategy {
  const scale = clamp(finite(input.renderScale, 1), 0.05, 4);
  const width = Math.max(0, finite(plotSize?.width, input.logicalSize?.width ?? 360) * scale);
  const height = Math.max(0, finite(plotSize?.height, input.logicalSize?.height ?? 240) * scale);
  const mode = resolveMode(width, height);
  const categoryAxis = input.chartType === 'horizontalBar' ? 'y' : 'x';
  const totalSeriesCount = Math.max(1, nonNegativeInteger(input.totalSeriesCount, 1));
  const barSeriesCount = nonNegativeInteger(input.barSeriesCount, 0);
  const categoryWidths = (input.categories || []).map((category) => estimateTextWidth(category, MINIMUM_CHART_FONT_SIZE));
  const minimumCategorySpan = categoryAxis === 'x'
    ? clamp(Math.ceil(percentile(categoryWidths, 0.8) / 2) + 8, 48, 96)
    : Math.max(
        Math.ceil(MINIMUM_CHART_FONT_SIZE * 1.35),
        MINIMUM_CHART_FONT_SIZE + Math.max(0, barSeriesCount - 1) * 3,
      );
  const legendVisible = totalSeriesCount > 1 && mode !== 'micro';
  return {
    mode,
    text: { axisFontSize: MINIMUM_CHART_FONT_SIZE, labelFontSize: MINIMUM_CHART_FONT_SIZE, titleFontSize: mode === 'regular' ? 13 : 11 },
    axis: { valueSplitNumber: mode === 'regular' ? 5 : mode === 'compact' ? 3 : 2, showNames: mode === 'regular', reserveOutsideLabels: mode !== 'micro' },
    legend: { visible: legendVisible, position: legendVisible ? 'bottom' : 'none', mode: totalSeriesCount > 1 ? 'scroll' : 'plain' },
    bar: { autoWidth: true, targetOccupancy: mode === 'regular' ? 0.68 : mode === 'compact' ? 0.78 : 0.82, minimumWidth: 4 },
    navigator: { categoryAxis, orientation: categoryAxis === 'x' ? 'horizontal' : 'vertical', minimumCategorySpan },
    minimumVisibleCategories: 1,
    preserveAllSeries: true,
  };
}

export function resolveBarGroupGeometry(input: {
  categorySlotSpan: unknown;
  barSeriesCount: unknown;
  targetOccupancy?: unknown;
  minimumWidth?: unknown;
  minimumSlotSpan?: unknown;
}): BarGroupGeometry {
  const categorySlotSpan = Math.max(0, finite(input.categorySlotSpan, 0));
  const barSeriesCount = Math.max(1, nonNegativeInteger(input.barSeriesCount, 1));
  const targetOccupancy = clamp(finite(input.targetOccupancy, 0.68), 0.1, 0.95);
  const minimumWidth = Math.max(1, finite(input.minimumWidth, 4));
  const groupSpan = categorySlotSpan * targetOccupancy;
  const categoryGap = Math.max(0, categorySlotSpan - groupSpan);
  const seriesGap = barSeriesCount === 1 ? 0 : Math.max(1, Math.min(6, groupSpan * 0.08));
  const barMaxWidth = Math.max(
    minimumWidth,
    Math.max(0, (groupSpan - seriesGap * (barSeriesCount - 1)) / barSeriesCount),
  );
  return {
    categoryGap,
    seriesGap,
    groupSpan,
    barMaxWidth,
    minimumSlotSpan: Math.max(0, finite(input.minimumSlotSpan, categorySlotSpan)),
  };
}

export function resolveChartGeometry(input: ResolveChartGeometryInput): ChartGeometry {
  let strategy = resolveStrategy(input);
  const defaults = defaultViewportInput(input);
  const viewportInput = input.viewportInput || {};
  const categoryNavigation = viewportInput.categoryNavigation || defaults.categoryNavigation;
  const spatialInput: ChartViewportInput = {
    ...defaults,
    ...viewportInput,
    chartType: input.chartType,
    seriesCount: Math.max(1, nonNegativeInteger(input.totalSeriesCount, 1)),
    logicalSize: input.logicalSize,
    renderScale: finite(input.renderScale, 1),
    legend: { ...defaults.legend, ...viewportInput.legend, visible: strategy.legend.visible },
    categoryNavigation: categoryNavigation
      ? { ...categoryNavigation, categoryCount: nonNegativeInteger(categoryNavigation.categoryCount) }
      : undefined,
    geometryStrategy: strategy,
  };
  let viewport = resolveChartViewport(spatialInput);
  const measuredStrategy = resolveStrategy(input, {
    width: viewport.safePlot.width,
    height: viewport.safePlot.height,
  });
  const modeDowngraded = strategy.mode === 'regular'
    ? measuredStrategy.mode !== 'regular'
    : strategy.mode === 'compact' && measuredStrategy.mode === 'micro';
  const suppressLegend = measuredStrategy.legend.visible
    && viewport.navigator.enabled
    && viewport.plotAreaRatio < (input.logicalSize.height * clamp(finite(input.renderScale, 1), 0.05, 4) <= 180 ? 0.3 : 0.5);
  if (modeDowngraded || suppressLegend) {
    strategy = suppressLegend
      ? { ...measuredStrategy, legend: { ...measuredStrategy.legend, visible: false, position: 'none' } }
      : measuredStrategy;
    viewport = resolveChartViewport({ ...spatialInput, geometryStrategy: strategy });
  }
  const visibleCategoryCount = Math.max(1, viewport.navigator.visibleCount || nonNegativeInteger(categoryNavigation?.categoryCount));
  const categorySlotSpan = (input.chartType === 'horizontalBar' ? viewport.safePlot.height : viewport.safePlot.width)
    / visibleCategoryCount;
  return {
    input,
    strategy,
    viewport,
    navigator: viewport.navigator,
    legend: strategy.legend,
    bar: resolveBarGroupGeometry({
      categorySlotSpan,
      barSeriesCount: input.barSeriesCount,
      targetOccupancy: strategy.bar.targetOccupancy,
      minimumWidth: strategy.bar.minimumWidth,
      minimumSlotSpan: strategy.navigator.minimumCategorySpan,
    }),
  };
}
