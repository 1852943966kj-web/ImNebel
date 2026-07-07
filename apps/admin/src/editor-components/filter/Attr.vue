<template>
  <div class="filter-attr">
    <a-form layout="vertical" size="small">
      <a-form-item label="&#26631;&#39064;">
        <a-input v-model:value="element.filterConfig!.title" @change="onChange" />
      </a-form-item>

      <a-form-item label="&#31867;&#22411;">
        <a-select v-model:value="element.filterConfig!.filterType" @change="onChange">
          <a-select-option value="select">&#19979;&#25289;&#36873;&#25321;</a-select-option>
          <a-select-option value="input">&#36755;&#20837;&#26694;</a-select-option>
          <a-select-option value="dateRange">&#26085;&#26399;&#33539;&#22260;</a-select-option>
        </a-select>
      </a-form-item>

      <a-form-item label="&#20851;&#32852;&#22270;&#34920;">
        <a-select
          v-model:value="element.filterConfig!.linkageTargets"
          mode="multiple"
          show-search
          option-filter-prop="label"
          max-tag-count="responsive"
          :get-popup-container="getPopupContainer"
          placeholder="&#36873;&#25321;&#38656;&#35201;&#32852;&#21160;&#30340;&#22270;&#34920;&#65307;&#20026;&#31354;&#26102;&#40664;&#35748;&#24433;&#21709;&#20840;&#37096;&#22270;&#34920;"
          @change="onLinkageChange"
        >
          <a-select-option v-for="chart in chartComponents" :key="chart.id" :value="chart.id" :label="chartDisplayName(chart)">
            {{ chart.viewConfig?.title || chart.label || chart.id }}
          </a-select-option>
        </a-select>
      </a-form-item>

      <a-form-item label="匹配参考字段（可选）">
        <a-select
          v-model:value="element.filterConfig!.field"
          show-search
          option-filter-prop="label"
          :get-popup-container="getPopupContainer"
          placeholder="只用于自动匹配，不作为最终执行字段"
          @change="onBaseFieldChange"
          :loading="fieldsLoading"
          allow-clear
        >
          <a-select-option v-for="f in filterFields" :key="f.value" :value="f.value" :label="f.label">
            {{ f.label }}
          </a-select-option>
        </a-select>
        <div class="intent-note">实际筛选字段以下方每个图表的映射为准；这里只帮助“自动匹配”推荐字段。</div>
      </a-form-item>

      <div v-if="chartComponents.length > 0" class="mapping-panel">
        <div class="mapping-title">
          <span>字段映射（实际生效）</span>
          <a-button size="small" @click="autoMatchFields">自动匹配</a-button>
        </div>
        <div class="mapping-caption">每个图表可使用不同字段名；未配置映射的图表不会收到这个筛选条件。</div>
        <div v-for="chart in linkedCharts" :key="chart.id" class="mapping-card">
          <div class="mapping-card-head">
            <span class="mapping-chart">{{ chartDisplayName(chart) }}</span>
            <a-tag :color="chartSourceColor(chart)">{{ chartSourceLabel(chart) }}</a-tag>
          </div>
          <div class="mapping-hint">
            推荐：{{ recommendedFieldLabel(chart) || '未找到同名或同义字段' }}
          </div>
          <a-select
            :value="mappingFieldValue(chart)"
            size="small"
            class="mapping-select"
            show-search
            option-filter-prop="label"
            :get-popup-container="getPopupContainer"
            :dropdown-match-select-width="false"
            allow-clear
            placeholder="选择该图表接收的字段"
            :options="fieldOptionsForChart(chart)"
            :loading="Boolean(chartFieldLoading[chart.id])"
            @change="onMappingSelectChange(chart, $event)"
          />
          <div :class="['mapping-status', mappingFieldValue(chart) ? 'ok' : 'warn']">
            {{ mappingFieldValue(chart) ? '已生效' : '未映射，不发送筛选' }}
          </div>
        </div>
        <div v-for="mapping in missingMappings" :key="mapping.componentId" class="mapping-missing">
          <span>目标已失效：{{ mapping.componentId }}</span>
          <a-button size="small" type="link" danger @click="removeMissingMapping(mapping.componentId)">清理</a-button>
        </div>
      </div>

      <a-form-item v-if="element.filterConfig!.filterType === 'select'" label="&#36873;&#39033;&#65288;&#27599;&#34892;&#19968;&#20010;&#65289;">
        <a-textarea
          :value="optionsText"
          @change="onOptionsChange"
          :rows="4"
          placeholder="&#36873;&#39033;1&#10;&#36873;&#39033;2&#10;&#36873;&#39033;3"
        />
      </a-form-item>
    </a-form>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useDashboardEditorStore } from '@/stores/dashboardEditor';
import { getAnalysisFields } from '@/services/dashboardCenter';
import { getDatasetFields } from '@/services/dataCenter';
import type { EditorComponent } from '@/types/dashboard-center';
import type { DatasetField } from '@/types/data-center';
import { normalizeFilterConfig, type DashboardFilterTargetMapping } from '@shared/dashboardFilterLinkage';

const props = defineProps<{ element: EditorComponent }>();
const store = useDashboardEditorStore();

interface FieldOption {
  label: string;
  value: string;
  sourceId?: string;
  type?: string;
}

const fieldsLoading = ref(false);
const filterFields = ref<FieldOption[]>([]);
const chartFieldOptions = ref<Record<string, FieldOption[]>>({});
const chartFieldLoading = ref<Record<string, boolean>>({});

const filterPageId = computed(() => props.element.pageId || store.currentPageId || 'page_1');

const chartComponents = computed(() =>
  store.componentData.filter((component) => {
    if (component.innerType !== 'chart' && component.innerType !== 'metricCard') return false;
    return (component.pageId || 'page_1') === filterPageId.value;
  })
);

const linkedCharts = computed(() => {
  const targets = props.element.filterConfig?.linkageTargets || [];
  if (targets.length === 0) return chartComponents.value;
  return chartComponents.value.filter((chart) => componentKeys(chart).some((key) => targets.includes(key)));
});

const missingMappings = computed(() =>
  (props.element.filterConfig?.targetMappings || []).filter((mapping) => mapping.status === 'missing')
);

const optionsText = computed({
  get: () => (props.element.filterConfig?.options || []).map((item) => item.label).join('\n'),
  set: (val) => {
    if (!props.element.filterConfig) return;
    props.element.filterConfig.options = val
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => ({ label: line, value: line }));
  },
});

function componentKey(component: EditorComponent): string {
  return String(component.id || component.componentCode || '').trim();
}

function componentKeys(component: EditorComponent): string[] {
  return [component.id, component.componentCode].map((item) => String(item || '').trim()).filter(Boolean);
}

function chartDisplayName(chart: EditorComponent): string {
  return chart.viewConfig?.title || chart.label || componentKey(chart);
}

function chartSourceLabel(chart: EditorComponent): string {
  if ((chart.viewConfig as any)?.analysisTableId) return '分析表';
  if (chart.viewConfig?.datasetId) return '数据集';
  return '未配置';
}

function chartSourceColor(chart: EditorComponent): string {
  if ((chart.viewConfig as any)?.analysisTableId) return 'blue';
  if (chart.viewConfig?.datasetId) return 'green';
  return 'default';
}

function chartSource(chart: EditorComponent): Pick<DashboardFilterTargetMapping, 'sourceType' | 'sourceId'> {
  const analysisTableId = String((chart.viewConfig as any)?.analysisTableId || '').trim();
  if (analysisTableId) return { sourceType: 'analysis', sourceId: analysisTableId };
  const datasetId = String(chart.viewConfig?.datasetId || '').trim();
  if (datasetId) return { sourceType: 'dataset', sourceId: datasetId };
  return {};
}

function normalizeDatasetField(field: DatasetField): FieldOption {
  return {
    label: field.businessFieldName || field.businessFieldCode || field.physicalFieldName,
    value: field.businessFieldCode || field.physicalFieldName,
    sourceId: field.datasetId,
    type: field.fieldType,
  };
}

async function loadFieldsForChart(chart?: EditorComponent): Promise<FieldOption[]> {
  const vc = chart?.viewConfig;
  if (!vc?.datasetId) return [];
  if (vc.analysisTableId) {
    const result = await getAnalysisFields(vc.analysisTableId);
    const fields = Array.isArray(result) ? result : ((result as any).fields || []);
    return fields.map((field: any) => ({
      label: field.name || field.code,
      value: field.code,
      sourceId: vc.analysisTableId || undefined,
      type: field.type,
    }));
  }
  const fields = await getDatasetFields(vc.datasetId);
  return fields.map(normalizeDatasetField);
}

function normalizeTargetMappings() {
  if (!props.element.filterConfig) return;
  const normalized = normalizeFilterConfig(
    props.element.filterConfig as any,
    chartComponents.value as any,
    filterPageId.value,
  );
  props.element.filterConfig.targetMappings = normalized.targetMappings as DashboardFilterTargetMapping[];
}

async function loadFilterFields() {
  normalizeTargetMappings();
  fieldsLoading.value = true;
  try {
    const entries = await Promise.all(
      linkedCharts.value.map(async (chart) => {
        const key = componentKey(chart);
        if (!key) return [key, [] as FieldOption[]] as const;
        chartFieldLoading.value = { ...chartFieldLoading.value, [key]: true };
        try {
          const fields = await loadFieldsForChart(chart);
          return [key, fields] as const;
        } finally {
          chartFieldLoading.value = { ...chartFieldLoading.value, [key]: false };
        }
      })
    );
    const nextMap: Record<string, FieldOption[]> = { ...chartFieldOptions.value };
    const union = new Map<string, FieldOption>();
    entries.forEach(([key, fields]) => {
      if (key) nextMap[key] = fields;
      fields.forEach((field) => {
        if (!union.has(field.value)) union.set(field.value, field);
      });
    });
    chartFieldOptions.value = nextMap;
    filterFields.value = [...union.values()];
    if (props.element.filterConfig) {
      const firstChart = linkedCharts.value[0];
      props.element.filterConfig.datasetId = firstChart?.viewConfig?.datasetId || props.element.filterConfig.datasetId || '';
    }
  } catch {
    filterFields.value = [];
  } finally {
    fieldsLoading.value = false;
  }
}

function collectChartFields(chart: EditorComponent): Set<string> {
  const fieldSet = new Set<string>();
  const vc = chart.viewConfig as any;
  if (Array.isArray(vc?.xField)) vc.xField.forEach((field: string) => fieldSet.add(field));
  const addMeasure = (item: any) => {
    const field = typeof item === 'string' ? item : item?.field;
    if (field) fieldSet.add(field);
  };
  (vc?.yFields || []).forEach(addMeasure);
  (vc?.barMeasures || []).forEach(addMeasure);
  (vc?.lineMeasures || []).forEach(addMeasure);
  (vc?.tableFields || []).forEach((field: string) => fieldSet.add(field));
  return fieldSet;
}

function fieldOptionsForChart(chart: EditorComponent) {
  const key = componentKey(chart);
  const seen = new Set<string>();
  const fields = (chartFieldOptions.value[key] || []).filter((field) => {
    if (!field.value || seen.has(field.value)) return false;
    seen.add(field.value);
    return true;
  });
  const usedFields = collectChartFields(chart);
  const preferred = fields.filter((field) => usedFields.has(field.value));
  const rest = fields.filter((field) => !usedFields.has(field.value));
  return [...preferred, ...rest].map((field) => ({
    label: usedFields.has(field.value) ? `${field.label}（图表字段）` : field.label,
    value: field.value,
  }));
}

function mappingForChart(chart: EditorComponent): DashboardFilterTargetMapping | undefined {
  const keys = componentKeys(chart);
  return (props.element.filterConfig?.targetMappings || []).find((mapping) =>
    keys.includes(String(mapping.componentId || '').trim())
  );
}

function mappingFieldValue(chart: EditorComponent): string {
  return mappingForChart(chart)?.field || '';
}

function setTargetMapping(chart: EditorComponent, field: string) {
  if (!props.element.filterConfig) return;
  normalizeTargetMappings();
  const key = componentKey(chart);
  if (!key) return;
  const mappings = props.element.filterConfig.targetMappings || [];
  let mapping = mappings.find((item) => item.componentId === key || componentKeys(chart).includes(item.componentId));
  if (!mapping) {
    mapping = { componentId: key, field: '', status: 'ok', ...chartSource(chart) };
    mappings.push(mapping);
  }
  mapping.componentId = key;
  mapping.field = field;
  mapping.status = 'ok';
  Object.assign(mapping, chartSource(chart));

  const legacyMapping = { ...(props.element.filterConfig.fieldMapping || {}) };
  if (field) legacyMapping[key] = field;
  else delete legacyMapping[key];
  props.element.filterConfig.fieldMapping = legacyMapping;
  props.element.filterConfig.targetMappings = [...mappings];
}

function updateTargetMapping(chart: EditorComponent, field: string) {
  setTargetMapping(chart, field);
  onChange();
}

function onMappingSelectChange(chart: EditorComponent, value: string | undefined) {
  updateTargetMapping(chart, value || '');
}

function normalizedText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, '');
}

const synonymGroups = [
  ['date', 'statdate', 'statisticsdate', 'salesdate', 'salesmonth', 'month', '日期', '统计日期', '销售日期', '销售月份', '月份', '费用日期'],
  ['store', 'shop', 'shopname', 'storeName', '店铺', '店铺名称'],
  ['department', 'dept', 'ownerdepartment', '部门', '归属部门', '对应部门'],
  ['owner', 'leader', 'manager', '负责人', '目标表负责人'],
  ['product', 'sku', 'productid', '商品', '商品id', '商品ID', '主产品'],
];

function sameIntent(a: string, b: string): boolean {
  const left = normalizedText(a);
  const right = normalizedText(b);
  if (!left || !right) return false;
  if (left === right) return true;
  return synonymGroups.some((group) => {
    const normalized = group.map(normalizedText);
    return normalized.includes(left) && normalized.includes(right);
  });
}

function recommendedField(chart: EditorComponent): FieldOption | undefined {
  const key = componentKey(chart);
  const fields = chartFieldOptions.value[key] || [];
  const intent = props.element.filterConfig?.field || '';
  const usedFields = collectChartFields(chart);
  if (intent) {
    const exact = fields.find((field) => sameIntent(field.value, intent) || sameIntent(field.label, intent));
    if (exact) return exact;
  }
  return fields.find((field) => usedFields.has(field.value)) || fields[0];
}

function recommendedFieldLabel(chart: EditorComponent): string {
  const field = recommendedField(chart);
  return field ? `${field.label}（${field.value}）` : '';
}

async function autoMatchFields() {
  await loadFilterFields();
  for (const chart of linkedCharts.value) {
    if (mappingFieldValue(chart)) continue;
    const field = recommendedField(chart);
    if (field?.value) setTargetMapping(chart, field.value);
  }
  onChange();
}

function onBaseFieldChange() {
  onChange();
}

function removeMissingMapping(componentId: string) {
  if (!props.element.filterConfig) return;
  props.element.filterConfig.targetMappings = (props.element.filterConfig.targetMappings || []).filter(
    (mapping) => mapping.componentId !== componentId
  );
  if (props.element.filterConfig.fieldMapping) {
    const next = { ...props.element.filterConfig.fieldMapping };
    delete next[componentId];
    props.element.filterConfig.fieldMapping = next;
  }
  onChange();
}

function onOptionsChange(e: Event) {
  optionsText.value = (e.target as HTMLTextAreaElement).value;
  onChange();
}

function onLinkageChange() {
  normalizeTargetMappings();
  loadFilterFields();
  onChange();
}

function getPopupContainer() {
  return document.body;
}

watch(() => props.element.filterConfig?.linkageTargets, () => loadFilterFields(), { deep: true });
watch(() => chartComponents.value.map((chart) => componentKey(chart)).join('|'), () => loadFilterFields());

onMounted(() => {
  if (!props.element.filterConfig) return;
  loadFilterFields();
});

function onChange() {
  store.recordSnapshot();
}
</script>

<style scoped>
.filter-attr { padding: 0; }
.intent-note {
  margin-top: 6px;
  color: #64748b;
  font-size: 11px;
  line-height: 1.45;
}
.mapping-panel {
  margin-bottom: 12px;
  padding: 10px;
  border: 1px solid #e4ebf3;
  border-radius: 6px;
  background: #f8fafc;
  max-height: 420px;
  overflow-y: auto;
}
.mapping-title {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  margin-bottom: 4px; font-size: 12px; font-weight: 600; color: #1f2937;
}
.mapping-caption {
  margin-bottom: 8px;
  color: #64748b;
  font-size: 11px;
  line-height: 1.45;
}
.mapping-card {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 6px 8px;
  padding: 8px;
  margin-bottom: 8px;
  border: 1px solid #e5edf6;
  border-radius: 6px;
  background: #fff;
}
.mapping-card:last-child { margin-bottom: 0; }
.mapping-card-head {
  grid-column: 1 / -1;
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
}
.mapping-chart {
  min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-size: 12px; font-weight: 600; color: #334155;
}
.mapping-hint {
  grid-column: 1 / -1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
  color: #94a3b8;
  line-height: 1.4;
}
.mapping-select {
  grid-column: 1 / -1;
  width: 100%;
}
.mapping-status { grid-column: 1 / -1; font-size: 11px; line-height: 1.4; }
.mapping-status.ok { color: #0f766e; }
.mapping-status.warn { color: #b45309; }
.mapping-missing {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 6px 8px; margin-top: 8px; border-radius: 6px; background: #fff7ed; color: #9a3412; font-size: 12px;
}
</style>
