<template>
  <div class="dashboard-preview">
    <a-page-header :title="dashboardTitle" @back="() => router.push('/dashboard-center/dashboards')">
      <template #extra>
        <a-space>
          <a-button @click="goToEditor">返回编辑</a-button>
          <a-button type="primary" @click="goToPublish">发布</a-button>
        </a-space>
      </template>
    </a-page-header>

    <a-spin :spinning="loading" tip="加载中...">
      <div class="preview-body">
        <a-result v-if="error" status="error" title="看板预览加载失败" sub-title="请检查看板配置和数据源状态">
          <template #extra>
            <a-button type="primary" @click="loadData">重试</a-button>
          </template>
        </a-result>

        <a-empty v-else-if="components.length === 0" description="暂无图表组件" />

        <div v-else class="preview-workbench" :style="workbenchStyle">
          <div class="preview-canvas" :style="canvasStyle">
            <div
              v-for="comp in components"
              :key="comp.id"
              class="preview-widget"
              :style="widgetStyle(comp)"
            >
              <!-- 图表组件 -->
              <template v-if="comp.innerType === 'chart'">
                <div class="widget-header">
                  <span>{{ comp.viewConfig?.title || '图表' }}</span>
                </div>
                <div class="widget-body">
                  <div v-if="chartDataMap[comp.id]?.length > 0" :ref="(el: any) => setChartRef(comp.id, el)" class="chart-instance" />
                  <div v-else class="chart-placeholder">
                    <BarChartOutlined />
                    <span>暂无数据</span>
                  </div>
                </div>
              </template>

              <!-- 文本组件 -->
              <template v-else-if="comp.innerType === 'text'">
                <div class="widget-text" v-html="comp.richTextConfig?.content || ''" />
              </template>

              <!-- 图片组件 -->
              <template v-else-if="comp.innerType === 'picture'">
                <img
                  v-if="comp.pictureConfig?.src"
                  :src="comp.pictureConfig.src"
                  :style="{ objectFit: comp.pictureConfig.fit || 'cover', width: '100%', height: '100%' }"
                />
                <div v-else class="chart-placeholder"><PictureOutlined /><span>未配置图片</span></div>
              </template>

              <!-- 筛选器组件 -->
              <template v-else-if="comp.innerType === 'filter'">
                <div class="widget-filter">
                  <span class="filter-label">{{ comp.filterConfig?.title || '筛选器' }}</span>
                  <a-select
                    v-if="comp.filterConfig?.filterType === 'select'"
                    v-model:value="filterValues[comp.id]"
                    :options="(comp.filterConfig as any).options"
                    :placeholder="comp.filterConfig?.title"
                    style="width: 100%"
                    allow-clear
                    @change="onFilterChange"
                  />
                  <a-range-picker
                    v-else-if="comp.filterConfig?.filterType === 'dateRange'"
                    v-model:value="filterValues[comp.id]"
                    style="width: 100%"
                    @change="onFilterChange"
                  />
                  <a-input
                    v-else
                    v-model:value="filterValues[comp.id]"
                    :placeholder="comp.filterConfig?.title"
                    allow-clear
                    @change="onFilterChange"
                  />
                </div>
              </template>

              <!-- 容器/装饰组件 -->
              <template v-else>
                <div class="widget-placeholder">
                  <BorderOutlined /><span>{{ comp.label }}</span>
                </div>
              </template>
            </div>
          </div>
        </div>
      </div>
    </a-spin>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, nextTick, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { message } from "ant-design-vue";
import { BarChartOutlined, PictureOutlined, BorderOutlined } from "@ant-design/icons-vue";
import { use } from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";
import { BarChart, LineChart, PieChart, ScatterChart } from "echarts/charts";
import {
  GridComponent,
  TooltipComponent,
  LegendComponent,
  TitleComponent,
} from "echarts/components";
import * as echarts from "echarts/core";
import { getDashboard, getDashboardConfig } from "@/services/dashboardCenter";
import { queryDataset } from "@/services/dataCenter";
import type { EditorComponent, CanvasStyle } from "@/types/dashboard-center";

use([CanvasRenderer, BarChart, LineChart, PieChart, ScatterChart, GridComponent, TooltipComponent, LegendComponent, TitleComponent]);

const route = useRoute();
const router = useRouter();

const loading = ref(false);
const error = ref(false);
const dashboardTitle = ref("看板预览");
const components = ref<EditorComponent[]>([]);
const canvasStyleConfig = ref<CanvasStyle>({
  width: 1920, height: 1080, scale: 1, backgroundColor: "#f0f2f5", backgroundImage: null, grid: 10,
});

// ECharts 容器与实例
const chartContainers = new Map<string, HTMLElement>();
const chartInstances = new Map<string, echarts.ECharts>();
const chartDataMap = ref<Record<string, unknown[]>>({});
const filterValues = ref<Record<string, unknown>>({});
const viewportWidth = ref(1440);

// Get active filters that apply to a given chart
function getActiveFiltersForChart(chartComp: EditorComponent): Array<{ field: string; value: unknown }> {
  const result: Array<{ field: string; value: unknown }> = [];
  for (const comp of components.value) {
    if (comp.innerType !== "filter") continue;
    const val = filterValues.value[comp.id];
    if (val === undefined || val === null || val === "") continue;
    const targets = (comp.filterConfig as any)?.targets;
    if (targets && targets.length > 0 && !targets.includes(chartComp.id)) continue;
    result.push({ field: comp.filterConfig!.field, value: val });
  }
  return result;
}

const scaleVal = computed(() =>
  Math.min(1, Math.max(0.42, (viewportWidth.value - 64) / canvasStyleConfig.value.width))
);
const workbenchStyle = computed(() => ({
  width: `${canvasStyleConfig.value.width * scaleVal.value}px`,
  height: `${canvasStyleConfig.value.height * scaleVal.value}px`,
}));
const canvasStyle = computed(() => ({
  width: `${canvasStyleConfig.value.width}px`,
  height: `${canvasStyleConfig.value.height}px`,
  transform: `scale(${scaleVal.value})`,
  transformOrigin: "top left",
  backgroundColor: canvasStyleConfig.value.backgroundColor,
  position: "relative" as const,
  overflow: "hidden",
}));

function setChartRef(id: string, el: HTMLElement | null) {
  if (el) chartContainers.set(id, el as HTMLElement);
}

function widgetStyle(comp: EditorComponent): Record<string, string | number> {
  const gs = canvasStyleConfig.value.grid;
  const px = gs * 2;
  return {
    left: `${comp.x * px}px`,
    top: `${comp.y * px}px`,
    width: `${comp.sizeX * px}px`,
    height: `${comp.sizeY * px}px`,
    opacity: comp.style.opacity,
    borderRadius: `${comp.style.borderRadius}px`,
  };
}

// ---- 数据加载 ----
async function fetchChartData(comp: EditorComponent): Promise<unknown[]> {
  const vc = comp.viewConfig;
  if (!vc?.datasetId || !vc.xField || vc.yFields.length === 0) return [];

  try {
    const filters = getActiveFiltersForChart(comp);
    const result = await queryDataset(vc.datasetId, {
      tableName: (vc as any).sourceTableName || undefined,
      dimensions: vc.xField,
      measures: vc.yFields.map((f) => ({ field: f, aggregation: vc.aggregation, alias: f })),
      filters: filters.length > 0 ? filters : undefined,
      limit: 500,
    });
    return result.rows || [];
  } catch {
    return [];
  }
}

// ---- ECharts 渲染 ----
function buildChartOption(comp: EditorComponent, rows: unknown[]): echarts.EChartsCoreOption {
  const vc = comp.viewConfig!;
  const isPie = vc.chartType === "pie";
  const xFields = vc.xField;
  const yFields = vc.yFields;
  const legendField = vc.legendField;

  if (isPie) {
    const nameField = xFields[0];
    const pieData = rows.map((r: any) => ({ name: dimKey(r), value: r[yFields[0]] }));
    return {
      title: { text: vc.title, left: "center", textStyle: { fontSize: 14 } },
      tooltip: { trigger: "item" },
      legend: { bottom: 0, type: "scroll" },
      series: [{ type: "pie", data: pieData, radius: ["30%", "65%"], center: ["50%", "50%"] }],
    };
  }

  const dimKey = (r: any) => (xFields || []).map((f: string) => String(r[f] ?? '')).join(' / ');
  const categories = [...new Set(rows.map((r: any) => dimKey(r)))];
  const series = yFields.map((field) => ({
    name: field,
    type: vc.chartType as string,
    data: rows.map((r: any) => r[field]),
    smooth: vc.chartType === "line",
    barMaxWidth: 40,
  }));

  return {
    title: { text: vc.title, left: "center", textStyle: { fontSize: 14 } },
    tooltip: { trigger: "axis" },
    legend: { bottom: 0, type: "scroll" },
    grid: { left: "3%", right: "4%", bottom: "12%", top: "15%", containLabel: true },
    xAxis: { type: "category", data: categories },
    yAxis: { type: "value" },
    series,
  };
}

async function refreshAllChartData() {
  const chartComps = components.value.filter(c => c.innerType === "chart");
  const dataMap: Record<string, unknown[]> = {};
  await Promise.all(chartComps.map(async (c) => {
    dataMap[c.id] = await fetchChartData(c);
  }));
  chartDataMap.value = dataMap;
  await nextTick();
  renderCharts();
}

function renderCharts() {
  for (const comp of components.value) {
    if (comp.innerType !== "chart") continue;
    const container = chartContainers.get(comp.id);
    if (!container) continue;

    // 销毁旧实例
    const old = chartInstances.get(comp.id);
    if (old) { try { old.dispose(); } catch { /* ignore */ } }
    container.innerHTML = "";

    const rows = chartDataMap.value[comp.id];
    if (!rows || rows.length === 0) continue;

    const chart = echarts.init(container);
    chart.setOption(buildChartOption(comp, rows));
    chartInstances.set(comp.id, chart);
  }
}

// ---- 主加载流程 ----
async function loadData() {
  const id = route.params.id as string;
  if (!id) { error.value = true; return; }

  loading.value = true;
  error.value = false;
  try {
    const [config, detail] = await Promise.all([
      getDashboardConfig(id),
      getDashboard(id).catch(() => null),
    ]);
    dashboardTitle.value = detail?.dashboardName || "看板预览";
    canvasStyleConfig.value = (config as any).canvasStyle || { width: 1920, height: 1080, scale: 1, backgroundColor: '#f0f2f5', backgroundImage: null, grid: 10 };
    components.value = ((config.components || []) as unknown as EditorComponent[]);

    // 为每个图表组件加载数据
    const dataMap: Record<string, unknown[]> = {};
    await Promise.all(
      components.value
        .filter((c) => c.innerType === "chart")
        .map(async (c) => {
          dataMap[c.id] = await fetchChartData(c);
        })
    );
    chartDataMap.value = dataMap;

    await nextTick();
    renderCharts();
  } catch (e) {
    console.error("[DashboardPreview] Load failed:", e);
    error.value = true;
  } finally {
    loading.value = false;
  }
}

function onFilterChange() {
  refreshAllChartData();
}

function refreshViewport() { viewportWidth.value = window.innerWidth; }
function goToEditor() { router.push(`/dashboard-center/dashboards/${route.params.id}/editor`); }
function goToPublish() { router.push(`/publish-center/dashboards/${route.params.id}`); }

onMounted(() => {
  refreshViewport();
  window.addEventListener("resize", refreshViewport);
  loadData();
});

onUnmounted(() => {
  window.removeEventListener("resize", refreshViewport);
  for (const chart of chartInstances.values()) {
    try { chart.dispose(); } catch { /* ignore */ }
  }
  chartInstances.clear();
  chartContainers.clear();
});

watch(() => route.params.id, (n, o) => { if (n && n !== o) loadData(); });
</script>

<style scoped>
.dashboard-preview { min-height: 100vh; background: #f3f6fa; }
.preview-body { min-height: 300px; overflow: auto; padding: 24px 32px 48px; }
.preview-workbench { position: relative; margin: 0 auto; }
.preview-canvas {
  position: relative; overflow: hidden; background: #fff;
  border: 1px solid #d9e2ec; box-shadow: 0 18px 42px rgba(31, 45, 61, 0.08);
}
.preview-widget {
  position: absolute; display: flex; flex-direction: column; overflow: hidden;
  background: #fff; border: 1px solid #e5e7eb; border-radius: 6px;
}
.widget-header {
  flex-shrink: 0; padding: 10px 14px; font-size: 13px; font-weight: 600;
  color: #262626; background: #fafafa; border-bottom: 1px solid #f0f0f0;
}
.widget-body { flex: 1; min-height: 0; padding: 8px; }
.widget-text { padding: 12px; overflow: auto; }
.widget-filter { padding: 12px; display: flex; flex-direction: column; gap: 8px; }
.filter-label { font-size: 13px; font-weight: 600; color: #262626; }
.widget-placeholder {
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  height: 100%; color: #bfbfbf; font-size: 32px; gap: 8px;
}
.widget-placeholder span { font-size: 13px; }
.chart-instance { width: 100%; height: 100%; min-height: 120px; }
.chart-placeholder {
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  height: 100%; color: #bfbfbf; font-size: 36px; gap: 8px;
}
.chart-placeholder span { font-size: 13px; }
</style>
