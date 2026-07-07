export type DashboardFilterTargetMapping = {
  componentId: string;
  field: string;
  sourceType?: 'analysis' | 'dataset';
  sourceId?: string;
  status?: 'ok' | 'missing';
};

export type DashboardFilterConfigLike = {
  filterType?: 'dateRange' | 'select' | 'input' | 'checkbox';
  field?: string;
  fieldMapping?: Record<string, string>;
  linkageTargets?: string[];
  targetMappings?: DashboardFilterTargetMapping[];
  [key: string]: unknown;
};

export type DashboardComponentLike = {
  id?: string;
  componentCode?: string;
  componentType?: string;
  innerType?: string;
  pageId?: string;
  filterConfig?: DashboardFilterConfigLike;
  viewConfig?: {
    analysisTableId?: string | null;
    datasetId?: string | null;
    [key: string]: unknown;
  };
  [key: string]: unknown;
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

function compactString(value: unknown): string {
  return String(value || '').trim();
}

function componentPrimaryId(component: DashboardComponentLike): string {
  return compactString(component.id) || compactString(component.componentCode);
}

function componentKeys(component: DashboardComponentLike): string[] {
  return [component.id, component.componentCode]
    .map(compactString)
    .filter(Boolean);
}

function sameComponent(component: DashboardComponentLike, id: string): boolean {
  return componentKeys(component).includes(compactString(id));
}

function isTargetComponent(component: DashboardComponentLike): boolean {
  const type = compactString(component.innerType || component.componentType);
  return type === 'chart' || type === 'metricCard';
}

function isFilterComponent(component: DashboardComponentLike): boolean {
  const type = compactString(component.innerType || component.componentType);
  return type === 'filter';
}

function isOnPage(component: DashboardComponentLike, currentPageId?: string): boolean {
  if (!currentPageId) return true;
  return (compactString(component.pageId) || 'page_1') === currentPageId;
}

function targetSource(component: DashboardComponentLike): Pick<DashboardFilterTargetMapping, 'sourceType' | 'sourceId'> {
  const viewConfig = component.viewConfig || {};
  const analysisTableId = compactString(viewConfig.analysisTableId);
  if (analysisTableId) return { sourceType: 'analysis', sourceId: analysisTableId };
  const datasetId = compactString(viewConfig.datasetId);
  if (datasetId) return { sourceType: 'dataset', sourceId: datasetId };
  return {};
}

function findComponentById(components: DashboardComponentLike[], id: string): DashboardComponentLike | undefined {
  return components.find((component) => sameComponent(component, id));
}

function configuredTargetIds(config: DashboardFilterConfigLike): string[] {
  return Array.isArray(config.linkageTargets)
    ? config.linkageTargets.map(compactString).filter(Boolean)
    : [];
}

function targetComponentsForConfig(
  config: DashboardFilterConfigLike,
  components: DashboardComponentLike[],
  currentPageId?: string,
): DashboardComponentLike[] {
  const charts = components.filter((component) => isTargetComponent(component) && isOnPage(component, currentPageId));
  const targetIds = configuredTargetIds(config);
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

function fieldFromLegacyFieldMapping(
  config: DashboardFilterConfigLike,
  target: DashboardComponentLike,
): string {
  const legacy = config.fieldMapping || {};
  for (const key of componentKeys(target)) {
    const mapped = compactString(legacy[key]);
    if (mapped) return mapped;
  }
  return '';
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

function normalizeFilterValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalizeDateValue);
  return normalizeDateValue(value);
}

function hasFilterValue(value: unknown): boolean {
  if (value === undefined || value === null || value === '') return false;
  if (Array.isArray(value)) return value.some((item) => item !== undefined && item !== null && item !== '');
  return true;
}

function operatorForFilter(config: DashboardFilterConfigLike): string {
  if (config.filterType === 'dateRange') return 'between';
  if (config.filterType === 'input') return 'contains';
  return 'eq';
}

function resolveMappedField(config: DashboardFilterConfigLike, target: DashboardComponentLike): string {
  if (Array.isArray(config.targetMappings) && config.targetMappings.length > 0) {
    const mapping = findMappingForTarget(config.targetMappings, target);
    const mappedField = mapping?.status === 'missing' ? '' : compactString(mapping?.field);
    return mappedField || fieldFromLegacyFieldMapping(config, target);
  }
  return fieldFromLegacyMapping(config, target);
}

export function normalizeFilterConfig(
  config: DashboardFilterConfigLike = {},
  components: DashboardComponentLike[] = [],
  currentPageId?: string,
): DashboardFilterConfigLike {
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
    nextMappings.push({
      componentId,
      field: compactString(oldMapping?.field) || fieldFromLegacyMapping(config, target),
      ...targetSource(target),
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
      field: compactString(oldMapping?.field) || compactString(config.fieldMapping?.[missingId]),
      status: 'missing',
    });
  }

  return {
    ...config,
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

  for (const filter of filterComponents.filter(isFilterComponent)) {
    const filterId = componentPrimaryId(filter);
    const config = filter.filterConfig || {};
    const rawValue = filterValues[filterId];
    if (!hasFilterValue(rawValue)) continue;
    const value = normalizeFilterValue(rawValue);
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
