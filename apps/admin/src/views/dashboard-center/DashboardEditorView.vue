<template>
  <div class="dashboard-editor" @keydown="handleKeydown" tabindex="0" ref="editorShell">
    <div class="editor-toolbar">
      <div class="toolbar-left">
        <a-button type="text" @click="goBack"><ArrowLeftOutlined /> 返回</a-button>
        <a-input v-model:value="store.dashboardName" class="title-input" placeholder="看板名称" size="large" :bordered="false" />
      </div>
      <div class="toolbar-center">
        <a-space>
          <a-tooltip title="撤销 Ctrl+Z"><a-button :disabled="!store.canUndo" @click="store.undo()" size="small"><UndoOutlined /></a-button></a-tooltip>
          <a-tooltip title="重做 Ctrl+Y"><a-button :disabled="!store.canRedo" @click="store.redo()" size="small"><RedoOutlined /></a-button></a-tooltip>
        </a-space>
      </div>
      <div class="toolbar-right">
        <a-space>
          <a-tag v-if="publishStatus === 'PUBLISHED'" color="green">已发布</a-tag>
          <a-tag v-else color="default">草稿</a-tag>
          <a-button @click="handlePreview">预览</a-button>
          <a-button @click="handleSave" :loading="saving">保存</a-button>
          <a-popconfirm title="确认发布此看板？发布后所有授权用户可见" @confirm="handlePublish">
            <a-button type="primary" :loading="publishing">
              {{ publishStatus === 'PUBLISHED' ? '重新发布' : '发布' }}
            </a-button>
          </a-popconfirm>
        </a-space>
      </div>
    </div>

    <div class="editor-body">
      <div class="editor-left">
        <a-tabs v-model:activeKey="leftTab" size="small" type="card">
          <a-tab-pane key="components" tab="组件库">
            <div class="component-palette">
              <div v-for="comp in getComponentListWithKey().filter((c: any) => c.category !== 'chart')" :key="comp.registryKey" class="comp-item" draggable="true"
                   @dragstart="onDragStart($event, comp)" @click="addComponent(comp)">
                <component :is="comp.icon" class="comp-icon" />
                <span>{{ comp.label }}</span>
              </div>
              <div class="comp-item comp-item-import" @click="openImportModal" style="border-style:dashed;border-color:#1677ff;margin-top:4px">
                <ImportOutlined class="comp-icon" style="color:#1677ff" />
                <span style="color:#1677ff">从分析表导入</span>
              </div>
            </div>
          </a-tab-pane>
          <a-tab-pane key="layers" tab="图层">
            <div class="layer-list">
              <div v-for="(comp, idx) in store.componentData" :key="comp.id"
                   :class="['layer-item', { active: store.curComponent?.id === comp.id }]"
                   @click="store.setCurComponent({ component: comp, index: idx })">
                <component :is="comp.icon" class="layer-icon" />
                <span>{{ comp.label }}</span>
                <a-tooltip title="删除"><DeleteOutlined class="layer-delete" @click.stop="store.removeComponent(comp.id)" /></a-tooltip>
              </div>
              <a-empty v-if="store.componentData.length === 0" description="拖拽组件到此处" :image="simpleImage" />
            </div>
          </a-tab-pane>
        </a-tabs>
      </div>

      <div class="editor-canvas" ref="canvasWrapper"
           @dragover.prevent @drop.prevent="onCanvasDrop"
           @mousedown.self="store.setCurComponent({ component: null })">
        <div class="canvas-scaler" :style="canvasScalerStyle">
          <div class="canvas-grid" :style="canvasGridStyle">
            <EditorComponentWrapper
              v-for="(comp, idx) in store.componentData"
              :key="comp.id"
              :element="comp"
              :isActive="store.curComponent?.id === comp.id"
              :gridSize="store.canvasStyle.grid"
              @select="onCanvasComponentSelect"
              @updatePosition="(pos: any) => store.updateComponentPosition(comp.id, pos)"
            />
            <div v-if="store.componentData.length === 0" class="canvas-empty">
              <BorderOutlined class="empty-icon" />
              <p>从左侧拖拽组件到画布，或点击添加</p>
            </div>
          </div>
        </div>
      </div>

      <div class="editor-right">
        <template v-if="store.curComponent">
          <div class="prop-header">
            <span class="prop-title">{{ store.curComponent.label }}</span>
            <span class="prop-type">{{ store.curComponent.innerType }}</span>
          </div>
          <div class="prop-body">
            <ComponentAttr :element="store.curComponent" />
            <ChartAttr v-if="store.curComponent.innerType === 'chart'" :element="store.curComponent" />
            <FilterAttr v-if="store.curComponent.innerType === 'filter'" :element="store.curComponent" />
            <TextAttr v-if="store.curComponent.innerType === 'text'" :element="store.curComponent" />
            <PictureAttr v-if="store.curComponent.innerType === 'picture'" :element="store.curComponent" />
            <MetricCardAttr v-if="store.curComponent.innerType === 'metricCard'" :element="store.curComponent" />
          </div>
        </template>
        <div v-else class="prop-empty">
          <a-empty description="点击组件编辑属性" />
        </div>
      </div>
    </div>

    <a-modal v-model:visible="showImportModal" title="从分析表导入图表" width="680px"
      :ok-text="importStep === 0 ? '下一步' : '确认导入'"
      :ok-button-props="{ disabled: importStep === 0 ? !selectedAnalysisTable : selectedCharts.length === 0 }"
      :confirm-loading="importing"
      @ok="handleImportCharts"
      @cancel="showImportModal = false; importStep = 0; selectedAnalysisTable = null; selectedCharts = []; chartStepsForImport = []">
      <a-steps :current="importStep" size="small" style="margin-bottom:16px">
        <a-step title="选择分析表" />
        <a-step title="选择图表" />
      </a-steps>
      <div v-if="importStep === 0">
        <a-input-search v-model:value="importSearch" placeholder="搜索分析表编码或名称" style="margin-bottom:12px" />
        <a-table
          :loading="listLoading"
          :data-source="filteredAnalysisTables"
          :columns="[{title:'编码',dataIndex:'tableCode'},{title:'名称',dataIndex:'tableName'},{title:'数据集',dataIndex:'datasetName'}]"
          :row-selection="{ type:'radio', selectedRowKeys: selectedAnalysisTable ? [selectedAnalysisTable.id] : [], onChange: (keys:any) => onSelectAnalysisTable(keys) }"
          row-key="id" size="small" :pagination="false" :scroll="{ y: 300 }" />
      </div>
      <div v-else>
        <a-button type="link" size="small" @click="goBackToTableList" style="margin-bottom:8px">&lt; 返回选择分析表</a-button>
        <div v-if="!chartStepsForImport || chartStepsForImport.length === 0">
          <a-empty description="该分析表暂无图表定义" />
        </div>
        <a-checkbox-group v-model:value="selectedCharts" style="width:100%">
          <div v-for="chart in chartStepsForImport || []" :key="chart.stepId"
               style="display:flex;align-items:center;padding:8px 12px;margin-bottom:6px;background:#fafafa;border-radius:6px">
            <a-checkbox :value="chart.stepId" style="margin-right:10px" />
            <a-tag :color="chart.chartType==='bar'?'#1677ff':chart.chartType==='line'?'#52c41a':'#fa8c16'" size="small" style="margin-right:8px">
              {{ chartTypeLabel(chart.chartType) }}
            </a-tag>
            <span>{{ chart.config?.title || chart.config?.chartType || '--' }}</span>
          </div>
        </a-checkbox-group>
      </div>
    </a-modal>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, nextTick } from "vue";
import { useRoute, useRouter } from "vue-router";
import { message } from "ant-design-vue";
import { ArrowLeftOutlined, UndoOutlined, RedoOutlined, DeleteOutlined, BorderOutlined, ImportOutlined } from "@ant-design/icons-vue";
import { getComponentListWithKey, createComponent } from "@/editor-components/registry";
import { useDashboardEditorStore } from "@/stores/dashboardEditor";
import { getDashboard, getDashboardConfig, saveDashboardConfig, publishDashboard } from "@/services/dashboardCenter";
import { get } from "@/utils/request";
import type { EditorComponent } from "@/types/dashboard-center";
import EditorComponentWrapper from "@/editor-components/canvas/EditorComponent.vue";
import ComponentAttr from "@/editor-components/CommonAttr.vue";
import ChartAttr from "@/editor-components/chart/Attr.vue";
import FilterAttr from "@/editor-components/filter/Attr.vue";
import TextAttr from "@/editor-components/text/Attr.vue";
import PictureAttr from "@/editor-components/picture/Attr.vue";
import MetricCardAttr from "@/editor-components/metricCard/Attr.vue";

const route = useRoute();
const router = useRouter();
const store = useDashboardEditorStore();

const leftTab = ref("components");
const saving = ref(false);
const publishing = ref(false);
const publishStatus = ref<string>("DRAFT");
const showImportModal = ref(false);
const importStep = ref(0);
const importSearch = ref("");
const analysisTables = ref<any[]>([]);
const selectedAnalysisTable = ref<any>(null);
const selectedCharts = ref<string[]>([]);
const importing = ref(false);
const keyLoading = ref(false);
const listLoading = ref(false);
const chartStepsForImport = ref<any[]>([]);

const canvasWrapper = ref<HTMLElement>();
const simpleImage = ref<string>("");

const canvasScalerStyle = computed(() => {
  const s = store.canvasStyle;
  const w = s.width || 1920;
  const h = s.height || 1080;
  return { width: w + "px", height: h + "px" };
});
const canvasGridStyle = computed(() => {
  const s = store.canvasStyle;
  const w = s.width || 1920;
  const h = s.height || 1080;
  return {
    width: w + "px", height: h + "px",
    backgroundColor: s.backgroundColor || "#f0f2f5",
    position: "relative" as const,
    overflow: "hidden",
  };
});

const filteredAnalysisTables = computed(() => {
  if (!importSearch.value) return analysisTables.value;
  const kw = importSearch.value.toLowerCase();
  return analysisTables.value.filter((t: any) =>
    (t.tableCode || "").toLowerCase().includes(kw) ||
    (t.tableName || "").toLowerCase().includes(kw)
  );
});

function goBack() { router.push("/dashboard-center/dashboards"); }

function handlePreview() {
  if (!store.dashboardId) { message.warning("请先保存看板"); return; }
  router.push("/dashboard-center/dashboards/" + store.dashboardId + "/preview");
}

function selectComponent(comp: EditorComponent, e?: MouseEvent) {
  if (e) e.stopPropagation();
  const idx = store.componentData.findIndex(c => c.id === comp.id);
  store.setCurComponent({ component: comp, index: idx });
}

function onCanvasComponentSelect(el: EditorComponent) {
  selectComponent(el);
}

function onDragStart(e: DragEvent, comp: any) {
  e.dataTransfer!.setData("componentKey", comp.registryKey || comp.innerType);
}

function onCanvasDrop(e: DragEvent) {
  const key = e.dataTransfer!.getData("componentKey");
  if (!key) return;
  const comp = createComponent(key);
  if (comp) {
    const rect = canvasWrapper.value!.getBoundingClientRect();
    const grid = store.canvasStyle.grid * 2;
    comp.x = Math.max(0, Math.floor((e.clientX - rect.left) / grid));
    comp.y = Math.max(0, Math.floor((e.clientY - rect.top) / grid));
    store.addComponent(comp);
  }
}

function addComponent(comp: any) {
  const key = comp.registryKey || comp.innerType;
  const instance = createComponent(key);
  if (instance) store.addComponent(instance);
}

function handleKeydown(e: KeyboardEvent) {
  if ((e.ctrlKey || e.metaKey) && e.key === "z") { e.preventDefault(); store.undo(); }
  if ((e.ctrlKey || e.metaKey) && e.key === "y") { e.preventDefault(); store.redo(); }
}

// 步骤摘要：用于图表导入时的默认标签
function getStepLabel(step: any): string {
  switch (step.stepType) {
    case 'filter': return (step.config || {} as any).field ? ((step.config || {} as any).field + ' ' + (step.config || {} as any).operator + ' ' + (step.config || {} as any).value) : '未配置';
    case 'groupBy': return ((step.config || {} as any).groupFields || []).length ? '分组: ' + ((step.config || {} as any).groupFields || []).join(',') : '未配置';
    case 'chart': return (step.config || {} as any).title || '图表';
    default: return '未配置';
  }
}



function chartTypeLabel(ct: string): string {
  const map: Record<string, string> = {
    bar: "柱状图", line: "折线图", pie: "饼图", scatter: "散点图",
    horizontalBar: "条形图", combo: "柱折线组合图", gauge: "进度环",
    gaugeFull: "刻度盘仪表", metricCard: "指标卡", table: "表格"
  };
  return map[ct] || ct || "未知";
}

function chartDefToViewConfig(step: any, datasetId: string, analysisTableId?: string): any {
  const cfg = step.config || step;
  // Normalize yFields: support both string[] and Array<{field,aggregation}>
  const yFields = (cfg.yFields || []).map((y: any) =>
    typeof y === 'string' ? { field: y, aggregation: 'SUM' } : y
  );
  return {
    datasetId,
    analysisTableId: analysisTableId || null,
    analysisStepId: step.stepId || null,
    sourceTableName: cfg.sourceTableName || undefined,
    chartType: cfg.chartType || "bar",
    title: cfg.title || "未命名图表",
    xField: Array.isArray(cfg.xField) ? cfg.xField : (cfg.xField ? [cfg.xField] : []),
    yFields,
    yAggregations: yFields.reduce((acc: any, y: any) => { acc[y.field] = y.aggregation || 'SUM'; return acc; }, {}) as any,
    legendField: cfg.legendField || "",
    aggregation: yFields[0]?.aggregation || "SUM",
    sortField: yFields.length > 0 ? yFields[0].field : (Array.isArray(cfg.xField) ? (cfg.xField[0] || "") : (typeof cfg.xField === 'string' ? cfg.xField : "")),
    sortDirection: (cfg.sortOrder && cfg.sortOrder !== 'none') ? cfg.sortOrder : '',
    lineSmooth: cfg.lineSmooth !== false,
    showLabel: cfg.showLabel || false,
    filters: cfg.filters || [],
    valueUnit: cfg.valueUnit || 'none',
    valuePrefix: cfg.valuePrefix || '',
    valueSuffix: cfg.valueSuffix || '',
    decimalPlaces: cfg.decimalPlaces ?? 0,
    showDataZoom: cfg.showDataZoom || false,
    labelPosition: cfg.labelPosition || 'top',
    customStyle: {},
  };
}


async function handlePublish() {
  if (!store.dashboardId) { message.error("请先保存看板"); return; }
  publishing.value = true;
  try {
    await handleSave();
    await publishDashboard(store.dashboardId);
    publishStatus.value = "PUBLISHED";
    message.success("发布成功");
  } catch (e: any) {
    message.error(e?.message || "发布失败");
  } finally {
    publishing.value = false;
  }
}

async function openImportModal() {
  showImportModal.value = true;
  importStep.value = 0;
  importSearch.value = "";
  selectedAnalysisTable.value = null;
  selectedCharts.value = [];
  listLoading.value = true;
  try {
    const result = await get<any>("/api/admin/analysis-tables?pageNo=1&pageSize=200");
    analysisTables.value = result.list || [];
  } catch {
    analysisTables.value = [];
    message.warning("加载分析表列表失败，请检查网络或后端服务");
  } finally {
    listLoading.value = false;
  }
}

async function onSelectAnalysisTable(keys: string[]) {
  if (keys.length > 0) {
    keyLoading.value = true;
    try {
      const detail = await get('/api/admin/analysis-tables/' + keys[0]);
      selectedAnalysisTable.value = detail;
      const flowConfig = detail.flowConfig || [];
      chartStepsForImport.value = (Array.isArray(flowConfig) ? flowConfig : []).filter((s: any) => s.stepType === 'chart');
    } catch {
      message.warning("加载分析表详情失败，仅展示基础信息");
      selectedAnalysisTable.value = analysisTables.value.find((t: any) => t.id === keys[0]);
      chartStepsForImport.value = [];
    } finally {
      keyLoading.value = false;
    }
    importStep.value = 1;
    selectedCharts.value = [];
  }
}

function goBackToTableList() {
  keyLoading.value = false;
  importStep.value = 0;
  selectedAnalysisTable.value = null;
}

async function handleImportCharts() {
  if (!selectedAnalysisTable.value || selectedCharts.value.length === 0) return;
  importing.value = true;
  try {
    const at = selectedAnalysisTable.value;
    const steps = chartStepsForImport.value;
    for (const stepId of selectedCharts.value) {
      const step = steps.find((s: any) => s.stepId === stepId);
      if (!step) continue;
      const chartTypeKey: Record<string,string> = { bar:"chart-bar", line:"chart-line", pie:"chart-pie", scatter:"chart-scatter", horizontalBar:"chart-horizontalBar", combo:"chart-combo", gauge:"chart-gauge", gaugeFull:"chart-gaugeFull", metricCard:"chart-metricCard", table:"chart-table" };
      const cfg = step.config || {};
      const key = chartTypeKey[cfg.chartType] || "chart-bar";
      const comp = createComponent(key);
      if (!comp) continue;
      comp.viewConfig = chartDefToViewConfig(step, at.datasetId, at.id);
      comp.label = (step.config || {}).title || getStepLabel(step);
      store.addComponent(comp);
    }
    message.success("已导入 " + selectedCharts.value.length + " 个图表");
    showImportModal.value = false;
  } catch (e: any) {
    message.error(e?.message || "导入失败");
  } finally {
    importing.value = false;
  }
}

async function handleSave() {
  if (!store.dashboardId) return;
  saving.value = true;
  try {
    const backendComponents = store.componentData.map(c => ({
      componentCode: c.id,
      componentType: c.innerType,
      title: c.label,
      ...c,
    }));
    const backendLayout = store.componentData.map(c => ({
      componentCode: c.id,
      x: c.x,
      y: c.y,
      width: c.sizeX * store.canvasStyle.grid * 2,
      height: c.sizeY * store.canvasStyle.grid * 2,
      zIndex: 1,
    }));
    await saveDashboardConfig(store.dashboardId, {
      layout: backendLayout,
      components: backendComponents,
      canvasStyle: store.canvasStyle,
      filters: [],
      interactions: [],
      drilldowns: [],
    } as any);
    message.success("保存成功");
  } catch (e: any) {
    message.error(e?.message || "保存失败");
  } finally {
    saving.value = false;
  }
}

onMounted(async () => {
  const id = route.params.id as string;
  if (!id) return;
  store.dashboardId = id;
  try {
    const detail = await getDashboard(id);
    store.dashboardName = detail.dashboardName;
    publishStatus.value = detail.status || "DRAFT";
    try {
      const config = await getDashboardConfig(id);
      const rawComponents = (config.components || []) as any[];
      const components: EditorComponent[] = rawComponents.map((c: any) => ({
        ...c,
        id: c.id || c.componentCode,
        innerType: c.innerType || c.componentType,
        label: c.label || c.title,
        x: c.x ?? 2,
        y: c.y ?? 2,
        sizeX: c.sizeX ?? 36,
        sizeY: c.sizeY ?? 18,
        style: c.style || { width: 400, height: 300, rotate: 0, opacity: 1, borderRadius: 8, borderWidth: 1, borderStyle: "solid", borderColor: "#e8e8e8", backgroundColor: "#ffffff", backgroundImage: null, boxShadow: "0 1px 4px rgba(0,0,0,0.04)", fontSize: 14, color: "#262626", fontWeight: "normal", textAlign: "left" },
      }));
      const canvasStyle = (config as any).canvasStyle || { width: 1920, height: 1080, scale: 1, backgroundColor: "#f0f2f5", backgroundImage: null, grid: 10 };
      store.loadConfig(components, canvasStyle);
    } catch {
      store.recordSnapshot();
    }
  } catch (e: any) {
    message.error(e?.message || "加载失败");
  }
});

onUnmounted(() => { store.resetEditor(); });
</script>

<style scoped>
.dashboard-editor { display: flex; flex-direction: column; height: 100vh; background: #f5f5f5; outline: none; }
.editor-toolbar { display: flex; align-items: center; justify-content: space-between; padding: 0 16px; height: 56px; background: #fff; border-bottom: 1px solid #e8e8e8; flex-shrink: 0; z-index: 10; }
.toolbar-left { display: flex; align-items: center; gap: 12px; flex: 1; }
.title-input { max-width: 400px; font-size: 16px; font-weight: 600; }
.editor-body { display: flex; flex: 1; min-height: 0; }
.editor-left { width: 260px; background: #fff; border-right: 1px solid #e8e8e8; display: flex; flex-direction: column; flex-shrink: 0; overflow: hidden; }
.component-palette { padding: 12px; display: flex; flex-direction: column; gap: 4px; overflow-y: auto; }
.comp-item { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 6px; cursor: pointer; transition: all 0.2s; border: 1px solid transparent; }
.comp-item:hover { background: #f0f5ff; border-color: #91caff; }
.comp-icon { font-size: 18px; color: #1677ff; }
.comp-item span { font-size: 13px; }
.layer-list { padding: 8px; display: flex; flex-direction: column; gap: 2px; overflow-y: auto; }
.layer-item { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-radius: 4px; cursor: pointer; font-size: 13px; }
.layer-item:hover { background: #f5f5f5; }
.layer-item.active { background: #e6f4ff; }
.layer-icon { font-size: 14px; color: #8c8c8c; }
.layer-delete { margin-left: auto; color: #bfbfbf; font-size: 12px; }
.layer-delete:hover { color: #ff4d4f; }
.editor-canvas { flex: 1; min-width: 0; overflow: auto; display: flex; align-items: flex-start; justify-content: flex-start; padding: 16px; }
.canvas-scaler { flex-shrink: 0; }
.canvas-grid { border-radius: 4px; box-shadow: 0 2px 12px rgba(0,0,0,0.08); position: relative; }
.canvas-empty { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; color: #bfbfbf; }
.empty-icon { font-size: 64px; }
.canvas-empty p { margin-top: 16px; font-size: 14px; }
.editor-right { width: 320px; background: #fff; border-left: 1px solid #e8e8e8; display: flex; flex-direction: column; flex-shrink: 0; overflow: hidden; }
.prop-header { padding: 14px 16px 10px; border-bottom: 1px solid #f0f0f0; display: flex; flex-direction: column; gap: 2px; flex-shrink: 0; }
.prop-title { font-size: 14px; font-weight: 600; }
.prop-type { font-size: 12px; color: #8c8c8c; }
.prop-body { flex: 1; overflow-y: auto; padding: 0; }
.prop-empty { display: flex; align-items: center; justify-content: center; flex: 1; }
</style>