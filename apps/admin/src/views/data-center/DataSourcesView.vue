<template>
  <div class="data-sources-view">
    <PageHeader title="数据源管理" description="管理所有数据连接，支持数据库和文件导入" />

    <a-card :bordered="false">
      <div class="toolbar product-filter-bar">
        <a-input-search
          v-model:value="searchKeyword"
          placeholder="搜索数据源名称/编码/类型"
          style="width: 300px"
          @search="handleSearch"
        />
        <a-button type="primary" @click="showAddModal">
          <template #icon><PlusOutlined /></template>
          新增数据源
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
          :data-source="dataSourceList"
          :columns="columns"
          :pagination="pagination"
          row-key="id"
          @change="handleTableChange"
        >
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'sourceType'">
            <a-tag>{{ record.sourceType }}</a-tag>
          </template>
          <template v-if="column.key === 'connectionMode'">
            {{ displayConnectionMode(record) }}
          </template>
          <template v-if="column.key === 'syncMode'">
            {{ displaySyncMode(record) }}
          </template>
          <template v-if="column.key === 'lastSyncAt'">
            {{ formatLocalDateTime(record.lastSyncAt) }}
          </template>
          <template v-if="column.key === 'status'">
            <a-tag :color="record.status === 'active' ? 'green' : 'red'">
              {{ record.status === 'active' ? '正常' : '停用' }}
            </a-tag>
          </template>
          <template v-if="column.key === 'action'">
            <a-space>
              <a-button type="link" size="small" @click="handleTest(record)">测试连接</a-button>
              <a-button type="link" size="small" @click="handleSync(record)">手动同步</a-button>
              <a-button type="link" size="small" @click="handleEdit(record)">编辑</a-button>
              <a-popconfirm
                :title="record.status === 'active' ? '确定停用该数据源?' : '确定启用该数据源?'"
                @confirm="handleToggleStatus(record)"
              >
                <a-button type="link" size="small">{{ record.status === 'active' ? '停用' : '启用' }}</a-button>
              </a-popconfirm>
              <a-popconfirm title="确定删除该数据源? 此操作不可恢复" @confirm="handleDelete(record)">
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
      :title="isEditing ? '编辑数据源' : '新增数据源'"
      :confirm-loading="modalLoading"
      @ok="handleModalOk"
      @cancel="handleModalCancel"
    >
      <a-form :model="formState" :rules="formRules" layout="vertical" ref="formRef">
        <a-form-item label="数据源编码" name="sourceCode">
          <a-input v-model:value="formState.sourceCode" placeholder="请输入数据源编码" :disabled="isEditing" />
        </a-form-item>
        <a-form-item label="数据源名称" name="sourceName">
          <a-input v-model:value="formState.sourceName" placeholder="请输入数据源名称" />
        </a-form-item>
        <a-form-item label="数据源类型" name="sourceType">
          <a-select v-model:value="formState.sourceType" placeholder="搜索" :disabled="isEditing">
            <a-select-option value="PostgreSQL">PostgreSQL</a-select-option>
            <a-select-option value="MySQL">MySQL</a-select-option>
            <a-select-option value="Excel">Excel</a-select-option>
            <a-select-option value="CSV">CSV</a-select-option>
            <a-select-option value="API">API</a-select-option>
          </a-select>
        </a-form-item>
        <a-form-item v-if="!isFileFormSourceType(formState.sourceType) && formState.sourceType !== 'API'" label="连接方式" name="connectionMode">
          <a-select v-model:value="formState.connectionMode" placeholder="搜索">
            <a-select-option value="JDBC">JDBC</a-select-option>
            <a-select-option value="ODBC">ODBC</a-select-option>
            <a-select-option value="RESTful">RESTful</a-select-option>
          </a-select>
        </a-form-item>
        <a-form-item v-if="!isFileFormSourceType(formState.sourceType)" label="同步模式" name="syncMode">
          <a-select v-model:value="formState.syncMode" placeholder="搜索">
            <a-select-option value="实时">实时</a-select-option>
            <a-select-option value="定时同步">定时同步</a-select-option>
            <a-select-option value="手动同步">手动同步</a-select-option>
          </a-select>
        </a-form-item>
        <!-- 数据库连接参数（PostgreSQL/MySQL时显示） -->
        <template v-if="(formState.sourceType === 'PostgreSQL' || formState.sourceType === 'MySQL')">
          <a-divider style="font-size:12px;color:#999;">连接参数</a-divider>
          <a-form-item label="主机地址" name="host">
            <a-input v-model:value="formState.host" placeholder="如 localhost 或 192.168.1.100" />
          </a-form-item>
          <a-form-item label="端口" name="port">
            <a-input-number v-model:value="formState.port" :min="1" :max="65535" placeholder="5432" style="width:100%" />
          </a-form-item>
          <a-form-item label="数据库名" name="database">
            <a-input v-model:value="formState.database" placeholder="如 sanqingqi_bi" />
          </a-form-item>
          <a-form-item label="用户名" name="username">
            <a-input v-model:value="formState.username" placeholder="如 postgres" />
          </a-form-item>
        <a-form-item label="密码" name="password">
            <a-input-password v-model:value="formState.password" placeholder="请输入数据库密码" />
          </a-form-item>
        </template>
      
        <!-- Excel文件上传 -->
        <template v-if="isFileFormSourceType(formState.sourceType)">
          <a-divider style="font-size:12px;color:#999;">文件上传</a-divider>
          <a-form-item label="上传文件">
            <a-upload
              :before-upload="handleBeforeUpload"
              :max-count="1"
              accept=".xlsx,.xls,.csv"
            >
              <a-button>
                <upload-outlined />
                选择文件
              </a-button>
            </a-upload>
          </a-form-item>
          <a-form-item v-if="uploadedFileName" label="已选文件">
            <a-tag color="blue">{{ uploadedFileName }}</a-tag>
          </a-form-item>
          <a-form-item v-else-if="isEditing && currentFileName" label="当前文件">
            <a-tag>{{ currentFileName }}</a-tag>
          </a-form-item>
        </template>
      </a-form>
    </a-modal>
  
    <!-- Table Selection Sync Modal -->
    <a-modal
      v-model:open="syncModalVisible"
      title="手动同步"
      @ok="confirmSync"
      :confirm-loading="syncSubmitting"
      :ok-text="syncSubmitting ? '同步中...' : '开始同步'"
      cancel-text="关闭"
      width="500px"
    >
      <a-spin :spinning="syncConnecting" tip="正在检查数据源...">
        <a-checkbox-group v-model:value="selectedTables" style="width: 100%">
          <div v-for="tbl in syncTables" :key="tbl" style="margin-bottom: 8px;">
            <a-checkbox :value="tbl">{{ tbl }}</a-checkbox>
          </div>
        </a-checkbox-group>
        <div style="margin-top: 12px; color: #999; font-size: 12px;">
          已选择 {{ selectedTables.length }} / {{ syncTables.length }} 个表或工作表
        </div>
        <a-progress
          v-if="syncSubmitting"
          :percent="syncProgress"
          :status="syncProgress === 100 ? 'success' : 'active'"
          style="margin-top: 12px;"
        />
        <div v-if="syncSubmitting || syncProgressMessage" class="sync-status">
          {{ syncProgressMessage || '等待同步任务返回进度...' }}
        </div>
      </a-spin>
    </a-modal>

  </div>
</template>

<script setup lang="ts">
import { computed, ref, reactive, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import type { UploadProps } from 'ant-design-vue';
import { PlusOutlined } from '@ant-design/icons-vue';
import { message } from 'ant-design-vue';
import { UploadOutlined } from '@ant-design/icons-vue';
import type { DataSource, DataSourceForm } from '@/types/data-center';
import { listDataSources, createDataSource, updateDataSource, toggleDataSourceStatus, testDataSourceConnection, syncDataSource, getSyncTask, deleteDataSource, uploadDataSourceFile, replaceDataSourceFile } from '@/services/dataCenter';
import PageHeader from '../components/PageHeader.vue';
import { formatLocalDateTime } from '@/utils/fieldFormat';
import PageStatePanel from '@shared/components/PageStatePanel.vue';
import { resolvePageState } from '@shared/pageState';

const router = useRouter();
const loading = ref(true);
const searchKeyword = ref('');
const appliedSearchKeyword = ref('');

const dataSourceList = ref<DataSource[]>([]);
const listError = ref<unknown>();
const pageState = computed(() => {
  const hasActiveQuery = appliedSearchKeyword.value.length > 0;
  return resolvePageState({
    pending: loading.value,
    authorized: Boolean(localStorage.getItem('accessToken')),
    error: listError.value,
    itemCount: pagination.total,
    hasActiveQuery,
    emptyTitle: hasActiveQuery ? '未找到匹配的数据源' : '暂无数据源',
    emptyDescription: hasActiveQuery ? '请调整搜索关键词后重试' : '新增数据源后即可连接数据库或导入文件',
    emptyActionLabel: hasActiveQuery ? '清除搜索' : '新增数据源',
  });
});
const pagination = reactive({
  current: 1,
  pageSize: 20,
  total: 0,
  showSizeChanger: true,
  showTotal: (total: number) => `共 ${total} 条`,
});
let latestRequestId = 0;

const columns = [
  { title: '编码', dataIndex: 'sourceCode', key: 'sourceCode' },
  { title: '名称', dataIndex: 'sourceName', key: 'sourceName' },
  { title: '类型', dataIndex: 'sourceType', key: 'sourceType' },
  { title: '连接方式', dataIndex: 'connectionMode', key: 'connectionMode' },
  { title: '同步模式', dataIndex: 'syncMode', key: 'syncMode' },
  { title: '状态', dataIndex: 'status', key: 'status' },
  { title: '最后同步', dataIndex: 'lastSyncAt', key: 'lastSyncAt' },
  { title: '操作', key: 'action' },
];

const modalVisible = ref(false);
const modalLoading = ref(false);
const isEditing = ref(false);
const editingId = ref<string | null>(null);
const formRef = ref();

interface FormState {
  sourceCode: string;
  sourceName: string;
  sourceType: string;
  connectionMode: string;
  syncMode: string;
  host: string;
  port: number;
  database: string;
  username: string;
  password: string;
}

const formState = reactive<FormState>({
  sourceCode: '',
  sourceName: '',
  sourceType: undefined as unknown as string,
  connectionMode: undefined as unknown as string,
  syncMode: undefined as unknown as string,
  host: 'localhost',
  port: 5432,
  database: '',
  username: 'postgres',
  password: '',
});

const formRules: Record<string, any> = {
  sourceCode: [{ required: true, message: '请输入编码', trigger: 'blur' }],
  sourceName: [{ required: true, message: '请输入名称', trigger: 'blur' }],
  sourceType: [{ required: true, message: '请选择类型', trigger: 'change' }],
};

function normalizeDisplayMode(value: unknown): string {
  const text = String(value ?? '').trim();
  return !text || ['undefined', 'null'].includes(text.toLowerCase()) ? '' : text;
}

function normalizeEditableSourceType(value: unknown): string {
  const normalized = String(value ?? '').trim().toLowerCase();
  if (['postgresql', 'postgres', 'pg'].includes(normalized)) return 'PostgreSQL';
  if (normalized === 'mysql') return 'MySQL';
  if (['excel', 'xlsx', 'xls'].includes(normalized)) return 'Excel';
  if (normalized === 'csv') return 'CSV';
  if (normalized === 'api') return 'API';
  return String(value ?? '').trim();
}

function isFileFormSourceType(value: unknown): boolean {
  return ['excel', 'csv'].includes(String(value ?? '').trim().toLowerCase());
}

function isFileSource(record: DataSource): boolean {
  return ['excel', 'csv'].includes(String(record.sourceType || '').trim().toLowerCase());
}

function displayConnectionMode(record: DataSource): string {
  return normalizeDisplayMode(record.connectionMode) || (isFileSource(record) ? '文件' : '-');
}

function displaySyncMode(record: DataSource): string {
  return normalizeDisplayMode(record.syncMode) || (isFileSource(record) ? '手动' : '-');
}

async function fetchData() {
  const requestId = ++latestRequestId;
  loading.value = true;
  listError.value = undefined;
  try {
    const result = await listDataSources(appliedSearchKeyword.value || undefined, pagination.current, pagination.pageSize);
    if (requestId !== latestRequestId) return;
    dataSourceList.value = result.list;
    pagination.total = result.total;
  } catch (error: any) {
    if (requestId !== latestRequestId) return;
    listError.value = error;
    message.error(error?.message || '加载数据源列表失败');
  } finally {
    if (requestId === latestRequestId) loading.value = false;
  }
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

function showAddModal() {
  isEditing.value = false;
  editingId.value = null;
  formState.sourceCode = '';
  formState.sourceName = '';
  formState.sourceType = undefined as unknown as string;
  formState.connectionMode = undefined as unknown as string;
  formState.syncMode = undefined as unknown as string;
  formState.host = 'localhost';
  formState.port = 5432;
  formState.database = '';
  formState.username = 'postgres';
  formState.password = '';
  uploadedFile.value = null;
  uploadedFileName.value = '';
  currentFileName.value = '';
  modalVisible.value = true;
}

function handleEdit(record: DataSource) {
  isEditing.value = true;
  editingId.value = record.id;
  formState.sourceCode = record.sourceCode;
  formState.sourceName = record.sourceName;
  formState.sourceType = normalizeEditableSourceType(record.sourceType);
  formState.connectionMode = record.connectionMode;
  formState.syncMode = record.syncMode;
  const cfg = record.configJson || {};
  formState.host = (cfg.host as string) || 'localhost';
  formState.port = Number(cfg.port) || 5432;
  formState.database = (cfg.database as string) || '';
  formState.username = (cfg.username as string) || 'postgres';
  formState.password = (cfg.password as string) || '';
  uploadedFile.value = null;
  uploadedFileName.value = '';
  currentFileName.value = (cfg.fileName as string) || '';
  modalVisible.value = true;
}

async function handleModalOk() {
  try {
    await formRef.value?.validate();
    // Excel 类型必须上传文件
    if (isFileFormSourceType(formState.sourceType) && !isEditing.value && !uploadedFile.value) {
      message.error('请选择要上传的 Excel 文件');
      return;
    }
    modalLoading.value = true;
    // Excel 类型：使用 FormData 上传文件
    if (isFileFormSourceType(formState.sourceType) && uploadedFile.value) {
      const fd = new FormData();
      fd.append('file', uploadedFile.value);
      fd.append('sourceCode', formState.sourceCode);
      fd.append('sourceName', formState.sourceName);
      fd.append('sourceType', formState.sourceType);
      fd.append('connectionMode', formState.connectionMode || 'file');
      fd.append('syncMode', formState.syncMode || 'manual');
      if (isEditing.value && editingId.value) {
        await replaceDataSourceFile(editingId.value, fd);
      } else {
        await uploadDataSourceFile(fd);
      }
      uploadedFile.value = null;
    } else if (isFileFormSourceType(formState.sourceType) && isEditing.value && editingId.value) {
      await updateDataSource(editingId.value, {
        sourceName: formState.sourceName,
        sourceType: formState.sourceType,
        connectionMode: formState.connectionMode || 'file',
        syncMode: formState.syncMode || 'manual',
      });
    } else {
      const form: Omit<DataSourceForm, 'sourceCode'> = {
        sourceName: formState.sourceName,
        sourceType: formState.sourceType,
        connectionMode: formState.connectionMode,
        syncMode: formState.syncMode,
        config: (formState.sourceType === 'PostgreSQL' || formState.sourceType === 'MySQL')
          ? { host: formState.host, port: formState.port, database: formState.database, username: formState.username, password: formState.password }
          : {},
      };
      if (isEditing.value && editingId.value) {
        await updateDataSource(editingId.value, form);
      } else {
        await createDataSource({ ...form, sourceCode: formState.sourceCode });
      }
    }
    message.success(isEditing.value ? '更新成功' : '创建成功');
    modalVisible.value = false;
    fetchData();
  } catch (error: any) {
    if (error && (error as Record<string, unknown>).errorFields) return;
    message.error(error?.message || '保存数据源失败');
  } finally {
    modalLoading.value = false;
  }
}

function handleModalCancel() {
  uploadedFile.value = null;
  uploadedFileName.value = '';
  currentFileName.value = '';
  modalVisible.value = false;
}

async function handleTest(record: DataSource) {
  try {
    message.loading({ content: '正在测试连接...', key: 'test' });
    const result = await testDataSourceConnection(record.id);
    if (result.success) {
      const tableInfo = result.tableCount !== undefined
        ? `，识别到 ${result.tableCount} 个表/工作表${result.database ? `（${result.database}）` : ''}`
        : '';
      message.success({ content: `${result.message || '连接成功'}${tableInfo}`, key: 'test', duration: 5 });
    } else {
      message.error({ content: result.message || '连接失败', key: 'test', duration: 5 });
    }
  } catch (error: unknown) {
    const err = error as { response?: { data?: { message?: string } }; message?: string };
    message.error({ content: err?.response?.data?.message || err?.message || '连接失败', key: 'test' });
  }
}

function retryPage() {
  void fetchData();
}

function handleLogin() {
  void router.push('/login');
}

function handleEmptyAction() {
  if (appliedSearchKeyword.value) {
    searchKeyword.value = '';
    appliedSearchKeyword.value = '';
    pagination.current = 1;
    void fetchData();
    return;
  }
  showAddModal();
}

async function handleDelete(record: DataSource) {
  try {
    await deleteDataSource(record.id);
    message.success('操作成功');
    fetchData();
  } catch (error: any) {
    message.error(error?.message || '删除数据源失败');
  }
}

const syncModalVisible = ref(false);
const syncTables = ref<string[]>([]);
const selectedTables = ref<string[]>([]);
const syncConnecting = ref(false);
const syncSubmitting = ref(false);
const syncProgress = ref(0);
const syncProgressMessage = ref('');
const syncingSourceId = ref('');

async function handleSync(record: DataSource) {
  syncConnecting.value = true;
  syncProgress.value = 0;
  syncProgressMessage.value = '';
  selectedTables.value = [];
  syncTables.value = [];
  try {
    const result = await testDataSourceConnection(record.id);
    if (result.success && result.tables && result.tables.length > 0) {
      syncTables.value = result.tables;
      selectedTables.value = [...result.tables];
      syncingSourceId.value = record.id;
      syncModalVisible.value = true;
    } else {
      message.error(result.message || '没有可同步的表或工作表');
    }
  } catch (error: any) {
    message.error(error?.response?.data?.message || error?.message || '连接失败');
  } finally {
    syncConnecting.value = false;
  }
}

async function confirmSync() {
  if (selectedTables.value.length === 0) {
    message.warning('请至少选择一个表或工作表');
    return;
  }
  syncSubmitting.value = true;
  syncProgress.value = 0;
  syncProgressMessage.value = '正在创建同步任务...';
  try {
    const result = await syncDataSource(syncingSourceId.value, selectedTables.value);
    const finalTask = await pollSyncTask(result.id);
    if (finalTask.status === 'success') {
      syncProgress.value = 100;
      syncProgressMessage.value = String(finalTask.progressMessage || '同步完成');
      message.success('同步完成：' + selectedTables.value.length + ' 个表/工作表');
    } else if (finalTask.status === 'partial') {
      syncProgress.value = 100;
      syncProgressMessage.value = String(finalTask.errorMessage || finalTask.progressMessage || '同步部分成功');
      message.warning(syncProgressMessage.value || '同步部分成功，请查看失败表详情');
    } else {
      syncProgress.value = 0;
      syncProgressMessage.value = String(finalTask.errorMessage || finalTask.progressMessage || '同步失败');
      message.error(syncProgressMessage.value);
      return;
    }
    setTimeout(() => {
      syncModalVisible.value = false;
      fetchData();
    }, 800);
  } catch (error: any) {
    syncProgress.value = 0;
    syncProgressMessage.value = '';
    message.error(error?.response?.data?.message || error?.message || '同步失败');
  } finally {
    syncSubmitting.value = false;
  }
}

async function pollSyncTask(taskId: string) {
  let lastMessage = '';
  for (let attempt = 0; attempt < 300; attempt += 1) {
    const task = await getSyncTask(taskId);
    const status = String(task.status || '');
    lastMessage = String(task.progressMessage || lastMessage || '同步任务运行中...');
    syncProgressMessage.value = lastMessage;
    if (status === 'success' || status === 'partial' || status === 'failed') return task;
    syncProgress.value = Math.min(95, Math.max(5, Math.round(((attempt + 1) / 300) * 95)));
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error('同步任务超时，请稍后在数据源列表查看最后同步时间');
}

async function handleToggleStatus(record: DataSource) {
  try {
    await toggleDataSourceStatus(record.id);
    message.success(record.status === 'active' ? '已停用' : '已启用');
    fetchData();
  } catch (error: any) {
    message.error(error?.message || '切换状态失败');
  }
}


const uploadedFileName = ref('');
const uploadedFile = ref<File | null>(null);
const currentFileName = ref('');

function handleBeforeUpload(file: any) {
  uploadedFileName.value = file.name;
  uploadedFile.value = file;
  return false; // 阻止默认上传行为，由手动提交时一并上传
}

onMounted(() => {
  fetchData();
});
</script>

<style scoped>
.toolbar {
  display: flex;
  justify-content: space-between;
  margin-bottom: 16px;
}

.sync-status {
  margin-top: 8px;
  color: var(--product-text-secondary);
  font-size: 12px;
  line-height: 1.6;
  word-break: break-all;
}
</style>
