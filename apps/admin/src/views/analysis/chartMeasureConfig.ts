import {
  normalizeMetricCardConfig,
  type MetricCardItem,
} from '../../../../shared/metricCard';

export type ChartMeasureLike = {
  field?: string;
  displayName?: string;
  aggregation?: string;
  metricKind?: 'value' | 'ratio' | string;
  numeratorField?: string;
  denominatorField?: string;
  numeratorAggregation?: string;
  denominatorAggregation?: string;
  ratioMultiplier?: number;
  unit?: string;
  unitSuffix?: string;
  decimalPlaces?: number;
  color?: string;
  colorOpacity?: number;
  conditionalRules?: MetricCardItem['conditionalRules'];
};

export type AnalysisMetricItem = MetricCardItem & {
  colorOpacity?: number;
};

type DisplayNameResolver = (field: string) => string;

const AGGREGATION_LABELS: Record<string, string> = {
  SUM: '求和',
  AVG: '平均',
  MAX: '最大',
  MIN: '最小',
  COUNT: '计数',
  RATIO: '聚合后相除',
};

function cleanText(value: unknown): string {
  return String(value ?? '').trim();
}

function upperAggregation(value: unknown): string {
  return cleanText(value || 'SUM').toUpperCase();
}

function resolveFieldLabel(field: unknown, displayName: DisplayNameResolver, fallback: string): string {
  const code = cleanText(field);
  if (!code) return fallback;
  return cleanText(displayName(code)) || code;
}

function measureSearchText(measure: ChartMeasureLike, displayName: DisplayNameResolver): string {
  const field = cleanText(measure.field);
  return [
    measure.displayName,
    field,
    field ? displayName(field) : '',
  ].map(cleanText).filter(Boolean).join(' ');
}

function fieldSearchText(field: unknown, displayName: DisplayNameResolver): string {
  const code = cleanText(field);
  return [code, code ? displayName(code) : ''].map(cleanText).filter(Boolean).join(' ');
}

function containsAny(text: string, words: string[]): boolean {
  return words.some((word) => text.includes(word));
}

function isSalesLike(text: string): boolean {
  return containsAny(text, ['销售', '营收', '收入', 'GMV', 'gmv', '成交', '业绩', 'sales', 'Sales']);
}

function isCostLike(text: string): boolean {
  return containsAny(text, ['费用', '成本', '花费', '支出', '消耗', 'cost', 'Cost', 'expense', 'Expense']);
}

export function isRatioMeasure(measure: ChartMeasureLike | undefined | null): boolean {
  if (!measure) return false;
  return measure.metricKind === 'ratio' || upperAggregation(measure.aggregation) === 'RATIO';
}

export function aggregationLabel(aggregation: unknown): string {
  const key = upperAggregation(aggregation);
  return AGGREGATION_LABELS[key] || key;
}

export function buildRatioFormulaPreview(measure: ChartMeasureLike, displayName: DisplayNameResolver): string {
  const numeratorAggregation = upperAggregation(measure.numeratorAggregation || 'SUM');
  const denominatorAggregation = upperAggregation(measure.denominatorAggregation || 'SUM');
  const numerator = resolveFieldLabel(measure.numeratorField, displayName, '未选择分子');
  const denominator = resolveFieldLabel(measure.denominatorField, displayName, '未选择分母');
  const multiplier = Number.isFinite(Number(measure.ratioMultiplier)) ? Number(measure.ratioMultiplier) : 100;
  return `${numeratorAggregation}(${numerator}) / ${denominatorAggregation}(${denominator}) * ${multiplier}`;
}

export function getRatioMeasureWarning(measure: ChartMeasureLike, displayName: DisplayNameResolver): string {
  if (!isRatioMeasure(measure)) return '';
  if (!cleanText(measure.numeratorField) || !cleanText(measure.denominatorField)) {
    return '比例指标需要选择分子字段和分母字段。';
  }

  const measureText = measureSearchText(measure, displayName);
  const denominatorText = fieldSearchText(measure.denominatorField, displayName);
  if (isSalesLike(measureText) && isCostLike(denominatorText)) {
    return '当前指标像是销售比例，但分母选择了费用字段，请确认是否应选择销售目标。';
  }
  if (isCostLike(measureText) && isSalesLike(denominatorText)) {
    return '当前指标像是费用比例，但分母选择了销售字段，请确认是否应选择费用目标。';
  }
  return '';
}

export function getMeasureConfigSummary(measure: ChartMeasureLike, displayName: DisplayNameResolver): string {
  const parts: string[] = [];
  if (isRatioMeasure(measure)) {
    parts.push(aggregationLabel('RATIO'));
    parts.push(buildRatioFormulaPreview(measure, displayName));
  } else {
    parts.push(aggregationLabel(measure.aggregation || 'SUM'));
  }

  if (Number.isFinite(Number(measure.decimalPlaces))) {
    parts.push(`${Number(measure.decimalPlaces)}位小数`);
  }

  const unit = cleanText(measure.unitSuffix) || cleanText(measure.unit);
  if (unit && unit !== 'custom' && unit !== 'none') parts.push(unit);

  return parts.filter(Boolean).join(' · ');
}

export function normalizeAnalysisMetricItems(raw: Record<string, unknown> = {}): AnalysisMetricItem[] {
  return normalizeMetricCardConfig(raw).metricItems.map((item) => ({ ...item }));
}

export function appendAnalysisMetricItem(
  items: Array<Partial<AnalysisMetricItem>>,
  field: string,
): AnalysisMetricItem[] {
  const normalized = normalizeAnalysisMetricItems({ metricItems: items });
  const cleanField = cleanText(field);
  if (!cleanField || normalized.length >= 8 || normalized.some((item) => item.field === cleanField)) {
    return normalized;
  }
  return normalizeAnalysisMetricItems({
    metricItems: [
      ...normalized,
      {
        id: `metric-${cleanField}-${normalized.length}`,
        field: cleanField,
        aggregation: 'SUM',
        decimalPlaces: 2,
        colorOpacity: 100,
        conditionalRules: [],
      },
    ],
  });
}

export function moveAnalysisMetricItem(
  items: Array<Partial<AnalysisMetricItem>>,
  index: number,
  offset: number,
): AnalysisMetricItem[] {
  const normalized = normalizeAnalysisMetricItems({ metricItems: items });
  const nextIndex = index + offset;
  if (index < 0 || index >= normalized.length || nextIndex < 0 || nextIndex >= normalized.length) {
    return normalized;
  }
  const [item] = normalized.splice(index, 1);
  normalized.splice(nextIndex, 0, item);
  return normalized;
}

export function removeAnalysisMetricItem(
  items: Array<Partial<AnalysisMetricItem>>,
  index: number,
): AnalysisMetricItem[] {
  const normalized = normalizeAnalysisMetricItems({ metricItems: items });
  if (index >= 0 && index < normalized.length) normalized.splice(index, 1);
  return normalized;
}
