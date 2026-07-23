import type {
  Aggregation,
  ChartType,
  TemplateComponentBlueprint,
  TemplateFieldRole,
  TemplateFieldRoleKind,
  TemplateFieldType,
  TemplateMeasureBlueprint,
  ValueFormat,
} from '../../../packages/schemas/src/index.js';

export type BlueprintPosition = {
  x: number;
  y: number;
  sizeX: number;
  sizeY: number;
};

export const STANDARD_SINGLE_PAGE_LAYOUT = Object.freeze({
  title: { x: 2, y: 1, sizeX: 48, sizeY: 4 },
  date: { x: 68, y: 1, sizeX: 12, sizeY: 3 },
  scope: { x: 81, y: 1, sizeX: 13, sizeY: 3 },
  metrics: { x: 2, y: 6, sizeX: 92, sizeY: 8 },
  chartA: { x: 2, y: 15, sizeX: 45, sizeY: 17 },
  chartB: { x: 49, y: 15, sizeX: 45, sizeY: 17 },
  chartC: { x: 2, y: 33, sizeX: 44, sizeY: 20 },
  chartD: { x: 47, y: 33, sizeX: 22, sizeY: 20 },
  table: { x: 71, y: 33, sizeX: 23, sizeY: 20 },
});

export function fieldRole(input: {
  id: string;
  label: string;
  role: TemplateFieldRoleKind;
  expectedTypes: TemplateFieldType[];
  aliases: string[];
  analysisSlotId?: string;
  aggregation?: Aggregation;
  required?: boolean;
}): TemplateFieldRole {
  return {
    id: input.id,
    label: input.label,
    analysisSlotId: input.analysisSlotId || 'main',
    role: input.role,
    expectedTypes: [...input.expectedTypes],
    aggregation: input.aggregation,
    required: input.required ?? true,
    aliases: [...input.aliases],
  };
}

export function valueMeasure(
  id: string,
  fieldRoleId: string,
  aggregation: Aggregation,
  displayName?: string,
  format?: ValueFormat,
): TemplateMeasureBlueprint {
  return {
    id,
    kind: 'value',
    fieldRoleId,
    aggregation,
    displayName,
    format,
  };
}

export function ratioMeasure(input: {
  id: string;
  numeratorRoleId: string;
  denominatorRoleId: string;
  displayName?: string;
  multiplier?: number;
  numeratorAggregation?: Aggregation;
  denominatorAggregation?: Aggregation;
  format?: ValueFormat;
}): TemplateMeasureBlueprint {
  return {
    id: input.id,
    kind: 'ratio',
    numeratorRoleId: input.numeratorRoleId,
    denominatorRoleId: input.denominatorRoleId,
    numeratorAggregation: input.numeratorAggregation || 'SUM',
    denominatorAggregation: input.denominatorAggregation || 'SUM',
    multiplier: input.multiplier ?? 100,
    displayName: input.displayName,
    format: input.format || { unitSuffix: '%', decimalPlaces: 2 },
  };
}

export function textBlueprint(input: {
  id: string;
  pageId: string;
  label: string;
  content: string;
  position: BlueprintPosition;
  visual?: Record<string, unknown>;
}): TemplateComponentBlueprint {
  return {
    id: input.id,
    pageId: input.pageId,
    kind: 'text',
    label: input.label,
    position: { ...input.position },
    requiredRoleIds: [],
    optional: false,
    visual: { ...(input.visual || {}) },
    text: { content: input.content },
  };
}

export function filterBlueprint(input: {
  id: string;
  pageId: string;
  label: string;
  position: BlueprintPosition;
  contextKey: string;
  fieldRoleId: string;
  targetComponentIds: string[];
  filterType?: 'dateRange' | 'select' | 'input';
  optional?: boolean;
  visual?: Record<string, unknown>;
}): TemplateComponentBlueprint {
  return {
    id: input.id,
    pageId: input.pageId,
    kind: 'filter',
    label: input.label,
    position: { ...input.position },
    requiredRoleIds: [input.fieldRoleId],
    optional: input.optional ?? false,
    visual: { ...(input.visual || {}) },
    filter: {
      contextKey: input.contextKey,
      filterType: input.filterType || 'select',
      fieldRoleId: input.fieldRoleId,
      targetComponentIds: [...input.targetComponentIds],
    },
  };
}

export function chartBlueprint(input: {
  id: string;
  pageId: string;
  label: string;
  title?: string;
  position: BlueprintPosition;
  chartType: ChartType;
  dimensions: Array<{ id?: string; fieldRoleId: string; displayName?: string }>;
  measures: TemplateMeasureBlueprint[];
  lineMeasureIds?: string[];
  optional?: boolean;
  visual?: Record<string, unknown>;
  interaction?: Record<string, unknown>;
}): TemplateComponentBlueprint {
  const dimensionIds = input.dimensions.map((dimension) => dimension.id || dimension.fieldRoleId);
  const measureIds = input.measures.map((measure) => measure.id);
  const lineMeasureIds = input.chartType === 'combo'
    ? input.lineMeasureIds || measureIds.slice(-1)
    : input.chartType === 'line'
      ? measureIds
      : [];
  const barMeasureIds = input.chartType === 'combo'
    ? measureIds.filter((id) => !lineMeasureIds.includes(id))
    : input.chartType === 'bar' || input.chartType === 'horizontalBar'
      ? measureIds
      : [];
  const requiredRoleIds = new Set<string>();
  for (const dimension of input.dimensions) requiredRoleIds.add(dimension.fieldRoleId);
  for (const measure of input.measures) {
    if (measure.kind === 'ratio') {
      requiredRoleIds.add(measure.numeratorRoleId);
      requiredRoleIds.add(measure.denominatorRoleId);
    } else {
      requiredRoleIds.add(measure.fieldRoleId);
    }
  }

  return {
    id: input.id,
    pageId: input.pageId,
    kind: input.chartType === 'table' ? 'table' : 'chart',
    label: input.label,
    position: { ...input.position },
    requiredRoleIds: [...requiredRoleIds],
    optional: input.optional ?? false,
    chart: {
      analysisSlotId: 'main',
      chartType: input.chartType,
      title: input.title || input.label,
      dimensions: input.dimensions.map((dimension) => ({
        id: dimension.id || dimension.fieldRoleId,
        fieldRoleId: dimension.fieldRoleId,
        displayName: dimension.displayName,
      })),
      measures: input.measures.map((measure) => ({ ...measure })),
      encodings: {
        x: dimensionIds,
        y: measureIds,
        bar: barMeasureIds,
        line: lineMeasureIds,
        value: input.chartType === 'gauge' || input.chartType === 'gaugeFull'
          ? measureIds[0]
          : input.chartType === 'pie'
            ? measureIds[0]
            : undefined,
        target: input.chartType === 'gauge' || input.chartType === 'gaugeFull'
          ? measureIds[1]
          : undefined,
        metrics: input.chartType === 'metricCard' ? measureIds : undefined,
      },
      visual: { ...(input.visual || {}) },
      interaction: { ...(input.interaction || {}) },
    },
  };
}

export function metricBlueprint(input: {
  id: string;
  pageId: string;
  label: string;
  position: BlueprintPosition;
  measures: TemplateMeasureBlueprint[];
  optional?: boolean;
  visual?: Record<string, unknown>;
}): TemplateComponentBlueprint {
  return {
    ...chartBlueprint({
      ...input,
      chartType: 'metricCard',
      dimensions: [],
    }),
    kind: 'metricCard',
  };
}
