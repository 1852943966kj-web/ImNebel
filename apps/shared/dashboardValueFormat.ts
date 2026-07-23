import type { ChartMeasure } from './chartConfig';

export type DashboardValueConfigLike = {
  showLabel?: boolean;
  valueUnit?: string;
  valuePrefix?: string;
  valueSuffix?: string;
  decimalPlaces?: number;
};

export type DashboardResolvedValueFormat = {
  factor: number;
  decimals: number;
  prefix: string;
  suffix: string;
};

export type MetricDisplayParts = {
  prefix: string;
  numeric: string;
  unit: string;
  suffix: string;
  fullText: string;
};

function compactString(value: unknown): string {
  return String(value ?? '').trim();
}

function normalizedUnit(unit: unknown): string {
  return compactString(unit).toLowerCase();
}

function unitFactor(unit: unknown): number {
  const value = normalizedUnit(unit);
  if (value === 'yi' || value.includes('亿')) return 100000000;
  if (value === 'wan' || value.includes('万')) return 10000;
  if (value === 'qian' || value === 'thousand' || value.includes('千')) return 1000;
  return 1;
}

function unitSuffix(unit: unknown): string {
  const raw = compactString(unit);
  const value = raw.toLowerCase();
  if (value === 'yi') return '亿';
  if (value === 'wan') return '万';
  if (value === 'qian' || value === 'thousand') return '千';
  if (!value || value === 'none' || value === 'auto') return '';
  return raw;
}

function safeDecimals(value: unknown, fallback = 0): number {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(6, Math.max(0, Math.floor(number))) : fallback;
}

export function dashboardValueConfigFromAnalysis(
  config: DashboardValueConfigLike = {},
  measures: ChartMeasure[] = [],
): Required<DashboardValueConfigLike> {
  const firstMeasure = measures[0];
  return {
    showLabel: config.showLabel !== false,
    valueUnit: compactString(config.valueUnit) || compactString(firstMeasure?.unit) || 'none',
    valuePrefix: compactString(config.valuePrefix),
    valueSuffix: compactString(config.valueSuffix) || compactString(firstMeasure?.unitSuffix),
    decimalPlaces: config.decimalPlaces ?? firstMeasure?.decimalPlaces ?? 0,
  };
}

export function resolveDashboardValueFormat(
  config: DashboardValueConfigLike = {},
  measure?: ChartMeasure | null,
  value = 0,
): DashboardResolvedValueFormat {
  const measureUnit = compactString(measure?.unit);
  const configuredUnit = measureUnit || compactString(config.valueUnit) || 'none';
  let factor = unitFactor(configuredUnit);
  let automaticSuffix = '';
  if (normalizedUnit(configuredUnit) === 'auto') {
    const absoluteValue = Math.abs(Number(value) || 0);
    if (absoluteValue >= 100000000) {
      factor = 100000000;
      automaticSuffix = '亿';
    } else if (absoluteValue >= 10000) {
      factor = 10000;
      automaticSuffix = '万';
    }
  }

  return {
    factor,
    decimals: safeDecimals(measure?.decimalPlaces ?? config.decimalPlaces, 0),
    prefix: compactString(config.valuePrefix),
    suffix: compactString(measure?.unitSuffix)
      || automaticSuffix
      || unitSuffix(measureUnit)
      || compactString(config.valueSuffix)
      || unitSuffix(config.valueUnit),
  };
}

export function formatDashboardValue(
  value: unknown,
  config: DashboardValueConfigLike = {},
  measure?: ChartMeasure | null,
): string {
  return resolveMetricDisplayParts(value, config, measure).fullText;
}

export function resolveMetricDisplayParts(
  value: unknown,
  config: DashboardValueConfigLike = {},
  measure?: ChartMeasure | null,
): MetricDisplayParts {
  if (value === null || value === undefined || value === '' || !Number.isFinite(Number(value))) {
    return { prefix: '', numeric: '--', unit: '', suffix: '', fullText: '--' };
  }
  const numericValue = Number(value);
  const format = resolveDashboardValueFormat(config, measure, numericValue);
  const numeric = (numericValue / format.factor).toLocaleString('zh-CN', {
    minimumFractionDigits: format.decimals,
    maximumFractionDigits: format.decimals,
  });
  const configuredSuffix = compactString(config.valueSuffix);
  const measureSuffix = compactString(measure?.unitSuffix);
  const configuredLooksLikeUnit = /^(?:万|万元|亿|亿元|千|%|百分比)$/.test(configuredSuffix);
  const unit = measureSuffix || format.suffix;
  const suffix = configuredSuffix && configuredSuffix !== unit && !configuredLooksLikeUnit ? configuredSuffix : '';
  const prefix = format.prefix;
  return { prefix, numeric, unit, suffix, fullText: prefix + numeric + unit + suffix };
}
