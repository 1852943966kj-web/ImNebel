type DashboardChartViewConfigLike = {
  chartType?: unknown;
  chartSpec?: { chartType?: unknown } | null;
  chartSpecSnapshot?: { chartType?: unknown } | null;
};

function semanticType(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function resolveDashboardChartType(input: {
  innerType?: unknown;
  viewConfig?: DashboardChartViewConfigLike | null;
}): string {
  const viewConfig = input.viewConfig;
  return semanticType(viewConfig?.chartSpecSnapshot?.chartType)
    || semanticType(viewConfig?.chartSpec?.chartType)
    || semanticType(viewConfig?.chartType)
    || (semanticType(input.innerType) === 'metricCard' ? 'metricCard' : 'bar');
}
