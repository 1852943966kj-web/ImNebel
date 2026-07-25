import type { ChartDataResult, ChartMeasure, ChartSpec, ChartThemeRole } from '@sanqingqi/schemas';
import type { DashboardThemeRuntime } from './dashboardThemeRuntime';
import {
  buildDashboardChartOption,
  type ChartMeasure as LegacyChartMeasure,
  type ChartViewConfigLike,
} from './chartConfig';

function legacyMeasure(measure: ChartMeasure): LegacyChartMeasure {
  if (measure.kind === 'ratio') {
    return {
      id: measure.id,
      field: measure.id,
      displayName: measure.displayName,
      aggregation: 'RATIO',
      metricKind: 'ratio',
      numeratorField: measure.numerator.field,
      denominatorField: measure.denominator.field,
      numeratorAggregation: measure.numerator.aggregation,
      denominatorAggregation: measure.denominator.aggregation,
      ratioMultiplier: measure.multiplier,
      unit: measure.format.unit,
      unitSuffix: measure.format.unitSuffix,
      decimalPlaces: measure.format.decimalPlaces,
      color: measure.color,
      colorOpacity: measure.colorOpacity,
    };
  }
  return {
    id: measure.id,
    field: measure.field,
    displayName: measure.displayName,
    aggregation: measure.aggregation,
    unit: measure.format?.unit,
    unitSuffix: measure.format?.unitSuffix,
    decimalPlaces: measure.format?.decimalPlaces,
    color: measure.color,
    colorOpacity: measure.colorOpacity,
  };
}

function measuresForIds(
  ids: string[] | undefined,
  measures: LegacyChartMeasure[],
): LegacyChartMeasure[] {
  if (!ids) return [];
  const measuresById = new Map<string, LegacyChartMeasure[]>();
  for (const measure of measures) {
    const id = String(measure.id || '').trim();
    if (!id) continue;
    const queue = measuresById.get(id) || [];
    queue.push(measure);
    measuresById.set(id, queue);
  }
  return ids
    .map((id) => measuresById.get(id)?.shift())
    .filter((measure): measure is LegacyChartMeasure => Boolean(measure));
}

function clampedFiniteNumber(value: unknown, minimum: number, maximum: number): number | undefined {
  if (value === undefined || value === null || String(value).trim() === '') return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(minimum, Math.min(maximum, number)) : undefined;
}

function percentString(value: unknown, maximum: number): string | undefined {
  const number = clampedFiniteNumber(value, 0, maximum);
  return number === undefined ? undefined : `${number}%`;
}

export type RuntimeChartSelection = {
  field: string;
  value: unknown;
};

export function resolveChartLabelVisibility(value: unknown): boolean {
  return value !== false;
}

export type RuntimeChartContainer = {
  width?: number;
  height?: number;
  renderScale?: number;
  topInset?: number;
  role?: ChartThemeRole;
  density?: 'compact' | 'normal' | 'roomy';
};

type RuntimeChartRenderTokens = NonNullable<
  Parameters<typeof buildDashboardChartOption>[0]['renderTokens']
> & {
  state?: { accent?: string };
};

function selectionDataIndex(result: ChartDataResult, selection: RuntimeChartSelection): number {
  const expected = String(selection.value ?? '');
  const rowIndex = result.rows.findIndex((row) =>
    String((row as Record<string, unknown>)?.[selection.field] ?? '') === expected,
  );
  if (rowIndex >= 0) return rowIndex;
  return result.categories.findIndex((category) => String(category) === expected);
}

function withPersistentSelection(
  option: any,
  result: ChartDataResult,
  selection: RuntimeChartSelection | undefined,
  accent: string,
) {
  if (!selection || !Array.isArray(option?.series)) return option;
  const selectedIndex = selectionDataIndex(result, selection);
  if (selectedIndex < 0) return option;

  return {
    ...option,
    series: option.series.map((series: any) => {
      if (!Array.isArray(series?.data) || !['bar', 'line', 'pie'].includes(series.type)) return series;
      return {
        ...series,
        selectedMode: 'single',
        ...(series.type === 'pie' ? { selectedOffset: 8 } : {}),
        select: {
          ...(series.select || {}),
          itemStyle: {
            ...(series.select?.itemStyle || {}),
            opacity: 1,
            borderColor: accent,
            borderWidth: 3,
          },
        },
        data: series.data.map((datum: unknown, index: number) => {
          const selected = index === selectedIndex;
          const source = datum && typeof datum === 'object' && !Array.isArray(datum)
            ? datum as Record<string, unknown>
            : { value: datum };
          const sourceItemStyle = source.itemStyle && typeof source.itemStyle === 'object'
            ? source.itemStyle as Record<string, unknown>
            : {};
          return {
            ...source,
            selected,
            ...(series.type === 'line' ? { symbolSize: selected ? 11 : 5 } : {}),
            itemStyle: {
              ...sourceItemStyle,
              opacity: selected ? 1 : 0.38,
              ...(selected ? { borderColor: accent, borderWidth: 3 } : {}),
            },
          };
        }),
      };
    }),
  };
}

export function runtimeSpecToLegacyChartConfig(spec: ChartSpec): ChartViewConfigLike {
  const legacyMeasures = spec.measures.map(legacyMeasure);
  const allMeasureIds = spec.measures.map((measure) => measure.id);
  const encodedYIds = spec.encodings.y?.length ? spec.encodings.y : allMeasureIds;
  let yIds = encodedYIds;

  if (spec.chartType === 'gauge' || spec.chartType === 'gaugeFull') {
    yIds = [spec.encodings.value, spec.encodings.target]
      .filter((id): id is string => Boolean(id));
  } else if (spec.chartType === 'metricCard' && spec.encodings.metrics?.length) {
    yIds = spec.encodings.metrics;
  } else if ((spec.chartType === 'pie' || spec.chartType === 'funnel') && spec.encodings.value) {
    yIds = [spec.encodings.value];
  }
  const visual = spec.visual || {};
  const hasExplicitSizeEncoding = Object.prototype.hasOwnProperty.call(spec.encodings, 'size');
  const explicitSizeId = hasExplicitSizeEncoding ? String(spec.encodings.size || '').trim() : '';
  const yFields = measuresForIds(yIds, legacyMeasures);
  const explicitSizeMeasure = explicitSizeId
    ? measuresForIds([explicitSizeId], legacyMeasures)[0]
    : undefined;
  if (explicitSizeMeasure && !yFields.includes(explicitSizeMeasure)) yFields.push(explicitSizeMeasure);
  const visualCustomStyle: Record<string, unknown> = {};
  const barRadius = clampedFiniteNumber(visual.bar?.radius, 0, Number.MAX_SAFE_INTEGER);
  if (barRadius !== undefined) visualCustomStyle.barRadius = barRadius;
  const hasDeprecatedMaxWidth = Object.prototype.hasOwnProperty.call(visual.bar || {}, 'maxWidth');
  const hasDeprecatedAuto = hasDeprecatedMaxWidth
    && String(visual.bar?.maxWidth ?? '').trim().toLowerCase() === 'auto';
  const legacyBarMaxWidth = hasDeprecatedAuto
    ? undefined
    : clampedFiniteNumber(visual.bar?.maxWidth, 8, 96);
  const configuredFixedWidth = clampedFiniteNumber(
    visual.bar?.fixedWidth ?? legacyBarMaxWidth,
    8,
    96,
  );
  const hasWidthMode = Object.prototype.hasOwnProperty.call(visual.bar || {}, 'widthMode');
  const barWidthMode = hasWidthMode
    ? visual.bar?.widthMode === 'fixed' ? 'fixed' : 'auto'
    : hasDeprecatedAuto
      ? 'auto'
      : legacyBarMaxWidth !== undefined ? 'fixed' : 'auto';
  const fixedWidth = barWidthMode === 'fixed' ? configuredFixedWidth ?? 24 : undefined;
  if (fixedWidth !== undefined) {
    visualCustomStyle.barMaxWidth = fixedWidth;
  }
  if (visual.bar?.fillMode === 'solid' || visual.bar?.fillMode === 'gradient' || visual.bar?.fillMode === 'glass') {
    visualCustomStyle.barFillMode = visual.bar.fillMode;
  }
  const nestedLabelVisibility = visual.label?.visible;
  const showLabel = resolveChartLabelVisibility(
    nestedLabelVisibility === undefined ? visual.showLabel : nestedLabelVisibility,
  );
  const labelPosition = visual.labelPosition ?? visual.label?.position;
  const lineSmooth = visual.lineSmooth ?? visual.line?.smooth;

  return {
    chartType: spec.chartType,
    title: spec.title,
    xField: spec.dimensions.map((dimension) => dimension.field),
    yFields,
    barMeasures: measuresForIds(spec.encodings.bar, legacyMeasures),
    lineMeasures: measuresForIds(spec.encodings.line, legacyMeasures),
    ...(hasExplicitSizeEncoding ? { bubbleSizeField: explicitSizeId } : {}),
    showLabel,
    labelPosition,
    barGap: percentString(visual.bar?.seriesGapPercent ?? visual.bar?.gapPercent, 100),
    barCategoryGap: percentString(visual.bar?.categoryGapPercent, 80),
    barWidthMode,
    showXAxisLabels: true,
    xAxisName: visual.axis?.xName,
    leftYAxisName: visual.axis?.leftYName,
    rightYAxisName: visual.axis?.rightYName,
    showGridLines: visual.showGridLines ?? visual.axis?.showGrid,
    softenAxisLines: visual.softenAxisLines ?? visual.axis?.softenAxis,
    roundedBars: visual.roundedBars,
    lineSmooth,
    line: visual.line,
    customStyle: Object.keys(visualCustomStyle).length ? visualCustomStyle : undefined,
  } as ChartViewConfigLike;
}

function withResolvedDataLabelVisibility(option: any, visible: boolean) {
  if (visible || !Array.isArray(option?.series)) return option;
  return {
    ...option,
    series: option.series.map((series: any) => {
      if (!series?.label || typeof series.label !== 'object') return series;
      return {
        ...series,
        __dashboardCartesianLabelsRequired: false,
        label: {
          ...series.label,
          show: false,
        },
      };
    }),
  };
}

export function buildRuntimeChartOption(input: {
  spec: ChartSpec;
  result: ChartDataResult;
  size?: { width?: number; height?: number };
  container?: RuntimeChartContainer;
  theme?: DashboardThemeRuntime;
  renderTokens?: RuntimeChartRenderTokens;
  formatValue?: Parameters<typeof buildDashboardChartOption>[0]['formatValue'];
  selection?: RuntimeChartSelection;
}) {
  const renderTokens = input.theme?.tokens ?? input.renderTokens;
  if (!renderTokens) {
    throw new Error('Dashboard theme runtime is required to build a runtime chart option');
  }
  const size = input.container || input.size;
  const config = runtimeSpecToLegacyChartConfig(input.spec);
  const option = withResolvedDataLabelVisibility(buildDashboardChartOption({
    config,
    rows: input.result.rows,
    size,
    renderScale: input.container?.renderScale,
    viewportTopInset: input.container?.topInset,
    renderTokens,
    formatValue: input.formatValue,
  }), config.showLabel !== false);
  return withPersistentSelection(
    option,
    input.result,
    input.selection,
    renderTokens.state?.accent || '#0d9488',
  );
}
