<template>
  <div class="data-rules-view">
    <PageHeader title="行级数据权限" description="按用户、部门、角色或业务归属限制可见数据范围" />

    <a-row :gutter="16">
      <a-col :span="24">
        <a-card :bordered="false">
          <div class="toolbar product-filter-bar">
            <a-space>
              <a-select
                v-model:value="selectedDatasetId"
                placeholder="选择数据集"
                style="width: 280px"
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
              <a-select
                v-model:value="previewUserId"
                placeholder="选择预览用户"
                style="width: 220px"
                show-search
                option-filter-prop="label"
                :options="userSelectOptions"
              />
              <a-tag v-if="selectedDatasetId" color="blue">
                {{ fieldOptions.length }} 个可用字段
              </a-tag>
            </a-space>
            <a-button type="primary" :disabled="!selectedDatasetId" @click="showAddModal">
              <template #icon><PlusOutlined /></template>
              新增规则
            </a-button>
          </div>

          <PageStatePanel
            :state="pageState"
            @action="showAddModal"
            @retry="retryPage"
            @login="handleLogin"
          >
          <a-table
            class="product-table"
            :data-source="ruleList"
            :columns="columns"
            :loading="loading"
            :pagination="false"
            row-key="id"
          >
            <template #bodyCell="{ column, record }">
              <template v-if="column.key === 'enabled'">
                <a-tag :color="record.enabled ? 'green' : 'default'">
                  {{ record.enabled ? '启用' : '停用' }}
                </a-tag>
              </template>
              <template v-else-if="column.key === 'scope'">
                <a-tag>{{ scopeLabel(record.scope.type) }}</a-tag>
              </template>
              <template v-else-if="column.key === 'subject'">
                {{ subjectLabel(record.subject) }}
              </template>
              <template v-else-if="column.key === 'filter'">
                <span v-if="record.filter.allowAll">全量放开</span>
                <span v-else>
                  {{ fieldLabel(record.filter.fieldCode) }}
                  {{ operatorLabel(record.filter.operator) }}
                  {{ filterValueLabel(record.filter) }}
                </span>
              </template>
              <template v-else-if="column.key === 'action'">
                <a-space>
                  <a-button type="link" size="small" @click="handleEdit(record)">编辑</a-button>
                  <a-button type="link" size="small" @click="handlePreview(record)">预览</a-button>
                  <a-popconfirm title="确定删除该规则？" @confirm="handleDelete(record)">
                    <a-button type="link" size="small" danger>删除</a-button>
                  </a-popconfirm>
                </a-space>
              </template>
            </template>
            <template #emptyText>
              <a-empty description="暂无行权限规则" />
            </template>
          </a-table>
          </PageStatePanel>
        </a-card>
      </a-col>

    </a-row>

    <a-modal
      v-model:open="modalVisible"
      :title="isEditing ? '编辑行权限规则' : '新增行权限规则'"
      width="720px"
      :confirm-loading="modalLoading"
      @ok="handleModalOk"
      @cancel="modalVisible = false"
    >
      <a-form ref="formRef" :model="formState" :rules="formRules" layout="vertical">
        <a-row :gutter="16">
          <a-col :span="14">
            <a-form-item label="规则名称" name="ruleName">
              <a-input v-model:value="formState.ruleName" placeholder="例如：华东区域销售权限" />
            </a-form-item>
          </a-col>
          <a-col :span="6">
            <a-form-item label="作用范围" name="scopeType">
              <a-select v-model:value="formState.scopeType" @change="handleScopeTypeChange">
                <a-select-option value="dataset">数据集</a-select-option>
                <a-select-option value="analysisTable">分析表</a-select-option>
                <a-select-option value="dashboard">看板</a-select-option>
                <a-select-option value="chart">指定图表</a-select-option>
              </a-select>
            </a-form-item>
          </a-col>
          <a-col :span="4">
            <a-form-item label="启用">
              <a-switch v-model:checked="formState.enabled" />
            </a-form-item>
          </a-col>
        </a-row>

        <a-row v-if="formState.scopeType !== 'dataset'" :gutter="16">
          <a-col v-if="formState.scopeType === 'analysisTable'" :span="24">
            <a-form-item label="分析表" name="analysisTableId">
              <a-select
                v-model:value="formState.analysisTableId"
                placeholder="搜索并选择分析表"
                show-search
                option-filter-prop="label"
                :options="analysisTableOptions"
              />
            </a-form-item>
          </a-col>
          <a-col v-if="formState.scopeType === 'dashboard' || formState.scopeType === 'chart'" :span="12">
            <a-form-item label="看板" name="dashboardId">
              <a-select
                v-model:value="formState.dashboardId"
                placeholder="搜索并选择看板"
                show-search
                option-filter-prop="label"
                :options="dashboardSelectOptions"
                @change="handleDashboardSelectionChange"
              />
            </a-form-item>
          </a-col>
          <a-col v-if="formState.scopeType === 'chart'" :span="12">
            <a-form-item label="图表" name="chartId">
              <a-select
                v-model:value="formState.chartId"
                placeholder="搜索并选择图表"
                show-search
                option-filter-prop="label"
                :options="chartOptions"
                :disabled="!formState.dashboardId"
              />
            </a-form-item>
          </a-col>
        </a-row>

        <a-divider orientation="left">用户满足条件</a-divider>
        <a-row :gutter="16">
          <a-col :span="8">
            <a-form-item label="条件类型" name="subjectType">
              <a-select v-model:value="formState.subjectType" @change="handleSubjectTypeChange">
                <a-select-option value="all">所有用户</a-select-option>
                <a-select-option value="user">指定用户</a-select-option>
                <a-select-option value="dept">指定部门</a-select-option>
                <a-select-option value="role">指定角色</a-select-option>
                <a-select-option value="adminLevel">管理级别</a-select-option>
                <a-select-option value="owner:region">归属区域</a-select-option>
                <a-select-option value="owner:store">归属门店</a-select-option>
                <a-select-option value="owner:dealer">归属经销商</a-select-option>
              </a-select>
            </a-form-item>
          </a-col>
          <a-col :span="16">
            <a-form-item label="条件值" name="subjectId">
              <a-select
                v-if="subjectValueOptions.length"
                v-model:value="formState.subjectId"
                placeholder="选择条件值"
                show-search
                option-filter-prop="label"
              >
                <a-select-option
                  v-for="option in subjectValueOptions"
                  :key="option.value"
                  :value="option.value"
                  :label="option.label"
                >
                  {{ option.label }}
                </a-select-option>
              </a-select>
              <a-input
                v-else
                v-model:value="formState.subjectId"
                :disabled="formState.subjectType === 'all'"
                placeholder="输入用户、归属对象或管理级别编码"
              />
            </a-form-item>
          </a-col>
        </a-row>

        <a-divider orientation="left">执行筛选条件</a-divider>
        <a-form-item>
          <a-checkbox v-model:checked="formState.allowAll">
            该规则命中时允许查看全量数据
          </a-checkbox>
        </a-form-item>
        <a-row v-if="!formState.allowAll" :gutter="16">
          <a-col :span="8">
            <a-form-item label="数据字段" name="fieldCode">
              <a-select
                v-model:value="formState.fieldCode"
                placeholder="选择真实字段"
                show-search
                option-filter-prop="label"
              >
                <a-select-option
                  v-for="field in fieldOptions"
                  :key="field.businessFieldCode"
                  :value="field.businessFieldCode"
                  :label="field.businessFieldName"
                >
                  {{ field.businessFieldName }}（{{ field.fieldType }}）
                </a-select-option>
              </a-select>
            </a-form-item>
          </a-col>
          <a-col :span="6">
            <a-form-item label="操作符" name="operator">
              <a-select v-model:value="formState.operator">
                <a-select-option value="eq">等于</a-select-option>
                <a-select-option value="ne">不等于</a-select-option>
                <a-select-option value="gt">大于</a-select-option>
                <a-select-option value="gte">大于等于</a-select-option>
                <a-select-option value="lt">小于</a-select-option>
                <a-select-option value="lte">小于等于</a-select-option>
                <a-select-option value="contains">包含</a-select-option>
                <a-select-option value="in">属于列表</a-select-option>
                <a-select-option value="between">介于</a-select-option>
              </a-select>
            </a-form-item>
          </a-col>
          <a-col :span="10">
            <a-form-item label="值来源" name="valueSource">
              <a-select v-model:value="formState.valueSource" @change="handleValueSourceChange">
                <a-select-option value="fixed">固定值</a-select-option>
                <a-select-option value="currentUserDept">当前用户部门</a-select-option>
                <a-select-option value="currentUserRole">当前用户角色</a-select-option>
                <a-select-option value="currentUserOwner">当前用户业务归属</a-select-option>
                <a-select-option value="currentUserAttribute">当前用户属性</a-select-option>
              </a-select>
            </a-form-item>
          </a-col>
        </a-row>

        <a-alert
          v-if="!formState.allowAll && formState.valueSource === 'currentUserDept'"
          type="info"
          show-icon
          message="当前用户部门会同时匹配部门ID、部门编码和部门名称。数据集中没有区域或门店时，可以选择部门、平台、渠道等真实字段作为控制字段。"
          style="margin-bottom: 12px"
        />

        <a-row v-if="!formState.allowAll" :gutter="16">
          <a-col v-if="formState.valueSource === 'fixed'" :span="14">
            <a-form-item label="固定值">
              <a-input
                v-model:value="formState.valueText"
                placeholder="多个值用英文逗号分隔；between 填开始值,结束值"
              />
            </a-form-item>
          </a-col>
          <a-col v-if="formState.valueSource === 'currentUserOwner'" :span="10">
            <a-form-item label="归属类型">
              <a-select v-model:value="formState.ownerType" placeholder="选择归属类型">
                <a-select-option value="region">区域</a-select-option>
                <a-select-option value="store">门店</a-select-option>
                <a-select-option value="dealer">经销商</a-select-option>
                <a-select-option value="customer">客户</a-select-option>
                <a-select-option value="channel">渠道</a-select-option>
              </a-select>
            </a-form-item>
          </a-col>
          <a-col v-if="formState.valueSource === 'currentUserAttribute'" :span="10">
            <a-form-item label="用户属性">
              <a-select v-model:value="formState.attribute" placeholder="选择用户属性">
                <a-select-option value="id">用户ID</a-select-option>
                <a-select-option value="userCode">用户编码</a-select-option>
                <a-select-option value="username">用户名</a-select-option>
                <a-select-option value="deptId">部门ID</a-select-option>
                <a-select-option value="adminLevel">管理级别</a-select-option>
              </a-select>
            </a-form-item>
          </a-col>
        </a-row>
      </a-form>
    </a-modal>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { PlusOutlined } from '@ant-design/icons-vue';
import { message } from 'ant-design-vue';
import { useRouter } from 'vue-router';
import type { Dataset, DatasetField, Department } from '@/types/data-center';
import { getDatasetFields, listDatasets } from '@/services/dataCenter';
import {
  getDashboardConfig,
  listDashboards,
  listTemplateAnalysisTables,
} from '@/services/dashboardCenter';
import type { DashboardSummary } from '@/types/dashboard-center';
import {
  createRowPermissionRule,
  deleteRowPermissionRule,
  listRowPermissionRules,
  updateRowPermissionRule,
  type RowPermissionRule,
  type RowPermissionRulePayload,
} from '@/services/permission';
import { get } from '@/utils/request';
import PageHeader from '../components/PageHeader.vue';
import PageStatePanel from '@shared/components/PageStatePanel.vue';
import { resolvePageState } from '@shared/pageState';

interface UserOption {
  id: string;
  userCode: string;
  username: string;
  deptId?: string | null;
  adminLevel?: string;
}

interface RoleOption {
  id: string;
  roleCode: string;
  roleName: string;
}

interface SubjectOption {
  value: string;
  label: string;
}

interface AnalysisTableOption {
  id: string;
  tableName: string;
  tableCode: string;
  datasetId?: string;
}

interface RuleFormState {
  ruleName: string;
  enabled: boolean;
  scopeType: string;
  analysisTableId: string;
  dashboardId: string;
  chartId: string;
  subjectType: string;
  subjectId: string;
  allowAll: boolean;
  fieldCode: string | undefined;
  operator: string;
  valueSource: string;
  valueText: string;
  ownerType: string | undefined;
  attribute: string | undefined;
}

const selectedDatasetId = ref<string>();
const router = useRouter();
const datasetOptions = ref<Dataset[]>([]);
const fieldOptions = ref<DatasetField[]>([]);
const userOptions = ref<UserOption[]>([]);
const userSelectOptions = computed(() => userOptions.value.map((user) => ({
  value: user.id,
  label: `${user.username}（${user.userCode}）`,
})));
const departmentOptions = ref<Department[]>([]);
const roleOptions = ref<RoleOption[]>([]);
const analysisTables = ref<AnalysisTableOption[]>([]);
const dashboards = ref<DashboardSummary[]>([]);
const chartOptions = ref<Array<{ value: string; label: string }>>([]);
const ruleList = ref<RowPermissionRule[]>([]);
const loading = ref(false);
const baseOptionsLoading = ref(true);
const pageError = ref<unknown>();
const modalVisible = ref(false);
const modalLoading = ref(false);
const isEditing = ref(false);
const editingRuleId = ref<string>();
const formRef = ref();
const previewUserId = ref<string>();
const pageState = computed(() => {
  const selected = Boolean(selectedDatasetId.value);
  return resolvePageState({
    pending: baseOptionsLoading.value || (selected && loading.value),
    authorized: Boolean(localStorage.getItem('accessToken')),
    error: pageError.value,
    itemCount: selected ? ruleList.value.length : 0,
    emptyTitle: selected ? '暂无行权限规则' : '请先选择数据集',
    emptyDescription: selected
      ? '没有规则时不限制数据；新增规则后可按用户、组织或业务归属限制范围'
      : '选择数据集后可创建并预览行级数据权限',
    emptyActionLabel: selected ? '新增规则' : undefined,
  });
});

const analysisTableOptions = computed(() => analysisTables.value
  .filter((table) => !selectedDatasetId.value || !table.datasetId || table.datasetId === selectedDatasetId.value)
  .map((table) => ({ value: table.id, label: `${table.tableName}（${table.tableCode}）` })));
const dashboardSelectOptions = computed(() => dashboards.value
  .filter((dashboard) => !selectedDatasetId.value || !dashboard.datasetId || dashboard.datasetId === selectedDatasetId.value)
  .map((dashboard) => ({ value: dashboard.dashboardId, label: dashboard.dashboardName })));

const formState = reactive<RuleFormState>({
  ruleName: '',
  enabled: true,
  scopeType: 'dataset',
  analysisTableId: '',
  dashboardId: '',
  chartId: '',
  subjectType: 'all',
  subjectId: '*',
  allowAll: false,
  fieldCode: undefined,
  operator: 'eq',
  valueSource: 'fixed',
  valueText: '',
  ownerType: undefined,
  attribute: undefined,
});

const columns = [
  { title: '规则名称', dataIndex: 'ruleName', key: 'ruleName' },
  { title: '状态', key: 'enabled', width: 80 },
  { title: '范围', key: 'scope', width: 100 },
  { title: '用户条件', key: 'subject', width: 180 },
  { title: '数据过滤', key: 'filter' },
  { title: '操作', key: 'action', width: 170 },
];

const formRules = {
  ruleName: [{ required: true, message: '请输入规则名称', trigger: 'blur' }],
  subjectType: [{ required: true, message: '请选择用户条件类型', trigger: 'change' }],
  subjectId: [{ required: true, message: '请选择或输入用户条件值', trigger: 'change' }],
  analysisTableId: [
    {
      validator: async () => {
        if (formState.scopeType === 'analysisTable' && !formState.analysisTableId.trim()) {
          throw new Error('请选择分析表');
        }
      },
      trigger: 'blur',
    },
  ],
  dashboardId: [
    {
      validator: async () => {
        if ((formState.scopeType === 'dashboard' || formState.scopeType === 'chart') && !formState.dashboardId.trim()) {
          throw new Error('请选择看板');
        }
      },
      trigger: 'blur',
    },
  ],
  chartId: [
    {
      validator: async () => {
        if (formState.scopeType === 'chart' && !formState.chartId.trim()) {
          throw new Error('请选择图表');
        }
      },
      trigger: 'blur',
    },
  ],
  fieldCode: [
    {
      validator: async () => {
        if (!formState.allowAll && !formState.fieldCode) throw new Error('请选择筛选字段');
      },
      trigger: 'change',
    },
  ],
};

const subjectValueOptions = computed<SubjectOption[]>(() => {
  if (formState.subjectType === 'all') return [{ value: '*', label: '所有用户' }];
  if (formState.subjectType === 'user') {
    return userOptions.value.map((item) => ({
      value: item.id,
      label: `${item.username}（${item.userCode}）`,
    }));
  }
  if (formState.subjectType === 'dept') {
    return departmentOptions.value.map((item) => ({
      value: item.id,
      label: item.deptName,
    }));
  }
  if (formState.subjectType === 'role') {
    return roleOptions.value.map((item) => ({
      value: item.id,
      label: item.roleName,
    }));
  }
  if (formState.subjectType === 'adminLevel') {
    return [
      { value: 'super_admin', label: '超级管理员' },
      { value: 'admin', label: '管理员' },
      { value: 'builder', label: '构建者' },
      { value: 'user', label: '普通用户' },
    ];
  }
  return [];
});

async function fetchBaseOptions() {
  baseOptionsLoading.value = true;
  pageError.value = undefined;
  try {
    const [datasetResult, usersResult, departmentsResult, rolesResult, analysisTableResult, dashboardResult] = await Promise.all([
      listDatasets('', undefined, 1, 100),
      get<{ list: UserOption[]; total: number }>('/api/admin/users?pageNo=1&pageSize=100'),
      get<{ list: Department[]; total: number }>('/api/admin/departments?pageNo=1&pageSize=100'),
      get<RoleOption[] | { list: RoleOption[]; total: number }>('/api/admin/roles?pageNo=1&pageSize=100'),
      listTemplateAnalysisTables(),
      listDashboards(undefined, undefined, undefined, 1, 500),
    ]);
    datasetOptions.value = datasetResult.list;
    userOptions.value = usersResult.list;
    departmentOptions.value = departmentsResult.list;
    roleOptions.value = Array.isArray(rolesResult) ? rolesResult : rolesResult.list;
    analysisTables.value = analysisTableResult.list;
    dashboards.value = dashboardResult.list;
  } catch (error) {
    pageError.value = error;
    message.error(errorMessage(error, '加载权限配置选项失败'));
  } finally {
    baseOptionsLoading.value = false;
  }
}

async function handleDatasetChange() {
  if (!selectedDatasetId.value) return;
  loading.value = true;
  pageError.value = undefined;
  try {
    const [fields, rules] = await Promise.all([
      getDatasetFields(selectedDatasetId.value),
      listRowPermissionRules({ datasetId: selectedDatasetId.value }),
    ]);
    fieldOptions.value = fields.filter((field) => !field.isHidden);
    ruleList.value = rules;
  } catch (error) {
    pageError.value = error;
    message.error(errorMessage(error, '加载行权限规则失败'));
  } finally {
    loading.value = false;
  }
}

function retryPage() {
  if (selectedDatasetId.value) {
    void handleDatasetChange();
    return;
  }
  void fetchBaseOptions();
}

function handleLogin() {
  void router.push({ name: 'login' });
}

function resetForm() {
  formState.ruleName = '';
  formState.enabled = true;
  formState.scopeType = 'dataset';
  formState.analysisTableId = '';
  formState.dashboardId = '';
  formState.chartId = '';
  formState.subjectType = 'all';
  formState.subjectId = '*';
  formState.allowAll = false;
  formState.fieldCode = undefined;
  formState.operator = 'eq';
  formState.valueSource = 'fixed';
  formState.valueText = '';
  formState.ownerType = undefined;
  formState.attribute = undefined;
}

function showAddModal() {
  isEditing.value = false;
  editingRuleId.value = undefined;
  resetForm();
  modalVisible.value = true;
}

async function handleEdit(record: RowPermissionRule) {
  isEditing.value = true;
  editingRuleId.value = record.id;
  formState.ruleName = record.ruleName;
  formState.enabled = record.enabled;
  formState.scopeType = record.scope.type || 'dataset';
  formState.analysisTableId = record.scope.analysisTableId || '';
  formState.dashboardId = record.scope.dashboardId || '';
  formState.chartId = record.scope.chartId || '';
  formState.subjectType = record.subject.type;
  formState.subjectId = record.subject.id;
  formState.allowAll = Boolean(record.filter.allowAll);
  formState.fieldCode = record.filter.fieldCode === '__allow_all__' ? undefined : record.filter.fieldCode;
  formState.operator = record.filter.operator || 'eq';
  formState.valueSource = record.filter.valueSource || 'fixed';
  formState.valueText = serializeFilterValue(record.filter);
  formState.ownerType = record.filter.ownerType;
  formState.attribute = record.filter.attribute;
  if (record.scope.type === 'chart' && record.scope.dashboardId) {
    await loadChartOptions(record.scope.dashboardId);
  }
  modalVisible.value = true;
}

function handleScopeTypeChange() {
  formState.analysisTableId = '';
  formState.dashboardId = '';
  formState.chartId = '';
  chartOptions.value = [];
}

async function handleDashboardSelectionChange(value: string) {
  formState.chartId = '';
  chartOptions.value = [];
  if (formState.scopeType === 'chart' && value) await loadChartOptions(value);
}

async function loadChartOptions(dashboardId: string) {
  try {
    const config = await getDashboardConfig(dashboardId);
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

function handleSubjectTypeChange() {
  const options = subjectValueOptions.value;
  formState.subjectId = options.length ? options[0].value : '';
}

function handleValueSourceChange(value: string) {
  if (value === 'currentUserDept' && formState.operator === 'eq') {
    formState.operator = 'in';
  }
}

function buildPayload(): RowPermissionRulePayload {
  if (!selectedDatasetId.value) throw new Error('请选择数据集');
  const filter: RowPermissionRulePayload['filter'] = {
    fieldCode: formState.allowAll ? '__allow_all__' : formState.fieldCode || '',
    operator: formState.operator,
    valueSource: formState.valueSource,
    allowAll: formState.allowAll,
  };

  if (!formState.allowAll) {
    if (formState.valueSource === 'fixed') {
      const values = parseValueText(formState.valueText);
      if (formState.operator === 'in' || formState.operator === 'between') filter.values = values;
      else filter.value = values[0] ?? formState.valueText;
    }
    if (formState.valueSource === 'currentUserOwner') filter.ownerType = formState.ownerType;
    if (formState.valueSource === 'currentUserAttribute') filter.attribute = formState.attribute;
  }

  return {
    ruleName: formState.ruleName,
    enabled: formState.enabled,
    scope: {
      type: formState.scopeType,
      datasetId: selectedDatasetId.value,
      analysisTableId: formState.scopeType === 'analysisTable' ? formState.analysisTableId.trim() : undefined,
      dashboardId:
        formState.scopeType === 'dashboard' || formState.scopeType === 'chart'
          ? formState.dashboardId.trim()
          : undefined,
      chartId: formState.scopeType === 'chart' ? formState.chartId.trim() : undefined,
    },
    subject: {
      type: formState.subjectType,
      id: formState.subjectType === 'all' ? '*' : formState.subjectId,
    },
    filter,
  };
}

async function handleModalOk() {
  try {
    await formRef.value?.validate();
    modalLoading.value = true;
    const payload = buildPayload();
    if (isEditing.value && editingRuleId.value) {
      await updateRowPermissionRule(editingRuleId.value, payload);
      message.success('规则已更新');
    } else {
      await createRowPermissionRule(payload);
      message.success('规则已创建');
    }
    modalVisible.value = false;
    await handleDatasetChange();
  } catch (error) {
    if (error && (error as Record<string, unknown>).errorFields) return;
    message.error((error as Error).message || '保存行权限规则失败');
  } finally {
    modalLoading.value = false;
  }
}

async function handleDelete(record: RowPermissionRule) {
  try {
    await deleteRowPermissionRule(record.id);
    message.success('规则已删除');
    await handleDatasetChange();
  } catch (error) {
    message.error((error as Error).message || '删除行权限规则失败');
  }
}

async function handlePreview(record: RowPermissionRule) {
  if (!record.scope.datasetId) return;
  if (!previewUserId.value) {
    message.warning('请先选择模拟用户');
    return;
  }
  await router.push({
    name: 'PermissionPreview',
    query: {
      userId: previewUserId.value,
      datasetId: selectedDatasetId.value,
      scope: record.scope.type,
      ...(record.scope.analysisTableId ? { analysisTableId: record.scope.analysisTableId } : {}),
      ...(record.scope.dashboardId ? { dashboardId: record.scope.dashboardId } : {}),
      ...(record.scope.chartId ? { chartId: record.scope.chartId } : {}),
    },
  });
}

function fieldLabel(fieldCode: string) {
  if (fieldCode === '__allow_all__') return '全量';
  return fieldOptions.value.find((field) => field.businessFieldCode === fieldCode)?.businessFieldName || fieldCode;
}

function scopeLabel(type: string) {
  const map: Record<string, string> = {
    dataset: '数据集',
    analysisTable: '分析表',
    dashboard: '看板',
    chart: '指定图表',
  };
  return map[type] || type;
}

function subjectLabel(subject: RowPermissionRule['subject']) {
  if (subject.type === 'all' || subject.type === '*') return '所有用户';
  const typeMap: Record<string, string> = {
    user: '用户',
    dept: '部门',
    role: '角色',
    adminLevel: '管理级别',
    'owner:region': '归属区域',
    'owner:store': '归属门店',
    'owner:dealer': '归属经销商',
  };
  return `${typeMap[subject.type] || subject.type}：${subject.displayName}`;
}

function operatorLabel(operator: string) {
  const map: Record<string, string> = {
    eq: '=',
    ne: '!=',
    gt: '>',
    gte: '>=',
    lt: '<',
    lte: '<=',
    contains: '包含',
    in: '属于',
    between: '介于',
  };
  return map[operator] || operator;
}

function filterValueLabel(filter: RowPermissionRule['filter']) {
  if (filter.valueSource === 'currentUserDept') return '当前用户部门';
  if (filter.valueSource === 'currentUserRole') return '当前用户角色';
  if (filter.valueSource === 'currentUserOwner') return `当前用户${filter.ownerType || ''}归属`;
  if (filter.valueSource === 'currentUserAttribute') return `当前用户属性 ${filter.attribute || ''}`;
  if (Array.isArray(filter.values)) return filter.values.join(', ');
  return String(filter.value ?? '');
}

function serializeFilterValue(filter: RowPermissionRule['filter']) {
  if (Array.isArray(filter.values)) return filter.values.join(', ');
  return filter.value === undefined || filter.value === null ? '' : String(filter.value);
}

function parseValueText(text: string) {
  return text
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item !== '');
}

function errorMessage(error: unknown, fallback: string) {
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

onMounted(async () => {
  await fetchBaseOptions();
});
</script>

<style scoped>
.toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 16px;
}

.data-rules-view {
  color: var(--product-text-primary);
}

</style>
