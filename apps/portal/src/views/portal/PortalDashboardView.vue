<template>
  <div class="dashboard-view">
    <a-spin class="dashboard-spin" :spinning="loading" tip="加载中...">
      <a-result v-if="error" status="error" title="看板加载失败" sub-title="请检查看板配置或访问权限">
        <template #extra>
          <a-button type="primary" @click="loadAll">重试</a-button>
        </template>
      </a-result>

      <template v-else-if="dashboard">
        <div class="dashboard-header">
          <div class="header-info">
            <h1 class="dashboard-title">{{ dashboard.dashboardName }}</h1>
            <p v-if="dashboard.description" class="dashboard-desc">{{ dashboard.description }}</p>
            <p class="dashboard-meta">更新于 {{ formatDate(dashboard.updatedAt) }}</p>
          </div>
          <div class="header-actions">
            <a-button v-if="hasActiveInteractions" @click="clearInteractions">清除联动</a-button>
            <a-button v-if="dashboard.allowExport" :loading="exporting" @click="handleExport">
              <template #icon><DownloadOutlined /></template>
              导出
            </a-button>
            <a-button @click="toggleFavorite" :type="dashboard.isFavorite ? 'primary' : 'default'">
              <template #icon><StarOutlined :fill="dashboard.isFavorite ? '#fff' : 'none'" /></template>
              {{ dashboard.isFavorite ? '已收藏' : '收藏' }}
            </a-button>
          </div>
        </div>

        <div v-if="pages.length > 1" class="page-switcher">
          <a-button size="small" @click="switchToPrevPage" :disabled="currentPageIndex === 0">上一页</a-button>
          <a-button
            v-for="(page, index) in pages"
            :key="page.id"
            size="small"
            :type="page.id === currentPageId ? 'primary' : 'default'"
            @click="currentPageId = page.id"
          >
            {{ page.name || ('页面' + (index + 1)) }}
          </a-button>
          <span class="page-count">分页 {{ currentPageIndex + 1 }}/{{ pages.length }}</span>
          <a-button size="small" @click="switchToNextPage" :disabled="currentPageIndex === pages.length - 1">下一页</a-button>
        </div>

        <a-empty v-if="currentComponents.length === 0" description="当前分页暂无组件" />

        <div v-else class="preview-body">
          <div class="preview-workbench" :style="workbenchStyle">
            <div class="preview-canvas" :style="canvasStyle">
              <div
                v-for="comp in currentComponents"
                :key="comp.id"
                class="preview-widget"
                :style="widgetStyle(comp)"
              >
                <div v-if="isChartLike(comp)" class="portal-chart">
                  <div v-if="drillBreadcrumbs(comp).length > 1" class="drill-breadcrumb">
                    <button
                      v-for="item in drillBreadcrumbs(comp)"
                      :key="item.pathLength"
                      type="button"
                      class="drill-breadcrumb-item"
                      @click.stop="setDrillPathLength(comp.id, item.pathLength)"
                    >
                      {{ item.label }}
                    </button>
                  </div>
                  <div v-if="selectionFor(comp)" class="linkage-condition">
                    {{ selectionFor(comp)?.field }} = {{ selectionFor(comp)?.value }}
                  </div>
                  <a-table
                    v-if="isTableChart(comp)"
                    :data-source="tableRows(comp)"
                    :columns="tableColumns(comp)"
                    :pagination="{ pageSize: 20, size: 'small' }"
                    :scroll="{ x: 'max-content', y: tableScrollHeight(comp) }"
                    size="small"
                    row-key="__idx"
                  />
                  <div v-else-if="isMetricCard(comp)" class="metric-card">
                    <div class="metric-title">{{ comp.viewConfig?.title || comp.label || '指标卡' }}</div>
                    <div class="metric-value">{{ metricDisplayValue(comp) }}</div>
                    <div v-if="comp.viewConfig?.subtitle" class="metric-subtitle">{{ comp.viewConfig.subtitle }}</div>
                  </div>
                  <v-chart
                    v-else-if="chartHasData(comp)"
                    class="echarts-instance"
                    :option="chartOption(comp)"
                    autoresize
                    @click="(params: unknown) => handleChartClick(comp, params)"
                  />
                  <a-empty v-else class="widget-empty" description="暂无数据" />
                </div>

                <div
                  v-else-if="comp.innerType === 'text'"
                  class="text-component"
                  v-html="comp.richTextConfig?.content || '文本'"
                ></div>

                <div v-else-if="comp.innerType === 'picture'" class="picture-component">
                  <img
                    v-if="comp.pictureConfig?.src"
                    :src="comp.pictureConfig.src"
                    :style="{ objectFit: pictureFit(comp) }"
                  />
                  <a-empty v-else class="widget-empty" description="暂无图片" />
                </div>

                <div v-else-if="comp.innerType === 'filter'" class="filter-component">
                  <span class="filter-label">{{ comp.filterConfig?.title || '筛选器' }}</span>
                  <a-select
                    v-if="comp.filterConfig?.filterType === 'select'"
                    :value="filterValues[comp.id]"
                    class="filter-control"
                    size="small"
                    :options="filterOptions(comp)"
                    allow-clear
                    @change="(value: unknown) => updateFilter(comp, value)"
                  />
                  <a-input
                    v-else-if="comp.filterConfig?.filterType === 'input'"
                    :value="filterValues[comp.id]"
                    class="filter-control"
                    size="small"
                    allow-clear
                    @change="(event: any) => updateFilter(comp, event.target.value)"
                    @press-enter="handleFilterChange"
                  />
                  <a-range-picker
                    v-else-if="comp.filterConfig?.filterType === 'dateRange'"
                    class="filter-control"
                    size="small"
                    @change="(_dates: unknown, dateStrings: string[]) => updateFilter(comp, dateStrings)"
                  />
                </div>

                <div v-else class="decoration-component">
                  <span>{{ comp.label || comp.title || comp.innerType }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </template>

      <a-empty v-else description="看板不存在" />
    </a-spin>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { message } from "ant-design-vue";
import { DownloadOutlined, StarOutlined } from "@ant-design/icons-vue";
import VChart from "vue-echarts";
import { use } from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";
import { BarChart, GaugeChart, LineChart, PieChart, ScatterChart } from "echarts/charts";
import { GridComponent, LegendComponent, TitleComponent, TooltipComponent } from "echarts/components";
import type { EChartsCoreOption } from "echarts/core";
import { apiGet, apiPost } from "../../stores/auth";
import { buildAxisChartOption, chartMeasuresForQuery } from "@shared/chartConfig";
import { buildDashboardFilterPayload } from "@shared/dashboardFilterLinkage";
import {
  activeDrillLevel,
  buildInteractionFilters,
  defaultClickField,
  drillBreadcrumbItems,
  nextDrillState,
  trimDrillState,
  type ChartSelection,
  type DrillState,
} from "@shared/dashboardInteractions";

use([
  CanvasRenderer,
  BarChart,
  LineChart,
  PieChart,
  ScatterChart,
  GaugeChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  TitleComponent,
]);

const route = useRoute();
const API_BASE = "http://localhost:3000";

interface CanvasStyle {
  width: number;
  height: number;
  scale: number;
  backgroundColor: string;
  backgroundImage: string | null;
  grid: number;
}

interface DashboardPage {
  id: string;
  name: string;
  order: number;
}

interface ComponentStyle {
  opacity?: number;
  borderRadius?: number;
  borderWidth?: number;
  borderStyle?: string;
  borderColor?: string;
  backgroundColor?: string;
  backgroundImage?: string | null;
  boxShadow?: string;
}

type ChartFieldConfig = string | {
  field: string;
  displayName?: string;
  aggregation?: string;
  metricKind?: "value" | "ratio";
  numeratorField?: string;
  denominatorField?: string;
  numeratorAggregation?: string;
  denominatorAggregation?: string;
  ratioMultiplier?: number;
  color?: string;
  colorOpacity?: number;
  unit?: string;
  unitSuffix?: string;
  decimalPlaces?: number;
  labelDensity?: "auto" | "all" | "none";
};

interface ChartViewConfig {
  chartType?: string;
  title?: string;
  xField?: string[];
  yFields?: ChartFieldConfig[];
  barMeasures?: ChartFieldConfig[];
  lineMeasures?: ChartFieldConfig[];
  tableFields?: string[];
  showLabel?: boolean;
  lineSmooth?: boolean;
  barGap?: string;
  barCategoryGap?: string;
  labelPosition?: string;
  labelDensity?: "auto" | "all" | "none";
  xAxisName?: string;
  leftYAxisName?: string;
  rightYAxisName?: string;
  valueUnit?: string;
  valuePrefix?: string;
  valueSuffix?: string;
  decimalPlaces?: number;
  subtitle?: string;
  maxValue?: number | null;
  clickLinkage?: {
    enabled: boolean;
    sourceField?: string;
    mode: "single";
    targets: Array<{ componentId: string; targetField: string }>;
  };
  drilldown?: {
    enabled: boolean;
    levels: Array<{
      field: string;
      label: string;
      granularity?: "none" | "year" | "quarter" | "month" | "day";
    }>;
  };
}

interface FilterConfig {
  filterType: "dateRange" | "select" | "input" | "checkbox";
  field: string;
  title: string;
  defaultValue?: unknown;
  options?: Array<{ label: string; value: unknown }>;
  fieldMapping?: Record<string, string>;
  targetMappings?: Array<{
    componentId: string;
    field: string;
    sourceType?: "analysis" | "dataset";
    sourceId?: string;
    status?: "ok" | "missing";
  }>;
  linkageTargets?: string[];
}

interface EditorComponent {
  id: string;
  componentCode?: string;
  componentType?: string;
  innerType: string;
  label?: string;
  title?: string;
  x: number;
  y: number;
  sizeX: number;
  sizeY: number;
  pageId?: string;
  style?: ComponentStyle;
  viewConfig?: ChartViewConfig;
  previewData?: ComponentDataItem | null;
  filterConfig?: FilterConfig;
  richTextConfig?: { content?: string };
  pictureConfig?: { src?: string; fit?: string };
}

interface DashboardDetail {
  dashboardId: string;
  dashboardName: string;
  dashboardCode: string;
  description: string | null;
  categoryName: string;
  isFavorite: boolean;
  updatedAt: string;
  dataUpdatedAt: string;
  canvasStyle?: Partial<CanvasStyle> | null;
  pages?: DashboardPage[];
  currentPageId?: string;
  filters: Array<Record<string, unknown>>;
  components: EditorComponent[];
  allowExport: boolean;
}

interface DashboardData {
  dashboardId: string;
  filters?: Record<string, unknown>;
  canvasStyle?: Partial<CanvasStyle> | null;
  pages?: DashboardPage[];
  currentPageId?: string;
  components: ComponentDataItem[];
}

interface ComponentDataItem {
  id?: string;
  componentCode: string;
  componentId?: string;
  componentType?: string;
  title?: string;
  rows?: Record<string, unknown>[];
  total?: number;
  series?: Array<{ name: string; data: number[] }>;
  categories?: string[];
}

const defaultCanvasStyle: CanvasStyle = {
  width: 1920,
  height: 1080,
  scale: 1,
  backgroundColor: "#f0f2f5",
  backgroundImage: null,
  grid: 10,
};

const loading = ref(true);
const error = ref(false);
const dashboard = ref<DashboardDetail | null>(null);
const componentData = ref<DashboardData | null>(null);
const exporting = ref(false);
const filterValues = ref<Record<string, unknown>>({});
const viewportWidth = ref(1440);
const viewportHeight = ref(900);
const components = ref<EditorComponent[]>([]);
const pages = ref<DashboardPage[]>([{ id: "page_1", name: "页面1", order: 1 }]);
const currentPageId = ref("page_1");
const canvasStyleConfig = ref<CanvasStyle>({ ...defaultCanvasStyle });
const chartSelections = ref<Record<string, ChartSelection | undefined>>({});
const drillStates = ref<Record<string, DrillState | undefined>>({});

const currentPageIndex = computed(() => {
  const index = pages.value.findIndex((page) => page.id === currentPageId.value);
  return index >= 0 ? index : 0;
});

const currentComponents = computed(() =>
  components.value.filter((component) => (component.pageId || pages.value[0]?.id || "page_1") === currentPageId.value)
);
const hasActiveInteractions = computed(() => {
  const payload = buildInteractionPayload();
  return Object.keys(payload.interactionFilters || {}).length > 0 || Object.keys(payload.drillStates || {}).length > 0;
});

const scaleVal = computed(() => {
  const availableWidth = Math.max(320, viewportWidth.value - 72);
  const reservedHeight = pages.value.length > 1 ? 190 : 136;
  const availableHeight = Math.max(260, viewportHeight.value - reservedHeight);
  const widthScale = availableWidth / (canvasStyleConfig.value.width || 1920);
  const heightScale = availableHeight / (canvasStyleConfig.value.height || 1080);
  return Math.min(1, Math.max(0.25, Math.min(widthScale, heightScale)));
});

const workbenchStyle = computed(() => ({
  width: `${(canvasStyleConfig.value.width || 1920) * scaleVal.value}px`,
  height: `${(canvasStyleConfig.value.height || 1080) * scaleVal.value}px`,
}));

const canvasStyle = computed(() => ({
  width: `${canvasStyleConfig.value.width || 1920}px`,
  height: `${canvasStyleConfig.value.height || 1080}px`,
  transform: `scale(${scaleVal.value})`,
  transformOrigin: "top left",
  backgroundColor: canvasStyleConfig.value.backgroundColor,
  backgroundImage: canvasStyleConfig.value.backgroundImage ? `url(${canvasStyleConfig.value.backgroundImage})` : undefined,
  backgroundSize: "cover",
  position: "relative" as const,
  overflow: "hidden",
}));

function normalizePages(rawPages: DashboardPage[] | undefined): DashboardPage[] {
  if (!Array.isArray(rawPages) || rawPages.length === 0) return [{ id: "page_1", name: "页面1", order: 1 }];
  return rawPages
    .map((page, index) => ({
      id: page.id || `page_${index + 1}`,
      name: page.name || `页面${index + 1}`,
      order: page.order || index + 1,
    }))
    .sort((a, b) => a.order - b.order);
}

function mergeCanvasStyle(raw: Partial<CanvasStyle> | null | undefined): CanvasStyle {
  return {
    ...defaultCanvasStyle,
    ...(raw || {}),
    width: Number(raw?.width || defaultCanvasStyle.width),
    height: Number(raw?.height || defaultCanvasStyle.height),
    grid: Number(raw?.grid || defaultCanvasStyle.grid),
  };
}

function normalizeComponents(
  rawComponents: EditorComponent[] | undefined,
  firstPageId: string,
  previewComponents: ComponentDataItem[] = [],
): EditorComponent[] {
  const previewMap = new Map<string, ComponentDataItem>();
  previewComponents.forEach((item) => {
    [item.id, item.componentCode, item.componentId].filter(Boolean).forEach((key) => previewMap.set(String(key), item));
  });

  return (rawComponents || []).map((component, index) => {
    const id = String(component.id || component.componentCode || `component_${index + 1}`);
    return {
      ...component,
      id,
      innerType: component.innerType || component.componentType || "chart",
      label: component.label || component.title || component.viewConfig?.title || `组件${index + 1}`,
      x: Number(component.x ?? 2),
      y: Number(component.y ?? 2),
      sizeX: Number(component.sizeX ?? 36),
      sizeY: Number(component.sizeY ?? 18),
      pageId: component.pageId || firstPageId,
      style: component.style || {},
      previewData: previewMap.get(id) || previewMap.get(String(component.componentCode || "")) || null,
    };
  });
}

function mergePreviewComponents(previewComponents: ComponentDataItem[]) {
  const previewMap = new Map<string, ComponentDataItem>();
  previewComponents.forEach((item) => {
    [item.id, item.componentCode, item.componentId].filter(Boolean).forEach((key) => previewMap.set(String(key), item));
  });
  components.value = components.value.map((component) => ({
    ...component,
    previewData: previewMap.get(component.id) || previewMap.get(String(component.componentCode || "")) || component.previewData || null,
  }));
}

function widgetStyle(comp: EditorComponent): Record<string, string | number> {
  const px = (canvasStyleConfig.value.grid || 10) * 2;
  const style = comp.style || {};
  const nextStyle: Record<string, string | number> = {
    left: `${comp.x * px}px`,
    top: `${comp.y * px}px`,
    width: `${comp.sizeX * px}px`,
    height: `${comp.sizeY * px}px`,
    opacity: style.opacity ?? 1,
    borderRadius: `${style.borderRadius ?? 6}px`,
    border: `${style.borderWidth ?? 1}px ${style.borderStyle ?? "solid"} ${style.borderColor ?? "#e5e7eb"}`,
    backgroundColor: style.backgroundColor ?? "#fff",
    backgroundSize: "cover",
    boxShadow: style.boxShadow ?? "none",
    position: "absolute",
  };
  if (style.backgroundImage) nextStyle.backgroundImage = `url(${style.backgroundImage})`;
  return nextStyle;
}

function pictureFit(comp: EditorComponent) {
  const fit = comp.pictureConfig?.fit;
  return fit === "contain" || fit === "cover" || fit === "fill" || fit === "none" || fit === "scale-down"
    ? fit
    : "cover";
}

function refreshViewport() {
  viewportWidth.value = window.innerWidth;
  viewportHeight.value = window.innerHeight;
}

function formatDate(d: string): string {
  try {
    return new Date(d).toLocaleDateString("zh-CN");
  } catch {
    return d;
  }
}

function formatCategoryLabel(value: unknown): string {
  if (value === null || value === undefined) return "";
  const raw = String(value).trim();
  if (!raw) return "";
  if (/^\d{4}-\d{2}-\d{2}(?:[T\s]|$)/.test(raw) || raw.includes("GMT")) {
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toLocaleDateString("en-CA", { timeZone: "Asia/Shanghai" });
    }
  }
  return raw;
}

function isChartLike(comp: EditorComponent) {
  return comp.innerType === "chart" || comp.innerType === "metricCard";
}

function chartType(comp: EditorComponent) {
  return comp.viewConfig?.chartType || (comp.innerType === "metricCard" ? "metricCard" : "bar");
}

function isTableChart(comp: EditorComponent) {
  return chartType(comp) === "table";
}

function isMetricCard(comp: EditorComponent) {
  return comp.innerType === "metricCard" || chartType(comp) === "metricCard";
}

function dataFor(comp: EditorComponent): ComponentDataItem | null {
  return comp.previewData || null;
}

function drillStateFor(comp: EditorComponent) {
  return drillStates.value[comp.id];
}

function activeDrillFieldFor(comp: EditorComponent) {
  return activeDrillLevel(comp as any, drillStateFor(comp))?.field || "";
}

function currentXFields(comp: EditorComponent) {
  const drillField = activeDrillFieldFor(comp);
  if (drillField) return [drillField];
  const raw = comp.viewConfig?.xField || [];
  return Array.isArray(raw) ? raw : [raw].filter(Boolean);
}

function drillBreadcrumbs(comp: EditorComponent) {
  return drillBreadcrumbItems(comp as any, drillStateFor(comp));
}

function selectionFor(comp: EditorComponent) {
  return chartSelections.value[comp.id];
}

function yFieldConfigs(comp: EditorComponent) {
  return chartMeasuresForQuery((comp.viewConfig || {}) as any);
}

function getSeriesColor(comp: EditorComponent, fieldName: string) {
  const match = yFieldConfigs(comp).find((field) => field.field === fieldName);
  return match?.color || "#1677ff";
}

function chartHasData(comp: EditorComponent) {
  const data = dataFor(comp);
  return Boolean(data && ((data.series && data.series.length > 0) || (data.rows && data.rows.length > 0)));
}

function tableRows(comp: EditorComponent) {
  return (dataFor(comp)?.rows || []).map((row, index) => ({ ...row, __idx: index }));
}

function tableColumns(comp: EditorComponent) {
  const fields = comp.viewConfig?.tableFields || Object.keys(tableRows(comp)[0] || {}).filter((key) => key !== "__idx");
  return fields.map((field) => ({ title: field, dataIndex: field, key: field, width: 120 }));
}

function tableScrollHeight(comp: EditorComponent) {
  const px = (canvasStyleConfig.value.grid || 10) * 2;
  return Math.max(120, comp.sizeY * px - 64);
}

function unitSuffixText(unit: unknown) {
  const raw = String(unit || "").trim();
  if (raw === "wan") return "万";
  if (raw === "yi") return "亿";
  if (raw === "qian" || raw === "thousand") return "千";
  if (!raw || ["none", "auto"].includes(raw)) return "";
  return raw;
}

function formatNumber(value: number, comp: EditorComponent, fieldName?: string) {
  const fieldConfig = fieldName ? yFieldConfigs(comp).find((field) => field.field === fieldName) : yFieldConfigs(comp)[0];
  const vc = comp.viewConfig;
  const unit = fieldConfig?.unit || vc?.valueUnit || "none";
  const decimals = fieldConfig?.decimalPlaces ?? vc?.decimalPlaces ?? 0;
  let nextValue = Number(value) || 0;
  const unitValue = String(unit || "none");
  if (unitValue === "wan" || unitValue.includes("万")) nextValue /= 10000;
  if (unitValue === "yi" || unitValue.includes("亿")) nextValue /= 100000000;
  if (unitValue === "qian" || unitValue === "thousand" || unitValue.includes("千")) nextValue /= 1000;
  if (unitValue === "auto") {
    if (Math.abs(nextValue) >= 100000000) nextValue /= 100000000;
    else if (Math.abs(nextValue) >= 10000) nextValue /= 10000;
  }
  const suffix = fieldConfig?.unitSuffix || unitSuffixText(fieldConfig?.unit) || vc?.valueSuffix || "";
  const prefix = vc?.valuePrefix || "";
  return prefix + nextValue.toLocaleString("zh-CN", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }) + suffix;
}

function metricDisplayValue(comp: EditorComponent) {
  const data = dataFor(comp);
  const firstField = yFieldConfigs(comp)[0]?.field;
  if (!firstField) return "--";
  const rowVal = data?.rows?.[0]?.[firstField];
  const seriesVal = data?.series?.[0]?.data?.[0];
  const value = Number(rowVal ?? seriesVal ?? 0);
  return formatNumber(value, comp, firstField);
}

function isClickableChartType(type?: string) {
  return ["bar", "horizontalBar", "line", "combo", "pie"].includes(type || "");
}

function rowForChartEvent(comp: EditorComponent, params: any) {
  const index = Number(params?.dataIndex);
  if (!Number.isFinite(index) || index < 0) return null;
  const rows = dataFor(comp)?.rows || [];
  if (rows[index]) return rows[index];
  const row: Record<string, unknown> = {};
  const category = dataFor(comp)?.categories?.[index] ?? params?.name;
  const xField = currentXFields(comp)[0] || "__category";
  row[xField] = category;
  yFieldConfigs(comp).forEach((field, fieldIndex) => {
    row[field.field] = dataFor(comp)?.series?.[fieldIndex]?.data?.[index] ?? 0;
  });
  return row;
}

function selectChartDataPoint(componentId: string, field: string, value: unknown) {
  const current = chartSelections.value[componentId];
  const isSame = current?.field === field && String(current?.value) === String(value);
  chartSelections.value = {
    ...chartSelections.value,
    [componentId]: isSame ? undefined : { field, value },
  };
}

function drillChart(comp: EditorComponent, value: unknown) {
  const nextState = nextDrillState(comp as any, drillStateFor(comp), value);
  drillStates.value = { ...drillStates.value, [comp.id]: nextState };
}

function setDrillPathLength(componentId: string, pathLength: number) {
  drillStates.value = { ...drillStates.value, [componentId]: trimDrillState(drillStates.value[componentId], pathLength) };
  handleFilterChange();
}

function clearDashboardInteractions() {
  chartSelections.value = {};
  drillStates.value = {};
}

function clearInteractions() {
  clearDashboardInteractions();
  handleFilterChange();
}

function handleChartClick(comp: EditorComponent, params: unknown) {
  const vc = comp.viewConfig;
  if (!vc || !isClickableChartType(chartType(comp))) return;
  const row = rowForChartEvent(comp, params);
  if (!row) return;
  const linkageField = vc.clickLinkage?.sourceField || activeDrillFieldFor(comp) || defaultClickField(comp as any);
  const drillField = activeDrillFieldFor(comp) || defaultClickField(comp as any);
  const valueField = linkageField || drillField;
  const value = valueField ? row[valueField] : (params as any)?.name;
  if (value === undefined || value === null || value === "") return;
  if (vc.clickLinkage?.enabled && linkageField) {
    selectChartDataPoint(comp.id, linkageField, value);
  }
  if (vc.drilldown?.enabled && drillField) {
    drillChart(comp, row[drillField] ?? value);
  }
  handleFilterChange();
}

function chartOption(comp: EditorComponent): EChartsCoreOption {
  const data = dataFor(comp);
  const type = chartType(comp);
  const series = data?.series || [];
  const categories = (data?.categories || []).map(formatCategoryLabel);
  const title = comp.viewConfig?.title || comp.label || data?.title || "";

  if (type === "pie") {
    const pieData = (series[0]?.data || []).map((value, index) => ({
      name: categories[index] || `项${index + 1}`,
      value,
    }));
    return {
      title: { text: title, left: "center", textStyle: { fontSize: 14 } },
      tooltip: { trigger: "item" },
      legend: { bottom: 0, type: "scroll" },
      series: [{
        type: "pie",
        data: pieData,
        radius: ["30%", "65%"],
        center: ["50%", "50%"],
        label: {
          show: comp.viewConfig?.showLabel !== false,
          formatter: (params: any) => `${params.name}: ${formatNumber(Number(params.value), comp, yFieldConfigs(comp)[0]?.field)}`,
        },
      }],
    };
  }

  if (type === "gauge" || type === "gaugeFull") {
    const fieldName = yFieldConfigs(comp)[0]?.field;
    const value = Number(data?.rows?.[0]?.[fieldName || ""] ?? series[0]?.data?.[0] ?? 0);
    const target = Number(data?.rows?.[0]?.[yFieldConfigs(comp)[1]?.field || ""] ?? series[1]?.data?.[0] ?? comp.viewConfig?.maxValue ?? 100);
    const max = target > 0 ? target : Math.max(value * 1.5, 100);
    return {
      title: { text: title, left: "center", textStyle: { fontSize: 14 } },
      tooltip: { formatter: "{a}<br/>{b}: {c}" },
      series: [{
        type: "gauge",
        name: title,
        min: 0,
        max,
        progress: { show: type === "gauge", width: 12, roundCap: true },
        pointer: { show: type === "gaugeFull" },
        axisLine: { lineStyle: { width: 12 } },
        detail: { formatter: () => formatNumber(value, comp, fieldName), fontSize: 22 },
        data: [{ value, name: fieldName || title }],
      }],
    };
  }

  const axisMeasures = yFieldConfigs(comp);
  const rawRows = data?.rows || [];
  const axisRows = rawRows.length
    ? rawRows
    : categories.map((category, index) => {
      const row: Record<string, unknown> = { __category: category };
      axisMeasures.forEach((measure, measureIndex) => {
        row[measure.field] = series[measureIndex]?.data?.[index] ?? 0;
      });
      return row;
    });
  return buildAxisChartOption({
    config: {
      ...(comp.viewConfig || {}),
      chartType: type,
      title,
      xField: rawRows.length ? currentXFields(comp) : ["__category"],
      yFields: axisMeasures,
    },
    rows: axisRows,
    formatValue: (value, measure) => formatNumber(value, comp, measure.field),
  });
}

function filterOptions(comp: EditorComponent) {
  return (comp.filterConfig?.options || []).map((item) => ({ label: String(item.label), value: item.value }));
}

function buildPreviewFilterPayload() {
  const filterComponents = components.value.filter((component) => component.innerType === "filter");
  const chartComponents = components.value.filter((component) => isChartLike(component));
  return buildDashboardFilterPayload(filterComponents as any, chartComponents as any, filterValues.value, currentPageId.value);
}

function buildInteractionPayload() {
  const interactionFilters = buildInteractionFilters(components.value as any, chartSelections.value, currentPageId.value);
  const currentPageComponentIds = new Set(
    currentComponents.value.flatMap((component) => [component.id, component.componentCode].filter(Boolean).map(String)),
  );
  const activeDrillStates: Record<string, DrillState> = {};
  for (const [componentId, state] of Object.entries(drillStates.value)) {
    if (state && currentPageComponentIds.has(componentId) && (state.levelIndex > 0 || state.path.length > 0)) {
      activeDrillStates[componentId] = state;
    }
  }
  return { interactionFilters, drillStates: activeDrillStates };
}

function updateFilter(comp: EditorComponent, value: unknown) {
  filterValues.value = { ...filterValues.value, [comp.id]: value };
  handleFilterChange();
}

async function handleFilterChange() {
  const id = route.params.id as string;
  if (!id) return;
  await fetchComponentData(id, { filters: buildPreviewFilterPayload(), ...buildInteractionPayload() });
}

async function loadAll() {
  const id = route.params.id as string;
  if (!id) {
    error.value = true;
    loading.value = false;
    return;
  }

  loading.value = true;
  error.value = false;
  clearDashboardInteractions();

  try {
    const detailRes = await apiGet<DashboardDetail>(`/api/portal/dashboards/${id}`);
    if (detailRes.code !== 0 || !detailRes.data) throw new Error(detailRes.message || "加载失败");
    dashboard.value = detailRes.data;
    canvasStyleConfig.value = mergeCanvasStyle(detailRes.data.canvasStyle);
    pages.value = normalizePages(detailRes.data.pages);
    currentPageId.value = detailRes.data.currentPageId && pages.value.some((page) => page.id === detailRes.data.currentPageId)
      ? detailRes.data.currentPageId
      : pages.value[0].id;

    await fetchComponentData(id);
    apiPost(`/api/portal/dashboards/${id}/recent-view`, { filters: filterValues.value }).catch(() => {});
  } catch (e) {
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
      const firstPageId = pages.value[0]?.id || "page_1";
      components.value = normalizeComponents(dashboard.value?.components || [], firstPageId, dataRes.data.components || []);
      if (dataRes.data.canvasStyle) canvasStyleConfig.value = mergeCanvasStyle(dataRes.data.canvasStyle);
      if (dataRes.data.pages) pages.value = normalizePages(dataRes.data.pages);
      mergePreviewComponents(dataRes.data.components || []);
      await nextTick();
    }
  } catch (e) {
    console.error("[PortalDashboard] Data fetch failed:", e);
  }
}

function switchToPrevPage() {
  const idx = currentPageIndex.value;
  if (idx > 0) currentPageId.value = pages.value[idx - 1].id;
}

function switchToNextPage() {
  const idx = currentPageIndex.value;
  if (idx >= 0 && idx < pages.value.length - 1) currentPageId.value = pages.value[idx + 1].id;
}

async function toggleFavorite() {
  if (!dashboard.value) return;
  try {
    const res = await apiPost<{ isFavorite: boolean }>(`/api/portal/dashboards/${dashboard.value.dashboardId}/favorite`);
    if (res.code === 0) {
      dashboard.value.isFavorite = res.data.isFavorite;
      message.success(res.data.isFavorite ? "已收藏" : "已取消收藏");
    }
  } catch {
    message.error("操作失败");
  }
}

async function handleExport() {
  if (!dashboard.value) return;
  exporting.value = true;
  try {
    const res = await fetch(`${API_BASE}/api/portal/dashboards/${dashboard.value.dashboardId}/export`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${localStorage.getItem("accessToken")}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ format: "xlsx", filters: buildPreviewFilterPayload(), ...buildInteractionPayload() }),
    });
    const result = await res.json().catch(() => null);
    if (res.ok && result?.code === 0) {
      message.success(result.data?.message || "导出任务已创建");
    } else {
      throw new Error(result?.message || "导出失败");
    }
  } catch (err: any) {
    message.error(err?.message || "导出失败");
  } finally {
    exporting.value = false;
  }
}

onMounted(() => {
  refreshViewport();
  window.addEventListener("resize", refreshViewport);
  loadAll();
});

onUnmounted(() => {
  window.removeEventListener("resize", refreshViewport);
});

watch(() => route.params.id, (next, prev) => {
  if (next && next !== prev) loadAll();
});
</script>

<style scoped>
.dashboard-view {
  height: calc(100vh - 104px);
  min-height: 520px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.dashboard-spin {
  flex: 1;
  min-height: 0;
  display: block;
}

.dashboard-spin :deep(.ant-spin-container) {
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.dashboard-header {
  flex-shrink: 0;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  padding: 0 0 14px;
}

.header-info {
  min-width: 0;
}

.dashboard-title {
  font-size: 22px;
  font-weight: 650;
  color: #1f2937;
  margin: 0;
}

.dashboard-desc {
  margin: 6px 0 3px;
  font-size: 13px;
  color: #64748b;
}

.dashboard-meta {
  margin: 4px 0 0;
  font-size: 12px;
  color: #94a3b8;
}

.header-actions {
  display: flex;
  gap: 8px;
  flex-shrink: 0;
}

.page-switcher {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
  padding: 8px 10px;
  background: rgba(255, 255, 255, 0.86);
  border: 1px solid #dfe5ee;
  border-radius: 8px;
  overflow-x: auto;
}

.page-switcher :deep(.ant-btn-primary) {
  background: #13b5b1;
  border-color: #13b5b1;
}

.page-count {
  margin-left: auto;
  color: #64748b;
  font-size: 12px;
  white-space: nowrap;
}

.preview-body {
  flex: 1;
  min-height: 0;
  overflow: hidden;
  padding: 10px 0 0;
  display: flex;
  align-items: center;
  justify-content: center;
}

.preview-workbench {
  position: relative;
}

.preview-canvas {
  position: relative;
  overflow: hidden;
  background: #fff;
  border: 1px solid #d9e2ec;
  box-shadow: 0 18px 42px rgba(31, 45, 61, 0.1);
}

.preview-widget {
  position: absolute;
  overflow: hidden;
}

.portal-chart,
.text-component,
.picture-component,
.filter-component,
.decoration-component {
  width: 100%;
  height: 100%;
}

.portal-chart {
  background: #fff;
  position: relative;
}

.echarts-instance {
  width: 100%;
  height: 100%;
}

.drill-breadcrumb {
  position: absolute;
  top: 8px;
  left: 10px;
  z-index: 4;
  display: flex;
  align-items: center;
  gap: 4px;
  max-width: calc(100% - 20px);
  padding: 3px 6px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.92);
  box-shadow: 0 2px 8px rgba(15, 23, 42, 0.08);
  overflow-x: auto;
}

.drill-breadcrumb-item {
  border: 0;
  background: transparent;
  color: #1677ff;
  font-size: 11px;
  line-height: 18px;
  cursor: pointer;
  white-space: nowrap;
  padding: 0 4px;
}

.drill-breadcrumb-item + .drill-breadcrumb-item::before {
  content: "/";
  color: #94a3b8;
  margin-right: 6px;
}

.linkage-condition {
  position: absolute;
  top: 8px;
  right: 10px;
  z-index: 4;
  max-width: 46%;
  padding: 3px 8px;
  border-radius: 999px;
  background: #ecfdf5;
  border: 1px solid #bbf7d0;
  color: #047857;
  font-size: 11px;
  line-height: 18px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.metric-card {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 16px;
  text-align: center;
  background: linear-gradient(180deg, #ffffff 0%, #f8fafc 100%);
}

.metric-title {
  font-size: 14px;
  color: #64748b;
  margin-bottom: 8px;
}

.metric-value {
  font-size: 36px;
  font-weight: 750;
  color: #0f172a;
  line-height: 1.15;
}

.metric-subtitle {
  margin-top: 6px;
  font-size: 12px;
  color: #94a3b8;
}

.text-component {
  padding: 14px;
  overflow: auto;
  font-size: 14px;
  line-height: 1.6;
  color: #262626;
}

.picture-component {
  overflow: hidden;
}

.picture-component img {
  width: 100%;
  height: 100%;
  display: block;
}

.filter-component {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  background: rgba(255, 255, 255, 0.92);
}

.filter-label {
  font-size: 13px;
  font-weight: 500;
  color: #475569;
  white-space: nowrap;
}

.filter-control {
  flex: 1;
  min-width: 0;
}

.decoration-component {
  display: flex;
  align-items: center;
  justify-content: center;
  color: #94a3b8;
  border: 1px dashed #d9d9d9;
}

.widget-empty {
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
}
</style>
