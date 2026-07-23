import type { ChartVisualSpec } from '@sanqingqi/schemas';

type ChartBarVisual = NonNullable<ChartVisualSpec['bar']>;

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function optionalNonNegativeNumber(value: unknown): number | undefined {
  const text = String(value ?? '').trim();
  if (!text) return undefined;
  const numeric = Number(text);
  return Number.isFinite(numeric) ? Math.max(0, numeric) : undefined;
}

export function mergeChartVisual(
  ...layers: Array<Partial<ChartVisualSpec> | undefined>
): ChartVisualSpec {
  const merged: ChartVisualSpec = {};
  for (const layer of layers) {
    if (!layer || typeof layer !== 'object') continue;
    const previous = {
      label: merged.label,
      axis: merged.axis,
      bar: merged.bar,
      line: merged.line,
      legend: merged.legend,
      table: merged.table,
      metric: merged.metric,
    };
    Object.assign(merged, layer);
    if (layer.label) merged.label = { ...(previous.label || {}), ...layer.label };
    if (layer.axis) merged.axis = { ...(previous.axis || {}), ...layer.axis };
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
  configuredMaxWidth: unknown,
): 'auto' | 'fixed' {
  if (explicitMode === 'auto' || explicitMode === 'fixed') return explicitMode;
  return optionalBarMaxWidth(configuredMaxWidth) === undefined ? 'auto' : 'fixed';
}

export function barVisualOverridesFromViewConfig(
  viewConfig: Record<string, unknown>,
): ChartBarVisual | undefined {
  const customStyle = asRecord(viewConfig.customStyle);
  const result: ChartBarVisual = {};

  const radius = optionalNonNegativeNumber(viewConfig.barRadius ?? customStyle.barRadius);
  if (radius !== undefined) result.radius = radius;

  const gapPercent = optionalPercentNumber(viewConfig.barGap ?? customStyle.barGap, 100);
  if (gapPercent !== undefined) result.gapPercent = gapPercent;

  const categoryGapPercent = optionalPercentNumber(
    viewConfig.barCategoryGap ?? customStyle.barCategoryGap,
    80,
  );
  if (categoryGapPercent !== undefined) result.categoryGapPercent = categoryGapPercent;

  const explicitMode = String(viewConfig.barWidthMode ?? customStyle.barWidthMode ?? '').trim();
  const maxWidth = optionalBarMaxWidth(viewConfig.barMaxWidth ?? customStyle.barMaxWidth);
  if (explicitMode === 'auto') result.maxWidth = 'auto';
  else if (maxWidth !== undefined) result.maxWidth = maxWidth;

  const fillMode = String(viewConfig.barFillMode ?? customStyle.barFillMode ?? '').trim();
  if (fillMode === 'solid' || fillMode === 'gradient' || fillMode === 'glass') {
    result.fillMode = fillMode;
  }

  return Object.keys(result).length > 0 ? result : undefined;
}
