import { CHART_FONT_FAMILY, type ChartTypographyScale } from './chartTypography';

export type GaugeDisplayMode = 'value' | 'percent' | 'both';

export type GaugeValueFormat = {
  unit?: unknown;
  unitSuffix?: unknown;
  decimalPlaces?: unknown;
};

export function normalizeGaugeDisplayMode(value: unknown): GaugeDisplayMode {
  if (value === 'percent' || value === 'both' || value === 'value') return value;
  return 'value';
}

function gaugeUnitFactor(unit: unknown): number {
  const text = String(unit || '').trim().toLowerCase();
  if (!text || text === 'none' || text === 'auto' || text === 'custom') return 1;
  if (text === 'yi' || text === '亿' || text.includes('亿')) return 100000000;
  if (text === 'wan' || text === '万' || text.includes('万')) return 10000;
  if (text === 'qian' || text === 'thousand' || text === '千' || text.includes('千')) return 1000;
  const numericFactor = Number(text);
  return Number.isFinite(numericFactor) && numericFactor > 0 ? numericFactor : 1;
}

function gaugeDecimalPlaces(format?: GaugeValueFormat): number {
  const raw = Number(format?.decimalPlaces);
  if (!Number.isFinite(raw)) return 2;
  return Math.max(0, Math.min(6, Math.trunc(raw)));
}

function roundGaugeValue(value: number, decimalPlaces: number): number {
  const factor = Math.pow(10, decimalPlaces);
  return Math.round(value * factor) / factor;
}

export function gaugeUnitSuffix(format?: GaugeValueFormat): string {
  const unitSuffix = String(format?.unitSuffix || '').trim();
  if (unitSuffix) return unitSuffix;
  const unit = String(format?.unit || '').trim();
  if (!unit || unit === 'none' || unit === 'auto' || unit === 'custom') return '';
  if (unit === 'wan') return '万';
  if (unit === 'yi') return '亿';
  if (unit === 'qian' || unit === 'thousand') return '千';
  return unit;
}

export function gaugeDisplayValue(value: unknown, format?: GaugeValueFormat): number {
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue)) return 0;
  const decimalPlaces = gaugeDecimalPlaces(format);
  return roundGaugeValue(numericValue / gaugeUnitFactor(format?.unit), decimalPlaces);
}

export function formatGaugeAxisValue(value: unknown, format?: GaugeValueFormat): string {
  const numericValue = Number(value);
  const decimalPlaces = gaugeDecimalPlaces(format);
  const formatted = (Number.isFinite(numericValue) ? numericValue : 0).toLocaleString('zh-CN', {
    minimumFractionDigits: decimalPlaces,
    maximumFractionDigits: decimalPlaces,
  });
  return formatted + gaugeUnitSuffix(format);
}

export function formatGaugeValue(value: unknown, format?: GaugeValueFormat): string {
  return formatGaugeAxisValue(gaugeDisplayValue(value, format), format);
}

export function gaugePercentValue(value: unknown, target: unknown): number | null {
  const numericValue = Number(value);
  const numericTarget = Number(target);
  if (!Number.isFinite(numericValue) || !Number.isFinite(numericTarget) || numericTarget === 0) return null;
  return Math.round((numericValue / numericTarget) * 100 * 1_000_000) / 1_000_000;
}

export function formatGaugePercent(percent: number | null | undefined, label = '完成率'): string {
  if (typeof percent !== 'number' || !Number.isFinite(percent)) return '';
  const safeLabel = String(label || '完成率').trim() || '完成率';
  const formatted = percent.toLocaleString('zh-CN', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  return `${safeLabel}：${formatted}%`;
}

export function formatGaugeDetail(input: {
  mode?: unknown;
  valueText: string;
  percent?: number | null;
  percentLabel?: string;
}): string {
  const mode = normalizeGaugeDisplayMode(input.mode);
  const valueText = String(input.valueText || '').trim();
  const percentText = formatGaugePercent(input.percent, input.percentLabel);

  if (mode === 'percent') return percentText || valueText;
  if (mode === 'both') return [valueText, percentText].filter(Boolean).join('\n');
  return valueText;
}

export type ResponsiveGaugeOptionInput = {
  chartType?: 'gauge' | 'gaugeFull' | string;
  title?: string;
  value: unknown;
  targetValue?: unknown;
  maxValue?: unknown;
  format?: GaugeValueFormat;
  displayMode?: unknown;
  percentLabel?: string;
  size?: { width?: number; height?: number };
  typography: ChartTypographyScale;
  color?: string;
  valueSeriesId?: string;
  valueSeriesName?: string;
  valueMeasureId?: string;
  valueSourceName?: string;
  targetSeriesId?: string;
  targetSeriesName?: string;
  targetMeasureId?: string;
  targetSourceName?: string;
  renderTokens?: {
    text: { primary: string; secondary: string };
    chart: { axis: string; grid: string; palette: string[] };
    gauge?: { track: string; progress: string[]; pointer: string };
    state?: { positive?: string; warning?: string; negative?: string };
  };
};

function clampNumber(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function gaugeSize(input?: { width?: number; height?: number }) {
  const width = Number(input?.width) || 360;
  const height = Number(input?.height) || 240;
  const shortest = Math.max(120, Math.min(width, height));
  const tiny = width < 180 || height < 130;
  const compact = width < 280 || height < 190;
  const roomy = width >= 420 && height >= 260;
  return { width, height, shortest, tiny, compact, roomy };
}

export function buildResponsiveGaugeOption(input: ResponsiveGaugeOptionInput): any {
  const size = gaugeSize(input.size);
  const typography = { ...input.typography };
  const chartType = input.chartType === 'gaugeFull' ? 'gaugeFull' : 'gauge';
  const rawValue = Number(input.value) || 0;
  const rawTarget = Number(input.targetValue) || 0;
  const configuredMax = Number(input.maxValue) || 0;
  const rawMax = configuredMax > 0 ? configuredMax : (rawTarget > 0 ? rawTarget : Math.max(rawValue * 1.5, 100));
  const value = gaugeDisplayValue(rawValue, input.format);
  const max = Math.max(gaugeDisplayValue(rawMax, input.format), value, 1);
  const detailText = formatGaugeDetail({
    mode: input.displayMode,
    valueText: formatGaugeValue(rawValue, input.format),
    percent: gaugePercentValue(rawValue, rawTarget),
    percentLabel: input.percentLabel,
  });
  const percent = gaugePercentValue(rawValue, rawTarget);
  const detailFontSize = size.tiny
    ? Math.round(clampNumber(size.shortest * 0.08, typography.minimumVisual, Math.max(11, typography.minimumVisual)))
    : Math.round(clampNumber(size.shortest * 0.085, 12, chartType === 'gaugeFull' ? 22 : 24));
  const titleFontSize = Math.round(clampNumber(size.shortest * 0.055, 11, 15));
  const axisWidth = Math.round(clampNumber(size.shortest * (chartType === 'gaugeFull' ? 0.06 : 0.045), 8, chartType === 'gaugeFull' ? 20 : 14));
  const showAxisLabel = !size.compact;
  const showPointer = chartType === 'gaugeFull' && !size.compact;
  const gaugeProgress = input.renderTokens?.gauge?.progress || [];
  const color = gaugeProgress[0] || input.renderTokens?.chart.palette[0] || input.color || '#1677ff';
  const trackColor = input.renderTokens?.gauge?.track || input.renderTokens?.chart.grid || '#e5e7eb';
  const positive = input.renderTokens?.state?.positive || '#52c41a';
  const warning = input.renderTokens?.state?.warning || '#faad14';
  const negative = input.renderTokens?.state?.negative || '#ff4d4f';
  const fullGaugeStops = [
    gaugeProgress[0] || positive,
    gaugeProgress[1] || warning,
    gaugeProgress[2] || negative,
  ];
  const showDetailedScale = chartType === 'gaugeFull' && size.width >= 640 && size.height >= 360;
  const detailOffsetY = size.tiny
    ? '48%'
    : size.compact
      ? (chartType === 'gaugeFull' ? '58%' : '46%')
      : (chartType === 'gaugeFull' ? '48%' : '22%');
  const axisLabelFormatter = (tickValue: number) => {
    if (!showDetailedScale) {
      const tolerance = Math.max(1, max) * 1e-6;
      const isEndpoint = Math.abs(tickValue) <= tolerance || Math.abs(tickValue - max) <= tolerance;
      if (!isEndpoint) return '';
    }
    return formatGaugeAxisValue(tickValue, input.format);
  };

  return {
    title: { show: false },
    tooltip: { show: false },
    series: [{
      id: input.valueSeriesId,
      name: input.valueSeriesName,
      type: 'gauge',
      center: ['50%', size.tiny ? '52%' : (chartType === 'gaugeFull' ? '55%' : '56%')],
      radius: size.tiny ? '72%' : (size.compact ? '78%' : '84%'),
      startAngle: chartType === 'gaugeFull' ? 215 : 210,
      endAngle: chartType === 'gaugeFull' ? -35 : -30,
      min: 0,
      max,
      splitNumber: size.compact ? 4 : 5,
      progress: { show: true, width: axisWidth, roundCap: true, itemStyle: { color } },
      axisLine: { lineStyle: { width: axisWidth, color: chartType === 'gaugeFull' ? [[0.3, fullGaugeStops[0]], [0.7, fullGaugeStops[1]], [1, fullGaugeStops[2]]] : [[1, trackColor]] } },
      pointer: { show: showPointer, length: '58%', width: Math.max(3, Math.round(axisWidth * 0.32)), itemStyle: { color: input.renderTokens?.gauge?.pointer || color } },
      axisTick: { show: chartType === 'gaugeFull' && !size.compact, distance: -axisWidth, length: Math.max(4, Math.round(axisWidth * 0.4)) },
      splitLine: { show: chartType === 'gaugeFull' && !size.compact, distance: -axisWidth - 3, length: Math.max(8, Math.round(axisWidth * 0.7)) },
      axisLabel: { show: showAxisLabel, distance: chartType === 'gaugeFull' ? -Math.round(axisWidth * 2.2) : 6, fontFamily: CHART_FONT_FAMILY, fontSize: typography.axis, color: input.renderTokens?.text.secondary, formatter: axisLabelFormatter },
      detail: { valueAnimation: true, fontFamily: CHART_FONT_FAMILY, fontSize: detailFontSize, lineHeight: Math.round(detailFontSize * 1.35), fontWeight: 700, color: input.renderTokens?.text.primary, offsetCenter: [0, detailOffsetY], formatter: () => detailText },
      title: { show: false, offsetCenter: [0, chartType === 'gaugeFull' ? '78%' : '68%'], fontFamily: CHART_FONT_FAMILY, fontSize: typography.annotation, color: input.renderTokens?.text.secondary || '#64748b' },
      data: [{ value, name: input.title || input.valueSeriesName || '' }],
      __dashboardGaugeProjection: {
        valueMeasureId: input.valueMeasureId || '',
        valueSeriesId: input.valueSeriesId || '',
        valueSourceName: input.valueSourceName || '',
        valueDisplayName: input.valueSeriesName || '',
        targetMeasureId: input.targetMeasureId || '',
        targetSeriesId: input.targetSeriesId || '',
        targetSourceName: input.targetSourceName || '',
        targetDisplayName: input.targetSeriesName || '',
        rawValue,
        rawTarget,
        rawMax,
        displayValue: value,
        displayMax: max,
        percent,
      },
    }],
  };
}
