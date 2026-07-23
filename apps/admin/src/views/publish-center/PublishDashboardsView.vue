<template>
  <div class="publish-dashboards-view">
    <PageHeader title="看板发布" description="管理看板的发布状态和配置" />

    <a-card :bordered="false">
      <div class="toolbar product-filter-bar">
        <a-input-search
          v-model:value="searchKeyword"
          placeholder="请选择"
          style="width: 300px"
          @search="handleSearch"
        />
      </div>

      <PageStatePanel
        :state="pageState"
        @action="handleEmptyAction"
        @retry="retryPage"
        @login="handleLogin"
      >
        <a-table
          class="product-table"
          :data-source="publishList"
          :columns="columns"
          :pagination="pagination"
          row-key="dashboardId"
          @change="handleTableChange"
        >
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'publishStatus'">
            <a-tag :color="publishStatusMeta(record.publishStatus).color">
              {{ publishStatusMeta(record.publishStatus).label }}
            </a-tag>
          </template>
          <template v-if="column.key === 'dataBindingStatus'">
            <a-tag :color="record.dataBindingStatus === 'ready' ? 'green' : record.dataBindingStatus === 'invalid' ? 'red' : 'orange'">
              {{ record.dataBindingStatus === 'ready' ? '数据就绪' : record.dataBindingStatus === 'invalid' ? '配置异常' : '待生成版本' }}
            </a-tag>
          </template>
          <template v-if="column.key === 'audienceSummary'">
            角色 {{ record.audienceSummary.roleCount }} / 部门 {{ record.audienceSummary.departmentCount }} / 用户 {{ record.audienceSummary.userCount }}
          </template>
          <template v-if="column.key === 'action'">
            <a-space>
              <a-button type="link" size="small" @click="handleConfig(record)">发布配置</a-button>
              <template v-if="record.publishStatus !== 'published'">
                <a-popconfirm
                  v-if="canQuickPublish(record)"
                  :title="buildPublishConfirmTitle(record)"
                  :description="buildPublishConfirmDescription(record)"
                  @confirm="handlePublish(record)"
                >
                  <a-button type="link" size="small">立即发布</a-button>
                </a-popconfirm>
                <a-button
                  v-else
                  type="link"
                  size="small"
                  @click="handleConfig(record)"
                >
                  完成配置
                </a-button>
              </template>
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
        </a-table>
      </PageStatePanel>
    </a-card>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, reactive, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { message } from 'ant-design-vue';
import { listPublishDashboards, publishDashboard, offlineDashboard } from '@/services/dashboardCenter';
import type { DashboardPublishSummary } from '@/types/dashboard-center';
import PageHeader from '../components/PageHeader.vue';
import PageStatePanel from '@shared/components/PageStatePanel.vue';
import { resolvePageState } from '@shared/pageState';

type PublishItem = DashboardPublishSummary;

const router = useRouter();
const loading = ref(true);
const searchKeyword = ref('');
const appliedSearchKeyword = ref('');

const publishList = ref<PublishItem[]>([]);
const listError = ref<unknown>();
const pageState = computed(() => {
  const hasActiveQuery = appliedSearchKeyword.value.length > 0;
  return resolvePageState({
    pending: loading.value,
    authorized: Boolean(localStorage.getItem('accessToken')),
    error: listError.value,
    itemCount: pagination.total,
    hasActiveQuery,
    emptyTitle: hasActiveQuery ? '未找到匹配的看板' : '暂无可发布看板',
    emptyDescription: hasActiveQuery ? '请调整搜索关键词后重试' : '请先在看板中心创建看板，再配置发布范围',
    emptyActionLabel: hasActiveQuery ? '清除搜索' : '前往看板中心',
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
  { title: '看板名称', dataIndex: 'dashboardName', key: 'dashboardName' },
  { title: '数据集', dataIndex: 'datasetName', key: 'datasetName' },
  { title: '发布状态', dataIndex: 'publishStatus', key: 'publishStatus' },
  { title: '数据状态', dataIndex: 'dataBindingStatus', key: 'dataBindingStatus' },
  { title: '受众', key: 'audienceSummary' },
  { title: '更新时间', dataIndex: 'updatedAt', key: 'updatedAt' },
  { title: '操作', key: 'action' },
];

async function fetchData() {
  const requestId = ++latestRequestId;
  loading.value = true;
  listError.value = undefined;
  try {
    const result = await listPublishDashboards(appliedSearchKeyword.value || undefined, pagination.current, pagination.pageSize);
    if (requestId !== latestRequestId) return;
    publishList.value = result.list;
    pagination.total = result.total;
  } catch (error) {
    if (requestId !== latestRequestId) return;
    listError.value = error;
    message.error(error instanceof Error ? error.message : '加载发布看板失败');
  } finally {
    if (requestId === latestRequestId) loading.value = false;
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
  void router.push('/dashboard-center/dashboards');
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

function handleConfig(record: PublishItem) {
  router.push(`/publish-center/dashboards/${record.dashboardId}`);
}

function publishStatusMeta(status: PublishItem['publishStatus']) {
  if (status === 'published') return { label: '已发布', color: 'green' };
  if (status === 'pending') return { label: '待发布', color: 'blue' };
  if (status === 'offline') return { label: '已下线', color: 'orange' };
  return { label: '草稿', color: 'default' };
}

function canQuickPublish(record: PublishItem) {
  return record.blockingIssues.length === 0;
}

function buildPublishConfirmTitle(record: PublishItem) {
  const nextStatus = record.publishStatus === 'offline' ? '重新发布看板' : '发布看板';
  return `${nextStatus}：${record.dashboardName}`;
}

function buildPublishConfirmDescription(record: PublishItem) {
  const exportText = record.allowExport ? '允许导出' : '禁止导出';
  const dataRuleText = record.inheritDataRule ? '继承数据权限' : '不继承数据权限';
  return [
    `目录：${record.catalogSummary.name}`,
    `分类：${record.categorySummary.name}`,
    `受众：角色 ${record.audienceSummary.roleCount} / 部门 ${record.audienceSummary.departmentCount} / 用户 ${record.audienceSummary.userCount}`,
    `导出：${exportText}`,
    `数据权限：${dataRuleText}`,
    '发布动作：生成新的发布版本，并更新门户可见内容',
  ].join('\n');
}

async function handlePublish(record: PublishItem) {
  if (!canQuickPublish(record)) {
    message.warning('发布配置尚未完整，请先进入发布配置页完成目录、分类和预检项');
    handleConfig(record);
    return;
  }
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

.publish-dashboards-view {
  color: var(--product-text-primary);
}
</style>
