<template>
  <div class="field-rules-view">
    <PageHeader title="字段级权限" description="管理数据集字段的隐藏和脱敏规则" />

    <a-card :bordered="false">
      <div class="toolbar">
        <a-select
          v-model:value="selectedDatasetId"
          placeholder="请选择数据集"
          style="width: 300px"
          @change="handleDatasetChange"
        >
          <a-select-option v-for="ds in datasetOptions" :key="ds.id" :value="ds.id">
            {{ ds.datasetName }}
          </a-select-option>
        </a-select>
        <a-button
          v-if="selectedDatasetId"
          type="primary"
          @click="showAddModal"
        >
          <template #icon><PlusOutlined /></template>
          新增规则
        </a-button>
      </div>

      <a-empty v-if="!selectedDatasetId" description="请先选择数据集" />

      <a-table
        v-else
        :data-source="ruleList"
        :columns="columns"
        :loading="loading"
        :pagination="false"
        row-key="id"
      >
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'ruleType'">
            <a-tag :color="record.accessType === 'hidden' ? 'red' : 'orange'">
              {{ record.accessType === 'hidden' ? '隐藏' : '脱敏' }}
            </a-tag>
          </template>
          <template v-if="column.key === 'action'">
            <a-popconfirm title="确定删除该规则?" @confirm="handleDelete(record)">
              <a-button type="link" size="small" danger>删除</a-button>
            </a-popconfirm>
          </template>
        </template>
        <template #emptyText>
          <a-empty description="暂无字段规则" />
        </template>
      </a-table>
    </a-card>

    <a-modal
      v-model:visible="modalVisible"
      title="新增字段规则"
      :confirm-loading="modalLoading"
      @ok="handleModalOk"
      @cancel="modalVisible = false"
    >
      <a-form layout="vertical" ref="formRef">
        <a-form-item label="字段">
          <a-select
            v-model:value="newRule.fieldCode"
            placeholder="请选择真实字段"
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
        <a-form-item label="适用对象" name="subjectType">
          <a-radio-group v-model:value="newRule.subjectType" @change="handleSubjectTypeChange">
            <a-radio value="all">所有用户</a-radio>
            <a-radio value="user">指定用户</a-radio>
            <a-radio value="dept">指定部门</a-radio>
            <a-radio value="role">指定角色</a-radio>
          </a-radio-group>
        </a-form-item>
        <a-form-item v-if="newRule.subjectType !== 'all'" label="对象ID" name="subjectId">
          <a-select
            v-if="subjectOptions.length"
            v-model:value="newRule.subjectId"
            placeholder="请选择适用对象"
            show-search
            option-filter-prop="label"
          >
            <a-select-option
              v-for="option in subjectOptions"
              :key="option.value"
              :value="option.value"
              :label="option.label"
            >
              {{ option.label }}
            </a-select-option>
          </a-select>
          <a-input v-else v-model:value="newRule.subjectId" placeholder="请输入用户、部门或角色 ID" />
        </a-form-item>
        <a-form-item label="脱敏模式" name="accessType">
          <a-radio-group v-model:value="newRule.accessType">
            <a-radio value="hidden">隐藏</a-radio>
            <a-radio value="mask">脱敏</a-radio>
          </a-radio-group>
        </a-form-item>
        <a-form-item v-if="newRule.accessType === 'mask'" label="脱敏规则">
          <a-input v-model:value="newRule.maskPattern" placeholder="例如：保留前3后4，其余用 *" />
        </a-form-item>
      </a-form>
    </a-modal>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, reactive, onMounted } from 'vue';
import { PlusOutlined } from '@ant-design/icons-vue';
import { message } from 'ant-design-vue';
import type { Dataset, DatasetField } from '@/types/data-center';
import { getDatasetFields, listDatasets } from '@/services/dataCenter';
import { createFieldRule, deleteFieldRule, listFieldRules, type FieldRule } from '@/services/permission';
import PageHeader from '../components/PageHeader.vue';
import { get } from '@/utils/request';

interface UserOption {
  id: string;
  userCode: string;
  username: string;
}

interface DepartmentOption {
  id: string;
  deptName: string;
}

interface RoleOption {
  id: string;
  roleName: string;
}

const selectedDatasetId = ref<string>(undefined as unknown as string);
const datasetOptions = ref<Dataset[]>([]);
const fieldOptions = ref<DatasetField[]>([]);
const userOptions = ref<UserOption[]>([]);
const departmentOptions = ref<DepartmentOption[]>([]);
const roleOptions = ref<RoleOption[]>([]);
const loading = ref(false);
const ruleList = ref<FieldRule[]>([]);

const columns = [
  { title: '字段名', dataIndex: 'fieldCode', key: 'fieldCode' },
  { title: '适用对象', dataIndex: 'subjectType', key: 'subjectType' },
  { title: '规则类型', dataIndex: 'ruleType', key: 'ruleType' },
  { title: '操作', key: 'action' },
];

const modalVisible = ref(false);
const modalLoading = ref(false);
const formRef = ref();

const newRule = reactive({
  fieldCode: undefined as string | undefined,
  subjectType: 'all',
  subjectId: '*',
  accessType: 'hidden',
  maskPattern: '',
});

const subjectOptions = computed(() => {
  if (newRule.subjectType === 'user') {
    return userOptions.value.map((item) => ({
      value: item.id,
      label: `${item.username}（${item.userCode}）`,
    }));
  }
  if (newRule.subjectType === 'dept') {
    return departmentOptions.value.map((item) => ({
      value: item.id,
      label: item.deptName,
    }));
  }
  if (newRule.subjectType === 'role') {
    return roleOptions.value.map((item) => ({
      value: item.id,
      label: item.roleName,
    }));
  }
  return [];
});

async function fetchDatasets() {
  try {
    const result = await listDatasets('', undefined, 1, 100);
    datasetOptions.value = result.list;
  } catch (error) {
    message.error(errorMessage(error, '加载数据集列表失败'));
  }
}

async function fetchSubjectOptions() {
  try {
    const [usersResult, departmentsResult, rolesResult] = await Promise.all([
      get<{ list: UserOption[]; total: number }>('/api/admin/users?pageNo=1&pageSize=100'),
      get<{ list: DepartmentOption[]; total: number }>('/api/admin/departments?pageNo=1&pageSize=100'),
      get<RoleOption[] | { list: RoleOption[]; total: number }>('/api/admin/roles?pageNo=1&pageSize=100'),
    ]);
    userOptions.value = usersResult.list;
    departmentOptions.value = departmentsResult.list;
    roleOptions.value = Array.isArray(rolesResult) ? rolesResult : rolesResult.list;
  } catch (error) {
    message.error(errorMessage(error, '加载适用对象失败'));
  }
}

async function handleDatasetChange() {
  if (!selectedDatasetId.value) return;
  loading.value = true;
  try {
    const [fields, rules] = await Promise.all([
      getDatasetFields(selectedDatasetId.value),
      listFieldRules(selectedDatasetId.value),
    ]);
    fieldOptions.value = fields.filter((field) => !field.isHidden);
    ruleList.value = rules;
  } catch (error) {
    message.error(errorMessage(error, '加载字段权限规则失败'));
  } finally {
    loading.value = false;
  }
}

function showAddModal() {
  newRule.fieldCode = undefined;
  newRule.subjectType = 'all';
  newRule.subjectId = '*';
  newRule.accessType = 'hidden';
  newRule.maskPattern = '';
  modalVisible.value = true;
}

function handleSubjectTypeChange() {
  if (newRule.subjectType === 'all') {
    newRule.subjectId = '*';
    return;
  }
  newRule.subjectId = subjectOptions.value[0]?.value || '';
}

async function handleModalOk() {
  try {
    await formRef.value?.validate();
    if (!newRule.fieldCode) {
      message.warning('请选择字段');
      return;
    }
    if (newRule.subjectType !== 'all' && !newRule.subjectId.trim()) {
      message.warning('请输入适用对象 ID');
      return;
    }
    modalLoading.value = true;
    await createFieldRule({
      datasetId: selectedDatasetId.value,
      fieldCode: newRule.fieldCode,
      subjectType: newRule.subjectType,
      subjectId: newRule.subjectType === 'all' ? '*' : newRule.subjectId.trim(),
      accessType: newRule.accessType,
      maskPattern: newRule.accessType === 'mask' ? newRule.maskPattern : undefined,
    });
    message.success('操作成功');
    modalVisible.value = false;
    handleDatasetChange();
  } catch (error) {
    if (error && (error as Record<string, unknown>).errorFields) return;
    message.error(errorMessage(error, '保存字段权限规则失败'));
  } finally {
    modalLoading.value = false;
  }
}

async function handleDelete(record: FieldRule) {
  try {
    await deleteFieldRule(record.id);
    message.success('规则已删除');
    handleDatasetChange();
  } catch (error) {
    message.error(errorMessage(error, '删除字段权限规则失败'));
  }
}

function errorMessage(error: unknown, fallback: string) {
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

onMounted(() => {
  fetchDatasets();
  fetchSubjectOptions();
});
</script>

<style scoped>
.toolbar {
  display: flex;
  justify-content: space-between;
  margin-bottom: 16px;
}
</style>
