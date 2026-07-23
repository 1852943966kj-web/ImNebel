<template>
  <div class="audit-overview-view">
    <PageHeader title="审计日志" description="统一查看操作、权限、发布和数据同步审计" />

    <a-card :bordered="false">
      <div class="tab-toolbar product-filter-bar">
        <a-space>
          <a-range-picker v-model:value="opFilters.dateRange" />
          <a-input v-model:value="opFilters.requestId" placeholder="请求 ID" allow-clear style="width: 220px" />
          <a-button type="primary" @click="retryPage">查询</a-button>
        </a-space>
      </div>
      <a-tabs v-model:activeKey="activeTab" @change="retryPage">
        <a-tab-pane key="operations" tab="操作日志">
          <PageStatePanel
            :state="operationPageState"
            @action="handleOperationEmptyAction"
            @retry="retryPage"
            @login="handleLogin"
          >
            <a-table
              class="product-table"
              :data-source="operationLogs"
              :columns="auditColumns"
              :pagination="opPagination"
              row-key="id"
              size="small"
            >
              <template #bodyCell="{ column, record }">
                <template v-if="column.key === 'resultStatus'">
                  <a-tag :color="resultStatusColor(record.resultStatus)">
                    {{ resultStatusLabel(record.resultStatus) }}
                  </a-tag>
                </template>
              </template>
            </a-table>
          </PageStatePanel>
        </a-tab-pane>

        <a-tab-pane key="permission" tab="权限变更日志">
          <PageStatePanel
            :state="permissionPageState"
            @action="retryPage"
            @retry="retryPage"
            @login="handleLogin"
          >
            <a-table
              class="product-table"
              :data-source="permissionLogs"
              :columns="auditColumns"
              :pagination="false"
              row-key="id"
              size="small"
            />
          </PageStatePanel>
        </a-tab-pane>

        <a-tab-pane key="publish" tab="发布日志">
          <PageStatePanel
            :state="publishPageState"
            @action="retryPage"
            @retry="retryPage"
            @login="handleLogin"
          >
            <a-table
              class="product-table"
              :data-source="publishLogs"
              :columns="auditColumns"
              :pagination="false"
              row-key="id"
              size="small"
            />
          </PageStatePanel>
        </a-tab-pane>

        <a-tab-pane key="sync" tab="数据同步日志">
          <PageStatePanel
            :state="syncPageState"
            @action="retryPage"
            @retry="retryPage"
            @login="handleLogin"
          >
            <a-table
              class="product-table"
              :data-source="syncLogs"
              :columns="auditColumns"
              :pagination="false"
              row-key="id"
              size="small"
            />
          </PageStatePanel>
        </a-tab-pane>
      </a-tabs>
    </a-card>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, reactive, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { message } from 'ant-design-vue';
import type { Dayjs } from 'dayjs';
import dayjs from 'dayjs';
import {
  listOperationLogs,
  listPermissionChangeLogs,
  listPublishLogs,
  listDataSyncLogs,
  type AuditLogItem,
} from '@/services/audit';
import PageHeader from '../components/PageHeader.vue';
import PageStatePanel from '@shared/components/PageStatePanel.vue';
import { resolvePageState } from '@shared/pageState';

type AuditTab = 'operations' | 'permission' | 'publish' | 'sync';

const router = useRouter();
const route = useRoute();
const activeTab = ref<AuditTab>('operations');

const operationLogs = ref<AuditLogItem[]>([]);
const permissionLogs = ref<AuditLogItem[]>([]);
const publishLogs = ref<AuditLogItem[]>([]);
const syncLogs = ref<AuditLogItem[]>([]);

const opLoading = ref(false);
const permLoading = ref(false);
const pubLoading = ref(false);
const syncLoading = ref(false);
const opError = ref<unknown>();
const permError = ref<unknown>();
const pubError = ref<unknown>();
const syncError = ref<unknown>();
let latestOperationRequestId = 0;
let latestPermissionRequestId = 0;
let latestPublishRequestId = 0;
let latestSyncRequestId = 0;

const opFilters = reactive({
  dateRange: null as [Dayjs, Dayjs] | null,
  requestId: '',
});
const opPagination = reactive({
  current: 1,
  pageSize: 10,
  total: 0,
  showTotal: (total: number) => `共 ${total} 条`,
});

const auditColumns = [
  { title: '时间', dataIndex: 'createdAt', key: 'createdAt' },
  { title: '操作者', dataIndex: 'operatorName', key: 'operatorName' },
  { title: '模块', dataIndex: 'moduleName', key: 'moduleName' },
  { title: '动作', dataIndex: 'actionName', key: 'actionName' },
  { title: '目标', dataIndex: 'targetName', key: 'targetName' },
  { title: '结果', dataIndex: 'resultStatus', key: 'resultStatus' },
  { title: '来源 IP', dataIndex: 'sourceIp', key: 'sourceIp' },
  { title: '请求 ID', dataIndex: 'requestId', key: 'requestId' },
];

function pageStateFor(input: {
  pending: boolean;
  error: unknown;
  itemCount: number;
  emptyTitle: string;
  emptyDescription: string;
  emptyActionLabel: string;
  hasActiveQuery?: boolean;
}) {
  return resolvePageState({
    pending: input.pending,
    authorized: Boolean(localStorage.getItem('accessToken')),
    error: input.error,
    itemCount: input.itemCount,
    hasActiveQuery: input.hasActiveQuery,
    emptyTitle: input.emptyTitle,
    emptyDescription: input.emptyDescription,
    emptyActionLabel: input.emptyActionLabel,
  });
}

const operationPageState = computed(() => pageStateFor({
  pending: opLoading.value,
  error: opError.value,
  itemCount: operationLogs.value.length,
  hasActiveQuery: Boolean(opFilters.dateRange || opFilters.requestId),
  emptyTitle: opFilters.dateRange || opFilters.requestId ? '筛选条件内暂无操作日志' : '暂无操作日志',
  emptyDescription: opFilters.dateRange || opFilters.requestId ? '清除筛选条件后查看全部日志' : '新的管理操作发生后将显示在这里',
  emptyActionLabel: opFilters.dateRange || opFilters.requestId ? '清除筛选' : '刷新日志',
}));
const permissionPageState = computed(() => pageStateFor({
  pending: permLoading.value,
  error: permError.value,
  itemCount: permissionLogs.value.length,
  emptyTitle: '暂无权限变更日志',
  emptyDescription: '权限规则发生变更后将显示在这里',
  emptyActionLabel: '刷新日志',
}));
const publishPageState = computed(() => pageStateFor({
  pending: pubLoading.value,
  error: pubError.value,
  itemCount: publishLogs.value.length,
  emptyTitle: '暂无发布日志',
  emptyDescription: '看板发布或下线后将显示在这里',
  emptyActionLabel: '刷新日志',
}));
const syncPageState = computed(() => pageStateFor({
  pending: syncLoading.value,
  error: syncError.value,
  itemCount: syncLogs.value.length,
  emptyTitle: '暂无数据同步日志',
  emptyDescription: '数据源执行同步后将显示在这里',
  emptyActionLabel: '刷新日志',
}));

function sharedAuditFilters() {
  return {
    startTime: opFilters.dateRange?.[0] ? dayjs(opFilters.dateRange[0]).toISOString() : undefined,
    endTime: opFilters.dateRange?.[1] ? dayjs(opFilters.dateRange[1]).toISOString() : undefined,
    requestId: opFilters.requestId.trim() || undefined,
  };
}

async function fetchOperationLogs() {
  const requestId = ++latestOperationRequestId;
  opLoading.value = true;
  opError.value = undefined;
  try {
    const result = await listOperationLogs({
      ...sharedAuditFilters(),
      requestId: opFilters.requestId.trim() || undefined,
      pageNo: opPagination.current,
      pageSize: opPagination.pageSize,
    });
    if (requestId !== latestOperationRequestId) return;
    operationLogs.value = result.list;
    opPagination.total = result.total;
  } catch (error) {
    if (requestId !== latestOperationRequestId) return;
    opError.value = error;
    message.error(error instanceof Error ? error.message : '加载操作日志失败');
  } finally {
    if (requestId === latestOperationRequestId) opLoading.value = false;
  }
}

async function fetchPermissionLogs() {
  const requestId = ++latestPermissionRequestId;
  permLoading.value = true;
  permError.value = undefined;
  try {
    const result = await listPermissionChangeLogs({ ...sharedAuditFilters(), pageNo: 1, pageSize: 20 });
    if (requestId !== latestPermissionRequestId) return;
    permissionLogs.value = result.list;
  } catch (error) {
    if (requestId !== latestPermissionRequestId) return;
    permError.value = error;
    message.error(error instanceof Error ? error.message : '加载权限变更日志失败');
  } finally {
    if (requestId === latestPermissionRequestId) permLoading.value = false;
  }
}

async function fetchPublishLogs() {
  const requestId = ++latestPublishRequestId;
  pubLoading.value = true;
  pubError.value = undefined;
  try {
    const result = await listPublishLogs({ ...sharedAuditFilters(), pageNo: 1, pageSize: 20 });
    if (requestId !== latestPublishRequestId) return;
    publishLogs.value = result.list;
  } catch (error) {
    if (requestId !== latestPublishRequestId) return;
    pubError.value = error;
    message.error(error instanceof Error ? error.message : '加载发布日志失败');
  } finally {
    if (requestId === latestPublishRequestId) pubLoading.value = false;
  }
}

async function fetchSyncLogs() {
  const requestId = ++latestSyncRequestId;
  syncLoading.value = true;
  syncError.value = undefined;
  try {
    const result = await listDataSyncLogs({ ...sharedAuditFilters(), pageNo: 1, pageSize: 20 });
    if (requestId !== latestSyncRequestId) return;
    syncLogs.value = result.list;
  } catch (error) {
    if (requestId !== latestSyncRequestId) return;
    syncError.value = error;
    message.error(error instanceof Error ? error.message : '加载数据同步日志失败');
  } finally {
    if (requestId === latestSyncRequestId) syncLoading.value = false;
  }
}

function retryPage() {
  if (activeTab.value === 'permission') {
    void fetchPermissionLogs();
  } else if (activeTab.value === 'publish') {
    void fetchPublishLogs();
  } else if (activeTab.value === 'sync') {
    void fetchSyncLogs();
  } else {
    void fetchOperationLogs();
  }
}

function handleOperationEmptyAction() {
  if (opFilters.dateRange || opFilters.requestId) {
    opFilters.dateRange = null;
    opFilters.requestId = '';
    opPagination.current = 1;
  }
  void fetchOperationLogs();
}

function resultStatusColor(status: string) {
  if (status === 'success' || status === 'SUCCESS') return 'green';
  if (status === 'pending' || status === 'PENDING') return 'blue';
  return 'red';
}

function resultStatusLabel(status: string) {
  if (status === 'success' || status === 'SUCCESS') return '成功';
  if (status === 'pending' || status === 'PENDING') return '处理中';
  return '失败';
}

function handleLogin() {
  void router.push('/login');
}

function normalizeTab(value: unknown): AuditTab {
  return value === 'permission' || value === 'publish' || value === 'sync' ? value : 'operations';
}

watch(
  () => route.query.tab,
  (tab) => {
    activeTab.value = normalizeTab(tab);
    retryPage();
  },
  { immediate: true },
);

onMounted(() => {
  void fetchOperationLogs();
  void fetchPermissionLogs();
  void fetchPublishLogs();
  void fetchSyncLogs();
});
</script>

<style scoped>
.tab-toolbar {
  margin-bottom: 16px;
}

.audit-overview-view {
  color: var(--product-text-primary);
}
</style>
