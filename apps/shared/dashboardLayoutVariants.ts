export type DashboardLayoutVariantMode = 'commandScreen' | 'business';

type DashboardComponentLike = {
  id?: unknown;
  componentCode?: unknown;
  componentType?: unknown;
  innerType?: unknown;
  chartType?: unknown;
  title?: unknown;
  label?: unknown;
  name?: unknown;
  x?: unknown;
  y?: unknown;
  sizeX?: unknown;
  sizeY?: unknown;
  pageId?: unknown;
  style?: Record<string, any>;
  attr?: Record<string, any>;
  commonBackground?: Record<string, any>;
  viewConfig?: Record<string, any>;
  filterConfig?: unknown;
  [key: string]: any;
};

type LayoutSlot = {
  key: string;
  rect: readonly [number, number, number, number];
  role: 'hero' | 'panel' | 'compact' | 'table' | 'metric';
  match: (component: DashboardComponentLike) => number;
  affinityRects?: ReadonlyArray<readonly [number, number, number, number]>;
};

type DashboardLayoutPageLike = {
  id?: string;
  name?: string;
  order?: number;
};

const COMMAND_SLOTS: readonly LayoutSlot[] = [
  { key: 'goal', rect: [0, 0, 28, 16], role: 'compact', match: (item) => scoreTitle(item, /目标|完成|进度/) + scoreChartType(item, /gauge/i) },
  { key: 'store', rect: [28, 0, 38, 16], role: 'hero', match: (item) => scoreTitle(item, /店铺|销售额/) + scoreChartType(item, /combo|bar|line/i) },
  { key: 'metric', rect: [66, 0, 17, 16], role: 'metric', match: (item) => scoreMetric(item) + scoreTitle(item, /销售额|成交|GMV/i) },
  { key: 'filter', rect: [81, 0, 15, 4], role: 'compact', match: (item) => scoreFilter(item) + scoreTitle(item, /筛选|日期|平台|店铺/) },
  { key: 'rank', rect: [0, 16, 28, 38], role: 'panel', match: (item) => scoreTitle(item, /主产品销售额|排行|排名/) + scoreChartType(item, /horizontalBar/i) },
  { key: 'staff', rect: [28, 16, 38, 19], role: 'panel', match: (item) => scoreTitle(item, /人员|负责人/) + scoreChartType(item, /combo|bar|line/i) },
  { key: 'category', rect: [28, 35, 38, 19], role: 'panel', match: (item) => scoreTitle(item, /品类|类目/) + scoreChartType(item, /combo|bar|line/i) },
  { key: 'spend', rect: [66, 35, 30, 19], role: 'panel', match: (item) => scoreTitle(item, /主产品总花费|总花费|花费|费用/) + scoreChartType(item, /combo|bar|line/i) },
];

const BUSINESS_SLOTS: readonly LayoutSlot[] = [
  { key: 'metric-sales', rect: [0, 0, 18, 8], role: 'metric', match: (item) => scoreMetricTitle(item, /销售额|成交|GMV/i), affinityRects: [[72, 0, 18, 10], [66, 0, 17, 16]] },
  { key: 'metric-ratio', rect: [18, 0, 18, 8], role: 'metric', match: (item) => scoreMetricTitle(item, /费比|毛利率|完成率|比率|占比/), affinityRects: [[36, 20, 18, 10]] },
  { key: 'metric-spend', rect: [36, 0, 18, 8], role: 'metric', match: (item) => scoreMetricTitle(item, /总花费|花费|费用/), affinityRects: [[36, 30, 18, 10], [0, 40, 18, 10]] },
  { key: 'filter', rect: [72, 0, 24, 8], role: 'compact', match: (item) => scoreFilter(item) + scoreTitle(item, /筛选|日期|平台|店铺/), affinityRects: [[81, 0, 15, 4]] },
  { key: 'store', rect: [0, 9, 48, 20], role: 'hero', match: (item) => scoreTitledChart(item, /店铺|销售额/, /combo|bar|line/i), affinityRects: [[0, 0, 36, 18]] },
  { key: 'rank', rect: [48, 9, 24, 20], role: 'panel', match: (item) => scoreTitledChart(item, /主产品销售额|排行|排名/, /horizontalBar/i), affinityRects: [[54, 34, 36, 18], [0, 16, 28, 38]] },
  { key: 'staff', rect: [72, 9, 24, 20], role: 'panel', match: (item) => scoreTitledChart(item, /人员|负责人/, /combo|bar|line/i), affinityRects: [[36, 0, 36, 18]] },
  { key: 'category', rect: [0, 30, 48, 20], role: 'panel', match: (item) => scoreTitledChart(item, /品类|类目/, /combo|bar|line/i), affinityRects: [[0, 18, 36, 18]] },
  { key: 'goal', rect: [48, 30, 24, 20], role: 'compact', match: (item) => scoreTitledChart(item, /目标|完成|进度/, /gauge/i), affinityRects: [[56, 18, 28, 16], [0, 0, 28, 16]] },
  { key: 'spend', rect: [72, 30, 24, 20], role: 'panel', match: (item) => scoreTitledChart(item, /主产品总花费|总花费|花费|费用/, /combo|bar|line/i), affinityRects: [[66, 35, 30, 19]] },
];

function clonePlain<T>(value: T): T {
  if (value === undefined || value === null) return value;
  return JSON.parse(JSON.stringify(value)) as T;
}

function titleOf(component: DashboardComponentLike): string {
  return String(
    component.viewConfig?.title ||
    component.title ||
    component.label ||
    component.name ||
    component.componentCode ||
    '',
  );
}

function chartTypeOf(component: DashboardComponentLike): string {
  return String(component.viewConfig?.chartType || component.chartType || component.innerType || component.componentType || '');
}

function scoreTitle(component: DashboardComponentLike, pattern: RegExp): number {
  return pattern.test(titleOf(component)) ? 80 : 0;
}

function scoreChartType(component: DashboardComponentLike, pattern: RegExp): number {
  return pattern.test(chartTypeOf(component)) ? 35 : 0;
}

function scoreMetric(component: DashboardComponentLike): number {
  return component.innerType === 'metricCard' || chartTypeOf(component) === 'metricCard' ? 90 : 0;
}

function scoreFilter(component: DashboardComponentLike): number {
  return component.innerType === 'filter' || component.componentType === 'filter' || Boolean(component.filterConfig) ? 120 : 0;
}

function scoreMetricTitle(component: DashboardComponentLike, titlePattern: RegExp): number {
  const metricScore = scoreMetric(component);
  const titleScore = scoreTitle(component, titlePattern);
  return metricScore > 0 && titleScore > 0 ? metricScore + titleScore : 0;
}

function scoreTitledChart(component: DashboardComponentLike, titlePattern: RegExp, chartTypePattern: RegExp): number {
  const titleScore = scoreTitle(component, titlePattern);
  const chartTypeScore = scoreChartType(component, chartTypePattern);
  return titleScore > 0 && chartTypeScore > 0 ? titleScore + chartTypeScore : 0;
}

function shouldNormalizeDashboardLabelVisibility(component: DashboardComponentLike): boolean {
  const chartType = chartTypeOf(component);
  const componentKind = String(component.innerType || component.componentType || '').trim();
  if (componentKind && componentKind !== 'chart') return false;
  if (!chartType) return false;
  return !/^(table|pivot|metricCard|filter|miniTrend)$/i.test(chartType);
}

function normalizeDashboardLabelVisibility(component: DashboardComponentLike): void {
  if (!shouldNormalizeDashboardLabelVisibility(component)) return;
  const viewConfig = component.viewConfig || {};
  component.viewConfig = viewConfig;
  const dashboardOverrides = viewConfig.dashboardOverrides && typeof viewConfig.dashboardOverrides === 'object'
    ? viewConfig.dashboardOverrides as Record<string, any>
    : {};
  const visualOverrides = dashboardOverrides.visual && typeof dashboardOverrides.visual === 'object'
    ? dashboardOverrides.visual as Record<string, any>
    : {};
  const nestedLabel = visualOverrides.label && typeof visualOverrides.label === 'object'
    ? visualOverrides.label as Record<string, any>
    : {};
  const showLabel = typeof viewConfig.showLabel === 'boolean'
    ? viewConfig.showLabel
    : typeof visualOverrides.showLabel === 'boolean'
      ? visualOverrides.showLabel
      : typeof nestedLabel.visible === 'boolean'
        ? nestedLabel.visible
        : true;
  viewConfig.showLabel = showLabel;
  viewConfig.dashboardOverrides = {
    ...dashboardOverrides,
    visual: {
      ...visualOverrides,
      showLabel,
      label: {
        ...nestedLabel,
        visible: showLabel,
      },
    },
  };
}

function rectDistance(component: DashboardComponentLike, rect: readonly [number, number, number, number]): number {
  return Math.abs(Number(component.x || 0) - rect[0])
    + Math.abs(Number(component.y || 0) - rect[1])
    + Math.abs(Number(component.sizeX || 0) - rect[2])
    + Math.abs(Number(component.sizeY || 0) - rect[3]);
}

function rectAffinity(component: DashboardComponentLike, slot: LayoutSlot): number {
  const rects = [slot.rect, ...(slot.affinityRects || [])];
  const nearest = Math.min(...rects.map((rect) => rectDistance(component, rect)));
  return Math.max(0, 80 - nearest * 2);
}

function isPlacedOnLayoutSlot(component: DashboardComponentLike, slots: readonly LayoutSlot[]): boolean {
  return slots.some((slot) => [slot.rect, ...(slot.affinityRects || [])].some((rect) => rectDistance(component, rect) <= 4));
}

function identityKey(component: DashboardComponentLike): string {
  const ref = component.viewConfig?.sourceRef || {};
  const refKey = [
    ref.kind,
    ref.analysisTableId,
    ref.chartAssetId,
    ref.analysisStepId,
    ref.sourceFingerprint,
  ].filter(Boolean).join(':');
  if (refKey) return refKey;
  return [
    component.innerType || component.componentType || 'component',
    chartTypeOf(component),
    titleOf(component),
  ].join(':');
}

function componentKeys(component: DashboardComponentLike): string[] {
  return [component.id, component.componentCode]
    .map((value) => String(value || '').trim())
    .filter((value, index, values) => Boolean(value) && values.indexOf(value) === index);
}

function analysisSourceKey(component: DashboardComponentLike): string {
  const viewConfig = component.viewConfig || {};
  const sourceRef = viewConfig.sourceRef || {};
  const analysisTableId = String(viewConfig.analysisTableId || sourceRef.analysisTableId || '').trim();
  const chartAssetId = String(sourceRef.chartAssetId || '').trim();
  const analysisStepId = String(viewConfig.analysisStepId || sourceRef.analysisStepId || '').trim();
  const sourceFingerprint = String(sourceRef.sourceFingerprint || viewConfig.sourceFingerprint || '').trim();
  if (!analysisTableId) return '';
  return [analysisTableId, chartAssetId || analysisStepId || sourceFingerprint].filter(Boolean).join(':');
}

type FilterSource = {
  sourceType?: string;
  sourceId?: string;
};

function componentFilterSource(component: DashboardComponentLike): FilterSource {
  const viewConfig = component.viewConfig || {};
  const sourceRef = viewConfig.sourceRef || {};
  const analysisTableId = String(viewConfig.analysisTableId || sourceRef.analysisTableId || '').trim();
  if (analysisTableId) return { sourceType: 'analysis', sourceId: analysisTableId };
  const datasetId = String(viewConfig.datasetId || sourceRef.datasetId || '').trim();
  if (datasetId) return { sourceType: 'dataset', sourceId: datasetId };
  return {};
}

function filterSourceScopeKey(source: FilterSource): string {
  return source.sourceType && source.sourceId ? `${source.sourceType}:${source.sourceId}` : '';
}

function mappingField(mapping: Record<string, any> | undefined): string {
  return String(mapping?.field || '').trim();
}

function remapFilterTargets<T extends DashboardComponentLike>(
  filter: T,
  visibleComponents: T[],
  sourceComponents: T[],
): T {
  if (!filter.filterConfig || typeof filter.filterConfig !== 'object') return filter;
  const next = clonePlain(filter);
  const config = { ...(next.filterConfig as Record<string, any>) };
  const originalMappings = Array.isArray(config.targetMappings) ? config.targetMappings : [];
  const originalTargetIds = new Set<string>([
    ...(Array.isArray(config.linkageTargets) ? config.linkageTargets : []),
    ...originalMappings.map((mapping: any) => mapping?.componentId),
  ].map((value) => String(value || '').trim()).filter(Boolean));
  if (originalTargetIds.size === 0) return next;

  const sourceById = new Map<string, T>();
  for (const component of sourceComponents) {
    for (const key of componentKeys(component)) sourceById.set(key, component);
  }
  const sourceKeyToMappings = new Map<string, Array<Record<string, any>>>();
  const sourceScopeToMappings = new Map<string, Array<Record<string, any>>>();
  for (const mapping of originalMappings) {
    const target = componentKeys({ id: mapping?.componentId }).map((key) => sourceById.get(key)).find(Boolean);
    const sourceKey = target ? analysisSourceKey(target) : '';
    const targetSource = target ? componentFilterSource(target) : {};
    const mappingSource = {
      sourceType: String(mapping?.sourceType || targetSource.sourceType || '').trim(),
      sourceId: String(mapping?.sourceId || targetSource.sourceId || '').trim(),
    };
    const sourceScope = filterSourceScopeKey(mappingSource);
    if (!mappingField(mapping)) continue;
    if (sourceKey) {
      sourceKeyToMappings.set(sourceKey, [...(sourceKeyToMappings.get(sourceKey) || []), mapping]);
    }
    if (sourceScope) {
      sourceScopeToMappings.set(sourceScope, [...(sourceScopeToMappings.get(sourceScope) || []), mapping]);
    }
  }

  const nextMappings: Array<Record<string, any>> = [];
  const nextTargetIds = new Set<string>();
  const nextLegacyMapping: Record<string, string> = {};
  for (const target of visibleComponents) {
    if (target === next || scoreFilter(target) > 0) continue;
    const sourceKey = analysisSourceKey(target);
    const targetSource = componentFilterSource(target);
    const sourceScope = filterSourceScopeKey(targetSource);
    const exactMapping = sourceKeyToMappings.get(sourceKey)?.find((mapping) => mappingField(mapping));
    const scopeMappings = sourceScopeToMappings.get(sourceScope) || [];
    const configuredField = String(config.field || '').trim();
    const matchingConfiguredField = configuredField
      ? scopeMappings.filter((mapping) => mappingField(mapping) === configuredField)
      : [];
    const uniqueScopeFields = new Set(scopeMappings.map(mappingField).filter(Boolean));
    const fallbackMapping = matchingConfiguredField[0]
      || (uniqueScopeFields.size === 1 ? scopeMappings[0] : undefined);
    const sourceMapping = exactMapping || fallbackMapping;
    if (!sourceMapping) continue;
    const targetId = String(target.id || target.componentCode || '').trim();
    if (!targetId || nextTargetIds.has(targetId)) continue;
    const field = mappingField(sourceMapping);
    nextTargetIds.add(targetId);
    nextLegacyMapping[targetId] = field;
    nextMappings.push({
      ...sourceMapping,
      componentId: targetId,
      ...targetSource,
      status: 'ok',
    });
  }

  if (nextMappings.length === 0) return next;
  config.linkageTargets = [...nextTargetIds];
  config.fieldMapping = nextLegacyMapping;
  config.targetMappings = nextMappings;
  next.filterConfig = config;
  return next;
}

function slotScore(component: DashboardComponentLike, slot: LayoutSlot): number {
  const semantic = slot.match(component);
  if (semantic <= 0) return -1;
  return semantic * 100 + rectAffinity(component, slot);
}

type LayoutGeometry = { x: number; y: number; sizeX: number; sizeY: number };

function hasOwn(source: Record<string, any>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(source, key);
}

function validLayoutGeometry(value: unknown): LayoutGeometry | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const source = value as Record<string, unknown>;
  const { x, y, sizeX, sizeY } = source;
  if (
    typeof x !== 'number'
    || typeof y !== 'number'
    || typeof sizeX !== 'number'
    || typeof sizeY !== 'number'
    || ![x, y, sizeX, sizeY].every(Number.isFinite)
    || x < 0
    || y < 0
    || sizeX <= 0
    || sizeY <= 0
  ) return null;
  return {
    x,
    y,
    sizeX,
    sizeY,
  };
}

function layoutOwnership(
  source: DashboardComponentLike,
  layoutMode: DashboardLayoutVariantMode,
): { geometry: LayoutGeometry | null; customized: boolean; layoutGeometries: Record<string, unknown> } {
  const legacy = source.viewConfig?.dashboardVisualOverrides || {};
  const canonical = source.viewConfig?.dashboardOverrides || {};
  const legacyGeometries = legacy.layoutGeometries && typeof legacy.layoutGeometries === 'object'
    ? legacy.layoutGeometries
    : {};
  const canonicalGeometries = canonical.layoutGeometries && typeof canonical.layoutGeometries === 'object'
    ? canonical.layoutGeometries
    : {};
  const layoutGeometries = { ...legacyGeometries, ...canonicalGeometries };
  const remembered = validLayoutGeometry(layoutGeometries[layoutMode]);
  if (remembered) return { geometry: remembered, customized: true, layoutGeometries };

  const layoutVariant = hasOwn(canonical, 'layoutVariant') ? canonical.layoutVariant : legacy.layoutVariant;
  const geometryCustomized = hasOwn(canonical, 'layoutGeometryCustomized')
    ? canonical.layoutGeometryCustomized
    : legacy.layoutGeometryCustomized;
  const current = validLayoutGeometry({
    x: source.x,
    y: source.y,
    sizeX: source.sizeX,
    sizeY: source.sizeY,
  });
  const useCurrent = Boolean(geometryCustomized && layoutVariant === layoutMode && current);
  return {
    geometry: useCurrent ? current : null,
    customized: useCurrent,
    layoutGeometries,
  };
}

function applySlotVisuals<T extends DashboardComponentLike>(
  source: T,
  slot: LayoutSlot,
  grid: number,
  layoutMode: DashboardLayoutVariantMode,
): T {
  const ownership = layoutOwnership(source, layoutMode);
  const [x, y, sizeX, sizeY] = ownership.geometry
    ? [ownership.geometry.x, ownership.geometry.y, ownership.geometry.sizeX, ownership.geometry.sizeY]
    : slot.rect;
  const px = Math.max(1, grid) * 2;
  const next = clonePlain(source);
  next.x = x;
  next.y = y;
  next.sizeX = sizeX;
  next.sizeY = sizeY;
  next.style = {
    ...(next.style || {}),
    width: sizeX * px,
    height: sizeY * px,
    backgroundColor: 'transparent',
    borderColor: 'transparent',
    boxShadow: 'none',
  };
  next.attr = { ...(next.attr || {}), isShow: true };
  next.commonBackground = {
    ...(next.commonBackground || {}),
    backgroundColor: 'transparent',
    backgroundColorSelect: false,
  };
  next.viewConfig = next.viewConfig || {};
  const restVisualOverrides = { ...(next.viewConfig.dashboardVisualOverrides || {}) };
  delete restVisualOverrides.component;
  const restDashboardOverrides = { ...(next.viewConfig.dashboardOverrides || {}) };
  delete restDashboardOverrides.component;
  const restDashboardVisual = { ...(restDashboardOverrides.visual || {}) };
  delete restDashboardVisual.component;
  next.viewConfig.dashboardVisualOverrides = {
    ...restVisualOverrides,
    themeRole: slot.role,
    layoutVariant: layoutMode,
    layoutSlot: slot.key,
    layoutGeometryCustomized: ownership.customized,
    layoutGeometries: ownership.layoutGeometries,
  };
  next.viewConfig.dashboardOverrides = {
    ...restDashboardOverrides,
    themeRole: slot.role,
    layoutVariant: layoutMode,
    layoutSlot: slot.key,
    layoutGeometryCustomized: ownership.customized,
    layoutGeometries: ownership.layoutGeometries,
    visual: {
      ...restDashboardVisual,
      themeRole: slot.role,
    },
  };
  normalizeDashboardLabelVisibility(next);
  if (chartTypeOf(next) === 'combo' || chartTypeOf(next) === 'bar' || chartTypeOf(next) === 'line') {
    next.viewConfig.showGridLines = true;
    next.viewConfig.softenAxisLines = true;
    next.viewConfig.roundedBars = true;
  }
  return next;
}

function hideComponent<T extends DashboardComponentLike>(source: T): T {
  const next = clonePlain(source);
  next.attr = { ...(next.attr || {}), isShow: false };
  return next;
}

function preserveUnmatchedComponent<T extends DashboardComponentLike>(
  source: T,
  layoutMode: DashboardLayoutVariantMode,
  grid: number,
): T {
  const next = clonePlain(source);
  const ownership = layoutOwnership(source, layoutMode);
  if (ownership.geometry) {
    next.x = ownership.geometry.x;
    next.y = ownership.geometry.y;
    next.sizeX = ownership.geometry.sizeX;
    next.sizeY = ownership.geometry.sizeY;
  }
  next.attr = { ...(next.attr || {}), isShow: true };
  next.style = {
    ...(next.style || {}),
    width: Number(next.sizeX) * Math.max(1, grid) * 2,
    height: Number(next.sizeY) * Math.max(1, grid) * 2,
    backgroundColor: 'transparent',
    borderColor: 'transparent',
    boxShadow: 'none',
  };
  next.commonBackground = {
    ...(next.commonBackground || {}),
    backgroundColor: 'transparent',
    backgroundColorSelect: false,
  };
  next.viewConfig = next.viewConfig || {};
  const restVisualOverrides = { ...(next.viewConfig.dashboardVisualOverrides || {}) };
  delete restVisualOverrides.component;
  delete restVisualOverrides.layoutSlot;
  const restDashboardOverrides = { ...(next.viewConfig.dashboardOverrides || {}) };
  delete restDashboardOverrides.component;
  delete restDashboardOverrides.layoutSlot;
  const restDashboardVisual = { ...(restDashboardOverrides.visual || {}) };
  delete restDashboardVisual.component;
  next.viewConfig.dashboardVisualOverrides = {
    ...restVisualOverrides,
    themeRole: restVisualOverrides.themeRole || 'panel',
    layoutVariant: layoutMode,
    layoutGeometryCustomized: ownership.customized,
    layoutGeometries: ownership.layoutGeometries,
  };
  next.viewConfig.dashboardOverrides = {
    ...restDashboardOverrides,
    themeRole: restDashboardOverrides.themeRole || 'panel',
    layoutVariant: layoutMode,
    layoutGeometryCustomized: ownership.customized,
    layoutGeometries: ownership.layoutGeometries,
    visual: {
      ...restDashboardVisual,
      themeRole: restDashboardOverrides.themeRole || 'panel',
    },
  };
  normalizeDashboardLabelVisibility(next);
  return next;
}

function selectSlotComponents<T extends DashboardComponentLike>(
  components: T[],
  slots: readonly LayoutSlot[],
): Array<{ slot: LayoutSlot; component: T }> {
  const selectedIndexes = new Set<number>();
  const selectedIdentities = new Set<string>();
  const selections: Array<{ slot: LayoutSlot; component: T; index: number }> = [];

  for (const slot of slots) {
    let best: { index: number; component: T; score: number } | null = null;
    for (let index = 0; index < components.length; index += 1) {
      const component = components[index];
      if (selectedIndexes.has(index)) continue;
      const key = identityKey(component);
      if (selectedIdentities.has(key)) continue;
      const score = slotScore(component, slot);
      if (score < 0) continue;
      if (!best || score > best.score) best = { index, component, score };
    }
    if (!best) continue;
    selectedIndexes.add(best.index);
    selectedIdentities.add(identityKey(best.component));
    selections.push({ slot, component: best.component, index: best.index });
  }

  return selections.map(({ slot, component }) => ({ slot, component }));
}

function competesWithSelectedLayoutSlot(
  component: DashboardComponentLike,
  selectedSlots: readonly LayoutSlot[],
): boolean {
  return selectedSlots.some((slot) => slotScore(component, slot) > 0);
}

export function applyDashboardLayoutVariant<T extends DashboardComponentLike>(input: {
  layoutMode?: DashboardLayoutVariantMode | string | null;
  components?: T[];
  canvasStyle?: { grid?: number } | null;
}): { components: T[] } {
  const components = (input.components || []).map((component) => clonePlain(component));
  const layoutMode: DashboardLayoutVariantMode = input.layoutMode === 'business' ? 'business' : 'commandScreen';
  const slots = layoutMode === 'business' ? BUSINESS_SLOTS : COMMAND_SLOTS;
  const oppositeSlots = layoutMode === 'business' ? COMMAND_SLOTS : BUSINESS_SLOTS;
  const grid = Number(input.canvasStyle?.grid || 10) || 10;
  const selections = selectSlotComponents(components, slots);
  const selectedSlots = selections.map(({ slot }) => slot);
  const selectedIds = new Map(selections.map(({ component, slot }) => [String(component.id || component.componentCode), slot]));
  const selectedComponentIds = new Set(selectedIds.keys());
  const selectedIdentityKeys = new Set(selections.map(({ component }) => identityKey(component)));

  const positionedComponents = [
      ...selections.map(({ component, slot }) => applySlotVisuals(component, slot, grid, layoutMode)),
      ...components
        .filter((component) => !selectedComponentIds.has(String(component.id || component.componentCode)))
        .map((component) => selectedIdentityKeys.has(identityKey(component))
          || isPlacedOnLayoutSlot(component, oppositeSlots)
          || competesWithSelectedLayoutSlot(component, selectedSlots)
          ? hideComponent(component)
          : preserveUnmatchedComponent(component, layoutMode, grid)),
  ] as T[];
  const visibleComponents = positionedComponents.filter((component) => component.attr?.isShow !== false);
  const remappedComponents = positionedComponents.map((component) =>
    scoreFilter(component) > 0
      ? remapFilterTargets(component, visibleComponents, components)
      : component,
  ) as T[];
  return { components: remappedComponents };
}

export function visibleDashboardLayoutComponents<T extends DashboardComponentLike>(components: T[]): T[] {
  return components.filter((component) => component.attr?.isShow !== false);
}

function normalizeLayoutPages(
  pages: DashboardLayoutPageLike[] | undefined,
): Array<{ id: string; name: string; order: number }> {
  return (pages || [])
    .filter((page) => String(page?.id || '').trim())
    .map((page, index) => ({
      id: String(page.id),
      name: String(page.name || ''),
      order: Number.isFinite(Number(page.order)) ? Number(page.order) : index + 1,
    }))
    .sort((a, b) => a.order - b.order);
}

function selectedLayoutVariantComponents<T extends DashboardComponentLike>(
  components: T[],
  layoutMode: DashboardLayoutVariantMode,
): T[] {
  return visibleDashboardLayoutComponents(components).filter((component) => {
    const legacy = component.viewConfig?.dashboardVisualOverrides || {};
    const canonical = component.viewConfig?.dashboardOverrides || {};
    const layoutVariant = hasOwn(canonical, 'layoutVariant') ? canonical.layoutVariant : legacy.layoutVariant;
    const layoutSlot = hasOwn(canonical, 'layoutSlot') ? canonical.layoutSlot : legacy.layoutSlot;
    return layoutVariant === layoutMode && typeof layoutSlot === 'string' && layoutSlot;
  });
}

export function selectDashboardLayoutPageId(input: {
  layoutMode?: DashboardLayoutVariantMode | string | null;
  components?: DashboardComponentLike[];
  pages?: DashboardLayoutPageLike[];
  currentPageId?: string | null;
}): string | undefined {
  const pages = normalizeLayoutPages(input.pages);
  if (pages.length === 0) return undefined;

  const layoutMode: DashboardLayoutVariantMode = input.layoutMode === 'business' ? 'business' : 'commandScreen';
  const visibleComponents = visibleDashboardLayoutComponents(input.components || []);
  const layoutComponents = selectedLayoutVariantComponents(visibleComponents, layoutMode);
  const countComponents = layoutComponents.length > 0 ? layoutComponents : visibleComponents;
  const pageIds = new Set(pages.map((page) => page.id));
  const counts = new Map<string, number>();
  for (const component of countComponents) {
    const pageId = String(component.pageId || pages[0].id);
    if (!pageIds.has(pageId)) continue;
    counts.set(pageId, (counts.get(pageId) || 0) + 1);
  }

  const preferredName = layoutMode === 'business'
    ? /业务|常规|经营|页面\s*2|page\s*2/i
    : /大屏|指挥|驾驶舱|页面\s*1|page\s*1/i;
  const preferredPage = pages.find((page) => preferredName.test(page.name));
  if (preferredPage && (counts.get(preferredPage.id) || 0) > 0) return preferredPage.id;

  const maxVisible = Math.max(0, ...pages.map((page) => counts.get(page.id) || 0));
  if (maxVisible <= 0) {
    return pageIds.has(String(input.currentPageId || '')) ? String(input.currentPageId) : pages[0].id;
  }

  const candidates = pages.filter((page) => (counts.get(page.id) || 0) === maxVisible);
  const current = String(input.currentPageId || '');
  if (candidates.some((page) => page.id === current)) return current;
  return candidates[0]?.id || pages[0].id;
}

export function materializeDashboardLayoutVariant<T extends DashboardComponentLike>(input: {
  layoutMode?: DashboardLayoutVariantMode | string | null;
  components?: T[];
  canvasStyle?: { grid?: number } | null;
  pages?: DashboardLayoutPageLike[];
  currentPageId?: string | null;
}): { components: T[]; pageId?: string } {
  const layoutMode: DashboardLayoutVariantMode = input.layoutMode === 'business' ? 'business' : 'commandScreen';
  const applied = applyDashboardLayoutVariant({
    layoutMode,
    components: input.components || [],
    canvasStyle: input.canvasStyle,
  });
  const pageId = selectDashboardLayoutPageId({
    layoutMode,
    components: applied.components,
    pages: input.pages,
    currentPageId: input.currentPageId,
  });
  if (!pageId) return { components: applied.components };

  const components = applied.components.map((component) => {
    if (!selectedLayoutVariantComponents([component], layoutMode).length) return component;
    return { ...component, pageId };
  }) as T[];
  return { components, pageId };
}
