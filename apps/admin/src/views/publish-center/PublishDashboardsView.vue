<template>
  <div class="publish-dashboards-view">
    <PageHeader title="看板发布" description="管理看板的发布状态和配置" />

    <a-card :bordered="false">
      <div class="toolbar">
        <a-input-search
          v-model:value="searchKeyword"
          placeholder="请选择"
          style="width: 300px"
          @search="handleSearch"
        />
      </div>

      <a-table
        :data-source="publishList"
        :columns="columns"
        :loading="loading"
        :pagination="pagination"
        row-key="dashboardId"
        @change="handleTableChange"
      >
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'status'">
            <a-tag :color="record.status === 'PUBLISHED' ? 'green' : record.status === 'PENDING' ? 'blue' : 'default'">
              {{ record.status === 'PUBLISHED' ? '已发布' : record.status === 'PENDING' ? '待发布' : '草稿' }}
            </a-tag>
          </template>
          <template v-if="column.key === 'action'">
            <a-space>
              <a-button type="link" size="small" @click="handleConfig(record)">发布配置</a-button>
              <a-popconfirm
                v-if="record.status !== 'PUBLISHED'"
                title="发布看板"
                @confirm="handlePublish(record)"
              >
                <a-button type="link" size="small">立即发布</a-button>
              </a-popconfirm>
              <a-popconfirm
                v-else
                title="发布看板"
                @confirm="handleUnpublish(record)"
              >
                <a-button type="link" size="small" danger>下线</a-button>
              </a-popconfirm>
            </a-space>
          </template>
        </template>
        <template #emptyText>
          <a-empty description="暂无看板" />
        </template>
      </a-table>
    </a-card>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { message } from 'ant-design-vue';
import { listDashboards, publishDashboard, offlineDashboard } from '@/services/dashboardCenter';
import type { DashboardSummary } from '@/types/dashboard-center';
import PageHeader from '../components/PageHeader.vue';

type PublishItem = DashboardSummary;

const router = useRouter();
const loading = ref(false);
const searchKeyword = ref('');

const publishList = ref<PublishItem[]>([]);
const pagination = reactive({
  current: 1,
  pageSize: 20,
  total: 0,
  showSizeChanger: true,
  showTotal: (total: number) => `共 ${total} 条`,
});

const columns = [
  { title: '看板名称', dataIndex: 'dashboardName', key: 'dashboardName' },
  { title: '数据集', dataIndex: 'datasetName', key: 'datasetName' },
  { title: '发布状态', dataIndex: 'status', key: 'status' },
  { title: '创建时间', dataIndex: 'createdAt', key: 'createdAt' },
  { title: '操作', key: 'action' },
];

async function fetchData() {
  loading.value = true;
  try {
    const result = await listDashboards(undefined, undefined, undefined, pagination.current, pagination.pageSize);
    publishList.value = result.list;
    pagination.total = result.total;
  } catch (error) {
    message.error('操作失败');
  } finally {
    loading.value = false;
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

function handleConfig(record: PublishItem) {
  router.push(`/publish-center/dashboards/${record.dashboardId}`);
}

async function handlePublish(record: PublishItem) {
  try {
    await publishDashboard(record.dashboardId);
    message.success(`${record.dashboardName} 已发布`);
    fetchData();
  } catch (error) {
    message.error('操作失败');
  }
}

async function handleUnpublish(record: PublishItem) {
  try {
    await offlineDashboard(record.dashboardId);
    message.success(`${record.dashboardName} 已下线`);
    fetchData();
  } catch (error) {
    message.error('操作失败');
  }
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
</style>
