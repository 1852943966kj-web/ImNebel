export type CartesianLabelLayoutParams = {
  dataIndex?: number;
  seriesIndex?: number;
  rect?: { x?: number; y?: number; width?: number; height?: number };
  labelRect?: { x?: number; y?: number; width?: number; height?: number };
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
  align: 'center';
  verticalAlign: 'middle';
  labelLinePoints?: number[][];
};

type LayoutSeries = {
  seriesIndex: number;
  type: 'bar' | 'line';
  orientation?: 'horizontal' | 'vertical';
};

function finite(value: unknown, fallback = 0): number {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function clamp(value: number, minimum: number, maximum: number): number {
  if (maximum < minimum) return minimum;
  return Math.max(minimum, Math.min(maximum, value));
}

export function estimateCartesianLabelTextWidth(text: unknown, fontSize: number): number {
  return [...String(text ?? '')].reduce((width, character) => (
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
  const baseFontSize = Math.max(6, finite(input.fontSize, 12));
  const minimumFontSize = Math.max(6, Math.min(baseFontSize, finite(input.minimumFontSize, 6)));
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
      const placedWidth = Math.min(measuredWidth, containerWidth);
      const placedHeight = Math.min(measuredHeight, containerHeight);
      const availableSideClearance = Math.max(0, containerWidth - placedWidth);
      const requestedSideClearance = requestedLeftClearance + requestedRightClearance;
      const sideClearanceScale = requestedSideClearance > availableSideClearance
        ? availableSideClearance / requestedSideClearance
        : 1;
      const isLeftBoundary = markCenterX <= originX + categorySlotWidth;
      const isRightBoundary = markCenterX >= originX + containerWidth - categorySlotWidth;
      const leftClearance = orientation === 'horizontal' || !isLeftBoundary
        ? 0
        : requestedLeftClearance * sideClearanceScale;
      const rightClearance = orientation === 'horizontal' || !isRightBoundary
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

      const horizontalMarkCenterY = finite(rect.y) + finite(rect.height) / 2;
      const laneStep = placedHeight + 1;
      const maximumLaneIndex = seriesCount - 1;
      const laneIndex = Math.min(maximumLaneIndex, seriesIndex);
      const maximumTop = originY + containerHeight - placedHeight;
      const maximumChannelBase = maximumTop - maximumLaneIndex * laneStep;
      const topClearance = clamp(requestedTopClearance, 0, Math.max(0, maximumChannelBase - originY));
      const verticalMinimumTop = originY + topClearance;
      const channelBase = clamp(verticalMinimumTop, originY, maximumChannelBase);
      const verticalTop = clamp(channelBase + laneIndex * laneStep, verticalMinimumTop, maximumTop);
      const top = orientation === 'horizontal'
        ? clamp(horizontalMarkCenterY - placedHeight / 2, originY, originY + containerHeight - placedHeight)
        : clamp(verticalTop, verticalMinimumTop, maximumTop);
      const resolvedX = orientation === 'horizontal'
        ? clamp(markCenterX, originX + placedWidth / 2, originX + containerWidth - placedWidth / 2)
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
        labelLinePoints: orientation === 'horizontal'
          ? undefined
          : [
              [markCenterX, anchorY],
              [(markCenterX + resolvedX) / 2, (anchorY + labelCenterY) / 2],
              [resolvedX, labelCenterY],
            ],
      };
    };
  }

  return { layoutForSeries, categorySlotWidth };
}
