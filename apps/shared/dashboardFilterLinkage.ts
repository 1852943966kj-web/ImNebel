import {
  normalizeDashboardFilterOptionSource,
  type DashboardFilterFieldOptionSource as SchemaDashboardFilterFieldOptionSource,
  type DashboardFilterOption as SchemaDashboardFilterOption,
  type DashboardFilterOptionSource as SchemaDashboardFilterOptionSource,
  type DashboardFilterStaticOptionSource as SchemaDashboardFilterStaticOptionSource,
} from '@sanqingqi/schemas';
import { buildInteractionLinkageRelations } from './dashboardInteractions';
import { normalizeDashboardDateRangeValue } from './dashboardFilterControlValue';
import {
  compactString,
  componentHasField,
  componentFieldSet,
  componentPageId,
  componentPrimaryId,
  componentTitle,
  isDashboardTargetComponent,
  sameComponent,
  summarizeLinkageRelations,
  type DashboardLinkageGraph,
  type DashboardLinkageRelation,
} from './dashboardLinkageTypes';

export type DashboardFilterTargetMapping = {
  componentId: string;
  field: string;
  sourceType?: 'analysis' | 'dataset';
  sourceId?: string;
  sourceTableName?: string;
  status?: 'ok' | 'missing';
};

export type DashboardFilterOption = SchemaDashboardFilterOption;
export type DashboardFilterFieldOptionSource = SchemaDashboardFilterFieldOptionSource;
export type DashboardFilterStaticOptionSource = SchemaDashboardFilterStaticOptionSource;
export type DashboardFilterOptionSource = SchemaDashboardFilterOptionSource;

export type DashboardSourceFieldLike = {
  code?: string | null;
  value?: string | null;
  field?: string | null;
  name?: string | null;
  sourceTable?: string | null;
  sourceTableName?: string | null;
  tableName?: string | null;
  [key: string]: unknown;
};

export type DashboardChartSourceScope = {
  kind: 'single' | 'multiple' | 'analysisInput' | 'unknown';
  sourceType?: 'analysis' | 'dataset';
  sourceId?: string;
  sourceTableName?: string;
  sourceTableNames: string[];
  inputNodeId?: string;
  outputFields?: string[];
  key: string;
  unresolvedFields?: string[];
};

export type DashboardChartSourceContext = {
  flowConfig?: unknown;
};

export type AutomaticClickLinkageCandidate = {
  componentId: string;
  title: string;
  sourceKey: string;
  targetField: string;
  status: 'ready' | 'skipped';
  reason?: string;
};

export type AutomaticClickLinkagePlan = {
  sourceField: string;
  sourceKey: string;
  targets: Array<{ componentId: string; targetField: string }>;
  candidates: AutomaticClickLinkageCandidate[];
};

export type DashboardFieldMappingValue = {
  field?: string | null;
  type?: string | null;
};

export type DashboardFieldMappingObject = {
  sourceComponentId?: string | null;
  targetComponentId?: string | null;
  sourceAnalysisTableId?: string | null;
  targetAnalysisTableId?: string | null;
  sourceInputNodeId?: string | null;
  targetInputNodeId?: string | null;
  sourceField?: string | DashboardFieldMappingValue | null;
  targetField?: string | DashboardFieldMappingValue | null;
  explicit?: boolean | null;
};

export type DashboardFieldMappingValidation = {
  valid: boolean;
  status?: 'compatible' | 'invalid';
  reason?: string;
  mapping?: {
    sourceComponentId: string;
    targetComponentId: string;
    sourceAnalysisTableId: string;
    targetAnalysisTableId: string;
    sourceInputNodeId: string;
    targetInputNodeId: string;
    sourceField: string;
    targetField: string;
    explicit: boolean;
  };
};

export type DashboardFilterConfigLike = {
  filterType?: 'dateRange' | 'select' | 'input' | 'checkbox';
  title?: string;
  defaultValue?: unknown;
  field?: string;
  datasetId?: string;
  analysisTableId?: string;
  sourceType?: 'analysis' | 'dataset';
  sourceId?: string;
  sourceTableName?: string;
  analysisStepId?: string;
  inputNodeId?: string;
  options?: Array<{ label?: unknown; value?: unknown } | null | undefined>;
  optionSource?: DashboardFilterOptionSource;
  contextKey?: string;
  fieldMapping?: Record<string, string>;
  linkageTargets?: string[];
  targetMappings?: DashboardFilterTargetMapping[];
};

export type DashboardComponentLike = {
  id?: string;
  componentCode?: string;
  componentType?: string;
  innerType?: string;
  label?: string;
  pageId?: string;
  filterConfig?: DashboardFilterConfigLike;
  viewConfig?: {
    analysisTableId?: string | null;
    datasetId?: string | null;
    sourceTableName?: string | null;
  };
};

export type DashboardFilterCondition = {
  field: string;
  operator: string;
  value: unknown;
};

export type ResolvedFilterTarget = {
  component: DashboardComponentLike;
  componentId: string;
  mapping?: DashboardFilterTargetMapping;
};

export function dashboardFilterValueKey(component: DashboardComponentLike): string {
  return compactString(component.filterConfig?.contextKey) || componentPrimaryId(component);
}

function componentKeys(component: DashboardComponentLike): string[] {
  return [component.id, component.componentCode].map(compactString).filter(Boolean);
}

function isTargetComponent(component: DashboardComponentLike): boolean {
  return isDashboardTargetComponent(component);
}

function isFilterComponent(component: DashboardComponentLike): boolean {
  const type = compactString(component.innerType || component.componentType);
  return type === 'filter';
}

function isOnPage(component: DashboardComponentLike, currentPageId?: string): boolean {
  if (!currentPageId) return true;
  return componentPageId(component) === currentPageId;
}

function targetSource(component: DashboardComponentLike): Pick<DashboardFilterTargetMapping, 'sourceType' | 'sourceId' | 'sourceTableName'> {
  const viewConfig = component.viewConfig || {};
  const analysisTableId = compactString(viewConfig.analysisTableId);
  const sourceTableName = compactString(viewConfig.sourceTableName);
  const sourceTable = sourceTableName ? { sourceTableName } : {};
  if (analysisTableId) return { sourceType: 'analysis', sourceId: analysisTableId, ...sourceTable };
  const datasetId = compactString(viewConfig.datasetId);
  if (datasetId) return { sourceType: 'dataset', sourceId: datasetId, ...sourceTable };
  return {};
}

function fieldCode(field: DashboardSourceFieldLike): string {
  return compactString(field.code) || compactString(field.value) || compactString(field.field) || compactString(field.name);
}

function fieldSourceTable(field: DashboardSourceFieldLike): string {
  return compactString(field.sourceTableName) || compactString(field.sourceTable) || compactString(field.tableName);
}

function sourceScopeKey(source: Pick<DashboardFilterTargetMapping, 'sourceType' | 'sourceId'>, sourceTableName: string): string {
  return source.sourceType && source.sourceId && sourceTableName
    ? `${source.sourceType}:${source.sourceId}:table:${sourceTableName}`
    : '';
}

function analysisInputScopeKey(source: Pick<DashboardFilterTargetMapping, 'sourceType' | 'sourceId'>, inputNodeId: string): string {
  return source.sourceType === 'analysis' && source.sourceId && inputNodeId
    ? `analysis:${source.sourceId}:input:${inputNodeId}`
    : '';
}

function sourceScopeBase(component: DashboardComponentLike): Pick<DashboardFilterTargetMapping, 'sourceType' | 'sourceId' | 'sourceTableName'> {
  return targetSource(component);
}

function parseFlowConfig(flowConfig: unknown): any {
  if (Array.isArray(flowConfig)) return { nodes: flowConfig };
  if (flowConfig && typeof flowConfig === 'object') return flowConfig;
  if (typeof flowConfig === 'string') {
    try {
      return JSON.parse(flowConfig);
    } catch {
      return null;
    }
  }
  return null;
}

function flowNodes(flowConfig: unknown): any[] {
  const parsed = parseFlowConfig(flowConfig);
  return Array.isArray(parsed?.nodes) ? parsed.nodes : [];
}

function nodeType(node: any): string {
  return compactString(node?.nodeType) || compactString(node?.stepType) || compactString(node?.type);
}

function nodeConfig(node: any): Record<string, unknown> {
  return node?.config && typeof node.config === 'object' && !Array.isArray(node.config) ? node.config : {};
}

function flowNodeMaps(flowConfig: unknown): { byNodeId: Map<string, any>; byOutputId: Map<string, any> } {
  const byNodeId = new Map<string, any>();
  const byOutputId = new Map<string, any>();
  for (const node of flowNodes(flowConfig)) {
    const nodeId = compactString(node?.nodeId) || compactString(node?.stepId) || compactString(node?.id);
    const cfg = nodeConfig(node);
    const outputNodeId = compactString(node?.outputNodeId) || compactString((cfg as any).outputNodeId) || nodeId;
    if (nodeId) byNodeId.set(nodeId, node);
    if (outputNodeId) byOutputId.set(outputNodeId, node);
  }
  return { byNodeId, byOutputId };
}

function flowNodeForInput(flowConfig: unknown, inputNodeId: string): any | undefined {
  const maps = flowNodeMaps(flowConfig);
  const id = compactString(inputNodeId);
  return id ? maps.byOutputId.get(id) || maps.byNodeId.get(id) : undefined;
}

function flowFieldName(value: unknown): string {
  if (typeof value === 'string') return compactString(value);
  if (!value || typeof value !== 'object' || Array.isArray(value)) return '';
  const source = value as Record<string, unknown>;
  return compactString(source.alias)
    || compactString(source.name)
    || compactString(source.outputName)
    || compactString(source.field)
    || compactString(source.code);
}

function flowFieldList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map(flowFieldName).filter(Boolean))];
}

function appendFlowFields(fields: string[], additions: string[]): string[] {
  return [...new Set([...fields, ...additions.filter(Boolean)])];
}

function flowSelectedAliases(items: unknown, aliases?: unknown): string[] {
  const aliasMap = aliases && typeof aliases === 'object' && !Array.isArray(aliases) ? aliases as Record<string, unknown> : {};
  if (!Array.isArray(items)) return [];
  return items.map((item) => {
    if (typeof item === 'string') return compactString(aliasMap[item]) || item;
    return flowFieldName(item);
  }).filter(Boolean);
}

function groupFlowOutputFields(config: Record<string, unknown>): string[] {
  return appendFlowFields(
    flowFieldList(config.groupFields),
    flowFieldList(config.aggregations),
  );
}

function sourceFlowFields(node: any): string[] {
  const cfg = nodeConfig(node);
  return appendFlowFields(
    appendFlowFields(flowFieldList(cfg.outputFields), flowFieldList(cfg.fields)),
    appendFlowFields(flowFieldList(cfg.visibleFields), appendFlowFields(flowFieldList(cfg.tableFields), flowFieldList(cfg.columns))),
  );
}

function projectFlowFieldsForInput(flowConfig: unknown, inputNodeId: string): string[] {
  const maps = flowNodeMaps(flowConfig);
  const memo = new Map<string, string[]>();
  const visiting = new Set<string>();
  const outputForInput = (id: string): string[] => {
    const key = compactString(id);
    if (!key) return [];
    const node = maps.byOutputId.get(key) || maps.byNodeId.get(key);
    return node ? outputForNode(node) : [];
  };
  const outputForNode = (node: any): string[] => {
    const cfg = nodeConfig(node);
    const id = compactString(node?.nodeId) || compactString(node?.stepId) || compactString(node?.id) || compactString(node?.outputNodeId);
    if (id && memo.has(id)) return memo.get(id)!;
    if (id && visiting.has(id)) return [];
    if (id) visiting.add(id);

    const inputFields = outputForInput(compactString(node?.inputNodeId) || compactString((cfg as any).inputNodeId));
    let outputFields = inputFields;
    const type = nodeType(node);
    if (type === 'source') {
      const direct = sourceFlowFields(node);
      outputFields = direct.length ? direct : [];
    } else if (type === 'computedField') {
      outputFields = appendFlowFields(inputFields, [
        compactString((cfg as any).fieldName)
        || compactString((cfg as any).name)
        || compactString((cfg as any).outputName),
      ]);
    } else if (type === 'fieldSetting') {
      const visible = flowFieldList((cfg as any).visibleFields);
      outputFields = visible.length ? visible : inputFields;
    } else if (type === 'dataMerge') {
      const relations = Array.isArray((cfg as any).relations) ? (cfg as any).relations : [cfg];
      let mergedFields = inputFields;
      for (const relation of relations) {
        const rel = relation && typeof relation === 'object' && !Array.isArray(relation) ? relation as Record<string, unknown> : {};
        const aliases = flowSelectedAliases(Array.isArray(rel.selectedFields) ? rel.selectedFields : rel.fields, rel.fieldAliases);
        const rightFields = outputForInput(compactString(rel.rightInputNodeId));
        if (String(rel.mergeMode || (cfg as any).mergeMode || '').toLowerCase() === 'updown' && aliases.length) {
          mergedFields = aliases;
        } else {
          mergedFields = appendFlowFields(mergedFields, aliases.length ? aliases : rightFields);
        }
      }
      outputFields = mergedFields;
    } else if (type === 'groupBy') {
      const grouped = groupFlowOutputFields(cfg);
      outputFields = grouped.length ? grouped : inputFields;
    } else if (type === 'chart') {
      outputFields = inputFields;
    }

    if (id) {
      visiting.delete(id);
      memo.set(id, outputFields);
    }
    return outputFields;
  };
  return outputForInput(inputNodeId);
}

function resolveFlowAnalysisInputScope(
  source: Pick<DashboardFilterTargetMapping, 'sourceType' | 'sourceId'>,
  flowConfig: unknown,
  inputNodeId: string,
): DashboardChartSourceScope | null {
  const normalizedInputNodeId = compactString(inputNodeId);
  if (source.sourceType !== 'analysis' || !source.sourceId || !normalizedInputNodeId) return null;

  const maps = flowNodeMaps(flowConfig);
  const start = maps.byOutputId.get(normalizedInputNodeId) || maps.byNodeId.get(normalizedInputNodeId);
  if (!start) {
    return {
      kind: 'analysisInput',
      sourceType: source.sourceType,
      sourceId: source.sourceId,
      inputNodeId: normalizedInputNodeId,
      sourceTableNames: [],
      key: analysisInputScopeKey(source, normalizedInputNodeId),
    };
  }

  const sourceTables = new Set<string>();
  let requiresAnalysisInputScope = false;
  const seen = new Set<string>();
  const visitInput = (id: string) => {
    const inputId = compactString(id);
    if (!inputId) return;
    const node = maps.byOutputId.get(inputId) || maps.byNodeId.get(inputId);
    if (node) visitNode(node);
  };
  const visitNode = (node: any) => {
    const id = compactString(node?.nodeId) || compactString(node?.stepId) || compactString(node?.id) || compactString(node?.outputNodeId);
    if (id && seen.has(id)) return;
    if (id) seen.add(id);
    const cfg = nodeConfig(node);
    const type = nodeType(node);
    if (type === 'source') {
      const table = compactString((cfg as any).tableName) || compactString((node as any).tableName);
      if (table) sourceTables.add(table);
      return;
    }
    if (['dataMerge', 'groupBy', 'timeCompare'].includes(type)) {
      requiresAnalysisInputScope = true;
    } else if (!['computedField', 'fieldSetting', 'filter', 'chart'].includes(type)) {
      requiresAnalysisInputScope = true;
    }
    visitInput(compactString(node?.inputNodeId) || compactString((cfg as any).inputNodeId));
    if (type === 'dataMerge') {
      const relations = Array.isArray((cfg as any).relations) ? (cfg as any).relations : [cfg];
      for (const relation of relations) {
        const rel = relation && typeof relation === 'object' && !Array.isArray(relation) ? relation as Record<string, unknown> : {};
        visitInput(compactString(rel.rightInputNodeId));
      }
    }
  };

  visitNode(start);
  if (!requiresAnalysisInputScope && sourceTables.size === 1) {
    const sourceTableName = [...sourceTables][0];
    return {
      kind: 'single',
      sourceType: source.sourceType,
      sourceId: source.sourceId,
      sourceTableName,
      sourceTableNames: [sourceTableName],
      key: sourceScopeKey(source, sourceTableName),
    };
  }

  const outputFields = projectFlowFieldsForInput(flowConfig, normalizedInputNodeId);
  return {
    kind: 'analysisInput',
    sourceType: source.sourceType,
    sourceId: source.sourceId,
    inputNodeId: normalizedInputNodeId,
    sourceTableNames: [],
    ...(outputFields.length > 0 ? { outputFields } : {}),
    key: analysisInputScopeKey(source, normalizedInputNodeId),
  };
}

function viewConfigInputNodeId(component: DashboardComponentLike): string {
  const vc = component.viewConfig || {};
  return compactString((vc as any).inputNodeId) || compactString((vc as any).chartInputNodeId);
}

function viewConfigAnalysisStepId(component: DashboardComponentLike): string {
  return compactString((component.viewConfig as any)?.analysisStepId);
}

function resolvedComponentInputNodeId(component: DashboardComponentLike, flowConfig: unknown): string {
  const explicitInputNodeId = viewConfigInputNodeId(component);
  if (explicitInputNodeId) return explicitInputNodeId;
  const analysisStepId = viewConfigAnalysisStepId(component);
  if (!analysisStepId) return '';
  const chartNode = flowNodes(flowConfig).find((node) => {
    if (compactString(node?.nodeType) !== 'chart') return false;
    const config = node?.config || {};
    return [node?.nodeId, node?.id, node?.stepId, node?.outputNodeId, config?.stepId, config?.chartId]
      .map(compactString)
      .includes(analysisStepId);
  });
  return compactString(chartNode?.inputNodeId) || compactString(chartNode?.config?.inputNodeId);
}

function resolveFlowSourceTableName(flowConfig: unknown, inputNodeId?: string): string {
  const nodes = flowNodes(flowConfig);
  if (nodes.length === 0) return '';
  const byNodeId = new Map<string, any>();
  const byOutputId = new Map<string, any>();
  for (const node of nodes) {
    const nodeId = compactString(node?.nodeId);
    const outputNodeId = compactString(node?.outputNodeId);
    if (nodeId) byNodeId.set(nodeId, node);
    if (outputNodeId) byOutputId.set(outputNodeId, node);
  }

  let currentId = compactString(inputNodeId);
  if (!currentId) return '';

  const seen = new Set<string>();
  while (currentId && !seen.has(currentId)) {
    seen.add(currentId);
    const node = byNodeId.get(currentId) || byOutputId.get(currentId);
    if (!node) break;
    const cfg = node.config || {};
    if (compactString(node.nodeType) === 'source') return compactString(cfg.tableName);
    currentId = compactString(cfg.leftInputNodeId) || compactString(node.inputNodeId);
  }
  return '';
}

export function resolveChartSourceScope(
  component: DashboardComponentLike,
  sourceFields: DashboardSourceFieldLike[] = [],
  context: DashboardChartSourceContext = {},
): DashboardChartSourceScope {
  const source = sourceScopeBase(component);
  const flowInputNodeId = resolvedComponentInputNodeId(component, context.flowConfig);
  const analysisInputScope = resolveFlowAnalysisInputScope(source, context.flowConfig, flowInputNodeId);
  if (analysisInputScope) return analysisInputScope;

  const explicitTable = compactString(source.sourceTableName);
  if (explicitTable) {
    return {
      kind: 'single',
      sourceType: source.sourceType,
      sourceId: source.sourceId,
      sourceTableName: explicitTable,
      sourceTableNames: [explicitTable],
      key: sourceScopeKey(source, explicitTable),
    };
  }

  const flowTable = resolveFlowSourceTableName(context.flowConfig, flowInputNodeId);
  if (flowTable) {
    return {
      kind: 'single',
      sourceType: source.sourceType,
      sourceId: source.sourceId,
      sourceTableName: flowTable,
      sourceTableNames: [flowTable],
      key: sourceScopeKey(source, flowTable),
    };
  }

  const fieldsByCode = new Map<string, DashboardSourceFieldLike>();
  for (const field of sourceFields) {
    const code = fieldCode(field);
    if (code && !fieldsByCode.has(code)) fieldsByCode.set(code, field);
  }

  const usedFields = [...componentFieldSet(component)];
  const sourceTables = new Set<string>();
  const unresolvedFields: string[] = [];
  for (const usedField of usedFields) {
    const field = fieldsByCode.get(usedField);
    if (!field) {
      unresolvedFields.push(usedField);
      continue;
    }
    const table = fieldSourceTable(field);
    if (table) sourceTables.add(table);
    else unresolvedFields.push(usedField);
  }

  const sourceTableNames = [...sourceTables].sort();
  if (sourceTableNames.length === 1) {
    const sourceTableName = sourceTableNames[0];
    return {
      kind: 'single',
      sourceType: source.sourceType,
      sourceId: source.sourceId,
      sourceTableName,
      sourceTableNames,
      key: sourceScopeKey(source, sourceTableName),
      ...(unresolvedFields.length > 0 ? { unresolvedFields } : {}),
    };
  }
  if (sourceTableNames.length > 1) {
    return {
      kind: 'multiple',
      sourceType: source.sourceType,
      sourceId: source.sourceId,
      sourceTableNames,
      key: '',
      ...(unresolvedFields.length > 0 ? { unresolvedFields } : {}),
    };
  }

  return {
    kind: 'unknown',
    sourceType: source.sourceType,
    sourceId: source.sourceId,
    sourceTableNames: [],
    key: '',
    ...(unresolvedFields.length > 0 ? { unresolvedFields } : {}),
  };
}

export function chartSourceKey(
  component: DashboardComponentLike,
  sourceFields: DashboardSourceFieldLike[] = [],
  context: DashboardChartSourceContext = {},
): string {
  return resolveChartSourceScope(component, sourceFields, context).key;
}

export function filterFieldsForChartSource<T extends DashboardSourceFieldLike>(
  component: DashboardComponentLike,
  sourceFields: T[] = [],
  context: DashboardChartSourceContext = {},
): T[] {
  const scope = resolveChartSourceScope(component, sourceFields, context);
  if (scope.kind === 'analysisInput') {
    const allowed = new Set((scope.outputFields || []).map(compactString).filter(Boolean));
    return allowed.size > 0 ? sourceFields.filter((field) => allowed.has(fieldCode(field))) : sourceFields;
  }
  if (scope.kind === 'single' && scope.sourceTableName) {
    return sourceFields.filter((field) => fieldSourceTable(field) === scope.sourceTableName);
  }
  if (scope.kind === 'multiple') {
    const allowed = new Set(scope.sourceTableNames);
    return sourceFields.filter((field) => allowed.has(fieldSourceTable(field)));
  }
  const hasSourceTableMetadata = sourceFields.some((field) => Boolean(fieldSourceTable(field)));
  return scope.sourceType === 'dataset' && !hasSourceTableMetadata ? sourceFields : [];
}

function automaticClickSourceKey(
  component: DashboardComponentLike,
  sourceFields: DashboardSourceFieldLike[],
  context: DashboardChartSourceContext,
): string {
  const sourceKey = chartSourceKey(component, sourceFields, context);
  const inputNodeId = resolvedComponentInputNodeId(component, context.flowConfig);
  return sourceKey && inputNodeId ? `${sourceKey}:input:${inputNodeId}` : sourceKey;
}

function automaticSourcesCompatible(
  source: DashboardComponentLike,
  target: DashboardComponentLike,
  sourceFields: DashboardSourceFieldLike[],
  context: DashboardChartSourceContext,
): boolean {
  const sourceKey = automaticClickSourceKey(source, sourceFields, context);
  const targetKey = automaticClickSourceKey(target, sourceFields, context);
  return Boolean(sourceKey && sourceKey === targetKey);
}

function isCrossAnalysisLinkage(source: DashboardComponentLike, target: DashboardComponentLike): boolean {
  const sourceAnalysisId = compactString(source.viewConfig?.analysisTableId);
  const targetAnalysisId = compactString(target.viewConfig?.analysisTableId);
  return Boolean(sourceAnalysisId && targetAnalysisId && sourceAnalysisId !== targetAnalysisId);
}

function fieldTypeFamily(value: unknown): string {
  const type = compactString(value).toLowerCase();
  if (!type) return '';
  if (['string', 'varchar', 'char', 'text', 'uuid'].some((token) => type.includes(token))) return 'string';
  if (['number', 'numeric', 'decimal', 'double', 'float', 'real', 'int', 'long', 'short'].some((token) => type.includes(token))) return 'number';
  if (['date', 'time', 'timestamp'].some((token) => type.includes(token))) return 'date';
  if (['bool', 'boolean'].some((token) => type.includes(token))) return 'boolean';
  return type;
}

function fieldMappingValue(value: string | DashboardFieldMappingValue | null | undefined): DashboardFieldMappingValue {
  if (typeof value === 'string') return { field: value };
  return value || {};
}

function validateDashboardFieldPairMapping(
  source: DashboardFieldMappingValue | undefined,
  target: DashboardFieldMappingValue | undefined,
): DashboardFieldMappingValidation {
  if (!compactString(source?.field)) return { valid: false, reason: '来源字段未配置' };
  if (!compactString(target?.field)) return { valid: false, reason: '目标字段未配置' };
  const sourceType = compactString(source?.type).toLowerCase();
  const targetType = compactString(target?.type).toLowerCase();
  if (!sourceType || !targetType || fieldTypeFamily(sourceType) === fieldTypeFamily(targetType)) return { valid: true };
  return { valid: false, reason: `字段类型不兼容：${sourceType} → ${targetType}` };
}

export function validateDashboardFieldMapping(
  source: DashboardFieldMappingValue | DashboardFieldMappingObject | undefined,
  target?: DashboardFieldMappingValue,
): DashboardFieldMappingValidation {
  if (target !== undefined || !source || !('sourceField' in source || 'targetField' in source || 'sourceComponentId' in source)) {
    return validateDashboardFieldPairMapping(source as DashboardFieldMappingValue | undefined, target);
  }

  const mapping = source as DashboardFieldMappingObject;
  const sourceField = fieldMappingValue(mapping.sourceField);
  const targetField = fieldMappingValue(mapping.targetField);
  const sourceComponentId = compactString(mapping.sourceComponentId);
  const targetComponentId = compactString(mapping.targetComponentId);
  if (!sourceComponentId) return { valid: false, status: 'invalid', reason: '来源组件未配置' };
  if (!targetComponentId) return { valid: false, status: 'invalid', reason: '目标组件未配置' };

  const sourceAnalysisTableId = compactString(mapping.sourceAnalysisTableId);
  const targetAnalysisTableId = compactString(mapping.targetAnalysisTableId);
  const sourceInputNodeId = compactString(mapping.sourceInputNodeId);
  const targetInputNodeId = compactString(mapping.targetInputNodeId);
  const explicit = mapping.explicit === true;
  if (sourceAnalysisTableId && targetAnalysisTableId && sourceAnalysisTableId !== targetAnalysisTableId && !explicit) {
    return { valid: false, status: 'invalid', reason: '跨分析表联动必须显式配置字段映射' };
  }

  const pairValidation = validateDashboardFieldPairMapping(sourceField, targetField);
  if (!pairValidation.valid) {
    return { valid: false, status: 'invalid', reason: pairValidation.reason };
  }

  return {
    valid: true,
    status: 'compatible',
    mapping: {
      sourceComponentId,
      targetComponentId,
      sourceAnalysisTableId,
      targetAnalysisTableId,
      sourceInputNodeId,
      targetInputNodeId,
      sourceField: compactString(sourceField.field),
      targetField: compactString(targetField.field),
      explicit,
    },
  };
}

export function buildAutomaticClickLinkagePlan(
  source: DashboardComponentLike,
  components: DashboardComponentLike[] = [],
  sourceFieldValue = '',
  sourceFields: DashboardSourceFieldLike[] = [],
  context: DashboardChartSourceContext = {},
): AutomaticClickLinkagePlan {
  const sourceField = compactString(sourceFieldValue);
  const sourceKey = automaticClickSourceKey(source, sourceFields, context);
  const sourceInputNodeId = resolvedComponentInputNodeId(source, context.flowConfig);
  const sourceId = componentPrimaryId(source);
  const pageId = componentPageId(source);
  const candidates = components
    .filter((component) => componentPrimaryId(component) !== sourceId)
    .filter((component) => isTargetComponent(component) && componentPageId(component) === pageId)
    .map((component): AutomaticClickLinkageCandidate => {
      const componentId = componentPrimaryId(component);
      const targetSourceKey = automaticClickSourceKey(component, sourceFields, context);
      let reason = '';
      if (!sourceField) reason = '来源字段未配置';
      else if (!sourceKey) reason = '无法识别来源数据表';
      else if (!targetSourceKey) reason = '无法识别目标数据表';
      else if (isCrossAnalysisLinkage(source, component)) reason = '跨分析表需要显式映射';
      else if (!automaticSourcesCompatible(source, component, sourceFields, context)) reason = '不同数据源';
      const targetFields = reason ? [] : filterFieldsForChartSource(component, sourceFields, context);
      const sharesFlowInput = Boolean(sourceInputNodeId && sourceInputNodeId === resolvedComponentInputNodeId(component, context.flowConfig));
      const hasTargetField = sharesFlowInput || targetFields.some((field) => fieldCode(field) === sourceField);
      if (!reason && !hasTargetField) reason = '目标数据源缺少同名字段';
      return {
        componentId,
        title: componentTitle(component),
        sourceKey: targetSourceKey,
        targetField: reason ? '' : sourceField,
        status: reason ? 'skipped' : 'ready',
        ...(reason ? { reason } : {}),
      };
    });
  return {
    sourceField,
    sourceKey,
    targets: candidates
      .filter((candidate) => candidate.status === 'ready')
      .map((candidate) => ({ componentId: candidate.componentId, targetField: candidate.targetField })),
    candidates,
  };
}

function findComponentById(components: DashboardComponentLike[], id: string): DashboardComponentLike | undefined {
  return components.find((component) => sameComponent(component, id));
}

export function hasCanonicalFilterTargetMappings(config: DashboardFilterConfigLike): boolean {
  return Object.prototype.hasOwnProperty.call(config, 'targetMappings');
}

function configuredTargetIds(config: DashboardFilterConfigLike): string[] {
  const ids = new Set<string>();
  if (hasCanonicalFilterTargetMappings(config)) {
    if (!Array.isArray(config.targetMappings)) return [];
    config.targetMappings
      .map((mapping) => compactString(mapping.componentId))
      .filter(Boolean)
      .forEach((id) => ids.add(id));
    return [...ids];
  }
  if (Array.isArray(config.linkageTargets)) {
    config.linkageTargets.map(compactString).filter(Boolean).forEach((id) => ids.add(id));
  }
  return [...ids];
}

function targetComponentsForConfig(
  config: DashboardFilterConfigLike,
  components: DashboardComponentLike[],
  currentPageId?: string,
): DashboardComponentLike[] {
  const charts = components.filter((component) => isTargetComponent(component) && isOnPage(component, currentPageId));
  const targetIds = configuredTargetIds(config);
  if (hasCanonicalFilterTargetMappings(config) && targetIds.length === 0) return [];
  if (targetIds.length === 0) return charts;
  return charts.filter((chart) => componentKeys(chart).some((key) => targetIds.includes(key)));
}

function fieldFromLegacyMapping(
  config: DashboardFilterConfigLike,
  target: DashboardComponentLike,
): string {
  const legacy = config.fieldMapping || {};
  for (const key of componentKeys(target)) {
    const mapped = compactString(legacy[key]);
    if (mapped) return mapped;
  }
  return compactString(config.field);
}

function findMappingForTarget(
  mappings: DashboardFilterTargetMapping[] | undefined,
  target: DashboardComponentLike,
): DashboardFilterTargetMapping | undefined {
  if (!Array.isArray(mappings)) return undefined;
  return mappings.find((mapping) => componentKeys(target).includes(compactString(mapping.componentId)));
}

function normalizeDateValue(value: unknown): unknown {
  if (value && typeof value === 'object' && 'format' in value && typeof (value as any).format === 'function') {
    return (value as any).format('YYYY-MM-DD');
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  if (typeof value === 'string') {
    const text = value.trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10);
    return text;
  }
  return value;
}

function isValidNormalizedDateValue(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day;
}

function normalizeFilterValue(value: unknown, config: DashboardFilterConfigLike): unknown {
  if (config.filterType === 'dateRange') {
    const range = normalizeDashboardDateRangeValue(value);
    if (!range) return undefined;
    const normalizedRange = range.map(normalizeDateValue);
    return normalizedRange.every(isValidNormalizedDateValue) ? normalizedRange : undefined;
  }
  const normalized = Array.isArray(value) ? value.map(normalizeDateValue) : normalizeDateValue(value);
  if (config.filterType === 'checkbox') return Array.isArray(normalized) ? normalized : [normalized];
  return normalized;
}

function hasFilterValue(value: unknown): boolean {
  if (value === undefined) return false;
  if (value === null) return true;
  if (typeof value === 'string') return value.trim() !== '';
  if (Array.isArray(value)) return value.some(hasFilterValue);
  return true;
}

function operatorForFilter(config: DashboardFilterConfigLike): string {
  if (config.filterType === 'dateRange') return 'between';
  if (config.filterType === 'input') return 'contains';
  if (config.filterType === 'checkbox') return 'in';
  return 'eq';
}

export function normalizeFilterOptionSource(
  config: DashboardFilterConfigLike = {},
): DashboardFilterOptionSource {
  return normalizeDashboardFilterOptionSource(config as Record<string, unknown>);
}

function resolveMappedField(config: DashboardFilterConfigLike, target: DashboardComponentLike): string {
  if (hasCanonicalFilterTargetMappings(config)) {
    const mapping = findMappingForTarget(config.targetMappings, target);
    return mapping?.status === 'missing' ? '' : compactString(mapping?.field);
  }
  return fieldFromLegacyMapping(config, target);
}

export function normalizeFilterConfig(
  config: DashboardFilterConfigLike = {},
  components: DashboardComponentLike[] = [],
  currentPageId?: string,
): DashboardFilterConfigLike {
  const hasCanonicalMappings = hasCanonicalFilterTargetMappings(config);
  const targets = targetComponentsForConfig(config, components, currentPageId);
  const targetIds = configuredTargetIds(config);
  const existingMappings = Array.isArray(config.targetMappings) ? config.targetMappings : [];
  const nextMappings: DashboardFilterTargetMapping[] = [];
  const usedIds = new Set<string>();

  for (const target of targets) {
    const componentId = componentPrimaryId(target);
    if (!componentId || usedIds.has(componentId)) continue;
    usedIds.add(componentId);
    const oldMapping = findMappingForTarget(existingMappings, target);
    const source = targetSource(target);
    const sourceTableName = compactString(source.sourceTableName) || compactString(oldMapping?.sourceTableName);
    nextMappings.push({
      componentId,
      field: hasCanonicalMappings
        ? compactString(oldMapping?.field)
        : compactString(oldMapping?.field) || fieldFromLegacyMapping(config, target),
      ...source,
      ...(sourceTableName ? { sourceTableName } : {}),
      status: 'ok',
    });
  }

  const missingIds = [
    ...existingMappings.map((mapping) => compactString(mapping.componentId)).filter(Boolean),
    ...targetIds,
  ];
  for (const missingId of missingIds) {
    if (usedIds.has(missingId)) continue;
    const stillExists = findComponentById(components, missingId);
    if (stillExists && isTargetComponent(stillExists)) continue;
    usedIds.add(missingId);
    const oldMapping = existingMappings.find((mapping) => compactString(mapping.componentId) === missingId);
    nextMappings.push({
      componentId: missingId,
      field: hasCanonicalMappings
        ? compactString(oldMapping?.field)
        : compactString(oldMapping?.field) || compactString(config.fieldMapping?.[missingId]),
      status: 'missing',
    });
  }

  return {
    ...config,
    optionSource: normalizeFilterOptionSource(config),
    targetMappings: nextMappings,
  };
}

export function resolveFilterTargets(
  filterComponent: DashboardComponentLike,
  components: DashboardComponentLike[] = [],
  currentPageId?: string,
): ResolvedFilterTarget[] {
  const config = filterComponent.filterConfig || {};
  return targetComponentsForConfig(config, components, currentPageId)
    .map((component) => ({
      component,
      componentId: componentPrimaryId(component),
      mapping: findMappingForTarget(config.targetMappings, component),
    }))
    .filter((item) => item.componentId);
}

export function buildDashboardFilterPayload(
  filterComponents: DashboardComponentLike[] = [],
  chartComponents: DashboardComponentLike[] = [],
  filterValues: Record<string, unknown> = {},
  currentPageId?: string,
): Record<string, DashboardFilterCondition[]> {
  const filters: Record<string, DashboardFilterCondition[]> = {};
  const availableCharts = chartComponents.filter((component) => isTargetComponent(component));

  for (const filter of filterComponents.filter(isFilterComponent).filter((component) => isOnPage(component, currentPageId))) {
    const config = filter.filterConfig || {};
    const rawValue = filterValues[dashboardFilterValueKey(filter)];
    const value = normalizeFilterValue(rawValue, config);
    if (!hasFilterValue(value)) continue;
    const operator = operatorForFilter(config);

    for (const target of resolveFilterTargets(filter, availableCharts, currentPageId)) {
      const field = resolveMappedField(config, target.component);
      if (!field) continue;
      if (!filters[target.componentId]) filters[target.componentId] = [];
      filters[target.componentId].push({ field, operator, value });
    }
  }

  return filters;
}

export function buildFiltersForChart(
  filterComponents: DashboardComponentLike[] = [],
  chartComponents: DashboardComponentLike[] = [],
  filterValues: Record<string, unknown> = {},
  chartId: string,
  currentPageId?: string,
): DashboardFilterCondition[] {
  const payload = buildDashboardFilterPayload(filterComponents, chartComponents, filterValues, currentPageId);
  return payload[chartId] || [];
}

function relationTargetIds(config: DashboardFilterConfigLike, components: DashboardComponentLike[], currentPageId?: string): string[] {
  const ids = new Set<string>();
  for (const id of configuredTargetIds(config)) ids.add(id);
  if (Array.isArray(config.targetMappings)) {
    for (const mapping of config.targetMappings) {
      const id = compactString(mapping.componentId);
      if (id) ids.add(id);
    }
  }
  if (ids.size === 0) {
    for (const component of targetComponentsForConfig(config, components, currentPageId)) {
      const id = componentPrimaryId(component);
      if (id) ids.add(id);
    }
  }
  return [...ids];
}

function filterLinkageRelations(
  components: DashboardComponentLike[] = [],
  currentPageId?: string,
): DashboardLinkageRelation[] {
  const relations: DashboardLinkageRelation[] = [];
  const filters = components.filter((component) => isFilterComponent(component) && isOnPage(component, currentPageId));
  for (const source of filters) {
    const sourceId = componentPrimaryId(source);
    if (!sourceId) continue;
    const config = source.filterConfig || {};
    for (const targetId of relationTargetIds(config, components, currentPageId || componentPageId(source))) {
      const target = findComponentById(components, targetId);
      const resolvedTargetId = target ? componentPrimaryId(target) : targetId;
      const mapping = config.targetMappings?.find((item) => compactString(item.componentId) === targetId);
      const targetField = target ? resolveMappedField(config, target) : compactString(mapping?.field);
      let reason = '';
      if (!target) reason = '目标组件不存在';
      else if (!isOnPage(target, currentPageId || componentPageId(source))) reason = '目标组件不在当前页';
      else if (!isTargetComponent(target)) reason = '目标类型不支持';
      else if (!targetField) reason = '目标字段未配置';
      else if (!componentHasField(target, targetField)) reason = '目标字段不存在';
      const targetViewConfig = target?.viewConfig || {};
      const targetAnalysisTableId = compactString(targetViewConfig.analysisTableId)
        || (mapping?.sourceType === 'analysis' ? compactString(mapping.sourceId) : '');

      relations.push({
        id: 'filter:' + sourceId + ':' + resolvedTargetId,
        kind: 'filter',
        action: 'filter',
        sourceComponentId: sourceId,
        sourceTitle: componentTitle(source),
        sourceField: compactString(config.field),
        targetComponentId: resolvedTargetId,
        targetTitle: componentTitle(target, targetId || '缺失组件'),
        targetField,
        pageId: componentPageId(source),
        status: reason ? 'missing' : 'ok',
        reason: reason || undefined,
        sourceAnalysisTableId: '',
        targetAnalysisTableId,
        targetInputNodeId: compactString((targetViewConfig as any).inputNodeId) || compactString((targetViewConfig as any).chartInputNodeId),
        compatibilityStatus: reason ? 'invalid' : 'compatible',
        invalidReason: reason || undefined,
        explicitMapping: Boolean(mapping?.field),
      });
    }
  }
  return relations;
}

export function buildDashboardLinkageGraph(
  components: DashboardComponentLike[] = [],
  currentPageId?: string,
): DashboardLinkageGraph {
  const relations = [
    ...filterLinkageRelations(components, currentPageId),
    ...buildInteractionLinkageRelations(components as any, currentPageId),
  ];
  return {
    relations,
    summary: summarizeLinkageRelations(relations),
  };
}
