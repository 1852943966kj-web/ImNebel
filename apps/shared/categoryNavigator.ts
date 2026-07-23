export const DASHBOARD_CATEGORY_NAVIGATOR_ID = 'dashboard-category-navigator';

export type CategoryNavigatorInput = {
  chartType: string;
  categoryCount: number;
  plotWidth: number;
  plotHeight: number;
  longestValueLabelWidth: number;
  minimumCategorySpan: number;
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

export type ReconciledCategoryWindow = {
  startValue: number;
  endValue: number;
  anchor: CategoryWindowAnchor;
};

const supportedChartTypes = new Set(['bar', 'horizontalBar', 'line', 'area', 'combo']);

function nonNegativeNumber(value: number) {
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

function sourceIndex(value: unknown, fallback: number): number {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? Math.trunc(numeric) : fallback;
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

  const previousStart = Math.min(
    categoryCount - 1,
    Math.max(0, sourceIndex(previous.startValue, 0)),
  );
  const previousEnd = Math.min(
    categoryCount - 1,
    Math.max(previousStart, sourceIndex(previous.endValue, previousStart)),
  );
  const hasFocus = Number.isFinite(Number(previous.focusValue));
  const anchor: CategoryWindowAnchor = hasFocus
    ? 'focus'
    : previousStart === 0
      ? 'start'
      : previousEnd === categoryCount - 1
        ? 'end'
        : 'center';

  if (anchor === 'start') {
    return { startValue: 0, endValue: visibleCount - 1, anchor };
  }
  if (anchor === 'end') {
    return { startValue: maximumStart, endValue: categoryCount - 1, anchor };
  }

  const anchorValue = anchor === 'focus'
    ? Math.min(categoryCount - 1, Math.max(0, sourceIndex(previous.focusValue, previousStart)))
    : Math.round((previousStart + previousEnd) / 2);
  const startValue = Math.min(
    maximumStart,
    Math.max(0, anchorValue - Math.floor((visibleCount - 1) / 2)),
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
  const band = horizontalBar ? 18 : 20;
  const orientation = horizontalBar ? 'vertical' : 'horizontal';
  const dimensionsValid = Number.isFinite(input.plotWidth)
    && input.plotWidth > 0
    && Number.isFinite(input.plotHeight)
    && input.plotHeight > 0;
  if (!dimensionsValid) {
    return { enabled: false, orientation, visibleCount: count, band: 0 };
  }

  const axisLength = nonNegativeNumber(horizontalBar ? input.plotHeight : input.plotWidth);
  const minimumSlot = Math.max(1, nonNegativeNumber(input.minimumCategorySpan));
  const capacity = Math.max(1, Math.floor(axisLength / minimumSlot));
  const visibleCount = count > 0 ? Math.min(count, Math.max(1, capacity)) : 0;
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
      brushSelect: false,
      realtime: true,
    };

  return { enabled: true, orientation, visibleCount, band, option };
}
