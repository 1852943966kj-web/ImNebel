import { CHART_FONT_FAMILY } from './chartGeometry';

export type CartesianLabelLayoutParams = {
  dataIndex?: number;
  sourceDataIndex?: number;
  rawDataIndex?: number;
  rawIndex?: number;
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
  labelTexts?: string[];
  labelDistance?: number;
  horizontalPlacement?: (dataIndex: number) => HorizontalBarLabelPlacement;
};

type LabelBounds = { x: number; y: number; width: number; height: number };

const MINIMUM_CARTESIAN_LABEL_FONT_SIZE = 9;

function finite(value: unknown, fallback = 0): number {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function clamp(value: number, minimum: number, maximum: number): number {
  if (maximum < minimum) return minimum;
  return Math.max(minimum, Math.min(maximum, value));
}

export function isRenderableCartesianValue(value: unknown): boolean {
  if (value === null || value === undefined || value === '') return false;
  return Number.isFinite(Number(value));
}

function boundsFromCenter(centerX: number, centerY: number, width: number, height: number): LabelBounds {
  return {
    x: centerX - width / 2,
    y: centerY - height / 2,
    width,
    height,
  };
}

function paddedBounds(bounds: LabelBounds, padding: number): LabelBounds {
  return {
    x: bounds.x - padding,
    y: bounds.y - padding,
    width: bounds.width + padding * 2,
    height: bounds.height + padding * 2,
  };
}

function boundsOverlap(left: LabelBounds, right: LabelBounds, tolerance = 0.5): boolean {
  const overlapWidth = Math.min(left.x + left.width, right.x + right.width) - Math.max(left.x, right.x);
  const overlapHeight = Math.min(left.y + left.height, right.y + right.height) - Math.max(left.y, right.y);
  return overlapWidth > tolerance && overlapHeight > tolerance;
}

export function equivalentLabelValue(left: unknown, right: unknown): boolean {
  if (left == null || right == null) return left == null && right == null;
  const leftNumber = Number(left);
  const rightNumber = Number(right);
  if (Number.isFinite(leftNumber) && Number.isFinite(rightNumber)) {
    const scale = Math.max(1, Math.abs(leftNumber), Math.abs(rightNumber));
    return Math.abs(leftNumber - rightNumber) <= scale * 1e-9;
  }
  return String(left) === String(right);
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

export function verticalLineGuideCollisionCandidate(input: {
  currentCenterX?: unknown;
  currentCenterY: unknown;
  priorCenterX?: unknown;
  priorCenterY: unknown;
  currentLabelWidth?: unknown;
  priorLabelWidth?: unknown;
  currentLabelHeight?: unknown;
  priorLabelHeight?: unknown;
  labelWidth?: unknown;
  labelHeight: unknown;
  containerHeight: unknown;
  seriesCount: unknown;
}): boolean {
  const currentCenterX = finite(input.currentCenterX);
  const currentCenterY = finite(input.currentCenterY, Number.NaN);
  const priorCenterX = finite(input.priorCenterX);
  const priorCenterY = finite(input.priorCenterY, Number.NaN);
  if (!Number.isFinite(currentCenterY) || !Number.isFinite(priorCenterY)) return false;
  const fallbackLabelWidth = Math.max(1, finite(input.labelWidth, 1));
  const currentLabelWidth = Math.max(1, finite(input.currentLabelWidth, fallbackLabelWidth));
  const priorLabelWidth = Math.max(1, finite(input.priorLabelWidth, fallbackLabelWidth));
  const fallbackLabelHeight = Math.max(0, finite(input.labelHeight));
  const currentLabelHeight = Math.max(0, finite(input.currentLabelHeight, fallbackLabelHeight));
  const priorLabelHeight = Math.max(0, finite(input.priorLabelHeight, fallbackLabelHeight));
  const labelHeight = Math.max(currentLabelHeight, priorLabelHeight, fallbackLabelHeight);
  const containerHeight = Math.max(1, finite(input.containerHeight, 1));
  const seriesCount = Math.max(1, Math.trunc(finite(input.seriesCount, 1)));
  const tightVerticalCapacity = containerHeight < labelHeight * (seriesCount + 2);
  const labelCollisionPadding = tightVerticalCapacity ? 0 : Math.max(1, labelHeight * 0.2);
  return boundsOverlap(
    paddedBounds(
      boundsFromCenter(currentCenterX, currentCenterY, currentLabelWidth, currentLabelHeight),
      labelCollisionPadding,
    ),
    paddedBounds(
      boundsFromCenter(priorCenterX, priorCenterY, priorLabelWidth, priorLabelHeight),
      labelCollisionPadding,
    ),
    0,
  );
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
  allSeriesValues?: unknown[][];
  allSeriesLabelCenterXs?: number[][];
  allSeriesLabelCenters?: number[][];
  allSeriesResolvedLabelCenterXs?: number[][];
  allSeriesResolvedLabelCenters?: number[][];
  allSeriesResolvedLabelWidths?: number[][];
  allSeriesResolvedLabelHeights?: number[][];
  allSeriesAxisIndexes?: number[];
  crossCategoryCollisionAware?: boolean;
}) {
  const originX = finite(input.originX);
  const originY = finite(input.originY);
  const containerWidth = Math.max(1, finite(input.width, 360));
  const containerHeight = Math.max(1, finite(input.height, 240));
  const categoryCount = Math.max(1, Math.trunc(finite(input.categoryCount, 1)));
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
  const allSeriesValues = Array.isArray(input.allSeriesValues) ? input.allSeriesValues : [];
  const allSeriesLabelCenterXs = Array.isArray(input.allSeriesLabelCenterXs) ? input.allSeriesLabelCenterXs : [];
  const allSeriesLabelCenters = Array.isArray(input.allSeriesLabelCenters) ? input.allSeriesLabelCenters : [];
  const allSeriesResolvedLabelCenterXs = Array.isArray(input.allSeriesResolvedLabelCenterXs)
    ? input.allSeriesResolvedLabelCenterXs
    : [];
  const allSeriesResolvedLabelCenters = Array.isArray(input.allSeriesResolvedLabelCenters)
    ? input.allSeriesResolvedLabelCenters
    : [];
  const allSeriesResolvedLabelWidths = Array.isArray(input.allSeriesResolvedLabelWidths)
    ? input.allSeriesResolvedLabelWidths
    : [];
  const allSeriesResolvedLabelHeights = Array.isArray(input.allSeriesResolvedLabelHeights)
    ? input.allSeriesResolvedLabelHeights
    : [];
  const allSeriesAxisIndexes = Array.isArray(input.allSeriesAxisIndexes) ? input.allSeriesAxisIndexes : [];
  const crossCategoryCollisionAware = input.crossCategoryCollisionAware === true;
  const seriesCount = Math.max(
    1,
    Math.trunc(finite(input.seriesCount, 1)),
    allSeriesValues.length,
    allSeriesLabelCenterXs.length,
    allSeriesLabelCenters.length,
    allSeriesAxisIndexes.length,
  );
  const resolvedVerticalBounds = new Map<string, LabelBounds>();
  const resolvedVerticalOccupiedBounds = new Map<string, LabelBounds>();
  const sourceIndexByRenderIndex = new Map<number, number>();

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
    const sourceIndexFromRenderedText = (
      renderDataIndex: number,
      text: unknown,
      explicitSourceIndex: unknown,
    ): number => {
      const labelTexts = Array.isArray(series.labelTexts) ? series.labelTexts : [];
      const explicitIndex = Math.trunc(finite(explicitSourceIndex, -1));
      if (explicitIndex >= 0) return explicitIndex;
      const renderedText = String(text ?? '').trim();
      if (!renderedText || labelTexts.length === 0) return renderDataIndex;
      const sharedSourceIndex = sourceIndexByRenderIndex.get(renderDataIndex);
      if (
        typeof sharedSourceIndex === 'number'
        &&
        Number.isInteger(sharedSourceIndex)
        && sharedSourceIndex >= 0
        && String(labelTexts[sharedSourceIndex] ?? '').trim() === renderedText
      ) {
        return sharedSourceIndex;
      }
      if (String(labelTexts[renderDataIndex] ?? '').trim() === renderedText) return renderDataIndex;
      const matches = labelTexts
        .map((label, index) => ({ label: String(label ?? '').trim(), index }))
        .filter((item) => item.label === renderedText);
      if (matches.length === 1 && matches[0]) return matches[0].index;
      return renderDataIndex;
    };
    return (params: CartesianLabelLayoutParams): CartesianLabelLayoutResult => {
      const renderDataIndex = Math.max(0, Math.trunc(finite(params?.dataIndex, 0)));
      const sourceDataIndex = sourceIndexFromRenderedText(
        renderDataIndex,
        (params as { text?: unknown })?.text,
        params?.sourceDataIndex ?? params?.rawDataIndex ?? params?.rawIndex,
      );
      const previousSourceDataIndex = sourceIndexByRenderIndex.get(renderDataIndex);
      if (
        previousSourceDataIndex !== undefined
        && previousSourceDataIndex !== sourceDataIndex
      ) {
        resolvedVerticalBounds.clear();
        resolvedVerticalOccupiedBounds.clear();
        sourceIndexByRenderIndex.clear();
      }
      sourceIndexByRenderIndex.set(renderDataIndex, sourceDataIndex);
      const dataIndex = Math.min(categoryCount - 1, renderDataIndex);
      const seriesIndex = Math.max(0, Math.trunc(finite(params?.seriesIndex, resolvedSeriesIndex)));
      const rect = params?.rect || {};
      const labelRect = params?.labelRect || {};
      const sourceWidth = Math.max(0, finite(labelRect.width));
      const sourceHeight = Math.max(0, finite(labelRect.height));
      const baseAppliedScale = Math.max(minimumFontSize / baseFontSize, Math.min(1, scale));
      const appliedScale = baseAppliedScale;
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
        const placement = series.horizontalPlacement?.(sourceDataIndex) ?? resolveHorizontalBarLabelPlacement({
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
          value: series.values?.[sourceDataIndex],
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
      const boundedLocalCenterX = (candidateX: number) => (
        hardCenterMin <= hardCenterMax
          ? clamp(candidateX, hardCenterMin, hardCenterMax)
          : labelCenterX
      );
      const x = labelCenterX;

      const laneStep = placedHeight + 2;
      const maximumTop = originY + containerHeight - placedHeight;
      const topClearance = clamp(requestedTopClearance, 0, Math.max(0, maximumTop - originY));
      const verticalMinimumCenter = originY + topClearance + placedHeight / 2;
      const verticalMaximumCenter = originY + containerHeight - placedHeight / 2;
      const observedCenterY = Number.isFinite(Number(labelRect.y))
        ? finite(labelRect.y) + sourceHeight / 2
        : (
            Number.isFinite(Number(rect.y))
              ? finite(rect.y)
              : originY + containerHeight / 2
          );
      const originalCenterX = x;
      const originalCenterY = verticalMinimumCenter <= verticalMaximumCenter
        ? clamp(observedCenterY, verticalMinimumCenter, verticalMaximumCenter)
        : originY + containerHeight / 2;
      const tightVerticalCapacity = containerHeight < placedHeight * (seriesCount + 2);
      const labelCollisionPadding = tightVerticalCapacity ? 0.75 : Math.max(1, placedHeight * 0.2);
      const verticalLabelKey = `${seriesIndex}:${sourceDataIndex}`;
      const buildVerticalResult = (resolvedX: number, labelCenterY: number): CartesianLabelLayoutResult => {
        const anchorY = Number.isFinite(Number(rect.y)) ? finite(rect.y) : originalCenterY;
        const displaced = Math.abs(resolvedX - markCenterX) > 0.5
          || Math.abs(labelCenterY - observedCenterY) > 0.5;
        const resolvedBounds = boundsFromCenter(resolvedX, labelCenterY, placedWidth, placedHeight);
        const rawMarkX = Number.isFinite(Number(rect.x)) ? finite(rect.x) : markCenterX;
        const rawMarkY = Number.isFinite(Number(rect.y)) ? finite(rect.y) : anchorY;
        const rawMarkRight = rawMarkX + finite(rect.width);
        const rawMarkBottom = rawMarkY + finite(rect.height);
        const associationEnvelope = paddedBounds({
          x: Math.min(rawMarkX, rawMarkRight),
          y: Math.min(rawMarkY, rawMarkBottom),
          width: Math.abs(rawMarkRight - rawMarkX),
          height: Math.abs(rawMarkBottom - rawMarkY),
        }, Math.max(2, fontSize * 0.35));
        const outsideAssociationEnvelope = (
          resolvedBounds.x + resolvedBounds.width < associationEnvelope.x - 0.5
          || resolvedBounds.x > associationEnvelope.x + associationEnvelope.width + 0.5
          || resolvedBounds.y + resolvedBounds.height < associationEnvelope.y - 0.5
          || resolvedBounds.y > associationEnvelope.y + associationEnvelope.height + 0.5
        );
        const guideEndX = clamp(
          markCenterX,
          resolvedBounds.x,
          resolvedBounds.x + resolvedBounds.width,
        );
        const guideEndY = clamp(
          anchorY,
          resolvedBounds.y,
          resolvedBounds.y + resolvedBounds.height,
        );
        const result: CartesianLabelLayoutResult = {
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
          labelLinePoints: displaced && outsideAssociationEnvelope
            ? [
                [markCenterX, anchorY],
                [(markCenterX + guideEndX) / 2, (anchorY + guideEndY) / 2],
                [guideEndX, guideEndY],
              ]
            : undefined,
        };
        resolvedVerticalBounds.set(verticalLabelKey, resolvedBounds);
        if (crossCategoryCollisionAware) {
          resolvedVerticalOccupiedBounds.set(verticalLabelKey, resolvedBounds);
        }
        return result;
      };
      const resolvedCenterXInput = allSeriesResolvedLabelCenterXs[seriesIndex]?.[sourceDataIndex];
      const resolvedCenterYInput = allSeriesResolvedLabelCenters[seriesIndex]?.[sourceDataIndex];
      const resolvedWidthInput = allSeriesResolvedLabelWidths[seriesIndex]?.[sourceDataIndex];
      const resolvedHeightInput = allSeriesResolvedLabelHeights[seriesIndex]?.[sourceDataIndex];
      const hasResolvedCenterX = Number.isFinite(Number(resolvedCenterXInput));
      const hasResolvedCenterY = Number.isFinite(Number(resolvedCenterYInput));
      const hasResolvedWidth = Number.isFinite(Number(resolvedWidthInput));
      const hasResolvedHeight = Number.isFinite(Number(resolvedHeightInput));
      const resolvedCenterMatchesCurrentGeometry = !hasResolvedCenterX
        || Math.abs(finite(resolvedCenterXInput) - originalCenterX) <= 0.5;
      const resolvedMeasurementTolerance = 2;
      const resolvedLaneCapacitySlack = Math.max(0, containerHeight - placedHeight * Math.max(1, seriesCount));
      const resolvedLaneCapacitySafetyCap = tightVerticalCapacity
        ? Math.max(0.75, resolvedLaneCapacitySlack / Math.max(1, seriesCount + 1))
        : 8;
      const resolvedLaneSafetyPadding = Math.max(
        labelCollisionPadding,
        Math.min(resolvedLaneCapacitySafetyCap, Math.max(0.75, placedHeight * 0.45)),
      );
      const resolvedCenterMatchesCurrentMeasurement = (
        (!hasResolvedWidth || Math.abs(finite(resolvedWidthInput) - sourceWidth) <= resolvedMeasurementTolerance)
        && (!hasResolvedHeight || Math.abs(finite(resolvedHeightInput) - sourceHeight) <= resolvedMeasurementTolerance)
      );
      const resolvedCenterMatchesFilteredMeasurement = (
        (!hasResolvedWidth || Math.abs(finite(resolvedWidthInput) - sourceWidth) <= 0.5)
        && (!hasResolvedHeight || Math.abs(finite(resolvedHeightInput) - sourceHeight) <= 0.5)
      );
      const currentEstimatedCenterXInput = allSeriesLabelCenterXs[seriesIndex]?.[sourceDataIndex];
      const hasCurrentEstimatedCenterX = Number.isFinite(Number(currentEstimatedCenterXInput));
      const currentEstimatedCenterX = hasCurrentEstimatedCenterX
        ? finite(currentEstimatedCenterXInput)
        : originalCenterX;
      const deterministicPriorCenterX = (priorIndex: number) => {
        const priorResolvedXInput = allSeriesResolvedLabelCenterXs[priorIndex]?.[sourceDataIndex];
        const priorEstimatedXInput = allSeriesLabelCenterXs[priorIndex]?.[sourceDataIndex];
        if (
          Number.isFinite(Number(priorResolvedXInput))
          && Math.abs(finite(priorResolvedXInput) - originalCenterX) <= 0.5
        ) {
          return originalCenterX;
        }
        if (Number.isFinite(Number(priorEstimatedXInput)) && hasCurrentEstimatedCenterX) {
          return clamp(
            originalCenterX + finite(priorEstimatedXInput) - currentEstimatedCenterX,
            plotCenterMin,
            plotCenterMax,
          );
        }
        return originalCenterX;
      };
      const deterministicPriorBounds = (priorIndex: number): LabelBounds => {
        const priorResolvedYInput = allSeriesResolvedLabelCenters[priorIndex]?.[sourceDataIndex];
        const priorEstimatedYInput = allSeriesLabelCenters[priorIndex]?.[sourceDataIndex];
        const priorCenterY = Number.isFinite(Number(priorResolvedYInput))
          ? finite(priorResolvedYInput)
          : Number.isFinite(Number(priorEstimatedYInput))
            ? finite(priorEstimatedYInput)
            : originalCenterY;
        const priorWidthInput = allSeriesResolvedLabelWidths[priorIndex]?.[sourceDataIndex];
        const priorHeightInput = allSeriesResolvedLabelHeights[priorIndex]?.[sourceDataIndex];
        const priorWidth = Number.isFinite(Number(priorWidthInput))
          ? Math.max(1, finite(priorWidthInput) * (fontSize / Math.max(1, baseFontSize)))
          : placedWidth;
        const priorHeight = Number.isFinite(Number(priorHeightInput))
          ? Math.max(1, finite(priorHeightInput) * (fontSize / Math.max(1, baseFontSize)))
          : placedHeight;
        return boundsFromCenter(
          deterministicPriorCenterX(priorIndex),
          verticalMinimumCenter <= verticalMaximumCenter
            ? clamp(priorCenterY, verticalMinimumCenter, verticalMaximumCenter)
            : originY + containerHeight / 2,
          priorWidth,
          priorHeight,
        );
      };
      const resolvedFallbackCenterY = hasResolvedCenterY
        ? (
            verticalMinimumCenter <= verticalMaximumCenter
              ? clamp(finite(resolvedCenterYInput), verticalMinimumCenter, verticalMaximumCenter)
              : originY + containerHeight / 2
          )
        : originalCenterY;
      if (
        sourceDataIndex === renderDataIndex
        && hasResolvedCenterX
        && hasResolvedCenterY
        && resolvedCenterMatchesCurrentMeasurement
      ) {
        return buildVerticalResult(
          boundedLocalCenterX(finite(resolvedCenterXInput)),
          resolvedFallbackCenterY,
        );
      }
      if (
        sourceDataIndex !== renderDataIndex
        && hasResolvedCenterY
        && resolvedCenterMatchesFilteredMeasurement
      ) {
        return buildVerticalResult(originalCenterX, resolvedFallbackCenterY);
      }
      if (
        hasResolvedCenterY
        && resolvedCenterMatchesCurrentGeometry
        && resolvedCenterMatchesCurrentMeasurement
      ) {
        const resolvedX = originalCenterX;
        const labelCenterY = resolvedFallbackCenterY;
        const resolvedCandidateBounds = paddedBounds(
          boundsFromCenter(resolvedX, labelCenterY, placedWidth, placedHeight),
          resolvedLaneSafetyPadding,
        );
        const collidesWithDeterministicPrior = Array.from(
          { length: Math.min(seriesIndex, seriesCount) },
          (_unused, priorIndex) => {
            return boundsOverlap(
              resolvedCandidateBounds,
              paddedBounds(
                deterministicPriorBounds(priorIndex),
                resolvedLaneSafetyPadding,
              ),
              0,
            );
          },
        ).some(Boolean);
        const collidesWithOccupiedBounds = crossCategoryCollisionAware && Array.from(
          resolvedVerticalOccupiedBounds.entries(),
        ).some(([key, bounds]) => key !== verticalLabelKey && boundsOverlap(
          resolvedCandidateBounds,
          paddedBounds(bounds, resolvedLaneSafetyPadding),
          0,
        ));
        if (!collidesWithDeterministicPrior && !collidesWithOccupiedBounds) {
          return buildVerticalResult(resolvedX, labelCenterY);
        }
      }
      const groupStep = categorySlotWidth / Math.max(1, seriesCount);
      const categoryCenterX = originX + (dataIndex + 0.5) * categorySlotWidth;
      const currentMarkOffset = markCenterX - categoryCenterX;
      const currentLooksGrouped = type === 'bar'
        && Math.abs(currentMarkOffset) > Math.max(1, groupStep * 0.15);
      const samePointFallback = allSeriesValues.length === 0;
      const currentValues = allSeriesValues[seriesIndex];
      const currentValue = Array.isArray(currentValues) ? currentValues[sourceDataIndex] : undefined;
      const currentAxisIndex = allSeriesAxisIndexes[seriesIndex];
      const candidatePriorBounds: Array<{ preferred: LabelBounds; effective: LabelBounds }> = [];
      const collidingPriorBounds: LabelBounds[] = [];
      const fallbackCollisionPadding = hasResolvedCenterY ? resolvedLaneSafetyPadding : labelCollisionPadding;
      for (let priorIndex = 0; priorIndex < Math.min(seriesIndex, seriesCount); priorIndex += 1) {
        const priorValues = allSeriesValues[priorIndex];
        const hasComparableValues = Array.isArray(priorValues) && Array.isArray(currentValues);
        const priorValue = Array.isArray(priorValues) ? priorValues[sourceDataIndex] : undefined;
        if (hasComparableValues && !isRenderableCartesianValue(priorValue)) continue;
        const priorAxisIndex = allSeriesAxisIndexes[priorIndex];
        const hasAxisIdentity = Number.isInteger(currentAxisIndex) && Number.isInteger(priorAxisIndex);
        const sameAxis = hasAxisIdentity ? currentAxisIndex === priorAxisIndex : true;
        const sameValue = hasComparableValues
          ? sameAxis && equivalentLabelValue(priorValue, currentValue)
          : samePointFallback;
        const estimatedPriorCenterY = allSeriesLabelCenters[priorIndex]?.[sourceDataIndex];
        const hasEstimatedPriorCenterY = Number.isFinite(Number(estimatedPriorCenterY));
        if (!sameValue && !hasEstimatedPriorCenterY) continue;
        const currentSeriesOffset = (seriesIndex - (seriesCount - 1) / 2) * groupStep;
        const priorSeriesOffset = (priorIndex - (seriesCount - 1) / 2) * groupStep;
        const estimatedPriorCenterX = allSeriesLabelCenterXs[priorIndex]?.[sourceDataIndex];
        const hasEstimatedPriorCenterX = Number.isFinite(Number(estimatedPriorCenterX));
        const fallbackPriorCenterX = currentLooksGrouped && !samePointFallback
            ? originalCenterX - currentSeriesOffset + priorSeriesOffset
            : originalCenterX;
        const priorCenterX = clamp(
          hasEstimatedPriorCenterX ? finite(estimatedPriorCenterX) : fallbackPriorCenterX,
          plotCenterMin,
          plotCenterMax,
        );
        const priorCenterY = hasEstimatedPriorCenterY
          ? finite(estimatedPriorCenterY)
          : originalCenterY;
        const priorBounds = boundsFromCenter(
          priorCenterX,
          sameValue ? originalCenterY : priorCenterY,
          placedWidth,
          placedHeight,
        );
        const storedPriorBounds = sameValue || hasResolvedCenterY
          ? undefined
          : resolvedVerticalBounds.get(`${priorIndex}:${sourceDataIndex}`);
        const deterministicResolvedPriorBounds = hasResolvedCenterY
          ? deterministicPriorBounds(priorIndex)
          : undefined;
        const effectivePriorBounds = deterministicResolvedPriorBounds ?? storedPriorBounds ?? priorBounds;
        candidatePriorBounds.push({ preferred: priorBounds, effective: effectivePriorBounds });
      }
      const connectedBoundsOverlap = (
        left: { preferred: LabelBounds; effective: LabelBounds },
        right: { preferred: LabelBounds; effective: LabelBounds },
      ) => {
        const overlap = (leftBounds: LabelBounds, rightBounds: LabelBounds) => boundsOverlap(
          paddedBounds(leftBounds, fallbackCollisionPadding),
          paddedBounds(rightBounds, fallbackCollisionPadding),
          0,
        );
        return overlap(left.preferred, right.preferred) || overlap(left.effective, right.effective);
      };
      const currentCollisionBounds = {
        preferred: boundsFromCenter(
          originalCenterX,
          originalCenterY,
          placedWidth,
          placedHeight,
        ),
        effective: boundsFromCenter(
          originalCenterX,
          hasResolvedCenterY ? resolvedFallbackCenterY : originalCenterY,
          placedWidth,
          placedHeight,
        ),
      };
      const collisionComponent = [currentCollisionBounds];
      const remainingPriorBounds = [...candidatePriorBounds];
      let addedToCollisionComponent = true;
      while (addedToCollisionComponent) {
        addedToCollisionComponent = false;
        for (let index = 0; index < remainingPriorBounds.length;) {
          const prior = remainingPriorBounds[index];
          if (!collisionComponent.some((bounds) => connectedBoundsOverlap(bounds, prior))) {
            index += 1;
            continue;
          }
          collisionComponent.push(prior);
          collidingPriorBounds.push(prior.effective);
          remainingPriorBounds.splice(index, 1);
          addedToCollisionComponent = true;
        }
      }

      const centerCandidates = (priority: number, baseCenterY = originalCenterY) => {
        if (verticalMinimumCenter > verticalMaximumCenter) return [originY + containerHeight / 2];
        const offsets = [0];
        for (let step = 1; step <= Math.max(2, seriesCount + 1); step += 1) {
          offsets.push(-step * laneStep, step * laneStep);
        }
        const seen = new Set<string>();
        return offsets
          .map((offset) => clamp(baseCenterY + offset, verticalMinimumCenter, verticalMaximumCenter))
          .filter((candidate, index) => {
            if (priority > 0 && index === 0) return true;
            const key = candidate.toFixed(3);
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          })
          .sort((left, right) => {
            const leftDistance = Math.abs(left - baseCenterY);
            const rightDistance = Math.abs(right - baseCenterY);
            if (Math.abs(leftDistance - rightDistance) > 1e-6) return leftDistance - rightDistance;
            return left - right;
          });
      };
      const acceptedBounds: LabelBounds[] = [];
      if (crossCategoryCollisionAware && resolvedVerticalOccupiedBounds.size > 0) {
        const horizontalSearchCenterMin = hardCenterMin <= hardCenterMax
          ? Math.min(hardCenterMin, originalCenterX)
          : originalCenterX;
        const horizontalSearchCenterMax = hardCenterMin <= hardCenterMax
          ? Math.max(hardCenterMax, originalCenterX)
          : originalCenterX;
        const currentHorizontalBounds = paddedBounds(
          {
            x: horizontalSearchCenterMin - placedWidth / 2,
            y: originalCenterY - placedHeight / 2,
            width: Math.max(0, horizontalSearchCenterMax - horizontalSearchCenterMin) + placedWidth,
            height: placedHeight,
          },
          fallbackCollisionPadding,
        );
        resolvedVerticalOccupiedBounds.forEach((bounds, key) => {
          if (key === verticalLabelKey) return;
          const occupiedBounds = paddedBounds(bounds, fallbackCollisionPadding);
          const horizontalOverlap = Math.min(
            currentHorizontalBounds.x + currentHorizontalBounds.width,
            occupiedBounds.x + occupiedBounds.width,
          ) - Math.max(currentHorizontalBounds.x, occupiedBounds.x);
          if (horizontalOverlap > 0.5) {
            acceptedBounds.push(occupiedBounds);
          }
        });
      }
      const chooseCenter = (
        priority: number,
        baseCenterY = originalCenterY,
        centerX = originalCenterX,
        width = placedWidth,
        height = placedHeight,
        collisionPadding = labelCollisionPadding,
      ) => {
        const gapCandidates: number[] = [];
        if (verticalMinimumCenter <= verticalMaximumCenter && acceptedBounds.length > 0) {
          const sortedBounds = [...acceptedBounds].sort((left, right) => left.y - right.y);
          const gapEdgeSafety = collisionPadding > 0 ? 0.5 : 0;
          let availableTop = verticalMinimumCenter - height / 2;
          sortedBounds.forEach((bounds) => {
            const availableBottom = bounds.y;
            const centerMin = availableTop + height / 2 + collisionPadding + gapEdgeSafety;
            const centerMax = availableBottom - height / 2 - collisionPadding - gapEdgeSafety;
            if (centerMin <= centerMax) {
              gapCandidates.push(centerMin, centerMax, (centerMin + centerMax) / 2);
            }
            availableTop = Math.max(availableTop, bounds.y + bounds.height);
          });
          const finalCenterMin = availableTop + height / 2 + collisionPadding + gapEdgeSafety;
          if (finalCenterMin <= verticalMaximumCenter) {
            gapCandidates.push(finalCenterMin, verticalMaximumCenter, (finalCenterMin + verticalMaximumCenter) / 2);
          }
        }
        const seenCandidates = new Set<string>();
        const candidates = [...centerCandidates(priority, baseCenterY), ...gapCandidates]
          .filter((candidate) => {
            const key = candidate.toFixed(3);
            if (seenCandidates.has(key)) return false;
            seenCandidates.add(key);
            return true;
          })
          .sort((left, right) => {
            const leftDistance = Math.abs(left - baseCenterY);
            const rightDistance = Math.abs(right - baseCenterY);
            if (Math.abs(leftDistance - rightDistance) > 1e-6) return leftDistance - rightDistance;
            return left - right;
          });
        for (const candidateY of candidates) {
          const candidateBounds = paddedBounds(
            boundsFromCenter(centerX, candidateY, width, height),
            collisionPadding,
          );
          if (!acceptedBounds.some((bounds) => boundsOverlap(candidateBounds, bounds, 0))) {
            return candidateY;
          }
        }
        const scoredCandidates = candidates
          .map((candidateY) => {
            const candidateBounds = paddedBounds(
              boundsFromCenter(centerX, candidateY, width, height),
              collisionPadding,
            );
            const overlapArea = acceptedBounds.reduce((total, bounds) => {
              const overlapWidth = Math.min(candidateBounds.x + candidateBounds.width, bounds.x + bounds.width)
                - Math.max(candidateBounds.x, bounds.x);
              const overlapHeight = Math.min(candidateBounds.y + candidateBounds.height, bounds.y + bounds.height)
                - Math.max(candidateBounds.y, bounds.y);
              return total + Math.max(0, overlapWidth) * Math.max(0, overlapHeight);
            }, 0);
            return {
              candidateY,
              overlapArea,
              distance: Math.abs(candidateY - baseCenterY),
            };
          })
          .sort((left, right) => {
            if (Math.abs(left.overlapArea - right.overlapArea) > 1e-6) return left.overlapArea - right.overlapArea;
            if (Math.abs(left.distance - right.distance) > 1e-6) return left.distance - right.distance;
            return left.candidateY - right.candidateY;
          });
        return scoredCandidates[0]?.candidateY ?? candidates[candidates.length - 1] ?? baseCenterY;
      };
      collidingPriorBounds.forEach((priorBounds, priority) => {
        const priorCenterX = priorBounds.x + priorBounds.width / 2;
        const priorOriginalCenterY = priorBounds.y + priorBounds.height / 2;
        const priorCenterY = chooseCenter(
          priority,
          priorOriginalCenterY,
          priorCenterX,
          priorBounds.width,
          priorBounds.height,
          fallbackCollisionPadding,
        );
        acceptedBounds.push(paddedBounds(
          boundsFromCenter(priorCenterX, priorCenterY, priorBounds.width, priorBounds.height),
          fallbackCollisionPadding,
        ));
      });
      const currentPriority = collidingPriorBounds.length;
      let labelCenterY = chooseCenter(
        currentPriority,
        hasResolvedCenterY ? resolvedFallbackCenterY : originalCenterY,
        originalCenterX,
        placedWidth,
        placedHeight,
        fallbackCollisionPadding,
      );
      let resolvedX = originalCenterX;
      const shouldUseTwoDimensionalPacking = acceptedBounds.length > 0;
      if (shouldUseTwoDimensionalPacking) {
        const collisionTolerance = 0.5;
        const collidesWithAccepted = (centerX: number, centerY: number) => {
          const candidateBounds = boundsFromCenter(centerX, centerY, placedWidth, placedHeight);
          return acceptedBounds.some((bounds) => boundsOverlap(candidateBounds, bounds, collisionTolerance));
        };
        if (collidesWithAccepted(resolvedX, labelCenterY)) {
          const xCandidateValues: number[] = [
            resolvedX,
            originalCenterX,
            markCenterX,
            hardCenterMin,
            hardCenterMax,
          ];
          acceptedBounds.forEach((bounds) => {
            xCandidateValues.push(
              bounds.x - placedWidth / 2 - 0.75,
              bounds.x + bounds.width + placedWidth / 2 + 0.75,
            );
          });
          const seenX = new Set<string>();
          const xCandidates = xCandidateValues
            .map((candidateX) => boundedLocalCenterX(candidateX))
            .filter((candidateX) => {
              const key = candidateX.toFixed(3);
              if (seenX.has(key)) return false;
              seenX.add(key);
              return true;
            });
          const seenY = new Set<string>();
          const yCandidates = [
            labelCenterY,
            ...centerCandidates(currentPriority, labelCenterY),
            ...centerCandidates(currentPriority, hasResolvedCenterY ? resolvedFallbackCenterY : originalCenterY),
            verticalMinimumCenter,
            verticalMaximumCenter,
          ]
            .map((candidateY) => clamp(candidateY, verticalMinimumCenter, verticalMaximumCenter))
            .filter((candidateY) => {
              const key = candidateY.toFixed(3);
              if (seenY.has(key)) return false;
              seenY.add(key);
              return true;
            });
          const scoredCandidates = xCandidates.flatMap((candidateX) => (
            yCandidates.map((candidateY) => {
              const candidateBounds = boundsFromCenter(candidateX, candidateY, placedWidth, placedHeight);
              const overlapArea = acceptedBounds.reduce((total, bounds) => {
                const overlapWidth = Math.min(candidateBounds.x + candidateBounds.width, bounds.x + bounds.width)
                  - Math.max(candidateBounds.x, bounds.x);
                const overlapHeight = Math.min(candidateBounds.y + candidateBounds.height, bounds.y + bounds.height)
                  - Math.max(candidateBounds.y, bounds.y);
                return total + Math.max(0, overlapWidth) * Math.max(0, overlapHeight);
              }, 0);
              return {
                x: candidateX,
                y: candidateY,
                overlapArea,
                xDistance: Math.abs(candidateX - originalCenterX),
                yDistance: Math.abs(candidateY - (hasResolvedCenterY ? resolvedFallbackCenterY : originalCenterY)),
              };
            })
          ))
            .sort((left, right) => {
              if (Math.abs(left.overlapArea - right.overlapArea) > 1e-6) return left.overlapArea - right.overlapArea;
              const leftDistance = left.xDistance * 0.75 + left.yDistance;
              const rightDistance = right.xDistance * 0.75 + right.yDistance;
              if (Math.abs(leftDistance - rightDistance) > 1e-6) return leftDistance - rightDistance;
              if (Math.abs(left.y - right.y) > 1e-6) return left.y - right.y;
              return left.x - right.x;
            });
          const best = scoredCandidates[0];
          if (best && (best.overlapArea <= 1e-6 || best.overlapArea < scoredCandidates[scoredCandidates.length - 1]?.overlapArea)) {
            resolvedX = best.x;
            labelCenterY = best.y;
          }
        }
      }
      return buildVerticalResult(resolvedX, labelCenterY);
    };
  }

  return { layoutForSeries, categorySlotWidth };
}
