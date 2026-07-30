export const CHART_FONT_FAMILY = 'SimSun, "宋体", STSong, serif';

export type ChartTypographyDensity = 'compact' | 'normal' | 'roomy';

export type ChartTypographyScale = {
  family: string;
  title: number;
  axis: number;
  dataLabel: number;
  legend: number;
  annotation: number;
  minimumVisual: number;
};

export const CHART_TYPOGRAPHY: Readonly<Record<ChartTypographyDensity, Readonly<ChartTypographyScale>>> = {
  compact: {
    family: CHART_FONT_FAMILY,
    title: 12,
    axis: 11,
    dataLabel: 11,
    legend: 11,
    annotation: 11,
    minimumVisual: 11,
  },
  normal: {
    family: CHART_FONT_FAMILY,
    title: 13,
    axis: 12,
    dataLabel: 12,
    legend: 12,
    annotation: 12,
    minimumVisual: 11,
  },
  roomy: {
    family: CHART_FONT_FAMILY,
    title: 14,
    axis: 12,
    dataLabel: 12,
    legend: 12,
    annotation: 12,
    minimumVisual: 11,
  },
};

function positiveDimension(value: unknown, fallback: number): number {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : fallback;
}

export function resolveChartTypography(input: {
  width: number;
  height: number;
  density?: ChartTypographyDensity;
}): ChartTypographyScale {
  const width = positiveDimension(input.width, 360);
  const height = positiveDimension(input.height, 240);
  const tier = width < 240 || height < 150
    ? 'compact'
    : width >= 560 && height >= 300
      ? 'roomy'
      : 'normal';
  return { ...CHART_TYPOGRAPHY[tier] };
}

export function resolveChartEditorReadability(input: {
  width: number;
  height: number;
  editorViewportScale: number;
}) {
  const typography = resolveChartTypography(input);
  const rawScale = Number(input.editorViewportScale);
  const editorViewportScale = Number.isFinite(rawScale) && rawScale > 0 ? rawScale : 1;
  const screenMinimumFontSize = Math.round(
    typography.minimumVisual * editorViewportScale * 100,
  ) / 100;
  return {
    logicalMinimumFontSize: typography.minimumVisual,
    screenMinimumFontSize,
    requiresActualSizeInspection: screenMinimumFontSize < 9,
  };
}
