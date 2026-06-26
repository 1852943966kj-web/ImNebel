<template>
  <div class="dashboards-view">
    <PageHeader title="新建看板" description="管理所有看板，支持新建、编辑和删除" />

    <a-card :bordered="false">
      <div class="toolbar">
        <a-input-search
          v-model:value="searchKeyword"
          placeholder="搜索"
          style="width: 300px"
          @search="handleSearch"
        />
        <a-button type="primary" @click="showAddModal">
          <template #icon><PlusOutlined /></template>
          新增看板
        </a-button>
      </div>

      <a-table
        :data-source="dashboardList"
        :columns="columns"
        :loading="loading"
        :pagination="pagination"
        row-key="dashboardId"
        @change="handleTableChange"
      >
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'status'">
            <a-tag :color="record.status === 'PUBLISHED' ? 'green' : record.status === 'DRAFT' ? 'default' : 'orange'">
              {{ record.status === 'PUBLISHED' ? '已发布' : record.status === 'DRAFT' ? '草稿' : '停用' }}
            </a-tag>
          </template>
          <template v-if="column.key === 'allowExport'">
            {{ record.allowExport ? '是' : '否' }}
          </template>
          <template v-if="column.key === 'action'">
            <a-space>
              <a-button type="link" size="small" @click="handleEdit(record)">编辑</a-button>
              <a-button type="link" size="small" @click="handlePreview(record)">预览</a-button>
              <a-button type="link" size="small" @click="handleCopy(record)">复制</a-button>
              <a-popconfirm title="确定删除该看板?" @confirm="handleDelete(record)">
                <a-button type="link" size="small" danger>删除</a-button>
              </a-popconfirm>
            </a-space>
          </template>
        </template>
        <template #emptyText>
          <a-empty description="管理所有看板，支持新建、编辑和删除" />
        </template>
      </a-table>
    </a-card>

    <a-modal
      v-model:visible="modalVisible"
      title="新建看板"
      :confirm-loading="modalLoading"
      @ok="handleModalOk"
      @cancel="handleModalCancel"
    >
      <a-form :model="formState" :rules="formRules" layout="vertical" ref="formRef">
        <a-form-item label="看板编码" name="dashboardCode">
          <a-input v-model:value="formState.dashboardCode" placeholder="搜索" />
        </a-form-item>
        <a-form-item label="看板名称" name="dashboardName">
          <a-input v-model:value="formState.dashboardName" placeholder="搜索" />
        </a-form-item>
        <a-form-item label="关联数据集" name="datasetId">
          <a-select v-model:value="formState.datasetId" placeholder="搜索">
            <a-select-option v-for="ds in datasetOptions" :key="ds.id" :value="ds.id">
              {{ ds.datasetName }}
            </a-select-option>
          </a-select>
        </a-form-item>
        <a-form-item label="描述">
          <a-textarea v-model:value="formState.description" placeholder="搜索" :rows="3" />
        </a-form-item>
        <a-form-item label="允许导出">
          <a-switch v-model:checked="formState.allowExport" />
        </a-form-item>
        <a-form-item label="允许查看明细">
          <a-switch v-model:checked="formState.allowDetailView" />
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
import type { DashboardSummary, DashboardForm } from '@/types/dashboard-center';
import type { Dataset, PagedResult } from '@/types/data-center';
import { listUsableDashboardDatasets } from '@/services/dataCenter';
import { listDashboards, createDashboard, getDashboard, deleteDashboard } from '@/services/dashboardCenter';
import PageHeader from '../components/PageHeader.vue';

const router = useRouter();
const loading = ref(false);
const searchKeyword = ref('');

const dashboardList = ref<DashboardSummary[]>([]);
const datasetOptions = ref<Dataset[]>([]);
const pagination = reactive({
  current: 1,
  pageSize: 20,
  total: 0,
  showSizeChanger: true,
  showTotal: (total: number) => '共 ' + total + ' 条',
});

const columns = [
  { title: '看板编码', dataIndex: 'dashboardCode', key: 'dashboardCode' },
  { title: '看板名称', dataIndex: 'dashboardName', key: 'dashboardName' },
  { title: '数据集', dataIndex: 'datasetName', key: 'datasetName' },
  { title: '状态', dataIndex: 'status', key: 'status' },
  { title: '版本号', dataIndex: 'currentVersionNo', key: 'currentVersionNo' },
  { title: '允许导出', dataIndex: 'allowExport', key: 'allowExport' },
  { title: '创建时间', dataIndex: 'createdAt', key: 'createdAt' },
  { title: '操作', key: 'action' },
];

const modalVisible = ref(false);
const modalLoading = ref(false);
const formRef = ref();

interface FormState {
  dashboardCode: string;
  dashboardName: string;
  datasetId: string;
  description: string;
  allowExport: boolean;
  allowDetailView: boolean;
}

const formState = reactive<FormState>({
  dashboardCode: '',
  dashboardName: '',
  datasetId: undefined as unknown as string,
  description: '',
  allowExport: true,
  allowDetailView: true,
});

const formRules = {
  dashboardCode: [{ required: true, message: '请输入编码', trigger: 'blur' }],
  dashboardName: [{ required: true, message: '请输入名称', trigger: 'blur' }],
  datasetId: [{ required: true, message: '请选择数据集', trigger: 'change' }],
};

async function fetchData() {
  loading.value = true;
  try {
    const result = await listDashboards(searchKeyword.value, undefined, undefined, pagination.current, pagination.pageSize);
    dashboardList.value = result.list;
    pagination.total = result.total;
  } catch (error: any) {
    message.error(error?.message || '加载看板列表失败');
  } finally {
    loading.value = false;
  }
}

async function fetchDatasets() {
  try {
    const result = await listUsableDashboardDatasets(1, 100);
    datasetOptions.value = result.list;
  } catch (error: any) {
    message.error(error?.message || '加载数据集列表失败');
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
  formState.dashboardCode = '';
  formState.dashboardName = '';
  formState.datasetId = undefined as unknown as string;
  formState.description = '';
  formState.allowExport = true;
  formState.allowDetailView = true;
  modalVisible.value = true;
}

async function handleModalOk() {
  try {
    await formRef.value?.validate();
    modalLoading.value = true;
    await createDashboard(formState);
    message.success('操作成功');
    modalVisible.value = false;
    fetchData();
  } catch (error: any) {
    if (error && (error as Record<string, unknown>).errorFields) return;
    message.error(error?.message || '创建看板失败');
  } finally {
    modalLoading.value = false;
  }
}

function handleModalCancel() {
  modalVisible.value = false;
}

function handleEdit(record: DashboardSummary) {
  router.push('/dashboard-center/dashboards/' + record.dashboardId + '/editor');
}

function handlePreview(record: DashboardSummary) {
  router.push('/dashboard-center/dashboards/' + record.dashboardId + '/preview');
}

async function handleCopy(record: DashboardSummary) {
  try {
    const detail = await getDashboard(record.dashboardId);
    await createDashboard({
      dashboardCode: record.dashboardCode + '_copy',
      dashboardName: record.dashboardName + ' (副本)',
      datasetId: detail.datasetId,
      description: detail.description ?? undefined,
      allowExport: detail.allowExport,
      allowDetailView: detail.allowDetailView,
    });
    message.success('操作成功');
    fetchData();
  } catch (error: any) {
    message.error(error?.message || '复制看板失败');
  }
}

async function handleDelete(record: DashboardSummary) {
  try {
    await deleteDashboard(record.dashboardId);
    message.success('操作成功');
    fetchData();
  } catch (error: any) {
    message.error(error?.message || '删除看板失败');
  }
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

