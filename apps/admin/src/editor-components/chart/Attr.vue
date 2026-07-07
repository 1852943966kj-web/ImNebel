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
              <div v-if="vc.xField?.length" class="inherited-row"><span class="inherited-label">维度</span><span><a-tag v-for="xf in vc.xField" :key="xf" color="blue" style="margin:1px">{{ xf }}</a-tag></span></div>
              <div v-if="comboBarFieldItems.length" class="inherited-row"><span class="inherited-label">柱状指标</span><span><a-tag v-for="(yf, idx) in comboBarFieldItems" :key="'bar-' + idx" color="green" style="margin:1px">{{ formatMeasureTag(yf) }}</a-tag></span></div>
              <div v-if="comboLineFieldItems.length" class="inherited-row"><span class="inherited-label">折线指标</span><span><a-tag v-for="(yf, idx) in comboLineFieldItems" :key="'line-' + idx" color="orange" style="margin:1px">{{ formatMeasureTag(yf) }}</a-tag></span></div>
              <div v-if="!comboBarFieldItems.length && !comboLineFieldItems.length && yFieldItems.length" class="inherited-row"><span class="inherited-label">指标</span><span><a-tag v-for="(yf, idx) in yFieldItems" :key="idx" color="blue" style="margin:1px">{{ formatMeasureTag(yf) }}</a-tag></span></div>
              <div v-if="(vc as any).tableFields?.length" class="inherited-row"><span class="inherited-label">字段</span><span><a-tag v-for="field in (vc as any).tableFields" :key="field" color="blue" style="margin:1px">{{ field }}</a-tag></span></div>
              <div class="inherited-row"><span class="inherited-label">图表类型</span><a-tag color="blue">{{ vc.chartType }}</a-tag></div>
            </div>
          </template>
          <a-empty v-else description="请关联分析表图表以获取数据" :image="false" style="padding:20px 0;" />
        </a-form>
      </a-collapse-panel>

      <!-- 样式 -->
      <a-collapse-panel key="style" header="图表设置">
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
              <a-select-option v-for="f in effectiveYFields" :key="fieldCode(f)" :value="fieldCode(f)">{{ fieldLabel(fieldCode(f)) }}</a-select-option>
            </a-select>
          </a-form-item>
          <a-form-item v-if="vc.chartType === 'bar' || vc.chartType === 'combo'" label="柱形间距">
            <a-space direction="vertical" style="width:100%">
              <a-input-number :value="percentToNumber(vc.barGap, 30)" :min="-100" :max="100" addon-after="%" style="width:100%" @change="setBarGapPercent" />
              <a-input-number :value="percentToNumber(vc.barCategoryGap, 20)" :min="0" :max="80" addon-after="%" style="width:100%" @change="setBarCategoryGapPercent" />
            </a-space>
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
          <a-form-item v-if="vc.showLabel" label="标签密度">
            <a-select v-model:value="vc.labelDensity" @change="onChange">
              <a-select-option value="auto">自动避让</a-select-option>
              <a-select-option value="all">全部显示</a-select-option>
              <a-select-option value="none">关闭</a-select-option>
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

      <!-- 交互 -->
      <a-collapse-panel key="interaction" header="交互">
        <a-form layout="vertical" size="small">
          <a-form-item label="点击联动">
            <a-switch v-model:checked="vc.clickLinkage!.enabled" @change="onInteractionChange" />
          </a-form-item>
          <template v-if="vc.clickLinkage?.enabled">
            <a-form-item label="点击字段">
              <a-select v-model:value="vc.clickLinkage!.sourceField" allow-clear placeholder="默认横轴字段" @change="onInteractionChange">
                <a-select-option v-for="f in filteredFields" :key="f.value" :value="f.value">{{ f.label }}</a-select-option>
              </a-select>
            </a-form-item>
            <a-form-item label="影响图表">
              <a-select v-model:value="clickTargetIds" mode="multiple" placeholder="默认影响当前页其他图表" @change="onInteractionChange">
                <a-select-option v-for="chart in interactionTargetCharts" :key="chart.id" :value="chart.id">
                  {{ chart.viewConfig?.title || chart.label || chart.id }}
                </a-select-option>
              </a-select>
            </a-form-item>
            <div v-if="vc.clickLinkage!.targets.length" class="interaction-target-list">
              <div v-for="target in vc.clickLinkage!.targets" :key="target.componentId" class="interaction-target-row">
                <span class="interaction-target-name">{{ targetChartLabel(target.componentId) }}</span>
                <a-select v-model:value="target.targetField" size="small" placeholder="目标字段" @change="onInteractionChange">
                  <a-select-option v-for="f in filteredFields" :key="f.value" :value="f.value">{{ f.label }}</a-select-option>
                </a-select>
              </div>
            </div>
          </template>

          <a-form-item label="下钻">
            <a-switch v-model:checked="vc.drilldown!.enabled" @change="onInteractionChange" />
          </a-form-item>
          <template v-if="vc.drilldown?.enabled">
            <div class="drill-level-list">
              <div v-for="(level, idx) in vc.drilldown!.levels" :key="idx" class="drill-level-row">
                <a-select v-model:value="level.field" size="small" placeholder="层级字段" @change="onInteractionChange">
                  <a-select-option v-for="f in filteredFields" :key="f.value" :value="f.value">{{ f.label }}</a-select-option>
                </a-select>
                <a-input v-model:value="level.label" size="small" placeholder="显示名称" @change="onInteractionChange" />
                <a-select v-model:value="level.granularity" size="small" @change="onInteractionChange">
                  <a-select-option value="none">普通</a-select-option>
                  <a-select-option value="year">年</a-select-option>
                  <a-select-option value="quarter">季度</a-select-option>
                  <a-select-option value="month">月</a-select-option>
                  <a-select-option value="day">日</a-select-option>
                </a-select>
                <a-button size="small" type="text" danger @click="removeDrillLevel(idx)">
                  <DeleteOutlined />
                </a-button>
              </div>
            </div>
            <a-button size="small" block @click="addDrillLevel">
              <PlusOutlined /> 添加下钻层级
            </a-button>
          </template>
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
import { extractChartStepsFromFlowConfig } from "@/utils/analysisFlow";
import type { EditorComponent } from "@/types/dashboard-center";
import type { DatasetField } from "@/types/data-center";
import { chartMeasuresForQuery, normalizeChartViewConfig } from "@shared/chartConfig";

interface FieldOption {
  label: string;
  value: string;
  type: string;
  tableName: string | null;
}

interface YFieldItem {
  field: string;
  displayName?: string;
  aggregation: string;
  metricKind?: 'value' | 'ratio';
  numeratorField?: string;
  denominatorField?: string;
  numeratorAggregation?: string;
  denominatorAggregation?: string;
  ratioMultiplier?: number;
  color?: string;
  colorOpacity?: number;
  unit?: string;
  unitSuffix?: string;
  decimalPlaces?: number;
  labelDensity?: 'auto' | 'all' | 'none';
}

function normalizeAnalysisChartConfig(cfg: any) {
  const roles = cfg.roles || {};
  const chartType = cfg.chartType || "bar";
  const axisChartTypes = ["bar", "line", "horizontalBar", "combo"];
  const toMeasure = (y: any) => {
    if (!y) return null;
    if (typeof y === "string") return { field: y, aggregation: "SUM" };
    if (!y.field) return null;
    return {
      field: y.field,
      displayName: y.displayName,
      aggregation: y.aggregation || "SUM",
      metricKind: y.metricKind,
      numeratorField: y.numeratorField,
      denominatorField: y.denominatorField,
      numeratorAggregation: y.numeratorAggregation,
      denominatorAggregation: y.denominatorAggregation,
      ratioMultiplier: y.ratioMultiplier,
      color: y.color,
      colorOpacity: y.colorOpacity,
      unit: y.unit,
      unitSuffix: y.unitSuffix,
      decimalPlaces: y.decimalPlaces,
      labelDensity: y.labelDensity,
    };
  };
  const oldYFields = (cfg.yFields || []).map(toMeasure).filter(Boolean);
  let xField: string[] = [];
  let yFields: any[] = [];
  let barMeasures: any[] = [];
  let lineMeasures: any[] = [];
  let tableFields: string[] = [];
  if (axisChartTypes.includes(chartType)) {
    xField = roles.dimension ? [roles.dimension] : (Array.isArray(cfg.xField) ? cfg.xField : (cfg.xField ? [cfg.xField] : []));
    if (chartType === "combo") {
      const normalized = normalizeChartViewConfig({
        chartType,
        xField,
        yFields: ((roles.measures || []).length > 0 ? roles.measures : oldYFields).map(toMeasure).filter(Boolean),
        barMeasures: (roles.barMeasures || cfg.barMeasures || []).map(toMeasure).filter(Boolean),
        lineMeasures: (roles.lineMeasures || cfg.lineMeasures || []).map(toMeasure).filter(Boolean),
        barGap: cfg.barGap,
        barCategoryGap: cfg.barCategoryGap,
        xAxisName: cfg.xAxisName,
        leftYAxisName: cfg.leftYAxisName,
        rightYAxisName: cfg.rightYAxisName,
      });
      barMeasures = normalized.barMeasures;
      lineMeasures = normalized.lineMeasures;
      yFields = normalized.yFields;
    } else {
      yFields = (roles.measures || []).map(toMeasure).filter(Boolean);
    }
  } else if (chartType === "pie") {
    xField = roles.category ? [roles.category] : (Array.isArray(cfg.xField) ? cfg.xField : (cfg.xField ? [cfg.xField] : []));
    yFields = [toMeasure(roles.value)].filter(Boolean);
  } else if (chartType === "metricCard" || chartType === "gauge" || chartType === "gaugeFull") {
    yFields = [toMeasure(roles.currentValue), toMeasure(roles.targetValue)].filter(Boolean);
  } else if (chartType === "table") {
    tableFields = Array.isArray(roles.tableFields) ? roles.tableFields.filter(Boolean) : [];
  }
  if (yFields.length === 0) yFields = oldYFields;
  if (tableFields.length === 0 && chartType === "table") {
    tableFields = [...xField, ...yFields.map((y: any) => y.field)].filter(Boolean);
  }
  return {
    chartType,
    xField,
    yFields,
    barMeasures,
    lineMeasures,
    tableFields,
    barGap: cfg.barGap ?? "30%",
    barCategoryGap: cfg.barCategoryGap ?? "20%",
    labelDensity: cfg.labelDensity ?? "auto",
    xAxisName: cfg.xAxisName || "",
    leftYAxisName: cfg.leftYAxisName || "",
    rightYAxisName: cfg.rightYAxisName || "",
  };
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
    const resp = await get<any>('/api/admin/analysis-tables?pageNo=1&pageSize=100');
    const tables = resp.list || [];
    const options: Array<{ value: string; label: string }> = [];
    for (const t of tables) {
      const detail = await get<any>('/api/admin/analysis-tables/' + t.id);
      const chartSteps = extractChartStepsFromFlowConfig(detail.flowConfig || []);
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
    vcAny.inputNodeId = undefined;
    vcAny.chartInputNodeId = undefined;
    vcAny.xField = [];
    vcAny.yFields = [];
    vcAny.barMeasures = [];
    vcAny.lineMeasures = [];
    vcAny.tableFields = [];
    vcAny.yAggregations = {};
    yFieldItems.value = [];
    onChange();
    return;
  }
  const [analysisTableId, stepId] = val.split('::');
  try {
    const { get } = await import('@/utils/request');
    const detail = await get<any>('/api/admin/analysis-tables/' + analysisTableId);
    const chartSteps = extractChartStepsFromFlowConfig(detail.flowConfig || []);
    const step = chartSteps.find((s: any) => s.stepId === stepId);
    if (!step || !step.config) return;
    const cfg = step.config;
    const vcAny = vc.value as any;
    vcAny.analysisTableId = analysisTableId;
    vcAny.analysisStepId = stepId;
    vcAny.datasetId = detail.datasetId;
    vcAny.inputNodeId = step.inputNodeId || undefined;
    vcAny.chartInputNodeId = step.inputNodeId || undefined;
    vcAny.sourceTableName = cfg.sourceTableName || '';
    const normalized = normalizeAnalysisChartConfig(cfg);
    vcAny.chartType = normalized.chartType;
    vcAny.xField = normalized.xField;
    vcAny.tableFields = normalized.tableFields;
    vcAny.barMeasures = normalized.barMeasures;
    vcAny.lineMeasures = normalized.lineMeasures;
    vcAny.xAxisName = normalized.xAxisName;
    vcAny.leftYAxisName = normalized.leftYAxisName;
    vcAny.rightYAxisName = normalized.rightYAxisName;
    vcAny.barGap = normalized.barGap;
    vcAny.barCategoryGap = normalized.barCategoryGap;
    vcAny.labelDensity = normalized.labelDensity;
    var rawYFields = normalized.yFields;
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
      return {
        field: y.field,
        displayName: y.displayName,
        aggregation: y.aggregation || "SUM",
        metricKind: y.metricKind,
        numeratorField: y.numeratorField,
        denominatorField: y.denominatorField,
        numeratorAggregation: y.numeratorAggregation,
        denominatorAggregation: y.denominatorAggregation,
        ratioMultiplier: y.ratioMultiplier,
        color: y.color,
        colorOpacity: y.colorOpacity,
        unit: y.unit,
        unitSuffix: y.unitSuffix,
        decimalPlaces: y.decimalPlaces,
        labelDensity: y.labelDensity,
      };
    });
    vcAny.yAggregations = yAggs;
    vcAny.sortDirection = cfg.sortOrder !== "none" ? cfg.sortOrder : "";
    vcAny.sortField = rawYFields.length > 0
      ? (typeof rawYFields[0] === "string" ? rawYFields[0] : rawYFields[0].field)
      : (normalized.xField[0] || normalized.tableFields[0] || "");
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
  const viewConfig = props.element.viewConfig as any;
  if (!viewConfig.clickLinkage) {
    viewConfig.clickLinkage = { enabled: false, sourceField: "", mode: "single", targets: [] };
  }
  if (!viewConfig.drilldown) {
    viewConfig.drilldown = { enabled: false, levels: [] };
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

const effectiveYFields = computed(() => chartMeasuresForQuery(vc.value as any));
const comboBarFieldItems = computed(() => ((vc.value as any).barMeasures || []).map((item: any) => typeof item === "string" ? { field: item, aggregation: "SUM" } : item).filter((item: any) => item && item.field));
const comboLineFieldItems = computed(() => ((vc.value as any).lineMeasures || []).map((item: any) => typeof item === "string" ? { field: item, aggregation: "SUM" } : item).filter((item: any) => item && item.field));

function fieldCode(field: any): string {
  return typeof field === "string" ? field : field?.field || "";
}

function fieldLabel(code: string) { return allFields.value.find(f => f.value === code)?.["label"] || code; }

function formatMeasureTag(yf: YFieldItem) {
  return yf.field + '(' + yf.aggregation + ')' + (yf.unit ? ' ' + yf.unit : '') + (yf.unitSuffix ? ' / ' + yf.unitSuffix : '') + (yf.decimalPlaces != null ? ' .' + yf.decimalPlaces : '');
}

function percentToNumber(value: string | number | undefined | null, fallback: number): number {
  const numeric = Number(String(value ?? '').replace('%', ''));
  return Number.isFinite(numeric) ? numeric : fallback;
}

function setPercentConfig(key: 'barGap' | 'barCategoryGap', value: unknown, min: number, max: number) {
  const raw = Number(value);
  const safe = Number.isFinite(raw) ? Math.max(min, Math.min(max, raw)) : key === 'barGap' ? 30 : 20;
  (vc.value as any)[key] = safe + '%';
  onChange();
}

function setBarGapPercent(value: unknown) {
  setPercentConfig('barGap', value, -100, 100);
}

function setBarCategoryGapPercent(value: unknown) {
  setPercentConfig('barCategoryGap', value, 0, 80);
}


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
      displayName: f.displayName || undefined,
      unit: f.unit || undefined,
      unitSuffix: f.unitSuffix || undefined,
      decimalPlaces: f.decimalPlaces ?? undefined,
    };
  });
}

function syncYFieldItemsToConfig() {
  const items = yFieldItems.value;
  vc.value.yFields = items.map((i) => ({
    field: i.field,
    displayName: i.displayName || undefined,
    aggregation: i.aggregation,
    color: i.color || undefined,
    unit: i.unit || undefined,
    unitSuffix: i.unitSuffix || undefined,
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

const interactionTargetCharts = computed(() =>
  store.componentData.filter((component) => {
    if (component.id === props.element.id) return false;
    if (component.innerType !== "chart" && component.innerType !== "metricCard") return false;
    return (component.pageId || "page_1") === (props.element.pageId || "page_1");
  })
);

const clickTargetIds = computed<string[]>({
  get: () => ((vc.value.clickLinkage as any)?.targets || []).map((target: any) => target.componentId).filter(Boolean),
  set: (ids: string[]) => {
    const sourceField = (vc.value.clickLinkage as any)?.sourceField || vc.value.xField?.[0] || "";
    (vc.value.clickLinkage as any).targets = (ids || []).map((id) => {
      const old = ((vc.value.clickLinkage as any).targets || []).find((target: any) => target.componentId === id);
      return { componentId: id, targetField: old?.targetField || sourceField };
    });
  },
});

function targetChartLabel(componentId: string) {
  const chart = interactionTargetCharts.value.find((component) => component.id === componentId || component.componentCode === componentId);
  return chart?.viewConfig?.title || chart?.label || componentId;
}

function onInteractionChange() {
  const linkage = vc.value.clickLinkage as any;
  if (linkage && !linkage.mode) linkage.mode = "single";
  onChange();
}

function addDrillLevel() {
  const firstField = filteredFields.value[0]?.value || "";
  (vc.value.drilldown as any).levels.push({ field: firstField, label: firstField || "层级", granularity: "none" });
  onInteractionChange();
}

function removeDrillLevel(index: number) {
  (vc.value.drilldown as any).levels.splice(index, 1);
  onInteractionChange();
}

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
  const validYFields = (vc.value.yFields || [])
    .map((f: any) => (typeof f === "string" ? f : f.field))
    .filter((f: string) => validFields.has(f));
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
      tableName: f.sourceTableName || f.sourceTable || null,
    })).filter((field) => !!field.value);
    const seen = new Set<string>();
    const deduped = mapped.filter((field) => {
      if (seen.has(field.value)) return false;
      seen.add(field.value);
      return true;
    });
    allFields.value = deduped;
    tables.value = extractTables(deduped);
    if (!atId && tables.value.length === 1) (vc.value as any).sourceTableName = tables.value[0];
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
.interaction-target-list,
.drill-level-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 8px;
}
.interaction-target-row,
.drill-level-row {
  display: grid;
  grid-template-columns: minmax(64px, 0.8fr) minmax(0, 1.2fr);
  gap: 6px;
  align-items: center;
}
.drill-level-row {
  grid-template-columns: minmax(0, 1.1fr) minmax(0, 0.9fr) 76px 28px;
}
.interaction-target-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #595959;
  font-size: 12px;
}
</style>
