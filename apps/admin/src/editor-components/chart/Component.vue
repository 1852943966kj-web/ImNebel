<template>
  <div
    :class="['chart-component', { 'chart-component-linked': showLinkedOutline, 'chart-component-filtered': showFilteredOutline }]"
    :style="chartTokenStyle"
  >
    <div class="chart-body" ref="chartContainer">
      <div v-if="drillBreadcrumbs.length > 1" class="drill-breadcrumb">
        <button
          v-for="item in drillBreadcrumbs"
          :key="item.pathLength"
          type="button"
          class="drill-breadcrumb-item"
          @click.stop="store.setDrillPathLength(element.id, item.pathLength)"
        >
          {{ item.label }}
        </button>
      </div>
      <RuntimeChartRenderer
        :spec="chartSpec"
        :result="runtimeChartResult"
        :theme="themeRuntime"
        :container="componentContainerContext"
        :render-state="chartRenderState"
        :selection="selectedCondition"
        :format-value="runtimeFormatValue"
        :table-rows="rawChartData"
        :table-columns="tableColumns"
        :table-pagination="{ pageSize: 50, size: 'small' }"
        :table-scroll="{ x: 'max-content', y: 240 }"
        :presentation="runtimePresentation"
        :render-key="renderKey"
        @chart-click="handleRuntimeChartClick"
        @retry="fetchData"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted, nextTick } from 'vue';
import dayjs from 'dayjs';
import {
  buildChartDataResult,
  buildChartQueryPlan,
  migrateLegacyChartConfigToSpec,
  stableFingerprint,
} from '@sanqingqi/schemas';
import type { ChartDataResult, ChartDataSource, ChartSpec, ChartVisualSpec, QueryPlan } from '@sanqingqi/schemas';
import { useDashboardEditorStore } from '@/stores/dashboardEditor';
import { useDatasetEngine } from '@/stores/datasetEngine';
import type { EditorComponent } from '@/types/dashboard-center';
import type { DatasetQueryMeasure } from '@/types/data-center';
import RuntimeChartRenderer from '@shared/components/RuntimeChartRenderer.vue';
import { chartMeasuresForQuery } from '@shared/chartConfig';
import { resolveChartLabelVisibility } from '@shared/chartRuntimeOption';
import { activeDrillLevel, defaultClickField, drillBreadcrumbItems } from '@shared/dashboardInteractions';
import { formatDashboardValue } from '@shared/dashboardValueFormat';
import { resolveDashboardComponentRenderState } from '@shared/dashboardVisualState';
import type { DashboardThemeRuntime } from '@shared/dashboardThemes';

const DASHBOARD_CHART_FONT_WEIGHT = 650;

const props = withDefaults(defineProps<{
  element: EditorComponent;
  renderScale?: number;
  presentationMode?: 'editor' | 'dashboard';
  themeRuntime: DashboardThemeRuntime;
}>(), {
  renderScale: 1,
  presentationMode: 'editor',
});
const store = useDashboardEditorStore();
const engine = useDatasetEngine();
const renderKey = ref(0);
const rawChartData = ref<any[]>([]);
const chartResult = ref<ChartDataResult | null>(null);
const dataLoading = ref(false);
const dataError = ref(false);
const dataErrorMessage = ref('');
const chartContainer = ref<HTMLElement | null>(null);
const chartSize = ref({ width: 360, height: 240 });
let chartResizeObserver: ResizeObserver | null = null;
const previewRows = computed(() => {
  const rows = (props.element as any).previewData?.rows;
  return Array.isArray(rows) ? rows : null;
});
const drillState = computed(() => store.drillStates[props.element.id]);
const activeDrillField = computed(() => activeDrillLevel(props.element as any, drillState.value)?.field || '');
const drillBreadcrumbs = computed(() => drillBreadcrumbItems(props.element as any, drillState.value));
const selectedCondition = computed(() => store.chartSelections[props.element.id]);
const shouldShowInteractionOutline = computed(() => store.editMode === 'edit' || props.presentationMode === 'dashboard');
const showLinkedOutline = computed(() => shouldShowInteractionOutline.value && Boolean(selectedCondition.value));
const activeInteractionFilters = computed(() => store.getInteractionFiltersForChart(props.element.id));
const hasInteractionFilters = computed(() => activeInteractionFilters.value.length > 0);
const showFilteredOutline = computed(() => shouldShowInteractionOutline.value && hasInteractionFilters.value);
const themeRuntime = computed(() => props.themeRuntime);
const renderTokens = computed(() => themeRuntime.value.tokens);
const chartTokenStyle = computed(() => ({
  background: renderTokens.value.surface.plot,
  color: renderTokens.value.text.primary,
  '--chart-surface-plot': renderTokens.value.surface.plot,
  '--chart-surface-tint': renderTokens.value.surface.tint,
  '--chart-text-primary': renderTokens.value.text.primary,
  '--chart-text-secondary': renderTokens.value.text.secondary,
  '--chart-border-divider': renderTokens.value.border.divider,
  '--chart-state-selected-surface': renderTokens.value.state.selectedSurface,
  '--chart-state-invalid-surface': renderTokens.value.state.invalidSurface,
  '--chart-focus-ring': renderTokens.value.focus.ring,
  '--chart-table-header-surface': renderTokens.value.table.headerBackground,
  '--chart-table-row-surface': renderTokens.value.table.rowBackground,
  '--chart-table-zebra-surface': renderTokens.value.table.zebraBackground,
  '--chart-table-border': renderTokens.value.table.border,
  '--chart-table-text': renderTokens.value.text.primary,
  '--chart-table-pagination-surface': renderTokens.value.table.zebraBackground,
}));
const chartRenderState = computed(() =>
  resolveDashboardComponentRenderState({
    configured: hasData.value,
    pending: dataLoading.value || Boolean((props.element as any).previewPending),
    refreshing: dataLoading.value || showFilteredOutline.value,
    rows: rawChartData.value,
    hasLastSuccess: rawChartData.value.length > 0,
    runtimeState: chartResult.value?.state,
    error: dataError.value
      ? { kind: 'query', code: 'CHART_QUERY_FAILED', message: dataErrorMessage.value || '图表数据加载失败', retryable: true }
      : null,
  }),
);
const effectiveXFields = computed(() => {
  if (activeDrillField.value) return [activeDrillField.value];
  const raw = props.element.viewConfig?.xField || [];
  return Array.isArray(raw) ? raw : [raw].filter(Boolean);
});

function chartDataSource(viewConfig: Record<string, any>): ChartDataSource {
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

function isChartThemeRole(value: unknown): value is NonNullable<ChartSpec['visual']>['themeRole'] {
  return value === 'hero' || value === 'panel' || value === 'compact' || value === 'table' || value === 'metric';
}

function hasOwn(source: Record<string, any>, key: string) {
  return Object.prototype.hasOwnProperty.call(source, key);
}

function mergeChartVisual(...layers: Array<Partial<ChartVisualSpec> | undefined>): ChartVisualSpec {
  const merged: ChartVisualSpec = {};
  for (const layer of layers) {
    if (!layer || typeof layer !== 'object') continue;
    Object.assign(merged, layer);
    if (layer.label) merged.label = { ...(merged.label || {}), ...layer.label };
    if (layer.axis) merged.axis = { ...(merged.axis || {}), ...layer.axis };
    if (layer.bar) merged.bar = { ...(merged.bar || {}), ...layer.bar };
    if (layer.line) merged.line = { ...(merged.line || {}), ...layer.line };
    if (layer.legend) merged.legend = { ...(merged.legend || {}), ...layer.legend };
    if (layer.table) merged.table = { ...(merged.table || {}), ...layer.table };
    if (layer.metric) merged.metric = { ...(merged.metric || {}), ...layer.metric };
  }
  return merged;
}

function visualOverridesFromCurrentViewConfig(viewConfig: Record<string, any>): Partial<ChartVisualSpec> {
  const visual: Partial<ChartVisualSpec> = {};
  const customStyle = viewConfig.customStyle && typeof viewConfig.customStyle === 'object'
    ? viewConfig.customStyle as Record<string, any>
    : {};
  if (hasOwn(viewConfig, 'showLabel')) {
    const visible = resolveChartLabelVisibility(viewConfig.showLabel);
    visual.showLabel = visible;
    visual.label = { ...(visual.label || {}), visible };
  }
  if (hasOwn(viewConfig, 'labelPosition')) {
    const position = String(viewConfig.labelPosition || '').trim();
    if (position) {
      visual.labelPosition = position;
      visual.label = { ...(visual.label || {}), position };
    }
  }
  if (hasOwn(viewConfig, 'showGridLines')) {
    const showGrid = viewConfig.showGridLines !== false;
    visual.showGridLines = showGrid;
    visual.axis = { ...(visual.axis || {}), showGrid };
  }
  if (hasOwn(viewConfig, 'showXAxisLabels')) {
    visual.axis = {
      ...(visual.axis || {}),
      xLabelsVisible: viewConfig.showXAxisLabels !== false,
    };
  }
  if (hasOwn(viewConfig, 'softenAxisLines')) {
    const softenAxis = viewConfig.softenAxisLines !== false;
    visual.softenAxisLines = softenAxis;
    visual.axis = { ...(visual.axis || {}), softenAxis };
  }
  if (hasOwn(viewConfig, 'roundedBars')) visual.roundedBars = viewConfig.roundedBars !== false;
  const barRadiusText = String(viewConfig.barRadius ?? customStyle.barRadius ?? '').trim();
  const barRadius = Number(barRadiusText);
  if (barRadiusText && Number.isFinite(barRadius)) {
    visual.bar = { ...(visual.bar || {}), radius: Math.max(0, barRadius) };
  }
  const barGapText = String(viewConfig.barGap ?? customStyle.barGap ?? '').trim();
  const barGap = Number(barGapText.replace('%', ''));
  if (barGapText && Number.isFinite(barGap)) {
    visual.bar = { ...(visual.bar || {}), gapPercent: Math.max(0, Math.min(100, barGap)) };
  }
  const barCategoryGapText = String(
    viewConfig.barCategoryGap ?? customStyle.barCategoryGap ?? '',
  ).trim();
  const barCategoryGap = Number(barCategoryGapText.replace('%', ''));
  if (barCategoryGapText && Number.isFinite(barCategoryGap)) {
    visual.bar = {
      ...(visual.bar || {}),
      categoryGapPercent: Math.max(0, Math.min(80, barCategoryGap)),
    };
  }
  const barWidthMode = String(viewConfig.barWidthMode ?? customStyle.barWidthMode ?? '').trim();
  const barMaxWidth = Number(viewConfig.barMaxWidth ?? customStyle.barMaxWidth);
  if (barWidthMode === 'auto') {
    visual.bar = { ...(visual.bar || {}), maxWidth: 'auto' };
  } else if (Number.isFinite(barMaxWidth)) {
    visual.bar = { ...(visual.bar || {}), maxWidth: Math.max(8, Math.min(96, barMaxWidth)) };
  }
  const barFillMode = String(viewConfig.barFillMode ?? customStyle.barFillMode ?? '').trim();
  if (barFillMode === 'solid' || barFillMode === 'gradient' || barFillMode === 'glass') {
    visual.bar = { ...(visual.bar || {}), fillMode: barFillMode };
  }
  if (hasOwn(viewConfig, 'lineSmooth')) {
    const smooth = viewConfig.lineSmooth !== false;
    visual.lineSmooth = smooth;
    visual.line = { ...(visual.line || {}), smooth };
  }
  if (hasOwn(viewConfig, 'gaugeDisplayMode')) visual.gaugeDisplayMode = String(viewConfig.gaugeDisplayMode || '');
  if (hasOwn(viewConfig, 'gaugePercentLabel')) visual.gaugePercentLabel = String(viewConfig.gaugePercentLabel || '');
  return visual;
}

const dashboardOverridesThemeRole = computed(() => {
  const dashboardOverrides = (props.element.viewConfig as any)?.dashboardOverrides || {};
  const dashboardVisualOverrides = (props.element as any).dashboardVisualOverrides || (props.element.viewConfig as any)?.dashboardVisualOverrides || {};
  if (isChartThemeRole(dashboardOverrides.themeRole)) return dashboardOverrides.themeRole;
  if (isChartThemeRole(dashboardVisualOverrides.themeRole)) return dashboardVisualOverrides.themeRole;
  return undefined;
});

function resolveRuntimeChartTitle(
  viewConfig: Record<string, any>,
  existing: ChartSpec,
  migrated: ChartSpec,
): string | undefined {
  const dashboardOverrides = viewConfig.dashboardOverrides && typeof viewConfig.dashboardOverrides === 'object'
    ? viewConfig.dashboardOverrides as Record<string, any>
    : {};
  const title = String(
    dashboardOverrides.titleOverride ||
    viewConfig.title ||
    props.element.label ||
    (props.element as any).title ||
    existing.title ||
    migrated.title ||
    '',
  ).trim();
  return title || undefined;
}

const isAnalysisChartSource = computed(() => {
  const viewConfig = (props.element.viewConfig || {}) as Record<string, any>;
  return viewConfig.sourceRef?.kind === 'analysisChart' || Boolean(viewConfig.analysisTableId);
});

const chartSpec = computed<ChartSpec>(() => {
  const viewConfig = (props.element.viewConfig || {}) as Record<string, any>;
  const migrated = migrateLegacyChartConfigToSpec({
    chartId: props.element.id,
    viewConfig,
    dataSource: chartDataSource(viewConfig),
  });
  const existing = viewConfig.chartSpecSnapshot?.version === 2
    ? viewConfig.chartSpecSnapshot as ChartSpec
    : viewConfig.chartSpec?.version === 2
      ? viewConfig.chartSpec as ChartSpec
      : migrated;
  const dimensions = effectiveXFields.value.map((field) => {
    const existingDimension = existing.dimensions.find((dimension) => (
      dimension.field === field || dimension.id === field
    ));
    return {
      id: existingDimension?.id || field,
      field,
      displayName: existingDimension?.displayName,
    };
  });
  const visualOverrides = (viewConfig.dashboardOverrides && typeof viewConfig.dashboardOverrides === 'object')
    ? (viewConfig.dashboardOverrides as Record<string, any>).visual
    : undefined;
  const currentViewConfigVisual = visualOverridesFromCurrentViewConfig(viewConfig);
  return {
    ...existing,
    id: props.element.id,
    title: resolveRuntimeChartTitle(viewConfig, existing, migrated),
    dataSource: chartDataSource(viewConfig),
    dimensions,
    encodings: { ...existing.encodings, x: dimensions.map((item) => item.id) },
    visual: {
      ...mergeChartVisual(
        migrated.visual,
        existing.visual,
        currentViewConfigVisual,
        visualOverrides && typeof visualOverrides === 'object' ? visualOverrides as Partial<ChartVisualSpec> : undefined,
        { themeRole: dashboardOverridesThemeRole.value || existing.visual?.themeRole || migrated.visual?.themeRole },
      ),
      themeRole: dashboardOverridesThemeRole.value || existing.visual?.themeRole || migrated.visual?.themeRole,
    },
    interaction: { ...existing.interaction, ...migrated.interaction },
  };
});

// yFieldConfigs: normalized array of {field, aggregation}
const yFieldConfigs = computed(() => {
  return chartMeasuresForQuery((props.element.viewConfig || {}) as any);
});

// effectiveYFields: field name strings (backward compat)
const effectiveYFields = computed(() =>
  yFieldConfigs.value.map((f: any) => f.field)
);

function cloneQueryPlan(plan: QueryPlan): QueryPlan {
  return typeof structuredClone === 'function'
    ? structuredClone(plan)
    : JSON.parse(JSON.stringify(plan)) as QueryPlan;
}

function snapshotQueryPlan(input: unknown): QueryPlan | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const plan = input as Partial<QueryPlan>;
  if (!Array.isArray(plan.dimensions) || !Array.isArray(plan.measures)) return null;
  if (!Array.isArray(plan.requiredFields) || typeof plan.fingerprint !== 'string') return null;
  return cloneQueryPlan(plan as QueryPlan);
}

function queryPlanFingerprint(plan: QueryPlan): string {
  return stableFingerprint({
    chartId: plan.chartId,
    inputNodeId: plan.inputNodeId,
    dimensions: plan.dimensions,
    measures: plan.measures,
    filters: plan.filters,
    sort: plan.sort,
    cacheFields: plan.cacheFields,
  });
}

function mergeRuntimeQueryPlan(snapshot: QueryPlan, runtime: QueryPlan, preserveSourceSort = false): QueryPlan {
  const merged: QueryPlan = {
    ...snapshot,
    filters: runtime.filters,
    ...(preserveSourceSort
      ? (snapshot.sort ? { sort: snapshot.sort } : {})
      : (runtime.sort ? { sort: runtime.sort } : {})),
    fingerprint: runtime.fingerprint,
  };
  if (preserveSourceSort && !snapshot.sort) delete (merged as Partial<QueryPlan>).sort;
  if (!preserveSourceSort && !runtime.sort) delete (merged as Partial<QueryPlan>).sort;
  return {
    ...merged,
    fingerprint: queryPlanFingerprint(merged),
  };
}

const runtimeFilters = computed(() => {
  const vc = props.element.viewConfig;
  const viewConfigFilters = Array.isArray((vc as any)?.filters) ? (vc as any).filters : [];
  const activeFilters = store.getRuntimeFiltersForChart(props.element.id);
  return [
    ...viewConfigFilters,
    ...((activeFilters && activeFilters.length > 0) ? activeFilters : []),
  ]
    .filter((filter: any) => filter && filter.field)
    .map((filter: any) => ({ ...filter, operator: filter.operator || 'eq' }));
});

const runtimeSort = computed(() => {
  if (isAnalysisChartSource.value) return undefined;
  const vc = props.element.viewConfig;
  return vc?.sortDirection && vc.sortField
    ? { field: vc.sortField, direction: vc.sortDirection }
    : undefined;
});

const runtimeQueryPlan = computed<QueryPlan>(() => {
  const vc = (props.element.viewConfig || {}) as Record<string, any>;
  const spec = chartSpec.value;
  const rebuilt = buildChartQueryPlan(spec, {
    filters: runtimeFilters.value,
    sort: runtimeSort.value,
  });
  const snapshot = snapshotQueryPlan(vc.queryPlanSnapshot) || snapshotQueryPlan(vc.queryPlan);
  return snapshot ? mergeRuntimeQueryPlan(snapshot, rebuilt, isAnalysisChartSource.value) : rebuilt;
});

const hasData = computed(() => {
  const vc = props.element.viewConfig;
  const spec = chartSpec.value;
  const hasDataSource = spec.dataSource.kind === 'analysis'
    ? Boolean(spec.dataSource.analysisTableId)
    : Boolean(spec.dataSource.datasetId);
  const xOk = spec.dimensions.length > 0;
  const tableFields = ((vc as any)?.tableFields || []) as string[];
  if (vc?.chartType === 'table') return !!(hasDataSource && tableFields.length > 0);
  if (vc?.chartType === 'metricCard' || vc?.chartType === 'gauge' || vc?.chartType === 'gaugeFull') {
    return !!(hasDataSource && spec.measures.length > 0);
  }
  return !!(hasDataSource && xOk && spec.measures.length > 0);
});

function getSeriesColor(fieldName: string, vc: any): any {
  const yfs = chartMeasuresForQuery(vc || {});
  const match = yfs.find((f: any) => f.field === fieldName);
  if (match && (match.color || match.colorOpacity !== undefined)) {
    const opacityRaw = Number(match.colorOpacity);
    const opacity = Number.isFinite(opacityRaw) ? Math.max(0, Math.min(1, opacityRaw > 1 ? opacityRaw / 100 : opacityRaw)) : undefined;
    return { color: match.color, opacity };
  }
  return undefined;
}

function getSeriesColorValue(fieldName: string, vc: any): string {
  const color = getSeriesColor(fieldName, vc);
  return color?.color || '#1677ff';
}

function getYFieldAgg(fieldName: string): string {
  // Prefer the aggregation from yFieldConfigs (supports per-field aggregation)
  const cfg = yFieldConfigs.value.find((f: any) => f.field === fieldName);
  if (cfg && cfg.aggregation) return cfg.aggregation;
  // Fallback: old aggMap or global aggregation
  const aggMap = (props.element.viewConfig as any)?.yAggregations as Record<string, string> | undefined;
  return aggMap?.[fieldName] || props.element.viewConfig?.aggregation || 'SUM';
}

let _lastTotalRows = 0;
let requestGeneration = 0;

function normalizeChartDataResult(spec: ChartSpec, input: any): ChartDataResult {
  const normalized = buildChartDataResult(
    spec,
    Array.isArray(input?.rows) ? input.rows : [],
    { sourceFingerprint: input?.sourceFingerprint },
  );
  if (!['query-error', 'stale-data'].includes(String(input?.state || ''))) return normalized;
  return {
    ...normalized,
    state: input.state,
    diagnostics: Array.isArray(input.diagnostics) ? input.diagnostics : normalized.diagnostics,
  };
}

function applyChartResult(result: ChartDataResult, total?: number) {
  chartResult.value = result;
  rawChartData.value = result.rows;
  _lastTotalRows = total ?? result.rows.length;
  dataError.value = result.state === 'invalid-config' || result.state === 'query-error';
  dataErrorMessage.value = result.diagnostics[0]?.message || '';
}

function useInitialPreviewData() {
  if (!previewRows.value) return false;
  requestGeneration++;
  const previewData = (props.element as any).previewData || { rows: previewRows.value };
  applyChartResult(
    normalizeChartDataResult(chartSpec.value, previewData),
    previewData.total ?? previewRows.value.length,
  );
  return true;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'string' && error) return error;
  return '图表数据加载失败';
}

async function fetchData() {
  if ((props.element as any).previewOnly === true) {
    useInitialPreviewData();
    return;
  }
  const generation = ++requestGeneration;
  const vc = props.element.viewConfig;
  if (!hasData.value) return;
  if (!vc) return;
  if (store.editMode === 'preview' && previewRows.value) {
    useInitialPreviewData();
    return;
  }
  const spec = chartSpec.value;
  const plan = runtimeQueryPlan.value;
  const configResult = buildChartDataResult(spec, [], { sourceFingerprint: plan.fingerprint });
  if (configResult.state === 'invalid-config') {
    applyChartResult(configResult);
    return;
  }
  dataLoading.value = true;
  dataError.value = false;
  dataErrorMessage.value = '';
  try {
    let result: any;
    if (spec.dataSource.kind === 'analysis') {
      const { post } = await import('@/utils/request');
      const resp = await post<any>('/api/admin/analysis-tables/' + spec.dataSource.analysisTableId + '/query', {
        queryPlan: runtimeQueryPlan.value,
        tableName: (vc as any).sourceTableName || undefined,
        fields: vc.chartType === 'table' ? ((vc as any).tableFields || []) : undefined,
        limit: 5000,
        dashboardId: store.dashboardId || undefined,
        chartId: props.element.id,
      });
      if (generation !== requestGeneration) return;
      if (resp?.error) throw new Error(resp.error);
      result = resp;
    } else {
      const tableName = spec.dataSource.tableName || undefined;
      await engine.loadDataset(spec.dataSource.datasetId, tableName);
      if (generation !== requestGeneration) return;
      const measures: DatasetQueryMeasure[] = plan.measures.map((measure) => measure.kind === 'ratio'
        ? {
            field: measure.id,
            aggregation: 'RATIO' as const,
            metricKind: 'ratio' as const,
            numeratorField: measure.numerator.field,
            denominatorField: measure.denominator.field,
            numeratorAggregation: measure.numerator.aggregation,
            denominatorAggregation: measure.denominator.aggregation,
            ratioMultiplier: measure.multiplier,
          }
        : {
            field: measure.field,
            aggregation: measure.aggregation,
          });
      result = await engine.query(spec.dataSource.datasetId, {
        tableName,
        dimensions: plan.dimensions.map((dimension) => dimension.field),
        measures: vc.chartType === 'table' ? [] : measures,
        filters: plan.filters.length > 0
          ? plan.filters.map((filter) => ({ ...filter, operator: filter.operator || 'eq' }))
          : undefined,
        orderBy: plan.sort
          ? [{ field: plan.sort.field, direction: plan.sort.direction === 'desc' ? 'desc' : 'asc' }]
          : undefined,
      });
      if (generation !== requestGeneration) return;
      if (plan.sort) {
        const sortRows = result.rows || [];
        const sortDir = plan.sort.direction === 'desc' ? -1 : 1;
        const sortField = plan.sort.field;
        sortRows.sort((a: any, b: any) => {
          const va = Number(a[sortField]) || 0;
          const vb = Number(b[sortField]) || 0;
          return (va - vb) * sortDir;
        });
        result = { ...result, rows: sortRows };
      }
    }
    if (generation !== requestGeneration) return;
    applyChartResult(normalizeChartDataResult(spec, result), result?.total);
  } catch (error) {
    if (generation !== requestGeneration) return;
    const message = errorMessage(error);
    dataError.value = true;
    dataErrorMessage.value = message;
    chartResult.value = {
      chartId: spec.id,
      state: 'query-error',
      rows: rawChartData.value,
      categories: chartResult.value?.categories || [],
      series: chartResult.value?.series || [],
      diagnostics: [{ chartId: spec.id, code: 'QUERY_ERROR', message }],
      sourceFingerprint: plan.fingerprint,
    };
  } finally {
    if (generation === requestGeneration) dataLoading.value = false;
  }
}

// ========== 响应式刷新链路 ==========
const queryFingerprint = computed(() => {
  const v = props.element.viewConfig;
  if (!v) return '';
  const aggMap = (v as any).yAggregations as Record<string, string> | undefined;
  return JSON.stringify({
    d: v.datasetId,
    t: (v as any).sourceTableName || '',
    x: v.xField || [],
    y: v.yFields || [],
    bm: (v as any).barMeasures || [],
    lm: (v as any).lineMeasures || [],
    bg: (v as any).barGap || '',
    bcg: (v as any).barCategoryGap || '',
    tf: (v as any).tableFields || [],
    a: aggMap || {},
    ct: v.chartType,
    at: (v as any).analysisTableId || null,
    in: (v as any).inputNodeId || '',
    cin: (v as any).chartInputNodeId || '',
    vf: (v as any).filters || [],
    sd: isAnalysisChartSource.value ? '' : v.sortDirection || '',
    sf: isAnalysisChartSource.value ? '' : v.sortField || '',
    label: v.showLabel || false,
    xLabels: (v as any).showXAxisLabels !== false,
    unit: v.valueUnit || '',
    suffix: v.valueSuffix || '',
    dp: v.decimalPlaces ?? '',
    smooth: v.lineSmooth !== false,
    max: (v as any).maxValue ?? '',
  });
});

const filterFingerprint = computed(() => {
  if (store.editMode === 'preview' && previewRows.value) {
    return JSON.stringify((props.element as any).previewData || {});
  }
  const interactionFilters = store.buildInteractionPayload().interactionFilters;
  const af = store.getRuntimeFiltersForChart(props.element.id);
  return JSON.stringify({ interactionFilters, filters: af.map((f) => ({ field: f.field, value: f.value })) });
});

let _debounceTimer: ReturnType<typeof setTimeout> | null = null;
let _lastQueryFp = '';
let _lastFilterFp = '';
let _isFirstLoad = true;

function refreshVisibleChartSize() {
  const container = chartContainer.value;
  if (!container) return;
  const width = container.clientWidth || container.offsetWidth;
  const height = container.clientHeight || container.offsetHeight;
  if (width <= 0 || height <= 0) return;
  chartSize.value = { width, height };
}

watch(queryFingerprint, (newFp) => {
  if (newFp === _lastQueryFp) return;
  _lastQueryFp = newFp;
  const isFirst = _isFirstLoad;
  if (_isFirstLoad) _isFirstLoad = false;
  if (hasData.value) {
    // Always fetch when config changes (including first meaningful change after mount)
    if (_debounceTimer) clearTimeout(_debounceTimer);
    _debounceTimer = setTimeout(fetchData, isFirst ? 100 : 300);
  }
});

// KEY FIX: filter change triggers data re-fetch (not just re-render)
watch(filterFingerprint, (newFp) => {
  if (newFp === _lastFilterFp) return;
  _lastFilterFp = newFp;
  if (hasData.value) {
    if (_debounceTimer) clearTimeout(_debounceTimer);
    _debounceTimer = setTimeout(() => { fetchData(); }, 300);
  }
});

onMounted(() => {
  if (hasData.value && !(props.element as any).previewPending && !useInitialPreviewData()) fetchData();
  if (chartContainer.value && typeof ResizeObserver !== 'undefined') {
    chartResizeObserver = new ResizeObserver(refreshVisibleChartSize);
    chartResizeObserver.observe(chartContainer.value);
  }
  refreshVisibleChartSize();
});

onUnmounted(() => {
  chartResizeObserver?.disconnect();
  chartResizeObserver = null;
});

watch(rawChartData, () => { renderKey.value++; });
watch(previewRows, () => {
  if (hasData.value && previewRows.value) useInitialPreviewData();
});
watch(() => (props.element as any).previewPending, (pending) => {
  if (!pending && !previewRows.value && hasData.value) fetchData();
});
watch(() => props.renderScale, async () => {
  await nextTick();
  requestAnimationFrame(refreshVisibleChartSize);
});


function formatValue(val: number, vc: any, fieldName?: string): string {
  if (val === null || val === undefined) return '';
  const measure = fieldName
    ? yFieldConfigs.value.find((field: any) => field.field === fieldName)
    : yFieldConfigs.value[0];
  return formatDashboardValue(val, vc || {}, measure);
}

// dimLabel: format x-axis labels. Handles Date objects + ISO strings from PG.
// KEY: use dayjs(v).format() NOT substring(0,10) because ISO timestamptz
// strings carry UTC date which differs from local date (timezone shift).
function dimLabel(r: Record<string, unknown>, xFields: string[]): string {
  return xFields.map((f) => {
    var v = r[f];
    if (v === null || v === undefined) return '';
    if (v instanceof Date) return dayjs(v).format('YYYY-MM-DD');
    if (typeof v === 'string') {
      var d = dayjs(v);
      if (d.isValid()) return d.format('YYYY-MM-DD');
    }
    return String(v);
  }).join(' / ');
}

// Filters applied server-side; filteredChartData = rawChartData
const filteredChartData = computed(() => rawChartData.value);


const isTableType = computed(() => {
  const vc = props.element.viewConfig;
  return vc?.chartType === 'table';
});

const runtimeChartResult = computed(() =>
  chartResult.value || buildChartDataResult(chartSpec.value, filteredChartData.value),
);

const componentContainerContext = computed(() => ({
  width: chartSize.value.width,
  height: chartSize.value.height,
  role: chartSpec.value.visual?.themeRole || (isTableType.value ? 'table' : 'panel'),
  density: props.presentationMode === 'dashboard' ? 'compact' : 'normal',
} as const));

const runtimePresentation = computed(() => ({
  enabled: props.presentationMode === 'dashboard' || store.editMode === 'edit',
  renderScale: props.renderScale,
  fontWeight: DASHBOARD_CHART_FONT_WEIGHT,
} as const));

function runtimeFormatValue(value: number, measure: { field: string }): string {
  return formatValue(value, props.element.viewConfig, measure.field);
}

function isClickableChartType(type?: string) {
  return ['bar', 'horizontalBar', 'line', 'combo', 'pie', 'area', 'funnel', 'scatter', 'bubble', 'miniTrend'].includes(type || '');
}

function rowForChartEvent(params: any) {
  const index = Number(params?.dataIndex);
  if (!Number.isFinite(index) || index < 0) return null;
  return filteredChartData.value[index] || null;
}

function handleChartClick(params: any, runtimeRow?: Record<string, unknown> | null) {
  const vc = props.element.viewConfig as any;
  if (!vc || !isClickableChartType(vc.chartType)) return;
  const row = arguments.length >= 2 ? runtimeRow : rowForChartEvent(params);
  if (!row) return;
  const linkageField = vc.clickLinkage?.sourceField || activeDrillField.value || defaultClickField(props.element as any);
  const drillField = activeDrillField.value || defaultClickField(props.element as any);
  const valueField = linkageField || drillField;
  const value = valueField ? row[valueField] : params?.name;
  if (value === undefined || value === null || value === '') return;
  if (vc.clickLinkage?.enabled && linkageField) {
    store.selectChartDataPoint(props.element.id, linkageField, value);
  }
  if (vc.drilldown?.enabled && drillField) {
    const drillValue = row[drillField] ?? value;
    store.drillChart(props.element.id, drillValue);
  }
}

function handleRuntimeChartClick(payload: { params: unknown; row: Record<string, unknown> | null }) {
  handleChartClick(payload.params, payload.row);
}

function tableFieldDisplayName(key: string) {
  const dimension = chartSpec.value.dimensions.find((item) => item.field === key || item.id === key);
  const measure = chartSpec.value.measures.find((item) => (
    item.id === key || (item.kind === 'value' && item.field === key)
  ));
  return chartResult.value?.fieldDisplayNames?.[key]
    || dimension?.displayName
    || measure?.displayName
    || key;
}

const tableColumns = computed(() => {
  const rows = rawChartData.value;
  if (!rows || rows.length === 0) return [];
  const availableFields = Object.keys(rows[0]);
  const configuredTableFields = Array.isArray((props.element.viewConfig as any)?.tableFields)
    ? ((props.element.viewConfig as any).tableFields as string[]).filter((key) => availableFields.includes(key))
    : [];
  const visibleFields = configuredTableFields.length > 0 ? configuredTableFields : availableFields;
  return visibleFields.map((key) => ({
    title: tableFieldDisplayName(key),
    dataIndex: key,
    key: key,
    width: 120,
    ellipsis: true,
  }));
});
</script>

<style scoped>
.chart-component { width: 100%; height: 100%; display: flex; flex-direction: column; border-radius: 8px; overflow: hidden; }
.chart-component-linked { box-shadow: inset 0 0 0 2px var(--chart-focus-ring); }
.chart-component-filtered { box-shadow: inset 0 0 0 2px var(--chart-state-selected-surface); }
.chart-component-linked.chart-component-filtered { box-shadow: inset 0 0 0 2px var(--chart-focus-ring), inset 0 0 0 4px var(--chart-state-selected-surface); }
.chart-body { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; position: relative; }
.drill-breadcrumb { position: absolute; top: 8px; left: 10px; z-index: 4; display: flex; align-items: center; gap: 4px; max-width: calc(100% - 20px); padding: 3px 6px; border-radius: 6px; background: var(--chart-surface-tint); border: 1px solid var(--chart-border-divider); overflow-x: auto; }
.drill-breadcrumb-item { border: 0; background: transparent; color: var(--chart-focus-ring); font-size: 11px; line-height: 18px; cursor: pointer; white-space: nowrap; padding: 0 4px; }
.drill-breadcrumb-item + .drill-breadcrumb-item::before { content: "/"; color: var(--chart-text-secondary); margin-right: 6px; }
</style>
