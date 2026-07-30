<template>
  <div class="filter-attr">
    <a-form layout="vertical" size="small">
      <div class="config-flow-hint">
        <div class="flow-title">筛选器配置流程</div>
        <div class="flow-steps">选择控件 -> 设置选项来源 -> 映射目标字段 -> 预览验证</div>
      </div>

      <a-form-item label="标题">
        <a-input v-model:value="element.filterConfig!.title" @change="onChange" />
      </a-form-item>

      <a-form-item label="类型">
        <a-select v-model:value="element.filterConfig!.filterType" @change="onChange">
          <a-select-option value="select">下拉选择</a-select-option>
          <a-select-option value="checkbox">复选框</a-select-option>
          <a-select-option value="input">输入框</a-select-option>
          <a-select-option value="dateRange">日期范围</a-select-option>
        </a-select>
      </a-form-item>

      <template v-if="usesOptionSource">
        <a-form-item label="选项模式">
          <a-select :value="optionSourceMode" @change="onOptionSourceModeChange">
            <a-select-option value="field">字段值</a-select-option>
            <a-select-option value="static">固定选项</a-select-option>
          </a-select>
        </a-form-item>

        <a-form-item v-if="optionSourceMode === 'field'" label="选项来源字段">
          <div class="binding-entry">
            <div class="binding-summary">
              <div class="binding-summary-title">{{ sourceSummaryText }}</div>
              <div class="binding-summary-desc">先选择图表，再从该图表实际数据字段生成筛选选项。</div>
            </div>
            <a-button size="small" type="primary" @click="showOptionSourceModal">设置</a-button>
          </div>
          <div class="intent-note">选项来源只决定控件里展示哪些值；筛选作用到哪些图表，请在“绑定字段”里设置。</div>
        </a-form-item>

        <a-form-item v-if="usesOptionSource && optionSourceMode === 'static'" label="固定选项（每行一个）">
          <a-textarea
            :value="optionsText"
            @change="onOptionsChange"
            :rows="4"
            placeholder="选项1&#10;选项2&#10;选项3"
          />
        </a-form-item>
      </template>

      <a-form-item label="关联图表 / 绑定字段">
        <div class="binding-entry">
          <div class="binding-summary">
            <div class="binding-summary-title">{{ bindingSummaryText }}</div>
            <div class="binding-summary-desc">筛选值会传给已绑定图表的来源表字段。</div>
          </div>
          <a-space size="small">
            <a-button v-if="missingMappings.length > 0" size="small" danger @click="clearMissingMappings">清理失效</a-button>
            <a-button size="small" type="primary" @click="showFieldBindingModal">设置</a-button>
          </a-space>
        </div>
        <div class="intent-note">
          {{ referenceFieldDisabled ? '可为多个图表分别绑定字段；已绑定字段的图表会响应筛选器。' : '当前只有一个可绑定图表，设置字段后即可响应筛选器。' }}
        </div>
        <div v-for="mapping in missingMappings" :key="mapping.componentId" class="mapping-missing">
          <span>目标组件不存在或不在当前页：{{ mapping.componentId }}</span>
          <a-button size="small" type="link" danger @click="removeMissingMapping(mapping.componentId)">清理</a-button>
        </div>
      </a-form-item>

      <a-form-item label="预览状态">
        <div class="filter-preview-status">
          <strong>{{ sourceSummaryText }}</strong>
          <span>{{ bindingSummaryText }}</span>
        </div>
      </a-form-item>
    </a-form>

    <a-modal
      v-model:open="optionSourceModalVisible"
      title="设置选项来源"
      width="860px"
      :footer="null"
      destroy-on-close
    >
      <div class="binding-modal">
        <div class="binding-toolbar">
          <div>
            <div class="binding-modal-title">{{ sourceSummaryText }}</div>
            <div class="binding-modal-subtitle">选择一个图表，再选择这个图表实际数据口径里的字段作为下拉/复选选项来源。</div>
          </div>
          <a-button size="small" :loading="fieldsLoading" @click="loadFilterFields">刷新字段</a-button>
        </div>

        <div class="binding-field-layout">
          <div class="binding-chart-panel">
            <div class="binding-panel-title">图表</div>
            <a-input
              v-model:value="optionSourceChartSearch"
              class="binding-chart-search"
              size="small"
              allow-clear
              placeholder="搜索组件"
            />
            <button
              v-for="chart in filteredOptionSourceCharts"
              :key="componentKey(chart)"
              type="button"
              :class="['binding-chart-item', { active: selectedOptionSourceChartId === componentKey(chart) }]"
              @click="selectOptionSourceChart(chart)"
            >
              <span class="binding-chart-main">{{ chartDisplayName(chart) }}</span>
              <span class="binding-chart-meta">
                <a-tag :color="chartSourceColor(chart)">{{ chartSourceLabel(chart) }}</a-tag>
                <span :class="['binding-chart-status', optionSourceMatchesChart(chart) ? 'ok' : 'pending']">
                  {{ optionSourceMatchesChart(chart) ? '当前来源' : '可选择' }}
                </span>
              </span>
            </button>
          </div>

          <div class="binding-source-panel">
            <template v-if="selectedOptionSourceChart">
              <div class="binding-panel-title">来源字段</div>
              <div class="binding-source-info">
                <span>{{ chartDisplayName(selectedOptionSourceChart) }}</span>
                <strong>{{ chartSourceDetail(selectedOptionSourceChart) }}</strong>
              </div>
              <a-select
                :value="selectedOptionSourceField"
                class="binding-field-select"
                show-search
                option-filter-prop="label"
                :get-popup-container="getPopupContainer"
                :dropdown-match-select-width="false"
                allow-clear
                placeholder="选择用于生成筛选选项的字段"
                :options="selectedOptionSourceSelectOptions"
                :loading="selectedOptionSourceChartLoading"
                @change="onOptionSourceFieldSelect"
              />
              <div class="binding-recommendation">推荐：{{ recommendedFieldLabel(selectedOptionSourceChart) || '暂无可推荐字段' }}</div>
              <div class="binding-field-list">
                <div v-for="group in selectedOptionSourceFieldGroups" :key="group.label" class="binding-field-group">
                  <div class="binding-field-group-title">{{ group.label }}</div>
                  <button
                    v-for="field in group.fields"
                    :key="field.value"
                    type="button"
                    :class="['binding-field-option', { active: selectedOptionSourceField === field.value }]"
                    @click="onOptionSourceFieldSelect(field.value)"
                  >
                    <span>{{ field.label }}</span>
                    <small>{{ field.value }}</small>
                  </button>
                </div>
              </div>
              <a-empty
                v-if="!selectedOptionSourceChartLoading && selectedOptionSourceFieldOptions.length === 0"
                description="该图表暂无可选字段"
                class="binding-field-empty"
              />
            </template>
            <a-empty v-else description="请选择图表" class="binding-field-empty" />
          </div>

          <div class="binding-result-panel">
            <div class="binding-panel-title">当前来源</div>
            <template v-if="selectedOptionSourceChart && selectedOptionSourceField">
              <div class="binding-result-card">
                <div class="binding-result-label">图表</div>
                <div class="binding-result-value">{{ chartDisplayName(selectedOptionSourceChart) }}</div>
                <div class="binding-result-label">来源表</div>
                <div class="binding-result-value">{{ chartSourceDetail(selectedOptionSourceChart) }}</div>
                <div class="binding-result-label">字段</div>
                <div class="binding-result-value strong">{{ selectedOptionSourceFieldLabel }}</div>
                <a-button size="small" type="primary" block @click="openTargetBindingAfterSource">下一步：选择关联图表</a-button>
                <a-button size="small" danger block @click="clearOptionSource">清空来源</a-button>
              </div>
            </template>
            <div v-else class="binding-result-placeholder">请选择左侧图表，并从来源表字段中选择一个字段。</div>
          </div>
        </div>
      </div>
    </a-modal>

    <a-modal
      v-model:open="fieldBindingModalVisible"
      title="关联图表 / 绑定字段"
      width="860px"
      :footer="null"
      destroy-on-close
    >
      <div class="binding-modal">
        <div class="binding-toolbar">
          <div>
            <div class="binding-modal-title">{{ bindingSummaryText }}</div>
            <div class="binding-modal-subtitle">选择要响应筛选器的图表，再为每个图表选择接收筛选值的实际数据字段。</div>
          </div>
          <a-space size="small">
            <a-button v-if="missingMappings.length > 0" size="small" danger @click="clearMissingMappings">清理失效</a-button>
            <a-button size="small" :loading="fieldsLoading" @click="autoMatchFields">自动匹配</a-button>
            <a-button size="small" type="primary" @click="addBindingField">添加字段</a-button>
          </a-space>
        </div>

        <a-empty v-if="!bindingSelectionStarted" description="请添加字段" class="binding-empty">
          <template #description>
            <span>请添加字段</span>
          </template>
          <a-button type="primary" @click="addBindingField">添加字段</a-button>
        </a-empty>

        <div v-else class="binding-field-layout">
          <div class="binding-chart-panel">
            <div class="binding-panel-title">图表</div>
            <a-input
              v-model:value="bindingChartSearch"
              class="binding-chart-search"
              size="small"
              allow-clear
              placeholder="搜索组件"
            />
            <button
              v-for="chart in filteredBindingCharts"
              :key="componentKey(chart)"
              type="button"
              :class="['binding-chart-item', { active: selectedBindingChartId === componentKey(chart) }]"
              @click="selectBindingChart(chart)"
            >
              <span class="binding-chart-main">{{ chartDisplayName(chart) }}</span>
              <span class="binding-chart-meta">
                <a-tag :color="chartSourceColor(chart)">{{ chartSourceLabel(chart) }}</a-tag>
                <span :class="['binding-chart-status', mappingFieldValue(chart) ? 'ok' : 'pending']">
                  {{ mappingFieldValue(chart) ? '已绑定' : '未绑定' }}
                </span>
              </span>
            </button>
          </div>

          <div class="binding-source-panel">
            <template v-if="selectedBindingChart">
              <div class="binding-panel-title">来源字段</div>
              <div class="binding-source-info">
                <span>{{ chartDisplayName(selectedBindingChart) }}</span>
                <strong>{{ chartSourceDetail(selectedBindingChart) }}</strong>
              </div>
              <a-select
                :value="selectedBindingField"
                class="binding-field-select"
                show-search
                option-filter-prop="label"
                :get-popup-container="getPopupContainer"
                :dropdown-match-select-width="false"
                allow-clear
                placeholder="选择该来源表中与筛选器匹配的字段"
                :options="selectedBindingSelectOptions"
                :loading="selectedBindingChartLoading"
                @change="onBindingFieldSelect"
              />
              <div class="binding-recommendation">推荐：{{ recommendedFieldLabel(selectedBindingChart) || '暂无可推荐字段' }}</div>
              <a-button
                v-if="selectedBindingField && sameSourceSuggestionCount > 0"
                size="small"
                block
                @click="applySameSourceSuggestion"
              >
                应用到 {{ sameSourceSuggestionCount }} 个同来源图表
              </a-button>
              <div class="binding-field-list">
                <div v-for="group in selectedBindingFieldGroups" :key="group.label" class="binding-field-group">
                  <div class="binding-field-group-title">{{ group.label }}</div>
                  <button
                    v-for="field in group.fields"
                    :key="field.value"
                    type="button"
                    :class="['binding-field-option', { active: selectedBindingField === field.value }]"
                    @click="onBindingFieldSelect(field.value)"
                  >
                    <span>{{ field.label }}</span>
                    <small>{{ field.value }}</small>
                  </button>
                </div>
              </div>
              <a-empty
                v-if="!selectedBindingChartLoading && selectedBindingFieldOptions.length === 0"
                description="该图表暂无可绑定字段"
                class="binding-field-empty"
              />
            </template>
            <a-empty v-else description="请选择图表" class="binding-field-empty" />
          </div>

          <div class="binding-result-panel">
            <div class="binding-panel-title">已选字段</div>
            <template v-if="selectedBindingChart && selectedBindingField">
              <div class="binding-result-card">
                <div class="binding-result-label">图表</div>
                <div class="binding-result-value">{{ chartDisplayName(selectedBindingChart) }}</div>
                <div class="binding-result-label">来源表</div>
                <div class="binding-result-value">{{ chartSourceDetail(selectedBindingChart) }}</div>
                <div class="binding-result-label">字段</div>
                <div class="binding-result-value strong">{{ selectedBindingFieldLabel }}</div>
                <a-button size="small" danger block @click="removeTargetBinding(selectedBindingChart)">移除绑定</a-button>
              </div>
            </template>
            <div v-else class="binding-result-placeholder">请选择左侧图表，并从来源表字段中选择一个字段。</div>
          </div>
        </div>
      </div>
    </a-modal>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useDashboardEditorStore } from '@/stores/dashboardEditor';
import { getAnalysisFields } from '@/services/dashboardCenter';
import { getDatasetFields } from '@/services/dataCenter';
import type { EditorComponent } from '@/types/dashboard-center';
import type { DatasetField } from '@/types/data-center';
import {
  chartSourceKey as resolveDashboardChartSourceKey,
  filterFieldsForChartSource,
  normalizeFilterConfig,
  normalizeFilterOptionSource,
  resolveChartSourceScope,
  resolveFilterTargets,
  type DashboardChartSourceContext,
  type DashboardChartSourceScope,
  type DashboardFilterFieldOptionSource,
  type DashboardFilterTargetMapping,
} from '@shared/dashboardFilterLinkage';

const props = defineProps<{ element: EditorComponent }>();
const store = useDashboardEditorStore();

interface FieldOption {
  label: string;
  value: string;
  sourceId?: string;
  sourceTableName?: string | null;
  sourceScopeLabel?: string;
  type?: string;
}

interface FieldOptionGroup {
  label: string;
  fields: FieldOption[];
}

const fieldsLoading = ref(false);
const filterFields = ref<FieldOption[]>([]);
const chartFieldOptions = ref<Record<string, FieldOption[]>>({});
const chartSourceContexts = ref<Record<string, DashboardChartSourceContext>>({});
const chartFieldLoading = ref<Record<string, boolean>>({});
const fieldBindingModalVisible = ref(false);
const bindingSelectionStarted = ref(false);
const selectedBindingChartId = ref('');
const bindingChartSearch = ref('');
const optionSourceModalVisible = ref(false);
const selectedOptionSourceChartId = ref('');
const optionSourceChartSearch = ref('');

const filterPageId = computed(() => props.element.pageId || store.currentPageId || 'page_1');
const usesOptionSource = computed(() => {
  const type = props.element.filterConfig?.filterType;
  return type === 'select' || type === 'checkbox';
});
const optionSourceMode = computed(() => normalizeFilterOptionSource(props.element.filterConfig as any).mode);

const chartComponents = computed(() =>
  store.componentData.filter((component) => {
    if (component.innerType !== 'chart' && component.innerType !== 'metricCard') return false;
    return (component.pageId || 'page_1') === filterPageId.value;
  })
);

const filteredBindingCharts = computed(() => {
  const keyword = normalizedText(bindingChartSearch.value);
  if (!keyword) return chartComponents.value;
  return chartComponents.value.filter((chart) =>
    normalizedText(`${chartDisplayName(chart)} ${chartSourceDetail(chart)}`).includes(keyword)
  );
});

const filteredOptionSourceCharts = computed(() => {
  const keyword = normalizedText(optionSourceChartSearch.value);
  if (!keyword) return chartComponents.value;
  return chartComponents.value.filter((chart) =>
    normalizedText(`${chartDisplayName(chart)} ${chartSourceDetail(chart)}`).includes(keyword)
  );
});

const linkedCharts = computed(() => {
  return resolveFilterTargets(
    props.element as any,
    chartComponents.value as any,
    filterPageId.value,
  ).map((target) => target.component as EditorComponent);
});

const singleLinkedChart = computed(() => linkedCharts.value.length === 1 ? linkedCharts.value[0] : null);
const referenceFieldDisabled = computed(() => linkedCharts.value.length !== 1);

const missingMappings = computed(() =>
  (props.element.filterConfig?.targetMappings || []).filter((mapping) => mapping.status === 'missing')
);

const activeBindingCount = computed(() =>
  chartComponents.value.filter((chart) => Boolean(mappingFieldValue(chart))).length
);

const bindingSummaryText = computed(() => {
  const invalidCount = missingMappings.value.length;
  const text = `已绑定 ${activeBindingCount.value} 个字段`;
  return invalidCount > 0 ? `${text}，${invalidCount} 个失效` : text;
});

const selectedBindingChart = computed(() => {
  const selectedId = selectedBindingChartId.value;
  if (!selectedId) return null;
  return chartComponents.value.find((chart) => componentKeys(chart).includes(selectedId)) || null;
});

const selectedOptionSourceChart = computed(() => {
  const selectedId = selectedOptionSourceChartId.value;
  if (!selectedId) return null;
  return chartComponents.value.find((chart) => componentKeys(chart).includes(selectedId)) || null;
});

const selectedBindingFieldOptions = computed(() =>
  selectedBindingChart.value ? sourceFieldOptionsForChart(selectedBindingChart.value) : []
);

const selectedBindingFieldGroups = computed(() => groupFieldOptionsBySourceTable(selectedBindingFieldOptions.value));
const selectedBindingSelectOptions = computed(() => selectOptionsForFields(selectedBindingFieldOptions.value));
const selectedOptionSourceFieldOptions = computed(() =>
  selectedOptionSourceChart.value ? sourceFieldOptionsForChart(selectedOptionSourceChart.value) : []
);
const selectedOptionSourceFieldGroups = computed(() => groupFieldOptionsBySourceTable(selectedOptionSourceFieldOptions.value));
const selectedOptionSourceSelectOptions = computed(() => selectOptionsForFields(selectedOptionSourceFieldOptions.value));

const selectedBindingField = computed(() =>
  selectedBindingChart.value ? mappingFieldValue(selectedBindingChart.value) : ''
);

const selectedOptionSourceField = computed(() => {
  const chart = selectedOptionSourceChart.value;
  if (!chart) return '';
  const current = normalizeFilterOptionSource(props.element.filterConfig as any);
  if (current.mode !== 'field') return '';
  return selectedOptionSourceFieldOptions.value.some((field) =>
    sourceOptionKey(optionSourceForChartField(chart, field)) === sourceOptionKey(current)
  ) ? current.field : '';
});

const selectedBindingFieldLabel = computed(() => {
  const field = selectedBindingField.value;
  if (!field) return '';
  return selectedBindingFieldOptions.value.find((option) => option.value === field)?.label || field;
});

const selectedOptionSourceFieldLabel = computed(() => {
  const field = selectedOptionSourceField.value;
  if (!field) return '';
  return selectedOptionSourceFieldOptions.value.find((option) => option.value === field)?.label || field;
});

const selectedBindingChartLoading = computed(() =>
  selectedBindingChart.value ? Boolean(chartFieldLoading.value[componentKey(selectedBindingChart.value)]) : false
);

const selectedOptionSourceChartLoading = computed(() =>
  selectedOptionSourceChart.value ? Boolean(chartFieldLoading.value[componentKey(selectedOptionSourceChart.value)]) : false
);

const sameSourceSuggestionCount = computed(() => {
  const chart = selectedBindingChart.value;
  const field = selectedBindingField.value;
  if (!chart || !field) return 0;
  return sameSourceLinkedCharts(chart)
    .filter((candidate) => sourceFieldOptionsForChart(candidate).some((option) => option.value === field))
    .length;
});

function sourceOptionKey(source: DashboardFilterFieldOptionSource): string {
  return JSON.stringify([
    source.sourceType,
    source.sourceId,
    source.sourceTableName || '',
    source.analysisStepId || '',
    source.inputNodeId || '',
    source.field,
  ]);
}

const sourceSummaryText = computed(() => {
  if (!usesOptionSource.value) return '当前控件直接接收输入值';
  const source = normalizeFilterOptionSource(props.element.filterConfig as any);
  if (source.mode === 'static') return `固定选项 ${source.options.length} 项`;
  if (!source.sourceId || !source.field) return '尚未选择选项来源字段';
  return `字段值：${source.sourceTableName ? `${source.sourceTableName}.` : ''}${source.field}`;
});

const optionsText = computed({
  get: () => {
    const source = normalizeFilterOptionSource(props.element.filterConfig as any);
    const options = source.mode === 'static' ? source.options : [];
    return options.map((item) => item.label).join('\n');
  },
  set: (val) => {
    if (!props.element.filterConfig) return;
    const options = val
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => ({ label: line, value: line }));
    props.element.filterConfig.optionSource = { mode: 'static', options };
    props.element.filterConfig.options = options;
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

function chartSourceDetail(chart: EditorComponent): string {
  const analysisTableId = String((chart.viewConfig as any)?.analysisTableId || '').trim();
  const scope = sourceScopeForChart(chart);
  const tableText = sourceScopeLabel(scope);
  if (analysisTableId) return `分析表：${analysisTableId}${tableText}`;
  const datasetId = String(chart.viewConfig?.datasetId || '').trim();
  if (datasetId) return `数据集：${datasetId}${tableText}`;
  return '未配置来源表';
}

function chartFieldsForScope(chart: EditorComponent): FieldOption[] {
  return chartFieldOptions.value[componentKey(chart)] || [];
}

function chartSourceContext(chart: EditorComponent): DashboardChartSourceContext {
  return chartSourceContexts.value[componentKey(chart)] || {};
}

function sourceScopeForChart(chart: EditorComponent, fields?: FieldOption[]): DashboardChartSourceScope {
  return resolveChartSourceScope(chart as any, (fields || chartFieldsForScope(chart)) as any, chartSourceContext(chart));
}

function sourceScopeLabel(scope: DashboardChartSourceScope): string {
  if (scope.kind === 'analysisInput') return ` / 分析输出：${scope.inputNodeId || '当前节点'}`;
  if (scope.kind === 'single' && scope.sourceTableName) return ` / 表：${scope.sourceTableName}`;
  if (scope.kind === 'multiple') return ` / 多表：${scope.sourceTableNames.join('、')}`;
  return ' / 来源待解析';
}

function chartSource(chart: EditorComponent): Pick<DashboardFilterTargetMapping, 'sourceType' | 'sourceId' | 'sourceTableName'> {
  const analysisTableId = String((chart.viewConfig as any)?.analysisTableId || '').trim();
  const scope = sourceScopeForChart(chart);
  const sourceTableName = scope.kind === 'single' ? scope.sourceTableName : '';
  const sourceTable = sourceTableName ? { sourceTableName } : {};
  if (analysisTableId) return { sourceType: 'analysis', sourceId: analysisTableId, ...sourceTable };
  const datasetId = String(chart.viewConfig?.datasetId || '').trim();
  if (datasetId) return { sourceType: 'dataset', sourceId: datasetId, ...sourceTable };
  return {};
}

function optionSourceForChartField(chart: EditorComponent, field: FieldOption): DashboardFilterFieldOptionSource {
  const source = chartSource(chart);
  const viewConfig = chart.viewConfig as any;
  const sourceTableName = source.sourceType === 'analysis'
    ? source.sourceTableName || ''
    : field.sourceTableName || source.sourceTableName || '';
  return {
    mode: 'field',
    sourceType: source.sourceType || 'dataset',
    sourceId: source.sourceId || '',
    ...(sourceTableName ? { sourceTableName } : {}),
    ...(viewConfig?.analysisStepId ? { analysisStepId: String(viewConfig.analysisStepId) } : {}),
    ...(viewConfig?.inputNodeId ? { inputNodeId: String(viewConfig.inputNodeId) } : {}),
    field: field.value,
  };
}

function optionSourceMatchesChart(chart: EditorComponent): boolean {
  const current = normalizeFilterOptionSource(props.element.filterConfig as any);
  if (current.mode !== 'field' || !current.sourceId || !current.field) return false;
  return sourceFieldOptionsForChart(chart).some((field) =>
    sourceOptionKey(optionSourceForChartField(chart, field)) === sourceOptionKey(current)
  );
}

function chartSourceKey(chart: EditorComponent): string {
  return resolveDashboardChartSourceKey(chart as any, chartFieldsForScope(chart) as any, chartSourceContext(chart));
}

function sameSourceLinkedCharts(chart: EditorComponent): EditorComponent[] {
  const sourceKey = chartSourceKey(chart);
  if (!sourceKey) return [];
  const currentKey = componentKey(chart);
  return chartComponents.value.filter((candidate) =>
    componentKey(candidate) !== currentKey && chartSourceKey(candidate) === sourceKey
  );
}

function normalizeDatasetField(field: DatasetField): FieldOption {
  return {
    label: field.businessFieldName || field.businessFieldCode || field.physicalFieldName,
    value: field.businessFieldCode || field.physicalFieldName,
    sourceId: field.datasetId,
    sourceTableName: field.sourceTableName || null,
    type: field.fieldType,
  };
}

async function loadFieldsForChart(chart?: EditorComponent): Promise<FieldOption[]> {
  const vc = chart?.viewConfig;
  if (!vc?.datasetId && !vc?.analysisTableId) return [];
  const key = chart ? componentKey(chart) : '';
  if (vc.analysisTableId) {
    const result = await getAnalysisFields(vc.analysisTableId);
    const fields = Array.isArray(result) ? result : (result.fields || []);
    if (key) {
      chartSourceContexts.value = {
        ...chartSourceContexts.value,
        [key]: { flowConfig: Array.isArray(result) ? undefined : result.flowConfig },
      };
    }
    return fields.map((field: any) => ({
      label: field.name || field.code,
      value: field.code,
      sourceId: vc.analysisTableId || undefined,
      sourceTableName: field.sourceTableName || field.sourceTable || null,
      type: field.type,
    }));
  }
  const fields = await getDatasetFields(vc.datasetId);
  if (key) chartSourceContexts.value = { ...chartSourceContexts.value, [key]: {} };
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

async function loadChartFields(chart: EditorComponent): Promise<FieldOption[]> {
  const key = componentKey(chart);
  if (!key) return [];
  chartFieldLoading.value = { ...chartFieldLoading.value, [key]: true };
  try {
    const fields = await loadFieldsForChart(chart);
    chartFieldOptions.value = { ...chartFieldOptions.value, [key]: fields };
    return fields;
  } finally {
    chartFieldLoading.value = { ...chartFieldLoading.value, [key]: false };
  }
}

async function loadFilterFields() {
  normalizeTargetMappings();
  fieldsLoading.value = true;
  try {
    const entries = await Promise.all(
      chartComponents.value.map(async (chart) => {
        const key = componentKey(chart);
        if (!key) return [key, [] as FieldOption[]] as const;
        const fields = await loadChartFields(chart);
        return [key, fields] as const;
      })
    );
    const nextMap: Record<string, FieldOption[]> = { ...chartFieldOptions.value };
    entries.forEach(([key, fields]) => {
      if (key) nextMap[key] = fields;
    });
    chartFieldOptions.value = nextMap;
    const singleChart = singleLinkedChart.value;
    filterFields.value = singleChart ? sourceFieldOptionsForChart(singleChart, nextMap[componentKey(singleChart)] || []) : [];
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

function sourceFieldOptionsForChart(chart: EditorComponent, sourceFields?: FieldOption[]) {
  const key = componentKey(chart);
  const seen = new Set<string>();
  const sourceOptions: FieldOption[] = sourceFields || chartFieldOptions.value[key] || [];
  const scope = sourceScopeForChart(chart, sourceOptions);
  const scopedFields = filterFieldsForChartSource(chart as any, sourceOptions as unknown as any[], chartSourceContext(chart)) as unknown as FieldOption[];
  const fields = scopedFields.filter((field) => {
    if (!field.value || seen.has(field.value)) return false;
    seen.add(field.value);
    return true;
  });
  return scopedFieldOptionsForChart(chart, fields, scope);
}

function scopedFieldOptionsForChart(chart: EditorComponent, fields: FieldOption[], scope?: DashboardChartSourceScope) {
  const usedFields = collectChartFields(chart);
  const isAnalysisInputScope = scope?.kind === 'analysisInput';
  return fields.map((field) => ({
    label: usedFields.has(field.value) ? `${field.label}（图表字段）` : field.label,
    value: field.value,
    sourceId: field.sourceId,
    sourceTableName: isAnalysisInputScope ? null : field.sourceTableName || null,
    sourceScopeLabel: isAnalysisInputScope ? '分析输出字段' : undefined,
    type: field.type,
  }));
}

function sourceTableGroupLabel(field: FieldOption): string {
  if (field.sourceScopeLabel) return field.sourceScopeLabel;
  return field.sourceTableName ? `来源表：${field.sourceTableName}` : '来源未标注';
}

function groupFieldOptionsBySourceTable(fields: FieldOption[]): FieldOptionGroup[] {
  const groups = new Map<string, FieldOption[]>();
  fields.forEach((field) => {
    const label = sourceTableGroupLabel(field);
    groups.set(label, [...(groups.get(label) || []), field]);
  });
  return [...groups.entries()].map(([label, groupFields]) => ({ label, fields: groupFields }));
}

function selectOptionsForFields(fields: FieldOption[]) {
  const groups = groupFieldOptionsBySourceTable(fields);
  if (groups.length <= 1) return fields.map((field) => ({ ...field, label: field.label }));
  return groups.map((group) => ({
    label: group.label,
    options: group.fields.map((field) => ({ ...field, label: field.label })),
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

  const mappings = [...(props.element.filterConfig.targetMappings || [])];
  const targetSet = new Set(
    mappings
      .filter((mapping) => mapping.status !== 'missing' && mapping.field)
      .map((mapping) => mapping.componentId),
  );

  const legacyMapping = { ...(props.element.filterConfig.fieldMapping || {}) };
  if (!field) {
    targetSet.delete(key);
    delete legacyMapping[key];
    props.element.filterConfig.fieldMapping = legacyMapping;
    props.element.filterConfig.linkageTargets = [...targetSet];
    props.element.filterConfig.targetMappings = mappings.filter((item) => item.componentId !== key);
    normalizeTargetMappings();
    return;
  }

  targetSet.add(key);
  let mapping = mappings.find((item) => item.componentId === key || componentKeys(chart).includes(item.componentId));
  if (!mapping) {
    mapping = { componentId: key, field: '', status: 'ok', ...chartSource(chart) };
    mappings.push(mapping);
  }
  const source = chartSource(chart);
  mapping.componentId = key;
  mapping.field = field;
  mapping.status = 'ok';
  Object.assign(mapping, source);
  if (!source.sourceTableName) delete mapping.sourceTableName;

  legacyMapping[key] = field;
  props.element.filterConfig.fieldMapping = legacyMapping;
  props.element.filterConfig.linkageTargets = [...targetSet];
  props.element.filterConfig.targetMappings = mappings;
  normalizeTargetMappings();
}

function updateTargetMapping(chart: EditorComponent, field: string) {
  setTargetMapping(chart, field);
  onChange();
}

async function ensureLinkedChartFieldsLoaded() {
  await Promise.all(linkedCharts.value.map((chart) => {
    const key = componentKey(chart);
    return key && !chartFieldOptions.value[key] ? loadChartFields(chart) : Promise.resolve(chartFieldOptions.value[key] || []);
  }));
}

async function bindFieldAcrossSameSource(chart: EditorComponent, field: string) {
  setTargetMapping(chart, field);
  if (!field) return;
  await ensureLinkedChartFieldsLoaded();
  sameSourceLinkedCharts(chart)
    .filter((sameSourceChart) => sourceFieldOptionsForChart(sameSourceChart).some((option) => option.value === field))
    .forEach((sameSourceChart) => setTargetMapping(sameSourceChart, field));
}

async function updateTargetMappingWithSameSource(chart: EditorComponent, field: string) {
  await bindFieldAcrossSameSource(chart, field);
  onChange();
}

async function onBindingFieldSelect(value: string | undefined) {
  if (!selectedBindingChart.value) return;
  updateTargetMapping(selectedBindingChart.value, value || '');
}

async function applySameSourceSuggestion() {
  if (!selectedBindingChart.value || !selectedBindingField.value) return;
  await updateTargetMappingWithSameSource(selectedBindingChart.value, selectedBindingField.value);
}

function removeTargetBinding(chart: EditorComponent) {
  updateTargetMapping(chart, '');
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
  const fields = sourceFieldOptionsForChart(chart, chartFieldOptions.value[key] || []);
  const source = normalizeFilterOptionSource(props.element.filterConfig as any);
  const intent = source.mode === 'field' ? source.field : (props.element.filterConfig?.field || '');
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
  bindingSelectionStarted.value = activeBindingCount.value > 0;
  onChange();
}

async function showFieldBindingModal() {
  normalizeTargetMappings();
  fieldBindingModalVisible.value = true;
  bindingChartSearch.value = '';
  bindingSelectionStarted.value = activeBindingCount.value > 0;
  const firstBoundChart = chartComponents.value.find((chart) => mappingFieldValue(chart));
  selectedBindingChartId.value = firstBoundChart ? componentKey(firstBoundChart) : '';
  if (firstBoundChart) await selectBindingChart(firstBoundChart);
}

async function showOptionSourceModal() {
  optionSourceModalVisible.value = true;
  optionSourceChartSearch.value = '';
  const currentChart = chartComponents.value.find((chart) => optionSourceMatchesChart(chart));
  const preferredChart = currentChart || linkedCharts.value[0] || chartComponents.value[0];
  selectedOptionSourceChartId.value = preferredChart ? componentKey(preferredChart) : '';
  if (preferredChart) await selectOptionSourceChart(preferredChart);
}

async function addBindingField() {
  bindingSelectionStarted.value = true;
  const preferredChart = chartComponents.value.find((chart) => !mappingFieldValue(chart)) || chartComponents.value[0];
  if (preferredChart) await selectBindingChart(preferredChart);
}

async function selectBindingChart(chart: EditorComponent) {
  selectedBindingChartId.value = componentKey(chart);
  await loadChartFields(chart);
}

async function selectOptionSourceChart(chart: EditorComponent) {
  selectedOptionSourceChartId.value = componentKey(chart);
  await loadChartFields(chart);
}

function applyOptionSource(source: DashboardFilterFieldOptionSource) {
  if (!props.element.filterConfig) return;
  props.element.filterConfig.optionSource = { ...source };
  props.element.filterConfig.field = source.field;
  props.element.filterConfig.datasetId = source.sourceType === 'dataset' ? source.sourceId : '';
  (props.element.filterConfig as any).analysisTableId = source.sourceType === 'analysis' ? source.sourceId : '';
  onChange();
}

function onOptionSourceFieldSelect(value: string | undefined) {
  const chart = selectedOptionSourceChart.value;
  if (!chart) return;
  if (!value) {
    clearOptionSource();
    return;
  }
  const field = selectedOptionSourceFieldOptions.value.find((item) => item.value === value);
  if (!field) return;
  applyOptionSource(optionSourceForChartField(chart, field));
}

async function openTargetBindingAfterSource() {
  optionSourceModalVisible.value = false;
  normalizeTargetMappings();
  fieldBindingModalVisible.value = true;
  bindingChartSearch.value = '';
  bindingSelectionStarted.value = true;
  const preferredChart = selectedOptionSourceChart.value || linkedCharts.value[0] || chartComponents.value[0];
  selectedBindingChartId.value = preferredChart ? componentKey(preferredChart) : '';
  if (preferredChart) await selectBindingChart(preferredChart);
}

function clearOptionSource() {
  applyOptionSource({
    mode: 'field',
    sourceType: 'dataset',
    sourceId: '',
    field: '',
  });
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

function clearMissingMappings() {
  if (!props.element.filterConfig) return;
  const missingIds = new Set(missingMappings.value.map((mapping) => mapping.componentId));
  props.element.filterConfig.targetMappings = (props.element.filterConfig.targetMappings || []).filter(
    (mapping) => !missingIds.has(mapping.componentId)
  );
  props.element.filterConfig.linkageTargets = (props.element.filterConfig.linkageTargets || []).filter(
    (componentId) => !missingIds.has(componentId)
  );
  if (props.element.filterConfig.fieldMapping) {
    const next = { ...props.element.filterConfig.fieldMapping };
    missingIds.forEach((componentId) => delete next[componentId]);
    props.element.filterConfig.fieldMapping = next;
  }
  onChange();
}

function onOptionsChange(e: Event) {
  optionsText.value = (e.target as HTMLTextAreaElement).value;
  onChange();
}

function onOptionSourceModeChange(mode: 'field' | 'static') {
  if (!props.element.filterConfig) return;
  const current = normalizeFilterOptionSource(props.element.filterConfig as any);
  if (mode === 'static') {
    const options = current.mode === 'static' ? current.options : (props.element.filterConfig.options || []);
    props.element.filterConfig.optionSource = { mode: 'static', options };
    props.element.filterConfig.options = options;
  } else if (current.mode !== 'field') {
    props.element.filterConfig.optionSource = {
      mode: 'field',
      sourceType: 'dataset',
      sourceId: '',
      field: '',
    };
  }
  onChange();
}

function getPopupContainer() {
  return document.body;
}

watch(() => props.element.filterConfig?.linkageTargets, () => loadFilterFields(), { deep: true });
watch(() => chartComponents.value.map((chart) => componentKey(chart)).join('|'), () => loadFilterFields());

onMounted(() => {
  if (!props.element.filterConfig) return;
  if (Object.prototype.hasOwnProperty.call(props.element.filterConfig, 'optionSource')) {
    props.element.filterConfig.optionSource = normalizeFilterOptionSource(props.element.filterConfig as any);
  }
  loadFilterFields();
});

function onChange() {
  store.recordSnapshot();
}
</script>

<style scoped>
.filter-attr { padding: 0; }
.config-flow-hint {
  margin-bottom: 12px;
  padding: 10px 12px;
  border: 1px solid #dbe4ef;
  border-radius: 6px;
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
.intent-note {
  margin-top: 6px;
  color: #64748b;
  font-size: 11px;
  line-height: 1.45;
}
.binding-entry {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px;
  border: 1px solid #e4ebf3;
  border-radius: 6px;
  background: #fff;
}
.binding-summary { min-width: 0; }
.binding-summary-title {
  color: #1f2937;
  font-size: 13px;
  font-weight: 600;
}
.binding-summary-desc {
  margin-top: 2px;
  color: #64748b;
  font-size: 11px;
  line-height: 1.45;
}
.mapping-missing {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 8px;
  margin-top: 8px;
  border-radius: 6px;
  background: #fff7ed;
  color: #9a3412;
  font-size: 12px;
}
.filter-preview-status {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
  padding: 8px 10px;
  border: 1px solid #e4ebf3;
  border-radius: 6px;
  background: #f8fafc;
  color: #64748b;
  font-size: 12px;
}
.filter-preview-status strong {
  min-width: 0;
  overflow: hidden;
  color: #1f2937;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.filter-preview-status span { flex: 0 0 auto; }
.binding-modal { min-height: 360px; }
.binding-toolbar {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 14px;
}
.binding-modal-title {
  color: #111827;
  font-size: 14px;
  font-weight: 600;
}
.binding-modal-subtitle {
  margin-top: 4px;
  color: #64748b;
  font-size: 12px;
  line-height: 1.5;
}
.binding-empty {
  padding: 54px 0;
}
.binding-field-layout {
  display: grid;
  grid-template-columns: 168px minmax(0, 1fr) 190px;
  gap: 10px;
  min-height: 360px;
}
.binding-chart-panel,
.binding-source-panel,
.binding-result-panel {
  min-width: 0;
  padding: 8px;
  border: 1px solid #e5edf6;
  border-radius: 6px;
  background: #f8fafc;
}
.binding-panel-title {
  margin-bottom: 8px;
  color: #334155;
  font-size: 12px;
  font-weight: 600;
}
.binding-chart-search {
  margin-bottom: 8px;
}
.binding-chart-panel {
  overflow-y: auto;
}
.binding-chart-item {
  width: 100%;
  padding: 6px 7px;
  margin-bottom: 5px;
  border: 1px solid #e2e8f0;
  border-radius: 6px;
  background: #fff;
  color: #334155;
  text-align: left;
  cursor: pointer;
  transition: border-color .16s ease, box-shadow .16s ease, background .16s ease;
}
.binding-chart-item:hover,
.binding-chart-item.active {
  border-color: #2563eb;
  background: #eff6ff;
  box-shadow: 0 0 0 2px rgba(37, 99, 235, 0.08);
}
.binding-chart-main {
  display: block;
  min-width: 0;
  overflow: hidden;
  color: #1f2937;
  font-size: 12px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.binding-chart-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  justify-content: flex-start;
  min-width: 0;
  margin-top: 4px;
  overflow: hidden;
}
.binding-chart-meta :deep(.ant-tag) {
  max-width: 84px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.binding-chart-status {
  font-size: 11px;
  white-space: nowrap;
}
.binding-chart-status.ok { color: #047857; }
.binding-chart-status.pending { color: #b45309; }
.binding-source-info {
  display: grid;
  gap: 3px;
  padding: 7px 8px;
  margin-bottom: 8px;
  border-radius: 6px;
  background: #fff;
  color: #64748b;
  font-size: 12px;
}
.binding-source-info strong {
  color: #1f2937;
  font-weight: 600;
}
.binding-field-select {
  width: 100%;
  margin-bottom: 8px;
}
.binding-recommendation {
  margin-bottom: 8px;
  color: #64748b;
  font-size: 11px;
  line-height: 1.45;
}
.binding-field-list {
  max-height: 220px;
  overflow-y: auto;
}
.binding-field-option {
  display: grid;
  width: 100%;
  gap: 2px;
  padding: 6px 8px;
  margin-bottom: 5px;
  border: 1px solid #e2e8f0;
  border-radius: 6px;
  background: #fff;
  color: #334155;
  text-align: left;
  cursor: pointer;
}
.binding-field-option:hover,
.binding-field-option.active {
  border-color: #2563eb;
  background: #eff6ff;
}
.binding-field-option span {
  min-width: 0;
  overflow: hidden;
  font-size: 12px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.binding-field-option small {
  min-width: 0;
  overflow: hidden;
  color: #64748b;
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.binding-field-empty {
  padding: 28px 0;
}
.binding-result-card {
  display: grid;
  gap: 6px;
  padding: 10px;
  border-radius: 6px;
  background: #fff;
}
.binding-result-label {
  color: #94a3b8;
  font-size: 11px;
}
.binding-result-value {
  min-width: 0;
  overflow: hidden;
  color: #334155;
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.binding-result-value.strong {
  color: #111827;
  font-weight: 600;
}
.binding-result-placeholder {
  padding: 10px;
  border-radius: 6px;
  background: #fff;
  color: #64748b;
  font-size: 12px;
  line-height: 1.6;
}
</style>
