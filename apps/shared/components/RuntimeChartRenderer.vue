<template>
  <div
    class="runtime-chart-renderer-shell"
    :style="rootStyle"
    :data-runtime-chart-container="JSON.stringify(normalizedContainer)"
    :data-runtime-chart-typography="JSON.stringify(runtimeTypography)"
  >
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
        :data-runtime-axis-text-bounds="serializedRenderedAxisTextBounds"
        :data-runtime-text-bounds="serializedRenderedTextBounds"
        :data-runtime-chart-option="serializedChartOption"
      >
        <div v-if="runtimeTitleText" class="runtime-chart-title" :title="runtimeTitleText">
          {{ runtimeTitleText }}
        </div>

        <div
          ref="plotRef"
          class="runtime-chart-plot"
          @pointerdown.capture="handleChartNativePointerDown"
          @click.capture="handleChartNativeClick"
        >
          <slot name="overlay" />

          <a-table
            v-if="isTableChart"
            class="runtime-chart-table"
            :columns="resolvedTableColumns"
            :data-source="resolvedTableRows"
            :pagination="tablePagination"
            :scroll="resolvedTableScroll"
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
                :typography="runtimeTypography"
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
  GraphicComponent,
  GridComponent,
  LegendComponent,
  TitleComponent,
  TooltipComponent,
} from 'echarts/components';
import type { ChartDataResult, ChartSpec } from '@sanqingqi/schemas';
import {
  applyRuntimeChartSelection,
  applyRuntimeChartSelectionAtIndex,
  buildRuntimeChartOption,
  resolveRuntimeChartGeometryContext,
  resolveRuntimeTableScroll,
  runtimeChartSelectionDataIndex,
  type RuntimeChartContainer,
  type RuntimeChartSelection,
} from '../chartRuntimeOption';
import type { DashboardThemeRuntime } from '../dashboardThemeRuntime';
import { buildChartPresentationResult, resolvePresentationSourceIndex } from '../chartPresentation';
import {
  applyCategoryNavigatorRuntimeOption,
  createCategoryWindowFrameScheduler,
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
  type MetricTypographySolution,
} from '../metricCard';
import type { RenderMetrics } from '../renderMetrics';
import { createRenderMetrics } from '../renderMetrics';
import { CHART_FONT_FAMILY, resolveChartGeometry, type ChartGeometry, type ChartGeometrySessionState } from '../chartGeometry';
import { resolveChartTypography } from '../chartTypography';
import {
  collectChartRenderedAxisTextBounds,
  collectChartRenderedMeasurement,
  collectChartRenderedTextBounds,
  type ChartRenderedAxisTextBounds,
  type ChartRenderedLabelRequest,
  type ChartRenderedTextBounds,
} from '../chartRenderedMeasurement';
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
  GraphicComponent,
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

type MetricTypography = MetricTypographySolution;

type RuntimeTableColumn = {
  title: unknown;
  dataIndex?: string;
  key?: string;
  width?: number;
  ellipsis?: boolean;
};

type RuntimeChartPresentation = {
  enabled?: boolean;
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
const renderedAxisTextBounds = ref<ChartRenderedAxisTextBounds>({
  canvasRect: { x: 0, y: 0, width: 0, height: 0 },
  items: [],
});
const renderedTextBounds = ref<ChartRenderedTextBounds>({
  canvasRect: { x: 0, y: 0, width: 0, height: 0 },
  items: [],
});
const activeGeometryGeneration = ref('');
const geometrySession = ref<ChartGeometrySessionState>({ generation: 'initial', railRemeasureCount: 0 });
const chartUpdateOptions = computed(() => ({
  notMerge: false,
  lazyUpdate: false,
  replaceMerge: ['series', 'xAxis', 'yAxis', 'grid', 'dataZoom', 'graphic'],
}));
let plotResizeObserver: ResizeObserver | null = null;
let plotResizeFrame = 0;
let pendingPlotSize: { width: number; height: number } | null = null;
let plotResizeGeneration = 0;
let renderedGeometryFrame = 0;
let geometryGenerationCounter = 0;
let immediateSelectionFeedbackTimer = 0;
let immediateSelectionFeedbackElement: HTMLElement | null = null;
let pendingNativeChartClickFallback: {
  sourceIndex: number;
  params: Record<string, unknown>;
  row: Record<string, unknown> | null;
  sequence: number;
} | null = null;
let nativeChartClickFallbackTimer = 0;
let nativeChartClickSequence = 0;
let lastNativeChartClickFallback: { sourceIndex: number; at: number; sequence: number } | null = null;

function cancelPendingPlotResize() {
  if (plotResizeFrame) cancelAnimationFrame(plotResizeFrame);
  plotResizeFrame = 0;
  pendingPlotSize = null;
}

function cancelPendingRenderedGeometry() {
  if (renderedGeometryFrame) cancelAnimationFrame(renderedGeometryFrame);
  renderedGeometryFrame = 0;
}

function cancelPendingCategoryWindow() {
  categoryWindowScheduler.cancel();
}

const categoryWindowScheduler = createCategoryWindowFrameScheduler({
  requestFrame: (callback) => requestAnimationFrame(callback),
  cancelFrame: (frameId) => cancelAnimationFrame(frameId),
  commit: (nextWindow) => {
    categoryWindowState.value = nextWindow;
    scheduleRenderedGeometryFinalize();
  },
  clear: () => {
    categoryWindowState.value = null;
  },
});

function clearImmediateSelectionFeedback() {
  if (immediateSelectionFeedbackTimer) window.clearTimeout(immediateSelectionFeedbackTimer);
  immediateSelectionFeedbackTimer = 0;
  if (immediateSelectionFeedbackElement) {
    immediateSelectionFeedbackElement.removeAttribute('data-runtime-immediate-selection-index');
    immediateSelectionFeedbackElement.style.display = 'none';
  }
}

function ensureImmediateSelectionFeedbackElement(): HTMLElement | null {
  const host = plotRef.value;
  if (!host) return null;
  if (!immediateSelectionFeedbackElement || !immediateSelectionFeedbackElement.isConnected) {
    immediateSelectionFeedbackElement = document.createElement('div');
    immediateSelectionFeedbackElement.className = 'runtime-chart-immediate-selection';
    immediateSelectionFeedbackElement.setAttribute('aria-hidden', 'true');
    immediateSelectionFeedbackElement.style.display = 'none';
    host.appendChild(immediateSelectionFeedbackElement);
  }
  return immediateSelectionFeedbackElement;
}

function showImmediateSelectionFeedback(sourceIndex: number, x: number, y: number) {
  const element = ensureImmediateSelectionFeedbackElement();
  if (!element) return;
  element.setAttribute('data-runtime-immediate-selection-index', String(sourceIndex));
  element.style.display = 'block';
  element.style.left = `${x}px`;
  element.style.top = `${y}px`;
  element.style.borderColor = tokens.value.state?.accent || '#0d9488';
  scheduleImmediateSelectionFeedbackClear();
}

function scheduleImmediateSelectionFeedbackClear() {
  if (immediateSelectionFeedbackTimer) window.clearTimeout(immediateSelectionFeedbackTimer);
  immediateSelectionFeedbackTimer = window.setTimeout(() => {
    immediateSelectionFeedbackTimer = 0;
    if (immediateSelectionFeedbackElement) {
      immediateSelectionFeedbackElement.removeAttribute('data-runtime-immediate-selection-index');
      immediateSelectionFeedbackElement.style.display = 'none';
    }
  }, 240);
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
  ensureImmediateSelectionFeedbackElement();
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
  cancelPendingCategoryWindow();
  cancelPendingRenderedGeometry();
  clearImmediateSelectionFeedback();
  clearNativeChartClickFallback();
  immediateSelectionFeedbackElement?.remove();
  immediateSelectionFeedbackElement = null;
});

const isMetricChart = computed(() => props.spec.chartType === 'metricCard');
const isTableChart = computed(() => props.spec.chartType === 'table');
const runtimeTitleText = computed(() =>
  props.spec.chartType === 'miniTrend' ? '' : String(props.spec.title || '').trim(),
);
const presentationConfig = computed(() => props.presentation || {});
const normalizedContainer = computed<RuntimeChartContainer & { width: number; height: number }>(() => ({
  width: props.container?.width ?? 360,
  height: props.container?.height ?? 240,
  role: props.container?.role ?? (isTableChart.value ? 'table' : isMetricChart.value ? 'metric' : 'panel'),
  density: props.container?.density ?? 'normal',
}));
const runtimeTypography = computed(() => resolveChartTypography(normalizedContainer.value));
const runtimeTitleMetrics = computed(() => {
  const fontSize = runtimeTypography.value.title;
  const lineHeight = Math.ceil(fontSize * 1.3);
  const availableWidth = Math.max(1, Number(normalizedContainer.value.width || 360) - 20);
  const estimatedWidth = [...runtimeTitleText.value].reduce((width, character) => {
    if (/[^\x00-\xff]/.test(character)) return width + fontSize;
    if (/\s/.test(character)) return width + fontSize * 0.35;
    return width + fontSize * 0.6;
  }, 0);
  const maxLines = Number(normalizedContainer.value.height || 240) >= 120 ? 2 : 1;
  const lineCount = Math.min(maxLines, Math.max(1, Math.ceil(estimatedWidth / availableWidth)));
  return {
    fontSize,
    lineHeight,
    minHeight: lineHeight + 7,
    height: lineHeight * lineCount + 9,
    maxHeight: lineHeight * maxLines + 9,
    maxLines,
    padding: '7px 10px 2px',
    fontWeight: String(Math.max(650, Number(presentationConfig.value.fontWeight) || 650)),
  };
});

const chartPlotContainer = computed<RuntimeChartContainer>(() => ({
  ...normalizedContainer.value,
  width: observedPlotSize.value?.width ?? normalizedContainer.value.width,
  height: observedPlotSize.value?.height ?? Math.max(
      60,
      Number(normalizedContainer.value.height || 240) - (runtimeTitleText.value ? runtimeTitleMetrics.value.height : 0),
    ),
}));
const geometryContext = computed(() => resolveRuntimeChartGeometryContext(chartPlotContainer.value));
const resolvedTableScroll = computed(() => resolveRuntimeTableScroll(chartPlotContainer.value));

const containerSize = computed(() => ({
  width: Number(normalizedContainer.value.width) || 360,
  height: Number(normalizedContainer.value.height) || 240,
}));
const renderMetrics = computed(() =>
  createRenderMetrics(containerSize.value, 1, typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1),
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
    layout: fallbackMetricLayout.value,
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
    typography: runtimeTypography.value,
    categoryWindow: categoryWindowState.value,
    theme: props.theme,
    formatValue: props.formatValue,
  });
}

const initialBaseChartOption = computed(() => buildBaseChartOption(chartPlotContainer.value));

const categoryDataSignature = computed(() => JSON.stringify({
  chartId: props.spec.id,
  chartType: props.spec.chartType,
  categories: props.result.categories || [],
}));

watch(categoryDataSignature, (next, previous) => {
  if (previous === undefined || next === previous) return;
  categoryWindowScheduler.reset();
});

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
  return buildChartPresentationResult(option, {
    mode: 'presentation',
    textColor: tokens.value.text.primary,
    fontWeight: presentationConfig.value.fontWeight ?? 650,
    logicalWidth: geometryContext.value.logicalSize.width,
    logicalHeight: geometryContext.value.logicalSize.height,
    typography: runtimeTypography.value,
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

function currentNavigatedBaseOption() {
  return applyCategoryNavigatorRuntimeOption(
    suppressInternalChartTitle(chartPresentation.value.option as Record<string, any>),
    categoryWindowState.value,
  );
}

const chartOption = computed(() =>
  applyRuntimeChartSelection(
    currentNavigatedBaseOption(),
    props.result,
    props.selection,
    tokens.value.state?.accent || '#0d9488',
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

function parsePercentNumber(value: unknown): number | undefined {
  const text = String(value ?? '').trim();
  if (!text) return undefined;
  const numericText = text.endsWith('%') ? text.slice(0, -1).trim() : text;
  const numeric = Number(numericText);
  return Number.isFinite(numeric) ? numeric : undefined;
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
  const firstBarSeries = rawSeries.find((series) => series?.type === 'bar') as Record<string, unknown> | undefined;
  const decision = resolveChartGeometry({
    chartType: props.spec.chartType,
    fontFamily: CHART_FONT_FAMILY,
    typography: runtimeTypography.value,
    logicalSize: geometryContext.value.logicalSize,
    categories: runtimeCategories(),
    totalSeriesCount: rawSeries.length,
    barSeriesCount: rawSeries.filter((series) => series?.type === 'bar').length,
    categoryGapPercent: parsePercentNumber(firstBarSeries?.barCategoryGap),
    seriesGapPercent: parsePercentNumber(firstBarSeries?.barGap),
    widthMode: firstBarSeries?.barMaxWidth !== undefined ? 'fixed' : 'auto',
    fixedWidth: firstBarSeries?.barMaxWidth,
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
  const chart = (chartRef.value as any)?.chart;
  renderedAxisTextBounds.value = chart
    ? collectChartRenderedAxisTextBounds(chart)
    : { canvasRect: { x: 0, y: 0, width: 0, height: 0 }, items: [] };
  renderedTextBounds.value = chart
    ? collectChartRenderedTextBounds(chart)
    : { canvasRect: { x: 0, y: 0, width: 0, height: 0 }, items: [] };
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

const serializedRenderedAxisTextBounds = computed(() => {
  try {
    return JSON.stringify(renderedAxisTextBounds.value);
  } catch {
    return JSON.stringify({ canvasRect: { x: 0, y: 0, width: 0, height: 0 }, items: [] });
  }
});

const serializedRenderedTextBounds = computed(() => {
  try {
    return JSON.stringify(renderedTextBounds.value);
  } catch {
    return JSON.stringify({ canvasRect: { x: 0, y: 0, width: 0, height: 0 }, items: [] });
  }
});

function handleCategoryDataZoom(event: any) {
  const nextWindow = selectCategoryNavigatorWindowEvent({
    option: chartOption.value,
    event,
  });
  if (nextWindow) {
    categoryWindowScheduler.schedule(nextWindow);
  }
}

function debugDataItemSnapshot(datum: unknown): unknown {
  if (!datum || typeof datum !== 'object' || Array.isArray(datum)) return datum;
  const source = datum as Record<string, unknown>;
  return {
    value: source.value,
    name: source.name,
    itemStyle: source.itemStyle,
    label: source.label,
    selected: source.selected,
  };
}

function debugAxisSnapshot(axis: unknown): unknown {
  if (!axis || typeof axis !== 'object') return axis;
  const source = axis as Record<string, unknown>;
  return {
    type: source.type,
    min: source.min,
    max: source.max,
    data: source.data,
    name: source.name,
    position: source.position,
    offset: source.offset,
    axisLabel: source.axisLabel,
    nameTextStyle: source.nameTextStyle,
    axisLine: source.axisLine,
    axisTick: source.axisTick,
    splitLine: source.splitLine,
    __measureIds: source.__measureIds,
  };
}

function debugSeriesSnapshot(series: unknown): unknown {
  if (!series || typeof series !== 'object') return series;
  const source = series as Record<string, any>;
  return {
    id: source.id,
    name: source.name,
    type: source.type,
    yAxisIndex: source.yAxisIndex,
    xAxisIndex: source.xAxisIndex,
    data: Array.isArray(source.data) ? source.data.map(debugDataItemSnapshot) : source.data,
    label: source.label,
    endLabel: source.endLabel,
    axisLabel: source.axisLabel,
    detail: source.detail,
    title: source.title,
    labelLine: source.labelLine,
    itemStyle: source.itemStyle,
    lineStyle: source.lineStyle,
    areaStyle: source.areaStyle,
    showSymbol: source.showSymbol,
    symbolSize: source.symbolSize,
    barGap: source.barGap,
    barCategoryGap: source.barCategoryGap,
    barMaxWidth: source.barMaxWidth,
    __dashboardCartesianLabelsRequired: source.__dashboardCartesianLabelsRequired,
    __dashboardSharedHorizontalBarLabels: source.__dashboardSharedHorizontalBarLabels,
    __dashboardHorizontalBarLabelTexts: source.__dashboardHorizontalBarLabelTexts,
    __dashboardHorizontalBarLabelFontSize: source.__dashboardHorizontalBarLabelFontSize,
    __dashboardHorizontalBarLabelFontFamily: source.__dashboardHorizontalBarLabelFontFamily,
    __dashboardGaugeProjection: source.__dashboardGaugeProjection,
  };
}

function debugChartOptionSnapshot(option: Record<string, any>): Record<string, unknown> {
  return {
    backgroundColor: option.backgroundColor,
    textStyle: option.textStyle,
    title: optionItems(option.title).map((item) => ({
      text: item?.text,
      show: item?.show,
      textStyle: item?.textStyle,
      subtextStyle: item?.subtextStyle,
    })),
    tooltip: option.tooltip,
    grid: option.grid,
    legend: option.legend,
    xAxis: optionItems(option.xAxis).map(debugAxisSnapshot),
    yAxis: optionItems(option.yAxis).map(debugAxisSnapshot),
    dataZoom: optionItems(option.dataZoom).map((item) => ({
      id: item?.id,
      type: item?.type,
      orient: item?.orient,
      startValue: item?.startValue,
      endValue: item?.endValue,
      start: item?.start,
      end: item?.end,
      handleSize: item?.handleSize,
    })),
    series: optionItems(option.series).map(debugSeriesSnapshot),
    __dashboardGeometrySignature: option.__dashboardGeometrySignature,
    __dashboardCategoryWindowCapacity: option.__dashboardCategoryWindowCapacity,
    __dashboardCartesianLabelLayout: option.__dashboardCartesianLabelLayout,
    __dashboardAccessibleSummary: option.__dashboardAccessibleSummary,
  };
}

const serializedChartOption = computed(() => {
  try {
    return JSON.stringify(debugChartOptionSnapshot(chartOption.value as Record<string, any>));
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
  fontFamily: CHART_FONT_FAMILY,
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
  '--runtime-title-max-height': `${runtimeTitleMetrics.value.maxHeight}px`,
  '--runtime-title-line-clamp': String(runtimeTitleMetrics.value.maxLines),
  '--runtime-title-padding': runtimeTitleMetrics.value.padding,
  '--runtime-title-font-weight': runtimeTitleMetrics.value.fontWeight,
  '--runtime-chart-font-family': CHART_FONT_FAMILY,
}));

function finiteNumber(value: unknown): number | null {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function categoryProjectionCoordinate(input: {
  chart: any;
  categories: unknown[];
  categoryIndex: number;
  horizontalCategory: boolean;
  axisIndex: number;
  seriesIndex: unknown;
}): number | null {
  const axisFinder = input.horizontalCategory
    ? { yAxisIndex: input.axisIndex }
    : { xAxisIndex: input.axisIndex };
  try {
    const axisPixel = input.chart.convertToPixel(axisFinder, input.categories[input.categoryIndex]);
    const axisCoordinate = Array.isArray(axisPixel)
      ? finiteNumber(axisPixel[input.horizontalCategory ? 1 : 0])
      : finiteNumber(axisPixel);
    if (axisCoordinate !== null) return axisCoordinate;
  } catch {
    // Some mixed-axis ECharts options cannot project a category through the axis finder alone.
  }

  const seriesIndex = finiteNumber(input.seriesIndex);
  if (seriesIndex === null) return null;
  try {
    const seriesPixel = input.chart.convertToPixel(
      { seriesIndex },
      input.horizontalCategory
        ? [0, input.categories[input.categoryIndex]]
        : [input.categories[input.categoryIndex], 0],
    );
    if (!Array.isArray(seriesPixel)) return null;
    return finiteNumber(seriesPixel[input.horizontalCategory ? 1 : 0]);
  } catch {
    return null;
  }
}

function nearestCategoryIndexFromPixel(input: {
  chart: any;
  categories: unknown[];
  horizontalCategory: boolean;
  axisIndex: number;
  seriesIndex: unknown;
  offsetX: number;
  offsetY: number;
}): number {
  const target = input.horizontalCategory ? input.offsetY : input.offsetX;
  let bestIndex = -1;
  let bestDistance = Number.POSITIVE_INFINITY;
  input.categories.forEach((_, categoryIndex) => {
    const coordinate = categoryProjectionCoordinate({ ...input, categoryIndex });
    if (coordinate === null) return;
    const distance = Math.abs(coordinate - target);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestIndex = categoryIndex;
    }
  });
  return bestIndex;
}

function chartPointerOffsets(params: any): { chart: any; offsetX: number; offsetY: number } | null {
  const chart = (chartRef.value as any)?.chart;
  const event = params?.event;
  const nestedEvent = event?.event;
  const chartDom = chart?.getDom?.();
  const chartRect = chartDom?.getBoundingClientRect?.();
  const coordinateFromEvent = (axis: 'x' | 'y') => {
    const offset = axis === 'x'
      ? Number(event?.offsetX ?? event?.zrX ?? nestedEvent?.offsetX ?? nestedEvent?.layerX)
      : Number(event?.offsetY ?? event?.zrY ?? nestedEvent?.offsetY ?? nestedEvent?.layerY);
    if (Number.isFinite(offset)) return offset;
    const client = axis === 'x'
      ? Number(event?.clientX ?? nestedEvent?.clientX)
      : Number(event?.clientY ?? nestedEvent?.clientY);
    const rectStart = axis === 'x' ? Number(chartRect?.left) : Number(chartRect?.top);
    const rectSize = axis === 'x' ? Number(chartRect?.width) : Number(chartRect?.height);
    const localSize = axis === 'x'
      ? Number(chartDom?.clientWidth || chartRect?.width || 1)
      : Number(chartDom?.clientHeight || chartRect?.height || 1);
    const scale = rectSize / Math.max(1, localSize);
    return Number.isFinite(client) && Number.isFinite(rectStart)
      ? (client - rectStart) / (Number.isFinite(scale) && scale > 0 ? scale : 1)
      : Number.NaN;
  };
  const offsetX = coordinateFromEvent('x');
  const offsetY = coordinateFromEvent('y');
  if (!chart || !Number.isFinite(offsetX) || !Number.isFinite(offsetY)) return null;
  return { chart, offsetX, offsetY };
}

function chartPointerOffsetsFromNativeEvent(event: MouseEvent | PointerEvent): { chart: any; offsetX: number; offsetY: number } | null {
  const chart = (chartRef.value as any)?.chart;
  const chartDom = chart?.getDom?.();
  const chartRect = chartDom?.getBoundingClientRect?.();
  const scaleX = Number(chartRect?.width) / Math.max(1, Number(chartDom?.clientWidth || chartRect?.width || 1));
  const scaleY = Number(chartRect?.height) / Math.max(1, Number(chartDom?.clientHeight || chartRect?.height || 1));
  const offsetX = (Number(event.clientX) - Number(chartRect?.left)) / (Number.isFinite(scaleX) && scaleX > 0 ? scaleX : 1);
  const offsetY = (Number(event.clientY) - Number(chartRect?.top)) / (Number.isFinite(scaleY) && scaleY > 0 ? scaleY : 1);
  if (!chart || !Number.isFinite(offsetX) || !Number.isFinite(offsetY)) return null;
  return { chart, offsetX, offsetY };
}

type InteractiveChartPointerHit = {
  seriesIndex: number | null;
  dataIndex: number | null;
};

function rawDataIndexForChartHit(chart: any, seriesIndex: number | null, renderIndex: number | null): number | null {
  if (seriesIndex === null || renderIndex === null) return renderIndex;
  const seriesModel = chart?.getModel?.()?.getSeriesByIndex?.(seriesIndex)
    || chart?.getModel?.()?.getSeries?.()?.[seriesIndex];
  const data = seriesModel?.getData?.();
  const rawIndex = finiteNumber(data?.getRawIndex?.(renderIndex));
  return rawIndex !== null ? rawIndex : renderIndex;
}

function echartsElementRuntimeData(element: any): Record<string, any> | null {
  if (!element || typeof element !== 'object') return null;
  const directDataIndex = finiteNumber(element.dataIndex ?? element.dataIndexInside ?? element.rawIndex);
  const directSeriesIndex = finiteNumber(element.seriesIndex ?? element.componentIndex);
  if (directSeriesIndex !== null && directDataIndex !== null) {
    return { seriesIndex: directSeriesIndex, dataIndex: directDataIndex };
  }
  for (const key of Object.keys(element)) {
    if (!key.startsWith('__ec')) continue;
    const value = element[key];
    if (value && typeof value === 'object') return value as Record<string, any>;
  }
  return null;
}

function interactiveChartPointerHit(
  pointer: { chart: any; offsetX: number; offsetY: number },
): InteractiveChartPointerHit | null {
  const zrHandler = pointer.chart?.getZr?.()?.handler;
  const hover = zrHandler?.findHover(pointer.offsetX, pointer.offsetY);
  const hoverTarget = hover?.target || hover?.topTarget;
  if (!hoverTarget) return null;
  let current: any = hoverTarget;
  for (let depth = 0; current && depth < 12; depth += 1) {
    const ecData = echartsElementRuntimeData(current);
    const dataIndex = finiteNumber(ecData?.dataIndex);
    const seriesIndex = finiteNumber(ecData?.seriesIndex);
    if (seriesIndex !== null && dataIndex !== null) {
      const rawIndex = rawDataIndexForChartHit(pointer.chart, seriesIndex, dataIndex);
      return { seriesIndex, dataIndex: rawIndex };
    }
    const eventData = ecData?.eventData as Record<string, unknown> | undefined;
    if (eventData?.selfType === 'area') return null;
    if (eventData?.componentType === 'series') {
      const eventSeriesIndex = finiteNumber(eventData.seriesIndex);
      if (eventSeriesIndex !== null) {
        const eventDataIndex = finiteNumber(eventData.dataIndex);
        const rawIndex = rawDataIndexForChartHit(pointer.chart, eventSeriesIndex, eventDataIndex);
        return {
          seriesIndex: eventSeriesIndex,
          dataIndex: rawIndex,
        };
      }
    }
    if (eventData?.componentType && eventData.componentType !== 'series') return null;
    current = current.parent;
  }
  return null;
}

function firstInteractiveSeriesIndex(option: Record<string, any>): number | null {
  const index = optionItems(option.series).findIndex((series) =>
    Array.isArray(series?.data) && ['bar', 'line', 'pie'].includes(series.type),
  );
  return index >= 0 ? index : null;
}

function categoryIndexFromPointerOffsets(
  pointer: { chart: any; offsetX: number; offsetY: number },
  seriesIndex: unknown,
): number {
  const { chart, offsetX, offsetY } = pointer;
  const option = chartOption.value as Record<string, any>;
  const xAxes = optionItems(option.xAxis);
  const yAxes = optionItems(option.yAxis);
  const hasCategoryAxisData = (axis: any) => Array.isArray(axis?.data) && axis.data.length > 0;
  const yCategoryIndex = yAxes.findIndex(hasCategoryAxisData);
  const xCategoryIndex = xAxes.findIndex(hasCategoryAxisData);
  const horizontalCategory = yCategoryIndex >= 0;
  const axisIndex = horizontalCategory ? yCategoryIndex : xCategoryIndex;
  const categories = horizontalCategory
    ? yAxes[yCategoryIndex]?.data
    : xAxes[xCategoryIndex]?.data;
  if (!Array.isArray(categories) || categories.length === 0 || axisIndex < 0) return -1;
  try {
    const raw = chart.convertFromPixel(
      horizontalCategory ? { yAxisIndex: axisIndex } : { xAxisIndex: axisIndex },
      [offsetX, offsetY],
    );
    const value = Array.isArray(raw)
      ? raw[horizontalCategory ? 1 : 0]
      : raw;
    const namedIndex = categories.findIndex((category) => String(category) === String(value));
    if (namedIndex >= 0) return namedIndex;
    const numericIndex = Math.round(Number(value));
    if (numericIndex >= 0 && numericIndex < categories.length) return numericIndex;
  } catch {
    // Fall through to geometry projection below.
  }
  return nearestCategoryIndexFromPixel({
    chart,
    categories,
    horizontalCategory,
    axisIndex,
    seriesIndex,
    offsetX,
    offsetY,
  });
}

function categoryIndexFromPointer(params: any): number {
  const pointer = chartPointerOffsets(params);
  if (!pointer) return -1;
  return categoryIndexFromPointerOffsets(pointer, params?.seriesIndex);
}

function sourceIndexForParams(params: any) {
  const direct = resolvePresentationSourceIndex(chartPresentation.value.sourceIndexMap, params?.dataIndex);
  if (direct >= 0) return direct;
  return resolvePresentationSourceIndex(chartPresentation.value.sourceIndexMap, categoryIndexFromPointer(params));
}

function sourceIndexForPointerOffsets(
  pointer: { chart: any; offsetX: number; offsetY: number },
  seriesIndex: unknown,
) {
  return resolvePresentationSourceIndex(
    chartPresentation.value.sourceIndexMap,
    categoryIndexFromPointerOffsets(pointer, seriesIndex),
  );
}

function paintImmediateSelection(sourceIndex: number, params: any) {
  if (sourceIndex < 0) return;
  const currentIndex = props.selection
    ? runtimeChartSelectionDataIndex(props.result, props.selection)
    : -1;
  const pointer = chartPointerOffsets(params);
  if (currentIndex === sourceIndex) {
    paintImmediateSelectionClear();
    return;
  }
  paintImmediateSelectionOption(sourceIndex);
  if (!pointer) return;
  showImmediateSelectionFeedback(sourceIndex, pointer.offsetX, pointer.offsetY);
}

function paintImmediateSelectionOption(sourceIndex: number) {
  if (sourceIndex < 0) return;
  const chart = (chartRef.value as any)?.chart;
  if (!chart?.setOption) return;
  const selectedOption = applyRuntimeChartSelectionAtIndex(
    currentNavigatedBaseOption(),
    sourceIndex,
    tokens.value.state?.accent || '#0d9488',
  ) as Record<string, any>;
  if (!Array.isArray(selectedOption.series)) return;
  chart.setOption(
    { series: selectedOption.series },
    { notMerge: false, lazyUpdate: false, replaceMerge: ['series'], silent: true },
  );
  chart.getZr?.()?.refreshImmediately?.(true);
}

function paintImmediateSelectionClear() {
  clearImmediateSelectionFeedback();
  const chart = (chartRef.value as any)?.chart;
  if (!chart?.setOption) return;
  const baseOption = currentNavigatedBaseOption() as Record<string, any>;
  if (!Array.isArray(baseOption.series)) return;
  chart.setOption(
    { series: baseOption.series },
    { notMerge: false, lazyUpdate: false, replaceMerge: ['series'], silent: true },
  );
  chart.getZr?.()?.refreshImmediately?.(true);
}

function clearNativeChartClickFallback() {
  if (nativeChartClickFallbackTimer) window.clearTimeout(nativeChartClickFallbackTimer);
  nativeChartClickFallbackTimer = 0;
  pendingNativeChartClickFallback = null;
}

function nativeFallbackParams(
  sourceIndex: number,
  hit: InteractiveChartPointerHit,
  pointer: { offsetX: number; offsetY: number },
): Record<string, unknown> {
  const categories = runtimeCategories();
  return {
    componentType: 'series',
    seriesIndex: hit.seriesIndex,
    dataIndex: sourceIndex,
    name: categories[sourceIndex] ?? String(sourceIndex),
    event: {
      offsetX: pointer.offsetX,
      offsetY: pointer.offsetY,
    },
  };
}

function queueNativeChartClickFallback(
  sourceIndex: number,
  hit: InteractiveChartPointerHit,
  pointer: { offsetX: number; offsetY: number },
  sequence: number,
) {
  if (sourceIndex < 0) return;
  pendingNativeChartClickFallback = {
    sourceIndex,
    params: nativeFallbackParams(sourceIndex, hit, pointer),
    row: props.result.rows[sourceIndex] || null,
    sequence,
  };
}

function nativeChartClickFallbackFromEvent(event: MouseEvent | PointerEvent, sequence: number) {
  const target = event.target as HTMLElement | null;
  if (!target?.closest?.('.runtime-chart-echarts')) return null;
  const pointer = chartPointerOffsetsFromNativeEvent(event);
  if (!pointer) return null;
  const option = chartOption.value as Record<string, any>;
  const hit = interactiveChartPointerHit(pointer);
  if (!hit) return null;
  const sourceIndex = hit.dataIndex !== null
    ? resolvePresentationSourceIndex(chartPresentation.value.sourceIndexMap, hit.dataIndex)
    : sourceIndexForPointerOffsets(pointer, hit.seriesIndex ?? firstInteractiveSeriesIndex(option));
  if (sourceIndex < 0) return null;
  return {
    sourceIndex,
    params: nativeFallbackParams(sourceIndex, hit, pointer),
    row: props.result.rows[sourceIndex] || null,
    sequence,
  };
}

function handleChartNativePointerDown(event: PointerEvent) {
  const target = event.target as HTMLElement | null;
  if (!target?.closest?.('.runtime-chart-echarts')) return;
  const sequence = ++nativeChartClickSequence;
  const pointer = chartPointerOffsetsFromNativeEvent(event);
  if (!pointer) return;
  const option = chartOption.value as Record<string, any>;
  const hit = interactiveChartPointerHit(pointer);
  if (!hit) return;
  const sourceIndex = hit.dataIndex !== null
    ? resolvePresentationSourceIndex(chartPresentation.value.sourceIndexMap, hit.dataIndex)
    : sourceIndexForPointerOffsets(pointer, hit.seriesIndex ?? firstInteractiveSeriesIndex(option));
  if (sourceIndex < 0) return;
  queueNativeChartClickFallback(sourceIndex, hit, pointer, sequence);
  const currentIndex = props.selection
    ? runtimeChartSelectionDataIndex(props.result, props.selection)
    : -1;
  if (currentIndex === sourceIndex) {
    paintImmediateSelectionClear();
    return;
  }
  paintImmediateSelectionOption(sourceIndex);
  showImmediateSelectionFeedback(sourceIndex, pointer.offsetX, pointer.offsetY);
}

function handleChartNativeClick(event: MouseEvent) {
  const target = event.target as HTMLElement | null;
  if (!target?.closest?.('.runtime-chart-echarts')) return;
  const pending = pendingNativeChartClickFallback
    || nativeChartClickFallbackFromEvent(event, ++nativeChartClickSequence);
  if (!pending) return;
  pendingNativeChartClickFallback = pending;
  const currentIndex = props.selection
    ? runtimeChartSelectionDataIndex(props.result, props.selection)
    : -1;
  if (currentIndex === pending.sourceIndex) {
    paintImmediateSelectionClear();
  } else {
    paintImmediateSelectionOption(pending.sourceIndex);
  }
  if (nativeChartClickFallbackTimer) window.clearTimeout(nativeChartClickFallbackTimer);
  nativeChartClickFallbackTimer = window.setTimeout(() => {
    if (pendingNativeChartClickFallback !== pending) return;
    pendingNativeChartClickFallback = null;
    nativeChartClickFallbackTimer = 0;
    const focusedWindow = focusCategoryNavigatorWindow({
      option: chartOption.value,
      previous: categoryWindowState.value,
      focusValue: pending.sourceIndex,
    });
    if (focusedWindow) categoryWindowState.value = focusedWindow;
    lastNativeChartClickFallback = {
      sourceIndex: pending.sourceIndex,
      at: performance.now(),
      sequence: pending.sequence,
    };
    emit('chart-click', pending);
  }, 80);
}

function handleChartClick(params: unknown) {
  const sourceIndex = sourceIndexForParams(params as any);
  if (
    lastNativeChartClickFallback
    && lastNativeChartClickFallback.sourceIndex === sourceIndex
    && lastNativeChartClickFallback.sequence === nativeChartClickSequence
    && performance.now() - lastNativeChartClickFallback.at < 500
  ) {
    clearNativeChartClickFallback();
    return;
  }
  clearNativeChartClickFallback();
  const focusedWindow = focusCategoryNavigatorWindow({
    option: chartOption.value,
    previous: categoryWindowState.value,
    focusValue: sourceIndex,
  });
  if (focusedWindow) categoryWindowState.value = focusedWindow;
  paintImmediateSelection(sourceIndex, params as any);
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
  display: -webkit-box;
  height: auto;
  min-height: var(--runtime-title-min-height);
  max-height: var(--runtime-title-max-height);
  padding: var(--runtime-title-padding);
  overflow: hidden;
  color: var(--runtime-text-primary);
  font-family: var(--runtime-chart-font-family);
  font-size: var(--runtime-title-font-size);
  font-weight: var(--runtime-title-font-weight);
  line-height: var(--runtime-title-line-height);
  overflow-wrap: anywhere;
  text-shadow: none;
  white-space: normal;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: var(--runtime-title-line-clamp);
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

.runtime-chart-immediate-selection {
  position: absolute;
  z-index: 3;
  box-sizing: border-box;
  width: 18px;
  height: 18px;
  margin: -9px 0 0 -9px;
  pointer-events: none;
  border: 3px solid var(--runtime-text-primary);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.18);
  box-shadow:
    0 0 0 3px rgba(255, 255, 255, 0.82),
    0 0 12px rgba(13, 148, 136, 0.38);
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
