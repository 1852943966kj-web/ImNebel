export type DashboardLinkageKind = 'filter' | 'click' | 'drilldown';
export type DashboardLinkageStatus = 'ok' | 'missing' | 'skipped';
export type DashboardLinkageOrigin = 'manual' | 'automatic';

export type DashboardLinkageRelation = {
  id: string;
  kind: DashboardLinkageKind;
  action: 'filter' | 'drilldown';
  sourceComponentId: string;
  sourceTitle: string;
  sourceField?: string;
  targetComponentId?: string;
  targetTitle?: string;
  targetField?: string;
  pageId?: string;
  status: DashboardLinkageStatus;
  origin?: DashboardLinkageOrigin;
  reason?: string;
  sourceAnalysisTableId?: string;
  targetAnalysisTableId?: string;
  sourceInputNodeId?: string;
  targetInputNodeId?: string;
  compatibilityStatus?: 'compatible' | 'invalid' | 'unknown';
  invalidReason?: string;
  explicitMapping?: boolean;
};

export type DashboardLinkageGraph = {
  relations: DashboardLinkageRelation[];
  summary: {
    total: number;
    ok: number;
    missing: number;
    skipped: number;
  };
};

export type DashboardLinkageComponentLike = {
  id?: string;
  componentCode?: string;
  componentType?: string;
  innerType?: string;
  pageId?: string;
  label?: string;
  title?: string;
  name?: string;
  filterConfig?: Record<string, unknown>;
  viewConfig?: Record<string, any>;
  [key: string]: unknown;
};

export function compactString(value: unknown): string {
  return String(value || '').trim();
}

export function componentPrimaryId(component: DashboardLinkageComponentLike): string {
  return compactString(component.id) || compactString(component.componentCode);
}

export function componentKeys(component: DashboardLinkageComponentLike): string[] {
  return [component.id, component.componentCode].map(compactString).filter(Boolean);
}

export function sameComponent(component: DashboardLinkageComponentLike, id: string): boolean {
  return componentKeys(component).includes(compactString(id));
}

export function componentTitle(component: DashboardLinkageComponentLike | undefined, fallback = '未命名组件'): string {
  if (!component) return fallback;
  return compactString(component.label) || compactString(component.title) || compactString(component.name) || componentPrimaryId(component) || fallback;
}

export function componentPageId(component: DashboardLinkageComponentLike | undefined): string {
  return compactString(component?.pageId) || 'page_1';
}

export function componentType(component: DashboardLinkageComponentLike | undefined): string {
  return compactString(component?.innerType || component?.componentType);
}

export function isDashboardTargetComponent(component: DashboardLinkageComponentLike | undefined): boolean {
  const type = componentType(component);
  return type === 'chart' || type === 'metricCard';
}

function addField(fields: Set<string>, value: unknown) {
  const field = compactString(value);
  if (field) fields.add(field);
}

function addMeasureFields(fields: Set<string>, value: unknown) {
  if (!Array.isArray(value)) return;
  for (const item of value) {
    if (typeof item === 'string') addField(fields, item);
    else addField(fields, (item as any)?.field);
  }
}

export function componentFieldSet(component: DashboardLinkageComponentLike | undefined): Set<string> {
  const fields = new Set<string>();
  const config = component?.viewConfig || {};
  const xField = config.xField;
  if (Array.isArray(xField)) xField.forEach((field) => addField(fields, field));
  else addField(fields, xField);
  addMeasureFields(fields, config.yFields);
  addMeasureFields(fields, config.barMeasures);
  addMeasureFields(fields, config.lineMeasures);
  if (Array.isArray(config.tableFields)) config.tableFields.forEach((field) => addField(fields, field));
  if (Array.isArray(config.availableFilterFields)) config.availableFilterFields.forEach((field) => addField(fields, field));
  return fields;
}

export function componentHasField(component: DashboardLinkageComponentLike | undefined, field: string): boolean {
  const normalized = compactString(field);
  if (!normalized) return false;
  const fields = componentFieldSet(component);
  return fields.size === 0 || fields.has(normalized);
}

export function summarizeLinkageRelations(relations: DashboardLinkageRelation[]): DashboardLinkageGraph['summary'] {
  const ok = relations.filter((relation) => relation.status === 'ok').length;
  const missing = relations.filter((relation) => relation.status === 'missing').length;
  const skipped = relations.filter((relation) => relation.status === 'skipped').length;
  return {
    total: relations.length,
    ok,
    missing,
    skipped,
  };
}
