<template>
  <div class="analysis-editor">
    <!-- ===== 顶部操作栏 ===== -->
    <div class="editor-topbar">
      <div class="topbar-left">
        <a-button type="text" size="small" @click="router.push('/analysis/tables')">
          <ArrowLeftOutlined /> 返回
        </a-button>
        <span class="topbar-title">分析表编辑器{{ tableName ? ' - ' + tableName : '' }}</span>
      </div>
      <div class="topbar-right">
        <a-space>
          <a-button @click="refreshPreview" :loading="previewLoading" size="small">刷新预览</a-button>
          <a-button type="primary" @click="handleSave" :loading="saving" size="small">保存</a-button>
        </a-space>
      </div>
    </div>

    <!-- ===== 三栏主体 ===== -->
    <div class="editor-body">
      <!-- 左侧：字段列表面板 -->
      <div class="editor-left-panel">
        <div class="left-panel-header">数据字段</div>
        <a-input v-model:value="chartFieldSearch" placeholder="搜索字段..." size="small" allow-clear style="margin-bottom:6px;">
          <template #prefix><SearchOutlined /></template>
        </a-input>
        <div class="field-type-groups">
          <div v-for="group in groupedFields" :key="group.type" class="field-type-group">
            <div class="field-type-label">{{ group.label }}</div>
            <div
              v-for="f in group.fields"
              :key="f.code"
              class="field-item"
              :class="{ 'field-item-active': isFieldBound(f.code) }"
              draggable="true"
              @dragstart="onFieldDragStart($event, f.code)"
              @click="onFieldClick(f.code)"
            >
              <span class="field-type-icon">{{ getFieldTypeIcon(f) }}</span>
              <span class="field-name">{{ getDisplayName(f.code) }}</span>
            </div>
          </div>
          <a-empty v-if="groupedFields.length === 0" description="无可用字段" :image="false" style="padding:16px 0;" />
        </div>
      </div>

      <!-- 中间：可视化画布 -->
      <div class="editor-canvas"
           @dragover.prevent
           @drop.prevent="onCanvasDrop">
        <div class="canvas-toolbar">
          <a-button size="small" @click="canvasShowFilter = !canvasShowFilter" :type="canvasShowFilter ? 'primary' : 'default'">
            <FilterOutlined /> 筛选
          </a-button>
          <a-select v-model:value="canvasChartType" size="small" style="width:110px" @change="onCanvasChartTypeChange">
            <a-select-option value="bar">柱状图</a-select-option>
            <a-select-option value="line">折线图</a-select-option>
            <a-select-option value="pie">饼图</a-select-option>
            <a-select-option value="horizontalBar">条形图</a-select-option>
            <a-select-option value="combo">组合图</a-select-option>
            <a-select-option value="gauge">进度环</a-select-option>
            <a-select-option value="gaugeFull">仪表盘</a-select-option>
            <a-select-option value="metricCard">指标卡</a-select-option>
            <a-select-option value="table">表格</a-select-option>
          </a-select>
          <span class="canvas-title" v-if="currentChartTitle">{{ currentChartTitle }}</span>
        </div>
        <div v-if="canvasShowFilter" class="canvas-filter-bar">
          <a-select v-model:value="chartFilterField" placeholder="筛选字段" size="small" style="width:110px" allow-clear>
            <a-select-option v-for="f in availableFields" :key="f.code" :value="f.code">{{ getDisplayName(f.code) }}</a-select-option>
          </a-select>
          <a-select v-model:value="chartFilterOp" size="small" style="width:60px">
            <a-select-option value="eq">=</a-select-option>
            <a-select-option value="gt">&gt;</a-select-option>
            <a-select-option value="lt">&lt;</a-select-option>
          </a-select>
          <a-input v-model:value="chartFilterValue" placeholder="值" size="small" style="width:100px" @pressEnter="fetchChartData" />
          <a-button size="small" type="link" @click="clearChartFilter" v-if="chartFilterField" style="padding:0 4px;">清除</a-button>
        </div>
        <div class="canvas-chart-area"
             @drop.prevent="onCanvasDrop">
          <div v-if="!hasChartConfig" class="canvas-placeholder">
            <BarChartOutlined style="font-size:48px;color:#d9d9d9;" />
            <p class="canvas-placeholder-text">从左侧拖拽字段到此处，或选择字段配置图表</p>
            <p class="canvas-placeholder-hint">支持拖拽字段直接绑定到 X / Y 轴</p>
          </div>
          <div v-else-if="chartDataLoading" class="canvas-loading">
            <a-spin size="large" />
            <span style="margin-top:8px;color:#8c8c8c;font-size:13px;">查询数据中...</span>
          </div>
          <v-chart v-else :option="chartPreviewOption" autoresize
            style="width:100%;height:100%;min-height:350px;" />
        </div>
      </div>

      <!-- 右侧：配置面板 + 处理步骤 -->
      <div class="editor-right-panel">
        <a-tabs v-model:activeKey="configTab" size="small" class="config-tabs">
          <!-- 数据配置 -->
          <a-tab-pane key="data" tab="数据">
            <div class="config-scroll">
              <div class="config-section">
                <div class="config-section-title">图表类型</div>
                <a-select v-model:value="stepConfig.chart.chartType" size="small" @change="onConfigChartTypeChange" style="width:100%;">
                  <a-select-option value="bar">柱状图</a-select-option>
                  <a-select-option value="line">折线图</a-select-option>
                  <a-select-option value="pie">饼图</a-select-option>
                  <a-select-option value="horizontalBar">条形图</a-select-option>
                  <a-select-option value="combo">柱折线组合图</a-select-option>
                  <a-select-option value="gauge">进度环</a-select-option>
                  <a-select-option value="gaugeFull">刻度盘仪表</a-select-option>
                  <a-select-option value="metricCard">指标卡</a-select-option>
                  <a-select-option value="table">表格</a-select-option>
                </a-select>
              </div>
              <div class="config-section">
                <div class="config-section-title">图表名称</div>
                <a-input v-model:value="stepConfig.chart.title" placeholder="输入图表名称" size="small" />
              </div>

              <!-- 字段映射区 -->
              <div class="config-section">
                <div class="config-section-title">维度（X轴）</div>
                <div class="field-mapping-row">
                  <a-select v-model:value="stepConfig.chart.xField" placeholder="选择或拖拽字段" allow-clear size="small" style="flex:1;">
                    <a-select-option v-for="f in availableFields" :key="f.code" :value="f.code">{{ getDisplayName(f.code) }}</a-select-option>
                  </a-select>
                </div>
              </div>

              <div class="config-section">
                <div class="config-section-title">指标（Y轴）</div>
                <div v-for="(yf, yi) in stepConfig.chart.yFields" :key="yi" class="field-mapping-card">
                  <div class="field-mapping-header">
                    <span class="field-mapping-index">指标 {{ yi + 1 }}</span>
                    <a-button type="link" size="small" danger @click="stepConfig.chart.yFields.splice(yi,1)" style="padding:0;min-width:16px;">x</a-button>
                  </div>
                  <div class="field-mapping-row">
                    <a-select v-model:value="yf.field" placeholder="字段" style="flex:1;" size="small">
                      <a-select-option v-for="f in availableFields" :key="f.code" :value="f.code">{{ getDisplayName(f.code) }}</a-select-option>
                    </a-select>
                    <a-select v-model:value="yf.aggregation" style="width:65px;" size="small">
                      <a-select-option value="SUM">求和</a-select-option>
                      <a-select-option value="AVG">平均</a-select-option>
                      <a-select-option value="MAX">最大</a-select-option>
                      <a-select-option value="MIN">最小</a-select-option>
                      <a-select-option value="COUNT">计数</a-select-option>
                    </a-select>
                  </div>
                  <div class="field-mapping-extras">
                    <span class="mini-label">颜色</span>
                    <a-input v-model:value="yf.color" type="color" size="small" style="width:28px;height:22px;padding:0;cursor:pointer;" />
                    <span class="mini-label">单位</span>
                    <a-select v-model:value="yf.unit" size="small" style="width:56px;">
                      <a-select-option value="">无</a-select-option>
                      <a-select-option value="万">万</a-select-option>
                      <a-select-option value="亿">亿</a-select-option>
                      <a-select-option value="千">千</a-select-option>
                      <a-select-option value="%">%</a-select-option>
                      <a-select-option value="custom">自定义</a-select-option>
                    </a-select>
                    <span class="mini-label">小数</span>
                    <a-input-number v-model:value="yf.decimalPlaces" :min="0" :max="6" size="small" style="width:44px;" placeholder="2" />
                  </div>
                  <div v-if="yf.unit === 'custom'" class="field-mapping-extras" style="margin-top:3px;">
                    <span class="mini-label">后缀</span>
                    <a-input v-model:value="yf.unitSuffix" placeholder="如：万元" size="small" style="flex:1;" />
                  </div>
                </div>
                <a-button type="dashed" size="small" block @click="addYField" style="margin-top:6px;">+ 添加指标</a-button>
              </div>

              <div class="config-section">
                <div class="config-section-title">排序</div>
                <a-select v-model:value="stepConfig.chart.sortOrder" size="small" style="width:100%;">
                  <a-select-option value="none">默认（不排序）</a-select-option>
                  <a-select-option value="desc">降序（高到低）</a-select-option>
                  <a-select-option value="asc">升序（低到高）</a-select-option>
                </a-select>
              </div>
            </div>
          </a-tab-pane>

          <!-- 样式配置 -->
          <a-tab-pane key="style" tab="样式">
            <div class="config-scroll">
              <div class="config-section">
                <div class="config-section-title">折线样式</div>
                <div v-if="stepConfig.chart.chartType === 'line'" class="style-row">
                  <span>平滑曲线</span>
                  <a-switch v-model:checked="stepConfig.chart.lineSmooth" size="small" checked-children="曲线" un-checked-children="折线" />
                </div>
                <div v-else class="style-row" style="color:#bfbfbf;font-size:12px;">
                  仅折线图支持此设置
                </div>
              </div>
              <div class="config-section">
                <div class="config-section-title">数据标签</div>
                <div class="style-row">
                  <span>显示标签</span>
                  <a-switch v-model:checked="stepConfig.chart.showLabel" size="small" />
                </div>
                <div v-if="stepConfig.chart.showLabel" class="style-row" style="margin-top:6px;">
                  <span>标签位置</span>
                  <a-radio-group v-model:value="labelPosition" size="small">
                    <a-radio-button value="top">顶部</a-radio-button>
                    <a-radio-button value="inside">内部</a-radio-button>
                    <a-radio-button value="bottom">底部</a-radio-button>
                  </a-radio-group>
                </div>
              </div>
              <div class="config-section">
                <div class="config-section-title">配色方案</div>
                <div class="color-presets">
                  <div v-for="preset in colorPresets" :key="preset.name"
                       class="color-preset-item" @click="applyColorPreset(preset)">
                    <div class="color-preset-swatch">
                      <span v-for="c in preset.colors.slice(0,4)" :key="c"
                            class="color-preset-dot" :style="{ background: c }"></span>
                    </div>
                    <span class="color-preset-name">{{ preset.name }}</span>
                  </div>
                </div>
              </div>
            </div>
          </a-tab-pane>
        </a-tabs>

        <!-- 处理步骤 Pipeline -->
        <div class="pipeline-section">
          <div class="pipeline-header">
            <span>处理步骤</span>
            <a-dropdown>
              <a-button type="primary" size="small"><PlusOutlined /></a-button>
              <template #overlay>
                <a-menu @click="handleAddStep">
                  <a-menu-item key="filter">筛选</a-menu-item>
                  <a-menu-item key="groupBy">分类汇总</a-menu-item>
                  <a-menu-item key="fieldSetting">字段设置</a-menu-item>
                  <a-menu-item key="computedField">计算字段</a-menu-item>
                  <a-menu-item key="dataMerge">数据合并</a-menu-item>
                  <a-menu-item key="chart">图表</a-menu-item>
                </a-menu>
              </template>
            </a-dropdown>
          </div>
          <div class="pipeline-source">
            <span class="pipeline-source-label">数据来源</span>
            <a-select v-model:value="selectedTable" placeholder="数据表" size="small" style="width:100%;" @change="onTableChange" :loading="tableListLoading">
              <a-select-option v-for="tbl in tableList" :key="tbl" :value="tbl">{{ tbl }}</a-select-option>
            </a-select>
          </div>
          <a-empty v-if="steps.length === 0" description="暂无步骤" style="margin-top:12px;" />
          <div v-else class="pipeline-steps">
            <div v-for="(step, index) in steps" :key="step.stepId"
                 :class="['pipeline-step', { 'pipeline-step-active': currentStepIndex === index }]"
                 @click="selectStep(index)">
              <span class="pipeline-step-icon">
                <FilterOutlined v-if="step.stepType === 'filter'" />
                <ApartmentOutlined v-else-if="step.stepType === 'groupBy'" />
                <FieldNumberOutlined v-else-if="step.stepType === 'fieldSetting'" />
                <FunctionOutlined v-else-if="step.stepType === 'computedField'" />
                <LinkOutlined v-else-if="step.stepType === 'dataMerge'" />
                <BarChartOutlined v-else-if="step.stepType === 'chart'" />
              </span>
              <span class="pipeline-step-type">{{ stepTypeLabel(step.stepType) }}</span>
              <span class="pipeline-step-summary">{{ stepSummary(step) }}</span>
              <a-button type="link" size="small" danger @click.stop="removeStep(index)" class="pipeline-step-del">x</a-button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- 计算字段弹窗 -->
    <ComputedFieldModal
      v-model:visible="computedFieldModalVisible"
      :fields="availableFields"
      :initial-name="currentStep?.stepType === 'computedField' ? (currentStep.config as any).fieldName || '' : ''"
      :initial-expression="currentStep?.stepType === 'computedField' ? (currentStep.config as any).expression || '' : ''"
      :table-id="tableId"
      @confirm="handleComputedFieldConfirm"
    />
  </div>
</template>
<script setup lang="ts">
import { ref, computed, onMounted, nextTick, watch } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import { PlusOutlined, FilterOutlined, ApartmentOutlined, FieldNumberOutlined, FunctionOutlined, BarChartOutlined, DeleteOutlined, CaretRightOutlined, LinkOutlined, EditOutlined, SearchOutlined, ArrowLeftOutlined } from '@ant-design/icons-vue';
import { message } from 'ant-design-vue';
import { get, put, post } from '@/utils/request';
import { getDatasetFields } from '@/services/dataCenter';
import ComputedFieldModal from './ComputedFieldModal.vue';
import VChart from 'vue-echarts';
import 'echarts';

const router = useRouter();
const route = useRoute();

const tableId = computed(() => route.params.id as string);
const tableName = ref('');
const datasetId = ref('');
const saving = ref(false);
const previewLoading = ref(false);

// ===== 数据预览状态 =====
const previewRows = ref<any[]>([]);
const previewTotal = ref(0);
const previewSql = ref('');
const previewColumns = ref<any[]>([]);
const chartDataRows = ref<any[]>([]);  // 图表全量聚合数据
const chartDataLoading = ref(false);
const chartFilterField = ref('');
const chartFilterOp = ref('eq');
const chartFilterValue = ref('');
const chartReady = computed(() => chartDataRows.value && chartDataRows.value.length > 0);

const previewVisibleCols = ref<string[]>([]);
const sqlExpanded = ref(false);

// Persist preview column selection to localStorage
const PREVIEW_COLS_KEY = 'analysis_preview_cols_';
function loadPreviewCols() {
  try {
    const saved = localStorage.getItem(PREVIEW_COLS_KEY + tableId.value);
    if (saved) previewVisibleCols.value = JSON.parse(saved);
  } catch { /* ignore */ }
}
function savePreviewCols() {
  if (tableId.value) {
    localStorage.setItem(PREVIEW_COLS_KEY + tableId.value, JSON.stringify(previewVisibleCols.value));
  }
}
watch(previewVisibleCols, savePreviewCols, { deep: true });
const filteredPreviewColumns = computed(() => {
  if (previewVisibleCols.value.length === 0) return previewColumns.value;
  return previewColumns.value.filter((c: any) => previewVisibleCols.value.includes(c.key));
});
const selectedTable = ref('');
const tableList = ref<string[]>([]);
const tableListLoading = ref(false);

interface FieldOption { code: string; name: string; }
const availableFields = ref<FieldOption[]>([]);

const fieldAliases = ref<Record<string, string>>({});
function getDisplayName(code: string): string {
  return fieldAliases.value[code] || code;
}

async function loadFields(dsId: string, tableName?: string) {
  try {
    const fields = await getDatasetFields(dsId);
    let filtered = fields.filter((f: any) => f.physicalFieldName);
    if (tableName) {
      filtered = filtered.filter((f: any) => !f.sourceTableName || f.sourceTableName === tableName);
    }
    availableFields.value = filtered.map((f: any) => ({ code: f.physicalFieldName, name: f.businessFieldName || f.physicalFieldName }));
  } catch { /* fields unavailable */ }
}

interface StepConfig {
  filter: { field: string; operator: string; value: string };
  groupBy: { groupFields: string[]; aggregations: Array<{ field: string; method: string }> };
  fieldSetting: { visibleFields: string[]; fieldAliases?: Record<string, string> };
  computedField: { fieldName: string; expression: string };
  dataMerge: { relations: Array<{ rightTableName: string; rightDatasetId: string; joinType: string; conditions: Array<{ leftField: string; rightField: string; operator: string }>; cardinality: string }> };
  chart: { chartType: string; title: string; xField: string; yFields: Array<{ field: string; aggregation: string; color?: string; unit?: string; unitSuffix?: string; decimalPlaces?: number }>; sortOrder: string; lineSmooth: boolean; showLabel: boolean };
}

interface ProcessingStep {
  stepId: string;
  stepType: 'filter' | 'groupBy' | 'fieldSetting' | 'computedField' | 'dataMerge' | 'chart';
  config: StepConfig[keyof StepConfig];
}

const steps = ref<ProcessingStep[]>([]);
const currentStepIndex = ref(0);
let stepIdCounter = 0;

// Sync computed fields from steps into availableFields
function syncComputedFields() {
  // Remove previously synced computed fields
  availableFields.value = availableFields.value.filter((f: any) => f.origin !== 'computed');
  // Add current computed fields from pipeline steps
  for (const step of steps.value) {
    if (step.stepType === 'computedField') {
      const cfg = step.config as any;
      if (cfg.fieldName) {
        availableFields.value.push({
          code: cfg.fieldName,
          name: cfg.fieldName,
          type: 'number',
          origin: 'computed',
        } as any);
      }
    }
  }
}

const currentStep = computed(() => {
  if (currentStepIndex.value < 0 || currentStepIndex.value >= steps.value.length) return null;
  return steps.value[currentStepIndex.value];
});

const stepConfig = computed(() => {
  const defaultConfig: StepConfig = {
    filter: { field: '', operator: 'eq', value: '' },
    groupBy: { groupFields: [], aggregations: [] },
    fieldSetting: { visibleFields: [], fieldAliases: {} },
    computedField: { fieldName: '', expression: '' },
    dataMerge: { relations: [] },
          chart: { chartType: 'bar', title: '', xField: '', yFields: [], sortOrder: 'none', lineSmooth: true, showLabel: false },
  };
  if (!currentStep.value) return defaultConfig;
  const s = currentStep.value;
  const config = s.config as any;
  return {
    filter: s.stepType === 'filter' ? config : defaultConfig.filter,
    groupBy: s.stepType === 'groupBy' ? config : defaultConfig.groupBy,
    fieldSetting: s.stepType === 'fieldSetting' ? config : defaultConfig.fieldSetting,
    computedField: s.stepType === 'computedField' ? config : defaultConfig.computedField,
    dataMerge: s.stepType === 'dataMerge' ? config : defaultConfig.dataMerge,
    chart: s.stepType === 'chart' ? config : defaultConfig.chart,
  } as StepConfig;
});

function stepTypeLabel(type: string): string {
  const map: Record<string, string> = { filter: '筛选', groupBy: '分类汇总', fieldSetting: '字段设置', computedField: '计算字段', dataMerge: '数据合并', chart: '图表' };
  return map[type] || type;
}

function stepSummary(step: ProcessingStep): string {
  switch (step.stepType) {
    case 'filter': {
      const cfg = step.config as StepConfig['filter'];
      return cfg.field ? cfg.field + ' ' + cfg.operator + ' ' + cfg.value : '未配置';
    }
    case 'groupBy': {
      const cfg = step.config as StepConfig['groupBy'];
      const parts: string[] = [];
      if (cfg.groupFields.length) parts.push('分组: ' + cfg.groupFields.join(','));
      if (cfg.aggregations.length) parts.push('聚合: ' + cfg.aggregations.length + '项');
      return parts.join(' | ') || '未配置';
    }
    case 'fieldSetting': {
      const cfg = step.config as StepConfig['fieldSetting'];
      return cfg.visibleFields.length ? '显示 ' + cfg.visibleFields.length + ' 个字段' : '未配置';
    }
    case 'computedField': {
      const cfg = step.config as StepConfig['computedField'];
      return cfg.fieldName ? cfg.fieldName + ' = ' + cfg.expression : '未配置';
    }
    default: return '未配置';
  }
}

function resolveUnit(unit?: string, unitSuffix?: string): { factor: number; name: string } {
  const name = unitSuffix || unit || '';
  const u = (unit || '').trim();
  if (!u || u === 'none') return { factor: 1, name };
  if (u === 'auto') return { factor: 1, name };
  if (u === '万') return { factor: 10000, name: name || '万' };
  if (u === '亿') return { factor: 100000000, name: name || '亿' };
  if (u === '千') return { factor: 1000, name: name || '千' };
  if (u === '%') return { factor: 0.01, name: name || '%' };
  if (u.includes('万')) return { factor: 10000, name: u };
  if (u.includes('亿')) return { factor: 100000000, name: u };
  const num = parseFloat(u);
  return isNaN(num) ? { factor: 1, name: u } : { factor: num, name: u };
}
function formatChartValue(val: number, decimalPlaces?: number): number {
  const dp = decimalPlaces ?? 2;
  const m = Math.pow(10, dp);
  return Math.round(val * m) / m;
}

// ===== WYSIWYG 画布状态 =====
const canvasShowFilter = ref(false);
const hasChartConfig = computed(() => {
  const cfg = stepConfig.value.chart;
  return !!(cfg && (cfg.xField || (cfg.yFields && cfg.yFields.length > 0)));
});

// 配色预设
const colorPresets = [
  { name: '默认', colors: ['#1677ff','#52c41a','#fa8c16','#722ed1'] },
  { name: '暖色', colors: ['#f5222d','#fa8c16','#fadb14','#eb2f96'] },
  { name: '冷色', colors: ['#1677ff','#13c2c2','#52c41a','#2f54eb'] },
  { name: '柔和', colors: ['#5b8ff9','#5ad8a6','#f6bd16','#e8684a'] },
  { name: '暗色', colors: ['#434343','#595959','#8c8c8c','#bfbfbf'] },
];
function applyColorPreset(preset: typeof colorPresets[0]) {
  const cfg = stepConfig.value.chart;
  if (!cfg.yFields) return;
  cfg.yFields.forEach((yf: any, i: number) => {
    yf.color = preset.colors[i % preset.colors.length];
  });
}
const configTab = ref('data');
const labelPosition = ref('top');

// 字段分组（按类型）
type FieldGroup = { type: string; label: string; fields: FieldOption[] };
const groupedFields = computed<FieldGroup[]>(() => {
  if (!chartFieldSearch.value) {
    const numeric = availableFields.value.filter(f => f.code.match(/(amount|price|qty|num|count|total|sum|avg|max|min|rate|ratio|percent)/i) || f.name.match(/(金额|价格|数量|总计|平均|最大|最小|比例|百分比|率)/));
    const date = availableFields.value.filter(f => f.code.match(/(date|time|day|month|year|created|updated)/i) || f.name.match(/(日期|时间|创建|更新)/));
    const text = availableFields.value.filter(f => !numeric.includes(f) && !date.includes(f));
    const groups: FieldGroup[] = [];
    if (numeric.length) groups.push({ type: 'number', label: '# 数值', fields: numeric });
    if (date.length) groups.push({ type: 'date', label: '📅 日期', fields: date });
    if (text.length) groups.push({ type: 'string', label: 'T 文本', fields: text });
    return groups;
  }
  const kw = chartFieldSearch.value.toLowerCase();
  const filtered = availableFields.value.filter(f => f.code.toLowerCase().includes(kw) || f.name.toLowerCase().includes(kw));
  return filtered.length ? [{ type: 'search', label: '搜索结果', fields: filtered }] : [];
});

function getFieldTypeIcon(f: FieldOption): string {
  if (f.code.match(/(amount|price|qty|num|count|total|sum|avg|max|min|rate|ratio|percent)/i) || f.name.match(/(金额|价格|数量|总计|平均|最大|最小|比例|百分比|率)/)) return '#';
  if (f.code.match(/(date|time|day|month|year|created|updated)/i) || f.name.match(/(日期|时间|创建|更新)/)) return '📅';
  return 'T';
}

function isFieldBound(code: string): boolean {
  const cfg = (currentStep.value?.config as any) || {};
  if (cfg.xField === code) return true;
  if (cfg.yFields && cfg.yFields.some((y: any) => (typeof y === 'string' ? y : y.field) === code)) return true;
  return false;
}

function onFieldClick(code: string) {
  const cfg = stepConfig.value.chart as any;
  if (!cfg.xField) {
    cfg.xField = code;
  } else if (!cfg.yFields || cfg.yFields.length === 0) {
    if (!cfg.yFields) cfg.yFields = [];
    cfg.yFields.push({ field: code, aggregation: 'SUM' });
  }
  fetchChartData();
}

function onFieldDragStart(e: DragEvent, code: string) {
  e.dataTransfer!.setData('fieldCode', code);
}

function onCanvasDrop(e: DragEvent) {
  const code = e.dataTransfer!.getData('fieldCode');
  if (!code) return;
  onFieldClick(code);
}

// 画布图表类型快捷切换（双向同步 stepConfig）
const canvasChartType = computed({
  get: () => stepConfig.value.chart?.chartType || 'bar',
  set: (val: string) => {
    const cfg = stepConfig.value.chart as any;
    if (cfg) cfg.chartType = val;
  }
});

function onCanvasChartTypeChange() { /* 双向绑定自动触发重绘 */ }
function onConfigChartTypeChange() { fetchChartData(); }

const currentChartTitle = computed(() => stepConfig.value.chart?.title || '');

function clearChartFilter() {
  chartFilterField.value = '';
  chartFilterValue.value = '';
  fetchChartData();
}

// Chart preview option for chart step
const chartPreviewOption = computed(() => {
  if (!currentStep.value || currentStep.value.stepType !== "chart") return {};
  const cfg = (currentStep.value.config as any) || {};
  const xField = cfg.xField || "";
  const yFields: any[] = (cfg.yFields || []) as any[];
  const sortOrder = cfg.sortOrder || "none";
  const chartType = cfg.chartType || "bar";
  const title = cfg.title || "";
  const rows = chartDataRows.value;
  const showLabel = cfg.showLabel || false;
  const labelPos = cfg.labelPosition || "top";
  const lineSmooth = cfg.lineSmooth !== false;

  if (!xField || yFields.length === 0 || rows.length === 0) return {};

  const aggFn = (values: number[], method: string): number => {
    if (values.length === 0) return 0;
    switch (method) {
      case "SUM": return values.reduce((a, b) => a + b, 0);
      case "AVG": return values.reduce((a, b) => a + b, 0) / values.length;
      case "MAX": return Math.max(...values);
      case "MIN": return Math.min(...values);
      case "COUNT": return values.length;
      default: return values.reduce((a, b) => a + b, 0);
    }
  };

  const fmtVal = (val: number, yf: any): string => {
    const dps = yf.decimalPlaces ?? 2;
    let v = val;
    const u = yf.unit || "";
    if (u === "wan" || u === "万") v = val / 10000;
    else if (u === "yi" || u === "亿") v = val / 100000000;
    else if (u === "qian" || u === "千") v = val / 1000;
    else if (u === "%") v = val * 100;
    return v.toFixed(dps) + (yf.unitSuffix || (u && u !== "custom" ? u : ""));
  };

  const groups = new Map<string, Record<string, number[]>>();
  for (const r of rows) {
    const xVal = String(r[xField] ?? "");
    if (!groups.has(xVal)) groups.set(xVal, {});
    const entry = groups.get(xVal)!;
    for (const yf of yFields) {
      if (!entry[yf.field]) entry[yf.field] = [];
      entry[yf.field].push(Number(r[yf.field]) || 0);
    }
  }

  const aggData = Array.from(groups.entries()).map(([xVal, vals]) => {
    const item: any = { _x: xVal };
    for (const yf of yFields) item[yf.field] = aggFn(vals[yf.field] || [], yf.aggregation || "SUM");
    return item;
  });

  if (sortOrder !== "none" && yFields.length > 0) {
    const fy = yFields[0].field;
    aggData.sort((a: any, b: any) => sortOrder === "asc" ? a[fy] - b[fy] : b[fy] - a[fy]);
  }

  const categories = aggData.map((d: any) => d._x);

  // GAUGE / GAUGEFULL
  if (chartType === "gauge" || chartType === "gaugeFull") {
    const gv = Number(aggData[0]?.[yFields[0].field]) || 0;
    return {
      series: [{
        type: "gauge", center: ["50%", "55%"], radius: "85%",
        startAngle: 210, endAngle: -30, min: 0, max: Math.max(gv * 1.5, 100),
        progress: { show: chartType === "gauge", width: 12, roundCap: true, itemStyle: { color: yFields[0].color || "#1677ff" } },
        axisLine: { lineStyle: { width: 12, color: [[1, "#f0f0f0"]] } },
        axisTick: { show: false }, splitLine: { show: false }, axisLabel: { show: false },
        pointer: { show: chartType === "gaugeFull", length: "60%", width: 4 },
        detail: { valueAnimation: true, fontSize: 28, offsetCenter: [0, "40%"], formatter: (v: number) => fmtVal(v, yFields[0]) },
        title: { show: true, offsetCenter: [0, "70%"], fontSize: 14 },
        data: [{ value: gv, name: title || aggData[0]?._x || yFields[0].field }],
      }],
    };
  }

  // METRIC CARD
  if (chartType === "metricCard") {
    return { _type: "metricCard", value: fmtVal(Number(aggData[0]?.[yFields[0].field]) || 0, yFields[0]), title: title || yFields[0].field };
  }

  // TABLE
  if (chartType === "table") {
    const cols = [xField, ...yFields.map((yf: any) => yf.field)];
    return { _type: "table", columns: cols, rows: aggData };
  }

  // PIE
  if (chartType === "pie") {
    return {
      title: { text: title, left: "center", textStyle: { fontSize: 13 } },
      tooltip: { trigger: "item" as const },
      legend: { bottom: 0, textStyle: { fontSize: 11 } },
      series: [{
        type: "pie" as const, radius: ["35%", "60%"],
        data: aggData.map((d: any) => ({ name: d._x, value: Number(d[yFields[0].field]) || 0 })),
        label: { show: showLabel, fontSize: 10 },
      }],
    };
  }

  // HORIZONTAL BAR
  if (chartType === "horizontalBar") {
    return {
      title: { text: title, left: "center", textStyle: { fontSize: 13 } },
      tooltip: { trigger: "axis" as const },
      legend: { bottom: 0, textStyle: { fontSize: 11 } },
      grid: { left: 80, right: 60, top: 40, bottom: 40 },
      xAxis: { type: "value" as const, axisLabel: { fontSize: 10 } },
      yAxis: { type: "category" as const, data: categories, axisLabel: { fontSize: 10 } },
      series: yFields.map((yf) => ({
        name: yf.field + "(" + yf.aggregation + ")", type: "bar" as const,
        data: aggData.map((d: any) => Number(d[yf.field]) || 0), barMaxWidth: 30,
        label: { show: showLabel, position: "right" as const, fontSize: 10, formatter: (p: any) => fmtVal(p.value, yf) },
        itemStyle: yf.color ? { color: yf.color } : undefined,
      })),
    };
  }

  // COMBO
  if (chartType === "combo") {
    return {
      title: { text: title, left: "center", textStyle: { fontSize: 13 } },
      tooltip: { trigger: "axis" as const },
      legend: { bottom: 0, textStyle: { fontSize: 11 } },
      grid: { left: 60, right: 20, top: 40, bottom: 40 },
      xAxis: { type: "category" as const, data: categories, axisLabel: { fontSize: 10, rotate: categories.length > 6 ? 30 : 0 } },
      yAxis: { type: "value" as const, axisLabel: { fontSize: 10 } },
      series: yFields.map((yf, idx) => ({
        name: yf.field + "(" + yf.aggregation + ")", type: (idx === 0 ? "bar" : "line") as "bar" | "line",
        data: aggData.map((d: any) => Number(d[yf.field]) || 0), barMaxWidth: 30,
        smooth: idx > 0 ? lineSmooth : undefined,
        label: { show: showLabel, position: labelPos as any, fontSize: 10, formatter: (p: any) => fmtVal(p.value, yf) },
        itemStyle: yf.color ? { color: yf.color } : undefined,
      })),
    };
  }

  // BAR / LINE (default)
  return {
    title: { text: title, left: "center", textStyle: { fontSize: 13 } },
    tooltip: { trigger: "axis" as const },
    legend: { bottom: 0, textStyle: { fontSize: 11 } },
    grid: { left: 60, right: 20, top: 40, bottom: 40 },
    xAxis: { type: "category" as const, data: categories, axisLabel: { fontSize: 10, rotate: categories.length > 6 ? 30 : 0 } },
    yAxis: { type: "value" as const, axisLabel: { fontSize: 10 } },
    series: yFields.map((yf) => ({
      name: yf.field + "(" + yf.aggregation + ")", type: chartType as string,
      data: aggData.map((d: any) => Number(d[yf.field]) || 0), barMaxWidth: 30,
      smooth: chartType === "line" ? lineSmooth : undefined,
      label: { show: showLabel, position: labelPos as any, fontSize: 10, formatter: (p: any) => fmtVal(p.value, yf) },
      itemStyle: yf.color ? { color: yf.color } : undefined,
    })),
  };
})


function handleAddStep(e: any) {
  const type = e.key as string;
  const newStep: ProcessingStep = {
    stepId: 'step_' + (++stepIdCounter),
    stepType: type as ProcessingStep['stepType'],
    config: type === 'filter' ? { field: '', operator: 'eq', value: '' }
      : type === 'groupBy' ? { groupFields: [], aggregations: [] }
      : type === 'fieldSetting' ? { visibleFields: [] }
      : type === 'dataMerge' ? { relations: [] as any[] }
      : type === 'chart' ? { chartType: 'bar', title: '', xField: '', yFields: [], sortOrder: 'none', lineSmooth: true, showLabel: false }
      : { fieldName: '', expression: '' },
  };
  steps.value.push(newStep);
  currentStepIndex.value = steps.value.length - 1;
}

function removeStep(index: number) {
  steps.value.splice(index, 1);
  if (currentStepIndex.value >= steps.value.length) currentStepIndex.value = Math.max(0, steps.value.length - 1);
}

function selectStep(index: number) { currentStepIndex.value = index; nextTick(() => { setTimeout(refreshPreview, 200); }); }

function addYField() {
  if (!currentStep.value || currentStep.value.stepType !== 'chart') return;
  const cfg = currentStep.value.config as any;
  if (!cfg.yFields) cfg.yFields = [];
  cfg.yFields.push({ field: '', aggregation: 'SUM' });
}

function addAggregation() {
  const cfg = stepConfig.value.groupBy as StepConfig['groupBy'];
  if (!cfg.aggregations) cfg.aggregations = [];
  cfg.aggregations.push({ field: '', method: 'SUM' });
}

function removeAggregation(index: number) {
  const cfg = stepConfig.value.groupBy as StepConfig['groupBy'];
  cfg.aggregations.splice(index, 1);
}

// ===== 计算字段 SQL 编辑器增强 =====
const validateLoading = ref(false);
const validateResult = ref<{ valid: boolean; sampleValue: any; error: string | null } | null>(null);

const sqlFunctions = [
  { name: 'SUM()', template: 'SUM()' },
  { name: 'AVG()', template: 'AVG()' },
  { name: 'COUNT()', template: 'COUNT()' },
  { name: 'COALESCE(…,0)', template: 'COALESCE(, 0)' },
  { name: 'CAST(… AS …)', template: 'CAST( AS )' },
  { name: 'CASE WHEN', template: 'CASE WHEN  THEN  ELSE  END' },
  { name: 'ROUND(…,2)', template: 'ROUND(, 2)' },
];

const exprTextareaRef = ref<any>(null);

function getTextareaCursor(): { start: number; end: number } {
  const el = exprTextareaRef.value?.$el?.querySelector?.('textarea')
    || exprTextareaRef.value?.resizableTextArea?.textArea
    || exprTextareaRef.value?.$el;
  if (el) {
    return { start: el.selectionStart ?? 0, end: el.selectionEnd ?? 0 };
  }
  return { start: 0, end: 0 };
}

function insertSqlFn(template: string) {
  if (!currentStep.value || currentStep.value.stepType !== 'computedField') return;
  const cfg = currentStep.value.config as StepConfig['computedField'];
  const pos = getTextareaCursor();
  const expr = cfg.expression || '';
  cfg.expression = expr.substring(0, pos.start) + ' ' + template + ' ' + expr.substring(pos.end);
}

function insertAtCursor(op: string) {
  if (!currentStep.value || currentStep.value.stepType !== 'computedField') return;
  const cfg = currentStep.value.config as StepConfig['computedField'];
  const pos = getTextareaCursor();
  const expr = cfg.expression || '';
  cfg.expression = expr.substring(0, pos.start) + ' ' + op + ' ' + expr.substring(pos.end);
}

function insertField(fieldCode: string) {
  if (!currentStep.value || currentStep.value.stepType !== 'computedField') return;
  if (!fieldCode) return;
  const cfg = currentStep.value.config as StepConfig['computedField'];
  const pos = getTextareaCursor();
  const expr = cfg.expression || '';
  cfg.expression = expr.substring(0, pos.start) + '"' + fieldCode + '"' + expr.substring(pos.end);
}

// ===== 图表步骤字段列表面板 =====
const chartFieldSearch = ref('');
const filteredChartFields = computed(() => {
  if (!chartFieldSearch.value) return availableFields.value;
  const kw = chartFieldSearch.value.toLowerCase();
  return availableFields.value.filter((f: any) =>
    f.code.toLowerCase().includes(kw) || f.name.toLowerCase().includes(kw)
  );
});

function insertFieldToChart(fieldCode: string) {
  const cfg = stepConfig.value.chart as any;
  if (!cfg.xField) {
    cfg.xField = fieldCode;
  } else if (!cfg.yFields || cfg.yFields.length === 0) {
    if (!cfg.yFields) cfg.yFields = [];
    cfg.yFields.push({ field: fieldCode, aggregation: 'SUM' });
  }
}

async function validateComputedExpression() {
  if (!currentStep.value || currentStep.value.stepType !== 'computedField') return;
  const cfg = currentStep.value.config as StepConfig['computedField'];
  if (!cfg.expression || !cfg.expression.trim()) { validateResult.value = { valid: false, error: '表达式为空', sampleValue: null }; return; }
  if (cfg.expression.includes('""')) { validateResult.value = { valid: false, error: '表达式中存在空字段名(“”)，请检查并替换为实际字段', sampleValue: null }; return; }
  validateLoading.value = true;
  validateResult.value = null;
  try {
    const result = await post<any>('/api/admin/analysis-tables/' + tableId.value + '/validate-expression', { expression: cfg.expression });
    validateResult.value = result;
  } catch (e: any) {
    validateResult.value = { valid: false, error: e?.message || '验证失败', sampleValue: null };
  } finally {
    validateLoading.value = false;
  }
}

const addMergeRelation = () => {
  if (!currentStep.value || currentStep.value.stepType !== 'dataMerge') return;
  const cfg = currentStep.value.config as StepConfig['dataMerge'];
  if (!cfg.relations) cfg.relations = [];
  cfg.relations.push({ rightTableName: '', rightDatasetId: '', joinType: 'LEFT', conditions: [{ leftField: '', rightField: '', operator: '=' }], cardinality: 'many_to_one' });
  // Ensure table list is loaded
  if (tableList.value.length === 0) loadTableList();
};
const loadTableList = async () => {
  tableListLoading.value = true;
  try {
    const resp = await get<any>('/api/admin/analysis-tables/' + tableId.value + '/fields');
    tableList.value = resp.tables || [];
  } catch { tableList.value = []; }
  finally { tableListLoading.value = false; }
};
const onTableChange = () => {
  if (!selectedTable.value) return;
  // Reload fields filtered by the selected table
  if (datasetId.value) loadFields(datasetId.value, selectedTable.value);
  // Trigger preview refresh
  nextTick(() => { setTimeout(refreshPreview, 300); });
};

// ===== 计算字段弹窗 =====
const computedFieldModalVisible = ref(false);

function openComputedFieldModal() {
  computedFieldModalVisible.value = true;
}

function handleComputedFieldConfirm(payload: { fieldName: string; expression: string }) {
  // Update the current step's config
  if (!currentStep.value || currentStep.value.stepType !== 'computedField') return;
  const cfg = currentStep.value.config as any;
  cfg.fieldName = payload.fieldName;
  cfg.expression = payload.expression;
  computedFieldModalVisible.value = false;
  syncComputedFields();
  message.success('计算字段已保存：' + payload.fieldName);
}

// ===== 数据预览刷新 =====
async function refreshPreview() {
  if (!tableId.value) return;
  previewLoading.value = true;
  try {
    const body: any = { selectedTable: selectedTable.value };
    if (steps.value.length > 0) {
      body.flowConfig = steps.value;
    }
    const result = await post<any>('/api/admin/analysis-tables/' + tableId.value + '/preview', body);
    previewRows.value = result.rows || [];
    previewTotal.value = result.total || 0;
    previewSql.value = result.generatedSql || '';
    if (result.columns && result.columns.length > 0) {
      previewColumns.value = result.columns;
    } else if (previewRows.value.length > 0) {
      previewColumns.value = Object.keys(previewRows.value[0]).map(k => ({ key: k, title: k }));
    }
  } catch (e: any) {
    message.error(e?.message || '预览失败');
    previewRows.value = [];
    previewColumns.value = [];
  } finally {
    previewLoading.value = false;
    // 预览刷新后联动刷新图表数据
    fetchChartData();
  }
}

// ===== 图表数据查询（全量聚合） =====
async function fetchChartData() {
  if (!tableId.value || !currentStep.value || currentStep.value.stepType !== 'chart') return;
  const cfg = currentStep.value.config as any;
  if (!cfg.xField || !cfg.yFields || cfg.yFields.length === 0) {
    message.warning('????X????????Y???');
    return;
  }
  chartDataLoading.value = true;
  try {
    const payload: any = {
      tableName: selectedTable.value || undefined,
      dimensions: [cfg.xField],
      measures: cfg.yFields.map((y: any) => ({ field: y.field, aggregation: y.aggregation || 'SUM' })),
      limit: 5000,
    };
    if (chartFilterField.value) {
      payload.filters = [{ field: chartFilterField.value, operator: chartFilterOp.value, value: chartFilterValue.value }];
    }
    if (cfg.sortOrder && cfg.sortOrder !== 'none') {
      payload.orderBy = [{ field: cfg.yFields[0].field, direction: cfg.sortOrder }];
    }
    const result = await post<any>('/api/admin/analysis-tables/' + tableId.value + '/query', payload);
    chartDataRows.value = result.rows || [];
  } catch (e: any) {
    console.error('图表数据查询失败:', e);
    chartDataRows.value = [];
  } finally {
    chartDataLoading.value = false;
  }
}

// ===== 复制 SQL =====
function copySql() {
  if (!previewSql.value) return;
  navigator.clipboard.writeText(previewSql.value).then(() => {
    message.success('SQL 已复制到剪贴板');
  }).catch(() => {
    message.error('复制失败');
  });
}

// ===== 保存分析表 =====
async function handleSave() {
  if (!tableId.value) return;
  saving.value = true;
  try {
  // Persist field aliases to fieldSetting step
  const fsIdx = steps.value.findIndex(s => s.stepType === 'fieldSetting');
  if (fsIdx >= 0) {
    steps.value[fsIdx].config = { ...steps.value[fsIdx].config, fieldAliases: { ...fieldAliases.value } };
  }
    await put('/api/admin/analysis-tables/' + tableId.value, {
      flowConfig: steps.value,
      selectedTable: selectedTable.value,
    });
    message.success('保存成功');
    refreshPreview();
  } catch (e: any) {
    message.error(e?.message || '保存失败');
  } finally {
    saving.value = false;
  }
}

// ===== 表格单元格格式化 =====
function formatCell(record: any, key: string): string {
  const val = record[key];
  if (val === null || val === undefined) return '-';
  if (typeof val === 'number') return String(val);
  return String(val);
}





// ===== Pipeline-Driven Dynamic Workspace Helpers =====
const selectedToolType = ref('computedField');
function isSimpleFieldActive(code: string): boolean {
  if (!currentStep.value) return false;
  const cfg = currentStep.value.config as any;
  if (currentStep.value.stepType === "filter" && cfg.field === code) return true;
  if (currentStep.value.stepType === "groupBy") {
    if ((cfg.groupFields || []).includes(code)) return true;
    if ((cfg.aggregations || []).some((a: any) => a.field === code)) return true;
  }
  if (currentStep.value.stepType === "dataMerge") {
    for (const rel of (cfg.relations || [])) {
      for (const cond of (rel.conditions || [])) {
        if (cond.leftField === code || cond.rightField === code) return true;
      }
    }
  }
  return false;
}

function onSimpleFieldClick(code: string) {
  if (!currentStep.value) return;
  const cfg = currentStep.value.config as any;
  if (currentStep.value.stepType === "filter") {
    cfg.field = code;
  } else if (currentStep.value.stepType === "groupBy") {
    if (!cfg.groupFields) cfg.groupFields = [];
    if (!cfg.groupFields.includes(code)) cfg.groupFields.push(code);
  } else if (currentStep.value.stepType === "dataMerge") {
    if (!cfg.relations || cfg.relations.length === 0) return;
    const lastRel = cfg.relations[cfg.relations.length - 1];
    if (!lastRel.conditions || lastRel.conditions.length === 0) return;
    const lastCond = lastRel.conditions[lastRel.conditions.length - 1];
    if (!lastCond.leftField) lastCond.leftField = code;
    else if (!lastCond.rightField) lastCond.rightField = code;
  }
}

onMounted(async () => {
  if (!tableId.value) return;
  try {
    saving.value = true;
    const detail = await get<any>('/api/admin/analysis-tables/' + tableId.value);
    tableName.value = detail.tableName;
    datasetId.value = detail.datasetId;
    selectedTable.value = detail.selectedTable || '';
    if (detail.datasetId) {
      await loadTableList();
      // 恢复上次选中的表，若没有则默认选第一个
      if (!selectedTable.value && tableList.value.length > 0) {
        selectedTable.value = tableList.value[0];
      }
      // 按选中的表加载字段
      if (selectedTable.value) {
        await loadFields(detail.datasetId, selectedTable.value);
      } else {
        await loadFields(detail.datasetId);
      }
      loadPreviewCols();
    }
    if (detail.flowConfig) {
      let parsed: any[] = [];
      if (Array.isArray(detail.flowConfig)) parsed = detail.flowConfig;
      else if (typeof detail.flowConfig === 'string') { try { parsed = JSON.parse(detail.flowConfig); } catch { } }
      steps.value = parsed;
      if (parsed.length > 0) stepIdCounter = parsed.length;
      // Migrate old chart yFields: string[] -> { field, aggregation }[]
      for (const step of steps.value) {
        if (step.stepType === 'chart') {
          const cfg = step.config as any;
          if (cfg.yFields && cfg.yFields.length > 0) {
            cfg.yFields = cfg.yFields.map((y: any) =>
              typeof y === 'string' ? { field: y, aggregation: 'SUM' } : y
            );
          }
          if (!cfg.sortOrder) cfg.sortOrder = 'none';
        }
      }
      syncComputedFields();
      // Restore field aliases from saved config
      const fsStep = steps.value.find(s => s.stepType === 'fieldSetting');
      if (fsStep && (fsStep.config as any).fieldAliases) {
        fieldAliases.value = { ...(fsStep.config as any).fieldAliases };
      }
    }

  } catch (e: any) { message.error(e?.message || '加载分析表失败'); }
  finally { saving.value = false; }
});




// 图表步骤配置变更时自动刷新图表数据
watch([currentStep, () => currentStep.value?.config], () => {
  if (currentStep.value?.stepType === 'chart') {
    fetchChartData();
  } else if (currentStep.value) {
    refreshPreview();
  }
}, { deep: true });
</script>
<style scoped>
.analysis-editor { display: flex; flex-direction: column; height: 100vh; background: #f5f5f5; overflow: hidden; }

/* ===== 顶部操作栏 ===== */
.editor-topbar { display: flex; align-items: center; justify-content: space-between; padding: 0 16px; height: 48px; background: #fff; border-bottom: 1px solid #e8e8e8; flex-shrink: 0; }
.topbar-left { display: flex; align-items: center; gap: 10px; }
.topbar-title { font-size: 14px; font-weight: 600; color: #262626; }

/* ===== 三栏主体 ===== */
.editor-body { display: flex; flex: 1; min-height: 0; overflow: hidden; }

/* 左侧字段面板 */
.editor-left-panel { width: 240px; flex-shrink: 0; background: #fafafa; border-right: 1px solid #e8e8e8; display: flex; flex-direction: column; padding: 12px 10px; overflow: hidden; }
.left-panel-header { font-size: 13px; font-weight: 600; color: #262626; margin-bottom: 8px; }
.field-type-groups { flex: 1; overflow-y: auto; }
.field-type-group { margin-bottom: 8px; }
.field-type-label { font-size: 11px; color: #8c8c8c; padding: 2px 0; margin-bottom: 2px; font-weight: 500; text-transform: uppercase; letter-spacing: 0.5px; }
.field-item { display: flex; align-items: center; gap: 6px; padding: 5px 8px; border-radius: 4px; cursor: pointer; transition: background 0.15s; font-size: 12px; }
.field-item:hover { background: #e6f4ff; }
.field-item-active { background: #e6f4ff; border: 1px solid #91caff; }
.field-type-icon { width: 16px; font-size: 11px; flex-shrink: 0; color: #8c8c8c; text-align: center; }
.field-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #434343; }

/* 中间画布 */
.editor-canvas { flex: 1; display: flex; flex-direction: column; min-width: 0; background: #fff; border-right: 1px solid #e8e8e8; overflow: hidden; }
.canvas-toolbar { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-bottom: 1px solid #f0f0f0; flex-shrink: 0; background: #fafafa; }
.canvas-title { font-size: 13px; font-weight: 500; color: #262626; margin-left: auto; }
.canvas-filter-bar { display: flex; align-items: center; gap: 6px; padding: 6px 12px; border-bottom: 1px solid #f0f0f0; background: #fffbe6; flex-shrink: 0; }
.canvas-chart-area { flex: 1; min-height: 0; padding: 16px; display: flex; align-items: center; justify-content: center; }
.canvas-placeholder { text-align: center; color: #bfbfbf; user-select: none; }
.canvas-placeholder-text { font-size: 14px; margin: 12px 0 4px; }
.canvas-placeholder-hint { font-size: 12px; color: #d9d9d9; }

/* 右侧配置面板 */
.editor-right-panel { width: 320px; flex-shrink: 0; background: #fff; border-left: 1px solid #e8e8e8; display: flex; flex-direction: column; overflow: hidden; }
.config-tabs { flex-shrink: 0; }
.config-tabs :deep(.ant-tabs-nav) { margin-bottom: 0; padding: 0 12px; }
.config-scroll { padding: 12px; overflow-y: auto; max-height: 45vh; }

/* Y字段配置 */
.yfield-config-item { margin-bottom: 6px; padding: 6px; background: #fafafa; border-radius: 4px; }
.yfield-extras { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.yfield-mini-label { font-size: 10px; color: #b8b8b8; white-space: nowrap; }

/* Pipeline 处理步骤 */
.pipeline-section { flex: 1; border-top: 2px solid #f0f0f0; display: flex; flex-direction: column; overflow: hidden; }
.pipeline-header { display: flex; align-items: center; justify-content: space-between; padding: 8px 12px; font-size: 13px; font-weight: 600; color: #262626; flex-shrink: 0; }
.pipeline-source { padding: 4px 12px 8px; flex-shrink: 0; }
.pipeline-source-label { font-size: 11px; color: #8c8c8c; display: block; margin-bottom: 2px; }
.pipeline-steps { flex: 1; overflow-y: auto; padding: 0 12px 12px; }
.pipeline-step { display: flex; align-items: center; gap: 6px; padding: 6px 8px; border-radius: 4px; cursor: pointer; font-size: 12px; transition: background 0.15s; margin-bottom: 2px; border: 1px solid transparent; }
.pipeline-step:hover { background: #fafafa; border-color: #e8e8e8; }
.pipeline-step-active { background: #e6f4ff; border-color: #91caff; }
.pipeline-step-icon { color: #1677ff; font-size: 13px; flex-shrink: 0; width: 16px; }
.pipeline-step-type { font-weight: 500; color: #1677ff; flex-shrink: 0; font-size: 11px; }
.pipeline-step-summary { flex: 1; color: #8c8c8c; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; }
.pipeline-step-del { flex-shrink: 0; opacity: 0; transition: opacity 0.15s; padding: 0; min-width: 16px; }
.pipeline-step:hover .pipeline-step-del { opacity: 1; }

/* 保留原有样式 */
.config-title { font-size: 14px; font-weight: 600; margin-bottom: 12px; }
.agg-item { margin-bottom: 8px; padding: 8px; background: #fafafa; border-radius: 6px; }

/* 配置面板分节 */
.config-section { margin-bottom: 14px; }
.config-section-title { font-size: 12px; font-weight: 600; color: #595959; margin-bottom: 6px; padding-bottom: 4px; border-bottom: 1px solid #f0f0f0; }

/* 字段映射区 */
.field-mapping-card { padding: 8px; background: #fafafa; border-radius: 6px; margin-bottom: 6px; border: 1px solid #f0f0f0; }
.field-mapping-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px; }
.field-mapping-index { font-size: 11px; color: #1677ff; font-weight: 500; }
.field-mapping-row { display: flex; gap: 4px; margin-bottom: 4px; }
.field-mapping-extras { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.mini-label { font-size: 10px; color: #b8b8b8; white-space: nowrap; }

/* 样式面板 */
.style-row { display: flex; align-items: center; justify-content: space-between; padding: 4px 0; font-size: 12px; }
.color-presets { display: flex; flex-direction: column; gap: 4px; }
.color-preset-item { display: flex; align-items: center; gap: 8px; padding: 5px 8px; border-radius: 4px; cursor: pointer; transition: background 0.15s; }
.color-preset-item:hover { background: #f0f5ff; }
.color-preset-swatch { display: flex; gap: 3px; }
.color-preset-dot { width: 14px; height: 14px; border-radius: 50%; }
.color-preset-name { font-size: 11px; color: #595959; }

/* 画布加载态 */
.canvas-loading { display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; }

/* 计算字段 SQL 编辑器 */
.sql-textarea { font-family: 'Consolas', 'Monaco', monospace; font-size: 13px; }
.sql-toolbar { display: flex; flex-direction: column; gap: 6px; margin-top: 6px; }
.sql-toolbar-group { display: flex; flex-wrap: wrap; gap: 4px; }
.sql-tag { cursor: pointer; font-size: 11px; }
.sql-op-tag { display: inline-block; padding: 1px 6px; background: #f0f5ff; border: 1px solid #91caff; border-radius: 4px; font-size: 12px; cursor: pointer; font-family: 'Consolas', monospace; }
.field-tags { display: flex; flex-wrap: wrap; gap: 4px; }
.field-ref-tag { cursor: pointer; }
.validate-ok { font-size: 12px; color: #52c41a; }
.validate-err { font-size: 12px; color: #ff4d4f; }


/* ===== 响应式布局修复 ===== */

/* 面板宽度改用 clamp 自适应 */
.editor-left-panel {
  width: clamp(180px, 18vw, 240px) !important;
  min-width: 160px;
}
.editor-right-panel {
  width: clamp(240px, 22vw, 320px) !important;
  min-width: 220px;
}

/* 移除 canvas 的重复右边框（right-panel 已有左边框） */
.editor-canvas {
  border-right: none !important;
}

/* 小屏幕适配 */
@media (max-width: 1100px) {
  .editor-left-panel {
    width: 180px !important;
    min-width: 0;
  }
  .editor-right-panel {
    width: 240px !important;
    min-width: 0;
  }
  .config-scroll {
    max-height: 35vh !important;
  }
}

@media (max-width: 900px) {
  .editor-body {
    flex-direction: column !important;
  }
  .editor-left-panel,
  .editor-right-panel {
    width: 100% !important;
    max-height: 35vh;
    flex-shrink: 1 !important;
  }
  .editor-right-panel {
    border-left: none !important;
    border-top: 2px solid #e8e8e8;
  }
}

/* 步骤配置面板滚动优化 */
.step-config-panel {
  max-height: 45vh;
  overflow-y: auto;
}

/* 预览区可拖拽调整高度 */
.editor-preview {
  resize: vertical;
  overflow: auto;
  min-height: 120px;
}

</style>