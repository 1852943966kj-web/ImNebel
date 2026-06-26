<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { apiGet } from '../../stores/auth';

interface RecentItem {
  dashboardId: number;
  dashboardName: string;
  lastViewedAt: string;
}

const router = useRouter();
const recents = ref<RecentItem[]>([]);
const loading = ref(true);
const error = ref('');

onMounted(async () => {
  await fetchRecents();
});

async function fetchRecents() {
  loading.value = true;
  error.value = '';
  try {
    const res = await apiGet<RecentItem[]>('/api/portal/recent-dashboards');
    if (res.code === 0 && res.data) {
      recents.value = res.data;
    } else {
      error.value = res.message || '获取最近查看记录失败';
    }
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : '网络错误，请稍后重试';
  } finally {
    loading.value = false;
  }
}

function goToDashboard(id: number) {
  router.push(`/dashboards/${id}`);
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

function useMockData() {
  recents.value = [
    { dashboardId: 1, dashboardName: '销售业绩概览', lastViewedAt: new Date(Date.now() - 5 * 60000).toISOString() },
    { dashboardId: 2, dashboardName: '库存周转分析', lastViewedAt: new Date(Date.now() - 2 * 3600000).toISOString() },
    { dashboardId: 4, dashboardName: '财务收支报表', lastViewedAt: new Date(Date.now() - 86400000).toISOString() },
    { dashboardId: 6, dashboardName: '人力资源概况', lastViewedAt: new Date(Date.now() - 2 * 86400000).toISOString() },
  ];
  loading.value = false;
}
</script>

<template>
  <div class="recent-page">
    <div class="page-header">
      <h2>最近查看</h2>
    </div>

    <!-- Loading -->
    <div v-if="loading" class="loading-container">
      <a-spin size="large" tip="加载中..." />
    </div>

    <!-- Error -->
    <div v-else-if="error" class="empty-state">
      <a-result status="error" title="加载失败" :sub-title="error">
        <template #extra>
          <a-button type="primary" @click="fetchRecents">重新加载</a-button>
          <a-button @click="useMockData">查看示例数据</a-button>
        </template>
      </a-result>
    </div>

    <!-- Empty -->
    <div v-else-if="recents.length === 0" class="empty-state">
      <a-empty description="暂无查看记录" />
    </div>

    <!-- Recent list -->
    <div v-else>
      <a-list
        :dataSource="recents"
        :pagination="{
          pageSize: 10,
          showSizeChanger: false,
          showTotal: (total: number) => `共 ${total} 条记录`,
        }"
        class="recent-list"
      >
        <template #renderItem="{ item }">
          <a-list-item class="recent-item" @click="goToDashboard(item.dashboardId)">
            <a-list-item-meta>
              <template #title>
                <div class="recent-title">
                  <span>{{ item.dashboardName }}</span>
                </div>
              </template>
            </a-list-item-meta>
            <template #extra>
              <div class="recent-time">
                <ClockCircleOutlined />
                {{ formatDateTime(item.lastViewedAt) }}
              </div>
            </template>
          </a-list-item>
        </template>
      </a-list>
    </div>
  </div>
</template>

<style scoped>
.recent-page {
  max-width: 1000px;
  margin: 0 auto;
}

.recent-list {
  background: #fff;
  border-radius: 8px;
  padding: 0 16px;
}

.recent-item {
  cursor: pointer;
  padding: 16px 0 !important;
  transition: background 0.2s;
}

.recent-item:hover {
  background: #fafafa;
}

.recent-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 15px;
  font-weight: 500;
  color: rgba(0, 0, 0, 0.85);
}

.recent-tag {
  font-size: 12px;
}

.recent-desc {
  font-size: 13px;
  color: rgba(0, 0, 0, 0.45);
  margin-top: 4px;
}

.recent-time {
  font-size: 13px;
  color: rgba(0, 0, 0, 0.35);
  white-space: nowrap;
}
</style>
