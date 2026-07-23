<template>
  <div class="computed-fields-view">
    <PageHeader title="计算字段" description="管理计算字段，定义公式和表达式" />

    <a-card :bordered="false">
      <div class="toolbar product-filter-bar">
        <a-select
          v-model:value="selectedDatasetId"
          placeholder="搜索"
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
          新增计算字段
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
          :data-source="computedFieldList"
          :columns="columns"
          :pagination="false"
          row-key="id"
        >
          <template #bodyCell="{ column, record }">
            <template v-if="column.key === 'status'">
              <a-tag :color="record.status === 'active' ? 'green' : 'red'">
                {{ record.status === 'active' ? '正常' : '停用' }}
              </a-tag>
            </template>
            <template v-if="column.key === 'returnType'">
              <a-tag>{{ record.returnType }}</a-tag>
            </template>
            <template v-if="column.key === 'action'">
              <a-space>
                <a-button type="link" size="small" @click="handleValidate(record)">校验公式</a-button>
                <a-button type="link" size="small" @click="handleEdit(record)">编辑</a-button>
                <a-popconfirm title="计算字段" @confirm="handleDelete(record)">
                  <a-button type="link" size="small" danger>删除</a-button>
                </a-popconfirm>
              </a-space>
            </template>
          </template>
        </a-table>
      </PageStatePanel>
    </a-card>

    <a-modal
      v-model:open="modalVisible"
      :title="isEditing ? '编辑计算字段' : '新增计算字段'"
      :confirm-loading="modalLoading"
      @ok="handleModalOk"
      @cancel="handleModalCancel"
    >
      <a-form :model="formState" :rules="formRules" layout="vertical" ref="formRef">
        <a-form-item label="字段编码" name="fieldCode">
          <a-input v-model:value="formState.fieldCode" placeholder="请输入字段编码，如 cf_avg_price" />
        </a-form-item>
        <a-form-item label="字段名称" name="fieldName">
          <a-input v-model:value="formState.fieldName" placeholder="搜索" />
        </a-form-item>
        <a-form-item label="计算公式" name="formulaExpr">
          <a-textarea v-model:value="formState.formulaExpr" placeholder="请输入公式，如 amount / quantity" :rows="3" />
        </a-form-item>
        <a-form-item label="返回类型" name="returnType">
          <a-select v-model:value="formState.returnType" placeholder="搜索">
            <a-select-option value="STRING">字符串</a-select-option>
            <a-select-option value="INTEGER">整数</a-select-option>
            <a-select-option value="DECIMAL">小数</a-select-option>
            <a-select-option value="DATE">日期</a-select-option>
            <a-select-option value="BOOLEAN">布尔</a-select-option>
          </a-select>
        </a-form-item>
        <a-form-item label="描述">
          <a-textarea v-model:value="formState.description" placeholder="搜索" :rows="2" />
        </a-form-item>
      </a-form>
    </a-modal>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, reactive, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { PlusOutlined } from '@ant-design/icons-vue';
import { message } from 'ant-design-vue';
import type { Dataset, ComputedField, ComputedFieldForm } from '@/types/data-center';
import {
  listDatasets,
  getComputedFields,
  createComputedField,
  updateComputedField,
  validateComputedField,
  deleteComputedField,
} from '@/services/dataCenter';
import PageHeader from '../components/PageHeader.vue';
import PageStatePanel from '@shared/components/PageStatePanel.vue';
import { resolvePageState } from '@shared/pageState';

const router = useRouter();
const selectedDatasetId = ref<string>(undefined as unknown as string);
const datasetOptions = ref<Dataset[]>([]);
const loading = ref(false);
const computedFieldList = ref<ComputedField[]>([]);
const optionsLoading = ref(true);
const pageError = ref<unknown>();
const pageState = computed(() => {
  const selected = Boolean(selectedDatasetId.value);
  return resolvePageState({
    pending: optionsLoading.value || (selected && loading.value),
    authorized: Boolean(localStorage.getItem('accessToken')),
    error: pageError.value,
    itemCount: selected ? computedFieldList.value.length : 0,
    emptyTitle: selected ? '暂无计算字段' : '请先选择数据集',
    emptyDescription: selected
      ? '新增计算字段后，可集中维护公式和返回类型'
      : '选择数据集后可查看和维护计算字段',
    emptyActionLabel: selected ? '新增计算字段' : undefined,
  });
});

const columns = [
  { title: '', dataIndex: 'fieldCode', key: 'fieldCode' },
  { title: '', dataIndex: 'fieldName', key: 'fieldName' },
  { title: '', dataIndex: 'formulaExpr', key: 'formulaExpr' },
  { title: '', dataIndex: 'returnType', key: 'returnType' },
  { title: '状态', dataIndex: 'status', key: 'status' },
  { title: '操作', key: 'action' },
];

const modalVisible = ref(false);
const modalLoading = ref(false);
const isEditing = ref(false);
const editingFieldId = ref<string | null>(null);
const formRef = ref();

interface FormState {
  fieldCode: string;
  fieldName: string;
  formulaExpr: string;
  returnType: string;
  description: string;
}

const formState = reactive<FormState>({
  fieldCode: '',
  fieldName: '',
  formulaExpr: '',
  returnType: undefined as unknown as string,
  description: '',
});

const formRules = {
  fieldCode: [{ required: true, message: '请输入字段编码', trigger: 'blur' }],
  fieldName: [{ required: true, message: '请输入字段名称', trigger: 'blur' }],
  formulaExpr: [{ required: true, message: '请输入公式表达式', trigger: 'blur' }],
  returnType: [{ required: true, message: '请选择返回类型', trigger: 'change' }],
};

async function fetchDatasets() {
  optionsLoading.value = true;
  pageError.value = undefined;
  try {
    const result = await listDatasets(undefined, undefined, 1, 100);
    datasetOptions.value = result.list;
  } catch (error) {
    pageError.value = error;
    message.error('操作失败');
  } finally {
    optionsLoading.value = false;
  }
}

async function handleDatasetChange() {
  if (!selectedDatasetId.value) return;
  loading.value = true;
  pageError.value = undefined;
  try {
    const result = await getComputedFields(selectedDatasetId.value);
    computedFieldList.value = result;
  } catch (error) {
    pageError.value = error;
    message.error('操作失败');
  } finally {
    loading.value = false;
  }
}

function retryPage() {
  if (selectedDatasetId.value) {
    void handleDatasetChange();
    return;
  }
  void fetchDatasets();
}

function handleLogin() {
  void router.push({ name: 'login' });
}

function showAddModal() {
  isEditing.value = false;
  editingFieldId.value = null;
  formState.fieldCode = '';
  formState.fieldName = '';
  formState.formulaExpr = '';
  formState.returnType = undefined as unknown as string;
  formState.description = '';
  modalVisible.value = true;
}

function handleEdit(record: ComputedField) {
  isEditing.value = true;
  editingFieldId.value = record.id;
  formState.fieldCode = record.fieldCode;
  formState.fieldName = record.fieldName;
  formState.formulaExpr = record.formulaExpr;
  formState.returnType = record.returnType;
  formState.description = record.description || '';
  modalVisible.value = true;
}

async function handleModalOk() {
  try {
    await formRef.value?.validate();
    modalLoading.value = true;
    const form: ComputedFieldForm = {
      fieldCode: formState.fieldCode,
      fieldName: formState.fieldName,
      formulaExpr: formState.formulaExpr,
      returnType: formState.returnType,
      description: formState.description || undefined,
    };
    if (isEditing.value && editingFieldId.value) {
      await updateComputedField(selectedDatasetId.value, editingFieldId.value, form);
    } else {
      await createComputedField(selectedDatasetId.value, form);
    }
    message.success(isEditing.value ? '更新成功' : '创建成功');
    modalVisible.value = false;
    handleDatasetChange();
  } catch (error) {
    if (error && (error as Record<string, unknown>).errorFields) return;
    const err = error as { response?: { data?: { message?: string } }; message?: string };
    message.error(err?.response?.data?.message || err?.message || '---');
  } finally {
    modalLoading.value = false;
  }
}

function handleModalCancel() {
  modalVisible.value = false;
}

async function handleValidate(record: ComputedField) {
  try {
    message.loading({ content: '正在校验公式...', key: 'validate' });
    const result = await validateComputedField(selectedDatasetId.value, record.formulaExpr);
    if (result.valid) {
      message.success({ content: result.message || '---', key: 'validate' });
    } else {
      message.warning({ content: result.message || '---', key: 'validate' });
    }
  } catch (error) {
    message.error({ content: '公式校验失败', key: 'validate' });
  }
}

async function handleDelete(record: ComputedField) {
  try {
    await deleteComputedField(selectedDatasetId.value, record.id);
    message.success('操作成功');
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

.computed-fields-view {
  color: var(--product-text-primary);
}
</style>
