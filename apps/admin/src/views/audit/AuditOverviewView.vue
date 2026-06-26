<template>
  <div class="audit-overview-view">
    <PageHeader title="审计总览" description="统一查看各类审计日志" />

    <a-card :bordered="false">
      <a-tabs v-model:activeKey="activeTab">
        <a-tab-pane key="operations" tab="操作日志">
          <div class="tab-toolbar">
            <a-space>
              <a-range-picker v-model:value="opFilters.dateRange" />
              <a-button type="primary" @click="fetchOperationLogs">查询</a-button>
            </a-space>
          </div>
          <a-table
            :data-source="operationLogs"
            :columns="opColumns"
            :loading="opLoading"
            :pagination="opPagination"
            row-key="id"
            size="small"
          >
            <template #bodyCell="{ column, record }">
              <template v-if="column.key === 'status'">
                <a-tag :color="record.status === 'SUCCESS' ? 'green' : 'red'">
                  {{ record.status === 'SUCCESS' ? '成功' : '失败' }}
                </a-tag>
              </template>
            </template>
            <template #emptyText>
              <a-empty description="暂无数据" />
            </template>
          </a-table>
        </a-tab-pane>

        <a-tab-pane key="permission" tab="权限变更日志">
          <a-table
            :data-source="permissionLogs"
            :columns="permColumns"
            :loading="permLoading"
            :pagination="false"
            row-key="id"
            size="small"
          >
            <template #emptyText>
              <a-empty description="暂无数据" />
            </template>
          </a-table>
        </a-tab-pane>

        <a-tab-pane key="publish" tab="发布日志">
          <a-table
            :data-source="publishLogs"
            :columns="pubColumns"
            :loading="pubLoading"
            :pagination="false"
            row-key="id"
            size="small"
          >
            <template #bodyCell="{ column, record }">
              <template v-if="column.key === 'action'">
                <a-tag :color="record.action === 'PUBLISH' ? 'green' : 'red'">
                  {{ record.action === 'PUBLISH' ? '发布' : '下线' }}
                </a-tag>
              </template>
            </template>
            <template #emptyText>
              <a-empty description="暂无数据" />
            </template>
          </a-table>
        </a-tab-pane>

        <a-tab-pane key="sync" tab="数据同步日志">
          <a-table
            :data-source="syncLogs"
            :columns="syncColumns"
            :loading="syncLoading"
            :pagination="false"
            row-key="id"
            size="small"
          >
            <template #bodyCell="{ column, record }">
              <template v-if="column.key === 'status'">
                <a-tag :color="record.status === 'SUCCESS' ? 'green' : record.status === 'PENDING' ? 'blue' : 'red'">
                  {{ record.status === 'SUCCESS' ? '成功' : record.status === 'PENDING' ? '处理中' : '失败' }}
                </a-tag>
              </template>
            </template>
            <template #emptyText>
              <a-empty description="暂无数据" />
            </template>
          </a-table>
        </a-tab-pane>
      </a-tabs>
    </a-card>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, onMounted } from 'vue';
import { message } from 'ant-design-vue';
import type { Dayjs } from 'dayjs';
import dayjs from 'dayjs';
import { listOperationLogs } from '@/services/audit';
import { get } from '@/utils/request';
import PageHeader from '../components/PageHeader.vue';

const activeTab = ref('operations');

// Operation logs
const operationLogs = ref<any[]>([]);
const opLoading = ref(false);
const opFilters = reactive({
  dateRange: null as [Dayjs, Dayjs] | null,
});
const opPagination = reactive({
  current: 1,
  pageSize: 10,
  total: 0,
  showTotal: (total: number) => `共 ${total} 条`,
});
const opColumns = [
  { title: '时间', dataIndex: 'time', key: 'time' },
  { title: '用户', dataIndex: 'user', key: 'user' },
  { title: '模块', dataIndex: 'module', key: 'module' },
  { title: '操作类型', dataIndex: 'actionType', key: 'actionType' },
  { title: '目标', dataIndex: 'target', key: 'target' },
  { title: '状态', dataIndex: 'status', key: 'status' },
];

// Permission change logs
const permissionLogs = ref<any[]>([]);
const permLoading = ref(false);
const permColumns = [
  { title: '变更时间', dataIndex: 'changeTime', key: 'changeTime' },
  { title: '操作人', dataIndex: 'operator', key: 'operator' },
  { title: '变更类型', dataIndex: 'changeType', key: 'changeType' },
  { title: '目标', dataIndex: 'target', key: 'target' },
  { title: '详情', dataIndex: 'detail', key: 'detail' },
];

// Publish logs
const publishLogs = ref<any[]>([]);
const pubLoading = ref(false);
const pubColumns = [
  { title: '发布时间', dataIndex: 'publishTime', key: 'publishTime' },
  { title: '操作人', dataIndex: 'operator', key: 'operator' },
  { title: '看板名称', dataIndex: 'dashboardName', key: 'dashboardName' },
  { title: '操作', dataIndex: 'action', key: 'action' },
];

// Sync logs
const syncLogs = ref<any[]>([]);
const syncLoading = ref(false);
const syncColumns = [
  { title: '同步时间', dataIndex: 'syncTime', key: 'syncTime' },
  { title: '数据源', dataIndex: 'dataSource', key: 'dataSource' },
  { title: '状态', dataIndex: 'status', key: 'status' },
  { title: '记录数', dataIndex: 'recordCount', key: 'recordCount' },
];

async function fetchOperationLogs() {
  opLoading.value = true;
  try {
    const startDate = opFilters.dateRange?.[0] ? dayjs(opFilters.dateRange[0]).format('YYYY-MM-DD') : undefined;
    const endDate = opFilters.dateRange?.[1] ? dayjs(opFilters.dateRange[1]).format('YYYY-MM-DD') : undefined;
    const result = await listOperationLogs({
      startDate,
      endDate,
      pageNo: opPagination.current,
      pageSize: opPagination.pageSize,
    });
    operationLogs.value = result.list.map((log: any) => ({
      id: String(log.id),
      time: log.createdAt || "",
      user: log.operatorName || "",
      module: log.targetType || "",
      actionType: log.operationType || "",
      target: log.targetId || "",
      status: "",
    }));
    opPagination.total = result.total;
  } catch (error) {
    message.error('操作失败');
  } finally {
    opLoading.value = false;
  }
}

async function fetchPermissionLogs() {
  permLoading.value = true;
  try {
    permissionLogs.value = await get<any[]>('/api/admin/logs/permission-changes');
  } catch (error) {
    message.error('操作失败');
  } finally {
    permLoading.value = false;
  }
}

async function fetchPublishLogs() {
  pubLoading.value = true;
  try {
    publishLogs.value = await get<any[]>('/api/admin/logs/publishes');
  } catch (error) {
    message.error('操作失败');
  } finally {
    pubLoading.value = false;
  }
}

async function fetchSyncLogs() {
  syncLoading.value = true;
  try {
    syncLogs.value = await get<any[]>('/api/admin/logs/data-syncs');
  } catch (error) {
    message.error('操作失败');
  } finally {
    syncLoading.value = false;
  }
}

onMounted(() => {
  fetchOperationLogs();
  fetchPermissionLogs();
  fetchPublishLogs();
  fetchSyncLogs();
});
</script>

<style scoped>
.tab-toolbar {
  margin-bottom: 16px;
}
</style>
