<template>
  <div class="metric-card">
    <div class="metric-title">{{ element.viewConfig?.title || '??' }}</div>
    <div class="metric-value">{{ displayValue }}</div>
    <div v-if="element.viewConfig?.subtitle" class="metric-subtitle">{{ element.viewConfig.subtitle }}</div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { useDashboardEditorStore } from '@/stores/dashboardEditor';
import { useDatasetEngine } from '@/stores/datasetEngine';
import type { EditorComponent } from '@/types/dashboard-center';

const props = defineProps<{ element: EditorComponent }>();
const store = useDashboardEditorStore();
const engine = useDatasetEngine();

const metricValue = ref<number | null>(null);
const loading = ref(false);

const displayValue = computed(() => {
  if (loading.value) return '...';
  if (metricValue.value === null) return '--';
  const vc = props.element.viewConfig;
  const unit = vc?.valueUnit || 'none';
  const decimals = vc?.decimalPlaces ?? 0;
  let val = metricValue.value;
  if (unit === 'wan') val = val / 10000;
  else if (unit === 'yi') val = val / 100000000;
  const prefix = vc?.valuePrefix || '';
  const suffix = vc?.valueSuffix || '';
  return prefix + val.toLocaleString('zh-CN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) + suffix;
});

async function fetchMetric() {
  const vc = props.element.viewConfig;
  if (!vc?.datasetId || !vc?.yFields?.length) return;
  loading.value = true;
  try {
    const activeFilters = store.getActiveFiltersForChart(props.element.id);
    const result = await engine.query(vc.datasetId, {
      analysisTableId: (vc as any).analysisTableId,
      tableName: (vc as any).sourceTableName || undefined,
      dimensions: [],
      measures: [{
        field: vc.yFields[0],
        aggregation: vc.aggregation || 'SUM',
        alias: vc.yFields[0],
      }],
      filters: activeFilters.length > 0 ? activeFilters : undefined,
      limit: 1,
    });
    if (result.rows?.length > 0) {
      metricValue.value = Number(result.rows[0][vc.yFields[0]]) || 0;
    } else {
      metricValue.value = 0;
    }
  } catch {
    metricValue.value = null;
  } finally {
    loading.value = false;
  }
}

const queryFingerprint = computed(() => {
  const v = props.element.viewConfig;
  if (!v) return '';
  return JSON.stringify({ d: v.datasetId, y: v.yFields, a: v.aggregation, t: (v as any).sourceTableName, at: (v as any).analysisTableId });
});

const filterFingerprint = computed(() => {
  const af = store.getActiveFiltersForChart(props.element.id);
  return JSON.stringify(af.map(f => ({ field: f.field, value: f.value })));
});

watch(queryFingerprint, () => { fetchMetric(); });
watch(filterFingerprint, () => { fetchMetric(); });
onMounted(() => { fetchMetric(); });
</script>

<style scoped>
.metric-card { display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; padding: 16px; text-align: center; }
.metric-title { font-size: 14px; color: #8c8c8c; margin-bottom: 8px; }
.metric-value { font-size: 36px; font-weight: 700; color: #262626; line-height: 1.2; }
.metric-subtitle { font-size: 12px; color: #bfbfbf; margin-top: 4px; }
</style>
