import {
  buildDashboardFilterPayload,
  dashboardFilterValueKey,
  type DashboardFilterCondition,
} from './dashboardFilterLinkage';
import {
  buildInteractionFilters,
  type ChartSelection,
  type DashboardFilter,
  type DrillState,
} from './dashboardInteractions';
import {
  compactString,
  componentPageId,
  componentPrimaryId,
  isDashboardTargetComponent,
  type DashboardLinkageComponentLike,
} from './dashboardLinkageTypes';

export type DashboardRuntimeComponent = DashboardLinkageComponentLike & {
  componentId?: string;
};

export type RuntimeFilter = DashboardFilterCondition & {
  sourceComponentId?: string;
};

export type DashboardComponentIndex = {
  components: DashboardRuntimeComponent[];
  componentById: Map<string, DashboardRuntimeComponent>;
  primaryIdByAlias: Map<string, string>;
  aliasesByPrimaryId: Map<string, string[]>;
};

export type DashboardRuntimeState = {
  currentPageId?: string;
  filterValues?: Record<string, unknown>;
  chartSelections?: Record<string, ChartSelection | undefined>;
  drillStates?: Record<string, DrillState | undefined>;
};

export type DashboardRuntimeInput = DashboardRuntimeState & {
  components: DashboardRuntimeComponent[];
};

export type DashboardRuntimePayload = {
  filters: Record<string, RuntimeFilter[]>;
  interactionFilters: Record<string, RuntimeFilter[]>;
  drillStates: Record<string, DrillState>;
  componentIds?: string[];
};

export type DashboardRuntimeChange = {
  kind: 'filter' | 'selection' | 'drill' | 'page' | 'all';
  componentId?: string;
};

export type DashboardRuntimeChangeInput = DashboardRuntimeInput & {
  change: DashboardRuntimeChange;
};

export type DashboardRefreshReason =
  | 'initialLoad'
  | 'filterChange'
  | 'clickLinkage'
  | 'drilldown'
  | 'dataRevision'
  | 'sourceRevision';

export type DashboardRefreshPlan = {
  componentIds: string[];
  reason: DashboardRefreshReason;
  keepPreviousData: boolean;
  priority: Record<string, 'high' | 'normal' | 'low'>;
};

export type DashboardComponentRequestToken = {
  version: number;
  componentGenerations: Record<string, number>;
};

export type DashboardRefreshPlanInput = DashboardRuntimeInput & {
  reason: DashboardRefreshReason;
  sourceComponentId?: string;
  changedFilterIds?: string[];
  changedComponentIds?: string[];
};

export const DASHBOARD_FILTER_TEXT_DEBOUNCE_MS = 250;
export const DASHBOARD_FILTER_CONTROL_DEBOUNCE_MS = 120;

function sameChartSelection(a: ChartSelection | undefined, b: ChartSelection | undefined): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return a.field === b.field && String(a.value) === String(b.value);
}

function activeChartSelectionEntries(
  selections: Record<string, ChartSelection | undefined> | undefined,
): Array<[string, ChartSelection]> {
  return Object.entries(selections || {})
    .filter((entry): entry is [string, ChartSelection] => Boolean(entry[0] && entry[1]));
}

export function toggleActiveChartSelection(
  selections: Record<string, ChartSelection | undefined> | undefined,
  componentId: string,
  field: string,
  value: unknown,
): Record<string, ChartSelection | undefined> {
  const current = selections?.[componentId];
  const next = { field, value };
  if (sameChartSelection(current, next)) return {};
  return { [componentId]: next };
}

export function chartSelectionChangeComponentIds(
  previous: Record<string, ChartSelection | undefined> | undefined,
  next: Record<string, ChartSelection | undefined> | undefined,
): string[] {
  const ids = new Set<string>();
  for (const [componentId] of activeChartSelectionEntries(previous)) ids.add(componentId);
  for (const [componentId] of activeChartSelectionEntries(next)) ids.add(componentId);
  return [...ids].filter((componentId) => !sameChartSelection(previous?.[componentId], next?.[componentId]));
}

function componentAliases(component: DashboardRuntimeComponent): string[] {
  return [component.id, component.componentCode, component.componentId]
    .map(compactString)
    .filter((value, index, aliases) => Boolean(value) && aliases.indexOf(value) === index);
}

export function createDashboardComponentIndex(
  components: DashboardRuntimeComponent[] = [],
): DashboardComponentIndex {
  const componentById = new Map<string, DashboardRuntimeComponent>();
  const primaryIdByAlias = new Map<string, string>();
  const aliasesByPrimaryId = new Map<string, string[]>();

  for (const component of components) {
    const primaryId = componentPrimaryId(component);
    if (!primaryId) continue;
    const aliases = componentAliases(component);
    componentById.set(primaryId, component);
    aliasesByPrimaryId.set(primaryId, aliases);
    for (const alias of aliases) primaryIdByAlias.set(alias, primaryId);
  }

  return { components, componentById, primaryIdByAlias, aliasesByPrimaryId };
}

export function dashboardFilterRefreshDebounceMs(
  components: DashboardRuntimeComponent[] = [],
  changedFilterIds: string[] = [],
): number {
  const index = createDashboardComponentIndex(components);
  const includesTextFilter = changedFilterIds.some((filterId) => {
    const componentId = resolveDashboardComponentId(index, filterId);
    const component = index.componentById.get(componentId) as
      | (DashboardRuntimeComponent & { filterConfig?: { filterType?: string } })
      | undefined;
    return component?.filterConfig?.filterType === 'input';
  });
  return includesTextFilter
    ? DASHBOARD_FILTER_TEXT_DEBOUNCE_MS
    : DASHBOARD_FILTER_CONTROL_DEBOUNCE_MS;
}

export function resolveDashboardComponentId(index: DashboardComponentIndex, id: unknown): string {
  return index.primaryIdByAlias.get(compactString(id)) || '';
}

function normalizeStateRecord<T>(
  values: Record<string, T> | undefined,
  index: DashboardComponentIndex,
): Record<string, T> {
  const normalized: Record<string, T> = {};
  for (const [key, value] of Object.entries(values || {})) {
    const componentId = resolveDashboardComponentId(index, key);
    if (componentId) normalized[componentId] = value;
  }
  return normalized;
}

function normalizeFilterValues(
  values: Record<string, unknown> | undefined,
  index: DashboardComponentIndex,
): Record<string, unknown> {
  const normalized: Record<string, unknown> = { ...(values || {}) };
  for (const [key, value] of Object.entries(values || {})) {
    const componentId = resolveDashboardComponentId(index, key);
    if (componentId) normalized[componentId] = value;
  }
  return normalized;
}

function normalizeFilterMap(
  filters: Record<string, Array<DashboardFilterCondition | DashboardFilter>>,
  index: DashboardComponentIndex,
): Record<string, RuntimeFilter[]> {
  const normalized: Record<string, RuntimeFilter[]> = {};
  for (const [key, values] of Object.entries(filters || {})) {
    const componentId = resolveDashboardComponentId(index, key);
    if (!componentId || !Array.isArray(values) || values.length === 0) continue;
    normalized[componentId] = [...(normalized[componentId] || []), ...values];
  }
  return normalized;
}

function activeDrillStates(
  states: Record<string, DrillState | undefined>,
  index: DashboardComponentIndex,
  currentPageId?: string,
): Record<string, DrillState> {
  const normalized: Record<string, DrillState> = {};
  for (const [key, state] of Object.entries(states || {})) {
    if (!state || (state.levelIndex <= 0 && state.path.length === 0)) continue;
    const componentId = resolveDashboardComponentId(index, key);
    const component = index.componentById.get(componentId);
    if (!component || (currentPageId && componentPageId(component) !== currentPageId)) continue;
    normalized[componentId] = state;
  }
  return normalized;
}

export function buildDashboardRuntimePayload(input: DashboardRuntimeInput): DashboardRuntimePayload {
  const index = createDashboardComponentIndex(input.components);
  const filterComponents = input.components.filter((component) => compactString(component.innerType || component.componentType) === 'filter');
  const targetComponents = input.components.filter(isDashboardTargetComponent);
  const filterValues = normalizeFilterValues(input.filterValues, index);
  const selections = normalizeStateRecord(input.chartSelections, index);
  const drillStates = normalizeStateRecord(input.drillStates, index);
  const filters = buildDashboardFilterPayload(
    filterComponents as any,
    targetComponents as any,
    filterValues,
    input.currentPageId,
  );
  const interactionFilters = buildInteractionFilters(
    input.components as any,
    selections,
    input.currentPageId,
  );

  return {
    filters: normalizeFilterMap(filters, index),
    interactionFilters: normalizeFilterMap(interactionFilters, index),
    drillStates: activeDrillStates(drillStates, index, input.currentPageId),
  };
}

export function buildDashboardRuntimePayloadForAllPages(
  input: DashboardRuntimeInput,
): DashboardRuntimePayload {
  const pageIds = [...new Set(input.components.map(componentPageId))];
  const payload: DashboardRuntimePayload = {
    filters: {},
    interactionFilters: {},
    drillStates: {},
  };

  for (const pageId of pageIds) {
    const pagePayload = buildDashboardRuntimePayload({ ...input, currentPageId: pageId });
    Object.assign(payload.filters, pagePayload.filters);
    Object.assign(payload.interactionFilters, pagePayload.interactionFilters);
    Object.assign(payload.drillStates, pagePayload.drillStates);
  }

  return payload;
}

export function runtimeFiltersForComponent(
  payload: DashboardRuntimePayload,
  componentId: string,
  index: DashboardComponentIndex,
): RuntimeFilter[] {
  const primaryId = resolveDashboardComponentId(index, componentId);
  if (!primaryId) return [];
  return [
    ...(payload.filters[primaryId] || []),
    ...(payload.interactionFilters[primaryId] || []),
  ].filter((filter) => Boolean(filter?.field));
}

function pageTargetIds(input: DashboardRuntimeInput): string[] {
  return input.components
    .filter(isDashboardTargetComponent)
    .filter((component) => !input.currentPageId || componentPageId(component) === input.currentPageId)
    .map(componentPrimaryId)
    .filter(Boolean);
}

export function affectedRuntimeComponentIds(input: DashboardRuntimeChangeInput): string[] {
  const index = createDashboardComponentIndex(input.components);
  if (input.change.kind === 'all' || input.change.kind === 'page') return pageTargetIds(input);

  const sourceId = resolveDashboardComponentId(index, input.change.componentId);
  if (!sourceId) return [];
  if (input.change.kind === 'drill') return [sourceId];

  const sourceComponent = index.componentById.get(sourceId);
  if (!sourceComponent) return [];
  const normalizedFilterValues = normalizeFilterValues(input.filterValues, index);
  const normalizedSelections = normalizeStateRecord(input.chartSelections, index);
  const filterValueKey = dashboardFilterValueKey(sourceComponent as any);
  const payload = buildDashboardRuntimePayload({
    ...input,
    filterValues: input.change.kind === 'filter'
      ? { [filterValueKey]: normalizedFilterValues[filterValueKey] ?? '__runtime_relation_probe__' }
      : {},
    chartSelections: input.change.kind === 'selection'
      ? {
          [sourceId]: normalizedSelections[sourceId]
            ?? { field: '', value: '__runtime_relation_probe__' },
        }
      : {},
    drillStates: {},
  });
  const targetMap = input.change.kind === 'filter' ? payload.filters : payload.interactionFilters;
  return Object.keys(targetMap);
}

function refreshPriority(reason: DashboardRefreshReason): 'high' | 'normal' | 'low' {
  if (reason === 'clickLinkage' || reason === 'drilldown') return 'high';
  if (reason === 'initialLoad') return 'normal';
  return 'normal';
}

export function planDashboardRefresh(input: DashboardRefreshPlanInput): DashboardRefreshPlan {
  const index = createDashboardComponentIndex(input.components);
  const ids = new Set<string>();
  if (input.reason === 'initialLoad') {
    pageTargetIds(input).forEach((id) => ids.add(id));
  } else if (input.reason === 'filterChange') {
    const changedFilterIds = input.changedFilterIds && input.changedFilterIds.length > 0
      ? input.changedFilterIds
      : input.changedComponentIds || [];
    changedFilterIds.forEach((componentId) => {
      affectedRuntimeComponentIds({
        ...input,
        change: { kind: 'filter', componentId },
      }).forEach((id) => ids.add(id));
    });
  } else if (input.reason === 'clickLinkage') {
    affectedRuntimeComponentIds({
      ...input,
      change: { kind: 'selection', componentId: input.sourceComponentId },
    }).forEach((id) => ids.add(id));
  } else if (input.reason === 'drilldown') {
    const id = resolveDashboardComponentId(index, input.sourceComponentId);
    if (id) ids.add(id);
  } else {
    const changedIds = input.changedComponentIds && input.changedComponentIds.length > 0
      ? input.changedComponentIds
      : pageTargetIds(input);
    changedIds.forEach((componentId) => {
      const id = resolveDashboardComponentId(index, componentId) || compactString(componentId);
      if (id) ids.add(id);
    });
  }

  const componentIds = [...ids].filter(Boolean);
  const priorityValue = refreshPriority(input.reason);
  return {
    componentIds,
    reason: input.reason,
    keepPreviousData: input.reason !== 'initialLoad',
    priority: Object.fromEntries(componentIds.map((id) => [id, priorityValue])),
  };
}

function stableValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableValue);
  if (!value || typeof value !== 'object') return value;
  const record = value as Record<string, unknown>;
  return Object.fromEntries(
    Object.keys(record)
      .sort()
      .map((key) => [key, stableValue(record[key])]),
  );
}

export function dashboardRuntimeFingerprint(payload: DashboardRuntimePayload): string {
  return JSON.stringify(stableValue(payload));
}

export class DashboardRequestCoordinator {
  private readonly pending = new Map<string, Promise<unknown>>();
  private readonly componentControllers = new Map<string, Set<AbortController>>();
  private readonly controllerScopes = new Map<AbortController, Set<string>>();
  private readonly componentGenerations = new Map<string, number>();
  private version = 0;
  private reused = 0;
  private staleDiscarded = 0;

  nextVersion(): number {
    this.version += 1;
    this.pending.clear();
    this.abortAllComponents();
    return this.version;
  }

  isCurrent(version: number): boolean {
    return version === this.version;
  }

  discardStale(version: number): boolean {
    if (this.isCurrent(version)) return false;
    this.staleDiscarded += 1;
    return true;
  }

  beginComponentRequest(componentIds: string[] | undefined): DashboardComponentRequestToken {
    const componentGenerations: Record<string, number> = {};
    const scopes = this.normalizeComponentIds(componentIds);
    scopes.forEach((componentId) => {
      const nextGeneration = (this.componentGenerations.get(componentId) || 0) + 1;
      this.componentGenerations.set(componentId, nextGeneration);
      componentGenerations[componentId] = nextGeneration;
    });
    return { version: this.version, componentGenerations };
  }

  isCurrentForComponents(
    token: DashboardComponentRequestToken,
    componentIds?: string[],
  ): boolean {
    if (token.version !== this.version) return false;
    const scopes = this.normalizeComponentIds(
      componentIds && componentIds.length > 0 ? componentIds : Object.keys(token.componentGenerations),
    );
    return scopes.every((componentId) =>
      token.componentGenerations[componentId] === this.componentGenerations.get(componentId),
    );
  }

  currentComponentIdsForRequest(
    token: DashboardComponentRequestToken,
    componentIds?: string[],
  ): string[] {
    if (token.version !== this.version) return [];
    const scopes = this.normalizeComponentIds(
      componentIds && componentIds.length > 0 ? componentIds : Object.keys(token.componentGenerations),
    );
    return scopes.filter((componentId) =>
      token.componentGenerations[componentId] === this.componentGenerations.get(componentId),
    );
  }

  discardStaleForComponents(
    token: DashboardComponentRequestToken,
    componentIds?: string[],
  ): boolean {
    if (this.isCurrentForComponents(token, componentIds)) return false;
    this.staleDiscarded += 1;
    return true;
  }

  currentComponentsFromResponse<T>(
    token: DashboardComponentRequestToken,
    components: T[] | undefined,
    componentIds?: string[],
  ): T[] {
    if (!Array.isArray(components) || token.version !== this.version) return [];
    const allowedIds = new Set(this.normalizeComponentIds(componentIds));
    return components.filter((component) => {
      const componentId = typeof component === 'string'
        ? compactString(component)
        : this.responseComponentId(component);
      if (allowedIds.size > 0 && !allowedIds.has(componentId)) return false;
      return Boolean(componentId && this.isCurrentForComponents(token, [componentId]));
    });
  }

  stats() {
    return {
      pending: this.pending.size,
      version: this.version,
      reused: this.reused,
      staleDiscarded: this.staleDiscarded,
    };
  }

  run<T>(key: string, task: () => Promise<T>): Promise<T> {
    const existing = this.pending.get(key) as Promise<T> | undefined;
    if (existing) {
      this.reused += 1;
      return existing;
    }
    let operation: Promise<T>;
    try {
      operation = task();
    } catch (error) {
      operation = Promise.reject(error);
    }
    const request = operation
      .finally(() => {
        if (this.pending.get(key) === request) this.pending.delete(key);
      });
    this.pending.set(key, request);
    return request;
  }

  runAbortable<T>(
    key: string,
    componentIds: string[] | undefined,
    task: (signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    const existing = this.pending.get(key) as Promise<T> | undefined;
    if (existing) {
      this.reused += 1;
      return existing;
    }

    const scopes = this.normalizeComponentIds(componentIds);
    const controller = new AbortController();
    const abortedControllers = new Set<AbortController>();
    scopes.forEach((componentId) => {
      const activeControllers = this.componentControllers.get(componentId);
      activeControllers?.forEach((active) => {
        if (!this.canAbortControllerForScopes(active, scopes)) return;
        if (active !== controller && !active.signal.aborted && !abortedControllers.has(active)) {
          active.abort();
          abortedControllers.add(active);
        }
      });
    });
    if (abortedControllers.size > 0) {
      abortedControllers.forEach((active) => this.unregisterController(active));
    }
    this.controllerScopes.set(controller, new Set(scopes));
    scopes.forEach((componentId) => {
      const activeControllers = this.componentControllers.get(componentId) || new Set<AbortController>();
      activeControllers.add(controller);
      this.componentControllers.set(componentId, activeControllers);
    });

    let operation: Promise<T>;
    try {
      operation = task(controller.signal);
    } catch (error) {
      operation = Promise.reject(error);
    }
    const request = operation
      .finally(() => {
        if (this.pending.get(key) === request) this.pending.delete(key);
        this.unregisterController(controller);
      });
    this.pending.set(key, request);
    return request;
  }

  private normalizeComponentIds(componentIds: string[] | undefined): string[] {
    return [...new Set((componentIds || []).map(compactString).filter(Boolean))];
  }

  private responseComponentId(component: unknown): string {
    if (!component || typeof component !== 'object') return '';
    const record = component as Record<string, unknown>;
    return compactString(record.id) || compactString(record.componentCode) || compactString(record.componentId);
  }

  private canAbortControllerForScopes(controller: AbortController, newScopes: string[]): boolean {
    const oldScopes = this.controllerScopes.get(controller);
    if (!oldScopes || oldScopes.size === 0) return true;
    const newScopeSet = new Set(newScopes);
    return [...oldScopes].every((componentId) => newScopeSet.has(componentId));
  }

  private unregisterController(controller: AbortController) {
    const scopes = this.controllerScopes.get(controller);
    if (!scopes) return;
    scopes.forEach((componentId) => {
      const activeControllers = this.componentControllers.get(componentId);
      if (!activeControllers) return;
      activeControllers.delete(controller);
      if (activeControllers.size === 0) this.componentControllers.delete(componentId);
    });
    this.controllerScopes.delete(controller);
  }

  private abortAllComponents() {
    const controllers = [...this.controllerScopes.keys()];
    controllers.forEach((controller) => {
      if (!controller.signal.aborted) controller.abort();
      this.unregisterController(controller);
    });
  }
}
