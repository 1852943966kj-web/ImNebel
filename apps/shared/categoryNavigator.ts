export const DASHBOARD_CATEGORY_NAVIGATOR_ID = 'dashboard-category-navigator';

export type CategoryNavigatorInput = {
  chartType: string;
  categoryCount: number;
  plotWidth: number;
  plotHeight: number;
  longestCategoryWidth: number;
  longestValueLabelWidth: number;
  labelHeight: number;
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

const supportedChartTypes = new Set(['bar', 'horizontalBar', 'line', 'area', 'combo']);
const BOUNDARY_CLEARANCE_SLOT_SHARE = 2 / 3;

function nonNegativeNumber(value: number) {
  return Number.isFinite(value) ? Math.max(0, value) : 0;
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
  const usableAxisLength = Math.max(
    0,
    axisLength - band,
  );
  const minimumSlot = horizontalBar
    ? Math.max(26, nonNegativeNumber(input.labelHeight) * 2.4)
    : Math.max(
      32,
      nonNegativeNumber(input.longestCategoryWidth) + 10,
      nonNegativeNumber(input.longestValueLabelWidth) * 1.15,
    );
  const baseCapacity = Math.floor(usableAxisLength / minimumSlot);
  const boundaryMinimumSlot = horizontalBar
    ? minimumSlot
    : Math.max(
      minimumSlot,
      nonNegativeNumber(input.longestValueLabelWidth)
        + nonNegativeNumber(input.leftBoundaryClearance ?? 0) * BOUNDARY_CLEARANCE_SLOT_SHARE,
      nonNegativeNumber(input.longestValueLabelWidth)
        + nonNegativeNumber(input.rightBoundaryClearance ?? 0) * BOUNDARY_CLEARANCE_SLOT_SHARE,
  );
  const boundaryCapacity = Math.floor(axisLength / boundaryMinimumSlot);
  const capacity = Math.min(baseCapacity, boundaryCapacity);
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
