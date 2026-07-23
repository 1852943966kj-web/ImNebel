<template>
  <div class="chart-attr">
    <a-collapse v-if="props.section !== 'animation'" v-model:activeKey="activeKeys" :bordered="false">
      <!-- 数据配置 -->
      <a-collapse-panel v-if="props.section === 'properties'" key="data" header="数据定义">
        <a-form layout="vertical" size="small">
          <a-form-item label="图表名称">
            <a-input v-model:value="vc.title" @change="onChange" placeholder="输入图表名称" />
          </a-form-item>

          <a-alert v-if="isInherited" type="info" :show-icon="false" style="margin-bottom:8px;">
            <template #message>
              <div style="font-size:12px;">数据定义由分析表锁定，下方仅展示来源、字段和指标；如需修改字段、聚合或公式，请回到分析表编辑器。</div>
            </template>
          </a-alert>

          <template v-if="isInherited">
            <div class="source-ref-card">
              <div class="source-ref-card__head">
                <strong>{{ sourceDisplayName }}</strong>
                <a-tag color="blue">analysisChart</a-tag>
              </div>
              <div class="source-ref-grid">
                <span>来源分析表</span><b>{{ sourceRef?.analysisTableId || (vc as any).analysisTableId || '-' }}</b>
                <span>图表资产</span><b>{{ sourceRef?.chartAssetId || (vc as any).chartAssetId || '-' }}</b>
                <span>分析步骤</span><b>{{ sourceRef?.analysisStepId || (vc as any).analysisStepId || '-' }}</b>
                <span>来源版本</span><b>{{ sourceRevision }}</b>
                <span>来源指纹</span><b>{{ sourceFingerprint }}</b>
              </div>
              <div class="source-ref-update-mode">
                <span>{{ dashboardOverrides.lockSourceRevision ? '锁定快照' : '跟随最新版' }}</span>
                <a-switch
                  size="small"
                  :checked="Boolean(dashboardOverrides.lockSourceRevision)"
                  checked-children="锁定"
                  un-checked-children="跟随"
                  @change="setLockSourceRevision"
                />
              </div>
            </div>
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
      <a-collapse-panel v-if="props.section === 'appearance'" key="style" header="图表外观">
        <a-form layout="vertical" size="small">
          <a-form-item label="图表类型">
            <a-tag :color="chartTypeColor">{{ chartTypeLabel }}</a-tag>
            <span v-if="!isInherited" style="font-size:11px;color:#999;margin-left:8px">(来自分析表定义)</span>
          </a-form-item>
          <a-form-item label="主题角色">
            <a-select :value="dashboardThemeRole" @change="setDashboardThemeRole">
              <a-select-option v-for="role in dashboardThemeRoleOptions" :key="role.value" :value="role.value">
                {{ role.label }}
              </a-select-option>
            </a-select>
          </a-form-item>
          <a-form-item v-if="!isInherited" label="排序方式">
            <a-select v-model:value="vc.sortDirection" @change="onChange" allow-clear placeholder="默认">
              <a-select-option value="asc">升序</a-select-option>
              <a-select-option value="desc">降序</a-select-option>
            </a-select>
          </a-form-item>
          <a-form-item v-if="!isInherited" label="排序依据">
            <a-select v-model:value="vc.sortField" @change="onChange" allow-clear placeholder="默认第一个指标">
              <a-select-option v-for="f in effectiveYFields" :key="fieldCode(f)" :value="fieldCode(f)">{{ fieldLabel(fieldCode(f)) }}</a-select-option>
            </a-select>
          </a-form-item>
          <template v-if="['bar', 'horizontalBar', 'combo'].includes(vc.chartType)">
            <a-form-item label="类目组间距">
              <a-input-number :value="percentToNumber(vc.barCategoryGap, 20)" :min="0" :max="80" addon-after="%" style="width:100%" @change="setBarCategoryGapPercent" />
            </a-form-item>
            <a-form-item label="组内系列间距">
              <a-input-number :value="percentToNumber(vc.barGap, 30)" :min="0" :max="100" addon-after="%" style="width:100%" @change="setBarGapPercent" />
            </a-form-item>
            <a-form-item label="柱宽模式">
              <a-segmented v-model:value="barWidthMode" :options="barWidthModeOptions" block />
            </a-form-item>
            <a-form-item v-if="barWidthMode === 'fixed'" label="最大柱宽">
              <a-input-number :value="barFixedWidth" :min="8" :max="96" addon-after="px" style="width:100%" @change="setBarFixedWidth" />
            </a-form-item>
          </template>
        </a-form>
      </a-collapse-panel>

      <!-- 数据标签 -->
      <a-collapse-panel v-if="props.section === 'appearance'" key="label" header="数据标签">
        <a-form layout="vertical" size="small">
          <a-form-item label="数值单位">
            <a-select v-model:value="vc.valueUnit" @change="onChange" placeholder="无">
              <a-select-option value="none">无</a-select-option>
              <a-select-option value="wan">万</a-select-option>
              <a-select-option value="yi">亿</a-select-option>
              <a-select-option value="auto">自动</a-select-option>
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
          <template v-if="vc.chartType === 'gauge' || vc.chartType === 'gaugeFull'">
            <a-form-item label="仪表显示内容">
              <a-select v-model:value="vc.gaugeDisplayMode" @change="onChange">
                <a-select-option value="value">原始值</a-select-option>
                <a-select-option value="percent">完成率</a-select-option>
                <a-select-option value="both">原始值 + 完成率</a-select-option>
              </a-select>
            </a-form-item>
            <a-form-item v-if="vc.gaugeDisplayMode !== 'value'" label="百分比标签">
              <a-input v-model:value="vc.gaugePercentLabel" @change="onChange" placeholder="如：完成率" />
            </a-form-item>
          </template>
        </a-form>
      </a-collapse-panel>

      <!-- 交互 -->
      <a-collapse-panel v-if="props.section === 'interaction'" key="interaction" header="图表交互">
        <a-form layout="vertical" size="small">
          <div class="config-flow-hint">
            <div class="flow-title">图表联动配置流程</div>
            <div class="flow-steps">选择点击字段 → 选择被影响图表 → 配置目标图接收字段</div>
          </div>
          <a-form-item label="点击联动">
            <a-switch v-model:checked="vc.clickLinkage!.enabled" @change="onInteractionChange" />
          </a-form-item>
          <a-button
            class="automatic-linkage-button"
            type="primary"
            ghost
            block
            :loading="fieldsLoading"
            @click="enableAutomaticClickLinkage"
          >一键启用同源图表联动</a-button>
          <div v-if="automaticLinkagePreview.candidates.length" class="automatic-linkage-preview">
            <div class="interaction-section-title">
              自动关系预览：{{ automaticLinkageReadyCount }} 个可联动，{{ automaticLinkageSkippedCount }} 个已跳过
            </div>
            <div
              v-for="candidate in automaticLinkagePreview.candidates"
              :key="'auto:' + candidate.componentId"
              class="automatic-linkage-row"
            >
              <span class="interaction-target-name">{{ candidate.title }}</span>
              <a-tag :color="candidate.status === 'ready' ? 'green' : 'default'">
                {{ candidate.status === 'ready' ? candidate.targetField : candidate.reason }}
              </a-tag>
            </div>
          </div>
          <template v-if="vc.clickLinkage?.enabled">
            <a-form-item label="1. 点击本图哪个字段触发联动">
              <a-select v-model:value="vc.clickLinkage!.sourceField" allow-clear placeholder="不选时默认使用横轴字段" @change="onManualInteractionChange">
                <a-select-option v-for="f in filteredFields" :key="f.value" :value="f.value">{{ f.label }}</a-select-option>
              </a-select>
            </a-form-item>
            <a-alert
              v-if="clickLinkageWarning"
              class="interaction-alert"
              type="warning"
              show-icon
              :message="clickLinkageWarning"
            />
            <a-form-item label="2. 点击后影响哪些图表">
              <a-select v-model:value="clickTargetIds" mode="multiple" placeholder="不选择时，默认影响当前页其他图表" @change="onManualInteractionChange">
                <a-select-option v-for="chart in interactionTargetCharts" :key="chart.id" :value="chart.id">
                  {{ chart.viewConfig?.title || chart.label || chart.id }}
                </a-select-option>
              </a-select>
            </a-form-item>
            <a-button
              class="field-mapping-button"
              block
              :disabled="clickTargetIds.length === 0"
              @click="openFieldMappingModal"
            >配置跨源字段映射</a-button>
            <div v-if="vc.clickLinkage!.targets.length" class="interaction-target-list">
              <div class="interaction-section-title">3. 每个目标图用哪个字段接收点击值</div>
              <div v-for="target in vc.clickLinkage!.targets" :key="target.componentId" class="interaction-target-row">
                <span class="interaction-target-name">{{ targetChartLabel(target.componentId) }}</span>
                <a-select
                  v-model:value="target.targetField"
                  size="small"
                  placeholder="目标字段"
                  :loading="linkageTargetFieldsLoading[target.componentId]"
                  :not-found-content="linkageTargetFieldsLoading[target.componentId] ? '加载目标字段中...' : '目标来源无可用字段'"
                  @change="onManualInteractionChange"
                >
                  <a-select-option v-for="f in fieldOptionsForLinkageTarget(target.componentId)" :key="target.componentId + ':' + f.value" :value="f.value">{{ f.label }}</a-select-option>
                </a-select>
              </div>
            </div>
            <a-alert
              v-if="missingClickTargetFields.length > 0"
              class="interaction-alert"
              type="error"
              show-icon
              :message="'有 ' + missingClickTargetFields.length + ' 个目标图表未配置接收字段，点击联动不会对这些图表生效。'"
            />
          </template>

          <a-form-item label="下钻">
            <a-switch v-model:checked="vc.drilldown!.enabled" @change="onInteractionChange" />
          </a-form-item>
          <template v-if="vc.drilldown?.enabled">
            <div class="interaction-section-title">下钻层级顺序</div>
            <a-alert
              v-if="invalidDrillLevels.length > 0"
              class="interaction-alert"
              type="warning"
              show-icon
              :message="'有 ' + invalidDrillLevels.length + ' 个下钻层级未配置字段，运行时会被忽略。'"
            />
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
    <div v-if="props.section === 'animation'" class="chart-animation-empty">
      当前图表暂无独立动画参数
    </div>
    <DashboardFieldMappingModal
      v-model:open="fieldMappingModalOpen"
      :source-component-id="sourceComponentId"
      :source-analysis-table-id="sourceAnalysisTableId"
      :source-input-node-id="sourceInputNodeId"
      :source-field="vc.clickLinkage?.sourceField"
      :source-fields="filteredFields"
      :targets="fieldMappingTargets"
      :initial-mappings="vc.clickLinkage?.targets || []"
      @save="saveFieldMappings"
    />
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
import { buildAutomaticClickLinkagePlan, filterFieldsForChartSource } from "@shared/dashboardFilterLinkage";
import { normalizeAnalysisChartDefinition } from "@sanqingqi/schemas";
import DashboardFieldMappingModal from "@/views/dashboard-center/DashboardFieldMappingModal.vue";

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
}

function normalizeAnalysisChartConfig(step: any, datasetId: string, analysisTableId: string) {
  const cfg = step.config || {};
  const roles = cfg.roles || {};
  const definition = normalizeAnalysisChartDefinition({
    analysisTableId,
    analysisStepId: step.stepId,
    datasetId,
    sourceRevision: step.sourceRevision,
    step,
  });
  const firstNonEmptyMeasureList = (...items: unknown[]) => {
    for (const item of items) {
      if (Array.isArray(item) && item.length > 0) return item;
    }
    return [];
  };
  const roleOrRootBarMeasures = roles.barMeasures || cfg.barMeasures;
  const roleOrRootLineMeasures = roles.lineMeasures || cfg.lineMeasures;
  const comboConfig = definition.chartType === "combo"
    ? normalizeChartViewConfig({
      chartType: "combo",
      xField: definition.xField,
      yFields: definition.yFields,
      barMeasures: firstNonEmptyMeasureList(roleOrRootBarMeasures, cfg.barMeasures, definition.barMeasures),
      lineMeasures: firstNonEmptyMeasureList(roleOrRootLineMeasures, cfg.lineMeasures, definition.lineMeasures),
    })
    : null;
  return {
    chartType: definition.chartType,
    xField: definition.xField,
    yFields: definition.yFields,
    barMeasures: comboConfig?.barMeasures || definition.barMeasures,
    lineMeasures: comboConfig?.lineMeasures || definition.lineMeasures,
    tableFields: definition.tableFields,
    barGap: cfg.barGap ?? "30%",
    barCategoryGap: cfg.barCategoryGap ?? "20%",
    showXAxisLabels: cfg.showXAxisLabels !== false,
    gaugeDisplayMode: cfg.gaugeDisplayMode || "value",
    gaugePercentLabel: cfg.gaugePercentLabel || "完成率",
    xAxisName: cfg.xAxisName || "",
    leftYAxisName: cfg.leftYAxisName || "",
    rightYAxisName: cfg.rightYAxisName || "",
  };
}

const props = defineProps<{
  element: EditorComponent;
  section?: 'properties' | 'appearance' | 'interaction' | 'animation';
}>();
const store = useDashboardEditorStore();
const activeKeys = ref<string[]>(["data", "style", "label", "interaction"]);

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
    vcAny.gaugeDisplayMode = "value";
    vcAny.gaugePercentLabel = "完成率";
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
    const normalized = normalizeAnalysisChartConfig(step, detail.datasetId, analysisTableId);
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
    vcAny.showXAxisLabels = normalized.showXAxisLabels;
    vcAny.gaugeDisplayMode = normalized.gaugeDisplayMode;
    vcAny.gaugePercentLabel = normalized.gaugePercentLabel;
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
      };
    });
    vcAny.yAggregations = yAggs;
    delete vcAny.sortDirection;
    delete vcAny.sortField;
    vcAny.lineSmooth = cfg.lineSmooth !== false;
    vcAny.showLabel = cfg.showLabel !== false;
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

const sourceRef = computed(() => ((vc.value as any).sourceRef || null) as {
  kind?: string;
  analysisTableId?: string;
  analysisStepId?: string;
  chartAssetId?: string;
  sourceRevision?: string;
  sourceFingerprint?: string;
} | null);

const isInherited = computed(() => {
  const config = props.element.viewConfig as any;
  return Boolean(config?.sourceRef?.kind === 'analysisChart' || config?.analysisTableId);
});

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
      gaugeDisplayMode: "value",
      gaugePercentLabel: "完成率",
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
  if (!viewConfig.gaugeDisplayMode) {
    viewConfig.gaugeDisplayMode = "value";
  }
  if (!viewConfig.gaugePercentLabel) {
    viewConfig.gaugePercentLabel = "完成率";
  }
  if (viewConfig.chartType === 'horizontalBar' && typeof viewConfig.showXAxisLabels !== 'boolean') {
    viewConfig.showXAxisLabels = true;
  }
  return props.element.viewConfig!;
});

const cartesianChartTypes = new Set(['bar', 'horizontalBar', 'line', 'area', 'combo']);
const isCartesianChart = computed(() => cartesianChartTypes.has(vc.value.chartType));

const dashboardOverrides = computed(() => {
  const config = vc.value as any;
  if (!config.dashboardOverrides) {
    config.dashboardOverrides = {
      themeRole: config.dashboardVisualOverrides?.themeRole || config.chartSpecSnapshot?.visual?.themeRole || 'panel',
      lockSourceRevision: false,
    };
  }
  return config.dashboardOverrides as {
    titleOverride?: string;
    themeRole?: 'hero' | 'panel' | 'compact' | 'table' | 'metric';
    lockSourceRevision?: boolean;
    visual?: Record<string, unknown>;
  };
});

const sourceDisplayName = computed(() =>
  String((vc.value as any).sourceDisplayName || (vc.value as any).chartSpecSnapshot?.title || vc.value.title || '分析表图表资产')
);

const sourceRevision = computed(() =>
  String(sourceRef.value?.sourceRevision || (vc.value as any).sourceRevision || '-')
);

const sourceFingerprint = computed(() => {
  const fingerprint = String(sourceRef.value?.sourceFingerprint || (vc.value as any).sourceFingerprint || '-');
  if (fingerprint.length <= 28) return fingerprint;
  return fingerprint.slice(0, 18) + '...' + fingerprint.slice(-8);
});

const dashboardThemeRoleOptions = [
  { value: 'hero', label: '主视觉图表' },
  { value: 'panel', label: '常规面板' },
  { value: 'compact', label: '紧凑组件' },
  { value: 'table', label: '明细表格' },
  { value: 'metric', label: '指标卡' },
] as const;

const dashboardThemeRole = computed(() =>
  dashboardOverrides.value.themeRole
  || (vc.value as any).dashboardVisualOverrides?.themeRole
  || (vc.value as any).chartSpecSnapshot?.visual?.themeRole
  || 'panel'
);

function setLockSourceRevision(checked: boolean) {
  dashboardOverrides.value.lockSourceRevision = checked;
  onChange();
}

function setDashboardThemeRole(value: 'hero' | 'panel' | 'compact' | 'table' | 'metric') {
  dashboardOverrides.value.themeRole = value;
  (vc.value as any).dashboardVisualOverrides = {
    ...((vc.value as any).dashboardVisualOverrides || {}),
    themeRole: value,
  };
  onChange();
}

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
  setPercentConfig('barGap', value, 0, 100);
}

function setBarCategoryGapPercent(value: unknown) {
  setPercentConfig('barCategoryGap', value, 0, 80);
}

const barWidthModeOptions = [
  { value: "auto", label: "自动" },
  { value: "fixed", label: "固定" },
];

const barWidthMode = computed<'auto' | 'fixed'>({
  get() {
    const explicitMode = (vc.value as any).barWidthMode;
    if (explicitMode === 'auto' || explicitMode === 'fixed') return explicitMode;
    const configuredWidth = Number((vc.value as any).customStyle?.barMaxWidth);
    return Number.isFinite(configuredWidth) ? 'fixed' : 'auto';
  },
  set(mode) {
    const viewConfig = vc.value as any;
    viewConfig.customStyle = { ...(viewConfig.customStyle || {}) };
    viewConfig.barWidthMode = mode;
    if (mode === 'auto') {
      delete viewConfig.customStyle.barMaxWidth;
    } else {
      const configuredWidth = Number(viewConfig.customStyle.barMaxWidth);
      viewConfig.customStyle.barMaxWidth = Number.isFinite(configuredWidth)
        ? Math.max(8, Math.min(96, configuredWidth))
        : 24;
    }
    onChange();
  },
});

const barFixedWidth = computed(() => {
  const configuredWidth = Number((vc.value as any).customStyle?.barMaxWidth);
  return Number.isFinite(configuredWidth) ? Math.max(8, Math.min(96, configuredWidth)) : 24;
});

function setBarFixedWidth(value: unknown) {
  const viewConfig = vc.value as any;
  const numeric = Number(value);
  viewConfig.customStyle = { ...(viewConfig.customStyle || {}) };
  viewConfig.barWidthMode = 'fixed';
  viewConfig.customStyle.barMaxWidth = Number.isFinite(numeric)
    ? Math.max(8, Math.min(96, numeric))
    : 24;
  onChange();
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
      return {
        ...old,
        ...linkageTargetIdentity(id),
        componentId: id,
        targetComponentId: old?.targetComponentId || id,
        sourceComponentId: sourceComponentId.value,
        sourceAnalysisTableId: sourceAnalysisTableId.value,
        sourceInputNodeId: sourceInputNodeId.value,
        targetField: old?.targetField || sourceField,
        compatibilityStatus: old?.compatibilityStatus || 'unknown',
        explicit: old?.explicit === true,
      };
    });
    (ids || []).forEach((id) => { void loadLinkageTargetFields(id); });
  },
});

const fieldMappingModalOpen = ref(false);
const sourceComponentId = computed(() => componentKeys(props.element)[0] || String(props.element.id || props.element.componentCode || ''));
const sourceAnalysisTableId = computed(() => String((vc.value as any).analysisTableId || '').trim());
const sourceInputNodeId = computed(() => String((vc.value as any).inputNodeId || (vc.value as any).chartInputNodeId || '').trim());
const fieldMappingTargets = computed(() => clickTargetIds.value.map((componentId) => ({
  componentId,
  title: targetChartLabel(componentId),
  analysisTableId: linkageTargetIdentity(componentId).targetAnalysisTableId,
  inputNodeId: linkageTargetIdentity(componentId).targetInputNodeId,
  fields: fieldOptionsForLinkageTarget(componentId),
  loading: Boolean(linkageTargetFieldsLoading.value[componentId]),
})));

function openFieldMappingModal() {
  clickTargetIds.value.forEach((componentId) => { void loadLinkageTargetFields(componentId); });
  fieldMappingModalOpen.value = true;
}

function saveFieldMappings(value: {
  sourceField: string;
  sourceComponentId: string;
  sourceAnalysisTableId: string;
  sourceInputNodeId: string;
  targets: Array<{
    componentId: string;
    targetComponentId: string;
    targetField: string;
    targetAnalysisTableId: string;
    targetInputNodeId: string;
    compatibilityStatus: 'compatible' | 'invalid';
    invalidReason?: string;
    explicit: true;
  }>;
}) {
  const linkage = vc.value.clickLinkage as any;
  linkage.enabled = true;
  linkage.sourceField = value.sourceField;
  linkage.mode = 'single';
  linkage.targets = value.targets.map((target) => ({
    componentId: target.componentId,
    targetComponentId: target.targetComponentId || target.componentId,
    targetField: target.targetField,
    sourceComponentId: value.sourceComponentId || sourceComponentId.value,
    sourceAnalysisTableId: value.sourceAnalysisTableId || sourceAnalysisTableId.value,
    targetAnalysisTableId: target.targetAnalysisTableId || linkageTargetIdentity(target.componentId).targetAnalysisTableId,
    sourceInputNodeId: value.sourceInputNodeId || sourceInputNodeId.value,
    targetInputNodeId: target.targetInputNodeId || linkageTargetIdentity(target.componentId).targetInputNodeId,
    compatibilityStatus: target.compatibilityStatus,
    invalidReason: target.invalidReason,
    explicit: true,
  }));
  linkage.autoGenerated = false;
  delete linkage.autoDiscovery;
  onInteractionChange();
}

const missingClickTargetFields = computed(() =>
  ((vc.value.clickLinkage as any)?.targets || []).filter((target: any) => !String(target?.targetField || '').trim())
);

const clickLinkageWarning = computed(() => {
  if (!(vc.value.clickLinkage as any)?.enabled) return '';
  const sourceField = String((vc.value.clickLinkage as any)?.sourceField || vc.value.xField?.[0] || '').trim();
  if (!sourceField) return '请配置点击字段，或先为图表配置横轴字段。';
  if (interactionTargetCharts.value.length === 0) return '当前分页没有可联动的目标图表。';
  if ((vc.value.clickLinkage as any)?.autoGenerated && ((vc.value.clickLinkage as any)?.targets || []).length === 0) {
    return '未找到同时满足同数据源、同名字段条件的目标图表。';
  }
  return '';
});

const automaticLinkagePreview = computed(() => buildAutomaticClickLinkagePlan(
  props.element as any,
  store.componentData as any[],
  String((vc.value.clickLinkage as any)?.sourceField || vc.value.xField?.[0] || '').trim(),
  allFields.value as any[],
  { flowConfig: analysisFlowConfig.value },
));

const automaticLinkageReadyCount = computed(() =>
  automaticLinkagePreview.value.candidates.filter((candidate) => candidate.status === 'ready').length
);

const automaticLinkageSkippedCount = computed(() =>
  automaticLinkagePreview.value.candidates.filter((candidate) => candidate.status === 'skipped').length
);

const invalidDrillLevels = computed(() =>
  ((vc.value.drilldown as any)?.levels || []).filter((level: any) => !String(level?.field || '').trim())
);

function targetChartLabel(componentId: string) {
  const chart = interactionTargetCharts.value.find((component) => component.id === componentId || component.componentCode === componentId);
  return chart?.viewConfig?.title || chart?.label || componentId;
}

function linkageTargetIdentity(componentId: string) {
  const chart = interactionTargetCharts.value.find((component) => componentKeys(component).includes(String(componentId || '').trim()));
  const targetConfig = chart?.viewConfig as any;
  return {
    targetAnalysisTableId: String(targetConfig?.analysisTableId || '').trim(),
    targetInputNodeId: String(targetConfig?.inputNodeId || targetConfig?.chartInputNodeId || '').trim(),
  };
}

function onInteractionChange() {
  const linkage = vc.value.clickLinkage as any;
  if (linkage && !linkage.mode) linkage.mode = "single";
  onChange();
}

function onManualInteractionChange() {
  const linkage = vc.value.clickLinkage as any;
  if (linkage) {
    linkage.autoGenerated = false;
    delete linkage.autoDiscovery;
  }
  onInteractionChange();
}

function enableAutomaticClickLinkage() {
  const plan = automaticLinkagePreview.value;
  const linkage = vc.value.clickLinkage as any;
  linkage.enabled = true;
  linkage.sourceField = plan.sourceField;
  linkage.mode = 'single';
  linkage.targets = plan.targets;
  linkage.autoGenerated = true;
  linkage.autoDiscovery = plan;
  onInteractionChange();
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
const analysisFlowConfig = ref<unknown>(undefined);
const linkageTargetFieldCache = ref<Record<string, FieldOption[]>>({});
const linkageTargetFlowConfigCache = ref<Record<string, unknown>>({});
const linkageTargetFieldsLoading = ref<Record<string, boolean>>({});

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
  clickTargetIds.value.forEach((id) => { void loadLinkageTargetFields(id); });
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
      analysisFlowConfig.value = (result as any).flowConfig;
      fieldList = (result as any).fields || [];
    } else {
      analysisFlowConfig.value = undefined;
      fieldList = await getDatasetFields(datasetId);
    }
    const deduped = mapFieldOptions(fieldList);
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

function mapFieldOptions(fieldList: any[]): FieldOption[] {
  const mapped: FieldOption[] = (fieldList || []).map((field: any) => ({
    label: field.name || field.businessFieldName || field.businessFieldCode || field.physicalFieldName || field.code,
    value: field.code || field.businessFieldCode || field.physicalFieldName,
    type: field.type || field.fieldType || "string",
    tableName: field.sourceTableName || field.sourceTable || null,
  })).filter((field) => !!field.value);
  const seen = new Set<string>();
  return mapped.filter((field) => {
    if (seen.has(field.value)) return false;
    seen.add(field.value);
    return true;
  });
}

function targetUsesCurrentFieldContext(target: EditorComponent): boolean {
  const targetConfig = target.viewConfig as any;
  const sourceAnalysisId = String((vc.value as any).analysisTableId || '').trim();
  const targetAnalysisId = String(targetConfig?.analysisTableId || '').trim();
  if (sourceAnalysisId || targetAnalysisId) return Boolean(sourceAnalysisId && sourceAnalysisId === targetAnalysisId);
  const sourceDatasetId = String(vc.value.datasetId || '').trim();
  const targetDatasetId = String(targetConfig?.datasetId || '').trim();
  return Boolean(sourceDatasetId && sourceDatasetId === targetDatasetId);
}

async function loadLinkageTargetFields(componentId: string) {
  const normalizedId = String(componentId || '').trim();
  const target = interactionTargetCharts.value.find((component) => componentKeys(component).includes(normalizedId));
  if (!target || targetUsesCurrentFieldContext(target)) return;
  const cacheKey = componentKeys(target)[0] || normalizedId;
  if (Object.prototype.hasOwnProperty.call(linkageTargetFieldCache.value, cacheKey) || linkageTargetFieldsLoading.value[cacheKey]) return;
  linkageTargetFieldsLoading.value = { ...linkageTargetFieldsLoading.value, [cacheKey]: true };
  try {
    const targetConfig = target.viewConfig as any;
    const analysisTableId = String(targetConfig?.analysisTableId || '').trim();
    let fieldList: any[] = [];
    let flowConfig: unknown = undefined;
    if (analysisTableId) {
      const result = await getAnalysisFields(analysisTableId);
      fieldList = (result as any).fields || [];
      flowConfig = (result as any).flowConfig;
    } else {
      const datasetId = String(targetConfig?.datasetId || '').trim();
      if (datasetId) fieldList = await getDatasetFields(datasetId);
    }
    linkageTargetFieldCache.value = { ...linkageTargetFieldCache.value, [cacheKey]: mapFieldOptions(fieldList) };
    linkageTargetFlowConfigCache.value = { ...linkageTargetFlowConfigCache.value, [cacheKey]: flowConfig };
    if (syncAvailableFilterFieldsForLinkageTargets()) store.recordSnapshot();
  } catch {
    linkageTargetFieldCache.value = { ...linkageTargetFieldCache.value, [cacheKey]: [] };
    linkageTargetFlowConfigCache.value = { ...linkageTargetFlowConfigCache.value, [cacheKey]: undefined };
  } finally {
    linkageTargetFieldsLoading.value = { ...linkageTargetFieldsLoading.value, [cacheKey]: false };
  }
}

function componentKeys(component: EditorComponent): string[] {
  return [component.id, component.componentCode].map((item) => String(item || '').trim()).filter(Boolean);
}

function collectComponentFields(component: EditorComponent): Set<string> {
  const fields = new Set<string>();
  const config = component.viewConfig as any;
  const addField = (value: unknown) => {
    const field = String(value || '').trim();
    if (field) fields.add(field);
  };
  const addMeasures = (items: unknown) => {
    if (!Array.isArray(items)) return;
    items.forEach((item: any) => addField(typeof item === 'string' ? item : item?.field));
  };
  if (Array.isArray(config?.xField)) config.xField.forEach(addField);
  else addField(config?.xField);
  addMeasures(config?.yFields);
  addMeasures(config?.barMeasures);
  addMeasures(config?.lineMeasures);
  if (Array.isArray(config?.tableFields)) config.tableFields.forEach(addField);
  return fields;
}

function fieldOptionsForLinkageTarget(componentId: string): FieldOption[] {
  const target = interactionTargetCharts.value.find((component) => componentKeys(component).includes(String(componentId || '').trim()));
  if (!target) return [];
  const cacheKey = componentKeys(target)[0] || String(componentId || '').trim();
  const useCurrentContext = targetUsesCurrentFieldContext(target);
  const sourceFields = useCurrentContext ? allFields.value : (linkageTargetFieldCache.value[cacheKey] || []);
  const flowConfig = useCurrentContext ? analysisFlowConfig.value : linkageTargetFlowConfigCache.value[cacheKey];
  const scopedFields = filterFieldsForChartSource(
    target as any,
    sourceFields as any[],
    { flowConfig },
  ) as unknown as FieldOption[];
  const candidates = [...scopedFields];
  const automaticTarget = automaticLinkagePreview.value.targets.find((item) => componentKeys(target).includes(item.componentId));
  if (automaticTarget && !candidates.some((field) => field.value === automaticTarget.targetField)) {
    const hiddenField = sourceFields.find((field) => field.value === automaticTarget.targetField);
    if (hiddenField) candidates.unshift(hiddenField);
  }
  const usedFields = collectComponentFields(target);
  const seen = new Set<string>();
  return candidates
    .filter((field) => {
      if (!field.value || seen.has(field.value)) return false;
      seen.add(field.value);
      return true;
    })
    .map((field) => ({
      ...field,
      label: usedFields.has(field.value) ? `${field.label}（图表字段）` : field.label,
    }));
}

function syncAvailableFilterFieldsForLinkageTargets(): boolean {
  const config = vc.value.clickLinkage as any;
  if (!config?.enabled || !Array.isArray(config.targets)) return false;
  let changed = false;
  config.targets.forEach((target: any) => {
    const component = interactionTargetCharts.value.find((item) => componentKeys(item).includes(String(target?.componentId || '').trim()));
    const field = String(target?.targetField || '').trim();
    if (!component || !field) return;
    if (!fieldOptionsForLinkageTarget(target.componentId).some((option) => option.value === field)) return;
    const targetConfig = component.viewConfig as any;
    const current = Array.isArray(targetConfig.availableFilterFields) ? targetConfig.availableFilterFields : [];
    if (!current.includes(field)) {
      targetConfig.availableFilterFields = [...current, field];
      changed = true;
    }
  });
  return changed;
}

// === 核心：onChange 同时记录快照 + 打标变更戳 ===
function onChange() {
  syncAvailableFilterFieldsForLinkageTargets();
  store.recordSnapshot();
  // 递增 renderTick，确保 Component.vue 的 queryFingerprint watch 能感知到变更
  (vc.value as any)._renderTick = ((vc.value as any)._renderTick || 0) + 1;
}


</script>

<style scoped>


.chart-attr :deep(.ant-collapse-header) {
  padding: 9px 12px !important;
  color: #334155;
  font-size: 12px;
  font-weight: 600;
}
.chart-attr :deep(.ant-collapse-content-box) { padding: 4px 12px 12px !important; }
.chart-attr :deep(.ant-form-item) { margin-bottom: 10px; }
.chart-animation-empty { margin: 18px 14px; padding: 18px 12px; border: 1px dashed #d8dee8; color: #94a3b8; font-size: 12px; text-align: center; }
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
.source-ref-card {
  margin-bottom: 10px;
  padding: 10px;
  border: 1px solid rgba(19, 181, 177, 0.24);
  border-radius: 8px;
  background: rgba(240, 253, 250, 0.68);
}
.source-ref-card__head,
.source-ref-update-mode {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.source-ref-card__head strong {
  min-width: 0;
  overflow: hidden;
  color: #0f766e;
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.source-ref-grid {
  display: grid;
  grid-template-columns: 64px minmax(0, 1fr);
  gap: 5px 8px;
  margin-top: 8px;
  color: #64748b;
  font-size: 11px;
}
.source-ref-grid b {
  overflow: hidden;
  color: #334155;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.source-ref-update-mode {
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px solid rgba(19, 181, 177, 0.16);
  color: #475569;
  font-size: 12px;
}
.config-flow-hint {
  margin-bottom: 12px;
  padding: 10px 12px;
  border: 1px solid #c7d2fe;
  border-radius: 8px;
  background: #f8fafc;
}
.flow-title {
  color: #1f2937;
  font-size: 13px;
  font-weight: 600;
}
.flow-steps {
  margin-top: 4px;
  color: #64748b;
  font-size: 12px;
  line-height: 1.5;
}
.interaction-section-title {
  margin: 2px 0 6px;
  color: #334155;
  font-size: 12px;
  font-weight: 600;
}
.interaction-target-list,
.drill-level-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 8px;
}
.automatic-linkage-button {
  margin-bottom: 8px;
}
.field-mapping-button {
  margin-bottom: 8px;
}
.automatic-linkage-preview {
  margin-bottom: 10px;
  padding: 8px;
  border: 1px solid #e2e8f0;
  border-radius: 6px;
  background: #f8fafc;
}
.automatic-linkage-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 6px;
  align-items: center;
  margin-top: 4px;
}
.interaction-alert {
  margin-bottom: 8px;
  border-radius: 6px;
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
