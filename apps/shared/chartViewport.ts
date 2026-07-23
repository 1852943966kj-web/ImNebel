import {
  buildCategoryNavigator,
  type CategoryNavigator,
  type CategoryNavigatorInput,
} from './categoryNavigator';
import {
  resolveChartAdaptiveLayout,
  type ChartAdaptiveLayout,
  type ChartAdaptiveMode,
} from './chartAdaptiveLayout';

export type ChartViewportAxis = {
  visible: boolean;
  type: 'category' | 'value' | 'time';
  labels?: string[];
  fontSize: number;
};

export type AxisVisibilityContract = {
  x: ChartViewportAxis;
  yLeft: ChartViewportAxis;
  yRight?: ChartViewportAxis;
};

export type ChartViewportDataLabels = {
  visible: boolean;
  placement: 'above' | 'inside' | 'right';
  labels: string[];
  fontSize: number;
  laneCount: number;
  distance?: number;
};

export type ChartViewportCategoryNavigation = {
  categoryCount: number;
  longestCategoryWidth: number;
  longestValueLabelWidth: number;
  labelHeight: number;
};

export type ChartViewportInput = {
  chartType: string;
  logicalSize: { width: number; height: number };
  renderScale: number;
  title: { visible: boolean; height: number };
  legend: { visible: boolean; position: 'top' | 'bottom' | 'none'; height: number };
  axes: AxisVisibilityContract;
  dataLabels: ChartViewportDataLabels;
  topOverlay?: { visible: boolean; height: number };
  categoryNavigation?: ChartViewportCategoryNavigation;
  adaptiveLayout?: ChartAdaptiveLayout;
};

export type ChartViewport = {
  grid: {
    top: number;
    right: number;
    bottom: number;
    left: number;
    containLabel: false;
    outerBoundsMode: 'none';
  };
  axes: {
    x: {
      labelBand: number;
      margin: number;
      fontSize: number;
      slotWidth: number;
      wrapMode: 'single-line' | 'character-wrap' | 'staggered-wrap';
      maxLines: number;
      inside: boolean;
    };
    yLeft: { labelWidth: number; margin: number; inside: boolean };
    yRight: { labelWidth: number; margin: number; inside: boolean };
  };
  navigator: CategoryNavigator;
  legend: {
    visible: boolean;
    position: 'right' | 'bottom' | 'none';
    mode: 'plain' | 'scroll';
    band: number;
  };
  dataLabels: {
    rightTextMaxWidth?: number;
  };
  plotAreaRatio: number;
  mode: ChartAdaptiveMode;
  safePlot: {
    left: number;
    top: number;
    right: number;
    bottom: number;
    width: number;
    height: number;
  };
};

function finitePositive(value: unknown, fallback: number): number {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : fallback;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function estimateTextWidth(text: string, fontSize: number): number {
  return [...String(text || '')].reduce((width, character) => (
    width + (/^[\x00-\xff]$/.test(character) ? fontSize * 0.62 : fontSize)
  ), 0);
}

function widestVisualLabel(axis: ChartViewportAxis | undefined, fontSize: number): number {
  if (!axis?.visible) return 0;
  const labels = axis.labels?.length ? axis.labels : ['0'];
  return Math.max(...labels.map((label) => estimateTextWidth(label, fontSize)), fontSize * 1.4);
}

type RightDataLabelMetrics = {
  reserve: number;
  textWidth: number;
  distance: number;
  measurementSafety: number;
};

function rightDataLabelMetrics(
  dataLabels: ChartViewportDataLabels,
  isHorizontalBar: boolean,
  scale: number,
): RightDataLabelMetrics {
  const empty = { reserve: 0, textWidth: 0, distance: 0, measurementSafety: 0 };
  if (!isHorizontalBar || !dataLabels.visible || dataLabels.placement !== 'right') return empty;
  const labels = dataLabels.labels?.length ? dataLabels.labels : [];
  if (labels.length === 0) return empty;
  const fontSize = finitePositive(dataLabels.fontSize, 10) * scale;
  const textWidth = Math.max(...labels.map((label) => estimateTextWidth(label, fontSize)));
  const rawDistance = Number(dataLabels.distance);
  const distance = (Number.isFinite(rawDistance) ? Math.max(0, rawDistance) : 4) * scale;
  const measurementSafety = Math.max(2, fontSize * 0.5);
  return {
    reserve: textWidth + measurementSafety + distance,
    textWidth,
    distance,
    measurementSafety,
  };
}

function logicalPixels(visualPixels: number, scale: number): number {
  return Math.max(0, Math.round((visualPixels / scale) * 1000) / 1000);
}

function logicalMeasurement(visualPixels: number, scale: number): number {
  return Math.max(0, Math.round((visualPixels / scale) * 1000) / 1000);
}

function visualAxisFontSize(axis: ChartViewportAxis | undefined, scale: number): number {
  return clamp(finitePositive(axis?.fontSize, 10) * scale, 6, 11);
}

type VisualXAxisMetrics = {
  labelBand: number;
  margin: number;
  fontSize: number;
  slotWidth: number;
  wrapMode: ChartViewport['axes']['x']['wrapMode'];
  maxLines: number;
  inside: boolean;
};

function resolveVisualXAxisMetrics(input: {
  axis: ChartViewportAxis;
  labelCount: number;
  plotWidth: number;
  visualHeight: number;
  scale: number;
  compact: boolean;
  legendBand: number;
  legendPosition: ChartViewport['legend']['position'];
}): VisualXAxisMetrics {
  const labelCount = Math.max(1, normalizedCategoryCount(input.labelCount));
  const slotWidth = Math.max(1, input.plotWidth) / labelCount;
  const preferredFontSize = visualAxisFontSize(input.axis, input.scale);
  const fontSize = input.axis.type === 'category'
    ? clamp(slotWidth * 0.82, 6, preferredFontSize)
    : preferredFontSize;
  const widestLabel = widestVisualLabel(input.axis, fontSize);
  const margin = input.compact ? 4 : 5;
  const lineHeight = fontSize * 1.18;
  const bandBudget = Math.max(
    fontSize + margin,
    input.visualHeight * 0.22 - (input.legendPosition === 'bottom' ? input.legendBand : 0),
  );
  const singleLine = input.axis.type !== 'category'
    || labelCount === 1
    || widestLabel <= slotWidth * 0.96;
  const wrapMode: VisualXAxisMetrics['wrapMode'] = singleLine
    ? 'single-line'
    : slotWidth < fontSize * 1.1
      ? 'staggered-wrap'
      : 'character-wrap';
  const staggeredOffsetLines = wrapMode === 'staggered-wrap' ? 1 : 0;
  const availableContentLines = Math.max(
    1,
    Math.floor((bandBudget - margin) / lineHeight) - staggeredOffsetLines,
  );
  const maxLines = singleLine ? 1 : Math.min(3, availableContentLines);
  const labelBand = !input.axis.visible
    ? 0
    : Math.min(
        bandBudget,
        margin + lineHeight * (maxLines + staggeredOffsetLines),
      );

  return { labelBand, margin, fontSize, slotWidth, wrapMode, maxLines, inside: false };
}

function normalizedCategoryCount(value: unknown): number {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? Math.max(0, Math.trunc(numeric)) : 0;
}

function categoryAxisCount(input: ChartViewportInput, isHorizontalBar: boolean): number {
  const labels = isHorizontalBar ? input.axes.yLeft.labels : input.axes.x.labels;
  return normalizedCategoryCount(labels?.length);
}

function disabledNavigator(
  categoryCount: number,
  isHorizontalBar: boolean,
): CategoryNavigator {
  return {
    enabled: false,
    orientation: isHorizontalBar ? 'vertical' : 'horizontal',
    visibleCount: categoryCount,
    band: 0,
  };
}

function logicalNavigator(
  navigator: CategoryNavigator,
  scale: number,
  grid: ChartViewport['grid'],
  edge: number,
  bottomLegendBand: number,
  rightLegendBand: number,
): CategoryNavigator {
  if (!navigator.enabled) {
    return navigator;
  }

  const band = logicalMeasurement(navigator.band, scale);
  if (navigator.option.orient === 'horizontal') {
    return {
      ...navigator,
      band,
      option: {
        ...navigator.option,
        left: grid.left,
        right: grid.right,
        bottom: logicalMeasurement(edge + bottomLegendBand, scale),
        height: band,
      },
    };
  }

  return {
    ...navigator,
    band,
    option: {
      ...navigator.option,
      right: logicalMeasurement(edge + rightLegendBand, scale),
      top: grid.top,
      bottom: grid.bottom,
      width: band,
    },
  };
}

function fitVerticalInsets(top: number, bottom: number, visualHeight: number, edge: number) {
  const minimumPlotHeight = Math.min(
    visualHeight * 0.5,
    Math.max(edge, 8, visualHeight * 0.18),
  );
  const maximumInsets = Math.max(0, visualHeight - minimumPlotHeight);
  if (top + bottom <= maximumInsets) return { top, bottom };
  const fittedEdge = Math.min(edge, maximumInsets / 2);
  const flexibleTop = Math.max(0, top - fittedEdge);
  const flexibleBottom = Math.max(0, bottom - fittedEdge);
  const flexibleTotal = flexibleTop + flexibleBottom;
  const available = Math.max(0, maximumInsets - fittedEdge * 2);
  const ratio = flexibleTotal > 0 ? available / flexibleTotal : 0;
  return {
    top: fittedEdge + flexibleTop * ratio,
    bottom: fittedEdge + flexibleBottom * ratio,
  };
}

function fitHorizontalInsetsWithRightLabelBand(input: {
  left: number;
  minimumLeft: number;
  fixedRight: number;
  requestedRightLabelBand: number;
  verticalNavigatorBand: number;
  visualWidth: number;
}) {
  const {
    fixedRight,
    requestedRightLabelBand,
    verticalNavigatorBand,
    visualWidth,
  } = input;
  const minimumPlotWidth = Math.min(visualWidth * 0.5, Math.max(8, visualWidth * 0.08));
  const maximumInsets = Math.max(0, visualWidth - minimumPlotWidth);
  const fixedRightBands = Math.min(maximumInsets, fixedRight + verticalNavigatorBand);
  const flexibleBudget = Math.max(0, maximumInsets - fixedRightBands);
  const minimumLeft = Math.min(input.left, input.minimumLeft, flexibleBudget);
  const rightLabelBand = Math.min(
    requestedRightLabelBand,
    Math.max(0, flexibleBudget - minimumLeft),
  );
  const remainingLeftBudget = Math.max(0, flexibleBudget - rightLabelBand);
  return {
    left: Math.min(input.left, Math.max(minimumLeft, remainingLeftBudget)),
    right: fixedRightBands + rightLabelBand,
    rightLabelBand,
  };
}

function resolveChartViewportWithAdaptiveLayout(
  input: ChartViewportInput,
  adaptiveLayout: ChartAdaptiveLayout,
): ChartViewport {
  const width = Math.max(80, finitePositive(input.logicalSize.width, 360));
  const height = Math.max(60, finitePositive(input.logicalSize.height, 240));
  const scale = clamp(finitePositive(input.renderScale, 1), 0.05, 4);
  const visualWidth = width * scale;
  const visualHeight = height * scale;
  const navigation = input.categoryNavigation;
  const mode = adaptiveLayout.mode;
  const compact = mode !== 'regular';
  const preferredEdge = compact ? 6 : 8;
  const edge = Math.min(preferredEdge, visualWidth * 0.1, visualHeight * 0.1);
  const axisGap = compact ? 4 : 6;
  const isHorizontalBar = input.chartType === 'horizontalBar';
  const rightLabelMetrics = rightDataLabelMetrics(input.dataLabels, isHorizontalBar, scale);
  const externalRightLabelReserve = rightLabelMetrics.reserve;
  const legendVisible = Boolean(input.legend.visible && adaptiveLayout.legend.visible);
  const legendPosition = legendVisible ? adaptiveLayout.legend.position : 'none';
  const requestedLegendBand = legendVisible
    ? Math.max(0, finitePositive(input.legend.height, 0) * scale)
    : 0;
  const bottomLegendBand = legendPosition === 'bottom' ? requestedLegendBand : 0;
  const rightLegendBand = legendPosition === 'right'
    ? Math.min(
        visualWidth * 0.22,
        Math.max(72, requestedLegendBand * 3.5),
      )
    : 0;

  const leftAxis = input.axes.yLeft;
  const rightAxis = input.axes.yRight;
  const leftAxisFontSize = visualAxisFontSize(leftAxis, scale);
  const rightAxisFontSize = visualAxisFontSize(rightAxis, scale);
  const leftLabelWidth = mode === 'micro' && leftAxis.type === 'value'
    ? 0
    : widestVisualLabel(leftAxis, leftAxisFontSize);
  const rightLabelWidth = mode === 'micro' && rightAxis?.type === 'value'
    ? 0
    : widestVisualLabel(rightAxis, rightAxisFontSize);

  let left = edge + (
    !isHorizontalBar && leftAxis.visible && leftAxis.type === 'value' && leftLabelWidth > 0
      ? leftLabelWidth + axisGap
      : 0
  );
  if (isHorizontalBar && leftAxis.visible && leftAxis.type === 'category') {
    const categoryBandCap = Math.min(visualWidth * 0.31, 220);
    left = Math.min(categoryBandCap, leftLabelWidth + axisGap + edge);
  }
  const minimumLeft = isHorizontalBar && leftAxis.visible && leftAxis.type === 'category'
    ? Math.min(left, edge + axisGap + leftAxisFontSize)
    : Math.min(left, edge);
  const fixedRight = edge
    + (!isHorizontalBar && rightAxis?.visible && rightAxis.type === 'value'
      && rightLabelWidth > 0
      ? rightLabelWidth + axisGap
      : 0)
    + rightLegendBand;
  let fittedExternalRightLabelReserve = externalRightLabelReserve;
  let right = fixedRight + fittedExternalRightLabelReserve;
  if (externalRightLabelReserve > 0) {
    ({ left, right, rightLabelBand: fittedExternalRightLabelReserve } = fitHorizontalInsetsWithRightLabelBand({
      left,
      minimumLeft,
      fixedRight,
      requestedRightLabelBand: externalRightLabelReserve,
      verticalNavigatorBand: 0,
      visualWidth,
    }));
  }
  const initialPlotVisualWidth = Math.max(1, visualWidth - left - right);

  const xAxis = input.axes.x;
  const xLabelCount = Math.max(1, xAxis.labels?.length || 0);
  const legendBand = bottomLegendBand;
  let xMetrics = resolveVisualXAxisMetrics({
    axis: xAxis,
    labelCount: xLabelCount,
    plotWidth: initialPlotVisualWidth,
    visualHeight,
    scale,
    compact,
    legendBand,
    legendPosition,
  });

  const titleBand = input.title.visible
    ? Math.max(0, finitePositive(input.title.height, 0) * scale)
    : 0;
  const topOverlayBand = input.topOverlay?.visible
    ? Math.max(0, finitePositive(input.topOverlay.height, 0) * scale)
    : 0;
  let top = edge
    + titleBand
    + topOverlayBand;
  const requestedTop = top;
  let bottom = edge
    + xMetrics.labelBand
    + bottomLegendBand;
  ({ top, bottom } = fitVerticalInsets(top, bottom, visualHeight, edge));

  const categoryCount = categoryAxisCount(input, isHorizontalBar);
  const navigationCategoryCount = navigation
    ? normalizedCategoryCount(navigation.categoryCount)
    : categoryCount;
  const plotVisualWidth = Math.max(0, visualWidth - left - right);
  const plotVisualHeight = Math.max(0, visualHeight - top - bottom);
  const leftBoundaryClearance = !isHorizontalBar && leftAxis.visible && leftAxis.type === 'value'
    ? leftLabelWidth + axisGap
    : 0;
  const rightBoundaryClearance = !isHorizontalBar && rightAxis?.visible && rightAxis.type === 'value'
    ? rightLabelWidth + axisGap
    : 0;
  const rightLabelNeedsWrapping = mode === 'micro'
    && externalRightLabelReserve > fittedExternalRightLabelReserve + 0.5;
  const minimumCategorySpan = rightLabelNeedsWrapping
    ? Math.max(adaptiveLayout.navigator.minimumCategorySpan, plotVisualHeight)
    : adaptiveLayout.navigator.minimumCategorySpan;
  const navigatorCandidate = navigation
    ? buildCategoryNavigator({
      chartType: input.chartType,
      categoryCount: navigationCategoryCount,
      plotWidth: plotVisualWidth,
      plotHeight: plotVisualHeight,
      longestValueLabelWidth: navigation.longestValueLabelWidth * scale,
      minimumCategorySpan,
      leftBoundaryClearance,
      rightBoundaryClearance,
    })
    : disabledNavigator(categoryCount, isHorizontalBar);
  if (isHorizontalBar && leftAxis.visible && leftAxis.type === 'category') {
    const visibleCategoryCount = Math.max(1, navigatorCandidate.visibleCount);
    const categorySlotHeight = plotVisualHeight / visibleCategoryCount;
    const categoryLineHeight = Math.max(1, leftAxisFontSize * 1.18);
    const availableLines = clamp(
      Math.floor(Math.max(categoryLineHeight, categorySlotHeight - axisGap) / categoryLineHeight),
      1,
      3,
    );
    const wrappedLabelWidth = Math.max(
      leftAxisFontSize * 4,
      leftLabelWidth / availableLines,
    );
    const categoryBandCap = Math.min(visualWidth * 0.31, 220);
    left = Math.min(categoryBandCap, wrappedLabelWidth + axisGap + edge);
  }
  const navigator = navigatorCandidate;
  const verticalNavigatorBand = navigator.enabled && navigator.orientation === 'vertical'
    ? navigator.band
    : 0;
  let finalRight = right + verticalNavigatorBand;
  if (externalRightLabelReserve > 0) {
    const verticalNavigatorClearance = verticalNavigatorBand > 0 ? 4 : 0;
    ({
      left,
      right: finalRight,
      rightLabelBand: fittedExternalRightLabelReserve,
    } = fitHorizontalInsetsWithRightLabelBand({
      left,
      minimumLeft,
      fixedRight,
      requestedRightLabelBand: externalRightLabelReserve,
      verticalNavigatorBand: verticalNavigatorBand + verticalNavigatorClearance,
      visualWidth,
    }));
  }
  let finalXLabelCount = navigator.enabled
    && navigator.orientation === 'horizontal'
    && xAxis.type === 'category'
    ? navigator.visibleCount
    : xLabelCount;
  xMetrics = resolveVisualXAxisMetrics({
    axis: xAxis,
    labelCount: finalXLabelCount,
    plotWidth: Math.max(1, visualWidth - left - finalRight),
    visualHeight,
    scale,
    compact,
    legendBand,
    legendPosition,
  });
  if (navigator.enabled && navigator.orientation === 'horizontal' && compact && xMetrics.labelBand > 0) {
    const compactNavigatorMargin = Math.min(xMetrics.margin, 1);
    xMetrics = {
      ...xMetrics,
      labelBand: Math.max(0, xMetrics.labelBand - (xMetrics.margin - compactNavigatorMargin)),
      margin: compactNavigatorMargin,
    };
  }
  let navigatorEdge = edge;
  if (navigator.enabled && navigator.orientation === 'horizontal') {
    navigatorEdge = compact ? Math.min(edge, 3) : Math.min(edge, 4);
  }
  const horizontalNavigatorReserve = navigator.enabled && navigator.orientation === 'horizontal'
    ? navigator.band + navigatorEdge - edge
    : 0;
  ({ top, bottom } = fitVerticalInsets(
    requestedTop,
    edge
      + xMetrics.labelBand
      + bottomLegendBand,
    Math.max(1, visualHeight - horizontalNavigatorReserve),
    edge,
  ));

  right = finalRight;

  if (navigator.enabled && navigator.orientation === 'horizontal') {
    bottom += horizontalNavigatorReserve;
  }

  const grid = {
    top: logicalPixels(top, scale),
    right: logicalPixels(right, scale),
    bottom: logicalPixels(bottom, scale),
    left: logicalPixels(left, scale),
    containLabel: false as const,
    outerBoundsMode: 'none' as const,
  };
  const plotWidth = Math.max(0, width - grid.left - grid.right);
  const plotHeight = Math.max(0, height - grid.top - grid.bottom);
  const horizontalCategoryLabelWidth = isHorizontalBar && leftAxis.visible && leftAxis.type === 'category'
    ? Math.max(0, left - axisGap - edge)
    : leftLabelWidth;
  const safeRight = Math.max(grid.left, width - grid.right);
  const safeBottom = Math.max(grid.top, height - grid.bottom);

  return {
    grid,
    axes: {
      x: {
        labelBand: logicalMeasurement(xMetrics.labelBand, scale),
        margin: logicalMeasurement(xMetrics.margin, scale),
        fontSize: logicalMeasurement(xMetrics.fontSize, scale),
        slotWidth: logicalMeasurement(xMetrics.slotWidth, scale),
        wrapMode: xMetrics.wrapMode,
        maxLines: xMetrics.maxLines,
        inside: xMetrics.inside,
      },
      yLeft: {
        labelWidth: logicalMeasurement(horizontalCategoryLabelWidth, scale),
        margin: logicalMeasurement(axisGap, scale),
        inside: false,
      },
      yRight: {
        labelWidth: logicalMeasurement(rightLabelWidth, scale),
        margin: logicalMeasurement(axisGap, scale),
        inside: false,
      },
    },
    navigator: logicalNavigator(
      navigator,
      scale,
      grid,
      navigatorEdge,
      bottomLegendBand,
      rightLegendBand,
    ),
    legend: {
      visible: legendVisible,
      position: legendPosition,
      mode: adaptiveLayout.legend.mode,
      band: logicalMeasurement(
        legendPosition === 'right' ? rightLegendBand : bottomLegendBand,
        scale,
      ),
    },
    dataLabels: {
      ...(fittedExternalRightLabelReserve > 0
        ? {
            rightTextMaxWidth: logicalMeasurement(
              Math.min(
                rightLabelMetrics.textWidth,
                Math.max(
                  0,
                  fittedExternalRightLabelReserve
                    - rightLabelMetrics.distance
                    - rightLabelMetrics.measurementSafety,
                ),
              ),
              scale,
            ),
          }
        : {}),
    },
    plotAreaRatio: (plotWidth * plotHeight) / (width * height),
    mode,
    safePlot: {
      left: grid.left,
      top: grid.top,
      right: safeRight,
      bottom: safeBottom,
      width: Math.max(0, safeRight - grid.left),
      height: Math.max(0, safeBottom - grid.top),
    },
  };
}

function resolveFallbackAdaptiveLayout(
  input: ChartViewportInput,
  visualWidth: number,
  visualHeight: number,
  plotWidth: number,
  plotHeight: number,
): ChartAdaptiveLayout {
  const scale = clamp(finitePositive(input.renderScale, 1), 0.05, 4);
  const navigation = input.categoryNavigation;
  const isHorizontalBar = input.chartType === 'horizontalBar';
  return resolveChartAdaptiveLayout({
    chartType: input.chartType,
    categoryAxis: isHorizontalBar ? 'y' : 'x',
    visualWidth,
    visualHeight,
    plotWidth,
    plotHeight,
    categoryCount: navigation?.categoryCount ?? categoryAxisCount(input, isHorizontalBar),
    seriesCount: input.legend.visible ? 2 : 1,
    longestCategoryWidth: (navigation?.longestCategoryWidth ?? 0) * scale,
    longestValueLabelWidth: (navigation?.longestValueLabelWidth ?? 0) * scale,
  });
}

export function resolveChartViewport(input: ChartViewportInput): ChartViewport {
  if (input.adaptiveLayout) {
    return resolveChartViewportWithAdaptiveLayout(input, input.adaptiveLayout);
  }

  const width = Math.max(80, finitePositive(input.logicalSize.width, 360));
  const height = Math.max(60, finitePositive(input.logicalSize.height, 240));
  const scale = clamp(finitePositive(input.renderScale, 1), 0.05, 4);
  const visualWidth = width * scale;
  const visualHeight = height * scale;
  let adaptiveLayout = resolveFallbackAdaptiveLayout(
    input,
    visualWidth,
    visualHeight,
    visualWidth,
    visualHeight,
  );
  let viewport = resolveChartViewportWithAdaptiveLayout(input, adaptiveLayout);

  for (let pass = 0; pass < 2; pass += 1) {
    const measuredLayout = resolveFallbackAdaptiveLayout(
      input,
      visualWidth,
      visualHeight,
      viewport.safePlot.width * scale,
      viewport.safePlot.height * scale,
    );
    const shouldDowngrade = adaptiveLayout.mode === 'regular'
      ? measuredLayout.mode !== 'regular'
      : adaptiveLayout.mode === 'compact' && measuredLayout.mode === 'micro';
    if (!shouldDowngrade) return viewport;
    adaptiveLayout = measuredLayout;
    viewport = resolveChartViewportWithAdaptiveLayout(input, adaptiveLayout);
  }

  return viewport;
}
