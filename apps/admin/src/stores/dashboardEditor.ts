import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import type {
  EditorComponent,
  CanvasStyle,
  DashboardPage,
  DashboardConfigSaveResult,
  DashboardLayoutMode,
} from '@/types/dashboard-center';
import { DEFAULT_NEW_DASHBOARD_THEME_ID } from '@sanqingqi/schemas';
import type { DashboardRenderTokens, DashboardRevisionContext } from '@sanqingqi/schemas';
import { deepCopy, generateId } from './utils';
import {
  mergeAnalysisOwnedComponentDefinitions,
  type DashboardComponentDefinitionFragment,
} from '@/composables/useDashboardLiveSync';
import {
  nextDrillState,
  trimDrillState,
  type ChartSelection,
  type DrillState,
} from '@shared/dashboardInteractions';
import {
  buildDashboardRuntimePayload,
  toggleActiveChartSelection,
  createDashboardComponentIndex,
  resolveDashboardComponentId,
  runtimeFiltersForComponent,
} from '@shared/dashboardRuntime';
import {
  applyDashboardTheme,
  getDashboardTheme,
  resolveDashboardThemeRuntime,
} from '@shared/dashboardThemes';
import { normalizeDashboardCanvasStyleForLayout } from '@shared/dashboardPreviewLayout';
import {
  applyDashboardBeautifyPreset as applyDashboardBeautifyPresetToConfig,
  type DashboardBeautifyPresetId,
} from '@shared/dashboardBeautify';
import {
  materializeDashboardLayoutVariant,
  selectDashboardLayoutPageId,
  visibleDashboardLayoutComponents,
} from '@shared/dashboardLayoutVariants';
import { dashboardFilterValueKey } from '@shared/dashboardFilterLinkage';
import {
  DEFAULT_LAYOUT_THEME_IDS,
  applyDashboardLayoutVisualState,
  captureDashboardLayoutVisualState,
  rememberDashboardLayoutVisualState,
} from './dashboardLayoutVisualState';

// --- 默认画布样式 ---
const DEFAULT_CANVAS: CanvasStyle = {
  width: 1920,
  height: 1080,
  scale: 1,
  layoutMode: 'commandScreen',
  backgroundColor: '#f2f6fd',
  backgroundImage: null,
  grid: 10,
  themeId: DEFAULT_NEW_DASHBOARD_THEME_ID,
  themeVersion: 1,
};

// --- 默认组件样式 ---
const DEFAULT_STYLE = {
  width: 400,
  height: 300,
  rotate: 0,
  opacity: 1,
  borderRadius: 2,
  borderWidth: 1,
  borderStyle: 'solid',
  borderColor: '#eef1f4',
  backgroundColor: '#ffffff',
  backgroundImage: null,
  boxShadow: 'none',
  fontSize: 14,
  color: '#262626',
  fontWeight: 'normal',
  textAlign: 'left',
};

const PREVIEW_SNAPSHOT_TTL = 5 * 60 * 1000;
const PREVIEW_SNAPSHOT_STORAGE_KEY = 'dashboard-preview-snapshots';
type PreviewSnapshot = {
  updatedAt: number;
  components: Record<string, unknown>;
};

type DashboardThemeSnapshot = {
  themeId: string;
  themeVersion: number;
  canvasStyle: CanvasStyle;
  themeSnapshot: DashboardRenderTokens;
  componentVisuals: Record<string, {
    style: EditorComponent['style'];
    commonBackground: EditorComponent['commonBackground'];
    customStyle: Record<string, unknown>;
    dashboardVisualOverrides?: Record<string, unknown>;
    yFields?: EditorComponent['viewConfig'] extends infer V ? unknown : never;
    barMeasures?: unknown;
    lineMeasures?: unknown;
    metricItems?: unknown;
    showGridLines?: boolean;
    softenAxisLines?: boolean;
    roundedBars?: boolean;
    barRadius?: number;
  }>;
};

function createDefaultPage(): DashboardPage {
  return { id: 'page_1', name: '页面1', order: 1 };
}

function normalizePages(
  savedPages: DashboardPage[] | null | undefined,
  components: EditorComponent[],
): DashboardPage[] {
  const pageMap = new Map<string, DashboardPage>();
  const addPage = (page: Partial<DashboardPage>, fallbackIndex: number) => {
    const id = (page.id || '').trim() || 'page_' + fallbackIndex;
    if (!id || pageMap.has(id)) return;
    const order = Number.isFinite(page.order) ? Number(page.order) : pageMap.size + 1;
    pageMap.set(id, {
      id,
      name: (page.name || '').trim() || '页面' + order,
      order,
    });
  };

  if (savedPages && savedPages.length > 0) {
    savedPages.forEach((page, index) => addPage(page, index + 1));
  }

  if (!pageMap.has('page_1')) {
    addPage(createDefaultPage(), 1);
  }

  components.forEach((component) => {
    if (component.pageId) addPage({ id: component.pageId }, pageMap.size + 1);
  });

  return [...pageMap.values()]
    .sort((a, b) => a.order - b.order)
    .map((page, index) => ({
      ...page,
      name: page.name || '页面' + (index + 1),
      order: index + 1,
    }));
}

// --- Snapshot 系统 ---
function createSnapshot(
  components: EditorComponent[],
  canvasStyle: CanvasStyle,
  pages: DashboardPage[],
  currentPageId: string,
): string {
  return JSON.stringify({
    components: deepCopy(components),
    canvasStyle: deepCopy(canvasStyle),
    pages: deepCopy(pages),
    currentPageId,
  });
}

function serializableComponent(component: EditorComponent): Record<string, unknown> {
  const {
    previewData: _previewData,
    previewPending: _previewPending,
    ...rest
  } = component as EditorComponent & Record<string, unknown>;
  return rest;
}

function createBusinessSnapshot(
  components: EditorComponent[],
  canvasStyle: CanvasStyle,
  pages: DashboardPage[],
  currentPageId: string,
  dashboardName: string,
): string {
  return JSON.stringify({
    components: components.map(serializableComponent),
    canvasStyle: deepCopy(canvasStyle),
    pages: deepCopy(pages),
    currentPageId,
    dashboardName,
  });
}

function mergeDashboardVisualOverrides(
  base: Record<string, any> | null | undefined,
  patch: Record<string, any>,
): Record<string, any> {
  const next = deepCopy(base || {});
  Object.entries(patch || {}).forEach(([key, value]) => {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      next[key] = {
        ...(next[key] && typeof next[key] === 'object' && !Array.isArray(next[key]) ? next[key] : {}),
        ...deepCopy(value),
      };
    } else {
      next[key] = value;
    }
  });
  return next;
}

export const useDashboardEditorStore = defineStore('dashboardEditor', () => {
  // ========== State ==========
  const editMode = ref<'edit' | 'preview'>('edit');
  const dashboardId = ref<string>('');
  const dashboardName = ref<string>('');
  const configRevision = ref<string>('1');
  const journalRevision = ref<string>('0');
  const revisionEtag = ref<string | undefined>(undefined);
  const baselineSnapshot = ref<string>('');
  const remoteConfigConflict = ref(false);

  // 画布样式
  const canvasStyle = ref<CanvasStyle>(deepCopy(DEFAULT_CANVAS));
  const themeId = ref<string>(DEFAULT_NEW_DASHBOARD_THEME_ID);
  const themeVersion = ref(1);
  const themeSnapshot = ref<DashboardRenderTokens>(deepCopy(getDashboardTheme(DEFAULT_NEW_DASHBOARD_THEME_ID).tokens));
  const themeTrialSnapshot = ref<DashboardThemeSnapshot | null>(null);

  // 组件数据
  const componentData = ref<EditorComponent[]>([]);
  const pages = ref<DashboardPage[]>([createDefaultPage()]);
  const currentPageId = ref<string>('page_1');

  // 筛选器当前值 (key: filterComponentId, value: selected value)
  const filterValues = ref<Record<string, unknown>>({});
  const chartSelections = ref<Record<string, ChartSelection | undefined>>({});
  const drillStates = ref<Record<string, DrillState | undefined>>({});
  const previewSnapshots = ref<Record<string, PreviewSnapshot>>({});

  // 当前选中
  const curComponent = ref<EditorComponent | null>(null);
  const curComponentIndex = ref<number>(-1);
  const isClickComponent = ref(false);
  const batchOptStatus = ref(false);
  const curBatchOptComponents = ref<string[]>([]);

  // 隐藏组件
  const hiddenListStatus = ref(false);
  const lastHiddenComponent = ref<EditorComponent[]>([]);

  // Undo/Redo
  const snapshotIndex = ref(-1);
  const snapshotData = ref<string[]>([]);
  const maxSnapshot = 50;

  // ========== Computed ==========
  const canUndo = computed(() => snapshotIndex.value > 0);
  const canRedo = computed(() => snapshotIndex.value < snapshotData.value.length - 1);
  const isDirty = computed(() =>
    Boolean(baselineSnapshot.value) &&
    createBusinessSnapshot(componentData.value, canvasStyle.value, pages.value, currentPageId.value, dashboardName.value) !== baselineSnapshot.value
  );
  const currentPage = computed(() => pages.value.find((page) => page.id === currentPageId.value) || pages.value[0]);
  const activeLayoutComponents = computed(() => visibleDashboardLayoutComponents(componentData.value));
  const currentPageComponents = computed(() =>
    activeLayoutComponents.value.filter((component) => (component.pageId || 'page_1') === currentPageId.value)
  );
  const runtimeComponentIndex = computed(() => createDashboardComponentIndex(activeLayoutComponents.value as any));
  const runtimePayload = computed(() => buildDashboardRuntimePayload({
    components: activeLayoutComponents.value as any,
    currentPageId: currentPageId.value,
    filterValues: filterValues.value,
    chartSelections: chartSelections.value,
    drillStates: drillStates.value,
  }));

  function loadPreviewSnapshots() {
    if (typeof sessionStorage === 'undefined') return;
    try {
      const saved = JSON.parse(sessionStorage.getItem(PREVIEW_SNAPSHOT_STORAGE_KEY) || '{}');
      if (saved && typeof saved === 'object') previewSnapshots.value = saved;
    } catch {
      previewSnapshots.value = {};
    }
  }

  function persistPreviewSnapshots() {
    if (typeof sessionStorage === 'undefined') return;
    try {
      sessionStorage.setItem(PREVIEW_SNAPSHOT_STORAGE_KEY, JSON.stringify(previewSnapshots.value));
    } catch {
      previewSnapshots.value = {};
    }
  }

  function rememberPreviewSnapshot(targetDashboardId: string, preview: any) {
    if (!targetDashboardId || !Array.isArray(preview?.components)) return;
    const components: Record<string, unknown> = {};
    preview.components.forEach((item: any) => {
      [item?.id, item?.componentCode, item?.componentId].filter(Boolean).forEach((key) => {
        components[String(key)] = deepCopy(item);
      });
    });
    const previous = previewSnapshots.value[targetDashboardId];
    previewSnapshots.value = {
      ...previewSnapshots.value,
      [targetDashboardId]: {
        updatedAt: Date.now(),
        components: { ...(previous?.components || {}), ...components },
      },
    };
    persistPreviewSnapshots();
  }

  function getPreviewSnapshot(targetDashboardId: string, componentId: string) {
    const snapshot = previewSnapshots.value[targetDashboardId];
    if (!snapshot || Date.now() - snapshot.updatedAt > PREVIEW_SNAPSHOT_TTL) return null;
    return deepCopy(snapshot.components[componentId] || null);
  }

  loadPreviewSnapshots();

  // ========== Snapshot Actions ==========
  function recordSnapshot() {
    if (themeTrialSnapshot.value) return;
    // 清除当前位置之后的快照
    snapshotData.value = snapshotData.value.slice(0, snapshotIndex.value + 1);
    // 添加新快照
    snapshotData.value.push(createSnapshot(componentData.value, canvasStyle.value, pages.value, currentPageId.value));
    // 限制数量
    if (snapshotData.value.length > maxSnapshot) {
      snapshotData.value.shift();
    }
    snapshotIndex.value = snapshotData.value.length - 1;
  }

  function captureBusinessSnapshot() {
    return createBusinessSnapshot(componentData.value, canvasStyle.value, pages.value, currentPageId.value, dashboardName.value);
  }

  function replaceBaselineSnapshot(snapshot: string = captureBusinessSnapshot()) {
    baselineSnapshot.value = snapshot;
    remoteConfigConflict.value = false;
  }

  function setRevisionContext(revision: Partial<DashboardRevisionContext> | null | undefined, etag?: string) {
    if (!revision) return;
    if (revision.dashboardConfigRevision) configRevision.value = revision.dashboardConfigRevision;
    if (revision.journalRevision) journalRevision.value = revision.journalRevision;
    if (etag) revisionEtag.value = etag;
  }

  function setRevisionEtag(etag: string | undefined) {
    revisionEtag.value = etag;
  }

  function markSavedRevision(result: DashboardConfigSaveResult, savedBusinessSnapshot: string = captureBusinessSnapshot()) {
    if (result.configRevision) configRevision.value = result.configRevision;
    if (result.journalRevision) journalRevision.value = result.journalRevision;
    replaceBaselineSnapshot(savedBusinessSnapshot);
  }

  function markRemoteConfigConflict(revision?: Partial<DashboardRevisionContext> | null) {
    remoteConfigConflict.value = true;
    if (revision?.journalRevision) journalRevision.value = revision.journalRevision;
  }

  function resetRevisionState() {
    configRevision.value = '1';
    journalRevision.value = '0';
    revisionEtag.value = undefined;
    baselineSnapshot.value = '';
    remoteConfigConflict.value = false;
  }

  function undo() {
    if (!canUndo.value) return;
    snapshotIndex.value--;
    restoreSnapshot();
  }

  function redo() {
    if (!canRedo.value) return;
    snapshotIndex.value++;
    restoreSnapshot();
  }

  function restoreSnapshot() {
    const snap = JSON.parse(snapshotData.value[snapshotIndex.value]);
    componentData.value = snap.components;
    canvasStyle.value = snap.canvasStyle;
    syncThemeSnapshot(canvasStyle.value.themeId || DEFAULT_LAYOUT_THEME_IDS[canvasStyle.value.layoutMode || 'commandScreen']);
    if (Array.isArray(snap.pages) && snap.pages.length > 0) {
      pages.value = snap.pages;
      currentPageId.value = snap.currentPageId && pages.value.some((page) => page.id === snap.currentPageId)
        ? snap.currentPageId
        : pages.value[0].id;
    }
    curComponent.value = null;
    curComponentIndex.value = -1;
  }

  // ========== Component Actions ==========
  function addComponent(comp: EditorComponent) {
    comp.pageId = currentPageId.value || 'page_1';
    componentData.value.push(comp);
    recordSnapshot();
    setCurComponent({ component: comp, index: componentData.value.length - 1 });
  }

  function addPage() {
    const nextOrder = pages.value.length + 1;
    const page: DashboardPage = { id: generateId(), name: '页面' + nextOrder, order: nextOrder };
    pages.value.push(page);
    currentPageId.value = page.id;
    curComponent.value = null;
    curComponentIndex.value = -1;
    recordSnapshot();
  }

  function switchPage(pageId: string) {
    if (!pages.value.some((page) => page.id === pageId)) return;
    currentPageId.value = pageId;
    curComponent.value = null;
    curComponentIndex.value = -1;
  }

  function renamePage(pageId: string, name: string) {
    const page = pages.value.find((item) => item.id === pageId);
    if (!page) return;
    page.name = name || page.name;
    recordSnapshot();
  }

  function removePage(pageId: string) {
    if (pages.value.length <= 1) return;
    const idx = pages.value.findIndex((page) => page.id === pageId);
    if (idx < 0) return;
    const removed = pages.value[idx];
    const fallback = pages.value[idx - 1] || pages.value[idx + 1] || pages.value[0];
    componentData.value = componentData.value.filter((component) => (component.pageId || 'page_1') !== removed.id);
    pages.value.splice(idx, 1);
    pages.value.forEach((page, index) => {
      page.order = index + 1;
      if (!page.name) page.name = '页面' + (index + 1);
    });
    currentPageId.value = fallback.id;
    curComponent.value = null;
    curComponentIndex.value = -1;
    recordSnapshot();
  }

  function moveComponentToPage(componentId: string, pageId: string) {
    if (!pages.value.some((page) => page.id === pageId)) return;
    const comp = componentData.value.find((item) => item.id === componentId);
    if (!comp) return;
    comp.pageId = pageId;
    if (curComponent.value?.id === componentId && pageId !== currentPageId.value) {
      curComponent.value = null;
      curComponentIndex.value = -1;
    }
    recordSnapshot();
  }

  function removeComponent(id: string) {
    const idx = componentData.value.findIndex(c => c.id === id);
    if (idx > -1) {
      componentData.value.splice(idx, 1);
      if (curComponent.value?.id === id) {
        curComponent.value = null;
        curComponentIndex.value = -1;
      }
      recordSnapshot();
    }
  }

  function removeComponentsByIds(ids: string[]) {
    const removeIds = new Set(ids.map((id) => String(id || '').trim()).filter(Boolean));
    if (removeIds.size === 0) return;
    const before = componentData.value.length;
    componentData.value = componentData.value.filter((component) => !removeIds.has(component.id));
    if (componentData.value.length === before) return;
    if (curComponent.value && removeIds.has(curComponent.value.id)) {
      curComponent.value = null;
      curComponentIndex.value = -1;
    }
    recordSnapshot();
  }

  function applyCurrentLayoutVariantToComponents() {
    const layoutVariant = materializeDashboardLayoutVariant({
      layoutMode: canvasStyle.value.layoutMode,
      components: componentData.value,
      canvasStyle: canvasStyle.value,
      pages: pages.value,
      currentPageId: currentPageId.value,
    });
    componentData.value = layoutVariant.components as EditorComponent[];
    if (layoutVariant.pageId) currentPageId.value = layoutVariant.pageId;
  }

  function mergeAnalysisDefinitions(fragments: DashboardComponentDefinitionFragment[]) {
    const result = mergeAnalysisOwnedComponentDefinitions(componentData.value, fragments);
    if (result.changedIds.length === 0) return;
    const selectedId = curComponent.value?.id;
    componentData.value = result.components as EditorComponent[];
    applyCurrentLayoutVariantToComponents();
    if (selectedId) {
      const selectedIndex = componentData.value.findIndex((component) => component.id === selectedId);
      curComponent.value = selectedIndex >= 0 ? componentData.value[selectedIndex] : null;
      curComponentIndex.value = selectedIndex;
    }
    recordSnapshot();
  }

  function setCurComponent({ component, index }: { component: EditorComponent | null; index?: number }) {
    curComponent.value = component;
    curComponentIndex.value = index ?? -1;
  }

  function updateComponentStyle(id: string, style: Partial<EditorComponent['style']>) {
    const comp = componentData.value.find(c => c.id === id);
    if (comp) {
      Object.assign(comp.style, style);
      recordSnapshot();
    }
  }

  function updateComponentPosition(id: string, pos: { x?: number; y?: number; sizeX?: number; sizeY?: number }) {
    const comp = componentData.value.find(c => c.id === id);
    if (comp) {
      Object.assign(comp, pos);
      comp.style.width = (pos.sizeX ?? comp.sizeX) * canvasStyle.value.grid * 2;
      comp.style.height = (pos.sizeY ?? comp.sizeY) * canvasStyle.value.grid * 2;
    }
  }

  function commitComponentTransform(
    id: string,
    start: { x: number; y: number; sizeX: number; sizeY: number },
  ): boolean {
    const comp = componentData.value.find((component) => component.id === id);
    if (!comp) return false;
    const changed = comp.x !== start.x
      || comp.y !== start.y
      || comp.sizeX !== start.sizeX
      || comp.sizeY !== start.sizeY;
    if (!changed) return false;
    const viewConfig = comp.viewConfig || ({} as NonNullable<EditorComponent['viewConfig']>);
    if (!comp.viewConfig) comp.viewConfig = viewConfig;
    const visualOverrides = viewConfig.dashboardVisualOverrides || {};
    const dashboardOverrides = viewConfig.dashboardOverrides || {};
    const layoutMode = canvasStyle.value.layoutMode === 'business' ? 'business' : 'commandScreen';
    const geometry = { x: comp.x, y: comp.y, sizeX: comp.sizeX, sizeY: comp.sizeY };
    const layoutGeometries = {
      ...(visualOverrides.layoutGeometries || {}),
      ...(dashboardOverrides.layoutGeometries || {}),
      [layoutMode]: geometry,
    };
    viewConfig.dashboardVisualOverrides = {
      ...visualOverrides,
      layoutVariant: layoutMode,
      layoutGeometryCustomized: true,
      layoutGeometries,
    };
    viewConfig.dashboardOverrides = {
      ...dashboardOverrides,
      layoutVariant: layoutMode,
      layoutGeometryCustomized: true,
      layoutGeometries,
    };
    recordSnapshot();
    return true;
  }

  function moveComponentLayer(id: string, direction: -1 | 1) {
    const currentIndex = componentData.value.findIndex((component) => component.id === id);
    if (currentIndex < 0) return;
    const targetIndex = Math.min(
      componentData.value.length - 1,
      Math.max(0, currentIndex + direction),
    );
    if (targetIndex === currentIndex) return;
    const [component] = componentData.value.splice(currentIndex, 1);
    componentData.value.splice(targetIndex, 0, component);
    if (curComponent.value?.id === id) curComponentIndex.value = targetIndex;
    recordSnapshot();
  }

  function setFilterValue(filter: EditorComponent | string, value: unknown) {
    const valueKey = typeof filter === 'string' ? filter : dashboardFilterValueKey(filter as any);
    if (!valueKey) return;
    filterValues.value = { ...filterValues.value, [valueKey]: value };
  }

  function selectChartDataPoint(componentId: string, field: string, value: unknown) {
    chartSelections.value = toggleActiveChartSelection(chartSelections.value, componentId, field, value);
  }

  function drillChart(componentId: string, value: unknown) {
    const component = componentData.value.find((item) => item.id === componentId || item.componentCode === componentId);
    if (!component) return;
    const nextState = nextDrillState(component as any, drillStates.value[componentId], value);
    drillStates.value = { ...drillStates.value, [componentId]: nextState };
  }

  function setDrillPathLength(componentId: string, pathLength: number) {
    drillStates.value = { ...drillStates.value, [componentId]: trimDrillState(drillStates.value[componentId], pathLength) };
  }

  function clearDashboardInteractions() {
    chartSelections.value = {};
    drillStates.value = {};
  }

  function clearDashboardInteractionSource(componentId: string) {
    chartSelections.value = { ...chartSelections.value, [componentId]: undefined };
    drillStates.value = { ...drillStates.value, [componentId]: undefined };
  }

  function buildInteractionPayload() {
    return {
      interactionFilters: runtimePayload.value.interactionFilters,
      drillStates: runtimePayload.value.drillStates,
    };
  }

  function buildRuntimePayload() {
    return {
      filters: runtimePayload.value.filters,
      ...buildInteractionPayload(),
    };
  }

  function getInteractionFiltersForChart(chartId: string): Array<{ field: string; operator: string; value: unknown }> {
    const componentId = resolveDashboardComponentId(runtimeComponentIndex.value, chartId);
    return componentId
      ? (runtimePayload.value.interactionFilters[componentId] || [])
      : [];
  }

  function getActiveFiltersForChart(chartId: string): Array<{ field: string; operator: string; value: unknown }> {
    const componentId = resolveDashboardComponentId(runtimeComponentIndex.value, chartId);
    return componentId
      ? (runtimePayload.value.filters[componentId] || [])
      : [];
  }

  function getRuntimeFiltersForChart(chartId: string): Array<{ field: string; operator: string; value: unknown }> {
    return runtimeFiltersForComponent(runtimePayload.value, chartId, runtimeComponentIndex.value);
  }

  function setCanvasStyle(style: Partial<CanvasStyle>) {
    const { layoutMode, ...nextStyle } = style;
    if (layoutMode && layoutMode !== canvasStyle.value.layoutMode) {
      setLayoutMode(layoutMode);
    }
    if (Object.keys(nextStyle).length === 0) return;
    Object.assign(canvasStyle.value, nextStyle);
    syncThemeSnapshot(canvasStyle.value.themeId);
    rememberCurrentLayoutVisualState();
    recordSnapshot();
  }

  function applyDashboardVisualOverrides(overrides: Record<string, any>) {
    canvasStyle.value.dashboardVisualOverrides = mergeDashboardVisualOverrides(
      canvasStyle.value.dashboardVisualOverrides as Record<string, any> | undefined,
      overrides,
    ) as CanvasStyle['dashboardVisualOverrides'];
    rememberCurrentLayoutVisualState();
    syncThemeSnapshot();
    recordSnapshot();
  }

  function syncThemeSnapshot(nextThemeId = canvasStyle.value.themeId || themeId.value) {
    const layoutMode = canvasStyle.value.layoutMode === 'commandScreen' ? 'commandScreen' : 'business';
    const runtime = resolveDashboardThemeRuntime({
      layoutMode,
      themeId: nextThemeId,
      dashboardOverrides: canvasStyle.value.dashboardVisualOverrides,
    });
    const selectedTheme = getDashboardTheme(runtime.id);
    const requestedThemeId = String(nextThemeId || '').trim();
    const requestedVersion = Number(canvasStyle.value.themeVersion);
    canvasStyle.value.themeId = selectedTheme.id;
    canvasStyle.value.themeVersion = requestedThemeId === selectedTheme.id && requestedVersion > 0
      ? requestedVersion
      : selectedTheme.version;
    themeId.value = selectedTheme.id;
    themeVersion.value = Number(canvasStyle.value.themeVersion) || selectedTheme.version;
    themeSnapshot.value = deepCopy(runtime.tokens);
    return selectedTheme;
  }

  function rememberCurrentLayoutVisualState() {
    canvasStyle.value.layoutVisualStates = rememberDashboardLayoutVisualState(canvasStyle.value);
  }

  function setLayoutMode(mode: DashboardLayoutMode) {
    if (mode === canvasStyle.value.layoutMode) return;
    const remembered = rememberDashboardLayoutVisualState(canvasStyle.value);
    const savedTarget = remembered[mode];
    let targetCanvas: CanvasStyle;
    let targetComponents = deepCopy(componentData.value);
    if (savedTarget) {
      targetCanvas = applyDashboardLayoutVisualState(canvasStyle.value, mode, savedTarget, remembered);
    } else {
      const themed = applyDashboardTheme({
        canvasStyle: {
          width: canvasStyle.value.width || 1920,
          height: canvasStyle.value.height || 1080,
          scale: canvasStyle.value.scale || 1,
          grid: canvasStyle.value.grid || 10,
          layoutMode: mode,
        },
        components: targetComponents,
      }, DEFAULT_LAYOUT_THEME_IDS[mode]);
      targetCanvas = {
        ...(themed.canvasStyle as CanvasStyle),
        layoutMode: mode,
        layoutVisualStates: remembered,
      };
      targetComponents = themed.components as EditorComponent[];
    }
    canvasStyle.value = targetCanvas;
    const layoutVariant = materializeDashboardLayoutVariant({
      layoutMode: mode,
      components: targetComponents,
      canvasStyle: canvasStyle.value,
      pages: pages.value,
      currentPageId: currentPageId.value,
    });
    componentData.value = layoutVariant.components as EditorComponent[];
    const targetPageId = layoutVariant.pageId || selectDashboardLayoutPageId({
      layoutMode: mode,
      components: componentData.value,
      pages: pages.value,
      currentPageId: currentPageId.value,
    });
    if (targetPageId && targetPageId !== currentPageId.value) {
      currentPageId.value = targetPageId;
      curComponent.value = null;
      curComponentIndex.value = -1;
    }
    syncThemeSnapshot(canvasStyle.value.themeId || DEFAULT_LAYOUT_THEME_IDS[mode]);
    rememberCurrentLayoutVisualState();
    recordSnapshot();
  }

  function beginThemeTrial() {
    if (themeTrialSnapshot.value) return;
    themeTrialSnapshot.value = {
      themeId: themeId.value,
      themeVersion: themeVersion.value,
      canvasStyle: deepCopy(canvasStyle.value),
      themeSnapshot: deepCopy(themeSnapshot.value),
      componentVisuals: Object.fromEntries(componentData.value.map((component) => [component.id, {
        style: deepCopy(component.style),
        commonBackground: deepCopy(component.commonBackground),
        customStyle: deepCopy(component.viewConfig?.customStyle || {}),
        dashboardVisualOverrides: deepCopy(component.viewConfig?.dashboardVisualOverrides),
        yFields: deepCopy(component.viewConfig?.yFields),
        barMeasures: deepCopy(component.viewConfig?.barMeasures),
        lineMeasures: deepCopy(component.viewConfig?.lineMeasures),
        metricItems: deepCopy(component.viewConfig?.metricItems),
        showGridLines: component.viewConfig?.showGridLines,
        softenAxisLines: component.viewConfig?.softenAxisLines,
        roundedBars: component.viewConfig?.roundedBars,
        barRadius: (component.viewConfig as Record<string, any> | undefined)?.barRadius,
      }])),
    };
  }

  function trialTheme(nextThemeId: string) {
    if (!themeTrialSnapshot.value) beginThemeTrial();
    const layoutMode = canvasStyle.value.layoutMode === 'commandScreen' ? 'commandScreen' : 'business';
    const compatibleThemeId = resolveDashboardThemeRuntime({
      layoutMode,
      themeId: nextThemeId,
    }).id;
    const themed = applyDashboardTheme({
      canvasStyle: deepCopy(canvasStyle.value),
      components: deepCopy(componentData.value),
    }, compatibleThemeId);
    canvasStyle.value = themed.canvasStyle as CanvasStyle;
    componentData.value = themed.components as EditorComponent[];
    syncThemeSnapshot(compatibleThemeId);
  }

  function commitThemeTrial() {
    rememberCurrentLayoutVisualState();
    themeTrialSnapshot.value = null;
    recordSnapshot();
  }

  function cancelThemeTrial() {
    const snapshot = themeTrialSnapshot.value;
    if (!snapshot) return;
    canvasStyle.value = deepCopy(snapshot.canvasStyle);
    componentData.value = componentData.value.map((component) => {
      const visual = snapshot.componentVisuals[component.id];
      if (!visual) return component;
      return {
        ...component,
        style: deepCopy(visual.style),
        commonBackground: deepCopy(visual.commonBackground),
        viewConfig: component.viewConfig ? {
          ...component.viewConfig,
          customStyle: deepCopy(visual.customStyle),
          dashboardVisualOverrides: deepCopy(visual.dashboardVisualOverrides),
          yFields: deepCopy(visual.yFields) as typeof component.viewConfig.yFields,
          barMeasures: deepCopy(visual.barMeasures) as typeof component.viewConfig.barMeasures,
          lineMeasures: deepCopy(visual.lineMeasures) as typeof component.viewConfig.lineMeasures,
          metricItems: deepCopy(visual.metricItems) as typeof component.viewConfig.metricItems,
          showGridLines: visual.showGridLines,
          softenAxisLines: visual.softenAxisLines,
          roundedBars: visual.roundedBars,
          barRadius: visual.barRadius,
        } : component.viewConfig,
      };
    });
    themeId.value = snapshot.themeId;
    themeVersion.value = snapshot.themeVersion;
    themeSnapshot.value = deepCopy(snapshot.themeSnapshot);
    themeTrialSnapshot.value = null;
  }

  function applyDashboardBeautifyPreset(presetId: DashboardBeautifyPresetId) {
    let beautified = applyDashboardBeautifyPresetToConfig({
      canvasStyle: deepCopy(canvasStyle.value),
      components: deepCopy(componentData.value),
    }, presetId);
    const layoutMode = canvasStyle.value.layoutMode === 'commandScreen' ? 'commandScreen' : 'business';
    const compatibleThemeId = resolveDashboardThemeRuntime({
      layoutMode,
      themeId: String(beautified.canvasStyle?.themeId || ''),
    }).id;
    if (beautified.canvasStyle?.themeId !== compatibleThemeId) {
      beautified = applyDashboardTheme(beautified, compatibleThemeId);
    }
    canvasStyle.value = beautified.canvasStyle as CanvasStyle;
    componentData.value = beautified.components as EditorComponent[];
    syncThemeSnapshot(compatibleThemeId);
    rememberCurrentLayoutVisualState();
    recordSnapshot();
  }

  function loadConfig(
    components: EditorComponent[] | null,
    style?: CanvasStyle | null,
    savedPages?: DashboardPage[] | null,
    savedCurrentPageId?: string | null,
    options?: { recordSnapshot?: boolean; preserveInteractions?: boolean; resetBaseline?: boolean },
  ) {
    const rawComponents = components || [];
    const normalizedPages = normalizePages(savedPages, rawComponents);
    pages.value = normalizedPages;
    currentPageId.value = savedCurrentPageId && normalizedPages.some((page) => page.id === savedCurrentPageId)
      ? savedCurrentPageId
      : normalizedPages[0].id;
    componentData.value = rawComponents.map((component) => ({
      ...deepCopy(component),
      pageId: component.pageId || normalizedPages[0].id,
    }));
    if (!options?.preserveInteractions) clearDashboardInteractions();
    const rawCanvasStyle = style ? deepCopy(style) : {} as CanvasStyle;
    const layoutMode: DashboardLayoutMode = rawCanvasStyle.layoutMode === 'business' ? 'business' : 'commandScreen';
    const savedLayoutVisualStates = deepCopy(rawCanvasStyle.layoutVisualStates);
    const savedCurrentLayoutState = savedLayoutVisualStates?.[layoutMode];
    const savedVisualSource = savedCurrentLayoutState || rawCanvasStyle;
    const structuralDefaults = {
      width: DEFAULT_CANVAS.width,
      height: DEFAULT_CANVAS.height,
      scale: DEFAULT_CANVAS.scale,
      grid: DEFAULT_CANVAS.grid,
    };
    const normalizedCanvasStyle = normalizeDashboardCanvasStyleForLayout({
      ...structuralDefaults,
      ...rawCanvasStyle,
      ...savedCurrentLayoutState,
      layoutMode,
    });
    canvasStyle.value = {
      ...normalizedCanvasStyle,
      ...Object.fromEntries([
        'backgroundColor',
        'backgroundImage',
        'backgroundFit',
        'backgroundPosition',
        'backgroundImageHeight',
        'backgroundOverlay',
        'dashboardVisualOverrides',
      ].filter((key) => Object.prototype.hasOwnProperty.call(savedVisualSource, key)).map((key) => [
        key,
        deepCopy((savedVisualSource as unknown as Record<string, unknown>)[key]),
      ])),
      layoutMode,
      layoutVisualStates: savedLayoutVisualStates,
    };
    if (!canvasStyle.value.layoutVisualStates?.[canvasStyle.value.layoutMode || 'commandScreen']) {
      canvasStyle.value.layoutVisualStates = {
        ...(canvasStyle.value.layoutVisualStates || {}),
        [canvasStyle.value.layoutMode || 'commandScreen']: captureDashboardLayoutVisualState(canvasStyle.value),
      };
    }
    const layoutVariant = materializeDashboardLayoutVariant({
      layoutMode: canvasStyle.value.layoutMode,
      components: deepCopy(componentData.value),
      canvasStyle: canvasStyle.value,
      pages: pages.value,
      currentPageId: currentPageId.value,
    });
    componentData.value = layoutVariant.components as EditorComponent[];
    if (layoutVariant.pageId) currentPageId.value = layoutVariant.pageId;
    syncThemeSnapshot(canvasStyle.value.themeId);
    rememberCurrentLayoutVisualState();
    curComponent.value = null;
    curComponentIndex.value = -1;
    if (options?.recordSnapshot !== false) {
      snapshotData.value = [];
      snapshotIndex.value = -1;
      recordSnapshot();
    }
    if (options?.resetBaseline !== false) replaceBaselineSnapshot();
  }

  function resetEditor() {
    editMode.value = 'edit';
    dashboardId.value = '';
    dashboardName.value = '';
    canvasStyle.value = deepCopy(DEFAULT_CANVAS);
    themeId.value = DEFAULT_NEW_DASHBOARD_THEME_ID;
    themeVersion.value = 1;
    themeSnapshot.value = deepCopy(getDashboardTheme(DEFAULT_NEW_DASHBOARD_THEME_ID).tokens);
    themeTrialSnapshot.value = null;
    componentData.value = [];
    pages.value = [createDefaultPage()];
    currentPageId.value = 'page_1';
    curComponent.value = null;
    curComponentIndex.value = -1;
    snapshotData.value = [];
    snapshotIndex.value = -1;
    resetRevisionState();
  }

  return {
    editMode,
    dashboardId,
    dashboardName,
    configRevision,
    journalRevision,
    revisionEtag,
    remoteConfigConflict,
    isDirty,
    canvasStyle,
    themeId,
    themeVersion,
    themeSnapshot,
    themeTrialSnapshot,
    componentData,
    pages,
    currentPageId,
    currentPage,
    currentPageComponents,
    curComponent,
    curComponentIndex,
    isClickComponent,
    batchOptStatus,
    curBatchOptComponents,
    hiddenListStatus,
    lastHiddenComponent,
    snapshotIndex,
    snapshotData,
    canUndo,
    canRedo,
    setRevisionContext,
    setRevisionEtag,
    captureBusinessSnapshot,
    markSavedRevision,
    markRemoteConfigConflict,
    resetRevisionState,
    replaceBaselineSnapshot,
    recordSnapshot,
    undo,
    redo,
    addComponent,
    addPage,
    switchPage,
    renamePage,
    removePage,
    moveComponentToPage,
    removeComponent,
    removeComponentsByIds,
    mergeAnalysisDefinitions,
    setCurComponent,
    updateComponentStyle,
    updateComponentPosition,
    commitComponentTransform,
    moveComponentLayer,
    filterValues,
    chartSelections,
    drillStates,
    setFilterValue,
    selectChartDataPoint,
    drillChart,
    setDrillPathLength,
    clearDashboardInteractions,
    clearDashboardInteractionSource,
    buildInteractionPayload,
    buildRuntimePayload,
    getInteractionFiltersForChart,
    getActiveFiltersForChart,
    getRuntimeFiltersForChart,
    rememberPreviewSnapshot,
    getPreviewSnapshot,
    setCanvasStyle,
    applyDashboardVisualOverrides,
    setLayoutMode,
    beginThemeTrial,
    trialTheme,
    commitThemeTrial,
    cancelThemeTrial,
    applyDashboardBeautifyPreset,
    loadConfig,
    resetEditor,
  };
});
