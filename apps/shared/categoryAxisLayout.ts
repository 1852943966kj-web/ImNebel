export type CategoryAxisRotation = 0 | 45 | 90;

export const CATEGORY_AXIS_MAX_CROSS_RATIO = 0.3;
export const CATEGORY_AXIS_HORIZONTAL_CROSS_RATIO = 0.22;

export type CategoryAxisLayout = {
  rotation: CategoryAxisRotation;
  maxLines: 1 | 2;
  overflow: 'breakAll' | 'truncate';
  minimumSlotSpan: number;
  visibleCount: number;
  navigatorRequired: boolean;
};

function positive(value: unknown, fallback: number): number {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : fallback;
}

function percentile80(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.floor((sorted.length - 1) * 0.8)];
}

export function resolveCategoryAxisLayout(input: {
  plotLength: number;
  categoryCount: number;
  fontSize: number;
  measuredWidths: number[];
  minimumMarkSpan: number;
  availableCrossSpan?: number;
}): CategoryAxisLayout {
  const plotLength = positive(input.plotLength, 1);
  const count = Math.max(0, Math.trunc(Number(input.categoryCount) || 0));
  const fontSize = positive(input.fontSize, 11);
  const markSpan = positive(input.minimumMarkSpan, 1);
  const textWidth = percentile80(
    input.measuredWidths.map((value) => Math.max(0, Number(value) || 0)),
  );
  const requestedCrossSpan = Number(input.availableCrossSpan);
  const availableCrossSpan = Number.isFinite(requestedCrossSpan) && requestedCrossSpan > 0
    ? requestedCrossSpan
    : Number.POSITIVE_INFINITY;
  const textHeight = fontSize;
  const verticalCrossSpan = textWidth;
  const candidates: Array<Omit<CategoryAxisLayout, 'visibleCount' | 'navigatorRequired'> & {
    crossSpan: number;
  }> = [
    {
      rotation: 0,
      maxLines: 2,
      overflow: 'breakAll',
      minimumSlotSpan: Math.max(markSpan, fontSize * 2.2, textWidth / 2 + fontSize * 0.55),
      crossSpan: fontSize * 2.36,
    },
    {
      rotation: 45,
      maxLines: 1,
      overflow: 'truncate',
      minimumSlotSpan: Math.max(markSpan, (textWidth + textHeight) / Math.SQRT2),
      crossSpan: (textWidth + textHeight) / Math.SQRT2,
    },
    {
      rotation: 90,
      maxLines: 1,
      overflow: 'truncate',
      minimumSlotSpan: Math.max(markSpan, fontSize + 1),
      crossSpan: verticalCrossSpan,
    },
  ];
  const requiredSlot = count > 0 ? plotLength / count : plotLength;
  const crossFittingCandidates = candidates.filter((candidate) => (
    candidate.crossSpan <= availableCrossSpan
  ));
  const selectableCandidates = crossFittingCandidates.length > 0
    ? crossFittingCandidates
    : candidates;
  const selected = selectableCandidates.find((candidate) => candidate.minimumSlotSpan <= requiredSlot)
    || selectableCandidates.reduce((best, candidate) => (
      candidate.minimumSlotSpan < best.minimumSlotSpan ? candidate : best
    ));
  const visibleCount = count > 0
    ? Math.min(count, Math.max(1, Math.floor(plotLength / selected.minimumSlotSpan)))
    : 0;
  const { crossSpan: _crossSpan, ...layout } = selected;
  return {
    ...layout,
    visibleCount,
    navigatorRequired: count > visibleCount,
  };
}
