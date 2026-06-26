<script setup lang="ts">
import { ref, onMounted, computed } from 'vue';
import { useRouter } from 'vue-router';
import { message } from 'ant-design-vue';
import { apiGet, apiPost } from '../../stores/auth';

interface FavoriteItem {
  dashboardId: number;
  dashboardName: string;
  createdAt: string;
}

const router = useRouter();
const favorites = ref<FavoriteItem[]>([]);
const loading = ref(true);
const error = ref('');
const searchText = ref('');

const filteredList = computed(() => {
  if (!searchText.value) return favorites.value;
  const q = searchText.value.toLowerCase();
  return favorites.value.filter(
    (f) => f.dashboardName.toLowerCase().includes(q)
  );
});

onMounted(async () => {
  await fetchFavorites();
});

async function fetchFavorites() {
  loading.value = true;
  error.value = '';
  try {
    const res = await apiGet<FavoriteItem[]>('/api/portal/favorites');
    if (res.code === 0 && res.data) {
      favorites.value = res.data;
    } else {
      error.value = res.message || '获取收藏列表失败';
    }
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : '网络错误，请稍后重试';
  } finally {
    loading.value = false;
  }
}

async function removeFavorite(dashboardId: number) {
  try {
    await apiPost(`/api/portal/dashboards/${dashboardId}/favorite`);
    favorites.value = favorites.value.filter((f) => f.dashboardId !== dashboardId);
    message.success('已取消收藏');
  } catch {
    message.error('操作失败');
  }
}

function goToDashboard(id: number) {
  router.push(`/dashboards/${id}`);
}

function formatDate(dateStr: string): string {
  if (!dateStr) return '';
  try {
    const d = new Date(dateStr);
    return d.toLocaleDateString('zh-CN', {
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit',
    });
  } catch {
    return dateStr;
  }
}

function useMockData() {
  favorites.value = [
    { dashboardId: 1, dashboardName: '销售业绩概览', createdAt: '2026-06-05T10:30:00Z' },
    { dashboardId: 3, dashboardName: '生产质量看板', createdAt: '2026-06-04T09:15:00Z' },
    { dashboardId: 4, dashboardName: '财务收支报表', createdAt: '2026-06-03T16:45:00Z' },
  ];
  loading.value = false;
}
</script>

<template>
  <div class="favorites-page">
    <div class="page-header">
      <h2>我的收藏</h2>
      <div class="page-header-actions">
        <a-input-search
          v-model:value="searchText"
          placeholder="搜索收藏的看板..."
          style="width: 260px"
          allow-clear
        />
      </div>
    </div>

    <!-- Loading -->
    <div v-if="loading" class="loading-container">
      <a-spin size="large" tip="加载中..." />
    </div>

    <!-- Error -->
    <div v-else-if="error" class="empty-state">
      <a-result status="error" title="加载失败" :sub-title="error">
        <template #extra>
          <a-button type="primary" @click="fetchFavorites">重新加载</a-button>
          <a-button @click="useMockData">查看示例数据</a-button>
        </template>
      </a-result>
    </div>

    <!-- Empty -->
    <div v-else-if="filteredList.length === 0" class="empty-state">
      <a-empty description="暂无收藏" />
      <p style="color: rgba(0,0,0,0.45); margin-top: 8px;">
        在看板详情页点击收藏按钮即可添加收藏
      </p>
    </div>

    <!-- Favorites grid -->
    <div v-else>
      <a-row :gutter="[16, 16]">
        <a-col
          v-for="item in filteredList"
          :key="item.dashboardId"
          :xs="24"
          :sm="12"
          :lg="8"
          :xl="6"
        >
          <a-card hoverable class="fav-card" @click="goToDashboard(item.dashboardId)">
            <a-card-meta>
              <template #title>
                <span class="card-title">{{ item.dashboardName }}</span>
              </template>
            </a-card-meta>
            <div class="card-footer">
              <span class="card-time">
                <ClockCircleOutlined />
                {{ formatDate(item.createdAt) }}
              </span>
              <a-button
                size="small"
                danger
                @click.stop="removeFavorite(item.dashboardId)"
              >
                <template #icon><DeleteOutlined /></template>
                取消收藏
              </a-button>
            </div>
          </a-card>
        </a-col>
      </a-row>
    </div>
  </div>
</template>

<style scoped>
.favorites-page {
  max-width: 1400px;
  margin: 0 auto;
}

.fav-card {
  border-radius: 8px;
  height: 100%;
  display: flex;
  flex-direction: column;
}

.fav-card :deep(.ant-card-body) {
  flex: 1;
  display: flex;
  flex-direction: column;
  padding: 20px;
}

.card-category {
  margin-bottom: 12px;
  align-self: flex-start;
}

.card-title {
  font-size: 16px;
  font-weight: 600;
  color: rgba(0, 0, 0, 0.85);
}

.card-desc {
  font-size: 13px;
  color: rgba(0, 0, 0, 0.45);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  min-height: 40px;
}

.card-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 16px;
  padding-top: 12px;
  border-top: 1px solid #f0f0f0;
}

.card-time {
  font-size: 12px;
  color: rgba(0, 0, 0, 0.35);
}
</style>
