<template>
  <div class="datasets-view">
    <PageHeader title="数据集管理" description="管理所有数据集，配置表结构和SQL查询" />

    <a-card :bordered="false">
      <div class="toolbar product-filter-bar">
        <a-input-search
          v-model:value="searchKeyword"
          placeholder="搜索"
          style="width: 300px"
          @search="handleSearch"
        />
        <a-button type="primary" @click="showAddModal">
          <template #icon><PlusOutlined /></template>
          新增数据集
        </a-button>
      </div>

      <PageStatePanel
        :state="pageState"
        @action="handleEmptyAction"
        @retry="retryPage"
        @login="handleLogin"
      >
        <a-table
          class="product-table"
          :data-source="datasetList"
          :columns="columns"
          :pagination="pagination"
          row-key="id"
          @change="handleTableChange"
        >
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'status'">
            <a-tag :color="record.status === 'active' ? 'green' : record.status === 'draft' ? 'default' : 'orange'">
              {{ record.status === 'active' ? '正常' : record.status === 'draft' ? '草稿' : '停用' }}
            </a-tag>
          </template>
          <template v-if="column.key === 'latestDataAt'">
            {{ formatLocalDateTime(record.latestDataAt) }}
          </template>
          <template v-if="column.key === 'action'">
            <a-space>
              <a-button type="link" size="small" @click="goToDetail(record)">数据详情</a-button>
              <a-button type="link" size="small" @click="handleEdit(record)">编辑</a-button>
              <a-popconfirm :title="record.status === 'active' ? '确定停用该数据集?' : '确定启用该数据集?'" @confirm="handleToggleStatus(record)">
                <a-button type="link" size="small">{{ record.status === 'active' ? '停用' : '启用' }}</a-button>
              </a-popconfirm>
              <a-popconfirm title="确定删除该数据集? 此操作不可恢复" @confirm="handleDelete(record)">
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
      :title="isEditing ? '编辑数据集' : '新增数据集'"
      :confirm-loading="modalLoading"
      @ok="handleModalOk"
      @cancel="handleModalCancel"
    >
      <a-form :model="formState" :rules="formRules" layout="vertical" ref="formRef">
        <a-form-item label="数据集编码" name="datasetCode">
          <a-input v-model:value="formState.datasetCode" placeholder="搜索" :disabled="isEditing" />
        </a-form-item>
        <a-form-item label="数据集名称" name="datasetName">
          <a-input v-model:value="formState.datasetName" placeholder="搜索" />
        </a-form-item>
        <a-form-item label="关联数据源" name="sourceId">
          <a-select v-model:value="formState.sourceId" placeholder="搜索">
            <a-select-option v-for="ds in dataSourceOptions" :key="ds.id" :value="ds.id">
              {{ ds.sourceName }}
            </a-select-option>
          </a-select>
        </a-form-item>
        <a-form-item label="描述" name="description">
          <a-textarea v-model:value="formState.description" placeholder="搜索" :rows="3" />
        </a-form-item>
      </a-form>
    </a-modal>

    <a-drawer
      :open="previewVisible"
      title="数据集管理"
      placement="right"
      width="640"
      @close="handlePreviewClose"
    >
      <a-spin :spinning="previewLoading">
        <a-empty v-if="!previewData && !previewError" description="管理所有数据集，配置表结构和SQL查询" />
        <a-result v-else-if="previewError" status="error" :title="previewError">
          <template #extra>
            <a-button size="small" @click="retryPreview">重试</a-button>
          </template>
        </a-result>
        <template v-else>
          <a-alert
            v-if="previewData!.warning"
            :message="previewData!.warning"
            type="warning"
            show-icon
            style="margin-bottom:12px"
          />
          <div v-if="previewData!.tables && previewData!.tables.length > 0" style="margin-bottom:12px">
            <span style="font-weight:600;margin-right:8px;">选择数据表：</span>
            <a-select
              v-model:value="selectedTable"
              style="width: 280px"
              placeholder="搜索"
              show-search
              :filter-option="(input:string,option:any)=>option.value.toLowerCase().includes(input.toLowerCase())"
              @change="handleTableSelect"
            >
              <a-select-option v-for="t in previewData!.tables" :key="t" :value="t">{{ t }}</a-select-option>
            </a-select>
            <a-button v-if="selectedTable" size="small" type="link" @click="handleTableSelect(selectedTable)" style="margin-left:8px">刷新</a-button>
          </div>
          <h4>字段列表 <span v-if="selectedTable" style="color:#999;font-size:12px">（{{ selectedTable }}）</span></h4>
          <a-table
            class="product-table"
            :data-source="previewData!.fields"
            :columns="fieldColumns"
            :pagination="false"
            size="small"
            row-key="id"
          >
            <template #emptyText>
              <a-empty description="管理所有数据集，配置表结构和SQL查询" />
            </template>
          </a-table>
          <h4 style="margin-top: 16px">示例数据</h4>
          <a-table
            class="product-table"
            :data-source="previewData!.rows"
            :columns="previewRowColumns"
            :pagination="false"
            size="small"
            row-key="(_, idx) => idx"
          >
            <template #bodyCell="{ column, record }">
              {{ formatPreviewCell(record[column.dataIndex as string], column.dataIndex as string) }}
            </template>
            <template #emptyText>
              <a-empty description="管理所有数据集，配置表结构和SQL查询" />
            </template>
          </a-table>
        </template>
      </a-spin>
    </a-drawer>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { PlusOutlined } from '@ant-design/icons-vue';
import { message } from 'ant-design-vue';
import type { Dataset, DatasetForm, DatasetPreview, DataSource } from '@/types/data-center';
import { listDatasets, createDataset, updateDataset, toggleDatasetStatus, getDatasetPreview, deleteDataset } from '@/services/dataCenter';
import { listDataSources } from '@/services/dataCenter';
import PageHeader from '../components/PageHeader.vue';
import { formatFieldValue, formatLocalDateTime } from '@/utils/fieldFormat';
import PageStatePanel from '@shared/components/PageStatePanel.vue';
import { resolvePageState } from '@shared/pageState';

const loading = ref(true);
const searchKeyword = ref('');
const appliedSearchKeyword = ref('');

const datasetList = ref<Dataset[]>([]);
const listError = ref<unknown>();
const pageState = computed(() => {
  const hasActiveQuery = appliedSearchKeyword.value.length > 0;
  return resolvePageState({
    pending: loading.value,
    authorized: Boolean(localStorage.getItem('accessToken')),
    error: listError.value,
    itemCount: pagination.total,
    hasActiveQuery,
    emptyTitle: hasActiveQuery ? '未找到匹配的数据集' : '暂无数据集',
    emptyDescription: hasActiveQuery ? '请调整搜索关键词后重试' : '新增数据集后即可配置表结构和业务字段',
    emptyActionLabel: hasActiveQuery ? '清除搜索' : '新增数据集',
  });
});
const dataSourceOptions = ref<DataSource[]>([]);
const pagination = reactive({
  current: 1,
  pageSize: 20,
  total: 0,
  showSizeChanger: true,
  showTotal: (total: number) => `共 ${total} 条`,
});

const columns = [
  { title: '', dataIndex: 'datasetCode', key: 'datasetCode' },
  { title: '数据集', dataIndex: 'datasetName', key: 'datasetName' },
  { title: '', dataIndex: 'sourceId', key: 'sourceId' },
  { title: '状态', dataIndex: 'status', key: 'status' },
  { title: '', dataIndex: 'latestDataAt', key: 'latestDataAt' },
  { title: '操作', key: 'action' },
];

const fieldColumns = [
  { title: '', dataIndex: 'physicalFieldName', key: 'physicalFieldName' },
  { title: '', dataIndex: 'businessFieldName', key: 'businessFieldName' },
  { title: '', dataIndex: 'fieldType', key: 'fieldType' },
  { title: '', dataIndex: 'isFilterable', key: 'isFilterable' },
  { title: '', dataIndex: 'isGroupable', key: 'isGroupable' },
  { title: '可聚合', dataIndex: 'isAggregatable', key: 'isAggregatable' },
];

const previewRowColumns = computed(() => {
  if (!previewData.value) return [];
  const fieldMap = buildPreviewFieldMap();
  // 如果有数据行，用第一行的keys作为列定义
  const rows = previewData.value.rows;
  if (Array.isArray(rows) && rows.length > 0) {
    return Object.keys(rows[0] as Record<string, unknown>).map((key) => ({
      title: fieldMap.get(key)?.businessFieldName || key,
      dataIndex: key,
      key,
    }));
  }
  // 没有数据行时，用字段列表生成列定义
  if (previewData.value.fields.length > 0) {
    return previewData.value.fields.map((f) => ({
      title: f.businessFieldName || f.physicalFieldName,
      dataIndex: f.physicalFieldName,
      key: f.physicalFieldName,
    }));
  }
  return [];
});
let latestRequestId = 0;

function buildPreviewFieldMap() {
  const map = new Map<string, DatasetPreview['fields'][number]>();
  for (const field of previewData.value?.fields || []) {
    map.set(field.physicalFieldName, field);
    if (field.businessFieldCode) map.set(field.businessFieldCode, field);
    if (field.businessFieldName) map.set(field.businessFieldName, field);
  }
  return map;
}

function formatPreviewCell(value: unknown, key: string): string {
  return formatFieldValue(value, buildPreviewFieldMap().get(key));
}

const modalVisible = ref(false);
const modalLoading = ref(false);
const isEditing = ref(false);
const editingId = ref<string | null>(null);
const formRef = ref();

interface FormState {
  datasetCode: string;
  datasetName: string;
  sourceId: string;
  description: string;
}

const formState = reactive<FormState>({
  datasetCode: '',
  datasetName: '',
  sourceId: undefined as unknown as string,
  description: '',
});

const formRules = {
  datasetCode: [{ required: true, message: '请输入编码', trigger: 'blur' }],
  datasetName: [{ required: true, message: '请输入名称', trigger: 'blur' }],
  sourceId: [{ required: true, message: '请选择数据源', trigger: 'change' }],
};

const previewVisible = ref(false);
const previewLoading = ref(false);
const previewData = ref<DatasetPreview | null>(null);
const previewError = ref<string | null>(null);
/** 记录当前预览的数据集 ID，供重试使用 */
const previewDatasetId = ref<string | null>(null);
const selectedTable = ref<string>('');

async function handleTableSelect(tableName: string) {
  if (!previewDatasetId.value) return;
  selectedTable.value = tableName;
  previewLoading.value = true;
  previewError.value = null;
  try {
    const data = await getDatasetPreview(previewDatasetId.value, tableName);
    previewData.value = data;
  } catch (error) {
    const err = error as { response?: { data?: { message?: string } }; message?: string };
    previewError.value = err?.response?.data?.message || err?.message || '加载失败';
  } finally {
    previewLoading.value = false;
  }
}

async function fetchData() {
  const requestId = ++latestRequestId;
  loading.value = true;
  listError.value = undefined;
  try {
    const result = await listDatasets(appliedSearchKeyword.value || undefined, undefined, pagination.current, pagination.pageSize);
    if (requestId !== latestRequestId) return;
    datasetList.value = result.list;
    pagination.total = result.total;
  } catch (error) {
    if (requestId !== latestRequestId) return;
    listError.value = error;
    message.error(error instanceof Error ? error.message : '加载数据集列表失败');
  } finally {
    if (requestId === latestRequestId) loading.value = false;
  }
}

async function fetchDataSources() {
  try {
    const result = await listDataSources(undefined, 1, 500);
    dataSourceOptions.value = result.list;
    return result.list;
  } catch (error) {
    return dataSourceOptions.value;
  }
}

function retryPage() {
  void fetchData();
}

function handleEmptyAction() {
  if (appliedSearchKeyword.value) {
    searchKeyword.value = '';
    appliedSearchKeyword.value = '';
    pagination.current = 1;
    void fetchData();
    return;
  }
  void showAddModal();
}

function hasDataSourceOption(sourceId: string) {
  return dataSourceOptions.value.some((source) => source.id === sourceId);
}

const router2 = useRouter();

function handleLogin() {
  void router2.push('/login');
}

function goToDetail(record: Dataset) {
  router2.push('/data-center/datasets/' + record.id);
}

function handleSearch() {
  searchKeyword.value = searchKeyword.value.trim();
  appliedSearchKeyword.value = searchKeyword.value.trim();
  pagination.current = 1;
  void fetchData();
}

function handleTableChange(pag: { current: number; pageSize: number }) {
  pagination.current = pag.current;
  pagination.pageSize = pag.pageSize;
  fetchData();
}

async function showAddModal() {
  isEditing.value = false;
  editingId.value = null;
  formState.datasetCode = '';
  formState.datasetName = '';
  formState.sourceId = undefined as unknown as string;
  formState.description = '';
  modalVisible.value = true;
  await fetchDataSources();
}

async function handleEdit(record: Dataset) {
  isEditing.value = true;
  editingId.value = record.id;
  formState.datasetCode = record.datasetCode;
  formState.datasetName = record.datasetName;
  formState.sourceId = record.sourceId;
  formState.description = record.description || '';
  modalVisible.value = true;
  await fetchDataSources();
  if (formState.sourceId && !hasDataSourceOption(formState.sourceId)) {
    message.warning('当前数据集关联的数据源已不存在，请重新选择数据源');
    formState.sourceId = undefined as unknown as string;
  }
}

async function handleModalOk() {
  try {
    await formRef.value?.validate();
    modalLoading.value = true;
    await fetchDataSources();
    if (!hasDataSourceOption(formState.sourceId)) {
      message.error('当前选择的数据源已不存在或已刷新，请重新选择数据源');
      formState.sourceId = undefined as unknown as string;
      return;
    }
    const form: DatasetForm = {
      datasetCode: formState.datasetCode,
      datasetName: formState.datasetName,
      sourceId: formState.sourceId,
      description: formState.description || undefined,
    };
    if (isEditing.value && editingId.value) {
      await updateDataset(editingId.value, form);
    } else {
      await createDataset(form);
    }
    message.success(isEditing.value ? '更新成功' : '创建成功');
    modalVisible.value = false;
    fetchData();
  } catch (error) {
    if (error && (error as Record<string, unknown>).errorFields) return;
    message.error('操作失败');
  } finally {
    modalLoading.value = false;
  }
}

function handleModalCancel() {
  modalVisible.value = false;
}

async function handlePreview(record: Dataset) {
  previewVisible.value = true;
  previewLoading.value = true;
  previewError.value = null;
  previewData.value = null;
  previewDatasetId.value = record.id;
  selectedTable.value = '';
  try {
    const data = await getDatasetPreview(record.id);
    previewData.value = data;
  } catch (error) {
    const err = error as { response?: { data?: { message?: string } }; message?: string };
    const errMsg = err?.response?.data?.message || err?.message || '加载预览数据失败';
    previewError.value = errMsg;
    message.error(errMsg);
    previewData.value = null;
  } finally {
    previewLoading.value = false;
  }
}

function handlePreviewClose() {
  previewVisible.value = false;
  previewData.value = null;
  previewError.value = null;
  previewDatasetId.value = null;
}

async function retryPreview() {
  if (!previewDatasetId.value) return;
  previewLoading.value = true;
  previewError.value = null;
  try {
    const data = await getDatasetPreview(previewDatasetId.value);
    previewData.value = data;
  } catch (error) {
    const err = error as { response?: { data?: { message?: string } }; message?: string };
    previewError.value = err?.response?.data?.message || err?.message || '加载预览数据失败';
  } finally {
    previewLoading.value = false;
  }
}

async function handleToggleStatus(record: Dataset) {
  try {
    await toggleDatasetStatus(record.id);
    message.success(record.status === 'active' ? '已停用' : '已启用');
    fetchData();
  } catch {
    message.error('操作失败');
  }
}

async function handleDelete(record: Dataset) {
  try {
    await deleteDataset(record.id);
    message.success('操作成功');
    fetchData();
  } catch {
    message.error('操作失败');
  }
}

onMounted(() => {
  fetchData();
  fetchDataSources();
});
</script>

<style scoped>
.toolbar {
  display: flex;
  justify-content: space-between;
  margin-bottom: 16px;
}

.datasets-view {
  color: var(--product-text-primary);
}
</style>
