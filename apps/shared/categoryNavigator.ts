export const DASHBOARD_CATEGORY_NAVIGATOR_ID = 'dashboard-category-navigator';

export type CategoryNavigatorInput = {
  chartType: string;
  categoryCount: number;
  plotWidth: number;
  plotHeight: number;
  longestValueLabelWidth: number;
  labelHeight?: number;
  minimumCategorySpan: number;
  minimumVisibleCategories?: number;
  maximumVisibleCount?: number;
  seriesCount?: number;
  valueLabelsVisible?: boolean;
  leftBoundaryClearance?: number;
  rightBoundaryClearance?: number;
};

export type CategoryNavigator =
  | {
    enabled: true;
    orientation: 'horizontal' | 'vertical';
    visibleCount: number;
    band: number;
    option: CategoryNavigatorOption;
  }
  | {
    enabled: false;
    orientation: 'horizontal' | 'vertical';
    visibleCount: number;
    band: 0;
    option?: never;
  };

type CategoryNavigatorOptionBase = {
  id: typeof DASHBOARD_CATEGORY_NAVIGATOR_ID;
  type: 'slider';
  orient: 'horizontal' | 'vertical';
  startValue: number;
  endValue: number;
  zoomLock: boolean;
  filterMode: 'filter';
  showDataShadow: boolean;
  showDetail: boolean;
  handleSize: '80%';
  brushSelect: boolean;
  realtime: boolean;
};

type HorizontalCategoryNavigatorOption = CategoryNavigatorOptionBase & {
  orient: 'horizontal';
  xAxisIndex: number;
  left: number;
  right: number;
  bottom: number;
  height: number;
};

type VerticalCategoryNavigatorOption = CategoryNavigatorOptionBase & {
  orient: 'vertical';
  yAxisIndex: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
};

export type CategoryNavigatorOption =
  | HorizontalCategoryNavigatorOption
  | VerticalCategoryNavigatorOption;

export type CategoryWindowAnchor = 'start' | 'end' | 'center' | 'focus';

export type CategoryWindowState = {
  startValue: number;
  endValue: number;
  focusValue?: number;
};

export type CategoryWindowFrameScheduler = {
  schedule: (window: CategoryWindowState) => void;
  cancel: () => void;
  reset: () => void;
};

export function createCategoryWindowFrameScheduler(input: {
  requestFrame: (callback: () => void) => number;
  cancelFrame: (frameId: number) => void;
  commit: (window: CategoryWindowState) => void;
  clear: () => void;
}): CategoryWindowFrameScheduler {
  let frameId: number | null = null;
  let pendingWindow: CategoryWindowState | null = null;
  let generation = 0;

  const cancel = () => {
    generation += 1;
    if (frameId !== null) input.cancelFrame(frameId);
    frameId = null;
    pendingWindow = null;
  };

  return {
    schedule(window) {
      pendingWindow = window;
      if (frameId !== null) return;
      const scheduledGeneration = generation;
      frameId = input.requestFrame(() => {
        if (scheduledGeneration !== generation) return;
        frameId = null;
        const nextWindow = pendingWindow;
        pendingWindow = null;
        if (nextWindow) input.commit(nextWindow);
      });
    },
    cancel,
    reset() {
      cancel();
      input.clear();
    },
  };
}

export type ReconciledCategoryWindow = {
  startValue: number;
  endValue: number;
  anchor: CategoryWindowAnchor;
};

type RuntimeOption = Record<string, any>;

type SystemNavigatorContext = {
  navigator: RuntimeOption;
  navigatorIndex: number;
  dataZoomCount: number;
  categoryCount: number;
};

const supportedChartTypes = new Set(['bar', 'horizontalBar', 'line', 'area', 'combo']);

function nonNegativeNumber(value: number) {
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

export function resolveCategoryValueLabelPacking(input: {
  plotWidth: number;
  plotHeight: number;
  labelWidth: number;
  labelHeight: number;
  seriesCount: number;
  visible: boolean;
}) {
  const plotWidth = nonNegativeNumber(input.plotWidth);
  const plotHeight = nonNegativeNumber(input.plotHeight);
  const labelWidth = nonNegativeNumber(input.labelWidth);
  const labelHeight = nonNegativeNumber(input.labelHeight);
  const seriesCount = Math.max(1, Math.trunc(nonNegativeNumber(input.seriesCount)));
  if (!input.visible || plotWidth <= 0 || plotHeight <= 0 || labelWidth <= 0 || labelHeight <= 0) {
    return { minimumSlotSpan: 0, capacity: Number.POSITIVE_INFINITY };
  }

  const laneGap = 1.25;
  const verticalLanes = Math.max(1, Math.floor((plotHeight + laneGap) / (labelHeight + laneGap)));
  const horizontalBands = Math.max(1, Math.floor(verticalLanes / seriesCount));
  const interiorSlotSpan = labelWidth / horizontalBands;
  const boundarySlotSpan = horizontalBands > 1
    ? labelWidth * 1.5 / (horizontalBands + 0.5)
    : labelWidth;
  const minimumSlotSpan = Math.max(interiorSlotSpan, boundarySlotSpan);
  return {
    minimumSlotSpan,
    capacity: Math.max(1, Math.floor(plotWidth / minimumSlotSpan)),
  };
}

function sourceIndex(value: unknown, fallback: number): number {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? Math.trunc(numeric) : fallback;
}

function optionItems(value: unknown): RuntimeOption[] {
  return Array.isArray(value) ? value : value ? [value as RuntimeOption] : [];
}

function optionalFiniteNumber(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : undefined;
}

function systemNavigatorContext(option: RuntimeOption): SystemNavigatorContext | null {
  const dataZoom = optionItems(option.dataZoom);
  const navigatorIndex = dataZoom.findIndex((item) => (
    item?.id === DASHBOARD_CATEGORY_NAVIGATOR_ID && item?.type === 'slider'
  ));
  if (navigatorIndex < 0) return null;

  const navigator = dataZoom[navigatorIndex];
  const axes = optionItems(navigator.orient === 'vertical' ? option.yAxis : option.xAxis);
  const axisIndex = Math.max(0, Math.trunc(optionalFiniteNumber(
    navigator.orient === 'vertical' ? navigator.yAxisIndex : navigator.xAxisIndex,
  ) ?? 0));
  const axisCount = Array.isArray(axes[axisIndex]?.data) ? axes[axisIndex].data.length : 0;
  const categoryCount = axisCount > 0
    ? axisCount
    : Math.max(
        0,
        ...optionItems(option.series).map((series) => (
          Array.isArray(series?.data) ? series.data.length : 0
        )),
      );
  return { navigator, navigatorIndex, dataZoomCount: dataZoom.length, categoryCount };
}

function categoryCountForOption(option: RuntimeOption): number {
  const axisCount = [...optionItems(option.xAxis), ...optionItems(option.yAxis)]
    .filter((axis) => axis?.type === 'category' && Array.isArray(axis?.data))
    .reduce((maximum, axis) => Math.max(maximum, axis.data.length), 0);
  if (axisCount > 0) return axisCount;
  return Math.max(
    0,
    ...optionItems(option.series).map((series) => (
      Array.isArray(series?.data) ? series.data.length : 0
    )),
  );
}

function eventTargetsSystemNavigator(
  payload: RuntimeOption,
  context: SystemNavigatorContext,
): boolean {
  const explicitId = payload.dataZoomId ?? payload.id;
  if (explicitId !== undefined && explicitId !== null && explicitId !== '') {
    return explicitId === DASHBOARD_CATEGORY_NAVIGATOR_ID;
  }

  const rawIndex = payload.dataZoomIndex;
  if (Array.isArray(rawIndex)) {
    return rawIndex.length === 1
      && Math.trunc(optionalFiniteNumber(rawIndex[0]) ?? -1) === context.navigatorIndex;
  }
  const dataZoomIndex = optionalFiniteNumber(rawIndex);
  if (dataZoomIndex !== undefined) {
    return Math.trunc(dataZoomIndex) === context.navigatorIndex;
  }
  return context.dataZoomCount === 1 && context.navigatorIndex === 0;
}

function eventSourceIndex(
  sourceValue: unknown,
  percentage: unknown,
  categoryCount: number,
): number | undefined {
  const explicit = optionalFiniteNumber(sourceValue);
  if (explicit !== undefined) return Math.trunc(explicit);
  const percent = optionalFiniteNumber(percentage);
  return percent === undefined
    ? undefined
    : Math.round(((categoryCount - 1) * percent) / 100);
}

export function selectCategoryNavigatorWindowEvent(input: {
  option: RuntimeOption;
  event: unknown;
}): CategoryWindowState | null {
  const context = systemNavigatorContext(input.option);
  if (!context || context.categoryCount <= 0 || !input.event || typeof input.event !== 'object') {
    return null;
  }

  const event = input.event as RuntimeOption;
  const payloads = Array.isArray(event.batch) ? event.batch : [event];
  for (const candidate of payloads) {
    if (!candidate || typeof candidate !== 'object') continue;
    const payload = candidate as RuntimeOption;
    if (!eventTargetsSystemNavigator(payload, context)) continue;

    const eventStart = eventSourceIndex(
      payload.startValue,
      payload.start,
      context.categoryCount,
    );
    const eventEnd = eventSourceIndex(
      payload.endValue,
      payload.end,
      context.categoryCount,
    );
    if (eventStart === undefined && eventEnd === undefined) continue;

    const fallbackStart = optionalFiniteNumber(context.navigator.startValue);
    const fallbackEnd = optionalFiniteNumber(context.navigator.endValue);
    const rawStart = eventStart ?? fallbackStart;
    const rawEnd = eventEnd ?? fallbackEnd;
    if (rawStart === undefined || rawEnd === undefined) continue;

    const maximumIndex = context.categoryCount - 1;
    const first = Math.max(0, Math.min(maximumIndex, Math.trunc(rawStart)));
    const second = Math.max(0, Math.min(maximumIndex, Math.trunc(rawEnd)));
    const startValue = Math.min(first, second);
    const endValue = Math.max(first, second);
    const explicitFocus = optionalFiniteNumber(payload.focusValue);
    return {
      startValue,
      endValue,
      ...(explicitFocus === undefined
        ? {}
        : {
            focusValue: Math.max(
              startValue,
              Math.min(endValue, Math.trunc(explicitFocus)),
            ),
          }),
    };
  }
  return null;
}

export function focusCategoryNavigatorWindow(input: {
  option: RuntimeOption;
  previous?: CategoryWindowState | null;
  focusValue: unknown;
}): CategoryWindowState | null {
  const requestedFocus = optionalFiniteNumber(input.focusValue);
  if (requestedFocus === undefined || requestedFocus < 0) return input.previous ?? null;

  const context = systemNavigatorContext(input.option);
  const categoryCount = context?.categoryCount ?? categoryCountForOption(input.option);
  if (categoryCount <= 0) return input.previous ?? null;

  const maximumIndex = categoryCount - 1;
  const fallbackStart = optionalFiniteNumber(context?.navigator.startValue) ?? 0;
  const fallbackEnd = optionalFiniteNumber(context?.navigator.endValue) ?? maximumIndex;
  const rawStart = optionalFiniteNumber(input.previous?.startValue) ?? fallbackStart;
  const rawEnd = optionalFiniteNumber(input.previous?.endValue) ?? fallbackEnd;
  const first = Math.max(0, Math.min(maximumIndex, Math.trunc(rawStart)));
  const second = Math.max(0, Math.min(maximumIndex, Math.trunc(rawEnd)));

  return {
    startValue: Math.min(first, second),
    endValue: Math.max(first, second),
    focusValue: Math.max(0, Math.min(maximumIndex, Math.trunc(requestedFocus))),
  };
}

type RuntimeLabelLayout = ((params: RuntimeOption) => unknown) & {
  __dashboardRawLabelLayout?: (params: RuntimeOption) => unknown;
};

export function applyCategoryNavigatorRuntimeOption(
  option: RuntimeOption,
  previous?: CategoryWindowState | null,
): RuntimeOption {
  const context = systemNavigatorContext(option);
  if (!context || context.categoryCount <= 0) return option;

  const visibleCount = Math.max(
    1,
    Math.trunc(optionalFiniteNumber(context.navigator.endValue) ?? 0)
      - Math.trunc(optionalFiniteNumber(context.navigator.startValue) ?? 0)
      + 1,
  );
  const window = reconcileCategoryWindow({
    categoryCount: context.categoryCount,
    visibleCount,
    previous,
  });
  const dataZoom = optionItems(option.dataZoom).map((item, index) => (
    index === context.navigatorIndex
      ? { ...item, startValue: window.startValue, endValue: window.endValue }
      : item
  ));
  const series = optionItems(option.series).map((item) => {
    const labelLayout = item?.labelLayout as RuntimeLabelLayout | undefined;
    if (
      item?.__dashboardHorizontalBarLabelLayout !== true
      || item?.label?.position !== 'auto'
      || typeof labelLayout !== 'function'
    ) {
      return item;
    }
    const rawLabelLayout = labelLayout.__dashboardRawLabelLayout ?? labelLayout;
    const wrapped = ((params: RuntimeOption) => rawLabelLayout({
      ...params,
      dataIndex: Math.max(
        0,
        Math.min(
          context.categoryCount - 1,
          window.startValue + Math.max(0, Math.trunc(optionalFiniteNumber(params?.dataIndex) ?? 0)),
        ),
      ),
    })) as RuntimeLabelLayout;
    Object.defineProperty(wrapped, '__dashboardRawLabelLayout', { value: rawLabelLayout });
    return { ...item, labelLayout: wrapped };
  });

  return { ...option, dataZoom, series };
}

export function reconcileCategoryWindow(input: {
  categoryCount: number;
  visibleCount: number;
  previous?: CategoryWindowState | null;
}): ReconciledCategoryWindow {
  const categoryCount = Math.trunc(nonNegativeNumber(input.categoryCount));
  if (categoryCount === 0) {
    return { startValue: 0, endValue: -1, anchor: 'start' };
  }

  const visibleCount = Math.min(
    categoryCount,
    Math.max(1, Math.trunc(nonNegativeNumber(input.visibleCount))),
  );
  const maximumStart = categoryCount - visibleCount;
  const previous = input.previous;
  if (!previous) {
    return { startValue: 0, endValue: visibleCount - 1, anchor: 'start' };
  }

  const rawStart = sourceIndex(previous.startValue, 0);
  const rawEnd = sourceIndex(previous.endValue, rawStart);
  const first = Math.min(categoryCount - 1, Math.max(0, rawStart));
  const second = Math.min(categoryCount - 1, Math.max(0, rawEnd));
  const previousStart = Math.min(first, second);
  const previousEnd = Math.max(first, second);
  const focusValue = optionalFiniteNumber(previous.focusValue);
  const hasFocus = focusValue !== undefined;
  const anchor: CategoryWindowAnchor = hasFocus
    ? 'focus'
    : previousStart === 0
      ? 'start'
      : previousEnd === categoryCount - 1
        ? 'end'
        : 'center';

  if (previousEnd - previousStart + 1 === visibleCount) {
    return { startValue: previousStart, endValue: previousEnd, anchor };
  }

  if (anchor === 'start') {
    return { startValue: 0, endValue: visibleCount - 1, anchor };
  }
  if (anchor === 'end') {
    return { startValue: maximumStart, endValue: categoryCount - 1, anchor };
  }

  const proposedStart = anchor === 'focus'
    ? Math.min(
        categoryCount - 1,
        Math.max(0, Math.trunc(focusValue as number)),
      ) - Math.floor((visibleCount - 1) / 2)
    : Math.round((previousStart + previousEnd - visibleCount + 1) / 2);
  const startValue = Math.min(
    maximumStart,
    Math.max(0, proposedStart),
  );
  return {
    startValue,
    endValue: startValue + visibleCount - 1,
    anchor,
  };
}

export function buildCategoryNavigator(input: CategoryNavigatorInput): CategoryNavigator {
  const horizontalBar = input.chartType === 'horizontalBar';
  const count = Math.trunc(nonNegativeNumber(input.categoryCount));
  const band = horizontalBar ? 18 : 28;
  const orientation = horizontalBar ? 'vertical' : 'horizontal';
  const dimensionsValid = Number.isFinite(input.plotWidth)
    && input.plotWidth > 0
    && Number.isFinite(input.plotHeight)
    && input.plotHeight > 0;
  if (!dimensionsValid) {
    return { enabled: false, orientation, visibleCount: count, band: 0 };
  }

  const axisLength = nonNegativeNumber(horizontalBar ? input.plotHeight : input.plotWidth);
  const rawMinimumSlot = Math.max(1, nonNegativeNumber(input.minimumCategorySpan));
  const minimumSlot = rawMinimumSlot;
  const axisCapacity = Math.max(1, Math.floor(axisLength / minimumSlot));
  const labelPacking = resolveCategoryValueLabelPacking({
    plotWidth: input.plotWidth,
    plotHeight: input.plotHeight,
    labelWidth: input.longestValueLabelWidth,
    labelHeight: input.labelHeight ?? 0,
    seriesCount: input.seriesCount ?? 1,
    visible: input.valueLabelsVisible === true && !horizontalBar,
  });
  const sharedMaximumVisibleCount = Number.isFinite(Number(input.maximumVisibleCount))
    ? Math.max(1, Math.trunc(Number(input.maximumVisibleCount)))
    : Number.POSITIVE_INFINITY;
  const capacity = Math.min(axisCapacity, labelPacking.capacity, sharedMaximumVisibleCount);
  const minimumVisibleCount = Math.max(
    1,
    Math.min(count || 1, Math.trunc(nonNegativeNumber(input.minimumVisibleCategories ?? 1))),
  );
  const visibleCount = count > 0
    ? Math.min(count, Math.max(Math.min(minimumVisibleCount, capacity), capacity))
    : 0;
  const enabled = supportedChartTypes.has(input.chartType)
    && count > visibleCount;

  if (!enabled) {
    return { enabled: false, orientation, visibleCount: count, band: 0 };
  }

  const option: CategoryNavigatorOption = horizontalBar
    ? {
      id: DASHBOARD_CATEGORY_NAVIGATOR_ID,
      type: 'slider',
      orient: 'vertical',
      yAxisIndex: 0,
      right: 1,
      top: 4,
      bottom: 4,
      width: band,
      startValue: 0,
      endValue: visibleCount - 1,
      zoomLock: true,
      filterMode: 'filter',
      showDataShadow: false,
      showDetail: false,
      handleSize: '80%',
      brushSelect: false,
      realtime: true,
    }
    : {
      id: DASHBOARD_CATEGORY_NAVIGATOR_ID,
      type: 'slider',
      orient: 'horizontal',
      xAxisIndex: 0,
      left: 8,
      right: 8,
      bottom: 1,
      height: band,
      startValue: 0,
      endValue: visibleCount - 1,
      zoomLock: true,
      filterMode: 'filter',
      showDataShadow: false,
      showDetail: false,
      handleSize: '80%',
      brushSelect: false,
      realtime: true,
    };

  return { enabled: true, orientation, visibleCount, band, option };
}
