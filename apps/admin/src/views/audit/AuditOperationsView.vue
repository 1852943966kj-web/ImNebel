<template>
  <div class="operation-log-view">
    <PageHeader title="操作日志" description="查看系统操作记录" />

    <a-card :bordered="false">
      <div class="filter-bar">
        <a-form layout="inline">
          <a-form-item label="操作时间">
            <a-range-picker v-model:value="filters.dateRange" />
          </a-form-item>
          <a-form-item label="用户">
            <a-select v-model:value="filters.userId" placeholder="选择用户" style="width: 150px" allow-clear>
              <a-select-option v-for="u in userOptions" :key="u.id" :value="u.id">{{ u.username }}</a-select-option>
            </a-select>
          </a-form-item>
          <a-form-item label="模块">
            <a-select v-model:value="filters.module" placeholder="选择模块" style="width: 150px" allow-clear>
              <a-select-option value="数据中心">数据中心</a-select-option>
              <a-select-option value="看板中心">看板中心</a-select-option>
              <a-select-option value="发布中心">发布中心</a-select-option>
              <a-select-option value="组织管理">组织管理</a-select-option>
              <a-select-option value="权限管理">权限管理</a-select-option>
            </a-select>
          </a-form-item>
          <a-form-item label="操作类型">
            <a-select v-model:value="filters.actionType" placeholder="请选择" style="width: 150px" allow-clear>
              <a-select-option value="CREATE">新增</a-select-option>
              <a-select-option value="UPDATE">修改</a-select-option>
              <a-select-option value="DELETE">删除</a-select-option>
              <a-select-option value="PUBLISH">发布</a-select-option>
              <a-select-option value="UNPUBLISH">下线</a-select-option>
              <a-select-option value="LOGIN">登录</a-select-option>
            </a-select>
          </a-form-item>
          <a-form-item>
            <a-button type="primary" @click="handleSearch">查询</a-button>
            <a-button @click="handleReset">重置</a-button>
          </a-form-item>
        </a-form>
      </div>

      <a-table
        :data-source="logList"
        :columns="columns"
        :loading="loading"
        :pagination="pagination"
        row-key="id"
        @change="handleTableChange"
        @expand="handleExpand"
        :expandable="{
          expandedRowRender: (record: any) => record._detail,
          rowExpandable: () => true,
        }"
      >
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'status'">
            <a-tag :color="record.status === 'SUCCESS' ? 'green' : 'red'">
              {{ record.status === 'SUCCESS' ? '成功' : '失败' }}
            </a-tag>
          </template>
        </template>
        <template #emptyText>
          <a-empty description="暂无日志" />
        </template>
      </a-table>
    </a-card>

    <a-drawer
      :visible="detailVisible"
      title="日志详情"
      placement="right"
      width="480"
      @close="detailVisible = false"
    >
      <a-descriptions :column="1" bordered size="small">
        <a-descriptions-item label="时间">{{ detailRecord?.time }}</a-descriptions-item>
        <a-descriptions-item label="用户">{{ detailRecord?.user }}</a-descriptions-item>
        <a-descriptions-item label="模块">{{ detailRecord?.module }}</a-descriptions-item>
        <a-descriptions-item label="操作类型">{{ detailRecord?.actionType }}</a-descriptions-item>
        <a-descriptions-item label="目标">{{ detailRecord?.target }}</a-descriptions-item>
        <a-descriptions-item label="IP">{{ detailRecord?.ip }}</a-descriptions-item>
        <a-descriptions-item label="状态">{{ detailRecord?.status }}</a-descriptions-item>
        <a-descriptions-item label="详细信息">{{ detailRecord?.detail }}</a-descriptions-item>
      </a-descriptions>
    </a-drawer>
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

interface LogItem {
  id: string;
  time: string;
  user: string;
  module: string;
  actionType: string;
  target: string;
  ip: string;
  status: string;
  detail: string;
  _detail?: any;
}

const loading = ref(false);
const logList = ref<LogItem[]>([]);
const userOptions = ref<{ id: string; username: string }[]>([]);

const filters = reactive({
  dateRange: null as [Dayjs, Dayjs] | null,
  userId: undefined as string | undefined,
  module: undefined as string | undefined,
  actionType: undefined as string | undefined,
});

const columns = [
  { title: '时间', dataIndex: 'time', key: 'time' },
  { title: '用户', dataIndex: 'user', key: 'user' },
  { title: '模块', dataIndex: 'module', key: 'module' },
  { title: '操作类型', dataIndex: 'actionType', key: 'actionType' },
  { title: '目标', dataIndex: 'target', key: 'target' },
  { title: 'IP', dataIndex: 'ip', key: 'ip' },
  { title: '状态', dataIndex: 'status', key: 'status' },
];

const pagination = reactive({
  current: 1,
  pageSize: 20,
  total: 0,
  showSizeChanger: true,
  showTotal: (total: number) => `共 ${total} 条`,
});

const detailVisible = ref(false);
const detailRecord = ref<LogItem | null>(null);

interface ApiLogItem {
  id: string;
  createdAt: string;
  displayName: string;
  username: string;
  targetType: string;
  actionType: string;
  targetName: string;
  detail: string | null;
  ipAddress: string;
  status?: string;
}

async function fetchData() {
  loading.value = true;
  try {
    const startDate = filters.dateRange?.[0] ? dayjs(filters.dateRange[0]).format("YYYY-MM-DD") : undefined;
    const endDate = filters.dateRange?.[1] ? dayjs(filters.dateRange[1]).format("YYYY-MM-DD") : undefined;
    const result = await listOperationLogs({
      actionType: filters.actionType,
      targetType: filters.module,
      startDate,
      endDate,
      pageNo: pagination.current,
      pageSize: pagination.pageSize,
    });
    logList.value = result.list.map((log: any) => ({
      id: String(log.id),
      time: log.createdAt || "",
      user: log.operatorName || "",
      module: log.targetType || "",
      actionType: log.operationType || "",
      target: log.targetId || "",
      ip: log.ip || "",
      status: "",
      detail: log.detail || "",
    }));
    pagination.total = result.total;
    const users = await get<{ id: string; username: string }[]>("/api/admin/users");
    userOptions.value = users;
  } catch (error) {
    message.error("加载操作日志失败");
  } finally {
    loading.value = false;
  }
}

function handleSearch() {
  pagination.current = 1;
  fetchData();
}

function handleReset() {
  filters.dateRange = null;
  filters.userId = undefined;
  filters.module = undefined;
  filters.actionType = undefined;
  handleSearch();
}

function handleTableChange(pag: { current: number; pageSize: number }) {
  pagination.current = pag.current;
  pagination.pageSize = pag.pageSize;
  fetchData();
}

function handleExpand(expanded: boolean, record: LogItem) {
  if (expanded) {
    detailRecord.value = record;
    detailVisible.value = true;
  }
}

onMounted(() => {
  fetchData();
});
</script>

<style scoped>
.filter-bar {
  margin-bottom: 16px;
}
</style>
