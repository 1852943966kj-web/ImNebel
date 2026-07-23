export type DashboardDateRangeValue = [unknown, unknown];

export function normalizeDashboardDateRangeValue(value: unknown): DashboardDateRangeValue | undefined {
  if (!Array.isArray(value) || value.length !== 2) return undefined;
  const [start, end] = value;
  const hasValue = (item: unknown) => item !== undefined && item !== null && (typeof item !== 'string' || item.trim() !== '');
  return hasValue(start) && hasValue(end) ? [start, end] : undefined;
}
