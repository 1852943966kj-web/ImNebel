<template>
  <div class="filter-attr">
    <a-form layout="vertical" size="small">
      <a-form-item label="标题">
        <a-input v-model:value="element.filterConfig!.title" @change="onChange" />
      </a-form-item>
      <a-form-item label="类型">
        <a-select v-model:value="element.filterConfig!.filterType" @change="onChange">
          <a-select-option value="select">下拉选择</a-select-option>
          <a-select-option value="input">输入框</a-select-option>
          <a-select-option value="dateRange">日期范围</a-select-option>
        </a-select>
      </a-form-item>
      <a-form-item label="关联图表">
        <a-select
          v-model:value="element.filterConfig!.linkageTargets"
          mode="multiple"
          placeholder="选择要关联的图表（会影响筛选字段来源）"
          @change="onLinkageChange"
        >
          <a-select-option v-for="chart in chartComponents" :key="chart.id" :value="chart.id">
            {{ chart.viewConfig?.title || chart.label || chart.id }}
          </a-select-option>
        </a-select>
      </a-form-item>
      <a-form-item v-if="linkedDatasetId" label="筛选字段">
        <a-select
          v-model:value="element.filterConfig!.field"
          placeholder="选择筛选字段"
          @change="onChange"
          :loading="fieldsLoading"
          allow-clear
        >
          <a-select-option v-for="f in filterFields" :key="f.value" :value="f.value">{{ f.label }}</a-select-option>
        </a-select>
      </a-form-item>
      <a-form-item v-if="element.filterConfig!.filterType === 'select'" label="选项（每行一个）">
        <a-textarea :value="optionsText" @change="onOptionsChange" :rows="4" placeholder="选项1&#10;选项2&#10;选项3" />
      </a-form-item>
    </a-form>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue';
import { useDashboardEditorStore } from '@/stores/dashboardEditor';
import { getDatasetFields } from '@/services/dataCenter';
import type { EditorComponent } from '@/types/dashboard-center';
import type { DatasetField } from '@/types/data-center';

const props = defineProps<{ element: EditorComponent }>();
const store = useDashboardEditorStore();

const filterFields = ref<Array<{ label: string; value: string }>>([]);

const fieldMapping = ref<Record<string, string>>(props.element.filterConfig?.fieldMapping || {});

function getChartLabel(chartId: string): string {
  const chart = chartComponents.value.find(c => c.id === chartId);
  return chart?.viewConfig?.title || chart?.label || chartId.substring(0, 8);
}

function onMappingChange() {
  if (!props.element.filterConfig) return;
  props.element.filterConfig.fieldMapping = { ...fieldMapping.value };
  onChange();
}
const fieldsLoading = ref(false);

const chartComponents = computed(() =>
  store.componentData.filter(c => c.innerType === 'chart' || c.innerType === 'metricCard')
);

const linkedDatasetId = computed(() => {
  const targets = props.element.filterConfig?.linkageTargets || [];
  if (targets.length > 0) {
    const first = chartComponents.value.find(c => c.id === targets[0]);
    if (first?.viewConfig?.datasetId) return first.viewConfig.datasetId;
  }
  return props.element.filterConfig?.datasetId || '';
});

async function loadFilterFields() {
  const dsId = linkedDatasetId.value;
  if (!dsId) { filterFields.value = []; return; }
  if (props.element.filterConfig) props.element.filterConfig.datasetId = dsId;

  fieldsLoading.value = true;
  try {
    const dfList = await getDatasetFields(dsId);
    filterFields.value = dfList.map((f: DatasetField) => ({
      label: f.businessFieldName || f.businessFieldCode || f.physicalFieldName,
      value: f.businessFieldCode || f.physicalFieldName,
    }));
  } catch {
    filterFields.value = [];
  } finally {
    fieldsLoading.value = false;
  }
}

const optionsText = computed({
  get: () => (props.element.filterConfig?.options || []).map(o => o.label).join('\n'),
  set: (val) => {
    if (!props.element.filterConfig) return;
    props.element.filterConfig.options = val.split('\n').filter(l => l.trim()).map(l => ({ label: l.trim(), value: l.trim() }));
  },
});

function onOptionsChange(e: Event) {
  const val = (e.target as HTMLTextAreaElement).value;
  if (!props.element.filterConfig) return;
  props.element.filterConfig.options = val.split('\n').filter(l => l.trim()).map(l => ({ label: l.trim(), value: l.trim() }));
  onChange();
}

function onLinkageChange() { loadFilterFields(); onChange(); }

watch(() => props.element.filterConfig?.linkageTargets, () => loadFilterFields(), { deep: true });

onMounted(() => { if (linkedDatasetId.value) loadFilterFields(); });

function onChange() { store.recordSnapshot(); }
</script>

<style scoped>
.filter-attr :deep(.ant-collapse-header) { font-weight: 600; }
</style>
