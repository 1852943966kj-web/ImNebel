import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import type { EditorComponent, CanvasStyle, DashboardPage } from '@/types/dashboard-center';
import { deepCopy, generateId } from './utils';
import {
  buildInteractionFilters,
  nextDrillState,
  trimDrillState,
  type ChartSelection,
  type DrillState,
} from '@shared/dashboardInteractions';
import { buildDashboardFilterPayload } from '@shared/dashboardFilterLinkage';

// --- 默认画布样式 ---
const DEFAULT_CANVAS: CanvasStyle = {
  width: 1920,
  height: 1080,
  scale: 1,
  backgroundColor: '#f0f2f5',
  backgroundImage: null,
  grid: 10,
};

// --- 默认组件样式 ---
const DEFAULT_STYLE = {
  width: 400,
  height: 300,
  rotate: 0,
  opacity: 1,
  borderRadius: 8,
  borderWidth: 1,
  borderStyle: 'solid',
  borderColor: '#e8e8e8',
  backgroundColor: '#ffffff',
  backgroundImage: null,
  boxShadow: '0 1px 4px rgba(0,0,0,0.04)',
  fontSize: 14,
  color: '#262626',
  fontWeight: 'normal',
  textAlign: 'left',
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

export const useDashboardEditorStore = defineStore('dashboardEditor', () => {
  // ========== State ==========
  const editMode = ref<'edit' | 'preview'>('edit');
  const dashboardId = ref<string>('');
  const dashboardName = ref<string>('');

  // 画布样式
  const canvasStyle = ref<CanvasStyle>(deepCopy(DEFAULT_CANVAS));

  // 组件数据
  const componentData = ref<EditorComponent[]>([]);
  const pages = ref<DashboardPage[]>([createDefaultPage()]);
  const currentPageId = ref<string>('page_1');

  // 筛选器当前值 (key: filterComponentId, value: selected value)
  const filterValues = ref<Record<string, unknown>>({});
  const chartSelections = ref<Record<string, ChartSelection | undefined>>({});
  const drillStates = ref<Record<string, DrillState | undefined>>({});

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
  const currentPage = computed(() => pages.value.find((page) => page.id === currentPageId.value) || pages.value[0]);
  const currentPageComponents = computed(() =>
    componentData.value.filter((component) => (component.pageId || 'page_1') === currentPageId.value)
  );

  // ========== Snapshot Actions ==========
  function recordSnapshot() {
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

  function setCurComponent({ component, index }: { component: EditorComponent | null; index?: number }) {
    if (curComponent.value) {
      curComponent.value.style.borderColor = '#e8e8e8';
      curComponent.value.style.borderWidth = 1;
    }
    curComponent.value = component;
    curComponentIndex.value = index ?? -1;
    if (component) {
      component.style.borderColor = '#1677ff';
      component.style.borderWidth = 2;
    }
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

  function setFilterValue(filterId: string, value: unknown) {
    filterValues.value = { ...filterValues.value, [filterId]: value };
  }

  function selectChartDataPoint(componentId: string, field: string, value: unknown) {
    const current = chartSelections.value[componentId];
    const isSame = current?.field === field && String(current?.value) === String(value);
    chartSelections.value = {
      ...chartSelections.value,
      [componentId]: isSame ? undefined : { field, value },
    };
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

  function buildInteractionPayload() {
    const interactionFilters = buildInteractionFilters(componentData.value as any, chartSelections.value, currentPageId.value);
    const activeDrillStates: Record<string, DrillState> = {};
    const currentPageComponentIds = new Set(
      currentPageComponents.value.flatMap((component: any) => [component.id, component.componentCode].filter(Boolean).map(String)),
    );
    for (const [componentId, state] of Object.entries(drillStates.value)) {
      if (state && currentPageComponentIds.has(componentId) && (state.levelIndex > 0 || state.path.length > 0)) {
        activeDrillStates[componentId] = state;
      }
    }
    return { interactionFilters, drillStates: activeDrillStates };
  }

  function getActiveFiltersForChart(chartId: string): Array<{ field: string; operator: string; value: unknown }> {
    const filterComponents = componentData.value.filter((component) => component.innerType === 'filter');
    const chartComponents = componentData.value.filter((component) =>
      component.innerType === 'chart' || component.innerType === 'metricCard'
    );
    const payload = buildDashboardFilterPayload(
      filterComponents as any,
      chartComponents as any,
      filterValues.value,
      currentPageId.value,
    );
    return payload[chartId] || [];
  }

  function setCanvasStyle(style: Partial<CanvasStyle>) {
    Object.assign(canvasStyle.value, style);
    recordSnapshot();
  }

  function loadConfig(
    components: EditorComponent[] | null,
    style?: CanvasStyle | null,
    savedPages?: DashboardPage[] | null,
    savedCurrentPageId?: string | null,
    options?: { recordSnapshot?: boolean; preserveInteractions?: boolean },
  ) {
    const rawComponents = components || [];
    const normalizedPages = normalizePages(savedPages, rawComponents);
    pages.value = normalizedPages;
    currentPageId.value = savedCurrentPageId && normalizedPages.some((page) => page.id === savedCurrentPageId)
      ? savedCurrentPageId
      : normalizedPages[0].id;
    componentData.value = rawComponents.map((component) => ({
      ...component,
      pageId: component.pageId || normalizedPages[0].id,
    }));
    if (!options?.preserveInteractions) clearDashboardInteractions();
    canvasStyle.value = style || deepCopy(DEFAULT_CANVAS);
    curComponent.value = null;
    curComponentIndex.value = -1;
    snapshotData.value = [];
    snapshotIndex.value = -1;
    if (options?.recordSnapshot !== false) recordSnapshot();
  }

  function resetEditor() {
    editMode.value = 'edit';
    dashboardId.value = '';
    dashboardName.value = '';
    canvasStyle.value = deepCopy(DEFAULT_CANVAS);
    componentData.value = [];
    pages.value = [createDefaultPage()];
    currentPageId.value = 'page_1';
    curComponent.value = null;
    curComponentIndex.value = -1;
    snapshotData.value = [];
    snapshotIndex.value = -1;
  }

  return {
    editMode,
    dashboardId,
    dashboardName,
    canvasStyle,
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
    setCurComponent,
    updateComponentStyle,
    updateComponentPosition,
    filterValues,
    chartSelections,
    drillStates,
    setFilterValue,
    selectChartDataPoint,
    drillChart,
    setDrillPathLength,
    clearDashboardInteractions,
    buildInteractionPayload,
    getActiveFiltersForChart,
    setCanvasStyle,
    loadConfig,
    resetEditor,
  };
});
