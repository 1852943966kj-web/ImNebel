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
            <a-tag :color="record.ruleType === 'hidden' ? 'red' : 'orange'">
              {{ record.ruleType === 'hidden' ? '隐藏' : '脱敏' }}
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
          <a-select v-model:value="newRule.fieldName" placeholder="请选择字段">
            <a-select-option value="customer_name">客户名称</a-select-option>
            <a-select-option value="phone">手机号</a-select-option>
            <a-select-option value="email">邮箱</a-select-option>
            <a-select-option value="amount">金额</a-select-option>
          </a-select>
        </a-form-item>
        <a-form-item label="脱敏模式" name="maskMode">
          <a-radio-group v-model:value="newRule.ruleType">
            <a-radio value="hidden">隐藏</a-radio>
            <a-radio value="mask">脱敏</a-radio>
          </a-radio-group>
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
import { get, post, del } from '@/utils/request';
import PageHeader from '../components/PageHeader.vue';

interface FieldRule {
  id: string;
  fieldName: string;
  ruleType: string;
}

const selectedDatasetId = ref<string>(undefined as unknown as string);
const datasetOptions = ref<Dataset[]>([]);
const loading = ref(false);
const ruleList = ref<FieldRule[]>([]);

const columns = [
  { title: '字段名', dataIndex: 'fieldName', key: 'fieldName' },
  { title: '规则类型', dataIndex: 'ruleType', key: 'ruleType' },
  { title: '操作', key: 'action' },
];

const modalVisible = ref(false);
const modalLoading = ref(false);
const formRef = ref();

const newRule = reactive({
  fieldName: undefined as string | undefined,
  ruleType: 'hidden',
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
    ruleList.value = await get<FieldRule[]>(`/api/admin/datasets/${selectedDatasetId.value}/field-rules`);
  } catch (error) {
    message.error('操作失败');
  } finally {
    loading.value = false;
  }
}

function showAddModal() {
  newRule.fieldName = undefined;
  newRule.ruleType = 'hidden';
  modalVisible.value = true;
}

async function handleModalOk() {
  try {
    await formRef.value?.validate();
    if (!newRule.fieldName) {
      message.warning('请注意');
      return;
    }
    modalLoading.value = true;
    await post(`/api/admin/datasets/${selectedDatasetId.value}/field-rules`, {
      fieldName: newRule.fieldName,
      ruleType: newRule.ruleType,
    });
    message.success('操作成功');
    modalVisible.value = false;
    handleDatasetChange();
  } catch (error) {
    if (error && (error as Record<string, unknown>).errorFields) return;
    message.error('操作失败');
  } finally {
    modalLoading.value = false;
  }
}

async function handleDelete(record: FieldRule) {
  try {
    await del(`/api/admin/datasets/${selectedDatasetId.value}/field-rules/${record.id}`);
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
