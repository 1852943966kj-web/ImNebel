import type { ChartVisualSpec } from '@sanqingqi/schemas';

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

export function resolveBarWidthMode(
  explicitMode: unknown,
  configuredMaxWidth: unknown,
): 'auto' | 'fixed' {
  if (explicitMode === 'auto' || explicitMode === 'fixed') return explicitMode;
  return optionalBarMaxWidth(configuredMaxWidth) === undefined ? 'auto' : 'fixed';
}
