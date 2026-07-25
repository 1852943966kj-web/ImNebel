import { CHART_FONT_FAMILY } from './chartGeometry';

export type CartesianLabelLayoutParams = {
  dataIndex?: number;
  seriesIndex?: number;
  rect?: { x?: number; y?: number; width?: number; height?: number };
  labelRect?: { x?: number; y?: number; width?: number; height?: number };
};

export type HorizontalBarLabelPlacement = {
  placement: 'outside-end' | 'inside-end' | 'safe-band';
  x: number;
  y: number;
  align: 'left' | 'right';
  verticalAlign: 'middle';
};

export type HorizontalBarLabelHost = 'bar' | 'surface';

export type HorizontalBarDatumPlacement = HorizontalBarLabelPlacement & {
  host: HorizontalBarLabelHost;
  labelWidth: number;
  labelHeight: number;
};

export type HorizontalBarLabelInput = {
  rect: { x: number; y: number; width: number; height: number };
  labelRect: { width: number; height: number };
  plot: { left: number; right: number; top: number; bottom: number };
  distance: number;
  value?: unknown;
};

export type CartesianLabelLayoutResult = {
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  dx: number;
  dy: number;
  hideOverlap: false;
  align: 'center' | 'left' | 'right';
  verticalAlign: 'middle';
  placement?: HorizontalBarLabelPlacement['placement'];
  labelLinePoints?: number[][];
};

type LayoutSeries = {
  seriesIndex: number;
  type: 'bar' | 'line';
  orientation?: 'horizontal' | 'vertical';
  values?: unknown[];
  labelDistance?: number;
  horizontalPlacement?: (dataIndex: number) => HorizontalBarDatumPlacement;
};

const MINIMUM_CARTESIAN_LABEL_FONT_SIZE = 9;

function finite(value: unknown, fallback = 0): number {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function clamp(value: number, minimum: number, maximum: number): number {
  if (maximum < minimum) return minimum;
  return Math.max(minimum, Math.min(maximum, value));
}

export function resolveHorizontalBarLabelPlacement(
  input: HorizontalBarLabelInput,
): HorizontalBarLabelPlacement {
  const plotLeft = Math.min(finite(input.plot.left), finite(input.plot.right));
  const plotRight = Math.max(finite(input.plot.left), finite(input.plot.right));
  const plotTop = Math.min(finite(input.plot.top), finite(input.plot.bottom));
  const plotBottom = Math.max(finite(input.plot.top), finite(input.plot.bottom));
  const plotWidth = Math.max(0, plotRight - plotLeft);
  const plotHeight = Math.max(0, plotBottom - plotTop);
  const rectX = finite(input.rect.x);
  const rectRight = rectX + finite(input.rect.width);
  const barLeft = Math.min(rectX, rectRight);
  const barRight = Math.max(rectX, rectRight);
  const rectY = finite(input.rect.y);
  const rectBottom = rectY + finite(input.rect.height);
  const labelWidth = Math.max(0, finite(input.labelRect.width));
  const labelHeight = Math.max(0, finite(input.labelRect.height));
  const distance = Math.max(0, finite(input.distance));
  const numericValue = Number(input.value);
  const positive = input.value === undefined || !Number.isFinite(numericValue) || numericValue >= 0;
  const end = positive ? barRight : barLeft;
  const outsideFits = positive
    ? end + distance + labelWidth <= plotRight
    : end - distance - labelWidth >= plotLeft;
  const visibleBarLeft = clamp(barLeft, plotLeft, plotRight);
  const visibleBarRight = clamp(barRight, plotLeft, plotRight);
  const insideFits = positive
    ? end - distance - labelWidth >= visibleBarLeft && end - distance <= visibleBarRight
    : end + distance >= visibleBarLeft && end + distance + labelWidth <= visibleBarRight;
  const y = labelHeight <= plotHeight
    ? clamp(
        (Math.min(rectY, rectBottom) + Math.max(rectY, rectBottom)) / 2,
        plotTop + labelHeight / 2,
        plotBottom - labelHeight / 2,
      )
    : (plotTop + plotBottom) / 2;

  if (outsideFits) {
    return {
      placement: 'outside-end',
      x: positive ? end + distance : end - distance,
      y,
      align: positive ? 'left' : 'right',
      verticalAlign: 'middle',
    };
  }

  if (insideFits) {
    return {
      placement: 'inside-end',
      x: positive
        ? clamp(end - distance, plotLeft + labelWidth, plotRight)
        : clamp(end + distance, plotLeft, plotRight - labelWidth),
      y,
      align: positive ? 'right' : 'left',
      verticalAlign: 'middle',
    };
  }

  return {
    placement: 'safe-band',
    x: positive ? plotRight : plotLeft,
    y,
    align: positive ? 'right' : 'left',
    verticalAlign: 'middle',
  };
}

export function createHorizontalBarDatumPlacementContract(input: {
  plot: { left: number; right: number; top: number; bottom: number };
  extent: { min: number; max: number };
  valuesBySeries: unknown[][];
  labelWidthsBySeries: number[][];
  labelHeightsBySeries: number[][];
  distance: number;
}) {
  const plotLeft = Math.min(finite(input.plot.left), finite(input.plot.right));
  const plotRight = Math.max(finite(input.plot.left), finite(input.plot.right));
  const plotTop = Math.min(finite(input.plot.top), finite(input.plot.bottom));
  const plotBottom = Math.max(finite(input.plot.top), finite(input.plot.bottom));
  const rawMinimum = finite(input.extent.min);
  const rawMaximum = finite(input.extent.max);
  const extentMinimum = Math.min(rawMinimum, rawMaximum);
  const extentMaximum = Math.max(rawMinimum, rawMaximum);
  const extentSpan = Math.max(Number.EPSILON, extentMaximum - extentMinimum);
  const coordinate = (value: unknown) => {
    const numeric = Number(value);
    const resolved = Number.isFinite(numeric) ? numeric : 0;
    return plotLeft + ((resolved - extentMinimum) / extentSpan) * (plotRight - plotLeft);
  };
  const zero = coordinate(0);
  const decisions = input.valuesBySeries.map((values, seriesIndex) => values.map((value, dataIndex) => {
    const end = coordinate(value);
    const placement = resolveHorizontalBarLabelPlacement({
      rect: {
        x: Math.min(zero, end),
        y: plotTop,
        width: Math.abs(end - zero),
        height: Math.max(1, plotBottom - plotTop),
      },
      labelRect: {
        width: Math.max(1, finite(input.labelWidthsBySeries[seriesIndex]?.[dataIndex])),
        height: Math.max(1, finite(input.labelHeightsBySeries[seriesIndex]?.[dataIndex])),
      },
      plot: { left: plotLeft, right: plotRight, top: plotTop, bottom: plotBottom },
      distance: Math.max(0, finite(input.distance)),
      value,
    });
    return {
      ...placement,
      host: placement.placement === 'inside-end' ? 'bar' : 'surface',
      labelWidth: Math.max(1, finite(input.labelWidthsBySeries[seriesIndex]?.[dataIndex])),
      labelHeight: Math.max(1, finite(input.labelHeightsBySeries[seriesIndex]?.[dataIndex])),
    } satisfies HorizontalBarDatumPlacement;
  }));

  return {
    resolve(seriesIndex: number, dataIndex: number): HorizontalBarDatumPlacement {
      const series = decisions[Math.max(0, Math.trunc(finite(seriesIndex)))] || decisions[0] || [];
      return series[Math.max(0, Math.trunc(finite(dataIndex)))] || {
        placement: 'safe-band',
        host: 'surface',
        labelWidth: 1,
        labelHeight: 1,
        x: plotRight,
        y: (plotTop + plotBottom) / 2,
        align: 'right',
        verticalAlign: 'middle',
      };
    },
    maximumSafeLabelsPerCategory: Math.max(
      0,
      ...Array.from({ length: Math.max(0, ...decisions.map((series) => series.length)) }, (_, dataIndex) => (
        decisions.reduce((count, series) => (
          count + (series[dataIndex]?.placement === 'safe-band' ? 1 : 0)
        ), 0)
      )),
    ),
    maximumSafeLabelHeight: Math.max(
      0,
      ...decisions.flatMap((series) => series
        .filter((decision) => decision.placement === 'safe-band')
        .map((decision) => decision.labelHeight)),
    ),
  };
}

export function estimateCartesianLabelTextWidth(
  text: unknown,
  fontSize: number,
  fontFamily = CHART_FONT_FAMILY,
  measureText?: (text: string, fontSize: number, fontFamily: string) => number,
): number {
  const normalizedText = String(text ?? '');
  if (measureText) {
    return Math.max(0, finite(measureText(normalizedText, fontSize, fontFamily)));
  }
  return [...normalizedText].reduce((width, character) => (
    width + (/^[\x00-\xff]$/.test(character) ? fontSize * 0.62 : fontSize)
  ), 0);
}

export function createCartesianLabelLayoutSolver(input: {
  width: number;
  height: number;
  originX?: number;
  originY?: number;
  categoryCount: number;
  seriesCount: number;
  estimatedLabelWidth?: number;
  estimatedLabelHeight?: number;
  fontSize?: number;
  minimumFontSize?: number;
  topClearance?: number;
  leftClearance?: number;
  rightClearance?: number;
}) {
  const originX = finite(input.originX);
  const originY = finite(input.originY);
  const containerWidth = Math.max(1, finite(input.width, 360));
  const containerHeight = Math.max(1, finite(input.height, 240));
  const categoryCount = Math.max(1, Math.trunc(finite(input.categoryCount, 1)));
  const seriesCount = Math.max(1, Math.trunc(finite(input.seriesCount, 1)));
  const categorySlotWidth = containerWidth / categoryCount;
  const baseFontSize = Math.max(
    MINIMUM_CARTESIAN_LABEL_FONT_SIZE,
    finite(input.fontSize, 12),
  );
  const minimumFontSize = Math.max(
    MINIMUM_CARTESIAN_LABEL_FONT_SIZE,
    Math.min(
      baseFontSize,
      finite(input.minimumFontSize, MINIMUM_CARTESIAN_LABEL_FONT_SIZE),
    ),
  );
  const estimatedLabelWidth = Math.max(0, finite(input.estimatedLabelWidth));
  const estimatedLabelHeight = Math.max(0, finite(input.estimatedLabelHeight));
  const requestedTopClearance = Math.max(0, finite(input.topClearance));
  const requestedLeftClearance = Math.max(0, finite(input.leftClearance));
  const requestedRightClearance = Math.max(0, finite(input.rightClearance));

  function responsiveScale() {
    const slotFontSize = categorySlotWidth * 0.82;
    const estimatedTextScale = estimatedLabelWidth > 0
      ? (categorySlotWidth * 0.96) / estimatedLabelWidth
      : 1;
    const horizontalScale = Math.min(slotFontSize / baseFontSize, estimatedTextScale);
    const laneCount = Math.max(1, Math.min(seriesCount + 1, 4));
    const verticalScale = estimatedLabelHeight > 0
      ? containerHeight / (estimatedLabelHeight * laneCount)
      : 1;
    return Math.max(minimumFontSize / baseFontSize, Math.min(1, horizontalScale, verticalScale));
  }

  const scale = responsiveScale();

  function layoutForSeries(series: LayoutSeries) {
    const resolvedSeriesIndex = Math.max(0, Math.trunc(finite(series.seriesIndex)));
    const type = series.type === 'line' ? 'line' : 'bar';
    const orientation = series.orientation === 'horizontal' ? 'horizontal' : 'vertical';
    return (params: CartesianLabelLayoutParams): CartesianLabelLayoutResult => {
      const rawDataIndex = Math.max(0, Math.trunc(finite(params?.dataIndex, 0)));
      const dataIndex = Math.min(categoryCount - 1, rawDataIndex);
      const seriesIndex = Math.max(0, Math.trunc(finite(params?.seriesIndex, resolvedSeriesIndex)));
      const rect = params?.rect || {};
      const labelRect = params?.labelRect || {};
      const sourceWidth = Math.max(0, finite(labelRect.width));
      const sourceHeight = Math.max(0, finite(labelRect.height));
      const appliedScale = Math.max(minimumFontSize / baseFontSize, Math.min(1, scale));
      const fontSize = Math.max(minimumFontSize, baseFontSize * appliedScale);
      const measuredWidth = sourceWidth > 0
        ? sourceWidth * (fontSize / Math.max(1, baseFontSize))
        : Math.max(1, estimatedLabelWidth * (fontSize / Math.max(1, baseFontSize)));
      const measuredHeight = sourceHeight > 0
        ? sourceHeight * (fontSize / Math.max(1, baseFontSize))
        : Math.max(1, estimatedLabelHeight * (fontSize / Math.max(1, baseFontSize)));

      const rawMarkCenterX = Number.isFinite(Number(rect.x))
        ? finite(rect.x) + finite(rect.width) / 2
        : originX + (dataIndex + 0.5) * categorySlotWidth;
      const markCenterX = clamp(rawMarkCenterX, originX, originX + containerWidth);
      const neighborhoodMeasurementSafety = Math.min(2, categorySlotWidth * 0.02);
      const neighborhoodRadius = Math.max(0, categorySlotWidth * 0.48 - neighborhoodMeasurementSafety);
      const neighborhoodLeft = markCenterX - neighborhoodRadius;
      const neighborhoodRight = markCenterX + neighborhoodRadius;
      const placedWidth = orientation === 'horizontal'
        ? measuredWidth
        : Math.min(measuredWidth, containerWidth);
      const placedHeight = orientation === 'horizontal'
        ? measuredHeight
        : Math.min(measuredHeight, containerHeight);
      if (orientation === 'horizontal') {
        const laneStep = placedHeight;
        const laneOffset = seriesIndex - (seriesCount - 1) / 2;
        const barCenterY = finite(rect.y, originY) + finite(rect.height) / 2;
        const categorySlotHeight = containerHeight / categoryCount;
        const categorySlotIndex = clamp(
          Math.floor((barCenterY - originY) / Math.max(1, categorySlotHeight)),
          0,
          categoryCount - 1,
        );
        const categoryCenterY = originY + (categorySlotIndex + 0.5) * categorySlotHeight;
        const placement = series.horizontalPlacement?.(rawDataIndex) ?? resolveHorizontalBarLabelPlacement({
          rect: {
            x: finite(rect.x, originX),
            y: finite(rect.y, originY),
            width: finite(rect.width),
            height: finite(rect.height),
          },
          labelRect: { width: placedWidth, height: placedHeight },
          plot: {
            left: originX,
            right: originX + containerWidth,
            top: originY,
            bottom: originY + containerHeight,
          },
          distance: Math.max(0, finite(series.labelDistance, 4)),
          value: series.values?.[rawDataIndex],
        });
        const contractLabelWidth = 'labelWidth' in placement
          ? finite(placement.labelWidth, placedWidth)
          : placedWidth;
        const contractLabelHeight = 'labelHeight' in placement
          ? finite(placement.labelHeight, placedHeight)
          : placedHeight;
        const scaledSourceWidth = Math.max(
          placedWidth,
          contractLabelWidth * (fontSize / Math.max(1, baseFontSize)),
        );
        const safeWrappedLineCount = scaledSourceWidth > placedWidth + 0.5
          ? Math.ceil(scaledSourceWidth / Math.max(1, placedWidth)) + 1
          : 1;
        const safeLabelHeight = Math.max(
          placedHeight,
          safeWrappedLineCount * fontSize,
          contractLabelHeight * (fontSize / Math.max(1, baseFontSize)),
        );
        const safeLaneIndex = Math.floor(seriesIndex / 2);
        const safeLaneAtTop = seriesIndex % 2 === 0;
        const safeLaneY = seriesCount > 1
          ? categoryCenterY + laneOffset * laneStep
          : safeLabelHeight > categorySlotHeight
          ? categoryCenterY
          : safeLaneAtTop
            ? originY + categorySlotIndex * categorySlotHeight + (safeLaneIndex + 0.5) * safeLabelHeight
            : originY + (categorySlotIndex + 1) * categorySlotHeight - (safeLaneIndex + 0.5) * safeLabelHeight;
        const boundedHeight = placement.placement === 'safe-band' ? safeLabelHeight : placedHeight;
        const minimumLabelCenterY = originY + boundedHeight / 2;
        const maximumLabelCenterY = originY + containerHeight - boundedHeight / 2;
        const boundedLabelY = (value: number) => minimumLabelCenterY <= maximumLabelCenterY
          ? clamp(value, minimumLabelCenterY, maximumLabelCenterY)
          : originY + containerHeight / 2;
        return {
          ...placement,
          y: placement.placement === 'safe-band'
            ? boundedLabelY(safeLaneY)
            : boundedLabelY(
              categoryCenterY + laneOffset * laneStep,
            ),
          width: placedWidth,
          height: boundedHeight,
          fontSize,
          dx: 0,
          dy: 0,
          hideOverlap: false,
          labelLinePoints: undefined,
        };
      }
      const availableSideClearance = Math.max(0, containerWidth - placedWidth);
      const requestedSideClearance = requestedLeftClearance + requestedRightClearance;
      const sideClearanceScale = requestedSideClearance > availableSideClearance
        ? availableSideClearance / requestedSideClearance
        : 1;
      const isLeftBoundary = markCenterX <= originX + categorySlotWidth;
      const isRightBoundary = markCenterX >= originX + containerWidth - categorySlotWidth;
      const leftClearance = !isLeftBoundary
        ? 0
        : requestedLeftClearance * sideClearanceScale;
      const rightClearance = !isRightBoundary
        ? 0
        : requestedRightClearance * sideClearanceScale;
      const plotCenterMin = originX + placedWidth / 2;
      const plotCenterMax = originX + containerWidth - placedWidth / 2;
      const hardCenterMin = Math.max(plotCenterMin, neighborhoodLeft);
      const hardCenterMax = Math.min(plotCenterMax, neighborhoodRight);
      const clearedCenterMin = Math.max(hardCenterMin, originX + leftClearance + placedWidth / 2);
      const clearedCenterMax = Math.min(
        hardCenterMax,
        originX + containerWidth - rightClearance - placedWidth / 2,
      );
      const labelCenterX = hardCenterMin > hardCenterMax
        // A label can be wider than its category slot. The plot boundary remains absolute.
        ? clamp(markCenterX, plotCenterMin, plotCenterMax)
        : clearedCenterMin <= clearedCenterMax
          ? clamp(markCenterX, clearedCenterMin, clearedCenterMax)
          : clamp(markCenterX, hardCenterMin, hardCenterMax);
      const x = labelCenterX;

      const laneStep = placedHeight + 1;
      const maximumLaneIndex = seriesCount - 1;
      const laneIndex = Math.min(maximumLaneIndex, seriesIndex);
      const maximumTop = originY + containerHeight - placedHeight;
      const maximumChannelBase = maximumTop - maximumLaneIndex * laneStep;
      const topClearance = clamp(requestedTopClearance, 0, Math.max(0, maximumChannelBase - originY));
      const verticalMinimumTop = originY + topClearance;
      const channelBase = clamp(verticalMinimumTop, originY, maximumChannelBase);
      const availableLaneRows = Math.max(
        1,
        Math.floor((containerHeight - topClearance + 1) / Math.max(1, laneStep)),
      );
      const laneRow = laneIndex % availableLaneRows;
      const laneColumn = Math.floor(laneIndex / availableLaneRows);
      const verticalTop = clamp(channelBase + laneRow * laneStep, verticalMinimumTop, maximumTop);
      const top = clamp(verticalTop, verticalMinimumTop, maximumTop);
      const resolvedX = laneColumn === 0
        ? x
        : laneColumn % 2 === 1
          ? (laneIndex % 2 === 0 ? plotCenterMax : plotCenterMin)
          : x;
      const labelCenterY = top + placedHeight / 2;
      const anchorY = Number.isFinite(Number(rect.y)) ? finite(rect.y) : top;

      return {
        x: resolvedX,
        y: labelCenterY,
        width: placedWidth,
        height: placedHeight,
        fontSize,
        dx: 0,
        dy: 0,
        hideOverlap: false,
        align: 'center',
        verticalAlign: 'middle',
        labelLinePoints: [
          [markCenterX, anchorY],
          [(markCenterX + resolvedX) / 2, (anchorY + labelCenterY) / 2],
          [resolvedX, labelCenterY],
        ],
      };
    };
  }

  return { layoutForSeries, categorySlotWidth };
}
