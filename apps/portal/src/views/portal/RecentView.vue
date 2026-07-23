<script setup lang="ts">
import { ref, onMounted, computed } from 'vue';
import { useRouter } from 'vue-router';
import { message } from 'ant-design-vue';
import { ClockCircleOutlined } from '@ant-design/icons-vue';
import { apiGet } from '../../services/api';
import ProductPageHeader from '@shared/components/ProductPageHeader.vue';
import PageStatePanel from '@shared/components/PageStatePanel.vue';
import { resolvePageState } from '@shared/pageState';

interface RecentItem {
  dashboardId: string;
  dashboardName: string;
  lastViewedAt: string;
}

const router = useRouter();
const recents = ref<RecentItem[]>([]);
const loading = ref(true);
const pageError = ref<unknown>(null);

const pageState = computed(() => resolvePageState({
  pending: loading.value,
  authorized: Boolean(localStorage.getItem('accessToken')),
  error: pageError.value,
  itemCount: recents.value.length,
  hasActiveQuery: false,
  emptyTitle: '暂无查看记录',
  emptyDescription: '浏览看板后，最近查看记录会显示在这里',
  emptyActionLabel: '浏览看板',
}));

onMounted(async () => {
  await fetchRecents();
});

async function fetchRecents() {
  loading.value = true;
  pageError.value = null;
  try {
    const res = await apiGet<RecentItem[]>('/api/portal/recent-dashboards');
    if (res.code === 0 && res.data) {
      recents.value = res.data;
    } else {
      throw new Error(res.message || '获取最近查看记录失败');
    }
  } catch (e: unknown) {
    pageError.value = e;
    message.error(e instanceof Error ? e.message : '网络错误，请稍后重试');
  } finally {
    loading.value = false;
  }
}

function retryPage() {
  void fetchRecents();
}

function handleLogin() {
  void router.push('/login');
}

function handleEmptyAction() {
  void router.push('/dashboards');
}

function formatDateTime(dateStr: string): string {
  if (!dateStr) return '';
  try {
    const d = new Date(dateStr);
    const now = new Date();
    const diffMs = now.getTime() - d.getTime();
    const diffMin = Math.floor(diffMs / 60000);
    const diffHour = Math.floor(diffMs / 3600000);

    if (diffMin < 1) return '刚刚';
    if (diffMin < 60) return `${diffMin} 分钟前`;
    if (diffHour < 24) return `${diffHour} 小时前`;

    return d.toLocaleDateString('zh-CN', {
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit',
    });
  } catch {
    return dateStr;
  }
}

</script>

<template>
  <div class="recent-page">
    <ProductPageHeader title="最近查看" description="按访问时间回到最近浏览的看板" />

    <PageStatePanel
      :state="pageState"
      @retry="retryPage"
      @login="handleLogin"
      @action="handleEmptyAction"
    >
      <a-list
        :dataSource="recents"
        :pagination="{
          pageSize: 10,
          showSizeChanger: false,
          showTotal: (total: number) => `共 ${total} 条记录`,
        }"
        class="portal-dashboard-list recent-list"
      >
        <template #renderItem="{ item }">
          <a-list-item class="recent-item">
            <a-list-item-meta>
              <template #title>
                <div class="recent-title">
                  <router-link :to="`/dashboards/${item.dashboardId}`">
                    {{ item.dashboardName }}
                  </router-link>
                </div>
              </template>
            </a-list-item-meta>
            <template #extra>
              <div class="recent-time">
                <ClockCircleOutlined aria-hidden="true" />
                {{ formatDateTime(item.lastViewedAt) }}
              </div>
            </template>
          </a-list-item>
        </template>
      </a-list>
    </PageStatePanel>
  </div>
</template>

<style scoped>
.recent-page {
  max-width: 1000px;
  margin: 0 auto;
}

.recent-list {
  background: var(--product-glass-panel-background);
  border: 1px solid var(--product-glass-border);
  border-radius: var(--product-glass-radius-panel);
  box-shadow: var(--product-glass-shadow-panel);
  backdrop-filter: blur(18px) saturate(140%);
  -webkit-backdrop-filter: blur(18px) saturate(140%);
  padding: 0 16px;
}

.recent-item {
  padding: 16px 0 !important;
  transition: background 0.2s;
}

.recent-list :deep(.ant-list-item.recent-item:hover) {
  background: var(--product-glass-table-row-hover-background);
}

.recent-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 15px;
  font-weight: 500;
  color: var(--product-text-primary);
}

.recent-title a {
  color: var(--product-text-primary);
  text-decoration: none;
}

.recent-title a:hover {
  color: var(--product-color-primary);
}

.recent-time {
  font-size: 13px;
  color: var(--product-text-muted);
  white-space: nowrap;
}
</style>
