<template>
  <div class="metriccard-attr">
    <a-collapse v-model:activeKey="activeKeys" :bordered="false">
      <a-collapse-panel key="data" header="数据">
        <a-form layout="vertical" size="small">
          <a-alert
            v-if="vc.analysisTableId"
            type="info"
            show-icon
            message="指标定义来自分析表"
            description="字段、格式和条件规则请回分析表编辑；看板会自动同步最新定义。"
            class="metric-source-tip"
          />
          <a-form-item label="指标名称">
            <a-input v-model:value="vc.title" @change="onChange" placeholder="输入指标名称" />
          </a-form-item>

          <a-form-item v-if="!vc.analysisTableId" label="数据集">
            <a-select v-model:value="vc.datasetId" placeholder="选择数据集" @change="onDatasetChange" :loading="datasetsLoading">
              <a-select-option v-for="ds in datasets" :key="ds.id" :value="ds.id">{{ ds.datasetName }}</a-select-option>
            </a-select>
          </a-form-item>

          <a-form-item v-if="!vc.analysisTableId && tables.length > 0" label="数据表">
            <a-select v-model:value="vc.sourceTableName" placeholder="选择数据表" @change="onTableChange" :loading="fieldsLoading" allow-clear>
              <a-select-option v-for="t in tables" :key="t" :value="t">{{ t }}</a-select-option>
            </a-select>
          </a-form-item>

          <a-form-item v-if="!vc.analysisTableId && vc.datasetId" label="指标字段">
            <a-select v-model:value="metricField" placeholder="选择指标字段" @change="onMetricFieldChange" :loading="fieldsLoading">
              <a-select-option v-for="f in filteredNumericFields" :key="f.value" :value="f.value">{{ f.label }}</a-select-option>
            </a-select>
          </a-form-item>

          <a-form-item v-if="!vc.analysisTableId && vc.datasetId" label="聚合方式">
            <a-select v-model:value="vc.aggregation" @change="onChange">
              <a-select-option value="SUM">求和</a-select-option>
              <a-select-option value="AVG">平均值</a-select-option>
              <a-select-option value="COUNT">计数</a-select-option>
              <a-select-option value="MAX">最大值</a-select-option>
              <a-select-option value="MIN">最小值</a-select-option>
            </a-select>
          </a-form-item>
        </a-form>
      </a-collapse-panel>

      <a-collapse-panel key="layout" header="排布与指标">
        <a-form layout="vertical" size="small">
          <a-form-item label="指标布局">
            <a-select :value="metricLayoutSelection" @change="onMetricLayoutChange">
              <a-select-option v-for="option in METRIC_CARD_LAYOUT_OPTIONS" :key="option.value" :value="option.value">
                {{ option.label }}
              </a-select-option>
            </a-select>
          </a-form-item>
          <div class="metric-item-list">
            <div v-for="(item, index) in metricItems" :key="item.id" class="metric-item-summary">
              <div class="metric-item-head">
                <strong>{{ item.displayName || item.field }}</strong>
                <span>{{ index === 0 ? '主指标' : `指标 ${index + 1}` }}</span>
              </div>
              <div>{{ item.aggregation || 'SUM' }} · {{ item.decimalPlaces ?? 2 }} 位小数 · {{ item.unitSuffix || item.unit || '无单位' }}</div>
              <div class="metric-rule-summary">条件规则 {{ item.conditionalRules?.length || 0 }} 条</div>
            </div>
          </div>
        </a-form>
      </a-collapse-panel>

      <a-collapse-panel key="format" header="格式">
        <a-form layout="vertical" size="small">
          <a-form-item label="数值单位">
            <a-select v-model:value="vc.valueUnit" @change="onChange">
              <a-select-option value="none">无</a-select-option>
              <a-select-option value="wan">万</a-select-option>
              <a-select-option value="yi">亿</a-select-option>
            </a-select>
          </a-form-item>
          <a-form-item label="小数位数">
            <a-input-number v-model:value="vc.decimalPlaces" :min="0" :max="4" @change="onChange" style="width:100%" />
          </a-form-item>
          <a-form-item label="前缀">
            <a-input v-model:value="vc.valuePrefix" @change="onChange" placeholder="如 ￥" />
          </a-form-item>
          <a-form-item label="后缀">
            <a-input v-model:value="vc.valueSuffix" @change="onChange" placeholder="如 元" />
          </a-form-item>
        </a-form>
      </a-collapse-panel>
    </a-collapse>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { useDashboardEditorStore } from '@/stores/dashboardEditor';
import { getDashboardDatasets } from '@/services/dashboardCenter';
import { getDatasetFields } from '@/services/dataCenter';
import type { EditorComponent } from '@/types/dashboard-center';
import {
  METRIC_CARD_LAYOUT_OPTIONS,
  normalizeMetricCardConfig,
  type MetricCardLayoutIntent,
} from '@shared/metricCard';

const props = defineProps<{ element: EditorComponent }>();
const store = useDashboardEditorStore();
const vc = props.element.viewConfig!;
const activeKeys = ref(['data', 'format']);
const normalizedMetricCard = normalizeMetricCardConfig(vc as any);
vc.metricItems = normalizedMetricCard.metricItems;
vc.metricCardLayout = normalizedMetricCard.metricCardLayout;
const metricLayoutSelection = ref<MetricCardLayoutIntent>(normalizedMetricCard.requestedLayout);
const metricItems = computed(() => vc.metricItems || []);

const datasets = ref<any[]>([]);
const datasetsLoading = ref(false);
const fieldsLoading = ref(false);
const allFields = ref<Array<{ label: string; value: string; type: string; tableName: string | null }>>([]);
const tables = ref<string[]>([]);
const metricField = ref(vc.yFields?.[0] || '');

const filteredNumericFields = computed(() =>
  allFields.value.filter(f =>
    ['number', 'int', 'float', 'double', 'decimal', 'bigint', 'integer', 'numeric'].includes(f.type.toLowerCase())
  )
);

function extractTables(fields: Array<{ tableName: string | null }>): string[] {
  return [...new Set(fields.map(f => f.tableName).filter(Boolean))] as string[];
}

async function loadFields(datasetId: string) {
  fieldsLoading.value = true;
  try {
    const fieldList = await getDatasetFields(datasetId);
    const mapped = fieldList.map((f: any) => ({
      label: f.name || f.businessFieldName || f.businessFieldCode || f.physicalFieldName,
      value: f.code || f.businessFieldCode || f.physicalFieldName,
      type: f.type || f.fieldType || 'string',
      tableName: f.sourceTableName || null,
    }));
    allFields.value = mapped;
    tables.value = extractTables(mapped);
    if (tables.value.length === 1 && !(vc as any).sourceTableName) {
      (vc as any).sourceTableName = tables.value[0];
    }
  } catch {
    allFields.value = [];
    tables.value = [];
  } finally {
    fieldsLoading.value = false;
  }
}

async function onDatasetChange(datasetId: string) {
  onChange();
  metricField.value = '';
  vc.yFields = [];
  (vc as any).sourceTableName = '';
  if (!datasetId) { allFields.value = []; tables.value = []; return; }
  await loadFields(datasetId);
}

function onTableChange(_tableName: string) {
  onChange();
}

function onMetricFieldChange(field: string) {
  vc.yFields = field ? [field] : [];
  onChange();
}

function onMetricLayoutChange(layout: MetricCardLayoutIntent) {
  metricLayoutSelection.value = layout;
  (vc as any).metricCardSchemaVersion = 2;
  vc.metricCardLayout = layout;
  onChange();
}

onMounted(async () => {
  datasetsLoading.value = true;
  try { datasets.value = await getDashboardDatasets(); } catch {}
  finally { datasetsLoading.value = false; }
  if (vc.datasetId) loadFields(vc.datasetId);
});

function onChange() { store.recordSnapshot(); }
</script>

<style scoped>
.metriccard-attr :deep(.ant-collapse-header) { font-weight: 600; font-size: 13px; padding: 8px 12px !important; }
.metriccard-attr :deep(.ant-collapse-content-box) { padding: 8px 12px !important; }
.metriccard-attr :deep(.ant-form-item) { margin-bottom: 10px; }
.metriccard-attr :deep(.ant-form-item-label) { padding-bottom: 2px; }
.metriccard-attr :deep(.ant-form-item-label > label) { font-size: 12px; }
.metric-source-tip { margin-bottom: 12px; }
.metric-item-list { display: grid; gap: 8px; }
.metric-item-summary { padding: 9px; border: 1px solid #e7ebf2; border-radius: 8px; background: #fafbfd; color: #687386; font-size: 11px; line-height: 18px; }
.metric-item-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; color: #26324a; }
.metric-item-head strong { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.metric-item-head span { flex-shrink: 0; color: #8a96a8; font-size: 10px; }
.metric-rule-summary { color: #0f766e; }
</style>
