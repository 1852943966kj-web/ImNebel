<template>
  <div class="data-rules-view">
    <PageHeader title="行级数据权限" description="按数据集维度设置数据行级过滤规则" />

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
          <template v-if="column.key === 'action'">
            <a-space>
              <a-button type="link" size="small" @click="handleEdit(record)">编辑</a-button>
              <a-popconfirm title="确定删除该规则?" @confirm="handleDelete(record)">
                <a-button type="link" size="small" danger>删除</a-button>
              </a-popconfirm>
            </a-space>
          </template>
        </template>
        <template #emptyText>
          <a-empty description="暂无数据规则" />
        </template>
      </a-table>
    </a-card>

    <a-modal
      v-model:visible="modalVisible"
      :title="isEditing ? '编辑规则' : '新增规则'"
      :confirm-loading="modalLoading"
      @ok="handleModalOk"
      @cancel="modalVisible = false"
    >
      <a-form :model="formState" layout="vertical" ref="formRef">
        <a-form-item label="规则名称">
          <a-input v-model:value="formState.ruleName" placeholder="请输入规则名称" />
        </a-form-item>
        <a-form-item label="规则值" name="ruleValue">
          <a-select v-model:value="formState.ruleType" placeholder="请选择类型">
            <a-select-option value="allow">允许</a-select-option>
            <a-select-option value="deny">拒绝</a-select-option>
          </a-select>
        </a-form-item>
        <a-form-item label="字段">
          <a-select v-model:value="formState.fieldName" placeholder="请选择字段">
            <a-select-option value="region">区域</a-select-option>
            <a-select-option value="dept">部门</a-select-option>
            <a-select-option value="amount">金额</a-select-option>
          </a-select>
        </a-form-item>
        <a-form-item label="操作符">
          <a-select v-model:value="formState.operator" placeholder="请选择操作符">
            <a-select-option value="eq">等于</a-select-option>
            <a-select-option value="neq">不等于</a-select-option>
            <a-select-option value="gt">大于</a-select-option>
            <a-select-option value="lt">小于</a-select-option>
            <a-select-option value="in">包含</a-select-option>
            <a-select-option value="like">模糊</a-select-option>
          </a-select>
        </a-form-item>
        <a-form-item label="规则值">
          <a-input v-model:value="formState.ruleValue" placeholder="请输入规则值" />
        </a-form-item>
      </a-form>
    </a-modal>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, onMounted } from 'vue';
import { PlusOutlined } from '@ant-design/icons-vue';
import { message } from 'ant-design-vue';
import type { Dataset } from '@/types/data-center';
import { listDatasets } from '@/services/dataCenter';
import { get, post, put, del } from '@/utils/request';
import PageHeader from '../components/PageHeader.vue';

interface DataRule {
  id: string;
  ruleName: string;
  ruleType: string;
  fieldName: string;
  operator: string;
  ruleValue: string;
}

const selectedDatasetId = ref<string>(undefined as unknown as string);
const datasetOptions = ref<Dataset[]>([]);
const loading = ref(false);
const ruleList = ref<DataRule[]>([]);

const columns = [
  { title: '规则名称', dataIndex: 'ruleName', key: 'ruleName' },
  { title: '规则类型', dataIndex: 'ruleType', key: 'ruleType' },
  { title: '字段', dataIndex: 'fieldName', key: 'fieldName' },
  { title: '操作人', dataIndex: 'operator', key: 'operator' },
  { title: '规则值', dataIndex: 'ruleValue', key: 'ruleValue' },
  { title: '操作', key: 'action' },
];

const modalVisible = ref(false);
const modalLoading = ref(false);
const isEditing = ref(false);
const editingRuleId = ref<string | null>(null);
const formRef = ref();

const formState = reactive({
  ruleName: '',
  ruleType: undefined as string | undefined,
  fieldName: undefined as string | undefined,
  operator: undefined as string | undefined,
  ruleValue: '',
});

async function fetchDatasets() {
  try {
    const result = await listDatasets('', undefined, 1, 100);
    datasetOptions.value = result.list;
  } catch (error) {
    message.error('加载数据集列表失败');
  }
}

async function handleDatasetChange() {
  if (!selectedDatasetId.value) return;
  loading.value = true;
  try {
    ruleList.value = await get<DataRule[]>(`/api/admin/datasets/${selectedDatasetId.value}/data-rules`);
  } catch (error) {
    message.error('操作失败');
  } finally {
    loading.value = false;
  }
}

function showAddModal() {
  isEditing.value = false;
  formState.ruleName = '';
  formState.ruleType = undefined;
  formState.fieldName = undefined;
  formState.operator = undefined;
  formState.ruleValue = '';
  modalVisible.value = true;
}

function handleEdit(record: DataRule) {
  isEditing.value = true;
  editingRuleId.value = record.id;
  formState.ruleName = record.ruleName;
  formState.ruleType = record.ruleType;
  formState.fieldName = record.fieldName;
  formState.operator = record.operator;
  formState.ruleValue = record.ruleValue;
  modalVisible.value = true;
}

async function handleModalOk() {
  try {
    await formRef.value?.validate();
    modalLoading.value = true;
    const payload = {
      ruleName: formState.ruleName,
      ruleType: formState.ruleType,
      fieldName: formState.fieldName,
      operator: formState.operator,
      ruleValue: formState.ruleValue,
    };
    if (isEditing.value && editingRuleId) {
      await put(`/api/admin/datasets/${selectedDatasetId.value}/data-rules/${editingRuleId}`, payload);
    } else {
      await post(`/api/admin/datasets/${selectedDatasetId.value}/data-rules`, payload);
    }
    message.success(isEditing.value ? '更新成功' : '创建成功');
    modalVisible.value = false;
    handleDatasetChange();
  } catch (error) {
    if (error && (error as Record<string, unknown>).errorFields) return;
    message.error('操作失败');
  } finally {
    modalLoading.value = false;
  }
}

async function handleDelete(record: DataRule) {
  try {
    await del(`/api/admin/datasets/${selectedDatasetId.value}/data-rules/${record.id}`);
    message.success('规则已删除');
    handleDatasetChange();
  } catch (error) {
    message.error('操作失败');
  }
}

onMounted(() => {
  fetchDatasets();
});
</script>

<style scoped>
.toolbar {
  display: flex;
  justify-content: space-between;
  margin-bottom: 16px;
}
</style>
