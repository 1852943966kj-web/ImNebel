export type ChartMeasure = {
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
  labelDensity?: 'auto' | 'all' | 'none';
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
  labelPosition?: string;
  labelDensity?: 'auto' | 'all' | 'none';
  xAxisName?: string;
  leftYAxisName?: string;
  rightYAxisName?: string;
};

export type NormalizedChartViewConfig = Omit<ChartViewConfigLike, 'xField' | 'yFields' | 'barMeasures' | 'lineMeasures'> & {
  chartType: string;
  xField: string[];
  yFields: ChartMeasure[];
  barMeasures: ChartMeasure[];
  lineMeasures: ChartMeasure[];
  barGap: string;
  barCategoryGap: string;
  labelDensity: 'auto' | 'all' | 'none';
};

type AxisOptionInput = {
  config: ChartViewConfigLike;
  rows: Array<Record<string, unknown>>;
  title?: string;
  colors?: string[];
  formatValue?: (value: number, measure: ChartMeasure) => string;
};

const DEFAULT_COLORS = ['#1677ff', '#52c41a', '#fa8c16', '#722ed1', '#13c2c2', '#eb2f96'];

export function normalizeMeasure(input: ChartMeasure | string | undefined | null): ChartMeasure | null {
  if (!input) return null;
  if (typeof input === 'string') {
    const field = input.trim();
    return field ? { field, aggregation: 'SUM' } : null;
  }
  const field = String(input.field || '').trim();
  if (!field) return null;
  return {
    field,
    displayName: input.displayName || undefined,
    aggregation: input.aggregation || 'SUM',
    metricKind: input.metricKind || undefined,
    numeratorField: input.numeratorField || undefined,
    denominatorField: input.denominatorField || undefined,
    numeratorAggregation: input.numeratorAggregation || undefined,
    denominatorAggregation: input.denominatorAggregation || undefined,
    ratioMultiplier: Number.isFinite(Number(input.ratioMultiplier)) ? Number(input.ratioMultiplier) : undefined,
    color: input.color || undefined,
    colorOpacity: Number.isFinite(Number(input.colorOpacity)) ? Number(input.colorOpacity) : undefined,
    unit: input.unit || undefined,
    unitSuffix: input.unitSuffix || undefined,
    decimalPlaces: input.decimalPlaces,
    labelDensity: input.labelDensity || undefined,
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
  } else if (chartType === 'line') {
    if (lineMeasures.length === 0) lineMeasures = legacyMeasures;
  } else {
    if (barMeasures.length === 0) barMeasures = legacyMeasures;
  }

  const yFields = chartType === 'combo'
    ? [...barMeasures, ...lineMeasures]
    : chartType === 'line'
      ? lineMeasures
      : barMeasures.length > 0
        ? barMeasures
        : legacyMeasures;

  return {
    ...raw,
    chartType,
    xField,
    yFields,
    barMeasures,
    lineMeasures,
    barGap: raw.barGap ?? '30%',
    barCategoryGap: raw.barCategoryGap ?? '20%',
    labelDensity: raw.labelDensity ?? 'auto',
  };
}

export function chartMeasuresForQuery(raw: ChartViewConfigLike = {}): ChartMeasure[] {
  return normalizeChartViewConfig(raw).yFields.filter((item) => item.field);
}

function unitFactor(unit: unknown): number {
  const text = String(unit || '');
  if (text === 'yi' || text.includes('亿')) return 100000000;
  if (text === 'wan' || text.includes('万')) return 10000;
  if (text === 'qian' || text === 'thousand' || text.includes('千')) return 1000;
  return 1;
}

function defaultFormatValue(value: number, measure: ChartMeasure): string {
  const decimals = measure.decimalPlaces ?? 2;
  const factor = unitFactor(measure.unit);
  const suffix = measure.unitSuffix || measure.unit || '';
  return (value / factor).toLocaleString('zh-CN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }) + suffix;
}

function readValue(row: Record<string, unknown>, measure: ChartMeasure): number {
  const direct = row[measure.field];
  if (direct !== undefined && direct !== null && direct !== '') return Number(direct) || 0;
  const aliasKey = measure.field + '(' + (measure.aggregation || 'SUM') + ')';
  const aliasValue = row[aliasKey];
  return Number(aliasValue) || 0;
}

function categoryLabel(row: Record<string, unknown>, fields: string[]): string {
  if (fields.length === 0) return '';
  return fields.map((field) => String(row[field] ?? '')).join(' / ');
}

function measureLabel(measure: ChartMeasure): string {
  return String(measure.displayName || measure.field || '').trim();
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

function formatMeasureValue(value: number, measure: ChartMeasure): string {
  const decimals = measure.decimalPlaces ?? 2;
  const factor = normalizedUnitFactor(measure.unit);
  const suffix = normalizedUnitText(measure.unit, measure.unitSuffix);
  return (value / factor).toLocaleString('zh-CN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }) + suffix;
}

function axisName(measures: ChartMeasure[], customName?: string): string {
  const explicitName = String(customName || '').trim();
  if (explicitName) return explicitName;
  const availableMeasures = measures.filter((item) => item.field);
  if (availableMeasures.length === 0) return '';
  const units = [...new Set(availableMeasures.map((item) => normalizedUnitText(item.unit, item.unitSuffix)).filter(Boolean))];
  if (availableMeasures.length === 1) {
    const unit = units[0] || '';
    const label = measureLabel(availableMeasures[0]);
    return unit ? `${label}（${unit}）` : label;
  }
  if (units.length === 1) return `单位：${units[0]}`;
  return units.length > 1 ? '数值' : '';
}

function axisLabelFormatter(measures: ChartMeasure[]) {
  const availableMeasures = measures.filter((item) => item.field);
  if (availableMeasures.length === 0) return undefined;
  const units = [...new Set(availableMeasures.map((item) => normalizedUnitText(item.unit, item.unitSuffix)).filter(Boolean))];
  if (units.length > 1) return undefined;
  const first = availableMeasures[0];
  return (value: number) => formatMeasureValue(Number(value) || 0, first);
}

function normalizeLabelPosition(chartType: string, rawPosition: unknown): string {
  const position = String(rawPosition || 'auto');
  if (position === 'none') return 'none';
  if (position === 'auto') return chartType === 'horizontalBar' ? 'right' : 'top';
  if (chartType === 'horizontalBar' && (position === 'top' || position === 'bottom')) return 'right';
  return position;
}

function normalizedOpacity(value: unknown): number | undefined {
  const raw = Number(value);
  if (!Number.isFinite(raw)) return undefined;
  const normalized = raw > 1 ? raw / 100 : raw;
  return Math.max(0, Math.min(1, normalized));
}

export function buildAxisChartOption(input: AxisOptionInput): any {
  const config = normalizeChartViewConfig(input.config);
  const rows = input.rows || [];
  const colors = input.colors || DEFAULT_COLORS;
  const formatValue = input.formatValue || formatMeasureValue;
  const categories = rows.map((row) => categoryLabel(row, config.xField));
  const title = input.title ?? config.title ?? '';
  const isHorizontal = config.chartType === 'horizontalBar';
  const showLabel = Boolean(config.showLabel);
  const labelDensity = config.labelDensity || 'auto';
  const labelStep = labelDensity === 'auto'
    ? Math.max(1, Math.ceil((rows.length * Math.max(1, config.yFields.length)) / 36))
    : 1;

  const makeSeries = (measure: ChartMeasure, index: number, type: 'bar' | 'line', yAxisIndex = 0) => {
    const measureLabelDensity = measure.labelDensity || labelDensity;
    const labelPosition = normalizeLabelPosition(config.chartType, config.labelPosition);
    const labelVisible = showLabel && measureLabelDensity !== 'none' && labelPosition !== 'none';
    return {
      name: measureLabel(measure),
      type,
      data: rows.map((row) => readValue(row, measure)),
      smooth: type === 'line' ? config.lineSmooth !== false : undefined,
      yAxisIndex,
      barGap: type === 'bar' ? config.barGap : undefined,
      barCategoryGap: type === 'bar' ? config.barCategoryGap : undefined,
      barMaxWidth: type === 'bar' ? 44 : undefined,
      itemStyle: {
        color: measure.color || colors[index % colors.length],
        opacity: normalizedOpacity(measure.colorOpacity),
      },
      labelLayout: measureLabelDensity === 'auto' ? { hideOverlap: true } : undefined,
      label: {
        show: labelVisible,
        position: labelPosition,
        distance: type === 'line' ? 8 : 4,
        formatter: (params: any) => {
          if (measureLabelDensity === 'auto' && labelStep > 1 && Number(params.dataIndex || 0) % labelStep !== 0) return '';
          return formatValue(Number(params.value) || 0, measure);
        },
      },
    };
  };

  const series = config.chartType === 'combo'
    ? [
      ...config.barMeasures.map((measure, index) => makeSeries(measure, index, 'bar', 0)),
      ...config.lineMeasures.map((measure, index) => makeSeries(measure, index + config.barMeasures.length, 'line', 1)),
    ]
    : config.chartType === 'line'
      ? config.lineMeasures.map((measure, index) => makeSeries(measure, index, 'line', 0))
      : config.yFields.map((measure, index) => makeSeries(measure, index, isHorizontal ? 'bar' : 'bar', 0));
  const seriesMeasures = config.chartType === 'combo'
    ? [...config.barMeasures, ...config.lineMeasures]
    : config.chartType === 'line'
      ? config.lineMeasures
      : config.yFields;

  return {
    title: { text: title, left: 'center', textStyle: { fontSize: 14 } },
    tooltip: {
      trigger: 'axis',
      formatter: (params: any) => {
        const items = Array.isArray(params) ? params : [params];
        const titleText = items[0]?.axisValueLabel || items[0]?.name || '';
        const lines = items.map((item: any) => {
          const measure = seriesMeasures[item.seriesIndex] || seriesMeasures.find((entry) => item.seriesName === measureLabel(entry)) || seriesMeasures[0];
          return String(item.marker || '') + item.seriesName + ': ' + formatValue(Number(item.data) || 0, measure);
        });
        return [titleText, ...lines].filter(Boolean).join('<br/>');
      },
    },
    legend: { bottom: 0, type: 'scroll', data: series.map((item: any) => item.name) },
    grid: {
      left: isHorizontal ? 80 : 60,
      right: config.chartType === 'combo' && config.lineMeasures.length > 0 ? 60 : 24,
      top: 42,
      bottom: 44,
      containLabel: true,
    },
    xAxis: {
      type: isHorizontal ? 'value' : 'category',
      name: isHorizontal ? axisName(config.yFields, config.leftYAxisName) : String(config.xAxisName || ''),
      data: isHorizontal ? undefined : categories,
      axisLabel: {
        fontSize: 10,
        rotate: categories.length > 6 && !isHorizontal ? 30 : 0,
        formatter: isHorizontal ? axisLabelFormatter(config.yFields) : undefined,
      },
    },
    yAxis: config.chartType === 'combo' && config.lineMeasures.length > 0
      ? [
        { type: 'value', name: axisName(config.barMeasures, config.leftYAxisName), axisLabel: { fontSize: 10, formatter: axisLabelFormatter(config.barMeasures) } },
        { type: 'value', name: axisName(config.lineMeasures, config.rightYAxisName), axisLabel: { fontSize: 10, formatter: axisLabelFormatter(config.lineMeasures) } },
      ]
      : {
        type: isHorizontal ? 'category' : 'value',
        name: isHorizontal ? String(config.xAxisName || '') : axisName(config.yFields, config.leftYAxisName),
        data: isHorizontal ? categories : undefined,
        axisLabel: { fontSize: 10, formatter: isHorizontal ? undefined : axisLabelFormatter(config.yFields) },
        inverse: isHorizontal || undefined,
      },
    series,
  };
}
