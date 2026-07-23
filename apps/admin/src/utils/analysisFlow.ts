export type FlowChartStep = {
  stepId: string;
  stepType: 'chart';
  inputNodeId?: string;
  outputNodeId?: string;
  chartType?: string;
  config: Record<string, any>;
};

export type FlowSourceNodeLike = {
  nodeId: string;
  datasetId: string;
  tableName?: string;
  label?: string;
};

export function makeFlowSourceNodeId(datasetId: string, tableName: string): string {
  const seed = String(datasetId || '') + ':' + String(tableName || '');
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = ((hash << 5) - hash + seed.charCodeAt(i)) | 0;
  }
  return 'source_table_' + Math.abs(hash).toString(36);
}

export function buildAvailableFlowSourceNodes(options: {
  explicitSources: FlowSourceNodeLike[];
  datasetTablesById: Record<string, string[]>;
  primaryDatasetId?: string;
  primaryTableName?: string;
}): FlowSourceNodeLike[] {
  const nodes: FlowSourceNodeLike[] = [];
  const seenNodeIds = new Set<string>();
  const seenTables = new Set<string>();
  const datasetIds = new Set<string>();
  const primaryDatasetId = String(options.primaryDatasetId || '').trim();
  const primaryTableName = String(options.primaryTableName || '').trim();

  if (primaryDatasetId) datasetIds.add(primaryDatasetId);

  const add = (source: FlowSourceNodeLike) => {
    const datasetId = String(source?.datasetId || '').trim();
    const tableName = String(source?.tableName || '').trim();
    if (!datasetId) return;
    datasetIds.add(datasetId);
    if (!source?.nodeId || !tableName) return;
    const tableKey = datasetId + '::' + tableName;
    if (seenNodeIds.has(source.nodeId) || seenTables.has(tableKey)) return;
    seenNodeIds.add(source.nodeId);
    seenTables.add(tableKey);
    nodes.push({
      nodeId: source.nodeId,
      datasetId,
      tableName,
      label: source.label || tableName,
    });
  };

  for (const source of options.explicitSources || []) {
    add(source);
  }

  for (const source of options.explicitSources || []) {
    const datasetId = String(source?.datasetId || '').trim();
    if (datasetId) datasetIds.add(datasetId);
  }

  for (const datasetId of datasetIds) {
    const tables = options.datasetTablesById[datasetId] || [];
    for (const tableName of tables.filter(Boolean)) {
      add({
        nodeId: datasetId === primaryDatasetId && tableName === primaryTableName
          ? 'source_primary'
          : makeFlowSourceNodeId(datasetId, tableName),
        datasetId,
        tableName,
        label: tableName,
      });
    }
  }

  return nodes;
}

function parseFlowConfig(flowConfig: unknown): any {
  if (!flowConfig) return null;
  if (typeof flowConfig === 'string') {
    try {
      return JSON.parse(flowConfig);
    } catch {
      return null;
    }
  }
  return flowConfig;
}

export function extractChartStepsFromFlowConfig(flowConfig: unknown): FlowChartStep[] {
  const parsed = parseFlowConfig(flowConfig);
  if (Array.isArray(parsed)) {
    return parsed
      .filter((step: any) => step?.stepType === 'chart')
      .map((step: any, index: number) => ({
        ...step,
        stepId: String(step.stepId || 'chart_' + (index + 1)),
        stepType: 'chart',
        chartType: step.chartType || step.config?.chartType,
        config: step.config || {},
      }));
  }
  if (parsed?.flowVersion === 2 && Array.isArray(parsed.nodes)) {
    return parsed.nodes
      .filter((node: any) => node?.nodeType === 'chart')
      .map((node: any, index: number) => ({
        stepId: String(node.nodeId || 'chart_' + (index + 1)),
        stepType: 'chart',
        inputNodeId: node.inputNodeId,
        outputNodeId: node.outputNodeId,
        chartType: node.config?.chartType,
        config: node.config || {},
      }));
  }
  return [];
}

export function countCharts(chartDefs: unknown, flowConfig: unknown): number {
  if (Array.isArray(chartDefs)) return chartDefs.length;
  if (typeof chartDefs === 'string') {
    try {
      const parsed = JSON.parse(chartDefs);
      if (Array.isArray(parsed)) return parsed.length;
    } catch {
      // ignore invalid legacy chart definitions
    }
  }
  return extractChartStepsFromFlowConfig(flowConfig).length;
}
