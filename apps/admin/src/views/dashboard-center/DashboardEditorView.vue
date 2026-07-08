<template>
  <div class="dashboard-editor" @keydown="handleKeydown" tabindex="0" ref="editorShell">
    <div class="editor-toolbar">
      <div class="toolbar-left">
        <a-button type="text" @click="goBack"><ArrowLeftOutlined /> 返回</a-button>
        <a-input v-model:value="store.dashboardName" class="title-input" placeholder="看板名称" size="large" :bordered="false" />
      </div>
      <div class="toolbar-center">
        <a-space class="asset-actions">
          <a-popover trigger="click" placement="bottomLeft" overlay-class-name="dashboard-asset-popover" @openChange="onAnalysisPopoverOpen">
            <template #content>
              <div class="asset-menu asset-menu-wide">
                <div class="asset-menu-head">
                  <strong>添加图表</strong>
                  <a-button v-if="selectedAnalysisTable" type="link" size="small" @click="resetAnalysisPanel">返回分析表</a-button>
                </div>
                <a-input-search v-model:value="importSearch" placeholder="搜索分析表或图表" size="small" allow-clear />
                <a-spin :spinning="listLoading || keyLoading">
                  <div v-if="!selectedAnalysisTable" class="asset-list">
                    <div
                      v-for="table in filteredAnalysisTables"
                      :key="table.id"
                      class="asset-row"
                      @click="selectAnalysisTableForPanel(table)"
                    >
                      <span class="asset-row-icon">表</span>
                      <span class="asset-row-main">
                        <span class="asset-row-title">{{ table.tableName || table.tableCode }}</span>
                        <span class="asset-row-sub">{{ table.datasetName || table.tableCode }}</span>
                      </span>
                    </div>
                    <a-empty v-if="filteredAnalysisTables.length === 0" description="暂无可导入分析表" :image="simpleImage" />
                  </div>
                  <div v-else class="asset-list">
                    <div class="asset-source-title">{{ selectedAnalysisTable.tableName || selectedAnalysisTable.tableCode }}</div>
                    <div
                      v-for="chart in chartStepsForImport"
                      :key="chart.stepId"
                      class="asset-row"
                      draggable="true"
                      @dragstart="onAnalysisChartDragStart($event, chart)"
                      @click="addAnalysisChart(chart)"
                    >
                      <span class="asset-row-icon chart">{{ chartTypeLabel((chart.config || {}).chartType) }}</span>
                      <span class="asset-row-main">
                        <span class="asset-row-title">{{ (chart.config || {}).title || '未命名图表' }}</span>
                        <span class="asset-row-sub">点击添加，也可拖拽到画布</span>
                      </span>
                    </div>
                    <a-empty v-if="chartStepsForImport.length === 0" description="该分析表暂无图表" :image="simpleImage" />
                  </div>
                </a-spin>
              </div>
            </template>
            <a-tooltip title="图表">
              <a-button type="text" class="asset-btn"><BarChartOutlined /></a-button>
            </a-tooltip>
          </a-popover>
          <a-popover trigger="click" placement="bottomLeft">
            <template #content>
              <div class="asset-menu">
                <div class="asset-menu-head"><strong>添加筛选器</strong></div>
                <div
                  v-for="comp in filterComponents"
                  :key="comp.registryKey"
                  class="asset-row"
                  draggable="true"
                  @dragstart="onDragStart($event, comp)"
                  @click="addComponent(comp)"
                >
                  <component :is="comp.icon" class="asset-row-vicon" />
                  <span class="asset-row-title">{{ comp.label }}</span>
                </div>
              </div>
            </template>
            <a-tooltip title="筛选器">
              <a-button type="text" class="asset-btn"><FilterOutlined /></a-button>
            </a-tooltip>
          </a-popover>
          <a-popover trigger="click" placement="bottomLeft">
            <template #content>
              <div class="asset-menu">
                <div class="asset-menu-head"><strong>组件</strong></div>
                <div
                  v-for="comp in basicComponents"
                  :key="comp.registryKey"
                  class="asset-row"
                  draggable="true"
                  @dragstart="onDragStart($event, comp)"
                  @click="addComponent(comp)"
                >
                  <component :is="comp.icon" class="asset-row-vicon" />
                  <span class="asset-row-title">{{ comp.label }}</span>
                </div>
              </div>
            </template>
            <a-tooltip title="组件">
              <a-button type="text" class="asset-btn"><AppstoreOutlined /></a-button>
            </a-tooltip>
          </a-popover>
          <a-popover trigger="click" placement="bottomLeft">
            <template #content>
              <div class="asset-menu">
                <div class="asset-menu-head"><strong>当前分页图层</strong></div>
                <div
                  v-for="comp in store.currentPageComponents"
                  :key="comp.id"
                  :class="['asset-row', { active: store.curComponent?.id === comp.id }]"
                  @click="store.setCurComponent({ component: comp, index: store.componentData.findIndex((item) => item.id === comp.id) })"
                >
                  <component :is="comp.icon" class="asset-row-vicon" />
                  <span class="asset-row-title">{{ comp.label }}</span>
                  <DeleteOutlined class="asset-delete" @click.stop="store.removeComponent(comp.id)" />
                </div>
                <a-empty v-if="store.currentPageComponents.length === 0" description="当前分页暂无组件" :image="simpleImage" />
              </div>
            </template>
            <a-tooltip title="图层">
              <a-button type="text" class="asset-btn"><BorderOutlined /></a-button>
            </a-tooltip>
          </a-popover>
          <span class="toolbar-separator"></span>
          <a-tooltip title="撤销 Ctrl+Z"><a-button :disabled="!store.canUndo" @click="store.undo()" size="small"><UndoOutlined /></a-button></a-tooltip>
          <a-tooltip title="重做 Ctrl+Y"><a-button :disabled="!store.canRedo" @click="store.redo()" size="small"><RedoOutlined /></a-button></a-tooltip>
        </a-space>
      </div>
      <div class="toolbar-right">
        <a-space>
          <a-tag v-if="isDashboardPublished" color="green">已发布</a-tag>
          <a-tag v-else color="default">草稿</a-tag>
          <a-button @click="handlePreview">预览</a-button>
          <a-button @click="handleSave" :loading="saving">保存</a-button>
          <a-popconfirm title="确认发布此看板？发布后所有授权用户可见" @confirm="handlePublish">
            <a-button type="primary" :loading="publishing">
              {{ isDashboardPublished ? '重新发布' : '发布' }}
            </a-button>
          </a-popconfirm>
        </a-space>
      </div>
    </div>

    <div class="editor-body">
      <div class="editor-left legacy-left">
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
              <div v-for="comp in store.currentPageComponents" :key="comp.id"
                   :class="['layer-item', { active: store.curComponent?.id === comp.id }]"
                   @click="store.setCurComponent({ component: comp, index: store.componentData.findIndex((item) => item.id === comp.id) })">
                <component :is="comp.icon" class="layer-icon" />
                <span>{{ comp.label }}</span>
                <a-tooltip title="删除"><DeleteOutlined class="layer-delete" @click.stop="store.removeComponent(comp.id)" /></a-tooltip>
              </div>
              <a-empty v-if="store.currentPageComponents.length === 0" description="当前分页暂无组件" :image="simpleImage" />
            </div>
          </a-tab-pane>
        </a-tabs>
      </div>

      <div class="editor-canvas" ref="canvasWrapper"
           @dragover.prevent @drop.prevent="onCanvasDrop"
           @mousedown.self="store.setCurComponent({ component: null })">
        <div class="canvas-scroll">
          <div class="canvas-stage" :style="scaledCanvasBoxStyle">
            <div class="canvas-scaler" :style="canvasScalerStyle">
              <div class="canvas-grid" :style="canvasGridStyle">
                <EditorComponentWrapper
                  v-for="comp in store.currentPageComponents"
                  :key="comp.id"
                  :element="comp"
                  :isActive="store.curComponent?.id === comp.id"
                  :gridSize="store.canvasStyle.grid"
                  @select="onCanvasComponentSelect"
                  @updatePosition="(pos: any) => store.updateComponentPosition(comp.id, pos)"
                />
                <div v-if="store.currentPageComponents.length === 0" class="canvas-empty">
                  <BorderOutlined class="empty-icon" />
                  <p>当前分页暂无组件，从左侧拖拽组件到画布</p>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div class="canvas-footer">
          <div class="page-strip">
            <div
              v-for="(page, pageIndex) in store.pages"
              :key="page.id"
              class="page-tab-wrap"
            >
              <a-input
                v-if="editingPageId === page.id"
                v-model:value="editingPageName"
                size="small"
                class="page-rename-input"
                @click.stop
                @pressEnter.stop="confirmPageRename"
                @blur="confirmPageRename"
                @keydown.esc.stop="cancelPageRename"
              />
              <a-button
                v-else
                class="page-tab-btn"
                size="small"
                :type="page.id === store.currentPageId ? 'primary' : 'default'"
                @click="store.switchPage(page.id)"
                @dblclick.stop="startPageRename(page.id, page.name || ('页面' + (pageIndex + 1)))"
              >
                <span class="page-tab-name">{{ page.name || ('页面' + (pageIndex + 1)) }}</span>
                <EditOutlined
                  class="page-edit-icon"
                  @click.stop="startPageRename(page.id, page.name || ('页面' + (pageIndex + 1)))"
                />
              </a-button>
            </div>
            <a-button size="small" @click="store.addPage">新增分页</a-button>
            <a-popconfirm
              v-if="store.pages.length > 1"
              title="删除当前分页会同时删除该分页内组件，确认删除？"
              @confirm="store.removePage(store.currentPageId)"
            >
              <a-button size="small" danger>删除分页</a-button>
            </a-popconfirm>
          </div>
          <div class="canvas-meta">
            <span>画布尺寸：{{ store.canvasStyle.width }}×{{ store.canvasStyle.height }}</span>
            <span>缩放：{{ Math.round(canvasScale * 100) }}%</span>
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
            <div class="page-move-panel">
              <span class="page-move-label">所在分页</span>
              <a-select
                :value="store.curComponent.pageId || store.currentPageId"
                size="small"
                style="width: 100%"
                @change="(pageId: string) => store.moveComponentToPage(store.curComponent!.id, pageId)"
              >
                <a-select-option v-for="page in store.pages" :key="page.id" :value="page.id">{{ page.name }}</a-select-option>
              </a-select>
            </div>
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
import { AppstoreOutlined, ArrowLeftOutlined, BarChartOutlined, BorderOutlined, DeleteOutlined, EditOutlined, FilterOutlined, ImportOutlined, RedoOutlined, UndoOutlined } from "@ant-design/icons-vue";
import { getComponentListWithKey, createComponent } from "@/editor-components/registry";
import { useDashboardEditorStore } from "@/stores/dashboardEditor";
import { getDashboard, getDashboardConfig, saveDashboardConfig, publishDashboard } from "@/services/dashboardCenter";
import { get } from "@/utils/request";
import { extractChartStepsFromFlowConfig } from "@/utils/analysisFlow";
import { normalizeChartViewConfig } from "@shared/chartConfig";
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
const isDashboardPublished = computed(() => String(publishStatus.value || '').toLowerCase() === 'published');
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
const draggedAnalysisChart = ref<any>(null);
const editingPageId = ref("");
const editingPageName = ref("");

const canvasWrapper = ref<HTMLElement>();
const simpleImage = ref<string>("");
const viewportWidth = ref(1280);
const viewportHeight = ref(720);
const canvasScale = computed(() => {
  const availableWidth = Math.max(320, viewportWidth.value - 620);
  const availableHeight = Math.max(260, viewportHeight.value - 132);
  const widthScale = availableWidth / (store.canvasStyle.width || 1920);
  const heightScale = availableHeight / (store.canvasStyle.height || 1080);
  return Math.min(1, Math.max(0.25, Math.min(widthScale, heightScale)));
});

const canvasScalerStyle = computed(() => {
  const s = store.canvasStyle;
  const w = s.width || 1920;
  const h = s.height || 1080;
  return {
    width: w + "px",
    height: h + "px",
    transform: "scale(" + canvasScale.value + ")",
    transformOrigin: "top left",
  };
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

const scaledCanvasBoxStyle = computed(() => ({
  width: (store.canvasStyle.width || 1920) * canvasScale.value + "px",
  height: (store.canvasStyle.height || 1080) * canvasScale.value + "px",
}));

const filteredAnalysisTables = computed(() => {
  if (!importSearch.value) return analysisTables.value;
  const kw = importSearch.value.toLowerCase();
  return analysisTables.value.filter((t: any) =>
    (t.tableCode || "").toLowerCase().includes(kw) ||
    (t.tableName || "").toLowerCase().includes(kw)
  );
});
const allRegistryComponents = computed(() => getComponentListWithKey());
const filterComponents = computed(() => allRegistryComponents.value.filter((c: any) => c.category === 'filter'));
const basicComponents = computed(() => allRegistryComponents.value.filter((c: any) => c.category !== 'chart' && c.category !== 'filter'));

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

function onAnalysisChartDragStart(e: DragEvent, chart: any) {
  draggedAnalysisChart.value = chart;
  e.dataTransfer!.setData("analysisChartStepId", chart.stepId || "");
}

function onCanvasDrop(e: DragEvent) {
  const chartStepId = e.dataTransfer!.getData("analysisChartStepId");
  if (chartStepId && draggedAnalysisChart.value) {
    const comp = createImportedChartComponent(draggedAnalysisChart.value);
    if (comp) {
      placeComponentAtEvent(comp, e);
      store.addComponent(comp);
    }
    draggedAnalysisChart.value = null;
    return;
  }
  const key = e.dataTransfer!.getData("componentKey");
  if (!key) return;
  const comp = createComponent(key);
  if (comp) {
    placeComponentAtEvent(comp, e);
    store.addComponent(comp);
  }
}

function placeComponentAtEvent(comp: EditorComponent, e: DragEvent) {
  if (!canvasWrapper.value) return;
  const rect = canvasWrapper.value.getBoundingClientRect();
  const grid = store.canvasStyle.grid * 2;
  comp.x = Math.max(0, Math.floor((e.clientX - rect.left) / (grid * canvasScale.value)));
  comp.y = Math.max(0, Math.floor((e.clientY - rect.top) / (grid * canvasScale.value)));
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

function startPageRename(pageId: string, name: string) {
  editingPageId.value = pageId;
  editingPageName.value = name;
  nextTick(() => {
    const input = document.querySelector<HTMLInputElement>(".page-rename-input");
    input?.focus();
    input?.select();
  });
}

function confirmPageRename() {
  if (!editingPageId.value) return;
  const nextName = editingPageName.value.trim();
  if (nextName) store.renamePage(editingPageId.value, nextName);
  editingPageId.value = "";
  editingPageName.value = "";
}

function cancelPageRename() {
  editingPageId.value = "";
  editingPageName.value = "";
}

function refreshViewport() {
  viewportWidth.value = window.innerWidth;
  viewportHeight.value = window.innerHeight;
}

async function ensureAnalysisTablesLoaded() {
  if (analysisTables.value.length > 0 || listLoading.value) return;
  listLoading.value = true;
  try {
    const result = await get<any>("/api/admin/analysis-tables?pageNo=1&pageSize=100");
    analysisTables.value = result.list || [];
  } catch {
    analysisTables.value = [];
    message.warning("加载分析表列表失败，请检查网络或后端服务");
  } finally {
    listLoading.value = false;
  }
}

function onAnalysisPopoverOpen(open: boolean) {
  if (open) ensureAnalysisTablesLoaded();
}

async function selectAnalysisTableForPanel(table: any) {
  keyLoading.value = true;
  try {
    const detail = await get<any>('/api/admin/analysis-tables/' + table.id);
    selectedAnalysisTable.value = detail;
    chartStepsForImport.value = extractChartStepsFromFlowConfig(detail.flowConfig || []);
  } catch {
    selectedAnalysisTable.value = table;
    chartStepsForImport.value = [];
    message.warning("加载分析表详情失败");
  } finally {
    keyLoading.value = false;
  }
}

function resetAnalysisPanel() {
  selectedAnalysisTable.value = null;
  selectedCharts.value = [];
  chartStepsForImport.value = [];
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
  const roles = cfg.roles || {};
  const chartType = cfg.chartType || "bar";
  const axisChartTypes = ["bar", "line", "horizontalBar", "combo"];
  const toMeasure = (y: any) => {
    if (!y) return null;
    if (typeof y === "string") return { field: y, aggregation: "SUM" };
    if (!y.field) return null;
    return {
      field: y.field,
      displayName: y.displayName,
      aggregation: y.aggregation || "SUM",
      metricKind: y.metricKind,
      numeratorField: y.numeratorField,
      denominatorField: y.denominatorField,
      numeratorAggregation: y.numeratorAggregation,
      denominatorAggregation: y.denominatorAggregation,
      ratioMultiplier: y.ratioMultiplier,
      color: y.color,
      colorOpacity: y.colorOpacity,
      unit: y.unit,
      unitSuffix: y.unitSuffix,
      decimalPlaces: y.decimalPlaces,
      labelDensity: y.labelDensity,
    };
  };
  const oldYFields = (cfg.yFields || []).map(toMeasure).filter(Boolean);
  let xField: string[] = [];
  let yFields: any[] = [];
  let barMeasures: any[] = [];
  let lineMeasures: any[] = [];
  let tableFields: string[] = [];
  if (axisChartTypes.includes(chartType)) {
    xField = roles.dimension ? [roles.dimension] : (Array.isArray(cfg.xField) ? cfg.xField : (cfg.xField ? [cfg.xField] : []));
    if (chartType === "combo") {
      const normalized = normalizeChartViewConfig({
        chartType,
        xField,
        yFields: ((roles.measures || []).length > 0 ? roles.measures : oldYFields).map(toMeasure).filter(Boolean),
        barMeasures: (roles.barMeasures || cfg.barMeasures || []).map(toMeasure).filter(Boolean),
        lineMeasures: (roles.lineMeasures || cfg.lineMeasures || []).map(toMeasure).filter(Boolean),
        barGap: cfg.barGap,
        barCategoryGap: cfg.barCategoryGap,
        xAxisName: cfg.xAxisName,
        leftYAxisName: cfg.leftYAxisName,
        rightYAxisName: cfg.rightYAxisName,
        labelDensity: cfg.labelDensity,
      });
      barMeasures = normalized.barMeasures;
      lineMeasures = normalized.lineMeasures;
      yFields = normalized.yFields;
    } else {
      yFields = ((roles.measures || []).map(toMeasure).filter(Boolean));
      barMeasures = chartType === "bar" || chartType === "horizontalBar" ? [...yFields] : [];
      lineMeasures = chartType === "line" ? [...yFields] : [];
    }
  } else if (chartType === "pie") {
    xField = roles.category ? [roles.category] : (Array.isArray(cfg.xField) ? cfg.xField : (cfg.xField ? [cfg.xField] : []));
    yFields = [toMeasure(roles.value)].filter(Boolean);
  } else if (chartType === "metricCard" || chartType === "gauge" || chartType === "gaugeFull") {
    yFields = [toMeasure(roles.currentValue), toMeasure(roles.targetValue)].filter(Boolean);
  } else if (chartType === "table") {
    tableFields = Array.isArray(roles.tableFields) ? roles.tableFields.filter(Boolean) : [];
  }
  if (yFields.length === 0) yFields = oldYFields;
  if (tableFields.length === 0 && chartType === "table") {
    tableFields = [...xField, ...yFields.map((y: any) => y.field)].filter(Boolean);
  }
  return {
    datasetId,
    analysisTableId: analysisTableId || null,
    analysisStepId: step.stepId || null,
    inputNodeId: step.inputNodeId || undefined,
    chartInputNodeId: step.inputNodeId || undefined,
    sourceTableName: cfg.sourceTableName || undefined,
    chartType,
    title: cfg.title || "未命名图表",
    xField,
    yFields,
    barMeasures,
    lineMeasures,
    tableFields,
    yAggregations: yFields.reduce((acc: any, y: any) => { acc[y.field] = y.aggregation || 'SUM'; return acc; }, {}) as any,
    legendField: cfg.legendField || "",
    aggregation: yFields[0]?.aggregation || "SUM",
    sortField: cfg.sortField || (yFields.length > 0 ? yFields[0].field : (xField[0] || tableFields[0] || "")),
    sortDirection: (cfg.sortOrder && cfg.sortOrder !== 'none') ? cfg.sortOrder : '',
    lineSmooth: cfg.lineSmooth !== false,
    showLabel: cfg.showLabel || false,
    maxValue: cfg.maxValue ?? null,
    filters: cfg.filters || [],
    valueUnit: cfg.valueUnit || (yFields.length > 0 ? (yFields[0].unit || 'none') : 'none'),
    valuePrefix: cfg.valuePrefix || '',
    valueSuffix: cfg.valueSuffix || (yFields.length > 0 ? (yFields[0].unitSuffix || '') : ''),
    decimalPlaces: cfg.decimalPlaces ?? (yFields.length > 0 ? (yFields[0].decimalPlaces ?? 0) : 0),
    showDataZoom: cfg.showDataZoom || false,
    labelPosition: cfg.labelPosition || 'auto',
    labelDensity: cfg.labelDensity || 'auto',
    xAxisName: cfg.xAxisName || '',
    leftYAxisName: cfg.leftYAxisName || '',
    rightYAxisName: cfg.rightYAxisName || '',
    barGap: cfg.barGap ?? '30%',
    barCategoryGap: cfg.barCategoryGap ?? '20%',
    customStyle: cfg.customStyle || {},
  };
}

function createImportedChartComponent(step: any): EditorComponent | null {
  const at = selectedAnalysisTable.value;
  if (!at || !step) return null;
  const cfg = step.config || {};
  const chartTypeKey: Record<string, string> = {
    bar: "chart-bar",
    line: "chart-line",
    pie: "chart-pie",
    scatter: "chart-scatter",
    horizontalBar: "chart-horizontalBar",
    combo: "chart-combo",
    gauge: "chart-gauge",
    gaugeFull: "chart-gaugeFull",
    metricCard: "chart-metricCard",
    table: "chart-table",
  };
  const comp = createComponent(chartTypeKey[cfg.chartType] || "chart-bar");
  if (!comp) return null;
  comp.viewConfig = chartDefToViewConfig(step, at.datasetId, at.id);
  comp.label = cfg.title || getStepLabel(step);
  return comp;
}

function addAnalysisChart(step: any) {
  const comp = createImportedChartComponent(step);
  if (!comp) return;
  store.addComponent(comp);
}


async function handlePublish() {
  if (!store.dashboardId) { message.error("请先保存看板"); return; }
  publishing.value = true;
  try {
    await handleSave();
    await publishDashboard(store.dashboardId);
    publishStatus.value = "published";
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
  await ensureAnalysisTablesLoaded();
}

async function onSelectAnalysisTable(keys: string[]) {
  if (keys.length > 0) {
    keyLoading.value = true;
    try {
      const detail = await get<any>('/api/admin/analysis-tables/' + keys[0]);
      selectedAnalysisTable.value = detail;
      chartStepsForImport.value = extractChartStepsFromFlowConfig(detail.flowConfig || []);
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
      const comp = createImportedChartComponent(step);
      if (!comp) continue;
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
    const dashboardConfig = {
      layout: backendLayout,
      components: backendComponents,
      canvasStyle: store.canvasStyle,
      filters: [],
      interactions: [],
      drilldowns: [],
      pages: store.pages.map((page, index) => ({
        id: page.id,
        name: page.name || "页面" + (index + 1),
        order: page.order || index + 1,
      })),
      currentPageId: store.currentPageId,
    };
    await saveDashboardConfig(store.dashboardId, JSON.parse(JSON.stringify(dashboardConfig)) as any);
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
    publishStatus.value = detail.status || "draft";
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
      store.loadConfig(components, canvasStyle, (config as any).pages, (config as any).currentPageId);
    } catch {
      store.recordSnapshot();
    }
  } catch (e: any) {
    message.error(e?.message || "加载失败");
  }
});

onMounted(() => {
  refreshViewport();
  window.addEventListener("resize", refreshViewport);
});

onUnmounted(() => {
  window.removeEventListener("resize", refreshViewport);
  store.resetEditor();
});
</script>

<style scoped>
.dashboard-editor { display: flex; flex-direction: column; height: 100%; min-height: 0; overflow: hidden; background: #eef2f7; outline: none; color: #1f2937; }
.editor-toolbar { display: grid; grid-template-columns: minmax(320px, 1fr) auto minmax(320px, 1fr); align-items: center; padding: 0 16px; height: 58px; background: #fff; border-bottom: 1px solid #dfe5ee; flex-shrink: 0; z-index: 10; box-shadow: 0 1px 0 rgba(15, 23, 42, 0.04); }
.toolbar-left { display: flex; align-items: center; gap: 12px; flex: 1; }
.toolbar-center { justify-self: center; }
.toolbar-right { justify-self: end; }
.title-input { max-width: 400px; font-size: 16px; font-weight: 600; }
.asset-actions { padding: 4px 10px; border-radius: 14px; background: #f7fafc; border: 1px solid #e4ebf3; box-shadow: inset 0 0 0 1px rgba(255,255,255,0.7); }
.asset-btn { width: 42px; height: 42px; border-radius: 10px; color: #0f766e; font-size: 20px; }
.asset-btn:hover { background: #e6fffb; color: #0d9488; }
.toolbar-separator { display: inline-block; width: 1px; height: 28px; margin: 0 8px; background: #d9e2ec; }
.editor-body { display: grid; grid-template-columns: minmax(0, 1fr) 320px; flex: 1; min-height: 0; overflow: hidden; }
.editor-left { background: #f8fafc; border-right: 1px solid #dfe5ee; display: flex; flex-direction: column; overflow: hidden; }
.legacy-left { display: none; }
.component-palette { padding: 12px; display: flex; flex-direction: column; gap: 4px; overflow-y: auto; }
.comp-item { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 6px; cursor: pointer; transition: all 0.2s; border: 1px solid transparent; background: #fff; }
.comp-item:hover { background: #eefcff; border-color: #13b5b1; }
.comp-icon { font-size: 18px; color: #1677ff; }
.comp-item span { font-size: 13px; }
.layer-list { padding: 8px; display: flex; flex-direction: column; gap: 2px; overflow-y: auto; }
.layer-item { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-radius: 4px; cursor: pointer; font-size: 13px; }
.layer-item:hover { background: #f5f5f5; }
.layer-item.active { background: #e6f4ff; }
.layer-icon { font-size: 14px; color: #8c8c8c; }
.layer-delete { margin-left: auto; color: #bfbfbf; font-size: 12px; }
.layer-delete:hover { color: #ff4d4f; }
.editor-canvas { min-width: 0; overflow: hidden; display: flex; flex-direction: column; background: #eef2f7; }
.canvas-scroll { flex: 1; min-height: 0; overflow: hidden; display: flex; align-items: center; justify-content: center; padding: 18px 24px; }
.canvas-stage { flex-shrink: 0; position: relative; }
.canvas-scaler { flex-shrink: 0; }
.canvas-grid { border-radius: 2px; box-shadow: 0 20px 48px rgba(15,23,42,0.12); position: relative; background-image: linear-gradient(rgba(15,23,42,0.04) 1px, transparent 1px), linear-gradient(90deg, rgba(15,23,42,0.04) 1px, transparent 1px); background-size: 20px 20px; }
.canvas-empty { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; color: #bfbfbf; }
.empty-icon { font-size: 64px; }
.canvas-empty p { margin-top: 16px; font-size: 14px; }
.canvas-footer { height: 54px; flex-shrink: 0; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 0 18px; background: rgba(255,255,255,0.96); border-top: 1px solid #dfe5ee; }
.page-strip { display: flex; align-items: center; gap: 8px; min-width: 0; overflow-x: auto; }
.page-strip :deep(.ant-btn-primary) { background: #13b5b1; border-color: #13b5b1; }
.page-tab-wrap { flex-shrink: 0; }
.page-tab-btn { display: inline-flex; align-items: center; gap: 6px; max-width: 180px; }
.page-tab-name { display: inline-block; min-width: 0; max-width: 120px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.page-edit-icon { font-size: 12px; opacity: 0.55; transition: opacity 0.15s ease; }
.page-tab-btn:hover .page-edit-icon { opacity: 1; }
.page-rename-input { width: 132px; }
.canvas-meta { display: flex; align-items: center; gap: 16px; color: #475569; font-size: 13px; white-space: nowrap; }
.editor-right { background: #fff; border-left: 1px solid #dfe5ee; display: flex; flex-direction: column; overflow: hidden; }
.prop-header { padding: 14px 16px 10px; border-bottom: 1px solid #f0f0f0; display: flex; flex-direction: column; gap: 2px; flex-shrink: 0; }
.prop-title { font-size: 14px; font-weight: 600; }
.prop-type { font-size: 12px; color: #8c8c8c; }
.prop-body { flex: 1; overflow-y: auto; padding: 0; }
.prop-empty { display: flex; align-items: center; justify-content: center; flex: 1; }
.page-move-panel { padding: 12px 16px; border-bottom: 1px solid #f0f0f0; background: #fbfcfe; }
.page-move-label { display: block; margin-bottom: 6px; color: #64748b; font-size: 12px; }
.asset-menu { width: 260px; max-height: 440px; display: flex; flex-direction: column; gap: 8px; }
.asset-menu-wide { width: 360px; }
.asset-menu-head { display: flex; align-items: center; justify-content: space-between; color: #1f2937; padding-bottom: 4px; border-bottom: 1px solid #edf2f7; }
.asset-list { display: flex; flex-direction: column; gap: 6px; max-height: 340px; overflow-y: auto; padding-top: 4px; }
.asset-source-title { color: #64748b; font-size: 12px; margin: 2px 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.asset-row { display: flex; align-items: center; gap: 10px; min-height: 42px; padding: 8px 10px; border-radius: 8px; cursor: pointer; border: 1px solid transparent; background: #fff; transition: all 0.15s ease; }
.asset-row:hover,
.asset-row.active { background: #eefcff; border-color: #99f6e4; }
.asset-row-icon { width: 34px; height: 28px; border-radius: 7px; display: inline-flex; align-items: center; justify-content: center; background: #eef2ff; color: #334155; font-size: 12px; flex-shrink: 0; }
.asset-row-icon.chart { width: 58px; color: #0f766e; background: #e6fffb; }
.asset-row-vicon { color: #0f766e; font-size: 18px; flex-shrink: 0; }
.asset-row-main { display: flex; flex-direction: column; min-width: 0; }
.asset-row-title { color: #1f2937; font-size: 13px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.asset-row-sub { color: #94a3b8; font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.asset-delete { margin-left: auto; color: #94a3b8; }
.asset-delete:hover { color: #ff4d4f; }
:global(.dashboard-asset-popover .ant-popover-inner-content) { padding: 12px; }

@media (max-width: 1280px) {
  .editor-body { grid-template-columns: minmax(0, 1fr) 280px; }
  .editor-toolbar { grid-template-columns: minmax(240px, 1fr) auto minmax(240px, 1fr); }
}
</style>
