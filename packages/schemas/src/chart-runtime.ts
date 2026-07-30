import { stableFingerprint } from './dashboard-sync.js';
import {
  normalizeChartBarVisualSpec,
  type ChartBarVisualSpec,
} from './chart-bar-visual.js';

export { barVisualOverridesFromViewConfig } from './chart-bar-visual.js';

export type ChartRuntimeStateName =
  | 'loading'
  | 'ready'
  | 'empty'
  | 'invalid-config'
  | 'query-error'
  | 'stale-data';

export type ChartType =
  | 'bar'
  | 'horizontalBar'
  | 'line'
  | 'area'
  | 'combo'
  | 'pie'
  | 'funnel'
  | 'scatter'
  | 'bubble'
  | 'gauge'
  | 'gaugeFull'
  | 'metricCard'
  | 'table'
  | 'miniTrend';

export type Aggregation = 'SUM' | 'AVG' | 'COUNT' | 'MAX' | 'MIN';

export type ChartDataSource =
  | { kind: 'analysis'; analysisTableId: string; inputNodeId?: string; datasetId?: string }
  | { kind: 'dataset'; datasetId: string; tableName?: string };

export type ValueFormat = {
  unit?: string;
  unitSuffix?: string;
  decimalPlaces?: number;
};

export type MeasureOperand = {
  field: string;
  aggregation: Aggregation;
};

export type ValueMeasure = {
  id: string;
  kind: 'value';
  field: string;
  aggregation: Aggregation;
  displayName?: string;
  format?: ValueFormat;
  color?: string;
  colorOpacity?: number;
};

export type RatioMeasure = {
  id: string;
  kind: 'ratio';
  displayName?: string;
  numerator: MeasureOperand;
  denominator: MeasureOperand;
  multiplier: number;
  format: ValueFormat;
  color?: string;
  colorOpacity?: number;
};

export type ChartMeasure = ValueMeasure | RatioMeasure;

export type ChartDimension = {
  id: string;
  field: string;
  displayName?: string;
};

export type ChartEncodings = {
  x?: string[];
  y?: string[];
  bar?: string[];
  line?: string[];
  value?: string;
  target?: string;
  metrics?: string[];
  size?: string;
};

export type ChartThemeRole = 'hero' | 'panel' | 'compact' | 'table' | 'metric';

export type ChartVisualSpec = {
  /** @deprecated Legacy snapshot compatibility only. Runtime roles are inferred from chart type and container. */
  themeRole?: ChartThemeRole;
  label?: {
    visible?: boolean;
    position?: string;
  };
  legend?: {
    visible?: boolean;
    position?: 'top' | 'right' | 'bottom' | 'none';
  };
  axis?: {
    showGrid?: boolean;
    softenAxis?: boolean;
    xLabelsVisible?: boolean;
    xName?: string;
    leftYName?: string;
    rightYName?: string;
  };
  series?: Record<string, {
    colorRole?: string;
    color?: string;
    gradient?: boolean;
    glow?: boolean;
  }>;
  bar?: ChartBarVisualSpec;
  line?: {
    smooth?: boolean;
    width?: number;
    area?: boolean;
    symbol?: 'none' | 'auto';
  };
  table?: {
    density?: 'compact' | 'normal';
    zebra?: boolean;
  };
  metric?: {
    layout?: string;
    trendVisible?: boolean;
  };
  showLabel?: boolean;
  labelPosition?: string;
  showGridLines?: boolean;
  softenAxisLines?: boolean;
  roundedBars?: boolean;
  gaugeDisplayMode?: string;
  gaugePercentLabel?: string;
  lineSmooth?: boolean;
};

export type ChartSpec = {
  id: string;
  version: 2;
  chartType: ChartType;
  title?: string;
  dataSource: ChartDataSource;
  dimensions: ChartDimension[];
  measures: ChartMeasure[];
  encodings: ChartEncodings;
  visual: ChartVisualSpec;
  interaction: Record<string, unknown>;
};

export type ChartDiagnostic = {
  chartId: string;
  code: string;
  message: string;
  field?: string;
};

export type ChartValidationResult = {
  state: 'valid' | 'invalid-config';
  diagnostics: ChartDiagnostic[];
};

export type QueryFilter = {
  field: string;
  operator?: string;
  value: unknown;
};

export type QuerySort = {
  field: string;
  direction: 'asc' | 'desc';
};

export type QuerySortInput = {
  field?: unknown;
  direction?: unknown;
};

export type QueryMeasure =
  | { id: string; kind: 'value'; field: string; aggregation: Aggregation }
  | {
      id: string;
      kind: 'ratio';
      numerator: MeasureOperand;
      denominator: MeasureOperand;
      multiplier: number;
    };

export type QueryPlan = {
  chartId: string;
  inputNodeId?: string;
  dimensions: Array<{ id: string; field: string }>;
  measures: QueryMeasure[];
  filters: QueryFilter[];
  orderBy: QuerySort[];
  /** @deprecated Compatibility mirror of orderBy[0]. New consumers should read orderBy. */
  sort?: QuerySort;
  requiredFields: string[];
  cacheFields: string[];
  fingerprint: string;
};

export type ChartDataResult = {
  chartId: string;
  state: Exclude<ChartRuntimeStateName, 'loading'>;
  rows: Record<string, unknown>[];
  columns?: Array<{ key: string; title: string }>;
  fieldDisplayNames?: Record<string, string>;
  filters?: Record<string, unknown>;
  dataUpdatedAt?: string;
  qualityWarnings?: string[];
  categories: string[];
  series: Array<{ name: string; data: Array<number | null> }>;
  diagnostics: ChartDiagnostic[];
  sourceFingerprint: string;
};

export type ChartRuntimeState = {
  filters?: QueryFilter[];
  sort?: QuerySortInput | null;
  orderBy?: QuerySortInput[];
};

function cleanText(value: unknown): string {
  return String(value ?? '').trim();
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function firstNonEmptyArray(...values: unknown[]): unknown[] {
  for (const value of values) {
    const items = asArray(value);
    if (items.length > 0) return items;
  }
  return [];
}

function upperAggregation(value: unknown): Aggregation {
  const key = cleanText(value || 'SUM').toUpperCase();
  return key === 'AVG' || key === 'COUNT' || key === 'MAX' || key === 'MIN' ? key : 'SUM';
}

function isRatioLike(input: Record<string, unknown>): boolean {
  return input.metricKind === 'ratio' || cleanText(input.aggregation).toUpperCase() === 'RATIO';
}

function measureId(input: Record<string, unknown>, index: number): string {
  return cleanText(input.field) || cleanText(input.displayName) || `measure_${index + 1}`;
}

function optionalFiniteNumber(value: unknown): number | undefined {
  if (value === undefined || value === null || cleanText(value) === '') return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

function optionalBoolean(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

function normalizeChartVisualSpec(viewConfig: Record<string, unknown>): ChartVisualSpec {
  const customStyle = asRecord(viewConfig.customStyle);
  const showLabel = optionalBoolean(viewConfig.showLabel ?? customStyle.showLabel);
  const labelPosition = cleanText(viewConfig.labelPosition ?? customStyle.labelPosition) || undefined;
  const showGrid = optionalBoolean(viewConfig.showGridLines ?? customStyle.showGridLines);
  const softenAxis = optionalBoolean(viewConfig.softenAxisLines ?? customStyle.softenAxisLines);
  const xLabelsVisible = optionalBoolean(viewConfig.showXAxisLabels ?? customStyle.showXAxisLabels);
  const xName = cleanText(viewConfig.xAxisName ?? customStyle.xAxisName) || undefined;
  const leftYName = cleanText(viewConfig.leftYAxisName ?? customStyle.leftYAxisName) || undefined;
  const rightYName = cleanText(viewConfig.rightYAxisName ?? customStyle.rightYAxisName) || undefined;
  const roundedBars = optionalBoolean(viewConfig.roundedBars ?? customStyle.roundedBars);
  const lineSmooth = optionalBoolean(viewConfig.lineSmooth ?? customStyle.lineSmooth);
  const visual: ChartVisualSpec = {
    label: {
      visible: showLabel,
      position: labelPosition,
    },
    axis: {
      showGrid: showGrid ?? true,
      softenAxis: softenAxis ?? true,
      xLabelsVisible,
      ...(xName ? { xName } : {}),
      ...(leftYName ? { leftYName } : {}),
      ...(rightYName ? { rightYName } : {}),
    },
    bar: normalizeChartBarVisualSpec(viewConfig),
    line: {
      smooth: lineSmooth,
      area: optionalBoolean(viewConfig.lineArea ?? customStyle.lineArea),
      symbol: cleanText(viewConfig.lineSymbol ?? customStyle.lineSymbol) === 'none' ? 'none' : undefined,
    },
    showLabel,
    labelPosition,
    showGridLines: showGrid,
    softenAxisLines: softenAxis,
    roundedBars,
    lineSmooth,
    gaugeDisplayMode: cleanText(viewConfig.gaugeDisplayMode) || undefined,
    gaugePercentLabel: cleanText(viewConfig.gaugePercentLabel) || undefined,
  };
  return visual;
}

function isLineRuntimeChartType(chartType: string): boolean {
  return chartType === 'line' || chartType === 'area' || chartType === 'miniTrend';
}

function normalizeMeasure(input: unknown, index: number): ChartMeasure | null {
  if (!input) return null;
  const raw = typeof input === 'string'
    ? { field: input, aggregation: 'SUM' }
    : asRecord(input);
  const id = measureId(raw, index);
  if (isRatioLike(raw)) {
    const numeratorField = cleanText(raw.numeratorField);
    const denominatorField = cleanText(raw.denominatorField);
    const multiplier = optionalFiniteNumber(raw.ratioMultiplier) ?? 100;
    const unit = cleanText(raw.unit) || undefined;
    const explicitUnitSuffix = cleanText(raw.unitSuffix) || undefined;
    return {
      id,
      kind: 'ratio',
      displayName: cleanText(raw.displayName) || undefined,
      numerator: {
        field: numeratorField,
        aggregation: upperAggregation(raw.numeratorAggregation),
      },
      denominator: {
        field: denominatorField,
        aggregation: upperAggregation(raw.denominatorAggregation),
      },
      multiplier,
      format: {
        unit,
        unitSuffix: explicitUnitSuffix || (!unit && multiplier === 100 ? '%' : undefined),
        decimalPlaces: optionalFiniteNumber(raw.decimalPlaces) ?? 2,
      },
      color: cleanText(raw.color) || undefined,
      colorOpacity: optionalFiniteNumber(raw.colorOpacity),
    };
  }
  const field = cleanText(raw.field);
  if (!field) return null;
  return {
    id,
    kind: 'value',
    field,
    aggregation: upperAggregation(raw.aggregation),
    displayName: cleanText(raw.displayName) || undefined,
    format: {
      unit: cleanText(raw.unit) || undefined,
      unitSuffix: cleanText(raw.unitSuffix) || undefined,
      decimalPlaces: optionalFiniteNumber(raw.decimalPlaces),
    },
    color: cleanText(raw.color) || undefined,
    colorOpacity: optionalFiniteNumber(raw.colorOpacity),
  };
}

function normalizeMeasureList(value: unknown): ChartMeasure[] {
  return asArray(value)
    .map((item, index) => normalizeMeasure(item, index))
    .filter((item): item is ChartMeasure => Boolean(item));
}

function roleHasMeasureMetadata(rawRole: unknown): boolean {
  if (!rawRole || typeof rawRole !== 'object' || Array.isArray(rawRole)) return false;
  return [
    'aggregation',
    'metricKind',
    'numeratorField',
    'denominatorField',
    'numeratorAggregation',
    'denominatorAggregation',
    'ratioMultiplier',
    'unit',
    'unitSuffix',
    'decimalPlaces',
    'color',
    'colorOpacity',
    'displayName',
  ].some((key) => Object.prototype.hasOwnProperty.call(rawRole, key));
}

function normalizeRoleMeasure(rawRole: unknown, index: number): ChartMeasure | null {
  const rawRecord = asRecord(rawRole);
  const referenceField = cleanText(typeof rawRole === 'string' ? rawRole : rawRecord.field || rawRecord.id);
  if (!referenceField) return null;
  return normalizeMeasure(
    roleHasMeasureMetadata(rawRole) ? { ...rawRecord, field: referenceField } : referenceField,
    index,
  );
}

function measureToLegacyInput(measure: ChartMeasure): Record<string, unknown> {
  const shared = {
    field: measure.id,
    displayName: measure.displayName,
    unit: measure.format?.unit,
    unitSuffix: measure.format?.unitSuffix,
    decimalPlaces: measure.format?.decimalPlaces,
    color: measure.color,
    colorOpacity: measure.colorOpacity,
  };
  if (measure.kind === 'ratio') {
    return {
      ...shared,
      aggregation: 'RATIO',
      metricKind: 'ratio',
      numeratorField: measure.numerator.field,
      denominatorField: measure.denominator.field,
      numeratorAggregation: measure.numerator.aggregation,
      denominatorAggregation: measure.denominator.aggregation,
      ratioMultiplier: measure.multiplier,
    };
  }
  return {
    ...shared,
    field: measure.field,
    aggregation: measure.aggregation,
  };
}

function mergeMeasureWithRole(
  existing: ChartMeasure,
  rawRole: unknown,
  index: number,
): ChartMeasure {
  const rawRecord = asRecord(rawRole);
  const referenceField = cleanText(typeof rawRole === 'string' ? rawRole : rawRecord.field || rawRecord.id);
  const merged = {
    ...measureToLegacyInput(existing),
    ...rawRecord,
    field: referenceField || existing.id,
  };
  return normalizeMeasure(merged, index) || existing;
}

function mergeMeasuresByRolePriority(
  primary: ChartMeasure[],
  rawBar: unknown,
  rawLine: unknown,
): ChartMeasure[] {
  const order: string[] = [];
  const byId = new Map<string, ChartMeasure>();
  for (const measure of primary) {
    if (!byId.has(measure.id)) order.push(measure.id);
    byId.set(measure.id, measure);
  }
  for (const rawRoles of [rawBar, rawLine]) {
    for (const [index, rawRole] of asArray(rawRoles).entries()) {
      const measure = normalizeRoleMeasure(rawRole, index);
      if (!measure) continue;
      const exists = byId.has(measure.id);
      if (!exists) order.push(measure.id);
      if (exists && roleHasMeasureMetadata(rawRole)) {
        byId.set(measure.id, mergeMeasureWithRole(byId.get(measure.id) as ChartMeasure, rawRole, index));
      } else if (!exists) {
        byId.set(measure.id, measure);
      }
    }
  }
  return order.map((id) => byId.get(id) as ChartMeasure);
}

function uniqueText(values: Array<string | undefined>): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    const text = cleanText(value);
    if (!text || seen.has(text)) continue;
    seen.add(text);
    result.push(text);
  }
  return result;
}

function normalizeSortDirection(value: unknown): 'asc' | 'desc' {
  return cleanText(value).toLowerCase() === 'desc' ? 'desc' : 'asc';
}

export function normalizeQuerySort(value: unknown): QuerySort | null {
  const source = asRecord(value);
  const field = cleanText(source.field);
  if (!field) return null;
  return { field, direction: normalizeSortDirection(source.direction) };
}

function uniqueQuerySorts(sorts: Array<QuerySort | null | undefined>): QuerySort[] {
  const result: QuerySort[] = [];
  const seen = new Set<string>();
  for (const sort of sorts) {
    if (!sort?.field || seen.has(sort.field)) continue;
    seen.add(sort.field);
    result.push({ field: sort.field, direction: normalizeSortDirection(sort.direction) });
  }
  return result;
}

export function buildQueryOrderBy(
  dimensions: Array<{ id?: string; field?: unknown } | string>,
  runtimeState: Pick<ChartRuntimeState, 'orderBy' | 'sort'> = {},
  options: { allowExplicitWithoutDimensions?: boolean } = {},
): QuerySort[] {
  const firstDimensionField = cleanText(typeof dimensions[0] === 'string' ? dimensions[0] : dimensions[0]?.field);
  const explicitOrderBy = Array.isArray(runtimeState.orderBy)
    ? runtimeState.orderBy.map((item) => normalizeQuerySort(item))
    : [];
  const explicitSort = normalizeQuerySort(runtimeState.sort);
  const primarySorts = explicitOrderBy.length > 0 ? explicitOrderBy : [explicitSort];
  const hasExplicitSort = primarySorts.some(Boolean);
  const dimensionSort = firstDimensionField
    ? { field: firstDimensionField, direction: 'asc' as const }
    : null;
  if (!dimensionSort && !options.allowExplicitWithoutDimensions) return [];
  return uniqueQuerySorts(hasExplicitSort
    ? [...primarySorts, dimensionSort]
    : [dimensionSort]);
}

export function queryMeasureSourceFields(measure: unknown): string[] {
  const source = asRecord(measure);
  const numerator = asRecord(source.numerator);
  const denominator = asRecord(source.denominator);
  const numeratorField = cleanText(source.numeratorField) || cleanText(numerator.field);
  const denominatorField = cleanText(source.denominatorField) || cleanText(denominator.field);
  const isRatio = cleanText(source.kind).toLowerCase() === 'ratio'
    || cleanText(source.metricKind).toLowerCase() === 'ratio'
    || cleanText(source.aggregation).toUpperCase() === 'RATIO'
    || Boolean(numeratorField || denominatorField);
  if (isRatio) return uniqueText([numeratorField, denominatorField]);
  return uniqueText([cleanText(source.field)]);
}

export function buildQuerySourceFieldProjection(input: {
  detailFields?: unknown[];
  dimensions?: Array<{ id?: unknown; field?: unknown; alias?: unknown } | string>;
  measures?: unknown[];
}): Map<string, string[]> {
  const sourceFieldsByKey = new Map<string, string[]>();
  const remember = (key: unknown, fields: unknown[], overwrite = false) => {
    const normalizedKey = cleanText(key);
    if (!normalizedKey || (!overwrite && sourceFieldsByKey.has(normalizedKey))) return;
    const normalizedFields = uniqueText(fields.map((field) => cleanText(field)).filter(Boolean));
    if (normalizedFields.length > 0) sourceFieldsByKey.set(normalizedKey, normalizedFields);
  };
  (input.detailFields || []).forEach((field) => {
    const normalized = cleanText(field);
    if (normalized) remember(normalized, [normalized], true);
  });
  (input.dimensions || []).forEach((dimension) => {
    const record = typeof dimension === 'string' ? { field: dimension } : asRecord(dimension);
    const field = cleanText(record.field);
    if (!field) return;
    remember(field, [field], true);
    remember(record.id, [field]);
    remember(record.alias, [field]);
  });
  (input.measures || []).forEach((measure) => {
    const record = asRecord(measure);
    const dependencies = queryMeasureSourceFields(record);
    if (dependencies.length === 0) return;
    remember(record.alias, dependencies, true);
    remember(record.id, dependencies, true);
    remember(record.name, dependencies, true);
    remember(record.outputName, dependencies, true);
    remember(record.displayName, dependencies, true);
    remember(record.field, dependencies);
  });
  return sourceFieldsByKey;
}

export function projectQuerySourceFields(
  fields: unknown[],
  projection: Map<string, string[]>,
): string[] {
  return uniqueText(fields.flatMap((field) => {
    const normalized = cleanText(field);
    if (!normalized) return [];
    return projection.get(normalized) || [normalized];
  }));
}

function queryOrderSourceFields(
  orderBy: QuerySort[],
  dimensions: Array<{ id: string; field: string }>,
  measures: QueryMeasure[],
): string[] {
  const sourceFieldsByOrderKey = buildQuerySourceFieldProjection({ dimensions, measures });
  return projectQuerySourceFields(orderBy.map((item) => item.field), sourceFieldsByOrderKey);
}

function measureIds(value: unknown): string[] {
  return asArray(value)
    .map((item, index) => normalizeRoleMeasure(item, index))
    .filter((item): item is ChartMeasure => Boolean(item))
    .map((measure) => measure.id);
}

export function migrateLegacyChartConfigToSpec(input: {
  chartId: string;
  viewConfig?: Record<string, unknown>;
  dataSource: ChartDataSource;
}): ChartSpec {
  const viewConfig = input.viewConfig || {};
  const roles = asRecord(viewConfig.roles);
  const chartType = (cleanText(viewConfig.chartType) || 'bar') as ChartType;
  const rawX = firstNonEmptyArray(
    roles.dimension,
    roles.dimensions,
    Array.isArray(viewConfig.xField)
      ? viewConfig.xField
      : cleanText(viewConfig.xField)
        ? [viewConfig.xField]
        : [],
  );
  const dimensions = rawX
    .map((item, index) => {
      const raw = asRecord(item);
      const field = cleanText(typeof item === 'string' ? item : raw.field);
      return {
        id: field || `dimension_${index + 1}`,
        field,
        displayName: cleanText(raw.displayName) || undefined,
      };
    })
    .filter((item) => item.field);

  const metricItems = firstNonEmptyArray(viewConfig.metricItems, roles.metrics);
  const gaugeMeasures = [roles.currentValue ?? roles.value, roles.targetValue].filter(Boolean);
  const legacyMeasures = firstNonEmptyArray(roles.measures, viewConfig.yFields);
  const rawBarMeasures = firstNonEmptyArray(roles.barMeasures, viewConfig.barMeasures);
  const rawLineMeasures = firstNonEmptyArray(roles.lineMeasures, viewConfig.lineMeasures);
  const primaryMeasures = metricItems.length > 0
    ? metricItems
    : (chartType === 'gauge' || chartType === 'gaugeFull') && gaugeMeasures.length > 0
      ? gaugeMeasures
      : legacyMeasures;
  const measures = mergeMeasuresByRolePriority(
    normalizeMeasureList(primaryMeasures),
    rawBarMeasures,
    rawLineMeasures,
  );
  const allMeasureIds = measures.map((measure) => measure.id);
  const explicitBarIds = measureIds(rawBarMeasures);
  const explicitLineIds = measureIds(rawLineMeasures);
  const ratioIds = measures
    .filter((measure) => measure.kind === 'ratio')
    .map((measure) => measure.id);

  const comboLineIds = explicitLineIds.length > 0
    ? explicitLineIds
    : explicitBarIds.length > 0
      ? allMeasureIds.filter((id) => !explicitBarIds.includes(id))
      : ratioIds;
  const comboBarIds = explicitBarIds.length > 0
    ? explicitBarIds.filter((id) => !comboLineIds.includes(id))
    : allMeasureIds.filter((id) => !comboLineIds.includes(id));
  const gaugeValueId = normalizeMeasure(roles.currentValue ?? roles.value, 0)?.id ?? allMeasureIds[0];
  const gaugeTargetId = normalizeMeasure(roles.targetValue, 1)?.id ?? allMeasureIds[1];
  const hasLegacyBubbleSize = Object.prototype.hasOwnProperty.call(viewConfig, 'bubbleSizeField');
  const legacyBubbleSize = cleanText(viewConfig.bubbleSizeField);
  const bubbleSizeId = legacyBubbleSize
    ? measures.find((measure) => (
        measure.id === legacyBubbleSize
        || (measure.kind === 'value' && measure.field === legacyBubbleSize)
      ))?.id || legacyBubbleSize
    : undefined;

  return {
    id: input.chartId,
    version: 2,
    chartType,
    title: cleanText(viewConfig.title) || undefined,
    dataSource: input.dataSource,
    dimensions,
    measures,
    encodings: {
      x: dimensions.map((dimension) => dimension.id),
      y: allMeasureIds,
      bar: chartType === 'combo' ? comboBarIds : allMeasureIds,
      line: chartType === 'combo'
        ? comboLineIds
        : isLineRuntimeChartType(chartType)
          ? allMeasureIds
          : [],
      value: chartType === 'gauge' || chartType === 'gaugeFull'
        ? gaugeValueId
        : chartType === 'pie' || chartType === 'funnel'
          ? allMeasureIds[0]
          : undefined,
      target: chartType === 'gauge' || chartType === 'gaugeFull' ? gaugeTargetId : undefined,
      metrics: chartType === 'metricCard' ? allMeasureIds : undefined,
      ...(chartType === 'bubble' && hasLegacyBubbleSize
        ? { size: bubbleSizeId || '' }
        : {}),
    },
    visual: normalizeChartVisualSpec(viewConfig),
    interaction: {
      clickLinkage: viewConfig.clickLinkage || undefined,
      drilldown: viewConfig.drilldown || undefined,
      filters: Array.isArray(viewConfig.filters) ? viewConfig.filters : [],
    },
  };
}

function diagnostic(
  spec: ChartSpec,
  code: string,
  message: string,
  field?: string,
): ChartDiagnostic {
  return { chartId: spec.id, code, message, field };
}

export function validateChartSpec(spec: ChartSpec): ChartValidationResult {
  const diagnostics: ChartDiagnostic[] = [];
  const measureIds = new Set(spec.measures.map((measure) => measure.id));
  const seenMeasureIds = new Set<string>();

  for (const measure of spec.measures) {
    if (seenMeasureIds.has(measure.id)) {
      diagnostics.push(diagnostic(
        spec,
        'MEASURE_ID_DUPLICATE',
        `图表指标 ID“${measure.id}”重复`,
        measure.id,
      ));
    }
    seenMeasureIds.add(measure.id);
  }

  for (const measure of spec.measures) {
    if (measure.kind !== 'ratio') continue;
    if (!cleanText(measure.numerator.field) || !cleanText(measure.denominator.field)) {
      diagnostics.push(diagnostic(
        spec,
        'RATIO_OPERAND_MISSING',
        `比例指标“${measure.displayName || measure.id}”必须同时配置分子和分母`,
        measure.id,
      ));
    }
  }

  if (
    Object.prototype.hasOwnProperty.call(spec.encodings, 'size')
    && !cleanText(spec.encodings.size)
  ) {
    diagnostics.push(diagnostic(
      spec,
      'ENCODING_MEASURE_MISSING',
      '图表大小编码必须引用有效指标',
      'encodings.size',
    ));
  }

  const encodedMeasureIds = uniqueText([
    ...(spec.encodings.y || []),
    ...(spec.encodings.bar || []),
    ...(spec.encodings.line || []),
    ...(spec.encodings.metrics || []),
    spec.encodings.value,
    spec.encodings.target,
    spec.encodings.size,
  ]);
  for (const id of encodedMeasureIds) {
    if (!measureIds.has(id)) {
      diagnostics.push(diagnostic(
        spec,
        'ENCODING_MEASURE_MISSING',
        `图表编码引用了不存在的指标“${id}”`,
        id,
      ));
    }
  }

  if (spec.chartType === 'gauge' || spec.chartType === 'gaugeFull') {
    const valueId = cleanText(spec.encodings.value);
    if (!valueId || !measureIds.has(valueId)) {
      diagnostics.push(diagnostic(
        spec,
        'GAUGE_VALUE_MISSING',
        '刻度盘必须配置当前值（value）指标',
        valueId || undefined,
      ));
    }
  }

  return {
    state: diagnostics.length > 0 ? 'invalid-config' : 'valid',
    diagnostics,
  };
}

export function buildChartQueryPlan(
  spec: ChartSpec,
  runtimeState: ChartRuntimeState = {},
): QueryPlan {
  const dimensions = spec.dimensions.map((dimension) => ({
    id: dimension.id,
    field: dimension.field,
  }));
  const measures: QueryMeasure[] = spec.measures.map((measure) => measure.kind === 'ratio'
    ? {
        id: measure.id,
        kind: 'ratio',
        numerator: { ...measure.numerator },
        denominator: { ...measure.denominator },
        multiplier: measure.multiplier,
      }
    : {
        id: measure.id,
        kind: 'value',
        field: measure.field,
        aggregation: measure.aggregation,
      });
  const filters = (runtimeState.filters || [])
    .map((filter) => ({
      field: cleanText(filter.field),
      operator: cleanText(filter.operator) || undefined,
      value: filter.value,
    }))
    .filter((filter) => filter.field);
  const orderBy = buildQueryOrderBy(dimensions, runtimeState, {
    allowExplicitWithoutDimensions: spec.chartType === 'table',
  });
  const sort = orderBy[0];
  const ratioFields = spec.measures.flatMap((measure) => measure.kind === 'ratio'
    ? [measure.numerator.field, measure.denominator.field]
    : []);
  const valueFields = spec.measures.flatMap((measure) => measure.kind === 'value'
    ? [measure.field]
    : []);
  const dimensionFields = dimensions.map((dimension) => dimension.field);
  const filterFields = filters.map((filter) => filter.field);
  const orderSourceFields = queryOrderSourceFields(orderBy, dimensions, measures);
  const requiredFields = uniqueText([
    ...dimensionFields,
    ...valueFields,
    ...ratioFields,
    ...filterFields,
    ...orderSourceFields,
  ]);
  const cacheFields = uniqueText([
    ...dimensionFields,
    ...valueFields,
    ...ratioFields,
    ...filterFields,
    ...orderSourceFields,
  ]);
  const inputNodeId = spec.dataSource.kind === 'analysis'
    ? cleanText(spec.dataSource.inputNodeId) || undefined
    : undefined;
  const fingerprintInput = {
    chartId: spec.id,
    inputNodeId,
    dimensions,
    measures,
    filters,
    orderBy,
    sort,
    cacheFields,
  };

  return {
    chartId: spec.id,
    inputNodeId,
    dimensions,
    measures,
    filters,
    orderBy,
    sort,
    requiredFields,
    cacheFields,
    fingerprint: stableFingerprint(fingerprintInput),
  };
}

function finiteNumber(value: unknown): number | null {
  if (value === undefined || value === null || cleanText(value) === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function hasOwnField(row: Record<string, unknown>, field: string): boolean {
  return Object.prototype.hasOwnProperty.call(row, field);
}

function resultSourceFingerprint(spec: ChartSpec, sourceFingerprint?: string): string {
  return cleanText(sourceFingerprint) || buildChartQueryPlan(spec).fingerprint;
}

function detailColumnsForSpec(spec: ChartSpec): Array<{ key: string; title: string }> {
  const fields = [
    ...spec.dimensions.map((dimension) => ({
      key: dimension.field,
      title: dimension.displayName || dimension.field,
    })),
    ...spec.measures.map((measure) => {
      const key = measure.kind === 'value' ? measure.field : measure.id;
      return {
        key,
        title: measure.displayName || key,
      };
    }),
  ];
  const seen = new Set<string>();
  return fields.filter((field) => {
    if (!field.key || seen.has(field.key)) return false;
    seen.add(field.key);
    return true;
  });
}

export function buildChartDataResult(
  spec: ChartSpec,
  rows: Array<Record<string, unknown>>,
  options: { sourceFingerprint?: string } = {},
): ChartDataResult {
  const validation = validateChartSpec(spec);
  const sourceFingerprint = resultSourceFingerprint(spec, options.sourceFingerprint);
  const columns = detailColumnsForSpec(spec);
  const fieldDisplayNames = Object.fromEntries(columns.map((column) => [column.key, column.title]));
  if (validation.state === 'invalid-config') {
    return {
      chartId: spec.id,
      state: 'invalid-config',
      rows: [],
      columns,
      fieldDisplayNames,
      qualityWarnings: [],
      categories: [],
      series: [],
      diagnostics: validation.diagnostics,
      sourceFingerprint,
    };
  }

  if (rows.length === 0) {
    return {
      chartId: spec.id,
      state: 'empty',
      rows: [],
      columns,
      fieldDisplayNames,
      qualityWarnings: [],
      categories: [],
      series: [],
      diagnostics: [],
      sourceFingerprint,
    };
  }

  const diagnostics: ChartDiagnostic[] = [];
  const normalizedRows = rows.map((row) => {
    const normalized = { ...row };
    for (const measure of spec.measures) {
      if (measure.kind === 'value') {
        if (hasOwnField(row, measure.field)) {
          normalized[measure.field] = finiteNumber(row[measure.field]);
        }
        if (measure.id !== measure.field && hasOwnField(row, measure.id)) {
          normalized[measure.id] = finiteNumber(row[measure.id]);
        }
        continue;
      }
      const hasNumerator = hasOwnField(row, measure.numerator.field);
      const hasDenominator = hasOwnField(row, measure.denominator.field);
      const numerator = finiteNumber(row[measure.numerator.field]);
      const denominator = finiteNumber(row[measure.denominator.field]);
      const directValue = finiteNumber(row[measure.id]);
      if (directValue !== null && (!hasNumerator || !hasDenominator)) {
        normalized[measure.id] = directValue;
        continue;
      }
      if (!hasNumerator && !hasDenominator) {
        normalized[measure.id] = directValue;
        continue;
      }
      if (denominator === 0) {
        normalized[measure.id] = null;
        diagnostics.push(diagnostic(
          spec,
          'RATIO_DENOMINATOR_ZERO',
          `比例指标“${measure.displayName || measure.id}”分母为 0，结果已置为空值`,
          measure.denominator.field,
        ));
        continue;
      }
      if (denominator === null) {
        normalized[measure.id] = null;
        diagnostics.push(diagnostic(
          spec,
          'RATIO_DENOMINATOR_MISSING',
          `比例指标“${measure.displayName || measure.id}”缺少分母，结果已置为空值`,
          measure.denominator.field,
        ));
        continue;
      }
      if (numerator === null) {
        normalized[measure.id] = null;
        diagnostics.push(diagnostic(
          spec,
          'RATIO_NUMERATOR_MISSING',
          `比例指标“${measure.displayName || measure.id}”缺少分子，结果已置为空值`,
          measure.numerator.field,
        ));
        continue;
      }
      normalized[measure.id] = numerator !== null
        ? numerator / denominator * measure.multiplier
        : directValue;
    }
    return normalized;
  });
  const categoryField = spec.dimensions[0]?.field;
  const categories = categoryField
    ? normalizedRows.map((row) => cleanText(row[categoryField]))
    : [];
  const series = spec.measures.map((measure) => ({
    name: measure.id,
    data: normalizedRows.map((row) => finiteNumber(
      measure.kind === 'value'
        ? row[measure.id] ?? row[measure.field]
        : row[measure.id],
    )),
  }));

  return {
    chartId: spec.id,
    state: 'ready',
    rows: normalizedRows,
    columns,
    fieldDisplayNames,
    qualityWarnings: [],
    categories,
    series,
    diagnostics,
    sourceFingerprint,
  };
}
