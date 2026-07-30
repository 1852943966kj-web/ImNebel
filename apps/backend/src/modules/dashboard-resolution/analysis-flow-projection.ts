import { stableFingerprint } from '@sanqingqi/schemas';

export type AnalysisSourceProjection = { inputNodeId: string; upstreamNodeIds: string[]; nodeFingerprints: Record<string, string>; outputFields: string[]; outputFieldsComplete: boolean; datasetIds: string[]; frozenFlowSnapshot: unknown };
export type AnalysisInputProjection = AnalysisSourceProjection & { chartStep: Record<string, unknown> };

type NormalizedFlowNode = {
  id: string;
  type: string;
  inputNodeId: string;
  outputNodeId: string;
  config: Record<string, unknown>;
  raw: Record<string, unknown>;
};

function parseFlowConfig(flowConfig: unknown): unknown {
  if (typeof flowConfig !== 'string') return flowConfig;
  try {
    return JSON.parse(flowConfig);
  } catch {
    return [];
  }
}

function objectValue(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function stringValue(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function fieldName(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (!value || typeof value !== 'object') return '';
  const source = value as Record<string, unknown>;
  return stringValue(source.alias) || stringValue(source.name) || stringValue(source.outputName) || stringValue(source.field) || stringValue(source.code);
}

function fieldList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((item) => fieldName(item)).filter(Boolean))];
}

function appendFields(fields: string[], additions: string[]): string[] {
  return [...new Set([...fields, ...additions.filter(Boolean)])];
}

function normalizeNodes(flowConfig: unknown): { root: Record<string, unknown>; nodes: NormalizedFlowNode[]; isV2: boolean } {
  const parsed = parseFlowConfig(flowConfig);
  const root = objectValue(parsed);
  const rawNodes = (Array.isArray(parsed)
    ? parsed
    : Array.isArray(root.nodes)
      ? root.nodes
      : Array.isArray(root.steps)
        ? root.steps
        : []) as Record<string, unknown>[];
  const isV2 = !Array.isArray(parsed) && root.flowVersion === 2;
  let previousOutput = '';
  const nodes = rawNodes.flatMap((raw) => {
    if (!raw || typeof raw !== 'object') return [];
    const config = objectValue(raw.config);
    const id = stringValue(raw.nodeId) || stringValue(raw.stepId) || stringValue(raw.id);
    if (!id) return [];
    const type = stringValue(raw.nodeType) || stringValue(raw.stepType) || stringValue(raw.type);
    const inputNodeId = stringValue(raw.inputNodeId) || stringValue(config.inputNodeId) || (!isV2 && type !== 'source' ? previousOutput : '');
    const outputNodeId = stringValue(raw.outputNodeId) || stringValue(config.outputNodeId) || id;
    const normalized: NormalizedFlowNode = { id, type, inputNodeId, outputNodeId, config, raw };
    if (type !== 'chart') previousOutput = outputNodeId;
    return [normalized];
  });
  return { root, nodes, isV2 };
}

function sourceFields(node: NormalizedFlowNode): string[] {
  return fieldList(node.config.outputFields)
    .concat(fieldList(node.config.fields))
    .concat(fieldList(node.config.visibleFields))
    .concat(fieldList(node.config.tableFields))
    .concat(fieldList(node.config.columns));
}

function selectedAliases(items: unknown, aliases?: unknown): string[] {
  const aliasMap = objectValue(aliases);
  if (!Array.isArray(items)) return [];
  return items.map((item) => {
    if (typeof item === 'string') return stringValue(aliasMap[item]) || item;
    return fieldName(item);
  }).filter(Boolean);
}

function groupOutputFields(config: Record<string, unknown>): string[] {
  const groups = Array.isArray(config.groupFields) ? config.groupFields : [];
  const aggregations = Array.isArray(config.aggregations) ? config.aggregations : [];
  return appendFields(
    groups.map((item) => fieldName(item)).filter(Boolean),
    aggregations.map((item) => fieldName(item)).filter(Boolean),
  );
}

function timeCompareOutputFields(fields: string[], config: Record<string, unknown>): string[] {
  const rawMeasures = Array.isArray(config.measureFields)
    ? config.measureFields
    : Array.isArray(config.measures)
      ? config.measures
      : [];
  const compareTypes = new Set((Array.isArray(config.compareTypes) && config.compareTypes.length ? config.compareTypes : ['mom', 'yoy'])
    .map((item) => String(item).toLowerCase()));
  const generated: string[] = [];
  for (const measure of rawMeasures) {
    const alias = fieldName(measure);
    if (!alias) continue;
    if (compareTypes.has('mom') || compareTypes.has('period') || compareTypes.has('previous')) {
      generated.push(`${alias}_上期`, `${alias}_环比`);
    }
    if (compareTypes.has('yoy') || compareTypes.has('year')) {
      generated.push(`${alias}_去年同期`, `${alias}_同比`);
    }
  }
  return appendFields(fields, generated);
}

function projectFields(closure: NormalizedFlowNode[]): { fields: string[]; complete: boolean } {
  let fields: string[] = [];
  let fieldsComplete = false;
  const fieldsByNode = new Map<string, string[]>();
  const completenessByNode = new Map<string, boolean>();
  const stateForInput = (inputNodeId: string): { fields: string[]; complete: boolean } => {
    if (!inputNodeId) return { fields, complete: fieldsComplete };
    return {
      fields: fieldsByNode.get(inputNodeId) ?? [],
      complete: completenessByNode.get(inputNodeId) ?? false,
    };
  };
  const rememberFields = (node: NormalizedFlowNode, outputFields: string[], complete: boolean) => {
    fields = outputFields;
    fieldsComplete = complete;
    fieldsByNode.set(node.id, outputFields);
    completenessByNode.set(node.id, complete);
    if (node.outputNodeId) fieldsByNode.set(node.outputNodeId, outputFields);
    if (node.outputNodeId) completenessByNode.set(node.outputNodeId, complete);
  };

  for (const node of closure) {
    const config = node.config;
    const inputState = stateForInput(node.inputNodeId);
    const inputFields = inputState.fields;
    let outputFields = inputFields;
    let outputFieldsComplete = inputState.complete;
    if (node.type === 'source') {
      const direct = sourceFields(node);
      outputFields = direct.length ? direct : [];
      outputFieldsComplete = direct.length > 0;
    } else if (node.type === 'computedField') {
      outputFields = appendFields(inputFields, [stringValue(config.fieldName) || stringValue(config.name) || stringValue(config.outputName)]);
    } else if (node.type === 'fieldSetting') {
      const visible = fieldList(config.visibleFields);
      outputFields = visible.length ? visible : inputFields;
      outputFieldsComplete = visible.length > 0 || inputState.complete;
    } else if (node.type === 'dataMerge') {
      const relations = Array.isArray(config.relations) ? config.relations : [config];
      let mergedFields = inputFields;
      let mergedComplete = inputState.complete;
      for (const relation of relations) {
        const rel = objectValue(relation);
        const aliases = selectedAliases(Array.isArray(rel.selectedFields) ? rel.selectedFields : rel.fields, rel.fieldAliases);
        const rightState = stateForInput(stringValue(rel.rightInputNodeId));
        if (String(rel.mergeMode || config.mergeMode || '').toLowerCase() === 'updown' && aliases.length) {
          mergedFields = aliases;
          mergedComplete = true;
        } else {
          mergedFields = appendFields(mergedFields, aliases.length ? aliases : rightState.fields);
          if (!aliases.length) mergedComplete = mergedComplete && rightState.complete;
        }
      }
      outputFields = mergedFields;
      outputFieldsComplete = mergedComplete;
    } else if (node.type === 'groupBy') {
      const grouped = groupOutputFields(config);
      outputFields = grouped.length ? grouped : inputFields;
      outputFieldsComplete = grouped.length > 0 || inputState.complete;
    } else if (node.type === 'timeCompare') {
      outputFields = timeCompareOutputFields(inputFields, config);
    }
    rememberFields(node, outputFields, outputFieldsComplete);
  }
  return { fields, complete: fieldsComplete };
}

export function projectAnalysisInputNode(flowConfig: unknown, requestedInputNodeId: string): AnalysisSourceProjection {
  const { root, nodes, isV2 } = normalizeNodes(flowConfig);
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const byOutput = new Map(nodes.map((node) => [node.outputNodeId, node]));
  const closure: NormalizedFlowNode[] = [];
  const seen = new Set<string>();
  const collectInput = (inputNodeId: string) => {
    if (!inputNodeId) return;
    const node = byOutput.get(inputNodeId) || byId.get(inputNodeId);
    if (!node) throw Object.assign(new Error('analysis source unavailable'), { code: 'SOURCE_UNAVAILABLE' });
    collectNode(node);
  };
  const collectNode = (node: NormalizedFlowNode) => {
    if (seen.has(node.id)) return;
    seen.add(node.id);
    if (node.inputNodeId) collectInput(node.inputNodeId);
    if (node.type === 'dataMerge') {
      const relations = Array.isArray(node.config.relations) ? node.config.relations : [node.config];
      for (const relation of relations) {
        const rightInputNodeId = stringValue(objectValue(relation).rightInputNodeId);
        if (rightInputNodeId) collectInput(rightInputNodeId);
      }
    }
    closure.push(node);
  };

  const inputNodeId = stringValue(requestedInputNodeId);
  if (!inputNodeId) throw Object.assign(new Error('analysis input missing'), { code: 'SOURCE_REQUIRED' });
  collectInput(inputNodeId);

  const upstreamNodeIds = closure.map((node) => node.id);
  const projectedFields = projectFields(closure);
  const outputFields = projectedFields.fields;
  const datasetIds = [...new Set(closure.flatMap((node) => [
    stringValue(node.raw.datasetId),
    stringValue(node.config.datasetId),
    ...((Array.isArray(node.config.relations) ? node.config.relations : [node.config])
      .map((relation) => stringValue(objectValue(relation).rightDatasetId))),
  ].filter(Boolean)))];
  const closureNodes = closure.map((node) => ({ ...node.raw, nodeId: node.id, nodeType: node.type, inputNodeId: node.inputNodeId || undefined, outputNodeId: node.outputNodeId, config: node.config }));
  return {
    inputNodeId,
    upstreamNodeIds,
    nodeFingerprints: Object.fromEntries(closureNodes.map((node) => [String(node.nodeId), stableFingerprint(node)])),
    outputFields,
    outputFieldsComplete: projectedFields.complete,
    datasetIds,
    frozenFlowSnapshot: isV2 ? { flowVersion: root.flowVersion, nodes: closureNodes } : closureNodes,
  };
}

export function projectAnalysisInput(flowConfig: unknown, analysisStepId: string): AnalysisInputProjection {
  const { root, nodes, isV2 } = normalizeNodes(flowConfig);
  const chart = nodes.find((node) => node.id === analysisStepId && (!node.type || node.type === 'chart'));
  if (!chart) throw Object.assign(new Error('analysis step missing'), { code: 'STEP_MISSING' });
  const source = projectAnalysisInputNode(flowConfig, chart.inputNodeId);
  const chartStep = { ...chart.raw, nodeId: chart.id, nodeType: chart.type, inputNodeId: chart.inputNodeId, outputNodeId: chart.outputNodeId, config: chart.config };
  const frozenFlowSnapshot = isV2
    ? { ...objectValue(source.frozenFlowSnapshot), flowVersion: root.flowVersion, nodes: [...(objectValue(source.frozenFlowSnapshot).nodes as unknown[] ?? []), chartStep] }
    : [...(Array.isArray(source.frozenFlowSnapshot) ? source.frozenFlowSnapshot : []), chartStep];
  return { ...source, chartStep, frozenFlowSnapshot };
}
