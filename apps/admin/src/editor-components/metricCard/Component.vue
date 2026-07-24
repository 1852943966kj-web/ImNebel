<template>
  <div ref="rootRef" class="metric-card-adapter" :class="{ 'metric-card-adapter--filtered': showFilteredOutline }">
    <RuntimeChartRenderer
      :spec="metricChartSpec"
      :result="runtimeMetricResult"
      :theme="themeRuntime"
      :container="metricContainerContext"
      :render-state="renderState"
      :metric="metricRuntimePayload"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { buildChartDataResult, migrateLegacyChartConfigToSpec } from '@sanqingqi/schemas';
import type { ChartDataResult, ChartDataSource, ChartSpec } from '@sanqingqi/schemas';
import { useDashboardEditorStore } from '@/stores/dashboardEditor';
import { useDatasetEngine } from '@/stores/datasetEngine';
import type { EditorComponent } from '@/types/dashboard-center';
import RuntimeChartRenderer from '@shared/components/RuntimeChartRenderer.vue';
import { resolveDashboardComponentRenderState } from '@shared/dashboardVisualState';
import { resolveMetricDisplayParts } from '@shared/dashboardValueFormat';
import type { DashboardThemeRuntime } from '@shared/dashboardThemes';
import { createRenderMetrics } from '@shared/renderMetrics';
import {
  metricDisplayNumber,
  normalizeMetricCardConfig,
  resolveMetricRowValue,
  resolveMetricConditionalStyle,
  solveMetricCardLayout,
  solveMetricTypography,
} from '@shared/metricCard';

const props = defineProps<{ element: EditorComponent; renderScale?: number; themeRuntime: DashboardThemeRuntime }>();
const store = useDashboardEditorStore();
const engine = useDatasetEngine();

const rootRef = ref<HTMLElement | null>(null);
const logicalSize = ref({ width: 320, height: 180 });
const metricRow = ref<Record<string, unknown> | null>(null);
const metricResult = ref<ChartDataResult | null>(null);
const loading = ref(false);
const dataError = ref(false);
let resizeObserver: ResizeObserver | null = null;
let resizeFrame = 0;
let sizeTrackingActive = false;
let requestGeneration = 0;

const hasInteractionFilters = computed(() => store.getInteractionFiltersForChart(props.element.id).length > 0);
const showFilteredOutline = computed(() => store.editMode === 'edit' && hasInteractionFilters.value);
const metricConfig = computed(() => normalizeMetricCardConfig((props.element.viewConfig || {}) as any));
const metricItems = computed(() => metricConfig.value.metricItems);

function metricDataSource(viewConfig: Record<string, any>): ChartDataSource {
  const analysisTableId = String(viewConfig.analysisTableId || '').trim();
  if (analysisTableId) {
    return {
      kind: 'analysis',
      analysisTableId,
      inputNodeId: String(viewConfig.inputNodeId || viewConfig.chartInputNodeId || '').trim() || undefined,
      datasetId: String(viewConfig.datasetId || '').trim() || undefined,
    };
  }
  return {
    kind: 'dataset',
    datasetId: String(viewConfig.datasetId || '').trim(),
    tableName: String(viewConfig.sourceTableName || '').trim() || undefined,
  };
}

const metricChartSpec = computed<ChartSpec>(() => {
  const viewConfig = (props.element.viewConfig || {}) as Record<string, any>;
  const migrated = migrateLegacyChartConfigToSpec({
    chartId: props.element.id,
    viewConfig: { ...viewConfig, chartType: 'metricCard' },
    dataSource: metricDataSource(viewConfig),
  });
  const existing = viewConfig.chartSpec?.version === 2
    ? viewConfig.chartSpec as ChartSpec
    : migrated;
  return {
    ...existing,
    id: props.element.id,
    chartType: 'metricCard',
    dataSource: metricDataSource(viewConfig),
    encodings: {
      ...existing.encodings,
      metrics: existing.encodings.metrics?.length
        ? existing.encodings.metrics
        : migrated.encodings.metrics,
    },
  };
});

function finiteMetricOperand(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : undefined;
}

function runtimeMetricValue(
  row: Record<string, unknown> | null | undefined,
  item: Record<string, any>,
  seriesFallback?: unknown,
): unknown {
  const directValue = resolveMetricRowValue(row, item);
  if (directValue !== undefined) return directValue;
  const ratioLike = item.metricKind === 'ratio' || String(item.aggregation || '').toUpperCase() === 'RATIO';
  if (ratioLike && row) {
    const numeratorField = String(item.numeratorField || '').trim();
    const denominatorField = String(item.denominatorField || '').trim();
    const numerator = numeratorField ? finiteMetricOperand(row[numeratorField]) : undefined;
    const denominator = denominatorField ? finiteMetricOperand(row[denominatorField]) : undefined;
    if (numerator !== undefined && denominator !== undefined && denominator !== 0) {
      const configuredMultiplier = Number(item.ratioMultiplier);
      const multiplier = Number.isFinite(configuredMultiplier) ? configuredMultiplier : 100;
      return numerator / denominator * multiplier;
    }
  }
  return seriesFallback !== undefined && seriesFallback !== null && seriesFallback !== ''
    ? seriesFallback
    : undefined;
}

function normalizeMetricResult(input: any): ChartDataResult {
  const rows = Array.isArray(input?.rows) ? input.rows : [];
  const series = Array.isArray(input?.series) ? input.series : [];
  let normalizedRows = rows;
  if (normalizedRows.length === 0 && series.length > 0) {
    const compatibilityRow: Record<string, unknown> = {};
    metricItems.value.forEach((item, index) => {
      const namedSeries = series.find((entry: any) => entry?.name === item.field);
      const value = namedSeries?.data?.[0] ?? series[index]?.data?.[0];
      if (value !== undefined && value !== null && value !== '') compatibilityRow[item.field] = value;
    });
    if (Object.keys(compatibilityRow).length > 0) normalizedRows = [compatibilityRow];
  }
  const normalized = buildChartDataResult(metricChartSpec.value, normalizedRows, {
    sourceFingerprint: input?.sourceFingerprint,
  });
  if (!['query-error', 'stale-data'].includes(String(input?.state || ''))) return normalized;
  return {
    ...normalized,
    state: input.state,
    diagnostics: Array.isArray(input.diagnostics) ? input.diagnostics : normalized.diagnostics,
  };
}

const previewValue = computed<Record<string, unknown> | null>(() => {
  const previewData = (props.element as any).previewData;
  if (!previewData || typeof previewData !== 'object') return null;
  const result: ChartDataResult = normalizeMetricResult(previewData);
  const row = result.rows[0] && typeof result.rows[0] === 'object' ? result.rows[0] : null;
  const series = result.series;
  if (!row && !Array.isArray(series)) return null;
  const mergedRow: Record<string, unknown> = row ? { ...row } : {};
  metricItems.value.forEach((item, index) => {
    const namedSeries = series.find((entry) => entry.name === item.field);
    const value = runtimeMetricValue(row, item as any, namedSeries?.data?.[0] ?? series[index]?.data?.[0]);
    if (value !== undefined) mergedRow[item.field] = value;
  });
  return mergedRow;
});

const themeRuntime = computed(() => props.themeRuntime);
const renderTokens = computed(() => themeRuntime.value.tokens);

const renderMetrics = computed(() =>
  createRenderMetrics(logicalSize.value, 1, window.devicePixelRatio || 1),
);

const metricLayout = computed(() =>
  solveMetricCardLayout({
    layout: metricConfig.value.requestedLayout,
    itemCount: metricItems.value.length,
    metrics: renderMetrics.value,
    spacing: renderTokens.value.metric.itemGap,
    legacyMode: metricConfig.value.legacyMode,
  }),
);

const renderItems = computed(() => {
  const vc = (props.element.viewConfig || {}) as Record<string, any>;
  return metricItems.value.map((item) => {
    const rawValue = runtimeMetricValue(metricRow.value, item as any);
    const displayNumber = metricDisplayNumber(rawValue, item);
    const conditional = resolveMetricConditionalStyle(displayNumber, item.conditionalRules || []);
    const displayParts = resolveMetricDisplayParts(rawValue, vc, item as any);
    return {
      id: item.id,
      label: item.displayName || item.field || vc.title || '指标',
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

const metricTypography = computed(() =>
  solveMetricTypography({
    metrics: renderMetrics.value,
    itemRects: metricLayout.value.itemRects,
    items: renderItems.value.map((item) => ({
      label: item.label,
      fullText: item.displayParts.fullText,
      unit: item.displayParts.unit,
      status: item.statusText,
    })),
    unitRatio: renderTokens.value.metric.unitRatio,
    measureText: ({ text, size }) => String(text || '').length * size * 0.56,
  }),
);

const renderState = computed(() =>
  resolveDashboardComponentRenderState({
    configured: Boolean(
      metricItems.value.length > 0 &&
        (props.element.viewConfig?.datasetId || (props.element.viewConfig as any)?.analysisTableId || previewValue.value),
    ),
    pending: loading.value || Boolean((props.element as any).previewPending),
    refreshing: showFilteredOutline.value,
    rows: metricRow.value ? [metricRow.value] : [],
    hasLastSuccess: Boolean(metricRow.value),
    runtimeState: metricResult.value?.state,
    error: dataError.value
      ? { kind: 'query', code: 'METRIC_QUERY_FAILED', message: '指标数据加载失败', retryable: true }
      : null,
  }),
);

const runtimeMetricResult = computed(() =>
  metricResult.value || buildChartDataResult(metricChartSpec.value, metricRow.value ? [metricRow.value] : []),
);

const metricContainerContext = computed(() => ({
  ...logicalSize.value,
  role: 'metric',
  density: 'normal',
} as const));

const metricRuntimePayload = computed(() => ({
  items: renderItems.value,
  metrics: renderMetrics.value,
  layout: metricLayout.value,
  typography: metricTypography.value,
}));

function refreshSize() {
  const element = rootRef.value;
  if (!element) return;
  const width = element.clientWidth || element.offsetWidth;
  const height = element.clientHeight || element.offsetHeight;
  if (width <= 0 || height <= 0) return;
  logicalSize.value = { width, height };
}

function scheduleSizeRefresh() {
  if (!sizeTrackingActive) return;
  if (resizeFrame) return;
  resizeFrame = requestAnimationFrame(() => {
    resizeFrame = 0;
    refreshSize();
  });
}

function useInitialPreviewData() {
  if (previewValue.value === null) return false;
  requestGeneration++;
  metricResult.value = normalizeMetricResult((props.element as any).previewData);
  metricRow.value = previewValue.value;
  loading.value = false;
  dataError.value = metricResult.value.state === 'invalid-config' || metricResult.value.state === 'query-error';
  return true;
}

async function fetchMetric() {
  if ((props.element as any).previewOnly === true) {
    useInitialPreviewData();
    return;
  }
  const generation = ++requestGeneration;
  const vc = props.element.viewConfig;
  if (store.editMode === 'preview' && useInitialPreviewData()) return;
  if (!vc) return;
  const analysisTableId = String((vc as any)?.analysisTableId || '').trim();
  const sourceId = String(vc?.datasetId || analysisTableId || '').trim();
  if (!sourceId) return;
  const items = normalizeMetricCardConfig(vc as any).metricItems;
  if (items.length === 0) return;
  loading.value = true;
  dataError.value = false;
  try {
    const activeFilters = store.getRuntimeFiltersForChart(props.element.id);
    const result = await engine.query(sourceId, {
      analysisTableId,
      tableName: (vc as any).sourceTableName || undefined,
      dimensions: [],
      measures: items.map((item) => ({
        ...item,
        aggregation: item.aggregation || vc.aggregation || 'SUM',
        alias: item.field,
      } as any)),
      filters: activeFilters.length > 0 ? activeFilters.map((f: any) => ({ ...f, operator: f.operator || 'eq' })) : undefined,
      limit: 1,
      inputNodeId: (vc as any).inputNodeId || (vc as any).chartInputNodeId || undefined,
      chartInputNodeId: (vc as any).chartInputNodeId || (vc as any).inputNodeId || undefined,
    });
    if (generation !== requestGeneration) return;
    metricResult.value = normalizeMetricResult(result);
    metricRow.value = metricResult.value.rows[0] || null;
    dataError.value = metricResult.value.state === 'invalid-config';
  } catch (error) {
    if (generation !== requestGeneration) return;
    const message = error instanceof Error ? error.message : '指标数据加载失败';
    dataError.value = true;
    metricRow.value = null;
    metricResult.value = {
      chartId: metricChartSpec.value.id,
      state: 'query-error',
      rows: [],
      categories: [],
      series: [],
      diagnostics: [{ chartId: metricChartSpec.value.id, code: 'QUERY_ERROR', message }],
      sourceFingerprint: '',
    };
  } finally {
    if (generation === requestGeneration) loading.value = false;
  }
}

const queryFingerprint = computed(() => {
  const v = props.element.viewConfig;
  if (!v) return '';
  return JSON.stringify({
    d: v.datasetId,
    y: v.yFields,
    items: (v as any).metricItems || [],
    layout: (v as any).metricCardLayout || 'hero-support',
    bm: (v as any).barMeasures || [],
    lm: (v as any).lineMeasures || [],
    a: v.aggregation,
    t: (v as any).sourceTableName,
    at: (v as any).analysisTableId,
    in: (v as any).inputNodeId || '',
    cin: (v as any).chartInputNodeId || '',
    unit: v.valueUnit,
    suffix: v.valueSuffix,
    dp: v.decimalPlaces,
  });
});

const filterFingerprint = computed(() => {
  const af = store.getRuntimeFiltersForChart(props.element.id);
  return JSON.stringify(af.map((f) => ({ field: f.field, value: f.value })));
});

watch(queryFingerprint, () => { fetchMetric(); });
watch(filterFingerprint, () => {
  if (store.editMode === 'edit' && store.dashboardId) return;
  fetchMetric();
});
watch(previewValue, () => {
  useInitialPreviewData();
});
watch(() => (props.element as any).previewPending, (pending) => {
  if (!pending && previewValue.value === null) fetchMetric();
});
watch(() => props.renderScale, scheduleSizeRefresh);

onMounted(() => {
  sizeTrackingActive = true;
  if (rootRef.value && typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(scheduleSizeRefresh);
    resizeObserver.observe(rootRef.value);
  }
  scheduleSizeRefresh();
  if (!(props.element as any).previewPending && !useInitialPreviewData()) fetchMetric();
});

onUnmounted(() => {
  sizeTrackingActive = false;
  resizeObserver?.disconnect();
  resizeObserver = null;
  if (resizeFrame) cancelAnimationFrame(resizeFrame);
  resizeFrame = 0;
});
</script>

<style scoped>
.metric-card-adapter {
  width: 100%;
  height: 100%;
  min-height: 0;
  color: inherit;
  background: transparent;
}

.metric-card-adapter--filtered {
  outline: 2px solid var(--dashboard-state-selected-surface, rgba(29, 118, 82, 0.28));
  outline-offset: -2px;
}
</style>
