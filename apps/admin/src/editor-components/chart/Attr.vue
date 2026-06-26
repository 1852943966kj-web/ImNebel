<template>
  <div class="chart-attr">
    <a-collapse v-model:activeKey="activeKeys" :bordered="false">
      <!-- 数据配置 -->
      <a-collapse-panel key="data" header="数据">
        <a-form layout="vertical" size="small">
          <a-form-item label="图表名称">
            <a-input v-model:value="vc.title" @change="onChange" placeholder="输入图表名称" />
          </a-form-item>

          <a-form-item label="数据来源">
            <a-select v-model:value="linkedAnalysisId" placeholder="选择分析表图表" @change="onLinkAnalysisChange" :loading="analysisTablesLoading" allow-clear>
              <a-select-option v-for="at in analysisTableOptions" :key="at.value" :value="at.value">
                {{ at.label }}
              </a-select-option>
            </a-select>
          </a-form-item>

          <a-alert v-if="isInherited" type="info" :show-icon="false" style="margin-bottom:8px;">
            <template #message>
              <div style="font-size:12px;">数据定义来自分析表，下方为只读展示</div>
            </template>
          </a-alert>

          <template v-if="isInherited">
            <div class="inherited-fields">
              <div class="inherited-row"><span class="inherited-label">数据集</span><a-tag color="blue">{{ vc.datasetId || '-' }}</a-tag></div>
              <div class="inherited-row"><span class="inherited-label">数据表</span><a-tag color="blue">{{ (vc as any).sourceTableName || '-' }}</a-tag></div>
              <div class="inherited-row"><span class="inherited-label">X轴</span><span><a-tag v-for="xf in vc.xField" :key="xf" color="blue" style="margin:1px">{{ xf }}</a-tag></span></div>
              <div class="inherited-row"><span class="inherited-label">Y轴</span><span><a-tag v-for="(yf, idx) in yFieldItems" :key="idx" color="blue" style="margin:1px">{{ yf.field + '(' + yf.aggregation + ')' + (yf.unit ? ' ' + yf.unit : '') + (yf.decimalPlaces != null ? ' .' + yf.decimalPlaces : '') }}</a-tag></span></div>
              <div class="inherited-row"><span class="inherited-label">图表类型</span><a-tag color="blue">{{ vc.chartType }}</a-tag></div>
            </div>
          </template>
          <a-empty v-else description="请关联分析表图表以获取数据" :image="false" style="padding:20px 0;" />
        </a-form>
      </a-collapse-panel>

      <!-- 样式 -->
      <a-collapse-panel key="style" header="样式">
        <a-form layout="vertical" size="small">
          <a-form-item label="图表类型">
            <a-tag :color="chartTypeColor">{{ chartTypeLabel }}</a-tag>
            <span v-if="!isInherited" style="font-size:11px;color:#999;margin-left:8px">(来自分析表定义)</span>
          </a-form-item>
          <a-form-item label="排序方式">
            <a-select v-model:value="vc.sortDirection" @change="onChange" allow-clear placeholder="默认">
              <a-select-option value="asc">升序</a-select-option>
              <a-select-option value="desc">降序</a-select-option>
            </a-select>
          </a-form-item>
          <a-form-item label="排序依据">
            <a-select v-model:value="vc.sortField" @change="onChange" allow-clear placeholder="默认第一个指标">
              <a-select-option v-for="f in effectiveYFields" :key="f" :value="f">{{ fieldLabel(f) }}</a-select-option>
            </a-select>
          </a-form-item>
        </a-form>
      </a-collapse-panel>

      <!-- 数据标签 -->
      <a-collapse-panel key="label" header="数据标签">
        <a-form layout="vertical" size="small">
          <a-form-item label="显示数据标签">
            <a-switch v-model:checked="vc.showLabel" @change="onChange" />
          </a-form-item>
          <a-form-item v-if="vc.showLabel" label="数值单位">
            <a-select v-model:value="vc.valueUnit" @change="onChange" placeholder="无">
              <a-select-option value="none">无</a-select-option>
              <a-select-option value="wan">万</a-select-option>
              <a-select-option value="yi">亿</a-select-option>
              <a-select-option value="auto">自动</a-select-option>
            </a-select>
          </a-form-item>
          <a-form-item v-if="vc.showLabel" label="小数位数">
            <a-input-number v-model:value="vc.decimalPlaces" :min="0" :max="4" @change="onChange" style="width:100%" />
          </a-form-item>
          <a-form-item v-if="vc.showLabel" label="前缀">
            <a-input v-model:value="vc.valuePrefix" @change="onChange" placeholder="如 ￥" />
          </a-form-item>
          <a-form-item v-if="vc.showLabel" label="后缀">
            <a-input v-model:value="vc.valueSuffix" @change="onChange" placeholder="如 元" />
          </a-form-item>
        </a-form>
      </a-collapse-panel>
    </a-collapse>
  </div>
</template>

<script setup lang="ts">


import { ref, computed, onMounted, watch } from "vue";
import { useRouter } from "vue-router";
import dayjs from "dayjs";
import { DeleteOutlined, PlusOutlined } from "@ant-design/icons-vue";
import { useDashboardEditorStore } from "@/stores/dashboardEditor";
import { getDashboardDatasets } from "@/services/dashboardCenter";
import { getDatasetFields } from "@/services/dataCenter";
import { getAnalysisFields } from "@/services/dashboardCenter";
import type { EditorComponent } from "@/types/dashboard-center";
import type { DatasetField } from "@/types/data-center";

interface FieldOption {
  label: string;
  value: string;
  type: string;
  tableName: string | null;
}

interface YFieldItem {
  field: string;
  aggregation: string;
  color?: string;
  unit?: string;
  decimalPlaces?: number;
}

const props = defineProps<{ element: EditorComponent }>();
const store = useDashboardEditorStore();
const activeKeys = ref<string[]>(["data","style"]);

// Analysis table link state
const linkedAnalysisId = ref<string | null>(null);
const analysisTablesLoading = ref(false);
const analysisTableOptions = ref<Array<{ value: string; label: string }>>([]);

async function loadAnalysisTableOptions() {
  analysisTablesLoading.value = true;
  try {
    const { get } = await import('@/utils/request');
    const resp = await get('/api/admin/analysis-tables?pageNo=1&pageSize=100');
    const tables = resp.list || [];
    const options: Array<{ value: string; label: string }> = [];
    for (const t of tables) {
      const detail = await get('/api/admin/analysis-tables/' + t.id);
      const flowConfig = detail.flowConfig || [];
      const chartSteps = (Array.isArray(flowConfig) ? flowConfig : []).filter((s: any) => s.stepType === 'chart');
      for (const step of chartSteps) {
        options.push({
          value: t.id + '::' + step.stepId,
          label: t.tableName + ' - ' + ((step.config || {}).title || '图表')
        });
      }
    }
    analysisTableOptions.value = options;
  } catch { /* ignore */ }
  finally { analysisTablesLoading.value = false; }
}

async function onLinkAnalysisChange(val: string | null) {
  if (!val) {
    var vcAny = vc.value as any;
    vcAny.analysisTableId = null;
    vcAny.analysisStepId = null;
    vcAny.datasetId = '';
    vcAny.sourceTableName = '';
    vcAny.xField = [];
    vcAny.yFields = [];
    vcAny.yAggregations = {};
    yFieldItems.value = [];
    onChange();
    return;
  }
  const [analysisTableId, stepId] = val.split('::');
  try {
    const { get } = await import('@/utils/request');
    const detail = await get('/api/admin/analysis-tables/' + analysisTableId);
    const flowConfig = detail.flowConfig || [];
    const step = (Array.isArray(flowConfig) ? flowConfig : []).find((s: any) => s.stepId === stepId);
    if (!step || !step.config) return;
    const cfg = step.config;
    const vcAny = vc.value as any;
    vcAny.analysisTableId = analysisTableId;
    vcAny.analysisStepId = stepId;
    vcAny.datasetId = detail.datasetId;
    vcAny.sourceTableName = detail.selectedTable || '';
    vcAny.chartType = cfg.chartType || 'bar';
    vcAny.xField = Array.isArray(cfg.xField) ? cfg.xField : (cfg.xField ? [cfg.xField] : []);
    var rawYFields = cfg.yFields || [];
    var yAggs: Record<string, string> = {};
    for (var y of rawYFields) {
      if (typeof y === "string") {
        yAggs[y] = "SUM";
      } else if (y && typeof y === "object") {
        yAggs[y.field] = y.aggregation || "SUM";
      }
    }
    vcAny.yFields = rawYFields.map((y: any) => {
      if (typeof y === "string") return { field: y, aggregation: "SUM" };
      return { field: y.field, aggregation: y.aggregation || "SUM", color: y.color, unit: y.unit, decimalPlaces: y.decimalPlaces };
    });
    vcAny.yAggregations = yAggs;
    vcAny.sortDirection = cfg.sortOrder !== "none" ? cfg.sortOrder : "";
    vcAny.sortField = rawYFields.length > 0
      ? (typeof rawYFields[0] === "string" ? rawYFields[0] : rawYFields[0].field)
      : (Array.isArray(cfg.xField) ? (cfg.xField[0] || "") : (cfg.xField || ""));
    vcAny.lineSmooth = cfg.lineSmooth !== false;
    vcAny.showLabel = cfg.showLabel || false;
    vcAny.valueUnit = cfg.valueUnit || "none";
    vcAny.decimalPlaces = cfg.decimalPlaces ?? 0;
    vcAny.valuePrefix = cfg.valuePrefix || "";
    vcAny.valueSuffix = cfg.valueSuffix || "";
    syncYFieldItemsFromConfig();
    // Load fields now that datasetId is set
    if (vc.value.datasetId) loadFields(vc.value.datasetId);
    onChange();
  } catch { /* ignore */ }
}

const isInherited = computed(() => !!(props.element.viewConfig as any)?.analysisTableId);

const vc = computed(() => {
  if (!props.element.viewConfig) {
    props.element.viewConfig = {
      datasetId: "",
      chartType: "bar",
      title: "图表",
      xField: [] as string[],
      yFields: [] as string[],
      legendField: "",
      aggregation: "SUM",
      filters: [],
      customStyle: {},
      sourceTableName: "",
    };
  }
  if (!("sourceTableName" in props.element.viewConfig!)) {
    (props.element.viewConfig as any).sourceTableName = "";
  }
  return props.element.viewConfig!;
});

const isPie = computed(() => vc.value.chartType === "pie");

const chartTypeLabel = computed(() => {
    const map: Record<string, string> = { bar: '柱状图', line: '折线图', pie: '饼图', scatter: '散点图', horizontalBar: '条形图', combo: '组合图', gauge: '进度环', gaugeFull: '仪表盘', metricCard: '指标卡', table: '表格' };
  return map[vc.value.chartType] || vc.value.chartType || '未知';
});
const chartTypeColor = computed(() => {
  const map: Record<string, string> = { bar: '#1677ff', line: '#52c41a', pie: '#fa8c16', scatter: '#722ed1' };
  return map[vc.value.chartType] || 'default';
});

const effectiveYFields = computed(() => vc.value.yFields || []);

function fieldLabel(code) { return allFields.value.find(f => f.value === code)?.["label"] || code; }


// Y字段项管理：从 yFields + yAggregations 重建
const yFieldItems = ref<YFieldItem[]>([]);

function syncYFieldItemsFromConfig() {
  const v = vc.value;
  const aggs = (v as any).yAggregations as Record<string, string> | undefined;
  yFieldItems.value = (v.yFields || []).map((f: any) => {
    if (typeof f === "string") {
      return { field: f, aggregation: aggs?.[f] || v.aggregation || "SUM" };
    }
    return {
      field: f.field || "",
      aggregation: f.aggregation || aggs?.[f.field] || v.aggregation || "SUM",
      color: f.color || undefined,
      unit: f.unit || undefined,
      decimalPlaces: f.decimalPlaces ?? undefined,
    };
  });
}

function syncYFieldItemsToConfig() {
  const items = yFieldItems.value;
  vc.value.yFields = items.map((i) => ({
    field: i.field,
    aggregation: i.aggregation,
    color: i.color || undefined,
    unit: i.unit || undefined,
    decimalPlaces: i.decimalPlaces ?? undefined,
  }));
  const aggMap: Record<string, string> = {};
  items.forEach((i) => (aggMap[i.field] = i.aggregation));
  (vc.value as any).yAggregations = aggMap;
}

function addYField() {
  yFieldItems.value.push({ field: "", aggregation: vc.value.aggregation || "SUM" });
}

function removeYField(idx: number) {
  yFieldItems.value.splice(idx, 1);
  syncYFieldItemsToConfig();
  onChange();
}

function onYFieldChange() {
  syncYFieldItemsToConfig();
  onChange();
}

// 初始化 Y 字段项（仅响应外部变化，内部同步时不触发回写）
var _syncingYFields = false;
watch(
  () => [vc.value.yFields, vc.value.aggregation],
  () => {
    if (_syncingYFields) return;
    syncYFieldItemsFromConfig();
  },
  { immediate: true }
);

function extractTables(fields: FieldOption[]): string[] {
  const set = new Set<string>();
  for (const f of fields) if (f.tableName) set.add(f.tableName);
  return [...set].sort();
}

const filteredFields = computed(() => {
  const table = (vc.value as any).sourceTableName as string;
  if (!table) return allFields.value;
  return allFields.value.filter((f) => f.tableName === table);
});

const filteredNumericFields = computed(() =>
  filteredFields.value.filter((f) =>
    ["number", "int", "float", "double", "decimal", "bigint", "integer", "numeric"].includes(
      f.type.toLowerCase()
    )
  )
);

const datasetsLoading = ref(false);
const fieldsLoading = ref(false);
const datasets = ref<Array<{ id: string; datasetName: string }>>([]);
const allFields = ref<FieldOption[]>([]);
const tables = ref<string[]>([]);

interface DatasetProfile {
  tableCount: number;
  totalRows: number;
  dateRange: string;
}
const datasetProfile = ref<DatasetProfile | null>(null);

// Analysis table sync
const analysisTableInfo = ref<{ tableName: string; updatedAt: string } | null>(null);
const refreshingAnalysis = ref(false);

async function loadAnalysisTableInfo(atId: string) {
  try {
    const { get } = await import('@/utils/request');
    const detail = await get<any>('/api/admin/analysis-tables/' + atId);
    analysisTableInfo.value = {
      tableName: detail.tableName || detail.tableCode,
      updatedAt: detail.updatedAt ? dayjs(detail.updatedAt).format('YYYY-MM-DD HH:mm') : '未知',
    };
  } catch { analysisTableInfo.value = null; }
}

async function handleRefreshAnalysis() {
  refreshingAnalysis.value = true;
  try {
    await loadAnalysisTableInfo((vc.value as any).analysisTableId);
    // Trigger chart re-fetch by touching _renderTick
    (vc.value as any)._renderTick = ((vc.value as any)._renderTick || 0) + 1;
    store.recordSnapshot();
  } finally { refreshingAnalysis.value = false; }
}

const router = useRouter();

function goToDatasetDetail() {
  if (vc.value.datasetId) router.push("/data-center/datasets/" + vc.value.datasetId);
}

async function loadDatasetProfile(datasetId: string) {
  try {
    const { getDatasetPreview, queryDataset } = await import("@/services/dataCenter");
    const preview = await getDatasetPreview(datasetId);
    const tables = preview.tables || [];
    let totalRows = 0;
    for (const t of tables) {
      try {
        const qr = await queryDataset(datasetId, {
          tableName: t,
          dimensions: [],
          measures: [],
          limit: 1,
        });
        totalRows += qr.total || 0;
      } catch {
        /* skip */
      }
    }
    let dateRange = "";
    try {
      const fields = await getDatasetFields(datasetId);
      const dateField = fields.find((f: any) => {
        const t = (f.fieldType || "").toLowerCase();
        return ["date", "datetime", "timestamp"].includes(t);
      });
      if (dateField && tables.length > 0) {
        const qr = await queryDataset(datasetId, {
          tableName: dateField.sourceTableName || tables[0],
          dimensions: [dateField.businessFieldCode || dateField.physicalFieldName],
          measures: [],
          limit: 10000,
        });
        const vals = (qr.rows || [])
          .map((r: any) => r[dateField.businessFieldCode || dateField.physicalFieldName])
          .filter(Boolean)
          .sort();
        if (vals.length > 0) {
          dateRange =
            dayjs(vals[0]).format("YYYY-MM-DD") +
            " ~ " +
            dayjs(vals[vals.length - 1]).format("YYYY-MM-DD");
        }
      }
    } catch {
      /* skip */
    }
    datasetProfile.value = { tableCount: tables.length, totalRows, dateRange };
  } catch {
    datasetProfile.value = null;
  }
}

onMounted(async () => {
  loadAnalysisTableOptions();
  if ((props.element.viewConfig as any)?.analysisTableId) {
    linkedAnalysisId.value = (props.element.viewConfig as any).analysisTableId + '::' + ((props.element.viewConfig as any).analysisStepId || '');
  }

  datasetsLoading.value = true;
  try {
    datasets.value = await getDashboardDatasets();
  } catch {
    /* ignore */
  } finally {
    datasetsLoading.value = false;
  }
  if (vc.value.datasetId) {
    await loadFields(vc.value.datasetId);
    loadDatasetProfile(vc.value.datasetId);
    if ((vc.value as any).analysisTableId) loadAnalysisTableInfo((vc.value as any).analysisTableId);
  }
});

async function onDatasetChange(datasetId: string) {
  onChange();
  (vc.value as any).sourceTableName = "";
  vc.value.xField = [];
  vc.value.yFields = [];
  yFieldItems.value = [];
  datasetProfile.value = null;
  if (!datasetId) {
    allFields.value = [];
    tables.value = [];
    return;
  }
  await loadFields(datasetId);
  loadDatasetProfile(datasetId);
}

function onTableChange(_tableName: string) {
  const validFields = new Set(filteredFields.value.map((f) => f.value));
  vc.value.xField = (vc.value.xField || []).filter((f: string) => validFields.has(f));
  const validYFields = (vc.value.yFields || []).filter((f: string) => validFields.has(f));
  vc.value.yFields = validYFields;
  const aggs = (vc.value as any).yAggregations as Record<string, string> | undefined;
  yFieldItems.value = validYFields.map((f: string) => ({
    field: f,
    aggregation: aggs?.[f] || vc.value.aggregation || "SUM",
  }));
  const newAggs: Record<string, string> = {};
  for (const f of validYFields) {
    newAggs[f] = aggs?.[f] || vc.value.aggregation || "SUM";
  }
  (vc.value as any).yAggregations = newAggs;
  onChange();
}

async function loadFields(datasetId: string) {
  fieldsLoading.value = true;
  try {
    const atId = (vc.value as any).analysisTableId;
    let fieldList: any[];
    if (atId) {
      const result = await getAnalysisFields(atId);
      fieldList = (result as any).fields || [];
    } else {
      fieldList = await getDatasetFields(datasetId);
    }
    const mapped: FieldOption[] = fieldList.map((f: any) => ({
      label: f.name || f.businessFieldName || f.businessFieldCode || f.physicalFieldName || f.code,
      value: f.code || f.businessFieldCode || f.physicalFieldName,
      type: f.type || f.fieldType || "string",
      tableName: f.sourceTableName || null,
    }));
    allFields.value = mapped;
    tables.value = extractTables(mapped);
    if (tables.value.length === 1) (vc.value as any).sourceTableName = tables.value[0];
  } catch {
    allFields.value = [];
    tables.value = [];
  } finally {
    fieldsLoading.value = false;
  }
}

// === 核心：onChange 同时记录快照 + 打标变更戳 ===
function onChange() {
  store.recordSnapshot();
  // 递增 renderTick，确保 Component.vue 的 queryFingerprint watch 能感知到变更
  (vc.value as any)._renderTick = ((vc.value as any)._renderTick || 0) + 1;
}


</script>

<style scoped>


.chart-attr :deep(.ant-collapse-header) {
  font-weight: 600;
}
.ds-profile {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  font-size: 12px;
}
.ds-profile-item {
  white-space: nowrap;
}
.y-field-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 6px;
}
.y-field-row {
  display: flex;
  gap: 4px;
  align-items: center;
}
.y-field-select {
  flex: 1;
  min-width: 0;
}
.y-agg-select {
  width: 85px;
  flex-shrink: 0;
}
.y-remove-btn {
  flex-shrink: 0;
  padding: 0 4px;
}
.y-add-btn {
  margin-top: 4px;
}
.field-hint {
  font-size: 12px;
  color: #bfbfbf;
  padding: 4px 0;
}


.inherited-fields { display: flex; flex-direction: column; gap: 6px; }
.inherited-row { display: flex; align-items: center; gap: 8px; font-size: 12px; }
.inherited-label { color: #8c8c8c; min-width: 40px; }
</style>
