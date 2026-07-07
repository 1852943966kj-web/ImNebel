<template>
  <div class="analysis-tables-view">
    <PageHeader title="分析表管理" description="管理所有分析表，支持编辑和删除" />

    <a-card :bordered="false">
      <div class="toolbar">
        <a-input-search
          v-model:value="searchKeyword"
          placeholder="搜索分析表编码或名称"
          style="width: 300px"
          @search="handleSearch"
        />
        <a-button type="primary" @click="showAddModal">
          <template #icon><PlusOutlined /></template>
          新增分析表        </a-button>
      </div>

      <a-table
        :data-source="tableList"
        :columns="columns"
        :loading="loading"
        :pagination="pagination"
        row-key="id"
        @change="handleTableChange"
      >
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'chartCount'">
            {{ getChartCount(record) }}
          </template>
          <template v-if="column.key === 'createdAt'">
            {{ formatLocalDateTime(record.createdAt) }}
          </template>
          <template v-if="column.key === 'status'">
            <a-tag :color="analysisStatusMeta(record.status).color">
              {{ analysisStatusMeta(record.status).label }}
            </a-tag>
          </template>
          <template v-if="column.key === 'action'">
            <a-space>
              <a-button type="link" size="small" @click="handleEdit(record)">编辑</a-button>
              <a-popconfirm title="确定删除该分析表?" @confirm="handleDelete(record)">
                <a-button type="link" size="small" danger>删除</a-button>
              </a-popconfirm>
            </a-space>
          </template>
        </template>
        <template #emptyText>
          <a-empty description="暂无分析表" />
        </template>
      </a-table>
    </a-card>

    <a-modal
      v-model:visible="modalVisible"
      title="新增分析表"
      :confirm-loading="modalLoading"
      @ok="handleModalOk"
      @cancel="handleModalCancel"
    >
      <a-form :model="formState" :rules="formRules" layout="vertical" ref="formRef">
        <a-form-item label="编码" name="tableCode">
          <a-input v-model:value="formState.tableCode" placeholder="请输入编码" />
        </a-form-item>
        <a-form-item label="名称" name="tableName">
          <a-input v-model:value="formState.tableName" placeholder="请输入名称" />
        </a-form-item>
        <a-form-item label="数据集" name="datasetId">
          <a-select v-model:value="formState.datasetId" placeholder="请选择数据集">
            <a-select-option v-for="ds in datasetOptions" :key="ds.id" :value="ds.id">
              {{ ds.datasetName }}
            </a-select-option>
          </a-select>
        </a-form-item>
        <a-form-item label="描述" name="description">
          <a-textarea v-model:value="formState.description" placeholder="请输入描述" :rows="3" />
        </a-form-item>
      </a-form>
    </a-modal>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { PlusOutlined } from '@ant-design/icons-vue';
import { message } from 'ant-design-vue';
import { get, post, del } from '@/utils/request';
import { countCharts } from '@/utils/analysisFlow';
import { formatLocalDateTime } from '@/utils/fieldFormat';
import PageHeader from '../components/PageHeader.vue';

const router = useRouter();
const loading = ref(false);
const searchKeyword = ref('');

interface AnalysisTable {
  id: string;
  tableCode: string;
  tableName: string;
  datasetId: string;
  datasetName: string;
  description: string;
  flowConfig: unknown;
  chartDefs: unknown;
  status: string;
  createdAt: string;
}

interface AnalysisTablePage {
  list: AnalysisTable[];
  total: number;
  pageNo: number;
  pageSize: number;
}

interface DatasetOption {
  id: string;
  datasetName: string;
  datasetCode: string;
}

const tableList = ref<AnalysisTable[]>([]);
const datasetOptions = ref<DatasetOption[]>([]);

const columns = [
  { title: '编码', dataIndex: 'tableCode', key: 'tableCode' },
  { title: '名称', dataIndex: 'tableName', key: 'tableName' },
  { title: '数据集', dataIndex: 'datasetName', key: 'datasetName' },
  { title: '图表数', key: 'chartCount' },
  { title: '状态', dataIndex: 'status', key: 'status' },
  { title: '创建时间', dataIndex: 'createdAt', key: 'createdAt' },
  { title: '操作', key: 'action' },
];

const pagination = reactive({
  current: 1,
  pageSize: 20,
  total: 0,
  showSizeChanger: true,
    showTotal: (total: number) => '共 ' + total + ' 条',
});

const modalVisible = ref(false);
const modalLoading = ref(false);
const formRef = ref();

interface FormState {
  tableCode: string;
  tableName: string;
  datasetId: string | undefined;
  description: string;
}

const formState = reactive<FormState>({
  tableCode: '',
  tableName: '',
  datasetId: undefined as unknown as string,
  description: '',
});

const formRules = {
  tableCode: [{ required: true, message: '请输入编码', trigger: 'blur' }],
  tableName: [{ required: true, message: '请输入名称', trigger: 'blur' }],
  datasetId: [{ required: true, message: '请选择数据集', trigger: 'change' }],
};

async function fetchData() {
  loading.value = true;
  try {
    const params = new URLSearchParams();
    params.set('pageNo', String(pagination.current));
    params.set('pageSize', String(pagination.pageSize));
    if (searchKeyword.value) {
      params.set('keyword', searchKeyword.value);
    }
      const result = await get<AnalysisTablePage>('/api/admin/analysis-tables?' + params.toString());
    tableList.value = result.list;
    pagination.total = result.total;
  } catch (error) {
    message.error('加载分析表列表失败');
  } finally {
    loading.value = false;
  }
}

async function fetchDatasets() {
  try {
    const result = await get<{ list: DatasetOption[]; total: number }>('/api/admin/datasets?pageNo=1&pageSize=200');
    datasetOptions.value = result.list;
  } catch (error) {
    // silently fail
  }
}

function handleSearch() {
  pagination.current = 1;
  fetchData();
}

function handleTableChange(pag: { current: number; pageSize: number }) {
  pagination.current = pag.current;
  pagination.pageSize = pag.pageSize;
  fetchData();
}

function showAddModal() {
  formState.tableCode = '';
  formState.tableName = '';
  formState.datasetId = undefined as unknown as string;
  formState.description = '';
  modalVisible.value = true;
}

async function handleModalOk() {
  try {
    await formRef.value?.validate();
    modalLoading.value = true;
    const result = await post<any>('/api/admin/analysis-tables', {
      tableCode: formState.tableCode,
      tableName: formState.tableName,
      datasetId: formState.datasetId,
      description: formState.description || undefined,
    });
    message.success('操作成功');
    modalVisible.value = false;
    if (result.analysisTableId) {
      router.push('/analysis/tables/' + result.analysisTableId + '/editor');
    } else {
      fetchData();
    }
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

function handleEdit(record: AnalysisTable) {
    router.push('/analysis/tables/' + record.id + '/editor');
}

async function handleDelete(record: AnalysisTable) {
  try {
    await del('/api/admin/analysis-tables/' + record.id);
    message.success('操作成功');
    fetchData();
  } catch (error) {
    message.error('操作失败');
  }
}

function getChartCount(record: AnalysisTable): number {
  return countCharts(record.chartDefs, record.flowConfig);
}

function analysisStatusMeta(status?: string) {
  const normalized = String(status || '').toLowerCase();
  if (normalized === 'active') return { label: '正常', color: 'green' };
  if (normalized === 'draft') return { label: '草稿', color: 'default' };
  if (normalized === 'inactive') return { label: '停用', color: 'orange' };
  return { label: status || '未知', color: 'default' };
}

onMounted(() => {
  fetchData();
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
