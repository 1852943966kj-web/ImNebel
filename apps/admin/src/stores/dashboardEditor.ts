import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import type { EditorComponent, CanvasStyle } from '@/types/dashboard-center';
import { deepCopy } from './utils';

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

// --- Snapshot 系统 ---
function createSnapshot(components: EditorComponent[], canvasStyle: CanvasStyle): string {
  return JSON.stringify({ components: deepCopy(components), canvasStyle: deepCopy(canvasStyle) });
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

  // 筛选器当前值 (key: filterComponentId, value: selected value)
  const filterValues = ref<Record<string, unknown>>({});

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

  // ========== Snapshot Actions ==========
  function recordSnapshot() {
    // 清除当前位置之后的快照
    snapshotData.value = snapshotData.value.slice(0, snapshotIndex.value + 1);
    // 添加新快照
    snapshotData.value.push(createSnapshot(componentData.value, canvasStyle.value));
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
    curComponent.value = null;
    curComponentIndex.value = -1;
  }

  // ========== Component Actions ==========
  function addComponent(comp: EditorComponent) {
    componentData.value.push(comp);
    recordSnapshot();
    setCurComponent({ component: comp, index: componentData.value.length - 1 });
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

  function getActiveFiltersForChart(chartId: string): Array<{ field: string; value: unknown }> {
    const active: Array<{ field: string; value: unknown }> = [];
    for (const comp of componentData.value) {
      if (comp.innerType !== 'filter') continue;
      const targets = comp.filterConfig?.linkageTargets || [];
      if (!targets.includes(chartId)) continue;
      const val = filterValues.value[comp.id];
      if (val !== undefined && val !== null && val !== '') {
        // Check for per-chart field mapping
        const fieldMap = comp.filterConfig?.fieldMapping as Record<string, string> | undefined;
        const mappedField = (fieldMap && fieldMap[chartId]) || comp.filterConfig!.field;
        active.push({ field: mappedField, value: val });
      }
    }
    return active;
  }

  function setCanvasStyle(style: Partial<CanvasStyle>) {
    Object.assign(canvasStyle.value, style);
    recordSnapshot();
  }

  function loadConfig(components: EditorComponent[] | null, style?: CanvasStyle | null) {
    componentData.value = components || [];
    canvasStyle.value = style || deepCopy(DEFAULT_CANVAS);
    curComponent.value = null;
    curComponentIndex.value = -1;
    snapshotData.value = [];
    snapshotIndex.value = -1;
    recordSnapshot();
  }

  function resetEditor() {
    editMode.value = 'edit';
    dashboardId.value = '';
    dashboardName.value = '';
    canvasStyle.value = deepCopy(DEFAULT_CANVAS);
    componentData.value = [];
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
    removeComponent,
    setCurComponent,
    updateComponentStyle,
    updateComponentPosition,
    filterValues,
    setFilterValue,
    getActiveFiltersForChart,
    setCanvasStyle,
    loadConfig,
    resetEditor,
  };
});
