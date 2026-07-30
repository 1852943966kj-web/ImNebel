import {
  buildCategoryNavigator,
  type CategoryNavigator,
  type CategoryNavigatorInput,
} from './categoryNavigator';
import {
  CATEGORY_AXIS_HORIZONTAL_CROSS_RATIO,
  CATEGORY_AXIS_MAX_CROSS_RATIO,
} from './categoryAxisLayout';
const CORE_LABEL_PRIORITY_VISUAL_LIMIT = 100.5;
export type ChartViewportMode = 'regular' | 'compact' | 'micro';

export const CARTESIAN_LABEL_VISUAL_DISTANCE = {
  bar: 4,
  line: 8,
} as const;

export type ChartViewportGeometryStrategy = {
  mode: ChartViewportMode;
  text: {
    axisFontSize: number;
    labelFontSize: number;
    titleFontSize: number;
    minimumVisualFontSize?: number;
  };
  axis: {
    valueSplitNumber: number;
    showNames: boolean;
    reserveOutsideLabels: boolean;
    categoryLabel: {
      rotation: 0 | 45 | 90;
      maxLines: 1 | 2;
      overflow: 'breakAll' | 'truncate';
    };
  };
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

export type ChartViewportAxis = {
  visible: boolean;
  type: 'category' | 'value' | 'time';
  labels?: string[];
  fontSize: number;
  measurements?: ChartViewportTextMeasurements;
};

export type ChartViewportTextMeasurements = {
  fontSize: number;
  maximumLabelWidth: number;
  measuredLabelCount: number;
  samples: Array<{
    lineGraphemeWidths: number[][];
  }>;
};

export type AxisVisibilityContract = {
  x: ChartViewportAxis;
  yLeft: ChartViewportAxis;
  yRight?: ChartViewportAxis;
};

export type ChartViewportDataLabels = {
  visible: boolean;
  placement: 'above' | 'auto' | 'inside' | 'right';
  labels: string[];
  fontSize: number;
  laneCount: number;
  distance?: number;
  minimumFontSize?: number;
  textBorderWidth?: number;
  measurements?: ChartViewportTextMeasurements;
};

export type ChartViewportCategoryNavigation = {
  categoryCount: number;
  seriesCount: number;
  longestCategoryWidth: number;
  longestValueLabelWidth: number;
  labelHeight: number;
  maximumVisibleCount?: number;
};

export type ChartViewportInput = {
  chartType: string;
  seriesCount?: number;
  logicalSize: { width: number; height: number };
  renderScale: number;
  title: { visible: boolean; height: number };
  legend: { visible: boolean; position: 'top' | 'bottom' | 'none'; height: number };
  axes: AxisVisibilityContract;
  dataLabels: ChartViewportDataLabels;
  topOverlay?: { visible: boolean; height: number };
  categoryNavigation?: ChartViewportCategoryNavigation;
  geometryStrategy: ChartViewportGeometryStrategy;
};

export type ChartViewport = {
  prioritizeCoreLabels: boolean;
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
      crossSpanBudget: number;
      margin: number;
      fontSize: number;
      slotWidth: number;
      labelWidth: number;
      lineHeight: number;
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
    position: 'bottom' | 'none';
    mode: 'plain' | 'scroll';
    band: number;
  };
  dataLabels: {
    layoutFeasible: boolean;
    visibilityMode: 'visible' | 'accessibleMicro';
    layoutSearch?: {
      strategy: 'boundedMonotonic';
      fontCandidates: number;
      insetEvaluations: number;
      characterMeasurements: number;
      retainedMeasurementSamples: number;
      wrappedLabelEvaluations: number;
      lineBreakSearches: number;
    };
    rightTextMaxWidth?: number;
    fontSize?: number;
    lineHeight?: number;
    categorySlotHeight?: number;
    laneOffsets?: number[];
    laneColumnOffsets?: number[];
  };
  plotAreaRatio: number;
  mode: ChartViewportMode;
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

function assertCompleteTextMeasurements(
  owner: string,
  labels: string[] | undefined,
  measurements: ChartViewportTextMeasurements | undefined,
): void {
  const normalizedLabels = labels || [];
  if (normalizedLabels.length === 0) return;
  const completeSummary = Number.isFinite(measurements?.fontSize)
    && Number(measurements?.fontSize) > 0
    && Number.isFinite(measurements?.maximumLabelWidth)
    && Number(measurements?.maximumLabelWidth) >= 0
    && measurements?.measuredLabelCount === normalizedLabels.length;
  const completeSamples = Boolean(measurements?.samples.length)
    && measurements?.samples.every((sample) => (
      sample.lineGraphemeWidths.length > 0
      && sample.lineGraphemeWidths.every((widths) => (
        widths.every((width) => Number.isFinite(width) && width >= 0)
      ))
    ));
  if (!completeSummary || !completeSamples) {
    throw new TypeError(`${owner} requires complete text measurements for every label`);
  }
}

function assertViewportTextMeasurementContract(input: ChartViewportInput): void {
  if (input.axes.x.visible) {
    assertCompleteTextMeasurements('axes.x', input.axes.x.labels, input.axes.x.measurements);
  }
  if (input.axes.yLeft.visible) {
    assertCompleteTextMeasurements('axes.yLeft', input.axes.yLeft.labels, input.axes.yLeft.measurements);
  }
  if (input.axes.yRight?.visible) {
    assertCompleteTextMeasurements('axes.yRight', input.axes.yRight.labels, input.axes.yRight.measurements);
  }
  if (input.dataLabels.visible && input.dataLabels.placement === 'right') {
    assertCompleteTextMeasurements(
      'dataLabels',
      input.dataLabels.labels,
      input.dataLabels.measurements,
    );
  }
}

function widestVisualLabel(axis: ChartViewportAxis | undefined, fontSize: number): number {
  if (!axis?.visible) return 0;
  const measurementFontSize = finitePositive(axis.measurements?.fontSize, fontSize);
  const ratio = fontSize / measurementFontSize;
  return Math.max(
    Math.max(0, Number(axis.measurements?.maximumLabelWidth) || 0) * ratio,
    fontSize * 1.4,
  );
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
  visualFontSize?: number,
  measuredTextWidth?: number,
): RightDataLabelMetrics {
  const empty = { reserve: 0, textWidth: 0, distance: 0, measurementSafety: 0 };
  if (!isHorizontalBar || !dataLabels.visible || dataLabels.placement !== 'right') return empty;
  const labels = dataLabels.labels?.length ? dataLabels.labels : [];
  if (labels.length === 0) return empty;
  const fontSize = finitePositive(visualFontSize, finitePositive(dataLabels.fontSize, 10) * scale);
  const measurementFontSize = finitePositive(dataLabels.measurements?.fontSize, fontSize);
  const measuredMaximum = Math.max(
    0,
    Number(dataLabels.measurements?.maximumLabelWidth) || 0,
  ) * fontSize / measurementFontSize;
  const textWidth = Number.isFinite(measuredTextWidth)
    ? Math.max(0, Number(measuredTextWidth))
    : measuredMaximum > 0
      ? measuredMaximum
      : fontSize;
  const rawDistance = Number(dataLabels.distance);
  const distance = Number.isFinite(rawDistance)
    ? Math.max(0, rawDistance) * scale
    : CARTESIAN_LABEL_VISUAL_DISTANCE.bar;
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

function logicalSignedMeasurement(visualPixels: number, scale: number): number {
  return Math.round((visualPixels / scale) * 1000) / 1000;
}

function visualAxisFontSize(
  axis: ChartViewportAxis | undefined,
  scale: number,
  minimumVisualFontSize: number,
): number {
  return Math.max(
    minimumVisualFontSize,
    finitePositive(axis?.fontSize, minimumVisualFontSize / scale) * scale,
  );
}

type VisualXAxisMetrics = {
  labelBand: number;
  crossSpanBudget: number;
  margin: number;
  fontSize: number;
  slotWidth: number;
  labelWidth: number;
  lineHeight: number;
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
  minimumVisualFontSize: number;
  compact: boolean;
  legendBand: number;
  legendPosition: ChartViewport['legend']['position'];
  categoryLabel: ChartViewportGeometryStrategy['axis']['categoryLabel'];
}): VisualXAxisMetrics {
  const labelCount = Math.max(1, normalizedCategoryCount(input.labelCount));
  const slotWidth = Math.max(1, input.plotWidth) / labelCount;
  const preferredFontSize = visualAxisFontSize(
    input.axis,
    input.scale,
    input.minimumVisualFontSize,
  );
  const fontSize = input.axis.type === 'category'
    ? clamp(slotWidth * 0.82, input.minimumVisualFontSize, preferredFontSize)
    : preferredFontSize;
  const widestLabel = widestVisualLabel(input.axis, fontSize);
  const margin = input.compact ? 4 : 5;
  const lineHeight = fontSize * 1.18;
  const rotation = input.axis.type === 'category' ? input.categoryLabel.rotation : 0;
  const crossRatio = rotation === 0
    ? CATEGORY_AXIS_HORIZONTAL_CROSS_RATIO
    : CATEGORY_AXIS_MAX_CROSS_RATIO;
  const requestedCategoryBand = input.axis.type === 'category' && rotation === 0
    ? margin + lineHeight * input.categoryLabel.maxLines
    : 0;
  const bandBudget = Math.max(
    fontSize + margin,
    requestedCategoryBand,
    input.visualHeight * crossRatio
      - (input.legendPosition === 'bottom' ? input.legendBand : 0),
  );
  const singleLine = input.axis.type !== 'category'
    || labelCount === 1
    || rotation !== 0
    || widestLabel <= slotWidth * 0.96;
  const wrapMode: VisualXAxisMetrics['wrapMode'] = singleLine
    ? 'single-line'
    : slotWidth < fontSize * 1.1
      ? 'staggered-wrap'
      : 'character-wrap';
  const staggeredOffsetLines = rotation === 0 && wrapMode === 'staggered-wrap' ? 1 : 0;
  const availableContentLines = Math.max(
    1,
    Math.floor((bandBudget - margin) / lineHeight) - staggeredOffsetLines,
  );
  const maxLines = rotation === 0
    ? singleLine ? 1 : Math.min(input.categoryLabel.maxLines, availableContentLines)
    : 1;
  const rotatedTextHeight = rotation === 90
    ? widestLabel
    : rotation === 45
      ? (widestLabel + fontSize) / Math.SQRT2
      : lineHeight * (maxLines + staggeredOffsetLines);
  const labelBand = !input.axis.visible
    ? 0
    : Math.min(
        bandBudget,
        margin + rotatedTextHeight,
      );

  return {
    labelBand,
    crossSpanBudget: Math.max(0, bandBudget - margin),
    margin,
    fontSize,
    slotWidth,
    labelWidth: Math.max(fontSize, slotWidth),
    lineHeight,
    wrapMode,
    maxLines,
    inside: false,
  };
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
  horizontalLegendClearance: number,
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
        bottom: logicalMeasurement(
          edge + bottomLegendBand + horizontalLegendClearance,
          scale,
        ),
        height: band,
      },
    };
  }

  return {
    ...navigator,
    band,
    option: {
      ...navigator.option,
      right: logicalMeasurement(edge, scale),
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

type HorizontalBarSlotGeometry = {
  left: number;
  right: number;
  rightLabelBand: number;
  rightTextMaxWidth: number;
  fontSize: number;
  lineHeight: number;
  minimumCategorySpan: number;
  laneOffsets: number[];
  laneColumnOffsets: number[];
};

type HorizontalBarVerticalSlotLayout = HorizontalBarSlotGeometry & {
  layoutFeasible: boolean;
  visibilityMode: 'visible' | 'accessibleMicro';
};

type HorizontalBarSlotCandidate = HorizontalBarSlotGeometry & {
  categoryHeight: number;
  lanesHeight: number;
};

type HorizontalBarRightLabelSearch = {
  strategy: 'boundedMonotonic';
  fontCandidates: number;
  insetEvaluations: number;
  characterMeasurements: number;
  retainedMeasurementSamples: number;
  wrappedLabelEvaluations: number;
  lineBreakSearches: number;
};

type WrappedTextIndex = {
  maximumTextWidth: number;
  maximumLineCount: (maximumWidth: number) => number;
};

function createWrappedTextIndex(
  fontSize: number,
  search: HorizontalBarRightLabelSearch,
  measurements?: ChartViewportTextMeasurements,
): WrappedTextIndex {
  const measurementFontSize = finitePositive(measurements?.fontSize, fontSize);
  const ratio = fontSize / measurementFontSize;
  const samples = measurements?.samples || [];
  const prefixWidthSamples = samples.map((sample) => (
    sample.lineGraphemeWidths.map((graphemeWidths) => (
      graphemeWidths.reduce((prefix, measuredWidth) => {
        search.characterMeasurements += 1;
        prefix.push(
          prefix[prefix.length - 1]
            + Math.max(0, Number(measuredWidth) || 0) * ratio,
        );
        return prefix;
      }, [0] as number[])
    ))
  ));
  const maximumTextWidth = Math.max(
    0,
    Number(measurements?.maximumLabelWidth) || 0,
  ) * ratio;
  const lineCountCache = new Map<number, number>();
  return {
    maximumTextWidth,
    maximumLineCount(maximumWidth: number) {
      const width = Math.max(1, Math.round(maximumWidth * 1000) / 1000);
      const cached = lineCountCache.get(width);
      if (cached !== undefined) return cached;
      let maximum = 0;
      for (const forcedLines of prefixWidthSamples) {
        search.wrappedLabelEvaluations += 1;
        let sampleLineCount = 0;
        for (const prefix of forcedLines) {
          let lines = 0;
          let start = 0;
          while (start < prefix.length - 1) {
            let low = start + 1;
            let high = prefix.length - 1;
            let end = start;
            const target = prefix[start] + width + 1e-6;
            while (low <= high) {
              search.lineBreakSearches += 1;
              const middle = Math.floor((low + high) / 2);
              if (prefix[middle] <= target) {
                end = middle;
                low = middle + 1;
              } else {
                high = middle - 1;
              }
            }
            start = end > start ? end : start + 1;
            lines += 1;
          }
          sampleLineCount += Math.max(1, lines);
        }
        maximum = Math.max(maximum, sampleLineCount);
      }
      lineCountCache.set(width, maximum);
      return maximum;
    },
  };
}

function visualFontCandidates(baseFontSize: number, minimumFontSize: number): number[] {
  const candidates = [];
  for (let fontSize = baseFontSize; fontSize > minimumFontSize; fontSize -= 0.5) {
    candidates.push(Math.round(fontSize * 1000) / 1000);
  }
  candidates.push(minimumFontSize);
  return [...new Set(candidates)];
}

type HorizontalBarRightLabelSearchContext = {
  fontSizes: number[];
  categoryIndex: WrappedTextIndex;
  dataIndex: (fontSize: number) => WrappedTextIndex;
  search: HorizontalBarRightLabelSearch;
};

function createHorizontalBarRightLabelSearchContext(input: {
  dataLabels: ChartViewportDataLabels;
  scale: number;
  minimumVisualFontSize: number;
  categoryLabels: string[];
  categoryFontSize: number;
  categoryMeasurements?: ChartViewportTextMeasurements;
}): HorizontalBarRightLabelSearchContext {
  const baseFontSize = finitePositive(input.dataLabels.fontSize, 10) * input.scale;
  const minimumFontSize = Math.min(
    baseFontSize,
    finitePositive(
      input.dataLabels.minimumFontSize,
      input.minimumVisualFontSize / input.scale,
    ) * input.scale,
  );
  const fontSizes = visualFontCandidates(baseFontSize, minimumFontSize);
  const search: HorizontalBarRightLabelSearch = {
    strategy: 'boundedMonotonic',
    fontCandidates: fontSizes.length,
    insetEvaluations: 0,
    characterMeasurements: 0,
    retainedMeasurementSamples: (
      input.categoryMeasurements?.samples.length || 0
    ) + (
      input.dataLabels.measurements?.samples.length || 0
    ),
    wrappedLabelEvaluations: 0,
    lineBreakSearches: 0,
  };
  const categoryIndex = createWrappedTextIndex(
    input.categoryFontSize,
    search,
    input.categoryMeasurements,
  );
  const dataIndexes = new Map<number, WrappedTextIndex>();
  return {
    fontSizes,
    categoryIndex,
    dataIndex(fontSize: number) {
      let index = dataIndexes.get(fontSize);
      if (!index) {
        index = createWrappedTextIndex(
          fontSize,
          search,
          input.dataLabels.measurements,
        );
        dataIndexes.set(fontSize, index);
      }
      return index;
    },
    search,
  };
}

function selectBestHorizontalBarSlotCandidate(
  minimumLeft: number,
  maximumLeft: number,
  evaluate: (left: number) => HorizontalBarSlotCandidate,
): HorizontalBarSlotCandidate {
  const candidates = new Map<number, HorizontalBarSlotCandidate>();
  const evaluateOnce = (left: number) => {
    const normalized = Math.round(clamp(left, minimumLeft, maximumLeft) * 1000) / 1000;
    let candidate = candidates.get(normalized);
    if (!candidate) {
      candidate = evaluate(normalized);
      candidates.set(normalized, candidate);
    }
    return candidate;
  };

  evaluateOnce(minimumLeft);
  evaluateOnce(maximumLeft);
  let low = Math.ceil(minimumLeft);
  let high = Math.floor(maximumLeft);
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const candidate = evaluateOnce(middle);
    if (candidate.categoryHeight > candidate.lanesHeight + 0.5) {
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  if (low <= maximumLeft) evaluateOnce(low);
  if (high >= minimumLeft) evaluateOnce(high);

  return [...candidates.values()].reduce((best, candidate) => (
    candidate.minimumCategorySpan < best.minimumCategorySpan - 0.5
    || (
      Math.abs(candidate.minimumCategorySpan - best.minimumCategorySpan) <= 0.5
      && candidate.left > best.left
    )
      ? candidate
      : best
  ));
}

function resolveHorizontalBarVerticalSlotLayout(input: {
  dataLabels: ChartViewportDataLabels;
  searchContext: HorizontalBarRightLabelSearchContext;
  scale: number;
  visualWidth: number;
  plotVisualHeight: number;
  preferredLeft: number;
  minimumLeft: number;
  fixedRight: number;
  verticalNavigatorBand: number;
  edge: number;
  axisGap: number;
  categoryFontSize: number;
  minimumCategorySpan: number;
  denseLabelPacking: boolean;
}): HorizontalBarVerticalSlotLayout {
  const minimumPlotWidth = input.denseLabelPacking
    ? Math.min(input.visualWidth, Math.max(8, input.visualWidth * 0.08))
    : Math.min(input.visualWidth * 0.5, Math.max(8, input.visualWidth * 0.08));
  const maximumInsets = Math.max(0, input.visualWidth - minimumPlotWidth);
  const fixedRightBands = Math.min(
    maximumInsets,
    input.fixedRight + input.verticalNavigatorBand,
  );
  const flexibleBudget = Math.max(0, maximumInsets - fixedRightBands);
  const minimumLeft = Math.min(input.preferredLeft, input.minimumLeft, flexibleBudget);
  const maximumLeft = Math.min(input.preferredLeft, flexibleBudget);
  const textBorderWidth = Math.max(0, Number(input.dataLabels.textBorderWidth) || 0) * input.scale;
  const laneCount = Math.max(1, Math.trunc(finitePositive(input.dataLabels.laneCount, 1)));
  const minimumFontSize = input.searchContext.fontSizes[input.searchContext.fontSizes.length - 1];

  for (const fontSize of input.searchContext.fontSizes) {
    const dataIndex = input.searchContext.dataIndex(fontSize);
    const metrics = rightDataLabelMetrics(
      input.dataLabels,
      true,
      input.scale,
      fontSize,
      dataIndex.maximumTextWidth,
    );
    for (let columnCount = 1; columnCount <= laneCount; columnCount += 1) {
      const bestForFont = selectBestHorizontalBarSlotCandidate(minimumLeft, maximumLeft, (left) => {
        input.searchContext.search.insetEvaluations += 1;
        const rightLabelBand = Math.min(metrics.reserve, Math.max(0, flexibleBudget - left));
        const contentWidth = Math.max(
          1,
          rightLabelBand - metrics.distance - (input.denseLabelPacking ? 0 : metrics.measurementSafety),
        );
        const columnGap = input.denseLabelPacking ? 0 : Math.max(0.6, fontSize * 0.1);
        const rightTextMaxWidth = Math.max(
          1,
          (contentWidth - Math.max(0, columnCount - 1) * columnGap) / columnCount,
        );
        const categoryTextWidth = Math.max(1, left - input.edge - input.axisGap);
        const categoryLineCount = input.searchContext.categoryIndex.maximumLineCount(categoryTextWidth);
        const dataLabelLineCount = dataIndex.maximumLineCount(rightTextMaxWidth);
        const lineHeight = fontSize;
        const blockHeight = Math.max(lineHeight, dataLabelLineCount * lineHeight + textBorderWidth);
        const laneGap = input.denseLabelPacking ? 0 : Math.max(0.6, fontSize * 0.1);
        const laneStep = blockHeight + laneGap;
        const rowCount = Math.ceil(laneCount / columnCount);
        const lanesHeight = rowCount * blockHeight + Math.max(0, rowCount - 1) * laneGap;
        const categoryHeight = categoryLineCount * input.categoryFontSize;
        const minimumCategorySpan = Math.max(
          input.minimumCategorySpan,
          categoryHeight,
          lanesHeight,
        );
        const laneOffsets = Array.from({ length: laneCount }, (_, index) => (
          (Math.floor(index / columnCount) - (rowCount - 1) / 2) * laneStep
        ));
        const laneColumnOffsets = Array.from({ length: laneCount }, (_, index) => (
          (index % columnCount) * (rightTextMaxWidth + columnGap)
        ));
        return {
          left,
          right: fixedRightBands + rightLabelBand,
          rightLabelBand,
          rightTextMaxWidth,
          fontSize,
          lineHeight,
          minimumCategorySpan,
          laneOffsets,
          laneColumnOffsets,
          categoryHeight,
          lanesHeight,
        };
      });
      if (bestForFont.minimumCategorySpan <= input.plotVisualHeight + 0.5) {
        return {
          ...bestForFont,
          layoutFeasible: true,
          visibilityMode: 'visible',
        };
      }
    }
  }

  const categoryTextWidth = Math.max(1, maximumLeft - input.edge - input.axisGap);
  const categoryHeight = input.searchContext.categoryIndex.maximumLineCount(categoryTextWidth)
    * input.categoryFontSize;
  return {
    left: maximumLeft,
    right: fixedRightBands,
    rightLabelBand: 0,
    rightTextMaxWidth: 0,
    fontSize: minimumFontSize,
    lineHeight: minimumFontSize,
    minimumCategorySpan: Math.max(input.minimumCategorySpan, categoryHeight),
    laneOffsets: [],
    laneColumnOffsets: [],
    layoutFeasible: false,
    visibilityMode: 'accessibleMicro',
  };
}

function resolveChartViewportWithGeometryStrategy(
  input: ChartViewportInput,
  geometryStrategy: ChartViewportGeometryStrategy,
  policy: { prioritizeCoreLabels: boolean; denseLabelPacking: boolean },
): ChartViewport {
  const width = Math.max(80, finitePositive(input.logicalSize.width, 360));
  const height = Math.max(60, finitePositive(input.logicalSize.height, 240));
  const scale = clamp(finitePositive(input.renderScale, 1), 0.05, 4);
  const visualWidth = width * scale;
  const visualHeight = height * scale;
  const navigation = input.categoryNavigation;
  const mode = geometryStrategy.mode;
  const minimumVisualFontSize = finitePositive(
    geometryStrategy.text.minimumVisualFontSize,
    11,
  );
  const compact = mode !== 'regular';
  const isHorizontalBar = input.chartType === 'horizontalBar';
  const { prioritizeCoreLabels, denseLabelPacking } = policy;
  const preferredEdge = prioritizeCoreLabels ? 0 : compact ? 4 : 8;
  const edge = Math.min(preferredEdge, visualWidth * 0.1, visualHeight * 0.1);
  const axisGap = compact ? 4 : 6;
  const legendVisible = Boolean(input.legend.visible && geometryStrategy.legend.visible);
  const legendPosition: ChartViewport['legend']['position'] = legendVisible ? 'bottom' : 'none';
  const requestedLegendBand = legendVisible
    ? Math.max(0, finitePositive(input.legend.height, 0) * scale)
    : 0;
  const bottomLegendBand = legendPosition === 'bottom' ? requestedLegendBand : 0;
  const reserveValueAxisOutside = geometryStrategy.axis.reserveOutsideLabels;

  const leftAxis = input.axes.yLeft;
  const rightAxis = input.axes.yRight;
  const leftAxisFontSize = visualAxisFontSize(leftAxis, scale, minimumVisualFontSize);
  const rightAxisFontSize = visualAxisFontSize(rightAxis, scale, minimumVisualFontSize);
  const rightLabelSearchContext = isHorizontalBar
    && input.dataLabels.visible
    && input.dataLabels.placement === 'right'
    && input.dataLabels.labels.length > 0
    ? createHorizontalBarRightLabelSearchContext({
        dataLabels: input.dataLabels,
        scale,
        minimumVisualFontSize,
        categoryLabels: leftAxis.visible ? leftAxis.labels || [] : [],
        categoryFontSize: leftAxisFontSize,
        categoryMeasurements: leftAxis.visible ? leftAxis.measurements : undefined,
      })
    : undefined;
  const baseRightLabelFontSize = rightLabelSearchContext?.fontSizes[0];
  const baseRightLabelTextWidth = baseRightLabelFontSize === undefined
    ? undefined
    : rightLabelSearchContext?.dataIndex(baseRightLabelFontSize).maximumTextWidth;
  const rightLabelMetrics = rightDataLabelMetrics(
    input.dataLabels,
    isHorizontalBar,
    scale,
    baseRightLabelFontSize,
    baseRightLabelTextWidth,
  );
  const externalRightLabelReserve = rightLabelMetrics.reserve;
  const leftLabelWidth = mode === 'micro' && leftAxis.type === 'value'
    ? 0
    : widestVisualLabel(leftAxis, leftAxisFontSize);
  const rightLabelWidth = mode === 'micro' && rightAxis?.type === 'value'
    ? 0
    : widestVisualLabel(rightAxis, rightAxisFontSize);

  let left = edge + (
    reserveValueAxisOutside && !isHorizontalBar && leftAxis.visible && leftAxis.type === 'value' && leftLabelWidth > 0
      ? leftLabelWidth + axisGap
      : 0
  );
  if (isHorizontalBar && leftAxis.visible && leftAxis.type === 'category') {
    const categoryBandCap = Math.min(visualWidth * 0.31, 220);
    left = Math.min(categoryBandCap, leftLabelWidth + axisGap + edge);
  }
  const preferredLeft = left;
  const minimumLeft = isHorizontalBar && leftAxis.visible && leftAxis.type === 'category'
    ? Math.min(left, edge + axisGap + leftAxisFontSize)
    : Math.min(left, edge);
  const fixedRight = edge
    + (reserveValueAxisOutside && !isHorizontalBar && rightAxis?.visible && rightAxis.type === 'value'
      && rightLabelWidth > 0
      ? rightLabelWidth + axisGap
      : 0)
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
    minimumVisualFontSize,
    compact,
    legendBand,
    legendPosition,
    categoryLabel: geometryStrategy.axis.categoryLabel,
  });

  const titleBand = input.title.visible
    ? Math.max(0, finitePositive(input.title.height, 0) * scale)
    : 0;
  const topOverlayBand = input.topOverlay?.visible
    ? Math.max(0, finitePositive(input.topOverlay.height, 0) * scale)
    : 0;
  const verticalValueAxisEndpointClearance = !isHorizontalBar
    ? Math.max(
        leftAxis.visible && leftAxis.type === 'value' ? leftAxisFontSize * 1.18 / 2 : 0,
        rightAxis?.visible && rightAxis.type === 'value' ? rightAxisFontSize * 1.18 / 2 : 0,
      )
    : 0;
  let top = Math.max(edge, verticalValueAxisEndpointClearance)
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
  let plotVisualWidth = Math.max(0, visualWidth - left - right);
  const plotVisualHeight = Math.max(0, visualHeight - top - bottom);
  const leftBoundaryClearance = !isHorizontalBar && leftAxis.visible && leftAxis.type === 'value'
    && reserveValueAxisOutside
    ? leftLabelWidth + axisGap
    : 0;
  const rightBoundaryClearance = !isHorizontalBar && rightAxis?.visible && rightAxis.type === 'value'
    && reserveValueAxisOutside
    ? rightLabelWidth + axisGap
    : 0;
  const buildNavigator = (resolvedPlotWidth: number, minimumCategorySpan: number) => (
    navigation
      ? buildCategoryNavigator({
          chartType: input.chartType,
          categoryCount: navigationCategoryCount,
          plotWidth: resolvedPlotWidth,
          plotHeight: plotVisualHeight,
          longestValueLabelWidth: navigation.longestValueLabelWidth,
          minimumCategorySpan,
          minimumVisibleCategories: geometryStrategy.minimumVisibleCategories,
          maximumVisibleCount: navigation.maximumVisibleCount,
          seriesCount: navigation.seriesCount,
          valueLabelsVisible: input.dataLabels.visible,
          leftBoundaryClearance,
          rightBoundaryClearance,
        })
      : disabledNavigator(categoryCount, isHorizontalBar)
  );
  let rightSlotLayout: HorizontalBarVerticalSlotLayout | undefined;
  const rightLabelSearch = rightLabelSearchContext?.search;
  let navigatorCandidate: CategoryNavigator;
  if (externalRightLabelReserve > 0) {
    const searchContext = rightLabelSearchContext as HorizontalBarRightLabelSearchContext;
    const resolveRightSlots = (verticalNavigatorBand: number) => resolveHorizontalBarVerticalSlotLayout({
      dataLabels: input.dataLabels,
      searchContext,
      scale,
      visualWidth,
      plotVisualHeight,
      preferredLeft,
      minimumLeft,
      fixedRight,
      verticalNavigatorBand,
      edge,
      axisGap,
      categoryFontSize: leftAxisFontSize,
      minimumCategorySpan: geometryStrategy.navigator.minimumCategorySpan,
      denseLabelPacking,
    });
    const withoutNavigator = resolveRightSlots(0);
    const previewNavigator = buildNavigator(
      Math.max(0, visualWidth - withoutNavigator.left - withoutNavigator.right),
      withoutNavigator.minimumCategorySpan,
    );
    if (previewNavigator.enabled && previewNavigator.orientation === 'vertical') {
      const verticalNavigatorClearance = prioritizeCoreLabels ? 0 : 4;
      const withNavigator = resolveRightSlots(previewNavigator.band + verticalNavigatorClearance);
      navigatorCandidate = buildNavigator(
        Math.max(0, visualWidth - withNavigator.left - withNavigator.right),
        withNavigator.minimumCategorySpan,
      );
      rightSlotLayout = withNavigator;
    } else {
      navigatorCandidate = previewNavigator;
      rightSlotLayout = withoutNavigator;
    }
    left = rightSlotLayout.left;
    right = rightSlotLayout.right;
    plotVisualWidth = Math.max(0, visualWidth - left - right);
  } else {
    navigatorCandidate = buildNavigator(
      plotVisualWidth,
      geometryStrategy.navigator.minimumCategorySpan,
    );
  }
  if (
    externalRightLabelReserve === 0
    && isHorizontalBar
    && leftAxis.visible
    && leftAxis.type === 'category'
  ) {
    for (let pass = 0; pass < 4; pass += 1) {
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
      plotVisualWidth = Math.max(0, visualWidth - left - right);
      const nextNavigator = buildNavigator(
        plotVisualWidth,
        geometryStrategy.navigator.minimumCategorySpan,
      );
      const stable = nextNavigator.visibleCount === navigatorCandidate.visibleCount
        && nextNavigator.enabled === navigatorCandidate.enabled;
      navigatorCandidate = nextNavigator;
      if (stable) break;
    }
  }
  const navigator = navigatorCandidate;
  const verticalNavigatorBand = navigator.enabled && navigator.orientation === 'vertical'
    ? navigator.band
    : 0;
  const verticalNavigatorClearance = verticalNavigatorBand > 0 && !prioritizeCoreLabels ? 5 : 0;
  const finalRight = externalRightLabelReserve > 0
    ? right
    : right + verticalNavigatorBand + verticalNavigatorClearance;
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
    minimumVisualFontSize,
    compact,
    legendBand,
    legendPosition,
    categoryLabel: geometryStrategy.axis.categoryLabel,
  });
  let navigatorEdge = edge;
  if (navigator.enabled && navigator.orientation === 'horizontal') {
    navigatorEdge = compact ? Math.min(edge, 3) : Math.min(edge, 4);
  }
  const horizontalNavigatorAxisClearance = navigator.enabled && navigator.orientation === 'horizontal'
    ? 4
    : 0;
  const horizontalNavigatorLegendClearance = navigator.enabled
    && navigator.orientation === 'horizontal'
    && bottomLegendBand > 0
    ? 4
    : 0;
  const horizontalNavigatorReserve = navigator.enabled && navigator.orientation === 'horizontal'
    ? navigator.band
      + navigatorEdge
      + horizontalNavigatorAxisClearance
      + horizontalNavigatorLegendClearance
      - edge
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
    prioritizeCoreLabels,
    grid,
    axes: {
      x: {
        labelBand: logicalMeasurement(xMetrics.labelBand, scale),
        crossSpanBudget: logicalMeasurement(xMetrics.crossSpanBudget, scale),
        margin: logicalMeasurement(xMetrics.margin, scale),
        fontSize: logicalMeasurement(xMetrics.fontSize, scale),
        slotWidth: logicalMeasurement(xMetrics.slotWidth, scale),
        labelWidth: logicalMeasurement(xMetrics.labelWidth, scale),
        lineHeight: logicalMeasurement(xMetrics.lineHeight, scale),
        wrapMode: xMetrics.wrapMode,
        maxLines: xMetrics.maxLines,
        inside: xMetrics.inside,
      },
      yLeft: {
        labelWidth: logicalMeasurement(horizontalCategoryLabelWidth, scale),
        margin: logicalMeasurement(axisGap, scale),
        inside: !reserveValueAxisOutside && !isHorizontalBar && leftAxis.visible && leftAxis.type === 'value',
      },
      yRight: {
        labelWidth: logicalMeasurement(rightLabelWidth, scale),
        margin: logicalMeasurement(axisGap, scale),
        inside: !reserveValueAxisOutside && !isHorizontalBar && Boolean(rightAxis?.visible) && rightAxis?.type === 'value',
      },
    },
    navigator: logicalNavigator(
      navigator,
      scale,
      grid,
      navigatorEdge,
      bottomLegendBand,
      horizontalNavigatorLegendClearance,
    ),
    legend: {
      visible: legendVisible,
      position: legendPosition,
      mode: navigator.enabled
        && navigator.orientation === 'horizontal'
        && legendPosition === 'bottom'
        ? 'scroll'
        : geometryStrategy.legend.mode,
      band: logicalMeasurement(
        bottomLegendBand,
        scale,
      ),
    },
    dataLabels: {
      layoutFeasible: rightSlotLayout?.layoutFeasible ?? true,
      visibilityMode: rightSlotLayout?.visibilityMode ?? 'visible',
      ...(rightLabelSearch
        ? { layoutSearch: { ...rightLabelSearch } }
        : {}),
      ...(rightSlotLayout?.layoutFeasible === false
        ? { laneOffsets: [], laneColumnOffsets: [] }
        : {}),
      ...(rightSlotLayout?.layoutFeasible
        ? {
            rightTextMaxWidth: logicalMeasurement(
              rightSlotLayout.rightTextMaxWidth,
              scale,
            ),
            fontSize: logicalMeasurement(rightSlotLayout.fontSize, scale),
            lineHeight: logicalMeasurement(rightSlotLayout.lineHeight, scale),
            categorySlotHeight: logicalMeasurement(
              plotVisualHeight / Math.max(1, navigator.visibleCount),
              scale,
            ),
            laneOffsets: rightSlotLayout.laneOffsets.map((offset) => logicalSignedMeasurement(offset, scale)),
            laneColumnOffsets: rightSlotLayout.laneColumnOffsets.map((offset) => (
              logicalMeasurement(offset, scale)
            )),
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

export function resolveChartViewport(input: ChartViewportInput): ChartViewport {
  assertViewportTextMeasurementContract(input);
  const width = Math.max(80, finitePositive(input.logicalSize.width, 360));
  const height = Math.max(60, finitePositive(input.logicalSize.height, 240));
  const scale = clamp(finitePositive(input.renderScale, 1), 0.05, 4);
  const denseLabelPacking = input.chartType === 'horizontalBar'
    && input.dataLabels.visible
    && width * scale <= CORE_LABEL_PRIORITY_VISUAL_LIMIT
    && height * scale <= CORE_LABEL_PRIORITY_VISUAL_LIMIT;
  const baseline = resolveChartViewportWithGeometryStrategy(
    input,
    input.geometryStrategy,
    { prioritizeCoreLabels: false, denseLabelPacking },
  );
  const seriesCount = Math.max(
    1,
    Math.trunc(finitePositive(input.seriesCount, input.dataLabels.laneCount)),
  );
  const explicitRightLabels = input.dataLabels.visible
    && input.dataLabels.placement === 'right';
  const denseCorePriorityCandidate = denseLabelPacking
    && (
      (explicitRightLabels && seriesCount >= 6)
      || (input.dataLabels.placement === 'auto' && seriesCount === 1)
    );
  if (!denseCorePriorityCandidate
    && !(explicitRightLabels && baseline.dataLabels.layoutFeasible === false)) {
    return baseline;
  }
  const prioritized = resolveChartViewportWithGeometryStrategy(
    {
      ...input,
      legend: { ...input.legend, visible: false, position: 'none', height: 0 },
      axes: {
        x: { ...input.axes.x, visible: false },
        yLeft: { ...input.axes.yLeft, visible: false },
        ...(input.axes.yRight
          ? { yRight: { ...input.axes.yRight, visible: false } }
          : {}),
      },
    },
    input.geometryStrategy,
    { prioritizeCoreLabels: true, denseLabelPacking: true },
  );
  return explicitRightLabels && prioritized.dataLabels.layoutFeasible === false
    ? baseline
    : prioritized;
}
