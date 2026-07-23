import type {
  ChartDataResult,
  ChartMeasure,
  ChartSpec,
  DashboardTemplateDefinition,
  DashboardTemplateDemoFixture,
  DashboardTemplateMapping,
  TemplateComponentBlueprint,
  TemplateFieldRole,
  TemplateMappedField,
  TemplateMeasureBlueprint,
} from '../../../packages/schemas/src/index.js';
import {
  buildChartQueryPlan,
  validateChartSpec,
} from '../../../packages/schemas/src/chart-runtime.js';
import { runtimeSpecToLegacyChartConfig } from '../chartRuntimeOption.js';

export type TemplateSourceField = {
  field: string;
  displayName: string;
  type: unknown;
};

export type TemplateFieldCandidate = {
  field: TemplateMappedField;
  score: number;
  confidence: 'high' | 'medium' | 'low';
};

export type DashboardTemplateMappingValidation = {
  valid: boolean;
  diagnostics: string[];
};

function cloneSerializable<T>(value: T): T {
  if (value === undefined || value === null) return value;
  return JSON.parse(JSON.stringify(value)) as T;
}

export function normalizeTemplateFieldText(value: unknown): string {
  return String(value ?? '').trim().toLowerCase().replace(/[\s_\-\/（）()]+/g, '');
}

export function templateFieldTypeFamily(
  value: unknown,
): 'string' | 'number' | 'date' | 'datetime' {
  const type = String(value ?? '').toLowerCase();
  if (type.includes('timestamp') || type.includes('datetime')) return 'datetime';
  if (type.includes('date') || type.includes('time')) return 'date';
  if (['int', 'number', 'numeric', 'decimal', 'double', 'float', 'real']
    .some((token) => type.includes(token))) return 'number';
  return 'string';
}

function candidateScore(role: TemplateFieldRole, field: TemplateSourceField): number {
  const roleId = normalizeTemplateFieldText(role.id);
  const roleLabel = normalizeTemplateFieldText(role.label);
  const fieldCode = normalizeTemplateFieldText(field.field);
  const fieldLabel = normalizeTemplateFieldText(field.displayName);
  const aliases = role.aliases.map(normalizeTemplateFieldText).filter(Boolean);

  if (roleId && roleId === fieldCode) return 100;
  if (roleLabel && roleLabel === fieldLabel) return 90;
  if (aliases.some((alias) => alias === fieldCode || alias === fieldLabel)) return 80;

  const roleTerms = [roleId, roleLabel, ...aliases].filter(Boolean);
  const fieldTerms = [fieldCode, fieldLabel].filter(Boolean);
  if (roleTerms.some((roleTerm) => fieldTerms.some((fieldTerm) => (
    roleTerm.includes(fieldTerm) || fieldTerm.includes(roleTerm)
  )))) return 60;
  return 0;
}

function candidateConfidence(score: number): 'high' | 'medium' | 'low' {
  if (score >= 90) return 'high';
  if (score >= 70) return 'medium';
  return 'low';
}

export function rankTemplateFieldCandidates(
  role: TemplateFieldRole,
  fields: TemplateSourceField[],
): TemplateFieldCandidate[] {
  return fields.flatMap((field) => {
    const type = templateFieldTypeFamily(field.type);
    if (!role.expectedTypes.includes(type)) return [];
    const score = candidateScore(role, field);
    if (score <= 0) return [];
    return [{
      field: {
        field: String(field.field || '').trim(),
        displayName: String(field.displayName || field.field || '').trim(),
        type,
      },
      score,
      confidence: candidateConfidence(score),
    }];
  }).sort((left, right) => (
    right.score - left.score || left.field.field.localeCompare(right.field.field)
  ));
}

export function suggestTemplateFieldMapping(
  role: TemplateFieldRole,
  fields: TemplateSourceField[],
  confirmedRoleIds: string[],
) {
  const candidates = rankTemplateFieldCandidates(role, fields);
  const highCandidates = candidates.filter((candidate) => candidate.confidence === 'high');
  if (highCandidates.length === 1) {
    return { candidates, selected: highCandidates[0].field, autoSelected: true };
  }
  if (confirmedRoleIds.includes(role.id) && candidates[0]) {
    return { candidates, selected: candidates[0].field, autoSelected: false };
  }
  return { candidates, selected: undefined, autoSelected: false };
}

function nonEmpty(value: unknown): boolean {
  return String(value ?? '').trim().length > 0;
}

function missingComponentRoles(
  component: TemplateComponentBlueprint,
  mapping: DashboardTemplateMapping,
): string[] {
  return component.requiredRoleIds.filter((roleId) => !mapping.fields[roleId]?.field);
}

function optionalComponentCanBeRemoved(
  template: DashboardTemplateDefinition,
  component: TemplateComponentBlueprint,
  mapping: DashboardTemplateMapping,
): boolean {
  if (!component.optional) return false;
  const missingRoleIds = missingComponentRoles(component, mapping);
  if (missingRoleIds.length === 0) return false;
  return missingRoleIds.every((roleId) => (
    template.fieldRoles.find((role) => role.id === roleId)?.required === false
  ));
}

function mappedFieldScore(role: TemplateFieldRole, mapped: TemplateMappedField): number {
  return candidateScore(role, {
    field: mapped.field,
    displayName: mapped.displayName,
    type: mapped.type,
  });
}

export function validateDashboardTemplateMapping(
  template: DashboardTemplateDefinition,
  mapping: DashboardTemplateMapping,
): DashboardTemplateMappingValidation {
  const diagnostics: string[] = [];
  const roleById = new Map(template.fieldRoles.map((role) => [role.id, role]));

  for (const slot of template.analysisSlots) {
    const mappedSlot = mapping.analysisSlots[slot.id];
    if (slot.required && !nonEmpty(mappedSlot?.analysisTableId)) {
      diagnostics.push(`分析槽 ${slot.id}（${slot.label}）未选择必需的分析表`);
    }
  }

  for (const role of template.fieldRoles) {
    const mapped = mapping.fields[role.id];
    if (!mapped?.field) {
      if (role.required) diagnostics.push(`字段角色 ${role.id}（${role.label}）未映射`);
      continue;
    }
    if (!role.expectedTypes.includes(templateFieldTypeFamily(mapped.type))) {
      diagnostics.push(`字段角色 ${role.id}（${role.label}）的字段类型不兼容`);
      continue;
    }
    const score = mappedFieldScore(role, mapped);
    if (score < 90 && !mapping.confirmedRoleIds.includes(role.id)) {
      diagnostics.push(`字段角色 ${role.id}（${role.label}）的中低置信度候选尚未确认`);
    }
  }

  for (const component of template.components) {
    const missingRoles = missingComponentRoles(component, mapping);
    if (missingRoles.length > 0 && !optionalComponentCanBeRemoved(template, component, mapping)) {
      diagnostics.push(`组件 ${component.id}（${component.label}）缺少字段角色：${missingRoles.join('、')}`);
    }
    if (optionalComponentCanBeRemoved(template, component, mapping)) continue;

    if (component.filter) {
      const sourceField = mapping.fields[component.filter.fieldRoleId]?.field;
      if (!sourceField) {
        diagnostics.push(`筛选器 ${component.id} 缺少目标字段 ${component.filter.fieldRoleId}`);
      }
      for (const targetId of component.filter.targetComponentIds) {
        if (!template.components.some((candidate) => candidate.id === targetId)) {
          diagnostics.push(`筛选器 ${component.id} 的目标组件 ${targetId} 不存在`);
        }
        if (!sourceField) diagnostics.push(`筛选器 ${component.id} 到 ${targetId} 的目标字段缺失`);
      }
    }

    if (!component.chart) continue;
    for (const measure of component.chart.measures) {
      if (measure.kind !== 'ratio') continue;
      if (!mapping.fields[measure.numeratorRoleId]?.field
        || !mapping.fields[measure.denominatorRoleId]?.field) {
        diagnostics.push(
          `比例指标 ${measure.id} 缺少分子 ${measure.numeratorRoleId} 或分母 ${measure.denominatorRoleId}`,
        );
      }
    }
    if (component.chart.chartType === 'gauge' || component.chart.chartType === 'gaugeFull') {
      const valueId = component.chart.encodings.value;
      const targetId = component.chart.encodings.target;
      const measureById = new Map(component.chart.measures.map((measure) => [measure.id, measure]));
      const encodedMeasures = [valueId, targetId].map((id) => id ? measureById.get(id) : undefined);
      if (encodedMeasures.some((measure) => !measure)) {
        diagnostics.push(`仪表盘组件 ${component.id} 缺少当前值或目标值编码`);
      } else if (encodedMeasures.some((measure) => {
        if (!measure) return true;
        return measure.kind === 'value'
          ? !mapping.fields[measure.fieldRoleId]?.field
          : !mapping.fields[measure.numeratorRoleId]?.field
            || !mapping.fields[measure.denominatorRoleId]?.field;
      })) {
        diagnostics.push(`仪表盘组件 ${component.id} 缺少当前值或目标值字段`);
      }
    }
  }

  return { valid: diagnostics.length === 0, diagnostics };
}

function resolveMeasure(
  blueprint: TemplateMeasureBlueprint,
  mapping: DashboardTemplateMapping,
): ChartMeasure {
  if (blueprint.kind === 'ratio') {
    return {
      id: blueprint.id,
      kind: 'ratio',
      displayName: blueprint.displayName,
      numerator: {
        field: mapping.fields[blueprint.numeratorRoleId].field,
        aggregation: blueprint.numeratorAggregation,
      },
      denominator: {
        field: mapping.fields[blueprint.denominatorRoleId].field,
        aggregation: blueprint.denominatorAggregation,
      },
      multiplier: blueprint.multiplier,
      format: { ...blueprint.format },
    };
  }
  return {
    id: blueprint.id,
    kind: 'value',
    field: mapping.fields[blueprint.fieldRoleId].field,
    aggregation: blueprint.aggregation,
    displayName: blueprint.displayName,
    format: blueprint.format ? { ...blueprint.format } : undefined,
  };
}

function buildChartSpec(
  component: TemplateComponentBlueprint,
  mapping: DashboardTemplateMapping,
  previewOnly: boolean,
): ChartSpec {
  const chart = component.chart;
  if (!chart) throw new Error(`Component ${component.id} has no chart blueprint`);
  const slot = mapping.analysisSlots[chart.analysisSlotId];
  const dataSource: ChartSpec['dataSource'] = previewOnly
    ? { kind: 'dataset', datasetId: 'template-preview-only' }
    : {
        kind: 'analysis',
        analysisTableId: slot.analysisTableId,
        ...(slot.inputNodeId ? { inputNodeId: slot.inputNodeId } : {}),
        ...(slot.datasetId ? { datasetId: slot.datasetId } : {}),
      };
  return {
    id: component.id,
    version: 2,
    chartType: chart.chartType,
    title: chart.title,
    dataSource,
    dimensions: chart.dimensions.map((dimension) => ({
      id: dimension.id,
      field: mapping.fields[dimension.fieldRoleId].field,
      displayName: dimension.displayName || mapping.fields[dimension.fieldRoleId].displayName,
    })),
    measures: chart.measures.map((measure) => resolveMeasure(measure, mapping)),
    encodings: cloneSerializable(chart.encodings),
    visual: cloneSerializable(chart.visual),
    interaction: cloneSerializable(chart.interaction),
  };
}

function componentStyle(component: TemplateComponentBlueprint) {
  const darkSurface = 'rgba(7, 40, 60, 0.86)';
  return {
    width: component.position.sizeX * 20,
    height: component.position.sizeY * 20,
    rotate: 0,
    opacity: 1,
    borderRadius: 6,
    borderWidth: component.kind === 'text' || component.kind === 'filter' ? 0 : 1,
    borderStyle: 'solid',
    borderColor: 'rgba(10, 121, 167, 0.28)',
    backgroundColor: component.kind === 'text' || component.kind === 'filter'
      ? 'transparent'
      : darkSurface,
    backgroundImage: null,
    boxShadow: 'none',
    fontSize: component.kind === 'text' ? 24 : 14,
    color: '#EAF8FF',
    fontWeight: component.kind === 'text' ? '600' : '400',
    textAlign: component.kind === 'text' ? 'center' : 'left',
    ...(component.visual || {}),
  };
}

function componentAttr() {
  return {
    animations: [],
    canvasId: 'canvas-main',
    events: {
      checked: false,
      type: 'jump',
      jump: { value: '', type: '_blank' },
      download: { value: true },
      share: { value: true },
      fullScreen: { value: true },
    },
    isLock: false,
    isShow: true,
    linkage: { duration: 0, data: [] },
  };
}

function editorComponentBase(component: TemplateComponentBlueprint) {
  const style = componentStyle(component);
  const innerType = component.kind === 'metricCard'
    ? 'metricCard'
    : component.kind === 'text' || component.kind === 'filter'
      ? component.kind
      : 'chart';
  return {
    id: component.id,
    componentCode: component.id,
    componentType: innerType,
    component: component.kind === 'text'
      ? 'RichText'
      : component.kind === 'filter'
        ? 'FilterComponent'
        : 'UserView',
    innerType,
    label: component.label,
    name: component.label,
    propValue: component.text?.content || '',
    icon: component.kind === 'text'
      ? 'FontSizeOutlined'
      : component.kind === 'filter'
        ? 'FilterOutlined'
        : component.kind === 'table'
          ? 'TableOutlined'
          : 'BarChartOutlined',
    x: component.position.x,
    y: component.position.y,
    sizeX: component.position.sizeX,
    sizeY: component.position.sizeY,
    pageId: component.pageId,
    style,
    commonBackground: {
      backgroundColorSelect: true,
      backgroundColor: style.backgroundColor,
      backgroundImageEnable: false,
      backgroundImage: null,
      borderRadius: style.borderRadius,
    },
    attr: componentAttr(),
  };
}

function instantiateComponents(
  template: DashboardTemplateDefinition,
  mapping: DashboardTemplateMapping,
  previewOnly: boolean,
  fixture?: DashboardTemplateDemoFixture,
) {
  const includedBlueprints = template.components.filter((component) => (
    !optionalComponentCanBeRemoved(template, component, mapping)
  ));
  const includedIds = new Set(includedBlueprints.map((component) => component.id));
  const components = [];
  const diagnostics: string[] = [];

  for (const blueprint of includedBlueprints) {
    const component: Record<string, unknown> = editorComponentBase(blueprint);
    if (previewOnly) component.previewOnly = true;
    if (blueprint.text) {
      component.richTextConfig = { content: blueprint.text.content, dynamicFields: [] };
    }
    if (blueprint.filter) {
      const slot = mapping.analysisSlots.main;
      const field = mapping.fields[blueprint.filter.fieldRoleId].field;
      const targetIds = blueprint.filter.targetComponentIds.filter((id) => includedIds.has(id));
      component.filterConfig = {
        filterType: blueprint.filter.filterType,
        datasetId: previewOnly ? 'template-preview-only' : slot.datasetId || '',
        field,
        title: blueprint.label,
        defaultValue: null,
        options: previewOnly ? cloneSerializable(fixture?.filterOptions[blueprint.filter.contextKey] || []) : [],
        contextKey: blueprint.filter.contextKey,
        targetMappings: targetIds.map((componentId) => ({
          componentId,
          field,
          sourceType: previewOnly ? 'dataset' : 'analysis',
          sourceId: previewOnly ? 'template-preview-only' : slot.analysisTableId,
          status: 'ok',
        })),
        linkageTargets: targetIds,
      };
    }
    if (blueprint.chart) {
      const chartSpec = buildChartSpec(blueprint, mapping, previewOnly);
      const chartValidation = validateChartSpec(chartSpec);
      if (chartValidation.state === 'invalid-config') {
        diagnostics.push(...chartValidation.diagnostics.map((item) => `${blueprint.id}: ${item.message}`));
        continue;
      }
      const queryPlan = buildChartQueryPlan(chartSpec);
      const legacy = runtimeSpecToLegacyChartConfig(chartSpec);
      const slot = mapping.analysisSlots[blueprint.chart.analysisSlotId];
      component.viewConfig = {
        datasetId: previewOnly ? 'template-preview-only' : slot.datasetId || '',
        analysisTableId: previewOnly ? null : slot.analysisTableId,
        inputNodeId: previewOnly ? null : slot.inputNodeId || null,
        chartInputNodeId: previewOnly ? null : slot.inputNodeId || null,
        legendField: '',
        aggregation: 'SUM',
        filters: [],
        customStyle: {},
        dashboardVisualOverrides: cloneSerializable(blueprint.visual || {}),
        ...legacy,
        tableFields: chartSpec.chartType === 'table'
          ? [
              ...chartSpec.dimensions.map((dimension) => dimension.field),
              ...chartSpec.measures.map((measure) => measure.id),
            ]
          : undefined,
        chartSpec,
        queryPlan,
      };
      if (previewOnly) component.previewData = fixture?.componentResults[blueprint.id];
    }
    components.push(component);
  }

  return { components, diagnostics };
}

function templateOrigin(
  template: DashboardTemplateDefinition,
  mapping: DashboardTemplateMapping,
  applyMode: 'create' | 'replace',
) {
  return {
    templateId: template.id,
    templateVersion: template.version,
    templateFingerprint: template.fingerprint,
    applyMode,
    fieldMappings: Object.fromEntries(Object.entries(mapping.fields).map(([roleId, field]) => {
      const role = template.fieldRoles.find((item) => item.id === roleId);
      const analysisTableId = role
        ? mapping.analysisSlots[role.analysisSlotId]?.analysisTableId || ''
        : '';
      return [roleId, { analysisTableId, field: field.field }];
    })),
  };
}

function canvasStyle(template: DashboardTemplateDefinition) {
  return {
    width: template.canvas.width,
    height: template.canvas.height,
    scale: 100,
    grid: template.canvas.grid,
    backgroundColor: template.style === 'immersive-dark' ? '#071520' : '#F2F6FD',
    backgroundImage: template.canvas.backgroundImage || null,
    backgroundFit: template.canvas.backgroundFit,
    backgroundPosition: template.canvas.backgroundPosition,
    backgroundImageHeight: template.canvas.backgroundImageHeight,
    backgroundOverlay: template.canvas.backgroundOverlay,
    themeId: template.themeId,
    themeVersion: 1,
  };
}

export function instantiateDashboardTemplate(
  template: DashboardTemplateDefinition,
  mapping: DashboardTemplateMapping,
  options: { applyMode: 'create' | 'replace' },
) {
  const validation = validateDashboardTemplateMapping(template, mapping);
  if (!validation.valid) return { valid: false as const, diagnostics: validation.diagnostics };
  const instantiated = instantiateComponents(template, mapping, false);
  if (instantiated.diagnostics.length > 0) {
    return { valid: false as const, diagnostics: instantiated.diagnostics };
  }
  const config = {
    canvasStyle: canvasStyle(template),
    pages: template.pages.map((page) => ({ ...page })),
    currentPageId: template.pages[0]?.id,
    components: instantiated.components,
    filters: [],
    interactions: [],
    drilldowns: [],
    templateOrigin: templateOrigin(template, mapping, options.applyMode),
  };
  assertNoTemplateDemoLeak(config);
  return { valid: true as const, diagnostics: [], config };
}

export function instantiateDashboardTemplatePreview(
  template: DashboardTemplateDefinition,
  fixture: DashboardTemplateDemoFixture,
) {
  const mapping: DashboardTemplateMapping = {
    analysisSlots: Object.fromEntries(template.analysisSlots.map((slot) => [
      slot.id,
      { analysisTableId: 'template-preview-only', datasetId: 'template-preview-only' },
    ])),
    fields: Object.fromEntries(template.fieldRoles.map((role) => [
      role.id,
      { field: role.id, displayName: role.label, type: role.expectedTypes[0] },
    ])),
    confirmedRoleIds: template.fieldRoles.map((role) => role.id),
  };
  const instantiated = instantiateComponents(template, mapping, true, fixture);
  if (instantiated.diagnostics.length > 0) {
    throw new Error(`Template preview is invalid: ${instantiated.diagnostics.join('; ')}`);
  }
  return {
    canvasStyle: canvasStyle(template),
    pages: template.pages.map((page) => ({ ...page })),
    currentPageId: template.pages[0]?.id,
    components: instantiated.components,
    filters: [],
    interactions: [],
    drilldowns: [],
  };
}

type PreviewRuntimeFilter = {
  field: string;
  operator?: string;
  value: unknown;
};

function previewRowMatches(row: Record<string, unknown>, filter: PreviewRuntimeFilter): boolean {
  const actual = row[filter.field];
  const operator = String(filter.operator || 'eq').toLowerCase();
  if (operator === 'in' && Array.isArray(filter.value)) return filter.value.includes(actual);
  if (operator === 'contains') return String(actual ?? '').includes(String(filter.value ?? ''));
  if (operator === 'between' && Array.isArray(filter.value)) {
    const [lower, upper] = filter.value;
    if (typeof actual === 'number') {
      return typeof lower === 'number' && typeof upper === 'number' && actual >= lower && actual <= upper;
    }
    if (typeof actual === 'string') {
      return actual >= String(lower ?? '') && actual <= String(upper ?? '');
    }
    return false;
  }
  return actual === filter.value;
}

function filterPreviewResult(
  result: ChartDataResult,
  filters: PreviewRuntimeFilter[],
): ChartDataResult {
  const indexes = result.rows.flatMap((row, index) => (
    filters.every((filter) => previewRowMatches(row, filter)) ? [index] : []
  ));
  const rows = indexes.map((index) => ({ ...result.rows[index] }));
  return {
    ...result,
    state: rows.length > 0 ? 'ready' : 'empty',
    rows,
    categories: indexes.map((index) => result.categories[index]).filter((item) => item !== undefined),
    series: result.series.map((series) => ({
      ...series,
      data: indexes.map((index) => series.data[index] ?? null),
    })),
  };
}

export function applyTemplatePreviewFilters(
  fixture: DashboardTemplateDemoFixture,
  payload: {
    filters?: Record<string, PreviewRuntimeFilter[]>;
    interactionFilters?: Record<string, PreviewRuntimeFilter[]>;
    componentIds?: string[];
  },
): DashboardTemplateDemoFixture {
  const filterMap = payload.filters || {};
  const interactionMap = payload.interactionFilters || {};
  const affectedIds = new Set(payload.componentIds || [
    ...Object.keys(filterMap),
    ...Object.keys(interactionMap),
  ]);
  const componentResults = { ...fixture.componentResults };
  for (const componentId of affectedIds) {
    const result = fixture.componentResults[componentId];
    const filters = [...(filterMap[componentId] || []), ...(interactionMap[componentId] || [])];
    if (!result || filters.length === 0) continue;
    componentResults[componentId] = filterPreviewResult(result, filters);
  }
  return { ...fixture, componentResults };
}

const forbiddenDemoKeys = new Set(['demoFixtureId', 'demoData', 'previewOnly']);

export function assertNoTemplateDemoLeak(value: unknown): true {
  const visit = (current: unknown, path: string) => {
    if (typeof current === 'string') {
      if (current.includes('template-preview-only') || current.includes('template-demo:')) {
        throw new Error(`Template demo leak at ${path}: ${current}`);
      }
      return;
    }
    if (Array.isArray(current)) {
      current.forEach((item, index) => visit(item, `${path}[${index}]`));
      return;
    }
    if (!current || typeof current !== 'object') return;
    for (const [key, child] of Object.entries(current as Record<string, unknown>)) {
      const childPath = path ? `${path}.${key}` : key;
      if (forbiddenDemoKeys.has(key)) throw new Error(`Template demo leak key: ${childPath}`);
      visit(child, childPath);
    }
  };
  visit(value, 'config');
  return true;
}
