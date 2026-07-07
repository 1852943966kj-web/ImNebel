<template>
  <div class="permission-preview-view">
    <PageHeader title="行权限预览" description="按模拟用户、数据集和作用范围验证行级数据权限是否生效" />

    <a-card :bordered="false">
      <a-form class="preview-form" layout="vertical">
        <a-row :gutter="16">
          <a-col :xs="24" :md="8">
            <a-form-item label="模拟用户">
              <a-select
                v-model:value="selectedUserId"
                placeholder="请选择用户"
                show-search
                option-filter-prop="label"
              >
                <a-select-option
                  v-for="user in userOptions"
                  :key="user.id"
                  :value="user.id"
                  :label="user.username"
                >
                  {{ user.username }}{{ user.userCode ? ` (${user.userCode})` : '' }}
                </a-select-option>
              </a-select>
            </a-form-item>
          </a-col>
          <a-col :xs="24" :md="8">
            <a-form-item label="数据集">
              <a-select
                v-model:value="selectedDatasetId"
                placeholder="请选择数据集"
                show-search
                option-filter-prop="label"
                @change="handleDatasetChange"
              >
                <a-select-option
                  v-for="dataset in datasetOptions"
                  :key="dataset.id"
                  :value="dataset.id"
                  :label="dataset.datasetName"
                >
                  {{ dataset.datasetName }}
                </a-select-option>
              </a-select>
            </a-form-item>
          </a-col>
          <a-col :xs="24" :md="8">
            <a-form-item label="作用范围">
              <a-select v-model:value="scopeType">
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
            <a-form-item label="分析表 ID">
              <a-input v-model:value="analysisTableId" placeholder="可选，用于验证分析表范围规则" />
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
              >
                <a-select-option
                  v-for="dashboard in dashboardOptions"
                  :key="dashboard.id"
                  :value="dashboard.id"
                  :label="dashboard.dashboardName"
                >
                  {{ dashboard.dashboardName }}
                </a-select-option>
              </a-select>
            </a-form-item>
          </a-col>
          <a-col v-if="scopeType === 'chart'" :xs="24" :md="8">
            <a-form-item label="图表 ID">
              <a-input v-model:value="chartId" placeholder="请输入图表组件 ID" />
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

      <div v-else class="result-grid">
        <a-card :bordered="false" class="result-card">
          <a-statistic
            title="访问判断"
            :value="previewResult.denied ? '拒绝' : '允许'"
            :value-style="{ color: previewResult.denied ? '#cf1322' : '#3f8600' }"
          />
          <a-alert
            class="result-alert"
            :type="previewResult.denied ? 'error' : 'success'"
            :message="previewResult.denied ? '当前用户未命中可用规则，受控数据会被拒绝' : '当前用户命中以下行权限规则'"
            show-icon
          />
        </a-card>

        <a-card title="SQL 条件" :bordered="false" class="result-card">
          <a-typography-paragraph copyable>
            {{ previewResult.whereSql || '无行级限制' }}
          </a-typography-paragraph>
          <div class="param-row">
            <span class="muted">参数：</span>
            <a-tag v-for="(param, index) in previewResult.params" :key="index">{{ param }}</a-tag>
            <span v-if="previewResult.params.length === 0" class="muted">无参数</span>
          </div>
        </a-card>

        <a-card title="命中规则" :bordered="false" class="result-card wide">
          <a-list size="small" :data-source="previewResult.matchedRules">
            <template #renderItem="{ item }">
              <a-list-item>
                <a-list-item-meta :title="item.ruleName" :description="item.reason" />
              </a-list-item>
            </template>
            <template #emptyText>
              <a-empty description="未命中规则" />
            </template>
          </a-list>
        </a-card>
      </div>
    </a-card>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { message } from 'ant-design-vue';
import type { Dataset, DatasetField } from '@/types/data-center';
import { getDatasetFields, listDatasets } from '@/services/dataCenter';
import { listDashboards } from '@/services/dashboardCenter';
import { previewRowPermission, type RowPermissionPreviewResult } from '@/services/permission';
import { get } from '@/utils/request';
import PageHeader from '../components/PageHeader.vue';

interface UserOption {
  id: string;
  userCode?: string;
  username: string;
}

interface DashboardOption {
  id: string;
  dashboardName: string;
}

const selectedUserId = ref<string>();
const selectedDatasetId = ref<string>();
const scopeType = ref<'dataset' | 'analysisTable' | 'dashboard' | 'chart'>('dataset');
const analysisTableId = ref('');
const dashboardId = ref<string>();
const chartId = ref('');
const previewLoading = ref(false);
const previewResult = ref<RowPermissionPreviewResult | null>(null);

const userOptions = ref<UserOption[]>([]);
const datasetOptions = ref<Dataset[]>([]);
const dashboardOptions = ref<DashboardOption[]>([]);
const fieldOptions = ref<DatasetField[]>([]);

async function fetchOptions() {
  try {
    const [usersResult, datasetResult, dashResult] = await Promise.all([
      get<{ list: UserOption[]; total: number } | UserOption[]>('/api/admin/users?pageNo=1&pageSize=500'),
      listDatasets('', undefined, 1, 500),
      listDashboards(undefined, undefined, undefined, 1, 500),
    ]);
    userOptions.value = Array.isArray(usersResult) ? usersResult : usersResult.list;
    datasetOptions.value = datasetResult.list;
    dashboardOptions.value = dashResult.list.map((dashboard) => ({
      id: dashboard.dashboardId,
      dashboardName: dashboard.dashboardName,
    }));
  } catch (error) {
    message.error(errorMessage(error, '加载预览选项失败'));
  }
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

async function handlePreview() {
  if (!selectedUserId.value || !selectedDatasetId.value) {
    message.warning('请先选择用户和数据集');
    return;
  }
  if (scopeType.value === 'chart' && (!dashboardId.value || !chartId.value.trim())) {
    message.warning('指定图表范围需要填写看板和图表 ID');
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
    message.error(errorMessage(error, '权限预览失败'));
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

onMounted(fetchOptions);
</script>

<style scoped>
.preview-form {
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

.result-card {
  background: #fafafa;
  border-radius: 6px;
}

.result-card.wide {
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
  color: #8c8c8c;
}

@media (max-width: 900px) {
  .result-grid {
    grid-template-columns: 1fr;
  }
}
</style>
