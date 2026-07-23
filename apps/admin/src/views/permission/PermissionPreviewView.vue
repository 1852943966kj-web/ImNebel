<template>
  <div class="permission-preview-view">
    <PageHeader title="行权限预览" description="按模拟用户、数据集和作用范围验证行级数据权限是否生效" />

    <a-card :bordered="false">
      <PageStatePanel :state="pageState" @retry="retryPage" @login="handleLogin">
      <a-form class="preview-form product-filter-bar" layout="vertical">
        <a-row :gutter="16">
          <a-col :xs="24" :md="8">
            <a-form-item label="模拟用户">
              <a-select
                v-model:value="selectedUserId"
                placeholder="请选择用户"
                show-search
                option-filter-prop="label"
                :options="userSelectOptions"
              />
            </a-form-item>
          </a-col>
          <a-col :xs="24" :md="8">
            <a-form-item label="数据集">
              <a-select
                v-model:value="selectedDatasetId"
                placeholder="请选择数据集"
                show-search
                option-filter-prop="label"
                :options="datasetSelectOptions"
                @change="handleDatasetChange"
              />
            </a-form-item>
          </a-col>
          <a-col :xs="24" :md="8">
            <a-form-item label="作用范围">
              <a-select v-model:value="scopeType" @change="handleScopeTypeChange">
                <a-select-option value="dataset">数据集</a-select-option>
                <a-select-option value="analysisTable">分析表</a-select-option>
                <a-select-option value="dashboard">看板</a-select-option>
                <a-select-option value="chart">指定图表</a-select-option>
              </a-select>
            </a-form-item>
          </a-col>
        </a-row>

        <a-row :gutter="16">
          <a-col v-if="scopeType === 'analysisTable'" :xs="24" :md="8">
            <a-form-item label="分析表">
              <a-select
                v-model:value="analysisTableId"
                placeholder="搜索并选择分析表"
                show-search
                option-filter-prop="label"
                :options="analysisTableOptions"
              />
            </a-form-item>
          </a-col>
          <a-col v-if="scopeType === 'dashboard' || scopeType === 'chart'" :xs="24" :md="8">
            <a-form-item label="看板">
              <a-select
                v-model:value="dashboardId"
                placeholder="请选择看板"
                allow-clear
                show-search
                option-filter-prop="label"
                :options="dashboardSelectOptions"
                @change="handleDashboardChange"
              />
            </a-form-item>
          </a-col>
          <a-col v-if="scopeType === 'chart'" :xs="24" :md="8">
            <a-form-item label="图表">
              <a-select
                v-model:value="chartId"
                placeholder="搜索并选择图表"
                show-search
                option-filter-prop="label"
                :options="chartOptions"
                :disabled="!dashboardId"
              />
            </a-form-item>
          </a-col>
          <a-col :xs="24" :md="8">
            <a-form-item label="字段来源">
              <a-tag v-if="selectedDatasetId" color="blue">{{ fieldOptions.length }} 个字段</a-tag>
              <span v-else class="muted">选择数据集后自动加载真实字段</span>
            </a-form-item>
          </a-col>
        </a-row>

        <a-space>
          <a-button
            type="primary"
            :loading="previewLoading"
            :disabled="!selectedUserId || !selectedDatasetId"
            @click="handlePreview"
          >
            运行预览
          </a-button>
          <a-button @click="resetResult">清空结果</a-button>
        </a-space>
      </a-form>

      <a-empty v-if="!previewResult" class="empty-state" description="请选择用户和数据集后运行预览" />

      <div v-else class="result-grid" aria-live="polite">
        <section class="result-panel">
          <a-statistic
            title="权限状态"
            :value="previewStatusLabel"
            :value-style="previewStatusStyle"
          />
          <a-alert
            class="result-alert"
            :type="previewAlertType"
            :message="previewResult.message"
            show-icon
          />
        </section>

        <section class="result-panel">
          <h2>SQL 条件</h2>
          <a-typography-paragraph copyable>
            {{ previewResult.whereSql || '无行级限制' }}
          </a-typography-paragraph>
          <div class="param-row">
            <span class="muted">参数：</span>
            <a-tag v-for="(param, index) in previewResult.params" :key="index">{{ param }}</a-tag>
            <span v-if="previewResult.params.length === 0" class="muted">无参数</span>
          </div>
        </section>

        <section class="result-panel wide">
          <h2>命中规则</h2>
          <a-list size="small" :data-source="previewResult.matchedRules">
            <template #renderItem="{ item }">
              <a-list-item>
                <a-list-item-meta :title="item.name" :description="item.reason" />
              </a-list-item>
            </template>
            <template #emptyText>
              <a-empty description="未命中规则" />
            </template>
          </a-list>
        </section>
      </div>
      </PageStatePanel>
    </a-card>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { message } from 'ant-design-vue';
import { useRoute, useRouter } from 'vue-router';
import type { Dataset, DatasetField } from '@/types/data-center';
import { getDatasetFields, listDatasets } from '@/services/dataCenter';
import {
  getDashboardConfig,
  listDashboards,
  listTemplateAnalysisTables,
} from '@/services/dashboardCenter';
import { previewRowPermission, type RowPermissionPreviewResult } from '@/services/permission';
import type { DashboardSummary } from '@/types/dashboard-center';
import { get } from '@/utils/request';
import PageHeader from '../components/PageHeader.vue';
import PageStatePanel from '@shared/components/PageStatePanel.vue';
import { resolvePageState } from '@shared/pageState';

interface UserOption {
  id: string;
  userCode?: string;
  username: string;
}

interface AnalysisTableOption {
  id: string;
  tableName: string;
  tableCode: string;
  datasetId?: string;
}

const route = useRoute();
const router = useRouter();
const selectedUserId = ref<string>();
const selectedDatasetId = ref<string>();
const scopeType = ref<'dataset' | 'analysisTable' | 'dashboard' | 'chart'>('dataset');
const analysisTableId = ref('');
const dashboardId = ref<string>();
const chartId = ref('');
const previewLoading = ref(false);
const previewResult = ref<RowPermissionPreviewResult | null>(null);
const optionsLoading = ref(true);
const pageError = ref<unknown>();

const userOptions = ref<UserOption[]>([]);
const datasetOptions = ref<Dataset[]>([]);
const dashboardOptions = ref<DashboardSummary[]>([]);
const analysisTables = ref<AnalysisTableOption[]>([]);
const chartOptions = ref<Array<{ value: string; label: string }>>([]);
const fieldOptions = ref<DatasetField[]>([]);
const pageState = computed(() => resolvePageState({
  pending: optionsLoading.value,
  authorized: Boolean(localStorage.getItem('accessToken')),
  error: pageError.value,
  itemCount: userOptions.value.length > 0 && datasetOptions.value.length > 0 ? 1 : 0,
  emptyTitle: '暂无可预览对象',
  emptyDescription: '至少需要一个用户和一个数据集才能运行权限预览',
}));

const userSelectOptions = computed(() => userOptions.value.map((user) => ({
  value: user.id,
  label: user.userCode ? `${user.username}（${user.userCode}）` : user.username,
})));
const datasetSelectOptions = computed(() => datasetOptions.value.map((dataset) => ({
  value: dataset.id,
  label: dataset.datasetName,
})));
const analysisTableOptions = computed(() => analysisTables.value
  .filter((table) => !selectedDatasetId.value || !table.datasetId || table.datasetId === selectedDatasetId.value)
  .map((table) => ({ value: table.id, label: `${table.tableName}（${table.tableCode}）` })));
const dashboardSelectOptions = computed(() => dashboardOptions.value
  .filter((dashboard) => !selectedDatasetId.value || !dashboard.datasetId || dashboard.datasetId === selectedDatasetId.value)
  .map((dashboard) => ({ value: dashboard.dashboardId, label: dashboard.dashboardName })));
const previewAlertType = computed(() => {
  if (!previewResult.value) return 'info';
  return previewResult.value.kind === 'restricted'
    ? 'success'
    : previewResult.value.kind === 'unrestricted'
      ? 'info'
      : 'error';
});
const previewStatusLabel = computed(() => {
  const labels = {
    unrestricted: '无限制',
    restricted: '命中规则',
    denied: '拒绝',
    error: '预览失败',
  } as const;
  return previewResult.value ? labels[previewResult.value.kind] : '';
});
const previewStatusStyle = computed(() => ({
  color: previewResult.value?.kind === 'restricted'
    ? 'var(--product-color-positive)'
    : previewResult.value?.kind === 'unrestricted'
      ? 'var(--product-text-secondary)'
      : 'var(--product-color-danger)',
}));

async function fetchOptions() {
  optionsLoading.value = true;
  pageError.value = undefined;
  try {
    const [usersResult, datasetResult, dashResult, analysisTableResult] = await Promise.all([
      get<{ list: UserOption[]; total: number } | UserOption[]>('/api/admin/users?pageNo=1&pageSize=100'),
      listDatasets('', undefined, 1, 100),
      listDashboards(undefined, undefined, undefined, 1, 100),
      listTemplateAnalysisTables(),
    ]);
    userOptions.value = Array.isArray(usersResult) ? usersResult : usersResult.list;
    datasetOptions.value = datasetResult.list;
    dashboardOptions.value = dashResult.list;
    analysisTables.value = analysisTableResult.list;
  } catch (error) {
    pageError.value = error;
    message.error(errorMessage(error, '加载预览选项失败'));
  } finally {
    optionsLoading.value = false;
  }
}

async function retryPage() {
  await fetchOptions();
  if (selectedDatasetId.value && !pageError.value) await handleDatasetChange();
}

function handleLogin() {
  void router.push({ name: 'login' });
}

async function handleDatasetChange() {
  previewResult.value = null;
  fieldOptions.value = [];
  if (!selectedDatasetId.value) return;
  try {
    const fields = await getDatasetFields(selectedDatasetId.value);
    fieldOptions.value = fields.filter((field) => !field.isHidden);
  } catch (error) {
    message.error(errorMessage(error, '加载数据集字段失败'));
  }
}

function handleScopeTypeChange() {
  analysisTableId.value = '';
  dashboardId.value = undefined;
  chartId.value = '';
  chartOptions.value = [];
  resetResult();
}

async function handleDashboardChange(value: string) {
  chartId.value = '';
  chartOptions.value = [];
  resetResult();
  if (scopeType.value === 'chart' && value) await loadChartOptions(value);
}

async function loadChartOptions(value: string) {
  try {
    const config = await getDashboardConfig(value);
    chartOptions.value = (config.components || [])
      .filter((component) => Boolean(component.viewConfig))
      .map((component) => ({
        value: component.id,
        label: component.viewConfig?.title || component.name || component.label || '未命名图表',
      }));
  } catch (error) {
    chartOptions.value = [];
    message.error(errorMessage(error, '加载看板图表失败'));
  }
}

async function handlePreview() {
  if (!selectedUserId.value || !selectedDatasetId.value) {
    message.warning('请先选择用户和数据集');
    return;
  }
  if (scopeType.value === 'chart' && (!dashboardId.value || !chartId.value.trim())) {
    message.warning('指定图表范围需要选择看板和图表');
    return;
  }
  if (scopeType.value === 'analysisTable' && !analysisTableId.value) {
    message.warning('请选择分析表');
    return;
  }
  if (scopeType.value === 'dashboard' && !dashboardId.value) {
    message.warning('请选择看板');
    return;
  }

  previewLoading.value = true;
  try {
    previewResult.value = await previewRowPermission({
      userId: selectedUserId.value,
      datasetId: selectedDatasetId.value,
      analysisTableId: scopeType.value === 'analysisTable' ? analysisTableId.value || undefined : undefined,
      dashboardId: scopeType.value === 'dashboard' || scopeType.value === 'chart' ? dashboardId.value : undefined,
      chartId: scopeType.value === 'chart' ? chartId.value.trim() : undefined,
      tableAlias: 't0',
      availableFields: buildAvailableFieldCodes(),
      fieldMap: buildFieldMap(),
    });
  } catch (error) {
    previewResult.value = {
      kind: 'error',
      message: errorMessage(error, '权限预览失败，请稍后重试'),
      whereSql: '1 = 0',
      params: [],
      matchedRules: [],
      denied: true,
    };
  } finally {
    previewLoading.value = false;
  }
}

function resetResult() {
  previewResult.value = null;
}

function buildAvailableFieldCodes() {
  const codes = new Set<string>();
  for (const field of fieldOptions.value) {
    if (field.physicalFieldName) codes.add(field.physicalFieldName);
    if (field.businessFieldCode) codes.add(field.businessFieldCode);
    if (field.businessFieldName) codes.add(field.businessFieldName);
  }
  return [...codes];
}

function buildFieldMap() {
  const map: Record<string, string> = {};
  for (const field of fieldOptions.value) {
    if (!field.physicalFieldName) continue;
    map[field.physicalFieldName] = field.physicalFieldName;
    if (field.businessFieldCode) map[field.businessFieldCode] = field.physicalFieldName;
    if (field.businessFieldName) map[field.businessFieldName] = field.physicalFieldName;
  }
  return map;
}

function errorMessage(error: unknown, fallback: string) {
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

onMounted(async () => {
  await fetchOptions();
  selectedUserId.value = queryValue('userId') || undefined;
  selectedDatasetId.value = queryValue('datasetId') || undefined;
  const requestedScope = queryValue('scope');
  if (['dataset', 'analysisTable', 'dashboard', 'chart'].includes(requestedScope)) {
    scopeType.value = requestedScope as typeof scopeType.value;
  }
  analysisTableId.value = queryValue('analysisTableId');
  dashboardId.value = queryValue('dashboardId') || undefined;
  chartId.value = queryValue('chartId');
  if (selectedDatasetId.value) await handleDatasetChange();
  if (scopeType.value === 'chart' && dashboardId.value) await loadChartOptions(dashboardId.value);
  if (selectedUserId.value && selectedDatasetId.value) await handlePreview();
});

function queryValue(key: string) {
  const value = route.query[key];
  return Array.isArray(value) ? String(value[0] || '') : String(value || '');
}
</script>

<style scoped>
.preview-form {
  display: block;
  margin-bottom: 16px;
}

.empty-state {
  padding: 32px 0;
}

.result-grid {
  display: grid;
  grid-template-columns: minmax(220px, 0.8fr) minmax(280px, 1.2fr);
  gap: 16px;
  margin-top: 16px;
}

.result-panel {
  padding: 16px;
  background: var(--product-surface-subtle);
  border: 1px solid var(--product-border-subtle);
  border-radius: var(--product-radius-panel);
}

.result-panel h2 {
  margin: 0 0 12px;
  color: var(--product-text-primary);
  font-size: 15px;
  font-weight: 600;
}

.result-panel.wide {
  grid-column: 1 / -1;
}

.result-alert {
  margin-top: 12px;
}

.param-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.muted {
  color: var(--product-text-muted);
}

.permission-preview-view {
  color: var(--product-text-primary);
}

@media (max-width: 900px) {
  .result-grid {
    grid-template-columns: 1fr;
  }
}
</style>
