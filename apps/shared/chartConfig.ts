import { buildResponsiveGaugeOption } from './gaugeDisplay';
import { CHART_FONT_FAMILY, MINIMUM_CHART_FONT_SIZE, resolveChartGeometry } from './chartGeometry';
import { CARTESIAN_LABEL_VISUAL_DISTANCE } from './chartViewport';
import {
  createCartesianLabelLayoutSolver,
  estimateCartesianLabelTextWidth,
  type HorizontalBarLabelPlacement,
} from './cartesianLabelLayout';
import { measureText as measureZrenderText } from 'zrender/lib/contain/text.js';

export type ChartMeasure = {
  id?: string;
  field: string;
  displayName?: string;
  aggregation?: string;
  metricKind?: 'value' | 'ratio';
  numeratorField?: string;
  denominatorField?: string;
  numeratorAggregation?: string;
  denominatorAggregation?: string;
  ratioMultiplier?: number;
  color?: string;
  colorOpacity?: number;
  unit?: string;
  unitSuffix?: string;
  decimalPlaces?: number;
};

export type ChartViewConfigLike = {
  chartType?: string;
  title?: string;
  xField?: string[] | string;
  yFields?: Array<ChartMeasure | string>;
  barMeasures?: Array<ChartMeasure | string>;
  lineMeasures?: Array<ChartMeasure | string>;
  tableFields?: string[];
  showLabel?: boolean;
  lineSmooth?: boolean;
  barGap?: string;
  barCategoryGap?: string;
  barWidthMode?: 'auto' | 'fixed';
  labelPosition?: string;
  showXAxisLabels?: boolean;
  gaugeDisplayMode?: 'value' | 'percent' | 'both';
  gaugePercentLabel?: string;
  xAxisName?: string;
  leftYAxisName?: string;
  rightYAxisName?: string;
  showGridLines?: boolean;
  softenAxisLines?: boolean;
  roundedBars?: boolean;
  funnelSort?: 'ascending' | 'descending' | 'none';
  scatterSizeField?: string;
  bubbleSizeField?: string;
  line?: {
    smooth?: boolean;
    width?: number;
    area?: boolean;
    symbol?: 'none' | 'auto';
  };
  customStyle?: Record<string, unknown>;
};

export type NormalizedChartViewConfig = Omit<
  ChartViewConfigLike,
  'xField' | 'yFields' | 'barMeasures' | 'lineMeasures' | 'barWidthMode'
> & {
  chartType: string;
  xField: string[];
  yFields: ChartMeasure[];
  barMeasures: ChartMeasure[];
  lineMeasures: ChartMeasure[];
  barGap: string;
  barCategoryGap: string;
  barWidthMode: 'auto' | 'fixed';
};

type CartesianSeriesRole = {
  measure: ChartMeasure;
  type: 'bar' | 'line';
  yAxisIndex: 0 | 1;
  colorIndex: number;
};

type AxisOptionInput = {
  config: ChartViewConfigLike;
  rows: Array<Record<string, unknown>>;
  title?: string;
  colors?: string[];
  size?: { width?: number; height?: number };
  renderScale?: number;
  viewportTopInset?: number;
  formatValue?: (value: number, measure: ChartMeasure) => string;
  renderTokens?: {
    mode?: 'light' | 'dark';
    text: { primary: string; secondary: string; muted: string };
    border: { subtle: string };
    surface?: { plot: string; component?: string };
    chart: {
      axis: string;
      grid: string;
      palette: string[];
      barRadius: number;
      bar?: {
        radius?: number;
        maxWidth?: number;
        fillMode?: 'solid' | 'gradient' | 'glass';
        gradientStops?: string[];
        glow?: string;
      };
      line?: {
        width?: number;
        glow?: string;
        areaOpacity?: number;
        symbolSize?: number;
      };
      label?: { color?: string; fontSize?: number };
      legend?: { color?: string; inactiveColor?: string; itemWidth?: number; itemHeight?: number };
    };
    tooltip: { background: string; text: string; border: string };
  };
};

const DEFAULT_COLORS = ['#1677ff', '#52c41a', '#fa8c16', '#722ed1', '#13c2c2', '#eb2f96'];

function measureChartText(text: string, fontSize: number, fontFamily: string): number {
  return measureZrenderText(text, `${fontSize}px ${fontFamily}`).width;
}

function chartTextStyle(style: any, label = false): any {
  const source = style && typeof style === 'object' ? style : {};
  const rich = source.rich && typeof source.rich === 'object'
    ? Object.fromEntries(Object.entries(source.rich).map(([name, value]) => [
        name,
        chartTextStyle(value, label),
      ]))
    : source.rich;
  return {
    ...source,
    ...(rich ? { rich } : {}),
    fontFamily: CHART_FONT_FAMILY,
    ...(label ? { textBorderWidth: 0, textShadowBlur: 0 } : {}),
  };
}

function optionArray(value: any): any[] {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

function restoreOptionShape(source: any, next: any[]): any {
  if (!source) return source;
  return Array.isArray(source) ? next : next[0];
}

function chartAxisTypography(axis: any): any {
  if (!axis || typeof axis !== 'object') return axis;
  return {
    ...axis,
    axisLabel: chartTextStyle(axis.axisLabel),
    nameTextStyle: chartTextStyle(axis.nameTextStyle),
  };
}

function chartSeriesTypography(series: any): any {
  if (!series || typeof series !== 'object') return series;
  const next = { ...series };
  for (const key of ['label', 'endLabel', 'detail', 'title', 'axisLabel']) {
    if (series[key] && typeof series[key] === 'object') {
      next[key] = chartTextStyle(series[key], true);
    }
  }
  return next;
}

function withUnifiedChartTypography(option: any): any {
  const titles = optionArray(option.title).map((title) => ({
    ...(title || {}),
    textStyle: chartTextStyle(title?.textStyle),
    subtextStyle: chartTextStyle(title?.subtextStyle),
  }));
  const tooltips = optionArray(option.tooltip).map((tooltip) => ({
    ...(tooltip || {}),
    textStyle: chartTextStyle(tooltip?.textStyle),
  }));
  const legends = optionArray(option.legend).map((legend) => ({
    ...(legend || {}),
    textStyle: chartTextStyle(legend?.textStyle),
    pageTextStyle: chartTextStyle(legend?.pageTextStyle),
  }));
  return {
    ...option,
    textStyle: chartTextStyle(option.textStyle),
    title: restoreOptionShape(option.title, titles),
    tooltip: restoreOptionShape(option.tooltip, tooltips),
    legend: restoreOptionShape(option.legend, legends),
    xAxis: restoreOptionShape(option.xAxis, optionArray(option.xAxis).map(chartAxisTypography)),
    yAxis: restoreOptionShape(option.yAxis, optionArray(option.yAxis).map(chartAxisTypography)),
    series: restoreOptionShape(option.series, optionArray(option.series).map(chartSeriesTypography)),
  };
}

function requiresVisibleCartesianLabels(chartType: string): boolean {
  return ['bar', 'horizontalBar', 'line', 'area', 'combo'].includes(chartType);
}

function isLineLikeChartType(chartType: string): boolean {
  return chartType === 'line' || chartType === 'area' || chartType === 'miniTrend';
}

function isScatterLikeChartType(chartType: string): boolean {
  return chartType === 'scatter' || chartType === 'bubble';
}

function axisOptionSize(input?: { width?: number; height?: number }) {
  const width = Number(input?.width) || 360;
  const height = Number(input?.height) || 240;
  return {
    width,
    height,
    compact: width < 260 || height < 170,
    tiny: width < 200 || height < 140,
    roomy: width >= 560 && height >= 380,
    dashboardTight: width <= 560 || height <= 380,
  };
}

function normalizedOptionalFiniteNumber(value: unknown): number | undefined {
  if (value === undefined || value === null || String(value).trim() === '') return undefined;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : undefined;
}

function normalizedOptionalText(value: unknown): string | undefined {
  const text = String(value ?? '').trim();
  return text || undefined;
}

function normalizedPercentString(value: unknown, maximum: number, fallback: number): string {
  const text = String(value ?? '').trim();
  const numericText = text.endsWith('%') ? text.slice(0, -1).trim() : text;
  if (!numericText) return `${fallback}%`;
  const numeric = Number(numericText);
  const resolved = Number.isFinite(numeric) ? Math.max(0, Math.min(maximum, numeric)) : fallback;
  return `${resolved}%`;
}

export function normalizeMeasure(input: ChartMeasure | string | undefined | null): ChartMeasure | null {
  if (!input) return null;
  if (typeof input === 'string') {
    const field = input.trim();
    return field ? { field, aggregation: 'SUM' } : null;
  }
  const field = String(input.field || '').trim();
  if (!field) return null;
  return {
    id: normalizedOptionalText(input.id),
    field,
    displayName: input.displayName || undefined,
    aggregation: input.aggregation || 'SUM',
    metricKind: input.metricKind || undefined,
    numeratorField: input.numeratorField || undefined,
    denominatorField: input.denominatorField || undefined,
    numeratorAggregation: input.numeratorAggregation || undefined,
    denominatorAggregation: input.denominatorAggregation || undefined,
    ratioMultiplier: normalizedOptionalFiniteNumber(input.ratioMultiplier),
    color: input.color || undefined,
    colorOpacity: Number.isFinite(Number(input.colorOpacity)) ? Number(input.colorOpacity) : undefined,
    unit: normalizedOptionalText(input.unit),
    unitSuffix: normalizedOptionalText(input.unitSuffix),
    decimalPlaces: input.decimalPlaces,
  };
}

export function normalizeMeasureList(input: unknown): ChartMeasure[] {
  if (!Array.isArray(input)) return [];
  return input.map((item) => normalizeMeasure(item as ChartMeasure | string)).filter(Boolean) as ChartMeasure[];
}

export function isLineLikeMeasure(measure: ChartMeasure): boolean {
  const field = measure.field || '';
  const unit = String(measure.unit || measure.unitSuffix || '');
  return measure.metricKind === 'ratio'
    || unit.includes('%')
    || /率|比|占比|完成|同比|环比|ROI|roi|Rate|Ratio/i.test(field);
}

export function splitComboMeasures(measures: ChartMeasure[]): { barMeasures: ChartMeasure[]; lineMeasures: ChartMeasure[] } {
  const barMeasures: ChartMeasure[] = [];
  const lineMeasures: ChartMeasure[] = [];
  for (const measure of measures) {
    if (isLineLikeMeasure(measure)) lineMeasures.push(measure);
    else barMeasures.push(measure);
  }
  if (barMeasures.length === 0 && lineMeasures.length > 0) {
    barMeasures.push(lineMeasures.shift() as ChartMeasure);
  }
  if (lineMeasures.length === 0 && barMeasures.length > 1) {
    lineMeasures.push(barMeasures.pop() as ChartMeasure);
  }
  return { barMeasures, lineMeasures };
}

function uniqueMeasuresByField(measures: ChartMeasure[]): ChartMeasure[] {
  const seen = new Set<string>();
  return measures.filter((measure) => {
    if (!measure.field || seen.has(measure.field)) return false;
    seen.add(measure.field);
    return true;
  });
}

export function normalizeChartViewConfig(raw: ChartViewConfigLike = {}): NormalizedChartViewConfig {
  const chartType = raw.chartType || 'bar';
  const xField = Array.isArray(raw.xField)
    ? raw.xField.filter(Boolean).map(String)
    : raw.xField
      ? [String(raw.xField)]
      : [];
  const legacyMeasures = normalizeMeasureList(raw.yFields);
  let barMeasures = normalizeMeasureList(raw.barMeasures);
  let lineMeasures = normalizeMeasureList(raw.lineMeasures);

  if (chartType === 'combo') {
    if (barMeasures.length === 0 && lineMeasures.length === 0) {
      const split = splitComboMeasures(legacyMeasures);
      barMeasures = split.barMeasures;
      lineMeasures = split.lineMeasures;
    }
    lineMeasures = uniqueMeasuresByField(lineMeasures);
    const lineFields = new Set(lineMeasures.map((measure) => measure.field));
    barMeasures = uniqueMeasuresByField(barMeasures)
      .filter((measure) => !lineFields.has(measure.field));
  } else if (isLineLikeChartType(chartType)) {
    if (lineMeasures.length === 0) lineMeasures = legacyMeasures;
  } else {
    if (barMeasures.length === 0) barMeasures = legacyMeasures;
  }

  const yFields = chartType === 'bubble'
    ? legacyMeasures
    : chartType === 'combo'
    ? [...barMeasures, ...lineMeasures]
    : isLineLikeChartType(chartType)
      ? lineMeasures
      : barMeasures.length > 0
        ? barMeasures
        : legacyMeasures;

  const supportedKeys: ReadonlyArray<keyof ChartViewConfigLike> = [
    'chartType',
    'title',
    'tableFields',
    'showLabel',
    'lineSmooth',
    'barGap',
    'barCategoryGap',
    'barWidthMode',
    'labelPosition',
    'showXAxisLabels',
    'gaugeDisplayMode',
    'gaugePercentLabel',
    'xAxisName',
    'leftYAxisName',
    'rightYAxisName',
    'showGridLines',
    'softenAxisLines',
    'roundedBars',
    'funnelSort',
    'scatterSizeField',
    'bubbleSizeField',
    'line',
    'customStyle',
  ];
  const supported = Object.fromEntries(supportedKeys.flatMap((key) => (
    Object.prototype.hasOwnProperty.call(raw, key) ? [[key, raw[key]]] : []
  ))) as ChartViewConfigLike;
  const customStyle = raw.customStyle && typeof raw.customStyle === 'object'
    ? raw.customStyle
    : {};
  const configuredBarMaxWidth = normalizedOptionalFiniteNumber(customStyle.barMaxWidth);
  const barWidthMode = raw.barWidthMode === 'fixed'
    ? 'fixed'
    : raw.barWidthMode === 'auto'
      ? 'auto'
      : configuredBarMaxWidth === undefined
        ? 'auto'
        : 'fixed';

  return {
    ...supported,
    chartType,
    xField,
    yFields,
    barMeasures,
    lineMeasures,
    barGap: normalizedPercentString(raw.barGap, 100, 30),
    barCategoryGap: normalizedPercentString(raw.barCategoryGap, 80, 20),
    barWidthMode,
  };
}

export function chartMeasuresForQuery(raw: ChartViewConfigLike = {}): ChartMeasure[] {
  return normalizeChartViewConfig(raw).yFields.filter((item) => item.field);
}

function readValue(row: Record<string, unknown>, measure: ChartMeasure): number | null {
  const direct = row[measure.field];
  if (direct === null) return null;
  if (direct !== undefined && direct !== '') {
    const numeric = Number(direct);
    return Number.isFinite(numeric) ? numeric : null;
  }
  const aliasKey = measure.field + '(' + (measure.aggregation || 'SUM') + ')';
  const aliasValue = row[aliasKey];
  if (aliasValue === null) return null;
  if (aliasValue === undefined || aliasValue === '') return 0;
  const numeric = Number(aliasValue);
  return Number.isFinite(numeric) ? numeric : null;
}

function categoryLabel(row: Record<string, unknown>, fields: string[]): string {
  if (fields.length === 0) return '';
  return fields.map((field) => String(row[field] ?? '')).join(' / ');
}

function radialCategoryData(
  rows: Array<Record<string, unknown>>,
  categoryFields: string[],
  measure: ChartMeasure,
  fallbackPrefix: string,
): Array<{ name: string; value: number | null }> {
  const data: Array<{ name: string; value: number | null }> = [];
  const indexByName = new Map<string, number>();
  rows.forEach((row, index) => {
    const name = categoryLabel(row, categoryFields) || `${fallbackPrefix}${index + 1}`;
    const value = readValue(row, measure);
    const existingIndex = indexByName.get(name);
    if (existingIndex === undefined) {
      indexByName.set(name, data.length);
      data.push({ name, value });
      return;
    }
    const existing = data[existingIndex];
    existing.value = existing.value === null
      ? value
      : value === null
        ? existing.value
        : existing.value + value;
  });
  return data;
}

function radialChartLayout(size: ReturnType<typeof axisOptionSize>, showLegend: boolean) {
  const legendHeight = size.compact ? 20 : 24;
  const legendBandHeight = showLegend ? legendHeight + 5 : 0;
  const plotTop = size.compact ? 6 : 12;
  const plotBottom = showLegend
    ? legendBandHeight + (size.compact ? 8 : 10)
    : size.compact ? 6 : 12;
  const plotHeight = Math.max(16, size.height - plotTop - plotBottom);
  const centerY = plotTop + plotHeight / 2;
  const outerRadius = Math.max(8, Math.floor(Math.min(size.width * 0.34, plotHeight * 0.46)));
  return {
    legendHeight,
    legendBandHeight,
    plotTop,
    plotBottom,
    plotHeight,
    centerY,
    outerRadius,
  };
}

function measureLabel(measure: ChartMeasure): string {
  return String(measure.displayName || measure.field || '').trim();
}

function measureAuditId(measure: ChartMeasure): string {
  return String(measure.id || measure.field || measureLabel(measure)).trim();
}

function measureAuditIds(measures: ChartMeasure[]): string[] {
  return measures.map(measureAuditId).filter(Boolean);
}

function seriesIdPart(value: unknown): string {
  return encodeURIComponent(String(value ?? '').trim());
}

function measureSeriesIds(measures: ChartMeasure[]): string[] {
  const businessIdCounts = new Map<string, number>();
  measures.forEach((measure) => {
    const businessId = String(measure.id || '').trim();
    if (businessId) businessIdCounts.set(businessId, (businessIdCounts.get(businessId) || 0) + 1);
  });
  const occurrences = new Map<string, number>();
  return measures.map((measure) => {
    const businessId = String(measure.id || '').trim();
    const base = businessId && businessIdCounts.get(businessId) === 1
      ? `measure:${seriesIdPart(businessId)}`
      : businessId
        ? [
            'measure:duplicate',
            seriesIdPart(businessId),
            seriesIdPart(measure.field),
            seriesIdPart(measure.aggregation || 'SUM'),
            seriesIdPart(measure.metricKind || 'value'),
          ].join(':')
        : [
            'measure:fallback',
            seriesIdPart(measure.field),
            seriesIdPart(measure.aggregation || 'SUM'),
            seriesIdPart(measure.metricKind || 'value'),
          ].join(':');
    const occurrence = (occurrences.get(base) || 0) + 1;
    occurrences.set(base, occurrence);
    return occurrence === 1 ? base : `${base}:${occurrence}`;
  });
}

function measureSeriesBindings(measures: ChartMeasure[]) {
  const seriesIds = measureSeriesIds(measures);
  return measures.map((measure, index) => ({
    measure,
    seriesId: seriesIds[index],
    seriesName: measureLabel(measure),
  }));
}

function normalizedUnitText(unit: unknown, unitSuffix?: string): string {
  if (unitSuffix) return unitSuffix;
  const text = String(unit || '').trim();
  if (!text || text === 'none' || text === 'custom') return '';
  if (text === 'wan') return '万';
  if (text === 'yi') return '亿';
  if (text === 'qian' || text === 'thousand') return '千';
  if (text === 'auto') return '';
  return text;
}

function normalizedUnitFactor(unit: unknown): number {
  const text = String(unit || '').trim().toLowerCase();
  if (!text || text === 'none' || text === 'auto' || text === 'custom') return 1;
  if (text === 'yi' || text === '亿' || text.includes('亿')) return 100000000;
  if (text === 'wan' || text === '万' || text.includes('万')) return 10000;
  if (text === 'qian' || text === 'thousand' || text === '千' || text.includes('千')) return 1000;
  return 1;
}

function resolvedMeasureSuffix(measure: ChartMeasure): string {
  const explicitSuffix = normalizedUnitText(measure.unit, measure.unitSuffix);
  if (explicitSuffix) return explicitSuffix;
  const explicitUnitSelection = String(measure.unit || '').trim().toLowerCase();
  if (explicitUnitSelection === 'custom') return '';
  const ratioLike = measure.metricKind === 'ratio'
    || String(measure.aggregation || '').toUpperCase() === 'RATIO';
  return ratioLike && Number(measure.ratioMultiplier ?? 100) === 100 ? '%' : '';
}

function formatMeasureValue(value: number, measure: ChartMeasure): string {
  const decimals = measure.decimalPlaces ?? 2;
  const factor = normalizedUnitFactor(measure.unit);
  const suffix = resolvedMeasureSuffix(measure);
  return (value / factor).toLocaleString('zh-CN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }) + suffix;
}

function formatOptionalMeasureValue(
  value: unknown,
  measure: ChartMeasure,
  formatter: (value: number, measure: ChartMeasure) => string,
): string {
  if (value === null || value === undefined || value === '') return '--';
  const numeric = Number(value);
  return Number.isFinite(numeric) ? formatter(numeric, measure) : '--';
}

function axisLabelFormatter(measures: ChartMeasure[]) {
  const availableMeasures = measures.filter((item) => item.field);
  if (availableMeasures.length === 0) return undefined;
  const factors = [...new Set(availableMeasures.map((item) => normalizedUnitFactor(item.unit)))];
  const suffixes = [...new Set(availableMeasures.map((item) => resolvedMeasureSuffix(item)))];
  if (factors.length !== 1 || suffixes.length !== 1) return undefined;
  const first = availableMeasures[0];
  const decimals = first.decimalPlaces ?? 2;
  const factor = factors[0];
  const suffix = suffixes[0];
  return (value: number) => {
    const numeric = Number(value) || 0;
    if (factor === 1 && !suffix && Math.abs(numeric) >= 100000000) {
      return (numeric / 100000000).toLocaleString('zh-CN', {
        minimumFractionDigits: 0,
        maximumFractionDigits: Math.min(decimals, 2),
      }) + '亿';
    }
    if (factor === 1 && !suffix && Math.abs(numeric) >= 10000000) {
      return (numeric / 10000).toLocaleString('zh-CN', {
        minimumFractionDigits: 0,
        maximumFractionDigits: Math.min(decimals, 2),
      }) + '万';
    }
    return (numeric / factor).toLocaleString('zh-CN', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }) + suffix;
  };
}

function compactAxisLabelText(value: string) {
  return value
    .replace(/(-?\d[\d,]*)\.0+(?=\D|$)/g, '$1')
    .replace(/(-?\d[\d,]*\.\d*?[1-9])0+(?=\D|$)/g, '$1');
}

function niceAxisLabelExtent(values: number[], splitNumber: number): number[] {
  if (values.length === 0) return [0];
  const minimum = Math.min(0, ...values);
  const maximum = Math.max(0, ...values);
  const span = maximum - minimum;
  if (!(span > 0)) return [minimum];

  const roughInterval = span / Math.max(1, Math.round(splitNumber));
  const exponent = Math.floor(Math.log10(roughInterval));
  const magnitude = 10 ** exponent;
  const fraction = roughInterval / magnitude;
  const niceFraction = fraction < 1.5
    ? 1
    : fraction < 2.5
      ? 2
      : fraction < 4
        ? 3
        : fraction < 7
          ? 5
          : 10;
  const interval = niceFraction * magnitude;
  return [...new Set([
    minimum,
    maximum,
    Math.floor(minimum / interval) * interval,
    Math.ceil(maximum / interval) * interval,
  ])];
}

function valueAxisLabels(
  rows: Record<string, unknown>[],
  measures: ChartMeasure[],
  splitNumber = 5,
): string[] {
  const formatter = axisLabelFormatter(measures);
  const values = measures
    .flatMap((measure) => rows.map((row) => readValue(row, measure)))
    .filter((value): value is number => value !== null);
  const formatValue = formatter || ((value: number) => Number(value).toLocaleString('zh-CN', {
    maximumFractionDigits: 2,
  }));
  return niceAxisLabelExtent(values, splitNumber).map((value) => formatValue(value));
}

function numericAxisLabels(values: number[]): string[] {
  const finite = values.filter((value) => Number.isFinite(value));
  const extrema = finite.length > 0 ? [Math.min(0, ...finite), Math.max(0, ...finite)] : [0];
  return extrema.map((value) => compactAxisLabelText(value.toLocaleString('zh-CN', {
    maximumFractionDigits: 2,
  })));
}

function normalizeLabelPosition(chartType: string, rawPosition: unknown): string {
  const raw = String(rawPosition || 'auto');
  const position = raw === 'none' && requiresVisibleCartesianLabels(chartType) ? 'auto' : raw;
  if (position === 'none') return position;
  if (position === 'auto') return chartType === 'horizontalBar' ? 'auto' : 'top';
  if (chartType === 'horizontalBar' && (position === 'top' || position === 'bottom')) return 'inside';
  return position;
}

function cartesianSeriesRoles(config: NormalizedChartViewConfig): CartesianSeriesRole[] {
  if (config.chartType === 'combo') {
    return [
      ...config.barMeasures.map((measure, colorIndex) => ({
        measure,
        type: 'bar' as const,
        yAxisIndex: 0 as const,
        colorIndex,
      })),
      ...config.lineMeasures.map((measure, index) => ({
        measure,
        type: 'line' as const,
        yAxisIndex: 1 as const,
        colorIndex: config.barMeasures.length + index,
      })),
    ];
  }

  const type: 'bar' | 'line' = isLineLikeChartType(config.chartType) ? 'line' : 'bar';
  return config.yFields.map((measure, colorIndex) => ({
    measure,
    type,
    yAxisIndex: 0,
    colorIndex,
  }));
}

function normalizedOpacity(value: unknown): number | undefined {
  const raw = Number(value);
  if (!Number.isFinite(raw)) return undefined;
  const normalized = raw > 1 ? raw / 100 : raw;
  return Math.max(0, Math.min(1, normalized));
}

function readableLogicalFontSize(baseFontSize: number, renderScale: number): number {
  const visualFontSize = Math.max(MINIMUM_CHART_FONT_SIZE, baseFontSize);
  return Math.round((visualFontSize / renderScale) * 1000) / 1000;
}

function logicalCartesianLabelDistance(type: 'bar' | 'line', renderScale: number): number {
  return CARTESIAN_LABEL_VISUAL_DISTANCE[type] / renderScale;
}

function seriesColor(input: {
  color?: string;
  fallback: string;
  seriesIndex?: number;
  type: 'bar' | 'line';
  orientation?: 'horizontal' | 'vertical';
  renderTokens?: AxisOptionInput['renderTokens'];
}) {
  const chart = input.renderTokens?.chart;
  const lightMode = input.renderTokens?.mode === 'light';
  const gradientStops = Array.isArray(chart?.bar?.gradientStops)
    ? chart.bar.gradientStops.filter((color): color is string => typeof color === 'string' && color.trim().length > 0)
    : [];
  const isHorizontalGradient = input.orientation === 'horizontal';
  const themedGradient = (stops: string[]) => ({
    type: 'linear',
    x: 0,
    y: 0,
    x2: isHorizontalGradient ? 1 : 0,
    y2: isHorizontalGradient ? 0 : 1,
    colorStops: stops.map((color, index, items) => ({
      offset: items.length === 1 ? 1 : index / (items.length - 1),
      color,
    })),
  });
  if (
    input.type === 'bar' &&
    !lightMode &&
    chart?.bar?.fillMode !== 'solid' &&
    gradientStops.length > 1
  ) {
    const seriesIndex = Math.max(0, Number(input.seriesIndex) || 0);
    if (seriesIndex === 0 || !chart?.palette?.length) return themedGradient(gradientStops);
    const paletteColor = chart.palette[seriesIndex % chart.palette.length] || input.fallback;
    return themedGradient([paletteColor, gradientStops[gradientStops.length - 1]]);
  }
  if (chart?.palette?.length) return input.fallback;
  if (input.color) return input.color;
  return input.fallback;
}

function labelGuideColor(tokens: AxisOptionInput['renderTokens']): string {
  if (tokens?.mode === 'dark') return 'rgba(210, 236, 255, 0.38)';
  return 'rgba(72, 97, 115, 0.34)';
}

function visibleEffectColor(value: unknown): string | undefined {
  const text = String(value || '').trim();
  if (!text || text === 'transparent' || /rgba\([^)]*,\s*0(?:\.0+)?\)$/i.test(text)) return undefined;
  return text;
}

function opaqueRgb(value: unknown): [number, number, number] | undefined {
  const text = String(value || '').trim();
  const hex = text.match(/^#([0-9a-f]{6})$/i)?.[1];
  if (hex) {
    return [0, 2, 4].map((offset) => parseInt(hex.slice(offset, offset + 2), 16)) as [number, number, number];
  }
  const rgb = text.match(/^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)(?:\s*,\s*(1(?:\.0+)?))?\s*\)$/i);
  if (!rgb) return undefined;
  return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])].map((channel) => (
    Math.max(0, Math.min(255, channel))
  )) as [number, number, number];
}

function colorContrastRatio(first: unknown, second: unknown): number | undefined {
  const luminance = (value: unknown) => {
    const rgb = opaqueRgb(value);
    if (!rgb) return undefined;
    const channels = rgb.map((channel) => {
      const normalized = channel / 255;
      return normalized <= 0.04045
        ? normalized / 12.92
        : ((normalized + 0.055) / 1.055) ** 2.4;
    });
    return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  };
  const left = luminance(first);
  const right = luminance(second);
  if (left === undefined || right === undefined) return undefined;
  return (Math.max(left, right) + 0.05) / (Math.min(left, right) + 0.05);
}

function readableLabelColor(preferred: string, backgrounds: unknown[], mode?: 'light' | 'dark'): string {
  const candidates = [preferred, '#FFFFFF', '#000000'];
  let best = preferred;
  let bestMinimum = -1;
  for (const candidate of candidates) {
    const ratios = backgrounds.map((background) => colorContrastRatio(candidate, background));
    if (ratios.some((ratio) => ratio === undefined)) continue;
    const minimum = Math.min(...ratios as number[]);
    if (minimum > bestMinimum) {
      best = candidate;
      bestMinimum = minimum;
    }
    if (candidate === preferred && minimum >= 4.5) return preferred;
  }
  if (bestMinimum >= 4.5) return best;
  return mode === 'dark' ? '#000000' : '#FFFFFF';
}

function fillContrastBackgrounds(fill: unknown, fallback: string): unknown[] {
  if (typeof fill === 'string') return [fill];
  const stops = (fill as { colorStops?: Array<{ color?: unknown }> })?.colorStops;
  const colors = Array.isArray(stops) ? stops.map((stop) => stop.color).filter(Boolean) : [];
  return colors.length ? colors : [fallback];
}

function buildLabelLayout(input: {
  visible: boolean;
  seriesIndex: number;
  type: 'bar' | 'line';
  orientation: 'horizontal' | 'vertical';
  solver: ReturnType<typeof createCartesianLabelLayoutSolver>;
  values: unknown[];
  distance: number;
  horizontalPlacement?: (dataIndex: number) => HorizontalBarLabelPlacement;
}) {
  if (!input.visible) return { hideOverlap: false };
  return input.solver.layoutForSeries({
    seriesIndex: input.seriesIndex,
    type: input.type,
    orientation: input.orientation,
    values: input.values,
    labelDistance: input.distance,
    horizontalPlacement: input.horizontalPlacement,
  });
}

export function buildAxisChartOption(input: AxisOptionInput): any {
  const config = normalizeChartViewConfig(input.config);
  const rows = input.rows || [];
  const colors = input.colors || input.renderTokens?.chart.palette || DEFAULT_COLORS;
  const formatValue = input.formatValue || formatMeasureValue;
  const size = axisOptionSize(input.size);
  const renderScale = Math.max(0.05, Number(input.renderScale) || 1);
  const visuallyCompact = size.width * renderScale < 300 || size.height * renderScale < 190;
  const estimatedValueSplitNumber = size.width * renderScale < 200 || size.height * renderScale < 140
    ? 2
    : visuallyCompact
      ? 3
      : 5;
  let axisFontSize = readableLogicalFontSize(visuallyCompact ? 9 : 10, renderScale);
  const categories = rows.map((row) => categoryLabel(row, config.xField));
  const isHorizontal = config.chartType === 'horizontalBar';
  const isMiniTrend = config.chartType === 'miniTrend';
  const showCartesianAxis = !isMiniTrend;
  const customStyle = config.customStyle || {};
  const showGridLines = config.showGridLines !== false;
  const softenAxisLines = config.softenAxisLines !== false;
  const roundedBars = config.roundedBars !== false;
  const axisColor = String(customStyle.axisColor || input.renderTokens?.chart.axis || (softenAxisLines ? '#d7dde8' : '#9aa4b2'));
  const splitLineColor = String(customStyle.splitLineColor || input.renderTokens?.chart.grid || '#e9edf3');
  const configuredRadius = Number(customStyle.barRadius);
  const barToken = input.renderTokens?.chart.bar;
  const lineToken = input.renderTokens?.chart.line;
  const labelToken = input.renderTokens?.chart.label;
  const legendToken = input.renderTokens?.chart.legend;
  const barRadius = Number.isFinite(configuredRadius) ? Math.max(0, configuredRadius) : (barToken?.radius ?? input.renderTokens?.chart.barRadius ?? 4);
  const axisVisual = {
    axisLine: { show: true, lineStyle: { color: axisColor, width: 1 } },
    axisTick: { show: true, lineStyle: { color: axisColor, width: 1 } },
    splitLine: { show: showGridLines, lineStyle: { color: splitLineColor, width: 1, type: 'dashed' } },
  };
  const dataLabelsVisible = true;

  const seriesRoles = cartesianSeriesRoles(config);
  const seriesBindings = measureSeriesBindings(seriesRoles.map((role) => role.measure));
  const seriesMeasures = seriesBindings.map((binding) => binding.measure);
  const seriesMeasureById = new Map(
    seriesBindings.map((binding) => [binding.seriesId, binding.measure]),
  );
  const seriesNameCounts = new Map<string, number>();
  seriesBindings.forEach((binding) => {
    seriesNameCounts.set(binding.seriesName, (seriesNameCounts.get(binding.seriesName) || 0) + 1);
  });
  const seriesMeasureByUniqueName = new Map(
    seriesBindings
      .filter((binding) => seriesNameCounts.get(binding.seriesName) === 1)
      .map((binding) => [binding.seriesName, binding.measure]),
  );
  const leftAxisMeasures = seriesRoles
    .filter((role) => role.yAxisIndex === 0)
    .map((role) => role.measure);
  const rightAxisMeasures = seriesRoles
    .filter((role) => role.yAxisIndex === 1)
    .map((role) => role.measure);
  const leftAxisName = config.leftYAxisName || '';
  const rightAxisName = config.rightYAxisName || '';
  const legendRequested = !isMiniTrend && seriesRoles.length > 1;
  const hasDualValueAxes = config.chartType === 'combo' && rightAxisMeasures.length > 0;
  const showXAxisLabels = !isMiniTrend;
  const showVerticalValueAxisMinLabel = !visuallyCompact;
  const showVerticalValueAxisMaxLabel = false;
  const baseDataLabelFontSize = Math.max(
    MINIMUM_CHART_FONT_SIZE,
    Number(labelToken?.fontSize) || MINIMUM_CHART_FONT_SIZE,
  );
  let dataLabelFontSize = readableLogicalFontSize(baseDataLabelFontSize, renderScale);
  const dataLabelTexts = seriesMeasures.flatMap((measure) => rows.map((row) => (
    formatOptionalMeasureValue(readValue(row, measure), measure, formatValue)
  )));
  const estimatedLabelWidth = Math.max(
    dataLabelFontSize,
    ...dataLabelTexts.map((text) => estimateCartesianLabelTextWidth(
      text,
      dataLabelFontSize,
      CHART_FONT_FAMILY,
      measureChartText,
    )),
  );
  const estimatedLabelHeight = Math.max(10, dataLabelFontSize);
  const longestCategoryWidth = Math.max(
    axisFontSize,
    ...categories.map((text) => estimateCartesianLabelTextWidth(
      text,
      axisFontSize,
      CHART_FONT_FAMILY,
      measureChartText,
    )),
  );
  const resolvedLabelPosition = normalizeLabelPosition(config.chartType, config.labelPosition);
  const configuredFixedBarWidth = config.barWidthMode === 'fixed'
    ? normalizedOptionalFiniteNumber(customStyle.barMaxWidth)
    : undefined;
  const viewportLabelPlacement: 'above' | 'auto' | 'inside' | 'right' = isHorizontal && resolvedLabelPosition === 'auto'
    ? 'auto'
    : resolvedLabelPosition === 'right'
      ? 'right'
      : resolvedLabelPosition === 'inside' || resolvedLabelPosition === 'insideRight' || resolvedLabelPosition === 'bottom'
        ? 'inside'
        : 'above';
  const geometry = resolveChartGeometry({
    chartType: config.chartType,
    fontFamily: CHART_FONT_FAMILY,
    measureText: measureChartText,
    logicalSize: { width: size.width, height: size.height },
    renderScale,
    categories,
    totalSeriesCount: seriesRoles.length,
    barSeriesCount: seriesRoles.filter((role) => role.type === 'bar').length,
    legendRequested,
    axisFontSize,
    dataLabelFontSize,
    titleFontSize: 13,
    longestValueLabelWidth: estimatedLabelWidth,
    categoryGapPercent: config.barCategoryGap,
    seriesGapPercent: config.barGap,
    widthMode: config.barWidthMode,
    fixedWidth: configuredFixedBarWidth,
    viewportInput: {
      title: { visible: false, height: 0 },
      legend: {
        visible: legendRequested,
        position: legendRequested ? 'bottom' : 'none',
        height: legendRequested
          ? Math.ceil((visuallyCompact ? 20 : 24) / renderScale)
          : 0,
      },
      axes: {
      x: {
        visible: showCartesianAxis && showXAxisLabels,
        type: isHorizontal ? 'value' : 'category',
        labels: isHorizontal ? valueAxisLabels(rows, config.yFields, estimatedValueSplitNumber) : categories,
        fontSize: axisFontSize,
      },
      yLeft: {
        visible: showCartesianAxis,
        type: isHorizontal ? 'category' : 'value',
        labels: isHorizontal
          ? categories
          : valueAxisLabels(rows, leftAxisMeasures, estimatedValueSplitNumber),
        fontSize: axisFontSize,
      },
      yRight: hasDualValueAxes
        ? {
            visible: showCartesianAxis,
            type: 'value',
            labels: valueAxisLabels(rows, rightAxisMeasures, estimatedValueSplitNumber),
            fontSize: axisFontSize,
          }
        : undefined,
      },
      dataLabels: {
      visible: dataLabelsVisible,
      placement: viewportLabelPlacement,
      labels: dataLabelTexts,
      fontSize: dataLabelFontSize,
      laneCount: isHorizontal ? Math.max(1, seriesRoles.length) : 4,
      distance: isHorizontal ? logicalCartesianLabelDistance('bar', renderScale) : 0,
        minimumFontSize: MINIMUM_CHART_FONT_SIZE / renderScale,
      textBorderWidth: 0,
      },
      topOverlay: {
      visible: Number(input.viewportTopInset) > 0,
      height: Math.max(0, Number(input.viewportTopInset) || 0),
      },
      categoryNavigation: {
      categoryCount: rows.length,
      seriesCount: seriesRoles.length,
      longestCategoryWidth: longestCategoryWidth * renderScale,
      longestValueLabelWidth: estimatedLabelWidth * renderScale,
      labelHeight: estimatedLabelHeight * renderScale,
      },
    },
  });
  const viewport = geometry.viewport;
  const prioritizeCoreLabels = viewport.prioritizeCoreLabels;
  axisFontSize = geometry.strategy.text.axisFontSize;
  dataLabelFontSize = geometry.strategy.text.labelFontSize;
  const showLegend = viewport.legend.visible && !size.tiny;
  const valueSplitNumber = geometry.strategy.axis.valueSplitNumber;
  const showValueAxisLabels = geometry.strategy.axis.reserveOutsideLabels;
  const showAxisNames = geometry.strategy.axis.showNames;
  const visibleCategoryCount = Math.max(1, viewport.navigator.visibleCount || rows.length);
  const resolvedBarMaxWidth = geometry.bar.barMaxWidth;
  const constrainedRightLabelWidth = isHorizontal
    && resolvedLabelPosition === 'right'
    && viewport.dataLabels.rightTextMaxWidth !== undefined
    && viewport.dataLabels.rightTextMaxWidth < estimatedLabelWidth - 0.5
    ? Math.max(1, viewport.dataLabels.rightTextMaxWidth)
    : undefined;
  const accessibleMicroRightLabels = isHorizontal
    && resolvedLabelPosition === 'right'
    && viewport.dataLabels.layoutFeasible === false
    && viewport.dataLabels.visibilityMode === 'accessibleMicro';
  const explicitRightLabelFontSize = viewport.dataLabels.fontSize ?? dataLabelFontSize;
  const explicitRightLabelLineHeight = isHorizontal && resolvedLabelPosition === 'right'
    ? viewport.dataLabels.lineHeight
    : undefined;
  const explicitRightCategorySlotHeight = viewport.dataLabels.categorySlotHeight;
  const explicitRightLaneOffsets = viewport.dataLabels.laneOffsets || [];
  const explicitRightLaneColumnOffsets = viewport.dataLabels.laneColumnOffsets || [];
  const inlineHorizontalLabelFontSize = dataLabelFontSize;
  const plotLabelWidth = Math.max(1, size.width - viewport.grid.left - viewport.grid.right);
  const horizontalValuesBySeries = seriesRoles.map((role) => rows.map((row) => readValue(row, role.measure)));
  const effectiveGrid = viewport.grid;
  const horizontalFiniteValues = horizontalValuesBySeries.flatMap((values) => (
    values.map(Number).filter(Number.isFinite)
  ));
  let horizontalValueMinimum = Math.min(0, ...horizontalFiniteValues);
  let horizontalValueMaximum = Math.max(0, ...horizontalFiniteValues);
  if (horizontalValueMinimum === horizontalValueMaximum) {
    horizontalValueMinimum = -1;
    horizontalValueMaximum = 1;
  }
  const effectiveBarCategoryGapPercent = geometry.bar.categoryGapPercent;
  const constrainedPlotLabelWidth = estimatedLabelWidth > plotLabelWidth
    && (!isHorizontal || seriesRoles.length === 1)
    ? plotLabelWidth
    : undefined;
  const verticalLabelTopClearance = !isHorizontal
    && showCartesianAxis
    && (viewport.axes.yLeft.inside || viewport.axes.yRight.inside)
    ? axisFontSize
    : 0;
  const labelLayoutSolver = createCartesianLabelLayoutSolver({
    width: Math.max(1, size.width - effectiveGrid.left - effectiveGrid.right),
    height: Math.max(1, size.height - effectiveGrid.top - effectiveGrid.bottom),
    originX: effectiveGrid.left,
    originY: effectiveGrid.top,
    categoryCount: visibleCategoryCount,
    seriesCount: Math.max(1, seriesRoles.length),
    estimatedLabelWidth,
    estimatedLabelHeight,
    fontSize: inlineHorizontalLabelFontSize,
    minimumFontSize: MINIMUM_CHART_FONT_SIZE / renderScale,
    topClearance: verticalLabelTopClearance,
    leftClearance: !isHorizontal && viewport.axes.yLeft.inside
      ? viewport.axes.yLeft.labelWidth + viewport.axes.yLeft.margin
      : 0,
    rightClearance: !isHorizontal && viewport.axes.yRight.inside
      ? viewport.axes.yRight.labelWidth + viewport.axes.yRight.margin
      : 0,
  });
  const makeSeries = (
    measure: ChartMeasure,
    index: number,
    type: 'bar' | 'line',
    seriesId: string,
    yAxisIndex = 0,
  ) => {
    const labelPosition = resolvedLabelPosition;
    const labelVisible = dataLabelsVisible && labelPosition !== 'none' && !accessibleMicroRightLabels;
    const labelDistance = logicalCartesianLabelDistance(type, renderScale);
    const explicitRightLaneOffset = explicitRightLaneOffsets[index] || 0;
    const explicitRightLaneColumnOffset = explicitRightLaneColumnOffsets[index] || 0;
    const seriesData = rows.map((row) => readValue(row, measure));
    const labelTexts = seriesData.map((value) => (
      formatOptionalMeasureValue(value, measure, formatValue)
    ));
    const usesSharedHorizontalLabels = isHorizontal
      && type === 'bar'
      && labelPosition === 'auto'
      && labelVisible;
    const nativeLabelVisible = labelVisible && !usesSharedHorizontalLabels;
    const labelFormatter = (params: any) => {
      return formatOptionalMeasureValue(params?.value, measure, formatValue);
    };
    const themedSeriesColor = seriesColor({
      color: measure.color,
      fallback: colors[index % colors.length],
      seriesIndex: index,
      type,
      orientation: isHorizontal ? 'horizontal' : 'vertical',
      renderTokens: input.renderTokens,
    });
    const barGlow = visibleEffectColor(barToken?.glow);
    const lineGlow = visibleEffectColor(lineToken?.glow);
    return {
      id: seriesId,
      name: measureLabel(measure),
      type,
      __dashboardCartesianLabelsRequired: nativeLabelVisible,
      __dashboardHorizontalBarLabelLayout: isHorizontal,
      __dashboardSharedHorizontalBarLabels: usesSharedHorizontalLabels,
      __dashboardHorizontalBarLabelTexts: usesSharedHorizontalLabels ? labelTexts : undefined,
      __dashboardHorizontalBarLabelFontSize: usesSharedHorizontalLabels ? inlineHorizontalLabelFontSize : undefined,
      __dashboardHorizontalBarLabelFontFamily: usesSharedHorizontalLabels ? CHART_FONT_FAMILY : undefined,
      __dashboardEstimatedLabelWidth: estimatedLabelWidth,
      __dashboardEstimatedLabelHeight: estimatedLabelHeight,
      data: seriesData,
      smooth: type === 'line' ? (config.line?.smooth ?? config.lineSmooth !== false) : undefined,
      yAxisIndex,
      barGap: type === 'bar' ? `${geometry.bar.seriesGapPercent}%` : undefined,
      barCategoryGap: type === 'bar' ? `${effectiveBarCategoryGapPercent}%` : undefined,
      barMaxWidth: type === 'bar' && config.barWidthMode === 'fixed' ? resolvedBarMaxWidth : undefined,
      lineStyle: type === 'line' ? {
        color: themedSeriesColor,
        width: config.line?.width ?? lineToken?.width ?? 2,
        shadowColor: lineGlow,
        shadowBlur: lineGlow ? 8 : 0,
      } : undefined,
      areaStyle: type === 'line' && (
        config.chartType === 'area' ||
        config.chartType === 'miniTrend' ||
        config.line?.area === true ||
        Number(lineToken?.areaOpacity ?? 0) > 0
      ) ? {
        opacity: lineToken?.areaOpacity ?? 0.14,
      } : undefined,
      showSymbol: type === 'line' ? nativeLabelVisible : undefined,
      symbolSize: type === 'line' ? (lineToken?.symbolSize ?? 5) : undefined,
      emphasis: {
        focus: 'series',
        itemStyle: {
          shadowColor: type === 'bar' ? barGlow : lineGlow,
          shadowBlur: type === 'bar' && barGlow ? 12 : type === 'line' && lineGlow ? 12 : undefined,
        },
      },
      itemStyle: {
        color: themedSeriesColor,
        opacity: normalizedOpacity(measure.colorOpacity),
        shadowColor: type === 'bar' ? barGlow : lineGlow,
        shadowBlur: type === 'bar' && barGlow ? 8 : type === 'line' && lineGlow ? 8 : undefined,
        borderRadius: type === 'bar' && roundedBars
          ? (isHorizontal ? [0, barRadius, barRadius, 0] : [barRadius, barRadius, 0, 0])
          : 0,
      },
      labelLine: !isHorizontal && nativeLabelVisible
        ? {
            show: true,
            lineStyle: {
              color: labelGuideColor(input.renderTokens),
              type: 'dashed',
              width: 1,
            },
          }
        : undefined,
      labelLayout: nativeLabelVisible && isHorizontal && labelPosition === 'right' && explicitRightCategorySlotHeight
        ? (params: any) => ({
            x: size.width - viewport.grid.right + labelDistance + explicitRightLaneColumnOffset,
            y: viewport.grid.top
              + (Math.max(0, Math.trunc(Number(params?.dataIndex) || 0)) + 0.5)
                * explicitRightCategorySlotHeight
              + explicitRightLaneOffset,
            align: 'left',
            verticalAlign: 'middle',
            hideOverlap: false,
          })
        : isHorizontal && labelPosition !== 'auto'
          && !(labelPosition === 'inside' && seriesRoles.length > 1)
          ? { hideOverlap: false }
        : buildLabelLayout({
            visible: nativeLabelVisible,
            seriesIndex: index,
            type,
            orientation: isHorizontal ? 'horizontal' : 'vertical',
            solver: labelLayoutSolver,
            values: seriesData,
            distance: labelDistance,
          }),
      label: {
        show: nativeLabelVisible,
        position: labelPosition,
        distance: labelDistance,
        formatter: labelFormatter,
        color: isHorizontal
          ? labelPosition === 'auto'
            ? (input.renderTokens?.text.primary ?? '#172433')
            : labelPosition === 'inside'
            ? readableLabelColor(
                input.renderTokens?.text.primary ?? '#172433',
                fillContrastBackgrounds(themedSeriesColor, colors[index % colors.length]),
                input.renderTokens?.mode,
              )
            : readableLabelColor(
                input.renderTokens?.text.primary ?? '#172433',
                [input.renderTokens?.surface?.component ?? (input.renderTokens?.mode === 'dark' ? '#000000' : '#FFFFFF')],
                input.renderTokens?.mode,
              )
          : (labelToken?.color ?? input.renderTokens?.text.secondary),
        textBorderWidth: 0,
        textShadowBlur: 0,
        fontSize: isHorizontal && labelPosition !== 'right'
          ? inlineHorizontalLabelFontSize
          : explicitRightLabelFontSize,
        lineHeight: explicitRightLabelLineHeight,
        width: constrainedRightLabelWidth ?? constrainedPlotLabelWidth,
        overflow: constrainedRightLabelWidth === undefined && constrainedPlotLabelWidth === undefined
          ? undefined
          : 'breakAll',
      },
    };
  };

  const series = seriesRoles.map((role, seriesIndex) => makeSeries(
    role.measure,
    role.colorIndex,
    role.type,
    seriesBindings[seriesIndex].seriesId,
    role.yAxisIndex,
  ));
  const detailedAccessibleSummary = accessibleMicroRightLabels
    ? rows.map((row, dataIndex) => {
        const values = seriesMeasures.map((measure) => (
          `${measureLabel(measure)}: ${formatOptionalMeasureValue(readValue(row, measure), measure, formatValue)}`
        ));
        return `${categories[dataIndex]}: ${values.join(', ')}`;
      }).join('; ')
    : undefined;
  const accessibleSummary = detailedAccessibleSummary
    ?? (legendRequested && !showLegend
      ? `系列: ${series.map((item: any) => item.name).join(', ')}`
      : undefined);
  const horizontalLabelWidth = viewport.axes.yLeft.labelWidth;
  const legendEdge = visuallyCompact ? 4 : 6;
  const measuredXCategoryWidth = (text: string) => estimateCartesianLabelTextWidth(
    text,
    axisFontSize,
    CHART_FONT_FAMILY,
    measureChartText,
  );
  const categoryLabelCounts = new Map<string, number>();
  categories.forEach((category) => {
    categoryLabelCounts.set(category, (categoryLabelCounts.get(category) || 0) + 1);
  });
  const fitMeasuredPrefix = (characters: string[], maxWidth: number) => {
    let text = '';
    let consumed = 0;
    for (const character of characters) {
      const candidate = text + character;
      if (text && measuredXCategoryWidth(candidate) > maxWidth) break;
      text = candidate;
      consumed += 1;
    }
    return {
      text: text || characters[0] || '',
      consumed: Math.max(1, consumed),
    };
  };
  const firstNumericToken = (text: string) => {
    const match = text.match(/\d+/);
    return match?.[0] || '';
  };
  const fitMeasuredSuffixWithEllipsis = (characters: string[], maxWidth: number, requiredToken = '') => {
    const ellipsis = '...';
    let suffix = '';
    for (let index = characters.length - 1; index >= 0; index -= 1) {
      const candidate = `${characters[index]}${suffix}`;
      if (measuredXCategoryWidth(`${ellipsis}${candidate}`) > maxWidth) {
        if (suffix) break;
        continue;
      }
      suffix = candidate;
    }
    const suffixLabel = suffix ? `${ellipsis}${suffix}` : ellipsis;
    const suffixNumericTokens: string[] = suffixLabel.match(/\d+/g) ?? [];
    if (requiredToken && !suffixNumericTokens.includes(requiredToken)) {
      const tokenLabel = `${ellipsis}${requiredToken}`;
      if (measuredXCategoryWidth(tokenLabel) <= maxWidth) return tokenLabel;
      if (measuredXCategoryWidth(requiredToken) <= maxWidth) return requiredToken;
      return fitMeasuredSuffixWithEllipsis([...requiredToken], maxWidth);
    }
    return suffixLabel;
  };
  const categoryDisambiguationToken = (text: string, index?: number) => {
    const numericToken = firstNumericToken(text);
    if (numericToken) return numericToken;
    const uniqueCategory = categoryLabelCounts.get(text) === 1;
    let resolvedIndex = -1;
    if (typeof index === 'number' && Number.isInteger(index)) {
      resolvedIndex = index;
    } else if (uniqueCategory) {
      resolvedIndex = categories.indexOf(text);
    }
    if (
      Number.isInteger(resolvedIndex)
      && resolvedIndex >= 0
      && uniqueCategory
    ) {
      return String(resolvedIndex + 1);
    }
    return '';
  };
  const formatXCategory = (value: unknown, index?: number) => {
    const characters = [...String(value ?? '')];
    const maxLines = Math.max(1, Math.trunc(viewport.axes.x.maxLines) || 1);
    const labelWidth = Math.max(1, viewport.axes.x.labelWidth);
    const fullText = characters.join('');
    const requiredToken = categoryDisambiguationToken(fullText, index);
    if (measuredXCategoryWidth(fullText) <= labelWidth) return fullText;
    if (maxLines > 1) {
      const lines = [];
      let remaining = characters;
      for (let lineIndex = 0; lineIndex < maxLines; lineIndex += 1) {
        const remainingText = remaining.join('');
        if (measuredXCategoryWidth(remainingText) <= labelWidth) {
          lines.push(remainingText);
          return lines.join('\n');
        }
        if (lineIndex === maxLines - 1) {
          lines.push(fitMeasuredSuffixWithEllipsis(remaining, labelWidth, requiredToken));
          return lines.join('\n');
        }
        const prefix = fitMeasuredPrefix(remaining, labelWidth);
        lines.push(prefix.text);
        remaining = remaining.slice(prefix.consumed);
      }
      return lines.join('\n');
    }
    return fitMeasuredSuffixWithEllipsis(characters, labelWidth, requiredToken);
  };
  const formatCategory = (value: unknown) => String(value ?? '');
  return withUnifiedChartTypography({
    __dashboardAdaptiveMode: viewport.mode,
    __dashboardAccessibleSummary: accessibleSummary,
    __dashboardGeometrySignature: geometry.signature,
    backgroundColor: input.renderTokens?.surface?.plot,
    color: colors,
    title: { show: false },
    aria: accessibleSummary
      ? { enabled: true, label: { enabled: true, description: accessibleSummary } }
      : undefined,
    tooltip: {
      trigger: 'axis',
      backgroundColor: input.renderTokens?.tooltip.background,
      textStyle: input.renderTokens ? { color: input.renderTokens.tooltip.text } : undefined,
      borderColor: input.renderTokens?.tooltip.border,
      formatter: (params: any) => {
        const items = Array.isArray(params) ? params : [params];
        const titleText = items[0]?.axisValueLabel || items[0]?.name || '';
        const lines = items.map((item: any) => {
          const seriesId = String(item?.seriesId ?? '').trim();
          const seriesName = String(item?.seriesName ?? '').trim();
          const seriesIndex = Number(item?.seriesIndex);
          const measure = (seriesId ? seriesMeasureById.get(seriesId) : undefined)
            ?? (seriesName ? seriesMeasureByUniqueName.get(seriesName) : undefined)
            ?? (Number.isInteger(seriesIndex) && seriesIndex >= 0 && seriesIndex < seriesMeasures.length
              ? seriesMeasures[seriesIndex]
              : seriesMeasures[0]);
          const rawValue = item.value ?? (item.data && typeof item.data === 'object' ? item.data.value : item.data);
          return String(item.marker || '') + item.seriesName + ': ' + formatOptionalMeasureValue(rawValue, measure, formatValue);
        });
        return [titleText, ...lines].filter(Boolean).join('<br/>');
      },
    },
    legend: showLegend ? {
      ...(viewport.navigator.enabled ? { padding: 0 } : {}),
      ...(viewport.legend.mode === 'scroll' ? { pageFormatter: () => '' } : {}),
      bottom: legendEdge,
      orient: 'horizontal',
      left: viewport.grid.left,
      right: viewport.grid.right,
      height: Math.max(1, viewport.legend.band - legendEdge),
      type: viewport.legend.mode,
      data: series.map((item: any) => item.name),
      itemWidth: legendToken?.itemWidth,
      itemHeight: legendToken?.itemHeight,
      inactiveColor: legendToken?.inactiveColor,
      textStyle: { fontSize: axisFontSize, color: legendToken?.color ?? input.renderTokens?.text.secondary },
    } : { show: false },
    grid: effectiveGrid,
    ...(viewport.navigator.enabled ? { dataZoom: [viewport.navigator.option] } : {}),
    xAxis: {
      ...axisVisual,
      show: showCartesianAxis && !prioritizeCoreLabels,
      type: isHorizontal ? 'value' : 'category',
      min: isHorizontal ? horizontalValueMinimum : undefined,
      max: isHorizontal ? horizontalValueMaximum : undefined,
      name: config.xAxisName || '',
      data: isHorizontal ? undefined : categories,
      axisLabel: {
        show: showXAxisLabels && !prioritizeCoreLabels,
        fontSize: viewport.axes.x.fontSize,
        color: input.renderTokens?.text.secondary,
        rotate: 0,
        margin: viewport.axes.x.margin,
        inside: viewport.axes.x.inside,
        interval: isHorizontal ? undefined : 0,
        hideOverlap: isHorizontal,
        align: isHorizontal ? 'right' : undefined,
        width: isHorizontal ? undefined : viewport.axes.x.labelWidth,
        height: isHorizontal ? undefined : viewport.axes.x.lineHeight * viewport.axes.x.maxLines,
        lineHeight: isHorizontal ? undefined : viewport.axes.x.lineHeight,
        overflow: isHorizontal ? undefined : 'truncate',
        formatter: isHorizontal ? axisLabelFormatter(config.yFields) : formatXCategory,
      },
    },
    yAxis: config.chartType === 'combo' && config.lineMeasures.length > 0
      ? [
        {
          ...axisVisual,
          __measureIds: measureAuditIds(leftAxisMeasures),
          show: showCartesianAxis,
          type: 'value',
          splitNumber: valueSplitNumber,
          name: showAxisNames ? leftAxisName : '',
          nameLocation: 'middle',
          nameGap: viewport.axes.yLeft.labelWidth + viewport.axes.yLeft.margin,
          nameTextStyle: { fontSize: axisFontSize, color: input.renderTokens?.text.secondary },
          axisLabel: {
            show: showValueAxisLabels,
            showMinLabel: showVerticalValueAxisMinLabel,
            showMaxLabel: showVerticalValueAxisMaxLabel,
            inside: viewport.axes.yLeft.inside,
            fontSize: axisFontSize,
            color: input.renderTokens?.text.secondary,
            margin: viewport.axes.yLeft.margin,
            formatter: axisLabelFormatter(leftAxisMeasures),
          },
        },
        {
          ...axisVisual,
          __measureIds: measureAuditIds(rightAxisMeasures),
          show: showCartesianAxis,
          type: 'value',
          splitNumber: valueSplitNumber,
          name: showAxisNames ? rightAxisName : '',
          nameLocation: 'middle',
          nameGap: viewport.axes.yRight.labelWidth + viewport.axes.yRight.margin,
          nameTextStyle: { fontSize: axisFontSize, color: input.renderTokens?.text.secondary },
          position: 'right',
          axisLine: { show: false },
          axisTick: { show: false },
          splitLine: { show: false },
          axisLabel: { show: showValueAxisLabels, showMinLabel: showVerticalValueAxisMinLabel, showMaxLabel: showVerticalValueAxisMaxLabel, inside: viewport.axes.yRight.inside, fontSize: axisFontSize, color: input.renderTokens?.text.secondary, margin: viewport.axes.yRight.margin, formatter: axisLabelFormatter(rightAxisMeasures) },
        },
      ]
      : {
        ...axisVisual,
        show: showCartesianAxis && !prioritizeCoreLabels,
        type: isHorizontal ? 'category' : 'value',
        splitNumber: !isHorizontal ? valueSplitNumber : undefined,
        name: showAxisNames ? config.leftYAxisName || config.xAxisName || '' : '',
        data: isHorizontal ? categories : undefined,
        axisLabel: isHorizontal
          ? { show: isMiniTrend || prioritizeCoreLabels ? false : true, fontSize: axisFontSize, color: input.renderTokens?.text.secondary, width: horizontalLabelWidth, margin: viewport.axes.yLeft.margin, interval: 0, hideOverlap: false, overflow: 'breakAll', formatter: (value: unknown) => String(value ?? '') }
          : { show: isMiniTrend ? false : showValueAxisLabels, showMinLabel: showVerticalValueAxisMinLabel, showMaxLabel: showVerticalValueAxisMaxLabel, inside: viewport.axes.yLeft.inside, fontSize: axisFontSize, color: input.renderTokens?.text.secondary, margin: viewport.axes.yLeft.margin, formatter: axisLabelFormatter(config.yFields) },
        inverse: isHorizontal || undefined,
      },
    series,
  });
}

function buildFunnelChartOption(input: AxisOptionInput, config: NormalizedChartViewConfig): any {
  const rows = input.rows || [];
  const size = axisOptionSize(input.size);
  const colors = input.colors || input.renderTokens?.chart.palette || DEFAULT_COLORS;
  const measure = config.yFields[0] || { field: '' };
  const data = radialCategoryData(rows, config.xField, measure, '阶段');
  const showLegend = data.length > 1 && !size.tiny;
  const radialLayout = radialChartLayout(size, showLegend);
  const funnelDataLabelsVisible = true;
  return {
    __dashboardAccessibleSummary: data.length
      ? `类别: ${data.map((item) => item.name).join(', ')}`
      : undefined,
    backgroundColor: input.renderTokens?.surface?.plot,
    color: colors,
    title: { show: false },
    tooltip: {
      trigger: 'item',
      backgroundColor: input.renderTokens?.tooltip.background,
      textStyle: input.renderTokens ? { color: input.renderTokens.tooltip.text } : undefined,
      borderColor: input.renderTokens?.tooltip.border,
      formatter: (params: any) =>
        `${params.name}: ${formatOptionalMeasureValue(params.value, measure, input.formatValue || formatMeasureValue)}`,
    },
    legend: showLegend
      ? {
          bottom: 0,
          left: size.compact ? 8 : 12,
          right: size.compact ? 8 : 12,
          orient: 'horizontal',
          type: 'scroll',
          height: radialLayout.legendHeight,
          data: data.map((item) => item.name),
          pageFormatter: () => '',
          itemWidth: input.renderTokens?.chart.legend?.itemWidth,
          itemHeight: input.renderTokens?.chart.legend?.itemHeight,
          inactiveColor: input.renderTokens?.chart.legend?.inactiveColor,
          textStyle: { fontSize: size.compact ? 9 : 10, color: input.renderTokens?.chart.legend?.color ?? input.renderTokens?.text.secondary },
        }
      : { show: false },
    series: [
      {
        name: measureLabel(measure),
        type: 'funnel',
        top: radialLayout.plotTop,
        left: size.compact ? 8 : 18,
        right: size.compact ? 8 : 18,
        bottom: radialLayout.plotBottom,
        minSize: '28%',
        maxSize: '92%',
        sort: config.funnelSort || 'descending',
        gap: 4,
        data,
        itemStyle: {
          borderColor: input.renderTokens?.border.subtle,
          borderWidth: input.renderTokens ? 1 : 0,
          shadowColor: input.renderTokens?.chart.bar?.glow,
          shadowBlur: input.renderTokens?.chart.bar?.glow ? 8 : 0,
        },
        label: {
          show: funnelDataLabelsVisible,
          color: input.renderTokens?.chart.label?.color ?? input.renderTokens?.text.secondary,
          fontSize: input.renderTokens?.chart.label?.fontSize,
          formatter: (params: any) =>
            `${params.name} ${formatOptionalMeasureValue(params.value, measure, input.formatValue || formatMeasureValue)}`,
        },
        emphasis: { focus: 'self' },
      },
    ],
  };
}

function buildScatterChartOption(input: AxisOptionInput, config: NormalizedChartViewConfig): any {
  const rows = input.rows || [];
  const size = axisOptionSize(input.size);
  const colors = input.colors || input.renderTokens?.chart.palette || DEFAULT_COLORS;
  const xField = config.xField[0] || '';
  const isBubble = config.chartType === 'bubble';
  const configuredSizeField = String(config.bubbleSizeField || '').trim();
  const hasConfiguredSizeField = Object.prototype.hasOwnProperty.call(config, 'bubbleSizeField');
  const configuredSizeIndex = configuredSizeField
    ? config.yFields.findIndex((measure) => measure.id === configuredSizeField || measure.field === configuredSizeField)
    : -1;
  const sizeMeasureIndex = isBubble && hasConfiguredSizeField
    ? configuredSizeIndex
    : isBubble && config.yFields.length > 1
      ? 1
    : -1;
  const sizeMeasure = sizeMeasureIndex >= 0 ? config.yFields[sizeMeasureIndex] : null;
  const seriesMeasures = config.yFields.filter((_, index) => index !== sizeMeasureIndex);
  const seriesBindings = measureSeriesBindings(
    seriesMeasures.length ? seriesMeasures : [{ field: '' }],
  );
  const legendRequested = seriesBindings.length > 1;
  const showLegend = legendRequested && !size.tiny;
  const xValues = rows.map((row, index) => {
    const value = xField ? Number(row[xField]) : index + 1;
    return Number.isFinite(value) ? value : index + 1;
  });
  const bubbleValues = rows.map((row) => sizeMeasure ? Math.max(0, readValue(row, sizeMeasure) ?? 0) : 0);
  const minBubble = bubbleValues.length ? Math.min(...bubbleValues) : 0;
  const maxBubble = bubbleValues.length ? Math.max(...bubbleValues) : 0;
  const bubbleSize = (rawValue: unknown) => {
    const value = Array.isArray(rawValue) ? Number(rawValue[2]) : Number(rawValue);
    if (!isBubble) return size.compact ? 7 : 10;
    if (!Number.isFinite(value) || maxBubble <= minBubble) return size.compact ? 12 : 18;
    const ratio = (value - minBubble) / (maxBubble - minBubble);
    return Math.round((size.compact ? 10 : 14) + ratio * (size.compact ? 16 : 24));
  };
  const axisColor = input.renderTokens?.chart.axis || '#d7dde8';
  const splitLineColor = input.renderTokens?.chart.grid || '#e9edf3';
  const axisVisual = {
    axisLine: { show: true, lineStyle: { color: axisColor, width: 1 } },
    axisTick: { show: true, lineStyle: { color: axisColor, width: 1 } },
    splitLine: { show: true, lineStyle: { color: splitLineColor, width: 1, type: 'dashed' } },
  };
  const scatterDataLabelsVisible = true;
  const renderScale = Math.max(0.05, Number(input.renderScale) || 1);
  let axisFontSize = readableLogicalFontSize(size.compact ? 9 : 10, renderScale);
  let dataLabelFontSize = readableLogicalFontSize(
    Math.max(
      MINIMUM_CHART_FONT_SIZE,
      Number(input.renderTokens?.chart.label?.fontSize) || MINIMUM_CHART_FONT_SIZE,
    ),
    renderScale,
  );
  const geometry = resolveChartGeometry({
    chartType: config.chartType,
    fontFamily: CHART_FONT_FAMILY,
    measureText: measureChartText,
    logicalSize: { width: size.width, height: size.height },
    renderScale,
    categories: [],
    totalSeriesCount: seriesBindings.length,
    barSeriesCount: 0,
    legendRequested,
    axisFontSize,
    dataLabelFontSize,
    titleFontSize: 13,
    viewportInput: {
      title: { visible: false, height: 0 },
      legend: {
        visible: showLegend,
        position: showLegend ? 'bottom' : 'none',
        height: showLegend ? Math.ceil((size.compact ? 20 : 24) / renderScale) : 0,
      },
      axes: {
        x: { visible: true, type: 'value', labels: numericAxisLabels(xValues), fontSize: axisFontSize },
        yLeft: { visible: true, type: 'value', labels: valueAxisLabels(rows, seriesMeasures), fontSize: axisFontSize },
      },
      dataLabels: {
        visible: scatterDataLabelsVisible,
        placement: 'inside',
        labels: !scatterDataLabelsVisible
          ? []
          : seriesMeasures.flatMap((measure) => rows.map((row) => formatOptionalMeasureValue(
              readValue(row, measure),
              measure,
              input.formatValue || formatMeasureValue,
            ))),
        fontSize: dataLabelFontSize,
        laneCount: Math.max(1, seriesBindings.length),
      },
      topOverlay: {
        visible: Number(input.viewportTopInset) > 0,
        height: Math.max(0, Number(input.viewportTopInset) || 0),
      },
    },
  });
  const viewport = geometry.viewport;
  axisFontSize = geometry.strategy.text.axisFontSize;
  dataLabelFontSize = geometry.strategy.text.labelFontSize;
  const measureBySeriesId = new Map(seriesBindings.map((binding) => [binding.seriesId, binding.measure]));
  const measureBySeriesName = new Map(seriesBindings.map((binding) => [binding.seriesName, binding.measure]));
  const measureForParams = (params: any): ChartMeasure => (
    measureBySeriesId.get(String(params?.seriesId || ''))
    || measureBySeriesName.get(String(params?.seriesName || ''))
    || seriesBindings[Math.max(0, Number(params?.seriesIndex) || 0)]?.measure
    || seriesBindings[0].measure
  );
  const series = seriesBindings.map((binding, seriesIndex) => ({
    id: binding.seriesId,
    name: binding.seriesName,
    type: 'scatter',
    data: rows.map((row, index) => [
      xValues[index],
      readValue(row, binding.measure),
      bubbleValues[index],
      categoryLabel(row, config.xField.slice(1)) || String(row.name ?? row.shop ?? row.category ?? `项${index + 1}`),
    ]),
    symbolSize: isBubble && sizeMeasure ? bubbleSize : (size.compact ? 7 : 10),
    itemStyle: {
      color: colors[seriesIndex % colors.length],
      opacity: isBubble ? 0.76 : 0.84,
      shadowColor: input.renderTokens?.chart.line?.glow,
      shadowBlur: input.renderTokens?.chart.line?.glow ? 10 : 0,
    },
    label: {
      show: scatterDataLabelsVisible,
      color: input.renderTokens?.chart.label?.color ?? input.renderTokens?.text.secondary,
      fontSize: dataLabelFontSize,
      formatter: (params: any) => {
        const value = Array.isArray(params.value) ? params.value : [];
        const titleText = String(value[3] || params.name || '');
        const formattedValue = formatOptionalMeasureValue(
          value[1],
          binding.measure,
          input.formatValue || formatMeasureValue,
        );
        return titleText ? `${titleText}: ${formattedValue}` : formattedValue;
      },
    },
    emphasis: { focus: 'series' },
  }));
  const accessibleSummary = legendRequested && !showLegend
    ? `系列: ${series.map((item) => item.name).join(', ')}`
    : undefined;
  return {
    __dashboardAccessibleSummary: accessibleSummary,
    __dashboardGeometrySignature: geometry.signature,
    backgroundColor: input.renderTokens?.surface?.plot,
    color: colors,
    title: { show: false },
    aria: accessibleSummary
      ? { enabled: true, label: { enabled: true, description: accessibleSummary } }
      : undefined,
    tooltip: {
      trigger: 'item',
      backgroundColor: input.renderTokens?.tooltip.background,
      textStyle: input.renderTokens ? { color: input.renderTokens.tooltip.text } : undefined,
      borderColor: input.renderTokens?.tooltip.border,
      formatter: (params: any) => {
        const value = Array.isArray(params.value) ? params.value : [];
        const titleText = String(value[3] || params.name || '');
        const seriesMeasure = measureForParams(params);
        return [
          titleText,
          `${xField || 'X'}: ${value[0] ?? ''}`,
          `${measureLabel(seriesMeasure)}: ${formatOptionalMeasureValue(value[1], seriesMeasure, input.formatValue || formatMeasureValue)}`,
          isBubble && sizeMeasure ? `${measureLabel(sizeMeasure)}: ${formatOptionalMeasureValue(value[2], sizeMeasure, input.formatValue || formatMeasureValue)}` : '',
        ].filter(Boolean).join('<br/>');
      },
    },
    legend: showLegend
      ? {
          bottom: 0,
          left: size.compact ? 8 : 12,
          right: size.compact ? 8 : 12,
          orient: 'horizontal',
          type: 'scroll',
          height: size.compact ? 20 : 24,
          data: series.map((item) => item.name),
          pageFormatter: () => '',
          itemWidth: input.renderTokens?.chart.legend?.itemWidth ?? 10,
          itemHeight: input.renderTokens?.chart.legend?.itemHeight ?? 8,
          inactiveColor: input.renderTokens?.chart.legend?.inactiveColor,
          textStyle: { fontSize: 10, color: input.renderTokens?.chart.legend?.color ?? input.renderTokens?.text.secondary },
        }
      : { show: false },
    grid: viewport.grid,
    xAxis: {
      ...axisVisual,
      type: 'value',
      axisLabel: { show: true, fontSize: axisFontSize, color: input.renderTokens?.text.secondary, margin: viewport.axes.x.margin },
    },
    yAxis: {
      ...axisVisual,
      type: 'value',
      axisLabel: { show: true, fontSize: axisFontSize, color: input.renderTokens?.text.secondary, margin: viewport.axes.yLeft.margin, formatter: axisLabelFormatter(seriesMeasures) },
    },
    series,
  };
}

export function buildDashboardChartOption(input: AxisOptionInput): any {
  const config = normalizeChartViewConfig(input.config);
  if (config.chartType === 'funnel') return withUnifiedChartTypography(buildFunnelChartOption(input, config));
  if (isScatterLikeChartType(config.chartType)) return withUnifiedChartTypography(buildScatterChartOption(input, config));
  if (config.chartType === 'pie') {
    const rows = input.rows || [];
    const size = axisOptionSize(input.size);
    const measure = config.yFields[0] || { field: '' };
    const data = radialCategoryData(rows, config.xField, measure, '项');
    const showLegend = data.length > 1 && !size.tiny;
    const radialLayout = radialChartLayout(size, showLegend);
    const pieDataLabelsVisible = true;
    return withUnifiedChartTypography({
      __dashboardAccessibleSummary: data.length
        ? `类别: ${data.map((item) => item.name).join(', ')}`
        : undefined,
      backgroundColor: input.renderTokens?.surface?.plot,
      title: { show: false },
      tooltip: {
        trigger: 'item',
        backgroundColor: input.renderTokens?.tooltip.background,
        textStyle: input.renderTokens ? { color: input.renderTokens.tooltip.text } : undefined,
        borderColor: input.renderTokens?.tooltip.border,
        formatter: (params: any) =>
          `${params.name}: ${formatOptionalMeasureValue(params.value, measure, input.formatValue || formatMeasureValue)}`,
      },
      legend: showLegend
        ? {
            bottom: 0,
            left: size.compact ? 8 : 12,
            right: size.compact ? 8 : 12,
            orient: 'horizontal',
            type: 'scroll',
            height: radialLayout.legendHeight,
            data: data.map((item) => item.name),
            pageFormatter: () => '',
            itemWidth: input.renderTokens?.chart.legend?.itemWidth ?? 10,
            itemHeight: input.renderTokens?.chart.legend?.itemHeight ?? 8,
            inactiveColor: input.renderTokens?.chart.legend?.inactiveColor,
            textStyle: { fontSize: 10, color: input.renderTokens?.chart.legend?.color ?? input.renderTokens?.text.secondary },
          }
        : { show: false },
      color: input.renderTokens?.chart.palette,
      series: [
        {
          name: measureLabel(measure),
          type: 'pie',
          data,
          radius: [Math.round(radialLayout.outerRadius * 0.34), radialLayout.outerRadius],
          center: [Math.round(size.width / 2), Math.round(radialLayout.centerY)],
          itemStyle: {
            borderColor: input.renderTokens?.border.subtle,
            borderWidth: input.renderTokens ? 1 : 0,
          },
          label: {
            show: pieDataLabelsVisible,
            color: input.renderTokens?.chart.label?.color ?? input.renderTokens?.text.secondary,
            fontSize: input.renderTokens?.chart.label?.fontSize,
            formatter: (params: any) =>
              `${params.name}: ${formatOptionalMeasureValue(params.value, measure, input.formatValue || formatMeasureValue)}`,
          },
        },
      ],
    });
  }
  if (config.chartType === 'gauge' || config.chartType === 'gaugeFull') {
    const rows = input.rows || [];
    const row = rows[0] || {};
    const measures = config.yFields;
    const valueMeasure = measures[0];
    const targetMeasure = measures[1];
    const value = valueMeasure ? readValue(row, valueMeasure) ?? 0 : 0;
    const targetValue = targetMeasure ? readValue(row, targetMeasure) ?? 0 : 0;
    const gaugeOption = buildResponsiveGaugeOption({
      chartType: config.chartType === 'gaugeFull' ? 'gaugeFull' : 'gauge',
      title: '',
      value,
      targetValue,
      format: {
        unit: valueMeasure?.unit ?? config.customStyle?.valueUnit,
        unitSuffix: valueMeasure?.unitSuffix,
        decimalPlaces: valueMeasure?.decimalPlaces ?? config.customStyle?.decimalPlaces,
      },
      displayMode: config.gaugeDisplayMode,
      percentLabel: config.gaugePercentLabel,
      size: input.size,
      color: valueMeasure?.color,
      renderTokens: input.renderTokens,
    });
    return withUnifiedChartTypography({ ...gaugeOption, backgroundColor: input.renderTokens?.surface?.plot });
  }
  return buildAxisChartOption(input);
}
