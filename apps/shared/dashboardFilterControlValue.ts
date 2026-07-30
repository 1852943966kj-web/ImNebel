export type DashboardDateRangeValue = [unknown, unknown];

const FILTER_OPTION_CONTROL_PREFIX = 'sq-filter-option:';

function stableJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableJsonValue);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.keys(value as Record<string, unknown>)
      .sort()
      .map((key) => [key, stableJsonValue((value as Record<string, unknown>)[key])]),
  );
}

export function dashboardFilterControlValue(value: unknown): string {
  return `${FILTER_OPTION_CONTROL_PREFIX}${JSON.stringify([stableJsonValue(value)])}`;
}

export function dashboardFilterRuntimeValue(
  controlValue: unknown,
  optionValues: unknown[],
): unknown {
  if (controlValue === undefined || controlValue === null || controlValue === '') return undefined;
  const token = String(controlValue);
  return optionValues.find((value) => dashboardFilterControlValue(value) === token);
}

export function normalizeDashboardDateRangeValue(value: unknown): DashboardDateRangeValue | undefined {
  if (!Array.isArray(value) || value.length !== 2) return undefined;
  const [start, end] = value;
  const hasValue = (item: unknown) => item !== undefined && item !== null && (typeof item !== 'string' || item.trim() !== '');
  return hasValue(start) && hasValue(end) ? [start, end] : undefined;
}
