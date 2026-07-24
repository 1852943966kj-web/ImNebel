import {
  buildCategoryNavigator,
  type CategoryNavigator,
  type CategoryNavigatorInput,
} from './categoryNavigator';
import {
  MINIMUM_VISUAL_TEXT_FONT_SIZE,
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
  minimumFontSize?: number;
  textBorderWidth?: number;
};

export type ChartViewportCategoryNavigation = {
  categoryCount: number;
  seriesCount: number;
  longestCategoryWidth: number;
  longestValueLabelWidth: number;
  labelHeight: number;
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
    layoutFeasible: boolean;
    visibilityMode: 'visible' | 'accessibleMicro';
    layoutSearch?: {
      strategy: 'boundedMonotonic';
      fontCandidates: number;
      insetEvaluations: number;
      characterMeasurements: number;
      wrappedLabelEvaluations: number;
      lineBreakSearches: number;
    };
    rightTextMaxWidth?: number;
    fontSize?: number;
    lineHeight?: number;
    categorySlotHeight?: number;
    laneOffsets?: number[];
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
  visualFontSize?: number,
  measuredTextWidth?: number,
): RightDataLabelMetrics {
  const empty = { reserve: 0, textWidth: 0, distance: 0, measurementSafety: 0 };
  if (!isHorizontalBar || !dataLabels.visible || dataLabels.placement !== 'right') return empty;
  const labels = dataLabels.labels?.length ? dataLabels.labels : [];
  if (labels.length === 0) return empty;
  const fontSize = finitePositive(visualFontSize, finitePositive(dataLabels.fontSize, 10) * scale);
  const textWidth = Number.isFinite(measuredTextWidth)
    ? Math.max(0, Number(measuredTextWidth))
    : Math.max(...labels.map((label) => estimateTextWidth(label, fontSize)));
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

function logicalSignedMeasurement(visualPixels: number, scale: number): number {
  return Math.round((visualPixels / scale) * 1000) / 1000;
}

function visualAxisFontSize(axis: ChartViewportAxis | undefined, scale: number): number {
  return clamp(
    finitePositive(axis?.fontSize, 10) * scale,
    MINIMUM_VISUAL_TEXT_FONT_SIZE,
    11,
  );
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
    ? clamp(slotWidth * 0.82, MINIMUM_VISUAL_TEXT_FONT_SIZE, preferredFontSize)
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

type HorizontalBarSlotGeometry = {
  left: number;
  right: number;
  rightLabelBand: number;
  rightTextMaxWidth: number;
  fontSize: number;
  lineHeight: number;
  minimumCategorySpan: number;
  laneOffsets: number[];
};

type HorizontalBarVerticalSlotLayout = HorizontalBarSlotGeometry & {
  layoutFeasible: boolean;
  visibilityMode: 'visible' | 'accessibleMicro';
};

function horizontalBarInlineMinimumCategorySpan(input: {
  dataLabels: ChartViewportDataLabels;
  categoryLabels: string[];
  categoryTextWidth: number;
  categoryFontSize: number;
  estimatedLabelHeight: number;
  scale: number;
  minimumCategorySpan: number;
}): number {
  const categoryTextWidth = Math.max(1, input.categoryTextWidth);
  const categoryLineHeight = Math.max(1, input.categoryFontSize * 1.18);
  const categoryLineCount = Math.max(
    1,
    ...input.categoryLabels.map((label) => Math.ceil(
      estimateTextWidth(label, input.categoryFontSize) / categoryTextWidth,
    )),
  );
  if (!input.dataLabels.visible || input.dataLabels.placement === 'right') {
    return Math.max(input.minimumCategorySpan, categoryLineCount * categoryLineHeight);
  }

  const visualFontSize = finitePositive(input.dataLabels.fontSize, 10) * input.scale;
  const labelBlockHeight = Math.max(
    input.estimatedLabelHeight * input.scale,
    visualFontSize + 2,
  );
  const laneCount = Math.max(1, Math.trunc(finitePositive(input.dataLabels.laneCount, 1)));
  const laneGap = Math.max(0.8, visualFontSize * 0.1);
  const labelsHeight = laneCount * labelBlockHeight + Math.max(0, laneCount - 1) * laneGap;
  return Math.max(
    input.minimumCategorySpan,
    categoryLineCount * categoryLineHeight,
    labelsHeight,
  );
}

type HorizontalBarSlotCandidate = HorizontalBarSlotGeometry & {
  categoryHeight: number;
  lanesHeight: number;
};

type HorizontalBarRightLabelSearch = {
  strategy: 'boundedMonotonic';
  fontCandidates: number;
  insetEvaluations: number;
  characterMeasurements: number;
  wrappedLabelEvaluations: number;
  lineBreakSearches: number;
};

type WrappedTextIndex = {
  maximumTextWidth: number;
  maximumLineCount: (maximumWidth: number) => number;
};

function createWrappedTextIndex(
  labels: string[],
  fontSize: number,
  search: HorizontalBarRightLabelSearch,
): WrappedTextIndex {
  const uniqueLabels = [...new Set(labels.map((label) => String(label || '')))];
  const prefixWidths = uniqueLabels
    .filter(Boolean)
    .map((label) => [...label].reduce((prefix, character) => {
      search.characterMeasurements += 1;
      prefix.push(prefix[prefix.length - 1] + estimateTextWidth(character, fontSize));
      return prefix;
    }, [0] as number[]));
  const maximumTextWidth = prefixWidths.reduce(
    (maximum, prefix) => Math.max(maximum, prefix[prefix.length - 1]),
    0,
  );
  const lineCountCache = new Map<number, number>();
  return {
    maximumTextWidth,
    maximumLineCount(maximumWidth: number) {
      const width = Math.max(1, Math.round(maximumWidth * 1000) / 1000);
      const cached = lineCountCache.get(width);
      if (cached !== undefined) return cached;
      let maximum = 0;
      for (const prefix of prefixWidths) {
        search.wrappedLabelEvaluations += 1;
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
        maximum = Math.max(maximum, lines);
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
  categoryLabels: string[];
  categoryFontSize: number;
}): HorizontalBarRightLabelSearchContext {
  const baseFontSize = finitePositive(input.dataLabels.fontSize, 10) * input.scale;
  const minimumFontSize = Math.min(
    baseFontSize,
    finitePositive(
      input.dataLabels.minimumFontSize,
      MINIMUM_VISUAL_TEXT_FONT_SIZE / input.scale,
    ) * input.scale,
  );
  const fontSizes = visualFontCandidates(baseFontSize, minimumFontSize);
  const search: HorizontalBarRightLabelSearch = {
    strategy: 'boundedMonotonic',
    fontCandidates: fontSizes.length,
    insetEvaluations: 0,
    characterMeasurements: 0,
    wrappedLabelEvaluations: 0,
    lineBreakSearches: 0,
  };
  const categoryIndex = createWrappedTextIndex(input.categoryLabels, input.categoryFontSize, search);
  const dataIndexes = new Map<number, WrappedTextIndex>();
  return {
    fontSizes,
    categoryIndex,
    dataIndex(fontSize: number) {
      let index = dataIndexes.get(fontSize);
      if (!index) {
        index = createWrappedTextIndex(input.dataLabels.labels, fontSize, search);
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
}): HorizontalBarVerticalSlotLayout {
  const minimumPlotWidth = Math.min(
    input.visualWidth * 0.5,
    Math.max(8, input.visualWidth * 0.08),
  );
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
    const bestForFont = selectBestHorizontalBarSlotCandidate(minimumLeft, maximumLeft, (left) => {
      input.searchContext.search.insetEvaluations += 1;
      const rightLabelBand = Math.min(metrics.reserve, Math.max(0, flexibleBudget - left));
      const rightTextMaxWidth = Math.max(
        1,
        rightLabelBand - metrics.distance - metrics.measurementSafety,
      );
      const categoryTextWidth = Math.max(1, left - input.edge - input.axisGap);
      const categoryLineCount = input.searchContext.categoryIndex.maximumLineCount(categoryTextWidth);
      const dataLabelLineCount = dataIndex.maximumLineCount(rightTextMaxWidth);
      const lineHeight = fontSize;
      const blockHeight = Math.max(lineHeight, dataLabelLineCount * lineHeight + textBorderWidth);
      const laneGap = Math.max(0.6, fontSize * 0.1);
      const laneStep = blockHeight + laneGap;
      const lanesHeight = laneCount * blockHeight + Math.max(0, laneCount - 1) * laneGap;
      const categoryHeight = categoryLineCount * input.categoryFontSize;
      const minimumCategorySpan = Math.max(
        input.minimumCategorySpan,
        categoryHeight,
        lanesHeight,
      );
      const laneOffsets = Array.from(
        { length: laneCount },
        (_, index) => (index - (laneCount - 1) / 2) * laneStep,
      );
      return {
        left,
        right: fixedRightBands + rightLabelBand,
        rightLabelBand,
        rightTextMaxWidth,
        fontSize,
        lineHeight,
        minimumCategorySpan,
        laneOffsets,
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
    layoutFeasible: false,
    visibilityMode: 'accessibleMicro',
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
  const preferredEdge = compact ? 4 : 8;
  const edge = Math.min(preferredEdge, visualWidth * 0.1, visualHeight * 0.1);
  const axisGap = compact ? 4 : 6;
  const isHorizontalBar = input.chartType === 'horizontalBar';
  const legendVisible = Boolean(input.legend.visible && adaptiveLayout.legend.visible);
  const legendPosition = legendVisible ? adaptiveLayout.legend.position : 'none';
  const requestedLegendBand = legendVisible
    ? Math.max(0, finitePositive(input.legend.height, 0) * scale)
    : 0;
  const bottomLegendBand = legendPosition === 'bottom' ? requestedLegendBand : 0;
  const rightLegendBand = legendPosition === 'right'
    ? Math.min(
        visualWidth * 0.22,
        Math.max(72, requestedLegendBand * 3),
      )
    : 0;

  const leftAxis = input.axes.yLeft;
  const rightAxis = input.axes.yRight;
  const leftAxisFontSize = visualAxisFontSize(leftAxis, scale);
  const rightAxisFontSize = visualAxisFontSize(rightAxis, scale);
  const rightLabelSearchContext = isHorizontalBar
    && input.dataLabels.visible
    && input.dataLabels.placement === 'right'
    && input.dataLabels.labels.length > 0
    ? createHorizontalBarRightLabelSearchContext({
        dataLabels: input.dataLabels,
        scale,
        categoryLabels: leftAxis.labels || [],
        categoryFontSize: leftAxisFontSize,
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
    !isHorizontalBar && leftAxis.visible && leftAxis.type === 'value' && leftLabelWidth > 0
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
  let plotVisualWidth = Math.max(0, visualWidth - left - right);
  const plotVisualHeight = Math.max(0, visualHeight - top - bottom);
  const leftBoundaryClearance = !isHorizontalBar && leftAxis.visible && leftAxis.type === 'value'
    ? leftLabelWidth + axisGap
    : 0;
  const rightBoundaryClearance = !isHorizontalBar && rightAxis?.visible && rightAxis.type === 'value'
    ? rightLabelWidth + axisGap
    : 0;
  const buildNavigator = (resolvedPlotWidth: number, minimumCategorySpan: number) => (
    navigation
      ? buildCategoryNavigator({
          chartType: input.chartType,
          categoryCount: navigationCategoryCount,
          plotWidth: resolvedPlotWidth,
          plotHeight: plotVisualHeight,
          longestValueLabelWidth: navigation.longestValueLabelWidth * scale,
          minimumCategorySpan,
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
      minimumCategorySpan: adaptiveLayout.navigator.minimumCategorySpan,
    });
    const withoutNavigator = resolveRightSlots(0);
    const previewNavigator = buildNavigator(
      Math.max(0, visualWidth - withoutNavigator.left - withoutNavigator.right),
      withoutNavigator.minimumCategorySpan,
    );
    if (previewNavigator.enabled && previewNavigator.orientation === 'vertical') {
      const verticalNavigatorClearance = 4;
      const withNavigator = resolveRightSlots(previewNavigator.band + verticalNavigatorClearance);
      const finalMinimumCategorySpan = Math.max(
        withoutNavigator.minimumCategorySpan,
        withNavigator.minimumCategorySpan,
      );
      navigatorCandidate = buildNavigator(
        Math.max(0, visualWidth - withNavigator.left - withNavigator.right),
        finalMinimumCategorySpan,
      );
      rightSlotLayout = { ...withNavigator, minimumCategorySpan: finalMinimumCategorySpan };
    } else {
      navigatorCandidate = previewNavigator;
      rightSlotLayout = withoutNavigator;
    }
    left = rightSlotLayout.left;
    right = rightSlotLayout.right;
    plotVisualWidth = Math.max(0, visualWidth - left - right);
  } else {
    const inlineMinimumCategorySpan = isHorizontalBar
      && leftAxis.visible
      && leftAxis.type === 'category'
      ? horizontalBarInlineMinimumCategorySpan({
          dataLabels: input.dataLabels,
          categoryLabels: leftAxis.labels || [],
          categoryTextWidth: Math.max(1, left - edge - axisGap),
          categoryFontSize: leftAxisFontSize,
          estimatedLabelHeight: navigation?.labelHeight || input.dataLabels.fontSize,
          scale,
          minimumCategorySpan: adaptiveLayout.navigator.minimumCategorySpan,
        })
      : adaptiveLayout.navigator.minimumCategorySpan;
    navigatorCandidate = buildNavigator(
      plotVisualWidth,
      inlineMinimumCategorySpan,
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
      const minimumCategorySpan = horizontalBarInlineMinimumCategorySpan({
        dataLabels: input.dataLabels,
        categoryLabels: leftAxis.labels || [],
        categoryTextWidth: Math.max(1, left - edge - axisGap),
        categoryFontSize: leftAxisFontSize,
        estimatedLabelHeight: navigation?.labelHeight || input.dataLabels.fontSize,
        scale,
        minimumCategorySpan: adaptiveLayout.navigator.minimumCategorySpan,
      });
      const nextNavigator = buildNavigator(plotVisualWidth, minimumCategorySpan);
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
  const verticalNavigatorClearance = verticalNavigatorBand > 0 ? 5 : 0;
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
    compact,
    legendBand,
    legendPosition,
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
      horizontalNavigatorLegendClearance,
    ),
    legend: {
      visible: legendVisible,
      position: legendPosition,
      mode: navigator.enabled
        && navigator.orientation === 'horizontal'
        && legendPosition === 'bottom'
        ? 'scroll'
        : adaptiveLayout.legend.mode,
      band: logicalMeasurement(
        legendPosition === 'right' ? rightLegendBand : bottomLegendBand,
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
        ? { laneOffsets: [] }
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
    seriesCount: Math.max(
      1,
      Math.trunc(Number(input.seriesCount ?? navigation?.seriesCount) || 1),
    ),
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
  let suppressLegendForSpace = false;

  for (let pass = 0; pass < 2; pass += 1) {
    const minimumPlotRatioWithLegendAndNavigator = visualHeight <= 180 ? 0.3 : 0.5;
    const semanticBandsStarvePlot = viewport.plotAreaRatio < minimumPlotRatioWithLegendAndNavigator
      && viewport.legend.visible
      && viewport.navigator.enabled;
    if (semanticBandsStarvePlot) {
      suppressLegendForSpace = true;
      adaptiveLayout = {
        ...adaptiveLayout,
        legend: { ...adaptiveLayout.legend, visible: false, position: 'none' },
      };
      viewport = resolveChartViewportWithAdaptiveLayout(input, adaptiveLayout);
      continue;
    }
    const measuredLayout = resolveFallbackAdaptiveLayout(
      input,
      visualWidth,
      visualHeight,
      viewport.safePlot.width * scale,
      viewport.safePlot.height * scale,
    );
    const nextLayout = suppressLegendForSpace
      ? {
          ...measuredLayout,
          legend: { ...measuredLayout.legend, visible: false, position: 'none' as const },
        }
      : measuredLayout;
    const shouldDowngrade = adaptiveLayout.mode === 'regular'
      ? nextLayout.mode !== 'regular'
      : adaptiveLayout.mode === 'compact' && nextLayout.mode === 'micro';
    if (!shouldDowngrade) return viewport;
    adaptiveLayout = nextLayout;
    viewport = resolveChartViewportWithAdaptiveLayout(input, adaptiveLayout);
  }

  return viewport;
}
