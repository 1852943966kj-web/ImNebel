<script setup lang="ts">
import { ref, onMounted, computed } from 'vue';
import { useRouter } from 'vue-router';
import { message } from 'ant-design-vue';
import { ClockCircleOutlined, DeleteOutlined } from '@ant-design/icons-vue';
import { apiGet, apiPost } from '../../services/api';
import ProductPageHeader from '@shared/components/ProductPageHeader.vue';
import PageStatePanel from '@shared/components/PageStatePanel.vue';
import { resolvePageState } from '@shared/pageState';

interface FavoriteItem {
  dashboardId: string;
  dashboardName: string;
  createdAt: string;
}

const router = useRouter();
const favorites = ref<FavoriteItem[]>([]);
const loading = ref(true);
const pageError = ref<unknown>(null);
const searchText = ref('');

const filteredList = computed(() => {
  const q = searchText.value.trim().toLowerCase();
  if (!q) return favorites.value;
  return favorites.value.filter(
    (f) => f.dashboardName.toLowerCase().includes(q)
  );
});

const pageState = computed(() => {
  const hasActiveQuery = Boolean(searchText.value.trim());
  return resolvePageState({
    pending: loading.value,
    authorized: Boolean(localStorage.getItem('accessToken')),
    error: pageError.value,
    itemCount: filteredList.value.length,
    hasActiveQuery,
    emptyTitle: hasActiveQuery ? '未找到匹配收藏' : '暂无收藏',
    emptyDescription: hasActiveQuery
      ? '请尝试其他关键词'
      : '在看板详情页点击收藏按钮即可添加收藏',
    emptyActionLabel: hasActiveQuery ? '清除搜索' : '浏览看板',
  });
});

onMounted(async () => {
  await fetchFavorites();
});

async function fetchFavorites() {
  loading.value = true;
  pageError.value = null;
  try {
    const res = await apiGet<FavoriteItem[]>('/api/portal/favorites');
    if (res.code === 0 && res.data) {
      favorites.value = res.data;
    } else {
      throw new Error(res.message || '获取收藏列表失败');
    }
  } catch (e: unknown) {
    pageError.value = e;
    message.error(e instanceof Error ? e.message : '网络错误，请稍后重试');
  } finally {
    loading.value = false;
  }
}

function retryPage() {
  void fetchFavorites();
}

function handleLogin() {
  void router.push('/login');
}

function handleEmptyAction() {
  if (searchText.value.trim()) {
    searchText.value = '';
    return;
  }
  void router.push('/dashboards');
}

async function removeFavorite(dashboardId: string) {
  try {
    await apiPost(`/api/portal/dashboards/${dashboardId}/favorite`);
    favorites.value = favorites.value.filter((f) => f.dashboardId !== dashboardId);
    message.success('已取消收藏');
  } catch {
    message.error('操作失败');
  }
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

</script>

<template>
  <div class="favorites-page">
    <ProductPageHeader title="我的收藏" description="集中访问已收藏的常用看板">
      <template #actions>
        <a-input-search
          v-model:value="searchText"
          class="favorites-search"
          placeholder="搜索收藏的看板..."
          allow-clear
        />
      </template>
    </ProductPageHeader>

    <PageStatePanel
      :state="pageState"
      @retry="retryPage"
      @login="handleLogin"
      @action="handleEmptyAction"
    >
      <a-row :gutter="[16, 16]">
        <a-col
          v-for="item in filteredList"
          :key="item.dashboardId"
          :xs="24"
          :sm="12"
          :lg="8"
          :xl="6"
        >
          <a-card class="portal-dashboard-card fav-card">
            <router-link class="favorite-dashboard-link" :to="`/dashboards/${item.dashboardId}`">
              <a-card-meta>
                <template #title>
                  <span class="card-title">{{ item.dashboardName }}</span>
                </template>
              </a-card-meta>
              <span class="card-time">
                <ClockCircleOutlined aria-hidden="true" />
                收藏于 {{ formatDate(item.createdAt) }}
              </span>
            </router-link>
            <div class="card-footer">
              <a-button
                size="small"
                danger
                @click="removeFavorite(item.dashboardId)"
              >
                <template #icon><DeleteOutlined aria-hidden="true" /></template>
                取消收藏
              </a-button>
            </div>
          </a-card>
        </a-col>
      </a-row>
    </PageStatePanel>
  </div>
</template>

<style scoped>
.favorites-page {
  max-width: 1400px;
  margin: 0 auto;
}

.favorites-search {
  width: 260px;
  max-width: 100%;
}

.fav-card {
  border-radius: var(--product-radius-panel);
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

.card-title {
  font-size: 16px;
  font-weight: 600;
  color: var(--product-text-primary);
}

.favorite-dashboard-link {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 24px;
  color: inherit;
  text-decoration: none;
}

.card-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 16px;
  padding-top: 12px;
  border-top: 1px solid var(--product-border-subtle);
}

.card-time {
  font-size: 12px;
  color: var(--product-text-muted);
}

@media (max-width: 767px) {
  .favorites-search {
    width: 100%;
  }
}
</style>
