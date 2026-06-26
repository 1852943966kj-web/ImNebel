<template>
  <div class="chart-component">
    <div v-if="hasData && !dataLoading && !dataError && rawChartData.length > 0" class="chart-diagnostics">
      <span class="diag-item" title="查询结果行数">&#x1F4CA; {{ rawChartData.length }} 行</span>
      <span v-if="diagDateRange" class="diag-item" title="数据时间范围">&#x1F4C5; {{ diagDateRange }}</span>
      <span v-for="agg in diagAggSummary" :key="agg.label" class="diag-item" :title="agg.label + ' 聚合结果'">
        {{ agg.label }}: {{ agg.value }}
      </span>
      <span v-if="engineMode" class="diag-mode" :title="engineMode === 'local' ? '本地计算（秒级响应）' : '服务端计算'">
        {{ engineMode === 'local' ? '⚡本地' : '☁️远程' }}
      </span>
    </div>
    <div class="chart-body" ref="chartContainer">
      <div v-if="!hasData" class="chart-placeholder">
        <BarChartOutlined />
        <span>请配置数据源</span>
      </div>
      <template v-else>
        <div v-if="dataLoading" class="chart-loading-overlay">
          <a-spin />
          <span>加载数据中...</span>
        </div>
        <div v-if="dataError" class="chart-placeholder chart-error">
          <BarChartOutlined />
          <span>数据加载失败</span>
          <a-button size="small" type="link" @click="fetchData">重试</a-button>
        </div>
        <a-table
          v-if="!dataError && isTableType && rawChartData.length > 0"
          :columns="tableColumns"
          :data-source="rawChartData"
          :pagination="{ pageSize: 50, size: 'small' }"
          size="small"
          :scroll="{ x: 'max-content', y: 240 }"
          row-key="__idx"
        />
        <v-chart
          v-else-if="!dataError && !isTableType && filteredChartData.length > 0"
          :option="chartOption"
          :key="renderKey"
          autoresize
          class="echarts-instance"
        />
        <div v-if="!dataLoading && !dataError && ((isTableType && rawChartData.length === 0) || (!isTableType && filteredChartData.length === 0))" class="chart-placeholder">
          <BarChartOutlined />
          <span>筛选后无数据（原始 {{ rawChartData.length }} 条）</span>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue';
import { BarChartOutlined } from '@ant-design/icons-vue';
import VChart from 'vue-echarts';
import { use } from 'echarts/core';
import { CanvasRenderer } from 'echarts/renderers';
import { BarChart, LineChart, PieChart, ScatterChart, GaugeChart } from 'echarts/charts';
import { GridComponent, TooltipComponent, LegendComponent, TitleComponent } from 'echarts/components';
import dayjs from 'dayjs';
import { useDashboardEditorStore } from '@/stores/dashboardEditor';
import { useDatasetEngine } from '@/stores/datasetEngine';
import type { EditorComponent } from '@/types/dashboard-center';

use([CanvasRenderer, BarChart, LineChart, PieChart, ScatterChart, GaugeChart,
     GridComponent, TooltipComponent, LegendComponent, TitleComponent]);
const renderKey = ref(0);

// yFieldConfigs: normalized array of {field, aggregation}
const yFieldConfigs = computed(() => {
  const raw = (props.element.viewConfig?.yFields || []) as any[];
  return raw
    .map((f: any) => typeof f === 'string' ? { field: f, aggregation: 'SUM' } : f)
    .filter((f: any) => f && f.field);
});

// effectiveYFields: field name strings (backward compat)
const effectiveYFields = computed(() =>
  yFieldConfigs.value.map((f: any) => f.field)
);

const hasData = computed(() => {
  const vc = props.element.viewConfig;
  const xOk = Array.isArray(vc?.xField) ? vc.xField.length > 0 : !!vc?.xField;
  return !!(vc?.datasetId && xOk && effectiveYFields.value.length);
});

function getSeriesColor(fieldName: string, vc: any): any {
  const yfs = vc?.yFields || [];
  const match = yfs.find((f: any) => (typeof f === 'string' ? f : f.field) === fieldName);
  if (match && match.color) return { color: match.color };
  return undefined;
}

function getYFieldAgg(fieldName: string): string {
  // Prefer the aggregation from yFieldConfigs (supports per-field aggregation)
  const cfg = yFieldConfigs.value.find((f: any) => f.field === fieldName);
  if (cfg && cfg.aggregation) return cfg.aggregation;
  // Fallback: old aggMap or global aggregation
  const aggMap = (props.element.viewConfig as any)?.yAggregations as Record<string, string> | undefined;
  return aggMap?.[fieldName] || props.element.viewConfig?.aggregation || 'SUM';
}

const engineMode = ref<'local' | 'remote' | ''>('');
let _lastTotalRows = 0;

async function fetchData() {
  var vc = props.element.viewConfig;
  if (!vc?.datasetId || !vc?.xField?.length || !effectiveYFields.value.length) return;
  dataLoading.value = true;
  dataError.value = false;
  try {
    var yfs = effectiveYFields.value;
    var measures = yfs.map((f: any) => ({
      field: f,
      aggregation: getYFieldAgg(f),
      alias: f,
    }));
    var tableName = (vc as any).sourceTableName || undefined;
    var atId = (vc as any).analysisTableId;

    var result;
    if (atId) {
      // Direct analysis table query (full SQL aggregation)
      var { post } = await import('@/utils/request');
      var payload: any = { tableName, dimensions: vc.xField, measures, limit: 5000 };
      if (vc.sortDirection && vc.sortDirection !== 'none' && vc.sortField) {
        payload.orderBy = [{ field: vc.sortField, direction: vc.sortDirection }];
      }
      // 传递看板筛选器到分析API
      var activeFilters = store.getActiveFiltersForChart(props.element.id);
      if (activeFilters && activeFilters.length > 0) {
        payload.filters = activeFilters;
      }
      var resp = await post('/api/admin/analysis-tables/' + atId + '/query', payload);
      result = { rows: resp.rows || [], total: resp.total || 0 };
      engineMode.value = 'remote';
    } else {
      // Fallback: dataset engine
      var { isLocal } = await engine.loadDataset(vc.datasetId, tableName);
      engineMode.value = isLocal ? 'local' : 'remote';
      var activeFilters = store.getActiveFiltersForChart(props.element.id);
      result = await engine.query(vc.datasetId, {
        tableName,
        dimensions: vc.xField,
        measures,
        filters: activeFilters.length > 0 ? activeFilters : undefined,
      });
      // engine.query 不支持 orderBy，做客户端排序
      if (vc.sortDirection && vc.sortDirection !== 'none' && vc.sortField) {
        var sortRows = result.rows || [];
        var sortDir = vc.sortDirection === 'desc' ? -1 : 1;
        sortRows.sort((a: any, b: any) => {
          var va = Number(a[vc.sortField!]) || 0;
          var vb = Number(b[vc.sortField!]) || 0;
          return (va - vb) * sortDir;
        });
        result = { ...result, rows: sortRows };
      }
    }
    rawChartData.value = result.rows || [];
    _lastTotalRows = result.total;
    dataError.value = false;
  } catch {
    dataError.value = true;
    rawChartData.value = [];
  } finally {
    dataLoading.value = false;
  }
}

// ========== 数据诊断 ==========
const diagDateRange = computed(() => {
  const rows = rawChartData.value;
  if (!rows.length) return '';
  const xFields = props.element.viewConfig?.xField || [];
  for (const xf of xFields) {
    const vals = rows.map((r) => String(r[xf] ?? '')).filter((v) => v && dayjs(v).isValid());
    if (vals.length >= 2) {
      const sorted = vals.sort();
      return dayjs(sorted[0]).format('YYYY-MM-DD') + ' ~ ' + dayjs(sorted[sorted.length - 1]).format('YYYY-MM-DD');
    }
  }
  return '';
});

const diagAggSummary = computed(() => {
  const rows = rawChartData.value;
  if (!rows.length) return [];
  const summary: Array<{ label: string; value: string }> = [];
  for (const yf of effectiveYFields.value) {
    const agg = getYFieldAgg(yf);
    const vals = rows.map((r) => Number(r[yf])).filter((v) => Number.isFinite(v));
    if (!vals.length) continue;
    if (agg === 'SUM') summary.push({ label: yf + ' 合计', value: vals.reduce((a, b) => a + b, 0).toLocaleString() });
    else if (agg === 'AVG') summary.push({ label: yf + ' 均值', value: (vals.reduce((a, b) => a + b, 0) / vals.length).toLocaleString() });
    else if (agg === 'COUNT') summary.push({ label: yf + ' 计数', value: rows.length.toString() });
    else if (agg === 'MAX') summary.push({ label: yf + ' 最大', value: Math.max(...vals).toLocaleString() });
    else if (agg === 'MIN') summary.push({ label: yf + ' 最小', value: Math.min(...vals).toLocaleString() });
  }
  return summary;
});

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
    a: aggMap || {},
    ct: v.chartType,
    at: (v as any).analysisTableId || null,
  });
});

const filterFingerprint = computed(() => {
  const af = store.getActiveFiltersForChart(props.element.id);
  return JSON.stringify(af.map((f) => ({ field: f.field, value: f.value })));
});

let _debounceTimer: ReturnType<typeof setTimeout> | null = null;
let _lastQueryFp = '';
let _lastFilterFp = '';
let _isFirstLoad = true;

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
  if (hasData.value) fetchData();
});

watch(rawChartData, () => { renderKey.value++; });


function formatValue(val: number, vc: any, fieldName?: string): string {
  if (val === null || val === undefined) return '';
  let v = val;
  // Look up per-Y-field settings
  const yfs = (vc?.yFields || []) as any[];
  const yf = fieldName ? yfs.find((f: any) => (typeof f === 'string' ? f : f.field) === fieldName) : null;
  // Custom unit (e.g. '万元') takes priority
  if (yf?.unit) {
    const u = String(yf.unit);
    if (u.includes('亿')) v = v / 100000000;
    else if (u.includes('万')) v = v / 10000;
    else if (u.includes('千')) v = v / 1000;
  } else {
    const unit = vc?.valueUnit || 'none';
    if (unit === 'wan') v = v / 10000;
    else if (unit === 'yi') v = v / 100000000;
    else if (unit === 'auto') {
      if (Math.abs(v) >= 100000000) v = v / 100000000;
      else if (Math.abs(v) >= 10000) v = v / 10000;
    }
  }
  const decimals = yf?.decimalPlaces ?? vc?.decimalPlaces ?? 0;
  const prefix = vc?.valuePrefix || '';
  // Per-field unit name as suffix, or global suffix
  const suffix = yf?.unit || vc?.valueSuffix || '';
  return prefix + v.toLocaleString('zh-CN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) + suffix;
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

const tableColumns = computed(() => {
  const rows = rawChartData.value;
  if (!rows || rows.length === 0) return [];
  return Object.keys(rows[0]).map((key, idx) => ({
    title: key,
    dataIndex: key,
    key: key,
    width: 120,
    ellipsis: true,
  }));
});
const chartOption = computed(() => {
  const vc = props.element.viewConfig;
  if (!vc) return {};
  const rows = filteredChartData.value;
  if (vc.chartType === 'table') return {};
  const isPie = vc.chartType === 'pie';
  const isGauge = vc.chartType === 'gauge' || vc.chartType === 'gaugeFull';
  const xFields = vc.xField || [];
  // 非饼图且无后端排序时，按第一个Y字段值降序排列（前端排序）
  const sortedRows = !isPie && ['bar', 'line', 'horizontalBar'].includes(vc.chartType) && (!vc.sortDirection || vc.sortDirection === 'none')
    ? [...rows].sort((a: any, b: any) => (Number(b[effectiveYFields.value[0]]) || 0) - (Number(a[effectiveYFields.value[0]]) || 0))
    : rows;
  if (isPie) {
    const pieData = sortedRows.map((r: any) => ({ name: dimLabel(r, xFields), value: r[effectiveYFields.value[0]] ?? 0 }));
    return {
      title: { text: vc.title || '图表', left: 'center', textStyle: { fontSize: 14 } },
      tooltip: { trigger: 'item' as const },
      legend: { bottom: 0, type: 'scroll' as const },
      series: [{
        label: { show: vc.showLabel || false, formatter: (p: any) => formatValue(p.value, vc, effectiveYFields.value[0]) }, type: 'pie' as const, data: pieData, radius: ['30%', '65%'], center: ['50%', '50%'] }],
    };
  }
  if (isGauge) {
    const gaugeVal = Number(rows[0]?.[effectiveYFields.value[0]]) || 0;
    const gaugeTitle = vc.title || '仪表盘';
    return {
      series: [{
        type: 'gauge',
        center: ['50%', '55%'],
        radius: '85%',
        startAngle: 210,
        endAngle: -30,
        min: 0,
        max: Math.max(gaugeVal * 1.5, 100),
        progress: { show: vc.chartType === 'gauge', width: 12, roundCap: true, itemStyle: { color: '#1677ff' } },
        axisLine: { lineStyle: { width: 12, color: [[1, '#f0f0f0']] } },
        axisTick: { show: false },
        splitLine: { show: false },
        axisLabel: { show: false },
        pointer: { show: vc.chartType === 'gaugeFull', length: '60%', width: 4 },
        detail: { valueAnimation: true, fontSize: 28, offsetCenter: [0, '40%'], formatter: (p: any) => formatValue(p.value, vc, effectiveYFields.value[0]) },
        title: { show: true, offsetCenter: [0, '70%'], fontSize: 14 },
        data: [{ value: gaugeVal, name: gaugeTitle }],
      }],
    };
  }
  const categories = sortedRows.map((r: any) => dimLabel(r, xFields));
  const showLabel = vc.showLabel || false;
  const seriesArr = effectiveYFields.value.map((field, seriesIdx) => ({
    name: field,
    type: vc.chartType === "combo" 
      ? (seriesIdx === 0 ? "bar" as const : "line" as const)
      : vc.chartType as string,
    data: sortedRows.map((r: any) => r[field] ?? 0),
    smooth: vc.lineSmooth !== false && vc.chartType === 'line',
    barMaxWidth: 40,
    label: { show: showLabel, position: 'top', formatter: (p: any) => formatValue(p.value, vc, p.seriesName?.split('(')[0]) },
    itemStyle: getSeriesColor(field, vc),
  }));
  return {
    title: { text: vc.title || '图表', left: 'center', textStyle: { fontSize: 14 } },
    tooltip: { trigger: 'axis' as const },
    legend: { bottom: 0, type: 'scroll' as const },
    grid: { left: '3%', right: '4%', bottom: '12%', top: '15%', containLabel: true },
    xAxis: { type: vc.chartType === 'horizontalBar' ? 'value' as const : 'category' as const, data: vc.chartType === 'horizontalBar' ? undefined : categories, axisLabel: { rotate: categories.length > 8 ? 30 : 0 } },
    yAxis: { type: vc.chartType === 'horizontalBar' ? 'category' as const : 'value' as const, data: vc.chartType === 'horizontalBar' ? categories : undefined },
    series: seriesArr,
  };
});
</script>

<style scoped>
.chart-component { width: 100%; height: 100%; display: flex; flex-direction: column; background: #fff; border-radius: 8px; overflow: hidden; }
.chart-diagnostics { display: flex; align-items: center; gap: 12px; padding: 6px 14px; font-size: 11px; color: #595959; background: #e6f4ff; border-bottom: 1px solid #bae0ff; flex-shrink: 0; flex-wrap: wrap; }
.diag-item { white-space: nowrap; cursor: default; }
.diag-mode { margin-left: auto; font-size: 10px; padding: 1px 6px; border-radius: 4px; background: #bae0ff; color: #0958d9; }
.chart-body { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; position: relative; }
.chart-placeholder { display: flex; flex-direction: column; align-items: center; gap: 8px; color: #bfbfbf; font-size: 48px; }
.chart-placeholder span { font-size: 14px; }
.chart-error span { color: #ff4d4f; }
.echarts-instance { width: 100%; height: 100%; }
.chart-loading-overlay { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; background: rgba(255,255,255,0.85); z-index: 5; gap: 8px; font-size: 14px; color: #8c8c8c; }
</style>