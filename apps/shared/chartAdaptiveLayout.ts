export type ChartAdaptiveMode = 'regular' | 'compact' | 'micro';

export const MINIMUM_VISUAL_TEXT_FONT_SIZE = 9;
export const MINIMUM_VISUAL_TITLE_FONT_SIZE = 11;

export type ChartAdaptiveLayoutInput = {
  chartType: string;
  categoryAxis: 'x' | 'y';
  visualWidth: number;
  visualHeight: number;
  plotWidth: number;
  plotHeight: number;
  categoryCount: number;
  seriesCount: number;
  longestCategoryWidth: number;
  longestValueLabelWidth: number;
};

export type ChartAdaptiveLayout = {
  mode: ChartAdaptiveMode;
  text: { axisFontSize: number; labelFontSize: number; titleFontSize: number };
  axis: { valueSplitNumber: number; showNames: boolean; reserveOutsideLabels: boolean };
  legend: { visible: boolean; position: 'right' | 'bottom' | 'none'; mode: 'plain' | 'scroll' };
  bar: { autoWidth: boolean; targetOccupancy: number; minimumWidth: number };
  navigator: {
    categoryAxis: 'x' | 'y';
    orientation: 'horizontal' | 'vertical';
    minimumCategorySpan: number;
  };
  minimumVisibleCategories: number;
  preserveAllSeries: true;
};

function nonNegativeFinite(value: unknown): number {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? Math.max(0, numeric) : 0;
}

function resolveMode(plotWidth: number, plotHeight: number): ChartAdaptiveMode {
  if (plotWidth < 96 || plotHeight < 64) return 'micro';
  if (plotWidth < 280 || plotHeight < 150) return 'compact';
  return 'regular';
}

export function resolveChartAdaptiveLayout(
  input: ChartAdaptiveLayoutInput,
): ChartAdaptiveLayout {
  const visualWidth = nonNegativeFinite(input.visualWidth);
  const visualHeight = nonNegativeFinite(input.visualHeight);
  const plotWidth = Math.min(visualWidth, nonNegativeFinite(input.plotWidth));
  const plotHeight = Math.min(visualHeight, nonNegativeFinite(input.plotHeight));
  const mode = resolveMode(plotWidth, plotHeight);
  const seriesCount = Math.max(1, Math.trunc(nonNegativeFinite(input.seriesCount)));
  const showLegend = seriesCount > 1;
  const categoryAxis = input.categoryAxis === 'y' ? 'y' : 'x';
  const longestCategoryWidth = nonNegativeFinite(input.longestCategoryWidth);
  const longestValueLabelWidth = nonNegativeFinite(input.longestValueLabelWidth);
  const additionalSeries = seriesCount - 1;
  const minimumCategorySpan = categoryAxis === 'x'
    ? Math.max(
        32,
        longestCategoryWidth + 10,
        longestValueLabelWidth * 1.15 + additionalSeries * 2,
      )
    : Math.max(
        26,
        seriesCount * MINIMUM_VISUAL_TEXT_FONT_SIZE + additionalSeries * 2,
      );

  if (mode === 'regular') {
    return {
      mode,
      text: { axisFontSize: 10, labelFontSize: 10, titleFontSize: 13 },
      axis: { valueSplitNumber: 5, showNames: true, reserveOutsideLabels: true },
      legend: {
        visible: showLegend,
        position: showLegend
          ? plotWidth / Math.max(1, plotHeight) >= 1.7 ? 'right' : 'bottom'
          : 'none',
        mode: 'plain',
      },
      bar: { autoWidth: true, targetOccupancy: 0.68, minimumWidth: 4 },
      navigator: {
        categoryAxis,
        orientation: categoryAxis === 'x' ? 'horizontal' : 'vertical',
        minimumCategorySpan,
      },
      minimumVisibleCategories: 1,
      preserveAllSeries: true,
    };
  }

  if (mode === 'compact') {
    const placeLegendRight = showLegend && plotWidth / Math.max(1, plotHeight) >= 2;
    return {
      mode,
      text: { axisFontSize: 9, labelFontSize: 9, titleFontSize: 12 },
      axis: { valueSplitNumber: 3, showNames: false, reserveOutsideLabels: true },
      legend: {
        visible: showLegend,
        position: showLegend ? placeLegendRight ? 'right' : 'bottom' : 'none',
        mode: 'scroll',
      },
      bar: { autoWidth: true, targetOccupancy: 0.78, minimumWidth: 4 },
      navigator: {
        categoryAxis,
        orientation: categoryAxis === 'x' ? 'horizontal' : 'vertical',
        minimumCategorySpan,
      },
      minimumVisibleCategories: 1,
      preserveAllSeries: true,
    };
  }

  return {
    mode,
    text: { axisFontSize: 9, labelFontSize: 9, titleFontSize: 11 },
    axis: { valueSplitNumber: 2, showNames: false, reserveOutsideLabels: false },
    legend: { visible: false, position: 'none', mode: 'scroll' },
    bar: { autoWidth: true, targetOccupancy: 0.82, minimumWidth: 4 },
    navigator: {
      categoryAxis,
      orientation: categoryAxis === 'x' ? 'horizontal' : 'vertical',
      minimumCategorySpan,
    },
    minimumVisibleCategories: 1,
    preserveAllSeries: true,
  };
}
