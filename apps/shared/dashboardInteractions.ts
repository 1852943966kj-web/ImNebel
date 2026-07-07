export type DashboardComponentLike = {
  id: string;
  componentCode?: string;
  innerType?: string;
  pageId?: string;
  viewConfig?: {
    xField?: string[] | string;
    clickLinkage?: ClickLinkageConfig;
    drilldown?: DrilldownConfig;
  };
};

export type ClickLinkageConfig = {
  enabled?: boolean;
  sourceField?: string;
  mode?: 'single';
  targets?: Array<{ componentId: string; targetField?: string }>;
};

export type DrilldownLevel = {
  field: string;
  label?: string;
  granularity?: 'none' | 'year' | 'quarter' | 'month' | 'day' | string;
};

export type DrilldownConfig = {
  enabled?: boolean;
  levels?: DrilldownLevel[];
};

export type ChartSelection = {
  field: string;
  value: unknown;
};

export type DrillState = {
  levelIndex: number;
  path: Array<{ field: string; label?: string; value: unknown; granularity?: string }>;
};

export type DashboardFilter = {
  field: string;
  operator: string;
  value: unknown;
  sourceComponentId?: string;
};

function componentKey(component: DashboardComponentLike) {
  return String(component.id || component.componentCode || '');
}

export function isInteractiveChart(component: DashboardComponentLike) {
  return component.innerType === 'chart' || component.innerType === 'metricCard';
}

function samePage(component: DashboardComponentLike, currentPageId?: string) {
  if (!currentPageId) return true;
  return (component.pageId || 'page_1') === currentPageId;
}

function xFields(component: DashboardComponentLike): string[] {
  const raw = component.viewConfig?.xField;
  if (Array.isArray(raw)) return raw.filter(Boolean).map(String);
  return raw ? [String(raw)] : [];
}

export function defaultClickField(component: DashboardComponentLike) {
  return component.viewConfig?.clickLinkage?.sourceField || xFields(component)[0] || '';
}

export function buildInteractionFilters(
  components: DashboardComponentLike[],
  selections: Record<string, ChartSelection | undefined>,
  currentPageId?: string,
): Record<string, DashboardFilter[]> {
  const filters: Record<string, DashboardFilter[]> = {};
  const componentMap = new Map<string, DashboardComponentLike>();
  for (const component of components) {
    const id = componentKey(component);
    if (id) componentMap.set(id, component);
    if (component.componentCode) componentMap.set(String(component.componentCode), component);
  }

  for (const [sourceId, selection] of Object.entries(selections || {})) {
    if (!selection || selection.value === undefined || selection.value === null || selection.value === '') continue;
    const source = componentMap.get(sourceId);
    if (!source || !samePage(source, currentPageId)) continue;
    const linkage = source.viewConfig?.clickLinkage;
    if (!linkage?.enabled) continue;
    const sourceField = linkage.sourceField || selection.field || defaultClickField(source);
    if (!sourceField) continue;

    const explicitTargets = Array.isArray(linkage.targets) ? linkage.targets : [];
    const targetPairs = explicitTargets.length > 0
      ? explicitTargets
          .map((target) => ({ target, component: componentMap.get(String(target.componentId)) }))
          .filter((item): item is { target: { componentId: string; targetField?: string }; component: DashboardComponentLike } =>
            Boolean(item.component && samePage(item.component, currentPageId)),
          )
      : components
          .filter((component) => componentKey(component) !== componentKey(source) && isInteractiveChart(component) && samePage(component, currentPageId))
          .map((component) => ({ target: { componentId: componentKey(component), targetField: sourceField }, component }));

    for (const item of targetPairs) {
      const targetId = componentKey(item.component);
      if (!targetId) continue;
      const targetField = item.target.targetField || sourceField;
      if (!targetField) continue;
      const nextFilter = {
        field: targetField,
        operator: 'eq',
        value: selection.value,
        sourceComponentId: componentKey(source),
      };
      filters[targetId] = [...(filters[targetId] || []), nextFilter];
    }
  }

  return filters;
}

export function activeDrillLevel(component: DashboardComponentLike, state?: DrillState): DrilldownLevel | null {
  const levels = component.viewConfig?.drilldown?.enabled && Array.isArray(component.viewConfig.drilldown.levels)
    ? component.viewConfig.drilldown.levels.filter((item) => item?.field)
    : [];
  if (levels.length === 0) return null;
  const index = Math.min(Math.max(Math.floor(Number(state?.levelIndex ?? 0) || 0), 0), levels.length - 1);
  return levels[index] || null;
}

export function nextDrillState(
  component: DashboardComponentLike,
  currentState: DrillState | undefined,
  clickedValue: unknown,
): DrillState | undefined {
  const levels = component.viewConfig?.drilldown?.enabled && Array.isArray(component.viewConfig.drilldown.levels)
    ? component.viewConfig.drilldown.levels.filter((item) => item?.field)
    : [];
  const currentIndex = Math.min(Math.max(Math.floor(Number(currentState?.levelIndex ?? 0) || 0), 0), levels.length - 1);
  const currentLevel = levels[currentIndex];
  if (!currentLevel || currentIndex >= levels.length - 1) return currentState;
  if (clickedValue === undefined || clickedValue === null || clickedValue === '') return currentState;
  return {
    levelIndex: currentIndex + 1,
    path: [
      ...(currentState?.path || []),
      {
        field: currentLevel.field,
        label: currentLevel.label || currentLevel.field,
        value: clickedValue,
        granularity: currentLevel.granularity || 'none',
      },
    ],
  };
}

export function trimDrillState(state: DrillState | undefined, pathLength: number): DrillState | undefined {
  if (!state || pathLength <= 0) return undefined;
  const path = state.path.slice(0, pathLength);
  return { levelIndex: path.length, path };
}

export function drillBreadcrumbItems(component: DashboardComponentLike, state?: DrillState) {
  return [
    { label: '全部', pathLength: 0 },
    ...(state?.path || []).map((item, index) => ({
      label: String(item.value ?? item.label ?? component.viewConfig?.drilldown?.levels?.[index]?.label ?? item.field),
      pathLength: index + 1,
    })),
  ];
}
