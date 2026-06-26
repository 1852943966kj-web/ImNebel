<template>
  <div class="dashboard-view">
    <a-spin :spinning="loading" tip="加载中...">
      <a-result v-if="error" status="error" title="看板加载失败" sub-title="请检查看板配置">
        <template #extra><a-button type="primary" @click="loadAll">重试</a-button></template>
      </a-result>

      <template v-else-if="dashboard">
        <!-- Header -->
        <div class="dashboard-header">
          <div class="header-info">
            <h1 class="dashboard-title">{{ dashboard.dashboardName }}</h1>
            <p v-if="dashboard.description" class="dashboard-desc">{{ dashboard.description }}</p>
            <p class="dashboard-meta">更新于 {{ formatDate(dashboard.updatedAt) }}</p>
          </div>
          <div class="header-actions">
            <a-button v-if="dashboard.allowExport" :loading="exporting" @click="handleExport">
              <template #icon><DownloadOutlined /></template>导出
            </a-button>
            <a-button @click="toggleFavorite" :type="dashboard.isFavorite ? 'primary' : 'default'">
              <template #icon><StarOutlined :fill="dashboard.isFavorite ? '#fff' : 'none'" /></template>
              {{ dashboard.isFavorite ? '已收藏' : '收藏' }}
            </a-button>
          </div>
        </div>

        <!-- Filters -->
        <a-card v-if="dashboard.filters && dashboard.filters.length > 0" class="filter-card" size="small">
          <div class="filter-bar">
            <template v-for="f in dashboard.filters" :key="(f as any).filterCode || (f as any).field">
              <div class="filter-item">
                <label class="filter-label">{{ (f as any).title || (f as any).field }}</label>
                <a-range-picker
                  v-if="(f as any).filterType === 'dateRange'"
                  :value="getFilterValue((f as any).filterCode || (f as any).field)"
                  @change="(dates: any) => { onFilterUpdate((f as any).filterCode || (f as any).field, dates); handleFilterChange(); }"
                />
                <a-select
                  v-else-if="(f as any).filterType === 'select'"
                  :value="getFilterValue((f as any).filterCode || (f as any).field)"
                  :options="(f as any).options"
                  style="width: 160px"
                  allow-clear
                  @change="(val: any) => { onFilterUpdate((f as any).filterCode || (f as any).field, val); handleFilterChange(); }"
                />
                <a-input
                  v-else
                  :value="getFilterValue((f as any).filterCode || (f as any).field)"
                  style="width: 160px"
                  allow-clear
                  @change="(e: any) => onFilterUpdate((f as any).filterCode || (f as any).field, e.target.value)"
                  @press-enter="handleFilterChange"
                />
              </div>
            </template>
            <a-button type="link" @click="handleFilterChange">
              <template #icon><SearchOutlined /></template>查询
            </a-button>
          </div>
        </a-card>

        <!-- Components -->
        <div class="components-grid">
          <a-row :gutter="[16, 16]">
            <a-col v-for="comp in chartComponents" :key="comp.componentCode" :span="24">
              <a-card :title="comp.title" class="component-card" size="small">
                <div :ref="(el: any) => setChartRef(comp.componentCode, el)" class="chart-container" :style="{ height: '350px' }" />
              </a-card>
            </a-col>
          </a-row>

          <!-- Tables -->
          <a-row :gutter="[16, 16]" v-if="tableComponents.length > 0">
            <a-col v-for="comp in tableComponents" :key="comp.componentCode" :span="24">
              <a-card :title="comp.title" class="component-card" size="small">
                <a-table
                  v-if="comp.columns && tableDataMap[comp.componentCode]"
                  :dataSource="tableDataMap[comp.componentCode]"
                  :columns="comp.columns"
                  :pagination="{ pageSize: 10, showSizeChanger: true, showTotal: (t: number) => `共 ${t} 条` }"
                  size="small"
                  bordered
                />
                <a-empty v-else description="暂无数据" />
              </a-card>
            </a-col>
          </a-row>
        </div>
      </template>

      <a-empty v-else description="看板不存在" />
    </a-spin>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, nextTick, watch, computed } from "vue";
import { useRoute } from "vue-router";
import { message } from "ant-design-vue";
import { DownloadOutlined, StarOutlined, SearchOutlined } from "@ant-design/icons-vue";
import { apiGet, apiPost } from "../../stores/auth";
import { use } from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";
import { BarChart, LineChart, PieChart } from "echarts/charts";
import { GridComponent, TooltipComponent, LegendComponent, TitleComponent } from "echarts/components";
import * as echarts from "echarts/core";

use([CanvasRenderer, BarChart, LineChart, PieChart, GridComponent, TooltipComponent, LegendComponent, TitleComponent]);

const route = useRoute();
const API_BASE = "http://localhost:3000";

// Types
interface DashboardDetail {
  dashboardId: string;
  dashboardName: string;
  dashboardCode: string;
  description: string | null;
  categoryName: string;
  isFavorite: boolean;
  updatedAt: string;
  dataUpdatedAt: string;
  filters: FilterConfig[];
  components: ComponentConfig[];
  allowExport: boolean;
}

interface FilterConfig {
  filterCode?: string;
  field?: string;
  title?: string;
  filterType: "dateRange" | "select" | "input";
  options?: { label: string; value: string | number }[];
  defaultValue?: unknown;
}

interface ComponentConfig {
  componentCode: string;
  componentType: "chart" | "table" | string;
  chartType?: "bar" | "line" | "pie";
  title: string;
  columns?: { title: string; dataIndex: string; key: string }[];
}

interface DashboardData {
  dashboardId: string;
  components: ComponentDataItem[];
}

interface ComponentDataItem {
  componentCode: string;
  series: { name: string; data: number[] }[];
  categories: string[];
}

// State
const loading = ref(true);
const error = ref(false);
const dashboard = ref<DashboardDetail | null>(null);
const componentData = ref<DashboardData | null>(null);
const exporting = ref(false);
const filterValues = ref<Record<string, unknown>>({});
const tableDataMap = ref<Record<string, Record<string, unknown>[]>>({});

// ECharts
const chartContainers = new Map<string, HTMLElement>();
const chartInstances = new Map<string, echarts.ECharts>();

const chartComponents = computed(() =>
  (dashboard.value?.components || []).filter((c) => c.componentType !== "table")
);
const tableComponents = computed(() =>
  (dashboard.value?.components || []).filter((c) => c.componentType === "table")
);

function setChartRef(code: string, el: HTMLElement | null) {
  if (el) chartContainers.set(code, el as HTMLElement);
}

function formatDate(d: string): string {
  try { return new Date(d).toLocaleDateString("zh-CN"); } catch { return d; }
}

// ---- Filter helpers ----
function getFilterValue(code: string): unknown {
  return filterValues.value[code];
}
function onFilterUpdate(code: string, val: unknown) {
  filterValues.value[code] = val;
}

// ---- Data loading ----
async function loadAll() {
  const id = route.params.id as string;
  if (!id) { error.value = true; loading.value = false; return; }

  loading.value = true;
  error.value = false;

  try {
    // Fetch dashboard detail
    const detailRes = await apiGet<DashboardDetail>(`/api/portal/dashboards/${id}/detail`);
    if (detailRes.code !== 0 || !detailRes.data) throw new Error(detailRes.message || "加载失败");
    dashboard.value = detailRes.data;

    // Fetch chart data
    await fetchComponentData(id);

    // Save recent view
    apiPost(`/api/portal/dashboards/${id}/recent`).catch(() => {});
  } catch (e: any) {
    console.error("[PortalDashboard] Load failed:", e);
    error.value = true;
  } finally {
    loading.value = false;
  }
}

async function fetchComponentData(id: string, filterPayload?: Record<string, unknown>) {
  try {
    const dataRes = await apiPost<DashboardData>(`/api/portal/dashboards/${id}/data`, filterPayload || {});
    if (dataRes.code === 0 && dataRes.data) {
      componentData.value = dataRes.data;
      await nextTick();
      renderCharts();
    }
  } catch (e) {
    console.error("[PortalDashboard] Data fetch failed:", e);
  }
}

async function handleFilterChange() {
  const id = route.params.id as string;
  if (!id) return;
  await fetchComponentData(id, filterValues.value);
}

// ---- ECharts rendering ----
function renderCharts() {
  if (!componentData.value || !dashboard.value) return;

  for (const comp of dashboard.value.components) {
    if (comp.componentType === "table") {
      // Tables handled separately via tableDataMap
      continue;
    }

    const container = chartContainers.get(comp.componentCode);
    if (!container) continue;

    // Destroy old
    const old = chartInstances.get(comp.componentCode);
    if (old) { try { old.dispose(); } catch { /* ignore */ } }

    const dataItem = componentData.value.components.find(
      (d) => d.componentCode === comp.componentCode
    );
    if (!dataItem) {
      container.innerHTML = '<div class="chart-empty">暂无数据</div>';
      continue;
    }

    const chart = echarts.init(container);
    chart.setOption(buildEChartsOption(comp, dataItem));
    chartInstances.set(comp.componentCode, chart);
  }
}

function buildEChartsOption(comp: ComponentConfig, data: ComponentDataItem): echarts.EChartsCoreOption {
  const isPie = comp.chartType === "pie";

  if (isPie) {
    const pieData = (data.series[0]?.data || []).map((val, i) => ({
      name: data.categories[i] || `项${i + 1}`,
      value: val,
    }));
    return {
      title: { text: comp.title, left: "center", textStyle: { fontSize: 14 } },
      tooltip: { trigger: "item" },
      legend: { bottom: 0, type: "scroll" },
      series: [{ type: "pie", data: pieData, radius: ["30%", "65%"], center: ["50%", "50%"] }],
    };
  }

  return {
    title: { text: comp.title, left: "center", textStyle: { fontSize: 14 } },
    tooltip: { trigger: "axis" },
    legend: { bottom: 0, type: "scroll" },
    grid: { left: "3%", right: "4%", bottom: "12%", top: "15%", containLabel: true },
    xAxis: { type: "category", data: data.categories },
    yAxis: { type: "value" },
    series: data.series.map((s) => ({
      name: s.name,
      type: comp.chartType || "bar",
      data: s.data,
      smooth: comp.chartType === "line",
      barMaxWidth: 40,
    })),
  };
}

// ---- Actions ----
async function toggleFavorite() {
  if (!dashboard.value) return;
  try {
    const res = await apiPost<{ isFavorite: boolean }>(
      `/api/portal/dashboards/${dashboard.value.dashboardId}/favorite`
    );
    if (res.code === 0) {
      dashboard.value.isFavorite = res.data.isFavorite;
      message.success(res.data.isFavorite ? "已收藏" : "已取消收藏");
    }
  } catch (e: any) {
    message.error("操作失败");
  }
}

async function handleExport() {
  if (!dashboard.value) return;
  exporting.value = true;
  try {
    const res = await fetch(`${API_BASE}/api/portal/dashboards/${dashboard.value.dashboardId}/export`, {
      method: "POST",
      headers: { Authorization: `Bearer ${localStorage.getItem("accessToken")}` },
      body: JSON.stringify(filterValues.value),
    });
    if (res.ok) {
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${dashboard.value.dashboardName}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    }
  } catch {
    message.error("导出失败");
  } finally {
    exporting.value = false;
  }
}

// Lifecycle
onMounted(() => loadAll());
watch(() => route.params.id, (n, o) => { if (n && n !== o) loadAll(); });
</script>

<style scoped>
.dashboard-view { max-width: 1400px; margin: 0 auto; }
.dashboard-header { display: flex; align-items: flex-start; justify-content: space-between; margin-bottom: 20px; }
.header-info { flex: 1; }
.dashboard-title { font-size: 24px; font-weight: 600; color: rgba(0, 0, 0, 0.85); margin: 0; }
.dashboard-desc { margin: 8px 0 4px; font-size: 14px; color: rgba(0, 0, 0, 0.45); }
.dashboard-meta { font-size: 12px; color: rgba(0, 0, 0, 0.35); }
.header-actions { display: flex; gap: 8px; }
.filter-card { margin-bottom: 20px; }
.filter-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 16px; }
.filter-item { display: flex; align-items: center; gap: 8px; }
.filter-label { font-size: 14px; color: rgba(0, 0, 0, 0.65); white-space: nowrap; }
.components-grid { min-height: 200px; }
.component-card { border-radius: 8px; }
.component-card :deep(.ant-card-body) { padding: 12px; }
.chart-container { width: 100%; }
</style>
