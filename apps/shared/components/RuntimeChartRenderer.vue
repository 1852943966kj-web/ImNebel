<template>
  <div class="runtime-chart-renderer-shell" :style="rootStyle">
    <MetricCardRenderer
      v-if="isMetricChart && metricReady"
      :items="resolvedMetricPayload.items"
      :metrics="resolvedMetricPayload.metrics"
      :layout="resolvedMetricPayload.layout"
      :typography="resolvedMetricPayload.typography"
      :tokens="tokens"
      :render-state="effectiveRenderState"
    />

    <DashboardComponentState
      v-else
      :render-state="effectiveRenderState"
      :tokens="tokens"
      kind="chart"
      @retry="$emit('retry')"
      @repair="$emit('repair')"
    >
      <div
        class="runtime-chart-renderer"
        :data-chart-type="spec.chartType"
        :data-chart-has-category-navigator="hasCategoryNavigator ? 'true' : undefined"
        :data-geometry-signature="runtimeGeometrySignature"
        :data-runtime-chart-option="serializedChartOption"
      >
        <div v-if="runtimeTitleText" class="runtime-chart-title" :title="runtimeTitleText">
          {{ runtimeTitleText }}
        </div>

        <div ref="plotRef" class="runtime-chart-plot">
          <slot name="overlay" />

          <a-table
            v-if="isTableChart"
            class="runtime-chart-table"
            :columns="resolvedTableColumns"
            :data-source="resolvedTableRows"
            :pagination="tablePagination"
            :scroll="tableScroll"
            size="small"
            row-key="__idx"
          />

          <template v-else>
            <template v-if="hasChartData">
              <div
                v-if="chartSeriesAccessibilitySummary"
                class="runtime-chart-series-summary"
              >
                {{ chartSeriesAccessibilitySummary }}
              </div>

              <v-chart
                ref="chartRef"
                class="runtime-chart-echarts"
                :option="chartOption"
                :update-options="chartUpdateOptions"
                @click="handleChartClick"
                @datazoom="handleCategoryDataZoom"
                @finished="handleChartFinished"
              />

              <HorizontalBarLabelLayer
                v-if="sharedHorizontalLabels"
                :decision="sharedHorizontalLabels"
              />
            </template>

            <slot v-else name="empty">
              <div class="runtime-chart-empty">当前条件下暂无数据</div>
            </slot>
          </template>

          <slot name="footer" />
        </div>
      </div>
    </DashboardComponentState>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import VChart from 'vue-echarts';
import { use } from 'echarts/core';
import { CanvasRenderer } from 'echarts/renderers';
import { BarChart, FunnelChart, GaugeChart, LineChart, PieChart, ScatterChart } from 'echarts/charts';
import {
  DataZoomComponent,
  GridComponent,
  LegendComponent,
  TitleComponent,
  TooltipComponent,
} from 'echarts/components';
import type { ChartDataResult, ChartSpec } from '@sanqingqi/schemas';
import { buildRuntimeChartOption, type RuntimeChartContainer, type RuntimeChartSelection } from '../chartRuntimeOption';
import type { DashboardThemeRuntime } from '../dashboardThemeRuntime';
import { buildChartPresentationResult, resolvePresentationSourceIndex } from '../chartPresentation';
import {
  applyCategoryNavigatorRuntimeOption,
  DASHBOARD_CATEGORY_NAVIGATOR_ID,
  focusCategoryNavigatorWindow,
  selectCategoryNavigatorWindowEvent,
  type CategoryWindowState,
} from '../categoryNavigator';
import type { ComponentRenderState } from '../dashboardVisualState';
import { resolveRuntimeChartComponentRenderState } from '../dashboardVisualState';
import type { MetricDisplayParts } from '../dashboardValueFormat';
import { resolveMetricDisplayParts } from '../dashboardValueFormat';
import {
  metricDisplayNumber,
  resolveMetricConditionalStyle,
  resolveMetricRowValue,
  solveMetricCardLayout,
  solveMetricTypography,
  type MetricLayoutSolution,
} from '../metricCard';
import type { RenderMetrics } from '../renderMetrics';
import { createRenderMetrics } from '../renderMetrics';
import { CHART_FONT_FAMILY, resolveChartGeometry, type ChartGeometry, type ChartGeometrySessionState } from '../chartGeometry';
import { collectChartRenderedMeasurement, type ChartRenderedLabelRequest } from '../chartRenderedMeasurement';
import MetricCardRenderer from './MetricCardRenderer.vue';
import DashboardComponentState from './DashboardComponentState.vue';
import HorizontalBarLabelLayer from './HorizontalBarLabelLayer.vue';

use([
  CanvasRenderer,
  BarChart,
  FunnelChart,
  LineChart,
  PieChart,
  ScatterChart,
  GaugeChart,
  GridComponent,
  DataZoomComponent,
  TooltipComponent,
  LegendComponent,
  TitleComponent,
]);

type MetricRenderItem = {
  id: string;
  label: string;
  displayParts: MetricDisplayParts;
  statusText?: string;
  ariaLabel?: string;
};

type MetricTypography = {
  titleFontSize: number;
  valueFontSize: number;
  unitFontSize: number;
  statusFontSize: number;
};

type RuntimeTableColumn = {
  title: unknown;
  dataIndex?: string;
  key?: string;
  width?: number;
  ellipsis?: boolean;
};

type RuntimeChartPresentation = {
  enabled?: boolean;
  renderScale?: number;
  fontWeight?: number;
};

const props = withDefaults(defineProps<{
  spec: ChartSpec;
  result: ChartDataResult;
  theme: DashboardThemeRuntime;
  container?: RuntimeChartContainer;
  renderState?: ComponentRenderState;
  selection?: RuntimeChartSelection;
  formatValue?: (value: number, measure: { field: string }) => string;
  tableRows?: Array<Record<string, unknown>>;
  tableColumns?: RuntimeTableColumn[];
  tablePagination?: false | Record<string, unknown>;
  tableScroll?: Record<string, unknown>;
  metric?: {
    items: MetricRenderItem[];
    metrics: RenderMetrics;
    layout: MetricLayoutSolution;
    typography: MetricTypography[];
  };
  presentation?: RuntimeChartPresentation;
}>(), {
  container: () => ({ width: 360, height: 240, density: 'normal' }),
  tableRows: () => [],
  tableColumns: () => [],
  tablePagination: () => ({ pageSize: 50, size: 'small' }),
  tableScroll: () => ({ x: 'max-content', y: 240 }),
  presentation: () => ({ enabled: false }),
});

const emit = defineEmits<{
  'chart-click': [payload: { params: unknown; row: Record<string, unknown> | null; sourceIndex: number }];
  retry: [];
  repair: [];
}>();
const tokens = computed(() => props.theme.tokens);
const plotRef = ref<HTMLElement | null>(null);
const chartRef = ref<InstanceType<typeof VChart> | null>(null);
const observedPlotSize = ref<{ width: number; height: number } | null>(null);
const categoryWindowState = ref<CategoryWindowState | null>(null);
const finalGeometry = ref<ChartGeometry | null>(null);
const activeGeometryGeneration = ref('');
const geometrySession = ref<ChartGeometrySessionState>({ generation: 'initial', railRemeasureCount: 0 });
const chartUpdateOptions = {
  notMerge: false,
  lazyUpdate: false,
  replaceMerge: ['series', 'xAxis', 'yAxis', 'grid', 'dataZoom'],
};
let plotResizeObserver: ResizeObserver | null = null;
let plotResizeFrame = 0;
let pendingPlotSize: { width: number; height: number } | null = null;
let plotResizeGeneration = 0;
let renderedGeometryFrame = 0;
let geometryGenerationCounter = 0;

function cancelPendingPlotResize() {
  if (plotResizeFrame) cancelAnimationFrame(plotResizeFrame);
  plotResizeFrame = 0;
  pendingPlotSize = null;
}

function cancelPendingRenderedGeometry() {
  if (renderedGeometryFrame) cancelAnimationFrame(renderedGeometryFrame);
  renderedGeometryFrame = 0;
}

function beginRenderedGeometryGeneration() {
  cancelPendingRenderedGeometry();
  finalGeometry.value = null;
  activeGeometryGeneration.value = `g-${++geometryGenerationCounter}`;
  scheduleRenderedGeometryFinalize();
}

function schedulePlotResize(width: number, height: number) {
  if (!(width > 0) || !(height > 0)) return;
  pendingPlotSize = { width, height };
  if (plotResizeFrame) return;
  const current = observedPlotSize.value;
  if (current?.width === width && current.height === height) {
    pendingPlotSize = null;
    return;
  }
  plotResizeFrame = requestAnimationFrame(() => {
    plotResizeFrame = 0;
    const next = pendingPlotSize;
    pendingPlotSize = null;
    if (!next) return;
    const measured = observedPlotSize.value;
    if (measured?.width === next.width && measured.height === next.height) return;
    observedPlotSize.value = next;
    chartRef.value?.resize({ width: next.width, height: next.height });
    beginRenderedGeometryGeneration();
  });
}

watch(plotRef, (element) => {
  const generation = ++plotResizeGeneration;
  plotResizeObserver?.disconnect();
  plotResizeObserver = null;
  cancelPendingPlotResize();
  observedPlotSize.value = null;
  if (!element || typeof ResizeObserver === 'undefined') return;
  plotResizeObserver = new ResizeObserver(([entry]) => {
    if (generation !== plotResizeGeneration) return;
    const width = Math.round(Number(entry?.contentRect.width || 0));
    const height = Math.round(Number(entry?.contentRect.height || 0));
    schedulePlotResize(width, height);
  });
  plotResizeObserver.observe(element);
  schedulePlotResize(
    Math.round(Number(element.clientWidth || 0)),
    Math.round(Number(element.clientHeight || 0)),
  );
}, { immediate: true });

onBeforeUnmount(() => {
  plotResizeGeneration += 1;
  plotResizeObserver?.disconnect();
  plotResizeObserver = null;
  cancelPendingPlotResize();
  cancelPendingRenderedGeometry();
});

const isMetricChart = computed(() => props.spec.chartType === 'metricCard');
const isTableChart = computed(() => props.spec.chartType === 'table');
const runtimeTitleText = computed(() =>
  props.spec.chartType === 'miniTrend' ? '' : String(props.spec.title || '').trim(),
);
const presentationConfig = computed(() => props.presentation || {});
const presentationRenderScale = computed(() =>
  presentationConfig.value.enabled
    ? Math.max(0.01, Number(presentationConfig.value.renderScale) || 1)
    : 1,
);
const runtimeTitleMetrics = computed(() => {
  const scale = Math.max(0.4, Math.min(1, presentationRenderScale.value));
  const fontSize = Math.ceil(13 / scale);
  const lineHeight = Math.ceil(17 / scale);
  const minHeight = Math.ceil(24 / scale);
  const paddingTop = Math.ceil(7 / scale);
  const paddingX = Math.ceil(10 / scale);
  const paddingBottom = Math.ceil(2 / scale);
  const height = Math.max(minHeight, lineHeight + paddingTop + paddingBottom);
  return {
    fontSize,
    lineHeight,
    minHeight,
    height,
    padding: `${paddingTop}px ${paddingX}px ${paddingBottom}px`,
    fontWeight: String(Math.max(650, Number(presentationConfig.value.fontWeight) || 750)),
  };
});
const normalizedContainer = computed<RuntimeChartContainer>(() => ({
  width: props.container?.width ?? 360,
  height: props.container?.height ?? 240,
  role: props.container?.role ?? (isTableChart.value ? 'table' : isMetricChart.value ? 'metric' : 'panel'),
  density: props.container?.density ?? 'normal',
  renderScale: presentationRenderScale.value,
}));

const chartPlotContainer = computed<RuntimeChartContainer>(() => ({
  ...normalizedContainer.value,
  width: observedPlotSize.value?.width ?? normalizedContainer.value.width,
  height: observedPlotSize.value?.height ?? Math.max(
      60,
      Number(normalizedContainer.value.height || 240) - (runtimeTitleText.value ? runtimeTitleMetrics.value.height : 0),
    ),
}));

const containerSize = computed(() => ({
  width: Number(normalizedContainer.value.width) || 360,
  height: Number(normalizedContainer.value.height) || 240,
}));
const renderMetrics = computed(() =>
  createRenderMetrics(containerSize.value, presentationRenderScale.value, typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1),
);

function metricItemValue(row: Record<string, unknown>, measure: ChartSpec['measures'][number], index: number) {
  const seriesValue = props.result.series[index]?.data?.[0];
  if (measure.kind === 'ratio') return resolveMetricRowValue(row, { field: measure.id, displayName: measure.displayName }, seriesValue);
  return resolveMetricRowValue(row, {
    field: measure.field,
    displayName: measure.displayName,
    aggregation: measure.aggregation,
    unit: measure.format?.unit,
    unitSuffix: measure.format?.unitSuffix,
    decimalPlaces: measure.format?.decimalPlaces,
    color: measure.color,
    colorOpacity: measure.colorOpacity,
  }, seriesValue);
}

const fallbackMetricMetrics = computed(() =>
  renderMetrics.value,
);

const fallbackMetricItems = computed<MetricRenderItem[]>(() => {
  const row = props.result.rows[0] || {};
  const encodedIds = props.spec.encodings.metrics?.length
    ? props.spec.encodings.metrics
    : props.spec.measures.map((measure) => measure.id);
  return encodedIds
    .map((id) => props.spec.measures.find((measure) => measure.id === id))
    .filter((measure): measure is ChartSpec['measures'][number] => Boolean(measure))
    .map((measure, index) => {
      const rawValue = metricItemValue(row, measure, index);
      const itemConfig = measure.kind === 'ratio'
        ? {
            field: measure.id,
            displayName: measure.displayName,
            aggregation: 'RATIO',
            unit: measure.format.unit,
            unitSuffix: measure.format.unitSuffix,
            decimalPlaces: measure.format.decimalPlaces,
            color: measure.color,
            colorOpacity: measure.colorOpacity,
          }
        : {
            field: measure.field,
            displayName: measure.displayName,
            aggregation: measure.aggregation,
            unit: measure.format?.unit,
            unitSuffix: measure.format?.unitSuffix,
            decimalPlaces: measure.format?.decimalPlaces,
            color: measure.color,
            colorOpacity: measure.colorOpacity,
          };
      const displayNumber = metricDisplayNumber(rawValue, itemConfig);
      const conditional = resolveMetricConditionalStyle(displayNumber, []);
      const displayParts = resolveMetricDisplayParts(rawValue, {}, itemConfig);
      return {
        id: measure.id,
        label: measure.displayName || (measure.kind === 'value' ? measure.field : measure.id),
        displayParts,
        statusText: conditional.icon
          ? conditional.icon === 'arrow-up'
            ? '↑'
            : conditional.icon === 'arrow-down'
              ? '↓'
              : '—'
          : undefined,
      };
    });
});

const fallbackMetricLayout = computed(() =>
  solveMetricCardLayout({
    layout: props.spec.visual?.metric?.layout === 'equal-pair'
      || props.spec.visual?.metric?.layout === 'equal-strip'
      || props.spec.visual?.metric?.layout === 'default-flow'
      || props.spec.visual?.metric?.layout === 'hero-support-1'
      || props.spec.visual?.metric?.layout === 'hero-support-2'
      || props.spec.visual?.metric?.layout === 'hero-support-3'
      ? props.spec.visual.metric.layout
      : 'hero-support-2',
    itemCount: fallbackMetricItems.value.length,
    metrics: fallbackMetricMetrics.value,
    spacing: tokens.value.metric.itemGap,
  }),
);

const fallbackMetricTypography = computed(() =>
  solveMetricTypography({
    metrics: fallbackMetricMetrics.value,
    itemRects: fallbackMetricLayout.value.itemRects,
    items: fallbackMetricItems.value.map((item) => ({
      label: item.label,
      fullText: item.displayParts.fullText,
      unit: item.displayParts.unit,
      status: item.statusText,
    })),
    unitRatio: tokens.value.metric.unitRatio,
    measureText: ({ text, size }) => String(text || '').length * size * 0.56,
  }),
);

const fallbackMetricPayload = computed(() => ({
  items: fallbackMetricItems.value,
  metrics: fallbackMetricMetrics.value,
  layout: fallbackMetricLayout.value,
  typography: fallbackMetricTypography.value,
}));

const metricReady = computed(() => Boolean(
  isMetricChart.value &&
    resolvedMetricPayload.value.items.length > 0 &&
    resolvedMetricPayload.value.metrics &&
    resolvedMetricPayload.value.layout &&
    resolvedMetricPayload.value.typography.length > 0,
));
const resolvedMetricPayload = computed(() => {
  if (
    props.metric &&
    props.metric.items?.length &&
    props.metric.metrics &&
    props.metric.layout &&
    props.metric.typography?.length
  ) {
    return props.metric;
  }
  return fallbackMetricPayload.value;
});

const resolvedTableRows = computed(() =>
  (props.tableRows?.length ? props.tableRows : props.result.rows).map((row, index) => ({
    ...row,
    __idx: (row as Record<string, unknown>).__idx ?? index,
  })),
);

const resolvedTableColumns = computed(() => {
  if (props.tableColumns?.length) return props.tableColumns;
  const explicitColumns = props.result.columns || [];
  if (explicitColumns.length) {
    return explicitColumns.map((column) => ({
      title: column.title,
      dataIndex: column.key,
      key: column.key,
      width: 120,
      ellipsis: true,
    }));
  }
  const firstRow = props.result.rows[0];
  if (!firstRow) return [];
  return Object.keys(firstRow).map((key) => ({
    title: props.result.fieldDisplayNames?.[key] || key,
    dataIndex: key,
    key,
    width: 120,
    ellipsis: true,
  }));
});

const contentRows = computed(() => isTableChart.value ? resolvedTableRows.value : props.result.rows);
const hasChartData = computed(() =>
  !isMetricChart.value &&
  (props.result.state === 'ready' || props.result.state === 'stale-data') &&
    (props.result.series.length > 0 || props.result.rows.length > 0),
);
const effectiveRenderState = computed(() =>
  resolveRuntimeChartComponentRenderState({
    isTableChart: isTableChart.value,
    rows: contentRows.value,
    hasChartData: hasChartData.value,
    runtimeState: props.result.state,
    renderState: props.renderState,
  }),
);

function buildBaseChartOption(container: RuntimeChartContainer) {
  if (isTableChart.value || isMetricChart.value) return {};
  return buildRuntimeChartOption({
    spec: props.spec,
    result: props.result,
    container,
    theme: props.theme,
    formatValue: props.formatValue,
    selection: props.selection,
  });
}

const initialBaseChartOption = computed(() => buildBaseChartOption(chartPlotContainer.value));

function buildPresentation(option: Record<string, any>) {
  if (isTableChart.value || isMetricChart.value) {
    return {
      option,
      sourceIndexMap: props.result.rows.map((_, index) => index),
    };
  }
  if (!presentationConfig.value.enabled) {
    return {
      option,
      sourceIndexMap: props.result.rows.map((_, index) => index),
    };
  }
  const displayScale = Math.max(0.4, Math.min(1, presentationRenderScale.value));
  const axisFontSize = Math.max(12, Math.min(16, Math.round(12 / displayScale)));
  const labelFontSize = Math.max(12, Math.min(14, axisFontSize - 1));
  return buildChartPresentationResult(option, {
    mode: 'presentation',
    textColor: tokens.value.text.primary,
    fontWeight: presentationConfig.value.fontWeight ?? 650,
    axisFontSize,
    labelFontSize,
    renderScale: displayScale,
    logicalWidth: Number(chartPlotContainer.value.width) || 360,
    logicalHeight: Number(chartPlotContainer.value.height) || 240,
  });
}

const chartPresentation = computed(() =>
  buildPresentation(initialBaseChartOption.value as Record<string, any>),
);

function suppressInternalChartTitle(option: Record<string, any>): Record<string, any> {
  const title = option.title;
  return {
    ...option,
    title: Array.isArray(title)
      ? title.map((item) => ({ ...(item || {}), show: false }))
      : { ...(title || {}), show: false },
  };
}

const chartOption = computed(() =>
  applyCategoryNavigatorRuntimeOption(
    suppressInternalChartTitle(chartPresentation.value.option as Record<string, any>),
    categoryWindowState.value,
  ),
);

const hasCategoryNavigator = computed(() => {
  const dataZoom = chartOption.value.dataZoom;
  const items = Array.isArray(dataZoom) ? dataZoom : dataZoom ? [dataZoom] : [];
  return items.some((item: any) => (
    item?.id === DASHBOARD_CATEGORY_NAVIGATOR_ID && item?.type === 'slider'
  ));
});

const chartSeriesAccessibilitySummary = computed(() => {
  const configuredSummary = String(chartOption.value.__dashboardAccessibleSummary || '').trim();
  if (configuredSummary) return configuredSummary;
  const rawSeries = chartOption.value.series;
  const names = (Array.isArray(rawSeries) ? rawSeries : rawSeries ? [rawSeries] : [])
    .map((series) => String(series?.name || '').trim())
    .filter((name, index, items) => Boolean(name) && items.indexOf(name) === index);
  return names.length ? `图表系列：${names.join('、')}` : '';
});

function optionItems(value: unknown): any[] {
  return Array.isArray(value) ? value : value ? [value] : [];
}

function runtimeCategories() {
  if (props.result.categories?.length) return props.result.categories;
  const dimension = props.spec.dimensions?.[0]?.field;
  return props.result.rows.map((row, index) => (
    dimension
      ? String((row as Record<string, unknown>)[dimension] ?? `项${index + 1}`)
      : `项${index + 1}`
  ));
}

function numericDatumValue(source: unknown): number | null {
  const raw = Array.isArray(source)
    ? source[0]
    : source && typeof source === 'object' && 'value' in source
      ? (source as { value?: unknown }).value
      : source;
  const numeric = Number(raw);
  return Number.isFinite(numeric) ? numeric : null;
}

function rawSeriesValue(option: Record<string, any>, rawIndex: number, renderIndex: number): number | null {
  const data = Array.isArray(option.data) ? option.data : [];
  return numericDatumValue(data[rawIndex] ?? data[renderIndex]);
}

function collectHorizontalBarLabelRequests(chart: any): ChartRenderedLabelRequest[] {
  if (props.spec.chartType !== 'horizontalBar') return [];
  const requests: ChartRenderedLabelRequest[] = [];
  const seriesModels = chart?.getModel?.()?.getSeries?.() || [];
  for (const seriesModel of seriesModels) {
    const option = seriesModel?.option || {};
    if (option.__dashboardSharedHorizontalBarLabels !== true) continue;
    const data = seriesModel.getData?.();
    const count = Math.max(0, Number(data?.count?.()) || 0);
    const texts = Array.isArray(option.__dashboardHorizontalBarLabelTexts)
      ? option.__dashboardHorizontalBarLabelTexts
      : [];
    const seriesId = String(seriesModel.id || option.id || '');
    for (let renderIndex = 0; renderIndex < count; renderIndex += 1) {
      const rawIndex = Math.max(0, Math.trunc(Number(data.getRawIndex?.(renderIndex)) || renderIndex));
      const text = String(texts[rawIndex] ?? texts[renderIndex] ?? '');
      if (!text) continue;
      requests.push({
        seriesId,
        renderIndex,
        text,
        fontSize: Math.max(11, Number(option.__dashboardHorizontalBarLabelFontSize) || 11),
        fontFamily: String(option.__dashboardHorizontalBarLabelFontFamily || CHART_FONT_FAMILY),
        value: rawSeriesValue(option, rawIndex, renderIndex),
      });
    }
  }
  return requests;
}

function resolveRenderedGeometry(generation: string) {
  if (generation !== activeGeometryGeneration.value || props.spec.chartType !== 'horizontalBar') return;
  const chart = (chartRef.value as any)?.chart;
  if (!chart) return;
  const labelRequests = collectHorizontalBarLabelRequests(chart);
  if (labelRequests.length === 0) {
    finalGeometry.value = null;
    return;
  }
  const measured = collectChartRenderedMeasurement({ chart, generation, labelRequests });
  const rawSeries = optionItems(chartOption.value.series);
  const decision = resolveChartGeometry({
    chartType: props.spec.chartType,
    fontFamily: CHART_FONT_FAMILY,
    logicalSize: chartPlotContainer.value,
    renderScale: normalizedContainer.value.renderScale,
    categories: runtimeCategories(),
    totalSeriesCount: rawSeries.length,
    barSeriesCount: rawSeries.filter((series) => series?.type === 'bar').length,
    legendRequested: rawSeries.length > 1,
    rendered: measured,
    session: geometrySession.value,
    themeTextCandidates: [
      tokens.value.text.primary,
      '#ffffff',
      '#000000',
    ],
  });
  if (generation !== activeGeometryGeneration.value) return;
  geometrySession.value = decision.session;
  finalGeometry.value = decision;
}

function scheduleRenderedGeometryFinalize() {
  if (props.spec.chartType !== 'horizontalBar') return;
  const generation = activeGeometryGeneration.value || `g-${++geometryGenerationCounter}`;
  activeGeometryGeneration.value = generation;
  cancelPendingRenderedGeometry();
  renderedGeometryFrame = requestAnimationFrame(() => {
    renderedGeometryFrame = 0;
    resolveRenderedGeometry(generation);
  });
}

function handleChartFinished() {
  scheduleRenderedGeometryFinalize();
}

const sharedHorizontalLabels = computed(() => {
  if (!hasChartData.value) return null;
  if (props.spec.chartType !== 'horizontalBar') return null;
  const decision = finalGeometry.value?.labels;
  return decision && decision.items.length > 0 ? decision : null;
});

const runtimeGeometrySignature = computed(() =>
  finalGeometry.value?.signature
  || String(chartOption.value.__dashboardGeometrySignature || '').trim()
  || undefined,
);

function handleCategoryDataZoom(event: any) {
  const nextWindow = selectCategoryNavigatorWindowEvent({
    option: chartOption.value,
    event,
  });
  if (nextWindow) {
    categoryWindowState.value = nextWindow;
    scheduleRenderedGeometryFinalize();
  }
}

function serializableChartOption(value: unknown): unknown {
  if (typeof value === 'function') return undefined;
  if (Array.isArray(value)) {
    return value
      .map((item) => serializableChartOption(item))
      .filter((item) => item !== undefined);
  }
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).flatMap(([key, item]) => {
      const next = serializableChartOption(item);
      return next === undefined ? [] : [[key, next]];
    }),
  );
}

const serializedChartOption = computed(() => {
  try {
    return JSON.stringify(serializableChartOption(chartOption.value));
  } catch {
    return '{}';
  }
});

watch(serializedChartOption, () => {
  if (props.spec.chartType !== 'horizontalBar') {
    finalGeometry.value = null;
    return;
  }
  nextTick(() => beginRenderedGeometryGeneration());
}, { immediate: true, flush: 'post' });

const rootStyle = computed(() => ({
  color: tokens.value.text.primary,
  fontFamily: tokens.value.font.family,
  '--runtime-surface-plot': tokens.value.surface.plot,
  '--runtime-surface-tint': tokens.value.surface.tint,
  '--runtime-text-primary': tokens.value.text.primary,
  '--runtime-text-secondary': tokens.value.text.secondary,
  '--runtime-border-divider': tokens.value.border.divider,
  '--runtime-table-header-surface': tokens.value.table.headerBackground,
  '--runtime-table-row-surface': tokens.value.table.rowBackground,
  '--runtime-table-zebra-surface': tokens.value.table.zebraBackground,
  '--runtime-table-border': tokens.value.table.border,
  '--runtime-table-text': tokens.value.text.primary,
  '--runtime-table-pagination-surface': tokens.value.table.zebraBackground,
  '--runtime-title-font-size': `${runtimeTitleMetrics.value.fontSize}px`,
  '--runtime-title-line-height': `${runtimeTitleMetrics.value.lineHeight}px`,
  '--runtime-title-min-height': `${runtimeTitleMetrics.value.minHeight}px`,
  '--runtime-title-height': `${runtimeTitleMetrics.value.height}px`,
  '--runtime-title-padding': runtimeTitleMetrics.value.padding,
  '--runtime-title-font-weight': runtimeTitleMetrics.value.fontWeight,
  '--runtime-chart-font-family': CHART_FONT_FAMILY,
}));

function sourceIndexForParams(params: any) {
  return resolvePresentationSourceIndex(chartPresentation.value.sourceIndexMap, params?.dataIndex);
}

function handleChartClick(params: unknown) {
  const sourceIndex = sourceIndexForParams(params as any);
  const focusedWindow = focusCategoryNavigatorWindow({
    option: chartOption.value,
    previous: categoryWindowState.value,
    focusValue: sourceIndex,
  });
  if (focusedWindow) categoryWindowState.value = focusedWindow;
  const row = sourceIndex >= 0 ? props.result.rows[sourceIndex] || null : null;
  emit('chart-click', { params, row, sourceIndex });
}
</script>

<style scoped>
.runtime-chart-renderer-shell {
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  background: transparent;
}

.runtime-chart-renderer {
  position: relative;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  align-items: stretch;
  justify-content: stretch;
  overflow: hidden;
  color: var(--runtime-text-primary);
  background: var(--runtime-surface-plot);
}

.runtime-chart-title {
  box-sizing: border-box;
  flex: 0 0 auto;
  height: var(--runtime-title-height);
  min-height: var(--runtime-title-min-height);
  padding: var(--runtime-title-padding);
  overflow: hidden;
  color: var(--runtime-text-primary);
  font-family: var(--runtime-chart-font-family);
  font-size: var(--runtime-title-font-size);
  font-weight: var(--runtime-title-font-weight);
  line-height: var(--runtime-title-line-height);
  text-overflow: ellipsis;
  text-shadow: none;
  white-space: nowrap;
  pointer-events: none;
}

.runtime-chart-plot {
  position: relative;
  display: flex;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  background: var(--runtime-surface-plot);
}

.runtime-chart-echarts {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  width: 100%;
  height: 100%;
}

.runtime-chart-empty {
  color: var(--runtime-text-secondary);
  font-size: 13px;
}

.runtime-chart-series-summary {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
  border: 0;
}

.runtime-chart-table,
.runtime-chart-plot :deep(.ant-table),
.runtime-chart-plot :deep(.ant-table-container),
.runtime-chart-plot :deep(.ant-table-content) {
  width: 100%;
  background: var(--runtime-table-row-surface);
  color: var(--runtime-table-text);
}

.runtime-chart-plot :deep(.ant-table-wrapper) {
  width: 100%;
  height: 100%;
}

.runtime-chart-plot :deep(.ant-table-thead > tr > th) {
  background: var(--runtime-table-header-surface);
  color: var(--runtime-table-text);
  border-color: var(--runtime-table-border);
}

.runtime-chart-plot :deep(.ant-table-tbody > tr > td) {
  background: var(--runtime-table-row-surface);
  color: var(--runtime-table-text);
  border-color: var(--runtime-table-border);
}

.runtime-chart-plot :deep(.ant-table-tbody > tr:nth-child(even) > td) {
  background: var(--runtime-table-zebra-surface);
}

.runtime-chart-plot :deep(.ant-table-tbody > tr.ant-table-row:hover > td) {
  background: var(--runtime-table-zebra-surface);
}

.runtime-chart-plot :deep(.ant-pagination-item),
.runtime-chart-plot :deep(.ant-pagination-prev .ant-pagination-item-link),
.runtime-chart-plot :deep(.ant-pagination-next .ant-pagination-item-link) {
  background: var(--runtime-table-pagination-surface);
  border-color: var(--runtime-table-border);
}

.runtime-chart-plot :deep(.ant-pagination-item a),
.runtime-chart-plot :deep(.ant-pagination-prev button),
.runtime-chart-plot :deep(.ant-pagination-next button) {
  color: var(--runtime-table-text);
}

.runtime-chart-plot :deep(.ant-pagination-item-active) {
  background: var(--runtime-surface-tint);
  border-color: var(--runtime-border-divider);
}
</style>
