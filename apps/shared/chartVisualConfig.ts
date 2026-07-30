import {
  barVisualOverridesFromViewConfig,
  type ChartVisualSpec,
} from '@sanqingqi/schemas';

export { barVisualOverridesFromViewConfig };

export type ChartBarVisual = NonNullable<ChartVisualSpec['bar']>;

export type BarGeometryModel = {
  categoryGapPercent: number;
  seriesGapPercent: number;
  widthMode: 'auto' | 'fixed';
  fixedWidth?: number;
};

export const DEFAULT_BAR_GEOMETRY: Readonly<Required<BarGeometryModel>> = {
  categoryGapPercent: 20,
  seriesGapPercent: 30,
  widthMode: 'auto',
  fixedWidth: 24,
};

export function mergeChartVisual(
  ...layers: Array<Partial<ChartVisualSpec> | undefined>
): ChartVisualSpec {
  const merged: ChartVisualSpec = {};
  for (const layer of layers) {
    if (!layer || typeof layer !== 'object') continue;
    const previous = {
      label: merged.label,
      axis: merged.axis,
      series: merged.series,
      bar: merged.bar,
      line: merged.line,
      legend: merged.legend,
      table: merged.table,
      metric: merged.metric,
    };
    Object.assign(merged, layer);
    if (layer.label) merged.label = { ...(previous.label || {}), ...layer.label };
    if (layer.axis) merged.axis = { ...(previous.axis || {}), ...layer.axis };
    if (layer.series) {
      const nextSeries = { ...(previous.series || {}) };
      Object.entries(layer.series).forEach(([key, value]) => {
        const previousEntry = nextSeries[key];
        nextSeries[key] = value && typeof value === 'object' && !Array.isArray(value)
          ? {
              ...(previousEntry && typeof previousEntry === 'object' ? previousEntry : {}),
              ...value,
            }
          : value;
      });
      merged.series = nextSeries;
    }
    if (layer.bar) merged.bar = { ...(previous.bar || {}), ...layer.bar };
    if (layer.line) merged.line = { ...(previous.line || {}), ...layer.line };
    if (layer.legend) merged.legend = { ...(previous.legend || {}), ...layer.legend };
    if (layer.table) merged.table = { ...(previous.table || {}), ...layer.table };
    if (layer.metric) merged.metric = { ...(previous.metric || {}), ...layer.metric };
  }
  return merged;
}

export function optionalBarMaxWidth(value: unknown): number | undefined {
  const text = String(value ?? '').trim();
  if (!text) return undefined;
  const numeric = Number(text);
  return Number.isFinite(numeric) ? Math.max(8, Math.min(96, numeric)) : undefined;
}

export function optionalPercentNumber(
  value: unknown,
  maximum: number,
): number | undefined {
  const text = String(value ?? '').trim();
  const numericText = text.endsWith('%') ? text.slice(0, -1).trim() : text;
  if (!numericText) return undefined;
  const numeric = Number(numericText);
  return Number.isFinite(numeric) ? Math.max(0, Math.min(maximum, numeric)) : undefined;
}

export function resolveBarWidthMode(
  explicitMode: unknown,
): 'auto' | 'fixed' {
  return explicitMode === 'fixed' ? 'fixed' : 'auto';
}

export function normalizeBarGeometryModel(
  value: Partial<BarGeometryModel> | undefined,
): BarGeometryModel {
  return {
    categoryGapPercent: optionalPercentNumber(value?.categoryGapPercent, 80)
      ?? DEFAULT_BAR_GEOMETRY.categoryGapPercent,
    seriesGapPercent: optionalPercentNumber(value?.seriesGapPercent, 100)
      ?? DEFAULT_BAR_GEOMETRY.seriesGapPercent,
    widthMode: value?.widthMode === 'fixed' ? 'fixed' : 'auto',
    fixedWidth: optionalBarMaxWidth(value?.fixedWidth) ?? DEFAULT_BAR_GEOMETRY.fixedWidth,
  };
}

export function mergeBarVisualGeometry(
  visualBar: ChartBarVisual | undefined,
  geometry: Partial<BarGeometryModel> | undefined,
): ChartBarVisual {
  const canonicalBar = { ...(visualBar || {}) };
  delete canonicalBar.maxWidth;
  delete canonicalBar.gapPercent;
  return {
    ...canonicalBar,
    ...normalizeBarGeometryModel(geometry),
  };
}

export function barGeometryModelFromVisual(
  visualBar: ChartBarVisual | undefined,
  legacyViewConfig?: Record<string, unknown>,
): BarGeometryModel {
  const legacyBar = legacyViewConfig
    ? barVisualOverridesFromViewConfig(legacyViewConfig)
    : undefined;
  const source = { ...(legacyBar || {}), ...(visualBar || {}) };
  const legacyMaxWidth = source.maxWidth === 'auto' ? undefined : source.maxWidth;
  const widthMode = resolveBarWidthMode(source.widthMode);
  return normalizeBarGeometryModel({
    categoryGapPercent: source.categoryGapPercent,
    seriesGapPercent: source.seriesGapPercent ?? source.gapPercent,
    widthMode,
    fixedWidth: source.fixedWidth ?? legacyMaxWidth,
  });
}

function chartVisualLayer(value: unknown): Partial<ChartVisualSpec> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Partial<ChartVisualSpec>
    : undefined;
}

function dashboardVisualOverrideLayer(
  viewConfig: Record<string, unknown>,
): Partial<ChartVisualSpec> | undefined {
  const dashboardOverrides = viewConfig.dashboardOverrides;
  if (!dashboardOverrides || typeof dashboardOverrides !== 'object' || Array.isArray(dashboardOverrides)) {
    return undefined;
  }
  return chartVisualLayer((dashboardOverrides as Record<string, unknown>).visual);
}

export function resolveDashboardChartVisual(
  viewConfig: Record<string, unknown>,
): ChartVisualSpec {
  const chartSpecSnapshot = viewConfig.chartSpecSnapshot;
  const chartSpec = viewConfig.chartSpec;
  const snapshotVisual = chartSpecSnapshot && typeof chartSpecSnapshot === 'object'
    ? (chartSpecSnapshot as Record<string, unknown>).visual
    : chartSpec && typeof chartSpec === 'object'
      ? (chartSpec as Record<string, unknown>).visual
      : undefined;
  const legacyBar = barVisualOverridesFromViewConfig(viewConfig);

  return mergeChartVisual(
    chartVisualLayer(viewConfig.analysisVisualDefaults),
    chartVisualLayer(viewConfig.visual),
    chartVisualLayer(snapshotVisual),
    legacyBar ? { bar: legacyBar } : undefined,
    dashboardVisualOverrideLayer(viewConfig),
  );
}

export function resolveDashboardBarGeometryModel(
  viewConfig: Record<string, unknown>,
): BarGeometryModel {
  return barGeometryModelFromVisual(resolveDashboardChartVisual(viewConfig).bar, viewConfig);
}

export function mergeDashboardBarGeometryOverride(
  viewConfig: Record<string, unknown>,
  geometry: Partial<BarGeometryModel> | undefined,
): Partial<ChartVisualSpec> {
  const visualOverride = dashboardVisualOverrideLayer(viewConfig) || {};
  const displayedGeometry = resolveDashboardBarGeometryModel(viewConfig);
  return {
    ...visualOverride,
    bar: mergeBarVisualGeometry(
      visualOverride.bar,
      { ...displayedGeometry, ...(geometry || {}) },
    ),
  };
}
